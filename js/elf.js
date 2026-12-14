// The elf: shows up a few times per shift riding a present on the loop (it can also sit on a sleigh
// or perch on the robot arm, which the game doesn't use for now), and waves. Clicking it before it scampers off is worth a bonus. game.js decides
// when and where; this module only builds, places and animates it.
import * as THREE from 'three';
import { CH } from './layout.js';
import { mat } from './scene.js';
import { burst } from './fx.js';

const elf = new THREE.Group();
elf.name = 'elf';
const green = mat(0x2f9e44, { roughness: 0.7 }), dark = mat(0x1d5e2a, { roughness: 0.8 }), red = mat(0xd6283b, { roughness: 0.6 });
const skin = mat(0xf2c7a5, { roughness: 0.8 }), white = mat(0xffffff, { roughness: 1 }), belt = mat(0x2b1d12), gold = mat(0xe8b830, { metalness: 0.6, roughness: 0.3 });
/**
 * @param {THREE.BufferGeometry} g
 * @param {THREE.Material} m
 * @param {THREE.Object3D} parent
 */
function part(g, m, parent, x = 0, y = 0, z = 0) {
  const mesh = new THREE.Mesh(g, m);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  parent.add(mesh);
  return mesh;
}
for (const x of [-0.05, 0.05]) {
  part(new THREE.CylinderGeometry(0.035, 0.035, 0.16, 10), dark, elf, x, 0.08, 0);
  const shoe = part(new THREE.ConeGeometry(0.04, 0.12, 10), red, elf, x, 0.02, 0.04);
  shoe.rotation.x = Math.PI / 2;
}
part(new THREE.CylinderGeometry(0.09, 0.12, 0.22, 14), green, elf, 0, 0.27, 0);
part(new THREE.CylinderGeometry(0.122, 0.122, 0.035, 14), belt, elf, 0, 0.22, 0);
part(new THREE.BoxGeometry(0.05, 0.04, 0.02), gold, elf, 0, 0.22, 0.12);
const head = part(new THREE.SphereGeometry(0.09, 16, 12), skin, elf, 0, 0.47, 0);
for (const x of [-1, 1]) {
  const ear = part(new THREE.ConeGeometry(0.025, 0.09, 8), skin, head, x * 0.09, 0.02, 0);
  ear.rotation.z = -x * 1.2;
}
for (const x of [-0.03, 0.03]) part(new THREE.SphereGeometry(0.012, 8, 6), belt, head, x, 0.015, 0.085);
part(new THREE.SphereGeometry(0.018, 8, 6), red, head, 0, -0.01, 0.09);
const hat = part(new THREE.ConeGeometry(0.095, 0.26, 14), red, head, 0, 0.17, 0);
hat.rotation.z = 0.25;
part(new THREE.TorusGeometry(0.085, 0.022, 8, 16).rotateX(Math.PI / 2), white, head, 0, 0.06, 0);
part(new THREE.SphereGeometry(0.03, 10, 8), white, head, -0.07, 0.29, 0);
// Arms: the right one waves
const armL = new THREE.Group(), armR = new THREE.Group();
armL.position.set(-0.12, 0.35, 0); armR.position.set(0.12, 0.35, 0);
elf.add(armL, armR);
part(new THREE.CylinderGeometry(0.03, 0.03, 0.16, 8), green, armL, 0, -0.08, 0);
part(new THREE.CylinderGeometry(0.03, 0.03, 0.16, 8), green, armR, 0, 0.08, 0);
part(new THREE.SphereGeometry(0.035, 8, 6), skin, armR, 0, 0.17, 0);
armL.rotation.z = -0.25;
// A generous invisible target, because clicking a small moving thing is hard
const hitbox = new THREE.Mesh(new THREE.SphereGeometry(0.55, 10, 8), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }));
hitbox.position.y = 0.3;
elf.add(hitbox);
elf.scale.setScalar(1.8);

let t = 0, shown = false, baseY = 0, stay = 9;
/** @typedef {'present' | 'sleigh' | 'robot'} Spot */

/**
 * Puts the elf on target at a local position, turned by yaw; it rides along with whatever it sits on.
 * secs is how long it will stay: in its last 2 seconds it hops, a sign it is about to run off.
 * @param {THREE.Object3D} target
 * @param {THREE.Vector3} at
 */
export function showElf(target, at, yaw = 0, secs = 9) {
  stay = secs;
  target.add(elf);
  elf.position.copy(at);
  elf.rotation.set(0, yaw, 0);
  baseY = at.y;
  t = 0;
  shown = true;
  const p = elf.getWorldPosition(new THREE.Vector3());
  p.y += 0.4;
  burst(p, [0xffffff, 0x2f9e44], 18, 1.2, 0.5);
}
/** Where the elf sits on a sleigh: on the high back at the loop side */
export const ELF_ON_SLEIGH = new THREE.Vector3(CH.W / 2 - 0.1, CH.tableY + 0.55, CH.z0 + CH.Lc + 0.05);

/** Takes the elf away: caught (a big sparkle) or gone off on its own @param {boolean} caught */
export function hideElf(caught) {
  if (!shown) return;
  const p = elf.getWorldPosition(new THREE.Vector3());
  p.y += 0.4;
  burst(p, caught ? [0x2f9e44, 0xd6283b, 0xe8b830, 0xffffff] : [0xffffff], caught ? 60 : 15, caught ? 3 : 1, 1);
  elf.parent?.remove(elf);
  shown = false;
}

export const elfShown = () => shown;
/** Is the ray on the elf? @param {THREE.Raycaster} ray */
export const elfHit = ray => shown && ray.intersectObject(hitbox, false).length > 0;

/** Waving and bobbing @param {number} dt */
export function updateElf(dt) {
  if (!shown) return;
  t += dt;
  armR.rotation.z = -0.6 + Math.sin(t * 9) * 0.6;
  head.rotation.y = Math.sin(t * 2.3) * 0.5;
  const leaving = t > stay - 2;
  elf.position.y = baseY + Math.abs(Math.sin(t * (leaving ? 9 : 6))) * (leaving ? 0.22 : 0.05);
}
