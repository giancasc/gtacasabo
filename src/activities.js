/* ===== src/activities.js — Trabajos reequilibrados, Buber y GPS ===== */
import {
  GameState, P_, O, cl, rnd, pick, es_, PERSON_SCALE, registerResetHandler
} from './state.js';
import {
  W2, WORLD_ROOT, M, UNIT_BAG, disposeObj
} from './graphics.js';
import { spot, nearP, onSlab } from './world.js';
import {
  hit, setVehicleDoor, ensureVehicleDoors, getVehicleSeatSpec, getVehicleSeatWorldPose
} from './physics.js';
import { animateHumanoid } from './humanoid.js';
import { registerRoadGraphProvider } from './raceRoutes.js';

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
  /* Trabajos y Buber son mutuamente excluyentes */
  if (GameState.runtime.buber && (GameState.runtime.buber.active || GameState.runtime.buber.ride || GameState.runtime.buber.offer)) {
    setBuberActive(false, true);
  }
  const P = GameState.P;
  let pts, pay, name, timeLimit, bags = null;
  if (k === 'trash') {
    pts = []; bags = [];
    for (let i = 0; i < 5; i++) {
      const s = nearP(90);
      pts.push({ x: s.x, z: s.z, t: 'Juntá la basura' });
      const b = new THREE.Mesh(UNIT_BAG, bagMatTrash);
      b.position.set(s.x, 0.5, s.z);
      W2.add(b);
      bags.push(b);
    }
    pay = 520; timeLimit = 140; name = '🗑 Recolector';
  } else if (k === 'pizza') {
    pts = [0, 1, 2].map(() => { const s = nearP(110); return { x: s.x, z: s.z, v: 1, t: 'Entregá la pizza 🍕' }; });
    pay = 620; timeLimit = 125; name = '🍕 Repartidor de pizzas';
    if (!P.veh) _sms('Lele', 'Agarrá un vehículo para repartir.');
  } else if (k === 'diario') {
    pts = [];
    for (let i = 0; i < 6; i++) { const s = nearP(80); pts.push({ x: s.x, z: s.z, t: 'Tirá el diario en la puerta' }); }
    pay = 450; timeLimit = 140; name = '📰 Diarios';
  } else if (k === 'mens') {
    pts = [0, 1, 2, 3].map(() => { const s = spot(); return { x: s.x, z: s.z, v: 1, t: 'Llevá el sobre rápido' }; });
    pay = 860; timeLimit = 155; name = '🏍 Mensajero express';
  } else if (k === 'cartn') {
    pts = []; bags = [];
    for (let i = 0; i < 7; i++) {
      const s = nearP(100);
      pts.push({ x: s.x, z: s.z, t: 'Juntá cartón' });
      const b = new THREE.Mesh(UNIT_BAG, bagMatCarton);
      b.position.set(s.x, 0.5, s.z);
      W2.add(b);
      bags.push(b);
    }
    pay = 580; timeLimit = 165; name = '📦 Cartonero';
  } else {
    const fp = GameState.world.feriaPos || { x: 12, z: -70 };
    const pz = Math.hypot(P.x - fp.x, P.z - fp.z) < Math.hypot(P.x + 120, P.z - 72) ? [fp.x, fp.z] : [-120, 72];
    pts = [[13, 13], [-13, 13], [-13, -13], [13, -13]].map(o => ({ x: pz[0] + o[0], z: pz[1] + o[1], t: 'Hacé la ronda' }));
    pay = 420; timeLimit = 110; name = '💂 Guardia de plaza';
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

function pickBuberSidewalkSpot(refX, refZ, minDist, maxDist) {
  const routes = GameState.world && GameState.world.mapRoutes;
  if (routes && routes.length) {
    const validRoutes = routes.filter(r =>
      r && r.pts && r.pts.length >= 2 &&
      r.name !== 'rotonda' && r.name !== 'subida_cima_fortaleza'
    );
    let fallback = null;
    for (let attempt = 0; attempt < 90; attempt++) {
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
      if (dRef < minDist || dRef > maxDist) continue;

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
      if (!fallback) fallback = spotObj;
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
  return cl(Math.round(170 + distM * 0.95), 220, 780);
}

function generateBuberOffer() {
  const { P } = GameState;
  const b = getBuberState();
  const pickup = pickBuberSidewalkSpot(P.x, P.z, 55, 290);
  if (!pickup) return false;
  const dropoff = pickBuberSidewalkSpot(pickup.x, pickup.z, 130, 560);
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
        const spec = getVehicleSeatSpec(v);
        const cs = Math.cos(v.a), sn_ = Math.sin(v.a);
        const sideLx = -spec.doorLx;
        ex = v.x + cs * sideLx + sn_ * spec.doorLz;
        ez = v.z - sn_ * sideLx + cs * spec.doorLz;
        setVehicleDoor(v, sideLx >= 0 ? 'fl' : 'fr', false, false);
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

function getPassengerDoorGeometry(v) {
  const spec = getVehicleSeatSpec(v);
  const cs = Math.cos(v.a), sn_ = Math.sin(v.a);
  const seatLx = -spec.lx;
  const seatLz = spec.lz;
  const doorLx = -spec.doorLx;
  const doorLz = spec.doorLz;
  const doorSide = doorLx >= 0 ? 'fl' : 'fr';
  const armSide = doorSide === 'fr' ? 'R' : 'L';
  const doorWorldX = v.x + cs * doorLx + sn_ * doorLz;
  const doorWorldZ = v.z - sn_ * doorLx + cs * doorLz;
  const seatPose = getVehicleSeatWorldPose(v, seatLx, seatLz);
  return {
    spec, doorSide, armSide,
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
    if (b.active && !GameState.runtime.JB && isValidBuberVeh(P.veh)) {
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
      buberBeacon.position.set(pk.roadX, 30, pk.roadZ);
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
      buberBeacon.position.set(dp.roadX, 30, dp.roadZ);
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

function getActiveObjective() {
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

  registerResetHandler(() => {
    endJ();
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
      if (jm) { jm.visible = true; jm.position.set(p.x, 30, p.z); }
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
      activityHudState.wpText = (WP.buber ? '🚗 Buber · ' : '📍 Destino · ') + (d | 0) + ' m';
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
