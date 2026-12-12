// Fork the Vote: vote in the browser.
// Screens, wording and rules mirror the iOS app's Multiple Devices views
// (OnlineStageViews.swift). The stage logic is shared via logic.js.
import { Snapshot } from './logic.js';

const API = location.hostname.endsWith('github.io') ? 'https://forkthevote.com/api' : '/api';
const APP_STORE = 'https://apps.apple.com/app/apple-store/id6761288326?pt=128458725&ct=webvote&mt=8';
const POLL_MS = 4000;
const IS_APPLE = /iPhone|iPad|Macintosh/.test(navigator.userAgent);

const app = document.getElementById('app');
const sheetHost = document.getElementById('sheet');
const code = (new URLSearchParams(location.search).get('code') || '')
  .toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);

let me = load('ftv-' + code);   // { playerId, token, name }
let snap = null;
let lastData = '';
let draft = {};                 // unsaved choices for the current stage
let draftStage = '';
let busy = false;
let error = '';
let menuOpen = false;
let sheetOpen = false;

// MARK: Icons (SF Symbol look-alikes)

const ICON = {
  person: '<svg class="icon" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm0 4a3.5 3.5 0 1 1 0 7 3.5 3.5 0 0 1 0-7Zm0 14a8 8 0 0 1-6.1-2.8C7 15.6 9.3 14.7 12 14.7s5 .9 6.1 2.5A8 8 0 0 1 12 20Z"/></svg>',
  hourglass: '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 2h12M6 22h12M7 2c0 5 5 6 5 10s-5 5-5 10M17 2c0 5-5 6-5 10s5 5 5 10"/></svg>',
  check: '<svg class="icon" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm-1.2 14.2-4-4 1.4-1.4 2.6 2.6 5.6-5.6 1.4 1.4-7 7Z"/></svg>',
  xmark: '<svg class="icon" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm4.2 12.8-1.4 1.4L12 13.4l-2.8 2.8-1.4-1.4 2.8-2.8-2.8-2.8 1.4-1.4 2.8 2.8 2.8-2.8 1.4 1.4-2.8 2.8 2.8 2.8Z"/></svg>',
  info: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="9.5"/><path d="M12 11v6" stroke-linecap="round"/><circle cx="12" cy="7.6" r="1.1" fill="currentColor" stroke="none"/></svg>',
  pin: '<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><path d="M12 2a7 7 0 0 0-7 7c0 5.3 7 13 7 13s7-7.7 7-13a7 7 0 0 0-7-7Zm0 9.5A2.5 2.5 0 1 1 12 6.5a2.5 2.5 0 0 1 0 5Z"/></svg>',
  share: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12M8 7l4-4 4 4M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"/></svg>',
  plus: '<svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="9.5"/><path d="M12 7.5v9M7.5 12h9" stroke-linecap="round"/></svg>',
  done: '<svg viewBox="0 0 24 24" width="28" height="28" fill="currentColor"><path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm-1.2 14.2-4-4 1.4-1.4 2.6 2.6 5.6-5.6 1.4 1.4-7 7Z"/></svg>',
  grip: '<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor"><rect x="4" y="6" width="16" height="2" rx="1"/><rect x="4" y="11" width="16" height="2" rx="1"/><rect x="4" y="16" width="16" height="2" rx="1"/></svg>',
  search: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" style="color:var(--secondary)"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m20 20-4.5-4.5"/></svg>',
  bigsearch: '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m20 20-4.5-4.5"/></svg>',
  slash: '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M12 2a7 7 0 0 0-7 7c0 5.3 7 13 7 13s7-7.7 7-13a7 7 0 0 0-7-7Z"/><path d="M3 3l18 18"/></svg>',
  fork: '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M7 2v8a2 2 0 0 0 2 2v10M11 2v8M5 2v6M17 22V2c-2 1-3 4-3 8h3"/></svg>',
  car: '<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><path d="M5 11l1.5-4.5A2 2 0 0 1 8.4 5h7.2a2 2 0 0 1 1.9 1.5L19 11h1v7h-2v2h-2v-2H8v2H6v-2H4v-7h1Zm2.1 0h9.8l-1.1-3.3a1 1 0 0 0-1-.7H9.2a1 1 0 0 0-1 .7L7.1 11ZM7 13.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3Zm10 0a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3Z"/></svg>',
};

// MARK: Storage (best effort: some browsers block it)

function load(key) { try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch { return null; } }
function store(key, value) {
  try { value == null ? localStorage.removeItem(key) : localStorage.setItem(key, JSON.stringify(value)); } catch {}
}

// MARK: Network

async function call(path, body) {
  const res = await fetch(API + path, body
    ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
    : { cache: 'no-store' });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || 'Something went wrong. Try again.'), { status: res.status });
  return data;
}

let refreshSeq = 0;
async function refresh(force = false) {
  const mySeq = ++refreshSeq;
  try {
    const data = await call('/game/' + code);
    // A newer refresh started while this one was out (for example right after joining
    // or saving): drop this older answer so it can't undo what just happened.
    if (mySeq !== refreshSeq) return;
    const text = JSON.stringify(data);
    if (!force && text === lastData && snap && !error) return;
    lastData = text;
    const before = snap ? JSON.stringify(snap.stage) : '';
    snap = new Snapshot(data.game, data.players);
    // Don't forget who we are just because the player list doesn't show us yet:
    // iCloud can take a few seconds to list someone who just joined. A save that
    // the relay refuses (403) is what clears a lost identity.
    error = '';
    // Don't redraw under someone who is typing, dragging or browsing a sheet, unless the stage moved on.
    const stageSame = before === JSON.stringify(snap.stage);
    const typing = document.activeElement?.tagName === 'INPUT' || document.querySelector('.dragging');
    if (stageSame && (typing || sheetOpen) && !force) return;
    if (!stageSame && sheetOpen) { sheetOpen = false; sheetHost.innerHTML = ''; }
  } catch (e) {
    if (mySeq !== refreshSeq) return;
    if (e.status === 404) snap = null;
    error = e.message;
  }
  render();
}

async function update(fields) {
  busy = true; error = ''; render();
  try {
    await call('/player', { code, playerId: me.playerId, token: me.token, fields });
    draft = {};
    await refresh(true);
  } catch (e) {
    error = e.message;
    if (e.status === 403) { me = null; store('ftv-' + code, null); }
  } finally { busy = false; render(); }
}

// MARK: Helpers

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const shuffle = a => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const buzz = (ms = 8) => { try { navigator.vibrate?.(ms); } catch {} };
const optName = k => snap.option(k)?.pick.name ?? k;

function header(label, title, sub = '', color = '') {
  return `<div class="header"><div class="label ${color}">${esc(label)}</div><h1>${esc(title)}</h1>${sub ? `<p class="sub">${esc(sub)}</p>` : ''}</div>`;
}
function bigButton(text, { action, color = '', enabled = true } = {}) {
  return `<button class="big ${color}" data-action="${action}" ${enabled && !busy ? '' : 'disabled'}>${busy ? '<span class="spinner"></span>' : esc(text)}</button>`;
}
const banner = () => error ? `<div class="banner">${esc(error)}</div>` : '';
const menu = () => me && snap && snap.stage.id !== 'results' && snap.stage.id !== 'cancelled'
  ? `<button class="menu-btn" data-action="menu" aria-label="More">•••</button>
     ${menuOpen ? '<div class="menu"><button data-action="leave">Leave Vote</button></div>' : ''}` : '';
const infoBtn = key => `<button class="info" data-info="${esc(key)}" aria-label="Details">${ICON.info}</button>`;
const footNote = 'This page updates on its own. You can close it and come back to your invite link anytime.';

function mapsLink(pick) {
  const q = encodeURIComponent(pick.name);
  if (pick.lat != null) {
    return IS_APPLE ? `https://maps.apple.com/?q=${q}&ll=${pick.lat},${pick.lon}`
      : `https://www.google.com/maps/search/?api=1&query=${q}%20${pick.lat},${pick.lon}`;
  }
  return IS_APPLE ? `https://maps.apple.com/?q=${q}` : `https://www.google.com/maps/search/?api=1&query=${q}`;
}

function show(html, grouped = false) {
  app.classList.toggle('grouped', grouped);
  app.innerHTML = html + menu();
  bind();
}

// MARK: Screens

function render() {
  if (!code) return renderNoCode();
  if (!snap) return renderLanding();
  const stage = snap.stage;
  const key = stage.id + (stage.round || '');
  if (key !== draftStage) { draft = {}; draftStage = key; }
  if (stage.id === 'cancelled') return message('Vote ended', `${snap.game.hostName} ended this vote.`, true);
  if (!me) {
    if (stage.id === 'results') return renderResults();
    return snap.game.started
      ? message('This vote already started', `${snap.game.hostName}'s vote is underway, so new people can't join.`, true)
      : renderJoin();
  }
  const inRoster = snap.game.roster.includes(me.playerId) && !snap.game.dropped.includes(me.playerId);
  if (snap.game.started && (!inRoster || snap.player(me.playerId)?.left)) {
    return stage.id === 'results' ? renderResults()
      : message('The vote went on without you', "You can still see the winner here when voting's done.", true);
  }
  if (stage.id === 'lobby') return renderLobby();
  const mine = snap.player(me.playerId);
  if (!mine) return renderLanding();   // iCloud hasn't listed us yet; the next refresh will
  switch (stage.id) {
    case 'picks': return mine.picksDone ? waiting('Picks are in', 'Waiting for everyone to add theirs.') : renderPicks();
    case 'review': return waiting('Almost time to vote', `${snap.game.hostName} is checking the list for duplicates.`);
    case 'veto': return mine.vetoDone ? waiting('Veto saved', 'Waiting for everyone else to veto.') : renderVeto();
    case 'ranking': return mine.rankDone ? waiting('Ranking saved', 'Waiting for everyone else to rank.') : renderRank(snap.remaining.map(o => o.key), null);
    case 'tiebreak': return mine.tiebreaks[String(stage.round)] != null
      ? waiting('Tiebreak saved', 'Waiting for everyone else to break the tie.') : renderRank(stage.tied, stage.round);
    case 'results': return renderResults();
  }
}

function message(title, text, withApp = false) {
  show(`<div class="content center" style="display:flex;flex-direction:column;justify-content:center;padding:0 24px">
    <img class="logo" src="../web/icon.png" alt="">
    <h1 style="font:600 24px var(--display);margin-top:18px">${esc(title)}</h1>
    <p class="sub" style="color:var(--secondary);margin-top:10px">${esc(text)}</p></div>
    ${withApp ? `<div class="bottom"><a class="big" href="${APP_STORE}">Start your own vote</a></div>` : ''}`);
}

function renderNoCode() {
  show(`<div class="content">${header('Join a Vote', 'Got a vote code?', 'Ask the host for the 6-letter code. Joining is free.')}
    <form data-form="code" class="pad"><input class="field" style="width:100%;font:700 24px var(--display);letter-spacing:4px;text-transform:uppercase"
      name="code" maxlength="6" autocomplete="off" autocapitalize="characters" placeholder="ABC123" aria-label="Vote code"></form></div>
    <div class="bottom">${bigButton('Continue', { action: 'code' })}</div>`);
}

function renderLanding() {
  if (error && /No vote/.test(error)) {
    return message("Can't find that vote", 'It may have ended or expired. Check the code with whoever invited you.', true);
  }
  show(`<div class="content center" style="display:flex;flex-direction:column;justify-content:center">
    <img class="logo" src="../web/icon.png" alt=""><div style="margin-top:22px"><span class="spinner dark"></span></div>${banner()}</div>`);
}

function renderJoin() {
  const g = snap.game;
  show(`<div class="content">${header('Join a Vote', `${g.hostName} invited you to vote!`, 'Everyone picks. One place wins. Joining is free, right here in your browser.')}
    <div class="codecard"><div class="cap">Vote code</div><div class="code" style="margin-bottom:0">${esc(code)}</div></div>
    <div class="section"><div class="sh">Your name</div>
      <form data-form="join" style="padding:0 16px"><input class="field" style="width:100%;background:var(--row)" name="name" maxlength="24"
        value="${esc(load('ftv-name') || '')}" placeholder="Name" autocomplete="given-name" enterkeyhint="go" aria-label="Your name"></form></div>
    <div class="section"><div class="sh">${snap.active.length} joined</div><div class="group">
      ${snap.active.map(p => `<div class="r"><span class="c-brand">${ICON.person}</span><span class="grow">${esc(p.name)}</span>${p.id === g.hostID ? '<span class="tag">Host</span>' : ''}</div>`).join('')}
    </div></div>${banner()}</div>
    <div class="bottom">${bigButton('Join Vote', { action: 'join' })}
      <p class="center" style="margin-top:12px"><a class="link" href="${APP_STORE}">On iPhone? Get the free app</a></p></div>`, true);
}

function renderLobby() {
  const g = snap.game;
  const people = snap.active.some(p => p.id === me.playerId) ? snap.active
    : [...snap.active, { id: me.playerId, name: me.name }];
  const rules = `Rules: ${g.picksPerPlayer} picks each${g.vetoEnabled ? ', veto round on' : ''}${g.area ? `, near ${g.area.name}` : ''}.`;
  show(`<div class="content">${header('Multiple Devices', "You're in!", `Waiting for ${g.hostName} to start the vote.`)}
    <div class="codecard"><div class="cap">Vote code</div><div class="code">${esc(code)}</div>
      <button class="capsule" data-action="invite">${ICON.share} Invite Friends</button></div>
    <div class="section"><div class="sh">${people.length} joined</div><div class="group">
      ${people.map(p => `<div class="r"><span class="c-brand">${ICON.person}</span><span class="grow">${esc(p.name)}</span>
        ${p.id === g.hostID ? '<span class="tag">Host</span>' : ''}${p.id === me.playerId ? '<span class="tag">You</span>' : ''}</div>`).join('')}
    </div><div class="sf">${esc(rules)}${sharedBy() ? `<div class="sf-premium">👑 Premium is on for you in this vote, thanks to ${esc(snap.game.hostName)}. Tap ⓘ on any pick for photos, ratings and hours.</div>` : ''}</div></div>
    <p class="sub center" style="color:var(--secondary);font-size:13px;font-weight:600;padding:22px 24px 0">${footNote}</p>${banner()}</div>`, true);
}

function waiting(title, text) {
  const waitingOn = snap.waitingOn;
  show(`<div class="content">${header(`Vote ${code}`, title, text)}
    <div class="section"><div class="sh">${waitingOn.length ? `Waiting on ${waitingOn.length}` : "Everyone's done"}</div><div class="group">
      ${snap.active.map(p => {
        const w = snap.needsAction(p.id);
        return `<div class="r"><span class="${w ? 'c-orange' : 'c-green'}">${w ? ICON.hourglass : ICON.check}</span>
          <span class="grow">${esc(p.name)}${p.id === me.playerId ? ' (you)' : ''}</span></div>`;
      }).join('')}
    </div><div class="sf">${footNote}</div></div>${banner()}</div>`, true);
}

function renderPicks() {
  const n = snap.game.picksPerPlayer;
  if (!draft.names) { draft.names = Array(n).fill(''); draft.places = {}; }
  const filled = draft.names.filter(s => s.trim()).length;
  show(`<div class="content">${header('Your Picks', 'What sounds good?', `Pick ${n}. Nobody sees them until everyone's done.`)}
    <form data-form="picks">${draft.names.map((v, i) => `<div class="pickrow"><span class="num ${v.trim() ? 'on' : ''}">${i + 1}</span>
      <input class="field" name="pick${i}" maxlength="80" value="${esc(v)}" placeholder="Restaurant name" autocomplete="off"
        enterkeyhint="${i < n - 1 ? 'next' : 'done'}" aria-label="Pick ${i + 1}"></div>`).join('')}</form>
    <div class="pad" style="margin-top:8px"><button class="capsule" data-action="nearby">${ICON.pin} Suggest nearby</button></div>${banner()}</div>
    <div class="bottom">${bigButton('Send My Picks', { action: 'picks', enabled: filled === n })}</div>`);
}

function renderVeto() {
  const sel = draft.veto ?? null;
  show(`<div class="content">${header('Veto Round', 'Veto one?', 'Tap one to eliminate it, or skip. Tap ⓘ for details.', 'red')}
    ${snap.options.map(o => `<div class="vrow ${sel === o.key ? 'sel' : ''}" data-veto="${esc(o.key)}" role="button">
      <span class="grow">${esc(o.pick.name)}</span>${sel === o.key ? ICON.xmark : ''}${infoBtn(o.key)}</div>`).join('')}
    ${banner()}</div>
    <div class="bottom"><div class="row2">
      <button class="big plain" data-action="skipveto" ${busy ? 'disabled' : ''}>Skip</button>
      <button class="big red" data-action="veto" ${sel && !busy ? '' : 'disabled'}>${busy ? '<span class="spinner"></span>' : (sel ? 'Veto It' : 'Select One')}</button>
    </div></div>`);
}

function renderRank(keys, round) {
  if (!draft.order) draft.order = shuffle(keys);
  const orange = round != null;
  const hdr = round == null
    ? header('Ranking Round', 'Rank them', 'Drag to rank. #1 is your favorite. Tap ⓘ for details.')
    : header(round > 1 ? `Tiebreaker Round ${round}` : 'Tiebreaker', round > 1 ? 'Still Tied! 🤝' : "It's a Tie! 🤝",
        round >= 2 ? "Last round. If it's still tied, a coin flip decides. Drag to reorder."
          : 'These tied for first. Rank them to break it. Drag to reorder.', 'orange');
  show(`<div class="content">${hdr}
    <div class="section" style="margin-top:4px"><div class="group rank" id="ranklist">
      ${draft.order.map((k, i) => `<div class="r" data-key="${esc(k)}"><span class="circle ${orange ? 'orange' : ''}">${i + 1}</span>
        <span class="grow">${esc(optName(k))}</span>${infoBtn(k)}<span class="handle" aria-label="Drag to reorder">${ICON.grip}</span></div>`).join('')}
    </div></div>${banner()}</div>
    <div class="bottom">${bigButton(round == null ? 'Submit Ranking' : 'Submit', { action: 'rank', color: orange ? 'orange' : '' })}</div>`, true);
  bindDrag(document.getElementById('ranklist'), order => { draft.order = order; render(); });
}

function renderResults() {
  const results = snap.results;
  const win = results[0];
  show(`<div class="content" style="padding-top:max(52px, env(safe-area-inset-top))">
    ${win ? `<div class="winner"><div class="party">🎉</div><div class="cap">Today's Winner</div><div class="name">${esc(win.option.pick.name)}</div>
      ${snap.wonByCoinFlip ? '<div class="coin">Tie broken by coin flip 🪙</div>' : ''}
      <div style="margin-top:12px"><a class="link" style="font:600 16px var(--display);display:inline-flex;gap:6px;align-items:center;text-decoration:none"
        href="${mapsLink(win.option.pick)}" target="_blank" rel="noopener">${ICON.car} Directions</a></div></div>` : ''}
    <div class="h3">Full Results</div>
    ${results.map((r, i) => `<div class="resrow"><span class="rnum ${i === 0 ? 'first' : ''}">${i + 1}</span>
      <span class="grow" style="font-weight:${i === 0 ? 800 : 600}">${esc(r.option.pick.name)}</span>${infoBtn(r.option.key)}<span class="pts">${r.score} pts</span></div>`).join('')}
    ${snap.vetoedOptions.length ? `<div class="h3 sec">Vetoed</div>${snap.vetoedOptions.map(o => `<div class="resrow"><span class="grow struck">${esc(o.pick.name)}</span></div>`).join('')}` : ''}
    <p class="sub center" style="color:var(--secondary);font-size:13px;font-weight:600;padding:18px 24px 0">Lower points win: everyone's ranks, added up.</p></div>
    <div class="bottom"><a class="big" href="${APP_STORE}">Host your own vote</a>
      <p class="center" style="color:var(--secondary);font-size:13px;font-weight:600;margin-top:10px">Fork the Vote is free on iPhone.</p></div>`);
}

// MARK: Drag to rank (pointer events: touch, pen and mouse, so Android works too)

function bindDrag(list, onDone) {
  if (!list) return;
  list.querySelectorAll('.handle').forEach(handle => handle.addEventListener('pointerdown', e => {
    e.preventDefault();
    const row = handle.closest('.r');
    const rows = [...list.children];
    const from = rows.indexOf(row);
    const rects = rows.map(r => r.getBoundingClientRect());
    const h = rects[from].height;
    const startY = e.clientY;
    let to = from;
    row.classList.add('dragging');
    try { handle.setPointerCapture(e.pointerId); } catch {}
    buzz(12);
    const move = ev => {
      const dy = Math.max(rects[0].top - rects[from].top, Math.min(rects.at(-1).top - rects[from].top, ev.clientY - startY));
      row.style.transform = `translateY(${dy}px)`;
      const target = Math.max(0, Math.min(rows.length - 1, Math.round((rects[from].top + dy - rects[0].top) / h)));
      if (target !== to) { to = target; buzz(5); }
      rows.forEach((r, i) => {
        if (r === row) return;
        let shift = 0;
        if (from < to && i > from && i <= to) shift = -h;
        if (from > to && i >= to && i < from) shift = h;
        r.style.transform = shift ? `translateY(${shift}px)` : '';
      });
    };
    const up = () => {
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', up);
      handle.removeEventListener('pointercancel', up);
      const order = rows.map(r => r.dataset.key);
      const [k] = order.splice(from, 1);
      order.splice(to, 0, k);
      rows.forEach(r => { r.style.transform = ''; r.classList.remove('dragging'); });
      onDone(order);
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', up);
    handle.addEventListener('pointercancel', up);
  }));
}

// MARK: Sheets: place details and Nearby

function openSheet(html, short = false) {
  sheetOpen = true;
  sheetHost.innerHTML = `<div class="scrim" data-close><div class="sheet ${short ? 'short' : ''}" role="dialog">${html}</div></div>`;
  bindSheetClose(closeSheet);
}
function bindSheetClose(fn) {
  sheetHost.querySelector('.scrim').onclick = e => { if (e.target.classList.contains('scrim')) fn(); };
  sheetHost.querySelectorAll('[data-done]').forEach(b => { b.onclick = fn; });
}
function closeSheet() {
  sheetOpen = false;
  sheetHost.innerHTML = '';
  render();
}

// MARK: Premium for guests
// Only Premium members can host votes with friends. A guest without Premium gets the
// Premium extras (photos, ratings, price, hours) in one such vote per calendar month,
// matching PremiumTaste.swift in the app.
function sharedBy() {
  if (!snap || !me) return null;
  const month = new Date().toISOString().slice(0, 7);
  const claim = load('ftv-premium-vote');
  if (claim && claim.month === month) return claim.code === code ? snap.game.hostName : null;
  store('ftv-premium-vote', { month, code });
  return snap.game.hostName;
}

const teaserHTML = () => `<div class="premium"><b>See more with Premium</b>Photos, ratings, price, hours and what reviewers say come with Fork the Vote Premium in the iPhone app.
  <div style="margin-top:10px"><a class="link" style="padding:0" href="${APP_STORE}">Get Fork the Vote</a></div></div>`;

const sharedBannerHTML = host => `<div class="premium"><b>👑 Premium is on for this vote</b>Thanks to ${esc(host)}. Want it for your own votes? <a class="link" style="padding:0" href="${APP_STORE}">Get Fork the Vote</a></div>`;

/** optionKey: the pick's key in this vote, so the server can look up its saved position. */
function detailsHTML(pick, extra = '', optionKey = null) {
  const host = sharedBy();
  let premium = teaserHTML();
  if (host && optionKey) premium = `${sharedBannerHTML(host)}<div id="pd" class="pd"><div class="pd-loading">Loading photos and ratings…</div></div>`;
  else if (host) premium = `<div class="premium"><b>👑 Premium is on for this vote</b>Thanks to ${esc(host)}. Photos, ratings and hours show for each place once it's someone's pick.</div>`;
  return `<div class="sheetbar"><span></span><button data-done>Done</button></div>
    <div class="details"><h2>${esc(pick.name)}</h2>
      ${pick.category || pick.miles != null ? `<div class="m">${esc(pick.category || 'Restaurant')}${pick.miles != null ? ` · ${pick.miles.toFixed(1)} mi` : ''}</div>` : ''}
      ${pick.address ? `<div class="addr">${esc(pick.address)}</div>` : ''}
      <div style="margin-top:16px;display:flex;gap:10px;flex-wrap:wrap">
        <a class="capsule" href="${mapsLink(pick)}" target="_blank" rel="noopener">${ICON.pin} ${IS_APPLE ? 'Open in Maps' : 'Open in Google Maps'}</a>${extra}</div>
      ${premium}
    </div>`;
}

function todayHours(lines) {
  if (!Array.isArray(lines) || lines.length !== 7) return null;
  const line = lines[(new Date().getDay() + 6) % 7]; // Google lists Monday first
  const i = line.indexOf(':');
  return i >= 0 ? line.slice(i + 1).trim() : line;
}

function premiumDetailsHTML(d) {
  if (!d) return `<div class="pd-empty">Google doesn't have extra details for this place.</div>`;
  const meta = [];
  if (d.rating != null) meta.push(`<span class="pd-star">★ ${d.rating.toFixed(1)}${d.ratingCount ? ` (${d.ratingCount.toLocaleString()})` : ''}</span>`);
  if (d.price) meta.push(esc(d.price));
  if (d.openNow != null) meta.push(`<span class="${d.openNow ? 'pd-open' : 'pd-closed'}">${d.openNow ? 'Open now' : 'Closed'}</span>`);
  const hours = todayHours(d.hours);
  if (hours) meta.push(esc(hours));
  const chips = [[d.goodForGroups, 'Good for groups'], [d.goodForChildren, 'Good for kids'],
    [d.outdoorSeating, 'Outdoor seating'], [d.takeout, 'Takeout']].filter(c => c[0]).map(c => `<span class="pd-chip">${c[1]}</span>`);
  const credits = [...new Set((d.photos || []).map(p => p.credit).filter(Boolean))];
  return `${d.photos?.length ? `<div class="pd-photos">${d.photos.map(p => `<img src="${esc(p.url)}" alt="" loading="lazy">`).join('')}</div>` : ''}
    ${meta.length ? `<div class="pd-meta">${meta.join(' · ')}</div>` : ''}
    ${d.summary ? `<p class="pd-text">${esc(d.summary)}</p>` : ''}
    ${d.reviewSummary ? `<div class="pd-h">What people say</div><p class="pd-text">${esc(d.reviewSummary)}</p>` : ''}
    ${chips.length ? `<div class="pd-chips">${chips.join('')}</div>` : ''}
    ${d.website ? `<a class="link" style="padding:0" href="${esc(d.website)}" target="_blank" rel="noopener">Website</a>` : ''}
    <div class="pd-credit">Details from Google${credits.length ? ` · Photos: ${credits.map(esc).join(', ')}` : ''}</div>`;
}

async function loadPremiumDetails(optionKey) {
  const box = sheetHost.querySelector('#pd');
  if (!box) return;
  try {
    const res = await fetch(`${API}/details?code=${code}&key=${encodeURIComponent(optionKey)}`);
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'failed');
    if (sheetHost.querySelector('#pd') === box) box.innerHTML = premiumDetailsHTML(data.details);
  } catch {
    if (sheetHost.querySelector('#pd') === box) box.innerHTML = `<div class="pd-empty">Couldn't load photos and ratings right now.</div>`;
  }
}

function openDetails(pick, optionKey = null) {
  openSheet(detailsHTML(pick, '', optionKey), true);
  if (optionKey && sharedBy()) loadPremiumDetails(optionKey);
}

// Same types, order and emoji as the app (Cuisine in Models/NearbyPlaces.swift).
const CUISINES = [
  ['mix', '🎲', 'Mix It Up'], ['pizza', '🍕', 'Pizza'], ['mexican', '🌮', 'Mexican'], ['burgers', '🍔', 'Burgers'],
  ['american', '🇺🇸', 'American'], ['italian', '🍝', 'Italian'], ['chinese', '🥡', 'Chinese'], ['sushi', '🍣', 'Sushi'],
  ['asian', '🥢', 'Asian'], ['thai', '🍜', 'Thai'], ['indian', '🍛', 'Indian'], ['seafood', '🦞', 'Seafood'],
  ['steakhouse', '🥩', 'Steakhouse'], ['bbq', '🍖', 'BBQ'], ['breakfast', '🥞', 'Breakfast & Brunch'],
  ['deli', '🥪', 'Deli & Sandwiches'], ['bars', '🍺', 'Bar & Grill'], ['coffee', '☕️', 'Coffee & Cafes'],
  ['greek', '🫒', 'Greek & Mediterranean'], ['japanese', '🍱', 'Japanese'], ['korean', '🇰🇷', 'Korean'],
  ['vietnamese', '🍲', 'Vietnamese'], ['ramen', '🍜', 'Ramen & Noodles'], ['middleEastern', '🧆', 'Middle Eastern'],
  ['wings', '🍗', 'Wings'], ['salads', '🥗', 'Salads & Healthy'], ['vegetarian', '🥦', 'Vegetarian & Vegan'],
  ['fastFood', '🍟', 'Fast Food'], ['bakery', '🍰', 'Bakery & Desserts'],
];
// The distance slider's stops: finer at the low end, where big cities need it.
const STOPS = [0.5, 1, 1.5, 2, 3, 4, 5, 7, 10, 15];
const milesLabel = m => `${m} mi`;
// Short form for the button (same as the app's Cuisine.shortName).
const SHORT = { breakfast: 'Breakfast', deli: 'Deli', coffee: 'Cafes', greek: 'Greek', ramen: 'Noodles',
  middleEastern: 'Mid. Eastern', salads: 'Healthy', vegetarian: 'Veggie', bakery: 'Desserts' };
const savedMiles = Number(load('ftv-miles2')) || 5;
const nearby = { miles: STOPS.includes(savedMiles) ? savedMiles : 5, cuisine: 'mix', q: '', area: undefined, here: null, places: [], state: 'ok', seq: 0 };

function openNearby() {
  if (nearby.area === undefined) nearby.area = snap.game.area ?? null;
  openSheet(`<div class="sheetbar"><span style="min-width:50px"></span><span class="t">Nearby</span><button data-done>Done</button></div>
    <div class="controls" id="nb-controls"></div><div class="plist" id="nb-list"></div>`);
  drawNearbyControls();
  loadNearby();
}

const openSlots = () => draft.names.filter(s => !s.trim()).length;
const isPicked = p => draft.names.some(n => n.trim().toLowerCase() === p.name.toLowerCase());

function drawNearbyControls() {
  const el = document.getElementById('nb-controls');
  if (!el) return;
  const preset = snap.game.area;
  const note = nearby.area ? (preset && nearby.area.name === preset.name ? 'Set by the host' : 'Not your current location') : '';
  const slots = openSlots();
  el.innerHTML = `<button class="areabtn" data-nb="area">${ICON.pin}<span><div>${esc(nearby.area?.name ?? 'Current Location')}</div>
      ${note ? `<div class="note">${note}</div>` : ''}</span><span class="chg">Change</span></button>
    <div class="search">${ICON.search}<input id="nb-q" value="${esc(nearby.q)}" placeholder="Search by name, like a favorite" autocomplete="off" enterkeyhint="search"></div>
    <div class="filterrow">
      <label class="typepick ${nearby.q.trim() ? 'off' : ''}"><span class="sr">Type of food</span>
        <span class="cap" aria-hidden="true">${(([id, emoji, name]) => `${emoji} ${esc(SHORT[id] || name)}`)(CUISINES.find(c => c[0] === nearby.cuisine))}</span>
        <select id="nb-type">${CUISINES.map(([id, emoji, name]) => `<option value="${id}" ${nearby.cuisine === id ? 'selected' : ''}>${emoji}  ${esc(name)}</option>`).join('')}</select></label>
      <label class="dist"><span id="nb-dist">Within ${milesLabel(nearby.miles)}</span>
        <input id="nb-miles" type="range" min="0" max="${STOPS.length - 1}" step="1" value="${STOPS.indexOf(nearby.miles)}" aria-label="Distance"></label>
    </div>
    <div class="hint">${slots > 0 ? `Tap + to add a place (${slots} left), or tap its name for details.` : 'Your picks are full. Clear one to swap in a place.'}</div>`;
  const range = el.querySelector('#nb-miles');
  range.oninput = () => { el.querySelector('#nb-dist').textContent = `Within ${milesLabel(STOPS[+range.value])}`; buzz(4); };
  // Search once the thumb is let go, not at every stop on the way.
  range.onchange = () => { nearby.miles = STOPS[+range.value]; store('ftv-miles2', nearby.miles); drawNearbyControls(); loadNearby(); };
  el.querySelector('#nb-type').onchange = e => { nearby.cuisine = e.target.value; buzz(); drawNearbyControls(); loadNearby(); };
  el.querySelector('[data-nb=area]').onclick = openAreaPicker;
  let t;
  const input = el.querySelector('#nb-q');
  input.oninput = () => {
    const hadChips = !!nearby.q.trim();
    nearby.q = input.value;
    clearTimeout(t);
    t = setTimeout(() => {
      if (hadChips !== !!nearby.q.trim()) { drawNearbyControls(); const i = document.getElementById('nb-q'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }
      loadNearby();
    }, 400);
  };
}

function getHere() {
  return new Promise((resolve, reject) => {
    if (nearby.here && Date.now() - nearby.here.at < 300000) return resolve(nearby.here);
    if (!navigator.geolocation) return reject(new Error('unavailable'));
    navigator.geolocation.getCurrentPosition(
      p => { nearby.here = { latitude: p.coords.latitude, longitude: p.coords.longitude, at: Date.now() }; resolve(nearby.here); },
      err => reject(err), { enableHighAccuracy: false, timeout: 15000, maximumAge: 300000 });
  });
}

async function loadNearby() {
  const seq = ++nearby.seq;
  const q = nearby.q.trim();
  drawNearbyList(q ? `Searching for “${esc(q)}”…` : `Finding places near ${esc(nearby.area?.name ?? 'you')}…`);
  let where;
  try { where = nearby.area ?? await getHere(); }
  catch { if (seq === nearby.seq) { nearby.state = 'denied'; drawNearbyList(); } return; }
  try {
    const params = new URLSearchParams({ lat: where.latitude, lon: where.longitude, miles: nearby.miles });
    if (q) params.set('q', q); else params.set('cuisine', nearby.cuisine);
    const data = await call('/nearby?' + params);
    if (seq !== nearby.seq) return;
    nearby.places = data.places || [];
    nearby.state = nearby.places.length ? 'ok' : (q ? 'nomatch' : 'none');
  } catch {
    if (seq !== nearby.seq) return;
    nearby.state = 'failed';
  }
  drawNearbyList();
}

function drawNearbyList(loadingText) {
  const el = document.getElementById('nb-list');
  if (!el) return;
  const msg = (icon, title, body, btn = '') => `<div class="empty">${icon}<div class="t">${title}</div><p>${body}</p>${btn}</div>`;
  const state = nearby.state;
  if (loadingText) el.innerHTML = `<div class="empty"><span class="spinner dark"></span><p style="margin-top:12px">${loadingText}</p></div>`;
  else if (state === 'denied') el.innerHTML = msg(ICON.slash, 'Location is off', 'Allow location for this site to see places near you, or pick a city. You can always type your own picks.', '<button class="link" data-nb="pick-city" style="margin-top:8px">Choose a City</button>');
  else if (state === 'failed') el.innerHTML = msg(ICON.fork, "Couldn't load places", 'Check your connection and try again.', '<button class="link" data-nb="retry" style="margin-top:8px">Try Again</button>');
  else if (state === 'nomatch') el.innerHTML = msg(ICON.bigsearch, 'No matches nearby', 'Check the spelling, try a bigger distance, or just type it in as a pick.');
  else if (state === 'none') el.innerHTML = msg(ICON.fork, 'Nothing found', 'Try a bigger distance or a different type of food.');
  else {
    const slots = openSlots();
    el.innerHTML = nearby.places.map((p, i) => {
      const picked = isPicked(p);
      return `<div class="prow"><div class="grow" data-pdetail="${i}"><div class="n">${esc(p.name)}</div><div class="m">${esc(p.category)} · ${p.miles.toFixed(1)} mi</div></div>
        <button class="addbtn ${picked ? 'done' : ''}" data-padd="${i}" ${picked || !slots ? 'disabled' : ''} aria-label="${picked ? 'Picked' : 'Add to picks'}">${picked ? ICON.done : ICON.plus}</button></div>`;
    }).join('');
  }
  el.querySelector('[data-nb=retry]')?.addEventListener('click', loadNearby);
  el.querySelector('[data-nb=pick-city]')?.addEventListener('click', openAreaPicker);
  el.querySelectorAll('[data-padd]').forEach(b => b.onclick = () => addPick(nearby.places[+b.dataset.padd]));
  el.querySelectorAll('[data-pdetail]').forEach(d => d.onclick = () => showNearbyDetail(nearby.places[+d.dataset.pdetail]));
}

function showNearbyDetail(p) {
  const saved = sheetHost.innerHTML;
  const canAdd = !isPicked(p) && openSlots() > 0;
  sheetHost.innerHTML = `<div class="scrim"><div class="sheet short" role="dialog">${detailsHTML(p, canAdd ? '<button class="capsule" data-add-from-detail>Add to Picks</button>' : '')}</div></div>`;
  const back = () => {
    sheetHost.innerHTML = saved;
    bindSheetClose(closeSheet);
    drawNearbyControls();
    drawNearbyList();
  };
  bindSheetClose(back);
  const add = sheetHost.querySelector('[data-add-from-detail]');
  if (add) add.onclick = () => { back(); addPick(p); };
}

function addPick(place) {
  const slot = draft.names.findIndex(s => !s.trim());
  if (slot < 0) return;
  draft.names[slot] = place.name;
  draft.places[place.name.toLowerCase()] = place;
  buzz(15);
  toast(`Added ${place.name}`);
  drawNearbyControls();
  drawNearbyList();
}

function openAreaPicker() {
  const list = document.getElementById('nb-list');
  const controls = document.getElementById('nb-controls');
  if (!list || !controls) return;
  controls.innerHTML = `<div class="search">${ICON.search}<input id="area-q" placeholder="City, neighborhood or ZIP" autocomplete="off" enterkeyhint="search"></div>
    <button class="areabtn" data-area="here">${ICON.pin}<span>Current Location</span></button>
    ${snap.game.area ? `<button class="areabtn" data-area="host">${ICON.pin}<span><div>${esc(snap.game.area.name)}</div><div class="note">Set by the host</div></span></button>` : ''}`;
  list.innerHTML = '';
  const choose = area => { nearby.area = area; drawNearbyControls(); loadNearby(); };
  controls.querySelector('[data-area=here]').onclick = () => choose(null);
  controls.querySelector('[data-area=host]')?.addEventListener('click', () => choose(snap.game.area));
  const input = controls.querySelector('#area-q');
  input.focus();
  let t;
  input.oninput = () => {
    clearTimeout(t);
    t = setTimeout(async () => {
      const q = input.value.trim();
      if (q.length < 2) { list.innerHTML = ''; return; }
      try {
        const data = await call('/geocode?q=' + encodeURIComponent(q));
        list.innerHTML = (data.areas || []).map((a, i) => `<div class="prow"><div class="grow" data-a="${i}"><div class="n">${esc(a.name)}</div><div class="m">${esc(a.subtitle)}</div></div></div>`).join('')
          || '<div class="empty"><p>No places found.</p></div>';
        list.querySelectorAll('[data-a]').forEach(d => d.onclick = () => choose(data.areas[+d.dataset.a]));
      } catch { list.innerHTML = "<div class=\"empty\"><p>Couldn't search. Try again.</p></div>"; }
    }, 350);
  };
}

function toast(text) {
  document.querySelectorAll('.toast').forEach(t => t.remove());
  const t = document.createElement('div');
  t.className = 'toast'; t.textContent = text;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 1400);
}

// MARK: Events

function bind() {
  app.querySelector('[data-action=menu]')?.addEventListener('click', () => { menuOpen = !menuOpen; render(); });
  app.querySelector('[data-action=leave]')?.addEventListener('click', async () => {
    menuOpen = false;
    if (!window.confirm('Leave this vote? The others will carry on without you.')) return render();
    await update({ left: true });
    me = null; store('ftv-' + code, null); render();
  });

  // Enter a code
  const codeForm = app.querySelector('[data-form=code]');
  const goCode = () => {
    const c = codeForm.code.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (c.length === 6) location.search = '?code=' + c;
  };
  codeForm?.addEventListener('submit', e => { e.preventDefault(); goCode(); });
  if (codeForm) app.querySelector('[data-action=code]').addEventListener('click', goCode);

  // Join
  const joinForm = app.querySelector('[data-form=join]');
  const join = async () => {
    const name = joinForm.name.value.trim();
    if (!name) { error = 'Enter your name.'; return render(); }
    store('ftv-name', name);
    busy = true; error = ''; render();
    try {
      const res = await call('/join', { code, name, playerId: me?.playerId, token: me?.token });
      me = { ...res, name }; store('ftv-' + code, me);
      await refresh(true);
    } catch (err) { error = err.message; } finally { busy = false; render(); }
  };
  joinForm?.addEventListener('submit', e => { e.preventDefault(); join(); });
  if (joinForm) app.querySelector('[data-action=join]').addEventListener('click', join);

  // Invite
  app.querySelector('[data-action=invite]')?.addEventListener('click', async () => {
    const url = `https://forkthevote.com/v/${code}`;
    const text = `${snap.game.hostName} started a Fork the Vote! Tap to vote, no app needed: ${url}\n\nVote code: ${code}`;
    try {
      if (navigator.share) await navigator.share({ text });
      else { await navigator.clipboard.writeText(text); toast('Invite copied'); }
    } catch {}
  });

  // Picks
  const picksForm = app.querySelector('[data-form=picks]');
  if (picksForm) {
    picksForm.addEventListener('input', e => {
      const i = Number(e.target.name?.replace('pick', ''));
      if (!Number.isInteger(i)) return;
      draft.names[i] = e.target.value;
      e.target.previousElementSibling.classList.toggle('on', !!e.target.value.trim());
      app.querySelector('[data-action=picks]').disabled = busy || draft.names.filter(s => s.trim()).length !== snap.game.picksPerPlayer;
    });
    picksForm.addEventListener('keydown', e => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      const next = picksForm.querySelector(`[name=pick${Number(e.target.name.replace('pick', '')) + 1}]`);
      next ? next.focus() : e.target.blur();
    });
    picksForm.addEventListener('focusout', () => setTimeout(() => {
      if (document.activeElement?.tagName !== 'INPUT') refresh();
    }, 50));
  }
  app.querySelector('[data-action=nearby]')?.addEventListener('click', () => { document.activeElement?.blur(); openNearby(); });
  app.querySelector('[data-action=picks]')?.addEventListener('click', () => {
    const picks = draft.names.map(s => s.trim()).filter(Boolean).map(name => {
      const place = draft.places[name.toLowerCase()];
      return place ? { name, lat: place.lat, lon: place.lon, category: place.category } : { name };
    });
    buzz(20);
    update({ picks, picksDone: true });
  });

  // Veto
  app.querySelectorAll('[data-veto]').forEach(el => el.addEventListener('click', e => {
    if (e.target.closest('.info')) return;
    buzz(); draft.veto = draft.veto === el.dataset.veto ? null : el.dataset.veto; render();
  }));
  app.querySelector('[data-action=veto]')?.addEventListener('click', () => { buzz(20); update({ veto: draft.veto, vetoDone: true }); });
  app.querySelector('[data-action=skipveto]')?.addEventListener('click', () => update({ veto: '', vetoDone: true }));

  // Rank and tiebreak
  app.querySelector('[data-action=rank]')?.addEventListener('click', () => {
    buzz(20);
    const stage = snap.stage;
    if (stage.id !== 'tiebreak') return update({ ranking: draft.order, rankDone: true });
    const mine = snap.player(me.playerId);
    update({ tiebreaks: { ...mine.tiebreaks, [String(stage.round)]: draft.order } });
  });

  // ⓘ details
  app.querySelectorAll('[data-info]').forEach(b => b.addEventListener('click', e => {
    e.stopPropagation();
    const o = snap.option(b.dataset.info);
    if (o) openDetails(o.pick, o.key);
  }));
}

// MARK: Start

render();
if (code) {
  refresh(true);
  setInterval(() => { if (!document.hidden && !busy) refresh(); }, POLL_MS);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
}
