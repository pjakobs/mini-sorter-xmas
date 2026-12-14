// Unit tests for the game's rules. wave.js has no Three.js or DOM, so these run straight in Node.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeWave, makeIncidents, clockText, routeAt, sleighFor, noReadChance, sleighPoints, streakMultiplier, newSeed, prng, RECIPE, ARRIVALS, RUSH, LATE_RUSH, START_LOAD, speedMultiplier, speedBonusFor, totalPoints, earnedPoints, SHIFT_SECS, LAST_ARRIVAL, LEAD_SECS, EU_LEAD_SECS, REGIONS } from '../js/wave.js';

test('the clock runs from 18:00 to midnight in a three-minute shift', () => {
  assert.equal(clockText(0), '18:00');
  assert.equal(clockText(30), '19:00');
  assert.equal(clockText(120), '22:00');
  assert.equal(clockText(SHIFT_SECS), '24:00');
  assert.equal(clockText(SHIFT_SECS + 5), '24:00');
});

const SEEDS = [1, 2, 3, 99, 24, 123456789, newSeed(), newSeed()];

test('the same seed gives the same shift, another seed the presents in a different order', () => {
  assert.deepEqual(makeWave(24), makeWave(24));
  assert.notDeepEqual(makeWave(1).map(p => p.region + p.kind), makeWave(2).map(p => p.region + p.kind));
  const a = prng(1), b = prng(1);
  for (let i = 0; i < 5; i++) assert.equal(a(), b());
});

test('every shift has exactly the same ingredients, so the best possible score is the same', () => {
  /** @param {import('../js/wave.js').Spec[]} w @param {(p: import('../js/wave.js').Spec) => boolean} f */
  const count = (w, f) => w.filter(f).length;
  for (const seed of SEEDS) {
    const w = makeWave(seed);
    assert.deepEqual(w.map(p => p.t), [...ARRIVALS], `seed ${seed}: same arrival times`);
    const presents = (/** @type {string} */ r) => count(w, p => p.kind === 'present' && p.region === r);
    assert.deepEqual([presents('EU'), presents('AM'), presents('AS')], [RECIPE.EU, RECIPE.AM, RECIPE.AS], `seed ${seed}: presents per region`);
    assert.equal(count(w, p => p.express), RECIPE.express);
    assert.equal(count(w, p => p.kind === 'coal'), RECIPE.coal);
    assert.equal(count(w, p => p.kind === 'pony'), RECIPE.ponies);
    for (const speed of [0.6, 1.8, 2.4, 3.3, 4.5]) {
      assert.equal(count(w, p => p.kind === 'present' && p.quality < noReadChance(speed)), count(makeWave(1), p => p.kind === 'present' && p.quality < noReadChance(speed)),
        `seed ${seed}: as many no-reads at ${speed} m/s`);
    }
  }
});

test('the presents build up, arrive in order and in time for their sleighs', () => {
  assert.ok(ARRIVALS.length >= 60 && ARRIVALS.length <= 95, `${ARRIVALS.length} arrivals`);
  for (let i = 1; i < ARRIVALS.length; i++) assert.ok(ARRIVALS[i] >= ARRIVALS[i - 1]); // the running start arrives together
  assert.ok(ARRIVALS[ARRIVALS.length - 1] < LAST_ARRIVAL);
  assert.ok(ARRIVALS.filter(t => t >= 100 && t < 160).length > ARRIVALS.filter(t => t < 60).length, 'busier late than early');
  for (const seed of SEEDS) {
    for (const p of makeWave(seed)) {
      const leg = sleighFor(p.region);
      const lead = p.region === 'EU' ? EU_LEAD_SECS : LEAD_SECS;
      assert.ok(p.t >= leg.from && p.t < leg.until - lead + 1e-9, `${p.region} present at ${p.t} can make its sleigh`);
      assert.ok(REGIONS[p.region].cities.some(([c]) => c === p.city));
      assert.ok(!p.express || (p.kind === 'present' && p.t > 20), 'express only for presents, not in the first 20 s');
    }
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

test('incidents: the same kinds in the same windows every shift, in order, never overlapping', () => {
  for (const seed of SEEDS) {
    const inc = makeIncidents(seed);
    assert.deepEqual(inc.map(i => i.kind), ['elf', 'jam', 'outage', 'rush', 'elf', 'outage', 'outage', 'rush', 'jam', 'elf']);
    assert.deepEqual(inc.filter(i => i.kind === 'elf').map(i => i.spot), ['present', 'present', 'present'], 'the elf rides presents');
    assert.deepEqual(inc.find(i => i.kind === 'rush'), { ...RUSH }, 'the rush is always at the same moment');
    assert.ok(inc[0].kind === 'elf' && inc[0].t >= 15 && inc[0].t <= 21, 'the first elf comes early');
    // Nothing overlaps, except that a rush is a stretch of time things happen in, and an elf may come
    // while a jam nobody freed is still waiting for the elves
    const events = inc.filter(i => i.kind !== 'rush');
    for (let i = 1; i < events.length; i++) {
      const a = events[i - 1], b = events[i];
      if (a.kind === 'jam' && b.kind === 'elf') continue;
      assert.ok(b.t >= a.t + a.len, `seed ${seed}: ${a.kind} at ${a.t} and ${b.kind} at ${b.t} overlap`);
    }
    const late = inc.find(i => i.kind === 'rush' && i.late);
    assert.deepEqual(late, { ...LATE_RUSH }, 'the late rush is always at the same moment');
    const jam2 = inc.filter(i => i.kind === 'jam')[1];
    assert.ok(jam2.t >= LATE_RUSH.t && jam2.t < LATE_RUSH.t + LATE_RUSH.len, 'the second jam comes in the late rush');
    assert.ok(inc[inc.length - 1].t + inc[inc.length - 1].len < SHIFT_SECS);
    for (const o of inc.filter(i => i.kind === 'outage')) {
      assert.ok(o.t + o.len <= LAST_ARRIVAL, `seed ${seed}: a scanner reboot at ${o.t} s would find no presents left to scan`);
    }
  }
});

test('two double reads a shift: an Americas present with a second label for sleigh A\'s region', () => {
  for (const seed of SEEDS) {
    const d = makeWave(seed).filter(p => p.alt);
    assert.equal(d.length, RECIPE.doubles);
    assert.deepEqual(d.map(p => [p.region, p.alt && p.alt.region]), [['AM', 'EU'], ['AM', 'AS']]);
    for (const p of d) {
      assert.ok(p.kind === 'present' && !p.express, 'a plain present');
      assert.ok(p.quality >= noReadChance(10), 'its label reads fine at any speed, so the no-read count stays fixed');
      assert.ok(p.alt && REGIONS[p.alt.region].cities.some(([c]) => c === p.alt?.city));
      const leg = sleighFor(/** @type {import('../js/wave.js').Region} */ (p.alt && p.alt.region));
      assert.ok(p.t >= leg.from && p.t < leg.until - (p.alt?.region === 'EU' ? EU_LEAD_SECS : LEAD_SECS), 'it can make either sleigh');
    }
  }
  // Either sleigh is right
  const dbl = { region: /** @type {const} */ ('AM'), alt: /** @type {const} */ ('EU'), expressOk: false };
  assert.equal(sleighPoints([dbl], 'AM', 9, 0).right, 1);
  assert.equal(sleighPoints([dbl], 'EU', 9, 0).right, 1);
  assert.equal(sleighPoints([dbl], 'AS', 9, 0).wrong, 1);
});

test('a running start: the first presents are in the sack at 18:00', () => {
  assert.equal(ARRIVALS.filter(t => t === 0).length, START_LOAD);
  assert.ok(ARRIVALS.filter(t => t < 10).length >= START_LOAD + 2, 'and more follow straight away');
});

test('the speed bonus: ×1 up to the default speed, ×1.5 at the top, from the shift average', () => {
  assert.equal(speedMultiplier(1.2), 1);
  assert.equal(speedMultiplier(2.4), 1);
  assert.equal(speedMultiplier(4.5), 1.5);
  assert.ok(Math.abs(speedMultiplier(3.45) - 1.25) < 1e-9);
  const s = { delivered: 60, express: 8, streakBonus: 600, fullSleighs: 6, elves: 3, wrong: 2, laps: 10, missed: 3 };
  assert.equal(earnedPoints(s), 600 + 160 + 600 + 120 + 45);
  assert.equal(speedBonusFor(s, 4.5), Math.round(earnedPoints(s) * 0.5));
  assert.equal(totalPoints({ ...s, speedBonus: 100 }), earnedPoints(s) + 100 - 40 - 10 - 30, 'mistakes are not multiplied');
});

test('the last hour is the busiest: the late rush brings presents faster than the first one', () => {
  const per = (/** @type {{ t: number, len: number }} */ r) => ARRIVALS.filter(t => t >= r.t && t < r.t + r.len).length / r.len;
  assert.ok(per(LATE_RUSH) > per(RUSH), `late ${per(LATE_RUSH).toFixed(2)}/s vs ${per(RUSH).toFixed(2)}/s`);
});

test('the rush brings more presents in its window', () => {
  const inRush = ARRIVALS.filter(t => t >= RUSH.t && t < RUSH.t + RUSH.len).length / RUSH.len;
  const before = ARRIVALS.filter(t => t >= RUSH.t - 20 && t < RUSH.t).length / 20;
  assert.ok(inRush > 1.5 * before, `rush ${inRush.toFixed(2)}/s vs ${before.toFixed(2)}/s before`);
});
