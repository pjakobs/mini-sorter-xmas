// Renderer, camera, lights, snowy floor and the shared materials and mesh helper; also the Christmas
// decorations that only animate (snow, twinkling lights), updated by updateDecor from the animation loop.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { COL } from './layout.js';

const sceneEl = document.getElementById('scene');
if (!(sceneEl instanceof HTMLCanvasElement)) throw new Error('index.html needs <canvas id="scene">');
export const canvas = sceneEl;
export const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

export const scene = new THREE.Scene();
scene.background = new THREE.Color(COL.bg);
scene.fog = new THREE.Fog(COL.bg, 40, 90);

export const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 200);
camera.position.set(-5.2, 15.5, 17.2);
export const controls = new OrbitControls(camera, canvas);
controls.target.set(-4.1, 0.5, 2.9);
controls.enableDamping = true;
controls.maxPolarAngle = 1.45;
controls.minDistance = 5;
controls.maxDistance = 45;

// Christmas Eve: cool moonlight from above, warm light from the hall lamps
scene.add(new THREE.HemisphereLight(0xa9bede, 0x2c3a4e, 0.62));
const sun = new THREE.DirectionalLight(0xdfe8ff, 0.55);
sun.position.set(9, 20, 10);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -18, right: 18, top: 18, bottom: -18, near: 1, far: 60 });
sun.shadow.bias = -0.0005;
scene.add(sun);

// Warm hall lamps over the loop
for (const x of [-6, 0, 6]) {
  const lamp = new THREE.PointLight(0xffc98a, 0.5, 16, 2);
  lamp.position.set(x, 6, 0);
  scene.add(lamp);
}

/** @type {(color: number, o?: THREE.MeshStandardMaterialParameters) => THREE.MeshStandardMaterial} */
export const mat = (color, o = {}) => new THREE.MeshStandardMaterial(Object.assign({ color, roughness: 0.75, metalness: 0.05 }, o));
export const M = {
  floor: mat(0xd2d8dd, { roughness: 0.95 }),
  frame: mat(0x46525e, { metalness: 0.3, roughness: 0.6 }),
  steel: mat(0x8a96a2, { metalness: 0.4, roughness: 0.5 }),
  tray: mat(0xc9d3dc, { metalness: 0.25, roughness: 0.45 }),
  trayHome: mat(COL.red, { roughness: 0.4, emissive: 0x5a0a10 }), // tray 1: Rudolph's
  base: mat(0x2f3842, { metalness: 0.3 }),
  yellow: mat(COL.yellow, { roughness: 0.6 }),
  belt: mat(0xffffff, { roughness: 0.9 }),
  slide: mat(0xb7c1ca, { metalness: 0.5, roughness: 0.35 }),
  table: mat(0x9aa6b1, { metalness: 0.3, roughness: 0.6 }),
  scanLine: new THREE.MeshBasicMaterial({ color: 0xff3b30 }),
};

/**
 * Adds a w × h × d box centred at (x, y, z) to parent and returns it
 * @param {number} w
 * @param {number} h
 * @param {number} d
 * @param {THREE.Material} material
 * @param {THREE.Object3D} [parent]
 */
export function box(w, h, d, material, x = 0, y = 0, z = 0, parent = scene) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  m.position.set(x, y, z);
  m.castShadow = true; m.receiveShadow = true;
  parent.add(m);
  return m;
}

/**
 * A canvas of w × h pixels and its 2D drawing context, for textures
 * @param {number} w
 * @returns {[HTMLCanvasElement, CanvasRenderingContext2D]}
 */
export function drawing(w, h = w) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const x = c.getContext('2d');
  if (!x) throw new Error('2D canvas not available');
  return [c, x];
}

// Snowy floor, with a faint 1 m grid under the snow
const floor = new THREE.Mesh(new THREE.PlaneGeometry(140, 140), mat(0xcfdbe8, { roughness: 1 }));
floor.rotation.x = -Math.PI / 2;
floor.receiveShadow = true;
scene.add(floor);
const grid = new THREE.GridHelper(80, 80, 0xb9c7d6, 0xc3d0dd);
grid.position.y = 0.002;
scene.add(grid);

// ---------- Decorations ----------
/** Bulbs that twinkle: each blinks with its own phase @type {{ m: THREE.MeshBasicMaterial, on: THREE.Color, phase: number }[]} */
const bulbs = [];
const BULB_COLS = [0xff4d4d, 0x4dff88, 0xffd24d, 0x5db4ff, 0xff8de0];
const bulbGeo = new THREE.SphereGeometry(0.075, 10, 8);
/**
 * Adds a twinkling bulb at (x, y, z) in parent; k picks its colour
 * @param {number} k
 * @param {THREE.Object3D} [parent]
 */
export function bulb(k, x = 0, y = 0, z = 0, parent = scene) {
  const on = new THREE.Color(BULB_COLS[k % BULB_COLS.length]);
  const m = new THREE.MeshBasicMaterial({ color: on.clone() });
  const b = new THREE.Mesh(bulbGeo, m);
  b.position.set(x, y, z);
  parent.add(b);
  bulbs.push({ m, on, phase: k * 1.7 + Math.random() * 6 });
  return b;
}

/** A Christmas tree of stacked cones with a star and lights @param {number} x @param {number} z @param {number} h */
function tree(x, z, h) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  scene.add(g);
  const needles = mat(0x1d5e3a, { roughness: 0.9 });
  box(0.3, h * 0.15, 0.3, mat(0x5a3a22), 0, h * 0.075, 0, g);
  for (let i = 0; i < 4; i++) {
    const r = h * (0.36 - i * 0.07), ch = h * 0.34, y = h * (0.15 + i * 0.18) + ch / 2;
    const cone = new THREE.Mesh(new THREE.ConeGeometry(r, ch, 18), needles);
    cone.position.y = y;
    cone.castShadow = true;
    g.add(cone);
    for (let k = 0; k < 9 - i * 2; k++) {
      const a = k / (9 - i * 2) * Math.PI * 2 + i;
      bulb(k + i, Math.cos(a) * r * 0.72, y - ch * 0.3, Math.sin(a) * r * 0.72, g);
    }
  }
  const star = new THREE.Mesh(new THREE.OctahedronGeometry(h * 0.06), new THREE.MeshBasicMaterial({ color: 0xffe066 }));
  star.position.y = h * 0.15 + 3 * h * 0.18 + h * 0.34 + h * 0.03;
  g.add(star);
}
tree(11.5, -8, 5.5);
tree(-14, -6, 4.2);
tree(14, 4, 3.6);

// Falling snow
const FLAKES = 1400, SNOW = { w: 70, h: 22, d: 60 };
const flakePos = new Float32Array(FLAKES * 3);
for (let i = 0; i < FLAKES; i++) {
  flakePos[i * 3] = (Math.random() - 0.5) * SNOW.w;
  flakePos[i * 3 + 1] = Math.random() * SNOW.h;
  flakePos[i * 3 + 2] = (Math.random() - 0.5) * SNOW.d;
}
const flakeGeo = new THREE.BufferGeometry();
flakeGeo.setAttribute('position', new THREE.BufferAttribute(flakePos, 3));
const snow = new THREE.Points(flakeGeo, new THREE.PointsMaterial({ color: 0xffffff, size: 0.09, transparent: true, opacity: 0.85, depthWrite: false }));
scene.add(snow);

let decorT = 0;
let flicker = false;
/** The string lights flicker while a tray jam has stopped the loop @param {boolean} on */
export function setFlicker(on) { flicker = on; }

/** Snow and twinkling lights; only for the eye, so the animation loop calls it and the tests don't @param {number} dt */
export function updateDecor(dt) {
  decorT += dt;
  for (let i = 0; i < FLAKES; i++) {
    let y = flakePos[i * 3 + 1] - dt * (0.9 + (i % 7) * 0.08);
    if (y < 0) y += SNOW.h;
    flakePos[i * 3 + 1] = y;
    flakePos[i * 3] += Math.sin(decorT * 0.7 + i) * dt * 0.15;
  }
  flakeGeo.attributes.position.needsUpdate = true;
  for (const b of bulbs) {
    const k = flicker ? (Math.random() < 0.3 ? 0.08 : 0.35 + Math.random() * 0.4) : 0.55 + 0.45 * Math.max(0, Math.sin(decorT * 2.2 + b.phase));
    b.m.color.copy(b.on).multiplyScalar(k);
  }
}

export function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.fov = w < 640 ? 55 : 48;
  camera.updateProjectionMatrix();
}
