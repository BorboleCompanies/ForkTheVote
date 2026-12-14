// Fork the Vote relay (Cloudflare Worker).
//
// Lets web and App Clip guests take part in a Multiple Devices vote. Phones keep
// writing to CloudKit themselves; this Worker writes only the Player records of
// guests it created, using a CloudKit server-to-server key. All vote logic stays
// on the devices (see web/logic.js and OnlineModels.swift).
//
// Routes
//   GET  /api/game/:code          the game and its players
//   POST /api/join                { code, name, playerId?, token? } -> { playerId, token }
//   POST /api/player              { code, playerId, token, fields } -> { ok }
//   GET  /api/details?code=&key=  Premium place details for a pick in that vote (Google)
//   GET  /stats, /stats.json      private hosted-vote counts (password: STATS_PASSWORD)
//   GET  /.well-known/apple-app-site-association
//   everything else -> static site (join page, web vote) from the assets binding
//
// Settings (wrangler.toml [vars] and secrets)
//   CK_CONTAINER   iCloud.com.borbole.ForkTheVote
//   CK_ENV         production | development
//   CK_KEY_ID      key ID from CloudKit Dashboard (not secret)
//   CK_PRIVATE_KEY secret: PKCS#8 PEM of the server-to-server private key
//   TOKEN_SECRET   secret: random string used to sign guest tokens
//   TEAM_ID        T8LWG3V8MA
//   GOOGLE_PLACES_SERVER_KEY  secret: Google Places API (New) key for /api/details
//   STATS_PASSWORD secret: password for /stats

import { nearby, geocode } from "./nearby.js";
import { details } from "./details.js";
import { stats } from "./stats.js";

const CODE_RE = /^[A-Z0-9]{6}$/;
const MAX_PLAYERS = 8;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    try {
      if (url.pathname === '/.well-known/apple-app-site-association') return aasa(env);
      if (url.pathname === '/stats' || url.pathname === '/stats.json') return stats(request, env, url, ck);
      if (url.pathname === '/lunch' || url.pathname === '/lunch/') return lunchRedirect(request);
      if (url.pathname === '/team' || url.pathname === '/team/') return lunchRedirect(request, TEAM_CODE);
      if (url.pathname === '/game' || url.pathname === '/game/') return lunchRedirect(request, GAME_CODE);
      if (url.pathname.startsWith('/api/')) {
        if (request.method === 'OPTIONS') return cors(new Response(null, { status: 204 }), request);
        const response = await api(request, env, url);
        return cors(response, request);
      }
      // Short invite links: /v/ABC234 serves the join page with a personal link preview
      // ("Sam invited you to vote on dinner" + the Fork the Vote card), then the page
      // switches its address to /join/?code=ABC234.
      const short = url.pathname.match(/^\/v\/([A-Za-z0-9]{6})\/?$/);
      if (short) {
        const code = short[1].toUpperCase();
        if (!env.ASSETS) return Response.redirect(`${url.origin}/join/?code=${code}`, 302);
        return invitePage(env, url, code);
      }
      if (env.ASSETS) return env.ASSETS.fetch(request);
      return new Response('Not found', { status: 404 });
    } catch (err) {
      const status = err.status || 500;
      const body = { error: err.public || 'Something went wrong. Try again.' };
      if (status === 500) console.error(err.stack || err);
      return cors(json(body, status), request);
    }
  },
};

// MARK: - API

async function api(request, env, url) {
  const parts = url.pathname.split('/').filter(Boolean); // ['api', ...]
  if (request.method === 'GET' && parts[1] === 'game' && parts[2]) {
    const code = cleanCode(parts[2]);
    const game = await fetchGame(env, code);
    if (!game) throw fail(404, 'No vote with that code. Check it and try again.');
    const players = await fetchPlayers(env, code);
    return json({ game, players }, 200, { 'Cache-Control': 'no-store' });
  }
  if (request.method === 'GET' && parts[1] === 'nearby') return nearby(env, url, fail, json);
  if (request.method === 'GET' && parts[1] === 'geocode') return geocode(env, url, fail, json);
  if (request.method === 'GET' && parts[1] === 'details') return details(env, url, fail, json, fetchPlayers, cleanCode);
  if (request.method === 'POST' && parts[1] === 'join') return join(env, await body(request));
  if (request.method === 'POST' && parts[1] === 'player') return updatePlayer(env, await body(request));
  throw fail(404, 'Not found');
}

async function join(env, input) {
  const code = cleanCode(input.code);
  const name = cleanName(input.name);
  const game = await fetchGame(env, code);
  if (!game || game.cancelled) throw fail(404, 'No vote with that code. Check it and try again.');
  const players = await fetchPlayers(env, code);

  // Rejoining with a valid token keeps your earlier picks.
  if (input.playerId && input.token && await validToken(env, code, input.playerId, input.token)) {
    const existing = players.find(p => p.id === input.playerId);
    if (existing) {
      await saveFields(env, code, input.playerId, { name, left: 0 }, 'forceUpdate');
      return json({ playerId: input.playerId, token: input.token });
    }
  }
  if (game.started) throw fail(409, 'That vote has already started.');
  if (players.filter(p => !p.left).length >= MAX_PLAYERS) throw fail(409, 'That vote is full (8 people).');

  // The App Clip picks its own ID (same form as ours), so its shared screens know "me".
  const wanted = /^web-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(input.playerId || '') ? input.playerId : null;
  if (wanted && players.some(p => p.id === wanted)) throw fail(403, 'This phone is no longer part of that vote. Join again.');
  const playerId = wanted || 'web-' + crypto.randomUUID();
  await saveFields(env, code, playerId, {
    gameCode: code, playerID: playerId, name, joinedAt: { value: Date.now(), type: 'TIMESTAMP' },
    picks: '[]', picksDone: 0, veto: '-', vetoDone: 0, ranking: '[]', rankDone: 0,
    tiebreaks: '{}', left: 0, hostedBy: '',
  }, 'create');
  return json({ playerId, token: await makeToken(env, code, playerId) });
}

/** A guest changes their own record. Only these fields, with sane sizes. */
async function updatePlayer(env, input) {
  const code = cleanCode(input.code);
  const playerId = String(input.playerId || '');
  if (!playerId.startsWith('web-') || !(await validToken(env, code, playerId, input.token))) {
    throw fail(403, 'This browser is no longer part of that vote. Join again.');
  }
  const f = input.fields || {};
  const out = {};
  if ('picks' in f) out.picks = JSON.stringify(cleanPicks(f.picks));
  if ('picksDone' in f) out.picksDone = f.picksDone ? 1 : 0;
  if ('veto' in f) out.veto = f.veto == null ? '-' : cleanKey(f.veto, true);
  if ('vetoDone' in f) out.vetoDone = f.vetoDone ? 1 : 0;
  if ('ranking' in f) out.ranking = JSON.stringify(cleanKeys(f.ranking));
  if ('rankDone' in f) out.rankDone = f.rankDone ? 1 : 0;
  if ('tiebreaks' in f) out.tiebreaks = JSON.stringify(cleanTiebreaks(f.tiebreaks));
  if ('left' in f) out.left = f.left ? 1 : 0;
  if ('name' in f) out.name = cleanName(f.name);
  if (!Object.keys(out).length) throw fail(400, 'Nothing to save.');
  await saveFields(env, code, playerId, out, 'forceUpdate');
  return json({ ok: true });
}

// MARK: - Input cleaning

function cleanCode(raw) {
  const code = String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
  if (!CODE_RE.test(code)) throw fail(400, 'Enter the 6-character code.');
  return code;
}

function cleanName(raw) {
  const name = String(raw || '').replace(/\s+/g, ' ').trim().slice(0, 24);
  if (!name) throw fail(400, 'Enter your name.');
  return name;
}

function cleanKey(raw, allowEmpty = false) {
  const key = String(raw ?? '').slice(0, 80);
  if (!key && !allowEmpty) throw fail(400, 'Missing choice.');
  return key;
}

function cleanKeys(list) {
  if (!Array.isArray(list)) throw fail(400, 'Bad ranking.');
  return list.slice(0, 60).map(k => cleanKey(k));
}

function cleanPicks(list) {
  if (!Array.isArray(list)) throw fail(400, 'Bad picks.');
  return list.slice(0, 10).map(p => {
    const pick = { name: String(p?.name || '').trim().slice(0, 80) };
    if (!pick.name) throw fail(400, 'A pick needs a name.');
    if (Number.isFinite(p.lat) && Number.isFinite(p.lon)) { pick.lat = p.lat; pick.lon = p.lon; }
    if (p.category) pick.category = String(p.category).slice(0, 40);
    return pick;
  });
}

function cleanTiebreaks(obj) {
  if (!obj || typeof obj !== 'object') throw fail(400, 'Bad tiebreak.');
  const out = {};
  for (const [round, keys] of Object.entries(obj).slice(0, 5)) {
    if (/^\d$/.test(round)) out[round] = cleanKeys(keys);
  }
  return out;
}

// MARK: - Guest tokens (HMAC of code + playerId)

async function hmacKey(env) {
  if (!env.TOKEN_SECRET) throw new Error('TOKEN_SECRET is not set');
  return crypto.subtle.importKey('raw', new TextEncoder().encode(env.TOKEN_SECRET),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}

async function makeToken(env, code, playerId) {
  const sig = await crypto.subtle.sign('HMAC', await hmacKey(env), new TextEncoder().encode(`${code}:${playerId}`));
  return b64url(new Uint8Array(sig));
}

async function validToken(env, code, playerId, token) {
  if (typeof token !== 'string' || token.length > 100) return false;
  try {
    return await crypto.subtle.verify('HMAC', await hmacKey(env), unb64url(token),
      new TextEncoder().encode(`${code}:${playerId}`));
  } catch { return false; }
}

// MARK: - CloudKit Web Services

async function invitePage(env, url, code) {
  const page = await env.ASSETS.fetch(new Request(`${url.origin}/join/index.html`));
  let html = await page.text();
  let host = null;
  try {
    const game = await Promise.race([fetchGame(env, code), new Promise(r => setTimeout(() => r(null), 2500))]);
    if (game && !game.cancelled && game.hostName && game.hostName !== 'Host') host = game.hostName;
  } catch { /* fall back to the generic preview */ }
  const esc = t => t.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  const title = host ? `${host} invited you to vote on dinner` : "You're invited to vote on dinner";
  html = html
    .replace(/<meta property="og:title" content="[^"]*">/, `<meta property="og:title" content="${esc(title)}">`)
    .replace('<head>', `<head>\n  <script>history.replaceState(null, '', '/join/?code=${code}');</script>`)
    .replace('<link rel="icon"', `<meta property="og:url" content="${url.origin}/v/${code}">\n  <link rel="icon"`);
  return new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
}

async function fetchGame(env, code) {
  const res = await ck(env, 'records/lookup', { records: [{ recordName: 'game_' + code }] });
  const rec = res.records?.[0];
  if (!rec || rec.serverErrorCode) return null;
  const f = rec.fields || {};
  return {
    code: str(f.code) || code,
    hostID: str(f.hostID),
    hostName: str(f.hostName) || 'Host',
    vetoEnabled: int(f.vetoEnabled) === 1,
    picksPerPlayer: int(f.picksPerPlayer) || 3,
    started: int(f.started) === 1,
    roster: parse(str(f.roster), []),
    dropped: parse(str(f.dropped), []),
    reviewed: str(f.reviewed) ? parse(str(f.reviewed), null) : null,
    cancelled: int(f.cancelled) === 1,
    createdAt: f.createdAt?.value ?? rec.created?.timestamp ?? Date.now(),
    area: str(f.area) ? parse(str(f.area), null) : null,
  };
}

async function fetchPlayers(env, code) {
  const res = await ck(env, 'records/query', {
    query: {
      recordType: 'Player',
      filterBy: [{ fieldName: 'gameCode', comparator: 'EQUALS', fieldValue: { value: code } }],
    },
    resultsLimit: 50,
  });
  return (res.records || []).filter(r => !r.serverErrorCode).map(r => {
    const f = r.fields || {};
    const veto = str(f.veto) || '-';
    const hostedBy = str(f.hostedBy);
    return {
      id: str(f.playerID),
      name: str(f.name) || 'Player',
      hostedBy: hostedBy || null,
      joinedAt: f.joinedAt?.value ?? r.created?.timestamp ?? Date.now(),
      picks: parse(str(f.picks), []),
      picksDone: int(f.picksDone) === 1,
      veto: veto === '-' ? null : veto,
      vetoDone: int(f.vetoDone) === 1,
      ranking: parse(str(f.ranking), []),
      rankDone: int(f.rankDone) === 1,
      tiebreaks: parse(str(f.tiebreaks), {}),
      left: int(f.left) === 1,
    };
  });
}

async function saveFields(env, code, playerId, fields, operationType) {
  const ckFields = {};
  for (const [k, v] of Object.entries(fields)) {
    ckFields[k] = (v && typeof v === 'object') ? v : { value: v };
  }
  const res = await ck(env, 'records/modify', {
    operations: [{
      operationType,
      record: { recordType: 'Player', recordName: `player_${code}_${playerId}`, fields: ckFields },
    }],
  });
  const rec = res.records?.[0];
  if (!rec || rec.serverErrorCode) {
    console.error('CloudKit save failed', JSON.stringify(rec));
    throw fail(502, 'Could not save. Try again.');
  }
}

async function ck(env, op, payload) {
  const subpath = `/database/1/${env.CK_CONTAINER}/${env.CK_ENV || 'production'}/public/${op}`;
  const bodyText = JSON.stringify(payload);
  const date = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  const bodyHash = b64(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(bodyText))));
  const message = `${date}:${bodyHash}:${subpath}`;
  const signature = await sign(env, message);
  const res = await fetch('https://api.apple-cloudkit.com' + subpath, {
    method: 'POST',
    headers: {
      'Content-Type': 'text/plain',
      'X-Apple-CloudKit-Request-KeyID': env.CK_KEY_ID,
      'X-Apple-CloudKit-Request-ISO8601Date': date,
      'X-Apple-CloudKit-Request-SignatureV1': signature,
    },
    body: bodyText,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    console.error('CloudKit error', res.status, JSON.stringify(data));
    throw fail(502, 'The vote server is busy. Try again in a moment.');
  }
  return data;
}

let cachedKey = null;
async function sign(env, message) {
  if (!cachedKey) {
    const pem = String(env.CK_PRIVATE_KEY || '').replace(/-----[^-]+-----/g, '').replace(/\s+/g, '');
    if (!pem) throw new Error('CK_PRIVATE_KEY is not set');
    cachedKey = await crypto.subtle.importKey('pkcs8', unb64(pem),
      { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  }
  const raw = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' },
    cachedKey, new TextEncoder().encode(message)));
  return b64(rawToDer(raw)); // CloudKit expects a DER signature, like openssl's
}

/** WebCrypto gives r||s (64 bytes); CloudKit wants ASN.1 DER. */
export function rawToDer(raw) {
  const int = bytes => {
    let i = 0;
    while (i < bytes.length - 1 && bytes[i] === 0) i++;
    let b = bytes.slice(i);
    if (b[0] & 0x80) b = Uint8Array.of(0, ...b);
    return Uint8Array.of(0x02, b.length, ...b);
  };
  const r = int(raw.slice(0, 32)), s = int(raw.slice(32));
  return Uint8Array.of(0x30, r.length + s.length, ...r, ...s);
}

// MARK: - Apple app site association (Universal Links + App Clip)

function aasa(env) {
  const team = env.TEAM_ID || 'T8LWG3V8MA';
  return json({
    applinks: {
      details: [{
        appIDs: [`${team}.com.borbole.ForkTheVote`],
        components: [{ '/': '/join/*' }, { '/': '/v/*' }],
      }],
    },
    appclips: { apps: [`${team}.com.borbole.ForkTheVote.Clip`] },
  });
}

// MARK: - Helpers

function fail(status, message) {
  const err = new Error(message);
  err.status = status;
  err.public = message;
  return err;
}

async function body(request) {
  const text = await request.text();
  if (text.length > 20000) throw fail(413, 'Too much data.');
  try { return JSON.parse(text || '{}'); } catch { throw fail(400, 'Bad request.'); }
}

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status, headers: { 'Content-Type': 'application/json', ...headers },
  });
}

function cors(response, request) {
  const origin = request.headers.get('Origin') || '';
  const allowed = origin === 'https://borbolecompanies.github.io' || /^https:\/\/([a-z0-9-]+\.)?forkthevote\.com$/.test(origin)
    || /^http:\/\/localhost(:\d+)?$/.test(origin) || /\.workers\.dev$/.test(origin);
  const r = new Response(response.body, response);
  if (allowed) {
    r.headers.set('Access-Control-Allow-Origin', origin);
    r.headers.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    r.headers.set('Access-Control-Allow-Headers', 'Content-Type');
    r.headers.set('Vary', 'Origin');
  }
  return r;
}

const str = f => (f && typeof f.value === 'string') ? f.value : '';
const int = f => (f && typeof f.value === 'number') ? f.value : 0;
function parse(text, fallback) { try { return text ? JSON.parse(text) : fallback; } catch { return fallback; } }

function b64(bytes) { let s = ''; for (const b of bytes) s += String.fromCharCode(b); return btoa(s); }
function unb64(text) { return Uint8Array.from(atob(text), c => c.charCodeAt(0)); }
function b64url(bytes) { return b64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
function unb64url(text) {
  const t = text.replace(/-/g, '+').replace(/_/g, '/');
  return unb64(t + '='.repeat((4 - t.length % 4) % 4));
}

// Church flyer QR code points here (forkthevote.com/lunch). When a code fills up,
// change FLYER_CODE and redeploy: every printed flyer keeps working.
const FLYER_CODE = 'SUNDAYLUNCH';
// Hotel / tournament flyer QR (forkthevote.com/team).
const TEAM_CODE = 'TEAMDINNER'; // 3-month offer; printed Dec 2026 hotel flyers use /team. Leave as is.
// Event flyer (1-month offer, from Jan 2027): forkthevote.com/game
const GAME_CODE = 'AFTERTHEGAME';
function lunchRedirect(request, code = FLYER_CODE) {
  const ua = request.headers.get('user-agent') || '';
  const to = /Android/i.test(ua)
    ? 'https://forkthevote.com/'
    : 'https://apps.apple.com/redeem?ctx=offercodes&id=6761288326&code=' + code;
  return new Response(null, { status: 302, headers: { Location: to, 'Cache-Control': 'no-store' } });
}
