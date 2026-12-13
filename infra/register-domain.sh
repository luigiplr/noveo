#!/bin/sh
# Registers a domain through Cloudflare Registrar's API, once: a domain already registered on
# the account is left alone. The Terraform provider has no registration resource yet
# (cloudflare/terraform-provider-cloudflare#7470), so main.tf runs this.
#   CLOUDFLARE_API_TOKEN=... ./register-domain.sh <account id> <domain>
set -eu
ACCOUNT=$1 DOMAIN=$2
API="https://api.cloudflare.com/client/v4/accounts/$ACCOUNT/registrar"
AUTH="Authorization: Bearer $CLOUDFLARE_API_TOKEN"
if curl -fsS "$API/registrations?per_page=50" -H "$AUTH" | grep -q "\"$DOMAIN\""; then
  echo "$DOMAIN is already registered on this account"; exit 0
fi
check=$(curl -fsS -X POST "$API/domain-check" -H "$AUTH" -H "content-type: application/json" -d "{\"domains\":[\"$DOMAIN\"]}")
echo "$check" | grep -q '"registrable":true' || { echo "$DOMAIN is not registrable: $check" >&2; exit 1; }
echo "registering $DOMAIN: $(echo "$check" | sed -E 's/.*"registration_cost":"([^"]+)".*/US$\1/')"
curl -fsS -X POST "$API/registrations" -H "$AUTH" -H "content-type: application/json" -d "{\"domain_name\":\"$DOMAIN\",\"auto_renew\":true}"
echo
