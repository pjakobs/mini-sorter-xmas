// The leaderboard's logic, separate from where the scores are kept, so it can be tested
// on its own (tests/board.test.js). scores.js connects it to Vercel Blob.
//
// There is one board for the whole event: every shift has the same ingredients (wave.js, RECIPE),
// so all scores can be compared. Every submitted score is one small file. Its name holds everything
// the ranking needs, so the ranking is built by listing the files, without opening them:
//   scores/all/<player id>.<points>.<name>.<time>.json   (the name in base64url)
// The file itself holds the full score breakdown, for looking into odd entries later.
import { RECIPE, SCORE, SPEED_BONUS, earnedPoints, totalPoints } from '../js/wave.js';

/** @typedef {import('../js/game.js').GameState['score']} Score */
/**
 * @typedef {{ playerId: string, name: string, points: number, at: number }} Entry
 * @typedef {{ list: (prefix: string) => Promise<string[]>, put: (path: string, body: string) => Promise<void> }} Store
 */

const MAX_NAME = 20;
const SCORE_KEYS = /** @type {const} */ (['delivered', 'express', 'streakBonus', 'wrong', 'laps', 'missed', 'fullSleighs',
  'elves', 'elvesSeen', 'coal', 'ponies', 'noReads', 'coded', 'bestStreak']);

const PREFIX = 'scores/all/';

/** Cleans a name: no control characters or surrounding space, at most 20 characters @param {unknown} s */
export function cleanName(s) {
  const t = String(s ?? '').replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim();
  return Array.from(t).slice(0, MAX_NAME).join('').trim(); // by characters, so an emoji is never cut in half
}

/** @param {string} s */
const b64 = s => Buffer.from(s, 'utf8').toString('base64url');
/** @param {string} s */
const unb64 = s => Buffer.from(s, 'base64url').toString('utf8');

/** The file name for an entry @param {Entry} e */
export function entryPath(e) {
  return `${PREFIX}${e.playerId}.${e.points}.${b64(e.name)}.${e.at}.json`;
}
/** Reads an entry back from its file name, or null if it isn't one @param {string} path */
export function parsePath(path) {
  const m = /^scores\/all\/([a-z0-9]{8,24})\.(-?\d+)\.([A-Za-z0-9_-]*)\.(\d+)\.json$/.exec(path);
  if (!m) return null;
  return { playerId: m[1], points: Number(m[2]), name: unb64(m[3]), at: Number(m[4]) };
}

/**
 * Checks a submitted score against what every shift is made of (RECIPE): the counts have hard
 * limits, and the points must add up from the breakdown. Not cheat-proof, but enough to keep
 * made-up numbers off a friendly office leaderboard.
 * @param {any} body the POSTed JSON
 * @param {Date} now
 * @returns {{ ok: true, entry: Entry, score: Record<string, number> } | { ok: false, error: string }}
 */
export function validate(body, now) {
  if (!body || typeof body !== 'object') return { ok: false, error: 'No score sent' };
  const playerId = String(body.playerId ?? '');
  if (!/^[a-z0-9]{8,24}$/.test(playerId)) return { ok: false, error: 'Bad player id' };
  const name = cleanName(body.name);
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
  // The speed bonus (newer games send it; an older page doesn't): at most half of what was earned
  const sb = s.speedBonus ?? 0;
  if (!Number.isInteger(sb) || sb < 0 || sb > 5000) return { ok: false, error: 'Bad value for speedBonus' };
  score.speedBonus = sb;
  const fails = [
    score.delivered + score.wrong + score.missed > RECIPE.presents,
    score.express > Math.min(RECIPE.express, score.delivered),
    score.coal > RECIPE.coal,
    score.ponies > RECIPE.ponies,
    score.elves > score.elvesSeen || score.elvesSeen > 3,
    score.fullSleighs * 9 > score.delivered + score.wrong,
    score.coded > score.noReads,
    score.bestStreak > score.delivered,
    score.streakBonus > 2 * (score.delivered * SCORE.delivered + score.express * SCORE.express),
    score.speedBonus > Math.ceil(earnedPoints(/** @type {Parameters<typeof earnedPoints>[0]} */ (/** @type {unknown} */ (score))) * SPEED_BONUS.max),
  ];
  if (fails.some(Boolean)) return { ok: false, error: 'That score doesn’t fit the shift' };
  const points = totalPoints(/** @type {Parameters<typeof totalPoints>[0]} */ (/** @type {unknown} */ (score)));
  if (points !== Number(body.points)) return { ok: false, error: 'The points don’t add up' };
  return { ok: true, score, entry: { playerId, name, points, at: now.getTime() } };
}

/**
 * The ranking: each player's best score, best first (earlier wins a tie), the top 10 and
 * where `me` stands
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
  // A player's latest name counts, in case they changed it
  /** @type {Map<string, Entry>} */
  const latest = new Map();
  for (const e of entries) { const l = latest.get(e.playerId); if (!l || e.at > l.at) latest.set(e.playerId, e); }
  const players = [...best.values()]
    .map(e => { const l = latest.get(e.playerId) || e; return { ...e, name: l.name }; })
    .sort((a, b) => b.points - a.points || a.at - b.at);
  const row = (/** @type {Entry} */ e, /** @type {number} */ i) => ({ rank: i + 1, name: e.name, points: e.points, me: e.playerId === me });
  const myIndex = players.findIndex(p => p.playerId === me);
  return {
    players: players.length,
    top: players.slice(0, 10).map(row),
    me: myIndex >= 0 ? row(players[myIndex], myIndex) : null,
  };
}

/**
 * The leaderboard's two requests, on a given store. GET ?me=… returns the ranking;
 * POST with a score saves it and returns the ranking with where it landed.
 * @param {Store} store
 * @param {() => Date} [clock]
 */
export function handlers(store, clock = () => new Date()) {
  /** @param {unknown} data @param {number} [status] */
  const json = (data, status = 200) => new Response(JSON.stringify(data), {
    status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  });
  const entries = async () => /** @type {Entry[]} */ ((await store.list(PREFIX)).map(parsePath).filter(Boolean));
  return {
    /** @param {Request} req */
    async GET(req) {
      const u = new URL(req.url);
      return json(rank(await entries(), String(u.searchParams.get('me') || '')));
    },
    /** @param {Request} req */
    async POST(req) {
      let body;
      try { body = await req.json(); } catch { return json({ error: 'Not JSON' }, 400); }
      const v = validate(body, clock());
      if (!v.ok) return json({ error: v.error }, 422);
      await store.put(entryPath(v.entry), JSON.stringify({ ...v.entry, score: v.score }));
      return json(rank([...await entries(), v.entry].filter((e, i, a) => a.findIndex(x => x.at === e.at && x.playerId === e.playerId) === i), v.entry.playerId));
    },
  };
}
