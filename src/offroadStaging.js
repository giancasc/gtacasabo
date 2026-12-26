/* ===== src/offroadStaging.js — Coreografía pre-carrera en vivo: tráiler, moto a pie y conducción real a la grilla ===== */
import { GameState, PERSON_SCALE, cl, es_ } from './state.js';
import { onSlab } from './world.js';
import {
  enterVehicle,
  getVehicleSeatSpec,
  getVehicleSeatWorldPose,
  hit,
  updateVehicleWheels
} from './physics.js';
import { moveWithWalls } from './vehicleDynamics.js';
import { animateHumanoid, setF } from './humanoid.js';
import {
  OFFROAD_BOOTH_SPOT,
  OFFROAD_GRID_SLOTS,
  OFFROAD_START_LINE
} from './offroadCircuitData.js';
import {
  attachBike,
  detachBike,
  getBikeHandlebarWorldGrips,
  getDoorProgress,
  getFloorHeightAt,
  getOffroadTrailer,
  getRearLatchPose,
  getStagingWaypoints,
  isBikeAttached,
  setDoorOpen
} from './offroadTrailer.js';

const _seatPoseTmp = { spec: null, x: 0, y: 0, z: 0, pitch: 0, yaw: 0, roll: 0 };
const _probe = { x: 0, y: 0, z: 0 };
const _gripLTmp = { x: 0, y: 0, z: 0 };
const _gripRTmp = { x: 0, y: 0, z: 0 };

let _say = () => {};
let _snd = () => {};

const _st = {
  active: false,
  level: 0,
  entry: null,
  playerVeh: null,
  rivalVeh: null,
  slot0: null,
  slot1: null,
  heading: 0,
  onComplete: null,
  onCancel: null,
  elapsed: 0,
  doorCloseT: -1,
  hadBikeDetached: false,

  /* Track A: NPC + Moto */
  npcPhase: 'idle', // 'walk_to_latch' | 'open_door' | 'enter_trailer' | 'walk_bike_out' | 'mount_moto' | 'drive_to_grid' | 'ready'
  npcT: 0,
  npcPh: 0,
  npcWaypoints: [],
  npcWpIdx: 0,
  npcLastStepIdx: 0,
  bikeWalkWaypoints: [],
  bikeWalkIdx: 0,
  bikeWalkSpeed: 0,
  bikeWalkSide: 1,
  bikeWalkDir: 1,
  bikeWalkOffsetLx: 0.54,
  bikeWalkOffsetLz: 0.06,
  mountStart: null,
  npcDriveWaypoints: [],
  npcDriveIdx: 0,
  npcDriveReverseT: 0,
  npcDriveReverseSteer: 1,
  npcDriveStuckT: 0,
  npcDriveLastX: 0,
  npcDriveLastZ: 0,
  npcReadyT: 0,

  /* Track B: Jugador + Auto */
  playerPhase: 'idle', // 'walk_to_car' | 'entering_car' | 'drive_to_grid' | 'ready'
  playerT: 0,
  playerPh: 0,
  playerLastStepIdx: 0,
  playerFootWaypoints: [],
  playerFootIdx: 0,
  playerFootStuckT: 0,
  playerFootLastX: 0,
  playerFootLastZ: 0,
  playerDriveWaypoints: [],
  playerDriveIdx: 0,
  playerReverseT: 0,
  playerReverseSteer: 1,
  playerStuckT: 0,
  playerLastX: 0,
  playerLastZ: 0,
  playerReadyT: 0,
  playerCtrlOut: { throttle: 0, steer: 0, handbrake: false, brakeLights: false, hold: false }
};

function wrapAng(a) {
  let x = (a || 0) % (Math.PI * 2);
  if (x > Math.PI) x -= Math.PI * 2;
  else if (x < -Math.PI) x += Math.PI * 2;
  return x;
}

function getGroundOrTrailerY(x, z, refY) {
  const deckY = getFloorHeightAt ? getFloorHeightAt(x, z) : null;
  if (deckY != null && Number.isFinite(deckY)) return deckY;
  return onSlab(x, z, refY);
}

function computeFallbackGrips(veh) {
  const isSport = !!(veh && (veh.isDragon || veh.isGsxr || veh.isKamikaze));
  const sinA = Math.sin(veh.a || 0);
  const cosA = Math.cos(veh.a || 0);
  const steer = (veh.steerAngle || 0) * 0.65;
  const gx = isSport ? 0.31 : 0.39;
  const gy = isSport ? 0.90 : 1.05;
  const gz = isSport ? 0.42 : 0.46;
  const baseY = (veh.y != null ? veh.y : getGroundOrTrailerY(veh.x, veh.z)) + gy;
  const dxSteer = Math.sin(steer) * 0.14;

  /* +X local = izquierda del conductor, -X local = derecha */
  const lLx = gx;
  const lLz = gz - dxSteer;
  const rLx = -gx;
  const rLz = gz + dxSteer;

  _gripLTmp.x = veh.x + cosA * lLx + sinA * lLz;
  _gripLTmp.y = baseY;
  _gripLTmp.z = veh.z - sinA * lLx + cosA * lLz;

  _gripRTmp.x = veh.x + cosA * rLx + sinA * rLz;
  _gripRTmp.y = baseY;
  _gripRTmp.z = veh.z - sinA * rLx + cosA * rLz;

  return { gripL: _gripLTmp, gripR: _gripRTmp };
}

function getBikeGrips(veh) {
  if (typeof getBikeHandlebarWorldGrips === 'function') {
    const res = getBikeHandlebarWorldGrips(veh);
    if (res && res.gripL && res.gripR) return res;
  }
  return computeFallbackGrips(veh);
}

function segmentNearBox(ax, az, bx, bz, cx, cz, hx, hz) {
  const steps = 8;
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const x = ax + (bx - ax) * t;
    const z = az + (bz - az) * t;
    if (Math.abs(x - cx) < hx && Math.abs(z - cz) < hz) return true;
  }
  return false;
}

function isPointInsideTrailerBox(x, z, pad = 0.6) {
  const tr = getOffroadTrailer ? getOffroadTrailer() : null;
  if (!tr || !Number.isFinite(tr.x) || !Number.isFinite(tr.z)) return false;
  const yaw = tr.yaw != null ? tr.yaw : (tr.a || 0);
  const dx = x - tr.x;
  const dz = z - tr.z;
  const cs = Math.cos(yaw);
  const sn = Math.sin(yaw);
  const lx = dx * cs - dz * sn;
  const lz = dx * sn + dz * cs;
  return Math.abs(lx) < (1.95 + pad) && lz > (-3.2 - pad) && lz < (4.4 + pad);
}

function isPointBlockedForDrive(x, z, ignoreVeh, otherVeh, extraPad = 0.4) {
  _probe.x = x;
  _probe.y = onSlab(x, z);
  _probe.z = z;
  if (hit(_probe, 1.05 + extraPad)) return true;

  /* Caseta de inscripción */
  if (OFFROAD_BOOTH_SPOT) {
    if (Math.abs(x - OFFROAD_BOOTH_SPOT.x) < 2.6 + extraPad && Math.abs(z - OFFROAD_BOOTH_SPOT.z) < 3.1 + extraPad) {
      return true;
    }
  }

  /* Tráiler y camioneta remolcadora */
  if (isPointInsideTrailerBox(x, z, 0.8 + extraPad)) return true;

  const vehs = (GameState.world && GameState.world.vehs) || [];
  for (let i = 0; i < vehs.length; i++) {
    const w = vehs[i];
    if (!w || w === ignoreVeh || w === otherVeh || w._inTrailer || w._inOffroadTrailer || w._mpHiddenBy) continue;
    const minD = (w.r || 1.6) + 1.15 + extraPad;
    if (Math.hypot(x - w.x, z - w.z) < minD) return true;
  }
  return false;
}

/* ===== Construcción de rutas limpias para NPC, Moto y Auto ===== */
function buildNpcApproachWaypoints(npcX, npcZ, latch) {
  const tr = getOffroadTrailer ? getOffroadTrailer() : null;
  const pts = [];
  if (tr && Number.isFinite(tr.x) && Number.isFinite(tr.z)) {
    const yaw = tr.yaw != null ? tr.yaw : (tr.a || 0);
    const cs = Math.cos(yaw);
    const sn = Math.sin(yaw);
    const dx = npcX - tr.x;
    const dz = npcZ - tr.z;
    const lx = dx * cs - dz * sn;
    const lz = dx * sn + dz * cs;
    /* Si el NPC está al costado o delante del tráiler, rodear la esquina trasera sin tocar la pared */
    if (lz > -2.8) {
      const sideSign = lx >= 0 ? 1 : -1;
      const cornerLx = sideSign * 2.85;
      const cornerLz = -5.65;
      pts.push({
        x: tr.x + cs * cornerLx + sn * cornerLz,
        z: tr.z - sn * cornerLx + cs * cornerLz
      });
    }
  }
  pts.push({ x: latch.x, z: latch.z });
  return pts;
}

function buildPlayerFootWaypoints(px, pz, car) {
  const pts = [];
  if (OFFROAD_BOOTH_SPOT) {
    const bx = OFFROAD_BOOTH_SPOT.x;
    const bz = OFFROAD_BOOTH_SPOT.z;
    if (segmentNearBox(px, pz, car.x, car.z, bx, bz, 2.2, 2.8)) {
      const goSouth = (pz + car.z) * 0.5 >= bz;
      pts.push({ x: bx - 2.6, z: goSouth ? bz + 3.4 : bz - 3.4 });
    }
  }
  const tr = getOffroadTrailer ? getOffroadTrailer() : null;
  if (tr && segmentNearBox(px, pz, car.x, car.z, tr.x, tr.z, 2.4, 3.6)) {
    pts.push({ x: tr.x - 3.2, z: tr.z + 5.8 });
  }
  return pts;
}

function buildDriveWaypointsToGrid(startX, startZ, slot, heading, isRivalLane) {
  const fwdX = Math.sin(heading);
  const fwdZ = Math.cos(heading);
  const pts = [];

  /* Si el vehículo arranca al este del puesto de inscripción, salir limpio al sur hacia la explanada */
  if (OFFROAD_BOOTH_SPOT && startX > OFFROAD_BOOTH_SPOT.x - 1.0 && startZ < OFFROAD_BOOTH_SPOT.z + 11.5) {
    if (isRivalLane) {
      pts.push({ x: Math.min(startX - 2.0, -172.5), z: Math.max(startZ + 8.0, 314.0), tol: 3.6 });
      pts.push({ x: -187.0, z: 325.5, tol: 4.0 });
    } else {
      pts.push({ x: -190.5, z: 311.5, tol: 3.6 });
      pts.push({ x: -198.8, z: 323.5, tol: 4.0 });
    }
  } else if (startZ < 322.0) {
    /* Lado oeste / camino de pedregullo: cada uno toma su carril sin cruzarse (player=Oeste, rival=Este) */
    const laneX = isRivalLane ? -195.5 : -199.8;
    pts.push({ x: laneX, z: Math.max(startZ + 9.0, 322.0), tol: 4.0 });
  }

  /* Corredor recto de aproximación alineado detrás del cajón de grilla */
  const farBack = 20.5;
  const midBack = 9.5;
  const farPt = { x: slot.x - fwdX * farBack, z: slot.z - fwdZ * farBack, tol: 3.8 };
  const midPt = { x: slot.x - fwdX * midBack, z: slot.z - fwdZ * midBack, tol: 2.8 };

  /* Evitar retroceder si el vehículo ya estaba muy cerca de la recta */
  const dStartToSlot = Math.hypot(slot.x - startX, slot.z - startZ);
  if (dStartToSlot > 23.0) pts.push(farPt);
  if (dStartToSlot > 11.5) pts.push(midPt);
  pts.push({ x: slot.x, z: slot.z, tol: 1.55, isFinal: true });
  return pts;
}

function seatNpcOnBikeClean(npc, veh, dt) {
  if (!npc || !npc.m || !veh) return;
  const spec = getVehicleSeatSpec(veh);
  const pose = getVehicleSeatWorldPose(veh, spec.lx, spec.lz, _seatPoseTmp);
  npc.x = pose.x;
  npc.z = pose.z;
  npc.m.visible = true;
  npc.m.position.set(pose.x, pose.y, pose.z);
  npc.m.rotation.order = 'YXZ';
  npc.m.rotation.set(pose.pitch, pose.yaw, pose.roll);
  npc.m.scale.setScalar(spec.baseScale * PERSON_SCALE);
  if (npc.lb) npc.lb.visible = false;
  animateHumanoid(npc.m, 'sit_moto', {
    steer: (veh.steerAngle || 0) * 0.8,
    sport: !!(veh.isDragon || veh.isGsxr || veh.isKamikaze)
  }, dt);
}

/* ===== TRACK A: Step del NPC y la Moto Rival ===== */
function stepNpcTrack(dt) {
  const entry = _st.entry;
  const npc = entry ? entry.npc : null;
  const rv = _st.rivalVeh;
  if (!npc || !npc.m || !rv) {
    _st.npcPhase = 'ready';
    return;
  }

  const isSport = !!(rv.isDragon || rv.isGsxr || rv.isKamikaze);
  npc.m.visible = true;
  if (npc.lb) npc.lb.visible = false;
  _st.npcT += dt;

  /* 1. Caminar desde el stand/paddock hasta la traba trasera del tráiler */
  if (_st.npcPhase === 'walk_to_latch') {
    const wp = _st.npcWaypoints[_st.npcWpIdx];
    if (!wp) {
      _st.npcPhase = 'open_door';
      _st.npcT = 0;
      setDoorOpen(true);
      _snd('click');
      return;
    }
    const dx = wp.x - npc.x;
    const dz = wp.z - npc.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 0.38 || _st.npcT > 11.0) {
      _st.npcWpIdx++;
      if (_st.npcWpIdx >= _st.npcWaypoints.length) {
        _st.npcPhase = 'open_door';
        _st.npcT = 0;
        setDoorOpen(true);
        _snd('click');
      }
      return;
    }
    const spd = 3.5;
    const stepD = Math.min(dist, spd * dt);
    npc.x += (dx / dist) * stepD;
    npc.z += (dz / dist) * stepD;
    const ny = getGroundOrTrailerY(npc.x, npc.z);
    const tgtA = Math.atan2(dx, dz);
    const curA = npc.m.rotation.y || 0;
    npc.face = wrapAng(curA + wrapAng(tgtA - curA) * (1 - Math.exp(-12 * dt)));
    npc.m.position.set(npc.x, ny, npc.z);
    npc.m.rotation.order = 'YXZ';
    npc.m.rotation.set(0, npc.face, 0);
    npc.m.scale.setScalar(PERSON_SCALE);
    _st.npcPh += dt * spd * 1.48;
    animateHumanoid(npc.m, 'walk', { ph: _st.npcPh, speed: spd }, dt);
    return;
  }

  /* 2. Abrir puerta/rampa trasera del tráiler (retrocediendo suavemente al bajar la rampa) */
  if (_st.npcPhase === 'open_door') {
    const wpsOpen = getStagingWaypoints ? getStagingWaypoints(_st.level) : null;
    const latch = (wpsOpen && wpsOpen.latch) || (getRearLatchPose ? getRearLatchPose() : null);
    const rampBot = wpsOpen ? wpsOpen.rampBottom : null;
    const dur = 1.45;
    const doorProg = getDoorProgress ? getDoorProgress() : 1;
    const u = cl(Math.max(_st.npcT / dur, doorProg * 0.94), 0, 1);

    if (latch) {
      if (rampBot && u > 0.30) {
        const backK = es_(cl((u - 0.30) / 0.70, 0, 1));
        const tgtX = latch.x + (rampBot.x - latch.x) * backK;
        const tgtZ = latch.z + (rampBot.z - latch.z) * backK;
        const stepK = 1 - Math.exp(-8 * dt);
        npc.x += (tgtX - npc.x) * stepK;
        npc.z += (tgtZ - npc.z) * stepK;
      }
      const curA = npc.m.rotation.y || 0;
      npc.face = wrapAng(curA + wrapAng(latch.yaw - curA) * (1 - Math.exp(-10 * dt)));
      npc.m.rotation.order = 'YXZ';
      npc.m.rotation.set(0, npc.face, 0);
      npc.m.position.set(npc.x, onSlab(npc.x, npc.z), npc.z);
    }
    animateHumanoid(npc.m, 'open_trailer_door', { u, height: 0.55, hand: 'both' }, dt);

    if ((_st.npcT >= dur && doorProg >= 0.92) || _st.npcT > 3.2) {
      const wps = wpsOpen;
      _st.bikeWalkSide = (wps && (wps.walkSide === -1 || wps.walkSide === 1)) ? wps.walkSide : 1;
      if (wps && wps.handlebarWalkOffset) {
        const off = wps.handlebarWalkOffset;
        const rawLx = off.localX != null ? off.localX : off.lx;
        const rawLz = off.localZ != null ? off.localZ : off.lz;
        _st.bikeWalkOffsetLx = Number.isFinite(rawLx) ? rawLx : (_st.bikeWalkSide * 0.54);
        _st.bikeWalkOffsetLz = Number.isFinite(rawLz) ? rawLz : 0.06;
      } else {
        _st.bikeWalkOffsetLx = _st.bikeWalkSide * 0.54;
        _st.bikeWalkOffsetLz = 0.06;
      }

      const enterPts = [];
      if (wps) {
        if (wps.rampBottom) enterPts.push({ x: wps.rampBottom.x, z: wps.rampBottom.z });
        if (wps.rampTop) enterPts.push({ x: wps.rampTop.x, z: wps.rampTop.z });
        if (wps.interiorApproach) {
          enterPts.push({ x: wps.interiorApproach.x, z: wps.interiorApproach.z });
        } else if (wps.bikeSlot) {
          const ba = wps.bikeSlot.yaw != null ? wps.bikeSlot.yaw : rv.a;
          const cs = Math.cos(ba);
          const sn = Math.sin(ba);
          enterPts.push({
            x: wps.bikeSlot.x + cs * _st.bikeWalkOffsetLx + sn * _st.bikeWalkOffsetLz,
            z: wps.bikeSlot.z - sn * _st.bikeWalkOffsetLx + cs * _st.bikeWalkOffsetLz
          });
        }
      } else {
        enterPts.push({ x: rv.x + Math.cos(rv.a) * _st.bikeWalkOffsetLx, z: rv.z - Math.sin(rv.a) * _st.bikeWalkOffsetLx });
      }
      _st.npcWaypoints = enterPts;
      _st.npcWpIdx = 0;
      _st.npcPhase = 'enter_trailer';
      _st.npcT = 0;
    }
    return;
  }

  /* 3. Subir la rampa y entrar al tráiler hasta el costado de la moto elegida */
  if (_st.npcPhase === 'enter_trailer') {
    const wp = _st.npcWaypoints[_st.npcWpIdx];
    const doneEnter = !wp || _st.npcT > 8.0;
    if (!doneEnter) {
      const dx = wp.x - npc.x;
      const dz = wp.z - npc.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 0.28) {
        _st.npcWpIdx++;
      } else {
        const spd = 2.4;
        const stepD = Math.min(dist, spd * dt);
        npc.x += (dx / dist) * stepD;
        npc.z += (dz / dist) * stepD;
        const ny = getGroundOrTrailerY(npc.x, npc.z);
        const tgtA = Math.atan2(dx, dz);
        const curA = npc.m.rotation.y || 0;
        npc.face = wrapAng(curA + wrapAng(tgtA - curA) * (1 - Math.exp(-12 * dt)));
        npc.m.position.set(npc.x, ny, npc.z);
        npc.m.rotation.order = 'YXZ';
        npc.m.rotation.set(0, npc.face, 0);
        npc.m.scale.setScalar(PERSON_SCALE);
        _st.npcPh += dt * spd * 1.5;
        animateHumanoid(npc.m, 'walk', { ph: _st.npcPh, speed: spd }, dt);
        return;
      }
    }

    if (doneEnter || _st.npcWpIdx >= _st.npcWaypoints.length) {
      /* Desenganchar la moto física del tráiler en su posición exacta (0 pop) */
      if (typeof detachBike === 'function') detachBike(_st.level);
      _st.hadBikeDetached = true;
      rv._inTrailer = false;
      rv._inOffroadTrailer = false;
      rv._liftY = 0;
      rv._offroadStagingManaged = true;
      rv._raceLocked = true;
      rv.npcDriven = false;
      rv._npcMounted = false;
      rv._lightsOffUntilMounted = true;
      rv.v = 0;
      rv.vx = 0;
      rv.vz = 0;
      rv.vy = 0;
      rv.yawVel = 0;
      rv.roll = 0;
      rv.pitch = 0;
      rv.steerAngle = 0;
      rv.airborne = false;

      const wps = getStagingWaypoints ? getStagingWaypoints(_st.level) : null;
      const walkPts = [];
      if (wps) {
        if (wps.rampTop) walkPts.push({ x: wps.rampTop.x, z: wps.rampTop.z, tol: 0.45 });
        if (wps.rampBottom) walkPts.push({ x: wps.rampBottom.x, z: wps.rampBottom.z, tol: 0.45 });
        if (wps.bikeExitFlat) walkPts.push({ x: wps.bikeExitFlat.x, z: wps.bikeExitFlat.z, tol: 0.42 });
      }
      if (!walkPts.length) {
        const fwdX = Math.sin(rv.a);
        const fwdZ = Math.cos(rv.a);
        walkPts.push({ x: rv.x + fwdX * 6.5, z: rv.z + fwdZ * 6.5, tol: 0.45 });
      }

      /* Determinar si sale empujando hacia adelante (+1) o hacia atrás (-1) */
      const firstPt = walkPts[0];
      const dotOut = Math.sin(rv.a) * (firstPt.x - rv.x) + Math.cos(rv.a) * (firstPt.z - rv.z);
      _st.bikeWalkDir = dotOut >= -0.25 ? 1 : -1;
      _st.bikeWalkWaypoints = walkPts;
      _st.bikeWalkIdx = 0;
      _st.bikeWalkSpeed = 0;
      _st.npcPhase = 'walk_bike_out';
      _st.npcT = 0;
    }
    return;
  }

  /* 4. Sacar la moto a pie por la rampa (al costado agarrando el manubrio) hasta quedar 100% afuera */
  if (_st.npcPhase === 'walk_bike_out') {
    const wp = _st.bikeWalkWaypoints[_st.bikeWalkIdx];
    const lastWp = _st.bikeWalkWaypoints[_st.bikeWalkWaypoints.length - 1];
    const distToExit = lastWp ? Math.hypot(lastWp.x - rv.x, lastWp.z - rv.z) : 0;

    if (!wp || _st.npcT > 12.0) {
      _st.npcPhase = 'mount_moto';
      _st.npcT = 0;
      _st.mountStart = {
        x: npc.x,
        y: npc.m.position.y,
        z: npc.z,
        a: npc.m.rotation.y
      };
      _st.doorCloseT = 2.0;
      return;
    }

    const dx = wp.x - rv.x;
    const dz = wp.z - rv.z;
    const dist = Math.hypot(dx, dz);
    if (dist < (wp.tol || 0.42)) {
      _st.bikeWalkIdx++;
      if (_st.bikeWalkIdx >= _st.bikeWalkWaypoints.length) {
        _st.bikeWalkSpeed = 0;
        rv.v = 0;
        rv.vx = 0;
        rv.vz = 0;
        rv.steerAngle = 0;
        _st.npcPhase = 'mount_moto';
        _st.npcT = 0;
        _st.mountStart = {
          x: npc.x,
          y: npc.m.position.y,
          z: npc.z,
          a: npc.m.rotation.y
        };
        _st.doorCloseT = 2.0;
        return;
      }
      return;
    }

    const wantSpd = distToExit < 1.8 ? cl(0.65 + distToExit * 0.65, 0.65, 1.85) : 1.85;
    _st.bikeWalkSpeed += (wantSpd - _st.bikeWalkSpeed) * (1 - Math.exp(-6.0 * dt));
    const stepD = Math.min(dist, _st.bikeWalkSpeed * dt);

    const moveHeading = Math.atan2(dx, dz);
    const desiredBikeA = _st.bikeWalkDir >= 0 ? moveHeading : wrapAng(moveHeading + Math.PI);
    const dA = wrapAng(desiredBikeA - rv.a);
    rv.steerAngle = cl(dA * 1.35 * _st.bikeWalkDir, -0.48, 0.48);
    rv.a = wrapAng(rv.a + cl(dA * 3.8, -1.6, 1.6) * dt);

    rv.x += (dx / dist) * stepD;
    rv.z += (dz / dist) * stepD;

    /* Altura real sobre la cubierta del tráiler, la rampa inclinada y luego el suelo plano */
    const sinA = Math.sin(rv.a);
    const cosA = Math.cos(rv.a);
    const yC = getGroundOrTrailerY(rv.x, rv.z);
    const yF = getGroundOrTrailerY(rv.x + sinA * 0.72, rv.z + cosA * 0.72);
    const yB = getGroundOrTrailerY(rv.x - sinA * 0.72, rv.z - cosA * 0.72);
    const slopePitch = cl(-Math.atan2(yF - yB, 1.44), -0.45, 0.45);
    const leanRoll = -_st.bikeWalkSide * 0.05;

    rv.y = yC;
    rv._vy = yC;
    rv.v = _st.bikeWalkSpeed * _st.bikeWalkDir;
    rv.vx = (dx / dist) * _st.bikeWalkSpeed;
    rv.vz = (dz / dist) * _st.bikeWalkSpeed;
    rv.pitch = (rv.pitch || 0) + (slopePitch - (rv.pitch || 0)) * (1 - Math.exp(-12 * dt));
    rv.roll = (rv.roll || 0) + (leanRoll - (rv.roll || 0)) * (1 - Math.exp(-10 * dt));
    rv._slopeP = 0;
    rv._slopeR = 0;

    if (rv.m) {
      rv.m.visible = true;
      rv.m.position.set(rv.x, rv.y, rv.z);
      rv.m.rotation.order = 'YXZ';
      rv.m.rotation.set(rv.pitch, rv.a, rv.roll);
      updateVehicleWheels(rv, dt, true, false);
    }

    /* Posicionar al NPC al costado de la moto agarrando el manubrio con IK */
    const lx = _st.bikeWalkOffsetLx;
    const lz = _st.bikeWalkOffsetLz;
    npc.x = rv.x + cosA * lx + sinA * lz;
    npc.z = rv.z - sinA * lx + cosA * lz;
    const npcGround = getGroundOrTrailerY(npc.x, npc.z);
    const npcY = cl(npcGround, rv.y - 0.16, rv.y + 0.18);
    npc.face = wrapAng(rv.a - _st.bikeWalkSide * 0.14);
    npc.m.position.set(npc.x, npcY, npc.z);
    npc.m.rotation.order = 'YXZ';
    npc.m.rotation.set(0, npc.face, 0);
    npc.m.scale.setScalar(PERSON_SCALE);

    _st.npcPh += dt * _st.bikeWalkSpeed * 2.15;
    const grips = getBikeGrips(rv);
    animateHumanoid(npc.m, 'push_moto', {
      ph: _st.npcPh,
      side: _st.bikeWalkSide,
      speed: _st.bikeWalkSpeed,
      walkDir: _st.bikeWalkDir,
      steer: rv.steerAngle,
      sport: isSport,
      slope: rv.pitch,
      gripL: grips ? grips.gripL : null,
      gripR: grips ? grips.gripR : null
    }, dt);
    return;
  }

  /* 5. Subirse a la moto (animación mount_moto -> sit_moto sin pop) */
  if (_st.npcPhase === 'mount_moto') {
    const dur = 0.85;
    const u = cl(_st.npcT / dur, 0, 1);
    const kUp = 1 - Math.exp(-10 * dt);
    rv.y = onSlab(rv.x, rv.z);
    rv._vy = rv.y;
    rv.pitch = (rv.pitch || 0) * (1 - kUp);
    rv.roll = (rv.roll || 0) * (1 - kUp);
    rv.steerAngle = (rv.steerAngle || 0) * (1 - kUp);
    rv.v = 0;
    rv.vx = 0;
    rv.vz = 0;
    if (rv.m) {
      rv.m.position.set(rv.x, rv.y, rv.z);
      rv.m.rotation.order = 'YXZ';
      rv.m.rotation.set(rv.pitch, rv.a, rv.roll);
    }

    const spec = getVehicleSeatSpec(rv);
    const seatPose = getVehicleSeatWorldPose(rv, spec.lx, spec.lz, _seatPoseTmp);
    const ms = _st.mountStart || { x: npc.x, y: rv.y, z: npc.z, a: npc.face };
    const moveK = es_(cl((u - 0.22) / 0.78, 0, 1));
    const nx = ms.x + (seatPose.x - ms.x) * moveK;
    const ny = ms.y + (seatPose.y - ms.y) * moveK;
    const nz = ms.z + (seatPose.z - ms.z) * moveK;
    const na = wrapAng(ms.a + wrapAng(seatPose.yaw - ms.a) * moveK);
    const sc = (1 + (spec.baseScale - 1) * moveK) * PERSON_SCALE;

    npc.x = nx;
    npc.z = nz;
    npc.m.position.set(nx, ny, nz);
    npc.m.rotation.order = 'YXZ';
    npc.m.rotation.set(seatPose.pitch * moveK, na, seatPose.roll * moveK);
    npc.m.scale.setScalar(sc);
    animateHumanoid(npc.m, 'mount_moto', {
      u,
      side: _st.bikeWalkSide,
      sport: isSport,
      steer: 0
    }, dt);

    if (u >= 0.72) {
      rv.npcDriven = true;
      rv._npcMounted = true;
      rv._lightsOffUntilMounted = false;
    }

    if (u >= 1) {
      rv.npcDriven = true;
      rv._npcMounted = true;
      rv._lightsOffUntilMounted = false;
      _st.npcDriveWaypoints = buildDriveWaypointsToGrid(rv.x, rv.z, _st.slot1, _st.heading, true);
      _st.npcDriveIdx = 0;
      _st.npcDriveReverseT = 0;
      _st.npcDriveStuckT = 0;
      _st.npcDriveLastX = rv.x;
      _st.npcDriveLastZ = rv.z;
      _st.npcPhase = 'drive_to_grid';
      _st.npcT = 0;
      _snd('click');
    }
    return;
  }

  /* 6. Conducción REAL en moto hasta la línea de salida (slot1) */
  if (_st.npcPhase === 'drive_to_grid') {
    stepRealRivalMotoDrive(dt);
    seatNpcOnBikeClean(npc, rv, dt);
    return;
  }

  /* 7. Listo en grilla esperando al jugador */
  if (_st.npcPhase === 'ready') {
    _st.npcReadyT += dt;
    const kHold = 1 - Math.exp(-10 * dt);
    rv.v *= Math.exp(-12 * dt);
    rv.vx *= Math.exp(-12 * dt);
    rv.vz *= Math.exp(-12 * dt);
    if (Math.abs(rv.v) < 0.05) { rv.v = 0; rv.vx = 0; rv.vz = 0; }
    rv.a = wrapAng(rv.a + wrapAng(_st.heading - rv.a) * (1 - Math.exp(-4.5 * dt)));
    rv.roll = (rv.roll || 0) * (1 - kHold);
    rv.pitch = (rv.pitch || 0) * (1 - kHold);
    rv.steerAngle = (rv.steerAngle || 0) * (1 - kHold);
    rv.y = onSlab(rv.x, rv.z);
    rv._vy = rv.y;
    if (rv.m) {
      rv.m.position.set(rv.x, rv.y, rv.z);
      rv.m.rotation.order = 'YXZ';
      rv.m.rotation.set(rv.pitch, rv.a, rv.roll);
      updateVehicleWheels(rv, dt, true, false);
    }
    seatNpcOnBikeClean(npc, rv, dt);
  }
}

/* Física REAL de conducción para la moto rival yendo a la grilla de largada */
function stepRealRivalMotoDrive(dt) {
  const rv = _st.rivalVeh;
  const pv = _st.playerVeh;
  const slot = _st.slot1;
  if (!rv || !slot) {
    _st.npcPhase = 'ready';
    return;
  }

  const simDt = Math.min(dt, 0.05);
  const sinA = Math.sin(rv.a);
  const cosA = Math.cos(rv.a);
  const rightX = cosA;
  const rightZ = -sinA;
  let vLong = (rv.vx || 0) * sinA + (rv.vz || 0) * cosA;
  let vLat = (rv.vx || 0) * rightX + (rv.vz || 0) * rightZ;

  /* Avanzar waypoints */
  let wp = _st.npcDriveWaypoints[_st.npcDriveIdx];
  while (wp && !wp.isFinal && Math.hypot(wp.x - rv.x, wp.z - rv.z) < (wp.tol || 3.8)) {
    _st.npcDriveIdx++;
    wp = _st.npcDriveWaypoints[_st.npcDriveIdx];
  }
  if (!wp) wp = { x: slot.x, z: slot.z, isFinal: true };

  const distToSlot = Math.hypot(slot.x - rv.x, slot.z - rv.z);
  const slotFwdX = Math.sin(_st.heading);
  const slotFwdZ = Math.cos(_st.heading);
  const alongSlot = (rv.x - slot.x) * slotFwdX + (rv.z - slot.z) * slotFwdZ;
  const latSlot = Math.abs((rv.x - slot.x) * slotFwdZ - (rv.z - slot.z) * slotFwdX);

  /* Verificar llegada limpia al cajón de grilla */
  const arrived = (distToSlot < 1.35 && Math.abs(vLong) < 1.1) ||
    (wp.isFinal && alongSlot > -0.6 && alongSlot < 2.2 && latSlot < 2.2 && Math.abs(vLong) < 1.1);
  if (arrived) {
    rv.v = 0;
    rv.vx = 0;
    rv.vz = 0;
    rv.yawVel = 0;
    _st.npcPhase = 'ready';
    _st.npcReadyT = 0;
    return;
  }

  /* Detección de atascamiento -> maniobra breve de reversa real */
  if (Math.hypot(rv.x - _st.npcDriveLastX, rv.z - _st.npcDriveLastZ) > 0.45) {
    _st.npcDriveLastX = rv.x;
    _st.npcDriveLastZ = rv.z;
    _st.npcDriveStuckT = 0;
  } else {
    _st.npcDriveStuckT += simDt;
    if (_st.npcDriveStuckT > 1.35 && _st.npcDriveReverseT <= 0) {
      _st.npcDriveReverseT = 1.0;
      const toWpA = Math.atan2(wp.x - rv.x, wp.z - rv.z);
      _st.npcDriveReverseSteer = wrapAng(toWpA - rv.a) >= 0 ? -1 : 1;
      _st.npcDriveStuckT = 0;
    }
  }

  /* Ángulo objetivo (alineando suavemente al heading final en los últimos metros) */
  let tgtX = wp.x;
  let tgtZ = wp.z;
  let tgtHeading = Math.atan2(tgtX - rv.x, tgtZ - rv.z);
  if (wp.isFinal && distToSlot < 4.5 && alongSlot < 0) {
    const blend = cl(1 - distToSlot / 4.5, 0, 0.55);
    tgtHeading = wrapAng(tgtHeading + wrapAng(_st.heading - tgtHeading) * blend);
  }
  const angErr = wrapAng(tgtHeading - rv.a);

  /* Separación suave del auto del jugador si se cruzan saliendo del paddock */
  let yieldMul = 1.0;
  let avoidSteer = 0;
  if (pv && !pv._inTrailer && !pv._inOffroadTrailer) {
    const dpX = pv.x - rv.x;
    const dpZ = pv.z - rv.z;
    const dp = Math.hypot(dpX, dpZ);
    if (dp < 7.2 && dp > 0.1) {
      const ahead = (dpX * sinA + dpZ * cosA) / dp;
      const side = (dpX * rightX + dpZ * rightZ) / dp;
      if (ahead > 0.25) {
        yieldMul = dp < 4.2 ? 0.15 : 0.52;
        avoidSteer = side >= 0 ? 0.35 : -0.35;
      }
    }
  }

  let desiredSpd = 0;
  let desiredSteer = 0;
  if (_st.npcDriveReverseT > 0) {
    _st.npcDriveReverseT = Math.max(0, _st.npcDriveReverseT - simDt);
    desiredSpd = -3.0;
    desiredSteer = _st.npcDriveReverseSteer * 0.45;
  } else if (Math.abs(angErr) > 1.85 && distToSlot > 3.5) {
    desiredSpd = -2.8;
    desiredSteer = (angErr >= 0 ? -1 : 1) * 0.48;
  } else {
    const turnSharp = Math.abs(angErr);
    const cruiseSpd = turnSharp > 0.70 ? 5.2 : turnSharp > 0.32 ? 8.6 : 13.5;
    const brakeDist = wp.isFinal ? Math.max(0, distToSlot - 0.25) : 999;
    const vStop = Math.sqrt(2 * 4.2 * brakeDist);
    desiredSpd = Math.min(cruiseSpd, vStop) * yieldMul;
    if (wp.isFinal && alongSlot > 0.3 && distToSlot < 3.0) desiredSpd = 0;
    desiredSteer = cl(angErr * 1.3 + avoidSteer, -0.58, 0.58);
  }

  /* Dinámica real de moto: aceleración/freno, dirección Ackermann, agarre lateral e inclinación */
  const maxSteer = 0.58 / (1 + Math.abs(vLong) * 0.028);
  const clampedSteer = cl(desiredSteer, -maxSteer, maxSteer);
  rv.steerAngle = (rv.steerAngle || 0) + (clampedSteer - (rv.steerAngle || 0)) * (1 - Math.exp(-12 * simDt));

  const accelRate = 11.5;
  const brakeRate = 15.0;
  if (vLong < desiredSpd) {
    vLong = Math.min(desiredSpd, vLong + accelRate * simDt);
  } else {
    vLong = Math.max(desiredSpd, vLong - brakeRate * simDt);
  }

  const wheelbase = 1.48;
  const ackYaw = (vLong / wheelbase) * Math.tan(rv.steerAngle);
  rv.yawVel = (rv.yawVel || 0) + (cl(ackYaw, -2.6, 2.6) - (rv.yawVel || 0)) * (1 - Math.exp(-11 * simDt));
  rv.a = wrapAng(rv.a + rv.yawVel * simDt);

  const nSin = Math.sin(rv.a);
  const nCos = Math.cos(rv.a);
  const nRx = nCos;
  const nRz = -nSin;

  vLat *= Math.exp(-14 * simDt);
  rv.vx = vLong * nSin + vLat * nRx;
  rv.vz = vLong * nCos + vLat * nRz;
  rv.v = vLong;

  moveWithWalls(rv, simDt, hit);
  rv.v = rv.vx * nSin + rv.vz * nCos;

  /* Altura del terreno + inclinación de pendiente y curvas */
  const gy = onSlab(rv.x, rv.z);
  const yF = onSlab(rv.x + nSin * 0.78, rv.z + nCos * 0.78);
  const yB = onSlab(rv.x - nSin * 0.78, rv.z - nCos * 0.78);
  const tgtPitch = cl(-Math.atan2(yF - yB, 1.56), -0.35, 0.35);
  const tgtRoll = cl(-rv.steerAngle * cl(Math.abs(rv.v) / 12, 0, 1) * 0.56, -0.44, 0.44);
  const kAtt = 1 - Math.exp(-10 * simDt);
  rv.y = gy;
  rv._vy = gy;
  rv.vy = 0;
  rv.airborne = false;
  rv.pitch = (rv.pitch || 0) + (tgtPitch - (rv.pitch || 0)) * kAtt;
  rv.roll = (rv.roll || 0) + (tgtRoll - (rv.roll || 0)) * kAtt;
  rv._slopeP = 0;
  rv._slopeR = 0;
  if (rv.m) {
    rv.m.position.set(rv.x, rv.y, rv.z);
    rv.m.rotation.order = 'YXZ';
    rv.m.rotation.set(rv.pitch, rv.a, rv.roll);
    updateVehicleWheels(rv, simDt, true, false);
  }
}

/* ===== TRACK B: Jugador caminando al auto, subiéndose y conduciendo con física real ===== */
export function stepOffroadStagingPlayerOnFoot(dt) {
  if (!_st.active || _st.playerPhase !== 'walk_to_car') return false;
  const { P, runtime, hooks } = GameState;
  const pm = runtime.pm;
  const car = _st.playerVeh;
  if (!car || P.veh === car) {
    _st.playerPhase = 'drive_to_grid';
    return false;
  }

  _st.playerT += dt;
  const wp = _st.playerFootWaypoints[_st.playerFootIdx];
  const tx = wp ? wp.x : car.x;
  const tz = wp ? wp.z : car.z;
  const dx = tx - P.x;
  const dz = tz - P.z;
  const dist = Math.hypot(dx, dz);
  const distCar = Math.hypot(car.x - P.x, car.z - P.z);

  /* En cuanto tiene línea limpia cerca del auto, usar enterVehicle real (puerta + animación) */
  if (!wp && distCar < 6.2) {
    P.vx = 0;
    P.vz = 0;
    enterVehicle(car);
    if (P.enteringVeh) {
      _st.playerPhase = 'entering_car';
      _st.playerT = 0;
      return false;
    }
  }

  if (wp && dist < 0.7) {
    _st.playerFootIdx++;
    return true;
  }

  /* Protección por si el jugador se traba con algún borde */
  if (Math.hypot(P.x - _st.playerFootLastX, P.z - _st.playerFootLastZ) > 0.25) {
    _st.playerFootLastX = P.x;
    _st.playerFootLastZ = P.z;
    _st.playerFootStuckT = 0;
  } else {
    _st.playerFootStuckT += dt;
    if (_st.playerFootStuckT > 2.2) {
      _st.playerFootWaypoints.length = 0;
      enterVehicle(car);
      if (P.enteringVeh) {
        _st.playerPhase = 'entering_car';
        _st.playerT = 0;
        return false;
      }
    }
  }

  const spd = 4.9;
  const invD = dist > 1e-4 ? 1 / dist : 0;
  const vx = dx * invD * spd;
  const vz = dz * invD * spd;
  P.vx = vx;
  P.vz = vz;
  P.vy = 0;
  P.x += vx * dt;
  P.z += vz * dt;
  hit(P, 0.45);
  P.y = onSlab(P.x, P.z, P.y);

  const tgtA = Math.atan2(dx, dz);
  P.a = wrapAng(P.a + wrapAng(tgtA - P.a) * (1 - Math.exp(-14 * dt)));
  P.ph = (P.ph || 0) + dt * spd * 1.45;
  const stepIdx = Math.floor(P.ph / Math.PI);
  if (stepIdx !== _st.playerLastStepIdx) {
    _st.playerLastStepIdx = stepIdx;
    hooks?.onStep?.(false);
  }
  if (pm) {
    pm.position.set(P.x, P.y, P.z);
    pm.rotation.set(0, P.a, 0);
    animateHumanoid(pm, 'walk', { ph: P.ph, speed: spd, lockArmR: false }, dt);
  }
  return true;
}

/* Hook llamado por src/physics.js: alimenta pedales, freno y volante REALES al motor físico del auto del jugador */
export function getOffroadStagingControl(v, dt) {
  if (!_st.active || !v || v !== _st.playerVeh) return null;
  const out = _st.playerCtrlOut;
  out.throttle = 0;
  out.steer = 0;
  out.handbrake = false;
  out.brakeLights = false;
  out.hold = false;

  if (_st.playerPhase === 'walk_to_car' || _st.playerPhase === 'entering_car') {
    out.handbrake = true;
    out.brakeLights = true;
    out.hold = true;
    return out;
  }

  const slot = _st.slot0;
  if (!slot) {
    _st.playerPhase = 'ready';
    out.handbrake = true;
    out.brakeLights = true;
    out.hold = true;
    return out;
  }

  const simDt = Math.min(dt || 0.016, 0.05);
  const sinA = Math.sin(v.a);
  const cosA = Math.cos(v.a);
  const rightX = cosA;
  const rightZ = -sinA;
  const vLong = (v.vx || 0) * sinA + (v.vz || 0) * cosA;
  const spd = Math.hypot(v.vx || 0, v.vz || 0);

  if (_st.playerPhase === 'ready') {
    _st.playerReadyT += simDt;
    out.throttle = vLong > 0.25 ? -0.6 : (vLong < -0.25 ? 0.6 : 0);
    out.steer = 0;
    out.handbrake = true;
    out.brakeLights = true;
    out.hold = true;
    /* Ajuste mínimo de orientación ya detenido sobre la línea */
    if (spd < 0.25) {
      const yawErr = wrapAng(_st.heading - v.a);
      if (Math.abs(yawErr) > 0.005 && Math.abs(yawErr) < 0.75) {
        v.a = wrapAng(v.a + yawErr * (1 - Math.exp(-3.2 * simDt)));
      }
    }
    return out;
  }

  /* Avanzar waypoints */
  let wp = _st.playerDriveWaypoints[_st.playerDriveIdx];
  while (wp && !wp.isFinal && Math.hypot(wp.x - v.x, wp.z - v.z) < (wp.tol || 3.8)) {
    _st.playerDriveIdx++;
    wp = _st.playerDriveWaypoints[_st.playerDriveIdx];
  }
  if (!wp) wp = { x: slot.x, z: slot.z, isFinal: true };

  const distToSlot = Math.hypot(slot.x - v.x, slot.z - v.z);
  const slotFwdX = Math.sin(_st.heading);
  const slotFwdZ = Math.cos(_st.heading);
  const alongSlot = (v.x - slot.x) * slotFwdX + (v.z - slot.z) * slotFwdZ;
  const latSlot = Math.abs((v.x - slot.x) * slotFwdZ - (v.z - slot.z) * slotFwdX);

  /* ¿Llegó a la línea de salida? */
  const inSlotZone = distToSlot < 1.65 || (wp.isFinal && alongSlot > -0.8 && alongSlot < 2.4 && latSlot < 2.4);
  if (inSlotZone && spd < 0.55) {
    _st.playerPhase = 'ready';
    _st.playerReadyT = 0;
    out.handbrake = true;
    out.brakeLights = true;
    out.hold = true;
    return out;
  }

  /* Frenado final dentro de la zona del cajón */
  if (inSlotZone) {
    out.throttle = vLong > 0.15 ? -0.78 : (vLong < -0.15 ? 0.78 : 0);
    out.handbrake = spd < 2.2;
    out.brakeLights = true;
    const yawErr = wrapAng(_st.heading - v.a);
    out.steer = cl(-yawErr * 1.2, -0.6, 0.6);
    return out;
  }

  /* Ángulo objetivo */
  let tgtHeading = Math.atan2(wp.x - v.x, wp.z - v.z);
  if (wp.isFinal && distToSlot < 6.0 && alongSlot < 0) {
    const blend = cl(1 - distToSlot / 6.0, 0, 0.45);
    tgtHeading = wrapAng(tgtHeading + wrapAng(_st.heading - tgtHeading) * blend);
  }
  const angErr = wrapAng(tgtHeading - v.a);

  /* Detección de obstáculo frontal o atascamiento -> maniobra real de marcha atrás (3-point turn) */
  if (Math.hypot(v.x - _st.playerLastX, v.z - _st.playerLastZ) > 0.4) {
    _st.playerLastX = v.x;
    _st.playerLastZ = v.z;
    _st.playerStuckT = 0;
  } else {
    _st.playerStuckT += simDt;
  }

  const probeDist = 3.1;
  const frontBlocked = _st.playerReverseT <= 0 &&
    isPointBlockedForDrive(v.x + sinA * probeDist, v.z + cosA * probeDist, v, _st.rivalVeh, 0.25);

  if (_st.playerReverseT <= 0 && (
    _st.playerStuckT > 1.05 ||
    (frontBlocked && spd < 3.0) ||
    (Math.abs(angErr) > 1.85 && distToSlot > 4.0)
  )) {
    _st.playerReverseT = 1.35;
    _st.playerReverseSteer = angErr >= 0 ? 1 : -1;
    _st.playerStuckT = 0;
  }

  if (_st.playerReverseT > 0) {
    _st.playerReverseT = Math.max(0, _st.playerReverseT - simDt);
    /* Terminar reversa antes si ya encaró suficientemente hacia el waypoint */
    if (Math.abs(angErr) < 1.05 && !frontBlocked && _st.playerReverseT < 0.7) {
      _st.playerReverseT = 0;
    } else {
      /* En reversa (vLong < 0), el signo de dirección Ackermann se invierte */
      out.steer = cl(_st.playerReverseSteer * 0.95, -1, 1);
      out.throttle = vLong > -3.6 ? -0.58 : 0.1;
      out.brakeLights = vLong > 0.2;
      return out;
    }
  }

  /* Ceder paso suavemente si la moto rival cruza justo adelante */
  let yieldMul = 1.0;
  let avoidSteer = 0;
  const rv = _st.rivalVeh;
  if (rv && !rv._inTrailer && !rv._inOffroadTrailer) {
    const drX = rv.x - v.x;
    const drZ = rv.z - v.z;
    const dr = Math.hypot(drX, drZ);
    if (dr < 7.0 && dr > 0.1) {
      const ahead = (drX * sinA + drZ * cosA) / dr;
      const side = (drX * rightX + drZ * rightZ) / dr;
      if (ahead > 0.30) {
        yieldMul = dr < 4.0 ? 0.15 : 0.55;
        avoidSteer = side >= 0 ? -0.28 : 0.28;
      }
    }
  }

  const turnSharp = Math.abs(angErr);
  const cruiseSpd = turnSharp > 0.65 ? 5.4 : turnSharp > 0.30 ? 8.6 : 12.2;
  const brakeDist = wp.isFinal ? Math.max(0, distToSlot - 0.35) : 999;
  const vStop = Math.sqrt(2 * 3.9 * brakeDist);
  const vTarget = Math.min(cruiseSpd, vStop) * yieldMul;

  /* Pedal progresivo real (acelerar / frenar) */
  if (vLong < vTarget - 0.35) {
    out.throttle = cl((vTarget - vLong) * 0.24, 0.24, 0.80);
  } else if (vLong > vTarget + 0.55) {
    out.throttle = -cl((vLong - vTarget) * 0.30, 0.26, 0.86);
    out.brakeLights = true;
  } else {
    out.throttle = vTarget > 1.0 ? 0.08 : 0;
    out.brakeLights = vTarget < 1.2 && vLong > 0.4;
  }

  /* physics.js: effIx > 0 gira a la derecha (disminuye v.a); angErr > 0 necesita girar izquierda -> effIx < 0 */
  out.steer = cl(-angErr * 1.42 + avoidSteer, -1, 1);
  return out;
}

/* ===== Seguimiento suave de cámara sin pelear con el jugador ===== */
function updateStagingCamera(dt) {
  const { P, input } = GameState;
  if (input.fp || input.dragCooldown > 0 || input.did) return;

  const rv = _st.rivalVeh;
  const tr = getOffroadTrailer ? getOffroadTrailer() : null;
  let desiredYaw = null;

  if (_st.playerPhase === 'walk_to_car' || _st.playerPhase === 'entering_car') {
    /* Encuadrar suavemente hacia el tráiler / acción mientras el jugador va al auto */
    if (tr && Number.isFinite(tr.x)) {
      const toTr = Math.atan2(tr.x - P.x, tr.z - P.z);
      const car = _st.playerVeh;
      const toCar = car ? Math.atan2(car.x - P.x, car.z - P.z) : toTr;
      desiredYaw = wrapAng(toCar + wrapAng(toTr - toCar) * 0.35);
    }
  } else if (_st.playerPhase === 'ready' && _st.npcPhase !== 'ready' && rv && P.veh) {
    /* Ya estacionado en la línea: girar suavemente la cámara para ver llegar la moto rival */
    const toRival = Math.atan2(rv.x - P.veh.x, rv.z - P.veh.z);
    const diff = cl(wrapAng(toRival - _st.heading), -0.95, 0.95);
    desiredYaw = wrapAng(_st.heading + diff * 0.72);
  } else if (_st.playerPhase === 'ready' && _st.npcPhase === 'ready') {
    desiredYaw = _st.heading;
  }

  if (desiredYaw != null) {
    const dAng = wrapAng(desiredYaw - input.camYaw);
    input.camYaw = wrapAng(input.camYaw + dAng * (1 - Math.exp(-2.4 * dt)));
  }
}

/* ===== API Pública ===== */
export function initOffroadStaging(deps = {}) {
  _say = deps.say || _say;
  _snd = deps.snd || _snd;

  GameState.hooks = GameState.hooks || {};
  GameState.hooks.isOffroadStagingActive = isOffroadStagingActive;
  GameState.hooks.getOffroadStagingControl = getOffroadStagingControl;
  GameState.hooks.stepOffroadStagingPlayerOnFoot = stepOffroadStagingPlayerOnFoot;
}

export function isOffroadStagingActive() {
  return !!_st.active;
}

export function getOffroadStagingStatusText() {
  if (!_st.active) return '';
  const rivalName = (_st.entry && _st.entry.def && _st.entry.def.rivalName) || 'Rival';
  const bikeShort = (_st.entry && _st.entry.def && _st.entry.def.shortBike) || 'moto';
  if (_st.npcPhase === 'walk_to_latch' || _st.npcPhase === 'open_door') {
    return '🏁 ' + rivalName + ' abriendo el tráiler · Subiendo al vehículo... [X] Cancelar';
  }
  if (_st.npcPhase === 'enter_trailer' || _st.npcPhase === 'walk_bike_out') {
    return '🏁 ' + rivalName + ' sacando la ' + bikeShort + ' a pie · Yendo a la largada... [X] Cancelar';
  }
  if (_st.npcPhase === 'mount_moto') {
    return '🏁 ' + rivalName + ' subiéndose a la ' + bikeShort + ' · Yendo a la largada... [X] Cancelar';
  }
  if (_st.playerPhase === 'ready' && _st.npcPhase !== 'ready') {
    return '🏁 En la línea de salida · Esperando a ' + rivalName + '... [X] Cancelar';
  }
  if (_st.npcPhase === 'ready' && _st.playerPhase !== 'ready') {
    return '🏁 ' + rivalName + ' en la línea · Acomodando tu vehículo... [X] Cancelar';
  }
  return '🏁 Conduciendo a la línea de salida... [X] Cancelar';
}

export function getOffroadStagingState() {
  return {
    active: _st.active,
    level: _st.level,
    npcPhase: _st.npcPhase,
    playerPhase: _st.playerPhase,
    elapsed: _st.elapsed,
    statusText: getOffroadStagingStatusText()
  };
}

export function startOffroadStaging({ entry, playerVeh, rivalVeh, onComplete, onCancel }) {
  if (!entry || !playerVeh || !rivalVeh) return false;

  const { P, input } = GameState;
  const slot0 = OFFROAD_GRID_SLOTS[0] || { x: OFFROAD_START_LINE.x, z: OFFROAD_START_LINE.z, a: OFFROAD_START_LINE.heading };
  const slot1 = OFFROAD_GRID_SLOTS[1] || { x: slot0.x - 4.0, z: slot0.z - 1.5, a: slot0.a };
  const heading = Number.isFinite(OFFROAD_START_LINE.heading) ? OFFROAD_START_LINE.heading : (slot0.a || 0);

  _st.active = true;
  _st.level = entry.def ? entry.def.level : 1;
  _st.entry = entry;
  _st.playerVeh = playerVeh;
  _st.rivalVeh = rivalVeh;
  _st.slot0 = slot0;
  _st.slot1 = slot1;
  _st.heading = heading;
  _st.onComplete = onComplete || null;
  _st.onCancel = onCancel || null;
  _st.elapsed = 0;
  _st.doorCloseT = -1;
  _st.hadBikeDetached = false;

  /* Limpiar estados de interacción del jugador */
  P.doorAction = null;
  P.pc = 0;
  input.firing = 0;
  input.aiming = 0;

  /* --- Inicializar Track A (NPC) --- */
  const npc = entry.npc;
  if (npc) {
    npc.raceActive = true;
    npc._offroadControlled = true;
    setF(npc.m, 0);
    if (npc.lb) npc.lb.visible = false;
  }

  const latch = getRearLatchPose ? getRearLatchPose() : null;
  const bikeInTrailer = !!(
    (typeof isBikeAttached === 'function' && isBikeAttached(_st.level)) ||
    rivalVeh._inTrailer ||
    rivalVeh._inOffroadTrailer
  );

  if (npc && latch && bikeInTrailer) {
    _st.npcWaypoints = buildNpcApproachWaypoints(npc.x, npc.z, latch);
    _st.npcWpIdx = 0;
    _st.npcPhase = 'walk_to_latch';
    _st.npcT = 0;
    _st.npcPh = 0;
  } else {
    /* Si la moto ya estaba afuera por cualquier motivo, montar y conducir directo a la grilla */
    rivalVeh._inTrailer = false;
    rivalVeh._inOffroadTrailer = false;
    rivalVeh._liftY = 0;
    rivalVeh._offroadStagingManaged = true;
    _st.npcDriveWaypoints = buildDriveWaypointsToGrid(rivalVeh.x, rivalVeh.z, slot1, heading, true);
    _st.npcDriveIdx = 0;
    _st.npcDriveReverseT = 0;
    _st.npcDriveStuckT = 0;
    _st.npcDriveLastX = rivalVeh.x;
    _st.npcDriveLastZ = rivalVeh.z;
    _st.npcPhase = 'drive_to_grid';
    _st.npcT = 0;
  }

  /* --- Inicializar Track B (Jugador SIMULTÁNEAMENTE) --- */
  _st.playerT = 0;
  _st.playerPh = 0;
  _st.playerReadyT = 0;
  _st.playerReverseT = 0;
  _st.playerStuckT = 0;
  _st.playerLastX = playerVeh.x;
  _st.playerLastZ = playerVeh.z;

  if (P.veh === playerVeh) {
    _st.playerDriveWaypoints = buildDriveWaypointsToGrid(playerVeh.x, playerVeh.z, slot0, heading, false);
    _st.playerDriveIdx = 0;
    _st.playerPhase = 'drive_to_grid';
  } else {
    if (P.veh && P.veh !== playerVeh) {
      /* Si estaba en otro vehículo distinto, bajarse limpio primero */
      P.veh.v = 0;
      P.veh.vx = 0;
      P.veh.vz = 0;
      P.veh = null;
    }
    P.enteringVeh = null;
    P.exitingVeh = null;
    const footWps = buildPlayerFootWaypoints(P.x, P.z, playerVeh);
    _st.playerFootWaypoints = footWps;
    _st.playerFootIdx = 0;
    _st.playerFootStuckT = 0;
    _st.playerFootLastX = P.x;
    _st.playerFootLastZ = P.z;

    const distCar = Math.hypot(playerVeh.x - P.x, playerVeh.z - P.z);
    if (!footWps.length && distCar < 6.5) {
      enterVehicle(playerVeh);
      _st.playerPhase = P.enteringVeh ? 'entering_car' : 'walk_to_car';
    } else {
      _st.playerPhase = 'walk_to_car';
    }
  }

  _snd('click');
  _say('🏁 ¡Carrera elegida! Preparando motos y yendo a la línea de salida...');
  return true;
}

export function cancelOffroadStaging(silent = false, reason = '') {
  if (!_st.active) return false;
  const entry = _st.entry;
  const rv = _st.rivalVeh;
  const pv = _st.playerVeh;
  const onCancelCb = _st.onCancel;

  _st.active = false;
  _st.npcPhase = 'idle';
  _st.playerPhase = 'idle';
  _st.doorCloseT = -1;

  if (rv) {
    rv._offroadStagingManaged = false;
    rv._liftY = 0;
    rv.v = 0;
    rv.vx = 0;
    rv.vz = 0;
    if (_st.hadBikeDetached && typeof attachBike === 'function' && entry && entry.def) {
      attachBike(entry.def.level, rv);
    }
  }
  if (pv) {
    pv._braking = false;
  }
  if (entry && entry.npc) {
    entry.npc.raceActive = false;
    entry.npc._offroadControlled = false;
  }
  if (typeof setDoorOpen === 'function') {
    setDoorOpen(false);
  }

  _st.entry = null;
  _st.playerVeh = null;
  _st.rivalVeh = null;
  _st.onComplete = null;
  _st.onCancel = null;

  if (onCancelCb) onCancelCb(silent, reason);
  return true;
}

export function updateOffroadStaging(dt) {
  if (!_st.active) return;

  const { G, P } = GameState;
  _st.elapsed += dt;

  /* Abortar si el jugador muere, se desmaya o entra a un interior */
  if (G.inside >= 0 || GameState.fx?.fainting || P.hp <= 0) {
    cancelOffroadStaging(false, 'Staging interrumpido');
    return;
  }
  if (!_st.playerVeh || _st.playerVeh.destroyed || _st.playerVeh.flipped) {
    cancelOffroadStaging(false, 'Vehículo fuera de servicio');
    return;
  }

  /* Cierre ordenado de la puerta del tráiler después de que sale la moto */
  if (_st.doorCloseT > 0) {
    _st.doorCloseT -= dt;
    if (_st.doorCloseT <= 0) {
      _st.doorCloseT = -1;
      if (typeof setDoorOpen === 'function') setDoorOpen(false);
    }
  }

  /* Track A: NPC */
  stepNpcTrack(dt);

  /* Track B: transición de entering_car -> drive_to_grid */
  if (_st.playerPhase === 'entering_car') {
    _st.playerT += dt;
    if (P.veh === _st.playerVeh) {
      _st.playerDriveWaypoints = buildDriveWaypointsToGrid(_st.playerVeh.x, _st.playerVeh.z, _st.slot0, _st.heading, false);
      _st.playerDriveIdx = 0;
      _st.playerReverseT = 0;
      _st.playerStuckT = 0;
      _st.playerLastX = _st.playerVeh.x;
      _st.playerLastZ = _st.playerVeh.z;
      _st.playerPhase = 'drive_to_grid';
      _st.playerT = 0;
    } else if (!P.enteringVeh) {
      /* Si se interrumpió enteringVeh, volver a caminar hacia el auto */
      const distCar = Math.hypot(_st.playerVeh.x - P.x, _st.playerVeh.z - P.z);
      if (distCar < 7.0 && _st.playerT < 10.0) {
        enterVehicle(_st.playerVeh);
      } else {
        _st.playerPhase = 'walk_to_car';
      }
    }
  } else if (_st.playerPhase === 'drive_to_grid' || _st.playerPhase === 'ready') {
    if (P.veh !== _st.playerVeh) {
      cancelOffroadStaging(false, 'Saliste del vehículo');
      return;
    }
  }

  /* Cámara cinematográfica suave que nunca pelea con el mouse/touch del usuario */
  updateStagingCamera(dt);

  /* Fallback de seguridad extremo (solo si pasaron >42s y algo quedó físicamente bloqueado) */
  if (_st.elapsed > 42.0) {
    _st.npcPhase = 'ready';
    _st.playerPhase = 'ready';
  }

  /* Cuando AMBOS (moto rival y auto del jugador) llegaron a la línea de salida -> iniciar cuenta regresiva */
  if (_st.npcPhase === 'ready' && _st.playerPhase === 'ready') {
    const doneCb = _st.onComplete;
    const entry = _st.entry;
    const pv = _st.playerVeh;
    const rv = _st.rivalVeh;
    const slot0 = _st.slot0;
    const slot1 = _st.slot1;
    const heading = _st.heading;

    if (typeof setDoorOpen === 'function') setDoorOpen(false);
    if (rv) rv._offroadStagingManaged = false;
    if (pv) pv._braking = false;

    _st.active = false;
    _st.npcPhase = 'idle';
    _st.playerPhase = 'idle';
    _st.doorCloseT = -1;
    _st.entry = null;
    _st.playerVeh = null;
    _st.rivalVeh = null;
    _st.onComplete = null;
    _st.onCancel = null;

    if (doneCb) {
      const pFar = !pv || Math.hypot(pv.x - slot0.x, pv.z - slot0.z) > 8.0;
      const rFar = !rv || Math.hypot(rv.x - slot1.x, rv.z - slot1.z) > 8.0;
      doneCb({
        entry,
        playerVeh: pv,
        rivalVeh: rv,
        slot0: { x: pFar ? slot0.x : pv.x, z: pFar ? slot0.z : pv.z, a: heading },
        slot1: { x: rFar ? slot1.x : rv.x, z: rFar ? slot1.z : rv.z, a: heading },
        heading
      });
    }
  }
}
