// The entity's body: a 2.55 m tall, too-thin humanoid built as a skinned mesh on
// a real bone hierarchy. Animation is position-based: the animator computes joint
// positions (feet planted by two-bone IK, pendulum arms, hunched spine, head aim)
// and the bones are oriented to pass through them every frame.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// rest lengths (metres)
export const LEN = {
  pelvis: 0.12, spine1: 0.26, spine2: 0.26, chest: 0.24, neck: 0.2, head: 0.3,
  clav: 0.16, upper: 0.56, fore: 0.56, hand: 0.13, finger: 0.17,
  hipW: 0.13, thigh: 0.64, shin: 0.64, foot: 0.22,
};

const BONES = [
  // name, parent, length, radius(start, end)
  ['hips', null, LEN.pelvis, 0.085, 0.09],
  ['spine1', 'hips', LEN.spine1, 0.075, 0.07],
  ['spine2', 'spine1', LEN.spine2, 0.07, 0.085],
  ['chest', 'spine2', LEN.chest, 0.09, 0.07],
  ['neck', 'chest', LEN.neck, 0.032, 0.03],
  ['head', 'neck', LEN.head, 0.07, 0.06],
  ['clavL', 'chest', LEN.clav, 0.035, 0.04], ['upperL', 'clavL', LEN.upper, 0.04, 0.03], ['foreL', 'upperL', LEN.fore, 0.03, 0.022],
  ['handL', 'foreL', LEN.hand, 0.022, 0.018], ['fingerL', 'handL', LEN.finger, 0.012, 0.004],
  ['clavR', 'chest', LEN.clav, 0.035, 0.04], ['upperR', 'clavR', LEN.upper, 0.04, 0.03], ['foreR', 'upperR', LEN.fore, 0.03, 0.022],
  ['handR', 'foreR', LEN.hand, 0.022, 0.018], ['fingerR', 'handR', LEN.finger, 0.012, 0.004],
  ['hipL', 'hips', LEN.hipW, 0.05, 0.06], ['thighL', 'hipL', LEN.thigh, 0.058, 0.04], ['shinL', 'thighL', LEN.shin, 0.04, 0.028], ['footL', 'shinL', LEN.foot, 0.03, 0.02],
  ['hipR', 'hips', LEN.hipW, 0.05, 0.06], ['thighR', 'hipR', LEN.thigh, 0.058, 0.04], ['shinR', 'thighR', LEN.shin, 0.04, 0.028], ['footR', 'shinR', LEN.foot, 0.03, 0.02],
];

/** Rest pose joint positions (local, +Z forward, +Y up): start point of every bone. */
function restJoints() {
  const J = {};
  const hipY = LEN.thigh + LEN.shin + 0.05;
  J.hips = new THREE.Vector3(0, hipY, 0);
  J.spine1 = J.hips.clone().add(new THREE.Vector3(0, LEN.pelvis, 0));
  J.spine2 = J.spine1.clone().add(new THREE.Vector3(0, LEN.spine1, 0));
  J.chest = J.spine2.clone().add(new THREE.Vector3(0, LEN.spine2, 0));
  J.neck = J.chest.clone().add(new THREE.Vector3(0, LEN.chest, 0));
  J.head = J.neck.clone().add(new THREE.Vector3(0, LEN.neck, 0));
  J.headTip = J.head.clone().add(new THREE.Vector3(0, LEN.head, 0));
  for (const [s, k] of [[1, 'L'], [-1, 'R']]) {
    J['clav' + k] = J.neck.clone().add(new THREE.Vector3(0, -0.05, 0));
    J['upper' + k] = J['clav' + k].clone().add(new THREE.Vector3(s * LEN.clav, -0.02, 0));
    J['fore' + k] = J['upper' + k].clone().add(new THREE.Vector3(s * 0.08, -LEN.upper + 0.006, 0));
    J['hand' + k] = J['fore' + k].clone().add(new THREE.Vector3(s * 0.04, -LEN.fore + 0.002, 0));
    J['finger' + k] = J['hand' + k].clone().add(new THREE.Vector3(0, -LEN.hand, 0));
    J['fingerTip' + k] = J['finger' + k].clone().add(new THREE.Vector3(0, -LEN.finger, 0));
    J['hip' + k] = J.hips.clone();
    J['thigh' + k] = J.hips.clone().add(new THREE.Vector3(s * LEN.hipW, -0.02, 0));
    J['shin' + k] = J['thigh' + k].clone().add(new THREE.Vector3(0, -LEN.thigh, 0));
    J['foot' + k] = J['shin' + k].clone().add(new THREE.Vector3(0, -LEN.shin, 0));
    J['toe' + k] = J['foot' + k].clone().add(new THREE.Vector3(0, -0.03, LEN.foot));
  }
  return J;
}

function endOf(name, J) {
  const map = { hips: 'spine1', spine1: 'spine2', spine2: 'chest', chest: 'neck', neck: 'head', head: 'headTip' };
  if (map[name]) return J[map[name]];
  const k = name.slice(-1);
  const base = name.slice(0, -1);
  const next = { clav: 'upper', upper: 'fore', fore: 'hand', hand: 'finger', finger: 'fingerTip', hip: 'thigh', thigh: 'shin', shin: 'foot', foot: 'toe' }[base];
  return J[next + k];
}

const _up = new THREE.Vector3(0, 1, 0), _q = new THREE.Quaternion(), _m = new THREE.Matrix4(), _v = new THREE.Vector3();

/** Orientation whose local +Y points along dir, with local +Z as close as possible to `fwd`. */
function orient(dir, fwd, out) {
  const y = dir.clone().normalize();
  let z = fwd.clone().sub(y.clone().multiplyScalar(fwd.dot(y)));
  if (z.lengthSq() < 1e-6) z = new THREE.Vector3(0, 0, 1).sub(y.clone().multiplyScalar(y.z));
  z.normalize();
  const x = new THREE.Vector3().crossVectors(y, z).normalize();
  _m.makeBasis(x, y, z);
  return out.setFromRotationMatrix(_m);
}

export class EntityRig {
  constructor(material) {
    this.group = new THREE.Group();
    this.group.name = 'entity';
    const J = restJoints();
    this.rest = J;
    // ---- bones
    this.bones = {};
    const list = [];
    for (const [name, parent, len] of BONES) {
      const b = new THREE.Bone(); b.name = name; b.userData.len = len;
      this.bones[name] = b; list.push(b);
      if (parent) this.bones[parent].add(b);
    }
    this.boneList = list;
    // rest orientation: set world transforms from rest joints
    this._applyJoints(J, new THREE.Vector3(0, 0, 1));
    // ---- skinned geometry: tapered tubes per bone with weights blended at the joints
    const geos = [];
    const boneIndex = Object.fromEntries(list.map((b, i) => [b.name, i]));
    const parentOf = Object.fromEntries(BONES.map(([n, p]) => [n, p]));
    for (const [name, parent, len, r0, r1] of BONES) {
      if (/^(clav|hip)[LR]$/.test(name) || name === 'head' || name === 'chest' || name === 'spine2' || name === 'hips') continue; // connector bones / blob-modelled parts
      const start = J[name], end = endOf(name, J);
      const segs = 12, rad = name.startsWith('finger') ? 6 : 12;
      const g = new THREE.CylinderGeometry(1, 1, 1, rad, segs, false);
      const pos = g.attributes.position;
      const skinI = [], skinW = [];
      const dir = end.clone().sub(start); const L = dir.length(); dir.normalize();
      const q = new THREE.Quaternion().setFromUnitVectors(_up, dir);
      for (let i = 0; i < pos.count; i++) {
        const t = pos.getY(i) + 0.5; // 0 at start, 1 at end
        let r = r0 + (r1 - r0) * t;
        if (name === 'head') r = 0.075 * Math.sin(Math.PI * Math.min(1, t * 0.98 + 0.06)) + 0.004; // elongated egg, no face
        if (name === 'chest') r *= 1.0 + 0.25 * Math.sin(Math.PI * t);
        if (name.startsWith('finger')) r *= 1;
        // caps
        const cap = Math.abs(pos.getY(i)) >= 0.4999 && (Math.abs(pos.getX(i)) < 1e-3 && Math.abs(pos.getZ(i)) < 1e-3);
        const x = pos.getX(i) * r * (name === 'chest' || name === 'spine2' ? 1.45 : 1), z = pos.getZ(i) * r * (name === 'chest' ? 0.7 : 1);
        _v.set(x, t * L, z).applyQuaternion(q).add(start);
        if (cap && name !== 'head') _v.addScaledVector(dir, (t > 0.5 ? 1 : -1) * r * 0.6);
        pos.setXYZ(i, _v.x, _v.y, _v.z);
        // weights: blend with parent near the start, with child near the end (handled by child's start)
        const bi = boneIndex[name];
        let p = parentOf[name];
        if (p && /^(clav|hip)[LR]$/.test(p)) p = parentOf[p];
        const pi = p ? boneIndex[p] : bi;
        const w = Math.min(1, t / 0.25);
        skinI.push(bi, pi, 0, 0);
        skinW.push(0.5 + 0.5 * w, 0.5 - 0.5 * w, 0, 0);
      }
      g.deleteAttribute('uv');
      g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinI, 4));
      g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinW, 4));
      g.computeVertexNormals();
      geos.push(g.toNonIndexed());
    }
    // pelvis / shoulder girdle blobs
    const blob = (center, sx, sy, sz, bone) => {
      const g = new THREE.SphereGeometry(1, 20, 14).toNonIndexed();
      g.deleteAttribute('uv');
      const p = g.attributes.position;
      for (let i = 0; i < p.count; i++) p.setXYZ(i, center.x + p.getX(i) * sx, center.y + p.getY(i) * sy, center.z + p.getZ(i) * sz);
      g.computeVertexNormals();
      const n = p.count;
      g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(new Array(n).fill(0).flatMap(() => [boneIndex[bone], 0, 0, 0]), 4));
      g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(new Array(n).fill(0).flatMap(() => [1, 0, 0, 0]), 4));
      geos.push(g);
    };
    // organic torso from overlapping ellipsoids: narrow pelvis, wasp waist, long ribcage
    blob(J.hips.clone().add(new THREE.Vector3(0, 0.05, 0)), 0.125, 0.1, 0.085, 'hips');
    blob(J.spine1.clone().add(new THREE.Vector3(0, 0.13, 0)), 0.075, 0.16, 0.06, 'spine1');
    blob(J.spine2.clone().add(new THREE.Vector3(0, 0.16, 0.005)), 0.12, 0.2, 0.085, 'spine2');
    blob(J.chest.clone().add(new THREE.Vector3(0, 0.1, 0.0)), 0.15, 0.15, 0.09, 'chest');
    blob(J.neck.clone().add(new THREE.Vector3(0, -0.04, -0.01)), 0.19, 0.05, 0.065, 'chest');
    // smooth, slightly elongated head: no face
    blob(J.head.clone().add(new THREE.Vector3(0, 0.13, 0.012)), 0.078, 0.128, 0.092, 'head');
    for (const k of ['L', 'R']) { blob(J['upper' + k], 0.042, 0.05, 0.042, 'upper' + k); blob(J['shin' + k], 0.04, 0.05, 0.042, 'shin' + k); blob(J['fore' + k], 0.03, 0.035, 0.03, 'fore' + k); }
    const geo = mergeGeometries(geos.map((g) => { for (const key of Object.keys(g.attributes)) if (!['position', 'normal', 'skinIndex', 'skinWeight'].includes(key)) g.deleteAttribute(key); return g; }));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(geo.attributes.position.count * 2), 2));
    this.mesh = new THREE.SkinnedMesh(geo, material);
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    this.mesh.add(this.bones.hips);
    this.skeleton = new THREE.Skeleton(list);
    this.mesh.updateMatrixWorld(true);
    this.mesh.bind(this.skeleton);
    this.group.add(this.mesh);
    this.joints = {};
    for (const k of Object.keys(J)) this.joints[k] = J[k].clone();
  }

  /** Orient every bone so it starts at its joint and points to its child joint. Joints in group-local space. */
  _applyJoints(J, fwd) {
    const worldQ = {};
    for (const [name, parent] of BONES) {
      const b = this.bones[name];
      const start = J[name], end = endOf(name, J);
      const dir = end.clone().sub(start);
      if (dir.lengthSq() < 1e-8) dir.set(0, 1, 0);
      const f = /L$|R$/.test(name) && /(clav|upper|fore|hand|finger)/.test(name) ? fwd.clone().add(new THREE.Vector3(0, 0, 0)) : fwd;
      const q = orient(dir, f, new THREE.Quaternion());
      worldQ[name] = q;
      if (!parent) {
        b.position.copy(start);
        b.quaternion.copy(q);
      } else {
        const pq = worldQ[parent];
        const pStart = J[parent];
        // local position: parent-space vector from the parent's start to this joint
        const lp = start.clone().sub(pStart).applyQuaternion(pq.clone().invert());
        b.position.copy(lp);
        b.quaternion.copy(pq.clone().invert().multiply(q));
      }
    }
  }

  pose(J, fwd = new THREE.Vector3(0, 0, 1)) {
    this._applyJoints(J, fwd);
  }
}

/** Two-bone IK: root → mid → end, lengths a, b; returns mid position. pole biases the bend. */
export function solveTwoBone(root, target, a, b, pole) {
  const d = target.clone().sub(root);
  let dist = d.length();
  const maxR = a + b - 1e-3;
  if (dist > maxR) { d.multiplyScalar(maxR / dist); dist = maxR; }
  const end = root.clone().add(d);
  const dirN = d.clone().normalize();
  const cosA = THREE.MathUtils.clamp((a * a + dist * dist - b * b) / (2 * a * dist), -1, 1);
  const along = a * cosA;
  const perpLen = Math.sqrt(Math.max(0, a * a - along * along));
  let bendDir = pole.clone().sub(dirN.clone().multiplyScalar(pole.dot(dirN)));
  if (bendDir.lengthSq() < 1e-6) bendDir = new THREE.Vector3(0, 0, 1);
  bendDir.normalize();
  const mid = root.clone().addScaledVector(dirN, along).addScaledVector(bendDir, perpLen);
  return { mid, end };
}
