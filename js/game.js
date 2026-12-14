// The Christmas Eve shift: runs the day's wave of presents through the sorter and keeps the score.
// The rules (clock, routes, points, the wave itself) are in wave.js; this module applies them to
// the running sorter through the other modules' public functions. The UI reads gameState() and
// listens with onGame(); the animation loop (or a test) calls updateGame(dt) after each step.
import * as THREE from 'three';
import { CAP } from './layout.js';
import { settings } from './state.js';
import { allParcels } from './parcels.js';
import { jamTray, onRefused, chuteInfo, setChuteOpen, sortStats, takeBin, binParcels, launchSleigh, setChuteSign, sleighGroup, sleighSpot } from './sorter.js';
import { onInfeed } from './infeed.js';
import { earned } from './achievements.js';
import { warnJam, jamNow, knockJam, freeJam } from './jam.js';
import { setFlicker } from './scene.js';
import { requestPick, robotStatus, robotTurret } from './robot.js';
import { showElf, hideElf, elfShown, ELF_ON_SLEIGH } from './elf.js';
import { JAM_WARN, JAM_MAX, JAM_HITS, SHIFT_SECS, AWAY_SECS, EXPRESS_SECS, ELF_SECS, OUTAGE_SECS, SCORE, REGIONS, ROUTES, makeWave, makeIncidents, routeAt, sleighFor, noReadChance, sleighPoints, streakMultiplier, clockText, totalPoints, speedBonusFor, speedMultiplier } from './wave.js';

/** @typedef {import('./parcels.js').Parcel} Parcel */
/** @typedef {import('./wave.js').Spec} Spec */
/** @typedef {import('./wave.js').Sleigh} Sleigh */
/** @typedef {import('./wave.js').Region} Region */
/** @typedef {'ready' | 'playing' | 'ending' | 'over'} Phase */
/** loading: at the chute taking presents · away: flying, back at `back` · gone: the last one has left
 * @typedef {{ mode: 'loading' | 'away' | 'gone', back: number, region: Region, closing: { region: Region, until: number } | null }} SleighState */
/** @typedef {import('./wave.js').Incident} Incident */
/**
 * Something the player should see or hear: a toast (msg), a big banner for an incident, points
 * floating up from a spot in the 3D view (a sleigh or the elf), and an optional sound
 * @typedef {{ msg?: string, tone: 'good' | 'bad' | 'info', sound?: Parameters<typeof import('./sfx.js').play>[0],
 *   banner?: { title: string, sub: string, log: string, stay?: boolean }, bannerOff?: boolean,
 *   float?: { at: THREE.Vector3, text: string, follow?: THREE.Object3D, label?: boolean, secs?: number }, streakBroken?: number }} GameEvent
 * float.label: a short explanation that rides along with follow (a present, the elf), not points
 */

/** @type {Sleigh[]} */
const SLEIGHS = ['A', 'B'];
const ROBOT_PACE = 3.2;  // the arm works faster on Christmas Eve
const FINAL_WAIT = 2;    // seconds a last sleigh waits for presents still sliding down its chute

const g = {
  /** @type {Phase} */
  phase: 'ready',
  t: 0,
  seed: 0,
  /** @type {Spec[]} */
  wave: [],
  next: 0,
  /** @type {Spec[]} presents arrived in Santa's sack, not yet handed to the robot */
  sack: [],
  score: { delivered: 0, express: 0, streakBonus: 0, wrong: 0, laps: 0, missed: 0, fullSleighs: 0, elves: 0, elvesSeen: 0,
    coal: 0, ponies: 0, noReads: 0, coded: 0, bestStreak: 0, speedBonus: 0 },
  /** Belt speed × time so far, for the shift's average speed (the speed bonus) */
  speedSum: 0,
  /** For the Sharp eyes achievement (not part of the score) @type {import('./achievements.js').CodingRecord} */
  coding: { codedWrong: 0, noReadLaps: 0 },
  /** The tray jam going on now @type {{ phase: 'warn' | 'jammed', until: number, start: number, hits: number, c: import('./sorter.js').Carrier } | null} */
  jam: null,
  /** Seconds each jam took to free with snowballs, and how many the elves freed instead @type {number[]} */
  jamsFixed: [],
  jamsAuto: 0,
  /** Jams knocked out during the warning, before they stopped the loop */
  jamsPrevented: 0,
  /** Presents broken by a second snowball (counted as missed too) */
  broken: 0,
  streak: 0,
  /** @type {Incident[]} */
  incidents: [],
  nextIncident: 0,
  outageUntil: -1,
  elfUntil: -1,
  /** @type {Incident | null} an elf waiting for a present to ride */
  elfPending: null,
  elfAt: new THREE.Vector3(),
  lastRecirc: 0,
  /** @type {Record<Sleigh, SleighState>} */
  sleighs: {
    A: { mode: 'loading', back: 0, region: 'EU', closing: null },
    B: { mode: 'loading', back: 0, region: 'AM', closing: null },
  },
  /** @type {Set<string>} first-time tips already shown */
  tips: new Set(),
  /** @type {Record<Sleigh, boolean>} sleighs that were full at the last step (for the blip) */
  full: { A: false, B: false },
};
/** @typedef {typeof g.score} Score what a shift counted; the end card and the server use it */

/** @type {((e: GameEvent) => void)[]} */
const listeners = [];
/** Calls fn for every game event (toasts and sounds) @param {(e: GameEvent) => void} fn */
export function onGame(fn) { listeners.push(fn); }
/** @param {GameEvent} e */
const emit = e => listeners.forEach(fn => fn(e));
/** Shows a tip the first time it applies, and the short form after that @param {string} key @param {GameEvent} first @param {GameEvent} [later] */
function tip(key, first, later) {
  if (!g.tips.has(key)) { g.tips.add(key); emit(first); } else if (later) emit(later);
}

/** The score: the sum of the points for everything counted so far */
export function points() {
  return totalPoints(g.score);
}
/** The average belt speed over the shift so far (m/s) */
export const avgSpeed = () => (g.t > 0 ? g.speedSum / g.t : settings.speed);

/** @param {Region} r */
const regionName = r => REGIONS[r].name;
/** How the player knows a sleigh: by where it goes now ("the Europe sleigh") @param {Sleigh} key */
const sleighName = key => 'the ' + regionName(g.sleighs[key].region) + ' sleigh';
/** @param {string} s */
const cap = s => s[0].toUpperCase() + s.slice(1);
/** The sleighs' colours, as on the loop: green on the right, red on the left */
const COLOUR = { A: 'green', B: 'red' };
/** @param {Sleigh} key */
function signFor(key) {
  const leg = routeAt(key, g.t);
  setChuteSign(key, regionName(leg.region), 'leaves ' + clockText(leg.until));
}

// ---------- Infeed readings ----------
// The scanner decides each present's fate: coal goes to the dump chute, an unreadable label waits for
// the coding desk, a present whose sleigh has gone is missed.
onInfeed('scanned', p => {
  const sp = p.spec;
  if (!sp || g.phase === 'ready') return;
  if (p.missed) { p.dest = 'X'; return; }
  if (sp.kind === 'coal') {
    p.dest = 'X'; p.coded = 'scanner'; g.score.coal++;
    emit({ tone: 'info', sound: 'blip', float: { at: p.mesh.position, follow: p.mesh, text: '🪨 Naughty list: to the dump chute', label: true } });
    return;
  }
  // A double read: two labels, so the scanner can't choose. Either sleigh is right.
  if (sp.alt) {
    p.noRead = true; g.score.noReads++;
    // The coding desk explains it ("Double read: either sleigh is right")
    emit({ tone: 'info', sound: 'blip', float: { at: p.mesh.position, follow: p.mesh, text: '🏷️🏷️ Two labels!', label: true } });
    return;
  }
  const outage = g.t < g.outageUntil;
  if (sp.kind === 'present' && (outage || sp.quality < noReadChance(settings.speed))) {
    p.noRead = true; g.score.noReads++;
    if (outage && g.tips.has('noread')) return;
    tip('noread',
      { msg: 'No-read: cocoa on the label! Send it left (←) or right (→) at the coding desk, or it goes round and round.', tone: 'bad', sound: 'blip' },
      { tone: 'info', sound: 'blip' }); // later ones: the desk and the red tag show the city
    return;
  }
  p.coded = 'scanner';
  // Express: the sleigh card counts down ("⚡ express: leave within … s"), no message needed
});
onInfeed('measured', p => {
  if (!p.spec || g.phase === 'ready' || p.spec.kind !== 'pony') return;
  p.dest = 'X'; p.noRead = false; g.score.ponies++;
  emit({ tone: 'info', sound: 'blip', float: { at: p.mesh.position, follow: p.mesh, text: '🐴 Too big: to the dump chute', label: true } });
});

// A chute turns a present away: the first time, a label on the present says why
onRefused((p, why) => {
  if (g.phase !== 'playing' || !p.spec || p.missed) return;
  tip('refused', { tone: 'bad', float: { at: p.mesh.position, follow: p.mesh, label: true,
    text: why === 'full' ? '↻ Sleigh full: going round' : '↻ Sleigh away: going round' } });
});

// ---------- Player actions ----------
/** Presents waiting for a hand-coded destination, oldest first */
export function codingQueue() {
  return allParcels()
    .filter(p => p.noRead && !p.missed && (p.state === 'belt' || p.state === 'inducting' || p.state === 'carrier'))
    .sort((a, b) => a.id - b.id);
}

/**
 * The coding desk sends an unreadable present to a sleigh. A wrong guess means the wrong sleigh.
 * @param {Parcel} p
 * @param {Sleigh} key
 */
export function code(p, key) {
  if (!p.noRead || g.phase !== 'playing') return false;
  // For Sharp eyes: was this a wrong guess, or did the present already pass its chute uncoded?
  const to = routeAt(key, g.t).region;
  if (p.spec && to !== p.spec.region && !(p.spec.alt && to === p.spec.alt.region)) g.coding.codedWrong++;
  if (p.recirc > 0) g.coding.noReadLaps++;
  p.noRead = false; p.dest = key; p.coded = 'hand'; g.score.coded++;
  return true;
}

/**
 * Dispatches a sleigh with what is in its bin; it is back after AWAY_SECS
 * @param {Sleigh} key
 */
export function dispatch(key) {
  const sl = g.sleighs[key];
  if (g.phase !== 'playing') return false;
  if (sl.mode === 'away') { emit({ msg: cap(sleighName(key)) + ' is still out delivering.', tone: 'info' }); return false; }
  if (sl.mode !== 'loading' || sl.closing) return false;
  if (!chuteInfo(key).bin.length) { emit({ msg: cap(sleighName(key)) + ' has nothing on board yet.', tone: 'info' }); return false; }
  deliver(key, sl.region, false);
  sendAway(key);
  return true;
}

/**
 * Scores the presents in a sleigh's bin and takes them away
 * @param {Sleigh} key
 * @param {Region} route
 * @param {boolean} last the last sleigh on this route
 */
function deliver(key, route, last) {
  const ps = takeBin(key);
  if (!ps.length) return 0;
  const load = ps.map(p => ({ region: p.spec ? p.spec.region : route, alt: p.spec && p.spec.alt ? p.spec.alt.region : null, expressOk: !!p.spec && p.spec.express && g.t <= p.spec.t + EXPRESS_SECS }));
  const r = sleighPoints(load, route, CAP, g.streak);
  g.score.delivered += r.right;
  g.score.express += r.express;
  g.score.streakBonus += r.streakBonus;
  g.score.wrong += r.wrong;
  if (r.full) g.score.fullSleighs++;
  g.streak = r.streak;
  g.score.bestStreak = Math.max(g.score.bestStreak, g.streak);
  const mult = streakMultiplier(g.streak);
  if (mult > 1) tip('streak', { msg: '🔥 Streak ×' + mult + '! Right presents in a row count double (triple from 12). A wrong sleigh or a present going round breaks it.', tone: 'good' });
  emit({ tone: r.points >= 0 ? 'good' : 'bad', float: { at: sleighSpot(key), text: (r.points >= 0 ? '+' : '−') + Math.abs(r.points) + (mult > 1 && !r.wrong ? '  ×' + mult : '') } });
  const what = last ? 'The last sleigh to ' + regionName(route) : 'The ' + regionName(route) + ' sleigh';
  const parts = [r.right + ' delivered'];
  if (r.wrong) parts.push(r.wrong + ' on the wrong sleigh');
  if (r.express) parts.push(r.express + ' express on time ⚡');
  if (r.full) parts.push('full sleigh bonus');
  // The points float up above the sleigh, and the bells or the fanfare say the rest; a message
  // only the first time (to explain) and when a present was on the wrong one
  const say = !g.tips.has('off') || r.wrong > 0;
  g.tips.add('off');
  emit({ msg: say ? what + ' is off! ' + parts.join(', ') + ' (' + (r.points >= 0 ? '+' : '') + r.points + ')' : undefined,
    tone: r.wrong ? 'bad' : 'good', sound: r.full ? 'fanfare' : 'bells' });
  if (r.wrong) setTimeout(() => emit({ tone: 'bad', sound: 'buzz' }), 600); // then the uh-oh
  return ps.length;
}
/** @param {Sleigh} key */
function sendAway(key) {
  const sl = g.sleighs[key];
  if (sl.mode === 'away') return;
  sl.mode = 'away';
  sl.back = g.t + AWAY_SECS;
  setChuteOpen(key, false);
  launchSleigh(key, AWAY_SECS);
}

/**
 * Presents for this region that can no longer make it: still in the sack, on the robot, the belt
 * or the loop. They are counted as missed and sent to the dump chute.
 * @param {(r: Region) => boolean} gone
 */
function markMissed(gone) {
  let n = 0;
  g.sack = g.sack.filter(sp => {
    if (sp.kind !== 'present' || !gone(sp.region)) return true;
    n++;
    return false;
  });
  for (const p of allParcels()) {
    const sp = p.spec;
    if (!sp || sp.kind !== 'present' || p.missed || p.dest === 'X' || !gone(sp.region)) continue;
    if (p.state === 'chute' || p.state === 'bin' || p.state === 'removing' || p.state === 'collected') continue;
    p.missed = true; p.dest = 'X'; p.noRead = false;
    n++;
  }
  g.score.missed += n;
  if (n) g.streak = 0;
  return n;
}

/**
 * Midnight: coal and ponies the scanner or the light grid never got to (still in the sack, on the
 * robot or on the belt; only when the loop is badly blocked) are dealt with by hand, so every
 * arrival is accounted for
 */
function handleLeftovers() {
  g.sack = g.sack.filter(sp => {
    if (sp.kind === 'coal') g.score.coal++;
    else if (sp.kind === 'pony') g.score.ponies++;
    else return true;
    return false;
  });
  for (const p of allParcels()) {
    const sp = p.spec;
    if (!sp || (p.state !== 'robot' && p.state !== 'belt')) continue;
    if (sp.kind === 'coal' && !p.coded) { p.coded = 'scanner'; p.dest = 'X'; g.score.coal++; }
    else if (sp.kind === 'pony' && p.dest !== 'X') { p.dest = 'X'; g.score.ponies++; }
  }
}

// ---------- Shift ----------
/**
 * Starts the shift for this seed (one per day, the same for everyone)
 * @param {number} seed
 */
export function startShift(seed) {
  g.phase = 'playing';
  g.seed = seed;
  g.wave = makeWave(seed);
  g.incidents = makeIncidents(seed);
  g.nextIncident = 0;
  g.t = 0; g.next = 0; g.sack = []; g.speedSum = 0;
  g.lastRecirc = sortStats().recirc;
  settings.auto = false;
  settings.robotPace = ROBOT_PACE;
  settings.loop = 1;
  for (const key of SLEIGHS) {
    g.sleighs[key] = { mode: 'loading', back: 0, region: routeAt(key, 0).region, closing: null };
    setChuteOpen(key, true);
    signFor(key);
  }
}

/** One step of the shift; call after the simulation step @param {number} dt seconds */
export function updateGame(dt) {
  if (g.phase !== 'playing' && g.phase !== 'ending') return;
  const recirc = sortStats().recirc, laps = recirc - g.lastRecirc;
  g.score.laps += laps;
  g.lastRecirc = recirc;
  // A present going round again breaks the streak
  if (laps > 0 && g.streak > 0) {
    const lost = g.streak;
    g.streak = 0;
    if (streakMultiplier(lost) > 1) emit({ tone: 'bad', streakBroken: lost }); // the HUD badge flashes
  }
  if (g.phase === 'ending') { finishShift(dt); return; }

  g.t += dt;
  // The speed bonus follows the average belt speed over the whole shift
  g.speedSum += settings.speed * dt;
  g.score.speedBonus = speedBonusFor(g.score, avgSpeed());
  // Arrivals go into Santa's sack; the robot takes the next one as soon as it has nothing queued
  while (g.next < g.wave.length && g.wave[g.next].t <= g.t) g.sack.push(g.wave[g.next++]);
  if (g.sack.length && robotStatus().queued === 0) {
    const sp = g.sack[0];
    if (requestPick('R', sp)) g.sack.shift();
  }

  runIncidents();
  runJam(dt);
  // One-off tips at the moment they matter
  if (g.t >= 110 && g.t - dt < 110) emit({ msg: '⏰ 21:40: Europe’s last sleigh leaves at 22:00. Presents for Europe that aren’t on board by then miss Christmas.', tone: 'bad', sound: 'blip' });
  for (const key of SLEIGHS) {
    // A full sleigh: its card says FULL and the dispatch button turns gold; the blip draws the eye
    if (g.sleighs[key].mode === 'loading' && chuteInfo(key).bin.length >= CAP && !g.full[key]) emit({ tone: 'info', sound: 'blip' });
    g.full[key] = g.sleighs[key].mode === 'loading' && chuteInfo(key).bin.length >= CAP;
  }

  for (const key of SLEIGHS) {
    const sl = g.sleighs[key];
    // A route ends: the last sleigh on it waits briefly for presents still sliding, then leaves
    if (!sl.closing && g.t >= routeAt(key, g.t - dt).until && g.t < SHIFT_SECS) {
      const old = sl.region;
      sl.closing = { region: old, until: g.t + FINAL_WAIT };
      setChuteOpen(key, false);
      const n = markMissed(r => r === old);
      const next = routeAt(key, g.t + FINAL_WAIT + 0.01);
      const then = next.region !== old ? ' Next, the ' + COLOUR[key] + ' sleigh loads for ' + regionName(next.region) + ' 🌏' : '';
      emit({ msg: clockText(g.t) + ': last call for ' + regionName(old) + '!' + (n ? ' ' + n + ' present' + (n > 1 ? 's' : '') + ' missed the sleigh.' : '') + then, tone: n ? 'bad' : 'info', sound: 'whoosh' });
    }
    if (sl.closing && (chuteInfo(key).sliding === 0 || g.t >= sl.closing.until)) {
      const n = deliver(key, sl.closing.region, true);
      sl.closing = null;
      sl.region = routeAt(key, g.t).region;
      signFor(key);
      // (the last-call message said what comes next; the chute sign shows it)
      if (n && sl.mode === 'loading') sendAway(key);
      else if (sl.mode === 'loading') setChuteOpen(key, true);
    }
    if (sl.mode === 'away' && g.t >= sl.back) {
      sl.mode = 'loading';
      if (!sl.closing) setChuteOpen(key, true);
    }
  }

  if (g.t >= SHIFT_SECS) {
    g.t = SHIFT_SECS;
    g.phase = 'ending';
    for (const key of SLEIGHS) setChuteOpen(key, false);
    if (elfShown()) hideElf(false);
    const n = markMissed(() => true); // counted for the end card, which follows in a moment
    handleLeftovers();
    emit({ tone: n ? 'bad' : 'info', sound: 'whoosh' });
  }
}

// ---------- Incidents ----------
const BANNERS = {
  outage: { title: 'Scanner rebooting!', sub: 'For ' + OUTAGE_SECS + ' seconds every present passing the scanner becomes a no-read. Watch the coding desk.', log: 'WARN  scanner-1: watchdog timeout, restarting' },
  rush: { title: 'Rush hour!', sub: 'Last-minute shoppers: presents arrive twice as fast. Europe’s sleigh leaves at 22:00.', log: 'INFO  infeed: arrival rate ×2.2' },
  late: { title: 'Last-minute panic!', sub: 'The very last orders pour in, twice as fast, until the sack is closed at 23:12.', log: 'WARN  infeed: arrival rate ×2.2, queue building' },
};
// ---------- Tray jams ----------
/** @param {import('./sorter.js').Carrier} c */
const jamBanner = c => ({ title: 'Tray jam!', sub: 'An elf wedged a candy cane in tray ' + (c.i + 1) + '. The loop has stopped: free it with snowballs!',
  log: 'ERROR carrier-' + (c.i + 1) + ': tilt motor overcurrent, loop stopped', stay: true });
/** The jam's course: rattling, stopped, freed by the elves when nobody does; the loop slows down and speeds up @param {number} dt */
function runJam(dt) {
  const j = g.jam;
  if (j && j.phase === 'warn' && g.t >= j.until) {
    j.phase = 'jammed'; j.start = g.t; j.until = g.t + JAM_MAX;
    jamNow(); setFlicker(true);
    emit({ tone: 'bad', sound: 'jam', banner: jamBanner(j.c) });
  } else if (j && j.phase === 'jammed' && g.t >= j.until) {
    // Nobody came: the elves free it themselves, after the longest possible stop
    g.jamsAuto++;
    endJam(false);
  }
  // The loop takes about a second to stop and to get going again
  const target = g.jam && g.jam.phase === 'jammed' ? 0 : 1;
  settings.loop = target === 0 ? Math.max(0, settings.loop - dt / 0.8) : Math.min(1, settings.loop + dt / 1.0);
}
/** @param {boolean} popped freed with snowballs (or by the elves) */
function endJam(popped) {
  const j = g.jam;
  if (!j) return;
  g.jam = null;
  freeJam(popped); setFlicker(false);
  const at = j.c.g.position.clone().setY(1.6);
  emit({ tone: 'good', sound: popped ? 'pop' : 'whir', bannerOff: true,
    float: { at, text: popped ? '🔧 Fixed in ' + (g.t - j.start).toFixed(1) + ' s' : '🧝 The elves freed it', label: true } });
  if (popped) setTimeout(() => emit({ tone: 'good', sound: 'whir' }), 250);
}
/**
 * A second snowball on a present that was already opened: it breaks. It goes to the dump chute
 * like a missed present, counts as missed (−10) and breaks the streak. Only while it's still on
 * the belt or the loop. Returns whether it broke.
 * @param {import('./parcels.js').Parcel} p
 */
export function breakPresent(p) {
  if (g.phase !== 'playing' || !p.spec || p.spec.kind !== 'present' || p.missed || p.dest === 'X') return false;
  if (!['belt', 'inducting', 'carrier'].includes(p.state)) return false;
  p.missed = true; p.dest = 'X'; p.noRead = false;
  g.score.missed++; g.broken++;
  const lost = g.streak;
  g.streak = 0;
  emit({ tone: 'bad', sound: 'buzz', streakBroken: streakMultiplier(lost) > 1 ? lost : undefined,
    float: { at: p.mesh.position, follow: p.mesh, text: '💥 Damaged: to the dump chute', label: true } });
  return true;
}

/**
 * A snowball landed on the tray. While it only rattles, one is enough: the jam never happens.
 * Once jammed it takes JAM_HITS. Returns whether it counted.
 */
export function hitJam() {
  const j = g.jam;
  if (!j || g.phase !== 'playing') return false;
  if (j.phase === 'warn') {
    g.jam = null; g.jamsPrevented++;
    freeJam(true);
    emit({ tone: 'good', sound: 'pop', float: { at: j.c.g.position.clone().setY(1.6), text: '⚡ Caught it early!', label: true } });
    return true;
  }
  j.hits++;
  knockJam(j.hits);
  if (j.hits >= JAM_HITS) { g.jamsFixed.push(g.t - j.start); endJam(true); }
  else emit({ tone: 'info', sound: 'clunk' });
  return true;
}

function runIncidents() {
  while (g.nextIncident < g.incidents.length && g.incidents[g.nextIncident].t <= g.t) {
    const inc = g.incidents[g.nextIncident++];
    if (inc.kind === 'outage') {
      g.outageUntil = inc.t + inc.len;
      emit({ tone: 'bad', sound: 'alarm', banner: BANNERS.outage });
    } else if (inc.kind === 'rush') {
      emit({ tone: inc.late ? 'bad' : 'info', sound: inc.late ? 'alarm' : 'whoosh', banner: inc.late ? BANNERS.late : BANNERS.rush });
    } else if (inc.kind === 'jam') {
      // A tray in view starts to rattle; JAM_WARN seconds later it jams (runJam)
      const c = jamTray();
      if (c) {
        g.jam = { phase: 'warn', until: g.t + JAM_WARN, start: 0, hits: 0, c };
        warnJam(c);
        emit({ tone: 'bad', sound: 'rattle', float: { at: c.g.position.clone().setY(1.4), follow: c.g, text: '⚠ Tray ' + (c.i + 1) + ' is rattling: snowball it now!', label: true, secs: JAM_WARN } });
      }
    } else if (inc.kind === 'elf' && inc.spot) {
      g.elfPending = inc;
    }
  }
  // The elf waits (up to 3 s) for a present on the loop to ride
  const inc = g.elfPending;
  if (inc && inc.spot) {
    if (g.t > inc.t + 3) g.elfPending = null;
    else {
      const on = placeElf(inc.spot);
      if (on) {
        g.elfPending = null;
        g.elfUntil = g.t + inc.len;
        g.score.elvesSeen++;
        emit({ tone: 'good', sound: 'elf', float: { at: on.getWorldPosition(new THREE.Vector3()), follow: on, text: '🧝 Snowball me!', label: true } });
      }
    }
  }
  if (g.outageUntil > 0 && g.t >= g.outageUntil) {
    g.outageUntil = -1;
  }
  if (g.elfUntil > 0 && g.t >= g.elfUntil) {
    g.elfUntil = -1;
    if (elfShown()) hideElf(false); // it hops off; you can see it go
  }
}

/**
 * Puts the elf on a present riding the loop, on a sleigh at its chute, or on the robot arm.
 * Falls back to the robot arm when there is no present on the loop or no sleigh at home.
 * @param {'present' | 'sleigh' | 'robot'} spot
 * @returns {THREE.Object3D | null} what the elf sits on, or null when it found nothing to ride
 */
function placeElf(spot) {
  if (spot === 'present') {
    // A present in the middle of the view and not wearing a no-read marker,
    const riding = allParcels().filter(q => q.state === 'carrier' && q.kind === 'present' && !q.noRead);
    // preferably on the front straight, with the whole ride to its sleigh still ahead
    const p = riding.find(q => q.mesh.position.z > 0 && Math.abs(q.mesh.position.x + 1) < 4.5) || riding.find(q => q.mesh.position.z > 0) || riding[0];
    if (p) { showElf(p.mesh, new THREE.Vector3(0, p.h / 2, 0), Math.PI / 2, ELF_SECS); return p.mesh; }
    return null;
  }
  if (spot === 'sleigh') {
    const key = SLEIGHS.find(k => g.sleighs[k].mode === 'loading');
    if (key) { showElf(sleighGroup(key), ELF_ON_SLEIGH, Math.PI); return sleighGroup(key); }
  }
  showElf(robotTurret(), new THREE.Vector3(0, 0.22, 0));
  return robotTurret();
}

/**
 * The player got the elf. It scores now; with hideNow false the caller makes it vanish itself
 * (when the snowball lands)
 * @param {THREE.Vector3} at where, for the floating points
 */
export function catchElf(at, hideNow = true) {
  if (!elfShown() || g.elfUntil < 0 || g.phase !== 'playing') return false;
  if (hideNow) hideElf(true);
  g.elfUntil = -1;
  g.score.elves++;
  emit({ tone: 'good', sound: 'fanfare', float: { at, text: '+' + SCORE.elf + ' 🧝' } });
  return true;
}

let endWait = 0;
// Midnight: once nothing is sliding any more (or after a short wait) both last sleighs leave
/** @param {number} dt */
function finishShift(dt) {
  endWait += dt;
  if (SLEIGHS.some(k => chuteInfo(k).sliding > 0) && endWait < FINAL_WAIT) return;
  for (const key of SLEIGHS) {
    const sl = g.sleighs[key];
    if (chuteInfo(key).bin.length) { deliver(key, sl.region, true); launchSleigh(key, 1e9); }
    sl.mode = 'gone';
  }
  g.phase = 'over';
  emit({ tone: 'good', sound: 'fanfare' }); // the end card says the rest
}

/** A snapshot for the UI and the tests */
export function gameState() {
  return {
    phase: g.phase,
    t: g.t,
    clock: clockText(g.t),
    seed: g.seed,
    points: points(),
    score: { ...g.score },
    coding: { ...g.coding },
    avgSpeed: avgSpeed(), speedMultiplier: speedMultiplier(avgSpeed()),
    jam: g.jam ? { phase: g.jam.phase, hits: g.jam.hits, tray: g.jam.c.i + 1 } : null,
    jamsFixed: g.jamsFixed.slice(), jamsAuto: g.jamsAuto, jamsPrevented: g.jamsPrevented, broken: g.broken,
    achievements: earned(g.score, g.coding),
    streak: g.streak,
    multiplier: streakMultiplier(g.streak + 1),
    outage: g.t < g.outageUntil ? Math.ceil(g.outageUntil - g.t) : 0,
    elf: elfShown(),
    presents: g.wave.length,
    arrived: g.next,
    sack: g.sack.length + robotStatus().queued,
    sleighs: SLEIGHS.map(key => {
      const sl = g.sleighs[key], info = chuteInfo(key), leg = routeAt(key, g.t);
      const bin = binParcels(key);
      // Presents for this sleigh that its chute has turned away at least once and are going round
      const circling = allParcels().filter(p => p.dest === key && p.state === 'carrier' && p.recirc > 0 && !p.noRead && !p.missed).length;
      const expressLeft = bin.filter(p => p.spec && p.spec.express && g.t <= p.spec.t + EXPRESS_SECS).map(p => (p.spec ? p.spec.t : 0) + EXPRESS_SECS - g.t);
      return { key, mode: sl.mode, closing: !!sl.closing, back: Math.max(0, sl.back - g.t), region: sl.region,
        regionName: regionName(sl.region), leaves: clockText(sl.closing ? g.t : leg.until), onBoard: info.bin.length, sliding: info.sliding, cap: CAP,
        express: bin.map(p => !!p.spec && p.spec.express), circling, expressLeft: expressLeft.length ? Math.ceil(Math.min(...expressLeft)) : null };
    }),
  };
}
/** @typedef {ReturnType<typeof gameState>} GameState */
/** Which sleigh a region's presents go to (for the coding desk's answer key) @param {Region} r */
export const sleighOf = r => sleighFor(r).sleigh;
export { ROUTES };
