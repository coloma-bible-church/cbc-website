#!/usr/bin/env bash
# Sets up the staging site (docs/OPERATIONS.md, "Staging"): a test copy of the website in a resource group of its
# own, which the "Deploy to staging" workflow puts any branch on. This script makes nothing that costs money; the
# workflow's first run builds the site, which costs about $30 a month from then on.
#
#   scripts/setup-staging.sh [--dry-run] [--new-passwords] [--accounts-file <path>]
#
# Run from the repository's root, after scripts/setup-azure.sh, by someone who is an Owner of the Azure
# subscription and an admin of the GitHub repository, signed in to both CLIs (az login, gh auth login). In Git
# Bash on Windows too. Safe to run again: it adds only what's missing, and sets the test accounts' passwords again
# from the accounts file.
#
#   1. Azure (infra/staging.bicep): the rg-cbc-website-staging resource group; id-cbc-website-staging, the
#      identity the staging deploys sign in as, trusted only for jobs in the GitHub environment "staging" and a
#      Contributor on that group only; and for the restore drill's identity, which refreshes the staging site's
#      data from the backups, Contributor on that group and read access to the backups' voice-models container.
#   2. GitHub: the "staging" environment, which only main may deploy to, with its secrets: the identity's client
#      id, and the staging site's own PAYLOAD_SECRET, PREVIEW_SECRET, CRON_SECRET and PostgreSQL password, made
#      here and never shown. Their names start with STAGING_, so a missing one can never fall back to the live
#      site's repository secret of the same name. And the STAGING_RESOURCE_GROUP variable.
#   3. The test accounts' passwords, for an admin (staging-admin@example.test) and an editor
#      (staging-editor@example.test). Made the first time, or with --new-passwords, into the accounts file
#      (~/.cbc-website/staging-accounts.txt unless --accounts-file says otherwise: outside the repository, so it
#      can't be committed), never printed, and set as the environment's STAGING_ADMIN_PASSWORD and
#      STAGING_EDITOR_PASSWORD secrets, which each deploy to staging gives the accounts. Keep the file, or copy the
#      passwords into a password manager and delete it: GitHub never shows a secret again.
#
# Two things only a person can add, both optional, each followed by a deploy to staging:
#   - Its address, staging.colomabible.org: run scripts/add-domain.sh, then set the STAGING_SITE_URL variable.
#   - The church's calendar, which staging can't sign in to but may read with an API key, since it's public. At
#     https://console.cloud.google.com/apis/credentials?project=coloma-bible-church-website, make an API key, restrict
#     it to the Google Calendar API only, then: gh secret set STAGING_GOOGLE_CALENDAR_API_KEY --env staging
#
# To take the staging site down, which is the only way to stop paying for it (this script brings it back):
#   az group delete -n rg-cbc-website-staging
#   az identity delete -g rg-cbc-website-identity -n id-cbc-website-staging
#   gh api -X DELETE "repos/{owner}/{repo}/environments/staging"
#   gh variable delete STAGING_RESOURCE_GROUP
# Then delete its DNS records and the accounts file, its access to send email in Exchange (the Website Mail.Send
# assignment and the service principal named for its web app, which scripts/setup-email.ps1 makes), and the drill
# identity's access to the backups' voice-models container.
#
# --dry-run prints what it would do and changes nothing. Every value made here reaches gh on its standard input,
# never on a command line, where other processes could read it.
set -euo pipefail
export MSYS_NO_PATHCONV=1 # Git Bash would otherwise rewrite /subscriptions/... arguments

rg=rg-cbc-website
identity_rg=rg-cbc-website-identity
staging_rg=rg-cbc-website-staging
location=centralus
environment=staging
accounts_file=$HOME/.cbc-website/staging-accounts.txt
dry=false
new_passwords=false
while [ $# -gt 0 ]; do
  case "$1" in
    --dry-run) dry=true; shift ;;
    --new-passwords) new_passwords=true; shift ;;
    --accounts-file) accounts_file=$2; shift 2 ;;
    *) echo "Unknown option $1" >&2; exit 2 ;;
  esac
done

run() {
  echo "+ $*"
  if [ "$dry" = false ]; then "$@"; fi
}

repo=$(gh repo view --json nameWithOwner -q .nameWithOwner)
subscription=$(az account show --query name -o tsv)
echo "Setting up the staging site for $repo in the Azure subscription \"$subscription\", resource group $staging_rg"

# The restore drill's identity refreshes the staging site's data, so setup-azure.sh must have run
if ! az identity show -g "$identity_rg" -n id-cbc-website-drill -o none 2>/dev/null; then
  echo "There's no id-cbc-website-drill identity in $identity_rg: run scripts/setup-azure.sh first" >&2
  exit 1
fi
if ! gh variable list --repo "$repo" --json name -q '.[].name' | grep -qx AZURE_BACKUP_ACCOUNT; then
  echo "Warning: the AZURE_BACKUP_ACCOUNT variable isn't set, so refreshing the staging site's data will fail." \
    "scripts/setup-azure.sh sets it once the site is deployed." >&2
fi

# GitHub's OIDC token for a job in an environment names the repository and its owner by name and id, and the
# environment, so a renamed or recreated repository, or a job outside the environment, can't sign in as it
owner_id=$(gh api "repos/$repo" -q .owner.id)
repo_id=$(gh api "repos/$repo" -q .id)
subject="repo:${repo%/*}@$owner_id/${repo#*/}@$repo_id:environment:$environment"

echo
echo "1. Azure: the staging resource group, its deploy identity and the refresh's access (infra/staging.bicep)"
deploy=(az deployment sub create -l "$location" -n cbc-website-staging -f infra/staging.bicep
  -p location="$location" appResourceGroup="$rg" identityResourceGroup="$identity_rg"
  stagingResourceGroup="$staging_rg" githubSubject="$subject" --query properties.outputs.clientId.value -o tsv)
echo "+ ${deploy[*]}"
client_id='<the client id of id-cbc-website-staging>'
if [ "$dry" = false ]; then client_id=$("${deploy[@]}" | tr -d '\r'); fi

echo
echo "2. GitHub: the $environment environment, which only main may deploy to"
if [ "$dry" = true ]; then
  echo "+ gh api -X PUT repos/$repo/environments/$environment (deployment branches: chosen ones only)"
else
  gh api -X PUT "repos/$repo/environments/$environment" --input - --silent <<'JSON'
{"deployment_branch_policy": {"protected_branches": false, "custom_branch_policies": true}}
JSON
fi
# On an HTTP error, as before the environment exists, gh prints GitHub's answer instead: only a success counts
if ! branches=$(gh api "repos/$repo/environments/$environment/deployment-branch-policies" \
  -q '.branch_policies[] | select(.type == "branch") | .name' 2>/dev/null); then
  branches=
fi
if ! grep -qx main <<<"$branches"; then
  run gh api -X POST "repos/$repo/environments/$environment/deployment-branch-policies" \
    -f name=main -f type=branch --silent
fi
if [ -n "$(grep -vx main <<<"$branches" || true)" ]; then
  echo "Warning: the $environment environment also lets these branches deploy, which it shouldn't:" \
    "$(grep -vx main <<<"$branches" | tr '\n' ' ')" >&2
fi

# A value made here, given to gh on its standard input
set_secret() { # <name>, with the value on stdin
  if [ "$dry" = true ]; then
    cat >/dev/null
    echo "+ gh secret set $1 --env $environment (its value on standard input, not shown)"
  else
    gh secret set "$1" --env "$environment" --repo "$repo"
  fi
}
random_hex() { node -e "process.stdout.write(require('crypto').randomBytes(32).toString('hex'))"; }

printf %s "$client_id" | set_secret AZURE_STAGING_CLIENT_ID
# Made once and kept: a new PAYLOAD_SECRET signs everyone out of the staging site, and the deploy gives the
# PostgreSQL server and the site a new password together
if ! secrets=$(gh secret list --env "$environment" --repo "$repo" --json name -q '.[].name' 2>/dev/null); then
  secrets=
fi
for name in STAGING_PAYLOAD_SECRET STAGING_PREVIEW_SECRET STAGING_CRON_SECRET; do
  if ! grep -qx "$name" <<<"$secrets"; then random_hex | set_secret "$name"; fi
done
# Azure wants upper and lower case letters and digits in it
if ! grep -qx STAGING_POSTGRES_ADMIN_PASSWORD <<<"$secrets"; then
  node -e "
    let p = ''
    while (!/[A-Z]/.test(p) || !/[a-z]/.test(p) || !/[0-9]/.test(p))
      p = require('crypto').randomBytes(32).toString('base64').replace(/[^A-Za-z0-9]/g, '')
    process.stdout.write(p)" | set_secret STAGING_POSTGRES_ADMIN_PASSWORD
fi
run gh variable set STAGING_RESOURCE_GROUP --repo "$repo" --body "$staging_rg"

echo
echo "3. The test accounts' passwords, from $accounts_file"
if [ "$new_passwords" = true ] || [ ! -s "$accounts_file" ]; then
  if [ "$dry" = true ]; then
    echo "+ would make new passwords for both test accounts, into $accounts_file"
  else
    mkdir -p "$(dirname "$accounts_file")"
    password() { node -e "process.stdout.write(require('crypto').randomBytes(24).toString('base64url'))"; }
    admin=$(password)
    editor=$(password)
    # Readable only by you (on Windows, your user folder already is)
    (
      umask 077
      {
        echo '# The staging site'"'"'s test accounts (docs/OPERATIONS.md, "Staging"). Private: never commit or share it.'
        echo '# scripts/setup-staging.sh sets these as GitHub secrets; each data refresh gives them to the accounts.'
        echo 'STAGING_ADMIN_EMAIL=staging-admin@example.test'
        printf 'STAGING_ADMIN_PASSWORD=%s\n' "$admin"
        echo 'STAGING_EDITOR_EMAIL=staging-editor@example.test'
        printf 'STAGING_EDITOR_PASSWORD=%s\n' "$editor"
      } >"$accounts_file.new"
    )
    mv "$accounts_file.new" "$accounts_file"
    chmod 600 "$accounts_file" 2>/dev/null || true
    unset admin editor
    echo "  made new passwords, in $accounts_file"
  fi
fi
if [ -s "$accounts_file" ]; then
  for account in ADMIN EDITOR; do
    value=$(sed -n "s/^STAGING_${account}_PASSWORD=//p" "$accounts_file" | head -n 1 | tr -d '\r')
    if [ -z "$value" ]; then
      echo "There's no STAGING_${account}_PASSWORD in $accounts_file: run again with --new-passwords" >&2
      exit 1
    fi
    printf %s "$value" | set_secret "STAGING_${account}_PASSWORD"
  done
  unset value
fi

cat <<EOF

Done$([ "$dry" = true ] && echo ' (a dry run: nothing changed)'). Next:
  1. Build the staging site and give it the newest production data, with people's details taken out (the
     first run takes 30 to 45 minutes, most of it adding the database's firewall rules):
       gh workflow run "Deploy to staging" --ref main -f ref=main -f refresh_data=true
  2. Open the address in the run's summary, and sign in at /admin as staging-admin@example.test or
     staging-editor@example.test, with the passwords in $accounts_file.
  3. So that everyone else can sign in with their own account, by asking the staging site for a password
     reset, have the Microsoft 365 admin run this once (docs/OPERATIONS.md, "Staging"):
       pwsh -File scripts/setup-email.ps1 -Admin <their Microsoft 365 admin address> -Staging
To try out a branch or pull request: gh workflow run "Deploy to staging" --ref main -f ref=<branch>
EOF
