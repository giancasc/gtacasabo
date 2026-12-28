/* ===== src/entities/police.js — Policía: pools, wanted 1-3★, despacho, IA de patrulleros y robo de patrulla ===== */
import { GameState, O, P_, cl, pick, rnd } from '../state.js';
import { FrustumCull, R, WORLD_ROOT } from '../graphics.js';
import { onSlab } from '../world.js';
import { hit, rayWall, updateVehicleWheels } from '../physics.js';
import { getRoadGraph, snapToRoadGraph } from '../activities.js';
import { resetHumanoidPose, setShirtColor } from '../humanoid.js';
import { RagdollSystem } from '../ragdoll.js';
import { _policeCtrl, entCtx } from './shared.js';
import { person, setVehicleShadowFlag, updateVehicleDetailHook } from './builders.js';
import { guardiaPatrol, patrol, setPatrolSiren } from './vehicleModels.js';
import { spawnSparks } from './fx.js';
import { dmg, hitOfficer, ragdollPlayer } from './damage.js';
import { buildStreetRoute, offTick } from './npcs.js';

/* ---------- Pools reutilizables (ítem 2.4 + partículas radiales 4.3) ---------- */
export const patrolPool = [];
export const guardiaPool = [];
function acquirePatrol(parent = WORLD_ROOT) {
  let g = patrolPool.pop();
  if (!g) g = patrol();
  g.visible = true;
  if (g.parent !== parent) parent.add(g);
  return g;
}
function acquireGuardia(parent = WORLD_ROOT) {
  let g = guardiaPool.pop();
  if (!g) g = guardiaPatrol();
  g.visible = true;
  if (g.parent !== parent) parent.add(g);
  return g;
}
export function releasePatrol(g) {
  if (!g) return;
  g.visible = false;
  if (g.userData && g.userData.isGuardiaModel) guardiaPool.push(g);
  else patrolPool.push(g);
}

function hasActiveGuardia() {
  const { world } = GameState;
  for (let i = 0; i < world.cops.length; i++) {
    if (world.cops[i] && world.cops[i].isGuardia) return true;
  }
  for (let i = 0; i < world.vehs.length; i++) {
    if (world.vehs[i] && world.vehs[i].isGuardia) return true;
  }
  return false;
}

function isCopAggressive(c, want = GameState.P.want) {
  return !!(c && c.isGuardia && want >= 3);
}

const officerPool = [];
function acquireOfficer() {
  let g = officerPool.pop();
  if (!g) g = person(0x1a237e, 0x111111, 0xe0ac69, WORLD_ROOT, { style: 'jacket', hat: 'cop', hair: 3 });
  RagdollSystem.stop(g);
  resetHumanoidPose(g);
  g.visible = true;
  g.rotation.set(0, 0, 0);
  return g;
}
export function releaseOfficer(g) {
  if (!g) return;
  RagdollSystem.stop(g);
  resetHumanoidPose(g);
  g.visible = false;
  officerPool.push(g);
}

/* Oficiales a pie que quedaron sin patrulla (p. ej. al robarles el móvil) */
export const looseOfficers = [];
let _copNetSeq = 0;
const _copProbe = { x: 0, z: 0 };

function getWorldBounds(margin = 6) {
  const wb = GameState.world && GameState.world.worldBounds;
  if (wb) {
    return {
      minX: wb.minX + margin,
      maxX: wb.maxX - margin,
      minZ: wb.minZ + margin,
      maxZ: wb.maxZ - margin
    };
  }
  const lim = Math.max(186, (GameState.G.lim || 190) - margin);
  return { minX: -186, maxX: lim, minZ: -186, maxZ: 186 };
}

/* ---------- Visión real y estado de búsqueda por zona ---------- */
export const COP_VISION = {
  carRange: 44,           // alcance frontal de patrulla si el jugador va a pie
  carRangeVeh: 50,        // alcance frontal de patrulla si el jugador va en vehículo
  carHalfFov: 0.96,       // ~55° por lado (cono frontal de 110°)
  carNearRange: 10.5,     // percepción 360° cercana (espejos/sonido), igual exige línea de visión
  offRange: 32,           // alcance frontal de oficial a pie
  offRangeVeh: 38,        // alcance frontal de oficial a pie vs vehículo
  offHalfFov: 1.05,       // ~60° por lado (cono frontal de 120°)
  offNearRange: 8.5       // percepción 360° cercana de oficial a pie, exige línea de visión
};
const _COS_CAR_FOV = Math.cos(COP_VISION.carHalfFov);
const _COS_OFF_FOV = Math.cos(COP_VISION.offHalfFov);

function getWantedEscapeDuration(stars) {
  return stars >= 3 ? 22 : stars === 2 ? 17 : 12;
}

function getSearchBaseRadius(stars) {
  return stars >= 3 ? 82 : stars === 2 ? 70 : 58;
}

export function getPoliceSearchState() {
  GameState.fx = GameState.fx || {};
  let ws = GameState.fx.wantedSearch;
  if (!ws) {
    ws = {
      active: false,
      spotted: false,
      x: 0,
      z: 0,
      vx: 0,
      vz: 0,
      radius: 60,
      timeSinceSeen: 0,
      wasSpottedOnce: false,
      lastEvadeMsgT: -99,
      lastSpotMsgT: -99
    };
    GameState.fx.wantedSearch = ws;
  }
  return ws;
}

export function canCopCarSeePlayer(c, P = GameState.P) {
  if (!c || !P || GameState.G.inside >= 0) return false;
  const dx = P.x - c.x, dz = P.z - c.z;
  const dist = Math.hypot(dx, dz);
  const maxR = P.veh ? COP_VISION.carRangeVeh : COP_VISION.carRange;
  if (dist > maxR) return false;
  if (dist > COP_VISION.carNearRange) {
    const fwdX = Math.sin(c.a), fwdZ = Math.cos(c.a);
    const dot = (dx * fwdX + dz * fwdZ) / (dist || 1);
    if (dot < _COS_CAR_FOV) return false;
  }
  if (dist > 1.8 && rayWall(c.x, c.z, dx / dist, dz / dist, dist, 1.0) < dist - 1.2) return false;
  return true;
}

export function canOfficerSeePlayer(o, P = GameState.P) {
  if (!o || !P || o.dn > 0 || GameState.G.inside >= 0) return false;
  const dx = P.x - o.x, dz = P.z - o.z;
  const dist = Math.hypot(dx, dz);
  const maxR = P.veh ? COP_VISION.offRangeVeh : COP_VISION.offRange;
  if (dist > maxR) return false;
  if (dist > COP_VISION.offNearRange) {
    const ang = o.m ? o.m.rotation.y : (o.a || 0);
    const dot = (dx * Math.sin(ang) + dz * Math.cos(ang)) / (dist || 1);
    if (dot < _COS_OFF_FOV) return false;
  }
  if (dist > 1.5 && rayWall(o.x, o.z, dx / dist, dz / dist, dist, 1.0) < dist - 1.1) return false;
  return true;
}

function anyPoliceSeesPlayer() {
  const { P, world } = GameState;
  const want = P.want | 0;
  for (let i = 0; i < world.cops.length; i++) {
    const c = world.cops[i];
    if (c.isGuardia && want < 3) continue;
    if (canCopCarSeePlayer(c, P)) return true;
    if (c.of && canOfficerSeePlayer(c.of, P)) return true;
  }
  for (let i = 0; i < looseOfficers.length; i++) {
    if (canOfficerSeePlayer(looseOfficers[i], P)) return true;
  }
  return false;
}

function pickSearchPointInZone(ws, copX, copZ, cop) {
  const wb = getWorldBounds(10);
  const graph = getRoadGraph();
  const cops = GameState.world.cops;
  const searchR = cl(ws.radius || 65, 45, 115);

  /* Preferir cruzar la zona hacia un sector distinto al actual del patrullero */
  const curAngFromLkp = Math.atan2(copZ - ws.z, copX - ws.x);
  const spdLkp = Math.hypot(ws.vx || 0, ws.vz || 0);
  const velAng = spdLkp > 2 ? Math.atan2(ws.vz, ws.vx) : null;

  const isFreeFromOtherGoals = (sx, sz) => {
    for (let i = 0; i < cops.length; i++) {
      const o = cops[i];
      if (o === cop || !o.searchGoal) continue;
      if (Math.hypot(o.searchGoal.x - sx, o.searchGoal.z - sz) < 22) return false;
    }
    return true;
  };

  let fallback = null;
  if (graph && graph.edges.length) {
    for (let tries = 0; tries < 18; tries++) {
      let ang;
      if (tries < 4 && velAng != null && (ws.timeSinceSeen || 0) < 9) {
        /* Primeros segundos: buscar en la dirección general en que escapó */
        ang = velAng + rnd(-0.95, 0.95);
      } else if (tries < 10) {
        /* Barrido por el lado opuesto o lateral del perímetro */
        ang = curAngFromLkp + Math.PI + rnd(-1.45, 1.45);
      } else {
        ang = rnd(0, Math.PI * 2);
      }
      const dist = rnd(18, searchR);
      const qx = cl(ws.x + Math.cos(ang) * dist, wb.minX, wb.maxX);
      const qz = cl(ws.z + Math.sin(ang) * dist, wb.minZ, wb.maxZ);
      const snap = snapToRoadGraph(graph, qx, qz);
      if (!snap) continue;
      const sx = cl(snap.x, wb.minX, wb.maxX);
      const sz = cl(snap.z, wb.minZ, wb.maxZ);
      if (onSlab(sx, sz) < 0.42) continue;
      const dCop = Math.hypot(sx - copX, sz - copZ);
      const dLkp = Math.hypot(sx - ws.x, sz - ws.z);
      if (dLkp > searchR + 24) continue;
      if (!fallback && dCop > 14) fallback = { x: sx, z: sz };
      if (dCop > 24 && isFreeFromOtherGoals(sx, sz)) return { x: sx, z: sz };
    }
    if (fallback) return fallback;
  }

  /* Fallback a cuadrícula vial cerca de la última posición conocida */
  for (let tries = 0; tries < 12; tries++) {
    const ang = rnd(0, Math.PI * 2);
    const dist = rnd(18, searchR);
    const qx = cl(ws.x + Math.cos(ang) * dist, wb.minX, wb.maxX);
    const qz = cl(ws.z + Math.sin(ang) * dist, wb.minZ, wb.maxZ);
    const gx = cl(Math.round((qx - O) / P_), 1, 6);
    const gz = cl(Math.round((qz - O) / P_), 1, 6);
    const tx = cl(O + gx * P_ + pick([-3.0, 3.0]), wb.minX, wb.maxX);
    const tz = cl(O + gz * P_ + pick([-3.0, 3.0]), wb.minZ, wb.maxZ);
    if (tx > 94 && tz > 94) continue;
    if (Math.hypot(tx - copX, tz - copZ) > 18) return { x: tx, z: tz };
  }
  return { x: cl(ws.x, wb.minX, wb.maxX), z: cl(ws.z, wb.minZ, wb.maxZ) };
}

function findRoadSpawnNear(px, pz, focusX = null, focusZ = null) {
  const { P, world } = GameState;
  const graph = getRoadGraph();
  if (!graph || !graph.edges.length) return null;
  const wb = getWorldBounds(8);
  const nodes = graph.nodes;
  const edges = graph.edges;
  const fx = focusX != null ? focusX : P.x;
  const fz = focusZ != null ? focusZ : P.z;

  const tryPoint = (qx, qz) => {
    const snap = snapToRoadGraph(graph, qx, qz);
    if (!snap) return null;
    const e = edges[snap.edgeIdx];
    const nu = nodes[e.u], nv = nodes[e.v];
    const edx = nv.x - nu.x, edz = nv.z - nu.z;
    const elen = Math.hypot(edx, edz);
    if (elen < 1e-3) return null;
    let tx = edx / elen, tz = edz / elen;
    /* Orientar la patrulla hacia la zona de búsqueda (última posición conocida) o dirección natural de carril */
    const toFx = fx - snap.x, toFz = fz - snap.z;
    if (P.want > 0) {
      if (tx * toFx + tz * toFz < 0) { tx = -tx; tz = -tz; }
    } else if (Math.random() < 0.5) {
      tx = -tx; tz = -tz;
    }
    const rightX = -tz, rightZ = tx;
    const sx = cl(snap.x + rightX * 2.2, wb.minX, wb.maxX);
    const sz = cl(snap.z + rightZ * 2.2, wb.minZ, wb.maxZ);
    if (onSlab(sx, sz) < 0.42) return null;
    if (Math.hypot(sx - P.x, sz - P.z) < 42) return null;
    _copProbe.x = sx;
    _copProbe.z = sz;
    if (hit(_copProbe, 1.95)) return null;
    for (let i = 0; i < world.cops.length; i++) {
      if (Math.hypot(world.cops[i].x - sx, world.cops[i].z - sz) < 10) return null;
    }
    for (let i = 0; i < world.vehs.length; i++) {
      const w = world.vehs[i];
      if (!w._mpHiddenBy && Math.hypot(w.x - sx, w.z - sz) < 6.5) return null;
    }
    return { x: sx, z: sz, a: Math.atan2(tx, tz) };
  };

  const direct = tryPoint(px, pz);
  if (direct) return direct;

  /* Si el punto inicial cayó fuera de ruta o bloqueado, probar alrededor del foco (zona de búsqueda) */
  for (let tries = 0; tries < 10; tries++) {
    const ang = rnd(0, Math.PI * 2);
    const dist = rnd(58, 120);
    const cand = tryPoint(fx + Math.cos(ang) * dist, fz + Math.sin(ang) * dist);
    if (cand) return cand;
  }
  return null;
}

export function spawnCop(px, pz, focusX = null, focusZ = null) {
  let x, z, initA;
  const roadPose = findRoadSpawnNear(px, pz, focusX, focusZ);
  if (roadPose) {
    x = roadPose.x;
    z = roadPose.z;
    initA = roadPose.a;
  } else {
    const ax = Math.random() < 0.5;
    const dir = pick([-1, 1]);
    const laneOff = ax ? (dir > 0 ? 3.0 : -3.0) : (dir > 0 ? -3.0 : 3.0);
    const w = O + cl(Math.round(((ax ? pz : px) - O) / P_), 1, 6) * P_ + laneOff;
    const p = cl(ax ? px : pz, -170, 170);
    x = ax ? p : w;
    z = ax ? w : p;
    if (x > 95 && z > 95) return null;
    initA = ax ? (dir > 0 ? Math.PI / 2 : -Math.PI / 2) : (dir > 0 ? 0 : Math.PI);
  }
  const isGuardia = !hasActiveGuardia();
  const m = isGuardia ? acquireGuardia(WORLD_ROOT) : acquirePatrol(WORLD_ROOT);
  m.position.set(x, onSlab(x, z), z);
  m.rotation.set(0, initA, 0);
  const c = {
    m, x, z, a: initA, _netId: 'c' + (++_copNetSeq),
    isGuardia,
    v: 6, vx: Math.sin(initA) * 6, vz: Math.cos(initA) * 6,
    steerAngle: 0, yawVel: 0, roll: 0, rollVel: 0, pitch: 0, pitchVel: 0,
    r: isGuardia ? 2.1 : 1.9, mode: 0, life: rnd(70, 100), tgt: null, of: null, fl: 0, cd: 0,
    route: null, routeIdx: 0, routeT: 0,
    stuckT: 0, revT: 0, revSteer: 0, skidT: 0,
    seesPlayer: false, searchPhase: null, searchGoal: null, searchTimer: 0, lkpTimer: 0
  };
  GameState.world.cops.push(c);
  return c;
}

/* ---------- Sistema de Búsqueda (Wanted 0–3 estrellas, ítem 3.1) ---------- */
function dispatchPoliceForPlayer(allowSpawn = false) {
  const { P, world } = GameState;
  const ws = getPoliceSearchState();
  const cops = world.cops;
  const want = P.want | 0;
  const desired = Math.min(3, Math.max(1, want));
  const fx = ws.active ? ws.x : P.x;
  const fz = ws.active ? ws.z : P.z;
  let chasing = 0;
  for (let i = 0; i < cops.length; i++) {
    const c = cops[i];
    if (c.isGuardia && want < 3) continue;
    if (c.mode === 3 || c.mode === 4) {
      chasing++;
      c.life = Math.max(c.life, 60);
    }
  }
  /* Con 3 estrellas, activar inmediatamente la camioneta de la Guardia Republicana en modo agresivo */
  if (want >= 3) {
    for (let i = 0; i < cops.length; i++) {
      const c = cops[i];
      if (!c.isGuardia || c.mode !== 0) continue;
      c.mode = 3;
      c.tgt = P;
      c.life = Math.max(c.life, 85);
      c.searchPhase = ws.spotted ? 'chase' : 'lkp';
      c.searchGoal = null;
      c.lkpTimer = 10.0;
      c.route = null;
      c.routeT = 0;
      chasing++;
      entCtx._say('🚨 ¡La Guardia Republicana entró en persecución!');
    }
  }
  for (let i = 0; i < cops.length && chasing < desired; i++) {
    const c = cops[i];
    if (c.isGuardia && want < 3) continue;
    if (c.mode === 0 && Math.hypot(c.x - fx, c.z - fz) < 220) {
      c.mode = 3;
      c.tgt = P;
      c.life = Math.max(c.life, 65);
      c.searchPhase = ws.spotted ? 'chase' : 'lkp';
      c.searchGoal = null;
      c.lkpTimer = 9.0;
      c.route = null;
      c.routeT = 0;
      chasing++;
    }
  }
  /* Solo spawnear refuerzos alrededor de la última posición conocida cuando hay avistamiento o crimen recién reportado */
  const canSpawn = allowSpawn || ws.spotted || (ws.timeSinceSeen || 0) < 4.5;
  let guard = 0;
  while (canSpawn && chasing < desired && cops.length < 3 && guard++ < 5) {
    const ang = rnd(0, 6.28);
    const dist = rnd(62, 108);
    const nc = spawnCop(fx + Math.cos(ang) * dist, fz + Math.sin(ang) * dist, fx, fz);
    if (nc) {
      if (nc.isGuardia && want < 3) {
        /* Mantener la Guardia Republicana en patrulla tranquila hasta alcanzar 3★ */
        continue;
      }
      nc.mode = 3;
      nc.tgt = P;
      nc.life = nc.isGuardia ? 90 : 75;
      nc.searchPhase = ws.spotted ? 'chase' : 'lkp';
      nc.searchGoal = null;
      nc.lkpTimer = 10.0;
      if (nc.isGuardia && want >= 3) {
        entCtx._say('🚨 ¡La Guardia Republicana entró en persecución!');
      }
      chasing++;
    }
  }
}

export function reportCrime(minStars, points = 1, reason = '') {
  const { G, P, world } = GameState;
  if (G.inside >= 0 || G.busy || GameState.fx.fainting) return;
  entCtx._crimeScore += points;
  let next = Math.max(P.want || 0, minStars);
  if (next < 2 && entCtx._crimeScore >= 3) next = 2;
  if (next < 3 && entCtx._crimeScore >= 6) next = 3;
  next = cl(next, 0, 3);
  const increased = next > (P.want || 0);
  P.want = next;
  P.wantTimer = getWantedEscapeDuration(next);

  /* Registrar el lugar del incidente como última posición conocida; solo queda "visto" si un policía realmente te ve */
  const ws = getPoliceSearchState();
  const seenNow = anyPoliceSeesPlayer();
  ws.active = true;
  ws.x = P.x;
  ws.z = P.z;
  ws.vx = P.veh ? (P.veh.vx || 0) : 0;
  ws.vz = P.veh ? (P.veh.vz || 0) : 0;
  ws.radius = getSearchBaseRadius(next);
  ws.timeSinceSeen = 0;
  ws.spotted = seenNow;
  if (seenNow) ws.wasSpottedOnce = true;

  if (GameState.fx) GameState.fx.wantedEvading = !seenNow;

  /* Redirigir patrullas activas hacia la zona del nuevo aviso/incidente */
  for (let i = 0; i < world.cops.length; i++) {
    const c = world.cops[i];
    if (c.mode === 3) {
      c.searchPhase = seenNow ? 'chase' : 'lkp';
      c.searchGoal = null;
      c.lkpTimer = 9.0;
      c.route = null;
      c.routeT = 0;
    }
  }

  if (increased) {
    entCtx._say('★'.repeat(P.want) + ' ¡La policía te busca!' + (reason ? ' · ' + reason : ''));
  }
  dispatchPoliceForPlayer(true);
}

export function clearWanted(silent = false) {
  const { P, world } = GameState;
  P.want = 0;
  P.wantTimer = 0;
  entCtx._crimeScore = 0;
  if (GameState.fx) GameState.fx.wantedEvading = false;
  const ws = getPoliceSearchState();
  ws.active = false;
  ws.spotted = false;
  ws.timeSinceSeen = 0;
  ws.wasSpottedOnce = false;
  for (let i = 0; i < world.cops.length; i++) {
    const c = world.cops[i];
    c.seesPlayer = false;
    c.searchPhase = null;
    c.searchGoal = null;
    if (c.mode === 3 || c.mode === 4) {
      c.mode = 0;
      c.tgt = null;
      c.route = null;
      c.routeIdx = 0;
      if (c.of) { releaseOfficer(c.of.m); c.of = null; }
    }
  }
  for (let i = looseOfficers.length - 1; i >= 0; i--) {
    const o = looseOfficers[i];
    if (o.chasePlayer) {
      releaseOfficer(o.m);
      looseOfficers.splice(i, 1);
    }
  }
  if (!silent) {
    entCtx._snd('notif');
    entCtx._say('✅ Perdiste a la policía');
  }
}

export function callCops(n) {
  const P = GameState.P;
  if (n === P) {
    reportCrime(Math.max(1, P.want || 1), 1);
    return;
  }
  if (Math.random() > 0.65) return;
  const cops = GameState.world.cops;
  let b = null, bd = 160;
  for (let i = 0; i < cops.length; i++) {
    const c = cops[i];
    if (c.mode === 0) {
      const d = Math.hypot(c.x - n.x, c.z - n.z);
      if (d < bd) { bd = d; b = c; }
    }
  }
  if (!b && cops.length < 3) {
    const nc = spawnCop(n.x + rnd(-80, 80), n.z + rnd(-80, 80));
    if (nc) b = nc;
  }
  if (b) { b.mode = 1; b.tgt = n; b.life += 40; }
}

/* ---------- Conducción realista de patrullas (modelo bicicleta, deriva, suspensión, evasión y anti-atasco) ---------- */
function pickPatrolDest(fromX, fromZ) {
  const routes = GameState.world && GameState.world.mapRoutes;
  if (routes && routes.length) {
    const wb = getWorldBounds(8);
    let fallback = null;
    for (let tries = 0; tries < 24; tries++) {
      const rt = routes[(Math.random() * routes.length) | 0];
      if (!rt || !rt.pts || rt.pts.length < 2 || rt.name === 'subida_cima_fortaleza') continue;
      const maxSeg = rt.closed ? rt.pts.length : rt.pts.length - 1;
      const idx = (Math.random() * maxSeg) | 0;
      const p0 = rt.pts[idx];
      const p1 = rt.pts[(idx + 1) % rt.pts.length];
      const u = rnd(0.15, 0.85);
      const tx = cl(p0[0] + (p1[0] - p0[0]) * u, wb.minX, wb.maxX);
      const tz = cl(p0[1] + (p1[1] - p0[1]) * u, wb.minZ, wb.maxZ);
      if (onSlab(tx, tz) < 0.42) continue;
      const d = Math.hypot(tx - fromX, tz - fromZ);
      if (d > 55 && d < 320) return { x: tx, z: tz };
      if (!fallback && d > 35) fallback = { x: tx, z: tz };
    }
    if (fallback) return fallback;
  }
  for (let tries = 0; tries < 12; tries++) {
    const gx = 1 + ((Math.random() * 6) | 0);
    const gz = 1 + ((Math.random() * 6) | 0);
    const tx = O + gx * P_ + pick([-3.0, 3.0]);
    const tz = O + gz * P_ + pick([-3.0, 3.0]);
    if (tx > 94 && tz > 94) continue;
    if (Math.hypot(tx - fromX, tz - fromZ) > 42) return { x: tx, z: tz };
  }
  return { x: O + 3 * P_ + 3, z: O + 3 * P_ + 3 };
}

function stepPoliceVehiclePhysics(c, targetSteer, throttle, brake, maxV, accelRate, dt) {
  const simDt = Math.min(dt, 0.05);
  const { P, world } = GameState;
  const cr = c.r || 1.9;

  if (c.vx == null) { c.vx = Math.sin(c.a) * (c.v || 0); c.vz = Math.cos(c.a) * (c.v || 0); }
  if (c.steerAngle == null) c.steerAngle = 0;
  if (c.yawVel == null) c.yawVel = 0;
  if (c.roll == null) { c.roll = 0; c.rollVel = 0; c.pitch = 0; c.pitchVel = 0; }

  const fwdX = Math.sin(c.a), fwdZ = Math.cos(c.a);
  const rightX = Math.cos(c.a), rightZ = -Math.sin(c.a);
  let vLong = c.vx * fwdX + c.vz * fwdZ;
  let vLat = c.vx * rightX + c.vz * rightZ;
  const prevLong = vLong;
  const prevLat = vLat;
  const spd = Math.hypot(vLong, vLat);

  /* Dirección progresiva sensible a la velocidad */
  const speedSteerScale = 1 / (1 + spd * 0.028);
  const clampedSteer = cl(targetSteer, -0.58, 0.58) * speedSteerScale;
  const steerK = 1 - Math.exp(-6.2 * simDt);
  c.steerAngle += (clampedSteer - c.steerAngle) * steerK;

  /* Fuerzas longitudinales: motor, freno, resistencia aerodinámica y rodadura */
  let longForce = 0;
  const isBraking = brake > 0.05 || (throttle < -0.1 && vLong > 0.6) || (throttle > 0.1 && vLong < -0.6);
  if (brake > 0.05) {
    if (Math.abs(vLong) > 0.15) longForce -= Math.sign(vLong) * 32.0 * brake;
    else vLong = 0;
  } else if (isBraking) {
    longForce += Math.sign(throttle) * 30.0;
  } else if (Math.abs(throttle) > 0.05) {
    const maxRef = throttle > 0 ? Math.max(4, maxV) : 9.0;
    const speedRatio = cl(Math.abs(vLong) / maxRef, 0, 1);
    const torque = Math.max(0.22, 1.0 - 0.55 * speedRatio * speedRatio);
    longForce += throttle * (throttle > 0 ? accelRate : 12.0) * torque;
  }
  longForce += -0.0064 * vLong * Math.abs(vLong);
  if (Math.abs(vLong) > 0.05) longForce -= Math.sign(vLong) * 0.46;

  vLong += longForce * simDt;
  if (brake > 0.5 && Math.abs(vLong) < 0.25) vLong = 0;
  vLong = cl(vLong, -9.5, Math.max(6, maxV));
  const longAccel = (vLong - prevLong) / Math.max(simDt, 1e-4);

  /* Dinámica de giro Ackermann + auto-alineación */
  const dirSign = vLong >= -0.2 ? 1 : -1;
  const lowSpdBlend = cl(spd / 2.2, 0, 1);
  const ackermannYaw = (vLong / 2.68) * Math.tan(c.steerAngle);
  const slipAngle = spd > 1.2 ? Math.atan2(vLat, Math.abs(vLong) + 0.5) : 0;
  const alignTorque = -slipAngle * 1.9 * dirSign * lowSpdBlend;
  c.yawVel += ((ackermannYaw * lowSpdBlend - c.yawVel) * 5.6 + alignTorque) * simDt;
  c.yawVel = cl(c.yawVel, -3.1, 3.1);
  if (spd < 0.12) c.yawVel *= Math.exp(-12 * simDt);
  c.a += c.yawVel * simDt;

  /* Reproyectar velocidad + adherencia lateral con derrape realista */
  const nFwdX = Math.sin(c.a), nFwdZ = Math.cos(c.a);
  const nRightX = Math.cos(c.a), nRightZ = -Math.sin(c.a);
  const worldVx = vLong * fwdX + vLat * rightX;
  const worldVz = vLong * fwdZ + vLat * rightZ;
  let newLong = worldVx * nFwdX + worldVz * nFwdZ;
  let newLat = worldVx * nRightX + worldVz * nRightZ;

  const absLat = Math.abs(newLat);
  const saturation = 1 / (1 + Math.pow(absLat / 7.8, 1.55));
  const effGrip = 13.8 * (0.36 + 0.64 * saturation);
  const latDecel = Math.min(absLat, effGrip * Math.max(1.0, absLat * 0.35) * simDt);
  newLat -= Math.sign(newLat) * latDecel;
  if (absLat > 2.4) newLong *= Math.exp(-cl((absLat - 2.4) * 0.08, 0, 0.9) * simDt);

  c.vx = newLong * nFwdX + newLat * nRightX;
  c.vz = newLong * nFwdZ + newLat * nRightZ;
  c.v = newLong;

  /* Humo sutil de cubiertas si la patrulla derrapa fuerte en persecución */
  if (absLat > 3.6 && Math.hypot(c.vx, c.vz) > 9.5) {
    c.skidT = (c.skidT || 0) - simDt;
    if (c.skidT <= 0) {
      c.skidT = 0.06;
      const wy = onSlab(c.x, c.z) + 0.16;
      const rx = c.x - nFwdX * 1.35, rz = c.z - nFwdZ * 1.35;
      spawnSparks(rx + nRightX * 0.72, wy, rz + nRightZ * 0.72, 1, 0xc2c9cf);
      spawnSparks(rx - nRightX * 0.72, wy, rz - nRightZ * 0.72, 1, 0xc2c9cf);
    }
  }

  /* Suspensión con resorte-amortiguador (roll en curvas, pitch al acelerar/frenar) */
  const latAccel = (newLat - prevLat) / Math.max(simDt, 1e-4) + c.yawVel * newLong;
  const targetRoll = cl(latAccel * 0.0078, -0.14, 0.14);
  const targetPitch = cl(-longAccel * 0.0024, -0.075, 0.085);
  c.rollVel += ((targetRoll - c.roll) * 32 - c.rollVel * 8.2) * simDt;
  c.roll += c.rollVel * simDt;
  c.pitchVel += ((targetPitch - c.pitch) * 32 - c.pitchVel * 8.2) * simDt;
  c.pitch += c.pitchVel * simDt;

  /* Integración + colisión contra muros con rebote suave */
  const preX = c.x, preZ = c.z;
  c.x += c.vx * simDt;
  c.z += c.vz * simDt;
  const postX = c.x, postZ = c.z;
  let hitWall = false;
  if (hit(c, cr)) {
    hitWall = true;
    const pushX = c.x - postX, pushZ = c.z - postZ;
    const pushL = Math.hypot(pushX, pushZ);
    if (pushL > 1e-5) {
      const nx = pushX / pushL, nz = pushZ / pushL;
      const vn = c.vx * nx + c.vz * nz;
      if (vn < 0) {
        c.vx -= vn * nx * 1.12;
        c.vz -= vn * nz * 1.12;
        c.vx *= 0.72; c.vz *= 0.72;
        const cross = nFwdX * nz - nFwdZ * nx;
        c.yawVel += cross * cl(-vn * 0.12, -1.4, 1.4);
      }
    } else {
      c.x = preX; c.z = preZ;
      c.vx *= 0.25; c.vz *= 0.25;
    }
    c.v = c.vx * nFwdX + c.vz * nFwdZ;
  }

  /* Límites globales del mapa */
  const wbC = getWorldBounds(6);
  const wbV = getWorldBounds(4);
  if (c.x < wbC.minX || c.x > wbC.maxX) { c.x = cl(c.x, wbC.minX, wbC.maxX); c.vx *= -0.2; hitWall = true; }
  if (c.z < wbC.minZ || c.z > wbC.maxZ) { c.z = cl(c.z, wbC.minZ, wbC.maxZ); c.vz *= -0.2; hitWall = true; }

  /* Separación física contra vehículos estacionados (excluyendo P.veh que tiene su choque dedicado) */
  const vehs = world.vehs;
  for (let i = 0; i < vehs.length; i++) {
    const w = vehs[i];
    if (w === P.veh) continue;
    const dx = w.x - c.x, dz = w.z - c.z;
    const d = Math.hypot(dx, dz), minR = cr + w.r;
    if (d < minR && d > 0.01) {
      const nx = dx / d, nz = dz / d;
      const overlap = minR - d;
      c.x -= nx * overlap * 0.55;
      c.z -= nz * overlap * 0.55;
      w.x = cl(w.x + nx * overlap * 0.45, wbV.minX, wbV.maxX);
      w.z = cl(w.z + nz * overlap * 0.45, wbV.minZ, wbV.maxZ);
      hit(w, w.r);
      const relVn = (c.vx - (w.vx || 0)) * nx + (c.vz - (w.vz || 0)) * nz;
      if (relVn > 0) {
        w.vx = (w.vx || 0) + nx * relVn * 0.55;
        w.vz = (w.vz || 0) + nz * relVn * 0.55;
        c.vx -= nx * relVn * 0.65;
        c.vz -= nz * relVn * 0.65;
        c.v = c.vx * nFwdX + c.vz * nFwdZ;
      }
    }
  }

  /* Separación entre patrullas para que no se solapen */
  const cops = world.cops;
  for (let i = 0; i < cops.length; i++) {
    const o = cops[i];
    if (o === c) continue;
    const dx = c.x - o.x, dz = c.z - o.z;
    const d = Math.hypot(dx, dz), minR = cr + (o.r || 1.9);
    if (d < minR && d > 0.01) {
      const nx = dx / d, nz = dz / d;
      const push = (minR - d) * 0.5;
      c.x += nx * push; c.z += nz * push;
      o.x -= nx * push; o.z -= nz * push;
      c.vx *= 0.85; c.vz *= 0.85;
    }
  }
  return hitWall;
}

function computePoliceSteerAndThrottle(c, goalX, goalZ, desiredMaxV, isFinalStop, ignorePlayerVeh, dt) {
  const { P, world } = GameState;
  const fwdX = Math.sin(c.a), fwdZ = Math.cos(c.a);
  const rightX = Math.cos(c.a), rightZ = -Math.sin(c.a);

  /* 1. Maniobra de reversa anti-atasco */
  if ((c.revT || 0) > 0) {
    c.revT -= dt;
    _policeCtrl.steer = c.revSteer || 0.45;
    _policeCtrl.throttle = -0.78;
    _policeCtrl.brake = 0;
    return _policeCtrl;
  }

  const dx = goalX - c.x, dz = goalZ - c.z;
  const dist = Math.hypot(dx, dz);
  const goalAng = Math.atan2(dx, dz);
  const angErr = Math.atan2(Math.sin(goalAng - c.a), Math.cos(goalAng - c.a));

  /* Detectar atasco cuando intenta avanzar pero casi no se mueve */
  const spd = Math.hypot(c.vx || 0, c.vz || 0);
  if (desiredMaxV > 2.5 && dist > 3.5 && spd < 1.35) {
    c.stuckT = (c.stuckT || 0) + dt;
    if (c.stuckT > 0.85) {
      c.stuckT = 0;
      c.revT = 0.9;
      const rL = rayWall(c.x, c.z, Math.sin(c.a + 0.55), Math.cos(c.a + 0.55), 10, 1.0);
      const rR = rayWall(c.x, c.z, Math.sin(c.a - 0.55), Math.cos(c.a - 0.55), 10, 1.0);
      c.revSteer = rL < rR ? -0.52 : 0.52;
      c.routeT = 0;
      _policeCtrl.steer = c.revSteer;
      _policeCtrl.throttle = -0.78;
      _policeCtrl.brake = 0;
      return _policeCtrl;
    }
  } else {
    c.stuckT = Math.max(0, (c.stuckT || 0) - dt * 2.2);
  }

  /* Si el objetivo está justo detrás y cerca, hacer media vuelta con reversa */
  if (!isFinalStop && dist < 18 && Math.abs(angErr) > 2.25 && c.v < 3.5) {
    c.revT = 0.65;
    c.revSteer = angErr > 0 ? -0.52 : 0.52;
    _policeCtrl.steer = c.revSteer;
    _policeCtrl.throttle = -0.72;
    _policeCtrl.brake = 0;
    return _policeCtrl;
  }

  /* 2. Dirección base hacia el objetivo */
  let steer = cl(angErr * 1.5, -0.58, 0.58);
  let targetV = desiredMaxV;

  /* 3. Sensores de evasión de muros (3 rayos frontales) */
  const probeLen = cl(6.5 + Math.abs(c.v || 0) * 0.42, 7.0, 15.0);
  const dC = rayWall(c.x + fwdX * 1.4, c.z + fwdZ * 1.4, fwdX, fwdZ, probeLen, 1.1);
  const aL = c.a + 0.44, aR = c.a - 0.44;
  const dL = rayWall(c.x + fwdX * 1.1, c.z + fwdZ * 1.1, Math.sin(aL), Math.cos(aL), probeLen * 0.85, 1.1);
  const dR = rayWall(c.x + fwdX * 1.1, c.z + fwdZ * 1.1, Math.sin(aR), Math.cos(aR), probeLen * 0.85, 1.1);

  if (dL < probeLen * 0.78 || dR < probeLen * 0.78) {
    const avoidBias = ((dL - dR) / probeLen) * 0.95;
    steer = cl(steer + avoidBias, -0.58, 0.58);
  }
  if (dC < probeLen * 0.65) {
    steer = cl(steer + (dL >= dR ? 0.36 : -0.36), -0.58, 0.58);
    targetV = Math.min(targetV, Math.max(4.0, (dC / probeLen) * desiredMaxV));
  }

  /* 4. Evasión de vehículos estacionados y otras patrullas adelante */
  const avoidCheck = (ox, oz, orad) => {
    const rx = ox - c.x, rz = oz - c.z;
    const fwdDist = rx * fwdX + rz * fwdZ;
    if (fwdDist < 1.0 || fwdDist > 13.5) return;
    const latDist = rx * rightX + rz * rightZ;
    const safeLat = orad + 2.4;
    if (Math.abs(latDist) < safeLat) {
      const urgency = 1 - fwdDist / 13.5;
      const pushDir = latDist >= 0 ? 1 : -1; // rightX positivo -> girar izquierda (+steer)
      steer = cl(steer + pushDir * urgency * 0.68, -0.58, 0.58);
      if (fwdDist < 6.0 && Math.abs(latDist) < orad + 1.1) {
        targetV = Math.min(targetV, 5.0);
      }
    }
  };
  for (let i = 0; i < world.vehs.length; i++) {
    const w = world.vehs[i];
    if (ignorePlayerVeh && w === P.veh) continue;
    avoidCheck(w.x, w.z, w.r || 1.7);
  }
  for (let i = 0; i < world.cops.length; i++) {
    const o = world.cops[i];
    if (o !== c) avoidCheck(o.x, o.z, o.r || 1.9);
  }

  /* 5. Control de velocidad en curvas y frenado al destino */
  const turnFactor = cl(1 - Math.abs(angErr) * 0.52, 0.30, 1.0);
  targetV = Math.min(targetV, desiredMaxV * turnFactor);
  if (isFinalStop && dist < 16) {
    targetV = Math.min(targetV, Math.max(2.6, (dist / 16) * desiredMaxV));
  }

  let throttle = 0, brake = 0;
  if (c.v > targetV + 1.8) {
    brake = cl((c.v - targetV) / 9.0, 0.15, 1.0);
  } else if (c.v < targetV - 0.4) {
    throttle = cl((targetV - c.v) / 6.0 + 0.35, 0.25, 1.0);
  } else {
    throttle = 0.2;
  }
  _policeCtrl.steer = steer;
  _policeCtrl.throttle = throttle;
  _policeCtrl.brake = brake;
  return _policeCtrl;
}

function copTick(c, dt) {
  const { G, P } = GameState;
  const t = c.tgt;

  /* Validar transiciones de modo */
  if (c.mode === 1 && !(t && t.th === 2 && !(t.arr > 0))) { c.mode = 0; c.tgt = null; c.route = null; }
  if (c.mode === 2 && !c.of) { c.mode = 0; c.route = null; }
  if ((c.mode === 3 || c.mode === 4) && (P.want <= 0 || G.inside >= 0 || (c.isGuardia && P.want < 3))) {
    c.mode = 0;
    c.tgt = null;
    c.route = null;
    c.seesPlayer = false;
    c.searchPhase = null;
    c.searchGoal = null;
    if (c.of && c.of.chasePlayer) { releaseOfficer(c.of.m); c.of = null; }
  }
  if (c.mode === 4 && !c.of) { c.mode = P.want > 0 ? 3 : 0; c.route = null; }

  c.cd = Math.max(0, (c.cd || 0) - dt);
  c.routeT = Math.max(0, (c.routeT || 0) - dt);

  let steer = 0, throttle = 0, brake = 0;
  let maxV = 12.0, accelRate = 15.5;

  const wbG = getWorldBounds(10);
  const wbC = getWorldBounds(6);
  const wbV = getWorldBounds(4);
  const ws = getPoliceSearchState();

  if (c.mode === 2 || c.mode === 4) {
    /* Oficial desplegado: frenar suavemente y quedarse estacionado */
    brake = 1.0;
    maxV = 12.0;
  } else if (c.mode === 1 && t) {
    /* Persecución a ladrón NPC */
    maxV = 19;
    accelRate = 18.0;
    const dxT = t.x - c.x, dzT = t.z - c.z;
    const distT = Math.hypot(dxT, dzT);
    const hasLOS = distT < 48 && rayWall(c.x, c.z, dxT / (distT || 1), dzT / (distT || 1), distT, 1.5) >= distT - 1.5;

    let goalX = t.x, goalZ = t.z;
    if (hasLOS) {
      const leadT = cl(distT / 26, 0, 0.85);
      goalX = cl(t.x + (t.vx || 0) * leadT, wbG.minX, wbG.maxX);
      goalZ = cl(t.z + (t.vz || 0) * leadT, wbG.minZ, wbG.maxZ);
    } else {
      if (!c.route || !c.route.length || c.routeT <= 0) {
        c.route = buildStreetRoute(c.x, c.z, t.x, t.z);
        c.routeIdx = 0;
        c.routeT = distT > 120 ? 1.25 : 0.75;
      }
      while (c.routeIdx < c.route.length - 1) {
        const wp = c.route[c.routeIdx];
        if (Math.hypot(wp.x - c.x, wp.z - c.z) < 8.5) c.routeIdx++;
        else break;
      }
      const wp = c.route[c.routeIdx] || { x: t.x, z: t.z };
      goalX = wp.x; goalZ = wp.z;
    }
    const ctrl = computePoliceSteerAndThrottle(c, goalX, goalZ, maxV, false, false, dt);
    steer = ctrl.steer; throttle = ctrl.throttle; brake = ctrl.brake;
  } else if (c.mode === 3 && P.want > 0) {
    /* Modo 3: Solo la Guardia Republicana se pone agresiva con 3★; las patrullas comunes mantienen persecución estándar */
    const agg = isCopAggressive(c, P.want);
    const copsList = GameState.world.cops;
    let chaseRank = 0;
    for (let i = 0; i < copsList.length; i++) {
      if (copsList[i] === c) break;
      if (copsList[i].mode === 3 || copsList[i].mode === 4) chaseRank++;
    }
    let goalX = ws.x, goalZ = ws.z;

    if (ws.spotted) {
      /* Contacto visual activo: perseguir la posición reportada por radio (ws.x, ws.z) */
      c.searchPhase = 'chase';
      c.searchGoal = null;
      maxV = agg ? 32.5 : (P.want >= 2 ? 22.0 : 19.0);
      accelRate = agg ? 26.0 : 17.5;

      const dxT = ws.x - c.x, dzT = ws.z - c.z;
      const distT = Math.hypot(dxT, dzT);

      if (c.seesPlayer) {
        c.route = null;
        const tvx = ws.vx || 0;
        const tvz = ws.vz || 0;
        const tSpd = Math.hypot(tvx, tvz);
        if (P.veh && agg && tSpd > 5.0) {
          /* Solo la Guardia Republicana en 3★ ejecuta intercepción y maniobra PIT agresiva */
          const pFwdX = tvx / tSpd, pFwdZ = tvz / tSpd;
          const pRightX = pFwdZ, pRightZ = -pFwdX;
          if (distT < 28) {
            const relSide = ((c.x - ws.x) * pRightX + (c.z - ws.z) * pRightZ) >= 0 ? 1 : -1;
            const pitLead = cl(distT / 32, 0.08, 0.42);
            goalX = cl(ws.x + tvx * pitLead - pFwdX * 1.3 + pRightX * relSide * 1.05, wbG.minX, wbG.maxX);
            goalZ = cl(ws.z + tvz * pitLead - pFwdZ * 1.3 + pRightZ * relSide * 1.05, wbG.minZ, wbG.maxZ);
            maxV += 2.2;
          } else {
            const cutLead = cl(distT / 20, 0.20, 1.05);
            goalX = cl(ws.x + tvx * cutLead, wbG.minX, wbG.maxX);
            goalZ = cl(ws.z + tvz * cutLead, wbG.minZ, wbG.maxZ);
          }
        } else {
          const leadT = cl(distT / 28, 0, agg ? 0.85 : 0.65);
          goalX = cl(ws.x + tvx * leadT, wbG.minX, wbG.maxX);
          goalZ = cl(ws.z + tvz * leadT, wbG.minZ, wbG.maxZ);
        }
      } else {
        /* Otra patrulla tiene visual y pasa la ubicación por radio: navegar por calles hacia (ws.x, ws.z) */
        if (!c.route || !c.route.length || c.routeT <= 0) {
          c.route = buildStreetRoute(c.x, c.z, ws.x, ws.z);
          c.routeIdx = 0;
          c.routeT = distT > 120 ? 1.3 : 0.8;
        }
        while (c.routeIdx < c.route.length - 1) {
          const wp = c.route[c.routeIdx];
          if (Math.hypot(wp.x - c.x, wp.z - c.z) < 8.5) c.routeIdx++;
          else break;
        }
        const wp = c.route[c.routeIdx] || { x: ws.x, z: ws.z };
        goalX = wp.x; goalZ = wp.z;
      }
    } else {
      /* Sin contacto visual: rastrillar la zona alrededor de la última posición conocida (ws.x, ws.z) */
      maxV = agg ? 19.5 : (P.want >= 2 ? 15.0 : 13.5);
      accelRate = agg ? 18.0 : 15.5;

      if (!c.searchPhase || c.searchPhase === 'chase') {
        c.searchPhase = 'lkp';
        c.lkpTimer = 8.5;
        c.searchGoal = null;
        c.route = null;
      }

      if (c.searchPhase === 'lkp') {
        /* Fase 1: acercarse al último punto visto (con mínima inercia de esquina para la patrulla líder) */
        c.lkpTimer = (c.lkpTimer || 0) - dt;
        if (!c.searchGoal) {
          const spdV = Math.hypot(ws.vx || 0, ws.vz || 0);
          const proj = (chaseRank === 0 && spdV > 3) ? cl(spdV * 0.45, 0, 14) : 0;
          const dirX = spdV > 3 ? (ws.vx / spdV) : 0;
          const dirZ = spdV > 3 ? (ws.vz / spdV) : 0;
          if (chaseRank === 0) {
            c.searchGoal = {
              x: cl(ws.x + dirX * proj, wbG.minX, wbG.maxX),
              z: cl(ws.z + dirZ * proj, wbG.minZ, wbG.maxZ)
            };
          } else {
            /* Las otras patrullas se abren por calles cercanas del perímetro para rodear la zona */
            c.searchGoal = pickSearchPointInZone(ws, c.x, c.z, c);
          }
          c.route = buildStreetRoute(c.x, c.z, c.searchGoal.x, c.searchGoal.z);
          c.routeIdx = 0;
        }
        const dGoal = Math.hypot(c.searchGoal.x - c.x, c.searchGoal.z - c.z);
        if (dGoal < 14 || c.lkpTimer <= 0 || !c.route || c.routeIdx >= c.route.length) {
          c.searchPhase = 'sweep';
          c.searchGoal = pickSearchPointInZone(ws, c.x, c.z, c);
          c.searchTimer = rnd(7.5, 11.5);
          c.route = buildStreetRoute(c.x, c.z, c.searchGoal.x, c.searchGoal.z);
          c.routeIdx = 0;
        }
      } else {
        /* Fase 2: patrullar y recorrer calles dentro de la zona de búsqueda */
        c.searchTimer = (c.searchTimer || 0) - dt;
        if (!c.searchGoal || !c.route || !c.route.length || c.routeIdx >= c.route.length || c.searchTimer <= 0 || Math.hypot(c.searchGoal.x - c.x, c.searchGoal.z - c.z) < 13) {
          c.searchGoal = pickSearchPointInZone(ws, c.x, c.z, c);
          c.searchTimer = rnd(7.5, 11.5);
          c.route = buildStreetRoute(c.x, c.z, c.searchGoal.x, c.searchGoal.z);
          c.routeIdx = 0;
        }
      }

      if (c.route && c.route.length) {
        while (c.routeIdx < c.route.length - 1) {
          const wp = c.route[c.routeIdx];
          if (Math.hypot(wp.x - c.x, wp.z - c.z) < 8.5) c.routeIdx++;
          else break;
        }
        const wp = c.route[c.routeIdx] || c.searchGoal || { x: ws.x, z: ws.z };
        goalX = wp.x; goalZ = wp.z;
      } else if (c.searchGoal) {
        goalX = c.searchGoal.x; goalZ = c.searchGoal.z;
      }
    }

    const ctrl = computePoliceSteerAndThrottle(c, goalX, goalZ, maxV, false, ws.spotted && c.seesPlayer, dt);
    steer = ctrl.steer; throttle = ctrl.throttle; brake = ctrl.brake;
  } else {
    /* Modo 0: Patrullaje natural por toda la red vial de la ciudad */
    maxV = 12.0;
    accelRate = 14.5;
    if (!c.route || !c.route.length || c.routeIdx >= c.route.length) {
      const dest = pickPatrolDest(c.x, c.z);
      c.route = buildStreetRoute(c.x, c.z, dest.x, dest.z);
      c.routeIdx = 0;
    }
    const wp = c.route[c.routeIdx];
    const dWp = Math.hypot(wp.x - c.x, wp.z - c.z);
    if (dWp < 7.5) {
      c.routeIdx++;
      if (c.routeIdx >= c.route.length) {
        const dest = pickPatrolDest(c.x, c.z);
        c.route = buildStreetRoute(c.x, c.z, dest.x, dest.z);
        c.routeIdx = 0;
      }
    }
    const curWp = c.route[c.routeIdx] || wp;
    const ctrl = computePoliceSteerAndThrottle(c, curWp.x, curWp.z, maxV, false, false, dt);
    steer = ctrl.steer; throttle = ctrl.throttle; brake = ctrl.brake;
  }

  stepPoliceVehiclePhysics(c, steer, throttle, brake, maxV, accelRate, dt);

  /* Desplegar oficial a pie contra ladrón o contra jugador buscado (solo si la patrulla realmente te ve) */
  if (c.mode === 1 && t && Math.hypot(t.x - c.x, t.z - c.z) < 24 && Math.abs(c.v) < 10) {
    c.mode = 2;
    const sx = cl(c.x + Math.cos(c.a) * 2.4, wbC.minX, wbC.maxX);
    const sz = cl(c.z - Math.sin(c.a) * 2.4, wbC.minZ, wbC.maxZ);
    c.of = { m: acquireOfficer(), x: sx, z: sz, tgt: t, car: c, t: 0, dn: 0, vx: 0, vz: 0 };
  } else if (c.mode === 3 && P.want > 0 && G.inside < 0 && c.seesPlayer) {
    const dp = Math.hypot(P.x - c.x, P.z - c.z);
    const playerFast = P.veh && Math.hypot(P.veh.vx || 0, P.veh.vz || 0) > 10;
    const deployDist = playerFast ? 13 : (P.veh ? 19 : 24);
    if (dp < deployDist && !c.of && (!playerFast || Math.abs(c.v) < 8)) {
      c.mode = 4;
      const sx = cl(c.x + Math.cos(c.a) * 2.4, wbC.minX, wbC.maxX);
      const sz = cl(c.z - Math.sin(c.a) * 2.4, wbC.minZ, wbC.maxZ);
      const om = acquireOfficer();
      om.rotation.y = Math.atan2(P.x - sx, P.z - sz);
      c.of = {
        m: om, x: sx, z: sz, tgt: P, car: c, t: 0, dn: 0, vx: 0, vz: 0,
        chasePlayer: true, isGuardia: !!c.isGuardia, hitCd: 0.4, shotCd: 0.8, arrestT: 0,
        lastX: P.x, lastZ: P.z, lostT: 0, _seesPlayer: true
      };
    }
  } else if (c.mode === 4 && c.of) {
    /* Si el oficial perdió de vista al jugador o otro móvil lo avistó lejos, vuelve a la patrulla para buscar/perseguir */
    const offLost = (c.of.lostT || 0) > 4.5 && !(c.of.dn > 0);
    const spottedFar = ws.spotted && Math.hypot(ws.x - c.x, ws.z - c.z) > 42 && !(c.of.dn > 0);
    if (offLost || spottedFar) {
      releaseOfficer(c.of.m);
      c.of = null;
      c.mode = 3;
      c.route = null;
      c.searchPhase = ws.spotted ? 'chase' : 'lkp';
      c.searchGoal = null;
      c.lkpTimer = 8.0;
    }
  }

  /* Colisión real entre patrulla y jugador / vehículo del jugador */
  if (G.inside < 0) {
    const cr = c.r || 1.9;
    if (P.veh) {
      const v = P.veh;
      const dx = v.x - c.x, dz = v.z - c.z;
      const d = Math.hypot(dx, dz), minR = cr + v.r;
      if (d < minR && d > 0.01) {
        const nx = dx / d, nz = dz / d;
        const overlap = minR - d;
        v.x = cl(v.x + nx * overlap * 0.55, wbV.minX, wbV.maxX);
        v.z = cl(v.z + nz * overlap * 0.55, wbV.minZ, wbV.maxZ);
        c.x = cl(c.x - nx * overlap * 0.45, wbC.minX, wbC.maxX);
        c.z = cl(c.z - nz * overlap * 0.45, wbC.minZ, wbC.maxZ);
        hit(v, v.r);
        hit(c, cr);
        P.x = v.x; P.z = v.z;
        const preVx = v.vx || 0, preVz = v.vz || 0;
        const preSpd = Math.hypot(preVx, preVz);
        const relVn = (preVx - (c.vx || 0)) * nx + (preVz - (c.vz || 0)) * nz;
        if (relVn < 0) {
          const imp = -relVn;
          v.vx = preVx + nx * imp * 0.72;
          v.vz = preVz + nz * imp * 0.72;
          v.vx *= 0.86; v.vz *= 0.86;
          v.v = v.vx * Math.sin(v.a) + v.vz * Math.cos(v.a);
          /* Efecto PIT: solo la Guardia Republicana en 3★ embiste de forma agresiva el flanco trasero */
          if (c.mode === 3 && isCopAggressive(c, P.want) && imp > 3.5 && !v.bike) {
            const vfX = Math.sin(v.a), vfZ = Math.cos(v.a);
            const relAlong = ((c.x - v.x) * vfX + (c.z - v.z) * vfZ);
            if (relAlong < 0.25) {
              const cross = vfX * nz - vfZ * nx;
              v.yawVel = cl((v.yawVel || 0) + cross * cl(imp * 0.16, 0.40, 2.05), -3.4, 3.4);
            }
          }
          c.vx = (c.vx || 0) - nx * imp * 0.65;
          c.vz = (c.vz || 0) - nz * imp * 0.65;
          c.v = c.vx * Math.sin(c.a) + c.vz * Math.cos(c.a);
          if (imp > 4) {
            GameState.hooks?.onCrash?.(imp);
            GameState.fx.shake = Math.min(1, (GameState.fx.shake || 0) + cl(imp / 24, 0.14, 0.65));
            spawnSparks((v.x + c.x) * 0.5, onSlab(c.x, c.z) + 0.7, (v.z + c.z) * 0.5, 10, 0xffcc44);
            if (imp > 9) reportCrime(2, 2, 'Choque a patrulla');
          }
          if (v.type === 'moto' && !v.bike && preSpd >= 16 && imp >= 12) {
            GameState.hooks?.launchFromMotoCrash?.(v, preVx, preVz, imp, '¡Saliste volando de la moto!');
          } else if ((v.type === 'moto' || v.bike) && (v.wp || 0) > 0.18 && imp > 5.5) {
            GameState.hooks?.launchFromMotoCrash?.(v, preVx, preVz, imp, '¡Chocaste haciendo wheelie!');
          }
        }
      }
    } else {
      const dx = P.x - c.x, dz = P.z - c.z;
      const d = Math.hypot(dx, dz), minR = cr + 0.55;
      if (d < minR && d > 0.01) {
        const nx = dx / d, nz = dz / d;
        P.x = cl(c.x + nx * minR, wbV.minX, wbV.maxX);
        P.z = cl(c.z + nz * minR, wbV.minZ, wbV.maxZ);
        const impSpd = Math.hypot(c.vx || 0, c.vz || 0);
        if (impSpd > 4.2 && !(c._hitPlayerCd > 0)) {
          c._hitPlayerCd = 0.9;
          dmg(cl(impSpd * 0.9, 8, 22));
          ragdollPlayer((c.vx || 0) * 0.95 + nx * 3, cl(impSpd * 0.34, 3.0, 8.8), (c.vz || 0) * 0.95 + nz * 3, 'pelvis', 2.0);
          GameState.hooks?.onCrash?.(impSpd);
        }
      }
    }
    if (c._hitPlayerCd > 0) c._hitPlayerCd -= dt;
  }

  const cy = onSlab(c.x, c.z);
  c._vy = cy;
  c.m.position.set(c.x, cy, c.z);
  c.m.rotation.set(c.pitch || 0, c.a, c.roll || 0);
  const perf = !!GameState.O.perf;
  const distP = Math.hypot(c.x - P.x, c.z - P.z);
  const maxCopD = perf ? 105 : 165;
  const cVis = distP < maxCopD && (distP < 25 || FrustumCull.intersects(c.x, cy + 1.1, c.z, 3.6));
  if (c.m.visible !== cVis) c.m.visible = cVis;
  updateVehicleDetailHook(c, distP, false);
  const wantSh = R.shadowMap.enabled && distP < (GameState.G.q <= 1 ? 26 : 36);
  if (c._sh !== wantSh || c._shRev !== c.m._detailRev) {
    c._sh = wantSh;
    c._shRev = c.m._detailRev;
    setVehicleShadowFlag(c, wantSh);
  }

  updateVehicleWheels(c, dt, distP < 42, false);

  if (c.mode > 0) {
    c.fl += dt;
    const f = ((c.fl * 6) | 0) % 2;
    setPatrolSiren(c.m, true, f);
  } else {
    setPatrolSiren(c.m, false, 0);
  }
  if (c.of) offTick(c.of, dt);
}

/* ---------- Robo de autos policiales (patrullas activas) ---------- */
export function patrolNear(maxDist = 4.8) {
  const { G, P, world } = GameState;
  if (G.inside >= 0 || P.veh || P.passenger) return null;
  let best = null, bestD = maxDist, bestSource = null;

  for (let i = 0; i < world.cops.length; i++) {
    const c = world.cops[i];
    if (Math.hypot(c.vx || 0, c.vz || 0) > 12.5) continue;
    const d = Math.hypot(c.x - P.x, c.z - P.z);
    if (d < bestD) { bestD = d; best = c; bestSource = 'cops'; }
  }
  return best ? { cop: best, source: bestSource, dist: bestD } : null;
}

export function stealPoliceCar(target) {
  if (!target || !target.cop) return null;
  const { P, world } = GameState;
  const c = target.cop;
  const source = target.source;

  if (source === 'cops') {
    const idx = world.cops.indexOf(c);
    if (idx < 0) return null;
    world.cops.splice(idx, 1);

    /* Si ya había un oficial afuera, pasa a looseOfficers para no desaparecer */
    if (c.of) {
      c.of.car = null;
      c.of.tgt = P;
      c.of.chasePlayer = true;
      c.of.hitCd = 0.5;
      c.of.shotCd = 0.9;
      looseOfficers.push(c.of);
      c.of = null;
    } else {
      /* Sacar al policía conductor del patrullero hacia la calle */
      const wbE = getWorldBounds(6);
      const sideX = Math.cos(c.a), sideZ = -Math.sin(c.a);
      const ex = cl(c.x - sideX * 2.3, wbE.minX, wbE.maxX);
      const ez = cl(c.z - sideZ * 2.3, wbE.minZ, wbE.maxZ);
      const om = acquireOfficer();
      om.position.set(ex, onSlab(ex, ez), ez);
      om.rotation.y = Math.atan2(P.x - ex, P.z - ez);
      const ejected = {
        m: om, x: ex, z: ez, tgt: P, car: null, t: 0, dn: 1.4, vx: 0, vz: 0,
        chasePlayer: true, isGuardia: !!c.isGuardia, hitCd: 0.7, shotCd: 1.1, arrestT: 0,
        lastX: P.x, lastZ: P.z, lostT: 0, _seesPlayer: false
      };
      hitOfficer(ejected, -sideX, -sideZ, 4.5);
      looseOfficers.push(ejected);
    }
  }

  /* Convertir el móvil policial en un vehículo manejable dentro de world.vehs */
  const veh = {
    m: c.m,
    x: c.x,
    z: c.z,
    a: c.a,
    v: c.v || 0,
    vx: c.vx || 0,
    vz: c.vz || 0,
    roll: c.roll || 0,
    rollVel: 0,
    pitch: c.pitch || 0,
    pitchVel: 0,
    yawVel: 0,
    steerAngle: 0,
    type: 'patrol',
    r: c.isGuardia ? 2.1 : 1.9,
    isGuardia: !!c.isGuardia,
    model: c.isGuardia ? 'guardia_republicana_camioneta' : undefined,
    stolenPatrol: true,
    _netId: 'sp' + (++_copNetSeq),
    sirenOn: true,
    fl: c.fl || 0
  };
  world.vehs.push(veh);
  if (GameState.hooks?.enterVehicle) {
    GameState.hooks.enterVehicle(veh);
  } else {
    P.veh = veh;
    GameState.hooks?.onDoor?.();
  }
  entCtx._say('🚔 ¡Robaste una patrulla! Tocá H / 🚨 para prender o apagar la sirena');
  reportCrime(2, 3, 'Robo de patrulla');
  return veh;
}

export function crime(dt) {
  const { G, P, SH, input, runtime, world } = GameState;
  P.fx = Math.max(0, P.fx - dt);
  const isAuth = GameState.hooks?.isWorldAuthority ? GameState.hooks.isWorldAuthority() : true;
  if (!isAuth) {
    if (entCtx._sirenWasActive) {
      entCtx._sirenWasActive = false;
      GameState.hooks?.onSiren?.(999, 0, false);
    }
    return;
  }
  if (G.inside >= 0) { runtime.cT = 99; runtime.tT = 99; }
  runtime.tT -= dt;
  runtime.cT -= dt;

  if (runtime.tT <= 0) {
    runtime.tT = rnd(150, 300);
    if (!P.veh && !SH.open && !G.busy && G.inside < 0) {
      const cands = [];
      for (const n of world.npcs) {
        if (!n.th && !n.dn && !(n.arr > 0) && !n._mansionBoss && !n._gianNpc && !n._alexandroNpc && !n._deiongressNpc && !n._portugalNpc) {
          const d = Math.hypot(n.x - P.x, n.z - P.z);
          if (d > 14 && d < 50) cands.push(n);
        }
      }
      if (cands.length) {
        const n = pick(cands);
        n.th = 1;
        setShirtColor(n.m, 0x111111);
      }
    }
  }

  if (runtime.cT <= 0) {
    runtime.cT = rnd(25, 45);
    if (world.cops.length < 2) {
      const a = rnd(0, 6.28), d = rnd(70, 110);
      spawnCop(P.x + Math.cos(a) * d, P.z + Math.sin(a) * d);
    }
  }

  /* Detección visual real (cono + línea de visión) + búsqueda por zona + escape al mantenerse oculto */
  const ws = getPoliceSearchState();
  if (P.want > 0) {
    let seen = false;
    const nowSec = GameState.time?.elapsed || (performance.now() * 0.001);
    if (G.inside < 0) {
      for (let i = 0; i < world.cops.length; i++) {
        const c = world.cops[i];
        /* La Guardia Republicana no persigue ni se pone agresiva hasta 3 estrellas */
        if (c.isGuardia && P.want < 3) {
          c.seesPlayer = false;
          if (c.of) c.of._seesPlayer = false;
          continue;
        }
        const carSees = canCopCarSeePlayer(c, P);
        c.seesPlayer = carSees;
        if (carSees) {
          seen = true;
          /* Si una patrulla que pasaba patrullando te ve mientras estás buscado, se suma a la persecución */
          if (c.mode === 0) {
            c.mode = 3;
            c.tgt = P;
            c.life = Math.max(c.life, 65);
            c.searchPhase = 'chase';
            c.searchGoal = null;
            c.route = null;
            if (c.isGuardia && P.want >= 3) {
              entCtx._say('🚨 ¡La Guardia Republicana entró en persecución!');
            }
          }
        }
        if (c.of) {
          const offSees = canOfficerSeePlayer(c.of, P);
          c.of._seesPlayer = offSees;
          if (offSees) seen = true;
        }
      }
      for (let i = 0; i < looseOfficers.length; i++) {
        const o = looseOfficers[i];
        const offSees = canOfficerSeePlayer(o, P);
        o._seesPlayer = offSees;
        if (offSees) seen = true;
      }
    } else {
      for (let i = 0; i < world.cops.length; i++) {
        world.cops[i].seesPlayer = false;
        if (world.cops[i].of) world.cops[i].of._seesPlayer = false;
      }
      for (let i = 0; i < looseOfficers.length; i++) looseOfficers[i]._seesPlayer = false;
    }

    ws.active = true;
    if (seen) {
      const wasEvadingLong = !ws.spotted && (ws.timeSinceSeen || 0) > 2.2;
      ws.spotted = true;
      ws.wasSpottedOnce = true;
      ws.timeSinceSeen = 0;
      ws.x = P.x;
      ws.z = P.z;
      ws.vx = P.veh ? (P.veh.vx || 0) : 0;
      ws.vz = P.veh ? (P.veh.vz || 0) : 0;
      ws.radius = getSearchBaseRadius(P.want);
      P.wantTimer = getWantedEscapeDuration(P.want);
      if (GameState.fx) GameState.fx.wantedEvading = false;
      if (wasEvadingLong && nowSec - (ws.lastSpotMsgT || -99) > 7) {
        ws.lastSpotMsgT = nowSec;
        entCtx._say('🚨 ¡Te vio la policía!');
      }
      dispatchPoliceForPlayer(true);
    } else {
      const justLostSight = ws.spotted;
      ws.spotted = false;
      ws.timeSinceSeen = (ws.timeSinceSeen || 0) + dt;
      if (justLostSight) {
        /* Al perderte de vista, todas las patrullas pasan a revisar la última zona donde te vieron */
        for (let i = 0; i < world.cops.length; i++) {
          const c = world.cops[i];
          if (c.mode === 3) {
            c.searchPhase = 'lkp';
            c.searchGoal = null;
            c.lkpTimer = 8.5;
            c.route = null;
            c.routeT = 0;
          }
        }
      }
      /* Ampliar suavemente el perímetro de búsqueda con el tiempo */
      const baseR = getSearchBaseRadius(P.want);
      ws.radius = Math.min(baseR + 24, baseR + ws.timeSinceSeen * 1.15);
      if (ws.timeSinceSeen >= 1.8 && ws.wasSpottedOnce && nowSec - (ws.lastEvadeMsgT || -99) > 12) {
        ws.lastEvadeMsgT = nowSec;
        entCtx._say('👀 Perdiste de vista a la policía · te buscan por la zona');
      }
      if (GameState.fx) GameState.fx.wantedEvading = true;
      dispatchPoliceForPlayer(false);

      /* Si salís de la zona de búsqueda el escape avanza más rápido; si te escondés dentro igual podés escapar */
      const distFromLkp = Math.hypot(P.x - ws.x, P.z - ws.z);
      const drainRate = (G.inside >= 0 || distFromLkp > ws.radius + 30) ? 1.55 : 1.0;
      P.wantTimer = (P.wantTimer || getWantedEscapeDuration(P.want)) - dt * drainRate;
      if (P.wantTimer <= 0) {
        clearWanted(false);
      }
    }
  } else {
    P.wantTimer = 0;
    ws.active = false;
    ws.spotted = false;
    ws.timeSinceSeen = 0;
    if (GameState.fx && GameState.fx.wantedEvading) GameState.fx.wantedEvading = false;
    for (let i = 0; i < world.cops.length; i++) {
      world.cops[i].seesPlayer = false;
      if (world.cops[i].of) world.cops[i].of._seesPlayer = false;
    }
  }

  const cops = world.cops;
  let nearestSiren = null;
  let nearestSirenDist = 90;

  for (let i = cops.length - 1; i >= 0; i--) {
    const c = cops[i];
    copTick(c, dt);
    const distToP = Math.hypot(c.x - P.x, c.z - P.z);
    if (c.mode > 0 && distToP < nearestSirenDist) {
      nearestSirenDist = distToP;
      nearestSiren = c;
    }
    c.life -= dt;
    /* Reciclar patrullas lejanas sin hacer respawn encima del jugador mientras se esconde */
    const farPatrol = c.life < 0 && c.mode === 0 && distToP > 130;
    const farStraggler = (c.mode === 3 || c.mode === 4) && distToP > 260 && Math.hypot(c.x - ws.x, c.z - ws.z) > 180 && !ws.spotted;
    if (farPatrol || farStraggler) {
      if (c.of) { releaseOfficer(c.of.m); c.of = null; }
      releasePatrol(c.m);
      cops.splice(i, 1);
    }
  }

  for (let i = looseOfficers.length - 1; i >= 0; i--) {
    const o = looseOfficers[i];
    offTick(o, dt);
    if (o._remove) looseOfficers.splice(i, 1);
  }

  /* Balizas, sirena y reciclaje de patrullas robadas en world.vehs */
  let stolenCount = 0;
  for (let i = world.vehs.length - 1; i >= 0; i--) {
    const w = world.vehs[i];
    if (w.type !== 'patrol') continue;
    stolenCount++;
    if (w.sirenOn) {
      w.fl = (w.fl || 0) + dt;
      const f = ((w.fl * 6) | 0) % 2;
      setPatrolSiren(w.m, true, f);
      const d = Math.hypot(w.x - P.x, w.z - P.z);
      if (d < nearestSirenDist) { nearestSirenDist = d; nearestSiren = w; }
    } else {
      setPatrolSiren(w.m, false, 0);
    }
    if (w.stolenPatrol && w !== P.veh && stolenCount > 4 && Math.hypot(w.x - P.x, w.z - P.z) > 120) {
      releasePatrol(w.m);
      world.vehs.splice(i, 1);
      stolenCount--;
    }
  }

  /* Sirena policial espacial (dist, pan, active) */
  if (nearestSiren && G.inside < 0 && nearestSirenDist < 85) {
    const rx = -Math.cos(input.camYaw);
    const rz = Math.sin(input.camYaw);
    const pan = cl(((nearestSiren.x - P.x) * rx + (nearestSiren.z - P.z) * rz) / Math.max(nearestSirenDist, 1), -1, 1);
    GameState.hooks?.onSiren?.(nearestSirenDist, pan, true);
    entCtx._sirenWasActive = true;
  } else if (entCtx._sirenWasActive) {
    GameState.hooks?.onSiren?.(999, 0, false);
    entCtx._sirenWasActive = false;
  }
}
