// Achievements: five badges for a shift, one for each thing the game is about. They don't change
// the score; the end card shows them and this browser remembers which ones you have earned.
import { RECIPE } from './wave.js';

/** @typedef {import('./game.js').Score} Score */
/**
 * What the score doesn't count but Sharp eyes needs
 * @typedef {{ codedWrong: number, noReadLaps: number }} CodingRecord
 */
/** @typedef {{ id: string, icon: string, name: string, how: string, test: (s: Score, c: CodingRecord) => boolean }} Achievement */

/** Fewer presents than this and the clean badges would be too easy (doing nothing makes no mistakes) */
const MIN_DELIVERED = 40;

/** @type {readonly Achievement[]} */
export const ACHIEVEMENTS = Object.freeze([
  { id: 'eyes', icon: '🏷️', name: 'Sharp eyes', how: 'Code every no-read right, with none going round first',
    test: (s, c) => s.noReads >= 10 && s.coded === s.noReads && c.codedWrong === 0 && c.noReadLaps === 0 },
  { id: 'right', icon: '🎯', name: 'Right first time', how: 'No present on the wrong sleigh (at least 40 delivered)',
    test: s => s.wrong === 0 && s.delivered >= MIN_DELIVERED },
  { id: 'forgotten', icon: '🎁', name: 'Nobody forgotten', how: 'No present misses Christmas',
    test: s => s.missed === 0 && s.delivered >= MIN_DELIVERED },
  { id: 'express', icon: '⚡', name: 'Express service', how: 'All ' + RECIPE.express + ' express presents on time',
    test: s => s.express >= RECIPE.express },
  { id: 'elf', icon: '🧝', name: 'Elf hunter', how: 'Catch all 3 elves',
    test: s => s.elves >= 3 },
]);

/**
 * The ids of the achievements a shift earned, in the order of ACHIEVEMENTS
 * @param {Score} s
 * @param {CodingRecord} c
 */
export function earned(s, c) {
  return ACHIEVEMENTS.filter(a => a.test(s, c)).map(a => a.id);
}
