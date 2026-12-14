// The five achievements: what earns them, and that doing nothing earns none
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ACHIEVEMENTS, earned } from '../js/achievements.js';
import { RECIPE } from '../js/wave.js';

const good = { delivered: 69, express: RECIPE.express, streakBonus: 820, wrong: 0, laps: 4, missed: 0, fullSleighs: 7, elves: 3, elvesSeen: 3,
  coal: 4, ponies: 2, noReads: 28, coded: 28, bestStreak: 40, speedBonus: 0 };
const clean = { codedWrong: 0, noReadLaps: 0 };

test('five achievements, each with an icon, a name and how to earn it', () => {
  assert.equal(ACHIEVEMENTS.length, 5);
  assert.equal(new Set(ACHIEVEMENTS.map(a => a.id)).size, 5);
  for (const a of ACHIEVEMENTS) assert.ok(a.icon && a.name && a.how);
});

test('a perfect shift earns all five', () => {
  assert.deepEqual(earned(good, clean), ['eyes', 'right', 'forgotten', 'express', 'elf']);
});

test('each one is lost by its own mistake', () => {
  assert.ok(!earned(good, { codedWrong: 1, noReadLaps: 0 }).includes('eyes'), 'a wrong guess at the desk');
  assert.ok(!earned(good, { codedWrong: 0, noReadLaps: 1 }).includes('eyes'), 'a no-read that went round first');
  assert.ok(!earned({ ...good, coded: 27 }, clean).includes('eyes'), 'a no-read never coded');
  assert.ok(!earned({ ...good, wrong: 1 }, clean).includes('right'));
  assert.ok(!earned({ ...good, missed: 1 }, clean).includes('forgotten'));
  assert.ok(!earned({ ...good, express: RECIPE.express - 1 }, clean).includes('express'));
  assert.ok(!earned({ ...good, elves: 2 }, clean).includes('elf'));
});

test('doing nothing earns nothing, even though it makes no mistakes', () => {
  const idle = { delivered: 24, express: 0, streakBonus: 200, wrong: 0, laps: 153, missed: 46, fullSleighs: 2, elves: 0, elvesSeen: 3,
    coal: 4, ponies: 2, noReads: 28, coded: 0, bestStreak: 15, speedBonus: 0 };
  assert.deepEqual(earned(idle, clean), []);
  // Few presents but none wrong or missed is still not enough
  assert.deepEqual(earned({ ...idle, missed: 0, delivered: 39 }, clean), []);
});
