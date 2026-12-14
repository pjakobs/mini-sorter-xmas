// Unit tests for the leaderboard (api/_board.js), with an in-memory store instead of Vercel Blob.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validate, rank, handlers, entryPath, parsePath, cleanName } from '../api/_board.js';
import { makeWave, SCORE } from '../js/wave.js';

const DAY = 20261224;
const NOW = new Date(Date.UTC(2026, 11, 24, 10, 0));
const wave = makeWave(DAY);
const presents = wave.filter(p => p.kind === 'present').length;

/** A plausible breakdown for the day, and its points @param {Partial<Record<string, number>>} [over] */
function shift(over = {}) {
  const score = { delivered: presents - 4, express: 2, streakBonus: 200, wrong: 1, laps: 9, missed: 3, fullSleighs: 4,
    elves: 2, elvesSeen: 3, coal: 1, ponies: 1, noReads: 20, coded: 19, bestStreak: 15, ...over };
  const points = score.delivered * SCORE.delivered + score.express * SCORE.express + score.streakBonus + score.fullSleighs * SCORE.fullSleigh
    + score.elves * SCORE.elf + score.wrong * SCORE.wrong + score.laps * SCORE.lap + score.missed * SCORE.missed;
  return { day: DAY, points, score };
}
/** @param {string} playerId @param {string} name @param {string} team @param {Partial<Record<string, number>>} [over] */
const body = (playerId, name, team, over) => ({ ...shift(over), playerId, name, team });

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

test('a plausible score for today is accepted', () => {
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
  assert.match(err({ ...body('abcdefgh12', 'P', ''), day: 20261201 }), /not today/);
  assert.match(err(body('abcdefgh12', '   ', '')), /name/);
  assert.match(err(body('NOT-VALID', 'P', '')), /player id/);
  assert.match(err(body('abcdefgh12', 'P', '', { laps: -1 })), /Bad value/);
});

test('names are cleaned, and survive the trip through a file name, emoji and all', () => {
  assert.equal(cleanName('  Jürgen   <b>the</b> 🎅 Elf of the Year 2026 '), 'Jürgen bthe/b 🎅 Elf');
  const e = { playerId: 'abcdefgh12', name: 'Jürgen 🎅', team: 'Team Ö & Co', points: -42, at: 1797248931013 };
  assert.deepEqual(parsePath(entryPath(DAY, e)), e);
  assert.equal(parsePath('scores/20261224/../../etc.json'), null);
});

test('the ranking takes each player’s best, earlier wins a tie, and ranks teams by their best player', () => {
  /** @type {import('../api/_board.js').Entry[]} */
  const entries = [
    { playerId: 'aaaaaaaa', name: 'Anna', team: 'Loop', points: 900, at: 1 },
    { playerId: 'aaaaaaaa', name: 'Anna', team: 'Loop', points: 1200, at: 2 },
    { playerId: 'bbbbbbbb', name: 'Bas', team: 'loop', points: 1200, at: 3 },
    { playerId: 'cccccccc', name: 'Cor', team: 'Infeed', points: 1300, at: 4 },
    { playerId: 'dddddddd', name: 'Dirk', team: '', points: 100, at: 5 },
  ];
  const r = rank(entries, 'bbbbbbbb');
  assert.equal(r.players, 4);
  assert.deepEqual(r.top.map(x => [x.rank, x.name, x.points]), [[1, 'Cor', 1300], [2, 'Anna', 1200], [3, 'Bas', 1200], [4, 'Dirk', 100]]);
  assert.deepEqual(r.me, { rank: 3, name: 'Bas', team: 'loop', points: 1200, me: true });
  assert.deepEqual(r.teams.map(t => [t.team, t.best, t.players]), [['Infeed', 1300, 1], ['Loop', 1200, 2]]);
});

test('beyond the top 10 the ranking still says where you are', () => {
  const entries = Array.from({ length: 14 }, (_, i) => ({ playerId: 'player' + String(i).padStart(2, '0'), name: 'P' + i, team: '', points: 1000 - i * 10, at: i }));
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
  const g = await (await GET(new Request(`http://x/api/scores?day=${DAY}&me=abcdefgh12`))).json();
  assert.deepEqual(g.top.map((/** @type {{ name: string }} */ x) => x.name), ['Sanne', 'Peter']);
  assert.equal(g.me.rank, 2);
  assert.equal((await GET(new Request('http://x/api/scores?day=oops'))).status, 400);
});
