import {
  clamp,
  v3,
  add3,
  sub3,
  scale3,
  dot3,
  cross3,
  norm3,
  mat4Identity,
  mat4Mul,
  mat4TransformPoint,
  mat4TransformDir,
  computeFaceFitUVs,
  computeWorldProjUVs,
  WORLD_PROJ_TEXTYPES,
} from './math.js';
import { generateProceduralTextureCanvas, hexToRgbNorm, isPhotoCached } from './materials.js';

const QUAD_VS = `#version 300 es
precision highp float;
out vec2 vUv;
void main() {
  vec2 pos = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  vUv = pos;
  gl_Position = vec4(pos * 2.0 - 1.0, 0.0, 1.0);
}`;

const PATHTRACE_FS = `#version 300 es
precision highp float;
precision highp sampler2DArray;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uPrevAccum;
uniform sampler2D uTriTex;
uniform sampler2D uBvhTex;
uniform sampler2D uMatTex;
uniform sampler2DArray uTexArray;

uniform int uTriTexWidth;
uniform int uBvhTexWidth;
uniform int uFrame;
uniform vec2 uResolution;

uniform vec3 uCamPos;
uniform vec3 uCamForward;
uniform vec3 uCamRight;
uniform vec3 uCamUp;
uniform float uTanHalfFov;
uniform float uAspect;
uniform int uOrtho;
uniform float uOrthoSize;
uniform float uFocusDist;
uniform float uAperture;

uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform float uSunIntensity;
uniform float uSkyIntensity;
uniform int uInteriorLights;
uniform int uLightCount;
uniform vec4 uLights[12]; // xyz = pos, w = intensity

uniform vec4 uSectionPlanes[3];
uniform int uSectionCount;

// ---- Hash & RNG (PCG) ----
uint rngState;
uint pcgHash(uint v) {
  uint state = v * 747796405u + 2891336453u;
  uint word = ((state >> ((state >> 28u) + 4u)) ^ state) * 277803737u;
  return (word >> 22u) ^ word;
}
float rand() {
  rngState = pcgHash(rngState);
  return float(rngState) / 4294967296.0;
}
vec2 rand2() { return vec2(rand(), rand()); }

// ---- DataTexture Fetch Helpers ----
vec4 fetchTri(int idx) {
  int y = idx / uTriTexWidth;
  int x = idx - y * uTriTexWidth;
  return texelFetch(uTriTex, ivec2(x, y), 0);
}
vec4 fetchBvh(int idx) {
  int y = idx / uBvhTexWidth;
  int x = idx - y * uBvhTexWidth;
  return texelFetch(uBvhTex, ivec2(x, y), 0);
}

// ---- Basis & Sampling ----
void buildBasis(vec3 n, out vec3 t, out vec3 b) {
  vec3 up = abs(n.z) < 0.999 ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0);
  t = normalize(cross(up, n));
  b = cross(n, t);
}

vec3 sampleCosineHemisphere(vec3 n) {
  vec2 r = rand2();
  float phi = 6.2831853 * r.x;
  float cosT = sqrt(r.y);
  float sinT = sqrt(max(0.0, 1.0 - r.y));
  vec3 t, b;
  buildBasis(n, t, b);
  return normalize(t * (cos(phi) * sinT) + b * (sin(phi) * sinT) + n * cosT);
}

vec3 sampleGGX(vec3 n, float roughness) {
  float a = max(0.02, roughness * roughness);
  vec2 r = rand2();
  float phi = 6.2831853 * r.x;
  float cosTheta = sqrt((1.0 - r.y) / (1.0 + (a * a - 1.0) * r.y));
  float sinTheta = sqrt(max(0.0, 1.0 - cosTheta * cosTheta));
  vec3 t, b;
  buildBasis(n, t, b);
  return normalize(t * (cos(phi) * sinTheta) + b * (sin(phi) * sinTheta) + n * cosTheta);
}

vec3 sampleCone(vec3 dir, float cosMax) {
  vec2 r = rand2();
  float cosT = mix(cosMax, 1.0, r.x);
  float sinT = sqrt(max(0.0, 1.0 - cosT * cosT));
  float phi = 6.2831853 * r.y;
  vec3 t, b;
  buildBasis(dir, t, b);
  return normalize(t * (cos(phi) * sinT) + b * (sin(phi) * sinT) + dir * cosT);
}

// ---- Physical Sky Dome ----
vec3 evalSky(vec3 dir, bool includeSunDisk) {
  float z = clamp(dir.z, -1.0, 1.0);
  float sunElev = clamp(uSunDir.z, 0.02, 1.0);
  float horizonGlow = pow(1.0 - abs(z), 5.0);
  float sunCos = max(dot(dir, uSunDir), 0.0);

  vec3 zenithCol = mix(vec3(0.24, 0.44, 0.76), vec3(0.18, 0.46, 0.86), sunElev);
  vec3 horizCol  = mix(vec3(0.92, 0.78, 0.64), vec3(0.76, 0.87, 0.98), sunElev);
  vec3 groundCol = vec3(0.68, 0.73, 0.78) * (0.55 + 0.45 * sunElev);

  vec3 sky = z >= 0.0
    ? mix(horizCol, zenithCol, pow(z, 0.45))
    : mix(horizCol * 0.92, groundCol, pow(-z, 0.35));

  // Mie scattering halo around sun
  sky += uSunColor * (pow(sunCos, 12.0) * 0.30 + pow(sunCos, 160.0) * 1.2) * (0.4 + 0.6 * horizonGlow);

  if (includeSunDisk && sunCos > 0.99985) {
    sky += uSunColor * uSunIntensity * 12.0;
  }
  return sky * uSkyIntensity;
}

// ---- BVH Traversal ----
struct HitInfo {
  bool hit;
  float t;
  vec3 pos;
  vec3 normal;
  vec3 geomNormal;
  vec2 uv;
  int matIdx;
};

bool intersectAABB(vec3 ro, vec3 invDir, vec3 bmin, vec3 bmax, float maxT) {
  vec3 t0 = (bmin - ro) * invDir;
  vec3 t1 = (bmax - ro) * invDir;
  vec3 tmin = min(t0, t1);
  vec3 tmax = max(t0, t1);
  float enter = max(max(tmin.x, tmin.y), tmin.z);
  float exit = min(min(tmax.x, tmax.y), tmax.z);
  return exit >= max(enter, 0.0) && enter < maxT;
}

bool isClipped(vec3 p) {
  for (int i = 0; i < 3; i++) {
    if (i < uSectionCount && dot(p, uSectionPlanes[i].xyz) - uSectionPlanes[i].w > 0.002) {
      return true;
    }
  }
  return false;
}

HitInfo traceScene(vec3 ro, vec3 rd, float maxDist, bool shadowMode) {
  HitInfo best;
  best.hit = false;
  best.t = maxDist;

  vec3 invDir = 1.0 / (rd + vec3(1e-12));
  int stack[64];
  int sp = 0;
  stack[sp++] = 0;

  while (sp > 0) {
    int nodeIdx = stack[--sp];
    vec4 n0 = fetchBvh(nodeIdx * 2);
    vec4 n1 = fetchBvh(nodeIdx * 2 + 1);
    if (!intersectAABB(ro, invDir, n0.xyz, n1.xyz, best.t)) continue;

    if (n1.w <= 0.0) {
      int triStart = int(n0.w + 0.5);
      int triCount = int(-n1.w + 0.5);
      for (int i = 0; i < triCount; i++) {
        int base = (triStart + i) * 7;
        vec4 t0 = fetchTri(base);
        vec4 t1 = fetchTri(base + 1);
        vec4 t2 = fetchTri(base + 2);

        vec3 e1 = t1.xyz - t0.xyz;
        vec3 e2 = t2.xyz - t0.xyz;
        vec3 pvec = cross(rd, e2);
        float det = dot(e1, pvec);
        if (abs(det) < 1e-8) continue;
        float invDet = 1.0 / det;
        vec3 tvec = ro - t0.xyz;
        float u = dot(tvec, pvec) * invDet;
        if (u < 0.0 || u > 1.0) continue;
        vec3 qvec = cross(tvec, e1);
        float v = dot(rd, qvec) * invDet;
        if (v < 0.0 || u + v > 1.0) continue;
        float t = dot(e2, qvec) * invDet;
        if (t > 0.0012 && t < best.t) {
          vec3 hp = ro + rd * t;
          if (uSectionCount > 0 && isClipped(hp)) continue;
          int matIdx = int(t0.w + 0.5);
          if (shadowMode) {
            vec4 m1 = texelFetch(uMatTex, ivec2(matIdx * 3 + 1, 0), 0);
            if (m1.g > 0.20 || m1.a > 0.5) continue;
            best.hit = true;
            best.t = t;
            return best;
          }
          best.hit = true;
          best.t = t;
          best.pos = hp;
          best.matIdx = matIdx;

          vec4 nA = fetchTri(base + 3);
          vec4 nB = fetchTri(base + 4);
          vec4 nC = fetchTri(base + 5);
          vec4 fN = fetchTri(base + 6);
          float w = 1.0 - u - v;
          best.normal = normalize(nA.xyz * w + nB.xyz * u + nC.xyz * v);
          best.geomNormal = normalize(fN.yzw);
          best.uv = vec2(t1.w, t2.w) * w + vec2(nA.w, nB.w) * u + vec2(nC.w, fN.x) * v;
        }
      }
    } else {
      int left = int(n0.w + 0.5);
      int right = int(n1.w + 0.5);
      if (sp < 62) {
        stack[sp++] = right;
        stack[sp++] = left;
      }
    }
  }
  return best;
}

float schlickFresnel(float cosTheta, float ior) {
  float r0 = (1.0 - ior) / (1.0 + ior);
  r0 = r0 * r0;
  return r0 + (1.0 - r0) * pow(1.0 - clamp(cosTheta, 0.0, 1.0), 5.0);
}

void main() {
  ivec2 px = ivec2(gl_FragCoord.xy);
  rngState = uint(px.x) * 1973u + uint(px.y) * 9277u + uint(uFrame + 1) * 26699u;
  rngState = pcgHash(rngState);

  // Sub-pixel jitter for silky anti-aliasing
  vec2 jitter = rand2() - 0.5;
  vec2 ndc = ((gl_FragCoord.xy + jitter) / uResolution) * 2.0 - 1.0;

  vec3 ro, rd;
  if (uOrtho == 1) {
    float halfH = uOrthoSize * 0.5;
    float halfW = halfH * uAspect;
    ro = uCamPos + uCamRight * (ndc.x * halfW) + uCamUp * (ndc.y * halfH);
    rd = normalize(uCamForward);
  } else {
    rd = normalize(uCamForward + uCamRight * (ndc.x * uAspect * uTanHalfFov) + uCamUp * (ndc.y * uTanHalfFov));
    ro = uCamPos;
    if (uAperture > 0.0001) {
      vec3 focusPt = ro + rd * uFocusDist;
      vec2 disk = rand2();
      float r = sqrt(disk.x) * uAperture;
      float ang = 6.2831853 * disk.y;
      vec3 offset = (uCamRight * cos(ang) + uCamUp * sin(ang)) * r;
      ro += offset;
      rd = normalize(focusPt - ro);
    }
  }

  vec3 throughput = vec3(1.0);
  vec3 radiance = vec3(0.0);
  bool lastSpecular = true;

  for (int bounce = 0; bounce < 5; bounce++) {
    HitInfo hit = traceScene(ro, rd, 400.0, false);
    if (!hit.hit) {
      radiance += throughput * evalSky(rd, lastSpecular);
      break;
    }

    int mBase = hit.matIdx * 3;
    vec4 m0 = texelFetch(uMatTex, ivec2(mBase, 0), 0);     // albedo.rgb, roughness
    vec4 m1 = texelFetch(uMatTex, ivec2(mBase + 1, 0), 0); // metallic, transmission, ior, emissive
    vec4 m2 = texelFetch(uMatTex, ivec2(mBase + 2, 0), 0); // texLayer, bump, uvScale, 0

    vec3 albedo = m0.rgb;
    float roughness = clamp(m0.a, 0.02, 1.0);
    float metallic = clamp(m1.r, 0.0, 1.0);
    float transmission = clamp(m1.g, 0.0, 1.0);
    float ior = max(1.05, m1.b);
    float emissive = m1.a;
    float texLayer = m2.r;
    float bumpStrength = m2.g;

    // Sample procedural 512px texture + convert sRGB -> linear
    if (texLayer >= 0.0) {
      vec3 texCol = texture(uTexArray, vec3(hit.uv, texLayer)).rgb;
      albedo = pow(texCol, vec3(2.2));
    } else {
      albedo = pow(albedo, vec3(2.2));
    }

    vec3 N = hit.normal;
    bool frontFace = dot(rd, hit.geomNormal) < 0.0;
    if (!frontFace && transmission < 0.1) {
      N = -N;
    }

    // Procedural bump mapping from luminance gradient
    if (texLayer >= 0.0 && bumpStrength > 0.01) {
      float eps = 0.004;
      float hC = dot(texture(uTexArray, vec3(hit.uv, texLayer)).rgb, vec3(0.3, 0.59, 0.11));
      float hU = dot(texture(uTexArray, vec3(hit.uv + vec2(eps, 0.0), texLayer)).rgb, vec3(0.3, 0.59, 0.11));
      float hV = dot(texture(uTexArray, vec3(hit.uv + vec2(0.0, eps), texLayer)).rgb, vec3(0.3, 0.59, 0.11));
      vec3 t, b;
      buildBasis(N, t, b);
      N = normalize(N + (t * (hC - hU) + b * (hC - hV)) * bumpStrength * 3.5);
    }

    // Emissive surfaces (lamps, LEDs)
    if (emissive > 0.01) {
      radiance += throughput * albedo * emissive;
      break;
    }

    // Dielectric Glass / Water Transmission
    if (transmission > 0.05) {
      vec3 etaN = frontFace ? N : -N;
      float eta = frontFace ? (1.0 / ior) : ior;
      float cosI = clamp(dot(-rd, etaN), 0.0, 1.0);
      float F = schlickFresnel(cosI, ior);
      vec3 microN = roughness < 0.06 ? etaN : sampleGGX(etaN, roughness);

      if (rand() < F) {
        rd = reflect(rd, microN);
        ro = hit.pos + etaN * 0.002;
      } else {
        vec3 refr = refract(rd, microN, eta);
        if (length(refr) < 0.01) {
          rd = reflect(rd, microN);
          ro = hit.pos + etaN * 0.002;
        } else {
          rd = normalize(refr);
          ro = hit.pos - etaN * 0.002;
          throughput *= mix(vec3(1.0), albedo, 0.35);
        }
      }
      lastSpecular = true;
      continue;
    }

    // Next Event Estimation: Direct Soft Sun Shadow Ray (passes through glass!)
    vec3 sunRayDir = sampleCone(uSunDir, 0.99985);
    float ndotl = dot(N, sunRayDir);
    if (ndotl > 0.0) {
      HitInfo sh = traceScene(hit.pos + N * 0.0025, sunRayDir, 300.0, true);
      if (!sh.hit) {
        vec3 diffuseBRDF = albedo * (1.0 - metallic) / 3.14159265;
        vec3 F0 = mix(vec3(0.04), albedo, metallic);
        vec3 H = normalize(sunRayDir - rd);
        float ndoth = max(dot(N, H), 0.0);
        float a = max(0.04, roughness * roughness);
        float a2 = a * a;
        float denom = ndoth * ndoth * (a2 - 1.0) + 1.0;
        float D = a2 / (3.14159265 * denom * denom);
        float F = schlickFresnel(max(dot(H, -rd), 0.0), 1.5);
        vec3 specBRDF = mix(F0, vec3(1.0), F) * D * 0.25;
        radiance += throughput * (diffuseBRDF + specBRDF) * uSunColor * uSunIntensity * ndotl * 2.6;
      }
    }

    // Interior Warm Architectural Downlights (stochastic 1-light sampling across detected fixtures)
    if (uInteriorLights == 1 && bounce <= 2 && uLightCount > 0) {
      int li = clamp(int(rand() * float(uLightCount)), 0, uLightCount - 1);
      vec4 lp = uLights[li];
      if (lp.w > 0.0) {
        vec3 jitterPos = lp.xyz + (vec3(rand(), rand(), rand()) - 0.5) * 0.35;
        vec3 toL = jitterPos - hit.pos;
        float distSq = dot(toL, toL);
        float distL = sqrt(distSq);
        vec3 lDir = toL / distL;
        float lCos = dot(N, lDir);
        if (lCos > 0.0 && distL < 12.0) {
          HitInfo lsh = traceScene(hit.pos + N * 0.0025, lDir, max(0.01, distL - 0.04), true);
          if (!lsh.hit) {
            float atten = lp.w / (1.0 + 0.32 * distSq);
            vec3 warmCol = vec3(1.0, 0.87, 0.70);
            vec3 F0 = mix(vec3(0.04), albedo, metallic);
            vec3 H = normalize(lDir - rd);
            float ndoth = max(dot(N, H), 0.0);
            float a = max(0.06, roughness * roughness);
            float a2 = a * a;
            float denom = ndoth * ndoth * (a2 - 1.0) + 1.0;
            float specL = (a2 / (3.14159265 * denom * denom)) * 0.16;
            vec3 brdf = albedo * (1.0 - metallic) / 3.14159265 + F0 * specL;
            radiance += throughput * brdf * warmCol * atten * lCos * float(uLightCount);
          }
        }
      }
    }

    // Russian Roulette termination after bounce 2
    if (bounce >= 2) {
      float p = clamp(max(throughput.r, max(throughput.g, throughput.b)), 0.08, 0.95);
      if (rand() > p) break;
      throughput /= p;
    }

    // Sample next bounce (Specular GGX on metals/glossy surfaces vs Cosine Diffuse on matte)
    vec3 F0 = mix(vec3(0.04), albedo, metallic);
    float specProb = (roughness > 0.65 && metallic < 0.2)
      ? 0.06
      : clamp(mix(0.12 + (1.0 - roughness) * 0.55, 1.0, metallic), 0.08, 0.96);
    if (rand() < specProb) {
      vec3 H = sampleGGX(N, roughness);
      vec3 newDir = reflect(rd, H);
      if (dot(newDir, N) <= 0.0) break;
      float F = schlickFresnel(max(dot(H, -rd), 0.0), mix(1.45, 2.5, metallic));
      throughput *= min(mix(F0, vec3(1.0), F) / specProb, vec3(3.5));
      rd = newDir;
      lastSpecular = roughness < 0.25;
    } else {
      rd = sampleCosineHemisphere(N);
      throughput *= albedo * (1.0 - metallic) / (1.0 - specProb);
      lastSpecular = false;
    }
    ro = hit.pos + N * 0.0025;
  }

  vec3 prev = uFrame == 0 ? vec3(0.0) : texelFetch(uPrevAccum, px, 0).rgb;
  vec3 accum = (prev * float(uFrame) + min(radiance, vec3(18.0))) / float(uFrame + 1);
  fragColor = vec4(accum, 1.0);
}`;

const DISPLAY_FS = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uAccumTex;
uniform vec2 uResolution;
uniform float uExposure;
uniform int uDenoise;
uniform int uFrame;

vec3 acesFilmic(vec3 x) {
  float a = 2.51;
  float b = 0.03;
  float c = 2.43;
  float d = 0.59;
  float e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
}

void main() {
  vec2 texel = 1.0 / uResolution;
  vec3 col = texture(uAccumTex, vUv).rgb;

  // Edge-preserving 7x7 denoiser (removes sampling grain without blurring textures)
  if (uDenoise == 1) {
    vec3 nbAvg = vec3(0.0);
    for (int ox = -1; ox <= 1; ox++) {
      for (int oy = -1; oy <= 1; oy++) {
        if (ox == 0 && oy == 0) continue;
        nbAvg += texture(uAccumTex, vUv + vec2(float(ox), float(oy)) * texel).rgb;
      }
    }
    nbAvg /= 8.0;
    float spike = length((col - nbAvg) / (vec3(1.0) + max(nbAvg, vec3(0.0))));
    vec3 ref = (spike > 0.35 && uFrame < 64) ? mix(col, nbAvg, 0.70) : col;
    vec3 refTM = ref / (vec3(1.0) + max(ref, vec3(0.0)));

    // Filter strength eases off gradually (with the square root of the sample count)
    // instead of switching off after a few dozen samples, and uses a wider 7x7 footprint
    // while the image is still noisy. Edges are kept by the tone-mapped range weight.
    float conv = clamp(sqrt(float(uFrame) / 256.0), 0.0, 1.0);
    float rangeK = mix(2.0, 16.0, conv);
    float spatialK = mix(0.12, 0.35, conv);
    vec3 sum = ref;
    float wSum = 1.0;
    for (int x = -3; x <= 3; x++) {
      for (int y = -3; y <= 3; y++) {
        if (x == 0 && y == 0) continue;
        float dist2 = float(x * x + y * y);
        vec3 s = texture(uAccumTex, vUv + vec2(float(x), float(y)) * texel).rgb;
        vec3 sTM = s / (vec3(1.0) + max(s, vec3(0.0)));
        float diff = length(sTM - refTM);
        float w = exp(-diff * diff * rangeK - dist2 * spatialK);
        sum += s * w;
        wSum += w;
      }
    }
    col = sum / wSum;
  }

  col *= uExposure;
  col = acesFilmic(col);
  col = pow(col, vec3(1.0 / 2.2));
  fragColor = vec4(col, 1.0);
}`;

function compileShader(gl, type, src) {
  const s = gl.createShader(type);
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
    throw new Error(gl.getShaderInfoLog(s) || 'Shader compile failed');
  }
  return s;
}

function createProg(gl, vsSrc, fsSrc) {
  const p = gl.createProgram();
  gl.attachShader(p, compileShader(gl, gl.VERTEX_SHADER, vsSrc));
  gl.attachShader(p, compileShader(gl, gl.FRAGMENT_SHADER, fsSrc));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
    throw new Error(gl.getProgramInfoLog(p) || 'Program link failed');
  }
  return p;
}

export class CyclesPathTracer {
  constructor(canvas, doc, renderer) {
    this.canvas = canvas;
    this.doc = doc;
    this.renderer = renderer;
    this.gl = canvas.getContext('webgl2', { antialias: false, preserveDrawingBuffer: true });
    if (!this.gl) throw new Error('WebGL2 unavailable');
    this.gl.getExtension('EXT_color_buffer_float');

    this.active = false;
    this.paused = false;
    this.frame = 0;
    this.maxSamples = 256;
    this.exposure = 1.15;
    this.sunIntensity = 1.35;
    this.skyIntensity = 1.0;
    this.interiorLights = true;
    this.denoise = true;
    this.aperture = 0.0;
    this.focusDist = 10.0;
    this.scale = 1.0;
    try {
      const dbg = this.gl.getExtension('WEBGL_debug_renderer_info');
      const rStr = dbg ? String(this.gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '') : '';
      if (/swiftshader|llvmpipe|softpipe|software/i.test(rStr)) {
        this.scale = 0.50;
      }
    } catch {}

    this.progPT = createProg(this.gl, QUAD_VS, PATHTRACE_FS);
    this.progDisp = createProg(this.gl, QUAD_VS, DISPLAY_FS);
    this.emptyVAO = this.gl.createVertexArray();

    this.accumTex = [null, null];
    this.accumFBO = [null, null];
    this.accumW = 0;
    this.accumH = 0;

    this.triTex = null;
    this.bvhTex = null;
    this.matTex = null;
    this.texArray = null;
    this.triTexWidth = 1024;
    this.bvhTexWidth = 1024;
    this.displayDirty = true;
  }

  allocateAccumBuffers(w, h) {
    const gl = this.gl;
    if (this.accumW === w && this.accumH === h && this.accumTex[0]) return;
    for (let i = 0; i < 2; i++) {
      if (this.accumTex[i]) gl.deleteTexture(this.accumTex[i]);
      if (this.accumFBO[i]) gl.deleteFramebuffer(this.accumFBO[i]);

      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, w, h, 0, gl.RGBA, gl.FLOAT, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

      const fbo = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);

      this.accumTex[i] = tex;
      this.accumFBO[i] = fbo;
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.accumW = w;
    this.accumH = h;
    this.frame = 0;
  }

  buildSceneData() {
    const gl = this.gl;
    const matList = Array.from(this.doc.materials.values());
    const matIndexMap = new Map();
    matList.forEach((m, i) => matIndexMap.set(m.id, i));

    // 1. Upload 512x512 Texture2DArray for all materials (cached unless material signatures changed)
    const texSize = 512;
    const matSig = matList.map((m) => {
      const pk = m.photoDataUrl ? (isPhotoCached(m.photoDataUrl, texSize) ? `P:${m.photoDataUrl.length}` : 'P:loading') : '';
      return `${m.id}:${m.color}:${m.texType}:${pk}`;
    }).join('|');
    if (!this.texArray || this._cachedMatSig !== matSig) {
      if (this.texArray) gl.deleteTexture(this.texArray);
      this.texArray = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.texArray);
      gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.RGBA8, texSize, texSize, Math.max(1, matList.length));
      for (let i = 0; i < matList.length; i++) {
        const c = generateProceduralTextureCanvas(matList[i], texSize, () => {
          this._cachedMatSig = '';
          this.dirty = true;
          this.reset();
        });
        gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, i, texSize, texSize, 1, gl.RGBA, gl.UNSIGNED_BYTE, c);
      }
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.REPEAT);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.REPEAT);
      this._cachedMatSig = matSig;
    }

    // 2. Pack Material DataTexture (3 texels per material)
    const matFloats = new Float32Array(Math.max(1, matList.length) * 3 * 4);
    for (let i = 0; i < matList.length; i++) {
      const m = matList[i];
      const rgb = hexToRgbNorm(m.color);
      const trans = (m.opacity ?? 1.0) < 0.95 ? 1.0 - (m.opacity ?? 1.0) * 0.45 : 0.0;
      const b = i * 12;
      matFloats[b + 0] = rgb[0];
      matFloats[b + 1] = rgb[1];
      matFloats[b + 2] = rgb[2];
      matFloats[b + 3] = m.roughness ?? 0.6;
      matFloats[b + 4] = m.metallic ?? 0.0;
      matFloats[b + 5] = trans;
      matFloats[b + 6] = m.ior ?? 1.48;
      matFloats[b + 7] = m.emissive ?? 0.0;
      matFloats[b + 8] = m.texType === 'solid' ? -1.0 : i;
      matFloats[b + 9] = m.bump ?? 0.1;
      matFloats[b + 10] = m.scale ?? 2.0;
      matFloats[b + 11] = 0;
    }
    if (this.matTex) gl.deleteTexture(this.matTex);
    this.matTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.matTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, Math.max(1, matList.length) * 3, 1, 0, gl.RGBA, gl.FLOAT, matFloats);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);

    // 3. Collect all visible triangles, smooth normals, and actual interior light fixtures
    const tris = [];
    const lightCandidates = [];
    const lampWarmIdx = matIndexMap.get('lamp_warm') ?? matIndexMap.get('light_panel') ?? -1;

    const visit = (ctxId, worldMat, groupName = '') => {
      const ctx = this.doc.contexts.get(ctxId);
      if (!ctx) return;

      // Fast O(E) soft-edge lookup set
      const softEdgeKeys = new Set();
      for (const e of ctx.edges.values()) {
        if (e.soft) {
          softEdgeKeys.add(`${e.v1}|${e.v2}`);
          softEdgeKeys.add(`${e.v2}|${e.v1}`);
        }
      }

      // Build soft-vertex smooth normal lookup inside context
      const vertSmoothSum = new Map();
      const faceSoftness = new Map();
      for (const face of ctx.faces.values()) {
        if (!this.doc.isLayerVisible(face.layerId)) continue;
        let hasSoft = false;
        if (softEdgeKeys.size > 0) {
          for (const lp of face.loops) {
            for (let i = 0; i < lp.length; i++) {
              if (softEdgeKeys.has(`${lp[i]}|${lp[(i + 1) % lp.length]}`)) {
                hasSoft = true;
                break;
              }
            }
            if (hasSoft) break;
          }
        }
        faceSoftness.set(face.id, hasSoft);
        if (hasSoft) {
          for (const lp of face.loops) {
            for (const vid of lp) {
              const cur = vertSmoothSum.get(vid) || v3();
              vertSmoothSum.set(vid, add3(cur, face.normal));
            }
          }
        }
      }

      const inLightGroup = /ceiling light|light fixture|pendant|chandelier/i.test(groupName);
      for (const face of ctx.faces.values()) {
        if (!this.doc.isLayerVisible(face.layerId)) continue;
        const tri = this.doc.triangulateFace(ctx, face);
        if (!tri || !tri.indices.length) continue;

        const mat = this.doc.materials.get(face.materialId) || this.doc.materials.get('plaster');
        let matIdx = matIndexMap.get(mat.id) ?? 0;
        const isEmissive = (mat.emissive ?? 0) > 0.5 || (inLightGroup && lampWarmIdx >= 0 && mat.id !== 'frame_white' && mat.id !== 'steel');
        if (isEmissive && (mat.emissive ?? 0) <= 0.5 && lampWarmIdx >= 0) {
          matIdx = lampWarmIdx;
        }
        const texScale = mat.scale || 2.0;
        const fNorm = norm3(mat4TransformDir(worldMat, tri.normal));
        const worldPts = tri.pts3D.map((p) => mat4TransformPoint(worldMat, p));

        if (isEmissive && worldPts.length > 0) {
          let sx = 0, sy = 0, sz = 0;
          for (const p of worldPts) { sx += p.x; sy += p.y; sz += p.z; }
          const n = worldPts.length;
          lightCandidates.push({
            x: sx / n,
            y: sy / n,
            z: sz / n - 0.12, // Nudge below fixture plane to avoid self-shadowing
          });
        }

        // Map vertex coords to smoothed normals if face borders soft edges
        const isSoft = faceSoftness.get(face.id);
        const getVNorm = (ptWorld, ptLocal) => {
          if (!isSoft) return fNorm;
          for (const vid of face.loops[0]) {
            const v = ctx.vertices.get(vid);
            if (v && Math.hypot(v.x - ptLocal.x, v.y - ptLocal.y, v.z - ptLocal.z) < 1e-3) {
              const sum = vertSmoothSum.get(vid);
              if (sum) return norm3(mat4TransformDir(worldMat, sum));
            }
          }
          return fNorm;
        };

        const fitUVs = mat.texType === 'photo' ? computeFaceFitUVs(worldPts, fNorm) : (WORLD_PROJ_TEXTYPES.has(mat.texType) ? computeWorldProjUVs(worldPts, fNorm, mat) : null);
        for (let i = 0; i < tri.indices.length; i += 3) {
          const i0 = tri.indices[i], i1 = tri.indices[i + 1], i2 = tri.indices[i + 2];
          const p0 = worldPts[i0], p1 = worldPts[i1], p2 = worldPts[i2];
          const n0 = getVNorm(p0, tri.pts3D[i0]);
          const n1 = getVNorm(p1, tri.pts3D[i1]);
          const n2 = getVNorm(p2, tri.pts3D[i2]);
          const uv0 = fitUVs ? fitUVs[i0] : { x: tri.uvs[i0].x / texScale, y: tri.uvs[i0].y / texScale };
          const uv1 = fitUVs ? fitUVs[i1] : { x: tri.uvs[i1].x / texScale, y: tri.uvs[i1].y / texScale };
          const uv2 = fitUVs ? fitUVs[i2] : { x: tri.uvs[i2].x / texScale, y: tri.uvs[i2].y / texScale };
          const c = scale3(add3(p0, add3(p1, p2)), 1 / 3);
          tris.push({ p0, p1, p2, n0, n1, n2, fNorm, uv0, uv1, uv2, matIdx, c });
        }
      }

      for (const grp of ctx.groups.values()) {
        if (grp.hidden || !this.doc.isLayerVisible(grp.layerId)) continue;
        visit(grp.contextId, mat4Mul(worldMat, new Float32Array(grp.matrix)), grp.name || groupName);
      }
    };
    visit(this.doc.rootContextId, mat4Identity(), '');

    // Cluster detected lights into up to 12 room fixtures
    const clustered = [];
    for (const lc of lightCandidates) {
      let merged = false;
      for (const c of clustered) {
        if (Math.hypot(c.x - lc.x, c.y - lc.y, c.z - lc.z) < 1.15) {
          c.x = (c.x * c.n + lc.x) / (c.n + 1);
          c.y = (c.y * c.n + lc.y) / (c.n + 1);
          c.z = Math.min(c.z, lc.z);
          c.n += 1;
          merged = true;
          break;
        }
      }
      if (!merged) clustered.push({ x: lc.x, y: lc.y, z: lc.z, n: 1 });
    }
    this._detectedLights = clustered.slice(0, 12);

    // 4. Build Binary BVH
    const nodes = [];
    const indices = tris.map((_, i) => i);

    const buildNode = (start, end) => {
      const nodeIdx = nodes.length;
      nodes.push(null);

      let minX = Infinity, minY = Infinity, minZ = Infinity;
      let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
      for (let i = start; i < end; i++) {
        const t = tris[indices[i]];
        for (const p of [t.p0, t.p1, t.p2]) {
          if (p.x < minX) minX = p.x; if (p.y < minY) minY = p.y; if (p.z < minZ) minZ = p.z;
          if (p.x > maxX) maxX = p.x; if (p.y > maxY) maxY = p.y; if (p.z > maxZ) maxZ = p.z;
        }
      }
      const pad = 1e-4;
      const bmin = [minX - pad, minY - pad, minZ - pad];
      const bmax = [maxX + pad, maxY + pad, maxZ + pad];

      const count = end - start;
      if (count <= 4) {
        nodes[nodeIdx] = { bmin, bmax, leftOrStart: start, rightOrNegCount: -count };
        return nodeIdx;
      }

      const sx = maxX - minX, sy = maxY - minY, sz = maxZ - minZ;
      const axis = sx >= sy && sx >= sz ? 'x' : sy >= sz ? 'y' : 'z';
      const sub = indices.slice(start, end).sort((a, b) => tris[a].c[axis] - tris[b].c[axis]);
      for (let i = 0; i < sub.length; i++) indices[start + i] = sub[i];

      const mid = start + (count >> 1);
      const left = buildNode(start, mid);
      const right = buildNode(mid, end);
      nodes[nodeIdx] = { bmin, bmax, leftOrStart: left, rightOrNegCount: right };
      return nodeIdx;
    };

    if (tris.length > 0) buildNode(0, tris.length);
    else nodes.push({ bmin: [0, 0, 0], bmax: [0, 0, 0], leftOrStart: 0, rightOrNegCount: 0 });

    // Pack reordered triangles (7 texels per tri)
    const triTexels = Math.max(1, tris.length) * 7;
    const triW = 1024;
    const triH = Math.ceil(triTexels / triW);
    const triData = new Float32Array(triW * triH * 4);
    for (let i = 0; i < tris.length; i++) {
      const t = tris[indices[i]];
      const o = i * 7 * 4;
      triData[o + 0] = t.p0.x; triData[o + 1] = t.p0.y; triData[o + 2] = t.p0.z; triData[o + 3] = t.matIdx;
      triData[o + 4] = t.p1.x; triData[o + 5] = t.p1.y; triData[o + 6] = t.p1.z; triData[o + 7] = t.uv0.x;
      triData[o + 8] = t.p2.x; triData[o + 9] = t.p2.y; triData[o + 10] = t.p2.z; triData[o + 11] = t.uv0.y;
      triData[o + 12] = t.n0.x; triData[o + 13] = t.n0.y; triData[o + 14] = t.n0.z; triData[o + 15] = t.uv1.x;
      triData[o + 16] = t.n1.x; triData[o + 17] = t.n1.y; triData[o + 18] = t.n1.z; triData[o + 19] = t.uv1.y;
      triData[o + 20] = t.n2.x; triData[o + 21] = t.n2.y; triData[o + 22] = t.n2.z; triData[o + 23] = t.uv2.x;
      triData[o + 24] = t.uv2.y; triData[o + 25] = t.fNorm.x; triData[o + 26] = t.fNorm.y; triData[o + 27] = t.fNorm.z;
    }

    if (this.triTex) gl.deleteTexture(this.triTex);
    this.triTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.triTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, triW, triH, 0, gl.RGBA, gl.FLOAT, triData);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    this.triTexWidth = triW;

    // Pack BVH nodes (2 texels per node)
    const bvhTexels = nodes.length * 2;
    const bvhW = 1024;
    const bvhH = Math.ceil(bvhTexels / bvhW);
    const bvhData = new Float32Array(bvhW * bvhH * 4);
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      const o = i * 8;
      bvhData[o + 0] = n.bmin[0]; bvhData[o + 1] = n.bmin[1]; bvhData[o + 2] = n.bmin[2]; bvhData[o + 3] = n.leftOrStart;
      bvhData[o + 4] = n.bmax[0]; bvhData[o + 5] = n.bmax[1]; bvhData[o + 6] = n.bmax[2]; bvhData[o + 7] = n.rightOrNegCount;
    }

    if (this.bvhTex) gl.deleteTexture(this.bvhTex);
    this.bvhTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.bvhTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, bvhW, bvhH, 0, gl.RGBA, gl.FLOAT, bvhData);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    this.bvhTexWidth = bvhW;

    this.triCount = tris.length;
    this._lightsFlat = null;
    this.frame = 0;
  }

  getInteriorLightsFlat() {
    if (this._lightsFlat) return { flat: this._lightsFlat, count: this._lightCount };
    const flat = new Float32Array(12 * 4);
    const detected = this._detectedLights || [];
    let count = 0;

    for (let i = 0; i < Math.min(12, detected.length); i++) {
      const l = detected[i];
      flat[i * 4 + 0] = l.x;
      flat[i * 4 + 1] = l.y;
      flat[i * 4 + 2] = l.z;
      flat[i * 4 + 3] = 0.65;
      count++;
    }

    // Add gentle room-scale ceiling fill only if fewer than 4 physical light fixtures exist
    if (count < 4) {
      const m = this.doc.computeSceneMetrics();
      const cx = (m.min.x + m.max.x) * 0.5;
      const cy = (m.min.y + m.max.y) * 0.5;
      const sx = Math.max(2, (m.max.x - m.min.x) * 0.25);
      const sy = Math.max(2, (m.max.y - m.min.y) * 0.25);
      const z = Math.max(2.0, Math.min(2.65, m.max.z - 0.55));
      const fallbacks = [
        [cx - sx, cy + sy, z, 1.1],
        [cx + sx, cy + sy, z, 1.1],
        [cx - sx, cy - sy, z, 1.1],
        [cx + sx, cy - sy, z, 1.1],
        [cx, cy, z, 1.2],
      ];
      for (const fb of fallbacks) {
        if (count >= 6) break;
        flat[count * 4 + 0] = fb[0];
        flat[count * 4 + 1] = fb[1];
        flat[count * 4 + 2] = fb[2];
        flat[count * 4 + 3] = fb[3];
        count++;
      }
    }

    this._lightsFlat = flat;
    this._lightCount = count;
    return { flat, count };
  }

  reset() {
    this.frame = 0;
    this.tileY = 0;
    this.displayDirty = true;
  }

  renderStep(forceDisplay = false) {
    if (!this.active) return;
    const gl = this.gl;

    const rect = this.canvas.getBoundingClientRect();
    // Cap the traced resolution: a single full-screen pass at high DPI can run long
    // enough on large scenes for the GPU driver to reset (WebGL context lost).
    let dpr = Math.min(window.devicePixelRatio || 1, 1.5) * this.scale;
    const maxPixels = this.maxPixels || 1.0e6;
    const px = rect.width * rect.height * dpr * dpr;
    if (px > maxPixels) dpr *= Math.sqrt(maxPixels / px);
    const w = Math.max(64, Math.floor(rect.width * dpr));
    const h = Math.max(64, Math.floor(rect.height * dpr));

    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
      this.displayDirty = true;
    }
    this.allocateAccumBuffers(w, h);

    if (!this.triTex) {
      this.buildSceneData();
      this.displayDirty = true;
    }

    const willTrace = !this.paused && this.frame < this.maxSamples;
    if (!willTrace && !this.displayDirty && !forceDisplay) {
      return;
    }

    const readIdx = this.frame % 2;
    const writeIdx = 1 - readIdx;

    if (willTrace) {
      const { eye, target } = this.renderer.getCameraMatrices();
      const fwd = norm3(sub3(target, eye));
      const worldUp = Math.abs(fwd.z) > 0.995 ? v3(0, 1, 0) : v3(0, 0, 1);
      const right = norm3(cross3(fwd, worldUp));
      const up = norm3(cross3(right, fwd));
      const { sunDir, sunColor } = this.renderer.getSunVectorAndColor();

      const sectionPlanes = this.renderer.getActiveSectionUniforms();
      const sectionFlat = new Float32Array(12);
      for (let i = 0; i < sectionPlanes.length; i++) sectionFlat.set(sectionPlanes[i], i * 4);

      gl.bindFramebuffer(gl.FRAMEBUFFER, this.accumFBO[writeIdx]);
      gl.viewport(0, 0, w, h);
      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.BLEND);

      gl.useProgram(this.progPT);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.accumTex[readIdx]);
      gl.uniform1i(gl.getUniformLocation(this.progPT, 'uPrevAccum'), 0);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.triTex);
      gl.uniform1i(gl.getUniformLocation(this.progPT, 'uTriTex'), 1);
      gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, this.bvhTex);
      gl.uniform1i(gl.getUniformLocation(this.progPT, 'uBvhTex'), 2);
      gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, this.matTex);
      gl.uniform1i(gl.getUniformLocation(this.progPT, 'uMatTex'), 3);
      gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.texArray);
      gl.uniform1i(gl.getUniformLocation(this.progPT, 'uTexArray'), 4);

      gl.uniform1i(gl.getUniformLocation(this.progPT, 'uTriTexWidth'), this.triTexWidth);
      gl.uniform1i(gl.getUniformLocation(this.progPT, 'uBvhTexWidth'), this.bvhTexWidth);
      gl.uniform1i(gl.getUniformLocation(this.progPT, 'uFrame'), this.frame);
      gl.uniform2f(gl.getUniformLocation(this.progPT, 'uResolution'), w, h);

      gl.uniform3f(gl.getUniformLocation(this.progPT, 'uCamPos'), eye.x, eye.y, eye.z);
      gl.uniform3f(gl.getUniformLocation(this.progPT, 'uCamForward'), fwd.x, fwd.y, fwd.z);
      gl.uniform3f(gl.getUniformLocation(this.progPT, 'uCamRight'), right.x, right.y, right.z);
      gl.uniform3f(gl.getUniformLocation(this.progPT, 'uCamUp'), up.x, up.y, up.z);
      gl.uniform1f(gl.getUniformLocation(this.progPT, 'uTanHalfFov'), Math.tan(this.renderer.camera.fov * 0.5));
      gl.uniform1f(gl.getUniformLocation(this.progPT, 'uAspect'), w / h);
      gl.uniform1i(gl.getUniformLocation(this.progPT, 'uOrtho'), this.renderer.camera.ortho && !this.renderer.camera.walkMode ? 1 : 0);
      gl.uniform1f(gl.getUniformLocation(this.progPT, 'uOrthoSize'), this.renderer.camera.orthoSize);
      gl.uniform1f(gl.getUniformLocation(this.progPT, 'uFocusDist'), this.focusDist);
      gl.uniform1f(gl.getUniformLocation(this.progPT, 'uAperture'), this.aperture);

      const { flat: lightsFlat, count: lightCount } = this.getInteriorLightsFlat();
      gl.uniform3f(gl.getUniformLocation(this.progPT, 'uSunDir'), sunDir.x, sunDir.y, sunDir.z);
      gl.uniform3f(gl.getUniformLocation(this.progPT, 'uSunColor'), sunColor[0], sunColor[1], sunColor[2]);
      gl.uniform1f(gl.getUniformLocation(this.progPT, 'uSunIntensity'), this.sunIntensity);
      gl.uniform1f(gl.getUniformLocation(this.progPT, 'uSkyIntensity'), this.skyIntensity);
      gl.uniform1i(gl.getUniformLocation(this.progPT, 'uInteriorLights'), this.interiorLights ? 1 : 0);
      gl.uniform1i(gl.getUniformLocation(this.progPT, 'uLightCount'), lightCount);
      gl.uniform4fv(gl.getUniformLocation(this.progPT, 'uLights'), lightsFlat);
      gl.uniform4fv(gl.getUniformLocation(this.progPT, 'uSectionPlanes'), sectionFlat);
      gl.uniform1i(gl.getUniformLocation(this.progPT, 'uSectionCount'), sectionPlanes.length);

      // Trace the frame in horizontal strips, a few per animation frame, so no single
      // GPU submission runs long enough to trip the driver watchdog. Cost per strip is
      // scaled by scene size (stripBudget / stripsPerStep can be tuned per device).
      gl.bindVertexArray(this.emptyVAO);
      gl.enable(gl.SCISSOR_TEST);
      const triFactor = Math.max(1, Math.log2(Math.max(2, this.triCount)) / 12);
      const stripPixels = Math.max(16384, Math.floor((this.stripBudget || 120000) / triFactor));
      const stripH = Math.max(8, Math.min(h, Math.floor(stripPixels / w)));
      // Adapt how many strips go out per animation frame: add more while frames stay
      // quick, back off when the GPU queue starts to slow the page down.
      const nowT = performance.now();
      const stepDt = this._lastStepT ? nowT - this._lastStepT : 16;
      this._lastStepT = nowT;
      if (!this.stripsPerStep) this.stripsPerStep = 2;
      if (stepDt < 22) this.stripsPerStep = Math.min(24, this.stripsPerStep + 1);
      else if (stepDt > 45) this.stripsPerStep = Math.max(1, this.stripsPerStep - 1);
      const stripsPerStep = this.stripsPerStep;
      if (!this.tileY || this.tileY >= h) this.tileY = 0;
      for (let k = 0; k < stripsPerStep && this.tileY < h; k++) {
        const sh = Math.min(stripH, h - this.tileY);
        gl.scissor(0, this.tileY, w, sh);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.flush();
        this.tileY += sh;
      }
      gl.disable(gl.SCISSOR_TEST);
      if (this.tileY >= h) {
        this.tileY = 0;
        this.frame++;
        this.displayDirty = true;
      } else if (this.frame > 0 && !forceDisplay) {
        // Mid-frame: keep showing the last completed frame.
        gl.bindVertexArray(null);
        return;
      }
    }

    // Tone-mapped + Denoised Display Pass to Screen
    const dispTex = this.accumTex[this.frame % 2];
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, w, h);
    gl.useProgram(this.progDisp);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, dispTex);
    gl.uniform1i(gl.getUniformLocation(this.progDisp, 'uAccumTex'), 0);
    gl.uniform2f(gl.getUniformLocation(this.progDisp, 'uResolution'), w, h);
    gl.uniform1f(gl.getUniformLocation(this.progDisp, 'uExposure'), this.exposure);
    gl.uniform1i(gl.getUniformLocation(this.progDisp, 'uDenoise'), this.denoise ? 1 : 0);
    gl.uniform1i(gl.getUniformLocation(this.progDisp, 'uFrame'), this.frame);

    gl.bindVertexArray(this.emptyVAO);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindVertexArray(null);
    this.displayDirty = false;
  }
}
