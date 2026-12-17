#!/usr/bin/env bash
# Zip deploys a release to the web app, trying again only when the failure looks temporary, as the
# deploy workflow's step does.
#
#   bash scripts/zip-deploy.sh <resource group> <app> <release.zip>
#
# Why it can try again: the deploy replaces the app's folder (--clean) with the same zip each time, so
# a repeat after a half-finished try ends in the same place. The preflight has already run this very
# build against the live database, so a bad build is rare here; and whatever the tries end in, the
# smoke test that follows judges the live site, not this script. A failure that isn't on the list
# below (a rejected zip, a build that App Service reports it couldn't start) stops at once, and so
# does the last try: the caller's rollback takes over, and the run fails.
#
# Temporary, from what App Service has been seen to do:
#   - Kudu (the deploy service) behind a gateway error: HTTP 502, 503 or 504, or a dropped connection.
#   - HTTP 409: an earlier try, or a canceled deploy, is still finishing; App Service takes one at a time.
#   - A ContainerStartupFailure, or "the site failed to start within 10 mins", once: a stale one has been
#     reported against a deploy that was fine. On a web app made minutes before (the staging site's first
#     deploy, 2026-12-16), the container had failed to start with nothing to run, and App Service reported
#     that against the first deploy, whose site had started minutes earlier. Tried a second time only, since a
#     build that really can't start would fail the same way again.
# DEPLOY_ATTEMPTS and DEPLOY_WAIT (seconds between tries) override the defaults, for the test.
set -uo pipefail
rg=${1:?usage: zip-deploy.sh <resource group> <app> <release.zip>}
app=${2:?usage: zip-deploy.sh <resource group> <app> <release.zip>}
zip=${3:?usage: zip-deploy.sh <resource group> <app> <release.zip>}
attempts=${DEPLOY_ATTEMPTS:-4}
wait_seconds=${DEPLOY_WAIT:-90}
log=$(mktemp)
trap 'rm -f "$log"' EXIT

# Prints why the failure in $log is worth another try, or nothing if it isn't
transient() {
  if grep -Eiq '(status code|http|error)[^0-9]{0,12}(502|503|504|409)\b|bad gateway|service unavailable|gateway time-?out|conflict.*deployment|deployment.*in progress|ConnectionError|Connection (aborted|reset)|RemoteDisconnected|Max retries exceeded|Read timed out' "$log"; then
    echo "a gateway or connection error from the deploy service"
  elif [ "$1" = 1 ] && grep -Eiq 'ContainerStartupFailure|site failed to start within|failed to start within the allotted time' "$log"; then
    echo "a container start failure, which can be stale"
  fi
}

for attempt in $(seq 1 "$attempts"); do
  echo "::group::Zip deploy, attempt $attempt of $attempts"
  # --clean empties the app's folder first, so Next.js' data cache (.next/cache) starts afresh
  az webapp deploy --resource-group "$rg" --name "$app" \
    --src-path "$zip" --type zip --clean true --track-status true 2>&1 | tee "$log"
  status=${PIPESTATUS[0]}
  echo "::endgroup::"
  if [ "$status" = 0 ]; then
    if [ "$attempt" -gt 1 ]; then echo "Deployed on attempt $attempt."; fi
    exit 0
  fi
  reason=$(transient "$attempt")
  if [ -z "$reason" ]; then
    echo "::error::The zip deploy failed, and not in a way that trying again would fix. Its output is above."
    exit 1
  fi
  if [ "$attempt" = "$attempts" ]; then
    echo "::error::The zip deploy failed $attempts times, the last from $reason. Its output is above."
    exit 1
  fi
  echo "::warning::Zip deploy attempt $attempt failed from $reason; trying again in $wait_seconds seconds."
  sleep "$wait_seconds"
done
