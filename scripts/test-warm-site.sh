#!/usr/bin/env bash
# Tests scripts/warm-site.sh with a stand-in `curl` (the deploy workflow's checks job): it asks for each main page and
# this month's and year's events pages once, in Coloma's time, carries on past a page that fails or never answers, and
# still exits 0.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
t=$(mktemp -d)
trap 'rm -rf "$t"' EXIT
mkdir "$t/bin"
# Notes each address it's asked for; /about fails as curl does when a site never answers, /sermons answers 500
cat >"$t/bin/curl" <<'SH'
#!/usr/bin/env bash
url=${*: -1}
echo "$url" >>"$T/asked"
case "$url" in
  */about) echo -n '000 in 30.000s'; exit 28 ;;
  */sermons) echo -n '500 in 0.200s' ;;
  *) echo -n '200 in 0.100s' ;;
esac
SH
chmod +x "$t/bin/curl"

set +e
T=$t PATH="$t/bin:$PATH" bash "$here/warm-site.sh" https://site.example >"$t/out" 2>&1
got=$?
set -e
month=$(TZ=America/Detroit date +%Y/%m)
expected=$(printf 'https://site.example%s\n' / /about /sermons /events /bulletins /resources /contact \
  "/events/${month%/*}" "/events/$month")
fail() {
  echo "$1" >&2
  cat "$t/out" >&2
  exit 1
}
[ "$got" = 0 ] || fail "Expected exit 0; got $got."
[ "$(cat "$t/asked")" = "$expected" ] || fail "Expected it to ask for:
$expected
It asked for:
$(cat "$t/asked")"
grep -qx '/about: 000 in 30.000s' "$t/out" || fail 'Expected it to report the page that never answered.'
grep -qx '/sermons: 500 in 0.200s' "$t/out" || fail 'Expected it to report the page that failed.'
echo "warm-site.sh behaves as expected."
