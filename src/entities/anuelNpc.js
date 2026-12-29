/* ===== src/entities/anuelNpc.js — NPC único "Anuel": patrulla en Casa de Anuel / Los Diablos Custom, rutina de taller y secuencia completa de 6 beats con bolso ===== */
import { GameState, PERSON_SCALE, cl, es_, rnd } from '../state.js';
import { FrustumCull, UNIT_BOX, WORLD_ROOT, markShared } from '../graphics.js';
import { label, onSlab } from '../world.js';
import { hit } from '../physics.js';
import { CASA_ANUEL_CONFIG } from '../casaAnuel.js';
import {
  animateHumanoid,
  applyAnuelBagHoldPose,
  applyAnuelBagTossPose,
  applyAnuelPayEmptyHandPose,
  applyAnuelReceiveBagPose,
  applyAnuelWorkPose,
  applyPlayerBagHandoffPose,
  applyPlayerReceivePayPose,
  applyPlayerRelaxAfterHandoffPose,
  bubble,
  resetHumanoidPose,
  setF
} from '../humanoid.js';
import { RagdollSystem } from '../ragdoll.js';
import { entCtx } from './shared.js';
import { person } from './builders.js';
import { spawnSparks } from './fx.js';
import {
  createLeatherBagMesh,
  disposeLeatherBagMesh,
  equipPlayerLeatherBag,
  getPlayerWornBagWorldTransform,
  hasPlayerLeatherBag,
  removePlayerLeatherBag,
  setWornBagSuppressed
} from './leatherBag.js';

const ANUEL_BAG_REWARD = 2000;
const ANUEL_WALK_SPEED = 1.65;
const ANUEL_DELIVER_SPEED = 1.92;
const ANUEL_HAND_BAG_SCALE = 1.12;
const ANUEL_STRAP_DROP = 0.52; /* Altura de la correa de bolso_cuero.glb (base Y=0, tope correa Y≈0.54) */
const ANUEL_PALM_LOCAL_POS = new THREE.Vector3(0.02, -0.07, 0.03);
const _eTmp = new THREE.Euler(0, 0, 0, 'YXZ');

/* Tiempos de los 6 beats de la coreografía */
const BEAT1_DAP_DUR = 1.15;
const BEAT2_HANDOFF_DUR = 1.55;
const BEAT3_RECEIVE_DUR = 0.85;
const BEAT4_PAY_DUR = 1.25;
const BEAT6_TOSS_DUR = 1.48;
const BEAT6_RELEASE_U = 0.56;
const TOSS_ARC_DUR = 0.26;

/* Scratch vectors/matrices sin alocaciones en el loop */
const _vA = new THREE.Vector3();
const _vB = new THREE.Vector3();
const _vC = new THREE.Vector3();
const _vD = new THREE.Vector3();
const _vScale = new THREE.Vector3();
const _qA = new THREE.Quaternion();
const _qB = new THREE.Quaternion();
const _qC = new THREE.Quaternion();
const _mInv = new THREE.Matrix4();
const _probe = { x: 0, z: 0 };
const _anuelWalkParams = { ph: 0, speed: ANUEL_WALK_SPEED, lockArmL: false, lockArmR: false };
const _anuelIdleParams = { noArm: false, lockArmL: false, lockArmR: false, onPuff: null };

let _anuel = null;

function angleDiff(target, cur) {
  return Math.atan2(Math.sin(target - cur), Math.cos(target - cur));
}

function getCasaAnchor() {
  const ca = GameState.world && GameState.world.casaAnuel;
  return {
    x: ca && Number.isFinite(ca.x) ? ca.x : CASA_ANUEL_CONFIG.x,
    z: ca && Number.isFinite(ca.z) ? ca.z : CASA_ANUEL_CONFIG.z
  };
}

function getTuningBay() {
  const bay = GameState.world && GameState.world.tuningBay;
  if (bay && Number.isFinite(bay.hx) && Number.isFinite(bay.hz)) {
    return bay;
  }
  const rotY = 0.84;
  const cos = Math.cos(rotY);
  const sin = Math.sin(rotY);
  return {
    hx: -103 + (-4.5) * cos + (-5.8) * sin,
    hz: -106 - (-4.5) * sin + (-5.8) * cos,
    rotY
  };
}

function bayLocalToWorld(bay, lx, lz) {
  const rotY = bay.rotY || 0;
  const cos = Math.cos(rotY);
  const sin = Math.sin(rotY);
  return {
    x: bay.hx + lx * cos + lz * sin,
    z: bay.hz - lx * sin + lz * cos
  };
}

function worldToBayLocal(bay, wx, wz) {
  const rotY = bay.rotY || 0;
  const cos = Math.cos(rotY);
  const sin = Math.sin(rotY);
  const dx = wx - bay.hx;
  const dz = wz - bay.hz;
  return {
    lx: dx * cos - dz * sin,
    lz: dx * sin + dz * cos
  };
}

function isInsideLosDiablos(wx, wz) {
  const bay = getTuningBay();
  const loc = worldToBayLocal(bay, wx, wz);
  return loc.lx > -1.0 && loc.lx < 18.6 && Math.abs(loc.lz) < 5.9;
}

function getCasaDoorGeometry() {
  const ca = getCasaAnchor();
  return {
    yardApproach: { x: ca.x + 1.5, z: ca.z + 15.6 },
    stepsBottom:  { x: ca.x - 0.90, z: ca.z + 11.75 },
    stepsTop:     { x: ca.x - 0.90, z: ca.z + 9.05 },
    doorStand:    { x: ca.x - 0.90, z: ca.z + 7.35 },
    doorInside:   { x: ca.x - 0.90, z: ca.z + 5.35 },
    doorFaceYaw:  Math.PI
  };
}

/* Waypoints de patrulla en la zona de Casa de Anuel y Los Diablos Custom */
function getPatrolWaypoints() {
  const ca = getCasaAnchor();
  const bay = getTuningBay();
  const gateApron = bayLocalToWorld(bay, -5.4, 0.2);
  const yardSouth = bayLocalToWorld(bay, -6.5, 6.2);
  return [
    { x: ca.x - 0.9,  z: ca.z + 12.8, pause: 2.0, tag: 'casa_front' },
    { x: ca.x - 10.2, z: ca.z + 15.2, pause: 1.5, tag: 'casa_driveway' },
    { x: -152.0,      z: -112.0,      pause: 1.4, tag: 'compound_gate' },
    { x: -138.0,      z: -109.0,      pause: 0.0, tag: 'courtyard_west' },
    { x: -125.0,      z: -105.0,      pause: 0.0, tag: 'courtyard_east' },
    { x: gateApron.x, z: gateApron.z, pause: 2.2, tag: 'diablos_apron' },
    { x: yardSouth.x, z: yardSouth.z, pause: 1.8, tag: 'diablos_yard' },
    { x: -126.5,      z: -116.5,      pause: 0.0, tag: 'courtyard_return' }
  ];
}

/* 4 estaciones de trabajo reales dentro de Los Diablos Custom, verificadas contra la malla GLB y colisionadores rotados */
function getWorkStations() {
  const bay = getTuningBay();
  const rotY = bay.rotY || 0;
  return [
    {
      name: 'workbench',
      kind: 'workbench',
      needsCenterLift: true,
      entryRoute: [
        bayLocalToWorld(bay, -5.2, 0.0),
        bayLocalToWorld(bay, 0.0, 0.0),
        bayLocalToWorld(bay, 6.0, 0.0),
        bayLocalToWorld(bay, 12.0, 0.0),
        bayLocalToWorld(bay, 15.5, -0.45)
      ],
      exitRoute: [
        bayLocalToWorld(bay, 12.0, 0.0),
        bayLocalToWorld(bay, 6.0, 0.0),
        bayLocalToWorld(bay, 0.0, 0.0),
        bayLocalToWorld(bay, -5.4, 0.0)
      ],
      faceYaw: Math.PI * 0.5 + rotY
    },
    {
      name: 'compressor_bay',
      kind: 'paint',
      needsCenterLift: false,
      entryRoute: [
        bayLocalToWorld(bay, -5.2, 0.0),
        bayLocalToWorld(bay, 0.0, 0.0),
        bayLocalToWorld(bay, 5.5, -0.2),
        bayLocalToWorld(bay, 7.4, -2.0),
        bayLocalToWorld(bay, 7.4, -3.15)
      ],
      exitRoute: [
        bayLocalToWorld(bay, 7.4, -2.0),
        bayLocalToWorld(bay, 5.5, -0.2),
        bayLocalToWorld(bay, 0.0, 0.0),
        bayLocalToWorld(bay, -5.4, 0.0)
      ],
      faceYaw: Math.PI + rotY
    },
    {
      name: 'parts_rack',
      kind: 'workbench',
      needsCenterLift: false,
      entryRoute: [
        bayLocalToWorld(bay, -5.2, 0.0),
        bayLocalToWorld(bay, 0.0, 0.0),
        bayLocalToWorld(bay, 4.2, 0.2),
        bayLocalToWorld(bay, 4.2, 3.30)
      ],
      exitRoute: [
        bayLocalToWorld(bay, 4.2, 0.2),
        bayLocalToWorld(bay, 0.0, 0.0),
        bayLocalToWorld(bay, -5.4, 0.0)
      ],
      faceYaw: rotY
    },
    {
      name: 'welding_table',
      kind: 'welding',
      needsCenterLift: true,
      entryRoute: [
        bayLocalToWorld(bay, -5.2, 0.0),
        bayLocalToWorld(bay, 0.0, 0.0),
        bayLocalToWorld(bay, 6.0, 0.0),
        bayLocalToWorld(bay, 12.0, 0.0),
        bayLocalToWorld(bay, 15.1, 0.4),
        bayLocalToWorld(bay, 15.2, 3.15)
      ],
      exitRoute: [
        bayLocalToWorld(bay, 15.1, 0.4),
        bayLocalToWorld(bay, 12.0, 0.0),
        bayLocalToWorld(bay, 6.0, 0.0),
        bayLocalToWorld(bay, 0.0, 0.0),
        bayLocalToWorld(bay, -5.4, 0.0)
      ],
      faceYaw: rotY
    }
  ];
}

function isLiftBayOccupied() {
  if (GameState.hooks && GameState.hooks.isTuningOpen && GameState.hooks.isTuningOpen()) return true;
  const vehs = GameState.world && GameState.world.vehs;
  if (!vehs || !vehs.length) return false;
  const bay = getTuningBay();
  for (let i = 0; i < vehs.length; i++) {
    const w = vehs[i];
    if (!w || w.destroyed) continue;
    const loc = worldToBayLocal(bay, w.x, w.z);
    if (loc.lx > 7.5 && loc.lx < 16.0 && Math.abs(loc.lz) < 2.8) return true;
  }
  return false;
}

/* Construye salida limpia por el eje central desde cualquier punto interior de Los Diablos Custom hasta el portón */
function buildGarageExitPrefix(wx, wz) {
  const bay = getTuningBay();
  const loc = worldToBayLocal(bay, wx, wz);
  const pts = [];
  if (loc.lx > 13.8) {
    if (Math.abs(loc.lz) > 1.2) {
      pts.push(bayLocalToWorld(bay, 15.1, 0.2));
    }
    pts.push(bayLocalToWorld(bay, 12.0, 0.0));
  } else if (loc.lx > 8.5) {
    pts.push(bayLocalToWorld(bay, cl(loc.lx, 9.0, 12.0), 0.0));
  }
  if (loc.lx > 4.5) {
    if (Math.abs(loc.lz) > 2.2) {
      pts.push(bayLocalToWorld(bay, Math.min(loc.lx, 7.4), loc.lz > 0 ? 0.6 : -0.6));
    }
    pts.push(bayLocalToWorld(bay, 5.5, 0.0));
  } else if (Math.abs(loc.lz) > 1.8 && loc.lx > 0.5) {
    pts.push(bayLocalToWorld(bay, loc.lx, 0.0));
  }
  if (loc.lx > -0.5) {
    pts.push(bayLocalToWorld(bay, 0.0, 0.0));
  }
  pts.push(bayLocalToWorld(bay, -5.4, 0.0));
  return pts;
}

/* ---------- Manejo del bolso 3D en la mano de Anuel y durante la transición/lanzamiento ---------- */
function ensureAnuelHandBagPivot(n) {
  if (!n || !n.m || !n.m.rig || !n.m.rig.bones || !n.m.rig.bones.handL) return null;
  const hand = n.m.rig.bones.handL;
  let pivot = n._bagHandPivot;
  if (!pivot) {
    pivot = new THREE.Group();
    pivot.name = 'AnuelHandBagPivot';
    pivot.userData.ignoreBullets = true;
    pivot.userData.noPerfCull = true;
    pivot.position.copy(ANUEL_PALM_LOCAL_POS);
    hand.add(pivot);
    n._bagHandPivot = pivot;
  } else {
    pivot.position.copy(ANUEL_PALM_LOCAL_POS);
    if (pivot.parent !== hand) hand.add(pivot);
  }
  return pivot;
}

function clearAnuelBagProps(n) {
  if (!n) return;
  if (n._heldBag) {
    disposeLeatherBagMesh(n._heldBag);
    n._heldBag = null;
  }
  if (n._handoffBag) {
    disposeLeatherBagMesh(n._handoffBag);
    n._handoffBag = null;
  }
  if (n._tossBag) {
    disposeLeatherBagMesh(n._tossBag);
    n._tossBag = null;
  }
  n._tossAnim = null;
  n._handBlendT = 1;
}

/* Mantiene el bolso colgado naturalmente por la correa bajo gravedad desde la mano derecha (handL) de Anuel */
function syncAnuelHandBagGravity(n, swingPitch = 0, swingRoll = -0.07) {
  if (!n || !n.m || !n._bagHandPivot || !n._heldBag) return;
  const hand = n.m.rig && n.m.rig.bones && n.m.rig.bones.handL;
  if (!hand) return;
  n.m.updateMatrixWorld(true);
  hand.getWorldQuaternion(_qA);
  const yaw = (n.m.rotation.y || 0) + Math.PI * 0.5;
  _eTmp.set(swingPitch, yaw, swingRoll, 'YXZ');
  _qB.setFromEuler(_eTmp);
  n._bagHandPivot.quaternion.copy(_qA).invert().multiply(_qB);
}

/* Transfiere el bolso desde el mundo a la mano derecha anatómica (handL) de Anuel sin salto */
function attachBagToAnuelHand(n, worldBasePos, worldQuat) {
  if (!n || !n.m) return;
  const pivot = ensureAnuelHandBagPivot(n);
  if (!pivot) return;

  if (n._heldBag) {
    disposeLeatherBagMesh(n._heldBag);
    n._heldBag = null;
  }

  const bagMesh = createLeatherBagMesh(ANUEL_HAND_BAG_SCALE);
  pivot.add(bagMesh);
  n._heldBag = bagMesh;

  /* Orientar pivot verticalmente por gravedad antes de capturar la diferencia inicial */
  syncAnuelHandBagGravity(n, 0, -0.07);
  pivot.updateMatrixWorld(true);
  _mInv.copy(pivot.matrixWorld).invert();

  const startLocalPos = _vA.copy(worldBasePos).applyMatrix4(_mInv);
  pivot.getWorldQuaternion(_qA);
  const startLocalQuat = _qB.copy(_qA).invert().multiply(worldQuat);

  bagMesh.position.copy(startLocalPos);
  bagMesh.quaternion.copy(startLocalQuat);
  bagMesh.scale.setScalar(1);

  n._handBlendStartPos = startLocalPos.clone();
  n._handBlendStartQuat = startLocalQuat.clone();
  n._handBlendT = 0;
}

function updateAnuelHandBagBlend(n, dt, swingPitch = 0, swingRoll = -0.07) {
  if (!n || !n._heldBag) return;
  syncAnuelHandBagGravity(n, swingPitch, swingRoll);
  const targetDropY = -ANUEL_STRAP_DROP * ANUEL_HAND_BAG_SCALE;
  if (n._handBlendT >= 1) {
    n._heldBag.position.set(0, targetDropY, 0);
    n._heldBag.quaternion.identity();
    return;
  }
  n._handBlendT = Math.min(1, (n._handBlendT || 0) + dt / 0.16);
  const k = es_(n._handBlendT);
  _vC.set(0, targetDropY, 0);
  if (n._handBlendStartPos) {
    n._heldBag.position.lerpVectors(n._handBlendStartPos, _vC, k);
  } else {
    n._heldBag.position.copy(_vC);
  }
  if (n._handBlendStartQuat) {
    _qC.identity();
    n._heldBag.quaternion.copy(n._handBlendStartQuat).slerp(_qC, k);
  } else {
    n._heldBag.quaternion.identity();
  }
}

/* Lanza el bolso desde la mano de Anuel hacia adentro de la puerta de Casa de Anuel y desaparece al entrar */
function launchBagTossIntoHouse(n) {
  if (!n || !n._heldBag) return;
  n.m.updateMatrixWorld(true);
  n._heldBag.updateMatrixWorld(true);
  n._heldBag.getWorldPosition(_vA);
  n._heldBag.getWorldQuaternion(_qA);
  n._heldBag.getWorldScale(_vScale);

  const startPos = _vA.clone();
  const startQuat = _qA.clone();
  const startScale = _vScale.x || (ANUEL_HAND_BAG_SCALE * PERSON_SCALE);

  disposeLeatherBagMesh(n._heldBag);
  n._heldBag = null;

  const doorGeo = getCasaDoorGeometry();
  const endY = onSlab(doorGeo.doorStand.x, doorGeo.doorStand.z) + 1.25 * PERSON_SCALE;
  const endPos = new THREE.Vector3(doorGeo.doorInside.x, endY, doorGeo.doorInside.z);

  const prop = createLeatherBagMesh(1);
  prop.position.copy(startPos);
  prop.quaternion.copy(startQuat);
  prop.scale.setScalar(startScale);
  WORLD_ROOT.add(prop);

  n._tossBag = prop;
  n._tossAnim = {
    t: 0,
    dur: TOSS_ARC_DUR,
    startPos,
    endPos,
    startQuat,
    startScale
  };
}

function stepBagTossArc(n, dt) {
  if (!n || !n._tossAnim || !n._tossBag) return;
  const ta = n._tossAnim;
  ta.t += dt;
  const u = cl(ta.t / ta.dur, 0, 1);
  const k = es_(u);

  n._tossBag.position.lerpVectors(ta.startPos, ta.endPos, k);
  n._tossBag.position.y += Math.sin(u * Math.PI) * 0.42;
  n._tossBag.rotation.x += dt * 5.2;
  n._tossBag.rotation.z += dt * 3.1;

  /* Desaparece limpiamente justo al cruzar el umbral de la puerta */
  const shrink = u > 0.65 ? (1 - es_((u - 0.65) / 0.35)) : 1;
  n._tossBag.scale.setScalar(Math.max(0.001, ta.startScale * shrink));

  if (u >= 1) {
    disposeLeatherBagMesh(n._tossBag);
    n._tossBag = null;
    n._tossAnim = null;
  }
}

/* ---------- Helpers de movimiento y evasión de obstáculos ---------- */
function avoidVehiclesStep(n, dirX, dirZ) {
  const vehs = GameState.world && GameState.world.vehs;
  if (!vehs || !vehs.length) return { x: dirX, z: dirZ };
  let rx = 0;
  let rz = 0;
  for (let i = 0; i < vehs.length; i++) {
    const w = vehs[i];
    if (!w || w.destroyed) continue;
    const dx = n.x - w.x;
    const dz = n.z - w.z;
    const minR = (w.r || 1.8) + 1.15;
    const d2 = dx * dx + dz * dz;
    if (d2 > 1e-4 && d2 < minR * minR) {
      const d = Math.sqrt(d2);
      const push = (minR - d) / minR;
      rx += (dx / d) * push * 1.45;
      rz += (dz / d) * push * 1.45;
    }
  }
  const ox = dirX + rx;
  const oz = dirZ + rz;
  const len = Math.hypot(ox, oz);
  if (len > 1e-4) return { x: ox / len, z: oz / len };
  return { x: dirX, z: dirZ };
}

function stepWalkToward(n, target, speed, dt, arriveRadius = 0.55) {
  const dx = target.x - n.x;
  const dz = target.z - n.z;
  const dist = Math.hypot(dx, dz);
  if (dist <= arriveRadius) {
    n._stuckT = 0;
    return true;
  }

  let dirX = dx / dist;
  let dirZ = dz / dist;
  const steered = avoidVehiclesStep(n, dirX, dirZ);
  dirX = steered.x;
  dirZ = steered.z;

  const prevX = n.x;
  const prevZ = n.z;
  const stepLen = Math.min(dist, speed * dt);
  n.x += dirX * stepLen;
  n.z += dirZ * stepLen;
  hit(n, 0.46);

  const moved = Math.hypot(n.x - prevX, n.z - prevZ);
  if (moved < stepLen * 0.25) {
    n._stuckT = (n._stuckT || 0) + dt;
    /* Deslizamiento lateral suave para rodear obstáculos o esquinas */
    const side = (n._stuckSide || 1);
    n.x += (-dirZ * side) * speed * 0.72 * dt;
    n.z += (dirX * side) * speed * 0.72 * dt;
    hit(n, 0.46);
    if (n._stuckT > 1.4) {
      n._stuckSide = -side;
    }
    if (n._stuckT > 3.2) {
      /* Garantiza que nunca quede trabado indefinidamente por un auto mal estacionado */
      n._stuckT = 0;
      return true;
    }
  } else {
    n._stuckT = Math.max(0, (n._stuckT || 0) - dt * 2.0);
  }

  const targetYaw = Math.atan2(n.x - prevX || dx, n.z - prevZ || dz);
  const curYaw = n.m.rotation.y || 0;
  n.m.rotation.y = curYaw + angleDiff(targetYaw, curYaw) * (1 - Math.exp(-10 * dt));
  n.ph += dt * (speed * 3.5);
  return false;
}

/* ---------- Transiciones de rutina (patrulla, taller Los Diablos Custom, entrega en casa) ---------- */
function beginPatrol(n, startIdx = null) {
  const wps = getPatrolWaypoints();
  let bestIdx = 0;
  if (startIdx != null) {
    bestIdx = ((startIdx % wps.length) + wps.length) % wps.length;
  } else {
    let bestD = Infinity;
    for (let i = 0; i < wps.length; i++) {
      const d = Math.hypot(wps[i].x - n.x, wps[i].z - n.z);
      if (d < bestD) { bestD = d; bestIdx = i; }
    }
  }
  n._state = 'patrol';
  n._patrolIdx = bestIdx;
  n._pauseT = 0;
  n._route = [];
  n._routeIdx = 0;
  n._stuckT = 0;
}

function beginGoToWork(n, forcedStationIdx = null) {
  const stations = getWorkStations();
  const liftBusy = isLiftBayOccupied();
  let sIdx;
  if (forcedStationIdx != null) {
    sIdx = ((forcedStationIdx % stations.length) + stations.length) % stations.length;
  } else {
    sIdx = ((n._lastStationIdx != null ? (n._lastStationIdx + 1) : 0) % stations.length);
    /* Si hay un vehículo en el elevador central, elegir una estación delantera despejada */
    if (liftBusy && stations[sIdx].needsCenterLift) {
      for (let k = 0; k < stations.length; k++) {
        const cand = (sIdx + k) % stations.length;
        if (!stations[cand].needsCenterLift) { sIdx = cand; break; }
      }
    }
  }
  n._lastStationIdx = sIdx;
  const st = stations[sIdx];
  const route = [];
  const bay = getTuningBay();
  const loc = worldToBayLocal(bay, n.x, n.z);

  if (isInsideLosDiablos(n.x, n.z)) {
    route.push(...buildGarageExitPrefix(n.x, n.z));
  } else {
    /* Si está al costado/detrás de las paredes exteriores del taller, rodear primero por la esquina delantera */
    if (loc.lx > -2.5) {
      route.push(bayLocalToWorld(bay, -5.8, loc.lz >= 0 ? 7.4 : -7.4));
    }
    const apron = bayLocalToWorld(bay, -6.2, 0.0);
    if (n.x < -128) {
      route.push({ x: -130.0, z: -112.0 });
    }
    if (Math.hypot(n.x - apron.x, n.z - apron.z) > 4.5) {
      route.push(apron);
    }
  }
  for (let i = 0; i < st.entryRoute.length; i++) {
    route.push(st.entryRoute[i]);
  }

  n._state = 'go_to_work';
  n._workStation = st;
  n._route = route;
  n._routeIdx = 0;
  n._workT = 0;
  n._workDur = rnd(14.5, 19.0);
  n._stuckT = 0;
}

function beginLeaveWork(n) {
  const st = n._workStation;
  const route = st && st.exitRoute
    ? st.exitRoute.slice()
    : buildGarageExitPrefix(n.x, n.z);
  n._state = 'leave_work';
  n._route = route;
  n._routeIdx = 0;
  n._workCooldown = rnd(25, 38);
  n._patrolStopsUntilWork = 3 + ((Math.random() * 2) | 0);
  n._stuckT = 0;
}

function beginDeliverBagToHouse(n) {
  const door = getCasaDoorGeometry();
  const route = [];
  const bay = getTuningBay();
  const loc = worldToBayLocal(bay, n.x, n.z);
  if (isInsideLosDiablos(n.x, n.z)) {
    route.push(...buildGarageExitPrefix(n.x, n.z));
    route.push({ x: -125.0, z: -112.0 });
  } else {
    if (loc.lx > -2.5) {
      route.push(bayLocalToWorld(bay, -5.8, loc.lz >= 0 ? 7.4 : -7.4));
    }
    if (n.x > -122.0) {
      route.push({ x: -126.0, z: -113.5 });
    }
  }
  if (n.z > -122.0 || Math.abs(n.x - door.stepsBottom.x) > 8.0) {
    route.push(door.yardApproach);
  }
  route.push(door.stepsBottom);
  route.push(door.stepsTop);
  route.push(door.doorStand);

  n._state = 'deliver_bag_to_house';
  n._route = route;
  n._routeIdx = 0;
  n._stuckT = 0;
}

function beginLeaveHouseSteps(n) {
  const door = getCasaDoorGeometry();
  n._state = 'leave_house_steps';
  n._route = [door.stepsTop, door.stepsBottom];
  n._routeIdx = 0;
  n._stuckT = 0;
}

/* ---------- Integración con Dap y secuencia de 6 beats ---------- */
export function canDapAnuel(n) {
  if (!n || !n._anuelNpc || !n.m) return false;
  if (GameState.G.inside >= 0) return false;
  if (n.dead || n.dn > 0 || RagdollSystem.isActive(n.m)) return false;
  if (n._state === 'exchange' || n._state === 'deliver_bag_to_house' || n._state === 'toss_bag_inside') return false;
  return true;
}

/* ---------- Llave 3D del Garage de Anuel (soltada cuando Anuel muere) ---------- */
export function clearAnuelBagOnDeath(n) {
  clearAnuelBagProps(n || _anuel);
}

export function dropAnuelGarageKey(x, z) {
  const { P, runtime, anuelGarage } = GameState;
  const kd = runtime.anuelKeyDrop;
  if (!kd || (anuelGarage && anuelGarage.hasKey)) return;
  const baseY = onSlab(x, z);
  let dx = x - P.x;
  let dz = z - P.z;
  const len = Math.hypot(dx, dz);
  if (len > 0.05) {
    dx /= len;
    dz /= len;
  } else {
    const ang = rnd(0, Math.PI * 2);
    dx = Math.cos(ang);
    dz = Math.sin(ang);
  }
  kd.x = x;
  kd.z = z;
  kd.y = baseY + 1.25;
  kd.vx = dx * 3.5;
  kd.vz = dz * 3.5;
  kd.vy = 4.5;
  kd.spin = 0;
  kd.landed = 0;
  kd.pickupCd = 0.85;
  kd.active = 1;
  kd.m.position.set(kd.x, kd.y, kd.z);
  kd.m.visible = true;
  if (kd.lb) {
    kd.lb.position.set(kd.x, kd.y + 1.15, kd.z);
    kd.lb.visible = true;
  }
  spawnSparks(x, baseY + 1.1, z, 18, 0xff4040);
}

export function anuelGarageKeyNear() {
  const { P, G, runtime, anuelGarage } = GameState;
  const kd = runtime.anuelKeyDrop;
  if (G.inside >= 0 || P.veh || (anuelGarage && anuelGarage.hasKey) || !kd || !kd.active || !kd.landed || kd.pickupCd > 0) return null;
  return Math.hypot(kd.x - P.x, kd.z - P.z) < 2.8 ? kd : null;
}

export function pickupAnuelGarageKey() {
  const { runtime, anuelGarage } = GameState;
  const kd = runtime.anuelKeyDrop;
  if (!kd || !kd.active || (anuelGarage && anuelGarage.hasKey)) return false;
  kd.active = 0;
  kd.landed = 0;
  kd.pickupCd = 0;
  kd.vx = 0;
  kd.vy = 0;
  kd.vz = 0;
  kd.m.visible = false;
  if (kd.lb) kd.lb.visible = false;
  if (anuelGarage) anuelGarage.hasKey = 1;
  entCtx._snd('keyPickup');
  spawnSparks(kd.x, onSlab(kd.x, kd.z) + 0.9, kd.z, 20, 0xffd54a);
  entCtx._say('🗝️ ¡Agarraste la llave del garage de Anuel! Abrí el doble garage de su casa.');
  return true;
}

function updateAnuelGarageKey(dt) {
  const { G, P, runtime, time } = GameState;
  const kd = runtime.anuelKeyDrop;
  const out2 = G.inside < 0;
  if (!kd) return;
  if (!kd.active || !out2) {
    if (kd.m) kd.m.visible = false;
    if (kd.lb) kd.lb.visible = false;
    return;
  }
  kd.m.visible = true;
  if (kd.lb) kd.lb.visible = true;
  kd.spin = (kd.spin || 0) + dt * 3.1;
  kd.m.rotation.y = kd.spin;
  if (kd.pickupCd > 0) kd.pickupCd = Math.max(0, kd.pickupCd - dt);
  if (!kd.landed) {
    kd.vy -= 15 * dt;
    kd.x += kd.vx * dt;
    kd.z += kd.vz * dt;
    kd.y += kd.vy * dt;
    hit(kd, 0.35);
    const gy = onSlab(kd.x, kd.z) + 0.55;
    if (kd.y <= gy) {
      kd.y = gy;
      if (Math.abs(kd.vy) > 1.5) {
        kd.vy = -kd.vy * 0.42;
        kd.vx *= 0.45;
        kd.vz *= 0.45;
        spawnSparks(kd.x, gy, kd.z, 6, 0xffd54a);
      } else {
        kd.vy = 0;
        kd.vx = 0;
        kd.vz = 0;
        kd.landed = 1;
      }
    }
    kd.m.position.set(kd.x, kd.y, kd.z);
    if (kd.lb) kd.lb.position.set(kd.x, kd.y + 1.15, kd.z);
  } else {
    const groundY = onSlab(kd.x, kd.z) + 0.55;
    const bob = Math.sin(time.last * 0.004) * 0.14;
    kd.m.position.set(kd.x, groundY + 0.22 + bob, kd.z);
    if (kd.lb) kd.lb.position.set(kd.x, groundY + 1.35 + bob * 0.5, kd.z);
    if (!P.veh && kd.pickupCd <= 0 && Math.hypot(kd.x - P.x, kd.z - P.z) < 1.25) {
      pickupAnuelGarageKey();
    }
  }
}

export function getAnuelDapPrompt(n) {
  if (!canDapAnuel(n)) return null;
  if (hasPlayerLeatherBag()) {
    return '🫱 DAP · ANUEL (ENTREGAR BOLSO · $2000)';
  }
  return '🫱 DAP · ANUEL';
}

export function startAnuelDap(n) {
  const { G, P, SH, SEAT, input, runtime } = GameState;
  const pm = runtime.pm;
  if (!canDapAnuel(n) || !pm || runtime.dap) return false;
  if (P.veh || P.passenger || P.carjack || P.enteringVeh || P.exitingVeh || SH.open || G.busy || runtime.mOpen || SEAT.on) return false;
  if (P.ragdollT > 0 || RagdollSystem.isActive(pm)) return false;

  const withBag = hasPlayerLeatherBag();

  /* Limpiar estados conflictivos del jugador */
  P.doorAction = null;
  P.pc = 0;
  P._meleePending = false;
  P._meleePrevValid = false;
  P.vx = 0;
  P.vz = 0;
  P.vy = 0;
  input.firing = 0;
  input.aiming = 0;

  const dx = n.x - P.x;
  const dz = n.z - P.z;
  const dist = Math.hypot(dx, dz);
  const fx = dist > 0.08 ? dx / dist : Math.sin(P.a);
  const fz = dist > 0.08 ? dz / dist : Math.cos(P.a);
  const rx = -fz;
  const rz = fx;
  const midX = (P.x + n.x) * 0.5;
  const midZ = (P.z + n.z) * 0.5;
  const halfGap = 0.56 * PERSON_SCALE;
  const latOff = 0.24 * PERSON_SCALE;

  let pDapX = midX - fx * halfGap - rx * latOff;
  let pDapZ = midZ - fz * halfGap - rz * latOff;
  let nDapX = midX + fx * halfGap + rx * latOff;
  let nDapZ = midZ + fz * halfGap + rz * latOff;

  _probe.x = pDapX; _probe.z = pDapZ;
  if (hit(_probe, 0.42) || Math.hypot(_probe.x - pDapX, _probe.z - pDapZ) > 0.2) {
    pDapX = P.x; pDapZ = P.z;
  }
  _probe.x = nDapX; _probe.z = nDapZ;
  if (hit(_probe, 0.42) || Math.hypot(_probe.x - nDapX, _probe.z - nDapZ) > 0.2) {
    nDapX = n.x; nDapZ = n.z;
  }

  /* Posición centrada para la entrega de bolso y pago (Beats 2-4) */
  let pCenterX = midX - fx * (0.58 * PERSON_SCALE);
  let pCenterZ = midZ - fz * (0.58 * PERSON_SCALE);
  let nCenterX = midX + fx * (0.58 * PERSON_SCALE);
  let nCenterZ = midZ + fz * (0.58 * PERSON_SCALE);

  _probe.x = pCenterX; _probe.z = pCenterZ;
  if (hit(_probe, 0.42) || Math.hypot(_probe.x - pCenterX, _probe.z - pCenterZ) > 0.22) {
    pCenterX = pDapX; pCenterZ = pDapZ;
  }
  _probe.x = nCenterX; _probe.z = nCenterZ;
  if (hit(_probe, 0.42) || Math.hypot(_probe.x - nCenterX, _probe.z - nCenterZ) > 0.22) {
    nCenterX = nDapX; nCenterZ = nDapZ;
  }

  const pEndA = Math.atan2(fx, fz);
  const nEndA = Math.atan2(-fx, -fz);

  n._resumeState = n._state;
  n._state = 'exchange';

  runtime.dap = {
    npc: n,
    anuelExchange: true,
    withBag,
    beat: 1,
    beatT: 0,
    slapped: false,
    handoffStarted: false,
    bagTransferred: false,
    paid: false,
    pStartX: P.x,
    pStartZ: P.z,
    pStartA: P.a,
    pDapX,
    pDapZ,
    pCenterX,
    pCenterZ,
    pEndA,
    nStartX: n.x,
    nStartZ: n.z,
    nStartA: n.m.rotation.y || 0,
    nDapX,
    nDapZ,
    nCenterX,
    nCenterZ,
    nEndA,
    bagStartPos: new THREE.Vector3(),
    bagStartQuat: new THREE.Quaternion(),
    bagStartScale: 1.15 * PERSON_SCALE
  };
  n.m.scale.setScalar(PERSON_SCALE);
  return true;
}

function abortAnuelExchange(d) {
  const n = d && d.npc;
  if (n) {
    if (n._handoffBag) {
      disposeLeatherBagMesh(n._handoffBag);
      n._handoffBag = null;
    }
    if (!d.paid) {
      setWornBagSuppressed(false);
    }
    if (d.bagTransferred && n._heldBag) {
      beginDeliverBagToHouse(n);
    } else {
      clearAnuelBagProps(n);
      if (n._resumeState === 'working' || n._resumeState === 'go_to_work') {
        n._state = n._resumeState;
      } else {
        beginPatrol(n);
      }
    }
  } else {
    setWornBagSuppressed(false);
  }
  GameState.runtime.dap = null;
}

function placeActors(pm, n, px, pz, pa, nx, nz, na) {
  const { P } = GameState;
  P.x = px;
  P.z = pz;
  P.y = onSlab(px, pz);
  P.vx = 0; P.vz = 0; P.vy = 0;
  P.a = pa;
  pm.position.set(P.x, P.y, P.z);
  pm.rotation.set(0, P.a, 0);

  n.x = nx;
  n.z = nz;
  const ny = onSlab(nx, nz);
  n.m.position.set(nx, ny, nz);
  n.m.rotation.set(0, na, 0);
  n.m.scale.setScalar(PERSON_SCALE);
}

export function stepAnuelDapExchange(dt) {
  const { G, P, SH, runtime } = GameState;
  const d = runtime.dap;
  if (!d || !d.anuelExchange) return;
  const pm = runtime.pm;
  const n = d.npc;

  if (
    !pm || !n || !n.m || G.paused || G.busy || SH.open || G.inside >= 0 ||
    P.veh || P.carjack || P.ragdollT > 0 || RagdollSystem.isActive(pm) ||
    n.dn > 0 || RagdollSystem.isActive(n.m)
  ) {
    abortAnuelExchange(d);
    return;
  }

  /* Mantener temporizador de burbuja emoji de Anuel */
  if (n.m.bb && n.m.bb.visible) {
    n.m.bt = (n.m.bt || 0) - dt;
    if (n.m.bt <= 0) { n.m.bt = 0; n.m.bb.visible = false; }
  }

  d.beatT += dt;

  /* ===== BEAT 1: DAP PRIMERO (igual al dap del juego) ===== */
  if (d.beat === 1) {
    const u = cl(d.beatT / BEAT1_DAP_DUR, 0, 1);
    const alignK = es_(cl(u / 0.24, 0, 1));
    placeActors(
      pm, n,
      d.pStartX + (d.pDapX - d.pStartX) * alignK,
      d.pStartZ + (d.pDapZ - d.pStartZ) * alignK,
      d.pStartA + angleDiff(d.pEndA, d.pStartA) * alignK,
      d.nStartX + (d.nDapX - d.nStartX) * alignK,
      d.nStartZ + (d.nDapZ - d.nStartZ) * alignK,
      d.nStartA + angleDiff(d.nEndA, d.nStartA) * alignK
    );

    animateHumanoid(pm, 'dap', { u }, dt);
    animateHumanoid(n.m, 'dap', { u }, dt);

    if (!d.slapped && u >= 0.44) {
      d.slapped = true;
      entCtx._snd('dap');

      pm.updateMatrixWorld(true);
      n.m.updateMatrixWorld(true);
      const pBone = pm.rig && pm.rig.bones && pm.rig.bones.handL;
      const nBone = n.m.rig && n.m.rig.bones && n.m.rig.bones.handL;
      if (pBone && nBone) {
        _vA.set(0, -0.08, 0.02).applyMatrix4(pBone.matrixWorld);
        _vB.set(0, -0.08, 0.02).applyMatrix4(nBone.matrixWorld);
        spawnSparks((_vA.x + _vB.x) * 0.5, (_vA.y + _vB.y) * 0.5, (_vA.z + _vB.z) * 0.5, 12, 0xffeb3b);
      } else {
        spawnSparks((P.x + n.x) * 0.5, P.y + 1.25 * PERSON_SCALE, (P.z + n.z) * 0.5, 12, 0xffeb3b);
      }

      const fx = GameState.fx || (GameState.fx = {});
      fx.shake = Math.min(1, (fx.shake || 0) + 0.10);
      fx.hitstop = Math.max(fx.hitstop || 0, 0.024);

      setF(n.m, 1);
      bubble(n.m, 1);
      n.m.bt = 3.5;
      setF(pm, 1);

      if (!d.withBag) {
        entCtx._say('🤝 Dap con Anuel · "Traeme un bolso de los turros y te tiro $2.000"');
      }
    }

    if (u >= 1) {
      if (!d.withBag) {
        /* Dap normal sin bolso: liberar jugador y volver a rutina de Anuel */
        runtime.dap = null;
        if (n._resumeState === 'working' || n._resumeState === 'go_to_work' || n._resumeState === 'leave_work') {
          n._state = n._resumeState;
        } else {
          beginPatrol(n);
        }
        return;
      }
      /* Pasar limpiamente a Beat 2: sacarse el bolso del hombro y entregarlo */
      d.beat = 2;
      d.beatT = 0;
    }
    return;
  }

  /* ===== BEAT 2: JUGADOR SE SACA EL BOLSO DEL HOMBRO Y SE LO DA A ANUEL ===== */
  if (d.beat === 2) {
    const u = cl(d.beatT / BEAT2_HANDOFF_DUR, 0, 1);
    const centerK = es_(cl(u / 0.25, 0, 1));
    placeActors(
      pm, n,
      d.pDapX + (d.pCenterX - d.pDapX) * centerK,
      d.pDapZ + (d.pCenterZ - d.pDapZ) * centerK,
      d.pEndA,
      d.nDapX + (d.nCenterX - d.nDapX) * centerK,
      d.nDapZ + (d.nCenterZ - d.nDapZ) * centerK,
      d.nEndA
    );

    applyPlayerBagHandoffPose(pm, u, dt);
    applyAnuelReceiveBagPose(n.m, 'reach', u, dt);

    pm.updateMatrixWorld(true);
    n.m.updateMatrixWorld(true);

    /* Instanciar el bolso en mundo en la posición exacta del hombro del jugador sin saltos */
    if (!d.handoffStarted) {
      d.handoffStarted = true;
      const got = getPlayerWornBagWorldTransform(d.bagStartPos, d.bagStartQuat, _vScale);
      if (got) {
        d.bagStartScale = _vScale.x || (1.15 * PERSON_SCALE);
      } else {
        d.bagStartPos.set(P.x, P.y + 1.15 * PERSON_SCALE, P.z);
        d.bagStartQuat.identity();
        d.bagStartScale = 1.15 * PERSON_SCALE;
      }
      if (n._handoffBag) disposeLeatherBagMesh(n._handoffBag);
      const prop = createLeatherBagMesh(1);
      prop.position.copy(d.bagStartPos);
      prop.quaternion.copy(d.bagStartQuat);
      prop.scale.setScalar(d.bagStartScale);
      WORLD_ROOT.add(prop);
      n._handoffBag = prop;
      setWornBagSuppressed(true);
    }

    const prop = n._handoffBag;
    if (prop) {
      const pHand = pm.rig && pm.rig.bones && pm.rig.bones.handR;
      const nHand = n.m.rig && n.m.rig.bones && n.m.rig.bones.handL;
      const dropWorld = ANUEL_STRAP_DROP * (d.bagStartScale || (1.15 * PERSON_SCALE));

      /* Pose objetivo colgando por la correa desde la mano izquierda del jugador (handR) */
      if (pHand) {
        _vA.set(0.0, -0.07, 0.03).applyMatrix4(pHand.matrixWorld);
        _vA.y -= dropWorld;
        _eTmp.set(0.06, (P.a || 0) + Math.PI * 0.5, 0.06, 'YXZ');
        _qA.setFromEuler(_eTmp);
      } else {
        _vA.set(P.x, P.y + 0.85 * PERSON_SCALE, P.z);
        _qA.copy(d.bagStartQuat);
      }

      /* Pose objetivo colgando por la correa desde la mano receptora de Anuel (handL) */
      if (nHand) {
        _vB.copy(ANUEL_PALM_LOCAL_POS).applyMatrix4(nHand.matrixWorld);
        _vB.y -= dropWorld;
        _eTmp.set(0.0, (n.m.rotation.y || 0) + Math.PI * 0.5, -0.07, 'YXZ');
        _qB.setFromEuler(_eTmp);
      } else {
        _vB.set(n.x, onSlab(n.x, n.z) + 0.85 * PERSON_SCALE, n.z);
        _qB.copy(_qA);
      }

      if (u < 0.34) {
        /* Aún apoyado en el hombro mientras la mano sube a agarrar la correa */
        if (getPlayerWornBagWorldTransform(_vC, _qC, _vScale)) {
          d.bagStartPos.copy(_vC);
          d.bagStartQuat.copy(_qC);
          prop.position.copy(_vC);
          prop.quaternion.copy(_qC);
        }
      } else if (u < 0.68) {
        /* Descolgándose suavemente por encima/costado del hombro hacia la mano izquierda del jugador */
        const t = es_((u - 0.34) / 0.34);
        const arc = Math.sin(t * Math.PI);
        const leftX = Math.cos(P.a);
        const leftZ = -Math.sin(P.a);
        prop.position.lerpVectors(d.bagStartPos, _vA, t);
        prop.position.x += leftX * arc * 0.16 * PERSON_SCALE;
        prop.position.y += arc * 0.20 * PERSON_SCALE;
        prop.position.z += leftZ * arc * 0.16 * PERSON_SCALE;
        prop.quaternion.copy(d.bagStartQuat).slerp(_qA, t);
      } else {
        /* Llevado hacia adelante desde la mano del jugador hasta la mano receptora de Anuel */
        const t = es_((u - 0.68) / 0.32);
        prop.position.lerpVectors(_vA, _vB, t);
        prop.position.y += Math.sin(t * Math.PI) * 0.05 * PERSON_SCALE;
        prop.quaternion.copy(_qA).slerp(_qB, t);
      }
    }

    if (u >= 1) {
      /* Contacto exacto: transferir el bolso a la mano derecha (handL) de Anuel */
      if (n._handoffBag) {
        n._handoffBag.updateMatrixWorld(true);
        n._handoffBag.getWorldPosition(_vD);
        n._handoffBag.getWorldQuaternion(_qC);
        disposeLeatherBagMesh(n._handoffBag);
        n._handoffBag = null;
        attachBagToAnuelHand(n, _vD, _qC);
      } else {
        attachBagToAnuelHand(n, _vB, _qB);
      }
      d.bagTransferred = true;
      d.beat = 3;
      d.beatT = 0;
    }
    return;
  }

  /* ===== BEAT 3: ANUEL RECIBE EL BOLSO EN SU MANO Y SE LO QUEDA SOSTENIENDO ===== */
  if (d.beat === 3) {
    const u = cl(d.beatT / BEAT3_RECEIVE_DUR, 0, 1);
    placeActors(pm, n, d.pCenterX, d.pCenterZ, d.pEndA, d.nCenterX, d.nCenterZ, d.nEndA);

    applyAnuelReceiveBagPose(n.m, 'receive', u, dt);
    applyPlayerRelaxAfterHandoffPose(pm, u, dt);
    updateAnuelHandBagBlend(n, dt);

    if (u >= 1) {
      d.beat = 4;
      d.beatT = 0;
    }
    return;
  }

  /* ===== BEAT 4: ANUEL PAGA $2000 CON LA OTRA MANO LIBRE (VACÍA) ===== */
  if (d.beat === 4) {
    const u = cl(d.beatT / BEAT4_PAY_DUR, 0, 1);
    placeActors(pm, n, d.pCenterX, d.pCenterZ, d.pEndA, d.nCenterX, d.nCenterZ, d.nEndA);

    applyAnuelPayEmptyHandPose(n.m, u, dt);
    applyPlayerReceivePayPose(pm, u, dt);
    updateAnuelHandBagBlend(n, dt);

    /* En el instante exacto del ápice del gesto de entregar con la mano libre vacía -> +$2000 */
    if (!d.paid && u >= 0.62) {
      d.paid = true;
      P.money = (P.money || 0) + ANUEL_BAG_REWARD;
      setWornBagSuppressed(false);
      removePlayerLeatherBag();

      n.m.updateMatrixWorld(true);
      const giveBone = n.m.rig && n.m.rig.bones && n.m.rig.bones.handR;
      if (giveBone) {
        _vA.set(0, -0.06, 0.04).applyMatrix4(giveBone.matrixWorld);
        spawnSparks(_vA.x, _vA.y, _vA.z, 10, 0x78c878);
      } else {
        spawnSparks((P.x + n.x) * 0.5, P.y + 1.2 * PERSON_SCALE, (P.z + n.z) * 0.5, 10, 0x78c878);
      }

      setF(n.m, 1);
      bubble(n.m, 1);
      n.m.bt = 3.5;
      entCtx._say('💵 Anuel te dio $2.000 por el bolso');
    }

    if (u >= 1) {
      /* Liberar control al jugador e iniciar Beat 5 (caminata de Anuel a la puerta de Casa de Anuel) */
      runtime.dap = null;
      beginDeliverBagToHouse(n);
    }
  }
}

/* ---------- Loop por frame del NPC Anuel ---------- */
export function stepAnuelNpc(dt) {
  const n = _anuel;
  if (!n || !n.m) return;
  const { G, P, runtime } = GameState;
  const isAuth = GameState.hooks?.isWorldAuthority ? GameState.hooks.isWorldAuthority() : true;
  if (!isAuth) return;

  /* Actualizar arco de lanzamiento del bolso y llave del garage */
  stepBagTossArc(n, dt);
  updateAnuelGarageKey(dt);

  /* Si Anuel murió, mantener cuerpo en el suelo hasta que el jugador recoja la llave */
  if (n.dead) {
    const hasKey = !!(GameState.anuelGarage && GameState.anuelGarage.hasKey);
    if (hasKey) {
      n.m.visible = false;
    } else {
      n.m.visible = G.inside < 0;
      if (RagdollSystem.isActive(n.m)) {
        const pPos = RagdollSystem.getPelvisPos(n.m);
        n.x = pPos.x;
        n.z = pPos.z;
      }
    }
    return;
  }

  /* Si está en medio del intercambio de dap/bolso, stepAnuelDapExchange lo controla */
  if (runtime.dap && runtime.dap.npc === n) {
    n.m.visible = G.inside < 0;
    return;
  }

  const out2 = G.inside < 0;
  const perf = !!GameState.O.perf;
  const maxD = perf ? 95 : 155;
  const dxP = n.x - P.x;
  const dzP = n.z - P.z;
  const dSq = dxP * dxP + dzP * dzP;
  const gy = onSlab(n.x, n.z);
  const vis = out2 && (dSq < maxD * maxD) && (dSq < 625 || FrustumCull.intersects(n.x, gy + 1.0, n.z, 1.5));
  if (n.m.visible !== vis) n.m.visible = vis;

  if (n.m.bb && n.m.bb.visible) {
    n.m.bt = (n.m.bt || 0) - dt;
    if (n.m.bt <= 0) { n.m.bt = 0; n.m.bb.visible = false; }
  }

  /* Recuperación limpia de ragdoll si fue chocado */
  if (n.dn > 0 || RagdollSystem.isActive(n.m)) {
    n.dn = Math.max(0, n.dn - dt);
    if (RagdollSystem.isActive(n.m)) {
      const pPos = RagdollSystem.getPelvisPos(n.m);
      n.x = pPos.x;
      n.z = pPos.z;
    }
    return;
  }

  n.m.rotation.x = 0;
  n.m.rotation.z = 0;
  n.m.scale.setScalar(PERSON_SCALE);

  const carryingBag = !!n._heldBag;

  /* ===== BEAT 5: CAMINANDO CON EL BOLSO EN LA MANO HASTA LA PUERTA DE CASA DE ANUEL ===== */
  if (n._state === 'deliver_bag_to_house') {
    const wp = n._route && n._route[n._routeIdx];
    if (!wp) {
      /* Llegó frente a la puerta -> iniciar Beat 6 */
      n._state = 'toss_bag_inside';
      n._tossT = 0;
      n._tossReleased = false;
      n._turnReadyT = 0;
    } else {
      const isLast = n._routeIdx >= n._route.length - 1;
      const reached = stepWalkToward(n, wp, ANUEL_DELIVER_SPEED, dt, isLast ? 0.42 : 0.72);
      if (reached) n._routeIdx++;
      const ny = onSlab(n.x, n.z);
      n.m.position.set(n.x, ny, n.z);
      if (vis) {
        _anuelWalkParams.ph = n.ph;
        _anuelWalkParams.speed = ANUEL_DELIVER_SPEED;
        _anuelWalkParams.lockArmL = carryingBag;
        _anuelWalkParams.lockArmR = false;
        animateHumanoid(n.m, 'walk', _anuelWalkParams, dt);
        if (carryingBag) {
          applyAnuelBagHoldPose(n.m, true, n.ph, dt);
          updateAnuelHandBagBlend(n, dt, Math.sin(n.ph) * 0.14, -0.09);
        }
      } else if (carryingBag) {
        updateAnuelHandBagBlend(n, dt, 0, -0.08);
      }
      return;
    }
  }

  /* ===== BEAT 6: EN LA PUERTA DE CASA DE ANUEL, LEVANTA EL BRAZO Y TIRA EL BOLSO ADENTRO ===== */
  if (n._state === 'toss_bag_inside') {
    const door = getCasaDoorGeometry();
    const curYaw = n.m.rotation.y || 0;
    const dYaw = angleDiff(door.doorFaceYaw, curYaw);
    n.m.rotation.y = curYaw + dYaw * (1 - Math.exp(-12 * dt));
    const ny = onSlab(n.x, n.z);
    n.m.position.set(n.x, ny, n.z);

    /* Esperar ~0.18s a quedar mirando derecho hacia la puerta antes de alzar el brazo */
    if (n._turnReadyT < 0.18 && Math.abs(dYaw) > 0.14) {
      n._turnReadyT += dt;
      if (vis) {
        _anuelIdleParams.noArm = false;
        _anuelIdleParams.lockArmL = carryingBag;
        _anuelIdleParams.lockArmR = false;
        _anuelIdleParams.onPuff = null;
        animateHumanoid(n.m, 'idle', _anuelIdleParams, dt);
        if (carryingBag) {
          applyAnuelBagHoldPose(n.m, false, n.ph, dt);
          updateAnuelHandBagBlend(n, dt, 0, -0.08);
        }
      }
      return;
    }

    n._tossT += dt;
    const u = cl(n._tossT / BEAT6_TOSS_DUR, 0, 1);
    if (vis) {
      applyAnuelBagTossPose(n.m, u, dt);
    }
    if (carryingBag && !n._tossReleased) {
      const swingP = u < 0.30 ? -0.35 * es_(u / 0.30) : (0.55 * es_(cl((u - 0.30) / 0.28, 0, 1)));
      updateAnuelHandBagBlend(n, dt, swingP, -0.08);
    }

    if (!n._tossReleased && u >= BEAT6_RELEASE_U) {
      n._tossReleased = true;
      launchBagTossIntoHouse(n);
    }

    if (u >= 1) {
      if (n._heldBag) {
        disposeLeatherBagMesh(n._heldBag);
        n._heldBag = null;
      }
      beginLeaveHouseSteps(n);
    }
    return;
  }

  /* Bajando los escalones de Casa de Anuel tras guardar el bolso */
  if (n._state === 'leave_house_steps') {
    const wp = n._route && n._route[n._routeIdx];
    if (!wp) {
      beginPatrol(n, 0);
    } else {
      const reached = stepWalkToward(n, wp, ANUEL_WALK_SPEED, dt, 0.55);
      if (reached) n._routeIdx++;
      const ny = onSlab(n.x, n.z);
      n.m.position.set(n.x, ny, n.z);
      if (vis) {
        _anuelWalkParams.ph = n.ph;
        _anuelWalkParams.speed = ANUEL_WALK_SPEED;
        _anuelWalkParams.lockArmL = false;
        _anuelWalkParams.lockArmR = false;
        animateHumanoid(n.m, 'walk', _anuelWalkParams, dt);
      }
      return;
    }
  }

  /* ===== RUTINA DE TRABAJO EN LOS DIABLOS CUSTOM ===== */
  if (n._state === 'go_to_work') {
    const wp = n._route && n._route[n._routeIdx];
    if (!wp) {
      n._state = 'working';
      n._workT = 0;
    } else {
      const isLast = n._routeIdx >= n._route.length - 1;
      const reached = stepWalkToward(n, wp, ANUEL_WALK_SPEED, dt, isLast ? 0.36 : 0.65);
      if (reached) n._routeIdx++;
      const ny = onSlab(n.x, n.z);
      n.m.position.set(n.x, ny, n.z);
      if (vis) {
        _anuelWalkParams.ph = n.ph;
        _anuelWalkParams.speed = ANUEL_WALK_SPEED;
        _anuelWalkParams.lockArmL = false;
        _anuelWalkParams.lockArmR = false;
        animateHumanoid(n.m, 'walk', _anuelWalkParams, dt);
      }
      return;
    }
  }

  if (n._state === 'working') {
    const st = n._workStation;
    const targetYaw = st ? st.faceYaw : (n.m.rotation.y || 0);
    const curYaw = n.m.rotation.y || 0;
    n.m.rotation.y = curYaw + angleDiff(targetYaw, curYaw) * (1 - Math.exp(-8 * dt));
    const ny = onSlab(n.x, n.z);
    n.m.position.set(n.x, ny, n.z);

    n._workT += dt;
    if (vis) {
      applyAnuelWorkPose(n.m, n._workT, st ? st.kind : 'workbench', dt);
    }

    if (n._workT >= (n._workDur || 16)) {
      beginLeaveWork(n);
    }
    return;
  }

  if (n._state === 'leave_work') {
    const wp = n._route && n._route[n._routeIdx];
    if (!wp) {
      beginPatrol(n, 6);
    } else {
      const reached = stepWalkToward(n, wp, ANUEL_WALK_SPEED, dt, 0.65);
      if (reached) n._routeIdx++;
      const ny = onSlab(n.x, n.z);
      n.m.position.set(n.x, ny, n.z);
      if (vis) {
        _anuelWalkParams.ph = n.ph;
        _anuelWalkParams.speed = ANUEL_WALK_SPEED;
        _anuelWalkParams.lockArmL = false;
        _anuelWalkParams.lockArmR = false;
        animateHumanoid(n.m, 'walk', _anuelWalkParams, dt);
      }
      return;
    }
  }

  /* ===== PATRULLA POR LA ZONA DE CASA DE ANUEL Y LOS DIABLOS CUSTOM ===== */
  n._workCooldown = Math.max(0, (n._workCooldown || 0) - dt);

  if ((n._pauseT || 0) > 0) {
    n._pauseT = Math.max(0, n._pauseT - dt);
    const ny = onSlab(n.x, n.z);
    n.m.position.set(n.x, ny, n.z);
    if (vis) {
      _anuelIdleParams.noArm = false;
      _anuelIdleParams.lockArmL = false;
      _anuelIdleParams.lockArmR = false;
      _anuelIdleParams.onPuff = null;
      animateHumanoid(n.m, 'idle', _anuelIdleParams, dt);
    }
    return;
  }

  const wps = getPatrolWaypoints();
  const idx = ((n._patrolIdx || 0) % wps.length + wps.length) % wps.length;
  const wp = wps[idx];
  const reached = stepWalkToward(n, wp, ANUEL_WALK_SPEED, dt, 0.70);
  const ny = onSlab(n.x, n.z);
  n.m.position.set(n.x, ny, n.z);

  if (reached) {
    n._patrolStopsUntilWork = Math.max(0, (n._patrolStopsUntilWork || 0) - 1);
    /* Al pasar cerca de Los Diablos Custom o al vencer el temporizador, entra a trabajar al taller */
    const nearDiablos = wp.tag === 'diablos_apron' || wp.tag === 'courtyard_east';
    if (n._workCooldown <= 0 && (nearDiablos || n._patrolStopsUntilWork <= 0)) {
      beginGoToWork(n);
      return;
    }
    n._pauseT = wp.pause ? rnd(wp.pause * 0.7, wp.pause * 1.25) : 0;
    n._patrolIdx = (idx + 1) % wps.length;
  }

  if (vis) {
    _anuelWalkParams.ph = n.ph;
    _anuelWalkParams.speed = ANUEL_WALK_SPEED;
    _anuelWalkParams.lockArmL = false;
    _anuelWalkParams.lockArmR = false;
    animateHumanoid(n.m, 'walk', _anuelWalkParams, dt);
  }
}

/* ---------- Inicialización, reset y hook de diagnóstico ---------- */
function installAnuelDebugHook() {
  if (typeof window === 'undefined') return;
  window.__anuelDebug = {
    getState() {
      const n = _anuel;
      const { P, runtime } = GameState;
      const d = runtime && runtime.dap && runtime.dap.anuelExchange ? runtime.dap : null;
      const door = getCasaDoorGeometry();
      if (!n) return { ready: false };
      return {
        ready: true,
        state: n._state,
        beat: d ? d.beat : (n._state === 'deliver_bag_to_house' ? 5 : n._state === 'toss_bag_inside' ? 6 : 0),
        beatT: d ? +d.beatT.toFixed(3) : (n._state === 'toss_bag_inside' ? +(n._tossT || 0).toFixed(3) : 0),
        paid: d ? !!d.paid : null,
        x: +n.x.toFixed(2),
        y: +n.m.position.y.toFixed(2),
        z: +n.z.toFixed(2),
        yaw: +(n.m.rotation.y || 0).toFixed(3),
        hasHeldBag: !!n._heldBag,
        hasHandoffBag: !!n._handoffBag,
        tossingBag: !!n._tossBag,
        insideLosDiablos: isInsideLosDiablos(n.x, n.z),
        workStation: n._workStation ? n._workStation.name : null,
        distToPlayer: +Math.hypot(n.x - P.x, n.z - P.z).toFixed(2),
        distToCasaDoor: +Math.hypot(n.x - door.doorStand.x, n.z - door.doorStand.z).toFixed(2),
        playerHasBag: hasPlayerLeatherBag(),
        playerMoney: P.money,
        glbMounted: !!(n.m && n.m.rig && n.m.rig.anuelMounted),
        dapActive: !!(runtime && runtime.dap),
        visible: !!(n.m && n.m.visible)
      };
    },
    coords() {
      return {
        casaAnuel: getCasaAnchor(),
        casaDoor: getCasaDoorGeometry(),
        tuningBay: getTuningBay(),
        patrolWaypoints: getPatrolWaypoints(),
        workStations: getWorkStations()
      };
    },
    teleportPlayerNear(dist = 2.0) {
      const n = _anuel;
      const { P, runtime } = GameState;
      if (!n || !P) return false;
      const yaw = n.m.rotation.y || 0;
      let px = n.x + Math.sin(yaw) * dist;
      let pz = n.z + Math.cos(yaw) * dist;
      _probe.x = px; _probe.z = pz;
      hit(_probe, 0.45);
      px = _probe.x; pz = _probe.z;
      const py = onSlab(px, pz);
      P.veh = null;
      P.x = px; P.y = py; P.z = pz;
      P.vx = P.vy = P.vz = 0;
      P.a = Math.atan2(n.x - px, n.z - pz);
      if (runtime.pm) {
        runtime.pm.position.set(px, py, pz);
        runtime.pm.rotation.set(0, P.a, 0);
        runtime.pm.visible = true;
      }
      return { x: +px.toFixed(2), y: +py.toFixed(2), z: +pz.toFixed(2), dist: +Math.hypot(n.x - px, n.z - pz).toFixed(2) };
    },
    giveBag() {
      return equipPlayerLeatherBag();
    },
    removeBag() {
      return removePlayerLeatherBag();
    },
    triggerDap(autoMove = true) {
      const n = _anuel;
      if (!n) return false;
      if (autoMove && Math.hypot(n.x - GameState.P.x, n.z - GameState.P.z) > 2.5) {
        this.teleportPlayerNear(1.9);
      }
      return startAnuelDap(n);
    },
    goWorkNow(stationIdx = 0) {
      const n = _anuel;
      if (!n) return false;
      if (GameState.runtime.dap && GameState.runtime.dap.npc === n) GameState.runtime.dap = null;
      clearAnuelBagProps(n);
      beginGoToWork(n, stationIdx);
      return true;
    },
    teleportToWork(stationIdx = 0, bringPlayer = false) {
      const n = _anuel;
      if (!n) return false;
      if (GameState.runtime.dap && GameState.runtime.dap.npc === n) GameState.runtime.dap = null;
      clearAnuelBagProps(n);
      const stations = getWorkStations();
      const st = stations[((stationIdx % stations.length) + stations.length) % stations.length];
      const spot = st.entryRoute[st.entryRoute.length - 1];
      n.x = spot.x;
      n.z = spot.z;
      n.m.position.set(n.x, onSlab(n.x, n.z), n.z);
      n.m.rotation.set(0, st.faceYaw, 0);
      n._workStation = st;
      n._state = 'working';
      n._workT = 0;
      n._workDur = 18;
      if (bringPlayer) this.teleportPlayerNear(-2.2);
      return { station: st.name, x: +n.x.toFixed(2), z: +n.z.toFixed(2) };
    },
    skipToDoor() {
      const n = _anuel;
      if (!n || n._state !== 'deliver_bag_to_house') return false;
      const door = getCasaDoorGeometry();
      n.x = door.stepsBottom.x;
      n.z = door.stepsBottom.z;
      n.m.position.set(n.x, onSlab(n.x, n.z), n.z);
      n._route = [door.stepsTop, door.doorStand];
      n._routeIdx = 0;
      return true;
    }
  };
}

export function initAnuelNpc() {
  const { world, runtime } = GameState;
  const ca = getCasaAnchor();
  const sx = ca.x + 5.2;
  const sz = ca.z + 16.5;
  const sy = onSlab(sx, sz);

  const m = person(0xebe5d8, 0xe8e2d5, 0xc89572, WORLD_ROOT, {
    skin: 'anuel',
    style: 'jacket',
    hair: 0,
    hairCol: 0x161412,
    castShadow: true
  });
  m.position.set(sx, sy, sz);
  m.rotation.y = 0.65;

  const anuelNpc = {
    m,
    lb: null,
    x: sx,
    z: sz,
    hx: sx,
    hz: sz,
    _origHx: sx,
    _origHz: sz,
    _origFace: 0.65,
    _inInterior: -1,
    face: 0.65,
    pace: 0,
    ax: 0,
    dir: 1,
    ph: 0,
    pauseT: 0,
    dn: 0,
    dead: 0,
    hp: 100,
    vx: 0,
    vz: 0,
    _anuelNpc: 1,
    _netId: 'anuel',
    _state: 'patrol',
    _patrolIdx: 0,
    _pauseT: 0,
    _route: [],
    _routeIdx: 0,
    _workStation: null,
    _workT: 0,
    _workDur: 16,
    _workCooldown: 26,
    _patrolStopsUntilWork: 3,
    _lastStationIdx: -1,
    _stuckT: 0,
    _stuckSide: 1,
    _bagHandPivot: null,
    _heldBag: null,
    _handoffBag: null,
    _tossBag: null,
    _tossAnim: null,
    _handBlendT: 1,
    _tossT: 0,
    _tossReleased: false,
    _turnReadyT: 0
  };

  world.npcs.push(anuelNpc);
  runtime.anuelNpc = anuelNpc;
  _anuel = anuelNpc;

  /* Objeto 3D de la llave del doble garage de Casa de Anuel (dorada con llavero rojo Ducati) */
  if (!runtime.anuelKeyDrop) {
    const kg = new THREE.Group();
    const kInner = new THREE.Group();
    kInner.rotation.x = -0.35;
    kInner.scale.setScalar(1.28);
    const kGold = markShared(new THREE.MeshBasicMaterial({ color: 0xffd54f }));
    const kRedFob = markShared(new THREE.MeshBasicMaterial({ color: 0xe01020 }));
    const kHead = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.06, 8, 18), kGold);
    kHead.position.z = -0.22;
    kInner.add(kHead);
    const kFob = new THREE.Mesh(UNIT_BOX, kRedFob);
    kFob.scale.set(0.18, 0.06, 0.24);
    kFob.position.z = -0.44;
    kInner.add(kFob);
    const kStem = new THREE.Mesh(UNIT_BOX, kGold);
    kStem.scale.set(0.09, 0.07, 0.52);
    kStem.position.z = 0.16;
    kInner.add(kStem);
    const kTooth1 = new THREE.Mesh(UNIT_BOX, kGold);
    kTooth1.scale.set(0.08, 0.14, 0.08);
    kTooth1.position.set(0, -0.09, 0.26);
    kInner.add(kTooth1);
    const kTooth2 = new THREE.Mesh(UNIT_BOX, kGold);
    kTooth2.scale.set(0.08, 0.18, 0.08);
    kTooth2.position.set(0, -0.11, 0.38);
    kInner.add(kTooth2);
    kg.add(kInner);
    const kHalo = new THREE.Mesh(
      new THREE.TorusGeometry(0.64, 0.045, 8, 24),
      markShared(new THREE.MeshBasicMaterial({ color: 0xff5252, transparent: true, opacity: 0.85 }))
    );
    kHalo.rotation.x = Math.PI / 2;
    kg.add(kHalo);
    kg.visible = false;
    WORLD_ROOT.add(kg);
    const klb = label('🗝️ LLAVE DEL GARAGE DE ANUEL', sx, 1.85, sz, 0.45, WORLD_ROOT);
    klb.visible = false;
    runtime.anuelKeyDrop = {
      m: kg, lb: klb, x: sx, y: 0, z: sz, vx: 0, vy: 0, vz: 0, spin: 0, landed: 0, pickupCd: 0, active: 0
    };
  }

  installAnuelDebugHook();
  return anuelNpc;
}

export function resetAnuelNpc() {
  const n = _anuel;
  if (!n) return;
  if (GameState.runtime && GameState.runtime.dap && GameState.runtime.dap.npc === n) {
    GameState.runtime.dap = null;
  }
  setWornBagSuppressed(false);
  clearAnuelBagProps(n);
  RagdollSystem.stop(n.m);
  resetHumanoidPose(n.m);
  setF(n.m, 0);
  if (n.m.bb) n.m.bb.visible = false;

  const ca = getCasaAnchor();
  n.x = ca.x + 5.2;
  n.z = ca.z + 16.5;
  n.hx = n.x;
  n.hz = n.z;
  n.dn = 0;
  n.dead = 0;
  n.hp = 100;
  n.vx = 0;
  n.vz = 0;
  const kd = GameState.runtime && GameState.runtime.anuelKeyDrop;
  if (kd) {
    kd.active = 0;
    kd.landed = 0;
    kd.pickupCd = 0;
    kd.vx = kd.vy = kd.vz = 0;
    if (kd.m) kd.m.visible = false;
    if (kd.lb) kd.lb.visible = false;
  }
  n.ph = 0;
  n.m.visible = true;
  n.m.position.set(n.x, onSlab(n.x, n.z), n.z);
  n.m.rotation.set(0, 0.65, 0);
  n.m.scale.setScalar(PERSON_SCALE);
  n._workCooldown = 26;
  n._patrolStopsUntilWork = 3;
  n._lastStationIdx = -1;
  n._workStation = null;
  beginPatrol(n, 0);
}
