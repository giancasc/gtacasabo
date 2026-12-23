/* ===== src/terminalCerroComplex.js — Complejo 3D real: Terminal del Cerro, Isla Norte, Peatonal, Hospital del Cerro y Comercios =====
 * Construye en 3D fiel a los planos de los 4 sectores:
 *  - Sector 1: Isla Norte (Playa de espera 13 dársenas 45°, garita, despacho, palmeras, faroles)
 *  - Sector 2: Manzana Este (Cubierta azul STM en L, espacio libre, patio elevado +1.2 m amurallado, mural, 4 gradas, escalera con pasamanos)
 *  - Sector 3: Manzana Oeste (Hospital del Cerro 3 pisos + emergencia + cruz azotea + estacionamiento, Pasaje Peatonal, Tienda de Ropa, Mini Súper)
 *  - Sector 4: Peatonal Terminal sobre base_1 (canteros, árboles/jacarandás, bancos, faroles, bicicletero)
 */
import { disposeObj } from './graphics.js';
import { GameState } from './state.js';

const COMPLEX_GROUP_NAME = 'terminalCerroComplex3D';

/* Paleta arquitectónica coherente con los planos */
const PAL = {
  grassBg: '#3c6e3b',
  grassLight: '#497f44',
  concrete: '#c6cbd1',
  concreteLight: '#d8dce0',
  concreteDark: '#9ea6b0',
  paverWarm: '#d5cbb9',
  paverAlt: '#c6bba7',
  paverEdge: '#8d8373',
  asphalt: '#343a42',
  stmBlue: '#0b66c3',
  stmBlueDark: '#074587',
  stmBlueLight: '#288ae8',
  yellow: '#f2c037',
  wood: '#8f603a',
  woodDark: '#59391f'
};

/* Estado de física, superficies transitables y brillo nocturno */
let _active = false;
let _baseY = 1.31;
let _getTerrainH = null;
let _colliders3D = [];   // [minX, minZ, maxX, maxZ, minY, maxY] en coordenadas del mundo
let _obbColliders = [];  // { cx, cz, hx, hz, cos, sin, minY, maxY } para muros inclinados
let _emissiveMats = [];  // { mat, baseIntensity, kind }
let _patioGeom = null;

/* ============================================================================
 * 1. UTILIDADES DE CANVAS 2D PARA PAVIMENTOS Y TEXTURAS PROCEDURALES
 * ============================================================================ */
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

function drawFlowArrow(g, m, wx0, wz0, wx1, wz1, color = PAL.yellow, widthM = 0.42, headM = 1.35) {
  const x0 = m.x(wx0), y0 = m.z(wz0), x1 = m.x(wx1), y1 = m.z(wz1);
  const dx = x1 - x0, dy = y1 - y0;
  const len = Math.hypot(dx, dy);
  if (len < 4) return;
  const ux = dx / len, uy = dy / len;
  const hl = Math.min(headM * m.s, len * 0.45);
  const hw = hl * 0.65;
  g.save();
  g.strokeStyle = color;
  g.lineWidth = Math.max(2, widthM * m.s);
  g.lineCap = 'round';
  g.beginPath();
  g.moveTo(x0, y0);
  g.lineTo(x1 - ux * hl * 0.7, y1 - uy * hl * 0.7);
  g.stroke();
  g.fillStyle = color;
  g.beginPath();
  g.moveTo(x1, y1);
  g.lineTo(x1 - ux * hl - uy * hw, y1 - uy * hl + ux * hw);
  g.lineTo(x1 - ux * hl + uy * hw, y1 - uy * hl - ux * hw);
  g.closePath();
  g.fill();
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

/* Recorte SDF exacto contra calzadas y veredas para no pisar asfalto */
function clipCanvasWithRoadSdf(ctx, m, queryRoad, sidewalkW, opts = {}) {
  const w = m.width, h = m.height;
  const padM = opts.insetM != null ? opts.insetM : 0.14;
  const excludeFn = opts.excludeFn || null;
  const rimCol = opts.rimColor || [205, 210, 216];
  const rimOuterM = padM + (opts.rimWidthM != null ? opts.rimWidthM : 0.28);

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
      } else if (d < padM + 0.20) {
        const k = (d - padM) / 0.20;
        data[idx] = rimCol[0];
        data[idx + 1] = rimCol[1];
        data[idx + 2] = rimCol[2];
        data[idx + 3] = Math.round(a0 * k);
      } else if (d < rimOuterM) {
        data[idx] = Math.round(data[idx] * 0.45 + rimCol[0] * 0.55);
        data[idx + 1] = Math.round(data[idx + 1] * 0.45 + rimCol[1] * 0.55);
        data[idx + 2] = Math.round(data[idx + 2] * 0.45 + rimCol[2] * 0.55);
      }
    }
  }
  ctx.putImageData(img, 0, 0);
}

function makeTextureFromCanvas(cv, repeatX = 1, repeatY = 1) {
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  if (repeatX !== 1 || repeatY !== 1) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
  }
  tex.needsUpdate = true;
  return tex;
}

/* ============================================================================
 * 2. PAVIMENTOS LIMPIOS Y REALISTAS (SIN RÓTULOS NI COTAS DE PLANO 2D)
 * ============================================================================ */
function createIslaNorteGround(queryRoad, sidewalkW) {
  const minX = 403, maxX = 505, minZ = -268.2, maxZ = -250.3;
  const W = 1280, H = 256;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const g = cv.getContext('2d');
  const m = makeMapper(minX, maxX, minZ, maxZ, W, H);

  g.fillStyle = PAL.grassBg;
  g.fillRect(0, 0, W, H);

  /* Núcleo de hormigón de espera */
  drawPaverPattern(g, m, 416.2, -267.8, 493.8, -250.5, 4.0, '#b9c0c8', '#9ea6b0');

  /* Franjas asfaltadas de circulación Norte y Sur */
  g.fillStyle = '#3f4752';
  g.fillRect(m.x(415.0), m.z(-268.2), m.w(80.0), m.h(4.2));
  g.fillRect(m.x(415.0), m.z(-254.3), m.w(80.0), m.h(4.2));

  /* Cordones amarillos de seguridad */
  g.fillStyle = PAL.yellow;
  g.fillRect(m.x(416.2), m.z(-264.25), m.w(77.6), Math.max(2, 0.25 * m.s));
  g.fillRect(m.x(416.2), m.z(-254.45), m.w(77.6), Math.max(2, 0.25 * m.s));

  /* 13 dársenas diagonales a 45° */
  const bayAngle = Math.PI / 4;
  for (let i = 0; i < 13; i++) {
    const cx = 423.0 + i * 5.4;
    const cz = -259.25;
    const L = 10.6 * m.s;
    const B = 3.2 * m.s;
    g.save();
    g.translate(m.x(cx), m.z(cz));
    g.rotate(bayAngle);
    g.fillStyle = 'rgba(20, 30, 42, 0.14)';
    g.fillRect(-L * 0.5, -B * 0.5, L, B);
    g.strokeStyle = 'rgba(245, 248, 252, 0.92)';
    g.lineWidth = Math.max(1.8, 0.16 * m.s);
    g.strokeRect(-L * 0.5, -B * 0.5, L, B);
    g.fillStyle = 'rgba(255, 255, 255, 0.72)';
    g.font = `900 ${Math.max(10, Math.round(0.9 * m.s))}px Consolas, monospace`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('E' + (i + 1), -L * 0.24, 0);
    g.restore();
  }

  /* Isletas verdes Oeste y Este */
  g.fillStyle = PAL.grassLight;
  g.fillRect(m.x(403), m.z(-268.2), m.w(13.2), m.h(18.0));
  g.fillRect(m.x(493.8), m.z(-268.2), m.w(11.5), m.h(18.0));

  /* Flechas de tránsito pintadas en asfalto */
  drawFlowArrow(g, m, 421.0, -265.9, 432.0, -265.9, 'rgba(242,192,55,0.9)', 0.34, 1.15);
  drawFlowArrow(g, m, 452.0, -265.9, 463.0, -265.9, 'rgba(242,192,55,0.9)', 0.34, 1.15);
  drawFlowArrow(g, m, 478.0, -265.9, 489.0, -265.9, 'rgba(242,192,55,0.9)', 0.34, 1.15);
  drawFlowArrow(g, m, 427.5, -252.8, 439.5, -252.8, 'rgba(245,248,252,0.85)', 0.32, 1.1);
  drawFlowArrow(g, m, 478.0, -252.8, 490.0, -252.8, 'rgba(245,248,252,0.85)', 0.32, 1.1);

  clipCanvasWithRoadSdf(g, m, queryRoad, sidewalkW, { insetM: 0.14, rimWidthM: 0.28 });
  return { cv, minX, maxX, minZ, maxZ };
}

function eastCurbXAt(wz) {
  if (wz >= -182) return 483.1;
  const t = Math.max(0, Math.min(1, (-182 - wz) / (226.43 - 182)));
  return 483.1 + t * 11.4;
}

function createManzanaEsteGround(queryRoad, sidewalkW) {
  const minX = 414.0, maxX = 496.5, minZ = -233.6, maxZ = -175.4;
  const W = 1024, H = 768;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const g = cv.getContext('2d');
  const m = makeMapper(minX, maxX, minZ, maxZ, W, H);

  /* Pavimento general de hormigón pulido y baldosones en toda la manzana (bajo cubierta + Espacio Libre en L) */
  drawPaverPattern(g, m, minX, minZ, maxX, maxZ, 2.5, '#d4d9df', '#bcc3cc');

  /* Andén bajo la cubierta azul (hormigón más claro con borde amarillo de seguridad hacia calle_nueva) */
  const roofSouthZ = -219.5;
  const roofDepthE = 13.8;
  const eastRoofWestX = wz => eastCurbXAt(wz) - roofDepthE;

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
  g.fillStyle = '#dde2e7';
  g.fill();
  g.strokeStyle = '#9aa3ad';
  g.lineWidth = Math.max(1.5, 0.14 * m.s);
  g.stroke();

  /* Franja podotáctil amarilla paralela al cordón de ómnibus */
  g.strokeStyle = PAL.yellow;
  g.lineWidth = Math.max(3.0, 0.32 * m.s);
  g.beginPath();
  g.moveTo(m.x(414.0), m.z(-232.2));
  g.lineTo(m.x(488.5), m.z(-232.2));
  g.moveTo(m.x(eastCurbXAt(-225.0) - 0.9), m.z(-225.0));
  g.lineTo(m.x(eastCurbXAt(-182.0) - 0.9), m.z(-182.0));
  g.lineTo(m.x(eastCurbXAt(-175.0) - 0.9), m.z(-175.0));
  g.stroke();
  g.restore();

  clipCanvasWithRoadSdf(g, m, queryRoad, sidewalkW, {
    insetM: 0.14,
    rimWidthM: 0.28,
    excludeFn: (wx) => wx - 414.0
  });
  return { cv, minX, maxX, minZ, maxZ };
}

function createManzanaOesteGround(queryRoad, sidewalkW) {
  const minX = 319.2, maxX = 386.2, minZ = -256.0, maxZ = -175.4;
  const W = 960, H = 1152;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const g = cv.getContext('2d');
  const m = makeMapper(minX, maxX, minZ, maxZ, W, H);

  g.fillStyle = PAL.grassLight;
  g.fillRect(0, 0, W, H);

  const hospX0 = 320.0, hospX1 = 358.0;
  const passX0 = 358.0, passX1 = 362.0;
  const shopX0 = 362.0, shopX1 = 386.0;

  /* 1A. Estacionamiento Hospital (Norte: 8 plazas H1..H8) */
  g.fillStyle = PAL.asphalt;
  g.fillRect(m.x(hospX0), m.z(-255.0), m.w(hospX1 - hospX0), m.h(19.5));
  for (let i = 0; i < 8; i++) {
    const px = 326.8 + i * 3.7;
    const pz = -245.5;
    g.strokeStyle = 'rgba(240,245,250,0.88)';
    g.lineWidth = Math.max(1.3, 0.12 * m.s);
    g.strokeRect(m.x(px - 1.55), m.z(pz - 2.6), m.w(3.1), m.h(5.2));
    g.fillStyle = 'rgba(255,255,255,0.68)';
    g.font = `800 ${Math.max(8, Math.round(0.66 * m.s))}px Consolas, monospace`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('H' + (i + 1), m.x(px), m.z(pz - 1.55));
  }
  drawFlowArrow(g, m, 321.5, -238.8, 330.0, -238.8, 'rgba(242,192,55,0.9)', 0.30, 1.0);
  drawFlowArrow(g, m, 353.0, -238.8, 344.5, -238.8, 'rgba(255,255,255,0.8)', 0.26, 0.95);

  /* Franja verde divisoria */
  g.fillStyle = PAL.grassBg;
  g.fillRect(m.x(hospX0), m.z(-235.8), m.w(hospX1 - hospX0), m.h(2.2));

  /* 1B. Explanada Sur de acceso principal al Hospital */
  drawPaverPattern(g, m, hospX0, -184.5, hospX1, -175.4, 2.0, PAL.paverWarm, PAL.paverAlt);
  drawZebraStrip(g, m, 344.7, -176.8, 5.2, 1.8, 0);

  /* 1C. Bahía de Emergencia / Ambulancias (Oeste) */
  g.fillStyle = PAL.asphalt;
  g.fillRect(m.x(hospX0), m.z(-233.6), m.w(8.2), m.h(49.1));
  g.fillStyle = '#c62828';
  g.fillRect(m.x(hospX0 + 7.6), m.z(-225.5), m.w(0.8), m.h(26.0));
  for (let ai = 0; ai < 2; ai++) {
    const az = -219.5 + ai * 12.5;
    g.strokeStyle = '#ff6b6b';
    g.lineWidth = Math.max(1.8, 0.16 * m.s);
    g.strokeRect(m.x(hospX0 + 1.4), m.z(az - 4.8), m.w(4.2), m.h(9.6));
    g.fillStyle = '#ffcccc';
    g.font = `900 ${Math.max(8, Math.round(0.60 * m.s))}px Consolas, monospace`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('AMB ' + (ai + 1), m.x(hospX0 + 3.5), m.z(az));
  }
  drawFlowArrow(g, m, 323.6, -231.5, 323.6, -226.0, '#ff7878', 0.30, 1.0);
  drawFlowArrow(g, m, 323.6, -193.5, 323.6, -187.5, '#ff7878', 0.30, 1.0);

  /* 2. Pasaje Peatonal entre Hospital y Comercios (4.0 m) */
  drawPaverPattern(g, m, passX0, -255.0, passX1, -175.4, 1.5, PAL.paverWarm, PAL.paverAlt);
  g.strokeStyle = PAL.paverEdge;
  g.lineWidth = 1.6;
  g.beginPath();
  g.moveTo(m.x(passX0), m.z(-255.0)); g.lineTo(m.x(passX0), m.z(-175.4));
  g.moveTo(m.x(passX1), m.z(-255.0)); g.lineTo(m.x(passX1), m.z(-175.4));
  g.stroke();

  /* 3. Base de vereda de los comercios y explanada Sur del Mini Súper */
  drawPaverPattern(g, m, shopX0, -255.0, shopX1, -175.4, 1.8, PAL.paverWarm, PAL.paverAlt);
  drawZebraStrip(g, m, 374.0, -176.4, 5.4, 1.6, 0);
  drawZebraStrip(g, m, 384.6, -194.5, 4.4, 2.0, Math.PI / 2);

  clipCanvasWithRoadSdf(g, m, queryRoad, sidewalkW, {
    insetM: 0.14,
    rimWidthM: 0.28,
    excludeFn: (wx) => 386.0 - wx
  });
  return { cv, minX, maxX, minZ, maxZ };
}

function createPeatonalGround(queryRoad, sidewalkW) {
  const minX = 386.0, maxX = 414.0, minZ = -241.0, maxZ = -173.0;
  const W = 512, H = 1280;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const g = cv.getContext('2d');
  const m = makeMapper(minX, maxX, minZ, maxZ, W, H);

  drawPaverPattern(g, m, minX, minZ, maxX, maxZ, 2.0, PAL.paverWarm, PAL.paverAlt);
  drawPaverPattern(g, m, 395.0, minZ, 405.0, maxZ, 1.0, '#e3ddd0', '#cbc3b4');

  g.strokeStyle = PAL.paverEdge;
  g.lineWidth = Math.max(2.2, 0.22 * m.s);
  g.beginPath();
  g.moveTo(m.x(395.0), 0); g.lineTo(m.x(395.0), H);
  g.moveTo(m.x(405.0), 0); g.lineTo(m.x(405.0), H);
  g.stroke();

  /* Franja podotáctil amarilla central */
  g.fillStyle = PAL.yellow;
  g.fillRect(m.x(399.7), m.z(-235.0), m.w(0.6), m.h(58.0));

  /* Sendas transversales */
  for (const cz of [-229.8, -207.8, -194.5]) {
    drawPaverPattern(g, m, minX, cz - 2.3, maxX, cz + 2.3, 1.2, '#ebe6da', '#cec6b7');
  }

  /* Sendas peatonales Norte y Sur */
  drawZebraStrip(g, m, 400.0, -177.0, 8.6, 2.2, 0);
  drawZebraStrip(g, m, 400.0, -233.6, 8.6, 2.2, 0);

  clipCanvasWithRoadSdf(g, m, queryRoad, sidewalkW, { insetM: 0.12, rimWidthM: 0.24 });
  return { cv, minX, maxX, minZ, maxZ };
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

/* ============================================================================
 * 3. TEXTURAS ARQUITECTÓNICAS PROCEDURALES (FACHADAS, MURAL, CARTELES, CRUZ)
 * ============================================================================ */
function makeSignTexture(title, subtitle, bg, fg, accent, w = 1024, h = 256) {
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  const g = cv.getContext('2d');
  g.fillStyle = bg;
  g.fillRect(0, 0, w, h);
  /* Borde superior e inferior de acento */
  g.fillStyle = accent;
  g.fillRect(0, 0, w, Math.round(h * 0.08));
  g.fillRect(0, Math.round(h * 0.92), w, Math.round(h * 0.08));

  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = fg;
  const fs1 = subtitle ? Math.round(h * 0.36) : Math.round(h * 0.48);
  g.font = `900 ${fs1}px "Segoe UI", Arial, sans-serif`;
  g.fillText(title, w * 0.5, subtitle ? h * 0.40 : h * 0.52);

  if (subtitle) {
    g.fillStyle = accent;
    g.font = `700 ${Math.round(h * 0.20)}px Consolas, monospace`;
    g.fillText(subtitle, w * 0.5, h * 0.74);
  }
  return makeTextureFromCanvas(cv);
}

function makeHospitalFacadeTexture(isEmissive = false) {
  const cv = document.createElement('canvas');
  cv.width = 512; cv.height = 512;
  const g = cv.getContext('2d');
  if (isEmissive) {
    g.fillStyle = '#000000';
    g.fillRect(0, 0, 512, 512);
  } else {
    g.fillStyle = '#edf3f9';
    g.fillRect(0, 0, 512, 512);
    /* Juntas de paneles premoldeados */
    g.strokeStyle = '#cfdbe6';
    g.lineWidth = 2;
    for (let y = 0; y <= 512; y += 64) {
      g.beginPath(); g.moveTo(0, y); g.lineTo(512, y); g.stroke();
    }
    /* Bandas horizontales de antepecho azul pizarra */
    g.fillStyle = '#334d68';
    for (const fy of [0, 170, 340]) {
      g.fillRect(0, fy, 512, 22);
    }
  }
  /* 3 pisos de ventanales corridos */
  const floors = [42, 212, 382];
  for (let fi = 0; fi < floors.length; fi++) {
    const wy = floors[fi];
    for (let ci = 0; ci < 4; ci++) {
      const wx = 18 + ci * 124;
      const ww = 96, wh = 94;
      if (isEmissive) {
        /* Algunas habitaciones encendidas de noche (luz cálida clínica / blanca) */
        const lit = ((fi * 7 + ci * 3) % 5) !== 0;
        if (lit) {
          g.fillStyle = (fi + ci) % 2 === 0 ? '#e3f2ff' : '#fff0cc';
          g.fillRect(wx + 4, wy + 4, ww - 8, wh - 8);
        }
      } else {
        g.fillStyle = '#1f364d';
        g.fillRect(wx, wy, ww, wh);
        const grad = g.createLinearGradient(wx, wy, wx + ww, wy + wh);
        grad.addColorStop(0, '#5a8ab5');
        grad.addColorStop(0.5, '#355a7d');
        grad.addColorStop(1, '#20384f');
        g.fillStyle = grad;
        g.fillRect(wx + 4, wy + 4, ww - 8, wh - 8);
        /* Parteluces verticales de aluminio */
        g.fillStyle = '#c4d2df';
        g.fillRect(wx + ww * 0.5 - 2, wy + 4, 4, wh - 8);
        g.fillRect(wx, wy + wh - 6, ww, 6);
      }
    }
  }
  return makeTextureFromCanvas(cv, 3, 1);
}

function makeHospitalRoofCrossTexture() {
  const cv = document.createElement('canvas');
  cv.width = 512; cv.height = 512;
  const g = cv.getContext('2d');
  g.clearRect(0, 0, 512, 512);
  g.fillStyle = '#ffffff';
  g.strokeStyle = '#c62828';
  g.lineWidth = 22;
  g.beginPath();
  g.arc(256, 256, 236, 0, Math.PI * 2);
  g.fill();
  g.stroke();
  g.fillStyle = '#d32f2f';
  g.fillRect(256 - 50, 256 - 154, 100, 308);
  g.fillRect(256 - 154, 256 - 50, 308, 100);
  return makeTextureFromCanvas(cv);
}

function makeMuralTexture() {
  const cv = document.createElement('canvas');
  cv.width = 1024; cv.height = 256;
  const g = cv.getContext('2d');
  /* Cielo atardecer sobre el Cerro de Montevideo */
  const bg = g.createLinearGradient(0, 0, 1024, 0);
  bg.addColorStop(0.0, '#146bc7');
  bg.addColorStop(0.18, '#2da0e8');
  bg.addColorStop(0.36, '#f2c037');
  bg.addColorStop(0.54, '#e05336');
  bg.addColorStop(0.72, '#8e3b8a');
  bg.addColorStop(0.88, '#1b8a5a');
  bg.addColorStop(1.0, '#146bc7');
  g.fillStyle = bg;
  g.fillRect(0, 0, 1024, 256);

  /* Ondas geométricas abstractas estilo mural barrial uruguayo */
  const colors = ['#f2c037', '#ffffff', '#10345c', '#d94e34', '#3f8f46', '#72c5ff', '#f2b705'];
  for (let i = 0; i < 12; i++) {
    g.fillStyle = colors[i % colors.length];
    g.globalAlpha = 0.72;
    g.beginPath();
    const x0 = i * 92 - 20;
    g.moveTo(x0, 256);
    g.quadraticCurveTo(x0 + 46, 50 + (i % 3) * 48, x0 + 110, 256);
    g.closePath();
    g.fill();
  }
  g.globalAlpha = 1;

  /* Silueta estilizada del Cerro + Fortaleza + Sol de Mayo */
  g.fillStyle = '#f8d247';
  g.beginPath();
  g.arc(512, 84, 38, 0, Math.PI * 2);
  g.fill();
  for (let r = 0; r < 12; r++) {
    const a = (r / 12) * Math.PI * 2;
    g.strokeStyle = '#fff0a6';
    g.lineWidth = 4;
    g.beginPath();
    g.moveTo(512 + Math.cos(a) * 44, 84 + Math.sin(a) * 44);
    g.lineTo(512 + Math.cos(a) * 62, 84 + Math.sin(a) * 62);
    g.stroke();
  }
  g.fillStyle = '#1b3a2c';
  g.beginPath();
  g.moveTo(260, 256);
  g.quadraticCurveTo(512, 95, 764, 256);
  g.closePath();
  g.fill();
  /* Fortaleza en la cima */
  g.fillStyle = '#e8dfd1';
  g.fillRect(486, 152, 52, 22);
  g.fillRect(505, 136, 14, 18);

  /* Olas de la bahía abajo */
  g.fillStyle = '#0b5ca8';
  g.beginPath();
  g.moveTo(0, 224);
  for (let x = 0; x <= 1024; x += 64) {
    g.quadraticCurveTo(x + 32, 206, x + 64, 224);
  }
  g.lineTo(1024, 256);
  g.lineTo(0, 256);
  g.closePath();
  g.fill();

  /* Tipografía mural "CERRO · MONTEVIDEO" */
  g.font = '900 44px "Segoe UI", Arial, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineWidth = 7;
  g.strokeStyle = '#102030';
  g.strokeText('BARRIO DEL CERRO', 210, 92);
  g.fillStyle = '#ffffff';
  g.fillText('BARRIO DEL CERRO', 210, 92);

  g.strokeText('TERMINAL STM', 820, 92);
  g.fillStyle = '#fff5b0';
  g.fillText('TERMINAL STM', 820, 92);

  return makeTextureFromCanvas(cv);
}

function makeShopfrontTexture(kind, isEmissive = false) {
  const cv = document.createElement('canvas');
  cv.width = 512; cv.height = 256;
  const g = cv.getContext('2d');
  if (isEmissive) {
    g.fillStyle = '#000000';
    g.fillRect(0, 0, 512, 256);
  } else {
    g.fillStyle = kind === 'ropa' ? '#f3edf8' : '#eef7ef';
    g.fillRect(0, 0, 512, 256);
  }

  /* 3 grandes vidrieras iluminadas */
  for (let i = 0; i < 3; i++) {
    const x = 18 + i * 164;
    const w = 148, h = 186, y = 44;
    if (isEmissive) {
      g.fillStyle = kind === 'ropa' ? '#ffe8d6' : '#e8fff0';
      g.fillRect(x + 6, y + 6, w - 12, h - 12);
    } else {
      g.fillStyle = '#252b34';
      g.fillRect(x, y, w, h);
      const grad = g.createLinearGradient(x, y, x, y + h);
      if (kind === 'ropa') {
        grad.addColorStop(0, '#5a327c');
        grad.addColorStop(0.55, '#d4b8e8');
        grad.addColorStop(1, '#4c385e');
      } else {
        grad.addColorStop(0, '#1f5e34');
        grad.addColorStop(0.55, '#a8deb0');
        grad.addColorStop(1, '#2d4736');
      }
      g.fillStyle = grad;
      g.fillRect(x + 6, y + 6, w - 12, h - 12);

      if (kind === 'ropa') {
        /* Siluetas de maniquíes y percheros */
        g.fillStyle = 'rgba(28, 18, 38, 0.55)';
        for (const mx of [x + 42, x + 104]) {
          g.beginPath(); g.arc(mx, y + 62, 11, 0, Math.PI * 2); g.fill();
          g.fillRect(mx - 12, y + 76, 24, 54);
          g.fillRect(mx - 8, y + 130, 16, 40);
        }
      } else {
        /* Góndolas coloridas del Mini Súper */
        const shelfCols = ['#e05336', '#f2c037', '#2da0e8', '#49a854'];
        for (let r = 0; r < 4; r++) {
          g.fillStyle = shelfCols[r];
          g.fillRect(x + 14, y + 28 + r * 36, w - 28, 18);
          g.fillStyle = '#ffffff';
          g.fillRect(x + 14, y + 46 + r * 36, w - 28, 4);
        }
      }
    }
  }
  return makeTextureFromCanvas(cv);
}

function makeCorrugatedRoofTexture() {
  const cv = document.createElement('canvas');
  cv.width = 256; cv.height = 256;
  const g = cv.getContext('2d');
  g.fillStyle = PAL.stmBlue;
  g.fillRect(0, 0, 256, 256);
  for (let x = 0; x < 256; x += 16) {
    g.fillStyle = 'rgba(255,255,255,0.14)';
    g.fillRect(x, 0, 4, 256);
    g.fillStyle = 'rgba(4,24,52,0.22)';
    g.fillRect(x + 8, 0, 4, 256);
  }
  return makeTextureFromCanvas(cv, 10, 4);
}

/* ============================================================================
 * 4. HELPERS DE CONSTRUCCIÓN 3D Y REGISTRO DE COLISIONES
 * ============================================================================ */
function regAabb(minX, minZ, maxX, maxZ, minY, maxY) {
  _colliders3D.push([
    Math.min(minX, maxX), Math.min(minZ, maxZ),
    Math.max(minX, maxX), Math.max(minZ, maxZ),
    minY, maxY
  ]);
}

function regObb(cx, cz, hx, hz, rotY, minY, maxY) {
  _obbColliders.push({
    cx, cz, hx, hz,
    cos: Math.cos(-rotY),
    sin: Math.sin(-rotY),
    minY, maxY
  });
}

function regEmissive(mat, baseIntensity, kind = 'sign') {
  _emissiveMats.push({ mat, baseIntensity, kind });
  return mat;
}

function addBox(parent, x, y, z, sx, sy, sz, mat, opts = {}) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), mat);
  m.position.set(x, y, z);
  if (opts.rotY) m.rotation.y = opts.rotY;
  if (opts.rotX) m.rotation.x = opts.rotX;
  if (opts.rotZ) m.rotation.z = opts.rotZ;
  m.castShadow = opts.castShadow !== false;
  m.receiveShadow = opts.receiveShadow !== false;
  parent.add(m);
  if (opts.collide) {
    if (opts.rotY) {
      regObb(x, z, sx * 0.5, sz * 0.5, opts.rotY, y - sy * 0.5, y + sy * 0.5);
    } else {
      regAabb(x - sx * 0.5, z - sz * 0.5, x + sx * 0.5, z + sz * 0.5, y - sy * 0.5, y + sy * 0.5);
    }
  }
  return m;
}

function buildTree3D(parent, wx, wy, wz, kind = 'broad', scale = 1.0, mats) {
  const tg = new THREE.Group();
  tg.position.set(wx, wy, wz);
  if (kind === 'palm') {
    const trunkH = 5.6 * scale;
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.16 * scale, 0.28 * scale, trunkH, 7), mats.trunk);
    trunk.position.y = trunkH * 0.5;
    trunk.castShadow = true;
    tg.add(trunk);
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2;
      const frond = new THREE.Mesh(new THREE.ConeGeometry(0.55 * scale, 2.5 * scale, 5), mats.palm);
      frond.position.set(Math.cos(a) * 1.15 * scale, trunkH - 0.1, Math.sin(a) * 1.15 * scale);
      frond.rotation.z = -Math.cos(a) * 1.15;
      frond.rotation.x = Math.sin(a) * 1.15;
      frond.castShadow = true;
      tg.add(frond);
    }
    regAabb(wx - 0.35, wz - 0.35, wx + 0.35, wz + 0.35, wy, wy + trunkH);
  } else {
    const trunkH = 2.4 * scale;
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.20 * scale, 0.30 * scale, trunkH, 7), mats.trunk);
    trunk.position.y = trunkH * 0.5;
    trunk.castShadow = true;
    tg.add(trunk);
    const leafMat = kind === 'jacaranda' ? mats.jacaranda : mats.foliage;
    const c1 = new THREE.Mesh(new THREE.DodecahedronGeometry(1.75 * scale, 1), leafMat);
    c1.position.set(0, trunkH + 1.35 * scale, 0);
    c1.scale.set(1.15, 0.85, 1.15);
    c1.castShadow = true;
    tg.add(c1);
    const c2 = new THREE.Mesh(new THREE.DodecahedronGeometry(1.25 * scale, 1), leafMat);
    c2.position.set(0.65 * scale, trunkH + 1.85 * scale, -0.45 * scale);
    c2.castShadow = true;
    tg.add(c2);
    regAabb(wx - 0.38, wz - 0.38, wx + 0.38, wz + 0.38, wy, wy + trunkH + 1.2);
  }
  parent.add(tg);
}

function buildBench3D(parent, wx, wy, wz, rotY, mats) {
  const bg = new THREE.Group();
  bg.position.set(wx, wy, wz);
  bg.rotation.y = rotY;
  /* Asiento y respaldo de madera */
  addBox(bg, 0, 0.46, 0, 2.2, 0.08, 0.52, mats.wood, { castShadow: true });
  addBox(bg, 0, 0.82, -0.22, 2.2, 0.36, 0.07, mats.wood, { castShadow: true });
  /* Patas metálicas */
  addBox(bg, -0.88, 0.23, 0, 0.08, 0.46, 0.48, mats.darkMetal, { castShadow: false });
  addBox(bg, 0.88, 0.23, 0, 0.08, 0.46, 0.48, mats.darkMetal, { castShadow: false });
  parent.add(bg);
}

function buildPedLamp3D(parent, wx, wy, wz, height, mats) {
  const lg = new THREE.Group();
  lg.position.set(wx, wy, wz);
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.10, height, 6), mats.darkMetal);
  pole.position.y = height * 0.5;
  pole.castShadow = true;
  lg.add(pole);
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.22, 0.14, 8), mats.darkMetal);
  cap.position.y = height + 0.16;
  lg.add(cap);
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.20, 8, 6), mats.lampGlow);
  bulb.position.y = height;
  lg.add(bulb);
  parent.add(lg);
  regAabb(wx - 0.18, wz - 0.18, wx + 0.18, wz + 0.18, wy, wy + height);
}

function buildGuardBooth3D(parent, cx, wy, cz, label, mats) {
  const w = 3.6, d = 2.8, h = 2.85;
  /* Base de hormigón */
  addBox(parent, cx, wy + 0.15, cz, w + 0.4, 0.30, d + 0.4, mats.concreteDark, { collide: false });
  /* Cuerpo inferior STM azul */
  addBox(parent, cx, wy + 0.85, cz, w, 1.10, d, mats.stmBlue, { collide: true });
  /* Banda vidriada panorámica */
  addBox(parent, cx, wy + 1.85, cz, w - 0.12, 0.96, d - 0.12, mats.glassWarm, { collide: false });
  /* Pilares esquineros blancos */
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      addBox(parent, cx + sx * (w * 0.48), wy + 1.85, cz + sz * (d * 0.48), 0.18, 1.0, 0.18, mats.whiteWall, { castShadow: false });
    }
  }
  /* Techo volado STM con franja blanca */
  addBox(parent, cx, wy + 2.55, cz, w + 0.7, 0.32, d + 0.7, mats.stmBlueDark, { collide: false });
  addBox(parent, cx, wy + 2.75, cz, w + 0.5, 0.12, d + 0.5, mats.whiteWall, { castShadow: false });

  /* Cartel luminoso */
  const sTex = makeSignTexture(label, 'STM CERRO', '#074587', '#ffffff', '#f2c037', 512, 128);
  const sMat = regEmissive(new THREE.MeshLambertMaterial({
    map: sTex, emissive: new THREE.Color(0xffffff), emissiveMap: sTex, emissiveIntensity: 0.45
  }), 0.45, 'sign');
  addBox(parent, cx, wy + 2.56, cz + d * 0.5 + 0.37, 2.4, 0.36, 0.06, sMat, { castShadow: false });
  addBox(parent, cx, wy + 2.56, cz - d * 0.5 - 0.37, 2.4, 0.36, 0.06, sMat, { castShadow: false });
}

/* ============================================================================
 * 5. CONSTRUCCIÓN DE LOS 4 SECTORES 3D
 * ============================================================================ */
function buildSector1IslaNorte(grp, getTerrainHeight, mats) {
  const y0 = getTerrainHeight(455, -259);
  /* Garita Oeste y Despacho Este */
  buildGuardBooth3D(grp, 412.6, getTerrainHeight(412.6, -259.4), -259.4, 'GARITA', mats);
  buildGuardBooth3D(grp, 497.0, getTerrainHeight(497.0, -259.4), -259.4, 'DESPACHO', mats);

  /* Topes amarillos 3D en las 13 dársenas diagonales */
  const bayAngle = Math.PI / 4;
  for (let i = 0; i < 13; i++) {
    const cx = 423.0 + i * 5.4;
    const cz = -259.25;
    const by = getTerrainHeight(cx, cz);
    const fx = cx + Math.cos(bayAngle) * 4.85;
    const fz = cz + Math.sin(bayAngle) * 4.85;
    addBox(grp, fx, by + 0.14, fz, 0.34, 0.16, 2.4, mats.yellow, { rotY: -bayAngle, castShadow: false });
  }

  /* Palmeras y árboles de las punteras */
  buildTree3D(grp, 408.8, getTerrainHeight(408.8, -255.8), -255.8, 'palm', 1.0, mats);
  buildTree3D(grp, 413.2, getTerrainHeight(413.2, -254.2), -254.2, 'palm', 0.88, mats);
  buildTree3D(grp, 496.6, getTerrainHeight(496.6, -254.6), -254.6, 'broad', 0.95, mats);
  buildTree3D(grp, 500.4, getTerrainHeight(500.4, -258.5), -258.5, 'palm', 0.92, mats);

  /* Faroles altos de la playa de ómnibus */
  for (const [lx, lz] of [[412.6, -262.8], [440.0, -263.8], [470.0, -263.8], [497.0, -263.2]]) {
    buildPedLamp3D(grp, lx, getTerrainHeight(lx, lz), lz, 6.0, mats);
  }
  return y0;
}

function buildSector2ManzanaEste(grp, getTerrainHeight, mats) {
  const baseY = getTerrainHeight(445, -205);
  const roofSouthZ = -219.5;
  const roofDepthE = 13.8;
  const eastRoofWestX = wz => eastCurbXAt(wz) - roofDepthE;

  /* --- 2A. CUBIERTA AZUL STM EN L (TECHO CORRUGADO + CENEFAS + COLUMNAS + LEDS + CARTELES) --- */
  const roofH = 5.65;
  const roofThick = 0.42;

  /* Polígono 2D exacto de la cubierta en L (en Shape XY -> rotado X +90° => (x, 0, y)) */
  const roofShape = new THREE.Shape();
  const rPts = [
    [414.2, -233.4],
    [494.6, -233.4],
    [494.6, -226.4],
    [483.1, -182.0],
    [483.1, -175.6],
    [eastRoofWestX(-175.6), -175.6],
    [eastRoofWestX(-182.0), -182.0],
    [eastRoofWestX(roofSouthZ), roofSouthZ],
    [414.2, roofSouthZ]
  ];
  roofShape.moveTo(rPts[0][0], rPts[0][1]);
  for (let i = 1; i < rPts.length; i++) roofShape.lineTo(rPts[i][0], rPts[i][1]);
  roofShape.closePath();

  const roofGeo = new THREE.ExtrudeGeometry(roofShape, { depth: roofThick, bevelEnabled: false });
  roofGeo.rotateX(Math.PI / 2);
  /* Ajustar UVs planas para la textura de chapa corrugada */
  const uv = roofGeo.attributes.uv;
  const pos = roofGeo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    uv.setXY(i, (pos.getX(i) - 414) * 0.08, (pos.getZ(i) + 234) * 0.08);
  }
  const roofMesh = new THREE.Mesh(roofGeo, [mats.stmRoofTop, mats.stmBlueDark]);
  roofMesh.position.y = baseY + roofH + roofThick;
  roofMesh.castShadow = true;
  roofMesh.receiveShadow = true;
  grp.add(roofMesh);

  /* Cenefa perimetral blanca/azul claro bajo la cubierta */
  const fasciaGeo = new THREE.ExtrudeGeometry(roofShape, { depth: 0.24, bevelEnabled: false });
  fasciaGeo.rotateX(Math.PI / 2);
  const fasciaMesh = new THREE.Mesh(fasciaGeo, mats.stmBlueLight);
  fasciaMesh.position.y = baseY + roofH + 0.02;
  grp.add(fasciaMesh);

  /* Columnas metálicas del Ala Norte (2 filas espaciadas para circulación libre) */
  for (let cx = 417.5; cx <= 485.0; cx += 9.5) {
    for (const cz of [-231.0, -221.6]) {
      const cy = getTerrainHeight(cx, cz);
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.28, roofH, 8), mats.darkMetal);
      col.position.set(cx, cy + roofH * 0.5, cz);
      col.castShadow = true;
      grp.add(col);
      /* Base protectora amarilla */
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.42, 0.65, 8), mats.yellow);
      base.position.set(cx, cy + 0.32, cz);
      grp.add(base);
      regAabb(cx - 0.38, cz - 0.38, cx + 0.38, cz + 0.38, cy, cy + roofH);
    }
    /* Tira LED bajo techo Ala Norte */
    addBox(grp, cx + 4.0, baseY + roofH - 0.22, -226.4, 6.2, 0.10, 0.34, mats.ledStrip, { castShadow: false });
  }

  /* Columnas metálicas del Ala Este (siguiendo el ángulo de calle_nueva) */
  for (let cz = -214.0; cz <= -178.0; cz += 9.0) {
    const xOut = eastCurbXAt(cz) - 2.2;
    const xIn = eastRoofWestX(cz) + 2.0;
    for (const cx of [xOut, xIn]) {
      const cy = getTerrainHeight(cx, cz);
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.28, roofH, 8), mats.darkMetal);
      col.position.set(cx, cy + roofH * 0.5, cz);
      col.castShadow = true;
      grp.add(col);
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.42, 0.65, 8), mats.yellow);
      base.position.set(cx, cy + 0.32, cz);
      grp.add(base);
      regAabb(cx - 0.38, cz - 0.38, cx + 0.38, cz + 0.38, cy, cy + roofH);
    }
    /* Tira LED bajo techo Ala Este */
    const mx = (xOut + xIn) * 0.5;
    addBox(grp, mx, baseY + roofH - 0.22, cz, 0.34, 0.10, 5.8, mats.ledStrip, { castShadow: false });
  }

  /* Bancos y mamparas de espera bajo la cubierta STM */
  for (let bx = 422.0; bx <= 474.0; bx += 13.0) {
    buildBench3D(grp, bx, getTerrainHeight(bx, -224.2), -224.2, 0, mats);
  }
  for (let bz = -212.0; bz <= -184.0; bz += 12.0) {
    const bx = eastRoofWestX(bz) + 4.2;
    buildBench3D(grp, bx, getTerrainHeight(bx, bz), bz, -Math.PI / 2, mats);
  }

  /* Carteles luminosos principales "TERMINAL DEL CERRO · STM" en las cenefas */
  const termSignTex = makeSignTexture('TERMINAL DEL CERRO', 'SISTEMA DE TRANSPORTE METROPOLITANO · STM', '#074587', '#ffffff', '#72c5ff', 1024, 224);
  const termSignMat = regEmissive(new THREE.MeshLambertMaterial({
    map: termSignTex, emissive: new THREE.Color(0xffffff), emissiveMap: termSignTex, emissiveIntensity: 0.55
  }), 0.55, 'sign');
  /* Fachada Norte (mirando a calle_nueva e Isla Norte) */
  addBox(grp, 452.0, baseY + roofH + 0.55, -233.48, 22.0, 1.45, 0.14, termSignMat, { castShadow: false });
  /* Fachada interior Sur del Ala Norte (mirando al Espacio Libre) */
  addBox(grp, 448.0, baseY + roofH + 0.35, roofSouthZ + 0.08, 16.0, 1.15, 0.14, termSignMat, { castShadow: false });
  /* Fachada Este (alineada a calle_nueva) */
  const eastAng = Math.atan2(44.43, -11.91);
  const eMidX = eastCurbXAt(-202.0) + 0.08;
  addBox(grp, eMidX, baseY + roofH + 0.55, -202.0, 18.0, 1.35, 0.14, termSignMat, { rotY: -eastAng, castShadow: false });

  /* --- 2B. ZONA ALTA ELEVADA (+1.2 m), MUROS PERIMETRALES, MURAL, 4 GRADAS Y ESCALERA --- */
  const wallN = -208.5;
  const wallS = -176.3;
  const wallW = 414.55;
  const wallETopX = 452.5;
  const wallEBotX = 461.0;
  const elevH = 1.20;
  const wdx = wallEBotX - wallETopX;
  const wdz = wallS - wallN;
  const wLen = Math.hypot(wdx, wdz);
  const wTx = wdx / wLen, wTz = wdz / wLen;
  const wNx = wTz, wNz = -wTx; /* Normal exterior apuntando hacia +X (Espacio Libre) */
  const wallPt = (t, d = 0) => [
    wallETopX + t * wdx + d * wNx,
    wallN + t * wdz + d * wNz
  ];
  const wallAng = Math.atan2(wdz, wdx);
  const rotYWall = -wallAng;

  /* Guardar geometría del patio y escaleras para onSlab() */
  _patioGeom = {
    baseY, elevH, wallN, wallS, wallW, wallETopX, wallEBotX,
    wdx, wdz, wLen, wTx, wTz, wNx, wNz,
    seatT0: 0.05, seatT1: 0.74,
    stT0: 0.76, stT1: 0.93, stDepth: 4.6
  };

  /* Bloque sólido del patio elevado de césped (+1.2 m) */
  const patioShape = new THREE.Shape();
  patioShape.moveTo(wallW, wallN);
  patioShape.lineTo(wallETopX, wallN);
  patioShape.lineTo(wallEBotX, wallS);
  patioShape.lineTo(wallW, wallS);
  patioShape.closePath();
  const patioGeo = new THREE.ExtrudeGeometry(patioShape, { depth: elevH + 0.5, bevelEnabled: false });
  patioGeo.rotateX(Math.PI / 2);
  const patioMesh = new THREE.Mesh(patioGeo, [mats.grassPatio, mats.concreteWall]);
  patioMesh.position.y = baseY + elevH;
  patioMesh.receiveShadow = true;
  patioMesh.castShadow = true;
  grp.add(patioMesh);

  /* Helper para tramos de muro perimetral con remate superior claro */
  const wallTotalH = 2.25;
  const wallThick = 0.55;
  const addWallSegment = (x0, z0, x1, z1) => {
    const dx = x1 - x0, dz = z1 - z0;
    const len = Math.hypot(dx, dz);
    if (len < 0.2) return;
    const mx = (x0 + x1) * 0.5;
    const mz = (z0 + z1) * 0.5;
    const ang = -Math.atan2(dz, dx);
    addBox(grp, mx, baseY + wallTotalH * 0.5, mz, len, wallTotalH, wallThick, mats.darkWall, { rotY: ang, collide: true });
    addBox(grp, mx, baseY + wallTotalH + 0.07, mz, len + 0.08, 0.14, wallThick + 0.14, mats.concreteLight, { rotY: ang, castShadow: false });
  };

  /* Lado Norte (abertura x=427..432) */
  addWallSegment(wallW, wallN, 427.0, wallN);
  addWallSegment(432.0, wallN, wallETopX, wallN);
  /* Lado Sur (abertura x=429..434) */
  addWallSegment(wallW, wallS, 429.0, wallS);
  addWallSegment(434.0, wallS, wallEBotX, wallS);
  /* Lado Oeste (abertura z=-197..-192 alineada a Peatonal) */
  addWallSegment(wallW, wallN, wallW, -197.0);
  addWallSegment(wallW, -192.0, wallW, wallS);
  /* Lado Este inclinado (abertura escalera t=0.76..0.93) */
  const stT0 = 0.76, stT1 = 0.93;
  const wOpenStart = wallPt(stT0, 0);
  const wOpenEnd = wallPt(stT1, 0);
  addWallSegment(wallETopX, wallN, wOpenStart[0], wOpenStart[1]);
  addWallSegment(wOpenEnd[0], wOpenEnd[1], wallEBotX, wallS);

  /* Pequeños escalones de acceso en las 3 aberturas peatonales (Norte, Sur, Oeste) */
  for (let si = 0; si < 4; si++) {
    const sh = elevH * (1 - si / 4);
    const dOut = 0.55 + si * 0.55;
    /* Norte (hacia -Z) */
    addBox(grp, 429.5, baseY + sh * 0.5, wallN - dOut, 4.9, sh, 0.6, mats.paverStone, { castShadow: false });
    /* Sur (hacia +Z) */
    addBox(grp, 431.5, baseY + sh * 0.5, wallS + dOut, 4.9, sh, 0.6, mats.paverStone, { castShadow: false });
    /* Oeste (hacia -X) */
    addBox(grp, wallW - dOut, baseY + sh * 0.5, -194.5, 0.6, sh, 4.9, mats.paverStone, { castShadow: false });
  }

  /* 2C. MURAL COLORIDO pintado en la cara exterior derecha del muro inclinado (t = 0.01 .. 0.75) */
  const muralLen = wLen * 0.74;
  const muralMid = wallPt(0.38, 0.32);
  const muralTex = makeMuralTexture();
  const muralMat = new THREE.MeshLambertMaterial({ map: muralTex });
  addBox(grp, muralMid[0], baseY + 1.22, muralMid[1], muralLen, 1.95, 0.08, muralMat, { rotY: rotYWall, castShadow: false });

  /* 2D. 4 GRANDES ESCALONES / GRADAS PARA SENTARSE (t = 0.05 .. 0.74, bajando hacia el Espacio Libre) */
  const seatT0 = 0.05, seatT1 = 0.74;
  const seatLen = wLen * (seatT1 - seatT0);
  const seatMidT = (seatT0 + seatT1) * 0.5;
  const seatMats = [mats.bleacher0, mats.bleacher1, mats.bleacher2, mats.bleacher3];
  for (let si = 0; si < 4; si++) {
    const stepH = elevH * (1 - si * 0.25); /* 1.20, 0.90, 0.60, 0.30 m */
    const dCenter = 0.35 + (si + 0.5) * 1.08;
    const sp = wallPt(seatMidT, dCenter);
    addBox(grp, sp[0], baseY + stepH * 0.5, sp[1], seatLen, stepH, 1.12, seatMats[si], { rotY: rotYWall, castShadow: true });
  }

  /* 2E. ESCALERA DE ACCESO (t = 0.76 .. 0.93, 8 peldaños + pasamanos azul STM) */
  const stLen = wLen * (stT1 - stT0);
  const stMidT = (stT0 + stT1) * 0.5;
  const stDepth = 4.6;
  const numTreads = 8;
  const treadD = stDepth / numTreads;
  for (let ti = 0; ti < numTreads; ti++) {
    const th = elevH * ((numTreads - ti) / numTreads);
    const dCenter = (ti + 0.5) * treadD;
    const tp = wallPt(stMidT, dCenter);
    addBox(grp, tp[0], baseY + th * 0.5, tp[1], stLen, th, treadD + 0.04, mats.paverStone, { rotY: rotYWall, castShadow: true });
  }
  /* Pasamanos laterales de la escalera */
  for (const rt of [stT0 + 0.008, stT1 - 0.008]) {
    const pTop = wallPt(rt, 0.25);
    const pBot = wallPt(rt, stDepth - 0.20);
    /* Postes vertical inicio/fin */
    addBox(grp, pTop[0], baseY + elevH + 0.48, pTop[1], 0.10, 0.96, 0.10, mats.stmBlueDark);
    addBox(grp, pBot[0], baseY + 0.48, pBot[1], 0.10, 0.96, 0.10, mats.stmBlueDark);
    /* Barra inclinada del pasamanos */
    const rMid = wallPt(rt, stDepth * 0.5);
    const railLen = Math.hypot(stDepth - 0.45, elevH);
    const railMesh = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.09, railLen), mats.stmBlue);
    railMesh.position.set(rMid[0], baseY + elevH * 0.5 + 0.92, rMid[1]);
    railMesh.rotation.order = 'YXZ';
    railMesh.rotation.y = rotYWall;
    railMesh.rotation.x = Math.atan2(elevH, stDepth - 0.45);
    grp.add(railMesh);
  }
}

function buildSector3ManzanaOeste(grp, getTerrainHeight, queryRoad, sidewalkW, mats) {
  /* --- 3A. HOSPITAL DEL CERRO (x=328.2..357.2, z=-233.6..-184.5 => 29 × 49.1 m, 3 pisos) --- */
  const hbX0 = 328.2, hbX1 = 357.2, hbZ0 = -233.6, hbZ1 = -184.5;
  const hCx = (hbX0 + hbX1) * 0.5;
  const hCz = (hbZ0 + hbZ1) * 0.5;
  const hW = hbX1 - hbX0;
  const hD = hbZ1 - hbZ0;
  const hBaseY = getTerrainHeight(hCx, hCz);
  const hH = 12.6;

  /* Fachada con textura modular hospitalaria + brillo nocturno de ventanas */
  const hospDiff = makeHospitalFacadeTexture(false);
  const hospEmis = makeHospitalFacadeTexture(true);
  const hospWallMat = regEmissive(new THREE.MeshLambertMaterial({
    map: hospDiff,
    emissive: new THREE.Color(0xfff4d8),
    emissiveMap: hospEmis,
    emissiveIntensity: 0.12
  }), 0.72, 'window');

  /* Zócalo de fundación + cuerpo principal */
  addBox(grp, hCx, hBaseY - 0.5, hCz, hW + 0.4, 1.4, hD + 0.4, mats.concreteDark);
  addBox(grp, hCx, hBaseY + hH * 0.5, hCz, hW, hH, hD, [
    hospWallMat, hospWallMat, mats.roofLight, mats.concreteDark, hospWallMat, hospWallMat
  ], { collide: true });

  /* Pilastras estructurales verticales cada ~7.2 m */
  for (let px = hbX0 + 0.3; px <= hbX1 - 0.2; px += 7.15) {
    addBox(grp, px, hBaseY + hH * 0.5, hbZ0 - 0.18, 0.55, hH + 0.4, 0.36, mats.slateBlue, { castShadow: false });
    addBox(grp, px, hBaseY + hH * 0.5, hbZ1 + 0.18, 0.55, hH + 0.4, 0.36, mats.slateBlue, { castShadow: false });
  }
  for (let pz = hbZ0 + 0.3; pz <= hbZ1 - 0.2; pz += 8.1) {
    addBox(grp, hbX0 - 0.18, hBaseY + hH * 0.5, pz, 0.36, hH + 0.4, 0.55, mats.slateBlue, { castShadow: false });
    addBox(grp, hbX1 + 0.18, hBaseY + hH * 0.5, pz, 0.36, hH + 0.4, 0.55, mats.slateBlue, { castShadow: false });
  }

  /* Cornisa / parapeto perimetral de azotea */
  const roofY = hBaseY + hH;
  addBox(grp, hCx, roofY + 0.45, hbZ0 + 0.25, hW + 0.3, 0.9, 0.5, mats.whiteWall, { castShadow: false });
  addBox(grp, hCx, roofY + 0.45, hbZ1 - 0.25, hW + 0.3, 0.9, 0.5, mats.whiteWall, { castShadow: false });
  addBox(grp, hbX0 + 0.25, roofY + 0.45, hCz, 0.5, 0.9, hD, mats.whiteWall, { castShadow: false });
  addBox(grp, hbX1 - 0.25, roofY + 0.45, hCz, 0.5, 0.9, hD, mats.whiteWall, { castShadow: false });

  /* Medallón de Cruz Roja gigante sobre la azotea (cx=342.7, cz=-212.5, radio 6.8 m) */
  const crossTex = makeHospitalRoofCrossTexture();
  const crossMat = new THREE.MeshLambertMaterial({ map: crossTex, transparent: true });
  const crossPlane = new THREE.Mesh(new THREE.PlaneGeometry(13.6, 13.6), crossMat);
  crossPlane.rotation.x = -Math.PI / 2;
  crossPlane.position.set(342.7, roofY + 0.08, -212.5);
  grp.add(crossPlane);

  /* Caseta técnica + equipos HVAC en la azotea (fuera de la cruz) */
  addBox(grp, 342.7, roofY + 1.35, -193.5, 9.5, 2.7, 6.2, mats.concreteLight);
  addBox(grp, 336.0, roofY + 0.85, -227.5, 3.2, 1.7, 2.4, mats.concreteDark);
  addBox(grp, 349.5, roofY + 0.85, -227.5, 3.2, 1.7, 2.4, mats.concreteDark);

  /* Marquesina de Acceso Principal (Sur, mirando a Av. Ramírez: x=339.2..350.2, z=-184.5..-181.5) */
  addBox(grp, 344.7, hBaseY + 3.85, -182.8, 11.4, 0.55, 3.5, mats.hospBlue);
  addBox(grp, 339.6, hBaseY + 1.9, -181.4, 0.42, 3.8, 0.42, mats.slateBlue, { collide: true });
  addBox(grp, 349.8, hBaseY + 1.9, -181.4, 0.42, 3.8, 0.42, mats.slateBlue, { collide: true });
  /* Vestíbulo vidriado de entrada principal */
  addBox(grp, 344.7, hBaseY + 1.85, -184.25, 7.6, 3.6, 0.55, mats.glassWarm, { castShadow: false });

  /* Cartel luminoso principal "HOSPITAL DEL CERRO" (Sur) */
  const hospSignTex = makeSignTexture('+ HOSPITAL DEL CERRO +', 'ASSE · CENTRO DE SALUD Y EMERGENCIAS', '#12385e', '#ffffff', '#ff6b6b', 1024, 224);
  const hospSignMat = regEmissive(new THREE.MeshLambertMaterial({
    map: hospSignTex, emissive: new THREE.Color(0xffffff), emissiveMap: hospSignTex, emissiveIntensity: 0.60
  }), 0.60, 'sign');
  addBox(grp, 344.7, hBaseY + 4.65, -181.05, 11.2, 1.35, 0.16, hospSignMat, { castShadow: false });
  /* Cartel en lo alto de la fachada Sur */
  addBox(grp, hCx, hBaseY + hH - 0.85, hbZ1 + 0.25, 16.0, 1.7, 0.16, hospSignMat, { castShadow: false });

  /* Marquesina roja de EMERGENCIA / AMBULANCIAS (Oeste, hacia calle_nueva_3) */
  addBox(grp, 326.6, hBaseY + 4.1, -212.5, 3.4, 0.52, 18.0, mats.emergRed);
  addBox(grp, 325.2, hBaseY + 2.0, -204.2, 0.36, 4.0, 0.36, mats.emergRed, { collide: true });
  addBox(grp, 325.2, hBaseY + 2.0, -220.8, 0.36, 4.0, 0.36, mats.emergRed, { collide: true });
  addBox(grp, 328.0, hBaseY + 1.9, -212.5, 0.45, 3.6, 6.2, mats.glassWarm, { castShadow: false });
  const emergTex = makeSignTexture('EMERGENCIA 24 HS', 'AMBULANCIAS · INGRESO URGENCIAS', '#b71c1c', '#ffffff', '#ffcccc', 1024, 224);
  const emergMat = regEmissive(new THREE.MeshLambertMaterial({
    map: emergTex, emissive: new THREE.Color(0xffffff), emissiveMap: emergTex, emissiveIntensity: 0.65
  }), 0.65, 'sign');
  addBox(grp, 324.85, hBaseY + 4.85, -212.5, 0.16, 1.35, 13.5, emergMat, { castShadow: false });

  /* Topes y cerco verde del Estacionamiento del Hospital (Norte, H1..H8) */
  for (let i = 0; i < 8; i++) {
    const px = 326.8 + i * 3.7;
    const py = getTerrainHeight(px, -248.0);
    addBox(grp, px, py + 0.12, -247.8, 2.2, 0.16, 0.26, mats.concreteLight, { castShadow: false });
  }
  /* Cerco verde divisorio entre estacionamiento y edificio */
  addBox(grp, 339.0, hBaseY + 0.45, -234.7, 34.0, 0.9, 1.3, mats.foliage, { collide: true });
  buildPedLamp3D(grp, 323.0, getTerrainHeight(323.0, -245.0), -245.0, 5.2, mats);
  buildPedLamp3D(grp, 355.5, getTerrainHeight(355.5, -245.0), -245.0, 5.2, mats);

  /* --- 3B. PASAJE PEATONAL (x=358..362): Faroles y bolardos --- */
  for (const lz of [-242.0, -224.0, -206.0, -188.0]) {
    buildPedLamp3D(grp, 360.0, getTerrainHeight(360.0, lz), lz, 4.4, mats);
  }

  /* --- 3C. TIENDA DE ROPA (arriba, pegada a Peatonal: x=362..385.6, z=-246.5..-211.5) --- */
  /* Ajustar borde Norte dinámicamente si calle_nueva_2 pasa cerca */
  let ropaZ0 = -246.5;
  for (let tx = 362.5; tx <= 385.5; tx += 2.0) {
    for (let safety = 0; safety < 16; safety++) {
      const rq = queryRoad(tx, ropaZ0);
      const clear = rq.dist - rq.halfW - (rq.hasSidewalk ? sidewalkW : 0);
      if (clear >= 1.2) break;
      ropaZ0 += 0.8;
    }
  }
  const ropaZ1 = -211.5;
  const ropaCx = 373.8, ropaCz = (ropaZ0 + ropaZ1) * 0.5;
  const ropaW = 23.6, ropaD = ropaZ1 - ropaZ0;
  const ropaY = getTerrainHeight(ropaCx, ropaCz);
  const ropaH = 8.2;

  addBox(grp, ropaCx, ropaY - 0.5, ropaCz, ropaW + 0.3, 1.4, ropaD + 0.3, mats.concreteDark);
  addBox(grp, ropaCx, ropaY + ropaH * 0.5, ropaCz, ropaW, ropaH, ropaD, mats.ropaWall, { collide: true });
  /* Cenefa y cornisa violeta oscuro */
  addBox(grp, ropaCx, ropaY + ropaH + 0.32, ropaCz, ropaW + 0.45, 0.65, ropaD + 0.45, mats.ropaTrim);
  /* Vidrieras iluminadas mirando a la Peatonal (lado Este: x=385.6) */
  const ropaWinDiff = makeShopfrontTexture('ropa', false);
  const ropaWinEmis = makeShopfrontTexture('ropa', true);
  const ropaWinMat = regEmissive(new THREE.MeshLambertMaterial({
    map: ropaWinDiff,
    emissive: new THREE.Color(0xffe6cc),
    emissiveMap: ropaWinEmis,
    emissiveIntensity: 0.28
  }), 0.85, 'window');
  addBox(grp, 385.68, ropaY + 2.1, ropaCz, 0.14, 3.6, Math.min(24.0, ropaD - 4.0), ropaWinMat, { castShadow: false });
  /* Toldo moderno frente a la Peatonal */
  addBox(grp, 386.65, ropaY + 4.15, ropaCz, 2.0, 0.24, Math.min(25.0, ropaD - 3.0), mats.ropaTrim, { castShadow: true });
  /* Cartel luminoso "TIENDA DE ROPA" */
  const ropaSignTex = makeSignTexture('TIENDA DE ROPA', 'MODA URBANA · BOUTIQUE DEL CERRO', '#4a1f6e', '#ffffff', '#e0b8ff', 1024, 224);
  const ropaSignMat = regEmissive(new THREE.MeshLambertMaterial({
    map: ropaSignTex, emissive: new THREE.Color(0xffffff), emissiveMap: ropaSignTex, emissiveIntensity: 0.55
  }), 0.55, 'sign');
  addBox(grp, 385.85, ropaY + 5.65, ropaCz, 0.18, 1.55, 14.5, ropaSignMat, { castShadow: false });

  /* --- 3D. MINI SÚPER (abajo, mirando hacia Av. Ramírez: x=362..385.6, z=-211.0..-182.0) --- */
  const supZ0 = -211.0, supZ1 = -182.0;
  const supCx = 373.8, supCz = (supZ0 + supZ1) * 0.5;
  const supW = 23.6, supD = supZ1 - supZ0;
  const supY = getTerrainHeight(supCx, supCz);
  const supH = 6.4;

  addBox(grp, supCx, supY - 0.5, supCz, supW + 0.3, 1.4, supD + 0.3, mats.concreteDark);
  addBox(grp, supCx, supY + supH * 0.5, supCz, supW, supH, supD, mats.superWall, { collide: true });
  /* Banda verde superior */
  addBox(grp, supCx, supY + supH + 0.35, supCz, supW + 0.45, 0.72, supD + 0.45, mats.superTrim);

  /* Vidrieras frontales mirando hacia Sur (Av. Ramírez) */
  const supWinDiff = makeShopfrontTexture('super', false);
  const supWinEmis = makeShopfrontTexture('super', true);
  const supWinMat = regEmissive(new THREE.MeshLambertMaterial({
    map: supWinDiff,
    emissive: new THREE.Color(0xeafff0),
    emissiveMap: supWinEmis,
    emissiveIntensity: 0.30
  }), 0.85, 'window');
  addBox(grp, supCx, supY + 1.95, supZ1 + 0.08, supW - 2.6, 3.4, 0.14, supWinMat, { castShadow: false });

  /* Toldo frontal rojo-naranja mirando hacia Av. Ramírez */
  addBox(grp, supCx, supY + 3.95, supZ1 + 1.15, supW - 0.6, 0.34, 2.35, mats.superAwning, { castShadow: true });

  /* Cartel luminoso "MINI SÚPER" (Sur y costado Peatonal) */
  const supSignTex = makeSignTexture('MINI SÚPER DEL CERRO', 'ALMACÉN · PANADERÍA · BEBIDAS 24 HS', '#17592c', '#ffffff', '#8ef096', 1024, 224);
  const supSignMat = regEmissive(new THREE.MeshLambertMaterial({
    map: supSignTex, emissive: new THREE.Color(0xffffff), emissiveMap: supSignTex, emissiveIntensity: 0.58
  }), 0.58, 'sign');
  addBox(grp, supCx, supY + 5.25, supZ1 + 0.22, 16.5, 1.55, 0.18, supSignMat, { castShadow: false });
  addBox(grp, 385.75, supY + 4.95, supCz, 0.18, 1.35, 12.0, supSignMat, { castShadow: false });

  /* Unidades de A/C en azotea del Mini Súper */
  addBox(grp, 367.5, supY + supH + 1.15, -203.0, 2.4, 1.1, 1.8, mats.concreteDark);
  addBox(grp, 379.5, supY + supH + 1.15, -203.0, 2.4, 1.1, 1.8, mats.concreteDark);
}

function buildSector4Peatonal(grp, yTop, mats) {
  /* 10 canteros elevados con árboles/jacarandás y 10 bancos mirando a la avenida peatonal */
  const planterZs = [-223.0, -214.0, -201.0, -187.5, -180.5];
  for (let i = 0; i < planterZs.length; i++) {
    const pz = planterZs[i];
    for (const side of [0, 1]) {
      const px = side === 0 ? 390.5 : 409.5;
      /* Borde de hormigón del cantero */
      addBox(grp, px, yTop + 0.24, pz, 6.4, 0.48, 4.4, mats.concreteLight, { collide: true });
      /* Césped interior del cantero */
      addBox(grp, px, yTop + 0.46, pz, 5.8, 0.10, 3.8, mats.grassPatio, { castShadow: false });
      /* Árbol 3D (Jacarandá violeta en el centro z=-201) */
      buildTree3D(grp, px, yTop + 0.48, pz, i === 2 ? 'jacaranda' : 'broad', i % 2 === 0 ? 1.05 : 0.92, mats);
      /* Banco de madera mirando al centro de la peatonal */
      const bx = side === 0 ? 394.25 : 405.75;
      buildBench3D(grp, bx, yTop, pz, side === 0 ? Math.PI / 2 : -Math.PI / 2, mats);
    }
  }

  /* 10 faroles peatonales a lo largo del eje central */
  for (const lz of [-231.5, -218.5, -204.5, -191.0, -178.0]) {
    buildPedLamp3D(grp, 394.8, yTop, lz, 4.5, mats);
    buildPedLamp3D(grp, 405.2, yTop, lz, 4.5, mats);
  }

  /* Bicicletero metálico cerca del ingreso Sur (x=387.4..393.6, z=-178.2..-176.0) */
  addBox(grp, 390.5, yTop + 0.04, -177.1, 6.0, 0.08, 2.0, mats.concreteDark, { castShadow: false });
  for (let bi = 0; bi < 6; bi++) {
    const bx = 388.1 + bi * 0.96;
    const hoop = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.045, 6, 12, Math.PI), mats.stmBlue);
    hoop.position.set(bx, yTop + 0.08, -177.1);
    hoop.rotation.y = Math.PI / 2;
    grp.add(hoop);
  }
}

/* ============================================================================
 * 6. API DE SUPERFICIES TRANSITABLES (onSlab), COLISIONES Y BRILLO NOCTURNO
 * ============================================================================ */
export function terminalCerroComplexSurfaceY(x, z, refY = null) {
  if (!_active || !_patioGeom) return null;

  /* Azotea transitable del Hospital del Cerro (por si aterriza o cae desde arriba) */
  if (x >= 328.2 && x <= 357.2 && z >= -233.6 && z <= -184.5 && refY != null && refY >= _baseY + 11.2) {
    const hY = _getTerrainH ? _getTerrainH(342.7, -209.0) : _baseY;
    return hY + 12.6;
  }

  const p = _patioGeom;
  if (x < p.wallW - 3.0 || x > p.wallEBotX + 7.0 || z < p.wallN - 3.0 || z > p.wallS + 3.0) {
    return null;
  }

  /* 1. Interior de la Zona Alta (+1.2 m) */
  if (z >= p.wallN && z <= p.wallS && x >= p.wallW) {
    const tZ = (z - p.wallN) / (p.wallS - p.wallN);
    const xRight = p.wallETopX + tZ * p.wdx;
    if (x <= xRight) {
      return p.baseY + p.elevH;
    }
  }

  /* 2. Proyección en coordenadas locales del muro inclinado (t a lo largo, d hacia afuera +X) */
  const rx = x - p.wallETopX;
  const rz = z - p.wallN;
  const t = (rx * p.wTx + rz * p.wTz) / p.wLen;
  const d = rx * p.wNx + rz * p.wNz;

  /* 2A. Escalera (t = 0.76 .. 0.93, d = 0 .. 4.6) -> rampa suave de 0 a +1.2 m */
  if (t >= p.stT0 - 0.01 && t <= p.stT1 + 0.01 && d >= -0.2 && d <= p.stDepth + 0.2) {
    const k = 1 - Math.max(0, Math.min(1, d / p.stDepth));
    return p.baseY + p.elevH * k;
  }

  /* 2B. 4 Grandes Escalones / Gradas (t = 0.05 .. 0.74, d = 0.3 .. 4.7) */
  if (t >= p.seatT0 && t <= p.seatT1 && d >= 0.3 && d <= 4.75) {
    const si = Math.min(3, Math.max(0, Math.floor((d - 0.35) / 1.08)));
    return p.baseY + p.elevH * (1 - si * 0.25);
  }

  /* 3. Escalones de entrada en las 3 aberturas (Norte, Sur, Oeste) */
  if (x >= 427.0 && x <= 432.0 && z >= p.wallN - 2.6 && z < p.wallN) {
    const k = 1 - Math.max(0, Math.min(1, (p.wallN - z) / 2.6));
    return p.baseY + p.elevH * k;
  }
  if (x >= 429.0 && x <= 434.0 && z > p.wallS && z <= p.wallS + 2.6) {
    const k = 1 - Math.max(0, Math.min(1, (z - p.wallS) / 2.6));
    return p.baseY + p.elevH * k;
  }
  if (z >= -197.0 && z <= -192.0 && x >= p.wallW - 2.6 && x < p.wallW) {
    const k = 1 - Math.max(0, Math.min(1, (p.wallW - x) / 2.6));
    return p.baseY + p.elevH * k;
  }

  return null;
}

export function collideTerminalCerroComplex(o, r) {
  if (!_active) return false;
  if (o.x < 316 - r || o.x > 508 + r || o.z < -271 - r || o.z > -170 + r) return false;

  const wy = (o.y != null && Number.isFinite(o.y))
    ? o.y
    : ((GameState.P && GameState.P.y != null) ? GameState.P.y : _baseY);

  let hitAny = false;

  /* 1. Colliders AABB 3D */
  for (let i = 0; i < _colliders3D.length; i++) {
    const c = _colliders3D[i];
    if (wy + 1.0 <= c[4] || wy >= c[5] - 0.12) continue;
    const clx = o.x < c[0] ? c[0] : o.x > c[2] ? c[2] : o.x;
    const clz = o.z < c[1] ? c[1] : o.z > c[3] ? c[3] : o.z;
    const dx = o.x - clx;
    const dz = o.z - clz;
    if (dx * dx + dz * dz < r * r) {
      hitAny = true;
      if (dx || dz) {
        const d = Math.hypot(dx, dz) || 1;
        o.x = clx + (dx / d) * r;
        o.z = clz + (dz / d) * r;
      } else {
        const dl = o.x - c[0], dr = c[2] - o.x;
        const dt = o.z - c[1], db = c[3] - o.z;
        const mn = Math.min(dl, dr, dt, db);
        if (mn === dl) o.x = c[0] - r;
        else if (mn === dr) o.x = c[2] + r;
        else if (mn === dt) o.z = c[1] - r;
        else o.z = c[3] + r;
      }
    }
  }

  /* 2. Colliders OBB 3D (muros inclinados del patio) */
  for (let i = 0; i < _obbColliders.length; i++) {
    const b = _obbColliders[i];
    if (wy + 1.0 <= b.minY || wy >= b.maxY - 0.12) continue;
    const relX = o.x - b.cx;
    const relZ = o.z - b.cz;
    const lx = relX * b.cos - relZ * b.sin;
    const lz = relX * b.sin + relZ * b.cos;
    const clx = Math.max(-b.hx, Math.min(b.hx, lx));
    const clz = Math.max(-b.hz, Math.min(b.hz, lz));
    const dx = lx - clx;
    const dz = lz - clz;
    if (dx * dx + dz * dz < r * r) {
      hitAny = true;
      let nlx = lx, nlz = lz;
      if (dx || dz) {
        const d = Math.hypot(dx, dz) || 1;
        nlx = clx + (dx / d) * r;
        nlz = clz + (dz / d) * r;
      } else {
        const dl = lx + b.hx, dr = b.hx - lx, dt = lz + b.hz, db = b.hz - lz;
        const mn = Math.min(dl, dr, dt, db);
        if (mn === dl) nlx = -b.hx - r;
        else if (mn === dr) nlx = b.hx + r;
        else if (mn === dt) nlz = -b.hz - r;
        else nlz = b.hz + r;
      }
      /* Volver a coordenadas del mundo (rotación inversa) */
      o.x = b.cx + nlx * b.cos + nlz * b.sin;
      o.z = b.cz - nlx * b.sin + nlz * b.cos;
    }
  }

  return hitAny;
}

export function updateTerminalCerroNightGlow(nightFactor) {
  if (!_emissiveMats.length) return;
  const nf = Math.max(0, Math.min(1, nightFactor || 0));
  for (let i = 0; i < _emissiveMats.length; i++) {
    const e = _emissiveMats[i];
    if (e.kind === 'window') {
      e.mat.emissiveIntensity = e.baseIntensity * (0.12 + nf * 0.95);
    } else if (e.kind === 'lamp') {
      e.mat.emissiveIntensity = e.baseIntensity * (0.25 + nf * 1.35);
    } else {
      e.mat.emissiveIntensity = e.baseIntensity * (0.45 + nf * 0.95);
    }
  }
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

/* ============================================================================
 * 7. PUNTO DE ENTRADA PRINCIPAL
 * ============================================================================ */
export function rebuildTerminalCerroComplex({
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
  _colliders3D = [];
  _obbColliders = [];
  _emissiveMats = [];
  _patioGeom = null;
  _getTerrainH = getTerrainHeight;
  _baseY = getTerrainHeight(445, -205);
  _active = true;

  const grp = new THREE.Group();
  grp.name = COMPLEX_GROUP_NAME;

  /* Materiales compartidos */
  const roofTex = makeCorrugatedRoofTexture();
  const mats = {
    stmBlue: new THREE.MeshLambertMaterial({ color: 0x0b66c3 }),
    stmBlueDark: new THREE.MeshLambertMaterial({ color: 0x074587 }),
    stmBlueLight: new THREE.MeshLambertMaterial({ color: 0x288ae8 }),
    stmRoofTop: new THREE.MeshLambertMaterial({ map: roofTex }),
    yellow: new THREE.MeshLambertMaterial({ color: 0xf2c037 }),
    concreteLight: new THREE.MeshLambertMaterial({ color: 0xd8dce0 }),
    concreteDark: new THREE.MeshLambertMaterial({ color: 0x8e97a2 }),
    concreteWall: new THREE.MeshLambertMaterial({ color: 0x9aa3ad }),
    darkWall: new THREE.MeshLambertMaterial({ color: 0x303c4a }),
    paverStone: new THREE.MeshLambertMaterial({ color: 0xd5cbb9 }),
    bleacher0: new THREE.MeshLambertMaterial({ color: 0xe6dfd3 }),
    bleacher1: new THREE.MeshLambertMaterial({ color: 0xd6cec1 }),
    bleacher2: new THREE.MeshLambertMaterial({ color: 0xc3bab0 }),
    bleacher3: new THREE.MeshLambertMaterial({ color: 0xafa69a }),
    grassPatio: new THREE.MeshLambertMaterial({ color: 0x4a8244 }),
    whiteWall: new THREE.MeshLambertMaterial({ color: 0xf0f4f8 }),
    roofLight: new THREE.MeshLambertMaterial({ color: 0xdce4ec }),
    slateBlue: new THREE.MeshLambertMaterial({ color: 0x294057 }),
    hospBlue: new THREE.MeshLambertMaterial({ color: 0x2c6fb3 }),
    emergRed: new THREE.MeshLambertMaterial({ color: 0xc62828 }),
    ropaWall: new THREE.MeshLambertMaterial({ color: 0xeadff4 }),
    ropaTrim: new THREE.MeshLambertMaterial({ color: 0x5a327c }),
    superWall: new THREE.MeshLambertMaterial({ color: 0xdbf0dc }),
    superTrim: new THREE.MeshLambertMaterial({ color: 0x1e6b36 }),
    superAwning: new THREE.MeshLambertMaterial({ color: 0xe05336 }),
    wood: new THREE.MeshLambertMaterial({ color: 0x8f603a }),
    darkMetal: new THREE.MeshLambertMaterial({ color: 0x2a3440 }),
    trunk: new THREE.MeshLambertMaterial({ color: 0x5b3f28 }),
    foliage: new THREE.MeshLambertMaterial({ color: 0x357a3b }),
    palm: new THREE.MeshLambertMaterial({ color: 0x489941 }),
    jacaranda: new THREE.MeshLambertMaterial({ color: 0x6f6cc4 }),
    glassWarm: regEmissive(new THREE.MeshLambertMaterial({
      color: 0x3b6588, emissive: new THREE.Color(0xffe6b8), emissiveIntensity: 0.25
    }), 0.65, 'window'),
    ledStrip: regEmissive(new THREE.MeshLambertMaterial({
      color: 0xf4f9ff, emissive: new THREE.Color(0xd8eeff), emissiveIntensity: 0.50
    }), 1.0, 'lamp'),
    lampGlow: regEmissive(new THREE.MeshLambertMaterial({
      color: 0xfff4c2, emissive: new THREE.Color(0xffe082), emissiveIntensity: 0.65
    }), 1.2, 'lamp')
  };

  /* 1. Pavimentos limpios recortados por SDF */
  const islaG = createIslaNorteGround(queryRoad, sidewalkTotalW);
  const esteG = createManzanaEsteGround(queryRoad, sidewalkTotalW);
  const oesteG = createManzanaOesteGround(queryRoad, sidewalkTotalW);
  grp.add(buildTerrainConformedMesh(islaG, getTerrainHeight, 0.07, 2));
  grp.add(buildTerrainConformedMesh(esteG, getTerrainHeight, 0.07, 2));
  grp.add(buildTerrainConformedMesh(oesteG, getTerrainHeight, 0.07, 2));

  /* 2. Estructuras 3D reales de los 4 sectores */
  buildSector1IslaNorte(grp, getTerrainHeight, mats);
  buildSector2ManzanaEste(grp, getTerrainHeight, mats);
  buildSector3ManzanaOeste(grp, getTerrainHeight, queryRoad, sidewalkTotalW, mats);

  /* Superficie y mobiliario 3D de base_1 ("Peatonal terminal") */
  const b1Obj = hideGenericBase1Visuals(basesGroup);
  const b1Meta = Array.isArray(liveConcreteBases) ? liveConcreteBases.find(b => b && b.id === 'base_1') : null;
  const yTop = b1Meta ? (b1Meta.topY + 0.03) : (getTerrainHeight(400, -207) + 0.42);
  if (b1Obj || b1Meta) {
    const peatonalG = createPeatonalGround(queryRoad, sidewalkTotalW);
    grp.add(buildFlatOverlayMesh(peatonalG, yTop, 4));
  }
  buildSector4Peatonal(grp, yTop, mats);

  /* Registrar hitos en el minimapa si no existen */
  const LM = GameState.world && GameState.world.LM;
  if (Array.isArray(LM)) {
    if (!LM.some(l => l && l.n === 'Terminal del Cerro')) {
      LM.push({ n: 'Terminal del Cerro', x: 452, z: -222 });
    }
    if (!LM.some(l => l && l.n === 'Hospital del Cerro')) {
      LM.push({ n: 'Hospital del Cerro', x: 343, z: -209 });
    }
  }

  WORLD_ROOT.add(grp);
  return grp;
}
