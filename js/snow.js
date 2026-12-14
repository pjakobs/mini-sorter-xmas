// Snowballs: click anywhere in the hall and a snowball flies from the camera in an arc, splats with
// a puff of snow and leaves a small patch that melts away. Purely for fun; ui.js throws them and
// the animation loop moves them (updateSnow).
import * as THREE from 'three';
import { scene, camera, mat } from './scene.js';
import { burst } from './fx.js';
import { play } from './sfx.js';

const FLIGHT = 0.5; // seconds in the air
const ballGeo = new THREE.SphereGeometry(0.14, 14, 10);
const snowMat = mat(0xffffff, { roughness: 0.9, emissive: 0x2a3340 });
const patchGeo = new THREE.SphereGeometry(0.3, 14, 6);
/** @type {{ mesh: THREE.Mesh, from: THREE.Vector3, to: THREE.Vector3, normal: THREE.Vector3, t: number, hit?: () => (boolean | void), follow?: THREE.Object3D, lift: number }[]} */
const balls = [];
/** @type {{ mesh: THREE.Mesh, t: number }[]} */
const patches = [];
const right = new THREE.Vector3(), up = new THREE.Vector3();

/**
 * Throws a snowball at a point; normal is the surface's, for the patch; hit runs on impact (when it
 * returns false the ball missed whatever it was meant for, and leaves a patch like any other).
 * With follow, it homes in on a moving thing (the elf riding a present), aiming lift metres above
 * its centre (0.6 for the elf, the top of a present).
 * @param {THREE.Vector3} to
 * @param {THREE.Vector3} [normal]
 * @param {() => (boolean | void)} [hit]
 * @param {THREE.Object3D} [follow]
 * @param {number} [lift]
 */
export function throwSnowball(to, normal = new THREE.Vector3(0, 1, 0), hit, follow, lift = 0.6) {
  // From just below and to the right of the camera, as if thrown by the player
  camera.matrixWorld.extractBasis(right, up, new THREE.Vector3());
  const from = camera.position.clone().addScaledVector(right, 0.8).addScaledVector(up, -0.9);
  const mesh = new THREE.Mesh(ballGeo, snowMat);
  mesh.position.copy(from);
  scene.add(mesh);
  balls.push({ mesh, from, to: to.clone(), normal: normal.clone(), t: 0, hit, follow, lift });
  play('throw');
}

/** @param {number} dt */
export function updateSnow(dt) {
  for (const b of balls.slice()) {
    b.t += dt;
    if (b.follow && b.follow.parent) { b.follow.getWorldPosition(b.to); b.to.y += b.lift; }
    const k = Math.min(1, b.t / FLIGHT);
    const arc = Math.min(3, b.from.distanceTo(b.to) * 0.12);
    b.mesh.position.lerpVectors(b.from, b.to, k);
    b.mesh.position.y += 4 * arc * k * (1 - k);
    if (k < 1) continue;
    // Splat: a puff, a sound, and a flattened patch of snow on the surface
    scene.remove(b.mesh);
    balls.splice(balls.indexOf(b), 1);
    burst(b.to.clone().addScaledVector(b.normal, 0.05), [0xffffff, 0xe6eef7], 30, 1.6, 0.8);
    play('poof');
    if (b.hit && b.hit() !== false) continue; // a hit on something (the elf): just the puff, no patch left in the air
    const patch = new THREE.Mesh(patchGeo, snowMat.clone());
    patch.position.copy(b.to);
    patch.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.normal);
    patch.scale.set(1, 0.18, 1);
    scene.add(patch);
    patches.push({ mesh: patch, t: 0 });
    if (patches.length > 25) { const old = patches.shift(); if (old) scene.remove(old.mesh); }
  }
  // Patches melt after a few seconds
  for (const p of patches.slice()) {
    p.t += dt;
    if (p.t > 5) {
      const k = Math.max(0, 1 - (p.t - 5) / 2);
      p.mesh.scale.set(k, 0.18 * k, k);
      if (k <= 0) { scene.remove(p.mesh); patches.splice(patches.indexOf(p), 1); }
    }
  }
}
