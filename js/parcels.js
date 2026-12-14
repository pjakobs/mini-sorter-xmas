// Parcels: their size, weight, label data and the 3D carton, and the list of parcels in the system.
// The list is private: other modules add and remove parcels through addParcel and removeParcel,
// and read it through allParcels, which returns a copy.
import * as THREE from 'three';
import { INDUCT_ANGLE, rand, pick } from './layout.js';
import { sleighFor } from './wave.js';
import { mat, drawing } from './scene.js';

/** @typedef {'A' | 'B' | 'X'} Dest a chute: sleigh A, sleigh B or X, the dump chute */
/** @typedef {'A' | 'B' | 'R'} DestChoice a sleigh chute, or R for a random one */
/** @typedef {import('./wave.js').Spec} Spec */
/**
 * robot: held by the arm · belt: on the infeed · inducting: merging onto a tray · carrier: on a tray ·
 * chute: sliding down its chute · bin: in the chute's bin · removing: being taken away · collected: gone
 * @typedef {'robot' | 'belt' | 'inducting' | 'carrier' | 'chute' | 'bin' | 'removing' | 'collected'} ParcelState
 */
/** @typedef {{ sscc: string, postcode: string, city: string, service: string, fragile: boolean }} Label */
/**
 * A parcel as every module sees it. Modules keep their own working values (merge distance,
 * slide position and so on) in private records rather than on the parcel.
 * @typedef {object} Parcel
 * @property {number} id
 * @property {Dest} dest the chute it is routed to
 * @property {import('./wave.js').Kind} kind present, coal or pony
 * @property {Spec | null} spec the game's present (region, city, label quality); null outside a shift
 * @property {boolean} noRead the scanner could not read the label and nobody has coded it yet:
 *   the sorter sends it round until someone does
 * @property {'scanner' | 'hand' | null} coded who decided its chute
 * @property {boolean} missed its last sleigh has gone
 * @property {number} l length (m), along the loop once on a tray
 * @property {number} w width (m)
 * @property {number} h height (m)
 * @property {number} e footprint length along the belt (m)
 * @property {number} kg actual weight
 * @property {Label} label
 * @property {THREE.Mesh} mesh
 * @property {ParcelState} state
 * @property {number} t distance along the belt from its start (m), while on the belt
 * @property {number} recirc times it passed its chute without going in
 * @property {import('./sorter.js').Carrier | null} carrier the tray it is merging onto or riding
 * @property {{ kg: number } | null} weighed scale reading
 * @property {{ ms: number, at: string } | null} scanned label scanner read
 * @property {{ L: number, W: number, H: number, vol: string } | null} measured light grid reading (mm, litres)
 */

/** @type {Parcel[]} */
const parcels = [];
let parcelSeq = 1040;

export const cardboard = [0xb98a5c, 0xc49a6c, 0xa97b4f].map(c => mat(c, { roughness: 0.9 }));
/** @param {number} c */
const css = c => '#' + c.toString(16).padStart(6, '0');

// ---------- Wrapping paper ----------
// Each paper has a side texture (ribbon running up the middle) and a top texture (ribbon cross and a label)
const PAPERS = [
  { bg: 0xc4202f, fg: 0xffffff, ribbon: 0xe8b830, pattern: 'dots' },
  { bg: 0x1e7a46, fg: 0xf3e3a0, ribbon: 0xc4202f, pattern: 'stars' },
  { bg: 0x2a4a8c, fg: 0xd8e6ff, ribbon: 0xeef3f8, pattern: 'flakes' },
  { bg: 0xe8b830, fg: 0xb5651d, ribbon: 0x1e7a46, pattern: 'stripes' },
  { bg: 0xf4efe6, fg: 0xc4202f, ribbon: 0xc4202f, pattern: 'stripes' },
  { bg: 0x6b2a7a, fg: 0xf0c8ff, ribbon: 0xe8b830, pattern: 'dots' },
];
/**
 * @param {typeof PAPERS[number]} pp
 * @param {boolean} top
 */
function paperTexture(pp, top) {
  const [c, x] = drawing(128);
  x.fillStyle = css(pp.bg); x.fillRect(0, 0, 128, 128);
  x.fillStyle = css(pp.fg); x.strokeStyle = css(pp.fg); x.lineWidth = 3;
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
    const cx = 16 + i * 32 + (j % 2) * 8, cy = 16 + j * 32;
    if (pp.pattern === 'dots') { x.beginPath(); x.arc(cx, cy, 4, 0, Math.PI * 2); x.fill(); }
    else if (pp.pattern === 'stars') { x.font = '16px serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('★', cx, cy); }
    else if (pp.pattern === 'flakes') { for (let a = 0; a < 3; a++) { x.beginPath(); x.moveTo(cx + 6 * Math.cos(a), cy + 6 * Math.sin(a)); x.lineTo(cx - 6 * Math.cos(a), cy - 6 * Math.sin(a)); x.stroke(); } }
  }
  if (pp.pattern === 'stripes') for (let k = -128; k < 128; k += 22) { x.beginPath(); x.moveTo(k, 128); x.lineTo(k + 128, 0); x.stroke(); }
  x.fillStyle = css(pp.ribbon);
  x.fillRect(54, 0, 20, 128);
  if (top) {
    x.fillRect(0, 54, 128, 20);
    // Address label in a corner, with a barcode
    x.fillStyle = '#ffffff'; x.fillRect(8, 82, 40, 34);
    x.fillStyle = '#18212b';
    for (let i = 0; i < 9; i++) x.fillRect(12 + i * 4, 98, (i * 5) % 3 + 1, 14);
    x.fillRect(12, 87, 28, 3);
  }
  return mat(0xffffff, { map: new THREE.CanvasTexture(c), roughness: 0.55 });
}
const papers = PAPERS.map(pp => ({ side: paperTexture(pp, false), top: paperTexture(pp, true), ribbon: mat(pp.ribbon, { roughness: 0.4 }) }));
// Express presents: shiny gold with a red ribbon, and EXPRESS on top
const expressPaper = (() => {
  const pp = { bg: 0xf0c419, fg: 0xfff3b0, ribbon: 0xc4202f, pattern: 'stars' };
  const side = paperTexture(pp, false), top = paperTexture(pp, true);
  for (const m of [side, top]) { m.metalness = 0.55; m.roughness = 0.25; m.emissive.setHex(0x3a2a00); }
  const [c, x] = drawing(128);
  const img = /** @type {THREE.CanvasTexture} */ (top.map).image;
  x.drawImage(img, 0, 0);
  x.fillStyle = '#c4202f'; x.font = 'bold 26px "Barlow Condensed", "Arial Narrow", sans-serif';
  x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('⚡EXPRESS', 64, 30);
  top.map = new THREE.CanvasTexture(c);
  return { side, top, ribbon: mat(pp.ribbon, { roughness: 0.4 }) };
})();
// Bow on top: two loops and a knot, sized to the present
const loopGeo = new THREE.TorusGeometry(0.06, 0.018, 6, 14);
const knotGeo = new THREE.SphereGeometry(0.03, 10, 8);
/** @param {THREE.Material} m @param {number} size */
function bow(m, size) {
  const g = new THREE.Group();
  for (const s of [-1, 1]) {
    const loop = new THREE.Mesh(loopGeo, m);
    loop.position.set(s * 0.05, 0.035, 0);
    loop.rotation.set(0, Math.PI / 2, s * 0.5);
    g.add(loop);
  }
  g.add(new THREE.Mesh(knotGeo, m));
  g.scale.setScalar(size);
  return g;
}

/** @param {string} line1 @param {string} line2 @param {number} bg @param {number} fg */
function stencil(line1, line2, bg, fg) {
  const [c, x] = drawing(256);
  x.fillStyle = css(bg); x.fillRect(0, 0, 256, 256);
  if (bg === 0x9c7a4b) { x.fillStyle = 'rgba(0,0,0,0.18)'; for (let y = 0; y < 256; y += 42) x.fillRect(0, y, 256, 4); }
  x.fillStyle = css(fg); x.textAlign = 'center'; x.textBaseline = 'middle';
  x.font = 'bold 64px "Barlow Condensed", "Arial Narrow", sans-serif'; x.fillText(line1, 128, 108);
  x.font = '600 30px "Barlow Condensed", "Arial Narrow", sans-serif'; x.fillText(line2, 128, 166);
  return mat(0xffffff, { map: new THREE.CanvasTexture(c), roughness: 0.95 });
}
const coalSide = mat(0x232427, { roughness: 1 });
const coalTop = stencil('COAL', 'naughty list', 0x232427, 0x8a8f96);
const crateSide = stencil('🐴 PONY', 'THIS SIDE UP', 0x9c7a4b, 0x3a2512);
const crateTop = stencil('LIVE PONY', 'DO NOT STACK', 0x9c7a4b, 0x3a2512);
const plainLabels = (() => {
  const [c, x] = drawing(256);
  x.fillStyle = '#b98a5c'; x.fillRect(0, 0, 256, 256);
  x.fillStyle = '#ffffff'; x.fillRect(36, 48, 184, 160);
  x.fillStyle = '#18212b';
  for (let i = 0; i < 26; i++) x.fillRect(52 + i * 6, 120, (i * 7) % 3 + 2, 60);
  return mat(0xffffff, { map: new THREE.CanvasTexture(c), roughness: 0.9 });
})();

// Sort plan outside a shift: each chute serves one route; the label's postcode decides the route
export const ROUTES = Object.freeze({
  A: Object.freeze({ code: 'NL-N', hub: 'North hub', places: [['1012', 'Amsterdam'], ['9711', 'Groningen'], ['8911', 'Leeuwarden'], ['8011', 'Zwolle'], ['7511', 'Enschede']] }),
  B: Object.freeze({ code: 'NL-S', hub: 'South hub', places: [['5611', 'Eindhoven'], ['6211', 'Maastricht'], ['4811', 'Breda'], ['5038', 'Tilburg'], ['3011', 'Rotterdam']] }),
});
/**
 * @param {'A' | 'B'} dest
 * @param {Spec | null} spec
 * @returns {Label}
 */
function makeLabel(dest, spec) {
  // SSCC-18 with GS1 mod-10 check digit
  let d = '3' + '8712345' + String(Math.floor(Math.random() * 1e9)).padStart(9, '0');
  let sum = 0;
  for (let i = 0; i < 17; i++) sum += +d[16 - i] * (i % 2 === 0 ? 3 : 1);
  d += (10 - sum % 10) % 10;
  const [pc, city] = spec ? ['', spec.city + ', ' + spec.country] : pick(ROUTES[dest].places);
  const letters = 'ABCDEGHJKLMNPRSTVWXZ';
  const r = Math.random();
  return {
    sscc: '(00) ' + d[0] + ' ' + d.slice(1, 8) + ' ' + d.slice(8, 17) + ' ' + d[17],
    postcode: spec ? '' : pc + ' ' + pick(letters) + pick(letters),
    city,
    service: spec ? (spec.kind === 'pony' ? 'Live animal' : spec.kind === 'coal' ? 'Naughty list' : r < 0.7 ? 'Christmas Eve' : 'Christmas Eve · Priority')
      : r < 0.62 ? 'Standard' : r < 0.9 ? 'Express' : 'Same day',
    fragile: spec ? spec.kind === 'pony' || Math.random() < 0.12 : Math.random() < 0.12,
  };
}

/**
 * Creates a parcel object and its mesh; the caller adds the mesh to the scene and,
 * once the parcel is in the system, calls addParcel. With a spec it is one of the game's
 * presents (or coal, or a pony) and goes to the sleigh that serves its region.
 * @param {DestChoice} choice
 * @param {Spec | null} [spec]
 * @returns {Parcel}
 */
export function newParcel(choice, spec = null) {
  /** @type {'A' | 'B'} */
  const dest = spec ? sleighFor(spec.region).sleigh : choice === 'R' ? (Math.random() < 0.5 ? 'A' : 'B') : choice;
  const kind = spec ? spec.kind : 'present';
  let l = rand(0.3, 0.55), w = rand(0.25, 0.5), h = rand(0.15, 0.4);
  /** @type {THREE.Material[]} */
  let faces;
  /** @type {typeof papers[number] | null} */
  let paper = null;
  let kg = l * w * h * rand(70, 260) + 0.15; // contents density + packaging
  if (kind === 'coal') {
    l = rand(0.32, 0.4); w = rand(0.26, 0.32); h = rand(0.2, 0.26);
    faces = [coalSide, coalSide, coalTop, coalSide, coalSide, coalSide];
    kg = rand(18, 26);
  } else if (kind === 'pony') {
    l = 0.8; w = 0.62; h = 0.72;
    faces = [crateSide, crateSide, crateTop, crateSide, crateSide, crateSide];
    kg = rand(160, 210);
  } else if (spec) {
    paper = spec.express ? expressPaper : papers[Math.floor(Math.random() * papers.length)];
    faces = [paper.side, paper.side, paper.top, paper.side, paper.side, paper.side];
  } else {
    const side = cardboard[Math.floor(Math.random() * cardboard.length)];
    faces = [side, side, plainLabels, side, side, side];
  }
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(l, h, w), faces);
  mesh.castShadow = true; mesh.receiveShadow = true;
  if (paper) {
    const b = bow(paper.ribbon, Math.min(l, w) * 2.2);
    b.position.y = h / 2;
    b.userData.bow = true; // the surprise (js/surprise.js) lifts it off with the lid
    mesh.add(b);
  }
  // Parcels sit on the belt pre-rotated to the loop's heading at the induction point,
  // so they land square on the tray. e = footprint length along the belt direction.
  const e = l * Math.abs(Math.cos(INDUCT_ANGLE)) + w * Math.abs(Math.sin(INDUCT_ANGLE));
  /** @type {Parcel} */
  const p = { id: ++parcelSeq, dest, kind, spec, noRead: false, coded: null, missed: false,
    l, w, h, e, mesh, state: 'belt', t: 0, recirc: 0, label: makeLabel(dest, spec), kg,
    carrier: null, weighed: null, scanned: null, measured: null };
  mesh.userData.parcel = p;
  return p;
}

/** @param {Parcel} p */
export function addParcel(p) {
  parcels.push(p);
}

// Takes a collected parcel out of the scene and the list
/** @param {Parcel} p */
export function removeParcel(p) {
  p.mesh.parent?.remove(p.mesh); // usually the scene; a sleigh for presents that flew off on board
  p.mesh.geometry.dispose();
  p.state = 'collected';
  parcels.splice(parcels.indexOf(p), 1);
}

// A snapshot of every parcel in the system; safe to iterate while parcels are added or removed
export const allParcels = () => parcels.slice();
