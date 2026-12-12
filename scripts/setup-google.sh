#!/usr/bin/env bash
# Lets the website read the church's Google files (the weekly bulletin, the events calendar) as a robot
# Google account, a "service account", with no key or password stored anywhere.
#
# How the site signs in: the web app already has an Azure identity, which it uses to send email. Google is
# told to trust tokens Microsoft issues for that one identity, and to let it act as the service account.
# The site then sees exactly what has been shared with the service account's address, and nothing else.
#
#   scripts/setup-google.sh [--dry-run]
#
# Needs, signed in beforehand:
#   - gcloud, as the church's Google account (webmaster@colomabible.org): gcloud auth login
#   - az, as an admin of the church's Microsoft 365 tenant, for the app registration below
#   - gh, as an admin of the repository, for the variables the deploy passes to the site
# --dry-run prints what it would do and changes nothing. Running it again changes only what's missing.
# In Git Bash on Windows, leave MSYS_NO_PATHCONV unset: gcloud's launcher needs its path converted.
# On a brand-new project, Google may refuse the identity pool for a few minutes after the APIs are turned
# on ("Permission 'iam.workloadIdentityPools.create' denied", even for the owner): wait, then run it again.
#
# Afterwards, share the bulletin Doc with the service account's address as a Viewer (never its folder),
# and the calendar with "See all event details". Docs/OPERATIONS.md, "Google", says more.
set -euo pipefail

RG=${RG:-rg-cbc-website}
REPO=${REPO:-coloma-bible-church/cbc-website}
POOL=azure
PROVIDER=church-tenant
SA_NAME=site-reader
APP_NAME='Coloma Bible Church website: Google access'

dry=false
if [ "${1:-}" = --dry-run ]; then dry=true; fi
run() {
  echo "+ $*"
  if [ "$dry" = false ]; then "$@"; fi
}

account=$(gcloud config get-value account 2>/dev/null)
if [ -z "$account" ]; then
  echo "gcloud isn't signed in: run gcloud auth login, as the church's Google account" >&2
  exit 1
fi
tenant=$(az account show --query tenantId -o tsv)
app=$(az webapp list -g "$RG" --query "[0].name" -o tsv)
principal=$(az webapp identity show -g "$RG" -n "$app" --query principalId -o tsv)
if [ -z "$principal" ]; then
  echo "$app has no Azure identity of its own" >&2
  exit 1
fi
# Google project ids are global and can't be renamed
project=${GOOGLE_PROJECT:-coloma-bible-church-website}
echo "Google account: $account; project: $project; web app: $app (identity $principal)"

# First, so a project id someone else has stops the script before anything else is made
# 1. Google: the project, and the APIs the site and the trust need. All free: no billing account.
if ! gcloud projects describe "$project" >/dev/null 2>&1; then
  run gcloud projects create "$project" --name="Coloma Bible Church website"
fi
run gcloud services enable --project "$project" \
  iam.googleapis.com iamcredentials.googleapis.com sts.googleapis.com \
  drive.googleapis.com calendar-json.googleapis.com
number=$(gcloud projects describe "$project" --format='value(projectNumber)' 2>/dev/null || true)
number=${number:-<project number>}

# 2. Microsoft: an app registration, which gives the web app's tokens for Google an audience Google can
# check. It has no permissions and no secret; it only names the tokens.
app_id=$(az ad app list --display-name "$APP_NAME" --query "[0].appId" -o tsv)
if [ -z "$app_id" ]; then
  run az ad app create --display-name "$APP_NAME" --sign-in-audience AzureADMyOrg -o none
  app_id=$(az ad app list --display-name "$APP_NAME" --query "[0].appId" -o tsv)
fi
audience="api://${app_id:-<new app id>}"
if [ -n "$app_id" ]; then
  if [ "$(az ad app show --id "$app_id" --query "identifierUris[0]" -o tsv)" != "$audience" ]; then
    run az ad app update --id "$app_id" --identifier-uris "$audience"
  fi
  # Microsoft only issues tokens for an app that has a service principal in the tenant
  if ! az ad sp show --id "$app_id" -o none 2>/dev/null; then
    run az ad sp create --id "$app_id" -o none
  fi
fi

# 3. The service account the site acts as. No key is ever made for it.
sa="$SA_NAME@$project.iam.gserviceaccount.com"
if ! gcloud iam service-accounts describe "$sa" --project "$project" >/dev/null 2>&1; then
  run gcloud iam service-accounts create "$SA_NAME" --project "$project" \
    --display-name="Coloma Bible Church website" \
    --description="Reads what's shared with it: the weekly bulletin (Viewer) and the events calendar"
fi

# 4. The trust: tokens Microsoft issues in the church's tenant, for the audience above, and only for the
# web app's own identity (its "sub"). Any other identity's tokens are refused before anything else.
if ! gcloud iam workload-identity-pools describe "$POOL" --location=global --project "$project" >/dev/null 2>&1; then
  run gcloud iam workload-identity-pools create "$POOL" --location=global --project "$project" \
    --display-name="Azure" --description="The church's Microsoft tenant"
fi
if ! gcloud iam workload-identity-pools providers describe "$PROVIDER" --workload-identity-pool="$POOL" \
  --location=global --project "$project" >/dev/null 2>&1; then
  run gcloud iam workload-identity-pools providers create-oidc "$PROVIDER" --project "$project" \
    --location=global --workload-identity-pool="$POOL" --display-name="Church tenant" \
    --issuer-uri="https://sts.windows.net/$tenant/" --allowed-audiences="$audience" \
    --attribute-mapping="google.subject=assertion.sub" \
    --attribute-condition="assertion.sub == '$principal'"
fi
# Only that identity may act as the service account
run gcloud iam service-accounts add-iam-policy-binding "$sa" --project "$project" \
  --role=roles/iam.workloadIdentityUser \
  --member="principal://iam.googleapis.com/projects/$number/locations/global/workloadIdentityPools/$POOL/subject/$principal" \
  -q --format=none

# 5. What the deploy passes to the site. None of these is a secret.
run gh variable set GOOGLE_AUDIENCE --repo "$REPO" --body "$audience"
run gh variable set GOOGLE_WORKLOAD_PROVIDER --repo "$REPO" \
  --body "projects/$number/locations/global/workloadIdentityPools/$POOL/providers/$PROVIDER"
run gh variable set GOOGLE_SERVICE_ACCOUNT --repo "$REPO" --body "$sa"

echo
echo "Done. Now share, as described in docs/OPERATIONS.md:"
echo "  - the bulletin Doc with $sa as a Viewer, with Notify people unticked (the Doc only, never its folder)"
echo "  - the calendar with $sa, with See all event details"
