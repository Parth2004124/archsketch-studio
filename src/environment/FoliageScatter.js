// @ts-check
// Procedural low-poly foliage meshes (two LODs for trees) and seeded scattering of
// instances around the building. Every species is drawn with one instanced draw call
// per LOD, so a thousand trees cost the same number of draw calls as one.
//
// Pure CPU code; the GPU side lives in EnvironmentManager.

import { createRng, smoothstep, valueNoise2 } from './random.js';
import { rectDistance, sampleHeight, sampleSlope } from './TerrainGenerator.js';

/**
 * @typedef {Object} FoliageMesh
 * @property {Float32Array} vertices  pos3 normal3 color3 (stride 9). Local units: height 1 = instance sZ metres.
 * @property {Uint16Array} indices
 */

/** Floats per instance: x, y, z, rotation, scaleXY, scaleZ, tint, phase */
export const INSTANCE_STRIDE = 8;

/** @typedef {'off'|'low'|'medium'|'high'} FoliageDensity */

/** @type {Record<FoliageDensity, number>} */
export const DENSITY_FACTOR = { off: 0, low: 0.4, medium: 1, high: 2.1 };

/**
 * @typedef {Object} FoliageMix  Per-hectare counts at Medium density.
 * @property {number} treesPerHa
 * @property {number} coniferShare  0..1 share of trees that are conifers.
 * @property {number} shrubsPerHa
 * @property {number} grassPerHa
 * @property {number} treeSpacing   Minimum spacing between trunks in metres.
 * @property {number} clearingBias  Metres over which tree likelihood ramps up away from the building (bigger = wider clearing).
 */

/** @param {number[]} a @param {number} s */
const scaleC = (a, s) => [a[0] * s, a[1] * s, a[2] * s];

class MeshBuilder {
  constructor() {
    /** @type {number[]} */ this.v = [];
    /** @type {number[]} */ this.i = [];
  }

  /** @param {number[]} p @param {number[]} nrm @param {number[]} c */
  vert(p, nrm, c) {
    this.v.push(p[0], p[1], p[2], nrm[0], nrm[1], nrm[2], c[0], c[1], c[2]);
    return this.v.length / 9 - 1;
  }

  /**
   * Open cylinder or cone frustum along Z.
   * @param {number} r0 @param {number} r1 @param {number} z0 @param {number} z1 @param {number} seg @param {number[]} col @param {number[]} col1
   */
  frustum(r0, r1, z0, z1, seg, col, col1 = col) {
    const base = this.v.length / 9;
    const slope = (r0 - r1) / Math.max(1e-6, z1 - z0);
    for (let k = 0; k <= seg; k++) {
      const a = (k / seg) * Math.PI * 2;
      const cx = Math.cos(a);
      const cy = Math.sin(a);
      const nl = Math.hypot(1, slope);
      const nrm = [cx / nl, cy / nl, slope / nl];
      this.vert([cx * r0, cy * r0, z0], nrm, col);
      this.vert([cx * r1, cy * r1, z1], nrm, col1);
    }
    for (let k = 0; k < seg; k++) {
      const a = base + k * 2;
      this.i.push(a, a + 2, a + 3, a, a + 3, a + 1);
    }
  }

  /**
   * Low-poly ellipsoid (UV sphere), coloured darker underneath for cheap occlusion.
   * @param {number[]} c Centre. @param {number[]} r Radii. @param {number} seg @param {number} rings @param {number[]} col @param {() => number} rng
   */
  blob(c, r, seg, rings, col, rng) {
    const base = this.v.length / 9;
    for (let y = 0; y <= rings; y++) {
      const th = (y / rings) * Math.PI;
      const sz = -Math.cos(th);
      const sr = Math.sin(th);
      for (let k = 0; k <= seg; k++) {
        const a = (k / seg) * Math.PI * 2;
        const jitter = y === 0 || y === rings ? 1 : 0.9 + rng() * 0.2;
        const n = [Math.cos(a) * sr, Math.sin(a) * sr, sz];
        const p = [c[0] + n[0] * r[0] * jitter, c[1] + n[1] * r[1] * jitter, c[2] + n[2] * r[2] * jitter];
        const ao = 0.62 + 0.38 * (0.5 + 0.5 * sz);
        this.vert(p, n, scaleC(col, ao * (0.92 + rng() * 0.16)));
      }
    }
    for (let y = 0; y < rings; y++) {
      for (let k = 0; k < seg; k++) {
        const a = base + y * (seg + 1) + k;
        const b = a + seg + 1;
        this.i.push(a, b, b + 1, a, b + 1, a + 1);
      }
    }
  }

  /** @returns {FoliageMesh} */
  build() {
    return { vertices: new Float32Array(this.v), indices: new Uint16Array(this.i) };
  }
}

const BARK = [0.36, 0.26, 0.18];
const BARK_TOP = [0.30, 0.22, 0.15];
const LEAF = [0.30, 0.48, 0.20];
const NEEDLE = [0.17, 0.34, 0.20];
const SHRUB = [0.28, 0.44, 0.22];
const GRASS_BASE = [0.24, 0.38, 0.14];
const GRASS_TIP = [0.52, 0.66, 0.30];

/**
 * Broadleaf tree, unit height.
 * @param {'near'|'far'} lod
 */
export function buildBroadleafMesh(lod) {
  const rng = createRng(11);
  const m = new MeshBuilder();
  const near = lod === 'near';
  m.frustum(0.045, 0.028, -0.05, 0.5, near ? 7 : 4, BARK, BARK_TOP);
  const seg = near ? 9 : 5;
  const rings = near ? 6 : 3;
  m.blob([0, 0, 0.66], [0.27, 0.27, 0.24], seg, rings, LEAF, rng);
  if (near) {
    m.blob([0.13, 0.06, 0.52], [0.19, 0.19, 0.16], 7, 5, scaleC(LEAF, 0.95), rng);
    m.blob([-0.12, -0.08, 0.55], [0.18, 0.18, 0.16], 7, 5, scaleC(LEAF, 1.05), rng);
    m.blob([0.02, -0.14, 0.78], [0.15, 0.15, 0.13], 7, 5, scaleC(LEAF, 1.08), rng);
  } else {
    m.blob([0.04, 0.0, 0.52], [0.24, 0.22, 0.14], 5, 3, scaleC(LEAF, 0.95), rng);
  }
  return m.build();
}

/**
 * Conifer, unit height.
 * @param {'near'|'far'} lod
 */
export function buildConiferMesh(lod) {
  const m = new MeshBuilder();
  const near = lod === 'near';
  const seg = near ? 10 : 5;
  m.frustum(0.03, 0.02, -0.05, 0.3, near ? 6 : 4, BARK, BARK_TOP);
  const tiers = near ? [[0.2, 0.55, 0.22], [0.4, 0.75, 0.17], [0.58, 1.0, 0.12]] : [[0.2, 0.7, 0.22], [0.5, 1.0, 0.14]];
  tiers.forEach(([z0, z1, r], k) => {
    const shade = 0.78 + k * 0.1;
    m.frustum(r, 0.0, z0, z1, seg, scaleC(NEEDLE, shade * 0.8), scaleC(NEEDLE, shade * 1.15));
  });
  return m.build();
}

/** Shrub, unit width. */
export function buildShrubMesh() {
  const rng = createRng(29);
  const m = new MeshBuilder();
  m.blob([0, 0, 0.22], [0.5, 0.5, 0.32], 8, 4, SHRUB, rng);
  m.blob([0.22, 0.1, 0.18], [0.3, 0.3, 0.22], 6, 3, scaleC(SHRUB, 1.08), rng);
  return m.build();
}

/** Grass clump of thin blades, unit height. */
export function buildGrassMesh() {
  const rng = createRng(5);
  const m = new MeshBuilder();
  const up = [0, 0, 1];
  for (let b = 0; b < 7; b++) {
    const a = rng() * Math.PI * 2;
    const ox = Math.cos(a) * 0.08 * rng();
    const oy = Math.sin(a) * 0.08 * rng();
    const lean = 0.15 + rng() * 0.25;
    const w = 0.025 + rng() * 0.02;
    const h = 0.6 + rng() * 0.4;
    const px = -Math.sin(a) * w;
    const py = Math.cos(a) * w;
    const tip = [ox + Math.cos(a) * lean * h, oy + Math.sin(a) * lean * h, h];
    const i0 = m.vert([ox - px, oy - py, 0], up, GRASS_BASE);
    const i1 = m.vert([ox + px, oy + py, 0], up, GRASS_BASE);
    const i2 = m.vert(tip, up, GRASS_TIP);
    m.i.push(i0, i1, i2);
  }
  return m.build();
}

/**
 * @typedef {Object} ScatterInput
 * @property {import('./TerrainGenerator.js').HeightField} field
 * @property {number|null} waterLevel
 * @property {FoliageDensity} density
 * @property {FoliageMix} mix
 * @property {number} seed
 * @property {number} padMargin
 */

/**
 * @typedef {Object} ScatterResult
 * @property {Float32Array} broadleaf
 * @property {Float32Array} conifer
 * @property {Float32Array} shrub
 * @property {Float32Array} grass
 */

/**
 * Scatter foliage instances on the terrain. Instances are never placed on the building
 * footprint (plus a clearance sized to each plant), in water, on steep ground, or
 * hanging over the plinth edge.
 * @param {ScatterInput} inp
 * @returns {ScatterResult}
 */
export function scatterFoliage(inp) {
  const empty = { broadleaf: new Float32Array(0), conifer: new Float32Array(0), shrub: new Float32Array(0), grass: new Float32Array(0) };
  const k = DENSITY_FACTOR[inp.density] ?? 0;
  if (k <= 0) return empty;
  const f = inp.field;
  const fp = f.footprint;
  const half = f.size * 0.5;
  const fpArea = (fp.maxX - fp.minX + 2 * inp.padMargin) * (fp.maxY - fp.minY + 2 * inp.padMargin);
  const ha = Math.max(0, f.size * f.size - fpArea) / 10000;
  const rng = createRng(inp.seed * 7919 + 13);
  const water = inp.waterLevel;

  /** @param {number} x @param {number} y */
  const edgeDist = (x, y) => Math.min(half - Math.abs(x - f.cx), half - Math.abs(y - f.cy));
  /** @param {number} m */
  const randIn = (m) => (rng() * 2 - 1) * (half - m);

  // ---- Trees: dart throwing with a spacing grid ----
  const treeTarget = Math.min(1400, Math.round(inp.mix.treesPerHa * ha * k));
  const spacing = Math.max(1.5, inp.mix.treeSpacing / Math.sqrt(Math.max(0.6, k)));
  const cellSize = spacing;
  /** @type {Map<string, Array<[number, number]>>} */
  const grid = new Map();
  /** @param {number} x @param {number} y */
  const tooClose = (x, y) => {
    const gx = Math.floor(x / cellSize);
    const gy = Math.floor(y / cellSize);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      const list = grid.get(`${gx + a},${gy + b}`);
      if (!list) continue;
      for (const [px, py] of list) if ((px - x) ** 2 + (py - y) ** 2 < spacing * spacing) return true;
    }
    return false;
  };
  /** @param {number} x @param {number} y */
  const mark = (x, y) => {
    const key = `${Math.floor(x / cellSize)},${Math.floor(y / cellSize)}`;
    const list = grid.get(key);
    if (list) list.push([x, y]); else grid.set(key, [[x, y]]);
  };

  /** @type {number[]} */ const broad = [];
  /** @type {number[]} */ const conif = [];
  let placed = 0;
  for (let attempt = 0; attempt < treeTarget * 40 && placed < treeTarget; attempt++) {
    const x = f.cx + randIn(1);
    const y = f.cy + randIn(1);
    const isConifer = rng() < inp.mix.coniferShare;
    const sZ = isConifer ? 8 + rng() * 7 : 5.5 + rng() * 4.5;
    const sXY = sZ * (isConifer ? 0.62 + rng() * 0.18 : 0.85 + rng() * 0.3);
    const crown = sXY * (isConifer ? 0.24 : 0.34);
    const d = rectDistance(x, y, fp);
    const clear = inp.padMargin + 1.0 + crown;
    if (d < clear) continue;
    if (edgeDist(x, y) < crown + 0.5) continue;
    // Clearing / perimeter bias: likelihood rises with distance from the building
    if (rng() > 0.15 + 0.85 * smoothstep(clear, clear + inp.mix.clearingBias, d)) continue;
    // Natural clumping
    if (rng() > 0.45 + 0.55 * (0.5 + 0.5 * valueNoise2(x * 0.06, y * 0.06, inp.seed + 3))) continue;
    const h = sampleHeight(f, x, y);
    if (h === null) continue;
    if (water !== null && h < water + 0.35) continue;
    if (sampleSlope(f, x, y) > 0.65) continue;
    if (tooClose(x, y)) continue;
    mark(x, y);
    (isConifer ? conif : broad).push(x, y, h - 0.08, rng() * Math.PI * 2, sXY, sZ, rng(), rng() * 6.283);
    placed++;
  }

  // ---- Shrubs: allowed closer to the building as foundation planting ----
  /** @type {number[]} */ const shrubs = [];
  const shrubTarget = Math.min(2000, Math.round(inp.mix.shrubsPerHa * ha * k));
  for (let attempt = 0; attempt < shrubTarget * 12 && shrubs.length / INSTANCE_STRIDE < shrubTarget; attempt++) {
    const x = f.cx + randIn(0.6);
    const y = f.cy + randIn(0.6);
    const s = 0.7 + rng() * 1.1;
    const d = rectDistance(x, y, fp);
    if (d < inp.padMargin * 0.35 + s * 0.55) continue;
    if (edgeDist(x, y) < s * 0.55) continue;
    if (rng() > 0.35 + 0.65 * (0.5 + 0.5 * valueNoise2(x * 0.09, y * 0.09, inp.seed + 9))) continue;
    const h = sampleHeight(f, x, y);
    if (h === null || (water !== null && h < water + 0.2)) continue;
    if (sampleSlope(f, x, y) > 0.8) continue;
    shrubs.push(x, y, h - 0.05, rng() * Math.PI * 2, s, s * (0.75 + rng() * 0.5), rng(), rng() * 6.283);
  }

  // ---- Grass clumps ----
  /** @type {number[]} */ const grass = [];
  const grassTarget = Math.min(36000, Math.round(inp.mix.grassPerHa * ha * k));
  for (let attempt = 0; attempt < grassTarget * 3 && grass.length / INSTANCE_STRIDE < grassTarget; attempt++) {
    const x = f.cx + randIn(0.3);
    const y = f.cy + randIn(0.3);
    if (rectDistance(x, y, fp) < 0.35) continue;
    if (rng() > 0.3 + 0.7 * (0.5 + 0.5 * valueNoise2(x * 0.2, y * 0.2, inp.seed + 21))) continue;
    const h = sampleHeight(f, x, y);
    if (h === null || (water !== null && h < water + 0.08)) continue;
    if (sampleSlope(f, x, y) > 1.0) continue;
    const s = 0.22 + rng() * 0.3;
    grass.push(x, y, h - 0.01, rng() * Math.PI * 2, s * 1.4, s, rng(), rng() * 6.283);
  }

  return {
    broadleaf: new Float32Array(broad),
    conifer: new Float32Array(conif),
    shrub: new Float32Array(shrubs),
    grass: new Float32Array(grass),
  };
}

/**
 * Re-seat instances on the terrain after sculpting, without re-scattering.
 * @param {Float32Array} inst
 * @param {import('./TerrainGenerator.js').HeightField} field
 * @param {number} sink
 */
export function reseatInstances(inst, field, sink) {
  for (let o = 0; o < inst.length; o += INSTANCE_STRIDE) {
    const h = sampleHeight(field, inst[o], inst[o + 1]);
    if (h !== null) inst[o + 2] = h - sink;
  }
}
