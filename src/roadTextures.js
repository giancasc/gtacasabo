/* ===== src/roadTextures.js — Texturas procedurales HD estilo Montevideo (asfalto, veredas 9 panes, cordón, cebras, alcantarillas y hormigón) ===== */
import { R, markShared } from './graphics.js';

function makeSeededRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function getMaxAniso() {
  try {
    const cap = R && R.capabilities && typeof R.capabilities.getMaxAnisotropy === 'function'
      ? R.capabilities.getMaxAnisotropy()
      : 4;
    return Math.min(8, Math.max(4, cap || 4));
  } catch {
    return 4;
  }
}

function makeCanvasTex(w, h, drawFn, repX = 1, repY = 1, srgb = true) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  drawFn(c.getContext('2d'), w, h);
  const t = markShared(new THREE.CanvasTexture(c));
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repX, repY);
  t.anisotropy = getMaxAniso();
  return t;
}

/* 1. Asfalto montevideano 512×512: árido granítico, huellas de rodadura, cordón/cuneta oscurecida, microgrietas de brea y parches sutiles */
export function makeAsphaltTexture() {
  const rn = makeSeededRng(202611);
  return makeCanvasTex(512, 512, (g, w, h) => {
    g.fillStyle = '#36393f';
    g.fillRect(0, 0, w, h);

    /* Variación orgánica de tono del bitumen (bandas suaves longitudinales) */
    for (let i = 0; i < 65; i++) {
      const x = rn() * w;
      const bw = 18 + rn() * 58;
      const bright = rn() < 0.5;
      g.fillStyle = bright ? 'rgba(255,255,255,0.022)' : 'rgba(0,0,0,0.032)';
      g.fillRect(x - bw * 0.5, 0, bw, h);
    }

    /* Parches sutiles de bacheo asfáltico típicos de Montevideo (muy discretos para que el tiling no delate) */
    for (let i = 0; i < 6; i++) {
      const px = 48 + rn() * (w - 96);
      const py = rn() * h;
      const pw = 36 + rn() * 64;
      const ph = 30 + rn() * 72;
      g.fillStyle = rn() < 0.5 ? 'rgba(22,24,28,0.16)' : 'rgba(68,72,78,0.12)';
      g.fillRect(px, py, pw, ph);
      if (py + ph > h) g.fillRect(px, py - h, pw, ph);
      g.strokeStyle = 'rgba(14,15,18,0.22)';
      g.lineWidth = 2;
      g.strokeRect(px + 1, py + 1, pw - 2, ph - 2);
      if (py + ph > h) g.strokeRect(px + 1, py - h + 1, pw - 2, ph - 2);
    }

    /* Huellas de rodadura (dos carriles centrados en u=0.26 y u=0.74, ligeramente pulidos/oscurecidos) */
    const drawTrack = (cx, halfW, alpha) => {
      const grad = g.createLinearGradient(cx - halfW, 0, cx + halfW, 0);
      grad.addColorStop(0.0, 'rgba(16,18,22,0)');
      grad.addColorStop(0.28, `rgba(16,18,22,${alpha})`);
      grad.addColorStop(0.5, `rgba(14,16,20,${alpha * 0.72})`);
      grad.addColorStop(0.72, `rgba(16,18,22,${alpha})`);
      grad.addColorStop(1.0, 'rgba(16,18,22,0)');
      g.fillStyle = grad;
      g.fillRect(cx - halfW, 0, halfW * 2, h);
    };
    drawTrack(w * 0.26, w * 0.14, 0.16);
    drawTrack(w * 0.74, w * 0.14, 0.16);

    /* Cunetas laterales (junto al cordón en u=0 y u=1): polvo, agua y desgaste */
    const leftGutter = g.createLinearGradient(0, 0, w * 0.10, 0);
    leftGutter.addColorStop(0.0, 'rgba(18,19,21,0.34)');
    leftGutter.addColorStop(0.45, 'rgba(30,31,34,0.14)');
    leftGutter.addColorStop(1.0, 'rgba(30,31,34,0)');
    g.fillStyle = leftGutter;
    g.fillRect(0, 0, w * 0.10, h);

    const rightGutter = g.createLinearGradient(w, 0, w * 0.90, 0);
    rightGutter.addColorStop(0.0, 'rgba(18,19,21,0.34)');
    rightGutter.addColorStop(0.45, 'rgba(30,31,34,0.14)');
    rightGutter.addColorStop(1.0, 'rgba(30,31,34,0)');
    g.fillStyle = rightGutter;
    g.fillRect(w * 0.90, 0, w * 0.10, h);

    /* Grano fino mineral (piedra partida granítica y arena oscura) */
    for (let i = 0; i < 36000; i++) {
      const x = rn() * w;
      const y = rn() * h;
      const r = rn();
      if (r < 0.48) g.fillStyle = 'rgba(0,0,0,0.16)';
      else if (r < 0.88) g.fillStyle = 'rgba(255,255,255,0.085)';
      else g.fillStyle = 'rgba(215,212,202,0.14)';
      const sz = 1 + rn() * 1.4;
      g.fillRect(x, y, sz, sz);
    }

    /* Grietas finas selladas con brea oscura (tileables en Y) */
    g.strokeStyle = 'rgba(12,13,15,0.36)';
    for (let i = 0; i < 9; i++) {
      let cx = 24 + rn() * (w - 48);
      let cy = rn() * h;
      g.lineWidth = 0.8 + rn() * 0.9;
      g.beginPath();
      g.moveTo(cx, cy);
      const segs = 5 + Math.floor(rn() * 7);
      for (let s = 0; s < segs; s++) {
        cx += (rn() - 0.5) * 28;
        cy += (rn() - 0.3) * 26;
        g.lineTo(cx, cy);
      }
      g.stroke();
    }
  }, 1, 1);
}

/* 2. Cordón de hormigón montevideano 512×512 (base neutra clara para permitir tinte amarillo por vertexColors en esquinas) */
export function makeSidewalkCurbTexture() {
  const rn = makeSeededRng(202612);
  return makeCanvasTex(512, 512, (g, w, h) => {
    /* Base hormigón gris-cálido neutro (multiplicado por vertexColors: blanco = hormigón, amarillo = ochava prohibido estacionar) */
    g.fillStyle = '#cfcdc6';
    g.fillRect(0, 0, w, h);

    /* Veladuras minerales de hormigón fratasado */
    for (let i = 0; i < 110; i++) {
      g.fillStyle = rn() < 0.5 ? 'rgba(72,69,62,0.045)' : 'rgba(255,253,246,0.05)';
      g.fillRect(rn() * w, rn() * h, 14 + rn() * 44, 18 + rn() * 68);
    }

    /* Grano fino de cemento y arena */
    for (let i = 0; i < 18000; i++) {
      g.fillStyle = rn() < 0.52 ? 'rgba(0,0,0,0.055)' : 'rgba(255,255,255,0.05)';
      const sz = 1 + rn() * 1.6;
      g.fillRect(rn() * w, rn() * h, sz, sz);
    }

    /* Desgaste horizontal por sección UV:
       u = 0.00..0.32 -> cara vertical contra asfalto (suciedad abajo, arista clara arriba)
       u = 0.32..0.92 -> borde superior plano de cemento liso (0.30 m)
       u = 0.92..1.00 -> junta contra baldosas / falda exterior */
    const edgeGrad = g.createLinearGradient(0, 0, w, 0);
    edgeGrad.addColorStop(0.0, 'rgba(38,36,32,0.34)');
    edgeGrad.addColorStop(0.08, 'rgba(48,46,42,0.16)');
    edgeGrad.addColorStop(0.24, 'rgba(65,63,58,0.04)');
    edgeGrad.addColorStop(0.31, 'rgba(255,254,248,0.22)');
    edgeGrad.addColorStop(0.34, 'rgba(75,72,66,0.08)');
    edgeGrad.addColorStop(0.40, 'rgba(255,255,255,0.0)');
    edgeGrad.addColorStop(0.88, 'rgba(65,62,56,0.05)');
    edgeGrad.addColorStop(0.95, 'rgba(46,44,39,0.22)');
    edgeGrad.addColorStop(1.0, 'rgba(38,36,32,0.28)');
    g.fillStyle = edgeGrad;
    g.fillRect(0, 0, w, h);

    /* Marcas sutiles de rozamiento de neumáticos en la cara vertical del cordón */
    for (let i = 0; i < 14; i++) {
      const y = rn() * h;
      const lh = 16 + rn() * 44;
      g.fillStyle = 'rgba(25,25,28,0.11)';
      g.fillRect(w * 0.04, y, w * (0.14 + rn() * 0.12), lh);
    }

    /* Junta de dilatación transversal cada 1.20 m (en y=0 / y=h) con bisel y desgaste */
    g.fillStyle = 'rgba(58,55,48,0.14)';
    g.fillRect(0, 0, w, 12);
    g.fillRect(0, h - 12, w, 12);
    g.fillStyle = 'rgba(42,40,35,0.68)';
    g.fillRect(0, 0, w, 4);
    g.fillRect(0, h - 3, w, 3);
    g.fillStyle = 'rgba(255,254,248,0.28)';
    g.fillRect(0, 4, w, 3);
  }, 1, 1);
}

/* 3. Baldosas típicas de Montevideo (512×512 = 4×4 baldosas de 0.55 m = 2.20 m × 2.20 m, 3×3 panes por baldosa, con variación natural y desgaste real) */
export function makeSidewalkTileTexture() {
  const rn = makeSeededRng(202613);
  return makeCanvasTex(512, 512, (g, w, h) => {
    const tilesPerSide = 4;
    const tilePx = w / tilesPerSide; /* 128 px por baldosa de 0.55 m */

    /* Paleta sutil de baldosas hidráulicas grises montevideanas (algunas más nuevas, otras más gastadas/cálidas) */
    const baseTones = [
      [197, 195, 189],
      [191, 189, 182],
      [202, 200, 194],
      [186, 184, 177],
      [194, 191, 184],
      [205, 202, 196]
    ];

    for (let ty = 0; ty < tilesPerSide; ty++) {
      for (let tx_ = 0; tx_ < tilesPerSide; tx_++) {
        const ox = tx_ * tilePx;
        const oy = ty * tilePx;
        const tone = baseTones[(tx_ * 5 + ty * 3 + Math.floor(rn() * 3)) % baseTones.length];
        const tileDelta = (rn() - 0.5) * 10;
        const r0 = Math.round(tone[0] + tileDelta);
        const g0 = Math.round(tone[1] + tileDelta);
        const b0 = Math.round(tone[2] + tileDelta);

        g.fillStyle = `rgb(${r0},${g0},${b0})`;
        g.fillRect(ox, oy, tilePx, tilePx);

        /* 3×3 panes (cubitos) por baldosa con biselado y variación leve */
        const pane = tilePx / 3;
        for (let py = 0; py < 3; py++) {
          for (let px = 0; px < 3; px++) {
            const bx = ox + px * pane;
            const by = oy + py * pane;
            const pDelta = ((tx_ * 7 + ty * 11 + px * 5 + py * 13) % 5 - 2) * 2.2 + (rn() - 0.5) * 3;
            const pr = Math.max(150, Math.min(225, Math.round(r0 + pDelta)));
            const pg = Math.max(148, Math.min(223, Math.round(g0 + pDelta)));
            const pb = Math.max(142, Math.min(218, Math.round(b0 + pDelta)));
            g.fillStyle = `rgb(${pr},${pg},${pb})`;
            g.fillRect(bx + 2, by + 2, pane - 4, pane - 4);

            /* Bisel luminoso superior/izq y sombra inferior/der */
            g.fillStyle = 'rgba(255,254,248,0.24)';
            g.fillRect(bx + 2, by + 2, pane - 4, 1.8);
            g.fillRect(bx + 2, by + 2, 1.8, pane - 4);
            g.fillStyle = 'rgba(48,46,40,0.20)';
            g.fillRect(bx + 2, by + pane - 3.8, pane - 4, 1.8);
            g.fillRect(bx + pane - 3.8, by + 2, 1.8, pane - 4);
          }
        }

        /* Suciedad sutil en ranuras internas de los 3×3 panes */
        g.fillStyle = 'rgba(64,61,54,0.14)';
        for (let k = 1; k < 3; k++) {
          const p = k * pane;
          g.fillRect(ox + p - 3, oy, 6, tilePx);
          g.fillRect(ox, oy + p - 3, tilePx, 6);
        }
        g.fillStyle = 'rgba(66,63,56,0.58)';
        for (let k = 1; k < 3; k++) {
          const p = Math.round(k * pane);
          g.fillRect(ox + p - 1, oy, 2.6, tilePx);
          g.fillRect(ox, oy + p - 1, tilePx, 2.6);
        }

        /* Manchas orgánicas de humedad / desgaste urbano en algunas baldosas */
        if (rn() < 0.35) {
          const sx = ox + 18 + rn() * (tilePx - 36);
          const sy = oy + 18 + rn() * (tilePx - 36);
          const sr = 14 + rn() * 28;
          const sg = g.createRadialGradient(sx, sy, 2, sx, sy, sr);
          sg.addColorStop(0, 'rgba(62,58,48,0.11)');
          sg.addColorStop(1, 'rgba(62,58,48,0)');
          g.fillStyle = sg;
          g.fillRect(ox, oy, tilePx, tilePx);
        }

        /* Micro-fisura sutil en 1 o 2 baldosas de las 16 (muy típico de veredas montevideanas) */
        if ((tx_ === 1 && ty === 2) || (tx_ === 3 && ty === 0)) {
          g.strokeStyle = 'rgba(42,40,36,0.42)';
          g.lineWidth = 1.2;
          g.beginPath();
          g.moveTo(ox + 10, oy + tilePx * 0.32);
          g.lineTo(ox + tilePx * 0.45, oy + tilePx * 0.56);
          g.lineTo(ox + tilePx * 0.86, oy + tilePx * 0.72);
          g.stroke();
        }
      }
    }

    /* Juntas perimetrales entre baldosas (gris oscuro + pizca mínima de tierra/musgo urbano) */
    for (let k = 0; k < tilesPerSide; k++) {
      const pos = k * tilePx;
      g.fillStyle = 'rgba(58,56,48,0.18)';
      g.fillRect(pos, 0, 5, h);
      g.fillRect(0, pos, w, 5);
      g.fillRect(pos + tilePx - 5, 0, 5, h);
      g.fillRect(0, pos + tilePx - 5, w, 5);

      g.fillStyle = 'rgba(46,44,38,0.74)';
      g.fillRect(pos, 0, 2, h);
      g.fillRect(0, pos, w, 2);
      g.fillRect(pos + tilePx - 2, 0, 2, h);
      g.fillRect(0, pos + tilePx - 2, w, 2);
    }

    /* Grano fino mineral compartido */
    for (let i = 0; i < 22000; i++) {
      g.fillStyle = rn() < 0.5 ? 'rgba(0,0,0,0.05)' : 'rgba(255,255,255,0.048)';
      const sz = 1 + rn() * 1.5;
      g.fillRect(rn() * w, rn() * h, sz, sz);
    }
  }, 1, 1);
}

/* 4. Línea amarilla vial discontinua con desgaste realista (para avenidas y rutas principales) */
export function makeDashedYellowLineTexture() {
  const rn = makeSeededRng(202614);
  return makeCanvasTex(32, 128, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    /* Trazo amarillo vial (52% pintado, 48% espacio) con leves poros de asfalto */
    g.fillStyle = '#e5bd3c';
    g.fillRect(4, 6, w - 8, 66);
    g.fillStyle = 'rgba(255,244,195,0.22)';
    g.fillRect(7, 8, w - 14, 62);
    /* Desgaste sutil por paso de ruedas */
    for (let i = 0; i < 90; i++) {
      g.clearRect(4 + rn() * (w - 8), 6 + rn() * 66, 1 + rn() * 2.5, 1 + rn() * 2.5);
    }
  }, 1, 1);
}

/* 5. Línea blanca continua de borde de calzada (sutil y gastada) */
export function makeWhiteEdgeLineTexture() {
  const rn = makeSeededRng(202615);
  return makeCanvasTex(16, 128, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    g.fillStyle = 'rgba(232,235,238,0.82)';
    g.fillRect(2, 0, w - 4, h);
    for (let i = 0; i < 70; i++) {
      g.clearRect(2 + rn() * (w - 4), rn() * h, 1 + rn() * 2, 1 + rn() * 3);
    }
  }, 1, 1);
}

/* 6. Pintura blanca desgastada para cebras peatonales estilo Montevideo */
export function makeZebraPaintTexture() {
  const rn = makeSeededRng(202616);
  return makeCanvasTex(128, 128, (g, w, h) => {
    g.fillStyle = '#e4e7ea';
    g.fillRect(0, 0, w, h);
    /* Leves manchas de rodadura y poros del asfalto */
    for (let i = 0; i < 1600; i++) {
      g.fillStyle = rn() < 0.65 ? 'rgba(42,45,50,0.22)' : 'rgba(255,255,255,0.16)';
      g.fillRect(rn() * w, rn() * h, 1 + rn() * 3, 1 + rn() * 3);
    }
    /* Desgaste más marcado en el medio por tránsito */
    const grad = g.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0.0, 'rgba(42,45,50,0.06)');
    grad.addColorStop(0.5, 'rgba(42,45,50,0.18)');
    grad.addColorStop(1.0, 'rgba(42,45,50,0.06)');
    g.fillStyle = grad;
    g.fillRect(0, 0, w, h);
  }, 1, 1);
}

/* 7. Rejilla metálica de boca de tormenta / alcantarilla montevideana */
export function makeStormDrainTexture() {
  const rn = makeSeededRng(202617);
  return makeCanvasTex(128, 64, (g, w, h) => {
    /* Marco de hormigón y hierro fundido */
    g.fillStyle = '#5c5f61';
    g.fillRect(0, 0, w, h);
    g.fillStyle = '#25272b';
    g.fillRect(6, 6, w - 12, h - 12);
    /* Rejas paralelas de fundición */
    g.fillStyle = '#474b50';
    for (let x = 12; x < w - 10; x += 12) {
      g.fillRect(x, 6, 5, h - 12);
    }
    g.fillRect(6, h * 0.45, w - 12, 6);
    /* Sombras internas profundas */
    g.fillStyle = '#101214';
    for (let x = 17; x < w - 12; x += 12) {
      g.fillRect(x, 9, 6, h * 0.45 - 11);
      g.fillRect(x, h * 0.45 + 7, 6, h - (h * 0.45 + 15));
    }
    /* Óxido y polvo leve */
    for (let i = 0; i < 240; i++) {
      g.fillStyle = rn() < 0.4 ? 'rgba(95,62,38,0.18)' : 'rgba(200,198,190,0.10)';
      g.fillRect(rn() * w, rn() * h, 1 + rn() * 2, 1 + rn() * 2);
    }
  }, 1, 1);
}

/* 8. Textura de hormigón centrifugado para columnas de alumbrado público de Montevideo (IM) */
export function makeConcretePoleTexture() {
  const rn = makeSeededRng(202618);
  return makeCanvasTex(128, 256, (g, w, h) => {
    g.fillStyle = '#9b9e99';
    g.fillRect(0, 0, w, h);
    /* Escurrimientos verticales suaves de lluvia y humedad */
    for (let i = 0; i < 40; i++) {
      g.fillStyle = rn() < 0.55 ? 'rgba(55,56,52,0.08)' : 'rgba(245,244,238,0.06)';
      g.fillRect(rn() * w, rn() * h, 2 + rn() * 8, 28 + rn() * 90);
    }
    /* Base más oscura (humedad / salpicadura de calle en la parte baja) */
    const baseGrad = g.createLinearGradient(0, h, 0, h * 0.72);
    baseGrad.addColorStop(0.0, 'rgba(38,40,36,0.34)');
    baseGrad.addColorStop(0.55, 'rgba(48,50,45,0.12)');
    baseGrad.addColorStop(1.0, 'rgba(48,50,45,0)');
    g.fillStyle = baseGrad;
    g.fillRect(0, h * 0.72, w, h * 0.28);
    /* Grano fino de hormigón */
    for (let i = 0; i < 4200; i++) {
      g.fillStyle = rn() < 0.5 ? 'rgba(0,0,0,0.07)' : 'rgba(255,255,255,0.06)';
      g.fillRect(rn() * w, rn() * h, 1 + rn() * 1.4, 1 + rn() * 1.4);
    }
  }, 1, 1);
}

/* 9. Textura procedural HD de pedregullo (grava granítica gris-ocre uruguaya, 512×512 tileable) */
export function makeGravelTexture() {
  const rn = makeSeededRng(202629);
  return makeCanvasTex(512, 512, (g, w, h) => {
    /* Lecho base de polvo y arena compactada gris-beige */
    g.fillStyle = '#8b877d';
    g.fillRect(0, 0, w, h);

    /* Variaciones orgánicas suaves de compactación y humedad (tileables) */
    for (let i = 0; i < 70; i++) {
      const cx = rn() * w;
      const cy = rn() * h;
      const r = 22 + rn() * 52;
      const light = rn() < 0.5;
      const col = light ? 'rgba(210,204,188,0.09)' : 'rgba(62,58,52,0.10)';
      for (const ox of [-w, 0, w]) {
        for (const oy of [-h, 0, h]) {
          if (cx + ox + r < 0 || cx + ox - r > w || cy + oy + r < 0 || cy + oy - r > h) continue;
          g.fillStyle = col;
          g.beginPath();
          g.arc(cx + ox, cy + oy, r, 0, Math.PI * 2);
          g.fill();
        }
      }
    }

    /* Grano fino de piedrilla y polvo */
    for (let i = 0; i < 20000; i++) {
      const x = rn() * w;
      const y = rn() * h;
      const r = rn();
      if (r < 0.42) g.fillStyle = 'rgba(42,39,35,0.22)';
      else if (r < 0.78) g.fillStyle = 'rgba(222,216,202,0.20)';
      else g.fillStyle = 'rgba(138,128,110,0.20)';
      const sz = 1 + rn() * 2.0;
      g.fillRect(x, y, sz, sz);
    }

    /* Paleta realista de pedregullo partido (basalto oscuro, granito gris, cuarzo claro, ocre suave) */
    const palette = [
      '#5d5b56', '#6c6962', '#7d7971', '#908b81',
      '#a49f94', '#b8b2a6', '#9b9180', '#706a5f',
      '#4f4d49', '#c4beb2'
    ];

    const drawPebble = (cx, cy, rx, ry, ang, col) => {
      for (const ox of [-w, 0, w]) {
        for (const oy of [-h, 0, h]) {
          const px = cx + ox;
          const py = cy + oy;
          if (px + rx + 4 < 0 || px - rx - 4 > w || py + ry + 4 < 0 || py - ry - 4 > h) continue;
          g.save();
          g.translate(px, py);
          g.rotate(ang);
          /* Sombra sutil abajo-derecha */
          g.fillStyle = 'rgba(24,22,19,0.28)';
          g.beginPath();
          g.ellipse(0.9, 1.1, rx, ry, 0, 0, Math.PI * 2);
          g.fill();
          /* Cuerpo de la piedrita */
          g.fillStyle = col;
          g.beginPath();
          g.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
          g.fill();
          /* Brillo facetado suave arriba-izquierda */
          g.fillStyle = 'rgba(255,252,244,0.16)';
          g.beginPath();
          g.ellipse(-rx * 0.24, -ry * 0.24, rx * 0.52, ry * 0.44, 0, 0, Math.PI * 2);
          g.fill();
          g.restore();
        }
      }
    };

    /* Capa media de grava */
    for (let i = 0; i < 4200; i++) {
      const rx = 2.0 + rn() * 3.0;
      const ry = rx * (0.55 + rn() * 0.40);
      drawPebble(rn() * w, rn() * h, rx, ry, rn() * Math.PI, palette[(rn() * palette.length) | 0]);
    }
    /* Piedras sueltas más grandes (pedregullo grueso típico de acceso vehicular) */
    for (let i = 0; i < 650; i++) {
      const rx = 4.2 + rn() * 3.8;
      const ry = rx * (0.58 + rn() * 0.36);
      drawPebble(rn() * w, rn() * h, rx, ry, rn() * Math.PI, palette[(rn() * palette.length) | 0]);
    }
  }, 1, 1);
}
