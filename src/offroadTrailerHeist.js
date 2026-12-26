/* ===== src/offroadTrailerHeist.js — Camioneta enganchada al trailer con físicas articuladas, robo y persecución de los 3 NPCs ===== */
import { GameState, PERSON_SCALE, cl, registerResetHandler } from './state.js';
import { M, UNIT_BOX, UNIT_CYL, UNIT_SPH } from './graphics.js';
import { onSlab } from './world.js';
import { hit } from './physics.js';
import { spawnVeh } from './entities/vehicleModels.js';
import { animateHumanoid, bubble, setF } from './humanoid.js';
import { RagdollSystem } from './ragdoll.js';
import { OFFROAD_NPC_ANCHOR } from './offroadCircuitData.js';

/* ===== Constantes de acople camioneta + trailer ===== */
export const HEIST_DIALOGUE_TEXT = 'ee que haces wacho veni para aca';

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
  chasing: false,        /* true mientras los 3 NPCs están corriendo detrás del jugador */
  returning: false,      /* true mientras los NPCs vuelven caminando al paddock tras perder al jugador */
  triggeredCount: 0,
  elapsed: 0,
  farTimer: 0,
  dialogueTimer: 0,
  dialogueCooldown: 0,
  chasers: []            /* [{ entry, npc, idx, baseSpd, latSlot, stuckT, lastX, lastZ, bubbleCd, slideDir }] */
};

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
  const y = onSlab(x, z);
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
    ? (truck.y != null ? truck.y : onSlab(truck.x, truck.z))
    : (truck.m ? truck.m.position.y : onSlab(truck.x, truck.z, truck.y));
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
  const axleGroundY = onSlab(ax, az);

  const rx = cosY;
  const rz = -sinY;
  const yR = onSlab(ax + rx * geom.trackHalfW, az + rz * geom.trackHalfW, axleGroundY);
  const yL = onSlab(ax - rx * geom.trackHalfW, az - rz * geom.trackHalfW, axleGroundY);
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
  const approxAxleY = onSlab(ax, az, _tow.axleY);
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
  const axleGroundY = onSlab(ax, az, _tow.axleY);
  const rx = cosY;
  const rz = -sinY;
  const yR = onSlab(ax + rx * geom.trackHalfW, az + rz * geom.trackHalfW, axleGroundY);
  const yL = onSlab(ax - rx * geom.trackHalfW, az - rz * geom.trackHalfW, axleGroundY);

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
    _heist.chasing = false;
    _heist.returning = true;
    return;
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
      /* Si la camioneta está casi quieta, acercarse hacia la puerta de la cabina para encarar al ladrón */
      if (targetSpd < 1.5 && distToPlayer < 14) {
        const cabSide = ch.idx === 0 ? 2.15 : ch.idx === 1 ? -2.15 : 0;
        const cabFwd = ch.idx === 2 ? -3.4 : 0.4;
        const cs = Math.cos(_towTruck.a), sn = Math.sin(_towTruck.a);
        goalX = _towTruck.x + cs * cabSide + sn * cabFwd;
        goalZ = _towTruck.z - sn * cabSide + cs * cabFwd;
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

    const stopDist = inAnyVeh ? (targetSpd < 1.2 ? 1.05 : 0.75) : 0.85;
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

  /* Re-disparar el diálogo abajo si siguen cerca y se cumplió el cooldown */
  if (closestDist < 24 && _heist.dialogueCooldown <= 0 && _heist.dialogueTimer <= 0 && aliveCount > 0) {
    showHeistDialogue(HEIST_DIALOGUE_TEXT, 5.2);
    _heist.dialogueCooldown = DIALOGUE_REPEAT_COOLDOWN;
  }

  /* Si el jugador se escapó muy lejos por suficiente tiempo, los 3 NPCs vuelven al paddock */
  if (aliveCount === 0 || closestDist > CHASE_GIVEUP_PLAYER_DIST) {
    _heist.farTimer += dt;
    if (_heist.farTimer >= CHASE_GIVEUP_TIME) {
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
  _heist.chasing = false;
  _heist.returning = false;
  _heist.elapsed = 0;
  _heist.farTimer = 0;
  _heist.dialogueTimer = 0;
  _heist.dialogueCooldown = 0;
  _heist.chasers = [];

  /* Reubicar la camioneta en el paddock (si el jugador estaba adentro, soltarlo limpio primero si es reset global) */
  const truck = ensureTowTruck();
  if (truck) {
    const pose = resolveHomePose();
    placeTruckClean(truck, pose.x, pose.z, pose.a);
  }
  _tow.initialized = false;
  snapTrailerBehindTruck();
}

export function updateOffroadTrailerHeist(dt) {
  if (!Number.isFinite(dt) || dt <= 0) return;
  const clampedDt = Math.min(dt, 0.05);

  /* 1. Asegurar camioneta y actualizar física articulada del trailer continuamente (en todo el mapa) */
  ensureTowTruck();
  stepTrailerTowingPhysics(clampedDt);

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

  /* 3. Detectar robo de la camioneta */
  const stealingNow = isPlayerStealingTowTruck();
  if (stealingNow && !_heist.chasing) {
    /* Disparar si el robo recién comienza, o si volvieron a subirse cerca de los NPCs del paddock */
    const nearPaddock = Math.hypot(_towTruck.x - OFFROAD_NPC_ANCHOR.x, _towTruck.z - OFFROAD_NPC_ANCHOR.z) < 65;
    if (!_heist.active || nearPaddock) {
      startHeistChase();
    }
  }

  /* 4. Actualizar persecución o retorno de los 3 NPCs */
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
    chasing: _heist.chasing,
    returning: _heist.returning,
    triggeredCount: _heist.triggeredCount,
    dialogueVisible: _heist.dialogueTimer > 0,
    dialogueText: _heist.dialogueTimer > 0 ? HEIST_DIALOGUE_TEXT : '',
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
