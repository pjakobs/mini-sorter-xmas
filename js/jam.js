// The tray jam, as you see it: a candy cane wedged in a tray that rattles, smokes and glows orange,
// then (if nobody knocks it out in time) a flashing red beacon and a red light over it. Each
// snowball loosens the cane: it tilts, then wobbles, then pops out.
// The rules (when, how many hits, the loop stopping) are in game.js.
import * as THREE from 'three';
import { TRAY_Y } from './layout.js';
import { burst } from './fx.js';

/** @typedef {import('./sorter.js').Carrier} Carrier */

// ---------- The candy cane: a striped tube with a hook ----------
const caneTex = (() => {
  const c = document.createElement('canvas');
  c.width = 64; c.height = 64;
  const x = /** @type {CanvasRenderingContext2D} */ (c.getContext('2d'));
  x.fillStyle = '#ffffff'; x.fillRect(0, 0, 64, 64);
  x.fillStyle = '#d0202e';
  for (let k = -64; k < 128; k += 32) { x.beginPath(); x.moveTo(k, 0); x.lineTo(k + 16, 0); x.lineTo(k + 16 + 64, 64); x.lineTo(k + 64, 64); x.fill(); }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(1, 6);
  return t;
})();
const canePath = new THREE.CurvePath();
canePath.add(new THREE.LineCurve3(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0.78, 0)));
{
  /** @type {THREE.Vector3[]} */
  const hook = [];
  for (let k = 0; k <= 12; k++) { const a = Math.PI * k / 12; hook.push(new THREE.Vector3(0.14 - 0.14 * Math.cos(a), 0.78 + 0.14 * Math.sin(a), 0)); }
  canePath.add(new THREE.CatmullRomCurve3(hook));
}
const caneGeo = new THREE.TubeGeometry(/** @type {THREE.Curve<THREE.Vector3>} */ (/** @type {unknown} */ (canePath)), 48, 0.055, 12, false);
const caneMat = new THREE.MeshStandardMaterial({ map: caneTex, roughness: 0.35, emissive: 0x220000 });

// ---------- The beacon: a small pole with a red dome and a red light ----------
const domeOn = new THREE.Color(0xff2a2a), domeOff = new THREE.Color(0x4a0d0d);

/**
 * @typedef {{ c: Carrier, phase: 'warn' | 'jammed' | 'freeing', t: number, shake: number, smoke: number, hits: number, glow: THREE.Mesh | null,
 *   cane: THREE.Mesh | null, beacon: THREE.Group | null, dome: THREE.MeshBasicMaterial | null, light: THREE.PointLight | null,
 *   hitbox: THREE.Mesh, fly: { v: THREE.Vector3, spin: number } | null }} Jam
 */
/** @type {Jam | null} */
let jam = null;

const caneRest = new THREE.Euler(0.15, 0.6, -0.32); // wedged at an angle, hook up, big enough to see from the camera
const glowMat = new THREE.MeshBasicMaterial({ color: 0xff8a1f, transparent: true, opacity: 0.5, depthWrite: false });

/** A candy cane appears in the tray, which starts to rattle, smoke and glow: a jam is coming @param {Carrier} c */
export function warnJam(c) {
  clearJam();
  // What a snowball has to hit: the cane, with a little margin (about the tray's size, up to the hook)
  const hitbox = new THREE.Mesh(new THREE.BoxGeometry(0.95, 1.6, 1.0), new THREE.MeshBasicMaterial({ visible: false }));
  hitbox.position.y = 0.8;
  c.pivot.add(hitbox);
  const cane = new THREE.Mesh(caneGeo, caneMat);
  cane.castShadow = true;
  cane.position.set(-0.15, 0.02, 0.05);
  cane.scale.setScalar(1.7);
  cane.rotation.copy(caneRest);
  c.pivot.add(cane);
  // An orange glow on the tray, so the warning shows from anywhere on the loop
  const glow = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.06, 1.1), glowMat);
  glow.position.y = 0.04;
  c.pivot.add(glow);
  jam = { c, phase: 'warn', t: 0, shake: 0, smoke: 0, hits: 0, glow, cane, beacon: null, dome: null, light: null, hitbox, fly: null };
}

/** The tray jams: the beacon and its light appear */
export function jamNow() {
  if (!jam) return;
  jam.phase = 'jammed'; jam.t = 0;
  const beacon = new THREE.Group();
  beacon.position.set(0.42, TRAY_Y, -0.32);
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 1.1, 8), new THREE.MeshStandardMaterial({ color: 0x2b333b }));
  pole.position.y = 0.55;
  beacon.add(pole);
  const dome = new THREE.MeshBasicMaterial({ color: domeOn.clone() });
  const d = new THREE.Mesh(new THREE.SphereGeometry(0.22, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), dome);
  d.position.y = 1.1;
  beacon.add(d);
  const light = new THREE.PointLight(0xff2020, 0, 5, 1.6);
  light.position.y = 1.4;
  beacon.add(light);
  jam.c.g.add(beacon);
  Object.assign(jam, { beacon, dome, light });
  burst(jam.c.g.position.clone().setY(TRAY_Y + 0.3), [0x888888, 0xaaaaaa, 0x666666], 16, 1.2, 1.2);
}

/** A snowball hit the jammed tray: it shakes and the cane works loose @param {number} hits so far */
export function knockJam(hits) {
  if (jam) { jam.shake = 1; jam.hits = hits; }
}

/** The jam is over: the cane flies out (popped: with sparkles) and the beacon goes off @param {boolean} popped */
export function freeJam(popped) {
  if (!jam) return;
  jam.phase = 'freeing'; jam.t = 0;
  if (jam.beacon) { jam.c.g.remove(jam.beacon); jam.beacon = null; jam.light = null; jam.dome = null; }
  if (jam.glow) { jam.c.pivot.remove(jam.glow); jam.glow = null; }
  if (jam.cane) {
    // Out of the tray and into the scene, so it can fly off while the loop moves on
    const cane = jam.cane, at = new THREE.Vector3(), q = new THREE.Quaternion();
    cane.getWorldPosition(at); cane.getWorldQuaternion(q);
    jam.c.pivot.remove(cane);
    const scene = jam.c.g.parent;
    if (scene) { scene.add(cane); cane.position.copy(at); cane.quaternion.copy(q); }
    jam.fly = { v: new THREE.Vector3((Math.random() - 0.5) * 2, 4.5, 1.5), spin: 9 };
    if (popped) burst(at.clone().setY(at.y + 0.4), [0xd0202e, 0xffffff, 0xf2b705], 50, 3, 1.5);
  }
  jam.c.pivot.rotation.z = 0;
}

/** Is the ray on the jammed tray? @param {THREE.Raycaster} ray */
export const jamHit = ray => !!jam && jam.phase !== 'freeing' && ray.intersectObject(jam.hitbox, false).length > 0;
/** Where the ray meets the cane's hit area, or null @param {THREE.Raycaster} ray @returns {THREE.Vector3 | null} */
export const jamPoint = ray => (jam && jam.phase !== 'freeing' && ray.intersectObject(jam.hitbox, false)[0]?.point) || null;
const box = new THREE.Box3();
/** Does a snowball landing at p hit the cane (where the tray is now, not where it was when thrown)? @param {THREE.Vector3} p */
export function jamCatches(p) {
  if (!jam || jam.phase === 'freeing') return false;
  jam.hitbox.updateWorldMatrix(true, false);
  return box.setFromObject(jam.hitbox).expandByScalar(0.08).containsPoint(p);
}
/** The rattling or jammed tray, for a snowball to fly to @returns {THREE.Object3D | null} */
export const jamTarget = () => (jam && jam.phase !== 'freeing' ? jam.c.g : null);

function clearJam() {
  if (!jam) return;
  jam.c.pivot.remove(jam.hitbox);
  if (jam.beacon) jam.c.g.remove(jam.beacon);
  if (jam.glow) jam.c.pivot.remove(jam.glow);
  if (jam.cane) jam.cane.parent?.remove(jam.cane);
  jam.c.pivot.rotation.z = 0;
  jam = null;
}

/** Shaking, smoke, the beacon flashing, the cane flying off @param {number} dt */
export function updateJam(dt) {
  if (!jam) return;
  jam.t += dt;
  const c = jam.c;
  if (jam.phase === 'warn') {
    // Rattling harder as the jam comes closer, with puffs of smoke
    const k = Math.min(1, 0.3 + jam.t / 2);
    c.pivot.rotation.z = Math.sin(jam.t * 55) * 0.06 * k;
    if (jam.glow) glowMat.opacity = 0.25 + 0.35 * k * (0.5 + 0.5 * Math.sin(jam.t * 18));
    jam.smoke -= dt;
    if (jam.smoke <= 0) { jam.smoke = 0.12; burst(c.g.position.clone().setY(TRAY_Y + 0.15), [0xb0b0b0, 0x8a8a8a, 0xd0d0d0], 6, 0.5, 1.3); }
  } else if (jam.phase === 'jammed') {
    jam.shake = Math.max(0, jam.shake - dt * 3);
    c.pivot.rotation.z = Math.sin(jam.t * 40) * 0.14 * jam.shake;
    if (jam.glow) glowMat.opacity = 0.45 + 0.2 * Math.sin(jam.t * 12);
    // The cane works loose: tilted after one hit, wobbling and half out after two
    if (jam.cane) {
      const cane = jam.cane, h = jam.hits;
      const tiltTo = caneRest.z - 0.45 * Math.min(h, 2), liftTo = 0.02 + 0.14 * Math.max(0, h - 1);
      const wob = h >= 2 ? Math.sin(jam.t * 26) * 0.18 : 0;
      cane.rotation.z += (tiltTo + wob - cane.rotation.z) * Math.min(1, dt * 12);
      cane.position.y += (liftTo - cane.position.y) * Math.min(1, dt * 10);
    }
    const on = jam.t % 0.5 < 0.25;
    if (jam.dome) jam.dome.color.copy(on ? domeOn : domeOff);
    if (jam.light) jam.light.intensity = on ? 3 : 0.2;
  } else if (jam.fly && jam.cane) {
    jam.fly.v.y -= 9.8 * dt;
    jam.cane.position.addScaledVector(jam.fly.v, dt);
    jam.cane.rotation.z += jam.fly.spin * dt;
    if (jam.t > 1.2 || jam.cane.position.y < -0.5) clearJam();
  } else {
    clearJam();
  }
}
