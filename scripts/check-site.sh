#!/usr/bin/env bash
# Waits for a copy of the site to answer: the health check (which proves Next.js, Payload and the
# database all work), the admin's sign-in page and the home page must each return 200. The admin is
# followed through its redirects, since a site with no accounts yet sends it to create-first-user.
# Tries every 5 seconds, each request giving up after 20, until the time limit. Used by the deploy
# on the build it's about to deploy (scripts/preflight.sh), on the live site, and after a rollback.
#   bash scripts/check-site.sh <base URL> [seconds, default 360]
set -uo pipefail
base=${1:?usage: check-site.sh <base URL> [seconds]}
deadline=$((SECONDS + ${2:-360}))
try=0
while :; do
  try=$((try + 1))
  all=yes
  line=""
  for path in /api/health /admin/login /; do
    follow=()
    if [ "$path" = /admin/login ]; then follow=(-L --max-redirs 3); fi
    code=$(curl -s "${follow[@]}" -o /dev/null -w '%{http_code}' --max-time 20 "$base$path" || true)
    line+=" $path -> $code"
    [ "$code" = 200 ] || all=
  done
  echo "try $try:$line"
  if [ -n "$all" ]; then exit 0; fi
  if [ "$SECONDS" -ge "$deadline" ]; then exit 1; fi
  sleep 5
done
