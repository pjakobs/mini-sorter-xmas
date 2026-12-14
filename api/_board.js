// The daily leaderboard's logic, separate from where the scores are kept, so it can be tested
// on its own (tests/board.test.js). scores.js connects it to Vercel Blob.
//
// Every submitted score is one small file. Its name holds everything the ranking needs, so the
// ranking is built by listing the day's files, without opening them:
//   scores/<day>/<player id>.<points>.<name>.<team>.<time>.json   (name and team in base64url)
// The file itself holds the full score breakdown, for looking into odd entries later.
import { makeWave, SCORE } from '../js/wave.js';

/** @typedef {import('../js/game.js').GameState['score']} Score */
/**
 * @typedef {{ playerId: string, name: string, team: string, points: number, at: number }} Entry
 * @typedef {{ list: (prefix: string) => Promise<string[]>, put: (path: string, body: string) => Promise<void> }} Store
 */

const MAX_NAME = 20;
const SCORE_KEYS = /** @type {const} */ (['delivered', 'express', 'streakBonus', 'wrong', 'laps', 'missed', 'fullSleighs',
  'elves', 'elvesSeen', 'coal', 'ponies', 'noReads', 'coded', 'bestStreak']);

/** A date as the game's day number: 20261214 @param {Date} d */
const utcDay = d => d.getUTCFullYear() * 10000 + (d.getUTCMonth() + 1) * 100 + d.getUTCDate();

/** Cleans a name or team: no control characters or surrounding space, at most 20 characters @param {unknown} s */
export function cleanName(s) {
  const t = String(s ?? '').replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim();
  return Array.from(t).slice(0, MAX_NAME).join('').trim(); // by characters, so an emoji is never cut in half
}

/** @param {string} s */
const b64 = s => Buffer.from(s, 'utf8').toString('base64url');
/** @param {string} s */
const unb64 = s => Buffer.from(s, 'base64url').toString('utf8');

/** The file name for an entry @param {number} day @param {Entry} e */
export function entryPath(day, e) {
  return `scores/${day}/${e.playerId}.${e.points}.${b64(e.name)}.${b64(e.team || '-')}.${e.at}.json`;
}
/** Reads an entry back from its file name, or null if it isn't one @param {string} path */
export function parsePath(path) {
  const m = /^scores\/\d{8}\/([a-z0-9]{8,24})\.(-?\d+)\.([A-Za-z0-9_-]*)\.([A-Za-z0-9_-]*)\.(\d+)\.json$/.exec(path);
  if (!m) return null;
  const team = unb64(m[4]);
  return { playerId: m[1], points: Number(m[2]), name: unb64(m[3]), team: team === '-' ? '' : team, at: Number(m[5]) };
}

/**
 * Checks a submitted score against the day's shift. Everyone gets the same presents on a day, so
 * the counts have hard limits; the points must add up from the breakdown. Not cheat-proof, but
 * enough to keep made-up numbers off a friendly office leaderboard.
 * @param {any} body the POSTed JSON
 * @param {Date} now
 * @returns {{ ok: true, day: number, entry: Entry, score: Record<string, number> } | { ok: false, error: string }}
 */
export function validate(body, now) {
  if (!body || typeof body !== 'object') return { ok: false, error: 'No score sent' };
  const day = Number(body.day);
  const today = utcDay(now);
  const near = [utcDay(new Date(now.getTime() - 86400000)), today, utcDay(new Date(now.getTime() + 86400000))];
  if (!near.includes(day)) return { ok: false, error: 'That shift is not today’s' };
  const playerId = String(body.playerId ?? '');
  if (!/^[a-z0-9]{8,24}$/.test(playerId)) return { ok: false, error: 'Bad player id' };
  const name = cleanName(body.name), team = cleanName(body.team);
  if (!name) return { ok: false, error: 'Please enter a name' };
  const s = body.score;
  if (!s || typeof s !== 'object') return { ok: false, error: 'No score breakdown' };
  /** @type {Record<string, number>} */
  const score = {};
  for (const k of SCORE_KEYS) {
    const v = s[k];
    if (!Number.isInteger(v) || v < 0 || v > 5000) return { ok: false, error: 'Bad value for ' + k };
    score[k] = v;
  }
  const wave = makeWave(day);
  const presents = wave.filter(p => p.kind === 'present').length;
  const express = wave.filter(p => p.express).length;
  const fails = [
    score.delivered + score.wrong + score.missed > presents,
    score.express > Math.min(express, score.delivered),
    score.coal > wave.filter(p => p.kind === 'coal').length,
    score.ponies > wave.filter(p => p.kind === 'pony').length,
    score.elves > score.elvesSeen || score.elvesSeen > 3,
    score.fullSleighs * 9 > score.delivered + score.wrong,
    score.coded > score.noReads,
    score.bestStreak > score.delivered,
    score.streakBonus > 2 * (score.delivered * SCORE.delivered + score.express * SCORE.express),
  ];
  if (fails.some(Boolean)) return { ok: false, error: 'That score doesn’t fit today’s shift' };
  const points = score.delivered * SCORE.delivered + score.express * SCORE.express + score.streakBonus
    + score.fullSleighs * SCORE.fullSleigh + score.elves * SCORE.elf + score.wrong * SCORE.wrong
    + score.laps * SCORE.lap + score.missed * SCORE.missed;
  if (points !== Number(body.points)) return { ok: false, error: 'The points don’t add up' };
  return { ok: true, day, score, entry: { playerId, name, team, points, at: now.getTime() } };
}

/**
 * The day's ranking: each player's best score, best first (earlier wins a tie), the top 10 and
 * where `me` stands; and the teams, ranked by their best player's score
 * @param {Entry[]} entries
 * @param {string} [me] a player id
 */
export function rank(entries, me = '') {
  /** @type {Map<string, Entry>} */
  const best = new Map();
  for (const e of entries) {
    const b = best.get(e.playerId);
    if (!b || e.points > b.points || (e.points === b.points && e.at < b.at)) best.set(e.playerId, e);
  }
  // A player's latest name and team count, in case they changed them during the day
  /** @type {Map<string, Entry>} */
  const latest = new Map();
  for (const e of entries) { const l = latest.get(e.playerId); if (!l || e.at > l.at) latest.set(e.playerId, e); }
  const players = [...best.values()]
    .map(e => { const l = latest.get(e.playerId) || e; return { ...e, name: l.name, team: l.team }; })
    .sort((a, b) => b.points - a.points || a.at - b.at);
  const row = (/** @type {Entry} */ e, /** @type {number} */ i) => ({ rank: i + 1, name: e.name, team: e.team, points: e.points, me: e.playerId === me });
  /** @type {Map<string, { team: string, best: number, players: number, top: string }>} */
  const teams = new Map();
  for (const p of players) {
    if (!p.team) continue;
    const key = p.team.toLowerCase();
    const t = teams.get(key);
    if (!t) teams.set(key, { team: p.team, best: p.points, players: 1, top: p.name });
    else t.players++;
  }
  const myIndex = players.findIndex(p => p.playerId === me);
  return {
    players: players.length,
    top: players.slice(0, 10).map(row),
    me: myIndex >= 0 ? row(players[myIndex], myIndex) : null,
    teams: [...teams.values()].sort((a, b) => b.best - a.best).slice(0, 10),
  };
}

/**
 * The leaderboard's two requests, on a given store. GET ?day=…&me=… returns the ranking;
 * POST with a score saves it and returns the ranking with where it landed.
 * @param {Store} store
 * @param {() => Date} [clock]
 */
export function handlers(store, clock = () => new Date()) {
  /** @param {unknown} data @param {number} [status] */
  const json = (data, status = 200) => new Response(JSON.stringify(data), {
    status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  });
  /** @param {number} day */
  const entriesOf = async day => /** @type {Entry[]} */ ((await store.list(`scores/${day}/`)).map(parsePath).filter(Boolean));
  return {
    /** @param {Request} req */
    async GET(req) {
      const u = new URL(req.url);
      const day = Number(u.searchParams.get('day'));
      if (!/^\d{8}$/.test(String(day))) return json({ error: 'Which day?' }, 400);
      return json(rank(await entriesOf(day), String(u.searchParams.get('me') || '')));
    },
    /** @param {Request} req */
    async POST(req) {
      let body;
      try { body = await req.json(); } catch { return json({ error: 'Not JSON' }, 400); }
      const v = validate(body, clock());
      if (!v.ok) return json({ error: v.error }, 422);
      await store.put(entryPath(v.day, v.entry), JSON.stringify({ ...v.entry, day: v.day, score: v.score }));
      return json(rank([...await entriesOf(v.day), v.entry].filter((e, i, a) => a.findIndex(x => x.at === e.at && x.playerId === e.playerId) === i), v.entry.playerId));
    },
  };
}
