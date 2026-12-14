// The loop: frame, tilting trays, outfeed chutes and bins, and parcels from the tray onwards.
// Trays, chutes and the sort counters are private; the infeed and the UI use the functions below.
import * as THREE from 'three';
import { L, R, P, BACK0, N, PITCH, TRAY_Y, TRAY_L, TRAY_W, K_DAMP, CAP, CH, COL, S_REJECT, mod, rand, smooth, pathAt, crossed } from './layout.js';
import { scene, mat, M, box, drawing, bulb } from './scene.js';
import { settings } from './state.js';
import { removeParcel } from './parcels.js';
import { burst } from './fx.js';

/** @typedef {import('./parcels.js').Parcel} Parcel */
/** @typedef {import('./parcels.js').Dest} Dest */
/**
 * A tray on the loop. Other modules get these as handles (parcel.carrier) and may read i, x, z and yaw.
 * @typedef {object} Carrier
 * @property {number} i index, 0-based (the UI shows i + 1)
 * @property {number} x
 * @property {number} z
 * @property {number} yaw
 * @property {number} s distance along the loop now
 * @property {number} prevS distance along the loop before the last step
 * @property {THREE.Group} g
 * @property {THREE.Group} pivot tilts the tray to discharge
 * @property {Parcel | null} parcel riding on it
 * @property {Parcel | null} reserved merging onto it
 * @property {number} tiltT time into the tilt animation, -1 when level
 */
/**
 * A parcel in a chute: sliding down (side = across the chute from its centre, u = distance down
 * from the loop), then landing in a bin slot (landed 0 → 1), then being taken away (gone 0 → 1)
 * @typedef {{ p: Parcel, side: number, vSide: number, u: number, vu: number, landed: number, gone: number,
 *   from: Spot, to: Spot }} InChute
 * @typedef {{ side: number, y: number, u: number }} Spot
 */
/**
 * @typedef {object} Chute
 * @property {Dest} key
 * @property {number} s loop position of the chute
 * @property {import('./layout.js').PathPoint} p
 * @property {{ x: number, z: number, m: InChute | null }[]} slots bin positions
 * @property {number} count parcels assigned: sliding or in the bin
 * @property {boolean} open
 * @property {boolean} autoClear parcels are taken away as soon as they land (the dump chute)
 * @property {THREE.MeshBasicMaterial} lampMat
 * @property {{ draw: (title: string, sub: string) => void }} sign
 * @property {Sleigh | null} sleigh
 * @property {THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial> | null} plate FULL / AWAY / CLOSED above the sign (sleigh chutes only)
 */
/**
 * A sleigh and its team. mode: home at the chute · leaving: presents hop on, the team runs, takes
 * off and flies away (t counts up) · away: out of sight · returning: glides back in and lands
 * @typedef {object} Sleigh
 * @property {THREE.Group} g sleigh, reindeer and the presents on board, in the chute's coordinates
 * @property {'home' | 'leaving' | 'away' | 'returning'} mode
 * @property {number} t time in this mode
 * @property {number} away seconds from take-off until it is home again
 * @property {Parcel[]} load presents on board while it leaves
 * @property {{ base: number, y: number }[]} hops where each present sat, for its hop on board
 * @property {{ legs: THREE.Object3D[], knees: THREE.Object3D[], heads: THREE.Object3D[] }} team the reindeer's moving parts
 */
/** @typedef {'open' | 'full' | 'closed'} ChuteStatus */

// ---------- Loop frame ----------
/**
 * @template {THREE.Path} T
 * @param {number} r
 * @param {T} path
 */
function stadium(r, path) {
  path.moveTo(-L / 2, -r);
  path.lineTo(L / 2, -r);
  path.absarc(L / 2, 0, r, -Math.PI / 2, Math.PI / 2, false);
  path.lineTo(-L / 2, r);
  path.absarc(-L / 2, 0, r, Math.PI / 2, Math.PI * 1.5, false);
  return path;
}
/**
 * @param {number} rIn
 * @param {number} rOut
 * @param {number} depth
 * @param {THREE.Material} material
 * @param {number} y
 */
function ring(rIn, rOut, depth, material, y) {
  const shape = stadium(rOut, new THREE.Shape());
  shape.holes.push(stadium(rIn, new THREE.Path()));
  const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 48 });
  g.rotateX(-Math.PI / 2);
  const m = new THREE.Mesh(g, material);
  m.position.y = y;
  m.castShadow = true; m.receiveShadow = true;
  scene.add(m);
  return m;
}
const FRAME_Y = TRAY_Y - 0.55;
ring(R - 0.42, R + 0.42, 0.22, M.frame, FRAME_Y);
ring(R + 0.42, R + 0.47, 0.22, M.yellow, FRAME_Y);
const tmp = pathAt(0);
for (let k = 0; k < 18; k++) {
  pathAt(k * P / 18, tmp);
  for (const off of [-0.3, 0.3]) {
    box(0.12, FRAME_Y, 0.12, M.steel, tmp.x + tmp.ox * off, FRAME_Y / 2, tmp.z + tmp.oz * off);
  }
}

// String lights along the outside of the frame
for (let k = 0; k < 64; k++) {
  pathAt(k * P / 64, tmp);
  bulb(k, tmp.x + tmp.ox * 0.5, FRAME_Y + 0.14 + (k % 2) * 0.05, tmp.z + tmp.oz * 0.5);
}

// ---------- Carriers ----------
// A carrier is also a handle other modules hold (parcel.carrier); they may read i, x, z and yaw.
/** @type {Carrier[]} */
const carriers = [];
const baseGeo = new THREE.BoxGeometry(0.6, 0.3, 0.5);
const trayGeo = new THREE.BoxGeometry(TRAY_L, 0.05, TRAY_W);
for (let i = 0; i < N; i++) {
  const g = new THREE.Group();
  const base = new THREE.Mesh(baseGeo, M.base);
  base.position.y = TRAY_Y - 0.2;
  base.castShadow = true;
  g.add(base);
  const pivot = new THREE.Group();
  pivot.position.y = TRAY_Y - 0.025;
  const tray = new THREE.Mesh(trayGeo, i === 0 ? M.trayHome : M.tray);
  tray.castShadow = true; tray.receiveShadow = true;
  pivot.add(tray);
  g.add(pivot);
  scene.add(g);
  carriers.push({ i, g, pivot, s: i * PITCH, prevS: i * PITCH, x: 0, z: 0, yaw: 0, parcel: null, reserved: null, tiltT: -1 });
}

// ---------- Chutes ----------
/** Where a sleigh's pivot sits in its chute's coordinates: between the sleigh and its reindeer */
const SLEIGH_HOME = new THREE.Vector3(0, 0, CH.z0 + CH.Lc + CH.binD + 0.6);
/**
 * A chute's sign: where it goes now and when it leaves, redrawn when the route changes
 * @param {number} color
 */
function signTexture(color) {
  const [c, x] = drawing(256);
  const tex = new THREE.CanvasTexture(c);
  /** @param {string} title @param {string} sub */
  const draw = (title, sub) => {
    x.fillStyle = '#' + color.toString(16).padStart(6, '0'); x.fillRect(0, 0, 256, 256);
    x.fillStyle = '#ffffff'; x.textAlign = 'center'; x.textBaseline = 'middle';
    const words = title.toUpperCase().split(' & ');
    x.font = 'bold 62px "Barlow Condensed", "Arial Narrow", sans-serif';
    if (words.length > 1) { x.fillText(words[0] + ' &', 128, 70, 236); x.fillText(words[1], 128, 132, 236); }
    else x.fillText(words[0], 128, 100, 236);
    x.font = '600 34px "Barlow Condensed", "Arial Narrow", sans-serif'; x.fillText(sub, 128, 205, 236);
    tex.needsUpdate = true;
  };
  return { tex, draw };
}

/** @param {string} text @param {string} bg @param {string} fg */
function plateTexture(text, bg, fg) {
  const [c, x] = drawing(256, 92);
  x.fillStyle = bg; x.beginPath(); x.roundRect(2, 2, 252, 88, 14); x.fill();
  x.fillStyle = fg; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.font = 'bold 66px "Barlow Condensed", "Arial Narrow", sans-serif'; x.fillText(text, 128, 50, 236);
  return new THREE.CanvasTexture(c);
}
const PLATES = { full: plateTexture('FULL', '#f2b705', '#1a2330'), away: plateTexture('AWAY', '#c0392b', '#ffffff'), closed: plateTexture('CLOSED', '#c0392b', '#ffffff') };

/**
 * A reindeer facing +z with its hooves at y = 0; the lead one gets a glowing red nose
 * @param {THREE.Object3D} parent
 * @param {number} z
 * @param {boolean} rudolph
 * @param {Sleigh['team']} team collects the legs and head, which move
 */
function reindeer(parent, z, rudolph, team) {
  // A rounded wooden-toy reindeer: body, belly, curved neck, a head with snout, eyes and ears,
  // branched antlers, a red collar with a gold bell, and legs with a knee so the gallop bends
  const g = new THREE.Group();
  g.position.z = z;
  parent.add(g);
  const fur = mat(0x8a5634, { roughness: 0.85 }), light = mat(0xe6d3b3, { roughness: 0.9 }), muzzle = mat(0xb98a5e, { roughness: 0.85 });
  const dark = mat(0x2e1c10, { roughness: 0.6 }), antler = mat(0xdcc08a, { roughness: 0.6 });
  const red = mat(0xc4202f, { roughness: 0.5 }), gold = mat(COL.gold, { roughness: 0.3, metalness: 0.6 });
  /** @param {THREE.Material} m @param {number} r @param {[number, number, number]} scale @param {[number, number, number]} at @param {THREE.Object3D} into */
  const blob = (m, r, scale, at, into) => {
    const b = new THREE.Mesh(new THREE.SphereGeometry(r, 18, 14), m);
    b.scale.set(...scale); b.position.set(...at); b.castShadow = true;
    into.add(b);
    return b;
  };
  blob(fur, 1, [0.2, 0.19, 0.36], [0, 0.68, 0], g);           // body
  blob(light, 1, [0.15, 0.1, 0.27], [0, 0.6, 0.02], g);       // belly
  blob(light, 1, [0.06, 0.07, 0.05], [0, 0.78, -0.36], g);    // white tail
  // Neck: a tapered cylinder leaning forward, with the collar and its bell
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.11, 0.38, 14), fur);
  neck.position.set(0, 0.88, 0.27); neck.rotation.x = 0.55; neck.castShadow = true;
  g.add(neck);
  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.105, 0.025, 8, 20), red);
  collar.position.set(0, 0.8, 0.22); collar.rotation.x = Math.PI / 2 + 0.55;
  g.add(collar);
  blob(gold, 0.04, [1, 1, 1], [0, 0.71, 0.29], g);            // bell
  // Head (a group, so it can bob as one)
  const head = new THREE.Group();
  head.position.set(0, 1.04, 0.42);
  head.userData.baseY = head.position.y;
  g.add(head);
  blob(fur, 1, [0.11, 0.11, 0.14], [0, 0, 0], head);
  blob(muzzle, 1, [0.075, 0.068, 0.1], [0, -0.035, 0.12], head);
  for (const sx of [-1, 1]) {
    blob(dark, 0.02, [1, 1, 1], [sx * 0.07, 0.03, 0.08], head);  // eyes
    const ear = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.12, 8), fur);
    ear.position.set(sx * 0.1, 0.06, -0.03); ear.rotation.z = sx * -1.2;
    head.add(ear);
    // Antlers: a curved main beam going up, out and back, with two tines pointing forward
    /** @param {number[][]} pts @param {number} r */
    const tube = (pts, r) => {
      const curve = new THREE.CatmullRomCurve3(pts.map(([x, y, zz]) => new THREE.Vector3(sx * x, y, zz)));
      const m = new THREE.Mesh(new THREE.TubeGeometry(curve, 16, r, 6, false), antler);
      m.castShadow = true;
      head.add(m);
    };
    tube([[0.05, 0.08, -0.02], [0.1, 0.2, -0.06], [0.17, 0.3, -0.1], [0.22, 0.42, -0.08]], 0.018);
    tube([[0.11, 0.21, -0.06], [0.11, 0.29, 0.02]], 0.013);
    tube([[0.18, 0.32, -0.1], [0.2, 0.41, -0.02]], 0.012);
  }
  const nose = new THREE.Mesh(new THREE.SphereGeometry(rudolph ? 0.04 : 0.028, 12, 10),
    rudolph ? new THREE.MeshBasicMaterial({ color: 0xff2a2a }) : dark);
  nose.position.set(0, -0.02, 0.22);
  head.add(nose);
  if (rudolph) bulb(0, 0, -0.02, 0.22, head); // and it twinkles
  team.heads.push(head);
  // Legs: a hip with the upper leg, a knee with the lower leg and the hoof; both bend in the gallop
  for (const x of [-0.1, 0.1]) for (const lz of [-0.22, 0.22]) {
    const hip = new THREE.Group();
    hip.position.set(x, 0.58, lz);
    g.add(hip);
    const upper = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.032, 0.3, 8), fur);
    upper.position.y = -0.15; upper.castShadow = true;
    hip.add(upper);
    const knee = new THREE.Group();
    knee.position.y = -0.3;
    hip.add(knee);
    const lower = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.024, 0.25, 8), fur);
    lower.position.y = -0.125; lower.castShadow = true;
    knee.add(lower);
    const hoof = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.034, 0.04, 8), dark);
    hoof.position.y = -0.26;
    knee.add(hoof);
    team.legs.push(hip);
    team.knees.push(knee);
  }
}

/**
 * A sleigh around a chute's bin, in the chute's own coordinates, with two reindeer in front
 * (away from the loop). The whole team flies off when the sleigh is dispatched.
 * @param {THREE.Group} parent
 * @param {number} color
 */
function makeSleigh(parent, color) {
  // g turns around the middle of the team (between sleigh and reindeer); its parts sit in a group
  // (parts), shifted back so they keep their place in the chute's coordinates
  const g = new THREE.Group();
  g.position.copy(SLEIGH_HOME);
  parent.add(g);
  const parts = new THREE.Group();
  parts.position.z = -SLEIGH_HOME.z;
  g.add(parts);
  const body = mat(color, { roughness: 0.35, metalness: 0.2, side: THREE.DoubleSide });
  const gold = mat(COL.gold, { roughness: 0.3, metalness: 0.7 });
  const z0 = CH.z0 + CH.Lc - 0.05, z1 = CH.z0 + CH.Lc + CH.binD + 0.1, y = CH.tableY;
  // Side profile (z along the sleigh, y up): a high seat back near the loop, a scroll at the front
  const prof = new THREE.Shape();
  prof.moveTo(z0, y - 0.12);
  prof.lineTo(z1, y - 0.12);
  prof.bezierCurveTo(z1 + 0.35, y - 0.1, z1 + 0.5, y + 0.45, z1 + 0.25, y + 0.62);
  prof.bezierCurveTo(z1 + 0.1, y + 0.7, z1 - 0.05, y + 0.5, z1 + 0.1, y + 0.42);
  prof.bezierCurveTo(z1 - 0.1, y + 0.3, z1 - 0.3, y + 0.28, z1 - 0.6, y + 0.28);
  prof.lineTo(z0 + 0.45, y + 0.28);
  prof.bezierCurveTo(z0 + 0.2, y + 0.3, z0 + 0.12, y + 0.55, z0 + 0.02, y + 0.78);
  prof.lineTo(z0 - 0.1, y + 0.78);
  prof.lineTo(z0 - 0.1, y - 0.12);
  const sideGeo = new THREE.ExtrudeGeometry(prof, { depth: 0.06, bevelEnabled: false, curveSegments: 12 });
  sideGeo.rotateY(-Math.PI / 2); // shape x → along the sleigh (z), extrusion → across it
  for (const sx of [-1, 1]) {
    const side = new THREE.Mesh(sideGeo, body);
    side.position.x = sx * (CH.W / 2 + 0.07) + 0.03;
    side.castShadow = true;
    parts.add(side);
    box(0.08, 0.04, z1 - z0 - 0.5, gold, sx * (CH.W / 2 + 0.07), y + 0.3, (z0 + z1) / 2, parts);
    // Runner with a curl at the front
    box(0.05, 0.05, z1 - z0 + 0.4, gold, sx * (CH.W / 2 - 0.15), 0.05, (z0 + z1) / 2 + 0.2, parts);
    const curl = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.025, 8, 16, Math.PI), gold);
    curl.position.set(sx * (CH.W / 2 - 0.15), 0.25, z1 + 0.4);
    curl.rotation.y = Math.PI / 2;
    parts.add(curl);
  }
  // Its own floor, tucked inside the bin table while at the chute, so the presents ride on
  // something once it flies; with struts down to the runners
  // The floor lies on top of the chute's table (so you see the sleigh, not the table, under the presents)
  box(CH.W + 0.14, 0.03, z1 - z0, body, 0, y + 0.008, (z0 + z1) / 2, parts);
  box(CH.W + 0.18, 0.03, z1 - z0 + 0.04, gold, 0, y - 0.02, (z0 + z1) / 2, parts);
  for (const sx of [-1, 1]) for (const z of [z0 + 0.35, (z0 + z1) / 2, z1 - 0.35]) {
    box(0.04, y - 0.12, 0.04, gold, sx * (CH.W / 2 - 0.15), 0.05 + (y - 0.12) / 2, z, parts);
  }
  // Dashboard across the front
  box(CH.W + 0.2, 0.42, 0.05, body, 0, y + 0.08, z1, parts);
  // Reins to a team of two
  const reins = mat(COL.gold, { roughness: 0.5 });
  // Along the reindeer's flanks, not through them
  box(0.02, 0.02, 2.2, reins, -0.25, 0.8, z1 + 1.3, parts);
  box(0.02, 0.02, 2.2, reins, 0.25, 0.8, z1 + 1.3, parts);
  /** @type {Sleigh['team']} */
  const team = { legs: [], knees: [], heads: [] };
  reindeer(parts, z1 + 1.1, false, team);
  reindeer(parts, z1 + 2.0, true, team);
  /** @type {Sleigh} */
  const sl = { g, mode: 'home', t: 0, away: 0, load: [], hops: [], team };
  return sl;
}

/**
 * @param {Dest} key
 * @param {number} s
 * @param {boolean} [sleigh] build a sleigh round the bin; without one it is the dump chute, which clears itself
 * @returns {Chute}
 */
function makeChute(key, s, sleigh = true) {
  const p = pathAt(s);
  const g = new THREE.Group();
  g.position.set(p.x, 0, p.z);
  g.rotation.y = p.yaw;
  scene.add(g);
  const len = CH.Lc / Math.cos(CH.slope);
  const midY = CH.y0 - (CH.Lc / 2) * Math.tan(CH.slope);
  const slide = box(CH.W, 0.04, len, M.slide, 0, midY - 0.02, CH.z0 + CH.Lc / 2, g);
  slide.rotation.x = CH.slope;
  for (const sx of [-1, 1]) {
    const wall = box(0.04, 0.4, len, M.steel, sx * CH.W / 2, midY + 0.16, CH.z0 + CH.Lc / 2, g);
    wall.rotation.x = CH.slope;
    // The dump chute's bin has walls; at a sleigh chute the sleigh's own sides hold the presents, and
    // the table is a bare platform the sleigh parks on and takes off from
    if (!sleigh) box(0.04, 0.3, CH.binD, M.steel, sx * CH.W / 2, CH.tableY + 0.12, CH.z0 + CH.Lc + CH.binD / 2, g);
  }
  box(CH.W, 0.06, 0.08, mat(COL[key]), 0, CH.y0 - 0.03, CH.z0, g);
  const zEnd = CH.z0 + CH.Lc + CH.binD;
  box(CH.W, 0.06, CH.binD, M.table, 0, CH.tableY - 0.03, CH.z0 + CH.Lc + CH.binD / 2, g);
  if (!sleigh) box(CH.W + 0.04, 0.3, 0.04, M.steel, 0, CH.tableY + 0.12, zEnd, g);
  for (const sx of [-1, 1]) for (const z of [CH.z0 + CH.Lc + 0.1, zEnd - 0.1]) box(0.08, CH.tableY - 0.06, 0.08, M.steel, sx * (CH.W / 2 - 0.1), (CH.tableY - 0.06) / 2, z, g);
  // Sign post with status lamp
  const postX = CH.W / 2 + 0.25;
  box(0.08, 2.4, 0.08, M.frame, postX, 1.2, zEnd - 0.1, g);
  const st = signTexture(COL[key]);
  st.draw(sleigh ? '' : 'Dump chute', sleigh ? '' : 'naughty list');
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(0.85, 0.85), new THREE.MeshBasicMaterial({ map: st.tex }));
  // Sleigh signs face the loop; the dump chute is on the near side, so its sign faces out
  sign.position.set(postX, 2.0, zEnd + (sleigh ? -0.15 : 0.05));
  sign.rotation.y = sleigh ? Math.PI : 0;
  g.add(sign);
  const lampMat = new THREE.MeshBasicMaterial({ color: 0x2e8b57 });
  const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.11, 20, 14), lampMat);
  lamp.position.set(postX, 2.52, zEnd - 0.1);
  g.add(lamp);

  // A status plate above the lamp: FULL blinks yellow, AWAY / CLOSED in red (see updatePlates)
  /** @type {Chute['plate']} */
  let plate = null;
  if (sleigh) {
    plate = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 0.65), new THREE.MeshBasicMaterial({ map: PLATES.full, transparent: true }));
    plate.position.set(postX, 3.15, zEnd - 0.15);
    plate.rotation.y = Math.PI;
    plate.visible = false;
    g.add(plate);
  }

  /** @type {Chute['slots']} */
  const slots = [];
  for (const z of [0.35, 0.9, 1.45]) for (const x of [-0.58, 0, 0.58]) slots.push({ x, z: CH.z0 + CH.Lc + z, m: null });
  return { key, s, p, slots, count: 0, open: true, autoClear: !sleigh, lampMat, sign: st, sleigh: sleigh ? makeSleigh(g, COL[key]) : null, plate };
}
/** @type {Record<Dest, Chute>} */
const chutes = { A: makeChute('A', BACK0 + 3.5), B: makeChute('B', BACK0 + 8), X: makeChute('X', S_REJECT, false) };
/** @type {InChute[]} */
const inChutes = [];
const stats = { A: 0, B: 0, X: 0, recirc: 0 };

/** @param {Chute} ch @returns {ChuteStatus} */
function chuteStatus(ch) {
  return !ch.open ? 'closed' : ch.count >= CAP ? 'full' : 'open';
}
/** The lamp on the sign post shows the chute's status @param {Chute} ch */
function showStatus(ch) {
  const status = chuteStatus(ch);
  ch.lampMat.color.setHex(status === 'open' ? 0x2e8b57 : status === 'full' ? 0xf2b705 : 0xc0392b);
}

// ---------- Public ----------
/**
 * A snapshot of a chute: status, whether it is open, parcels assigned to it (sliding or
 * in the bin), the destinations of the parcels that have landed in the bin, and how many are
 * still on their way down
 * @param {Dest} key
 * @returns {{ status: ChuteStatus, open: boolean, count: number, bin: Dest[], sliding: number }}
 */
export function chuteInfo(key) {
  const ch = chutes[key];
  const bin = ch.slots.flatMap(s => s.m && s.m.landed >= 1 ? [s.m.p.dest] : []);
  return { status: chuteStatus(ch), open: ch.open, count: ch.count, bin, sliding: ch.count - bin.length };
}

/**
 * Takes the parcels that have landed in a chute's bin away and returns them (a sleigh leaving)
 * @param {Dest} key
 * @returns {Parcel[]}
 */
export function takeBin(key) {
  const ch = chutes[key], sl = ch.sleigh, board = !!sl && sl.mode === 'home';
  /** @type {Parcel[]} */
  const out = [];
  for (const s of ch.slots) {
    const m = s.m;
    if (!m || m.landed < 1) continue;
    m.p.state = 'removing';
    out.push(m.p);
    s.m = null;
    if (board && sl) {
      // On board: the present leaves the chute's care and rides in the sleigh
      inChutes.splice(inChutes.indexOf(m), 1);
      sl.g.updateWorldMatrix(true, false);
      sl.g.attach(m.p.mesh);
      sl.load.push(m.p);
      sl.hops.push({ base: m.p.mesh.position.y, y: 0 });
    }
  }
  ch.count -= out.length;
  showStatus(ch);
  return out;
}

/**
 * The chute's sleigh flies off and comes back empty after away seconds
 * @param {Dest} key
 * @param {number} away
 */
export function launchSleigh(key, away) {
  const sl = chutes[key].sleigh;
  if (!sl) return;
  sl.mode = 'leaving'; sl.t = 0; sl.away = away;
  burst(sl.g.getWorldPosition(new THREE.Vector3()).setY(1.2), [COL.gold, 0xffffff, COL[key]], 50, 2.5, 1.5);
}

/** The group of a chute's sleigh (and its reindeer), to put things on it @param {'A' | 'B'} key */
export const sleighGroup = key => /** @type {THREE.Object3D} */ ((/** @type {Sleigh} */ (chutes[key].sleigh)).g.children[0]);
/** Where a chute's sleigh stands, in world coordinates (floating points start here) @param {Dest} key */
export function sleighSpot(key) {
  const ch = chutes[key];
  return new THREE.Vector3(ch.p.x + ch.p.ox * (CH.z0 + CH.Lc + CH.binD / 2), 1.6, ch.p.z + ch.p.oz * (CH.z0 + CH.Lc + CH.binD / 2));
}
/** The parcels that have landed in a chute's bin, in slot order @param {Dest} key @returns {Parcel[]} */
export const binParcels = key => chutes[key].slots.flatMap(s => s.m && s.m.landed >= 1 ? [s.m.p] : []);

/** Redraws a chute's sign: what it serves now @param {Dest} key @param {string} title @param {string} sub */
export function setChuteSign(key, title, sub) {
  chutes[key].sign.draw(title, sub);
}

/**
 * A tray for a jam: any empty one on the loop, so you never know where to look (the whole loop is
 * in view; one at the far end is a harder throw)
 * @returns {Carrier | null}
 */
export function jamTray() {
  const free = carriers.filter(c => c.tiltT < 0 && !c.parcel && !c.reserved);
  const pool = free.length ? free : carriers;
  return pool[Math.floor(Math.random() * pool.length)] || null;
}

/** @type {((p: Parcel, why: 'full' | 'closed') => void)[]} */
const refusedListeners = [];
/** Calls fn when a chute turns a present away (full, or closed while its sleigh is away) and it goes round again @param {(p: Parcel, why: 'full' | 'closed') => void} fn */
export function onRefused(fn) { refusedListeners.push(fn); }

let plateT = 0;
/** The status plates: FULL blinks, AWAY while the sleigh is out, CLOSED when its route is over @param {number} dt */
function updatePlates(dt) {
  plateT += dt;
  for (const ch of Object.values(chutes)) {
    const plate = ch.plate;
    if (!plate) continue;
    const st = chuteStatus(ch), out = !!ch.sleigh && ch.sleigh.mode !== 'home';
    const tex = st === 'full' ? PLATES.full : st === 'closed' ? (out ? PLATES.away : PLATES.closed) : null;
    plate.visible = !!tex && (st !== 'full' || plateT % 0.8 < 0.55);
    if (tex && plate.material.map !== tex) { plate.material.map = tex; plate.material.needsUpdate = true; }
  }
}

/** @param {Dest} key @param {boolean} open */
export function setChuteOpen(key, open) {
  chutes[key].open = open;
  showStatus(chutes[key]);
}

/**
 * Takes the parcels that have landed in a chute's bin away; returns how many were removed
 * @param {Dest} key
 */
export function emptyChute(key) {
  return takeBin(key).length;
}

// Sorted per chute and recirculations so far (a copy)
export const sortStats = () => ({ ...stats });

/**
 * The tray that passed loop position s during the last step, if it is free to take a parcel
 * @param {number} s
 */
export function freeTrayAt(s) {
  const c = carriers.find(c => crossed(c.prevS, c.s, s));
  return c && !c.parcel && !c.reserved && c.tiltT < 0 ? c : null;
}
/**
 * A parcel starts merging onto tray c; nothing else may take it meanwhile
 * @param {Carrier} c
 * @param {Parcel} p
 */
export function reserveTray(c, p) {
  c.reserved = p;
}
/**
 * The merging parcel has come to rest on tray c
 * @param {Carrier} c
 * @param {Parcel} p
 */
export function loadTray(c, p) {
  p.state = 'carrier';
  p.carrier = c;
  c.parcel = p;
  c.reserved = null;
}

// ---------- Motion ----------
let loopPos = 0;
const cp = pathAt(0);

/**
 * Moves the trays round the loop, runs tilt animations and tips parcels into their chute
 * @param {number} dt seconds
 */
export function moveCarriers(dt) {
  updatePlates(dt);
  const v = settings.speed * settings.loop;
  loopPos = mod(loopPos + v * dt);
  const lead = v / K_DAMP;
  for (const c of carriers) {
    c.prevS = c.s;
    c.s = mod(c.i * PITCH + loopPos);
    pathAt(c.s, cp);
    c.x = cp.x; c.z = cp.z; c.yaw = cp.yaw;
    c.g.position.set(cp.x, 0, cp.z);
    c.g.rotation.y = cp.yaw;
    if (c.tiltT >= 0) {
      c.tiltT += dt;
      const t = c.tiltT, max = 0.55;
      c.pivot.rotation.x = t < 0.18 ? max * t / 0.18 : t < 0.55 ? max : t < 1.05 ? max * (1 - (t - 0.55) / 0.5) : 0;
      if (t >= 1.05) c.tiltT = -1;
    }
    const p = c.parcel;
    if (p && p.state === 'carrier') {
      const ch = chutes[p.dest];
      if (crossed(c.prevS, c.s, ch.s - lead)) {
        if (ch.open && ch.count < CAP && !p.noRead) {
          p.state = 'chute'; p.carrier = null;
          const at = { side: mod(c.s - ch.s + P / 2) - P / 2, y: 0, u: 0 };
          inChutes.push({ p, side: at.side, vSide: v, u: 0, vu: 0.8, landed: 0, gone: 0, from: at, to: at });
          ch.count++;
          showStatus(ch);
          c.parcel = null; c.tiltT = 0;
        } else {
          stats.recirc++;
          p.recirc++;
          if (!p.noRead) refusedListeners.forEach(fn => fn(p, ch.open ? 'full' : 'closed'));
        }
      }
    }
  }
}

/**
 * Places a parcel in a chute's own coordinates: side across it, u down it, at height y
 * @param {Parcel} p
 * @param {Chute} ch
 * @param {number} side
 * @param {number} y
 * @param {number} u
 * @param {number} tilt
 */
function chuteLocal(p, ch, side, y, u, tilt) {
  const c = ch.p;
  p.mesh.position.set(c.x + c.hx * side + c.ox * u, y, c.z + c.hz * side + c.oz * u);
  p.mesh.rotation.set(tilt, c.yaw, 0, 'YXZ');
}

/**
 * Parcels riding a tray, sliding down a chute, landing in a bin or being collected
 * @param {number} dt seconds
 */
export function updateSorterParcels(dt) {
  for (const c of carriers) {
    const p = c.parcel;
    if (!p) continue;
    p.mesh.position.set(c.x, TRAY_Y + p.h / 2, c.z);
    p.mesh.rotation.set(0, c.yaw, 0);
  }
  for (const m of inChutes.slice()) {
    const p = m.p, ch = chutes[p.dest];
    if (p.state === 'chute') {
      const onSlide = m.u > CH.z0;
      m.vu = Math.min(3.2, m.vu + (onSlide ? 2.6 : 3.2) * dt);
      m.u += m.vu * dt;
      m.vSide *= Math.exp(-K_DAMP * dt);
      m.side += m.vSide * dt;
      if (m.u > CH.z0 - 0.2) {
        const lim = CH.W / 2 - p.l / 2 - 0.03;
        if (Math.abs(m.side) > lim) { m.side = Math.sign(m.side) * lim; m.vSide *= -0.25; }
      }
      let y, tilt;
      if (m.u < CH.z0) {
        const f = m.u / CH.z0;
        y = TRAY_Y + p.h / 2 - f * 0.08; tilt = CH.slope * f;
      } else {
        y = CH.y0 - (m.u - CH.z0) * Math.tan(CH.slope) + p.h / 2 / Math.cos(CH.slope); tilt = CH.slope;
      }
      if (m.u >= CH.z0 + CH.Lc) {
        // count never exceeds the number of slots, so there is always a free one
        const slot = ch.slots.find(s => !s.m);
        if (!slot) throw new Error('No free bin slot in chute ' + ch.key);
        slot.m = m;
        p.state = 'bin';
        m.from = { side: m.side, y, u: m.u };
        m.to = { side: slot.x + rand(-0.04, 0.04), y: CH.tableY + p.h / 2, u: slot.z + rand(-0.04, 0.04) };
        stats[p.dest]++;
      }
      chuteLocal(p, ch, m.side, y, m.u, tilt);
    } else if (p.state === 'bin') {
      if (m.landed >= 1 && ch.autoClear) {
        const slot = ch.slots.find(s => s.m === m);
        if (slot) slot.m = null;
        ch.count--;
        p.state = 'removing';
        showStatus(ch);
      } else if (m.landed < 1) {
        m.landed = Math.min(1, m.landed + dt / 0.35);
        const k = 1 - Math.pow(1 - m.landed, 3);
        chuteLocal(p, ch,
          m.from.side + (m.to.side - m.from.side) * k,
          m.from.y + (m.to.y - m.from.y) * k,
          m.from.u + (m.to.u - m.from.u) * k,
          CH.slope * (1 - k));
      }
    } else if (p.state === 'removing') {
      m.gone += dt / 0.4;
      p.mesh.scale.setScalar(Math.max(0.001, 1 - m.gone));
      p.mesh.position.y += dt * 1.5;
      if (m.gone >= 1) { inChutes.splice(inChutes.indexOf(m), 1); removeParcel(p); }
    }
  }
  for (const ch of Object.values(chutes)) if (ch.sleigh) flySleigh(ch.sleigh, dt);
}

// ---------- Sleigh flights ----------
// Leaving: presents hop on (BOARD), the team runs forward (RUN), then the sleigh follows a curve
// up and away into the night (FLIGHT), shrinking to a twinkle. Returning: it glides in over the
// loop and lands with a bounce (LAND). All in the chute's coordinates: +z away from the loop.
const BOARD = 0.3, RUN = 0.7, FLIGHT = 3.0, LAND = 1.6;
const V = (/** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ z) => SLEIGH_HOME.clone().add(new THREE.Vector3(x, y, z));
const OUT = [V(0, 0, 0.6), V(0, 0.2, 4), V(4, 4.5, 9), V(12, 14, 9)];      // up and away, banking to one side
const IN = [V(-2, 14, -16), V(0, 8, -9), V(0, 2.6, -3.5), V(0, 0, 0)];     // high over the loop and down to its spot
/**
 * A point and the direction on a cubic Bézier curve
 * @param {THREE.Vector3[]} P
 * @param {number} u
 */
function bezier(P, u) {
  const a = 1 - u;
  const pos = P[0].clone().multiplyScalar(a * a * a).addScaledVector(P[1], 3 * a * a * u).addScaledVector(P[2], 3 * a * u * u).addScaledVector(P[3], u * u * u);
  const dir = P[1].clone().sub(P[0]).multiplyScalar(3 * a * a).addScaledVector(P[2].clone().sub(P[1]), 6 * a * u).addScaledVector(P[3].clone().sub(P[2]), 3 * u * u);
  return { pos, dir };
}
const trailPos = new THREE.Vector3();
let gallopT = 0;

/**
 * Puts the sleigh on a curve at u, facing along it; bank tilts it into the turn
 * @param {Sleigh} sl @param {THREE.Vector3[]} P @param {number} u @param {number} size
 */
function onCurve(sl, P, u, size) {
  const { pos, dir } = bezier(P, u);
  const ahead = bezier(P, Math.min(1, u + 0.02)).dir;
  const yaw = Math.atan2(dir.x, dir.z), yaw2 = Math.atan2(ahead.x, ahead.z);
  sl.g.position.copy(pos);
  /** @type {(v: number, m: number) => number} */
  const clamp = (v, m) => Math.max(-m, Math.min(m, v));
  // Gentle nose-up while climbing (nose-down while landing), and a lean into the turn. Both only
  // build up with height: near the ground a tilted sleigh would dip its back or side into the floor.
  const lift = Math.min(1, Math.max(0, (pos.y - SLEIGH_HOME.y) / 3));
  sl.g.rotation.set(clamp(-Math.atan2(dir.y, Math.hypot(dir.x, dir.z)) * 0.5, 0.5) * lift, yaw, clamp(-(yaw2 - yaw) * 20, 0.45) * lift, 'YXZ');
  sl.g.scale.setScalar(size);
}

/** The reindeer gallop: legs swing in pairs, heads bob @param {Sleigh} sl @param {number} amount 0 (still) to 1 */
function gallop(sl, amount) {
  // A gallop: hind legs (even i) and front legs (odd) half a stride apart, left and right a little
  // out of step; each knee folds back as its leg swings forward; the head bobs and nods
  const phase = (/** @type {number} */ i) => gallopT * 14 + (i % 2) * 2.2 + (i % 4 < 2 ? 0 : 0.35) + Math.floor(i / 4) * 0.9;
  sl.team.legs.forEach((leg, i) => { leg.rotation.x = Math.sin(phase(i)) * 0.6 * amount; });
  sl.team.knees.forEach((k, i) => { k.rotation.x = -(0.5 + 0.5 * Math.sin(phase(i) + 1.3)) * 0.9 * amount; });
  sl.team.heads.forEach((h, i) => {
    h.position.y = h.userData.baseY + Math.sin(gallopT * 14 + i) * 0.035 * amount;
    h.rotation.x = Math.sin(gallopT * 14 + i + 0.8) * 0.12 * amount;
  });
}

/** Snow kicked up at the runners @param {Sleigh} sl */
function snowPuff(sl) {
  burst(sl.g.getWorldPosition(trailPos).setY(0.15), [0xffffff, 0xdde8f5], 26, 1.4, 0.6);
}

/**
 * One step of a sleigh's flight
 * @param {Sleigh} sl
 * @param {number} dt
 */
function flySleigh(sl, dt) {
  if (sl.mode === 'home') return;
  gallopT += dt;
  sl.t += dt;
  if (sl.mode === 'leaving') {
    const t = sl.t;
    // Presents hop on board
    sl.load.forEach((p, i) => {
      const k = Math.min(1, Math.max(0, (t - i * 0.025) / BOARD));
      p.mesh.position.y = sl.hops[i].base + Math.sin(k * Math.PI) * 0.25;
    });
    if (t < BOARD) { gallop(sl, 0); return; }
    if (t < BOARD + RUN) {
      // Run-up along the ground, getting faster; snow at the start
      const k = (t - BOARD) / RUN;
      if (t - dt < BOARD) snowPuff(sl);
      sl.g.position.copy(SLEIGH_HOME).setZ(SLEIGH_HOME.z + 0.6 * k * k);
      gallop(sl, Math.min(1, k * 2));
      return;
    }
    const u = Math.min(1, (t - BOARD - RUN) / FLIGHT), e = smooth(u) * 0.6 + u * 0.4;
    onCurve(sl, OUT, e, 1 - 0.75 * e);
    gallop(sl, 1);
    if (u < 0.95) burst(sl.g.getWorldPosition(trailPos), [COL.gold, 0xffffff], 2, 0.4, 0);
    if (u >= 1) {
      // Gone into the night: one last twinkle, and the presents are delivered
      burst(sl.g.getWorldPosition(trailPos), [0xffffff, COL.gold], 24, 1.2, 0);
      for (const p of sl.load) removeParcel(p);
      sl.load = []; sl.hops = [];
      sl.g.visible = false;
      sl.mode = 'away'; sl.t = BOARD + RUN + FLIGHT;
    }
    return;
  }
  if (sl.mode === 'away') {
    if (sl.t >= sl.away - LAND) { sl.mode = 'returning'; sl.t = 0; sl.g.visible = true; }
    return;
  }
  // Returning: glide in, shrink no more, touch down with a bounce and a puff of snow
  const u = Math.min(1, sl.t / LAND), e = 1 - Math.pow(1 - u, 2.2);
  onCurve(sl, IN, e, 0.35 + 0.65 * Math.min(1, u * 1.6));
  if (u > 0.8) sl.g.position.y += Math.sin((u - 0.8) / 0.2 * Math.PI) * 0.15; // a little bounce on touchdown
  if (u < 0.9) burst(sl.g.getWorldPosition(trailPos), [COL.gold, 0xffffff], 2, 0.4, 0);
  gallop(sl, 1 - u);
  if (u >= 1) {
    snowPuff(sl);
    sl.g.position.copy(SLEIGH_HOME);
    sl.g.rotation.set(0, 0, 0);
    sl.g.scale.setScalar(1);
    gallop(sl, 0);
    sl.mode = 'home'; sl.t = 0;
  }
}
