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

echo "2/5  CloudKit key…"
if [ ! -f "$KEYS/.ck_key_set" ]; then npx --yes wrangler@latest secret put CK_PRIVATE_KEY < "$KEYS/ck_private_pkcs8.pem" && touch "$KEYS/.ck_key_set"; fi

echo "3/5  Guest-token secret…"
if [ ! -f "$KEYS/.token_secret_set" ]; then
  openssl rand -base64 48 | npx --yes wrangler@latest secret put TOKEN_SECRET
  touch "$KEYS/.token_secret_set"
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

echo "5/5  Deploying…"
npx --yes wrangler@latest deploy
echo
echo "Done. Test: https://forkthevote.com/join/?code=ZZZZZZ"
