// The browser side of the daily leaderboard: who you are (a random id, plus the name and team
// you entered, kept in this browser), posting a score and fetching the day's ranking from
// /api/scores. Everything fails softly: without the server (e.g. a local `npx serve`) the game
// simply shows that the leaderboard isn't available.

/**
 * @typedef {{ rank: number, name: string, team: string, points: number, me: boolean }} Row
 * @typedef {{ players: number, top: Row[], me: Row | null, teams: { team: string, best: number, players: number, top: string }[] }} Ranking
 * @typedef {{ id: string, name: string, team: string }} Player
 */

const KEY = 'nps-player';

/** This browser's player: a stable random id, and the name and team once entered @returns {Player} */
export function player() {
  /** @type {Partial<Player>} */
  let p = {};
  try { p = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { /* none yet */ }
  if (!p.id || !/^[a-z0-9]{8,24}$/.test(p.id)) {
    p.id = Array.from(crypto.getRandomValues(new Uint8Array(10)), b => (b % 36).toString(36)).join('');
    save({ id: p.id, name: p.name || '', team: p.team || '' });
  }
  return { id: p.id, name: p.name || '', team: p.team || '' };
}
/** @param {Player} p */
function save(p) {
  try { localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* storage unavailable: asked again next time */ }
}
/** Remembers the name and team for next time @param {string} name @param {string} team */
export function setPlayer(name, team) {
  const p = player();
  save({ id: p.id, name, team });
}

/** @param {Response} r */
async function read(r) {
  const data = await r.json().catch(() => null);
  if (!r.ok) throw new Error((data && data.error) || 'The leaderboard is not available');
  return /** @type {Ranking} */ (data);
}

/** The day's ranking @param {number} day @returns {Promise<Ranking>} */
export async function fetchRanking(day) {
  return read(await fetch(`/api/scores?day=${day}&me=${player().id}`));
}

/**
 * Posts a finished shift's score and returns the day's ranking with it in
 * @param {number} day
 * @param {number} points
 * @param {Record<string, number>} score
 * @returns {Promise<Ranking>}
 */
export async function postScore(day, points, score) {
  const p = player();
  return read(await fetch('/api/scores', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ day, points, score, playerId: p.id, name: p.name, team: p.team }),
  }));
}
