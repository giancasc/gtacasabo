/* ===== src/entities/busSystem.js — Sistema integral de ómnibus STM (Cutcsa 561) ===== */
import { GameState, PERSON_SCALE, cl, pick, rnd } from '../state.js';
import { S, markShared } from '../graphics.js';
import { onSlab, queryRoad } from '../world.js';
import { hit } from '../physics.js';
import { animateHumanoid, createHumanoid } from '../humanoid.js';

export const BUS_FARE = 50;
export const BUS_TERMINAL_WAIT_SEC = 120; // 2 minutos reales
export const BUS_HAIL_WAIT_SEC = 12;
export const BUS_FLOOR_LOW_Y = 0.315;  // Piso bajo delantero real (Mat_Interior_Floor del GLB cutcsa_561)
export const BUS_FLOOR_HIGH_Y = 0.602; // Piso elevado trasero real (detrás del escalón)
export const BUS_CEIL_Y = 2.444;       // Techo interior real (Mat_Interior_Ceil del GLB cutcsa_561)
export const BUS_FRONT_DOOR_Z = 3.85;
export const BUS_REAR_DOOR_Z = 0.25;
export const BUS_DOOR_X = -0.80;
const BUS_HALF_W = 1.12;
const BUS_HALF_L = 5.05;
const DOOR_OPEN_ANGLE = 1.36; // ~78° según keyframes DoorFL_Open / DoorFR_Open del GLB

/* 6 líneas STM asignadas en orden a runtime.buses[0..5] */
export const BUS_LINES = [
  {
    line: '125',
    dest: 'TERM. CERRO',
    origin: 'CASABÓ OESTE',
    label: '125 · Casabó Oeste ⇄ Terminal Cerro',
    bayIdx: 1, // E2
    color: '#22c55e',
    legs: [
      'comercio_oeste', 'rotonda', 'comercio_este', 'empalme_villa_grecia',
      'vc_ew_3', 'vc_ns_4', 'vc_ew_0', 'vc_tc_ramirez',
      '__TERMINAL__',
      'vc_tc_ramirez', 'vc_ew_0', 'vc_ns_0', 'empalme_villa_norte',
      'camino_lomas', 'circunvalacion_so', 'comercio_oeste'
    ]
  },
  {
    line: '163',
    dest: 'TERM. CERRO',
    origin: 'COMERCIO ESTE',
    label: '163 · Comercio Este ⇄ Terminal Cerro',
    bayIdx: 3, // E4
    color: '#38bdf8',
    legs: [
      'comercio_este', 'rotonda', 'bulevar_norte', 'camino_lomas',
      'conector_ne', 'empalme_villa_norte', 'vc_ew_1', 'vc_ns_5', 'vc_tc_ramirez',
      '__TERMINAL__',
      'vc_tc_ramirez', 'vc_ew_0', 'vc_ns_2', 'vc_ew_3',
      'empalme_villa_grecia', 'comercio_este'
    ]
  },
  {
    line: '185',
    dest: 'TERM. CERRO',
    origin: 'ESTADIO',
    label: '185 · Estadio / Circunv. ⇄ Terminal Cerro',
    bayIdx: 5, // E6
    color: '#f59e0b',
    legs: [
      'circunvalacion_so', 'acceso_fortaleza_azul', 'empalme_fortaleza_villa',
      'vc_ew_8', 'vc_ns_3', 'vc_ew_0', 'vc_tc_ramirez',
      '__TERMINAL__',
      'vc_tc_ramirez', 'vc_ew_0', 'vc_ns_1', 'vc_ew_4',
      'empalme_villa_centro', 'comercio_este', 'rotonda', 'avenida_estadio', 'circunvalacion_so'
    ]
  },
  {
    line: '306',
    dest: 'TERM. CERRO',
    origin: 'VILLA CERRO',
    label: '306 · Villa del Cerro ⇄ Terminal Cerro',
    bayIdx: 7, // E8
    color: '#a855f7',
    legs: [
      'vc_ns_1', 'vc_ew_6', 'vc_u_norte', 'vc_u_este', 'vc_u_sur', 'vc_ns_5', 'vc_tc_ramirez',
      '__TERMINAL__',
      'vc_tc_ramirez', 'vc_ew_0', 'vc_ns_1'
    ]
  },
  {
    line: 'L17',
    dest: 'TERM. CERRO',
    origin: 'RAMBLA SUIZA',
    label: 'L17 · Rambla Suiza ⇄ Terminal Cerro',
    bayIdx: 9, // E10
    color: '#ef4444',
    legs: [
      'vc_ew_14', 'vc_ns_5', 'vc_ew_10', 'vc_ns_4', 'vc_ew_0', 'vc_tc_ramirez',
      '__TERMINAL__',
      'vc_tc_ramirez', 'vc_ew_0', 'vc_ns_0', 'vc_ew_14'
    ]
  },
  {
    line: '195',
    dest: 'TERM. CERRO',
    origin: 'PLAYA CERRO',
    label: '195 · Playa del Cerro ⇄ Terminal Cerro',
    bayIdx: 11, // E12
    color: '#14b8a6',
    legs: [
      'calle_nueva_6', 'calle_nueva_7', 'rambla_gurvich', 'avenida_estadio',
      'rotonda', 'comercio_este', 'bajada_este_cerro', 'vc_ew_5', 'vc_ns_3', 'vc_ew_0', 'vc_tc_ramirez',
      '__TERMINAL__',
      'vc_tc_ramirez', 'vc_ew_0', 'vc_ns_2', 'vc_ew_14', 'rambla_gurvich', 'calle_nueva_6'
    ]
  }
];

/* Tabla de asientos calibrada 1:1 contra los clusters reales de Mat_Seat_Blue en cutcsa_561.glb */
export const BUS_SEATS = [
  // Zona delantera (piso bajo: localY = 0.315, cojín azul top = 0.70)
  { id: 0,  label: '1A (Vent. izq.)',   lx:  0.72, lz:  1.95, seatY: 0.70 },
  { id: 1,  label: '1B (Pasillo izq.)', lx:  0.32, lz:  1.95, seatY: 0.70 },
  { id: 2,  label: '1C (Vent. der.)',   lx: -0.77, lz:  1.95, seatY: 0.70 },
  { id: 3,  label: '2A (Vent. izq.)',   lx:  0.72, lz:  1.18, seatY: 0.70 },
  { id: 4,  label: '2C (Vent. der.)',   lx: -0.77, lz:  1.18, seatY: 0.70 },
  // Zona trasera elevada (piso alto: localY = 0.602, cojín azul top = 0.99; fila sobre rueda = 1.15)
  { id: 5,  label: '3A (Vent. izq.)',   lx:  0.72, lz: -1.41, seatY: 0.99 },
  { id: 6,  label: '3B (Pasillo izq.)', lx:  0.30, lz: -1.41, seatY: 0.99 },
  { id: 7,  label: '3C (Pasillo der.)', lx: -0.30, lz: -1.41, seatY: 0.99 },
  { id: 8,  label: '3D (Vent. der.)',   lx: -0.72, lz: -1.41, seatY: 0.99 },
  { id: 9,  label: '4A (Vent. izq.)',   lx:  0.72, lz: -1.99, seatY: 0.99 },
  { id: 10, label: '4B (Pasillo izq.)', lx:  0.30, lz: -1.99, seatY: 0.99 },
  { id: 11, label: '4C (Pasillo der.)', lx: -0.30, lz: -1.99, seatY: 0.99 },
  { id: 12, label: '4D (Vent. der.)',   lx: -0.72, lz: -1.99, seatY: 0.99 },
  { id: 13, label: '5A (Rueda izq.)',   lx:  0.72, lz: -2.57, seatY: 1.15 },
  { id: 14, label: '5B (Pasillo izq.)', lx:  0.30, lz: -2.57, seatY: 1.15 },
  { id: 15, label: '5C (Pasillo der.)', lx: -0.30, lz: -2.57, seatY: 1.15 },
  { id: 16, label: '5D (Rueda der.)',   lx: -0.72, lz: -2.57, seatY: 1.15 },
  { id: 17, label: '6A (Vent. izq.)',   lx:  0.72, lz: -3.41, seatY: 0.99 },
  { id: 18, label: '6B (Pasillo izq.)', lx:  0.30, lz: -3.41, seatY: 0.99 },
  { id: 19, label: '6C (Pasillo der.)', lx: -0.30, lz: -3.41, seatY: 0.99 },
  { id: 20, label: '6D (Vent. der.)',   lx: -0.72, lz: -3.41, seatY: 0.99 },
  { id: 21, label: '7A (Vent. izq.)',   lx:  0.72, lz: -3.99, seatY: 0.99 },
  { id: 22, label: '7B (Pasillo izq.)', lx:  0.30, lz: -3.99, seatY: 0.99 },
  { id: 23, label: '7C (Pasillo der.)', lx: -0.30, lz: -3.99, seatY: 0.99 },
  { id: 24, label: '7D (Vent. der.)',   lx: -0.72, lz: -3.99, seatY: 0.99 },
  // Banco trasero (cojín top = 0.99)
  { id: 25, label: 'Fondo izq.',        lx:  0.72, lz: -4.55, seatY: 0.99 },
  { id: 26, label: 'Fondo centro izq.', lx:  0.28, lz: -4.55, seatY: 0.99 },
  { id: 27, label: 'Fondo centro der.', lx: -0.28, lz: -4.55, seatY: 0.99 },
  { id: 28, label: 'Fondo der.',        lx: -0.72, lz: -4.55, seatY: 0.99 }
];

const NPC_SHIRTS = [0x2c3e50, 0xc0392b, 0x2980b9, 0x27ae60, 0x8e44ad, 0xd35400, 0x16a085, 0xecf0f1, 0xf39c12, 0x34495e];
const NPC_PANTS = [0x1e293b, 0x2c3e50, 0x374151, 0x4b5563, 0x1f2937, 0x3e2723];
const NPC_SKINS = [0xe0ac69, 0xd9a066, 0xc68642, 0xf1c27d, 0x8d5524];

const _tmpVec = new THREE.Vector3();
const _poseTmp = { x: 0, z: 0, a: 0, curv: 0, halfW: 5.3, laneOff: 2.2, maxSpd: 9.8, isTerminalBay: false };
const _hailProbe = { x: 0, z: 0, halfW: 5.3, laneOff: 2.2, maxSpd: 9.8, isTerminalBay: false };
let _buses = [];
let _ledTextures = new Map();
let _hooksRegistered = false;

/* ---------- Helpers de coordenadas 3D exactas del ómnibus ---------- */
function wrapAng(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

/* Perfil real del piso interior del Cutcsa 561 (bajo adelante, escalón central, alto atrás) */
export function getBusFloorY(lz) {
  if (lz >= -0.44) return BUS_FLOOR_LOW_Y;
  if (lz <= -0.76) return BUS_FLOOR_HIGH_Y;
  const t = cl((-0.44 - lz) / 0.32, 0, 1);
  const s = t * t * (3 - 2 * t);
  return BUS_FLOOR_LOW_Y + (BUS_FLOOR_HIGH_Y - BUS_FLOOR_LOW_Y) * s;
}

/* Transformación 3D exacta usando matrixWorld del mesh real v.m (incluye drawY, pendiente, balanceo, pitch, roll y yaw) */
function busLocalToWorldMatrix(v, lx, ly, lz, outVec) {
  if (v && v.m) {
    v.m.updateMatrixWorld(true);
    return outVec.set(lx, ly, lz).applyMatrix4(v.m.matrixWorld);
  }
  const cs = Math.cos((v && v.a) || 0);
  const sn = Math.sin((v && v.a) || 0);
  const gx = (v && v.x) || 0;
  const gz = (v && v.z) || 0;
  return outVec.set(gx + cs * lx + sn * lz, onSlab(gx, gz) + ly, gz - sn * lx + cs * lz);
}

/* Polígono caminable estricto del pasillo y vestíbulos de puertas (impide salirse por paredes/parabrisas) */
function clampToBusAisle(lx, lz) {
  const z = cl(lz, -4.15, 3.72);
  let minX = -0.22;
  const maxX = 0.22;
  if (z >= 2.85 && z <= 3.72) minX = -0.80;      // vestíbulo puerta delantera
  else if (z >= -0.30 && z <= 0.75) minX = -0.80; // vestíbulo puerta trasera / media
  return { lx: cl(lx, minX, maxX), lz: z };
}

/* ---------- Compilador directo de circuitos cerrados por longitud de arco (sin Dijkstra, cero giros en círculo) ---------- */
function wrapS(s, total) {
  if (!(total > 0)) return 0;
  let r = s % total;
  if (r < 0) r += total;
  return r;
}

function forwardDistS(sFrom, sTo, total) {
  if (!(total > 0)) return 0;
  let d = (sTo - sFrom) % total;
  if (d < 0) d += total;
  return d;
}

function findClosestPair(rtA, rtB) {
  let bestD = 1e15, ia = 0, ib = 0;
  const paList = rtA.pts, pbList = rtB.pts;
  for (let i = 0; i < paList.length; i++) {
    const ax = paList[i][0], az = paList[i][1];
    for (let j = 0; j < pbList.length; j++) {
      const dx = ax - pbList[j][0], dz = az - pbList[j][1];
      const d2 = dx * dx + dz * dz;
      if (d2 < bestD) { bestD = d2; ia = i; ib = j; }
    }
  }
  return { ia, ib, dist: Math.sqrt(bestD) };
}

function nearestPtIdxOnRoute(rt, x, z) {
  let best = 0, bd2 = 1e15;
  const pts = rt.pts;
  for (let i = 0; i < pts.length; i++) {
    const dx = pts[i][0] - x, dz = pts[i][1] - z;
    const d2 = dx * dx + dz * dz;
    if (d2 < bd2) { bd2 = d2; best = i; }
  }
  return best;
}

function sliceRoutePts(rt, i0, i1) {
  const pts = rt.pts;
  const n = pts.length;
  const res = [];
  if (!n) return res;
  if (rt.closed) {
    const fwd = (i1 - i0 + n) % n;
    const bwd = (i0 - i1 + n) % n;
    const step = fwd <= bwd ? 1 : -1;
    const cnt = Math.min(fwd, bwd);
    for (let k = 0; k <= cnt; k++) {
      const p = pts[(i0 + step * k + n) % n];
      res.push({ cx: p[0], cz: p[1], width: rt.width || 10.6 });
    }
  } else {
    const step = i1 >= i0 ? 1 : -1;
    for (let k = i0; ; k += step) {
      const p = pts[k];
      res.push({ cx: p[0], cz: p[1], width: rt.width || 10.6 });
      if (k === i1) break;
    }
  }
  return res;
}

function buildTerminalCerroLoopPoints(bayIdx) {
  const bIdx = cl(bayIdx | 0, 0, 12);
  const bayCx = 423.0 + bIdx * 5.4;
  const bayCz = -259.25;
  const stopX = bayCx - 0.55;
  const stopZ = bayCz - 0.55;
  const entryX = Math.max(418.0, bayCx - 7.8);
  const exitX = Math.min(489.0, bayCx + 7.4);
  const pts = [
    // Entrada desde vc_tc_ramirez [492, -168] subiendo por calle_nueva (borde Este)
    { x: 494.3, z: -172.0, halfW: 6.4, maxSpd: 7.5, fixed: true },
    { x: 494.4, z: -182.0, halfW: 6.4, maxSpd: 7.5, fixed: true },
    { x: 500.2, z: -204.0, halfW: 6.4, maxSpd: 7.0, fixed: true },
    { x: 506.0, z: -226.4, halfW: 6.4, maxSpd: 6.5, fixed: true },
    { x: 504.2, z: -236.0, halfW: 6.4, maxSpd: 5.8, fixed: true },
    // Dobla Oeste por calle_nueva (norte de Manzana Este)
    { x: 491.6, z: -244.4, halfW: 6.4, maxSpd: 6.5, fixed: true },
    { x: 454.0, z: -244.4, halfW: 6.4, maxSpd: 7.0, fixed: true },
    { x: 415.6, z: -244.4, halfW: 6.4, maxSpd: 6.2, fixed: true },
    // Sigue por calle_nueva_2 hacia el Oeste y rodea por calle_nueva_5 al Norte de Isla Norte
    { x: 405.6, z: -244.4, halfW: 6.4, maxSpd: 5.8, fixed: true },
    { x: 398.0, z: -250.2, halfW: 6.4, maxSpd: 5.5, fixed: true },
    { x: 392.0, z: -258.5, halfW: 6.4, maxSpd: 5.2, fixed: true },
    { x: 405.9, z: -271.5, halfW: 6.4, maxSpd: 5.5, fixed: true },
    { x: 415.6, z: -274.2, halfW: 6.4, maxSpd: 5.5, fixed: true },
    // Entra a la pista Norte de Isla Norte (z = -267.0, libre de los faroles en z = -263.8)
    { x: 418.8, z: -267.0, halfW: 4.5, maxSpd: 5.2, fixed: true, isTerminalBay: true }
  ];
  if (entryX > 424.0) {
    for (let x = 425.0; x < entryX; x += 8.0) {
      pts.push({ x, z: -267.0, halfW: 4.5, maxSpd: 5.0, fixed: true, isTerminalBay: true });
    }
  }
  pts.push({ x: entryX, z: -267.0, halfW: 4.5, maxSpd: 4.2, fixed: true, isTerminalBay: true });
  // Entrada diagonal 45° a la dársena asignada
  pts.push({ x: bayCx - 3.9, z: bayCz - 3.9, halfW: 4.5, maxSpd: 3.4, fixed: true, isTerminalBay: true });
  pts.push({
    x: stopX,
    z: stopZ,
    halfW: 4.5,
    maxSpd: 2.8,
    fixed: true,
    isTerminalStop: true,
    isTerminalBay: true,
    waitSec: BUS_TERMINAL_WAIT_SEC,
    heading: Math.PI / 4
  });
  // Salida diagonal hacia la pista asfaltada Sur de Isla Norte (z = -251.5)
  pts.push({ x: bayCx + 3.6, z: bayCz + 3.6, halfW: 4.5, maxSpd: 3.6, fixed: true, isTerminalBay: true });
  pts.push({ x: exitX, z: -251.5, halfW: 4.5, maxSpd: 4.6, fixed: true, isTerminalBay: true });
  for (let x = exitX + 8.5; x < 489.0; x += 8.5) {
    pts.push({ x, z: -251.5, halfW: 4.5, maxSpd: 5.5, fixed: true, isTerminalBay: true });
  }
  pts.push({ x: 490.0, z: -251.2, halfW: 4.5, maxSpd: 5.0, fixed: true, isTerminalBay: true });
  // Curva limpia esquivando Despacho (497,-259.4) y árbol (496.6,-254.6) hacia calle_nueva
  pts.push({ x: 496.4, z: -244.0, halfW: 6.0, maxSpd: 5.0, fixed: true, isTerminalBay: true });
  pts.push({ x: 500.2, z: -236.0, halfW: 6.4, maxSpd: 5.2, fixed: true });
  // Bajada por calle_nueva (carril derecho Oeste) hacia vc_tc_ramirez [492, -168]
  pts.push({ x: 501.4, z: -226.4, halfW: 6.4, maxSpd: 6.2, fixed: true });
  pts.push({ x: 495.6, z: -204.0, halfW: 6.4, maxSpd: 6.8, fixed: true });
  pts.push({ x: 489.6, z: -182.0, halfW: 6.4, maxSpd: 7.2, fixed: true });
  pts.push({ x: 489.6, z: -170.0, halfW: 6.4, maxSpd: 7.5, fixed: true });
  return pts;
}

function buildBusLoopSpline(lineDef) {
  const routes = (GameState.world.mapRoutes || []).filter(r => r && r.pts && r.pts.length >= 2);
  const routeMap = new Map();
  for (const rt of routes) routeMap.set(rt.name, rt);

  const termIdx = lineDef.legs.indexOf('__TERMINAL__');
  const outbound = lineDef.legs.slice(0, termIdx >= 0 ? termIdx : lineDef.legs.length).filter(n => routeMap.has(n));
  const inbound = termIdx >= 0 ? lineDef.legs.slice(termIdx + 1).filter(n => routeMap.has(n)) : [];

  const rawLoop = [];
  const pushRoadSlice = (slice) => {
    for (let k = 0; k < slice.length; k++) {
      const p = slice[k];
      if (rawLoop.length > 0 && !rawLoop[rawLoop.length - 1].fixed) {
        const prev = rawLoop[rawLoop.length - 1];
        if (Math.hypot(p.cx - prev.cx, p.cz - prev.cz) < 1.2) continue;
      }
      rawLoop.push({ cx: p.cx, cz: p.cz, halfW: (p.width || 10.6) * 0.5, maxSpd: 9.8, fixed: false });
    }
  };

  if (outbound.length >= 2 && inbound.length >= 2 && routeMap.has('vc_tc_ramirez')) {
    const rtFirst = routeMap.get(outbound[0]);
    const rtBeforeFirst = routeMap.get(inbound[inbound.length - 2]);
    const pStart = findClosestPair(rtBeforeFirst, rtFirst);
    let curIdx = pStart.ib;

    // Tramo de ida: outbound[0] -> ... -> vc_tc_ramirez
    for (let i = 0; i < outbound.length - 1; i++) {
      const rA = routeMap.get(outbound[i]);
      const rB = routeMap.get(outbound[i + 1]);
      const pair = findClosestPair(rA, rB);
      pushRoadSlice(sliceRoutePts(rA, curIdx, pair.ia));
      curIdx = pair.ib;
    }
    const ram = routeMap.get('vc_tc_ramirez');
    const termEntryIdx = nearestPtIdxOnRoute(ram, 492, -168);
    pushRoadSlice(sliceRoutePts(ram, curIdx, termEntryIdx));

    // Circuito Terminal del Cerro Isla Norte (dársena asignada, espera 120s)
    const termPts = buildTerminalCerroLoopPoints(lineDef.bayIdx);
    for (const tp of termPts) {
      rawLoop.push({
        x: tp.x, z: tp.z, cx: tp.x, cz: tp.z,
        halfW: tp.halfW, maxSpd: tp.maxSpd, fixed: true,
        isTerminalBay: !!tp.isTerminalBay,
        isTerminalStop: !!tp.isTerminalStop,
        waitSec: tp.waitSec || 0,
        heading: tp.heading != null ? tp.heading : null
      });
    }

    // Tramo de vuelta: vc_tc_ramirez -> ... -> inicio exacto de outbound[0]
    curIdx = termEntryIdx;
    for (let i = 0; i < inbound.length - 1; i++) {
      const rA = routeMap.get(inbound[i]);
      const rB = routeMap.get(inbound[i + 1]);
      const pair = findClosestPair(rA, rB);
      pushRoadSlice(sliceRoutePts(rA, curIdx, pair.ia));
      curIdx = pair.ib;
    }
  } else {
    for (const tp of buildTerminalCerroLoopPoints(lineDef.bayIdx)) {
      rawLoop.push({
        x: tp.x, z: tp.z, cx: tp.x, cz: tp.z,
        halfW: tp.halfW, maxSpd: tp.maxSpd, fixed: true,
        isTerminalBay: !!tp.isTerminalBay,
        isTerminalStop: !!tp.isTerminalStop,
        waitSec: tp.waitSec || 0,
        heading: tp.heading != null ? tp.heading : null
      });
    }
  }

  // Aplicar desplazamiento al carril derecho solo en puntos de calle (no en los puntos calibrados de Terminal)
  const n0 = rawLoop.length;
  const laned = [];
  for (let i = 0; i < n0; i++) {
    const p = rawLoop[i];
    if (p.fixed) {
      laned.push({
        x: p.x, z: p.z, halfW: p.halfW, laneOff: 0, maxSpd: p.maxSpd,
        isTerminalBay: !!p.isTerminalBay, isTerminalStop: !!p.isTerminalStop,
        waitSec: p.waitSec || 0, heading: p.heading
      });
    } else {
      const pPrev = rawLoop[(i - 1 + n0) % n0];
      const pNext = rawLoop[(i + 1) % n0];
      const dx = (pNext.cx ?? pNext.x) - (pPrev.cx ?? pPrev.x);
      const dz = (pNext.cz ?? pNext.z) - (pPrev.cz ?? pPrev.z);
      const len = Math.hypot(dx, dz) || 1;
      const tx = dx / len, tz = dz / len;
      const laneOff = Math.min(2.35, (p.halfW || 5.3) * 0.44);
      laned.push({
        x: p.cx - tz * laneOff,
        z: p.cz + tx * laneOff,
        halfW: p.halfW || 5.3,
        laneOff,
        maxSpd: p.maxSpd || 9.8,
        isTerminalBay: false,
        isTerminalStop: false,
        waitSec: 0,
        heading: null
      });
    }
  }

  // Suavizado ligero de esquinas (2 pasadas) preservando los puntos de dársena y parada en Terminal
  let pts = laned;
  for (let pass = 0; pass < 2; pass++) {
    const n = pts.length;
    const nextPts = new Array(n);
    for (let i = 0; i < n; i++) {
      const cur = pts[i];
      if (cur.isTerminalStop || cur.isTerminalBay) {
        nextPts[i] = cur;
        continue;
      }
      const prev = pts[(i - 1 + n) % n];
      const next = pts[(i + 1) % n];
      nextPts[i] = {
        x: prev.x * 0.22 + cur.x * 0.56 + next.x * 0.22,
        z: prev.z * 0.22 + cur.z * 0.56 + next.z * 0.22,
        halfW: cur.halfW,
        laneOff: cur.laneOff,
        maxSpd: cur.maxSpd,
        isTerminalBay: false,
        isTerminalStop: false,
        waitSec: 0,
        heading: null
      };
    }
    pts = nextPts;
  }

  // Eliminar puntos demasiado juntos (sin borrar nunca la parada de Terminal)
  const clean = [];
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    if (clean.length > 0 && !p.isTerminalStop) {
      const prev = clean[clean.length - 1];
      if (Math.hypot(p.x - prev.x, p.z - prev.z) < 0.8) continue;
    }
    clean.push(p);
  }

  // Construir tabla acumulada de longitud de arco (bucle cerrado exacto)
  const n = clean.length;
  const cumS = new Float64Array(n + 1);
  let totalLen = 0;
  let terminalStopS = -1;
  let terminalStopHeading = Math.PI / 4;
  let terminalWaitSec = BUS_TERMINAL_WAIT_SEC;

  for (let i = 0; i < n; i++) {
    cumS[i] = totalLen;
    if (clean[i].isTerminalStop) {
      terminalStopS = totalLen;
      if (clean[i].heading != null) terminalStopHeading = clean[i].heading;
      terminalWaitSec = clean[i].waitSec || BUS_TERMINAL_WAIT_SEC;
    }
    const a = clean[i];
    const b = clean[(i + 1) % n];
    totalLen += Math.hypot(b.x - a.x, b.z - a.z);
  }
  cumS[n] = totalLen;

  return { pts: clean, cumS, totalLen, terminalStopS, terminalStopHeading, terminalWaitSec };
}

function sampleSplineRaw(spline, s, out) {
  const { pts, cumS, totalLen } = spline;
  const n = pts.length;
  const sw = wrapS(s, totalLen);
  let lo = 0, hi = n - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (cumS[mid] <= sw) lo = mid;
    else hi = mid - 1;
  }
  const s0 = cumS[lo], s1 = cumS[lo + 1];
  const t = s1 > s0 ? (sw - s0) / (s1 - s0) : 0;
  const p0 = pts[lo];
  const p1 = pts[(lo + 1) % n];
  out.x = p0.x + (p1.x - p0.x) * t;
  out.z = p0.z + (p1.z - p0.z) * t;
  out.halfW = p0.halfW + (p1.halfW - p0.halfW) * t;
  out.laneOff = (p0.laneOff || 0) + ((p1.laneOff || 0) - (p0.laneOff || 0)) * t;
  out.maxSpd = Math.min(p0.maxSpd || 9.8, p1.maxSpd || 9.8);
  out.isTerminalBay = !!(p0.isTerminalBay || p1.isTerminalBay);
  return out;
}

const _spA = { x: 0, z: 0, halfW: 5.3, laneOff: 2.2, maxSpd: 9.8, isTerminalBay: false };
const _spB = { x: 0, z: 0, halfW: 5.3, laneOff: 2.2, maxSpd: 9.8, isTerminalBay: false };
const _spC = { x: 0, z: 0, halfW: 5.3, laneOff: 2.2, maxSpd: 9.8, isTerminalBay: false };

function sampleSplinePose(spline, s, curbShift = 0, out = null) {
  const res = out || { x: 0, z: 0, a: 0, curv: 0, halfW: 5.3, laneOff: 2.2, maxSpd: 9.8, isTerminalBay: false };
  sampleSplineRaw(spline, s, res);
  sampleSplineRaw(spline, s - 2.3, _spA);
  sampleSplineRaw(spline, s + 2.3, _spB);
  sampleSplineRaw(spline, s + 9.0, _spC);
  const dx = _spB.x - _spA.x, dz = _spB.z - _spA.z;
  const len = Math.hypot(dx, dz) || 1;
  const tx = dx / len, tz = dz / len;
  res.a = Math.atan2(tx, tz);
  const aAhead = Math.atan2(_spC.x - res.x, _spC.z - res.z);
  res.curv = wrapAng(aAhead - res.a);
  if (curbShift > 1e-4) {
    // Desplazamiento lateral hacia el cordón derecho (-tz, +tx) estrictamente dentro del asfalto
    res.x -= tz * curbShift;
    res.z += tx * curbShift;
  }
  return res;
}

function findClosestSplineS(spline, x, z, heading, excludeTerminalBay = true) {
  const { pts, cumS } = spline;
  const n = pts.length;
  const fx = Math.sin(heading || 0), fz = Math.cos(heading || 0);
  let bestS = 0, bestScore = 1e15;
  for (let i = 0; i < n; i++) {
    if (excludeTerminalBay && pts[i].isTerminalBay) continue;
    const p0 = pts[i], p1 = pts[(i + 1) % n];
    const d = Math.hypot(p0.x - x, p0.z - z);
    const tx = p1.x - p0.x, tz = p1.z - p0.z;
    const tl = Math.hypot(tx, tz) || 1;
    const dot = (tx / tl) * fx + (tz / tl) * fz;
    const alignPen = dot < -0.15 ? 45 : (1 - dot) * 8;
    const score = d + alignPen;
    if (score < bestScore) { bestScore = score; bestS = cumS[i]; }
  }
  return bestS;
}

/* ---------- Cartelera LED dinámica ---------- */
function getLedTexture(line, dest, accentColor = '#ffb300') {
  const key = line + '|' + dest;
  if (_ledTextures.has(key)) return _ledTextures.get(key);
  const cv = document.createElement('canvas');
  cv.width = 512;
  cv.height = 96;
  const g = cv.getContext('2d');
  g.fillStyle = '#090b0e';
  g.fillRect(0, 0, 512, 96);
  // Borde sutil de matriz LED
  g.strokeStyle = '#1f2937';
  g.lineWidth = 4;
  g.strokeRect(2, 2, 508, 92);
  // Número de línea grande en ámbar brillante
  g.fillStyle = '#ffbe26';
  g.font = '900 72px "Consolas", "Segoe UI", monospace';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(String(line), 98, 51);
  // Separador vertical del color de la línea
  g.fillStyle = accentColor || '#ffbe26';
  g.fillRect(190, 14, 6, 68);
  // Destino
  g.fillStyle = '#ffd566';
  g.font = '800 34px "Consolas", "Segoe UI", sans-serif';
  g.textAlign = 'center';
  g.fillText(String(dest).slice(0, 14), 352, 52);
  // Sutil grilla de puntos LED
  g.fillStyle = 'rgba(0,0,0,0.28)';
  for (let y = 0; y < 96; y += 6) g.fillRect(0, y, 512, 1.5);
  for (let x = 0; x < 512; x += 6) g.fillRect(x, 0, 1.5, 96);

  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  markShared(tex);
  _ledTextures.set(key, tex);
  return tex;
}

function mountBusLedSign(v) {
  if (!v || !v.m || !v.busLine) return;
  const g = v.m;
  const tex = getLedTexture(v.busLine, v.busDest || 'TERM. CERRO', v.busColor);
  const mat = new THREE.MeshBasicMaterial({ map: tex, toneMapped: false });

  // Si ya hay malla LED previa, actualizar textura
  if (v._ledPlane && v._ledPlane.material) {
    v._ledPlane.material.map = tex;
    v._ledPlane.material.needsUpdate = true;
  }

  // En el modelo GLB Cutcsa 561, montar placa emisiva justo delante de LED_Destination_Sign
  if (g._glb && !v._ledGlbMounted) {
    const signObj = g._glb.getObjectByName('LED_Destination_Sign');
    g._glb.updateMatrixWorld(true);
    let pos = new THREE.Vector3(0, 2.25, 4.86);
    let w = 1.65, h = 0.27;
    if (signObj) {
      const bb = new THREE.Box3().setFromObject(signObj);
      if (!bb.isEmpty()) {
        const inv = new THREE.Matrix4().copy(g._glb.matrixWorld).invert();
        const minL = bb.min.clone().applyMatrix4(inv);
        const maxL = bb.max.clone().applyMatrix4(inv);
        w = Math.max(1.1, Math.abs(maxL.x - minL.x) * 0.96);
        h = Math.max(0.20, Math.abs(maxL.y - minL.y) * 0.92);
        pos.set((minL.x + maxL.x) * 0.5, (minL.y + maxL.y) * 0.5, Math.max(minL.z, maxL.z) + 0.02);
      }
    }
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    plane.position.copy(pos);
    plane.renderOrder = 2;
    plane.userData.ignoreBullets = true;
    g._glb.add(plane);
    v._ledPlane = plane;
    v._ledGlbMounted = true;
  }

  // Fallback low-poly
  if (g._lowPoly && !v._ledLowMounted) {
    const lp = new THREE.Mesh(new THREE.PlaneGeometry(1.42, 0.26), mat.clone());
    lp.position.set(0, 2.48, 5.12);
    lp.userData.ignoreBullets = true;
    g._lowPoly.add(lp);
    v._ledLowMounted = true;
  }
}

function attachBusDoorRefs(v) {
  if (!v || !v.m || !v.m._glb) return;
  const root = v.m._glb;
  const dFL = root.getObjectByName('Door_FL_Pivot') || null;
  const dFR = root.getObjectByName('Door_FR_Pivot') || null;
  const dCL = root.getObjectByName('Door_Center_Left') || null;
  const dCR = root.getObjectByName('Door_Center_Right') || null;
  v._busDoors = { dFL, dFR, dCL, dCR };
  mountBusLedSign(v);
}

/* ---------- Chofer y pasajeros NPC dentro del ómnibus ---------- */
function clearBusCrew(v) {
  if (!v) return;
  if (v.driverMesh && v.driverMesh.parent) v.driverMesh.parent.remove(v.driverMesh);
  v.driverMesh = null;
  if (Array.isArray(v._npcPassengers)) {
    for (const p of v._npcPassengers) {
      if (p && p.mesh && p.mesh.parent) p.mesh.parent.remove(p.mesh);
    }
  }
  v._npcPassengers = [];
  v._npcSeats = new Set();
}

function spawnBusCrew(v) {
  if (!v || !v.m) return;
  clearBusCrew(v);

  // Chofer STM (camisa celeste, pantalón oscuro) — calibrado al piso bajo delantero
  const drv = createHumanoid(0x6fb1e0, 0x1c2530, pick(NPC_SKINS), v.m, { style: 'casual', hair: 1, hairCol: 0x1c1917 });
  drv.scale.setScalar(PERSON_SCALE);
  drv.position.set(0.58, 0.76 - 0.58 * PERSON_SCALE, 3.45);
  drv.rotation.set(0, 0, 0);
  drv.userData.ignoreBullets = true;
  animateHumanoid(drv, 'sit_car', { steer: 0 }, 0.016);
  v.driverMesh = drv;

  // 2 a 5 pasajeros NPC sentados al azar (dejando muchos asientos libres)
  const count = 2 + Math.floor(Math.random() * 4);
  const pool = BUS_SEATS.map(s => s.id);
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = pool[i]; pool[i] = pool[j]; pool[j] = tmp;
  }
  const chosen = pool.slice(0, count);
  v._npcSeats = new Set(chosen);
  v._npcPassengers = [];
  for (const sId of chosen) {
    const seat = BUS_SEATS[sId];
    if (!seat) continue;
    const mesh = createHumanoid(pick(NPC_SHIRTS), pick(NPC_PANTS), pick(NPC_SKINS), v.m, {
      style: Math.random() < 0.4 ? 'jacket' : 'casual',
      hair: 1,
      hairCol: pick([0x1a1512, 0x3b281c, 0x5c4033, 0x242424])
    });
    mesh.scale.setScalar(PERSON_SCALE);
    mesh.position.set(seat.lx, seat.seatY - 0.56 * PERSON_SCALE, seat.lz);
    mesh.rotation.set(0, 0, 0);
    mesh.userData.ignoreBullets = true;
    animateHumanoid(mesh, 'sit_car', { steer: 0 }, 0.016);
    v._npcPassengers.push({ seatId: sId, mesh });
  }
}

/* ---------- Inicialización y reseteo ---------- */
export function registerBusHooks() {
  if (_hooksRegistered) return;
  _hooksRegistered = true;
  GameState.hooks = GameState.hooks || {};
  Object.assign(GameState.hooks, {
    onBusGlbAttached: (g) => {
      const bus = _buses.find(b => b && b.m === g);
      if (bus) attachBusDoorRefs(bus);
    },
    getNearbyBoardableBus,
    tryBoardBus,
    stepBusRide,
    syncBusRideWorldPose,
    sitInBusSeat,
    standUpBusSeat,
    ringBusBell,
    exitBusRide,
    cancelBusRideImmediate,
    getBusHudInfo,
    isBusRaging: (v) => !!(v && v._busAI && v._busAI.state === 'rage_ram'),
    onBusRageHitPlayer: (v) => {
      if (v && v._busAI && v._busAI.state === 'rage_ram') {
        finishRageRam(v, true);
      }
    }
  });
}

export function initBusSystem(buses) {
  registerBusHooks();
  _buses = Array.isArray(buses) ? buses.filter(Boolean) : [];

  for (let i = 0; i < _buses.length; i++) {
    const v = _buses[i];
    const lineDef = BUS_LINES[i % BUS_LINES.length];
    v.isBusSystem = true;
    v.npcDriven = true; // no estacionado por jugador
    v.busIdx = i;
    v.busLine = lineDef.line;
    v.busDest = lineDef.dest;
    v.busOrigin = lineDef.origin;
    v.busLabel = lineDef.label;
    v.busColor = lineDef.color;
    v.busBayIdx = lineDef.bayIdx;
    v._frontDoorOpen = false;
    v._rearDoorOpen = false;
    v._frontDoorT = 0;
    v._rearDoorT = 0;
    v._doorAudioState = { f: false, r: false };

    const spline = buildBusLoopSpline(lineDef);
    const startS = findClosestSplineS(spline, v.x, v.z, v.a, true);
    const pose0 = sampleSplinePose(spline, startS, 0);
    v.x = pose0.x;
    v.z = pose0.z;
    v.a = pose0.a;

    v._busAI = {
      state: 'drive', // 'drive' | 'stopping_hail' | 'waiting_hail' | 'rage_ram' | 'rejoin_route' | 'terminal_wait' | 'stopping_alight' | 'waiting_alight'
      spline,
      s: startS,
      stopS: 0,
      curbShift: 0,
      targetCurbShift: 0,
      rejoinS: startS,
      rejoinT: 0,
      blockedT: 0,
      waitT: 0,
      terminalWaitT: 0,
      doorCloseT: 0,
      alightDoor: null,
      rejectedNoMoney: false,
      rageT: 0,
      rageStuckT: 0,
      rageReverseT: 0,
      rageSteer: 0.45,
      lastX: v.x,
      lastZ: v.z,
      hornCd: 0
    };

    attachBusDoorRefs(v);
    mountBusLedSign(v);
    spawnBusCrew(v);
  }
}

export function resetBusSystem() {
  cancelBusRideImmediate(false);
  GameState.P.hailingBus = false;
  GameState.P.hailArmT = 0;
  for (let i = 0; i < _buses.length; i++) {
    const v = _buses[i];
    if (!v || !v._busAI) continue;
    const pose = v._spawnPose || { x: v.x, z: v.z, a: v.a };
    const ai = v._busAI;
    const startS = findClosestSplineS(ai.spline, pose.x, pose.z, pose.a, true);
    const p0 = sampleSplinePose(ai.spline, startS, 0);
    v.x = p0.x;
    v.z = p0.z;
    v.a = p0.a;
    v.v = 0; v.vx = 0; v.vz = 0; v.yawVel = 0;
    v.roll = 0; v.rollVel = 0; v.pitch = 0; v.pitchVel = 0;
    v.steerAngle = 0;
    v._frontDoorOpen = false;
    v._rearDoorOpen = false;
    v._frontDoorT = 0;
    v._rearDoorT = 0;
    ai.state = 'drive';
    ai.s = startS;
    ai.stopS = 0;
    ai.curbShift = 0;
    ai.targetCurbShift = 0;
    ai.rejoinS = startS;
    ai.rejoinT = 0;
    ai.blockedT = 0;
    ai.waitT = 0;
    ai.terminalWaitT = 0;
    ai.doorCloseT = 0;
    ai.alightDoor = null;
    ai.rejectedNoMoney = false;
    ai.rageT = 0;
    ai.rageStuckT = 0;
    ai.rageReverseT = 0;
    ai.hornCd = 0;
    spawnBusCrew(v);
  }
}

/* ---------- Puertas animadas ---------- */
function stepBusDoors(v, dt) {
  const { P } = GameState;
  const distP = Math.hypot(v.x - P.x, v.z - P.z);
  const nearAudio = distP < 36 || (P.busRide && P.busRide.bus === v);

  if (v._doorAudioState) {
    if (v._frontDoorOpen !== v._doorAudioState.f) {
      v._doorAudioState.f = v._frontDoorOpen;
      if (nearAudio) {
        v._frontDoorOpen ? GameState.hooks?.onDoorOpen?.('bus') : GameState.hooks?.onDoorClose?.('bus');
      }
    }
    if (v._rearDoorOpen !== v._doorAudioState.r) {
      v._doorAudioState.r = v._rearDoorOpen;
      if (nearAudio) {
        v._rearDoorOpen ? GameState.hooks?.onDoorOpen?.('bus') : GameState.hooks?.onDoorClose?.('bus');
      }
    }
  }

  const tf = v._frontDoorOpen ? 1 : 0;
  const tr = v._rearDoorOpen ? 1 : 0;
  const spd = 2.6 * dt;
  v._frontDoorT = tf > v._frontDoorT ? Math.min(tf, v._frontDoorT + spd) : Math.max(tf, v._frontDoorT - spd);
  v._rearDoorT = tr > v._rearDoorT ? Math.min(tr, v._rearDoorT + spd) : Math.max(tr, v._rearDoorT - spd);

  const d = v._busDoors;
  if (d) {
    if (d.dFL) d.dFL.rotation.y = DOOR_OPEN_ANGLE * v._frontDoorT;
    if (d.dFR) d.dFR.rotation.y = -DOOR_OPEN_ANGLE * v._frontDoorT;
    if (d.dCL) d.dCL.rotation.y = DOOR_OPEN_ANGLE * v._rearDoorT;
    if (d.dCR) d.dCR.rotation.y = -DOOR_OPEN_ANGLE * v._rearDoorT;
  }
}

/* ---------- Desplazamiento seguro hacia el cordón derecho SIN subir jamás a la vereda ---------- */
function computeSafeCurbShift(pose) {
  if (!pose || pose.isTerminalBay) return 0;
  const rq = queryRoad(pose.x, pose.z);
  const validRoad = !!(rq && rq.halfW > 2.0 && rq.dist < 10);
  const roadHalfW = validRoad ? rq.halfW : (pose.halfW || 5.3);
  const curOff = validRoad ? rq.dist : (pose.laneOff || 2.1);
  // Dejar siempre al menos 0.28 m entre el borde derecho del bus y el borde de la calzada
  return cl(roadHalfW - curOff - BUS_HALF_W - 0.28, 0, 1.05);
}

/* ---------- Terminar modo furia tras 1 impacto (o escape definitivo) ---------- */
function finishRageRam(v, satisfied) {
  const ai = v._busAI;
  if (!ai) return;
  ai.state = 'rejoin_route';
  ai.rageT = 0;
  ai.rageStuckT = 0;
  ai.rageReverseT = 0;
  ai.rejoinT = 0;
  ai.lastX = v.x;
  ai.lastZ = v.z;
  const nearS = findClosestSplineS(ai.spline, v.x, v.z, v.a, true);
  ai.rejoinS = wrapS(nearS + 8.0, ai.spline.totalLen);
  if (satisfied) {
    GameState.hooks?.say?.('😤 El chofer quedó conforme y sigue su recorrido');
    GameState.hooks?.onHorn?.();
  }
}

/* ---------- Paso de física/IA de un ómnibus ---------- */
function applyBusDrivePhysics(v, steerCmd, desiredV, simDt) {
  const fwdX = Math.sin(v.a), fwdZ = Math.cos(v.a);
  const maxSteer = 0.68; // Radio mínimo de giro ~4.9 m (impide orbitar waypoints en esquinas y dársenas)
  const steer = cl(steerCmd, -maxSteer, maxSteer);
  v.steerAngle = (v.steerAngle || 0) + (steer - (v.steerAngle || 0)) * (1 - Math.exp(-9.0 * simDt));

  const curLong = (v.vx || 0) * fwdX + (v.vz || 0) * fwdZ;
  const braking = desiredV < curLong;
  const rate = braking ? 7.8 : 3.4;
  const newLong = curLong + (desiredV - curLong) * (1 - Math.exp(-rate * simDt));

  const wheelBase = 4.0;
  const yawRate = (newLong / wheelBase) * Math.tan(v.steerAngle);
  v.yawVel = (v.yawVel || 0) + (cl(yawRate, -1.65, 1.65) - (v.yawVel || 0)) * (1 - Math.exp(-9.5 * simDt));
  v.a = wrapAng(v.a + v.yawVel * simDt);

  const nfx = Math.sin(v.a), nfz = Math.cos(v.a);
  v.v = newLong;
  v.vx = nfx * newLong;
  v.vz = nfz * newLong;

  // Balanceo suave de suspensión
  const targetPitch = cl((curLong - newLong) * 0.015, -0.04, 0.05);
  const targetRoll = cl(-v.yawVel * newLong * 0.009, -0.06, 0.06);
  v.pitch = (v.pitch || 0) + (targetPitch - (v.pitch || 0)) * (1 - Math.exp(-8 * simDt));
  v.roll = (v.roll || 0) + (targetRoll - (v.roll || 0)) * (1 - Math.exp(-8 * simDt));

  const preX = v.x, preZ = v.z;
  v.x += v.vx * simDt;
  v.z += v.vz * simDt;
  const postX = v.x, postZ = v.z;
  const hitWall = hit(v, 1.95);
  if (hitWall) {
    const px = v.x - postX, pz = v.z - postZ;
    const pl = Math.hypot(px, pz);
    if (pl > 1e-4) {
      const nx = px / pl, nz = pz / pl;
      const vn = v.vx * nx + v.vz * nz;
      if (vn < 0) {
        v.vx = (v.vx - vn * nx) * 0.55;
        v.vz = (v.vz - vn * nz) * 0.55;
        v.v = v.vx * nfx + v.vz * nfz;
      }
    } else {
      v.x = preX; v.z = preZ;
      v.vx *= 0.2; v.vz *= 0.2; v.v *= 0.2;
    }
  }
  return hitWall;
}

function haltBus(v, simDt) {
  v.v = 0; v.vx = 0; v.vz = 0; v.yawVel = 0;
  v.steerAngle = (v.steerAngle || 0) * Math.exp(-5 * simDt);
  v.pitch = (v.pitch || 0) * Math.exp(-7 * simDt);
  v.roll = (v.roll || 0) * Math.exp(-7 * simDt);
}

function detectHailForBus(v, ai) {
  const { G, P } = GameState;
  const spline = ai.spline;
  if (!spline || !(spline.totalLen > 1)) return false;
  if (!P.hailingBus || P.veh || P.busRide || P.passenger || G.inside >= 0 || P.ragdollT > 0) return false;
  // Si otro bus ya está frenando o esperando por el jugador, no frenan todos juntos
  for (const other of _buses) {
    if (other === v || !other._busAI) continue;
    if (other._busAI.state === 'stopping_hail' || other._busAI.state === 'waiting_hail') return false;
  }
  if (Math.hypot(P.x - v.x, P.z - v.z) > 46.0) return false;

  // Buscar el punto del recorrido hacia adelante más cercano al jugador
  let bestD = -1;
  let bestDist = 1e12;
  for (let d = 2.5; d <= 42.0; d += 1.5) {
    const sProbe = wrapS(ai.s + d, spline.totalLen);
    sampleSplineRaw(spline, sProbe, _hailProbe);
    if (_hailProbe.isTerminalBay) continue;
    const dist = Math.hypot(P.x - _hailProbe.x, P.z - _hailProbe.z);
    if (dist < bestDist) {
      bestDist = dist;
      bestD = d;
    }
  }
  if (bestD < 0 || bestDist > 11.5) return false;

  const hitS = wrapS(ai.s + bestD, spline.totalLen);
  const hitPose = sampleSplinePose(spline, hitS, 0, _poseTmp);
  const rx = -Math.cos(hitPose.a), rz = Math.sin(hitPose.a);
  const rightDist = (P.x - hitPose.x) * rx + (P.z - hitPose.z) * rz;
  if (rightDist < -5.5 || rightDist > 11.5) return false;

  // Alinear la puerta delantera (BUS_FRONT_DOOR_Z) exactamente con la posición donde estaba el jugador
  const stopFwd = Math.max(2.5, bestD - BUS_FRONT_DOOR_Z);
  ai.stopS = wrapS(ai.s + stopFwd, spline.totalLen);
  const stopPose = sampleSplinePose(spline, ai.stopS, 0, _poseTmp);
  ai.targetCurbShift = computeSafeCurbShift(stopPose);
  ai.rejectedNoMoney = false;
  ai.state = 'stopping_hail';
  GameState.hooks?.say?.(`🚌 Línea ${v.busLine} frenando para vos...`);
  return true;
}

function stepSingleBus(v, simDt) {
  const ai = v._busAI;
  if (!ai) return;
  const { G, P, world } = GameState;
  const spline = ai.spline;
  if (!spline || !(spline.totalLen > 1)) return;

  if (ai.hornCd > 0) ai.hornCd -= simDt;
  if (ai.doorCloseT > 0) ai.doorCloseT -= simDt;

  // Animación del chofer
  if (v.driverMesh && v.m && v.m.visible) {
    const distP = Math.hypot(v.x - P.x, v.z - P.z);
    if (distP < 55 || (P.busRide && P.busRide.bus === v)) {
      animateHumanoid(v.driverMesh, 'sit_car', { steer: v.steerAngle || 0 }, simDt);
    }
  }

  stepBusDoors(v, simDt);

  // ---- Estado: esperando en dársena Terminal del Cerro (120 s) ----
  if (ai.state === 'terminal_wait') {
    haltBus(v, simDt);
    ai.terminalWaitT -= simDt;
    if (ai.terminalWaitT <= 0) {
      v._frontDoorOpen = false;
      v._rearDoorOpen = false;
      ai.doorCloseT = 0.7;
      ai.s = wrapS(spline.terminalStopS + 0.65, spline.totalLen);
      ai.curbShift = 0;
      ai.targetCurbShift = 0;
      ai.state = 'drive';
    }
    return;
  }

  // ---- Estado: esperando que suba el jugador tras seña con F ----
  if (ai.state === 'waiting_hail') {
    haltBus(v, simDt);
    ai.waitT -= simDt;
    // Si ya subió a este ómnibus: cerrar puerta y seguir viaje
    if (P.busRide && P.busRide.bus === v) {
      v._frontDoorOpen = false;
      ai.doorCloseT = 0.65;
      ai.state = 'drive';
      return;
    }
    // Si intentó subir sin $50: cerrar normal tras 1.8 s sin enfurecerse
    if (ai.rejectedNoMoney) {
      if (ai.waitT <= 0) {
        v._frontDoorOpen = false;
        ai.doorCloseT = 0.65;
        ai.rejectedNoMoney = false;
        ai.state = 'drive';
      }
      return;
    }
    const doorW = busLocalToWorldMatrix(v, BUS_DOOR_X, 0, BUS_FRONT_DOOR_Z, _tmpVec);
    const distDoor = Math.hypot(P.x - doorW.x, P.z - doorW.z);
    const walkedAway = distDoor > 11.5 || (ai.waitT < 9.2 && distDoor > 8.5 && !P.hailingBus);
    if (walkedAway || ai.waitT <= 0) {
      // ¡Frenaste al bondi y te fuiste sin subir -> MODO FURIA!
      v._frontDoorOpen = false;
      ai.state = 'rage_ram';
      ai.rageT = 0;
      ai.rageStuckT = 0;
      ai.rageReverseT = 0;
      ai.lastX = v.x;
      ai.lastZ = v.z;
      ai.hornCd = 2.0;
      GameState.hooks?.onHorn?.();
      GameState.hooks?.say?.(`😡 ¡Paraste el ${v.busLine} al pedo! El chofer te quiere chocar`);
    }
    return;
  }

  // ---- Estado: esperando que baje el jugador ----
  if (ai.state === 'waiting_alight') {
    haltBus(v, simDt);
    const ridingThis = !!(P.busRide && P.busRide.bus === v);
    if (!ridingThis) {
      ai.waitT -= simDt;
      if (ai.waitT <= 0) {
        v._frontDoorOpen = false;
        v._rearDoorOpen = false;
        ai.doorCloseT = 0.65;
        ai.alightDoor = null;
        ai.state = 'drive';
      }
      return;
    }
    // Si el jugador se sentó de nuevo o se alejó de la puerta delantera tras pedirla, cerrar y seguir
    if (ai.alightDoor === 'front') {
      const farFromFront = P.busRide.seatedIdx >= 0 || P.busRide.lz < 2.2;
      if (farFromFront) {
        ai.waitT -= simDt;
        if (ai.waitT <= 0) {
          v._frontDoorOpen = false;
          ai.doorCloseT = 0.6;
          ai.alightDoor = null;
          ai.state = 'drive';
        }
      } else {
        ai.waitT = 4.5;
      }
    }
    return;
  }

  // ---- Estado: MODO FURIA (persigue al jugador incluso sobre veredas hasta chocarlo 1 vez) ----
  if (ai.state === 'rage_ram') {
    ai.rageT += simDt;
    const distP = Math.hypot(P.x - v.x, P.z - v.z);
    if (G.inside >= 0 || P.hp <= 0 || (P.busRide && P.busRide.bus === v) || distP > 115 || ai.rageT > 36) {
      finishRageRam(v, false);
      return;
    }

    if (ai.hornCd <= 0 && distP < 40) {
      GameState.hooks?.onHorn?.();
      ai.hornCd = rnd(2.2, 3.6);
    }

    // Chequeo de impacto exacto (OBB local del ómnibus) contra el jugador a pie
    if (!P.veh && !P.busRide && !P.passenger) {
      const dxp = P.x - v.x, dzp = P.z - v.z;
      const cs = Math.cos(v.a), sn = Math.sin(v.a);
      const localX = dxp * cs - dzp * sn;
      const localZ = dxp * sn + dzp * cs;
      if (Math.abs(localX) < BUS_HALF_W + 0.55 && Math.abs(localZ) < BUS_HALF_L + 0.45) {
        const spd = Math.max(8, Math.hypot(v.vx || 0, v.vz || 0));
        const ix = (dxp / (distP || 1)) * spd * 1.15;
        const iz = (dzp / (distP || 1)) * spd * 1.15;
        v._hitPlayerCd = 1.2;
        GameState.hooks?.onDamage?.(18);
        if (GameState.P.hp > 0) GameState.P.hp = Math.max(1, GameState.P.hp - 18);
        GameState.hooks?.ragdollPlayer?.(ix, cl(spd * 0.34, 3.6, 8.2), iz, 'pelvis', 2.1, false, { fromCar: true });
        GameState.hooks?.onCrash?.(spd);
        finishRageRam(v, true);
        return;
      }
    }

    // Anti-atasco: si no avanza contra un edificio/árbol, reversa girando y vuelve a encarar
    const moved = Math.hypot(v.x - ai.lastX, v.z - ai.lastZ);
    ai.lastX = v.x;
    ai.lastZ = v.z;
    if (ai.rageReverseT > 0) {
      ai.rageReverseT -= simDt;
      applyBusDrivePhysics(v, ai.rageSteer, -5.8, simDt);
      return;
    }
    if (moved < 0.03) ai.rageStuckT += simDt;
    else ai.rageStuckT = Math.max(0, ai.rageStuckT - simDt * 2);

    const dxT = P.x - v.x, dzT = P.z - v.z;
    const tgtA = Math.atan2(dxT, dzT);
    const angErr = wrapAng(tgtA - v.a);
    if (ai.rageStuckT > 0.85) {
      ai.rageStuckT = 0;
      ai.rageReverseT = 1.05;
      ai.rageSteer = angErr >= 0 ? -0.52 : 0.52;
      return;
    }
    const desiredV = Math.abs(angErr) > 1.35 ? 5.2 : (Math.abs(angErr) > 0.65 ? 9.5 : 16.5);
    applyBusDrivePhysics(v, angErr * 1.4, desiredV, simDt);
    return;
  }

  // ---- Esperar a que terminen de cerrar puertas antes de arrancar ----
  if (ai.doorCloseT > 0) {
    haltBus(v, simDt);
    return;
  }

  // ---- Estado: reincorporación desde vereda/calle tras modo furia hacia la spline ----
  if (ai.state === 'rejoin_route') {
    ai.rejoinT += simDt;
    const tgt = sampleSplinePose(spline, ai.rejoinS, 0, _poseTmp);
    const dRejoin = Math.hypot(tgt.x - v.x, tgt.z - v.z);
    const angToSpline = Math.abs(wrapAng(tgt.a - v.a));
    if (dRejoin < 2.6 || (dRejoin < 4.8 && angToSpline < 0.7) || ai.rejoinT > 6.5) {
      ai.s = dRejoin < 5.5 ? findClosestSplineS(spline, v.x, v.z, v.a, true) : ai.rejoinS;
      ai.curbShift = 0;
      ai.targetCurbShift = 0;
      ai.rejoinT = 0;
      ai.rageStuckT = 0;
      ai.rageReverseT = 0;
      ai.state = 'drive';
      return;
    }
    const movedR = Math.hypot(v.x - ai.lastX, v.z - ai.lastZ);
    ai.lastX = v.x;
    ai.lastZ = v.z;
    if (ai.rageReverseT > 0) {
      ai.rageReverseT -= simDt;
      applyBusDrivePhysics(v, ai.rageSteer, -4.5, simDt);
      return;
    }
    if (movedR < 0.03) ai.rageStuckT += simDt;
    else ai.rageStuckT = Math.max(0, ai.rageStuckT - simDt * 2);
    const angErr = wrapAng(Math.atan2(tgt.x - v.x, tgt.z - v.z) - v.a);
    if (ai.rageStuckT > 1.1) {
      ai.rageStuckT = 0;
      ai.rageReverseT = 0.9;
      ai.rageSteer = angErr >= 0 ? -0.48 : 0.48;
      return;
    }
    const desiredV = cl(dRejoin * 0.85, 3.2, 8.5) * (Math.abs(angErr) > 0.7 ? 0.55 : 1.0);
    applyBusDrivePhysics(v, angErr * 1.4, desiredV, simDt);
    return;
  }

  // ---- Conducción monotónica por longitud de arco sobre la spline cerrada (drive / stopping_hail / stopping_alight) ----
  const curPose = sampleSplinePose(spline, ai.s, ai.curbShift, _poseTmp);
  let desiredV = curPose.maxSpd || 9.8;
  // Reducir velocidad suavemente en curvas según curvatura real adelantada
  desiredV *= cl(1 - Math.abs(curPose.curv) * 0.72, 0.34, 1.0);

  if (ai.state === 'stopping_hail' || ai.state === 'stopping_alight') {
    const remStop = forwardDistS(ai.s, ai.stopS, spline.totalLen);
    if (remStop < 0.45 || remStop > spline.totalLen - 4.0) {
      ai.s = ai.stopS;
      ai.curbShift = ai.targetCurbShift;
      const pStop = sampleSplinePose(spline, ai.s, ai.curbShift, _poseTmp);
      v.x = pStop.x;
      v.z = pStop.z;
      v.a = pStop.a;
      haltBus(v, simDt);
      if (ai.state === 'stopping_hail') {
        v._frontDoorOpen = true;
        ai.waitT = BUS_HAIL_WAIT_SEC;
        ai.state = 'waiting_hail';
      } else {
        if (ai.alightDoor === 'rear') v._rearDoorOpen = true;
        else v._frontDoorOpen = true;
        ai.waitT = 4.5;
        ai.state = 'waiting_alight';
      }
      return;
    }
    desiredV = Math.min(desiredV, cl(Math.sqrt(2 * 2.2 * remStop), 1.1, 8.8));
    // Acercarse suavemente al cordón derecho (siempre dentro del asfalto)
    if (ai.curbShift < ai.targetCurbShift) {
      ai.curbShift = Math.min(ai.targetCurbShift, ai.curbShift + 0.85 * simDt);
    } else if (ai.curbShift > ai.targetCurbShift) {
      ai.curbShift = Math.max(ai.targetCurbShift, ai.curbShift - 0.85 * simDt);
    }
  } else {
    // Volver suavemente al carril normal al salir de una parada
    if (ai.curbShift > 0 && (v.v || 0) > 0.35) {
      ai.curbShift = Math.max(0, ai.curbShift - 0.65 * simDt);
    }
    // Frenado progresivo al aproximarse a la dársena asignada en Terminal del Cerro
    if (spline.terminalStopS >= 0) {
      const remTerm = forwardDistS(ai.s, spline.terminalStopS, spline.totalLen);
      if (remTerm < 18.0) {
        desiredV = Math.min(desiredV, cl(Math.sqrt(2 * 1.6 * remTerm), 1.4, 5.5));
      }
    }
    // Detectar seña del jugador con el brazo levantado (solo fuera de las dársenas)
    if (!curPose.isTerminalBay && detectHailForBus(v, ai)) {
      return;
    }
  }

  // Respetar distancia con otros vehículos adelante (con escape anti-bloqueo tras 4.5 s ante autos estacionados)
  const fx = Math.sin(curPose.a), fz = Math.cos(curPose.a);
  const rx = -Math.cos(curPose.a), rz = Math.sin(curPose.a);
  const vehs = world.vehs || [];
  let blocked = false;
  for (let i = 0; i < vehs.length; i++) {
    const o = vehs[i];
    if (!o || o === v || o._mpHiddenBy) continue;
    const odx = o.x - v.x, odz = o.z - v.z;
    const fDist = odx * fx + odz * fz;
    if (fDist < 2.2 || fDist > 15.5) continue;
    const rDist = odx * rx + odz * rz;
    if (Math.abs(rDist) < (o.r || 1.65) + 1.35) {
      if (fDist < 8.8) {
        blocked = true;
        desiredV = 0;
        break;
      }
      desiredV = Math.min(desiredV, 3.0);
    }
  }
  if (blocked) {
    ai.blockedT += simDt;
    if (ai.blockedT > 4.5) desiredV = Math.max(desiredV, 3.2);
  } else {
    ai.blockedT = Math.max(0, ai.blockedT - simDt * 2);
  }

  // Aceleración y frenado longitudinal suaves
  const curV = Math.max(0, v.v || 0);
  const braking = desiredV < curV;
  const rate = braking ? 6.2 : 2.8;
  const newV = curV + (desiredV - curV) * (1 - Math.exp(-rate * simDt));
  const stepDist = newV * simDt;

  // Verificar llegada exacta a la dársena de Terminal del Cerro (espera de 2 minutos reales)
  if (ai.state === 'drive' && spline.terminalStopS >= 0) {
    const remTerm = forwardDistS(ai.s, spline.terminalStopS, spline.totalLen);
    if (remTerm <= stepDist + 0.35) {
      ai.s = spline.terminalStopS;
      ai.curbShift = 0;
      ai.targetCurbShift = 0;
      const pTerm = sampleSplinePose(spline, ai.s, 0, _poseTmp);
      v.x = pTerm.x;
      v.z = pTerm.z;
      v.a = spline.terminalStopHeading;
      haltBus(v, simDt);
      v._frontDoorOpen = true;
      v._rearDoorOpen = true;
      ai.terminalWaitT = spline.terminalWaitSec || BUS_TERMINAL_WAIT_SEC;
      ai.state = 'terminal_wait';
      return;
    }
  }

  // Avance monotónico garantizado a lo largo de la spline cerrada (imposible girar en círculos)
  ai.s = wrapS(ai.s + stepDist, spline.totalLen);
  const nextPose = sampleSplinePose(spline, ai.s, ai.curbShift, _poseTmp);

  // Convergencia suave si venimos de una reincorporación tras modo furia
  const snapDist = Math.hypot(nextPose.x - v.x, nextPose.z - v.z);
  if (snapDist > 1.2) {
    const kPos = 1 - Math.exp(-6.5 * simDt);
    v.x += (nextPose.x - v.x) * kPos;
    v.z += (nextPose.z - v.z) * kPos;
  } else {
    v.x = nextPose.x;
    v.z = nextPose.z;
  }

  const prevA = v.a;
  v.a = wrapAng(v.a + wrapAng(nextPose.a - v.a) * (1 - Math.exp(-12.0 * simDt)));
  v.yawVel = simDt > 1e-4 ? wrapAng(v.a - prevA) / simDt : 0;
  v.v = newV;
  v.vx = Math.sin(v.a) * newV;
  v.vz = Math.cos(v.a) * newV;

  // Volante, ruedas delanteras y balanceo suave de suspensión acordes a la curva
  const targetSteer = cl(nextPose.curv * 1.15, -0.58, 0.58);
  v.steerAngle = (v.steerAngle || 0) + (targetSteer - (v.steerAngle || 0)) * (1 - Math.exp(-8.0 * simDt));
  const targetPitch = cl((curV - newV) * 0.014, -0.04, 0.05);
  const targetRoll = cl(-v.yawVel * newV * 0.008, -0.055, 0.055);
  v.pitch = (v.pitch || 0) + (targetPitch - (v.pitch || 0)) * (1 - Math.exp(-8.0 * simDt));
  v.roll = (v.roll || 0) + (targetRoll - (v.roll || 0)) * (1 - Math.exp(-8.0 * simDt));
}

/* ---------- Update global de todos los ómnibus ---------- */
export function stepBusSystem(dt) {
  if (!_buses.length) return;
  const simDt = Math.min(dt, 0.05);
  for (let i = 0; i < _buses.length; i++) {
    const v = _buses[i];
    if (!v || v.destroyed || v._mpHiddenBy) continue;
    stepSingleBus(v, simDt);
  }
}

/* ---------- Interior del ómnibus (reescrito desde cero: matrixWorld exacto + piso escalonado real) ---------- */
export function getNearbyBoardableBus() {
  const { G, P } = GameState;
  if (G.inside >= 0 || P.veh || P.busRide || P.passenger || P.ragdollT > 0) return null;
  let best = null;
  let bestD = 4.2;
  for (let i = 0; i < _buses.length; i++) {
    const v = _buses[i];
    if (!v || v.destroyed || !v._busAI) continue;
    const fOpen = v._frontDoorT > 0.55;
    const rOpen = v._rearDoorT > 0.55;
    if (!fOpen && !rOpen) continue;
    if (Math.hypot(v.vx || 0, v.vz || 0) > 1.2) continue;

    if (fOpen) {
      busLocalToWorldMatrix(v, -1.55, 0, BUS_FRONT_DOOR_Z, _tmpVec);
      const d = Math.hypot(P.x - _tmpVec.x, P.z - _tmpVec.z);
      if (d < bestD) { bestD = d; best = v; }
    }
    if (rOpen) {
      busLocalToWorldMatrix(v, -1.55, 0, BUS_REAR_DOOR_Z, _tmpVec);
      const d = Math.hypot(P.x - _tmpVec.x, P.z - _tmpVec.z);
      if (d < bestD) { bestD = d; best = v; }
    }
  }
  return best;
}

export function tryBoardBus(v) {
  const { G, P, input, runtime } = GameState;
  if (!v || !v._busAI || G.inside >= 0 || P.veh || P.busRide || P.passenger) return false;
  if (P.money < BUS_FARE) {
    GameState.hooks?.onLocked?.();
    GameState.hooks?.say?.(`💸 Boleto $${BUS_FARE} — No tenés plata para subir`);
    if (v._busAI.state === 'waiting_hail') {
      v._busAI.rejectedNoMoney = true;
      v._busAI.waitT = Math.min(v._busAI.waitT, 1.8);
    }
    return false;
  }

  // Cobrar boleto obligatorio
  P.money -= BUS_FARE;
  GameState.hooks?.onCash?.();
  P.hailingBus = false;
  P.hailArmT = 0;
  P.cur = null;
  P.hold = 'fist';
  P.pc = 0;
  P.vx = 0; P.vz = 0; P.vy = 0;
  P.enteringVeh = null;

  const prevFp = !!input.fp;
  input.fp = true; // Primera persona automática al subir (V alterna a 3ª)

  // Elegir entrada según puerta abierta más cercana
  let dF = 99, dR = 99;
  if (v._frontDoorT > 0.55) {
    busLocalToWorldMatrix(v, -1.4, 0, BUS_FRONT_DOOR_Z, _tmpVec);
    dF = Math.hypot(P.x - _tmpVec.x, P.z - _tmpVec.z);
  }
  if (v._rearDoorT > 0.55) {
    busLocalToWorldMatrix(v, -1.4, 0, BUS_REAR_DOOR_Z, _tmpVec);
    dR = Math.hypot(P.x - _tmpVec.x, P.z - _tmpVec.z);
  }
  const startPos = clampToBusAisle(0.0, dR < dF ? BUS_REAR_DOOR_Z : 2.95);

  const prevPmParent = (runtime.pm && runtime.pm.parent) ? runtime.pm.parent : S;

  P.busRide = {
    bus: v,
    lx: startPos.lx,
    lz: startPos.lz,
    localYaw: Math.PI,
    prevBusA: v.a,
    seatedIdx: -1,
    prevFp,
    prevPmParent,
    nearSeatIdx: -1,
    nearSeatOccupied: false,
    nearOpenDoor: null,
    walkPh: 0,
    isWalking: false,
    frontTriggerCd: 1.5,
    feetWorld: new THREE.Vector3(),
    camWorld: new THREE.Vector3(),
    poseReady: false
  };

  // Orientar cámara mirando hacia el pasillo interior
  input.camYaw = wrapAng(v.a + Math.PI);
  input.camPitch = 0;

  if (runtime.pm && v.m) {
    v.m.add(runtime.pm);
    runtime.pm.quaternion.identity();
    runtime.pm.visible = false;
  }

  // Sincronizar de inmediato para que el primer frame ya tenga feetWorld y camWorld exactos
  syncBusRideWorldPose(0.016);

  GameState.hooks?.say?.(`🎫 Boleto $${BUS_FARE} pagado · Línea ${v.busLine} — Elegí un asiento con [E] · [F] Timbre · [V] Cámara`);
  return true;
}

export function sitInBusSeat(seatIdx) {
  const { P } = GameState;
  const ride = P.busRide;
  if (!ride || !ride.bus) return false;
  const v = ride.bus;
  const seat = BUS_SEATS[seatIdx];
  if (!seat) return false;
  if (v._npcSeats && v._npcSeats.has(seatIdx)) {
    GameState.hooks?.say?.('🚫 Asiento ocupado por otro pasajero');
    return false;
  }
  ride.seatedIdx = seatIdx;
  ride.lx = seat.lx;
  ride.lz = seat.lz;
  ride.localYaw = 0;
  ride.isWalking = false;
  syncBusRideWorldPose(0.016);
  GameState.hooks?.say?.(`💺 Sentado en ${seat.label} · [E] Pararse · [F] Timbre`);
  return true;
}

export function standUpBusSeat() {
  const { P } = GameState;
  const ride = P.busRide;
  if (!ride || ride.seatedIdx < 0) return false;
  const seat = BUS_SEATS[ride.seatedIdx];
  const back = clampToBusAisle(0.0, seat ? seat.lz : 0.0);
  ride.seatedIdx = -1;
  ride.lx = back.lx;
  ride.lz = back.lz;
  ride.isWalking = false;
  syncBusRideWorldPose(0.016);
  return true;
}

export function ringBusBell() {
  const { P } = GameState;
  const ride = P.busRide;
  if (!ride || !ride.bus || !ride.bus._busAI) return false;
  const v = ride.bus;
  const ai = v._busAI;
  GameState.hooks?.onBusBell?.();
  if (ai.state === 'terminal_wait') {
    v._rearDoorOpen = true;
    GameState.hooks?.say?.('🔔 En la Terminal las puertas están abiertas');
    return true;
  }
  if (ai.state === 'waiting_alight' && ai.alightDoor === 'rear') {
    GameState.hooks?.say?.('🔔 La puerta trasera ya está abierta');
    return true;
  }
  if (ai.state === 'stopping_alight' && ai.alightDoor === 'rear') {
    return true;
  }
  if (!ai.spline || !(ai.spline.totalLen > 1)) return false;
  ai.alightDoor = 'rear';
  ai.stopS = wrapS(ai.s + 13.0, ai.spline.totalLen);
  ai.targetCurbShift = computeSafeCurbShift(sampleSplinePose(ai.spline, ai.stopS, 0, _poseTmp));
  ai.state = 'stopping_alight';
  GameState.hooks?.say?.('🔔 Parada solicitada (puerta trasera)');
  return true;
}

export function exitBusRide() {
  const { P, input, runtime } = GameState;
  const ride = P.busRide;
  if (!ride || !ride.bus) return false;
  const v = ride.bus;
  const door = ride.nearOpenDoor || (v._rearDoorT > 0.55 ? 'rear' : (v._frontDoorT > 0.55 ? 'front' : null));
  if (!door) return false;

  const doorZ = door === 'rear' ? BUS_REAR_DOOR_Z : BUS_FRONT_DOOR_Z;
  busLocalToWorldMatrix(v, -2.05, 0, doorZ, _tmpVec);
  const ex = _tmpVec.x;
  const ez = _tmpVec.z;
  const gy = onSlab(ex, ez);

  P.busRide = null;
  P.x = ex;
  P.z = ez;
  P.y = gy;
  P.vx = 0; P.vz = 0; P.vy = 0;
  P.a = wrapAng(v.a - Math.PI * 0.5);
  input.fp = !!ride.prevFp;

  if (runtime.pm) {
    const origParent = ride.prevPmParent || S;
    if (runtime.pm.parent !== origParent) origParent.add(runtime.pm);
    runtime.pm.visible = true;
    runtime.pm.quaternion.identity();
    runtime.pm.position.set(P.x, P.y, P.z);
    runtime.pm.rotation.set(0, P.a, 0);
    runtime.pm.scale.setScalar(runtime.pm.rig?.baseScale || PERSON_SCALE);
  }

  if (v._busAI && v._busAI.state === 'waiting_alight') {
    v._busAI.waitT = Math.min(v._busAI.waitT, 1.2);
  }
  return true;
}

export function cancelBusRideImmediate(restorePos = false) {
  const { P, input, runtime } = GameState;
  const ride = P.busRide;
  if (!ride) return;
  const v = ride.bus;
  if (restorePos && v) {
    busLocalToWorldMatrix(v, -2.2, 0, BUS_FRONT_DOOR_Z, _tmpVec);
    P.x = _tmpVec.x;
    P.z = _tmpVec.z;
    P.y = onSlab(P.x, P.z);
    P.vx = 0; P.vz = 0; P.vy = 0;
  }
  P.busRide = null;
  input.fp = !!ride.prevFp;
  if (runtime.pm) {
    const origParent = ride.prevPmParent || S;
    if (runtime.pm.parent !== origParent) origParent.add(runtime.pm);
    runtime.pm.visible = true;
    runtime.pm.quaternion.identity();
    runtime.pm.rotation.set(0, P.a || 0, 0);
    runtime.pm.scale.setScalar(runtime.pm.rig?.baseScale || PERSON_SCALE);
  }
}

/* Fase 1 (input local en updatePhysics): caminata en el pasillo e interacciones con puertas/asientos */
export function stepBusRide(dt, ix, iy) {
  const { P, input } = GameState;
  const ride = P.busRide;
  if (!ride || !ride.bus) return;
  const v = ride.bus;
  const ai = v._busAI;
  const simDt = Math.min(dt, 0.05);

  // Acompañar el giro del ómnibus en la cámara
  if (ride.prevBusA != null) {
    const dYaw = wrapAng(v.a - ride.prevBusA);
    input.camYaw = wrapAng(input.camYaw + dYaw);
  }
  ride.prevBusA = v.a;
  if (ride.frontTriggerCd > 0) ride.frontTriggerCd -= simDt;

  if (ride.seatedIdx >= 0) {
    ride.isWalking = false;
    ride.nearSeatIdx = -1;
    ride.nearSeatOccupied = false;
    ride.nearOpenDoor = null;
    P.a = v.a;
    return;
  }

  // Caminar en coordenadas locales estrictamente dentro del pasillo/vestíbulos
  const mag = Math.hypot(ix, iy);
  ride.isWalking = mag > 0.08;
  if (ride.isWalking) {
    const nx = ix / Math.max(1, mag), ny = iy / Math.max(1, mag);
    const camFx = Math.sin(input.camYaw), camFz = Math.cos(input.camYaw);
    const camRx = -Math.cos(input.camYaw), camRz = Math.sin(input.camYaw);
    const wMoveX = camFx * (-ny) + camRx * nx;
    const wMoveZ = camFz * (-ny) + camRz * nx;
    const cs = Math.cos(v.a), sn = Math.sin(v.a);
    const localDx = wMoveX * cs - wMoveZ * sn;
    const localDz = wMoveX * sn + wMoveZ * cs;
    const spd = 2.15;
    const clamped = clampToBusAisle(ride.lx + localDx * spd * simDt, ride.lz + localDz * spd * simDt);
    ride.lx = clamped.lx;
    ride.lz = clamped.lz;
    ride.walkPh += simDt * 7.0;
    ride.localYaw = Math.atan2(localDx, localDz);
    P.a = wrapAng(v.a + ride.localYaw);
  }

  // Apertura automática de puerta delantera al acercarse caminando
  if (ai && ai.state === 'drive' && ai.spline && ride.frontTriggerCd <= 0 && ride.lz > 3.0 && ride.lx < -0.10) {
    ai.alightDoor = 'front';
    ai.stopS = wrapS(ai.s + 11.5, ai.spline.totalLen);
    ai.targetCurbShift = computeSafeCurbShift(sampleSplinePose(ai.spline, ai.stopS, 0, _poseTmp));
    ai.state = 'stopping_alight';
    GameState.hooks?.say?.('🚌 El chofer frena para abrirte la puerta delantera');
  }

  // Detectar puerta abierta cercana para bajar con E
  ride.nearOpenDoor = null;
  if (v._frontDoorT > 0.55 && Math.hypot(ride.lx - BUS_DOOR_X, ride.lz - BUS_FRONT_DOOR_Z) < 1.35) {
    ride.nearOpenDoor = 'front';
  } else if (v._rearDoorT > 0.55 && Math.hypot(ride.lx - BUS_DOOR_X, ride.lz - BUS_REAR_DOOR_Z) < 1.35) {
    ride.nearOpenDoor = 'rear';
  }

  // Detectar asiento más cercano para sentarse con E
  let bestSeat = -1;
  let bestSD = 1.28;
  for (let i = 0; i < BUS_SEATS.length; i++) {
    const s = BUS_SEATS[i];
    const d = Math.hypot(ride.lx - s.lx, ride.lz - s.lz);
    if (d < bestSD) {
      bestSD = d;
      bestSeat = i;
    }
  }
  ride.nearSeatIdx = bestSeat;
  ride.nearSeatOccupied = bestSeat >= 0 && !!(v._npcSeats && v._npcSeats.has(bestSeat));
}

/* Fase 2 (después de actualizar w.m en physics.js y ANTES de la cámara): anclaje exacto vía v.m.matrixWorld */
export function syncBusRideWorldPose(dt = 0.016) {
  const { P, input, runtime } = GameState;
  const ride = P.busRide;
  if (!ride || !ride.bus || !ride.bus.m) return;
  const v = ride.bus;
  const pm = runtime.pm;
  const simDt = Math.min(dt, 0.05);

  // Nunca permitir que el ómnibus quede oculto mientras estamos adentro
  if (!v.m.visible) v.m.visible = true;
  v.m.updateMatrixWorld(true);

  const pScale = (pm && pm.rig && pm.rig.baseScale) ? pm.rig.baseScale : PERSON_SCALE;
  let feetLx, feetLy, feetLz, eyeLy;
  if (ride.seatedIdx >= 0) {
    const seat = BUS_SEATS[ride.seatedIdx];
    feetLx = seat.lx;
    feetLz = seat.lz;
    feetLy = seat.seatY - 0.56 * pScale;
    eyeLy = Math.min(BUS_CEIL_Y - 0.24, seat.seatY + 0.62);
  } else {
    const clamped = clampToBusAisle(ride.lx, ride.lz);
    ride.lx = clamped.lx;
    ride.lz = clamped.lz;
    const floorY = getBusFloorY(ride.lz);
    feetLx = ride.lx;
    feetLz = ride.lz;
    feetLy = floorY;
    eyeLy = Math.min(2.16, floorY + 1.24); // Siempre >= 0.28 m bajo el techo interior (2.444 m)
  }

  ride.feetWorld.set(feetLx, feetLy, feetLz).applyMatrix4(v.m.matrixWorld);
  ride.camWorld.set(feetLx, eyeLy, feetLz).applyMatrix4(v.m.matrixWorld);
  ride.poseReady = true;

  P.x = ride.feetWorld.x;
  P.y = ride.feetWorld.y;
  P.z = ride.feetWorld.z;
  P.vx = 0;
  P.vy = 0;
  P.vz = 0;

  if (pm) {
    // Emparentar pm directamente a v.m (igual que chofer y pasajeros NPC) para cero desfase o flotación en 3ª persona
    if (pm.parent !== v.m) v.m.add(pm);
    const fpHide = runtime.fpBlend != null ? (runtime.fpBlend > 0.86) : !!input.fp;
    pm.visible = !fpHide;
    pm.scale.setScalar(pScale);
    pm.position.set(feetLx, feetLy, feetLz);
    if (ride.seatedIdx >= 0) {
      pm.rotation.set(0, 0, 0);
      if (pm.visible) animateHumanoid(pm, 'sit_car', { steer: 0 }, simDt);
    } else {
      pm.rotation.set(0, ride.localYaw || 0, 0);
      if (pm.visible) {
        if (ride.isWalking) animateHumanoid(pm, 'walk', { ph: ride.walkPh, speed: 2.15 }, simDt);
        else animateHumanoid(pm, 'idle', {}, simDt);
      }
    }
  }
}

export function getBusHudInfo() {
  const { P } = GameState;
  if (P.busRide && P.busRide.bus) {
    const v = P.busRide.bus;
    const ai = v._busAI;
    let extra = '';
    if (ai && ai.state === 'terminal_wait') {
      const sec = Math.max(0, Math.ceil(ai.terminalWaitT));
      const m = Math.floor(sec / 60), s = String(sec % 60).padStart(2, '0');
      extra = ` · Terminal (sale en ${m}:${s})`;
    } else if (ai && ai.state === 'stopping_alight') {
      extra = ai.alightDoor === 'rear' ? ' · Parada trasera solicitada' : ' · Frenando puerta delantera';
    } else if (ai && ai.state === 'waiting_alight') {
      extra = ' · Puerta abierta [E] Bajar';
    }
    return `🚌 Línea ${v.busLine} · ${v.busDest}${extra}`;
  }
  if (P.hailingBus) {
    return '✋ Haciendo seña al ómnibus ([F] bajar brazo)';
  }
  return null;
}

export function getAllBuses() {
  return _buses;
}
