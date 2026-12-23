#!/usr/bin/env bash
# Puts one of the nightly backups in place of everything in the live site's database, in the order that's safe.
# What changed on the site since that backup is lost. The "Restore the database" workflow runs it
# (docs/EMERGENCY.md). So can an admin signed in with `az login`, on Linux, macOS or WSL, with Docker:
#
#   scripts/restore-database.sh <resource group>                                 # only lists the backups
#   scripts/restore-database.sh <resource group> daily/2026-12-20T0817Z.dump     # restores that one
#
#   1. Downloads the backup, and checks that it and the database can be read. Nothing has changed yet.
#   2. Switches off the jobs timer and stops the site, so nobody uses it while its database is empty.
#   3. Empties the database (scripts/empty-postgres.sql), the step that can't be undone, and restores the backup.
#   4. Starts the site, which runs any migrations newer than the backup, waits for it to answer, and switches
#      the jobs timer back on if it was on.
#
# If it stops partway, the site stays stopped: run it again, with the same backup or another.
#
# For a moment between two nightly backups, use PostgreSQL's own, which go back 35 days. This makes a second server
# as the first was then, with the same password:
#   az postgres flexible-server restore -g rg-cbc-website -n pg-restore-<date> --source-server pg-heedy36tgrl2q \
#     --restore-time <UTC, like 2026-12-20T14:30:00Z>
# Let your computer in (az postgres flexible-server firewall-rule create), dump it with scripts/pg.sh pg_dump, as
# .github/workflows/backup.yml does, upload the dump to the backup account's database/daily/, named like the others
# (the check for late backups reads the names), and restore that one with this script. Then delete the second
# server, which costs money while it exists.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
rg=${1:?usage: restore-database.sh <resource group> [<backup, like daily/2026-12-20T0817Z.dump>]}
backup=${2:-}

# The workflow shows these lines as its summary; everything else goes to the log
say() { echo "- $*"; }

app=$(az webapp list -g "$rg" --query "[0].name" -o tsv | tr -d '\r')
case "$app" in
  '') echo "There's no web app in $rg" >&2; exit 1 ;;
  # The backups hold people's details, which never go there: "Deploy to staging" takes them out first
  app-staging-*) echo "This is only for the live site, not staging" >&2; exit 1 ;;
esac
account=$(az storage account list -g "$rg" --query "[?starts_with(name,'stbak')].name | [0]" -o tsv | tr -d '\r')

if [ -z "$backup" ]; then
  say "The backups, newest first, named for when they were made (UTC). Run this again with one of these names."
  # Not the older .archive.gz ones, from the database before PostgreSQL, which this can't restore
  az storage blob list --account-name "$account" --auth-mode key --only-show-errors -c database --num-results '*' \
    --query "[?ends_with(name, '.dump')].name" -o tsv | tr -d '\r' | sort -t/ -k2 -r | sed 's/.*/- `&`/'
  exit 0
fi
if [[ ! $backup =~ ^(daily|monthly)/[A-Za-z0-9._-]+\.dump$ ]]; then
  echo "\"$backup\" isn't a backup's name, like daily/2026-12-20T0817Z.dump" >&2
  exit 1
fi

rule=admin
if [ -n "${GITHUB_ACTIONS:-}" ]; then rule=runner-restore; fi
work=$(mktemp -d)
opened=false
stage=before
finish() {
  local status=$?
  rm -rf "$work"
  if [ "$opened" = true ]; then bash "$here/pg-firewall.sh" close "$rg" "$rule" >&2 || true; fi
  if [ "$status" = 0 ]; then return; fi
  case "$stage" in
    before) say "It stopped before changing anything: the website is as it was." ;;
    stopped) say "**It stopped partway, so the website is still stopped and its jobs timer off.** Run this again, with the same backup or another." ;;
    started) say "**The backup is restored, but the website doesn't answer yet, and its jobs timer is off.** Read its log, as docs/EMERGENCY.md says." ;;
  esac
}
trap finish EXIT

# A client tool on the site's database. Errors can quote the data, so only the first shows, with names and
# values hidden: the workflow's log may be public
on_database() {
  if PG_URL=$url PG_DIR=$work bash "$here/pg.sh" "$@" >"$work/log" 2>&1; then return; fi
  { grep -m1 -i 'error' "$work/log" || echo "$1 failed"; } | sed -E 's/"[^"]*"/"…"/g' >&2
  return 1
}

az storage blob download --account-name "$account" --auth-mode key --only-show-errors -c database \
  -n "$backup" -f "$work/cbc.dump" -o none
tables=$(PG_DIR=$work bash "$here/pg.sh" pg_restore --list cbc.dump | grep -c ' TABLE DATA ')
url=$(az webapp config appsettings list -g "$rg" -n "$app" --query "[?name=='DATABASE_URL'].value | [0]" -o tsv | tr -d '\r')
if [ -n "${GITHUB_ACTIONS:-}" ]; then echo "::add-mask::$url" >&2; fi
opened=true
bash "$here/pg-firewall.sh" open "$rg" "$rule" >&2
on_database psql -X -q -c 'select 1'

timer=$(az resource list -g "$rg" --resource-type Microsoft.Logic/workflows \
  --query "[?starts_with(name, 'logic-jobs-')].name | [0]" -o tsv | tr -d '\r')
timer_was=$(bash "$here/jobs-timer-state.sh" "$rg")
set_timer() {
  if [ -z "$timer" ]; then return; fi
  az resource update -g "$rg" -n "$timer" --resource-type Microsoft.Logic/workflows \
    --set "properties.state=$1" -o none
}

stage=stopped
set_timer Disabled
az webapp stop -g "$rg" -n "$app"
say "The website is stopped, and its jobs timer is off."
on_database psql -X -q -v ON_ERROR_STOP=1 <"$here/empty-postgres.sql"
on_database pg_restore --dbname=cbc --no-owner --no-privileges --exit-on-error cbc.dump
say "Restored \`$backup\`: $tables tables."
az webapp start -g "$rg" -n "$app"
stage=started
host=$(az webapp show -g "$rg" -n "$app" --query defaultHostName -o tsv | tr -d '\r')
bash "$here/check-site.sh" "https://$host" 600 >&2
say "The website is running again."
if [ "$timer_was" = Enabled ]; then
  set_timer Enabled
  say "Its jobs timer is on again."
else
  say "**Its jobs timer is off, as it was before this ran.** Nothing scheduled runs until you switch it on, as docs/EMERGENCY.md says."
fi
