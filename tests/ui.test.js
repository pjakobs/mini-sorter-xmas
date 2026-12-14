// Plays the real game page in headless Chrome (tests/ui.html, see browser.js) with its buttons and
// keys, and checks what the console showed at each point.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { skip, startServer, stopServer, runPage } from './browser.js';

before(startServer);
after(stopServer);

/** @type {import('./ui-harness.js').UiResult} filled by the first test, read by the rest */
let r;

test('the page opens on the start card with the clock at 18:00 and both sleighs loading', { skip }, async () => {
  r = await runPage('tests/ui.html?seed=20261224');
  assert.deepEqual(r.errors, []);
  assert.equal(r.start.startHidden, false);
  assert.equal(r.start.endHidden, true);
  assert.equal(r.start.clock, '18:00');
  assert.equal(r.start.pillA, 'Loading');
  assert.equal(r.start.routeA, 'Europe · leaves 22:00');
  assert.ok(r.start.deskHidden, 'nothing on the coding desk');
});

test('Start shift hides the card and the clock runs', { skip }, () => {
  assert.ok(r.playing.startHidden);
  assert.notEqual(r.playing.clock, '18:00');
});

test('the speed slider shows the tray rate and the no-read risk', { skip }, () => {
  assert.equal(r.speed.out, '2.5 m/s');
  assert.match(r.speed.cap, /^[\d,]+ trays\/h · 44 trays · no-read risk 25%$/);
});

test('D with the right-hand sleigh empty only shows a message', { skip }, () => {
  assert.match(r.emptyDispatch.toasts[0], /^The Europe sleigh has nothing on board/);
});

test('A dispatches the left-hand Americas sleigh: it scores, empties and is away for a while', { skip }, () => {
  assert.ok(r.loadedB.slotsB >= 1);
  assert.equal(r.dispatchedB.slotsB, 0);
  assert.match(r.dispatchedB.pillB, /^Away · \d s$/);
  // 10 a present, or 30 for an express one on time
  const gain = Number(r.dispatchedB.score) - Number(r.loadedB.score);
  assert.ok(gain >= 10 * r.loadedB.slotsB && gain <= 30 * r.loadedB.slotsB, 'gained ' + gain);
  assert.match(r.dispatchedB.toasts[0], /^The Americas sleigh is off!/);
  // A message stays long enough to read: longer than 4 s for this one (the old fixed time was 3.6 s)
  assert.ok(r.dispatchedLater.toasts.some(t => t.startsWith('The Americas sleigh is off!')), 'still on screen after 4.5 s');
});

test('a no-read shows its city on the coding desk, and coding it takes it off', { skip }, () => {
  assert.equal(r.noRead.deskHidden, false);
  assert.ok(r.noRead.city.length > 0);
  assert.match(r.noRead.codeA, /→.*Europe.*▶/);
  assert.match(r.noRead.codeB, /◀.*Americas.*←/);
  assert.equal(parseInt(r.coded.desk, 10), parseInt(r.noRead.desk, 10) - 1);
});

test('Space pauses the shift on the leaderboard card, and Space continues it', { skip }, () => {
  assert.equal(r.pause.paused, true);
  assert.equal(r.pause.cardHidden, false);
  assert.equal(r.pause.eyebrow, '⏸ Paused');
  assert.equal(r.pause.button, 'Continue');
  assert.equal(r.pause.hintHidden, false);
  assert.ok(r.pause.dimmed, 'the sorter is blurred');
  assert.ok(r.pause.slotsBefore >= 1);
  assert.equal(r.pause.slotsAfter, r.pause.slotsBefore, 'A does not dispatch while paused');
  assert.equal(r.resumed.paused, false);
  assert.equal(r.resumed.cardHidden, true);
});

test('switching to another tab pauses the shift, and Esc continues it', { skip }, () => {
  assert.equal(r.tabHidden.paused, true);
  assert.equal(r.tabHidden.cardHidden, false);
  assert.equal(r.resumedEsc.paused, false);
  assert.equal(r.resumedEsc.cardHidden, true);
});

test('after 22:00 the right-hand sleigh serves Asia & Oceania', { skip }, () => {
  assert.match(r.after22.routeA, /^Asia & Oceania · leaves 24:00$/);
});

test('a snowball while the tray only rattles stops the jam before it happens', { skip }, () => {
  assert.ok(r.early.tBefore < 30, 'the test reaches the first jam (it starts after ' + r.early.tBefore + ' s)');
  assert.ok(r.early.counted);
  assert.equal(r.early.prevented, 1);
  assert.ok(!r.early.jam, 'no jam');
  assert.equal(r.early.loop, 1, 'the loop never stopped');
});

test('a tray jam rattles first, stops the loop, and three snowballs get it going again', { skip }, () => {
  assert.ok(r.jam.warned, 'a warning before the jam');
  assert.ok(r.jam.aimNow && !r.jam.aimLater, 'the rattling tray moves on: aim ahead of it');
  assert.ok(r.jam.onCane && !r.jam.offCane, 'once stopped, only the cane counts');
  assert.equal(r.jam.loopWhileJammed, 0, 'the loop stands still');
  assert.ok(r.jam.banner, 'the banner stays up while it is jammed');
  assert.deepEqual(r.jam.hitsCounted, [true, true, true]);
  assert.equal(r.jam.loopAfter, 1, 'running at full speed again');
  assert.equal(r.jam.fixed, 1);
  assert.ok(!r.jam.bannerAfter, 'the banner is gone');
});

test('a snowball opens a present; a second one, once it has closed, breaks it and sends it to the dump chute', { skip }, () => {
  assert.ok(r.smash.opened && r.smash.fragile, 'opened, then closed again and fragile');
  assert.ok(r.smash.broke);
  assert.equal(r.smash.missedBy, 1, 'counted as missed');
  assert.equal(r.smash.broken, 1);
  assert.equal(r.smash.streak, 0, 'the streak is broken');
  assert.equal(r.smash.endedAt, 'X');
  assert.ok(['chute', 'bin', 'removing', 'collected'].includes(r.smash.state), 'it left the loop at the dump chute: ' + r.smash.state);
});

test('at midnight the end card shows the score breakdown and a line to share', { skip }, () => {
  assert.equal(r.end.endHidden, false);
  assert.equal(r.end.clock, '24:00');
  assert.equal(r.end.points, r.end.score);
  assert.equal(r.end.rows, 10, 'nine score lines and a note');
  assert.match(r.end.share, new RegExp('^🎄 North Pole Sort Centre · ' + r.end.points + ' pts\n'));
  assert.equal(r.end.best, 'Your first shift.');
  assert.equal(r.end.badges, 5, 'all five achievements, earned or grey');
  assert.ok(r.end.badgeNote === '' || r.end.badgeNote.startsWith('All 5 in one shift'), 'a line only for a perfect night');
  assert.equal(r.end.pillA, 'Gone');
});
