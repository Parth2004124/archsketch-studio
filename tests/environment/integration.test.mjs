// Headless checks for the environment system: run with `node tests/environment/integration.test.mjs`.
// Uses a recording WebGL stand-in, so it checks logic, isolation and resource disposal,
// not pixels or real GPU timing.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { makeGL, makeCanvas, installDom } from './mockgl.mjs';
installDom();
const repo = fileURLToPath(new URL('../../', import.meta.url));
const root = `${repo}src`;
const { CADDocument } = await import(`${root}/kernel.js`);
const { CADRenderer, PICK_LAYERS } = await import(`${root}/renderer.js`);
const { rectDistance } = await import(`${root}/environment/TerrainGenerator.js`);
const { INSTANCE_STRIDE } = await import(`${root}/environment/FoliageScatter.js`);
const { ENVIRONMENT_PRESETS } = await import(`${root}/environment/presets.js`);

let failures = 0;
const check = (cond, msg) => { console.log(cond ? 'PASS' : 'FAIL', msg); if (!cond) failures++; };

const doc = new CADDocument();
const t0 = performance.now();
doc.deserialize(readFileSync(`${repo}models/my-home.archsketch.json`, 'utf8'), false);
console.log('loaded home model in', Math.round(performance.now() - t0), 'ms');
const log = [];
const gl = makeGL(log);
const canvas = makeCanvas(gl);
const hud = makeCanvas(gl);
const r = new CADRenderer(canvas, hud, doc);
const env = r.environment;
env.bindDocument(doc);
r.zoomExtents();

const metricsBefore = doc.computeSceneMetrics();
log.length = 0;
let t = performance.now();
r.render();
console.log('first frame (incl. scene build + env generation):', Math.round(performance.now() - t), 'ms');
check(!!env.field, 'terrain generated');
check(env.stats.instances > 0, `foliage instances: ${env.stats.instances}`);

// Footprint / pad
const fp = env.field.footprint;
let padOk = true;
const f = env.field;
for (let j = 0; j < f.n; j++) for (let i = 0; i < f.n; i++) {
  const x = f.cx - f.size / 2 + i * f.cell, y = f.cy - f.size / 2 + j * f.cell;
  if (rectDistance(x, y, fp) < 0 && Math.abs(f.heights[j * f.n + i] - (-0.02)) > 1e-6) padOk = false;
}
check(padOk, 'terrain is flat at -0.02 m under the whole building footprint');

// No plant inside the footprint
let inside = 0;
for (const k of ['broadleaf', 'conifer', 'shrub', 'grass']) {
  const a = env.instances[k];
  for (let o = 0; o < a.length; o += INSTANCE_STRIDE) if (rectDistance(a[o], a[o + 1], fp) < 0.3) inside++;
}
check(inside === 0, `no foliage instance on the building footprint (found ${inside})`);

// Isolation from CAD
const metricsAfter = doc.computeSceneMetrics();
check(JSON.stringify(metricsBefore) === JSON.stringify(metricsAfter), 'scene metrics (zoom extents, shadow fit) unchanged by environment');
check(r.pickMeshes.every((m) => m.type === 'face' || m.type === 'group'), `pickMeshes hold only architecture (${r.pickMeshes.length} meshes)`);

// Aim at open ground well outside the building, from the default orbit
r.camera.walkMode = false; r.camera.ortho = false;
r.camera.target = { x: f.cx + 20, y: f.cy + 20, z: 0 };
r.camera.elevation = 0.9; r.camera.distance = 30;
const sx = 640, sy = 400;
const archOnly = r.pickScene(sx, sy);
check(archOnly === null, 'default pick (every CAD tool) ignores terrain under the cursor');
const terrOff = r.pickScene(sx, sy, false, PICK_LAYERS.TERRAIN);
check(terrOff === null, 'terrain pick returns nothing while Terrain Edit is off');
env.setTerrainEdit(true);
const terrOn = r.pickScene(sx, sy, false, PICK_LAYERS.TERRAIN);
check(terrOn && terrOn.type === 'terrain', `terrain pick works in Terrain Edit mode (${terrOn && [terrOn.point.x, terrOn.point.y, terrOn.point.z].map((v) => v.toFixed(2))})`);
const archStill = r.pickScene(sx, sy);
check(archStill === null, 'CAD pick still ignores terrain while Terrain Edit is on');

// Sculpt: raise, verify, pad protected
const before = env.groundHeight(terrOn.point.x, terrOn.point.y);
for (let k = 0; k < 10; k++) env.sculptAt(terrOn.point, 'raise');
r.render();
env.endStroke();
const after = env.groundHeight(terrOn.point.x, terrOn.point.y);
check(after > before + 0.5, `sculpt raised ground ${before.toFixed(2)} -> ${after.toFixed(2)}`);
const centre = { x: (fp.minX + fp.maxX) / 2, y: (fp.minY + fp.maxY) / 2, z: 0 };
const hc = env.groundHeight(centre.x, centre.y);
for (let k = 0; k < 10; k++) env.sculptAt(centre, 'raise');
check(Math.abs(env.groundHeight(centre.x, centre.y) - hc) < 1e-6, 'sculpting cannot touch the building pad');
check(doc.environment && doc.environment.edits && doc.environment.edits.data.length > 100, 'sculpt edits saved into the project');
env.setTerrainEdit(false);

// Save / load round trip keeps edits and sun
r.sun.northAngle = -90; env.notifySunChanged();
const saved = doc.serialize();
const doc2 = new CADDocument();
doc2.deserialize(saved, false);
check(doc2.environment && doc2.environment.sun.northAngle === -90, 'sun orientation saved with the file');
const r2 = new CADRenderer(makeCanvas(makeGL([])), makeCanvas(makeGL([])), doc2);
r2.environment.bindDocument(doc2);
r2.render();
const after2 = r2.environment.groundHeight(terrOn.point.x, terrOn.point.y);
check(Math.abs(after2 - after) < 0.02, `sculpt edits survive save/load (${after.toFixed(3)} vs ${after2.toFixed(3)})`);

// Undo must not revert environment settings
env.applyPreset('forest_clearing');
r.render();
doc.pushUndo('test');
doc.notify('model');
env.update({ foliage: { density: 'high' } });
doc.undo();
check(env.state.preset === 'forest_clearing' && env.state.foliage.density === 'high', 'undo of a model edit keeps environment settings');

// Disposal: cycle presets / seeds many times, GPU object count must stay flat
r.render();
const liveStart = env.liveObjects;
const ids = Object.keys(ENVIRONMENT_PRESETS);
for (let k = 0; k < 40; k++) {
  env.applyPreset(ids[k % ids.length]);
  if (k % 3 === 0) env.reseed();
  if (k % 5 === 0) env.update({ foliage: { density: ['off', 'low', 'medium', 'high'][k % 4] } });
  r.render();
}
env.applyPreset(ids[(40 - 1) % ids.length]);
env.applyPreset('forest_clearing');
r.render();
check(env.liveObjects === liveStart, `no GPU buffer/VAO leak after 40 regenerates (${liveStart} -> ${env.liveObjects})`);

// Draw-call budget per frame
for (const id of ids) {
  env.applyPreset(id);
  env.update({ foliage: { density: 'high' } });
  r.render();
  const calls = log.filter(([p]) => p.startsWith('draw')).length;
  log.length = 0;
  r.render();
  const frameCalls = log.filter(([p]) => p.startsWith('draw')).length;
  const inst = log.filter(([p]) => p === 'drawElementsInstanced').length;
  console.log(`  ${id.padEnd(16)} high density: ${env.stats.instances} plants, env draw calls ${env.stats.drawCalls}, instanced draws ${inst}, whole-frame draws ${frameCalls}`);
  log.length = 0;
}

// Timing of the CPU side of regeneration
env.applyPreset('forest_clearing'); env.update({ foliage: { density: 'high' } });
t = performance.now(); r.render(); console.log('forest/high regenerate + frame:', Math.round(performance.now() - t), 'ms');
t = performance.now(); for (let k = 0; k < 20; k++) r.render(); console.log('steady frame CPU time (mock GL):', ((performance.now() - t) / 20).toFixed(1), 'ms');

env.dispose();
check(env.liveObjects === 0, `dispose() frees everything (${env.liveObjects} left)`);
console.log(failures ? `${failures} FAILED` : 'ALL PASSED');
process.exit(failures ? 1 : 0);
