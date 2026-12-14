// Runs the real game page (index.html's markup and js/main.js), plays it with the keyboard and
// buttons the way a person would and records what the console showed. The simulation and the game
// are stepped directly, as in game-harness.js, because headless Chrome barely runs the animation loop.

// What the page reports; ui.test.js reads it with these types
/**
 * @typedef {{ clock: string, score: string, pillA: string, pillB: string, routeA: string, slotsB: number,
 *   desk: string, deskHidden: boolean, delivered: string, sack: string }} Console
 * @typedef {{ paused: boolean, cardHidden: boolean, eyebrow: string, button: string, hintHidden: boolean, dimmed: boolean }} PauseView
 * @typedef {object} UiResult
 * @property {{ startHidden: boolean, endHidden: boolean } & Console} start
 * @property {{ startHidden: boolean } & Console} playing
 * @property {{ out: string, cap: string }} speed
 * @property {{ toasts: string[] }} emptyDispatch
 * @property {Console} loadedB
 * @property {Console & { toasts: string[] }} dispatchedB
 * @property {{ toasts: string[] }} dispatchedLater
 * @property {Console & { city: string, codeA: string, codeB: string }} noRead
 * @property {Console} coded
 * @property {{ tBefore: number, counted: boolean, prevented: number, jam: boolean, loop: number }} early
 * @property {PauseView & { slotsBefore: number, slotsAfter: number }} pause
 * @property {PauseView} resumed
 * @property {PauseView} tabHidden
 * @property {PauseView} resumedEsc
 * @property {Console} after22
 * @property {{ opened: boolean, fragile: boolean, broke: boolean, missedBy: number, broken: number, streak: number, endedAt: string, state: string }} smash
 * @property {{ warned: boolean, aimNow: boolean, aimLater: boolean, onCane: boolean, offCane: boolean, loopWhileJammed: number, banner: boolean, hitsCounted: boolean[], loopAfter: number, fixed: number, bannerAfter: boolean }} jam
 * @property {{ endHidden: boolean, points: string, share: string, rows: number, best: string, badges: number, badgeNote: string } & Console} end
 * @property {string[]} errors
 */

const out = /** @type {HTMLElement} */ (document.getElementById('result'));
/** @param {{ ok: true, result: UiResult } | { ok: false, error: string }} obj */
const report = obj => { out.textContent = JSON.stringify(obj); };

try {
  try { localStorage.removeItem('nps-best'); localStorage.removeItem('nps-badges'); } catch { /* ignore */ }
  const html = await (await fetch('../index.html')).text();
  const page = new DOMParser().parseFromString(html, 'text/html');
  page.querySelectorAll('script').forEach(s => s.remove());
  document.body.insertAdjacentHTML('afterbegin', page.body.innerHTML);

  /** @type {string[]} */
  const errors = [];
  window.addEventListener('error', e => errors.push(String(e.message)));
  await import('../js/main.js');
  const { step } = await import('../js/simulation.js');
  const { refreshUI, tickGame, isPaused } = await import('../js/ui.js');
  const { gameState, codingQueue, sleighOf, hitJam, breakPresent } = await import('../js/game.js');
  const surprise = await import('../js/surprise.js');
  const { allParcels } = await import('../js/parcels.js');
  const { settings } = await import('../js/state.js');
  const { jamTarget, jamCatches } = await import('../js/jam.js');

  /** @param {string} id */
  const $ = id => {
    const el = document.getElementById(id);
    if (!el) throw new Error('No #' + id);
    return el;
  };
  /** @param {string} id */
  const text = id => $(id).textContent ?? '';
  /** @param {number} secs */
  const run = secs => { for (let i = 0; i < secs * 60; i++) { step(1 / 60); tickGame(1 / 60); } };
  /** Runs until cond holds or the shift ends @param {() => boolean} cond */
  const runUntil = cond => { for (let i = 0; i < 60 * 240 && !cond() && gameState().phase !== 'over'; i++) run(1 / 60); };
  /** @param {string} key */
  const press = key => window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
  /** @param {'A' | 'B'} key @param {string} role */
  const sleigh = (key, role) => {
    const el = $('sleigh' + key).querySelector(`[data-role="${role}"]`);
    if (!(el instanceof HTMLElement)) throw new Error(`No ${role} in sleigh ${key}`);
    return el;
  };
  const toasts = () => [...$('toasts').children].map(t => t.textContent ?? '');
  // The app refreshes the console every 0.15 s; here it is refreshed before each reading
  /** @returns {Console} */
  const panel = () => (refreshUI(), {
    clock: text('clock'), score: text('score'), pillA: sleigh('A', 'pill').textContent ?? '', pillB: sleigh('B', 'pill').textContent ?? '',
    routeA: (sleigh('A', 'name').textContent ?? '') + ' · ' + (sleigh('A', 'route').textContent ?? ''), slotsB: sleigh('B', 'slots').querySelectorAll('i.on').length,
    desk: text('deskCount'), deskHidden: $('deskCard').hidden === true, delivered: text('stDelivered'), sack: text('stSack'),
  });
  /** @type {Partial<UiResult>} */
  const r = {};

  r.start = { startHidden: $('startCard').hidden === true, endHidden: $('endCard').hidden === true, ...panel() };
  $('startBtn').click();
  run(2);
  r.playing = { startHidden: $('startCard').hidden === true, ...panel() };

  // The speed slider shows the tray rate and the no-read risk
  const speed = /** @type {HTMLInputElement} */ ($('speed'));
  speed.value = '2.5';
  speed.dispatchEvent(new Event('input'));
  r.speed = { out: text('speedOut'), cap: text('capOut') };

  // Dispatching an empty sleigh only shows a message
  press('d');
  r.emptyDispatch = { toasts: toasts() };

  // The Americas sleigh (B, on the left) gets its first present; A sends it off
  runUntil(() => gameState().sleighs[1].onBoard >= 1);
  r.loadedB = panel();
  press('a');
  r.dispatchedB = { ...panel(), toasts: toasts() };
  run(4.5);
  r.dispatchedLater = { toasts: toasts() };

  // At top speed a no-read soon turns up on the coding desk; the right key sends it on
  runUntil(() => codingQueue().length > 0);
  const p = codingQueue()[0];
  r.noRead = { ...panel(), city: text('deskCity'), codeA: text('codeA'), codeB: text('codeB') };
  if (p && p.spec) press(sleighOf(p.spec.region) === 'A' ? 'ArrowRight' : 'ArrowLeft');
  r.coded = panel();

  // The first tray jam: one snowball while it only rattles and it never stops the loop
  const tBefore = gameState().t;
  runUntil(() => gameState().jam?.phase === 'warn');
  const early = hitJam();
  run(0.5);
  r.early = { tBefore, counted: early, prevented: gameState().jamsPrevented, jam: gameState().jam !== null, loop: settings.loop };

  // Space pauses (the leaderboard card, with the sorter blurred); while paused, the game keys do nothing
  /** @returns {PauseView} */
  const pauseView = () => ({ paused: isPaused(), cardHidden: $('boardCard').hidden === true, eyebrow: text('boardEyebrow'),
    button: text('boardClose'), hintHidden: $('boardHint').hidden === true, dimmed: $('boardCard').classList.contains('paused') });
  runUntil(() => gameState().sleighs[1].onBoard >= 1);
  const slotsBefore = panel().slotsB;
  press(' ');
  press('a');
  r.pause = { ...pauseView(), slotsBefore, slotsAfter: panel().slotsB };
  press(' ');
  r.resumed = pauseView();
  // Switching tabs pauses too; Esc continues
  Object.defineProperty(document, 'hidden', { value: true, configurable: true });
  document.dispatchEvent(new Event('visibilitychange'));
  r.tabHidden = pauseView();
  // @ts-ignore: back to the real getter
  delete document.hidden;
  press('Escape');
  r.resumedEsc = pauseView();

  // Past 22:00 sleigh A serves Asia & Oceania
  runUntil(() => gameState().t > 125);
  r.after22 = panel();

  // The second tray jam: it rattles, then stops the loop; three snowballs free it
  runUntil(() => gameState().jam?.phase === 'warn');
  const warned = gameState().jam?.phase === 'warn';
  // While it rattles the tray moves: aimed at where the cane is now, a snowball misses by the time it lands
  const tray1 = jamTarget();
  if (!tray1) throw new Error('No rattling tray');
  const movingAt = tray1.position.clone().setY(1.0);
  const aimNow = jamCatches(movingAt);
  run(0.5);
  const aimLater = jamCatches(movingAt);
  runUntil(() => gameState().jam?.phase === 'jammed');
  run(1.2);
  // Stopped, the cane is a fixed target: on it counts, 2 m off doesn't
  const tray2 = jamTarget();
  if (!tray2) throw new Error('No jammed tray');
  const stillAt = tray2.position.clone().setY(1.0);
  const onCane = jamCatches(stillAt), offCane = jamCatches(stillAt.clone().setX(stillAt.x + 2));
  const loopWhileJammed = settings.loop, banner = $('banner').hidden !== true;
  const hitsCounted = [hitJam(), hitJam(), hitJam()];
  run(1.5);
  // A snowball on a present: the surprise; once it has closed again, a second one breaks it and
  // it goes to the dump chute, counted as missed
  runUntil(() => allParcels().some(p => p.kind === 'present' && p.spec && p.state === 'carrier' && !p.noRead && !p.missed && surprise.canOpen(p)));
  const gift = /** @type {import('../js/parcels.js').Parcel} */ (allParcels().find(p => p.kind === 'present' && p.spec && p.state === 'carrier' && !p.noRead && !p.missed && surprise.canOpen(p)));
  surprise.openPresent(gift, false);
  const opened = !surprise.canOpen(gift);
  for (let i = 0; i < 120; i++) surprise.updateSurprises(1 / 60); // the lid closes (the animation runs outside the game loop)
  const fragile = surprise.isOpened(gift);
  const missedBefore = gameState().score.missed;
  const broke = breakPresent(gift);
  if (broke) surprise.breakPresent(gift);
  const afterBreak = gameState();
  runUntil(() => gift.state !== 'carrier' && gift.state !== 'inducting' && gift.state !== 'belt');
  r.smash = { opened, fragile, broke, missedBy: afterBreak.score.missed - missedBefore, broken: afterBreak.broken, streak: afterBreak.streak, endedAt: gift.dest, state: gift.state };
  r.jam = { warned, aimNow, aimLater, onCane, offCane, loopWhileJammed, banner, hitsCounted, loopAfter: settings.loop, fixed: gameState().jamsFixed.length, bannerAfter: $('banner').hidden !== true };

  // Midnight: the end card shows the score and a line to share
  runUntil(() => false);
  run(3);
  r.end = { endHidden: $('endCard').hidden === true, points: text('endPoints'), share: text('shareText'), rows: $('endRows').children.length, best: text('endBest'), badges: $('endBadges').children.length, badgeNote: text('endBadgeNote'), ...panel() };

  r.errors = errors;
  report({ ok: true, result: /** @type {UiResult} every field is set above */ (r) });
} catch (e) {
  report({ ok: false, error: String(e instanceof Error && e.stack || e) });
}
