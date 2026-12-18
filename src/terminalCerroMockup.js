/* ===== src/terminalCerroMockup.js — Maqueta 2D arquitectónica en el piso para Terminal del Cerro =====
 * Dibuja 4 sectores de alta resolución directamente sobre el terreno y sobre base_1 ("Peatonal terminal"),
 * recortados con precisión al campo de distancia real queryRoad() para no pisar asfalto ni veredas.
 * No modifica map_overrides.json.
 */
import { disposeObj } from './graphics.js';

const MOCKUP_GROUP_NAME = 'terminalCerroMockup2D';

/* Paleta híbrida: planta colorida por función + lenguaje de plano técnico */
const PAL = {
  grassBg: '#3c6e3b',
  grassLight: '#497f44',
  grassDark: '#2e572e',
  concrete: '#c6cbd1',
  concreteLight: '#d8dce0',
  concreteDark: '#9ea6b0',
  paverWarm: '#d5cbb9',
  paverAlt: '#c6bba7',
  paverEdge: '#8d8373',
  asphalt: '#343a42',
  asphaltLine: '#e8eef5',
  stmBlue: '#0b66c3',
  stmBlueDark: '#074587',
  stmBlueLight: '#288ae8',
  stmSky: '#7ab8f0',
  serviceBg: '#d9e3ee',
  serviceWall: '#1b3859',
  cafeBg: '#e8d9be',
  ticketBg: '#c9e0f5',
  ctrlBg: '#f2e4bd',
  wcBg: '#c5e6e0',
  yellow: '#f2c037',
  yellowDark: '#b88b12',
  cyanCota: '#0a4f8a',
  inkDark: '#12202e',
  inkLight: '#f4f8fc',
  water: '#3ea0d6',
  waterDeep: '#2272a6',
  wood: '#8f603a',
  woodDark: '#59391f',
  treeA: '#2d6e35',
  treeB: '#3f8a42',
  treeC: '#529b4a',
  treeTrunk: '#5b3f28',
  palm: '#489941'
};

/* Utilidades de dibujo 2D en coordenadas del mundo (wx, wz) */
function makeMapper(minX, maxX, minZ, maxZ, width, height) {
  const sx = width / (maxX - minX);
  const sz = height / (maxZ - minZ);
  return {
    sx, sz, s: (sx + sz) * 0.5,
    x: wx => (wx - minX) * sx,
    z: wz => (wz - minZ) * sz,
    w: wm => wm * sx,
    h: zm => zm * sz,
    minX, maxX, minZ, maxZ, width, height
  };
}

function drawRoundedRect(g, x, y, w, h, r) {
  const rr = Math.max(0, Math.min(r, w * 0.5, h * 0.5));
  g.beginPath();
  g.moveTo(x + rr, y);
  g.lineTo(x + w - rr, y);
  g.quadraticCurveTo(x + w, y, x + w, y + rr);
  g.lineTo(x + w, y + h - rr);
  g.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
  g.lineTo(x + rr, y + h);
  g.quadraticCurveTo(x, y + h, x, y + h - rr);
  g.lineTo(x, y + rr);
  g.quadraticCurveTo(x, y, x + rr, y);
  g.closePath();
}

function drawGridOverlay(g, m, stepM = 5, alpha = 0.08) {
  g.save();
  g.strokeStyle = `rgba(255,255,255,${alpha})`;
  g.lineWidth = 1;
  const x0 = Math.ceil(m.minX / stepM) * stepM;
  const z0 = Math.ceil(m.minZ / stepM) * stepM;
  g.beginPath();
  for (let wx = x0; wx <= m.maxX; wx += stepM) {
    const px = m.x(wx);
    g.moveTo(px, 0);
    g.lineTo(px, m.height);
  }
  for (let wz = z0; wz <= m.maxZ; wz += stepM) {
    const pz = m.z(wz);
    g.moveTo(0, pz);
    g.lineTo(m.width, pz);
  }
  g.stroke();
  g.restore();
}

function drawPaverPattern(g, m, wx0, wz0, wx1, wz1, tileM = 2.0, colA = PAL.concreteLight, colB = PAL.concrete) {
  g.save();
  const x0 = m.x(wx0), z0 = m.z(wz0), pw = m.w(wx1 - wx0), ph = m.h(wz1 - wz0);
  g.fillStyle = colA;
  g.fillRect(x0, z0, pw, ph);
  g.strokeStyle = colB;
  g.lineWidth = Math.max(0.8, 0.06 * m.s);
  g.beginPath();
  for (let wx = wx0; wx <= wx1 + 0.001; wx += tileM) {
    g.moveTo(m.x(wx), z0);
    g.lineTo(m.x(wx), z0 + ph);
  }
  for (let wz = wz0; wz <= wz1 + 0.001; wz += tileM) {
    g.moveTo(x0, m.z(wz));
    g.lineTo(x0 + pw, m.z(wz));
  }
  g.stroke();
  g.restore();
}

function drawTreePlan(g, m, wx, wz, radiusM, kind = 'broad') {
  const cx = m.x(wx), cz = m.z(wz), r = radiusM * m.s;
  g.save();
  /* Sombra proyectada sutil SE */
  g.fillStyle = 'rgba(12, 24, 14, 0.28)';
  g.beginPath();
  g.arc(cx + r * 0.22, cz + r * 0.24, r * 0.96, 0, Math.PI * 2);
  g.fill();

  if (kind === 'palm') {
    const fronds = 7;
    g.strokeStyle = '#1f4f22';
    g.lineWidth = Math.max(1.2, r * 0.14);
    for (let i = 0; i < fronds; i++) {
      const a = (i / fronds) * Math.PI * 2 + 0.35;
      g.fillStyle = i % 2 === 0 ? PAL.palm : '#3a8436';
      g.beginPath();
      g.moveTo(cx, cz);
      g.quadraticCurveTo(
        cx + Math.cos(a - 0.28) * r * 0.65, cz + Math.sin(a - 0.28) * r * 0.65,
        cx + Math.cos(a) * r, cz + Math.sin(a) * r
      );
      g.quadraticCurveTo(
        cx + Math.cos(a + 0.28) * r * 0.65, cz + Math.sin(a + 0.28) * r * 0.65,
        cx, cz
      );
      g.fill();
    }
    g.fillStyle = PAL.treeTrunk;
    g.beginPath();
    g.arc(cx, cz, Math.max(2, r * 0.18), 0, Math.PI * 2);
    g.fill();
  } else {
    /* Copa orgánica lobulada en planta arquitectónica */
    g.fillStyle = kind === 'jacaranda' ? '#5f5ea3' : (kind === 'light' ? PAL.treeC : PAL.treeA);
    g.strokeStyle = kind === 'jacaranda' ? '#393870' : '#1b4a20';
    g.lineWidth = Math.max(1.0, 0.11 * m.s);
    g.beginPath();
    const lobes = 9;
    for (let i = 0; i <= lobes * 2; i++) {
      const a = (i / (lobes * 2)) * Math.PI * 2;
      const rr = r * (i % 2 === 0 ? 1.0 : 0.84);
      const px = cx + Math.cos(a) * rr;
      const py = cz + Math.sin(a) * rr;
      if (i === 0) g.moveTo(px, py); else g.lineTo(px, py);
    }
    g.closePath();
    g.fill();
    g.stroke();

    /* Resalte solar NO */
    g.fillStyle = kind === 'jacaranda' ? 'rgba(165, 160, 232, 0.55)' : 'rgba(130, 205, 108, 0.42)';
    g.beginPath();
    g.arc(cx - r * 0.22, cz - r * 0.22, r * 0.5, 0, Math.PI * 2);
    g.fill();

    /* Tronco central */
    g.fillStyle = PAL.treeTrunk;
    g.beginPath();
    g.arc(cx, cz, Math.max(1.6, r * 0.14), 0, Math.PI * 2);
    g.fill();
  }
  g.restore();
}

function drawBenchPlan(g, m, wx, wz, lenM, widM, rotRad = 0) {
  g.save();
  g.translate(m.x(wx), m.z(wz));
  g.rotate(rotRad);
  const bw = lenM * m.s, bh = widM * m.s;
  g.fillStyle = 'rgba(0,0,0,0.22)';
  g.fillRect(-bw * 0.5 + 1.5, -bh * 0.5 + 1.5, bw, bh);
  g.fillStyle = PAL.wood;
  g.strokeStyle = PAL.woodDark;
  g.lineWidth = Math.max(1, 0.08 * m.s);
  g.fillRect(-bw * 0.5, -bh * 0.5, bw, bh);
  g.strokeRect(-bw * 0.5, -bh * 0.5, bw, bh);
  g.beginPath();
  g.moveTo(-bw * 0.5, -bh * 0.15); g.lineTo(bw * 0.5, -bh * 0.15);
  g.moveTo(-bw * 0.5, bh * 0.15); g.lineTo(bw * 0.5, bh * 0.15);
  g.stroke();
  g.restore();
}

function drawLampPlan(g, m, wx, wz) {
  const cx = m.x(wx), cz = m.z(wz), r = Math.max(3.2, 0.42 * m.s);
  g.save();
  g.fillStyle = 'rgba(255, 224, 110, 0.28)';
  g.beginPath();
  g.arc(cx, cz, r * 2.1, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#fff0a6';
  g.strokeStyle = '#33414f';
  g.lineWidth = Math.max(1.2, 0.12 * m.s);
  g.beginPath();
  g.arc(cx, cz, r, 0, Math.PI * 2);
  g.fill();
  g.stroke();
  g.restore();
}

function drawBusSilhouette(g, m, wx, wz, rotRad, label = '', scheme = 'cutcsa') {
  /* Ómnibus Cutcsa 561 real en el juego: ~10.2 m largo × 2.55 m ancho. Local +X = frente */
  const lenM = 10.0, widM = 2.55;
  const L = lenM * m.s, W = widM * m.s;
  g.save();
  g.translate(m.x(wx), m.z(wz));
  g.rotate(rotRad);
  g.fillStyle = 'rgba(0,0,0,0.32)';
  drawRoundedRect(g, -L * 0.5 + 2.5, -W * 0.5 + 2.5, L, W, W * 0.16);
  g.fill();

  /* Carrocería */
  g.fillStyle = scheme === 'coetc' ? '#e85b3a' : '#f2f5f7';
  g.strokeStyle = '#1d2733';
  g.lineWidth = Math.max(1.2, 0.12 * m.s);
  drawRoundedRect(g, -L * 0.5, -W * 0.5, L, W, W * 0.16);
  g.fill();
  g.stroke();

  /* Franja lateral verde Cutcsa / azul */
  g.fillStyle = scheme === 'coetc' ? '#c23a1d' : '#1b7f48';
  g.fillRect(-L * 0.44, -W * 0.5 + 1.2, L * 0.88, W * 0.18);
  g.fillRect(-L * 0.44, W * 0.32 - 1.2, L * 0.88, W * 0.18);

  /* Parabrisas delantero (+X) y luneta (-X) */
  g.fillStyle = '#20384e';
  g.fillRect(L * 0.39, -W * 0.4, L * 0.08, W * 0.8);
  g.fillRect(-L * 0.47, -W * 0.36, L * 0.05, W * 0.72);

  /* Unidades de A/C y escotillas de techo */
  g.fillStyle = '#d3dbe3';
  g.strokeStyle = '#738291';
  g.lineWidth = 1;
  g.fillRect(-L * 0.18, -W * 0.24, L * 0.26, W * 0.48);
  g.strokeRect(-L * 0.18, -W * 0.24, L * 0.26, W * 0.48);
  g.fillRect(L * 0.16, -W * 0.2, L * 0.12, W * 0.4);
  g.strokeRect(L * 0.16, -W * 0.2, L * 0.12, W * 0.4);

  /* Faros delanteros */
  g.fillStyle = '#fff3b0';
  g.fillRect(L * 0.47, -W * 0.38, L * 0.03, W * 0.18);
  g.fillRect(L * 0.47, W * 0.2, L * 0.03, W * 0.18);

  if (label) {
    g.fillStyle = '#0e2438';
    g.font = `900 ${Math.max(10, Math.round(0.95 * m.s))}px "Segoe UI", sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(label, -L * 0.05, 0);
  }
  g.restore();
}

function drawCarSilhouette(g, m, wx, wz, rotRad, bodyCol = '#d9483b', isTaxi = false) {
  const L = 4.35 * m.s, W = 1.85 * m.s;
  g.save();
  g.translate(m.x(wx), m.z(wz));
  g.rotate(rotRad);
  g.fillStyle = 'rgba(0,0,0,0.3)';
  drawRoundedRect(g, -L * 0.5 + 1.8, -W * 0.5 + 1.8, L, W, W * 0.24);
  g.fill();

  g.fillStyle = isTaxi ? '#f2c037' : bodyCol;
  g.strokeStyle = '#182028';
  g.lineWidth = Math.max(1.0, 0.09 * m.s);
  drawRoundedRect(g, -L * 0.5, -W * 0.5, L, W, W * 0.24);
  g.fill();
  g.stroke();

  if (isTaxi) {
    /* Capó/baúl negros o franja típica de taxi montevideano */
    g.fillStyle = '#1d2228';
    g.fillRect(-L * 0.5, -W * 0.42, L * 0.2, W * 0.84);
    g.fillRect(L * 0.3, -W * 0.42, L * 0.2, W * 0.84);
  }

  /* Parabrisas + techo */
  g.fillStyle = '#203242';
  g.fillRect(-L * 0.26, -W * 0.36, L * 0.56, W * 0.72);
  g.fillStyle = isTaxi ? '#f8f9fa' : bodyCol;
  g.globalAlpha = 0.88;
  g.fillRect(-L * 0.16, -W * 0.3, L * 0.32, W * 0.6);
  g.globalAlpha = 1;

  if (isTaxi) {
    g.fillStyle = '#ffffff';
    g.strokeStyle = '#111';
    g.lineWidth = 0.8;
    g.fillRect(-L * 0.04, -W * 0.18, L * 0.08, W * 0.36);
    g.strokeRect(-L * 0.04, -W * 0.18, L * 0.08, W * 0.36);
  }
  g.restore();
}

function drawFlowArrow(g, m, wx0, wz0, wx1, wz1, color = PAL.yellow, widthM = 0.45, headM = 1.4) {
  const x0 = m.x(wx0), y0 = m.z(wz0), x1 = m.x(wx1), y1 = m.z(wz1);
  const dx = x1 - x0, dy = y1 - y0;
  const len = Math.hypot(dx, dy);
  if (len < 4) return;
  const ux = dx / len, uy = dy / len;
  const hl = Math.min(headM * m.s, len * 0.45);
  const hw = hl * 0.68;
  g.save();
  g.strokeStyle = 'rgba(0,0,0,0.45)';
  g.lineWidth = Math.max(3, widthM * m.s + 2.5);
  g.lineCap = 'round';
  g.beginPath();
  g.moveTo(x0, y0);
  g.lineTo(x1 - ux * hl * 0.7, y1 - uy * hl * 0.7);
  g.stroke();

  g.strokeStyle = color;
  g.lineWidth = Math.max(2, widthM * m.s);
  g.beginPath();
  g.moveTo(x0, y0);
  g.lineTo(x1 - ux * hl * 0.7, y1 - uy * hl * 0.7);
  g.stroke();

  g.fillStyle = color;
  g.strokeStyle = 'rgba(0,0,0,0.5)';
  g.lineWidth = 1.4;
  g.beginPath();
  g.moveTo(x1, y1);
  g.lineTo(x1 - ux * hl - uy * hw, y1 - uy * hl + ux * hw);
  g.lineTo(x1 - ux * hl + uy * hw, y1 - uy * hl - ux * hw);
  g.closePath();
  g.fill();
  g.stroke();
  g.restore();
}

function drawCotaLine(g, m, wx0, wz0, wx1, wz1, label, color = '#fff5b0', offsetPx = 0) {
  const x0 = m.x(wx0), y0 = m.z(wz0), x1 = m.x(wx1), y1 = m.z(wz1);
  const dx = x1 - x0, dy = y1 - y0;
  const len = Math.hypot(dx, dy);
  if (len < 6) return;
  const ux = dx / len, uy = dy / len;
  const nx = -uy, ny = ux;
  const ox0 = x0 + nx * offsetPx, oy0 = y0 + ny * offsetPx;
  const ox1 = x1 + nx * offsetPx, oy1 = y1 + ny * offsetPx;
  const tick = 7;

  g.save();
  g.strokeStyle = 'rgba(10,18,28,0.75)';
  g.lineWidth = 4.2;
  g.beginPath();
  g.moveTo(ox0, oy0); g.lineTo(ox1, oy1);
  g.moveTo(ox0 - nx * tick, oy0 - ny * tick); g.lineTo(ox0 + nx * tick, oy0 + ny * tick);
  g.moveTo(ox1 - nx * tick, oy1 - ny * tick); g.lineTo(ox1 + nx * tick, oy1 + ny * tick);
  g.stroke();

  g.strokeStyle = color;
  g.lineWidth = 1.8;
  g.beginPath();
  g.moveTo(ox0, oy0); g.lineTo(ox1, oy1);
  g.moveTo(ox0 - nx * tick, oy0 - ny * tick); g.lineTo(ox0 + nx * tick, oy0 + ny * tick);
  g.moveTo(ox1 - nx * tick, oy1 - ny * tick); g.lineTo(ox1 + nx * tick, oy1 + ny * tick);
  g.stroke();

  const mx = (ox0 + ox1) * 0.5, my = (oy0 + oy1) * 0.5;
  let ang = Math.atan2(dy, dx);
  if (ang > Math.PI * 0.5 || ang < -Math.PI * 0.5) ang += Math.PI;
  g.translate(mx, my);
  g.rotate(ang);
  const fs = Math.max(12, Math.round(0.95 * m.s));
  g.font = `800 ${fs}px Consolas, monospace`;
  const tw = g.measureText(label).width;
  g.fillStyle = 'rgba(11, 23, 38, 0.88)';
  drawRoundedRect(g, -tw * 0.5 - 6, -fs * 0.65, tw + 12, fs * 1.3, 4);
  g.fill();
  g.fillStyle = color;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(label, 0, 1);
  g.restore();
}

function drawBadgeLabel(g, m, wx, wz, text, sub = '', bg = 'rgba(10, 24, 42, 0.88)', fg = '#ffffff', border = PAL.yellow, fontM = 1.35) {
  const cx = m.x(wx), cz = m.z(wz);
  g.save();
  const fs = Math.max(13, Math.round(fontM * m.s));
  const fsSub = Math.max(10, Math.round(fontM * 0.66 * m.s));
  g.font = `900 ${fs}px "Segoe UI", Arial, sans-serif`;
  const w1 = g.measureText(text).width;
  let w2 = 0;
  if (sub) {
    g.font = `700 ${fsSub}px Consolas, monospace`;
    w2 = g.measureText(sub).width;
  }
  const bw = Math.max(w1, w2) + 20;
  const bh = sub ? (fs + fsSub + 16) : (fs + 14);
  g.fillStyle = bg;
  g.strokeStyle = border;
  g.lineWidth = 2.2;
  drawRoundedRect(g, cx - bw * 0.5, cz - bh * 0.5, bw, bh, 6);
  g.fill();
  g.stroke();

  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = fg;
  g.font = `900 ${fs}px "Segoe UI", Arial, sans-serif`;
  g.fillText(text, cx, sub ? (cz - fsSub * 0.5 - 2) : cz);
  if (sub) {
    g.fillStyle = border;
    g.font = `700 ${fsSub}px Consolas, monospace`;
    g.fillText(sub, cx, cz + fs * 0.48 + 1);
  }
  g.restore();
}

function drawZebraStrip(g, m, wx, wz, lenM, widM, rotRad = 0) {
  g.save();
  g.translate(m.x(wx), m.z(wz));
  g.rotate(rotRad);
  const L = lenM * m.s, W = widM * m.s;
  g.fillStyle = 'rgba(246, 249, 252, 0.90)';
  const stripe = Math.max(3, 0.45 * m.s);
  const gap = Math.max(3, 0.48 * m.s);
  for (let x = -L * 0.46; x < L * 0.44; x += stripe + gap) {
    g.fillRect(x, -W * 0.5, stripe, W);
  }
  g.restore();
}

/* Recorta al milímetro cada píxel contra el campo de distancia real queryRoad() y añade un cordón de maqueta prolijo */
function clipCanvasWithRoadSdf(ctx, m, queryRoad, sidewalkW, opts = {}) {
  const { w, h } = { w: m.width, h: m.height };
  const padM = opts.insetM != null ? opts.insetM : 0.14;
  const excludeFn = opts.excludeFn || null;
  const rimCol = opts.rimColor || [244, 248, 252];
  const rimOuterM = padM + (opts.rimWidthM != null ? opts.rimWidthM : 0.34);

  /* Muestrear SDF en grilla rápida de 0.35 m e interpolar bilinealmente */
  const cell = 0.35;
  const gw = Math.ceil((m.maxX - m.minX) / cell) + 2;
  const gh = Math.ceil((m.maxZ - m.minZ) / cell) + 2;
  const sdf = new Float32Array(gw * gh);
  for (let j = 0; j < gh; j++) {
    const wz = m.minZ + j * cell;
    const row = j * gw;
    for (let i = 0; i < gw; i++) {
      const wx = m.minX + i * cell;
      let d = 99;
      if (excludeFn) {
        const ed = excludeFn(wx, wz);
        if (ed < d) d = ed;
      }
      const rq = queryRoad(wx, wz);
      let rd = rq.dist - rq.halfW - (rq.hasSidewalk ? sidewalkW : 0);
      if (rq.inCornerSpandrel) rd = Math.min(rd, -0.5);
      if (rd < d) d = rd;
      sdf[row + i] = d;
    }
  }

  const img = ctx.getImageData(0, 0, w, h);
  const data = img.data;
  const dx = (m.maxX - m.minX) / w;
  const dz = (m.maxZ - m.minZ) / h;

  for (let py = 0; py < h; py++) {
    const wz = m.minZ + (py + 0.5) * dz;
    const gz = (wz - m.minZ) / cell;
    const j0 = Math.max(0, Math.min(gh - 2, gz | 0));
    const fz = Math.max(0, Math.min(1, gz - j0));
    const row0 = j0 * gw;
    const row1 = row0 + gw;
    const pOff = py * w * 4;
    for (let px = 0; px < w; px++) {
      const idx = pOff + px * 4;
      const a0 = data[idx + 3];
      if (a0 === 0) continue;
      const wx = m.minX + (px + 0.5) * dx;
      const gx = (wx - m.minX) / cell;
      const i0 = Math.max(0, Math.min(gw - 2, gx | 0));
      const fx = Math.max(0, Math.min(1, gx - i0));
      const s00 = sdf[row0 + i0], s10 = sdf[row0 + i0 + 1];
      const s01 = sdf[row1 + i0], s11 = sdf[row1 + i0 + 1];
      const d = (s00 * (1 - fx) + s10 * fx) * (1 - fz) + (s01 * (1 - fx) + s11 * fx) * fz;

      if (d <= padM) {
        data[idx + 3] = 0;
      } else if (d < padM + 0.22) {
        const k = (d - padM) / 0.22;
        data[idx] = rimCol[0];
        data[idx + 1] = rimCol[1];
        data[idx + 2] = rimCol[2];
        data[idx + 3] = Math.round(a0 * k);
      } else if (d < rimOuterM) {
        data[idx] = Math.round(data[idx] * 0.35 + rimCol[0] * 0.65);
        data[idx + 1] = Math.round(data[idx + 1] * 0.35 + rimCol[1] * 0.65);
        data[idx + 2] = Math.round(data[idx + 2] * 0.35 + rimCol[2] * 0.65);
      }
    }
  }
  ctx.putImageData(img, 0, 0);
}

/* ---------- SECTOR 1: ISLA NORTE (Playa de espera de ómnibus en diagonal 45°) ---------- */
function createIslaNorteCanvas(queryRoad, sidewalkW) {
  const minX = 403, maxX = 505, minZ = -268.2, maxZ = -250.3;
  const W = 1480, H = 290;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const g = cv.getContext('2d');
  const m = makeMapper(minX, maxX, minZ, maxZ, W, H);

  /* Fondo de hormigón de la playa + borde verde en punteras */
  g.fillStyle = PAL.grassBg;
  g.fillRect(0, 0, W, H);

  /* Núcleo de hormigón de espera (cubre de x=416.5 a x=493.5) */
  g.fillStyle = PAL.concrete;
  g.fillRect(m.x(416.2), m.z(-268.0), m.w(77.6), m.h(17.5));
  drawPaverPattern(g, m, 416.2, -267.8, 493.8, -250.5, 4.0, '#b9c0c8', '#9ea6b0');

  /* Franjas de maniobra asfaltadas norte (entrada) y sur (salida a andenes) */
  g.fillStyle = '#474f5a';
  g.fillRect(m.x(415.0), m.z(-268.2), m.w(80.0), m.h(4.2));
  g.fillRect(m.x(415.0), m.z(-254.3), m.w(80.0), m.h(4.2));

  /* Cordones amarillos de seguridad */
  g.fillStyle = PAL.yellow;
  g.fillRect(m.x(416.2), m.z(-264.25), m.w(77.6), Math.max(2, 0.25 * m.s));
  g.fillRect(m.x(416.2), m.z(-254.45), m.w(77.6), Math.max(2, 0.25 * m.s));

  drawGridOverlay(g, m, 5, 0.11);

  /* 13 dársenas diagonales a 45° (espina de pescado), nariz hacia SE (+45°), entrando desde el Norte y saliendo al Sur */
  const bayAngle = Math.PI / 4; /* +X -> (+0.707, +0.707) = Sureste */
  const busCols = [0, 1, 3, 5, 6, 8, 10, 11];
  for (let i = 0; i < 13; i++) {
    const cx = 423.0 + i * 5.4;
    const cz = -259.25;
    const L = 10.6 * m.s;
    const B = 3.2 * m.s;
    g.save();
    g.translate(m.x(cx), m.z(cz));
    g.rotate(bayAngle);

    g.fillStyle = 'rgba(20, 30, 42, 0.18)';
    g.fillRect(-L * 0.5, -B * 0.5, L, B);
    g.strokeStyle = 'rgba(255,255,255,0.92)';
    g.lineWidth = Math.max(1.8, 0.16 * m.s);
    g.strokeRect(-L * 0.5, -B * 0.5, L, B);

    /* Tope delantero amarillo (salida hacia calle_nueva sur) */
    g.fillStyle = PAL.yellow;
    g.fillRect(L * 0.5 - Math.max(3, 0.42 * m.s), -B * 0.44, Math.max(3, 0.42 * m.s), B * 0.88);

    /* Número de dársena */
    g.fillStyle = 'rgba(18, 32, 46, 0.78)';
    g.font = `900 ${Math.max(11, Math.round(1.0 * m.s))}px Consolas, monospace`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('E' + (i + 1), -L * 0.25, 0);
    g.restore();

    if (busCols.includes(i)) {
      drawBusSilhouette(g, m, cx, cz, bayAngle, '561', i === 5 || i === 10 ? 'coetc' : 'cutcsa');
    }
  }

  /* Isleta verde OESTE + Garita de ingreso + palmeras */
  g.fillStyle = PAL.grassLight;
  g.fillRect(m.x(403), m.z(-268.2), m.w(13.2), m.h(18.0));
  g.fillStyle = PAL.stmBlue;
  g.strokeStyle = '#ffffff';
  g.lineWidth = 2;
  drawRoundedRect(g, m.x(410.8), m.z(-260.8), m.w(3.6), m.h(2.8), 4);
  g.fill(); g.stroke();
  g.fillStyle = '#ffffff';
  g.font = `900 ${Math.max(9, Math.round(0.7 * m.s))}px "Segoe UI", sans-serif`;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText('GARITA', m.x(412.6), m.z(-259.4));
  drawTreePlan(g, m, 408.8, -255.8, 1.9, 'palm');
  drawTreePlan(g, m, 413.2, -254.2, 1.6, 'palm');
  drawLampPlan(g, m, 412.6, -262.8);

  /* Isleta verde ESTE + Garita de despacho + árboles */
  g.fillStyle = PAL.grassLight;
  g.fillRect(m.x(493.8), m.z(-268.2), m.w(11.5), m.h(18.0));
  g.fillStyle = PAL.stmBlue;
  g.strokeStyle = '#ffffff';
  g.lineWidth = 2;
  drawRoundedRect(g, m.x(495.2), m.z(-260.8), m.w(3.6), m.h(2.8), 4);
  g.fill(); g.stroke();
  g.fillStyle = '#ffffff';
  g.font = `900 ${Math.max(9, Math.round(0.7 * m.s))}px "Segoe UI", sans-serif`;
  g.fillText('DESPACHO', m.x(497.0), m.z(-259.4));
  drawTreePlan(g, m, 496.6, -254.6, 1.9, 'broad');
  drawTreePlan(g, m, 500.4, -258.5, 1.6, 'palm');
  drawLampPlan(g, m, 497.0, -263.2);

  /* Flechas de circulación (entrada O->E desde calle_nueva_5, salida SE hacia calle_nueva) */
  drawFlowArrow(g, m, 421.0, -265.9, 432.0, -265.9, PAL.yellow, 0.36, 1.2);
  drawFlowArrow(g, m, 478.0, -265.9, 489.0, -265.9, PAL.yellow, 0.36, 1.2);

  drawFlowArrow(g, m, 427.5, -252.8, 439.5, -252.8, '#7ce8ff', 0.34, 1.15);
  drawFlowArrow(g, m, 478.0, -252.8, 490.0, -252.8, '#7ce8ff', 0.34, 1.15);

  /* Rótulos y cotas */
  drawBadgeLabel(g, m, 455.0, -265.9, 'PLAYA DE ESPERA ÓMNIBUS · 13 DÁRSENAS (45°)', '10.6 × 3.2 m c/u · ENTRADA NORTE ⟶ SALIDA SUR A ANDENES', 'rgba(8,22,38,0.88)', '#ffffff', PAL.yellow, 0.88);
  drawCotaLine(g, m, 416.2, -251.5, 493.8, -251.5, '77.6 m PLAYA', '#b0f0ff', -1);
  drawCotaLine(g, m, 417.5, -267.4, 417.5, -251.0, '16.6 m', '#fff5b0', 14);

  clipCanvasWithRoadSdf(g, m, queryRoad, sidewalkW, { insetM: 0.14, rimWidthM: 0.32 });
  return { cv, minX, maxX, minZ, maxZ };
}

/* ---------- SECTOR 2: MANZANA ESTE (Calco simple Terminal del Cerro: techo azul en L pegado a calle_nueva + espacio libre + patio vacío amurallado) ---------- */
function createManzanaEsteCanvas(queryRoad, sidewalkW) {
  const minX = 414.0, maxX = 496.5, minZ = -233.6, maxZ = -175.4;
  const W = 1320, H = 930;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const g = cv.getContext('2d');
  const m = makeMapper(minX, maxX, minZ, maxZ, W, H);

  /* Función del borde este real de la vereda de calle_nueva */
  const eastCurbX = wz => {
    if (wz >= -182) return 483.1;
    const t = Math.max(0, Math.min(1, (-182 - wz) / (226.43 - 182)));
    return 483.1 + t * 11.4;
  };
  const roofDepthN = 13.6; /* Desde z=-233.1 hasta z=-219.5 */
  const roofSouthZ = -219.5;
  const roofDepthE = 13.8;
  const eastRoofWestX = wz => eastCurbX(wz) - roofDepthE;
  const eastAng = Math.atan2(44.43, -11.91);

  /* 1. Base de hormigón despejado en toda la zona interior (genera un ESPACIO LIBRE en L perfecto bordeando la chapa azul) */
  drawPaverPattern(g, m, 414.0, roofSouthZ, 496.5, -175.4, 2.5, PAL.concreteLight, '#c3cad2');
  drawGridOverlay(g, m, 5, 0.06);

  /* Geometría del patio amurallado (ZONA ALTA, más angosto, muro derecho inclinado: arriba levemente a la izquierda) */
  const wallN = -208.5;   /* Deja 11.0 m de profundidad en el brazo Norte del Espacio Libre en L */
  const wallS = -176.3;   /* Borde sobre Av. Carlos María Ramírez */
  const wallW = 414.55;   /* Borde contra la Peatonal (base_1) */
  const wallETopX = 452.5; /* Arriba (en 2D) más hacia la izquierda (+7.0 m adicionales a la derecha) */
  const wallEBotX = 461.0; /* Abajo más hacia la derecha (inclinado ~14.8°) */
  const wdx = wallEBotX - wallETopX;
  const wdz = wallS - wallN;
  const wLen = Math.hypot(wdx, wdz);
  const wTx = wdx / wLen, wTz = wdz / wLen;
  const wNx = wTz, wNz = -wTx; /* Normal exterior apuntando a la derecha (+X, hacia el Espacio Libre en L) */
  const wallPt = (t, d = 0) => [
    wallETopX + t * wdx + d * wNx,
    wallN + t * wdz + d * wNz
  ];
  const wallAng = Math.atan2(wdz, wdx);

  /* Interior elevado (césped limpio completamente vacío, sin árboles, bancos ni senderos) */
  g.save();
  g.beginPath();
  g.moveTo(m.x(wallW), m.z(wallN));
  g.lineTo(m.x(wallETopX), m.z(wallN));
  g.lineTo(m.x(wallEBotX), m.z(wallS));
  g.lineTo(m.x(wallW), m.z(wallS));
  g.closePath();
  g.fillStyle = PAL.grassLight;
  g.fill();
  g.restore();

  /* Contorno sutil del Espacio Libre en L (brazo Norte + brazo Este) */
  g.save();
  g.strokeStyle = PAL.paverEdge;
  g.lineWidth = Math.max(1.5, 0.14 * m.s);
  g.beginPath();
  g.moveTo(m.x(414.0), m.z(roofSouthZ));
  g.lineTo(m.x(eastRoofWestX(roofSouthZ)), m.z(roofSouthZ));
  g.lineTo(m.x(eastRoofWestX(-182.0)), m.z(-182.0));
  g.lineTo(m.x(eastRoofWestX(-175.4)), m.z(-175.4));
  g.stroke();
  g.restore();

  /* 3. Cubierta azul STM en L extendida hasta el cordón norte y este de calle_nueva (sin mini calle ni ómnibus) */
  g.save();
  g.beginPath();
  g.moveTo(m.x(414.0), m.z(-234.0));
  g.lineTo(m.x(497.0), m.z(-234.0));
  g.lineTo(m.x(497.0), m.z(-175.0));
  g.lineTo(m.x(eastRoofWestX(-175.0)), m.z(-175.0));
  g.lineTo(m.x(eastRoofWestX(-182.0)), m.z(-182.0));
  g.lineTo(m.x(eastRoofWestX(roofSouthZ)), m.z(roofSouthZ));
  g.lineTo(m.x(414.0), m.z(roofSouthZ));
  g.closePath();

  /* Sombra interior sutil hacia el patio */
  g.fillStyle = 'rgba(8, 18, 30, 0.25)';
  g.save();
  g.translate(4, 5);
  g.fill();
  g.restore();

  /* Techo azul cobalto principal */
  g.fillStyle = PAL.stmBlue;
  g.strokeStyle = PAL.stmBlueDark;
  g.lineWidth = Math.max(2.6, 0.28 * m.s);
  g.fill();
  g.stroke();

  /* Clip interior al techo para dibujar nervaduras limpias y columnas */
  g.clip();

  /* Nervaduras / chapas del Ala Norte */
  g.strokeStyle = 'rgba(130, 198, 255, 0.34)';
  g.lineWidth = Math.max(1.1, 0.09 * m.s);
  for (let rx = 418; rx <= 494; rx += 4.5) {
    g.beginPath();
    g.moveTo(m.x(rx), m.z(-234.0));
    g.lineTo(m.x(rx), m.z(roofSouthZ));
    g.stroke();
  }
  /* Nervaduras / chapas del Ala Este */
  for (let rz = -217; rz <= -175; rz += 4.5) {
    g.beginPath();
    g.moveTo(m.x(eastRoofWestX(rz)), m.z(rz));
    g.lineTo(m.x(497.0), m.z(rz));
    g.stroke();
  }

  /* Cumbrera central sutil del techo */
  g.strokeStyle = 'rgba(220, 240, 255, 0.55)';
  g.lineWidth = Math.max(1.8, 0.16 * m.s);
  g.beginPath();
  g.moveTo(m.x(414.0), m.z(-226.4));
  g.lineTo(m.x(eastCurbX(-226.4) - roofDepthE * 0.5), m.z(-226.4));
  g.lineTo(m.x(eastCurbX(-182.0) - roofDepthE * 0.5), m.z(-182.0));
  g.lineTo(m.x(eastCurbX(-175.0) - roofDepthE * 0.5), m.z(-175.0));
  g.stroke();

  /* Franja amarilla de borde sobre calle_nueva (límite de dársenas sobre la calle) */
  g.strokeStyle = PAL.yellow;
  g.lineWidth = Math.max(3.0, 0.3 * m.s);
  g.beginPath();
  g.moveTo(m.x(414.0), m.z(-232.3));
  g.lineTo(m.x(488.5), m.z(-232.3));
  g.moveTo(m.x(eastCurbX(-225.0) - 0.8), m.z(-225.0));
  g.lineTo(m.x(eastCurbX(-182.0) - 0.8), m.z(-182.0));
  g.lineTo(m.x(eastCurbX(-175.0) - 0.8), m.z(-175.0));
  g.stroke();
  g.restore();

  /* Rótulos simples sobre el techo azul */
  drawBadgeLabel(g, m, 452.0, -226.4, 'TERMINAL DEL CERRO · CUBIERTA AZUL STM', 'ALA NORTE · PEGADA A CALLE_NUEVA', 'rgba(6, 48, 96, 0.88)', '#ffffff', '#72c5ff', 1.15);

  g.save();
  g.translate(m.x(eastCurbX(-200.0) - roofDepthE * 0.5), m.z(-200.0));
  g.rotate(eastAng);
  const sFont = Math.max(12, Math.round(1.0 * m.s));
  g.fillStyle = 'rgba(6, 48, 96, 0.88)';
  g.strokeStyle = '#72c5ff';
  g.lineWidth = 2;
  drawRoundedRect(g, -11.5 * m.s, -2.0 * m.s, 23 * m.s, 4.0 * m.s, 6);
  g.fill(); g.stroke();
  g.fillStyle = '#ffffff';
  g.font = `900 ${sFont}px "Segoe UI", sans-serif`;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText('ALA ESTE · CUBIERTA AZUL', 0, 0);
  g.restore();

  /* Etiquetas discretas del ESPACIO LIBRE en L (brazo Norte y brazo Este) */
  drawBadgeLabel(g, m, 446.0, -214.0, 'ESPACIO LIBRE (EN L)', 'BRAZO NORTE · ~11.0 m ANCHO', 'rgba(18, 30, 44, 0.72)', '#eef5fb', '#d0dce8', 0.88);
  g.save();
  g.translate(m.x(467.2), m.z(-203.0));
  g.rotate(eastAng);
  const flFont = Math.max(11, Math.round(0.84 * m.s));
  g.fillStyle = 'rgba(18, 30, 44, 0.68)';
  g.strokeStyle = '#d0dce8';
  g.lineWidth = 1.6;
  drawRoundedRect(g, -9.0 * m.s, -1.7 * m.s, 18.0 * m.s, 3.4 * m.s, 5);
  g.fill(); g.stroke();
  g.fillStyle = '#eef5fb';
  g.font = `800 ${flFont}px "Segoe UI", sans-serif`;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText('ESPACIO LIBRE (EN L)', 0, 0);
  g.restore();

  /* 4. GRANDES ESCALONES PARA SENTARSE (gradas), ESCALERA y MURAL sobre la cara derecha del muro inclinado */
  const drawWallQuad = (t0, t1, d0, d1, fill, stroke = null, lw = 1.4) => {
    const p0 = wallPt(t0, d0), p1 = wallPt(t1, d0), p2 = wallPt(t1, d1), p3 = wallPt(t0, d1);
    g.beginPath();
    g.moveTo(m.x(p0[0]), m.z(p0[1]));
    g.lineTo(m.x(p1[0]), m.z(p1[1]));
    g.lineTo(m.x(p2[0]), m.z(p2[1]));
    g.lineTo(m.x(p3[0]), m.z(p3[1]));
    g.closePath();
    if (fill) { g.fillStyle = fill; g.fill(); }
    if (stroke) { g.strokeStyle = stroke; g.lineWidth = lw; g.stroke(); }
  };

  /* 4A. 4 grandes escalones / gradas para sentarse (t=0.05..0.74, 1.05 m cada escalón, bajan hacia el Espacio Libre) */
  const seatT0 = 0.05, seatT1 = 0.74;
  const seatCols = ['#e6dfd3', '#d6cec1', '#c3bab0', '#afa69a']; /* Arriba más claro (+1.2m), abajo más oscuro (+0.3m) */
  for (let si = 0; si < 4; si++) {
    const d0 = 0.95 + si * 1.05;
    const d1 = d0 + 1.05;
    drawWallQuad(seatT0, seatT1, d0, d1, seatCols[si], '#4a433a', Math.max(1.4, 0.12 * m.s));
  }
  /* Sombra proyectada de las gradas hacia el Espacio Libre */
  drawWallQuad(seatT0, seatT1, 5.15, 5.65, 'rgba(14, 22, 30, 0.22)');

  /* Rótulo sobre las gradas */
  {
    const midSeat = wallPt((seatT0 + seatT1) * 0.5, 3.05);
    g.save();
    g.translate(m.x(midSeat[0]), m.z(midSeat[1]));
    g.rotate(wallAng);
    g.fillStyle = 'rgba(28, 26, 22, 0.80)';
    drawRoundedRect(g, -9.2 * m.s, -1.25 * m.s, 18.4 * m.s, 2.5 * m.s, 4);
    g.fill();
    g.fillStyle = '#fff5c4';
    g.font = `900 ${Math.max(10, Math.round(0.76 * m.s))}px "Segoe UI", sans-serif`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('GRANDES ESCALONES · GRADAS (SENTARSE)', 0, 0);
    g.restore();
  }

  /* 4B. Escalera de acceso (t=0.76..0.93) uniendo el Espacio Libre bajo con la Zona Alta amurallada */
  const stT0 = 0.76, stT1 = 0.93;
  const stDepth = 4.6;
  drawWallQuad(stT0, stT1, 0.0, stDepth, '#e9e4da', '#25303c', Math.max(2.0, 0.18 * m.s));
  const numTreads = 8;
  for (let ti = 1; ti < numTreads; ti++) {
    const td = (ti / numTreads) * stDepth;
    const a = wallPt(stT0, td), b = wallPt(stT1, td);
    g.beginPath();
    g.moveTo(m.x(a[0]), m.z(a[1]));
    g.lineTo(m.x(b[0]), m.z(b[1]));
    g.strokeStyle = '#534c42';
    g.lineWidth = Math.max(1.2, 0.1 * m.s);
    g.stroke();
  }
  /* Pasamanos en ambos laterales de la escalera */
  for (const rt of [stT0 + 0.008, stT1 - 0.008]) {
    const a = wallPt(rt, 0.15), b = wallPt(rt, stDepth - 0.15);
    g.beginPath();
    g.moveTo(m.x(a[0]), m.z(a[1]));
    g.lineTo(m.x(b[0]), m.z(b[1]));
    g.strokeStyle = PAL.stmBlueDark;
    g.lineWidth = Math.max(2.4, 0.22 * m.s);
    g.stroke();
  }
  /* Flecha indicando subida a la zona alta */
  const stBot = wallPt((stT0 + stT1) * 0.5, stDepth - 0.5);
  const stTop = wallPt((stT0 + stT1) * 0.5, 0.6);
  drawFlowArrow(g, m, stBot[0], stBot[1], stTop[0], stTop[1], PAL.stmBlue, 0.30, 1.05);
  {
    const stLbl = wallPt((stT0 + stT1) * 0.5, stDepth + 1.15);
    g.save();
    g.translate(m.x(stLbl[0]), m.z(stLbl[1]));
    g.rotate(wallAng);
    g.fillStyle = 'rgba(10, 32, 56, 0.88)';
    drawRoundedRect(g, -3.5 * m.s, -1.0 * m.s, 7.0 * m.s, 2.0 * m.s, 4);
    g.fill();
    g.fillStyle = '#a8dcff';
    g.font = `900 ${Math.max(9, Math.round(0.68 * m.s))}px Consolas, monospace`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('ESCALERA ↑', 0, 0);
    g.restore();
  }

  /* 4C. Franja colorida del MURAL pintada sobre la cara derecha del muro inclinado */
  const muralPalette = ['#146bc7', '#f2c037', '#3f8f46', '#d94e34', '#2da0e8', '#8e3b8a', '#f2b705', '#1b8a5a'];
  const muralSegs = muralPalette.length;
  for (let mi = 0; mi < muralSegs; mi++) {
    const mt0 = 0.01 + (mi / muralSegs) * 0.74;
    const mt1 = 0.01 + ((mi + 1) / muralSegs) * 0.74;
    drawWallQuad(mt0, mt1, 0.25, 0.96, muralPalette[mi], 'rgba(20,24,30,0.45)', 0.9);
  }
  {
    const mMid = wallPt(0.38, 0.60);
    g.save();
    g.translate(m.x(mMid[0]), m.z(mMid[1]));
    g.rotate(wallAng);
    g.fillStyle = 'rgba(8, 18, 30, 0.80)';
    drawRoundedRect(g, -3.0 * m.s, -0.7 * m.s, 6.0 * m.s, 1.4 * m.s, 3);
    g.fill();
    g.fillStyle = '#ffffff';
    g.font = `900 ${Math.max(8, Math.round(0.58 * m.s))}px Consolas, monospace`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('MURAL', 0, 0);
    g.restore();
  }

  /* 5. Muros perimetrales alrededor de la ZONA ALTA (patio vacío en césped limpio, menos espacio) */
  const drawWallSeg = (x0, z0, x1, z1) => {
    g.save();
    g.lineCap = 'square';
    g.strokeStyle = 'rgba(0,0,0,0.34)';
    g.lineWidth = Math.max(8, 0.95 * m.s);
    g.beginPath();
    g.moveTo(m.x(x0) + 2, m.z(z0) + 3);
    g.lineTo(m.x(x1) + 2, m.z(z1) + 3);
    g.stroke();

    g.strokeStyle = '#25303c';
    g.lineWidth = Math.max(7, 0.85 * m.s);
    g.beginPath();
    g.moveTo(m.x(x0), m.z(z0));
    g.lineTo(m.x(x1), m.z(z1));
    g.stroke();

    g.strokeStyle = '#dce4ec';
    g.lineWidth = Math.max(2, 0.22 * m.s);
    g.beginPath();
    g.moveTo(m.x(x0), m.z(z0));
    g.lineTo(m.x(x1), m.z(z1));
    g.stroke();
    g.restore();
  };

  /* Lado Norte (con abertura hacia Espacio Libre x=427.0..432.0) */
  drawWallSeg(wallW, wallN, 427.0, wallN);
  drawWallSeg(432.0, wallN, wallETopX, wallN);

  /* Lado Sur (con abertura hacia Av. Ramírez x=429.0..434.0) */
  drawWallSeg(wallW, wallS, 429.0, wallS);
  drawWallSeg(434.0, wallS, wallEBotX, wallS);

  /* Lado Oeste (con abertura alineada a la Peatonal z=-197.0..-192.0) */
  drawWallSeg(wallW, wallN, wallW, -197.0);
  drawWallSeg(wallW, -192.0, wallW, wallS);

  /* Lado Derecho inclinado (muro del mural + abertura arriba de la escalera t=0.76..0.93) */
  const wOpenStart = wallPt(stT0, 0);
  const wOpenEnd = wallPt(stT1, 0);
  drawWallSeg(wallETopX, wallN, wOpenStart[0], wOpenStart[1]);
  drawWallSeg(wOpenEnd[0], wOpenEnd[1], wallEBotX, wallS);

  /* Umbrales peatonales */
  g.fillStyle = PAL.paverWarm;
  g.fillRect(m.x(427.0), m.z(wallN - 0.8), m.w(5.0), m.h(1.6));
  g.fillRect(m.x(429.0), m.z(wallS - 0.8), m.w(5.0), m.h(1.6));
  g.fillRect(m.x(wallW - 0.6), m.z(-197.0), m.w(1.8), m.h(5.0));

  /* Etiqueta limpia del desnivel interior */
  drawBadgeLabel(g, m, 436.0, -192.5, 'ZONA ALTA (ELEVADA)', 'PATIO VACÍO CON MURO · +1.2 m', 'rgba(18, 44, 24, 0.82)', '#f2fff3', '#a6e8a8', 0.86);

  /* Cotas principales limpias */
  drawCotaLine(g, m, 415.8, -232.6, 415.8, roofSouthZ, `${roofDepthN.toFixed(1)} m`, '#b0f0ff', -26);
  drawCotaLine(g, m, 415.8, roofSouthZ, 415.8, wallN, '11.0 m', '#fff5b0', -26);
  drawCotaLine(g, m, 415.8, wallN, 415.8, wallS, '32.2 m', '#fff5b0', -26);
  drawCotaLine(g, m, wallW, -177.2, wallEBotX, -177.2, '46.5 m', '#fff5b0', -16);
  drawCotaLine(g, m, wallW, wallN + 1.2, wallETopX, wallN + 1.2, '38.0 m', '#fff5b0', 14);

  clipCanvasWithRoadSdf(g, m, queryRoad, sidewalkW, {
    insetM: 0.14,
    rimWidthM: 0.34,
    excludeFn: (wx, wz) => wx - 414.0 /* Corte exacto contra base_1 */
  });
  return { cv, minX, maxX, minZ, maxZ };
}

/* ---------- SECTOR 3: MANZANA OESTE (Hospital del Cerro + Pasaje + Tienda de Ropa arriba + Mini Súper abajo) ---------- */
function createManzanaOesteCanvas(queryRoad, sidewalkW) {
  const minX = 319.2, maxX = 386.2, minZ = -256.0, maxZ = -175.4;
  const W = 1080, H = 1290;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const g = cv.getContext('2d');
  const m = makeMapper(minX, maxX, minZ, maxZ, W, H);

  /* Base general limpia */
  g.fillStyle = PAL.grassLight;
  g.fillRect(0, 0, W, H);

  /* División principal de la manzana:
     - Hospital: x = 320.0 .. 358.0 (38.0 m)
     - Pasaje:   x = 358.0 .. 362.0 (4.0 m)
     - Comercios pegados a la Peatonal: x = 362.0 .. 386.0 (24.0 m) */
  const hospX0 = 320.0, hospX1 = 358.0;
  const passX0 = 358.0, passX1 = 362.0;
  const shopX0 = 362.0, shopX1 = 386.0;

  /* --- 1. HOSPITAL DEL CERRO (izquierda, ~38 m de ancho) --- */
  /* 1A. Estacionamiento compacto del Hospital (Norte, hacia calle_nueva_2: 8 plazas) */
  g.fillStyle = PAL.asphalt;
  g.fillRect(m.x(hospX0), m.z(-255.0), m.w(hospX1 - hospX0), m.h(19.5));
  const carCols = ['#d7dce2', '#3a7bd5', '#495057', '#d9483b', '#2f9e66'];
  for (let i = 0; i < 8; i++) {
    const px = 326.8 + i * 3.7;
    const pz = -245.5;
    g.strokeStyle = 'rgba(240,245,250,0.88)';
    g.lineWidth = Math.max(1.3, 0.12 * m.s);
    g.strokeRect(m.x(px - 1.55), m.z(pz - 2.6), m.w(3.1), m.h(5.2));
    g.fillStyle = 'rgba(255,255,255,0.78)';
    g.font = `800 ${Math.max(9, Math.round(0.72 * m.s))}px Consolas, monospace`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('H' + (i + 1), m.x(px), m.z(pz - 1.65));
    if (i === 1 || i === 3 || i === 6) {
      drawCarSilhouette(g, m, px, pz + 0.3, Math.PI / 2, carCols[i % carCols.length]);
    }
  }
  /* Carril de acceso desde calle_nueva_3 (O) hacia estacionamiento Hospital */
  drawFlowArrow(g, m, 321.5, -238.8, 330.0, -238.8, PAL.yellow, 0.32, 1.05);
  drawFlowArrow(g, m, 353.0, -238.8, 344.5, -238.8, '#ffffff', 0.28, 1.0);
  drawBadgeLabel(g, m, 342.0, -250.4, 'ESTAC. HOSPITAL · 8 AUTOS', 'ACCESO CALLE_NUEVA_3 / CALLE_NUEVA_2', 'rgba(10, 22, 38, 0.88)', '#ffffff', '#72c5ff', 0.70);

  /* Franja verde divisoria entre estacionamiento y edificio */
  g.fillStyle = PAL.grassBg;
  g.fillRect(m.x(hospX0), m.z(-235.8), m.w(hospX1 - hospX0), m.h(2.2));

  /* 1B. Vereda y explanada peatonal de acceso principal (Sur, hacia Av. Ramírez) */
  drawPaverPattern(g, m, hospX0, -184.5, hospX1, -175.4, 2.0, PAL.paverWarm, PAL.paverAlt);
  /* 1C. Bahía de Emergencia / Ambulancias (Oeste, pegada a calle_nueva_3) */
  g.fillStyle = PAL.asphalt;
  g.fillRect(m.x(hospX0), m.z(-233.6), m.w(8.2), m.h(49.1));
  g.fillStyle = '#c62828';
  g.fillRect(m.x(hospX0 + 7.6), m.z(-225.5), m.w(0.8), m.h(26.0));
  for (let ai = 0; ai < 2; ai++) {
    const az = -219.5 + ai * 12.5;
    g.strokeStyle = '#ff6b6b';
    g.lineWidth = Math.max(1.8, 0.16 * m.s);
    g.strokeRect(m.x(hospX0 + 1.4), m.z(az - 4.8), m.w(4.2), m.h(9.6));
    /* Silueta simple de ambulancia (blanca con cruz roja) */
    g.fillStyle = '#f8fafc';
    g.strokeStyle = '#263238';
    g.lineWidth = 1.6;
    drawRoundedRect(g, m.x(hospX0 + 2.1), m.z(az - 3.6), m.w(2.8), m.h(7.2), 5);
    g.fill(); g.stroke();
    g.fillStyle = '#d32f2f';
    g.fillRect(m.x(hospX0 + 3.2), m.z(az - 1.1), m.w(0.6), m.h(2.2));
    g.fillRect(m.x(hospX0 + 2.4), m.z(az - 0.3), m.w(2.2), m.h(0.6));
    g.fillStyle = '#ffcccc';
    g.font = `900 ${Math.max(9, Math.round(0.64 * m.s))}px Consolas, monospace`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('AMB ' + (ai + 1), m.x(hospX0 + 3.5), m.z(az + 4.3));
  }
  drawFlowArrow(g, m, 323.6, -231.5, 323.6, -226.0, '#ff7878', 0.32, 1.05);
  drawFlowArrow(g, m, 323.6, -193.5, 323.6, -187.5, '#ff7878', 0.32, 1.05);
  g.save();
  g.translate(m.x(329.8), m.z(-211.5));
  g.rotate(-Math.PI / 2);
  g.fillStyle = 'rgba(155, 22, 22, 0.90)';
  drawRoundedRect(g, -9.0 * m.s, -1.1 * m.s, 18.0 * m.s, 2.2 * m.s, 4);
  g.fill();
  g.fillStyle = '#ffffff';
  g.font = `900 ${Math.max(10, Math.round(0.75 * m.s))}px "Segoe UI", sans-serif`;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText('EMERGENCIA · AMBULANCIAS', 0, 0);
  g.restore();

  /* 1D. Edificio Principal del Hospital del Cerro (x=328.2..357.2, z=-233.6..-184.5 => 29 × 49.1 m) */
  const hbX0 = 328.2, hbX1 = 357.2, hbZ0 = -233.6, hbZ1 = -184.5;
  g.fillStyle = 'rgba(12, 20, 30, 0.28)';
  g.fillRect(m.x(hbX0) + 4, m.z(hbZ0) + 5, m.w(hbX1 - hbX0), m.h(hbZ1 - hbZ0));
  g.fillStyle = '#eef4fa';
  g.strokeStyle = '#294057';
  g.lineWidth = Math.max(2.8, 0.28 * m.s);
  g.fillRect(m.x(hbX0), m.z(hbZ0), m.w(hbX1 - hbX0), m.h(hbZ1 - hbZ0));
  g.strokeRect(m.x(hbX0), m.z(hbZ0), m.w(hbX1 - hbX0), m.h(hbZ1 - hbZ0));

  /* Detalle de techo modular hospitalario */
  g.strokeStyle = 'rgba(84, 120, 156, 0.24)';
  g.lineWidth = Math.max(1, 0.08 * m.s);
  for (let gx = hbX0 + 5.8; gx < hbX1; gx += 5.8) {
    g.beginPath(); g.moveTo(m.x(gx), m.z(hbZ0)); g.lineTo(m.x(gx), m.z(hbZ1)); g.stroke();
  }
  for (let gz = hbZ0 + 8.2; gz < hbZ1; gz += 8.2) {
    g.beginPath(); g.moveTo(m.x(hbX0), m.z(gz)); g.lineTo(m.x(hbX1), m.z(gz)); g.stroke();
  }

  /* Cruz Roja grande sobre la azotea */
  {
    const cx = (hbX0 + hbX1) * 0.5, cz = -212.5;
    g.fillStyle = '#ffffff';
    g.strokeStyle = '#c62828';
    g.lineWidth = Math.max(3, 0.3 * m.s);
    g.beginPath();
    g.arc(m.x(cx), m.z(cz), 6.8 * m.s, 0, Math.PI * 2);
    g.fill(); g.stroke();
    g.fillStyle = '#d32f2f';
    g.fillRect(m.x(cx - 1.45), m.z(cz - 4.4), m.w(2.9), m.h(8.8));
    g.fillRect(m.x(cx - 4.4), m.z(cz - 1.45), m.w(8.8), m.h(2.9));
  }

  drawBadgeLabel(g, m, 342.7, -198.0, 'HOSPITAL DEL CERRO', 'EDIFICIO PRINCIPAL · 29 × 49 m', 'rgba(18, 42, 68, 0.92)', '#ffffff', '#ff6b6b', 0.95);

  /* Marquesina / Entrada Principal mirando hacia Av. Ramírez (sur) */
  g.fillStyle = '#2c6fb3';
  g.strokeStyle = '#143b63';
  g.lineWidth = 2;
  g.fillRect(m.x(339.2), m.z(-184.5), m.w(11.0), m.h(3.0));
  g.strokeRect(m.x(339.2), m.z(-184.5), m.w(11.0), m.h(3.0));
  g.fillStyle = '#ffffff';
  g.font = `900 ${Math.max(9, Math.round(0.68 * m.s))}px "Segoe UI", sans-serif`;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText('ACCESO PRINCIPAL', m.x(344.7), m.z(-183.0));
  drawFlowArrow(g, m, 344.7, -177.2, 344.7, -181.2, '#0b5ca8', 0.34, 1.0);
  drawZebraStrip(g, m, 344.7, -176.8, 5.2, 1.8, 0);

  /* --- 2. PASAJE PEATONAL / RETIRO ENTRE EDIFICIOS (4.0 m) --- */
  drawPaverPattern(g, m, passX0, -255.0, passX1, -175.4, 1.5, PAL.paverWarm, PAL.paverAlt);
  g.strokeStyle = PAL.paverEdge;
  g.lineWidth = 1.6;
  g.beginPath();
  g.moveTo(m.x(passX0), m.z(-255.0)); g.lineTo(m.x(passX0), m.z(-175.4));
  g.moveTo(m.x(passX1), m.z(-255.0)); g.lineTo(m.x(passX1), m.z(-175.4));
  g.stroke();
  g.save();
  g.translate(m.x(360.0), m.z(-211.0));
  g.rotate(-Math.PI / 2);
  g.fillStyle = 'rgba(20, 32, 44, 0.72)';
  g.font = `900 ${Math.max(9, Math.round(0.75 * m.s))}px Consolas, monospace`;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText('PASAJE PEATONAL · 4.0 m', 0, 0);
  g.restore();

  /* --- 3. BLOQUE DERECHO PEGADO A LA PEATONAL: TIENDA DE ROPA (arriba) + MINI SÚPER (abajo mirando hacia Ramírez) --- */
  /* 3A. Tienda de Ropa (arriba: x=362.0..386.0, z=-255.0..-211.5 => ~24 × 34–42 m, recortada arriba por calle_nueva_2) */
  const ropaZ0 = -255.0, ropaZ1 = -211.5;
  g.fillStyle = 'rgba(12, 20, 30, 0.25)';
  g.fillRect(m.x(shopX0) + 3, m.z(ropaZ0) + 4, m.w(shopX1 - shopX0), m.h(ropaZ1 - ropaZ0));
  g.fillStyle = '#e8dcf2';
  g.strokeStyle = '#5a327c';
  g.lineWidth = Math.max(2.6, 0.26 * m.s);
  g.fillRect(m.x(shopX0), m.z(ropaZ0), m.w(shopX1 - shopX0), m.h(ropaZ1 - ropaZ0));
  g.strokeRect(m.x(shopX0), m.z(ropaZ0), m.w(shopX1 - shopX0), m.h(ropaZ1 - ropaZ0));

  /* Vidriera frente a la Peatonal (este) */
  g.fillStyle = '#9c6bc9';
  g.fillRect(m.x(shopX1 - 0.9), m.z(-238.0), m.w(0.8), m.h(22.0));
  drawGridOverlay(g, m, 5, 0.05);
  drawBadgeLabel(g, m, 374.0, -230.0, 'TIENDA DE ROPA', '24 × ~34 m · PEGADA A PEATONAL', 'rgba(64, 28, 92, 0.90)', '#ffffff', '#e0b8ff', 0.90);
  drawFlowArrow(g, m, 384.8, -222.0, 381.0, -222.0, '#6a2fa0', 0.32, 0.95);

  /* 3B. Mini Súper (abajo, mirando hacia abajo / Av. Ramírez: x=362.0..386.0, z=-211.0..-182.0 => 24 × 29 m) */
  const supZ0 = -211.0, supZ1 = -182.0;
  g.fillStyle = 'rgba(12, 20, 30, 0.25)';
  g.fillRect(m.x(shopX0) + 3, m.z(supZ0) + 4, m.w(shopX1 - shopX0), m.h(supZ1 - supZ0));
  g.fillStyle = '#d8efd9';
  g.strokeStyle = '#216e39';
  g.lineWidth = Math.max(2.6, 0.26 * m.s);
  g.fillRect(m.x(shopX0), m.z(supZ0), m.w(shopX1 - shopX0), m.h(supZ1 - supZ0));
  g.strokeRect(m.x(shopX0), m.z(supZ0), m.w(shopX1 - shopX0), m.h(supZ1 - supZ0));

  /* Toldo frontal rojo/naranja del Mini Súper mirando hacia abajo (Sur = Ramírez) */
  g.fillStyle = '#e05336';
  g.strokeStyle = '#8f2510';
  g.lineWidth = 1.8;
  g.fillRect(m.x(shopX0 + 0.5), m.z(supZ1 - 2.1), m.w(shopX1 - shopX0 - 1.0), m.h(2.1));
  g.strokeRect(m.x(shopX0 + 0.5), m.z(supZ1 - 2.1), m.w(shopX1 - shopX0 - 1.0), m.h(2.1));
  g.fillStyle = '#ffffff';
  g.font = `900 ${Math.max(9, Math.round(0.68 * m.s))}px "Segoe UI", sans-serif`;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText('FRENTE · ENTRADA (MIRA A AV. RAMÍREZ)', m.x(374.0), m.z(supZ1 - 1.05));

  drawBadgeLabel(g, m, 374.0, -197.5, 'MINI SÚPER', '24 × 29 m · PEGADO A PEATONAL', 'rgba(18, 66, 34, 0.92)', '#f2fff5', '#8ef096', 0.95);

  /* 3C. Retiro / explanada de entrada del Mini Súper (6.3 m al sur, hacia Ramírez) */
  drawPaverPattern(g, m, shopX0, supZ1, shopX1, -175.4, 1.8, PAL.paverWarm, PAL.paverAlt);
  drawFlowArrow(g, m, 374.0, -176.8, 374.0, -181.2, '#216e39', 0.36, 1.05);
  drawZebraStrip(g, m, 374.0, -176.4, 5.4, 1.6, 0);
  drawZebraStrip(g, m, 384.6, -194.5, 4.4, 2.0, Math.PI / 2);

  /* --- 4. LEYENDA COMPACTA ACTUALIZADA (esquina SO de la explanada del Hospital) --- */
  const lgX = 320.5, lgZ = -184.0, lgW = 18.0, lgH = 7.6;
  g.fillStyle = 'rgba(11, 22, 36, 0.90)';
  g.strokeStyle = PAL.yellow;
  g.lineWidth = 1.8;
  drawRoundedRect(g, m.x(lgX), m.z(lgZ), m.w(lgW), m.h(lgH), 5);
  g.fill(); g.stroke();
  g.fillStyle = PAL.yellow;
  g.font = `900 ${Math.max(8, Math.round(0.62 * m.s))}px "Segoe UI", sans-serif`;
  g.textAlign = 'left'; g.textBaseline = 'middle';
  g.fillText('REFERENCIAS', m.x(lgX + 0.7), m.z(lgZ + 1.0));
  const items = [
    [PAL.stmBlue,  'Chapa azul STM', 0, 0],
    ['#eef4fa',    'Hospital',       1, 0],
    ['#e8dcf2',    'Tienda de ropa', 0, 1],
    ['#d8efd9',    'Mini Súper',     1, 1],
    ['#25303c',    'Muro + Mural',   0, 2],
    [PAL.paverWarm,'Peatonal / L',   1, 2]
  ];
  g.font = `700 ${Math.max(7, Math.round(0.52 * m.s))}px Consolas, monospace`;
  for (const [col, txt, cIdx, rIdx] of items) {
    const ix = lgX + 0.65 + cIdx * 8.6;
    const iz = lgZ + 2.6 + rIdx * 1.75;
    g.fillStyle = col;
    g.fillRect(m.x(ix), m.z(iz - 0.45), m.w(1.1), m.h(0.9));
    g.strokeStyle = '#ffffff'; g.lineWidth = 0.8;
    g.strokeRect(m.x(ix), m.z(iz - 0.45), m.w(1.1), m.h(0.9));
    g.fillStyle = '#e8f1fa';
    g.fillText(txt, m.x(ix + 1.45), m.z(iz));
  }

  /* Cotas principales Manzana Oeste */
  drawCotaLine(g, m, hospX0, -234.7, hospX1, -234.7, '38.0 m', '#fff5b0', 0);
  drawCotaLine(g, m, shopX0, -177.2, shopX1, -177.2, '24.0 m', '#fff5b0', -18);
  drawCotaLine(g, m, 363.2, supZ0, 363.2, supZ1, '29.0 m', '#fff5b0', -20);
  drawCotaLine(g, m, 363.2, -246.0, 363.2, ropaZ1, '34.5 m', '#e0b8ff', -20);

  clipCanvasWithRoadSdf(g, m, queryRoad, sidewalkW, {
    insetM: 0.14,
    rimWidthM: 0.34,
    excludeFn: (wx, wz) => 386.0 - wx /* Corte exacto contra base_1 */
  });
  return { cv, minX, maxX, minZ, maxZ };
}

/* ---------- SECTOR 4: OVERLAY DE PEATONAL CENTRAL SOBRE base_1 (x=386..414, z=-241..-173) ---------- */
function createPeatonalBaseCanvas(queryRoad, sidewalkW) {
  const minX = 386.0, maxX = 414.0, minZ = -241.0, maxZ = -173.0;
  const W = 560, H = 1360;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const g = cv.getContext('2d');
  const m = makeMapper(minX, maxX, minZ, maxZ, W, H);

  /* Pavimento adoquinado claro base */
  drawPaverPattern(g, m, minX, minZ, maxX, maxZ, 2.0, PAL.paverWarm, PAL.paverAlt);

  /* Eje peatonal central libre (10 m de ancho: x=395..405) */
  drawPaverPattern(g, m, 395.0, minZ, 405.0, maxZ, 1.0, '#e3ddd0', '#cbc3b4');
  g.strokeStyle = PAL.paverEdge;
  g.lineWidth = Math.max(2.5, 0.25 * m.s);
  g.beginPath();
  g.moveTo(m.x(395.0), 0); g.lineTo(m.x(395.0), H);
  g.moveTo(m.x(405.0), 0); g.lineTo(m.x(405.0), H);
  g.stroke();

  /* Franja podotáctil amarilla central */
  g.fillStyle = PAL.yellow;
  g.fillRect(m.x(399.7), m.z(-235.0), m.w(0.6), m.h(58.0));

  /* Sendas transversales hacia Plaza Oeste y Nave/Arboleda Este */
  const crossZs = [-229.8, -207.8, -194.5];
  for (const cz of crossZs) {
    drawPaverPattern(g, m, minX, cz - 2.3, maxX, cz + 2.3, 1.2, '#ebe6da', '#cec6b7');
  }

  /* Canteros verdes laterales con árboles, bancos y faroles */
  const planterZs = [-223.0, -214.0, -201.0, -187.5, -180.5];
  for (let i = 0; i < planterZs.length; i++) {
    const pz = planterZs[i];
    for (const side of [0, 1]) {
      const px = side === 0 ? 390.5 : 409.5;
      g.fillStyle = PAL.grassLight;
      g.strokeStyle = '#6d6960';
      g.lineWidth = Math.max(2, 0.2 * m.s);
      drawRoundedRect(g, m.x(px - 3.2), m.z(pz - 2.2), m.w(6.4), m.h(4.4), 6);
      g.fill(); g.stroke();
      drawTreePlan(g, m, px, pz, i % 2 === 0 ? 2.1 : 1.8, i === 2 ? 'jacaranda' : 'broad');
      drawBenchPlan(g, m, side === 0 ? 394.1 : 405.9, pz, 0.72, 2.5, 0);
    }
  }
  for (const lz of [-231.5, -218.5, -204.5, -191.0, -178.0]) {
    drawLampPlan(g, m, 394.8, lz);
    drawLampPlan(g, m, 405.2, lz);
  }

  /* Bicicletero cerca del ingreso Sur */
  g.fillStyle = 'rgba(40, 138, 232, 0.24)';
  g.strokeStyle = PAL.stmBlue;
  g.lineWidth = 2;
  g.fillRect(m.x(387.4), m.z(-178.2), m.w(6.2), m.h(2.2));
  g.strokeRect(m.x(387.4), m.z(-178.2), m.w(6.2), m.h(2.2));
  g.fillStyle = PAL.stmBlueDark;
  g.font = `900 ${Math.max(9, Math.round(0.65 * m.s))}px "Segoe UI", sans-serif`;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText('BICIS', m.x(390.5), m.z(-177.1));

  /* Sendas peatonales norte y sur alineadas a las calles */
  drawZebraStrip(g, m, 400.0, -177.0, 8.6, 2.2, 0);
  drawZebraStrip(g, m, 400.0, -233.6, 8.6, 2.2, 0);

  /* Flechas de orientación peatonal + títulos */
  drawBadgeLabel(g, m, 400.0, -201.0, 'PEATONAL', 'TERMINAL · 28 m', 'rgba(12, 26, 42, 0.90)', '#ffffff', PAL.yellow, 1.0);
  drawBadgeLabel(g, m, 400.0, -225.0, '↑ ISLA BUSES', '', 'rgba(11, 66, 128, 0.88)', '#e6f3ff', '#72c5ff', 0.72);
  drawBadgeLabel(g, m, 400.0, -183.0, '↓ AV. RAMÍREZ', '', 'rgba(11, 66, 128, 0.88)', '#e6f3ff', '#72c5ff', 0.72);

  drawFlowArrow(g, m, 393.0, -194.5, 387.4, -194.5, '#0b5ca8', 0.34, 1.1);
  drawFlowArrow(g, m, 407.0, -194.5, 412.6, -194.5, '#0b5ca8', 0.34, 1.1);
  drawFlowArrow(g, m, 407.0, -207.8, 412.6, -207.8, '#0b5ca8', 0.34, 1.1);

  drawCotaLine(g, m, 395.0, -210.5, 405.0, -210.5, '10 m LIBRE', '#fff5b0', 0);

  clipCanvasWithRoadSdf(g, m, queryRoad, sidewalkW, { insetM: 0.12, rimWidthM: 0.28 });
  return { cv, minX, maxX, minZ, maxZ };
}

function makeTextureFromCanvas(cv) {
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

function buildTerrainConformedMesh(sector, getTerrainHeight, yOffset, renderOrder) {
  const { cv, minX, maxX, minZ, maxZ } = sector;
  const spanX = maxX - minX, spanZ = maxZ - minZ;
  const step = 2.0;
  const cols = Math.max(2, Math.ceil(spanX / step));
  const rows = Math.max(2, Math.ceil(spanZ / step));
  const geo = new THREE.PlaneGeometry(spanX, spanZ, cols, rows);
  geo.rotateX(-Math.PI / 2);
  const cx = (minX + maxX) * 0.5;
  const cz = (minZ + maxZ) * 0.5;
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const wx = pos.getX(i) + cx;
    const wz = pos.getZ(i) + cz;
    pos.setY(i, getTerrainHeight(wx, wz) + yOffset);
  }
  geo.computeVertexNormals();
  const tex = makeTextureFromCanvas(cv);
  const mat = new THREE.MeshLambertMaterial({
    map: tex,
    emissive: new THREE.Color(0xffffff),
    emissiveMap: tex,
    emissiveIntensity: 0.22,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(cx, 0, cz);
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  mesh.renderOrder = renderOrder;
  return mesh;
}

function buildFlatOverlayMesh(sector, yTop, renderOrder) {
  const { cv, minX, maxX, minZ, maxZ } = sector;
  const spanX = maxX - minX, spanZ = maxZ - minZ;
  const geo = new THREE.PlaneGeometry(spanX, spanZ, 1, 1);
  geo.rotateX(-Math.PI / 2);
  const tex = makeTextureFromCanvas(cv);
  const mat = new THREE.MeshLambertMaterial({
    map: tex,
    emissive: new THREE.Color(0xffffff),
    emissiveMap: tex,
    emissiveIntensity: 0.22,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set((minX + maxX) * 0.5, yTop, (minZ + maxZ) * 0.5);
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  mesh.renderOrder = renderOrder;
  return mesh;
}

/* Oculta el decal/flecha/billboard genéricos de base_1 sin tocar map_overrides.json */
function hideGenericBase1Visuals(basesGroup) {
  if (!basesGroup) return null;
  let found = null;
  for (let i = 0; i < basesGroup.children.length; i++) {
    const child = basesGroup.children[i];
    if (child && child.userData && child.userData.baseId === 'base_1') {
      found = child;
      break;
    }
  }
  if (!found) return null;
  found.traverse(o => {
    if (o.isSprite && o.userData && o.userData.isBaseBillboard) {
      o.visible = false;
    } else if (o.isMesh && o.geometry && (o.geometry.type === 'PlaneGeometry' || o.geometry.type === 'ConeGeometry')) {
      o.visible = false;
    }
  });
  return found;
}

export function rebuildTerminalCerroMockup({
  WORLD_ROOT,
  basesGroup,
  liveConcreteBases,
  queryRoad,
  getTerrainHeight,
  sidewalkTotalW = 2.5,
  previousGroup = null
}) {
  if (previousGroup) {
    disposeObj(previousGroup);
  }
  const grp = new THREE.Group();
  grp.name = MOCKUP_GROUP_NAME;

  const isla = createIslaNorteCanvas(queryRoad, sidewalkTotalW);
  const este = createManzanaEsteCanvas(queryRoad, sidewalkTotalW);
  const oeste = createManzanaOesteCanvas(queryRoad, sidewalkTotalW);
  grp.add(buildTerrainConformedMesh(isla, getTerrainHeight, 0.08, 2));
  grp.add(buildTerrainConformedMesh(este, getTerrainHeight, 0.08, 2));
  grp.add(buildTerrainConformedMesh(oeste, getTerrainHeight, 0.08, 2));

  /* Superficie de base_1 ("Peatonal terminal") si está presente */
  const b1Obj = hideGenericBase1Visuals(basesGroup);
  const b1Meta = Array.isArray(liveConcreteBases) ? liveConcreteBases.find(b => b && b.id === 'base_1') : null;
  if (b1Obj || b1Meta) {
    const peatonal = createPeatonalBaseCanvas(queryRoad, sidewalkTotalW);
    const yTop = b1Meta ? (b1Meta.topY + 0.04) : (getTerrainHeight(400, -207) + 0.44);
    grp.add(buildFlatOverlayMesh(peatonal, yTop, 4));
  }

  WORLD_ROOT.add(grp);
  return grp;
}
