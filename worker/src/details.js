// Premium place details for browser guests (photos, rating, price, hours, summary).
// Only Premium members can host votes with friends, so every vote is a Premium vote;
// the browser decides whether this guest still has this month's Premium vote.
// To keep Google costs bounded, a place must be one of the picks in that vote, and
// results are cached for a day. Needs the GOOGLE_PLACES_SERVER_KEY secret.

const FIELDS = [
  'places.editorialSummary', 'places.generativeSummary', 'places.reviewSummary',
  'places.rating', 'places.userRatingCount', 'places.priceLevel',
  'places.currentOpeningHours', 'places.goodForGroups', 'places.goodForChildren',
  'places.outdoorSeating', 'places.takeout', 'places.websiteUri', 'places.photos',
  'places.location',
].join(',');
const MAX_MATCH_METERS = 500;
const MAX_PHOTOS = 3;
const TTL = 86400;
const PRICE = {
  PRICE_LEVEL_INEXPENSIVE: '$', PRICE_LEVEL_MODERATE: '$$',
  PRICE_LEVEL_EXPENSIVE: '$$$', PRICE_LEVEL_VERY_EXPENSIVE: '$$$$',
};

function meters(a, b) {
  const R = 6371000, rad = x => x * Math.PI / 180;
  const dLat = rad(b.lat - a.lat), dLon = rad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** Same rule as the app's Dedupe.key, so "The Olive Garden!" matches "olive garden". */
export function pickKey(name) {
  let s = String(name || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/&/g, 'and').replace(/'s/g, 's').replace(/’s/g, 's');
  if (s.startsWith('the ')) s = s.slice(4);
  return s.replace(/[^\p{L}\p{N}]/gu, '');
}

async function google(env, url, init) {
  const res = await fetch(url, {
    ...init,
    headers: { ...(init?.headers || {}), 'X-Goog-Api-Key': env.GOOGLE_PLACES_SERVER_KEY },
  });
  if (!res.ok) throw new Error('google ' + res.status);
  return res.json();
}

async function lookup(env, name, lat, lon) {
  const data = await google(env, 'https://places.googleapis.com/v1/places:searchText', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Goog-FieldMask': FIELDS },
    body: JSON.stringify({
      textQuery: name, pageSize: 1,
      locationBias: { circle: { center: { latitude: lat, longitude: lon }, radius: 300 } },
    }),
  });
  const p = data.places?.[0];
  if (!p) return null;
  if (p.location && meters({ lat, lon }, { lat: p.location.latitude, lon: p.location.longitude }) > MAX_MATCH_METERS) {
    return null;
  }
  const photos = [];
  for (const ph of (p.photos || []).slice(0, MAX_PHOTOS)) {
    try {
      const m = await google(env, `https://places.googleapis.com/v1/${ph.name}/media?maxWidthPx=900&skipHttpRedirect=true`, {});
      if (m.photoUri) photos.push({ url: m.photoUri, credit: ph.authorAttributions?.[0]?.displayName || null });
    } catch { /* skip a failed photo */ }
  }
  const lines = p.currentOpeningHours?.weekdayDescriptions;
  return {
    summary: p.editorialSummary?.text || p.generativeSummary?.overview?.text || null,
    reviewSummary: p.reviewSummary?.text?.text || null,
    rating: p.rating ?? null,
    ratingCount: p.userRatingCount ?? null,
    price: PRICE[p.priceLevel] || null,
    openNow: p.currentOpeningHours?.openNow ?? null,
    hours: Array.isArray(lines) && lines.length === 7 ? lines : null, // Monday first; the browser picks today
    goodForGroups: p.goodForGroups ?? null,
    goodForChildren: p.goodForChildren ?? null,
    outdoorSeating: p.outdoorSeating ?? null,
    takeout: p.takeout ?? null,
    website: p.websiteUri || null,
    photos,
  };
}

/**
 * GET /api/details?code=ABC123&key=<pick key>
 * The place must be one of the picks in that vote; its saved name and position are used.
 */
export async function details(env, url, fail, json, fetchPlayers, cleanCode) {
  if (!env.GOOGLE_PLACES_SERVER_KEY) throw fail(503, 'Place details are not set up yet.');
  const code = cleanCode(url.searchParams.get('code'));
  const key = pickKey(url.searchParams.get('key'));
  if (!key) throw fail(400, 'Missing place.');

  const cache = caches.default;
  const cacheKey = new Request(`https://cache.forkthevote.com/details/${code}/${encodeURIComponent(key)}`);
  const hit = await cache.match(cacheKey);
  if (hit) return hit;

  const players = await fetchPlayers(env, code);
  let pick = null;
  for (const pl of players) for (const pk of (pl.picks || [])) {
    if (pickKey(pk.name) === key && typeof pk.lat === 'number' && typeof pk.lon === 'number') { pick = pk; break; }
  }
  if (!pick) throw fail(404, 'That place isn’t in this vote.');

  let result = null;
  try { result = await lookup(env, pick.name, pick.lat, pick.lon); } catch { throw fail(502, 'Couldn’t load details right now.'); }
  const res = json({ details: result }, 200, { 'Cache-Control': `public, max-age=${TTL}` });
  await cache.put(cacheKey, res.clone());
  return res;
}
