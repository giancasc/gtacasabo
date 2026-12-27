/* ===== src/entities/busSystem.js — Sistema integral de ómnibus STM (Cutcsa 561) ===== */
import { GameState, PERSON_SCALE, cl, pick, rnd } from '../state.js';
import { S, markShared } from '../graphics.js';
import { onSlab, queryRoad } from '../world.js';
import { hit, rayWall } from '../physics.js';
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
const _tmpQuat = new THREE.Quaternion();
const _tmpUp = new THREE.Vector3(0, 1, 0);
let _buses = [];
let _roadGraph = null;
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

/* ---------- Grafo de calles reales (GameState.world.mapRoutes) y compilador de circuitos ---------- */
function buildRoadGraph() {
  const routes = (GameState.world.mapRoutes || []).filter(r => r && r.pts && r.pts.length >= 2 && r.name !== 'subida_cima_fortaleza');
  const routeMap = new Map();
  const nodes = [];
  const adj = [];
  const routeNodes = new Map();

  for (const rt of routes) {
    routeMap.set(rt.name, rt);
    const list = [];
    const pts = rt.pts;
    for (let i = 0; i < pts.length; i++) {
      const id = nodes.length;
      nodes.push({ id, rtName: rt.name, rt, ptIdx: i, x: pts[i][0], z: pts[i][1] });
      adj.push([]);
      list.push(id);
    }
    routeNodes.set(rt.name, list);
    // Aristas internas a lo largo de cada ruta
    for (let i = 0; i < pts.length - 1; i++) {
      const a = list[i], b = list[i + 1];
      const w = Math.hypot(nodes[a].x - nodes[b].x, nodes[a].z - nodes[b].z);
      adj[a].push({ to: b, w, sameRoute: true });
      adj[b].push({ to: a, w, sameRoute: true });
    }
    if (rt.closed && pts.length > 2) {
      const a = list[pts.length - 1], b = list[0];
      const w = Math.hypot(nodes[a].x - nodes[b].x, nodes[a].z - nodes[b].z);
      adj[a].push({ to: b, w, sameRoute: true });
      adj[b].push({ to: a, w, sameRoute: true });
    }
  }

  // Aristas de intersección entre rutas distintas (radio < 14 m)
  const MAX_LINK = 14.0;
  const MAX_LINK2 = MAX_LINK * MAX_LINK;
  for (let i = 0; i < nodes.length; i++) {
    const ni = nodes[i];
    for (let j = i + 1; j < nodes.length; j++) {
      const nj = nodes[j];
      if (ni.rtName === nj.rtName) continue;
      const dx = ni.x - nj.x, dz = ni.z - nj.z;
      const d2 = dx * dx + dz * dz;
      if (d2 <= MAX_LINK2) {
        const w = Math.sqrt(d2) + 4.0;
        adj[i].push({ to: j, w, sameRoute: false });
        adj[j].push({ to: i, w, sameRoute: false });
      }
    }
  }

  // Fallback de conectividad: si algún nodo extremo quedó sin enlace cruzado, unir con el nodo de otra ruta más cercano (< 28 m)
  for (let i = 0; i < nodes.length; i++) {
    const ni = nodes[i];
    const isEnd = !ni.rt.closed && (ni.ptIdx === 0 || ni.ptIdx === ni.rt.pts.length - 1);
    if (!isEnd) continue;
    const hasCross = adj[i].some(e => !e.sameRoute);
    if (hasCross) continue;
    let bestJ = -1, bestD2 = 28 * 28;
    for (let j = 0; j < nodes.length; j++) {
      const nj = nodes[j];
      if (nj.rtName === ni.rtName) continue;
      const d2 = (ni.x - nj.x) ** 2 + (ni.z - nj.z) ** 2;
      if (d2 < bestD2) { bestD2 = d2; bestJ = j; }
    }
    if (bestJ >= 0) {
      const w = Math.sqrt(bestD2) + 12.0;
      adj[i].push({ to: bestJ, w, sameRoute: false });
      adj[bestJ].push({ to: i, w, sameRoute: false });
    }
  }

  _roadGraph = { nodes, adj, routeMap, routeNodes };
  return _roadGraph;
}

function dijkstraNodes(graph, startId, goalIdsSet, preferRouteSet = null) {
  const n = graph.nodes.length;
  const dist = new Float64Array(n);
  const prev = new Int32Array(n);
  const used = new Uint8Array(n);
  dist.fill(1e15);
  prev.fill(-1);
  dist[startId] = 0;

  for (let iter = 0; iter < n; iter++) {
    let u = -1, best = 1e15;
    for (let i = 0; i < n; i++) {
      if (!used[i] && dist[i] < best) { best = dist[i]; u = i; }
    }
    if (u < 0) break;
    if (goalIdsSet.has(u)) {
      const path = [];
      let cur = u;
      while (cur >= 0) { path.push(cur); cur = prev[cur]; }
      path.reverse();
      return path;
    }
    used[u] = 1;
    const edges = graph.adj[u];
    for (let ei = 0; ei < edges.length; ei++) {
      const e = edges[ei];
      let w = e.w;
      if (preferRouteSet && !preferRouteSet.has(graph.nodes[e.to].rtName)) {
        w *= 2.4;
      }
      const nd = dist[u] + w;
      if (nd < dist[e.to]) {
        dist[e.to] = nd;
        prev[e.to] = u;
      }
    }
  }
  return null;
}

function nearestNodeOnRoute(graph, routeName, x, z) {
  const list = graph.routeNodes.get(routeName);
  if (!list || !list.length) return -1;
  let best = list[0], bd2 = 1e15;
  for (const id of list) {
    const nd = graph.nodes[id];
    const d2 = (nd.x - x) ** 2 + (nd.z - z) ** 2;
    if (d2 < bd2) { bd2 = d2; best = id; }
  }
  return best;
}

function sampleCenterlinePathToWaypoints(centerPts, widths, laneScale = 1.0, stepM = 6.5) {
  const out = [];
  if (centerPts.length < 2) return out;
  for (let i = 0; i < centerPts.length; i++) {
    const p = centerPts[i];
    const pPrev = centerPts[Math.max(0, i - 1)];
    const pNext = centerPts[Math.min(centerPts.length - 1, i + 1)];
    let dx = pNext[0] - pPrev[0];
    let dz = pNext[1] - pPrev[1];
    const len = Math.hypot(dx, dz) || 1;
    const tx = dx / len, tz = dz / len;
    const halfW = (widths[i] || 10.6) * 0.5;
    const laneOff = Math.min(2.35, halfW * 0.44) * laneScale;
    const wx = p[0] - tz * laneOff;
    const wz = p[1] + tx * laneOff;
    if (out.length > 0) {
      const prev = out[out.length - 1];
      const segD = Math.hypot(wx - prev.x, wz - prev.z);
      if (segD < 1.2) continue;
      if (segD > stepM * 1.35) {
        const sub = Math.ceil(segD / stepM);
        for (let s = 1; s < sub; s++) {
          const t = s / sub;
          out.push({
            x: prev.x + (wx - prev.x) * t,
            z: prev.z + (wz - prev.z) * t,
            cx: prev.cx + (p[0] - prev.cx) * t,
            cz: prev.cz + (p[1] - prev.cz) * t,
            halfW,
            tx, tz
          });
        }
      }
    }
    out.push({ x: wx, z: wz, cx: p[0], cz: p[1], halfW, tx, tz });
  }
  return out;
}

function buildTerminalCerroLoopPoints(bayIdx) {
  const bIdx = cl(bayIdx | 0, 0, 12);
  const bayCx = 423.0 + bIdx * 5.4;
  const bayCz = -259.25;
  const stopX = bayCx - 0.55;
  const stopZ = bayCz - 0.55;
  const entryX = Math.max(418.0, bayCx - 7.4);
  const exitX = Math.min(489.5, bayCx + 7.4);
  const pts = [
    // Entrada desde vc_tc_ramirez [492, -168] subiendo por calle_nueva (borde Este)
    { x: 494.3, z: -172.0, halfW: 6.4, maxSpd: 7.5 },
    { x: 494.4, z: -182.0, halfW: 6.4, maxSpd: 7.5 },
    { x: 500.2, z: -204.0, halfW: 6.4, maxSpd: 7.0 },
    { x: 506.0, z: -226.4, halfW: 6.4, maxSpd: 6.5 },
    { x: 504.2, z: -236.0, halfW: 6.4, maxSpd: 5.8 },
    // Dobla Oeste por calle_nueva (norte de Manzana Este)
    { x: 491.6, z: -244.4, halfW: 6.4, maxSpd: 6.5 },
    { x: 454.0, z: -244.4, halfW: 6.4, maxSpd: 7.0 },
    { x: 415.6, z: -244.4, halfW: 6.4, maxSpd: 6.2 },
    // Sigue por calle_nueva_2 hacia el Oeste y rodea por calle_nueva_5 al Norte de Isla Norte
    { x: 405.6, z: -244.4, halfW: 6.4, maxSpd: 5.8 },
    { x: 398.0, z: -250.2, halfW: 6.4, maxSpd: 5.5 },
    { x: 392.0, z: -258.5, halfW: 6.4, maxSpd: 5.2 },
    { x: 405.9, z: -271.5, halfW: 6.4, maxSpd: 5.5 },
    { x: 415.6, z: -274.0, halfW: 6.4, maxSpd: 5.5 },
    // Entra a la pista asfaltada Norte de Isla Norte (z = -266.1) avanzando al Este hasta la dársena
    { x: 418.5, z: -266.1, halfW: 4.5, maxSpd: 5.2 }
  ];
  if (entryX > 424.0) {
    for (let x = 425.0; x < entryX; x += 9.0) {
      pts.push({ x, z: -266.1, halfW: 4.5, maxSpd: 5.0 });
    }
  }
  pts.push({ x: entryX, z: -266.1, halfW: 4.5, maxSpd: 4.2 });
  // Entrada diagonal 45° a la dársena asignada
  pts.push({ x: bayCx - 3.6, z: bayCz - 3.6, halfW: 4.5, maxSpd: 3.4, isTerminalBay: true });
  pts.push({
    x: stopX,
    z: stopZ,
    halfW: 4.5,
    maxSpd: 2.2,
    isTerminalStop: true,
    isTerminalBay: true,
    waitSec: BUS_TERMINAL_WAIT_SEC,
    heading: Math.PI / 4
  });
  // Salida diagonal hacia la pista asfaltada Sur de Isla Norte (z = -251.8)
  pts.push({ x: bayCx + 3.6, z: bayCz + 3.6, halfW: 4.5, maxSpd: 3.6, isTerminalBay: true });
  pts.push({ x: exitX, z: -251.8, halfW: 4.5, maxSpd: 4.6, isTerminalBay: true });
  for (let x = exitX + 9.0; x < 489.5; x += 9.0) {
    pts.push({ x, z: -251.8, halfW: 4.5, maxSpd: 5.5, isTerminalBay: true });
  }
  pts.push({ x: 490.2, z: -251.4, halfW: 4.5, maxSpd: 5.0, isTerminalBay: true });
  // Curva limpia esquivando Despacho (497,-259.4) y árbol (496.6,-254.6) hacia calle_nueva
  pts.push({ x: 496.4, z: -244.0, halfW: 6.0, maxSpd: 5.0, isTerminalBay: true });
  pts.push({ x: 500.2, z: -236.0, halfW: 6.4, maxSpd: 5.2 });
  // Bajada por calle_nueva (carril derecho Oeste) hacia vc_tc_ramirez [492, -168]
  pts.push({ x: 501.4, z: -226.4, halfW: 6.4, maxSpd: 6.2 });
  pts.push({ x: 495.6, z: -204.0, halfW: 6.4, maxSpd: 6.8 });
  pts.push({ x: 489.6, z: -182.0, halfW: 6.4, maxSpd: 7.2 });
  pts.push({ x: 489.6, z: -170.0, halfW: 6.4, maxSpd: 7.5 });
  return pts;
}

function buildBusLoopWaypoints(lineDef, spawnPose) {
  const graph = _roadGraph || buildRoadGraph();
  const termIdx = lineDef.legs.indexOf('__TERMINAL__');
  const legNames = lineDef.legs.filter(l => l !== '__TERMINAL__' && graph.routeMap.has(l));
  if (!legNames.length) return buildTerminalCerroLoopPoints(lineDef.bayIdx);

  const preferSet = new Set(legNames);
  const fullWaypoints = [];

  const appendLegChain = (chain) => {
    for (let i = 0; i < chain.length - 1; i++) {
      const rtA = chain[i];
      const rtB = chain[i + 1];
      if (!graph.routeMap.has(rtA) || !graph.routeMap.has(rtB)) continue;
      // Determinar el nodo de inicio y el conjunto de nodos objetivo en rtB
      const startList = graph.routeNodes.get(rtA) || [];
      const goalList = graph.routeNodes.get(rtB) || [];
      if (!startList.length || !goalList.length) continue;

      let startNode = startList[0];
      if (fullWaypoints.length > 0) {
        const last = fullWaypoints[fullWaypoints.length - 1];
        startNode = nearestNodeOnRoute(graph, rtA, last.cx ?? last.x, last.cz ?? last.z);
      } else if (spawnPose) {
        startNode = nearestNodeOnRoute(graph, rtA, spawnPose.x, spawnPose.z);
      }

      const goalSet = new Set(goalList);
      const pathIds = dijkstraNodes(graph, startNode, goalSet, preferSet);
      if (!pathIds || pathIds.length < 2) continue;

      // Excluir el último nodo (pertenece a rtB, será el inicio del próximo tramo)
      const sliceLen = i === chain.length - 2 ? pathIds.length : pathIds.length - 1;
      const centerPts = [];
      const widths = [];
      for (let k = 0; k < sliceLen; k++) {
        const nd = graph.nodes[pathIds[k]];
        centerPts.push([nd.x, nd.z]);
        widths.push(nd.rt.width || 10.6);
      }
      if (centerPts.length >= 2) {
        const sampled = sampleCenterlinePathToWaypoints(centerPts, widths, 1.0, 6.8);
        for (const wp of sampled) fullWaypoints.push(wp);
      }
    }
  };

  const outbound = lineDef.legs.slice(0, termIdx >= 0 ? termIdx : lineDef.legs.length).filter(n => graph.routeMap.has(n));
  const inbound = termIdx >= 0 ? lineDef.legs.slice(termIdx + 1).filter(n => graph.routeMap.has(n)) : [];

  // Asegurar que la ida llegue a vc_tc_ramirez
  if (outbound.length && outbound[outbound.length - 1] !== 'vc_tc_ramirez' && graph.routeMap.has('vc_tc_ramirez')) {
    outbound.push('vc_tc_ramirez');
  }
  appendLegChain(outbound);

  // Conectar al punto de entrada [492, -168] de la Terminal del Cerro
  if (fullWaypoints.length) {
    const last = fullWaypoints[fullWaypoints.length - 1];
    const dEnd = Math.hypot(last.x - 492, last.z - (-168));
    if (dEnd > 14 && graph.routeMap.has('vc_tc_ramirez')) {
      const startNd = nearestNodeOnRoute(graph, 'vc_tc_ramirez', last.cx ?? last.x, last.cz ?? last.z);
      const goalNd = nearestNodeOnRoute(graph, 'vc_tc_ramirez', 492, -168);
      if (startNd >= 0 && goalNd >= 0 && startNd !== goalNd) {
        const extra = dijkstraNodes(graph, startNd, new Set([goalNd]), preferSet);
        if (extra && extra.length >= 2) {
          const sampled = sampleCenterlinePathToWaypoints(
            extra.map(id => [graph.nodes[id].x, graph.nodes[id].z]),
            extra.map(id => graph.nodes[id].rt.width || 10.6),
            1.0,
            6.8
          );
          for (const wp of sampled) fullWaypoints.push(wp);
        }
      }
    }
  }

  // Agregar circuito completo de entrada, dársena diagonal E(bayIdx) (120s) y salida de Terminal del Cerro
  const termPts = buildTerminalCerroLoopPoints(lineDef.bayIdx);
  for (const wp of termPts) fullWaypoints.push(wp);

  // Tramo de vuelta desde vc_tc_ramirez hasta el inicio del recorrido
  if (inbound.length) {
    appendLegChain(inbound);
  }

  // Cerrar el bucle limpio sobre calles reales desde el final de inbound hasta el primer punto del recorrido
  if (fullWaypoints.length > 4) {
    const firstWp = fullWaypoints[0];
    const lastWp = fullWaypoints[fullWaypoints.length - 1];
    const closeGap = Math.hypot(firstWp.x - lastWp.x, firstWp.z - lastWp.z);
    if (closeGap > 18) {
      const firstRt = outbound[0];
      const lastRt = inbound.length ? inbound[inbound.length - 1] : 'vc_tc_ramirez';
      const sNd = nearestNodeOnRoute(graph, lastRt, lastWp.cx ?? lastWp.x, lastWp.cz ?? lastWp.z);
      const gNd = nearestNodeOnRoute(graph, firstRt, firstWp.cx ?? firstWp.x, firstWp.cz ?? firstWp.z);
      if (sNd >= 0 && gNd >= 0 && sNd !== gNd) {
        const closeIds = dijkstraNodes(graph, sNd, new Set([gNd]), preferSet);
        if (closeIds && closeIds.length >= 2) {
          const sampled = sampleCenterlinePathToWaypoints(
            closeIds.slice(0, -1).map(id => [graph.nodes[id].x, graph.nodes[id].z]),
            closeIds.slice(0, -1).map(id => graph.nodes[id].rt.width || 10.6),
            1.0,
            6.8
          );
          for (const wp of sampled) fullWaypoints.push(wp);
        }
      }
    }
  }

  // Completar direcciones y evitar puntos duplicados pegados o zigzags cerrados
  const cleaned = [];
  for (let i = 0; i < fullWaypoints.length; i++) {
    const wp = fullWaypoints[i];
    if (cleaned.length > 0 && !wp.isTerminalStop) {
      const prev = cleaned[cleaned.length - 1];
      const segD = Math.hypot(wp.x - prev.x, wp.z - prev.z);
      if (segD < 1.8) continue;
      // Filtrar retrocesos cortos de 180° en empalmes (salvo maniobras de dársena)
      if (cleaned.length >= 2 && !wp.isTerminalBay && !prev.isTerminalBay && segD < 10) {
        const p2 = cleaned[cleaned.length - 2];
        const v1x = prev.x - p2.x, v1z = prev.z - p2.z;
        const v2x = wp.x - prev.x, v2z = wp.z - prev.z;
        const l1 = Math.hypot(v1x, v1z) || 1, l2 = Math.hypot(v2x, v2z) || 1;
        if ((v1x * v2x + v1z * v2z) / (l1 * l2) < -0.55) continue;
      }
    }
    cleaned.push({
      x: wp.x,
      z: wp.z,
      cx: wp.cx != null ? wp.cx : wp.x,
      cz: wp.cz != null ? wp.cz : wp.z,
      halfW: wp.halfW || 5.4,
      maxSpd: wp.maxSpd || null,
      isTerminalStop: !!wp.isTerminalStop,
      isTerminalBay: !!wp.isTerminalBay,
      waitSec: wp.waitSec || 0,
      heading: wp.heading != null ? wp.heading : null
    });
  }
  return cleaned;
}

function findClosestWaypointIdx(wps, x, z, heading) {
  if (!wps || !wps.length) return 0;
  const fx = Math.sin(heading || 0), fz = Math.cos(heading || 0);
  let bestIdx = 0;
  let bestScore = 1e15;
  for (let i = 0; i < wps.length; i++) {
    if (wps[i].isTerminalBay) continue;
    const w0 = wps[i];
    const w1 = wps[(i + 1) % wps.length];
    const dx = w0.x - x, dz = w0.z - z;
    const d = Math.hypot(dx, dz);
    const tx = w1.x - w0.x, tz = w1.z - w0.z;
    const tlen = Math.hypot(tx, tz) || 1;
    const dot = (tx / tlen) * fx + (tz / tlen) * fz;
    const alignPen = dot < -0.15 ? 45 : (1 - dot) * 8;
    const score = d + alignPen;
    if (score < bestScore) {
      bestScore = score;
      bestIdx = i;
    }
  }
  return bestIdx;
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
  _roadGraph = null;
  buildRoadGraph();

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

    const waypoints = buildBusLoopWaypoints(lineDef, v._spawnPose || { x: v.x, z: v.z, a: v.a });
    const startIdx = findClosestWaypointIdx(waypoints, v.x, v.z, v.a);
    const nextIdx = (startIdx + 1) % Math.max(1, waypoints.length);

    v._busAI = {
      state: 'drive', // 'drive' | 'stopping_hail' | 'waiting_hail' | 'rage_ram' | 'rejoin_route' | 'terminal_wait' | 'stopping_alight' | 'waiting_alight'
      waypoints,
      wpIdx: nextIdx,
      waitT: 0,
      terminalWaitT: 0,
      doorCloseT: 0,
      alightDoor: null,
      alightTarget: null,
      hailTarget: null,
      hailOrigin: null,
      rejectedNoMoney: false,
      rageT: 0,
      rageStuckT: 0,
      rageReverseT: 0,
      rageSteer: 0.45,
      stuckT: 0,
      wpStaleT: 0,
      revT: 0,
      revSteer: 0.4,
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
    v.x = pose.x;
    v.z = pose.z;
    v.a = pose.a;
    v.v = 0; v.vx = 0; v.vz = 0; v.yawVel = 0;
    v.roll = 0; v.rollVel = 0; v.pitch = 0; v.pitchVel = 0;
    v.steerAngle = 0;
    v._frontDoorOpen = false;
    v._rearDoorOpen = false;
    v._frontDoorT = 0;
    v._rearDoorT = 0;
    const ai = v._busAI;
    ai.state = 'drive';
    ai.wpIdx = (findClosestWaypointIdx(ai.waypoints, v.x, v.z, v.a) + 1) % Math.max(1, ai.waypoints.length);
    ai.waitT = 0;
    ai.terminalWaitT = 0;
    ai.doorCloseT = 0;
    ai.alightDoor = null;
    ai.alightTarget = null;
    ai.hailTarget = null;
    ai.hailOrigin = null;
    ai.rejectedNoMoney = false;
    ai.rageT = 0;
    ai.rageStuckT = 0;
    ai.rageReverseT = 0;
    ai.stuckT = 0;
    ai.wpStaleT = 0;
    ai.revT = 0;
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

/* ---------- Cálculo de parada al ras del cordón SIN meterse en la vereda ---------- */
function computeCurbStopTarget(v, ai, px, pz, alignDoorZ = BUS_FRONT_DOOR_Z) {
  const wps = ai.waypoints;
  if (!wps || wps.length < 2) {
    const fx = Math.sin(v.a), fz = Math.cos(v.a);
    return { x: v.x + fx * 6, z: v.z + fz * 6, heading: v.a };
  }
  // Buscar el segmento más cercano cerca del wpIdx actual
  let bestI = ai.wpIdx;
  let bestD = 1e12;
  let bestProj = null;
  const n = wps.length;
  for (let off = -4; off <= 8; off++) {
    const i0 = ((ai.wpIdx + off) % n + n) % n;
    const i1 = (i0 + 1) % n;
    const w0 = wps[i0], w1 = wps[i1];
    const ax = w0.cx ?? w0.x, az = w0.cz ?? w0.z;
    const bx = w1.cx ?? w1.x, bz = w1.cz ?? w1.z;
    const sx = bx - ax, sz = bz - az;
    const slen2 = sx * sx + sz * sz;
    if (slen2 < 1e-4) continue;
    const t = cl(((px - ax) * sx + (pz - az) * sz) / slen2, 0, 1);
    const qx = ax + sx * t, qz = az + sz * t;
    const d = Math.hypot(px - qx, pz - qz);
    if (d < bestD) {
      bestD = d;
      bestI = i0;
      const slen = Math.sqrt(slen2);
      bestProj = { qx, qz, tx: sx / slen, tz: sz / slen, halfW: w0.halfW || 5.4 };
    }
  }
  if (!bestProj) {
    const fx = Math.sin(v.a), fz = Math.cos(v.a);
    return { x: v.x + fx * 8, z: v.z + fz * 8, heading: v.a };
  }
  const { qx, qz, tx, tz, halfW } = bestProj;
  // Mantener el borde derecho del bus estrictamente dentro de la calzada (NO subir a vereda)
  const rq = queryRoad(qx, qz);
  const roadHalfW = (rq && rq.halfW > 1.5 && rq.dist < 8) ? rq.halfW : halfW;
  const maxSafeOffset = Math.max(0.4, roadHalfW - BUS_HALF_W - 0.25);
  const laneOff = Math.min(maxSafeOffset, Math.max(1.2, maxSafeOffset));
  // Derecha de la marcha: (-tz, +tx)
  const sx = qx - tz * laneOff - tx * alignDoorZ;
  const sz = qz + tx * laneOff - tz * alignDoorZ;
  return { x: sx, z: sz, heading: Math.atan2(tx, tz) };
}

/* ---------- Terminar modo furia tras 1 impacto (o escape definitivo) ---------- */
function finishRageRam(v, satisfied) {
  const ai = v._busAI;
  if (!ai) return;
  ai.state = 'rejoin_route';
  ai.rageT = 0;
  ai.rageStuckT = 0;
  ai.rageReverseT = 0;
  ai.wpIdx = findClosestWaypointIdx(ai.waypoints, v.x, v.z, v.a);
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
  if (!P.hailingBus || P.veh || P.busRide || P.passenger || G.inside >= 0 || P.ragdollT > 0) return false;
  // Si otro bus ya está frenando o esperando por el jugador, no frenan todos juntos
  for (const other of _buses) {
    if (other === v || !other._busAI) continue;
    if (other._busAI.state === 'stopping_hail' || other._busAI.state === 'waiting_hail') return false;
  }
  const fx = Math.sin(v.a), fz = Math.cos(v.a);
  const rx = -Math.cos(v.a), rz = Math.sin(v.a);
  const dx = P.x - v.x, dz = P.z - v.z;
  const fwdDist = dx * fx + dz * fz;
  const rightDist = dx * rx + dz * rz;
  // Jugador adelante del bus, cerca de la calle/vereda (preferiblemente derecha)
  if (fwdDist < 1.5 || fwdDist > 42.0) return false;
  if (rightDist < -4.5 || rightDist > 12.5) return false;
  // Verificar que realmente está cerca de la traza actual del bus
  const target = computeCurbStopTarget(v, ai, P.x, P.z, BUS_FRONT_DOOR_Z);
  ai.hailTarget = target;
  ai.hailOrigin = { x: P.x, z: P.z };
  ai.rejectedNoMoney = false;
  ai.state = 'stopping_hail';
  GameState.hooks?.say?.(`🚌 Línea ${v.busLine} frenando para vos...`);
  return true;
}

function stepSingleBus(v, simDt) {
  const ai = v._busAI;
  if (!ai) return;
  const { G, P, world } = GameState;
  const wps = ai.waypoints;
  if (!wps || !wps.length) return;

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

  const fx = Math.sin(v.a), fz = Math.cos(v.a);
  const rx = -Math.cos(v.a), rz = Math.sin(v.a);

  // ---- Estado: esperando en dársena Terminal del Cerro (120 s) ----
  if (ai.state === 'terminal_wait') {
    haltBus(v, simDt);
    ai.terminalWaitT -= simDt;
    if (ai.terminalWaitT <= 0) {
      v._frontDoorOpen = false;
      v._rearDoorOpen = false;
      ai.doorCloseT = 0.7;
      ai.wpIdx = (ai.wpIdx + 1) % wps.length;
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
      ai.hailTarget = null;
      ai.state = 'drive';
      return;
    }
    // Si intentó subir sin $50: cerrar normal tras 1.8 s sin enfurecerse
    if (ai.rejectedNoMoney) {
      if (ai.waitT <= 0) {
        v._frontDoorOpen = false;
        ai.doorCloseT = 0.65;
        ai.rejectedNoMoney = false;
        ai.hailTarget = null;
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

  // ---- Navegación por waypoints (drive / rejoin_route / stopping_hail / stopping_alight) ----
  let goalX, goalZ, isStopGoal = false, stopHeading = null, maxWpSpd = 10.2;

  if (ai.state === 'stopping_hail' && ai.hailTarget) {
    goalX = ai.hailTarget.x;
    goalZ = ai.hailTarget.z;
    isStopGoal = true;
    stopHeading = ai.hailTarget.heading;
    const dStop = Math.hypot(goalX - v.x, goalZ - v.z);
    const passed = ((goalX - v.x) * fx + (goalZ - v.z) * fz) < -1.8;
    if (dStop < 1.35 || passed) {
      haltBus(v, simDt);
      if (stopHeading != null) v.a = stopHeading;
      v._frontDoorOpen = true;
      ai.waitT = BUS_HAIL_WAIT_SEC;
      ai.state = 'waiting_hail';
      return;
    }
    maxWpSpd = cl(dStop * 0.58, 1.8, 8.8);
  } else if (ai.state === 'stopping_alight' && ai.alightTarget) {
    goalX = ai.alightTarget.x;
    goalZ = ai.alightTarget.z;
    isStopGoal = true;
    stopHeading = ai.alightTarget.heading;
    const dStop = Math.hypot(goalX - v.x, goalZ - v.z);
    const passed = ((goalX - v.x) * fx + (goalZ - v.z) * fz) < -1.5;
    if (dStop < 1.45 || passed) {
      haltBus(v, simDt);
      if (stopHeading != null) v.a = stopHeading;
      if (ai.alightDoor === 'rear') v._rearDoorOpen = true;
      else v._frontDoorOpen = true;
      ai.waitT = 4.5;
      ai.state = 'waiting_alight';
      return;
    }
    maxWpSpd = cl(dStop * 0.62, 1.8, 8.2);
  } else {
    // Avanzar waypoints (por distancia O por haber cruzado el plano del waypoint, evitando orbitar en círculos)
    const nWps = wps.length;
    let advanced = false;
    for (let s = 0; s < 5; s++) {
      const wp = wps[ai.wpIdx];
      const prevWp = wps[(ai.wpIdx - 1 + nWps) % nWps];
      const nextWp = wps[(ai.wpIdx + 1) % nWps];
      const d = Math.hypot(wp.x - v.x, wp.z - v.z);
      const reachR = wp.isTerminalStop ? 2.6 : (wp.isTerminalBay ? 4.8 : 7.8);

      // ¿Ya cruzamos el waypoint a lo largo del tramo (prev -> wp) o el siguiente ya está más cerca?
      let passedWp = false;
      if (!wp.isTerminalStop && d < 16.0) {
        const segX = wp.x - prevWp.x, segZ = wp.z - prevWp.z;
        const segL = Math.hypot(segX, segZ);
        if (segL > 0.5) {
          const along = ((v.x - wp.x) * segX + (v.z - wp.z) * segZ) / segL;
          if (along > -0.5) passedWp = true;
        }
        if (!passedWp) {
          const dNext = Math.hypot(nextWp.x - v.x, nextWp.z - v.z);
          if (dNext < d && d < 12.5) passedWp = true;
        }
      }

      if (d < reachR || passedWp) {
        if (wp.isTerminalStop) {
          v.x = wp.x;
          v.z = wp.z;
          if (wp.heading != null) v.a = wp.heading;
          haltBus(v, simDt);
          v._frontDoorOpen = true;
          v._rearDoorOpen = true;
          ai.terminalWaitT = wp.waitSec || BUS_TERMINAL_WAIT_SEC;
          ai.wpStaleT = 0;
          ai.state = 'terminal_wait';
          return;
        }
        ai.wpIdx = (ai.wpIdx + 1) % nWps;
        ai.wpStaleT = 0;
        advanced = true;
        if (ai.state === 'rejoin_route') ai.state = 'drive';
      } else {
        break;
      }
    }

    const wp = wps[ai.wpIdx];
    // Failsafe anti-órbita: si un ómnibus pasa >7 s moviéndose hacia el mismo waypoint sin alcanzarlo, avanzar
    const moveSpdNow = Math.hypot(v.vx || 0, v.vz || 0);
    if (!advanced && moveSpdNow > 1.2) {
      ai.wpStaleT = (ai.wpStaleT || 0) + simDt;
      if (ai.wpStaleT > 7.0) {
        ai.wpStaleT = 0;
        if (wp.isTerminalStop && Math.hypot(wp.x - v.x, wp.z - v.z) < 9.0) {
          v.x = wp.x; v.z = wp.z;
          if (wp.heading != null) v.a = wp.heading;
          haltBus(v, simDt);
          v._frontDoorOpen = true;
          v._rearDoorOpen = true;
          ai.terminalWaitT = wp.waitSec || BUS_TERMINAL_WAIT_SEC;
          ai.state = 'terminal_wait';
          return;
        }
        ai.wpIdx = (ai.wpIdx + 1) % nWps;
      }
    } else if (advanced) {
      ai.wpStaleT = 0;
    }

    // Punto de mira adelantado (pure-pursuit lookahead ~9 m en calle, directo en dársenas)
    const curWp = wps[ai.wpIdx];
    if (curWp.isTerminalStop || curWp.isTerminalBay) {
      goalX = curWp.x;
      goalZ = curWp.z;
    } else {
      const lookTargetDist = 9.5;
      let acc = Math.hypot(curWp.x - v.x, curWp.z - v.z);
      let li = ai.wpIdx;
      while (acc < lookTargetDist && li !== (ai.wpIdx + 3) % nWps) {
        const nxt = (li + 1) % nWps;
        if (wps[nxt].isTerminalStop || wps[nxt].isTerminalBay) break;
        acc += Math.hypot(wps[nxt].x - wps[li].x, wps[nxt].z - wps[li].z);
        li = nxt;
      }
      goalX = wps[li].x;
      goalZ = wps[li].z;
    }
    maxWpSpd = curWp.maxSpd || 9.8;
    // Detectar seña del jugador con el brazo levantado (solo en modo drive fuera de las dársenas)
    if (ai.state === 'drive' && !curWp.isTerminalBay) {
      if (detectHailForBus(v, ai)) return;
    }
  }

  // Reversa corta si se trabó en ruta normal
  if (ai.revT > 0) {
    ai.revT -= simDt;
    applyBusDrivePhysics(v, ai.revSteer, -4.0, simDt);
    return;
  }

  const dxG = goalX - v.x, dzG = goalZ - v.z;
  const tgtA = Math.atan2(dxG, dzG);
  const angErr = wrapAng(tgtA - v.a);
  let steer = angErr * 1.35;
  let desiredV = maxWpSpd;

  // Frenar bien en curvas cerradas para que el radio de giro siempre entre dentro de la calzada
  if (Math.abs(angErr) > 0.30) desiredV *= cl(1 - Math.abs(angErr) * 0.55, 0.24, 0.90);

  // Detección de muros adelante
  const dC = rayWall(v.x + fx * 3.8, v.z + fz * 3.8, fx, fz, 11.0, 0.9);
  if (dC < 10.0) {
    desiredV = Math.min(desiredV, Math.max(1.6, (dC / 10.0) * maxWpSpd));
  }

  // Respetar distancia con otros vehículos adelante (para no atravesar autos ni otros buses)
  const vehs = world.vehs || [];
  for (let i = 0; i < vehs.length; i++) {
    const o = vehs[i];
    if (!o || o === v || o._mpHiddenBy) continue;
    const odx = o.x - v.x, odz = o.z - v.z;
    const fDist = odx * fx + odz * fz;
    if (fDist < 2.0 || fDist > 16.5) continue;
    const rDist = odx * rx + odz * rz;
    if (Math.abs(rDist) < (o.r || 1.7) + 1.55) {
      if (fDist < 8.5) {
        desiredV = 0;
        break;
      }
      desiredV = Math.min(desiredV, 3.0);
    }
  }

  const curSpd = Math.hypot(v.vx || 0, v.vz || 0);
  if (desiredV > 2.5 && curSpd < 0.25 && !isStopGoal) {
    ai.stuckT += simDt;
    if (ai.stuckT > 2.6) {
      ai.stuckT = 0;
      ai.revT = 0.9;
      ai.revSteer = angErr >= 0 ? -0.45 : 0.45;
    }
  } else {
    ai.stuckT = 0;
  }

  applyBusDrivePhysics(v, steer, desiredV, simDt);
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
  ai.alightDoor = 'rear';
  ai.alightTarget = computeCurbStopTarget(v, ai, v.x + Math.sin(v.a) * 14, v.z + Math.cos(v.a) * 14, BUS_REAR_DOOR_Z);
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
  if (ai && ai.state === 'drive' && ride.frontTriggerCd <= 0 && ride.lz > 3.0 && ride.lx < -0.10) {
    ai.alightDoor = 'front';
    ai.alightTarget = computeCurbStopTarget(v, ai, v.x + Math.sin(v.a) * 12, v.z + Math.cos(v.a) * 12, BUS_FRONT_DOOR_Z);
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
