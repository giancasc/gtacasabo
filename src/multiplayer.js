/* ===== src/multiplayer.js — Motor Multijugador In-Game (Host + Cliente WebRTC, Jugadores 3D, Vehículos, PvP y Chat) ===== */
import { GameState, PERSON_SCALE, cl, es_ } from './state.js';
import { M, S, UNIT_BOX, WORLD_ROOT, disposeObj, markShared } from './graphics.js';
import { onSlab } from './world.js';
import {
  animateHumanoid, applyWeaponAim, attachToBone, disposeHumanoid,
  resetShirtColor, setHumanoidSkin, setShirtColor, triggerWeaponRecoil
} from './humanoid.js';
import {
  getVehicleSeatSpec, getVehicleSeatWorldPose, hit,
  updateVehicleWheels
} from './physics.js';
import { RagdollSystem } from './ragdoll.js';
import { person } from './entities/builders.js';
import {
  bentleyCar, bike, bmwM1Car, buggyBajaCar, bus, canamOutlanderQuad, car, cle53Car, slR129Car,
  corvetteCar, dragonMoto, ducatiMoto, electricCar, fordRaptorCar, gsxrMoto, hondaActyCar, hondaCrf450Moto,
  huracanCar, kamikazeMoto, ktm450Moto, lamboCar, moto, paganiCar, patrol, guardiaPatrol, porscheDakarCar,
  rollsCar, saveiroCar, setPatrolSiren, spawnVeh, supermotoMoto, toyotaHiluxCar, truck, yamahaRaptorQuad, yukonCar
} from './entities/vehicleModels.js';
import { looseOfficers } from './entities/police.js';
import { spawnDirectionalBlood, spawnSparks, spawnTracer } from './entities/fx.js';
import { dmg as damageLocalPlayer } from './entities/damage.js';
import {
  MAX_RACE_CHECKPOINTS, MAX_RACE_ROUTE_POINTS, MultiplayerServerCore, PEER_OPTIONS,
  computeAuthProof, describePeerError, getPeerCtor, sanitizeDisplayText, sanitizePlayerSkin,
  sanitizeRaceCheckpoints, sanitizeRacePoint, sanitizeRaceRoute, serverNameToPeerId
} from './mp-protocol.js';
import { generateRaceRoute } from './raceRoutes.js';

const PREFS_KEY = 'gtac_mp_prefs';
const SEND_INTERVAL_MS = 50; // 20 Hz

function createIdleOffroadLobby() {
  return {
    active: false,
    lobbyId: 0,
    hostId: null,
    hostNick: '',
    laps: 2,
    phase: 'idle',
    players: [],
    startAtMs: 0,
    winnerId: null,
    winnerNick: ''
  };
}

export const MP = {
  mode: 'off',          // 'off' | 'host' | 'client'
  status: 'idle',       // 'idle' | 'connecting' | 'connected' | 'error'
  serverName: '',
  password: '',
  myId: null,
  myNick: '',
  myColor: '#45a6e5',
  pvp: true,
  maxPlayers: 16,
  ping: 0,
  simOwnerId: null,
  players: [],          // summaries [{ id, nick, skin, color, isHost, ping }]
  chatLog: [],          // [{ id, nick, color, text, ts, sys }]
  lastError: '',
  lastAttacker: null,
  offroadLobby: createIdleOffroadLobby()
};

const _remotes = new Map(); // id -> RemotePlayerVisual
const _listeners = new Set();
const _offroadListeners = new Set();
let _offroadProgressLastSentMs = 0;
let _offroadProgressLastLap = 0;
let _offroadProgressLastCp = -1;
const OFFROAD_PROGRESS_INTERVAL_MS = 200; // ~5 Hz
let _serverCore = null;
let _clientPeer = null;
let _clientConn = null;
let _bgTimer = null;
let _pingTimer = null;
let _sendAcc = 0;
let _worldSyncAcc = 0;
let _lastHitNoticeT = 0;
let _mpStepFrame = 1;
let _raceProgressAcc = 0;
let _raceBrakeDurationMs = 2000;
let _lastCountdownVal = 0;
let _lastRaceCarPos = null;
let _raceMissedHintCooldown = 0;
let _raceFinishSent = false;
let _raceFinishSentAt = 0;
const RACE_PROGRESS_INTERVAL_MS = 200; // ~5 Hz
const RACE_FINISH_RADIUS = 16;
const RACE_RESULT_DURATION_S = 5.0;
const RACE_COUNTDOWN_MS = 3000;
const RACE_MISSED_HINT_S = 2.8;
const RACE_MISSED_HINT_COOLDOWN_S = 3.0;
const WORLD_SYNC_MS = 100; // 10 Hz
const _netNpcs = new Map();     // netId -> { x, y, z, a, st, ph, flags }
const _netVehs = new Map();     // netId -> { type, x, y, z, a, v, sa, p, r, fl }
const _netTurros = new Map();   // netId -> { x, z, a, st, ph }
const _netCats = new Map();     // netId -> { x, z, a }
const _syncedCops = new Map();  // copId -> { m, ofM, x, z, a, v, sa, sr, tx, tz, ta, tv, tsa, tsr, hOf, ox, oz, oa, ost, oph, tox, toz, toa }
const _syncedLooseOff = [];     // pooled visual officers
const _wsAnimWalk = { ph: 0, speed: 1.8, lockArmR: false };
const _wsAnimRun = { ph: 0, speed: 5.4, lockArmR: false };
const _wsAnimIdle = { noArm: false, lockArmR: false };
const _wsAnimPunch = { u: 0, side: 0, isMoving: false, pitch: 0 };
const _passProbe = { x: 0, z: 0 };
const _passSeatTmp = { spec: null, x: 0, y: 0, z: 0, pitch: 0, yaw: 0, roll: 0 };
const _passRunParams = { ph: 0, speed: 4.8, lockArmR: false };
let _deps = {
  say: () => {},
  snd: () => {},
  onDisconnect: null
};

function angleDiff(target, cur) {
  return Math.atan2(Math.sin(target - cur), Math.cos(target - cur));
}

const MP_ORPHAN_GRACE_MS = 4000;

function markNoPerfCull(obj) {
  if (obj) {
    obj.userData = obj.userData || {};
    obj.userData.noPerfCull = true;
  }
  return obj;
}

function disposeMeshSafe(obj) {
  if (!obj) return;
  obj.traverse(o => {
    if (o && o.isSprite && o.geometry) markShared(o.geometry);
  });
  const hadHook = !!GameState.hooks?.onDisposeObject;
  disposeObj(obj);
  if (!hadHook && obj.rig) {
    try { disposeHumanoid(obj); } catch (_) {}
  }
}

function isEnclosedVeh(v) {
  return !!v && !v.bike && v.type !== 'moto';
}

export function getMaxPassengerSeats(v) {
  if (!v) return 0;
  if (v.bike || v.type === 'moto') return 1;
  if (v.type === 'bus') return 8;
  return 3;
}

export function getPassengerSeatGeo(v, seatIdx = 1, out = null) {
  const spec = getVehicleSeatSpec(v);
  const cs = Math.cos(v.a || 0);
  const sn_ = Math.sin(v.a || 0);
  const isMoto = !!(v.bike || v.type === 'moto');
  const isBus = v.type === 'bus';
  const idx = Math.max(1, seatIdx | 0);
  let seatLx, seatLz, doorLx, doorLz, seatYOffExtra, doorSide;

  if (isMoto) {
    seatLx = 0;
    seatLz = spec.lz - (v.bike ? 0.42 : 0.48);
    doorLx = -0.82;
    doorLz = seatLz;
    seatYOffExtra = v.bike ? 0.08 : 0.06;
    doorSide = 'fr';
  } else if (isBus) {
    if (idx === 1) {
      seatLx = -spec.lx;
      seatLz = spec.lz;
    } else {
      const row = Math.floor(idx / 2);
      seatLx = (idx % 2 === 0) ? -spec.lx : spec.lx;
      seatLz = spec.lz - row * 1.0;
    }
    doorLx = spec.doorLx;
    doorLz = spec.doorLz;
    seatYOffExtra = 0;
    doorSide = 'both';
  } else {
    if (idx === 1) {
      seatLx = -spec.lx;
      seatLz = spec.lz;
      doorLx = -spec.doorLx;
      doorLz = spec.doorLz;
    } else if (idx === 2) {
      seatLx = -spec.lx;
      seatLz = spec.lz - 0.82;
      doorLx = -spec.doorLx;
      doorLz = spec.doorLz - 0.82;
    } else {
      seatLx = spec.lx;
      seatLz = spec.lz - 0.82;
      doorLx = spec.doorLx;
      doorLz = spec.doorLz - 0.82;
    }
    seatYOffExtra = 0;
    doorSide = doorLx >= 0 ? 'fl' : 'fr';
  }

  const armSide = doorLx >= 0 ? 'L' : 'R';
  const doorWorldX = v.x + cs * doorLx + sn_ * doorLz;
  const doorWorldZ = v.z - sn_ * doorLx + cs * doorLz;
  const pose = getVehicleSeatWorldPose(v, seatLx, seatLz, out || _passSeatTmp, seatYOffExtra);
  return {
    spec,
    isMoto,
    seatIdx: idx,
    seatLx,
    seatLz,
    doorLx,
    doorLz,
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

function getOccupiedPassengerSeats(driverId, excludeLocal = false) {
  const used = new Set();
  for (const rp of _remotes.values()) {
    if (!rp.hasState || !rp.rideTarget) continue;
    if (rp.rideTarget.d === driverId && rp.rideTarget.ph !== 'walkDoor') {
      used.add(rp.rideTarget.s | 0);
    }
  }
  const lp = GameState.P.passenger;
  if (!excludeLocal && lp && lp.driverId === driverId) {
    used.add(lp.seatIdx | 0);
  }
  return used;
}

function getFreePassengerSeat(driverId, veh, excludeLocal = false) {
  const maxSeats = getMaxPassengerSeats(veh);
  const used = getOccupiedPassengerSeats(driverId, excludeLocal);
  for (let s = 1; s <= maxSeats; s++) {
    if (!used.has(s)) return s;
  }
  return 0;
}

export function isFrontPassengerSeatTakenByMP(v) {
  if (!isMultiplayerActive() || !v || GameState.P.veh !== v || !MP.myId) return false;
  for (const rp of _remotes.values()) {
    if (!rp.hasState || !rp.rideTarget) continue;
    if (rp.rideTarget.d === MP.myId && (rp.rideTarget.s | 0) === 1) return true;
  }
  return false;
}

export function isLocalRidingPassenger() {
  const p = GameState.P.passenger;
  return !!(p && (p.phase === 'seated' || p.phase === 'exitOpenDoor'));
}

export function findNearbyRemoteDriverVehicle() {
  if (!isMultiplayerActive()) return null;
  const { G, P } = GameState;
  if (G.inside >= 0 || P.veh || P.passenger || P.enteringVeh || P.exitingVeh) return null;
  const curInside = G.inside | 0;
  let best = null;
  let bestD = 4.8;

  for (const rp of _remotes.values()) {
    if (!rp.hasState || rp.inside !== curInside) continue;
    const rv = rp.vehObj;
    if (!rv || !rv.m || !rv.m.visible) continue;
    let d;
    if (rv.type === 'bus') {
      const sn = Math.sin(rv.a || 0);
      const cs = Math.cos(rv.a || 0);
      const proj = cl((P.x - rv.x) * sn + (P.z - rv.z) * cs, -4.2, 4.2);
      d = Math.hypot(rv.x + sn * proj - P.x, rv.z + cs * proj - P.z);
      if (d > 3.6) continue;
    } else {
      d = Math.hypot(rv.x - P.x, rv.z - P.z);
    }
    if (d < bestD) {
      bestD = d;
      best = rp;
    }
  }
  if (!best) return null;
  const seatIdx = getFreePassengerSeat(best.id, best.vehObj, false);
  return {
    driverId: best.id,
    driverNick: best.nick,
    veh: best.vehObj,
    dist: bestD,
    seatIdx,
    full: seatIdx === 0,
    isMoto: !!(best.vehObj.bike || best.vehObj.type === 'moto')
  };
}

/* ---------- Listeners reactivos para la UI ---------- */
export function onMPChange(fn) {
  _listeners.add(fn);
  return () => _listeners.delete(fn);
}

function emitChange(kind = 'update', payload = null) {
  for (const fn of _listeners) {
    try { fn(kind, payload, MP); } catch (e) { console.warn('[MP listener]', e); }
  }
}

export function initMultiplayer(deps = {}) {
  _deps = Object.assign(_deps, deps);
  GameState.hooks = GameState.hooks || {};
  GameState.hooks.isFrontPassengerTaken = isFrontPassengerSeatTakenByMP;
  GameState.hooks.stepLocalPassenger = stepLocalPassenger;
  GameState.hooks.exitLocalPassenger = exitLocalPassenger;
  GameState.hooks.cancelPassengerImmediate = cancelLocalPassengerImmediate;
  GameState.hooks.isWorldAuthority = isWorldAuthority;
  GameState.hooks.notifyLocalVehPark = notifyLocalVehPark;
  GameState.hooks.cancelActiveRace = cancelActiveRace;
  window.addEventListener('beforeunload', () => {
    if (MP.mode !== 'off') {
      try { disconnectMultiplayer(true); } catch (_) {}
    }
  });
}

/* ---------- Preferencias persistidas ---------- */
export function loadMPPrefs() {
  const def = {
    nick: 'Jugador_' + ((Math.random() * 900 + 100) | 0),
    serverName: 'Casabo',
    hostName: 'Casabo',
    maxPlayers: 16,
    pvp: true
  };
  try {
    const raw = JSON.parse(localStorage.getItem(PREFS_KEY));
    if (raw && typeof raw === 'object') {
      if (raw.nick) def.nick = sanitizeDisplayText(raw.nick, 20) || def.nick;
      if (raw.serverName) def.serverName = sanitizeDisplayText(raw.serverName, 32) || def.serverName;
      if (raw.hostName) def.hostName = sanitizeDisplayText(raw.hostName, 32) || def.hostName;
      if (raw.maxPlayers) def.maxPlayers = Math.max(2, Math.min(32, Number(raw.maxPlayers) || 16));
      if (typeof raw.pvp === 'boolean') def.pvp = raw.pvp;
    }
  } catch (_) {}
  return def;
}

export function saveMPPrefs(patch) {
  const cur = loadMPPrefs();
  Object.assign(cur, patch || {});
  try { localStorage.setItem(PREFS_KEY, JSON.stringify(cur)); } catch (_) {}
}

export function isMultiplayerActive() {
  return MP.mode !== 'off' && MP.status === 'connected';
}

export function isWorldAuthority() {
  if (!isMultiplayerActive()) return true;
  if (MP.mode === 'host') return true;
  return !!MP.myId && MP.simOwnerId === MP.myId;
}

/* ---------- Sprite flotante de nombre + vida sobre cada jugador remoto ---------- */
function createNameTag(nick, color, isHost) {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 72;
  const ctx = canvas.getContext('2d');
  const tex = new THREE.CanvasTexture(canvas);
  tex.minFilter = THREE.LinearFilter;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false });
  const sprite = new THREE.Sprite(mat);
  if (sprite.geometry) markShared(sprite.geometry);
  markNoPerfCull(sprite);
  sprite.scale.set(2.3, 0.65, 1);
  sprite.renderOrder = 25;
  sprite.userData._ctx = ctx;
  sprite.userData._tex = tex;
  sprite.userData._lastKey = '';
  updateNameTag(sprite, nick, color, isHost, 100);
  return sprite;
}

function updateNameTag(sprite, nick, color, isHost, hp) {
  if (!sprite || !sprite.userData._ctx) return;
  const hpClamped = Math.max(0, Math.min(100, Math.round(hp == null ? 100 : hp)));
  const key = nick + '|' + color + '|' + (isHost ? 1 : 0) + '|' + hpClamped;
  if (sprite.userData._lastKey === key) return;
  sprite.userData._lastKey = key;

  const ctx = sprite.userData._ctx;
  const W = 256, H = 72;
  ctx.clearRect(0, 0, W, H);

  const label = (isHost ? '👑 ' : '') + nick;
  ctx.font = '800 24px "Segoe UI", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const tw = Math.min(234, ctx.measureText(label).width + 26);
  const bx = (W - tw) / 2;
  ctx.fillStyle = 'rgba(8, 11, 16, 0.78)';
  ctx.beginPath();
  ctx.roundRect ? ctx.roundRect(bx, 6, tw, 36, 8) : ctx.rect(bx, 6, tw, 36);
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = color || '#45a6e5';
  ctx.stroke();

  ctx.lineWidth = 4;
  ctx.strokeStyle = '#000';
  ctx.strokeText(label, W / 2, 24, 226);
  ctx.fillStyle = '#ffffff';
  ctx.fillText(label, W / 2, 24, 226);

  /* Barra de vida */
  const barW = 112, barH = 9, barX = (W - barW) / 2, barY = 48;
  ctx.fillStyle = 'rgba(0,0,0,0.82)';
  ctx.fillRect(barX - 1, barY - 1, barW + 2, barH + 2);
  ctx.fillStyle = hpClamped > 50 ? '#67b357' : hpClamped > 25 ? '#f0c850' : '#e04848';
  ctx.fillRect(barX, barY, Math.round((barW * hpClamped) / 100), barH);

  sprite.userData._tex.needsUpdate = true;
}

/* ---------- Clave de red canónica de un vehículo (conserva variante exacta en multijugador) ---------- */
function getVehicleNetKey(v) {
  if (!v) return 'car';
  if (v.isKtm450) return 'ktm_450_sxf';
  if (v.isCrf450) return 'honda_crf450_rally';
  if (v.isSupermoto) return 'supermoto';
  if (v.isDucati) return 'ducati';
  if (v.isGsxr) return 'gsxr';
  if (v.isDragon) return 'dragon';
  if (v.isKamikaze) return 'kamikaze';
  if (v.isHondaActy || v.type === 'honda_acty') return 'honda_acty';
  if (v.bike) return 'bike';
  if (v.type === 'car' && v.m && v.m.userData && v.m.userData.peuVariant === 'sport') return 'sport_car';
  return v.type || 'car';
}

/* ---------- Fábrica de vehículo visual remoto (fuera de world.vehs) ---------- */
function createRemoteVehicleMesh(vehKey) {
  let g = null;
  let effType = vehKey || 'car';
  let isBike = false;
  let isKamikaze = false;
  let isDragon = false;
  let isGsxr = false;
  let isDucati = false;
  let isSupermoto = false;
  let isKtm450 = false;
  let isCrf450 = false;
  let isQuad = false;
  let isHondaActy = false;

  switch (vehKey) {
    case 'moto': g = moto(); effType = 'moto'; break;
    case 'kamikaze': g = kamikazeMoto(); effType = 'moto'; isKamikaze = true; break;
    case 'dragon': g = dragonMoto(); effType = 'moto'; isDragon = true; break;
    case 'gsxr': g = gsxrMoto(); effType = 'moto'; isGsxr = true; break;
    case 'ducati': g = ducatiMoto(); effType = 'moto'; isDucati = true; break;
    case 'supermoto': g = supermotoMoto(); effType = 'moto'; isSupermoto = true; break;
    case 'ktm_450_sxf': g = ktm450Moto(); effType = 'moto'; isKtm450 = true; break;
    case 'honda_crf450_rally': g = hondaCrf450Moto(); effType = 'moto'; isCrf450 = true; break;
    case 'porsche_911_dakar': g = porscheDakarCar(); effType = 'porsche_911_dakar'; break;
    case 'buggy_baja': g = buggyBajaCar(); effType = 'buggy_baja'; break;
    case 'ford_f150_raptor': g = fordRaptorCar(); effType = 'ford_f150_raptor'; break;
    case 'toyota_hilux_dakar': g = toyotaHiluxCar(); effType = 'toyota_hilux_dakar'; break;
    case 'yamaha_raptor_700': g = yamahaRaptorQuad(); effType = 'yamaha_raptor_700'; isQuad = true; break;
    case 'canam_outlander_1000': g = canamOutlanderQuad(); effType = 'canam_outlander_1000'; isQuad = true; break;
    case 'honda_acty': g = hondaActyCar(); effType = 'honda_acty'; isHondaActy = true; break;
    case 'yukon': g = yukonCar(); effType = 'yukon'; break;
    case 'sport_car': g = car({ sport: true }); effType = 'car'; break;
    case 'bike': g = bike(); effType = 'bike'; isBike = true; break;
    case 'truck': g = truck(); effType = 'truck'; break;
    case 'bus': g = bus(); effType = 'bus'; break;
    case 'electric': g = electricCar(); effType = 'electric'; break;
    case 'lambo': g = lamboCar(); effType = 'lambo'; break;
    case 'bentley': g = bentleyCar(); effType = 'bentley'; break;
    case 'rolls': g = rollsCar(); effType = 'rolls'; break;
    case 'saveiro': g = saveiroCar(); effType = 'saveiro'; break;
    case 'cle53': g = cle53Car(); effType = 'cle53'; break;
    case 'sl_r129': g = slR129Car(); effType = 'sl_r129'; break;
    case 'pagani': g = paganiCar(); effType = 'pagani'; break;
    case 'bmw_m1': g = bmwM1Car(); effType = 'bmw_m1'; break;
    case 'corvette': g = corvetteCar(); effType = 'corvette'; break;
    case 'huracan': g = huracanCar(); effType = 'huracan'; break;
    case 'patrol': g = patrol(); effType = 'patrol'; break;
    default: g = car(); effType = 'car'; break;
  }

  markNoPerfCull(g);
  if (!g.parent) WORLD_ROOT.add(g);
  g.rotation.order = 'YXZ';
  const obj = {
    key: vehKey,
    m: g,
    type: effType,
    bike: isBike ? 1 : 0,
    isKamikaze,
    isDragon,
    isGsxr,
    isDucati,
    isSupermoto,
    isKtm450,
    isCrf450,
    isQuad,
    isHondaActy,
    x: 0, z: 0, y: 0, a: 0,
    v: 0, vx: 0, vz: 0, wl: 0, wp: 0, pitch: 0, roll: 0,
    steerAngle: 0, airborne: false,
    r: isBike ? 0.65 : effType === 'moto' ? 1.05 : isQuad ? 1.18 : effType === 'bus' ? 2.2 : (effType === 'yukon' || effType === 'ford_f150_raptor' || effType === 'toyota_hilux_dakar') ? 2.15 : effType === 'honda_acty' ? 1.55 : 1.8
  };
  if (isHondaActy) {
    obj.model = 'honda_acty';
    obj.driverSide = 'right';
  }
  if (isKtm450 || isCrf450 || isQuad || effType === 'porsche_911_dakar' || effType === 'buggy_baja' || effType === 'ford_f150_raptor' || effType === 'toyota_hilux_dakar') {
    obj.model = vehKey;
  }
  return obj;
}

function disposeVehicleObj(vObj) {
  if (!vObj || !vObj.m) return;
  disposeMeshSafe(vObj.m);
  vObj.m = null;
}

function disposeRemoteVehicle(rp) {
  if (!rp || !rp.vehObj) return;
  disposeVehicleObj(rp.vehObj);
  rp.vehObj = null;
  rp.vehKey = null;
  rp._vehStepFrame = 0;
}

/* ---------- Crear / destruir entidad visual de jugador remoto ---------- */
function hexStrToInt(hex) {
  const s = String(hex || '#45a6e5').replace('#', '');
  const n = parseInt(s, 16);
  return Number.isFinite(n) ? n : 0x45a6e5;
}

function ensureRemoteVisual(summary) {
  if (!summary || !summary.id || summary.id === MP.myId) return null;
  let rp = _remotes.get(summary.id);
  if (rp) {
    rp.nick = summary.nick || rp.nick;
    rp.color = summary.color || rp.color;
    rp.isHost = !!summary.isHost;
    const nextSkin = sanitizePlayerSkin(summary.skin);
    if (summary.skin && nextSkin !== rp.skin) {
      rp.skin = nextSkin;
      if (rp.m) setHumanoidSkin(rp.m, rp.skin);
    }
    return rp;
  }

  const initSkin = sanitizePlayerSkin(summary.skin);
  const shirtHex = hexStrToInt(summary.color);
  const m = markNoPerfCull(person(shirtHex, 0x1f2937, 0xd29c74, S, {
    hair: 1,
    hairCol: 0x1d1815,
    skin: initSkin,
    useClassicGlb: true
  }));

  /* Arma visual simple en mano derecha para jugadores remotos */
  const gunM = new THREE.Group();
  gunM.rotation.x = Math.PI / 2;
  attachToBone(m, gunM, 'handL', 0, -0.05, 0.01);
  const gunBox = new THREE.Mesh(UNIT_BOX, M(0x1e2229));
  gunBox.scale.set(0.055, 0.09, 0.34);
  gunBox.position.set(0, 0.06, 0.14);
  gunM.add(gunBox);
  gunM.visible = false;
  m.gun = gunM;

  /* Bate visual en mano derecha */
  const batM = new THREE.Mesh(UNIT_BOX, M(0xc88a4b));
  batM.scale.set(0.06, 0.78, 0.06);
  attachToBone(m, batM, 'handL', 0, -0.34, 0.04);
  batM.visible = false;

  const tag = createNameTag(summary.nick || 'Jugador', summary.color || '#45a6e5', !!summary.isHost);
  S.add(tag);

  const initSt = summary.state || null;
  const startX = initSt ? (+initSt.x || 0) : 0;
  const startZ = initSt ? (+initSt.z || 0) : 0;
  const startY = initSt ? (+initSt.y || onSlab(startX, startZ)) : onSlab(startX, startZ);

  m.position.set(startX, startY, startZ);
  m.scale.setScalar(PERSON_SCALE);

  rp = {
    id: summary.id,
    nick: summary.nick || 'Jugador',
    color: summary.color || '#45a6e5',
    skin: initSkin,
    isHost: !!summary.isHost,
    m,
    gunM,
    gunBox,
    batM,
    tag,
    vehObj: null,
    vehKey: null,
    x: startX, y: startY, z: startZ, a: initSt ? (+initSt.a || 0) : 0,
    tx: startX, ty: startY, tz: startZ, ta: initSt ? (+initSt.a || 0) : 0,
    vx: 0, vz: 0,
    hp: initSt && initSt.hp != null ? initSt.hp : 100,
    arm: initSt && initSt.arm != null ? initSt.arm : 0,
    hold: (initSt && initSt.hold) || 'fist',
    cur: (initSt && initSt.cur) || null,
    aiming: !!(initSt && initSt.aim),
    inside: initSt && initSt.ins != null ? initSt.ins : -1,
    ph: 0,
    punchT: 0,
    punchKind: 'fist',
    punchSide: 0,
    vehTarget: (initSt && initSt.veh) || null,
    rideTarget: (initSt && initSt.ride) || null,
    _lastRidePh: '',
    _rideAnimT: 0,
    _vehStepFrame: 0,
    lastRx: performance.now(),
    hasState: !!initSt
  };

  _remotes.set(summary.id, rp);
  return rp;
}

function removeRemoteVisual(id) {
  const rp = _remotes.get(id);
  if (!rp) return;
  disposeRemoteVehicle(rp);
  if (rp.tag) {
    disposeMeshSafe(rp.tag);
    if (rp.tag.userData) {
      rp.tag.userData._ctx = null;
      rp.tag.userData._tex = null;
    }
    rp.tag = null;
  }
  if (rp.m) {
    disposeMeshSafe(rp.m);
    rp.m = null;
  }
  _remotes.delete(id);
}

function clearAllRemotes() {
  for (const id of Array.from(_remotes.keys())) {
    removeRemoteVisual(id);
  }
}

/* ---------- Capturar snapshot compacto del jugador local ---------- */
function buildLocalSnapshot() {
  const { G, P, input, O: Opt } = GameState;
  const pos = G.inside >= 0 ? { x: P.x, y: P.y, z: P.z } : { x: P.x, y: P.y, z: P.z };
  const v = P.veh;
  let veh = null;
  if (v) {
    const vehKey = getVehicleNetKey(v);
    veh = {
      t: vehKey,
      wid: v._netId || '',
      x: Math.round(v.x * 100) / 100,
      z: Math.round(v.z * 100) / 100,
      y: Math.round(((v.y != null ? v.y : onSlab(v.x, v.z))) * 100) / 100,
      a: Math.round((v.a || 0) * 1000) / 1000,
      v: Math.round((v.v || 0) * 100) / 100,
      wl: Math.round((v.wl || 0) * 100) / 100,
      wp: Math.round((v.wp || 0) * 100) / 100,
      p: Math.round((v.pitch || 0) * 1000) / 1000,
      r: Math.round((v.roll || 0) * 1000) / 1000,
      sa: Math.round((v.steerAngle || 0) * 1000) / 1000
    };
  }
  const pass = P.passenger;
  let ride = null;
  if (pass && pass.driverId && pass.phase && pass.phase !== 'walkDoor') {
    ride = {
      d: pass.driverId,
      s: pass.seatIdx | 0,
      ph: pass.phase,
      a: pass.armSide || 'R',
      m: pass.isMoto ? 1 : 0
    };
  }
  return {
    x: Math.round(pos.x * 100) / 100,
    y: Math.round(pos.y * 100) / 100,
    z: Math.round(pos.z * 100) / 100,
    a: Math.round((P.a || 0) * 1000) / 1000,
    vx: Math.round((P.vx || 0) * 100) / 100,
    vz: Math.round((P.vz || 0) * 100) / 100,
    hp: Math.round(P.hp || 0),
    arm: Math.round(P.arm || 0),
    hold: P.hold || 'fist',
    cur: P.cur || null,
    aim: input.aiming ? 1 : 0,
    ins: G.inside | 0,
    skin: sanitizePlayerSkin(Opt.skin),
    veh,
    ride
  };
}

function sendLocalSnapshot() {
  if (!isMultiplayerActive()) return;
  const snap = buildLocalSnapshot();
  if (MP.mode === 'host' && _serverCore) {
    _serverCore.world.T = GameState.time.T;
    _serverCore.world.dayN = GameState.time.dayN;
    _serverCore.world.wx = GameState.W.ty;
    _serverCore.updateLocalHostState(snap);
  } else if (MP.mode === 'client' && _clientConn && _clientConn.open) {
    try { _clientConn.send({ t: 'state', s: snap }); } catch (_) {}
  }
}

/* ---------- Procesamiento de eventos entrantes (para Host y Cliente) ---------- */
function applyRemoteState(id, s) {
  if (!s || id === MP.myId) return;
  let rp = _remotes.get(id);
  if (!rp) {
    const info = MP.players.find(p => p.id === id);
    if (!info) return;
    rp = ensureRemoteVisual(info);
  }
  if (!rp) return;

  if (!rp.hasState) {
    rp.x = +s.x || 0;
    rp.y = +s.y || 0;
    rp.z = +s.z || 0;
    rp.a = +s.a || 0;
    rp.hasState = true;
  }
  rp.tx = +s.x || 0;
  rp.ty = +s.y || 0;
  rp.tz = +s.z || 0;
  rp.ta = +s.a || 0;
  rp.vx = +s.vx || 0;
  rp.vz = +s.vz || 0;
  rp.hp = s.hp != null ? s.hp : rp.hp;
  rp.arm = s.arm != null ? s.arm : rp.arm;
  rp.hold = s.hold || 'fist';
  rp.cur = s.cur || null;
  rp.aiming = !!s.aim;
  rp.inside = s.ins != null ? s.ins : -1;
  rp.vehTarget = s.veh || null;
  rp.rideTarget = s.ride || null;
  if (s.skin) {
    const nextSkin = sanitizePlayerSkin(s.skin);
    if (nextSkin !== rp.skin) {
      rp.skin = nextSkin;
      if (rp.m) setHumanoidSkin(rp.m, rp.skin);
    }
  }
  rp.lastRx = performance.now();
}

function handleIncomingEvent(pkt) {
  if (!pkt || typeof pkt !== 'object') return;
  const { P, G } = GameState;

  switch (pkt.t) {
    case 'join': {
      if (pkt.player && pkt.player.id !== MP.myId) {
        if (!MP.players.some(p => p.id === pkt.player.id)) {
          MP.players.push(pkt.player);
        }
        ensureRemoteVisual(pkt.player);
        emitChange('players', MP.players);
      }
      break;
    }
    case 'leave': {
      const race = getRaceState();
      if (race && race.phase !== 'idle' && race.phase !== 'finished' && race.opponentId === pkt.id) {
        resetRaceState();
        _deps.say('🏁 Carrera cancelada: el rival se desconectó');
        emitChange('race', race);
      }
      MP.players = MP.players.filter(p => p.id !== pkt.id);
      removeRemoteVisual(pkt.id);
      emitChange('players', MP.players);
      break;
    }
    case 'state': {
      applyRemoteState(pkt.id, pkt.s);
      break;
    }
    case 'chat': {
      MP.chatLog.push(pkt);
      if (MP.chatLog.length > 50) MP.chatLog.shift();
      emitChange('chat', pkt);
      break;
    }
    case 'shoot': {
      const rp = _remotes.get(pkt.id);
      if (!rp || rp.inside !== G.inside) break;
      const cur = pkt.cur || 'pist';
      rp._hipFireT = 0.85;
      if (rp.m) triggerWeaponRecoil(rp.m, cur, !!rp.aiming);
      const len = cur === 'esc' ? 18 : cur === 'ak' ? 42 : 28;
      const yaw = Number.isFinite(pkt.yaw) ? pkt.yaw : Math.atan2(pkt.dx || 0, pkt.dz || 1);
      const mx = pkt.ox + (pkt.dx || Math.sin(yaw)) * (len * 0.5);
      const my = pkt.oy + (pkt.dy || 0) * (len * 0.5);
      const mz = pkt.oz + (pkt.dz || Math.cos(yaw)) * (len * 0.5);
      try { spawnTracer(mx, my, mz, yaw, len, 0.08); } catch (_) {}
      spawnSparks(pkt.ox, pkt.oy, pkt.oz, cur === 'esc' ? 6 : 2, 0xffd166);
      const dist = Math.hypot(rp.x - P.x, rp.z - P.z);
      if (dist < 85) {
        if (GameState.hooks?.onShoot) GameState.hooks.onShoot(cur);
        else _deps.snd(cur === 'esc' ? 'boom' : cur === 'ak' ? 'ak' : cur === 'smg' ? 'smg' : 'shot');
      }
      break;
    }
    case 'melee': {
      const rp = _remotes.get(pkt.id);
      if (!rp) break;
      rp.punchT = 0.42;
      rp.punchKind = pkt.kind === 'bat' ? 'bat' : 'fist';
      rp.punchSide = pkt.side ? 1 : 0;
      break;
    }
    case 'horn': {
      const dist = Math.hypot((pkt.x || 0) - P.x, (pkt.z || 0) - P.z);
      if (dist < 65) GameState.hooks?.onHorn?.();
      break;
    }
    case 'door': {
      const targetId = pkt.targetId;
      const side = (pkt.side === 'fr' || pkt.side === 'fl' || pkt.side === 'both') ? pkt.side : 'fr';
      const open = !!pkt.open;
      if (targetId === MP.myId && GameState.P.veh && GameState.G.inside < 0) {
      } else {
        const driverRp = _remotes.get(targetId);
        if (driverRp && driverRp.vehObj) {
        }
      }
      break;
    }
    case 'u_garage': {
      GameState.hooks?.setUGarageOpen?.(!!pkt.open, true);
      break;
    }
    case 'hit': {
      if (!MP.pvp) break;
      if (pkt.targetId && pkt.targetId !== MP.myId) break;
      MP.lastAttacker = { id: pkt.fromId, nick: pkt.fromNick || 'Jugador', t: Date.now() };
      const dmgVal = Math.max(1, Math.min(120, Number(pkt.dmg) || 10));
      damageLocalPlayer(dmgVal);
      spawnDirectionalBlood(P.x, P.y + 1.15 * PERSON_SCALE, P.z, pkt.head ? 16 : 9, pkt.fx || 0, pkt.fy || 0.2, pkt.fz || 0);
      const now = performance.now();
      if (now - _lastHitNoticeT > 1600) {
        _lastHitNoticeT = now;
        _deps.say((pkt.head ? '💥 Headshot de ' : '💢 Te pegó ') + (pkt.fromNick || 'un jugador'));
      }
      break;
    }
    case 'world': {
      if (MP.mode === 'client') {
        if (Number.isFinite(pkt.T)) {
          const diff = Math.abs(GameState.time.T - pkt.T);
          if (diff > 0.15) {
            GameState.time.T = pkt.T;
            GameState.time.pT = pkt.T;
          }
        }
        if (Number.isFinite(pkt.dayN)) GameState.time.dayN = pkt.dayN | 0;
        if (pkt.wx && GameState.W && GameState.W.ty !== pkt.wx) {
          GameState.W.ty = pkt.wx;
          GameState.W.tt = 90;
        }
      }
      break;
    }
    case 'sim_owner': {
      MP.simOwnerId = pkt.id || null;
      if (isWorldAuthority()) {
        clearSyncedCops();
        cleanupMpSpawnedWorldEntities(true);
        restoreAllOmittedEntities();
      }
      break;
    }
    case 'world_sync': {
      if (!isWorldAuthority() && pkt.ws) {
        applyWorldSync(pkt.ws, false);
      }
      break;
    }
    case 'veh_park': {
      if (pkt.wid) {
        applyVehiclePark(pkt.wid, pkt.x, pkt.z, pkt.y, pkt.a);
      }
      break;
    }
    case 'config': {
      if (typeof pkt.pvp === 'boolean') {
        MP.pvp = pkt.pvp;
        emitChange('config', { pvp: MP.pvp });
      }
      break;
    }
    case 'race_start': {
      const race = getRaceState();
      if (!race) break;
      if (pkt.toId && pkt.toId !== MP.myId) break;
      if (!pkt.fromId || pkt.fromId === MP.myId) break;
      if (race.phase !== 'idle') {
        if (race.raceId !== pkt.raceId) {
          sendRacePacket({
            t: 'race_cancel',
            raceId: pkt.raceId,
            toId: pkt.fromId,
            reason: 'Ya está en una carrera'
          });
        }
        break;
      }
      if (!P.veh || G.inside >= 0 || P.passenger) {
        sendRacePacket({
          t: 'race_cancel',
          raceId: pkt.raceId,
          toId: pkt.fromId,
          reason: 'El rival no está manejando'
        });
        break;
      }
      const route = sanitizeRaceRoute(pkt.route, MAX_RACE_ROUTE_POINTS);
      const checkpoints = sanitizeRaceCheckpoints(pkt.checkpoints, MAX_RACE_CHECKPOINTS);
      const finish = sanitizeRacePoint(pkt.finish, 1);
      if (!route || !finish) break;

      const totalDist = Math.max(0, Number(pkt.totalDist) || 0);
      Object.assign(race, {
        phase: 'braking',
        raceId: pkt.raceId | 0,
        opponentId: pkt.fromId,
        opponentName: pkt.fromNick || 'Rival',
        candidateId: null,
        candidateName: '',
        canChallenge: false,
        role: 'opponent',
        countdown: 0,
        goFlashT: 0,
        brakeStartMs: Date.now(),
        countdownStartMs: 0,
        raceStartMs: 0,
        stopTarget: pkt.stopB || null,
        laneSide: Number(pkt.laneB) >= 0 ? 1 : -1,
        finish,
        route,
        checkpoints,
        nextCheckpointIdx: 0,
        oppCheckpointIdx: 0,
        missedFinishHintT: 0,
        totalDist,
        distLeft: totalDist,
        oppDistLeft: totalDist,
        winnerId: null,
        winnerName: '',
        resultText: '',
        resultT: 0
      });
      _raceBrakeDurationMs = Math.max(800, Math.min(4000, Number(pkt.brakeDurationMs) || 2000));
      _lastCountdownVal = 0;
      _raceProgressAcc = 0;
      _lastRaceCarPos = { x: P.veh.x, z: P.veh.z };
      _raceMissedHintCooldown = 0;
      _raceFinishSent = false;
      _raceFinishSentAt = 0;
      _deps.say('🏁 ¡' + race.opponentName + ' inició una carrera! Frenando...');
      emitChange('race', race);
      break;
    }
    case 'race_progress': {
      const race = getRaceState();
      if (!race || race.phase !== 'racing') break;
      if ((pkt.raceId | 0) !== race.raceId || pkt.fromId !== race.opponentId) break;
      const d = Number(pkt.distLeft);
      if (Number.isFinite(d)) race.oppDistLeft = Math.max(0, d);
      if (pkt.cpIdx != null && Number.isFinite(Number(pkt.cpIdx))) {
        const maxCp = Array.isArray(race.checkpoints) ? race.checkpoints.length : 0;
        const cp = Math.max(0, Math.min(maxCp, Math.floor(Number(pkt.cpIdx))));
        race.oppCheckpointIdx = Math.max(race.oppCheckpointIdx | 0, cp);
      }
      break;
    }
    case 'race_finish_rejected': {
      const race = getRaceState();
      if (!race || race.phase !== 'racing') break;
      if ((pkt.raceId | 0) !== race.raceId) break;
      _raceFinishSent = false;
      _raceFinishSentAt = 0;
      race.missedFinishHintT = RACE_MISSED_HINT_S;
      const cpCount = Number.isFinite(Number(pkt.cpCount)) ? (Number(pkt.cpCount) | 0) : (Array.isArray(race.checkpoints) ? race.checkpoints.length : 0);
      const cpIdx = Number.isFinite(Number(pkt.cpIdx)) ? (Number(pkt.cpIdx) | 0) : (race.nextCheckpointIdx | 0);
      if (_raceMissedHintCooldown <= 0) {
        _raceMissedHintCooldown = RACE_MISSED_HINT_COOLDOWN_S;
        try { _deps.snd?.('locked'); } catch (_) {}
        _deps.say?.('¡Faltan puntos de control! (' + cpIdx + '/' + cpCount + ')');
      }
      emitChange('race', race);
      break;
    }
    case 'race_finish': {
      const race = getRaceState();
      if (!race || (race.phase !== 'racing' && race.phase !== 'finished')) break;
      if ((pkt.raceId | 0) !== race.raceId) break;
      const iWon = pkt.winnerId === MP.myId;
      const nextWinnerId = iWon ? 'local' : pkt.winnerId;
      const nextWinnerName = iWon ? (MP.myNick || 'Vos') : (pkt.winnerNick || race.opponentName || 'Rival');
      if (race.phase === 'finished' && race.winnerId === nextWinnerId) break;
      const wasRacing = race.phase === 'racing';
      Object.assign(race, {
        phase: 'finished',
        countdown: 0,
        goFlashT: 0,
        stopTarget: null,
        finish: null,
        route: null,
        checkpoints: [],
        nextCheckpointIdx: 0,
        oppCheckpointIdx: 0,
        missedFinishHintT: 0,
        winnerId: nextWinnerId,
        winnerName: nextWinnerName,
        resultText: iWon ? '🏆 ¡GANASTE LA CARRERA!' : ('🏁 Ganó ' + nextWinnerName),
        resultT: wasRacing ? RACE_RESULT_DURATION_S : Math.max(race.resultT, 2.5)
      });
      _lastRaceCarPos = null;
      _raceMissedHintCooldown = 0;
      _raceFinishSent = false;
      _raceFinishSentAt = 0;
      if (wasRacing) {
        try { _deps.snd(iWon ? 'cash' : 'notif'); } catch (_) {}
        _deps.say(race.resultText);
      }
      emitChange('race', race);
      break;
    }
    case 'race_cancel': {
      const race = getRaceState();
      if (!race || race.phase === 'idle' || race.phase === 'finished') break;
      if ((pkt.raceId | 0) === race.raceId || (pkt.fromId && pkt.fromId === race.opponentId)) {
        const reason = pkt.reason ? (': ' + pkt.reason) : '';
        resetRaceState();
        _deps.say('🏁 Carrera cancelada' + reason);
        emitChange('race', race);
      }
      break;
    }
    case 'offroad_lobby_state': {
      const prevLobbyId = MP.offroadLobby.lobbyId;
      applyOffroadLobbySnapshot(pkt.lobby || null);
      emitOffroadEvent('lobby_update', MP.offroadLobby);
      const myId = getLocalPlayerId();
      const amInLobby = MP.offroadLobby.players.some(p => p.id === myId);
      const isNewRemoteLobby =
        MP.offroadLobby.active &&
        MP.offroadLobby.phase === 'lobby' &&
        !amInLobby &&
        MP.offroadLobby.hostId !== myId &&
        (pkt.reason === 'create' || (MP.offroadLobby.lobbyId && MP.offroadLobby.lobbyId !== prevLobbyId));
      if (isNewRemoteLobby) {
        const laps = MP.offroadLobby.laps;
        _deps.say(
          '🏁 ' + (MP.offroadLobby.hostNick || 'Un amigo') + ' creó una carrera Off-Road (' + laps + (laps === 1 ? ' vuelta' : ' vueltas') + ') · ¡Unite en el Circuito Off-Road!'
        );
        try { GameState.hooks?.onOffroadLobbyInvite?.(MP.offroadLobby); } catch (_) {}
      }
      break;
    }
    case 'offroad_race_start': {
      _offroadProgressLastSentMs = 0;
      _offroadProgressLastLap = 0;
      _offroadProgressLastCp = -1;
      let localStartAtMs = Number(pkt.startAtMs) || (Date.now() + 3500);
      if (Number.isFinite(Number(pkt.serverNowMs)) && Number.isFinite(Number(pkt.startAtMs))) {
        const remainMs = Math.max(500, Math.min(8000, Number(pkt.startAtMs) - Number(pkt.serverNowMs)));
        localStartAtMs = Date.now() + remainMs;
      }
      applyOffroadLobbySnapshot(pkt.lobby || null, localStartAtMs);
      emitOffroadEvent('race_start', MP.offroadLobby);
      break;
    }
    case 'offroad_race_standings': {
      applyOffroadLobbySnapshot(pkt.lobby || null);
      emitOffroadEvent('standings', MP.offroadLobby);
      break;
    }
    case 'offroad_race_end': {
      applyOffroadLobbySnapshot(pkt.lobby || null);
      emitOffroadEvent('race_finish', MP.offroadLobby);
      break;
    }
    case 'offroad_race_cancel': {
      const myId = getLocalPlayerId();
      const wasIn = MP.offroadLobby.active && MP.offroadLobby.players.some(p => p.id === myId);
      applyOffroadLobbySnapshot(pkt.lobby || null);
      if (wasIn && pkt.byId !== myId) {
        const reason = pkt.reason ? (': ' + pkt.reason) : '';
        _deps.say('🏁 Carrera Off-Road cancelada' + reason);
      }
      emitOffroadEvent('race_cancel', MP.offroadLobby);
      break;
    }
    case 'kicked': {
      const msg = pkt.msg || 'Fuiste expulsado del servidor.';
      disconnectMultiplayer(true);
      _deps.say('⛔ ' + msg);
      emitChange('disconnected', { reason: msg });
      if (_deps.onDisconnect) _deps.onDisconnect(msg);
      break;
    }
    case 'server_close': {
      const msg = pkt.msg || 'El servidor se cerró.';
      disconnectMultiplayer(true);
      _deps.say('🔌 ' + msg);
      emitChange('disconnected', { reason: msg });
      if (_deps.onDisconnect) _deps.onDisconnect(msg);
      break;
    }
  }
}

/* ---------- Iniciar como ANFITRIÓN (Host + Jugar en esta PC) ---------- */
export async function hostGameServer({ serverName, password = '', nick, maxPlayers = 16, pvp = true }) {
  disconnectMultiplayer(true);

  const cleanServer = sanitizeDisplayText(serverName, 32);
  const cleanNick = sanitizeDisplayText(nick, 20) || 'Anfitrión';
  if (!cleanServer || cleanServer.length < 2) {
    throw new Error('Poné un nombre de servidor (mínimo 2 caracteres).');
  }

  saveMPPrefs({ nick: cleanNick, hostName: cleanServer, maxPlayers, pvp });

  MP.mode = 'host';
  MP.status = 'connecting';
  MP.serverName = cleanServer;
  MP.password = String(password ?? '');
  MP.myNick = cleanNick;
  MP.pvp = !!pvp;
  MP.maxPlayers = Math.max(2, Math.min(32, Number(maxPlayers) || 16));
  MP.ping = 0;
  MP.chatLog = [];
  MP.lastError = '';
  emitChange('status');

  const core = new MultiplayerServerCore({
    serverName: cleanServer,
    password: String(password ?? ''),
    maxPlayers: MP.maxPlayers,
    pvp: MP.pvp,
    isDedicated: false,
    onPlayersChange: list => {
      MP.players = list;
      emitChange('players', list);
    },
    onChat: entry => {
      MP.chatLog.push(entry);
      if (MP.chatLog.length > 50) MP.chatLog.shift();
      emitChange('chat', entry);
    },
    onEvent: pkt => handleIncomingEvent(pkt)
  });

  core.world = {
    T: GameState.time.T,
    dayN: GameState.time.dayN,
    wx: GameState.W.ty || 'sol'
  };

  try {
    await core.start();
  } catch (err) {
    MP.mode = 'off';
    MP.status = 'error';
    MP.lastError = err.message || 'No se pudo abrir el servidor.';
    emitChange('status');
    throw err;
  }

  _serverCore = core;
  const hostPlayer = core.addLocalHostPlayer({
    nick: cleanNick,
    skin: sanitizePlayerSkin(GameState.O.skin)
  });
  MP.myId = hostPlayer.id;
  MP.myColor = hostPlayer.color;
  MP.simOwnerId = 'host';
  MP.status = 'connected';
  MP.players = core.getPlayerSummaries();

  /* Timer de respaldo para que el servidor siga enviando estado aunque el juego esté pausado */
  _bgTimer = setInterval(() => {
    if (MP.mode === 'host' && MP.status === 'connected' && GameState.G.paused) {
      sendLocalSnapshot();
    }
  }, 200);

  core.sendServerChat('🖥️ Servidor "' + cleanServer + '" abierto por ' + cleanNick + '.');
  emitChange('connected');
  return { serverName: cleanServer, peerId: core.peerId };
}

/* ---------- Unirse como CLIENTE (desde localhost o GitHub Pages) ---------- */
export function joinGameServer({ serverName, password = '', nick }) {
  disconnectMultiplayer(true);

  const cleanServer = sanitizeDisplayText(serverName, 32);
  const cleanNick = sanitizeDisplayText(nick, 20) || 'Jugador';
  if (!cleanServer || cleanServer.length < 2) {
    return Promise.reject(new Error('Ingresá el nombre del servidor.'));
  }

  const PeerCtor = getPeerCtor();
  if (!PeerCtor) {
    return Promise.reject(new Error('No se cargó PeerJS. Recargá la página.'));
  }

  saveMPPrefs({ nick: cleanNick, serverName: cleanServer });

  MP.mode = 'client';
  MP.status = 'connecting';
  MP.serverName = cleanServer;
  MP.password = String(password ?? '');
  MP.myNick = cleanNick;
  MP.ping = 0;
  MP.chatLog = [];
  MP.lastError = '';
  emitChange('status');

  const targetPeerId = serverNameToPeerId(cleanServer);

  return new Promise((resolve, reject) => {
    let settled = false;
    const fail = msg => {
      if (settled) return;
      settled = true;
      clearTimeout(connTimeout);
      disconnectMultiplayer(true);
      MP.status = 'error';
      MP.lastError = msg;
      emitChange('status');
      reject(new Error(msg));
    };

    const connTimeout = setTimeout(() => {
      fail('No se pudo conectar con "' + cleanServer + '". Verificá el nombre del servidor y que esté abierto.');
    }, 15000);

    const peer = new PeerCtor(PEER_OPTIONS);
    _clientPeer = peer;

    peer.on('open', () => {
      if (settled) return;
      const conn = peer.connect(targetPeerId, { reliable: true, serialization: 'json' });
      _clientConn = conn;

      conn.on('data', data => {
        if (!data || typeof data !== 'object') return;

        if (!settled) {
          if (data.t === 'challenge') {
            const proof = computeAuthProof(data.nonce, password, cleanServer);
            try {
              conn.send({
                t: 'auth',
                proof,
                nick: cleanNick,
                skin: sanitizePlayerSkin(GameState.O.skin)
              });
            } catch (_) {
              fail('Error enviando autenticación al servidor.');
            }
            return;
          }
          if (data.t === 'auth_fail') {
            fail(data.msg || 'Acceso denegado por el servidor.');
            return;
          }
          if (data.t === 'welcome') {
            settled = true;
            clearTimeout(connTimeout);
            MP.status = 'connected';
            MP.myId = data.id;
            MP.serverName = data.serverName || cleanServer;
            MP.maxPlayers = data.maxPlayers || 16;
            MP.pvp = data.pvp !== false;
            MP.simOwnerId = data.simOwnerId || null;
            MP.players = Array.isArray(data.players) ? data.players : [];
            const me = MP.players.find(p => p.id === MP.myId);
            if (me) {
              MP.myNick = me.nick;
              MP.myColor = me.color;
            }
            if (Array.isArray(data.chat)) {
              MP.chatLog = data.chat.slice(-40);
            }
            if (data.world) {
              if (Number.isFinite(data.world.T)) {
                GameState.time.T = data.world.T;
                GameState.time.pT = data.world.T;
              }
              if (Number.isFinite(data.world.dayN)) GameState.time.dayN = data.world.dayN | 0;
              if (data.world.wx && GameState.W) GameState.W.ty = data.world.wx;
              if (typeof data.world.uGarageOpen === 'boolean') {
                GameState.hooks?.setUGarageOpen?.(data.world.uGarageOpen, true, true);
              }
            }
            for (const p of MP.players) {
              if (p.id !== MP.myId) ensureRemoteVisual(p);
            }
            if (data.worldSync && !isWorldAuthority()) {
              applyWorldSync(data.worldSync, true);
            }
            if (data.offroadLobby) {
              applyOffroadLobbySnapshot(data.offroadLobby);
            } else {
              applyOffroadLobbySnapshot(null);
            }
            startClientTimers();
            emitChange('connected');
            if (MP.offroadLobby.active) {
              emitOffroadEvent('lobby_update', MP.offroadLobby);
              if (MP.offroadLobby.phase === 'lobby' && MP.offroadLobby.hostId !== MP.myId) {
                const laps = MP.offroadLobby.laps;
                _deps.say(
                  '🏁 ' + (MP.offroadLobby.hostNick || 'Un amigo') + ' creó una carrera Off-Road (' + laps + (laps === 1 ? ' vuelta' : ' vueltas') + ') · ¡Unite en el Circuito Off-Road!'
                );
                try { GameState.hooks?.onOffroadLobbyInvite?.(MP.offroadLobby); } catch (_) {}
              }
            }
            resolve({ serverName: MP.serverName, id: MP.myId });
            return;
          }
        }

        if (data.t === 'pong') {
          if (typeof data.ts === 'number') {
            MP.ping = Math.max(1, Math.min(999, Math.round(performance.now() - data.ts)));
          }
          if (data.pings && typeof data.pings === 'object') {
            for (const p of MP.players) {
              if (data.pings[p.id] != null) p.ping = data.pings[p.id];
            }
            emitChange('players', MP.players);
          }
          return;
        }

        handleIncomingEvent(data);
      });

      conn.on('close', () => {
        if (!settled) {
          fail('El servidor cerró la conexión antes de entrar.');
          return;
        }
        if (MP.mode === 'client') {
          disconnectMultiplayer(true);
          const msg = 'Se perdió la conexión con el servidor.';
          _deps.say('🔌 ' + msg);
          emitChange('disconnected', { reason: msg });
          if (_deps.onDisconnect) _deps.onDisconnect(msg);
        }
      });

      conn.on('error', err => {
        if (!settled) fail(describePeerError(err, 'client', cleanServer));
      });
    });

    peer.on('error', err => {
      if (!settled) fail(describePeerError(err, 'client', cleanServer));
    });
  });
}

function startClientTimers() {
  if (_pingTimer) clearInterval(_pingTimer);
  _pingTimer = setInterval(() => {
    if (MP.mode === 'client' && MP.status === 'connected' && _clientConn && _clientConn.open) {
      try {
        _clientConn.send({ t: 'ping', ts: performance.now(), rtt: MP.ping });
      } catch (_) {}
    }
  }, 2500);

  if (_bgTimer) clearInterval(_bgTimer);
  _bgTimer = setInterval(() => {
    if (MP.mode === 'client' && MP.status === 'connected' && GameState.G.paused) {
      sendLocalSnapshot();
    }
  }, 250);
}

/* ---------- Desconectar / Cerrar servidor ---------- */
export function disconnectMultiplayer(silent = false) {
  if (_bgTimer) { clearInterval(_bgTimer); _bgTimer = null; }
  if (_pingTimer) { clearInterval(_pingTimer); _pingTimer = null; }

  const activeRace = getRaceState();
  if (activeRace && activeRace.phase !== 'idle' && activeRace.phase !== 'finished' && activeRace.opponentId) {
    try {
      sendRacePacket({
        t: 'race_cancel',
        raceId: activeRace.raceId,
        toId: activeRace.opponentId,
        reason: 'El rival salió del servidor'
      });
    } catch (_) {}
  }
  resetRaceState();

  if (_serverCore) {
    try { _serverCore.stop(); } catch (_) {}
    _serverCore = null;
  }
  if (_clientConn) {
    try {
      if (_clientConn.open) _clientConn.send({ t: 'leave' });
      _clientConn.close();
    } catch (_) {}
    _clientConn = null;
  }
  if (_clientPeer) {
    try { _clientPeer.destroy(); } catch (_) {}
    _clientPeer = null;
  }

  cancelLocalPassengerImmediate(true);
  clearSyncedWorldState();
  clearAllRemotes();
  const hadOffroadLobby = !!MP.offroadLobby.active;
  applyOffroadLobbySnapshot(null);
  _offroadProgressLastSentMs = 0;
  _offroadProgressLastLap = 0;
  _offroadProgressLastCp = -1;
  const wasActive = MP.mode !== 'off';
  MP.mode = 'off';
  MP.status = 'idle';
  MP.serverName = '';
  MP.password = '';
  MP.myId = null;
  MP.simOwnerId = null;
  MP.players = [];
  MP.ping = 0;
  MP.lastAttacker = null;
  if (hadOffroadLobby) {
    emitOffroadEvent('race_cancel', MP.offroadLobby);
  }
  if (wasActive && !silent) {
    _deps.say('🔌 Desconectado del modo multijugador');
    emitChange('disconnected', { reason: 'Saliste del servidor.' });
  } else {
    emitChange('status');
  }
}

/* ---------- Acciones del jugador local hacia la red ---------- */
export function sendChat(text) {
  if (!isMultiplayerActive()) return false;
  const clean = sanitizeDisplayText(text, 160);
  if (!clean) return false;
  if (MP.mode === 'host' && _serverCore) {
    _serverCore.emitLocalHostEvent({ t: 'chat', text: clean });
    return true;
  }
  if (MP.mode === 'client' && _clientConn && _clientConn.open) {
    try { _clientConn.send({ t: 'chat', text: clean }); return true; } catch (_) {}
  }
  return false;
}

export function notifyLocalShoot(info) {
  if (!isMultiplayerActive() || !info) return;
  const pkt = {
    t: 'shoot',
    cur: info.cur || 'pist',
    ox: Math.round((info.ox || 0) * 100) / 100,
    oy: Math.round((info.oy || 0) * 100) / 100,
    oz: Math.round((info.oz || 0) * 100) / 100,
    dx: Math.round((info.dx || 0) * 1000) / 1000,
    dy: Math.round((info.dy || 0) * 1000) / 1000,
    dz: Math.round((info.dz || 1) * 1000) / 1000,
    yaw: Math.round((info.yaw || 0) * 1000) / 1000
  };
  if (MP.mode === 'host' && _serverCore) _serverCore.emitLocalHostEvent(pkt);
  else if (_clientConn && _clientConn.open) { try { _clientConn.send(pkt); } catch (_) {} }
}

export function notifyLocalMelee(kind, side) {
  if (!isMultiplayerActive()) return;
  const pkt = { t: 'melee', kind: kind === 'bat' ? 'bat' : 'fist', side: side ? 1 : 0 };
  if (MP.mode === 'host' && _serverCore) _serverCore.emitLocalHostEvent(pkt);
  else if (_clientConn && _clientConn.open) { try { _clientConn.send(pkt); } catch (_) {} }
}

export function notifyLocalHorn() {
  if (!isMultiplayerActive()) return;
  const P = GameState.P;
  const pkt = { t: 'horn', x: Math.round(P.x), z: Math.round(P.z) };
  if (MP.mode === 'host' && _serverCore) _serverCore.emitLocalHostEvent(pkt);
  else if (_clientConn && _clientConn.open) { try { _clientConn.send(pkt); } catch (_) {} }
}

export function notifyVehicleDoor(targetId, side, open) {
  if (!isMultiplayerActive() || !targetId) return;
  const pkt = { t: 'door', targetId, side, open: !!open };
  if (MP.mode === 'host' && _serverCore) _serverCore.emitLocalHostEvent(pkt);
  else if (_clientConn && _clientConn.open) { try { _clientConn.send(pkt); } catch (_) {} }
}

export function notifyUGarage(open) {
  if (!isMultiplayerActive()) return;
  const pkt = { t: 'u_garage', open: !!open };
  if (MP.mode === 'host' && _serverCore) _serverCore.emitLocalHostEvent(pkt);
  else if (_clientConn && _clientConn.open) { try { _clientConn.send(pkt); } catch (_) {} }
}

export function notifyLocalVehPark(v) {
  if (!isMultiplayerActive() || !v || !v._netId) return;
  const pkt = {
    t: 'veh_park',
    wid: v._netId,
    x: Math.round((v.x || 0) * 100) / 100,
    z: Math.round((v.z || 0) * 100) / 100,
    y: Math.round(((v.y != null ? v.y : onSlab(v.x || 0, v.z || 0))) * 100) / 100,
    a: Math.round((v.a || 0) * 1000) / 1000
  };
  if (MP.mode === 'host' && _serverCore) _serverCore.emitLocalHostEvent(pkt);
  else if (_clientConn && _clientConn.open) { try { _clientConn.send(pkt); } catch (_) {} }
}

/* ---------- Sincronización Autoritativa de NPCs, Turros, Gatos, Policía y Vehículos ---------- */
function clearSyncedCops() {
  for (const sc of _syncedCops.values()) {
    if (sc.m) {
      disposeMeshSafe(sc.m);
      sc.m = null;
    }
    if (sc.ofM) {
      disposeMeshSafe(sc.ofM);
      sc.ofM = null;
    }
  }
  _syncedCops.clear();
  for (let i = 0; i < _syncedLooseOff.length; i++) {
    const o = _syncedLooseOff[i];
    if (o && o.m) {
      disposeMeshSafe(o.m);
      o.m = null;
    }
  }
  _syncedLooseOff.length = 0;
}

function cleanupMpSpawnedWorldEntities(onlyOmitted = false) {
  const { world, P, runtime } = GameState;
  for (let i = world.npcs.length - 1; i >= 0; i--) {
    const n = world.npcs[i];
    if (!n || !n._mpSpawned) continue;
    if (onlyOmitted && !n._mpOmitted) continue;
    if (runtime.companion === n || (runtime.dap && runtime.dap.npc === n)) {
      n._mpSpawned = false;
      n._mpOmitted = false;
      n._mpMissingSince = 0;
      continue;
    }
    if (n.m) {
      disposeMeshSafe(n.m);
      n.m = null;
    }
    if (n.lb) {
      disposeMeshSafe(n.lb);
      n.lb = null;
    }
    world.npcs.splice(i, 1);
  }
  for (let i = world.vehs.length - 1; i >= 0; i--) {
    const w = world.vehs[i];
    if (!w || !w._mpSpawned) continue;
    if (onlyOmitted && w._mpHiddenBy !== '__srv_omit') continue;
    if (w === P.veh) {
      w._mpSpawned = false;
      w._mpHiddenBy = null;
      w._mpMissingSince = 0;
      continue;
    }
    if (w.m) {
      disposeMeshSafe(w.m);
      w.m = null;
    }
    world.vehs.splice(i, 1);
  }
}

function restoreAllOmittedEntities() {
  const { world } = GameState;
  for (let i = 0; i < world.npcs.length; i++) {
    const n = world.npcs[i];
    if (n && n._mpOmitted) {
      n._mpOmitted = false;
      n._mpMissingSince = 0;
      if (n.m) n.m.visible = true;
    }
  }
  for (let i = 0; i < world.vehs.length; i++) {
    const w = world.vehs[i];
    if (w && w._mpHiddenBy) {
      w._mpHiddenBy = null;
      w._mpMissingSince = 0;
      if (w.m) w.m.visible = true;
    }
  }
}

function clearSyncedWorldState() {
  _netNpcs.clear();
  _netVehs.clear();
  _netTurros.clear();
  _netCats.clear();
  clearSyncedCops();
  cleanupMpSpawnedWorldEntities(false);
  restoreAllOmittedEntities();
}

export function getSyncedCopsForMap() {
  if (!isMultiplayerActive() || isWorldAuthority()) return [];
  const out = [];
  for (const sc of _syncedCops.values()) {
    out.push({ x: sc.x, z: sc.z });
  }
  return out;
}

function findWorldVehByNetId(wid) {
  if (!wid) return null;
  const vehs = GameState.world.vehs;
  for (let i = 0; i < vehs.length; i++) {
    if (vehs[i] && vehs[i]._netId === wid) return vehs[i];
  }
  return null;
}

function applyVehiclePark(wid, x, z, y, a) {
  const w = findWorldVehByNetId(wid);
  if (!w || GameState.P.veh === w) return;
  w.x = Number(x) || w.x;
  w.z = Number(z) || w.z;
  w.y = Number.isFinite(Number(y)) ? Number(y) : onSlab(w.x, w.z);
  w.a = Number(a) || 0;
  w.v = 0; w.vx = 0; w.vz = 0;
  w.wp = 0; w.wpVel = 0; w.wl = 0;
  w._placed = false;
  w._mpHiddenBy = null;
  if (w.m) {
    w.m.visible = true;
    w.m.position.set(w.x, w.y, w.z);
    w.m.rotation.set(0, w.a, 0);
  }
  const nv = _netVehs.get(wid);
  if (nv) {
    nv.x = w.x; nv.z = w.z; nv.y = w.y; nv.a = w.a; nv.v = 0;
  }
}

function npcAnimCode(n) {
  if (!n || !n.m || !n.m.visible) return 5;
  if (n.arr > 0 || (n._mansionBoss && n.dead)) return 5;
  if (n.dn > 0 || RagdollSystem.isActive(n.m)) return 3;
  if (n._comp && (n._comp.state === 'seated' || n._comp.state === 'exitOpenDoor')) return 6;
  if (n.punchT > 0) return 4;
  if (n.th || (n._mansionBoss && n.aggro) || (n._comp && (n._comp.state === 'walkDoor' || n._comp.state === 'fight'))) return 2;
  if (n._anuelNpc) return (n._state === 'working' || n._state === 'toss_bag_inside' || n._pauseT > 0) ? 0 : 1;
  if ((n._gianNpc || n._alexandroNpc || n._deiongressNpc || n._portugalNpc || n._terminalWaiter) && (n.pauseT > 0 || (n.pace || 0) <= 0.2)) return 0;
  if (n._mansionBoss && !n.aggro) return 1;
  return 1;
}

function captureWorldSync() {
  const { world } = GameState;
  const r2 = v => Math.round((Number(v) || 0) * 100) / 100;
  const r3 = v => Math.round((Number(v) || 0) * 1000) / 1000;

  /* 1. NPCs (peatones, únicos, terminal, boss) */
  const npcs = [];
  for (let i = 0; i < world.npcs.length; i++) {
    const n = world.npcs[i];
    if (!n || !n._netId) continue;
    const st = npcAnimCode(n);
    const logicalVis = !(n.arr > 0) && !(n._mansionBoss && n.dead) && !((n._gianNpc || n._alexandroNpc || n._deiongressNpc || n._portugalNpc) && (n._inInterior != null ? n._inInterior : -1) >= 0);
    const flags = (n.th ? 1 : 0) | (n.arr > 0 ? 2 : 0) | (n.dead ? 4 : 0) | (logicalVis ? 8 : 0);
    const y = n.m ? r2(n.m.position.y) : r2(onSlab(n.x, n.z));
    const yaw = n.m ? r3(n.m.rotation.y) : 0;
    npcs.push([n._netId, r2(n.x), r2(n.z), yaw, st, y, r2(n.ph || 0), flags]);
  }

  /* 2. Vehículos (npcPeugeot, npcBmx, spawn_moto, nombrados, buses, aleatorios, motos turros) */
  const vehs = [];
  for (let i = 0; i < world.vehs.length; i++) {
    const w = world.vehs[i];
    if (!w || !w._netId) continue;
    if (w._mpHiddenBy) continue;
    const vType = getVehicleNetKey(w);
    const y = w.y != null ? w.y : onSlab(w.x, w.z);
    const flame = (w._exFlame && w._exFlame.grp && w._exFlame.grp.visible) ? 1 : 0;
    vehs.push([
      w._netId, vType,
      r2(w.x), r2(w.z), r2(y), r3(w.a),
      r2(w.v || 0), r2(w.steerAngle || 0), r2(w.roll || 0), flame
    ]);
  }

  /* 3. Turros */
  const turros = [];
  for (let i = 0; i < world.TUR.length; i++) {
    const tr = world.TUR[i];
    for (let j = 0; j < tr.ps.length; j++) {
      const g = tr.ps[j];
      if (!g || !g._netId) continue;
      const st = g.dn > 0 ? 3 : g.punchT > 0 ? 4 : tr.ang > 0 ? 2 : 0;
      turros.push([g._netId, r2(g.position.x), r2(g.position.z), r3(g.rotation.y), st, r2(g.wp || 0)]);
    }
  }

  /* 4. Gatos */
  const cats = [];
  for (let i = 0; i < world.CATS.length; i++) {
    const c = world.CATS[i];
    if (!c) continue;
    cats.push([r2(c.x), r2(c.z), r3(c.a || 0)]);
  }

  /* 5. Patrullas policiales + oficiales */
  const cops = [];
  for (let i = 0; i < world.cops.length; i++) {
    const c = world.cops[i];
    if (!c) continue;
    const cid = c._netId || ('c' + i);
    const o = c.of;
    const gFlag = c.isGuardia ? 1 : 0;
    if (o) {
      const ost = o.dn > 0 ? 3 : o.punchT > 0 ? 4 : 2;
      cops.push([cid, r2(c.x), r2(c.z), r3(c.a), r2(c.v || 0), r2(c.steerAngle || 0), c.mode > 0 ? 1 : 0, 1, r2(o.x), r2(o.z), r3(o.m ? o.m.rotation.y : 0), ost, r2(o.ph || 0), gFlag]);
    } else {
      cops.push([cid, r2(c.x), r2(c.z), r3(c.a), r2(c.v || 0), r2(c.steerAngle || 0), c.mode > 0 ? 1 : 0, 0, gFlag]);
    }
  }

  /* 6. Oficiales sueltos */
  const loose = [];
  for (let i = 0; i < looseOfficers.length; i++) {
    const o = looseOfficers[i];
    if (!o) continue;
    const ost = o.dn > 0 ? 3 : o.punchT > 0 ? 4 : 2;
    loose.push([r2(o.x), r2(o.z), r3(o.m ? o.m.rotation.y : 0), ost, r2(o.ph || 0)]);
  }

  return { n: npcs, v: vehs, t: turros, ct: cats, cp: cops, lo: loose };
}

function sendWorldSync() {
  if (!isMultiplayerActive() || !isWorldAuthority()) return;
  const ws = captureWorldSync();
  if (MP.mode === 'host' && _serverCore) {
    _serverCore.emitLocalHostEvent({ t: 'world_sync', ws });
  } else if (_clientConn && _clientConn.open) {
    try { _clientConn.send({ t: 'world_sync', ws }); } catch (_) {}
  }
}

function applyWorldSync(ws, snap = false) {
  if (!ws || typeof ws !== 'object') return;

  if (Array.isArray(ws.n)) {
    const seen = new Set();
    for (let i = 0; i < ws.n.length; i++) {
      const row = ws.n[i];
      if (!row || !row[0]) continue;
      const id = row[0];
      seen.add(id);
      _netNpcs.set(id, {
        x: +row[1] || 0,
        z: +row[2] || 0,
        a: +row[3] || 0,
        st: row[4] | 0,
        y: +row[5] || 0,
        ph: +row[6] || 0,
        flags: row[7] | 0
      });
    }
    for (const k of Array.from(_netNpcs.keys())) {
      if (!seen.has(k)) _netNpcs.delete(k);
    }
  }

  if (Array.isArray(ws.v)) {
    const seenV = new Set();
    for (let i = 0; i < ws.v.length; i++) {
      const row = ws.v[i];
      if (!row || !row[0]) continue;
      const wid = row[0];
      seenV.add(wid);
      _netVehs.set(wid, {
        type: row[1] || 'car',
        x: +row[2] || 0,
        z: +row[3] || 0,
        y: +row[4] || 0,
        a: +row[5] || 0,
        v: +row[6] || 0,
        sa: +row[7] || 0,
        r: +row[8] || 0,
        fl: row[9] | 0
      });
    }
    for (const k of Array.from(_netVehs.keys())) {
      if (!seenV.has(k)) _netVehs.delete(k);
    }
  }

  if (Array.isArray(ws.t)) {
    for (let i = 0; i < ws.t.length; i++) {
      const row = ws.t[i];
      if (!row || !row[0]) continue;
      _netTurros.set(row[0], {
        x: +row[1] || 0,
        z: +row[2] || 0,
        a: +row[3] || 0,
        st: row[4] | 0,
        ph: +row[5] || 0
      });
    }
  }

  if (Array.isArray(ws.ct)) {
    for (let i = 0; i < ws.ct.length; i++) {
      const row = ws.ct[i];
      if (!row) continue;
      _netCats.set('cat' + i, { x: +row[0] || 0, z: +row[1] || 0, a: +row[2] || 0 });
    }
  }

  if (Array.isArray(ws.cp)) {
    const alive = new Set();
    for (let i = 0; i < ws.cp.length; i++) {
      const row = ws.cp[i];
      if (!row || !row[0]) continue;
      const cid = row[0];
      alive.add(cid);
      let sc = _syncedCops.get(cid);
      const isGuardiaRow = row[7] ? !!(row[13] | 0) : !!(row[8] | 0);
      if (!sc) {
        const pm = markNoPerfCull(isGuardiaRow ? guardiaPatrol() : patrol());
        pm.rotation.order = 'YXZ';
        sc = {
          id: cid, m: pm, ofM: null, isGuardia: isGuardiaRow,
          x: +row[1] || 0, z: +row[2] || 0, a: +row[3] || 0, v: +row[4] || 0, sa: +row[5] || 0, sr: row[6] | 0,
          tx: +row[1] || 0, tz: +row[2] || 0, ta: +row[3] || 0, tv: +row[4] || 0, tsa: +row[5] || 0,
          hOf: row[7] | 0,
          ox: +row[8] || 0, oz: +row[9] || 0, oa: +row[10] || 0, ost: row[11] | 0, oph: +row[12] || 0,
          tox: +row[8] || 0, toz: +row[9] || 0, toa: +row[10] || 0,
          fl: 0
        };
        _syncedCops.set(cid, sc);
      } else {
        sc.tx = +row[1] || 0;
        sc.tz = +row[2] || 0;
        sc.ta = +row[3] || 0;
        sc.tv = +row[4] || 0;
        sc.tsa = +row[5] || 0;
        sc.sr = row[6] | 0;
        sc.hOf = row[7] | 0;
        if (sc.hOf) {
          sc.tox = +row[8] || 0;
          sc.toz = +row[9] || 0;
          sc.toa = +row[10] || 0;
          sc.ost = row[11] | 0;
          sc.oph = +row[12] || 0;
        }
        if (snap) {
          sc.x = sc.tx; sc.z = sc.tz; sc.a = sc.ta;
          if (sc.hOf) { sc.ox = sc.tox; sc.oz = sc.toz; sc.oa = sc.toa; }
        }
      }
    }
    for (const [cid, sc] of Array.from(_syncedCops.entries())) {
      if (!alive.has(cid)) {
        if (sc.m) {
          disposeMeshSafe(sc.m);
          sc.m = null;
        }
        if (sc.ofM) {
          disposeMeshSafe(sc.ofM);
          sc.ofM = null;
        }
        _syncedCops.delete(cid);
      }
    }
  }

  if (Array.isArray(ws.lo)) {
    const nowLoMs = performance.now();
    while (_syncedLooseOff.length < ws.lo.length) {
      const gm = markNoPerfCull(person(0x1a237e, 0x111111, 0xe0ac69, WORLD_ROOT, { style: 'jacket', hat: 'cop', hair: 3 }));
      _syncedLooseOff.push({ m: gm, x: 0, z: 0, a: 0, tx: 0, tz: 0, ta: 0, st: 2, ph: 0, init: false, inactiveSince: 0 });
    }
    for (let i = _syncedLooseOff.length - 1; i >= 0; i--) {
      const o = _syncedLooseOff[i];
      if (i < ws.lo.length) {
        const row = ws.lo[i];
        o.tx = +row[0] || 0;
        o.tz = +row[1] || 0;
        o.ta = +row[2] || 0;
        o.st = row[3] | 0;
        o.ph = +row[4] || 0;
        o.active = true;
        o.inactiveSince = 0;
        if (!o.init || snap) { o.x = o.tx; o.z = o.tz; o.a = o.ta; o.init = true; }
      } else {
        o.active = false;
        if (!o.inactiveSince) o.inactiveSince = nowLoMs;
        if (nowLoMs - o.inactiveSince >= MP_ORPHAN_GRACE_MS) {
          if (o.m) {
            disposeMeshSafe(o.m);
            o.m = null;
          }
          _syncedLooseOff.splice(i, 1);
        }
      }
    }
  }

  if (snap) stepSyncedWorld(0.016, true);
}

function syncHiddenLocalVehiclesFromRemotes() {
  const { world, P } = GameState;
  const taken = new Map(); // wid -> { id, vt }
  for (const rp of _remotes.values()) {
    if (!rp.hasState || !rp.vehTarget || !rp.vehTarget.wid) continue;
    taken.set(rp.vehTarget.wid, { id: rp.id, vt: rp.vehTarget });
  }
  for (let i = 0; i < world.vehs.length; i++) {
    const w = world.vehs[i];
    if (!w || !w._netId || w === P.veh) continue;
    const holder = taken.get(w._netId);
    if (holder) {
      w._mpHiddenBy = holder.id;
      w.x = +holder.vt.x || w.x;
      w.z = +holder.vt.z || w.z;
      w.y = +holder.vt.y || onSlab(w.x, w.z);
      w.a = +holder.vt.a || w.a;
      w.v = 0; w.vx = 0; w.vz = 0;
      if (w.m && w.m.visible) w.m.visible = false;
    } else if (w._mpHiddenBy && w._mpHiddenBy !== '__srv_omit') {
      w._mpHiddenBy = null;
      w._placed = false;
      if (w.m) {
        w.m.position.set(w.x, w.y != null ? w.y : onSlab(w.x, w.z), w.z);
        w.m.rotation.set(0, w.a || 0, 0);
        w.m.visible = true;
      }
    }
  }
}

function stepSyncedWorld(dt, snap = false) {
  if (isWorldAuthority()) return;
  const { G, P, world, runtime } = GameState;
  const out2 = G.inside < 0;
  const nowMs = performance.now();
  const k = snap ? 1 : (1 - Math.exp(-10 * Math.min(dt, 0.05)));
  const kA = snap ? 1 : (1 - Math.exp(-12 * Math.min(dt, 0.05)));

  /* 1. NPCs */
  if (_netNpcs.size > 0) {
    const byId = new Map();
    for (let i = 0; i < world.npcs.length; i++) {
      const n = world.npcs[i];
      if (n && n._netId) byId.set(n._netId, n);
    }

    /* Crear peatones faltantes que existen en el servidor */
    for (const [id, ns] of _netNpcs.entries()) {
      if (byId.has(id) || !id.startsWith('ped')) continue;
      const nm = markNoPerfCull(person(0x1e88e5, 0x263238, 0xd9a066, WORLD_ROOT, { style: 'casual' }));
      const nn = {
        m: nm, x: ns.x, z: ns.z, ax: 0, dir: 1, ph: ns.ph || 0,
        dn: 0, vx: 0, vz: 0, _netId: id, _netPed: true, _mpSpawned: true, _mpMissingSince: 0
      };
      world.npcs.push(nn);
      byId.set(id, nn);
    }

    for (const [id, n] of byId.entries()) {
      if (runtime.companion === n || (runtime.dap && runtime.dap.npc === n)) continue;
      const ns = _netNpcs.get(id);
      if (!ns) {
        if (n._netPed) {
          if (n._mpSpawned) {
            if (!n._mpMissingSince) n._mpMissingSince = nowMs;
            if (nowMs - n._mpMissingSince >= MP_ORPHAN_GRACE_MS) {
              if (n.m) {
                disposeMeshSafe(n.m);
                n.m = null;
              }
              if (n.lb) {
                disposeMeshSafe(n.lb);
                n.lb = null;
              }
              const idx = world.npcs.indexOf(n);
              if (idx >= 0) world.npcs.splice(idx, 1);
              continue;
            }
          }
          n._mpOmitted = true;
          if (n.m) n.m.visible = false;
        }
        continue;
      }
      n._mpOmitted = false;
      n._mpMissingSince = 0;
      const wasTh = !!n.th;
      n.th = (ns.flags & 1) ? 1 : 0;
      n.arr = (ns.flags & 2) ? 1 : 0;
      n.dead = (ns.flags & 4) ? 1 : 0;
      const isVisSrv = !!(ns.flags & 8);
      if (n._netPed && wasTh !== !!n.th) {
        if (n.th) setShirtColor(n.m, 0x111111);
        else resetShirtColor(n.m);
      }

      const dSq = (ns.x - n.x) ** 2 + (ns.z - n.z) ** 2;
      if (snap || dSq > 400) {
        n.x = ns.x; n.z = ns.z;
        if (n.m) n.m.rotation.y = ns.a;
      } else {
        n.x += (ns.x - n.x) * k;
        n.z += (ns.z - n.z) * k;
        if (n.m) n.m.rotation.y = lerpAngle(n.m.rotation.y, ns.a, kA);
      }
      const gy = ns.st === 6 ? ns.y : onSlab(n.x, n.z);
      const distP = Math.hypot(n.x - P.x, n.z - P.z);
      const show = out2 && isVisSrv && !(n.arr > 0) && !(n._mansionBoss && n.dead && GameState.mansion.hasDoorKey) && distP < 130;
      if (n.m) {
        n.m.visible = show;
        n.m.position.set(n.x, gy, n.z);
        n.m.rotation.x = 0;
        if (show) {
          if (ns.st === 6) {
            animateHumanoid(n.m, 'sit_car', { steer: 0 }, dt);
          } else if (ns.st === 3) {
            n.dn = 0.5;
            n.m.rotation.x = -Math.PI * 0.48;
          } else if (ns.st === 2) {
            n.dn = 0;
            n.ph = (n.ph || 0) + dt * 9.5;
            _wsAnimRun.ph = n.ph;
            animateHumanoid(n.m, 'run', _wsAnimRun, dt);
          } else if (ns.st === 1) {
            n.dn = 0;
            n.ph = (n.ph || 0) + dt * 5.6;
            _wsAnimWalk.ph = n.ph;
            animateHumanoid(n.m, 'walk', _wsAnimWalk, dt);
          } else if (ns.st === 4) {
            n.dn = 0;
            _wsAnimPunch.u = 0.4;
            animateHumanoid(n.m, 'punch', _wsAnimPunch, dt);
          } else {
            n.dn = 0;
            animateHumanoid(n.m, 'idle', _wsAnimIdle, dt);
          }
        }
      }
      if (n.lb) {
        n.lb.position.set(n.x, gy + (n._mansionBoss ? 3.0 : 2.4) * PERSON_SCALE, n.z);
        n.lb.visible = show && distP < 55;
      }
    }
  }

  /* 2. Vehículos (parked + npcPeugeot + npcBmx + motos turros + aleatorios) */
  if (_netVehs.size > 0) {
    const vehById = new Map();
    for (let i = 0; i < world.vehs.length; i++) {
      const w = world.vehs[i];
      if (w && w._netId) vehById.set(w._netId, w);
    }

    /* Sincronizar vehículos existentes y reemplazar/crear aleatorios si difieren del servidor */
    for (const [wid, nv] of _netVehs.entries()) {
      let w = vehById.get(wid);
      if (w && w._netRandom && w._netType && w._netType !== nv.type) {
        if (w !== P.veh) {
          if (w.m) {
            disposeMeshSafe(w.m);
            w.m = null;
          }
          const idx = world.vehs.indexOf(w);
          if (idx >= 0) world.vehs.splice(idx, 1);
          vehById.delete(wid);
          w = null;
        }
      }
      if (!w && (wid.startsWith('rv') || wid.startsWith('tm'))) {
        const created = nv.type === 'sport_car'
          ? spawnVeh('car', nv.x, nv.z, nv.a, { sport: true })
          : spawnVeh(nv.type || 'car', nv.x, nv.z, nv.a);
        if (created) {
          markNoPerfCull(created.m);
          created._netId = wid;
          created._netRandom = true;
          created._netType = nv.type || 'car';
          created._mpSpawned = true;
          created._mpMissingSince = 0;
          w = created;
          vehById.set(wid, w);
        }
      }
      if (!w || w === P.veh) continue;
      w._mpMissingSince = 0;
      if (w._mpHiddenBy === '__srv_omit') {
        w._mpHiddenBy = null;
        if (w.m) w.m.visible = true;
      }
      if (w._mpHiddenBy) continue;

      const dSq = (nv.x - w.x) ** 2 + (nv.z - w.z) ** 2;
      if (snap || dSq > 900) {
        w.x = nv.x; w.z = nv.z; w.y = nv.y; w.a = nv.a;
      } else {
        w.x += (nv.x - w.x) * k;
        w.z += (nv.z - w.z) * k;
        w.y = (w.y != null ? w.y : onSlab(w.x, w.z)) + (nv.y - (w.y != null ? w.y : onSlab(w.x, w.z))) * k;
        w.a = lerpAngle(w.a, nv.a, kA);
      }
      w.v = nv.v || 0;
      w.vx = Math.sin(w.a) * w.v;
      w.vz = Math.cos(w.a) * w.v;
      w.steerAngle = nv.sa || 0;
      w.roll = nv.r || 0;
      w._placed = false;

      if (w._exFlame && w._exFlame.grp) {
        w._exFlame.grp.visible = !!(nv.fl);
      }
      if (wid === 'npc_bmx' && w.driverMesh && w.m && w.m.visible) {
        animateHumanoid(w.driverMesh, 'sit_moto', { steer: w.steerAngle || 0 }, dt);
      }
    }

    /* Ocultar vehículos aleatorios locales que no existen en el servidor y limpiar huérfanos creados por MP */
    for (let i = world.vehs.length - 1; i >= 0; i--) {
      const w = world.vehs[i];
      if (!w || !w._netRandom || w === P.veh) continue;
      if (_netVehs.has(w._netId)) {
        w._mpMissingSince = 0;
        continue;
      }
      if (w._mpHiddenBy && w._mpHiddenBy !== '__srv_omit') {
        w._mpMissingSince = 0;
        continue;
      }
      if (w._mpSpawned) {
        if (!w._mpMissingSince) w._mpMissingSince = nowMs;
        if (nowMs - w._mpMissingSince >= MP_ORPHAN_GRACE_MS) {
          if (w.m) {
            disposeMeshSafe(w.m);
            w.m = null;
          }
          world.vehs.splice(i, 1);
          continue;
        }
      }
      if (!w._mpHiddenBy) {
        w._mpHiddenBy = '__srv_omit';
        if (w.m) w.m.visible = false;
      }
    }
  }

  /* 3. Turros */
  if (_netTurros.size > 0) {
    for (let i = 0; i < world.TUR.length; i++) {
      const tr = world.TUR[i];
      let sumX = 0, sumZ = 0, cnt = 0;
      for (let j = 0; j < tr.ps.length; j++) {
        const g = tr.ps[j];
        if (!g || !g._netId) continue;
        const ts = _netTurros.get(g._netId);
        if (!ts) continue;
        const dSq = (ts.x - g.position.x) ** 2 + (ts.z - g.position.z) ** 2;
        if (snap || dSq > 400) {
          g.position.x = ts.x; g.position.z = ts.z; g.rotation.y = ts.a;
        } else {
          g.position.x += (ts.x - g.position.x) * k;
          g.position.z += (ts.z - g.position.z) * k;
          g.rotation.y = lerpAngle(g.rotation.y, ts.a, kA);
        }
        const gy = onSlab(g.position.x, g.position.z);
        g.position.y = gy;
        const distP = Math.hypot(g.position.x - P.x, g.position.z - P.z);
        g.visible = out2 && distP < 105;
        if (g.visible) {
          if (ts.st === 3) {
            g.dn = 0.5;
            g.rotation.x = -Math.PI * 0.48;
          } else {
            g.dn = 0;
            g.rotation.x = 0;
            if (ts.st === 2) {
              g.wp = (g.wp || 0) + dt * 10.2;
              _wsAnimRun.ph = g.wp;
              animateHumanoid(g, 'run', _wsAnimRun, dt);
            } else if (ts.st === 4) {
              _wsAnimPunch.u = 0.4;
              animateHumanoid(g, 'punch', _wsAnimPunch, dt);
            } else {
              animateHumanoid(g, 'idle', _wsAnimIdle, dt);
            }
          }
        }
        sumX += g.position.x; sumZ += g.position.z; cnt++;
      }
      if (cnt > 0) { tr.x = sumX / cnt; tr.z = sumZ / cnt; }
    }
  }

  /* 4. Gatos */
  if (_netCats.size > 0) {
    for (let i = 0; i < world.CATS.length; i++) {
      const c = world.CATS[i];
      if (!c) continue;
      const cs = _netCats.get('cat' + i);
      if (!cs) continue;
      const dSq = (cs.x - c.x) ** 2 + (cs.z - c.z) ** 2;
      if (snap || dSq > 400) {
        c.x = cs.x; c.z = cs.z; c.a = cs.a;
      } else {
        c.x += (cs.x - c.x) * k;
        c.z += (cs.z - c.z) * k;
        c.a = lerpAngle(c.a, cs.a, kA);
      }
      const distP = Math.hypot(c.x - P.x, c.z - P.z);
      const vis = out2 && distP < 85;
      if (c.g) {
        c.g.visible = vis;
        if (vis) {
          c.g.position.set(c.x, onSlab(c.x, c.z), c.z);
          c.g.rotation.y = c.a;
        }
      }
    }
  }

  /* 5. Patrullas policiales sincronizadas + oficiales */
  for (const sc of _syncedCops.values()) {
    const dSq = (sc.tx - sc.x) ** 2 + (sc.tz - sc.z) ** 2;
    if (snap || dSq > 900) {
      sc.x = sc.tx; sc.z = sc.tz; sc.a = sc.ta;
    } else {
      sc.x += (sc.tx - sc.x) * k;
      sc.z += (sc.tz - sc.z) * k;
      sc.a = lerpAngle(sc.a, sc.ta, kA);
    }
    sc.v = sc.tv;
    sc.sa = sc.tsa;
    const cy = onSlab(sc.x, sc.z);
    if (sc.m) {
      const distP = Math.hypot(sc.x - P.x, sc.z - P.z);
      sc.m.visible = out2 && distP < 165;
      sc.m.position.set(sc.x, cy, sc.z);
      sc.m.rotation.set(0, sc.a, 0);
      if (sc.sr) {
        sc.fl = (sc.fl || 0) + dt * 10;
        const phase = ((sc.fl | 0) & 1) === 0 ? 1 : 0;
        setPatrolSiren(sc.m, true, phase);
      } else {
        setPatrolSiren(sc.m, false, 0);
      }
      try { updateVehicleWheels({ m: sc.m, x: sc.x, z: sc.z, a: sc.a, v: sc.v, steerAngle: sc.sa, type: 'patrol' }, dt, distP < 42, false); } catch (_) {}
    }
    if (sc.hOf) {
      if (!sc.ofM) sc.ofM = markNoPerfCull(person(0x1a237e, 0x111111, 0xe0ac69, WORLD_ROOT, { style: 'jacket', hat: 'cop', hair: 3 }));
      sc.ox += (sc.tox - sc.ox) * k;
      sc.oz += (sc.toz - sc.oz) * k;
      sc.oa = lerpAngle(sc.oa, sc.toa, kA);
      sc.ofM.visible = out2;
      sc.ofM.position.set(sc.ox, onSlab(sc.ox, sc.oz), sc.oz);
      sc.ofM.rotation.set(sc.ost === 3 ? -Math.PI * 0.48 : 0, sc.oa, 0);
      if (sc.ost === 2) { _wsAnimRun.ph = sc.oph; animateHumanoid(sc.ofM, 'run', _wsAnimRun, dt); }
      else if (sc.ost === 4) { _wsAnimPunch.u = 0.4; animateHumanoid(sc.ofM, 'punch', _wsAnimPunch, dt); }
    } else if (sc.ofM) {
      sc.ofM.visible = false;
    }
  }

  /* 6. Oficiales sueltos sincronizados */
  for (let i = 0; i < _syncedLooseOff.length; i++) {
    const o = _syncedLooseOff[i];
    if (!o.m) continue;
    if (!o.active || !out2) { o.m.visible = false; continue; }
    o.x += (o.tx - o.x) * k;
    o.z += (o.tz - o.z) * k;
    o.a = lerpAngle(o.a, o.ta, kA);
    o.m.visible = true;
    o.m.position.set(o.x, onSlab(o.x, o.z), o.z);
    o.m.rotation.set(o.st === 3 ? -Math.PI * 0.48 : 0, o.a, 0);
    if (o.st === 2) { _wsAnimRun.ph = o.ph; animateHumanoid(o.m, 'run', _wsAnimRun, dt); }
    else if (o.st === 4) { _wsAnimPunch.u = 0.4; animateHumanoid(o.m, 'punch', _wsAnimPunch, dt); }
  }
}

/* ---------- Pasajero Local (subir/bajar como NPC único en el vehículo de otro jugador) ---------- */
function saveLastVehSnapshot(p, v) {
  if (!v) return;
  p.lastVehX = v.x || 0;
  p.lastVehY = v.y != null ? v.y : onSlab(v.x || 0, v.z || 0);
  p.lastVehZ = v.z || 0;
  p.lastVehA = v.a || 0;
  p.lastVehVx = v.vx || 0;
  p.lastVehVz = v.vz || 0;
  p.lastVehPitch = v.pitch || 0;
  p.lastVehRoll = v.roll || 0;
  if (v.key) p.vehKey = v.key;
}

function cleanupDetachedPassengerVeh(p) {
  if (p && p.detached && p.veh) {
    disposeVehicleObj(p.veh);
    p.veh = null;
    p.detached = false;
  }
}

function attachDetachedExitVeh(p) {
  if (p.detached) return p.veh;
  const ghost = createRemoteVehicleMesh(p.vehKey || 'car');
  ghost.x = p.lastVehX || GameState.P.x;
  ghost.z = p.lastVehZ || GameState.P.z;
  ghost.y = p.lastVehY != null ? p.lastVehY : onSlab(ghost.x, ghost.z);
  ghost.a = p.lastVehA || 0;
  ghost.pitch = p.lastVehPitch || 0;
  ghost.roll = p.lastVehRoll || 0;
  ghost.m.position.set(ghost.x, ghost.y, ghost.z);
  ghost.m.rotation.set(ghost.pitch, ghost.a, ghost.roll);
  ghost.m.visible = true;
  p.veh = ghost;
  p.detached = true;
  return ghost;
}

function popLocalPassengerOut(safeSpot = true, msg = '') {
  const { G, P, runtime } = GameState;
  const p = P.passenger;
  if (!p) return;
  const pm = runtime.pm;
  const v = p.veh;
  const baseV = v || {
    x: p.lastVehX || P.x,
    y: p.lastVehY != null ? p.lastVehY : P.y,
    z: p.lastVehZ || P.z,
    a: p.lastVehA || P.a,
    type: p.vehKey || 'car',
    bike: p.vehKey === 'bike' ? 1 : 0
  };
  let ex = P.x, ez = P.z, ey = P.y, ea = baseV.a || 0;
  if (safeSpot) {
    const geo = getPassengerSeatGeo(baseV, p.seatIdx || 1);
    _passProbe.x = geo.doorWorldX;
    _passProbe.z = geo.doorWorldZ;
    hit(_passProbe, 0.45);
    const LIM = G.lim || 190;
    ex = cl(_passProbe.x, -LIM, LIM);
    ez = cl(_passProbe.z, -LIM, LIM);
    ey = G.inside >= 0 ? (P.y || 0) : onSlab(ex, ez);
    ea = Math.atan2(ex - baseV.x, ez - baseV.z);
  }
  if (!p.isMoto && !p.detached && v && p.driverId) {
    notifyVehicleDoor(p.driverId, p.doorSide, false);
  }
  cleanupDetachedPassengerVeh(p);
  P.passenger = null;
  P.x = ex;
  P.y = ey;
  P.z = ez;
  P.a = ea;
  P.vx = 0;
  P.vz = 0;
  P.vy = 0;
  if (pm) {
    pm.position.set(P.x, P.y, P.z);
    pm.rotation.set(0, P.a, 0);
    pm.scale.setScalar(pm.rig?.baseScale || PERSON_SCALE);
    pm.visible = true;
  }
  if (msg) _deps.say(msg);
}

export function cancelLocalPassengerImmediate(safeSpot = false) {
  if (!GameState.P.passenger) return;
  popLocalPassengerOut(safeSpot, '');
}

export function cancelLocalPassengerBoarding() {
  const { P, runtime } = GameState;
  const p = P.passenger;
  if (!p) return;
  if (p.phase !== 'walkDoor' && p.phase !== 'openDoor') return;
  if (p.phase === 'openDoor' && !p.isMoto && p.veh) {
    notifyVehicleDoor(p.driverId, p.doorSide, false);
  }
  cleanupDetachedPassengerVeh(p);
  P.passenger = null;
  P.vx = 0;
  P.vz = 0;
  if (runtime.pm) {
    runtime.pm.scale.setScalar(runtime.pm.rig?.baseScale || PERSON_SCALE);
    runtime.pm.rotation.x = 0;
    runtime.pm.rotation.z = 0;
  }
}

export function startPassengerBoarding(driverId, preferredSeatIdx = 0) {
  const { G, P, SH, SEAT, input, runtime } = GameState;
  if (!isMultiplayerActive()) return false;
  if (P.veh || P.passenger || P.enteringVeh || P.exitingVeh || G.inside >= 0 || G.paused || G.busy || SH.open || SEAT.on || runtime.dap) return false;
  if (P.ragdollT > 0 || (runtime.pm && RagdollSystem.isActive(runtime.pm))) return false;

  const driverRp = _remotes.get(driverId);
  if (!driverRp || !driverRp.vehObj || driverRp.inside !== G.inside) {
    _deps.say('Ese vehículo ya no está disponible.');
    return false;
  }
  const rv = driverRp.vehObj;
  let seatIdx = preferredSeatIdx | 0;
  const used = getOccupiedPassengerSeats(driverId, true);
  if (!seatIdx || used.has(seatIdx) || seatIdx > getMaxPassengerSeats(rv)) {
    seatIdx = getFreePassengerSeat(driverId, rv, true);
  }
  if (!seatIdx) {
    _deps.say('🚫 No hay asientos libres en el vehículo de ' + driverRp.nick);
    return false;
  }

  const geo = getPassengerSeatGeo(rv, seatIdx);
  P.doorAction = null;
  P.pc = 0;
  P._meleePending = false;
  P._meleePrevValid = false;
  input.firing = 0;
  input.aiming = 0;

  /* Si el jugador está del lado opuesto al asiento del pasajero, rodear por delante o detrás */
  const cs = Math.cos(rv.a || 0);
  const sn_ = Math.sin(rv.a || 0);
  const localX = (P.x - rv.x) * cs - (P.z - rv.z) * sn_;
  const localZ = (P.x - rv.x) * sn_ + (P.z - rv.z) * cs;
  const waypoints = [];
  if (localX * geo.doorLx < -0.25) {
    const clearZ = (rv.type === 'bus' ? 5.1 : rv.r) + 0.75;
    const endZ = localZ >= 0 ? clearZ : -clearZ;
    waypoints.push({ lx: geo.doorLx * 0.65, lz: endZ });
  }
  waypoints.push({ lx: geo.doorLx, lz: geo.doorLz });

  P.passenger = {
    driverId,
    driverNick: driverRp.nick,
    seatIdx,
    veh: rv,
    vehKey: rv.key || rv.type || 'car',
    isMoto: geo.isMoto,
    doorSide: geo.doorSide,
    armSide: geo.armSide,
    phase: 'walkDoor',
    stageT: 0,
    stuckT: 0,
    wpIdx: 0,
    waypoints,
    startX: P.x, startY: P.y, startZ: P.z, startA: P.a,
    startPitch: 0, startRoll: 0, startScale: 1,
    endX: P.x, endY: P.y, endZ: P.z, endA: P.a,
    detached: false,
    lastVehX: rv.x, lastVehY: rv.y, lastVehZ: rv.z, lastVehA: rv.a,
    lastVehVx: rv.vx || 0, lastVehVz: rv.vz || 0,
    lastVehPitch: rv.pitch || 0, lastVehRoll: rv.roll || 0
  };
  return true;
}

export function exitLocalPassenger() {
  const { G, P, runtime } = GameState;
  const p = P.passenger;
  if (!p || p.phase !== 'seated') return false;

  const driverRp = _remotes.get(p.driverId);
  const liveVeh = (driverRp && driverRp.vehObj && driverRp.inside === G.inside) ? driverRp.vehObj : null;
  if (liveVeh) saveLastVehSnapshot(p, liveVeh);
  const v = liveVeh || p.veh;
  const spd = Math.hypot(p.lastVehVx || 0, p.lastVehVz || 0);

  if (!v || spd > 13) {
    const ejectVx = p.lastVehVx || 0;
    const ejectVz = p.lastVehVz || 0;
    popLocalPassengerOut(true, '');
    if (spd > 13) {
      GameState.hooks?.ragdollPlayer?.(ejectVx * 0.72, 2.8, ejectVz * 0.72, 'chest', 1.3);
    }
    return true;
  }

  const geo = getPassengerSeatGeo(v, p.seatIdx);
  if (p.isMoto) {
    _passProbe.x = geo.doorWorldX;
    _passProbe.z = geo.doorWorldZ;
    hit(_passProbe, 0.42);
    const LIM = G.lim || 190;
    p.phase = 'exit';
    p.stageT = 0;
    p.startX = geo.seatWorldX;
    p.startY = geo.seatWorldY;
    p.startZ = geo.seatWorldZ;
    p.startA = geo.seatYaw;
    p.startPitch = geo.seatPitch;
    p.startRoll = geo.seatRoll;
    p.startScale = geo.spec.baseScale;
    p.endX = cl(_passProbe.x, -LIM, LIM);
    p.endZ = cl(_passProbe.z, -LIM, LIM);
    p.endY = onSlab(p.endX, p.endZ);
    p.endA = Math.atan2(p.endX - v.x, p.endZ - v.z);
    if (runtime.pm) {
      runtime.pm.position.set(p.startX, p.startY, p.startZ);
      runtime.pm.visible = !GameState.input.fp;
    }
  } else {
    p.phase = 'exitOpenDoor';
    p.stageT = 0;
    p.doorSide = geo.doorSide;
    p.armSide = geo.armSide;
    if (!p.detached) notifyVehicleDoor(p.driverId, geo.doorSide, true);
  }
  return true;
}

function teleportLocalPassengerToSeat(p, v) {
  const { P, runtime } = GameState;
  const geo = getPassengerSeatGeo(v, p.seatIdx);
  p.phase = 'seated';
  p.stageT = 0;
  p.veh = v;
  saveLastVehSnapshot(p, v);
  P.x = geo.seatWorldX;
  P.y = geo.seatWorldY;
  P.z = geo.seatWorldZ;
  P.a = geo.seatYaw;
  P.vx = v.vx || 0;
  P.vz = v.vz || 0;
  P.vy = 0;
  if (runtime.pm) {
    runtime.pm.position.set(P.x, P.y, P.z);
    runtime.pm.rotation.order = 'YXZ';
    runtime.pm.rotation.set(geo.seatPitch, geo.seatYaw, geo.seatRoll);
    runtime.pm.scale.setScalar(geo.spec.baseScale * PERSON_SCALE);
  }
  if (!p.isMoto && !p.detached) {
    notifyVehicleDoor(p.driverId, p.doorSide, false);
  }
}

export function stepLocalPassenger(dt, ix = 0, iy = 0) {
  const { G, P, SH, runtime } = GameState;
  const p = P.passenger;
  if (!p) return;
  const pm = runtime.pm;
  const LIM = G.lim || 190;

  if (G.inside >= 0 || SH.open) {
    popLocalPassengerOut(true, '');
    return;
  }

  /* Avanzar el vehículo del conductor primero en este frame (cero lag de cámara/asiento) */
  const driverRp = _remotes.get(p.driverId);
  let liveVeh = null;
  if (driverRp && driverRp.hasState && driverRp.inside === G.inside && driverRp.vehTarget && driverRp.vehTarget.t) {
    liveVeh = stepRemoteVehicleMesh(driverRp, dt);
    if (liveVeh) {
      p.veh = liveVeh;
      saveLastVehSnapshot(p, liveVeh);
    }
  }

  /* Durante salida con vehículo fantasma separado (el conductor ya se bajó) */
  if (p.detached && p.veh) {
  }

  /* Si el conductor salió, se desconectó o entró a un interior */
  if (!liveVeh && !p.detached) {
    if (p.phase === 'walkDoor' || p.phase === 'openDoor' || p.phase === 'board') {
      cancelLocalPassengerBoarding();
      _deps.say('🚗 El vehículo se fue');
      return;
    }
    if (!driverRp || p.isMoto) {
      popLocalPassengerOut(true, !driverRp ? '🚗 El conductor salió del servidor' : '');
      return;
    }
    /* Auto cerrado detenido: crear copia fantasma un instante para bajar abriendo la puerta */
    const ghost = attachDetachedExitVeh(p);
    if (p.phase === 'seated') {
      const geo = getPassengerSeatGeo(ghost, p.seatIdx);
      p.phase = 'exitOpenDoor';
      p.stageT = 0;
      p.doorSide = geo.doorSide;
      p.armSide = geo.armSide;
    }
  }

  const v = p.detached ? p.veh : liveVeh;
  if (!v) {
    popLocalPassengerOut(true, '');
    return;
  }

  /* Si el asiento quedó ocupado por otro mientras caminábamos hacia la puerta, pasar al siguiente libre */
  if (p.phase === 'walkDoor' || p.phase === 'openDoor') {
    const used = getOccupiedPassengerSeats(p.driverId, true);
    if (used.has(p.seatIdx)) {
      const nextSeat = getFreePassengerSeat(p.driverId, v, true);
      if (!nextSeat) {
        cancelLocalPassengerBoarding();
        _deps.say('🚫 Se ocupó el último asiento');
        return;
      }
      p.seatIdx = nextSeat;
      const ng = getPassengerSeatGeo(v, nextSeat);
      p.doorSide = ng.doorSide;
      p.armSide = ng.armSide;
      p.waypoints = [{ lx: ng.doorLx, lz: ng.doorLz }];
      p.wpIdx = 0;
    }
  }

  const geo = getPassengerSeatGeo(v, p.seatIdx);
  const vSpd = Math.hypot(v.vx || 0, v.vz || 0);

  if (p.phase === 'walkDoor') {
    if (Math.abs(ix) > 0.25 || Math.abs(iy) > 0.25) {
      cancelLocalPassengerBoarding();
      return;
    }
    const cs = Math.cos(v.a || 0);
    const sn_ = Math.sin(v.a || 0);
    const wp = p.waypoints[p.wpIdx] || { lx: geo.doorLx, lz: geo.doorLz };
    const tx = v.x + cs * wp.lx + sn_ * wp.lz;
    const tz = v.z - sn_ * wp.lx + cs * wp.lz;
    const dx = tx - P.x;
    const dz = tz - P.z;
    const dist = Math.hypot(dx, dz);
    const distDoor = Math.hypot(geo.doorWorldX - P.x, geo.doorWorldZ - P.z);

    if (distDoor > 16) {
      cancelLocalPassengerBoarding();
      _deps.say('🚗 El vehículo se alejó');
      return;
    }
    if ((vSpd > 7.5 && distDoor < 4.5) || p.stuckT > 3.2) {
      teleportLocalPassengerToSeat(p, v);
      return;
    }

    if (dist < (vSpd > 1.5 ? 1.15 : 0.45)) {
      p.wpIdx++;
      if (p.wpIdx >= p.waypoints.length) {
        p.stageT = 0;
        p.startX = P.x;
        p.startY = P.y;
        p.startZ = P.z;
        p.startA = P.a;
        if (geo.isMoto) {
          p.phase = 'board';
        } else {
          const dState = null;
          const alreadyOpen = dState && ((geo.doorSide === 'fr' ? dState.fr.open : dState.fl.open) > 0.6);
          if (!alreadyOpen) {
            notifyVehicleDoor(p.driverId, geo.doorSide, true);
          }
          p.phase = 'board';
        }
      }
      return;
    }

    const spd = distDoor > 5 ? 6.4 : 4.8;
    const stepD = Math.min(dist, spd * dt);
    const prevX = P.x, prevZ = P.z;
    P.x = cl(P.x + (dx / dist) * stepD, -LIM, LIM);
    P.z = cl(P.z + (dz / dist) * stepD, -LIM, LIM);
    hit(P, 0.42);
    P.y = onSlab(P.x, P.z);
    P.vx = 0; P.vz = 0; P.vy = 0;
    const tgtA = Math.atan2(dx, dz);
    P.a += angleDiff(tgtA, P.a) * (1 - Math.exp(-14 * dt));
    P.ph = (P.ph || 0) + dt * spd * 1.55;
    if (pm) {
      pm.position.set(P.x, P.y, P.z);
      pm.rotation.set(0, P.a, 0);
      pm.scale.setScalar(PERSON_SCALE);
      _passRunParams.ph = P.ph;
      _passRunParams.speed = spd;
      _passRunParams.lockArmR = false;
      animateHumanoid(pm, 'run', _passRunParams, dt);
    }
    if (Math.hypot(P.x - prevX, P.z - prevZ) < dt * 0.5) p.stuckT += dt;
    else p.stuckT = Math.max(0, p.stuckT - dt * 0.5);
    return;
  }

  if (p.phase === 'openDoor') {
    if (vSpd > 9.0) {
      teleportLocalPassengerToSeat(p, v);
      return;
    }
    p.stageT += dt;
    const faceA = Math.atan2(v.x - P.x, v.z - P.z);
    P.a += angleDiff(faceA, P.a) * (1 - Math.exp(-14 * dt));
    P.y = onSlab(P.x, P.z);
    P.vx = 0; P.vz = 0; P.vy = 0;
    if (pm) {
      pm.position.set(P.x, P.y, P.z);
      pm.rotation.set(0, P.a, 0);
    }
    if (p.stageT >= 0.36) {
      p.phase = 'board';
      p.stageT = 0;
      p.startX = P.x;
      p.startY = P.y;
      p.startZ = P.z;
      p.startA = P.a;
    }
    return;
  }

  if (p.phase === 'board') {
    p.stageT += dt;
    const dur = p.isMoto ? 0.30 : 0.40;
    const u = cl(p.stageT / dur, 0, 1);
    const k = es_(u);
    P.x = p.startX + (geo.seatWorldX - p.startX) * k;
    P.y = p.startY + (geo.seatWorldY - p.startY) * k + (p.isMoto ? Math.sin(u * Math.PI) * 0.25 : 0);
    P.z = p.startZ + (geo.seatWorldZ - p.startZ) * k;
    P.a = p.startA + angleDiff(geo.seatYaw, p.startA) * k;
    P.vx = v.vx || 0;
    P.vz = v.vz || 0;
    P.vy = 0;
    if (pm) {
      pm.position.set(P.x, P.y, P.z);
      pm.rotation.order = 'YXZ';
      pm.rotation.set(geo.seatPitch * k, P.a, geo.seatRoll * k);
      pm.scale.setScalar((1 + (geo.spec.baseScale - 1) * k) * PERSON_SCALE);
      if (p.isMoto) {
        animateHumanoid(pm, 'sit_moto', { steer: (v.steerAngle || 0) * 0.35 }, dt);
      } else {
        animateHumanoid(pm, 'clip', { clip: p.armSide === 'R' ? 'CarEnterR' : 'CarEnterL', t: u * 0.43 }, dt);
      }
    }
    if (u >= 1) {
      if (!p.isMoto) {
        notifyVehicleDoor(p.driverId, p.doorSide, false);
      }
      p.phase = 'seated';
      p.stageT = 0;
      _deps.say((p.isMoto ? '🏍️ Subiste atrás con ' : '🚗 Subiste de pasajero con ') + p.driverNick);
    }
    return;
  }

  if (p.phase === 'seated') {
    P.x = geo.seatWorldX;
    P.y = geo.seatWorldY;
    P.z = geo.seatWorldZ;
    P.a = geo.seatYaw;
    P.vx = v.vx || 0;
    P.vz = v.vz || 0;
    P.vy = 0;
    if (pm) {
      pm.position.set(P.x, P.y, P.z);
      pm.rotation.order = 'YXZ';
      pm.rotation.set(geo.seatPitch, geo.seatYaw, geo.seatRoll);
      pm.scale.setScalar(geo.spec.baseScale * PERSON_SCALE);
      animateHumanoid(pm, geo.isMoto ? 'sit_moto' : 'sit_car', { steer: geo.isMoto ? (v.steerAngle || 0) * 0.35 : 0 }, dt);
    }
    return;
  }

  if (p.phase === 'exitOpenDoor') {
    p.stageT += dt;
    P.x = geo.seatWorldX;
    P.y = geo.seatWorldY;
    P.z = geo.seatWorldZ;
    P.a = geo.seatYaw;
    P.vx = v.vx || 0;
    P.vz = v.vz || 0;
    P.vy = 0;
    if (pm) {
      pm.position.set(P.x, P.y, P.z);
      pm.rotation.order = 'YXZ';
      pm.rotation.set(geo.seatPitch, geo.seatYaw, geo.seatRoll);
      pm.scale.setScalar(geo.spec.baseScale * PERSON_SCALE);
      animateHumanoid(pm, 'sit_car', { steer: 0 }, dt);
    }
    if (p.stageT >= 0.30) {
      p.phase = 'exit';
      p.stageT = 0;
      p.startX = geo.seatWorldX;
      p.startY = geo.seatWorldY;
      p.startZ = geo.seatWorldZ;
      p.startA = geo.seatYaw;
      p.startPitch = geo.seatPitch;
      p.startRoll = geo.seatRoll;
      p.startScale = geo.spec.baseScale;
      _passProbe.x = geo.doorWorldX;
      _passProbe.z = geo.doorWorldZ;
      hit(_passProbe, 0.42);
      p.endX = cl(_passProbe.x, -LIM, LIM);
      p.endZ = cl(_passProbe.z, -LIM, LIM);
      p.endY = onSlab(p.endX, p.endZ);
      p.endA = Math.atan2(p.endX - v.x, p.endZ - v.z);
    }
    return;
  }

  if (p.phase === 'exit') {
    p.stageT += dt;
    const dur = p.isMoto ? 0.24 : 0.40;
    const u = cl(p.stageT / dur, 0, 1);
    const k = es_(u);
    P.x = p.startX + (p.endX - p.startX) * k;
    P.y = p.startY + (p.endY - p.startY) * k + Math.sin(u * Math.PI) * 0.11;
    P.z = p.startZ + (p.endZ - p.startZ) * k;
    P.a = p.startA + angleDiff(p.endA, p.startA) * k;
    P.vx = 0; P.vz = 0; P.vy = 0;
    if (pm) {
      pm.position.set(P.x, P.y, P.z);
      pm.rotation.order = 'YXZ';
      pm.rotation.set(p.startPitch * (1 - k), P.a, p.startRoll * (1 - k));
      pm.scale.setScalar((p.startScale + (1 - p.startScale) * k) * PERSON_SCALE);
      if (p.isMoto) {
        animateHumanoid(pm, u < 0.45 ? 'sit_moto' : 'walk', { ph: u * 3.2, speed: 4.0, steer: 0, lockArmR: false }, dt);
      } else {
        animateHumanoid(pm, 'clip', { clip: p.armSide === 'R' ? 'CarExitR' : 'CarExitL', t: u * 0.43 }, dt);
      }
    }
    if (u >= 1) {
      if (p.isMoto) {
        popLocalPassengerOut(false, '');
        return;
      }
      if (!p.detached) notifyVehicleDoor(p.driverId, p.doorSide, false);
      p.phase = 'closeDoor';
      p.stageT = 0;
      p.startA = P.a;
      p.endA = Math.atan2(v.x - p.endX, v.z - p.endZ);
    }
    return;
  }

  if (p.phase === 'closeDoor') {
    p.stageT += dt;
    const distFromVeh = Math.hypot(v.x - p.endX, v.z - p.endZ);
    P.x = p.endX;
    P.z = p.endZ;
    P.y = onSlab(P.x, P.z);
    P.vx = 0; P.vz = 0; P.vy = 0;
    P.a = p.startA + angleDiff(p.endA, p.startA) * (1 - Math.exp(-14 * dt));
    p.startA = P.a;
    if (pm) {
      pm.position.set(P.x, P.y, P.z);
      pm.rotation.set(0, P.a, 0);
      pm.scale.setScalar(pm.rig?.baseScale || PERSON_SCALE);
    }
    if (p.stageT >= 0.28 || distFromVeh > 6.5) {
      cleanupDetachedPassengerVeh(p);
      P.passenger = null;
    }
  }
}

export function reportHitRemotePlayer(targetId, info) {
  if (!isMultiplayerActive() || !MP.pvp || !targetId) return false;
  const pkt = {
    t: 'hit',
    targetId,
    dmg: Math.max(1, Math.min(120, Math.round(Number(info.dmg) || 12))),
    weapon: info.weapon || 'fist',
    head: !!info.head,
    fx: Math.round((info.fx || 0) * 100) / 100,
    fy: Math.round((info.fy || 0) * 100) / 100,
    fz: Math.round((info.fz || 0) * 100) / 100
  };
  if (MP.mode === 'host' && _serverCore) _serverCore.emitLocalHostEvent(pkt);
  else if (_clientConn && _clientConn.open) { try { _clientConn.send(pkt); } catch (_) {} }
  return true;
}

export function notifyLocalFaint() {
  if (!isMultiplayerActive()) return;
  const race = getRaceState();
  if (race && race.phase !== 'idle' && race.phase !== 'finished') {
    cancelActiveRace('Te eliminaron');
  }
  const killerId = (MP.lastAttacker && (Date.now() - MP.lastAttacker.t) < 9000) ? MP.lastAttacker.id : null;
  MP.lastAttacker = null;
  const pkt = { t: 'killed', killerId };
  if (MP.mode === 'host' && _serverCore) _serverCore.emitLocalHostEvent(pkt);
  else if (_clientConn && _clientConn.open) { try { _clientConn.send(pkt); } catch (_) {} }
}

export function kickRemotePlayer(playerId) {
  if (MP.mode !== 'host' || !_serverCore) return false;
  return _serverCore.kickPlayer(playerId);
}

export function setServerPvp(enabled) {
  if (MP.mode !== 'host' || !_serverCore) return;
  _serverCore.setPvp(!!enabled);
  MP.pvp = !!enabled;
  emitChange('config', { pvp: MP.pvp });
}

export function buildInviteUrl(serverName) {
  const clean = sanitizeDisplayText(serverName || MP.serverName, 32);
  const base = (location.hostname && location.hostname !== 'localhost' && location.hostname !== '127.0.0.1')
    ? (location.origin + location.pathname)
    : 'https://giancasc.github.io/gtacasabo/';
  return base + '?server=' + encodeURIComponent(clean);
}

/* ---------- Consultas para Balística, Melee y Mapa ---------- */
export function getRemotePlayersForCombat() {
  if (!isMultiplayerActive() || !MP.pvp) return [];
  const curInside = GameState.G.inside | 0;
  const out = [];
  for (const rp of _remotes.values()) {
    if (!rp.hasState || !rp.m || !rp.m.visible) continue;
    if (rp.inside !== curInside || rp.hp <= 0) continue;
    out.push(rp);
  }
  return out;
}

export function getRemotePlayersForMap() {
  if (!isMultiplayerActive()) return [];
  const out = [];
  for (const rp of _remotes.values()) {
    if (!rp.hasState) continue;
    out.push({
      id: rp.id,
      nick: rp.nick,
      color: rp.color,
      x: rp.vehObj ? rp.vehObj.x : rp.x,
      z: rp.vehObj ? rp.vehObj.z : rp.z,
      a: rp.vehObj ? rp.vehObj.a : rp.a,
      inVeh: !!rp.vehObj,
      isHost: rp.isHost,
      inside: rp.inside
    });
  }
  return out;
}

/* ---------- Carrera Paralela Multijugador (Detección, Protocolo y Máquina de Estados) ---------- */
function getRaceState() {
  return GameState.race || null;
}

function resetRaceState() {
  const race = getRaceState();
  if (race) {
    Object.assign(race, {
      phase: 'idle',
      raceId: 0,
      opponentId: null,
      opponentName: '',
      candidateId: null,
      candidateName: '',
      canChallenge: false,
      role: null,
      countdown: 0,
      goFlashT: 0,
      brakeStartMs: 0,
      countdownStartMs: 0,
      raceStartMs: 0,
      stopTarget: null,
      laneSide: 0,
      finish: null,
      route: null,
      checkpoints: [],
      nextCheckpointIdx: 0,
      oppCheckpointIdx: 0,
      missedFinishHintT: 0,
      totalDist: 0,
      distLeft: 0,
      oppDistLeft: 0,
      winnerId: null,
      winnerName: '',
      resultText: '',
      resultT: 0
    });
  }
  _raceProgressAcc = 0;
  _raceBrakeDurationMs = 2000;
  _lastCountdownVal = 0;
  _lastRaceCarPos = null;
  _raceMissedHintCooldown = 0;
  _raceFinishSent = false;
  _raceFinishSentAt = 0;
}

/**
 * Distancia al cuadrado desde el punto (px, pz) al segmento A(ax,az)-B(bx,bz).
 */
export function pointToSegmentDistSq(px, pz, ax, az, bx, bz) {
  const abx = bx - ax;
  const abz = bz - az;
  const lenSq = abx * abx + abz * abz;
  if (lenSq <= 1e-12) {
    const dx = px - ax;
    const dz = pz - az;
    return dx * dx + dz * dz;
  }
  const t = cl(((px - ax) * abx + (pz - az) * abz) / lenSq, 0, 1);
  const cx = ax + abx * t;
  const cz = az + abz * t;
  const dx = px - cx;
  const dz = pz - cz;
  return dx * dx + dz * dz;
}

/**
 * Chequeo swept segmento-círculo para evitar tunneling de autos rápidos.
 */
export function didCrossCircle(prevX, prevZ, curX, curZ, cx, cz, radius) {
  const r = Number(radius);
  if (!Number.isFinite(cx) || !Number.isFinite(cz) || !Number.isFinite(r) || r < 0) return false;
  if (!Number.isFinite(curX) || !Number.isFinite(curZ)) return false;
  const px = Number.isFinite(prevX) ? prevX : curX;
  const pz = Number.isFinite(prevZ) ? prevZ : curZ;
  return pointToSegmentDistSq(cx, cz, px, pz, curX, curZ) <= r * r;
}

function computeRemainingRaceDist(curX, curZ, checkpoints, nextCpIdx, finish) {
  if (!finish) return 0;
  const cps = Array.isArray(checkpoints) ? checkpoints : [];
  const startIdx = Math.max(0, nextCpIdx | 0);
  let sum = 0;
  let px = curX;
  let pz = curZ;
  for (let i = startIdx; i < cps.length; i++) {
    sum += Math.hypot(cps[i].x - px, cps[i].z - pz);
    px = cps[i].x;
    pz = cps[i].z;
  }
  sum += Math.hypot(finish.x - px, finish.z - pz);
  return sum;
}

function sendRacePacket(pkt) {
  if (!isMultiplayerActive() || !pkt) return false;
  if (MP.mode === 'host' && _serverCore) {
    _serverCore.emitLocalHostEvent(pkt);
    return true;
  }
  if (MP.mode === 'client' && _clientConn && _clientConn.open) {
    try { _clientConn.send(pkt); return true; } catch (_) {}
  }
  return false;
}

/**
 * Helper puro para detectar el jugador remoto más cercano circulando "en paralelo".
 * Convención de Physics: forward = (sin(a), cos(a)), right = (cos(a), -sin(a)).
 */
export function computeParallelRaceCandidate(localVeh, remoteEntries, opts = {}) {
  if (!localVeh || typeof localVeh !== 'object') return null;
  if (localVeh.inVeh === false || localVeh.isDriver === false) return null;
  const lx = Number(localVeh.x);
  const lz = Number(localVeh.z);
  const la = Number(localVeh.a);
  if (!Number.isFinite(lx) || !Number.isFinite(lz) || !Number.isFinite(la)) return null;
  if (!Array.isArray(remoteEntries) || remoteEntries.length === 0) return null;

  const minDist = opts.minDist != null ? opts.minDist : 2.6;
  const maxDist = opts.maxDist != null ? opts.maxDist : 18.0;
  const maxAlong = opts.maxAlong != null ? opts.maxAlong : 8.5;
  const minLateral = opts.minLateral != null ? opts.minLateral : 1.6;
  const maxLateral = opts.maxLateral != null ? opts.maxLateral : 16.0;
  const maxHeadingDiff = opts.maxHeadingDiff != null ? opts.maxHeadingDiff : (38 * Math.PI) / 180;
  const localInside = opts.localInside;

  const fwdX = Math.sin(la);
  const fwdZ = Math.cos(la);
  const rightX = Math.cos(la);
  const rightZ = -Math.sin(la);

  let best = null;
  let bestDist = Infinity;

  for (let i = 0; i < remoteEntries.length; i++) {
    const entry = remoteEntries[i];
    if (!entry || typeof entry !== 'object') continue;
    if (entry.inVeh === false || entry.veh === null) continue;
    if (typeof entry.hp === 'number' && entry.hp <= 0) continue;
    if (typeof localInside === 'number' && typeof entry.inside === 'number' && entry.inside !== localInside) continue;

    const src = (entry.veh && typeof entry.veh === 'object') ? entry.veh : entry;
    const rx = Number(src.x);
    const rz = Number(src.z);
    const ra = Number(src.a);
    if (!Number.isFinite(rx) || !Number.isFinite(rz) || !Number.isFinite(ra)) continue;

    const dx = rx - lx;
    const dz = rz - lz;
    const dist = Math.hypot(dx, dz);
    if (dist < minDist || dist > maxDist) continue;

    const headingDiff = Math.abs(Math.atan2(Math.sin(ra - la), Math.cos(ra - la)));
    if (headingDiff > maxHeadingDiff) continue;

    const alongDelta = dx * fwdX + dz * fwdZ;
    const lateralDelta = dx * rightX + dz * rightZ;
    const absAlong = Math.abs(alongDelta);
    const absLat = Math.abs(lateralDelta);

    if (absAlong > maxAlong) continue;
    if (absLat < minLateral || absLat > maxLateral) continue;
    if (absAlong > 4.5 && absLat < absAlong * 0.45) continue;

    if (dist < bestDist) {
      bestDist = dist;
      best = {
        peerId: entry.peerId || entry.id || '',
        name: entry.name || entry.nick || 'Jugador',
        dist: Math.round(dist * 100) / 100,
        side: lateralDelta >= 0 ? 1 : -1,
        headingDiff: Math.round(headingDiff * 1000) / 1000,
        alongDelta: Math.round(alongDelta * 100) / 100,
        lateralDelta: Math.round(lateralDelta * 100) / 100
      };
    }
  }

  return best;
}

function buildFallbackStraightRoute(startX, startZ, yaw, dist = 700) {
  const fwdX = Math.sin(yaw);
  const fwdZ = Math.cos(yaw);
  const steps = 14;
  const route = [];
  for (let i = 0; i <= steps; i++) {
    const d = (dist * i) / steps;
    route.push({
      x: Math.round((startX + fwdX * d) * 10) / 10,
      z: Math.round((startZ + fwdZ * d) * 10) / 10
    });
  }
  const checkpoints = [];
  if (dist >= 150) {
    const startMargin = 65;
    const finishMargin = 75;
    const usable = dist - startMargin - finishMargin;
    const count = dist < 320 ? 1 : Math.max(2, Math.min(8, Math.round(dist / 200)));
    for (let i = 1; i <= count; i++) {
      const d = count === 1 ? dist * 0.5 : (startMargin + (usable * i) / (count + 1));
      checkpoints.push({
        x: Math.round((startX + fwdX * d) * 10) / 10,
        z: Math.round((startZ + fwdZ * d) * 10) / 10,
        r: 18
      });
    }
  }
  return {
    finish: route[route.length - 1],
    route,
    checkpoints,
    totalDist: dist,
    turnCount: 0,
    avgCurvature: 0
  };
}

function computeAlignedStopPlan(localVeh, remoteVeh) {
  const lYaw = Number(localVeh.a) || 0;
  const rYaw = Number(remoteVeh.a) || lYaw;
  const sharedYaw = lYaw + angleDiff(rYaw, lYaw) * 0.5;
  const fwdX = Math.sin(sharedYaw);
  const fwdZ = Math.cos(sharedYaw);
  const rightX = Math.cos(sharedYaw);
  const rightZ = -Math.sin(sharedYaw);

  const midX = (localVeh.x + remoteVeh.x) * 0.5;
  const midZ = (localVeh.z + remoteVeh.z) * 0.5;
  const avgSpeed = Math.max(0, (Math.abs(localVeh.v || 0) + Math.abs(remoteVeh.v || 0)) * 0.5);
  const minStopDist = avgSpeed <= 0.5 ? 0 : Math.min(6, avgSpeed * 1.1);
  const stopDist = avgSpeed <= 0.5 ? 0 : cl((avgSpeed * avgSpeed) / (2 * 9.5), minStopDist, 28);

  const midStopX = midX + fwdX * stopDist;
  const midStopZ = midZ + fwdZ * stopDist;

  const rawLat = (remoteVeh.x - localVeh.x) * rightX + (remoteVeh.z - localVeh.z) * rightZ;
  const oppSide = rawLat >= 0 ? 1 : -1;
  const laneGap = cl(Math.abs(rawLat), 4.6, 8.5);
  const halfGap = laneGap * 0.5;

  const r2 = v => Math.round(v * 100) / 100;
  const r3 = v => Math.round(v * 1000) / 1000;

  return {
    sharedYaw: r3(sharedYaw),
    midStopX,
    midStopZ,
    laneA: -oppSide,
    laneB: oppSide,
    stopA: {
      x: r2(midStopX - rightX * oppSide * halfGap),
      z: r2(midStopZ - rightZ * oppSide * halfGap),
      yaw: r3(sharedYaw)
    },
    stopB: {
      x: r2(midStopX + rightX * oppSide * halfGap),
      z: r2(midStopZ + rightZ * oppSide * halfGap),
      yaw: r3(sharedYaw)
    },
    brakeDurationMs: Math.round(cl(1200 + avgSpeed * 55, 1400, 2600))
  };
}

function getRemoteEntriesForRace() {
  const entries = [];
  for (const rp of _remotes.values()) {
    if (!rp.hasState) continue;
    const isDriving = !rp.rideTarget && !!(rp.vehTarget && rp.vehTarget.t);
    const v = rp.vehObj || rp.vehTarget;
    entries.push({
      peerId: rp.id,
      name: rp.nick,
      inVeh: isDriving,
      x: v ? v.x : rp.x,
      z: v ? v.z : rp.z,
      a: v ? v.a : rp.a,
      v: v ? (v.v || 0) : 0,
      inside: rp.inside,
      hp: rp.hp
    });
  }
  return entries;
}

export function requestParallelRace() {
  const race = getRaceState();
  if (!race || !isMultiplayerActive()) return false;
  if (race.phase !== 'idle') return false;
  const { G, P } = GameState;
  if (G.inside >= 0 || !P.veh || P.passenger) return false;

  const cand = computeParallelRaceCandidate(P.veh, getRemoteEntriesForRace(), { localInside: G.inside });
  if (!cand || !cand.peerId) {
    race.canChallenge = false;
    race.candidateId = null;
    race.candidateName = '';
    return false;
  }

  const oppRp = _remotes.get(cand.peerId);
  if (!oppRp || !oppRp.vehTarget) return false;
  const oppVeh = oppRp.vehObj || oppRp.vehTarget;
  const plan = computeAlignedStopPlan(P.veh, oppVeh);

  const seed = ((Date.now() ^ ((Math.random() * 0x7fffffff) | 0)) >>> 0) || 1;
  let routeData = null;
  try {
    routeData = generateRaceRoute(plan.midStopX, plan.midStopZ, plan.sharedYaw, { seed });
  } catch (e) {
    console.warn('[race] generateRaceRoute failed, using straight fallback:', e);
  }
  const cleanRoute = routeData && sanitizeRaceRoute(routeData.route, MAX_RACE_ROUTE_POINTS);
  const cleanFinish = routeData && sanitizeRacePoint(routeData.finish, 1);
  if (!cleanRoute || !cleanFinish) {
    routeData = buildFallbackStraightRoute(plan.midStopX, plan.midStopZ, plan.sharedYaw, 700);
  }
  const finalRoute = sanitizeRaceRoute(routeData.route, MAX_RACE_ROUTE_POINTS);
  const finalCheckpoints = sanitizeRaceCheckpoints(routeData.checkpoints, MAX_RACE_CHECKPOINTS);
  const finalFinish = sanitizeRacePoint(routeData.finish, 1) || finalRoute[finalRoute.length - 1];
  let totalDist = Number(routeData.totalDist);
  if (!Number.isFinite(totalDist) || totalDist <= 0) {
    totalDist = 0;
    for (let i = 1; i < finalRoute.length; i++) {
      totalDist += Math.hypot(finalRoute[i].x - finalRoute[i - 1].x, finalRoute[i].z - finalRoute[i - 1].z);
    }
  }
  totalDist = Math.round(totalDist * 10) / 10;

  const raceId = (((Date.now() & 0x3fffff) << 8) | ((Math.random() * 255) | 0)) || 1;
  const startTs = Date.now();

  Object.assign(race, {
    phase: 'braking',
    raceId,
    opponentId: cand.peerId,
    opponentName: cand.name,
    candidateId: null,
    candidateName: '',
    canChallenge: false,
    role: 'initiator',
    countdown: 0,
    goFlashT: 0,
    brakeStartMs: startTs,
    countdownStartMs: 0,
    raceStartMs: 0,
    stopTarget: plan.stopA,
    laneSide: plan.laneA,
    finish: finalFinish,
    route: finalRoute,
    checkpoints: finalCheckpoints,
    nextCheckpointIdx: 0,
    oppCheckpointIdx: 0,
    missedFinishHintT: 0,
    totalDist,
    distLeft: totalDist,
    oppDistLeft: totalDist,
    winnerId: null,
    winnerName: '',
    resultText: '',
    resultT: 0
  });
  _raceBrakeDurationMs = plan.brakeDurationMs;
  _lastCountdownVal = 0;
  _raceProgressAcc = 0;
  _lastRaceCarPos = { x: P.veh.x, z: P.veh.z };
  _raceMissedHintCooldown = 0;
  _raceFinishSent = false;
  _raceFinishSentAt = 0;

  const sent = sendRacePacket({
    t: 'race_start',
    raceId,
    fromId: MP.myId,
    toId: cand.peerId,
    stopA: plan.stopA,
    stopB: plan.stopB,
    laneA: plan.laneA,
    laneB: plan.laneB,
    sharedYaw: plan.sharedYaw,
    brakeDurationMs: plan.brakeDurationMs,
    route: finalRoute,
    checkpoints: finalCheckpoints,
    finish: finalFinish,
    totalDist,
    startTs
  });
  if (!sent) {
    resetRaceState();
    return false;
  }
  if (race.phase !== 'braking' || race.raceId !== raceId) {
    return false;
  }
  _deps.say('🏁 ¡Carrera iniciada contra ' + cand.name + '! Frenando...');
  emitChange('race', race);
  return true;
}

export function cancelActiveRace(reason = '') {
  const race = getRaceState();
  if (!race) return false;
  const wasActive = race.phase !== 'idle';
  if (wasActive && race.phase !== 'finished' && race.opponentId && isMultiplayerActive()) {
    sendRacePacket({
      t: 'race_cancel',
      raceId: race.raceId,
      toId: race.opponentId,
      reason: sanitizeDisplayText(reason || 'Carrera cancelada', 64)
    });
  }
  resetRaceState();
  if (wasActive) emitChange('race', race);
  return wasActive;
}

MP.requestParallelRace = requestParallelRace;
MP.cancelActiveRace = cancelActiveRace;

/* ---------- Carrera Circuito Off-Road Multijugador (2..8 jugadores) ---------- */
function applyOffroadLobbySnapshot(snap, overrideStartAtMs = null) {
  if (!snap || typeof snap !== 'object' || !snap.active || snap.phase === 'idle') {
    Object.assign(MP.offroadLobby, createIdleOffroadLobby());
    return MP.offroadLobby;
  }
  const sameLobby = (snap.lobbyId | 0) === (MP.offroadLobby.lobbyId | 0);
  let nextStartAtMs = Number(snap.startAtMs) || 0;
  if (Number.isFinite(overrideStartAtMs) && overrideStartAtMs > 0) {
    nextStartAtMs = overrideStartAtMs;
  } else if (
    sameLobby &&
    MP.offroadLobby.startAtMs > 0 &&
    (snap.phase === 'countdown' || snap.phase === 'racing' || snap.phase === 'finished')
  ) {
    nextStartAtMs = MP.offroadLobby.startAtMs;
  }
  const players = Array.isArray(snap.players)
    ? snap.players.map((p, idx) => ({
        id: String(p.id || ''),
        nick: String(p.nick || 'Jugador'),
        slot: p.slot != null ? (p.slot | 0) : idx,
        lap: p.lap != null ? (p.lap | 0) : 1,
        cpIdx: p.cpIdx != null ? (p.cpIdx | 0) : 0,
        distToNext: Number.isFinite(Number(p.distToNext)) ? Number(p.distToNext) : 9999,
        finished: !!p.finished,
        finishTime: p.finished && Number.isFinite(Number(p.finishTime)) ? Number(p.finishTime) : 0,
        place: p.place != null ? (p.place | 0) : (idx + 1)
      }))
    : [];

  Object.assign(MP.offroadLobby, {
    active: true,
    lobbyId: snap.lobbyId | 0,
    hostId: snap.hostId || null,
    hostNick: String(snap.hostNick || ''),
    laps: Math.max(1, Math.min(3, Number(snap.laps) || 2)),
    phase: snap.phase || 'lobby',
    players,
    startAtMs: nextStartAtMs,
    winnerId: snap.winnerId || null,
    winnerNick: String(snap.winnerNick || '')
  });
  return MP.offroadLobby;
}

function emitOffroadEvent(eventType, lobbyState = MP.offroadLobby) {
  for (const fn of _offroadListeners) {
    try { fn(eventType, lobbyState); } catch (e) { console.warn('[MP offroad listener]', e); }
  }
  emitChange('offroad', { eventType, lobby: lobbyState });
}

function sendOffroadPacket(pkt) {
  if (!isMultiplayerActive() || !pkt) return false;
  if (MP.mode === 'host' && _serverCore) {
    _serverCore.emitLocalHostEvent(pkt);
    return true;
  }
  if (MP.mode === 'client' && _clientConn && _clientConn.open) {
    try { _clientConn.send(pkt); return true; } catch (_) {}
  }
  return false;
}

export function getLocalPlayerId() {
  if (MP.mode === 'host') return 'host';
  return MP.myId || null;
}

export function createOffroadLobby(laps = 2) {
  if (!isMultiplayerActive()) return false;
  const rawLaps = Number(laps);
  const cleanLaps = Number.isFinite(rawLaps) ? Math.max(1, Math.min(3, Math.round(rawLaps))) : 2;
  return sendOffroadPacket({ t: 'offroad_lobby_create', laps: cleanLaps });
}

export function joinOffroadLobby() {
  if (!isMultiplayerActive()) return false;
  return sendOffroadPacket({ t: 'offroad_lobby_join' });
}

export function leaveOffroadLobby() {
  if (!isMultiplayerActive()) return false;
  return sendOffroadPacket({ t: 'offroad_lobby_leave' });
}

export function startOffroadLobby() {
  if (!isMultiplayerActive()) return false;
  return sendOffroadPacket({ t: 'offroad_lobby_start' });
}

export function sendOffroadProgress({ lap = 1, cpIdx = 0, distToNext = 9999 } = {}) {
  if (!isMultiplayerActive() || !MP.offroadLobby.active || !MP.offroadLobby.lobbyId) return false;
  const cleanLap = Math.max(1, Math.floor(Number(lap) || 1));
  const cleanCp = Math.max(0, Math.floor(Number(cpIdx) || 0));
  const cleanDist = Number.isFinite(Number(distToNext)) ? Math.max(0, Math.round(Number(distToNext) * 10) / 10) : 9999;
  const now = performance.now();
  const advanced = cleanLap > _offroadProgressLastLap || (cleanLap === _offroadProgressLastLap && cleanCp > _offroadProgressLastCp);
  if (!advanced && now - _offroadProgressLastSentMs < OFFROAD_PROGRESS_INTERVAL_MS) {
    return false;
  }
  _offroadProgressLastSentMs = now;
  _offroadProgressLastLap = cleanLap;
  _offroadProgressLastCp = cleanCp;
  return sendOffroadPacket({
    t: 'offroad_race_progress',
    lobbyId: MP.offroadLobby.lobbyId,
    lap: cleanLap,
    cpIdx: cleanCp,
    distToNext: cleanDist
  });
}

export function sendOffroadFinish({ timeSec = 1 } = {}) {
  if (!isMultiplayerActive() || !MP.offroadLobby.active || !MP.offroadLobby.lobbyId) return false;
  const cleanTime = Math.max(1, Math.round((Number(timeSec) || 1) * 100) / 100);
  return sendOffroadPacket({
    t: 'offroad_race_finish',
    lobbyId: MP.offroadLobby.lobbyId,
    timeSec: cleanTime
  });
}

export function cancelOffroadRace(reason = '') {
  if (!isMultiplayerActive()) return false;
  return sendOffroadPacket({
    t: 'offroad_race_cancel',
    reason: sanitizeDisplayText(reason || 'Carrera cancelada', 64)
  });
}

export function onOffroadEvent(fn) {
  if (typeof fn !== 'function') return () => {};
  _offroadListeners.add(fn);
  return () => _offroadListeners.delete(fn);
}

MP.getLocalPlayerId = getLocalPlayerId;
MP.createOffroadLobby = createOffroadLobby;
MP.joinOffroadLobby = joinOffroadLobby;
MP.leaveOffroadLobby = leaveOffroadLobby;
MP.startOffroadLobby = startOffroadLobby;
MP.sendOffroadProgress = sendOffroadProgress;
MP.sendOffroadFinish = sendOffroadFinish;
MP.cancelOffroadRace = cancelOffroadRace;
MP.onOffroadEvent = onOffroadEvent;

function updateRaceState(dt) {
  const race = getRaceState();
  if (!race) return;
  const { G, P } = GameState;

  if (race.phase === 'idle') {
    race.goFlashT = 0;
    race.resultT = 0;
    race.countdown = 0;
    if (G.inside < 0 && P.veh && !P.passenger) {
      const cand = computeParallelRaceCandidate(P.veh, getRemoteEntriesForRace(), { localInside: G.inside });
      if (cand) {
        race.canChallenge = true;
        race.candidateId = cand.peerId;
        race.candidateName = cand.name;
      } else {
        race.canChallenge = false;
        race.candidateId = null;
        race.candidateName = '';
      }
    } else {
      race.canChallenge = false;
      race.candidateId = null;
      race.candidateName = '';
    }
    return;
  }

  if (race.phase === 'braking') {
    race.canChallenge = false;
    if (!_remotes.has(race.opponentId)) {
      cancelActiveRace('El rival se desconectó');
      _deps.say('🏁 Carrera cancelada: el rival se desconectó');
      return;
    }
    if (!P.veh || G.inside >= 0) {
      cancelActiveRace('Saliste del vehículo');
      _deps.say('🏁 Carrera cancelada');
      return;
    }
    const elapsed = Date.now() - race.brakeStartMs;
    const localSpd = Math.abs(P.veh.v || 0);
    const oppRp = _remotes.get(race.opponentId);
    const oppSpd = Math.abs((oppRp && oppRp.vehTarget ? oppRp.vehTarget.v : 0) || 0);
    if ((elapsed >= 450 && localSpd < 0.6 && oppSpd < 0.6) || elapsed >= _raceBrakeDurationMs) {
      race.phase = 'countdown';
      race.countdownStartMs = Date.now();
      race.countdown = 3;
      race.distLeft = race.totalDist;
      race.oppDistLeft = race.totalDist;
      _lastCountdownVal = 3;
      try { _deps.snd('click'); } catch (_) {}
      emitChange('race', race);
    }
    return;
  }

  if (race.phase === 'countdown') {
    race.canChallenge = false;
    if (!_remotes.has(race.opponentId)) {
      cancelActiveRace('El rival se desconectó');
      _deps.say('🏁 Carrera cancelada: el rival se desconectó');
      return;
    }
    if (!P.veh || G.inside >= 0) {
      cancelActiveRace('Saliste del vehículo');
      _deps.say('🏁 Carrera cancelada');
      return;
    }
    const elapsed = Date.now() - race.countdownStartMs;
    if (elapsed < RACE_COUNTDOWN_MS) {
      const cd = cl(Math.ceil((RACE_COUNTDOWN_MS - elapsed) / 1000), 1, 3);
      if (cd !== _lastCountdownVal) {
        _lastCountdownVal = cd;
        race.countdown = cd;
        try { _deps.snd('click'); } catch (_) {}
        emitChange('race', race);
      }
    } else {
      race.phase = 'racing';
      race.countdown = 0;
      race.raceStartMs = Date.now();
      race.goFlashT = 1.2;
      race.stopTarget = null;
      race.nextCheckpointIdx = 0;
      race.oppCheckpointIdx = 0;
      race.missedFinishHintT = 0;
      _raceProgressAcc = 0;
      _raceMissedHintCooldown = 0;
      _raceFinishSent = false;
      _raceFinishSentAt = 0;
      _lastRaceCarPos = { x: P.veh.x, z: P.veh.z };
      try { _deps.snd('notif'); } catch (_) {}
      _deps.say('🏁 ¡YA!');
      emitChange('race', race);
    }
    return;
  }

  if (race.phase === 'racing') {
    race.canChallenge = false;
    if (race.goFlashT > 0) {
      race.goFlashT = Math.max(0, race.goFlashT - dt);
    }
    if (race.missedFinishHintT > 0) {
      race.missedFinishHintT = Math.max(0, race.missedFinishHintT - dt);
    }
    if (_raceMissedHintCooldown > 0) {
      _raceMissedHintCooldown = Math.max(0, _raceMissedHintCooldown - dt);
    }
    if (!_remotes.has(race.opponentId)) {
      cancelActiveRace('El rival se desconectó');
      _deps.say('🏁 Carrera cancelada: el rival se desconectó');
      return;
    }
    if (!P.veh || G.inside >= 0) {
      cancelActiveRace('Saliste del vehículo');
      _deps.say('🏁 Carrera cancelada');
      return;
    }
    if (!race.finish) {
      cancelActiveRace('Sin destino');
      return;
    }

    const cps = Array.isArray(race.checkpoints) ? race.checkpoints : [];
    const curX = P.veh.x;
    const curZ = P.veh.z;
    const prevX = _lastRaceCarPos ? _lastRaceCarPos.x : curX;
    const prevZ = _lastRaceCarPos ? _lastRaceCarPos.z : curZ;

    let cpCleared = false;
    let cpSteps = 0;
    while (race.nextCheckpointIdx < cps.length && cpSteps < cps.length) {
      const cp = cps[race.nextCheckpointIdx];
      if (!cp || !didCrossCircle(prevX, prevZ, curX, curZ, cp.x, cp.z, cp.r || 18)) break;
      race.nextCheckpointIdx++;
      cpCleared = true;
      cpSteps++;
      if (race.nextCheckpointIdx < cps.length) {
        try { _deps.snd?.('click'); } catch (_) {}
        _deps.say?.('Punto de control ' + race.nextCheckpointIdx + '/' + cps.length);
      } else {
        try { _deps.snd?.('notif'); } catch (_) {}
        _deps.say?.('¡Todos los puntos! ¡A la meta!');
      }
      emitChange('race', race);
    }

    if (!_lastRaceCarPos) _lastRaceCarPos = { x: curX, z: curZ };
    else { _lastRaceCarPos.x = curX; _lastRaceCarPos.z = curZ; }

    const distLeft = computeRemainingRaceDist(curX, curZ, cps, race.nextCheckpointIdx, race.finish);
    race.distLeft = Math.round(distLeft * 10) / 10;

    _raceProgressAcc += dt * 1000;
    if (cpCleared || _raceProgressAcc >= RACE_PROGRESS_INTERVAL_MS) {
      _raceProgressAcc = 0;
      sendRacePacket({
        t: 'race_progress',
        raceId: race.raceId,
        toId: race.opponentId,
        distLeft: race.distLeft,
        speed: Math.round(Math.abs(P.veh.v || 0) * 10) / 10,
        cpIdx: race.nextCheckpointIdx
      });
    }

    if (didCrossCircle(prevX, prevZ, curX, curZ, race.finish.x, race.finish.z, RACE_FINISH_RADIUS)) {
      if (race.nextCheckpointIdx >= cps.length) {
        if (!_raceFinishSent || (Date.now() - _raceFinishSentAt > 1500)) {
          _raceFinishSent = true;
          _raceFinishSentAt = Date.now();
          sendRacePacket({
            t: 'race_finish',
            raceId: race.raceId,
            toId: race.opponentId,
            timeMs: Date.now() - race.raceStartMs,
            cpIdx: race.nextCheckpointIdx
          });
        }
      } else {
        race.missedFinishHintT = RACE_MISSED_HINT_S;
        if (_raceMissedHintCooldown <= 0) {
          _raceMissedHintCooldown = RACE_MISSED_HINT_COOLDOWN_S;
          try { _deps.snd?.('locked'); } catch (_) {}
          _deps.say?.('¡Faltan puntos de control! (' + race.nextCheckpointIdx + '/' + cps.length + ')');
        }
      }
    }
    return;
  }

  if (race.phase === 'finished') {
    race.canChallenge = false;
    race.countdown = 0;
    race.goFlashT = 0;
    race.resultT = Math.max(0, race.resultT - dt);
    if (race.resultT <= 0) {
      resetRaceState();
      emitChange('race', race);
    }
  }
}

/* ---------- Loop por frame (interpolación suave, vehículos, armas, animaciones, envío 20Hz) ---------- */
function lerpAngle(a, b, t) {
  const d = Math.atan2(Math.sin(b - a), Math.cos(b - a));
  return a + d * t;
}

const _seatTmp = { spec: null, x: 0, y: 0, z: 0, pitch: 0, yaw: 0, roll: 0 };
const _animWalk = { ph: 0, speed: 4.5, lockArmR: false };
const _animIdle = { noArm: false, lockArmR: false };
const _animPunch = { u: 0, side: 0, isMoving: false, pitch: 0 };

function stepRemoteVehicleMesh(rp, dt) {
  const vt = rp.vehTarget;
  if (!vt || !vt.t) return null;
  if (rp._vehStepFrame === _mpStepFrame && rp.vehObj) return rp.vehObj;

  if (!rp.vehObj || rp.vehKey !== vt.t) {
    disposeRemoteVehicle(rp);
    rp.vehObj = createRemoteVehicleMesh(vt.t);
    rp.vehKey = vt.t;
    rp.vehObj.x = vt.x;
    rp.vehObj.z = vt.z;
    rp.vehObj.y = vt.y;
    rp.vehObj.a = vt.a;
  }
  const v = rp.vehObj;
  v.m.visible = true;
  const kPos = 1 - Math.exp(-14 * Math.min(dt, 0.05));
  const kAng = 1 - Math.exp(-16 * Math.min(dt, 0.05));
  const prevX = v.x, prevZ = v.z;
  const distSq = (vt.x - v.x) ** 2 + (vt.z - v.z) ** 2;
  if (distSq > 900) {
    v.x = vt.x; v.z = vt.z; v.y = vt.y; v.a = vt.a;
    v.vx = 0; v.vz = 0;
  } else {
    v.x += (vt.x - v.x) * kPos;
    v.z += (vt.z - v.z) * kPos;
    v.y += (vt.y - v.y) * kPos;
    v.a = lerpAngle(v.a, vt.a, kAng);
    if (dt > 0.001) {
      v.vx = (v.x - prevX) / dt;
      v.vz = (v.z - prevZ) / dt;
    }
  }
  v.v = vt.v || 0;
  v.wl = vt.wl || 0;
  v.wp += ((vt.wp || 0) - v.wp) * kPos;
  v.pitch += ((vt.p || 0) - v.pitch) * kPos;
  v.roll += ((vt.r || 0) - v.roll) * kPos;
  v.steerAngle = vt.sa != null ? vt.sa : 0;

  const groundY = onSlab(v.x, v.z);
  const drawY = Math.max(groundY, v.y);
  v.airborne = v.y > groundY + 0.08;
  v.m.position.set(v.x, drawY, v.z);
  v.m.rotation.set(v.wp > 0.01 ? -v.wp : v.pitch, v.a, v.roll);
  const distP = Math.hypot(v.x - GameState.P.x, v.z - GameState.P.z);
  GameState.hooks?.updateVehicleDetail?.(v, distP, false);
  try { updateVehicleWheels(v, dt); } catch (_) {}
  rp._vehStepFrame = _mpStepFrame;
  return v;
}

export function updateMultiplayer(dt) {
  if (!isMultiplayerActive()) return;

  /* 1. Enviar estado local a ~20Hz y mundo autoritativo a ~10Hz */
  _sendAcc += dt * 1000;
  if (_sendAcc >= SEND_INTERVAL_MS) {
    _sendAcc = 0;
    sendLocalSnapshot();
  }
  if (isWorldAuthority()) {
    _worldSyncAcc += dt * 1000;
    if (_worldSyncAcc >= WORLD_SYNC_MS) {
      _worldSyncAcc = 0;
      sendWorldSync();
    }
  }
  syncHiddenLocalVehiclesFromRemotes();
  if (!isWorldAuthority()) {
    stepSyncedWorld(dt, false);
  }
  updateRaceState(dt);

  /* 2. Paso 1: actualizar vehículos de conductores remotos (si no fueron actualizados ya en physics) */
  const curInside = GameState.G.inside | 0;
  const kPos = 1 - Math.exp(-14 * Math.min(dt, 0.05));
  const kAng = 1 - Math.exp(-16 * Math.min(dt, 0.05));

  for (const rp of _remotes.values()) {
    if (!rp.hasState || !rp.m) continue;
    const sameSpace = rp.inside === curInside;
    if (!sameSpace) {
      rp.m.visible = false;
      if (rp.tag) rp.tag.visible = false;
      if (rp.vehObj && rp.vehObj.m) rp.vehObj.m.visible = false;
      continue;
    }
    const isDriving = !rp.rideTarget && rp.vehTarget && rp.vehTarget.t && curInside < 0;
    if (isDriving) {
      const v = stepRemoteVehicleMesh(rp, dt);
      if (v) {
        const groundY = onSlab(v.x, v.z);
        const drawY = Math.max(groundY, v.y);
        getVehicleSeatWorldPose(v, null, null, _seatTmp);
        rp.x = _seatTmp.x;
        rp.y = _seatTmp.y;
        rp.z = _seatTmp.z;
        rp.a = _seatTmp.yaw;
        rp.m.visible = true;
        rp.m.position.set(rp.x, rp.y, rp.z);
        rp.m.rotation.order = 'YXZ';
        rp.m.rotation.set(_seatTmp.pitch, _seatTmp.yaw, _seatTmp.roll);
        rp.m.scale.setScalar((_seatTmp.spec ? _seatTmp.spec.baseScale : 1) * PERSON_SCALE);
        if (rp.gunM) rp.gunM.visible = false;
        if (rp.batM) rp.batM.visible = false;
        const isMoto = v.type === 'moto' || !!v.bike || !!v.isQuad;
        const isTwoWheelMoto = v.type === 'moto' && !v.bike && !v.isQuad;
        const remoteLean = isTwoWheelMoto
          ? cl((v.roll || 0) / 0.85, -1, 1) * es_(cl((Math.abs(v.v || 0) - 9) / 21, 0, 1))
          : 0;
        animateHumanoid(rp.m, isMoto ? 'sit_moto' : 'sit_car', { steer: v.steerAngle || 0, wheelie: v.wp || 0, sport: !!(v.isKamikaze || v.isDragon || v.isGsxr || v.isDucati), lean: remoteLean }, dt);
        if (rp.tag) {
          rp.tag.visible = true;
          rp.tag.position.set(v.x, drawY + (v.type === 'bus' ? 3.7 : isMoto ? 2.3 : 2.55), v.z);
          updateNameTag(rp.tag, rp.nick, rp.color, rp.isHost, rp.hp);
        }
      }
    }
  }

  /* 3. Paso 2: actualizar pasajeros remotos (en nuestro P.veh o en el vehículo de otro jugador) y peatones */
  for (const rp of _remotes.values()) {
    if (!rp.hasState || !rp.m || rp.inside !== curInside) continue;
    const isDriving = !rp.rideTarget && rp.vehTarget && rp.vehTarget.t && curInside < 0;
    if (isDriving) continue;

    if (rp.vehObj) disposeRemoteVehicle(rp);

    const rt = rp.rideTarget;
    if (rt && curInside < 0) {
      if (rp._lastRidePh !== rt.ph) {
        rp._lastRidePh = rt.ph;
        rp._rideAnimT = 0;
      } else {
        rp._rideAnimT += dt;
      }

      if (rt.ph === 'seated' || rt.ph === 'exitOpenDoor') {
        const driverVeh = (rt.d === MP.myId)
          ? (GameState.G.inside < 0 ? GameState.P.veh : null)
          : (_remotes.get(rt.d)?.vehObj || null);
        if (driverVeh) {
          const geo = getPassengerSeatGeo(driverVeh, rt.s || 1);
          rp.x = geo.seatWorldX;
          rp.y = geo.seatWorldY;
          rp.z = geo.seatWorldZ;
          rp.a = geo.seatYaw;
          rp.m.visible = true;
          rp.m.position.set(rp.x, rp.y, rp.z);
          rp.m.rotation.order = 'YXZ';
          rp.m.rotation.set(geo.seatPitch, geo.seatYaw, geo.seatRoll);
          rp.m.scale.setScalar(geo.spec.baseScale * PERSON_SCALE);
          if (rp.gunM) rp.gunM.visible = false;
          if (rp.batM) rp.batM.visible = false;
          animateHumanoid(rp.m, geo.isMoto ? 'sit_moto' : 'sit_car', { steer: geo.isMoto ? (driverVeh.steerAngle || 0) * 0.35 : 0 }, dt);
          if (rp.tag) {
            const dGroundY = onSlab(driverVeh.x, driverVeh.z);
            const dDrawY = driverVeh.airborne ? (driverVeh.y != null ? driverVeh.y : dGroundY) : Math.max(dGroundY, driverVeh.y != null ? driverVeh.y : dGroundY);
            const roofOff = driverVeh.type === 'bus' ? 3.7 : geo.isMoto ? 2.3 : 2.55;
            const seatExtra = (rt.s | 0) <= 1 ? 0.58 : 0.96;
            rp.tag.visible = true;
            rp.tag.position.set(geo.seatWorldX, dDrawY + roofOff + seatExtra, geo.seatWorldZ);
            updateNameTag(rp.tag, rp.nick, rp.color, rp.isHost, rp.hp);
          }
          continue;
        }
      }

      /* Fases de transición (abrir puerta, subir, bajar, cerrar puerta) */
      const distSqR = (rp.tx - rp.x) ** 2 + (rp.tz - rp.z) ** 2;
      if (distSqR > 784) {
        rp.x = rp.tx; rp.y = rp.ty; rp.z = rp.tz; rp.a = rp.ta;
      } else {
        rp.x += (rp.tx - rp.x) * kPos;
        rp.y += (rp.ty - rp.y) * kPos;
        rp.z += (rp.tz - rp.z) * kPos;
        rp.a = lerpAngle(rp.a, rp.ta, kAng);
      }
      rp.m.visible = true;
      rp.m.position.set(rp.x, rp.y, rp.z);
      rp.m.rotation.order = 'YXZ';
      rp.m.rotation.set(0, rp.a, 0);
      rp.m.scale.setScalar(PERSON_SCALE);
      if (rp.gunM) rp.gunM.visible = false;
      if (rp.batM) rp.batM.visible = false;
      const arm = rt.a === 'L' ? 'L' : 'R';
      const isMotoR = !!rt.m;
      if (rt.ph === 'openDoor') {
      } else if (rt.ph === 'board') {
        animateHumanoid(rp.m, isMotoR ? 'sit_moto' : 'clip', isMotoR ? { steer: 0 } : { clip: arm === 'R' ? 'CarEnterR' : 'CarEnterL', t: Math.min(0.43, rp._rideAnimT) }, dt);
      } else if (rt.ph === 'exit') {
        animateHumanoid(rp.m, isMotoR ? 'walk' : 'clip', isMotoR ? { ph: rp._rideAnimT * 8, speed: 4.0, lockArmR: false } : { clip: arm === 'R' ? 'CarExitR' : 'CarExitL', t: Math.min(0.43, rp._rideAnimT) }, dt);
      } else if (rt.ph === 'closeDoor') {
      } else {
        animateHumanoid(rp.m, isMotoR ? 'sit_moto' : 'sit_car', { steer: 0 }, dt);
      }
      if (rp.tag) {
        rp.tag.visible = true;
        rp.tag.position.set(rp.x, rp.y + 2.45 * PERSON_SCALE + 0.35, rp.z);
        updateNameTag(rp.tag, rp.nick, rp.color, rp.isHost, rp.hp);
      }
      continue;
    }

    rp._lastRidePh = '';
    rp._rideAnimT = 0;

    /* Jugador remoto a pie */
    const prevX = rp.x, prevZ = rp.z;
    const distSq = (rp.tx - rp.x) ** 2 + (rp.tz - rp.z) ** 2;
    if (distSq > 784) {
      rp.x = rp.tx; rp.y = rp.ty; rp.z = rp.tz; rp.a = rp.ta;
    } else {
      rp.x += (rp.tx - rp.x) * kPos;
      rp.y += (rp.ty - rp.y) * kPos;
      rp.z += (rp.tz - rp.z) * kPos;
      rp.a = lerpAngle(rp.a, rp.ta, kAng);
    }

    const groundY = curInside >= 0 ? rp.y : Math.max(onSlab(rp.x, rp.z), rp.y);
    rp.m.visible = true;
    rp.m.scale.setScalar(PERSON_SCALE);
    rp.m.position.set(rp.x, groundY, rp.z);
    rp.m.rotation.set(0, rp.a, 0);

    /* Mostrar arma o bate equipado */
    const hasGun = !!rp.cur;
    const hasBat = !hasGun && (rp.hold === 'bate' || rp.hold === 'bat');
    if (rp.gunM) {
      rp.gunM.visible = hasGun;
      if (hasGun && rp.gunBox) {
        const longGun = rp.cur === 'ak' || rp.cur === 'esc';
        rp.gunBox.scale.set(0.055, 0.09, longGun ? 0.68 : rp.cur === 'smg' ? 0.42 : 0.28);
        rp.gunBox.position.set(0, 0.06, longGun ? 0.26 : 0.12);
      }
    }
    if (rp.batM) rp.batM.visible = hasBat;

    const moveSpd = dt > 0.001 ? Math.hypot(rp.x - prevX, rp.z - prevZ) / dt : 0;
    const isMoving = moveSpd > 0.45;
    const isRunning = moveSpd > 5.2;
    const longGun = rp.cur === 'ak' || rp.cur === 'esc';

    rp._animT = (rp._animT || 0) + dt;
    if (rp._hipFireT > 0) rp._hipFireT = Math.max(0, rp._hipFireT - dt);
    const wantAim = hasGun && !!rp.aiming;
    const wantReady = hasGun && (wantAim || (rp._hipFireT || 0) > 0);
    rp._aimPoseT = (rp._aimPoseT || 0) + ((wantAim ? 1 : 0) - (rp._aimPoseT || 0)) * (1 - Math.exp(-13 * dt));
    if (rp._aimPoseT < 1e-4) rp._aimPoseT = 0;
    rp._readyPoseT = (rp._readyPoseT || 0) + ((wantReady ? 1 : 0) - (rp._readyPoseT || 0)) * (1 - Math.exp(-(wantReady ? 18 : 7.5) * dt));
    if (rp._readyPoseT < 1e-4) rp._readyPoseT = 0;

    const lockL = longGun || (hasGun && (wantReady || rp._readyPoseT > 0.05));
    const lockR = longGun || (hasGun && (wantAim || rp._aimPoseT > 0.02));

    if (rp.punchT > 0) {
      rp.punchT = Math.max(0, rp.punchT - dt);
      _animPunch.u = 1 - rp.punchT / 0.42;
      _animPunch.side = rp.punchSide;
      _animPunch.isMoving = isMoving;
      _animPunch.pitch = 0;
      animateHumanoid(rp.m, rp.punchKind === 'bat' ? 'bat' : 'punch', _animPunch, dt);
    } else if (isMoving) {
      rp.ph += dt * (isRunning ? 10.5 : 6.4);
      _animWalk.ph = rp.ph;
      _animWalk.speed = cl(moveSpd, 1.5, 9.5);
      _animWalk.lockArmL = lockL;
      _animWalk.lockArmR = lockR;
      animateHumanoid(rp.m, isRunning ? 'run' : 'walk', _animWalk, dt);
    } else {
      _animIdle.noArm = false;
      _animIdle.lockArmL = lockL;
      _animIdle.lockArmR = lockR;
      animateHumanoid(rp.m, 'idle', _animIdle, dt);
    }

    if (hasGun) {
      try {
        applyWeaponAim(rp.m, rp.cur, {
          aimT: rp._aimPoseT,
          readyT: Math.max(rp._readyPoseT, rp._aimPoseT),
          isMoving,
          time: rp._animT
        }, dt);
      } catch (_) {}
    }

    if (rp.tag) {
      rp.tag.visible = true;
      rp.tag.position.set(rp.x, groundY + 2.45 * PERSON_SCALE + 0.35, rp.z);
      updateNameTag(rp.tag, rp.nick, rp.color, rp.isHost, rp.hp);
    }
  }

  _mpStepFrame++;
}
