#!/usr/bin/env bash
# Opens the site's PostgreSQL server to the machine this runs on, or closes it again. The server's firewall
# lets in only the web app (main.bicep), so a workflow run that connects from GitHub's runner, or an admin
# running a script from their computer, opens a rule of its own for its public address first and closes it
# after. Closing points the rule at 192.0.2.1, an address no machine uses, rather than deleting it: the
# server's delete lock (infra/protect.bicep) covers its rules too.
#
#   scripts/pg-firewall.sh open|close <resource group> <rule>
#   scripts/pg-firewall.sh allow-app <resource group>
#
# Each rule has a fixed name, for the one workflow or person that uses it: runner-deploy (deploy.yml),
# runner-backup (backup.yml), runner-restore (restore-database.yml) and admin. A workflow's runs never overlap,
# so its rule is its own. The server is the site's own, named after its web app: a restore from PostgreSQL's own
# backups makes another in the group.
#
# allow-app (the deploy runs it after the Bicep template) lets in the web app's outbound addresses, one rule
# each, named app-<address with dashes>. Each change to a rule takes the server about a minute, even when
# nothing changes, so it lists the rules once and writes only for an address no app-* rule covers. Then, once
# every address is covered, it narrows the old every-address rule to 192.0.2.1. A deploy with nothing to do
# makes no changes. Rules for addresses the app has since lost stay, since the delete lock forbids deleting
# them: harmless, as they let in only addresses that were the app's. To close one: az postgres flexible-server
# firewall-rule create -g <resource group> --server-name <server> -n app-<address with dashes> \
#   --start-ip-address 192.0.2.1 --end-ip-address 192.0.2.1
#
# From your own computer, with psql or a script: `open <resource group> admin` first and `close` after
# (scripts/run-on-site.sh does both). psql needs PGSSLROOTCERT=system, or, where that finds no list, as on
# Windows, a PEM file with Azure's roots (scripts/pg.sh names them), since the site's DATABASE_URL has it check the
# server's certificate. A canceled workflow run may leave its rule open until the next: close it the same way.
set -euo pipefail

usage="Usage: $0 open|close <resource group> <rule>, or $0 allow-app <resource group>"
action=${1:?$usage}
rg=${2:?$usage}

app=$(az webapp list -g "$rg" --query "[0].name" -o tsv)
server=pg-${app#app-}

# The server turns away a change while another is under way (a runner's rule, say, set as this deploy's
# template finishes), so wait up to 15 minutes: try again every 30 seconds
set_rule() { # name start end
  local tries=30 try
  for try in $(seq "$tries"); do
    # Creating a rule that's there already changes it
    if az postgres flexible-server firewall-rule create -g "$rg" --server-name "$server" -n "$1" \
      --start-ip-address "$2" --end-ip-address "$3" -o none; then
      return 0
    fi
    if [ "$try" = "$tries" ]; then return 1; fi
    echo "Trying again in 30 seconds."
    sleep 30
  done
}

ip_number() { # a.b.c.d as one number
  local a b c d
  IFS=. read -r a b c d <<<"$1"
  echo $(((a << 24) + (b << 16) + (c << 8) + d))
}

case "$action" in
  allow-app)
    addresses=$(az webapp show -g "$rg" -n "$app" --query possibleOutboundIpAddresses -o tsv | tr ',' '\n' | tr -d '\r ' | sed '/^$/d')
    if [ -z "$addresses" ]; then
      echo "::error::Couldn't read $app's outbound addresses" >&2
      exit 1
    fi
    rules=$(az postgres flexible-server firewall-rule list -g "$rg" --server-name "$server" \
      --query "[].[name,startIpAddress,endIpAddress]" -o tsv | tr -d '\r')
    # Each address an app-* rule's range holds
    covered=()
    every_open=false
    while IFS=$'\t' read -r name start end; do
      case "$name" in
        app-*) covered+=("$(ip_number "$start") $(ip_number "$end")") ;;
        every-address) [ "$start" = 0.0.0.0 ] && [ "$end" = 255.255.255.255 ] && every_open=true ;;
      esac
    done <<<"$rules"
    added=0
    for ip in $addresses; do
      n=$(ip_number "$ip")
      found=false
      for range in "${covered[@]+"${covered[@]}"}"; do
        read -r lo hi <<<"$range"
        if [ "$n" -ge "$lo" ] && [ "$n" -le "$hi" ]; then found=true; break; fi
      done
      if [ "$found" = false ]; then
        set_rule "app-${ip//./-}" "$ip" "$ip"
        added=$((added + 1))
      fi
    done
    # Every address is covered now (set_rule gives up the script if it fails)
    if [ "$every_open" = true ]; then
      set_rule every-address 192.0.2.1 192.0.2.1
      echo "$server's every-address rule is narrowed to 192.0.2.1"
    fi
    echo "$server lets in $app's addresses: $added rule(s) added"
    exit 0
    ;;
  open)
    rule=${3:?$usage}
    # IPv4: the server's firewall takes nothing else
    ip=$(curl -4 -fsS --max-time 10 https://api.ipify.org ||
      curl -4 -fsS --max-time 10 https://checkip.amazonaws.com || true)
    ip=$(tr -d '[:space:]' <<<"$ip")
    if [[ ! $ip =~ ^[0-9]{1,3}(\.[0-9]{1,3}){3}$ ]]; then
      echo "::error::Couldn't find this machine's public IPv4 address" >&2
      exit 1
    fi
    ;;
  close) rule=${3:?$usage}; ip=192.0.2.1 ;;
  *) echo "$usage" >&2; exit 1 ;;
esac

set_rule "$rule" "$ip" "$ip" || exit 1
if [ "$action" = open ]; then
  echo "$server lets in $ip, by its $rule rule"
else
  echo "$server's $rule rule is closed"
fi
