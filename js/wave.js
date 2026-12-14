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
/**
 * The speed bonus: playing the shift at a higher average belt speed multiplies what you earned,
 * from ×1 at the default 2.4 m/s up to ×1.5 at the top speed. The average over the whole shift
 * counts, so turning it up just before a sleigh leaves doesn't pay.
 */
export const SPEED_BONUS = Object.freeze({ from: 2.4, to: 4.5, max: 0.5 });
/** @param {number} avg average belt speed over the shift, m/s */
export const speedMultiplier = avg => 1 + SPEED_BONUS.max * Math.min(1, Math.max(0, (avg - SPEED_BONUS.from) / (SPEED_BONUS.to - SPEED_BONUS.from)));
/**
 * What a shift earned (everything positive), the part the speed bonus multiplies
 * @param {{ delivered: number, express: number, streakBonus: number, fullSleighs: number, elves: number }} s
 */
export const earnedPoints = s => s.delivered * SCORE.delivered + s.express * SCORE.express + s.streakBonus + s.fullSleighs * SCORE.fullSleigh + s.elves * SCORE.elf;
/** @param {Parameters<typeof earnedPoints>[0]} s @param {number} avg */
export const speedBonusFor = (s, avg) => Math.round(earnedPoints(s) * (speedMultiplier(avg) - 1));
/**
 * The score: what you earned, the speed bonus, minus the mistakes. The game and the leaderboard
 * server both use this.
 * @param {Parameters<typeof earnedPoints>[0] & { speedBonus?: number, wrong: number, laps: number, missed: number }} s
 */
export const totalPoints = s => earnedPoints(s) + (s.speedBonus ?? 0) + s.wrong * SCORE.wrong + s.laps * SCORE.lap + s.missed * SCORE.missed;

export const EXPRESS_SECS = 45;  // an express present must be on a sleigh that leaves within this long of arriving
export const OUTAGE_SECS = 10;   // a scanner reboot: every present passing the scanner becomes a no-read
/** A tray jam: it rattles for JAM_WARN seconds, then stops the loop until three snowballs free it, or the elves do after JAM_MAX */
export const JAM_WARN = 2, JAM_MAX = 12, JAM_HITS = 3;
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
 * during a rush
 * @param {number} t
 * @param {readonly Incident[]} [rushes]
 */
export function arrivalRate(t, rushes = []) {
  const base = 15 + 22 * Math.min(1, t / SHIFT_SECS);
  return rushes.some(r => t >= r.t && t < r.t + r.len) ? base * 2.2 : base;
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
/** A fresh seed for a new shift @returns {number} */
export const newSeed = () => (Math.floor(Math.random() * 0x7fffffff) + 1);

/**
 * Something that happens during the shift. Every shift has the same ones in the same time windows;
 * only the exact moments vary. They never overlap; the first elf comes early, so something happens soon.
 * outage: the scanner reboots and every label is a no-read · rush: last-minute shoppers, presents
 * arrive more than twice as fast · elf: an elf hides somewhere for ELF_SECS (spot says where)
 * jam: a tray jams and stops the loop (it rattles first) until the player frees it with snowballs
 * @typedef {{ kind: 'outage' | 'rush' | 'elf' | 'jam', t: number, len: number, spot?: 'present' | 'sleigh' | 'robot', late?: boolean }} Incident
 */

/** The rush is always at the same moment, because it decides when presents arrive (see makeWave) */
export const RUSH = Object.freeze({ kind: /** @type {const} */ ('rush'), t: 76, len: 14 });
/** The last hour's rush, "last-minute panic", up to the last arrivals: the hardest stretch of the shift */
export const LATE_RUSH = Object.freeze({ kind: /** @type {const} */ ('rush'), t: 138, len: 18, late: true });
/** @type {readonly Incident[]} */
export const RUSHES = Object.freeze([RUSH, LATE_RUSH]);

/**
 * A shift's incidents in time order: three scanner outages (early, just before Europe's last
 * sleigh, and in the last hour), two rushes, three elves riding presents and two tray jams (len is
 * the longest a jam can last: the warning plus the time until the elves free it). The last hour is
 * the hardest: a reboot, then the late rush with a jam and an elf in it.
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
    { kind: 'elf', t: at(15, 21), len: ELF_SECS, spot: spots[0] }, // the running start puts presents on the loop by then
    { kind: 'jam', t: at(31, 33), len: JAM_WARN + JAM_MAX },
    { kind: 'outage', t: at(52, 60), len: OUTAGE_SECS },
    { ...RUSH },
    { kind: 'elf', t: at(96, 104), len: ELF_SECS, spot: spots[1] },
    { kind: 'outage', t: at(113, 116), len: OUTAGE_SECS }, // just before Europe's last sleigh
    { kind: 'outage', t: at(126, 128), len: OUTAGE_SECS }, // ends as the late rush starts
    { ...LATE_RUSH },
    { kind: 'jam', t: at(140, 142), len: JAM_WARN + JAM_MAX }, // in the thick of the late rush
    { kind: 'elf', t: at(150, 154), len: ELF_SECS, spot: spots[2] }, // rides presents already on the loop
  ];
}

/**
 * One present in the wave. quality decides the label read: it is a no-read when
 * quality < noReadChance(speed). The qualities are spread evenly over the shift's presents, so at a
 * given speed every shift has the same number of no-reads; which presents they are varies.
 * A double read has a second label (alt): Grandma and Grandpa both labelled it. The scanner can't
 * choose, so it goes to the coding desk, and either sleigh is right.
 * @typedef {{ region: Region, city: string, country: string }} AltLabel
 * @typedef {{ n: number, t: number, kind: Kind, region: Region, city: string, country: string, quality: number, express: boolean, alt: AltLabel | null }} Spec
 */

/** Presents already in Santa's sack at 18:00, so the sorter is busy from the first seconds */
export const START_LOAD = 6;

/** When presents arrive: a running start, then the same in every shift, building up over the evening, with the rush */
export const ARRIVALS = Object.freeze((() => {
  /** @type {number[]} */
  const times = Array(START_LOAD).fill(0);
  for (let t = 1.5; t < LAST_ARRIVAL; t += 60 / arrivalRate(t, RUSHES)) times.push(Math.round(t * 100) / 100);
  return times;
})());

/** What every shift is made of; only the order and the details differ */
export const RECIPE = Object.freeze((() => {
  const euLast = sleighFor('EU').until - EU_LEAD_SECS, asFirst = sleighFor('AS').from;
  const early = ARRIVALS.filter(t => t < euLast).length, late = ARRIVALS.filter(t => t >= asFirst).length;
  const coal = 4, ponies = 2;
  const EU = Math.floor(early / 2), AS = Math.floor(late / 2);
  const AM = ARRIVALS.length - EU - AS - coal - ponies;
  return { arrivals: ARRIVALS.length, EU, AS, AM, presents: EU + AS + AM, coal, ponies, express: 8, doubles: 2 };
})());

/**
 * A shift: the presents in arrival order. Every shift has the same arrival times and the same
 * ingredients (RECIPE: presents per region, express, coal, ponies, and as many no-reads at any
 * speed), so the best possible score is the same for everyone; which present comes when, its city,
 * and which ones are express or unreadable come from the seed. Europe's presents only arrive in time
 * for its last sleigh, Asia & Oceania's only after sleigh A switches to it.
 * @param {number} seed
 * @returns {Spec[]}
 */
export function makeWave(seed) {
  const r = prng(seed);
  /** @template T @param {T[]} a @returns {T[]} */
  const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const euLast = sleighFor('EU').until - EU_LEAD_SECS, asFirst = sleighFor('AS').from;
  const idx = ARRIVALS.map((_, i) => i);
  const early = idx.filter(i => ARRIVALS[i] < euLast), late = idx.filter(i => ARRIVALS[i] >= asFirst);
  /** @type {Region[]} */
  const region = ARRIVALS.map(() => 'AM');
  for (const i of shuffle(early.slice()).slice(0, RECIPE.EU)) region[i] = 'EU';
  for (const i of shuffle(late.slice()).slice(0, RECIPE.AS)) region[i] = 'AS';
  /** @type {Kind[]} */
  const kind = ARRIVALS.map(() => 'present');
  // Coal and ponies take places that would have been Americas presents, so the region counts stay fixed
  const am = shuffle(idx.filter(i => region[i] === 'AM'));
  am.slice(0, RECIPE.coal).forEach(i => { kind[i] = 'coal'; });
  am.slice(RECIPE.coal, RECIPE.coal + RECIPE.ponies).forEach(i => { kind[i] = 'pony'; });
  const presents = idx.filter(i => kind[i] === 'present');
  const express = new Set(shuffle(presents.filter(i => ARRIVALS[i] > 20)).slice(0, RECIPE.express));
  const qualities = shuffle(presents.map((_, k) => (k + 0.5) / presents.length));
  /** @type {Map<number, number>} */
  const quality = new Map(presents.map((i, k) => [i, qualities[k]]));
  // Two double reads: Americas presents with a second label for the region sleigh A serves when
  // they arrive (one for Europe, one for Asia & Oceania). Never express, and only presents whose
  // label reads fine at any speed, so the number of no-reads stays the same in every shift.
  /** @param {number} i */
  const plain = i => region[i] === 'AM' && kind[i] === 'present' && !express.has(i) && (quality.get(i) ?? 0) >= 0.4;
  /** @type {Map<number, Region>} */
  const doubles = new Map([
    [shuffle(idx.filter(i => plain(i) && ARRIVALS[i] >= 8 && ARRIVALS[i] < euLast))[0], 'EU'],
    [shuffle(idx.filter(i => plain(i) && ARRIVALS[i] >= asFirst))[0], 'AS'],
  ]);
  /** @param {Region} reg @returns {[string, string]} */
  const place = reg => { const cities = REGIONS[reg].cities; const [c, k] = cities[Math.floor(r() * cities.length)]; return [c, k]; };
  return ARRIVALS.map((t, i) => {
    const [city, country] = place(region[i]);
    const altRegion = doubles.get(i);
    /** @type {AltLabel | null} */
    let alt = null;
    if (altRegion) { const [c, k] = place(altRegion); alt = { region: altRegion, city: c, country: k }; }
    return { n: i + 1, t, kind: kind[i], region: region[i], city, country, quality: quality.get(i) ?? r(), express: express.has(i), alt };
  });
}

/**
 * Points for a sleigh leaving with these presents, in the order they landed. Each right present
 * adds to the streak and scores 10 (30 if express and on time), times the streak multiplier; a
 * wrong one costs 20 and ends the streak.
 * @param {{ region: Region, alt?: Region | null, expressOk: boolean }[]} load
 * @param {Region} route the sleigh's route
 * @param {number} cap places on a sleigh
 * @param {number} streak right presents in a row before this sleigh
 */
export function sleighPoints(load, route, cap, streak) {
  let right = 0, wrong = 0, express = 0, streakBonus = 0, points = 0;
  for (const p of load) {
    if (p.region !== route && p.alt !== route) { wrong++; streak = 0; points += SCORE.wrong; continue; }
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
