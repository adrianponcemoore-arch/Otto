// Geometry helpers. All UVs are in metres (textures carry their real-world size as
// a repeat), so adjacent surfaces line up and texel density stays physical.
// Pure three.js: also runs in Node for the light baker.

import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export { mergeGeometries, mergeVertices };

const _v = new THREE.Vector3(), _n = new THREE.Vector3();
export const ni = (g) => (g.index ? g.toNonIndexed() : g);

/** Box-projected UVs (metres) from position + normal. offset lets textures be shifted per part. */
export function boxMapUV(geo, scale = 1, offset = [0, 0, 0]) {
  const pos = geo.attributes.position, nor = geo.attributes.normal;
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    _v.fromBufferAttribute(pos, i).add(_n.set(offset[0], offset[1], offset[2]));
    _n.fromBufferAttribute(nor, i);
    const ax = Math.abs(_n.x), ay = Math.abs(_n.y), az = Math.abs(_n.z);
    let u, v;
    if (ay >= ax && ay >= az) { u = _v.x; v = _n.y > 0 ? -_v.z : _v.z; }
    else if (ax >= az) { u = _n.x > 0 ? -_v.z : _v.z; v = _v.y; }
    else { u = _n.z > 0 ? _v.x : -_v.x; v = _v.y; }
    uv[i * 2] = u * scale; uv[i * 2 + 1] = v * scale;
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return geo;
}

/**
 * Axis-aligned box (non-indexed) with selectable faces.
 * faces: string containing any of 'px nx py ny pz nz' tokens, default all.
 */
export function box(w, h, d, faces = 'px nx py ny pz nz') {
  const hw = w / 2, hh = h / 2, hd = d / 2;
  const pos = [], nor = [];
  const quad = (a, b, c, dd, n) => {
    pos.push(...a, ...b, ...c, ...a, ...c, ...dd);
    for (let i = 0; i < 6; i++) nor.push(...n);
  };
  const f = faces.split(/\s+/);
  if (f.includes('px')) quad([hw, -hh, hd], [hw, -hh, -hd], [hw, hh, -hd], [hw, hh, hd], [1, 0, 0]);
  if (f.includes('nx')) quad([-hw, -hh, -hd], [-hw, -hh, hd], [-hw, hh, hd], [-hw, hh, -hd], [-1, 0, 0]);
  if (f.includes('py')) quad([-hw, hh, hd], [hw, hh, hd], [hw, hh, -hd], [-hw, hh, -hd], [0, 1, 0]);
  if (f.includes('ny')) quad([-hw, -hh, -hd], [hw, -hh, -hd], [hw, -hh, hd], [-hw, -hh, hd], [0, -1, 0]);
  if (f.includes('pz')) quad([-hw, -hh, hd], [hw, -hh, hd], [hw, hh, hd], [-hw, hh, hd], [0, 0, 1]);
  if (f.includes('nz')) quad([hw, -hh, -hd], [-hw, -hh, -hd], [-hw, hh, -hd], [hw, hh, -hd], [0, 0, -1]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  return boxMapUV(g);
}

/** Box from min/max corners (module space), faces optional. */
export function boxMinMax(min, max, faces) {
  const g = box(max[0] - min[0], max[1] - min[1], max[2] - min[2], faces);
  g.translate((min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2);
  return g;
}

/** Bevelled box: every edge rounded (real objects never have perfectly sharp corners). */
export function bevelBox(w, h, d, r = 0.006, seg = 2) {
  r = Math.min(r, w / 2 - 1e-4, h / 2 - 1e-4, d / 2 - 1e-4);
  const g = new RoundedBoxGeometry(w, h, d, seg, Math.max(r, 1e-4));
  g.deleteAttribute('uv');
  return boxMapUV(ni(g));
}

/** Horizontal quad (floor/ceiling) facing up or down. */
export function hquad(x0, z0, x1, z1, y, up = true) {
  const g = new THREE.BufferGeometry();
  const p = up
    ? [x0, y, z1, x1, y, z1, x1, y, z0, x0, y, z1, x1, y, z0, x0, y, z0]
    : [x0, y, z0, x1, y, z0, x1, y, z1, x0, y, z0, x1, y, z1, x0, y, z1];
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(new Array(6).fill(0).flatMap(() => [0, up ? 1 : -1, 0]), 3));
  return boxMapUV(g);
}

/** Cylinder along Y with metre UVs (u around circumference, v along height). */
export function cylinder(rTop, rBot, h, seg = 12, open = false) {
  const g = ni(new THREE.CylinderGeometry(rTop, rBot, h, seg, 1, open));
  const pos = g.attributes.position, uv = g.attributes.uv;
  const circ = Math.PI * 2 * Math.max(rTop, rBot);
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    uv.setXY(i, uv.getX(i) * circ, Math.abs(g.attributes.normal.getY(i)) > 0.9 ? pos.getZ(i) : y);
  }
  return g;
}

/** Tube along an arbitrary path of points. */
export function tube(points, radius, radialSeg = 8, closed = false) {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)), closed, 'catmullrom', 0.0);
  const len = curve.getLength();
  const g = ni(new THREE.TubeGeometry(curve, Math.max(2, Math.ceil(len / 0.08)), radius, radialSeg, closed));
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * len, uv.getY(i) * radius * Math.PI * 2);
  return g;
}

/** Straight extrusion of a 2D profile (array of [x,y]) along +Z for length L. */
export function extrude(profile, L, bevel = 0) {
  const shape = new THREE.Shape(profile.map(([x, y]) => new THREE.Vector2(x, y)));
  const g = new THREE.ExtrudeGeometry(shape, {
    depth: L, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 1, curveSegments: 4,
  });
  const gg = ni(g);
  gg.deleteAttribute('uv');
  gg.computeVertexNormals();
  return boxMapUV(gg);
}

/** Lathe around Y from a profile of [r, y] points, metre UVs. */
export function lathe(profile, seg = 24) {
  const g = ni(new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), seg));
  const uv = g.attributes.uv; const pos = g.attributes.position;
  let maxR = 0; for (const [r] of profile) maxR = Math.max(maxR, r);
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * Math.PI * 2 * maxR, pos.getY(i));
  return g;
}

export function transformed(geo, { pos = [0, 0, 0], rotY = 0, rotX = 0, rotZ = 0, scale = [1, 1, 1] } = {}) {
  const m = new THREE.Matrix4().compose(
    new THREE.Vector3(...pos),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rotX, rotY, rotZ, 'YXZ')),
    new THREE.Vector3(...scale),
  );
  return geo.applyMatrix4(m);
}

export function matrix(pos = [0, 0, 0], rotY = 0, rotX = 0, rotZ = 0, scale = [1, 1, 1]) {
  return new THREE.Matrix4().compose(
    new THREE.Vector3(...pos),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rotX, rotY, rotZ, 'YXZ')),
    new THREE.Vector3(...scale),
  );
}

/** Merge a list of geometries after normalising attributes to position/normal/uv. */
export function mergeAll(list) {
  const clean = list.filter(Boolean).map((g) => {
    let gg = ni(g);
    for (const k of Object.keys(gg.attributes)) if (!['position', 'normal', 'uv'].includes(k)) gg.deleteAttribute(k);
    if (!gg.attributes.normal) gg.computeVertexNormals();
    if (!gg.attributes.uv) boxMapUV(gg);
    gg.groups = [];
    return gg;
  });
  if (!clean.length) return null;
  return mergeGeometries(clean, false);
}
