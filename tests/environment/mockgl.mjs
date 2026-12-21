// Minimal WebGL2 / Canvas2D / DOM stand-ins so the renderer can run headless in Node.
export function makeGL(log) {
  let n = 0;
  const live = new Set();
  const target = {};
  return new Proxy(target, {
    get(t, prop) {
      if (prop in t) return t[prop];
      if (typeof prop === 'string' && /^[A-Z_0-9]+$/.test(prop)) return 0x1000 + prop.length;
      return (...args) => {
        log.push([prop, args]);
        if (prop.startsWith('create')) { const o = { id: ++n, kind: prop }; live.add(o); return o; }
        if (prop.startsWith('delete')) { if (args[0]) live.delete(args[0]); return undefined; }
        if (prop === 'getShaderParameter' || prop === 'getProgramParameter') return true;
        if (prop === 'getUniformLocation') return { name: args[1] };
        if (prop === 'getParameter') return 4;
        if (prop === 'getExtension') return null;
        return undefined;
      };
    },
  });
}
export function make2D() {
  const ctx = new Proxy({}, {
    get(t, prop) {
      if (prop in t) return t[prop];
      if (prop === 'measureText') return () => ({ width: 10 });
      if (prop === 'getImageData' || prop === 'createImageData') return (x, y, w = 1, h = 1) => ({ data: new Uint8ClampedArray(Math.max(1, (w | 0) * (h | 0)) * 4), width: w, height: h });
      if (prop === 'createLinearGradient' || prop === 'createRadialGradient' || prop === 'createPattern') return () => ({ addColorStop() {} });
      if (prop === 'canvas') return { width: 512, height: 512 };
      return () => {};
    },
    set(t, prop, v) { t[prop] = v; return true; },
  });
  return ctx;
}
export function makeCanvas(gl, w = 1280, h = 800) {
  return {
    width: w, height: h,
    getContext: (kind) => (kind === 'webgl2' ? gl : make2D()),
    getBoundingClientRect: () => ({ left: 0, top: 0, width: w, height: h }),
    addEventListener() {}, focus() {}, setPointerCapture() {}, releasePointerCapture() {},
  };
}
export function installDom() {
  globalThis.window = { devicePixelRatio: 1, addEventListener() {} };
  globalThis.document = {
    createElement: () => ({ width: 1, height: 1, getContext: () => make2D() }),
    getElementById: () => null,
  };
  globalThis.Image = class { set src(v) {} };
  if (!globalThis.btoa) globalThis.btoa = (s) => Buffer.from(s, 'binary').toString('base64');
  if (!globalThis.atob) globalThis.atob = (s) => Buffer.from(s, 'base64').toString('binary');
}
