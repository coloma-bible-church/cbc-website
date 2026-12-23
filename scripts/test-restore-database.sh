#!/usr/bin/env bash
# Tests scripts/restore-database.sh on a throwaway PostgreSQL (the deploy workflow's "Tests on PostgreSQL" job),
# with stand-ins for `az` and `curl`: it restores a backup in place of what's there, in the safe order; keeps a
# jobs timer that was off, off; and with no name, a wrong one or a broken backup, changes nothing.
#
#   PG=postgres://user:password@localhost:5432 bash scripts/test-restore-database.sh
set -euo pipefail
: "${PG:?Set PG to a throwaway PostgreSQL server, without a database name}"
here=$(cd "$(dirname "$0")" && pwd)
t=$(mktemp -d)
trap 'rm -rf "$t"' EXIT
mkdir "$t/bin" "$t/dumps"
sql() { PG_URL=$PG/$1 bash "$here/pg.sh" psql -X -q -t -A -v ON_ERROR_STOP=1 -c "$2"; }

# The backup: a database with one table, and a row that says so
sql postgres 'drop database if exists cbc' && sql postgres 'create database cbc'
sql cbc "create table pages (title text); insert into pages values ('from the backup')"
PG_URL=$PG/cbc PG_DIR=$t/dumps bash "$here/pg.sh" pg_dump --format=custom --file=good.dump
echo 'not a dump' >"$t/dumps/broken.dump"
# What's there when the restore starts, with a table and a type the backup doesn't have
sql cbc "update pages set title = 'spoiled'; create type mood as enum ('bad'); create table extra (m mood)"

# Answers what the script asks of Azure, and notes what it changes
cat >"$t/bin/az" <<'SH'
#!/usr/bin/env bash
note() { echo "$*" >>"$T/changes"; }
case "$*" in
  'webapp list '*) echo "${APP:-app-test}" ;;
  'storage account list '*) echo stbaktest ;;
  'storage blob list '*) printf '%s\n' daily/2026-12-19T0817Z.dump monthly/2026-12-01T0817Z.dump daily/2026-12-20T0817Z.dump ;;
  'storage blob download '*)
    while [ "$1" != -n ]; do shift; done
    cp "$T/dumps/$(basename "$2")" "$4" ;;
  'webapp config appsettings list '*) echo "$PG/cbc?sslmode=disable" ;;
  'webapp show '*) echo site.example ;;
  'webapp stop '*) note stop ;;
  'webapp start '*) note start ;;
  'resource list '*'.id '*) echo timer-id ;;
  'resource list '*) echo logic-jobs-test ;;
  'resource show '*) cat "$T/timer" ;;
  'resource update '*) note "timer ${*: -3:1}"; sed 's/.*=//' <<<"${*: -3:1}" >"$T/timer" ;;
  'postgres flexible-server firewall-rule create '*) case "$*" in *192.0.2.1*) note close ;; *) note open ;; esac ;;
  *) echo "The stand-in az doesn't know: $*" >&2; exit 1 ;;
esac
SH
# This machine's address, and the site, which answers
cat >"$t/bin/curl" <<'SH'
#!/usr/bin/env bash
case "$*" in *ipify*) echo 203.0.113.7 ;; *site.example*) echo -n 200 ;; *) exit 1 ;; esac
SH
chmod +x "$t/bin/az" "$t/bin/curl"

# restore <expected exit> <expected changes, on one line> [backup]
restore() {
  local want_exit=$1 want=$2 got=0
  shift 2
  : >"$t/changes"
  T=$t PG=$PG GITHUB_ACTIONS='' PATH="$t/bin:$PATH" bash "$here/restore-database.sh" rg-test "$@" >"$t/out" 2>&1 || got=$?
  if [ "$got" != "$want_exit" ] || [ "$(paste -sd, "$t/changes")" != "$want" ]; then
    echo "Expected exit $want_exit and \"$want\"; got exit $got and \"$(paste -sd, "$t/changes")\":" >&2
    cat "$t/out" >&2
    exit 1
  fi
}
holds() {
  local got
  got=$(sql cbc "select title, to_regclass('extra') is not null from pages")
  if [ "$got" != "$1" ]; then echo "Expected the database to hold \"$1\"; it holds \"$got\"" >&2; exit 1; fi
}

echo Enabled >"$t/timer"
restore 0 ''
[ "$(sed -n 2p "$t/out")" = '- `daily/2026-12-20T0817Z.dump`' ]
restore 1 '' ../elsewhere.dump
APP=app-staging-test restore 1 '' daily/good.dump
restore 1 '' daily/broken.dump
grep -q 'the website is as it was' "$t/out"
holds 'spoiled|t'
restore 0 'open,timer properties.state=Disabled,stop,start,timer properties.state=Enabled,close' daily/good.dump
holds 'from the backup|f'
# A timer someone had switched off stays off, and the script says so
echo Disabled >"$t/timer"
restore 0 'open,timer properties.state=Disabled,stop,start,close' daily/good.dump
grep -q 'jobs timer is off, as it was' "$t/out"
sql postgres 'drop database cbc'
echo "restore-database.sh behaves as expected."
