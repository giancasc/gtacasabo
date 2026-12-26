/* ===== src/entities/companion.js — Mecánica de Dap (choque los cinco) y acompañante (Gian / Alexandro) ===== */
import { GameState, PERSON_SCALE, cl, es_ } from '../state.js';
import { INTERIORS_ROOT, WORLD_ROOT } from '../graphics.js';
import { onSlab } from '../world.js';
import {
  ensureVehicleDoors, getVehicleSeatSpec, getVehicleSeatWorldPose, hit, setVehicleDoor
} from '../physics.js';
import { animateHumanoid, bubble, resetHumanoidPose, setF } from '../humanoid.js';
import { RagdollSystem } from '../ragdoll.js';
import { _idleParams, _punchParams, _runParams, _walkParams, entCtx } from './shared.js';
import { spawnSparks } from './fx.js';
import { hitOfficer, hurt, turHit } from './damage.js';
import { looseOfficers } from './police.js';
import { resetNpcCalls } from './npcCall.js';
import { hurtZombie } from './zombies.js';

const _handA = new THREE.Vector3();
const _handB = new THREE.Vector3();
const _probe = { x: 0, z: 0 };
const _compSeatPose = { spec: null, x: 0, y: 0, z: 0, pitch: 0, yaw: 0, roll: 0 };

const DAP_RANGE = 2.9;
const DAP_DURATION = 1.22;
const COMP_FOLLOW_STOP = 2.0;
const COMP_FOLLOW_RUN = 4.2;
const COMP_TELEPORT_DIST = 38;
const COMP_FIGHT_SCAN_R = 18;
const COMP_FIGHT_DROP_R = 26;

export function isUniqueDapNpc(n) {
  return !!(n && (n._gianNpc || n._alexandroNpc || n._deiongressNpc || n._portugalNpc));
}

export function getNpcDisplayName(n) {
  if (!n) return 'Compa';
  if (n._gianNpc) return 'Gian';
  if (n._alexandroNpc) return 'Alexandro';
  if (n._deiongressNpc) return 'Dylan';
  if (n._portugalNpc) return 'Renziñho';
  return 'Compa';
}

function isEnclosedVeh(v) {
  return !!v && !v.bike && v.type !== 'moto';
}

function angleDiff(target, cur) {
  return Math.atan2(Math.sin(target - cur), Math.cos(target - cur));
}

function getGroundY(x, z) {
  return GameState.G.inside >= 0 ? (GameState.P.y || 0) : onSlab(x, z);
}

function reparentNpc(n, targetRoot) {
  if (!n || !n.m || !targetRoot) return;
  if (n.m.parent !== targetRoot) targetRoot.add(n.m);
  if (n.lb && n.lb.parent !== targetRoot) targetRoot.add(n.lb);
}

function setNpcGroundPose(n, x, y, z, yaw, scaleMult = 1) {
  n.x = x;
  n.z = z;
  n.m.position.set(x, y, z);
  n.m.rotation.set(0, yaw, 0);
  n.m.scale.setScalar(PERSON_SCALE * scaleMult);
  if (n.lb) {
    n.lb.position.set(x, y + 2.4 * PERSON_SCALE, z);
    n.lb.visible = n.m.visible;
  }
}

function getNpcInside(n) {
  return n._inInterior != null ? n._inInterior : -1;
}

function ensureCompState(n) {
  if (!n._comp) {
    n._comp = {
      state: 'follow',
      veh: null,
      doorSide: 'fr',
      armSide: 'R',
      isMoto: false,
      backSeat: false,
      stageT: 0,
      startX: 0, startY: 0, startZ: 0, startA: 0, startPitch: 0, startRoll: 0, startScale: 1,
      endX: 0, endY: 0, endZ: 0, endA: 0,
      target: null,
      targetKind: '',
      trRef: null,
      atkCd: 0,
      punchT: 0,
      punchSide: 0,
      _punchPending: false,
      stuckT: 0,
      lastX: n.x,
      lastZ: n.z,
      insideRoom: GameState.G.inside
    };
  }
  return n._comp;
}

function isBuberOccupyingFrontPassenger(v) {
  const b = GameState.runtime.buber;
  if (!b || !b.ride || b.ride.veh !== v) return false;
  return b.phase === 'boarding' || b.phase === 'dropoff' || b.phase === 'exiting';
}

function getCompPassengerGeo(v, backSeat) {
  const spec = getVehicleSeatSpec(v);
  const cs = Math.cos(v.a);
  const sn_ = Math.sin(v.a);
  const isMoto = !!(v.bike || v.type === 'moto');
  let seatLx, seatLz, doorLx, doorLz, seatYOffExtra;
  if (isMoto) {
    seatLx = 0;
    seatLz = spec.lz - (v.bike ? 0.42 : 0.48);
    doorLx = -0.82;
    doorLz = seatLz;
    seatYOffExtra = v.bike ? 0.08 : 0.06;
  } else {
    const backShift = backSeat ? (v.type === 'bus' ? -1.0 : -0.82) : 0;
    const isRhd = !!(v.driverSide === 'right' || v.doorSideKey === 'fr' || v.isHondaActy || v.isActy || v.type === 'honda_acty' || spec.lx < -0.05);
    let drvLx = v.seatLocalX != null ? v.seatLocalX : spec.lx;
    let drvLz = v.seatLocalZ != null ? v.seatLocalZ : spec.lz;
    let drvDoorLx = v.doorLocalX != null ? v.doorLocalX : spec.doorLx;
    let drvDoorLz = v.doorLocalZ != null ? v.doorLocalZ : spec.doorLz;
    if (isRhd) {
      drvLx = -Math.abs(drvLx || 0.34);
      drvDoorLx = -Math.abs(drvDoorLx || 1.25);
    }
    seatLx = -drvLx;
    seatLz = drvLz + backShift;
    doorLx = -drvDoorLx;
    doorLz = drvDoorLz + backShift;
    seatYOffExtra = 0;
  }
  const doorSide = doorLx >= 0 ? 'fl' : 'fr';
  const armSide = doorSide === 'fr' ? 'R' : 'L';
  const doorWorldX = v.x + cs * doorLx + sn_ * doorLz;
  const doorWorldZ = v.z - sn_ * doorLx + cs * doorLz;
  const pose = getVehicleSeatWorldPose(v, seatLx, seatLz, _compSeatPose, seatYOffExtra);
  return {
    spec,
    isMoto,
    doorSide,
    armSide,
    doorWorldX,
    doorWorldZ,
    seatWorldX: pose.x,
    seatWorldY: pose.y,
    seatWorldZ: pose.z,
    seatPitch: pose.pitch,
    seatYaw: pose.yaw,
    seatRoll: pose.roll
  };
}

function findSafeSpotNearPlayer(dist = 1.9, sideOff = 1.0) {
  const { G, P } = GameState;
  const sn = Math.sin(P.a);
  const cs = Math.cos(P.a);
  const cands = [
    [P.x - sn * dist + cs * sideOff, P.z - cs * dist - sn * sideOff],
    [P.x - sn * dist - cs * sideOff, P.z - cs * dist + sn * sideOff],
    [P.x - sn * (dist + 0.5), P.z - cs * (dist + 0.5)],
    [P.x + cs * 1.6, P.z - sn * 1.6],
    [P.x - cs * 1.6, P.z + sn * 1.6],
    [P.x + sn * 1.8, P.z + cs * 1.8]
  ];
  for (let i = 0; i < cands.length; i++) {
    _probe.x = cands[i][0];
    _probe.z = cands[i][1];
    const blocked = hit(_probe, 0.45);
    if (!blocked && Math.hypot(_probe.x - cands[i][0], _probe.z - cands[i][1]) < 0.25) {
      return { x: _probe.x, z: _probe.z, y: getGroundY(_probe.x, _probe.z) };
    }
  }
  const fx = P.x - sn * 1.2;
  const fz = P.z - cs * 1.2;
  return { x: fx, z: fz, y: G.inside >= 0 ? (P.y || 0) : onSlab(fx, fz) };
}

function clearCompCombat(c) {
  c.target = null;
  c.targetKind = '';
  c.trRef = null;
  c.punchT = 0;
  c._punchPending = false;
}

export function releaseCompanion(n, keepHome = false) {
  if (!n) return;
  const { G, runtime } = GameState;
  if (runtime.companion === n) runtime.companion = null;
  if (n._comp) {
    if (n._comp.veh && n._comp.state === 'seated') {
      const geo = getCompPassengerGeo(n._comp.veh, n._comp.backSeat);
      const sx = geo.doorWorldX;
      const sz = geo.doorWorldZ;
      setNpcGroundPose(n, sx, getGroundY(sx, sz), sz, n._comp.veh.a, 1);
    }
    n._comp = null;
  }
  if (!keepHome) {
    n.hx = n.x;
    n.hz = n.z;
    n.face = n.m.rotation.y;
    n.pauseT = 2.0;
    n._inInterior = G.inside;
    reparentNpc(n, G.inside >= 0 ? INTERIORS_ROOT : WORLD_ROOT);
  }
  n.m.scale.setScalar(PERSON_SCALE);
  n.m.rotation.x = 0;
  n.m.rotation.z = 0;
}

export function dapActionNear() {
  const { G, P, SH, SEAT, runtime, world } = GameState;
  if (P.veh || P.passenger || P.carjack || P.enteringVeh || P.exitingVeh || runtime.dap || SH.open || G.busy || runtime.mOpen || SEAT.on) return null;
  if (P.ragdollT > 0 || (runtime.pm && RagdollSystem.isActive(runtime.pm))) return null;

  let best = null;
  let bestD = DAP_RANGE;
  for (let i = 0; i < world.npcs.length; i++) {
    const n = world.npcs[i];
    const isRaceRival = !!(n && n.raceRival && !n.raceWon && !n.raceActive && !n.dead && n.hp > 0);
    const isOffroadRival = !!(n && n.offroadRival && !n.raceActive && !n.dead && n.hp > 0);
    if (!isUniqueDapNpc(n) && !isRaceRival && !isOffroadRival) continue;
    if (n.dn > 0 || RagdollSystem.isActive(n.m)) continue;
    const isComp = runtime.companion === n;
    if (!isComp && getNpcInside(n) !== G.inside) continue;
    if (n._call) continue;
    if (n._comp && (n._comp.state === 'seated' || n._comp.state === 'board' || n._comp.state === 'exit' || n._comp.state === 'exitOpenDoor')) continue;
    const d = Math.hypot(n.x - P.x, n.z - P.z);
    if (d < bestD) {
      bestD = d;
      best = n;
    }
  }
  if (!best) return null;
  if (best.offroadRival) {
    return {
      type: 'dap',
      label: '🤝 DAP · Carrera Off-Road Lvl ' + (best.offroadLevel || 1) + ' (' + (best.offroadBikeLabel || 'Moto') + ')',
      run: () => startDap(best)
    };
  }
  if (best.raceRival) {
    return {
      type: 'dap',
      label: '🫱 DAP · Correr por ' + (best.raceCarLabel || 'su auto'),
      run: () => startDap(best)
    };
  }
  const name = getNpcDisplayName(best).toUpperCase();
  const isComp = runtime.companion === best;
  return {
    type: 'dap',
    label: isComp ? ('🫱 DAP · ' + name + ' (SOLTAR)') : ('🫱 DAP · ' + name),
    run: () => startDap(best)
  };
}

export function startDap(n) {
  const { G, P, SH, SEAT, input, runtime } = GameState;
  const pm = runtime.pm;
  if (!n || !pm || runtime.dap || P.veh || P.passenger || P.carjack || P.enteringVeh || P.exitingVeh || SH.open || G.busy || runtime.mOpen || SEAT.on) return false;
  if (P.ragdollT > 0 || RagdollSystem.isActive(pm)) return false;
  if (n.dn > 0 || RagdollSystem.isActive(n.m)) return false;

  if (n.offroadRival) {
    if (n.raceActive || n.dead || !(n.hp > 0)) return false;
    const chk = GameState.hooks.canStartOffroadSoloRace?.(n.offroadLevel);
    if (chk && !chk.ok) {
      entCtx._say(chk.reason || '🏍️ Traé una moto o auto cerca para correr');
      return false;
    }
  }
  if (n.raceRival) {
    if (n.raceWon || n.raceActive || n.dead || !(n.hp > 0)) return false;
    const chk = GameState.hooks.canStartStreetRace?.(n.raceId);
    if (chk && !chk.ok) {
      entCtx._say(chk.reason || '🚗 Traé un auto o moto cerca para correr');
      return false;
    }
  }

  /* Limpiar estados conflictivos del jugador y NPC */
  P.doorAction = null;
  P.pc = 0;
  P._meleePending = false;
  P._meleePrevValid = false;
  P.vx = 0;
  P.vz = 0;
  P.vy = 0;
  input.firing = 0;
  input.aiming = 0;
  if (n._comp) clearCompCombat(n._comp);

  const dx = n.x - P.x;
  const dz = n.z - P.z;
  const dist = Math.hypot(dx, dz);
  const fx = dist > 0.08 ? dx / dist : Math.sin(P.a);
  const fz = dist > 0.08 ? dz / dist : Math.cos(P.a);
  /* Vector derecho del jugador (-fz, fx): alinea hombros derechos (upperArmL en -X) frente a frente */
  const rx = -fz;
  const rz = fx;
  const midX = (P.x + n.x) * 0.5;
  const midZ = (P.z + n.z) * 0.5;
  const halfGap = 0.56 * PERSON_SCALE;
  const latOff = 0.24 * PERSON_SCALE;

  let pEndX = midX - fx * halfGap - rx * latOff;
  let pEndZ = midZ - fz * halfGap - rz * latOff;
  let nEndX = midX + fx * halfGap + rx * latOff;
  let nEndZ = midZ + fz * halfGap + rz * latOff;

  /* Si alguno quedara contra un muro, mantener sus posiciones y solo girar para mirarse */
  _probe.x = pEndX; _probe.z = pEndZ;
  const pHit = hit(_probe, 0.42);
  if (pHit || Math.hypot(_probe.x - pEndX, _probe.z - pEndZ) > 0.2) {
    pEndX = P.x; pEndZ = P.z;
  }
  _probe.x = nEndX; _probe.z = nEndZ;
  const nHit = hit(_probe, 0.42);
  if (nHit || Math.hypot(_probe.x - nEndX, _probe.z - nEndZ) > 0.2) {
    nEndX = n.x; nEndZ = n.z;
  }

  const pEndA = Math.atan2(fx, fz);
  const nEndA = Math.atan2(-fx, -fz);

  runtime.dap = {
    npc: n,
    t: 0,
    dur: DAP_DURATION,
    slapped: false,
    mode: n.offroadRival ? 'offroad_race' : (n.raceRival ? 'race' : (runtime.companion === n ? 'release' : 'follow')),
    pStartX: P.x,
    pStartZ: P.z,
    pStartA: P.a,
    pEndX,
    pEndZ,
    pEndA,
    nStartX: n.x,
    nStartZ: n.z,
    nStartA: n.m.rotation.y,
    nEndX,
    nEndZ,
    nEndA
  };
  n.m.scale.setScalar(PERSON_SCALE);
  return true;
}

function tickNpcBubble(n, dt) {
  const g = n && n.m;
  if (!g || !g.bb || !g.bb.visible) return;
  g.bt = (g.bt || 0) - dt;
  if (g.bt <= 0) {
    g.bt = 0;
    g.bb.visible = false;
  }
}

export function stepDap(dt) {
  const { G, P, SH, runtime } = GameState;
  const d = runtime.dap;
  if (!d) return;
  const pm = runtime.pm;
  const n = d.npc;
  if (!pm || !n || !n.m || G.paused || G.busy || SH.open || P.veh || P.carjack || P.ragdollT > 0 || RagdollSystem.isActive(pm) || n.dn > 0 || RagdollSystem.isActive(n.m)) {
    runtime.dap = null;
    return;
  }

  d.t += dt;
  tickNpcBubble(n, dt);
  const u = cl(d.t / d.dur, 0, 1);
  const alignK = es_(cl(u / 0.22, 0, 1));

  P.x = d.pStartX + (d.pEndX - d.pStartX) * alignK;
  P.z = d.pStartZ + (d.pEndZ - d.pStartZ) * alignK;
  P.y = getGroundY(P.x, P.z);
  P.vx = 0; P.vz = 0; P.vy = 0;
  P.a = d.pStartA + angleDiff(d.pEndA, d.pStartA) * alignK;
  pm.position.set(P.x, P.y, P.z);
  pm.rotation.set(0, P.a, 0);

  const nx = d.nStartX + (d.nEndX - d.nStartX) * alignK;
  const nz = d.nStartZ + (d.nEndZ - d.nStartZ) * alignK;
  const ny = getGroundY(nx, nz);
  const na = d.nStartA + angleDiff(d.nEndA, d.nStartA) * alignK;
  setNpcGroundPose(n, nx, ny, nz, na, 1);

  animateHumanoid(pm, 'dap', { u }, dt);
  animateHumanoid(n.m, 'dap', { u }, dt);

  if (!d.slapped && u >= 0.44) {
    d.slapped = true;
    entCtx._snd('dap');

    pm.updateMatrixWorld(true);
    n.m.updateMatrixWorld(true);
    const pBone = pm.rig && pm.rig.bones && pm.rig.bones.handL;
    const nBone = n.m.rig && n.m.rig.bones && n.m.rig.bones.handL;
    let mx, my, mz;
    if (pBone && nBone) {
      _handA.set(0, -0.08, 0.02).applyMatrix4(pBone.matrixWorld);
      _handB.set(0, -0.08, 0.02).applyMatrix4(nBone.matrixWorld);
      mx = (_handA.x + _handB.x) * 0.5;
      my = (_handA.y + _handB.y) * 0.5;
      mz = (_handA.z + _handB.z) * 0.5;
    } else {
      mx = (P.x + nx) * 0.5;
      my = P.y + 1.25 * PERSON_SCALE;
      mz = (P.z + nz) * 0.5;
    }
    spawnSparks(mx, my, mz, 12, 0xffeb3b);
    const fx = GameState.fx || (GameState.fx = {});
    fx.shake = Math.min(1, (fx.shake || 0) + 0.10);
    fx.hitstop = Math.max(fx.hitstop || 0, 0.024);

    setF(n.m, 1);
    bubble(n.m, 1);
    n.m.bt = 4.0;
    setF(pm, 1);

    if (!n.raceRival && !n.offroadRival) {
      const name = getNpcDisplayName(n);
      if (d.mode === 'follow') {
        entCtx._say('🤝 Dap con ' + name + ' · ¡te sigue!');
      } else {
        entCtx._say('🤝 Dap con ' + name + ' · se queda acá');
      }
    }
  }

  if (u >= 1) {
    if (n.offroadRival) {
      runtime.dap = null;
      entCtx._say('🤝 ¡Trato hecho! Acomodando en la largada del Circuito Off-Road...');
      GameState.hooks.onOffroadRaceDapComplete?.(n.offroadLevel);
      return;
    }
    if (n.raceRival) {
      runtime.dap = null;
      entCtx._say('🤝 ¡Trato hecho! Acomodando los autos en la calle...');
      GameState.hooks.onStreetRaceDapComplete?.(n.raceId);
      return;
    }
    const name = getNpcDisplayName(n);
    if (d.mode === 'follow') {
      const prev = runtime.companion;
      if (prev && prev !== n) {
        releaseCompanion(prev, false);
        entCtx._say('🤝 ' + getNpcDisplayName(prev) + ' se quedó esperando · ahora te sigue ' + name);
      }
      runtime.companion = n;
      const c = ensureCompState(n);
      c.state = 'follow';
      c.veh = null;
      c.insideRoom = G.inside;
      c.stuckT = 0;
      c.lastX = n.x;
      c.lastZ = n.z;
      n._inInterior = G.inside;
      reparentNpc(n, G.inside >= 0 ? INTERIORS_ROOT : WORLD_ROOT);
    } else {
      releaseCompanion(n, false);
    }
    runtime.dap = null;
  }
}

/* ---------- Selección de amenazas para defender al jugador ---------- */
function getTargetPos(kind, ref) {
  if (!ref) return null;
  if (kind === 'turro') return { x: ref.position.x, z: ref.position.z, y: ref.position.y };
  return { x: ref.x, z: ref.z, y: getGroundY(ref.x, ref.z) };
}

function isCombatTargetValid(kind, ref, trRef) {
  const { G, P, runtime } = GameState;
  if (!ref) return false;
  if (kind === 'zombie') {
    const zp = runtime.zombiePlane;
    if (G.inside !== 10 || !zp || !zp.active) return false;
    if (ref.dead || ref.dn > 0 || !ref.m || RagdollSystem.isActive(ref.m)) return false;
    return Math.hypot(ref.x - P.x, ref.z - P.z) < COMP_FIGHT_DROP_R;
  }
  if (kind === 'turro') {
    if (G.inside >= 0 || !trRef || trRef.ang <= 0) return false;
    if (ref.dn > 0 || RagdollSystem.isActive(ref)) return false;
    return Math.hypot(ref.position.x - P.x, ref.position.z - P.z) < COMP_FIGHT_DROP_R;
  }
  if (kind === 'boss') {
    if (G.inside >= 0 || ref.dead || !ref.aggro || ref.dn > 0 || RagdollSystem.isActive(ref.m)) return false;
    return Math.hypot(ref.x - P.x, ref.z - P.z) < COMP_FIGHT_DROP_R;
  }
  if (kind === 'thief') {
    if (G.inside >= 0 || !ref.th || ref.arr > 0 || ref.dn > 0 || RagdollSystem.isActive(ref.m)) return false;
    return Math.hypot(ref.x - P.x, ref.z - P.z) < COMP_FIGHT_DROP_R;
  }
  if (kind === 'officer') {
    if (G.inside >= 0 || ref._remove || !ref.chasePlayer || ref.dn > 0 || RagdollSystem.isActive(ref.m)) return false;
    return Math.hypot(ref.x - P.x, ref.z - P.z) < COMP_FIGHT_DROP_R;
  }
  return false;
}

function findThreatNearPlayer() {
  const { G, P, runtime, world } = GameState;
  if (G.inside === 10) {
    const zp = runtime.zombiePlane;
    if (!zp || !zp.active || !Array.isArray(zp.zombies)) return null;
    let bestZ = null;
    let bestD = COMP_FIGHT_SCAN_R;
    for (let i = 0; i < zp.zombies.length; i++) {
      const z = zp.zombies[i];
      if (!z || z.dead || z.dn > 0 || !z.m || RagdollSystem.isActive(z.m)) continue;
      const d = Math.hypot(z.x - P.x, z.z - P.z);
      if (d < bestD) { bestD = d; bestZ = z; }
    }
    return bestZ ? { kind: 'zombie', ref: bestZ, trRef: null } : null;
  }
  if (G.inside >= 0) return null;

  let bestKind = '';
  let bestRef = null;
  let bestTr = null;
  let bestD = COMP_FIGHT_SCAN_R;

  /* 1. Turros agresivos */
  for (let i = 0; i < world.TUR.length; i++) {
    const tr = world.TUR[i];
    if (!tr || tr.ang <= 0) continue;
    for (let j = 0; j < tr.ps.length; j++) {
      const g = tr.ps[j];
      if (!g || g.dn > 0 || RagdollSystem.isActive(g)) continue;
      const d = Math.hypot(g.position.x - P.x, g.position.z - P.z);
      if (d < bestD) { bestD = d; bestKind = 'turro'; bestRef = g; bestTr = tr; }
    }
  }

  /* 2. El Reja (si está hostil) y ladrones */
  for (let i = 0; i < world.npcs.length; i++) {
    const n = world.npcs[i];
    if (n._mansionBoss && !n.dead && n.aggro && !(n.dn > 0) && !RagdollSystem.isActive(n.m)) {
      const d = Math.hypot(n.x - P.x, n.z - P.z);
      if (d < bestD) { bestD = d; bestKind = 'boss'; bestRef = n; bestTr = null; }
    } else if (n.th && !(n.arr > 0) && !(n.dn > 0) && !RagdollSystem.isActive(n.m)) {
      const d = Math.hypot(n.x - P.x, n.z - P.z);
      if (d < bestD) { bestD = d; bestKind = 'thief'; bestRef = n; bestTr = null; }
    }
  }

  /* 3. Policías persiguiendo al jugador (en patrullas o sueltos) */
  for (let i = 0; i < looseOfficers.length; i++) {
    const o = looseOfficers[i];
    if (!o || o._remove || !o.chasePlayer || o.dn > 0 || RagdollSystem.isActive(o.m)) continue;
    const d = Math.hypot(o.x - P.x, o.z - P.z);
    if (d < bestD) { bestD = d; bestKind = 'officer'; bestRef = o; bestTr = null; }
  }
  for (let i = 0; i < world.cops.length; i++) {
    const o = world.cops[i].of;
    if (!o || o._remove || !o.chasePlayer || o.dn > 0 || RagdollSystem.isActive(o.m)) continue;
    const d = Math.hypot(o.x - P.x, o.z - P.z);
    if (d < bestD) { bestD = d; bestKind = 'officer'; bestRef = o; bestTr = null; }
  }

  return bestRef ? { kind: bestKind, ref: bestRef, trRef: bestTr } : null;
}

function applyCompanionPunchHit(n, c, tgtPos) {
  const yaw = n.m.rotation.y || 0;
  const fx = Math.sin(yaw);
  const fz = Math.cos(yaw);
  const py = getGroundY(tgtPos.x, tgtPos.z) + 1.15 * PERSON_SCALE;
  const opts = { hitZone: 'chest', pointX: tgtPos.x, pointY: py, pointZ: tgtPos.z };
  if (c.targetKind === 'turro') {
    turHit(c.trRef, c.target, fx * 9.5, fz * 9.5, opts);
  } else if (c.targetKind === 'zombie') {
    hurtZombie(c.target, fx * 9.5, fz * 9.5, 34, opts);
  } else if (c.targetKind === 'boss') {
    hurt(c.target, fx * 6.0, fz * 6.0, false, 22, opts);
  } else if (c.targetKind === 'thief') {
    hurt(c.target, fx * 9.5, fz * 9.5, false, 100, opts);
  } else if (c.targetKind === 'officer') {
    hitOfficer(c.target, fx, fz, 10.5, opts);
  }
  entCtx._snd('punch');
  spawnSparks(tgtPos.x, py, tgtPos.z, 7, 0xffd54a);
}

function popCompanionOutOfVehicle(n, c, v) {
  if (v) {
    const geo = getCompPassengerGeo(v, c.backSeat);
    _probe.x = geo.doorWorldX;
    _probe.z = geo.doorWorldZ;
    hit(_probe, 0.45);
    const py = getGroundY(_probe.x, _probe.z);
    setNpcGroundPose(n, _probe.x, py, _probe.z, v.a, 1);
  } else {
    const sp = findSafeSpotNearPlayer(1.9, 1.0);
    setNpcGroundPose(n, sp.x, sp.y, sp.z, GameState.P.a, 1);
  }
  c.veh = null;
  c.state = 'follow';
  c.stageT = 0;
  c.stuckT = 0;
  c.lastX = n.x;
  c.lastZ = n.z;
}

function teleportCompanionToSeat(n, c, v) {
  c.veh = v;
  c.backSeat = isEnclosedVeh(v) && isBuberOccupyingFrontPassenger(v);
  const geo = getCompPassengerGeo(v, c.backSeat);
  c.isMoto = geo.isMoto;
  c.doorSide = geo.doorSide;
  c.armSide = geo.armSide;
  c.state = 'seated';
  c.stageT = 0;
  c.stuckT = 0;
  n.x = geo.seatWorldX;
  n.z = geo.seatWorldZ;
  n.m.position.set(geo.seatWorldX, geo.seatWorldY, geo.seatWorldZ);
  n.m.rotation.order = 'YXZ';
  n.m.rotation.set(geo.seatPitch, geo.seatYaw, geo.seatRoll);
  n.m.scale.setScalar(geo.spec.baseScale * PERSON_SCALE);
  if (n.lb) n.lb.visible = false;
  if (isEnclosedVeh(v)) setVehicleDoor(v, geo.doorSide, false, false);
}

/* ---------- Loop por frame del acompañante ---------- */
export function stepCompanion(dt) {
  const { G, P, SH, runtime } = GameState;
  const n = runtime.companion;
  if (!n || !n.m) return;
  if (n._call) return;
  if (runtime.dap && runtime.dap.npc === n) return;
  if (G.paused || SH.open) return;

  tickNpcBubble(n, dt);

  const c = ensureCompState(n);

  /* Sincronizar cambio de plano exterior <-> interior */
  const targetRoot = G.inside >= 0 ? INTERIORS_ROOT : WORLD_ROOT;
  reparentNpc(n, targetRoot);
  n._inInterior = G.inside;
  if (c.insideRoom !== G.inside) {
    c.insideRoom = G.inside;
    c.veh = null;
    c.state = 'follow';
    clearCompCombat(c);
    const sp = findSafeSpotNearPlayer(1.75, 0.9);
    setNpcGroundPose(n, sp.x, sp.y, sp.z, P.a, 1);
    n.m.visible = true;
    c.stuckT = 0;
    c.lastX = n.x;
    c.lastZ = n.z;
  }

  /* Esperar si está en ragdoll (se recupera automáticamente y retoma el seguimiento) */
  if (n.dn > 0 || RagdollSystem.isActive(n.m)) {
    if (c.state === 'seated') popCompanionOutOfVehicle(n, c, c.veh);
    return;
  }

  n.m.visible = true;

  /* 1. Vehículos: si el jugador está subiendo o manejando un vehículo en exterior */
  const targetVeh = G.inside < 0 ? (P.veh || (P.enteringVeh ? P.enteringVeh.v : null)) : null;

  if (c.state === 'seated') {
    const v = c.veh;
    if (!v || v.flipped || v.destroyed || (!P.veh && !P.enteringVeh) || (P.veh && P.veh !== v)) {
      if (!v || v.flipped || v.destroyed || c.isMoto) {
        popCompanionOutOfVehicle(n, c, v);
      } else {
        const geo = getCompPassengerGeo(v, c.backSeat);
        c.state = 'exitOpenDoor';
        c.stageT = 0;
        c.doorSide = geo.doorSide;
        c.armSide = geo.armSide;
        setVehicleDoor(v, geo.doorSide, true, true);
      }
      return;
    }
    if (isEnclosedVeh(v)) c.backSeat = isBuberOccupyingFrontPassenger(v) || !!GameState.hooks?.isFrontPassengerTaken?.(v);
    const geo = getCompPassengerGeo(v, c.backSeat);
    n.x = geo.seatWorldX;
    n.z = geo.seatWorldZ;
    n.m.position.set(geo.seatWorldX, geo.seatWorldY, geo.seatWorldZ);
    n.m.rotation.order = 'YXZ';
    n.m.rotation.set(geo.seatPitch, geo.seatYaw, geo.seatRoll);
    n.m.scale.setScalar(geo.spec.baseScale * PERSON_SCALE);
    if (n.lb) n.lb.visible = false;
    animateHumanoid(n.m, geo.isMoto ? 'sit_moto' : 'sit_car', { steer: geo.isMoto ? (v.steerAngle || 0) * 0.35 : 0 }, dt);
    return;
  }

  if (c.state === 'exitOpenDoor') {
    const v = c.veh;
    if (!v || v.flipped || v.destroyed || c.isMoto) {
      popCompanionOutOfVehicle(n, c, v);
      return;
    }
    c.stageT += dt;
    const geo = getCompPassengerGeo(v, c.backSeat);
    n.x = geo.seatWorldX;
    n.z = geo.seatWorldZ;
    n.m.position.set(geo.seatWorldX, geo.seatWorldY, geo.seatWorldZ);
    n.m.rotation.order = 'YXZ';
    n.m.rotation.set(geo.seatPitch, geo.seatYaw, geo.seatRoll);
    n.m.scale.setScalar(geo.spec.baseScale * PERSON_SCALE);
    if (n.lb) n.lb.visible = false;
    animateHumanoid(n.m, 'sit_car', { steer: 0 }, dt);
    if (c.stageT >= 0.30) {
      c.state = 'exit';
      c.stageT = 0;
      c.startX = geo.seatWorldX;
      c.startY = geo.seatWorldY;
      c.startZ = geo.seatWorldZ;
      c.startA = geo.seatYaw;
      c.startPitch = geo.seatPitch;
      c.startRoll = geo.seatRoll;
      c.startScale = geo.spec.baseScale;
      _probe.x = geo.doorWorldX;
      _probe.z = geo.doorWorldZ;
      hit(_probe, 0.42);
      c.endX = _probe.x;
      c.endZ = _probe.z;
      c.endY = getGroundY(_probe.x, _probe.z);
      c.endA = Math.atan2(_probe.x - v.x, _probe.z - v.z);
    }
    return;
  }

  if (c.state === 'exit') {
    const v = c.veh;
    if (!v || v.flipped || v.destroyed) {
      popCompanionOutOfVehicle(n, c, v);
      return;
    }
    c.stageT += dt;
    const u = cl(c.stageT / 0.40, 0, 1);
    const k = es_(u);
    const px = c.startX + (c.endX - c.startX) * k;
    const py = c.startY + (c.endY - c.startY) * k + Math.sin(u * Math.PI) * 0.11;
    const pz = c.startZ + (c.endZ - c.startZ) * k;
    const pa = c.startA + angleDiff(c.endA, c.startA) * k;
    setNpcGroundPose(n, px, py, pz, pa, c.startScale + (1 - c.startScale) * k);
    n.m.rotation.order = 'YXZ';
    n.m.rotation.set(c.startPitch * (1 - k), pa, c.startRoll * (1 - k));
    animateHumanoid(n.m, 'clip', { clip: c.armSide === 'R' ? 'CarExitR' : 'CarExitL', t: u * 0.43 }, dt);
    if (u >= 1) {
      setVehicleDoor(v, c.doorSide, false, true);
      c.state = 'closeDoor';
      c.stageT = 0;
      c.startA = c.endA;
      c.endA = Math.atan2(v.x - c.endX, v.z - c.endZ);
    }
    return;
  }

  if (c.state === 'closeDoor') {
    const v = c.veh;
    if (!v) {
      c.state = 'follow';
      return;
    }
    c.stageT += dt;
    c.startA += angleDiff(c.endA, c.startA) * (1 - Math.exp(-14 * dt));
    setNpcGroundPose(n, c.endX, getGroundY(c.endX, c.endZ), c.endZ, c.startA, 1);
    animateHumanoid(n.m, 'clip', { clip: c.armSide === 'R' ? 'DoorOpenR' : 'DoorOpenL', t: Math.max(0, 0.34 - c.stageT) }, dt);
    if (c.stageT >= 0.28) {
      c.veh = null;
      c.state = 'follow';
      c.stuckT = 0;
      c.lastX = n.x;
      c.lastZ = n.z;
    }
    return;
  }

  if (targetVeh && !targetVeh.destroyed && !targetVeh.flipped) {
    if (c.state === 'follow' || c.state === 'fight') {
      clearCompCombat(c);
      c.veh = targetVeh;
      c.state = 'walkDoor';
      c.stageT = 0;
      c.stuckT = 0;
      c.lastX = n.x;
      c.lastZ = n.z;
    } else if (c.veh !== targetVeh) {
      c.veh = targetVeh;
      c.state = 'walkDoor';
      c.stageT = 0;
      c.stuckT = 0;
    }
  } else if (c.state === 'walkDoor' || c.state === 'openDoor' || c.state === 'board') {
    c.veh = null;
    c.state = 'follow';
    n.m.scale.setScalar(PERSON_SCALE);
  }

  if (c.state === 'walkDoor') {
    const v = c.veh;
    if (!v || v.destroyed || v.flipped) { c.veh = null; c.state = 'follow'; return; }
    const back = isEnclosedVeh(v) && (isBuberOccupyingFrontPassenger(v) || !!GameState.hooks?.isFrontPassengerTaken?.(v));
    c.backSeat = back;
    const geo = getCompPassengerGeo(v, back);
    c.isMoto = geo.isMoto;
    c.doorSide = geo.doorSide;
    c.armSide = geo.armSide;

    const dx = geo.doorWorldX - n.x;
    const dz = geo.doorWorldZ - n.z;
    const dist = Math.hypot(dx, dz);
    const vSpd = Math.hypot(v.vx || 0, v.vz || 0);

    /* Failsafe: si el jugador acelera lejos o se traba, aparece directo en el asiento */
    if (dist > 18 || c.stuckT > 3.2 || (P.veh === v && vSpd > 7.5 && dist > 3.2)) {
      teleportCompanionToSeat(n, c, v);
      return;
    }

    if (dist < (vSpd > 1.5 ? 1.25 : 0.62)) {
      if (geo.isMoto) {
        c.state = 'board';
        c.stageT = 0;
        c.startX = n.x;
        c.startY = getGroundY(n.x, n.z);
        c.startZ = n.z;
        c.startA = n.m.rotation.y;
      } else {
        const dState = ensureVehicleDoors(v);
        const alreadyOpen = dState && ((geo.doorSide === 'fr' ? dState.fr.open : dState.fl.open) > 0.65);
        if (!alreadyOpen) setVehicleDoor(v, geo.doorSide, true, true);
        c.state = alreadyOpen ? 'board' : 'openDoor';
        c.stageT = 0;
        c.startX = n.x;
        c.startY = getGroundY(n.x, n.z);
        c.startZ = n.z;
        c.startA = n.m.rotation.y;
      }
      return;
    }

    const spd = dist > 5 ? 6.4 : 4.8;
    const stepD = Math.min(dist, spd * dt);
    const nx = n.x + (dx / dist) * stepD;
    const nz = n.z + (dz / dist) * stepD;
    const prevX = n.x, prevZ = n.z;
    n.x = nx; n.z = nz;
    hit(n, 0.44);
    const ny = getGroundY(n.x, n.z);
    const yaw = n.m.rotation.y + angleDiff(Math.atan2(dx, dz), n.m.rotation.y) * (1 - Math.exp(-12 * dt));
    n.ph = (n.ph || 0) + dt * spd * 1.65;
    setNpcGroundPose(n, n.x, ny, n.z, yaw, 1);
    _runParams.ph = n.ph; _runParams.speed = spd; _runParams.lockArmR = false;
    animateHumanoid(n.m, 'run', _runParams, dt);

    if (Math.hypot(n.x - prevX, n.z - prevZ) < dt * 0.6) c.stuckT += dt;
    else c.stuckT = Math.max(0, c.stuckT - dt * 0.5);
    return;
  }

  if (c.state === 'openDoor') {
    const v = c.veh;
    if (!v || v.destroyed || v.flipped) { c.veh = null; c.state = 'follow'; return; }
    if (Math.hypot(v.vx || 0, v.vz || 0) > 9.0) {
      teleportCompanionToSeat(n, c, v);
      return;
    }
    c.stageT += dt;
    const geo = getCompPassengerGeo(v, c.backSeat);
    const faceA = Math.atan2(v.x - n.x, v.z - n.z);
    const yaw = n.m.rotation.y + angleDiff(faceA, n.m.rotation.y) * (1 - Math.exp(-14 * dt));
    setNpcGroundPose(n, n.x, getGroundY(n.x, n.z), n.z, yaw, 1);
    animateHumanoid(n.m, 'clip', { clip: c.armSide === 'R' ? 'DoorOpenR' : 'DoorOpenL', t: c.stageT }, dt);
    if (c.stageT >= 0.36) {
      c.state = 'board';
      c.stageT = 0;
      c.startX = n.x;
      c.startY = getGroundY(n.x, n.z);
      c.startZ = n.z;
      c.startA = yaw;
    }
    return;
  }

  if (c.state === 'board') {
    const v = c.veh;
    if (!v || v.destroyed || v.flipped) { c.veh = null; c.state = 'follow'; n.m.scale.setScalar(PERSON_SCALE); return; }
    c.stageT += dt;
    const dur = c.isMoto ? 0.30 : 0.40;
    const u = cl(c.stageT / dur, 0, 1);
    const k = es_(u);
    const geo = getCompPassengerGeo(v, c.backSeat);
    const px = c.startX + (geo.seatWorldX - c.startX) * k;
    const py = c.startY + (geo.seatWorldY - c.startY) * k + (c.isMoto ? Math.sin(u * Math.PI) * 0.25 : 0);
    const pz = c.startZ + (geo.seatWorldZ - c.startZ) * k;
    const pa = c.startA + angleDiff(geo.seatYaw, c.startA) * k;
    n.x = px; n.z = pz;
    n.m.position.set(px, py, pz);
    n.m.rotation.order = 'YXZ';
    n.m.rotation.set(geo.seatPitch * k, pa, geo.seatRoll * k);
    n.m.scale.setScalar((1 + (geo.spec.baseScale - 1) * k) * PERSON_SCALE);
    if (n.lb) n.lb.visible = false;
    if (c.isMoto) {
      animateHumanoid(n.m, 'sit_moto', { steer: (v.steerAngle || 0) * 0.35 }, dt);
    } else {
      animateHumanoid(n.m, 'clip', { clip: c.armSide === 'R' ? 'CarEnterR' : 'CarEnterL', t: u * 0.43 }, dt);
    }
    if (u >= 1) {
      if (!c.isMoto) setVehicleDoor(v, c.doorSide, false, true);
      c.state = 'seated';
      c.stageT = 0;
    }
    return;
  }

  /* 2. Defensa en pelea (turros, ladrones, El Reja, policías persiguiendo) */
  if (c.atkCd > 0) c.atkCd = Math.max(0, c.atkCd - dt);
  if (!isCombatTargetValid(c.targetKind, c.target, c.trRef)) {
    const threat = findThreatNearPlayer();
    if (threat) {
      c.target = threat.ref;
      c.targetKind = threat.kind;
      c.trRef = threat.trRef;
      c.state = 'fight';
    } else if (c.state === 'fight') {
      clearCompCombat(c);
      c.state = 'follow';
    }
  }

  if (c.state === 'fight' && c.target) {
    const tgtPos = getTargetPos(c.targetKind, c.target);
    const dx = tgtPos.x - n.x;
    const dz = tgtPos.z - n.z;
    const dist = Math.hypot(dx, dz) || 0.001;
    const tgtYaw = Math.atan2(dx, dz);
    const yaw = n.m.rotation.y + angleDiff(tgtYaw, n.m.rotation.y) * (1 - Math.exp(-14 * dt));

    if (c.punchT > 0) {
      c.punchT = Math.max(0, c.punchT - dt);
      const pu = 1 - c.punchT / 0.38;
      setNpcGroundPose(n, n.x, getGroundY(n.x, n.z), n.z, yaw, 1);
      _punchParams.u = pu;
      _punchParams.side = c.punchSide;
      _punchParams.isMoving = false;
      _punchParams.pitch = 0;
      animateHumanoid(n.m, 'punch', _punchParams, dt);
      if (c._punchPending && pu >= 0.36) {
        c._punchPending = false;
        if (dist <= 1.95 && isCombatTargetValid(c.targetKind, c.target, c.trRef)) {
          applyCompanionPunchHit(n, c, tgtPos);
        }
      }
      return;
    }

    if (dist > 1.30) {
      const spd = 6.4;
      const stepD = Math.min(dist - 1.15, spd * dt);
      n.x += (dx / dist) * stepD;
      n.z += (dz / dist) * stepD;
      hit(n, 0.45);
      if (G.inside === 10) {
        n.x = cl(n.x, 3562.2, 3637.8);
        n.z = cl(n.z, 1962.2, 2037.8);
      }
      n.ph = (n.ph || 0) + dt * 10.6;
      setNpcGroundPose(n, n.x, getGroundY(n.x, n.z), n.z, yaw, 1);
      _runParams.ph = n.ph; _runParams.speed = spd; _runParams.lockArmR = false;
      animateHumanoid(n.m, 'run', _runParams, dt);
    } else if (c.atkCd <= 0) {
      c.atkCd = 0.78;
      c.punchT = 0.38;
      c.punchSide = c.punchSide ? 0 : 1;
      c._punchPending = true;
      setNpcGroundPose(n, n.x, getGroundY(n.x, n.z), n.z, yaw, 1);
    } else {
      setNpcGroundPose(n, n.x, getGroundY(n.x, n.z), n.z, yaw, 1);
      _idleParams.noArm = false; _idleParams.lockArmR = false; _idleParams.onPuff = null;
      animateHumanoid(n.m, 'idle', _idleParams, dt);
    }
    return;
  }

  /* 3. Seguimiento normal a pie */
  const sn = Math.sin(P.a);
  const cs = Math.cos(P.a);
  const goalX = P.x - sn * 1.65 + cs * 0.85;
  const goalZ = P.z - cs * 1.65 - sn * 0.85;
  const dPlayer = Math.hypot(P.x - n.x, P.z - n.z);

  if (dPlayer > COMP_TELEPORT_DIST) {
    const sp = findSafeSpotNearPlayer(1.9, 1.0);
    setNpcGroundPose(n, sp.x, sp.y, sp.z, P.a, 1);
    c.stuckT = 0;
    c.lastX = n.x;
    c.lastZ = n.z;
    return;
  }

  const dx = goalX - n.x;
  const dz = goalZ - n.z;
  const distGoal = Math.hypot(dx, dz);

  if (dPlayer > COMP_FOLLOW_STOP && distGoal > 0.35) {
    const run = dPlayer > COMP_FOLLOW_RUN || distGoal > 3.6;
    const spd = run ? 6.2 : 3.25;
    const stepD = Math.min(distGoal, spd * dt);
    const prevX = n.x, prevZ = n.z;
    n.x += (dx / distGoal) * stepD;
    n.z += (dz / distGoal) * stepD;
    hit(n, 0.45);
    const ny = getGroundY(n.x, n.z);
    const tgtYaw = Math.atan2(dx, dz);
    const yaw = n.m.rotation.y + angleDiff(tgtYaw, n.m.rotation.y) * (1 - Math.exp(-11 * dt));
    n.ph = (n.ph || 0) + dt * (run ? 10.2 : 6.0);
    setNpcGroundPose(n, n.x, ny, n.z, yaw, 1);
    if (run) {
      _runParams.ph = n.ph; _runParams.speed = spd; _runParams.lockArmR = false;
      animateHumanoid(n.m, 'run', _runParams, dt);
    } else {
      _walkParams.ph = n.ph; _walkParams.speed = spd; _walkParams.lockArmR = false;
      animateHumanoid(n.m, 'walk', _walkParams, dt);
    }

    if (dPlayer > 6.5 && Math.hypot(n.x - prevX, n.z - prevZ) < dt * 0.5) {
      c.stuckT += dt;
      if (c.stuckT > 2.2) {
        const sp = findSafeSpotNearPlayer(1.9, 1.0);
        setNpcGroundPose(n, sp.x, sp.y, sp.z, P.a, 1);
        c.stuckT = 0;
      }
    } else {
      c.stuckT = Math.max(0, c.stuckT - dt * 0.5);
    }
  } else {
    c.stuckT = 0;
    const lookA = Math.atan2(P.x - n.x, P.z - n.z);
    const yaw = n.m.rotation.y + angleDiff(lookA, n.m.rotation.y) * (1 - Math.exp(-4 * dt));
    setNpcGroundPose(n, n.x, getGroundY(n.x, n.z), n.z, yaw, 1);
    _idleParams.noArm = false; _idleParams.lockArmR = false; _idleParams.onPuff = null;
    animateHumanoid(n.m, 'idle', _idleParams, dt);
  }
}

export function resetCompanion() {
  const { runtime, world } = GameState;
  resetNpcCalls();
  runtime.dap = null;
  runtime.companion = null;
  for (let i = 0; i < world.npcs.length; i++) {
    const n = world.npcs[i];
    if (!isUniqueDapNpc(n)) continue;
    n._comp = null;
    n._inInterior = -1;
    if (n._origHx != null) n.hx = n._origHx;
    if (n._origHz != null) n.hz = n._origHz;
    if (n._origFace != null) n.face = n._origFace;
    reparentNpc(n, WORLD_ROOT);
    if (n.m.bb) n.m.bb.visible = false;
    n.m.bt = 0;
    n.m.scale.setScalar(PERSON_SCALE);
    resetHumanoidPose(n.m);
  }
}
