#!/usr/bin/env bash
# Replaces every password and key the live site has, and deploys, which gives the site the new ones. For when the
# site is hacked, or one may have leaked (docs/EMERGENCY.md). Everyone is signed out, and the site returns errors
# from the moment the storage keys change until the deploy finishes, about 25 minutes.
#
#   scripts/rotate-secrets.sh [--dry-run]
#
# Needs az and gh, signed in (az login, gh auth login). In Git Bash on Windows too. New values are made here and
# never shown. --dry-run says what it would do and changes nothing. Safe to run again.
#
# Not among them: the GroupMe bot's id, which only a new bot changes (docs/OPERATIONS.md, "GroupMe announcements"),
# and the staging site's own secrets. To renew one of those, delete it (gh secret delete <name> --env staging), run
# scripts/setup-staging.sh, which makes what's missing, and deploy to staging.
set -euo pipefail
rg=${RG:-rg-cbc-website}
dry=false
case "${1:-}" in
  '') ;;
  --dry-run) dry=true ;;
  *) echo "usage: rotate-secrets.sh [--dry-run]" >&2; exit 2 ;;
esac
run() {
  echo "+ $*"
  if [ "$dry" = false ]; then "$@"; fi
}

# Azure wants upper and lower case letters and digits in the PostgreSQL password; the others take any text
secret() {
  node -e "
    let s = ''
    while (!/[A-Z]/.test(s) || !/[a-z]/.test(s) || !/[0-9]/.test(s))
      s = require('crypto').randomBytes(48).toString('base64').replace(/[^A-Za-z0-9]/g, '')
    process.stdout.write(s)"
}
for name in PAYLOAD_SECRET PREVIEW_SECRET CRON_SECRET POSTGRES_ADMIN_PASSWORD; do
  value=$(secret)
  # On its standard input, not its command line, where other programs could read it
  run gh secret set "$name" < <(printf %s "$value")
done
# The media's and the recordings' accounts, whose keys the site holds. Not the backups' or the releases'.
accounts=$(az storage account list -g "$rg" --query "[].name" -o tsv | tr -d '\r')
for account in $accounts; do
  case "$account" in stbak* | strel*) continue ;; esac
  run az storage account keys renew -g "$rg" -n "$account" --key primary -o none
  run az storage account keys renew -g "$rg" -n "$account" --key secondary -o none
done
run gh workflow run "Deploy to Azure" --ref main
echo
echo "The site works again once that deploy finishes: gh run watch"
