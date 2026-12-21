// @ts-check
// EnvironmentManager: owns the site terrain, foliage, water, horizon ground and sky dome,
// their GPU resources, presets and persistence.
//
// Isolation from CAD tools
// ------------------------
// ArchSketch Studio does not use a scene graph; CAD picking is a CPU ray test against
// renderer.pickMeshes / renderer.pickEdges, which are rebuilt only from the B-Rep
// document. Environment geometry lives in this manager's own GPU buffers and is never
// added to the document, to pickMeshes/pickEdges, to computeSceneMetrics(), or to the
// exporters. That is the equivalent of a separate render layer that raycasters ignore.
// The only way to hit the terrain is renderer.pickScene(..., PICK_LAYERS.TERRAIN), which
// answers only while Terrain Edit mode is on.

import { ENVIRONMENT_PRESETS, DEFAULT_PRESET_ID } from './presets.js';
import {
  buildHeightField,
  buildTerrainMesh,
  raycastHeightField,
  sculptHeightField,
  encodeEdits,
  decodeEdits,
  resampleEdits,
  sampleHeight,
} from './TerrainGenerator.js';
import {
  INSTANCE_STRIDE,
  buildBroadleafMesh,
  buildConiferMesh,
  buildShrubMesh,
  buildGrassMesh,
  scatterFoliage,
  reseatInstances,
} from './FoliageScatter.js';
import { createDefaultSunState, computeSunLighting, skyColorCPU } from './SolarSkySystem.js';
import {
  SKY_VS, SKY_FS, TERRAIN_VS, TERRAIN_FS, WATER_VS, WATER_FS,
  FOLIAGE_VS, FOLIAGE_FS, FOLIAGE_SHADOW_VS, DEPTH_ONLY_FS,
} from './shaders.js';

/** Bit flags for renderer.pickScene(). CAD tools always use ARCHITECTURE only. */
export const PICK_LAYERS = Object.freeze({
  ARCHITECTURE: 1 << 0,
  TERRAIN: 1 << 1,
});

const PAD_MARGIN = 2.5;
const PAD_BLEND = 7;
const PLINTH_DEPTH = 1.4;
const HORIZON_Z = -0.07;
const RESOLUTION = 128;

/**
 * @typedef {Object} EnvironmentState  Everything saved with the project.
 * @property {number} version
 * @property {boolean} enabled
 * @property {string} preset
 * @property {{mode: import('./TerrainGenerator.js').TerrainMode, seed: number, size: number, amplitude: number, slopeGrade: number, slopeDirDeg: number}} terrain
 * @property {{enabled: boolean, level: number}} water
 * @property {boolean} horizon
 * @property {{density: import('./FoliageScatter.js').FoliageDensity, seed: number}} foliage
 * @property {number} fogDensity
 * @property {{n:number, size:number, cx:number, cy:number, data:string}|null} edits
 * @property {import('./SolarSkySystem.js').SunState} [sun]
 */

/**
 * @typedef {Object} FrameContext
 * @property {Float32Array} vp
 * @property {Float32Array} invVP
 * @property {Float32Array} lightVP
 * @property {{x:number,y:number,z:number}} eye
 * @property {{x:number,y:number,z:number}} forward
 * @property {boolean} ortho
 * @property {import('./SolarSkySystem.js').SunLighting} light
 * @property {number[]} fogColor
 * @property {number} fogDensity
 * @property {boolean} shadows
 * @property {number} styleMode
 * @property {WebGLTexture} shadowTex
 * @property {boolean} physicalSky
 */

/**
 * @typedef {Object} GpuMesh
 * @property {WebGLBuffer} vbo
 * @property {WebGLBuffer} ibo
 * @property {number} count
 */

/**
 * @typedef {Object} FoliageBatch
 * @property {string} key
 * @property {GpuMesh} mesh
 * @property {WebGLBuffer|null} instBuf
 * @property {WebGLVertexArrayObject|null} vao
 * @property {number} instances
 * @property {[number, number]} lod
 * @property {boolean} fade
 * @property {number} sway
 * @property {number} translucency
 * @property {boolean} castShadow
 * @property {'broadleaf'|'conifer'|'shrub'|'grass'} species
 */

/**
 * @param {WebGL2RenderingContext} gl @param {number} type @param {string} src
 */
function compile(gl, type, src) {
  const s = /** @type {WebGLShader} */ (gl.createShader(type));
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) console.error('[environment]', gl.getShaderInfoLog(s));
  return s;
}

/**
 * @param {WebGL2RenderingContext} gl @param {string} vs @param {string} fs
 */
function program(gl, vs, fs) {
  const p = /** @type {WebGLProgram} */ (gl.createProgram());
  const v = compile(gl, gl.VERTEX_SHADER, vs);
  const f = compile(gl, gl.FRAGMENT_SHADER, fs);
  gl.attachShader(p, v);
  gl.attachShader(p, f);
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) console.error('[environment]', gl.getProgramInfoLog(p));
  gl.deleteShader(v);
  gl.deleteShader(f);
  return p;
}

/** @returns {EnvironmentState} */
export function defaultEnvironmentState(presetId = DEFAULT_PRESET_ID) {
  const p = ENVIRONMENT_PRESETS[presetId] || ENVIRONMENT_PRESETS[DEFAULT_PRESET_ID];
  return {
    version: 1,
    enabled: true,
    preset: presetId,
    terrain: { mode: p.terrainMode, seed: 7, size: p.size, amplitude: p.amplitude, slopeGrade: p.slopeGrade, slopeDirDeg: p.slopeDirDeg },
    water: { enabled: p.water, level: p.waterLevel },
    horizon: p.horizon,
    foliage: { density: p.density, seed: 3 },
    fogDensity: p.fogDensity,
    edits: null,
  };
}

export class EnvironmentManager {
  /**
   * @param {WebGL2RenderingContext} gl
   * @param {{sun: import('./SolarSkySystem.js').SunState, skyTheme: string}} host  The renderer.
   */
  constructor(gl, host) {
    this.gl = gl;
    this.host = host;
    /** @type {EnvironmentState} */
    this.state = defaultEnvironmentState();
    /** @type {Set<(reason: string) => void>} */
    this.listeners = new Set();

    this.terrainEdit = { active: false, radius: 4, strength: 0.12, stroking: false, hover: /** @type {{x:number,y:number,z:number}|null} */ (null) };

    /** @type {import('./TerrainGenerator.js').HeightField|null} */
    this.field = null;
    this.footprintKey = '';
    this.terrainDirty = true;
    this.terrainMeshDirty = false;
    this.foliageDirty = true;
    /** @type {import('./FoliageScatter.js').ScatterResult|null} */
    this.instances = null;

    /** Count of live GL buffers/VAOs created by this manager (leak check). */
    this.liveObjects = 0;
    this.stats = { drawCalls: 0, instances: 0, terrainTriangles: 0, foliageTriangles: 0 };
    this.startTime = performance.now();

    this.progSky = program(gl, SKY_VS, SKY_FS);
    this.progTerrain = program(gl, TERRAIN_VS, TERRAIN_FS);
    this.progWater = program(gl, WATER_VS, WATER_FS);
    this.progFoliage = program(gl, FOLIAGE_VS, FOLIAGE_FS);
    this.progFoliageShadow = program(gl, FOLIAGE_SHADOW_VS, DEPTH_ONLY_FS);
    /** @type {Map<WebGLProgram, Map<string, WebGLUniformLocation|null>>} */
    this.uniformCache = new Map();

    this.skyVAO = this._track(gl.createVertexArray());

    /** @type {{vao: WebGLVertexArrayObject, vbo: WebGLBuffer, ibo: WebGLBuffer, count: number, topCount: number}|null} */
    this.terrainGpu = null;
    /** @type {{vao: WebGLVertexArrayObject, vbo: WebGLBuffer, count: number}|null} */
    this.horizonGpu = null;
    /** @type {{vao: WebGLVertexArrayObject, vbo: WebGLBuffer, count: number}|null} */
    this.waterGpu = null;

    // Static foliage meshes (built once, shared by every regenerate)
    const meshes = {
      broadleafNear: this._uploadMesh(buildBroadleafMesh('near')),
      broadleafFar: this._uploadMesh(buildBroadleafMesh('far')),
      coniferNear: this._uploadMesh(buildConiferMesh('near')),
      coniferFar: this._uploadMesh(buildConiferMesh('far')),
      shrub: this._uploadMesh(buildShrubMesh()),
      grass: this._uploadMesh(buildGrassMesh()),
    };
    this.meshes = meshes;
    const LOD_SWITCH = 55;
    /** @type {FoliageBatch[]} */
    this.batches = [
      { key: 'broadleafNear', species: 'broadleaf', mesh: meshes.broadleafNear, lod: [0, LOD_SWITCH], fade: false, sway: 0.45, translucency: 0.35, castShadow: true, instBuf: null, vao: null, instances: 0 },
      { key: 'broadleafFar', species: 'broadleaf', mesh: meshes.broadleafFar, lod: [LOD_SWITCH, 480], fade: false, sway: 0.45, translucency: 0.35, castShadow: false, instBuf: null, vao: null, instances: 0 },
      { key: 'coniferNear', species: 'conifer', mesh: meshes.coniferNear, lod: [0, LOD_SWITCH], fade: false, sway: 0.4, translucency: 0.2, castShadow: true, instBuf: null, vao: null, instances: 0 },
      { key: 'coniferFar', species: 'conifer', mesh: meshes.coniferFar, lod: [LOD_SWITCH, 480], fade: false, sway: 0.4, translucency: 0.2, castShadow: false, instBuf: null, vao: null, instances: 0 },
      { key: 'shrub', species: 'shrub', mesh: meshes.shrub, lod: [0, 170], fade: false, sway: 0.25, translucency: 0.3, castShadow: true, instBuf: null, vao: null, instances: 0 },
      { key: 'grass', species: 'grass', mesh: meshes.grass, lod: [0, 75], fade: true, sway: 0.0, translucency: 0.45, castShadow: false, instBuf: null, vao: null, instances: 0 },
    ];
  }

  // ------------------------------------------------------------------ state

  /** @param {(reason: string) => void} fn */
  onChange(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** @param {string} reason */
  _emit(reason) {
    for (const fn of this.listeners) fn(reason);
  }

  /** Call after changing host.sun (time, date, location, north) so it gets saved. */
  notifySunChanged() {
    this._emit('sun');
  }

  /**
   * Keep doc.environment in step with this manager, and reload when a project file is
   * opened. Undo/redo also fire 'load', but they keep doc.environment unchanged, which
   * the identity check below skips.
   * @param {{environment: any, onChange: (fn: (reason: string) => void) => unknown}} doc
   */
  bindDocument(doc) {
    /** @type {any} */
    this._lastSerialized = undefined;
    this.onChange(() => {
      this._lastSerialized = this.serialize();
      doc.environment = this._lastSerialized;
    });
    doc.onChange((reason) => {
      if (reason === 'load' && doc.environment !== this._lastSerialized) this.load(doc.environment);
    });
    this.load(doc.environment);
  }

  get preset() {
    return ENVIRONMENT_PRESETS[this.state.preset] || ENVIRONMENT_PRESETS[DEFAULT_PRESET_ID];
  }

  /**
   * Apply a preset, replacing terrain, water, foliage and fog settings. Sculpt edits
   * are cleared because they belong to the previous landform.
   * @param {string} id
   */
  applyPreset(id) {
    const p = ENVIRONMENT_PRESETS[id];
    if (!p) return;
    const keepSeed = this.state.terrain.seed;
    const keepFoliageSeed = this.state.foliage.seed;
    const enabled = this.state.enabled;
    this.state = defaultEnvironmentState(id);
    this.state.enabled = enabled;
    this.state.terrain.seed = keepSeed;
    this.state.foliage.seed = keepFoliageSeed;
    this.host.skyTheme = p.skyTheme;
    if (this.field) this.field.edits.fill(0);
    this._invalidate();
    this._emit('preset');
  }

  /**
   * Shallow-merge settings, e.g. update({terrain: {mode: 'slope'}}).
   * @param {Partial<Omit<EnvironmentState, 'terrain'|'water'|'foliage'>> & {terrain?: Partial<EnvironmentState['terrain']>, water?: Partial<EnvironmentState['water']>, foliage?: Partial<EnvironmentState['foliage']>}} patch
   */
  update(patch) {
    const s = this.state;
    let terrainChanged = false;
    let foliageChanged = false;
    if (patch.terrain) { Object.assign(s.terrain, patch.terrain); terrainChanged = true; }
    if (patch.water) { Object.assign(s.water, patch.water); terrainChanged = true; }
    if (patch.horizon !== undefined && patch.horizon !== s.horizon) { s.horizon = patch.horizon; terrainChanged = true; }
    if (patch.foliage) { Object.assign(s.foliage, patch.foliage); foliageChanged = true; }
    if (patch.fogDensity !== undefined) s.fogDensity = patch.fogDensity;
    if (patch.enabled !== undefined) s.enabled = patch.enabled;
    if (terrainChanged) this._invalidate();
    else if (foliageChanged) this.foliageDirty = true;
    this._emit('settings');
  }

  /** New random seeds for terrain and foliage; clears sculpt edits. */
  reseed() {
    this.state.terrain.seed = (Math.random() * 1e6) | 0;
    this.state.foliage.seed = (Math.random() * 1e6) | 0;
    this.state.edits = null;
    if (this.field) this.field.edits.fill(0);
    this._invalidate();
    this._emit('settings');
  }

  clearTerrainEdits() {
    this.state.edits = null;
    if (this.field) this.field.edits.fill(0);
    this._invalidate();
    this._emit('edits');
  }

  _invalidate() {
    this.terrainDirty = true;
    this.foliageDirty = true;
  }

  /** @returns {EnvironmentState} */
  serialize() {
    const s = this.state;
    const sun = this.host.sun;
    return {
      ...JSON.parse(JSON.stringify({ ...s, sun: undefined })),
      sun: {
        hour: sun.hour, year: sun.year, month: sun.month, day: sun.day,
        latitude: sun.latitude, longitude: sun.longitude, utcOffset: sun.utcOffset,
        northAngle: sun.northAngle, animating: false,
      },
    };
  }

  /**
   * Load settings saved with a project (or defaults for projects saved before this
   * feature existed). Called on startup and whenever a project file is opened.
   * @param {Partial<EnvironmentState>|null|undefined} saved
   */
  load(saved) {
    const def = defaultEnvironmentState(saved && typeof saved.preset === 'string' && ENVIRONMENT_PRESETS[saved.preset] ? saved.preset : DEFAULT_PRESET_ID);
    const s = saved || {};
    this.state = {
      ...def,
      enabled: s.enabled ?? def.enabled,
      terrain: { ...def.terrain, ...(s.terrain || {}) },
      water: { ...def.water, ...(s.water || {}) },
      horizon: s.horizon ?? def.horizon,
      foliage: { ...def.foliage, ...(s.foliage || {}) },
      fogDensity: s.fogDensity ?? def.fogDensity,
      edits: s.edits ?? null,
    };
    if (s.sun) {
      const d = createDefaultSunState();
      Object.assign(this.host.sun, { ...d, ...s.sun, animating: false });
    }
    if (this.field) this.field.edits.fill(0);
    this.field = null;
    this.footprintKey = '';
    this._invalidate();
    this._emit('load');
  }

  // ------------------------------------------------------------------ generation

  /**
   * Per-frame update: regenerate terrain and foliage only when the settings or the
   * building footprint changed.
   * @param {{min:{x:number,y:number,z:number}, max:{x:number,y:number,z:number}}} metrics
   */
  syncWithModel(metrics) {
    if (!this.state.enabled) return;
    const q = (/** @type {number} */ v) => Math.round(v * 4) / 4;
    const fp = { minX: q(metrics.min.x), minY: q(metrics.min.y), maxX: q(metrics.max.x), maxY: q(metrics.max.y) };
    const key = `${fp.minX},${fp.minY},${fp.maxX},${fp.maxY}`;
    if (key !== this.footprintKey) {
      this.footprintKey = key;
      this._footprint = fp;
      this.terrainDirty = true;
      this.foliageDirty = true;
    }
    if (this.terrainDirty) this._regenerateTerrain();
    if (this.terrainMeshDirty) this._uploadTerrainMesh();
    if (this.foliageDirty) this._regenerateFoliage();
  }

  _regenerateTerrain() {
    const fp = this._footprint || { minX: -5, minY: -5, maxX: 5, maxY: 5 };
    const s = this.state;
    const fpSpan = Math.max(fp.maxX - fp.minX, fp.maxY - fp.minY);
    const size = Math.max(s.terrain.size, fpSpan + 2 * (PAD_MARGIN + PAD_BLEND + 6));
    const waterOn = s.water.enabled;
    const edgeTarget = waterOn ? s.water.level - 0.8 : HORIZON_Z + 0.02;

    // Carry sculpt edits over from the previous grid (or from the saved project)
    /** @type {Float32Array|null} */
    let edits = null;
    const cx = (fp.minX + fp.maxX) / 2;
    const cy = (fp.minY + fp.maxY) / 2;
    const n = RESOLUTION + 1;
    if (this.field && this.field.edits.some((v) => v !== 0)) {
      edits = resampleEdits(this.field, { n, size, cx, cy });
    } else if (s.edits && s.edits.data) {
      const decoded = decodeEdits(s.edits.data, s.edits.n * s.edits.n);
      if (decoded) edits = resampleEdits({ ...s.edits, edits: decoded }, { n, size, cx, cy });
    }

    this.field = buildHeightField({
      mode: s.terrain.mode,
      seed: s.terrain.seed,
      size,
      resolution: RESOLUTION,
      amplitude: s.terrain.amplitude,
      slopeGrade: s.terrain.slopeGrade,
      slopeDirDeg: s.terrain.slopeDirDeg,
      padMargin: PAD_MARGIN,
      padBlend: PAD_BLEND,
      edgeBlend: s.horizon,
      edgeTarget,
    }, fp, edits);
    this.terrainDirty = false;
    this._disposeSurfaceGpu();
    this._uploadTerrainMesh();
    this._buildHorizonAndWater();
  }

  _uploadTerrainMesh() {
    const gl = this.gl;
    const f = this.field;
    if (!f) return;
    const s = this.state;
    const mesh = buildTerrainMesh(f, {
      palette: this.preset.palette,
      skirt: !s.horizon,
      plinthDepth: PLINTH_DEPTH,
      waterLevel: s.water.enabled ? s.water.level : null,
      seed: s.terrain.seed,
    });
    if (!this.terrainGpu) {
      const vao = this._track(gl.createVertexArray());
      const vbo = this._track(gl.createBuffer());
      const ibo = this._track(gl.createBuffer());
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
      const stride = 36;
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, stride, 0);
      gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, stride, 12);
      gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 3, gl.FLOAT, false, stride, 24);
      gl.bindVertexArray(null);
      this.terrainGpu = { vao, vbo, ibo, count: 0, topCount: 0 };
    }
    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.terrainGpu.vbo);
    gl.bufferData(gl.ARRAY_BUFFER, mesh.vertices, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.terrainGpu.ibo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.indices, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, null);
    this.terrainGpu.count = mesh.indices.length;
    this.terrainGpu.topCount = mesh.topIndexCount;
    this.stats.terrainTriangles = mesh.indices.length / 3;
    this.terrainMeshDirty = false;
  }

  _buildHorizonAndWater() {
    const gl = this.gl;
    const f = this.field;
    if (!f) return;
    const s = this.state;
    const R = 1600;
    const half = f.size / 2;
    /**
     * @param {number[]} data  pos3 normal3 colour3 per vertex, two triangles
     */
    const makeQuad = (data) => {
      const vao = this._track(gl.createVertexArray());
      const vbo = this._track(gl.createBuffer());
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 36, 0);
      gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 36, 12);
      gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 3, gl.FLOAT, false, 36, 24);
      gl.bindVertexArray(null);
      return { vao, vbo, count: data.length / 9 };
    };
    /** @param {number} x0 @param {number} y0 @param {number} x1 @param {number} y1 @param {number} z */
    const quad = (x0, y0, x1, y1, z) => {
      const v = (/** @type {number} */ x, /** @type {number} */ y) => [x, y, z, 0, 0, 1, 1, 1, 1];
      return [...v(x0, y0), ...v(x1, y0), ...v(x1, y1), ...v(x0, y0), ...v(x1, y1), ...v(x0, y1)];
    };
    if (s.horizon && !s.water.enabled) {
      this.horizonGpu = makeQuad(quad(f.cx - R, f.cy - R, f.cx + R, f.cy + R, HORIZON_Z));
    }
    if (s.water.enabled) {
      // With the horizon on, the sea runs to the horizon; otherwise water fills the plinth.
      this.waterGpu = s.horizon
        ? makeQuad(quad(f.cx - R, f.cy - R, f.cx + R, f.cy + R, s.water.level))
        : makeQuad(quad(f.cx - half, f.cy - half, f.cx + half, f.cy + half, s.water.level));
    }
  }

  _regenerateFoliage() {
    this.foliageDirty = false;
    this._disposeFoliageInstances();
    const f = this.field;
    if (!f || !this.state.enabled) return;
    const s = this.state;
    this.instances = scatterFoliage({
      field: f,
      waterLevel: s.water.enabled ? s.water.level : null,
      density: s.foliage.density,
      mix: this.preset.mix,
      seed: s.foliage.seed,
      padMargin: PAD_MARGIN,
    });
    this._uploadInstances();
  }

  _uploadInstances() {
    const gl = this.gl;
    const inst = this.instances;
    if (!inst) return;
    let total = 0;
    let tris = 0;
    for (const b of this.batches) {
      const data = inst[b.species];
      b.instances = data.length / INSTANCE_STRIDE;
      if (b.key.endsWith('Near') || !b.key.endsWith('Far')) total += b.instances;
      if (b.instances === 0) continue;
      if (!b.instBuf) b.instBuf = this._track(gl.createBuffer());
      gl.bindBuffer(gl.ARRAY_BUFFER, b.instBuf);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      if (!b.vao) {
        const vao = this._track(gl.createVertexArray());
        gl.bindVertexArray(vao);
        gl.bindBuffer(gl.ARRAY_BUFFER, b.mesh.vbo);
        gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 36, 0);
        gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 36, 12);
        gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 3, gl.FLOAT, false, 36, 24);
        gl.bindBuffer(gl.ARRAY_BUFFER, b.instBuf);
        gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 4, gl.FLOAT, false, 32, 0);
        gl.vertexAttribDivisor(3, 1);
        gl.enableVertexAttribArray(4); gl.vertexAttribPointer(4, 4, gl.FLOAT, false, 32, 16);
        gl.vertexAttribDivisor(4, 1);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, b.mesh.ibo);
        gl.bindVertexArray(null);
        b.vao = vao;
      }
      if (!b.key.endsWith('Far')) tris += (b.mesh.count / 3) * b.instances;
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    this.stats.instances = total;
    this.stats.foliageTriangles = tris;
  }

  // ------------------------------------------------------------------ disposal

  /**
   * @template T
   * @param {T|null} obj
   * @returns {T}
   */
  _track(obj) {
    if (!obj) throw new Error('WebGL object allocation failed');
    this.liveObjects++;
    return obj;
  }

  /** @param {WebGLBuffer|null} b */
  _delBuffer(b) {
    if (b) { this.gl.deleteBuffer(b); this.liveObjects--; }
  }

  /** @param {WebGLVertexArrayObject|null} v */
  _delVAO(v) {
    if (v) { this.gl.deleteVertexArray(v); this.liveObjects--; }
  }

  /** @param {import('./FoliageScatter.js').FoliageMesh} m @returns {GpuMesh} */
  _uploadMesh(m) {
    const gl = this.gl;
    const vbo = this._track(gl.createBuffer());
    const ibo = this._track(gl.createBuffer());
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, m.vertices, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, m.indices, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, null);
    return { vbo, ibo, count: m.indices.length };
  }

  /** Free terrain, horizon and water buffers (called before every terrain regenerate). */
  _disposeSurfaceGpu() {
    if (this.terrainGpu) {
      this._delVAO(this.terrainGpu.vao);
      this._delBuffer(this.terrainGpu.vbo);
      this._delBuffer(this.terrainGpu.ibo);
      this.terrainGpu = null;
    }
    for (const k of /** @type {const} */ (['horizonGpu', 'waterGpu'])) {
      const g = this[k];
      if (g) { this._delVAO(g.vao); this._delBuffer(g.vbo); this[k] = null; }
    }
  }

  /** Free per-instance buffers and their VAOs (called before every foliage regenerate). */
  _disposeFoliageInstances() {
    for (const b of this.batches) {
      this._delVAO(b.vao);
      this._delBuffer(b.instBuf);
      b.vao = null;
      b.instBuf = null;
      b.instances = 0;
    }
    this.instances = null;
    this.stats.instances = 0;
    this.stats.foliageTriangles = 0;
  }

  /** Release every GPU object this manager owns. */
  dispose() {
    const gl = this.gl;
    this._disposeFoliageInstances();
    this._disposeSurfaceGpu();
    for (const m of Object.values(this.meshes)) { this._delBuffer(m.vbo); this._delBuffer(m.ibo); }
    this._delVAO(this.skyVAO);
    for (const p of [this.progSky, this.progTerrain, this.progWater, this.progFoliage, this.progFoliageShadow]) gl.deleteProgram(p);
    this.uniformCache.clear();
    this.listeners.clear();
  }

  // ------------------------------------------------------------------ rendering

  /**
   * @param {WebGLProgram} p @param {string} name
   */
  _u(p, name) {
    let m = this.uniformCache.get(p);
    if (!m) { m = new Map(); this.uniformCache.set(p, m); }
    if (!m.has(name)) m.set(name, this.gl.getUniformLocation(p, name));
    return /** @type {WebGLUniformLocation|null} */ (m.get(name));
  }

  /**
   * Lighting, fog and sky inputs for this frame. Called by the renderer.
   * @param {{x:number,y:number,z:number}} forward
   * @param {number[]} flatBg  Background colour of the non-physical sky themes.
   * @param {boolean} physicalSky
   * @param {boolean} fogOn
   */
  frameLighting(forward, flatBg, physicalSky, fogOn) {
    const light = computeSunLighting(this.host.sun);
    let fogColor = flatBg;
    if (physicalSky) {
      const fl = Math.hypot(forward.x, forward.y) || 1;
      fogColor = skyColorCPU({ x: forward.x / fl, y: forward.y / fl, z: 0.035 }, light);
    }
    const fogDensity = !fogOn ? 0 : this.state.enabled ? this.state.fogDensity : 0.0085;
    return { light, fogColor, fogDensity };
  }

  /** Reset per-frame counters. */
  beginFrame() {
    this.stats.drawCalls = 0;
  }

  get time() {
    return (performance.now() - this.startTime) / 1000;
  }

  /** @param {WebGLProgram} p @param {FrameContext} c */
  _commonUniforms(p, c) {
    const gl = this.gl;
    const L = c.light;
    gl.uniform3f(this._u(p, 'uTrueSunDir'), L.trueSunDir.x, L.trueSunDir.y, L.trueSunDir.z);
    gl.uniform3fv(this._u(p, 'uSunColor'), L.sunColor);
    gl.uniform3f(this._u(p, 'uSunDir'), L.sunDir.x, L.sunDir.y, L.sunDir.z);
    gl.uniform1f(this._u(p, 'uDay'), L.day);
    gl.uniform1f(this._u(p, 'uTwilight'), L.twilight);
    gl.uniform1f(this._u(p, 'uAmbient'), L.ambient);
    gl.uniform3f(this._u(p, 'uCamPos'), c.eye.x, c.eye.y, c.eye.z);
    gl.uniform3fv(this._u(p, 'uFogColor'), c.fogColor);
    gl.uniform1f(this._u(p, 'uFogDensity'), c.ortho ? 0 : c.fogDensity);
    gl.uniform1i(this._u(p, 'uClay'), c.styleMode === 1 || c.styleMode === 4 ? 1 : 0);
    gl.uniformMatrix4fv(this._u(p, 'uVP'), false, c.vp);
    gl.uniformMatrix4fv(this._u(p, 'uLightVP'), false, c.lightVP);
    gl.uniform1i(this._u(p, 'uShadowsEnabled'), c.shadows ? 1 : 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, c.shadowTex);
    gl.uniform1i(this._u(p, 'uShadowMap'), 1);
  }

  /** @param {number} styleMode */
  visibleIn(styleMode) {
    return this.state.enabled && styleMode !== 2 && styleMode !== 3;
  }

  /**
   * Draw the sky dome. Call right after clearing, before any geometry.
   * @param {FrameContext} c
   */
  renderSky(c) {
    if (!c.physicalSky) return;
    const gl = this.gl;
    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);
    gl.disable(gl.BLEND);
    gl.useProgram(this.progSky);
    const p = this.progSky;
    const L = c.light;
    gl.uniformMatrix4fv(this._u(p, 'uInvVP'), false, c.invVP);
    gl.uniform1i(this._u(p, 'uOrtho'), c.ortho ? 1 : 0);
    gl.uniform3f(this._u(p, 'uTrueSunDir'), L.trueSunDir.x, L.trueSunDir.y, L.trueSunDir.z);
    gl.uniform3fv(this._u(p, 'uSunColor'), L.sunColor);
    gl.uniform1f(this._u(p, 'uDay'), L.day);
    gl.uniform1f(this._u(p, 'uTwilight'), L.twilight);
    gl.bindVertexArray(this.skyVAO);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindVertexArray(null);
    gl.depthMask(true);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    this.stats.drawCalls++;
  }

  /**
   * Shadow-map pass: trees and shrubs cast shadows on the building and the ground.
   * Uses the renderer's shadow FBO, which must already be bound.
   * @param {Float32Array} lightVP
   * @param {{x:number,y:number,z:number}} eye
   */
  renderShadowCasters(lightVP, eye) {
    if (!this.state.enabled) return;
    const gl = this.gl;
    const p = this.progFoliageShadow;
    gl.useProgram(p);
    gl.uniformMatrix4fv(this._u(p, 'uLightVP'), false, lightVP);
    gl.uniform3f(this._u(p, 'uCamPos'), eye.x, eye.y, eye.z);
    gl.uniform1f(this._u(p, 'uTime'), this.time);
    gl.uniform1f(this._u(p, 'uWind'), 1.0);
    gl.uniform1i(this._u(p, 'uFadeOut'), 0);
    gl.uniform2f(this._u(p, 'uLodRange'), 0, 1e9);
    for (const b of this.batches) {
      if (!b.castShadow || !b.vao || b.instances === 0) continue;
      gl.uniform1f(this._u(p, 'uSwayStart'), b.sway);
      gl.bindVertexArray(b.vao);
      gl.drawElementsInstanced(gl.TRIANGLES, b.mesh.count, gl.UNSIGNED_SHORT, 0, b.instances);
      this.stats.drawCalls++;
    }
    gl.bindVertexArray(null);
  }

  /**
   * Terrain, horizon ground and foliage. Call after the model's opaque faces.
   * @param {FrameContext} c
   */
  renderOpaque(c) {
    if (!this.visibleIn(c.styleMode)) return;
    const gl = this.gl;
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.disable(gl.BLEND);

    if (this.terrainGpu || this.horizonGpu) {
      const p = this.progTerrain;
      gl.useProgram(p);
      this._commonUniforms(p, c);
      if (this.terrainGpu) {
        gl.uniform1i(this._u(p, 'uHorizon'), 0);
        gl.bindVertexArray(this.terrainGpu.vao);
        gl.drawElements(gl.TRIANGLES, this.terrainGpu.count, gl.UNSIGNED_INT, 0);
        this.stats.drawCalls++;
      }
      if (this.horizonGpu && this.field) {
        const f = this.field;
        const half = f.size / 2 - 0.05;
        gl.uniform1i(this._u(p, 'uHorizon'), 1);
        gl.uniform4f(this._u(p, 'uSiteRect'), f.cx - half, f.cy - half, f.cx + half, f.cy + half);
        const g = this.preset.palette.grassDry;
        gl.uniform3f(this._u(p, 'uHorizonColor'), g[0] * 0.92, g[1] * 0.92, g[2] * 0.92);
        gl.bindVertexArray(this.horizonGpu.vao);
        gl.drawArrays(gl.TRIANGLES, 0, this.horizonGpu.count);
        this.stats.drawCalls++;
      }
    }

    if (c.styleMode !== 2) {
      const p = this.progFoliage;
      gl.useProgram(p);
      this._commonUniforms(p, c);
      gl.uniform1f(this._u(p, 'uTime'), this.time);
      gl.uniform1f(this._u(p, 'uWind'), 1.0);
      for (const b of this.batches) {
        if (!b.vao || b.instances === 0) continue;
        gl.uniform2f(this._u(p, 'uLodRange'), b.lod[0], b.lod[1]);
        gl.uniform1i(this._u(p, 'uFadeOut'), b.fade ? 1 : 0);
        gl.uniform1f(this._u(p, 'uSwayStart'), b.sway);
        gl.uniform1f(this._u(p, 'uTranslucency'), b.translucency);
        gl.bindVertexArray(b.vao);
        gl.drawElementsInstanced(gl.TRIANGLES, b.mesh.count, gl.UNSIGNED_SHORT, 0, b.instances);
        this.stats.drawCalls++;
      }
    }
    gl.bindVertexArray(null);
    gl.enable(gl.BLEND);
  }

  /**
   * Water plane (alpha blended). Call before the model's transparent faces.
   * @param {FrameContext} c
   */
  renderTransparent(c) {
    if (!this.visibleIn(c.styleMode) || !this.waterGpu) return;
    const gl = this.gl;
    const p = this.progWater;
    gl.useProgram(p);
    this._commonUniforms(p, c);
    gl.uniform1f(this._u(p, 'uTime'), this.time);
    gl.uniform1i(this._u(p, 'uPhysicalSky'), c.physicalSky ? 1 : 0);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    gl.bindVertexArray(this.waterGpu.vao);
    gl.drawArrays(gl.TRIANGLES, 0, this.waterGpu.count);
    gl.bindVertexArray(null);
    gl.depthMask(true);
    this.stats.drawCalls++;
  }

  // ------------------------------------------------------------------ Terrain Edit

  /**
   * Ray test against the terrain. Returns null unless Terrain Edit mode is active, so
   * nothing else in the app can ever hit the ground by accident.
   * @param {{x:number,y:number,z:number}} ro @param {{x:number,y:number,z:number}} rd
   */
  pickTerrain(ro, rd) {
    if (!this.terrainEdit.active || !this.field || !this.state.enabled) return null;
    return raycastHeightField(this.field, ro, rd);
  }

  /** @param {boolean} on */
  setTerrainEdit(on) {
    this.terrainEdit.active = on && this.state.enabled;
    this.terrainEdit.stroking = false;
    this.terrainEdit.hover = null;
    this._emit('terrain-edit');
  }

  /**
   * One brush dab at a terrain point.
   * @param {{x:number,y:number,z:number}} point
   * @param {'raise'|'lower'|'smooth'} mode
   */
  sculptAt(point, mode) {
    const f = this.field;
    if (!f || !this.terrainEdit.active) return false;
    const changed = sculptHeightField(f, point.x, point.y, this.terrainEdit.radius, this.terrainEdit.strength, mode, PAD_MARGIN);
    if (changed) this.terrainMeshDirty = true;
    return changed;
  }

  /** Commit a finished brush stroke: re-seat plants and save the edits. */
  endStroke() {
    const f = this.field;
    this.terrainEdit.stroking = false;
    if (!f) return;
    if (this.instances) {
      reseatInstances(this.instances.broadleaf, f, 0.08);
      reseatInstances(this.instances.conifer, f, 0.08);
      reseatInstances(this.instances.shrub, f, 0.05);
      reseatInstances(this.instances.grass, f, 0.01);
      this._uploadInstances();
    }
    const data = encodeEdits(f.edits);
    this.state.edits = data ? { n: f.n, size: f.size, cx: f.cx, cy: f.cy, data } : null;
    this._emit('edits');
  }

  /**
   * Height of the ground at a point, or null outside the site.
   * @param {number} x @param {number} y
   */
  groundHeight(x, y) {
    return this.field ? sampleHeight(this.field, x, y) : null;
  }

  /**
   * Brush outline on the HUD canvas while Terrain Edit is on.
   * @param {CanvasRenderingContext2D} ctx
   * @param {(p: {x:number,y:number,z:number}) => ({x:number,y:number}|null)} worldToScreen
   */
  drawHUD(ctx, worldToScreen) {
    const h = this.terrainEdit.hover;
    if (!this.terrainEdit.active || !h || !this.field) return;
    const r = this.terrainEdit.radius;
    ctx.save();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = 'rgba(234, 88, 12, 0.95)';
    ctx.beginPath();
    let started = false;
    for (let k = 0; k <= 48; k++) {
      const a = (k / 48) * Math.PI * 2;
      const x = h.x + Math.cos(a) * r;
      const y = h.y + Math.sin(a) * r;
      const z = (sampleHeight(this.field, x, y) ?? h.z) + 0.05;
      const sp = worldToScreen({ x, y, z });
      if (!sp) { started = false; continue; }
      if (!started) { ctx.moveTo(sp.x, sp.y); started = true; } else ctx.lineTo(sp.x, sp.y);
    }
    ctx.stroke();
    const c = worldToScreen(h);
    if (c) {
      ctx.fillStyle = 'rgba(234, 88, 12, 0.95)';
      ctx.beginPath();
      ctx.arc(c.x, c.y, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
}
