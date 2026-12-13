#!/bin/sh
# Creates the Realtime TURN key for shared sessions and puts it on the Worker as its secrets
# TURN_KEY_ID and TURN_KEY_API_TOKEN, in one step: Cloudflare returns a key's API token only when
# the key is created (the Terraform resource kept no token), so the two must never be separate.
# Values pass through the environment and stdin only; nothing is printed or written to a file.
#   CLOUDFLARE_API_TOKEN=... ./turn-key.sh <account id> <worker name> <key name>
set -eu
ACCOUNT=$1 WORKER=$2 NAME=$3
cd "$(dirname "$0")/.."
API="https://api.cloudflare.com/client/v4/accounts/$ACCOUNT/calls/turn_keys"
AUTH="Authorization: Bearer $CLOUDFLARE_API_TOKEN"
# A key from an earlier run whose token is lost: remove it, so only the one in use exists.
for uid in $(curl -fsS "$API" -H "$AUTH" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{for(const k of JSON.parse(s).result??[])if(k.name===process.argv[1])console.log(k.uid)})' "$NAME"); do
  curl -fsS -X DELETE "$API/$uid" -H "$AUTH" >/dev/null
done
created=$(curl -fsS -X POST "$API" -H "$AUTH" -H "content-type: application/json" -d "{\"name\":\"$NAME\"}")
uid=$(printf %s "$created" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>process.stdout.write(JSON.parse(s).result?.uid ?? ""))')
printf %s "$uid" | ./node_modules/.bin/wrangler secret put TURN_KEY_ID --name "$WORKER" >/dev/null
# The create response holds the token as `secret` (and only there). Read it first, so a missing one stops the script instead of setting an empty secret.
token=$(printf %s "$created" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const k=JSON.parse(s).result?.secret;if(!k)process.exit(3);process.stdout.write(k)})')
[ -n "$uid" ] && [ -n "$token" ]
printf %s "$token" | ./node_modules/.bin/wrangler secret put TURN_KEY_API_TOKEN --name "$WORKER" >/dev/null
echo "created TURN key $NAME and set TURN_KEY_ID and TURN_KEY_API_TOKEN on $WORKER"
