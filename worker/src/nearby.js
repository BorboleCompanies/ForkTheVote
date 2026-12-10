// Nearby places for the web vote, through the Apple Maps Server API.
// Mirrors the app's NearbySearch (Models/NearbyPlaces.swift): same cuisine
// queries, same 5/10/25 mile rings, same name search reach.

// Same types and phrases as the app's Cuisine (Models/NearbyPlaces.swift), most popular first.
export const QUERIES = {
  mix: ['restaurants', 'pizza', 'mexican food', 'burgers', 'american food', 'italian restaurant', 'chinese food',
    'asian food', 'sushi', 'thai food', 'indian food', 'seafood', 'steakhouse', 'bbq', 'breakfast',
    'deli sandwiches', 'bar and grill', 'cafe'],
  pizza: ['pizza'], mexican: ['mexican food', 'tacos'], burgers: ['burgers'], american: ['american food', 'diner'],
  italian: ['italian restaurant'], chinese: ['chinese food'], sushi: ['sushi'], asian: ['asian food', 'asian fusion'],
  thai: ['thai food'], indian: ['indian food'], seafood: ['seafood'], steakhouse: ['steakhouse'], bbq: ['bbq'],
  breakfast: ['breakfast', 'brunch'], deli: ['deli', 'sandwiches'], bars: ['bar and grill', 'pub', 'sports bar'], coffee: ['cafe', 'coffee'],
  greek: ['greek food', 'mediterranean food'], japanese: ['japanese food'], korean: ['korean food'],
  vietnamese: ['vietnamese food', 'pho'], ramen: ['ramen', 'noodles'], middleEastern: ['middle eastern food', 'falafel'],
  wings: ['chicken wings'], salads: ['salad', 'healthy food'], vegetarian: ['vegetarian', 'vegan'],
  fastFood: ['drive thru', 'fast food'], bakery: ['bakery', 'dessert', 'ice cream'],
};
// Nightlife too: Apple files many pub-and-grills there. Searches use food words, so clubs stay rare.
const FOOD = ['Restaurant', 'Cafe', 'Bakery', 'Brewery', 'Winery', 'Nightlife'];
// The app's distance slider stops, and the close-in rings wider searches also cover.
const STOPS = [0.5, 1, 1.5, 2, 3, 4, 5, 7, 10, 15];
const INNER = [1, 3];
const MI = 1609.34;
const LABELS = { Cafe: 'Cafe', Bakery: 'Bakery', Brewery: 'Brewery', Winery: 'Winery', FoodMarket: 'Market', Nightlife: 'Bar & Grill' };

export async function nearby(env, url, fail, json) {
  const lat = Number(url.searchParams.get('lat'));
  const lon = Number(url.searchParams.get('lon'));
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) throw fail(400, 'Bad location.');
  const asked = Number(url.searchParams.get('miles')) || 5;
  const miles = STOPS.reduce((best, m) => Math.abs(m - asked) < Math.abs(best - asked) ? m : best, 5);
  const q = String(url.searchParams.get('q') || '').trim().slice(0, 60);
  const cuisine = QUERIES[url.searchParams.get('cuisine')] ? url.searchParams.get('cuisine') : 'mix';

  let items, maxMiles;
  if (q) {
    maxMiles = Math.min(Math.max(miles, 5) * 2, 30);
    items = await search(env, lat, lon, maxMiles, [q], [...FOOD, 'FoodMarket']);
  } else {
    maxMiles = miles;
    const queries = QUERIES[cuisine];
    items = await search(env, lat, lon, miles, queries, FOOD);
    for (const ring of INNER.filter(r => r < miles * 0.75)) {
      items.push(...await search(env, lat, lon, ring, queries.slice(0, 2), FOOD));
    }
  }

  const seen = new Set();
  const places = [];
  for (const it of items) {
    const name = it.name?.trim();
    const c = it.coordinate;
    if (!name || !c) continue;
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    const d = distance(lat, lon, c.latitude, c.longitude) / MI;
    if (d > maxMiles) continue;
    seen.add(key);
    places.push({
      name, lat: c.latitude, lon: c.longitude, miles: Math.round(d * 100) / 100,
      category: LABELS[it.poiCategory] || 'Restaurant',
      address: (it.formattedAddressLines || []).join(', '),
    });
  }
  places.sort((a, b) => a.miles - b.miles);
  return json({ places }, 200, { 'Cache-Control': 'private, max-age=300' });
}

/** City or neighborhood search for the "Change" area button. Same shape as the app's SearchArea. */
export async function geocode(env, url, fail, json) {
  const q = String(url.searchParams.get('q') || '').trim().slice(0, 80);
  if (q.length < 2) return json({ areas: [] });
  const data = await maps(env, '/v1/geocode', { q, lang: 'en-US' }, 86400);
  const areas = (data.results || []).slice(0, 8).map(r => {
    const a = r.structuredAddress || {};
    const name = a.subLocality || a.locality || r.name || (r.formattedAddressLines || [])[0] || q;
    const subtitle = [a.locality !== name ? a.locality : null, a.administrativeAreaCode || a.administrativeArea, r.countryCode]
      .filter(Boolean).join(', ');
    return { name, subtitle, latitude: r.coordinate?.latitude, longitude: r.coordinate?.longitude };
  }).filter(a => Number.isFinite(a.latitude));
  return json({ areas });
}

async function search(env, lat, lon, miles, queries, categories) {
  // Apple gives thin, shifting results for very small areas: search at least a mile around, trim later.
  const dLat = (Math.max(miles, 1) * MI) / 111320;
  const dLon = dLat / Math.max(0.2, Math.cos(lat * Math.PI / 180));
  // Apple takes a search area or a center point, not both. The area matches the app's
  // MKLocalSearch region. The center is rounded (~100 m) so nearby people share cached results.
  const cLat = Number(lat.toFixed(3)), cLon = Number(lon.toFixed(3));
  const region = [cLat + dLat, cLon + dLon, cLat - dLat, cLon - dLon].map(n => n.toFixed(4)).join(',');
  const batches = await limited(queries, 4, q => maps(env, '/v1/search', {
    q, searchRegion: region, resultTypeFilter: 'Poi',
    includePoiCategories: categories.join(','), lang: 'en-US',
  }, 600).then(d => d.results || []).catch(err => { console.error(String(err)); return null; }));
  if (batches.every(b => b === null)) throw new Error('Maps search failed');
  return batches.filter(Boolean).flat();
}

/** Runs work for each item, at most `size` at a time, keeping the order. */
async function limited(items, size, work) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => {
    while (next < items.length) { const i = next++; out[i] = await work(items[i]); }
  }));
  return out;
}

/** GET from the Maps Server API, with the edge cache in front. */
async function maps(env, path, params, ttl) {
  const qs = new URLSearchParams(params).toString();
  const cacheKey = new Request(`https://maps-cache.forkthevote.internal${path}?${qs}`);
  const cache = caches.default;
  const hit = await cache.match(cacheKey);
  if (hit) return hit.json();
  let res = await fetch(`https://maps-api.apple.com${path}?${qs}`, { headers: { Authorization: `Bearer ${await accessToken(env)}` } });
  if (res.status === 401) {
    token = null;
    res = await fetch(`https://maps-api.apple.com${path}?${qs}`, { headers: { Authorization: `Bearer ${await accessToken(env)}` } });
  }
  if (!res.ok) throw new Error(`Maps ${path} ${res.status} ${(await res.text()).slice(0, 200)}`);
  const data = await res.json();
  await cache.put(cacheKey, new Response(JSON.stringify(data), { headers: { 'Cache-Control': `max-age=${ttl}` } }));
  return data;
}

let token = null;        // { value, until }
let tokenPending = null; // one token request at a time, shared by every search waiting on it
async function accessToken(env) {
  if (token && Date.now() < token.until) return token.value;
  tokenPending ??= (async () => {
    try {
      const res = await fetch('https://maps-api.apple.com/v1/token', { headers: { Authorization: `Bearer ${await mapsJWT(env)}` } });
      if (!res.ok) throw new Error(`Maps token ${res.status}`);
      const data = await res.json();
      token = { value: data.accessToken, until: Date.now() + (data.expiresInSeconds - 120) * 1000 };
      return token.value;
    } finally {
      tokenPending = null;
    }
  })();
  return tokenPending;
}

let signingKey = null;
async function mapsJWT(env) {
  if (!env.MAPS_KEY_ID || !env.MAPS_PRIVATE_KEY) throw new Error('Maps key is not set');
  if (!signingKey) {
    const pem = String(env.MAPS_PRIVATE_KEY).replace(/-----[^-]+-----/g, '').replace(/\s+/g, '');
    signingKey = await crypto.subtle.importKey('pkcs8', Uint8Array.from(atob(pem), c => c.charCodeAt(0)),
      { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  }
  const now = Math.floor(Date.now() / 1000);
  const enc = obj => b64url(new TextEncoder().encode(JSON.stringify(obj)));
  const input = `${enc({ alg: 'ES256', kid: env.MAPS_KEY_ID, typ: 'JWT' })}.${enc({ iss: env.TEAM_ID, iat: now, exp: now + 1800, scope: 'server_api' })}`;
  const sig = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, signingKey, new TextEncoder().encode(input)));
  return `${input}.${b64url(sig)}`; // JWT wants raw r||s, which is what WebCrypto gives
}

function b64url(bytes) {
  let s = ''; for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function distance(lat1, lon1, lat2, lon2) {
  const r = Math.PI / 180, R = 6371000;
  const a = Math.sin((lat2 - lat1) * r / 2) ** 2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin((lon2 - lon1) * r / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}
