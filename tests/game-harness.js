// Plays a whole Christmas Eve shift in the browser with a scripted player and reports the result.
// The simulation and the game are stepped directly at 60 steps per simulated second, so the
// three-minute shift takes a few seconds.

// What the page reports; game.test.js reads it with these types
/**
 * @typedef {import('../js/game.js').GameState} GameState
 * @typedef {object} ShiftResult
 * @property {GameState} end the game at the end
 * @property {GameState} before22 just before sleigh A's last call for Europe
 * @property {GameState} after22 a few seconds after it
 * @property {string[]} events every toast and banner title, in order
 * @property {number} dispatches sleighs the player sent
 * @property {number} wave presents in the day's wave
 * @property {number} left presents still in the system at the end, apart from the dump chute's
 * @typedef {{ good: ShiftResult, idle: ShiftResult, wrong: ShiftResult, fast: ShiftResult }} GameResults
 */

const out = /** @type {HTMLElement} */ (document.getElementById('result'));
/** @param {{ ok: true, result: ShiftResult } | { ok: false, error: string }} obj */
const report = obj => { out.textContent = JSON.stringify(obj); };

try {
  const { settings } = await import('../js/state.js');
  const { step } = await import('../js/simulation.js');
  const { startShift, updateGame, gameState, dispatch, code, codingQueue, onGame, sleighOf, catchElf, hitJam } = await import('../js/game.js');
  const { elfShown } = await import('../js/elf.js');
  const THREE = await import('three');
  const { allParcels } = await import('../js/parcels.js');
  const { makeWave } = await import('../js/wave.js');

  // The tests use one fixed shift; the balance tool (scripts/balance.js) passes others
  const SEED = Number(new URLSearchParams(location.search).get('seed')) || 20261224;
  /** @type {string[]} */
  const events = [];
  onGame(e => { if (e.msg) events.push(e.msg); if (e.banner) events.push(e.banner.title); });
  let dispatches = 0;

  /**
   * Plays the shift: every quarter second the player looks at the console and acts
   * @param {(st: GameState) => void} act
   * @returns {ShiftResult}
   */
  function play(act) {
    startShift(SEED);
    /** @type {GameState | null} */
    let before22 = null, after22 = null;
    for (let i = 0; i < 60 * 260 && gameState().phase !== 'over'; i++) {
      step(1 / 60);
      updateGame(1 / 60);
      const st = gameState();
      if (!before22 && st.t >= 119.5) before22 = st;
      if (!after22 && st.t >= 125) after22 = st;
      if (i % 15 === 0 && st.phase === 'playing') act(st);
    }
    if (!before22 || !after22) throw new Error('Shift did not reach 22:00');
    const left = allParcels().filter(p => p.dest !== 'X' && p.state !== 'removing' && p.state !== 'collected').length;
    return { end: gameState(), before22, after22, events, dispatches, wave: makeWave(SEED).length, left };
  }

  /** @param {'right' | 'wrong'} how */
  const coder = how => () => {
    for (const p of codingQueue()) {
      if (!p.spec) continue;
      const right = sleighOf(p.spec.region);
      code(p, how === 'right' ? right : right === 'A' ? 'B' : 'A');
    }
  };
  /** Clicks the elf whenever it is out */
  const elfCatcher = () => { if (elfShown()) catchElf(new THREE.Vector3()); };
  // Frees a jam the way a player would: a couple of seconds to see it and throw three snowballs
  let jamSeen = -1;
  /** @param {GameState} st */
  const jamFixer = st => {
    if (st.jam?.phase !== 'jammed') { jamSeen = -1; return; }
    if (jamSeen < 0) jamSeen = st.t;
    if (st.t - jamSeen > 2) hitJam();
  };
  /** Dispatches a sleigh when it is full, or when the clock says it is now or never @param {GameState} st */
  const dispatcher = st => {
    for (const sl of st.sleighs) {
      const late = sl.key === 'A' && st.t > 112 && st.t < 120;
      if (sl.mode === 'loading' && !sl.closing && (sl.onBoard >= sl.cap || (late && sl.onBoard > 0))) {
        if (dispatch(sl.key)) dispatches++;
      }
    }
  };

  /** @type {{ [K in keyof GameResults]: () => GameResults[K] }} */
  const scenarios = {
    // A careful player: codes every no-read to the right sleigh, dispatches full sleighs
    good() { return play(st => { coder('right')(); dispatcher(st); elfCatcher(); jamFixer(st); }); },
    // Nobody at the console
    idle() { return play(() => {}); },
    // Codes every no-read to the wrong sleigh
    wrong() { return play(st => { coder('wrong')(); dispatcher(st); }); },
    // The good player at top speed (4.5 m/s): more no-reads
    fast() { settings.speed = 4.5; return play(st => { coder('right')(); dispatcher(st); jamFixer(st); }); },
  };

  const name = new URLSearchParams(location.search).get('scenario');
  /** @param {string | null} n @returns {n is keyof GameResults} */
  function known(n) { return n !== null && n in scenarios; }
  if (!known(name)) throw new Error('Unknown scenario: ' + name);
  report({ ok: true, result: scenarios[name]() });
} catch (e) {
  report({ ok: false, error: String(e instanceof Error && e.stack || e) });
}
