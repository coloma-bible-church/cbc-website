#!/usr/bin/env bash
# Deletes everything in the restore drill's resource group (.github/workflows/restore-drill.yml):
# cancels any deployment still running there, which would otherwise recreate what's deleted, then
# deploys an empty template in Complete mode until nothing is left. Refuses any group that isn't a
# drill's, so it can never empty the site's own.
#
#   DRILL_RG=rg-cbc-website-drill SITE_RG=rg-cbc-website scripts/empty-drill-group.sh
set -euo pipefail

rg=${DRILL_RG:?Set DRILL_RG}
case "$rg" in
  *-drill) ;;
  *) echo "::error::$rg isn't a restore drill's resource group (its name must end in -drill)" >&2; exit 1 ;;
esac
if [ "$rg" = "${SITE_RG:-}" ]; then
  echo "::error::$rg is the site's own resource group" >&2
  exit 1
fi

empty="${RUNNER_TEMP:-${TMPDIR:-/tmp}}/empty-template.json"
echo '{"$schema":"https://schema.management.azure.com/schemas/2019-04-01/deploymentTemplate.json#","contentVersion":"1.0.0.0","resources":[]}' > "$empty"

# A database server can take 10 minutes or more to go
deadline=$((SECONDS + 45 * 60))
while :; do
  running=$(az deployment group list -g "$rg" \
    --query "[?properties.provisioningState=='Running' || properties.provisioningState=='Accepted'].name" -o tsv)
  for deployment in $running; do
    echo "Cancelling deployment $deployment"
    az deployment group cancel -g "$rg" -n "$deployment" || true
  done
  left=$(az resource list -g "$rg" --query 'length(@)' -o tsv)
  if [ "$left" = 0 ]; then
    echo "$rg is empty"
    exit 0
  fi
  if [ "$SECONDS" -ge "$deadline" ]; then
    echo "::error::$left resources are left in $rg; delete them so they don't keep costing money" >&2
    exit 1
  fi
  echo "Deleting $left resources in $rg"
  az deployment group create -g "$rg" -n "empty-$(date -u +%Y%m%d%H%M%S)" \
    --mode Complete --template-file "$empty" -o none || true
  sleep 20
done
