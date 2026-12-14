// A snowball on a present: the lid pops off, a toy springs up with a puff of confetti, then ducks
// back in and the lid snaps shut, a little crooked and without its bow. That first hit is only for
// the eye. A present that has been opened is fragile: another hit breaks it (game.js sends it to
// the dump chute; here it turns into a battered, taped-up box).
import * as THREE from 'three';
import { burst, confetti } from './fx.js';
import { play } from './sfx.js';

/** @typedef {import('./parcels.js').Parcel} Parcel */

const LEN = 1.7; // seconds, start to lid shut
/** The first present opened (in a page visit) always fires a confetti firework, so everyone finds out it
 * exists; after that about one in this many does */
const FIREWORK_ODDS = 4;
let openedCount = 0;
const CONFETTI = [0xc4202f, 0xe8b830, 0x1e7a46, 0xffffff, 0x2a6fd6, 0xff6fb5, 0x9b5de5];

/** @param {number} c @param {object} [o] */
const m = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.6, ...o });
const inside = new THREE.MeshBasicMaterial({ color: 0x2a1c12 });
const sphere = new THREE.SphereGeometry(1, 14, 10);

/** @param {THREE.Group} g @param {THREE.Material} mat @param {number} r @param {number} x @param {number} y @param {number} z @param {[number, number, number]} [s] */
function ball(g, mat, r, x, y, z, s = [1, 1, 1]) {
  const b = new THREE.Mesh(sphere, mat);
  b.scale.set(r * s[0], r * s[1], r * s[2]);
  b.position.set(x, y, z);
  g.add(b);
}

/** The toys, each about 0.3 m tall with its feet at y = 0 */
const TOYS = [
  // A teddy bear
  () => {
    const g = new THREE.Group(), fur = m(0xa0703f), snout = m(0xe0c095), dark = m(0x1d140c);
    ball(g, fur, 0.09, 0, 0.09, 0, [1, 1.1, 0.9]);
    ball(g, fur, 0.07, 0, 0.23, 0);
    ball(g, snout, 0.03, 0, 0.215, 0.06);
    ball(g, dark, 0.012, 0, 0.225, 0.09);
    for (const s of [-1, 1]) {
      ball(g, fur, 0.028, s * 0.055, 0.29, -0.01);
      ball(g, dark, 0.01, s * 0.028, 0.25, 0.062);
      ball(g, fur, 0.032, s * 0.09, 0.12, 0.02, [1, 1.4, 1]);
    }
    return g;
  },
  // A rubber duck
  () => {
    const g = new THREE.Group(), yellow = m(0xffd21f, { roughness: 0.35 }), beak = m(0xff8a1f), dark = m(0x1d140c);
    ball(g, yellow, 0.1, 0, 0.08, 0, [1, 0.8, 1.2]);
    ball(g, yellow, 0.065, 0, 0.2, 0.05);
    ball(g, beak, 0.035, 0, 0.19, 0.11, [1, 0.45, 1.2]);
    for (const s of [-1, 1]) ball(g, dark, 0.011, s * 0.035, 0.22, 0.1);
    return g;
  },
  // A toy car
  () => {
    const g = new THREE.Group(), red = m(0xd62a2a, { roughness: 0.3 }), glass = m(0x9fd3ff, { roughness: 0.1 }), tyre = m(0x1b1b1b);
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.07, 0.26), red);
    body.position.y = 0.08;
    g.add(body);
    const cab = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.06, 0.12), glass);
    cab.position.set(0, 0.145, -0.02);
    g.add(cab);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.03, 12), tyre);
      wheel.rotation.z = Math.PI / 2;
      wheel.position.set(sx * 0.085, 0.035, sz * 0.085);
      g.add(wheel);
    }
    return g;
  },
];

/**
 * @typedef {{ p: Parcel, t: number, g: THREE.Group, lid: THREE.Group, toy: THREE.Group, cover: THREE.Mesh,
 *   bow: THREE.Object3D | null, spin: number, firework: boolean }} Opening
 */
/** @type {Opening[]} */
const open = [];

/** Presents that have been opened once (they keep a crooked lid and no bow) */
const opened = new WeakSet();
/** Can this be opened? Wrapped presents only (not coal, ponies or plain cartons), once each @param {Parcel} p */
export const canOpen = p => p.kind === 'present' && !!p.spec && p.state !== 'collected' && !opened.has(p) && !open.some(o => o.p === p);
/** Has this present been opened and closed again, so another hit would break it? @param {Parcel} p */
export const isOpened = p => opened.has(p) && !open.some(o => o.p === p) && !damaged.has(p);

/** Pops the present open; now and then with a firework (firework forces it, for checks) @param {Parcel} p @param {boolean} [firework] */
export function openPresent(p, firework = openedCount === 0 || Math.random() < 1 / FIREWORK_ODDS) {
  if (!canOpen(p)) return;
  openedCount++;
  opened.add(p);
  const mats = /** @type {THREE.Material[]} */ (p.mesh.material);
  const g = new THREE.Group();
  p.mesh.add(g);
  // The lid: a thin box in the present's own paper (top face on top), carrying the bow
  const lid = new THREE.Group();
  const lidBox = new THREE.Mesh(new THREE.BoxGeometry(p.l + 0.02, 0.05, p.w + 0.02), [mats[0], mats[1], mats[2], mats[0], mats[0], mats[0]]);
  lidBox.castShadow = true;
  lid.add(lidBox);
  lid.position.y = p.h / 2 + 0.02;
  g.add(lid);
  const bow = p.mesh.children.find(c => c.userData.bow) || null; // not the elf, if it rides on this one
  if (bow) { lid.add(bow); bow.position.set(0, 0.025, 0); }
  // The open box: a dark square just above the top face
  const cover = new THREE.Mesh(new THREE.PlaneGeometry(p.l * 0.92, p.w * 0.92), inside);
  cover.rotation.x = -Math.PI / 2;
  cover.position.y = p.h / 2 + 0.003;
  g.add(cover);
  // The toy, sized to the box, starting inside it
  const toy = TOYS[Math.floor(Math.random() * TOYS.length)]();
  toy.scale.setScalar(Math.max(0.8, Math.min(1.5, Math.min(p.l, p.w) / 0.28)));
  toy.position.y = p.h / 2 - 0.3;
  g.add(toy);
  open.push({ p, t: 0, g, lid, toy, cover, bow, spin: (Math.random() - 0.5) * 2, firework });
  const at = new THREE.Vector3();
  p.mesh.getWorldPosition(at);
  at.y += p.h / 2 + 0.1;
  confetti(at, CONFETTI, 40, 2);
}

const ease = (/** @type {number} */ k) => 1 - Math.pow(1 - Math.min(1, Math.max(0, k)), 3);

/** Lid up, toy up with a wobble, hold, toy down, lid shut @param {number} dt */
export function updateSurprises(dt) {
  updateTumbling(dt);
  for (const o of open.slice()) {
    const before = o.t;
    o.t += dt;
    const t = o.t, h = o.p.h;
    // Now and then a firework: a trail of sparks shoots up, then confetti bursts high above the present
    if (o.firework) {
      const at = new THREE.Vector3();
      o.p.mesh.getWorldPosition(at);
      if (before < 0.3 && t >= 0.3) { play('whistle'); burst(at.clone().setY(at.y + h / 2), [0xffe08a, 0xffffff], 18, 0.25, 6.5); }
      if (before < 0.85 && t >= 0.85) {
        play('bang');
        const sky = at.clone().setY(at.y + 3.6);
        confetti(sky, CONFETTI, 200, 6);
        burst(sky, [0xffffff, 0xffe08a], 40, 2.2, 0.2); // a flash of sparkle at the heart of it
      }
    }
    // Lid: pops up and tilts (0-0.25 s), hovers, comes down and shuts (1.25-1.55 s)
    const up = ease(t / 0.25) * (1 - ease((t - 1.25) / 0.3));
    o.lid.position.y = h / 2 + 0.02 + up * 0.62;
    o.lid.position.x = up * (o.spin < 0 ? -0.22 : 0.22); // flips aside, so the toy is in view
    o.lid.rotation.x = up * 0.5;
    o.lid.rotation.z = up * (o.spin < 0 ? 0.9 : -0.9);
    // Toy: springs up with a little overshoot (0.1-0.5 s), wobbles, ducks back in (0.95-1.25 s)
    const rise = t < 0.1 ? 0 : t < 0.5 ? ease((t - 0.1) / 0.4) * 1.12 : t < 0.65 ? 1.12 - 0.12 * ease((t - 0.5) / 0.15) : 1;
    const down = ease((t - 0.95) / 0.3);
    o.toy.position.y = h / 2 - 0.3 + 0.32 * rise * (1 - down);
    o.toy.rotation.y = Math.sin(t * 9) * 0.35 * (1 - down);
    o.cover.visible = t < 1.5;
    if (t >= LEN || o.p.state === 'collected') {
      // Closed again, but you can tell: the lid sits a little crooked and the bow is gone
      if (o.bow) o.bow.parent?.remove(o.bow);
      o.g.remove(o.toy); o.g.remove(o.cover);
      o.lid.position.set(0, h / 2 + 0.03, 0);
      o.lid.rotation.set(0, 0.12 * Math.sign(o.spin || 1), 0.1 * Math.sign(o.spin || 1));
      open.splice(open.indexOf(o), 1);
    }
  }
}

// ---------- Broken: a battered box with tape and a DAMAGED stamp ----------
const damaged = new WeakSet();
const damagedMat = (() => {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const x = /** @type {CanvasRenderingContext2D} */ (c.getContext('2d'));
  x.fillStyle = '#a77c4f'; x.fillRect(0, 0, 128, 128);
  x.fillStyle = 'rgba(60, 35, 15, 0.35)'; // dents and scuffs
  for (let i = 0; i < 14; i++) { x.beginPath(); x.ellipse(Math.random() * 128, Math.random() * 128, 4 + Math.random() * 10, 2 + Math.random() * 5, Math.random() * 3, 0, Math.PI * 2); x.fill(); }
  x.fillStyle = 'rgba(235, 225, 190, 0.85)'; // tape
  x.save(); x.translate(64, 64); x.rotate(-0.5); x.fillRect(-80, -9, 160, 18); x.rotate(1.1); x.fillRect(-80, -8, 160, 16); x.restore();
  x.strokeStyle = '#c4202f'; x.lineWidth = 4; x.strokeRect(14, 44, 100, 40);
  x.fillStyle = '#c4202f'; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.font = 'bold 26px "Barlow Condensed", "Arial Narrow", sans-serif'; x.fillText('DAMAGED', 64, 65);
  const t = new THREE.CanvasTexture(c);
  return new THREE.MeshStandardMaterial({ map: t, roughness: 0.95 });
})();

/** @type {{ toy: THREE.Group, v: THREE.Vector3, spin: THREE.Vector3, t: number }[]} */
const tumbling = [];

/** The present breaks: paper flies, the toy tumbles out, and what's left is a battered box @param {Parcel} p */
export function breakPresent(p) {
  if (damaged.has(p)) return;
  damaged.add(p);
  // Off with the lid (and whatever else the surprise left on it)
  for (const c of p.mesh.children.slice()) if (c.name !== 'elf') p.mesh.remove(c);
  p.mesh.material = [damagedMat, damagedMat, damagedMat, damagedMat, damagedMat, damagedMat];
  p.mesh.rotation.z = 0.06;
  const at = new THREE.Vector3();
  p.mesh.getWorldPosition(at);
  at.y += p.h / 2;
  // Torn wrapping paper, in the present's own colours as far as we know them, plus cardboard bits
  confetti(at, [0xc4202f, 0x1e7a46, 0xe8b830, 0xffffff, 0xa77c4f, 0x8a5a2b], 70, 3);
  // The toy tumbles out and away
  const toy = TOYS[Math.floor(Math.random() * TOYS.length)]();
  toy.position.copy(at);
  p.mesh.parent?.add(toy);
  tumbling.push({ toy, v: new THREE.Vector3((Math.random() - 0.5) * 2, 3.2, 1.6), spin: new THREE.Vector3(6, 4, 3), t: 0 });
}

/** @param {number} dt */
function updateTumbling(dt) {
  for (const b of tumbling.slice()) {
    b.t += dt;
    b.v.y -= 9.8 * dt;
    b.toy.position.addScaledVector(b.v, dt);
    b.toy.rotation.x += b.spin.x * dt; b.toy.rotation.y += b.spin.y * dt; b.toy.rotation.z += b.spin.z * dt;
    if (b.toy.position.y < 0) { b.toy.position.y = 0; b.v.set(0, 0, 0); b.spin.set(0, 0, 0); }
    if (b.t > 3) { b.toy.parent?.remove(b.toy); tumbling.splice(tumbling.indexOf(b), 1); }
  }
}
