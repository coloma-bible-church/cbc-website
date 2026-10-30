#!/usr/bin/env bash
# Starts a release on the deploy's runner against the live database, with the web app's own
# settings, and checks that it answers (scripts/check-site.sh) before the deploy puts it on the
# live site. A release that can't start, as when Cosmos DB turned away a 26th collection on
# 2026-10-30, is never deployed, and the site keeps the build it has.
#
# What starting does to the live database happens here instead of on App Service: Payload connects
# and makes any missing indexes, and onInit runs. Jobs don't run (only the Logic App's timer runs
# them), and no email can be sent (the Microsoft Graph sender needs App Service's identity).
#
#   az webapp config appsettings list -g <group> -n <app> -o json | bash scripts/preflight.sh <zip>
#
# Every secret in the settings is masked in the log before anything is printed: the repository's
# logs may be public.
set -euo pipefail
zip=${1:?usage: preflight.sh <release.zip>, with the app settings JSON on stdin}
settings=$(cat)

# Captured first, so a failure stops the script before anything could be printed unmasked
secrets=$(node -e '
  let settings
  try {
    settings = JSON.parse(require("fs").readFileSync(0, "utf8"))
  } catch {
    // Not the error itself, which would quote the settings
    console.error("The app settings could not be read as JSON")
    process.exit(1)
  }
  const found = new Set()
  for (const { name, value } of settings) {
    if (!value) continue
    // Whole secret values...
    if (/SECRET|KEY|PASSWORD|TOKEN|CONNECTION_STRING|DATABASE_URL/.test(name)) found.add(value)
    // ...and the parts an error could print on their own: a database password, as written in
    // its URL and decoded, and storage account keys
    for (const [, password] of value.matchAll(/:\/\/[^:/@]+:([^@]+)@/g)) {
      found.add(password)
      try { found.add(decodeURIComponent(password)) } catch {}
    }
    for (const [, key] of value.matchAll(/AccountKey=([^;]+)/g)) found.add(key)
  }
  for (const secret of found) console.log(secret)
' <<<"$settings")
# The app's settings, less App Service's own
app_settings=$(node -e '
  // Already read once above
  const settings = JSON.parse(require("fs").readFileSync(0, "utf8"))
  for (const { name, value } of settings) {
    if (!/^(WEBSITE_|SCM_)/.test(name)) console.log(`${name}=${value ?? ""}`)
  }
' <<<"$settings")
while IFS= read -r secret; do
  if [ -n "$secret" ]; then echo "::add-mask::$secret"; fi
done <<<"$secrets"
while IFS= read -r setting; do
  if [ -n "$setting" ]; then export "${setting?}"; fi
done <<<"$app_settings"

dir=$(mktemp -d)
unzip -q "$zip" -d "$dir"
log="$dir.log"
# As App Service starts it (appCommandLine in main.bicep), on a port of the runner's own
(cd "$dir" && PORT=3000 HOSTNAME=127.0.0.1 exec node server.js) >"$log" 2>&1 &
server=$!
trap 'kill "$server" 2>/dev/null || true' EXIT

# Its first start connects to Cosmos DB and checks every index, so give it a minute or two
if bash "$(dirname "$0")/check-site.sh" http://127.0.0.1:3000 12; then
  echo "The new build started against the live database and answered."
  exit 0
fi
echo "::error::The new build didn't start properly against the live database, so it won't be" \
  "deployed; the site keeps the build it has. Its output follows, with secrets masked."
tail -n 100 "$log"
exit 1
