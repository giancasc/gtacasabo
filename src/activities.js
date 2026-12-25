/* ===== src/activities.js — Trabajos reequilibrados, Buber y GPS ===== */
import {
  GameState, P_, O, cl, rnd, pick, es_, PERSON_SCALE, registerResetHandler
} from './state.js';
import {
  W2, WORLD_ROOT, M, UNIT_BAG, disposeObj
} from './graphics.js';
import { spot, nearP, onSlab, label } from './world.js';
import {
  hit, setVehicleDoor, ensureVehicleDoors, getVehicleSeatSpec, getVehicleSeatWorldPose
} from './physics.js';
import { animateHumanoid } from './humanoid.js';
import {
  registerRoadGraphProvider,
  generateLongRaceRoute
} from './raceRoutes.js';
import { isMultiplayerActive } from './multiplayer.js';
import { spawnVeh } from './entities/vehicleModels.js';

/* Inicialización defensiva del contrato compartido */
GameState.hooks = GameState.hooks || {};
GameState.fx = GameState.fx || {};

let _say = () => {};
let _snd = () => {};
let _sms = () => {};
let _person = null;

let jm = null;
let buberBeacon = null;
let raceBeacon = null;
let raceBeaconPillar = null;
let raceBeaconRing = null;
let raceCpActive = null;
let raceCpActiveRing = null;
let raceCpActiveBeam = null;
let raceCpActiveChevron = null;
let raceCpPreview = null;
let raceCpPreviewRing = null;
let raceCpPreviewBeam = null;
let raceBeaconT = 0;
const bagMatTrash = M(0x111111);
const bagMatCarton = M(0xb08968);

let rtT = 0, rtX = 1e9, rtZ = 1e9;

/* Estado de HUD exportado para que ui.js renderice sin innerHTML por frame */
export const activityHudState = {
  jobActive: false,
  jobLine1: '',
  jobLine2: '',
  jobAngle: 0,
  wpVisible: false,
  wpText: ''
};

/* ---------- Trabajos reequilibrados ($350-$900 + timers) ---------- */
export function endJ() {
  const JB = GameState.runtime.JB;
  if (JB && JB.bags) {
    for (const b of JB.bags) disposeObj(b);
  }
  GameState.runtime.JB = null;
  if (jm) jm.visible = false;
  activityHudState.jobActive = false;
}

export function startJ(k) {
  endJ();
  /* Trabajos, Buber y Carreras Callejeras son mutuamente excluyentes */
  if (isSoloRaceActive()) cancelSoloRace(true);
  if (GameState.runtime.buber && (GameState.runtime.buber.active || GameState.runtime.buber.ride || GameState.runtime.buber.offer)) {
    setBuberActive(false, true);
  }
  const P = GameState.P;
  let pts, pay, name, timeLimit, bags = null;
  if (k === 'trash') {
    pts = []; bags = [];
    for (let i = 0; i < 5; i++) {
      const s = pickMapRouteSpot(P.x, P.z, 22, 118, true);
      pts.push({ x: s.x, z: s.z, t: 'Juntá la basura' });
      const b = new THREE.Mesh(UNIT_BAG, bagMatTrash);
      b.position.set(s.x, onSlab(s.x, s.z) + 0.35, s.z);
      W2.add(b);
      bags.push(b);
    }
    pay = 540; timeLimit = 145; name = '🗑 Recolector';
  } else if (k === 'pizza') {
    pts = [];
    let rx = P.x, rz = P.z;
    for (let i = 0; i < 3; i++) {
      const s = pickMapRouteSpot(rx, rz, 95, 270, false);
      pts.push({ x: s.x, z: s.z, v: 1, t: 'Entregá la pizza 🍕' + (s.label ? ' · ' + s.label : '') });
      rx = s.x; rz = s.z;
    }
    pay = 680; timeLimit = 135; name = '🍕 Repartidor de pizzas';
    if (!P.veh) _sms('Lele', 'Agarrá un vehículo para repartir.');
  } else if (k === 'diario') {
    pts = [];
    for (let i = 0; i < 6; i++) {
      const s = pickMapRouteSpot(P.x, P.z, 20, 108, true);
      pts.push({ x: s.x, z: s.z, t: 'Tirá el diario en la puerta' });
    }
    pay = 480; timeLimit = 145; name = '📰 Diarios';
  } else if (k === 'mens') {
    pts = [];
    let rx = P.x, rz = P.z;
    for (let i = 0; i < 4; i++) {
      const s = pickMapRouteSpot(rx, rz, 140, 480, false);
      pts.push({ x: s.x, z: s.z, v: 1, t: 'Sobre express 🏍' + (s.label ? ' · ' + s.label : '') });
      rx = s.x; rz = s.z;
    }
    pay = 960; timeLimit = 175; name = '🏍 Mensajero express';
  } else if (k === 'cartn') {
    pts = []; bags = [];
    for (let i = 0; i < 7; i++) {
      const s = pickMapRouteSpot(P.x, P.z, 24, 128, true);
      pts.push({ x: s.x, z: s.z, t: 'Juntá cartón' });
      const b = new THREE.Mesh(UNIT_BAG, bagMatCarton);
      b.position.set(s.x, onSlab(s.x, s.z) + 0.35, s.z);
      W2.add(b);
      bags.push(b);
    }
    pay = 620; timeLimit = 170; name = '📦 Cartonero';
  } else {
    const fp = GameState.world.feriaPos || { x: 12, z: -70 };
    const plazas = [
      [fp.x, fp.z],
      [-120, 72],
      [492, 105.5],
      [330, 520],
      [472, -226]
    ];
    let pz = plazas[0];
    let bestD = Infinity;
    for (let i = 0; i < plazas.length; i++) {
      const d = Math.hypot(P.x - plazas[i][0], P.z - plazas[i][1]);
      if (d < bestD) { bestD = d; pz = plazas[i]; }
    }
    pts = [[13, 13], [-13, 13], [-13, -13], [13, -13]].map(o => ({ x: pz[0] + o[0], z: pz[1] + o[1], t: 'Hacé la ronda' }));
    pay = 450; timeLimit = 115; name = '💂 Guardia de plaza';
  }
  GameState.runtime.JB = { k, pts, i: 0, pay, name, bags, t: timeLimit };
  _say(name + ': ¡empezaste! · $' + pay);
}

/* ---------- Rutas por calles (grafo vial real para mapa nuevo + fallback cuadrícula) ---------- */
const nid = (i, j) => i * 9 + j;
const nx_ = i => O + i * P_;
const bad = (i, j) => nx_(i) >= 100 && nx_(j) >= 100;

function snapGrid(x, z) {
  const i = cl(Math.round((x - O) / P_), 0, 8);
  const j = cl(Math.round((z - O) / P_), 0, 8);
  const sx = nx_(i), sz = nx_(j);
  const zz = cl(z, O, -O), xx = cl(x, O, -O);
  if (Math.abs(x - sx) <= Math.abs(z - sz)) {
    const j0 = Math.min(7, Math.floor((zz - O) / P_));
    return { x: sx, z: zz, e: [[i, j0], [i, j0 + 1]], id: 'v' + i + '_' + j0 };
  }
  const i0 = Math.min(7, Math.floor((xx - O) / P_));
  return { x: xx, z: sz, e: [[i0, j], [i0 + 1, j]], id: 'h' + j + '_' + i0 };
}

function fixNodeGrid(s, ox, oz) {
  if (!s.e.every(([i, j]) => bad(i, j))) return s;
  let best = 1e9, bi = 0, bj = 0;
  for (let i = 0; i < 9; i++) {
    for (let j = 0; j < 9; j++) {
      if (!bad(i, j)) {
        const d = Math.hypot(nx_(i) - ox, nx_(j) - oz);
        if (d < best) { best = d; bi = i; bj = j; }
      }
    }
  }
  return { x: nx_(bi), z: nx_(bj), e: [[bi, bj]], id: 'n_' + bi + '_' + bj };
}

function routeCalcLegacyGrid(sx, sz, tx, tz) {
  const a = fixNodeGrid(snapGrid(sx, sz), sx, sz);
  const b = fixNodeGrid(snapGrid(tx, tz), tx, tz);
  const V = 83;
  const D = new Array(V).fill(1e9);
  const pv = new Array(V).fill(-1);
  const dn = new Array(V).fill(0);
  const adj = Array.from({ length: V }, () => []);
  const ed = (u, v, w) => { adj[u].push([v, w]); adj[v].push([u, w]); };
  const pt = u => u === 81 ? a : u === 82 ? b : { x: nx_(Math.floor(u / 9)), z: nx_(u % 9) };

  for (let i = 0; i < 9; i++) {
    for (let j = 0; j < 9; j++) {
      if (bad(i, j)) continue;
      if (i < 8 && !bad(i + 1, j)) ed(nid(i, j), nid(i + 1, j), P_);
      if (j < 8 && !bad(i, j + 1)) ed(nid(i, j), nid(i, j + 1), P_);
    }
  }
  for (const [s, u] of [[a, 81], [b, 82]]) {
    for (const [i, j] of s.e) if (!bad(i, j)) ed(u, nid(i, j), Math.hypot(nx_(i) - s.x, nx_(j) - s.z));
  }
  if (a.id === b.id) ed(81, 82, Math.hypot(a.x - b.x, a.z - b.z));

  D[81] = 0;
  for (let n = 0; n < V; n++) {
    let u = -1, m = 1e9;
    for (let q = 0; q < V; q++) if (!dn[q] && D[q] < m) { m = D[q]; u = q; }
    if (u < 0) break;
    dn[u] = 1;
    for (const [v, w] of adj[u]) if (D[u] + w < D[v]) { D[v] = D[u] + w; pv[v] = u; }
  }
  const pts = [];
  if (D[82] < 1e9) {
    for (let u = 82; u >= 0; u = pv[u]) pts.unshift(pt(u));
  } else {
    pts.push(a, b);
  }
  return [{ x: sx, z: sz, leg: 1 }, ...pts.map(p => ({ x: p.x, z: p.z })), { x: tx, z: tz, leg: 1 }];
}

/* --- Grafo vial dinámico desde GameState.world.mapRoutes --- */
let _roadGraphCache = null;
let _roadGraphRoutesRef = null;

function simplifyPolyline(pts, eps) {
  if (pts.length <= 2) return pts.slice();
  const eps2 = eps * eps;
  const keep = new Uint8Array(pts.length);
  keep[0] = 1;
  keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [i0, i1] = stack.pop();
    const ax = pts[i0][0], az = pts[i0][1];
    const bx = pts[i1][0], bz = pts[i1][1];
    const dx = bx - ax, dz = bz - az;
    const len2 = dx * dx + dz * dz;
    let maxD2 = -1, maxIdx = -1;
    for (let i = i0 + 1; i < i1; i++) {
      const px = pts[i][0], pz = pts[i][1];
      let t = len2 > 1e-8 ? ((px - ax) * dx + (pz - az) * dz) / len2 : 0;
      if (t < 0) t = 0; else if (t > 1) t = 1;
      const ex = px - (ax + dx * t), ez = pz - (az + dz * t);
      const d2 = ex * ex + ez * ez;
      if (d2 > maxD2) { maxD2 = d2; maxIdx = i; }
    }
    if (maxD2 > eps2 && maxIdx > 0) {
      keep[maxIdx] = 1;
      stack.push([i0, maxIdx], [maxIdx, i1]);
    }
  }
  const out = [];
  for (let i = 0; i < pts.length; i++) if (keep[i]) out.push(pts[i]);
  return out;
}

export function projectPointOnSeg(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az;
  const len2 = dx * dx + dz * dz;
  let t = len2 > 1e-8 ? ((px - ax) * dx + (pz - az) * dz) / len2 : 0;
  if (t < 0) t = 0; else if (t > 1) t = 1;
  const qx = ax + dx * t, qz = az + dz * t;
  const ex = px - qx, ez = pz - qz;
  return { t, x: qx, z: qz, d2: ex * ex + ez * ez };
}

function buildRoadGraph(mapRoutes) {
  const segs = [];
  for (let rIdx = 0; rIdx < mapRoutes.length; rIdx++) {
    const rt = mapRoutes[rIdx];
    if (!rt || !rt.pts || rt.pts.length < 2) continue;
    const pts = rt.closed ? rt.pts : simplifyPolyline(rt.pts, 0.45);
    const n = pts.length;
    const count = rt.closed ? n : n - 1;
    for (let i = 0; i < count; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % n];
      const ax = a[0], az = a[1], bx = b[0], bz = b[1];
      if (Math.hypot(bx - ax, bz - az) < 1e-3) continue;
      segs.push({
        rIdx,
        ax, az, bx, bz,
        minX: ax < bx ? ax : bx,
        maxX: ax > bx ? ax : bx,
        minZ: az < bz ? az : bz,
        maxZ: az > bz ? az : bz,
        isStartEp: !rt.closed && i === 0,
        isEndEp: !rt.closed && i === count - 1,
        splits: []
      });
    }
  }

  const ENDPOINT_TOL = 7.2;
  const ENDPOINT_TOL2 = ENDPOINT_TOL * ENDPOINT_TOL;
  const GRAZE_TOL = 2.8;
  const GRAZE_TOL2 = GRAZE_TOL * GRAZE_TOL;
  const connectors = [];

  for (let i = 0; i < segs.length; i++) {
    const sA = segs[i];
    for (let j = i + 1; j < segs.length; j++) {
      const sB = segs[j];
      if (sA.rIdx === sB.rIdx) continue;
      if (
        sA.maxX + ENDPOINT_TOL < sB.minX || sB.maxX + ENDPOINT_TOL < sA.minX ||
        sA.maxZ + ENDPOINT_TOL < sB.minZ || sB.maxZ + ENDPOINT_TOL < sA.minZ
      ) continue;

      /* 1. Intersección exacta entre segmentos */
      const dax = sA.bx - sA.ax, daz = sA.bz - sA.az;
      const dbx = sB.bx - sB.ax, dbz = sB.bz - sB.az;
      const denom = dax * dbz - daz * dbx;
      let crossed = false;
      if (Math.abs(denom) > 1e-6) {
        const cx = sB.ax - sA.ax, cz = sB.az - sA.az;
        const t = (cx * dbz - cz * dbx) / denom;
        const u = (cx * daz - cz * dax) / denom;
        if (t >= -1e-4 && t <= 1 + 1e-4 && u >= -1e-4 && u <= 1 + 1e-4) {
          const tc = cl(t, 0, 1);
          const uc = cl(u, 0, 1);
          sA.splits.push(tc);
          sB.splits.push(uc);
          connectors.push([
            sA.ax + dax * tc, sA.az + daz * tc,
            sB.ax + dbx * uc, sB.az + dbz * uc
          ]);
          crossed = true;
        }
      }
      if (crossed) continue;

      /* 2. Empalmes en T / extremos de ruta / roces cercanos */
      const tolA0 = sA.isStartEp ? ENDPOINT_TOL2 : GRAZE_TOL2;
      const pA0 = projectPointOnSeg(sA.ax, sA.az, sB.ax, sB.az, sB.bx, sB.bz);
      if (pA0.d2 <= tolA0) {
        sB.splits.push(pA0.t);
        connectors.push([sA.ax, sA.az, pA0.x, pA0.z]);
      }

      const tolA1 = sA.isEndEp ? ENDPOINT_TOL2 : GRAZE_TOL2;
      const pA1 = projectPointOnSeg(sA.bx, sA.bz, sB.ax, sB.az, sB.bx, sB.bz);
      if (pA1.d2 <= tolA1) {
        sB.splits.push(pA1.t);
        connectors.push([sA.bx, sA.bz, pA1.x, pA1.z]);
      }

      const tolB0 = sB.isStartEp ? ENDPOINT_TOL2 : GRAZE_TOL2;
      const pB0 = projectPointOnSeg(sB.ax, sB.az, sA.ax, sA.az, sA.bx, sA.bz);
      if (pB0.d2 <= tolB0) {
        sA.splits.push(pB0.t);
        connectors.push([sB.ax, sB.az, pB0.x, pB0.z]);
      }

      const tolB1 = sB.isEndEp ? ENDPOINT_TOL2 : GRAZE_TOL2;
      const pB1 = projectPointOnSeg(sB.bx, sB.bz, sA.ax, sA.az, sA.bx, sA.bz);
      if (pB1.d2 <= tolB1) {
        sA.splits.push(pB1.t);
        connectors.push([sB.bx, sB.bz, pB1.x, pB1.z]);
      }
    }
  }

  /* 3. Fusión espacial de nodos y construcción de aristas */
  const MERGE_R = 1.6;
  const MERGE_R2 = MERGE_R * MERGE_R;
  const CELL = 2.0;
  const nodes = [];
  const adj = [];
  const edges = [];
  const edgeMap = new Map();
  const grid = new Map();

  const getOrAddNode = (x, z) => {
    const gx = Math.floor(x / CELL);
    const gz = Math.floor(z / CELL);
    let bestId = -1, bestD2 = MERGE_R2;
    for (let ox = -1; ox <= 1; ox++) {
      for (let oz = -1; oz <= 1; oz++) {
        const bucket = grid.get((gx + ox) + ',' + (gz + oz));
        if (!bucket) continue;
        for (let k = 0; k < bucket.length; k++) {
          const id = bucket[k];
          const nd = nodes[id];
          const dx = nd.x - x, dz = nd.z - z;
          const d2 = dx * dx + dz * dz;
          if (d2 < bestD2) { bestD2 = d2; bestId = id; }
        }
      }
    }
    if (bestId >= 0) return bestId;
    const id = nodes.length;
    nodes.push({ x, z });
    adj.push([]);
    const key = gx + ',' + gz;
    let bucket = grid.get(key);
    if (!bucket) { bucket = []; grid.set(key, bucket); }
    bucket.push(id);
    return id;
  };

  const addEdge = (u, v) => {
    if (u === v) return;
    const lo = u < v ? u : v;
    const hi = u < v ? v : u;
    const key = lo + '_' + hi;
    if (edgeMap.has(key)) return;
    const w = Math.hypot(nodes[u].x - nodes[v].x, nodes[u].z - nodes[v].z);
    if (w < 1e-4) return;
    edgeMap.set(key, edges.length);
    edges.push({ u, v, w });
    adj[u].push([v, w]);
    adj[v].push([u, w]);
  };

  for (let i = 0; i < segs.length; i++) {
    const s = segs[i];
    const ts = s.splits;
    ts.push(0, 1);
    ts.sort((a, b) => a - b);
    let prevT = ts[0];
    let prevU = getOrAddNode(s.ax + (s.bx - s.ax) * prevT, s.az + (s.bz - s.az) * prevT);
    for (let k = 1; k < ts.length; k++) {
      const t = ts[k];
      if (t - prevT < 1e-4) continue;
      const curU = getOrAddNode(s.ax + (s.bx - s.ax) * t, s.az + (s.bz - s.az) * t);
      addEdge(prevU, curU);
      prevT = t;
      prevU = curU;
    }
  }

  for (let i = 0; i < connectors.length; i++) {
    const c = connectors[i];
    const u = getOrAddNode(c[0], c[1]);
    const v = getOrAddNode(c[2], c[3]);
    addEdge(u, v);
  }

  return { nodes, edges, adj };
}

export function getRoadGraph() {
  const routes = GameState.world && GameState.world.mapRoutes;
  if (!routes || !routes.length) return null;
  if (_roadGraphCache && _roadGraphRoutesRef === routes) return _roadGraphCache;
  _roadGraphRoutesRef = routes;
  _roadGraphCache = buildRoadGraph(routes);
  return _roadGraphCache;
}

export function snapToRoadGraph(graph, qx, qz) {
  const { nodes, edges } = graph;
  let bestD2 = Infinity, bestIdx = -1, bestX = qx, bestZ = qz;
  for (let i = 0; i < edges.length; i++) {
    const e = edges[i];
    const nu = nodes[e.u], nv = nodes[e.v];
    const p = projectPointOnSeg(qx, qz, nu.x, nu.z, nv.x, nv.z);
    if (p.d2 < bestD2) {
      bestD2 = p.d2;
      bestIdx = i;
      bestX = p.x;
      bestZ = p.z;
    }
  }
  if (bestIdx < 0) return null;
  const e = edges[bestIdx];
  return {
    edgeIdx: bestIdx,
    u: e.u,
    v: e.v,
    x: bestX,
    z: bestZ,
    dist: Math.sqrt(bestD2)
  };
}

registerRoadGraphProvider(getRoadGraph, snapToRoadGraph);

function compactRoutePoints(pts) {
  const out = [];
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    if (out.length) {
      const prev = out[out.length - 1];
      if (Math.hypot(p.x - prev.x, p.z - prev.z) < 0.5 && i < pts.length - 1) continue;
    }
    out.push(p);
  }
  return out;
}

function routeCalcGraph(graph, sx, sz, tx, tz) {
  const directDist = Math.hypot(tx - sx, tz - sz);
  const startSnap = snapToRoadGraph(graph, sx, sz);
  const endSnap = snapToRoadGraph(graph, tx, tz);
  if (!startSnap || !endSnap || directDist < 12 || directDist <= startSnap.dist + endSnap.dist) {
    return [{ x: sx, z: sz, leg: 1 }, { x: tx, z: tz, leg: 1 }];
  }
  if (startSnap.edgeIdx === endSnap.edgeIdx) {
    return compactRoutePoints([
      { x: sx, z: sz, leg: 1 },
      { x: startSnap.x, z: startSnap.z },
      { x: endSnap.x, z: endSnap.z },
      { x: tx, z: tz, leg: 1 }
    ]);
  }

  const { nodes, adj } = graph;
  const N = nodes.length;
  const START = N;
  const END = N + 1;
  const V = N + 2;
  const dist = new Float64Array(V);
  const prev = new Int32Array(V);
  const done = new Uint8Array(V);
  dist.fill(1e15);
  prev.fill(-1);

  /* Min-heap binario para Dijkstra rápido */
  const heapNode = [];
  const heapDist = [];
  const push = (node, d) => {
    let i = heapNode.length;
    heapNode.push(node);
    heapDist.push(d);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (heapDist[p] <= d) break;
      heapNode[i] = heapNode[p];
      heapDist[i] = heapDist[p];
      i = p;
    }
    heapNode[i] = node;
    heapDist[i] = d;
  };
  const pop = () => {
    const top = heapNode[0];
    const lastN = heapNode.pop();
    const lastD = heapDist.pop();
    if (heapNode.length) {
      let i = 0;
      const len = heapNode.length;
      while (true) {
        const l = (i << 1) + 1, r = l + 1;
        let sm = i;
        if (l < len && heapDist[l] < lastD) sm = l;
        if (r < len && heapDist[r] < (sm === i ? lastD : heapDist[sm])) sm = r;
        if (sm === i) break;
        heapNode[i] = heapNode[sm];
        heapDist[i] = heapDist[sm];
        i = sm;
      }
      heapNode[i] = lastN;
      heapDist[i] = lastD;
    }
    return top;
  };

  const relax = (u, v, w) => {
    const nd = dist[u] + w;
    if (nd < dist[v]) {
      dist[v] = nd;
      prev[v] = u;
      push(v, nd);
    }
  };

  const endU = endSnap.u, endV = endSnap.v;
  const dEndU = Math.hypot(nodes[endU].x - endSnap.x, nodes[endU].z - endSnap.z);
  const dEndV = Math.hypot(nodes[endV].x - endSnap.x, nodes[endV].z - endSnap.z);

  dist[START] = 0;
  push(START, 0);
  const dStartU = Math.hypot(nodes[startSnap.u].x - startSnap.x, nodes[startSnap.u].z - startSnap.z);
  const dStartV = Math.hypot(nodes[startSnap.v].x - startSnap.x, nodes[startSnap.v].z - startSnap.z);
  relax(START, startSnap.u, dStartU);
  relax(START, startSnap.v, dStartV);

  while (heapNode.length) {
    const u = pop();
    if (done[u]) continue;
    done[u] = 1;
    if (u === END) break;
    if (u === START) continue;
    if (u === endU) relax(u, END, dEndU);
    if (u === endV) relax(u, END, dEndV);
    const list = adj[u];
    for (let i = 0; i < list.length; i++) {
      const nb = list[i];
      if (!done[nb[0]]) relax(u, nb[0], nb[1]);
    }
  }

  const pts = [{ x: sx, z: sz, leg: 1 }];
  if (dist[END] < 1e14) {
    const chain = [];
    for (let u = END; u >= 0; u = prev[u]) {
      if (u === END) chain.push({ x: endSnap.x, z: endSnap.z });
      else if (u === START) chain.push({ x: startSnap.x, z: startSnap.z });
      else chain.push({ x: nodes[u].x, z: nodes[u].z });
    }
    chain.reverse();
    for (let i = 0; i < chain.length; i++) pts.push(chain[i]);
  } else {
    pts.push({ x: startSnap.x, z: startSnap.z }, { x: endSnap.x, z: endSnap.z });
  }
  pts.push({ x: tx, z: tz, leg: 1 });
  return compactRoutePoints(pts);
}

export function calcRoadRoute(sx, sz, tx, tz) {
  const graph = getRoadGraph();
  if (graph && graph.edges.length) {
    return routeCalcGraph(graph, sx, sz, tx, tz);
  }
  return routeCalcLegacyGrid(sx, sz, tx, tz);
}

export function routeCalc() {
  const { G, P, runtime } = GameState;
  const WP = runtime.WP;
  if (!WP) return [];
  const orig = G.inside >= 0 && G.out ? G.out : P;
  return calcRoadRoute(orig.x, orig.z, WP.x, WP.z);
}

export function setWP(w) {
  const runtime = GameState.runtime;
  runtime.WP = w;
  rtX = 1e9;
  rtT = 0;
  if (!w) {
    runtime.rt = [];
    activityHudState.wpVisible = false;
  }
}

export function routeUpd(force) {
  const { G, P, runtime } = GameState;
  if (!runtime.WP) return;
  const orig = G.inside >= 0 && G.out ? G.out : P;
  if (!force && Math.hypot(orig.x - rtX, orig.z - rtZ) < 4) return;
  rtX = orig.x;
  rtZ = orig.z;
  runtime.rt = routeCalc();
}

/* ---------- Sistema Buber (app de chofer + pasajeros con animación de puerta y vereda) ---------- */
const BUBER_NAMES = [
  'Lucía', 'Mateo', 'Valentina', 'Santiago', 'Camila', 'Facundo',
  'Sofía', 'Nicolás', 'Agustina', 'Joaquín', 'Martina', 'Bruno',
  'Florencia', 'Sebastián', 'Micaela', 'Tomás', 'Romina', 'Diego'
];
const BUBER_SHIRTS = [0x1e88e5, 0xe53935, 0x43a047, 0xfb8c00, 0x8e24aa, 0x00897b, 0x3949ab, 0xd81b60, 0x546e7a, 0xf4511e];
const BUBER_PANTS  = [0x1c2430, 0x263238, 0x37474f, 0x2c3e50, 0x4e342e, 0x1a1d24];
const BUBER_SKINS  = [0xf1c27d, 0xe0ac69, 0xc68642, 0xffdbac, 0xd49b6a];
const BUBER_STYLES = ['tee', 'hoodie', 'jacket'];
const _bProbe = { x: 0, z: 0 };

function createInitialBuberState() {
  return {
    active: false,
    phase: 'idle', /* 'idle' | 'offer' | 'pickup' | 'boarding' | 'dropoff' | 'exiting' */
    offer: null,
    ride: null,
    nextOfferT: 0,
    trips: 0,
    earnings: 0,
    ratingSum: 0,
    ratingCount: 0,
    departingNpcs: []
  };
}

export function getBuberState() {
  if (!GameState.runtime.buber) {
    GameState.runtime.buber = createInitialBuberState();
  }
  return GameState.runtime.buber;
}

export function isValidBuberVeh(v) {
  return !!v && !v.bike && v.type !== 'moto' && v.type !== 'bus' && v.type !== 'patrol';
}

export function buberHasOffer() {
  const b = getBuberState();
  return b.phase === 'offer' && !!b.offer;
}

function getNearestLandmarkLabel(x, z) {
  const lms = GameState.world && GameState.world.LM;
  if (!lms || !lms.length) return 'la zona';
  let best = null, bestD = Infinity;
  for (let i = 0; i < lms.length; i++) {
    const l = lms[i];
    if (!l || !l.n) continue;
    const d = Math.hypot(l.x - x, l.z - z);
    if (d < bestD) { bestD = d; best = l.n; }
  }
  if (!best) return 'la zona';
  if (bestD < 75) return best;
  return 'cerca de ' + best;
}

const EXCLUDED_ACTIVITY_ROUTES = new Set([
  'rotonda',
  'subida_cima_fortaleza',
  'acceso_fortaleza_azul',
  'tc_carril_bus'
]);

function pickMapRouteSpot(refX, refZ, minDist, maxDist, onSidewalk = false) {
  const routes = GameState.world && GameState.world.mapRoutes;
  if (routes && routes.length) {
    const validRoutes = routes.filter(r =>
      r && r.pts && r.pts.length >= 2 && !EXCLUDED_ACTIVITY_ROUTES.has(r.name)
    );
    let fallback = null;
    let fallbackErr = Infinity;
    const midDist = (minDist + maxDist) * 0.5;
    for (let attempt = 0; attempt < 110; attempt++) {
      const rt = validRoutes[(Math.random() * validRoutes.length) | 0];
      if (!rt) continue;
      const maxSeg = rt.closed ? rt.pts.length : rt.pts.length - 1;
      const idx = (Math.random() * maxSeg) | 0;
      const p0 = rt.pts[idx];
      const p1 = rt.pts[(idx + 1) % rt.pts.length];
      const u = rnd(0.14, 0.86);
      const rx = p0[0] + (p1[0] - p0[0]) * u;
      const rz = p0[1] + (p1[1] - p0[1]) * u;
      const dRef = Math.hypot(rx - refX, rz - refZ);

      const ddx = p1[0] - p0[0], ddz = p1[1] - p0[1];
      const segLen = Math.hypot(ddx, ddz);
      if (segLen < 0.5) continue;
      const tx = ddx / segLen, tz = ddz / segLen;
      const nx = -tz, nz = tx;
      const side = Math.random() < 0.5 ? 1 : -1;
      const halfW = (rt.width || 10.4) * 0.5;
      const off = onSidewalk ? (halfW + 1.85) : (halfW * 0.32);
      const sx = rx + nx * side * off;
      const sz = rz + nz * side * off;
      const sy = onSlab(sx, sz);
      if (sy < 0.42) continue;

      _bProbe.x = sx;
      _bProbe.z = sz;
      if (hit(_bProbe, 0.55)) continue;

      const candidate = {
        x: sx, z: sz, y: sy,
        roadX: rx + nx * side * (halfW * 0.4),
        roadZ: rz + nz * side * (halfW * 0.4),
        tx, tz, nx: nx * side, nz: nz * side,
        label: getNearestLandmarkLabel(sx, sz)
      };
      if (dRef >= minDist && dRef <= maxDist) return candidate;
      const err = Math.abs(dRef - midDist);
      if (err < fallbackErr) { fallbackErr = err; fallback = candidate; }
    }
    if (fallback) return fallback;
  }

  const s = maxDist <= 140 ? nearP(maxDist) : spot();
  return {
    x: s.x, z: s.z, y: onSlab(s.x, s.z),
    roadX: s.x, roadZ: s.z,
    tx: 0, tz: 1, nx: 1, nz: 0,
    label: getNearestLandmarkLabel(s.x, s.z)
  };
}

function pickBuberSidewalkSpot(refX, refZ, minDist, maxDist) {
  const routes = GameState.world && GameState.world.mapRoutes;
  if (routes && routes.length) {
    const validRoutes = routes.filter(r =>
      r && r.pts && r.pts.length >= 2 && !EXCLUDED_ACTIVITY_ROUTES.has(r.name)
    );
    let fallback = null;
    let fallbackErr = Infinity;
    const midDist = (minDist + maxDist) * 0.5;
    for (let attempt = 0; attempt < 120; attempt++) {
      const rt = validRoutes[(Math.random() * validRoutes.length) | 0];
      if (!rt) continue;
      const maxSeg = rt.closed ? rt.pts.length : rt.pts.length - 1;
      const idx = (Math.random() * maxSeg) | 0;
      const p0 = rt.pts[idx];
      const p1 = rt.pts[(idx + 1) % rt.pts.length];
      const u = rnd(0.15, 0.85);
      const rx = p0[0] + (p1[0] - p0[0]) * u;
      const rz = p0[1] + (p1[1] - p0[1]) * u;
      const dRef = Math.hypot(rx - refX, rz - refZ);

      const ddx = p1[0] - p0[0], ddz = p1[1] - p0[1];
      const segLen = Math.hypot(ddx, ddz);
      if (segLen < 0.5) continue;
      const tx = ddx / segLen, tz = ddz / segLen;
      const nx = -tz, nz = tx;
      const side = Math.random() < 0.5 ? 1 : -1;
      const halfW = (rt.width || 10.4) * 0.5;
      const curbOff = halfW + 1.85;
      const sx = rx + nx * side * curbOff;
      const sz = rz + nz * side * curbOff;
      const sy = onSlab(sx, sz);
      if (sy < 0.42) continue;

      _bProbe.x = sx;
      _bProbe.z = sz;
      if (hit(_bProbe, 0.55)) continue;

      const roadX = rx + nx * side * (halfW * 0.45);
      const roadZ = rz + nz * side * (halfW * 0.45);
      const spotObj = {
        x: sx, z: sz, y: sy,
        roadX, roadZ,
        tx, tz,
        nx: nx * side, nz: nz * side,
        label: getNearestLandmarkLabel(sx, sz)
      };
      if (dRef >= minDist && dRef <= maxDist) return spotObj;
      const err = Math.abs(dRef - midDist);
      if (err < fallbackErr) { fallbackErr = err; fallback = spotObj; }
    }
    if (fallback) return fallback;
  }

  /* Fallback si no hay mapRoutes */
  const s = spot();
  const dir = s.dir || 0;
  const tx = Math.sin(dir), tz = Math.cos(dir);
  const nx = -tz, nz = tx;
  const sx = s.x + nx * 6.2, sz = s.z + nz * 6.2;
  return {
    x: sx, z: sz, y: onSlab(sx, sz),
    roadX: s.x, roadZ: s.z,
    tx, tz, nx, nz,
    label: getNearestLandmarkLabel(sx, sz)
  };
}

function disposeBuberNpc(npc) {
  if (!npc) return;
  disposeObj(npc);
}

function spawnBuberPassenger(pickup) {
  if (!_person) return null;
  const shirt = pick(BUBER_SHIRTS);
  const pants = pick(BUBER_PANTS);
  const skin = pick(BUBER_SKINS);
  const style = pick(BUBER_STYLES);
  const npc = _person(shirt, pants, skin, WORLD_ROOT, {
    style,
    hair: (Math.random() * 4) | 0,
    hairCol: pick([0x1a1410, 0x3b2618, 0x5c3a21, 0x111111, 0x8d6e63])
  });
  const py = onSlab(pickup.x, pickup.z);
  const faceRoad = Math.atan2(pickup.roadX - pickup.x, pickup.roadZ - pickup.z);
  npc.position.set(pickup.x, py, pickup.z);
  npc.rotation.set(0, faceRoad, 0);
  npc.scale.setScalar(PERSON_SCALE);
  npc.userData.buberYaw = faceRoad;
  npc.userData.buberPh = 0;
  return npc;
}

function estimateBuberFare(distM) {
  return cl(Math.round(170 + distM * 0.95), 220, 980);
}

function generateBuberOffer() {
  const { P } = GameState;
  const b = getBuberState();
  const pickup = pickBuberSidewalkSpot(P.x, P.z, 50, 320);
  if (!pickup) return false;
  const dropoff = pickBuberSidewalkSpot(pickup.x, pickup.z, 140, 720);
  if (!dropoff) return false;
  const distM = Math.max(90, Math.round(Math.hypot(dropoff.x - pickup.x, dropoff.z - pickup.z)));
  const estPay = estimateBuberFare(distM);
  b.offer = {
    id: Date.now() + ((Math.random() * 1000) | 0),
    name: pick(BUBER_NAMES),
    fromName: pickup.label,
    toName: dropoff.label,
    pickup,
    dropoff,
    distM,
    estPay,
    timeLeft: 15,
    maxTime: 15
  };
  b.phase = 'offer';
  _snd('sms');
  return true;
}

function clearBuberWaypoint() {
  if (GameState.runtime.WP && GameState.runtime.WP.buber) {
    setWP(null);
  }
}

export function setBuberActive(on, silent = false) {
  const b = getBuberState();
  const next = !!on;
  if (next) {
    if (GameState.runtime.JB) endJ();
    b.active = true;
    if (b.phase === 'idle') {
      b.nextOfferT = rnd(3.5, 6.5);
    }
    if (!silent) {
      if (isValidBuberVeh(GameState.P.veh)) {
        _say('🚗 Buber activo · Buscando pasajeros...');
      } else {
        _say('🚗 Buber activo · Subite a un auto para recibir viajes');
      }
    }
  } else {
    b.active = false;
    if (b.phase === 'offer') {
      b.offer = null;
      b.phase = 'idle';
    } else if (b.ride) {
      cancelBuberRide(true);
    }
    if (!silent) _say('🚗 Buber desconectado');
  }
}

export function toggleBuberActive() {
  const b = getBuberState();
  setBuberActive(!b.active, false);
  return b.active;
}

export function acceptBuberOffer() {
  const b = getBuberState();
  if (b.phase !== 'offer' || !b.offer) return false;
  const { P } = GameState;
  if (!isValidBuberVeh(P.veh)) {
    _say('🚗 Necesitás estar en un auto para aceptar viajes de Buber');
    return false;
  }
  if (GameState.runtime.JB) endJ();

  const off = b.offer;
  b.offer = null;
  const npc = spawnBuberPassenger(off.pickup);
  b.ride = {
    name: off.name,
    fromName: off.fromName,
    toName: off.toName,
    pickup: off.pickup,
    dropoff: off.dropoff,
    distM: off.distM,
    basePay: off.estPay,
    startT: 0,
    elapsedT: 0,
    expectedT: Math.max(16, off.distM / 13.5),
    crashes: 0,
    prevVx: P.veh.vx || 0,
    prevVz: P.veh.vz || 0,
    veh: P.veh,
    npc,
    sub: null
  };
  b.phase = 'pickup';
  setWP({ x: off.pickup.roadX, z: off.pickup.roadZ, buber: true });
  routeUpd(true);
  _snd('click');
  _say('🚗 Buber: pasá a buscar a ' + off.name + ' (' + off.fromName + ')');
  return true;
}

export function rejectBuberOffer(expired = false) {
  const b = getBuberState();
  if (b.phase !== 'offer' || !b.offer) return false;
  b.offer = null;
  b.phase = 'idle';
  b.nextOfferT = rnd(8, 15);
  if (!expired) {
    _snd('click');
    _say('🚗 Pedido de Buber rechazado');
  }
  return true;
}

function sendNpcWalkingOnSidewalk(npc, dropoff, startX, startZ, startYaw) {
  if (!npc) return;
  const b = getBuberState();
  const dirSign = Math.random() < 0.5 ? 1 : -1;
  b.departingNpcs.push({
    npc,
    x: startX,
    z: startZ,
    yaw: startYaw,
    ph: 0,
    stage: 'toCurb',
    curbX: dropoff.x,
    curbZ: dropoff.z,
    walkDx: dropoff.tx * dirSign,
    walkDz: dropoff.tz * dirSign,
    t: 0,
    maxT: 15
  });
}

export function cancelBuberRide(silent = false, reason = '') {
  const b = getBuberState();
  if (!b.ride) {
    if (b.phase === 'offer') rejectBuberOffer(true);
    return false;
  }
  const ride = b.ride;
  if (ride.npc) {
    if (b.phase === 'dropoff' || b.phase === 'exiting' || b.phase === 'boarding') {
      /* Si estaba a bordo o subiendo, bajarlo a un costado y que se aleje */
      const v = ride.veh || GameState.P.veh;
      let ex = ride.npc.position.x, ez = ride.npc.position.z;
      if (v) {
        const pSpec = getBuberPassengerLocalSpec(v);
        const cs = Math.cos(v.a), sn_ = Math.sin(v.a);
        ex = v.x + cs * pSpec.doorLx + sn_ * pSpec.doorLz;
        ez = v.z - sn_ * pSpec.doorLx + cs * pSpec.doorLz;
        setVehicleDoor(v, pSpec.doorSide, false, false);
      }
      ride.npc.scale.setScalar(PERSON_SCALE);
      ride.npc.rotation.set(0, ride.npc.rotation.y, 0);
      ride.npc.position.set(ex, onSlab(ex, ez), ez);
      sendNpcWalkingOnSidewalk(ride.npc, {
        x: ex, z: ez,
        tx: ride.dropoff.tx, tz: ride.dropoff.tz
      }, ex, ez, ride.npc.rotation.y);
    } else {
      disposeBuberNpc(ride.npc);
    }
  }
  b.ride = null;
  b.phase = 'idle';
  b.nextOfferT = b.active ? rnd(7, 13) : 0;
  clearBuberWaypoint();
  if (buberBeacon) buberBeacon.visible = false;
  if (!silent) {
    _say(reason || '🚗 Viaje de Buber cancelado');
  }
  return true;
}

/* Resuelve lado y coordenadas del acompañante respetando autos con volante a la derecha (RHD, ej. Honda Acty) */
function getBuberPassengerLocalSpec(v) {
  const spec = getVehicleSeatSpec(v);
  const isRhd = !!(
    v && (
      v.driverSide === 'right' ||
      v.doorSideKey === 'fr' ||
      v.isHondaActy ||
      v.isActy ||
      v.type === 'honda_acty' ||
      spec.lx < -0.05
    )
  );
  let drvSeatLx = (v && v.seatLocalX != null) ? v.seatLocalX : spec.lx;
  let drvSeatLz = (v && v.seatLocalZ != null) ? v.seatLocalZ : spec.lz;
  let drvDoorLx = (v && v.doorLocalX != null) ? v.doorLocalX : spec.doorLx;
  let drvDoorLz = (v && v.doorLocalZ != null) ? v.doorLocalZ : spec.doorLz;
  if (isRhd) {
    /* En el marco local (+Z adelante), el conductor RHD va en -X (derecha) y el pasajero sube por +X (izquierda, 'fl') */
    drvSeatLx = -Math.abs(drvSeatLx || 0.34);
    drvDoorLx = -Math.abs(drvDoorLx || 1.25);
  }
  const seatLx = -drvSeatLx;
  const seatLz = drvSeatLz;
  const doorLx = -drvDoorLx;
  const doorLz = drvDoorLz;
  const doorSide = doorLx >= 0 ? 'fl' : 'fr';
  const armSide = doorSide === 'fr' ? 'R' : 'L';
  let localYOff = 0;
  if (v && (v.seatBaseYOff != null || v.seatLocalY != null)) {
    const drvScale = (v.driverScale != null ? v.driverScale : spec.baseScale) * PERSON_SCALE;
    const targetBaseY = v.seatBaseYOff != null ? v.seatBaseYOff : (v.seatLocalY - 0.58 * drvScale);
    localYOff = targetBaseY - spec.baseYOff;
  }
  return { spec, isRhd, seatLx, seatLz, doorLx, doorLz, doorSide, armSide, localYOff };
}

function getPassengerDoorGeometry(v) {
  const pSpec = getBuberPassengerLocalSpec(v);
  const cs = Math.cos(v.a), sn_ = Math.sin(v.a);
  const doorWorldX = v.x + cs * pSpec.doorLx + sn_ * pSpec.doorLz;
  const doorWorldZ = v.z - sn_ * pSpec.doorLx + cs * pSpec.doorLz;
  const seatPose = getVehicleSeatWorldPose(v, pSpec.seatLx, pSpec.seatLz, null, pSpec.localYOff);
  return {
    spec: pSpec.spec,
    doorSide: pSpec.doorSide,
    armSide: pSpec.armSide,
    doorWorldX, doorWorldZ,
    seatWorldX: seatPose.x,
    seatWorldY: seatPose.y,
    seatWorldZ: seatPose.z,
    seatPitch: seatPose.pitch,
    seatYaw: seatPose.yaw,
    seatRoll: seatPose.roll
  };
}

function completeBuberPayout(ride) {
  const b = getBuberState();
  const { P } = GameState;
  const basePay = ride.basePay;
  const ratio = ride.expectedT / Math.max(4, ride.elapsedT);
  const speedBonus = ratio >= 1.25
    ? Math.round(cl(basePay * 0.34, 65, 220))
    : ratio >= 1.0
      ? Math.round(cl(basePay * 0.20, 40, 140))
      : ratio >= 0.8
        ? Math.round(cl(basePay * 0.10, 20, 75))
        : 0;
  const cleanTip = ride.crashes === 0 ? 120 : ride.crashes === 1 ? 45 : 0;
  const total = basePay + speedBonus + cleanTip;

  P.money += total;
  b.trips++;
  b.earnings += total;
  const stars = cl(5.0 - ride.crashes * 0.65 - (ratio < 0.7 ? 0.4 : 0), 2.5, 5.0);
  b.ratingSum += stars;
  b.ratingCount++;

  _snd('cash');
  const parts = ['Tarifa $' + basePay];
  if (speedBonus > 0) parts.push('Velocidad +$' + speedBonus);
  if (cleanTip > 0) parts.push('Propina sin choque +$' + cleanTip);
  _say('🚗 Buber +$' + total + ' (' + parts.join(' · ') + ')');
  _sms('Buber', ride.name + ' te calificó ' + stars.toFixed(1) + '★ · Cobraste $' + total + ' (' + parts.join(', ') + ').');
}

function updateDepartingBuberNpcs(dt) {
  const b = getBuberState();
  const list = b.departingNpcs;
  for (let i = list.length - 1; i >= 0; i--) {
    const d = list[i];
    d.t += dt;
    if (d.t >= d.maxT || !d.npc) {
      disposeBuberNpc(d.npc);
      list.splice(i, 1);
      continue;
    }
    const spd = 2.45;
    let dx = d.walkDx, dz = d.walkDz;
    if (d.stage === 'toCurb') {
      const cx = d.curbX - d.x, cz = d.curbZ - d.z;
      const cd = Math.hypot(cx, cz);
      if (cd < 0.75) {
        d.stage = 'sidewalk';
      } else {
        dx = cx / cd;
        dz = cz / cd;
      }
    }
    const nx = d.x + dx * spd * dt;
    const nz = d.z + dz * spd * dt;
    _bProbe.x = nx;
    _bProbe.z = nz;
    if (hit(_bProbe, 0.42)) {
      /* Girar suavemente si choca con un poste o pared */
      const tmp = d.walkDx;
      d.walkDx = -d.walkDz;
      d.walkDz = tmp;
      d.stage = 'sidewalk';
    } else {
      d.x = nx;
      d.z = nz;
    }
    const tgtYaw = Math.atan2(dx, dz);
    const dA = Math.atan2(Math.sin(tgtYaw - d.yaw), Math.cos(tgtYaw - d.yaw));
    d.yaw += dA * (1 - Math.exp(-10 * dt));
    d.ph += dt * spd * 2.1;
    const py = onSlab(d.x, d.z);
    d.npc.position.set(d.x, py, d.z);
    d.npc.rotation.set(0, d.yaw, 0);
    d.npc.scale.setScalar(PERSON_SCALE);
    animateHumanoid(d.npc, 'walk', { ph: d.ph, speed: spd, lockArmR: false }, dt);
  }
}

function updateBuber(dt) {
  const { G, P, input } = GameState;
  const b = getBuberState();

  /* Actualizar NPCs que ya se bajaron y caminan por la vereda */
  updateDepartingBuberNpcs(dt);

  if (G.inside >= 0) {
    if (buberBeacon) buberBeacon.visible = false;
    return;
  }

  /* 1. Esperando pedidos cuando está activo en un auto válido */
  if (b.phase === 'idle') {
    if (buberBeacon) buberBeacon.visible = false;
    if (b.active && !GameState.runtime.JB && !isSoloRaceActive() && isValidBuberVeh(P.veh)) {
      b.nextOfferT -= dt;
      if (b.nextOfferT <= 0) {
        if (!generateBuberOffer()) b.nextOfferT = 5;
      }
    }
    return;
  }

  /* 2. Oferta pendiente (notificación abajo a la derecha con countdown) */
  if (b.phase === 'offer' && b.offer) {
    if (buberBeacon) buberBeacon.visible = false;
    if (!b.active || !isValidBuberVeh(P.veh)) {
      rejectBuberOffer(true);
      return;
    }
    b.offer.timeLeft -= dt;
    if (b.offer.timeLeft <= 0) {
      rejectBuberOffer(true);
    }
    return;
  }

  const ride = b.ride;
  if (!ride) {
    b.phase = 'idle';
    if (buberBeacon) buberBeacon.visible = false;
    return;
  }

  /* 3. Yendo a buscar al pasajero en la vereda */
  if (b.phase === 'pickup') {
    const pk = ride.pickup;
    if (buberBeacon) {
      buberBeacon.visible = true;
      buberBeacon.position.set(pk.roadX, onSlab(pk.roadX, pk.roadZ) + 29, pk.roadZ);
    }
    if (ride.npc) {
      const py = onSlab(pk.x, pk.z);
      const lookX = P.veh ? P.veh.x : P.x;
      const lookZ = P.veh ? P.veh.z : P.z;
      const dLook = Math.hypot(lookX - pk.x, lookZ - pk.z);
      const tgtA = dLook < 32
        ? Math.atan2(lookX - pk.x, lookZ - pk.z)
        : Math.atan2(pk.roadX - pk.x, pk.roadZ - pk.z);
      const curA = ride.npc.userData.buberYaw || 0;
      const dA = Math.atan2(Math.sin(tgtA - curA), Math.cos(tgtA - curA));
      const nextA = curA + dA * (1 - Math.exp(-8 * dt));
      ride.npc.userData.buberYaw = nextA;
      ride.npc.position.set(pk.x, py, pk.z);
      ride.npc.rotation.set(0, nextA, 0);
      animateHumanoid(ride.npc, 'idle', {}, dt);
    }
    const dx = pk.x - P.x, dz = pk.z - P.z, d = Math.hypot(dx, dz);
    activityHudState.jobActive = true;
    activityHudState.jobLine1 = '🚗 Buber · Buscá a ' + ride.name;
    activityHudState.jobLine2 = pk.label + ' · ' + (d | 0) + ' m';
    activityHudState.jobAngle = -(Math.atan2(dx, dz) - input.camYaw);

    if (isValidBuberVeh(P.veh) && d < 11.5 && Math.abs(P.veh.v) < 3.2) {
      ride.veh = P.veh;
      b.phase = 'boarding';
      ride.sub = {
        stage: 'walk',
        t: 0,
        x: ride.npc ? ride.npc.position.x : pk.x,
        z: ride.npc ? ride.npc.position.z : pk.z,
        yaw: ride.npc ? (ride.npc.userData.buberYaw || 0) : 0,
        ph: 0,
        startX: 0, startY: 0, startZ: 0, startA: 0
      };
      if (buberBeacon) buberBeacon.visible = false;
    }
    return;
  }

  /* 4. Pasajero caminando al auto, abriendo puerta y subiendo */
  if (b.phase === 'boarding') {
    const v = ride.veh;
    const sub = ride.sub;
    const npc = ride.npc;
    if (!v || !isValidBuberVeh(P.veh) || P.veh !== v || v.flipped) {
      b.phase = 'pickup';
      ride.sub = null;
      return;
    }
    const geo = getPassengerDoorGeometry(v);
    const dCar = Math.hypot(geo.doorWorldX - sub.x, geo.doorWorldZ - sub.z);

    /* Si el jugador acelera y se aleja mientras el pasajero camina, vuelve a esperar */
    if (sub.stage === 'walk' && (dCar > 18 || Math.abs(v.v) > 5.5)) {
      b.phase = 'pickup';
      ride.sub = null;
      _say('🚗 Frená para que suba ' + ride.name);
      return;
    }

    activityHudState.jobActive = true;
    activityHudState.jobLine1 = '🚗 Buber · ' + ride.name + ' subiendo';
    activityHudState.jobLine2 = 'Esperá un segundo...';
    activityHudState.jobAngle = 0;

    if (sub.stage === 'walk') {
      if (dCar < 0.45) {
        sub.stage = 'openDoor';
        sub.t = 0;
        const dState = ensureVehicleDoors(v);
        const alreadyOpen = dState && ((geo.doorSide === 'fr' ? dState.fr.open : dState.fl.open) > 0.65);
        if (!alreadyOpen) setVehicleDoor(v, geo.doorSide, true, true);
      } else {
        const spd = 3.8;
        const dx = geo.doorWorldX - sub.x, dz = geo.doorWorldZ - sub.z;
        const step = Math.min(dCar, spd * dt);
        sub.x += (dx / dCar) * step;
        sub.z += (dz / dCar) * step;
        const tgtA = Math.atan2(dx, dz);
        const dA = Math.atan2(Math.sin(tgtA - sub.yaw), Math.cos(tgtA - sub.yaw));
        sub.yaw += dA * (1 - Math.exp(-12 * dt));
        sub.ph += dt * spd * 1.5;
        if (npc) {
          npc.position.set(sub.x, onSlab(sub.x, sub.z), sub.z);
          npc.rotation.set(0, sub.yaw, 0);
          animateHumanoid(npc, 'walk', { ph: sub.ph, speed: spd, lockArmR: false }, dt);
        }
      }
    } else if (sub.stage === 'openDoor') {
      sub.t += dt;
      const faceA = Math.atan2(v.x - sub.x, v.z - sub.z);
      const dA = Math.atan2(Math.sin(faceA - sub.yaw), Math.cos(faceA - sub.yaw));
      sub.yaw += dA * (1 - Math.exp(-14 * dt));
      if (npc) {
        npc.position.set(sub.x, onSlab(sub.x, sub.z), sub.z);
        npc.rotation.set(0, sub.yaw, 0);
        animateHumanoid(npc, 'clip', { clip: geo.armSide === 'R' ? 'DoorOpenR' : 'DoorOpenL', t: sub.t }, dt);
      }
      if (sub.t >= 0.42) {
        sub.stage = 'board';
        sub.t = 0;
        sub.startX = sub.x;
        sub.startY = onSlab(sub.x, sub.z);
        sub.startZ = sub.z;
        sub.startA = sub.yaw;
      }
    } else if (sub.stage === 'board') {
      sub.t += dt;
      const u = cl(sub.t / 0.42, 0, 1);
      const k = es_(u);
      const px = sub.startX + (geo.seatWorldX - sub.startX) * k;
      const py = sub.startY + (geo.seatWorldY - sub.startY) * k;
      const pz = sub.startZ + (geo.seatWorldZ - sub.startZ) * k;
      const dA = Math.atan2(Math.sin(v.a - sub.startA), Math.cos(v.a - sub.startA));
      const pa = sub.startA + dA * k;
      if (npc) {
        npc.position.set(px, py, pz);
        npc.rotation.set(geo.seatPitch * k, pa, geo.seatRoll * k);
        npc.scale.setScalar((1 + (geo.spec.baseScale - 1) * k) * PERSON_SCALE);
        animateHumanoid(npc, 'clip', { clip: geo.armSide === 'R' ? 'CarEnterR' : 'CarEnterL', t: u * 0.43 }, dt);
      }
      if (u >= 1) {
        setVehicleDoor(v, geo.doorSide, false, true);
        b.phase = 'dropoff';
        ride.sub = null;
        ride.elapsedT = 0;
        ride.prevVx = v.vx || 0;
        ride.prevVz = v.vz || 0;
        setWP({ x: ride.dropoff.roadX, z: ride.dropoff.roadZ, buber: true });
        routeUpd(true);
        _snd('click');
        _say('🚗 ' + ride.name + ' a bordo · Destino: ' + ride.toName);
      }
    }
    return;
  }

  /* 5. En viaje hacia el destino con pasajero sentado */
  if (b.phase === 'dropoff') {
    const v = ride.veh;
    if (!v || v.flipped) {
      cancelBuberRide(false, '🚗 El auto volcó · ' + ride.name + ' canceló el viaje');
      return;
    }
    /* Si el jugador se baja y se aleja mucho del auto */
    if (P.veh !== v && Math.hypot(P.x - v.x, P.z - v.z) > 22) {
      cancelBuberRide(false, '🚗 Te alejaste del auto · ' + ride.name + ' se bajó');
      return;
    }

    ride.elapsedT += dt;
    /* Detectar choques fuertes por cambio brusco de velocidad */
    const dv = Math.hypot((v.vx || 0) - ride.prevVx, (v.vz || 0) - ride.prevVz);
    ride.prevVx = v.vx || 0;
    ride.prevVz = v.vz || 0;
    if (dv > 9.5) {
      ride.crashes++;
      if (ride.crashes === 1) _say('😬 ' + ride.name + ': ¡Ojo con los choques!');
      else if (ride.crashes === 2) _say('😰 ' + ride.name + ': ¡Despacio por favor!');
    }

    const geo = getPassengerDoorGeometry(v);
    if (ride.npc) {
      ride.npc.position.set(geo.seatWorldX, geo.seatWorldY, geo.seatWorldZ);
      ride.npc.rotation.set(geo.seatPitch, geo.seatYaw, geo.seatRoll);
      ride.npc.scale.setScalar(geo.spec.baseScale * PERSON_SCALE);
      animateHumanoid(ride.npc, 'sit_car', { steer: 0 }, dt);
    }

    const dp = ride.dropoff;
    if (buberBeacon) {
      buberBeacon.visible = true;
      buberBeacon.position.set(dp.roadX, onSlab(dp.roadX, dp.roadZ) + 29, dp.roadZ);
    }
    const dx = dp.roadX - v.x, dz = dp.roadZ - v.z, d = Math.hypot(dx, dz);
    activityHudState.jobActive = true;
    activityHudState.jobLine1 = '🚗 Buber · Llevá a ' + ride.name;
    activityHudState.jobLine2 = dp.label + ' · ' + (d | 0) + ' m';
    activityHudState.jobAngle = -(Math.atan2(dx, dz) - input.camYaw);

    if (P.veh === v && d < 12 && Math.abs(v.v) < 3.0) {
      b.phase = 'exiting';
      if (buberBeacon) buberBeacon.visible = false;
      clearBuberWaypoint();
      setVehicleDoor(v, geo.doorSide, true, true);
      ride.sub = {
        stage: 'openDoor',
        t: 0,
        doorSide: geo.doorSide,
        armSide: geo.armSide,
        startX: geo.seatWorldX,
        startY: geo.seatWorldY,
        startZ: geo.seatWorldZ,
        startA: v.a,
        startScale: geo.spec.baseScale,
        endX: geo.doorWorldX,
        endY: onSlab(geo.doorWorldX, geo.doorWorldZ),
        endZ: geo.doorWorldZ,
        endA: Math.atan2(geo.doorWorldX - v.x, geo.doorWorldZ - v.z)
      };
    }
    return;
  }

  /* 6. Pasajero abriendo la puerta, bajando del auto, cerrando puerta y caminando por la vereda */
  if (b.phase === 'exiting') {
    const v = ride.veh;
    const sub = ride.sub;
    const npc = ride.npc;
    if (!v || !sub) {
      b.phase = 'idle';
      b.ride = null;
      return;
    }
    activityHudState.jobActive = true;
    activityHudState.jobLine1 = '🚗 Buber · ' + ride.name + ' bajando';
    activityHudState.jobLine2 = 'Llegaste a ' + ride.toName;
    activityHudState.jobAngle = 0;

    if (sub.stage === 'openDoor') {
      sub.t += dt;
      const geo = getPassengerDoorGeometry(v);
      if (npc) {
        npc.position.set(geo.seatWorldX, geo.seatWorldY, geo.seatWorldZ);
        npc.rotation.set(geo.seatPitch, geo.seatYaw, geo.seatRoll);
        npc.scale.setScalar(geo.spec.baseScale * PERSON_SCALE);
        animateHumanoid(npc, 'sit_car', { steer: 0 }, dt);
      }
      if (sub.t >= 0.36) {
        sub.stage = 'exit';
        sub.t = 0;
        sub.startX = geo.seatWorldX;
        sub.startY = geo.seatWorldY;
        sub.startZ = geo.seatWorldZ;
        sub.startA = v.a;
        sub.startPitch = geo.seatPitch;
        sub.startRoll = geo.seatRoll;
        sub.startScale = geo.spec.baseScale;
        sub.endX = geo.doorWorldX;
        sub.endY = onSlab(geo.doorWorldX, geo.doorWorldZ);
        sub.endZ = geo.doorWorldZ;
        sub.endA = Math.atan2(geo.doorWorldX - v.x, geo.doorWorldZ - v.z);
      }
    } else if (sub.stage === 'exit') {
      sub.t += dt;
      const u = cl(sub.t / 0.44, 0, 1);
      const k = es_(u);
      const px = sub.startX + (sub.endX - sub.startX) * k;
      const py = sub.startY + (sub.endY - sub.startY) * k + Math.sin(u * Math.PI) * 0.12;
      const pz = sub.startZ + (sub.endZ - sub.startZ) * k;
      const dA = Math.atan2(Math.sin(sub.endA - sub.startA), Math.cos(sub.endA - sub.startA));
      const pa = sub.startA + dA * k;
      if (npc) {
        npc.position.set(px, py, pz);
        npc.rotation.set((sub.startPitch || 0) * (1 - k), pa, (sub.startRoll || 0) * (1 - k));
        npc.scale.setScalar((sub.startScale + (1 - sub.startScale) * k) * PERSON_SCALE);
        animateHumanoid(npc, 'clip', { clip: sub.armSide === 'R' ? 'CarExitR' : 'CarExitL', t: u * 0.43 }, dt);
      }
      if (u >= 1) {
        setVehicleDoor(v, sub.doorSide, false, true);
        sub.stage = 'closeDoor';
        sub.t = 0;
        sub.faceA = Math.atan2(v.x - sub.endX, v.z - sub.endZ);
        sub.curA = sub.endA;
      }
    } else if (sub.stage === 'closeDoor') {
      sub.t += dt;
      const dA = Math.atan2(Math.sin(sub.faceA - sub.curA), Math.cos(sub.faceA - sub.curA));
      sub.curA += dA * (1 - Math.exp(-14 * dt));
      if (npc) {
        npc.position.set(sub.endX, onSlab(sub.endX, sub.endZ), sub.endZ);
        npc.rotation.set(0, sub.curA, 0);
        npc.scale.setScalar(PERSON_SCALE);
        animateHumanoid(npc, 'clip', { clip: sub.armSide === 'R' ? 'DoorOpenR' : 'DoorOpenL', t: Math.max(0, 0.34 - sub.t) }, dt);
      }
      if (sub.t >= 0.30) {
        completeBuberPayout(ride);
        sendNpcWalkingOnSidewalk(npc, ride.dropoff, sub.endX, sub.endZ, sub.curA);
        b.ride = null;
        b.phase = 'idle';
        b.nextOfferT = b.active ? rnd(6, 12) : 0;
      }
    }
  }
}

/* ---------- 5 Carreras Callejeras 1v1 contra NPCs Rivales + Autos 3D ---------- */
const STREET_RACE_WON_KEY = 'gtac_street_races_won_v1';
const STREET_RACE_FINISH_RADIUS = 19;
const STREET_RACE_RESULT_DUR = 6.0;
const STREET_RACE_PLAYER_VEH_RADIUS = 32;

const STREET_RACE_DEFS = [
  {
    id: 'race_saveiro',
    tier: 1,
    name: 'Duelo Casabó',
    carLabel: 'VW Saveiro G5',
    vehType: 'saveiro',
    rivalName: 'El Colo',
    area: 'Av. del Comercio (Casabó)',
    anchorX: 74,
    anchorZ: -35,
    preferredDir: [1, -0.28],
    targetSpeed: 26,
    accel: 12.5,
    minDist: 700,
    targetDist: 825,
    maxDist: 950,
    approxDist: 820,
    shirt: 0xe53935,
    pants: 0x1e293b,
    skin: 0xe0ac69,
    hairCol: 0x1a1410,
    style: 'hoodie'
  },
  {
    id: 'race_sl_r129',
    tier: 2,
    name: 'Duelo Estadio',
    carLabel: 'Mercedes SL R129',
    vehType: 'sl_r129',
    rivalName: 'Valen',
    area: 'Av. del Estadio (Casabó Oeste)',
    anchorX: -128,
    anchorZ: 105,
    preferredDir: [1, -0.1],
    targetSpeed: 30,
    accel: 14.0,
    minDist: 900,
    targetDist: 1025,
    maxDist: 1150,
    approxDist: 1020,
    shirt: 0xd81b60,
    pants: 0x1c2430,
    skin: 0xf1c27d,
    hairCol: 0x2b1d14,
    style: 'jacket'
  },
  {
    id: 'race_bmw_m1',
    tier: 3,
    name: 'Duelo Avenida',
    carLabel: 'BMW M1 E26',
    vehType: 'bmw_m1',
    rivalName: 'Nico',
    area: 'Av. Principal (Villa del Cerro)',
    anchorX: 264,
    anchorZ: 168,
    preferredDir: [0, 1],
    targetSpeed: 34,
    accel: 15.8,
    minDist: 1100,
    targetDist: 1225,
    maxDist: 1350,
    approxDist: 1220,
    shirt: 0x1565c0,
    pants: 0x181c24,
    skin: 0xd49b6a,
    hairCol: 0x111111,
    style: 'jacket'
  },
  {
    id: 'race_cle53',
    tier: 4,
    name: 'Duelo Explanada',
    carLabel: 'Mercedes-AMG CLE 53 Coupé',
    vehType: 'cle53',
    rivalName: 'Santi',
    area: 'Parque Débora Céspedes / Explanada',
    anchorX: 456,
    anchorZ: 72,
    preferredDir: [0, 1],
    targetSpeed: 38,
    accel: 17.5,
    minDist: 1300,
    targetDist: 1450,
    maxDist: 1600,
    approxDist: 1450,
    shirt: 0x263238,
    pants: 0x111318,
    skin: 0xffdbac,
    hairCol: 0x3b2618,
    style: 'jacket'
  },
  {
    id: 'race_pagani',
    tier: 5,
    name: 'Duelo Rambla',
    carLabel: 'Pagani Zonda',
    vehType: 'pagani',
    rivalName: 'El Chino',
    area: 'Rambla Playa del Cerro',
    anchorX: 336,
    anchorZ: 504,
    preferredDir: [-1, 0],
    targetSpeed: 43,
    accel: 20.0,
    minDist: 1500,
    targetDist: 1700,
    maxDist: 1900,
    approxDist: 1700,
    shirt: 0x111111,
    pants: 0x1f2937,
    skin: 0xc68642,
    hairCol: 0x111111,
    style: 'hoodie'
  }
];

const _streetRaces = {
  inited: false,
  entries: [],          /* [{ def, spot, npc, veh, won }] */
  byId: new Map(),
  wonIds: null,         /* Set<string> */
  active: false,
  entry: null,
  playerVeh: null,
  rivalVeh: null,
  cdTimer: 0,
  lastCdInt: 0,
  elapsed: 0,
  prevPX: 0,
  prevPZ: 0,
  prevRX: 0,
  prevRZ: 0,
  routeCum: [],         /* Distancia acumulada por vértice de la ruta */
  cpRouteDists: [],     /* Distancia sobre la ruta de cada checkpoint */
  rivalProgDist: 0,
  playerProgDist: 0,
  rivalStuckT: 0,
  rivalLastAdvX: 0,
  rivalLastAdvZ: 0,
  place: 1,
  missedHintCd: 0,
  lastFinish: null,
  /* Autos rivales frenando tras perder y NPCs despidiéndose brevemente */
  postRaceBraking: [],
  farewellNpcs: []
};

let _streetRaceKeyBound = false;
let _lastDrivenPlayerVeh = null;
const _srProbe = { x: 0, z: 0 };

function groundY(x, z, refY) {
  return onSlab(x, z, refY);
}

function wrapAng(a) {
  let x = (a || 0) % (Math.PI * 2);
  if (x > Math.PI) x -= Math.PI * 2;
  else if (x < -Math.PI) x += Math.PI * 2;
  return x;
}

function formatRaceTime(sec) {
  const s = Math.max(0, Number.isFinite(sec) ? sec : 0);
  if (s >= 60) {
    const mins = Math.floor(s / 60);
    const rem = s - mins * 60;
    return mins + ':' + (rem < 10 ? '0' : '') + rem.toFixed(2);
  }
  return s.toFixed(2) + 's';
}

function loadWonStreetRaces() {
  if (_streetRaces.wonIds) return _streetRaces.wonIds;
  const set = new Set();
  try {
    const raw = JSON.parse(localStorage.getItem(STREET_RACE_WON_KEY));
    if (Array.isArray(raw)) {
      for (let i = 0; i < raw.length; i++) {
        if (typeof raw[i] === 'string' && raw[i]) set.add(raw[i]);
      }
    } else if (raw && typeof raw === 'object') {
      for (const k in raw) {
        if (raw[k]) set.add(k);
      }
    }
  } catch (_) {}
  _streetRaces.wonIds = set;
  return set;
}

function saveWonStreetRaces() {
  if (!_streetRaces.wonIds) return;
  try {
    localStorage.setItem(STREET_RACE_WON_KEY, JSON.stringify(Array.from(_streetRaces.wonIds)));
  } catch (_) {}
}

function didCrossCircle(ax, az, bx, bz, cx, cz, r) {
  const r2 = r * r;
  const dx0 = bx - cx, dz0 = bz - cz;
  if (dx0 * dx0 + dz0 * dz0 <= r2) return true;
  const p = projectPointOnSeg(cx, cz, ax, az, bx, bz);
  return p.d2 <= r2;
}

function computeRemainingDist(x, z, cps, cpIdx, finish) {
  let acc = 0;
  let cx = x, cz = z;
  if (Array.isArray(cps)) {
    for (let i = cpIdx; i < cps.length; i++) {
      const cp = cps[i];
      if (!cp || !Number.isFinite(cp.x) || !Number.isFinite(cp.z)) continue;
      acc += Math.hypot(cp.x - cx, cp.z - cz);
      cx = cp.x;
      cz = cp.z;
    }
  }
  if (finish && Number.isFinite(finish.x) && Number.isFinite(finish.z)) {
    acc += Math.hypot(finish.x - cx, finish.z - cz);
  }
  return acc;
}

function findNearestRoadWidth(qx, qz) {
  const routes = GameState.world && GameState.world.mapRoutes;
  if (!Array.isArray(routes) || !routes.length) return 10.4;
  let bestD2 = Infinity;
  let bestW = 10.4;
  for (let i = 0; i < routes.length; i++) {
    const rt = routes[i];
    if (!rt || !rt.pts || rt.pts.length < 2) continue;
    const pts = rt.pts;
    const count = rt.closed ? pts.length : pts.length - 1;
    for (let j = 0; j < count; j++) {
      const a = pts[j];
      const b = pts[(j + 1) % pts.length];
      const p = projectPointOnSeg(qx, qz, a[0], a[1], b[0], b[1]);
      if (p.d2 < bestD2) {
        bestD2 = p.d2;
        bestW = Number.isFinite(rt.width) && rt.width > 4 ? rt.width : 10.4;
      }
    }
  }
  return bestW;
}

/* Calcula posición exacta junto al cordón (auto) y vereda lindera (NPC) usando el grafo vial real */
function computeCurbSpot(def) {
  const graph = getRoadGraph();
  let roadX = def.anchorX;
  let roadZ = def.anchorZ;
  let tx = def.preferredDir ? def.preferredDir[0] : 0;
  let tz = def.preferredDir ? def.preferredDir[1] : 1;
  const pLen = Math.hypot(tx, tz) || 1;
  tx /= pLen;
  tz /= pLen;

  if (graph && graph.edges.length) {
    const snap = snapToRoadGraph(graph, def.anchorX, def.anchorZ);
    if (snap) {
      roadX = snap.x;
      roadZ = snap.z;
      const nu = graph.nodes[snap.u];
      const nv = graph.nodes[snap.v];
      if (nu && nv) {
        let ex = nv.x - nu.x;
        let ez = nv.z - nu.z;
        const elen = Math.hypot(ex, ez);
        if (elen > 1e-3) {
          ex /= elen;
          ez /= elen;
          if (ex * tx + ez * tz < 0) {
            ex = -ex;
            ez = -ez;
          }
          tx = ex;
          tz = ez;
        }
      }
    }
  }

  const roadWidth = findNearestRoadWidth(roadX, roadZ);
  const halfW = roadWidth * 0.5;
  /* Normal hacia la derecha mirando en dirección (tx, tz) en coordenadas Three.js Y-up */
  const rx = -tz;
  const rz = tx;

  /* Auto pegado al cordón en la calle, NPC justo al lado sobre la vereda */
  const carOff = cl(halfW - 1.55, 2.2, 3.4);
  const npcOff = Math.max(halfW + 0.65, carOff + 2.05);

  let chosen = null;
  const sideOrder = [1, -1];
  const alongOffsets = [0, 4, -4, 8, -8];

  for (let si = 0; si < sideOrder.length && !chosen; si++) {
    const side = sideOrder[si];
    for (let ai = 0; ai < alongOffsets.length && !chosen; ai++) {
      const along = alongOffsets[ai];
      const cx = roadX + tx * along;
      const cz = roadZ + tz * along;
      const carX = cx + rx * side * carOff;
      const carZ = cz + rz * side * carOff;
      const npcX = cx + rx * side * npcOff;
      const npcZ = cz + rz * side * npcOff;

      _srProbe.x = carX;
      _srProbe.z = carZ;
      if (hit(_srProbe, 0.9)) continue;

      _srProbe.x = npcX;
      _srProbe.z = npcZ;
      if (hit(_srProbe, 0.5)) continue;

      const carY = groundY(carX, carZ);
      const npcY = groundY(npcX, npcZ);
      if (carY < 0.35 || npcY < 0.35) continue;

      chosen = {
        roadX: cx,
        roadZ: cz,
        tx,
        tz,
        rx: rx * side,
        rz: rz * side,
        side,
        halfW,
        carX,
        carY,
        carZ,
        carA: Math.atan2(tx, tz),
        npcX,
        npcY,
        npcZ,
        npcA: Math.atan2(carX - npcX, carZ - npcZ)
      };
    }
  }

  if (!chosen) {
    const carX = roadX + rx * carOff;
    const carZ = roadZ + rz * carOff;
    const npcX = roadX + rx * npcOff;
    const npcZ = roadZ + rz * npcOff;
    chosen = {
      roadX,
      roadZ,
      tx,
      tz,
      rx,
      rz,
      side: 1,
      halfW,
      carX,
      carY: groundY(carX, carZ),
      carZ,
      carA: Math.atan2(tx, tz),
      npcX,
      npcY: groundY(npcX, npcZ),
      npcZ,
      npcA: Math.atan2(carX - npcX, carZ - npcZ)
    };
  }
  return chosen;
}

function placeVehicleClean(v, x, z, a) {
  if (!v) return;
  const y = groundY(x, z);
  v.x = x;
  v.z = z;
  v.y = y;
  v._vy = y;
  v.vy = 0;
  v.a = a;
  v.v = 0;
  v.vx = 0;
  v.vz = 0;
  v.yawVel = 0;
  v.steerAngle = 0;
  v._steerInput = 0;
  v.roll = 0;
  v.rollVel = 0;
  v.pitch = 0;
  v.pitchVel = 0;
  v.squat = 0;
  v.squatVel = 0;
  v.wl = 0;
  v.wp = 0;
  v.wpVel = 0;
  v.airborne = false;
  v.tumbling = false;
  v.flipped = false;
  v.destroyed = false;
  v._placed = false;
  if (v.m) {
    v.m.visible = true;
    v.m.position.set(x, y, z);
    v.m.rotation.set(0, a, 0);
  }
}

function hideRivalNpc(npc) {
  if (!npc) return;
  npc.x = -9999;
  npc.z = -9999;
  npc.hx = -9999;
  npc.hz = -9999;
  if (npc.m) {
    npc.m.visible = false;
    npc.m.position.set(-9999, 0, -9999);
  }
  if (npc.lb) npc.lb.visible = false;
}

function restoreRivalHome(entry) {
  if (!entry) return;
  const { spot: sp, npc, veh, won } = entry;
  if (veh) {
    placeVehicleClean(veh, sp.carX, sp.carZ, sp.carA);
    veh._raceLocked = !won;
    veh.npcDriven = !won;
    veh._isRaceRivalCar = true;
    veh._raceId = entry.def.id;
    veh._raceCarLabel = entry.def.carLabel;
  }
  if (npc) {
    npc.raceWon = !!won;
    npc.raceActive = false;
    npc.hp = 100;
    npc.dead = 0;
    npc.dn = 0;
    npc.vx = 0;
    npc.vz = 0;
    if (won) {
      hideRivalNpc(npc);
    } else {
      const ny = groundY(sp.npcX, sp.npcZ);
      npc.x = sp.npcX;
      npc.z = sp.npcZ;
      npc.hx = sp.npcX;
      npc.hz = sp.npcZ;
      npc.face = sp.npcA;
      npc.raceHomeX = sp.npcX;
      npc.raceHomeZ = sp.npcZ;
      npc.raceHomeA = sp.npcA;
      if (npc.m) {
        npc.m.visible = true;
        npc.m.position.set(sp.npcX, ny, sp.npcZ);
        npc.m.rotation.set(0, sp.npcA, 0);
      }
      if (npc.lb) {
        npc.lb.position.set(sp.npcX, ny + 2.4 * PERSON_SCALE, sp.npcZ);
        npc.lb.visible = true;
      }
    }
  }
}

export function initStreetRaces() {
  if (_streetRaces.inited) return true;
  const world = GameState.world;
  if (!world || !Array.isArray(world.vehs) || !Array.isArray(world.npcs)) return false;
  if (!_person) return false;
  /* Esperar a que las rutas del mapa existan si todavía no se cargaron */
  if (!world.mapRoutes || !world.mapRoutes.length) return false;

  _streetRaces.inited = true;
  const wonSet = loadWonStreetRaces();
  _streetRaces.entries.length = 0;
  _streetRaces.byId.clear();

  for (let i = 0; i < STREET_RACE_DEFS.length; i++) {
    const def = STREET_RACE_DEFS[i];
    const sp = computeCurbSpot(def);
    const won = wonSet.has(def.id);

    /* Spawnear el auto 3D real usando spawnVeh (adjunta GLB inmediato o en cola si aún carga) */
    const veh = spawnVeh(def.vehType, sp.carX, sp.carZ, sp.carA);
    placeVehicleClean(veh, sp.carX, sp.carZ, sp.carA);
    veh._raceLocked = !won;
    veh.npcDriven = !won;
    veh._raceId = def.id;
    veh._raceCarLabel = def.carLabel;
    veh._isRaceRivalCar = true;
    veh._raceHomeX = sp.carX;
    veh._raceHomeZ = sp.carZ;
    veh._raceHomeA = sp.carA;
    veh._netId = 'street_race_veh_' + def.id;

    /* Spawnear NPC callejero básico en la vereda justo al lado del auto */
    const npcMesh = _person(def.shirt, def.pants, def.skin, WORLD_ROOT, {
      style: def.style,
      hair: (i % 3) + 1,
      hairCol: def.hairCol
    });
    const ny = groundY(sp.npcX, sp.npcZ);
    npcMesh.position.set(sp.npcX, ny, sp.npcZ);
    npcMesh.rotation.set(0, sp.npcA, 0);
    npcMesh.scale.setScalar(PERSON_SCALE);

    const npcLabel = label('🏁 ' + def.carLabel, sp.npcX, ny + 2.4 * PERSON_SCALE, sp.npcZ, 0.14, WORLD_ROOT);

    const npc = {
      m: npcMesh,
      lb: npcLabel,
      x: sp.npcX,
      z: sp.npcZ,
      hx: sp.npcX,
      hz: sp.npcZ,
      face: sp.npcA,
      pace: 0,
      ax: 0,
      dir: 1,
      ph: 0,
      hp: 100,
      dead: 0,
      dn: 0,
      vx: 0,
      vz: 0,
      _terminalWaiter: 1,
      _netId: 'street_race_npc_' + def.id,
      raceRival: true,
      raceId: def.id,
      raceName: def.name,
      raceCarLabel: def.carLabel,
      raceTier: def.tier,
      raceRivalName: def.rivalName,
      raceWon: won,
      raceActive: false,
      raceHomeX: sp.npcX,
      raceHomeZ: sp.npcZ,
      raceHomeA: sp.npcA,
      raceVeh: veh
    };
    world.npcs.push(npc);

    const entry = { def, spot: sp, npc, veh, won };
    if (won) hideRivalNpc(npc);

    _streetRaces.entries.push(entry);
    _streetRaces.byId.set(def.id, entry);
  }

  return true;
}

function isEligiblePlayerRaceVeh(v) {
  if (!v || v.destroyed || v.flipped) return false;
  if (v._raceLocked || v._isRaceRivalCar) return false;
  if (v.npcDriven || v.locked) return false;
  if (v.type === 'bus' || v.bike) return false;
  return true;
}

export function canStartStreetRace(raceId) {
  initStreetRaces();
  const { G, P, SH, race, world } = GameState;
  if (!race || G.paused || G.busy || SH.open) {
    return { ok: false, reason: 'No podés iniciar una carrera ahora' };
  }
  if (G.inside >= 0) {
    return { ok: false, reason: '🏁 Salí al exterior para correr esta carrera' };
  }
  if (isMultiplayerActive()) {
    return { ok: false, reason: '🏁 Las carreras callejeras contra rivales son en modo un jugador' };
  }
  if (_streetRaces.active || (race.phase && race.phase !== 'idle' && race.phase !== 'finished')) {
    return { ok: false, reason: '🏁 Ya hay una carrera en curso' };
  }

  const entry = _streetRaces.byId.get(raceId);
  if (!entry) {
    return { ok: false, reason: '🏁 Carrera no encontrada' };
  }
  if (entry.won) {
    return { ok: false, reason: '🏆 Ya le ganaste a este rival y te regaló su ' + entry.def.carLabel };
  }

  /* Buscar vehículo del jugador: primero P.veh, luego P.lastVeh / _lastDrivenPlayerVeh, luego más cercano <= 32m */
  const refX = P.x;
  const refZ = P.z;
  const maxR = STREET_RACE_PLAYER_VEH_RADIUS;

  if (isEligiblePlayerRaceVeh(P.veh)) {
    return { ok: true, veh: P.veh };
  }

  const lastV = P.lastVeh || _lastDrivenPlayerVeh;
  if (isEligiblePlayerRaceVeh(lastV)) {
    const dLast = Math.hypot(lastV.x - refX, lastV.z - refZ);
    if (dLast <= maxR) {
      return { ok: true, veh: lastV };
    }
  }

  let bestVeh = null;
  let bestD = maxR;
  const vehs = (world && world.vehs) || [];
  for (let i = 0; i < vehs.length; i++) {
    const v = vehs[i];
    if (!isEligiblePlayerRaceVeh(v)) continue;
    const d = Math.hypot(v.x - refX, v.z - refZ);
    if (d <= bestD) {
      bestD = d;
      bestVeh = v;
    }
  }

  if (!bestVeh) {
    return { ok: false, reason: '🚗 Traé un auto o moto cerca para correr esta carrera' };
  }
  return { ok: true, veh: bestVeh };
}

function buildRouteCumTable(route) {
  const cum = [0];
  let acc = 0;
  for (let i = 1; i < route.length; i++) {
    acc += Math.hypot(route[i].x - route[i - 1].x, route[i].z - route[i - 1].z);
    cum.push(acc);
  }
  return cum;
}

function samplePointOnPolyline(route, cum, targetD) {
  if (!route || !route.length) return { x: 0, z: 0, tx: 0, tz: 1 };
  if (route.length === 1) return { x: route[0].x, z: route[0].z, tx: 0, tz: 1 };
  const total = cum[cum.length - 1] || 0;
  const d = cl(targetD, 0, total);
  let i = 0;
  while (i < cum.length - 2 && cum[i + 1] < d) i++;
  const a = route[i];
  const b = route[i + 1];
  const span = cum[i + 1] - cum[i];
  const t = span > 1e-5 ? cl((d - cum[i]) / span, 0, 1) : 0;
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const len = Math.hypot(dx, dz) || 1;
  return {
    x: a.x + dx * t,
    z: a.z + dz * t,
    tx: dx / len,
    tz: dz / len
  };
}

function projectOntoPolyline(route, cum, px, pz, hintDist = -1) {
  let bestD2 = Infinity;
  let bestProg = 0;
  let bestX = px;
  let bestZ = pz;
  for (let i = 0; i < route.length - 1; i++) {
    const a = route[i];
    const b = route[i + 1];
    const p = projectPointOnSeg(px, pz, a.x, a.z, b.x, b.z);
    const segLen = cum[i + 1] - cum[i];
    const prog = cum[i] + segLen * p.t;
    /* Preferir tramos cercanos al progreso previo para evitar saltos en cruces cercanos */
    let score = p.d2;
    if (hintDist >= 0) {
      const dd = Math.abs(prog - hintDist);
      if (dd > 140) score += (dd - 140) * 1.5;
    }
    if (score < bestD2) {
      bestD2 = score;
      bestProg = prog;
      bestX = p.x;
      bestZ = p.z;
    }
  }
  return { prog: bestProg, x: bestX, z: bestZ, dist: Math.sqrt(Math.max(0, bestD2)) };
}

function computeStartHeading(route, fallbackYaw) {
  if (!Array.isArray(route) || route.length < 2) return fallbackYaw;
  const p0 = route[0];
  for (let i = 1; i < route.length; i++) {
    const dx = route[i].x - p0.x;
    const dz = route[i].z - p0.z;
    if (Math.hypot(dx, dz) > 5.0) {
      return Math.atan2(dx, dz);
    }
  }
  const dx = route[1].x - p0.x;
  const dz = route[1].z - p0.z;
  return Math.hypot(dx, dz) > 1e-3 ? Math.atan2(dx, dz) : fallbackYaw;
}

function seatPlayerInVehicleImmediate(veh, yaw) {
  const { P, runtime, input } = GameState;
  P.enteringVeh = null;
  P.exitingVeh = null;
  P.carjack = null;
  P.doorAction = null;
  P.passenger = null;
  P.veh = veh;
  P.lastVeh = veh;
  _lastDrivenPlayerVeh = veh;
  P.x = veh.x;
  P.z = veh.z;
  P.y = groundY(veh.x, veh.z);
  P.a = yaw;
  P.vx = 0;
  P.vz = 0;
  P.vy = 0;
  input.camYaw = yaw;

  const pm = runtime.pm;
  if (pm) {
    const spec = getVehicleSeatSpec(veh);
    const pose = getVehicleSeatWorldPose(veh, spec.lx, spec.lz);
    pm.position.set(pose.x, pose.y, pose.z);
    pm.rotation.set(pose.pitch, pose.yaw, pose.roll);
    pm.scale.setScalar(spec.baseScale * PERSON_SCALE);
    pm.visible = !input.fp;
  }
}

function resetStreetRaceStateFields() {
  const race = GameState.race;
  if (race && (race.solo || race.streetRace)) {
    Object.assign(race, {
      solo: false,
      streetRace: false,
      soloTier: null,
      phase: 'idle',
      raceId: 0,
      opponentId: null,
      opponentName: '',
      candidateId: null,
      candidateName: '',
      canChallenge: false,
      role: null,
      countdown: 0,
      goFlashT: 0,
      brakeStartMs: 0,
      countdownStartMs: 0,
      raceStartMs: 0,
      stopTarget: null,
      laneSide: 0,
      finish: null,
      route: null,
      checkpoints: [],
      nextCheckpointIdx: 0,
      oppCheckpointIdx: 0,
      missedFinishHintT: 0,
      totalDist: 0,
      distLeft: 0,
      oppDistLeft: 0,
      place: 1,
      winnerId: null,
      winnerName: '',
      resultText: '',
      resultT: 0
    });
  }
  _streetRaces.active = false;
  _streetRaces.entry = null;
  _streetRaces.playerVeh = null;
  _streetRaces.rivalVeh = null;
  _streetRaces.cdTimer = 0;
  _streetRaces.lastCdInt = 0;
  _streetRaces.elapsed = 0;
  _streetRaces.routeCum = [];
  _streetRaces.cpRouteDists = [];
  _streetRaces.rivalProgDist = 0;
  _streetRaces.playerProgDist = 0;
  _streetRaces.rivalStuckT = 0;
  _streetRaces.place = 1;
  _streetRaces.missedHintCd = 0;
}

export function startStreetRace(raceId) {
  initStreetRaces();
  const check = canStartStreetRace(raceId);
  if (!check.ok) {
    _say(check.reason || '🏁 No se puede iniciar la carrera');
    _snd('locked');
    return false;
  }

  const entry = _streetRaces.byId.get(raceId);
  const playerVeh = check.veh;
  const rivalVeh = entry.veh;
  const npc = entry.npc;
  const def = entry.def;
  const sp = entry.spot;

  /* Cancelar trabajo o Buber activo */
  if (GameState.runtime.JB) endJ();
  const b = getBuberState();
  if (b.ride || b.phase === 'offer') cancelBuberRide(true);
  if (GameState.runtime.WP && GameState.runtime.WP.streetRace) setWP(null);

  /* Generar ruta limpia y rápida desde el tramo vial del rival */
  const gen = generateLongRaceRoute(sp.roadX, sp.roadZ, sp.carA, def.tier, {
    minDist: def.minDist,
    targetDist: def.targetDist,
    maxDist: def.maxDist
  });
  if (!gen || !gen.finish || !Array.isArray(gen.route) || gen.route.length < 2) {
    _say('🏁 No se pudo trazar la ruta de carrera en este tramo');
    _snd('locked');
    return false;
  }

  const route = gen.route;
  const checkpoints = Array.isArray(gen.checkpoints) ? gen.checkpoints : [];
  const startYaw = computeStartHeading(route, sp.carA);
  const fwdX = Math.sin(startYaw);
  const fwdZ = Math.cos(startYaw);
  /* Izquierda mirando en dirección fwd = (fwdZ, -fwdX); Derecha = (-fwdZ, fwdX) */
  const leftX = fwdZ;
  const leftZ = -fwdX;
  const laneOff = 2.05;

  const baseX = route[0].x;
  const baseZ = route[0].z;

  /* Alinear ambos vehículos lado a lado en la calle: jugador carril izquierdo, rival carril derecho */
  const pStartX = baseX + leftX * laneOff;
  const pStartZ = baseZ + leftZ * laneOff;
  const rStartX = baseX - leftX * laneOff;
  const rStartZ = baseZ - leftZ * laneOff;

  placeVehicleClean(playerVeh, pStartX, pStartZ, startYaw);
  placeVehicleClean(rivalVeh, rStartX, rStartZ, startYaw);
  rivalVeh.npcDriven = true;
  rivalVeh._raceLocked = true;

  /* Sentar al jugador inmediatamente en su vehículo */
  seatPlayerInVehicleImmediate(playerVeh, startYaw);

  /* Ocultar al NPC rival a pie (ahora está manejando su auto 3D) */
  if (npc) {
    npc.raceActive = true;
    hideRivalNpc(npc);
  }

  const cum = buildRouteCumTable(route);
  const cpDists = checkpoints.map(cp => projectOntoPolyline(route, cum, cp.x, cp.z, -1).prog);

  const now = Date.now();
  Object.assign(GameState.race, {
    solo: true,
    streetRace: true,
    soloTier: def.id,
    phase: 'countdown',
    raceId: now & 0x7fffffff,
    opponentId: def.id,
    opponentName: def.rivalName + ' (' + def.carLabel + ')',
    candidateId: null,
    candidateName: '',
    canChallenge: false,
    role: 'street_1v1',
    countdown: 3,
    goFlashT: 0,
    brakeStartMs: 0,
    countdownStartMs: now,
    raceStartMs: 0,
    stopTarget: { x: pStartX, z: pStartZ, yaw: startYaw },
    laneSide: -1,
    finish: { x: gen.finish.x, z: gen.finish.z },
    route,
    checkpoints,
    nextCheckpointIdx: 0,
    oppCheckpointIdx: 0,
    missedFinishHintT: 0,
    totalDist: gen.totalDist,
    distLeft: gen.totalDist,
    oppDistLeft: gen.totalDist,
    place: 1,
    winnerId: null,
    winnerName: '',
    resultText: '',
    resultT: 0
  });

  _streetRaces.active = true;
  _streetRaces.entry = entry;
  _streetRaces.playerVeh = playerVeh;
  _streetRaces.rivalVeh = rivalVeh;
  _streetRaces.cdTimer = 3.0;
  _streetRaces.lastCdInt = 3;
  _streetRaces.elapsed = 0;
  _streetRaces.prevPX = pStartX;
  _streetRaces.prevPZ = pStartZ;
  _streetRaces.prevRX = rStartX;
  _streetRaces.prevRZ = rStartZ;
  _streetRaces.routeCum = cum;
  _streetRaces.cpRouteDists = cpDists;
  _streetRaces.rivalProgDist = 0;
  _streetRaces.playerProgDist = 0;
  _streetRaces.rivalStuckT = 0;
  _streetRaces.rivalLastAdvX = rStartX;
  _streetRaces.rivalLastAdvZ = rStartZ;
  _streetRaces.place = 1;
  _streetRaces.missedHintCd = 0;

  _snd('click');
  _say('🏁 ' + def.name + ' vs ' + def.carLabel + ' (' + Math.round(gen.totalDist) + 'm) · ¡Preparate!');
  return true;
}

function finishStreetRace(playerWon) {
  const race = GameState.race;
  const entry = _streetRaces.entry;
  const rv = _streetRaces.rivalVeh;
  const npc = entry ? entry.npc : null;
  const def = entry ? entry.def : null;
  const timeSec = Math.max(0.1, _streetRaces.elapsed);
  const timeStr = formatRaceTime(timeSec);

  _streetRaces.active = false;
  activityHudState.jobActive = false;

  let banner = '';
  if (playerWon && entry && def) {
    entry.won = true;
    loadWonStreetRaces().add(def.id);
    saveWonStreetRaces();

    if (rv) {
      rv._raceLocked = false;
      rv.npcDriven = false;
      rv._isRaceRivalCar = false;
      /* Frenar suavemente el auto rival cerca de la meta para entregarlo */
      _streetRaces.postRaceBraking.push({ veh: rv, t: 0, maxT: 2.2 });
    }
    if (npc) {
      npc.raceWon = true;
      npc.raceActive = false;
      /* Mostrar brevemente al rival bajándose junto al auto para despedirse */
      if (rv) {
        const sx = rv.x + Math.cos(rv.a) * 2.2;
        const sz = rv.z - Math.sin(rv.a) * 2.2;
        const sy = groundY(sx, sz);
        npc.x = sx;
        npc.z = sz;
        npc.hx = sx;
        npc.hz = sz;
        npc.face = Math.atan2(GameState.P.x - sx, GameState.P.z - sz);
        if (npc.m) {
          npc.m.visible = true;
          npc.m.position.set(sx, sy, sz);
          npc.m.rotation.set(0, npc.face, 0);
        }
        if (npc.lb) npc.lb.visible = false;
        _streetRaces.farewellNpcs.push({ npc, t: 6.5 });
      } else {
        hideRivalNpc(npc);
      }
    }

    banner = '🏆 ¡GANASTE! El rival te regaló su ' + def.carLabel;
    _snd('cash');
    _snd('notif');
    _say(banner);
    _sms(
      def.rivalName,
      '¡Qué carrera! Cumplo mi palabra: te regalo mi ' + def.carLabel + ' (' + timeStr + '). Ya está desbloqueado para vos.'
    );
  } else if (entry && def) {
    banner = '😔 2° puesto · Perdiste contra ' + def.carLabel + ' (' + timeStr + ')';
    _snd('locked');
    _say(banner + ' · Volvé a desafiarlo cuando quieras');
    restoreRivalHome(entry);
  }

  _streetRaces.lastFinish = def ? {
    raceId: def.id,
    name: def.name,
    carLabel: def.carLabel,
    won: !!playerWon,
    place: playerWon ? 1 : 2,
    time: Math.round(timeSec * 100) / 100
  } : null;

  Object.assign(race, {
    solo: true,
    streetRace: true,
    phase: 'finished',
    countdown: 0,
    goFlashT: 0,
    stopTarget: null,
    finish: null,
    route: null,
    checkpoints: [],
    nextCheckpointIdx: 0,
    oppCheckpointIdx: 0,
    missedFinishHintT: 0,
    place: playerWon ? 1 : 2,
    winnerId: playerWon ? 'local' : (def ? def.id : 'rival'),
    winnerName: playerWon ? 'Vos' : (def ? def.carLabel : 'Rival'),
    resultText: banner,
    resultT: STREET_RACE_RESULT_DUR
  });

  _streetRaces.entry = null;
  _streetRaces.playerVeh = null;
  _streetRaces.rivalVeh = null;
}

export function cancelStreetRace(silent = false, reason = '') {
  const race = GameState.race;
  const wasActive = !!(_streetRaces.active || (race && (race.streetRace || race.solo) && race.phase !== 'idle'));
  const entry = _streetRaces.entry;
  if (!wasActive) {
    _streetRaces.active = false;
    return false;
  }

  if (entry && !entry.won) {
    restoreRivalHome(entry);
  }
  resetStreetRaceStateFields();
  activityHudState.jobActive = false;
  if (raceBeacon) raceBeacon.visible = false;
  if (raceCpActive) raceCpActive.visible = false;
  if (raceCpPreview) raceCpPreview.visible = false;
  if (!silent) {
    _say('🏁 Carrera callejera cancelada' + (reason ? ' · ' + reason : ''));
  }
  return true;
}

function stepRivalCarAI(dt) {
  const race = GameState.race;
  const rv = _streetRaces.rivalVeh;
  const entry = _streetRaces.entry;
  const route = race.route;
  const cum = _streetRaces.routeCum;
  if (!rv || !entry || !Array.isArray(route) || route.length < 2) return;

  const totalLen = cum[cum.length - 1] || 1;
  const proj = projectOntoPolyline(route, cum, rv.x, rv.z, _streetRaces.rivalProgDist);
  _streetRaces.rivalProgDist = Math.max(_streetRaces.rivalProgDist - 12, proj.prog);

  const curSpd = Math.max(0, rv.v || 0);
  /* Lookahead dinámico 14-22m por delante sobre la polilínea */
  const lookAhead = cl(14 + curSpd * 0.22, 14, 22);
  const lookDist = Math.min(totalLen, _streetRaces.rivalProgDist + lookAhead);
  const tgtPt = samplePointOnPolyline(route, cum, lookDist);

  /* Evaluar curvatura próxima para frenar suavemente en esquinas cerradas */
  const farPt = samplePointOnPolyline(route, cum, Math.min(totalLen, _streetRaces.rivalProgDist + 32));
  const nearPt = samplePointOnPolyline(route, cum, Math.min(totalLen, _streetRaces.rivalProgDist + 4));
  const dotCorner = cl(nearPt.tx * farPt.tx + nearPt.tz * farPt.tz, -1, 1);
  const cornerRad = Math.acos(dotCorner);
  const cornerFactor = cornerRad > 0.85
    ? 0.48
    : cornerRad > 0.50
      ? 0.66
      : cornerRad > 0.24
        ? 0.84
        : 1.0;

  /* Rubber-banding sutil para carreras emocionantes y ganables */
  const leadDiff = _streetRaces.playerProgDist - _streetRaces.rivalProgDist;
  let rubberFactor = 1.0;
  if (leadDiff > 22) {
    rubberFactor = cl(1.0 + (leadDiff - 22) * 0.0018, 1.0, 1.12);
  } else if (leadDiff < -28) {
    rubberFactor = cl(1.0 + (leadDiff + 28) * 0.0016, 0.86, 1.0);
  }

  const baseSpeed = entry.def.targetSpeed || 30;
  const desiredSpeed = baseSpeed * cornerFactor * rubberFactor;

  /* Dirección hacia el punto lookahead */
  const dx = tgtPt.x - rv.x;
  const dz = tgtPt.z - rv.z;
  const tgtA = Math.hypot(dx, dz) > 0.5 ? Math.atan2(dx, dz) : rv.a;
  const dA = wrapAng(tgtA - rv.a);

  /* Si el giro es muy brusco, reducir velocidad proporcionalmente */
  const steerSlow = Math.abs(dA) > 0.55 ? 0.62 : Math.abs(dA) > 0.28 ? 0.82 : 1.0;
  const finalTargetSpd = desiredSpeed * steerSlow;

  /* Acelerar o frenar */
  const accelRate = entry.def.accel || 14;
  const brakeRate = 24;
  if (rv.v < finalTargetSpd) {
    rv.v = Math.min(finalTargetSpd, (rv.v || 0) + accelRate * dt);
  } else {
    rv.v = Math.max(finalTargetSpd, (rv.v || 0) - brakeRate * dt);
  }

  /* Girar suavemente y reflejar ángulo en ruedas delanteras */
  const maxTurnRate = cl(2.1 + Math.min(rv.v, 22) * 0.08, 1.8, 3.9);
  const turnStep = cl(dA * 5.2, -maxTurnRate, maxTurnRate) * dt;
  rv.a = wrapAng(rv.a + turnStep);
  rv.steerAngle = cl(dA * 1.35, -0.55, 0.55);

  rv.vx = Math.sin(rv.a) * rv.v;
  rv.vz = Math.cos(rv.a) * rv.v;
  rv.x += rv.vx * dt;
  rv.z += rv.vz * dt;

  /* Recuperación simple si el rival queda trabado */
  const adv = Math.hypot(rv.x - _streetRaces.rivalLastAdvX, rv.z - _streetRaces.rivalLastAdvZ);
  if (adv > 2.2) {
    _streetRaces.rivalLastAdvX = rv.x;
    _streetRaces.rivalLastAdvZ = rv.z;
    _streetRaces.rivalStuckT = 0;
  } else {
    _streetRaces.rivalStuckT += dt;
    if (_streetRaces.rivalStuckT > 2.4) {
      const recPt = samplePointOnPolyline(route, cum, Math.min(totalLen, _streetRaces.rivalProgDist + 6));
      rv.x = recPt.x;
      rv.z = recPt.z;
      rv.a = Math.atan2(recPt.tx, recPt.tz);
      rv.v = Math.max(rv.v, 10);
      rv.vx = Math.sin(rv.a) * rv.v;
      rv.vz = Math.cos(rv.a) * rv.v;
      _streetRaces.rivalStuckT = 0;
      _streetRaces.rivalLastAdvX = rv.x;
      _streetRaces.rivalLastAdvZ = rv.z;
    }
  }

  const gy = groundY(rv.x, rv.z, rv.y);
  rv.y = gy;
  rv._vy = gy;
  rv._placed = false;
  if (rv.m) {
    rv.m.position.set(rv.x, gy, rv.z);
    rv.m.rotation.y = rv.a;
  }
}

function updateStreetRace(dt) {
  const { G, P, input, race } = GameState;

  /* Auto-inicializar carreras callejeras apenas el mundo y las rutas estén listos */
  if (!_streetRaces.inited) initStreetRaces();

  /* Recordar último vehículo manejable que condujo el jugador */
  if (isEligiblePlayerRaceVeh(P.veh)) {
    P.lastVeh = P.veh;
    _lastDrivenPlayerVeh = P.veh;
  }

  /* Mantener NPCs rivales ocultos mientras están en carrera o ya fueron vencidos */
  for (let i = 0; i < _streetRaces.entries.length; i++) {
    const e = _streetRaces.entries[i];
    const npc = e.npc;
    if (!npc) continue;
    const inFarewell = _streetRaces.farewellNpcs.some(f => f.npc === npc);
    if ((npc.raceActive || npc.raceWon) && !inFarewell) {
      if (npc.m && npc.m.visible) npc.m.visible = false;
      if (npc.lb && npc.lb.visible) npc.lb.visible = false;
    } else if (!npc.raceActive && !npc.raceWon && e.veh && e.veh._raceLocked) {
      /* Mantener el auto rival estacionado prolijamente junto al cordón si no está corriendo */
      e.veh.v = 0;
      e.veh.vx = 0;
      e.veh.vz = 0;
    }
  }

  /* Frenado suave de autos rivales recién ganados */
  for (let i = _streetRaces.postRaceBraking.length - 1; i >= 0; i--) {
    const pb = _streetRaces.postRaceBraking[i];
    pb.t += dt;
    const v = pb.veh;
    if (!v || P.veh === v || pb.t >= pb.maxT) {
      _streetRaces.postRaceBraking.splice(i, 1);
      continue;
    }
    const damp = Math.exp(-3.8 * dt);
    v.v = (v.v || 0) * damp;
    v.vx = (v.vx || 0) * damp;
    v.vz = (v.vz || 0) * damp;
    if (Math.abs(v.v) < 0.15) {
      v.v = 0; v.vx = 0; v.vz = 0;
      _streetRaces.postRaceBraking.splice(i, 1);
    }
  }

  /* Despedida breve del rival tras regalar el auto */
  for (let i = _streetRaces.farewellNpcs.length - 1; i >= 0; i--) {
    const fw = _streetRaces.farewellNpcs[i];
    fw.t -= dt;
    if (fw.t <= 0) {
      hideRivalNpc(fw.npc);
      _streetRaces.farewellNpcs.splice(i, 1);
    }
  }

  if (!race || (!race.streetRace && !race.solo)) return;

  if (race.phase === 'finished') {
    race.resultT = Math.max(0, (race.resultT || 0) - dt);
    if (race.resultT <= 0) {
      resetStreetRaceStateFields();
    }
    return;
  }

  if (!_streetRaces.active) return;

  if (G.inside >= 0 || GameState.fx.fainting || P.hp <= 0) {
    cancelStreetRace(false, (GameState.fx.fainting || P.hp <= 0) ? 'Te desmayaste' : 'Entraste a un interior');
    return;
  }
  if (!P.veh || P.veh.destroyed || P.veh.flipped) {
    cancelStreetRace(false, !P.veh ? 'Saliste del vehículo' : 'Vehículo fuera de carrera');
    return;
  }

  const cps = Array.isArray(race.checkpoints) ? race.checkpoints : [];
  const nextTarget = (race.nextCheckpointIdx < cps.length && cps[race.nextCheckpointIdx])
    ? cps[race.nextCheckpointIdx]
    : race.finish;
  const entry = _streetRaces.entry;
  const rv = _streetRaces.rivalVeh;

  if (race.phase === 'countdown') {
    /* Mantener ambos autos completamente quietos durante 3-2-1 */
    P.veh.v = 0;
    P.veh.vx = 0;
    P.veh.vz = 0;
    if (rv) {
      rv.v = 0;
      rv.vx = 0;
      rv.vz = 0;
    }

    _streetRaces.cdTimer -= dt;
    if (_streetRaces.cdTimer > 0) {
      const cdInt = cl(Math.ceil(_streetRaces.cdTimer), 1, 3);
      if (cdInt !== _streetRaces.lastCdInt) {
        _streetRaces.lastCdInt = cdInt;
        race.countdown = cdInt;
        _snd('click');
      }
      activityHudState.jobActive = true;
      activityHudState.jobLine1 = '🏁 ' + entry.def.name + ' vs ' + entry.def.carLabel;
      activityHudState.jobLine2 = 'Salida en ' + cdInt + '...';
      if (nextTarget) {
        activityHudState.jobAngle = -(Math.atan2(nextTarget.x - P.veh.x, nextTarget.z - P.veh.z) - input.camYaw);
      }
      return;
    }

    race.phase = 'racing';
    race.countdown = 0;
    race.goFlashT = 1.25;
    race.raceStartMs = Date.now();
    _streetRaces.elapsed = 0;
    _streetRaces.prevPX = P.veh.x;
    _streetRaces.prevPZ = P.veh.z;
    if (rv) {
      _streetRaces.prevRX = rv.x;
      _streetRaces.prevRZ = rv.z;
    }
    _snd('notif');
    _say('🟢 ¡YA! ¡A fondo contra ' + entry.def.carLabel + '!');
  }

  if (race.phase === 'racing') {
    _streetRaces.elapsed += dt;
    if (race.goFlashT > 0) race.goFlashT = Math.max(0, race.goFlashT - dt);
    if (race.missedFinishHintT > 0) race.missedFinishHintT = Math.max(0, race.missedFinishHintT - dt);
    if (_streetRaces.missedHintCd > 0) _streetRaces.missedHintCd = Math.max(0, _streetRaces.missedHintCd - dt);

    const curPX = P.veh.x;
    const curPZ = P.veh.z;
    const prevPX = _streetRaces.prevPX;
    const prevPZ = _streetRaces.prevPZ;

    /* Progreso del jugador sobre la polilínea */
    if (Array.isArray(race.route) && race.route.length >= 2) {
      const pProj = projectOntoPolyline(race.route, _streetRaces.routeCum, curPX, curPZ, _streetRaces.playerProgDist);
      _streetRaces.playerProgDist = Math.max(_streetRaces.playerProgDist - 15, pProj.prog);
    }

    /* Mover IA del auto rival */
    const prevRX = _streetRaces.prevRX;
    const prevRZ = _streetRaces.prevRZ;
    stepRivalCarAI(dt);
    const curRX = rv ? rv.x : prevRX;
    const curRZ = rv ? rv.z : prevRZ;

    /* Checkpoints del jugador */
    let steps = 0;
    while (race.nextCheckpointIdx < cps.length && steps < cps.length) {
      const cp = cps[race.nextCheckpointIdx];
      if (!cp || !didCrossCircle(prevPX, prevPZ, curPX, curPZ, cp.x, cp.z, cp.r || 19)) break;
      race.nextCheckpointIdx++;
      steps++;
      if (race.nextCheckpointIdx < cps.length) {
        _snd('click');
        _say('✔ PC ' + race.nextCheckpointIdx + '/' + cps.length + ' · ' + (_streetRaces.place === 1 ? '1°' : '2°'));
      } else {
        _snd('notif');
        _say('🔥 ¡Último tramo! ¡A la META!');
      }
    }

    /* Checkpoints del rival */
    let rSteps = 0;
    while (race.oppCheckpointIdx < cps.length && rSteps < cps.length) {
      const cp = cps[race.oppCheckpointIdx];
      const cpDist = _streetRaces.cpRouteDists[race.oppCheckpointIdx] || 0;
      const crossed = cp && (
        didCrossCircle(prevRX, prevRZ, curRX, curRZ, cp.x, cp.z, (cp.r || 19) + 3) ||
        _streetRaces.rivalProgDist >= cpDist + 6
      );
      if (!crossed) break;
      race.oppCheckpointIdx++;
      rSteps++;
    }

    race.distLeft = computeRemainingDist(curPX, curPZ, cps, race.nextCheckpointIdx, race.finish);
    race.oppDistLeft = computeRemainingDist(curRX, curRZ, cps, race.oppCheckpointIdx, race.finish);

    /* Posición actual (1° o 2°) */
    if (race.nextCheckpointIdx > race.oppCheckpointIdx) {
      _streetRaces.place = 1;
    } else if (race.nextCheckpointIdx < race.oppCheckpointIdx) {
      _streetRaces.place = 2;
    } else {
      _streetRaces.place = race.distLeft <= race.oppDistLeft ? 1 : 2;
    }
    race.place = _streetRaces.place;

    /* Llegada a meta del jugador */
    if (race.finish && didCrossCircle(prevPX, prevPZ, curPX, curPZ, race.finish.x, race.finish.z, STREET_RACE_FINISH_RADIUS)) {
      if (race.nextCheckpointIdx >= cps.length) {
        finishStreetRace(true);
        return;
      }
      race.missedFinishHintT = 2.6;
      if (_streetRaces.missedHintCd <= 0) {
        _streetRaces.missedHintCd = 2.4;
        _snd('locked');
        _say('⚠ ¡Te faltan puntos de control! (' + race.nextCheckpointIdx + '/' + cps.length + ')');
      }
    }

    /* Llegada a meta del rival */
    const totalLen = _streetRaces.routeCum[_streetRaces.routeCum.length - 1] || 0;
    if (
      race.finish &&
      race.oppCheckpointIdx >= cps.length &&
      (
        didCrossCircle(prevRX, prevRZ, curRX, curRZ, race.finish.x, race.finish.z, STREET_RACE_FINISH_RADIUS) ||
        (totalLen > 20 && _streetRaces.rivalProgDist >= totalLen - 6)
      )
    ) {
      finishStreetRace(false);
      return;
    }

    _streetRaces.prevPX = curPX;
    _streetRaces.prevPZ = curPZ;
    _streetRaces.prevRX = curRX;
    _streetRaces.prevRZ = curRZ;

    const tgt = (race.nextCheckpointIdx < cps.length && cps[race.nextCheckpointIdx])
      ? cps[race.nextCheckpointIdx]
      : race.finish;
    const dNext = tgt ? Math.round(Math.hypot(tgt.x - curPX, tgt.z - curPZ)) : 0;

    activityHudState.jobActive = true;
    activityHudState.jobLine1 = '🏁 ' + (_streetRaces.place === 1 ? '1°/2' : '2°/2') + ' · vs ' + entry.def.carLabel;
    activityHudState.jobLine2 = '⏱ ' + formatRaceTime(_streetRaces.elapsed) + ' · ' + dNext + ' m · [X] Cancelar';
    if (tgt) {
      activityHudState.jobAngle = -(Math.atan2(tgt.x - curPX, tgt.z - curPZ) - input.camYaw);
    }
  }
}

export function isStreetRaceActive() {
  return !!(_streetRaces.active && GameState.race && (GameState.race.streetRace || GameState.race.solo) &&
    (GameState.race.phase === 'countdown' || GameState.race.phase === 'racing'));
}

export function getStreetRacesList() {
  initStreetRaces();
  const wonSet = loadWonStreetRaces();
  return STREET_RACE_DEFS.map(def => {
    const entry = _streetRaces.byId.get(def.id);
    const sp = entry ? entry.spot : null;
    const won = entry ? !!entry.won : wonSet.has(def.id);
    const active = !!(_streetRaces.active && _streetRaces.entry && _streetRaces.entry.def.id === def.id);
    return {
      id: def.id,
      tier: def.tier,
      name: def.name,
      carLabel: def.carLabel,
      vehType: def.vehType,
      rivalName: def.rivalName,
      area: def.area,
      x: sp ? sp.carX : def.anchorX,
      z: sp ? sp.carZ : def.anchorZ,
      won,
      active,
      targetSpeed: def.targetSpeed,
      approxDist: def.approxDist
    };
  });
}

export function markStreetRaceOnMap(raceId) {
  initStreetRaces();
  const entry = _streetRaces.byId.get(raceId);
  const def = entry ? entry.def : STREET_RACE_DEFS.find(d => d.id === raceId);
  if (!def) return false;
  const x = entry ? entry.spot.roadX : def.anchorX;
  const z = entry ? entry.spot.roadZ : def.anchorZ;
  setWP({ x, z, streetRace: true, raceId: def.id, label: '🏁 ' + def.carLabel });
  routeUpd(true);
  _snd('click');
  _say('📍 Marcado en GPS: ' + def.name + ' (' + def.carLabel + ')');
  return true;
}

export function spawnWonRaceCar(raceId) {
  initStreetRaces();
  const entry = _streetRaces.byId.get(raceId);
  const def = entry ? entry.def : STREET_RACE_DEFS.find(d => d.id === raceId);
  if (!def) return null;
  const wonSet = loadWonStreetRaces();
  if (!wonSet.has(def.id) && !(entry && entry.won)) {
    _say('🔒 Todavía no ganaste el ' + def.carLabel);
    _snd('locked');
    return null;
  }

  const { G, P, world } = GameState;
  if (G.inside >= 0) {
    _say('🚗 Salí al exterior para pedir tu ' + def.carLabel);
    _snd('locked');
    return null;
  }

  /* Buscar calle más cercana al jugador para colocar el auto limpio y sin chocar */
  const graph = getRoadGraph();
  const fwdX = Math.sin(P.a || 0);
  const fwdZ = Math.cos(P.a || 0);
  let sx = P.x + fwdX * 7.5;
  let sz = P.z + fwdZ * 7.5;
  let sa = P.a || 0;

  if (graph && graph.edges.length) {
    const snap = snapToRoadGraph(graph, sx, sz);
    if (snap && snap.dist < 35) {
      sx = snap.x;
      sz = snap.z;
      const nu = graph.nodes[snap.u];
      const nv = graph.nodes[snap.v];
      if (nu && nv) {
        const dx = nv.x - nu.x;
        const dz = nv.z - nu.z;
        if (Math.hypot(dx, dz) > 0.5) sa = Math.atan2(dx, dz);
      }
    }
  }

  let veh = entry && entry.veh;
  const inWorld = veh && world && Array.isArray(world.vehs) && world.vehs.includes(veh);
  if (!veh || !inWorld) {
    veh = spawnVeh(def.vehType, sx, sz, sa);
    if (entry) entry.veh = veh;
  }

  if (P.veh === veh) {
    _say('🚗 Ya estás manejando tu ' + def.carLabel);
    return veh;
  }

  placeVehicleClean(veh, sx, sz, sa);
  veh._raceLocked = false;
  veh.npcDriven = false;
  veh._isRaceRivalCar = false;
  veh._raceId = def.id;
  veh._raceCarLabel = def.carLabel;

  _snd('click');
  _say('🚗 Tu ' + def.carLabel + ' llegó a la calle');
  return veh;
}

export function getStreetRaceState() {
  initStreetRaces();
  const race = GameState.race;
  const active = isStreetRaceActive();
  const phase = (race && (race.streetRace || race.solo)) ? race.phase : 'idle';
  const cps = (race && (race.streetRace || race.solo) && Array.isArray(race.checkpoints)) ? race.checkpoints : [];
  const def = active && _streetRaces.entry ? _streetRaces.entry.def : null;
  const races = getStreetRacesList();
  const wonCount = races.filter(r => r.won).length;
  const labelName = def ? (def.name + ' · ' + def.carLabel) : '';

  const isStreet = !!(race && (race.streetRace || race.solo));
  const cpIdx = isStreet ? (race.nextCheckpointIdx | 0) : 0;
  const rv = active ? _streetRaces.rivalVeh : null;
  const fin = isStreet && race.finish ? race.finish : null;

  return {
    active,
    phase,
    raceId: def ? def.id : null,
    tier: def ? def.tier : null,
    tierName: labelName,
    label: labelName,
    name: def ? def.name : '',
    carLabel: def ? def.carLabel : '',
    rivalName: def ? def.rivalName : '',
    place: active ? _streetRaces.place : 1,
    totalRacers: 2,
    elapsed: active ? _streetRaces.elapsed : 0,
    countdown: (isStreet && phase === 'countdown') ? (race.countdown || 0) : 0,
    cpIdx,
    cpIndex: cpIdx,
    cpTotal: cps.length,
    checkpoints: cps,
    finishX: fin && Number.isFinite(fin.x) ? fin.x : null,
    finishZ: fin && Number.isFinite(fin.z) ? fin.z : null,
    rivalX: rv && Number.isFinite(rv.x) ? rv.x : null,
    rivalZ: rv && Number.isFinite(rv.z) ? rv.z : null,
    distLeft: isStreet ? Math.max(0, Math.round(race.distLeft || 0)) : 0,
    oppDistLeft: isStreet ? Math.max(0, Math.round(race.oppDistLeft || 0)) : 0,
    totalDist: isStreet ? Math.max(0, Math.round(race.totalDist || 0)) : 0,
    resultText: isStreet ? (race.resultText || '') : '',
    won: _streetRaces.lastFinish ? !!_streetRaces.lastFinish.won : false,
    wonCount,
    totalRaces: STREET_RACE_DEFS.length,
    races,
    lastFinish: _streetRaces.lastFinish ? { ..._streetRaces.lastFinish } : null
  };
}

/* Aliases seguros para compatibilidad con llamadas legadas de main.js / ui.js */
export function isSoloRaceActive() {
  return isStreetRaceActive();
}

export function getSoloRaceState() {
  return getStreetRaceState();
}

export function cancelSoloRace(silent = false, reason = '') {
  return cancelStreetRace(silent, reason);
}

export function startSoloRace() {
  _say('🏁 Buscá a los rivales callejeros en el mapa y haceles DAP para correr 1v1');
  return false;
}

export function getNearbySoloRaceRing() {
  return null;
}

function bindStreetRaceKeys() {
  if (_streetRaceKeyBound || typeof window === 'undefined') return;
  _streetRaceKeyBound = true;
  window.addEventListener('keydown', e => {
    const tag = document.activeElement && document.activeElement.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    const { G, SH, runtime } = GameState;
    if (G.paused || G.busy || SH.open || runtime.mOpen || runtime.phO) return;

    if (e.code === 'KeyX' && !e.repeat && isStreetRaceActive()) {
      e.preventDefault();
      e.stopImmediatePropagation();
      cancelStreetRace(false, 'Cancelada por el jugador');
    }
  }, true);
}

function getActiveObjective() {
  if (isStreetRaceActive()) {
    const race = GameState.race;
    const cps = Array.isArray(race.checkpoints) ? race.checkpoints : [];
    const tgt = (race.nextCheckpointIdx < cps.length && cps[race.nextCheckpointIdx])
      ? cps[race.nextCheckpointIdx]
      : race.finish;
    if (tgt && Number.isFinite(tgt.x) && Number.isFinite(tgt.z)) {
      const def = _streetRaces.entry ? _streetRaces.entry.def : null;
      return {
        x: tgt.x,
        z: tgt.z,
        label: (def ? def.name : 'Carrera') + (race.nextCheckpointIdx < cps.length ? (' · PC ' + (race.nextCheckpointIdx + 1) + '/' + cps.length) : ' · META'),
        color: '#38d6ff'
      };
    }
  }
  const { JB } = GameState.runtime;
  if (JB && JB.pts && JB.pts[JB.i]) {
    const p = JB.pts[JB.i];
    return {
      x: p.x,
      z: p.z,
      label: JB.name,
      color: '#ffee00'
    };
  }
  const b = getBuberState();
  if (b.ride) {
    if (b.phase === 'pickup' || b.phase === 'boarding') {
      return {
        x: b.ride.pickup.x,
        z: b.ride.pickup.z,
        label: 'Buber · ' + b.ride.name,
        color: '#10b981'
      };
    }
    if (b.phase === 'dropoff' || b.phase === 'exiting') {
      return {
        x: b.ride.dropoff.roadX,
        z: b.ride.dropoff.roadZ,
        label: 'Buber · ' + b.ride.toName,
        color: '#10b981'
      };
    }
  }
  return null;
}

/* ---------- Inicialización ---------- */
export function initActivities(deps) {
  _say = deps.say || (() => {});
  _snd = deps.snd || (() => {});
  _sms = deps.sms || (() => {});
  _person = deps.person || null;

  /* Registrar hooks compartidos */
  GameState.hooks = GameState.hooks || {};
  GameState.hooks.getActiveObjective = getActiveObjective;
  GameState.hooks.canStartStreetRace = canStartStreetRace;
  GameState.hooks.onStreetRaceDapComplete = startStreetRace;
  GameState.hooks.initStreetRaces = initStreetRaces;
  GameState.hooks.getStreetRacesList = getStreetRacesList;
  GameState.hooks.markStreetRaceOnMap = markStreetRaceOnMap;
  GameState.hooks.spawnWonRaceCar = spawnWonRaceCar;
  GameState.hooks.getStreetRaceState = getStreetRaceState;
  GameState.hooks.cancelStreetRace = cancelStreetRace;
  /* Aliases legados seguros */
  GameState.hooks.startSoloRace = startSoloRace;
  GameState.hooks.cancelSoloRace = cancelStreetRace;
  GameState.hooks.getSoloRaceState = getStreetRaceState;
  GameState.hooks.soloRaceTriggerNear = getNearbySoloRaceRing;

  /* Marcador 3D de trabajo */
  jm = new THREE.Mesh(
    new THREE.CylinderGeometry(0.9, 0.9, 60, 12, 1, true),
    new THREE.MeshBasicMaterial({ color: 0xffee00, transparent: true, opacity: 0.35, depthWrite: false, fog: false })
  );
  jm.visible = false;
  W2.add(jm);

  /* Marcador 3D de Buber (verde esmeralda) */
  buberBeacon = new THREE.Mesh(
    new THREE.CylinderGeometry(0.95, 0.95, 58, 12, 1, true),
    new THREE.MeshBasicMaterial({ color: 0x10b981, transparent: true, opacity: 0.34, depthWrite: false, fog: false })
  );
  buberBeacon.visible = false;
  W2.add(buberBeacon);

  /* Marcador 3D de carrera (celeste #38d6ff) */
  raceBeacon = new THREE.Group();
  raceBeaconPillar = new THREE.Mesh(
    new THREE.CylinderGeometry(0.95, 0.95, 62, 16, 1, true),
    new THREE.MeshBasicMaterial({
      color: 0x38d6ff,
      transparent: true,
      opacity: 0.36,
      depthWrite: false,
      fog: false,
      side: THREE.DoubleSide
    })
  );
  raceBeaconPillar.position.y = 31;
  raceBeaconRing = new THREE.Mesh(
    new THREE.RingGeometry(2.4, 3.6, 32),
    new THREE.MeshBasicMaterial({
      color: 0x38d6ff,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
      fog: false,
      side: THREE.DoubleSide
    })
  );
  raceBeaconRing.rotation.x = -Math.PI / 2;
  raceBeaconRing.position.y = 0.16;
  raceBeacon.add(raceBeaconPillar, raceBeaconRing);
  raceBeacon.visible = false;
  W2.add(raceBeacon);

  /* Marcador 3D del próximo punto de control obligatorio (celeste #38d6ff) */
  raceCpActive = new THREE.Group();
  raceCpActiveRing = new THREE.Mesh(
    new THREE.RingGeometry(6.8, 8.2, 40),
    new THREE.MeshBasicMaterial({
      color: 0x38d6ff,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
      fog: false,
      side: THREE.DoubleSide
    })
  );
  raceCpActiveRing.rotation.x = -Math.PI / 2;
  raceCpActiveBeam = new THREE.Mesh(
    new THREE.CylinderGeometry(1.1, 1.8, 22, 16, 1, true),
    new THREE.MeshBasicMaterial({
      color: 0x38d6ff,
      transparent: true,
      opacity: 0.24,
      depthWrite: false,
      fog: false,
      side: THREE.DoubleSide
    })
  );
  raceCpActiveBeam.position.y = 11;
  raceCpActiveChevron = new THREE.Mesh(
    new THREE.ConeGeometry(1.6, 2.8, 4),
    new THREE.MeshBasicMaterial({
      color: 0x38d6ff,
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
      fog: false
    })
  );
  raceCpActiveChevron.rotation.x = Math.PI;
  raceCpActiveChevron.position.y = 8.5;
  raceCpActive.add(raceCpActiveRing, raceCpActiveBeam, raceCpActiveChevron);
  raceCpActive.visible = false;
  W2.add(raceCpActive);

  /* Vista previa tenue del siguiente punto de control (nextCheckpointIdx + 1) */
  raceCpPreview = new THREE.Group();
  raceCpPreviewRing = new THREE.Mesh(
    new THREE.RingGeometry(5.5, 6.6, 32),
    new THREE.MeshBasicMaterial({
      color: 0x38d6ff,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
      fog: false,
      side: THREE.DoubleSide
    })
  );
  raceCpPreviewRing.rotation.x = -Math.PI / 2;
  raceCpPreviewBeam = new THREE.Mesh(
    new THREE.CylinderGeometry(0.65, 0.95, 13, 12, 1, true),
    new THREE.MeshBasicMaterial({
      color: 0x38d6ff,
      transparent: true,
      opacity: 0.14,
      depthWrite: false,
      fog: false,
      side: THREE.DoubleSide
    })
  );
  raceCpPreviewBeam.position.y = 6.5;
  raceCpPreview.add(raceCpPreviewRing, raceCpPreviewBeam);
  raceCpPreview.visible = false;
  W2.add(raceCpPreview);

  /* Spawnear los 5 rivales callejeros + sus autos 3D estacionados junto al cordón */
  initStreetRaces();
  bindStreetRaceKeys();

  registerResetHandler(() => {
    endJ();
    cancelStreetRace(true);
    _streetRaces.postRaceBraking.length = 0;
    _streetRaces.farewellNpcs.length = 0;
    const wonSet = loadWonStreetRaces();
    for (let i = 0; i < _streetRaces.entries.length; i++) {
      const e = _streetRaces.entries[i];
      e.won = wonSet.has(e.def.id);
      restoreRivalHome(e);
    }
    const b = getBuberState();
    cancelBuberRide(true);
    for (let i = 0; i < b.departingNpcs.length; i++) disposeBuberNpc(b.departingNpcs[i].npc);
    b.departingNpcs.length = 0;
    b.active = false;
    b.phase = 'idle';
    b.offer = null;
    b.nextOfferT = 0;
    b.trips = 0;
    b.earnings = 0;
    b.ratingSum = 0;
    b.ratingCount = 0;
    setWP(null);
    if (raceBeacon) raceBeacon.visible = false;
    if (raceCpActive) raceCpActive.visible = false;
    if (raceCpPreview) raceCpPreview.visible = false;
    raceBeaconT = 0;
    _roadGraphCache = null;
    _roadGraphRoutesRef = null;
  });
}

export function updateActivities(dt) {
  const { G, P, input, runtime } = GameState;

  /* Trabajo activo con timer */
  const JB = runtime.JB;
  if (!JB || G.inside >= 0) {
    if (jm) jm.visible = false;
    activityHudState.jobActive = false;
  } else {
    if (JB.t > 0) {
      JB.t -= dt;
      if (JB.t <= 0) {
        _say('⏱ Se acabó el tiempo de ' + JB.name);
        endJ();
      }
    }
    if (runtime.JB) {
      const p = JB.pts[JB.i];
      if (jm) { jm.visible = true; jm.position.set(p.x, onSlab(p.x, p.z) + 30, p.z); }
      const dx = p.x - P.x, dz = p.z - P.z, d = Math.hypot(dx, dz);
      const rel = Math.atan2(dx, dz) - input.camYaw;
      activityHudState.jobActive = true;
      activityHudState.jobLine1 = JB.name + ' · ' + (JB.i + 1) + '/' + JB.pts.length;
      activityHudState.jobLine2 = p.t + ' · ' + (d | 0) + ' m' + (JB.t > 0 ? ' · ⏱ ' + Math.ceil(JB.t) + 's' : '');
      activityHudState.jobAngle = -rel;
      if (p.v ? (P.veh && d < 8 && Math.abs(P.veh.v) < 8) : (!P.veh && d < 3)) {
        JB.i++;
        if (GameState.hooks?.onClick) GameState.hooks.onClick();
        else _snd('click');
        if (JB.bags) JB.bags[JB.i - 1].visible = false;
        if (JB.i >= JB.pts.length) {
          P.money += JB.pay;
          _snd('cash');
          _sms('Trabajo', JB.name + ' terminado: +$' + JB.pay);
          endJ();
        } else {
          _say('✔ Listo');
        }
      }
    }
  }

  /* Buber (app de chofer) */
  updateBuber(dt);

  /* Carreras Callejeras 1v1 (rivales + IA + checkpoints) */
  updateStreetRace(dt);

  /* Waypoint GPS */
  const WP = runtime.WP;
  if (!WP) {
    activityHudState.wpVisible = false;
  } else {
    const d = Math.hypot(WP.x - P.x, WP.z - P.z);
    if (!WP.buber && d < 6) {
      setWP(null);
      _say('📍 ¡Llegaste a tu destino!');
    } else {
      rtT -= dt;
      if (rtT <= 0) { rtT = 0.8; routeUpd(false); }
      activityHudState.wpVisible = G.inside < 0;
      activityHudState.wpText = (WP.buber ? '🚗 Buber · ' : WP.streetRace ? ((WP.label || '🏁 Carrera') + ' · ') : '📍 Destino · ') + (d | 0) + ' m';
    }
  }

  /* Marcadores 3D de meta y puntos de control obligatorios de carrera (celeste #38d6ff) */
  const race = GameState.race;
  const raceActive = !!(
    race &&
    (race.phase === 'braking' || race.phase === 'countdown' || race.phase === 'racing') &&
    race.finish &&
    Number.isFinite(race.finish.x) &&
    Number.isFinite(race.finish.z) &&
    G.inside < 0
  );
  if (raceActive) {
    raceBeaconT += dt;
    const cpList = Array.isArray(race.checkpoints) ? race.checkpoints : [];
    const cpIdx = Math.max(0, Math.floor(Number(race.nextCheckpointIdx) || 0));
    const finishUnlocked = cpIdx >= cpList.length;

    if (raceBeacon) {
      raceBeacon.visible = true;
      const fx = race.finish.x;
      const fz = race.finish.z;
      const fy = onSlab(fx, fz);
      raceBeacon.position.set(fx, 0, fz);
      const pulse = Math.sin(raceBeaconT * 3.4);
      const ringPulse = Math.sin(raceBeaconT * 4.2);
      if (raceBeaconRing) {
        raceBeaconRing.position.y = fy + 0.16;
        if (finishUnlocked) {
          const s = 1 + ringPulse * 0.16;
          raceBeaconRing.scale.set(s, s, 1);
          raceBeaconRing.material.opacity = 0.64 + ringPulse * 0.12;
        } else {
          raceBeaconRing.scale.set(1, 1, 1);
          raceBeaconRing.material.opacity = 0.22 + ringPulse * 0.04;
        }
      }
      if (raceBeaconPillar) {
        raceBeaconPillar.position.y = fy + 31;
        raceBeaconPillar.material.opacity = finishUnlocked
          ? (0.36 + pulse * 0.10)
          : (0.12 + pulse * 0.03);
      }
    }

    const activeCp = !finishUnlocked ? cpList[cpIdx] : null;
    if (raceCpActive) {
      if (activeCp && Number.isFinite(activeCp.x) && Number.isFinite(activeCp.z)) {
        raceCpActive.visible = true;
        const cpy = onSlab(activeCp.x, activeCp.z);
        raceCpActive.position.set(activeCp.x, cpy, activeCp.z);
        const cpPulse = Math.sin(raceBeaconT * 4.6);
        if (raceCpActiveRing) {
          raceCpActiveRing.position.y = 0.18;
          const rs = 1 + cpPulse * 0.10;
          raceCpActiveRing.scale.set(rs, rs, 1);
          raceCpActiveRing.material.opacity = 0.68 + cpPulse * 0.14;
        }
        if (raceCpActiveBeam) {
          raceCpActiveBeam.position.y = 11;
          raceCpActiveBeam.material.opacity = 0.20 + cpPulse * 0.06;
        }
        if (raceCpActiveChevron) {
          raceCpActiveChevron.position.y = 8.5 + Math.sin(raceBeaconT * 4.5) * 0.75;
          raceCpActiveChevron.rotation.y = raceBeaconT * 1.8;
          raceCpActiveChevron.material.opacity = 0.80 + cpPulse * 0.12;
        }
      } else {
        raceCpActive.visible = false;
      }
    }

    const previewCp = (cpIdx + 1 < cpList.length) ? cpList[cpIdx + 1] : null;
    if (raceCpPreview) {
      if (previewCp && Number.isFinite(previewCp.x) && Number.isFinite(previewCp.z)) {
        raceCpPreview.visible = true;
        const py = onSlab(previewCp.x, previewCp.z);
        raceCpPreview.position.set(previewCp.x, py, previewCp.z);
        if (raceCpPreviewRing) raceCpPreviewRing.position.y = 0.15;
      } else {
        raceCpPreview.visible = false;
      }
    }
  } else {
    if (raceBeacon) raceBeacon.visible = false;
    if (raceCpActive) raceCpActive.visible = false;
    if (raceCpPreview) raceCpPreview.visible = false;
  }
}
