/* ===== src/entities/npcCall.js — Llamada a NPCs únicos (Gian, Alexandro, Deiongress): agarran el vehículo más cercano y manejan hasta el jugador ===== */
import { GameState, PERSON_SCALE, cl } from '../state.js';
import { WORLD_ROOT } from '../graphics.js';
import { onSlab } from '../world.js';
import {
  ensureVehicleDoors, getVehicleSeatSpec, getVehicleSeatWorldPose, hit, rayWall, setVehicleDoor
} from '../physics.js';
import { calcRoadRoute } from '../activities.js';
import { animateHumanoid, resetHumanoidPose } from '../humanoid.js';
import { RagdollSystem } from '../ragdoll.js';
import { _idleParams, _runParams, _walkParams, entCtx } from './shared.js';
import { spawnSparks } from './fx.js';

const _probe = { x: 0, z: 0 };
const _seatPose = { spec: null, x: 0, y: 0, z: 0, pitch: 0, yaw: 0, roll: 0 };
const _ctrl = { steer: 0, throttle: 0, brake: 0 };

const UNIQUE_DEFS = [
  { id: 'gian', name: 'Gian', getNpc: () => GameState.runtime.gianNpc },
  { id: 'alexandro', name: 'Alexandro', getNpc: () => GameState.runtime.alexandroNpc },
  { id: 'deiongress', name: 'Deiongress', getNpc: () => GameState.runtime.deiongressNpc },
  { id: 'portugal', name: 'Portugal', getNpc: () => GameState.runtime.portugalNpc }
];

const NEAR_SKIP_DIST = 12.0;
const ARRIVE_STOP_DIST = 9.5;
const ROUTE_REFRESH_T = 1.1;
const ROUTE_TARGET_MOVE_RECALC = 14.0;
const WALK_STUCK_TP_T = 5.5;
const DRIVE_STUCK_TP_T = 6.0;

function angleDiff(target, cur) {
  return Math.atan2(Math.sin(target - cur), Math.cos(target - cur));
}

function wrapAngle(a) {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

function isTwoWheelVeh(v) {
  return !!(v && (v.bike || v.type === 'moto'));
}

function isFlippedVeh(v) {
  if (!v || isTwoWheelVeh(v)) return false;
  return Math.abs(wrapAngle(v.roll || 0)) > 1.25;
}

function isPlayerUsingVeh(v) {
  const { P } = GameState;
  if (!v) return false;
  if (P.veh === v) return true;
  if (P.enteringVeh && P.enteringVeh.v === v) return true;
  if (P.passenger && P.passenger.veh === v) return true;
  return false;
}

function isVehClaimedByOther(v, selfNpc) {
  if (!v) return false;
  if (v._npcCaller && v._npcCaller !== selfNpc) return true;
  return false;
}

function isVehHiddenByMp(v) {
  return !!(v && v._mpHiddenBy);
}

function isVehEligible(v, selfNpc) {
  if (!v || !v.m) return false;
  if (v.bike) return false;
  if (v.destroyed || isFlippedVeh(v)) return false;
  if (v.npcDriven) return false;
  if (isPlayerUsingVeh(v)) return false;
  if (isVehClaimedByOther(v, selfNpc)) return false;
  if (isVehHiddenByMp(v)) return false;
  return true;
}

function getWorldBounds() {
  const wb = GameState.world && GameState.world.worldBounds;
  if (wb) {
    return {
      minX: wb.minX + 6,
      maxX: wb.maxX - 6,
      minZ: wb.minZ + 6,
      maxZ: wb.maxZ - 6
    };
  }
  const lim = Math.max(186, (GameState.G.lim || 190) - 4);
  return { minX: -186, maxX: lim, minZ: -186, maxZ: 186 };
}

function getCallTargetPos() {
  const { G, P } = GameState;
  if (G.inside >= 0 && G.out && Number.isFinite(G.out.x) && Number.isFinite(G.out.z)) {
    return { x: G.out.x, z: G.out.z, waitingOutside: true };
  }
  return { x: P.x, z: P.z, waitingOutside: false };
}

function getNpcInside(n) {
  return n && n._inInterior != null ? n._inInterior : -1;
}

function getNpcDefById(id) {
  for (let i = 0; i < UNIQUE_DEFS.length; i++) {
    if (UNIQUE_DEFS[i].id === id) return UNIQUE_DEFS[i];
  }
  return null;
}

function getNpcName(n) {
  if (!n) return 'NPC';
  if (n._gianNpc) return 'Gian';
  if (n._alexandroNpc) return 'Alexandro';
  if (n._deiongressNpc) return 'Deiongress';
  if (n._portugalNpc) return 'Portugal';
  return 'NPC';
}

export function isNpcCallAllowed() {
  return GameState.hooks?.isWorldAuthority ? !!GameState.hooks.isWorldAuthority() : true;
}

export function isNpcOnCall(n) {
  return !!(n && n._call);
}

function reparentToWorld(n) {
  if (!n || !n.m) return;
  if (n.m.parent !== WORLD_ROOT) WORLD_ROOT.add(n.m);
  if (n.lb && n.lb.parent !== WORLD_ROOT) WORLD_ROOT.add(n.lb);
  n._inInterior = -1;
}

function setNpcGroundPose(n, x, y, z, yaw, scaleMult = 1) {
  n.x = x;
  n.z = z;
  n.m.position.set(x, y, z);
  n.m.rotation.order = 'YXZ';
  n.m.rotation.set(0, yaw, 0);
  n.m.scale.setScalar(PERSON_SCALE * scaleMult);
  if (n.lb) {
    n.lb.position.set(x, y + 2.4 * PERSON_SCALE, z);
    n.lb.visible = n.m.visible && GameState.G.inside < 0;
  }
}

function getDriverGeo(v) {
  const spec = getVehicleSeatSpec(v);
  const cs = Math.cos(v.a);
  const sn = Math.sin(v.a);
  const isMoto = isTwoWheelVeh(v);
  let dLx = spec.doorLx;
  const dLz = spec.doorLz;
  const wX1 = v.x + cs * dLx + sn * dLz;
  const wZ1 = v.z - sn * dLx + cs * dLz;
  _probe.x = wX1;
  _probe.z = wZ1;
  const wb = getWorldBounds();
  if (_probe.x < wb.minX || _probe.x > wb.maxX || _probe.z < wb.minZ || _probe.z > wb.maxZ || hit(_probe, 0.42)) {
    dLx = -spec.doorLx;
  }
  const doorSide = dLx >= 0 ? 'fl' : 'fr';
  const armSide = doorSide === 'fr' ? 'R' : 'L';
  const doorWorldX = v.x + cs * dLx + sn * dLz;
  const doorWorldZ = v.z - sn * dLx + cs * dLz;
  const pose = getVehicleSeatWorldPose(v, spec.lx, spec.lz, _seatPose, 0);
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

function releaseVehClaim(v, n) {
  if (!v) return;
  if (!n || v._npcCaller === n) {
    v._npcCaller = null;
    v._npcCallerActive = false;
  }
}

function findNearestFreeVehicle(x, z, selfNpc) {
  const vehs = GameState.world.vehs || [];
  let best = null;
  let bestD = Infinity;
  for (let i = 0; i < vehs.length; i++) {
    const w = vehs[i];
    if (!isVehEligible(w, selfNpc)) continue;
    const d = Math.hypot(w.x - x, w.z - z);
    if (d < bestD) {
      bestD = d;
      best = w;
    }
  }
  return best;
}

function findSafeSpotNearTarget(tx, tz, minR = 2.0, maxR = 4.2) {
  const wb = getWorldBounds();
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const r = (minR + maxR) * 0.5;
    const cx = cl(tx + Math.sin(a) * r, wb.minX, wb.maxX);
    const cz = cl(tz + Math.cos(a) * r, wb.minZ, wb.maxZ);
    _probe.x = cx;
    _probe.z = cz;
    const blocked = hit(_probe, 0.48);
    if (!blocked && Math.hypot(_probe.x - cx, _probe.z - cz) < 0.35) {
      return { x: _probe.x, z: _probe.z };
    }
  }
  return { x: cl(tx + 2.4, wb.minX, wb.maxX), z: cl(tz + 2.4, wb.minZ, wb.maxZ) };
}

function getVehicleMaxSpeed(v) {
  if (!v) return 14;
  if (v.isDragon || v.isKamikaze || v.isGsxr) return 26;
  if (v.type === 'lambo' || v.type === 'huracan' || v.type === 'pagani' || v.type === 'bmw_m1' || v.type === 'corvette' || v.type === 'electric') return 24;
  if (v.type === 'cle53' || v.type === 'saveiro' || v.type === 'rolls' || v.type === 'bentley') return 20;
  if (v.type === 'bus' || v.type === 'truck') return 14;
  if (v.type === 'moto') return 20;
  return 17;
}

function finishCall(n, arrived = true, customMsg = null) {
  if (!n) return;
  const c = n._call;
  const v = c ? c.veh : null;
  if (v) {
    v.vx = 0;
    v.vz = 0;
    v.v = 0;
    v.yawVel = 0;
    v.steerAngle = 0;
    releaseVehClaim(v, n);
  }
  n._call = null;
  n.m.scale.setScalar(PERSON_SCALE);
  n.m.rotation.order = 'YXZ';
  n.m.rotation.set(0, n.m.rotation.y || 0, 0);
  if (n.lb) n.lb.visible = GameState.G.inside < 0;

  if (GameState.runtime.companion === n) {
    if (n._comp) {
      n._comp.state = 'follow';
      n._comp.veh = null;
      n._comp.stuckT = 0;
      n._comp.lastX = n.x;
      n._comp.lastZ = n.z;
    }
  } else {
    n.hx = n.x;
    n.hz = n.z;
    n.pauseT = 3.5;
    n.dir = 1;
    const tgt = getCallTargetPos();
    n.face = Math.atan2(tgt.x - n.x, tgt.z - n.z);
  }
  if (customMsg) {
    entCtx._say(customMsg);
  } else if (arrived) {
    const tgt = getCallTargetPos();
    const nm = getNpcName(n);
    entCtx._say(tgt.waitingOutside ? ('🚗 ' + nm + ' llegó y te espera afuera') : ('🚗 ' + nm + ' llegó'));
  }
}

function popDriverOutOfVeh(n, v) {
  if (v) {
    const geo = getDriverGeo(v);
    _probe.x = geo.doorWorldX;
    _probe.z = geo.doorWorldZ;
    hit(_probe, 0.45);
    const py = onSlab(_probe.x, _probe.z);
    setNpcGroundPose(n, _probe.x, py, _probe.z, v.a, 1);
    if (!geo.isMoto) setVehicleDoor(v, geo.doorSide, false, false);
  }
}

function teleportDriverNearTarget(n, c, v, tx, tz) {
  const wb = getWorldBounds();
  const routes = GameState.world && GameState.world.mapRoutes;
  const P = GameState.P;
  let bestX = cl(tx + 24, wb.minX, wb.maxX);
  let bestZ = cl(tz + 24, wb.minZ, wb.maxZ);
  let bestAng = Math.atan2(tx - bestX, tz - bestZ);
  let found = false;

  if (Array.isArray(routes) && routes.length) {
    let bestScore = Infinity;
    for (let i = 0; i < routes.length; i++) {
      const rt = routes[i];
      if (!rt || !Array.isArray(rt.pts)) continue;
      for (let j = 0; j < rt.pts.length; j++) {
        const pt = rt.pts[j];
        const px = pt[0], pz = pt[1];
        const dT = Math.hypot(px - tx, pz - tz);
        if (dT < 16 || dT > 46) continue;
        const dP = Math.hypot(px - P.x, pz - P.z);
        if (dP < 14) continue;
        _probe.x = px;
        _probe.z = pz;
        if (hit(_probe, v ? (v.r || 1.8) : 0.6)) continue;
        const score = Math.abs(dT - 26);
        if (score < bestScore) {
          bestScore = score;
          bestX = px;
          bestZ = pz;
          bestAng = Math.atan2(tx - px, tz - pz);
          found = true;
        }
      }
    }
  }

  if (!found) {
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const cx = cl(tx + Math.sin(a) * 20, wb.minX, wb.maxX);
      const cz = cl(tz + Math.cos(a) * 20, wb.minZ, wb.maxZ);
      _probe.x = cx;
      _probe.z = cz;
      if (!hit(_probe, v ? (v.r || 1.8) : 0.6)) {
        bestX = cx;
        bestZ = cz;
        bestAng = Math.atan2(tx - cx, tz - cz);
        break;
      }
    }
  }

  if (v) {
    v.x = bestX;
    v.z = bestZ;
    v.a = bestAng;
    v.vx = 0;
    v.vz = 0;
    v.v = 0;
    v.yawVel = 0;
    v.roll = 0;
    v.pitch = 0;
    v.steerAngle = 0;
    const geo = getDriverGeo(v);
    n.x = geo.seatWorldX;
    n.z = geo.seatWorldZ;
    n.m.position.set(geo.seatWorldX, geo.seatWorldY, geo.seatWorldZ);
    n.m.rotation.order = 'YXZ';
    n.m.rotation.set(geo.seatPitch, geo.seatYaw, geo.seatRoll);
    c.route = null;
    c.routeT = 0;
    c.revT = 0;
    c.stuckT = 0;
    c.severeStuckT = 0;
  } else {
    const py = onSlab(bestX, bestZ);
    setNpcGroundPose(n, bestX, py, bestZ, bestAng, 1);
    c.stuckT = 0;
    c.severeStuckT = 0;
  }
}

function computeDriverSteerAndThrottle(v, c, goalX, goalZ, desiredMaxV, isFinalStop, dt) {
  const { P, world } = GameState;
  const fwdX = Math.sin(v.a), fwdZ = Math.cos(v.a);
  const rightX = Math.cos(v.a), rightZ = -Math.sin(v.a);

  /* 1. Maniobra de reversa anti-atasco */
  if ((c.revT || 0) > 0) {
    c.revT -= dt;
    _ctrl.steer = c.revSteer || 0.48;
    _ctrl.throttle = -0.80;
    _ctrl.brake = 0;
    return _ctrl;
  }

  const dx = goalX - v.x, dz = goalZ - v.z;
  const dist = Math.hypot(dx, dz);
  const goalAng = Math.atan2(dx, dz);
  const angErr = Math.atan2(Math.sin(goalAng - v.a), Math.cos(goalAng - v.a));
  const spd = Math.hypot(v.vx || 0, v.vz || 0);

  /* Detección de atasco */
  if (desiredMaxV > 2.0 && dist > 3.8 && spd < 1.35) {
    c.stuckT = (c.stuckT || 0) + dt;
    c.severeStuckT = (c.severeStuckT || 0) + dt;
    if (c.stuckT > 0.95) {
      c.stuckT = 0;
      c.revT = 0.95;
      const rL = rayWall(v.x, v.z, Math.sin(v.a + 0.58), Math.cos(v.a + 0.58), 10, 1.0);
      const rR = rayWall(v.x, v.z, Math.sin(v.a - 0.58), Math.cos(v.a - 0.58), 10, 1.0);
      c.revSteer = rL < rR ? -0.52 : 0.52;
      c.routeT = 0;
      _ctrl.steer = c.revSteer;
      _ctrl.throttle = -0.80;
      _ctrl.brake = 0;
      return _ctrl;
    }
  } else {
    c.stuckT = Math.max(0, (c.stuckT || 0) - dt * 2.0);
    if (spd > 3.0) c.severeStuckT = Math.max(0, (c.severeStuckT || 0) - dt * 1.6);
  }

  /* Media vuelta en reversa si el objetivo está detrás y cerca */
  if (!isFinalStop && dist < 16 && Math.abs(angErr) > 2.25 && (v.v || 0) < 3.5) {
    c.revT = 0.65;
    c.revSteer = angErr > 0 ? -0.52 : 0.52;
    _ctrl.steer = c.revSteer;
    _ctrl.throttle = -0.74;
    _ctrl.brake = 0;
    return _ctrl;
  }

  /* 2. Dirección base hacia el waypoint */
  let steer = cl(angErr * 1.5, -0.58, 0.58);
  let targetV = desiredMaxV;

  /* 3. Evasión de paredes (3 rayos frontales) */
  const probeLen = cl(6.5 + Math.abs(v.v || 0) * 0.42, 7.0, 15.0);
  const dC = rayWall(v.x + fwdX * 1.4, v.z + fwdZ * 1.4, fwdX, fwdZ, probeLen, 1.1);
  const aL = v.a + 0.44, aR = v.a - 0.44;
  const dL = rayWall(v.x + fwdX * 1.1, v.z + fwdZ * 1.1, Math.sin(aL), Math.cos(aL), probeLen * 0.85, 1.1);
  const dR = rayWall(v.x + fwdX * 1.1, v.z + fwdZ * 1.1, Math.sin(aR), Math.cos(aR), probeLen * 0.85, 1.1);

  if (dL < probeLen * 0.78 || dR < probeLen * 0.78) {
    const avoidBias = ((dL - dR) / probeLen) * 0.95;
    steer = cl(steer + avoidBias, -0.58, 0.58);
  }
  if (dC < probeLen * 0.65) {
    steer = cl(steer + (dL >= dR ? 0.38 : -0.38), -0.58, 0.58);
    targetV = Math.min(targetV, Math.max(4.0, (dC / probeLen) * desiredMaxV));
  }

  /* 4. Evasión de otros vehículos y patrullas */
  const avoidCheck = (ox, oz, orad) => {
    const rx = ox - v.x, rz = oz - v.z;
    const fwdDist = rx * fwdX + rz * fwdZ;
    if (fwdDist < 1.0 || fwdDist > 13.5) return;
    const latDist = rx * rightX + rz * rightZ;
    const safeLat = orad + (v.r || 1.7) + 0.7;
    if (Math.abs(latDist) < safeLat) {
      const urgency = 1 - fwdDist / 13.5;
      const pushDir = latDist >= 0 ? 1 : -1;
      steer = cl(steer + pushDir * urgency * 0.68, -0.58, 0.58);
      if (fwdDist < 6.0 && Math.abs(latDist) < orad + 1.1) {
        targetV = Math.min(targetV, 4.5);
      }
    }
  };
  const vehs = world.vehs || [];
  for (let i = 0; i < vehs.length; i++) {
    const w = vehs[i];
    if (w === v) continue;
    if (isFinalStop && w === P.veh) continue;
    avoidCheck(w.x, w.z, w.r || 1.7);
  }
  const cops = world.cops || [];
  for (let i = 0; i < cops.length; i++) {
    const o = cops[i];
    avoidCheck(o.x, o.z, o.r || 1.9);
  }

  /* 5. Frenado natural en curvas y al acercarse al jugador */
  const turnFactor = cl(1 - Math.abs(angErr) * 0.52, 0.28, 1.0);
  targetV = Math.min(targetV, desiredMaxV * turnFactor);
  if (isFinalStop && dist < 20) {
    targetV = Math.min(targetV, Math.max(0.0, ((dist - 5.5) / 14.5) * desiredMaxV));
  }

  let throttle = 0, brake = 0;
  const curV = v.v || 0;
  if (targetV < 0.8 && curV > 0.5) {
    brake = 0.95;
  } else if (curV > targetV + 1.8) {
    brake = cl((curV - targetV) / 8.0, 0.18, 1.0);
  } else if (curV < targetV - 0.4) {
    throttle = cl((targetV - curV) / 6.0 + 0.35, 0.25, 1.0);
  } else {
    throttle = 0.18;
  }

  _ctrl.steer = steer;
  _ctrl.throttle = throttle;
  _ctrl.brake = brake;
  return _ctrl;
}

function stepNpcVehiclePhysics(v, targetSteer, throttle, brake, maxV, accelRate, dt) {
  const simDt = Math.min(dt, 0.05);
  const { P, world } = GameState;
  const cr = v.r || 1.7;
  const isMoto = isTwoWheelVeh(v);

  if (v.vx == null) { v.vx = Math.sin(v.a) * (v.v || 0); v.vz = Math.cos(v.a) * (v.v || 0); }
  if (v.steerAngle == null) v.steerAngle = 0;
  if (v.yawVel == null) v.yawVel = 0;
  if (v.roll == null) { v.roll = 0; v.rollVel = 0; v.pitch = 0; v.pitchVel = 0; }
  if (v.rollVel == null) v.rollVel = 0;
  if (v.pitchVel == null) v.pitchVel = 0;

  const fwdX = Math.sin(v.a), fwdZ = Math.cos(v.a);
  const rightX = Math.cos(v.a), rightZ = -Math.sin(v.a);
  let vLong = v.vx * fwdX + v.vz * fwdZ;
  let vLat = v.vx * rightX + v.vz * rightZ;
  const prevLong = vLong;
  const prevLat = vLat;
  const spd = Math.hypot(vLong, vLat);

  const speedSteerScale = 1 / (1 + spd * 0.026);
  const clampedSteer = cl(targetSteer, -0.58, 0.58) * speedSteerScale;
  const steerK = 1 - Math.exp(-6.2 * simDt);
  v.steerAngle += (clampedSteer - v.steerAngle) * steerK;

  let longForce = 0;
  const isBraking = brake > 0.05 || (throttle < -0.1 && vLong > 0.6) || (throttle > 0.1 && vLong < -0.6);
  if (brake > 0.05) {
    if (Math.abs(vLong) > 0.15) longForce -= Math.sign(vLong) * 32.0 * brake;
    else vLong = 0;
  } else if (isBraking) {
    longForce += Math.sign(throttle) * 28.0;
  } else if (Math.abs(throttle) > 0.05) {
    const maxRef = throttle > 0 ? Math.max(4, maxV) : 8.5;
    const speedRatio = cl(Math.abs(vLong) / maxRef, 0, 1);
    const torque = Math.max(0.24, 1.0 - 0.52 * speedRatio * speedRatio);
    longForce += throttle * (throttle > 0 ? accelRate : 11.0) * torque;
  }
  longForce += -0.0064 * vLong * Math.abs(vLong);
  if (Math.abs(vLong) > 0.05) longForce -= Math.sign(vLong) * 0.46;

  vLong += longForce * simDt;
  if (brake > 0.5 && Math.abs(vLong) < 0.3) vLong = 0;
  vLong = cl(vLong, -9.0, Math.max(6, maxV));
  const longAccel = (vLong - prevLong) / Math.max(simDt, 1e-4);

  const dirSign = vLong >= -0.2 ? 1 : -1;
  const lowSpdBlend = cl(spd / 2.2, 0, 1);
  const wbLen = v.type === 'bus' ? 4.4 : isMoto ? 1.55 : 2.68;
  const ackermannYaw = (vLong / wbLen) * Math.tan(v.steerAngle);
  const slipAngle = spd > 1.2 ? Math.atan2(vLat, Math.abs(vLong) + 0.5) : 0;
  const alignTorque = -slipAngle * 1.9 * dirSign * lowSpdBlend;
  v.yawVel += ((ackermannYaw * lowSpdBlend - v.yawVel) * 5.8 + alignTorque) * simDt;
  v.yawVel = cl(v.yawVel, -3.0, 3.0);
  if (spd < 0.12) v.yawVel *= Math.exp(-12 * simDt);
  v.a += v.yawVel * simDt;

  const nFwdX = Math.sin(v.a), nFwdZ = Math.cos(v.a);
  const nRightX = Math.cos(v.a), nRightZ = -Math.sin(v.a);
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

  v.vx = newLong * nFwdX + newLat * nRightX;
  v.vz = newLong * nFwdZ + newLat * nRightZ;
  v.v = newLong;

  /* Suspensión */
  const latAccel = (newLat - prevLat) / Math.max(simDt, 1e-4) + v.yawVel * newLong;
  const targetRoll = isMoto
    ? cl(-v.steerAngle * cl(spd / 12, 0, 1) * 0.45, -0.45, 0.45)
    : cl(latAccel * 0.0072, -0.14, 0.14);
  const targetPitch = cl(-longAccel * 0.0022, -0.075, 0.085);
  v.rollVel += ((targetRoll - v.roll) * 30 - v.rollVel * 8.0) * simDt;
  v.roll += v.rollVel * simDt;
  v.pitchVel += ((targetPitch - v.pitch) * 30 - v.pitchVel * 8.0) * simDt;
  v.pitch += v.pitchVel * simDt;

  /* Integración y colisión con muros */
  const preX = v.x, preZ = v.z;
  v.x += v.vx * simDt;
  v.z += v.vz * simDt;
  const postX = v.x, postZ = v.z;
  if (hit(v, cr)) {
    const pushX = v.x - postX, pushZ = v.z - postZ;
    const pushL = Math.hypot(pushX, pushZ);
    if (pushL > 1e-5) {
      const nx = pushX / pushL, nz = pushZ / pushL;
      const vn = v.vx * nx + v.vz * nz;
      if (vn < 0) {
        v.vx -= vn * nx * 1.12;
        v.vz -= vn * nz * 1.12;
        v.vx *= 0.72;
        v.vz *= 0.72;
      }
    } else {
      v.x = preX;
      v.z = preZ;
      v.vx *= 0.25;
      v.vz *= 0.25;
    }
    v.v = v.vx * nFwdX + v.vz * nFwdZ;
  }

  /* Límites dinámicos del mapa */
  const wb = getWorldBounds();
  if (v.x < wb.minX || v.x > wb.maxX) { v.x = cl(v.x, wb.minX, wb.maxX); v.vx *= -0.2; }
  if (v.z < wb.minZ || v.z > wb.maxZ) { v.z = cl(v.z, wb.minZ, wb.maxZ); v.vz *= -0.2; }

  /* Separación física contra otros vehículos */
  const vehs = world.vehs || [];
  for (let i = 0; i < vehs.length; i++) {
    const w = vehs[i];
    if (w === v) continue;
    const dx = w.x - v.x, dz = w.z - v.z;
    const d = Math.hypot(dx, dz);
    const minR = cr + (w.r || 1.7);
    if (d < minR && d > 0.01) {
      const nx = dx / d, nz = dz / d;
      const overlap = minR - d;
      v.x -= nx * overlap * 0.55;
      v.z -= nz * overlap * 0.55;
      if (w !== P.veh) {
        w.x = cl(w.x + nx * overlap * 0.45, wb.minX, wb.maxX);
        w.z = cl(w.z + nz * overlap * 0.45, wb.minZ, wb.maxZ);
        hit(w, w.r || 1.7);
      } else {
        P.veh.x = cl(P.veh.x + nx * overlap * 0.35, wb.minX, wb.maxX);
        P.veh.z = cl(P.veh.z + nz * overlap * 0.35, wb.minZ, wb.maxZ);
        hit(P.veh, P.veh.r || 1.7);
        P.x = P.veh.x;
        P.z = P.veh.z;
      }
      const relVn = (v.vx - (w.vx || 0)) * nx + (v.vz - (w.vz || 0)) * nz;
      if (relVn > 0) {
        v.vx -= nx * relVn * 0.65;
        v.vz -= nz * relVn * 0.65;
        if (w !== P.veh) {
          w.vx = (w.vx || 0) + nx * relVn * 0.45;
          w.vz = (w.vz || 0) + nz * relVn * 0.45;
        }
        v.v = v.vx * nFwdX + v.vz * nFwdZ;
        if (relVn > 5 && w === P.veh) {
          GameState.fx.shake = Math.min(1, (GameState.fx.shake || 0) + cl(relVn / 28, 0.08, 0.4));
          spawnSparks((v.x + w.x) * 0.5, onSlab(v.x, v.z) + 0.7, (v.z + w.z) * 0.5, 6, 0xffcc44);
        }
      }
    }
  }

  /* Separación suave contra patrullas */
  const cops = world.cops || [];
  for (let i = 0; i < cops.length; i++) {
    const o = cops[i];
    const dx = v.x - o.x, dz = v.z - o.z;
    const d = Math.hypot(dx, dz);
    const minR = cr + (o.r || 1.9);
    if (d < minR && d > 0.01) {
      const nx = dx / d, nz = dz / d;
      const push = (minR - d) * 0.5;
      v.x += nx * push; v.z += nz * push;
      o.x -= nx * push; o.z -= nz * push;
      v.vx *= 0.85; v.vz *= 0.85;
    }
  }

  /* Evitar aplastar al jugador a pie */
  if (!P.veh && GameState.G.inside < 0) {
    const dx = P.x - v.x, dz = P.z - v.z;
    const d = Math.hypot(dx, dz);
    const minR = cr + 0.7;
    if (d < minR && d > 0.01) {
      const nx = dx / d, nz = dz / d;
      P.x = cl(v.x + nx * minR, wb.minX, wb.maxX);
      P.z = cl(v.z + nz * minR, wb.minZ, wb.maxZ);
      hit(P, 0.45);
      v.vx *= 0.5;
      v.vz *= 0.5;
      v.v *= 0.5;
    }
  }
}

export function callUniqueNpc(id) {
  if (!isNpcCallAllowed()) {
    entCtx._say('⚠️ Solo el host puede llamar a los NPCs únicos');
    return false;
  }
  const def = getNpcDefById(id);
  const n = def ? def.getNpc() : null;
  if (!n || !n.m) {
    entCtx._say('⚠️ Ese NPC no está disponible ahora');
    return false;
  }
  if (n._call) {
    return cancelUniqueNpcCall(id);
  }
  if (n.dn > 0 || RagdollSystem.isActive(n.m)) {
    entCtx._say('⚠️ ' + def.name + ' está inconsciente ahora, probá en unos segundos');
    return false;
  }

  const { G, P, runtime } = GameState;
  /* Si está subido en el mismo vehículo que el jugador, ya está con vos */
  if (runtime.companion === n && n._comp && n._comp.state === 'seated' && P.veh && n._comp.veh === P.veh) {
    entCtx._say('📍 ' + def.name + ' ya va en el vehículo con vos');
    return false;
  }

  /* Si estaba en interior con vos (como acompañante) y saliste, asegurar plano exterior */
  const tgt = getCallTargetPos();
  if (getNpcInside(n) === G.inside && Math.hypot(n.x - tgt.x, n.z - tgt.z) < NEAR_SKIP_DIST) {
    entCtx._say('📍 ' + def.name + ' ya está cerca tuyo');
    return false;
  }

  /* Si era acompañante sentado en un auto del que te bajaste, sacarlo limpio primero */
  if (runtime.companion === n && n._comp && n._comp.state === 'seated') {
    const compVeh = n._comp.veh;
    if (compVeh) popDriverOutOfVeh(n, compVeh);
    n._comp.veh = null;
    n._comp.state = 'follow';
  }
  if (runtime.dap && runtime.dap.npc === n) {
    runtime.dap = null;
  }

  reparentToWorld(n);
  n.m.visible = true;
  const veh = findNearestFreeVehicle(n.x, n.z, n);
  const startPhase = veh ? 'walkVeh' : 'walkPlayer';
  if (veh) {
    veh._npcCaller = n;
    veh._npcCallerActive = false;
  }
  n._call = {
    id: def.id,
    name: def.name,
    phase: startPhase,
    veh: veh || null,
    isMoto: veh ? isTwoWheelVeh(veh) : false,
    doorSide: 'fl',
    armSide: 'L',
    stageT: 0,
    startX: 0, startY: 0, startZ: 0, startA: 0, startPitch: 0, startRoll: 0, startScale: 1,
    endX: 0, endY: 0, endZ: 0, endA: 0,
    route: null,
    routeIdx: 0,
    routeT: 0,
    lastGoalX: tgt.x,
    lastGoalZ: tgt.z,
    revT: 0,
    revSteer: 0.48,
    stuckT: 0,
    severeStuckT: 0
  };

  if (veh) {
    entCtx._say('📞 Llamaste a ' + def.name + ' · va a buscar un vehículo y maneja hasta vos');
  } else {
    entCtx._say('📞 Llamaste a ' + def.name + ' · no encontró vehículo libre, viene a pie');
  }
  return true;
}

export function cancelUniqueNpcCall(id) {
  const def = getNpcDefById(id);
  const n = def ? def.getNpc() : null;
  if (!n || !n._call) return false;
  const c = n._call;
  const v = c.veh;
  if (v && (c.phase === 'driving' || c.phase === 'exitOpenDoor' || c.phase === 'exit' || c.phase === 'board')) {
    popDriverOutOfVeh(n, v);
  }
  finishCall(n, false, '✖ Cancelaste la llamada a ' + def.name);
  return true;
}

export function getUniqueNpcCallList() {
  const allowed = isNpcCallAllowed();
  const { G, P, runtime } = GameState;
  const tgt = getCallTargetPos();
  const out = [];
  for (let i = 0; i < UNIQUE_DEFS.length; i++) {
    const def = UNIQUE_DEFS[i];
    const n = def.getNpc();
    if (!n || !n.m) {
      out.push({
        id: def.id,
        name: def.name,
        active: false,
        phase: '',
        dist: 0,
        statusText: 'No disponible',
        near: false,
        disabled: true
      });
      continue;
    }
    const c = n._call || null;
    const dist = Math.round(Math.hypot(n.x - tgt.x, n.z - tgt.z));
    const inSameCar = runtime.companion === n && n._comp && n._comp.state === 'seated' && P.veh && n._comp.veh === P.veh;
    const isNear = !c && (inSameCar || (getNpcInside(n) === G.inside && dist < NEAR_SKIP_DIST));
    const isDown = !c && (n.dn > 0 || RagdollSystem.isActive(n.m));

    let statusText = 'Disponible · ' + dist + 'm';
    let disabled = !allowed;
    if (!allowed) {
      statusText = 'Solo el host · ' + dist + 'm';
    } else if (c) {
      if (c.phase === 'walkVeh' || c.phase === 'openDoor' || c.phase === 'board') {
        statusText = 'Yendo al auto · ' + dist + 'm';
      } else if (c.phase === 'walkPlayer') {
        statusText = 'Yendo a pie · ' + dist + 'm';
      } else if (c.phase === 'exitOpenDoor' || c.phase === 'exit' || c.phase === 'closeDoor') {
        statusText = 'Bajando...';
      } else {
        statusText = 'En camino · ' + dist + 'm';
      }
      disabled = false;
    } else if (inSameCar) {
      statusText = 'En tu vehículo';
      disabled = true;
    } else if (isNear) {
      statusText = 'Cerca · ' + dist + 'm';
      disabled = true;
    } else if (isDown) {
      statusText = 'Inconsciente';
      disabled = true;
    }

    out.push({
      id: def.id,
      name: def.name,
      active: !!c,
      phase: c ? c.phase : '',
      dist,
      statusText,
      near: isNear || inSameCar,
      disabled
    });
  }
  return out;
}

function stepSingleCall(n, dt) {
  const c = n._call;
  if (!c) return;
  const { G, P } = GameState;

  /* Asegurar visibilidad en exterior */
  reparentToWorld(n);
  if (G.inside < 0) n.m.visible = true;

  /* Esperar si el NPC quedó en ragdoll fuera del vehículo */
  if (n.dn > 0 || RagdollSystem.isActive(n.m)) {
    if (c.veh && (c.phase === 'driving' || c.phase === 'board' || c.phase === 'exitOpenDoor' || c.phase === 'exit')) {
      popDriverOutOfVeh(n, c.veh);
      releaseVehClaim(c.veh, n);
      c.veh = null;
      c.phase = 'walkPlayer';
    }
    return;
  }

  /* Si el jugador se sube al vehículo reclamado, soltar el reclamo */
  if (c.veh && isPlayerUsingVeh(c.veh)) {
    const taken = c.veh;
    if (c.phase === 'driving' || c.phase === 'board' || c.phase === 'exitOpenDoor' || c.phase === 'exit') {
      popDriverOutOfVeh(n, taken);
      releaseVehClaim(taken, n);
      c.veh = null;
      finishCall(n, true, '📍 ' + c.name + ' te dejó el vehículo');
      return;
    }
    releaseVehClaim(taken, n);
    c.veh = findNearestFreeVehicle(n.x, n.z, n);
    if (c.veh) {
      c.veh._npcCaller = n;
      c.veh._npcCallerActive = false;
      c.isMoto = isTwoWheelVeh(c.veh);
      c.phase = 'walkVeh';
    } else {
      c.phase = 'walkPlayer';
    }
    c.stuckT = 0;
    c.severeStuckT = 0;
    return;
  }

  const tgt = getCallTargetPos();

  /* 1. Caminando/corriendo hacia el vehículo más cercano */
  if (c.phase === 'walkVeh') {
    const v = c.veh;
    if (!v || !v.m || v.destroyed || isFlippedVeh(v) || v.npcDriven || isVehHiddenByMp(v)) {
      if (v) releaseVehClaim(v, n);
      const next = findNearestFreeVehicle(n.x, n.z, n);
      if (next) {
        c.veh = next;
        next._npcCaller = n;
        next._npcCallerActive = false;
        c.isMoto = isTwoWheelVeh(next);
        c.stuckT = 0;
      } else {
        c.veh = null;
        c.phase = 'walkPlayer';
        c.stuckT = 0;
        c.severeStuckT = 0;
      }
      return;
    }

    const geo = getDriverGeo(v);
    c.isMoto = geo.isMoto;
    c.doorSide = geo.doorSide;
    c.armSide = geo.armSide;

    const dx = geo.doorWorldX - n.x;
    const dz = geo.doorWorldZ - n.z;
    const dist = Math.hypot(dx, dz);

    /* Si ya está más cerca del jugador que del vehículo, caminar directo */
    const dPlayer = Math.hypot(tgt.x - n.x, tgt.z - n.z);
    if (dPlayer < NEAR_SKIP_DIST) {
      releaseVehClaim(v, n);
      c.veh = null;
      finishCall(n, true);
      return;
    }
    if (dist > 30 && dist > dPlayer * 0.9) {
      releaseVehClaim(v, n);
      c.veh = null;
      c.phase = 'walkPlayer';
      c.stuckT = 0;
      c.severeStuckT = 0;
      return;
    }

    if (dist < 0.72) {
      if (geo.isMoto) {
        c.phase = 'board';
        c.stageT = 0;
        c.startX = n.x;
        c.startY = onSlab(n.x, n.z);
        c.startZ = n.z;
        c.startA = n.m.rotation.y || 0;
      } else {
        const dState = ensureVehicleDoors(v);
        const alreadyOpen = dState && ((geo.doorSide === 'fr' ? dState.fr.open : dState.fl.open) > 0.65);
        if (!alreadyOpen) setVehicleDoor(v, geo.doorSide, true, true);
        c.phase = alreadyOpen ? 'board' : 'openDoor';
        c.stageT = 0;
        c.startX = n.x;
        c.startY = onSlab(n.x, n.z);
        c.startZ = n.z;
        c.startA = n.m.rotation.y || 0;
      }
      c.stuckT = 0;
      return;
    }

    const spd = dist > 5 ? 6.2 : 4.2;
    const stepD = Math.min(dist, spd * dt);
    const prevX = n.x, prevZ = n.z;
    n.x += (dx / dist) * stepD;
    n.z += (dz / dist) * stepD;
    hit(n, 0.44);
    const yaw = n.m.rotation.y + angleDiff(Math.atan2(dx, dz), n.m.rotation.y) * (1 - Math.exp(-12 * dt));
    n.ph = (n.ph || 0) + dt * spd * 1.65;
    setNpcGroundPose(n, n.x, onSlab(n.x, n.z), n.z, yaw, 1);
    _runParams.ph = n.ph; _runParams.speed = spd; _runParams.lockArmR = false;
    animateHumanoid(n.m, 'run', _runParams, dt);

    if (Math.hypot(n.x - prevX, n.z - prevZ) < dt * 0.5) {
      c.stuckT += dt;
      if (c.stuckT > 2.6) {
        /* Si se trabó yendo al auto, subir directo al asiento */
        v._npcCallerActive = true;
        c.phase = 'driving';
        c.route = null;
        c.routeT = 0;
        c.stuckT = 0;
        c.severeStuckT = 0;
        n.x = geo.seatWorldX;
        n.z = geo.seatWorldZ;
        n.m.position.set(geo.seatWorldX, geo.seatWorldY, geo.seatWorldZ);
        n.m.rotation.order = 'YXZ';
        n.m.rotation.set(geo.seatPitch, geo.seatYaw, geo.seatRoll);
        n.m.scale.setScalar(geo.spec.baseScale * PERSON_SCALE);
        if (n.lb) n.lb.visible = false;
        if (!geo.isMoto) setVehicleDoor(v, geo.doorSide, false, false);
      }
    } else {
      c.stuckT = Math.max(0, c.stuckT - dt * 0.6);
    }
    return;
  }

  /* 2. Abriendo la puerta del conductor */
  if (c.phase === 'openDoor') {
    const v = c.veh;
    if (!v || v.destroyed || isFlippedVeh(v)) {
      if (v) releaseVehClaim(v, n);
      c.veh = null;
      c.phase = 'walkPlayer';
      return;
    }
    c.stageT += dt;
    const faceA = Math.atan2(v.x - n.x, v.z - n.z);
    const yaw = n.m.rotation.y + angleDiff(faceA, n.m.rotation.y) * (1 - Math.exp(-14 * dt));
    setNpcGroundPose(n, n.x, onSlab(n.x, n.z), n.z, yaw, 1);
    animateHumanoid(n.m, 'clip', { clip: c.armSide === 'R' ? 'DoorOpenR' : 'DoorOpenL', t: c.stageT }, dt);
    if (c.stageT >= 0.36) {
      c.phase = 'board';
      c.stageT = 0;
      c.startX = n.x;
      c.startY = onSlab(n.x, n.z);
      c.startZ = n.z;
      c.startA = yaw;
    }
    return;
  }

  /* 3. Subiendo al asiento del conductor */
  if (c.phase === 'board') {
    const v = c.veh;
    if (!v || v.destroyed || isFlippedVeh(v)) {
      if (v) releaseVehClaim(v, n);
      c.veh = null;
      c.phase = 'walkPlayer';
      n.m.scale.setScalar(PERSON_SCALE);
      return;
    }
    c.stageT += dt;
    const dur = c.isMoto ? 0.32 : 0.42;
    const u = cl(c.stageT / dur, 0, 1);
    const k = u * u * (3 - 2 * u);
    const geo = getDriverGeo(v);
    const px = c.startX + (geo.seatWorldX - c.startX) * k;
    const py = c.startY + (geo.seatWorldY - c.startY) * k + (c.isMoto ? Math.sin(u * Math.PI) * 0.25 : 0);
    const pz = c.startZ + (geo.seatWorldZ - c.startZ) * k;
    const pa = c.startA + angleDiff(geo.seatYaw, c.startA) * k;
    n.x = px;
    n.z = pz;
    n.m.position.set(px, py, pz);
    n.m.rotation.order = 'YXZ';
    n.m.rotation.set(geo.seatPitch * k, pa, geo.seatRoll * k);
    n.m.scale.setScalar((1 + (geo.spec.baseScale - 1) * k) * PERSON_SCALE);
    if (n.lb) n.lb.visible = false;
    if (c.isMoto) {
      animateHumanoid(n.m, 'sit_moto', { steer: 0 }, dt);
    } else {
      animateHumanoid(n.m, 'clip', { clip: c.armSide === 'R' ? 'CarEnterR' : 'CarEnterL', t: u * 0.43 }, dt);
    }
    if (u >= 1) {
      if (!c.isMoto) setVehicleDoor(v, c.doorSide, false, true);
      v._npcCallerActive = true;
      c.phase = 'driving';
      c.stageT = 0;
      c.route = null;
      c.routeT = 0;
      c.stuckT = 0;
      c.severeStuckT = 0;
      c.revT = 0;
    }
    return;
  }

  /* 4. Conduciendo por la red vial hasta la posición del jugador */
  if (c.phase === 'driving') {
    const v = c.veh;
    if (!v || !v.m || v.destroyed || isFlippedVeh(v)) {
      if (v) {
        popDriverOutOfVeh(n, v);
        releaseVehClaim(v, n);
      }
      c.veh = null;
      c.phase = 'walkPlayer';
      c.stuckT = 0;
      c.severeStuckT = 0;
      return;
    }

    const dxP = tgt.x - v.x;
    const dzP = tgt.z - v.z;
    const distP = Math.hypot(dxP, dzP);
    const spd = Math.hypot(v.vx || 0, v.vz || 0);

    /* ¿Llegó cerca del jugador / puerta del interior? */
    if ((distP < ARRIVE_STOP_DIST && spd < 3.0) || distP < 6.8) {
      v.vx = 0;
      v.vz = 0;
      v.v = 0;
      v.yawVel = 0;
      v.steerAngle = 0;
      v._npcCallerActive = false;
      const geo = getDriverGeo(v);
      c.doorSide = geo.doorSide;
      c.armSide = geo.armSide;
      if (geo.isMoto) {
        popDriverOutOfVeh(n, v);
        finishCall(n, true);
      } else {
        c.phase = 'exitOpenDoor';
        c.stageT = 0;
        setVehicleDoor(v, geo.doorSide, true, true);
      }
      return;
    }

    /* Failsafe suave si quedó muy trabado (~6s) */
    if (c.severeStuckT >= DRIVE_STUCK_TP_T) {
      teleportDriverNearTarget(n, c, v, tgt.x, tgt.z);
    }

    /* Calcular / refrescar ruta por calles reales */
    c.routeT = (c.routeT || 0) - dt;
    const goalMoved = Math.hypot(tgt.x - c.lastGoalX, tgt.z - c.lastGoalZ);
    if (!c.route || !c.route.length || c.routeT <= 0 || goalMoved > ROUTE_TARGET_MOVE_RECALC) {
      c.route = calcRoadRoute(v.x, v.z, tgt.x, tgt.z);
      c.routeIdx = 0;
      c.routeT = ROUTE_REFRESH_T;
      c.lastGoalX = tgt.x;
      c.lastGoalZ = tgt.z;
    }

    /* Avanzar waypoints alcanzados */
    while (c.routeIdx < c.route.length - 1) {
      const wp = c.route[c.routeIdx];
      if (Math.hypot(wp.x - v.x, wp.z - v.z) < 8.0) c.routeIdx++;
      else break;
    }

    const wp = c.route[c.routeIdx] || tgt;
    const isFinalStop = c.routeIdx >= c.route.length - 1 || distP < 24;
    const hasLOS = distP < 36 && rayWall(v.x, v.z, dxP / (distP || 1), dzP / (distP || 1), distP, 1.4) >= distP - 1.5;
    const goalX = hasLOS ? tgt.x : wp.x;
    const goalZ = hasLOS ? tgt.z : wp.z;

    const maxV = getVehicleMaxSpeed(v);
    const accelRate = isTwoWheelVeh(v) ? 16.0 : (v.type === 'bus' || v.type === 'truck') ? 9.5 : 13.5;
    const ctrl = computeDriverSteerAndThrottle(v, c, goalX, goalZ, maxV, isFinalStop || hasLOS, dt);
    stepNpcVehiclePhysics(v, ctrl.steer, ctrl.throttle, ctrl.brake, maxV, accelRate, dt);

    /* Alinear el NPC dentro del asiento del conductor */
    const geo = getDriverGeo(v);
    n.x = geo.seatWorldX;
    n.z = geo.seatWorldZ;
    n.m.position.set(geo.seatWorldX, geo.seatWorldY, geo.seatWorldZ);
    n.m.rotation.order = 'YXZ';
    n.m.rotation.set(geo.seatPitch, geo.seatYaw, geo.seatRoll);
    n.m.scale.setScalar(geo.spec.baseScale * PERSON_SCALE);
    if (n.lb) n.lb.visible = false;
    if (n.m.visible) {
      animateHumanoid(n.m, geo.isMoto ? 'sit_moto' : 'sit_car', { steer: v.steerAngle || 0 }, dt);
    }
    return;
  }

  /* 5. Fallback a pie (cuando no hay vehículo libre) */
  if (c.phase === 'walkPlayer') {
    const dest = findSafeSpotNearTarget(tgt.x, tgt.z, 2.0, 3.6);
    const dx = dest.x - n.x;
    const dz = dest.z - n.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 2.2 || Math.hypot(tgt.x - n.x, tgt.z - n.z) < 4.0) {
      finishCall(n, true);
      return;
    }

    const spd = dist > 5 ? 6.4 : 3.8;
    const stepD = Math.min(dist, spd * dt);
    const prevX = n.x, prevZ = n.z;
    n.x += (dx / dist) * stepD;
    n.z += (dz / dist) * stepD;
    hit(n, 0.45);
    const yaw = n.m.rotation.y + angleDiff(Math.atan2(dx, dz), n.m.rotation.y) * (1 - Math.exp(-11 * dt));
    n.ph = (n.ph || 0) + dt * (dist > 5 ? 10.2 : 6.4);
    setNpcGroundPose(n, n.x, onSlab(n.x, n.z), n.z, yaw, 1);
    if (n.m.visible) {
      if (dist > 5) {
        _runParams.ph = n.ph; _runParams.speed = spd; _runParams.lockArmR = false;
        animateHumanoid(n.m, 'run', _runParams, dt);
      } else {
        _walkParams.ph = n.ph; _walkParams.speed = spd; _walkParams.lockArmR = false;
        animateHumanoid(n.m, 'walk', _walkParams, dt);
      }
    }

    if (Math.hypot(n.x - prevX, n.z - prevZ) < dt * 0.5) {
      c.severeStuckT += dt;
      if (c.severeStuckT >= WALK_STUCK_TP_T) {
        teleportDriverNearTarget(n, c, null, tgt.x, tgt.z);
      }
    } else {
      c.severeStuckT = Math.max(0, c.severeStuckT - dt * 0.8);
    }
    return;
  }

  /* 6. Bajando del vehículo al llegar */
  if (c.phase === 'exitOpenDoor') {
    const v = c.veh;
    if (!v || v.destroyed || isFlippedVeh(v)) {
      popDriverOutOfVeh(n, v);
      finishCall(n, true);
      return;
    }
    c.stageT += dt;
    const geo = getDriverGeo(v);
    n.x = geo.seatWorldX;
    n.z = geo.seatWorldZ;
    n.m.position.set(geo.seatWorldX, geo.seatWorldY, geo.seatWorldZ);
    n.m.rotation.order = 'YXZ';
    n.m.rotation.set(geo.seatPitch, geo.seatYaw, geo.seatRoll);
    n.m.scale.setScalar(geo.spec.baseScale * PERSON_SCALE);
    if (n.lb) n.lb.visible = false;
    animateHumanoid(n.m, 'sit_car', { steer: 0 }, dt);
    if (c.stageT >= 0.30) {
      c.phase = 'exit';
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
      c.endY = onSlab(_probe.x, _probe.z);
      c.endA = Math.atan2(_probe.x - v.x, _probe.z - v.z);
    }
    return;
  }

  if (c.phase === 'exit') {
    const v = c.veh;
    if (!v || v.destroyed || isFlippedVeh(v)) {
      popDriverOutOfVeh(n, v);
      finishCall(n, true);
      return;
    }
    c.stageT += dt;
    const u = cl(c.stageT / 0.40, 0, 1);
    const k = u * u * (3 - 2 * u);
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
      c.phase = 'closeDoor';
      c.stageT = 0;
      c.startA = c.endA;
      c.endA = Math.atan2(v.x - c.endX, v.z - c.endZ);
    }
    return;
  }

  if (c.phase === 'closeDoor') {
    const v = c.veh;
    if (!v) {
      finishCall(n, true);
      return;
    }
    c.stageT += dt;
    c.startA += angleDiff(c.endA, c.startA) * (1 - Math.exp(-14 * dt));
    setNpcGroundPose(n, c.endX, onSlab(c.endX, c.endZ), c.endZ, c.startA, 1);
    animateHumanoid(n.m, 'clip', { clip: c.armSide === 'R' ? 'DoorOpenR' : 'DoorOpenL', t: Math.max(0, 0.34 - c.stageT) }, dt);
    if (c.stageT >= 0.28) {
      _idleParams.noArm = false; _idleParams.lockArmR = false; _idleParams.onPuff = null;
      animateHumanoid(n.m, 'idle', _idleParams, dt);
      finishCall(n, true);
    }
  }
}

export function stepNpcCalls(dt) {
  if (!isNpcCallAllowed()) return;
  const { G, SH } = GameState;
  if (G.paused || SH.open) return;
  for (let i = 0; i < UNIQUE_DEFS.length; i++) {
    const n = UNIQUE_DEFS[i].getNpc();
    if (n && n._call) {
      stepSingleCall(n, dt);
    }
  }
}

export function resetNpcCalls() {
  for (let i = 0; i < UNIQUE_DEFS.length; i++) {
    const n = UNIQUE_DEFS[i].getNpc();
    if (!n) continue;
    if (n._call && n._call.veh) {
      releaseVehClaim(n._call.veh, n);
    }
    n._call = null;
    if (n.m) {
      n.m.scale.setScalar(PERSON_SCALE);
      resetHumanoidPose(n.m);
    }
  }
  const vehs = (GameState.world && GameState.world.vehs) || [];
  for (let i = 0; i < vehs.length; i++) {
    if (vehs[i]._npcCaller || vehs[i]._npcCallerActive) {
      vehs[i]._npcCaller = null;
      vehs[i]._npcCallerActive = false;
    }
  }
}
