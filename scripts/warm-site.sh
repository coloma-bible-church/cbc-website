#!/usr/bin/env bash
# Visits the main pages of a copy of the site once, just after a deploy, so the first visitors don't wait while the
# new build loads each page's code and fills its empty data cache (every deploy starts with one: src/utilities/cache.ts),
# nor for Google on the events pages. Each page is asked for once, in turn, giving up after 30 seconds; a page that
# fails is only reported, since the deploy has already passed its smoke test (scripts/check-site.sh). Always exits 0.
# Used by deploy.yml and deploy-staging.yml after their smoke tests.
#   bash scripts/warm-site.sh <base URL>
set -uo pipefail
base=${1:?usage: warm-site.sh <base URL>}
# This month's and this year's events pages, in Coloma's time, as the site writes them (/events/2026/12)
month=$(TZ=America/Detroit date +%Y/%m)
for path in / /about /sermons /events /bulletins /resources /contact "/events/${month%/*}" "/events/$month"; do
  result=$(curl -s -o /dev/null -w '%{http_code} in %{time_total}s' --max-time 30 "$base$path" || true)
  echo "$path: ${result:-no answer}"
done
exit 0
