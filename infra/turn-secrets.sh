#!/bin/sh
# Puts the TURN key (turn.tf) on the Worker as its secrets, through wrangler: the values come in
# the environment from Terraform and are never printed or written to a file.
#   TURN_KEY_ID=... TURN_KEY_API_TOKEN=... ./turn-secrets.sh <worker name>
set -eu
WORKER=$1
cd "$(dirname "$0")/.."
printf %s "$TURN_KEY_ID" | ./node_modules/.bin/wrangler secret put TURN_KEY_ID --name "$WORKER" >/dev/null
printf %s "$TURN_KEY_API_TOKEN" | ./node_modules/.bin/wrangler secret put TURN_KEY_API_TOKEN --name "$WORKER" >/dev/null
echo "set TURN_KEY_ID and TURN_KEY_API_TOKEN on $WORKER"
