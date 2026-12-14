// Unit tests for the game's rules. wave.js has no Three.js or DOM, so these run straight in Node.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeWave, makeIncidents, clockText, routeAt, sleighFor, noReadChance, sleighPoints, streakMultiplier, daySeed, prng, SHIFT_SECS, LAST_ARRIVAL, LEAD_SECS, EU_LEAD_SECS, REGIONS } from '../js/wave.js';

test('the clock runs from 18:00 to midnight in a three-minute shift', () => {
  assert.equal(clockText(0), '18:00');
  assert.equal(clockText(30), '19:00');
  assert.equal(clockText(120), '22:00');
  assert.equal(clockText(SHIFT_SECS), '24:00');
  assert.equal(clockText(SHIFT_SECS + 5), '24:00');
});

test('the same seed gives everyone the same wave, and another day a different one', () => {
  assert.deepEqual(makeWave(20261224), makeWave(20261224));
  assert.notDeepEqual(makeWave(20261224), makeWave(20261225));
  const a = prng(1), b = prng(1);
  for (let i = 0; i < 5; i++) assert.equal(a(), b());
});

test('daySeed is the date as a number', () => {
  assert.equal(daySeed(new Date(2026, 11, 14)), 20261214);
});

test('the wave builds up, arrives in order and stops in time for the last sleighs', () => {
  for (const seed of [1, 20261214, 20261224, 99]) {
    const w = makeWave(seed);
    assert.ok(w.length >= 50 && w.length <= 85, `seed ${seed}: ${w.length} presents`);
    for (let i = 1; i < w.length; i++) assert.ok(w[i].t > w[i - 1].t);
    assert.ok(w[w.length - 1].t < LAST_ARRIVAL);
    const firstMin = w.filter(p => p.t < 60).length, lastMin = w.filter(p => p.t >= 100 && p.t < 160).length;
    assert.ok(lastMin > firstMin, 'busier late than early');
    for (const p of w) {
      const leg = sleighFor(p.region);
      const lead = p.region === 'EU' ? EU_LEAD_SECS : LEAD_SECS;
      assert.ok(p.t >= leg.from && p.t < leg.until - lead + 1e-9, `${p.region} present at ${p.t} can make its sleigh`);
      assert.ok(REGIONS[p.region].cities.some(([c]) => c === p.city));
    }
    assert.ok(w.some(p => p.kind === 'coal') || seed === 99, 'some coal');
  }
});

test('sleigh A switches from Europe to Asia & Oceania at 22:00; sleigh B stays on the Americas', () => {
  assert.equal(routeAt('A', 119.9).region, 'EU');
  assert.equal(routeAt('A', 120).region, 'AS');
  assert.equal(routeAt('B', 0).region, 'AM');
  assert.equal(routeAt('B', SHIFT_SECS).region, 'AM');
  assert.deepEqual(sleighFor('AS'), { sleigh: 'A', from: 120, until: SHIFT_SECS });
});

test('a faster sorter means more no-reads, within limits', () => {
  assert.equal(noReadChance(0.6), noReadChance(1.5), 'slow speeds are all the same');
  assert.ok(noReadChance(1.5) < noReadChance(2.5));
  assert.equal(noReadChance(0.6), 0.2);
  assert.ok(noReadChance(10) <= 0.35 + 1e-9);
});

/** @param {import('../js/wave.js').Region} region */
const pr = (region, expressOk = false) => ({ region, expressOk });

test('sleigh points: +10 right, −20 wrong, +20 for a full sleigh, +20 more for express on time', () => {
  assert.deepEqual(sleighPoints([pr('EU'), pr('EU')], 'EU', 9, 0), { right: 2, wrong: 0, express: 0, streakBonus: 0, full: false, streak: 2, points: 20 });
  assert.deepEqual(sleighPoints([pr('EU'), pr('AM')], 'EU', 9, 0), { right: 1, wrong: 1, express: 0, streakBonus: 0, full: false, streak: 0, points: -10 });
  assert.equal(sleighPoints(Array(9).fill(pr('AM')), 'AM', 9, -100).points, 110, 'no streak bonus with the streak held at bay');
  assert.equal(sleighPoints([pr('AM', true)], 'AM', 9, 0).points, 30);
});

test('the streak doubles points from the 5th right present in a row and triples from the 12th', () => {
  assert.deepEqual([0, 4, 5, 11, 12, 30].map(streakMultiplier), [1, 1, 2, 2, 3, 3]);
  // 3 presents on a streak of 3: the 4th is ×1, the 5th and 6th ×2
  const r = sleighPoints([pr('EU'), pr('EU'), pr('EU')], 'EU', 9, 3);
  assert.equal(r.streak, 6);
  assert.equal(r.streakBonus, 20);
  assert.equal(r.points, 50);
  // A wrong present in between ends the streak
  assert.equal(sleighPoints([pr('EU'), pr('AM'), pr('EU')], 'EU', 9, 10).streak, 1);
});

test('incidents: the same for everyone on a day, in order, never overlapping, none in the first 30 s', () => {
  assert.deepEqual(makeIncidents(20261224), makeIncidents(20261224));
  for (const seed of [1, 20261214, 20261224, 777]) {
    const inc = makeIncidents(seed);
    assert.deepEqual(inc.map(i => i.kind).sort(), ['elf', 'elf', 'elf', 'outage', 'outage', 'outage', 'rush']);
    assert.deepEqual(inc.filter(i => i.kind === 'elf').map(i => i.spot), ['present', 'present', 'present'], 'the elf rides presents');
    assert.ok(inc[0].t >= 30);
    for (let i = 1; i < inc.length; i++) assert.ok(inc[i].t >= inc[i - 1].t + inc[i - 1].len, `seed ${seed}: incident ${i} overlaps`);
    assert.ok(inc[inc.length - 1].t + inc[inc.length - 1].len < SHIFT_SECS);
    for (const o of inc.filter(i => i.kind === 'outage')) {
      assert.ok(o.t + o.len <= LAST_ARRIVAL, `seed ${seed}: a scanner reboot at ${o.t} s would find no presents left to scan`);
    }
  }
});

test('the rush brings more presents in its window, and some presents are express', () => {
  const seed = 20261224, w = makeWave(seed), rush = makeIncidents(seed).find(i => i.kind === 'rush');
  assert.ok(rush);
  const inRush = w.filter(p => p.t >= rush.t && p.t < rush.t + rush.len).length / rush.len;
  const before = w.filter(p => p.t >= rush.t - 20 && p.t < rush.t).length / 20;
  assert.ok(inRush > 1.5 * before, `rush ${inRush.toFixed(2)}/s vs ${before.toFixed(2)}/s before`);
  assert.ok(w.some(p => p.express));
  assert.ok(w.every(p => !p.express || p.kind === 'present'));
});
