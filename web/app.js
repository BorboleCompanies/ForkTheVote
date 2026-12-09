// Fork the Vote: vote in the browser.
// Talks to the relay (worker/src/index.js); works out the stage with logic.js,
// exactly as the phones do.
import { Snapshot, dedupeKey } from './logic.js';

const API = location.hostname.endsWith('github.io') ? 'https://forkthevote.com/api' : '/api';
const APP_STORE = 'https://apps.apple.com/app/apple-store/id6761288326?pt=128458725&ct=webvote&mt=8';
const POLL_MS = 4000;

const app = document.getElementById('app');
const code = (new URLSearchParams(location.search).get('code') || '')
  .toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);

let me = load();          // { playerId, token, name }
let snap = null;          // latest Snapshot
let draft = {};           // unsaved choices for the current stage
let draftStage = '';
let busy = false;
let error = '';
let timer = null;
let lastData = '';

// MARK: Storage (best effort: some browsers block it)

function load() {
  try { return JSON.parse(localStorage.getItem('ftv-' + code) || 'null'); } catch { return null; }
}
function save(value) {
  try { value ? localStorage.setItem('ftv-' + code, JSON.stringify(value)) : localStorage.removeItem('ftv-' + code); } catch {}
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

async function refresh() {
  try {
    const data = await call('/game/' + code);
    const text = JSON.stringify(data);
    const changed = text !== lastData || error;
    lastData = text;
    if (!changed && snap) return;           // nothing new: don't disturb typing
    const { game, players } = data;
    const before = snap?.stage;
    snap = new Snapshot(game, players);
    const typing = document.activeElement?.tagName === 'INPUT';
    if (typing && before && JSON.stringify(before) === JSON.stringify(snap.stage)) { error = ''; return; }
    if (me && !players.some(p => p.id === me.playerId)) { me = null; save(null); }
    error = '';
  } catch (e) {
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
    await refresh();
  } catch (e) {
    error = e.message;
    if (e.status === 403) { me = null; save(null); }
  } finally { busy = false; render(); }
}

function startPolling() {
  clearInterval(timer);
  timer = setInterval(() => { if (!document.hidden && !busy) refresh(); }, POLL_MS);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
}

// MARK: Rendering helpers

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const h = (strings, ...values) => strings.reduce((out, s, i) => out + s + (i < values.length ? values[i] : ''), '');

function header(label, title, sub = '') {
  return h`<img class="logo small" src="../web/icon.png" alt="">
    <div class="label">${esc(label)}</div><h2>${esc(title)}</h2>${sub ? h`<p class="sub">${sub}</p>` : ''}`;
}

function people(list, waitingIds = new Set()) {
  return h`<div class="people">${list.map(p =>
    h`<span class="chip ${waitingIds.size ? (waitingIds.has(p.id) ? 'waiting' : 'done') : ''}">${esc(p.name)}</span>`).join('')}</div>`;
}

function waitingNote() {
  const waiting = snap.waitingOn;
  const ids = new Set(waiting.map(p => p.id));
  const stage = snap.stage.id;
  let text = waiting.length ? `Waiting on ${waiting.map(p => esc(p.name)).join(', ')}.` : 'Almost there…';
  if (stage === 'review') text = `${esc(snap.game.hostName)} is checking the picks for duplicates.`;
  return h`<div class="spinner"></div><p class="note">${text}</p>${people(snap.active, ids)}`;
}

function appLink(text = 'Want push alerts and nearby search? Get the free app.') {
  return h`<div class="applink"><p class="note">${text}</p>
    <a class="btn secondary" style="margin-top:10px" href="${APP_STORE}">Get Fork the Vote</a></div>`;
}

const errorLine = () => error ? h`<p class="error">${esc(error)}</p>` : '';

// MARK: Screens

function render() {
  if (!code) return renderNoCode();
  if (!snap) return renderLanding();
  const stage = snap.stage;
  const stageKey = stage.id + (stage.round || '');
  if (stageKey !== draftStage) { draft = {}; draftStage = stageKey; }
  if (stage.id === 'cancelled') return show(header('Vote ended', 'This vote was ended.', 'The host ended it before a winner was picked.') + appLink('Start your own vote with the free app.'));
  if (!me) return snap.game.started ? renderStartedWithoutMe() : renderJoin();
  const mine = snap.player(me.playerId);
  if (snap.game.started && !snap.active.some(p => p.id === me.playerId)) {
    return show(header('Vote in progress', "You're not in this round", 'The vote started without you, or the host removed you.') + appLink());
  }
  switch (stage.id) {
    case 'lobby': return show(header(`Code ${code}`, "You're in!", `Waiting for ${esc(snap.game.hostName)} to start the vote.`)
      + '<div class="spinner"></div>' + people(snap.active) + leaveButton());
    case 'picks': return mine.picksDone ? waitScreen('Picks') : renderPicks();
    case 'review': return waitScreen('Picks are in');
    case 'veto': return mine.vetoDone ? waitScreen('Veto') : renderVeto();
    case 'ranking': return mine.rankDone ? waitScreen('Rank') : renderRank(snap.remaining.map(o => o.key), 'Rank', 'Your favorite first', null);
    case 'tiebreak': return mine.tiebreaks[String(stage.round)] != null ? waitScreen("It's a tie")
      : renderRank(stage.tied, stage.round > 1 ? 'Still tied! 🤝' : "It's a tie! 🤝",
        stage.round >= 2 ? 'Rank them one more time. If it’s still tied, a coin flip decides.' : 'Rank the tied places one more time.', stage.round);
    case 'results': return renderResults();
  }
}

function show(html) { app.innerHTML = html; bind(); }

function renderNoCode() {
  show(h`<img class="logo" src="../web/icon.png" alt="Fork the Vote"><h1>Join a vote</h1>
    <p class="sub">Enter the 6-character code from your invite.</p>
    <form class="stack" data-action="code"><input type="text" name="code" maxlength="6" autocapitalize="characters"
      autocomplete="off" placeholder="ABC234" aria-label="Vote code" required>
    <button class="btn">Continue</button></form>`);
}

function renderLanding() {
  const notFound = error && /No vote/.test(error);
  show(h`<img class="logo" src="../web/icon.png" alt="Fork the Vote">
    <h1>${notFound ? 'Vote not found' : "You're invited to vote!"}</h1>
    <p class="sub">${notFound ? 'Check the code with whoever invited you.' : 'Everyone picks. One place wins.'}</p>
    <div class="code">${esc(code)}</div>
    ${notFound ? '' : '<div class="spinner"></div>'}${notFound ? '' : errorLine()}`);
}

function renderJoin() {
  show(h`<img class="logo" src="../web/icon.png" alt="Fork the Vote">
    <h1>${esc(snap.game.hostName)} invited you to vote!</h1>
    <p class="sub">Everyone picks. One place wins.</p>
    <div class="code">${esc(code)}</div>
    <form class="stack" data-action="join">
      <input type="text" name="name" maxlength="24" placeholder="Your name" aria-label="Your name" autocomplete="given-name" required>
      <button class="btn" ${busy ? 'disabled' : ''}>Vote in your browser</button>
    </form>${errorLine()}
    <p class="or">or</p>
    <a class="btn secondary" href="${APP_STORE}">Get the free iPhone app</a>
    ${people(snap.active)}`);
}

function renderStartedWithoutMe() {
  show(header(`Code ${code}`, 'This vote already started', `${esc(snap.game.hostName)}'s vote is underway, so new people can't join.`)
    + appLink('Start your own vote next time with the free app.'));
}

function waitScreen(label) {
  show(header(label, 'Thanks! You’re all set for now.', '') + waitingNote() + errorLine() + leaveButton());
}

function renderPicks() {
  const n = snap.game.picksPerPlayer;
  const picks = draft.picks ?? Array(n).fill('');
  draft.picks = picks;
  const taken = new Set(snap.active.filter(p => p.id !== me.playerId).flatMap(p => p.picks.map(x => dedupeKey(x.name))));
  show(header('Your picks', `Where do you want to eat?`, `Add up to ${n} place${n === 1 ? '' : 's'}. Repeat picks merge automatically.`)
    + h`<form class="stack" data-action="picks">${picks.map((v, i) =>
      h`<input type="text" name="pick${i}" maxlength="80" value="${esc(v)}" placeholder="${i === 0 ? 'e.g. Tacos El Rey' : 'Another place (optional)'}"
        aria-label="Pick ${i + 1}" autocomplete="off">`).join('')}
      <button class="btn" ${busy ? 'disabled' : ''}>Submit picks</button></form>
      ${taken.size ? h`<p class="note">Others have picked ${taken.size} place${taken.size === 1 ? '' : 's'} so far.</p>` : ''}`
    + errorLine() + leaveButton());
}

function renderVeto() {
  const chosen = draft.veto ?? null;
  show(header('Veto', 'Veto one?', 'Tap a place to knock it out, or skip.')
    + h`<ul class="list">${snap.options.map(o =>
      h`<li class="item ${chosen === o.key ? 'vetoed' : ''}" data-veto="${esc(o.key)}" role="button">${esc(o.name ?? o.pick.name)}</li>`).join('')}</ul>
    <div class="stack"><button class="btn" data-action="veto" ${busy || !chosen ? 'disabled' : ''}>Veto it</button>
    <button class="btn secondary" data-action="skipveto" ${busy ? 'disabled' : ''}>Skip, I'm fine with all</button></div>`
    + errorLine() + leaveButton());
}

function renderRank(keys, title, sub, round) {
  const order = draft.order ?? [];
  draft.order = order;
  const name = k => snap.option(k)?.pick.name ?? k;
  const done = order.length === keys.length;
  show(header(round ? 'Tiebreak' : 'Rank', title, sub)
    + h`<p class="note">Tap places in order: favorite first.</p><ul class="list">${keys.map(k => {
      const i = order.indexOf(k);
      return h`<li class="item ${i >= 0 ? 'picked' : ''}" data-rank="${esc(k)}" role="button">
        <span class="badge">${i >= 0 ? i + 1 : ''}</span>${esc(name(k))}</li>`;
    }).join('')}</ul>
    <div class="stack"><button class="btn" data-action="rank" data-round="${round ?? ''}" ${busy || !done ? 'disabled' : ''}>Submit ranking</button>
    ${order.length ? '<button class="btn ghost" data-action="undo">Undo last</button>' : ''}</div>`
    + errorLine() + leaveButton());
}

function renderResults() {
  const results = snap.results;
  const top = results[0];
  show(h`<img class="logo small" src="../web/icon.png" alt=""><div class="label">The winner</div>
    <div class="winner"><div>🏆</div><div class="name">${esc(top?.option.pick.name ?? 'No winner')}</div>
    ${snap.wonByCoinFlip ? '<p class="note">Still tied after two revotes, so a coin flip decided.</p>' : ''}</div>
    <ul class="list">${results.slice(1).map((r, i) =>
      h`<li class="item done"><span class="badge">${i + 2}</span>${esc(r.option.pick.name)}<span class="meta">${r.score} pts</span></li>`).join('')}
    ${snap.vetoedOptions.map(o => h`<li class="item done vetoed">${esc(o.pick.name)}<span class="meta">vetoed</span></li>`).join('')}</ul>
    <p class="note">Lower points win: each person's ranks, added up.</p>`
    + appLink('Host your own vote next time. Fork the Vote is free on iPhone.'));
}

function leaveButton() { return '<button class="btn ghost" data-action="leave">Leave this vote</button>'; }

// MARK: Events

function bind() {
  app.querySelector('form[data-action=code]')?.addEventListener('submit', e => {
    e.preventDefault();
    const c = new FormData(e.target).get('code').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (c.length === 6) location.search = '?code=' + c;
  });
  app.querySelector('form[data-action=join]')?.addEventListener('submit', async e => {
    e.preventDefault();
    const name = new FormData(e.target).get('name');
    busy = true; error = ''; render();
    try {
      const res = await call('/join', { code, name, playerId: me?.playerId, token: me?.token });
      me = { ...res, name }; save(me);
      await refresh();
    } catch (err) { error = err.message; } finally { busy = false; render(); }
  });
  const picksForm = app.querySelector('form[data-action=picks]');
  if (picksForm) {
    picksForm.addEventListener('input', e => {
      const i = Number(e.target.name?.replace('pick', ''));
      if (Number.isInteger(i)) draft.picks[i] = e.target.value;
    });
    picksForm.addEventListener('submit', e => {
      e.preventDefault();
      const picks = draft.picks.map(s => s.trim()).filter(Boolean)
        .filter((s, i, all) => all.findIndex(x => dedupeKey(x) === dedupeKey(s)) === i)
        .map(name => ({ name }));
      if (!picks.length) { error = 'Add at least one place.'; return render(); }
      update({ picks, picksDone: true });
    });
  }
  app.querySelectorAll('[data-veto]').forEach(el => el.addEventListener('click', () => {
    draft.veto = draft.veto === el.dataset.veto ? null : el.dataset.veto; render();
  }));
  app.querySelector('[data-action=veto]')?.addEventListener('click', () => update({ veto: draft.veto, vetoDone: true }));
  app.querySelector('[data-action=skipveto]')?.addEventListener('click', () => update({ veto: '', vetoDone: true }));
  app.querySelectorAll('[data-rank]').forEach(el => el.addEventListener('click', () => {
    const k = el.dataset.rank;
    const i = draft.order.indexOf(k);
    if (i >= 0) draft.order.splice(i, 1); else draft.order.push(k);
    render();
  }));
  app.querySelector('[data-action=undo]')?.addEventListener('click', () => { draft.order.pop(); render(); });
  app.querySelector('[data-action=rank]')?.addEventListener('click', e => {
    const round = e.target.dataset.round;
    if (!round) return update({ ranking: draft.order, rankDone: true });
    const mine = snap.player(me.playerId);
    update({ tiebreaks: { ...mine.tiebreaks, [round]: draft.order } });
  });
  app.querySelector('[data-action=leave]')?.addEventListener('click', async () => {
    if (!confirmLeave()) return;
    await update({ left: true });
    me = null; save(null); render();
  });
}

function confirmLeave() {
  // A plain confirm() is fine here: the page has nothing else running.
  return window.confirm('Leave this vote? The others will carry on without you.');
}

// MARK: Start

render();
if (code) { refresh(); startPolling(); }
