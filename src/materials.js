// Architectural PBR Material Registry & 512x512 Procedural Texture Generator

export const DEFAULT_MATERIALS = [
  { id: 'plaster',      name: 'Architectural Plaster', category: 'Walls',     color: '#ece9e2', opacity: 1.0, roughness: 0.82, metallic: 0.0, ior: 1.45, bump: 0.02, emissive: 0.0, texType: 'plaster',   scale: 2.5 },
  { id: 'concrete',     name: 'Board Concrete',        category: 'Structure', color: '#a8aaa6', opacity: 1.0, roughness: 0.86, metallic: 0.0, ior: 1.50, bump: 0.15, emissive: 0.0, texType: 'concrete',  scale: 3.0 },
  { id: 'brick',        name: 'Running Bond Brick',    category: 'Masonry',   color: '#9e5340', opacity: 1.0, roughness: 0.85, metallic: 0.0, ior: 1.50, bump: 0.32, emissive: 0.0, texType: 'brick',     scale: 2.2 },
  { id: 'limestone',    name: 'Honed Limestone',       category: 'Stone',     color: '#d8d0c1', opacity: 1.0, roughness: 0.58, metallic: 0.0, ior: 1.52, bump: 0.08, emissive: 0.0, texType: 'stone',     scale: 2.4 },
  { id: 'oak',          name: 'Warm White Oak',        category: 'Timber',    color: '#b88b5a', opacity: 1.0, roughness: 0.44, metallic: 0.0, ior: 1.48, bump: 0.12, emissive: 0.0, texType: 'wood',      scale: 2.2 },
  { id: 'cedar',        name: 'Cedar Vertical Siding', category: 'Timber',    color: '#8f5e3b', opacity: 1.0, roughness: 0.65, metallic: 0.0, ior: 1.48, bump: 0.18, emissive: 0.0, texType: 'siding',    scale: 1.8 },
  { id: 'glass',        name: 'Architectural Glazing', category: 'Glazing',   color: '#d8eef8', opacity: 0.28,roughness: 0.02, metallic: 0.0, ior: 1.52, bump: 0.0,  emissive: 0.0, texType: 'glass',     scale: 2.0 },
  { id: 'glass_dark',   name: 'Solar Tinted Glass',    category: 'Glazing',   color: '#4f7a91', opacity: 0.48,roughness: 0.03, metallic: 0.0, ior: 1.52, bump: 0.0,  emissive: 0.0, texType: 'glass',     scale: 2.0 },
  { id: 'zinc',         name: 'Standing Seam Zinc',    category: 'Roofing',   color: '#4e555c', opacity: 1.0, roughness: 0.36, metallic: 0.75,ior: 1.80, bump: 0.16, emissive: 0.0, texType: 'seam',      scale: 1.5 },
  { id: 'terracotta',   name: 'Terracotta Roof Tile',  category: 'Roofing',   color: '#b35b3b', opacity: 1.0, roughness: 0.72, metallic: 0.0, ior: 1.50, bump: 0.24, emissive: 0.0, texType: 'tile',      scale: 1.6 },
  { id: 'steel',        name: 'Blackened Steel',       category: 'Metal',     color: '#282c32', opacity: 1.0, roughness: 0.28, metallic: 0.88,ior: 2.20, bump: 0.03, emissive: 0.0, texType: 'metal',     scale: 2.0 },
  { id: 'aluminum',     name: 'Anodized Aluminum',     category: 'Metal',     color: '#cdd2d8', opacity: 1.0, roughness: 0.24, metallic: 0.92,ior: 2.10, bump: 0.02, emissive: 0.0, texType: 'metal',     scale: 2.0 },
  { id: 'slate',        name: 'Dark Basalt Paver',     category: 'Site',      color: '#52565b', opacity: 1.0, roughness: 0.72, metallic: 0.0, ior: 1.52, bump: 0.12, emissive: 0.0, texType: 'stone',     scale: 2.2 },
  { id: 'grass',        name: 'Lawn & Landscape',      category: 'Site',      color: '#638547', opacity: 1.0, roughness: 0.94, metallic: 0.0, ior: 1.38, bump: 0.16, emissive: 0.0, texType: 'grass',     scale: 3.0 },
  { id: 'water',        name: 'Reflecting Pool',       category: 'Site',      color: '#6ab8d4', opacity: 0.65,roughness: 0.02, metallic: 0.0, ior: 1.33, bump: 0.03, emissive: 0.0, texType: 'water',     scale: 3.0 },
  { id: 'asphalt',      name: 'Urban Asphalt',         category: 'Site',      color: '#424448', opacity: 1.0, roughness: 0.90, metallic: 0.0, ior: 1.45, bump: 0.32, emissive: 0.0, texType: 'noise',     scale: 2.5 },
  { id: 'foliage',      name: 'Tree Canopy',           category: 'Entourage', color: '#537b40', opacity: 1.0, roughness: 0.85, metallic: 0.0, ior: 1.40, bump: 0.28, emissive: 0.0, texType: 'grass',     scale: 1.5 },
  { id: 'scale_fig',    name: 'Scale Silhouette',      category: 'Entourage', color: '#374151', opacity: 0.92,roughness: 0.65, metallic: 0.0, ior: 1.45, bump: 0.04, emissive: 0.0, texType: 'solid',     scale: 1.0 },
  { id: 'kitchen_sage', name: 'Sage Kitchen Counter',  category: 'Interior',  color: '#b7d49c', opacity: 1.0, roughness: 0.38, metallic: 0.0, ior: 1.50, bump: 0.04, emissive: 0.0, texType: 'plaster',   scale: 1.5 },
  { id: 'fridge_rose',  name: 'Refrigerator Finish',   category: 'Interior',  color: '#cf8290', opacity: 1.0, roughness: 0.22, metallic: 0.35,ior: 1.60, bump: 0.02, emissive: 0.0, texType: 'metal',     scale: 1.0 },
  { id: 'sofa_taupe',   name: 'Upholstery Taupe',      category: 'Interior',  color: '#9c8f86', opacity: 1.0, roughness: 0.90, metallic: 0.0, ior: 1.42, bump: 0.14, emissive: 0.0, texType: 'fabric',    scale: 1.2 },
  { id: 'walnut',       name: 'Dark Walnut Timber',    category: 'Timber',    color: '#5c3824', opacity: 1.0, roughness: 0.42, metallic: 0.0, ior: 1.48, bump: 0.20, emissive: 0.0, texType: 'wood',      scale: 1.8 },
  { id: 'lamp_warm',    name: 'Warm Architectural LED',category: 'Lighting',  color: '#fff1d6', opacity: 1.0, roughness: 0.20, metallic: 0.0, ior: 1.45, bump: 0.0,  emissive: 5.5, texType: 'solid',     scale: 1.0 },
  { id: 'mirror',       name: 'Silvered Mirror',       category: 'Glazing',   color: '#edf2f5', opacity: 1.0, roughness: 0.015,metallic: 0.98,ior: 1.52, bump: 0.0,  emissive: 0.0, texType: 'solid',     scale: 1.0 },
];

const DEFAULT_MAT_MAP = new Map(DEFAULT_MATERIALS.map((m) => [m.id, m]));

export function enrichMaterialPBR(raw) {
  if (!raw) return null;
  const def = DEFAULT_MAT_MAP.get(raw.id);
  const m = def ? { ...def, ...raw } : { ...raw };
  const key = `${m.id || ''} ${m.name || ''} ${m.category || ''}`;

  // Uploaded real photos for frames -> preserve photoDataUrl & crisp satin photo-print PBR
  if (m.texType === 'photo' || m.photoDataUrl) {
    return {
      ...m,
      color: '#ffffff',
      opacity: 1.0,
      roughness: m.roughness ?? 0.22,
      metallic: 0.0,
      ior: 1.49,
      bump: 0.01,
      emissive: 0.0,
      texType: 'photo',
      scale: 1.0,
    };
  }

  // Silvered mirrors -> true specular metallic reflector (never semi-transparent grey)
  if (m.id === 'mirror' || /\bmirror\b/i.test(key)) {
    return {
      ...m,
      color: def ? def.color : '#edf2f5',
      opacity: 1.0,
      roughness: 0.015,
      metallic: 0.98,
      ior: 1.52,
      bump: 0.0,
      emissive: 0.0,
      texType: 'solid',
    };
  }

  // Emissive light panels / ceiling fixtures
  if (m.id === 'light_panel' || m.id === 'lamp_warm' || /ceiling light|light panel|led_panel|lamp_warm/i.test(key)) {
    return {
      ...m,
      roughness: m.roughness ?? 0.22,
      metallic: 0.0,
      ior: 1.45,
      bump: 0.0,
      emissive: (m.emissive && m.emissive > 0) ? m.emissive : 5.5,
      texType: 'solid',
    };
  }

  // Upholstery, curtains, bedding, cushions -> woven fabric instead of noisy plaster
  if (/fabric|cushion|sofa|curtain|towel|bed_sheet|lace|macrame/i.test(key)) {
    const texType = (!m.texType || m.texType === 'plaster' || m.texType === 'siding') ? 'fabric' : m.texType;
    return {
      ...m,
      texType,
      metallic: m.metallic ?? 0.0,
      roughness: m.roughness ?? 0.90,
      ior: m.ior ?? 1.42,
      bump: m.bump ?? 0.09,
      emissive: m.emissive ?? 0.0,
    };
  }

  // Brushed / anodized metals
  if (m.texType === 'metal' || /\b(metal|gold|chrome|steel|aluminum|aluminium|brass|bronze|silver|copper)\b/i.test(key)) {
    return {
      ...m,
      metallic: m.metallic ?? 0.90,
      roughness: m.roughness ?? 0.26,
      ior: m.ior ?? 2.10,
      bump: m.bump ?? 0.02,
      emissive: m.emissive ?? 0.0,
    };
  }

  // Architectural glass & glazing
  if (m.texType === 'glass' || /\b(glass|glazing)\b/i.test(key)) {
    return {
      ...m,
      metallic: 0.0,
      roughness: m.roughness ?? 0.03,
      ior: m.ior ?? 1.52,
      bump: m.bump ?? 0.0,
      emissive: m.emissive ?? 0.0,
    };
  }

  // Polished stone, marble, granite, floor tiles
  if (m.texType === 'stone' || /\b(marble|granite|tile|stone|limestone|slate|concrete)\b/i.test(key)) {
    const rough = m.roughness ?? 0.45;
    return {
      ...m,
      metallic: 0.0,
      roughness: rough,
      ior: m.ior ?? 1.52,
      bump: m.bump ?? (rough < 0.35 ? 0.015 : 0.08),
      emissive: m.emissive ?? 0.0,
    };
  }

  // Timber & wood veneers
  if (m.texType === 'wood' || m.texType === 'siding' || /\b(wood|timber|oak|walnut|cedar|laminate)\b/i.test(key)) {
    return {
      ...m,
      metallic: 0.0,
      roughness: m.roughness ?? 0.42,
      ior: m.ior ?? 1.48,
      bump: m.bump ?? 0.10,
      emissive: m.emissive ?? 0.0,
    };
  }

  return {
    ...m,
    roughness: m.roughness ?? 0.72,
    metallic: m.metallic ?? 0.0,
    ior: m.ior ?? 1.48,
    bump: m.bump ?? 0.02,
    emissive: m.emissive ?? 0.0,
  };
}

export function hexToRgbNorm(hex) {
  const clean = hex.replace('#', '');
  const n = parseInt(clean.length === 3
    ? clean.split('').map((c) => c + c).join('')
    : clean, 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

function mulberry32(a) {
  return function () {
    let t = (a += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const _procCanvasCache = new Map();

function applyFastGrain(ctx, size, seed, amp, step = 1) {
  const img = ctx.getImageData(0, 0, size, size);
  const d = img.data;
  let s = (seed | 0) || 1337;
  for (let y = 0; y < size; y += step) {
    for (let x = 0; x < size; x += step) {
      s = (Math.imul(s ^ (s >>> 15), 0x85ebca6b) + 0xc2b2ae35) | 0;
      const delta = (((s >>> 16) & 255) / 255 - 0.5) * amp;
      for (let dy = 0; dy < step && y + dy < size; dy++) {
        for (let dx = 0; dx < step && x + dx < size; dx++) {
          const idx = ((y + dy) * size + (x + dx)) * 4;
          d[idx] = Math.max(0, Math.min(255, d[idx] + delta));
          d[idx + 1] = Math.max(0, Math.min(255, d[idx + 1] + delta));
          d[idx + 2] = Math.max(0, Math.min(255, d[idx + 2] + delta));
        }
      }
    }
  }
  ctx.putImageData(img, 0, 0);
}

const _photoImgCache = new Map();
const _photoCallbacks = new Map();

export function isPhotoCached(dataUrl, size = 512) {
  return Boolean(dataUrl && _photoImgCache.has(`${dataUrl}|${size}`));
}

export function cachePhotoDataUrl(dataUrl, size = 512, onReady = null) {
  if (!dataUrl) return null;
  const key = `${dataUrl}|${size}`;
  if (_photoImgCache.has(key)) return _photoImgCache.get(key);
  if (onReady) {
    if (!_photoCallbacks.has(key)) _photoCallbacks.set(key, new Set());
    _photoCallbacks.get(key).add(onReady);
  }
  if (!_photoCallbacks.has(key + ':loading')) {
    _photoCallbacks.set(key + ':loading', true);
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = size;
      c.height = size;
      const g = c.getContext('2d');
      g.imageSmoothingEnabled = true;
      g.imageSmoothingQuality = 'high';
      g.drawImage(img, 0, 0, size, size);
      _photoImgCache.set(key, c);
      _photoCallbacks.delete(key + ':loading');
      const cbs = _photoCallbacks.get(key);
      if (cbs) {
        _photoCallbacks.delete(key);
        for (const fn of cbs) {
          try { fn(); } catch {}
        }
      }
    };
    img.onerror = () => {
      _photoCallbacks.delete(key + ':loading');
    };
    img.src = dataUrl;
  }
  return null;
}

export function resizeImageFileToDataUrl(file, maxDim = 512) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read image file.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Unsupported or corrupt image file.'));
      img.onload = () => {
        const w0 = img.naturalWidth || img.width || maxDim;
        const h0 = img.naturalHeight || img.height || maxDim;
        const scale = Math.min(1, maxDim / Math.max(w0, h0));
        const w = Math.max(64, Math.round(w0 * scale));
        const h = Math.max(64, Math.round(h0 * scale));
        const c = document.createElement('canvas');
        c.width = w;
        c.height = h;
        const g = c.getContext('2d');
        g.imageSmoothingEnabled = true;
        g.imageSmoothingQuality = 'high';
        g.drawImage(img, 0, 0, w, h);
        const dataUrl = c.toDataURL('image/jpeg', 0.90);
        // Pre-populate 512x512 GPU cache synchronously so texture appears immediately
        const sq = document.createElement('canvas');
        sq.width = maxDim;
        sq.height = maxDim;
        const sg = sq.getContext('2d');
        sg.imageSmoothingEnabled = true;
        sg.imageSmoothingQuality = 'high';
        sg.drawImage(c, 0, 0, maxDim, maxDim);
        _photoImgCache.set(`${dataUrl}|${maxDim}`, sq);
        resolve(dataUrl);
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

// Tileable smooth value-noise layer: a coarse random grid drawn 3x3 and upscaled
// with bilinear smoothing, then cropped, so the result wraps seamlessly.
function softNoiseLayer(ctx, size, cells, amp, rng, light = '255,255,255', dark = '0,0,0') {
  const small = document.createElement('canvas');
  small.width = cells * 3; small.height = cells * 3;
  const sc = small.getContext('2d');
  const vals = [];
  for (let i = 0; i < cells * cells; i++) vals.push(rng() * 2 - 1);
  for (let y = 0; y < cells * 3; y++) {
    for (let x = 0; x < cells * 3; x++) {
      const v = vals[(y % cells) * cells + (x % cells)];
      sc.fillStyle = v >= 0 ? `rgba(${light},${(v * amp).toFixed(4)})` : `rgba(${dark},${(-v * amp).toFixed(4)})`;
      sc.fillRect(x, y, 1, 1);
    }
  }
  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(small, -size, -size, size * 3, size * 3);
  ctx.restore();
}

export function generateProceduralTextureCanvas(mat, size = 512, onPhotoReady = null) {
  if ((mat.texType === 'photo' || mat.photoDataUrl) && mat.photoDataUrl) {
    const photoCanvas = cachePhotoDataUrl(mat.photoDataUrl, size, onPhotoReady);
    if (photoCanvas) return photoCanvas;
  }

  const cacheKey = `${mat.id}|${mat.color}|${mat.texType || 'solid'}|${size}`;
  const cached = _procCanvasCache.get(cacheKey);
  if (cached) return cached;

  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const seed = mat.id.split('').reduce((acc, ch) => acc * 31 + ch.charCodeAt(0), 17);
  const rng = mulberry32(seed);

  ctx.fillStyle = mat.color || '#e5e7eb';
  ctx.fillRect(0, 0, size, size);

  const type = mat.texType || 'solid';
  const key = `${mat.id || ''} ${mat.name || ''}`;

  if (type === 'plaster') {
    for (let i = 0; i < 12; i++) {
      const x = rng() * size;
      const y = rng() * size;
      const r = size * (0.10 + rng() * 0.16);
      const grad = ctx.createRadialGradient(x, y, 0, x, y, r);
      const tint = rng() > 0.5 ? '255,255,255' : '40,35,30';
      grad.addColorStop(0, `rgba(${tint},0.020)`);
      grad.addColorStop(1, `rgba(${tint},0)`);
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
    applyFastGrain(ctx, size, seed, 5, 1);
  } else if (type === 'noise') {
    applyFastGrain(ctx, size, seed, 18, 2);
  } else if (type === 'fabric') {
    const step = size >= 512 ? 3 : 2;
    ctx.fillStyle = 'rgba(255,255,255,0.025)';
    for (let y = 0; y < size; y += step * 2) ctx.fillRect(0, y, size, 1.2);
    ctx.fillStyle = 'rgba(0,0,0,0.028)';
    for (let y = step; y < size; y += step * 2) ctx.fillRect(0, y, size, 1.2);
    ctx.fillStyle = 'rgba(255,255,255,0.022)';
    for (let x = 0; x < size; x += step * 2) ctx.fillRect(x, 0, 1.2, size);
    ctx.fillStyle = 'rgba(0,0,0,0.024)';
    for (let x = step; x < size; x += step * 2) ctx.fillRect(x, 0, 1.2, size);
    applyFastGrain(ctx, size, seed + 5, 5, 1);
  } else if (type === 'paint') {
    // Matte emulsion on plastered wall, mapped in world metres (scale = metres
    // per tile): broad, very soft tonal drift; roller orange-peel stipple; faint
    // vertical roller laps; fine pigment grain. Kept low-contrast so walls read
    // as clean paint rather than stained plaster.
    softNoiseLayer(ctx, size, 4, 0.035, rng, '255,252,245', '60,50,40');
    softNoiseLayer(ctx, size, 16, 0.025, rng);
    for (let i = 0; i < 7; i++) {
      const x = rng() * size;
      const w = size * (0.07 + rng() * 0.08);
      const g = ctx.createLinearGradient(x, 0, x + w, 0);
      const a = 0.010 + rng() * 0.012;
      const tint = rng() > 0.5 ? '255,255,255' : '50,45,40';
      g.addColorStop(0, `rgba(${tint},0)`);
      g.addColorStop(0.5, `rgba(${tint},${a})`);
      g.addColorStop(1, `rgba(${tint},0)`);
      ctx.fillStyle = g;
      ctx.fillRect(x, 0, w, size);
      if (x + w > size) ctx.fillRect(x - size, 0, w, size);
    }
    softNoiseLayer(ctx, size, 128, 0.045, rng);
    applyFastGrain(ctx, size, seed + 3, 4, 1);
  } else if (type === 'slub') {
    // Slub-weave upholstery cover: short, uneven horizontal dashes of lighter and
    // darker yarn over the base colour (tileable: dashes wrap across the edge).
    const base = hexToRgbNorm(mat.color || '#b0674a').map((v) => Math.round(v * 255));
    const mix = (c, t, w) => c.map((v, i) => Math.round(v * (1 - w) + t[i] * w));
    const beige = [226, 205, 178];
    const dark = base.map((v) => Math.round(v * 0.62));
    const rowH = Math.max(2, Math.round(size / 150));
    for (let y = 0; y < size; y += rowH) {
      let x = rng() * 20;
      while (x < size + 40) {
        const len = 6 + rng() * 34;
        const r = rng();
        const col = r < 0.42 ? mix(base, beige, 0.45 + rng() * 0.45) : r < 0.72 ? mix(base, dark, 0.35 + rng() * 0.5) : mix(base, beige, rng() * 0.2);
        ctx.fillStyle = `rgba(${col[0]},${col[1]},${col[2]},${0.55 + rng() * 0.4})`;
        const h = rowH * (0.7 + rng() * 0.6);
        const yy = y + (rng() - 0.5) * rowH * 0.5;
        ctx.fillRect(x, yy, len, h);
        if (x + len > size) ctx.fillRect(x - size, yy, len, h);
        x += len + rng() * 8;
      }
    }
    applyFastGrain(ctx, size, seed + 9, 10, 1);
  } else if (type === 'chevron') {
    // Cushion cover: off-white ground, two broad navy chevrons (V) and
    // mustard horizontal bands behind them, with soft fuzzy edges.
    ctx.fillStyle = '#ece9e1';
    ctx.fillRect(0, 0, size, size);
    ctx.fillStyle = '#d6aa2c';
    for (const yb of [0.50, 0.66, 0.84]) ctx.fillRect(0, size * yb, size, size * 0.055);
    ctx.strokeStyle = '#1f2741';
    ctx.lineWidth = size * 0.11;
    ctx.lineJoin = 'miter';
    for (const y0 of [0.08, 0.42]) {
      ctx.beginPath();
      ctx.moveTo(-size * 0.05, size * y0);
      ctx.lineTo(size * 0.5, size * (y0 + 0.30));
      ctx.lineTo(size * 1.05, size * y0);
      ctx.stroke();
    }
    applyFastGrain(ctx, size, seed + 3, 14, 1);
  } else if (type === 'concrete') {
    const rows = 4;
    const rh = size / rows;
    for (let r = 0; r < rows; r++) {
      const shade = (rng() - 0.5) * 14;
      ctx.fillStyle = shade > 0 ? `rgba(255,255,255,${shade / 255})` : `rgba(0,0,0,${-shade / 255})`;
      ctx.fillRect(0, r * rh, size, rh);
      ctx.fillStyle = 'rgba(0,0,0,0.10)';
      ctx.fillRect(0, r * rh, size, 1.5);
      ctx.fillStyle = 'rgba(0,0,0,0.16)';
      ctx.beginPath();
      ctx.arc(size * 0.25, r * rh + rh * 0.5, 3.5, 0, Math.PI * 2);
      ctx.arc(size * 0.75, r * rh + rh * 0.5, 3.5, 0, Math.PI * 2);
      ctx.fill();
    }
    applyFastGrain(ctx, size, seed + 9, 9, 1);
  } else if (type === 'brick') {
    const rows = 10;
    const cols = 5;
    const bh = size / rows;
    const bw = size / cols;
    ctx.fillStyle = '#c5bfb5';
    ctx.fillRect(0, 0, size, size);
    for (let r = 0; r < rows; r++) {
      const offset = (r % 2) * (bw * 0.5);
      for (let c = -1; c <= cols; c++) {
        const x = c * bw + offset;
        const y = r * bh;
        const tint = (rng() - 0.5) * 28;
        ctx.fillStyle = mat.color;
        ctx.fillRect(x + 2, y + 2, bw - 4, bh - 4);
        if (tint !== 0) {
          ctx.fillStyle = tint > 0 ? `rgba(255,220,180,${tint / 255})` : `rgba(20,10,5,${-tint / 255})`;
          ctx.fillRect(x + 2, y + 2, bw - 4, bh - 4);
        }
      }
    }
  } else if (type === 'stone') {
    const isMarble = /marble|granite|tile_white/i.test(key);
    const rows = isMarble ? 2 : 4;
    const colsPerRow = isMarble ? 2 : 3;
    const rh = size / rows;
    for (let r = 0; r < rows; r++) {
      const cols = isMarble ? colsPerRow : (2 + (r % 2));
      const cw = size / cols;
      for (let c = 0; c < cols; c++) {
        const shade = (rng() - 0.5) * (isMarble ? 8 : 16);
        ctx.fillStyle = shade > 0 ? `rgba(255,255,255,${shade / 255})` : `rgba(0,0,0,${-shade / 255})`;
        ctx.fillRect(c * cw + 1, r * rh + 1, cw - 2, rh - 2);
        // Subtle organic marble/stone veins instead of blocky noise
        if (isMarble) {
          ctx.strokeStyle = 'rgba(130,130,128,0.09)';
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          const vx = c * cw + rng() * cw * 0.3;
          const vy = r * rh + rng() * rh;
          ctx.moveTo(vx, vy);
          ctx.bezierCurveTo(vx + cw * 0.3, vy + (rng() - 0.5) * rh * 0.6, vx + cw * 0.7, vy + (rng() - 0.5) * rh * 0.6, vx + cw, vy + (rng() - 0.5) * rh * 0.5);
          ctx.stroke();
        }
        ctx.strokeStyle = isMarble ? 'rgba(0,0,0,0.065)' : 'rgba(0,0,0,0.11)';
        ctx.lineWidth = isMarble ? 1.2 : 1.8;
        ctx.strokeRect(c * cw, r * rh, cw, rh);
      }
    }
    if (!isMarble) {
      applyFastGrain(ctx, size, seed + 13, 8, 2);
    }
  } else if (type === 'wood') {
    const planks = 6;
    const ph = size / planks;
    for (let p = 0; p < planks; p++) {
      const y = p * ph;
      const shade = (rng() - 0.5) * 20;
      ctx.fillStyle = shade > 0 ? `rgba(255,230,190,${shade / 255})` : `rgba(30,15,0,${-shade / 255})`;
      ctx.fillRect(0, y, size, ph);
      for (let g = 0; g < 24; g++) {
        ctx.fillStyle = rng() > 0.35 ? 'rgba(55,25,8,0.055)' : 'rgba(255,230,195,0.035)';
        const gy = y + rng() * ph;
        ctx.beginPath();
        ctx.moveTo(0, gy);
        ctx.bezierCurveTo(size * 0.33, gy + (rng() - 0.5) * 6, size * 0.66, gy + (rng() - 0.5) * 6, size, gy);
        ctx.lineWidth = 0.8 + rng() * 1.4;
        ctx.strokeStyle = ctx.fillStyle;
        ctx.stroke();
      }
      ctx.fillStyle = 'rgba(0,0,0,0.16)';
      ctx.fillRect(0, y, size, 1.5);
      const joint = rng() * size;
      ctx.fillRect(joint, y, 1.5, ph);
    }
  } else if (type === 'siding') {
    const slats = 14;
    const sw = size / slats;
    for (let s = 0; s < slats; s++) {
      const x = s * sw;
      const shade = (rng() - 0.5) * 22;
      ctx.fillStyle = shade > 0 ? `rgba(255,230,200,${shade / 255})` : `rgba(0,0,0,${-shade / 255})`;
      ctx.fillRect(x, 0, sw, size);
      ctx.fillStyle = 'rgba(0,0,0,0.20)';
      ctx.fillRect(x, 0, 2, size);
    }
  } else if (type === 'seam') {
    const seams = 6;
    const sw = size / seams;
    for (let s = 0; s < seams; s++) {
      const x = s * sw;
      const grad = ctx.createLinearGradient(x, 0, x + sw, 0);
      grad.addColorStop(0, 'rgba(0,0,0,0.32)');
      grad.addColorStop(0.08, 'rgba(255,255,255,0.14)');
      grad.addColorStop(0.5, 'rgba(0,0,0,0.0)');
      grad.addColorStop(0.95, 'rgba(0,0,0,0.20)');
      ctx.fillStyle = grad;
      ctx.fillRect(x, 0, sw, size);
    }
  } else if (type === 'tile') {
    const rows = 6;
    const cols = 6;
    const rh = size / rows;
    const cw = size / cols;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const grad = ctx.createLinearGradient(c * cw, 0, (c + 1) * cw, 0);
        grad.addColorStop(0, 'rgba(0,0,0,0.18)');
        grad.addColorStop(0.4, 'rgba(255,255,255,0.10)');
        grad.addColorStop(1, 'rgba(0,0,0,0.20)');
        ctx.fillStyle = grad;
        ctx.fillRect(c * cw, r * rh, cw, rh);
        ctx.fillStyle = 'rgba(0,0,0,0.18)';
        ctx.fillRect(c * cw, (r + 1) * rh - 2, cw, 2);
      }
    }
  } else if (type === 'glass') {
    const grad = ctx.createLinearGradient(0, 0, size, size);
    grad.addColorStop(0, 'rgba(255,255,255,0.08)');
    grad.addColorStop(0.5, 'rgba(255,255,255,0.01)');
    grad.addColorStop(1, 'rgba(180,220,245,0.06)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  } else if (type === 'polished_tile') {
    // Glossy vitrified floor tile: 2 x 2 tiles per texture tile (scale = metres
    // per texture tile). Ivory ground with soft beige cloud veining and thin dark
    // grout; each tile gets a slightly different shade.
    softNoiseLayer(ctx, size, 6, 0.05, rng, '255,250,238', '150,130,100');
    softNoiseLayer(ctx, size, 24, 0.035, rng, '255,252,245', '170,150,120');
    for (let i = 0; i < 60; i++) {
      ctx.strokeStyle = `rgba(185,165,135,${(0.04 + rng() * 0.07).toFixed(3)})`;
      ctx.lineWidth = 0.6 + rng() * 1.8;
      let x = rng() * size, y = rng() * size;
      ctx.beginPath(); ctx.moveTo(x, y);
      for (let k = 0; k < 6; k++) { const nx = x + (rng() - 0.5) * 70, ny = y + (rng() - 0.5) * 70; ctx.quadraticCurveTo(x + (rng() - 0.5) * 40, y + (rng() - 0.5) * 40, nx, ny); x = nx; y = ny; }
      ctx.stroke();
    }
    const half = size / 2;
    for (let ty = 0; ty < 2; ty++) for (let tx = 0; tx < 2; tx++) {
      ctx.fillStyle = rng() > 0.5 ? `rgba(255,255,255,${(rng() * 0.05).toFixed(3)})` : `rgba(120,100,80,${(rng() * 0.04).toFixed(3)})`;
      ctx.fillRect(tx * half, ty * half, half, half);
    }
    applyFastGrain(ctx, size, seed + 11, 3, 1);
    ctx.fillStyle = 'rgba(70,62,55,0.75)';
    ctx.fillRect(0, 0, size, 1.5); ctx.fillRect(0, half - 0.75, size, 1.5);
    ctx.fillRect(0, 0, 1.5, size); ctx.fillRect(half - 0.75, 0, 1.5, size);
  } else if (type === 'turf') {
    // Artificial grass: dense short blades in mixed greens with pale tips.
    const shades = ['30,72,24', '40,88,28', '52,104,34', '24,58,20', '66,120,44', '96,140,70'];
    for (let i = 0; i < size * size / 9; i++) {
      const x = rng() * size, y = rng() * size;
      const len = 3 + rng() * 7, a = -Math.PI / 2 + (rng() - 0.5) * 1.6;
      ctx.strokeStyle = `rgba(${shades[Math.floor(rng() * shades.length)]},${(0.55 + rng() * 0.45).toFixed(2)})`;
      ctx.lineWidth = 0.8 + rng() * 0.8;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len); ctx.stroke();
    }
    softNoiseLayer(ctx, size, 8, 0.08, rng, '200,230,150', '10,40,10');
  } else if (type === 'quilt') {
    // Quilted cover: stitched horizontal bands of zigzags, diamonds, wavy
    // lines and chevrons, lighter thread over the base colour.
    const base = hexToRgbNorm(mat.color || '#dcb6b8').map((v) => Math.round(v * 255));
    const hi = base.map((v) => Math.round(v + (255 - v) * 0.55));
    const lo = base.map((v) => Math.round(v * 0.86));
    const bh = size / 8;
    for (let b = 0; b < 8; b++) {
      const y = b * bh, t = b % 4;
      ctx.strokeStyle = `rgb(${lo.join(',')})`; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(0, y + 1); ctx.lineTo(size, y + 1); ctx.stroke();
      ctx.strokeStyle = `rgb(${hi.join(',')})`; ctx.lineWidth = 2.4; ctx.beginPath();
      if (t === 0) { ctx.moveTo(0, y + bh * 0.75); for (let i = 0; i <= 16; i++) ctx.lineTo(i * size / 16, y + (i % 2 ? bh * 0.25 : bh * 0.75)); }
      else if (t === 1) { for (let i = 0; i < 16; i++) { const xx = i * size / 16, w = size / 16; ctx.moveTo(xx, y + bh / 2); ctx.lineTo(xx + w / 2, y + bh * 0.2); ctx.lineTo(xx + w, y + bh / 2); ctx.lineTo(xx + w / 2, y + bh * 0.8); ctx.closePath(); } }
      else if (t === 2) { for (let q = 0; q < 3; q++) { ctx.moveTo(0, y + bh * (0.25 + q * 0.25)); for (let i = 0; i <= 32; i++) ctx.lineTo(i * size / 32, y + bh * (0.25 + q * 0.25) + (i % 2 ? 3 : -3)); } }
      else { for (let i = 0; i < 16; i++) { const xx = i * size / 16, w = size / 16; ctx.moveTo(xx, y + bh * 0.8); ctx.lineTo(xx + w / 2, y + bh * 0.2); ctx.lineTo(xx + w, y + bh * 0.8); } }
      ctx.stroke();
    }
    applyFastGrain(ctx, size, seed + 21, 5, 1);
  } else if (type === 'grass') {
    applyFastGrain(ctx, size, seed + 17, 18, 2);
  } else if (type === 'water') {
    for (let i = 0; i < 40; i++) {
      ctx.strokeStyle = 'rgba(255,255,255,0.09)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      const y = rng() * size;
      ctx.moveTo(0, y);
      ctx.bezierCurveTo(size * 0.33, y + 7, size * 0.66, y - 7, size, y);
      ctx.stroke();
    }
  } else if (type === 'metal') {
    for (let i = 0; i < 350; i++) {
      ctx.fillStyle = rng() > 0.5 ? 'rgba(255,255,255,0.018)' : 'rgba(0,0,0,0.018)';
      ctx.fillRect(0, rng() * size, size, 1);
    }
  }

  _procCanvasCache.set(cacheKey, canvas);
  return canvas;
}
