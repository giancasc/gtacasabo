/* ===== src/raceRoutes.js — Generador de rutas de carrera largas y con pocas curvas ===== */

let _getRoadGraphProvider = null;
let _snapToRoadGraphProvider = null;

/**
 * Permite que src/activities.js registre sus helpers reales del grafo vial
 * sin acoplar este módulo a THREE/WebGL/DOM (para que también funcione en tests Node).
 */
export function registerRoadGraphProvider(getRoadGraphFn, snapToRoadGraphFn) {
  _getRoadGraphProvider = typeof getRoadGraphFn === 'function' ? getRoadGraphFn : null;
  _snapToRoadGraphProvider = typeof snapToRoadGraphFn === 'function' ? snapToRoadGraphFn : null;
}

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function isFiniteNum(v) {
  return typeof v === 'number' && Number.isFinite(v);
}

/* PRNG determinístico (Mulberry32) */
function hashSeed(seed) {
  if (typeof seed === 'number' && Number.isFinite(seed)) {
    return (seed * 2654435761) >>> 0;
  }
  const str = String(seed);
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function createRng(seed) {
  if (seed === undefined || seed === null) {
    return () => Math.random();
  }
  let a = hashSeed(seed);
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function projectPointOnSegLocal(px, pz, ax, az, bx, bz) {
  const dx = bx - ax;
  const dz = bz - az;
  const len2 = dx * dx + dz * dz;
  let t = len2 > 1e-8 ? ((px - ax) * dx + (pz - az) * dz) / len2 : 0;
  if (t < 0) t = 0;
  else if (t > 1) t = 1;
  const qx = ax + dx * t;
  const qz = az + dz * t;
  const ex = px - qx;
  const ez = pz - qz;
  return { t, x: qx, z: qz, d2: ex * ex + ez * ez };
}

function normalizeGraph(raw) {
  if (!raw || !Array.isArray(raw.nodes) || !raw.nodes.length) return null;
  const nodes = raw.nodes;
  let edges = Array.isArray(raw.edges) ? raw.edges : null;
  let adj = Array.isArray(raw.adj) ? raw.adj : null;

  if (!adj && edges) {
    adj = Array.from({ length: nodes.length }, () => []);
    for (let i = 0; i < edges.length; i++) {
      const e = edges[i];
      if (!e) continue;
      const u = e.u, v = e.v;
      if (u < 0 || v < 0 || u >= nodes.length || v >= nodes.length || u === v) continue;
      const nu = nodes[u], nv = nodes[v];
      if (!nu || !nv || !isFiniteNum(nu.x) || !isFiniteNum(nu.z) || !isFiniteNum(nv.x) || !isFiniteNum(nv.z)) continue;
      const w = isFiniteNum(e.w) && e.w > 0 ? e.w : Math.hypot(nv.x - nu.x, nv.z - nu.z);
      if (w < 1e-4) continue;
      adj[u].push([v, w]);
      adj[v].push([u, w]);
    }
  } else if (adj && !edges) {
    edges = [];
    const seen = new Set();
    for (let u = 0; u < adj.length; u++) {
      const list = adj[u];
      if (!Array.isArray(list)) continue;
      const nu = nodes[u];
      if (!nu || !isFiniteNum(nu.x) || !isFiniteNum(nu.z)) continue;
      for (let i = 0; i < list.length; i++) {
        const entry = list[i];
        const v = Array.isArray(entry) ? entry[0] : entry?.to;
        if (v == null || v < 0 || v >= nodes.length || u === v) continue;
        const lo = u < v ? u : v;
        const hi = u < v ? v : u;
        const key = lo + '_' + hi;
        if (seen.has(key)) continue;
        const nv = nodes[v];
        if (!nv || !isFiniteNum(nv.x) || !isFiniteNum(nv.z)) continue;
        const rawW = Array.isArray(entry) ? entry[1] : entry?.w;
        const w = isFiniteNum(rawW) && rawW > 0 ? rawW : Math.hypot(nv.x - nu.x, nv.z - nu.z);
        if (w < 1e-4) continue;
        seen.add(key);
        edges.push({ u: lo, v: hi, w });
      }
    }
  }

  if (!edges || !edges.length || !adj || !adj.length) return null;
  return { nodes, edges, adj };
}

function snapToRoadGraphLocal(graph, qx, qz) {
  const { nodes, edges } = graph;
  let bestD2 = Infinity;
  let bestIdx = -1;
  let bestX = qx;
  let bestZ = qz;
  for (let i = 0; i < edges.length; i++) {
    const e = edges[i];
    if (!e) continue;
    const nu = nodes[e.u];
    const nv = nodes[e.v];
    if (!nu || !nv || !isFiniteNum(nu.x) || !isFiniteNum(nu.z) || !isFiniteNum(nv.x) || !isFiniteNum(nv.z)) continue;
    const p = projectPointOnSegLocal(qx, qz, nu.x, nu.z, nv.x, nv.z);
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

function turnPenaltyFromRad(turnRad) {
  const turnDeg = turnRad * (180 / Math.PI);
  if (turnDeg <= 12) {
    /* Curvas muy suaves: penalización mínima */
    return turnRad * 12;
  }
  if (turnDeg <= 35) {
    /* Curvas moderadas: penalización progresiva */
    return 2.5 + ((turnDeg - 12) / 23) * 35.5;
  }
  if (turnDeg <= 75) {
    /* Giros marcados (>35°): penalización fuerte */
    return 38 + ((turnDeg - 35) / 40) * 200;
  }
  /* Giros muy cerrados (>75°): penalización muy alta para priorizar avenidas rectas */
  return 238 + ((turnDeg - 75) / 55) * 360;
}

function angleBetween(ax, az, bx, bz) {
  const la = Math.hypot(ax, az);
  const lb = Math.hypot(bx, bz);
  if (la < 1e-6 || lb < 1e-6) return 0;
  const c = clamp((ax * bx + az * bz) / (la * lb), -1, 1);
  return Math.acos(c);
}

function hasNodeInChain(state, nodeId) {
  let cur = state;
  while (cur) {
    if (cur.node === nodeId) return true;
    cur = cur.parent;
  }
  return false;
}

function buildFallbackRoute(startX, startZ, startYaw, dist, cpOptions) {
  const fwdX = Math.sin(startYaw);
  const fwdZ = Math.cos(startYaw);
  const len = Math.max(120, dist);
  const steps = Math.max(2, Math.min(10, Math.round(len / 120)));
  const route = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    route.push({
      x: startX + fwdX * len * t,
      z: startZ + fwdZ * len * t
    });
  }
  return finalizeRouteResult(route, undefined, cpOptions);
}

function cleanAndTrimPolyline(rawPts, maxDist) {
  const dedup = [];
  for (let i = 0; i < rawPts.length; i++) {
    const p = rawPts[i];
    if (!p || !isFiniteNum(p.x) || !isFiniteNum(p.z)) continue;
    if (!dedup.length) {
      dedup.push({ x: p.x, z: p.z });
      continue;
    }
    const prev = dedup[dedup.length - 1];
    const d = Math.hypot(p.x - prev.x, p.z - prev.z);
    if (d < 0.05) continue;
    if (d < 0.35 && i < rawPts.length - 1) continue;
    dedup.push({ x: p.x, z: p.z });
  }

  if (dedup.length < 2) return dedup;

  if (isFiniteNum(maxDist) && maxDist > 10) {
    let acc = 0;
    for (let i = 1; i < dedup.length; i++) {
      const a = dedup[i - 1];
      const b = dedup[i];
      const segLen = Math.hypot(b.x - a.x, b.z - a.z);
      if (acc + segLen > maxDist && segLen > 1e-4) {
        const rem = maxDist - acc;
        if (rem >= 0.5) {
          const t = rem / segLen;
          const endPt = { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t };
          return [...dedup.slice(0, i), endPt];
        }
        return dedup.slice(0, i);
      }
      acc += segLen;
    }
  }
  return dedup;
}

function roundCoord(v) {
  return Math.round(v * 10) / 10;
}

/**
 * Genera puntos de control secuenciales obligatorios a lo largo de la polilínea de la ruta
 * (NO incluye la meta final). Usa interpolación por longitud de arco con márgenes seguros.
 *
 * @param {Array<{ x: number, z: number }>} route
 * @param {number} [totalDist]
 * @param {object} [options]
 * @returns {Array<{ x: number, z: number, r: number }>}
 */
export function buildRouteCheckpoints(route, totalDist, options = {}) {
  if (!Array.isArray(route) || route.length < 2) return [];

  const cum = [0];
  let acc = 0;
  for (let i = 1; i < route.length; i++) {
    const a = route[i - 1];
    const b = route[i];
    if (!a || !b || !isFiniteNum(a.x) || !isFiniteNum(a.z) || !isFiniteNum(b.x) || !isFiniteNum(b.z)) {
      return [];
    }
    acc += Math.hypot(b.x - a.x, b.z - a.z);
    cum.push(acc);
  }

  const len = isFiniteNum(totalDist) && totalDist > 0 ? Math.min(totalDist, acc) : acc;
  if (len < 150) return [];

  const spacing = isFiniteNum(options.checkpointSpacing) && options.checkpointSpacing >= 40
    ? options.checkpointSpacing
    : 200;
  const radius = isFiniteNum(options.checkpointRadius)
    ? roundCoord(clamp(options.checkpointRadius, 8, 35))
    : 18;
  const maxCheckpoints = isFiniteNum(options.maxCheckpoints)
    ? clamp(Math.floor(options.maxCheckpoints), 0, 12)
    : 8;
  if (maxCheckpoints <= 0) return [];

  const startMargin = isFiniteNum(options.startMargin) && options.startMargin >= 0
    ? options.startMargin
    : 65;
  const finishMargin = isFiniteNum(options.finishMargin) && options.finishMargin >= 0
    ? options.finishMargin
    : 75;

  let count;
  if (len <= 320) {
    count = 1;
  } else {
    const raw = Math.round(len / spacing) - 1;
    count = clamp(raw < 1 ? 1 : (spacing <= 250 && raw < 2 ? 2 : raw), 1, maxCheckpoints);
  }

  const lo = startMargin;
  const hi = len - finishMargin;
  const checkpoints = [];

  let segIdx = 0;
  const sampleAt = (targetD) => {
    while (segIdx < cum.length - 2 && cum[segIdx + 1] < targetD) segIdx++;
    const d0 = cum[segIdx];
    const d1 = cum[segIdx + 1];
    const a = route[segIdx];
    const b = route[segIdx + 1];
    const span = d1 - d0;
    const t = span > 1e-6 ? clamp((targetD - d0) / span, 0, 1) : 0;
    return {
      x: roundCoord(a.x + (b.x - a.x) * t),
      z: roundCoord(a.z + (b.z - a.z) * t),
      r: radius
    };
  };

  for (let i = 0; i < count; i++) {
    let targetD = count === 1 ? len * 0.5 : (len * (i + 1)) / (count + 1);
    targetD = hi >= lo ? clamp(targetD, lo, hi) : len * 0.5;
    const pt = sampleAt(targetD);
    if (!isFiniteNum(pt.x) || !isFiniteNum(pt.z)) continue;
    if (checkpoints.length) {
      const prev = checkpoints[checkpoints.length - 1];
      if (Math.hypot(pt.x - prev.x, pt.z - prev.z) < 1.0) continue;
    }
    checkpoints.push(pt);
  }

  return checkpoints;
}

function finalizeRouteResult(rawPts, maxDist, cpOptions) {
  const route = cleanAndTrimPolyline(rawPts, maxDist);
  if (route.length === 0) {
    return {
      finish: { x: 0, z: 0 },
      route: [{ x: 0, z: 0 }],
      checkpoints: [],
      totalDist: 0,
      turnCount: 0,
      avgCurvature: 0
    };
  }

  let totalDist = 0;
  for (let i = 1; i < route.length; i++) {
    totalDist += Math.hypot(route[i].x - route[i - 1].x, route[i].z - route[i - 1].z);
  }

  let turnCount = 0;
  let totalAbsRad = 0;
  const turnThreshRad = 25 * (Math.PI / 180);
  for (let i = 1; i < route.length - 1; i++) {
    const a = route[i - 1];
    const b = route[i];
    const c = route[i + 1];
    const ang = angleBetween(b.x - a.x, b.z - a.z, c.x - b.x, c.z - b.z);
    totalAbsRad += ang;
    if (ang >= turnThreshRad) turnCount++;
  }

  const last = route[route.length - 1];
  const checkpoints = buildRouteCheckpoints(route, totalDist, cpOptions);
  return {
    finish: { x: last.x, z: last.z },
    route,
    checkpoints,
    totalDist,
    turnCount,
    avgCurvature: totalDist > 1e-6 ? totalAbsRad / totalDist : 0
  };
}

function reconstructNodePoints(state, nodes) {
  const rev = [];
  let cur = state;
  while (cur) {
    const n = nodes[cur.node];
    if (n && isFiniteNum(n.x) && isFiniteNum(n.z)) {
      rev.push({ x: n.x, z: n.z });
    }
    cur = cur.parent;
  }
  rev.reverse();
  return rev;
}

/**
 * Genera una ruta larga y con pocas curvas alineada con la dirección inicial del jugador.
 * Forward vector en este juego (verificado en src/physics.js): (Math.sin(yaw), Math.cos(yaw)).
 *
 * @param {number} startX
 * @param {number} startZ
 * @param {number} startYaw
 * @param {object} [options]
 * @returns {{ finish: { x: number, z: number }, route: Array<{ x: number, z: number }>, checkpoints: Array<{ x: number, z: number, r: number }>, totalDist: number, turnCount: number, avgCurvature: number }}
 */
export function generateRaceRoute(startX, startZ, startYaw = 0, options = {}) {
  const sx = isFiniteNum(startX) ? startX : 0;
  const sz = isFiniteNum(startZ) ? startZ : 0;
  const yaw = isFiniteNum(startYaw) ? startYaw : 0;

  const minDist = isFiniteNum(options.minDist) && options.minDist > 0 ? options.minDist : 650;
  const maxDist = isFiniteNum(options.maxDist) && options.maxDist >= minDist ? options.maxDist : Math.max(1300, minDist);
  const targetDist = isFiniteNum(options.targetDist)
    ? clamp(options.targetDist, minDist, maxDist)
    : clamp(950, minDist, maxDist);
  const beamWidth = isFiniteNum(options.beamWidth) ? clamp(Math.floor(options.beamWidth), 12, 200) : 64;
  const maxSteps = isFiniteNum(options.maxSteps) ? clamp(Math.floor(options.maxSteps), 8, 260) : 90;
  const maxPerNode = 2;
  const maxTurnRad = 130 * (Math.PI / 180);
  const turnCountThreshRad = 25 * (Math.PI / 180);

  const rng = createRng(options.seed);
  const fwdX = Math.sin(yaw);
  const fwdZ = Math.cos(yaw);

  const usingCustomGraph = !!options.graph;
  const rawGraph = usingCustomGraph
    ? options.graph
    : (_getRoadGraphProvider ? _getRoadGraphProvider() : null);
  const graph = normalizeGraph(rawGraph);

  if (!graph) {
    return buildFallbackRoute(sx, sz, yaw, targetDist, options);
  }

  const snapFn = typeof options.snapToRoadGraph === 'function'
    ? options.snapToRoadGraph
    : (!usingCustomGraph && _snapToRoadGraphProvider ? _snapToRoadGraphProvider : snapToRoadGraphLocal);

  let startSnap = null;
  try {
    startSnap = snapFn(graph, sx, sz);
  } catch {
    startSnap = snapToRoadGraphLocal(graph, sx, sz);
  }

  if (!startSnap || !isFiniteNum(startSnap.x) || !isFiniteNum(startSnap.z)) {
    return buildFallbackRoute(sx, sz, yaw, targetDist, options);
  }

  /* Si el jugador está demasiado lejos de cualquier calle, fallback recto */
  if (isFiniteNum(startSnap.dist) && startSnap.dist > 140) {
    return buildFallbackRoute(sx, sz, yaw, targetDist, options);
  }

  const { nodes, adj } = graph;
  const rootAnchor = { x: startSnap.x, z: startSnap.z };

  const makeInitialState = (targetNode, blockNode) => {
    const nt = nodes[targetNode];
    if (!nt || !isFiniteNum(nt.x) || !isFiniteNum(nt.z)) return null;
    let dx = nt.x - rootAnchor.x;
    let dz = nt.z - rootAnchor.z;
    let segDist = Math.hypot(dx, dz);

    if (segDist < 1e-3) {
      /* Si estamos parados casi sobre el nodo target, mantenemos la orientación real del vehículo */
      dx = fwdX;
      dz = fwdZ;
      segDist = 0;
    } else {
      dx /= segDist;
      dz /= segDist;
    }

    const alignDot = clamp(dx * fwdX + dz * fwdZ, -1, 1);
    const alignAng = Math.acos(alignDot);
    const headingPenalty = turnPenaltyFromRad(alignAng) * 0.45 + (1 - alignDot) * 24;

    return {
      node: targetNode,
      blockNode,
      parent: null,
      dx,
      dz,
      dist: segDist,
      turnPenalty: 0,
      headingPenalty,
      turnCount: 0,
      totalAbsRad: 0,
      jitter: rng() * 12,
      alignDot,
      depth: 1
    };
  };

  let frontier = [];
  const initU = makeInitialState(startSnap.u, startSnap.v);
  const initV = makeInitialState(startSnap.v, startSnap.u);
  if (initU) frontier.push(initU);
  if (initV) frontier.push(initV);

  if (!frontier.length) {
    return buildFallbackRoute(sx, sz, yaw, targetDist, options);
  }

  /* Si ambas salidas existen, evitar arrancar claramente en reversa si hay opción hacia adelante */
  if (frontier.length === 2) {
    const a = frontier[0], b = frontier[1];
    if (a.alignDot < -0.5 && b.alignDot >= -0.1) frontier = [b];
    else if (b.alignDot < -0.5 && a.alignDot >= -0.1) frontier = [a];
  }

  const scoreExplore = (st) => {
    const n = nodes[st.node];
    const netDisp = Math.hypot(n.x - rootAnchor.x, n.z - rootAnchor.z);
    const directRatio = st.dist > 1e-3 ? clamp(netDisp / st.dist, 0, 1) : 1;
    const directBonus = directRatio * Math.min(st.dist, targetDist) * 0.28;
    const overPenalty = st.dist > maxDist ? (st.dist - maxDist) * 0.9 : 0;
    return st.dist - st.turnPenalty - st.headingPenalty + directBonus - overPenalty + st.jitter;
  };

  const scoreFinal = (st) => {
    const n = nodes[st.node];
    const netDisp = Math.hypot(n.x - rootAnchor.x, n.z - rootAnchor.z);
    const directRatio = st.dist > 1e-3 ? clamp(netDisp / st.dist, 0, 1) : 1;
    const directBonus = directRatio * Math.min(st.dist, targetDist) * 0.28;

    let distScore = 0;
    if (st.dist < minDist) {
      distScore = -(minDist - st.dist) * 0.75;
    } else if (st.dist <= maxDist) {
      distScore = 180 - Math.abs(st.dist - targetDist) * 0.2;
    } else {
      distScore = -(st.dist - maxDist) * 1.1;
    }

    const avgRadPerM = st.totalAbsRad / Math.max(1, st.dist);
    return st.dist - st.turnPenalty - st.headingPenalty + directBonus + distScore - avgRadPerM * 6000 + st.jitter;
  };

  let bestFinal = null;
  let bestFinalScore = -Infinity;
  let bestAny = frontier[0];
  let bestAnyScore = scoreFinal(frontier[0]);

  const considerCandidate = (st) => {
    const sc = scoreFinal(st);
    if (sc > bestAnyScore) {
      bestAnyScore = sc;
      bestAny = st;
    }
    if (st.dist >= 25 && sc > bestFinalScore) {
      bestFinalScore = sc;
      bestFinal = st;
    }
  };

  for (let i = 0; i < frontier.length; i++) {
    considerCandidate(frontier[i]);
  }

  for (let step = 0; step < maxSteps && frontier.length > 0; step++) {
    const nextRaw = [];
    for (let i = 0; i < frontier.length; i++) {
      const st = frontier[i];
      if (st.dist >= maxDist * 1.05) continue;
      const list = adj[st.node];
      if (!Array.isArray(list) || !list.length) continue;
      const curNode = nodes[st.node];

      for (let j = 0; j < list.length; j++) {
        const entry = list[j];
        const nbId = Array.isArray(entry) ? entry[0] : entry?.to;
        if (nbId == null || nbId < 0 || nbId >= nodes.length) continue;
        if (nbId === st.node) continue;
        /* Prohibir cruzar hacia atrás el segmento inicial en el primer paso */
        if (st.depth === 1 && st.dist >= 1e-3 && nbId === st.blockNode) continue;
        /* Camino simple: no revisitar nodos (sin loops ni backtracking) */
        if (hasNodeInChain(st, nbId)) continue;

        const nbNode = nodes[nbId];
        if (!nbNode || !isFiniteNum(nbNode.x) || !isFiniteNum(nbNode.z)) continue;
        const rdx = nbNode.x - curNode.x;
        const rdz = nbNode.z - curNode.z;
        const segLen = Math.hypot(rdx, rdz);
        if (segLen < 1e-3) continue;

        const rawW = Array.isArray(entry) ? entry[1] : entry?.w;
        const w = isFiniteNum(rawW) && rawW > 0 ? rawW : segLen;
        const newDist = st.dist + w;
        if (newDist > maxDist * 1.2) continue;

        const ndx = rdx / segLen;
        const ndz = rdz / segLen;
        const turnRad = angleBetween(st.dx, st.dz, ndx, ndz);
        /* Prohibir giros en U / retrocesos bruscos */
        if (turnRad > maxTurnRad) continue;

        const stepPenalty = turnPenaltyFromRad(turnRad);
        const child = {
          node: nbId,
          blockNode: -1,
          parent: st,
          dx: ndx,
          dz: ndz,
          dist: newDist,
          turnPenalty: st.turnPenalty + stepPenalty,
          headingPenalty: st.headingPenalty,
          turnCount: st.turnCount + (turnRad >= turnCountThreshRad ? 1 : 0),
          totalAbsRad: st.totalAbsRad + turnRad,
          jitter: st.jitter + (rng() - 0.5) * 4,
          alignDot: st.alignDot,
          depth: st.depth + 1
        };

        considerCandidate(child);
        if (newDist < maxDist * 1.05) {
          nextRaw.push({ st: child, es: scoreExplore(child) });
        }
      }
    }

    if (!nextRaw.length) break;
    nextRaw.sort((a, b) => b.es - a.es);

    const nextFrontier = [];
    const perNodeCount = new Map();
    for (let i = 0; i < nextRaw.length && nextFrontier.length < beamWidth; i++) {
      const st = nextRaw[i].st;
      const c = perNodeCount.get(st.node) || 0;
      if (c >= maxPerNode) continue;
      perNodeCount.set(st.node, c + 1);
      nextFrontier.push(st);
    }
    frontier = nextFrontier;
  }

  const chosen = bestFinal || bestAny;
  if (!chosen) {
    return buildFallbackRoute(sx, sz, yaw, targetDist, options);
  }

  const nodePts = reconstructNodePoints(chosen, nodes);
  const rawPts = [];
  if (Math.hypot(rootAnchor.x - sx, rootAnchor.z - sz) > 0.5) {
    rawPts.push({ x: sx, z: sz });
  }
  rawPts.push({ x: rootAnchor.x, z: rootAnchor.z });
  for (let i = 0; i < nodePts.length; i++) {
    rawPts.push(nodePts[i]);
  }

  const result = finalizeRouteResult(rawPts, maxDist, options);
  if (result.route.length < 2 || result.totalDist < 10) {
    return buildFallbackRoute(sx, sz, yaw, targetDist, options);
  }
  return result;
}

/* ---------- Contrarreloj / Carreras Callejeras en Solitario ---------- */
export const SOLO_RACE_TIERS = {
  short: {
    id: 'short',
    name: 'Casabó Sprint',
    approxDist: 600,
    minDist: 480,
    targetDist: 620,
    maxDist: 780,
    checkpointSpacing: 155,
    checkpointRadius: 18,
    maxCheckpoints: 5,
    startMargin: 55,
    finishMargin: 65,
    beamWidth: 64,
    maxSteps: 100,
    goldSpeed: 28,
    silverSpeed: 22,
    bronzeSpeed: 16,
    rewards: { gold: 900, silver: 550, bronze: 320, finish: 150 }
  },
  medium: {
    id: 'medium',
    name: 'Circuito Cerro',
    approxDist: 1100,
    minDist: 900,
    targetDist: 1120,
    maxDist: 1360,
    checkpointSpacing: 195,
    checkpointRadius: 19,
    maxCheckpoints: 7,
    startMargin: 65,
    finishMargin: 75,
    beamWidth: 72,
    maxSteps: 145,
    goldSpeed: 29,
    silverSpeed: 22.5,
    bronzeSpeed: 16.5,
    rewards: { gold: 1650, silver: 1050, bronze: 620, finish: 280 }
  },
  long: {
    id: 'long',
    name: 'Gran Premio Rambla',
    approxDist: 1800,
    minDist: 1500,
    targetDist: 1820,
    maxDist: 2150,
    checkpointSpacing: 220,
    checkpointRadius: 20,
    maxCheckpoints: 10,
    startMargin: 75,
    finishMargin: 85,
    beamWidth: 84,
    maxSteps: 210,
    goldSpeed: 30,
    silverSpeed: 23.5,
    bronzeSpeed: 17,
    rewards: { gold: 2800, silver: 1800, bronze: 1050, finish: 450 }
  }
};

export function getSoloRaceTierConfig(tierKey) {
  const k = typeof tierKey === 'string' ? tierKey.toLowerCase() : 'short';
  return SOLO_RACE_TIERS[k] || SOLO_RACE_TIERS.short;
}

/**
 * Calcula tiempos objetivo (Oro / Plata / Bronce) en segundos a partir de la distancia real
 * y la cantidad de curvas de la ruta generada.
 */
export function computeSoloRaceParTimes(totalDist, tierOrKey, turnCount = 0) {
  const cfg = (tierOrKey && typeof tierOrKey === 'object')
    ? tierOrKey
    : getSoloRaceTierConfig(tierOrKey);
  const d = Math.max(150, isFiniteNum(totalDist) ? totalDist : cfg.targetDist);
  const turns = Math.max(0, isFiniteNum(turnCount) ? turnCount : 0);
  const turnSlack = Math.min(18, turns * 0.85);
  const launchSlack = 2.6;

  const gold = Math.round((d / cfg.goldSpeed + launchSlack + turnSlack * 0.65) * 10) / 10;
  const silver = Math.round(Math.max(gold + 4.5, d / cfg.silverSpeed + launchSlack + turnSlack * 0.95) * 10) / 10;
  const bronze = Math.round(Math.max(silver + 6.0, d / cfg.bronzeSpeed + launchSlack + turnSlack * 1.25) * 10) / 10;
  return { gold, silver, bronze };
}

/**
 * Genera la mejor ruta contrarreloj para un tier desde la posición/orientación actual.
 * Si la dirección frontal termina demasiado corta (callejón o borde costero), prueba también
 * en sentido opuesto y elige la más cercana a targetDist.
 */
export function generateSoloRaceRoute(startX, startZ, startYaw = 0, tierKey = 'short', extraOpts = {}) {
  const cfg = getSoloRaceTierConfig(tierKey);
  const opts = {
    minDist: cfg.minDist,
    targetDist: cfg.targetDist,
    maxDist: cfg.maxDist,
    checkpointSpacing: cfg.checkpointSpacing,
    checkpointRadius: cfg.checkpointRadius,
    maxCheckpoints: cfg.maxCheckpoints,
    startMargin: cfg.startMargin,
    finishMargin: cfg.finishMargin,
    beamWidth: cfg.beamWidth,
    maxSteps: cfg.maxSteps,
    ...extraOpts
  };
  let best = generateRaceRoute(startX, startZ, startYaw, opts);
  if (best.totalDist < cfg.minDist * 0.78) {
    const alt = generateRaceRoute(startX, startZ, startYaw + Math.PI, opts);
    if (alt.totalDist > best.totalDist) {
      best = alt;
    }
  }
  return best;
}

/* ---------- Rutas para Carreras Callejeras 1v1 (5 Tiers) ---------- */
export const STREET_RACE_ROUTE_TIERS = {
  1: { minDist: 700,  targetDist: 825,  maxDist: 950,  checkpointSpacing: 165, checkpointRadius: 19, maxCheckpoints: 6,  startMargin: 60, finishMargin: 70, beamWidth: 72, maxSteps: 130 },
  2: { minDist: 900,  targetDist: 1025, maxDist: 1150, checkpointSpacing: 185, checkpointRadius: 19, maxCheckpoints: 7,  startMargin: 65, finishMargin: 75, beamWidth: 76, maxSteps: 155 },
  3: { minDist: 1100, targetDist: 1225, maxDist: 1350, checkpointSpacing: 205, checkpointRadius: 20, maxCheckpoints: 8,  startMargin: 70, finishMargin: 80, beamWidth: 80, maxSteps: 175 },
  4: { minDist: 1300, targetDist: 1450, maxDist: 1600, checkpointSpacing: 220, checkpointRadius: 20, maxCheckpoints: 9,  startMargin: 75, finishMargin: 85, beamWidth: 84, maxSteps: 200 },
  5: { minDist: 1500, targetDist: 1700, maxDist: 1900, checkpointSpacing: 235, checkpointRadius: 21, maxCheckpoints: 10, startMargin: 80, finishMargin: 90, beamWidth: 92, maxSteps: 230 }
};

/**
 * Genera una ruta rápida y limpia para una carrera callejera 1v1 desde el tramo del rival.
 * Prueba primero en la dirección de la calle y, si queda demasiado corta, prueba en sentido opuesto.
 */
export function generateLongRaceRoute(startX, startZ, startYaw = 0, tierOrOpts = 1, extraOpts = {}) {
  const tierCfg = typeof tierOrOpts === 'number'
    ? (STREET_RACE_ROUTE_TIERS[clamp(Math.round(tierOrOpts), 1, 5)] || STREET_RACE_ROUTE_TIERS[1])
    : (tierOrOpts && typeof tierOrOpts === 'object' ? tierOrOpts : STREET_RACE_ROUTE_TIERS[1]);
  const opts = {
    minDist: 750,
    targetDist: 950,
    maxDist: 1200,
    checkpointSpacing: 190,
    checkpointRadius: 19,
    maxCheckpoints: 8,
    startMargin: 65,
    finishMargin: 75,
    beamWidth: 76,
    maxSteps: 170,
    ...tierCfg,
    ...extraOpts
  };
  let best = generateRaceRoute(startX, startZ, startYaw, opts);
  if (best.totalDist < opts.minDist * 0.82) {
    const alt = generateRaceRoute(startX, startZ, startYaw + Math.PI, opts);
    if (alt.totalDist > best.totalDist) {
      best = alt;
    }
  }
  return best;
}

export const generateStreetRaceRoute = generateLongRaceRoute;
