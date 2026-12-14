#!/bin/bash
# Deploys the Fork the Vote relay and website to forkthevote.com.
# Run from Terminal:  bash ~/Desktop/ForkTheVote/Website/worker/deploy.sh
set -e
cd "$(dirname "$0")"
KEYS="$HOME/Desktop/ForkTheVote/Keys"

if ! command -v npx >/dev/null; then
  echo "Node.js is needed. Install it from https://nodejs.org (LTS), then run this again."; exit 1
fi

echo "1/5  Signing in to Cloudflare (a browser window opens; choose adam@borbole.com)…"
npx --yes wrangler@latest whoami 2>/dev/null | grep -qi "associated with" || npx --yes wrangler@latest login

echo "2/5  Uploading the CloudKit private key as a secret…"
if [ ! -f "$KEYS/.ck_key_set" ]; then npx --yes wrangler@latest secret put CK_PRIVATE_KEY < "$KEYS/ck_private_pkcs8.pem" && touch "$KEYS/.ck_key_set"; fi

if [ ! -f "$KEYS/.token_secret_set" ]; then
  echo "3/5  Creating the guest-token secret…"
  openssl rand -base64 48 | npx --yes wrangler@latest secret put TOKEN_SECRET
  touch "$KEYS/.token_secret_set"
else
  echo "3/5  Guest-token secret already set."
fi

echo "4/5  Apple Maps key (for Suggest nearby)…"
MAPS_P8=$(ls "$KEYS"/Maps/AuthKey_*.p8 2>/dev/null | head -1 || true)
if [ -n "$MAPS_P8" ] && [ ! -f "$KEYS/.maps_key_set" ]; then
  MAPS_ID=$(basename "$MAPS_P8" .p8); MAPS_ID=${MAPS_ID#AuthKey_}
  npx --yes wrangler@latest secret put MAPS_PRIVATE_KEY < "$MAPS_P8"
  printf %s "$MAPS_ID" | npx --yes wrangler@latest secret put MAPS_KEY_ID
  touch "$KEYS/.maps_key_set"
elif [ -z "$MAPS_P8" ]; then
  echo "     No key in Keys/Maps yet. Nearby stays off on the web until it's added."
fi

echo "4b   Google Places server key (Premium details for browser guests)…"
GKEY="$KEYS/Google/places_server_key.txt"
if [ -f "$GKEY" ] && [ ! -f "$KEYS/.google_key_set" ]; then
  tr -d ' \n\r' < "$GKEY" | npx --yes wrangler@latest secret put GOOGLE_PLACES_SERVER_KEY
  touch "$KEYS/.google_key_set"
elif [ ! -f "$GKEY" ]; then
  echo "     No key in Keys/Google yet. Browser guests see the Premium teaser until it's added."
else
  echo "     Already set."
fi

echo "4c   Password for the private stats page…"
SPW="$KEYS/stats_password.txt"
if [ ! -f "$SPW" ]; then
  openssl rand -base64 24 | tr -d '/+=\n' | cut -c1-20 > "$SPW"; chmod 600 "$SPW"
fi
if [ ! -f "$KEYS/.stats_pw_set" ]; then
  tr -d ' \n\r' < "$SPW" | npx --yes wrangler@latest secret put STATS_PASSWORD
  touch "$KEYS/.stats_pw_set"
else
  echo "     Already set."
fi

echo "5/5  Deploying…"
npx --yes wrangler@latest deploy
echo
echo "Done. Test: https://forkthevote.com/join/?code=ZZZZZZ"
echo "Stats: https://forkthevote.com/stats  (any user name; password is in Keys/stats_password.txt)"
