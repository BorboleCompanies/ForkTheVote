// Fork the Vote: vote logic for the web.
// A line-by-line port of OnlineSnapshot and Dedupe in the iOS app
// (Online/OnlineModels.swift). Phones and the web must reach the same stage,
// options, scores and winner from the same records, so keep the two in step.

export const MAX_TIEBREAK_ROUNDS = 2;

// MARK: Duplicate matching (Dedupe in Swift)

/** "The Olive Garden!" and "olive garden" give the same key. */
export function dedupeKey(name) {
  let s = String(name || '')
    .normalize('NFD').replace(/\p{M}/gu, '')   // diacritic-insensitive
    .toLowerCase()
    .replaceAll('&', 'and')
    .replaceAll("'s", 's')
    .replaceAll('’s', 's');
  if (s.startsWith('the ')) s = s.slice(4);
  return Array.from(s).filter(c => /[\p{L}\p{N}]/u.test(c)).join('');
}

export function levenshtein(a, b) {
  a = Array.from(a); b = Array.from(b);
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const current = [i, ...Array(b.length).fill(0)];
    for (let j = 1; j <= b.length; j++) {
      current[j] = Math.min(previous[j] + 1, current[j - 1] + 1,
        previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    previous = current;
  }
  return previous[b.length];
}

/** Different picks that are probably the same place ("Olive Garden" / "Olive Gardens"). */
export function similar(a, b) {
  const la = Array.from(a).length, lb = Array.from(b).length;
  if (a === b || Math.min(la, lb) < 3) return false;
  if (la >= 4 && lb >= 4 && (a.includes(b) || b.includes(a))) return true;
  return levenshtein(a, b) <= (Math.max(la, lb) >= 8 ? 2 : 1);
}

// MARK: Coin flip (FNV-1a, same as the phones)

const FNV_OFFSET = 0xcbf29ce484222325n;
const FNV_PRIME = 0x100000001b3n;
const MASK = 0xffffffffffffffffn;

export function stableHash(text) {
  let hash = FNV_OFFSET;
  for (const byte of new TextEncoder().encode(text)) {
    hash ^= BigInt(byte);
    hash = (hash * FNV_PRIME) & MASK;
  }
  return hash;
}

export function coinFlip(keys, seed) {
  let best = null, bestHash = null;
  for (const k of keys) {
    const h = stableHash(seed + k);
    if (best === null || h < bestHash) { best = k; bestHash = h; }
  }
  return best;
}

// MARK: Snapshot

/**
 * game:    { code, hostID, hostName, vetoEnabled, picksPerPlayer, started, roster[], dropped[],
 *            reviewed: Option[] | null, cancelled, createdAt, area }
 * players: [{ id, name, hostedBy, joinedAt (ms), picks[], picksDone, veto: key|''|null,
 *            vetoDone, ranking[], rankDone, tiebreaks{round:[keys]}, left }]
 * Option:  { key, pick: { name, lat?, lon?, category? }, nominators[] }
 */
export class Snapshot {
  constructor(game, players) {
    this.game = game;
    this.players = players;
  }

  player(id) { return this.players.find(p => p.id === id); }

  name(id) {
    if (id === this.game.hostID && !this.player(id)) return this.game.hostName;
    return this.player(id)?.name ?? 'Someone';
  }

  /** Before the start: everyone who joined. After: the roster, minus anyone dropped or gone. */
  get active() {
    if (!this.game.started) {
      return this.players.filter(p => !p.left).sort((a, b) => a.joinedAt - b.joinedAt);
    }
    return this.game.roster
      .filter(id => !this.game.dropped.includes(id))
      .map(id => this.player(id))
      .filter(p => p && !p.left);
  }

  /** Every pick, with exact duplicates merged. */
  get autoOptions() {
    const options = [];
    for (const player of this.active) {
      for (const pick of player.picks) {
        const key = dedupeKey(pick.name);
        if (!key) continue;
        const existing = options.find(o => o.key === key);
        if (existing) {
          if (!existing.nominators.includes(player.id)) existing.nominators.push(player.id);
          if (existing.pick.lat == null && pick.lat != null) existing.pick = pick;
        } else {
          options.push({ key, pick, nominators: [player.id] });
        }
      }
    }
    return options;
  }

  get options() { return this.game.reviewed ?? this.autoOptions; }

  option(key) { return this.options.find(o => o.key === key); }

  get vetoedKeys() {
    if (!this.game.vetoEnabled) return new Set();
    return new Set(this.active.map(p => p.veto).filter(v => v));
  }

  /** What's left to rank. If every option was vetoed, nothing is removed. */
  get remaining() {
    const vetoed = this.vetoedKeys;
    const left = this.options.filter(o => !vetoed.has(o.key));
    return left.length ? left : this.options;
  }

  get vetoedOptions() {
    const vetoed = this.vetoedKeys;
    return this.options.filter(o => vetoed.has(o.key));
  }

  /** Lower is better: each player's rank (1 = favorite), added up. */
  scores(keys, rankings) {
    const totals = {};
    for (const k of keys) totals[k] = 0;
    for (const player of this.active) {
      const ranking = rankings(player) ?? [];
      for (const k of keys) {
        const i = ranking.indexOf(k);
        totals[k] += i >= 0 ? i + 1 : keys.length;
      }
    }
    return totals;
  }

  get baseScores() {
    return this.scores(this.remaining.map(o => o.key), p => p.ranking);
  }

  static lowest(scores, order) {
    const values = Object.values(scores);
    if (!values.length) return [];
    const best = Math.min(...values);
    return order.filter(k => scores[k] === best);
  }

  get tiebreakState() {
    const order = this.remaining.map(o => o.key);
    let tied = Snapshot.lowest(this.baseScores, order);
    let round = 1;
    while (tied.length > 1) {
      if (round > MAX_TIEBREAK_ROUNDS) {
        return { winner: coinFlip(tied, this.game.code), open: null, coinFlip: true };
      }
      const key = String(round);
      if (!this.active.every(p => p.tiebreaks[key] != null)) {
        return { winner: null, open: { round, tied }, coinFlip: false };
      }
      const roundScores = this.scores(tied, p => p.tiebreaks[key]);
      tied = Snapshot.lowest(roundScores, tied);
      round += 1;
    }
    return { winner: tied[0] ?? null, open: null, coinFlip: false };
  }

  get wonByCoinFlip() { return this.tiebreakState.coinFlip; }

  /** Final order: the winner first, then everything else by score (stable, like Swift). */
  get results() {
    const scores = this.baseScores;
    const list = this.remaining
      .map((option, i) => ({ option, score: scores[option.key] ?? 0, i }))
      .sort((a, b) => a.score - b.score || a.i - b.i);
    const winner = this.tiebreakState.winner;
    const w = list.findIndex(r => r.option.key === winner);
    if (w > 0) list.unshift(...list.splice(w, 1));
    return list.map(({ option, score }) => ({ option, score }));
  }

  /** 'cancelled' | 'lobby' | 'picks' | 'review' | 'veto' | 'ranking' | 'tiebreak' | 'results' */
  get stage() {
    const g = this.game;
    if (g.cancelled) return { id: 'cancelled' };
    if (!g.started) return { id: 'lobby' };
    const people = this.active;
    if (!people.length) return { id: 'cancelled' };
    if (!people.every(p => p.picksDone)) return { id: 'picks' };
    if (g.reviewed == null) return { id: 'review' };
    if (g.vetoEnabled && !people.every(p => p.vetoDone)) return { id: 'veto' };
    if (!people.every(p => p.rankDone)) return { id: 'ranking' };
    const open = this.tiebreakState.open;
    if (open) return { id: 'tiebreak', round: open.round, tied: open.tied };
    return { id: 'results' };
  }

  needsAction(id) {
    const stage = this.stage;
    const me = this.active.find(p => p.id === id);
    if (!me) return stage.id === 'review' && id === this.game.hostID;
    switch (stage.id) {
      case 'picks': return !me.picksDone;
      case 'review': return id === this.game.hostID;
      case 'veto': return !me.vetoDone;
      case 'ranking': return !me.rankDone;
      case 'tiebreak': return me.tiebreaks[String(stage.round)] == null;
      default: return false;
    }
  }

  get waitingOn() { return this.active.filter(p => this.needsAction(p.id)); }
}
