/* ===== src/entities/traffic.js — Tráfico NPC: Peugeot con rutas, llamas de escape y BMX de la Explanada ===== */
import { GameState, O, PERSON_SCALE, P_, cl, pick, rnd } from '../state.js';
import { M, UNIT_BOX, markShared, rg } from '../graphics.js';
import { explanadaEastX, onSlab } from '../world.js';
import { ensureVehicleDoors, getVehicleSeatSpec, hit, rayWall } from '../physics.js';
import { animateHumanoid } from '../humanoid.js';
import { spawnSparks } from './fx.js';
import { HONDA_ACTY_SPEC } from './vehicleModels.js';

const _DOOR_UP = new THREE.Vector3(0, 1, 0);
const _doorTmpQ = new THREE.Quaternion();

function sampleDoorTrack(track, t, outQuat) {
  const times = track.times;
  const vals = track.values;
  const n = times.length;
  if (!n) return;
  if (t <= times[0]) {
    outQuat.set(vals[0], vals[1], vals[2], vals[3]);
    return;
  }
  const last = n - 1;
  if (t >= times[last]) {
    const o = last * 4;
    outQuat.set(vals[o], vals[o + 1], vals[o + 2], vals[o + 3]);
    return;
  }
  let lo = 0, hi = last;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (times[mid] <= t) lo = mid;
    else hi = mid;
  }
  const span = times[hi] - times[lo];
  const a = span > 1e-6 ? cl((t - times[lo]) / span, 0, 1) : 0;
  const o0 = lo * 4, o1 = hi * 4;
  outQuat.set(vals[o0], vals[o0 + 1], vals[o0 + 2], vals[o0 + 3]);
  _doorTmpQ.set(vals[o1], vals[o1 + 1], vals[o1 + 2], vals[o1 + 3]);
  outQuat.slerp(_doorTmpQ, a);
}

/* Spec de asiento, puerta y lado del volante para cualquier vehículo de tráfico NPC */
export function getTrafficVehicleSpec(v) {
  if (v && (v.isHondaActy || v.type === 'honda_acty' || v.model === 'honda_acty')) {
    return {
      driverSide: HONDA_ACTY_SPEC.driverSide,
      doorSideKey: HONDA_ACTY_SPEC.doorSideKey,
      seatLocalX: HONDA_ACTY_SPEC.seatLocalX,
      seatLocalY: HONDA_ACTY_SPEC.seatLocalY,
      seatLocalZ: HONDA_ACTY_SPEC.seatLocalZ,
      seatBaseYOff: HONDA_ACTY_SPEC.seatLocalY - 0.58 * HONDA_ACTY_SPEC.driverScale * PERSON_SCALE,
      doorLocalX: HONDA_ACTY_SPEC.doorLocalX,
      doorLocalZ: HONDA_ACTY_SPEC.doorLocalZ,
      driverScale: HONDA_ACTY_SPEC.driverScale,
      outwardAngle: HONDA_ACTY_SPEC.outwardAngle,
      isRightHandDrive: true
    };
  }
  const spec = getVehicleSeatSpec(v);
  const isRhd = spec.lx < -0.1;
  const seatY = spec.baseYOff + 0.58 * spec.baseScale * PERSON_SCALE;
  return {
    driverSide: isRhd ? 'right' : 'left',
    doorSideKey: isRhd ? 'fr' : 'fl',
    seatLocalX: spec.lx,
    seatLocalY: seatY,
    seatLocalZ: spec.lz,
    seatBaseYOff: spec.baseYOff,
    doorLocalX: spec.doorLx,
    doorLocalZ: spec.doorLz,
    driverScale: spec.baseScale,
    outwardAngle: isRhd ? 1.12 : -1.12,
    isRightHandDrive: isRhd
  };
}

function getActiveDoorRig(v) {
  const g = v && v.m;
  if (!g) return null;
  if (g._doorRig && g._glb && g._glb.visible) return g._doorRig;
  if (g._lowDoorRig && g._lowPoly && g._lowPoly.visible) return g._lowDoorRig;
  if (g._doorRig) return g._doorRig;
  if (g._lowDoorRig) return g._lowDoorRig;
  return null;
}

/* Puerta procedural fallback para autos sin pivote Door_FL_Pivot / Door_FR_Pivot en el GLB */
function ensureProceduralDoorPivot(v, side) {
  const g = v && v.m;
  if (!g) return null;
  if (!g.__procDoorRig) g.__procDoorRig = { fl: null, fr: null };
  if (g.__procDoorRig[side]) return g.__procDoorRig[side];

  const isLeft = side === 'fl';
  const sign = isLeft ? 1 : -1;
  const isTruck = v.type === 'truck';
  const isActy = v.type === 'honda_acty' || v.isHondaActy;
  const halfW = isActy ? 0.70 : isTruck ? 1.00 : 0.96;
  const doorLen = isActy ? 0.98 : isTruck ? 1.06 : 1.08;
  const doorH = isActy ? 0.54 : isTruck ? 0.62 : 0.52;
  const hingeY = isActy ? 0.74 : isTruck ? 0.88 : 0.72;
  const hingeZ = isActy ? 1.38 : isTruck ? 0.94 : 0.58;

  /* Intentar copiar color aproximado de la carrocería del vehículo */
  let bodyCol = isActy ? 0x0b0c10 : isTruck ? 0x3b4d5a : 0x263238;
  const bodySrc = g._lowPoly || g;
  if (bodySrc) {
    bodySrc.traverse(o => {
      if (!o.isMesh || !o.material || Array.isArray(o.material)) return;
      if (o.material.transparent || (o.material.userData && o.material.userData.nc)) return;
      if (o.scale && o.scale.y > 0.4 && o.scale.z > 1.8 && o.material.color) {
        bodyCol = o.material.color.getHex();
      }
    });
  }

  const piv = new THREE.Group();
  piv.name = isLeft ? '__ProcDoor_FL_Pivot' : '__ProcDoor_FR_Pivot';
  piv.position.set(sign * (halfW + 0.02), hingeY, hingeZ);

  const panel = new THREE.Mesh(UNIT_BOX, M(bodyCol));
  panel.scale.set(0.06, doorH, doorLen);
  panel.position.set(0, 0, -doorLen * 0.5);
  panel.castShadow = true;
  piv.add(panel);

  const windowMat = markShared(new THREE.MeshPhongMaterial({
    color: 0x0d1b26, specular: 0x8fb8d8, shininess: 110,
    transparent: true, opacity: 0.44, depthWrite: false, side: THREE.DoubleSide
  }));
  const glass = new THREE.Mesh(UNIT_BOX, windowMat);
  glass.scale.set(0.035, doorH * 0.72, doorLen * 0.82);
  glass.position.set(0, doorH * 0.82, -doorLen * 0.52);
  piv.add(glass);

  const handle = new THREE.Mesh(UNIT_BOX, M(0xd8dce2));
  handle.scale.set(0.08, 0.04, 0.14);
  handle.position.set(sign * 0.02, doorH * 0.24, -doorLen * 0.78);
  piv.add(handle);

  piv.visible = false;
  g.add(piv);
  g.__procDoorRig[side] = piv;
  return piv;
}

/* API unificada en vehículos NPC para @carjack (puertas, conductor, lado, pausa de IA y liberación) */
export function attachCarjackApi(v, customSpec = null) {
  if (!v) return v;
  const spec = customSpec || getTrafficVehicleSpec(v);
  v.driverSide = spec.driverSide;
  v.doorSideKey = spec.doorSideKey;
  v.seatLocalX = spec.seatLocalX;
  v.seatLocalY = spec.seatLocalY;
  v.seatLocalZ = spec.seatLocalZ;
  v.doorLocalX = spec.doorLocalX;
  v.doorLocalZ = spec.doorLocalZ;
  v.driverScale = spec.driverScale;
  v.doorOpenT = v.doorOpenT || 0;
  v.doorOpenAngle = v.doorOpenAngle || 0;
  if (v._hijackPaused == null) v._hijackPaused = false;

  /* Sincronizar v.driverNpc y v.driverMesh en una sola referencia */
  if (!Object.prototype.hasOwnProperty.call(v, '_driverNpc')) {
    const initial = v.driverNpc || v.driverMesh || null;
    v._driverNpc = initial;
    Object.defineProperty(v, 'driverNpc', {
      configurable: true,
      enumerable: true,
      get() { return v._driverNpc; },
      set(val) { v._driverNpc = val || null; }
    });
    Object.defineProperty(v, 'driverMesh', {
      configurable: true,
      enumerable: true,
      get() { return v._driverNpc; },
      set(val) { v._driverNpc = val || null; }
    });
  }

  /* v.doorPivot apunta dinámicamente al pivote real del GLB (o low-poly / procedural fallback) */
  if (!Object.getOwnPropertyDescriptor(v, 'doorPivot')?.get) {
    Object.defineProperty(v, 'doorPivot', {
      configurable: true,
      enumerable: true,
      get() {
        const s = v.doorSideKey || 'fl';
        const rig = getActiveDoorRig(v);
        if (rig && rig.pivots && rig.pivots[s]) return rig.pivots[s];
        if (v.m && v.m.__procDoorRig && v.m.__procDoorRig[s]) return v.m.__procDoorRig[s];
        return null;
      }
    });
  }

  v.setDoorOpen = (t, side = null) => {
    const amt = cl(Number(t) || 0, 0, 1);
    const s = (side === 'fl' || side === 'fr') ? side : (v.doorSideKey || 'fl');
    const outAng = s === 'fr' ? Math.abs(spec.outwardAngle || 1.12) : -Math.abs(spec.outwardAngle || 1.12);
    const angle = outAng * amt;

    const doors = ensureVehicleDoors(v);
    if (doors && doors[s]) {
      const d = doors[s];
      d.open = amt;
      d.target = amt >= 0.5 ? 1 : 0;
      d.mode = 'idle';
      d.t = amt * (d.dur || 0.43);
      d.sfxTimer = -1;
    }

    const rig = getActiveDoorRig(v);
    const glbPiv = rig && rig.pivots ? rig.pivots[s] : null;
    if (glbPiv) {
      /* Ocultar fallback procedural si el GLB real ya está activo */
      if (v.m && v.m.__procDoorRig && v.m.__procDoorRig[s]) {
        v.m.__procDoorRig[s].visible = false;
      }
      const tr = rig.tracks && rig.tracks[s] ? rig.tracks[s].open : null;
      if (tr) {
        sampleDoorTrack(tr, amt * tr.duration, glbPiv.quaternion);
      } else {
        glbPiv.quaternion.setFromAxisAngle(_DOOR_UP, angle);
      }
    } else if (amt > 0.001 || (v.m && v.m.__procDoorRig && v.m.__procDoorRig[s])) {
      const procPiv = ensureProceduralDoorPivot(v, s);
      if (procPiv) {
        procPiv.visible = amt > 0.005;
        procPiv.quaternion.setFromAxisAngle(_DOOR_UP, angle);
      }
    }

    if (s === (v.doorSideKey || 'fl')) {
      v.doorOpenT = amt;
      v.doorOpenAngle = angle;
    }
    return angle;
  };

  v.getDoorOpen = (side = null) => {
    const s = (side === 'fl' || side === 'fr') ? side : (v.doorSideKey || 'fl');
    if (v.doors && v.doors[s]) return v.doors[s].open || 0;
    return s === (v.doorSideKey || 'fl') ? (v.doorOpenT || 0) : 0;
  };

  v.setAiPaused = (paused) => {
    v._hijackPaused = !!paused;
    if (paused) {
      v._sprintMode = false;
      v._revBoost = 0;
      if (v._ai) {
        v._ai.revPopsLeft = 0;
        v._ai.revHoldT = 0;
        v._ai.revT = 0;
      }
    }
  };

  v.releaseDriver = () => {
    const released = v._driverNpc || null;
    v._driverNpc = null;
    v.npcDriven = false;
    v._hijackPaused = false;
    v._sprintMode = false;
    v._revBoost = 0;
    v._wasHijacked = true;
    if (v._exFlame) {
      v._exFlame.t = 0;
      v._exFlame.grp.visible = false;
    }
    return released;
  };

  if (v.m) {
    v.m._onDoorRigAttached = () => {
      const amt = v.doorOpenT || 0;
      if (amt > 0.001) v.setDoorOpen(amt, v.doorSideKey);
    };
  }

  return v;
}

/* ---------- Peugeot deportivo de NPC: recorre todo el mapa por la red vial con música propia ---------- */
let _npcPeuRoutes = null;
function getNpcPeuRoutes() {
  if (_npcPeuRoutes && _npcPeuRoutes.length) return _npcPeuRoutes;
  const routes = GameState.world.mapRoutes || [];
  _npcPeuRoutes = routes.filter(r => r && r.pts && r.pts.length >= 2 && r.name !== 'subida_cima_fortaleza');
  return _npcPeuRoutes;
}

function getRouteLanePoint(rt, ptIdx, dir) {
  const pts = rt.pts;
  const len = pts.length;
  const i0 = ((ptIdx % len) + len) % len;
  let i1 = i0 + dir;
  if (rt.closed) {
    i1 = ((i1 % len) + len) % len;
  } else {
    i1 = cl(i1, 0, len - 1);
    if (i1 === i0 && len >= 2) i1 = i0 === 0 ? 1 : len - 2;
  }
  const p0 = pts[i0], p1 = pts[i1];
  let dx = p1[0] - p0[0], dz = p1[1] - p0[1];
  if (!rt.closed && i1 < i0 && dir > 0) { dx = -dx; dz = -dz; }
  if (!rt.closed && i1 > i0 && dir < 0) { dx = -dx; dz = -dz; }
  const d = Math.hypot(dx, dz) || 1;
  const tx = dx / d, tz = dz / d;
  const laneOff = Math.min(2.4, (rt.width || 10.6) * 0.22);
  return {
    x: p0[0] - tz * laneOff,
    z: p0[1] + tx * laneOff,
    tx, tz
  };
}

/* ---------- Efecto visual de llama de rally en el escape del Peugeot ---------- */
let _exFlameOuterGeo = null, _exFlameInnerGeo = null;
let _exFlameOuterMat = null, _exFlameInnerMat = null, _exFlameGlowMat = null;

function ensureExhaustFlameAssets() {
  if (_exFlameOuterGeo) return;
  /* Cono apuntando hacia -Z (atrás del auto) con base en z=0 */
  _exFlameOuterGeo = markShared(new THREE.ConeGeometry(0.15, 0.92, 8, 1, true).rotateX(-Math.PI / 2).translate(0, 0, -0.46));
  _exFlameInnerGeo = markShared(new THREE.ConeGeometry(0.085, 0.56, 7, 1, true).rotateX(-Math.PI / 2).translate(0, 0, -0.28));
  _exFlameOuterMat = markShared(new THREE.MeshBasicMaterial({
    color: 0xff6d00, transparent: true, opacity: 0.92, depthWrite: false,
    side: THREE.DoubleSide, blending: THREE.AdditiveBlending
  }));
  _exFlameInnerMat = markShared(new THREE.MeshBasicMaterial({
    color: 0x60d8ff, transparent: true, opacity: 0.95, depthWrite: false,
    side: THREE.DoubleSide, blending: THREE.AdditiveBlending
  }));
  const glowTex = markShared(rg('rgba(255,190,85,1)', 'rgba(255,70,0,0)'));
  _exFlameGlowMat = markShared(new THREE.SpriteMaterial({
    map: glowTex, color: 0xff9830, transparent: true, opacity: 0.95,
    depthWrite: false, blending: THREE.AdditiveBlending
  }));
}

export function attachExhaustFlame(v) {
  ensureExhaustFlameAssets();
  const grp = new THREE.Group();
  grp.position.set(0.44, 0.34, -2.06);
  const outer = new THREE.Mesh(_exFlameOuterGeo, _exFlameOuterMat);
  const inner = new THREE.Mesh(_exFlameInnerGeo, _exFlameInnerMat);
  const glow = new THREE.Sprite(_exFlameGlowMat);
  glow.scale.set(0.85, 0.85, 1);
  glow.position.set(0, 0, -0.14);
  grp.add(outer, inner, glow);
  grp.visible = false;
  v.m.add(grp);
  v._exFlame = { grp, outer, inner, glow, t: 0, dur: 0.14, len: 1, rad: 1 };
}

function triggerExhaustFlame(v) {
  if (!v) return;
  const { P, input } = GameState;
  const fl = v._exFlame;
  if (fl) {
    fl.dur = rnd(0.11, 0.16);
    fl.t = fl.dur;
    fl.len = rnd(0.8, 1.4);
    fl.rad = rnd(0.85, 1.28);
    fl.grp.visible = true;
    fl.grp.scale.set(fl.rad, fl.rad, fl.len);
  }
  const fwdX = Math.sin(v.a), fwdZ = Math.cos(v.a);
  const rightX = Math.cos(v.a), rightZ = -Math.sin(v.a);
  const exX = v.x - fwdX * 2.18 + rightX * 0.44;
  const exZ = v.z - fwdZ * 2.18 + rightZ * 0.44;
  const exY = onSlab(v.x, v.z) + 0.36;
  const dx = exX - P.x, dz = exZ - P.z;
  const dist = Math.hypot(dx, dz);
  if (dist < 75) {
    spawnSparks(exX, exY, exZ, 6, 0xffaa22);
    spawnSparks(exX, exY, exZ, 3, 0x64d8ff);
  }
  const rx = -Math.cos(input.camYaw), rz = Math.sin(input.camYaw);
  const pan = cl((dx * rx + dz * rz) / Math.max(8, dist), -1, 1);
  GameState.hooks?.onBackfire?.(dist, pan);
}

function updateExhaustFlame(v, dt) {
  const fl = v && v._exFlame;
  if (!fl || !fl.grp.visible) return;
  fl.t -= dt;
  if (fl.t <= 0) {
    fl.t = 0;
    fl.grp.visible = false;
    return;
  }
  const k = cl(fl.t / Math.max(0.01, fl.dur), 0, 1);
  const flick = 0.85 + Math.random() * 0.3;
  fl.grp.scale.set(fl.rad * (0.55 + 0.45 * k) * flick, fl.rad * (0.55 + 0.45 * k) * flick, fl.len * (0.35 + 0.65 * k) * flick);
  fl.glow.scale.setScalar(0.55 + 0.75 * k * flick);
}

function pickNpcSpeedMode(prevMode, calm = false) {
  if (calm) {
    const next = prevMode === 'slow' ? 'cruise' : (Math.random() < 0.32 ? 'slow' : 'cruise');
    if (next === 'slow') return { mode: 'slow', dur: rnd(4.5, 8.0), spd: rnd(4.8, 6.2) };
    return { mode: 'cruise', dur: rnd(7.0, 12.0), spd: rnd(7.8, 11.2) };
  }
  let next;
  if (prevMode === 'sprint') {
    next = Math.random() < 0.55 ? 'slow' : 'cruise';
  } else if (prevMode === 'slow') {
    next = Math.random() < 0.58 ? 'sprint' : 'cruise';
  } else {
    next = Math.random() < 0.45 ? 'slow' : 'sprint';
  }
  if (next === 'slow') return { mode: 'slow', dur: rnd(5.5, 10.0), spd: rnd(5.6, 7.0) };
  if (next === 'sprint') return { mode: 'sprint', dur: rnd(5.5, 10.5), spd: rnd(29.0, 34.5) };
  return { mode: 'cruise', dur: rnd(5.5, 9.5), spd: rnd(13.0, 15.5) };
}

export function initNpcPeugeotAI(v, opts = null) {
  const calm = !!(opts && opts.calm);
  const routes = getNpcPeuRoutes();
  if (!routes.length) {
    v._ai = null;
    return;
  }
  let bestRi = 0, bestPi = 0, bestD2 = 1e12;
  for (let ri = 0; ri < routes.length; ri++) {
    const pts = routes[ri].pts;
    for (let pi = 0; pi < pts.length; pi++) {
      const dx = pts[pi][0] - v.x, dz = pts[pi][1] - v.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestD2) { bestD2 = d2; bestRi = ri; bestPi = pi; }
    }
  }
  const rt = routes[bestRi];
  /* Elegir dirección que coincida mejor con el rumbo inicial v.a */
  const fX = Math.sin(v.a || 0), fZ = Math.cos(v.a || 0);
  let dir = 1;
  if (!rt.closed && bestPi >= rt.pts.length - 1) {
    dir = -1;
  } else if (rt.pts.length >= 2) {
    const lpF = getRouteLanePoint(rt, bestPi, 1);
    const lpB = getRouteLanePoint(rt, bestPi, -1);
    const dotF = lpF.tx * fX + lpF.tz * fZ;
    const dotB = lpB.tx * fX + lpB.tz * fZ;
    if (dotB > dotF && (rt.closed || bestPi > 0)) dir = -1;
  }
  const visited = new Float64Array(routes.length);
  visited[bestRi] = 1;
  v._revBoost = 0;
  v._sprintMode = false;
  v._calmTraffic = calm;
  v._ai = {
    routeIdx: bestRi,
    ptIdx: bestPi,
    dir,
    calm,
    visited,
    visitClock: 1,
    turnCd: calm ? rnd(3.0, 6.0) : 2.0,
    stuckT: 0,
    hardStuckT: 0,
    revT: 0,
    revSteer: 0.48,
    speedMode: calm ? 'cruise' : 'slow',
    modeT: calm ? rnd(6.0, 11.0) : rnd(5.0, 8.0),
    modeTargetV: calm ? rnd(6.8, 9.2) : rnd(5.8, 6.8),
    revCheckT: rnd(1.0, 2.2),
    revPopsLeft: 0,
    revPopT: 0,
    revHoldT: 0,
    skidT: 0
  };
}

function pickConnectingRoute(routes, curRi, px, pz, curFwdX, curFwdZ, maxDist, visited, allowUTurn) {
  let best = null;
  let bestScore = -1e9;
  const maxD2 = maxDist * maxDist;
  for (let ri = 0; ri < routes.length; ri++) {
    if (ri === curRi) continue;
    const rt = routes[ri];
    const pts = rt.pts;
    const len = pts.length;
    let nearPi = -1, nearD2 = maxD2;
    for (let pi = 0; pi < len; pi++) {
      const dx = pts[pi][0] - px, dz = pts[pi][1] - pz;
      const d2 = dx * dx + dz * dz;
      if (d2 < nearD2) { nearD2 = d2; nearPi = pi; }
    }
    if (nearPi < 0) continue;
    const dirs = [];
    if (rt.closed) {
      dirs.push(1, -1);
    } else {
      if (nearPi < len - 2) dirs.push(1);
      if (nearPi > 1) dirs.push(-1);
      if (!dirs.length) dirs.push(nearPi === 0 ? 1 : -1);
    }
    for (const d of dirs) {
      const lp = getRouteLanePoint(rt, nearPi, d);
      const dot = lp.tx * curFwdX + lp.tz * curFwdZ;
      if (!allowUTurn && dot < -0.45) continue;
      /* Preferir rutas menos visitadas recientemente para recorrer TODO el mapa sin quedarse en una zona */
      const recency = visited[ri] || 0;
      const score = -recency * 4.5 + dot * 1.3 + Math.random() * 2.0 - Math.sqrt(nearD2) * 0.08;
      if (score > bestScore) {
        bestScore = score;
        best = { routeIdx: ri, ptIdx: nearPi, dir: d };
      }
    }
  }
  return best;
}

export function pickRandomNpcPeugeotSpawn() {
  const routes = getNpcPeuRoutes();
  const spawnRefX = O + 4 * P_, spawnRefZ = O + 3 * P_;
  if (!routes.length) {
    return { x: -120, z: -53, a: Math.PI / 2 };
  }
  for (let tries = 0; tries < 24; tries++) {
    const rt = pick(routes);
    if (!rt || !rt.pts || rt.pts.length < 2) continue;
    const len = rt.pts.length;
    const pi = (Math.random() * len) | 0;
    let dir = Math.random() < 0.5 ? 1 : -1;
    if (!rt.closed) {
      if (pi === 0) dir = 1;
      else if (pi >= len - 1) dir = -1;
    }
    const lp = getRouteLanePoint(rt, pi, dir);
    if (tries < 18 && Math.hypot(lp.x - spawnRefX, lp.z - spawnRefZ) < 75) continue;
    return { x: lp.x, z: lp.z, a: Math.atan2(lp.tx, lp.tz) };
  }
  const rt = routes[0];
  const lp = getRouteLanePoint(rt, 0, 1);
  return { x: lp.x, z: lp.z, a: Math.atan2(lp.tx, lp.tz) };
}

/* Busca un punto de ruta cerca del spawn del jugador para que el Honda Acty aparezca circulando enseguida */
export function pickNearPlayerTrafficSpawn(minDist = 12, maxDist = 36) {
  const routes = getNpcPeuRoutes();
  const refX = O + 4 * P_ + 6;
  const refZ = O + 3 * P_ + 10;
  if (!routes.length) {
    return { x: O + 4 * P_ - 3, z: O + 3 * P_ + 6, a: Math.PI / 2 };
  }
  let best = null;
  let bestScore = 1e12;
  for (let ri = 0; ri < routes.length; ri++) {
    const rt = routes[ri];
    const pts = rt.pts;
    for (let pi = 0; pi < pts.length; pi++) {
      const dirs = rt.closed ? [1, -1] : (pi === 0 ? [1] : pi >= pts.length - 1 ? [-1] : [1, -1]);
      for (const d of dirs) {
        const lp = getRouteLanePoint(rt, pi, d);
        const dist = Math.hypot(lp.x - refX, lp.z - refZ);
        if (dist < minDist || dist > maxDist) continue;
        /* Preferir que circule hacia adelante frente al spawn del jugador (+Z) */
        const score = Math.abs(dist - 19) + (lp.z < refZ - 14 ? 8 : 0);
        if (score < bestScore) {
          bestScore = score;
          best = { x: lp.x, z: lp.z, a: Math.atan2(lp.tx, lp.tz) };
        }
      }
    }
  }
  if (best) return best;
  /* Fallback: avenida principal junto al spawn del jugador */
  return { x: O + 4 * P_ + 3, z: O + 3 * P_ + 2, a: Math.PI / 2 };
}

export function resetNpcPeugeot(v) {
  if (!v) return;
  const pose = pickRandomNpcPeugeotSpawn();
  v.x = pose.x;
  v.z = pose.z;
  v.a = pose.a;
  v.v = 0; v.vx = 0; v.vz = 0;
  v.roll = 0; v.rollVel = 0;
  v.pitch = 0; v.pitchVel = 0;
  v.yawVel = 0; v.steerAngle = 0;
  v.airborne = false; v.vy = 0;
  v._placed = false;
  v._revBoost = 0;
  v._sprintMode = false;
  v._hijackPaused = false;
  if (typeof v.setDoorOpen === 'function') v.setDoorOpen(0, v.doorSideKey);
  if (v._exFlame) { v._exFlame.t = 0; v._exFlame.grp.visible = false; }
  initNpcPeugeotAI(v, { calm: !!v._calmTraffic });
}

export function stepNpcPeugeot(v, dt) {
  if (!v || !v.npcDriven) return;
  const simDt = Math.min(dt, 0.05);

  /* Si @carjack pausó la IA del auto, frenar suave hasta detenerse por completo */
  if (v._hijackPaused) {
    v._sprintMode = false;
    v._revBoost = 0;
    updateExhaustFlame(v, simDt);
    const vx = v.vx || 0, vz = v.vz || 0;
    const spd = Math.hypot(vx, vz);
    if (spd > 0.12) {
      const decel = Math.min(spd, 28.0 * simDt);
      const scale = (spd - decel) / spd;
      v.vx = vx * scale;
      v.vz = vz * scale;
      const fx = Math.sin(v.a), fz = Math.cos(v.a);
      v.v = v.vx * fx + v.vz * fz;
      v.x += v.vx * simDt;
      v.z += v.vz * simDt;
      hit(v, v.r || 1.7);
      v.pitch = cl((v.pitch || 0) + (0.045 - (v.pitch || 0)) * (1 - Math.exp(-10 * simDt)), -0.07, 0.08);
    } else {
      v.vx = 0; v.vz = 0; v.v = 0; v.yawVel = 0;
      v.pitch = (v.pitch || 0) * Math.exp(-10 * simDt);
    }
    v.roll = (v.roll || 0) * Math.exp(-10 * simDt);
    v.steerAngle = (v.steerAngle || 0) * Math.exp(-6 * simDt);
    const drv = v.driverNpc || v.driverMesh;
    if (drv && drv.parent === v.m && v.m.visible) {
      animateHumanoid(drv, 'sit_car', { steer: v.steerAngle || 0 }, simDt);
    }
    return;
  }

  const routes = getNpcPeuRoutes();
  if (!routes.length) return;
  if (!v._ai) initNpcPeugeotAI(v, { calm: !!v._calmTraffic });
  const ai = v._ai;
  if (!ai) return;
  const calm = !!ai.calm;

  const { P, world } = GameState;
  ai.turnCd = Math.max(0, ai.turnCd - simDt);

  let rt = routes[ai.routeIdx];
  if (!rt || !rt.pts || rt.pts.length < 2) {
    initNpcPeugeotAI(v, { calm });
    return;
  }

  /* Avanzar waypoints a lo largo de la ruta actual y cambiar en intersecciones */
  for (let steps = 0; steps < 4; steps++) {
    const wpNow = getRouteLanePoint(rt, ai.ptIdx, ai.dir);
    if (Math.hypot(wpNow.x - v.x, wpNow.z - v.z) >= 8.5) break;

    ai.ptIdx += ai.dir;
    const len = rt.pts.length;
    const fwdX = Math.sin(v.a), fwdZ = Math.cos(v.a);

    const commitStraightRun = (forceSprintProb = 0.65) => {
      if (calm) {
        ai.turnCd = rnd(4.5, 9.5);
        ai.speedMode = 'cruise';
        ai.modeT = rnd(6.5, 11.5);
        ai.modeTargetV = rnd(7.2, 10.6);
        return;
      }
      /* A veces seguir varias cuadras seguidas sin doblar e ir a tope */
      if (Math.random() < forceSprintProb) {
        ai.turnCd = rnd(7.5, 14.5);
        ai.speedMode = 'sprint';
        ai.modeT = rnd(6.0, 11.0);
        ai.modeTargetV = rnd(30.0, 35.0);
        ai.revPopsLeft = 0;
        ai.revHoldT = 0;
        v._revBoost = 0;
      } else {
        ai.turnCd = rnd(4.2, 7.0);
      }
    };

    if (rt.closed) {
      ai.ptIdx = ((ai.ptIdx % len) + len) % len;
      if (ai.turnCd <= 0) {
        const curPt = rt.pts[ai.ptIdx];
        const nextRt = pickConnectingRoute(routes, ai.routeIdx, curPt[0], curPt[1], fwdX, fwdZ, 8.5, ai.visited, false);
        if (nextRt && Math.random() < 0.72) {
          ai.routeIdx = nextRt.routeIdx;
          ai.ptIdx = nextRt.ptIdx;
          ai.dir = nextRt.dir;
          ai.visitClock += 1;
          ai.visited[ai.routeIdx] = ai.visitClock;
          rt = routes[ai.routeIdx];
          commitStraightRun(0.65);
        }
      }
    } else if (ai.ptIdx < 0 || ai.ptIdx >= len) {
      const endIdx = ai.ptIdx < 0 ? 0 : len - 1;
      const endPt = rt.pts[endIdx];
      const nextRt = pickConnectingRoute(routes, ai.routeIdx, endPt[0], endPt[1], fwdX, fwdZ, 18.0, ai.visited, true);
      if (nextRt) {
        ai.routeIdx = nextRt.routeIdx;
        ai.ptIdx = nextRt.ptIdx;
        ai.dir = nextRt.dir;
        ai.visitClock += 1;
        ai.visited[ai.routeIdx] = ai.visitClock;
        rt = routes[ai.routeIdx];
        commitStraightRun(0.62);
      } else {
        ai.dir = -ai.dir;
        ai.ptIdx = cl(endIdx + ai.dir, 0, len - 1);
        ai.turnCd = 3.5;
      }
    } else if (ai.turnCd <= 0) {
      const curPt = rt.pts[ai.ptIdx];
      const nextRt = pickConnectingRoute(routes, ai.routeIdx, curPt[0], curPt[1], fwdX, fwdZ, 7.5, ai.visited, false);
      if (nextRt && Math.random() < 0.34) {
        ai.routeIdx = nextRt.routeIdx;
        ai.ptIdx = nextRt.ptIdx;
        ai.dir = nextRt.dir;
        ai.visitClock += 1;
        ai.visited[ai.routeIdx] = ai.visitClock;
        rt = routes[ai.routeIdx];
        commitStraightRun(0.68);
      } else if (nextRt) {
        /* Decidió seguir derecho varias cuadras más: acelerar a tope */
        commitStraightRun(0.75);
      }
    }
  }

  /* Punto de mira adelantado (lookahead) para curvas suaves */
  const len = rt.pts.length;
  let lookIdx = ai.ptIdx + ai.dir;
  if (rt.closed) lookIdx = ((lookIdx % len) + len) % len;
  else lookIdx = cl(lookIdx, 0, len - 1);
  const goal = getRouteLanePoint(rt, lookIdx, ai.dir);

  const distP = Math.hypot(v.x - P.x, v.z - P.z);

  /* Variación de velocidad: lento (~20-25 km/h), crucero (~45-52 km/h) y acelerón enfermo (~95-115 km/h) */
  ai.modeT -= simDt;
  if (ai.modeT <= 0) {
    const nxt = pickNpcSpeedMode(ai.speedMode, calm);
    ai.speedMode = nxt.mode;
    ai.modeT = nxt.dur;
    ai.modeTargetV = nxt.spd;
    if (calm || ai.speedMode !== 'slow') {
      ai.revPopsLeft = 0;
      ai.revPopT = 0;
      ai.revHoldT = 0;
      v._revBoost = 0;
    } else {
      ai.revCheckT = rnd(1.0, 2.2);
    }
  }
  const isSprint = !calm && ai.speedMode === 'sprint';
  const isSlow = !calm && ai.speedMode === 'slow';
  v._sprintMode = isSprint;

  /* Embrague + aceleradas al corte con llama y mini explosión cuando va lento */
  if (isSlow && ai.revT <= 0 && distP < 95) {
    if (ai.revPopsLeft > 0) {
      ai.revPopT -= simDt;
      v._revBoost = 30 + 8 * Math.abs(Math.sin(ai.revPopT * 26));
      if (ai.revPopT <= 0) {
        triggerExhaustFlame(v);
        ai.revPopsLeft--;
        if (ai.revPopsLeft > 0) {
          ai.revPopT = rnd(0.20, 0.34);
        } else {
          ai.revHoldT = 0.28;
          ai.revCheckT = rnd(2.2, 4.2);
        }
      }
    } else {
      if (ai.revHoldT > 0) {
        ai.revHoldT = Math.max(0, ai.revHoldT - simDt);
        v._revBoost = 24 * (ai.revHoldT / 0.28);
      } else {
        v._revBoost = 0;
      }
      ai.revCheckT -= simDt;
      if (ai.revCheckT <= 0) {
        ai.revCheckT = rnd(1.8, 3.2);
        if (Math.random() < 0.48) {
          ai.revPopsLeft = 2 + ((Math.random() * 3) | 0);
          ai.revPopT = rnd(0.22, 0.32);
        }
      }
    }
  } else {
    ai.revPopsLeft = 0;
    ai.revHoldT = 0;
    v._revBoost = 0;
  }

  updateExhaustFlame(v, simDt);

  /* Si está lejos del jugador (>105m), avance cinemático liviano sobre la ruta para recorrer todo el mapa sin costo de CPU */
  if (distP > 105) {
    const dx = goal.x - v.x, dz = goal.z - v.z;
    const targetAng = Math.atan2(dx, dz);
    const angErr = Math.atan2(Math.sin(targetAng - v.a), Math.cos(targetAng - v.a));
    const maxTurn = 2.4 * simDt;
    v.a += cl(angErr, -maxTurn, maxTurn);
    const cruiseSpd = (ai.modeTargetV || 14.0) * cl(1 - Math.abs(angErr) * 0.45, 0.45, 1.0);
    v.v = cruiseSpd;
    v.vx = Math.sin(v.a) * cruiseSpd;
    v.vz = Math.cos(v.a) * cruiseSpd;
    v.x += v.vx * simDt;
    v.z += v.vz * simDt;
    v.steerAngle = cl(angErr * 0.8, -0.45, 0.45);
    v.roll = 0; v.pitch = 0; v.yawVel = 0;
    ai.stuckT = 0; ai.hardStuckT = 0; ai.revT = 0;
    return;
  }

  /* Conducción física realista cuando está cerca del jugador */
  if (v.vx == null) { v.vx = Math.sin(v.a) * (v.v || 0); v.vz = Math.cos(v.a) * (v.v || 0); }
  if (v.steerAngle == null) v.steerAngle = 0;
  if (v.yawVel == null) v.yawVel = 0;
  if (v.roll == null) { v.roll = 0; v.rollVel = 0; v.pitch = 0; v.pitchVel = 0; }

  const fwdX = Math.sin(v.a), fwdZ = Math.cos(v.a);
  const rightX = Math.cos(v.a), rightZ = -Math.sin(v.a);
  const dxG = goal.x - v.x, dzG = goal.z - v.z;
  const distG = Math.hypot(dxG, dzG);
  const goalAng = Math.atan2(dxG, dzG);
  const angErr = Math.atan2(Math.sin(goalAng - v.a), Math.cos(goalAng - v.a));
  const spd = Math.hypot(v.vx, v.vz);

  let steer = 0, throttle = 0, brake = 0;
  const desiredMaxV = ai.modeTargetV || 14.0;

  if (ai.revT > 0) {
    ai.revT -= simDt;
    steer = ai.revSteer;
    throttle = -0.75;
  } else {
    if (distG > 3.0 && spd < 1.2) {
      ai.stuckT += simDt;
      ai.hardStuckT += simDt;
      if (ai.hardStuckT > 4.5) {
        /* Rescate suave si quedó trabado */
        v.x = goal.x;
        v.z = goal.z;
        v.a = Math.atan2(goal.tx, goal.tz);
        v.vx = 0; v.vz = 0; v.v = 0;
        ai.stuckT = 0; ai.hardStuckT = 0; ai.revT = 0;
        return;
      }
      if (ai.stuckT > 1.05) {
        ai.stuckT = 0;
        ai.revT = 0.85;
        const rL = rayWall(v.x, v.z, Math.sin(v.a + 0.55), Math.cos(v.a + 0.55), 10, 1.0);
        const rR = rayWall(v.x, v.z, Math.sin(v.a - 0.55), Math.cos(v.a - 0.55), 10, 1.0);
        ai.revSteer = rL < rR ? -0.5 : 0.5;
        steer = ai.revSteer;
        throttle = -0.75;
      }
    } else {
      ai.stuckT = Math.max(0, ai.stuckT - simDt * 2.0);
      ai.hardStuckT = Math.max(0, ai.hardStuckT - simDt * 1.5);
    }

    if (ai.revT <= 0) {
      steer = cl(angErr * 1.45, -0.56, 0.56);
      let targetV = desiredMaxV;

      /* Evasión de muros */
      const probeLen = cl(6.0 + Math.abs(v.v || 0) * 0.38, 6.5, 13.5);
      const dC = rayWall(v.x + fwdX * 1.4, v.z + fwdZ * 1.4, fwdX, fwdZ, probeLen, 1.05);
      const aL = v.a + 0.44, aR = v.a - 0.44;
      const dL = rayWall(v.x + fwdX * 1.1, v.z + fwdZ * 1.1, Math.sin(aL), Math.cos(aL), probeLen * 0.85, 1.05);
      const dR = rayWall(v.x + fwdX * 1.1, v.z + fwdZ * 1.1, Math.sin(aR), Math.cos(aR), probeLen * 0.85, 1.05);
      if (dL < probeLen * 0.75 || dR < probeLen * 0.75) {
        steer = cl(steer + ((dL - dR) / probeLen) * 0.9, -0.56, 0.56);
      }
      if (dC < probeLen * 0.62) {
        steer = cl(steer + (dL >= dR ? 0.35 : -0.35), -0.56, 0.56);
        targetV = Math.min(targetV, Math.max(3.5, (dC / probeLen) * desiredMaxV));
      }

      /* Evasión de otros vehículos y patrullas */
      const avoidObj = (ox, oz, orad) => {
        const rx = ox - v.x, rz = oz - v.z;
        const fwdDist = rx * fwdX + rz * fwdZ;
        if (fwdDist < 1.0 || fwdDist > 13.0) return;
        const latDist = rx * rightX + rz * rightZ;
        if (Math.abs(latDist) < orad + 2.3) {
          const urgency = 1 - fwdDist / 13.0;
          steer = cl(steer + (latDist >= 0 ? 1 : -1) * urgency * 0.65, -0.56, 0.56);
          if (fwdDist < 6.0 && Math.abs(latDist) < orad + 1.1) targetV = Math.min(targetV, 4.5);
        }
      };
      for (let i = 0; i < world.vehs.length; i++) {
        const w = world.vehs[i];
        if (w !== v) avoidObj(w.x, w.z, w.r || 1.7);
      }
      for (let i = 0; i < world.cops.length; i++) {
        const o = world.cops[i];
        avoidObj(o.x, o.z, o.r || 1.9);
      }

      const turnFactor = isSprint
        ? cl(1 - Math.abs(angErr) * 0.42, 0.38, 1.0)
        : cl(1 - Math.abs(angErr) * 0.52, 0.32, 1.0);
      targetV = Math.min(targetV, desiredMaxV * turnFactor);
      if (v.v > targetV + 1.8) brake = cl((v.v - targetV) / 8.5, 0.15, 1.0);
      else if (v.v < targetV - 0.4) throttle = cl((targetV - v.v) / (isSprint ? 4.2 : 6.0) + (isSprint ? 0.55 : 0.35), 0.25, 1.0);
      else throttle = 0.2;
    }
  }

  /* Dinámica vehicular simplificada (modelo bicicleta + suspensión) */
  let vLong = v.vx * fwdX + v.vz * fwdZ;
  let vLat = v.vx * rightX + v.vz * rightZ;
  const prevLong = vLong, prevLat = vLat;
  const speedSteerScale = 1 / (1 + spd * 0.024);
  const clampedSteer = cl(steer, -0.56, 0.56) * speedSteerScale;
  v.steerAngle += (clampedSteer - v.steerAngle) * (1 - Math.exp(-6.5 * simDt));

  let longForce = 0;
  if (brake > 0.05) {
    if (Math.abs(vLong) > 0.15) longForce -= Math.sign(vLong) * 32.0 * brake;
    else vLong = 0;
  } else if (Math.abs(throttle) > 0.05) {
    const maxRef = throttle > 0 ? desiredMaxV : 8.5;
    const ratio = cl(Math.abs(vLong) / maxRef, 0, 1);
    const torque = Math.max(0.28, 1.0 - 0.52 * ratio * ratio);
    const accelRate = isSprint ? 25.5 : 15.0;
    longForce += throttle * (throttle > 0 ? accelRate : 11.5) * torque;
  }
  longForce += -0.0052 * vLong * Math.abs(vLong);
  if (Math.abs(vLong) > 0.05) longForce -= Math.sign(vLong) * 0.42;
  vLong = cl(vLong + longForce * simDt, -8.5, desiredMaxV + 2.0);
  const longAccel = (vLong - prevLong) / Math.max(simDt, 1e-4);

  const lowSpdBlend = cl(spd / 2.0, 0, 1);
  const ackermannYaw = (vLong / 2.62) * Math.tan(v.steerAngle);
  v.yawVel += ((ackermannYaw * lowSpdBlend - v.yawVel) * 5.8) * simDt;
  v.yawVel = cl(v.yawVel, -3.1, 3.1);
  if (spd < 0.12) v.yawVel *= Math.exp(-12 * simDt);
  v.a += v.yawVel * simDt;

  const nFwdX = Math.sin(v.a), nFwdZ = Math.cos(v.a);
  const nRightX = Math.cos(v.a), nRightZ = -Math.sin(v.a);
  const wVx = vLong * fwdX + vLat * rightX;
  const wVz = vLong * fwdZ + vLat * rightZ;
  let newLong = wVx * nFwdX + wVz * nFwdZ;
  let newLat = wVx * nRightX + wVz * nRightZ;
  const absLat = Math.abs(newLat);
  const latGrip = isSprint ? 9.4 : 14.0;
  const latDecel = Math.min(absLat, latGrip * Math.max(1.0, absLat * 0.35) * simDt);
  newLat -= Math.sign(newLat) * latDecel;

  v.vx = newLong * nFwdX + newLat * nRightX;
  v.vz = newLong * nFwdZ + newLat * nRightZ;
  v.v = newLong;

  /* Humo sutil de cubiertas al derrapar en curvas durante el acelerón enfermo */
  if (isSprint && absLat > 2.9 && Math.hypot(v.vx, v.vz) > 11.0 && distP < 75) {
    ai.skidT = (ai.skidT || 0) - simDt;
    if (ai.skidT <= 0) {
      ai.skidT = 0.055;
      const wy = onSlab(v.x, v.z) + 0.16;
      const rx = v.x - nFwdX * 1.35, rz = v.z - nFwdZ * 1.35;
      spawnSparks(rx + nRightX * 0.72, wy, rz + nRightZ * 0.72, 1, 0xc8cfd6);
      spawnSparks(rx - nRightX * 0.72, wy, rz - nRightZ * 0.72, 1, 0xc8cfd6);
    }
  }

  /* Suspensión roll/pitch */
  const latAccel = (newLat - prevLat) / Math.max(simDt, 1e-4) + v.yawVel * newLong;
  const targetRoll = cl(latAccel * 0.0075, -0.13, 0.13);
  const targetPitch = cl(-longAccel * 0.0022, -0.07, 0.08);
  v.rollVel = (v.rollVel || 0) + ((targetRoll - v.roll) * 30 - (v.rollVel || 0) * 8.0) * simDt;
  v.roll += v.rollVel * simDt;
  v.pitchVel = (v.pitchVel || 0) + ((targetPitch - v.pitch) * 30 - (v.pitchVel || 0) * 8.0) * simDt;
  v.pitch += v.pitchVel * simDt;

  /* Integración + colisión con muros y límites globales del mapa */
  const preX = v.x, preZ = v.z;
  v.x += v.vx * simDt;
  v.z += v.vz * simDt;
  const postX = v.x, postZ = v.z;
  if (hit(v, v.r)) {
    const pushX = v.x - postX, pushZ = v.z - postZ;
    const pushL = Math.hypot(pushX, pushZ);
    if (pushL > 1e-5) {
      const nx = pushX / pushL, nz = pushZ / pushL;
      const vn = v.vx * nx + v.vz * nz;
      if (vn < 0) {
        v.vx = (v.vx - vn * nx * 1.1) * 0.72;
        v.vz = (v.vz - vn * nz * 1.1) * 0.72;
      }
    } else {
      v.x = preX; v.z = preZ;
      v.vx *= 0.25; v.vz *= 0.25;
    }
    v.v = v.vx * nFwdX + v.vz * nFwdZ;
  }

  const wb = world.worldBounds;
  const minX = wb ? wb.minX + 5 : -186;
  const maxX = wb ? wb.maxX - 5 : Math.max(186, (GameState.G.lim || 190) - 4);
  const minZ = wb ? wb.minZ + 5 : -186;
  const maxZ = wb ? wb.maxZ - 5 : 186;
  if (v.x < minX || v.x > maxX) { v.x = cl(v.x, minX, maxX); v.vx *= -0.2; }
  if (v.z < minZ || v.z > maxZ) { v.z = cl(v.z, minZ, maxZ); v.vz *= -0.2; }

  /* Separación física contra otros vehículos estacionados */
  for (let i = 0; i < world.vehs.length; i++) {
    const w = world.vehs[i];
    if (w === v || w === P.veh || w._mpHiddenBy) continue;
    const dx = w.x - v.x, dz = w.z - v.z;
    const d = Math.hypot(dx, dz), minR = v.r + (w.r || 1.7);
    if (d < minR && d > 0.01) {
      const nx = dx / d, nz = dz / d;
      const overlap = minR - d;
      v.x -= nx * overlap * 0.6;
      v.z -= nz * overlap * 0.6;
      w.x = cl(w.x + nx * overlap * 0.4, minX, maxX);
      w.z = cl(w.z + nz * overlap * 0.4, minZ, maxZ);
      hit(w, w.r);
      const relVn = (v.vx - (w.vx || 0)) * nx + (v.vz - (w.vz || 0)) * nz;
      if (relVn > 0) {
        w.vx = (w.vx || 0) + nx * relVn * 0.45;
        w.vz = (w.vz || 0) + nz * relVn * 0.45;
        v.vx -= nx * relVn * 0.6;
        v.vz -= nz * relVn * 0.6;
        v.v = v.vx * nFwdX + v.vz * nFwdZ;
      }
    }
  }

  /* Animar al conductor NPC sentado al volante (solo si sigue dentro del vehículo) */
  const drv = v.driverNpc || v.driverMesh;
  if (drv && drv.parent === v.m && v.m.visible && distP < 56) {
    animateHumanoid(drv, 'sit_car', { steer: v.steerAngle || 0 }, simDt);
  }
}

/* ---------- Flota circulante de tráfico NPC (Honda Acty RHD + autos civiles con conductores visibles) ---------- */
let _cachedPersonFn = null;
const TRAFFIC_DRIVER_PALETTES = [
  { shirt: 0x1e3a5f, pants: 0x1f2937, skin: 0xd9a066, hair: 0x1b1512, style: 'jacket' },
  { shirt: 0xd32f2f, pants: 0x263238, skin: 0xc68642, hair: 0x111111, style: 'casual' },
  { shirt: 0xf5f5f5, pants: 0x1a237e, skin: 0xf1c27d, hair: 0x3e2723, style: 'casual' },
  { shirt: 0x2e7d32, pants: 0x333333, skin: 0xd8a282, hair: 0x1b1512, style: 'jacket' },
  { shirt: 0xff8f00, pants: 0x2b2e35, skin: 0x8d5524, hair: 0x141414, style: 'casual' }
];

export function attachNpcDriverToVehicle(v, personFn, palette = null) {
  if (!v || !v.m || !personFn) return null;
  const spec = getTrafficVehicleSpec(v);
  const pal = palette || pick(TRAFFIC_DRIVER_PALETTES);
  const drv = personFn(pal.shirt, pal.pants, pal.skin, v.m, {
    style: pal.style || 'casual',
    hair: 1,
    hairCol: pal.hair || 0x1b1512
  });
  drv.scale.setScalar(spec.driverScale * PERSON_SCALE);
  drv.position.set(spec.seatLocalX, spec.seatBaseYOff, spec.seatLocalZ);
  drv.rotation.set(0, 0, 0);
  animateHumanoid(drv, 'sit_car', { steer: 0 }, 0.016);
  v.driverNpc = drv;
  attachCarjackApi(v, spec);
  return drv;
}

export function spawnCirculatingTraffic({ spawnVeh, person }) {
  const { runtime } = GameState;
  _cachedPersonFn = person || _cachedPersonFn;
  const list = [];

  /* 1) Hero Honda Acty negro brillante + BBS doradas circulando justo cerca del spawn del jugador */
  const heroPose = pickNearPlayerTrafficSpawn(12, 34);
  const heroActy = spawnVeh('honda_acty', heroPose.x, heroPose.z, heroPose.a);
  heroActy.npcDriven = true;
  heroActy._netId = 'npc_acty';
  heroActy._trafficSpawn = { nearPlayer: true, minDist: 12, maxDist: 34 };
  heroActy._origDriverPalette = TRAFFIC_DRIVER_PALETTES[0];
  attachNpcDriverToVehicle(heroActy, person, heroActy._origDriverPalette);
  initNpcPeugeotAI(heroActy, { calm: true });
  runtime.npcActy = heroActy;
  list.push(heroActy);

  /* 2) Segundo Honda Acty + 3 autos/camionetas civiles circulando con conductores NPC visibles */
  const fleetTypes = [
    { type: 'honda_acty', id: 'npc_acty_2', near: false, minDist: 40, maxDist: 90, pal: TRAFFIC_DRIVER_PALETTES[2] },
    { type: 'car',        id: 'npc_car_1',  near: true,  minDist: 28, maxDist: 62, pal: TRAFFIC_DRIVER_PALETTES[1] },
    { type: 'car',        id: 'npc_car_2',  near: false, minDist: 40, maxDist: 90, pal: TRAFFIC_DRIVER_PALETTES[3] },
    { type: 'truck',      id: 'npc_truck_1', near: false, minDist: 40, maxDist: 90, pal: TRAFFIC_DRIVER_PALETTES[4] }
  ];
  for (let i = 0; i < fleetTypes.length; i++) {
    const cfg = fleetTypes[i];
    let pose = cfg.near ? pickNearPlayerTrafficSpawn(cfg.minDist, cfg.maxDist) : pickRandomNpcPeugeotSpawn();
    /* Evitar superponer dos vehículos de tráfico al nacer */
    for (let t = 0; t < 8; t++) {
      let tooClose = false;
      for (let j = 0; j < list.length; j++) {
        if (Math.hypot(pose.x - list[j].x, pose.z - list[j].z) < 12) { tooClose = true; break; }
      }
      if (!tooClose) break;
      pose = pickRandomNpcPeugeotSpawn();
    }
    const tv = spawnVeh(cfg.type, pose.x, pose.z, pose.a);
    tv.npcDriven = true;
    tv._netId = cfg.id;
    tv._trafficSpawn = { nearPlayer: cfg.near, minDist: cfg.minDist, maxDist: cfg.maxDist };
    tv._origDriverPalette = cfg.pal;
    attachNpcDriverToVehicle(tv, person, cfg.pal);
    initNpcPeugeotAI(tv, { calm: true });
    list.push(tv);
  }

  runtime.trafficVehs = list;
  return list;
}

export function stepTrafficVehicles(dt) {
  const { runtime } = GameState;
  if (runtime.npcPeugeot && runtime.npcPeugeot.npcDriven) {
    stepNpcPeugeot(runtime.npcPeugeot, dt);
  }
  const list = runtime.trafficVehs;
  if (!list || !list.length) return;
  for (let i = 0; i < list.length; i++) {
    const v = list[i];
    if (v && v.npcDriven) stepNpcPeugeot(v, dt);
  }
}

export function resetTrafficVehicles() {
  const { runtime } = GameState;
  const list = runtime.trafficVehs;
  if (!list || !list.length) return;
  const placed = [];
  for (let i = 0; i < list.length; i++) {
    const v = list[i];
    if (!v) continue;
    const sp = v._trafficSpawn;
    let pose = (sp && sp.nearPlayer)
      ? pickNearPlayerTrafficSpawn(sp.minDist || 12, sp.maxDist || 34)
      : pickRandomNpcPeugeotSpawn();
    for (let t = 0; t < 8; t++) {
      let tooClose = false;
      for (let j = 0; j < placed.length; j++) {
        if (Math.hypot(pose.x - placed[j].x, pose.z - placed[j].z) < 12) { tooClose = true; break; }
      }
      if (!tooClose) break;
      pose = pickRandomNpcPeugeotSpawn();
    }
    placed.push(pose);
    v.x = pose.x;
    v.z = pose.z;
    v.a = pose.a;
    v.v = 0; v.vx = 0; v.vz = 0;
    v.roll = 0; v.rollVel = 0;
    v.pitch = 0; v.pitchVel = 0;
    v.yawVel = 0; v.steerAngle = 0;
    v.airborne = false; v.vy = 0;
    v._placed = false;
    v._hijackPaused = false;
    v._wasHijacked = false;
    if (typeof v.setDoorOpen === 'function') v.setDoorOpen(0, v.doorSideKey);
    if (!v.driverNpc && _cachedPersonFn) {
      attachNpcDriverToVehicle(v, _cachedPersonFn, v._origDriverPalette);
    }
    v.npcDriven = !!v.driverNpc;
    initNpcPeugeotAI(v, { calm: true });
  }
}

/* ---------- BMX única de NPC recorriendo la Explanada del Cerro y Parque Débora Céspedes ---------- */
export const EXPLANADA_BMX_SPAWN = { x: 502, z: 107.5, a: Math.PI / 2 };

/* Circuito cerrado que recorre la Explanada del Cerro y toda la plaza (Parque Débora Céspedes) sin salir de la zona */
const EXPLANADA_BMX_ROUTE = [
  /* Explanada del Cerro (sur del techito, de Oeste a Este) */
  [489.5, 107.5],
  [502.0, 108.2],
  [516.8, 107.2],
  /* Rodeo por el extremo Este del techito hacia la rambla costera */
  [517.8, 97.0],
  [508.5, 88.5],
  [506.0, 77.0],
  [498.5, 65.0],
  [500.0, 50.0],
  [497.5, 36.0],
  [490.5, 24.0],
  [486.0, 10.0],
  [477.5, -3.5],
  /* Extremo Norte de Parque Débora Céspedes */
  [466.5, -13.0],
  /* Vuelta por el lado Oeste y senderos interiores de la plaza */
  [463.8, -2.0],
  [463.8, 26.8],
  [463.8, 49.0],
  [476.0, 49.5],
  /* Frente al salón comunal y junto a la plaza circular de juegos */
  [478.0, 62.0],
  [481.0, 74.0],
  /* Borde Noreste del bowl de skate de regreso hacia el Este del techito */
  [492.0, 83.0],
  [495.5, 92.5],
  [506.0, 93.5],
  [517.2, 96.5],
  /* Pasada de regreso por la Explanada (franja norte-sur frente al techito) */
  [516.8, 104.6],
  [503.0, 104.6],
  [489.5, 105.0]
];

function getExplanadaZoneMaxX(z) {
  const zRef = cl(z, -20, 114);
  const coastMax = explanadaEastX(zRef) - 5.5;
  return z >= 96 ? Math.min(coastMax, 519.2) : Math.min(coastMax, 520.0);
}

function clampToExplanadaZone(v) {
  const minX = 462.4;
  const minZ = -17.0;
  const maxZ = 112.0;
  let clamped = false;
  if (v.z < minZ) { v.z = minZ; if (v.vz < 0) v.vz *= -0.25; clamped = true; }
  else if (v.z > maxZ) { v.z = maxZ; if (v.vz > 0) v.vz *= -0.25; clamped = true; }
  const maxX = getExplanadaZoneMaxX(v.z);
  if (v.x < minX) { v.x = minX; if (v.vx < 0) v.vx *= -0.25; clamped = true; }
  else if (v.x > maxX) { v.x = maxX; if (v.vx > 0) v.vx *= -0.25; clamped = true; }
  return clamped;
}

export function initNpcBmxAI(v) {
  v._bmxAi = {
    ptIdx: 2,
    dir: 1,
    targetV: rnd(6.8, 8.6),
    speedT: rnd(3.0, 6.5),
    stuckT: 0,
    hardStuckT: 0,
    revT: 0,
    revSteer: 0.45
  };
}

export function resetNpcBmx(v) {
  if (!v) return;
  v.x = EXPLANADA_BMX_SPAWN.x;
  v.z = EXPLANADA_BMX_SPAWN.z;
  v.a = EXPLANADA_BMX_SPAWN.a;
  v.v = 0; v.vx = 0; v.vz = 0;
  v.roll = 0; v.rollVel = 0;
  v.pitch = 0; v.pitchVel = 0;
  v.yawVel = 0; v.steerAngle = 0;
  v.airborne = false; v.vy = 0;
  v._placed = false;
  initNpcBmxAI(v);
}

export function stepNpcBmx(v, dt) {
  if (!v || !v.npcDriven) return;
  if (!v._bmxAi) initNpcBmxAI(v);
  const ai = v._bmxAi;
  const pts = EXPLANADA_BMX_ROUTE;
  const len = pts.length;
  const { P, world } = GameState;
  const simDt = Math.min(dt, 0.05);

  /* Avanzar waypoints del circuito cerrado */
  for (let steps = 0; steps < 3; steps++) {
    const wp = pts[ai.ptIdx];
    if (Math.hypot(wp[0] - v.x, wp[1] - v.z) >= 3.2) break;
    ai.ptIdx = (ai.ptIdx + ai.dir + len) % len;
    /* Ocasionalmente invertir sentido al volver a la Explanada para variar el recorrido */
    if (ai.ptIdx === 1 && Math.random() < 0.25) {
      ai.dir = -ai.dir;
    }
  }

  const goal = pts[ai.ptIdx];
  const distP = Math.hypot(v.x - P.x, v.z - P.z);

  /* Variación natural de ritmo de pedaleo */
  ai.speedT -= simDt;
  if (ai.speedT <= 0) {
    ai.speedT = rnd(3.2, 6.8);
    ai.targetV = rnd(6.0, 9.2);
  }

  /* Lejos del jugador (>95m): avance cinemático liviano dentro de la zona */
  if (distP > 95) {
    const dx = goal[0] - v.x, dz = goal[1] - v.z;
    const targetAng = Math.atan2(dx, dz);
    const angErr = Math.atan2(Math.sin(targetAng - v.a), Math.cos(targetAng - v.a));
    const maxTurn = 2.8 * simDt;
    v.a += cl(angErr, -maxTurn, maxTurn);
    const cruiseSpd = ai.targetV * cl(1 - Math.abs(angErr) * 0.45, 0.45, 1.0);
    v.v = cruiseSpd;
    v.vx = Math.sin(v.a) * cruiseSpd;
    v.vz = Math.cos(v.a) * cruiseSpd;
    v.x += v.vx * simDt;
    v.z += v.vz * simDt;
    clampToExplanadaZone(v);
    v.steerAngle = cl(angErr * 0.7, -0.5, 0.5);
    v.roll = cl(-v.steerAngle * 0.35, -0.25, 0.25);
    v.pitch = 0; v.yawVel = 0;
    ai.stuckT = 0; ai.hardStuckT = 0; ai.revT = 0;
    return;
  }

  /* Conducción física suave cuando el jugador está cerca */
  if (v.vx == null) { v.vx = Math.sin(v.a) * (v.v || 0); v.vz = Math.cos(v.a) * (v.v || 0); }
  if (v.steerAngle == null) v.steerAngle = 0;
  if (v.yawVel == null) v.yawVel = 0;
  if (v.roll == null) { v.roll = 0; v.rollVel = 0; v.pitch = 0; v.pitchVel = 0; }

  const fwdX = Math.sin(v.a), fwdZ = Math.cos(v.a);
  const rightX = Math.cos(v.a), rightZ = -Math.sin(v.a);
  const dxG = goal[0] - v.x, dzG = goal[1] - v.z;
  const distG = Math.hypot(dxG, dzG);
  const goalAng = Math.atan2(dxG, dzG);
  const angErr = Math.atan2(Math.sin(goalAng - v.a), Math.cos(goalAng - v.a));
  const spd = Math.hypot(v.vx, v.vz);

  let steer = 0, desiredV = ai.targetV;

  if (ai.revT > 0) {
    ai.revT -= simDt;
    steer = ai.revSteer;
    desiredV = -2.8;
  } else {
    if (distG > 1.8 && spd < 0.8) {
      ai.stuckT += simDt;
      ai.hardStuckT += simDt;
      if (ai.hardStuckT > 3.8) {
        v.x = goal[0];
        v.z = goal[1];
        const nextWp = pts[(ai.ptIdx + ai.dir + len) % len];
        v.a = Math.atan2(nextWp[0] - goal[0], nextWp[1] - goal[1]);
        v.vx = 0; v.vz = 0; v.v = 0;
        ai.stuckT = 0; ai.hardStuckT = 0; ai.revT = 0;
        clampToExplanadaZone(v);
        return;
      }
      if (ai.stuckT > 1.0) {
        ai.stuckT = 0;
        ai.revT = 0.7;
        const rL = rayWall(v.x, v.z, Math.sin(v.a + 0.65), Math.cos(v.a + 0.65), 6, 0.55);
        const rR = rayWall(v.x, v.z, Math.sin(v.a - 0.65), Math.cos(v.a - 0.65), 6, 0.55);
        ai.revSteer = rL < rR ? -0.55 : 0.55;
        steer = ai.revSteer;
        desiredV = -2.8;
      }
    } else {
      ai.stuckT = Math.max(0, ai.stuckT - simDt * 2.0);
      ai.hardStuckT = Math.max(0, ai.hardStuckT - simDt * 1.5);
    }

    if (ai.revT <= 0) {
      steer = cl(angErr * 1.55, -0.62, 0.62);

      /* Evasión de obstáculos y muros */
      const probeLen = cl(3.8 + Math.abs(v.v || 0) * 0.35, 4.2, 8.0);
      const dC = rayWall(v.x + fwdX * 0.7, v.z + fwdZ * 0.7, fwdX, fwdZ, probeLen, 0.58);
      const aL = v.a + 0.48, aR = v.a - 0.48;
      const dL = rayWall(v.x + fwdX * 0.6, v.z + fwdZ * 0.6, Math.sin(aL), Math.cos(aL), probeLen * 0.85, 0.58);
      const dR = rayWall(v.x + fwdX * 0.6, v.z + fwdZ * 0.6, Math.sin(aR), Math.cos(aR), probeLen * 0.85, 0.58);
      if (dL < probeLen * 0.78 || dR < probeLen * 0.78) {
        steer = cl(steer + ((dL - dR) / probeLen) * 1.0, -0.62, 0.62);
      }
      if (dC < probeLen * 0.65) {
        steer = cl(steer + (dL >= dR ? 0.42 : -0.42), -0.62, 0.62);
        desiredV = Math.min(desiredV, Math.max(2.4, (dC / probeLen) * ai.targetV));
      }

      /* Esquivar suavemente al jugador y otros vehículos */
      const avoidObj = (ox, oz, orad) => {
        const rx = ox - v.x, rz = oz - v.z;
        const fwdDist = rx * fwdX + rz * fwdZ;
        if (fwdDist < 0.6 || fwdDist > 8.5) return;
        const latDist = rx * rightX + rz * rightZ;
        if (Math.abs(latDist) < orad + 1.5) {
          const urgency = 1 - fwdDist / 8.5;
          steer = cl(steer + (latDist >= 0 ? 1 : -1) * urgency * 0.75, -0.62, 0.62);
          if (fwdDist < 3.6 && Math.abs(latDist) < orad + 0.75) desiredV = Math.min(desiredV, 2.5);
        }
      };
      avoidObj(P.x, P.z, P.veh ? (P.veh.r || 1.7) : 0.7);
      for (let i = 0; i < world.vehs.length; i++) {
        const w = world.vehs[i];
        if (w !== v) avoidObj(w.x, w.z, w.r || 1.5);
      }

      /* Frenar un poco en curvas cerradas */
      const turnFactor = cl(1 - Math.abs(angErr) * 0.5, 0.38, 1.0);
      desiredV *= turnFactor;
    }
  }

  /* Dinámica ágil de bicicleta BMX */
  v.steerAngle += (cl(steer, -0.62, 0.62) - v.steerAngle) * (1 - Math.exp(-8.5 * simDt));
  const curLong = v.vx * fwdX + v.vz * fwdZ;
  const accelK = desiredV < curLong ? 7.0 : 4.5;
  const newLong = curLong + (desiredV - curLong) * (1 - Math.exp(-accelK * simDt));

  const yawRate = (newLong / 1.35) * Math.tan(v.steerAngle);
  v.yawVel += (cl(yawRate, -2.9, 2.9) - v.yawVel) * (1 - Math.exp(-9.0 * simDt));
  v.a += v.yawVel * simDt;

  const nFwdX = Math.sin(v.a), nFwdZ = Math.cos(v.a);
  v.v = newLong;
  v.vx = nFwdX * newLong;
  v.vz = nFwdZ * newLong;

  /* Inclinación lateral natural de BMX en curvas */
  const targetRoll = cl(-v.yawVel * Math.abs(newLong) * 0.022, -0.34, 0.34);
  v.rollVel = (v.rollVel || 0) + ((targetRoll - v.roll) * 28 - (v.rollVel || 0) * 7.5) * simDt;
  v.roll += v.rollVel * simDt;
  v.pitch = 0;
  v.pitchVel = 0;

  /* Integración + colisión + límite estricto a la zona Plaza/Explanada */
  const preX = v.x, preZ = v.z;
  v.x += v.vx * simDt;
  v.z += v.vz * simDt;
  const postX = v.x, postZ = v.z;
  if (hit(v, v.r)) {
    const pushX = v.x - postX, pushZ = v.z - postZ;
    const pushL = Math.hypot(pushX, pushZ);
    if (pushL > 1e-5) {
      const nx = pushX / pushL, nz = pushZ / pushL;
      const vn = v.vx * nx + v.vz * nz;
      if (vn < 0) {
        v.vx = (v.vx - vn * nx * 1.1) * 0.65;
        v.vz = (v.vz - vn * nz * 1.1) * 0.65;
      }
    } else {
      v.x = preX; v.z = preZ;
      v.vx *= 0.25; v.vz *= 0.25;
    }
    v.v = v.vx * nFwdX + v.vz * nFwdZ;
  }

  if (clampToExplanadaZone(v)) {
    v.v = v.vx * nFwdX + v.vz * nFwdZ;
  }

  /* Animar al ciclista NPC sobre la BMX */
  if (v.driverMesh && v.m.visible && distP < 55) {
    animateHumanoid(v.driverMesh, 'sit_moto', { steer: v.steerAngle || 0 }, simDt);
  }
}
