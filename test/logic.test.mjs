import assert from 'node:assert/strict';
import { dedupeKey, similar, Snapshot, coinFlip, stableHash } from '../web/logic.js';

assert.equal(dedupeKey('The Olive Garden!'), 'olivegarden');
assert.equal(dedupeKey("Applebee's"), 'applebees');
assert.equal(dedupeKey('Applebee’s'), 'applebees');
assert.equal(dedupeKey('Café Rio'), 'caferio');
assert.equal(dedupeKey('P.F. Chang & Co'), 'pfchangandco');
assert.ok(similar('olivegarden', 'olivegardens'));
assert.ok(!similar('subway', 'chipotle'));
// FNV-1a reference value for "a": 0xaf63dc4c8601ec8c
assert.equal(stableHash('a'), 0xaf63dc4c8601ec8cn);

const p = (id, extra = {}) => ({ id, name: id, hostedBy: null, joinedAt: 1, picks: [], picksDone: false,
  veto: null, vetoDone: false, ranking: [], rankDone: false, tiebreaks: {}, left: false, ...extra });
const game = { code: 'ABC234', hostID: 'h', hostName: 'H', vetoEnabled: true, picksPerPlayer: 2,
  started: true, roster: ['h', 'w'], dropped: [], reviewed: null, cancelled: false };
let players = [
  p('h', { picks: [{ name: 'Tacos' }, { name: 'Sushi' }], picksDone: true }),
  p('w', { picks: [{ name: 'tacos' }, { name: 'Pizza' }] }),
];
let s = new Snapshot(game, players);
assert.equal(s.stage.id, 'picks');
assert.deepEqual(s.waitingOn.map(x => x.id), ['w']);
players[1].picksDone = true;
s = new Snapshot(game, players);
assert.equal(s.stage.id, 'review');
assert.deepEqual(s.autoOptions.map(o => o.key), ['tacos', 'sushi', 'pizza']);
assert.deepEqual(s.autoOptions[0].nominators, ['h', 'w']);
game.reviewed = s.autoOptions;
players.forEach(x => { x.vetoDone = true; });
players[0].veto = 'pizza'; players[1].veto = '';
s = new Snapshot(game, players);
assert.equal(s.stage.id, 'ranking');
assert.deepEqual(s.remaining.map(o => o.key), ['tacos', 'sushi']);
players[0].ranking = ['tacos', 'sushi']; players[0].rankDone = true;
players[1].ranking = ['sushi', 'tacos']; players[1].rankDone = true;
s = new Snapshot(game, players);
assert.equal(s.stage.id, 'tiebreak'); assert.equal(s.stage.round, 1);
players[0].tiebreaks['1'] = ['tacos', 'sushi']; players[1].tiebreaks['1'] = ['sushi', 'tacos'];
players[0].tiebreaks['2'] = ['tacos', 'sushi']; players[1].tiebreaks['2'] = ['sushi', 'tacos'];
s = new Snapshot(game, players);
assert.equal(s.stage.id, 'results');
assert.ok(s.wonByCoinFlip);
assert.equal(s.results[0].option.key, coinFlip(['tacos', 'sushi'], 'ABC234'));
console.log('logic tests passed');
