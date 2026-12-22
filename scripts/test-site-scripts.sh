#!/usr/bin/env bash
# Tests scripts/run-on-site.sh and scripts/rotate-secrets.sh with stand-ins for `az`, `gh`, `pnpm` and `curl` (the
# deploy workflow's checks job): a data script gets the site's database, storage and secret and nothing else, and the
# database is closed after it, also when it fails; and every key is replaced, none is shown, and a dry run changes
# nothing.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
t=$(mktemp -d)
trap 'rm -rf "$t"' EXIT
mkdir "$t/bin"
cat >"$t/bin/az" <<'SH'
#!/usr/bin/env bash
case "$*" in
  'webapp list '*) echo app-test ;;
  'webapp config appsettings list '*)
    printf '%s\t%s\n' DATABASE_URL postgres://u:p@db/cbc PAYLOAD_SECRET s3cret AZURE_STORAGE_CONNECTION_STRING 'AccountKey=a/b==;x=y' GROUPME_BOT_ID bot ;;
  'storage account list '*) printf '%s\n' sttest staudtest stbaktest streltest ;;
  'postgres flexible-server firewall-rule create '*) case "$*" in *192.0.2.1*) echo close ;; *) echo open ;; esac >>"$T/did" ;;
  'storage account keys renew '*) echo "renew $8 ${10}" >>"$T/did" ;;
  *) echo "The stand-in az doesn't know: $*" >&2; exit 1 ;;
esac
SH
cat >"$t/bin/pnpm" <<'SH'
#!/usr/bin/env bash
echo "$DATABASE_URL $PAYLOAD_SECRET $AZURE_STORAGE_CONNECTION_STRING ${GROUPME_BOT_ID:-no bot}: $*" >>"$T/did"
exit "${FAIL:-0}"
SH
cat >"$t/bin/gh" <<'SH'
#!/usr/bin/env bash
case "$*" in
  'secret set '*) value=$(cat); echo "$value" >>"$T/values"; echo "secret $3 ${#value}" >>"$T/did" ;;
  *) echo "gh $*" >>"$T/did" ;;
esac
SH
printf '#!/usr/bin/env bash\necho 203.0.113.7\n' >"$t/bin/curl"
chmod +x "$t"/bin/*

# try <expected exit> <script> [arguments]: runs it from the repository's root, noting what it does in $t/did
try() {
  local want=$1 script=$2 got=0
  shift 2
  : >"$t/did"
  (cd "$here/.." && T=$t PATH="$t/bin:$PATH" bash "scripts/$script" "$@") >"$t/out" 2>&1 || got=$?
  if [ "$got" != "$want" ]; then
    echo "Expected $script $* to exit $want; got $got" >&2
    cat "$t/out" >&2
    exit 1
  fi
}
did() {
  if [ "$(cat "$t/did")" != "$1" ]; then
    printf 'Expected:\n%s\nIt did:\n%s\n' "$1" "$(cat "$t/did")" >&2
    exit 1
  fi
}

unset GROUPME_BOT_ID PAYLOAD_SECRET
ran='open
postgres://u:p@db/cbc s3cret AccountKey=a/b==;x=y no bot: payload run scripts/voiceprints.ts -- --limit 5
close'
try 0 run-on-site.sh staging scripts/voiceprints.ts --limit 5
did "$ran"
FAIL=3 try 3 run-on-site.sh live scripts/voiceprints.ts --limit 5
did "$ran"
try 2 run-on-site.sh live scripts/import-sermons.ts --old-site x.json --overwrite
did ''
try 2 run-on-site.sh elsewhere scripts/voiceprints.ts
did ''

try 0 rotate-secrets.sh --dry-run
did ''
try 0 rotate-secrets.sh
sed -i -E 's/^(secret [A-Z_]+) (3[2-9]|[4-6][0-9])$/\1 long/' "$t/did"
did 'secret PAYLOAD_SECRET long
secret PREVIEW_SECRET long
secret CRON_SECRET long
secret POSTGRES_ADMIN_PASSWORD long
renew sttest primary
renew sttest secondary
renew staudtest primary
renew staudtest secondary
gh workflow run Deploy to Azure --ref main'
if grep -qFf "$t/values" "$t/out"; then
  echo "rotate-secrets.sh showed a new secret" >&2
  exit 1
fi
echo "run-on-site.sh and rotate-secrets.sh behave as expected."
