/* ===== src/offroadTrailerHeist.js — Camioneta enganchada al trailer con físicas articuladas, robo y persecución de los 3 NPCs ===== */
import { GameState, PERSON_SCALE, cl, es_, registerResetHandler } from './state.js';
import { Cam, FrustumCull, M, UNIT_BOX, UNIT_CYL, UNIT_SPH } from './graphics.js';
import { onSlab } from './world.js';
import {
  ensureVehicleDoors, forceDetachPlayerVehicle, getVehicleSeatSpec, getVehicleSeatWorldPose,
  hit, rayWall, setVehicleDoor, updateVehicleWheels
} from './physics.js';
import { spawnVeh } from './entities/vehicleModels.js';
import { animateHumanoid, bubble, setF } from './humanoid.js';
import { RagdollSystem } from './ragdoll.js';
import { OFFROAD_NPC_ANCHOR } from './offroadCircuitData.js';
import { getGroundBelowTrailer, setDoorOpen } from './offroadTrailer.js';

/* ===== Constantes de acople camioneta + trailer ===== */
export const HEIST_DIALOGUE_TEXT = 'ee que haces wacho veni para aca';
export const CONFRONT_DIALOGUE_TEXT = 'porque hiciste eso? a mi me parece una falta de respeto';

/* Posición por defecto de la camioneta en el paddock (alineada con TRUCK_DEFAULT_POSE de offroadTrailer.js) */
export const DEFAULT_TOW_TRUCK_POSE = {
  x: -168.5,
  z: 287.60,
  a: Math.PI
};

/* Punto de bola de remolque en espacio local de la camioneta ('truck', largo 5.4m -> paragolpes trasero z=-2.70) */
export const TRUCK_HITCH_LOCAL = {
  x: 0,
  y: 0.52,
  z: -2.82
};

const MAX_JACKKNIFE_RAD = 1.20;        /* ~69° máximo de articulación antes de tope físico */
const PADDOCK_HOME_RADIUS = 16.0;      /* Distancia para considerar si el trailer sigue en el paddock */
const DIALOGUE_DISPLAY_SEC = 6.8;
const DIALOGUE_REPEAT_COOLDOWN = 9.5;
const CHASE_GIVEUP_PLAYER_DIST = 125;  /* Si te alejás >125m de los 3 NPCs durante varios segundos, vuelven al paddock */
const CHASE_GIVEUP_TIME = 12.0;

/* Scratch matemáticos reutilizables (cero allocs por frame) */
const _eul = new THREE.Euler(0, 0, 0, 'YXZ');
const _quat = new THREE.Quaternion();
const _vec = new THREE.Vector3();
const _hitchWorld = { x: 0, y: 0, z: 0 };
const _axleProbe = { x: 0, y: 0, z: 0 };

/* ===== Dependencias inyectadas desde offroadRaces.js ===== */
let _getEntries = () => [];
let _getTrailer = () => null;
let _onHeistStart = null;
let _say = () => {};
let _snd = () => {};

let _inited = false;
let _towTruck = null;
let _homePose = { x: DEFAULT_TOW_TRUCK_POSE.x, z: DEFAULT_TOW_TRUCK_POSE.z, a: DEFAULT_TOW_TRUCK_POSE.a };

/* ===== Estado de física articulada del trailer ===== */
const _tow = {
  attached: true,
  initialized: false,
  prevHx: 0,
  prevHy: 0,
  prevHz: 0,
  x: 0,
  y: 0,
  z: 0,
  yaw: DEFAULT_TOW_TRUCK_POSE.a,
  pitch: 0,
  roll: 0,
  axleX: 0,
  axleY: 0,
  axleZ: 0,
  roadSpeed: 0,
  distFromHome: 0
};

/* ===== Estado del robo y persecución de los 3 NPCs ===== */
const _heist = {
  active: false,         /* true desde que el jugador roba la camioneta hasta reset o retorno completo */
  everStolen: false,     /* true una vez robada la camioneta+tráiler hasta reset o recuperación por los dueños */
  chasing: false,        /* true mientras los 3 NPCs están corriendo detrás del jugador */
  returning: false,      /* true mientras los NPCs vuelven caminando al paddock tras perder al jugador */
  triggeredCount: 0,
  elapsed: 0,
  farTimer: 0,
  dialogueTimer: 0,
  dialogueCooldown: 0,
  chasers: []            /* [{ entry, npc, idx, baseSpd, latSlot, stuckT, lastX, lastZ, bubbleCd, slideDir }] */
};

/* ===== Estado de intento de abrir la puerta del conductor (no frena ni atrapa hasta abrirla!) ===== */
const DOOR_OPEN_GRAB_START_DIST = 1.65;
const DOOR_OPEN_GRAB_BREAK_DIST = 2.35;
const DOOR_OPEN_GRAB_START_SPD = 5.5;
const DOOR_OPEN_GRAB_BREAK_SPD = 7.2;
const DOOR_OPEN_GRAB_DUR = 0.58;

const _doorAttempt = {
  npc: null,
  side: 'fr',
  armSide: 'R',
  t: 0,
  dur: DOOR_OPEN_GRAB_DUR,
  cooldown: 0
};

function cancelDoorAttempt(closeDoor = false) {
  if (_doorAttempt.npc && closeDoor && _towTruck) {
    setVehicleDoor(_towTruck, _doorAttempt.side, false, true);
  }
  _doorAttempt.npc = null;
  _doorAttempt.t = 0;
  _doorAttempt.cooldown = closeDoor ? 0.35 : 0;
}

/* ===== Estado de la confrontación (sacan al jugador, 2 agarran, 1 reta, ragdoll, suben y se van con 1 atrás en la caja) ===== */
const _confront = {
  phase: 'idle',         /* 'idle' | 'pull_out' | 'grab_approach' | 'hold_speech' | 'throw_ragdoll' | 'board_truck' | 'drive_away' */
  t: 0,
  wasInTruck: false,
  detached: false,
  thrown: false,
  grabL: null,
  grabR: null,
  speaker: null,
  driver: null,
  cabPass: null,
  bedRider: null,
  spotX: 0,
  spotZ: 0,
  faceYaw: 0,
  driverDoorSide: 'fr',
  passDoorSide: 'fl',
  pullStart: null,
  boardStates: null,
  driveWaypoints: [],
  driveWpIdx: 0,
  driveElapsed: 0,
  driveStuckT: 0,
  driveLastX: 0,
  driveLastZ: 0,
  driveRevT: 0,
  catchX: 0,
  catchZ: 0
};
const _confrontCamTarget = new THREE.Vector3();
const _confrontLook = new THREE.Vector3();
const _confrontSeatTmp = { spec: null, x: 0, y: 0, z: 0, pitch: 0, yaw: 0, roll: 0 };

/* ===== Banner de diálogo inferior estilo GTA ===== */
let _dlgEl = null;
let _dlgTextEl = null;

function ensureDialogueBanner() {
  if (typeof document === 'undefined' || !document.body) return null;
  if (_dlgEl && _dlgEl.parentNode) return _dlgEl;

  _dlgEl = document.createElement('div');
  _dlgEl.id = 'offroad-heist-dialogue';
  _dlgEl.setAttribute('role', 'status');
  _dlgEl.setAttribute('aria-live', 'polite');
  _dlgEl.style.cssText =
    'position:fixed;left:50%;bottom:calc(env(safe-area-inset-bottom,0px) + 28px);' +
    'transform:translate(-50%,10px);z-index:45;pointer-events:none;' +
    'max-width:min(680px,calc(100vw - 32px));padding:9px 20px;border-radius:4px;' +
    'background:linear-gradient(180deg,rgba(8,10,14,0.84) 0%,rgba(6,8,12,0.92) 100%);' +
    'border:1px solid rgba(255,255,255,0.22);border-bottom:3px solid #f0c850;' +
    'box-shadow:0 8px 26px rgba(0,0,0,0.78);text-align:center;' +
    'opacity:0;visibility:hidden;transition:opacity 0.2s ease,transform 0.2s ease,visibility 0s linear 0.2s;';

  _dlgTextEl = document.createElement('span');
  _dlgTextEl.style.cssText =
    'font-family:var(--ui-font,"Segoe UI",system-ui,-apple-system,sans-serif);' +
    'font-weight:700;font-size:clamp(15px,1.75vw,20px);line-height:1.3;letter-spacing:0.015em;' +
    'color:#f8fafc;text-shadow:-2px -2px 0 #000,2px -2px 0 #000,-2px 2px 0 #000,2px 2px 0 #000,0 2px 8px rgba(0,0,0,0.95);';
  _dlgTextEl.textContent = HEIST_DIALOGUE_TEXT;
  _dlgEl.appendChild(_dlgTextEl);
  document.body.appendChild(_dlgEl);
  return _dlgEl;
}

export function showHeistDialogue(text = HEIST_DIALOGUE_TEXT, duration = DIALOGUE_DISPLAY_SEC) {
  const el = ensureDialogueBanner();
  if (!el || !_dlgTextEl) return;
  _dlgTextEl.textContent = text;
  _heist.dialogueTimer = Math.max(_heist.dialogueTimer, duration);
  el.style.visibility = 'visible';
  el.style.transition = 'opacity 0.2s ease,transform 0.2s ease,visibility 0s linear 0s';
  el.style.opacity = '1';
  el.style.transform = 'translate(-50%,0)';
}

export function hideHeistDialogue() {
  _heist.dialogueTimer = 0;
  if (!_dlgEl) return;
  _dlgEl.style.transition = 'opacity 0.25s ease,transform 0.25s ease,visibility 0s linear 0.25s';
  _dlgEl.style.opacity = '0';
  _dlgEl.style.transform = 'translate(-50%,10px)';
  _dlgEl.style.visibility = 'hidden';
}

/* ===== Utilidades matemáticas ===== */
function wrapAngle(a) {
  let x = (a || 0) % (Math.PI * 2);
  if (x > Math.PI) x -= Math.PI * 2;
  else if (x < -Math.PI) x += Math.PI * 2;
  return x;
}

function getOutdoorBounds(pad = 6) {
  const wb = GameState.world && GameState.world.worldBounds;
  const lim = GameState.G.lim || 190;
  return {
    minX: wb ? wb.minX + pad : -Math.max(190, lim),
    maxX: wb ? wb.maxX - pad : Math.max(190, lim),
    minZ: wb ? wb.minZ + pad : -Math.max(190, lim),
    maxZ: wb ? wb.maxZ - pad : Math.max(190, lim)
  };
}

/* ===== Adaptador flexible de geometría / métodos del módulo src/offroadTrailer.js ===== */
function resolveTrailerObject() {
  if (typeof _getTrailer === 'function') {
    const t = _getTrailer();
    if (t) return t;
  }
  if (GameState.hooks && typeof GameState.hooks.getOffroadTrailer === 'function') {
    return GameState.hooks.getOffroadTrailer();
  }
  return null;
}

function getTrailerGeom(trailer) {
  /* Medidas sincronizadas con offroadTrailer.js (hitchLocalZ=4.25, axleLocalZ=-0.40, width=3.64, length=5.80) */
  const specs = trailer?.specs || null;
  const hitchLocalZ = Number.isFinite(trailer?.hitchLocalZ)
    ? trailer.hitchLocalZ
    : (Number.isFinite(trailer?.hitchLocalPos?.z) ? trailer.hitchLocalPos.z : 4.25);
  const hitchLocalY = Number.isFinite(trailer?.hitchLocalY)
    ? trailer.hitchLocalY
    : (Number.isFinite(trailer?.hitchLocalPos?.y) ? trailer.hitchLocalPos.y : 0.52);
  const axleLocalZ = Number.isFinite(trailer?.axleLocalZ)
    ? trailer.axleLocalZ
    : (Number.isFinite(trailer?.axleZ) ? trailer.axleZ : -0.40);
  const halfWidth = Number.isFinite(trailer?.halfWidth)
    ? trailer.halfWidth
    : (Number.isFinite(trailer?.width)
      ? trailer.width * 0.5
      : (Number.isFinite(specs?.width) ? specs.width * 0.5 : 1.82));
  const trackHalfW = Number.isFinite(trailer?.trackHalfW)
    ? trailer.trackHalfW
    : Math.max(1.1, halfWidth - 0.16);
  const rearLocalZ = Number.isFinite(trailer?.rearLocalZ)
    ? trailer.rearLocalZ
    : (Number.isFinite(trailer?.length)
      ? -trailer.length * 0.5
      : (Number.isFinite(specs?.length) ? -specs.length * 0.5 : -2.90));
  const leverArm = Math.max(1.8, hitchLocalZ - axleLocalZ);
  return { hitchLocalZ, hitchLocalY, axleLocalZ, halfWidth, trackHalfW, rearLocalZ, leverArm };
}

function applyTrailerPose(trailer, x, y, z, yaw, pitch, roll) {
  if (!trailer) return;
  if (typeof trailer.setPose === 'function') {
    trailer.setPose(x, y, z, yaw, pitch, roll);
  } else if (typeof trailer.setWorldTransform === 'function') {
    trailer.setWorldTransform({ x, y, z, yaw, pitch, roll });
  } else if (typeof trailer.setTransform === 'function') {
    trailer.setTransform(x, y, z, yaw, pitch, roll);
  } else {
    /* Fallback directo sobre el grupo Three.js si no hay setter */
    const grp = trailer.group || trailer.mesh || trailer.root;
    if (grp) {
      grp.position.set(x, y, z);
      grp.rotation.order = 'YXZ';
      grp.rotation.set(pitch, yaw, roll);
    }
    if (typeof trailer.syncAttachedBikes === 'function') {
      trailer.syncAttachedBikes();
    }
  }
}

function spinTrailerWheels(trailer, roadSpeed, dt) {
  if (!trailer) return;
  if (typeof trailer.updateWheels === 'function') {
    trailer.updateWheels(roadSpeed, dt);
  } else if (typeof trailer.spinWheels === 'function') {
    trailer.spinWheels(roadSpeed, dt);
  }
}

function getLoadedBikeCount(trailer) {
  if (!trailer) return 3;
  if (typeof trailer.getLoadedBikeCount === 'function') {
    const n = Number(trailer.getLoadedBikeCount());
    return Number.isFinite(n) ? cl(n, 0, 3) : 3;
  }
  if (typeof trailer.isBikeAttached === 'function') {
    let cnt = 0;
    for (let lvl = 1; lvl <= 3; lvl++) {
      if (trailer.isBikeAttached(lvl)) cnt++;
    }
    return cnt;
  }
  return 3;
}

/* ===== Construcción y spawning de la camioneta de tiro ('truck' / Pickup Truck Quaternius) ===== */
function attachTowHitchVisual(truckMesh) {
  if (!truckMesh || truckMesh._offroadTowHitchMesh) return;
  const grp = new THREE.Group();
  grp.name = 'OffroadTowHitch';
  grp.userData.keep = 1;
  grp.userData.ignoreBullets = true;

  const steelDark = M(0x1f242c);
  const steelMid = M(0x454d58);
  const chromeMat = M(0xd8e0ea);

  /* Travesaño del chasis debajo del paragolpes trasero */
  const crossBar = new THREE.Mesh(UNIT_BOX, steelDark);
  crossBar.scale.set(1.18, 0.09, 0.11);
  crossBar.position.set(0, 0.44, -2.52);
  crossBar.userData.ignoreBullets = true;
  grp.add(crossBar);

  /* Tubo receptor cuadrado hacia atrás */
  const receiver = new THREE.Mesh(UNIT_BOX, steelDark);
  receiver.scale.set(0.11, 0.10, 0.36);
  receiver.position.set(0, 0.44, -2.68);
  receiver.userData.ignoreBullets = true;
  grp.add(receiver);

  /* Lengüeta metálica + cuello de bola */
  const tongue = new THREE.Mesh(UNIT_BOX, steelMid);
  tongue.scale.set(0.08, 0.04, 0.22);
  tongue.position.set(0, 0.46, -2.79);
  tongue.userData.ignoreBullets = true;
  grp.add(tongue);

  const neck = new THREE.Mesh(UNIT_CYL, steelMid);
  neck.scale.set(0.026, 0.06, 0.026);
  neck.position.set(0, 0.49, TRUCK_HITCH_LOCAL.z);
  neck.userData.ignoreBullets = true;
  grp.add(neck);

  /* Bola de enganche cromada */
  const ball = new THREE.Mesh(UNIT_SPH, chromeMat);
  ball.scale.setScalar(0.045);
  ball.position.set(0, TRUCK_HITCH_LOCAL.y, TRUCK_HITCH_LOCAL.z);
  ball.userData.ignoreBullets = true;
  grp.add(ball);

  truckMesh.add(grp);
  truckMesh._offroadTowHitchMesh = grp;
}

function resolveHomePose() {
  const trailer = resolveTrailerObject();
  const custom = trailer?.getDefaultTruckPose?.() || trailer?.defaultTruckPose || null;
  if (custom && Number.isFinite(custom.x) && Number.isFinite(custom.z)) {
    const ang = Number.isFinite(custom.a) ? custom.a : (Number.isFinite(custom.yaw) ? custom.yaw : DEFAULT_TOW_TRUCK_POSE.a);
    _homePose = {
      x: custom.x,
      z: custom.z,
      a: ang
    };
  } else {
    _homePose = {
      x: DEFAULT_TOW_TRUCK_POSE.x,
      z: DEFAULT_TOW_TRUCK_POSE.z,
      a: DEFAULT_TOW_TRUCK_POSE.a
    };
  }
  return _homePose;
}

function placeTruckClean(v, x, z, a) {
  if (!v) return;
  const y = getGroundBelowTrailer(x, z);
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
  v._slopeP = 0;
  v._slopeR = 0;
  v.squat = 0;
  v.squatVel = 0;
  v.airborne = false;
  v.tumbling = false;
  v.flipped = false;
  v.destroyed = false;
  v._placed = false;
  if (v.m) {
    v.m.visible = true;
    v.m.position.set(x, y, z);
    v.m.rotation.order = 'YXZ';
    v.m.rotation.set(0, a, 0);
  }
}

function ensureTowTruck() {
  const world = GameState.world;
  if (!world || !Array.isArray(world.vehs)) return null;

  /* Si ya existe y sigue en world.vehs, reutilizarla */
  if (_towTruck && world.vehs.indexOf(_towTruck) >= 0) {
    attachTowHitchVisual(_towTruck.m);
    return _towTruck;
  }

  const pose = resolveHomePose();
  const truck = spawnVeh('truck', pose.x, pose.z, pose.a);
  if (!truck) return null;

  placeTruckClean(truck, pose.x, pose.z, pose.a);
  truck._isOffroadTowTruck = true;
  truck.displayName = 'Camioneta Pickup';
  truck._netId = 'offroad_tow_truck';
  /* Robable / manejable libremente por el jugador */
  truck.npcDriven = false;
  truck._raceLocked = false;
  truck.locked = 0;

  attachTowHitchVisual(truck.m);
  _towTruck = truck;
  return _towTruck;
}

/* ===== Cálculo del punto mundial de la bola de enganche en la camioneta ===== */
function computeTruckHitchWorld(truck, out) {
  const baseY = truck.airborne
    ? (truck.y != null ? truck.y : getGroundBelowTrailer(truck.x, truck.z))
    : (truck.m ? truck.m.position.y : getGroundBelowTrailer(truck.x, truck.z, truck.y));
  const effPitch = (truck.pitch || 0) + (truck._slopeP || 0);
  const effRoll = (truck.roll || 0) + (truck._slopeR || 0);
  const effYaw = truck.a || 0;

  _eul.set(effPitch, effYaw, effRoll, 'YXZ');
  _quat.setFromEuler(_eul);
  _vec.set(TRUCK_HITCH_LOCAL.x, TRUCK_HITCH_LOCAL.y, TRUCK_HITCH_LOCAL.z).applyQuaternion(_quat);

  out.x = truck.x + _vec.x;
  out.y = baseY + _vec.y;
  out.z = truck.z + _vec.z;
  return out;
}

/* ===== Alineación inicial del trailer detrás de la camioneta ===== */
function snapTrailerBehindTruck() {
  const truck = ensureTowTruck();
  const trailer = resolveTrailerObject();
  if (!truck || !trailer) return;

  const geom = getTrailerGeom(trailer);
  const h = computeTruckHitchWorld(truck, _hitchWorld);
  const yaw = truck.a || 0;
  const sinY = Math.sin(yaw);
  const cosY = Math.cos(yaw);

  const tx = h.x - sinY * geom.hitchLocalZ;
  const tz = h.z - cosY * geom.hitchLocalZ;
  const ax = tx + sinY * geom.axleLocalZ;
  const az = tz + cosY * geom.axleLocalZ;
  const axleGroundY = getGroundBelowTrailer(ax, az);

  const rx = cosY;
  const rz = -sinY;
  const yR = getGroundBelowTrailer(ax + rx * geom.trackHalfW, az + rz * geom.trackHalfW, axleGroundY);
  const yL = getGroundBelowTrailer(ax - rx * geom.trackHalfW, az - rz * geom.trackHalfW, axleGroundY);
  const roll = cl(Math.atan2(yR - yL, 2 * geom.trackHalfW), -0.32, 0.32);

  const hitchDeckY = h.y - geom.hitchLocalY;
  const pitch = cl(-Math.atan2(hitchDeckY - axleGroundY, geom.leverArm), -0.34, 0.34);
  const tCenter = (0 - geom.axleLocalZ) / geom.leverArm;
  const ty = axleGroundY + (hitchDeckY - axleGroundY) * tCenter;

  _tow.initialized = true;
  _tow.attached = true;
  _tow.prevHx = h.x;
  _tow.prevHy = h.y;
  _tow.prevHz = h.z;
  _tow.x = tx;
  _tow.y = ty;
  _tow.z = tz;
  _tow.yaw = yaw;
  _tow.pitch = pitch;
  _tow.roll = roll;
  _tow.axleX = ax;
  _tow.axleY = axleGroundY;
  _tow.axleZ = az;
  _tow.roadSpeed = 0;
  _tow.distFromHome = Math.hypot(truck.x - _homePose.x, truck.z - _homePose.z);

  if (typeof trailer.setHitched === 'function') {
    trailer.setHitched(true);
  }
  if (typeof trailer.setTowing === 'function') {
    trailer.setTowing(_tow.distFromHome > 0.35);
  }
  applyTrailerPose(trailer, tx, ty, tz, yaw, pitch, roll);
}

/* ===== Física articulada del trailer remolcado (adelante, reversa, curvas, lomas, colisiones y peso) ===== */
function stepTrailerTowingPhysics(dt) {
  const truck = ensureTowTruck();
  const trailer = resolveTrailerObject();
  if (!truck || !trailer) return;

  if (!_tow.initialized) {
    snapTrailerBehindTruck();
    return;
  }

  _tow.distFromHome = Math.hypot(truck.x - _homePose.x, truck.z - _homePose.z);
  if (!_tow.attached) return;

  const geom = getTrailerGeom(trailer);
  const h = computeTruckHitchWorld(truck, _hitchWorld);

  const dhx = h.x - _tow.prevHx;
  const dhz = h.z - _tow.prevHz;
  const moveDist = Math.hypot(dhx, dhz);

  /* Si la camioneta fue teletransportada lejos (ej. reset o spawn remoto), realinear limpiamente */
  if (moveDist > 12.0) {
    snapTrailerBehindTruck();
    return;
  }

  /* Desactivar colisionadores estáticos del tráiler antes del chequeo de eje si se está remolcando o robando */
  const isTowingNow = isPlayerStealingTowTruck() || moveDist > 0.005 || _tow.distFromHome > 0.35;
  if (typeof trailer.setTowing === 'function') {
    trailer.setTowing(isTowingNow);
  }

  const safeDt = Math.max(dt, 1e-4);

  /* Integración cinemática articulada en sub-pasos para máxima precisión en curvas cerradas y reversa */
  let yaw = _tow.yaw;
  let signedArc = 0;
  const subSteps = moveDist > 0.08 ? 4 : 2;
  const stepDhx = dhx / subSteps;
  const stepDhz = dhz / subSteps;

  for (let s = 0; s < subSteps; s++) {
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    const rx = Math.cos(yaw);
    const rz = -Math.sin(yaw);

    const dsLong = stepDhx * fx + stepDhz * fz;
    const dsLat = stepDhx * rx + stepDhz * rz;
    signedArc += dsLong;

    /* Tasa de giro física de remolque de eje único/tándem: dYaw = dsLat / L */
    yaw = wrapAngle(yaw + dsLat / geom.leverArm);

    /* Límite físico anti-tijera (jackknife) respecto al ángulo de la camioneta */
    const rel = wrapAngle(yaw - (truck.a || 0));
    if (rel > MAX_JACKKNIFE_RAD) {
      yaw = wrapAngle((truck.a || 0) + MAX_JACKKNIFE_RAD);
    } else if (rel < -MAX_JACKKNIFE_RAD) {
      yaw = wrapAngle((truck.a || 0) - MAX_JACKKNIFE_RAD);
    }
  }

  /* Posición de centro y eje trasero derivados con acople 100% rígido a la bola de remolque */
  let sinY = Math.sin(yaw);
  let cosY = Math.cos(yaw);
  let tx = h.x - sinY * geom.hitchLocalZ;
  let tz = h.z - cosY * geom.hitchLocalZ;
  let ax = tx + sinY * geom.axleLocalZ;
  let az = tz + cosY * geom.axleLocalZ;

  /* Colisión suave del eje trasero del trailer contra muros/edificios/cercas */
  const preAx = ax;
  const preAz = az;
  const approxAxleY = getGroundBelowTrailer(ax, az, _tow.axleY);
  _axleProbe.x = ax;
  _axleProbe.y = approxAxleY + 0.35;
  _axleProbe.z = az;
  const colRadius = Math.max(0.85, geom.halfWidth * 0.88);
  const hitWall = moveDist > 0.002 && hit(_axleProbe, colRadius);
  if (hitWall) {
    const pushDist = Math.hypot(_axleProbe.x - preAx, _axleProbe.z - preAz);
    if (pushDist > 0.005) {
      /* Orientar el trailer desde el eje empujado hacia la bola de enganche */
      const toHx = h.x - _axleProbe.x;
      const toHz = h.z - _axleProbe.z;
      if (Math.hypot(toHx, toHz) > 0.5) {
        let corrYaw = Math.atan2(toHx, toHz);
        const relCorr = wrapAngle(corrYaw - (truck.a || 0));
        if (Math.abs(relCorr) > MAX_JACKKNIFE_RAD) {
          corrYaw = wrapAngle((truck.a || 0) + Math.sign(relCorr) * MAX_JACKKNIFE_RAD);
        }
        yaw = corrYaw;
        sinY = Math.sin(yaw);
        cosY = Math.cos(yaw);
        tx = h.x - sinY * geom.hitchLocalZ;
        tz = h.z - cosY * geom.hitchLocalZ;
        ax = tx + sinY * geom.axleLocalZ;
        az = tz + cosY * geom.axleLocalZ;
      }
      /* Frenar un poco la camioneta si el trailer roza contra un muro */
      if (GameState.P.veh === truck && pushDist > 0.04) {
        const drag = Math.exp(-3.5 * dt);
        truck.vx = (truck.vx || 0) * drag;
        truck.vz = (truck.vz || 0) * drag;
        truck.v = (truck.v || 0) * drag;
      }
    }
  }

  /* Altura de terreno, pitch acoplado (bola delantera + ruedas traseras) y roll lateral */
  const axleGroundY = getGroundBelowTrailer(ax, az, _tow.axleY);
  const rx = cosY;
  const rz = -sinY;
  const yR = getGroundBelowTrailer(ax + rx * geom.trackHalfW, az + rz * geom.trackHalfW, axleGroundY);
  const yL = getGroundBelowTrailer(ax - rx * geom.trackHalfW, az - rz * geom.trackHalfW, axleGroundY);

  const hitchDeckY = h.y - geom.hitchLocalY;
  const targetPitch = cl(-Math.atan2(hitchDeckY - axleGroundY, geom.leverArm), -0.36, 0.36);
  const targetRoll = cl(Math.atan2(yR - yL, 2 * geom.trackHalfW), -0.32, 0.32);

  const attK = 1 - Math.exp(-14 * dt);
  const pitch = _tow.pitch + (targetPitch - _tow.pitch) * attK;
  const roll = _tow.roll + (targetRoll - _tow.roll) * attK;

  const tCenter = (0 - geom.axleLocalZ) / geom.leverArm;
  const ty = axleGroundY + (hitchDeckY - axleGroundY) * tCenter;

  /* Sensación realista de peso/arrastre en la camioneta cuando remolca el trailer cargado */
  if (GameState.P.veh === truck && !truck.airborne && !truck.flipped) {
    const bikesInside = getLoadedBikeCount(trailer);
    const spd = Math.hypot(truck.vx || 0, truck.vz || 0);
    if (spd > 0.6) {
      /* Arrastre leve proporcional a la carga (3 motos = un poco más pesado, pero ágil y divertido) */
      const towDrag = (0.09 + bikesInside * 0.025) * cl(spd / 16, 0.2, 1.15);
      const damp = Math.exp(-towDrag * dt);
      truck.vx *= damp;
      truck.vz *= damp;
      truck.v = truck.vx * Math.sin(truck.a) + truck.vz * Math.cos(truck.a);

      /* Tope de velocidad realista remolcando (la camioneta normal da ~21 m/s; con trailer ~19 m/s) */
      const maxTowSpd = 19.2 - bikesInside * 0.35;
      if (spd > maxTowSpd) {
        const s = maxTowSpd / spd;
        truck.vx *= s;
        truck.vz *= s;
        truck.v *= s;
      }
    }

    /* Si está haciendo tijera al límite en reversa, limitar el yawVel para no encimar el trailer */
    const relAng = wrapAngle(yaw - (truck.a || 0));
    if (Math.abs(relAng) >= MAX_JACKKNIFE_RAD - 0.06 && (truck.v || 0) < -0.3) {
      if ((truck.yawVel || 0) * relAng < 0) {
        truck.yawVel *= 0.25;
      }
    }
  }

  /* Guardar estado y actualizar el trailer + sus ruedas + las 3 motos adentro */
  const roadSpeed = signedArc / safeDt;
  _tow.prevHx = h.x;
  _tow.prevHy = h.y;
  _tow.prevHz = h.z;
  _tow.x = tx;
  _tow.y = ty;
  _tow.z = tz;
  _tow.yaw = yaw;
  _tow.pitch = pitch;
  _tow.roll = roll;
  _tow.axleX = ax;
  _tow.axleY = axleGroundY;
  _tow.axleZ = az;
  _tow.roadSpeed = roadSpeed;

  applyTrailerPose(trailer, tx, ty, tz, yaw, pitch, roll);
  spinTrailerWheels(trailer, roadSpeed, dt);

  /* Si la camioneta empieza a circular con la rampa abierta, cerrarla automáticamente */
  if (Math.hypot(truck.vx || 0, truck.vz || 0) > 2.5 && (trailer.isDoorOpen?.() || (trailer.doorTarget || 0) > 0.5)) {
    setDoorOpen(false);
  }
}

/* ===== Detección de robo y persecución de los 3 NPCs ===== */
function isPlayerStealingTowTruck() {
  const { P } = GameState;
  if (!_towTruck || _towTruck.destroyed) return false;
  if (P.veh === _towTruck) return true;
  if (P.enteringVeh && P.enteringVeh.v === _towTruck && P.enteringVeh.phase !== 'walk') {
    return true;
  }
  return false;
}

function buildChasersFromEntries() {
  const entries = (typeof _getEntries === 'function' ? _getEntries() : null) || [];
  const list = [];
  const speeds = [7.15, 7.45, 6.90];
  const latSlots = [-1.25, 0.0, 1.25];

  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    const npc = entry && entry.npc;
    if (!npc || !npc.m) continue;

    /* Tomar control de todos los NPCs del circuito (los 3 rivales/dueños) */
    npc._offroadControlled = true;
    npc._heistChasing = true;
    npc.raceActive = false;
    npc.m.visible = true;
    npc.m.scale.setScalar(PERSON_SCALE);
    if (npc.lb) npc.lb.visible = false;

    if (!npc.dead && !(npc.dn > 0) && !RagdollSystem.isActive(npc.m)) {
      setF(npc.m, 3); /* Cara enojada */
      bubble(npc.m, 3);
    }

    list.push({
      entry,
      npc,
      idx: i,
      baseSpd: speeds[i % speeds.length],
      latSlot: latSlots[i % latSlots.length],
      stuckT: 0,
      lastX: npc.x,
      lastZ: npc.z,
      bubbleCd: 1.5 + i * 1.1,
      slideDir: i === 0 ? -1 : 1
    });
  }
  return list;
}

function startHeistChase() {
  const wasActive = _heist.active;
  _heist.active = true;
  _heist.everStolen = true;
  _heist.chasing = true;
  _heist.returning = false;
  _heist.farTimer = 0;
  _heist.triggeredCount++;

  if (!wasActive) {
    _heist.elapsed = 0;
  }

  /* Notificar a @staging / offroadRaces para cerrar menú o abortar staging pendiente */
  if (typeof _onHeistStart === 'function') {
    try { _onHeistStart(_towTruck); } catch (_) {}
  }

  /* Cerrar la puerta trasera del trailer suavemente si estaba abierta al robar la camioneta para que no raspe el suelo */
  const trailer = resolveTrailerObject();
  if (trailer) {
    if (typeof trailer.setDoorOpen === 'function' && trailer.isDoorOpen?.()) {
      trailer.setDoorOpen(false);
    }
    if (typeof trailer.onHeistStart === 'function') {
      try { trailer.onHeistStart(); } catch (_) {}
    }
  }

  /* Activar persecución en los 3 NPCs */
  _heist.chasers = buildChasersFromEntries();

  /* Mostrar el diálogo exacto abajo en pantalla */
  showHeistDialogue(HEIST_DIALOGUE_TEXT, DIALOGUE_DISPLAY_SEC);
  _heist.dialogueCooldown = DIALOGUE_REPEAT_COOLDOWN;
  _snd('notif');
}

/* Empuje OBB suave para que los 3 NPCs esquiven la carrocería de la camioneta y el trailer sin atravesarlos */
function pushNpcOutOfOBB(npc, cx, cz, yaw, halfW, halfL, margin) {
  const dx = npc.x - cx;
  const dz = npc.z - cz;
  const maxR = Math.hypot(halfW, halfL) + margin + 0.6;
  if (Math.abs(dx) > maxR || Math.abs(dz) > maxR) return false;

  const cs = Math.cos(yaw);
  const sn = Math.sin(yaw);
  const lx = dx * cs - dz * sn;
  const lz = dx * sn + dz * cs;
  const hx = halfW + margin;
  const hz = halfL + margin;

  if (Math.abs(lx) >= hx || Math.abs(lz) >= hz) return false;

  const penX = hx - Math.abs(lx);
  const penZ = hz - Math.abs(lz);
  let plx = 0;
  let plz = 0;
  if (penX < penZ) plx = lx >= 0 ? penX : -penX;
  else plz = lz >= 0 ? penZ : -penZ;

  npc.x += plx * cs + plz * sn;
  npc.z += -plx * sn + plz * cs;
  return true;
}

function stepHeistChasers(dt) {
  const { G, P } = GameState;
  const chasers = _heist.chasers;
  if (!chasers.length) {
    /* Si los entries aparecieron después del init, intentar cargarlos */
    _heist.chasers = buildChasersFromEntries();
    if (!_heist.chasers.length) return;
  }

  const trailer = resolveTrailerObject();
  const geom = getTrailerGeom(trailer);
  const ob = getOutdoorBounds(6);

  /* Objetivo principal: si el jugador maneja la camioneta, apuntar a la trasera del trailer / costado para perseguir de cerca */
  const inTruck = !!(P.veh && P.veh === _towTruck);
  const inAnyVeh = !!P.veh;
  const targetBaseX = inAnyVeh ? P.veh.x : P.x;
  const targetBaseZ = inAnyVeh ? P.veh.z : P.z;
  const targetSpd = inAnyVeh ? Math.hypot(P.veh.vx || 0, P.veh.vz || 0) : Math.hypot(P.vx || 0, P.vz || 0);

  /* Si el jugador entró a un interior, los NPCs vuelven al paddock */
  if (G.inside >= 0) {
    cancelDoorAttempt(false);
    _heist.chasing = false;
    _heist.returning = true;
    return;
  }

  if (_doorAttempt.cooldown > 0) {
    _doorAttempt.cooldown = Math.max(0, _doorAttempt.cooldown - dt);
  }

  /* Si el jugador ya no está en la camioneta, cancelar cualquier intento de abrir la puerta */
  if (!inTruck && _doorAttempt.npc) {
    cancelDoorAttempt(false);
  }

  /* Precalcular punto mundial de la puerta del conductor para intentos de apertura */
  let driverDoorX = 0;
  let driverDoorZ = 0;
  let driverDoorSide = 'fr';
  let driverArmSide = 'R';
  if (inTruck && _towTruck) {
    const specD = getVehicleSeatSpec(_towTruck);
    const csD = Math.cos(_towTruck.a || 0);
    const snD = Math.sin(_towTruck.a || 0);
    driverDoorX = _towTruck.x + csD * specD.doorLx + snD * specD.doorLz;
    driverDoorZ = _towTruck.z - snD * specD.doorLx + csD * specD.doorLz;
    driverDoorSide = specD.doorLx < 0 ? 'fr' : 'fl';
    driverArmSide = driverDoorSide === 'fr' ? 'R' : 'L';
  }

  /* Validar si un intento en curso de abrir la puerta se rompe (jugador aceleró o salió del alcance) */
  if (_doorAttempt.npc && inTruck && _towTruck) {
    const aNpc = _doorAttempt.npc;
    const brokenNpc = !aNpc.m || aNpc.dead || aNpc.dn > 0 || RagdollSystem.isActive(aNpc.m);
    const distToDoor = Math.hypot(aNpc.x - driverDoorX, aNpc.z - driverDoorZ);
    if (brokenNpc || targetSpd >= DOOR_OPEN_GRAB_BREAK_SPD || distToDoor > DOOR_OPEN_GRAB_BREAK_DIST) {
      cancelDoorAttempt(true);
    }
  }

  let closestDist = Infinity;
  let aliveCount = 0;

  for (let i = 0; i < _heist.chasers.length; i++) {
    const ch = _heist.chasers[i];
    const npc = ch.npc;
    if (!npc || !npc.m) continue;

    /* Respetar ragdoll o NPC abatido */
    if (npc.dead || npc.dn > 0 || RagdollSystem.isActive(npc.m)) {
      if (RagdollSystem.isActive(npc.m)) {
        const pPos = RagdollSystem.getPelvisPos(npc.m);
        npc.x = cl(pPos.x, ob.minX, ob.maxX);
        npc.z = cl(pPos.z, ob.minZ, ob.maxZ);
      }
      continue;
    }

    aliveCount++;
    const distToPlayer = Math.hypot(targetBaseX - npc.x, targetBaseZ - npc.z);
    if (distToPlayer < closestDist) closestDist = distToPlayer;

    /* Visibilidad garantizada durante la persecución (incluso mirando por retrovisor/cámara trasera) */
    npc.m.visible = distToPlayer < 175;
    if (npc.lb) npc.lb.visible = false;

    /* Si este dueño está intentando abrir la puerta del conductor ahora mismo */
    if (_doorAttempt.npc === npc && inTruck && _towTruck) {
      _doorAttempt.t += dt;
      /* Acompañar físicamente la puerta si la camioneta avanza despacio (sin frenarla ni bloquear al jugador) */
      const dxD = driverDoorX - npc.x;
      const dzD = driverDoorZ - npc.z;
      const dDoor = Math.hypot(dxD, dzD);
      if (dDoor > 0.05) {
        const followSpd = Math.min(ch.baseSpd * 1.18, dDoor / Math.max(dt, 1e-4));
        const step = Math.min(dDoor, followSpd * dt);
        npc.x += (dxD / dDoor) * step;
        npc.z += (dzD / dDoor) * step;
      }
      const lookTruck = Math.atan2(_towTruck.x - npc.x, _towTruck.z - npc.z);
      npc.face = wrapAngle((npc.face || 0) + wrapAngle(lookTruck - (npc.face || 0)) * (1 - Math.exp(-16 * dt)));
      const gyD = onSlab(npc.x, npc.z);
      npc.m.position.set(npc.x, gyD, npc.z);
      npc.m.rotation.order = 'YXZ';
      npc.m.rotation.set(0, npc.face, 0);
      setF(npc.m, 3);
      animateHumanoid(npc.m, 'clip', {
        clip: _doorAttempt.armSide === 'R' ? 'DoorOpenR' : 'DoorOpenL',
        t: Math.min(_doorAttempt.t, 0.43)
      }, dt);

      const dStates = ensureVehicleDoors(_towTruck);
      const dObj = dStates ? dStates[_doorAttempt.side] : null;
      const doorIsOpen = !dObj || dObj.open >= 0.88;
      const stillInReach = Math.hypot(npc.x - driverDoorX, npc.z - driverDoorZ) < DOOR_OPEN_GRAB_BREAK_DIST;
      if (_doorAttempt.t >= _doorAttempt.dur && doorIsOpen && stillInReach && targetSpd < DOOR_OPEN_GRAB_BREAK_SPD && _confront.phase === 'idle' && G.inside < 0 && !GameState.SH?.open) {
        cancelDoorAttempt(false);
        startConfrontation(true, true);
        return;
      }
      continue;
    }

    /* Calcular punto objetivo individualizado (formación escalonada de los 3 NPCs detrás del jugador/trailer) */
    let goalX = targetBaseX;
    let goalZ = targetBaseZ;
    if (inTruck && _tow.initialized) {
      /* Perseguir detrás de la parte trasera del trailer, escalonados lateralmente para que se vean los 3 */
      const sinT = Math.sin(_tow.yaw);
      const cosT = Math.cos(_tow.yaw);
      const rTx = cosT;
      const rTz = -sinT;
      const rearOff = geom.rearLocalZ - 1.35;
      const trailRearX = _tow.x + sinT * rearOff;
      const trailRearZ = _tow.z + cosT * rearOff;
      /* Si la camioneta va a velocidad alcanzable a pie, ir directo a la puerta del conductor para abrirla */
      if (targetSpd < 8.0 && distToPlayer < 22) {
        const specT = getVehicleSeatSpec(_towTruck);
        const cs = Math.cos(_towTruck.a || 0), sn = Math.sin(_towTruck.a || 0);
        const dSign = specT.doorLx < 0 ? -1 : 1;
        if (ch.idx === 0) {
          goalX = driverDoorX;
          goalZ = driverDoorZ;
        } else if (ch.idx === 1) {
          goalX = _towTruck.x + cs * (-specT.doorLx) + sn * specT.doorLz;
          goalZ = _towTruck.z - sn * (-specT.doorLx) + cs * specT.doorLz;
        } else {
          goalX = _towTruck.x + cs * (dSign * 2.55) + sn * (specT.doorLz + 0.9);
          goalZ = _towTruck.z - sn * (dSign * 2.55) + cs * (specT.doorLz + 0.9);
        }
      } else {
        goalX = trailRearX + rTx * ch.latSlot;
        goalZ = trailRearZ + rTz * ch.latSlot;
      }
    } else if (!inAnyVeh) {
      /* Jugador a pie: rodearlo ligeramente en semicírculo */
      const baseAng = Math.atan2(npc.x - targetBaseX, npc.z - targetBaseZ);
      const spreadAng = baseAng + (ch.idx - 1) * 0.48;
      goalX = targetBaseX + Math.sin(spreadAng) * 1.95;
      goalZ = targetBaseZ + Math.cos(spreadAng) * 1.95;
    }

    const dx = goalX - npc.x;
    const dz = goalZ - npc.z;
    const distGoal = Math.hypot(dx, dz);

    const stopDist = inAnyVeh ? (targetSpd < 1.2 ? 0.45 : 0.65) : 0.85;
    let moveSpd = 0;

    if (distGoal > stopDist) {
      let dirX = dx / distGoal;
      let dirZ = dz / distGoal;

      /* Separación entre los 3 NPCs para que no se encimen */
      for (let j = 0; j < _heist.chasers.length; j++) {
        if (i === j) continue;
        const other = _heist.chasers[j].npc;
        if (!other || other.dead || other.dn > 0) continue;
        const sx = npc.x - other.x;
        const sz = npc.z - other.z;
        const sd = Math.hypot(sx, sz);
        if (sd > 0.01 && sd < 1.15) {
          const push = (1.15 - sd) * 0.9;
          dirX += (sx / sd) * push;
          dirZ += (sz / sd) * push;
        }
      }

      /* Esquive si quedó trabado contra una cerca, caseta o pared */
      const movedSinceCheck = Math.hypot(npc.x - ch.lastX, npc.z - ch.lastZ);
      if (movedSinceCheck < 0.35 * dt * 10) {
        ch.stuckT += dt;
      } else {
        ch.stuckT = Math.max(0, ch.stuckT - dt * 2.0);
        ch.lastX = npc.x;
        ch.lastZ = npc.z;
      }
      if (ch.stuckT > 0.35) {
        const perpX = -dirZ * ch.slideDir;
        const perpZ = dirX * ch.slideDir;
        dirX = dirX * 0.35 + perpX * 0.95;
        dirZ = dirZ * 0.35 + perpZ * 0.95;
        if (ch.stuckT > 1.6) {
          ch.slideDir = -ch.slideDir;
          ch.stuckT = 0.4;
        }
      }

      const dLen = Math.hypot(dirX, dirZ) || 1;
      dirX /= dLen;
      dirZ /= dLen;

      /* Velocidad de sprint enérgica (con leve burst cuando el camión arranca para que los 3 salgan corriendo fuerte detrás) */
      const catchupBoost = distToPlayer > 14 && distToPlayer < 45 ? 1.12 : 1.0;
      moveSpd = ch.baseSpd * catchupBoost;

      npc.x += dirX * moveSpd * dt;
      npc.z += dirZ * moveSpd * dt;

      /* Colisiones con mundo, camioneta y trailer */
      hit(npc, 0.48);
      if (_towTruck) {
        pushNpcOutOfOBB(npc, _towTruck.x, _towTruck.z, _towTruck.a || 0, 1.18, 2.75, 0.42);
      }
      if (_tow.initialized) {
        const trailerHalfL = Math.max(2.6, (geom.hitchLocalZ - geom.rearLocalZ) * 0.5);
        pushNpcOutOfOBB(npc, _tow.x, _tow.z, _tow.yaw, geom.halfWidth, trailerHalfL, 0.42);
      }
      hit(npc, 0.48);

      npc.x = cl(npc.x, ob.minX, ob.maxX);
      npc.z = cl(npc.z, ob.minZ, ob.maxZ);

      const desiredFace = Math.atan2(dirX, dirZ);
      const dA = wrapAngle(desiredFace - (npc.face || 0));
      npc.face = wrapAngle((npc.face || 0) + dA * (1 - Math.exp(-12 * dt)));
      npc.ph = (npc.ph || 0) + dt * (moveSpd * 1.62);
    } else {
      /* Alcanzó al jugador detenido: lo encara enojado gritándole */
      const lookAng = Math.atan2(targetBaseX - npc.x, targetBaseZ - npc.z);
      const dA = wrapAngle(lookAng - (npc.face || 0));
      npc.face = wrapAngle((npc.face || 0) + dA * (1 - Math.exp(-10 * dt)));
    }

    const gy = onSlab(npc.x, npc.z);
    npc.m.position.set(npc.x, gy, npc.z);
    npc.m.rotation.order = 'YXZ';
    npc.m.rotation.set(0, npc.face, 0);

    /* Animación de persecución enérgica con expresión enojada */
    setF(npc.m, 3);
    if (moveSpd > 0.35) {
      const waveAmt = 0.55 + 0.45 * Math.sin(_heist.elapsed * 3.8 + ch.idx * 2.1);
      animateHumanoid(npc.m, 'chase_sprint', {
        ph: npc.ph,
        speed: moveSpd,
        time: _heist.elapsed + ch.idx * 0.65,
        wave: waveAmt
      }, dt);
    } else {
      /* Quieto cerca del jugador gritando y agitando el brazo */
      animateHumanoid(npc.m, 'wave', { time: _heist.elapsed * 1.45 + ch.idx * 1.1 }, dt);
    }

    /* Burbujas enojadas periódicas sobre los 3 NPCs */
    ch.bubbleCd -= dt;
    if (ch.bubbleCd <= 0 && distToPlayer < 45) {
      bubble(npc.m, 3);
      ch.bubbleCd = 3.8 + ch.idx * 0.9;
    }
  }

  /* Iniciar apertura de puerta del conductor (sin frenar al jugador) o atraparlo a pie */
  if (_confront.phase === 'idle' && _heist.elapsed > 0.35 && G.inside < 0 && !GameState.SH?.open) {
    if (inTruck && _towTruck && !_doorAttempt.npc && _doorAttempt.cooldown <= 0 && targetSpd < DOOR_OPEN_GRAB_START_SPD) {
      let bestNpc = null;
      let bestDoorD = DOOR_OPEN_GRAB_START_DIST;
      for (let i = 0; i < _heist.chasers.length; i++) {
        const n = _heist.chasers[i].npc;
        if (!n || n.dead || n.dn > 0 || RagdollSystem.isActive(n.m)) continue;
        const d = Math.hypot(n.x - driverDoorX, n.z - driverDoorZ);
        if (d < bestDoorD) {
          bestDoorD = d;
          bestNpc = n;
        }
      }
      if (bestNpc) {
        _doorAttempt.npc = bestNpc;
        _doorAttempt.side = driverDoorSide;
        _doorAttempt.armSide = driverArmSide;
        _doorAttempt.t = 0;
        _doorAttempt.dur = DOOR_OPEN_GRAB_DUR;
        setVehicleDoor(_towTruck, driverDoorSide, true, true);
        bubble(bestNpc.m, 3);
      }
    } else if (!inAnyVeh && !P.ragdollT && !P.passenger && !P.enteringVeh && _towTruck && Math.hypot(P.x - _towTruck.x, P.z - _towTruck.z) < 40) {
      let caught = false;
      for (let i = 0; i < _heist.chasers.length; i++) {
        const n = _heist.chasers[i].npc;
        if (!n || n.dead || n.dn > 0 || RagdollSystem.isActive(n.m)) continue;
        if (Math.hypot(n.x - P.x, n.z - P.z) < 1.95) {
          caught = true;
          break;
        }
      }
      if (caught) {
        startConfrontation(false, false);
        return;
      }
    }
  }

  /* Re-disparar el diálogo abajo si siguen cerca y se cumplió el cooldown */
  if (closestDist < 24 && _heist.dialogueCooldown <= 0 && _heist.dialogueTimer <= 0 && aliveCount > 0) {
    showHeistDialogue(HEIST_DIALOGUE_TEXT, 5.2);
    _heist.dialogueCooldown = DIALOGUE_REPEAT_COOLDOWN;
  }

  /* Si el jugador se escapó muy lejos por suficiente tiempo, los 3 NPCs vuelven al paddock */
  if (aliveCount === 0 || closestDist > CHASE_GIVEUP_PLAYER_DIST) {
    _heist.farTimer += dt;
    if (_heist.farTimer >= CHASE_GIVEUP_TIME) {
      cancelDoorAttempt(false);
      _heist.chasing = false;
      _heist.returning = true;
      _heist.farTimer = 0;
    }
  } else {
    _heist.farTimer = 0;
  }
}

function stepReturningChasers(dt) {
  let allHome = true;
  const ob = getOutdoorBounds(6);

  for (let i = 0; i < _heist.chasers.length; i++) {
    const ch = _heist.chasers[i];
    const npc = ch.npc;
    const spot = ch.entry && ch.entry.spot;
    if (!npc || !npc.m || !spot) continue;

    if (npc.dead || npc.dn > 0 || RagdollSystem.isActive(npc.m)) {
      allHome = false;
      continue;
    }

    const dx = spot.npcX - npc.x;
    const dz = spot.npcZ - npc.z;
    const dist = Math.hypot(dx, dz);

    if (dist > 0.6) {
      allHome = false;
      /* Si están lejísimos del jugador y del paddock, recortar distancia para no tardar minutos */
      const distPlayer = Math.hypot(GameState.P.x - npc.x, GameState.P.z - npc.z);
      if (dist > 75 && distPlayer > 85) {
        npc.x = spot.npcX;
        npc.z = spot.npcZ;
      } else {
        const walkSpd = 3.6;
        npc.x = cl(npc.x + (dx / dist) * walkSpd * dt, ob.minX, ob.maxX);
        npc.z = cl(npc.z + (dz / dist) * walkSpd * dt, ob.minZ, ob.maxZ);
        hit(npc, 0.48);
        npc.face = Math.atan2(dx, dz);
        npc.ph = (npc.ph || 0) + dt * 5.8;
        animateHumanoid(npc.m, 'walk', { ph: npc.ph, speed: walkSpd }, dt);
      }
      const gy = onSlab(npc.x, npc.z);
      npc.m.position.set(npc.x, gy, npc.z);
      npc.m.rotation.set(0, npc.face, 0);
    } else {
      const gy = onSlab(spot.npcX, spot.npcZ);
      npc.x = spot.npcX;
      npc.z = spot.npcZ;
      npc.face = spot.npcA;
      npc.m.position.set(spot.npcX, gy, spot.npcZ);
      npc.m.rotation.set(0, spot.npcA, 0);
      if (npc.lb) {
        npc.lb.position.set(spot.npcX, gy + 2.4 * PERSON_SCALE, spot.npcZ);
        npc.lb.visible = true;
      }
      setF(npc.m, 0);
      npc._offroadControlled = false;
      npc._heistChasing = false;
    }
  }

  if (allHome) {
    _heist.returning = false;
    /* Si la camioneta sigue robada lejos, _heist.active queda false hasta que vuelvan a subir cerca del paddock o reset */
    if (isTrailerAtPaddock()) {
      _heist.active = false;
    }
  }
}

/* ===== Secuencia de confrontación: sacan al jugador, 2 agarran, 1 reta, ragdoll y se van con 1 atrás en la caja ===== */
function clearConfrontState() {
  _confront.phase = 'idle';
  _confront.t = 0;
  _confront.wasInTruck = false;
  _confront.detached = false;
  _confront.thrown = false;
  _confront.grabL = null;
  _confront.grabR = null;
  _confront.speaker = null;
  _confront.driver = null;
  _confront.cabPass = null;
  _confront.bedRider = null;
  _confront.pullStart = null;
  _confront.boardStates = null;
  _confront.driveWaypoints = [];
  _confront.driveWpIdx = 0;
  _confront.driveElapsed = 0;
  _confront.driveStuckT = 0;
  _confront.driveRevT = 0;
}

function getAllOwnerNpcs() {
  const out = [];
  const entries = (typeof _getEntries === 'function' ? _getEntries() : null) || [];
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    if (e && e.npc && e.npc.m) out.push({ entry: e, npc: e.npc, idx: i });
  }
  return out;
}

function ensureOwnerStanding(owner) {
  const npc = owner && owner.npc;
  if (!npc || !npc.m) return;
  if (RagdollSystem.isActive(npc.m)) {
    RagdollSystem.stop(npc.m);
  }
  npc.dead = 0;
  npc.dn = 0;
  npc._offroadControlled = true;
  npc._heistChasing = true;
  npc.raceActive = false;
  npc.m.visible = true;
  npc.m.scale.setScalar(PERSON_SCALE);
  if (npc.lb) npc.lb.visible = false;
}

function moveNpcToward(npc, tx, tz, spd, dt, faceTargetX = null, faceTargetZ = null) {
  const dx = tx - npc.x;
  const dz = tz - npc.z;
  const dist = Math.hypot(dx, dz);
  if (dist > 0.08) {
    const step = Math.min(dist, spd * dt);
    npc.x += (dx / dist) * step;
    npc.z += (dz / dist) * step;
    const lookA = faceTargetX != null ? Math.atan2(faceTargetX - npc.x, faceTargetZ - npc.z) : Math.atan2(dx, dz);
    npc.face = wrapAngle((npc.face || 0) + wrapAngle(lookA - (npc.face || 0)) * (1 - Math.exp(-14 * dt)));
    npc.ph = (npc.ph || 0) + dt * spd * 1.55;
    const gy = onSlab(npc.x, npc.z);
    npc.m.position.set(npc.x, gy, npc.z);
    npc.m.rotation.order = 'YXZ';
    npc.m.rotation.set(0, npc.face, 0);
    npc.m.scale.setScalar(PERSON_SCALE);
    animateHumanoid(npc.m, spd > 5.0 ? 'run' : 'walk', { ph: npc.ph, speed: spd }, dt);
  } else if (faceTargetX != null) {
    const lookA = Math.atan2(faceTargetX - npc.x, faceTargetZ - npc.z);
    npc.face = wrapAngle((npc.face || 0) + wrapAngle(lookA - (npc.face || 0)) * (1 - Math.exp(-14 * dt)));
    const gy = onSlab(npc.x, npc.z);
    npc.m.position.set(npc.x, gy, npc.z);
    npc.m.rotation.order = 'YXZ';
    npc.m.rotation.set(0, npc.face, 0);
    npc.m.scale.setScalar(PERSON_SCALE);
  }
  return dist;
}

function frameConfrontationCamera(dt) {
  if (!_confront.speaker || !_confront.speaker.npc) return;
  const px = _confront.spotX;
  const pz = _confront.spotZ;
  const sp = _confront.speaker.npc;
  const midX = (px + sp.x) * 0.5;
  const midZ = (pz + sp.z) * 0.5;
  const gy = onSlab(midX, midZ);
  const fX = Math.sin(_confront.faceYaw);
  const fZ = Math.cos(_confront.faceYaw);
  const rX = Math.cos(_confront.faceYaw);
  const rZ = -Math.sin(_confront.faceYaw);
  /* Ángulo 3/4 lateral-frontal mostrando los 2 dueños agarrando al jugador y al 3ro hablándole de frente */
  const dirX = rX * 0.88 - fX * 0.42;
  const dirZ = rZ * 0.88 - fZ * 0.42;
  const dLen = Math.hypot(dirX, dirZ) || 1;
  const nx = dirX / dLen;
  const nz = dirZ / dLen;
  const wantDist = 4.1;
  const wallD = rayWall(midX, midZ, nx, nz, wantDist + 0.5, 0.8);
  const safeD = cl(wallD - 0.55, 1.8, wantDist);
  _confrontCamTarget.set(midX + nx * safeD, gy + 1.62, midZ + nz * safeD);
  _confrontLook.set(midX, gy + 1.22 * PERSON_SCALE, midZ);
  const k = 1 - Math.exp(-7.5 * dt);
  Cam.position.lerp(_confrontCamTarget, k);
  Cam.lookAt(_confrontLook);
  FrustumCull.update(Cam);
}

function startConfrontation(wasInTruck, doorAlreadyOpen = false) {
  const { P } = GameState;
  const truck = ensureTowTruck();
  const owners = getAllOwnerNpcs();
  if (!truck || owners.length < 3) return false;

  cancelDoorAttempt(false);
  for (let i = 0; i < owners.length; i++) ensureOwnerStanding(owners[i]);

  const spec = getVehicleSeatSpec(truck);
  const dSide = spec.doorLx < 0 ? 'fr' : 'fl';
  const pSide = dSide === 'fr' ? 'fl' : 'fr';
  const cs = Math.cos(truck.a || 0);
  const sn = Math.sin(truck.a || 0);
  const dSign = spec.doorLx < 0 ? -1 : 1;
  const doorWorldX = truck.x + cs * spec.doorLx + sn * spec.doorLz;
  const doorWorldZ = truck.z - sn * spec.doorLx + cs * spec.doorLz;

  /* Ordenar por cercanía a la puerta del conductor: grabL saca al jugador, grabR apoya y speaker reta */
  owners.sort((a, b) =>
    Math.hypot(a.npc.x - doorWorldX, a.npc.z - doorWorldZ) -
    Math.hypot(b.npc.x - doorWorldX, b.npc.z - doorWorldZ)
  );

  let spotX, spotZ, faceYaw;
  if (wasInTruck) {
    spotX = truck.x + cs * (dSign * 3.05) + sn * spec.doorLz;
    spotZ = truck.z - sn * (dSign * 3.05) + cs * spec.doorLz;
    faceYaw = Math.atan2(cs * dSign, -sn * dSign);
  } else {
    spotX = P.x;
    spotZ = P.z;
    faceYaw = Math.atan2(owners[2].npc.x - P.x, owners[2].npc.z - P.z);
  }

  /* Despejar spot de muros, camioneta y tráiler */
  const probe = { x: spotX, z: spotZ, y: onSlab(spotX, spotZ) };
  hit(probe, 0.75);
  pushNpcOutOfOBB(probe, truck.x, truck.z, truck.a || 0, 1.25, 2.8, 0.8);
  const trailer = resolveTrailerObject();
  const geom = getTrailerGeom(trailer);
  if (_tow.initialized) {
    const trailerHalfL = Math.max(2.6, (geom.hitchLocalZ - geom.rearLocalZ) * 0.5);
    pushNpcOutOfOBB(probe, _tow.x, _tow.z, _tow.yaw, geom.halfWidth, trailerHalfL, 0.8);
  }
  spotX = probe.x;
  spotZ = probe.z;

  /* Detener camioneta y cerrar rampa del tráiler */
  truck.v = 0;
  truck.vx = 0;
  truck.vz = 0;
  truck.vy = 0;
  truck.yawVel = 0;
  truck.steerAngle = 0;
  truck.npcDriven = true;
  truck._heistRecoveryDrive = true;
  setDoorOpen(false);

  /* Bloquear acciones del jugador */
  P.enteringVeh = null;
  P.exitingVeh = null;
  P.carjack = null;
  P.doorAction = null;
  P.pc = 0;
  P.vx = 0;
  P.vz = 0;
  P.vy = 0;

  _heist.chasing = false;
  _heist.returning = false;
  hideHeistDialogue();

  _confront.phase = wasInTruck ? 'pull_out' : 'grab_approach';
  _confront.t = 0;
  _confront.wasInTruck = !!wasInTruck;
  _confront.detached = !wasInTruck;
  _confront.thrown = false;
  _confront.grabL = owners[0];
  _confront.grabR = owners[1];
  _confront.speaker = owners[2];
  _confront.driver = owners[2];
  _confront.cabPass = owners[0];
  _confront.bedRider = owners[1];
  _confront.spotX = spotX;
  _confront.spotZ = spotZ;
  _confront.faceYaw = faceYaw;
  _confront.driverDoorSide = dSide;
  _confront.passDoorSide = pSide;
  _confront.pullStart = null;
  _confront.boardStates = null;
  _confront.catchX = truck.x;
  _confront.catchZ = truck.z;

  if (wasInTruck && !doorAlreadyOpen) {
    setVehicleDoor(truck, dSide, true, true);
  }
  return true;
}

function getConfrontMarks() {
  const fX = Math.sin(_confront.faceYaw);
  const fZ = Math.cos(_confront.faceYaw);
  const rX = Math.cos(_confront.faceYaw);
  const rZ = -Math.sin(_confront.faceYaw);
  return {
    fX, fZ, rX, rZ,
    grabLX: _confront.spotX + rX * 0.62 - fX * 0.16,
    grabLZ: _confront.spotZ + rZ * 0.62 - fZ * 0.16,
    grabRX: _confront.spotX - rX * 0.62 - fX * 0.16,
    grabRZ: _confront.spotZ - rZ * 0.62 - fZ * 0.16,
    spkX: _confront.spotX + fX * 1.48,
    spkZ: _confront.spotZ + fZ * 1.48
  };
}

function seatOwnersOnTruck(truck, dt, bedOnlySeated = false) {
  const spec = getVehicleSeatSpec(truck);
  const driver = _confront.driver && _confront.driver.npc;
  const cabPass = _confront.cabPass && _confront.cabPass.npc;
  const bedRider = _confront.bedRider && _confront.bedRider.npc;

  if (driver && driver.m && !bedOnlySeated) {
    const p = getVehicleSeatWorldPose(truck, spec.lx, spec.lz, _confrontSeatTmp, 0);
    driver.x = p.x; driver.z = p.z;
    driver.m.visible = true;
    driver.m.position.set(p.x, p.y, p.z);
    driver.m.rotation.order = 'YXZ';
    driver.m.rotation.set(p.pitch, p.yaw, p.roll);
    driver.m.scale.setScalar(spec.baseScale * PERSON_SCALE);
    setF(driver.m, 3);
    animateHumanoid(driver.m, 'sit_car', { steer: truck.steerAngle || 0 }, dt);
  }
  if (cabPass && cabPass.m && !bedOnlySeated) {
    const p = getVehicleSeatWorldPose(truck, -spec.lx, spec.lz, _confrontSeatTmp, 0);
    cabPass.x = p.x; cabPass.z = p.z;
    cabPass.m.visible = true;
    cabPass.m.position.set(p.x, p.y, p.z);
    cabPass.m.rotation.order = 'YXZ';
    cabPass.m.rotation.set(p.pitch, p.yaw, p.roll);
    cabPass.m.scale.setScalar(spec.baseScale * PERSON_SCALE);
    setF(cabPass.m, 3);
    animateHumanoid(cabPass.m, 'sit_car', { steer: 0 }, dt);
  }
  if (bedRider && bedRider.m) {
    const p = getVehicleSeatWorldPose(truck, 0.0, -1.35, _confrontSeatTmp, -0.02);
    bedRider.x = p.x; bedRider.z = p.z;
    bedRider.m.visible = true;
    bedRider.m.position.set(p.x, p.y, p.z);
    bedRider.m.rotation.order = 'YXZ';
    bedRider.m.rotation.set(-p.pitch, wrapAngle(p.yaw + Math.PI), -p.roll);
    bedRider.m.scale.setScalar(PERSON_SCALE);
    setF(bedRider.m, 3);
    animateHumanoid(bedRider.m, 'sit_truck_bed', {}, dt);
  }
}

function buildGetawayWaypoints(truck) {
  const dHome = Math.hypot(truck.x - _homePose.x, truck.z - _homePose.z);
  if (dHome < 45) {
    /* Si lo agarraron cerca del paddock, irse manejando por el camino de pedregullo hacia afuera */
    return [
      { x: -196, z: 265 },
      { x: -192, z: 202 },
      { x: -170, z: 172 },
      { x: -110, z: 172 }
    ];
  }
  return [
    { x: -188, z: 180 },
    { x: -196, z: 265 },
    { x: _homePose.x, z: _homePose.z }
  ];
}

function finishRecoveryToPaddock() {
  const truck = ensureTowTruck();
  const owners = getAllOwnerNpcs();
  for (let i = 0; i < owners.length; i++) {
    const { entry, npc } = owners[i];
    const spot = entry && entry.spot;
    if (!npc) continue;
    npc._offroadControlled = false;
    npc._heistChasing = false;
    if (npc.m) {
      setF(npc.m, 0);
      if (spot) {
        const gy = onSlab(spot.npcX, spot.npcZ);
        npc.x = spot.npcX;
        npc.z = spot.npcZ;
        npc.face = spot.npcA;
        npc.m.position.set(spot.npcX, gy, spot.npcZ);
        npc.m.rotation.order = 'YXZ';
        npc.m.rotation.set(0, spot.npcA, 0);
        npc.m.scale.setScalar(PERSON_SCALE);
        npc.m.visible = true;
        if (npc.lb) {
          npc.lb.position.set(spot.npcX, gy + 2.4 * PERSON_SCALE, spot.npcZ);
          npc.lb.visible = true;
        }
      }
    }
  }
  if (truck) {
    const pose = resolveHomePose();
    placeTruckClean(truck, pose.x, pose.z, pose.a);
    truck.npcDriven = false;
    truck._heistRecoveryDrive = false;
  }
  _tow.initialized = false;
  snapTrailerBehindTruck();
  hideHeistDialogue();
  clearConfrontState();
  _heist.active = false;
  _heist.chasing = false;
  _heist.returning = false;
  _heist.everStolen = false;
  _heist.elapsed = 0;
  _heist.farTimer = 0;
  _heist.chasers = [];
}

function stepConfrontation(dt) {
  const { P, runtime } = GameState;
  const pm = runtime && runtime.pm;
  const truck = ensureTowTruck();
  if (!truck || !_confront.grabL || !_confront.grabR || !_confront.speaker) {
    clearConfrontState();
    return;
  }

  _confront.t += dt;
  const marks = getConfrontMarks();
  const gL = _confront.grabL.npc;
  const gR = _confront.grabR.npc;
  const spk = _confront.speaker.npc;
  const spotY = onSlab(_confront.spotX, _confront.spotZ);

  if (_confront.phase === 'pull_out') {
    const dur = 1.25;
    if (_confront.t >= 0.22 && !_confront.detached) {
      _confront.detached = true;
      const startPose = getVehicleSeatWorldPose(truck, null, null, _confrontSeatTmp, 0);
      _confront.pullStart = { x: startPose.x, y: startPose.y, z: startPose.z, a: startPose.yaw };
      forceDetachPlayerVehicle({ stopVehicle: true, showPlayer: true });
      GameState.fx.shake = Math.max(GameState.fx.shake || 0, 0.35);
      _snd('click');
    }
    if (_confront.detached && _confront.pullStart && pm) {
      const u = cl((_confront.t - 0.22) / (dur - 0.22), 0, 1);
      const k = es_(u);
      const ps = _confront.pullStart;
      P.x = ps.x + (_confront.spotX - ps.x) * k;
      P.y = ps.y + (spotY - ps.y) * k + Math.sin(u * Math.PI) * 0.22;
      P.z = ps.z + (_confront.spotZ - ps.z) * k;
      P.a = wrapAngle(ps.a + wrapAngle(_confront.faceYaw - ps.a) * k);
      pm.visible = true;
      pm.position.set(P.x, P.y, P.z);
      pm.rotation.order = 'YXZ';
      pm.rotation.set(0, P.a, 0);
      pm.scale.setScalar(PERSON_SCALE);
      setF(pm, 4);
      animateHumanoid(pm, 'restrained', { time: _confront.t }, dt);
    }
    moveNpcToward(gL, marks.grabLX, marks.grabLZ, 6.2, dt, _confront.spotX, _confront.spotZ);
    moveNpcToward(gR, marks.grabRX, marks.grabRZ, 6.2, dt, _confront.spotX, _confront.spotZ);
    moveNpcToward(spk, marks.spkX, marks.spkZ, 5.8, dt, _confront.spotX, _confront.spotZ);
    setF(gL.m, 3); setF(gR.m, 3); setF(spk.m, 3);
    frameConfrontationCamera(dt);
    if (_confront.t >= dur) {
      _confront.phase = 'hold_speech';
      _confront.t = 0;
      showHeistDialogue(CONFRONT_DIALOGUE_TEXT, 4.6);
      bubble(spk.m, 3);
      _snd('notif');
    }
    return;
  }

  if (_confront.phase === 'grab_approach') {
    const dur = 0.65;
    if (pm) {
      P.x = _confront.spotX; P.y = spotY; P.z = _confront.spotZ; P.a = _confront.faceYaw;
      pm.visible = true;
      pm.position.set(P.x, P.y, P.z);
      pm.rotation.order = 'YXZ';
      pm.rotation.set(0, P.a, 0);
      pm.scale.setScalar(PERSON_SCALE);
      setF(pm, 4);
      animateHumanoid(pm, 'restrained', { time: _confront.t }, dt);
    }
    moveNpcToward(gL, marks.grabLX, marks.grabLZ, 6.8, dt, _confront.spotX, _confront.spotZ);
    moveNpcToward(gR, marks.grabRX, marks.grabRZ, 6.8, dt, _confront.spotX, _confront.spotZ);
    moveNpcToward(spk, marks.spkX, marks.spkZ, 6.2, dt, _confront.spotX, _confront.spotZ);
    setF(gL.m, 3); setF(gR.m, 3); setF(spk.m, 3);
    frameConfrontationCamera(dt);
    if (_confront.t >= dur) {
      _confront.phase = 'hold_speech';
      _confront.t = 0;
      showHeistDialogue(CONFRONT_DIALOGUE_TEXT, 4.6);
      bubble(spk.m, 3);
      _snd('notif');
    }
    return;
  }

  if (_confront.phase === 'hold_speech') {
    const dur = 4.2;
    if (pm) {
      P.x = _confront.spotX; P.y = spotY; P.z = _confront.spotZ; P.a = _confront.faceYaw;
      pm.visible = true;
      pm.position.set(P.x, P.y, P.z);
      pm.rotation.order = 'YXZ';
      pm.rotation.set(0, P.a, 0);
      pm.scale.setScalar(PERSON_SCALE);
      setF(pm, 4);
      animateHumanoid(pm, 'restrained', { time: _confront.t }, dt);
    }
    gL.x = marks.grabLX; gL.z = marks.grabLZ;
    gL.face = wrapAngle(_confront.faceYaw - 0.72);
    gL.m.position.set(gL.x, onSlab(gL.x, gL.z), gL.z);
    gL.m.rotation.order = 'YXZ'; gL.m.rotation.set(0, gL.face, 0);
    gL.m.scale.setScalar(PERSON_SCALE);
    setF(gL.m, 3);
    animateHumanoid(gL.m, 'grab_hold', { side: -1, shove: 0, time: _confront.t }, dt);

    gR.x = marks.grabRX; gR.z = marks.grabRZ;
    gR.face = wrapAngle(_confront.faceYaw + 0.72);
    gR.m.position.set(gR.x, onSlab(gR.x, gR.z), gR.z);
    gR.m.rotation.order = 'YXZ'; gR.m.rotation.set(0, gR.face, 0);
    gR.m.scale.setScalar(PERSON_SCALE);
    setF(gR.m, 3);
    animateHumanoid(gR.m, 'grab_hold', { side: 1, shove: 0, time: _confront.t }, dt);

    spk.x = marks.spkX; spk.z = marks.spkZ;
    spk.face = wrapAngle(_confront.faceYaw + Math.PI);
    spk.m.position.set(spk.x, onSlab(spk.x, spk.z), spk.z);
    spk.m.rotation.order = 'YXZ'; spk.m.rotation.set(0, spk.face, 0);
    spk.m.scale.setScalar(PERSON_SCALE);
    setF(spk.m, 3);
    animateHumanoid(spk.m, 'scold', { time: _confront.t }, dt);

    frameConfrontationCamera(dt);
    if (_confront.t >= dur) {
      _confront.phase = 'throw_ragdoll';
      _confront.t = 0;
    }
    return;
  }

  if (_confront.phase === 'throw_ragdoll') {
    const dur = 0.55;
    const shove = es_(cl(_confront.t / 0.24, 0, 1));
    animateHumanoid(gL.m, 'grab_hold', { side: -1, shove, time: _confront.t }, dt);
    animateHumanoid(gR.m, 'grab_hold', { side: 1, shove, time: _confront.t }, dt);
    animateHumanoid(spk.m, 'scold', { time: _confront.t + 4.2 }, dt);

    if (_confront.t >= 0.24 && !_confront.thrown) {
      _confront.thrown = true;
      P.ragdollImmunity = 0;
      const impX = -marks.fX * 5.8;
      const impZ = -marks.fZ * 5.8;
      GameState.hooks?.ragdollPlayer?.(impX, 2.6, impZ, 'chest', 3.4, false);
      GameState.fx.shake = Math.max(GameState.fx.shake || 0, 0.55);
      _snd('punch');
      GameState.input.camYaw = Math.atan2(truck.x - _confront.spotX, truck.z - _confront.spotZ);
    } else if (!_confront.thrown && pm) {
      animateHumanoid(pm, 'restrained', { time: _confront.t + 4.2 }, dt);
    }

    if (_confront.t >= dur) {
      setDoorOpen(false);
      const spec = getVehicleSeatSpec(truck);
      const cs = Math.cos(truck.a || 0), sn = Math.sin(truck.a || 0);
      const sideSign = spec.doorLx < 0 ? 1 : -1; /* lado opuesto o accesible de la caja */
      _confront.boardStates = [
        { role: 'driver', npc: _confront.driver.npc, doorLx: spec.doorLx, doorLz: spec.doorLz, doorSide: _confront.driverDoorSide, stage: 'walk', t: 0, start: null },
        { role: 'cabPass', npc: _confront.cabPass.npc, doorLx: -spec.doorLx, doorLz: spec.doorLz, doorSide: _confront.passDoorSide, stage: 'walk', t: 0, start: null },
        { role: 'bedRider', npc: _confront.bedRider.npc, doorLx: sideSign * 1.48, doorLz: -1.35, doorSide: null, stage: 'walk', t: 0, start: null }
      ];
      _confront.phase = 'board_truck';
      _confront.t = 0;
      /* Mantener referencia local cs/sn sin unused warning */
      void cs; void sn;
    }
    return;
  }

  if (_confront.phase === 'board_truck') {
    const spec = getVehicleSeatSpec(truck);
    const cs = Math.cos(truck.a || 0), sn = Math.sin(truck.a || 0);
    const states = _confront.boardStates || [];
    let allSeated = true;

    for (let i = 0; i < states.length; i++) {
      const st = states[i];
      const npc = st.npc;
      if (!npc || !npc.m) continue;
      if (st.stage === 'seated') continue;
      allSeated = false;

      if (_confront.t > 4.8) {
        st.stage = 'seated';
        continue;
      }

      if (st.stage === 'walk') {
        const tx = truck.x + cs * st.doorLx + sn * st.doorLz;
        const tz = truck.z - sn * st.doorLx + cs * st.doorLz;
        const d = moveNpcToward(npc, tx, tz, 5.2, dt);
        setF(npc.m, 3);
        if (d < 0.48) {
          st.stage = 'board';
          st.t = 0;
          st.start = { x: npc.x, y: onSlab(npc.x, npc.z), z: npc.z, a: npc.face || 0 };
          if (st.doorSide) setVehicleDoor(truck, st.doorSide, true, true);
        }
      } else if (st.stage === 'board') {
        const durB = st.role === 'bedRider' ? 0.65 : 0.42;
        st.t += dt;
        const u = cl(st.t / durB, 0, 1);
        const k = es_(u);
        if (st.role === 'bedRider') {
          const p = getVehicleSeatWorldPose(truck, 0.0, -1.35, _confrontSeatTmp, -0.02);
          const nx = st.start.x + (p.x - st.start.x) * k;
          const nz = st.start.z + (p.z - st.start.z) * k;
          const ny = st.start.y + (p.y - st.start.y) * k + Math.sin(u * Math.PI) * 0.55;
          const na = wrapAngle(st.start.a + wrapAngle(wrapAngle(p.yaw + Math.PI) - st.start.a) * k);
          npc.x = nx; npc.z = nz;
          npc.m.position.set(nx, ny, nz);
          npc.m.rotation.order = 'YXZ';
          npc.m.rotation.set(0, na, 0);
          npc.m.scale.setScalar(PERSON_SCALE);
          animateHumanoid(npc.m, 'sit_truck_bed', {}, dt);
        } else {
          const seatLx = st.role === 'driver' ? spec.lx : -spec.lx;
          const p = getVehicleSeatWorldPose(truck, seatLx, spec.lz, _confrontSeatTmp, 0);
          const nx = st.start.x + (p.x - st.start.x) * k;
          const ny = st.start.y + (p.y - st.start.y) * k;
          const nz = st.start.z + (p.z - st.start.z) * k;
          const na = wrapAngle(st.start.a + wrapAngle(p.yaw - st.start.a) * k);
          npc.x = nx; npc.z = nz;
          npc.m.position.set(nx, ny, nz);
          npc.m.rotation.order = 'YXZ';
          npc.m.rotation.set(p.pitch * k, na, p.roll * k);
          npc.m.scale.setScalar((1 + (spec.baseScale - 1) * k) * PERSON_SCALE);
          animateHumanoid(npc.m, 'sit_car', { steer: 0 }, dt);
        }
        if (u >= 1) {
          st.stage = 'seated';
          if (st.doorSide) setVehicleDoor(truck, st.doorSide, false, true);
        }
      }
    }

    /* Mantener ya sentados pegados a la camioneta */
    for (let i = 0; i < states.length; i++) {
      const st = states[i];
      if (st.stage !== 'seated') continue;
      if (st.role === 'bedRider') {
        seatOwnersOnTruck(truck, dt, true);
      } else {
        const seatLx = st.role === 'driver' ? spec.lx : -spec.lx;
        const p = getVehicleSeatWorldPose(truck, seatLx, spec.lz, _confrontSeatTmp, 0);
        st.npc.x = p.x; st.npc.z = p.z;
        st.npc.m.visible = true;
        st.npc.m.position.set(p.x, p.y, p.z);
        st.npc.m.rotation.order = 'YXZ';
        st.npc.m.rotation.set(p.pitch, p.yaw, p.roll);
        st.npc.m.scale.setScalar(spec.baseScale * PERSON_SCALE);
        animateHumanoid(st.npc.m, 'sit_car', { steer: 0 }, dt);
      }
    }

    if (allSeated) {
      setVehicleDoor(truck, _confront.driverDoorSide, false, false);
      setVehicleDoor(truck, _confront.passDoorSide, false, false);
      _confront.driveWaypoints = buildGetawayWaypoints(truck);
      _confront.driveWpIdx = 0;
      _confront.driveElapsed = 0;
      _confront.driveStuckT = 0;
      _confront.driveLastX = truck.x;
      _confront.driveLastZ = truck.z;
      _confront.driveRevT = 0;
      _confront.phase = 'drive_away';
      _confront.t = 0;
    }
    return;
  }

  if (_confront.phase === 'drive_away') {
    _confront.driveElapsed += dt;
    const wps = _confront.driveWaypoints;
    let wp = wps[_confront.driveWpIdx];
    while (wp && _confront.driveWpIdx < wps.length - 1 && Math.hypot(wp.x - truck.x, wp.z - truck.z) < 9.0) {
      _confront.driveWpIdx++;
      wp = wps[_confront.driveWpIdx];
    }
    if (!wp) wp = _homePose;

    const dx = wp.x - truck.x;
    const dz = wp.z - truck.z;
    const distWp = Math.hypot(dx, dz);
    const tgtA = distWp > 0.5 ? Math.atan2(dx, dz) : (truck.a || 0);
    const dA = wrapAngle(tgtA - (truck.a || 0));

    if (Math.hypot(truck.x - _confront.driveLastX, truck.z - _confront.driveLastZ) > 0.8) {
      _confront.driveLastX = truck.x;
      _confront.driveLastZ = truck.z;
      _confront.driveStuckT = 0;
    } else {
      _confront.driveStuckT += dt;
      if (_confront.driveStuckT > 2.0 && _confront.driveRevT <= 0) {
        _confront.driveRevT = 1.2;
        _confront.driveStuckT = 0;
      }
    }

    let tgtSpd = Math.abs(dA) > 0.8 ? 5.8 : Math.abs(dA) > 0.4 ? 8.5 : 11.5;
    let steerDir = cl(dA * 1.35, -0.52, 0.52);
    if (_confront.driveRevT > 0) {
      _confront.driveRevT = Math.max(0, _confront.driveRevT - dt);
      tgtSpd = -3.8;
      steerDir = -steerDir;
    }

    truck.v = (truck.v || 0) + (tgtSpd - (truck.v || 0)) * (1 - Math.exp(-3.5 * dt));
    truck.steerAngle = (truck.steerAngle || 0) + (steerDir - (truck.steerAngle || 0)) * (1 - Math.exp(-10 * dt));
    const turnRate = (truck.v / 3.4) * Math.tan(truck.steerAngle);
    truck.a = wrapAngle((truck.a || 0) + cl(turnRate, -1.35, 1.35) * dt);

    const prevX = truck.x, prevZ = truck.z;
    truck.vx = Math.sin(truck.a) * truck.v;
    truck.vz = Math.cos(truck.a) * truck.v;
    truck.x += truck.vx * dt;
    truck.z += truck.vz * dt;
    const hitP = { x: truck.x, z: truck.z, y: getGroundBelowTrailer(truck.x, truck.z) };
    if (hit(hitP, 2.0)) {
      truck.x = hitP.x;
      truck.z = hitP.z;
      truck.vx = (truck.x - prevX) / Math.max(dt, 1e-4);
      truck.vz = (truck.z - prevZ) / Math.max(dt, 1e-4);
    }
    const gy = getGroundBelowTrailer(truck.x, truck.z);
    truck.y = gy;
    truck._vy = gy;
    truck._placed = false;
    if (truck.m) {
      truck.m.position.set(truck.x, gy, truck.z);
      truck.m.rotation.order = 'YXZ';
      truck.m.rotation.set(truck._slopeP || 0, truck.a, truck._slopeR || 0);
      updateVehicleWheels(truck, dt, true, false);
    }

    seatOwnersOnTruck(truck, dt, false);

    const distPlayer = Math.hypot(truck.x - P.x, truck.z - P.z);
    const distHome = Math.hypot(truck.x - _homePose.x, truck.z - _homePose.z);
    const startedFar = Math.hypot(_confront.catchX - _homePose.x, _confront.catchZ - _homePose.z) >= 45;
    if ((_confront.driveElapsed > 9.0 && distPlayer > 68) ||
        _confront.driveElapsed > 24.0 ||
        (startedFar && _confront.driveElapsed > 6.0 && distHome < 7.0)) {
      finishRecoveryToPaddock();
    }
  }
}

/* ===== API Pública ===== */
export function initOffroadTrailerHeist(deps = {}) {
  if (typeof deps.getEntries === 'function') _getEntries = deps.getEntries;
  if (typeof deps.getTrailer === 'function') _getTrailer = deps.getTrailer;
  if (typeof deps.onHeistStart === 'function') _onHeistStart = deps.onHeistStart;
  if (typeof deps.say === 'function') _say = deps.say;
  if (typeof deps.snd === 'function') _snd = deps.snd;

  GameState.hooks = GameState.hooks || {};
  GameState.hooks.getOffroadTowTruck = getTowTruck;
  GameState.hooks.isOffroadHeistActive = isHeistActive;
  GameState.hooks.isOffroadTrailerStolen = isTrailerStolen;
  GameState.hooks.isOffroadTrailerAttached = () => !!_tow.attached;
  GameState.hooks.isOffroadConfrontationActive = isConfrontationActive;
  GameState.hooks.getOffroadTrailerHeistState = getHeistState;
  GameState.hooks.resetOffroadTrailerHeist = resetOffroadTrailerHeist;

  ensureTowTruck();
  snapTrailerBehindTruck();

  if (!_inited) {
    _inited = true;
    registerResetHandler(() => {
      resetOffroadTrailerHeist();
    });
  }
}

export function resetOffroadTrailerHeist() {
  hideHeistDialogue();

  /* Liberar y restaurar a los 3 NPCs perseguidores */
  for (let i = 0; i < _heist.chasers.length; i++) {
    const ch = _heist.chasers[i];
    const npc = ch && ch.npc;
    const spot = ch && ch.entry && ch.entry.spot;
    if (!npc) continue;
    npc._offroadControlled = false;
    npc._heistChasing = false;
    if (npc.m) {
      setF(npc.m, 0);
      if (spot) {
        const gy = onSlab(spot.npcX, spot.npcZ);
        npc.x = spot.npcX;
        npc.z = spot.npcZ;
        npc.face = spot.npcA;
        npc.m.position.set(spot.npcX, gy, spot.npcZ);
        npc.m.rotation.set(0, spot.npcA, 0);
        npc.m.scale.setScalar(PERSON_SCALE);
        npc.m.visible = true;
        if (npc.lb) {
          npc.lb.position.set(spot.npcX, gy + 2.4 * PERSON_SCALE, spot.npcZ);
          npc.lb.visible = true;
        }
      }
    }
  }

  _heist.active = false;
  _heist.everStolen = false;
  _heist.chasing = false;
  _heist.returning = false;
  _heist.elapsed = 0;
  _heist.farTimer = 0;
  _heist.dialogueTimer = 0;
  _heist.dialogueCooldown = 0;
  _heist.chasers = [];
  cancelDoorAttempt(false);
  clearConfrontState();

  /* Reubicar la camioneta en el paddock (si el jugador estaba adentro, soltarlo limpio primero si es reset global) */
  const truck = ensureTowTruck();
  if (truck) {
    const pose = resolveHomePose();
    placeTruckClean(truck, pose.x, pose.z, pose.a);
    truck.npcDriven = false;
    truck._heistRecoveryDrive = false;
  }
  _tow.initialized = false;
  snapTrailerBehindTruck();
}

export function updateOffroadTrailerHeist(dt) {
  if (!Number.isFinite(dt) || dt <= 0) return;
  const clampedDt = Math.min(dt, 0.05);

  /* 1. Asegurar camioneta y actualizar física articulada del trailer continuamente (en todo el mapa) */
  ensureTowTruck();

  /* 2. Temporizadores del banner inferior de diálogo */
  if (_heist.dialogueTimer > 0) {
    _heist.dialogueTimer = Math.max(0, _heist.dialogueTimer - clampedDt);
    if (_heist.dialogueTimer <= 0) {
      hideHeistDialogue();
    }
  }
  if (_heist.dialogueCooldown > 0) {
    _heist.dialogueCooldown = Math.max(0, _heist.dialogueCooldown - clampedDt);
  }

  /* 3. Secuencia activa de confrontación / recuperación de la camioneta */
  if (_confront.phase !== 'idle') {
    stepConfrontation(clampedDt);
    stepTrailerTowingPhysics(clampedDt);
    return;
  }

  stepTrailerTowingPhysics(clampedDt);

  /* 4. Detectar robo de la camioneta */
  const stealingNow = isPlayerStealingTowTruck();
  if (stealingNow && !_heist.chasing) {
    /* Disparar si el robo recién comienza, o si volvieron a subirse cerca de los NPCs del paddock */
    const nearPaddock = Math.hypot(_towTruck.x - OFFROAD_NPC_ANCHOR.x, _towTruck.z - OFFROAD_NPC_ANCHOR.z) < 65;
    if (!_heist.active || nearPaddock) {
      startHeistChase();
    }
  }

  /* 5. Actualizar persecución o retorno de los 3 NPCs */
  if (_heist.chasing) {
    _heist.elapsed += clampedDt;
    stepHeistChasers(clampedDt);
  } else if (_heist.returning) {
    stepReturningChasers(clampedDt);
  }
}

export function isHeistActive() {
  return !!(_heist.active || _heist.chasing);
}

export function isTrailerStolen() {
  return !!(_heist.everStolen || _heist.active || !isTrailerAtPaddock());
}

export function isConfrontationActive() {
  return _confront.phase === 'pull_out' ||
    _confront.phase === 'grab_approach' ||
    _confront.phase === 'hold_speech' ||
    (_confront.phase === 'throw_ragdoll' && !_confront.thrown);
}

export function isTrailerAtPaddock() {
  if (!_towTruck) return true;
  return Math.hypot(_towTruck.x - _homePose.x, _towTruck.z - _homePose.z) <= PADDOCK_HOME_RADIUS;
}

export function getTowTruck() {
  return _towTruck;
}

export function getHeistState() {
  return {
    active: _heist.active,
    everStolen: _heist.everStolen,
    chasing: _heist.chasing,
    returning: _heist.returning,
    confrontPhase: _confront.phase,
    triggeredCount: _heist.triggeredCount,
    dialogueVisible: _heist.dialogueTimer > 0,
    dialogueText: _heist.dialogueTimer > 0 ? (_dlgTextEl ? _dlgTextEl.textContent : HEIST_DIALOGUE_TEXT) : '',
    chaserCount: _heist.chasers.length,
    truck: _towTruck ? { x: _towTruck.x, z: _towTruck.z, a: _towTruck.a, v: _towTruck.v || 0 } : null,
    trailer: {
      attached: _tow.attached,
      x: _tow.x,
      y: _tow.y,
      z: _tow.z,
      yaw: _tow.yaw,
      pitch: _tow.pitch,
      roll: _tow.roll,
      roadSpeed: _tow.roadSpeed,
      atPaddock: isTrailerAtPaddock()
    }
  };
}
