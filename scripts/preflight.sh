#!/usr/bin/env bash
# Starts a release on the deploy's runner against the live database, with the web app's own
# settings, and checks that it answers (scripts/check-site.sh) and can draw bulletin previews
# (/api/health/previews) before the deploy puts it on the live site. A release that can't start, as
# when its migrations fail, or can't draw previews, is never deployed, and the site keeps the
# build it has.
#
# The release runs in a container that sees only its own folder and the app's settings: not the
# runner's files (the job's Azure sign-in, GitHub tokens, the tools later steps run), processes or
# environment. So its code, and every npm package in it, gets what it would get on App Service,
# though the job has signed in to Azure. (A separate user isn't enough: the runner image leaves
# /opt, where the Azure CLI and Node live, writable by everyone.) The container is removed after.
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
# Node 24 on Debian, as App Service runs it (linuxFxVersion in main.bicep); pinned like the backup's
# PostgreSQL image. Update the digest with: docker buildx imagetools inspect node:24-bookworm-slim
image=node:24-bookworm-slim@sha256:c86ecead9e55a5210ac1727de38a4ca840bf03dcaf34dc9749addbf383b1920c

# Captured first, so a failure stops the script before anything could be printed unmasked.
# Prints the values to mask, one per line, and writes the app's settings to the file named.
work=$(mktemp -d)
app_settings="$work/settings.json"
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
  // Settings known to be public; every other value is masked, so a new secret is masked too.
  // (Masking SITE_ENVIRONMENT would hide the words "production" and "staging" all through the log.)
  const PUBLIC = /^(NEXT_PUBLIC_SERVER_URL|NEXT_TELEMETRY_DISABLED|ALLOW_FIRST_USER|SITE_ENVIRONMENT|AZURE_\w+_CONTAINER_NAME|AZURE_\w+_BASEURL)$/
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

mkdir "$work/app"
unzip -q "$zip" -d "$work/app"
# Loads the settings into the release's environment as it starts, so they're never on a command
# line or in the container's own description
cat >"$work/load-settings.cjs" <<'JS'
Object.assign(process.env, JSON.parse(require('fs').readFileSync('/run/preflight/settings.json', 'utf8')))
JS

trap 'docker rm -f preflight >/dev/null 2>&1 || true' EXIT
# As App Service starts it (appCommandLine in main.bicep). The release's folder is the only thing it
# can write, besides a scratch /tmp; it has no Linux capabilities and can't gain any; its port is
# published on the runner's loopback only.
docker run --detach --name preflight \
  --user "$(id -u):$(id -g)" --cap-drop ALL --security-opt no-new-privileges \
  --read-only --tmpfs /tmp --pids-limit 512 \
  --volume "$work/app:/app" --workdir /app \
  --volume "$app_settings:/run/preflight/settings.json:ro" \
  --volume "$work/load-settings.cjs:/run/preflight/load-settings.cjs:ro" \
  --env HOME=/tmp --env PORT=3000 --env HOSTNAME=0.0.0.0 \
  --publish 127.0.0.1:3000:3000 \
  "$image" node --require /run/preflight/load-settings.cjs server.js >/dev/null

# Its first start connects to the database and runs any new migrations, so give it a few minutes
if bash "$(dirname "$0")/check-site.sh" http://127.0.0.1:3000 "${PREFLIGHT_SECONDS:-300}"; then
  echo "The new build started against the live database and answered."
  # Bulletin previews need pdf.js and a native canvas, which only show they work in the packaged
  # build, on App Service's own Node image: the build draws a small made-up page
  previews=$(curl -s -o /dev/null -w '%{http_code}' --max-time 120 \
    http://127.0.0.1:3000/api/health/previews || true)
  if [ "$previews" = 200 ]; then
    echo "It can draw bulletin previews."
    exit 0
  fi
  echo "::error::The new build can't draw bulletin previews (/api/health/previews answered" \
    "$previews), so it won't be deployed; the site keeps the build it has. Its output follows," \
    "with secrets masked."
  docker logs --tail 100 preflight 2>&1 || true
  exit 1
fi
echo "::error::The new build didn't start properly against the live database, so it won't be" \
  "deployed; the site keeps the build it has. Its output follows, with secrets masked."
docker logs --tail 100 preflight 2>&1 || true
live=$(curl -s -o /dev/null -w '%{http_code}' --max-time 20 "${SITE:-}/api/health" || true)
if [ -n "${SITE:-}" ] && [ "$live" != 200 ]; then
  echo "::warning::The live site's health check fails too ($live), so the database or Azure may" \
    "be the problem rather than the build."
fi
exit 1
