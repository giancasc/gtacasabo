/* ===== src/offroadRaces.js — Circuito Off-Road Casabó: 3 Rivales NPC (Dap), Panel estilo Los Diablos Custom y Carreras Multijugador ===== */
import { GameState, cl, PERSON_SCALE, registerResetHandler } from './state.js';
import { W2, WORLD_ROOT } from './graphics.js';
import { onSlab, label } from './world.js';
import { getVehicleSeatSpec, getVehicleSeatWorldPose } from './physics.js';
import { animateHumanoid } from './humanoid.js';
import { spawnVeh } from './entities/vehicleModels.js';
import { getVehicleDisplayName } from './entities/carjack.js';
import {
  endJ, cancelStreetRace, isStreetRaceActive,
  getBuberState, cancelBuberRide, activityHudState
} from './activities.js';
import { MP, isMultiplayerActive } from './multiplayer.js';
import {
  OFFROAD_TRACK_LOOP,
  OFFROAD_TRACK_LENGTH,
  OFFROAD_CHECKPOINTS,
  OFFROAD_START_LINE,
  OFFROAD_TRACK_WIDTH,
  OFFROAD_GRID_SLOTS,
  OFFROAD_NPC_SPOTS,
  OFFROAD_BOOTH_SPOT,
  OFFROAD_RAMPS
} from './offroadCircuitData.js';
import {
  initOffroadTrailer,
  updateOffroadTrailer,
  resetOffroadTrailer,
  getOffroadTrailer,
  attachBike,
  setDoorOpen
} from './offroadTrailer.js';
import {
  initOffroadTrailerHeist,
  updateOffroadTrailerHeist,
  resetOffroadTrailerHeist,
  isHeistActive,
  isTrailerAtPaddock,
  getTowTruck
} from './offroadTrailerHeist.js';
import {
  initOffroadStaging,
  startOffroadStaging,
  updateOffroadStaging,
  cancelOffroadStaging,
  isOffroadStagingActive,
  getOffroadStagingState,
  getOffroadStagingStatusText
} from './offroadStaging.js';

const STORAGE_KEY = 'gtac_offroad_races_v1';
const OFFROAD_PLAYER_VEH_RADIUS = 45;
const OFFROAD_BOOTH_RANGE = 5.8;
const OFFROAD_RESULT_DUR = 6.5;
const MP_PODIUM_PRIZES = [8000, 4000, 2000];
const OFFROAD_COURTESY_CAR_SPOT = { x: -194.2, z: 300.5, a: -0.14 };

const OFFROAD_LEVEL_DEFS = [
  {
    level: 1,
    id: 'offroad_lvl1',
    diffLabel: 'FÁCIL',
    diffBg: '#16a34a',
    rivalName: 'Tomi',
    bikeLabel: 'Lifan Dynamic 125',
    shortBike: 'Lifan 125',
    vehType: 'moto',
    laps: 2,
    prize: 3000,
    targetSpeed: 24,
    accel: 12.8,
    shirt: 0xea580c,
    pants: 0x1e293b,
    skin: 0xf1c27d,
    hairCol: 0x2b1d14,
    style: 'hoodie',
    hair: 1
  },
  {
    level: 2,
    id: 'offroad_lvl2',
    diffLabel: 'MEDIO',
    diffBg: '#d97706',
    rivalName: 'Braian',
    bikeLabel: 'Supermoto 450',
    shortBike: 'Supermoto 450',
    vehType: 'supermoto',
    laps: 2,
    prize: 7500,
    targetSpeed: 30,
    accel: 15.8,
    shirt: 0xdc2626,
    pants: 0x111827,
    skin: 0xd49b6a,
    hairCol: 0x141414,
    style: 'jacket',
    hair: 2
  },
  {
    level: 3,
    id: 'offroad_lvl3',
    diffLabel: 'DIFÍCIL',
    diffBg: '#dc2626',
    rivalName: 'El Diablo',
    bikeLabel: 'Moto Dragon',
    shortBike: 'Moto Dragon',
    vehType: 'dragon',
    laps: 2,
    prize: 15000,
    targetSpeed: 36,
    accel: 19.2,
    shirt: 0x111111,
    pants: 0x18181b,
    skin: 0xc68642,
    hairCol: 0x0a0a0a,
    style: 'jacket',
    hair: 3
  }
];

/* ===== Dependencias inyectadas desde main.js ===== */
let _person = null;
let _say = () => {};
let _snd = () => {};
let _sms = () => {};
let _fade = null;

let _inited = false;
let _keysBound = false;
let _mpUnsub = null;
let _lastDrivenPlayerVeh = null;
let _courtesyCar = null;
let _ownedJobHud = false;

/* ===== Persistencia localStorage ===== */
let _storeCache = null;

function loadOffroadStore() {
  if (_storeCache) return _storeCache;
  const fallback = {
    won: { 1: false, 2: false, 3: false },
    bestTime: { 1: null, 2: null, 3: null }
  };
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        if (parsed.won && typeof parsed.won === 'object') {
          for (const lvl of [1, 2, 3]) {
            fallback.won[lvl] = !!parsed.won[lvl];
          }
        }
        if (parsed.bestTime && typeof parsed.bestTime === 'object') {
          for (const lvl of [1, 2, 3]) {
            const bt = Number(parsed.bestTime[lvl]);
            fallback.bestTime[lvl] = Number.isFinite(bt) && bt > 0 ? bt : null;
          }
        }
      }
    }
  } catch (_) {}
  _storeCache = fallback;
  return _storeCache;
}

function saveOffroadStore() {
  if (!_storeCache) return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(_storeCache));
  } catch (_) {}
}

/* ===== Estado de NPCs del paddock y carreras activas ===== */
const _entries = []; // [{ def, spot, npc, veh, respawnT }]
const _entriesByLvl = new Map();
const _postRaceBraking = [];
const _farewellNpcs = [];

const _race = {
  active: false,
  mode: null,          // 'solo' | 'mp'
  phase: 'idle',       // 'idle' | 'countdown' | 'racing' | 'finished'
  level: 0,
  entry: null,
  playerVeh: null,
  rivalVeh: null,
  totalLaps: 2,
  lap: 1,
  cpIdx: 0,
  rivalLap: 1,
  rivalCpIdx: 0,
  cdTimer: 0,
  lastCdInt: 0,
  startAtMs: 0,
  startSlotX: 0,
  startSlotZ: 0,
  startSlotA: 0,
  rivalStartX: 0,
  rivalStartZ: 0,
  rivalStartA: 0,
  goFlashT: 0,
  elapsed: 0,
  prevPX: 0,
  prevPZ: 0,
  prevRX: 0,
  prevRZ: 0,
  playerLoopDist: 0,
  rivalLoopDist: 0,
  rivalPrevSlope: 0,
  rivalStuckT: 0,
  rivalLastAdvX: 0,
  rivalLastAdvZ: 0,
  place: 1,
  totalRacers: 2,
  standings: [],
  mpLobbyId: 0,
  mpFinishedLocal: false,
  mpRewardedLobbyId: 0,
  resultText: '',
  resultT: 0,
  won: false
};

/* ===== Marcadores 3D de Checkpoints Off-Road ===== */
let _cpActiveGrp = null;
let _cpActiveRing = null;
let _cpActiveBeam = null;
let _cpActiveChevron = null;
let _cpPreviewGrp = null;
let _cpPreviewRing = null;
let _cpPreviewBeam = null;
let _cpAnimT = 0;

/* ===== UI Panel estilo Los Diablos Custom + HUD MP + Podium + Invite ===== */
let _panelEl = null;
let _selectedMpLaps = 2;
let _mpHudEl = null;
let _podiumEl = null;
let _podiumTimer = null;
let _inviteEl = null;
let _inviteTimer = null;
let _inviteLobbyId = 0;

const _seatPoseTmp = { spec: null, x: 0, y: 0, z: 0, pitch: 0, yaw: 0, roll: 0 };

/* ===== Utilidades matemáticas ===== */
function wrapAng(a) {
  let x = (a || 0) % (Math.PI * 2);
  if (x > Math.PI) x -= Math.PI * 2;
  else if (x < -Math.PI) x += Math.PI * 2;
  return x;
}

function formatMoney(n) {
  return '$' + Math.max(0, Math.floor(n || 0)).toLocaleString('es-UY');
}

function formatTime(sec) {
  const s = Math.max(0, Number.isFinite(sec) ? sec : 0);
  if (s >= 60) {
    const m = Math.floor(s / 60);
    const rem = s - m * 60;
    return m + ':' + (rem < 10 ? '0' : '') + rem.toFixed(1);
  }
  return s.toFixed(1) + 's';
}

function projectPointOnSeg(px, pz, ax, az, bx, bz) {
  const abx = bx - ax;
  const abz = bz - az;
  const ab2 = abx * abx + abz * abz;
  let t = 0;
  if (ab2 > 1e-8) {
    t = cl(((px - ax) * abx + (pz - az) * abz) / ab2, 0, 1);
  }
  const cx = ax + abx * t;
  const cz = az + abz * t;
  const dx = px - cx;
  const dz = pz - cz;
  return { x: cx, z: cz, t, d2: dx * dx + dz * dz };
}

function didCrossCircle(ax, az, bx, bz, cx, cz, r) {
  const r2 = r * r;
  const dx0 = bx - cx;
  const dz0 = bz - cz;
  if (dx0 * dx0 + dz0 * dz0 <= r2) return true;
  const p = projectPointOnSeg(cx, cz, ax, az, bx, bz);
  return p.d2 <= r2;
}

function sampleLoopAtDist(dist) {
  const loop = OFFROAD_TRACK_LOOP;
  const total = OFFROAD_TRACK_LENGTH || 1;
  if (!Array.isArray(loop) || loop.length < 2) {
    return { x: OFFROAD_START_LINE.x, z: OFFROAD_START_LINE.z, tx: OFFROAD_START_LINE.dirX, tz: OFFROAD_START_LINE.dirZ };
  }
  let d = dist % total;
  if (d < 0) d += total;

  /* Búsqueda binaria sobre cumDist */
  let lo = 0;
  let hi = loop.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if ((loop[mid].cumDist || 0) <= d) lo = mid;
    else hi = mid - 1;
  }
  const a = loop[lo];
  const nextIdx = (lo + 1) % loop.length;
  const b = loop[nextIdx];
  const d0 = a.cumDist || 0;
  const d1 = nextIdx === 0 ? total : (b.cumDist || total);
  const span = Math.max(1e-4, d1 - d0);
  const t = cl((d - d0) / span, 0, 1);
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const len = Math.hypot(dx, dz) || 1;
  return {
    x: a.x + dx * t,
    z: a.z + dz * t,
    tx: dx / len,
    tz: dz / len
  };
}

function projectOntoLoop(px, pz, hintDist = -1) {
  const loop = OFFROAD_TRACK_LOOP;
  const total = OFFROAD_TRACK_LENGTH || 1;
  if (!Array.isArray(loop) || loop.length < 2) {
    return { dist: 0, x: px, z: pz, d2: 0 };
  }
  let bestScore = Infinity;
  let bestDist = 0;
  let bestX = px;
  let bestZ = pz;
  let bestD2 = Infinity;

  for (let i = 0; i < loop.length; i++) {
    const a = loop[i];
    const nextIdx = (i + 1) % loop.length;
    const b = loop[nextIdx];
    const p = projectPointOnSeg(px, pz, a.x, a.z, b.x, b.z);
    const d0 = a.cumDist || 0;
    const d1 = nextIdx === 0 ? total : (b.cumDist || total);
    const prog = d0 + Math.max(0, d1 - d0) * p.t;

    let score = p.d2;
    if (hintDist >= 0) {
      let dd = Math.abs(prog - hintDist);
      if (dd > total * 0.5) dd = total - dd;
      if (dd > 70) score += (dd - 70) * 15.0;
    }
    if (score < bestScore) {
      bestScore = score;
      bestDist = prog >= total ? prog - total : prog;
      bestX = p.x;
      bestZ = p.z;
      bestD2 = p.d2;
    }
  }
  return { dist: bestDist, x: bestX, z: bestZ, d2: bestD2 };
}

function getCpList() {
  return Array.isArray(OFFROAD_CHECKPOINTS) ? OFFROAD_CHECKPOINTS : [];
}

function getNextCp(cpIdx) {
  const cps = getCpList();
  if (!cps.length) return OFFROAD_START_LINE;
  return cps[cl(cpIdx | 0, 0, cps.length - 1)];
}

function computeProgressScore(lap, cpIdx, x, z) {
  const cps = getCpList();
  const cpCount = Math.max(1, cps.length);
  const tgt = getNextCp(cpIdx);
  const dNext = tgt ? Math.hypot((tgt.x || 0) - x, (tgt.z || 0) - z) : 0;
  return ((lap - 1) * cpCount + cpIdx) * 10000 - dNext;
}

/* ===== Utilidades de vehículos y NPCs ===== */
function groundY(x, z, refY) {
  return onSlab(x, z, refY);
}

function placeVehicleClean(v, x, z, a) {
  if (!v) return;
  const y = groundY(x, z);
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
  v.squat = 0;
  v.squatVel = 0;
  v.wl = 0;
  v.wp = 0;
  v.wpVel = 0;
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

function seatPlayerInVehicleImmediate(veh, yaw) {
  const { P, runtime, input } = GameState;
  P.enteringVeh = null;
  P.exitingVeh = null;
  P.carjack = null;
  P.doorAction = null;
  P.passenger = null;
  P.veh = veh;
  P.lastVeh = veh;
  _lastDrivenPlayerVeh = veh;
  P.x = veh.x;
  P.z = veh.z;
  P.y = groundY(veh.x, veh.z);
  P.a = yaw;
  P.vx = 0;
  P.vz = 0;
  P.vy = 0;
  input.camYaw = yaw;

  const pm = runtime.pm;
  if (pm) {
    const spec = getVehicleSeatSpec(veh);
    const pose = getVehicleSeatWorldPose(veh, spec.lx, spec.lz);
    pm.position.set(pose.x, pose.y, pose.z);
    pm.rotation.order = 'YXZ';
    pm.rotation.set(pose.pitch, pose.yaw, pose.roll);
    pm.scale.setScalar(spec.baseScale * PERSON_SCALE);
    pm.visible = !input.fp;
  }
}

function seatNpcOnMoto(npc, veh, dt) {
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

function isEligiblePlayerOffroadVeh(v) {
  if (!v || v.destroyed || v.flipped) return false;
  if (v._raceLocked || v._isRaceRivalCar || v._isOffroadRivalBike || v._isOffroadTowTruck || v._inTrailer || v._inOffroadTrailer) return false;
  if (typeof getTowTruck === 'function' && v === getTowTruck()) return false;
  if (v.npcDriven || v.locked) return false;
  if (v.type === 'bus' || v.bike) return false;
  return true;
}

function ensurePaddockCourtesyCar() {
  if (
    _courtesyCar &&
    isEligiblePlayerOffroadVeh(_courtesyCar) &&
    Math.hypot(_courtesyCar.x - OFFROAD_BOOTH_SPOT.x, _courtesyCar.z - OFFROAD_BOOTH_SPOT.z) <= OFFROAD_PLAYER_VEH_RADIUS
  ) {
    return _courtesyCar;
  }
  const sp = OFFROAD_COURTESY_CAR_SPOT;
  const carVeh = spawnVeh('car', sp.x, sp.z, sp.a, { sport: true });
  placeVehicleClean(carVeh, sp.x, sp.z, sp.a);
  carVeh._offroadCourtesyCar = true;
  carVeh._netId = 'offroad_paddock_car_' + Date.now();
  _courtesyCar = carVeh;
  return carVeh;
}

function findPlayerOffroadVeh(allowLoaner = false) {
  const { P, world } = GameState;
  if (isEligiblePlayerOffroadVeh(P.veh)) return P.veh;

  const refX = P.x;
  const refZ = P.z;
  const lastV = P.lastVeh || _lastDrivenPlayerVeh;
  if (isEligiblePlayerOffroadVeh(lastV)) {
    if (Math.hypot(lastV.x - refX, lastV.z - refZ) <= OFFROAD_PLAYER_VEH_RADIUS) {
      return lastV;
    }
  }

  let bestVeh = null;
  let bestD = OFFROAD_PLAYER_VEH_RADIUS;
  const vehs = (world && world.vehs) || [];
  for (let i = 0; i < vehs.length; i++) {
    const v = vehs[i];
    if (!isEligiblePlayerOffroadVeh(v)) continue;
    const d = Math.hypot(v.x - refX, v.z - refZ);
    if (d <= bestD) {
      bestD = d;
      bestVeh = v;
    }
  }

  if (bestVeh) return bestVeh;
  if (allowLoaner) {
    return ensurePaddockCourtesyCar();
  }
  return null;
}

function spawnPaddockBike(def, spot) {
  const veh = spawnVeh(def.vehType, spot.bikeX, spot.bikeZ, spot.bikeA);
  placeVehicleClean(veh, spot.bikeX, spot.bikeZ, spot.bikeA);
  veh._raceLocked = true;
  veh.npcDriven = false;
  veh._npcMounted = false;
  veh._lightsOffUntilMounted = true;
  veh._isOffroadRivalBike = true;
  veh._offroadStagingManaged = false;
  veh._offroadLevel = def.level;
  veh._raceCarLabel = def.bikeLabel;
  veh._netId = 'offroad_bike_lvl' + def.level + '_' + Date.now();
  if (typeof attachBike === 'function') {
    attachBike(def.level, veh);
  }
  return veh;
}

function restoreEntryToPaddock(entry, forceFreshBike = false) {
  if (!entry) return;
  const { def, spot, npc } = entry;
  entry.respawnT = 0;

  if (forceFreshBike || !entry.veh || !entry.veh._isOffroadRivalBike || entry.veh.destroyed) {
    entry.veh = spawnPaddockBike(def, spot);
  } else {
    entry.veh._offroadStagingManaged = false;
    placeVehicleClean(entry.veh, spot.bikeX, spot.bikeZ, spot.bikeA);
    entry.veh._raceLocked = true;
    entry.veh.npcDriven = false;
    entry.veh._npcMounted = false;
    entry.veh._lightsOffUntilMounted = true;
    entry.veh._isOffroadRivalBike = true;
    entry.veh._offroadLevel = def.level;
    entry.veh._raceCarLabel = def.bikeLabel;
    if (typeof attachBike === 'function') {
      attachBike(def.level, entry.veh);
    }
  }

  if (npc) {
    const ny = groundY(spot.npcX, spot.npcZ);
    npc.raceActive = false;
    npc._offroadControlled = false;
    npc.hp = 100;
    npc.dead = 0;
    npc.dn = 0;
    npc.vx = 0;
    npc.vz = 0;
    npc.x = spot.npcX;
    npc.z = spot.npcZ;
    npc.hx = spot.npcX;
    npc.hz = spot.npcZ;
    npc.face = spot.npcA;
    npc.raceVeh = entry.veh;
    if (npc.m) {
      npc.m.visible = true;
      npc.m.position.set(spot.npcX, ny, spot.npcZ);
      npc.m.rotation.order = 'YXZ';
      npc.m.rotation.set(0, spot.npcA, 0);
      npc.m.scale.setScalar(PERSON_SCALE);
    }
    if (npc.lb) {
      npc.lb.position.set(spot.npcX, ny + 2.4 * PERSON_SCALE, spot.npcZ);
      npc.lb.visible = true;
    }
  }
}

function spawnPaddockNpcs() {
  if (_entries.length > 0) return true;
  const world = GameState.world;
  if (!world || !Array.isArray(world.npcs) || !Array.isArray(world.vehs)) return false;
  if (!_person) return false;
  if (!Array.isArray(OFFROAD_NPC_SPOTS) || OFFROAD_NPC_SPOTS.length < 3) return false;

  for (let i = 0; i < OFFROAD_LEVEL_DEFS.length; i++) {
    const def = OFFROAD_LEVEL_DEFS[i];
    const spot = OFFROAD_NPC_SPOTS.find(s => s.level === def.level) || OFFROAD_NPC_SPOTS[i];
    if (!spot) continue;

    const veh = spawnPaddockBike(def, spot);
    const ny = groundY(spot.npcX, spot.npcZ);
    const npcMesh = _person(def.shirt, def.pants, def.skin, WORLD_ROOT, {
      style: def.style,
      hair: def.hair,
      hairCol: def.hairCol
    });
    npcMesh.position.set(spot.npcX, ny, spot.npcZ);
    npcMesh.rotation.set(0, spot.npcA, 0);
    npcMesh.scale.setScalar(PERSON_SCALE);

    const npcLabel = label(
      '🏁 Lvl ' + def.level + ' · ' + def.shortBike,
      spot.npcX,
      ny + 2.4 * PERSON_SCALE,
      spot.npcZ,
      0.14,
      WORLD_ROOT
    );

    const npc = {
      m: npcMesh,
      lb: npcLabel,
      x: spot.npcX,
      z: spot.npcZ,
      hx: spot.npcX,
      hz: spot.npcZ,
      face: spot.npcA,
      pace: 0,
      ax: 0,
      dir: 1,
      ph: 0,
      hp: 100,
      dead: 0,
      dn: 0,
      vx: 0,
      vz: 0,
      _terminalWaiter: 1,
      _netId: 'offroad_npc_lvl' + def.level,
      offroadRival: true,
      offroadLevel: def.level,
      offroadName: def.rivalName,
      offroadBikeLabel: def.bikeLabel,
      offroadDiffLabel: def.diffLabel,
      raceActive: false,
      raceVeh: veh
    };
    world.npcs.push(npc);

    const entry = { def, spot, npc, veh, respawnT: 0 };
    _entries.push(entry);
    _entriesByLvl.set(def.level, entry);
  }
  ensurePaddockCourtesyCar();
  return true;
}

/* ===== 3D Checkpoint Beacons ===== */
function ensureCheckpointMeshes() {
  if (_cpActiveGrp) return;

  _cpActiveGrp = new THREE.Group();
  _cpActiveRing = new THREE.Mesh(
    new THREE.RingGeometry(5.6, 7.0, 40),
    new THREE.MeshBasicMaterial({
      color: 0xff9500,
      transparent: true,
      opacity: 0.82,
      depthWrite: false,
      fog: false,
      side: THREE.DoubleSide
    })
  );
  _cpActiveRing.rotation.x = -Math.PI / 2;
  _cpActiveBeam = new THREE.Mesh(
    new THREE.CylinderGeometry(1.0, 1.8, 22, 16, 1, true),
    new THREE.MeshBasicMaterial({
      color: 0xff9500,
      transparent: true,
      opacity: 0.25,
      depthWrite: false,
      fog: false,
      side: THREE.DoubleSide
    })
  );
  _cpActiveBeam.position.y = 11;
  _cpActiveChevron = new THREE.Mesh(
    new THREE.ConeGeometry(1.55, 2.7, 4),
    new THREE.MeshBasicMaterial({
      color: 0xffd54a,
      transparent: true,
      opacity: 0.90,
      depthWrite: false,
      fog: false
    })
  );
  _cpActiveChevron.rotation.x = Math.PI;
  _cpActiveChevron.position.y = 8.4;
  _cpActiveGrp.add(_cpActiveRing, _cpActiveBeam, _cpActiveChevron);
  _cpActiveGrp.visible = false;
  W2.add(_cpActiveGrp);

  _cpPreviewGrp = new THREE.Group();
  _cpPreviewRing = new THREE.Mesh(
    new THREE.RingGeometry(4.6, 5.6, 32),
    new THREE.MeshBasicMaterial({
      color: 0xffb74d,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
      fog: false,
      side: THREE.DoubleSide
    })
  );
  _cpPreviewRing.rotation.x = -Math.PI / 2;
  _cpPreviewBeam = new THREE.Mesh(
    new THREE.CylinderGeometry(0.6, 0.9, 12, 12, 1, true),
    new THREE.MeshBasicMaterial({
      color: 0xffb74d,
      transparent: true,
      opacity: 0.13,
      depthWrite: false,
      fog: false,
      side: THREE.DoubleSide
    })
  );
  _cpPreviewBeam.position.y = 6;
  _cpPreviewGrp.add(_cpPreviewRing, _cpPreviewBeam);
  _cpPreviewGrp.visible = false;
  W2.add(_cpPreviewGrp);
}

function hideCheckpointMeshes() {
  if (_cpActiveGrp) _cpActiveGrp.visible = false;
  if (_cpPreviewGrp) _cpPreviewGrp.visible = false;
}

function updateCheckpointMeshes(dt) {
  /* La contrarreloj reutiliza los mismos marcadores */
  const st = _tt.on ? { cpIdx: _tt.cpIdx, lap: 1, totalLaps: 1 } : _race;
  const show = (_tt.on || (_race.active && (_race.phase === 'countdown' || _race.phase === 'racing'))) && GameState.G.inside < 0;
  if (!show) {
    hideCheckpointMeshes();
    return;
  }
  ensureCheckpointMeshes();
  const cps = getCpList();
  if (!cps.length) {
    hideCheckpointMeshes();
    return;
  }

  _cpAnimT += dt;
  const activeIdx = cl(st.cpIdx | 0, 0, cps.length - 1);
  const cp = cps[activeIdx];
  const isLapFinish = activeIdx === cps.length - 1;
  const isFinalFinish = isLapFinish && st.lap >= st.totalLaps;

  if (cp && Number.isFinite(cp.x) && Number.isFinite(cp.z)) {
    const cy = groundY(cp.x, cp.z);
    _cpActiveGrp.visible = true;
    _cpActiveGrp.position.set(cp.x, cy, cp.z);
    const pulse = Math.sin(_cpAnimT * 4.8);
    const ringHex = isFinalFinish ? 0x22c55e : isLapFinish ? 0xfacc15 : 0xff9500;
    _cpActiveRing.material.color.setHex(ringHex);
    _cpActiveBeam.material.color.setHex(ringHex);
    _cpActiveRing.position.y = 0.22;
    const sc = 1 + pulse * 0.11;
    _cpActiveRing.scale.set(sc, sc, 1);
    _cpActiveRing.material.opacity = 0.72 + pulse * 0.14;
    _cpActiveBeam.material.opacity = isFinalFinish ? (0.34 + pulse * 0.08) : (0.22 + pulse * 0.06);
    _cpActiveChevron.position.y = 8.4 + Math.sin(_cpAnimT * 4.5) * 0.75;
    _cpActiveChevron.rotation.y = _cpAnimT * 2.1;
  } else {
    _cpActiveGrp.visible = false;
  }

  let nextIdx = -1;
  if (activeIdx + 1 < cps.length) {
    nextIdx = activeIdx + 1;
  } else if (st.lap < st.totalLaps) {
    nextIdx = 0;
  }
  const preview = nextIdx >= 0 ? cps[nextIdx] : null;
  if (preview && Number.isFinite(preview.x) && Number.isFinite(preview.z)) {
    const py = groundY(preview.x, preview.z);
    _cpPreviewGrp.visible = true;
    _cpPreviewGrp.position.set(preview.x, py, preview.z);
    _cpPreviewRing.position.y = 0.18;
  } else {
    _cpPreviewGrp.visible = false;
  }
}

/* ===== Validación e inicio de Carrera Solitario (2 vueltas) ===== */
export function canStartOffroadSoloRace(level) {
  spawnPaddockNpcs();
  const { G, SH, race } = GameState;
  if (G.paused || G.busy || SH.open) {
    return { ok: false, reason: 'No podés iniciar la carrera ahora' };
  }
  if (G.inside >= 0) {
    return { ok: false, reason: '🏁 Salí al exterior para correr en el circuito' };
  }
  if (_race.active || isOffroadStagingActive() || isStreetRaceActive() || (race && race.phase && race.phase !== 'idle' && race.phase !== 'finished')) {
    return { ok: false, reason: '🏁 Ya hay una carrera en curso' };
  }
  if ((typeof isHeistActive === 'function' && isHeistActive()) || (typeof isTrailerAtPaddock === 'function' && !isTrailerAtPaddock())) {
    return { ok: false, reason: '🚨 ¡Devolvé el tráiler con las motos al circuito para correr!' };
  }
  const entry = _entriesByLvl.get(Number(level) || 1);
  if (!entry) {
    return { ok: false, reason: '🏁 Rival off-road no disponible' };
  }
  const veh = findPlayerOffroadVeh(true);
  if (!veh) {
    return { ok: false, reason: '🏍️ Traé una moto o auto cerca del circuito para correr' };
  }
  return { ok: true, veh, entry };
}

function beginOffroadSoloCountdownFromStaging({ entry, playerVeh, rivalVeh, slot0, slot1, heading }) {
  if (!entry || !playerVeh || !rivalVeh) {
    cancelOffroadRace(true);
    return;
  }
  const def = entry.def;
  const npc = entry.npc;

  rivalVeh._offroadStagingManaged = false;
  rivalVeh._inTrailer = false;
  rivalVeh._inOffroadTrailer = false;
  rivalVeh._liftY = 0;
  rivalVeh._raceLocked = true;
  rivalVeh.npcDriven = true;
  rivalVeh._npcMounted = true;
  rivalVeh._lightsOffUntilMounted = false;
  rivalVeh._isOffroadRivalBike = true;

  if (GameState.P.veh !== playerVeh) {
    seatPlayerInVehicleImmediate(playerVeh, heading);
  }
  if (npc) {
    npc.raceActive = true;
    npc._offroadControlled = true;
    seatNpcOnMoto(npc, rivalVeh, 0.016);
  }

  _race.active = true;
  _race.mode = 'solo';
  _race.phase = 'countdown';
  _race.level = def.level;
  _race.entry = entry;
  _race.playerVeh = playerVeh;
  _race.rivalVeh = rivalVeh;
  _race.totalLaps = def.laps || 2;
  _race.lap = 1;
  _race.cpIdx = 0;
  _race.rivalLap = 1;
  _race.rivalCpIdx = 0;
  _race.cdTimer = 3.0;
  _race.lastCdInt = 3;
  _race.startAtMs = 0;
  _race.startSlotX = slot0.x;
  _race.startSlotZ = slot0.z;
  _race.startSlotA = heading;
  _race.rivalStartX = slot1.x;
  _race.rivalStartZ = slot1.z;
  _race.rivalStartA = heading;
  _race.goFlashT = 0;
  _race.elapsed = 0;
  _race.prevPX = playerVeh.x;
  _race.prevPZ = playerVeh.z;
  _race.prevRX = rivalVeh.x;
  _race.prevRZ = rivalVeh.z;
  _race.playerLoopDist = 0;
  _race.rivalLoopDist = 0;
  _race.rivalPrevSlope = 0;
  _race.rivalStuckT = 0;
  _race.rivalLastAdvX = rivalVeh.x;
  _race.rivalLastAdvZ = rivalVeh.z;
  _race.place = 1;
  _race.totalRacers = 2;
  _race.standings = [];
  _race.mpLobbyId = 0;
  _race.mpFinishedLocal = false;
  _race.resultText = '';
  _race.resultT = 0;
  _race.won = false;

  _snd('click');
  _say('🏁 ¡En la línea! Off-Road Lvl ' + def.level + ' vs ' + def.rivalName + ' (' + def.bikeLabel + ') · ' + _race.totalLaps + ' vueltas');
}

export function startOffroadSoloRace(level) {
  const chk = canStartOffroadSoloRace(level);
  if (!chk.ok) {
    _say(chk.reason || '🏁 No se puede iniciar la carrera off-road');
    _snd('locked');
    return false;
  }

  closeOffroadMenu();
  hideInviteBanner();
  hidePodiumOverlay();

  /* Cancelar actividades en curso */
  if (GameState.runtime.JB) endJ();
  const b = getBuberState();
  if (b.ride || b.phase === 'offer') cancelBuberRide(true);
  if (isStreetRaceActive()) cancelStreetRace(true);

  const entry = chk.entry;
  const def = entry.def;
  const playerVeh = chk.veh;

  /* Si el rival estaba esperando respawn (porque recién regaló su moto), generar bici nueva dentro del tráiler al instante */
  if (entry.respawnT > 0 || !entry.veh || !entry.veh._isOffroadRivalBike || entry.veh === playerVeh || entry.veh.destroyed) {
    restoreEntryToPaddock(entry, true);
  }
  const rivalVeh = entry.veh;

  _race.active = true;
  _race.mode = 'solo';
  _race.phase = 'staging';
  _race.level = def.level;
  _race.entry = entry;
  _race.playerVeh = playerVeh;
  _race.rivalVeh = rivalVeh;
  _race.totalLaps = def.laps || 2;
  _race.lap = 1;
  _race.cpIdx = 0;
  _race.rivalLap = 1;
  _race.rivalCpIdx = 0;
  _race.cdTimer = 0;
  _race.goFlashT = 0;
  _race.elapsed = 0;
  _race.place = 1;
  _race.totalRacers = 2;
  _race.standings = [];
  _race.mpLobbyId = 0;
  _race.mpFinishedLocal = false;
  _race.resultText = '';
  _race.resultT = 0;
  _race.won = false;

  const started = startOffroadStaging({
    entry,
    playerVeh,
    rivalVeh,
    onComplete: beginOffroadSoloCountdownFromStaging,
    onCancel: (silent, reason) => cancelOffroadRace(silent, reason)
  });

  if (!started) {
    const slot0 = OFFROAD_GRID_SLOTS[0] || { x: OFFROAD_START_LINE.x, z: OFFROAD_START_LINE.z, a: OFFROAD_START_LINE.heading };
    const slot1 = OFFROAD_GRID_SLOTS[1] || { x: slot0.x + 2.6, z: slot0.z, a: slot0.a };
    const heading = Number.isFinite(OFFROAD_START_LINE.heading) ? OFFROAD_START_LINE.heading : (slot0.a || 0);
    placeVehicleClean(playerVeh, slot0.x, slot0.z, heading);
    placeVehicleClean(rivalVeh, slot1.x, slot1.z, heading);
    seatPlayerInVehicleImmediate(playerVeh, heading);
    beginOffroadSoloCountdownFromStaging({ entry, playerVeh, rivalVeh, slot0, slot1, heading });
  }
  return true;
}

function finishOffroadSoloRace(playerWon) {
  const entry = _race.entry;
  const def = entry ? entry.def : null;
  const rv = _race.rivalVeh;
  const npc = entry ? entry.npc : null;
  const timeSec = Math.max(0.5, _race.elapsed);
  const timeStr = formatTime(timeSec);

  _race.active = false;
  _race.phase = 'finished';
  _race.won = !!playerWon;
  _race.place = playerWon ? 1 : 2;
  _race.resultT = OFFROAD_RESULT_DUR;
  hideCheckpointMeshes();
  if (_ownedJobHud) {
    activityHudState.jobActive = false;
    _ownedJobHud = false;
  }

  let banner = '';
  if (playerWon && entry && def) {
    const store = loadOffroadStore();
    const firstWin = !store.won[def.level];
    store.won[def.level] = true;
    const prevBest = store.bestTime[def.level];
    const isRecord = prevBest == null || timeSec < prevBest;
    if (isRecord) store.bestTime[def.level] = Math.round(timeSec * 100) / 100;
    saveOffroadStore();

    /* Premio en efectivo siempre */
    GameState.P.money = (GameState.P.money | 0) + def.prize;
    _snd('cash');
    _snd('notif');

    if (firstWin) {
      /* Primera victoria: desbloquear/regalar la moto del rival en la meta + respawnear rival nuevo en paddock */
      if (rv) {
        rv._raceLocked = false;
        rv.npcDriven = false;
        rv._npcMounted = false;
        rv._lightsOffUntilMounted = false;
        rv._isOffroadRivalBike = false;
        rv._inTrailer = false;
        rv._inOffroadTrailer = false;
        rv._liftY = 0;
        rv._offroadStagingManaged = false;
        _postRaceBraking.push({ veh: rv, t: 0, maxT: 2.2 });
      }
      if (npc && rv) {
        const sx = rv.x + Math.cos(rv.a) * 2.1;
        const sz = rv.z - Math.sin(rv.a) * 2.1;
        const sy = groundY(sx, sz);
        npc.x = sx;
        npc.z = sz;
        npc.face = Math.atan2(GameState.P.x - sx, GameState.P.z - sz);
        npc.raceActive = false;
        npc._offroadControlled = false;
        if (npc.m) {
          npc.m.visible = true;
          npc.m.position.set(sx, sy, sz);
          npc.m.rotation.set(0, npc.face, 0);
          npc.m.scale.setScalar(PERSON_SCALE);
        }
        if (npc.lb) npc.lb.visible = false;
        _farewellNpcs.push({ entry, t: 6.5 });
      }
      /* Desvincular moto regalada y programar respawn limpio en el paddock */
      entry.veh = null;
      entry.respawnT = 8.0;

      banner = '🏆 ¡GANASTE LVL ' + def.level + '! +' + formatMoney(def.prize) + ' + ' + def.bikeLabel + ' (' + timeStr + ')';
      _say(banner);
      _sms(
        def.rivalName,
        '¡Impresionante en la tierra! Ganaste ' + formatMoney(def.prize) + ' y te regalo mi ' + def.bikeLabel + ' (' + timeStr + '). Volvé al paddock cuando quieras revancha.'
      );
    } else {
      restoreEntryToPaddock(entry, false);
      banner = '🏆 ¡VICTORIA LVL ' + def.level + '! +' + formatMoney(def.prize) + ' · ' + timeStr + (isRecord ? ' ⭐ RÉCORD' : '');
      _say(banner);
      _sms(
        def.rivalName,
        '¡Otra victoria en el Circuito Off-Road! +' + formatMoney(def.prize) + ' (' + timeStr + (isRecord ? ' · Nuevo récord personal!' : '') + ').'
      );
    }
  } else if (entry && def) {
    restoreEntryToPaddock(entry, false);
    banner = '😔 2° puesto · Perdiste contra ' + def.rivalName + ' (' + def.bikeLabel + ') · ' + timeStr;
    _snd('locked');
    _say(banner + ' · ¡Intentá de nuevo!');
  }

  _race.resultText = banner;
  _race.entry = null;
  _race.playerVeh = null;
  _race.rivalVeh = null;
  if (_panelEl) renderOffroadPanel();
}

export function cancelOffroadRace(silent = false, reason = '') {
  if (!_race.active && _race.phase === 'idle' && !isOffroadStagingActive()) return false;

  const wasMode = _race.mode;
  const entry = _race.entry;

  if (isOffroadStagingActive()) {
    cancelOffroadStaging(true);
  }
  if (wasMode === 'solo' && entry) {
    restoreEntryToPaddock(entry, false);
  }
  if (typeof setDoorOpen === 'function') {
    setDoorOpen(false);
  }
  if (wasMode === 'mp' && !silent && isMultiplayerActive()) {
    try { MP.leaveOffroadLobby?.(); } catch (_) {}
  }

  _race.active = false;
  _race.mode = null;
  _race.phase = 'idle';
  _race.entry = null;
  _race.playerVeh = null;
  _race.rivalVeh = null;
  _race.resultText = '';
  _race.resultT = 0;
  _race.standings = [];
  _race.mpFinishedLocal = false;

  hideCheckpointMeshes();
  hideMpHud();
  if (_ownedJobHud) {
    activityHudState.jobActive = false;
    _ownedJobHud = false;
  }
  if (!silent) {
    _say('🏁 Carrera Off-Road cancelada' + (reason ? ' · ' + reason : ''));
  }
  return true;
}

/* ===== IA del Rival en Moto sobre OFFROAD_TRACK_LOOP + Saltos en Rampas ===== */
function stepRivalMotoAI(dt) {
  const rv = _race.rivalVeh;
  const entry = _race.entry;
  if (!rv || !entry) return;

  const total = OFFROAD_TRACK_LENGTH || 1;
  const proj = projectOntoLoop(rv.x, rv.z, _race.rivalLoopDist);

  /* Actualizar distancia sobre el loop evitando saltos de rama en cruces en X */
  let delta = proj.dist - _race.rivalLoopDist;
  if (delta < -total * 0.5) delta += total;
  else if (delta > total * 0.5) delta -= total;
  if (delta > -14 && delta < 60) {
    _race.rivalLoopDist = proj.dist;
  } else {
    _race.rivalLoopDist = (_race.rivalLoopDist + Math.max(0, rv.v || 0) * dt) % total;
  }

  const curSpd = Math.max(0, rv.v || 0);
  const lookAhead = cl(12 + curSpd * 0.24, 12, 22);
  const tgtPt = sampleLoopAtDist(_race.rivalLoopDist + lookAhead);

  /* Curvatura próxima para dosificar velocidad en curvas cerradas */
  const nearPt = sampleLoopAtDist(_race.rivalLoopDist + 4);
  const farPt = sampleLoopAtDist(_race.rivalLoopDist + 26);
  const dotCorner = cl(nearPt.tx * farPt.tx + nearPt.tz * farPt.tz, -1, 1);
  const cornerRad = Math.acos(dotCorner);
  const cornerFactor = cornerRad > 0.90
    ? 0.50
    : cornerRad > 0.55
      ? 0.68
      : cornerRad > 0.28
        ? 0.85
        : 1.0;

  /* Rubber-banding suave y justo */
  const effPlayerDist = (_race.cpIdx === 0 && _race.playerLoopDist > total * 0.75)
    ? (_race.playerLoopDist - total)
    : _race.playerLoopDist;
  const effRivalDist = (_race.rivalCpIdx === 0 && _race.rivalLoopDist > total * 0.75)
    ? (_race.rivalLoopDist - total)
    : _race.rivalLoopDist;
  const playerTotalDist = (_race.lap - 1) * total + effPlayerDist;
  const rivalTotalDist = (_race.rivalLap - 1) * total + effRivalDist;
  const leadDiff = playerTotalDist - rivalTotalDist;
  let rubberFactor = 1.0;
  if (leadDiff > 24) {
    rubberFactor = cl(1.0 + (leadDiff - 24) * 0.0014, 1.0, 1.08);
  } else if (leadDiff < -30) {
    rubberFactor = cl(1.0 + (leadDiff + 30) * 0.0014, 0.88, 1.0);
  }

  const baseSpeed = entry.def.targetSpeed || 28;
  const desiredSpd = baseSpeed * cornerFactor * rubberFactor;

  const dx = tgtPt.x - rv.x;
  const dz = tgtPt.z - rv.z;
  const tgtA = Math.hypot(dx, dz) > 0.5 ? Math.atan2(dx, dz) : rv.a;
  const dA = wrapAng(tgtA - rv.a);

  const steerSlow = Math.abs(dA) > 0.65 ? 0.64 : Math.abs(dA) > 0.30 ? 0.84 : 1.0;
  const finalTargetSpd = desiredSpd * steerSlow;

  const accelRate = entry.def.accel || 15;
  const brakeRate = 22;
  if (rv.v < finalTargetSpd) {
    rv.v = Math.min(finalTargetSpd, (rv.v || 0) + accelRate * dt);
  } else {
    rv.v = Math.max(finalTargetSpd, (rv.v || 0) - brakeRate * dt);
  }

  const maxTurnRate = cl(2.4 + Math.min(rv.v, 24) * 0.08, 2.0, 4.4);
  const turnStep = cl(dA * 5.6, -maxTurnRate, maxTurnRate) * dt;
  rv.a = wrapAng(rv.a + turnStep);
  rv.steerAngle = cl(dA * 1.25, -0.55, 0.55);

  const prevX = rv.x;
  const prevZ = rv.z;
  const prevGroundY = groundY(prevX, prevZ);

  rv.vx = Math.sin(rv.a) * rv.v;
  rv.vz = Math.cos(rv.a) * rv.v;
  rv.x += rv.vx * dt;
  rv.z += rv.vz * dt;

  /* Recuperación si queda trabado */
  const adv = Math.hypot(rv.x - _race.rivalLastAdvX, rv.z - _race.rivalLastAdvZ);
  if (adv > 2.0) {
    _race.rivalLastAdvX = rv.x;
    _race.rivalLastAdvZ = rv.z;
    _race.rivalStuckT = 0;
  } else {
    _race.rivalStuckT += dt;
    if (_race.rivalStuckT > 2.2) {
      const rec = sampleLoopAtDist(_race.rivalLoopDist + 5);
      rv.x = rec.x;
      rv.z = rec.z;
      rv.a = Math.atan2(rec.tx, rec.tz);
      rv.v = Math.max(rv.v, 11);
      rv.vx = Math.sin(rv.a) * rv.v;
      rv.vz = Math.cos(rv.a) * rv.v;
      rv.vy = 0;
      rv.airborne = false;
      _race.rivalStuckT = 0;
      _race.rivalLastAdvX = rv.x;
      _race.rivalLastAdvZ = rv.z;
    }
  }

  /* Seguimiento de terreno + física suave de saltos en rampas */
  const gy = groundY(rv.x, rv.z);
  const stepDist = Math.max(0.05, Math.hypot(rv.x - prevX, rv.z - prevZ));
  const curSlope = (gy - prevGroundY) / stepDist;

  if (!rv.airborne) {
    if (rv.v > 10 && _race.rivalPrevSlope > 0.12 && curSlope < _race.rivalPrevSlope - 0.10) {
      rv.vy = cl(rv.v * _race.rivalPrevSlope * 0.85, 2.5, 10.5);
      rv.airborne = true;
      rv.y = (rv.y != null ? rv.y : prevGroundY) + rv.vy * dt;
    } else {
      rv.y = gy;
      rv.vy = 0;
    }
  } else {
    rv.vy = (rv.vy || 0) - 22 * dt;
    rv.y = (rv.y != null ? rv.y : gy) + rv.vy * dt;
    if (rv.y <= gy) {
      rv.y = gy;
      rv.vy = 0;
      rv.airborne = false;
    }
  }
  _race.rivalPrevSlope = curSlope;

  /* Inclinación (lean) en curvas y cabeceo (pitch) en rampas/saltos */
  const targetRoll = rv.airborne ? 0 : cl(-dA * cl(rv.v / 18, 0.2, 1.1) * 0.42, -0.38, 0.38);
  const targetPitch = rv.airborne
    ? cl(-rv.vy * 0.045, -0.32, 0.30)
    : cl(-Math.atan(curSlope) * 0.85, -0.38, 0.38);
  const kAtt = 1 - Math.exp(-10 * dt);
  rv.roll = (rv.roll || 0) + (targetRoll - (rv.roll || 0)) * kAtt;
  rv.pitch = (rv.pitch || 0) + (targetPitch - (rv.pitch || 0)) * kAtt;

  rv._vy = rv.y;
  rv._placed = false;
  if (rv.m) {
    rv.m.position.set(rv.x, rv.y, rv.z);
    rv.m.rotation.order = 'YXZ';
    rv.m.rotation.set(rv.pitch, rv.a, rv.roll);
    if (Array.isArray(rv.m.wheels)) {
      const spinD = (rv.v * dt) / 0.34;
      for (let i = 0; i < rv.m.wheels.length; i++) {
        const wh = rv.m.wheels[i];
        if (wh && wh.spin) wh.spin.rotation.x += spinD;
      }
    }
  }

  /* Mantener al NPC montado en la moto */
  if (entry.npc) {
    seatNpcOnMoto(entry.npc, rv, dt);
  }
}

/* ===== Multijugador: manejo de eventos de sala y carrera ===== */
function handleMpOffroadEvent(eventType, lobby) {
  if (_panelEl) renderOffroadPanel();

  const myId = MP.getLocalPlayerId?.();
  const players = (lobby && Array.isArray(lobby.players)) ? lobby.players : [];
  const me = players.find(p => p && p.id === myId);

  if (eventType === 'lobby_update') {
    if (!lobby || !lobby.active || lobby.phase !== 'lobby' || me) {
      hideInviteBanner();
    }
    return;
  }

  if (eventType === 'race_start') {
    hideInviteBanner();
    hidePodiumOverlay();
    closeOffroadMenu();

    if (!me) {
      _say('🏁 Comenzó una carrera Off-Road con ' + players.length + ' pilotos');
      return;
    }

    /* Cancelar otras actividades locales */
    if (GameState.runtime.JB) endJ();
    const b = getBuberState();
    if (b.ride || b.phase === 'offer') cancelBuberRide(true);
    if (isStreetRaceActive()) cancelStreetRace(true);
    if (_race.active && _race.mode === 'solo') cancelOffroadRace(true);

    const veh = findPlayerOffroadVeh(true);
    const slotIdx = Math.max(0, me.slot | 0) % Math.max(1, OFFROAD_GRID_SLOTS.length);
    const slot = OFFROAD_GRID_SLOTS[slotIdx] || { x: OFFROAD_START_LINE.x, z: OFFROAD_START_LINE.z, a: OFFROAD_START_LINE.heading };
    const heading = Number.isFinite(OFFROAD_START_LINE.heading) ? OFFROAD_START_LINE.heading : (slot.a || 0);

    placeVehicleClean(veh, slot.x, slot.z, heading);
    seatPlayerInVehicleImmediate(veh, heading);

    _race.active = true;
    _race.mode = 'mp';
    _race.phase = 'countdown';
    _race.level = 0;
    _race.entry = null;
    _race.playerVeh = veh;
    _race.rivalVeh = null;
    _race.totalLaps = cl(lobby.laps | 0 || 2, 1, 3);
    _race.lap = 1;
    _race.cpIdx = 0;
    _race.startAtMs = Number(lobby.startAtMs) || (Date.now() + 3500);
    _race.startSlotX = slot.x;
    _race.startSlotZ = slot.z;
    _race.startSlotA = heading;
    _race.rivalStartX = 0;
    _race.rivalStartZ = 0;
    _race.rivalStartA = 0;
    _race.cdTimer = Math.max(0.5, (_race.startAtMs - Date.now()) / 1000);
    _race.lastCdInt = 4;
    _race.goFlashT = 0;
    _race.elapsed = 0;
    _race.prevPX = veh.x;
    _race.prevPZ = veh.z;
    _race.playerLoopDist = 0;
    _race.place = (me.place | 0) || (slotIdx + 1);
    _race.totalRacers = Math.max(2, players.length);
    _race.standings = players.slice();
    _race.mpLobbyId = lobby.lobbyId || 0;
    _race.mpFinishedLocal = false;
    _race.resultText = '';
    _race.resultT = 0;
    _race.won = false;

    renderMpHud();
    _snd('click');
    _say('🏁 ¡Carrera Off-Road Multijugador! (' + _race.totalLaps + ' vueltas · ' + players.length + ' pilotos)');
    return;
  }

  if (eventType === 'standings') {
    if (_race.active && _race.mode === 'mp') {
      _race.standings = players.slice();
      _race.totalRacers = Math.max(1, players.length);
      if (me && Number.isFinite(me.place)) _race.place = me.place;
      renderMpHud();
    }
    return;
  }

  if (eventType === 'race_finish') {
    const sorted = players.slice().sort((a, b) => (a.place || 99) - (b.place || 99));
    if (_race.active && _race.mode === 'mp') {
      _race.active = false;
      _race.phase = 'finished';
      _race.standings = sorted;
      _race.resultT = OFFROAD_RESULT_DUR;
      hideCheckpointMeshes();
      hideMpHud();
      if (_ownedJobHud) {
        activityHudState.jobActive = false;
        _ownedJobHud = false;
      }

      const myRec = sorted.find(p => p && p.id === myId);
      const myPlace = myRec ? (myRec.place | 0) : _race.place;
      let cashWon = 0;
      if (myRec && myRec.finished && myPlace >= 1 && myPlace <= 3 && _race.mpRewardedLobbyId !== (lobby.lobbyId || -1)) {
        _race.mpRewardedLobbyId = lobby.lobbyId || -1;
        cashWon = MP_PODIUM_PRIZES[myPlace - 1] || 0;
        if (cashWon > 0) {
          GameState.P.money = (GameState.P.money | 0) + cashWon;
          _snd('cash');
        }
      }
      _race.won = myPlace === 1;
      _race.resultText = myPlace === 1
        ? ('🏆 ¡1° PUESTO OFF-ROAD! ' + (cashWon ? '+' + formatMoney(cashWon) : ''))
        : ('🏁 Terminaste ' + myPlace + '° en el Circuito Off-Road' + (cashWon ? ' · +' + formatMoney(cashWon) : ''));

      showPodiumOverlay(sorted, myId, cashWon, lobby.laps || _race.totalLaps);
      _snd(myPlace === 1 ? 'notif' : 'click');
    }
    return;
  }

  if (eventType === 'race_cancel') {
    hideInviteBanner();
    if (_race.active && _race.mode === 'mp') {
      cancelOffroadRace(true);
      _say('🏁 La carrera Off-Road multijugador fue cancelada');
    }
  }
}

/* ===== Panel estilo Los Diablos Custom (#offroad-race-panel) ===== */
export function isOffroadMenuOpen() {
  return !!_panelEl;
}

export function closeOffroadMenu() {
  if (_panelEl) {
    _panelEl.remove();
    _panelEl = null;
  }
}

export function openOffroadMenu() {
  const { G, SH, runtime } = GameState;
  if (G.paused || G.busy || SH.open || runtime.mOpen || G.inside >= 0) return;
  if (_race.active) {
    _say('🏁 Ya estás corriendo una carrera Off-Road');
    return;
  }
  spawnPaddockNpcs();
  hideInviteBanner();
  if (document.pointerLockElement && document.exitPointerLock) {
    try { document.exitPointerLock(); } catch (_) {}
  }
  if (_panelEl) _panelEl.remove();

  _panelEl = document.createElement('div');
  _panelEl.id = 'offroad-race-panel';
  _panelEl.style.cssText =
    'position:fixed;left:12px;top:12px;z-index:9999;width:min(44vw,340px);max-height:calc(100vh - 24px);' +
    'overflow-y:auto;background:rgba(10,12,18,0.94);border:1px solid #ffffff26;border-radius:8px;' +
    'box-shadow:0 12px 32px rgba(0,0,0,0.68);backdrop-filter:blur(6px);';
  for (const ev of ['pointerdown', 'touchstart', 'mousedown', 'wheel']) {
    _panelEl.addEventListener(ev, e => e.stopPropagation(), { passive: true });
  }
  document.body.appendChild(_panelEl);
  _snd('click');
  renderOffroadPanel();
}

function renderOffroadPanel() {
  if (!_panelEl) return;
  _panelEl.textContent = '';

  const P = GameState.P;
  const money = P.money | 0;
  const store = loadOffroadStore();
  const fontStack = 'var(--ui-font, system-ui, -apple-system, Segoe UI, sans-serif)';
  const nearVeh = findPlayerOffroadVeh(false);
  const wonCnt = [1, 2, 3].filter(l => store.won[l]).length;

  /* Banner superior estilo Los Diablos Custom con paleta off-road naranja-rojo */
  const header = document.createElement('div');
  header.style.cssText =
    `padding:12px 14px;background:linear-gradient(135deg,#c2410c 0%,#991b1b 100%);` +
    `border-bottom:2px solid #f97316;font-family:${fontStack};`;

  const titleRow = document.createElement('div');
  titleRow.style.cssText = 'display:flex;justify-content:space-between;align-items:center;gap:8px;';
  const title = document.createElement('div');
  title.style.cssText =
    'font-style:italic;font-weight:900;font-size:16px;letter-spacing:0.6px;color:#fff;text-shadow:0 1px 3px #000a;';
  title.textContent = 'CIRCUITO OFF-ROAD CASABÓ';
  const cashBadge = document.createElement('div');
  cashBadge.style.cssText =
    'padding:3px 8px;border-radius:4px;background:#0008;border:1px solid #4ade8066;color:#4ade80;font-weight:800;font-size:13px;white-space:nowrap;';
  cashBadge.textContent = formatMoney(money);
  titleRow.append(title, cashBadge);

  const subInfo = document.createElement('div');
  subInfo.style.cssText =
    'margin-top:4px;font-size:11px;color:#ffedd5;font-weight:600;display:flex;justify-content:space-between;gap:6px;';
  const vehLabel = nearVeh ? ('🚗 ' + getVehicleDisplayName(nearVeh)) : '⚠ Acercá moto o auto';
  subInfo.innerHTML =
    '<span>' + escapeHtml(vehLabel) + '</span>' +
    '<span>🏆 ' + wonCnt + '/3 ganadas</span>';
  header.append(titleRow, subInfo);
  _panelEl.appendChild(header);

  const makeSectionHeader = (leftTxt, rightTxt) => {
    const sub = document.createElement('div');
    sub.style.cssText =
      `padding:7px 14px;background:#0c0e13;border-bottom:1px solid #ffffff1a;font:700 10.5px ${fontStack};` +
      'letter-spacing:0.9px;color:#cbd5e1;display:flex;justify-content:space-between;align-items:center;';
    const sL = document.createElement('span');
    sL.textContent = leftTxt;
    const sR = document.createElement('span');
    sR.style.cssText = 'color:#94a3b8;font-weight:600;letter-spacing:0;';
    sR.textContent = rightTxt || '';
    sub.append(sL, sR);
    _panelEl.appendChild(sub);
  };

  const makeRow = ({ label: lbl, desc, badgeText, badgeBg, rightText, rightColor, active, disabled, onClick }) => {
    const b = document.createElement(onClick && !disabled ? 'button' : 'div');
    b.style.cssText =
      `display:flex;justify-content:space-between;align-items:center;gap:8px;width:100%;box-sizing:border-box;` +
      `padding:9px 14px;border:0;border-bottom:1px solid #ffffff16;` +
      `background:${active ? '#ffffff1a' : 'transparent'};color:${disabled ? '#64748b' : '#f8fafc'};` +
      `font-family:${fontStack};text-align:left;cursor:${onClick && !disabled ? 'pointer' : 'default'};transition:background 0.1s;`;

    const left = document.createElement('div');
    left.style.cssText = 'display:flex;flex-direction:column;gap:2px;min-width:0;flex:1;';
    const topL = document.createElement('div');
    topL.style.cssText =
      'font-size:13px;font-weight:700;display:flex;align-items:center;gap:6px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;';
    topL.textContent = lbl;
    left.appendChild(topL);
    if (desc) {
      const subL = document.createElement('div');
      subL.style.cssText =
        'font-size:11px;font-weight:500;color:#94a3b8;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;';
      subL.textContent = desc;
      left.appendChild(subL);
    }
    b.appendChild(left);

    const right = document.createElement('div');
    right.style.cssText = 'display:flex;align-items:center;gap:6px;flex-shrink:0;';
    if (badgeText) {
      const bd = document.createElement('span');
      bd.style.cssText =
        `padding:2px 6px;border-radius:3px;font-size:10px;font-weight:800;letter-spacing:0.4px;background:${badgeBg || '#334155'};color:#fff;`;
      bd.textContent = badgeText;
      right.appendChild(bd);
    }
    if (rightText != null) {
      const rt = document.createElement('span');
      rt.style.cssText = `font-size:12px;font-weight:800;color:${rightColor || '#e2e8f0'};`;
      rt.textContent = rightText;
      right.appendChild(rt);
    }
    b.appendChild(right);

    if (onClick && !disabled) {
      b.onclick = onClick;
      b.onpointerenter = () => { b.style.background = '#ffffff2b'; };
      b.onpointerleave = () => { b.style.background = active ? '#ffffff1a' : 'transparent'; };
    }
    _panelEl.appendChild(b);
    return b;
  };

  /* ===== SECCIÓN 1: CARRERA EN SOLITARIO (2 VUELTAS) ===== */
  makeSectionHeader('CARRERA EN SOLITARIO (2 VUELTAS)', 'Moto o Auto');

  for (let i = 0; i < OFFROAD_LEVEL_DEFS.length; i++) {
    const def = OFFROAD_LEVEL_DEFS[i];
    const won = !!store.won[def.level];
    const best = store.bestTime[def.level];
    const rewardTxt = won
      ? ('🏆 Ganada' + (best ? ' · Mejor: ' + formatTime(best) : ''))
      : ('🎁 Desbloquea ' + def.shortBike);
    makeRow({
      label: '🏁 Carrera Lvl ' + def.level + ' · ' + def.bikeLabel,
      desc: 'vs ' + def.rivalName + ' · ' + formatMoney(def.prize) + ' · ' + rewardTxt,
      badgeText: def.diffLabel,
      badgeBg: def.diffBg,
      rightText: '›',
      rightColor: '#facc15',
      onClick: () => {
        startOffroadSoloRace(def.level);
      }
    });
  }

  /* ===== SECCIÓN 2: CARRERA MULTIJUGADOR (CON AMIGOS) ===== */
  const mpOn = isMultiplayerActive();
  makeSectionHeader('CARRERA MULTIJUGADOR (CON AMIGOS)', mpOn ? 'ONLINE' : 'OFFLINE');

  if (!mpOn) {
    makeRow({
      label: '🌐 Carrera con amigos',
      desc: 'Conectate a un servidor multijugador desde el menú',
      badgeText: 'OFFLINE',
      badgeBg: '#475569',
      disabled: true
    });
  } else {
    const lobby = MP.offroadLobby || { active: false, phase: 'idle', players: [] };
    const myId = MP.getLocalPlayerId?.();
    const players = Array.isArray(lobby.players) ? lobby.players : [];
    const inLobby = players.some(p => p && p.id === myId);
    const isHost = !!(lobby.hostId && lobby.hostId === myId);

    if (!lobby.active || lobby.phase === 'idle' || lobby.phase === 'finished') {
      /* Selector de vueltas 1 / 2 / 3 */
      const lapRow = document.createElement('div');
      lapRow.style.cssText =
        `display:flex;align-items:center;justify-content:space-between;gap:6px;padding:8px 14px;` +
        `border-bottom:1px solid #ffffff16;font-family:${fontStack};`;
      const lapLbl = document.createElement('span');
      lapLbl.style.cssText = 'font-size:12px;font-weight:700;color:#cbd5e1;';
      lapLbl.textContent = 'Vueltas de carrera:';
      const pills = document.createElement('div');
      pills.style.cssText = 'display:flex;gap:5px;';
      for (const n of [1, 2, 3]) {
        const pb = document.createElement('button');
        const sel = _selectedMpLaps === n;
        pb.style.cssText =
          `padding:4px 9px;border-radius:4px;border:1px solid ${sel ? '#f97316' : '#ffffff2e'};` +
          `background:${sel ? '#ea580c' : '#1e293b'};color:#fff;font-size:11.5px;font-weight:800;cursor:pointer;`;
        pb.textContent = n + (n === 1 ? ' vta' : ' vtas');
        pb.onclick = () => {
          _snd('click');
          _selectedMpLaps = n;
          renderOffroadPanel();
        };
        pills.appendChild(pb);
      }
      lapRow.append(lapLbl, pills);
      _panelEl.appendChild(lapRow);

      makeRow({
        label: '🌐 Crear carrera con amigos',
        desc: _selectedMpLaps + (_selectedMpLaps === 1 ? ' vuelta' : ' vueltas') + ' · hasta 8 pilotos · Premios podio',
        badgeText: 'CREAR',
        badgeBg: '#2563eb',
        rightText: '›',
        rightColor: '#60a5fa',
        onClick: () => {
          _snd('click');
          MP.createOffroadLobby?.(_selectedMpLaps);
          renderOffroadPanel();
        }
      });
    } else if (lobby.phase === 'lobby') {
      /* Lista de pilotos en sala */
      const listBox = document.createElement('div');
      listBox.style.cssText =
        `padding:8px 14px;border-bottom:1px solid #ffffff16;background:#0f172a88;font-family:${fontStack};`;
      const listTitle = document.createElement('div');
      listTitle.style.cssText = 'font-size:11px;font-weight:800;color:#fb923c;margin-bottom:5px;letter-spacing:0.4px;';
      listTitle.textContent = 'SALA ABIERTA · ' + players.length + '/8 PILOTOS · ' + (lobby.laps || 2) + ' VUELTAS';
      listBox.appendChild(listTitle);

      for (let i = 0; i < players.length; i++) {
        const pl = players[i];
        const pLine = document.createElement('div');
        pLine.style.cssText = 'font-size:12px;font-weight:600;color:#f1f5f9;padding:2px 0;display:flex;justify-content:space-between;';
        const tag = (pl.id === lobby.hostId ? ' 👑' : '') + (pl.id === myId ? ' (vos)' : '');
        pLine.textContent = (i + 1) + '. ' + (pl.nick || 'Piloto') + tag;
        listBox.appendChild(pLine);
      }
      _panelEl.appendChild(listBox);

      if (!inLobby) {
        makeRow({
          label: '✅ Unirme a la carrera',
          desc: 'Organizada por ' + (lobby.hostNick || 'Host') + ' (' + (lobby.laps || 2) + ' vueltas)',
          badgeText: 'UNIRSE',
          badgeBg: '#16a34a',
          onClick: () => {
            _snd('click');
            MP.joinOffroadLobby?.();
            renderOffroadPanel();
          }
        });
      } else if (isHost) {
        const canStart = players.length >= 2;
        makeRow({
          label: '🚦 Iniciar carrera',
          desc: canStart ? ('Largar ahora con ' + players.length + ' pilotos') : 'Esperando al menos 2 pilotos en la sala...',
          badgeText: canStart ? 'LISTO' : '1/2',
          badgeBg: canStart ? '#16a34a' : '#475569',
          disabled: !canStart,
          onClick: canStart ? () => {
            _snd('click');
            MP.startOffroadLobby?.();
          } : null
        });
        makeRow({
          label: '❌ Cancelar sala',
          desc: 'Cierra la sala para todos',
          rightText: 'SALIR',
          rightColor: '#f87171',
          onClick: () => {
            _snd('click');
            MP.cancelOffroadRace?.('Sala cancelada por el host');
            renderOffroadPanel();
          }
        });
      } else {
        makeRow({
          label: '⏳ Esperando largada...',
          desc: (lobby.hostNick || 'El anfitrión') + ' iniciará la carrera',
          disabled: true
        });
        makeRow({
          label: '❌ Salir de la sala',
          desc: 'Abandonar esta sala',
          rightText: 'SALIR',
          rightColor: '#f87171',
          onClick: () => {
            _snd('click');
            MP.leaveOffroadLobby?.();
            renderOffroadPanel();
          }
        });
      }
    } else {
      /* Carrera MP en progreso */
      makeRow({
        label: '🏁 Carrera multijugador en curso',
        desc: players.length + ' pilotos corriendo (' + (lobby.laps || 2) + ' vueltas)',
        badgeText: 'EN VIVO',
        badgeBg: '#ea580c',
        disabled: true
      });
      if (isHost) {
        makeRow({
          label: '❌ Cancelar carrera MP',
          desc: 'Solo anfitrión',
          rightText: 'FIN',
          rightColor: '#f87171',
          onClick: () => {
            _snd('click');
            MP.cancelOffroadRace?.('Cancelada por el host');
            renderOffroadPanel();
          }
        });
      }
    }
  }

  /* Pie: Cerrar menú */
  makeRow({
    label: '✔ Cerrar menú',
    desc: 'Esc / Backspace',
    rightText: 'ESC',
    rightColor: '#4ade80',
    onClick: () => {
      _snd('click');
      closeOffroadMenu();
    }
  });
}

/* ===== Leaderboard MP compacto (#offroad-mp-hud) ===== */
function renderMpHud() {
  if (!_race.active || _race.mode !== 'mp') {
    hideMpHud();
    return;
  }
  if (!_mpHudEl) {
    _mpHudEl = document.createElement('div');
    _mpHudEl.id = 'offroad-mp-hud';
    _mpHudEl.style.cssText =
      'position:fixed;right:14px;top:128px;z-index:20;min-width:205px;max-width:265px;' +
      'padding:8px 10px;border-radius:6px;background:rgba(10,12,18,0.84);' +
      'border:1px solid rgba(255,255,255,0.22);border-left:3px solid #f97316;' +
      'color:#f8fafc;font-family:var(--ui-font,system-ui,sans-serif);font-size:12px;' +
      'box-shadow:0 6px 20px rgba(0,0,0,0.55);pointer-events:none;';
    document.body.appendChild(_mpHudEl);
  }
  const myId = MP.getLocalPlayerId?.();
  const cpTotal = Math.max(1, getCpList().length);
  const list = (_race.standings || []).slice().sort((a, b) => (a.place || 99) - (b.place || 99));

  let html =
    '<div style="font-weight:900;font-size:11px;letter-spacing:0.7px;color:#fb923c;margin-bottom:5px;display:flex;justify-content:space-between;">' +
      '<span>🏁 OFF-ROAD MP</span><span>' + _race.totalLaps + ' VTAS</span>' +
    '</div>';
  for (let i = 0; i < list.length; i++) {
    const p = list[i];
    const isMe = p.id === myId;
    const pos = p.place || (i + 1);
    const stat = p.finished
      ? ('✔ ' + formatTime(p.finishTime))
      : ('V' + (p.lap || 1) + ' · ' + ((p.cpIdx | 0) + 1) + '/' + cpTotal);
    html +=
      '<div style="display:flex;justify-content:space-between;gap:10px;padding:2px 4px;border-radius:3px;' +
      (isMe ? 'background:rgba(249,115,22,0.28);font-weight:800;color:#fff;' : 'color:#cbd5e1;') + '">' +
        '<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">' + pos + '° ' + escapeHtml(p.nick || 'Piloto') + '</span>' +
        '<span style="flex-shrink:0;color:' + (p.finished ? '#4ade80' : '#94a3b8') + ';">' + stat + '</span>' +
      '</div>';
  }
  _mpHudEl.innerHTML = html;
}

function hideMpHud() {
  if (_mpHudEl) {
    _mpHudEl.remove();
    _mpHudEl = null;
  }
}

/* ===== Podio final MP (#offroad-podium) ===== */
function showPodiumOverlay(standings, myId, cashWon, laps) {
  hidePodiumOverlay();
  _podiumEl = document.createElement('div');
  _podiumEl.id = 'offroad-podium';
  _podiumEl.style.cssText =
    'position:fixed;left:50%;top:18%;transform:translateX(-50%);z-index:9998;min-width:290px;max-width:410px;' +
    'background:rgba(10,12,18,0.94);border:1px solid #f9731688;border-radius:10px;' +
    'box-shadow:0 16px 40px rgba(0,0,0,0.75);overflow:hidden;font-family:var(--ui-font,system-ui,sans-serif);color:#f8fafc;';

  const medals = ['🥇', '🥈', '🥉'];
  const rowsHtml = standings.map((p, idx) => {
    const pos = p.place || (idx + 1);
    const isMe = p.id === myId;
    const prize = (p.finished && pos >= 1 && pos <= 3) ? formatMoney(MP_PODIUM_PRIZES[pos - 1]) : '';
    const tStr = p.finished ? formatTime(p.finishTime) : 'DNF';
    return (
      '<div style="display:flex;justify-content:space-between;align-items:center;padding:8px 14px;border-bottom:1px solid #ffffff16;' +
      (isMe ? 'background:#f973162b;font-weight:800;' : '') + '">' +
        '<span>' + (medals[pos - 1] || (pos + '°')) + ' ' + escapeHtml(p.nick || 'Piloto') + (isMe ? ' (vos)' : '') + '</span>' +
        '<span style="display:flex;gap:10px;align-items:center;">' +
          (prize ? '<span style="color:#4ade80;font-weight:800;">+' + prize + '</span>' : '') +
          '<span style="color:#cbd5e1;font-variant-numeric:tabular-nums;">' + tStr + '</span>' +
        '</span>' +
      '</div>'
    );
  }).join('');

  _podiumEl.innerHTML =
    '<div style="padding:12px 16px;background:linear-gradient(135deg,#c2410c,#991b1b);border-bottom:2px solid #f97316;display:flex;justify-content:space-between;align-items:center;">' +
      '<div>' +
        '<div style="font-style:italic;font-weight:900;font-size:16px;letter-spacing:0.6px;">🏆 PODIO CIRCUITO OFF-ROAD</div>' +
        '<div style="font-size:11px;color:#ffedd5;">' + laps + ' vueltas · ' + standings.length + ' pilotos' + (cashWon ? ' · Ganaste +' + formatMoney(cashWon) : '') + '</div>' +
      '</div>' +
      '<button type="button" id="offroad-podium-x" style="background:#0006;border:1px solid #fff4;color:#fff;border-radius:4px;padding:3px 8px;cursor:pointer;font-weight:800;">✕</button>' +
    '</div>' +
    '<div>' + rowsHtml + '</div>';

  document.body.appendChild(_podiumEl);
  _podiumEl.querySelector('#offroad-podium-x')?.addEventListener('click', hidePodiumOverlay);
  _podiumTimer = setTimeout(hidePodiumOverlay, 8500);
}

function hidePodiumOverlay() {
  if (_podiumTimer) { clearTimeout(_podiumTimer); _podiumTimer = null; }
  if (_podiumEl) { _podiumEl.remove(); _podiumEl = null; }
}

/* ===== Banner de Invitación MP (onOffroadLobbyInvite) ===== */
function showInviteBanner(lobby) {
  if (!lobby || !lobby.active || lobby.phase !== 'lobby') return;
  const myId = MP.getLocalPlayerId?.();
  if (Array.isArray(lobby.players) && lobby.players.some(p => p && p.id === myId)) return;
  if (_race.active) return;

  hideInviteBanner();
  _inviteLobbyId = lobby.lobbyId || 0;

  _inviteEl = document.createElement('div');
  _inviteEl.id = 'offroad-invite-bar';
  _inviteEl.style.cssText =
    'position:fixed;left:50%;top:64px;transform:translateX(-50%);z-index:9995;' +
    'display:flex;align-items:center;gap:10px;padding:9px 14px;border-radius:6px;' +
    'background:rgba(10,12,18,0.92);border:1px solid #f97316;box-shadow:0 8px 24px rgba(0,0,0,0.65);' +
    'font-family:var(--ui-font,system-ui,sans-serif);color:#f8fafc;font-size:12.5px;';
  _inviteEl.innerHTML =
    '<span>🏁 <b>' + escapeHtml(lobby.hostNick || 'Un amigo') + '</b> creó carrera Off-Road (' + (lobby.laps || 2) + ' vueltas)</span>' +
    '<button type="button" id="offroad-inv-join" style="padding:4px 10px;border-radius:4px;border:0;background:#16a34a;color:#fff;font-weight:800;font-size:12px;cursor:pointer;">[J] Unirme</button>' +
    '<button type="button" id="offroad-inv-menu" style="padding:4px 9px;border-radius:4px;border:1px solid #ffffff44;background:#1e293b;color:#fff;font-weight:700;font-size:12px;cursor:pointer;">Menú</button>' +
    '<button type="button" id="offroad-inv-x" style="padding:2px 6px;border:0;background:transparent;color:#94a3b8;font-weight:800;cursor:pointer;">✕</button>';

  for (const ev of ['pointerdown', 'mousedown', 'touchstart']) {
    _inviteEl.addEventListener(ev, e => e.stopPropagation(), { passive: true });
  }
  document.body.appendChild(_inviteEl);

  _inviteEl.querySelector('#offroad-inv-join')?.addEventListener('click', () => {
    _snd('click');
    MP.joinOffroadLobby?.();
    hideInviteBanner();
    openOffroadMenu();
  });
  _inviteEl.querySelector('#offroad-inv-menu')?.addEventListener('click', () => {
    hideInviteBanner();
    openOffroadMenu();
  });
  _inviteEl.querySelector('#offroad-inv-x')?.addEventListener('click', hideInviteBanner);

  _inviteTimer = setTimeout(hideInviteBanner, 18000);
}

function hideInviteBanner() {
  if (_inviteTimer) { clearTimeout(_inviteTimer); _inviteTimer = null; }
  if (_inviteEl) { _inviteEl.remove(); _inviteEl = null; }
  _inviteLobbyId = 0;
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/* ===== Acción contextual del Puesto de Inscripción (OFFROAD_BOOTH_SPOT) ===== */
export function offroadBoothActionNear() {
  const { G, P, SH, SEAT, runtime } = GameState;
  if (G.inside >= 0 || G.paused || G.busy || SH.open || runtime.mOpen || SEAT.on || _race.active || isOffroadStagingActive() || _panelEl) return null;
  if (typeof isHeistActive === 'function' && isHeistActive()) return null;
  if (!OFFROAD_BOOTH_SPOT || !Number.isFinite(OFFROAD_BOOTH_SPOT.x)) return null;

  const px = P.veh ? P.veh.x : P.x;
  const pz = P.veh ? P.veh.z : P.z;
  const dist = Math.hypot(OFFROAD_BOOTH_SPOT.x - px, OFFROAD_BOOTH_SPOT.z - pz);
  if (dist > OFFROAD_BOOTH_RANGE) return null;

  return {
    type: 'offroadBooth',
    label: '🏁 CIRCUITO OFF-ROAD',
    dist,
    run: openOffroadMenu
  };
}

/* ===== Teclas rápidas (Esc/Backspace menú, X cancelar carrera, J unirse a invitación) ===== */
function bindKeys() {
  if (_keysBound || typeof window === 'undefined') return;
  _keysBound = true;
  window.addEventListener('keydown', e => {
    const tag = document.activeElement && document.activeElement.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

    if (_panelEl && (e.key === 'Escape' || e.key === 'Backspace')) {
      e.preventDefault();
      e.stopImmediatePropagation();
      _snd('click');
      closeOffroadMenu();
      return;
    }

    const { G, SH, runtime } = GameState;
    if (G.paused || G.busy || SH.open || runtime.mOpen || runtime.phO) return;

    if (e.code === 'KeyJ' && !e.repeat && _inviteEl && isMultiplayerActive()) {
      e.preventDefault();
      e.stopImmediatePropagation();
      _snd('click');
      MP.joinOffroadLobby?.();
      hideInviteBanner();
      openOffroadMenu();
      return;
    }

    if (e.code === 'KeyX' && !e.repeat && _race.active) {
      e.preventDefault();
      e.stopImmediatePropagation();
      cancelOffroadRace(false, 'Cancelada por el jugador');
    }
  }, true);
}

/* ===== Estado público para UI (HUD + Minimap + Fullmap) ===== */
export function isOffroadRaceActive() {
  return !!(_race.active && (_race.phase === 'staging' || _race.phase === 'countdown' || _race.phase === 'racing'));
}

export function getOffroadRaceState() {
  const cps = getCpList();
  const nextCp = _race.active ? getNextCp(_race.cpIdx) : null;
  const rv = (_race.active && _race.mode === 'solo') ? _race.rivalVeh : null;
  const def = (_race.entry && _race.entry.def) || OFFROAD_LEVEL_DEFS.find(d => d.level === _race.level) || null;
  return {
    active: isOffroadRaceActive(),
    mode: _race.mode,
    phase: _race.phase,
    level: _race.level,
    label: _race.mode === 'mp'
      ? 'Off-Road Multijugador'
      : (def ? ('Off-Road Lvl ' + def.level + ' · ' + def.bikeLabel) : 'Circuito Off-Road'),
    rivalName: def ? def.rivalName : '',
    bikeLabel: def ? def.bikeLabel : '',
    lap: _race.lap,
    totalLaps: _race.totalLaps,
    cpIdx: _race.cpIdx,
    cpTotal: cps.length,
    checkpoints: cps,
    nextCp,
    finishX: OFFROAD_START_LINE ? OFFROAD_START_LINE.x : null,
    finishZ: OFFROAD_START_LINE ? OFFROAD_START_LINE.z : null,
    rivalX: rv && Number.isFinite(rv.x) ? rv.x : null,
    rivalZ: rv && Number.isFinite(rv.z) ? rv.z : null,
    place: _race.place,
    totalRacers: _race.totalRacers,
    elapsed: _race.elapsed,
    countdown: _race.phase === 'countdown' ? _race.cdTimer : 0,
    goFlashT: _race.goFlashT,
    stagingText: _race.phase === 'staging' ? getOffroadStagingStatusText() : '',
    staging: _race.phase === 'staging' ? getOffroadStagingState() : null,
    resultText: _race.resultText,
    resultT: _race.resultT,
    won: _race.won,
    standings: _race.standings
  };
}

/* ===== Inicialización ===== */
export function initOffroadRaces(deps = {}) {
  _person = deps.person || _person;
  _say = deps.say || _say;
  _snd = deps.snd || _snd;
  _sms = deps.sms || _sms;
  _fade = deps.fade || _fade;

  GameState.hooks = GameState.hooks || {};
  GameState.hooks.offroadBoothActionNear = offroadBoothActionNear;
  GameState.hooks.canStartOffroadSoloRace = canStartOffroadSoloRace;
  GameState.hooks.onOffroadRaceDapComplete = startOffroadSoloRace;
  GameState.hooks.onOffroadLobbyInvite = showInviteBanner;
  GameState.hooks.getOffroadRaceState = getOffroadRaceState;
  GameState.hooks.isOffroadMenuOpen = isOffroadMenuOpen;
  GameState.hooks.closeOffroadMenu = closeOffroadMenu;
  GameState.hooks.openOffroadMenu = openOffroadMenu;
  GameState.hooks.cancelOffroadRace = cancelOffroadRace;
  GameState.hooks.onOffroadTrailerBikeStolen = (veh) => {
    for (let i = 0; i < _entries.length; i++) {
      if (_entries[i].veh === veh) {
        _entries[i].veh = null;
        _entries[i].respawnT = 0;
      }
    }
  };

  if (!_inited) {
    _inited = true;
    ensureCheckpointMeshes();
    initOffroadTrailer({ say: _say, snd: _snd });
    initOffroadStaging({ say: _say, snd: _snd });
    spawnPaddockNpcs();
    initOffroadTrailerHeist({
      getEntries: () => _entries,
      getTrailer: getOffroadTrailer,
      onHeistStart: () => {
        closeOffroadMenu();
        if (_race.active && _race.phase === 'staging') {
          cancelOffroadRace(true);
        }
      },
      say: _say,
      snd: _snd
    });
    bindKeys();

    if (typeof MP.onOffroadEvent === 'function' && !_mpUnsub) {
      _mpUnsub = MP.onOffroadEvent(handleMpOffroadEvent);
    }

    registerResetHandler(() => {
      closeOffroadMenu();
      hideInviteBanner();
      hidePodiumOverlay();
      hideMpHud();
      cancelOffroadRace(true);
      _postRaceBraking.length = 0;
      _farewellNpcs.length = 0;
      resetOffroadTrailer();
      resetOffroadTrailerHeist();
      for (let i = 0; i < _entries.length; i++) {
        restoreEntryToPaddock(_entries[i], false);
      }
      if (_courtesyCar && !_courtesyCar.destroyed) {
        const sp = OFFROAD_COURTESY_CAR_SPOT;
        placeVehicleClean(_courtesyCar, sp.x, sp.z, sp.a);
      } else {
        _courtesyCar = null;
        ensurePaddockCourtesyCar();
      }
    });
  } else {
    spawnPaddockNpcs();
  }
}

/* ===== Contrarreloj de 1 vuelta (se activa al cruzar el arco de largada) ===== */
const TT_KEY = 'gtac_offroad_tt_best';
const _tt = { on: false, cpIdx: 0, time: 0, veh: null, px: 0, pz: 0, has: false, cooldown: 0 };
let _ttBest = 0;
try { _ttBest = +localStorage.getItem(TT_KEY) || 0; } catch (_) {}

function stopTimeTrial(msg) {
  if (!_tt.on) return;
  _tt.on = false;
  _tt.veh = null;
  _tt.cooldown = 2;
  activityHudState.jobActive = false;
  hideCheckpointMeshes();
  if (msg) _say(msg);
}

function updateTimeTrial(dt) {
  const { G, P, input } = GameState;
  if (_race.active || isOffroadStagingActive() || isStreetRaceActive() || G.inside >= 0) {
    if (_tt.on) {
      _tt.on = false;
      _tt.veh = null;
      if (!_race.active && !isOffroadStagingActive()) { activityHudState.jobActive = false; hideCheckpointMeshes(); }
    }
    _tt.has = false;
    return;
  }
  if (G.paused) return;
  const v = P.veh;
  if (!v || !isEligiblePlayerOffroadVeh(v) || (_tt.on && v !== _tt.veh)) {
    stopTimeTrial('⏱ Contrarreloj cancelada');
    _tt.has = false;
    return;
  }

  const x = v.x, z = v.z;
  const px = _tt.has ? _tt.px : x, pz = _tt.has ? _tt.pz : z;
  _tt.px = x;
  _tt.pz = z;
  _tt.has = true;
  if (Math.hypot(x - px, z - pz) > 12) { /* teletransporte / reaparición */
    stopTimeTrial('⏱ Contrarreloj cancelada');
    return;
  }
  if (_tt.cooldown > 0) _tt.cooldown -= dt;

  /* Cruce de la línea del arco, en el sentido de la pista y entre sus dos torres */
  const sl = OFFROAD_START_LINE;
  const d0 = (px - sl.x) * sl.dirX + (pz - sl.z) * sl.dirZ;
  const d1 = (x - sl.x) * sl.dirX + (z - sl.z) * sl.dirZ;
  const side = Math.abs((x - sl.x) * sl.dirZ - (z - sl.z) * sl.dirX);
  const crossed = d0 < 0 && d1 >= 0 && side <= OFFROAD_TRACK_WIDTH * 0.5 + 1.55;

  if (!_tt.on) {
    if (crossed && _tt.cooldown <= 0) {
      _tt.on = true;
      _tt.veh = v;
      _tt.cpIdx = 0;
      _tt.time = 0;
      _snd('notif');
      _say('⏱ ¡Contrarreloj! 1 vuelta');
    }
    return;
  }

  _tt.time += dt;
  const cps = getCpList();
  const last = cps.length - 1;
  if (_tt.cpIdx < last) {
    const cp = cps[_tt.cpIdx];
    if (didCrossCircle(px, pz, x, z, cp.x, cp.z, (cp.radius || 13) + 2.5)) _tt.cpIdx++;
  } else if (crossed) {
    const t = _tt.time;
    const record = !_ttBest || t < _ttBest;
    if (record) {
      _ttBest = t;
      try { localStorage.setItem(TT_KEY, String(t)); } catch (_) {}
    }
    _snd('notif');
    stopTimeTrial((record ? '🏆 ¡Nuevo récord! ' : '🏁 Tiempo: ') + formatTime(t) + (record ? '' : ' · Récord ' + formatTime(_ttBest)));
    return;
  }

  const tgt = cps[_tt.cpIdx];
  activityHudState.jobActive = true;
  activityHudState.jobLine1 = '⏱ Contrarreloj · PC ' + (_tt.cpIdx + 1) + '/' + cps.length;
  activityHudState.jobLine2 = formatTime(_tt.time) + (_ttBest ? ' · Récord ' + formatTime(_ttBest) : '');
  activityHudState.jobAngle = -(Math.atan2(tgt.x - x, tgt.z - z) - input.camYaw);
  updateCheckpointMeshes(dt);
}

/* ===== Tick por frame ===== */
export function updateOffroadRaces(dt) {
  updateOffroadRacesCore(dt);
  updateTimeTrial(dt);
}

function updateOffroadRacesCore(dt) {
  const { G, P, SH, input } = GameState;

  /* Asegurar NPCs del paddock si aún no existían */
  if (_entries.length === 0) spawnPaddockNpcs();

  /* Actualizar tráiler (puerta/rampa + motos cargadas) y física de robo/remolque en todo el mapa */
  updateOffroadTrailer(dt);
  updateOffroadTrailerHeist(dt);

  /* Recordar último vehículo elegible que condujo el jugador */
  if (isEligiblePlayerOffroadVeh(P.veh)) {
    P.lastVeh = P.veh;
    _lastDrivenPlayerVeh = P.veh;
  }

  /* Cerrar menú si se abre pausa, tienda o interior */
  if (_panelEl && (G.paused || SH.open || G.inside >= 0)) {
    closeOffroadMenu();
  }

  /* Frenado suave de motos rivales recién regaladas */
  for (let i = _postRaceBraking.length - 1; i >= 0; i--) {
    const pb = _postRaceBraking[i];
    pb.t += dt;
    const v = pb.veh;
    if (!v || P.veh === v || pb.t >= pb.maxT) {
      _postRaceBraking.splice(i, 1);
      continue;
    }
    const damp = Math.exp(-4.0 * dt);
    v.v = (v.v || 0) * damp;
    v.vx = (v.vx || 0) * damp;
    v.vz = (v.vz || 0) * damp;
    if (Math.abs(v.v) < 0.15) {
      v.v = 0; v.vx = 0; v.vz = 0;
      _postRaceBraking.splice(i, 1);
    }
  }

  /* Despedida breve del rival tras regalar su moto en la primera victoria */
  for (let i = _farewellNpcs.length - 1; i >= 0; i--) {
    const fw = _farewellNpcs[i];
    fw.t -= dt;
    if (fw.t <= 0) {
      _farewellNpcs.splice(i, 1);
    }
  }

  /* Mantener motos estacionadas del paddock quietas y respawnear rivales regalados */
  for (let i = 0; i < _entries.length; i++) {
    const e = _entries[i];
    if (e.respawnT > 0) {
      e.respawnT -= dt;
      if (e.respawnT <= 0 && !(_race.active && _race.entry === e)) {
        restoreEntryToPaddock(e, true);
      }
      continue;
    }
    if (!e.npc?.raceActive && e.veh && e.veh._raceLocked) {
      e.veh.v = 0;
      e.veh.vx = 0;
      e.veh.vz = 0;
    }
  }

  /* Temporizador de banner de resultado */
  if (_race.phase === 'finished') {
    _race.resultT = Math.max(0, (_race.resultT || 0) - dt);
    if (_race.resultT <= 0) {
      _race.phase = 'idle';
      _race.resultText = '';
    }
    updateCheckpointMeshes(dt);
    return;
  }

  if (!_race.active) {
    updateCheckpointMeshes(dt);
    return;
  }

  /* ===== FASE STAGING (NPC abre tráiler y saca moto a pie + Jugador sube al auto y ambos conducen a la largada) ===== */
  if (_race.phase === 'staging') {
    updateOffroadStaging(dt);
    if (_race.active && _race.phase === 'staging') {
      _ownedJobHud = true;
      activityHudState.jobActive = true;
      activityHudState.jobLine1 = '🏁 Off-Road Lvl ' + _race.level + ' vs ' + (_race.entry ? _race.entry.def.rivalName : 'Rival');
      activityHudState.jobLine2 = getOffroadStagingStatusText();
      if (OFFROAD_START_LINE) {
        const refX = P.veh ? P.veh.x : P.x;
        const refZ = P.veh ? P.veh.z : P.z;
        activityHudState.jobAngle = -(Math.atan2(OFFROAD_START_LINE.x - refX, OFFROAD_START_LINE.z - refZ) - input.camYaw);
      }
    }
    updateCheckpointMeshes(dt);
    return;
  }

  /* Chequeos de cancelación */
  if (G.inside >= 0 || GameState.fx.fainting || P.hp <= 0) {
    cancelOffroadRace(false, (GameState.fx.fainting || P.hp <= 0) ? 'Te eliminaron' : 'Entraste a un interior');
    return;
  }
  if (!P.veh || P.veh.destroyed || P.veh.flipped) {
    cancelOffroadRace(false, !P.veh ? 'Saliste del vehículo' : 'Vehículo fuera de carrera');
    return;
  }

  const cps = getCpList();
  const cpCount = cps.length;
  const nextTarget = getNextCp(_race.cpIdx);

  /* ===== FASE COUNTDOWN (3-2-1) ===== */
  if (_race.phase === 'countdown') {
    /* Fijar vehículo del jugador a su cajón de grilla para impedir avance/giro previo (physics corre antes que offroadRaces) */
    const pv = P.veh;
    const gyP = groundY(_race.startSlotX, _race.startSlotZ);
    pv.x = _race.startSlotX;
    pv.z = _race.startSlotZ;
    pv.y = gyP;
    pv._vy = gyP;
    pv.vy = 0;
    pv.a = _race.startSlotA;
    pv.v = 0;
    pv.vx = 0;
    pv.vz = 0;
    pv.yawVel = 0;
    pv.steerAngle = 0;
    pv._steerInput = 0;
    pv.roll = 0;
    pv.rollVel = 0;
    pv.pitch = 0;
    pv.pitchVel = 0;
    pv.squat = 0;
    pv.squatVel = 0;
    pv.wp = 0;
    pv.wpVel = 0;
    pv._placed = false;
    if (pv.m) {
      pv.m.position.set(pv.x, gyP, pv.z);
      pv.m.rotation.order = 'YXZ';
      pv.m.rotation.set(0, pv.a, 0);
    }
    P.x = pv.x;
    P.z = pv.z;
    P.y = gyP;
    P.a = pv.a;
    if (GameState.runtime && GameState.runtime.pm) {
      const specP = getVehicleSeatSpec(pv);
      const poseP = getVehicleSeatWorldPose(pv, specP.lx, specP.lz, _seatPoseTmp);
      GameState.runtime.pm.position.set(poseP.x, poseP.y, poseP.z);
      GameState.runtime.pm.rotation.order = 'YXZ';
      GameState.runtime.pm.rotation.set(poseP.pitch, poseP.yaw, poseP.roll);
    }

    if (_race.mode === 'solo' && _race.rivalVeh) {
      const rv = _race.rivalVeh;
      const gyR = groundY(_race.rivalStartX, _race.rivalStartZ);
      rv.x = _race.rivalStartX;
      rv.z = _race.rivalStartZ;
      rv.y = gyR;
      rv._vy = gyR;
      rv.vy = 0;
      rv.a = _race.rivalStartA;
      rv.v = 0;
      rv.vx = 0;
      rv.vz = 0;
      rv.yawVel = 0;
      rv.steerAngle = 0;
      rv.roll = 0;
      rv.pitch = 0;
      if (rv.m) {
        rv.m.position.set(rv.x, gyR, rv.z);
        rv.m.rotation.order = 'YXZ';
        rv.m.rotation.set(0, rv.a, 0);
      }
      if (_race.entry && _race.entry.npc) {
        seatNpcOnMoto(_race.entry.npc, rv, dt);
      }
    }

    if (_race.mode === 'mp' && _race.startAtMs > 0) {
      _race.cdTimer = (_race.startAtMs - Date.now()) / 1000;
    } else {
      _race.cdTimer -= dt;
    }

    if (_race.cdTimer > 0) {
      const cdInt = cl(Math.ceil(_race.cdTimer), 1, 3);
      if (cdInt !== _race.lastCdInt) {
        _race.lastCdInt = cdInt;
        _snd('click');
      }
      _ownedJobHud = true;
      activityHudState.jobActive = true;
      activityHudState.jobLine1 = _race.mode === 'mp'
        ? ('🏁 Off-Road MP · ' + _race.totalLaps + ' vueltas')
        : ('🏁 Off-Road Lvl ' + _race.level + ' vs ' + (_race.entry ? _race.entry.def.rivalName : 'Rival'));
      activityHudState.jobLine2 = 'Largada en ' + cdInt + '...';
      if (nextTarget) {
        activityHudState.jobAngle = -(Math.atan2(nextTarget.x - P.veh.x, nextTarget.z - P.veh.z) - input.camYaw);
      }
      updateCheckpointMeshes(dt);
      return;
    }

    _race.phase = 'racing';
    _race.cdTimer = 0;
    _race.goFlashT = 1.25;
    _race.elapsed = 0;
    _race.prevPX = P.veh.x;
    _race.prevPZ = P.veh.z;
    if (_race.rivalVeh) {
      _race.prevRX = _race.rivalVeh.x;
      _race.prevRZ = _race.rivalVeh.z;
    }
    _snd('notif');
    _say('🟢 ¡YA! ¡A fondo en el Circuito Off-Road!');
  }

  /* ===== FASE RACING ===== */
  if (_race.phase === 'racing') {
    _race.elapsed += dt;
    if (_race.goFlashT > 0) _race.goFlashT = Math.max(0, _race.goFlashT - dt);

    const curPX = P.veh.x;
    const curPZ = P.veh.z;
    const prevPX = _race.prevPX;
    const prevPZ = _race.prevPZ;

    const pProj = projectOntoLoop(curPX, curPZ, _race.playerLoopDist);
    _race.playerLoopDist = pProj.dist;

    /* Checkpoints y vueltas del jugador (si todavía no terminó en MP) */
    if (!_race.mpFinishedLocal && cpCount > 0) {
      let guard = 0;
      while (guard < 3) {
        const cp = cps[_race.cpIdx];
        const rad = (cp && cp.radius ? cp.radius : 13) + 2.5;
        if (!cp || !didCrossCircle(prevPX, prevPZ, curPX, curPZ, cp.x, cp.z, rad)) break;
        guard++;
        _race.cpIdx++;
        if (_race.cpIdx >= cpCount) {
          if (_race.lap < _race.totalLaps) {
            _race.lap++;
            _race.cpIdx = 0;
            _snd('notif');
            _say('🔥 ¡Vuelta ' + _race.lap + '/' + _race.totalLaps + '!' + (_race.lap === _race.totalLaps ? ' ¡ÚLTIMA VUELTA!' : ''));
          } else {
            /* ¡Llegada final! */
            if (_race.mode === 'solo') {
              finishOffroadSoloRace(true);
              return;
            } else if (_race.mode === 'mp') {
              _race.mpFinishedLocal = true;
              _race.cpIdx = cpCount - 1;
              _snd('notif');
              _say('🏁 ¡Cruzaste la meta en ' + formatTime(_race.elapsed) + '! Esperando podio...');
              MP.sendOffroadFinish?.({ timeSec: _race.elapsed });
              break;
            }
          }
        } else {
          _snd('click');
        }
      }
    }

    if (_race.mode === 'solo') {
      /* Paso de IA del rival */
      const rv = _race.rivalVeh;
      const prevRX = _race.prevRX;
      const prevRZ = _race.prevRZ;
      stepRivalMotoAI(dt);
      const curRX = rv ? rv.x : prevRX;
      const curRZ = rv ? rv.z : prevRZ;

      if (cpCount > 0 && rv) {
        let rGuard = 0;
        while (rGuard < 3) {
          const rcp = cps[_race.rivalCpIdx];
          const rRad = (rcp && rcp.radius ? rcp.radius : 13) + 3.5;
          if (!rcp || !didCrossCircle(prevRX, prevRZ, curRX, curRZ, rcp.x, rcp.z, rRad)) break;
          rGuard++;
          _race.rivalCpIdx++;
          if (_race.rivalCpIdx >= cpCount) {
            if (_race.rivalLap < _race.totalLaps) {
              _race.rivalLap++;
              _race.rivalCpIdx = 0;
            } else {
              finishOffroadSoloRace(false);
              return;
            }
          }
        }
      }

      /* Calcular posición en vivo (1° o 2°) */
      const pScore = computeProgressScore(_race.lap, _race.cpIdx, curPX, curPZ);
      const rScore = rv ? computeProgressScore(_race.rivalLap, _race.rivalCpIdx, curRX, curRZ) : -1e12;
      _race.place = pScore >= rScore ? 1 : 2;
      _race.totalRacers = 2;

      _race.prevRX = curRX;
      _race.prevRZ = curRZ;
    } else if (_race.mode === 'mp') {
      if (!_race.mpFinishedLocal) {
        const tgt = getNextCp(_race.cpIdx);
        const distToNext = tgt ? Math.hypot(tgt.x - curPX, tgt.z - curPZ) : 0;
        MP.sendOffroadProgress?.({
          lap: _race.lap,
          cpIdx: _race.cpIdx,
          distToNext: Math.round(distToNext * 10) / 10
        });
      }
    }

    _race.prevPX = curPX;
    _race.prevPZ = curPZ;

    /* Flecha y línea de trabajo HUD */
    const curTgt = getNextCp(_race.cpIdx);
    const dNext = curTgt ? Math.round(Math.hypot(curTgt.x - curPX, curTgt.z - curPZ)) : 0;
    _ownedJobHud = true;
    activityHudState.jobActive = true;
    activityHudState.jobLine1 =
      '🏁 ' + _race.place + '°/' + _race.totalRacers + ' · Vuelta ' + _race.lap + '/' + _race.totalLaps +
      ' · PC ' + Math.min(_race.cpIdx + 1, cpCount) + '/' + cpCount;
    activityHudState.jobLine2 =
      '⏱ ' + formatTime(_race.elapsed) + ' · ' + dNext + ' m · [X] Cancelar';
    if (curTgt) {
      activityHudState.jobAngle = -(Math.atan2(curTgt.x - curPX, curTgt.z - curPZ) - input.camYaw);
    }

    updateCheckpointMeshes(dt);
  }
}

export { OFFROAD_LEVEL_DEFS, OFFROAD_RAMPS };
