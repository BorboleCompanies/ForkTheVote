// Private stats page: how many Multiple Devices votes are being hosted.
//
//   GET /stats       HTML page (browser asks for a password)
//   GET /stats.json  the same numbers as JSON
//
// Counts only. No names, codes, picks or places are ever shown.
// Password: the STATS_PASSWORD secret (deploy.sh creates it and saves it to
// Keys/stats_password.txt on Adam's Mac). Any user name works.
//
// Reads Game and Player records from the public CloudKit database with the
// same server-to-server key the relay uses. Both record types have a queryable
// recordName, which is what lets us list every record of a type.

const DAY = 86400000;
const TZ = 'America/Denver';
const MAX_PAGES = 25; // 25 x 200 records per type is plenty for now

export async function stats(request, env, url, ck) {
  if (!(await authorized(request, env))) {
    return new Response('Password required.', {
      status: 401,
      headers: { 'WWW-Authenticate': 'Basic realm="Fork the Vote stats", charset="UTF-8"', 'Cache-Control': 'no-store' },
    });
  }
  const data = await collect(env, ck);
  const headers = { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' };
  if (url.pathname === '/stats.json') {
    return new Response(JSON.stringify(data, null, 2), { headers: { ...headers, 'Content-Type': 'application/json' } });
  }
  return new Response(page(data), { headers: { ...headers, 'Content-Type': 'text/html; charset=utf-8' } });
}

// MARK: - Auth (HTTP Basic, constant-time compare)

async function authorized(request, env) {
  const want = String(env.STATS_PASSWORD || '');
  if (!want) return false;
  const header = request.headers.get('Authorization') || '';
  if (!header.startsWith('Basic ')) return false;
  let given = '';
  try { given = atob(header.slice(6)).split(':').slice(1).join(':'); } catch { return false; }
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode('ftv-stats'), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const [a, b] = await Promise.all([given, want].map(s => crypto.subtle.sign('HMAC', key, enc.encode(s))));
  const x = new Uint8Array(a), y = new Uint8Array(b);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

// MARK: - Data

async function all(env, ck, recordType, desiredKeys) {
  const out = [];
  let marker = null;
  for (let page = 0; page < MAX_PAGES; page++) {
    const payload = { query: { recordType }, resultsLimit: 200, desiredKeys };
    if (marker) payload.continuationMarker = marker;
    const res = await ck(env, 'records/query', payload);
    for (const r of res.records || []) if (!r.serverErrorCode) out.push(r);
    marker = res.continuationMarker;
    if (!marker) break;
  }
  return { records: out, truncated: !!marker };
}

const num = f => (f && typeof f.value === 'number') ? f.value : 0;
const text = f => (f && typeof f.value === 'string') ? f.value : '';
const when = (f, r) => (f && typeof f.value === 'number') ? f.value : (r.created?.timestamp ?? 0);

function dayKey(ms) {
  // YYYY-MM-DD in Denver time
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms));
}

async function collect(env, ck) {
  const [g, p] = await Promise.all([
    all(env, ck, 'Game', ['createdAt', 'started', 'cancelled', 'hostID', 'code']),
    all(env, ck, 'Player', ['gameCode', 'playerID', 'hostedBy', 'left', 'joinedAt']),
  ]);

  // Voters per game (people who didn't leave)
  const voters = new Map();
  const how = { app: 0, browserOrClip: 0, sharedPhone: 0 };
  for (const r of p.records) {
    const f = r.fields || {};
    if (num(f.left) === 1) continue;
    const code = text(f.gameCode);
    voters.set(code, (voters.get(code) || 0) + 1);
    const id = text(f.playerID);
    if (id.startsWith('web-')) how.browserOrClip++;
    else if (text(f.hostedBy)) how.sharedPhone++;
    else how.app++;
  }

  const now = Date.now();
  const games = g.records.map(r => {
    const f = r.fields || {};
    const code = text(f.code);
    return {
      at: when(f.createdAt, r),
      started: num(f.started) === 1,
      cancelled: num(f.cancelled) === 1,
      host: text(f.hostID),
      voters: voters.get(code) || 0,
    };
  });

  const summarize = list => {
    const started = list.filter(x => x.started && !x.cancelled);
    const sizes = started.map(x => x.voters).filter(n => n > 0);
    return {
      created: list.length,
      started: started.length,
      hosts: new Set(started.map(x => x.host).filter(Boolean)).size,
      voters: sizes.reduce((a, b) => a + b, 0),
      avgVoters: sizes.length ? Math.round(10 * sizes.reduce((a, b) => a + b, 0) / sizes.length) / 10 : 0,
    };
  };

  const days = [];
  for (let i = 29; i >= 0; i--) {
    const key = dayKey(now - i * DAY);
    const list = games.filter(x => dayKey(x.at) === key);
    days.push({ day: key, created: list.length, started: list.filter(x => x.started && !x.cancelled).length });
  }

  const since = ms => games.filter(x => x.at >= now - ms);
  return {
    generated: new Date(now).toISOString(),
    last7: summarize(since(7 * DAY)),
    last30: summarize(since(30 * DAY)),
    allTime: summarize(games),
    voterTypes: how,
    days,
    truncated: g.truncated || p.truncated,
  };
}

// MARK: - Page

function page(d) {
  const pct = (a, b) => b ? Math.round(100 * a / b) + '%' : '0%';
  const totalTypes = d.voterTypes.app + d.voterTypes.browserOrClip + d.voterTypes.sharedPhone;
  const max = Math.max(1, ...d.days.map(x => x.created));
  const bars = d.days.map(x => {
    const label = x.day.slice(5).replace('-', '/');
    return `<div class="bar" title="${label}: ${x.started} started of ${x.created} created">
      <div class="col"><span class="made" style="height:${(100 * x.created / max).toFixed(1)}%"></span><span class="ran" style="height:${(100 * x.started / max).toFixed(1)}%"></span></div>
      <small>${label}</small></div>`;
  }).join('');
  const block = (title, s) => `
    <section class="card"><h2>${title}</h2>
      <p class="big">${s.started}</p><p class="lbl">votes hosted</p>
      <dl>
        <dt>Votes created</dt><dd>${s.created}</dd>
        <dt>Different hosts</dt><dd>${s.hosts}</dd>
        <dt>Voters in hosted votes</dt><dd>${s.voters}</dd>
        <dt>Average voters per vote</dt><dd>${s.avgVoters}</dd>
      </dl></section>`;
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex, nofollow">
<title>Fork the Vote stats</title>
<style>
  :root { --navy:#14213d; --ink:#1c2333; --muted:#667085; --line:#e4e7ec; --gold:#f2b705; --sky:#9db7e8; }
  * { box-sizing:border-box } body { margin:0; font:15px/1.5 -apple-system, system-ui, sans-serif; color:var(--ink); background:#f6f7f9 }
  header { background:var(--navy); color:#fff; padding:20px 24px } header h1 { margin:0; font-size:20px } header p { margin:4px 0 0; opacity:.75; font-size:13px }
  main { max-width:960px; margin:0 auto; padding:20px 16px 40px }
  .grid { display:grid; grid-template-columns:repeat(auto-fit, minmax(240px, 1fr)); gap:14px }
  .card { background:#fff; border:1px solid var(--line); border-radius:12px; padding:16px 18px }
  h2 { margin:0 0 6px; font-size:14px; color:var(--muted); font-weight:600 }
  .big { font-size:40px; font-weight:700; margin:0; color:var(--navy); line-height:1.1 } .lbl { margin:0 0 10px; color:var(--muted) }
  dl { display:grid; grid-template-columns:1fr auto; gap:4px 12px; margin:0 } dt { color:var(--muted) } dd { margin:0; font-weight:600; text-align:right }
  .chart { display:flex; align-items:flex-end; gap:3px; height:170px; margin-top:8px }
  .bar { flex:1; display:flex; flex-direction:column; align-items:center; height:100% }
  .col { position:relative; flex:1; width:100% } .col span { position:absolute; bottom:0; left:0; right:0; border-radius:3px 3px 0 0 }
  .made { background:var(--sky) } .ran { background:var(--navy) }
  .bar small { font-size:9px; color:var(--muted); margin-top:4px; writing-mode:vertical-rl; transform:rotate(180deg); height:34px }
  .key { font-size:13px; color:var(--muted); margin-top:8px } .key i { display:inline-block; width:10px; height:10px; border-radius:2px; margin:0 4px 0 12px; vertical-align:-1px }
  .note { font-size:13px; color:var(--muted); margin-top:16px }
</style></head><body>
<header><h1>Fork the Vote: hosted votes</h1><p>Multiple Devices votes only. Updated ${new Date(d.generated).toLocaleString('en-US', { timeZone: TZ })} Mountain.</p></header>
<main>
  <div class="grid">${block('Last 7 days', d.last7)}${block('Last 30 days', d.last30)}${block('All time', d.allTime)}</div>
  <section class="card" style="margin-top:14px"><h2>Votes per day, last 30 days</h2>
    <div class="chart">${bars}</div>
    <div class="key"><i style="background:var(--sky)"></i>created <i style="background:var(--navy)"></i>started</div></section>
  <section class="card" style="margin-top:14px"><h2>How voters joined (all time)</h2>
    <dl>
      <dt>In the app</dt><dd>${d.voterTypes.app} (${pct(d.voterTypes.app, totalTypes)})</dd>
      <dt>Browser or App Clip, no app needed</dt><dd>${d.voterTypes.browserOrClip} (${pct(d.voterTypes.browserOrClip, totalTypes)})</dd>
      <dt>Added on someone else's phone</dt><dd>${d.voterTypes.sharedPhone} (${pct(d.voterTypes.sharedPhone, totalTypes)})</dd>
    </dl></section>
  <p class="note">"Votes hosted" counts votes that started and weren't cancelled. Single-phone votes never reach the server, so they aren't counted.${d.truncated ? ' Only the first 5,000 records of each type were read.' : ''}</p>
</main></body></html>`;
}
