#!/usr/bin/env bash
# Prints the jobs timer's state in resource group $1 (Enabled or Disabled), for the deploys to keep:
# main.bicep would otherwise switch it back on, undoing an emergency stop (docs/OPERATIONS.md,
# "Pausing the scheduled jobs"). A resource group without one yet (a first deploy) prints Enabled.
set -euo pipefail
rg=${1:?usage: jobs-timer-state.sh <resource group>}
id=$(az resource list -g "$rg" --resource-type Microsoft.Logic/workflows \
  --query "[?starts_with(name, 'logic-jobs-')].id | [0]" -o tsv | tr -d '\r')
if [ -z "$id" ]; then
  echo Enabled
  exit 0
fi
state=$(az resource show --ids "$id" --query properties.state -o tsv | tr -d '\r')
case "$state" in
  Enabled | Disabled) echo "$state" ;;
  *) echo "::error::The jobs timer's state is '$state', not Enabled or Disabled" >&2; exit 1 ;;
esac
