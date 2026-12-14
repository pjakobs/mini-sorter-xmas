// Whole shifts with a scripted player: runs each scenario in tests/game.html with headless Chrome
// (see browser.js) and checks the score.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { skip, startServer, stopServer, runPage } from './browser.js';
import { validate } from '../api/_board.js';

before(startServer);
after(stopServer);
/** @typedef {import('./game-harness.js').GameResults} GameResults */
/**
 * @template {keyof GameResults} K
 * @param {K} name
 * @returns {Promise<GameResults[K]>}
 */
const runScenario = name => runPage(`tests/game.html?scenario=${name}`);
/** Every present in the wave ends up counted exactly once @param {import('./game-harness.js').ShiftResult} r */
function allAccountedFor(r) {
  const s = r.end.score;
  assert.equal(s.delivered + s.wrong + s.missed + s.coal + s.ponies, r.wave, JSON.stringify(s));
  assert.equal(r.left, 0, 'nothing left on the sorter');
  // And the leaderboard server accepts this real result for its day
  const v = validate({ day: 20261224, points: r.end.points, score: s, playerId: 'testplayer1', name: 'Test', team: '' }, new Date(Date.UTC(2026, 11, 24, 12)));
  assert.ok(v.ok, 'leaderboard refuses a real shift: ' + (v.ok ? '' : v.error));
}

/** @type {GameResults['good']} */
let good;

test('a careful player delivers most presents, fills sleighs and never uses the wrong sleigh', { skip }, async () => {
  good = await runScenario('good');
  const s = good.end.score;
  assert.equal(good.end.phase, 'over');
  allAccountedFor(good);
  assert.equal(s.wrong, 0);
  assert.equal(s.coded, s.noReads, 'every no-read coded');
  assert.ok(s.delivered >= 0.8 * (good.wave - s.coal - s.ponies), `delivered ${s.delivered} of ${good.wave}`);
  assert.ok(s.fullSleighs >= 2);
  assert.equal(good.end.points, s.delivered * 10 + s.express * 20 + s.streakBonus + s.fullSleighs * 20 + s.elves * 15 - s.wrong * 20 - s.missed * 10 - s.laps);
  assert.ok(s.express > 0, 'some express presents made it in time');
  assert.ok(s.streakBonus > 0 && s.bestStreak >= 8, 'a long streak pays');
});

test('the shift has three scanner reboots, a rush and three elves, and a quick player catches every elf', { skip }, () => {
  assert.equal(good.events.filter(e => e === 'Scanner rebooting!').length, 3);
  assert.equal(good.events.filter(e => e === 'Rush hour!').length, 1);
  assert.equal(good.end.score.elvesSeen, 3);
  assert.equal(good.end.score.elves, 3);
});

test('at 22:00 sleigh A takes its last Europe load and switches to Asia & Oceania', { skip }, () => {
  assert.equal(good.before22.sleighs[0].regionName, 'Europe');
  assert.equal(good.after22.sleighs[0].regionName, 'Asia & Oceania');
  assert.ok(good.events.some(e => /^22:00: last call for Europe!/.test(e)));
});

test('nobody at the console: sleighs only leave at their deadlines, presents go round and miss Christmas', { skip }, async () => {
  const r = await runScenario('idle');
  allAccountedFor(r);
  assert.equal(r.dispatches, 0);
  assert.equal(r.before22.sleighs[0].onBoard, 9, 'sleigh A full and waiting');
  assert.ok(r.end.score.laps > 10);
  assert.ok(r.end.score.missed > good.end.score.missed + 5);
  assert.equal(r.end.score.coded, 0);
  assert.equal(r.end.score.elves, 0, 'nobody clicked the elf');
  assert.equal(r.end.score.elvesSeen, 3);
  assert.ok(r.end.points < good.end.points);
});

test('coding no-reads to the wrong sleigh costs points', { skip }, async () => {
  const r = await runScenario('wrong');
  allAccountedFor(r);
  assert.ok(r.end.score.wrong > 0);
  assert.ok(r.end.score.wrong <= r.end.score.coded);
  assert.ok(r.end.score.streakBonus < good.end.score.streakBonus, 'wrong presents break the streak');
  assert.ok(r.events.some(e => /on the wrong sleigh/.test(e)));
  assert.ok(r.end.points < good.end.points);
});

test('a faster sorter blurs more labels', { skip }, async () => {
  const r = await runScenario('fast');
  allAccountedFor(r);
  assert.ok(r.end.score.noReads > good.end.score.noReads);
});
