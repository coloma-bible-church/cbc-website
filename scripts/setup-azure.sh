#!/usr/bin/env bash
# Sets up Azure and GitHub so the "Deploy to Azure" workflow can build the whole site from nothing,
# then deploys it and locks what can't be rebuilt. Also sets up the monthly restore drill. Safe to run
# again: it only adds what's missing.
#
#   scripts/setup-azure.sh --alert-email webmaster@colomabible.org [options]
#
# Run from the repository's root by someone who is an Owner of the Azure subscription and an admin of
# the GitHub repository, signed in to both CLIs (az login, gh auth login). In Git Bash on Windows too.
#
#   --resource-group NAME  Where the site goes (default rg-cbc-website). A new name builds a second,
#                          separate copy with new resource names.
#   --alert-email ADDRESS  Where alerts go (the ALERT_EMAIL variable). Needed the first time.
#   --no-free-tier         The subscription's one Cosmos DB free-tier account is taken, e.g. by the
#                          site being replaced. Sets the COSMOS_FREE_TIER variable to false.
#   --skip-deploy          Set up Azure and GitHub, and stop before deploying.
#
# A new site starts empty. docs/OPERATIONS.md ("Rebuilding from scratch") covers restoring the
# backups, email and the domain.
set -euo pipefail
export MSYS_NO_PATHCONV=1 # Git Bash would otherwise rewrite /subscriptions/... arguments

rg=rg-cbc-website
identity_rg=rg-cbc-website-identity
drill_rg=rg-cbc-website-drill
location=centralus
alert_email=
free_tier=
deploy=true
while [ $# -gt 0 ]; do
  case "$1" in
    --resource-group) rg=$2; shift 2 ;;
    --alert-email) alert_email=$2; shift 2 ;;
    --no-free-tier) free_tier=false; shift ;;
    --skip-deploy) deploy=false; shift ;;
    *) echo "Unknown option $1" >&2; exit 2 ;;
  esac
done

repo=$(gh repo view --json nameWithOwner -q .nameWithOwner)
subscription=$(az account show --query name -o tsv)
echo "Setting up $repo in the Azure subscription \"$subscription\", resource group $rg"

# GitHub's OIDC token names the repository and its owner by name and id, so a renamed or recreated
# repository can't deploy with the old identity
owner_id=$(gh api "repos/$repo" -q .owner.id)
repo_id=$(gh api "repos/$repo" -q .id)
subject="repo:${repo%/*}@$owner_id/${repo#*/}@$repo_id:ref:refs/heads/main"

# Contributor can be granted only once, so check whether the identity already has it
grant=true
principal=$(az identity show -g "$identity_rg" -n id-cbc-website-github --query principalId -o tsv 2>/dev/null || true)
if [ -n "$principal" ] && az group show -n "$rg" -o none 2>/dev/null; then
  scope=$(az group show -n "$rg" --query id -o tsv)
  existing=$(az role assignment list --assignee "$principal" --role Contributor --scope "$scope" --query "length(@)" -o tsv)
  [ "$existing" = 0 ] || grant=false
fi

# The deploy may change only the site's resource group, so it can't turn on a kind of resource for
# the subscription. PostgreSQL is the one a new subscription may not have on.
echo "Turning on PostgreSQL for the subscription"
az provider register -n Microsoft.DBforPostgreSQL --wait -o none

echo "Resource groups and the deploy and drill identities (infra/bootstrap.bicep)"
out=$(az deployment sub create -l "$location" -n cbc-website-bootstrap -f infra/bootstrap.bicep \
  -p location="$location" appResourceGroup="$rg" identityResourceGroup="$identity_rg" \
  drillResourceGroup="$drill_rg" githubSubject="$subject" grantContributor="$grant" \
  --query properties.outputs -o json)
output() { node -e "process.stdout.write(JSON.parse(process.argv[1])[process.argv[2]].value)" "$out" "$1"; }

echo "GitHub secrets and variables"
gh secret set AZURE_CLIENT_ID --body "$(output clientId)"
gh secret set AZURE_TENANT_ID --body "$(output tenantId)"
gh secret set AZURE_SUBSCRIPTION_ID --body "$(output subscriptionId)"
gh variable set AZURE_RESOURCE_GROUP --body "$rg"
gh secret set AZURE_DRILL_CLIENT_ID --body "$(output drillClientId)"
gh variable set AZURE_DRILL_RESOURCE_GROUP --body "$drill_rg"
[ -z "$alert_email" ] || gh variable set ALERT_EMAIL --body "$alert_email"
[ -z "$free_tier" ] || gh variable set COSMOS_FREE_TIER --body "$free_tier"
if ! gh variable list --json name -q '.[].name' | grep -qx ALERT_EMAIL; then
  echo "Set where alerts go with --alert-email" >&2
  exit 2
fi
# Generated once and never shown. A new PAYLOAD_SECRET signs every editor out, so existing ones stay
# (docs/OPERATIONS.md has how to rotate them).
secrets=$(gh secret list --json name -q '.[].name')
for s in PAYLOAD_SECRET PREVIEW_SECRET CRON_SECRET; do
  if ! grep -qx "$s" <<<"$secrets"; then
    node -e "process.stdout.write(require('crypto').randomBytes(32).toString('hex'))" | gh secret set "$s"
    echo "  generated $s"
  fi
done
# A site on PostgreSQL (the DATABASE variable) needs its server's password. Until then it stays unset, so the
# server isn't made before the move (docs/OPERATIONS.md, "Moving to PostgreSQL"). Azure wants upper and lower case
# letters and digits in it.
database=$(gh variable list --json name,value -q '.[] | select(.name == "DATABASE") | .value')
if [ "$database" = postgres ] && ! grep -qx POSTGRES_ADMIN_PASSWORD <<<"$secrets"; then
  node -e "
    let p = ''
    while (!/[A-Z]/.test(p) || !/[a-z]/.test(p) || !/[0-9]/.test(p))
      p = require('crypto').randomBytes(32).toString('base64').replace(/[^A-Za-z0-9]/g, '')
    process.stdout.write(p)" | gh secret set POSTGRES_ADMIN_PASSWORD
  echo "  generated POSTGRES_ADMIN_PASSWORD"
fi

if [ "$deploy" != true ]; then
  echo "Stopped before deploying. Run the \"Deploy to Azure\" workflow, then this script again."
  exit 0
fi

echo "Deploying the site (the \"Deploy to Azure\" workflow)"
started=$(date -u +%Y-%m-%dT%H:%M:%SZ)
gh workflow run "Deploy to Azure" --ref main
run=
for _ in $(seq 1 30); do
  sleep 5
  run=$(gh run list --workflow "Deploy to Azure" --event workflow_dispatch --limit 5 \
    --json databaseId,createdAt -q "[.[] | select(.createdAt >= \"$started\")][0].databaseId")
  [ -z "$run" ] || break
done
[ -n "$run" ] || { echo "The workflow run didn't start" >&2; exit 1; }
gh run watch "$run" --exit-status --interval 30

echo "Delete locks, the service health alert and the drill's access to the backups (infra/protect.bicep)"
# The PostgreSQL server gets its lock once it exists, which is once POSTGRES_ADMIN_PASSWORD is set
postgres=false
if [ -n "$(az resource list -g "$rg" --resource-type Microsoft.DBforPostgreSQL/flexibleServers --query "[0].name" -o tsv)" ]; then
  postgres=true
fi
az deployment group create -g "$rg" -n cbc-website-protect -f infra/protect.bicep -p postgres="$postgres" -o none
gh variable set AZURE_BACKUP_ACCOUNT \
  --body "$(az storage account list -g "$rg" --query "[?starts_with(name,'stbak')].name | [0]" -o tsv)"

site=$(az webapp list -g "$rg" --query "[0].defaultHostName" -o tsv)
cat <<EOF

Done: https://$site is running. A new site starts empty: docs/OPERATIONS.md, "Rebuilding from
scratch", covers restoring the backups, email (scripts/setup-email.ps1) and the domain.
Once the site has its content, check that the backups restore: gh workflow run "Restore drill"
EOF
