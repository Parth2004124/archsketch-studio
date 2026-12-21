// @ts-check
// GLSL ES 3.00 sources for the environment. The lighting chunk deliberately mirrors
// FACE_FS in renderer.js (same ambient, sun and ACES tone-map constants) so terrain and
// trees sit in the same light as the architectural model.

const HEADER = `#version 300 es
precision highp float;
`;

/** Shared sky model. Keep in sync with skyColorCPU() in SolarSkySystem.js. */
const SKY_FN = `
uniform vec3 uTrueSunDir;
uniform vec3 uSunColor;
uniform float uDay;
uniform float uTwilight;

vec3 skyColor(vec3 dir) {
  float sz = uTrueSunDir.z;
  float s = clamp(sz * 2.0, 0.0, 1.0);
  vec3 zenDay = mix(vec3(0.30, 0.52, 0.86), vec3(0.22, 0.47, 0.88), s);
  vec3 horDay = mix(vec3(0.95, 0.74, 0.55), vec3(0.78, 0.88, 0.98), s);
  vec3 zen = mix(vec3(0.010, 0.016, 0.040), zenDay, uDay);
  vec3 hor = mix(vec3(0.045, 0.065, 0.12), horDay, uDay);

  vec2 fd = dir.xy / max(length(dir.xy), 1e-4);
  vec2 sd = uTrueSunDir.xy / max(length(uTrueSunDir.xy), 1e-4);
  float toward = max(dot(fd, sd), 0.0);
  float z = clamp(dir.z, -1.0, 1.0);
  float glow = pow(1.0 - abs(z), 4.0);
  float tw = uTwilight * (0.35 + 0.65 * toward * toward) * glow;
  hor += vec3(0.85, 0.40, 0.16) * tw;

  if (z >= 0.0) return mix(hor, zen, pow(z, 0.5));
  vec3 ground = mix(vec3(0.05, 0.06, 0.08), vec3(0.62, 0.66, 0.70), uDay);
  return mix(hor, ground, pow(-z, 0.4));
}
`;

/** Same 3x3 PCF lookup as FACE_FS. */
const SHADOW_FN = `
uniform sampler2D uShadowMap;
uniform int uShadowsEnabled;
float calcShadow(vec4 lightPos, vec3 n, vec3 sunDir) {
  if (uShadowsEnabled == 0) return 0.0;
  vec3 proj = lightPos.xyz / lightPos.w;
  proj = proj * 0.5 + 0.5;
  if (proj.x < 0.0 || proj.x > 1.0 || proj.y < 0.0 || proj.y > 1.0 || proj.z > 1.0) return 0.0;
  float ndotl = max(dot(n, sunDir), 0.0);
  float bias = max(0.0022 * (1.0 - ndotl), 0.0007);
  float shadow = 0.0;
  vec2 texel = vec2(1.0 / 2048.0);
  for (int x = -1; x <= 1; x++) {
    for (int y = -1; y <= 1; y++) {
      float d = texture(uShadowMap, proj.xy + vec2(x, y) * texel).r;
      shadow += (proj.z - bias > d) ? 1.0 : 0.0;
    }
  }
  return shadow / 9.0;
}
`;

const LIGHT_FN = `
uniform vec3 uSunDir;
uniform float uAmbient;
uniform vec3 uCamPos;
uniform vec3 uFogColor;
uniform float uFogDensity;
uniform int uClay;

vec3 acesFilmic(vec3 x) {
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
}

vec3 shadeSurface(vec3 albedo, vec3 N, float shadow, float translucency) {
  vec3 lin = pow(clamp(albedo, 0.0, 1.0), vec3(2.2));
  float hemi = 0.5 + 0.5 * N.z;
  vec3 skyAmb = mix(vec3(0.32, 0.30, 0.28), vec3(0.74, 0.84, 0.98), hemi) * uAmbient;
  float diff = max(dot(N, uSunDir), 0.0) + translucency * max(dot(-N, uSunDir), 0.0);
  vec3 lit = lin * (skyAmb * 0.52 + uSunColor * diff * (1.0 - shadow * 0.72) * 0.85);
  return pow(acesFilmic(lit * 1.15), vec3(1.0 / 2.2));
}

vec3 applyFog(vec3 col, vec3 worldPos, float maxFog) {
  if (uFogDensity <= 0.0) return col;
  float dist = length(uCamPos - worldPos);
  float f = clamp(1.0 - exp(-pow(dist * uFogDensity, 2.0)), 0.0, maxFog);
  return mix(col, uFogColor, f);
}

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash12(i), hash12(i + vec2(1, 0)), u.x), mix(hash12(i + vec2(0, 1)), hash12(i + vec2(1, 1)), u.x), u.y);
}
`;

// ---------------------------------------------------------------- Sky dome
export const SKY_VS = `${HEADER}
const vec2 P[3] = vec2[3](vec2(-1.0, -1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));
out vec2 vNdc;
void main() {
  vNdc = P[gl_VertexID];
  gl_Position = vec4(vNdc, 1.0, 1.0);
}`;

export const SKY_FS = `${HEADER}
in vec2 vNdc;
uniform mat4 uInvVP;
uniform int uOrtho;
out vec4 fragColor;
${SKY_FN}
void main() {
  vec4 nearP = uInvVP * vec4(vNdc, -1.0, 1.0);
  vec4 farP = uInvVP * vec4(vNdc, 1.0, 1.0);
  vec3 dir = normalize(farP.xyz / farP.w - nearP.xyz / nearP.w);
  if (uOrtho == 1) {
    // Orthographic views look along one direction; use a screen-space gradient instead
    dir = normalize(vec3(0.0, 1.0, clamp(vNdc.y * 0.5 + 0.12, -0.2, 1.0)));
  }
  vec3 col = skyColor(dir);

  float sunVis = smoothstep(-0.03, 0.02, uTrueSunDir.z);
  float sunCos = max(dot(dir, normalize(uTrueSunDir)), 0.0);
  vec3 sunTint = uSunColor / max(max(uSunColor.r, max(uSunColor.g, uSunColor.b)), 1e-3);
  col += sunTint * (pow(sunCos, 14.0) * 0.22 + pow(sunCos, 220.0) * 0.7) * sunVis;
  if (uOrtho == 0) col = mix(col, sunTint * 1.6, smoothstep(0.99965, 0.99985, sunCos) * sunVis);

  // Stars at night
  if (uOrtho == 0 && dir.z > 0.0 && uDay < 0.6) {
    vec3 cell = floor(dir * 220.0);
    float h = fract(sin(dot(cell, vec3(12.9898, 78.233, 45.164))) * 43758.5453);
    float star = step(0.9982, h) * (1.0 - uDay / 0.6) * smoothstep(0.0, 0.25, dir.z);
    col += vec3(star * (0.5 + 0.5 * fract(h * 97.0)));
  }
  fragColor = vec4(col, 1.0);
}`;

// ---------------------------------------------------------------- Terrain + horizon ground
export const TERRAIN_VS = `${HEADER}
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec3 aColor;
uniform mat4 uVP;
uniform mat4 uLightVP;
out vec3 vWorldPos;
out vec3 vNormal;
out vec3 vColor;
out vec4 vLightSpacePos;
void main() {
  vWorldPos = aPos;
  vNormal = aNormal;
  vColor = aColor;
  vLightSpacePos = uLightVP * vec4(aPos, 1.0);
  gl_Position = uVP * vec4(aPos, 1.0);
}`;

export const TERRAIN_FS = `${HEADER}
in vec3 vWorldPos;
in vec3 vNormal;
in vec3 vColor;
in vec4 vLightSpacePos;
uniform int uHorizon;        // 1 = drawing the infinite horizon ground
uniform vec4 uSiteRect;      // minX, minY, maxX, maxY (horizon skips the site)
uniform vec3 uHorizonColor;
out vec4 fragColor;
${SKY_FN}
${SHADOW_FN}
${LIGHT_FN}
void main() {
  vec3 albedo = vColor;
  if (uHorizon == 1) {
    if (vWorldPos.x > uSiteRect.x && vWorldPos.x < uSiteRect.z && vWorldPos.y > uSiteRect.y && vWorldPos.y < uSiteRect.w) discard;
    albedo = uHorizonColor;
  }
  vec3 N = normalize(gl_FrontFacing ? vNormal : -vNormal);
  if (uClay == 1) {
    albedo = vec3(0.90, 0.89, 0.86) * (N.z > 0.5 ? 1.0 : 0.86);
  } else if (N.z > 0.5) {
    // Break up flat colour with two octaves of world-space noise
    float n1 = vnoise(vWorldPos.xy * 0.9);
    float n2 = vnoise(vWorldPos.xy * 7.0);
    albedo *= 0.88 + 0.16 * n1 + 0.08 * n2;
  } else {
    // Plinth cutaway strata
    albedo *= 0.92 + 0.08 * step(0.5, fract(vWorldPos.z * 2.5));
  }
  float shadow = calcShadow(vLightSpacePos, N, uSunDir);
  vec3 col = shadeSurface(albedo, N, shadow, 0.0);
  if (uHorizon == 1) {
    float dist = length(uCamPos.xy - vWorldPos.xy);
    col = applyFog(col, vWorldPos, 1.0);
    col = mix(col, uFogColor, smoothstep(220.0, 560.0, dist));
  } else {
    col = applyFog(col, vWorldPos, 0.9);
  }
  fragColor = vec4(col, 1.0);
}`;

// ---------------------------------------------------------------- Water
export const WATER_VS = `${HEADER}
layout(location = 0) in vec3 aPos;
uniform mat4 uVP;
uniform mat4 uLightVP;
out vec3 vWorldPos;
out vec4 vLightSpacePos;
void main() {
  vWorldPos = aPos;
  vLightSpacePos = uLightVP * vec4(aPos, 1.0);
  gl_Position = uVP * vec4(aPos, 1.0);
}`;

export const WATER_FS = `${HEADER}
in vec3 vWorldPos;
in vec4 vLightSpacePos;
uniform float uTime;
uniform int uPhysicalSky;
out vec4 fragColor;
${SKY_FN}
${SHADOW_FN}
${LIGHT_FN}
void main() {
  vec2 p = vWorldPos.xy;
  float t = uTime;
  vec2 g = vec2(0.0);
  g += vec2(0.8, 0.6) * cos(dot(p, vec2(0.8, 0.6)) * 0.9 + t * 1.1) * 0.05;
  g += vec2(-0.5, 0.86) * cos(dot(p, vec2(-0.5, 0.86)) * 1.7 + t * 1.6) * 0.03;
  g += vec2(0.2, -0.98) * cos(dot(p, vec2(0.2, -0.98)) * 3.1 + t * 2.2) * 0.015;
  vec3 N = normalize(vec3(-g, 1.0));
  vec3 V = normalize(uCamPos - vWorldPos);
  float fres = 0.02 + 0.98 * pow(1.0 - max(dot(N, V), 0.0), 5.0);
  vec3 R = reflect(-V, N);
  R.z = abs(R.z);
  vec3 refl = uPhysicalSky == 1 ? skyColor(R) : uFogColor;
  vec3 deep = vec3(0.05, 0.20, 0.27) * (0.25 + 0.75 * uAmbient);
  float shadow = calcShadow(vLightSpacePos, vec3(0.0, 0.0, 1.0), uSunDir);
  vec3 H = normalize(uSunDir + V);
  float spec = pow(max(dot(N, H), 0.0), 220.0) * 2.2 * (1.0 - shadow);
  vec3 col = mix(deep, refl, clamp(fres + 0.15, 0.0, 1.0)) + uSunColor * spec;
  if (uClay == 1) col = vec3(0.80, 0.85, 0.88);
  float dist = length(uCamPos.xy - vWorldPos.xy);
  col = applyFog(col, vWorldPos, 1.0);
  col = mix(col, uFogColor, smoothstep(220.0, 560.0, dist));
  fragColor = vec4(col, mix(0.82, 0.96, fres));
}`;

// ---------------------------------------------------------------- Instanced foliage
const FOLIAGE_VS_BODY = `
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec3 aColor;
layout(location = 3) in vec4 iPosRot;    // x, y, z, rotation
layout(location = 4) in vec4 iScale;     // scaleXY, scaleZ, tint, phase
uniform vec3 uCamPos;
uniform vec2 uLodRange;      // draw instances with uLodRange.x <= distance < uLodRange.y
uniform int uFadeOut;        // shrink instances near the far limit (grass)
uniform float uTime;
uniform float uWind;
uniform float uSwayStart;    // local height where sway begins (trunks stay put)

vec3 instanceWorld(out vec3 nrm, out float visible) {
  float dist = length(uCamPos - iPosRot.xyz);
  visible = (dist >= uLodRange.x && dist < uLodRange.y) ? 1.0 : 0.0;
  float fade = uFadeOut == 1 ? 1.0 - smoothstep(uLodRange.y * 0.7, uLodRange.y, dist) : 1.0;
  vec3 local = aPos * vec3(iScale.x, iScale.x, iScale.y) * fade;
  float sw = smoothstep(uSwayStart, 1.0, aPos.z);
  vec2 wind = vec2(sin(uTime * 1.3 + iScale.w), cos(uTime * 1.05 + iScale.w * 1.7));
  local.xy += wind * uWind * sw * iScale.y * 0.018;
  float c = cos(iPosRot.w);
  float s = sin(iPosRot.w);
  mat2 rot = mat2(c, s, -s, c);
  local.xy = rot * local.xy;
  nrm = vec3(rot * aNormal.xy, aNormal.z);
  return iPosRot.xyz + local;
}
`;

export const FOLIAGE_VS = `${HEADER}
${FOLIAGE_VS_BODY}
uniform mat4 uVP;
uniform mat4 uLightVP;
out vec3 vWorldPos;
out vec3 vNormal;
out vec3 vColor;
out vec4 vLightSpacePos;
void main() {
  vec3 nrm;
  float visible;
  vec3 wp = instanceWorld(nrm, visible);
  vWorldPos = wp;
  vNormal = nrm;
  float t = iScale.z;
  vColor = aColor * vec3(0.88 + 0.26 * t, 0.94 + 0.12 * t, 0.92 - 0.06 * t);
  vLightSpacePos = uLightVP * vec4(wp, 1.0);
  gl_Position = visible > 0.5 ? uVP * vec4(wp, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
}`;

export const FOLIAGE_FS = `${HEADER}
in vec3 vWorldPos;
in vec3 vNormal;
in vec3 vColor;
in vec4 vLightSpacePos;
uniform float uTranslucency;
uniform vec3 uSunColor;
out vec4 fragColor;
${SHADOW_FN}
${LIGHT_FN}
void main() {
  vec3 N = normalize(gl_FrontFacing ? vNormal : -vNormal);
  vec3 albedo = uClay == 1 ? vec3(0.93, 0.92, 0.89) : vColor;
  float shadow = calcShadow(vLightSpacePos, N, uSunDir);
  vec3 col = shadeSurface(albedo, N, shadow, uTranslucency);
  fragColor = vec4(applyFog(col, vWorldPos, 0.9), 1.0);
}`;

/** Depth-only pass so trees cast shadows on the building and the ground. */
export const FOLIAGE_SHADOW_VS = `${HEADER}
${FOLIAGE_VS_BODY}
uniform mat4 uLightVP;
void main() {
  vec3 nrm;
  float visible;
  vec3 wp = instanceWorld(nrm, visible);
  gl_Position = visible > 0.5 ? uLightVP * vec4(wp, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
}`;

export const DEPTH_ONLY_FS = `${HEADER}
void main() {}`;
