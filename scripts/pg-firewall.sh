#!/usr/bin/env bash
# Opens the site's PostgreSQL server to the machine this runs on, or closes it again. The server's firewall
# lets in only the web app (main.bicep), so a workflow run that connects from GitHub's runner, or an admin
# running a script from their computer, opens a rule of its own for its public address first and closes it
# after. Closing points the rule at 192.0.2.1, an address no machine uses, rather than deleting it: the
# server's delete lock (infra/protect.bicep) covers its rules too.
#
#   scripts/pg-firewall.sh open|close <resource group> <rule>
#
# Each rule has a fixed name, for the one workflow or person that uses it: runner-deploy (deploy.yml),
# runner-backup (backup.yml) and admin. A workflow's runs never overlap, so its rule is its own. The server is
# the site's own, named after its web app: a restore from PostgreSQL's own backups makes another in the group.
set -euo pipefail

usage="Usage: $0 open|close <resource group> <rule>"
action=${1:?$usage}
rg=${2:?$usage}
rule=${3:?$usage}

case "$action" in
  open)
    # IPv4: the server's firewall takes nothing else
    ip=$(curl -4 -fsS --max-time 10 https://api.ipify.org ||
      curl -4 -fsS --max-time 10 https://checkip.amazonaws.com || true)
    ip=$(tr -d '[:space:]' <<<"$ip")
    if [[ ! $ip =~ ^[0-9]{1,3}(\.[0-9]{1,3}){3}$ ]]; then
      echo "::error::Couldn't find this machine's public IPv4 address" >&2
      exit 1
    fi
    ;;
  close) ip=192.0.2.1 ;;
  *) echo "$usage" >&2; exit 1 ;;
esac

app=$(az webapp list -g "$rg" --query "[0].name" -o tsv)
server=pg-${app#app-}
# The server turns away a change while another is under way. A deploy sets its 23 rules one at a time,
# which can keep it busy for many minutes, so wait up to 15: try again every 30 seconds
tries=30
for try in $(seq "$tries"); do
  # Creating a rule that's there already changes it
  if az postgres flexible-server firewall-rule create -g "$rg" --server-name "$server" -n "$rule" \
    --start-ip-address "$ip" --end-ip-address "$ip" -o none; then
    break
  fi
  if [ "$try" = "$tries" ]; then exit 1; fi
  echo "Trying again in 30 seconds."
  sleep 30
done
if [ "$action" = open ]; then
  echo "$server lets in $ip, by its $rule rule"
else
  echo "$server's $rule rule is closed"
fi
