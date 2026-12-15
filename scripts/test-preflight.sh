#!/usr/bin/env bash
# Tests scripts/preflight.sh on a GitHub runner (the deploy workflow's checks job) with a stand-in
# release and made-up settings: one that answers passes, one that doesn't is stopped, and so is one
# that can't draw bulletin previews; the release gets the settings, and the secrets among them are
# masked while the public ones aren't.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
t=$(mktemp -d)
trap 'rm -rf "$t"' EXIT

# A release whose server answers every address with the given status (/api/health/previews with the
# second, if given), and won't start without its settings, as the real one wouldn't
release() {
  rm -rf "$t/release" "$t/release.zip" && mkdir "$t/release"
  cat >"$t/release/server.js" <<JS
if (process.env.PAYLOAD_SECRET !== 'made-up-payload-secret') {
  console.error('The settings did not arrive')
  process.exit(1)
}
require('http')
  .createServer((req, res) => {
    res.statusCode = req.url === '/api/health/previews' ? ${2:-$1} : $1
    res.end()
  })
  .listen(Number(process.env.PORT), process.env.HOSTNAME)
JS
  (cd "$t/release" && zip -qr "$t/release.zip" .)
}
settings='[
  {"name": "PAYLOAD_SECRET", "value": "made-up-payload-secret"},
  {"name": "DATABASE_URL", "value": "postgres://account:bWFkZS11cA%3D%3D@db.example.test:5432/cbc?sslmode=verify-full"},
  {"name": "NEXT_TELEMETRY_DISABLED", "value": "1"},
  {"name": "SITE_ENVIRONMENT", "value": "production"},
  {"name": "WEBSITE_WARMUP_PATH", "value": "/api/health"}
]'

release 200
out=$(bash "$here/preflight.sh" "$t/release.zip" <<<"$settings")
grep -qx '::add-mask::made-up-payload-secret' <<<"$out"
grep -qx '::add-mask::bWFkZS11cA%3D%3D' <<<"$out"
grep -qx '::add-mask::bWFkZS11cA==' <<<"$out"
if grep -qx '::add-mask::1' <<<"$out" || grep -qx '::add-mask::production' <<<"$out"; then
  echo "A public setting was masked" >&2
  exit 1
fi
echo "A release that answers passes."

release 500
if PREFLIGHT_SECONDS=15 bash "$here/preflight.sh" "$t/release.zip" <<<"$settings" >"$t/out" 2>&1; then
  echo "A release that doesn't answer passed" >&2
  exit 1
fi
grep -q "didn't start properly" "$t/out"
echo "A release that doesn't answer is stopped."

release 200 503
if PREFLIGHT_SECONDS=15 bash "$here/preflight.sh" "$t/release.zip" <<<"$settings" >"$t/out" 2>&1; then
  echo "A release that can't draw bulletin previews passed" >&2
  exit 1
fi
grep -q "can't draw bulletin previews" "$t/out"
echo "A release that can't draw bulletin previews is stopped."
