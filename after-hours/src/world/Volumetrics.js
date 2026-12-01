// Faked volumetric light: additive cones (flashlight, car headlights) and dust
// motes drifting in the air that only show where light passes. Rendered at half
// resolution into a separate target with a manual soft depth test.
import * as THREE from 'three';

const CONE_VS = /* glsl */`
varying vec3 vW; varying float vViewZ;
void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vec4 mv = viewMatrix * w; vViewZ = -mv.z; gl_Position = projectionMatrix * mv; }`;
const CONE_FS = /* glsl */`
uniform vec3 uColor; uniform float uIntensity; uniform vec3 uApex; uniform vec3 uDir; uniform float uLen; uniform float uTan;
uniform sampler2D tDepth; uniform vec2 uRes; uniform float uNear; uniform float uFar; uniform float uTime; uniform vec3 uCam;
varying vec3 vW; varying float vViewZ;
float lin(float d) { float z = d * 2.0 - 1.0; return (2.0 * uNear * uFar) / (uFar + uNear - z * (uFar - uNear)); }
float h(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
float vn(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(h(i), h(i + vec3(1,0,0)), f.x), mix(h(i + vec3(0,1,0)), h(i + vec3(1,1,0)), f.x), f.y), mix(mix(h(i + vec3(0,0,1)), h(i + vec3(1,0,1)), f.x), mix(h(i + vec3(0,1,1)), h(i + vec3(1,1,1)), f.x), f.y), f.z); }
void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  float sceneZ = lin(texture2D(tDepth, uv).r);
  if (vViewZ > sceneZ + 0.02) discard;
  float soft = clamp((sceneZ - vViewZ) / 0.6, 0.0, 1.0);
  vec3 rel = vW - uApex;
  float t = dot(rel, uDir) / uLen;
  float rad = length(rel - uDir * t * uLen) / max(1e-3, t * uLen * uTan);
  float radial = pow(clamp(1.0 - rad, 0.0, 1.0), 1.5);
  float along = exp(-t * 2.6) * smoothstep(0.0, 0.06, t);
  vec3 V = normalize(vW - uCam);
  float view = 0.35 + 0.65 * pow(abs(dot(V, uDir)), 2.0); // forward scattering
  float dust = 0.55 + 0.45 * vn(vW * 3.0 + vec3(0.0, uTime * 0.05, uTime * 0.03));
  float a = radial * along * view * dust * soft * uIntensity;
  gl_FragColor = vec4(uColor * a, 1.0);
}`;

export class VolumeCone {
  constructor(scene, { color = [0.86, 0.93, 1.0], len = 9, angleDeg = 22 } = {}) {
    this.len = len;
    const tanA = Math.tan(THREE.MathUtils.degToRad(angleDeg));
    const geo = new THREE.ConeGeometry(len * tanA, len, 28, 1, true);
    geo.translate(0, -len / 2, 0);
    geo.rotateX(-Math.PI / 2); // apex at origin, opening toward +Z
    this.mat = new THREE.ShaderMaterial({
      vertexShader: CONE_VS, fragmentShader: CONE_FS, transparent: true, depthWrite: false, depthTest: false,
      blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      uniforms: {
        uColor: { value: new THREE.Vector3(...color) }, uIntensity: { value: 0 }, uApex: { value: new THREE.Vector3() }, uDir: { value: new THREE.Vector3(0, 0, 1) },
        uLen: { value: len }, uTan: { value: tanA }, tDepth: { value: null }, uRes: { value: new THREE.Vector2(1, 1) }, uNear: { value: 0.05 }, uFar: { value: 120 }, uTime: { value: 0 }, uCam: { value: new THREE.Vector3() },
      },
    });
    this.mesh = new THREE.Mesh(geo, this.mat);
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
  }
  set(apex, dir, intensity) {
    this.mesh.position.copy(apex);
    this.mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir.clone().normalize());
    this.mat.uniforms.uApex.value.copy(apex);
    this.mat.uniforms.uDir.value.copy(dir).normalize();
    this.mat.uniforms.uIntensity.value = intensity;
    this.mesh.visible = intensity > 1e-4;
  }
}

const DUST_VS = /* glsl */`
attribute float aSeed;
uniform vec3 uCam; uniform float uTime; uniform float uBox; uniform float uScale;
varying float vSeed; varying vec3 vW; varying float vViewZ;
void main() {
  vec3 drift = vec3(sin(uTime * 0.07 + aSeed * 6.0) * 0.4, -uTime * 0.012 + sin(uTime * 0.11 + aSeed * 3.0) * 0.2, cos(uTime * 0.05 + aSeed * 4.0) * 0.4);
  vec3 p = position + drift;
  p = uCam + mod(p - uCam + uBox * 0.5, uBox) - uBox * 0.5;
  vW = p; vSeed = aSeed;
  vec4 mv = viewMatrix * vec4(p, 1.0);
  vViewZ = -mv.z;
  gl_Position = projectionMatrix * mv;
  gl_PointSize = clamp(uScale * (0.6 + aSeed) / max(0.2, vViewZ), 0.5, 7.0);
}`;
const DUST_FS = /* glsl */`
uniform vec3 uApex; uniform vec3 uDir; uniform float uTan; uniform float uFlash; uniform float uAmbient;
uniform sampler2D tDepth; uniform vec2 uRes; uniform float uNear; uniform float uFar;
varying float vSeed; varying vec3 vW; varying float vViewZ;
float lin(float d) { float z = d * 2.0 - 1.0; return (2.0 * uNear * uFar) / (uFar + uNear - z * (uFar - uNear)); }
void main() {
  vec2 c = gl_PointCoord - 0.5; float r = dot(c, c); if (r > 0.25) discard;
  float sceneZ = lin(texture2D(tDepth, gl_FragCoord.xy / uRes).r);
  if (vViewZ > sceneZ) discard;
  vec3 rel = vW - uApex; float t = dot(rel, uDir);
  float rad = length(rel - uDir * t) / max(0.05, t * uTan);
  float inBeam = t > 0.0 ? clamp(1.0 - rad, 0.0, 1.0) * exp(-t * 0.25) : 0.0;
  float b = inBeam * uFlash + uAmbient;
  float a = (1.0 - r * 4.0) * b * (0.4 + vSeed);
  gl_FragColor = vec4(vec3(0.95, 0.97, 1.0) * a, 1.0);
}`;

export class Dust {
  constructor(scene, count = 300) {
    const pos = new Float32Array(count * 3), seed = new Float32Array(count);
    for (let i = 0; i < count; i++) { pos[i * 3] = (Math.random() - 0.5) * 7; pos[i * 3 + 1] = (Math.random() - 0.5) * 7; pos[i * 3 + 2] = (Math.random() - 0.5) * 7; seed[i] = Math.random(); }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
    this.mat = new THREE.ShaderMaterial({
      vertexShader: DUST_VS, fragmentShader: DUST_FS, transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending,
      uniforms: {
        uCam: { value: new THREE.Vector3() }, uTime: { value: 0 }, uBox: { value: 7 }, uScale: { value: 3 },
        uApex: { value: new THREE.Vector3() }, uDir: { value: new THREE.Vector3(0, 0, 1) }, uTan: { value: 0.4 }, uFlash: { value: 0 }, uAmbient: { value: 0 },
        tDepth: { value: null }, uRes: { value: new THREE.Vector2(1, 1) }, uNear: { value: 0.05 }, uFar: { value: 120 },
      },
    });
    this.points = new THREE.Points(geo, this.mat);
    this.points.frustumCulled = false;
    scene.add(this.points);
  }
}

export class Volumetrics {
  constructor(game) {
    this.g = game;
    this.scene = game.volumeScene;
    this.flash = new VolumeCone(this.scene, { color: [0.86, 0.93, 1.0], len: 10, angleDeg: 21 });
    this.car = new VolumeCone(this.scene, { color: [1.0, 0.92, 0.75], len: 16, angleDeg: 18 });
    this.dust = new Dust(this.scene, game.q.dust);
  }
  update(dt, time) {
    const g = this.g, post = g.post, cam = g.camera;
    const depth = post.rtScene ? post.rtScene.depthTexture : null;
    const res = post.rtVol ? new THREE.Vector2(post.rtVol.width, post.rtVol.height) : new THREE.Vector2(1, 1);
    for (const m of [this.flash.mat, this.car.mat, this.dust.mat]) {
      m.uniforms.tDepth.value = depth; m.uniforms.uRes.value.copy(res); m.uniforms.uNear.value = cam.near; m.uniforms.uFar.value = cam.far;
      if (m.uniforms.uTime) m.uniforms.uTime.value = time;
      if (m.uniforms.uCam) m.uniforms.uCam.value.copy(cam.position);
    }
    const fl = g.flashlight;
    // beam intensity scales with exposure so it reads like real footage of a torch in dusty air
    const I = fl.on ? fl.level * 0.0042 * fl.baseIntensity : 0;
    this.flash.set(fl.pos, fl.dir, I);
    const d = this.dust.mat.uniforms;
    d.uApex.value.copy(fl.pos); d.uDir.value.copy(fl.dir); d.uTan.value = Math.tan(THREE.MathUtils.degToRad(19));
    d.uFlash.value = fl.on ? fl.level * 2.2 : 0;
    const lux = g.world.lightLevel(g.player.pos.clone().add(new THREE.Vector3(0, 1.2, 0)));
    d.uAmbient.value = Math.min(0.02, lux * 0.00025);
    void dt;
  }
}
