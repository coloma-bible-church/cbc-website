#!/usr/bin/env bash
# Runs one of the scripts that work on the site's own data (import-sermons.ts, clean-up-recordings.ts, voiceprints.ts,
# set-speakers.ts, regenerate-media-copies.ts) from your computer, on the staging site or the live one. It opens that site's
# database to your computer, gives the script the site's database, storage and secret, and closes the database again,
# also when the script fails or you stop it with Ctrl+C.
#
#   scripts/run-on-site.sh staging|live <script> [the script's own options]
#   scripts/run-on-site.sh staging scripts/voiceprints.ts --limit 5
#
# Run it from the repository's root, on `main` as it's deployed, after `pnpm install`, signed in with `az login`.
# In Git Bash on Windows too. Try staging first, and a script's --dry-run before the real thing.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
case "${1:-}" in
  staging) rg=rg-cbc-website-staging ;;
  live) rg=rg-cbc-website ;;
  *) sed -n '2,12s/^# \{0,1\}//p' "$0" >&2; exit 2 ;;
esac
script=${2:?which script? like scripts/voiceprints.ts}
if [ ! -f "$script" ]; then
  echo "There's no $script: run this from the repository's root" >&2
  exit 2
fi
shift 2
# import-sermons.ts's: people have corrected the sermons here since they were imported
if [[ " $* " == *' --overwrite '* ]]; then
  echo "Not with --overwrite: it would put the old site's mistakes back over what's been corrected here" >&2
  exit 2
fi

app=$(az webapp list -g "$rg" --query "[0].name" -o tsv | tr -d '\r')
settings=$(az webapp config appsettings list -g "$rg" -n "$app" --query "[].[name,value]" -o tsv | tr -d '\r')
trap 'bash "$here/pg-firewall.sh" close "$rg" admin' EXIT
bash "$here/pg-firewall.sh" open "$rg" admin
# Only where its data is, and the secret Payload won't start without: nothing to post to GroupMe with. In the
# environment, not on a command line, where other programs could read the keys.
while IFS=$'\t' read -r name value; do
  case "$name" in DATABASE_URL | PAYLOAD_SECRET | AZURE_*) export "$name=$value" ;; esac
done <<<"$settings"
echo "Running $script on $app"
pnpm payload run "$script" -- "$@"
