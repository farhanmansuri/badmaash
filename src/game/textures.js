import * as THREE from 'three';

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

export function createAsphaltTextures() {
  const size = 512;
  const col = makeCanvas(size, size);
  const ctx = col.getContext('2d');
  const rough = makeCanvas(size, size);
  const rctx = rough.getContext('2d');

  // Deep realistic weathered asphalt base
  ctx.fillStyle = '#25282e';
  ctx.fillRect(0, 0, size, size);
  rctx.fillStyle = '#d4d4d4';
  rctx.fillRect(0, 0, size, size);

  // Fine mineral aggregate speckle
  for (let i = 0; i < 24000; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const v = 24 + Math.floor(Math.random() * 38);
    ctx.fillStyle = `rgb(${v},${v + 1},${v + 3})`;
    ctx.fillRect(x, y, Math.random() < 0.25 ? 2 : 1, 1);
  }

  // Soft oil stains & patched tarmac blotches
  for (let p = 0; p < 16; p++) {
    const px = Math.random() * size;
    const py = Math.random() * size;
    const rad = 18 + Math.random() * 44;
    const grad = ctx.createRadialGradient(px, py, 2, px, py, rad);
    grad.addColorStop(0, 'rgba(14,16,20,0.34)');
    grad.addColorStop(1, 'rgba(14,16,20,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(px, py, rad, 0, Math.PI * 2);
    ctx.fill();

    // Slightly glossier roughness in worn oil/tire spots
    const rg = rctx.createRadialGradient(px, py, 2, px, py, rad);
    rg.addColorStop(0, 'rgba(120,120,120,0.55)');
    rg.addColorStop(1, 'rgba(120,120,120,0)');
    rctx.fillStyle = rg;
    rctx.beginPath();
    rctx.arc(px, py, rad, 0, Math.PI * 2);
    rctx.fill();
  }

  // Subtle tire wear bands (darker diffuse + smoother roughness)
  [92, 190, 282, 382].forEach((bx) => {
    ctx.fillStyle = 'rgba(14,16,19,0.26)';
    ctx.fillRect(bx, 0, 44, size);
    rctx.fillStyle = 'rgba(145,145,145,0.45)';
    rctx.fillRect(bx, 0, 44, size);
  });

  // Fine asphalt cracks
  ctx.strokeStyle = 'rgba(10,11,13,0.68)';
  ctx.lineWidth = 1.3;
  for (let c = 0; c < 14; c++) {
    ctx.beginPath();
    let cx = Math.random() * size;
    let cy = Math.random() * size;
    ctx.moveTo(cx, cy);
    for (let s = 0; s < 7; s++) {
      cx += (Math.random() - 0.5) * 32;
      cy += (Math.random() - 0.5) * 32;
      ctx.lineTo(cx, cy);
    }
    ctx.stroke();
  }

  // Bump map
  const bump = makeCanvas(size, size);
  const bctx = bump.getContext('2d');
  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 18000; i++) {
    const g = 88 + Math.floor(Math.random() * 84);
    bctx.fillStyle = `rgb(${g},${g},${g})`;
    bctx.fillRect(Math.random() * size, Math.random() * size, 2, 2);
  }

  const map = new THREE.CanvasTexture(col);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;

  const bumpMap = new THREE.CanvasTexture(bump);
  bumpMap.wrapS = bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.anisotropy = 4;

  const roughnessMap = new THREE.CanvasTexture(rough);
  roughnessMap.wrapS = roughnessMap.wrapT = THREE.RepeatWrapping;

  return { map, bumpMap, roughnessMap };
}

export function createSidewalkTextures() {
  const size = 256;
  const col = makeCanvas(size, size);
  const ctx = col.getContext('2d');
  ctx.fillStyle = '#6c6861';
  ctx.fillRect(0, 0, size, size);

  const tiles = 4;
  const step = size / tiles;
  for (let x = 0; x < tiles; x++) {
    for (let y = 0; y < tiles; y++) {
      const shade = 98 + Math.floor(Math.random() * 18);
      const dust = Math.floor(Math.random() * 8);
      ctx.fillStyle = `rgb(${shade + dust},${shade + 2},${shade - 6})`;
      ctx.fillRect(x * step + 2, y * step + 2, step - 4, step - 4);
    }
  }
  ctx.strokeStyle = '#3f3d38';
  ctx.lineWidth = 3;
  for (let i = 0; i <= tiles; i++) {
    ctx.beginPath();
    ctx.moveTo(i * step, 0);
    ctx.lineTo(i * step, size);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i * step);
    ctx.lineTo(size, i * step);
    ctx.stroke();
  }

  // Dust & urban grime speckle
  for (let i = 0; i < 4200; i++) {
    const g = 75 + Math.floor(Math.random() * 75);
    ctx.fillStyle = `rgba(${g},${g - 3},${g - 7},0.22)`;
    ctx.fillRect(Math.random() * size, Math.random() * size, 2, 2);
  }

  const map = new THREE.CanvasTexture(col);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  return map;
}

export function createGrassTexture() {
  const size = 256;
  const col = makeCanvas(size, size);
  const ctx = col.getContext('2d');
  // Mature muted olive-green park grass (not neon cartoon green)
  ctx.fillStyle = '#3e5434';
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 9000; i++) {
    const r = 46 + Math.floor(Math.random() * 28);
    const g = 68 + Math.floor(Math.random() * 34);
    const b = 36 + Math.floor(Math.random() * 22);
    ctx.fillStyle = `rgb(${r},${g},${b})`;
    ctx.fillRect(Math.random() * size, Math.random() * size, 2, 3);
  }
  const map = new THREE.CanvasTexture(col);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(6, 6);
  map.colorSpace = THREE.SRGBColorSpace;
  return map;
}

export function createFoliageCardTexture() {
  const size = 256;
  const c = makeCanvas(size, size);
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, size, size);

  // Layered organic dark-olive/forest/sage neem-like leaves
  const shades = ['#2d4224', '#39522d', '#445e35', '#4f6b3e', '#26381e'];
  for (let i = 0; i < 110; i++) {
    const angle = Math.random() * Math.PI * 2;
    const dist = Math.random() * 88;
    const lx = size / 2 + Math.cos(angle) * dist;
    const ly = size / 2 + Math.sin(angle) * dist;
    const rx = 12 + Math.random() * 14;
    const ry = 6 + Math.random() * 8;

    ctx.save();
    ctx.translate(lx, ly);
    ctx.rotate(Math.random() * Math.PI * 2);
    ctx.fillStyle = shades[Math.floor(Math.random() * shades.length)];
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createBuildingFacadeTexture({
  baseColor = '#c4b199',
  accentColor = '#7d543a',
  rows = 5,
  cols = 4,
  modern = false,
} = {}) {
  const w = 512;
  const h = 512;
  const col = makeCanvas(w, h);
  const ctx = col.getContext('2d');
  const em = makeCanvas(w, h);
  const ectx = em.getContext('2d');
  const rgh = makeCanvas(w, h);
  const rctx = rgh.getContext('2d');

  ctx.fillStyle = baseColor;
  ctx.fillRect(0, 0, w, h);
  ectx.fillStyle = '#000000';
  ectx.fillRect(0, 0, w, h);
  rctx.fillStyle = modern ? '#b0b0b0' : '#ebebeb'; // matte plaster/stone
  rctx.fillRect(0, 0, w, h);

  // Realistic urban weathering & vertical monsoon dirt streaks
  for (let i = 0; i < 6000; i++) {
    const a = Math.random() * 0.085;
    ctx.fillStyle = Math.random() > 0.5 ? `rgba(255,255,255,${a})` : `rgba(30,24,18,${a})`;
    ctx.fillRect(Math.random() * w, Math.random() * h, 3, 3);
  }
  for (let s = 0; s < 14; s++) {
    const sx = Math.random() * w;
    const sw = 8 + Math.random() * 24;
    const sg = ctx.createLinearGradient(0, 0, 0, h * 0.55);
    sg.addColorStop(0, 'rgba(32,26,20,0.22)');
    sg.addColorStop(1, 'rgba(32,26,20,0)');
    ctx.fillStyle = sg;
    ctx.fillRect(sx, 0, sw, h * 0.55);
  }

  const cw = w / cols;
  const ch = h / rows;

  // Concrete floor cornices with recessed shadow band
  for (let r = 0; r <= rows; r++) {
    ctx.fillStyle = accentColor;
    ctx.fillRect(0, r * ch - 4, w, 8);
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    ctx.fillRect(0, r * ch + 4, w, 7);
  }

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const wx = c * cw + cw * 0.16;
      const wy = r * ch + ch * 0.2;
      const ww = cw * 0.68;
      const wh = ch * 0.56;

      ctx.fillStyle = modern ? '#1d2733' : '#3a3029';
      ctx.fillRect(wx - 4, wy - 4, ww + 8, wh + 8);

      const grad = ctx.createLinearGradient(wx, wy, wx + ww, wy + wh);
      if (modern) {
        grad.addColorStop(0, '#446582');
        grad.addColorStop(0.5, '#22384c');
        grad.addColorStop(1, '#121f2b');
      } else {
        grad.addColorStop(0, '#2c3944');
        grad.addColorStop(0.55, '#19222b');
        grad.addColorStop(1, '#10151b');
      }
      ctx.fillStyle = grad;
      ctx.fillRect(wx, wy, ww, wh);
      // Glossy glass roughness
      rctx.fillStyle = modern ? '#181818' : '#2c2c2c';
      rctx.fillRect(wx, wy, ww, wh);

      // Subtle sky glare streak
      ctx.fillStyle = 'rgba(200,220,240,0.12)';
      ctx.fillRect(wx + 4, wy + 4, ww * 0.28, wh * 0.42);

      // Mullions
      ctx.fillStyle = modern ? '#141c25' : '#2e251f';
      ctx.fillRect(wx + ww * 0.5 - 2, wy, 4, wh);
      ctx.fillRect(wx, wy + wh * 0.5 - 2, ww, 4);

      if (!modern) {
        ctx.fillStyle = accentColor;
        ctx.fillRect(wx - 8, wy - 8, ww + 16, 6);
        ctx.fillStyle = '#2a241f';
        ctx.fillRect(wx - 6, wy + wh + 2, ww + 12, 5);
      }

      const litChance = modern ? 0.52 : 0.38;
      if (Math.random() < litChance) {
        const warm = Math.random() > 0.32 ? '#ffcf86' : '#cbe1fa';
        ectx.fillStyle = warm;
        ectx.fillRect(wx + 3, wy + 3, ww - 6, wh - 6);
      }
    }
  }

  const map = new THREE.CanvasTexture(col);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;

  const emissiveMap = new THREE.CanvasTexture(em);
  emissiveMap.wrapS = emissiveMap.wrapT = THREE.RepeatWrapping;
  emissiveMap.colorSpace = THREE.SRGBColorSpace;

  const roughnessMap = new THREE.CanvasTexture(rgh);
  roughnessMap.wrapS = roughnessMap.wrapT = THREE.RepeatWrapping;

  return { map, emissiveMap, roughnessMap };
}

export function createSignTexture(title, subtitle = '', bg = '#7f1d1d', fg = '#fef3c7') {
  const c = makeCanvas(512, 160);
  const ctx = c.getContext('2d');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 512, 160);
  ctx.strokeStyle = fg;
  ctx.lineWidth = 6;
  ctx.strokeRect(10, 10, 492, 140);
  ctx.fillStyle = fg;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 52px Outfit, sans-serif';
  ctx.fillText(title, 256, subtitle ? 64 : 82);
  if (subtitle) {
    ctx.font = '600 26px Inter, sans-serif';
    ctx.fillStyle = '#f1f5f9';
    ctx.fillText(subtitle, 256, 118);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createContactShadowTexture() {
  const c = makeCanvas(128, 128);
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 8, 64, 64, 60);
  g.addColorStop(0, 'rgba(0,0,0,0.72)');
  g.addColorStop(0.55, 'rgba(0,0,0,0.34)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}
