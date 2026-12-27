/* ===== src/fortaleza.js — Fortaleza General Artigas (Cerro de Montevideo) =====
 * Modelo 3D Blender PBR multinivel 100% explorable:
 *  - Fortaleza estrellada exterior (4 bastiones, talud de piedra, cañoneras, 4 garitas visitables)
 *  - Portón Norte con frontón clásico y rampa vehicular para el Pagani Zonda
 *  - Pabellón colonial interior con salas abovedadas, patio empedrado, aljibe y 3 escaleras a la azotea
 *  - 3 puentes arqueados conectando la azotea interior con el adarve/bastiones + 2 escaleras de explanada
 *  - Faro del Cerro central con escalera caracol 100% caminable (4 vueltas) hasta el mirador a +23.4m
 *  - Iluminación nocturna dinámica: haz giratorio volumétrico del faro, faroles coloniales y bandera ondeando
 */
import { GameState } from './state.js';

export const FORTALEZA_CONFIG = {
  id: 'landmark_fortress',
  glb: 'assets/models/fortaleza_cerro.glb',
  json: 'assets/models/fortaleza_cerro.json',
  x: 124.0,
  z: 216.0,
  baseY: 53.0,
  // Elevaciones locales (relativas a baseY = 53.0)
  groundY: 0.0,
  plazaY: 1.20,
  patioY: 1.40,
  rampartY: 5.40,
  parapetY: 6.75,
  azoteaParapetY: 6.35,
  lighthouseDeckY: 23.40,
  lighthouseBeaconY: 26.15,
  // Geometría principal
  curtOut: 32.0,
  curtIn: 28.4,
  bastionTip: 46.0,
  gateHalfW: 2.80,
  rampZ0: -46.0,
  rampZ1: -32.2,
  rampHalfW: 3.40,
  pavCx: 0.0,
  pavCz: 3.0,
  pavHalf: 20.0,
  patioHalf: 12.2,
  lhCx: 0.0,
  lhCz: 3.0,
  lhTurns: 4.0,
  lhRIn: 2.75,
  lhRNewel: 0.72,
  lhROutBot: 3.85,
  lhROutTop: 3.22,
  lhGalleryR: 4.35,
  lhLanternR: 2.25,
  // Puntos de juego (coordenadas mundo)
  coliseoDoorWorld: { x: 124.0 + 17.6, z: 216.0 + 3.0 },
};

const _cfg = FORTALEZA_CONFIG;
let _active = false;
let _baseY = _cfg.baseY;
let _cx = _cfg.x;
let _cz = _cfg.z;

// Datos síncronos iniciales (refinados si se carga JSON, pero 100% válidos desde frame 0!)
let _outerPoly2D = [
  [-20.5, -32.0], [20.5, -32.0],
  [25.0, -39.5], [46.0, -46.0], [39.5, -25.0],
  [32.0, -20.5], [32.0, 20.5],
  [39.5, 25.0], [46.0, 46.0], [25.0, 39.5],
  [20.5, 32.0], [-20.5, 32.0],
  [-25.0, 39.5], [-46.0, 46.0], [-39.5, 25.0],
  [-32.0, 20.5], [-32.0, -20.5],
  [-39.5, -25.0], [-46.0, -46.0], [-25.0, -39.5],
];

let _garitas = [
  { x: 45.65, z: -45.65, rIn: 1.32, rOut: 1.68, inwardAng: 2.3562, y0: 5.4, y1: 10.2 },
  { x: 45.65, z: 45.65, rIn: 1.32, rOut: 1.68, inwardAng: -2.3562, y0: 5.4, y1: 10.2 },
  { x: -45.65, z: 45.65, rIn: 1.32, rOut: 1.68, inwardAng: -0.7854, y0: 5.4, y1: 10.2 },
  { x: -45.65, z: -45.65, rIn: 1.32, rOut: 1.68, inwardAng: 0.7854, y0: 5.4, y1: 10.2 },
];

let _stairs = [
  { label: 'forecourt_stair_W', axis: 'x', x0: -28.4, x1: -18.0, z0: -28.4, z1: -26.1, uBot: -18.0, uTop: -28.4, yBot: 1.2, yTop: 5.4 },
  { label: 'forecourt_stair_E', axis: 'x', x0: 18.0, x1: 28.4, z0: -28.4, z1: -26.1, uBot: 18.0, uTop: 28.4, yBot: 1.2, yTop: 5.4 },
  { label: 'courtyard_sw_f1', axis: 'z', x0: -12.2, x1: -10.0, z0: 7.4, z1: 13.0, uBot: 7.4, uTop: 13.0, yBot: 1.4, yTop: 3.6 },
  { label: 'courtyard_sw_f2', axis: 'x', x0: -10.0, x1: -6.0, z0: 13.0, z1: 15.2, uBot: -10.0, uTop: -6.0, yBot: 3.6, yTop: 5.4 },
  { label: 'courtyard_se_f1', axis: 'z', x0: 10.0, x1: 12.2, z0: 7.4, z1: 13.0, uBot: 7.4, uTop: 13.0, yBot: 1.4, yTop: 3.6 },
  { label: 'courtyard_se_f2', axis: 'x', x0: 6.0, x1: 10.0, z0: 13.0, z1: 15.2, uBot: 10.0, uTop: 6.0, yBot: 3.6, yTop: 5.4 },
  { label: 'courtyard_ne', axis: 'z', x0: 10.0, x1: 12.2, z0: -9.2, z1: -0.8, uBot: -0.8, uTop: -9.2, yBot: 1.4, yTop: 5.4 },
];

let _bridges = [
  { label: 'bridge_west', x0: -28.6, x1: -19.9, z0: 1.2, z1: 4.8, y: 5.4 },
  { label: 'bridge_east', x0: 19.9, x1: 28.6, z0: 1.2, z1: 4.8, y: 5.4 },
  { label: 'bridge_south', x0: -1.8, x1: 1.8, z0: 22.9, z1: 28.6, y: 5.4 },
  { label: 'landing_sw', x0: -12.2, x1: -10.0, z0: 13.0, z1: 15.2, y: 3.6 },
  { label: 'landing_se', x0: 10.0, x1: 12.2, z0: 13.0, z1: 15.2, y: 3.6 },
  { label: 'landing_sw_top', x0: -6.2, x1: -5.2, z0: 13.0, z1: 15.5, y: 5.4 },
  { label: 'landing_se_top', x0: 5.2, x1: 6.2, z0: 13.0, z1: 15.5, y: 5.4 },
];

let _colliders3D = [];
let _polygonWalls3D = [];

// Referencias visuales dinámicas (faro giratorio, baliza, faroles nocturnos, bandera)
let _beamPivot = null;
let _beamMat = null;
let _beaconMat = null;
let _beaconMesh = null;
let _lanternMats = [];
let _flagMesh = null;
let _flagBasePos = null;
let _nightPointLight = null;
let _animTime = 0;

/* Point-in-polygon 2D (ray-casting, O(N) con N=20) */
function pointInPoly2D(px, pz, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0], zi = poly[i][1];
    const xj = poly[j][0], zj = poly[j][1];
    const intersect = ((zi > pz) !== (zj > pz)) &&
      (px < (xj - xi) * (pz - zi) / ((zj - zi) || 1e-9) + xi);
    if (intersect) inside = !inside;
  }
  return inside;
}

function angleDiff(a, b) {
  let d = (a - b) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

/* Colisión círculo contra segmento 2D (empuja fuera del muro si distancia < r + halfThick) */
function pushCircleSegment(lx, lz, r, x0, z0, x1, z1, halfThick = 0.25) {
  const vx = x1 - x0;
  const vz = z1 - z0;
  const len2 = vx * vx + vz * vz;
  if (len2 < 1e-6) return null;
  let t = ((lx - x0) * vx + (lz - z0) * vz) / len2;
  if (t < 0) t = 0;
  else if (t > 1) t = 1;
  const px = x0 + vx * t;
  const pz = z0 + vz * t;
  const dx = lx - px;
  const dz = lz - pz;
  const d2 = dx * dx + dz * dz;
  const minD = r + halfThick;
  if (d2 >= minD * minD) return null;
  if (d2 > 1e-8) {
    const d = Math.sqrt(d2);
    return [px + (dx / d) * minD, pz + (dz / d) * minD];
  }
  const len = Math.sqrt(len2);
  // Normal interior para polígono horario (lx, lz): (-vz/len, vx/len)
  return [px - (vz / len) * minD, pz + (vx / len) * minD];
}

/* Construcción síncrona de fallback para colliders básicos antes de cargar JSON */
function buildFallbackColliders() {
  const cols = [];
  const add = (x0, z0, x1, z1, y0, y1) => {
    cols.push([Math.min(x0, x1), Math.min(z0, z1), Math.max(x0, x1), Math.max(z0, z1), y0, y1]);
  };
  // Cortinas exteriores (planta baja)
  add(-20.5, -32.6, -2.8, -28.4, 0.0, 5.3);
  add(2.8, -32.6, 20.5, -28.4, 0.0, 5.3);
  add(28.4, -20.5, 32.6, 20.5, 0.0, 5.3);
  add(-20.5, 28.4, 20.5, 32.6, 0.0, 5.3);
  add(-32.6, -20.5, -28.4, 20.5, 0.0, 5.3);
  // Esquinos bastiones en planta baja
  for (const [sx, sz] of [[1, -1], [1, 1], [-1, 1], [-1, -1]]) {
    add(sx * 20.5, sz * 20.5, sx * 32.0, sz * 32.0, 0.0, 5.3);
  }
  // Muretes rampa recta de acceso (simétricos Este/Oeste)
  add(3.4, -46.0, 4.0, -32.2, -0.2, 2.3);
  add(-4.0, -46.0, -3.4, -32.2, -0.2, 2.3);
  // Pabellón interior exterior (dejando zaguán Norte abierto)
  add(-20.0, -17.0, -1.75, -16.1, 1.4, 5.4);
  add(1.75, -17.0, 20.0, -16.1, 1.4, 5.4);
  add(-20.0, 22.1, 20.0, 23.0, 1.4, 5.4);
  add(-20.0, -17.0, -19.1, 23.0, 1.4, 5.4);
  add(19.1, -17.0, 20.0, 23.0, 1.4, 5.4);
  // Aljibe central patio
  add(-8.25, -4.95, -5.35, -2.05, 1.4, 3.6);
  return cols;
}

/* ============================================================================
 *  CONSULTA DE SUPERFICIE CAMINABLE / MANEJABLE MULTINIVEL (O(1) rápido)
 * ============================================================================ */
export function fortalezaSurfaceY(x, z, refY = null) {
  if (!_active) return null;
  const lx = x - _cx;
  const lz = z - _cz;
  if (Math.abs(lx) > 52.0 || Math.abs(lz) > 52.0) return null;

  const hasRef = (refY != null && Number.isFinite(refY));
  const lyRef = hasRef ? (refY - _baseY) : 2.0;
  const maxStepUp = 1.15;
  let best = -Infinity;

  const consider = (sy) => {
    if (sy <= lyRef + maxStepUp && sy > best) best = sy;
  };

  // 1. Rampa vehicular recta Norte (-Z: -46.0 -> -32.2, y = 0.0 -> 1.20)
  if (lx >= -_cfg.rampHalfW - 0.15 && lx <= _cfg.rampHalfW + 0.15 &&
      lz >= _cfg.rampZ0 - 0.35 && lz <= _cfg.rampZ1 + 0.45) {
    const t = Math.max(0, Math.min(1, (lz - _cfg.rampZ0) / (_cfg.rampZ1 - _cfg.rampZ0)));
    consider(_cfg.groundY + (_cfg.plazaY - _cfg.groundY) * t);
  }

  // 2. Corredor del Portón Norte (x in [-2.95..+2.95], z in [-33.2..-28.0])
  if (Math.abs(lx) <= _cfg.gateHalfW + 0.15 && lz >= -33.2 && lz <= -28.0) {
    consider(_cfg.plazaY);
  }

  // 4. Explanada exterior / plaza interior dentro de la muralla estrellada (56.8 x 56.8 m)
  if (Math.abs(lx) <= _cfg.curtIn + 0.15 && Math.abs(lz) <= _cfg.curtIn + 0.15) {
    consider(_cfg.plazaY);
  }

  // 5. Escalones de entrada al Zaguán del Pabellón (z = -18.45 .. -16.85)
  if (Math.abs(lx) <= 2.45 && lz >= -18.45 && lz <= -16.85) {
    const t = Math.max(0, Math.min(1, (lz - (-18.45)) / 1.55));
    consider(_cfg.plazaY + (_cfg.patioY - _cfg.plazaY) * t);
  }

  // 6. Pabellón interior abovedado y Patio Empedrado Central (y = 1.40)
  const inPavOuter = Math.abs(lx - _cfg.pavCx) <= _cfg.pavHalf + 0.12 &&
                     Math.abs(lz - _cfg.pavCz) <= _cfg.pavHalf + 0.12;
  const inPatioOpen = Math.abs(lx - _cfg.pavCx) <= _cfg.patioHalf - 0.08 &&
                      Math.abs(lz - _cfg.pavCz) <= _cfg.patioHalf - 0.08;
  if (inPavOuter) {
    consider(_cfg.patioY);
    // Azotea del Pabellón (techo de las bóvedas, y = 5.40, excluyendo el hueco del patio!)
    if (!inPatioOpen) {
      consider(_cfg.rampartY);
    }
  }

  // 7. 7 Escaleras de piedra (2 de explanada + 3 del patio a la azotea)
  for (let i = 0; i < _stairs.length; i++) {
    const st = _stairs[i];
    if (lx >= st.x0 - 0.15 && lx <= st.x1 + 0.15 && lz >= st.z0 - 0.15 && lz <= st.z1 + 0.15) {
      const u = st.axis === 'x' ? lx : lz;
      const denom = (st.uTop - st.uBot) || 1;
      const t = Math.max(0, Math.min(1, (u - st.uBot) / denom));
      consider(st.yBot + (st.yTop - st.yBot) * t);
    }
  }

  // 8. Puentes arqueados (Azotea <-> Adarve) y descansos de escaleras
  for (let i = 0; i < _bridges.length; i++) {
    const br = _bridges[i];
    if (lx >= br.x0 - 0.15 && lx <= br.x1 + 0.15 && lz >= br.z0 - 0.15 && lz <= br.z1 + 0.15) {
      consider(br.y);
    }
  }

  // 9. Adarve de la muralla estrellada y plataformas de los 4 Bastiones (y = 5.40)
  const outsideInnerCourt = (Math.abs(lx) >= _cfg.curtIn - 0.25 || Math.abs(lz) >= _cfg.curtIn - 0.25);
  if (outsideInnerCourt && pointInPoly2D(lx, lz, _outerPoly2D)) {
    consider(_cfg.rampartY);
  }

  // 10. Interior de las 4 Garitas abovedadas en las puntas de los bastiones (y = 5.40)
  for (let i = 0; i < _garitas.length; i++) {
    const g = _garitas[i];
    const gd = Math.hypot(lx - g.x, lz - g.z);
    if (gd <= g.rOut + 0.15) {
      consider(_cfg.rampartY);
    }
  }

  // 11. Faro del Cerro: Escalera Caracol (4 vueltas completas: 1.40 -> 23.40) + Mirador (23.40)
  const ldx = lx - _cfg.lhCx;
  const ldz = lz - _cfg.lhCz;
  const lr = Math.hypot(ldx, ldz);

  // Escalera caracol interior (anillo r in [0.60, 2.95])
  if (lr >= _cfg.lhRNewel - 0.12 && lr <= _cfg.lhRIn + 0.20) {
    // Ángulo desde la puerta Norte (-PI/2) en sentido horario mirando desde arriba (+theta)
    const theta = Math.atan2(ldz, ldx);
    let dAng = (theta - (-Math.PI * 0.5)) % (Math.PI * 2);
    if (dAng < 0) dAng += Math.PI * 2;
    const frac = dAng / (Math.PI * 2);
    const turnH = (_cfg.lighthouseDeckY - _cfg.patioY) / _cfg.lhTurns; // 5.50 m por vuelta

    for (let k = 0; k < _cfg.lhTurns; k++) {
      const yk = _cfg.patioY + (k + frac) * turnH;
      consider(yk);
    }
    // Transición suave al descanso superior al completar la 4ª vuelta
    if (lyRef > _cfg.lighthouseDeckY - 1.8) {
      consider(_cfg.lighthouseDeckY);
    }
  }

  // Corredor de entrada al Faro en planta baja (puerta Norte) y salida superior al Mirador
  if (Math.abs(ldx) <= 1.25 && ldz <= 0 && lr <= _cfg.lhGalleryR + 0.15) {
    consider(_cfg.patioY);
    if (lyRef > _cfg.lighthouseDeckY - 1.8) {
      consider(_cfg.lighthouseDeckY);
    }
  }

  // Mirador / Galería panorámica circular del Faro (y = 23.40, r in [2.05, 4.45])
  if (lr >= 2.05 && lr <= _cfg.lhGalleryR + 0.12) {
    consider(_cfg.lighthouseDeckY);
  }

  if (best > -Infinity) return _baseY + best;
  // Fuera de la huella exacta de la fortaleza (dejar que el terreno del Cerro responda)
  return null;
}

/* ============================================================================
 *  COLISIONES 3D MULTINIVEL (MUROS, BÓVEDAS, PARAPETOS, GARITAS Y FARO)
 * ============================================================================ */
export function collideFortaleza(o, r) {
  if (!_active) return false;
  let lx = o.x - _cx;
  let lz = o.z - _cz;
  if (Math.abs(lx) > 54.0 + r || Math.abs(lz) > 54.0 + r) return false;

  const wy = (o.y != null && Number.isFinite(o.y))
    ? o.y
    : ((GameState.P && GameState.P.y != null) ? GameState.P.y : _baseY);
  const ly = wy - _baseY;

  let hitAny = false;

  // 1. Colliders AABB 3D (muros, bóvedas, parapetos azotea, aljibe, puentes, rampa)
  for (let i = 0; i < _colliders3D.length; i++) {
    const c = _colliders3D[i];
    if (ly + 1.05 <= c[4] || ly >= c[5] - 0.16) continue;
    const curLx = o.x - _cx;
    const curLz = o.z - _cz;
    const clx = curLx < c[0] ? c[0] : curLx > c[2] ? c[2] : curLx;
    const clz = curLz < c[1] ? c[1] : curLz > c[3] ? c[3] : curLz;
    const dx = curLx - clx;
    const dz = curLz - clz;
    if (dx * dx + dz * dz < r * r) {
      hitAny = true;
      if (dx || dz) {
        const d = Math.hypot(dx, dz) || 1;
        o.x = _cx + clx + (dx / d) * r;
        o.z = _cz + clz + (dz / d) * r;
      } else {
        const dl = curLx - c[0], dr = c[2] - curLx;
        const dt = curLz - c[1], db = c[3] - curLz;
        const mn = Math.min(dl, dr, dt, db);
        if (mn === dl) o.x = _cx + c[0] - r;
        else if (mn === dr) o.x = _cx + c[2] + r;
        else if (mn === dt) o.z = _cz + c[1] - r;
        else o.z = _cz + c[3] + r;
      }
    }
  }

  // 2. Muralla exterior estrellada en planta baja (impide atravesar los 4 bastiones desde afuera)
  if (ly < _cfg.rampartY - 0.35) {
    lx = o.x - _cx;
    lz = o.z - _cz;
    const inGateMouth = Math.abs(lx) < _cfg.gateHalfW - 0.15 && lz < -27.5 && lz > -34.5;
    if (!inGateMouth) {
      // Si está fuera del patio interior y toca los segmentos de bastión exteriores
      for (let i = 0; i < _outerPoly2D.length; i++) {
        const j = (i + 1) % _outerPoly2D.length;
        const p0 = _outerPoly2D[i];
        const p1 = _outerPoly2D[j];
        // Saltar boca del portón Norte (segmento 0)
        if (i === 0 && Math.abs(lx) < _cfg.gateHalfW + 0.35) continue;
        const pushed = pushCircleSegment(lx, lz, r, p0[0], p0[1], p1[0], p1[1], 0.45);
        if (pushed) {
          o.x = _cx + pushed[0];
          o.z = _cz + pushed[1];
          lx = pushed[0];
          lz = pushed[1];
          hitAny = true;
        }
      }
    }
  }

  // 3. Parapeto perimetral almenado en nivel Adarve/Bastiones (y in [5.15..7.2])
  if (ly >= _cfg.rampartY - 0.30 && ly <= _cfg.parapetY + 0.60) {
    lx = o.x - _cx;
    lz = o.z - _cz;
    // Verificar si está entrando a alguna de las 4 Garitas (abrir paso al interior de la garita!)
    let nearGarita = false;
    for (let gi = 0; gi < _garitas.length; gi++) {
      const g = _garitas[gi];
      if (Math.hypot(lx - g.x, lz - g.z) < 2.25) {
        nearGarita = true;
        break;
      }
    }
    if (!nearGarita) {
      for (let i = 0; i < _polygonWalls3D.length; i++) {
        const pw = _polygonWalls3D[i];
        const pushed = pushCircleSegment(lx, lz, r, pw.x0, pw.z0, pw.x1, pw.z1, 0.32);
        if (pushed) {
          o.x = _cx + pushed[0];
          o.z = _cz + pushed[1];
          lx = pushed[0];
          lz = pushed[1];
          hitAny = true;
        }
      }
    }

    // 4. Paredes circulares de las 4 Garitas visitables (con puerta abierta mirando al bastión!)
    for (let gi = 0; gi < _garitas.length; gi++) {
      const g = _garitas[gi];
      const dx = lx - g.x;
      const dz = lz - g.z;
      const d = Math.hypot(dx, dz);
      if (d > g.rOut + r + 0.3) continue;
      const ang = Math.atan2(dz, dx);
      const inDoorSector = Math.abs(angleDiff(ang, g.inwardAng)) < 0.46;
      if (inDoorSector) continue;

      const rMid = 0.5 * (g.rIn + g.rOut);
      if (d < rMid) {
        // Adentro de la garita: mantener dentro de rIn
        const maxR = Math.max(0.25, g.rIn - r);
        if (d > maxR && d > 1e-5) {
          o.x = _cx + g.x + (dx / d) * maxR;
          o.z = _cz + g.z + (dz / d) * maxR;
          hitAny = true;
        }
      } else {
        // Afuera de la garita: empujar fuera de rOut
        const minR = g.rOut + r;
        if (d < minR && d > 1e-5) {
          o.x = _cx + g.x + (dx / d) * minR;
          o.z = _cz + g.z + (dz / d) * minR;
          hitAny = true;
        }
      }
    }
  }

  // 5. Faro del Cerro Central: columna central, muro hueco + puerta Norte + baranda Mirador
  lx = o.x - _cx;
  lz = o.z - _cz;
  const ldx = lx - _cfg.lhCx;
  const ldz = lz - _cfg.lhCz;
  const lr = Math.hypot(ldx, ldz);
  if (lr < _cfg.lhGalleryR + r + 0.8 && ly >= _cfg.patioY - 0.5) {
    // 5a. Columna central de la escalera caracol (r <= 0.72)
    if (ly < _cfg.lighthouseDeckY + 0.1) {
      const minNewel = _cfg.lhRNewel + r;
      if (lr < minNewel) {
        const d = lr > 1e-5 ? lr : 1;
        const ux = lr > 1e-5 ? ldx / d : 0;
        const uz = lr > 1e-5 ? ldz / d : -1;
        o.x = _cx + _cfg.lhCx + ux * minNewel;
        o.z = _cz + _cfg.lhCz + uz * minNewel;
        hitAny = true;
      }
    }

    // 5b. Fuste circular hueco del Faro (y = 1.40 .. 23.30)
    if (ly < _cfg.lighthouseDeckY - 0.10) {
      const curDx = o.x - (_cx + _cfg.lhCx);
      const curDz = o.z - (_cz + _cfg.lhCz);
      const curR = Math.hypot(curDx, curDz);
      const inGroundDoor = (ly < _cfg.patioY + 3.1 && Math.abs(curDx) < 0.98 && curDz < 0);
      if (!inGroundDoor) {
        const fracY = Math.max(0, Math.min(1, (ly - _cfg.patioY) / (_cfg.lighthouseDeckY - _cfg.patioY)));
        const rOut = (ly < _cfg.patioY + 3.0 ? 4.10 : (_cfg.lhROutBot + (_cfg.lhROutTop - _cfg.lhROutBot) * fracY));
        const rMid = 0.5 * (_cfg.lhRIn + rOut);
        if (curR < rMid) {
          // Adentro subiendo la caracol -> contener dentro de rIn
          const maxIn = _cfg.lhRIn - r;
          if (curR > maxIn && curR > 1e-5) {
            o.x = _cx + _cfg.lhCx + (curDx / curR) * maxIn;
            o.z = _cz + _cfg.lhCz + (curDz / curR) * maxIn;
            hitAny = true;
          }
        } else {
          // Afuera en el patio -> empujar fuera de rOut
          const minOut = rOut + r;
          if (curR < minOut && curR > 1e-5) {
            o.x = _cx + _cfg.lhCx + (curDx / curR) * minOut;
            o.z = _cz + _cfg.lhCz + (curDz / curR) * minOut;
            hitAny = true;
          }
        }
      }
    } else if (ly >= _cfg.lighthouseDeckY - 0.15 && ly <= _cfg.lighthouseDeckY + 4.5) {
      // 5c. Mirador / Galería superior (y = 23.40): baranda exterior (r <= 4.18) y linterna interior (r >= 2.38)
      const curDx = o.x - (_cx + _cfg.lhCx);
      const curDz = o.z - (_cz + _cfg.lhCz);
      const curR = Math.hypot(curDx, curDz);
      const maxBalc = (_cfg.lhGalleryR - 0.16) - r;
      if (curR > maxBalc && curR < _cfg.lhGalleryR + 1.2 && curR > 1e-5) {
        o.x = _cx + _cfg.lhCx + (curDx / curR) * maxBalc;
        o.z = _cz + _cfg.lhCz + (curDz / curR) * maxBalc;
        hitAny = true;
      }
      const inTopDoor = (Math.abs(curDx) < 0.96 && curDz < 0 && ly < _cfg.lighthouseDeckY + 2.4);
      if (!inTopDoor) {
        const minLantern = 2.36 + r;
        if (curR < minLantern && curR > 1.75 && curR > 1e-5) {
          o.x = _cx + _cfg.lhCx + (curDx / curR) * minLantern;
          o.z = _cz + _cfg.lhCz + (curDz / curR) * minLantern;
          hitAny = true;
        }
      }
    }
  }

  return hitAny;
}

/* ============================================================================
 *  EFECTOS DINÁMICOS NOCTURNOS (HAZ GIRATORIO DEL FARO, FAROLES, BANDERA)
 * ============================================================================ */
function createBeamTexture() {
  const cv = document.createElement('canvas');
  cv.width = 64;
  cv.height = 256;
  const g = cv.getContext('2d');
  const grad = g.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0.0, 'rgba(255, 245, 200, 0.72)');
  grad.addColorStop(0.28, 'rgba(255, 238, 175, 0.34)');
  grad.addColorStop(0.70, 'rgba(255, 232, 160, 0.08)');
  grad.addColorStop(1.0, 'rgba(255, 228, 150, 0.0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 256);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function updateFortalezaDynamic(dt, nightFactor, isOut) {
  if (!_active) return;
  const nf = Math.max(0, Math.min(1, nightFactor || 0));
  _animTime += Math.min(0.1, dt || 0.016);

  // 1. Haz giratorio volumétrico del Faro sobre la bahía y Casabó (visible al atardecer y de noche!)
  if (_beamPivot && _beamMat) {
    _beamPivot.rotation.y += (dt || 0.016) * 0.58;
    const beamAlpha = isOut ? Math.max(0, (nf - 0.12) / 0.88) : 0;
    _beamPivot.visible = beamAlpha > 0.01;
    _beamMat.opacity = beamAlpha * 0.36;
  }

  // 2. Pulso del lente Fresnel central del faro
  if (_beaconMat) {
    const pulse = 0.85 + 0.35 * Math.sin(_animTime * 3.8);
    _beaconMat.emissiveIntensity = (1.4 + nf * 3.6) * pulse;
  }
  if (_beaconMesh) {
    const s = 1.0 + 0.06 * Math.sin(_animTime * 3.8) * (0.4 + nf * 0.6);
    _beaconMesh.scale.setScalar(s);
  }

  // 3. Faroles coloniales cálidos (se encienden progresivamente al caer el sol)
  for (let i = 0; i < _lanternMats.length; i++) {
    const entry = _lanternMats[i];
    entry.mat.emissiveIntensity = entry.base * (0.28 + nf * 1.45);
  }
  if (_nightPointLight) {
    _nightPointLight.intensity = (isOut && nf > 0.15) ? (nf * 2.8) : 0;
  }

  // 4. Bandera de Uruguay ondeando suavemente con el viento de la cima del Cerro
  if (_flagMesh && _flagBasePos) {
    const geo = _flagMesh.geometry;
    const pos = geo.attributes.position;
    if (pos && _flagBasePos.length === pos.count * 3) {
      const t = _animTime * 3.4;
      for (let i = 0; i < pos.count; i++) {
        const bx = _flagBasePos[i * 3];
        const by = _flagBasePos[i * 3 + 1];
        const bz = _flagBasePos[i * 3 + 2];
        // Distancia al mástil (x ~ 2.95) controla amplitud de ondeo
        const dist = Math.max(0, bx - 3.0);
        const wave = Math.sin(dist * 1.8 - t) * 0.11 * dist;
        pos.setXYZ(i, bx, by, bz + wave);
      }
      pos.needsUpdate = true;
    }
  }
}

/* ============================================================================
 *  CONSTRUCCIÓN, CARGA DEL GLB Y METADATOS EN WORLD_ROOT
 * ============================================================================ */
export function buildFortaleza(ctx) {
  const {
    cx = _cfg.x,
    cz = _cfg.z,
    baseY = _cfg.baseY,
    attachAsyncLandmarkMesh,
    WORLD_ROOT,
    GraphicsController,
    updateWorldChunks,
    DOORS,
    LM,
    sp,
    worldRefs,
  } = ctx;

  _cx = cx;
  _cz = cz;
  _baseY = baseY;
  _cfg.x = cx;
  _cfg.z = cz;
  _cfg.baseY = baseY;
  _cfg.coliseoDoorWorld = { x: cx + 17.6, z: cz + 3.0 };

  _colliders3D = buildFallbackColliders();
  _polygonWalls3D = [];
  for (let i = 0; i < _outerPoly2D.length; i++) {
    const j = (i + 1) % _outerPoly2D.length;
    _polygonWalls3D.push({
      x0: _outerPoly2D[i][0], z0: _outerPoly2D[i][1],
      x1: _outerPoly2D[j][0], z1: _outerPoly2D[j][1],
      y0: _cfg.rampartY, y1: _cfg.parapetY + 0.5,
    });
  }
  _lanternMats = [];
  _beaconMat = null;
  _beaconMesh = null;
  _flagMesh = null;
  _flagBasePos = null;
  _active = true;

  // Publicar referencia global para minimapa / intro / editor
  GameState.world.fortaleza = {
    x: cx,
    z: cz,
    baseY,
    plazaY: baseY + _cfg.plazaY,
    patioY: baseY + _cfg.patioY,
    rampartY: baseY + _cfg.rampartY,
    lighthouseDeckY: baseY + _cfg.lighthouseDeckY,
  };

  // Cargar metadatos exactos exportados desde Blender (colliders3D, escaleras, muros poligonales)
  if (typeof fetch === 'function') {
    fetch(_cfg.json)
      .then(r => (r.ok ? r.json() : null))
      .then(meta => {
        if (!meta) return;
        if (Array.isArray(meta.colliders3D) && meta.colliders3D.length) {
          _colliders3D = meta.colliders3D;
        }
        if (Array.isArray(meta.polygonWalls3D) && meta.polygonWalls3D.length) {
          _polygonWalls3D = meta.polygonWalls3D;
        }
        if (meta.starFort && Array.isArray(meta.starFort.outerPoly2D) && meta.starFort.outerPoly2D.length) {
          _outerPoly2D = meta.starFort.outerPoly2D;
        }
        if (meta.starFort && Array.isArray(meta.starFort.garitas) && meta.starFort.garitas.length) {
          _garitas = meta.starFort.garitas;
        }
        if (Array.isArray(meta.stairs) && meta.stairs.length) {
          _stairs = meta.stairs;
        }
        if (Array.isArray(meta.bridges) && meta.bridges.length) {
          _bridges = meta.bridges;
        }
      })
      .catch(() => {});
  }

  // Contenedor 3D del modelo GLB + haz del faro
  const holder = new THREE.Group();
  holder.position.set(cx, baseY, cz);
  WORLD_ROOT.add(holder);

  // Haz de luz giratorio volumétrico doble del Faro del Cerro (2 conos opuestos de 115 m!)
  const beamPivot = new THREE.Group();
  beamPivot.position.set(_cfg.lhCx, _cfg.lighthouseBeaconY, _cfg.lhCz);
  const beamTex = createBeamTexture();
  const beamMat = new THREE.MeshBasicMaterial({
    map: beamTex,
    color: 0xfff3be,
    transparent: true,
    opacity: 0.0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const coneGeo = new THREE.ConeGeometry(16.0, 118.0, 20, 1, true);
  // Orientar vértice del cono en el centro del faro y proyectar horizontalmente hacia afuera
  coneGeo.translate(0, -59.0, 0);
  coneGeo.rotateX(Math.PI * 0.5);
  const beam1 = new THREE.Mesh(coneGeo, beamMat);
  beam1.rotation.x = 0.08; // Leve inclinación hacia la bahía/Casabó
  const beam2 = new THREE.Mesh(coneGeo, beamMat);
  beam2.rotation.y = Math.PI;
  beam2.rotation.x = -0.08;
  beamPivot.add(beam1, beam2);
  beamPivot.visible = false;
  holder.add(beamPivot);
  _beamPivot = beamPivot;
  _beamMat = beamMat;

  // Luz puntual cálida central del patio de noche (0 costo de día)
  const patioLight = new THREE.PointLight(0xffb85c, 0, 34, 1.8);
  patioLight.position.set(_cfg.pavCx, _cfg.patioY + 5.2, _cfg.pavCz);
  holder.add(patioLight);
  _nightPointLight = patioLight;

  // Carga asíncrona del GLB exportado desde Blender 5.3
  const loadGlb = (tries = 0) => {
    if (typeof THREE.GLTFLoader === 'undefined') {
      if (tries < 60) setTimeout(() => loadGlb(tries + 1), 150);
      else console.warn('GLTFLoader no disponible para', _cfg.glb);
      return;
    }
    const loader = new THREE.GLTFLoader();
    loader.load(
      _cfg.glb,
      gl => {
        const root = gl.scene;
        root.traverse(o => {
          if (!o.isMesh) return;

          const isBeacon = /Lighthouse_Beacon_Core/i.test(o.name);
          const isLantern = /Colonial_Lanterns_Emissive/i.test(o.name);
          const isGlass = /Lantern_Glazing/i.test(o.name);
          const isFlag = /Uruguay_Flag/i.test(o.name);

          o.castShadow = !isBeacon && !isLantern && !isGlass;
          o.receiveShadow = !isBeacon && !isLantern;

          const mats = Array.isArray(o.material) ? o.material : [o.material];
          for (const mat of mats) {
            if (!mat) continue;
            if (isBeacon || /Lighthouse_Beacon/i.test(mat.name || '')) {
              mat.emissive = mat.emissive || new THREE.Color(0xfff0a8);
              mat.emissiveIntensity = 3.2;
              _beaconMat = mat;
              _beaconMesh = o;
              if (worldRefs) worldRefs.lighthouseBeacon = o;
            } else if (isLantern || /Lantern_Glow/i.test(mat.name || '')) {
              mat.emissive = mat.emissive || new THREE.Color(0xffbe55);
              const baseInt = Math.max(mat.emissiveIntensity || 1.8, 1.8);
              mat.emissiveIntensity = baseInt;
              if (!_lanternMats.some(e => e.mat === mat)) {
                _lanternMats.push({ mat, base: baseInt });
              }
            } else if (isGlass || /Lantern_Glass/i.test(mat.name || '')) {
              mat.transparent = true;
              mat.opacity = 0.36;
              mat.depthWrite = false;
              mat.side = THREE.DoubleSide;
            }
          }

          if (isFlag && o.geometry && o.geometry.attributes && o.geometry.attributes.position) {
            _flagMesh = o;
            _flagBasePos = new Float32Array(o.geometry.attributes.position.array);
          }

          if (typeof attachAsyncLandmarkMesh === 'function') {
            attachAsyncLandmarkMesh(_cfg.id, o, o.castShadow);
          }
        });

        holder.add(root);

        if (typeof updateWorldChunks === 'function' && GameState.P) {
          updateWorldChunks(GameState.P.x, GameState.P.z, !!GameState.O.perf, true);
        }
        if (GraphicsController && GraphicsController.markDirty) {
          GraphicsController.markDirty();
        }
      },
      undefined,
      err => console.warn('Error cargando', _cfg.glb, err)
    );
  };
  loadGlb();

  // Puerta del Coliseo de la Fortaleza reubicada dentro de la Sala Abovedada Este Central
  if (Array.isArray(DOORS)) {
    DOORS.push({
      x: cx + 17.6,
      z: cz + 3.0,
      i: 7,
      n: 'COLISEO DE LA FORTALEZA',
      p: 0,
      outX: cx + 16.2,
      outZ: cz + 3.0,
      outA: -Math.PI * 0.5,
    });
  }

  if (Array.isArray(LM)) LM.push({ n: 'Fortaleza del Cerro', x: cx, z: cz });
  if (Array.isArray(sp)) sp.push([cx, cz, 0x6b6052, 1]);

  return holder;
}
