// The game's rules as plain data and functions: the shift clock, the sleighs' routes and
// departure times, the scoring, and the day's wave of presents. No Three.js or DOM, so it can be
// tested on its own (tests/wave.test.js). game.js applies these rules to the running sorter.

export const SHIFT_SECS = 180;            // real seconds from 18:00 to midnight
export const START_MIN = 18 * 60;         // shift starts at 18:00
export const GAME_MIN_PER_SEC = 2;        // so one real second is two minutes on the clock
export const AWAY_SECS = 6;               // a dispatched sleigh is back after this long
export const LEAD_SECS = 24;              // a present needs about this long from the sack to a sleigh at the default speed
export const LAST_ARRIVAL = SHIFT_SECS - LEAD_SECS; // so no new presents in the last stretch
export const EU_LEAD_SECS = 30;           // Europe's last presents get more time: before 22:00 the sack is still full from the rush

/** Points per event */
export const SCORE = Object.freeze({
  delivered: 10,   // present on the right sleigh
  fullSleigh: 20,  // bonus for dispatching a sleigh with all 9 places filled
  wrong: -20,      // present on the wrong sleigh
  lap: -1,         // a present went round again
  missed: -10,     // a present that missed its last sleigh
  express: 20,     // extra for an express present whose sleigh leaves in time (so 30 in all)
  elf: 15,         // catching the elf
});
export const EXPRESS_SECS = 45;  // an express present must be on a sleigh that leaves within this long of arriving
export const OUTAGE_SECS = 10;   // a scanner reboot: every present passing the scanner becomes a no-read
export const ELF_SECS = 9;       // how long the elf stays before it scampers off (it hops in the last 2 s)
/** Streak multiplier: right presents in a row (the streak) multiply each present's points. game.js
 * breaks the streak on a wrong sleigh, a missed present or a present that goes round again. */
export const streakMultiplier = (/** @type {number} */ streak) => streak >= 12 ? 3 : streak >= 5 ? 2 : 1;

/** @typedef {'EU' | 'AM' | 'AS'} Region */
/** @typedef {'present' | 'coal' | 'pony'} Kind */
/** @typedef {'A' | 'B'} Sleigh */

/** @type {Readonly<Record<Region, { name: string, flag: string, cities: readonly (readonly [string, string])[] }>>} */
export const REGIONS = Object.freeze({
  EU: { name: 'Europe', flag: '🇪🇺', cities: [
    ['Eindhoven', 'Netherlands'], ['Amsterdam', 'Netherlands'], ['Paris', 'France'], ['Rome', 'Italy'],
    ['Madrid', 'Spain'], ['Oslo', 'Norway'], ['Berlin', 'Germany'], ['Vienna', 'Austria'], ['Lisbon', 'Portugal'],
    ['Dublin', 'Ireland'], ['Prague', 'Czechia'], ['Helsinki', 'Finland'], ['Antwerp', 'Belgium'], ['Kraków', 'Poland'],
  ] },
  AM: { name: 'Americas', flag: '🌎', cities: [
    ['New York', 'USA'], ['Toronto', 'Canada'], ['Mexico City', 'Mexico'], ['Rio de Janeiro', 'Brazil'],
    ['Buenos Aires', 'Argentina'], ['Lima', 'Peru'], ['Chicago', 'USA'], ['Vancouver', 'Canada'], ['Santiago', 'Chile'],
    ['Bogotá', 'Colombia'], ['Havana', 'Cuba'], ['Anchorage', 'USA'], ['Quito', 'Ecuador'], ['Montevideo', 'Uruguay'],
  ] },
  AS: { name: 'Asia & Oceania', flag: '🌏', cities: [
    ['Tokyo', 'Japan'], ['Sydney', 'Australia'], ['Seoul', 'South Korea'], ['Mumbai', 'India'], ['Bangkok', 'Thailand'],
    ['Auckland', 'New Zealand'], ['Manila', 'Philippines'], ['Singapore', 'Singapore'], ['Jakarta', 'Indonesia'],
    ['Perth', 'Australia'], ['Hanoi', 'Vietnam'], ['Osaka', 'Japan'], ['Wellington', 'New Zealand'], ['Taipei', 'Taiwan'],
  ] },
});

/**
 * Each sleigh's route over the evening: from shift time `from` (seconds) it serves `region`,
 * and the last sleigh on that route leaves at `until`.
 * @type {Readonly<Record<Sleigh, readonly { region: Region, from: number, until: number }[]>>}
 */
export const ROUTES = Object.freeze({
  A: [{ region: 'EU', from: 0, until: 120 }, { region: 'AS', from: 120, until: SHIFT_SECS }],
  B: [{ region: 'AM', from: 0, until: SHIFT_SECS }],
});

/**
 * The route a sleigh serves at shift time t
 * @param {Sleigh} sleigh
 * @param {number} t
 */
export function routeAt(sleigh, t) {
  const legs = ROUTES[sleigh];
  return legs.find(r => t >= r.from && t < r.until) || legs[legs.length - 1];
}
/**
 * The sleigh that serves region r (each region has one), and when its last sleigh leaves
 * @param {Region} r
 * @returns {{ sleigh: Sleigh, from: number, until: number }}
 */
export function sleighFor(r) {
  for (const sleigh of /** @type {Sleigh[]} */ (['A', 'B'])) {
    const leg = ROUTES[sleigh].find(l => l.region === r);
    if (leg) return { sleigh, from: leg.from, until: leg.until };
  }
  throw new Error('No sleigh serves ' + r);
}

/**
 * The shift clock: "18:00" at t = 0, "24:00" at the end
 * @param {number} t seconds into the shift
 */
export function clockText(t) {
  const m = START_MIN + Math.floor(Math.max(0, Math.min(SHIFT_SECS, t)) * GAME_MIN_PER_SEC);
  return String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
}
/** Shift time (seconds) of a clock time given in minutes since midnight @param {number} min */
export const atClock = min => (min - START_MIN) / GAME_MIN_PER_SEC;

/**
 * Chance that the scanner can't read a label at this sorter speed (m/s). Fast belts blur labels.
 * @param {number} speed
 */
export function noReadChance(speed) {
  return 0.2 + 0.15 * Math.min(1, Math.max(0, (speed - 1.5) / 3));
}

/**
 * Presents per minute arriving at time t: a calm start that builds up, and more than double
 * during the rush
 * @param {number} t
 * @param {Incident | null} [rush]
 */
export function arrivalRate(t, rush = null) {
  const base = 15 + 22 * Math.min(1, t / SHIFT_SECS);
  return rush && t >= rush.t && t < rush.t + rush.len ? base * 2.2 : base;
}

/** Small seeded PRNG (mulberry32): the same seed gives the same sequence on every machine @param {number} seed */
export function prng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** Today's shift number, the same for everyone that day: 20261214 for 14 Dec 2026 @param {Date} d */
export const daySeed = d => d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate();

/**
 * Something that happens during the shift. Each kind appears at seeded times, so everyone gets
 * the same ones at the same moment; they never overlap and none comes in the first 30 seconds.
 * outage: the scanner reboots and every label is a no-read · rush: last-minute shoppers, presents
 * arrive more than twice as fast · elf: an elf hides somewhere for ELF_SECS (spot says where)
 * @typedef {{ kind: 'outage' | 'rush' | 'elf', t: number, len: number, spot?: 'present' | 'sleigh' | 'robot' }} Incident
 */

/**
 * The shift's incidents in time order: three scanner outages (early, just before Europe's last
 * sleigh, and later, while presents still arrive), a rush and three elves riding presents
 * @param {number} seed
 * @returns {Incident[]}
 */
export function makeIncidents(seed) {
  const r = prng(seed ^ 0x5eed);
  /** @type {(a: number, b: number) => number} */
  const at = (a, b) => Math.round((a + r() * (b - a)) * 10) / 10;
  // For now the elf always rides a present on the loop; game.js can also put it on a sleigh or the robot arm
  /** @type {('present' | 'sleigh' | 'robot')[]} */
  const spots = ['present', 'present', 'present'];
  return [
    { kind: 'elf', t: at(32, 42), len: ELF_SECS, spot: spots[0] },
    { kind: 'outage', t: at(52, 60), len: OUTAGE_SECS },
    { kind: 'rush', t: at(74, 80), len: 14 },
    { kind: 'elf', t: at(96, 104), len: ELF_SECS, spot: spots[1] },
    { kind: 'outage', t: at(114, 120), len: OUTAGE_SECS },
    { kind: 'outage', t: at(134, 140), len: OUTAGE_SECS }, // ends before the last presents arrive
    { kind: 'elf', t: at(150, 156), len: ELF_SECS, spot: spots[2] }, // rides presents already on the loop
  ];
}

/**
 * One present in the wave. quality decides the label read: it is a no-read when
 * quality < noReadChance(speed), so a faster sorter gives more no-reads, the same ones for everyone.
 * @typedef {{ n: number, t: number, kind: Kind, region: Region, city: string, country: string, quality: number, express: boolean }} Spec
 */

/**
 * The shift's presents in arrival order. Europe stops arriving in time for its last sleigh;
 * Asia & Oceania starts when sleigh A switches to it.
 * @param {number} seed
 * @returns {Spec[]}
 */
export function makeWave(seed) {
  const r = prng(seed);
  const rush = makeIncidents(seed).find(i => i.kind === 'rush') || null;
  /** @type {Spec[]} */
  const wave = [];
  const euLast = sleighFor('EU').until - EU_LEAD_SECS, asFirst = sleighFor('AS').from;
  let t = 1.5;
  while (t < LAST_ARRIVAL) {
    const k = r();
    /** @type {Kind} */
    const kind = k < 0.07 ? 'coal' : k < 0.1 ? 'pony' : 'present';
    /** @type {Region} */
    const region = r() < 0.5 ? 'AM' : t < euLast ? 'EU' : t >= asFirst ? 'AS' : 'AM';
    const cities = REGIONS[region].cities;
    const [city, country] = cities[Math.floor(r() * cities.length)];
    const quality = r(), express = kind === 'present' && t > 20 && r() < 0.12;
    wave.push({ n: wave.length + 1, t: Math.round(t * 100) / 100, kind, region, city, country, quality, express });
    t += (60 / arrivalRate(t, rush)) * (0.6 + 0.8 * r());
  }
  return wave;
}

/**
 * Points for a sleigh leaving with these presents, in the order they landed. Each right present
 * adds to the streak and scores 10 (30 if express and on time), times the streak multiplier; a
 * wrong one costs 20 and ends the streak.
 * @param {{ region: Region, expressOk: boolean }[]} load
 * @param {Region} route the sleigh's route
 * @param {number} cap places on a sleigh
 * @param {number} streak right presents in a row before this sleigh
 */
export function sleighPoints(load, route, cap, streak) {
  let right = 0, wrong = 0, express = 0, streakBonus = 0, points = 0;
  for (const p of load) {
    if (p.region !== route) { wrong++; streak = 0; points += SCORE.wrong; continue; }
    right++; streak++;
    const base = SCORE.delivered + (p.expressOk ? SCORE.express : 0);
    if (p.expressOk) express++;
    const extra = base * (streakMultiplier(streak) - 1);
    streakBonus += extra;
    points += base + extra;
  }
  const full = load.length >= cap;
  if (full) points += SCORE.fullSleigh;
  return { right, wrong, express, streakBonus, full, streak, points };
}
