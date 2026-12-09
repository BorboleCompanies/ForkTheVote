#!/bin/bash
# Deploys the Fork the Vote relay and website to forkthevote.com.
# Run from Terminal:  bash ~/Desktop/ForkTheVote/Website/worker/deploy.sh
set -e
cd "$(dirname "$0")"
KEYS="$HOME/Desktop/ForkTheVote/Keys"

if ! command -v npx >/dev/null; then
  echo "Node.js is needed. Install it from https://nodejs.org (LTS), then run this again."; exit 1
fi

echo "1/4  Signing in to Cloudflare (a browser window opens; choose adam@borbole.com)…"
npx --yes wrangler@latest login

echo "2/4  Uploading the CloudKit private key as a secret…"
npx --yes wrangler@latest secret put CK_PRIVATE_KEY < "$KEYS/ck_private_pkcs8.pem" || true

if [ ! -f "$KEYS/.token_secret_set" ]; then
  echo "3/4  Creating the guest-token secret…"
  openssl rand -base64 48 | npx --yes wrangler@latest secret put TOKEN_SECRET
  touch "$KEYS/.token_secret_set"
else
  echo "3/4  Guest-token secret already set."
fi

echo "4/4  Deploying…"
npx --yes wrangler@latest deploy
echo
echo "Done. Test: https://forkthevote.com/.well-known/apple-app-site-association"
