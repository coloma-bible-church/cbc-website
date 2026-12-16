#!/usr/bin/env bash
# Tests scripts/zip-deploy.sh with a stand-in `az` (the deploy workflow's checks job): a gateway error is
# tried again, a success after it passes, a rejected zip stops at once, a stale start failure (or a site
# reported as not started in time) is tried once more but not twice, and the last try's failure fails the
# script.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
t=$(mktemp -d)
trap 'rm -rf "$t"' EXIT
mkdir "$t/bin"
# Each call prints the next line of $t/script ("<exit code>|<output>") and counts itself in $t/calls
cat >"$t/bin/az" <<'SH'
#!/usr/bin/env bash
n=$(($(cat "$T/calls" 2>/dev/null || echo 0) + 1))
echo "$n" >"$T/calls"
line=$(sed -n "${n}p" "$T/script")
echo "${line#*|}"
exit "${line%%|*}"
SH
chmod +x "$t/bin/az"

# run <expected exit> <expected calls> <script lines...>
run() {
  local want_exit=$1 want_calls=$2 got
  shift 2
  printf '%s\n' "$@" >"$t/script"
  rm -f "$t/calls"
  set +e
  T=$t PATH="$t/bin:$PATH" DEPLOY_WAIT=0 bash "$here/zip-deploy.sh" rg app release.zip >"$t/out" 2>&1
  got=$?
  set -e
  if [ "$got" != "$want_exit" ] || [ "$(cat "$t/calls")" != "$want_calls" ]; then
    echo "Expected exit $want_exit after $want_calls calls; got exit $got after $(cat "$t/calls")." >&2
    cat "$t/out" >&2
    exit 1
  fi
}

run 0 1 '0|Deployment successful'
run 0 3 '1|Status Code: 502, Details: Bad Gateway' '1|ConnectionError: Connection aborted' '0|ok'
run 1 1 '1|ERROR: Deployment failed because the zip is not valid'
run 1 4 '1|Status Code: 503, Details: Service Unavailable' '1|Status Code: 502' '1|Status Code: 504' '1|Status Code: 502'
run 0 2 '1|Deployment failed: ContainerStartupFailure' '0|ok'
run 1 2 '1|ContainerStartupFailure' '1|ContainerStartupFailure'
run 0 2 '1|Raw Error   : Deployment failed because the site failed to start within 10 mins.' '0|ok'
run 1 2 '1|the site failed to start within 10 mins' '1|the site failed to start within 10 mins'
run 0 2 '1|Status Code: 409, Conflict: deployment in progress' '0|ok'
echo "zip-deploy.sh behaves as expected."
