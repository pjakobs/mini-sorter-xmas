// Unit tests for the leaderboard (api/_board.js), with an in-memory store instead of Vercel Blob.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validate, rank, handlers, entryPath, parsePath, cleanName } from '../api/_board.js';
import { RECIPE, totalPoints, earnedPoints } from '../js/wave.js';

const NOW = new Date(Date.UTC(2026, 11, 24, 10, 0));
const presents = RECIPE.presents;

/** A plausible breakdown for the day, and its points @param {Partial<Record<string, number>>} [over] */
function shift(over = {}) {
  const score = { delivered: presents - 4, express: 2, streakBonus: 200, wrong: 1, laps: 9, missed: 3, fullSleighs: 4,
    elves: 2, elvesSeen: 3, coal: 1, ponies: 1, noReads: 20, coded: 19, bestStreak: 15, ...over };
  const points = totalPoints(/** @type {Parameters<typeof totalPoints>[0]} */ (/** @type {unknown} */ (score)));
  return { points, score };
}
/** @param {string} playerId @param {string} name @param {string} team @param {Partial<Record<string, number>>} [over] */
const body = (playerId, name, team, over) => ({ ...shift(over), playerId, name });

function memoryStore() {
  /** @type {Map<string, string>} */
  const files = new Map();
  return {
    files,
    /** @param {string} prefix */
    async list(prefix) { return [...files.keys()].filter(k => k.startsWith(prefix)); },
    /** @param {string} path @param {string} b */
    async put(path, b) { files.set(path, b); },
  };
}

test('a plausible score is accepted', () => {
  const v = validate(body('abcdefgh12', 'Peter', 'Loop'), NOW);
  assert.ok(v.ok, JSON.stringify(v));
});

test('scores that do not fit the day are refused', () => {
  /** @param {object} b */
  const err = b => { const v = validate(b, NOW); return v.ok ? 'accepted' : v.error; };
  assert.match(err({ ...body('abcdefgh12', 'P', ''), points: 99999 }), /don’t add up/);
  assert.match(err(body('abcdefgh12', 'P', '', { delivered: presents + 5 })), /doesn’t fit/);
  assert.match(err(body('abcdefgh12', 'P', '', { elves: 4, elvesSeen: 4 })), /doesn’t fit/);
  assert.match(err(body('abcdefgh12', 'P', '', { streakBonus: 100000 })), /Bad value|doesn’t fit/);
  assert.match(err(body('abcdefgh12', '   ', '')), /name/);
  assert.match(err(body('NOT-VALID', 'P', '')), /player id/);
  assert.match(err(body('abcdefgh12', 'P', '', { laps: -1 })), /Bad value/);
});

test('the speed bonus counts, up to half of what was earned; a page without it still posts', () => {
  const base = shift().score;
  const max = Math.round(earnedPoints(/** @type {Parameters<typeof earnedPoints>[0]} */ (/** @type {unknown} */ (base))) * 0.5);
  const ok = validate({ ...shift({ speedBonus: max }), playerId: 'abcdefgh12', name: 'P' }, NOW);
  assert.ok(ok.ok, ok.ok ? '' : ok.error);
  const tooMuch = validate({ ...shift({ speedBonus: max + 50 }), playerId: 'abcdefgh12', name: 'P' }, NOW);
  assert.ok(!tooMuch.ok);
  assert.ok(validate({ ...shift(), playerId: 'abcdefgh12', name: 'P' }, NOW).ok, 'no speedBonus field: counted as 0');
});

test('names are cleaned, and survive the trip through a file name, emoji and all', () => {
  assert.equal(cleanName('  Jürgen   <b>the</b> 🎅 Elf of the Year 2026 '), 'Jürgen bthe/b 🎅 Elf');
  const e = { playerId: 'abcdefgh12', name: 'Jürgen 🎅', points: -42, at: 1797248931013 };
  assert.deepEqual(parsePath(entryPath(e)), e);
  assert.equal(parsePath('scores/all/../../etc.json'), null);
});

test('the ranking takes each player’s best, and earlier wins a tie', () => {
  /** @type {import('../api/_board.js').Entry[]} */
  const entries = [
    { playerId: 'aaaaaaaa', name: 'Anna', points: 900, at: 1 },
    { playerId: 'aaaaaaaa', name: 'Anna', points: 1200, at: 2 },
    { playerId: 'bbbbbbbb', name: 'Bas', points: 1200, at: 3 },
    { playerId: 'cccccccc', name: 'Cor', points: 1300, at: 4 },
    { playerId: 'dddddddd', name: 'Dirk', points: 100, at: 5 },
    { playerId: 'dddddddd', name: 'Dirk K.', points: 50, at: 6 },
  ];
  const r = rank(entries, 'bbbbbbbb');
  assert.equal(r.players, 4);
  assert.deepEqual(r.top.map(x => [x.rank, x.name, x.points]), [[1, 'Cor', 1300], [2, 'Anna', 1200], [3, 'Bas', 1200], [4, 'Dirk K.', 100]], 'the latest name counts');
  assert.deepEqual(r.me, { rank: 3, name: 'Bas', points: 1200, me: true });
});

test('beyond the top 10 the ranking still says where you are', () => {
  const entries = Array.from({ length: 14 }, (_, i) => ({ playerId: 'player' + String(i).padStart(2, '0'), name: 'P' + i, points: 1000 - i * 10, at: i }));
  const r = rank(entries, 'player13');
  assert.equal(r.top.length, 10);
  assert.equal(r.me?.rank, 14);
});

test('POST saves a score and answers with the ranking; GET reads it back', async () => {
  const store = memoryStore();
  const { GET, POST } = handlers(store, () => NOW);
  /** @param {object} b */
  const post = b => POST(new Request('http://x/api/scores', { method: 'POST', body: JSON.stringify(b) }));
  const r1 = await post(body('abcdefgh12', 'Peter', 'Loop'));
  assert.equal(r1.status, 200);
  const j1 = await r1.json();
  assert.equal(j1.players, 1);
  assert.equal(j1.me.rank, 1);
  const r2 = await post(body('zyxwvuts98', 'Sanne', 'Infeed', { missed: 1, delivered: presents - 2 }));
  assert.equal((await r2.json()).me.rank, 1, 'a better score goes to the top');
  const bad = await post({ ...body('abcdefgh12', 'Peter', 'Loop'), points: 5 });
  assert.equal(bad.status, 422);
  assert.equal(store.files.size, 2, 'a refused score is not saved');
  const g = await (await GET(new Request('http://x/api/scores?me=abcdefgh12'))).json();
  assert.deepEqual(g.top.map((/** @type {{ name: string }} */ x) => x.name), ['Sanne', 'Peter']);
  assert.equal(g.me.rank, 2);
});
