#!/usr/bin/env bash
# Waits for a copy of the site to answer: the health check (which proves Next.js, Payload and the
# database all work), the admin's sign-in page and the home page must each return 200. Tries every
# 5 seconds, each request giving up after 20, up to the given number of tries. Used by the deploy
# on the build it's about to deploy (scripts/preflight.sh), on the live site, and after a rollback.
#   bash scripts/check-site.sh <base URL> [tries, default 8]
set -uo pipefail
base=${1:?usage: check-site.sh <base URL> [tries]}
tries=${2:-8}
for i in $(seq 1 "$tries"); do
  all=yes
  line=""
  for path in /api/health /admin/login /; do
    code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 20 "$base$path" || true)
    line+=" $path -> $code"
    [ "$code" = 200 ] || all=
  done
  echo "try $i:$line"
  [ -n "$all" ] && exit 0
  [ "$i" -lt "$tries" ] && sleep 5
done
exit 1
