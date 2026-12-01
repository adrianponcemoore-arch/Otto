// Surface materials: MeshStandardMaterial patched with
//  - texture-bombing anti-tiling (IQ "technique 3", 2 taps per map)
//  - packed ORM sampling
//  - baked lightmaps (log-encoded lux) with per-fixture modulation so individual
//    fluorescent tubes can stutter / die while the bounce light they produced dims
//  - L1 irradiance-probe volume lighting for dynamic objects (props, entity)
//  - procedural dust on horizontal surfaces, macro albedo variation, puddles
//  - specular occlusion from lightmap brightness
//  - second render target output (normal, reflectivity, roughness) for SSAO / SSR

import * as THREE from 'three';

export const FIXTURE_TEX_W = 256, FIXTURE_TEX_H = 4;

// Global per-fixture intensity table (R channel, 1 = nominal baked output).
export const fixtureTable = (() => {
  const data = new Uint8Array(FIXTURE_TEX_W * FIXTURE_TEX_H * 4).fill(255);
  const tex = new THREE.DataTexture(data, FIXTURE_TEX_W, FIXTURE_TEX_H, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.minFilter = THREE.NearestFilter; tex.magFilter = THREE.NearestFilter;
  tex.needsUpdate = true;
  return {
    tex, data, dirty: false,
    set(id, v) {
      const b = Math.max(0, Math.min(255, Math.round(v * 255)));
      if (data[id * 4] !== b) { data[id * 4] = b; this.dirty = true; }
    },
    get(id) { return data[id * 4] / 255; },
    flush() { if (this.dirty) { tex.needsUpdate = true; this.dirty = false; } },
  };
})();

const VERT_PARS = /* glsl */`
varying vec3 vWPos;
varying vec3 vWNormal;
#ifdef USE_BAKED_LM
  attribute vec2 uv1;
  varying vec2 vLmUv;
  #ifdef USE_LM_RECT
    attribute vec4 aLmRect;
  #endif
#endif
#ifdef USE_FIXTURE_EMIT
  attribute float aFixtureId;
  uniform sampler2D uFixtures;
  varying float vEmitScale;
#endif
`;

const VERT_MAIN = /* glsl */`
{
  vec4 ahW = vec4(transformed, 1.0);
  #ifdef USE_INSTANCING
    ahW = instanceMatrix * ahW;
  #endif
  ahW = modelMatrix * ahW;
  vWPos = ahW.xyz;
  vWNormal = normalize(inverseTransformDirection(transformedNormal, viewMatrix));
  #ifdef USE_BAKED_LM
    #ifdef USE_LM_RECT
      vLmUv = aLmRect.xy + uv1 * aLmRect.zw;
    #else
      vLmUv = uv1;
    #endif
  #endif
  #ifdef USE_FIXTURE_EMIT
    int fid = int(aFixtureId + 0.5);
    vEmitScale = texelFetch(uFixtures, ivec2(fid % ${FIXTURE_TEX_W}, fid / ${FIXTURE_TEX_W}), 0).r;
  #endif
}
`;

const FRAG_PARS = /* glsl */`
layout(location = 1) out highp vec4 gInfo;
varying vec3 vWPos;
varying vec3 vWNormal;
uniform float uDesat;
uniform vec4 uMacro;      // x: albedo variation, y: roughness variation, z: macro scale, w: grime
uniform float uDust;
uniform float uPuddle;
uniform float uWet;
uniform float uReflect;   // base SSR reflectivity (tile, polished floor)
uniform float uAOStrength;
uniform float uEnvSpecOcc;
uniform vec3 uSheen;
#ifdef USE_BAKED_LM
  varying vec2 vLmUv;
  uniform sampler2D uLM;
  uniform sampler2D uLMId;
  uniform vec2 uLMSize;
  uniform vec2 uLMEnc;    // eps, log2(1+max/eps)
  uniform float uLMScale;
  uniform float uZoneAvg; // average irradiance of the module (for specular occlusion)
#endif
#if defined(USE_BAKED_LM) || defined(USE_PROBES)
  uniform sampler2D uFixtures;
  uniform vec3 uIdBases;
  uniform float uIdSlot;
  float ahFixture(float localId) {
    if (localId > 254.5) return 1.0;
    float slot = floor(localId / uIdSlot + 0.001);
    float idx = localId - slot * uIdSlot;
    float base = slot < 0.5 ? uIdBases.x : (slot < 1.5 ? uIdBases.y : uIdBases.z);
    int gid = int(base + idx + 0.5);
    return texelFetch(uFixtures, ivec2(gid % ${FIXTURE_TEX_W}, gid / ${FIXTURE_TEX_W}), 0).r;
  }
  float ahModFromTexel(vec4 t) {
    float id1 = floor(t.r * 255.0 + 0.5), id2 = floor(t.g * 255.0 + 0.5);
    float pk = floor(t.b * 255.0 + 0.5);
    float f1 = floor(pk / 16.0) / 15.0, f2 = mod(pk, 16.0) / 15.0;
    return clamp(1.0 - f1 * (1.0 - ahFixture(id1)) - f2 * (1.0 - ahFixture(id2)), 0.0, 1.0);
  }
#endif
#ifdef USE_BAKED_LM
  float ahModAt(ivec2 p) {
    p = clamp(p, ivec2(0), ivec2(uLMSize) - 1);
    return ahModFromTexel(texelFetch(uLMId, p, 0));
  }
  vec3 ahLightmap(vec2 uv) {
    vec3 c = texture2D(uLM, uv).rgb;
    vec3 E = uLMEnc.x * (exp2(c * uLMEnc.y) - 1.0);
    vec2 tc = uv * uLMSize - 0.5;
    ivec2 i0 = ivec2(floor(tc)); vec2 f = fract(tc);
    float m = mix(mix(ahModAt(i0), ahModAt(i0 + ivec2(1, 0)), f.x), mix(ahModAt(i0 + ivec2(0, 1)), ahModAt(i0 + ivec2(1, 1)), f.x), f.y);
    return E * m * uLMScale;
  }
#endif
#ifdef USE_PROBES
  uniform highp sampler3D uProbe0;
  uniform highp sampler3D uProbe1;
  uniform highp sampler3D uProbe2;
  uniform highp sampler3D uProbeId;
  uniform mat4 uProbeInv;
  uniform vec3 uProbeOrigin;
  uniform vec3 uProbeSpacing;
  uniform vec3 uProbeDims;
  uniform float uProbeScale;
  vec3 ahProbe(vec3 wpos, vec3 wn) {
    vec3 lp = (uProbeInv * vec4(wpos, 1.0)).xyz;
    vec3 ln = normalize(mat3(uProbeInv) * wn);
    vec3 tc = ((lp - uProbeOrigin) / uProbeSpacing + 0.5) / uProbeDims;
    vec4 s0 = texture(uProbe0, tc), s1 = texture(uProbe1, tc), s2 = texture(uProbe2, tc);
    vec3 a = s0.rgb;
    vec3 bx = vec3(s0.a, s1.r, s1.g);
    vec3 by = vec3(s1.b, s1.a, s2.r);
    vec3 bz = vec3(s2.g, s2.b, s2.a);
    vec3 E = max(a + bx * ln.x + by * ln.y + bz * ln.z, vec3(0.0));
    vec3 tci = clamp(tc, 0.5 / uProbeDims, 1.0 - 0.5 / uProbeDims);
    float m = ahModFromTexel(texture(uProbeId, tci));
    return E * m * uProbeScale;
  }
#endif
float ahHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }
float ahVNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(ahHash(i), ahHash(i + vec2(1, 0)), u.x), mix(ahHash(i + vec2(0, 1)), ahHash(i + vec2(1, 1)), u.x), u.y);
}
float ahFbm(vec2 p) { return ahVNoise(p) * 0.55 + ahVNoise(p * 2.13 + 7.1) * 0.3 + ahVNoise(p * 4.37 + 3.3) * 0.15; }
vec2 encodeOct(vec3 n) {
  n /= (abs(n.x) + abs(n.y) + abs(n.z));
  vec2 e = n.z >= 0.0 ? n.xy : (1.0 - abs(n.yx)) * vec2(n.x >= 0.0 ? 1.0 : -1.0, n.y >= 0.0 ? 1.0 : -1.0);
  return e * 0.5 + 0.5;
}
// anti-tiling state shared by every map of the material
vec2 ntOffA, ntOffB; float ntF; vec2 ntDx, ntDy;
void ahNoTileSetup(vec2 uv) {
  float k = ahVNoise(uv * 0.21) * 0.7 + ahVNoise(uv * 0.53) * 0.3;
  float l = k * 8.0;
  ntF = fract(l);
  float ia = floor(l), ib = ia + 1.0;
  ntOffA = sin(vec2(3.0, 7.0) * ia);
  ntOffB = sin(vec2(3.0, 7.0) * ib);
  ntDx = dFdx(uv); ntDy = dFdy(uv);
}
vec4 ahSample(sampler2D s, vec2 uv) {
  #ifdef ANTI_TILE
    vec4 a = textureGrad(s, uv + ntOffA, ntDx, ntDy);
    vec4 b = textureGrad(s, uv + ntOffB, ntDx, ntDy);
    vec4 d = a - b;
    return mix(a, b, smoothstep(0.2, 0.8, ntF - 0.1 * (d.x + d.y + d.z)));
  #else
    return texture2D(s, uv);
  #endif
}
`;

const FRAG_MAP = /* glsl */`
float ahPuddle = 0.0;
float ahDustM = 0.0;
#ifdef USE_MAP
  ahNoTileSetup(vMapUv);
  vec4 sampledDiffuseColor = ahSample(map, vMapUv);
  sampledDiffuseColor.rgb = mix(sampledDiffuseColor.rgb, vec3(dot(sampledDiffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722))), uDesat);
  diffuseColor *= sampledDiffuseColor;
#endif
{
  vec2 mp = (vWPos.xz + vWPos.yy * 0.37) * uMacro.z;
  float mn = ahFbm(mp);
  diffuseColor.rgb *= 1.0 + (mn - 0.5) * uMacro.x;
  // grime: darker, browner low on walls and in large blotches
  float gr = smoothstep(0.55, 0.85, ahFbm(mp * 0.35 + 11.0)) * uMacro.w;
  diffuseColor.rgb *= mix(vec3(1.0), vec3(0.78, 0.74, 0.66), gr);
  float up = vWNormal.y;
  if (uDust > 0.0) {
    ahDustM = smoothstep(0.55, 0.95, up) * uDust * (0.55 + 0.45 * ahFbm(vWPos.xz * 3.1));
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.32, 0.30, 0.27), ahDustM * 0.6);
  }
  if (uPuddle > 0.0 && up > 0.85) {
    float pn = ahFbm(vWPos.xz * 0.33 + 4.0) * 0.75 + ahFbm(vWPos.xz * 1.7) * 0.25;
    ahPuddle = smoothstep(0.58, 0.64, pn) * uPuddle;
    float damp = smoothstep(0.50, 0.60, pn) * uPuddle;
    diffuseColor.rgb *= mix(1.0, 0.62, max(damp * 0.6, ahPuddle));
  }
}
`;

const FRAG_ROUGH = /* glsl */`
float roughnessFactor = roughness;
float metalnessFactor = metalness;
float ahTexAO = 1.0;
#ifdef USE_ROUGHNESSMAP
  vec4 ahORM = ahSample(roughnessMap, vRoughnessMapUv);
  ahTexAO = ahORM.r;
  roughnessFactor *= ahORM.g;
  metalnessFactor *= ahORM.b;
#endif
roughnessFactor = clamp(roughnessFactor * (1.0 + (ahFbm(vWPos.xz * uMacro.z * 1.7 + vWPos.yy) - 0.5) * uMacro.y), 0.03, 1.0);
roughnessFactor = mix(roughnessFactor, 1.0, ahDustM);
roughnessFactor *= 1.0 - uWet * 0.55;
roughnessFactor = mix(roughnessFactor, 0.035, ahPuddle);
`;

const FRAG_NORMAL = /* glsl */`
#if defined( USE_NORMALMAP_TANGENTSPACE )
  vec3 mapN = ahSample(normalMap, vNormalMapUv).xyz * 2.0 - 1.0;
  mapN.xy *= normalScale * (1.0 - ahPuddle * 0.9) * (1.0 - ahDustM * 0.5);
  normal = normalize(tbn * mapN);
#endif
`;

const FRAG_LIGHTS_MAPS = /* glsl */`
float ahSpecOcc = 1.0;
#if defined( RE_IndirectDiffuse )
  #ifdef USE_BAKED_LM
    vec3 ahLM = ahLightmap(vLmUv);
    irradiance += ahLM;
    ahSpecOcc = clamp(dot(ahLM, vec3(0.2126, 0.7152, 0.0722)) / max(1.0, uZoneAvg), 0.02, 2.0);
  #endif
  #ifdef USE_PROBES
    vec3 ahPR = ahProbe(vWPos, normalize(vWNormal));
    irradiance += ahPR;
  #endif
#endif
#if defined( USE_ENVMAP ) && defined( RE_IndirectSpecular )
  vec3 iblRadiance = getIBLRadiance( geometryViewDir, geometryNormal, material.roughness );
  radiance += iblRadiance * mix(1.0, ahSpecOcc, uEnvSpecOcc);
#endif
`;

const FRAG_AO = /* glsl */`
{
  float ambientOcclusion = mix(1.0, ahTexAO, uAOStrength);
  reflectedLight.indirectDiffuse *= ambientOcclusion;
  #if defined( USE_ENVMAP )
    float dotNV = saturate( dot( geometryNormal, geometryViewDir ) );
    reflectedLight.indirectSpecular *= computeSpecularOcclusion( dotNV, ambientOcclusion, material.roughness );
  #endif
  // fabric / dusty sheen (retro-reflective grazing brightening)
  float ahFr = pow(1.0 - saturate(dot(geometryNormal, geometryViewDir)), 4.0);
  reflectedLight.indirectDiffuse += uSheen * ahFr * reflectedLight.indirectDiffuse;
}
`;

const FRAG_GINFO = /* glsl */`
{
  float ahRefl = clamp(uReflect * (1.0 - roughnessFactor) + ahPuddle * 0.9 + uWet * 0.3, 0.0, 1.0);
  gInfo = vec4(encodeOct(normalize(normal)), ahRefl, roughnessFactor);
}
`;

function patchShader(shader, mat) {
  const u = mat.userData.ah;
  Object.assign(shader.uniforms, u);
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\n' + VERT_PARS)
    .replace('#include <fog_vertex>', '#include <fog_vertex>\n' + VERT_MAIN);
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', '#include <common>\n' + FRAG_PARS)
    .replace('#include <map_fragment>', FRAG_MAP)
    .replace('#include <roughnessmap_fragment>', FRAG_ROUGH)
    .replace('#include <metalnessmap_fragment>', '')
    .replace('#include <normal_fragment_maps>', FRAG_NORMAL)
    .replace('#include <lights_fragment_maps>', FRAG_LIGHTS_MAPS)
    .replace('#include <aomap_fragment>', FRAG_AO)
    .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n#ifdef USE_FIXTURE_EMIT\n totalEmissiveRadiance *= vEmitScale;\n#endif\n')
    .replace('#include <dithering_fragment>', '#include <dithering_fragment>\n' + FRAG_GINFO);
  if (shader.fragmentShader.includes('USE_FIXTURE_EMIT')) {
    shader.fragmentShader = shader.fragmentShader.replace('varying vec3 vWNormal;', 'varying vec3 vWNormal;\n#ifdef USE_FIXTURE_EMIT\nvarying float vEmitScale;\n#endif');
  }
}

const EMPTY_3D = (() => {
  const t = new THREE.Data3DTexture(new Uint16Array(4), 1, 1, 1);
  t.format = THREE.RGBAFormat; t.type = THREE.HalfFloatType; t.needsUpdate = true;
  return t;
})();
const EMPTY_3D_ID = (() => {
  const t = new THREE.Data3DTexture(new Uint8Array([255, 255, 0, 0]), 1, 1, 1);
  t.format = THREE.RGBAFormat; t.type = THREE.UnsignedByteType; t.needsUpdate = true;
  return t;
})();
const EMPTY_2D = (() => {
  const t = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
  t.needsUpdate = true; return t;
})();
const EMPTY_ID = (() => {
  const t = new THREE.DataTexture(new Uint8Array([255, 255, 0, 255]), 1, 1);
  t.minFilter = THREE.NearestFilter; t.magFilter = THREE.NearestFilter; t.needsUpdate = true; return t;
})();

/**
 * Create a patched surface material.
 * opts: { tex: set from Assets (albedo/normal/orm), color, roughness, metalness, desat, macro, dust, puddle,
 *         wet, reflect, normalScale, emissive, emissiveIntensity, lightmap: bake|null, probes: bake|null,
 *         lmRect, fixtureEmit, side, transparent, opacity, envMap, envMapIntensity, sheen, antiTile }
 */
export function createSurface(opts = {}) {
  const t = opts.tex || {};
  const m = new THREE.MeshStandardMaterial({
    color: opts.color !== undefined ? opts.color : 0xffffff,
    roughness: opts.roughness !== undefined ? opts.roughness : 1,
    metalness: opts.metalness !== undefined ? opts.metalness : 0,
    map: t.albedo || null,
    normalMap: t.normal || null,
    roughnessMap: t.orm || null,
    emissive: opts.emissive !== undefined ? opts.emissive : 0x000000,
    emissiveIntensity: opts.emissiveIntensity !== undefined ? opts.emissiveIntensity : 1,
    side: opts.side || THREE.FrontSide,
    transparent: !!opts.transparent,
    opacity: opts.opacity !== undefined ? opts.opacity : 1,
    envMap: opts.envMap || null,
    envMapIntensity: opts.envMapIntensity !== undefined ? opts.envMapIntensity : 1,
    flatShading: !!opts.flatShading,
  });
  if (opts.colorLinear) m.color.setRGB(opts.colorLinear[0], opts.colorLinear[1], opts.colorLinear[2], THREE.LinearSRGBColorSpace);
  if (opts.emissiveLinear) m.emissive.setRGB(opts.emissiveLinear[0], opts.emissiveLinear[1], opts.emissiveLinear[2], THREE.LinearSRGBColorSpace);
  if (t.normal) {
    const ns = opts.normalScale !== undefined ? opts.normalScale : 1;
    // KTX2 textures are stored top-down (no flipY): invert green to keep the tangent frame right
    m.normalScale.set(ns, -ns);
  }
  const lm = opts.lightmap || null;
  const pr = opts.probes || null;
  m.userData.ah = {
    uDesat: { value: opts.desat || 0 },
    uMacro: { value: new THREE.Vector4(...(opts.macro || [0.12, 0.25, 0.35, 0.0])) },
    uDust: { value: opts.dust || 0 },
    uPuddle: { value: opts.puddle || 0 },
    uWet: { value: opts.wet || 0 },
    uReflect: { value: opts.reflect || 0 },
    uAOStrength: { value: opts.aoStrength !== undefined ? opts.aoStrength : 1 },
    uEnvSpecOcc: { value: opts.envSpecOcc !== undefined ? opts.envSpecOcc : 1 },
    uSheen: { value: new THREE.Vector3(...(opts.sheen || [0, 0, 0])) },
    uFixtures: { value: fixtureTable.tex },
    uIdBases: { value: new THREE.Vector3(...(opts.idBases || [0, 0, 0])) },
    uIdSlot: { value: opts.idSlot || 256 },
    uLM: { value: lm ? lm.lmTex : EMPTY_2D },
    uLMId: { value: lm ? lm.idTex : EMPTY_ID },
    uLMSize: { value: new THREE.Vector2(lm ? lm.width : 1, lm ? lm.height : 1) },
    uLMEnc: { value: new THREE.Vector2(lm ? lm.eps : 1, lm ? lm.logRange : 1) },
    uLMScale: { value: opts.lmScale !== undefined ? opts.lmScale : 1 },
    uZoneAvg: { value: lm ? lm.avgIrradiance : 50 },
    uProbe0: { value: pr ? pr.probeTex[0] : EMPTY_3D },
    uProbe1: { value: pr ? pr.probeTex[1] : EMPTY_3D },
    uProbe2: { value: pr ? pr.probeTex[2] : EMPTY_3D },
    uProbeId: { value: pr ? pr.probeTex[3] : EMPTY_3D_ID },
    uProbeInv: { value: opts.probeInv ? opts.probeInv.clone() : new THREE.Matrix4() },
    uProbeOrigin: { value: pr ? new THREE.Vector3(...pr.probeOrigin) : new THREE.Vector3() },
    uProbeSpacing: { value: pr ? new THREE.Vector3(...pr.probeSpacing) : new THREE.Vector3(1, 1, 1) },
    uProbeDims: { value: pr ? new THREE.Vector3(...pr.probeDims) : new THREE.Vector3(1, 1, 1) },
    uProbeScale: { value: opts.probeScale !== undefined ? opts.probeScale : 1 },
  };
  m.defines = m.defines || {};
  if (lm) m.defines.USE_BAKED_LM = '';
  if (lm && opts.lmRect) m.defines.USE_LM_RECT = '';
  if (pr) m.defines.USE_PROBES = '';
  if (opts.fixtureEmit) m.defines.USE_FIXTURE_EMIT = '';
  if (opts.antiTile && t.albedo) m.defines.ANTI_TILE = '';
  m.onBeforeCompile = (shader) => patchShader(shader, m);
  const key = Object.keys(m.defines).sort().join('|');
  m.customProgramCacheKey = () => 'ah:' + key;
  m.userData.opts = opts;
  return m;
}

/** Update the probe volume + transform used by a dynamic material (e.g. when the entity changes module). */
export function setProbeVolume(mat, bake, invMatrix, idBases) {
  const u = mat.userData.ah;
  if (!u || !bake) return;
  if (!('USE_PROBES' in mat.defines)) { mat.defines.USE_PROBES = ''; mat.needsUpdate = true; const key = Object.keys(mat.defines).sort().join('|'); mat.customProgramCacheKey = () => 'ah:' + key; }
  u.uProbe0.value = bake.probeTex[0]; u.uProbe1.value = bake.probeTex[1]; u.uProbe2.value = bake.probeTex[2]; u.uProbeId.value = bake.probeTex[3];
  u.uProbeOrigin.value.set(...bake.probeOrigin); u.uProbeSpacing.value.set(...bake.probeSpacing); u.uProbeDims.value.set(...bake.probeDims);
  u.uProbeInv.value.copy(invMatrix);
  if (idBases) u.uIdBases.value.set(...idBases);
}

// Shared snippet so custom ShaderMaterials (decals, volumetrics) also write the info target.
export const GINFO_DECL = 'layout(location = 1) out highp vec4 gInfo;\n';
