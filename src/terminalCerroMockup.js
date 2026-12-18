/* ===== src/terminalCerroMockup.js — Maqueta 2D arquitectónica en el piso para Terminal del Cerro =====
 * Dibuja 4 sectores de alta resolución directamente sobre el terreno y sobre base_1 ("Peatonal terminal"),
 * recortados con precisión al campo de distancia real queryRoad() para no pisar asfalto ni veredas.
 * No modifica map_overrides.json.
 */
import { markShared, disposeObj } from './graphics.js';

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
  drawFlowArrow(g, m, 418.0, -266.0, 429.0, -266.0, PAL.yellow, 0.36, 1.2);
  drawFlowArrow(g, m, 451.0, -266.0, 463.0, -266.0, PAL.yellow, 0.36, 1.2);
  drawFlowArrow(g, m, 480.0, -266.0, 491.0, -266.0, PAL.yellow, 0.36, 1.2);

  drawFlowArrow(g, m, 427.5, -252.8, 439.5, -252.8, '#7ce8ff', 0.34, 1.15);
  drawFlowArrow(g, m, 458.0, -252.8, 470.0, -252.8, '#7ce8ff', 0.34, 1.15);
  drawFlowArrow(g, m, 482.5, -252.8, 493.0, -252.8, '#7ce8ff', 0.34, 1.15);

  /* Rótulos y cotas */
  drawBadgeLabel(g, m, 455.0, -265.7, 'PLAYA DE ESPERA ÓMNIBUS · 13 DÁRSENAS (45°)', '10.6 × 3.2 m c/u · ENTRADA NORTE ⟶ SALIDA SUR A ANDENES', 'rgba(8,22,38,0.88)', '#ffffff', PAL.yellow, 0.92);
  drawCotaLine(g, m, 416.2, -251.5, 493.8, -251.5, '77.6 m PLAYA', '#b0f0ff', -1);
  drawCotaLine(g, m, 417.5, -267.4, 417.5, -251.0, '16.6 m', '#fff5b0', 14);

  clipCanvasWithRoadSdf(g, m, queryRoad, sidewalkW, { insetM: 0.14, rimWidthM: 0.32 });
  return { cv, minX, maxX, minZ, maxZ };
}

/* ---------- SECTOR 2: MANZANA ESTE (Nave en L + bahía interna + Control/baños/locales + arboleda SO) ---------- */
function createManzanaEsteCanvas(queryRoad, sidewalkW) {
  const minX = 414.0, maxX = 496.5, minZ = -233.6, maxZ = -175.4;
  const W = 1320, H = 930;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const g = cv.getContext('2d');
  const m = makeMapper(minX, maxX, minZ, maxZ, W, H);

  /* Base verde general (arboleda SO y márgenes) */
  g.fillStyle = PAL.grassBg;
  g.fillRect(0, 0, W, H);

  /* Explanada de hormigón de la terminal + plaza seca */
  g.fillStyle = PAL.concreteLight;
  g.fillRect(m.x(414.0), m.z(-233.6), m.w(82.5), m.h(27.0));
  drawPaverPattern(g, m, 414.0, -233.6, 496.5, -206.5, 2.2, PAL.concreteLight, '#c1c8d0');

  /* Patio peatonal sur-este junto al ala corta */
  g.save();
  g.beginPath();
  g.moveTo(m.x(469.0), m.z(-206.5));
  g.lineTo(m.x(496.5), m.z(-206.5));
  g.lineTo(m.x(496.5), m.z(-175.4));
  g.lineTo(m.x(462.5), m.z(-175.4));
  g.closePath();
  g.fillStyle = PAL.concreteLight;
  g.fill();
  g.restore();

  /* Arboleda / parque SO con senderos diagonales hacia la Peatonal y Ramírez */
  g.save();
  g.beginPath();
  g.moveTo(m.x(414.0), m.z(-206.5));
  g.lineTo(m.x(469.5), m.z(-206.5));
  g.lineTo(m.x(462.5), m.z(-175.4));
  g.lineTo(m.x(414.0), m.z(-175.4));
  g.closePath();
  g.fillStyle = PAL.grassLight;
  g.fill();
  g.restore();

  /* Senderos adoquinados peatonales en la arboleda SO */
  g.save();
  g.strokeStyle = PAL.paverWarm;
  g.lineWidth = m.w(4.2);
  g.lineCap = 'round';
  g.beginPath();
  g.moveTo(m.x(414.0), m.z(-194.5)); g.lineTo(m.x(466.0), m.z(-201.5));
  g.moveTo(m.x(442.0), m.z(-175.7)); g.lineTo(m.x(449.5), m.z(-206.8));
  g.moveTo(m.x(414.0), m.z(-207.8)); g.lineTo(m.x(475.0), m.z(-207.8));
  g.stroke();
  g.strokeStyle = PAL.paverEdge;
  g.lineWidth = Math.max(1.2, 0.14 * m.s);
  g.stroke();
  g.restore();

  /* Corredor peatonal interior sur del edificio de servicios */
  drawPaverPattern(g, m, 414.0, -210.0, 476.0, -206.2, 1.8, PAL.paverWarm, PAL.paverAlt);
  g.strokeStyle = PAL.paverEdge;
  g.lineWidth = 2;
  g.strokeRect(m.x(414.0), m.z(-210.0), m.w(62.0), m.h(3.8));

  drawGridOverlay(g, m, 5, 0.08);

  /* --- 1. BAHÍA INTERNA DE DETENCIÓN (en L, pegada a calle_nueva para no trancar el tránsito) --- */
  /* 1A. Rama Norte (O -> E) */
  g.fillStyle = PAL.asphalt;
  g.fillRect(m.x(414.0), m.z(-233.6), m.w(82.5), m.h(5.3));
  /* Línea amarilla del borde del andén Norte */
  g.fillStyle = PAL.yellow;
  g.fillRect(m.x(417.5), m.z(-228.55), m.w(69.5), Math.max(2.5, 0.25 * m.s));
  /* Línea blanca discontinua exterior */
  g.strokeStyle = 'rgba(240,245,250,0.82)';
  g.lineWidth = Math.max(1.5, 0.14 * m.s);
  g.setLineDash([12, 10]);
  g.beginPath();
  g.moveTo(m.x(418.0), m.z(-232.6)); g.lineTo(m.x(488.0), m.z(-232.6));
  g.stroke();
  g.setLineDash([]);

  /* 6 Dársenas de ascenso A1..A6 en Rama Norte */
  for (let i = 0; i < 6; i++) {
    const bx = 419.0 + i * 11.1;
    const bw = 10.6;
    g.strokeStyle = 'rgba(245,248,252,0.86)';
    g.lineWidth = Math.max(1.4, 0.13 * m.s);
    g.strokeRect(m.x(bx), m.z(-232.4), m.w(bw), m.h(3.8));
    g.fillStyle = 'rgba(255,255,255,0.85)';
    g.font = `900 ${Math.max(11, Math.round(0.95 * m.s))}px Consolas, monospace`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('A' + (i + 1), m.x(bx + bw * 0.5), m.z(-230.5));
  }
  drawBusSilhouette(g, m, 435.4, -230.5, 0, '561', 'cutcsa');
  drawBusSilhouette(g, m, 468.7, -230.5, 0, '185', 'coetc');
  drawFlowArrow(g, m, 416.0, -230.5, 421.5, -230.5, PAL.yellow, 0.34, 1.15);
  drawFlowArrow(g, m, 449.5, -230.5, 459.0, -230.5, PAL.yellow, 0.34, 1.15);
  drawFlowArrow(g, m, 483.0, -230.5, 491.0, -230.5, PAL.yellow, 0.34, 1.15);

  /* 1B. Rama Este (paralela a la curva real de calle_nueva: z=-225 x≈494 -> z=-182 x≈483.1) */
  const eastCurbX = wz => {
    if (wz >= -182) return 483.1;
    const t = Math.max(0, Math.min(1, (-182 - wz) / (226.43 - 182)));
    return 483.1 + t * 11.4;
  };
  const eastAng = Math.atan2(44.43, -11.91); /* Dirección de bajada N->S siguiendo la curva (~105° = +X local apuntando SSO) */

  /* Polígono de la bahía asfaltada Este */
  g.save();
  g.beginPath();
  g.moveTo(m.x(eastCurbX(-229) - 5.2), m.z(-229));
  g.lineTo(m.x(496.5), m.z(-229));
  g.lineTo(m.x(496.5), m.z(-175.4));
  g.lineTo(m.x(eastCurbX(-176) - 4.7), m.z(-176));
  g.lineTo(m.x(eastCurbX(-182) - 4.7), m.z(-182));
  g.closePath();
  g.fillStyle = PAL.asphalt;
  g.fill();
  g.restore();

  /* Línea amarilla del borde del andén Este */
  g.save();
  g.strokeStyle = PAL.yellow;
  g.lineWidth = Math.max(2.5, 0.24 * m.s);
  g.beginPath();
  g.moveTo(m.x(eastCurbX(-224) - 4.75), m.z(-224));
  g.lineTo(m.x(eastCurbX(-182) - 4.75), m.z(-182));
  g.lineTo(m.x(eastCurbX(-178) - 4.75), m.z(-178));
  g.stroke();
  g.restore();

  /* 3 Dársenas A7..A9 sobre la bahía Este */
  const eastBayZs = [-216.0, -203.2, -190.4];
  for (let i = 0; i < eastBayZs.length; i++) {
    const bz = eastBayZs[i];
    const bx = eastCurbX(bz) - 2.65;
    g.save();
    g.translate(m.x(bx), m.z(bz));
    g.rotate(eastAng);
    g.strokeStyle = 'rgba(245,248,252,0.88)';
    g.lineWidth = Math.max(1.4, 0.13 * m.s);
    g.strokeRect(-5.3 * m.s, -1.75 * m.s, 10.6 * m.s, 3.5 * m.s);
    g.fillStyle = 'rgba(255,255,255,0.88)';
    g.font = `900 ${Math.max(11, Math.round(0.95 * m.s))}px Consolas, monospace`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('A' + (7 + i), 0, 0);
    g.restore();
    if (i === 1) drawBusSilhouette(g, m, bx, bz, eastAng, '163', 'cutcsa');
  }
  drawFlowArrow(g, m, eastCurbX(-225.5) - 2.6, -225.5, eastCurbX(-221.5) - 2.6, -221.5, PAL.yellow, 0.32, 1.05);
  drawFlowArrow(g, m, eastCurbX(-183.5) - 2.6, -183.5, eastCurbX(-178.0) - 2.6, -178.0, PAL.yellow, 0.32, 1.05);

  /* --- 2. NAVE PRINCIPAL EN L (CUBIERTA AZUL STM + ANDENES CUBIERTOS) --- */
  /* Sombra de la cubierta */
  g.save();
  g.beginPath();
  g.moveTo(m.x(418.2), m.z(-228.1));
  g.lineTo(m.x(486.0), m.z(-228.1));
  g.lineTo(m.x(489.0), m.z(-224.2));
  g.lineTo(m.x(eastCurbX(-181) - 4.7), m.z(-181));
  g.lineTo(m.x(eastCurbX(-181) - 13.7), m.z(-181));
  g.lineTo(m.x(eastCurbX(-219.5) - 13.7), m.z(-219.5));
  g.lineTo(m.x(418.2), m.z(-219.5));
  g.closePath();
  g.fillStyle = 'rgba(8, 18, 30, 0.30)';
  g.save();
  g.translate(4, 5);
  g.fill();
  g.restore();

  /* Cubierta azul STM principal */
  g.fillStyle = PAL.stmBlue;
  g.strokeStyle = PAL.stmBlueDark;
  g.lineWidth = Math.max(2.5, 0.28 * m.s);
  g.fill();
  g.stroke();

  /* Nervaduras / paneles de techo en el ala larga */
  g.strokeStyle = 'rgba(130, 198, 255, 0.42)';
  g.lineWidth = Math.max(1.2, 0.1 * m.s);
  for (let rx = 423; rx <= 483; rx += 5) {
    g.beginPath();
    g.moveTo(m.x(rx), m.z(-227.9));
    g.lineTo(m.x(rx), m.z(-219.7));
    g.stroke();
  }
  /* Costillas en el ala corta */
  for (let rz = -218; rz <= -183; rz += 5) {
    const ex = eastCurbX(rz) - 4.8;
    g.beginPath();
    g.moveTo(m.x(ex), m.z(rz));
    g.lineTo(m.x(ex - 8.8), m.z(rz));
    g.stroke();
  }

  /* Franja podotáctil amarilla sobre el borde de los andenes */
  g.strokeStyle = PAL.yellow;
  g.lineWidth = Math.max(2.5, 0.24 * m.s);
  g.beginPath();
  g.moveTo(m.x(418.8), m.z(-227.5));
  g.lineTo(m.x(485.0), m.z(-227.5));
  g.moveTo(m.x(eastCurbX(-223) - 5.4), m.z(-223));
  g.lineTo(m.x(eastCurbX(-182) - 5.4), m.z(-182));
  g.stroke();

  /* Columnas estructurales en planta (cada ~8.5 m) */
  g.fillStyle = '#e8f2fc';
  g.strokeStyle = PAL.stmBlueDark;
  g.lineWidth = 1.5;
  for (let cx = 420.5; cx <= 483; cx += 9.0) {
    g.fillRect(m.x(cx) - 4, m.z(-224.0) - 4, 8, 8);
    g.strokeRect(m.x(cx) - 4, m.z(-224.0) - 4, 8, 8);
  }
  for (let cz = -216; cz <= -184; cz += 8.0) {
    const ex = eastCurbX(cz) - 9.2;
    g.fillRect(m.x(ex) - 4, m.z(cz) - 4, 8, 8);
    g.strokeRect(m.x(ex) - 4, m.z(cz) - 4, 8, 8);
  }
  g.restore();

  /* Rótulos de las dos alas de la nave */
  drawBadgeLabel(g, m, 451.5, -223.8, 'NAVE PRINCIPAL · ANDENES A1 – A6', 'CUBIERTA AZUL STM · 68 × 9.0 m', 'rgba(6, 48, 96, 0.88)', '#ffffff', '#72c5ff', 1.15);
  g.save();
  g.translate(m.x(eastCurbX(-203) - 9.3), m.z(-203));
  g.rotate(eastAng);
  const sFont = Math.max(12, Math.round(0.96 * m.s));
  g.fillStyle = 'rgba(6, 48, 96, 0.9)';
  g.strokeStyle = '#72c5ff';
  g.lineWidth = 2;
  drawRoundedRect(g, -13.5 * m.s, -2.0 * m.s, 27 * m.s, 4.0 * m.s, 6);
  g.fill(); g.stroke();
  g.fillStyle = '#ffffff';
  g.font = `900 ${sFont}px "Segoe UI", sans-serif`;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText('ALA ESTE · A7–A9 · 41 × 9 m', 0, 0);
  g.restore();

  /* Hall de esquina en L (conecta Ala Norte + Ala Este + Patio) */
  g.fillStyle = '#288ae8';
  g.strokeStyle = '#ffffff';
  g.lineWidth = 2;
  g.beginPath();
  g.arc(m.x(478.0), m.z(-221.5), 3.4 * m.s, 0, Math.PI * 2);
  g.fill(); g.stroke();
  g.fillStyle = '#ffffff';
  g.font = `900 ${Math.max(10, Math.round(0.85 * m.s))}px "Segoe UI", sans-serif`;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText('HALL', m.x(478.0), m.z(-221.5));

  /* --- 3. EDIFICIO DE SERVICIOS (CONTROL STM · BOLETERÍA · BAÑOS · LOCALES) --- */
  const svcRooms = [
    { x0: 420.0, x1: 437.5, col: PAL.cafeBg,   title: 'LOCALES / CAFÉ', sub: '17.5 × 9.5 m' },
    { x0: 437.5, x1: 451.0, col: PAL.ticketBg, title: 'BOLETERÍA STM',  sub: '13.5 × 9.5 m' },
    { x0: 451.0, x1: 463.5, col: PAL.ctrlBg,   title: 'CONTROL STM',    sub: '12.5 × 9.5 m' },
    { x0: 463.5, x1: 474.5, col: PAL.wcBg,     title: 'BAÑOS PÚBLICOS', sub: '11.0 × 9.5 m' }
  ];
  for (const r of svcRooms) {
    g.fillStyle = 'rgba(0,0,0,0.22)';
    g.fillRect(m.x(r.x0) + 3, m.z(-219.5) + 4, m.w(r.x1 - r.x0), m.h(9.5));
    g.fillStyle = r.col;
    g.strokeStyle = PAL.serviceWall;
    g.lineWidth = Math.max(2.5, 0.24 * m.s);
    g.fillRect(m.x(r.x0), m.z(-219.5), m.w(r.x1 - r.x0), m.h(9.5));
    g.strokeRect(m.x(r.x0), m.z(-219.5), m.w(r.x1 - r.x0), m.h(9.5));

    /* Puerta peatonal al corredor sur */
    const mx = (r.x0 + r.x1) * 0.5;
    g.fillStyle = '#ffffff';
    g.fillRect(m.x(mx - 1.2), m.z(-210.3), m.w(2.4), m.h(0.6));

    g.fillStyle = PAL.inkDark;
    g.font = `900 ${Math.max(11, Math.round(0.9 * m.s))}px "Segoe UI", sans-serif`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(r.title, m.x(mx), m.z(-215.5));
    g.fillStyle = '#334e68';
    g.font = `700 ${Math.max(9, Math.round(0.68 * m.s))}px Consolas, monospace`;
    g.fillText(r.sub, m.x(mx), m.z(-213.2));
  }

  /* Bancos en el corredor interior */
  for (const bx of [426, 444, 458, 469]) {
    drawBenchPlan(g, m, bx, -207.8, 2.6, 0.7, 0);
  }
  drawLampPlan(g, m, 420.0, -207.5);
  drawLampPlan(g, m, 450.0, -207.5);
  drawLampPlan(g, m, 474.0, -207.5);

  /* --- 4. ARBOLEDA / PARQUE DE ESPERA SO --- */
  const eastTrees = [
    [422.5, -199.5, 3.2, 'broad'], [432.5, -201.0, 3.0, 'jacaranda'],
    [421.5, -187.0, 3.4, 'broad'], [431.5, -184.5, 3.1, 'light'],
    [425.0, -179.5, 2.4, 'broad'], [436.0, -189.5, 2.8, 'broad'],
    [449.5, -181.5, 3.0, 'light'], [456.5, -187.5, 3.3, 'broad'],
    [458.5, -198.5, 2.8, 'jacaranda'], [460.0, -179.5, 2.2, 'palm'],
    [442.5, -199.0, 2.5, 'broad'], [451.0, -195.0, 2.4, 'light']
  ];
  for (const [tx, tz, tr, tk] of eastTrees) drawTreePlan(g, m, tx, tz, tr, tk);

  drawBenchPlan(g, m, 434.5, -196.0, 2.8, 0.75, -0.14);
  drawBenchPlan(g, m, 444.0, -189.0, 2.8, 0.75, 1.32);
  drawBenchPlan(g, m, 447.0, -196.5, 2.8, 0.75, 1.32);
  drawLampPlan(g, m, 417.0, -194.5);
  drawLampPlan(g, m, 442.0, -179.5);
  drawLampPlan(g, m, 466.5, -201.5);

  drawBadgeLabel(g, m, 438.5, -191.5, 'ARBOLEDA Y ESPERA SUR', 'ZONA VERDE · CONEXIÓN RAMÍREZ / PEATONAL', 'rgba(20, 48, 26, 0.86)', '#f0fff0', '#8ef096', 1.0);

  /* Cruces / accesos peatonales hacia Peatonal (x=414) y Ramírez (z=-175.7) */
  drawZebraStrip(g, m, 415.4, -207.8, 4.0, 2.2, Math.PI / 2);
  drawZebraStrip(g, m, 415.4, -194.5, 4.0, 2.2, Math.PI / 2);
  drawZebraStrip(g, m, 442.0, -177.2, 4.8, 2.2, 0);

  /* Cotas principales Manzana Este */
  drawCotaLine(g, m, 418.0, -219.8, 486.0, -219.8, '68.0 m', '#fff5b0', 18);
  drawCotaLine(g, m, 415.2, -233.0, 415.2, -176.0, '57.4 m', '#fff5b0', 14);
  drawCotaLine(g, m, 419.5, -232.8, 419.5, -228.5, '4.6 m', '#b0f0ff', 14);
  drawCotaLine(g, m, 420.0, -210.0, 474.5, -210.0, '54.5 m SERVICIOS', '#fff5b0', 14);

  /* Sello de identificación del sector */
  drawBadgeLabel(g, m, 469.5, -183.5, 'MANZANA ESTE · TERMINAL', '9 DÁRSENAS (A1–A9) · ~4.100 m²', 'rgba(10, 22, 38, 0.9)', '#ffffff', PAL.yellow, 0.92);

  clipCanvasWithRoadSdf(g, m, queryRoad, sidewalkW, {
    insetM: 0.14,
    rimWidthM: 0.34,
    excludeFn: (wx, wz) => wx - 414.0 /* Corte exacto contra base_1 */
  });
  return { cv, minX, maxX, minZ, maxZ };
}

/* ---------- SECTOR 3: MANZANA OESTE (Estacionamiento + Taxis + Plaza Cívica + Leyenda) ---------- */
function createManzanaOesteCanvas(queryRoad, sidewalkW) {
  const minX = 319.2, maxX = 386.2, minZ = -256.0, maxZ = -175.4;
  const W = 1080, H = 1290;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const g = cv.getContext('2d');
  const m = makeMapper(minX, maxX, minZ, maxZ, W, H);

  /* Base verde general */
  g.fillStyle = PAL.grassBg;
  g.fillRect(0, 0, W, H);

  /* --- 1. MITAD NORTE: PARADA DE TAXI + ESTACIONAMIENTO PÚBLICO --- */
  /* Franja norte de parada de taxis pegada a calle_nueva_2 */
  g.fillStyle = '#3a404a';
  g.fillRect(m.x(320.0), m.z(-255.0), m.w(66.0), m.h(12.5));
  /* Borde amarillo zona taxi */
  g.fillStyle = PAL.yellow;
  g.fillRect(m.x(330.0), m.z(-243.0), m.w(42.0), Math.max(2.5, 0.25 * m.s));
  for (let i = 0; i < 6; i++) {
    const tx = 337.0 + i * 5.8;
    const tz = -246.8;
    g.strokeStyle = PAL.yellow;
    g.lineWidth = Math.max(1.6, 0.14 * m.s);
    g.strokeRect(m.x(tx - 2.6), m.z(tz - 1.4), m.w(5.2), m.h(2.8));
    g.fillStyle = 'rgba(242,192,55,0.88)';
    g.font = `900 ${Math.max(10, Math.round(0.85 * m.s))}px Consolas, monospace`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('T' + (i + 1), m.x(tx), m.z(tz));
    if (i === 0 || i === 2 || i === 4) drawCarSilhouette(g, m, tx, tz, 0, '#f2c037', true);
  }
  drawBadgeLabel(g, m, 355.0, -250.6, 'PARADA DE TAXI · 6 PLAZAS (T1–T6)', '5.2 × 2.8 m c/u · FRENTE A CALLE_NUEVA_2', 'rgba(34,26,4,0.9)', '#ffe484', PAL.yellow, 0.85);

  /* Estacionamiento Público (60 × 28.5 m) */
  g.fillStyle = PAL.asphalt;
  g.fillRect(m.x(321.5), m.z(-241.5), m.w(62.0), m.h(27.0));
  g.strokeStyle = '#dbe4ee';
  g.lineWidth = 2;
  g.strokeRect(m.x(321.5), m.z(-241.5), m.w(62.0), m.h(27.0));

  /* Isla separadora verde entre parking y taxis */
  g.fillStyle = PAL.grassLight;
  g.fillRect(m.x(320.0), m.z(-242.8), m.w(66.0), m.h(1.8));

  /* Fila Norte de autos (P1..P10) + 2 plazas accesibles (azul) */
  const carCols = ['#d9483b', '#3a7bd5', '#d7dce2', '#2f9e66', '#495057', '#e68a2e', '#6f42c1'];
  for (let i = 0; i < 12; i++) {
    const px = 327.0 + i * 3.1;
    const pz = -238.0;
    const isAcc = i >= 10;
    if (isAcc) {
      g.fillStyle = 'rgba(26, 115, 232, 0.55)';
      g.fillRect(m.x(px - 1.5), m.z(pz - 2.5), m.w(3.0), m.h(5.0));
    }
    g.strokeStyle = isAcc ? '#90caf9' : 'rgba(240,245,250,0.88)';
    g.lineWidth = Math.max(1.3, 0.12 * m.s);
    g.strokeRect(m.x(px - 1.45), m.z(pz - 2.5), m.w(2.9), m.h(5.0));
    g.fillStyle = 'rgba(255,255,255,0.75)';
    g.font = `800 ${Math.max(9, Math.round(0.72 * m.s))}px Consolas, monospace`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(isAcc ? '♿' : ('P' + (i + 1)), m.x(px), m.z(pz - 1.6));
    if (i === 1 || i === 3 || i === 6 || i === 8) drawCarSilhouette(g, m, px, pz + 0.25, Math.PI / 2, carCols[i % carCols.length]);
  }

  /* Fila Sur de autos (P11..P20) */
  for (let i = 0; i < 10; i++) {
    const px = 327.0 + i * 3.1;
    const pz = -221.5;
    g.strokeStyle = 'rgba(240,245,250,0.88)';
    g.lineWidth = Math.max(1.3, 0.12 * m.s);
    g.strokeRect(m.x(px - 1.45), m.z(pz - 2.5), m.w(2.9), m.h(5.0));
    g.fillStyle = 'rgba(255,255,255,0.75)';
    g.font = `800 ${Math.max(9, Math.round(0.72 * m.s))}px Consolas, monospace`;
    g.fillText('P' + (11 + i), m.x(px), m.z(pz + 1.6));
    if (i === 0 || i === 4 || i === 7 || i === 9) drawCarSilhouette(g, m, px, pz - 0.25, -Math.PI / 2, carCols[(i + 3) % carCols.length]);
  }

  /* Sector de motos (14 plazas, pegado a la Peatonal x=366..382) */
  g.fillStyle = 'rgba(40, 138, 232, 0.25)';
  g.strokeStyle = '#7ac5ff';
  g.lineWidth = 2;
  g.fillRect(m.x(364.5), m.z(-225.2), m.w(17.5), m.h(7.8));
  g.strokeRect(m.x(364.5), m.z(-225.2), m.w(17.5), m.h(7.8));
  for (let i = 0; i < 7; i++) {
    const mx = 366.0 + i * 2.4;
    g.strokeStyle = 'rgba(180,225,255,0.85)';
    g.lineWidth = 1.3;
    g.strokeRect(m.x(mx - 1.0), m.z(-224.8), m.w(2.0), m.h(3.0));
    g.strokeRect(m.x(mx - 1.0), m.z(-221.0), m.w(2.0), m.h(3.0));
  }
  g.fillStyle = '#d7f0ff';
  g.font = `900 ${Math.max(10, Math.round(0.78 * m.s))}px "Segoe UI", sans-serif`;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText('MOTOS · 14 PLAZAS', m.x(373.2), m.z(-216.2));

  /* Pasillo vehicular central (doble sentido, 7.0 m) */
  g.strokeStyle = 'rgba(242,192,55,0.82)';
  g.lineWidth = 2;
  g.setLineDash([12, 10]);
  g.beginPath();
  g.moveTo(m.x(321.5), m.z(-229.8)); g.lineTo(m.x(381.0), m.z(-229.8));
  g.stroke();
  g.setLineDash([]);
  drawFlowArrow(g, m, 323.0, -228.0, 332.0, -228.0, PAL.yellow, 0.3, 1.05);
  drawFlowArrow(g, m, 360.0, -228.0, 370.0, -228.0, PAL.yellow, 0.3, 1.05);
  drawFlowArrow(g, m, 370.0, -231.7, 360.0, -231.7, '#ffffff', 0.28, 1.0);
  drawFlowArrow(g, m, 332.0, -231.7, 323.0, -231.7, '#ffffff', 0.28, 1.0);

  drawBadgeLabel(g, m, 344.5, -229.8, 'ESTACIONAMIENTO · 22 AUTOS + 14 MOTOS', 'PLAZAS 5.0 × 2.9 m · PASILLO 7.0 m', 'rgba(10, 22, 38, 0.9)', '#ffffff', PAL.yellow, 0.85);
  drawCotaLine(g, m, 321.5, -240.8, 383.5, -240.8, '62.0 m', '#fff5b0', -2);
  drawCotaLine(g, m, 322.6, -235.5, 322.6, -224.0, '11.5 m', '#b0f0ff', 14);
  drawZebraStrip(g, m, 384.6, -229.8, 4.4, 2.2, Math.PI / 2);

  /* --- 2. MITAD SUR / ESTE: PLAZA CÍVICA DEL CERRO --- */
  drawPaverPattern(g, m, 319.7, -214.0, 386.0, -175.7, 4.0, PAL.grassLight, '#3e733b');
  /* Vereda perimetral de plaza */
  g.strokeStyle = PAL.paverWarm;
  g.lineWidth = m.w(3.2);
  g.strokeRect(m.x(321.6), m.z(-212.2), m.w(62.8), m.h(34.6));

  /* Senderos radiales / diagonales adoquinados */
  const fcx = 350.0, fcz = -194.5;
  g.save();
  g.strokeStyle = PAL.paverWarm;
  g.lineWidth = m.w(4.2);
  g.lineCap = 'round';
  g.beginPath();
  g.moveTo(m.x(320.0), m.z(fcz)); g.lineTo(m.x(386.0), m.z(fcz));
  g.moveTo(m.x(fcx), m.z(-214.0)); g.lineTo(m.x(fcx), m.z(-175.7));
  g.moveTo(m.x(322.0), m.z(-212.0)); g.lineTo(m.x(374.0), m.z(-177.0));
  g.moveTo(m.x(322.0), m.z(-177.0)); g.lineTo(m.x(374.0), m.z(-212.0));
  g.stroke();
  g.restore();

  /* Explanada circular central + fuente/hito */
  g.fillStyle = PAL.paverWarm;
  g.strokeStyle = PAL.paverEdge;
  g.lineWidth = Math.max(2.5, 0.25 * m.s);
  g.beginPath();
  g.arc(m.x(fcx), m.z(fcz), 8.6 * m.s, 0, Math.PI * 2);
  g.fill(); g.stroke();

  g.fillStyle = PAL.waterDeep;
  g.strokeStyle = '#d7e3ee';
  g.lineWidth = Math.max(2, 0.24 * m.s);
  g.beginPath();
  g.arc(m.x(fcx), m.z(fcz), 3.6 * m.s, 0, Math.PI * 2);
  g.fill(); g.stroke();
  g.fillStyle = PAL.water;
  g.beginPath();
  g.arc(m.x(fcx), m.z(fcz), 2.5 * m.s, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#e6f7ff';
  g.beginPath();
  g.arc(m.x(fcx), m.z(fcz), 0.9 * m.s, 0, Math.PI * 2);
  g.fill();

  /* Parador / Kioscos Barriales (pegado a la Peatonal base_1) */
  const kioscos = [
    { z0: -209.2, z1: -204.2, lbl: 'PARADOR' },
    { z0: -203.2, z1: -198.2, lbl: 'KIOSCO 1' },
    { z0: -197.2, z1: -192.2, lbl: 'KIOSCO 2' }
  ];
  for (const k of kioscos) {
    g.fillStyle = 'rgba(0,0,0,0.22)';
    g.fillRect(m.x(372.5) + 3, m.z(k.z0) + 3, m.w(10.5), m.h(k.z1 - k.z0));
    g.fillStyle = PAL.cafeBg;
    g.strokeStyle = PAL.woodDark;
    g.lineWidth = 2.2;
    g.fillRect(m.x(372.5), m.z(k.z0), m.w(10.5), m.h(k.z1 - k.z0));
    g.strokeRect(m.x(372.5), m.z(k.z0), m.w(10.5), m.h(k.z1 - k.z0));
    g.fillStyle = PAL.inkDark;
    g.font = `900 ${Math.max(10, Math.round(0.8 * m.s))}px "Segoe UI", sans-serif`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(k.lbl, m.x(377.75), m.z((k.z0 + k.z1) * 0.5));
  }

  /* Bancos rodeando la fuente */
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
    drawBenchPlan(g, m, fcx + Math.cos(a) * 6.4, fcz + Math.sin(a) * 6.4, 2.5, 0.72, a + Math.PI * 0.5);
  }
  /* Faroles de plaza */
  for (const [lx, lz] of [[338, -206], [362, -206], [338, -183], [362, -183], [322.5, -194.5], [383.5, -194.5]]) {
    drawLampPlan(g, m, lx, lz);
  }
  /* Arboleda de la plaza */
  const westTrees = [
    [328.5, -207.5, 3.1, 'broad'], [335.5, -209.0, 2.7, 'jacaranda'],
    [326.5, -199.5, 2.6, 'light'], [327.0, -186.5, 3.1, 'broad'],
    [335.5, -180.5, 2.8, 'light'], [342.5, -209.2, 2.4, 'broad'],
    [360.5, -208.8, 2.6, 'light'], [366.5, -202.5, 2.3, 'palm'],
    [364.5, -182.0, 3.0, 'jacaranda'], [376.5, -183.0, 3.1, 'broad']
  ];
  for (const [tx, tz, tr, tk] of westTrees) drawTreePlan(g, m, tx, tz, tr, tk);

  drawBadgeLabel(g, m, fcx, -202.6, 'PLAZA CÍVICA DEL CERRO', 'FUENTE CENTRAL Ø 7.2 m · PARADOR · ARBOLEDA', 'rgba(18, 44, 24, 0.88)', '#f2fff3', '#8ef096', 0.92);
  drawBadgeLabel(g, m, fcx, -194.5, 'FUENTE', '', 'rgba(10, 56, 92, 0.88)', '#e2f6ff', '#7ac5ff', 0.72);
  drawZebraStrip(g, m, 384.6, -194.5, 4.4, 2.2, Math.PI / 2);
  drawZebraStrip(g, m, fcx, -177.2, 4.8, 2.2, 0);

  /* --- 3. LEYENDA COMPACTA DE LA MAQUETA (en el borde inferior oeste de la plaza) --- */
  const lgX = 322.0, lgZ = -186.2, lgW = 24.5, lgH = 9.0;
  g.fillStyle = 'rgba(11, 22, 36, 0.90)';
  g.strokeStyle = PAL.yellow;
  g.lineWidth = 2;
  drawRoundedRect(g, m.x(lgX), m.z(lgZ), m.w(lgW), m.h(lgH), 6);
  g.fill(); g.stroke();
  g.fillStyle = PAL.yellow;
  g.font = `900 ${Math.max(10, Math.round(0.78 * m.s))}px "Segoe UI", sans-serif`;
  g.textAlign = 'left'; g.textBaseline = 'middle';
  g.fillText('REFERENCIAS · MAQUETA 2D TERMINAL DEL CERRO', m.x(lgX + 0.9), m.z(lgZ + 1.35));
  const items = [
    [PAL.stmBlue,      'Cubierta / Andenes STM',  0, 0],
    [PAL.asphalt,      'Bahía bus / Parking',     1, 0],
    [PAL.ticketBg,     'Servicios / Control',     0, 1],
    [PAL.yellow,       'Taxis / Cordón seguridad',1, 1],
    [PAL.paverWarm,    'Peatonal / Senderos',     0, 2],
    [PAL.grassLight,   'Plaza / Arboleda',        1, 2]
  ];
  g.font = `700 ${Math.max(9, Math.round(0.65 * m.s))}px Consolas, monospace`;
  for (const [col, txt, cIdx, rIdx] of items) {
    const ix = lgX + 0.9 + cIdx * 11.9;
    const iz = lgZ + 3.2 + rIdx * 2.0;
    g.fillStyle = col;
    g.fillRect(m.x(ix), m.z(iz - 0.55), m.w(1.4), m.h(1.1));
    g.strokeStyle = '#ffffff'; g.lineWidth = 1;
    g.strokeRect(m.x(ix), m.z(iz - 0.55), m.w(1.4), m.h(1.1));
    g.fillStyle = '#e8f1fa';
    g.fillText(txt, m.x(ix + 1.9), m.z(iz));
  }

  /* Cotas Manzana Oeste */
  drawCotaLine(g, m, 320.2, -176.8, 385.5, -176.8, '66.3 m ANCHO', '#fff5b0', -2);
  drawCotaLine(g, m, 321.0, -214.0, 321.0, -176.2, '38.3 m', '#fff5b0', 14);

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
  const tex = markShared(new THREE.CanvasTexture(cv));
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
