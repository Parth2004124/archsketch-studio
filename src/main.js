import * as kernel from './kernel.js';
import * as arch from './arch_tools.js';
import * as math from './math.js';
import { CADRenderer } from './renderer.js';
import { ToolManager } from './tools.js';
import { initStudioUI } from './ui.js';
import { CyclesPathTracer } from './pathtracer.js';
import { computeSunTimes } from './environment/SolarSkySystem.js';

const { CADDocument } = kernel;
const { loadTemplate } = arch;
const { add3, scale3 } = math;


// ---- Large-model autosave (IndexedDB) -------------------------------------
// localStorage tops out around 5 MB, which real home models quickly exceed, so the
// working model is autosaved to IndexedDB instead (hundreds of MB available).
const IDB_NAME = 'archsketch';
const IDB_STORE = 'kv';
function idbOpen() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(IDB_STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function idbGet(key) {
  const db = await idbOpen();
  return new Promise((resolve, reject) => {
    const req = db.transaction(IDB_STORE, 'readonly').objectStore(IDB_STORE).get(key);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function idbPut(key, value) {
  const db = await idbOpen();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readwrite');
    tx.objectStore(IDB_STORE).put(value, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function initLiveAgentBridge(doc, renderer, tools) {
  const pill = document.getElementById('agent-link-pill');
  const pillText = pill?.querySelector('.agent-text');
  const statusHint = document.getElementById('status-hint');

  const setConnected = (connected, label, show = true) => {
    if (!pill) return;
    pill.style.display = show ? 'inline-flex' : 'none';
    pill.classList.toggle('connected', connected);
    if (pillText) pillText.textContent = label;
  };

  const isLocalBridge = location.protocol.startsWith('http') && (location.hostname === 'localhost' || location.hostname === '127.0.0.1');
  if (!isLocalBridge) {
    setConnected(false, 'Browser Only', false);
    return;
  }

  // Probe whether server.mjs bridge is active before opening SSE/POST sync
  let bridgeActive = false;
  try {
    const st = await fetch('/api/status');
    if (st.ok) {
      const info = await st.json();
      bridgeActive = Boolean(info && info.ok);
    }
  } catch {}
  if (!bridgeActive) {
    setConnected(false, 'Browser Only', false);
    return;
  }

  let syncTimer = null;
  const pushState = async () => {
    try {
      await fetch('/api/state', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectName: doc.projectName,
          metrics: doc.computeSceneMetrics(),
          camera: renderer.camera,
          state: doc.serialize(),
        }),
      });
    } catch {}
  };

  doc.onChange(() => {
    try { localStorage.setItem('archsketch_autosave_ts', String(Date.now())); } catch {}
    clearTimeout(syncTimer);
    syncTimer = setTimeout(pushState, 350);
  });

  // Connect SSE Event Stream
  let es = null;
  const connectSSE = () => {
    try {
      es = new EventSource('/api/events');
      es.addEventListener('connected', () => {
        setConnected(true, 'Live Sync');
        pushState();
      });

      es.addEventListener('load_state', (ev) => {
        const data = JSON.parse(ev.data);
        if (data?.state) {
          doc.pushUndo('AI Loaded Project');
          doc.deserialize(data.state, true);
          renderer.zoomExtents();
          try {
            localStorage.setItem('archsketch_autosave_v1', data.state);
            localStorage.setItem('archsketch_autosave_ts', String(Date.now()));
          } catch {}
          if (statusHint) statusHint.textContent = `AI Loaded: ${doc.projectName}`;
        }
      });

      es.addEventListener('exec', async (ev) => {
        const { reqId, code, description } = JSON.parse(ev.data);
        try {
          doc.pushUndo(description || 'AI Build');
          const AsyncFn = Object.getPrototypeOf(async function () {}).constructor;
          const fn = new AsyncFn('doc', 'renderer', 'tools', 'arch', 'math', 'kernel', code);
          const result = await fn(doc, renderer, tools, arch, math, kernel);
          doc.notify('agent-build');
          await pushState();
          if (statusHint) statusHint.textContent = `AI Built: ${description}`;
          await fetch('/api/exec-result', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              reqId,
              ok: true,
              result: result === undefined ? null : result,
              metrics: doc.computeSceneMetrics(),
            }),
          });
        } catch (err) {
          await fetch('/api/exec-result', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              reqId,
              ok: false,
              error: err?.message || String(err),
            }),
          });
        }
      });

      es.onerror = () => {
        setConnected(false, 'Reconnecting…');
      };
    } catch {
      setConnected(false, 'Offline');
    }
  };

  connectSSE();
}

async function boot() {
  const glCanvas = document.getElementById('gl-canvas');
  const hudCanvas = document.getElementById('hud-canvas');

  const doc = new CADDocument();

  // Check server state first if newer than localStorage autosave
  let restored = false;
  let localTs = 0;
  try { localTs = parseInt(localStorage.getItem('archsketch_autosave_ts') || '0', 10) || 0; } catch {}

  const isLocalBridge = location.protocol.startsWith('http') && (location.hostname === 'localhost' || location.hostname === '127.0.0.1');
  if (isLocalBridge) {
    try {
      const resp = await fetch('/api/state');
      if (resp.ok) {
        const data = await resp.json();
        const srvTs = data?.updatedAt ? Date.parse(data.updatedAt) : 0;
        if (data?.state && (srvTs > localTs || !localStorage.getItem('archsketch_autosave_v1'))) {
          doc.deserialize(data.state, false);
          restored = true;
        }
      }
    } catch {}
  }

  if (!restored) {
    try {
      const rec = await idbGet('autosave');
      if (rec && rec.state && (rec.ts || 0) >= localTs) {
        doc.deserialize(rec.state, false);
        restored = true;
      }
    } catch {}
  }

  if (!restored) {
    try {
      const saved = localStorage.getItem('archsketch_autosave_v1');
      if (saved) {
        doc.deserialize(saved, false);
        restored = true;
      }
    } catch {}
  }

  if (!restored) {
    loadTemplate(doc, 'apartment_plan');
  }

  const ptCanvas = document.getElementById('pt-canvas');
  const renderer = new CADRenderer(glCanvas, hudCanvas, doc);
  renderer.environment.bindDocument(doc);
  renderer.zoomExtents();

  const pathTracer = new CyclesPathTracer(ptCanvas, doc, renderer);
  doc.onChange(() => {
    pathTracer.triTex = null;
    pathTracer.reset();
  });

  // Debounced autosave of the full model to IndexedDB, plus an immediate save hook
  // used before raytracing and when the GPU drops the WebGL context.
  let autosaveTimer = null;
  const saveNow = async () => {
    clearTimeout(autosaveTimer);
    try {
      await idbPut('autosave', { ts: Date.now(), state: doc.serialize() });
      try { localStorage.setItem('archsketch_autosave_ts', String(Date.now())); } catch {}
      return true;
    } catch (err) {
      console.warn('Autosave failed', err);
      return false;
    }
  };
  doc.onChange(() => {
    clearTimeout(autosaveTimer);
    autosaveTimer = setTimeout(saveNow, 2500);
  });
  // Site & environment changes are saved too, without rebuilding the model's buffers.
  renderer.environment.onChange((reason) => {
    if (reason === 'load') return;
    clearTimeout(autosaveTimer);
    autosaveTimer = setTimeout(saveNow, 2500);
  });
  window.addEventListener('beforeunload', () => { saveNow(); });
  window.__archsketchSaveNow = saveNow;

  const onContextLost = (e) => {
    e.preventDefault();
    pathTracer.active = false;
    saveNow().then((ok) => {
      const msg = ok
        ? 'The graphics driver reset while rendering. Your model has been saved in this browser - reload the page to continue.'
        : 'The graphics driver reset while rendering. Click Save to download your model before reloading.';
      const hint = document.getElementById('status-hint');
      if (hint) hint.textContent = msg;
      try { window.alert(msg); } catch {}
    });
  };
  glCanvas.addEventListener('webglcontextlost', onContextLost, false);
  ptCanvas.addEventListener('webglcontextlost', onContextLost, false);

  const tools = new ToolManager(doc, renderer);
  initStudioUI(doc, renderer, tools, pathTracer);
  initLiveAgentBridge(doc, renderer, tools);

  let lastPTKey = '';
  const samplesLbl = document.getElementById('pt-samples-lbl');

  let sunTimesKey = '';
  let sunTimes = { sunrise: null, sunset: null };
  let lastTime = performance.now();
  function frame(now) {
    const dt = Math.min(0.05, (now - lastTime) / 1000);
    // Smoothed frame time, shown in the Site & Environment panel
    const rawMs = Math.min(250, now - lastTime);
    renderer.frameMs = renderer.frameMs ? renderer.frameMs * 0.93 + rawMs * 0.07 : rawMs;
    lastTime = now;

    if (renderer.sun.animating) {
      // Loop from just before sunrise to just after sunset for the chosen date and place
      const s = renderer.sun;
      const key = `${s.year}-${s.month}-${s.day}|${s.latitude}|${s.longitude}|${s.utcOffset}`;
      if (key !== sunTimesKey) {
        sunTimesKey = key;
        sunTimes = computeSunTimes(s);
      }
      const start = sunTimes.sunrise !== null ? sunTimes.sunrise - 0.5 : 0;
      const end = sunTimes.sunset !== null ? sunTimes.sunset + 0.5 : 24;
      s.hour += dt * 1.4;
      if (s.hour > end || s.hour < start) s.hour = start;
      if (typeof renderer.sunUiRefresh === 'function') renderer.sunUiRefresh();
    }

    if (renderer.camera.walkMode && tools.walkKeys.size > 0) {
      const keys = tools.walkKeys;
      const turnSpeed = 1.8 * dt; // rad per frame-second
      if (keys.has('arrowleft') || keys.has('q')) renderer.camera.yaw += turnSpeed;
      if (keys.has('arrowright') || keys.has('e')) renderer.camera.yaw -= turnSpeed;
      const speed = 3.2 * dt;
      const fwd = { x: Math.cos(renderer.camera.yaw), y: Math.sin(renderer.camera.yaw), z: 0 };
      const right = { x: Math.sin(renderer.camera.yaw), y: -Math.cos(renderer.camera.yaw), z: 0 };
      if (keys.has('w') || keys.has('arrowup')) renderer.camera.eyePos = add3(renderer.camera.eyePos, scale3(fwd, speed));
      if (keys.has('s') || keys.has('arrowdown')) renderer.camera.eyePos = add3(renderer.camera.eyePos, scale3(fwd, -speed));
      if (keys.has('d')) renderer.camera.eyePos = add3(renderer.camera.eyePos, scale3(right, speed));
      if (keys.has('a')) renderer.camera.eyePos = add3(renderer.camera.eyePos, scale3(right, -speed));
    }

    if (pathTracer.active) {
      const c = renderer.camera;
      const s = renderer.sun;
      const secKey = doc.sectionPlanes.map((sp) => `${sp.active}:${sp.axis}:${sp.offset}:${sp.flipped}`).join('|');
      const ptKey = `${c.target.x.toFixed(3)},${c.target.y.toFixed(3)},${c.target.z.toFixed(3)},${c.azimuth.toFixed(4)},${c.elevation.toFixed(4)},${c.distance.toFixed(3)},${c.ortho},${c.orthoSize.toFixed(2)},${c.walkMode},${c.eyePos.x.toFixed(3)},${c.eyePos.y.toFixed(3)},${c.eyePos.z.toFixed(3)},${c.yaw.toFixed(4)},${c.pitch.toFixed(4)},${s.hour.toFixed(2)},${s.year},${s.month},${s.day},${s.latitude},${s.longitude},${s.utcOffset},${s.northAngle},${secKey}`;
      if (ptKey !== lastPTKey) {
        lastPTKey = ptKey;
        pathTracer.reset();
      }
      pathTracer.renderStep();
      if (samplesLbl) {
        samplesLbl.textContent = `Sample ${pathTracer.frame} / ${pathTracer.maxSamples}`;
      }
    } else {
      renderer.render();
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  window.__ARCHSKETCH__ = { doc, renderer, tools, pathTracer, arch, math, kernel, loadTemplate };
}

window.addEventListener('DOMContentLoaded', boot);
