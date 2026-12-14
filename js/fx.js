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
