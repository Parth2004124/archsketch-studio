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
  { id: 'lamp_warm',    name: 'Warm Architectural LED',category: 'Lighting',  color: '#fff1d6', opacity: 1.0, roughness: 0.20, metallic: 0.0, ior: 1.45, bump: 0.0,  emissive: 4.5, texType: 'solid',     scale: 1.0 },
];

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

export function generateProceduralTextureCanvas(mat, size = 512) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const rng = mulberry32(
    mat.id.split('').reduce((acc, ch) => acc * 31 + ch.charCodeAt(0), 17)
  );

  ctx.fillStyle = mat.color;
  ctx.fillRect(0, 0, size, size);

  const type = mat.texType || 'solid';

  if (type === 'plaster' || type === 'noise') {
    for (let i = 0; i < 6500; i++) {
      const x = rng() * size;
      const y = rng() * size;
      const r = 1 + rng() * 3.5;
      ctx.fillStyle = rng() > 0.5 ? 'rgba(255,255,255,0.032)' : 'rgba(0,0,0,0.036)';
      ctx.fillRect(x, y, r, r);
    }
  } else if (type === 'fabric') {
    for (let y = 0; y < size; y += 3) {
      ctx.fillStyle = y % 6 === 0 ? 'rgba(255,255,255,0.045)' : 'rgba(0,0,0,0.045)';
      ctx.fillRect(0, y, size, 1.5);
    }
    for (let x = 0; x < size; x += 3) {
      ctx.fillStyle = x % 6 === 0 ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.04)';
      ctx.fillRect(x, 0, 1.5, size);
    }
  } else if (type === 'concrete') {
    const rows = 4;
    const rh = size / rows;
    for (let r = 0; r < rows; r++) {
      const shade = (rng() - 0.5) * 16;
      ctx.fillStyle = shade > 0 ? `rgba(255,255,255,${shade / 255})` : `rgba(0,0,0,${-shade / 255})`;
      ctx.fillRect(0, r * rh, size, rh);
      ctx.fillStyle = 'rgba(0,0,0,0.14)';
      ctx.fillRect(0, r * rh, size, 2);
      ctx.fillStyle = 'rgba(0,0,0,0.22)';
      ctx.beginPath();
      ctx.arc(size * 0.25, r * rh + rh * 0.5, 4, 0, Math.PI * 2);
      ctx.arc(size * 0.75, r * rh + rh * 0.5, 4, 0, Math.PI * 2);
      ctx.fill();
    }
    for (let i = 0; i < 8000; i++) {
      ctx.fillStyle = rng() > 0.5 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.045)';
      ctx.fillRect(rng() * size, rng() * size, 2, 2);
    }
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
        const tint = (rng() - 0.5) * 32;
        ctx.fillStyle = mat.color;
        ctx.fillRect(x + 2.5, y + 2.5, bw - 5, bh - 5);
        if (tint !== 0) {
          ctx.fillStyle = tint > 0 ? `rgba(255,220,180,${tint / 255})` : `rgba(20,10,5,${-tint / 255})`;
          ctx.fillRect(x + 2.5, y + 2.5, bw - 5, bh - 5);
        }
      }
    }
  } else if (type === 'stone') {
    const rows = 4;
    const rh = size / rows;
    for (let r = 0; r < rows; r++) {
      const cols = 2 + (r % 2);
      const cw = size / cols;
      for (let c = 0; c < cols; c++) {
        const shade = (rng() - 0.5) * 20;
        ctx.fillStyle = shade > 0 ? `rgba(255,255,255,${shade / 255})` : `rgba(0,0,0,${-shade / 255})`;
        ctx.fillRect(c * cw + 1, r * rh + 1, cw - 2, rh - 2);
        ctx.strokeStyle = 'rgba(0,0,0,0.14)';
        ctx.lineWidth = 2;
        ctx.strokeRect(c * cw, r * rh, cw, rh);
      }
    }
    for (let i = 0; i < 4500; i++) {
      ctx.fillStyle = rng() > 0.5 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.035)';
      ctx.fillRect(rng() * size, rng() * size, 2.5, 2.5);
    }
  } else if (type === 'wood') {
    const planks = 6;
    const ph = size / planks;
    for (let p = 0; p < planks; p++) {
      const y = p * ph;
      const shade = (rng() - 0.5) * 24;
      ctx.fillStyle = shade > 0 ? `rgba(255,230,190,${shade / 255})` : `rgba(30,15,0,${-shade / 255})`;
      ctx.fillRect(0, y, size, ph);
      for (let g = 0; g < 26; g++) {
        ctx.fillStyle = 'rgba(60,30,10,0.07)';
        ctx.fillRect(0, y + rng() * ph, size, 1 + rng() * 2);
      }
      ctx.fillStyle = 'rgba(0,0,0,0.20)';
      ctx.fillRect(0, y, size, 2);
      const joint = rng() * size;
      ctx.fillRect(joint, y, 2, ph);
    }
  } else if (type === 'siding') {
    const slats = 14;
    const sw = size / slats;
    for (let s = 0; s < slats; s++) {
      const x = s * sw;
      const shade = (rng() - 0.5) * 26;
      ctx.fillStyle = shade > 0 ? `rgba(255,230,200,${shade / 255})` : `rgba(0,0,0,${-shade / 255})`;
      ctx.fillRect(x, 0, sw, size);
      ctx.fillStyle = 'rgba(0,0,0,0.24)';
      ctx.fillRect(x, 0, 2.5, size);
    }
  } else if (type === 'seam') {
    const seams = 6;
    const sw = size / seams;
    for (let s = 0; s < seams; s++) {
      const x = s * sw;
      const grad = ctx.createLinearGradient(x, 0, x + sw, 0);
      grad.addColorStop(0, 'rgba(0,0,0,0.35)');
      grad.addColorStop(0.08, 'rgba(255,255,255,0.14)');
      grad.addColorStop(0.5, 'rgba(0,0,0,0.0)');
      grad.addColorStop(0.95, 'rgba(0,0,0,0.22)');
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
        grad.addColorStop(0, 'rgba(0,0,0,0.22)');
        grad.addColorStop(0.4, 'rgba(255,255,255,0.12)');
        grad.addColorStop(1, 'rgba(0,0,0,0.25)');
        ctx.fillStyle = grad;
        ctx.fillRect(c * cw, r * rh, cw, rh);
        ctx.fillStyle = 'rgba(0,0,0,0.22)';
        ctx.fillRect(c * cw, (r + 1) * rh - 2.5, cw, 2.5);
      }
    }
  } else if (type === 'glass') {
    const grad = ctx.createLinearGradient(0, 0, size, size);
    grad.addColorStop(0, 'rgba(255,255,255,0.12)');
    grad.addColorStop(0.5, 'rgba(255,255,255,0.02)');
    grad.addColorStop(1, 'rgba(180,220,245,0.08)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  } else if (type === 'grass') {
    for (let i = 0; i < 9000; i++) {
      ctx.fillStyle = rng() > 0.5 ? 'rgba(170,215,90,0.09)' : 'rgba(20,50,15,0.11)';
      ctx.fillRect(rng() * size, rng() * size, 2, 3.5);
    }
  } else if (type === 'water') {
    for (let i = 0; i < 65; i++) {
      ctx.strokeStyle = 'rgba(255,255,255,0.11)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      const y = rng() * size;
      ctx.moveTo(0, y);
      ctx.bezierCurveTo(size * 0.33, y + 8, size * 0.66, y - 8, size, y);
      ctx.stroke();
    }
  } else if (type === 'metal') {
    for (let i = 0; i < 700; i++) {
      ctx.fillStyle = rng() > 0.5 ? 'rgba(255,255,255,0.025)' : 'rgba(0,0,0,0.025)';
      ctx.fillRect(0, rng() * size, size, 1);
    }
  }

  return canvas;
}
