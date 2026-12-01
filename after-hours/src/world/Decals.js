// Grime decals. A 4x4 procedural atlas is rendered once on the GPU; all decals
// are drawn as ONE instanced mesh with "2x multiply" blending
// (dst = dst * 2 * src), which is exactly an albedo multiply for diffuse lighting,
// so stains darken / tint whatever light falls on them (baked, flashlight, probes).

import * as THREE from 'three';
import { GINFO_DECL } from '../core/Materials.js';

export const DECAL = {
  WATER_RING: 0, WATER_LARGE: 1, MOLD: 2, SCUFF: 3, COFFEE: 4, BASE_GRIME: 5, RUST: 6, DUST: 7,
  DIRT_TRAIL: 8, CRACK: 9, HANDPRINT: 10, PEEL: 11, OIL: 12, GRIME: 13, DRIPS: 14, SOOT: 15,
};

const GEN_FRAG = /* glsl */`
varying vec2 vUv;
float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vn(vec2 p) { vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1, 0)), u.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), u.x), u.y); }
float fbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 6; i++) { s += a * vn(p); p = p * 2.03 + 17.1; a *= 0.5; } return s; }
float ridge(vec2 p) { return 1.0 - abs(fbm(p) * 2.0 - 1.0); }
void main() {
  vec2 cell = floor(vUv * 4.0);
  float id = cell.x + cell.y * 4.0;
  vec2 uv = fract(vUv * 4.0);
  vec2 p = uv * 2.0 - 1.0;
  float seed = id * 13.7;
  vec3 m = vec3(1.0); float a = 0.0;
  float r = length(p);
  float edge = smoothstep(1.0, 0.75, max(abs(p.x), abs(p.y)));
  if (id < 0.5) { // water ring stain on ceiling tile
    float d = r + (fbm(p * 2.5 + seed) - 0.5) * 0.45;
    float rings = 0.0;
    for (int k = 0; k < 4; k++) { float rr = 0.28 + float(k) * 0.14 + (fbm(p * 3.0 + float(k)) - 0.5) * 0.05; rings += smoothstep(0.035, 0.0, abs(d - rr)) * (0.6 + 0.4 * float(k == 3)); }
    float inside = smoothstep(0.75, 0.55, d);
    m = mix(vec3(1.0), vec3(0.72, 0.6, 0.42), clamp(rings * 0.8 + inside * 0.35, 0.0, 1.0));
    a = clamp(rings + inside, 0.0, 1.0) * smoothstep(0.85, 0.7, d);
  } else if (id < 1.5) { // large water stain with darker rim and runs
    float d = r + (fbm(p * 1.8 + seed) - 0.5) * 0.6 - max(0.0, -p.y) * 0.25 * fbm(vec2(p.x * 9.0, 1.0));
    float rim = smoothstep(0.06, 0.0, abs(d - 0.7));
    float body = smoothstep(0.75, 0.3, d) * (0.5 + 0.5 * fbm(p * 4.0 + seed));
    m = mix(vec3(1.0), vec3(0.62, 0.52, 0.38), clamp(rim * 0.9 + body * 0.45, 0.0, 1.0));
    a = clamp(rim + body, 0.0, 1.0);
  } else if (id < 2.5) { // mould speckles
    float dens = smoothstep(0.3, 0.75, fbm(p * 2.0 + seed) * (1.2 - r * 0.8));
    float sp = step(0.62 - dens * 0.25, vn(uv * 140.0 + seed)) * dens;
    float haze = dens * 0.6;
    m = mix(vec3(1.0), vec3(0.18, 0.22, 0.16), clamp(sp + haze * 0.5, 0.0, 1.0));
    a = clamp(sp + haze, 0.0, 1.0) * edge;
  } else if (id < 3.5) { // scuffs (horizontal streaks)
    float s = 0.0;
    for (int k = 0; k < 9; k++) {
      float y = h21(vec2(float(k), seed)) * 1.6 - 0.8;
      float x0 = h21(vec2(float(k), seed + 1.0)) * 1.4 - 0.9, len = h21(vec2(float(k), seed + 2.0)) * 0.9 + 0.2;
      float w = 0.006 + h21(vec2(float(k), 5.0)) * 0.02;
      float on = smoothstep(x0, x0 + 0.05, p.x) * smoothstep(x0 + len, x0 + len - 0.1, p.x);
      s += smoothstep(w, 0.0, abs(p.y - y - (p.x - x0) * 0.04)) * on * (0.4 + 0.6 * vn(vec2(p.x * 30.0, float(k))));
    }
    m = mix(vec3(1.0), vec3(0.42, 0.4, 0.38), clamp(s, 0.0, 1.0));
    a = clamp(s, 0.0, 1.0) * edge;
  } else if (id < 4.5) { // coffee ring + drips
    float d = r + (fbm(p * 3.0 + seed) - 0.5) * 0.12;
    float ring = smoothstep(0.05, 0.0, abs(d - 0.55)) * 0.9 + smoothstep(0.6, 0.0, d) * 0.25;
    for (int k = 0; k < 5; k++) { vec2 c = vec2(h21(vec2(float(k), 3.0)), h21(vec2(float(k), 4.0))) * 1.6 - 0.8; ring += smoothstep(0.09, 0.03, length(p - c)) * 0.6; }
    m = mix(vec3(1.0), vec3(0.55, 0.38, 0.22), clamp(ring, 0.0, 1.0));
    a = clamp(ring, 0.0, 1.0) * edge;
  } else if (id < 5.5) { // base grime gradient (bottom of walls)
    float g = smoothstep(0.2, -1.0, p.y) * (0.6 + 0.6 * fbm(vec2(p.x * 3.0, p.y * 1.5) + seed));
    float splash = step(0.7, vn(uv * vec2(60.0, 25.0) + seed)) * smoothstep(-0.2, -0.95, p.y);
    m = mix(vec3(1.0), vec3(0.52, 0.48, 0.42), clamp(g + splash * 0.5, 0.0, 1.0));
    a = clamp(g + splash, 0.0, 1.0) * smoothstep(1.0, 0.8, abs(p.x));
  } else if (id < 6.5) { // rust streaks running down
    float x = p.x + (fbm(vec2(p.y * 2.0, seed)) - 0.5) * 0.2;
    float s = 0.0;
    for (int k = 0; k < 5; k++) { float cx = (h21(vec2(float(k), seed)) - 0.5) * 0.8; float w = 0.03 + h21(vec2(float(k), 9.0)) * 0.08; float len = 0.3 + h21(vec2(float(k), 7.0)) * 1.4;
      s += smoothstep(w, 0.0, abs(x - cx)) * smoothstep(1.0 - len, 1.0 - len + 0.3, -p.y + 0.0 + 1.0 - 1.0) * smoothstep(-1.0 + 0.0, 1.0, p.y + len); }
    s *= smoothstep(-1.0, 0.9, p.y) * (0.5 + 0.5 * fbm(p * 6.0));
    m = mix(vec3(1.0), vec3(0.75, 0.42, 0.2), clamp(s, 0.0, 1.0));
    a = clamp(s * 1.2 + smoothstep(0.5, 0.95, p.y) * 0.4 * smoothstep(0.3, 0.0, abs(p.x)), 0.0, 1.0) * edge;
  } else if (id < 7.5) { // dust (lightening / greying)
    float d = smoothstep(1.0, 0.1, r + (fbm(p * 2.0 + seed) - 0.5) * 0.5);
    m = vec3(1.18, 1.16, 1.12);
    a = d * (0.5 + 0.5 * fbm(p * 8.0));
  } else if (id < 8.5) { // dirt trail / scuffed traffic path
    float d = abs(p.y + (fbm(vec2(p.x * 1.5, seed)) - 0.5) * 0.6);
    float s = smoothstep(0.55, 0.0, d) * (0.4 + 0.6 * fbm(p * vec2(3.0, 9.0) + seed));
    m = mix(vec3(1.0), vec3(0.72, 0.66, 0.58), clamp(s, 0.0, 1.0));
    a = s * smoothstep(1.0, 0.7, abs(p.x));
  } else if (id < 9.5) { // crack
    vec2 q = p + vec2(fbm(p * 2.0 + seed), fbm(p * 2.0 - seed)) * 0.4 - 0.2;
    float c = smoothstep(0.035, 0.0, abs(q.x + (fbm(vec2(q.y * 3.0, seed)) - 0.5) * 0.7));
    float br = smoothstep(0.02, 0.0, abs(q.y - q.x * 0.6 - 0.2 + (fbm(vec2(q.x * 4.0, 2.0)) - 0.5) * 0.3)) * step(0.0, q.x) * step(q.x, 0.6);
    float cc = max(c * smoothstep(0.9, 0.3, abs(q.y)), br);
    m = mix(vec3(1.0), vec3(0.25, 0.24, 0.23), cc);
    a = clamp(cc + cc * 0.5, 0.0, 1.0) * edge;
  } else if (id < 10.5) { // handprint smudges
    float s = 0.0;
    for (int k = 0; k < 3; k++) {
      vec2 c = vec2(h21(vec2(float(k), seed)) - 0.5, h21(vec2(float(k), seed + 3.0)) - 0.5) * 0.9;
      vec2 q = (p - c) * mat2(0.9, -0.3, 0.3, 0.9);
      float palm = smoothstep(0.32, 0.1, length(q * vec2(1.0, 0.8)));
      float fing = 0.0;
      for (int f = 0; f < 4; f++) { vec2 fc = vec2(-0.18 + float(f) * 0.12, 0.38 + (f == 1 || f == 2 ? 0.06 : 0.0)); fing += smoothstep(0.07, 0.02, length((q - fc) * vec2(1.0, 0.45))); }
      s += (palm + fing) * (0.5 + 0.5 * vn(q * 40.0));
    }
    m = mix(vec3(1.0), vec3(0.6, 0.57, 0.53), clamp(s, 0.0, 1.0));
    a = clamp(s, 0.0, 1.0) * 0.8 * edge;
  } else if (id < 11.5) { // peeling paint: exposed lighter primer with shadowed edges
    float f = fbm(p * 2.2 + seed) - (r * 0.35);
    float pch = smoothstep(0.42, 0.45, f);
    float rim = smoothstep(0.38, 0.42, f) - pch;
    m = mix(vec3(1.0), vec3(1.3, 1.28, 1.2), pch);
    m = mix(m, vec3(0.45, 0.42, 0.38), rim * 0.9);
    a = clamp(pch + rim, 0.0, 1.0) * edge;
  } else if (id < 12.5) { // oil stain
    float d = r + (fbm(p * 2.0 + seed) - 0.5) * 0.5;
    float s = smoothstep(0.8, 0.2, d) * (0.6 + 0.4 * fbm(p * 5.0));
    m = mix(vec3(1.0), vec3(0.28, 0.27, 0.25), s);
    a = s;
  } else if (id < 13.5) { // grime blotch
    float s = smoothstep(0.4, 0.75, fbm(p * 1.6 + seed) * (1.3 - r));
    m = mix(vec3(1.0), vec3(0.62, 0.58, 0.5), s);
    a = s * edge;
  } else if (id < 14.5) { // water run marks from above
    float s = 0.0;
    for (int k = 0; k < 7; k++) { float cx = (h21(vec2(float(k), seed)) - 0.5) * 1.7; float len = 0.4 + h21(vec2(float(k), 2.0)) * 1.5;
      s += smoothstep(0.02 + 0.03 * h21(vec2(float(k), 8.0)), 0.0, abs(p.x - cx + sin(p.y * 6.0 + float(k)) * 0.02)) * smoothstep(1.0 - len, 1.0 - len + 0.2, p.y); }
    s += smoothstep(0.6, 1.0, p.y) * 0.5;
    m = mix(vec3(1.0), vec3(0.7, 0.62, 0.5), clamp(s, 0.0, 1.0));
    a = clamp(s, 0.0, 1.0) * smoothstep(1.0, 0.85, abs(p.x));
  } else { // soot ghosting around a diffuser
    float sq = max(abs(p.x), abs(p.y));
    float s = smoothstep(1.0, 0.55, sq) * smoothstep(0.35, 0.55, sq) * (0.5 + 0.5 * fbm(p * 5.0 + seed));
    m = mix(vec3(1.0), vec3(0.5, 0.48, 0.46), s);
    a = s;
  }
  gl_FragColor = vec4(clamp(m * 0.5, 0.0, 1.0), clamp(a, 0.0, 1.0));
}`;

export function generateDecalAtlas(renderer, size = 2048) {
  const rt = new THREE.WebGLRenderTarget(size, size, { type: THREE.UnsignedByteType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false });
  const mat = new THREE.ShaderMaterial({
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: GEN_FRAG, depthTest: false, depthWrite: false,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const prev = renderer.getRenderTarget();
  renderer.setRenderTarget(rt);
  renderer.render(mesh, cam);
  renderer.setRenderTarget(prev);
  mat.dispose(); mesh.geometry.dispose();
  rt.texture.colorSpace = THREE.NoColorSpace;
  return rt.texture;
}

export class Decals {
  constructor(renderer, scene, max = 1000) {
    this.atlas = generateDecalAtlas(renderer);
    this.max = max;
    this.count = 0;
    const geo = new THREE.PlaneGeometry(1, 1);
    this.cell = new Float32Array(max);
    this.strength = new Float32Array(max);
    geo.setAttribute('aCell', new THREE.InstancedBufferAttribute(this.cell, 1));
    geo.setAttribute('aStrength', new THREE.InstancedBufferAttribute(this.strength, 1));
    const mat = new THREE.ShaderMaterial({
      uniforms: { tAtlas: { value: this.atlas } },
      vertexShader: /* glsl */`
        attribute float aCell; attribute float aStrength;
        varying vec2 vUv; varying float vS;
        void main() {
          float c = aCell;
          vec2 cell = vec2(mod(c, 4.0), floor(c / 4.0));
          vUv = (cell + clamp(uv, 0.004, 0.996)) / 4.0;
          vS = aStrength;
          gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: GINFO_DECL + /* glsl */`
        uniform sampler2D tAtlas; varying vec2 vUv; varying float vS;
        void main() {
          vec4 t = texture2D(tAtlas, vUv);
          vec3 m = mix(vec3(1.0), t.rgb * 2.0, clamp(t.a * vS, 0.0, 1.0));
          gl_FragColor = vec4(m * 0.5, 1.0);
          gInfo = vec4(0.5);
        }`,
      transparent: true, depthWrite: false, depthTest: true,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -6,
      blending: THREE.CustomBlending, blendEquation: THREE.AddEquation,
      blendSrc: THREE.DstColorFactor, blendDst: THREE.SrcColorFactor,
      blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    });
    this.mesh = new THREE.InstancedMesh(geo, mat, max);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    this.mesh.name = 'decals';
    scene.add(this.mesh);
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._z = new THREE.Vector3(0, 0, 1);
  }

  /** pos: world Vector3 on the surface, normal: world normal, w/h metres, rot: radians about normal */
  add(type, pos, normal, w, h, rot = 0, strength = 1) {
    if (this.count >= this.max) return;
    const n = normal.clone().normalize();
    this._q.setFromUnitVectors(this._z, n);
    const spin = new THREE.Quaternion().setFromAxisAngle(this._z, rot);
    // keep "up" of wall decals pointing world-up
    if (Math.abs(n.y) < 0.5) {
      const up = new THREE.Vector3(0, 1, 0);
      const right = new THREE.Vector3().crossVectors(up, n).normalize();
      const u2 = new THREE.Vector3().crossVectors(n, right);
      const basis = new THREE.Matrix4().makeBasis(right, u2, n);
      this._q.setFromRotationMatrix(basis);
    }
    this._q.multiply(spin);
    const p = pos.clone().addScaledVector(n, 0.003);
    this._m.compose(p, this._q, new THREE.Vector3(w, h, 1));
    this.mesh.setMatrixAt(this.count, this._m);
    this.cell[this.count] = type;
    this.strength[this.count] = strength;
    this.count++;
    this.mesh.count = this.count;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.geometry.attributes.aCell.needsUpdate = true;
    this.mesh.geometry.attributes.aStrength.needsUpdate = true;
  }
}
