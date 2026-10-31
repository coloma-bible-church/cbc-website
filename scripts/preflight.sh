#!/usr/bin/env bash
# Starts a release on the deploy's runner against the live database, with the web app's own
# settings, and checks that it answers (scripts/check-site.sh) before the deploy puts it on the
# live site. A release that can't start, as when Cosmos DB turned away a 26th collection on
# 2026-10-30, is never deployed, and the site keeps the build it has.
#
# The release runs as a user of its own, with nothing but the app's settings, so its code (and
# every npm package in it) can't reach the job's Azure sign-in, GitHub tokens or environment: it
# gets what it would get on App Service, even though the job has signed in to Azure.
#
# What starting does to the live database happens here instead of on App Service: Payload connects
# and makes any missing collections and indexes, and onInit runs. They stay even if the build is
# never deployed. Jobs don't run (only the Logic App's timer runs them), and no email can be sent
# (the Microsoft Graph sender needs App Service's identity).
#
#   az webapp config appsettings list -g <group> -n <app> -o json | bash scripts/preflight.sh <zip>
#
# Every setting but a few known to be public is masked in the log before anything is printed: the
# repository's logs may be public. SITE, if set, is the live site, checked when the build fails.
set -euo pipefail
zip=${1:?usage: preflight.sh <release.zip>, with the app settings JSON on stdin}
settings=$(cat)

# Captured first, so a failure stops the script before anything could be printed unmasked.
# Prints the values to mask, one per line, and writes the app's settings to the file named.
dir=$(mktemp -d)
app_settings="$dir.json"
secrets=$(node -e '
  const fs = require("fs")
  let settings
  try {
    settings = JSON.parse(fs.readFileSync(0, "utf8"))
  } catch {
    // Not the error itself, which would quote the settings
    console.error("The app settings could not be read as JSON")
    process.exit(1)
  }
  // Settings known to be public; every other value is masked, so a new secret is masked too
  const PUBLIC = /^(NEXT_PUBLIC_SERVER_URL|NEXT_TELEMETRY_DISABLED|ALLOW_FIRST_USER|AZURE_\w+_CONTAINER_NAME|AZURE_\w+_BASEURL)$/
  const found = new Set()
  const env = {}
  for (const { name, value } of settings) {
    // App Service'"'"'s own settings, not the app'"'"'s
    if (/^(WEBSITES?_|SCM_)/.test(name)) continue
    env[name] = value ?? ""
    if (!value || PUBLIC.test(name)) continue
    found.add(value)
    // The parts an error could print on their own: a database password, as written in its URL
    // and decoded, and storage account keys
    for (const [, password] of value.matchAll(/:\/\/[^:/@]+:([^@]+)@/g)) {
      found.add(password)
      try { found.add(decodeURIComponent(password)) } catch {}
    }
    for (const [, key] of value.matchAll(/AccountKey=([^;]+)/g)) found.add(key)
  }
  fs.writeFileSync(process.argv[1], JSON.stringify(env), { mode: 0o600 })
  for (const secret of found) console.log(secret)
' "$app_settings" <<<"$settings")
while IFS= read -r secret; do
  if [ -n "$secret" ]; then echo "::add-mask::$secret"; fi
done <<<"$secrets"

unzip -q "$zip" -d "$dir"
# Loads the settings into the release's environment as it starts: they're never on a command line
cat >"$dir/.preflight-settings.cjs" <<'JS'
Object.assign(process.env, JSON.parse(require('fs').readFileSync(process.env.PREFLIGHT_SETTINGS, 'utf8')))
JS
sudo useradd --system --no-create-home --shell /usr/sbin/nologin preflight 2>/dev/null || true
sudo chown -R preflight "$dir" "$app_settings"
log=$(mktemp)
# As App Service starts it (appCommandLine in main.bicep), on a port of the runner's own, with an
# empty environment apart from these
sudo -u preflight env -i PATH="$PATH" HOME="$dir" PORT=3000 HOSTNAME=127.0.0.1 \
  PREFLIGHT_SETTINGS="$app_settings" \
  sh -c 'cd "$1" && exec node --require ./.preflight-settings.cjs server.js' sh "$dir" \
  >"$log" 2>&1 &
trap 'sudo pkill -u preflight 2>/dev/null || true' EXIT

# Its first start connects to Cosmos DB and checks every index, so give it a few minutes
if bash "$(dirname "$0")/check-site.sh" http://127.0.0.1:3000 300; then
  echo "The new build started against the live database and answered."
  exit 0
fi
echo "::error::The new build didn't start properly against the live database, so it won't be" \
  "deployed; the site keeps the build it has. Its output follows, with secrets masked."
tail -n 100 "$log"
live=$(curl -s -o /dev/null -w '%{http_code}' --max-time 20 "${SITE:-}/api/health" || true)
if [ -n "${SITE:-}" ] && [ "$live" != 200 ]; then
  echo "::warning::The live site's health check fails too ($live), so the database or Azure may" \
    "be the problem rather than the build."
fi
exit 1
