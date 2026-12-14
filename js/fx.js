// Sparkles: short bursts of glowing particles (a sleigh taking off, an elf vanishing). One pool of
// particles, reused round-robin, so bursts never allocate. Only for the eye: the animation loop
// calls updateFx; the tests don't.
import * as THREE from 'three';
import { scene } from './scene.js';

const MAX = 900;
const pos = new Float32Array(MAX * 3), col = new Float32Array(MAX * 3);
const vel = new Float32Array(MAX * 3), life = new Float32Array(MAX), age = new Float32Array(MAX);
const base = new Float32Array(MAX * 3);
for (let i = 0; i < MAX; i++) pos[i * 3 + 1] = -100; // parked out of sight
const geo = new THREE.BufferGeometry();
geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
const points = new THREE.Points(geo, new THREE.PointsMaterial({
  size: 0.16, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
}));
points.frustumCulled = false;
scene.add(points);
let next = 0;
const tmp = new THREE.Color();

/**
 * A burst of n sparkles at p, flying out at up to `speed` m/s, in the given colours
 * @param {THREE.Vector3} p
 * @param {number[]} colors
 */
export function burst(p, colors, n = 40, speed = 2.5, up = 1.5) {
  for (let k = 0; k < n; k++) {
    const i = next; next = (next + 1) % MAX;
    const a = Math.random() * Math.PI * 2, e = Math.random() * 2 - 1, v = speed * (0.3 + 0.7 * Math.random());
    const h = Math.sqrt(1 - e * e);
    pos[i * 3] = p.x; pos[i * 3 + 1] = p.y; pos[i * 3 + 2] = p.z;
    vel[i * 3] = Math.cos(a) * h * v; vel[i * 3 + 1] = Math.abs(e) * v + up; vel[i * 3 + 2] = Math.sin(a) * h * v;
    tmp.setHex(colors[k % colors.length]);
    base[i * 3] = tmp.r; base[i * 3 + 1] = tmp.g; base[i * 3 + 2] = tmp.b;
    life[i] = 0.7 + Math.random() * 0.6; age[i] = 0;
  }
}

/** @param {number} dt */
export function updateFx(dt) {
  updateConfetti(dt);
  for (let i = 0; i < MAX; i++) {
    if (life[i] <= 0) continue;
    age[i] += dt;
    const k = 1 - age[i] / life[i];
    if (k <= 0) { life[i] = 0; pos[i * 3 + 1] = -100; continue; }
    vel[i * 3 + 1] -= 2.5 * dt;
    for (let c = 0; c < 3; c++) {
      pos[i * 3 + c] += vel[i * 3 + c] * dt;
      col[i * 3 + c] = base[i * 3 + c] * k * (0.7 + 0.3 * Math.sin(age[i] * 30 + i));
    }
  }
  geo.attributes.position.needsUpdate = true;
  geo.attributes.color.needsUpdate = true;
}

// ---------- Confetti: solid coloured bits that flutter down (not glowing sparkles, so they show
// against the bright snow too). Its own small pool; updateFx moves it along.
const CMAX = 500;
const cpos = new Float32Array(CMAX * 3), ccol = new Float32Array(CMAX * 3);
const cvel = new Float32Array(CMAX * 3), clife = new Float32Array(CMAX), cage = new Float32Array(CMAX);
for (let i = 0; i < CMAX; i++) cpos[i * 3 + 1] = -100;
const cgeo = new THREE.BufferGeometry();
cgeo.setAttribute('position', new THREE.BufferAttribute(cpos, 3));
cgeo.setAttribute('color', new THREE.BufferAttribute(ccol, 3));
const cpoints = new THREE.Points(cgeo, new THREE.PointsMaterial({ size: 0.13, vertexColors: true }));
cpoints.frustumCulled = false;
scene.add(cpoints);
let cnext = 0;

/**
 * Confetti bursting from p in all directions at up to `speed` m/s; it slows down in the air and
 * flutters to the ground over a few seconds
 * @param {THREE.Vector3} p
 * @param {number[]} colors
 */
export function confetti(p, colors, n = 120, speed = 4) {
  for (let k = 0; k < n; k++) {
    const i = cnext; cnext = (cnext + 1) % CMAX;
    const a = Math.random() * Math.PI * 2, e = Math.random() * 2 - 1, v = speed * (0.35 + 0.65 * Math.random());
    const h = Math.sqrt(1 - e * e);
    cpos[i * 3] = p.x; cpos[i * 3 + 1] = p.y; cpos[i * 3 + 2] = p.z;
    cvel[i * 3] = Math.cos(a) * h * v; cvel[i * 3 + 1] = e * v + 1; cvel[i * 3 + 2] = Math.sin(a) * h * v;
    tmp.setHex(colors[k % colors.length]);
    ccol[i * 3] = tmp.r; ccol[i * 3 + 1] = tmp.g; ccol[i * 3 + 2] = tmp.b;
    clife[i] = 2.2 + Math.random() * 1.2; cage[i] = 0;
  }
  cgeo.attributes.color.needsUpdate = true;
}

/** @param {number} dt */
function updateConfetti(dt) {
  const drag = Math.exp(-2.2 * dt);
  for (let i = 0; i < CMAX; i++) {
    if (clife[i] <= 0) continue;
    cage[i] += dt;
    if (cage[i] >= clife[i] || cpos[i * 3 + 1] < 0.02) { clife[i] = 0; cpos[i * 3 + 1] = -100; continue; }
    // Air drag, a slow fall, and a sideways flutter
    cvel[i * 3] = cvel[i * 3] * drag + Math.sin(cage[i] * 7 + i) * 0.9 * dt;
    cvel[i * 3 + 1] = cvel[i * 3 + 1] * drag - 1.6 * dt;
    cvel[i * 3 + 2] = cvel[i * 3 + 2] * drag + Math.cos(cage[i] * 6 + i) * 0.9 * dt;
    for (let c = 0; c < 3; c++) cpos[i * 3 + c] += cvel[i * 3 + c] * dt;
  }
  cgeo.attributes.position.needsUpdate = true;
}
