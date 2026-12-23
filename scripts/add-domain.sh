#!/usr/bin/env bash
# Gives a web app a domain of its own, with App Service's free certificate, and waits until it loads
# over HTTPS. Run it again if it stops partway: it does only what's left.
#
#   scripts/add-domain.sh <resource group> <web app> <hostname>
#
# First, in Cloudflare's DNS, for a hostname like preview.colomabible.org:
#   CNAME  preview        <web app>.azurewebsites.net   DNS only (gray cloud), for good
#   TXT    asuid.preview  what this prints: az webapp show -g <resource group> -n <web app> \
#                           --query customDomainVerificationId -o tsv
# Afterward, tell the site: gh variable set SITE_URL --body https://<hostname> (STAGING_SITE_URL for staging), then
# deploy. Not before: it calls itself by that address, and signing in there works only after the deploy. The
# certificate is DigiCert's, so if the domain ever gets CAA records, one must be 0 issue "digicert.com".
set -euo pipefail

if [[ $# -ne 3 ]]; then
  sed -n '2,13s/^# \{0,1\}//p' "$0"
  exit 1
fi
group=$1 app=$2 host=$3

echo "Adding $host to $app…"
az webapp config hostname add -g "$group" --webapp-name "$app" --hostname "$host" -o none

thumbprint() {
  az webapp config ssl show -g "$group" --certificate-name "$host" --query thumbprint -o tsv 2>/dev/null | tr -d '\r'
}
print=$(thumbprint || true)
if [[ -z $print ]]; then
  echo "Asking for its certificate, which can take 10 minutes…"
  # Azure CLI 2.91 fails to read Azure's "in progress" answer though the request went through, so
  # its message is shown only if no certificate comes
  asked=$(az webapp config ssl create -g "$group" -n "$app" --hostname "$host" -o none 2>&1) || true
  for _ in {1..60}; do
    print=$(thumbprint || true)
    [[ -n $print ]] && break
    sleep 15
  done
  if [[ -z $print ]]; then
    echo "No certificate after 15 minutes. Azure said:" >&2
    tail -5 <<<"$asked" >&2
    exit 1
  fi
fi

echo "Turning on HTTPS…"
# Not `az webapp config ssl bind`, which stops with an error in Azure CLI 2.91
id=$(az webapp show -g "$group" -n "$app" --query id -o tsv | tr -d '\r')
az rest --method put -o none \
  --url "https://management.azure.com$id/hostNameBindings/$host?api-version=2024-04-01" \
  --body "{\"properties\":{\"siteName\":\"$app\",\"hostNameType\":\"Verified\",\"sslState\":\"SniEnabled\",\"thumbprint\":\"$print\"}}"

# Azure's servers get the certificate one after another, so wait until none refuses
steady=0
for _ in {1..90}; do
  if curl -fsS -o /dev/null --max-time 20 "https://$host/api/health" 2>/dev/null; then
    steady=$((steady + 1))
  else
    steady=0
  fi
  [[ $steady -ge 12 ]] && break
  sleep 4
done
if [[ $steady -lt 12 ]]; then
  echo "https://$host doesn't load reliably yet. Wait a few minutes and run this again." >&2
  exit 1
fi
echo "https://$host works."
