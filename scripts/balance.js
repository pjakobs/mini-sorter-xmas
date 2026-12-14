// What a change does to the game's balance: plays whole shifts with the scripted players from
// tests/game-harness.js in headless Chrome and prints their scores side by side.
//
//   npm run balance                         careful, fast, wrong and idle players, on the test shift
//   npm run balance -- --seeds 3            each player on 3 different shifts (averages shown)
//   npm run balance -- --only good,fast     just these players
//
// Players: good (careful, default speed), fast (careful at 4.5 m/s), wrong (codes no-reads to the
// wrong sleigh), idle (nobody at the console). The good and fast players also catch elves and free
// jams after about 2 seconds. They code no-reads instantly, so humans will do worse at high speed.
import { skip, startServer, stopServer, runPage } from '../tests/browser.js';

/** @typedef {import('../tests/game-harness.js').ShiftResult} ShiftResult */

const args = process.argv.slice(2);
const opt = (/** @type {string} */ name, /** @type {string} */ def) => {
  const i = args.indexOf('--' + name);
  return i >= 0 && args[i + 1] ? args[i + 1] : def;
};
const players = opt('only', 'good,fast,wrong,idle').split(',');
const seeds = [20261224, ...Array.from({ length: Number(opt('seeds', '1')) - 1 }, (_, k) => 1000 + k * 7919)];

if (skip) {
  console.error(skip);
  process.exit(1);
}

const ICONS = { eyes: '🏷️', right: '🎯', forgotten: '🎁', express: '⚡', elf: '🧝' };
/** @param {ShiftResult} r */
function row(r) {
  const e = r.end, s = e.score;
  return {
    points: e.points,
    delivered: s.delivered,
    wrong: s.wrong,
    missed: s.missed,
    laps: s.laps,
    express: s.express + '/8',
    streak: s.bestStreak,
    speedBonus: s.speedBonus,
    elves: s.elves + '/' + s.elvesSeen,
    jams: e.jamsFixed.length + ' fixed' + (e.jamsAuto ? ', ' + e.jamsAuto + ' auto' : ''),
    badges: e.achievements.map(a => ICONS[/** @type {keyof typeof ICONS} */ (a)] || a).join(''),
  };
}

await startServer();
try {
  /** @type {Record<string, unknown>[]} */
  const table = [];
  for (const p of players) {
    /** @type {number[]} */
    const pts = [];
    for (const seed of seeds) {
      process.stderr.write(`Playing ${p} on shift ${seed}…\n`);
      /** @type {ShiftResult} */
      const r = await runPage(`tests/game.html?scenario=${p}&seed=${seed}`);
      pts.push(r.end.points);
      table.push({ player: p, shift: seed, ...row(r) });
    }
    if (seeds.length > 1) {
      const avg = Math.round(pts.reduce((a, b) => a + b, 0) / pts.length);
      table.push({ player: p, shift: 'average', points: avg, delivered: `range ${Math.min(...pts)}–${Math.max(...pts)}` });
    }
  }
  console.table(table);
} finally {
  await stopServer();
}
