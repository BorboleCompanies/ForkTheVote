# Fork the Vote relay

Cloudflare Worker that lets web (and App Clip) guests join Multiple Devices votes.
It serves the site, the API under `/api`, short links `/v/CODE`, and the
apple-app-site-association file for Universal Links and the App Clip.

## Deploy
1. `cd worker && npx wrangler login` (Borbole Cloudflare account)
2. In CloudKit Dashboard > Fork the Vote container > Tokens & Keys > Server-to-Server Keys,
   add a key with the contents of `ck_public.pem`. Copy the Key ID into `wrangler.toml` (CK_KEY_ID).
3. `npx wrangler secret put CK_PRIVATE_KEY` and paste `ck_private_pkcs8.pem`.
4. `npx wrangler secret put TOKEN_SECRET` and paste a long random string.
5. `npx wrangler deploy`

Test: `node test/logic.test.mjs` (vote logic must match OnlineModels.swift).
