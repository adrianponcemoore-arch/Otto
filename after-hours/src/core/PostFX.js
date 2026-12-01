// Camera simulation post-processing.
//
// Frame graph:
//   main pass (MRT: HDR colour + gInfo[normal.xy, reflectivity, roughness] + depth)
//   → AO (SAO-style, depth+normal, bilateral blur)        [medium+]
//   → SSR (screen-space reflections for wet floor / tile) [high+]
//   → volumetric pass (light cones + dust, depth-faded)   [half res, additive]
//   → luminance metering (centre-weighted log average, mip-reduced)
//   → exposure adaptation (1x1 ping-pong, slow like a phone camera)
//   → bloom / veiling glare mip chain (no threshold: physically a lens scatter term)
//   → final: motion blur, DOF, lens distortion, chromatic aberration, flare ghosts,
//            exposure, sensor noise (shot + read noise scaled by ISO gain), AgX tone
//            mapping with phone-style black crush, vignette, VHS mode, dither.

import * as THREE from 'three';

const FS_VERT = /* glsl */`
out vec2 vUv;
void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

const COMMON = /* glsl */`
float linearizeDepth(float d, float n, float f) { float z = d * 2.0 - 1.0; return (2.0 * n * f) / (f + n - z * (f - n)); }
vec3 viewPosFromDepth(vec2 uv, float d, mat4 projInv) {
  vec4 p = projInv * vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
  return p.xyz / p.w;
}
vec3 decodeOct(vec2 e) {
  e = e * 2.0 - 1.0;
  vec3 v = vec3(e.xy, 1.0 - abs(e.x) - abs(e.y));
  if (v.z < 0.0) v.xy = (1.0 - abs(v.yx)) * vec2(v.x >= 0.0 ? 1.0 : -1.0, v.y >= 0.0 ? 1.0 : -1.0);
  return normalize(v);
}
float hash12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
vec3 hash32(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973)); p3 += dot(p3, p3.yxz + 33.33); return fract((p3.xxy + p3.yzz) * p3.zyx); }
float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
`;

function fsMaterial(frag, uniforms = {}, defines = {}) {
  return new THREE.ShaderMaterial({
    vertexShader: FS_VERT,
    fragmentShader: COMMON + frag,
    uniforms,
    defines,
    depthTest: false,
    depthWrite: false,
  });
}

// ------------------------------------------------------------------ AO
const AO_FRAG = /* glsl */`
in vec2 vUv;
uniform sampler2D tDepth; uniform sampler2D tInfo;
uniform mat4 projInv; uniform mat4 proj; uniform vec2 resolution; uniform float radius; uniform float intensity; uniform float frame;
void main() {
  float d = texture(tDepth, vUv).r;
  if (d >= 0.99999) { gl_FragColor = vec4(1.0); return; }
  vec3 P = viewPosFromDepth(vUv, d, projInv);
  vec3 N = decodeOct(texture(tInfo, vUv).rg);
  float ang = hash12(gl_FragCoord.xy + frame * 17.0) * 6.2831853;
  float occ = 0.0;
  const int S = 10;
  // projected radius (pixels) of world-space radius
  float pr = radius * proj[1][1] / max(0.1, -P.z) * 0.5;
  pr = clamp(pr, 0.0025, 0.25);
  for (int i = 0; i < S; i++) {
    float t = (float(i) + 0.5) / float(S);
    float a = ang + t * 6.2831853 * 3.0;
    vec2 off = vec2(cos(a), sin(a)) * pr * t * vec2(resolution.y / resolution.x, 1.0);
    vec2 suv = vUv + off;
    float sd = texture(tDepth, suv).r;
    vec3 S3 = viewPosFromDepth(suv, sd, projInv);
    vec3 v = S3 - P;
    float vv = dot(v, v);
    float vn = dot(v, N);
    float f = max(0.0, radius * radius - vv);
    occ += f * f * f * max((vn - 0.01) / (0.01 + vv), 0.0);
  }
  occ = occ * 5.0 / (radius * radius * radius * radius * radius * radius * float(S));
  float ao = clamp(1.0 - occ * intensity, 0.0, 1.0);
  gl_FragColor = vec4(ao, -P.z, 0.0, 1.0);
}`;

const BLUR_FRAG = /* glsl */`
in vec2 vUv;
uniform sampler2D tAO; uniform vec2 dir; uniform vec2 texel;
void main() {
  vec2 c = texture(tAO, vUv).rg;
  float sum = c.r, w = 1.0;
  for (int i = -3; i <= 3; i++) {
    if (i == 0) continue;
    vec2 s = texture(tAO, vUv + dir * texel * float(i) * 1.5).rg;
    float wd = exp(-abs(s.g - c.g) / max(0.05, c.g * 0.04)) * exp(-float(i * i) / 8.0);
    sum += s.r * wd; w += wd;
  }
  gl_FragColor = vec4(sum / w, c.g, 0.0, 1.0);
}`;

// ------------------------------------------------------------------ SSR
const SSR_FRAG = /* glsl */`
in vec2 vUv;
uniform sampler2D tColor; uniform sampler2D tDepth; uniform sampler2D tInfo;
uniform mat4 proj; uniform mat4 projInv; uniform vec2 resolution; uniform float frame; uniform float cnear; uniform float cfar;
void main() {
  vec4 info = texture(tInfo, vUv);
  float refl = info.b;
  float rough = info.a;
  if (refl < 0.02 || rough > 0.6) { gl_FragColor = vec4(0.0); return; }
  float d = texture(tDepth, vUv).r;
  if (d >= 0.99999) { gl_FragColor = vec4(0.0); return; }
  vec3 P = viewPosFromDepth(vUv, d, projInv);
  vec3 N = decodeOct(info.rg);
  vec3 V = normalize(P);
  // rough surfaces: jitter the reflection direction (cheap glossy approximation)
  vec3 jit = (hash32(gl_FragCoord.xy + frame) - 0.5) * rough * rough * 0.9;
  vec3 R = normalize(reflect(V, normalize(N + jit)));
  if (R.z > 0.25) { gl_FragColor = vec4(0.0); return; }
  float maxDist = 14.0;
  vec3 endP = P + R * maxDist;
  if (endP.z > -cnear) endP = P + R * ((-cnear - P.z) / R.z) * 0.98;
  vec4 h0 = proj * vec4(P, 1.0); vec4 h1 = proj * vec4(endP, 1.0);
  vec2 s0 = h0.xy / h0.w * 0.5 + 0.5, s1 = h1.xy / h1.w * 0.5 + 0.5;
  float k0 = 1.0 / h0.w, k1 = 1.0 / h1.w;
  vec3 q0 = P * k0, q1 = endP * k1;
  const int STEPS = 28;
  float jitter = hash12(gl_FragCoord.xy * 1.37 + frame);
  vec2 hitUV = vec2(-1.0); float hitT = 0.0;
  float tPrev = 0.0;
  for (int i = 1; i <= STEPS; i++) {
    float t = (float(i) + jitter - 1.0) / float(STEPS);
    t = t * t; // denser near origin
    vec2 suv = mix(s0, s1, t);
    if (suv.x < 0.0 || suv.x > 1.0 || suv.y < 0.0 || suv.y > 1.0) break;
    float rayZ = mix(q0.z, q1.z, t) / mix(k0, k1, t);
    float sceneZ = -linearizeDepth(texture(tDepth, suv).r, cnear, cfar);
    float thick = 0.06 + abs(rayZ) * 0.025;
    if (rayZ < sceneZ && rayZ > sceneZ - thick) {
      // binary refine
      float a = tPrev, b = t;
      for (int j = 0; j < 4; j++) {
        float m = 0.5 * (a + b);
        vec2 muv = mix(s0, s1, m);
        float mz = mix(q0.z, q1.z, m) / mix(k0, k1, m);
        float sz = -linearizeDepth(texture(tDepth, muv).r, cnear, cfar);
        if (mz < sz) b = m; else a = m;
      }
      hitT = b; hitUV = mix(s0, s1, b);
      break;
    }
    tPrev = t;
  }
  if (hitUV.x < 0.0) { gl_FragColor = vec4(0.0); return; }
  vec2 e = smoothstep(0.0, 0.12, hitUV) * smoothstep(0.0, 0.12, 1.0 - hitUV);
  float conf = e.x * e.y * (1.0 - hitT) * (1.0 - smoothstep(0.25, 0.6, rough));
  float fres = mix(0.04, 1.0, pow(1.0 - max(0.0, dot(-V, N)), 5.0));
  vec3 col = textureLod(tColor, hitUV, rough * 4.0).rgb;
  gl_FragColor = vec4(col, conf * clamp(refl + fres * refl * 2.0, 0.0, 1.0));
}`;

// ------------------------------------------------------------------ luminance metering
const LUM_FRAG = /* glsl */`
in vec2 vUv;
uniform sampler2D tColor;
void main() {
  vec3 c = texture(tColor, vUv).rgb;
  float L = clamp(luma(c), 1e-4, 4000.0);
  vec2 d = vUv - 0.5;
  float w = exp(-dot(d, d) * 7.0) + 0.15; // centre weighted metering
  // highlight protection: bright regions pull exposure down like phone matrix metering
  w *= 1.0 + clamp(log2(L) + 1.0, 0.0, 8.0) * 0.45;
  gl_FragColor = vec4(log2(L) * w, w, 0.0, 1.0);
}`;

const ADAPT_FRAG = /* glsl */`
in vec2 vUv;
uniform sampler2D tLum; uniform sampler2D tPrev; uniform float dt; uniform float minExp; uniform float maxExp; uniform float reset; uniform float lumLevels;
void main() {
  vec2 s = textureLod(tLum, vec2(0.5), lumLevels).rg;
  float avgLog = s.x / max(1e-5, s.y);
  float avgL = exp2(avgLog);
  // auto-key: darker scenes are allowed to stay darker (like real low-light footage)
  float key = 1.03 - 2.0 / (2.0 + log(avgL + 1.0) / log(10.0));
  key = clamp(key, 0.05, 0.15);
  float target = clamp(key / avgL, minExp, maxExp);
  float prev = texture(tPrev, vec2(0.5)).r;
  if (reset > 0.5 || prev <= 0.0) { gl_FragColor = vec4(target, avgL, 0.0, 1.0); return; }
  float lp = log2(prev), lt = log2(target);
  // brightening (entering darkness) is slower than darkening (entering light)
  float rate = lt > lp ? 0.55 : 1.6;
  float ln = mix(lp, lt, 1.0 - exp(-dt * rate));
  gl_FragColor = vec4(exp2(ln), avgL, 0.0, 1.0);
}`;

// ------------------------------------------------------------------ bloom
const DOWN_FRAG = /* glsl */`
in vec2 vUv;
uniform sampler2D tSrc; uniform vec2 texel; uniform float karis;
vec3 s(vec2 o) { return texture(tSrc, vUv + o * texel).rgb; }
vec3 kw(vec3 c) { return c / (1.0 + luma(c) * 0.002); }
void main() {
  vec3 a = s(vec2(-2, 2)), b = s(vec2(0, 2)), c = s(vec2(2, 2));
  vec3 d = s(vec2(-2, 0)), e = s(vec2(0, 0)), f = s(vec2(2, 0));
  vec3 g = s(vec2(-2, -2)), h = s(vec2(0, -2)), i = s(vec2(2, -2));
  vec3 j = s(vec2(-1, 1)), k = s(vec2(1, 1)), l = s(vec2(-1, -1)), m = s(vec2(1, -1));
  vec3 res;
  if (karis > 0.5) {
    vec3 g0 = kw((a + b + d + e) * 0.25), g1 = kw((b + c + e + f) * 0.25), g2 = kw((d + e + g + h) * 0.25), g3 = kw((e + f + h + i) * 0.25), g4 = kw((j + k + l + m) * 0.25);
    res = g4 * 0.5 + (g0 + g1 + g2 + g3) * 0.125;
  } else {
    res = e * 0.125 + (a + c + g + i) * 0.03125 + (b + d + f + h) * 0.0625 + (j + k + l + m) * 0.125;
  }
  gl_FragColor = vec4(max(res, vec3(0.0)), 1.0);
}`;

const UP_FRAG = /* glsl */`
in vec2 vUv;
uniform sampler2D tSrc; uniform vec2 texel; uniform float radius;
void main() {
  vec2 r = texel * radius;
  vec3 c = texture(tSrc, vUv + vec2(-r.x, r.y)).rgb + texture(tSrc, vUv + vec2(0, r.y)).rgb * 2.0 + texture(tSrc, vUv + vec2(r.x, r.y)).rgb
         + texture(tSrc, vUv + vec2(-r.x, 0)).rgb * 2.0 + texture(tSrc, vUv).rgb * 4.0 + texture(tSrc, vUv + vec2(r.x, 0)).rgb * 2.0
         + texture(tSrc, vUv + vec2(-r.x, -r.y)).rgb + texture(tSrc, vUv + vec2(0, -r.y)).rgb * 2.0 + texture(tSrc, vUv + vec2(r.x, -r.y)).rgb;
  gl_FragColor = vec4(c / 16.0, 1.0);
}`;

// ------------------------------------------------------------------ final
const FINAL_FRAG = /* glsl */`
in vec2 vUv;
uniform sampler2D tColor; uniform sampler2D tDepth; uniform sampler2D tAO; uniform sampler2D tSSR; uniform sampler2D tBloom; uniform sampler2D tBloomSmall; uniform sampler2D tExposure; uniform sampler2D tVol;
uniform vec2 resolution; uniform float time; uniform float frame;
uniform mat4 projInv; uniform mat4 viewInv; uniform mat4 prevViewProj; uniform float cnear; uniform float cfar;
uniform float exposureBias; uniform float bloomStrength; uniform float flareStrength; uniform float distortion; uniform float caStrength;
uniform float vignette; uniform float grain; uniform float fear; uniform float vhs; uniform float focusDist; uniform float dofAmount;
uniform float useAO; uniform float useSSR; uniform float useMB; uniform float useVol; uniform float blackout; uniform float isoRef; uniform float aoStrength;
uniform float wbR; uniform float wbB; uniform float sharpen; uniform float hit; uniform float bloomNorm;

// ---- AgX (Troy Sobotka), matrix form from Blender / three.js
vec3 agxDefaultContrastApprox(vec3 x) {
  vec3 x2 = x * x; vec3 x4 = x2 * x2;
  return + 15.5 * x4 * x2 - 40.14 * x4 * x + 31.96 * x4 - 6.868 * x2 * x + 0.4298 * x2 + 0.1191 * x - 0.00232;
}
vec3 AgX(vec3 color) {
  const mat3 AgXInsetMatrix = mat3(0.856627153315983, 0.137318972929847, 0.11189821299995, 0.0951212405381588, 0.761241990602591, 0.0767994186031903, 0.0482516061458583, 0.101439036467562, 0.811302368396859);
  const mat3 AgXOutsetMatrix = mat3(1.1271005818144368, -0.1413297634984383, -0.14132976349843826, -0.11060664309660323, 1.157823702216272, -0.11060664309660294, -0.016493938717834573, -0.016493938717834257, 1.2519364065950405);
  const float AgxMinEv = -12.47393; const float AgxMaxEv = 4.026069;
  color = AgXInsetMatrix * color;
  color = max(color, 1e-10);
  color = log2(color);
  color = (color - AgxMinEv) / (AgxMaxEv - AgxMinEv);
  color = clamp(color, 0.0, 1.0);
  color = agxDefaultContrastApprox(color);
  color = AgXOutsetMatrix * color;
  color = pow(max(vec3(0.0), color), vec3(2.2));
  return clamp(color, 0.0, 1.0);
}
vec3 toSRGB(vec3 c) { return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }

vec2 distortUV(vec2 uv, float k) {
  vec2 c = uv - 0.5;
  c.x *= resolution.x / resolution.y;
  float r2 = dot(c, c);
  c *= 1.0 + k * r2 + k * 0.5 * r2 * r2;
  c.x /= resolution.x / resolution.y;
  return c + 0.5;
}
vec3 scene(vec2 uv) { return texture(tColor, uv).rgb; }

void main() {
  vec2 uv = vUv;
  // VHS tracking jitter / fear wobble
  if (vhs > 0.5) {
    float band = smoothstep(0.0, 0.02, abs(fract(uv.y * 0.5 - time * 0.07) - 0.5) - 0.47);
    uv.x += (hash12(vec2(floor(uv.y * 240.0), floor(time * 30.0))) - 0.5) * 0.0024;
    uv.x += (1.0 - band) * 0.006 * sin(time * 40.0 + uv.y * 30.0);
    uv.x += smoothstep(0.035, 0.0, uv.y) * 0.02 * hash12(vec2(floor(uv.y * 90.0), time));
  }
  if (fear > 0.0) {
    uv += vec2(sin(uv.y * 9.0 + time * 1.3), cos(uv.x * 7.0 + time * 1.1)) * 0.0022 * fear * fear;
  }
  uv += vec2(sin(time * 61.0), cos(time * 47.0)) * 0.004 * hit;

  float k = distortion + 0.01 * fear;
  // zoom so the distorted frame still fills the sensor (no edge smear)
  float asp = resolution.x / resolution.y;
  float rc = 0.25 * asp * asp + 0.25;
  float fit = 1.0 + k * rc + k * 0.5 * rc * rc + caStrength * rc * 2.0;
  vec2 duv = distortUV((uv - 0.5) / fit + 0.5, k);
  vec2 cdir = (duv - 0.5);
  float r2 = dot(cdir, cdir);
  float ca = caStrength * (0.6 + vhs * 2.0) * r2;

  // ---- base sample with edge-aware anti-aliasing
  vec2 px = 1.0 / resolution;
  vec3 cC = scene(duv);
  vec3 cN = scene(duv + vec2(0.0, px.y)), cS = scene(duv - vec2(0.0, px.y)), cE = scene(duv + vec2(px.x, 0.0)), cW = scene(duv - vec2(px.x, 0.0));
  float expo = texture(tExposure, vec2(0.5)).r * exp2(exposureBias);
  float lC = luma(cC) * expo, lN = luma(cN) * expo, lS = luma(cS) * expo, lE = luma(cE) * expo, lW = luma(cW) * expo;
  lC /= 1.0 + lC; lN /= 1.0 + lN; lS /= 1.0 + lS; lE /= 1.0 + lE; lW /= 1.0 + lW;
  float lMin = min(lC, min(min(lN, lS), min(lE, lW))), lMax = max(lC, max(max(lN, lS), max(lE, lW)));
  float contrast = lMax - lMin;
  vec3 col = cC;
  if (contrast > max(0.04, lMax * 0.12)) {
    vec2 dirAA = vec2(-((lN + lS) - 2.0 * lC), (lE + lW) - 2.0 * lC);
    vec2 g = normalize(vec2(-(lN - lS), lE - lW) + 1e-5);
    vec3 a = scene(duv + g * px * 0.5) + scene(duv - g * px * 0.5);
    col = mix(cC, a * 0.5, 0.6);
  }
  // phone-camera sharpening (unsharp mask)
  col += (col - (cN + cS + cE + cW) * 0.25) * sharpen;
  col = max(col, vec3(0.0));
  // chromatic aberration (R/B fringes away from the centre)
  if (ca > 0.00001) {
    col.r = mix(col.r, scene(duv + cdir * ca).r, 0.85);
    col.b = mix(col.b, scene(duv - cdir * ca).b, 0.85);
  }

  float d = texture(tDepth, duv).r;
  float lin = linearizeDepth(d, cnear, cfar);

  // ---- camera motion blur (reprojection of depth)
  if (useMB > 0.5) {
    vec4 vp = projInv * vec4(duv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0); vp /= vp.w;
    vec4 wp = viewInv * vp;
    vec4 prev = prevViewProj * vec4(wp.xyz, 1.0);
    vec2 puv = prev.xy / prev.w * 0.5 + 0.5;
    vec2 vel = (duv - puv);
    vel = clamp(vel, -0.04, 0.04) * 0.75;
    float vl = length(vel * resolution);
    if (vl > 1.5) {
      vec3 acc = vec3(0.0);
      float jit = hash12(gl_FragCoord.xy + frame);
      for (int i = 0; i < 7; i++) {
        float t = (float(i) + jit) / 7.0 - 0.5;
        acc += scene(duv + vel * t);
      }
      col = mix(col, acc / 7.0, smoothstep(1.5, 6.0, vl));
    }
  }

  // ---- depth of field (examining objects)
  if (dofAmount > 0.001) {
    float coc = clamp(abs(lin - focusDist) / max(0.3, lin) * 2.0, 0.0, 1.0) * dofAmount;
    vec3 blurred = texture(tBloom, duv).rgb * bloomNorm;
    col = mix(col, blurred, smoothstep(0.05, 0.8, coc));
  }

  // ---- AO + SSR
  if (useAO > 0.5) { float ao = texture(tAO, duv).r; col *= mix(1.0, ao, aoStrength); }
  if (useSSR > 0.5) { vec4 r = texture(tSSR, duv); col += r.rgb * r.a; }
  if (useVol > 0.5) col += texture(tVol, duv).rgb;

  // ---- lens: veiling glare (bloom) + flare ghosts
  vec3 bloom = texture(tBloom, duv).rgb * bloomNorm;
  col = mix(col, bloom, bloomStrength);
  if (flareStrength > 0.0) {
    vec2 fuv = 1.0 - duv; vec2 gdir = (0.5 - fuv) * 0.42;
    vec3 fl = vec3(0.0);
    for (int i = 0; i < 4; i++) {
      vec2 o = fract(fuv + gdir * float(i));
      float w = pow(1.0 - length(vec2(0.5) - o) / 0.7071, 6.0);
      vec3 s = vec3(texture(tBloomSmall, o + gdir * 0.02).r, texture(tBloomSmall, o).g, texture(tBloomSmall, o - gdir * 0.02).b);
      fl += max(s - 30.0 / max(expo, 1e-6), 0.0) * w * (i == 0 ? 0.6 : 1.0) * vec3(0.85, 0.95, 1.1);
    }
    vec2 hv = normalize(vec2(0.5) - fuv + 1e-5) * 0.38;
    float hw = pow(1.0 - length(vec2(0.5) - fract(fuv + hv)) / 0.7071, 5.0);
    fl += max(texture(tBloomSmall, fuv + hv).rgb - 30.0 / max(expo, 1e-6), 0.0) * hw * 0.3;
    col += fl * flareStrength;
  }

  // ---- exposure and sensor
  col *= expo;
  // natural vignetting (cos^4 law, wide lens) applied on linear signal
  vec2 vc = (vUv - 0.5) * vec2(resolution.x / resolution.y, 1.0);
  float vig = pow(clamp(1.0 - dot(vc, vc) * vignette, 0.0, 1.0), 2.0);
  col *= vig;
  // white balance (camera set for ~4600K under ~4100K fluorescents: slightly warm-green residue)
  col *= vec3(wbR, 1.0, wbB);
  // sensor noise: ISO gain grows when the camera exposes for darkness
  float gain = clamp(expo / isoRef, 1.0, 32.0);
  float g = log2(gain);
  // luma grain at pixel scale (after the phone's noise reduction it is fine and soft)
  float nl = (hash12(gl_FragCoord.xy * 1.19 + fract(time * 3.7) * 377.0) + hash12(gl_FragCoord.xy * 0.71 + fract(time * 5.3) * 211.0) - 1.0);
  // chroma noise survives NR as low-frequency blotches
  vec2 cc = floor(gl_FragCoord.xy / 3.0);
  vec3 n = hash32(cc + floor(time * 24.0) * 17.0) - 0.5;
  float sig = luma(col);
  float shot = sqrt(max(sig, 0.0) * 0.0026 * gain);
  float read = 0.0014 * gain;
  col += (vec3(nl) * 0.8 + n * vec3(0.9, 0.6, 1.1)) * (shot + read) * grain;
  // phone noise-reduction leaves blotchy chroma in the deep shadows
  col = max(col, vec3(0.0));

  // ---- tone mapping
  col = AgX(col);
  // black crush + slight shadow desaturation (cheap phone sensor look)
  float lum = luma(col);
  col = mix(vec3(lum), col, smoothstep(0.0, 0.35, lum) * 0.25 + 0.75);
  col = max(col - 0.012 * (1.0 + g * 0.25), 0.0) / (1.0 - 0.012 * (1.0 + g * 0.25));
  col = pow(col, vec3(1.0 + 0.06 * g));

  // fear: desaturate + darken edges
  if (fear > 0.0) {
    col = mix(col, vec3(luma(col)), fear * 0.35);
    col *= 1.0 - fear * 0.45 * smoothstep(0.15, 0.9, dot(vc, vc) * 2.2);
  }

  // ---- VHS
  if (vhs > 0.5) {
    vec3 yuv = mat3(0.299, -0.147, 0.615, 0.587, -0.289, -0.515, 0.114, 0.436, -0.100) * col;
    // chroma bleed: low horizontal chroma resolution
    vec3 smear = vec3(0.0);
    for (int i = 1; i <= 4; i++) {
      vec3 s = AgX(scene(duv - vec2(float(i) * 0.004, 0.0)) * expo);
      smear += mat3(0.299, -0.147, 0.615, 0.587, -0.289, -0.515, 0.114, 0.436, -0.100) * s;
    }
    yuv.yz = mix(yuv.yz, smear.yz / 4.0, 0.7) * 0.8;
    col = mat3(1.0, 1.0, 1.0, 0.0, -0.395, 2.032, 1.140, -0.581, 0.0) * yuv;
    col *= 0.92 + 0.08 * sin(vUv.y * resolution.y * 1.5707);
    float noiseLine = step(0.997, hash12(vec2(floor(vUv.y * 180.0), floor(time * 24.0))));
    col += noiseLine * hash12(vUv * 500.0 + time) * 0.5;
    col = mix(col, vec3(luma(col)), 0.15);
    col = col * 0.92 + 0.03;
  }

  col *= 1.0 - blackout;
  col = toSRGB(clamp(col, 0.0, 1.0));
  col += (hash12(gl_FragCoord.xy + time) - 0.5) / 255.0;
  gl_FragColor = vec4(col, 1.0);
}`;

export class PostFX {
  constructor(renderer, quality) {
    this.renderer = renderer;
    this.q = quality;
    this.frame = 0;
    this.fsGeo = new THREE.BufferGeometry();
    this.fsGeo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    this.fsMesh = new THREE.Mesh(this.fsGeo, null);
    this.fsMesh.frustumCulled = false;
    this.fsCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.prevViewProj = new THREE.Matrix4();
    this.hasPrev = false;
    this.params = {
      exposureBias: -0.35, bloomStrength: 0.022, flareStrength: 0.1, distortion: 0.035, caStrength: 0.012,
      vignette: 0.55, grain: 1.0, fear: 0, vhs: 0, focusDist: 2, dofAmount: 0, blackout: 0,
      minExp: 0.00045, maxExp: 0.12, isoRef: 0.006, aoStrength: 0.75, wbR: 0.97, wbB: 1.02, sharpen: 0.18, hit: 0,
    };
    this.resetExposure = true;
    this._buildMaterials();
    this.volumeScene = null; // scene with volumetric/dust objects (rendered into half-res target)
  }

  _buildMaterials() {
    this.mAO = fsMaterial(AO_FRAG, {
      tDepth: { value: null }, tInfo: { value: null }, projInv: { value: new THREE.Matrix4() }, proj: { value: new THREE.Matrix4() },
      resolution: { value: new THREE.Vector2() }, radius: { value: 0.45 }, intensity: { value: 1.2 }, frame: { value: 0 },
    });
    this.mBlur = fsMaterial(BLUR_FRAG, { tAO: { value: null }, dir: { value: new THREE.Vector2() }, texel: { value: new THREE.Vector2() } });
    this.mSSR = fsMaterial(SSR_FRAG, {
      tColor: { value: null }, tDepth: { value: null }, tInfo: { value: null }, proj: { value: new THREE.Matrix4() }, projInv: { value: new THREE.Matrix4() },
      resolution: { value: new THREE.Vector2() }, frame: { value: 0 }, cnear: { value: 0.05 }, cfar: { value: 100 },
    });
    this.mLum = fsMaterial(LUM_FRAG, { tColor: { value: null } });
    this.mAdapt = fsMaterial(ADAPT_FRAG, {
      tLum: { value: null }, tPrev: { value: null }, dt: { value: 0.016 }, minExp: { value: 0.0005 }, maxExp: { value: 0.1 }, reset: { value: 1 }, lumLevels: { value: 6 },
    });
    this.mDown = fsMaterial(DOWN_FRAG, { tSrc: { value: null }, texel: { value: new THREE.Vector2() }, karis: { value: 0 } });
    this.mUp = fsMaterial(UP_FRAG, { tSrc: { value: null }, texel: { value: new THREE.Vector2() }, radius: { value: 1.0 } });
    this.mUp.blending = THREE.CustomBlending;
    this.mUp.blendEquation = THREE.AddEquation;
    this.mUp.blendSrc = THREE.OneFactor;
    this.mUp.blendDst = THREE.OneFactor;
    this.mFinal = fsMaterial(FINAL_FRAG, {
      tColor: { value: null }, tDepth: { value: null }, tAO: { value: null }, tSSR: { value: null }, tBloom: { value: null }, tBloomSmall: { value: null },
      tExposure: { value: null }, tVol: { value: null },
      resolution: { value: new THREE.Vector2() }, time: { value: 0 }, frame: { value: 0 },
      projInv: { value: new THREE.Matrix4() }, viewInv: { value: new THREE.Matrix4() }, prevViewProj: { value: new THREE.Matrix4() },
      cnear: { value: 0.05 }, cfar: { value: 100 },
      exposureBias: { value: 0 }, bloomStrength: { value: 0.04 }, flareStrength: { value: 0.3 }, distortion: { value: 0.03 }, caStrength: { value: 0.01 },
      vignette: { value: 0.5 }, grain: { value: 1 }, fear: { value: 0 }, vhs: { value: 0 }, focusDist: { value: 2 }, dofAmount: { value: 0 },
      useAO: { value: 0 }, useSSR: { value: 0 }, useMB: { value: 0 }, useVol: { value: 0 }, blackout: { value: 0 }, isoRef: { value: 0.004 }, aoStrength: { value: 0.75 },
      wbR: { value: 1 }, wbB: { value: 1 }, sharpen: { value: 0.15 }, hit: { value: 0 }, bloomNorm: { value: 0.2 },
    });
  }

  _rt(w, h, opts = {}) {
    return new THREE.WebGLRenderTarget(Math.max(1, w), Math.max(1, h), {
      type: THREE.HalfFloatType, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter,
      depthBuffer: false, stencilBuffer: false, ...opts,
    });
  }

  setQuality(q) { this.q = q; if (this.w) this.setSize(this.w, this.h); }

  setSize(w, h) {
    this.w = w; this.h = h;
    this.dispose();
    const depthTexture = new THREE.DepthTexture(w, h);
    depthTexture.type = THREE.UnsignedIntType;
    this.rtScene = new THREE.WebGLRenderTarget(w, h, {
      count: 2, type: THREE.HalfFloatType, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter,
      depthBuffer: true, stencilBuffer: false, depthTexture,
    });
    const info = this.rtScene.textures[1];
    info.type = THREE.UnsignedByteType;
    info.minFilter = THREE.NearestFilter; info.magFilter = THREE.NearestFilter;
    this.rtScene.textures[0].generateMipmaps = false;

    const aoS = this.q.aoScale || 0.5;
    this.rtAO = this._rt(Math.round(w * aoS), Math.round(h * aoS));
    this.rtAO2 = this._rt(Math.round(w * aoS), Math.round(h * aoS));
    const ssrS = this.q.ssrScale || 0.5;
    this.rtSSR = this._rt(Math.round(w * ssrS), Math.round(h * ssrS));
    this.rtVol = this._rt(Math.round(w * 0.5), Math.round(h * 0.5));

    this.rtLum = this._rt(64, 64, { minFilter: THREE.LinearMipmapLinearFilter, generateMipmaps: true });
    this.rtExp = [this._rt(1, 1, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }), this._rt(1, 1, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter })];
    this.expIdx = 0;
    this.resetExposure = true;

    this.bloom = [];
    let bw = w, bh = h;
    for (let i = 0; i < (this.q.bloomLevels || 5); i++) {
      bw = Math.max(1, Math.floor(bw / 2)); bh = Math.max(1, Math.floor(bh / 2));
      this.bloom.push(this._rt(bw, bh));
    }
  }

  dispose() {
    for (const k of ['rtScene', 'rtAO', 'rtAO2', 'rtSSR', 'rtVol', 'rtLum']) if (this[k]) { this[k].dispose(); this[k] = null; }
    if (this.rtExp) this.rtExp.forEach((r) => r.dispose());
    if (this.bloom) this.bloom.forEach((r) => r.dispose());
  }

  _pass(mat, target) {
    this.fsMesh.material = mat;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.fsMesh, this.fsCam);
  }

  render(scene, camera, dt, time) {
    const r = this.renderer;
    const p = this.params;
    this.frame++;
    camera.updateMatrixWorld();
    const projInv = camera.projectionMatrixInverse;

    // ---- main pass
    r.setRenderTarget(this.rtScene);
    r.setClearColor(0x000000, 0);
    r.clear(true, true, false);
    r.render(scene, camera);

    // ---- volumetrics / dust (half res, additive, manual depth test)
    let useVol = 0;
    if (this.volumeScene && this.volumeScene.children.length && this.q.volumetric) {
      useVol = 1;
      this.volumeScene.userData.depth = this.rtScene.depthTexture;
      r.setRenderTarget(this.rtVol);
      r.setClearColor(0x000000, 0);
      r.clear(true, false, false);
      r.render(this.volumeScene, camera);
    }

    // ---- AO
    if (this.q.ao) {
      const u = this.mAO.uniforms;
      u.tDepth.value = this.rtScene.depthTexture; u.tInfo.value = this.rtScene.textures[1];
      u.projInv.value.copy(projInv); u.proj.value.copy(camera.projectionMatrix);
      u.resolution.value.set(this.rtAO.width, this.rtAO.height); u.frame.value = this.frame % 64;
      this._pass(this.mAO, this.rtAO);
      const b = this.mBlur.uniforms;
      b.texel.value.set(1 / this.rtAO.width, 1 / this.rtAO.height);
      b.tAO.value = this.rtAO.texture; b.dir.value.set(1, 0); this._pass(this.mBlur, this.rtAO2);
      b.tAO.value = this.rtAO2.texture; b.dir.value.set(0, 1); this._pass(this.mBlur, this.rtAO);
    }

    // ---- SSR
    if (this.q.ssr) {
      const u = this.mSSR.uniforms;
      u.tColor.value = this.rtScene.textures[0]; u.tDepth.value = this.rtScene.depthTexture; u.tInfo.value = this.rtScene.textures[1];
      u.proj.value.copy(camera.projectionMatrix); u.projInv.value.copy(projInv);
      u.resolution.value.set(this.rtSSR.width, this.rtSSR.height); u.frame.value = this.frame % 64;
      u.cnear.value = camera.near; u.cfar.value = camera.far;
      this._pass(this.mSSR, this.rtSSR);
    }

    // ---- metering + exposure adaptation
    this.mLum.uniforms.tColor.value = this.rtScene.textures[0];
    this._pass(this.mLum, this.rtLum);
    const prev = this.rtExp[this.expIdx], next = this.rtExp[1 - this.expIdx];
    const a = this.mAdapt.uniforms;
    a.tLum.value = this.rtLum.texture; a.tPrev.value = prev.texture; a.dt.value = Math.min(dt, 0.1);
    a.minExp.value = p.minExp; a.maxExp.value = p.maxExp; a.reset.value = this.resetExposure ? 1 : 0;
    this.resetExposure = false;
    this._pass(this.mAdapt, next);
    this.expIdx = 1 - this.expIdx;

    // ---- bloom chain
    let src = this.rtScene.textures[0];
    for (let i = 0; i < this.bloom.length; i++) {
      const d = this.mDown.uniforms;
      d.tSrc.value = src; d.texel.value.set(1 / (i === 0 ? this.w : this.bloom[i - 1].width), 1 / (i === 0 ? this.h : this.bloom[i - 1].height));
      d.karis.value = i === 0 ? 1 : 0;
      this._pass(this.mDown, this.bloom[i]);
      src = this.bloom[i].texture;
    }
    for (let i = this.bloom.length - 1; i > 0; i--) {
      const u = this.mUp.uniforms;
      u.tSrc.value = this.bloom[i].texture; u.texel.value.set(1 / this.bloom[i].width, 1 / this.bloom[i].height);
      this.renderer.autoClear = false;
      this._pass(this.mUp, this.bloom[i - 1]);
    }
    this.renderer.autoClear = true;

    // ---- final composite
    const f = this.mFinal.uniforms;
    f.tColor.value = this.rtScene.textures[0]; f.tDepth.value = this.rtScene.depthTexture;
    f.tAO.value = this.rtAO.texture; f.tSSR.value = this.rtSSR.texture; f.tVol.value = this.rtVol.texture;
    f.tBloom.value = this.bloom[0].texture; f.tBloomSmall.value = this.bloom[Math.min(2, this.bloom.length - 1)].texture;
    f.tExposure.value = next.texture;
    f.resolution.value.set(this.w, this.h); f.time.value = time; f.frame.value = this.frame % 1024;
    f.projInv.value.copy(projInv); f.viewInv.value.copy(camera.matrixWorld);
    if (!this.hasPrev) { this.prevViewProj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); this.hasPrev = true; }
    f.prevViewProj.value.copy(this.prevViewProj);
    f.cnear.value = camera.near; f.cfar.value = camera.far;
    for (const k of ['exposureBias', 'bloomStrength', 'flareStrength', 'distortion', 'caStrength', 'vignette', 'grain', 'fear', 'vhs', 'focusDist', 'dofAmount', 'blackout', 'isoRef', 'aoStrength', 'wbR', 'wbB', 'sharpen', 'hit']) f[k].value = p[k];
    if (!this.q.chromatic) f.caStrength.value = 0;
    f.bloomNorm.value = 1 / this.bloom.length;
    f.useAO.value = this.q.ao ? 1 : 0; f.useSSR.value = this.q.ssr ? 1 : 0; f.useMB.value = this.q.motionBlur ? 1 : 0; f.useVol.value = useVol;
    this._pass(this.mFinal, null);

    this.prevViewProj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  }
}
