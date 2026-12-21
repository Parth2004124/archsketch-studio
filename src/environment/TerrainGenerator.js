// @ts-check
// Site terrain: a square heightfield centred on the building, with a flat building pad,
// three generation modes (flat, gentle slope, procedural heightmap), optional edge
// blending into the horizon ground, user sculpt edits, and an architectural plinth
// "cutaway" skirt when the site is shown as a bounded model base.
//
// This module is pure CPU code (no WebGL) so it can be unit tested in Node.

import { fbm2, smoothstep } from './random.js';

/**
 * @typedef {Object} Footprint  World-space XY bounds of the architectural model.
 * @property {number} minX
 * @property {number} minY
 * @property {number} maxX
 * @property {number} maxY
 */

/**
 * @typedef {'flat'|'slope'|'heightmap'} TerrainMode
 */

/**
 * @typedef {Object} TerrainParams
 * @property {TerrainMode} mode
 * @property {number} seed
 * @property {number} size          Site width in metres (square).
 * @property {number} resolution    Grid cells per side.
 * @property {number} amplitude     Heightmap relief in metres.
 * @property {number} slopeGrade    Fall per metre for 'slope' mode (0.05 = 5 %).
 * @property {number} slopeDirDeg   Downhill direction in model degrees (0 = toward +Y).
 * @property {number} padMargin     Flat pad margin around the footprint in metres.
 * @property {number} padBlend      Distance over which the pad blends into the terrain.
 * @property {boolean} edgeBlend    Blend the outer rim to edgeTarget (for the horizon ground).
 * @property {number} edgeTarget    Height the rim blends to.
 */

/**
 * @typedef {Object} HeightField
 * @property {number} n         Vertices per side.
 * @property {number} size
 * @property {number} cx        Site centre X.
 * @property {number} cy        Site centre Y.
 * @property {number} cell      Cell size in metres.
 * @property {Float32Array} base     Generated heights, before edits.
 * @property {Float32Array} edits    Sculpt deltas (metres), same layout as base.
 * @property {Float32Array} heights  base + edits.
 * @property {number} minZ
 * @property {number} maxZ
 * @property {number} padZ
 * @property {Footprint} footprint
 */

export const PAD_Z = -0.02; // just under the z = 0 working plane, so the CAD grid stays visible

/**
 * Signed distance from a point to an axis-aligned rectangle (negative inside).
 * @param {number} x @param {number} y @param {Footprint} r
 */
export function rectDistance(x, y, r) {
  const cx = (r.minX + r.maxX) * 0.5;
  const cy = (r.minY + r.maxY) * 0.5;
  const hx = (r.maxX - r.minX) * 0.5;
  const hy = (r.maxY - r.minY) * 0.5;
  const dx = Math.abs(x - cx) - hx;
  const dy = Math.abs(y - cy) - hy;
  const ox = Math.max(dx, 0);
  const oy = Math.max(dy, 0);
  return Math.hypot(ox, oy) + Math.min(Math.max(dx, dy), 0);
}

/**
 * Generate the heightfield for a site.
 * @param {TerrainParams} p
 * @param {Footprint} fp
 * @param {Float32Array|null} [edits] Optional deltas already sized for this grid.
 * @returns {HeightField}
 */
export function buildHeightField(p, fp, edits = null) {
  const res = Math.max(8, Math.min(256, Math.round(p.resolution)));
  const n = res + 1;
  const cx = (fp.minX + fp.maxX) * 0.5;
  const cy = (fp.minY + fp.maxY) * 0.5;
  const half = p.size * 0.5;
  const cell = p.size / res;
  const base = new Float32Array(n * n);

  const sd = (p.slopeDirDeg * Math.PI) / 180;
  const dx = Math.sin(sd);
  const dy = Math.cos(sd);
  const nScale = 1 / 38;
  const noiseAtCentre = fbm2(cx * nScale, cy * nScale, p.seed);

  for (let j = 0; j < n; j++) {
    const y = cy - half + j * cell;
    for (let i = 0; i < n; i++) {
      const x = cx - half + i * cell;
      let h = 0;
      if (p.mode === 'slope') {
        h = -p.slopeGrade * ((x - cx) * dx + (y - cy) * dy);
        h += 0.18 * fbm2(x * nScale * 2, y * nScale * 2, p.seed, 3); // keep it from looking machined
      } else if (p.mode === 'heightmap') {
        h = p.amplitude * (fbm2(x * nScale, y * nScale, p.seed) - noiseAtCentre);
      }
      // Flatten the building pad and blend outward
      const d = rectDistance(x, y, fp) - p.padMargin;
      const w = smoothstep(0, Math.max(0.01, p.padBlend), d);
      h = PAD_Z + (h - PAD_Z) * w;
      // Blend the rim into the horizon ground
      if (p.edgeBlend) {
        const e = Math.min(half - Math.abs(x - cx), half - Math.abs(y - cy));
        const we = smoothstep(0, p.size * 0.16, e);
        h = p.edgeTarget + (h - p.edgeTarget) * we;
      }
      base[j * n + i] = h;
    }
  }

  const ed = edits && edits.length === n * n ? edits : new Float32Array(n * n);
  /** @type {HeightField} */
  const field = {
    n, size: p.size, cx, cy, cell, base, edits: ed,
    heights: new Float32Array(n * n), minZ: 0, maxZ: 0, padZ: PAD_Z, footprint: { ...fp },
  };
  recomputeHeights(field);
  return field;
}

/**
 * heights = base + edits; refresh min/max.
 * @param {HeightField} f
 */
export function recomputeHeights(f) {
  let mn = Infinity;
  let mx = -Infinity;
  for (let k = 0; k < f.heights.length; k++) {
    const h = f.base[k] + f.edits[k];
    f.heights[k] = h;
    if (h < mn) mn = h;
    if (h > mx) mx = h;
  }
  f.minZ = mn;
  f.maxZ = mx;
}

/**
 * Bilinear height lookup; returns null outside the site.
 * @param {HeightField} f @param {number} x @param {number} y
 */
export function sampleHeight(f, x, y) {
  const half = f.size * 0.5;
  const u = (x - (f.cx - half)) / f.cell;
  const v = (y - (f.cy - half)) / f.cell;
  if (u < 0 || v < 0 || u > f.n - 1 || v > f.n - 1) return null;
  const i = Math.min(f.n - 2, Math.floor(u));
  const j = Math.min(f.n - 2, Math.floor(v));
  const fu = u - i;
  const fv = v - j;
  const h00 = f.heights[j * f.n + i];
  const h10 = f.heights[j * f.n + i + 1];
  const h01 = f.heights[(j + 1) * f.n + i];
  const h11 = f.heights[(j + 1) * f.n + i + 1];
  return (h00 * (1 - fu) + h10 * fu) * (1 - fv) + (h01 * (1 - fu) + h11 * fu) * fv;
}

/**
 * Unit surface normal at a grid vertex (central differences).
 * @param {HeightField} f @param {number} i @param {number} j
 */
export function gridNormal(f, i, j) {
  const n = f.n;
  const hl = f.heights[j * n + Math.max(0, i - 1)];
  const hr = f.heights[j * n + Math.min(n - 1, i + 1)];
  const hd = f.heights[Math.max(0, j - 1) * n + i];
  const hu = f.heights[Math.min(n - 1, j + 1) * n + i];
  const sx = (hr - hl) / (((i > 0 && i < n - 1) ? 2 : 1) * f.cell);
  const sy = (hu - hd) / (((j > 0 && j < n - 1) ? 2 : 1) * f.cell);
  const len = Math.hypot(sx, sy, 1);
  return { x: -sx / len, y: -sy / len, z: 1 / len };
}

/**
 * Slope at a world point as rise/run (0 = level).
 * @param {HeightField} f @param {number} x @param {number} y
 */
export function sampleSlope(f, x, y) {
  const e = f.cell;
  const hx1 = sampleHeight(f, x + e, y);
  const hx0 = sampleHeight(f, x - e, y);
  const hy1 = sampleHeight(f, x, y + e);
  const hy0 = sampleHeight(f, x, y - e);
  if (hx1 === null || hx0 === null || hy1 === null || hy0 === null) return 0;
  return Math.hypot((hx1 - hx0) / (2 * e), (hy1 - hy0) / (2 * e));
}

/**
 * @typedef {Object} TerrainPalette  RGB triples in 0..1 (display space).
 * @property {number[]} grass
 * @property {number[]} grassDry
 * @property {number[]} dirt
 * @property {number[]} sand
 * @property {number[]} rock
 * @property {number[]} soil      Plinth cutaway colour.
 * @property {number[]} soilDark  Plinth base strata.
 */

/** @param {number[]} a @param {number[]} b @param {number} t */
const mix3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/**
 * @typedef {Object} TerrainMesh
 * @property {Float32Array} vertices  Interleaved pos3 normal3 color3 (stride 9 floats).
 * @property {Uint32Array} indices
 * @property {number} topIndexCount   Indices that belong to the walkable top surface.
 * @property {number} baseZ
 */

/**
 * Build the GPU mesh for the terrain top surface plus, optionally, the plinth skirt.
 * @param {HeightField} f
 * @param {{palette: TerrainPalette, skirt: boolean, plinthDepth: number, waterLevel: number|null, seed: number}} o
 * @returns {TerrainMesh}
 */
export function buildTerrainMesh(f, o) {
  const n = f.n;
  const half = f.size * 0.5;
  const pal = o.palette;
  const verts = [];
  const idx = [];
  const water = o.waterLevel;

  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const x = f.cx - half + i * f.cell;
      const y = f.cy - half + j * f.cell;
      const h = f.heights[j * n + i];
      const nr = gridNormal(f, i, j);
      const slope = Math.sqrt(Math.max(0, 1 - nr.z * nr.z)) / Math.max(nr.z, 0.05);
      const dry = 0.5 + 0.5 * fbm2(x * 0.05, y * 0.05, o.seed + 77, 3);
      let c = mix3(pal.grass, pal.grassDry, smoothstep(0.35, 0.85, dry));
      c = mix3(c, pal.dirt, smoothstep(0.35, 0.7, slope));
      c = mix3(c, pal.rock, smoothstep(0.75, 1.2, slope));
      if (water !== null) c = mix3(c, pal.sand, 1 - smoothstep(water + 0.15, water + 0.9, h));
      verts.push(x, y, h, nr.x, nr.y, nr.z, c[0], c[1], c[2]);
    }
  }
  for (let j = 0; j < n - 1; j++) {
    for (let i = 0; i < n - 1; i++) {
      const a = j * n + i;
      const b = a + 1;
      const c = a + n;
      const d = c + 1;
      idx.push(a, b, d, a, d, c);
    }
  }
  const topIndexCount = idx.length;
  const baseZ = Math.min(f.minZ, water ?? f.minZ) - o.plinthDepth;

  if (o.skirt) {
    /** @param {number} x @param {number} y @param {number} z @param {number[]} nrm @param {number[]} col */
    const push = (x, y, z, nrm, col) => {
      verts.push(x, y, z, nrm[0], nrm[1], nrm[2], col[0], col[1], col[2]);
      return verts.length / 9 - 1;
    };
    const waterCol = [0.16, 0.36, 0.48];
    /**
     * One side of the plinth. pts walk along the edge; nrm is the outward normal.
     * @param {Array<[number, number, number]>} pts
     * @param {number[]} nrm
     */
    const side = (pts, nrm) => {
      for (let k = 0; k < pts.length - 1; k++) {
        const [x0, y0, h0] = pts[k];
        const [x1, y1, h1] = pts[k + 1];
        // soil band from base to ground, with a darker strata near the base
        const mid = baseZ + o.plinthDepth * 0.35;
        const a0 = push(x0, y0, baseZ, nrm, pal.soilDark);
        const a1 = push(x1, y1, baseZ, nrm, pal.soilDark);
        const b0 = push(x0, y0, Math.min(mid, h0), nrm, pal.soil);
        const b1 = push(x1, y1, Math.min(mid, h1), nrm, pal.soil);
        const c0 = push(x0, y0, h0, nrm, pal.soil);
        const c1 = push(x1, y1, h1, nrm, pal.soil);
        idx.push(a0, a1, b1, a0, b1, b0, b0, b1, c1, b0, c1, c0);
        if (water !== null && (water > h0 || water > h1)) {
          const w0 = push(x0, y0, h0, nrm, waterCol);
          const w1 = push(x1, y1, h1, nrm, waterCol);
          const t0 = push(x0, y0, Math.max(h0, water), nrm, waterCol);
          const t1 = push(x1, y1, Math.max(h1, water), nrm, waterCol);
          idx.push(w0, w1, t1, w0, t1, t0);
        }
      }
    };
    /** @type {Array<[number, number, number]>} */
    const south = [];
    /** @type {Array<[number, number, number]>} */
    const north = [];
    /** @type {Array<[number, number, number]>} */
    const west = [];
    /** @type {Array<[number, number, number]>} */
    const east = [];
    for (let i = 0; i < n; i++) {
      const x = f.cx - half + i * f.cell;
      south.push([x, f.cy - half, f.heights[i]]);
      north.push([f.cx + half - i * f.cell, f.cy + half, f.heights[(n - 1) * n + (n - 1 - i)]]);
    }
    for (let j = 0; j < n; j++) {
      const y = f.cy - half + j * f.cell;
      east.push([f.cx + half, y, f.heights[j * n + n - 1]]);
      west.push([f.cx - half, f.cy + half - j * f.cell, f.heights[(n - 1 - j) * n]]);
    }
    side(south, [0, -1, 0]);
    side(east, [1, 0, 0]);
    side(north, [0, 1, 0]);
    side(west, [-1, 0, 0]);
    // underside
    const dn = [0, 0, -1];
    const q0 = push(f.cx - half, f.cy - half, baseZ, dn, pal.soilDark);
    const q1 = push(f.cx + half, f.cy - half, baseZ, dn, pal.soilDark);
    const q2 = push(f.cx + half, f.cy + half, baseZ, dn, pal.soilDark);
    const q3 = push(f.cx - half, f.cy + half, baseZ, dn, pal.soilDark);
    idx.push(q0, q2, q1, q0, q3, q2);
  }

  return { vertices: new Float32Array(verts), indices: new Uint32Array(idx), topIndexCount, baseZ };
}

/**
 * Ray / heightfield intersection by marching half a cell at a time, then bisection.
 * Only used when Terrain Edit mode is on, never by the CAD snapping or selection code.
 * @param {HeightField} f
 * @param {{x:number,y:number,z:number}} ro
 * @param {{x:number,y:number,z:number}} rd  Unit direction.
 * @param {number} [maxT]
 */
export function raycastHeightField(f, ro, rd, maxT = 2000) {
  const half = f.size * 0.5;
  // Clip ray to the site's bounding box
  const bmin = [f.cx - half, f.cy - half, f.minZ - 0.5];
  const bmax = [f.cx + half, f.cy + half, f.maxZ + 0.5];
  const o = [ro.x, ro.y, ro.z];
  const d = [rd.x, rd.y, rd.z];
  let t0 = 0;
  let t1 = maxT;
  for (let a = 0; a < 3; a++) {
    if (Math.abs(d[a]) < 1e-9) {
      if (o[a] < bmin[a] || o[a] > bmax[a]) return null;
    } else {
      let ta = (bmin[a] - o[a]) / d[a];
      let tb = (bmax[a] - o[a]) / d[a];
      if (ta > tb) [ta, tb] = [tb, ta];
      t0 = Math.max(t0, ta);
      t1 = Math.min(t1, tb);
      if (t0 > t1) return null;
    }
  }
  const step = f.cell * 0.5;
  /** @param {number} t */
  const gap = (t) => {
    const x = ro.x + rd.x * t;
    const y = ro.y + rd.y * t;
    const h = sampleHeight(f, x, y);
    return h === null ? 1 : ro.z + rd.z * t - h;
  };
  let prevT = t0;
  let prev = gap(t0);
  if (prev < 0) return null; // starts under ground
  for (let t = t0 + step; t <= t1 + step; t += step) {
    const tt = Math.min(t, t1);
    const g = gap(tt);
    if (g <= 0) {
      let lo = prevT;
      let hi = tt;
      for (let k = 0; k < 24; k++) {
        const mid = (lo + hi) * 0.5;
        if (gap(mid) > 0) lo = mid; else hi = mid;
      }
      const th = (lo + hi) * 0.5;
      const point = { x: ro.x + rd.x * th, y: ro.y + rd.y * th, z: ro.z + rd.z * th };
      const i = Math.round((point.x - (f.cx - half)) / f.cell);
      const j = Math.round((point.y - (f.cy - half)) / f.cell);
      const normal = gridNormal(f, Math.max(0, Math.min(f.n - 1, i)), Math.max(0, Math.min(f.n - 1, j)));
      return { t: th, point, normal };
    }
    prevT = tt;
    prev = g;
    if (tt >= t1) break;
  }
  return null;
}

/**
 * @typedef {'raise'|'lower'|'smooth'} SculptMode
 */

/**
 * Apply one brush dab. The building pad (footprint + margin) is protected so sculpting
 * can never push terrain through the model. Returns true if any vertex changed.
 * @param {HeightField} f
 * @param {number} x @param {number} y
 * @param {number} radius  metres
 * @param {number} amount  metres per dab at the brush centre
 * @param {SculptMode} mode
 * @param {number} padMargin
 */
export function sculptHeightField(f, x, y, radius, amount, mode, padMargin) {
  const half = f.size * 0.5;
  const n = f.n;
  const i0 = Math.max(0, Math.floor((x - radius - (f.cx - half)) / f.cell));
  const i1 = Math.min(n - 1, Math.ceil((x + radius - (f.cx - half)) / f.cell));
  const j0 = Math.max(0, Math.floor((y - radius - (f.cy - half)) / f.cell));
  const j1 = Math.min(n - 1, Math.ceil((y + radius - (f.cy - half)) / f.cell));
  let changed = false;
  let avg = 0;
  let cnt = 0;
  if (mode === 'smooth') {
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { avg += f.heights[j * n + i]; cnt++; }
    avg /= Math.max(1, cnt);
  }
  for (let j = j0; j <= j1; j++) {
    for (let i = i0; i <= i1; i++) {
      const px = f.cx - half + i * f.cell;
      const py = f.cy - half + j * f.cell;
      const r = Math.hypot(px - x, py - y) / radius;
      if (r >= 1) continue;
      const protect = smoothstep(0, 1.5, rectDistance(px, py, f.footprint) - padMargin);
      if (protect <= 0) continue;
      const w = (1 - r * r) * (1 - r * r) * protect;
      const k = j * n + i;
      if (mode === 'raise') f.edits[k] += amount * w;
      else if (mode === 'lower') f.edits[k] -= amount * w;
      else f.edits[k] += (avg - f.heights[k]) * Math.min(1, w * 0.5);
      changed = true;
    }
  }
  if (changed) recomputeHeights(f);
  return changed;
}

/**
 * Pack sculpt deltas (metres) as base64 Int16 centimetres for the project file.
 * @param {Float32Array} edits
 */
export function encodeEdits(edits) {
  let any = false;
  const q = new Int16Array(edits.length);
  for (let k = 0; k < edits.length; k++) {
    const v = Math.round(edits[k] * 100);
    q[k] = Math.max(-32767, Math.min(32767, v));
    if (q[k] !== 0) any = true;
  }
  if (!any) return null;
  const bytes = new Uint8Array(q.buffer);
  let s = '';
  for (let k = 0; k < bytes.length; k += 0x8000) s += String.fromCharCode.apply(null, Array.from(bytes.subarray(k, k + 0x8000)));
  return btoa(s);
}

/**
 * @param {string} b64
 * @param {number} expectedLength
 * @returns {Float32Array|null}
 */
export function decodeEdits(b64, expectedLength) {
  try {
    const s = atob(b64);
    if (s.length !== expectedLength * 2) return null;
    const bytes = new Uint8Array(s.length);
    for (let k = 0; k < s.length; k++) bytes[k] = s.charCodeAt(k);
    const q = new Int16Array(bytes.buffer);
    const out = new Float32Array(expectedLength);
    for (let k = 0; k < expectedLength; k++) out[k] = q[k] / 100;
    return out;
  } catch {
    return null;
  }
}

/**
 * Resample sculpt deltas from an older grid (different size, resolution or centre)
 * onto a new one, so edits survive when the site is resized.
 * @param {{n:number,size:number,cx:number,cy:number,edits:Float32Array}} src
 * @param {{n:number,size:number,cx:number,cy:number}} dst
 */
export function resampleEdits(src, dst) {
  const out = new Float32Array(dst.n * dst.n);
  const sCell = src.size / (src.n - 1);
  const dCell = dst.size / (dst.n - 1);
  for (let j = 0; j < dst.n; j++) {
    for (let i = 0; i < dst.n; i++) {
      const x = dst.cx - dst.size / 2 + i * dCell;
      const y = dst.cy - dst.size / 2 + j * dCell;
      const u = (x - (src.cx - src.size / 2)) / sCell;
      const v = (y - (src.cy - src.size / 2)) / sCell;
      if (u < 0 || v < 0 || u > src.n - 1 || v > src.n - 1) continue;
      const i0 = Math.min(src.n - 2, Math.floor(u));
      const j0 = Math.min(src.n - 2, Math.floor(v));
      const fu = u - i0;
      const fv = v - j0;
      const e = src.edits;
      const sn = src.n;
      out[j * dst.n + i] =
        (e[j0 * sn + i0] * (1 - fu) + e[j0 * sn + i0 + 1] * fu) * (1 - fv) +
        (e[(j0 + 1) * sn + i0] * (1 - fu) + e[(j0 + 1) * sn + i0 + 1] * fu) * fv;
    }
  }
  return out;
}
