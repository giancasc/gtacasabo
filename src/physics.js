/* ===== src/physics.js — Colisiones HG, física vehicular realista (inercia/drift/suspensión), peatonal y cámara spring ===== */
import { GameState, SCRATCH, MX, MZ, PERSON_SCALE, cl, es_, rnd, registerResetHandler } from './state.js';
import { Cam, R, FrustumCull } from './graphics.js';
import { onSlab } from './world.js';
import { getOffroadBermInfo } from './offroadCircuitData.js';
import { collideViceParking } from './viceParking.js';
import { collideTerminalCerroComplex } from './terminalCerroComplex.js';
import { collideFortaleza } from './fortaleza.js';
import { collideCasaAnuel } from './casaAnuel.js';
import { hitStreetlights, collideVehicleWithStreetlights } from './streetlights.js';
import { animateHumanoid } from './humanoid.js';
import { RagdollSystem } from './ragdoll.js';
import { moveWithWalls, collidePair } from './vehicleDynamics.js';

/* Inicialización defensiva del contrato compartido */
GameState.hooks = GameState.hooks || {};
GameState.fx = GameState.fx || {};
if (GameState.fx.shake == null) GameState.fx.shake = 0;
if (GameState.fx.hitstop == null) GameState.fx.hitstop = 0;
if (GameState.fx.dmgFlash == null) GameState.fx.dmgFlash = 0;
if (GameState.fx.fainting == null) GameState.fx.fainting = false;
if (GameState.fx.reticle == null) GameState.fx.reticle = false;
if (GameState.fx.reticleLock == null) GameState.fx.reticleLock = false;
if (!GameState.fx.stunt) {
  GameState.fx.stunt = { active: false, label: '', score: 0, combo: 1, lastText: '', lastTimer: 0 };
}

const IS_MOBILE_PHYS = typeof navigator !== 'undefined' && (
  (navigator.maxTouchPoints || 0) > 0 || /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '')
);
let _physFrame = 0;

let HG = null;
let HGn = -1;
let _hs = 0;
let _dmgFn = () => {};
let _sayFn = () => {};
let _sndFn = () => {};

/* Estado interno de física y cámara */
let _coyoteT = 0;
let _wasGrounded = true;
let _lastStepIdx = 0;
let _lastVeh = null;
let _prevHorn = false;
let _hornCd = 0;
let _skidVfxT = 0;
let _skidWasOn = false;
let _wheelieSparkT = 0;
let _curFov = 62;
let _vehZoomT = 0;
let _camInited = false;
let _camDist = null;
let _camY = null;
let _camAnchorValid = false;
let _camAnchorX = 0;
let _camAnchorZ = 0;
let _aimT = 0;

/* Transición progresiva de zoom in/out entre 3ª y 1ª persona (rápido al inicio, suave al final) */
const FP_ZOOM_DUR = 0.70;
const FP_ZOOM_EXP = 3.0;
let _fpBlend = 0;
let _fpTarget = 0;
let _fpStartBlend = 0;
let _fpAnimT = 1;
let _fpAnimDur = FP_ZOOM_DUR;
let _fpZoomSnapTp = false;
let _tpSpringInited = false;
const _fpPosTmp = new THREE.Vector3();
const _fpLookTmp = new THREE.Vector3();
const _fpUpTmp = new THREE.Vector3(0, 1, 0);
const _tpPosTmp = new THREE.Vector3();
const _tpLookTmp = new THREE.Vector3();
const _tpDirTmp = new THREE.Vector3();
const _fpDirTmp = new THREE.Vector3();
const _tpSpringPos = new THREE.Vector3();

/* Estado interno del sistema de acrobacias y derrapes */
const _stunt = {
  kind: '',           // '' | 'drift' | 'jump' | 'wheelie'
  score: 0,
  combo: 1,
  comboT: 0,
  driftT: 0,
  driftGrace: 0,
  airT: 0,
  airMaxH: 0,
  wheelieT: 0,
  wheelieGrace: 0,
  settleT: 0
};

function getTuningMods(v) {
  const t = v && v._tuning;
  if (!t) {
    return { engineMul: 1, accelMul: 1, topMul: 1, gripMul: 1, suspOffset: 0 };
  }
  const engineMul = Number.isFinite(t.engineMul) && t.engineMul > 0 ? cl(t.engineMul, 0.5, 2.2) : 1;
  const accelMul = Number.isFinite(t.accelMul) && t.accelMul > 0 ? cl(t.accelMul, 0.5, 2.4) : engineMul;
  const topMul = Number.isFinite(t.topMul) && t.topMul > 0 ? cl(t.topMul, 0.5, 2.0) : (1 + (engineMul - 1) * 0.65);
  const gripMul = Number.isFinite(t.gripMul) && t.gripMul > 0 ? cl(t.gripMul, 0.5, 2.0) : 1;
  const suspOffset = Number.isFinite(t.suspOffset) ? cl(t.suspOffset, -0.22, 0.25) : 0;
  return { engineMul, accelMul, topMul, gripMul, suspOffset };
}

function getOutdoorBounds(pad = 5) {
  const wb = GameState.world && GameState.world.worldBounds;
  const lim = GameState.G.lim || 190;
  return {
    minX: wb ? wb.minX + pad : -Math.max(190, lim),
    maxX: wb ? wb.maxX - pad : Math.max(190, lim),
    minZ: wb ? wb.minZ + pad : -Math.max(190, lim),
    maxZ: wb ? wb.maxZ - pad : Math.max(190, lim)
  };
}

function playStuntCashSfx() {
  if (GameState.hooks?.playSfx) GameState.hooks.playSfx('cash');
  else _sndFn('cash');
}

function syncStuntFx(activeLabel = '') {
  const s = GameState.fx.stunt || (GameState.fx.stunt = { active: false, label: '', score: 0, combo: 1, lastText: '', lastTimer: 0 });
  const live = _stunt.score >= 25 && !!activeLabel;
  s.active = live;
  s.label = live ? activeLabel : '';
  s.score = live ? Math.round(_stunt.score) : 0;
  s.combo = _stunt.combo;
}

function resetStuntState(clearBanner = false) {
  _stunt.kind = '';
  _stunt.score = 0;
  _stunt.combo = 1;
  _stunt.comboT = 0;
  _stunt.driftT = 0;
  _stunt.driftGrace = 0;
  _stunt.airT = 0;
  _stunt.airMaxH = 0;
  _stunt.wheelieT = 0;
  _stunt.wheelieGrace = 0;
  _stunt.settleT = 0;
  const s = GameState.fx.stunt || (GameState.fx.stunt = { active: false, label: '', score: 0, combo: 1, lastText: '', lastTimer: 0 });
  s.active = false;
  s.label = '';
  s.score = 0;
  s.combo = 1;
  if (clearBanner) {
    s.lastText = '';
    s.lastTimer = 0;
  }
}

function completeStunt(labelText) {
  const rawScore = Math.round(_stunt.score);
  const combo = _stunt.combo;
  _stunt.kind = '';
  _stunt.score = 0;
  _stunt.driftT = 0;
  _stunt.driftGrace = 0;
  _stunt.airT = 0;
  _stunt.airMaxH = 0;
  _stunt.wheelieT = 0;
  _stunt.wheelieGrace = 0;
  _stunt.settleT = 0;
  syncStuntFx('');
  if (rawScore < 75) return;

  const reward = cl(Math.round((rawScore * combo) / 4), 25, 1200);
  GameState.P.money = (GameState.P.money || 0) + reward;
  const tag = labelText + (combo > 1 ? ' x' + combo : '') + ' +$' + reward;
  const s = GameState.fx.stunt;
  s.lastText = tag;
  s.lastTimer = 3.0;
  _stunt.combo = Math.min(5, combo + 1);
  _stunt.comboT = 4.2;
  _sayFn(tag);
  playStuntCashSfx();
}

function failStunt(reason = '💥 Combo perdido') {
  const hadScore = _stunt.score >= 45;
  resetStuntState(false);
  if (hadScore && GameState.fx.stunt) {
    GameState.fx.stunt.lastText = reason;
    GameState.fx.stunt.lastTimer = 2.0;
  }
}

/* Scratch reutilizable para control automático de carrera paralela (sin allocs por frame) */
const _raceCtrlOut = {
  phase: 'idle',
  brakeDecel: 0,
  hold: false,
  brakeLights: false,
  yawStep: 0,
  glideX: 0,
  glideZ: 0,
  microDamp: false
};

/* Parámetros físicos por tipo de vehículo */
const VEH_STATS = {
  bike: {
    mass: 110, mxs: 10, ac: 7.5, brake: 16, rev: -3,
    steerMax: 0.72, steerRate: 6.5, steerReturn: 8.5,
    wheelbase: 1.25, latGrip: 13.5, driftGrip: 6.5, gripPeak: 5.5,
    yawDamp: 7.5, hbYawBoost: 1.0, drag: 0.018, rollRes: 0.9,
    rollScale: 0.34, pitchScale: 0.0022, motoLean: true
  },
  moto: {
    mass: 240, mxs: 40, ac: 25, brake: 34, rev: -7,
    steerMax: 0.62, steerRate: 6.1, steerReturn: 7.8,
    wheelbase: 1.55, latGrip: 17.0, driftGrip: 4.8, gripPeak: 10.2,
    yawDamp: 6.7, hbYawBoost: 1.22, drag: 0.0085, rollRes: 0.55,
    rollScale: 0.48, pitchScale: 0.0032, motoLean: true, raceLeanMax: 0.78
  },
  kamikaze: {
    mass: 195, mxs: 64, ac: 38, brake: 46, rev: -6,
    steerMax: 0.60, steerRate: 6.8, steerReturn: 8.6,
    wheelbase: 1.43, latGrip: 20.5, driftGrip: 5.5, gripPeak: 12.0,
    yawDamp: 7.2, hbYawBoost: 1.20, drag: 0.0062, rollRes: 0.42,
    rollScale: 0.56, pitchScale: 0.0036, motoLean: true, raceLeanMax: 0.94
  },
  dragon: {
    mass: 205, mxs: 66, ac: 39, brake: 46, rev: -6,
    steerMax: 0.60, steerRate: 6.8, steerReturn: 8.5,
    wheelbase: 1.45, latGrip: 20.8, driftGrip: 5.4, gripPeak: 12.2,
    yawDamp: 7.2, hbYawBoost: 1.20, drag: 0.0060, rollRes: 0.42,
    rollScale: 0.54, pitchScale: 0.0035, motoLean: true, raceLeanMax: 0.94
  },
  gsxr: {
    mass: 192, mxs: 65, ac: 38.5, brake: 47, rev: -6,
    steerMax: 0.60, steerRate: 6.9, steerReturn: 8.6,
    wheelbase: 1.40, latGrip: 21.0, driftGrip: 5.4, gripPeak: 12.2,
    yawDamp: 7.2, hbYawBoost: 1.20, drag: 0.0060, rollRes: 0.41,
    rollScale: 0.55, pitchScale: 0.0035, motoLean: true, raceLeanMax: 0.95
  },
  ducati: {
    mass: 187, mxs: 70, ac: 42.5, brake: 50, rev: -6,
    steerMax: 0.60, steerRate: 7.1, steerReturn: 8.8,
    wheelbase: 1.485, latGrip: 22.0, driftGrip: 5.6, gripPeak: 12.8,
    yawDamp: 7.4, hbYawBoost: 1.20, drag: 0.0056, rollRes: 0.39,
    rollScale: 0.56, pitchScale: 0.0034, motoLean: true, raceLeanMax: 0.98
  },
  supermoto: {
    mass: 118, mxs: 56, ac: 42.0, brake: 50, rev: -6,
    steerMax: 0.64, steerRate: 7.4, steerReturn: 9.0,
    wheelbase: 1.47, latGrip: 22.0, driftGrip: 5.8, gripPeak: 12.6,
    yawDamp: 7.4, hbYawBoost: 1.25, drag: 0.0068, rollRes: 0.40,
    rollScale: 0.60, pitchScale: 0.0040, motoLean: true, raceLeanMax: 0.90
  },
  ktm_450_sxf: {
    mass: 112, mxs: 50, ac: 41.0, brake: 48, rev: -6,
    steerMax: 0.66, steerRate: 7.6, steerReturn: 9.2,
    wheelbase: 1.48, latGrip: 21.5, driftGrip: 5.6, gripPeak: 12.4,
    yawDamp: 7.5, hbYawBoost: 1.26, drag: 0.0072, rollRes: 0.40,
    rollScale: 0.62, pitchScale: 0.0042, motoLean: true, raceLeanMax: 0.86
  },
  honda_crf450_rally: {
    mass: 145, mxs: 54, ac: 39.0, brake: 46, rev: -6,
    steerMax: 0.64, steerRate: 7.2, steerReturn: 8.8,
    wheelbase: 1.52, latGrip: 22.0, driftGrip: 5.8, gripPeak: 12.6,
    yawDamp: 7.4, hbYawBoost: 1.24, drag: 0.0066, rollRes: 0.40,
    rollScale: 0.58, pitchScale: 0.0040, motoLean: true, raceLeanMax: 0.84
  },
  porsche_911_dakar: {
    mass: 1560, mxs: 55, ac: 33.0, brake: 44, rev: -14,
    steerMax: 0.60, steerRate: 6.2, steerReturn: 7.8,
    wheelbase: 2.52, latGrip: 22.0, driftGrip: 6.2, gripPeak: 12.2,
    yawDamp: 6.8, hbYawBoost: 1.32, drag: 0.0048, rollRes: 0.34,
    rollScale: 0.072, pitchScale: 0.0024, motoLean: false
  },
  buggy_baja: {
    mass: 980, mxs: 50, ac: 35.0, brake: 42, rev: -13,
    steerMax: 0.64, steerRate: 6.8, steerReturn: 8.4,
    wheelbase: 2.48, latGrip: 21.5, driftGrip: 6.0, gripPeak: 12.0,
    yawDamp: 6.9, hbYawBoost: 1.36, drag: 0.0058, rollRes: 0.36,
    rollScale: 0.088, pitchScale: 0.0030, motoLean: false
  },
  ford_f150_raptor: {
    mass: 2650, mxs: 47, ac: 26.0, brake: 34, rev: -13,
    steerMax: 0.54, steerRate: 4.8, steerReturn: 6.4,
    wheelbase: 3.45, latGrip: 18.2, driftGrip: 5.4, gripPeak: 10.6,
    yawDamp: 5.6, hbYawBoost: 1.24, drag: 0.0068, rollRes: 0.44,
    rollScale: 0.118, pitchScale: 0.0036, motoLean: false
  },
  toyota_hilux_dakar: {
    mass: 2220, mxs: 49, ac: 28.0, brake: 36, rev: -13,
    steerMax: 0.56, steerRate: 5.2, steerReturn: 6.8,
    wheelbase: 3.18, latGrip: 19.6, driftGrip: 5.8, gripPeak: 11.2,
    yawDamp: 6.0, hbYawBoost: 1.28, drag: 0.0062, rollRes: 0.42,
    rollScale: 0.105, pitchScale: 0.0034, motoLean: false
  },
  yamaha_raptor_700: {
    mass: 215, mxs: 44, ac: 36.0, brake: 44, rev: -9,
    steerMax: 0.66, steerRate: 7.4, steerReturn: 9.0,
    wheelbase: 1.28, latGrip: 20.5, driftGrip: 5.8, gripPeak: 11.8,
    yawDamp: 7.2, hbYawBoost: 1.34, drag: 0.0082, rollRes: 0.44,
    rollScale: 0.105, pitchScale: 0.0038, motoLean: false
  },
  canam_outlander_1000: {
    mass: 385, mxs: 42, ac: 32.0, brake: 40, rev: -10,
    steerMax: 0.62, steerRate: 6.8, steerReturn: 8.4,
    wheelbase: 1.48, latGrip: 21.0, driftGrip: 6.0, gripPeak: 12.0,
    yawDamp: 6.8, hbYawBoost: 1.28, drag: 0.0086, rollRes: 0.46,
    rollScale: 0.112, pitchScale: 0.0036, motoLean: false
  },
  car: {
    mass: 1350, mxs: 34, ac: 16.5, brake: 29, rev: -11,
    steerMax: 0.56, steerRate: 5.0, steerReturn: 6.7,
    wheelbase: 2.65, latGrip: 16.5, driftGrip: 4.8, gripPeak: 9.6,
    yawDamp: 5.4, hbYawBoost: 1.24, drag: 0.0068, rollRes: 0.48,
    rollScale: 0.095, pitchScale: 0.0028, motoLean: false
  },
  patrol: {
    mass: 1520, mxs: 44, ac: 22.5, brake: 34, rev: -13,
    steerMax: 0.56, steerRate: 5.4, steerReturn: 7.0,
    wheelbase: 2.68, latGrip: 18.0, driftGrip: 5.2, gripPeak: 10.5,
    yawDamp: 5.8, hbYawBoost: 1.22, drag: 0.0062, rollRes: 0.44,
    rollScale: 0.085, pitchScale: 0.0025, motoLean: false
  },
  yukon: {
    mass: 2550, mxs: 42, ac: 20.5, brake: 27, rev: -13,
    steerMax: 0.50, steerRate: 4.2, steerReturn: 5.8,
    wheelbase: 3.05, latGrip: 14.5, driftGrip: 4.5, gripPeak: 8.6,
    yawDamp: 4.8, hbYawBoost: 1.2, drag: 0.0076, rollRes: 0.52,
    rollScale: 0.115, pitchScale: 0.0033, motoLean: false
  },
  truck: {
    mass: 5800, mxs: 21, ac: 9.5, brake: 19, rev: -7,
    steerMax: 0.44, steerRate: 3.2, steerReturn: 4.6,
    wheelbase: 3.85, latGrip: 11.5, driftGrip: 4.6, gripPeak: 7.2,
    yawDamp: 4.3, hbYawBoost: 1.12, drag: 0.0115, rollRes: 0.65,
    rollScale: 0.12, pitchScale: 0.0036, motoLean: false
  },
  electric: {
    mass: 1750, mxs: 54, ac: 31, brake: 40, rev: -16,
    steerMax: 0.56, steerRate: 5.8, steerReturn: 7.5,
    wheelbase: 2.78, latGrip: 20.0, driftGrip: 6.0, gripPeak: 11.8,
    yawDamp: 6.2, hbYawBoost: 1.22, drag: 0.0052, rollRes: 0.36,
    rollScale: 0.055, pitchScale: 0.0020, motoLean: false, instantTorque: true
  },
  lambo: {
    mass: 1380, mxs: 58, ac: 33, brake: 44, rev: -16,
    steerMax: 0.58, steerRate: 6.2, steerReturn: 7.9,
    wheelbase: 2.62, latGrip: 21.5, driftGrip: 6.4, gripPeak: 12.6,
    yawDamp: 6.6, hbYawBoost: 1.24, drag: 0.0048, rollRes: 0.34,
    rollScale: 0.048, pitchScale: 0.0018, motoLean: false
  },
  huracan: {
    mass: 1382, mxs: 63, ac: 37, brake: 48, rev: -16,
    steerMax: 0.58, steerRate: 6.3, steerReturn: 8.0,
    wheelbase: 2.62, latGrip: 22.8, driftGrip: 6.4, gripPeak: 12.8,
    yawDamp: 6.9, hbYawBoost: 1.22, drag: 0.0040, rollRes: 0.31,
    rollScale: 0.042, pitchScale: 0.0015, motoLean: false
  },
  bentley: {
    mass: 2180, mxs: 52, ac: 28, brake: 38, rev: -14,
    steerMax: 0.54, steerRate: 5.4, steerReturn: 7.2,
    wheelbase: 2.85, latGrip: 19.2, driftGrip: 5.8, gripPeak: 11.4,
    yawDamp: 6.4, hbYawBoost: 1.18, drag: 0.0052, rollRes: 0.36,
    rollScale: 0.062, pitchScale: 0.0022, motoLean: false
  },
  rolls: {
    mass: 2480, mxs: 49, ac: 25, brake: 36, rev: -13,
    steerMax: 0.52, steerRate: 4.8, steerReturn: 6.6,
    wheelbase: 3.25, latGrip: 17.8, driftGrip: 5.2, gripPeak: 10.6,
    yawDamp: 6.2, hbYawBoost: 1.15, drag: 0.0056, rollRes: 0.38,
    rollScale: 0.078, pitchScale: 0.0024, motoLean: false
  },
  saveiro: {
    mass: 1120, mxs: 44, ac: 22.0, brake: 34, rev: -12,
    steerMax: 0.58, steerRate: 5.6, steerReturn: 7.2,
    wheelbase: 2.75, latGrip: 18.5, driftGrip: 5.6, gripPeak: 10.8,
    yawDamp: 6.0, hbYawBoost: 1.25, drag: 0.0062, rollRes: 0.42,
    rollScale: 0.048, pitchScale: 0.0018, motoLean: false
  },
  cle53: {
    mass: 1925, mxs: 56, ac: 32, brake: 44, rev: -15,
    steerMax: 0.56, steerRate: 5.6, steerReturn: 7.2,
    wheelbase: 2.95, latGrip: 20.5, driftGrip: 5.8, gripPeak: 11.4,
    yawDamp: 6.6, hbYawBoost: 1.22, drag: 0.0046, rollRes: 0.34,
    rollScale: 0.062, pitchScale: 0.0020, motoLean: false
  },
  sl_r129: {
    mass: 1790, mxs: 54, ac: 30, brake: 42, rev: -14,
    steerMax: 0.57, steerRate: 5.7, steerReturn: 7.3,
    wheelbase: 2.51, latGrip: 19.8, driftGrip: 5.2, gripPeak: 11.0,
    yawDamp: 6.4, hbYawBoost: 1.32, drag: 0.0048, rollRes: 0.35,
    rollScale: 0.048, pitchScale: 0.0017, motoLean: false
  },
  pagani: {
    mass: 1280, mxs: 64, ac: 38, brake: 50, rev: -16,
    steerMax: 0.58, steerRate: 6.2, steerReturn: 7.8,
    wheelbase: 2.73, latGrip: 23.0, driftGrip: 6.2, gripPeak: 12.2,
    yawDamp: 7.0, hbYawBoost: 1.20, drag: 0.0038, rollRes: 0.30,
    rollScale: 0.042, pitchScale: 0.0014, motoLean: false
  },
  bmw_m1: {
    mass: 1300, mxs: 58, ac: 34, brake: 46, rev: -15,
    steerMax: 0.58, steerRate: 6.0, steerReturn: 7.5,
    wheelbase: 2.56, latGrip: 21.5, driftGrip: 5.5, gripPeak: 11.8,
    yawDamp: 6.6, hbYawBoost: 1.28, drag: 0.0040, rollRes: 0.31,
    rollScale: 0.046, pitchScale: 0.0016, motoLean: false
  },
  corvette: {
    mass: 1470, mxs: 58, ac: 33, brake: 45, rev: -15,
    steerMax: 0.57, steerRate: 5.9, steerReturn: 7.4,
    wheelbase: 2.65, latGrip: 21.0, driftGrip: 5.6, gripPeak: 11.6,
    yawDamp: 6.5, hbYawBoost: 1.26, drag: 0.0042, rollRes: 0.32,
    rollScale: 0.046, pitchScale: 0.0016, motoLean: false
  },
  honda_acty: {
    mass: 760, mxs: 31, ac: 17.0, brake: 31, rev: -10,
    steerMax: 0.62, steerRate: 5.8, steerReturn: 7.6,
    wheelbase: 1.90, latGrip: 17.5, driftGrip: 5.2, gripPeak: 9.8,
    yawDamp: 6.0, hbYawBoost: 1.28, drag: 0.0078, rollRes: 0.45,
    rollScale: 0.115, pitchScale: 0.0030, motoLean: false
  },
  bus: {
    mass: 11500, mxs: 24, ac: 8.8, brake: 20, rev: -7,
    steerMax: 0.46, steerRate: 3.0, steerReturn: 4.4,
    wheelbase: 5.2, latGrip: 12.5, driftGrip: 5.0, gripPeak: 7.8,
    yawDamp: 4.5, hbYawBoost: 1.1, drag: 0.011, rollRes: 0.6,
    rollScale: 0.125, pitchScale: 0.0032, motoLean: false
  }
};

function getVehStats(v) {
  if (v.bike) return VEH_STATS.bike;
  if (v.isKtm450) return VEH_STATS.ktm_450_sxf;
  if (v.isCrf450) return VEH_STATS.honda_crf450_rally;
  if (v.isSupermoto) return VEH_STATS.supermoto;
  if (v.isDucati) return VEH_STATS.ducati;
  if (v.isGsxr) return VEH_STATS.gsxr;
  if (v.isDragon) return VEH_STATS.dragon;
  if (v.isKamikaze) return VEH_STATS.kamikaze;
  if (v.isHondaActy) return VEH_STATS.honda_acty;
  return VEH_STATS[v.type] || VEH_STATS.car;
}

export function getVehicleSeatSpec(v) {
  v = v || {}; /* evita el error si el vehículo ya no existe */
  const isActy = v.type === 'honda_acty' || !!v.isHondaActy;
  const isQuad = !!(v.isQuad || v.type === 'yamaha_raptor_700' || v.type === 'canam_outlander_1000');
  const isMoto = v.type === 'moto' || !!v.bike || isQuad;
  const isSportMoto = !!(v.isKamikaze || v.isDragon || v.isGsxr || v.isDucati);
  const isBus = v.type === 'bus';
  const isCarLike = v.type === 'car' || v.type === 'electric' || v.type === 'patrol' || v.type === 'lambo' || v.type === 'huracan' || v.type === 'bentley' || v.type === 'rolls' || v.type === 'saveiro' || v.type === 'cle53' || v.type === 'sl_r129' || v.type === 'pagani' || v.type === 'bmw_m1' || v.type === 'corvette' || v.type === 'porsche_911_dakar' || v.type === 'buggy_baja' || v.type === 'ford_f150_raptor' || v.type === 'toyota_hilux_dakar';
  const lx = isActy ? -0.33 : isMoto ? 0 : isBus ? 0.58 : v.type === 'ford_f150_raptor' ? 0.44 : v.type === 'toyota_hilux_dakar' ? 0.40 : v.type === 'buggy_baja' ? 0.34 : v.type === 'porsche_911_dakar' ? 0.36 : v.type === 'saveiro' ? 0.36 : v.type === 'pagani' ? 0.32 : v.type === 'bmw_m1' ? 0.35 : (v.type === 'corvette' || v.type === 'huracan') ? 0.36 : isCarLike ? 0.38 : v.type === 'yukon' ? 0.42 : -0.45;
  const lz = isActy ? 0.78 : v.bike ? -0.12 : v.type === 'yamaha_raptor_700' ? -0.14 : v.type === 'canam_outlander_1000' ? -0.18 : v.isKtm450 ? -0.14 : v.isCrf450 ? -0.16 : v.isSupermoto ? -0.14 : v.isDucati ? -0.22 : v.isKamikaze ? -0.22 : v.isDragon ? -0.22 : v.isGsxr ? -0.22 : isMoto ? -0.22 : isBus ? 3.45 : v.type === 'ford_f150_raptor' ? 0.22 : v.type === 'toyota_hilux_dakar' ? 0.14 : v.type === 'buggy_baja' ? -0.18 : v.type === 'porsche_911_dakar' ? -0.10 : v.type === 'saveiro' ? 0.05 : v.type === 'rolls' ? -0.15 : v.type === 'pagani' ? 0.05 : v.type === 'bmw_m1' ? -0.04 : v.type === 'huracan' ? -0.05 : (v.type === 'lambo' || v.type === 'bentley' || v.type === 'cle53' || v.type === 'sl_r129' || v.type === 'corvette') ? -0.10 : v.type === 'electric' ? -0.1 : (v.type === 'car' || v.type === 'patrol') ? -0.05 : v.type === 'yukon' ? 0.3 : -0.1;
  /* Escala completa en los vehículos para no achicar personajes (corvette tiene techo de 0.88m) */
  const baseScale = isActy ? 0.96 : v.type === 'corvette' ? 0.82 : 1.0;
  /* Altura local deseada de la base de la pelvis sobre el suelo del vehículo (calibrada contra los asientos/ventanillas de cada GLB) */
  const seatY = isActy ? 0.894 : v.bike ? 0.68 : v.type === 'yamaha_raptor_700' ? 0.83 : v.type === 'canam_outlander_1000' ? 0.88 : (v.isKtm450 || v.isCrf450) ? 0.95 : v.isSupermoto ? 0.86 : v.isDucati ? 0.85 : v.isKamikaze ? 0.90 : v.isDragon ? 0.87 : v.isGsxr ? 0.85 : isMoto ? 0.86 : isBus ? 0.92 : v.type === 'ford_f150_raptor' ? 1.02 : v.type === 'toyota_hilux_dakar' ? 0.94 : v.type === 'buggy_baja' ? 0.62 : v.type === 'porsche_911_dakar' ? 0.56 : v.type === 'truck' ? 0.94 : v.type === 'yukon' ? 0.80 : v.type === 'rolls' ? 0.60 : v.type === 'cle53' ? 0.50 : v.type === 'saveiro' ? 0.47 : v.type === 'bentley' ? 0.46 : v.type === 'lambo' ? 0.43 : v.type === 'electric' ? 0.42 : (v.type === 'patrol' || v.type === 'car') ? 0.49 : v.type === 'sl_r129' ? 0.36 : v.type === 'huracan' ? 0.27 : v.type === 'bmw_m1' ? 0.28 : v.type === 'pagani' ? 0.25 : v.type === 'corvette' ? 0.14 : 0.48;
  const buttLocalY = isMoto ? 0.62 : 0.58;
  const baseYOff = seatY - buttLocalY * baseScale * PERSON_SCALE;
  const doorLx = isActy ? -1.18 : v.type === 'canam_outlander_1000' ? 1.02 : isMoto ? 0.95 : isBus ? -1.85 : (lx < 0 ? -1.75 : v.type === 'ford_f150_raptor' ? 1.62 : v.type === 'toyota_hilux_dakar' ? 1.54 : v.type === 'buggy_baja' ? 1.38 : v.type === 'yukon' ? 1.58 : v.type === 'rolls' ? 1.48 : v.type === 'saveiro' ? 1.38 : 1.44);
  const doorLz = isActy ? 0.88 : isMoto ? -0.15 : isBus ? 3.85 : lz;
  return { isMoto, isQuad, isSportMoto, isRhd: isActy || lx < -0.1, lx, lz, baseScale, baseYOff, doorLx, doorLz };
}

const _seatPosTmp = new THREE.Vector3();
const _seatQuatTmp = new THREE.Quaternion();
const _seatEulerTmp = new THREE.Euler(0, 0, 0, 'YXZ');
const _seatPoseTmp = { spec: null, x: 0, y: 0, z: 0, pitch: 0, yaw: 0, roll: 0 };

/* Calcula posición y rotación mundiales del asiento siguiendo el pitch, roll, pendiente, wheelie y squat exactos del chasis */
export function getVehicleSeatWorldPose(v, localX = null, localZ = null, out = null, localYOffset = 0) {
  const spec = getVehicleSeatSpec(v);
  const lx = localX != null ? localX : spec.lx;
  const lz = localZ != null ? localZ : spec.lz;
  const ly = spec.baseYOff + localYOffset;
  const isTwoWheel = (v.type === 'moto' || !!v.bike);
  const inWheelie = isTwoWheel && (v.wp || 0) > 0.01;
  const slopeP = v._slopeP || 0;
  const slopeR = isTwoWheel ? 0 : (v._slopeR || 0);
  const effPitch = inWheelie ? (-v.wp + (v.pitch || 0) * 0.3 + slopeP) : ((v.pitch || 0) + slopeP);
  const effRoll = (v.roll || 0) + slopeR;
  const effYaw = v.a || 0;
  const suspOff = (v._tuning && Number.isFinite(v._tuning.suspOffset)) ? cl(v._tuning.suspOffset, -0.22, 0.25) : 0;
  const baseY = v.airborne ? (v.y != null ? v.y : onSlab(v.x, v.z, v.y)) : (onSlab(v.x, v.z, v.y) + (v._liftY || 0) + suspOff);
  const yExtra = inWheelie
    ? Math.sin(v.wp) * (v.bike ? 0.75 : 0.8)
    : ((!isTwoWheel ? getVehicleContactLift(v, v.roll || 0, v.pitch || 0) : 0) + (v.squat && !v.airborne ? v.squat : 0));

  _seatEulerTmp.set(effPitch, effYaw, effRoll, 'YXZ');
  _seatQuatTmp.setFromEuler(_seatEulerTmp);
  _seatPosTmp.set(lx, ly, lz).applyQuaternion(_seatQuatTmp);

  const res = out || {};
  res.spec = spec;
  res.x = v.x + _seatPosTmp.x;
  res.y = baseY + yExtra + _seatPosTmp.y;
  res.z = v.z + _seatPosTmp.z;
  res.pitch = effPitch;
  res.yaw = effYaw;
  res.roll = effRoll;
  return res;
}

function resetVehState(v) {
  v.vx = 0;
  v.vz = 0;
  v.vy = 0;
  v.y = undefined;
  v.airborne = false;
  v.flipped = false;
  v._groundVy = 0;
  v._freeWheelV = 0;
  v._landSuspBump = 0;
  v._roofSparkT = 0;
  v._slamPitch = 0;
  v._slamRoll = 0;
  v.squat = 0;
  v.squatVel = 0;
  v.v = 0;
  v.yawVel = 0;
  v.steerAngle = 0;
  v._steerInput = 0;
  v.roll = 0;
  v.rollVel = 0;
  v.raceLean = 0;
  v.tumbling = false;
  v.spinT = 0;
  v.pitch = 0;
  v.pitchVel = 0;
  v.wl = 0;
  v.wp = 0;
  v.wpVel = 0;
  v.hp = undefined;
  v.burning = false;
  v._burnT = 0;
  v.destroyed = false;
  v._flatCount = 0;
  v._flatPull = 0;
  v._glassBroken = false;
  v._glassHits = 0;
  v._braking = false;
  v._raceWasActive = false;
  v._racePhase = 'idle';
  v._raceBrakeT = 0;
  setRaceBrakeLights(v, false);
  if (v.m && v.m.wheels) {
    for (let i = 0; i < v.m.wheels.length; i++) {
      const wh = v.m.wheels[i];
      if (!wh) continue;
      wh.flat = false;
      if (wh.susp) {
        wh.susp.scale.y = 1;
        wh.susp.rotation.z = 0;
      } else if (wh.scale) {
        wh.scale.y = 1;
      }
    }
  }
}

/* Trompo tras un impacto: las gomas patinan y el auto gira libre un momento */
function startSpin(v, speed) {
  if (v.type === 'moto' || v.bike || speed < 6 || Math.abs(v.yawVel || 0) < 1.2) return;
  v.spinT = Math.max(v.spinT || 0, Math.min(1.8, speed * 0.085));
}

/* Acción y reacción: el cambio lateral de velocidad que produjo el golpe, aplicado
   por encima o debajo del centro de masa, genera el giro de balanceo. La gravedad decide si vuelca. */
function hitRoll(v, dvx, dvz) {
  if (v.type === 'moto' || v.bike) return;
  const lat = dvx * Math.cos(v.a) - dvz * Math.sin(v.a);
  const lever = v.type === 'bus' ? 0.2 : (v.type === 'truck' || v.type === 'yukon') ? 0.46 : 0.38;
  const dw = -lat * lever / 1.73;
  if (!v.tumbling) {
    if (Math.abs(dw) < 1.2) { v.rollVel = (v.rollVel || 0) + dw; return; }
    v.tumbling = true;
    v._tumA = v.roll || 0;
    v._tumT = 0;
    v.rollVel = v.rollVel || 0;
    v._placed = false;
  }
  v.rollVel = Math.max(-9, Math.min(9, v.rollVel + dw));
}

/* Caja rígida rodando: la gravedad frena al subir cada canto y cada caída pierde energía */
function stepTumble(v, dt, onLand) {
  const W = 0.9, H = 0.7, Q = Math.PI / 2;
  const a = v._tumA;
  const s = Math.sin(a), c = Math.cos(a);
  const dh = W * Math.sign(s) * c - H * Math.sign(c) * s;
  v.rollVel -= (22 * dh / ((W * W + H * H) * 4 / 3)) * dt;
  v._tumA = a + v.rollVel * dt;
  v._tumT += dt;
  let rest = false;
  if (Math.floor(a / Q) !== Math.floor(v._tumA / Q)) {
    const hitSpd = Math.abs(v.rollVel);
    v.rollVel *= 0.72;
    if (hitSpd > 2) onLand(hitSpd);
    rest = Math.abs(v.rollVel) < 1.2;
  }
  if (rest || v._tumT > 4) {
    v._tumA = Math.round(v._tumA / Q) * Q;
    v.rollVel = 0;
    v.tumbling = false;
  }
  v.roll = wrapAngle(v._tumA);
}

function wrapAngle(a) {
  let x = (a || 0) % (Math.PI * 2);
  if (x > Math.PI) x -= Math.PI * 2;
  else if (x < -Math.PI) x += Math.PI * 2;
  return x;
}

function getVehicleCgHeight(w) {
  if (!w) return 0.78;
  if (w.type === 'bus') return 1.38;
  if (w.type === 'truck' || w.type === 'yukon' || w.type === 'ford_f150_raptor' || w.type === 'toyota_hilux_dakar') return 0.98;
  if (w.type === 'yamaha_raptor_700' || w.type === 'canam_outlander_1000') return 0.58;
  if (w.type === 'buggy_baja' || w.type === 'porsche_911_dakar') return 0.80;
  if (w.type === 'electric' || w.type === 'lambo' || w.type === 'huracan') return 0.68;
  return 0.78;
}

function getChassisSuspSpec(w) {
  const t = w && w.type;
  if (t === 'saveiro') return { springK: 62, dampK: 18.5, squatMax: 0.05, squatK: 64, squatDamp: 18.5 };
  if (t === 'electric' || t === 'lambo' || t === 'huracan') return { springK: 54, dampK: 17.0, squatMax: 0.11, squatK: 58, squatDamp: 17.5 };
  if (t === 'ford_f150_raptor' || t === 'toyota_hilux_dakar') return { springK: 32, dampK: 12.2, squatMax: 0.24, squatK: 34, squatDamp: 12.8 };
  if (t === 'buggy_baja' || t === 'porsche_911_dakar') return { springK: 38, dampK: 13.5, squatMax: 0.21, squatK: 40, squatDamp: 14.0 };
  if (t === 'yamaha_raptor_700' || t === 'canam_outlander_1000') return { springK: 42, dampK: 13.0, squatMax: 0.16, squatK: 46, squatDamp: 14.2 };
  if (t === 'truck' || t === 'yukon') return { springK: 36, dampK: 13.5, squatMax: 0.18, squatK: 38, squatDamp: 14.0 };
  if (t === 'bus') return { springK: 30, dampK: 12.2, squatMax: 0.17, squatK: 32, squatDamp: 12.6 };
  if (t === 'moto' || (w && w.bike)) {
    if (w && (w.isKtm450 || w.isCrf450)) return { springK: 38, dampK: 11.8, squatMax: 0.16, squatK: 44, squatDamp: 13.5 };
    return { springK: 42, dampK: 12.5, squatMax: 0.09, squatK: 52, squatDamp: 15.5 };
  }
  return { springK: 44, dampK: 15.0, squatMax: 0.145, squatK: 46, squatDamp: 15.4 };
}

export function getVehicleContactLift(w, roll, pitch) {
  if (!w || w.type === 'moto' || w.bike) return 0;
  const halfL = w.type === 'bus' ? 3.5 : w.type === 'truck' ? 1.75 : 1.42;
  const halfW = w.type === 'bus' ? 1.05 : 0.88;
  const cgH = getVehicleCgHeight(w);
  const cR = Math.cos(roll || 0), sR = Math.sin(roll || 0);
  const cP = Math.cos(pitch || 0), sP = Math.sin(pitch || 0);
  /* Zona muerta para cabeceo/balanceo normal de suspensión; por encima levanta el centro para apoyar la punta que toca el piso */
  const exP = Math.max(0, Math.abs(sP) - 0.10);
  const exR = Math.max(0, Math.abs(sR * cP) - 0.14);
  const minWheelY = -halfW * exR - halfL * exP;
  const minRoofY = 2 * cgH * cR * cP - halfW * 0.78 * Math.abs(sR * cP) - halfL * 0.75 * Math.abs(sP);
  return Math.max(0, -Math.min(minWheelY, minRoofY));
}

/* ---------- Ruedas separadas: rodado, dirección delantera y suspensión visual por rueda ---------- */
export function updateVehicleWheels(w, dt, isNear = true, isPlayer = false) {
  const g = w && w.m;
  if (!g || !g.wheels || !g.wheels.length) return;
  const wheels = g.wheels;
  const isTwoWheel = (w.type === 'moto' || !!w.bike);
  const isOffroadLongTravel = w.type === 'buggy_baja' || w.type === 'ford_f150_raptor' || w.type === 'toyota_hilux_dakar' || w.type === 'porsche_911_dakar' || w.type === 'yamaha_raptor_700' || w.type === 'canam_outlander_1000' || !!w.isKtm450 || !!w.isCrf450;
  const maxTravel = isOffroadLongTravel ? (isTwoWheel ? 0.18 : 0.24) : w.type === 'truck' ? 0.16 : w.type === 'bus' ? 0.14 : w.type === 'saveiro' ? 0.055 : isTwoWheel ? 0.10 : 0.135;
  const droopY = isOffroadLongTravel ? (isTwoWheel ? -0.14 : -0.18) : isTwoWheel ? -0.075 : w.type === 'saveiro' ? -0.055 : -0.105;

  const rawSteer = cl(w.steerAngle || 0, -0.62, 0.62);
  const absRoll = Math.abs(wrapAngle(w.roll || 0));
  const absPitch = Math.abs(wrapAngle(w.pitch || 0));
  const flipped = !isTwoWheel && (absRoll > 1.25 || absPitch > 1.25);
  const airborne = !!w.airborne;

  const landBump = w._landSuspBump || 0;
  if (landBump > 0) w._landSuspBump = 0;

  /* Suspensión por terreno solo en el vehículo del jugador (y cada 2 frames en móvil) para ahorrar 4×N onSlab/frame */
  const doTerrain = isPlayer && isNear && !airborne && !flipped;
  const sampleWheelsNow = doTerrain && (!IS_MOBILE_PHYS || ((_physFrame & 1) === 0));
  const sinA = doTerrain ? Math.sin(w.a || 0) : 0;
  const cosA = doTerrain ? Math.cos(w.a || 0) : 1;
  const baseGroundY = doTerrain ? (w._vy != null ? w._vy : onSlab(w.x, w.z, w.y)) : 0;
  const pitchTotal = (w.pitch || 0) + (w._slopeP || 0);
  const rollTotal = (w.roll || 0) + (isTwoWheel ? 0 : (w._slopeR || 0));

  /* En el aire o patas arriba las ruedas giran libremente con el acelerador o por inercia */
  if (airborne || flipped) {
    const thr = isPlayer ? (w._throttle || 0) : 0;
    if (Math.abs(thr) > 0.08) {
      w._freeWheelV = cl((w._freeWheelV != null ? w._freeWheelV : (w.v || 0)) + thr * 24 * dt, -14, 34);
    } else {
      w._freeWheelV = (w._freeWheelV != null ? w._freeWheelV : (w.v || 0)) * Math.exp(-1.7 * dt);
    }
  } else {
    w._freeWheelV = w.v || 0;
  }
  const spinSpeed = (airborne || flipped) ? (w._freeWheelV || 0) : (w.v || 0);

  const suspK = 95;
  const suspDamp = 14.5;
  const subDt = Math.min(dt, 0.033);
  const steerLerp = 1 - Math.exp(-16 * dt);

  for (let k = 0; k < wheels.length; k++) {
    const wh = wheels[k];
    if (!wh.spin) {
      if (Math.abs(spinSpeed) > 0.05) {
        wh.rotation.x += (spinSpeed / (wh.userData?.radius || 0.4)) * dt;
      }
      continue;
    }

    /* 1. Rodado sobre eje X */
    if (Math.abs(spinSpeed) > 0.04) {
      wh.spinAng = (wh.spinAng + (spinSpeed / Math.max(wh.radius || 0.38, 0.15)) * dt) % (Math.PI * 2);
      wh.spin.rotation.x = wh.spinAng;
    }

    /* 2. Dirección delantera sobre eje Y */
    if (wh.isFront) {
      wh.steerAng += (rawSteer - wh.steerAng) * steerLerp;
      wh.steer.rotation.y = wh.steerAng;
    }

    /* 3. Suspensión visual independiente por rueda */
    let targetSuspY = 0;
    if (airborne || flipped) {
      targetSuspY = droopY;
    } else if (doTerrain) {
      if (sampleWheelsNow || wh._cachedSuspY == null) {
        const wx = w.x + wh.baseX * cosA + wh.baseZ * sinA;
        const wz = w.z - wh.baseX * sinA + wh.baseZ * cosA;
        const wheelGroundY = onSlab(wx, wz, baseGroundY);
        const chassisDeltaY = -wh.baseZ * Math.sin(pitchTotal) + wh.baseX * Math.sin(rollTotal) + (w.squat || 0);
        wh._cachedSuspY = cl((wheelGroundY - baseGroundY) - chassisDeltaY, -maxTravel, maxTravel);
      }
      targetSuspY = wh._cachedSuspY;
    }

    if (landBump > 0) {
      wh.suspVel += landBump * 2.4;
    }
    const acc = (targetSuspY - wh.suspY) * suspK - wh.suspVel * suspDamp;
    wh.suspVel += acc * subDt;
    wh.suspY = cl(wh.suspY + wh.suspVel * subDt, -maxTravel, maxTravel);
    wh.susp.position.y = wh.baseY + wh.suspY;
  }
}

export function initPhysics(deps = {}) {
  if (deps.dmg) _dmgFn = deps.dmg;
  if (deps.say) _sayFn = deps.say;
  if (deps.snd) _sndFn = deps.snd;
  GameState.hooks = GameState.hooks || {};
  GameState.hooks.enterVehicle = enterVehicle;
  GameState.hooks.forceDetachPlayerVehicle = forceDetachPlayerVehicle;
  GameState.hooks.ejectFromMoto = ejectFromMoto;
  GameState.hooks.launchFromMotoCrash = launchFromMotoCrash;
  registerResetHandler(() => {
    _coyoteT = 0;
    _wasGrounded = true;
    _lastStepIdx = 0;
    _lastVeh = null;
    _prevHorn = false;
    _hornCd = 0;
    _skidVfxT = 0;
    _wheelieSparkT = 0;
    _camInited = false;
    _camDist = null;
    _camY = null;
    _camAnchorValid = false;
    _curFov = 62;
    _vehZoomT = 0;
    _aimT = 0;
    _fpBlend = 0;
    _fpTarget = 0;
    _fpStartBlend = 0;
    _fpAnimT = 1;
    _fpAnimDur = FP_ZOOM_DUR;
    _fpZoomSnapTp = false;
    _tpSpringInited = false;
    if (GameState.runtime) GameState.runtime.fpBlend = 0;
    resetStuntState(true);
    const P = GameState.P;
    P.vx = 0;
    P.vz = 0;
    P.doorAction = null;
    for (const v of GameState.world.vehs) {
      resetVehState(v);
      if (v.doors) {
        for (const s of ['fl', 'fr']) {
          if (v.doors[s]) {
            v.doors[s].open = 0;
            v.doors[s].target = 0;
            v.doors[s].mode = 'idle';
            v.doors[s].t = 0;
            v.doors[s].sfxTimer = -1;
          }
        }
      }
    }
    if (GameState.fx) {
      GameState.fx.shake = 0;
      GameState.fx.hitstop = 0;
      GameState.fx._inHitstop = false;
    }
    if (_skidWasOn) {
      _skidWasOn = false;
      GameState.hooks?.onSkid?.(0);
    }
  });
}

export function invalidateHG() {
  HGn = -1;
}

export function hgBuild() {
  const colliders = GameState.world.colliders;
  HG = new Map();
  HGn = colliders.length;
  for (let i = 0; i < colliders.length; i++) {
    const c = colliders[i];
    const a0 = Math.floor(c[0] / 16), a1 = Math.floor(c[2] / 16);
    const b0 = Math.floor(c[1] / 16), b1 = Math.floor(c[3] / 16);
    for (let a = a0; a <= a1; a++) {
      for (let b = b0; b <= b1; b++) {
        const k = a * 4096 + b;
        let l = HG.get(k);
        if (!l) HG.set(k, (l = []));
        l.push(c);
      }
    }
  }
}

/* Colisión círculo-segmento para hojas sólidas de portón (ej. portón automático EV) */
function hitSolidGate(o, r, g) {
  if ((g.kind === 'u_garage_sectional' || g.kind === 'anuel_garage_sectional') && (g.prog || 0) >= 0.62) return false;
  const tx = g.dir * Math.cos(g.ang);
  const tz = -g.dir * Math.sin(g.ang);
  const rx = o.x - g.hx;
  const rz = o.z - g.hz;
  const proj = cl(rx * tx + rz * tz, 0, g.len);
  const qx = g.hx + tx * proj;
  const qz = g.hz + tz * proj;
  const dx = o.x - qx;
  const dz = o.z - qz;
  const distSq = dx * dx + dz * dz;
  const minDist = r + (g.halfT || 0.09);
  if (distSq >= minDist * minDist) return false;
  if (distSq > 1e-10) {
    const d = Math.sqrt(distSq);
    o.x += (dx / d) * (minDist - d);
    o.z += (dz / d) * (minDist - d);
  } else {
    const nx = -g.dir * Math.sin(g.ang);
    const nz = -g.dir * Math.cos(g.ang);
    o.x += nx * minDist;
    o.z += nz * minDist;
  }
  return true;
}

/* Física de contacto cuerpo-portón batiente (empuje bidireccional con inercia angular) */
function resolveSwingGateContact(g, body, r, mass, hooks) {
  const theta = g.ang;
  const tx = g.dir * Math.cos(theta);
  const tz = -g.dir * Math.sin(theta);
  const nx = -g.dir * Math.sin(theta);
  const nz = -g.dir * Math.cos(theta);
  const rx = body.x - g.hx;
  const rz = body.z - g.hz;
  const proj = cl(rx * tx + rz * tz, 0, g.len);
  const qx = g.hx + tx * proj;
  const qz = g.hz + tz * proj;
  const dx = body.x - qx;
  const dz = body.z - qz;
  const distSq = dx * dx + dz * dz;
  const minDist = r + (g.halfT || 0.09);
  if (distSq >= minDist * minDist) return false;

  let cx, cz, pen;
  if (distSq > 1e-10) {
    const d = Math.sqrt(distSq);
    cx = dx / d;
    cz = dz / d;
    pen = minDist - d;
  } else {
    const vDot = (body.vx || 0) * nx + (body.vz || 0) * nz;
    const sgn = vDot > 0 ? -1 : 1;
    cx = nx * sgn;
    cz = nz * sgn;
    pen = minDist;
  }

  const J = -(nx * cx + nz * cz) * proj;
  const atLimit = (J > 0 && g.ang >= g.maxAng - 1e-4) || (J < 0 && g.ang <= g.minAng + 1e-4);
  const effJ = atLimit ? 0 : J;

  const wBody = 1 / mass;
  const wGate = (effJ * effJ) / g.inertia;
  const totalW = wBody + wGate;

  if (totalW > 1e-8) {
    const dTheta = (pen * (effJ / g.inertia)) / totalW;
    const newAng = cl(g.ang + dTheta, g.minAng, g.maxAng);
    const actualDTheta = newAng - g.ang;
    g.ang = newAng;
    const gateMoved = effJ * actualDTheta;
    const bodyMove = Math.max(0, pen - gateMoved);
    body.x += cx * bodyMove;
    body.z += cz * bodyMove;

    const gvx = nx * proj * g.omega;
    const gvz = nz * proj * g.omega;
    const relVn = ((body.vx || 0) - gvx) * cx + ((body.vz || 0) - gvz) * cz;
    if (relVn < 0) {
      const imp = -(1 + 0.05) * relVn / totalW;
      const dOmega = (imp * effJ) / g.inertia;
      g.omega = cl(g.omega + dOmega, -9.0, 9.0);
      const bodyScale = (wGate > 0 && mass <= 1.5) ? 0.55 : 1.0;
      if (body.vx != null && body.vz != null) {
        body.vx += (imp * wBody * bodyScale) * cx;
        body.vz += (imp * wBody * bodyScale) * cz;
      }
      if (Math.abs(dOmega) > 0.65 && (g.sndCd || 0) <= 0) {
        g.sndCd = 0.45;
        hooks?.onGatePush?.(cl(Math.abs(dOmega) / 4, 0.25, 1));
      }
    }
  }
  return true;
}

function collideSwingGates(body, r, mass, hooks) {
  if (GameState.G.inside >= 0) return;
  const gates = GameState.world.gates;
  if (!gates || !gates.length) return;
  for (let iter = 0; iter < 2; iter++) {
    for (let i = 0; i < gates.length; i++) {
      const g = gates[i];
      if (g.kind !== 'swing') continue;
      if (Math.abs(body.x - g.hx) > g.len + r + 0.5 || Math.abs(body.z - g.hz) > g.len + r + 0.5) continue;
      resolveSwingGateContact(g, body, r, mass, hooks);
    }
  }
}

/* Colisión OBB (caja orientada) entre jugador a pie y autos / motos / patrullas */
function resolvePlayerVehicleOBB(P, r, vx, vz, va, hx, hz, hTop) {
  const maxR = hz + r + 1.2;
  const dx = P.x - vx;
  const dz = P.z - vz;
  if (Math.abs(dx) > maxR || Math.abs(dz) > maxR) return false;
  if (P.y >= onSlab(vx, vz, P.y) + hTop - 0.15) return false;

  const cs = Math.cos(va);
  const sn = Math.sin(va);
  const lx = dx * cs - dz * sn;
  const lz = dx * sn + dz * cs;

  const cx = cl(lx, -hx, hx);
  const cz = cl(lz, -hz, hz);
  const ox = lx - cx;
  const oz = lz - cz;
  const d2 = ox * ox + oz * oz;
  if (d2 >= r * r) return false;

  let plx = 0, plz = 0;
  if (d2 > 1e-8) {
    const d = Math.sqrt(d2);
    const push = r - d;
    plx = (ox / d) * push;
    plz = (oz / d) * push;
  } else {
    const penX = hx - Math.abs(lx) + r;
    const penZ = hz - Math.abs(lz) + r;
    if (penX < penZ) plx = lx >= 0 ? penX : -penX;
    else plz = lz >= 0 ? penZ : -penZ;
  }

  const wx = plx * cs + plz * sn;
  const wz = -plx * sn + plz * cs;
  P.x += wx;
  P.z += wz;

  const wLen = Math.hypot(wx, wz);
  if (wLen > 1e-6) {
    const nx = wx / wLen;
    const nz = wz / wLen;
    const vn = (P.vx || 0) * nx + (P.vz || 0) * nz;
    if (vn < 0) {
      P.vx -= vn * nx;
      P.vz -= vn * nz;
    }
  }
  return true;
}

function collidePlayerVehicles(P, r) {
  if (GameState.G.inside >= 0) return;
  const { world } = GameState;
  const vehs = world.vehs;
  for (let i = 0; i < vehs.length; i++) {
    const w = vehs[i];
    if (w._liftY > 0.5 || w._inTrailer || w._inOffroadTrailer) continue;
    let hx = 0.96, hz = 2.15, hTop = 1.45;
    if (w.bike) { hx = 0.34; hz = 0.92; hTop = 1.05; }
    else if (w.type === 'moto') { hx = 0.44; hz = 1.02; hTop = 1.15; }
    else if (w.type === 'truck') { hx = 1.08; hz = 2.68; hTop = 2.05; }
    else if (w.type === 'bus') { hx = 1.15; hz = 5.1; hTop = 2.85; }
    else if (w.type === 'yukon') { hx = 1.12; hz = 2.48; hTop = 1.85; }
    else if (w.type === 'electric') { hx = 1.02; hz = 2.32; hTop = 1.42; }
    else if (w.type === 'lambo') { hx = 1.12; hz = 2.44; hTop = 1.42; }
    else if (w.type === 'bentley') { hx = 1.01; hz = 2.42; hTop = 1.44; }
    else if (w.type === 'rolls') { hx = 0.99; hz = 2.70; hTop = 1.56; }
    else if (w.type === 'saveiro') { hx = 0.90; hz = 2.38; hTop = 1.39; }
    else if (w.type === 'cle53') { hx = 0.98; hz = 2.43; hTop = 1.48; }
    else if (w.type === 'sl_r129') { hx = 0.98; hz = 2.26; hTop = 1.22; }
    else if (w.type === 'pagani') { hx = 1.04; hz = 2.27; hTop = 1.16; }
    else if (w.type === 'bmw_m1') { hx = 0.96; hz = 2.25; hTop = 1.24; }
    else if (w.type === 'corvette') { hx = 1.04; hz = 2.32; hTop = 1.23; }
    else if (w.type === 'huracan') { hx = 1.06; hz = 2.25; hTop = 1.17; }
    else if (w.type === 'honda_acty' || w.isHondaActy) { hx = 0.72; hz = 1.67; hTop = 1.68; }
    else if (w.type === 'porsche_911_dakar') { hx = 0.98; hz = 2.28; hTop = 1.48; }
    else if (w.type === 'buggy_baja') { hx = 1.02; hz = 1.98; hTop = 1.56; }
    else if (w.type === 'ford_f150_raptor') { hx = 1.14; hz = 2.79; hTop = 2.08; }
    else if (w.type === 'toyota_hilux_dakar') { hx = 1.06; hz = 2.64; hTop = 1.96; }
    else if (w.type === 'yamaha_raptor_700') { hx = 0.60; hz = 0.95; hTop = 1.12; }
    else if (w.type === 'canam_outlander_1000') { hx = 0.64; hz = 1.10; hTop = 1.24; }
    resolvePlayerVehicleOBB(P, r, w.x, w.z, w.a, hx, hz, hTop);
  }
  const cops = world.cops;
  for (let i = 0; i < cops.length; i++) {
    const c = cops[i];
    resolvePlayerVehicleOBB(P, r, c.x, c.z, c.a, 0.96, 2.15, 1.45);
  }
}

function isEvGatewayClear(gateCx, gateCz) {
  const { P, world } = GameState;
  if (!P.veh && Math.abs(P.x - gateCx) < 4.0 && P.z > gateCz - 3.9 && P.z < gateCz + 1.4) {
    return false;
  }
  const vehs = world.vehs;
  for (let i = 0; i < vehs.length; i++) {
    const veh = vehs[i];
    if (Math.abs(veh.x - gateCx) < 4.4 && veh.z > gateCz - 4.4 && veh.z < gateCz + 2.4) {
      return false;
    }
  }
  return true;
}

function updateGates(simDt, hooks) {
  if (GameState.G.inside >= 0) return;
  const gates = GameState.world.gates;
  if (!gates || !gates.length) return;
  const ev = GameState.runtime.ev;
  const inEv = !!(ev && GameState.P.veh === ev);

  for (let i = 0; i < gates.length; i++) {
    const g = gates[i];
    if (g.sndCd > 0) g.sndCd = Math.max(0, g.sndCd - simDt);

    if (g.kind === 'swing') {
      if (g.ang === 0 && g.omega === 0) continue;
      const alpha = -g.springK * g.ang - g.dampK * g.omega;
      g.omega += alpha * simDt;
      g.ang += g.omega * simDt;
      if (g.ang > g.maxAng) {
        g.ang = g.maxAng;
        if (g.omega > 0) g.omega *= -0.15;
      } else if (g.ang < g.minAng) {
        g.ang = g.minAng;
        if (g.omega < 0) g.omega *= -0.15;
      }
      if (Math.abs(g.ang) < 0.003 && Math.abs(g.omega) < 0.008) {
        g.ang = 0;
        g.omega = 0;
      }
    } else if (g.kind === 'ev_auto') {
      const evDist = ev ? Math.hypot(ev.x - g.gateCx, ev.z - g.gateCz) : 999;
      const wantOpen = inEv && evDist < 40;
      const targetOpen = wantOpen || (g.wasOpen && !isEvGatewayClear(g.gateCx, g.gateCz));
      if (targetOpen !== g.wasOpen) {
        g.wasOpen = targetOpen;
        if (g.isPrimary) {
          hooks?.onElectricGate?.(targetOpen);
          if (g.ledMat) g.ledMat.color.setHex(targetOpen ? 0x00e5ff : 0xff3d00);
        }
      }
      const targetAng = targetOpen ? g.openAng : 0;
      const diff = targetAng - g.ang;
      if (Math.abs(diff) > 1e-4) {
        const maxSpeed = 2.6;
        const step = Math.sign(diff) * Math.min(Math.abs(diff), maxSpeed * cl(Math.abs(diff) * 2.2 + 0.3, 0.3, 1) * simDt);
        g.ang += step;
        g.omega = simDt > 1e-5 ? step / simDt : 0;
      } else {
        g.ang = targetAng;
        g.omega = 0;
      }
    } else if (g.kind === 'vice_barrier') {
      const P = GameState.P;
      const pRef = P.veh || P;
      const pDist = Math.hypot(pRef.x - g.gateCx, pRef.z - g.gateCz);
      let wantOpen = pDist < 14.0 && Math.abs((pRef.y != null ? pRef.y : g.gateY) - g.gateY) < 3.5;
      if (!wantOpen && GameState.world.vehs) {
        const vehs = GameState.world.vehs;
        for (let vi = 0; vi < vehs.length; vi++) {
          const w = vehs[vi];
          if (Math.hypot(w.x - g.gateCx, w.z - g.gateCz) < 12.5 && Math.abs((w.y != null ? w.y : g.gateY) - g.gateY) < 3.5) {
            wantOpen = true;
            break;
          }
        }
      }
      const targetAng = wantOpen ? g.openAng : 0;
      const diff = targetAng - (g.ang || 0);
      if (Math.abs(diff) > 1e-4) {
        const speed = 2.8;
        const step = Math.sign(diff) * Math.min(Math.abs(diff), speed * simDt);
        g.ang = (g.ang || 0) + step;
      } else {
        g.ang = targetAng;
      }
      if (g.pivot) g.pivot.rotation.z = g.ang;
      continue;
    } else if (g.kind === 'u_garage_sectional' || g.kind === 'anuel_garage_sectional') {
      const targetProg = g.wantOpen ? 1 : 0;
      const diff = targetProg - (g.prog || 0);
      if (Math.abs(diff) > 1e-4) {
        const speed = 0.56; /* ~1.8s smooth opening/closing */
        const step = Math.sign(diff) * Math.min(Math.abs(diff), speed * simDt);
        g.prog = cl((g.prog || 0) + step, 0, 1);
        g.moving = true;
      } else {
        g.prog = targetProg;
        g.moving = false;
      }
      if (typeof g.applyPose === 'function') g.applyPose(g.prog, g.moving);
      continue;
    }

    if (g.pivot) g.pivot.rotation.y = g.ang;
  }
}

function hitAabb(o, r, x0, z0, x1, z1) {
  const px = cl(o.x, x0, x1);
  const pz = cl(o.z, z0, z1);
  const dx = o.x - px;
  const dz = o.z - pz;
  let d = dx * dx + dz * dz;
  if (d >= r * r) return false;
  if (d > 1e-6) {
    d = Math.sqrt(d);
    o.x += (dx / d) * (r - d);
    o.z += (dz / d) * (r - d);
  } else {
    const dl = o.x - x0, dr = x1 - o.x;
    const dt_ = o.z - z0, db = z1 - o.z;
    const mn = Math.min(dl, dr, dt_, db);
    if (mn === dl) o.x = x0 - r;
    else if (mn === dr) o.x = x1 + r;
    else if (mn === dt_) o.z = z0 - r;
    else o.z = z1 + r;
  }
  return true;
}

/* Colisión círculo-AABB con deduplicación y expulsión por cara más cercana */
export function hit(o, r) {
  const colliders = GameState.world.colliders;
  if (HGn !== colliders.length) hgBuild();
  const oY = (o.y != null && Number.isFinite(o.y)) ? o.y : null;
  let h = false;
  const st = ++_hs;
  const a0 = Math.floor((o.x - r) / 16), a1 = Math.floor((o.x + r) / 16);
  const b0 = Math.floor((o.z - r) / 16), b1 = Math.floor((o.z + r) / 16);
  for (let a = a0; a <= a1; a++) {
    for (let b = b0; b <= b1; b++) {
      const l = HG.get(a * 4096 + b);
      if (!l) continue;
      for (let i = 0; i < l.length; i++) {
        const c = l[i];
        if (c._s === st) continue;
        c._s = st;
        if (c.length >= 5 && oY !== null && oY >= c[4]) continue;
        const px = cl(o.x, c[0], c[2]);
        const pz = cl(o.z, c[1], c[3]);
        const dx = o.x - px;
        const dz = o.z - pz;
        let d = dx * dx + dz * dz;
        if (d < r * r) {
          h = true;
          if (d > 1e-6) {
            d = Math.sqrt(d);
            o.x += (dx / d) * (r - d);
            o.z += (dz / d) * (r - d);
          } else {
            const dl = o.x - c[0], dr = c[2] - o.x;
            const dt_ = o.z - c[1], db = c[3] - o.z;
            const mn = Math.min(dl, dr, dt_, db);
            if (mn === dl) o.x = c[0] - r;
            else if (mn === dr) o.x = c[2] + r;
            else if (mn === dt_) o.z = c[1] - r;
            else o.z = c[3] + r;
          }
        }
      }
    }
  }
  if (GameState.G.inside < 0) {
    const cc = GameState.world.circleColliders;
    if (cc && cc.length) {
      for (let i = 0; i < cc.length; i++) {
        const c = cc[i];
        const dx = o.x - c.x;
        const dz = o.z - c.z;
        const minR = r + c.r;
        const d2 = dx * dx + dz * dz;
        if (d2 < minR * minR) {
          h = true;
          if (d2 > 1e-8) {
            const d = Math.sqrt(d2);
            o.x = c.x + (dx / d) * minR;
            o.z = c.z + (dz / d) * minR;
          } else {
            o.x = c.x + minR;
          }
        }
      }
    }
    if (hitStreetlights(o, r)) h = true;
    if (collideViceParking(o, r)) h = true;
    if (collideTerminalCerroComplex(o, r)) h = true;
    if (collideFortaleza(o, r)) h = true;
    if (collideCasaAnuel(o, r)) h = true;
    const mp = GameState.world.mansionPos;
    const mX = mp ? mp.x : MX;
    const mZ = mp ? mp.z : MZ;
    const mDir = mp ? mp.frontDir : 1;
    const nearMansionGate = Math.abs(o.x - mX) < 20 && Math.abs(o.z - (mZ + mDir * 17.4)) < 10;
    const uhp = GameState.world.uHousePos;
    const nearUGarage = uhp && Math.abs(o.x - uhp.x) < 28 && Math.abs(o.z - uhp.z) < 22;
    if (nearMansionGate || nearUGarage) {
      const gates = GameState.world.gates;
      for (let i = 0; i < gates.length; i++) {
        const g = gates[i];
        if (g.kind === 'swing') continue;
        if (g.kind === 'anuel_garage_sectional') continue;
        if (g.kind === 'u_garage_sectional' ? !nearUGarage : !nearMansionGate) continue;
        if (hitSolidGate(o, r, g)) {
          h = true;
        }
      }
    }
    if (r > 0.7 && Math.abs(o.x - mX) < 10 && Math.abs(o.z - (mZ + mDir * 2.5)) < 8) {
      if (mDir >= 0) {
        if (hitAabb(o, r, mX - 4.2, mZ, mX + 4.2, mZ + 3.6)) h = true;
        if (hitAabb(o, r, mX - 3.1, mZ + 3.525, mX + 3.1, mZ + 4.925)) h = true;
      } else {
        if (hitAabb(o, r, mX - 4.2, mZ - 3.6, mX + 4.2, mZ)) h = true;
        if (hitAabb(o, r, mX - 3.1, mZ - 4.925, mX + 3.1, mZ - 3.525)) h = true;
      }
    }
  }
  return h;
}

/* Raymarch contra HG (para disparos, LOS policía y cámara anti-muros) */
export function rayWall(x0, z0, fx, fz, maxD, step = 1) {
  const colliders = GameState.world.colliders;
  if (HGn !== colliders.length) hgBuild();
  for (let s = step; s < maxD; s += step) {
    const x = x0 + fx * s;
    const z = z0 + fz * s;
    const l = HG.get(Math.floor(x / 16) * 4096 + Math.floor(z / 16));
    if (!l) continue;
    for (let i = 0; i < l.length; i++) {
      const c = l[i];
      if (x >= c[0] && x <= c[2] && z >= c[1] && z <= c[3]) return s;
    }
    const cc = GameState.G.inside < 0 && GameState.world.circleColliders;
    if (cc && cc.length) {
      for (let i = 0; i < cc.length; i++) {
        const c = cc[i];
        const dx = x - c.x, dz = z - c.z;
        if (dx * dx + dz * dz <= c.r * c.r) return s;
      }
    }
  }
  return maxD;
}

/* ---------- Sistema de puertas de vehículos (keyframes Blender directos + audio perilla/golpe) ---------- */
const _dq0 = new THREE.Quaternion();
const _dq1 = new THREE.Quaternion();
const _DOOR_UP = new THREE.Vector3(0, 1, 0);


function isEnclosedVehicle(v) {
  return !!v && !v.bike && v.type !== 'moto' && !v.isQuad && v.type !== 'yamaha_raptor_700' && v.type !== 'canam_outlander_1000' && v.type !== 'buggy_baja';
}





/* Entrada con caminata hacia la puerta del conductor */
export function enterVehicle(v) {
  const { G, P, SH, SEAT, runtime } = GameState;
  if (!v || v.type === 'bus' || v.npcDriven || P.veh || P.passenger || P.busRide || G.inside >= 0 || G.paused || G.busy || SH.open || SEAT.on || runtime.dap || GameState.hooks?.isTuningOpen?.()) return;
  if (v.destroyed) {
    _sayFn('💥 Este vehículo está destruido');
    return;
  }
  if (P.ragdollT > 0 || (runtime.pm && RagdollSystem.isActive(runtime.pm))) return;
  P.doorAction = null;

  const spec = getVehicleSeatSpec(v);
  const cs = Math.cos(v.a);
  const sn_ = Math.sin(v.a);
  let dLx = spec.doorLx;
  const dLz = spec.doorLz;
  const ob = getOutdoorBounds(3);

  _probe.x = v.x + cs * dLx + sn_ * dLz;
  _probe.z = v.z - sn_ * dLx + cs * dLz;
  if (_probe.x < ob.minX || _probe.x > ob.maxX || _probe.z < ob.minZ || _probe.z > ob.maxZ || hit(_probe, 0.42)) {
    dLx = -spec.doorLx;
  }

  const dxP = P.x - v.x;
  const dzP = P.z - v.z;
  const localX = dxP * cs - dzP * sn_;
  const localZ = dxP * sn_ + dzP * cs;
  const waypoints = [];
  if (localX * dLx < -0.25) {
    const clearZ = (v.type === 'bus' ? 5.1 : v.r) + 0.75;
    const endZ = localZ >= 0 ? clearZ : -clearZ;
    waypoints.push({ lx: dLx * 0.65, lz: endZ });
  }
  waypoints.push({ lx: dLx, lz: dLz });

  const doorSide = v.type === 'bus' ? 'both' : (dLx >= 0 ? 'fl' : 'fr');
  P.enteringVeh = {
    v,
    phase: 'walk',
    t: 0,
    waypoints,
    wpIdx: 0,
    doorSide,
    armSide: doorSide === 'fr' ? 'R' : 'L',
    startX: P.x,
    startY: P.y,
    startZ: P.z,
    startA: P.a
  };
}

/* Salida segura de vehículo probando offsets libres */
const _probe = { x: 0, z: 0 };

export function forceDetachPlayerVehicle(opts = {}) {
  const { P, runtime, input, fx } = GameState;
  const v = P.veh;
  P.enteringVeh = null;
  P.exitingVeh = null;
  P.doorAction = null;
  if (v) {
    if (opts.stopVehicle !== false) {
      v.v = 0;
      v.vx = 0;
      v.vz = 0;
      v.vy = 0;
      v.yawVel = 0;
      v.steerAngle = 0;
      v._steerInput = 0;
    }
    v.wl = 0;
    v.wp = 0;
    v.wpVel = 0;
    v._braking = false;
    v._raceWasActive = false;
    v._racePhase = 'idle';
    v._raceBrakeT = 0;
    setRaceBrakeLights(v, false);
    P.veh = null;
    _lastVeh = null;
    GameState.hooks?.notifyLocalVehPark?.(v);
  }
  input.wheelie = 0;
  resetStuntState(true);
  if (_skidWasOn) {
    _skidWasOn = false;
    GameState.hooks?.onSkid?.(0);
  }
  if (opts.showPlayer !== false && runtime.pm) {
    runtime.pm.visible = !input.fp;
    runtime.pm.scale.setScalar(runtime.pm.rig?.baseScale || PERSON_SCALE);
    runtime.pm.rotation.set(0, P.a || 0, 0);
  }
  return v;
}

export function exitVehicle() {
  const { P, G, runtime } = GameState;
  const v = P.veh;
  if (!v || GameState.hooks?.isTuningOpen?.()) return;
  const seatSpec = getVehicleSeatSpec(v);
  const cs = Math.cos(v.a);
  const sn_ = Math.sin(v.a);
  const offs = v.type === 'bus'
    ? [
        [-cs * 2.15 + sn_ * 3.85, sn_ * 2.15 + cs * 3.85],
        [cs * 2.15 + sn_ * 3.85, -sn_ * 2.15 + cs * 3.85],
        [-cs * 2.6, sn_ * 2.6],
        [cs * 2.6, -sn_ * 2.6],
        [sn_ * 6.2, cs * 6.2],
        [-sn_ * 6.2, -cs * 6.2]
      ]
    : seatSpec.isRhd
      ? [
          [-cs * 2.1 + sn_ * seatSpec.doorLz, sn_ * 2.1 + cs * seatSpec.doorLz],
          [cs * 2.1 + sn_ * seatSpec.doorLz, -sn_ * 2.1 + cs * seatSpec.doorLz],
          [-sn_ * (v.r + 1.4), -cs * (v.r + 1.4)],
          [sn_ * (v.r + 1.4), cs * (v.r + 1.4)],
          [-cs * 3.2, sn_ * 3.2],
          [cs * 3.2, -sn_ * 3.2]
        ]
      : [
          [cs * 2.6, -sn_ * 2.6],
          [-cs * 2.6, sn_ * 2.6],
          [-sn_ * (v.r + 1.4), -cs * (v.r + 1.4)],
          [sn_ * (v.r + 1.4), cs * (v.r + 1.4)],
          [cs * 3.6, -sn_ * 3.6],
          [-cs * 3.6, sn_ * 3.6]
        ];
  const ob = getOutdoorBounds(3);
  let ex = v.x + offs[0][0];
  let ez = v.z + offs[0][1];
  for (let i = 0; i < offs.length; i++) {
    const cx = v.x + offs[i][0];
    const cz = v.z + offs[i][1];
    if (cx < ob.minX || cx > ob.maxX || cz < ob.minZ || cz > ob.maxZ) continue;
    _probe.x = cx;
    _probe.z = cz;
    _probe.y = v.y;
    if (!hit(_probe, 0.5)) {
      ex = cx;
      ez = cz;
      break;
    }
  }
  const enclosed = isEnclosedVehicle(v);
  const ejectVx = v.vx || 0;
  const ejectVz = v.vz || 0;
  const ejectSpd = Math.hypot(ejectVx, ejectVz);
  v.yawVel = 0;
  v.steerAngle = 0;
  v._steerInput = 0;
  v.wl = 0;
  v.wp = 0;
  v.wpVel = 0;
  v._braking = false;
  v._raceWasActive = false;
  v._racePhase = 'idle';
  v._raceBrakeT = 0;
  setRaceBrakeLights(v, false);
  GameState.input.wheelie = 0;
  /* Conserva una fracción de inercia si el jugador se baja en movimiento */
  v.vx *= 0.45;
  v.vz *= 0.45;
  v.v = v.vx * sn_ + v.vz * cs;

  const endX = cl(ex, ob.minX, ob.maxX);
  const endZ = cl(ez, ob.minZ, ob.maxZ);
  _probe.x = endX;
  _probe.z = endZ;
  _probe.y = v.y;
  hit(_probe, 0.5);
  const endY = onSlab(_probe.x, _probe.z, v.y);

  P.vy = 0;
  P.vx = 0;
  P.vz = 0;
  P.veh = null;
  _lastVeh = null;
  GameState.hooks?.notifyLocalVehPark?.(v);
  resetStuntState(false);
  if (_skidWasOn) {
    _skidWasOn = false;
    GameState.hooks?.onSkid?.(0);
  }
  const exitLocalX = (endX - v.x) * cs - (endZ - v.z) * sn_;
  const exitDoorSide = v.type === 'bus' ? 'both' : (exitLocalX >= 0 ? 'fl' : 'fr');
  if (ejectSpd > 13) {
    P.x = _probe.x;
    P.z = _probe.z;
    P.y = endY;
    if (runtime.pm) {
      runtime.pm.position.set(P.x, P.y, P.z);
      runtime.pm.rotation.set(0, P.a, 0);
      runtime.pm.visible = !GameState.input.fp;
    }
    GameState.hooks?.ragdollPlayer?.(ejectVx * 0.72, 2.8, ejectVz * 0.72, 'chest', 1.3);
  } else {
    const seatPose = getVehicleSeatWorldPose(v, null, null, _seatPoseTmp);
    const spec = seatPose.spec;
    P.x = seatPose.x;
    P.y = seatPose.y;
    P.z = seatPose.z;
    P.a = v.a;
    P.exitingVeh = {
      v,
      t: 0,
      dur: spec.isMoto ? 0.24 : 0.40,
      startX: seatPose.x,
      startY: seatPose.y,
      startZ: seatPose.z,
      endX: _probe.x,
      endY,
      endZ: _probe.z,
      startA: v.a,
      endA: Math.atan2(_probe.x - seatPose.x, _probe.z - seatPose.z),
      startPitch: seatPose.pitch,
      startRoll: seatPose.roll,
      startScale: spec.baseScale,
      isMoto: spec.isMoto,
      doorSide: exitDoorSide,
      armSide: exitDoorSide === 'fr' ? 'R' : 'L',
      enclosed
    };
    if (runtime.pm) {
      runtime.pm.position.set(P.x, P.y, P.z);
      runtime.pm.rotation.set(seatPose.pitch, P.a, seatPose.roll);
      runtime.pm.scale.setScalar(spec.baseScale * PERSON_SCALE);
      runtime.pm.visible = !GameState.input.fp;
    }
  }
}

/* Umbrales para salir volando al chocar rápido en moto */
const MOTO_EJECT_SPEED = 16;
const MOTO_EJECT_IMPACT = 12;

/* Expulsión violenta de moto/bici por loop-out, caída lateral o choque a alta velocidad / wheelie */
function ejectFromMoto(v, impX, impY, impZ, dmgAmt, msg, ragOpts = null) {
  const { P, fx, input, runtime, hooks } = GameState;
  if (!v || P.veh !== v) return false;
  const o = ragOpts || {};
  const ob = getOutdoorBounds(3);
  const seatPose = getVehicleSeatWorldPose(v, null, null, _seatPoseTmp);
  const cs = Math.cos(v.a), sn_ = Math.sin(v.a);
  P.x = cl(seatPose.x, ob.minX, ob.maxX);
  P.z = cl(seatPose.z, ob.minZ, ob.maxZ);
  P.y = seatPose.y + (o.liftY || 0);
  P.vy = 0;
  P.vx = 0;
  P.vz = 0;
  if (runtime.pm) {
    runtime.pm.scale.setScalar(PERSON_SCALE);
    runtime.pm.position.set(P.x, P.y, P.z);
    runtime.pm.rotation.set(0, v.a, 0);
    runtime.pm.visible = true;
  }
  v.wp = 0;
  v.wpVel = 0;
  v.wl = 0;
  v._braking = false;
  v._raceWasActive = false;
  v._racePhase = 'idle';
  v._raceBrakeT = 0;
  setRaceBrakeLights(v, false);
  v.steerAngle = 0;
  v._steerInput = 0;
  v.yawVel = (v.yawVel || 0) + (Math.random() < 0.5 ? 1 : -1) * rnd(3.5, 6.5);
  v.roll = (Math.random() < 0.5 ? 1 : -1) * 0.85;
  v.vx *= 0.68;
  v.vz *= 0.68;
  v.v = v.vx * sn_ + v.vz * cs;
  P.veh = null;
  _lastVeh = null;
  GameState.hooks?.notifyLocalVehPark?.(v);
  failStunt('💥 Caída en moto');
  input.wheelie = 0;
  if (_skidWasOn) {
    _skidWasOn = false;
    hooks?.onSkid?.(0);
  }
  const spd = Math.hypot(v.vx, v.vz);
  hooks?.onCrash?.(Math.max(9, spd));
  fx.shake = Math.min(1, (fx.shake || 0) + cl(Math.max(spd, Math.hypot(impX, impZ)) / 22, 0.25, 0.85));
  hooks?.spawnSparks?.(v.x, onSlab(v.x, v.z) + 0.45, v.z, 16, 0xffaa33);
  if (dmgAmt > 0) _dmgFn(dmgAmt);
  hooks?.ragdollPlayer?.(
    impX,
    impY,
    impZ,
    o.hitZone || 'pelvis',
    o.duration != null ? o.duration : 2.1,
    false,
    o
  );
  if (msg) _sayFn(msg);
  return true;
}

/* Lanza al jugador en ragdoll en la dirección en que venía conduciendo la moto antes del impacto */
function launchFromMotoCrash(v, preVx, preVz, impactSpd, msg = '¡Saliste volando de la moto!') {
  if (!v || GameState.P.veh !== v) return false;
  const preSpd = Math.hypot(preVx || 0, preVz || 0);
  const dirX = preSpd > 0.1 ? preVx / preSpd : Math.sin(v.a || 0);
  const dirZ = preSpd > 0.1 ? preVz / preSpd : Math.cos(v.a || 0);
  const effSpd = Math.max(preSpd, impactSpd || 0);
  const launchSpd = cl(effSpd * 0.92, 13, 30);
  const impY = cl(4.4 + (impactSpd || effSpd) * 0.20, 5.0, 10.0);
  const spin = cl((impactSpd || effSpd) * 0.16, 2.4, 5.4);
  const dmgAmt = cl(12 + (impactSpd || effSpd) * 1.1, 14, 50);
  const duration = cl(2.1 + (impactSpd || effSpd) * 0.055, 2.2, 3.6);

  return ejectFromMoto(
    v,
    dirX * launchSpd,
    impY,
    dirZ * launchSpd,
    dmgAmt,
    msg,
    {
      hitZone: 'pelvis',
      uniform: true,
      duration,
      angVx: dirZ * spin,
      angVy: (Math.random() - 0.5) * 2.4,
      angVz: -dirX * spin,
      vehHitCd: 0.45,
      liftY: 0.16
    }
  );
}

/* Dinámica angular realista de wheelie (equilibrio, freno trasero, wobble y loop-out) */
function updateWheeliePhysics(v, st, throttle, hb, ix, wheelieInput, vLong, spd2d, nFwdX, nFwdZ, simDt) {
  if (!st.motoLean) return false;
  const { fx, hooks } = GameState;
  if (v.wp == null) v.wp = 0;
  if (v.wpVel == null) v.wpVel = 0;

  const balanceAng = 0.88; // ~50.4° punto de equilibrio real
  const canLift = vLong > (v.bike ? 3.2 : 2.4);
  const pullInput = wheelieInput && canLift;

  const gravTorque = v.wp > 0.001 ? -6.2 * Math.sin(balanceAng - v.wp) : 0;
  const speedFactor = cl((vLong - 1.8) / 5.5, 0.25, 1.0);
  const pullTorque = pullInput ? (v.bike ? 6.6 : 7.5) * speedFactor : 0;

  const speedRatio = cl(Math.abs(vLong) / st.mxs, 0, 1);
  let engineTorque = 0;
  if (throttle > 0.08 && canLift && (v.wp > 0.06 || pullInput)) {
    const baseEng = v.bike ? 1.45 : (v.wp > 0.08 ? 4.5 : 2.4);
    engineTorque = throttle * baseEng * (1 - 0.52 * speedRatio);
  }

  let brakeTorque = 0;
  if (v.wp > 0.005 && (hb || throttle < -0.1)) {
    brakeTorque = hb ? -14.0 : -10.5 * Math.abs(throttle);
  }
  if (v.wp > 0 && vLong <= 1.2) {
    brakeTorque -= 5.0;
  }

  const dampTorque = -v.wpVel * (v.wp > 0.04 ? 2.5 : 4.2);
  const wpAcc = gravTorque + pullTorque + engineTorque + brakeTorque + dampTorque;

  v.wpVel += wpAcc * simDt;
  v.wp += v.wpVel * simDt;

  if (v.wp <= 0) {
    if (v.wpVel < -3.6) {
      const slam = Math.abs(v.wpVel);
      hooks.onCrash?.(Math.min(12, slam * 1.5));
      fx.shake = Math.min(1, (fx.shake || 0) + cl(slam * 0.055, 0.1, 0.42));
      v.pitchVel += slam * 0.35;
      if (slam > 5.8 && spd2d > 13) {
        v.rollVel += (Math.random() < 0.5 ? 1 : -1) * 3.8;
        _dmgFn(cl((slam - 5.2) * 3.2, 4, 13));
        _sayFn('¡Bajaste la moto de golpe!');
      }
    }
    v.wp = 0;
    v.wpVel = 0;
  }

  v.wl = v.wp > 0.12 ? 1 : 0;

  if (v.wp > 0.18) {
    const wlFrac = cl((v.wp - 0.15) / 0.85, 0, 1);
    const wobbleScale = (Math.abs(ix) * 3.6 + cl((spd2d - 16) / 14, 0, 1) * 1.9) * wlFrac;
    v.rollVel += (-ix * 3.4 * wlFrac + (Math.random() - 0.5) * wobbleScale * 2.4) * simDt;
    if (v.wp > 0.28 && Math.abs(v.roll) > 0.56) {
      const side = Math.sign(v.roll);
      const rightX = Math.cos(v.a), rightZ = -Math.sin(v.a);
      ejectFromMoto(
        v,
        v.vx * 0.8 + rightX * side * 4.5,
        cl(2.8 + spd2d * 0.12, 3.0, 6.2),
        v.vz * 0.8 + rightZ * side * 4.5,
        cl(10 + spd2d * 0.95, 12, 42),
        '¡Perdiste el equilibrio haciendo wheelie!'
      );
      return true;
    }
  }

  if (v.wp >= 1.12 && v.wp < 1.38) {
    _wheelieSparkT -= simDt;
    if (_wheelieSparkT <= 0) {
      _wheelieSparkT = 0.045;
      const rearDist = v.bike ? 0.75 : 0.85;
      hooks.spawnSparks?.(
        v.x - nFwdX * rearDist,
        onSlab(v.x, v.z) + 0.14,
        v.z - nFwdZ * rearDist,
        4,
        0xffaa33
      );
      fx.shake = Math.min(1, (fx.shake || 0) + 0.08);
    }
    v.vx *= Math.exp(-1.8 * simDt);
    v.vz *= Math.exp(-1.8 * simDt);
    v.v = v.vx * nFwdX + v.vz * nFwdZ;
  }

  if (v.wp >= 1.38) {
    ejectFromMoto(
      v,
      v.vx * 0.45 - nFwdX * 4.8,
      cl(3.8 + spd2d * 0.14, 4.0, 7.5),
      v.vz * 0.45 - nFwdZ * 4.8,
      cl(14 + spd2d * 1.15, 16, 52),
      '¡Te pasaste de rosca! Te diste vuelta'
    );
    return true;
  }

  return false;
}

/* ---------- Control automático de frenado/largada para carreras paralelas ---------- */
function setRaceBrakeLights(v, on) {
  if (!v) return;
  const b = v._hlMats;
  if (on) {
    v._raceBrakeLightsOn = true;
    if (!b) return;
    for (let i = 0; i < b.tail.length; i++) {
      b.tail[i].emissive.setRGB(1.0, 0.05, 0.02);
    }
    for (let i = 0; i < b.nb.length; i++) {
      b.nb[i].emissiveIntensity = 1.6;
    }
  } else if (v._raceBrakeLightsOn) {
    v._raceBrakeLightsOn = false;
    const amt = v._hlOn ? (v._hlAmt >= 0 ? v._hlAmt : 0) : 0;
    if (b) {
      for (let i = 0; i < b.tail.length; i++) {
        b.tail[i].emissive.setRGB(0.85 * amt, 0, 0);
      }
      for (let i = 0; i < b.nb.length; i++) {
        b.nb[i].emissiveIntensity = 0.85 * amt;
      }
    }
    /* Fuerza resincronización exacta en updateVehicleLights() al siguiente frame */
    v._hlAmt = -1;
  }
}

/* Calcula frenado natural progresivo y alineación suave hacia stopTarget sin snaps ni oscilación */
function applyRaceControl(v, st, race, vLong, vLat, simDt) {
  const phase = race ? race.phase : 'idle';
  if (!race || (phase !== 'braking' && phase !== 'countdown')) {
    return null;
  }

  if (v._racePhase !== phase) {
    v._racePhase = phase;
    if (phase === 'braking') v._raceBrakeT = 0;
  }
  if (phase === 'braking') {
    v._raceBrakeT = (v._raceBrakeT || 0) + simDt;
  }

  const out = _raceCtrlOut;
  out.phase = phase;
  out.brakeDecel = 0;
  out.hold = phase === 'countdown';
  out.brakeLights = true;
  out.yawStep = 0;
  out.glideX = 0;
  out.glideZ = 0;
  out.microDamp = false;

  const maxBrakeDecel = cl(st.brake * 0.55, 8.5, 19.0);
  const comfortDecel = cl(st.brake * 0.34, 6.0, 12.0);
  const pedalRamp = cl(0.28 + ((v._raceBrakeT || 0) / 0.22) * 0.72, 0.28, 1.0);
  const spd = Math.hypot(vLong, vLat);
  const stopT = race.stopTarget;
  const hasTarget = !!(stopT && Number.isFinite(stopT.x) && Number.isFinite(stopT.z));
  const tgtYaw = (hasTarget && Number.isFinite(stopT.yaw)) ? stopT.yaw : v.a;

  if (phase === 'braking') {
    if (hasTarget) {
      const tFwdX = Math.sin(tgtYaw);
      const tFwdZ = Math.cos(tgtYaw);
      const dxT = stopT.x - v.x;
      const dzT = stopT.z - v.z;
      const alongErr = dxT * tFwdX + dzT * tFwdZ;
      const distT = Math.hypot(dxT, dzT);

      if (vLong > 0.35 && alongErr > 0.15) {
        /* Desaceleración cinemática para detenerse suavemente justo en stopTarget */
        const reqDecel = (vLong * vLong) / (2 * Math.max(alongErr, 0.25));
        const minRamp = reqDecel > maxBrakeDecel * 0.8 ? 0.65 : 0.28;
        const ramp = cl(minRamp + ((v._raceBrakeT || 0) / 0.22) * (1 - minRamp), minRamp, 1.0);
        out.brakeDecel = cl(reqDecel, 2.0, maxBrakeDecel) * ramp;
      } else if (Math.abs(vLong) > 0.35) {
        /* Si ya pasó levemente stopTarget o venía en reversa: frenar suave en el lugar sin dar marcha atrás */
        out.brakeDecel = comfortDecel * pedalRamp;
      } else {
        out.microDamp = true;
        out.brakeDecel = comfortDecel;
        /* Micro-deslizamiento final suave (< 0.8m) para quedar exactamente parejos sin teleport */
        if (distT > 0.03 && distT < 0.8) {
          const gFrac = 1 - Math.exp(-3.5 * simDt);
          const maxStep = 0.55 * simDt;
          const stepLen = Math.min(distT * gFrac, maxStep);
          out.glideX = (dxT / distT) * stepLen;
          out.glideZ = (dzT / distT) * stepLen;
        }
      }

      /* Alineación gradual de orientación hacia stopTarget.yaw */
      const yawErr = wrapAngle(tgtYaw - v.a);
      if (Math.abs(yawErr) < 0.96 && Math.abs(yawErr) > 0.002) {
        const alignRate = spd > 0.35 ? 2.6 : 1.8;
        out.yawStep = yawErr * (1 - Math.exp(-alignRate * simDt));
      }
    } else {
      if (Math.abs(vLong) > 0.35) {
        out.brakeDecel = comfortDecel * pedalRamp;
      } else {
        out.microDamp = true;
        out.brakeDecel = comfortDecel;
      }
    }
  } else {
    /* countdown (3, 2, 1): frenos mantenidos, sin acelerar ni dar reversa */
    out.brakeDecel = maxBrakeDecel;
    out.microDamp = spd < 0.6;
    if (hasTarget) {
      const dxT = stopT.x - v.x;
      const dzT = stopT.z - v.z;
      const distT = Math.hypot(dxT, dzT);
      if (distT > 0.02 && distT < 0.8 && spd < 0.5) {
        const gFrac = 1 - Math.exp(-4.0 * simDt);
        const maxStep = 0.45 * simDt;
        const stepLen = Math.min(distT * gFrac, maxStep);
        out.glideX = (dxT / distT) * stepLen;
        out.glideZ = (dzT / distT) * stepLen;
      }
      const yawErr = wrapAngle(tgtYaw - v.a);
      if (Math.abs(yawErr) < 0.55 && Math.abs(yawErr) > 0.002) {
        out.yawStep = yawErr * (1 - Math.exp(-2.2 * simDt));
      }
    }
  }

  return out;
}

/* Salto con coyote time ~100ms */
export function jump() {
  const { G, P, SH, runtime } = GameState;
  if (G.paused || G.busy || runtime.mOpen || runtime.dap || P.veh || P.passenger || P.busRide || SH.open) return;
  if (P.ragdollT > 0 || RagdollSystem.isActive(runtime.pm)) return;
  if (P.y <= onSlab(P.x, P.z, P.y) + 0.04 || _coyoteT > 0) {
    P.vy = 8.5;
    P._jumpUpT = 0;
    P._fallT = 0;
    P._landT = 0;
    P._pivotT = 0;
    _coyoteT = 0;
    _wasGrounded = false;
    GameState.hooks?.onJump?.();
  }
}

export function updatePhysics(dt) {
  _physFrame++;
  const { G, P, SH, SEAT, input, world, runtime, time } = GameState;
  const hooks = GameState.hooks || (GameState.hooks = {});
  const fx = GameState.fx || (GameState.fx = {});
  const { keys } = input;
  const pm = runtime.pm;
  const LIM = G.lim;

  /* Limitar dt para estabilidad numérica de resortes y derrapes */
  const simDt = Math.min(dt, 0.05);

  /* Hitstop de impacto */
  if (fx.hitstop > 0) {
    fx._inHitstop = true;
    fx.hitstop = Math.max(0, fx.hitstop - dt);
  } else {
    fx._inHitstop = false;
  }

  /* Cooldown de drag manual de cámara y bocina */
  if (input.dragCooldown > 0) input.dragCooldown = Math.max(0, input.dragCooldown - dt);
  if (_hornCd > 0) _hornCd = Math.max(0, _hornCd - dt);
  if (fx.shake > 0) fx.shake = Math.max(0, fx.shake - dt * 2.5);
  if (fx.stunt && fx.stunt.lastTimer > 0) {
    fx.stunt.lastTimer = Math.max(0, fx.stunt.lastTimer - dt);
    if (fx.stunt.lastTimer <= 0) fx.stunt.lastText = '';
  }
  if (_stunt.comboT > 0) {
    _stunt.comboT = Math.max(0, _stunt.comboT - dt);
    if (_stunt.comboT <= 0 && _stunt.score < 25) _stunt.combo = 1;
  }

  const tuningOpen = !!hooks.isTuningOpen?.();

  if (GameState.intro && GameState.intro.active) {
    /* Mantener portones (garage de la Quinta en U) y vehículos cercanos visibles/sincronizados durante la intro */
    const maxVehDIntro = GameState.O.perf ? 95 : 155;
    const introVehs = world.vehs || [];
    for (let i = 0; i < introVehs.length; i++) {
      const w = introVehs[i];
      if (!w || !w.m) continue;
      const dist = Math.hypot(w.x - P.x, w.z - P.z);
      if (!w._introControlled) {
        const vy = onSlab(w.x, w.z, w.y);
        w._vy = vy;
        if (w.y == null) w.y = vy;
        w.m.position.set(w.x, vy + (w._liftY || 0), w.z);
        w.m.rotation.set(w.pitch || 0, w.a || 0, w.roll || 0);
      }
      const vVis = dist < maxVehDIntro && (dist < 28 || w._introControlled || FrustumCull.intersects(w.x, (w._vy || 0) + 1.1, w.z, (w.r || 2) + 1.8));
      if (w.m.visible !== vVis) w.m.visible = vVis;
      if (hooks.updateVehicleDetail) hooks.updateVehicleDetail(w, dist, !!w._introControlled);
    }
    updateGates(simDt, hooks);
    _camInited = false;
    _camDist = null;
    _camY = null;
    _tpSpringInited = false;
    _fpZoomSnapTp = false;
    return;
  }

  if (G.busy || SEAT.on || tuningOpen) {
    input.jx = 0;
    input.jy = 0;
    input.vehLeft = 0;
    input.vehRight = 0;
    input.vehGas = 0;
    input.vehRev = 0;
    if (!tuningOpen) {
      for (const k in keys) keys[k] = 0;
    }
  }

  const v = P.veh;

  let ix = cl(
    input.jx
      + ((keys.KeyD || keys.ArrowRight || (v && input.vehRight)) ? 1 : 0)
      - ((keys.KeyA || keys.ArrowLeft || (v && input.vehLeft)) ? 1 : 0),
    -1, 1
  );
  let iy = cl(
    input.jy
      + ((keys.KeyS || keys.ArrowDown || (v && input.vehRev)) ? 1 : 0)
      - ((keys.KeyW || keys.ArrowUp || (v && input.vehGas)) ? 1 : 0),
    -1, 1
  );
  if (SH.open || tuningOpen) ix = iy = 0;

  /* Detectar entrada a vehículo */
  if (v !== _lastVeh) {
    if (v && !_lastVeh) {
      if (v.vx == null) v.vx = Math.sin(v.a) * (v.v || 0);
      if (v.vz == null) v.vz = Math.cos(v.a) * (v.v || 0);
      if (v.yawVel == null) v.yawVel = 0;
      if (v.steerAngle == null) v.steerAngle = 0;
      if (v._steerInput == null) v._steerInput = 0;
      if (!v._savedTuningApplied && hooks.applySavedTuning) {
        hooks.applySavedTuning(v);
        v._savedTuningApplied = true;
      }
      resetStuntState(false);
    } else if (!v && _lastVeh) {
      resetStuntState(false);
      if (_skidWasOn) {
        _skidWasOn = false;
        hooks.onSkid?.(0);
      }
    }
    _lastVeh = v;
  }

  /* Bocina en vehículo (o alternar sirena en patrulla robada) */
  const hornPressed = !!(v && !SH.open && !G.busy && !tuningOpen && (input.horn || keys.KeyH));
  if (hornPressed) {
    if (!_prevHorn) {
      if (v.type === 'patrol') {
        v.sirenOn = !v.sirenOn;
        _hornCd = 0.35;
      } else {
        if (!input.horn) hooks.onHorn?.();
        _hornCd = 0.42;
      }
      const npcs = world.npcs;
      for (let i = 0; i < npcs.length; i++) {
        const n = npcs[i];
        if (!n.dn && Math.hypot(n.x - v.x, n.z - v.z) < 16) {
          n.md = 2;
          n.mt = 4;
        }
      }
    } else if (_hornCd <= 0 && v.type !== 'patrol') {
      _hornCd = 0.42;
      hooks.onHorn?.();
    }
  }
  _prevHorn = hornPressed;

  /* Simulación de movimiento */
  if (!fx._inHitstop) {
    if (v && !tuningOpen) {
      const st = getVehStats(v);
      const tun = getTuningMods(v);
      if (v.vx == null) v.vx = Math.sin(v.a) * (v.v || 0);
      if (v.vz == null) v.vz = Math.cos(v.a) * (v.v || 0);
      if (v.y == null) v.y = onSlab(v.x, v.z);
      if (v.vy == null) v.vy = 0;
      if (v.airborne == null) v.airborne = false;
      if (v.yawVel == null) v.yawVel = 0;
      if (v.steerAngle == null) v.steerAngle = 0;
      if (v._steerInput == null) v._steerInput = 0;
      if (v.roll == null) v.roll = 0;
      if (v.rollVel == null) v.rollVel = 0;
      if (v.pitch == null) v.pitch = 0;
      if (v.pitchVel == null) v.pitchVel = 0;

      const fwdX = Math.sin(v.a), fwdZ = Math.cos(v.a);
      const rightX = Math.cos(v.a), rightZ = -Math.sin(v.a);

      let vLong = v.vx * fwdX + v.vz * fwdZ;
      let vLat = v.vx * rightX + v.vz * rightZ;
      const prevLong = vLong;
      const prevLat = vLat;

      /* Control automático de carrera paralela o staging off-road */
      const raceCtrl = applyRaceControl(v, st, GameState.race, vLong, vLat, simDt);
      const stagingCtrl = !raceCtrl ? hooks.getOffroadStagingControl?.(v, simDt) : null;
      if (raceCtrl) {
        v._raceWasActive = true;
        v._braking = true;
        setRaceBrakeLights(v, raceCtrl.brakeLights);
      } else if (stagingCtrl && stagingCtrl.brakeLights) {
        v._braking = true;
        setRaceBrakeLights(v, true);
      } else if (v._raceWasActive || v._raceBrakeLightsOn) {
        v._raceWasActive = false;
        v._racePhase = 'idle';
        v._raceBrakeT = 0;
        v._braking = false;
        if ((v._pedal || 0) < 0) v._pedal = 0;
        setRaceBrakeLights(v, false);
      }

      /* Pedales progresivos: el acelerador y el freno no pasan de 0 a 100 al instante */
      let throttle = 0;
      let hb = false;
      let shiftHeld = false;
      let driftBtn = false;
      let shiftDrift = false;
      let wheelieInput = false;
      if (raceCtrl) {
        /* Bloquear acelerador, reversa, freno de mano y wheelie sin mutar input/keys ni audio/cámara */
        v._pedal = 0;
        v._throttle = 0;
        throttle = 0;
        hb = false;
        shiftHeld = false;
        driftBtn = false;
        shiftDrift = false;
        wheelieInput = false;
      } else if (stagingCtrl) {
        const rawPedal = cl(stagingCtrl.throttle || 0, -1, 1);
        const pedal0 = v._pedal || 0;
        const pedalRate = Math.abs(rawPedal) > Math.abs(pedal0) && rawPedal * pedal0 >= 0 ? 7.5 : 14.0;
        v._pedal = pedal0 + cl(rawPedal - pedal0, -pedalRate * simDt, pedalRate * simDt);
        throttle = v._pedal;
        v._throttle = throttle;
        hb = !!stagingCtrl.handbrake;
        shiftHeld = false;
        driftBtn = false;
        shiftDrift = false;
        wheelieInput = false;
      } else {
        const rawPedal = -iy;
        const pedal0 = v._pedal || 0;
        const pedalRate = Math.abs(rawPedal) > Math.abs(pedal0) && rawPedal * pedal0 >= 0 ? 7.0 : 14.0;
        v._pedal = pedal0 + cl(rawPedal - pedal0, -pedalRate * simDt, pedalRate * simDt);
        throttle = v._pedal; // +1 acelerar, -1 frenar/reversa
        v._throttle = throttle;
        hb = !!(input.handbrake || keys.Space);
        shiftHeld = !!(keys.ShiftLeft || keys.ShiftRight || input.run);
        /* Botón táctil de derrape (solo autos) */
        driftBtn = !!input.drift;
      }
      const effIx = raceCtrl ? 0 : (stagingCtrl ? cl(stagingCtrl.steer || 0, -1, 1) : ix);
      const spd = Math.hypot(vLong, vLat);
      const isCar4W = !st.motoLean;
      const curAbsRoll = Math.abs(wrapAngle(v.roll || 0));
      const curAbsPitch = Math.abs(wrapAngle(v.pitch || 0));
      const isFlipped = isCar4W && !v.airborne && (curAbsRoll > 1.22 || curAbsPitch > 1.22 || (!!v.tumbling && curAbsRoll > 0.5));
      v.flipped = isFlipped;

      if (!raceCtrl && !stagingCtrl) {
        shiftDrift = (driftBtn || shiftHeld) && !st.motoLean;
        wheelieInput = !!(input.wheelie || shiftHeld);
      }

      const flatCnt = v._flatCount || 0;
      const flatSpdMul = v.destroyed ? 0.05 : Math.max(0.45, 1 - flatCnt * 0.16);
      const effectiveMxs = st.mxs * tun.topMul * flatSpdMul;

      /* 1. Dirección progresiva (ease-in al inicio, retorno rápido al soltar o contravolantear) sensible a la velocidad */
      const speedSteerScale = 1 / (1 + spd * 0.016);
      /* Agarre extra al doblar rápido: subir FAST_TURN_BOOST para doblar todavía más */
      const FAST_TURN_BOOST = 0.6;
      const fastTurnMul = 1 + FAST_TURN_BOOST * cl((spd - 8) / 18, 0, 1);
      const wheelieSteerScale = st.motoLean && (v.wp || 0) > 0.12 ? cl(1 - (v.wp / 0.85) * 0.82, 0.14, 1.0) : 1.0;
      const maxSteer = st.steerMax * speedSteerScale * wheelieSteerScale;
      const flatBias = flatCnt > 0 ? (v._flatPull || 0) * 0.11 * cl(spd / 8, 0, 1) : 0;

      const desiredSteerInput = Math.abs(effIx) > 0.05 ? -effIx : 0;
      const speedRampMul = 1.18 / (1 + spd * 0.014);
      const steerRampRate = (st.steerRate / 5.0) * 2.0 * speedRampMul;
      const steerReturnRate = st.steerReturn * 0.70;
      let sIn = v._steerInput || 0;
      let remDt = simDt;

      /* Al soltar o contravolantear (cruzando hacia 0), vuelve ágil hasta el centro */
      if (sIn !== 0 && (desiredSteerInput === 0 || sIn * desiredSteerInput < 0)) {
        const retStep = steerReturnRate * remDt;
        if (Math.abs(sIn) <= retStep) {
          remDt = Math.max(0, remDt - Math.abs(sIn) / Math.max(steerReturnRate, 1e-4));
          sIn = 0;
        } else {
          sIn -= Math.sign(sIn) * retStep;
          remDt = 0;
        }
      }
      if (remDt > 0 && sIn !== desiredSteerInput) {
        const diff = desiredSteerInput - sIn;
        const movingAway = Math.abs(desiredSteerInput) > Math.abs(sIn);
        const rate = movingAway ? steerRampRate : steerReturnRate;
        const step = rate * remDt;
        sIn = Math.abs(diff) <= step ? desiredSteerInput : sIn + Math.sign(diff) * step;
      }
      v._steerInput = cl(sIn, -1, 1);

      const absS = Math.abs(v._steerInput);
      const steerCurve = Math.sign(v._steerInput) * (0.22 * absS + 0.78 * absS * absS);
      const targetSteer = (steerCurve * maxSteer) + flatBias;
      const steerK = 1 - Math.exp(-22 * simDt);
      v.steerAngle += (targetSteer - v.steerAngle) * steerK;

      /* 2. Fuerzas longitudinales (solo si hay contacto con el piso y no está volcado ni destruido) */
      let longForce = 0;
      const effThrottle = v.destroyed ? 0 : throttle;
      const isBraking = !v.airborne && !isFlipped && (
        raceCtrl
          ? Math.abs(vLong) > 0.05
          : ((effThrottle < -0.1 && vLong > 0.6) || (effThrottle > 0.1 && vLong < -0.6))
      );

      if (!v.airborne && !isFlipped) {
        if (raceCtrl) {
          if (raceCtrl.microDamp) {
            /* Micro-amortiguación final limpia sin rebote ni velocidad residual */
            vLong *= Math.exp(-18 * simDt);
            if (Math.abs(vLong) < 0.08) vLong = 0;
          } else if (Math.abs(vLong) > 0.05) {
            const decelStep = Math.min(Math.abs(vLong), raceCtrl.brakeDecel * simDt);
            vLong -= Math.sign(vLong) * decelStep;
          } else {
            vLong = 0;
          }
          if (raceCtrl.hold && Math.abs(vLong) < 0.25) vLong = 0;
        } else {
          if (hb) {
            const hbBrake = v.bike ? st.brake * 0.9 : st.brake * 0.58;
            if (Math.abs(vLong) > 0.1) longForce -= Math.sign(vLong) * hbBrake;
            else vLong = 0;
          } else if (isBraking) {
            longForce += effThrottle * Math.min(st.brake * 0.65, 19);
          } else if (Math.abs(effThrottle) > 0.08) {
            const maxRef = effThrottle > 0 ? effectiveMxs : Math.abs(st.rev);
            const accelMul = tun.accelMul * Math.max(0.55, 1 - flatCnt * 0.14);
            /* Abajo manda la tracción; arriba, la potencia del motor (empuja menos cuanto más rápido) */
            const traction = Math.min(st.ac * 0.68, 17) * accelMul;
            const powerSpeed = Math.abs(maxRef) * 0.5;
            longForce += effThrottle * traction * Math.min(1, powerSpeed / Math.max(Math.abs(vLong), 0.1));
          }
          const dragK = Math.max(0.0008, (Math.min(st.ac * 0.68, 17) * 0.5 - st.rollRes) / (st.mxs * st.mxs * tun.topMul * tun.topMul));
          const aeroDrag = -dragK * vLong * Math.abs(vLong);
          const flatDrag = flatCnt > 0 && Math.abs(vLong) > 0.1 ? -Math.sign(vLong) * (flatCnt * 1.4) : 0;
          const rollingDrag = Math.abs(vLong) > 0.05 ? -Math.sign(vLong) * st.rollRes : 0;
          longForce += aeroDrag + rollingDrag + flatDrag;
          vLong += longForce * simDt;
          if (!isBraking && Math.abs(effThrottle) <= 0.08 && Math.abs(vLong) < 0.08) vLong = 0;
          vLong = cl(vLong, st.rev * flatSpdMul, effectiveMxs);
        }
      } else if (isFlipped) {
        /* Fricción fuerte raspando el techo contra el piso */
        vLong *= Math.exp(-3.4 * simDt);
        if (Math.abs(vLong) < 0.08) vLong = 0;
      } else {
        vLong += (-st.drag * 0.25 * vLong * Math.abs(vLong)) * simDt;
      }

      const longAccel = (vLong - prevLong) / Math.max(simDt, 1e-4);

      /* 3. Transferencia de peso */
      const weightTransfer = (v.airborne || isFlipped) ? 0 : cl(-longAccel * 0.016, -0.32, 0.35);
      const frontLoad = 1 + weightTransfer;
      const rearLoad = 1 - weightTransfer;

      /* 4. Dinámica de giro (en el aire conserva inercia rotacional; Space+A/D gira yaw suave) */
      const dirSign = vLong >= -0.2 ? 1 : -1;
      const lowSpdBlend = cl(spd / 2.8, 0, 1);
      const slipAngle = spd > 1.2 ? Math.atan2(vLat, Math.abs(vLong) + 0.5) : 0;
      if (v.spinT > 0) v.spinT -= simDt;
      if (raceCtrl) {
        v.yawVel *= Math.exp(-14 * simDt);
        if (Math.abs(v.yawVel) < 0.02) v.yawVel = 0;
        v.a += raceCtrl.yawStep;
      } else if (v.spinT > 0 && !v.airborne && !isFlipped) {
        v.yawVel *= Math.exp(-1.3 * simDt);
      } else if (!v.airborne && !isFlipped) {
        const ackermannYaw = (vLong / st.wheelbase) * Math.tan(v.steerAngle) * frontLoad;
        const powerOversteer = shiftDrift && Math.abs(effIx) > 0.08 && spd > 5
          ? Math.sign(v.steerAngle || -slipAngle) * 0.42 * Math.max(0.45, Math.abs(throttle))
          : 0;
        const hbMultiplier = (shiftDrift && spd > 5) ? st.hbYawBoost * 1.06 : (hb && spd > 5 && !v.bike) ? st.hbYawBoost : 1.0;
        /* El agarre limita cuánto se puede doblar: a más velocidad, curvas más abiertas */
        const gripYaw = st.latGrip * tun.gripMul * 1.05 * fastTurnMul * (shiftDrift || hb ? 2.0 : 1.0) * (isBraking ? 0.8 : 1.0) / Math.max(Math.abs(vLong), 1);
        const targetYaw = (cl(ackermannYaw * hbMultiplier, -gripYaw, gripYaw) + powerOversteer) * lowSpdBlend;
        const alignTorque = -slipAngle * (shiftDrift ? 1.35 : hb ? 1.25 : 2.85) * dirSign * lowSpdBlend;
        const yawAccel = (targetYaw - v.yawVel) * st.yawDamp * 1.5 + alignTorque;
        v.yawVel += yawAccel * simDt;
        v.yawVel = cl(v.yawVel, -2.9, 2.9);
        if (spd < 0.15) v.yawVel *= Math.exp(-12 * simDt);
      } else if (isFlipped) {
        v.yawVel *= Math.exp(-3.8 * simDt);
      } else {
        if (isCar4W && hb && Math.abs(effIx) > 0.08) {
          v.yawVel = cl(v.yawVel - effIx * 3.4 * simDt, -3.2, 3.2);
        }
        v.yawVel *= Math.exp(-1.1 * simDt);
      }

      v.a += v.yawVel * simDt;

      /* 5. Reproyectar velocidad sobre la nueva orientación del chasis */
      const nFwdX = Math.sin(v.a), nFwdZ = Math.cos(v.a);
      const nRightX = Math.cos(v.a), nRightZ = -Math.sin(v.a);

      const worldVx = vLong * fwdX + vLat * rightX;
      const worldVz = vLong * fwdZ + vLat * rightZ;
      let newLong = worldVx * nFwdX + worldVz * nFwdZ;
      let newLat = worldVx * nRightX + worldVz * nRightZ;

      /* 6. Fuerza lateral de neumáticos + apoyo real en peraltes del Circuito Off-Road */
      const bermInfo = (!v.airborne && !isFlipped && !raceCtrl) ? getOffroadBermInfo(v.x, v.z) : null;
      const bermGripBoost = (bermInfo && bermInfo.slope > 0.04) ? (1 + cl(bermInfo.slope * 0.90, 0, 0.45)) : 1.0;
      const absLat = Math.abs(newLat);
      if (raceCtrl && !v.airborne && !isFlipped) {
        newLat *= Math.exp(-(raceCtrl.hold || raceCtrl.microDamp ? 18 : 10) * simDt);
        if (Math.abs(newLat) < 0.06) newLat = 0;
      } else if (!v.airborne && !isFlipped) {
        const isDrifting = shiftDrift || hb;
        const flatGripMul = (flatCnt > 0 ? Math.max(0.45, 1 - flatCnt * 0.22) : 1.0) * (v.spinT > 0 ? 0.35 : 1.0) * tun.gripMul * bermGripBoost;
        let baseGrip = (shiftDrift ? st.driftGrip * 0.92 : hb ? st.driftGrip : st.latGrip * cl(rearLoad, 0.80, 1.25) * fastTurnMul) * flatGripMul;
        const saturation = 1 / (1 + Math.pow(absLat / st.gripPeak, 1.55));
        const effectiveGrip = isDrifting
          ? baseGrip * (0.48 + 0.52 * saturation)
          : baseGrip * (0.55 + 0.45 * saturation);
        const latScale = isDrifting ? Math.max(1.05, absLat * 0.42) : Math.max(1.15, absLat * 0.50);
        /* Círculo de fricción: el neumático que frena o acelera fuerte agarra menos de costado */
        const used = cl(Math.abs(longAccel) / 18, 0, 1);
        const tireMax = (isDrifting ? st.driftGrip * 1.3 : st.latGrip * fastTurnMul) * flatGripMul * Math.sqrt(1 - 0.3 * used * used);
        const latDecel = Math.min(absLat, Math.min(effectiveGrip * latScale, tireMax) * simDt);
        newLat -= Math.sign(newLat) * latDecel;
      } else if (isFlipped) {
        newLat *= Math.exp(-3.4 * simDt);
      }

      /* Arrastre longitudinal por ir cruzado (drifting frena ligeramente el avance) */
      if (absLat > 2.2) {
        const scrubDrag = cl((absLat - 2.2) * (shiftDrift ? 0.045 : 0.085), 0, shiftDrift ? 0.55 : 0.95);
        newLong *= Math.exp(-scrubDrag * simDt);
      }

      /* Reconstruir velocidad global */
      v.vx = newLong * nFwdX + newLat * nRightX;
      v.vz = newLong * nFwdZ + newLat * nRightZ;
      /* Empuje centrípeto del peralte hacia el interior de la curva (permite doblar apoyado a fondo) */
      if (bermInfo && bermInfo.slope > 0.04) {
        const preSpd = Math.hypot(v.vx, v.vz);
        if (preSpd > 2.5) {
          const sinBank = bermInfo.slope / Math.hypot(1, bermInfo.slope);
          const bankEngage = cl((preSpd - 2.5) / 8.0, 0, 1);
          const bankAccel = 18.0 * sinBank * bankEngage;
          v.vx += bermInfo.inwardX * bankAccel * simDt;
          v.vz += bermInfo.inwardZ * bankAccel * simDt;
          newLong = v.vx * nFwdX + v.vz * nFwdZ;
        }
      }
      v.v = newLong;

      const spd2d = Math.hypot(v.vx, v.vz);

      /* 7. Derrape: audio + partículas en ambas ruedas traseras (suprimido en frenado ABS de carrera) */
      const slipRatio = spd2d > 4.0 ? cl(Math.abs(newLat) / 7.5, 0, 1) : 0;
      const hardBrake = (hb && spd2d > 5.0) ? cl(spd2d / 16, 0.4, 1) : 0;
      const skidIntensity = (v.bike || v.airborne || raceCtrl) ? 0 : Math.max(slipRatio, hardBrake);

      if (skidIntensity > 0.03 || _skidWasOn) {
        hooks.onSkid?.(skidIntensity);
        _skidWasOn = skidIntensity > 0.03;
      }

      if (skidIntensity > 0.25) {
        _skidVfxT -= simDt;
        if (_skidVfxT <= 0) {
          _skidVfxT = 0.038;
          const wy = onSlab(v.x, v.z) + 0.16;
          const rearDist = v.type === 'moto' ? 0.85 : v.type === 'yamaha_raptor_700' ? 0.62 : v.type === 'canam_outlander_1000' ? 0.72 : v.type === 'ford_f150_raptor' ? 1.72 : v.type === 'toyota_hilux_dakar' ? 1.60 : v.type === 'bus' ? 2.4 : v.type === 'rolls' ? 1.62 : (v.type === 'electric' || v.type === 'lambo' || v.type === 'huracan') ? 1.4 : (v.type === 'honda_acty' || v.isHondaActy) ? 1.05 : 1.35;
          const rx = v.x - nFwdX * rearDist;
          const rz = v.z - nFwdZ * rearDist;
          const smokeCol = hb ? 0xdde2e6 : 0xc2c9cf;
          if (v.type === 'moto') {
            hooks.spawnSparks?.(rx, wy, rz, 3, smokeCol);
          } else {
            const trackHalf = v.type === 'bus' ? 0.92 : (v.type === 'truck' || v.type === 'ford_f150_raptor') ? 0.98 : (v.type === 'toyota_hilux_dakar' || v.type === 'buggy_baja') ? 0.92 : v.type === 'porsche_911_dakar' ? 0.86 : v.type === 'yamaha_raptor_700' ? 0.52 : v.type === 'canam_outlander_1000' ? 0.56 : (v.type === 'lambo' || v.type === 'cle53') ? 0.95 : (v.type === 'pagani' || v.type === 'corvette' || v.type === 'huracan') ? 0.86 : (v.type === 'bmw_m1' || v.type === 'sl_r129') ? 0.78 : (v.type === 'electric' || v.type === 'rolls') ? 0.86 : v.type === 'saveiro' ? 0.74 : (v.type === 'honda_acty' || v.isHondaActy) ? 0.62 : 0.72;
            hooks.spawnSparks?.(rx + nRightX * trackHalf, wy, rz + nRightZ * trackHalf, 2, smokeCol);
            hooks.spawnSparks?.(rx - nRightX * trackHalf, wy, rz - nRightZ * trackHalf, 2, smokeCol);
          }
        }
      } else {
        _skidVfxT = 0;
      }

      /* 8. Suspensión realista, control aéreo 360° y física de vuelcos estilo GTA V */
      const latAccel = (newLat - prevLat) / Math.max(simDt, 1e-4) + v.yawVel * newLong;
      if (v.tumbling) {
        stepTumble(v, simDt, spdHit => {
          hooks.onCrash?.(Math.min(16, spdHit * 2));
          fx.shake = Math.min(1, (fx.shake || 0) + Math.min(0.55, spdHit * 0.08));
          hooks.spawnSparks?.(v.x, onSlab(v.x, v.z) + 0.3, v.z, 10, 0xffcc44);
          if (spdHit > 4) _dmgFn(spdHit * 0.6);
        });
        v.pitch *= Math.exp(-6 * simDt);
        v.pitchVel = 0;
        const slow = Math.exp(-1.1 * simDt);
        if (Math.abs(v.roll) > 0.5) { v.vx *= slow; v.vz *= slow; }
      } else if (v.airborne && isCar4W) {
        /* Control aéreo equilibrado (A/D = roll moderado; sin input se auto-nivela suavemente) */
        const hasRollIn = Math.abs(ix) > 0.06;
        const airRollTorque = hasRollIn ? (-ix * 5.2) : (-wrapAngle(v.roll) * 1.4);
        /* Acelerar o frenar ya no clava la trompa: el auto se nivela y sigue apenas la trayectoria */
        const airPitchTarget = cl(-v.vy * 0.012, -0.10, 0.10);
        const airPitchTorque = (airPitchTarget - v.pitch) * 9.0;
        const rollDamp = Math.exp(-(hasRollIn ? 1.6 : 2.8) * simDt);
        const pitchDamp = Math.exp(-4.5 * simDt);
        v.rollVel = cl((v.rollVel + airRollTorque * simDt) * rollDamp, -3.4, 3.4);
        v.pitchVel = cl((v.pitchVel + airPitchTorque * simDt) * pitchDamp, -2.9, 2.9);
        v.roll = wrapAngle(v.roll + v.rollVel * simDt);
        v.pitch = wrapAngle(v.pitch + v.pitchVel * simDt);
      } else if (isCar4W && (curAbsRoll > 1.15 || curAbsPitch > 1.15)) {
        /* Volcado o sobre el costado: asentado en el techo si no hay input; A/D da la vuelta completa para enderezar */
        const rWrap = wrapAngle(v.roll);
        const hasSelfRight = Math.abs(ix) > 0.08;
        if (hasSelfRight) {
          const selfRightTorque = ix * 15.0 + Math.sin(rWrap) * 3.2;
          v.rollVel = cl(v.rollVel + (selfRightTorque - v.rollVel * 2.5) * simDt, -6.5, 6.5);
        } else {
          const diffRoof = wrapAngle(Math.round(rWrap / (Math.PI / 2)) * (Math.PI / 2) - rWrap);
          v.rollVel = cl(v.rollVel + (diffRoof * 10.5 - v.rollVel * 4.2) * simDt, -6.0, 6.0);
        }
        v.roll = wrapAngle(rWrap + v.rollVel * simDt);

        const pWrap = wrapAngle(v.pitch);
        v.pitchVel = cl(v.pitchVel + (-pWrap * 14.0 - v.pitchVel * 4.8) * simDt, -5.5, 5.5);
        v.pitch = wrapAngle(pWrap + v.pitchVel * simDt);

        /* Chispas al raspar el techo contra el piso */
        if (isFlipped && spd2d > 1.4) {
          v._roofSparkT = (v._roofSparkT || 0) - simDt;
          if (v._roofSparkT <= 0) {
            v._roofSparkT = 0.045;
            hooks.spawnSparks?.(v.x, onSlab(v.x, v.z) + 0.14, v.z, 3, 0xffcc44);
          }
        }
      } else {
        const suspSpec = getChassisSuspSpec(v);
        let targetRoll;
        if (st.motoLean && !v.bike) {
          /* Inclinación progresiva de carrera (MotoGP) en motos al doblar a alta velocidad */
          const fwdSpd = Math.max(0, newLong);
          const steerNorm = -(v._steerInput || 0); // +1 derecha (-X), -1 izquierda (+X)
          const wheelieLeanMul = cl(1 - (v.wp || 0) * 1.45, 0.18, 1);
          const airLeanMul = v.airborne ? 0.28 : 1;
          const raceMax = st.raceLeanMax || 0.82;
          const raceSpdT = es_(cl((fwdSpd - 10) / 24, 0, 1));
          const centrip = -v.yawVel * fwdSpd;
          const turnDemand = cl(steerNorm * 0.72 + cl(centrip / 24, -1, 1) * 0.42, -1, 1);
          const lowLean = newLong < -0.5
            ? cl(v.steerAngle * cl(spd2d / 10, 0, 1) * 0.22, -0.22, 0.22)
            : cl(-v.steerAngle * cl(spd2d / 12, 0, 1) * st.rollScale * 1.35, -0.44, 0.44);
          const raceLeanRoll = turnDemand * raceMax;
          targetRoll = (lowLean * (1 - raceSpdT) + raceLeanRoll * raceSpdT) * wheelieLeanMul * airLeanMul;

          /* Descolgue del cuerpo del piloto hacia el interior de la curva a media/alta velocidad */
          const bodySpdT = es_(cl((fwdSpd - 9) / 21, 0, 1));
          const rollNorm = cl((v.roll || 0) / Math.max(raceMax, 0.4), -1, 1);
          const targetBodyLean = cl((rollNorm * 0.68 + steerNorm * 0.42) * bodySpdT * wheelieLeanMul * airLeanMul, -1, 1);
          v.raceLean = (v.raceLean || 0) + (targetBodyLean - (v.raceLean || 0)) * (1 - Math.exp(-11 * simDt));
        } else {
          targetRoll = st.motoLean
            ? cl(-v.steerAngle * cl(spd2d / 14, 0, 1) * st.rollScale * 1.45, -0.52, 0.52)
            : cl(latAccel * 0.0085 * (st.rollScale / 0.095), -0.16, 0.16);
          v.raceLean = 0;
        }
        const targetPitch = cl(-longAccel * st.pitchScale, -0.09, 0.105);

        const springK = st.motoLean ? ((v.wp || 0) > 0.22 ? 16 : (!v.bike ? 36 : suspSpec.springK)) : suspSpec.springK;
        const dampK = st.motoLean ? ((v.wp || 0) > 0.22 ? 4.2 : (!v.bike ? 11.8 : suspSpec.dampK)) : suspSpec.dampK;

        const prevPitch = v.pitch;
        const prevRoll = v.roll;

        /* Si una punta (delantera o trasera) quedó levantada tras un salto, cae por gravedad real una sola vez */
        if (isCar4W && Math.abs(v.pitch) > 0.11) {
          const gravAccP = -Math.sign(v.pitch) * (22.0 + Math.abs(v.pitch) * 18.0);
          v.pitchVel = cl(v.pitchVel + (gravAccP - v.pitchVel * 1.6) * simDt, -9.5, 9.5);
          v.pitch = wrapAngle(v.pitch + v.pitchVel * simDt);
        } else {
          v.pitchVel += ((targetPitch - v.pitch) * springK - v.pitchVel * dampK) * simDt;
          v.pitch = wrapAngle(v.pitch + v.pitchVel * simDt);
        }

        /* Golpe seco sin subibaja cuando la punta opuesta cae y toca el asfalto */
        if (isCar4W && v._slamPitch && ((prevPitch * v.pitch <= 0) || Math.abs(v.pitch) < 0.05)) {
          const slamSpd = Math.abs(v.pitchVel);
          if (slamSpd > 1.2) {
            v._landSuspBump = Math.max(v._landSuspBump || 0, cl(slamSpd * 0.22, 0.3, 1.2));
            v.squatVel = cl((v.squatVel || 0) - cl(slamSpd * 0.14, 0.15, 0.95), -2.4, 2.4);
            fx.shake = Math.min(1, (fx.shake || 0) + cl(slamSpd / 24, 0.05, 0.30));
            if (slamSpd > 3.2) hooks.onCrash?.(Math.min(11, slamSpd * 1.3));
          }
          v.pitch = cl(v.pitch, -0.04, 0.04);
          v.pitchVel *= 0.08;
          v._slamPitch = 0;
        }

        /* Caída firme por gravedad si quedó apoyado en dos ruedas laterales sin llegar a volcar */
        if (isCar4W && Math.abs(v.roll) > 0.18) {
          const gravAccR = -Math.sign(v.roll) * (20.0 + Math.abs(v.roll) * 16.0);
          v.rollVel = cl(v.rollVel + (gravAccR - v.rollVel * 1.8) * simDt, -8.5, 8.5);
          v.roll = wrapAngle(v.roll + v.rollVel * simDt);
        } else {
          v.rollVel += ((targetRoll - v.roll) * springK - v.rollVel * dampK) * simDt;
          v.roll = wrapAngle(v.roll + v.rollVel * simDt);
        }

        if (isCar4W && v._slamRoll && ((prevRoll * v.roll <= 0) || Math.abs(v.roll) < 0.06)) {
          const slamSpdR = Math.abs(v.rollVel);
          if (slamSpdR > 1.2) {
            v._landSuspBump = Math.max(v._landSuspBump || 0, cl(slamSpdR * 0.20, 0.25, 1.1));
            v.squatVel = cl((v.squatVel || 0) - cl(slamSpdR * 0.12, 0.12, 0.8), -2.4, 2.4);
          }
          v.roll = cl(v.roll, -0.05, 0.05);
          v.rollVel *= 0.08;
          v._slamRoll = 0;
        }
      }

      /* 8a. Compresión vertical pesada del chasis (amortiguamiento crítico estilo GTA V) */
      {
        const sqSpec = getChassisSuspSpec(v);
        if (v.airborne || isFlipped) {
          const sqRelax = 1 - Math.exp(-8.0 * simDt);
          v.squat = (v.squat || 0) * (1 - sqRelax);
          v.squatVel = 0;
        } else {
          const sq = v.squat || 0;
          const sqV = v.squatVel || 0;
          const sqAcc = -sq * sqSpec.squatK - sqV * sqSpec.squatDamp;
          v.squatVel = sqV + sqAcc * simDt;
          v.squat = cl(sq + v.squatVel * simDt, -sqSpec.squatMax, 0.025);
          if (Math.abs(v.squat) < 1e-4 && Math.abs(v.squatVel) < 1e-3) {
            v.squat = 0;
            v.squatVel = 0;
          }
        }
      }

      /* 8b. Física realista de wheelie (en frenado/cuenta regresiva de carrera la rueda baja suave a 0) */
      let ejectedByWheelie = false;
      if (raceCtrl) {
        if (st.motoLean && (v.wp || 0) > 0) {
          v.wpVel = (v.wpVel || 0) + (-(v.wp || 0) * 14.0 - (v.wpVel || 0) * 6.5) * simDt;
          v.wp = (v.wp || 0) + v.wpVel * simDt;
          if (v.wp <= 0.004) {
            v.wp = 0;
            v.wpVel = 0;
          }
          v.wl = v.wp > 0.12 ? 1 : 0;
        }
      } else {
        ejectedByWheelie = updateWheeliePhysics(v, st, throttle, hb, ix, wheelieInput, newLong, spd2d, nFwdX, nFwdZ, simDt);
      }

      if (!ejectedByWheelie) {
        /* 9. Integración de posición y colisión contra muros con respuesta realista */
        if (raceCtrl && (raceCtrl.glideX !== 0 || raceCtrl.glideZ !== 0)) {
          v.x += raceCtrl.glideX;
          v.z += raceCtrl.glideZ;
        }
        collideVehicleWithStreetlights(v, hooks);
        const preVx = v.vx, preVz = v.vz;
        const wall = moveWithWalls(v, simDt, hit);
        if (wall) {
          const { speed: impactSpd, nx, nz } = wall;
          v.pitchVel += cl(impactSpd * 0.04, 0, 0.8);
          startSpin(v, impactSpd);
          if (impactSpd > 3) hitRoll(v, v.vx - preVx, v.vz - preVz);
          if (impactSpd > 3.5) {
            hooks.onCrash?.(impactSpd);
            fx.shake = Math.min(1, (fx.shake || 0) + cl(impactSpd / 24, 0.1, 0.78));
            hooks.spawnSparks?.(wall.x, onSlab(v.x, v.z) + 0.65, wall.z, Math.min(18, 4 + (impactSpd | 0)), 0xffcc44);
          }
          v.v = v.vx * nFwdX + v.vz * nFwdZ;
          if (impactSpd > 10) {
            failStunt('💥 Choque · combo perdido');
          }
          if (impactSpd > 11) {
            _dmgFn(impactSpd * (v.type === 'bus' ? 0.08 : v.type === 'yukon' ? 0.1 : (v.type === 'electric' || v.type === 'lambo' || v.type === 'huracan' || v.type === 'rolls') ? 0.14 : 0.22));
          }
          if ((v.type === 'moto' || v.bike) && (v.wp || 0) > 0.18 && impactSpd > 5.5) {
            launchFromMotoCrash(v, preVx, preVz, impactSpd, '¡Chocaste haciendo wheelie!');
          } else if (v.type === 'moto' && !v.bike && Math.hypot(preVx, preVz) >= MOTO_EJECT_SPEED && impactSpd >= MOTO_EJECT_IMPACT) {
            launchFromMotoCrash(v, preVx, preVz, impactSpd, '¡Saliste volando de la moto!');
          }
        }

        collideSwingGates(v, v.r, 12.0, hooks);

        const obVeh = getOutdoorBounds(5);
        const minVehX = obVeh.minX;
        const maxVehX = obVeh.maxX;
        const minVehZ = obVeh.minZ;
        const maxVehZ = obVeh.maxZ;
        if (v.x < minVehX || v.x > maxVehX) { v.x = cl(v.x, minVehX, maxVehX); v.vx *= 0.2; }
        if (v.z < minVehZ || v.z > maxVehZ) { v.z = cl(v.z, minVehZ, maxVehZ); v.vz *= 0.2; }

        /* 9b. Física vertical: despegue en crestas/barrancos, gravedad, vuelcos en cordones y aterrizaje */
        {
          const groundY = onSlab(v.x, v.z, v.y);
          if (!v.airborne) {
            const prevY = v.y;
            const dGround = groundY - prevY;
            const impliedVy = cl(dGround / Math.max(simDt, 1e-4), -20, 26);
            let gVy = v._groundVy || 0;
            /* Cordón o escalón: antes del salto el suelo venía plano. No es una rampa y no debe lanzar el auto */
            let isStep = false;
            if (Math.abs(dGround) > 0.05 && spd2d > 0.5) {
              const ux = v.vx / spd2d, uz = v.vz / spd2d;
              const h1 = onSlab(v.x - ux * 0.8, v.z - uz * 0.8, prevY), h2 = onSlab(v.x - ux * 1.6, v.z - uz * 1.6, prevY);
              isStep = Math.abs(h1 - h2) < 0.025;
              if (isStep) {
                gVy = 0;
                v.squatVel = cl((v.squatVel || 0) - 0.3, -2.4, 2.4);
                v.pitchVel += cl(dGround * 0.8, -0.2, 0.2);
              }
            }
            const crestLaunch = spd2d > 8.9 && gVy > 1.5 && groundY < prevY + gVy * simDt - 0.5 * 22.0 * simDt * simDt - 0.12;
            /* Despegue independiente de FPS al coronar el labio de una rampa off-road (pérdida de fuerza normal) */
            const rampCrestLaunch = !isStep && spd2d > 7.5 && gVy > 2.2 && impliedVy < gVy - 22.0 * simDt - 1.6;
            const expectedY = prevY + Math.min(0, gVy) * simDt;
            const dropFromSlope = groundY - expectedY;
            const ledgeDrop = spd2d > 5.1 && (isStep ? dGround < -0.30 : dropFromSlope < -0.30);
            if (crestLaunch || rampCrestLaunch || ledgeDrop) {
              v.vy = (crestLaunch || rampCrestLaunch) ? cl(gVy * 0.96, 1.8, 16.0) : 0;
              const nextY = prevY + v.vy * simDt - 0.5 * 22.0 * simDt * simDt;
              const sepThresh = rampCrestLaunch ? 0.025 : 0.15;
              if (nextY > groundY + sepThresh) {
                v.y = nextY;
                v.airborne = true;
                if (isCar4W) {
                  /* Impulso angular natural suave al despegar de una rampa/borde */
                  v.pitchVel += cl(-v.vy * 0.03, -0.4, 0.25);
                }
              } else {
                v.y = groundY;
                v.vy = 0;
              }
            } else {
              v.y = groundY;
              v.vy = 0;
              v._groundVy = isStep ? 0 : gVy * 0.45 + impliedVy * 0.55;
            }
          } else {
            v.vy -= 22.0 * simDt;
            v.y += v.vy * simDt;
            if (v.y <= groundY) {
              const rawImpactVy = -v.vy;
              /* Pendiente del suelo en el sentido de avance: distingue recepción limpia en bajada vs "casing" (quedar corto contra la subida del Doble) */
              let landSlope = 0;
              if (spd2d > 3.0) {
                const lux = v.vx / spd2d;
                const luz = v.vz / spd2d;
                const yAhead = onSlab(v.x + lux * 1.1, v.z + luz * 1.1, groundY);
                const yBehind = onSlab(v.x - lux * 1.1, v.z - luz * 1.1, groundY);
                landSlope = (yAhead - yBehind) / 2.2;
              }
              const isCasing = landSlope > 0.34 && rawImpactVy > 4.2 && spd2d > 8.0;
              const isDownslopeLand = landSlope < -0.06;
              const impactVy = isDownslopeLand
                ? Math.max(0.5, rawImpactVy + landSlope * spd2d * 0.78)
                : rawImpactVy;
              v.y = groundY;
              v.vy = 0;
              v.airborne = false;
              v._groundVy = 0;
              const landRoll = Math.abs(wrapAngle(v.roll || 0));
              const landPitch = Math.abs(wrapAngle(v.pitch || 0));
              if (isCar4W && (landRoll > 1.05 || landPitch > 1.05)) {
                /* Aterrizaje torcido o de techo: rebote, chispas y vuelco */
                failStunt('💥 Aterrizaje fallido');
                hooks.onCrash?.(Math.min(18, Math.max(5, impactVy * 0.95)));
                fx.shake = Math.min(1, (fx.shake || 0) + cl(impactVy / 22, 0.14, 0.65));
                hooks.spawnSparks?.(v.x, groundY + 0.25, v.z, cl((impactVy * 1.4) | 0, 6, 20), 0xffcc44);
                if (impactVy > 6.2) {
                  v.vy = Math.min(4.0, impactVy * 0.26);
                  v.airborne = true;
                  v.rollVel = cl(v.rollVel + Math.sign(wrapAngle(v.roll || 0.1)) * 1.4, -6.5, 6.5);
                }
                if (impactVy > 15.5) _dmgFn(cl((impactVy - 14.5) * 1.2, 3, 22));
              } else {
                /* Golpe frontal contra la cara de subida ("casing" en Doble Pro): frenado fuerte + compresión de suspensión */
                if (isCasing) {
                  const caseSev = cl((landSlope - 0.26) * (rawImpactVy / 7.5), 0.18, 1.0);
                  const keepSpd = cl(1.0 - caseSev * 0.50, 0.44, 0.86);
                  v.vx *= keepSpd;
                  v.vz *= keepSpd;
                  v.v *= keepSpd;
                  v._landSuspBump = cl(0.68 + caseSev * 0.67, 0.55, 1.35);
                  v.squatVel = cl((v.squatVel || 0) - (1.15 + caseSev * 1.25), -2.5, 2.5);
                  v.pitchVel = cl((v.pitchVel || 0) - caseSev * 2.3, -7.2, 7.2);
                  hooks.onCrash?.(Math.min(16, 4.5 + caseSev * 10.5));
                  fx.shake = Math.min(1, (fx.shake || 0) + cl(0.18 + caseSev * 0.36, 0.18, 0.58));
                  hooks.spawnSparks?.(v.x, groundY + 0.22, v.z, cl((7 + caseSev * 11) | 0, 6, 18), 0x8d6e4c);
                  if (caseSev > 0.52) {
                    failStunt('💥 Quedaste corto');
                  } else {
                    _stunt.airT = 0;
                    _stunt.airMaxH = 0;
                    if (_stunt.kind === 'jump') { _stunt.kind = ''; _stunt.score = 0; syncStuntFx(''); }
                  }
                } else if (_stunt.airT >= 0.45 && _stunt.score >= 75) {
                  /* Aterrizaje limpio: cobrar salto acrobático si superó el umbral de tiempo en el aire */
                  completeStunt('🚀 SALTO');
                } else {
                  _stunt.airT = 0;
                  _stunt.airMaxH = 0;
                  if (_stunt.kind === 'jump') { _stunt.kind = ''; _stunt.score = 0; syncStuntFx(''); }
                }
                /* Aterrizaje sobre ruedas: compresión vertical pesada del chasis + caída seca de la punta opuesta */
                const pLand = wrapAngle(v.pitch || 0);
                const rLand = wrapAngle(v.roll || 0);
                if (!isCasing && impactVy > 1.2) {
                  v._landSuspBump = cl(impactVy * 0.16, 0.22, 1.35);
                  v.squatVel = cl((v.squatVel || 0) - cl(impactVy * 0.18, 0.25, 2.3), -2.5, 2.5);
                }
                if (isCar4W && Math.abs(pLand) > 0.08) {
                  /* Al impactar primero trompa o cola, la inercia de caída baja la punta opuesta rápido una sola vez */
                  const whipP = cl(impactVy * 0.54 * Math.min(1, Math.abs(pLand) / 0.28), 1.0, 5.8);
                  v.pitchVel = cl(v.pitchVel - Math.sign(pLand) * whipP, -7.8, 7.8);
                  v._slamPitch = Math.sign(pLand);
                } else if (!isCasing) {
                  /* Aterrizaje parejo: frenar cabeceo residual en seco para no hamacar el chasis */
                  v.pitchVel *= 0.15;
                }
                if (isCar4W && Math.abs(rLand) > 0.12) {
                  const whipR = cl(impactVy * 0.48 * Math.min(1, Math.abs(rLand) / 0.30), 0.85, 5.0);
                  v.rollVel = cl(v.rollVel - Math.sign(rLand) * whipR, -7.0, 7.0);
                  v._slamRoll = Math.sign(rLand);
                } else {
                  v.rollVel *= 0.15;
                }
                if (!isCasing && impactVy > 4.25) {
                  hooks.onCrash?.(Math.min(18, impactVy * 0.85));
                  fx.shake = Math.min(1, (fx.shake || 0) + cl(impactVy / 28, 0.08, 0.55));
                  hooks.spawnSparks?.(v.x, groundY + 0.2, v.z, cl((impactVy * 1.1) | 0, 4, 16), 0xffcc44);
                  if (impactVy > 15.5) _dmgFn(cl((impactVy - 14.5) * 1.4, 3, 25));
                }
              }
            }
          }
        }

        /* 10. Colisiones vehículo-vehículo con conservación de momento por masa */
        if (P.veh === v) {
          if (!v._isOffroadTowTruck) {
            hooks.collideOffroadTrailer?.(v, v.type === 'moto' ? 0.42 : (v.r || 1.4));
          }
          const vehs = world.vehs;
          const m1 = st.mass;
          for (let i = 0; i < vehs.length; i++) {
            const w = vehs[i];
            if (w === v || w._liftY > 0.5 || w._mpHiddenBy || w._inTrailer || w._inOffroadTrailer) continue;
            if (v.airborne && v.y > onSlab(w.x, w.z, w.y) + 1.4) continue;
            const ax0 = v.vx || 0, az0 = v.vz || 0, bx0 = w.vx || 0, bz0 = w.vz || 0;
            const crash = collidePair(v, m1, w, getVehStats(w).mass);
            if (crash) {
              hit(w, w.r);
              w.x = cl(w.x, minVehX, maxVehX);
              w.z = cl(w.z, minVehZ, maxVehZ);
              const relVn = crash.speed;
              if (relVn > 11) failStunt('💥 Choque · combo perdido');
              startSpin(v, relVn);
              startSpin(w, relVn);
              if (relVn > 3) {
                hitRoll(v, v.vx - ax0, v.vz - az0);
                hitRoll(w, w.vx - bx0, w.vz - bz0);
              }
              {
                v.v = v.vx * nFwdX + v.vz * nFwdZ;

                if (relVn > 4.2) {
                  hooks.onCrash?.(relVn);
                  fx.shake = Math.min(1, (fx.shake || 0) + cl(relVn / 26, 0.1, 0.58));
                  hooks.spawnSparks?.(
                    (v.x + w.x) * 0.5,
                    onSlab(v.x, v.z) + 0.65,
                    (v.z + w.z) * 0.5,
                    Math.min(14, 3 + (relVn | 0)),
                    0xffcc44
                  );
                  if (P.veh === v && (v.type === 'moto' || v.bike) && (v.wp || 0) > 0.18 && relVn > 5.5) {
                    launchFromMotoCrash(v, ax0, az0, relVn, '¡Chocaste haciendo wheelie!');
                    break;
                  } else if (P.veh === v && v.type === 'moto' && !v.bike && Math.hypot(ax0, az0) >= MOTO_EJECT_SPEED && relVn >= MOTO_EJECT_IMPACT) {
                    launchFromMotoCrash(v, ax0, az0, relVn, '¡Saliste volando de la moto!');
                    break;
                  }
                }
              }
            }
          }
        }
        /* 11. Sistema de Acrobacias y Derrapes (Drift / Salto / Wheelie -> combo + efectivo) */
        if (P.veh === v && !raceCtrl && !v.destroyed) {
          if (isFlipped) {
            failStunt('💥 Vuelco · combo perdido');
          } else if (v.airborne) {
            const gAir = onSlab(v.x, v.z, v.y);
            _stunt.airT += simDt;
            _stunt.airMaxH = Math.max(_stunt.airMaxH, Math.max(0, (v.y || gAir) - gAir));
            if (_stunt.airT >= 0.45) {
              _stunt.kind = 'jump';
              _stunt.score = Math.max(_stunt.score, _stunt.airT * 240 + _stunt.airMaxH * 38);
              _stunt.comboT = Math.max(_stunt.comboT, 4.2);
              syncStuntFx('🚀 SALTO');
            }
          } else if (st.motoLean) {
            const inWheelie = (v.wp || 0) > 0.22 && spd2d > 5.0;
            if (inWheelie) {
              _stunt.wheelieT += simDt;
              _stunt.wheelieGrace = 0.35;
              if (_stunt.wheelieT >= 1.5) {
                _stunt.kind = 'wheelie';
                _stunt.score += (115 + spd2d * 3.8) * simDt;
                _stunt.comboT = Math.max(_stunt.comboT, 4.2);
                syncStuntFx('🏍️ WHEELIE');
              }
            } else if (_stunt.wheelieGrace > 0) {
              _stunt.wheelieGrace = Math.max(0, _stunt.wheelieGrace - simDt);
              if (_stunt.kind === 'wheelie') syncStuntFx('🏍️ WHEELIE');
            } else if (_stunt.kind === 'wheelie') {
              completeStunt('🏍️ WHEELIE');
            } else {
              _stunt.wheelieT = 0;
            }
          } else {
            const curSlip = spd2d > 1.5 ? Math.abs(Math.atan2(newLat, Math.abs(newLong) + 0.5)) : 0;
            const driftingNow = spd2d > 8.5 && Math.abs(newLat) > 3.0 && curSlip > 0.22;
            if (driftingNow) {
              _stunt.driftT += simDt;
              _stunt.driftGrace = 0.45;
              if (_stunt.driftT >= 0.55) {
                _stunt.kind = 'drift';
                _stunt.score += (Math.abs(newLat) * 14 + spd2d * 3.2) * simDt;
                _stunt.comboT = Math.max(_stunt.comboT, 4.2);
                syncStuntFx('🔥 DERRAPE');
              }
            } else if (_stunt.driftGrace > 0) {
              _stunt.driftGrace = Math.max(0, _stunt.driftGrace - simDt);
              if (_stunt.kind === 'drift') syncStuntFx('🔥 DERRAPE');
            } else if (_stunt.kind === 'drift') {
              completeStunt('🔥 DERRAPE');
            } else {
              _stunt.driftT = 0;
            }
          }
        }
      }

      if (P.veh === v) {
        P.x = v.x;
        P.z = v.z;
        P.y = v.y;
        P.vx = v.vx;
        P.vz = v.vz;

        /* Auto-centrado de cámara siguiendo parcialmente el ángulo de deriva en derrapes */
        if (input.dragCooldown <= 0 && !input.did && spd2d > 2) {
          const velYaw = Math.atan2(v.vx, v.vz);
          let slipDiff = velYaw - v.a;
          slipDiff = Math.atan2(Math.sin(slipDiff), Math.cos(slipDiff));
          const targetCamYaw = v.a + (v.v > 0 ? slipDiff * 0.38 : 0);
          let dAng = targetCamYaw - input.camYaw;
          dAng = Math.atan2(Math.sin(dAng), Math.cos(dAng));
          input.camYaw += dAng * (1 - Math.exp(-3.1 * dt));
        }
      }
    } else if (v && tuningOpen) {
      if (_skidWasOn) {
        _skidWasOn = false;
        hooks.onSkid?.(0);
      }
    } else if (!SEAT.on) {
      if (P.vx == null) P.vx = 0;
      if (P.vz == null) P.vz = 0;

      const isPlayerRagdoll = !!(pm && RagdollSystem.isActive(pm));
      if (isPlayerRagdoll) {
        P.enteringVeh = null;
        const pPos = RagdollSystem.getPelvisPos(pm);
        P.x = cl(pPos.x, -LIM, LIM);
        P.z = cl(pPos.z, -LIM, LIM);
        P.y = Math.max(onSlab(P.x, P.z, P.y), pPos.y - 0.6 * PERSON_SCALE);
        P.vx = 0;
        P.vz = 0;
        P.vy = 0;
        P.pc = 0;
      } else if (runtime.dap) {
        P.enteringVeh = null;
        P.vx = 0;
        P.vz = 0;
        P.vy = 0;
        P.pc = 0;
      } else if (hooks.isOffroadConfrontationActive?.()) {
        P.enteringVeh = null;
        P.vx = 0;
        P.vz = 0;
        P.vy = 0;
        P.pc = 0;
      } else if (P.passenger) {
        P.enteringVeh = null;
        P.pc = 0;
        GameState.hooks?.stepLocalPassenger?.(simDt, ix, iy);
      } else if (P.busRide) {
        P.enteringVeh = null;
        P.hailingBus = false;
        P.hailArmT = 0;
        P.pc = 0;
        GameState.hooks?.stepBusRide?.(simDt, ix, iy);
      } else if (P.enteringVeh) {
        const ent = P.enteringVeh;
        const tv = ent.v;
        const tvSpd = tv ? Math.hypot(tv.vx || 0, tv.vz || 0) : 99;
        const stagingLock = !!hooks.isOffroadStagingActive?.();
        if (!tv || G.inside >= 0 || G.busy || SH.open || tvSpd > 6.5 || (!stagingLock && ent.phase === 'walk' && (Math.abs(ix) > 0.25 || Math.abs(iy) > 0.25))) {
          P.enteringVeh = null;
        } else {
          const spec = getVehicleSeatSpec(tv);
          const cs = Math.cos(tv.a), sn_ = Math.sin(tv.a);
          if (ent.phase === 'walk') {
            const wp = ent.waypoints[ent.wpIdx] || ent.waypoints[ent.waypoints.length - 1];
            const tx = tv.x + cs * wp.lx + sn_ * wp.lz;
            const tz = tv.z - sn_ * wp.lx + cs * wp.lz;
            const dx = tx - P.x, dz = tz - P.z;
            const d = Math.hypot(dx, dz);
            if (d < 0.34) {
              ent.wpIdx++;
              if (ent.wpIdx >= ent.waypoints.length) {
                ent.t = 0;
                ent.startX = P.x;
                ent.startY = P.y;
                ent.startZ = P.z;
                ent.startA = P.a;
                ent.phase = 'board';
              }
            } else {
              const isWanted = P.want > 0;
              const spd = isWanted ? 8.2 : 4.6;
              const tgtA = Math.atan2(dx, dz);
              const dA = Math.atan2(Math.sin(tgtA - P.a), Math.cos(tgtA - P.a));
              P.a += dA * (1 - Math.exp(-14 * dt));
              const stepD = Math.min(d, spd * dt);
              P.x = cl(P.x + (dx / d) * stepD, -LIM, LIM);
              P.z = cl(P.z + (dz / d) * stepD, -LIM, LIM);
              hit(P, 0.42);
              P.y = onSlab(P.x, P.z, P.y);
              P.vx = 0; P.vz = 0; P.vy = 0;
              P.ph += dt * spd * 1.44;
              const stepIdx = Math.floor(P.ph / Math.PI);
              if (stepIdx !== _lastStepIdx) {
                _lastStepIdx = stepIdx;
                hooks.onStep?.(isWanted);
              }
              if (pm) {
                pm.position.set(P.x, P.y, P.z);
                pm.rotation.set(0, P.a, 0);
                animateHumanoid(pm, isWanted ? 'run' : 'walk', { ph: P.ph, speed: spd, lockArmR: false }, dt);
              }
            }
          }
          if (ent.phase === 'openDoor') {
            ent.t += dt;
            const dur = 0.42;
            const faceA = Math.atan2(tv.x - P.x, tv.z - P.z);
            const dA = Math.atan2(Math.sin(faceA - P.a), Math.cos(faceA - P.a));
            P.a += dA * (1 - Math.exp(-14 * dt));
            if (pm) {
              pm.position.set(P.x, P.y, P.z);
              pm.rotation.set(0, P.a, 0);
              animateHumanoid(pm, 'clip', { clip: ent.armSide === 'R' ? 'DoorOpenR' : 'DoorOpenL', t: ent.t }, dt);
            }
            if (ent.t >= dur) {
              ent.phase = 'board';
              ent.t = 0;
              ent.startX = P.x;
              ent.startY = P.y;
              ent.startZ = P.z;
              ent.startA = P.a;
            }
          }
          if (ent.phase === 'board') {
            ent.t += dt;
            const dur = spec.isMoto ? 0.24 : 0.40;
            const u = cl(ent.t / dur, 0, 1);
            const k = es_(u);
            const seatPose = getVehicleSeatWorldPose(tv, null, null, _seatPoseTmp);
            P.x = ent.startX + (seatPose.x - ent.startX) * k;
            P.y = ent.startY + (seatPose.y - ent.startY) * k;
            P.z = ent.startZ + (seatPose.z - ent.startZ) * k;
            const dA = Math.atan2(Math.sin(tv.a - ent.startA), Math.cos(tv.a - ent.startA));
            P.a = ent.startA + dA * k;
            if (pm) {
              pm.position.set(P.x, P.y, P.z);
              pm.scale.setScalar((1 + (spec.baseScale - 1) * k) * PERSON_SCALE);
              pm.rotation.set(seatPose.pitch * k, P.a, seatPose.roll * k);
              if (spec.isMoto) {
                animateHumanoid(pm, 'sit_moto', { steer: tv.steerAngle || 0, sport: !!spec.isSportMoto }, dt);
              } else {
                animateHumanoid(pm, 'clip', { clip: ent.armSide === 'R' ? 'CarEnterR' : 'CarEnterL', t: u * 0.43 }, dt);
              }
            }
            if (u >= 1) {
              P.veh = tv;
              P.enteringVeh = null;
            }
          }
        }
      } else if (P.exitingVeh) {
        const ex = P.exitingVeh;
        ex.t += dt;
        const u = cl(ex.t / ex.dur, 0, 1);
        const k = es_(u);
        P.x = ex.startX + (ex.endX - ex.startX) * k;
        P.y = ex.startY + (ex.endY - ex.startY) * k + Math.sin(u * Math.PI) * 0.14;
        P.z = ex.startZ + (ex.endZ - ex.startZ) * k;
        const dA = Math.atan2(Math.sin(ex.endA - ex.startA), Math.cos(ex.endA - ex.startA));
        P.a = ex.startA + dA * k;
        if (pm) {
          pm.position.set(P.x, P.y, P.z);
          pm.scale.setScalar((ex.startScale + (1 - ex.startScale) * k) * PERSON_SCALE);
          pm.rotation.set((ex.startPitch || 0) * (1 - k), P.a, (ex.startRoll || 0) * (1 - k));
          if (ex.isMoto) {
            animateHumanoid(pm, u < 0.45 ? 'sit_moto' : 'walk', { ph: u * 3.2, speed: 4.0, steer: 0, sport: !!(ex.v && (ex.v.isKamikaze || ex.v.isDragon || ex.v.isGsxr)), lockArmR: false }, dt);
          } else {
            animateHumanoid(pm, 'clip', { clip: ex.armSide === 'R' ? 'CarExitR' : 'CarExitL', t: u * 0.43 }, dt);
          }
        }
        if (u >= 1) {
          hit(P, 0.5);
          P.y = onSlab(P.x, P.z, ex.endY);
          if (pm) {
            pm.position.set(P.x, P.y, P.z);
            pm.rotation.set(0, P.a, 0);
            pm.scale.setScalar(PERSON_SCALE);
          }
          if (ex.enclosed && ex.v) {
            P.doorAction = {
              v: ex.v,
              side: ex.doorSide,
              open: false,
              t: 0,
              dur: 0.34,
              faceA: Math.atan2(ex.v.x - P.x, ex.v.z - P.z),
              armSide: ex.armSide
            };
          }
          P.exitingVeh = null;
        }
      } else if (P.doorAction) {
        const da = P.doorAction;
        da.t += dt;
        const dA = Math.atan2(Math.sin(da.faceA - P.a), Math.cos(da.faceA - P.a));
        P.a += dA * (1 - Math.exp(-14 * dt));
        P.vx = 0; P.vz = 0; P.vy = 0;
        if (pm) {
          pm.position.set(P.x, P.y, P.z);
          pm.rotation.set(0, P.a, 0);
          const cname = da.open
            ? (da.armSide === 'R' ? 'DoorOpenR' : 'DoorOpenL')
            : (da.armSide === 'R' ? 'DoorCloseR' : 'DoorCloseL');
          animateHumanoid(pm, 'clip', { clip: cname, t: da.t }, dt);
        }
        if (da.t >= da.dur || Math.abs(ix) > 0.35 || Math.abs(iy) > 0.35) {
          P.doorAction = null;
        }
      } else if (hooks.stepOffroadStagingPlayerOnFoot?.(simDt)) {
        /* Staging off-road caminando hacia el vehículo */
      } else {
        const f = -iy;
        const mg_ = Math.min(1, Math.hypot(ix, iy));
        const curSpd = Math.hypot(P.vx, P.vz);
        const prevA = P.a;
        const isAimingOnFoot = !!(input.aiming && !P.veh && !SH.open && !G.busy && !runtime.mOpen && !runtime.phO);

        if (P._pivotT > 0) {
          P._pivotT = Math.max(0, P._pivotT - dt);
        }

        if (mg_ > 0.1) {
          const wantRun = !!(input.run || P.sp > 0) && !isAimingOnFoot;
          const aimMoveSpd = P.cur ? 4.4 : 4.75;
          const sp_ = (isAimingOnFoot ? aimMoveSpd : (input.run ? 8.5 : 5.7)) * ((P.sp > 0 && !isAimingOnFoot) ? 1.5 : 1) * mg_ * (P.fx > 0 ? 0.85 : 1);
          const dx = Math.sin(input.camYaw) * f - Math.cos(input.camYaw) * ix;
          const dz = Math.cos(input.camYaw) * f + Math.sin(input.camYaw) * ix;
          const l = Math.hypot(dx, dz) || 1;
          const dirX = dx / l;
          const dirZ = dz / l;
          const targetA = Math.atan2(dirX, dirZ);

          /* Alineación entre velocidad actual y dirección deseada: dot = +1 recto, 0 = 90°, -1 = 180° */
          let dot = 1;
          let reversal = 0;
          let velAngleDiff = 0;
          if (curSpd > 0.45) {
            const vxN = P.vx / curSpd;
            const vzN = P.vz / curSpd;
            dot = cl(vxN * dirX + vzN * dirZ, -1, 1);
            reversal = cl((1 - dot) * 0.5, 0, 1);
            const velA = Math.atan2(P.vx, P.vz);
            velAngleDiff = Math.atan2(Math.sin(targetA - velA), Math.cos(targetA - velA));
          }

          /* Disparar frenado / pivote brusco al invertir dirección corriendo (o caminando rápido) */
          const isFastRun = curSpd > 5.0;
          const isFastWalk = curSpd > 3.2;
          if (_wasGrounded && !(P._pivotT > 0) && !input.firing && !isAimingOnFoot && !(P.pc > 0)) {
            if (isFastRun && reversal > 0.68) {
              P._pivotDur = 0.46;
              P._pivotT = 0.46;
              P._pivotDir = velAngleDiff >= 0 ? 1 : -1;
              P._pivotHard = 1.0;
              hooks.onStep?.(true);
            } else if (isFastWalk && !isFastRun && reversal > 0.84) {
              P._pivotDur = 0.28;
              P._pivotT = 0.28;
              P._pivotDir = velAngleDiff >= 0 ? 1 : -1;
              P._pivotHard = 0.55;
            }
          }

          /* Resistencia al cambio de dirección: suave caminando, fuerte corriendo y en giros drásticos */
          const spdRatio = cl(curSpd / 8.5, 0, 1.35);
          let accRate;
          if (P._pivotT > 0) {
            const pivU = 1 - P._pivotT / (P._pivotDur || 0.46);
            if (pivU < 0.48) {
              const brakeK = Math.exp(-(P._pivotHard > 0.7 ? 6.2 : 9.0) * dt);
              P.vx *= brakeK;
              P.vz *= brakeK;
              accRate = P._pivotHard > 0.7 ? 2.4 : 4.2;
            } else {
              accRate = P._pivotHard > 0.7 ? 8.2 : 10.5;
            }
          } else {
            const baseAcc = wantRun ? 9.5 : 11.5;
            const resist = reversal * (wantRun ? (2.2 + spdRatio * 5.2) : (1.2 + spdRatio * 3.0));
            accRate = Math.max(wantRun ? 2.8 : 4.8, baseAcc - resist);
          }

          const tx = dirX * sp_;
          const tz = dirZ * sp_;
          const accK = 1 - Math.exp(-accRate * dt);
          P.vx += (tx - P.vx) * accK;
          P.vz += (tz - P.vz) * accK;

          /* Rotación suave del personaje con inercia angular + intensidad de giro para mezclar WalkTurn/RunTurn */
          if (!input.firing && !isAimingOnFoot && !(P.pc > 0)) {
            const dA = Math.atan2(Math.sin(targetA - P.a), Math.cos(targetA - P.a));
            let turnRate;
            if (P._pivotT > 0) {
              const pivU = 1 - P._pivotT / (P._pivotDur || 0.46);
              turnRate = pivU < 0.30 ? 4.8 : 11.5;
            } else if (curSpd < 1.2) {
              turnRate = 13.5;
            } else if (isFastRun || wantRun) {
              turnRate = cl(8.0 - spdRatio * 2.6 - reversal * 1.4, 4.2, 8.5);
            } else {
              turnRate = cl(10.5 - spdRatio * 2.2 - reversal * 1.2, 6.5, 10.5);
            }
            const stepA = dA * (1 - Math.exp(-turnRate * dt));
            P.a = Math.atan2(Math.sin(P.a + stepA), Math.cos(P.a + stepA));

            const angVel = Math.atan2(Math.sin(P.a - prevA), Math.cos(P.a - prevA)) / Math.max(dt, 0.004);
            const rawTurn = cl(dA * 1.15 + angVel * 0.14, -1, 1);
            P._turnAnim = (P._turnAnim || 0) + (rawTurn - (P._turnAnim || 0)) * (1 - Math.exp(-12 * dt));
          } else {
            P._turnAnim = (P._turnAnim || 0) * Math.exp(-10 * dt);
          }
        } else {
          const decelRate = curSpd > 5.5 ? 9.5 : 15.0;
          const decel = Math.exp(-decelRate * dt);
          P.vx *= decel;
          P.vz *= decel;
          if (Math.hypot(P.vx, P.vz) < 0.05) { P.vx = 0; P.vz = 0; }
          P._turnAnim = (P._turnAnim || 0) * Math.exp(-10 * dt);
          if (P._pivotT > 0) P._pivotT = Math.max(0, P._pivotT - dt * 1.8);
        }

        const prevPx = P.x;
        const prevPz = P.z;
        const prevPy = P.y;
        P.x += P.vx * dt;
        P.z += P.vz * dt;

        /* Bloquear escalones/pórticos demasiado altos (>0.32m) sin impedir subir escaleras normales */
        let g = onSlab(P.x, P.z, prevPy);
        if (g > prevPy + 0.32) {
          const canX = onSlab(P.x, prevPz, prevPy) <= prevPy + 0.32;
          const canZ = onSlab(prevPx, P.z, prevPy) <= prevPy + 0.32;
          if (!canX) { P.x = prevPx; P.vx = 0; }
          if (!canZ) { P.z = prevPz; P.vz = 0; }
          if (canX && canZ) { P.x = prevPx; P.z = prevPz; P.vx = 0; P.vz = 0; }
          g = onSlab(P.x, P.z, prevPy);
        }

        const moveSpd = Math.hypot(P.vx, P.vz);
        const preGround = P.y <= g + 0.04 && P.vy <= 0.1;
        if (preGround) _coyoteT = 0.11;
        else _coyoteT = Math.max(0, _coyoteT - dt);

        const preVy = P.vy;
        P.vy -= 25 * dt;
        P.y += P.vy * dt;
        if (P.y < g) {
          if (!_wasGrounded && preVy < -2.2) {
            P._landDur = 0.32;
            P._landT = 0.32;
          }
          if (!_wasGrounded && preVy < -3.5) {
            hooks.onLand?.(-preVy);
          }
          P.y = g;
          P.vy = 0;
          P._jumpUpT = 0;
          P._fallT = 0;
          _wasGrounded = true;
        } else if (P.y > g + 0.06) {
          _wasGrounded = false;
          P._landT = 0;
          if (P.vy > 0.6) {
            P._jumpUpT = (P._jumpUpT || 0) + dt;
            P._fallT = 0;
          } else {
            P._fallT = (P._fallT || 0) + dt;
          }
        }

        /* Pasos sincronizados con la zancada */
        const isRun = (input.run || P.sp > 0) && moveSpd > 5.2;
        if (_wasGrounded && moveSpd > 0.7) {
          P.ph += dt * moveSpd * (isRun ? 1.52 : 1.44);
          const stepIdx = Math.floor(P.ph / Math.PI);
          if (stepIdx !== _lastStepIdx) {
            _lastStepIdx = stepIdx;
            hooks.onStep?.(!!input.run || P.sp > 0);
          }
        }

        hit(P, 0.5);
        collideSwingGates(P, 0.5, 1.0, hooks);
        collidePlayerVehicles(P, 0.45);
        hooks.collideOffroadTrailer?.(P, 0.38);
        hit(P, 0.5);
        const wbP = world.worldBounds;
        const maxPX = G.inside < 0 ? (wbP ? wbP.maxX - 4 : Math.max(190, LIM)) : LIM;
        const minPX = G.inside < 0 ? (wbP ? wbP.minX + 5 : -190) : -LIM;
        const minPZ = G.inside < 0 ? (wbP ? wbP.minZ + 5 : -190) : -LIM;
        const maxPZ = G.inside < 0 ? (wbP ? wbP.maxZ - 5 : 190) : LIM;
        P.x = cl(P.x, minPX, maxPX);
        P.z = cl(P.z, minPZ, maxPZ);
        P.pc = Math.max(0, P.pc - dt);
        if (pm) {
          pm.position.set(P.x, P.y, P.z);
          pm.rotation.y = P.a;
          pm.rotation.x = 0;
          const lockArmL = !!(
            P.cur === 'esc' || P.cur === 'ak' ||
            (P.cur && (input.aiming || input.firing || input.fp || (runtime.weaponReadyT || 0) > 0.05)) ||
            P.hailingBus || (P.hailArmT || 0) > 0.01
          );
          const lockArmR = !!(
            P.cur === 'esc' || P.cur === 'ak' ||
            ((P.cur === 'pist' || P.cur === 'smg') && input.aiming) ||
            runtime.eqT > 0 || runtime.phO || P.pc > 0 || runtime.palancaSmokeT > 0
          );
          if (P.pc <= 0) {
            const turnAmt = cl(P._turnAnim || 0, -1, 1);
            if (P.y > g + 0.10 || !_wasGrounded) {
              P._pivotT = 0;
              if (P.vy > 0.6) {
                animateHumanoid(pm, 'jump_up', { t: P._jumpUpT || 0, lockArmL, lockArmR }, dt);
              } else {
                animateHumanoid(pm, 'jump_fall', { t: P._fallT || 0, lockArmL, lockArmR }, dt);
              }
            } else if (P._pivotT > 0) {
              const pivDur = P._pivotDur || 0.46;
              const pivU = cl(1 - P._pivotT / pivDur, 0, 1);
              animateHumanoid(pm, 'pivot', { u: pivU, dir: P._pivotDir || 1, lockArmL, lockArmR, blendRate: 20 }, dt);
            } else if (P._landT > 0) {
              P._landT = Math.max(0, P._landT - dt);
              const landDur = P._landDur || 0.32;
              const landU = 1 - P._landT / landDur;
              if (moveSpd > 0.45 && landU >= 0.38) {
                P._landT = 0;
                animateHumanoid(pm, isRun ? 'run' : 'walk', { ph: P.ph, speed: moveSpd, turn: turnAmt, lockArmL, lockArmR }, dt);
              } else {
                animateHumanoid(pm, 'jump_land', { u: landU, lockArmL, lockArmR, blendRate: moveSpd > 0.45 ? 20 : 24 }, dt);
              }
            } else if (moveSpd > 0.25) {
              animateHumanoid(pm, isRun ? 'run' : 'walk', { ph: P.ph, speed: moveSpd, turn: turnAmt, lockArmL, lockArmR }, dt);
            }
          }
        }
      }
    }

    /* Actualización de vehículos: inercia de estacionados, ruedas, inclinación y willy */
    const perf = !!GameState.O.perf;
    const wantSunSh = R.shadowMap.enabled;
    const vehs = world.vehs;
    const maxVehD = perf ? 80 : 160;
    const shDist = !wantSunSh ? 0 : (G.q <= 1 ? 26 : 36);
    const parkedDamp = Math.exp(-3.2 * dt);
    const tiltResetK = 1 - Math.exp(-8 * dt);
    for (let i = 0; i < vehs.length; i++) {
      const w = vehs[i];
      if (w._mpHiddenBy && w !== v) {
        if (w.m && w.m.visible) w.m.visible = false;
        continue;
      }
      if (w._inTrailer || w._inOffroadTrailer || w._offroadStagingManaged) {
        const distT = Math.hypot(w.x - P.x, w.z - P.z);
        const inRangeT = distT < maxVehD;
        if (w.m && w.m.visible !== inRangeT) w.m.visible = inRangeT;
        if (hooks.updateVehicleDetail) hooks.updateVehicleDetail(w, distT, false);
        const nearShT = wantSunSh && distT < shDist;
        if (w._sh !== nearShT || w._shRev !== w.m._detailRev) {
          w._sh = nearShT;
          w._shRev = w.m._detailRev;
          if (hooks.setVehicleShadow) hooks.setVehicleShadow(w, nearShT);
          else w.m.traverse(o => { if (o.isMesh && !(o.material && o.material.userData && o.material.userData.nc)) o.castShadow = nearShT; });
        }
        continue;
      }
      if (w._raceBrakeLightsOn && (w !== v || (!hooks.isOffroadStagingActive?.() && (!GameState.race || (GameState.race.phase !== 'braking' && GameState.race.phase !== 'countdown'))))) {
        w._braking = false;
        w._raceWasActive = false;
        w._racePhase = 'idle';
        w._raceBrakeT = 0;
        setRaceBrakeLights(w, false);
      }
      if (w !== v && !w.npcDriven && !w._npcCallerActive) {
        w.spinT = 0;
        if (w.yawVel) {
          w.a += w.yawVel * dt;
          w.yawVel *= parkedDamp;
          if (Math.abs(w.yawVel) < 0.03) w.yawVel = 0;
          if (w.m) w.m.rotation.y = w.a;
        }
        if (w.vx || w.vz) {
          w.x += (w.vx || 0) * dt;
          w.z += (w.vz || 0) * dt;
          w.vx *= parkedDamp;
          w.vz *= parkedDamp;
          if (Math.hypot(w.vx, w.vz) < 0.05) { w.vx = 0; w.vz = 0; }
          collideVehicleWithStreetlights(w, hooks);
          hit(w, w.r);
          collideSwingGates(w, w.r, 10.0, hooks);
          hit(w, w.r);
          const obPark = getOutdoorBounds(5);
          w.x = cl(w.x, obPark.minX, obPark.maxX);
          w.z = cl(w.z, obPark.minZ, obPark.maxZ);
          w.v = w.vx * Math.sin(w.a) + w.vz * Math.cos(w.a);
        } else {
          w.v = 0;
        }
        if (w.tumbling) {
          stepTumble(w, dt, spdHit => hooks.spawnSparks?.(w.x, onSlab(w.x, w.z) + 0.3, w.z, 8, 0xffcc44));
          w._placed = false;
        } else {
          /* Se asienta en la cara donde quedó apoyado: ruedas, costado o techo */
          const r = wrapAngle(w.roll || 0);
          const face = Math.abs(r) > 1.25 ? Math.round(r / (Math.PI / 2)) * (Math.PI / 2) : 0;
          w.roll = wrapAngle(r + wrapAngle(face - r) * tiltResetK);
          w.rollVel = 0;
        }
        if (w.raceLean) {
          w.raceLean *= (1 - tiltResetK);
          if (Math.abs(w.raceLean) < 1e-3) w.raceLean = 0;
        }
        w.pitch = wrapAngle((w.pitch || 0) * (1 - tiltResetK));
        w.pitchVel = 0;
        if (w.squat) {
          w.squat *= (1 - tiltResetK);
          if (Math.abs(w.squat) < 1e-4) w.squat = 0;
        }
        w.squatVel = 0;
      }

      /* Si un vehículo quedó en el aire sin conductor, sigue cayendo por gravedad */
      if (w !== v && w.airborne) {
        const gy_ = onSlab(w.x, w.z, w.y);
        w.vy = (w.vy || 0) - 22.0 * dt;
        w.y = (w.y != null ? w.y : gy_) + w.vy * dt;
        if (w.y <= gy_) {
          const impVy = -w.vy;
          w.y = gy_;
          w.vy = 0;
          w.airborne = false;
          w._groundVy = 0;
          if (impVy > 1.6) w._landSuspBump = cl(impVy * 0.14, 0.2, 1.2);
        }
      }

      const dist = Math.hypot(w.x - P.x, w.z - P.z);
      const wAbsRoll2 = Math.abs(wrapAngle(w.roll || 0));
      const wIsFlipped = (w.type !== 'moto' && !w.bike) && wAbsRoll2 > 1.25;
      const liftY = w._liftY || 0;
      const suspOff = (w._tuning && Number.isFinite(w._tuning.suspOffset)) ? cl(w._tuning.suspOffset, -0.22, 0.25) : 0;
      const idleParked = w._placed && w._px === w.x && w._pz === w.z && w._pa === w.a && w._lastSuspOff === suspOff && !liftY && w !== v && !w.npcDriven && !w._npcCaller && !w.airborne && !w.vx && !w.vz && !wIsFlipped && Math.abs(w.roll || 0) < 1e-4 && Math.abs(w.pitch || 0) < 1e-4 && Math.abs(w.squat || 0) < 1e-4 && !(w.wp > 0.01) && !(w.wl > 0) && !(w._landSuspBump > 0);
      let vy = w._vy || 0;
      if (!idleParked) {
        vy = onSlab(w.x, w.z, w.y);
        w._vy = vy;
        w._lastSuspOff = suspOff;
        if (!w.airborne) w.y = vy;
        const drawY = w.airborne ? w.y : (vy + liftY + suspOff);
        w.m.position.set(w.x, drawY, w.z);
        w.m.rotation.y = w.a;
        w.m.rotation.z = w.roll || 0;
        w._placed = (w !== v && !w.airborne && !wIsFlipped && !liftY);
        w._px = w.x; w._pz = w.z; w._pa = w.a;
      }
      const inRange = dist < maxVehD;
      const isPlayerBus = !!(P.busRide && P.busRide.bus === w);
      const vVis = isPlayerBus || (inRange && (dist < 25 || w === v || FrustumCull.intersects(w.x, vy + 1.1, w.z, w.r + 1.8)));
      if (w.m.visible !== vVis) w.m.visible = vVis;

      if (hooks.updateVehicleDetail) hooks.updateVehicleDetail(w, dist, w === v || isPlayerBus);

      /* Animar puertas siempre, incluso en vehículos estacionados (antes de idleParked) */

      const nearSh = wantSunSh && dist < shDist;
      if (w._sh !== nearSh || w._shRev !== w.m._detailRev) {
        w._sh = nearSh;
        w._shRev = w.m._detailRev;
        if (hooks.setVehicleShadow) hooks.setVehicleShadow(w, nearSh);
        else w.m.traverse(o => { if (o.isMesh && !(o.material && o.material.userData && o.material.userData.nc)) o.castShadow = nearSh; });
      }
      if (idleParked) continue;

      /* Inclinación natural del vehículo siguiendo la pendiente del terreno (pitch/roll) */
      const isTwoWheel = (w.type === 'moto' || !!w.bike);
      const freeAirOrFlip = !isTwoWheel && (w.airborne || wIsFlipped);
      let tgtSlopeP = w._tgtSlopeP || 0;
      let tgtSlopeR = w._tgtSlopeR || 0;
      const needSlopeSample = !freeAirOrFlip && !w.airborne && (
        w === v || (vVis && dist < 55 && (((_physFrame + i) % 3) === 0 || w._tgtSlopeP == null))
      );
      if (freeAirOrFlip) {
        tgtSlopeP = 0;
        tgtSlopeR = 0;
      } else if (w.airborne) {
        tgtSlopeP = cl(-(w.vy || 0) * 0.022, -0.35, 0.35);
        tgtSlopeR = 0;
      } else if (needSlopeSample) {
        const halfL = w.type === 'bus' ? 3.6 : w.type === 'truck' ? 1.8 : isTwoWheel ? 0.85 : 1.45;
        const halfW = w.type === 'bus' ? 1.05 : isTwoWheel ? 0.35 : 0.9;
        const sf = Math.sin(w.a), cf = Math.cos(w.a);
        const yF = onSlab(w.x + sf * halfL, w.z + cf * halfL, vy);
        const yB = onSlab(w.x - sf * halfL, w.z - cf * halfL, vy);
        const yR = onSlab(w.x + cf * halfW, w.z - sf * halfW, vy);
        const yL = onSlab(w.x - cf * halfW, w.z + sf * halfW, vy);
        tgtSlopeP = cl(-Math.atan2(yF - yB, 2 * halfL), -0.44, 0.44);
        tgtSlopeR = cl(Math.atan2(yR - yL, 2 * halfW), -0.42, 0.42);
        w._tgtSlopeP = tgtSlopeP;
        w._tgtSlopeR = tgtSlopeR;
      } else if (w !== v && (!vVis || dist >= 55)) {
        tgtSlopeP = 0;
        tgtSlopeR = 0;
      }
      const slK = 1 - Math.exp(-(w.airborne ? 5 : 12) * dt);
      w._slopeP = (w._slopeP || 0) + (tgtSlopeP - (w._slopeP || 0)) * slK;
      w._slopeR = (w._slopeR || 0) + (tgtSlopeR - (w._slopeR || 0)) * slK;

      const effRoll = (w.roll || 0) + (isTwoWheel ? w._slopeR * 0.42 : w._slopeR);
      w.m.rotation.z = effRoll;

      /* Wheelie en moto/bici + pitch del chasis + compensación de centro de masa al volcar */
      let effPitch = (w.pitch || 0) + w._slopeP;
      if (isTwoWheel && (w.wp || 0) > 0.01) {
        if (w !== P.veh) {
          w.wp = Math.max(0, (w.wp || 0) - 2.5 * dt);
          w.wpVel = 0;
          w.wl = 0;
        }
        const rearZ = w.bike ? 0.75 : 0.8;
        effPitch = -w.wp + (w.pitch || 0) * 0.3 + w._slopeP;
        w.m.rotation.x = effPitch;
        w.m.position.y += Math.sin(w.wp) * rearZ;
      } else {
        w.m.rotation.x = effPitch;
        if (!isTwoWheel) {
          const contactLift = getVehicleContactLift(w, w.roll || 0, w.pitch || 0);
          if (contactLift > 1e-4) w.m.position.y += contactLift;
        }
        if (w.squat && !w.airborne) w.m.position.y += w.squat;
      }

      /* Ruedas separadas: rodado, dirección delantera y suspensión visual independiente */
      updateVehicleWheels(w, dt, dist < 48, w === v);
    }

    /* Vehículos en movimiento golpeando al jugador a pie -> ragdoll */
    if (!v && !P.passenger && !P.busRide && G.inside < 0 && !SH.open && !SEAT.on) {
      for (let i = 0; i < vehs.length; i++) {
        const w = vehs[i];
        if (w._mpHiddenBy || hooks.isBusRaging?.(w)) continue;
        const wSpd = Math.hypot(w.vx || 0, w.vz || 0);
        if (wSpd > 4.2 && Math.hypot(P.x - w.x, P.z - w.z) < w.r + 0.55) {
          if (!(w._hitPlayerCd > 0)) {
            w._hitPlayerCd = 0.7;
            _dmgFn(cl(wSpd * 0.85, 6, 22));
            hooks.ragdollPlayer?.(w.vx * 1.1, cl(wSpd * 0.32, 2.8, 8.5), w.vz * 1.1, 'pelvis', 1.8);
            hooks.onCrash?.(wSpd);
          }
        }
        if (w._hitPlayerCd > 0) w._hitPlayerCd -= dt;
      }
    }

    /* Jugador sentado en vehículo (conductor o pasajero) o a bordo de un ómnibus */
    const isRidingPass = !!(P.passenger && (P.passenger.phase === 'seated' || P.passenger.phase === 'exitOpenDoor'));
    const isBusRide = !!P.busRide;
    const sit = !!((P.veh || isRidingPass || isBusRide) && !SH.open);
    if (pm) {
      if (!SH.open && !(G.inside === 4 && SEAT.on)) {
        /* Primera persona a pie: mostrar cuerpo completo y arma, ocultando solo la cabeza.
           Durante el zoom progresivo 3ª<->1ª, oculta/muestra cabeza y cuerpo sentado cerca de la cámara. */
        const fpVis = _camInited ? (_fpBlend > 0.86) : !!input.fp;
        const fpOnFoot = !!(fpVis && !sit);
        pm.visible = !(fpVis && sit);
        if (pm.rig && pm.rig.bones && pm.rig.bones.head) {
          const hs = fpOnFoot ? 0.001 : 1;
          if (pm.rig.bones.head.scale.x !== hs) pm.rig.bones.head.scale.setScalar(hs);
          const hasActiveGlb = (pm.rig.skin === 'classic' && pm.rig.classicGlbMounted)
            || (pm.rig.skin === 'hoodie_cargo' && pm.rig.hoodieCargoMounted)
            || (pm.rig.skin === 'capucha_lentes' && pm.rig.capuchaLentesMounted)
            || (pm.rig.skin === 'gian' && pm.rig.gianMounted)
            || (pm.rig.skin === 'alexandro' && pm.rig.alexandroMounted)
            || (pm.rig.skin === 'deiongress' && pm.rig.deiongressMounted)
            || (pm.rig.skin === 'portugal' && pm.rig.portugalMounted)
            || (pm.rig.skin === 'pelado' && pm.rig.peladoMounted)
            || (pm.rig.skin === 'steampunk' && pm.rig.steampunkMounted)
            || (pm.rig.skin === 'anuel' && pm.rig.anuelMounted);
          if (pm.rig.headVisuals && !hasActiveGlb) {
            pm.rig.headVisuals.visible = !fpOnFoot;
          }
        }
      }
      if (P.veh && !SH.open) {
        const seatPose = getVehicleSeatWorldPose(v, null, null, _seatPoseTmp);
        const baseScale = seatPose.spec.baseScale;
        pm.scale.setScalar(baseScale * PERSON_SCALE);
        pm.position.set(seatPose.x, seatPose.y, seatPose.z);
        pm.rotation.set(seatPose.pitch, seatPose.yaw, seatPose.roll);
        const riderLean = (seatPose.spec.isMoto && !v.bike && !seatPose.spec.isQuad) ? (v.raceLean || 0) : 0;
        animateHumanoid(pm, seatPose.spec.isMoto ? 'sit_moto' : 'sit_car', { steer: v.steerAngle || 0, sport: !!seatPose.spec.isSportMoto, lean: riderLean }, dt);
      } else if (!P.passenger && !P.busRide && !RagdollSystem.isActive(pm) && !P.enteringVeh && !P.exitingVeh && !hooks.isOffroadConfrontationActive?.()) {
        pm.scale.setScalar(pm.rig?.baseScale || PERSON_SCALE);
        pm.rotation.x = 0;
        pm.rotation.z = 0;
        if (input.fp) {
          if (_fpBlend >= 0.98) {
            P.a = input.camYaw;
          } else {
            const dFpA = Math.atan2(Math.sin(input.camYaw - P.a), Math.cos(input.camYaw - P.a));
            const fpTurnK = 1 - Math.exp(-22 * dt);
            P.a = Math.atan2(Math.sin(P.a + dFpA * fpTurnK), Math.cos(P.a + dFpA * fpTurnK));
          }
          pm.rotation.y = P.a;
        } else if ((input.aiming || (input.firing && !!P.cur) || P.pc > 0) && !P.veh && !SH.open && !G.busy && !runtime.mOpen && !(runtime.phO && !(P.pc > 0))) {
          const targetYaw = P.pc > 0 && P._meleeYaw != null ? P._meleeYaw : input.camYaw;
          const dAimA = Math.atan2(Math.sin(targetYaw - P.a), Math.cos(targetYaw - P.a));
          const aimTurnK = 1 - Math.exp((P.pc > 0 ? -30 : -24) * dt);
          P.a = Math.atan2(Math.sin(P.a + dAimA * aimTurnK), Math.cos(P.a + dAimA * aimTurnK));
          pm.rotation.y = P.a;
        }
      }
    }

    /* NPCs y policías cercanos empujan las rejas batientes */
    if (G.inside < 0 && world.gates && world.gates.length) {
      const mpG = world.mansionPos;
      const mgX = mpG ? mpG.x : MX;
      const mgZ = (mpG ? mpG.z : MZ) + (mpG ? mpG.frontDir : 1) * 17.4;
      const npcs = world.npcs;
      for (let i = 0; i < npcs.length; i++) {
        const n = npcs[i];
        if (!n.dn && Math.abs(n.x - mgX) < 16 && Math.abs(n.z - mgZ) < 8) collideSwingGates(n, 0.5, 0.9, hooks);
      }
      const cops = world.cops;
      for (let i = 0; i < cops.length; i++) {
        const c = cops[i];
        if (!c.dn && Math.abs(c.x - mgX) < 16 && Math.abs(c.z - mgZ) < 8) collideSwingGates(c, 0.5, 0.9, hooks);
      }
    }

    updateGates(simDt, hooks);
    if (P.busRide) hooks.syncBusRideWorldPose?.(simDt);
  }

  /* Durante la cinemática de confrontación de los dueños del tráiler, la cámara la controla offroadTrailerHeist.js */
  if (GameState.hooks?.isOffroadConfrontationActive?.()) {
    _camInited = false;
    _camAnchorValid = false;
    _tpSpringInited = false;
    return;
  }

  /* Mientras el taller Los Diablos Custom está abierto, su cámara fija tiene prioridad */
  if (tuningOpen) {
    _camInited = false;
    _camAnchorValid = false;
    _tpSpringInited = false;
    return;
  }

  /* Cámara con spring follow, anti-muros contra HG, shake y FOV dinámico */
  const isRidingPassCam = !!(P.passenger && (P.passenger.phase === 'seated' || P.passenger.phase === 'exitOpenDoor') && P.passenger.veh);
  const isBusRideCam = !!(P.busRide && P.busRide.bus);
  const camVeh = v || (isRidingPassCam ? P.passenger.veh : (isBusRideCam ? P.busRide.bus : null));
  const vehSpd = camVeh ? Math.hypot(camVeh.vx || 0, camVeh.vz || 0) : 0;
  if ((isRidingPassCam || isBusRideCam) && !input.fp && input.dragCooldown <= 0 && !input.did && vehSpd > 2) {
    let dPassAng = (camVeh.a || 0) - input.camYaw;
    dPassAng = Math.atan2(Math.sin(dPassAng), Math.cos(dPassAng));
    input.camYaw += dPassAng * (1 - Math.exp(-3.1 * dt));
  }
  const aimingCam = !!(input.aiming && !camVeh && !SH.open && !G.busy && !runtime.mOpen && !runtime.phO && !(G.inside === 4 && SEAT.on));
  _aimT += ((aimingCam ? 1 : 0) - _aimT) * (1 - Math.exp(-14 * dt));
  if (_aimT < 1e-4) _aimT = 0;
  /* Con puños/bate el acercamiento de guardia es sutil y cómodo (~28%) sin el zoom cerrado de armas de fuego */
  const aimCamK = P.cur ? _aimT : _aimT * 0.28;
  SH.t = cl(SH.t + (SH.open ? dt : -dt) / 1.3, 0, 1);
  const e = SH.t * SH.t * (3 - 2 * SH.t);
  const camK = 1 - Math.exp(-10 * dt);
  /* Zoom-out vehicular suave (smoothstep + amortiguación asimétrica) */
  const spdT = camVeh ? cl(vehSpd / 52, 0, 1) : 0;
  const spdEase = spdT * spdT * (3 - 2 * spdT);
  const vehZoomRate = camVeh ? (spdEase > _vehZoomT ? 2.4 : 3.4) : 4.0;
  _vehZoomT += (spdEase - _vehZoomT) * (1 - Math.exp(-vehZoomRate * dt));
  if (_vehZoomT < 1e-4) _vehZoomT = 0;
  runtime.fpCamReady = false;
  Cam.up.set(0, 1, 0);

  if (G.inside === 4 && SEAT.on) {
    _camAnchorValid = false;
    _fpBlend = 0;
    _fpTarget = 0;
    _fpStartBlend = 0;
    _fpAnimT = 1;
    _fpZoomSnapTp = false;
    _tpSpringInited = false;
    runtime.fpBlend = 0;
    SCRATCH.camTarget.set(P.x, SEAT.y + 1.85, P.z + 2.3);
    if (!_camInited || Cam.position.distanceTo(SCRATCH.camTarget) > 35) {
      Cam.position.copy(SCRATCH.camTarget);
    } else {
      Cam.position.lerp(SCRATCH.camTarget, camK);
    }
    _camInited = true;
    Cam.lookAt(2320, 0.5, 2000);
  } else {
    const wantFp = (input.fp && !SH.open && SH.t <= 0) ? 1 : 0;
    if (!_camInited) {
      _fpBlend = wantFp;
      _fpTarget = wantFp;
      _fpStartBlend = wantFp;
      _fpAnimT = 1;
      _fpAnimDur = FP_ZOOM_DUR;
      _fpZoomSnapTp = false;
      _tpSpringInited = false;
    } else {
      if (wantFp !== _fpTarget) {
        if (_fpBlend >= 0.999 && wantFp === 0) _fpZoomSnapTp = true;
        _fpStartBlend = _fpBlend;
        _fpTarget = wantFp;
        _fpAnimT = 0;
        const delta = Math.abs(_fpTarget - _fpStartBlend);
        _fpAnimDur = Math.max(0.18, FP_ZOOM_DUR * Math.pow(delta, 0.65));
      }
      if (_fpAnimT < 1) {
        _fpAnimT = Math.min(1, _fpAnimT + simDt / _fpAnimDur);
        const fpEase = 1 - Math.pow(1 - _fpAnimT, FP_ZOOM_EXP);
        _fpBlend = _fpStartBlend + (_fpTarget - _fpStartBlend) * fpEase;
        if (_fpAnimT >= 1) _fpBlend = _fpTarget;
      } else {
        _fpBlend = _fpTarget;
      }
    }
    runtime.fpBlend = _fpBlend;

    const needFp = _fpBlend > 1e-4;
    const needTp = _fpBlend < 1 - 1e-4;
    const isIndoorTp = !!(G.inside >= 0 && !SH.open && SH.t <= 0);
    if (!(camVeh && needTp && G.inside < 0 && !SH.open && SH.t <= 0)) {
      _camAnchorValid = false;
    }

    /* 1) Pose objetivo de primera persona (cuando está en 1ª o en transición) */
    _fpUpTmp.set(0, 1, 0);
    if (needFp) {
      const pitch = input.camPitch || 0;
      const cosPitch = Math.cos(pitch);
      const sinPitch = Math.sin(pitch);
      if (camVeh) {
        const isActyCam = camVeh.type === 'honda_acty' || !!camVeh.isHondaActy;
        const fpY = isActyCam ? 1.48 : (camVeh.isKtm450 || camVeh.isCrf450) ? 1.50 : camVeh.type === 'canam_outlander_1000' ? 1.44 : camVeh.type === 'yamaha_raptor_700' ? 1.38 : camVeh.type === 'ford_f150_raptor' ? 1.72 : camVeh.type === 'toyota_hilux_dakar' ? 1.64 : camVeh.type === 'buggy_baja' ? 1.36 : camVeh.type === 'porsche_911_dakar' ? 1.32 : camVeh.type === 'moto' ? 1.38 : camVeh.type === 'bus' ? 1.72 : camVeh.type === 'truck' ? 1.62 : camVeh.type === 'yukon' ? 1.65 : camVeh.type === 'huracan' ? 1.00 : (camVeh.type === 'lambo' || camVeh.type === 'electric' || camVeh.type === 'sl_r129') ? 1.08 : camVeh.type === 'saveiro' ? 1.18 : 1.28;
        let fpWheeliePitch = 0;
        if (isRidingPassCam) {
          const passSpec = getVehicleSeatSpec(camVeh);
          const passEyeOff = passSpec.isMoto ? 1.14 : 1.51 * passSpec.baseScale * PERSON_SCALE;
          _fpPosTmp.set(P.x, P.y + passEyeOff, P.z);
        } else if (isBusRideCam) {
          if (P.busRide.poseReady && P.busRide.camWorld) {
            _fpPosTmp.copy(P.busRide.camWorld);
          } else {
            const eyeOff = P.busRide.seatedIdx >= 0 ? (1.38 * PERSON_SCALE) : (1.56 * PERSON_SCALE);
            _fpPosTmp.set(P.x, P.y + eyeOff, P.z);
          }
        } else {
          const isMotoFp = camVeh.type === 'moto' && !camVeh.bike;
          const isTwoWheelFp = camVeh.type === 'moto' || !!camVeh.bike;
          const fpRoll = isMotoFp ? (camVeh.roll || 0) : 0;
          const fpRaceLean = isMotoFp ? (camVeh.raceLean || 0) : 0;
          const fpWp = isTwoWheelFp ? Math.max(0, camVeh.wp || 0) : 0;
          const baseFpFwd = isActyCam ? 0.78 : camVeh.type === 'moto' ? 0.16 : camVeh.type === 'bus' ? 3.55 : camVeh.type === 'truck' ? 0.35 : 0.32;
          const baseFpY = fpY - (isMotoFp ? ((1 - Math.cos(fpRoll)) * 0.42 + Math.abs(fpRaceLean) * 0.14) : 0);
          let fpFwd = baseFpFwd;
          let fpCamY = baseFpY;
          if (fpWp > 0.005) {
            const rearZ = camVeh.bike ? 0.75 : 0.8;
            const cWp = Math.cos(fpWp);
            const sWp = Math.sin(fpWp);
            fpFwd = baseFpFwd * cWp - baseFpY * sWp;
            fpCamY = sWp * rearZ + baseFpY * cWp + baseFpFwd * sWp;
            const relYaw = input.camYaw - (camVeh.a || 0);
            fpWheeliePitch = fpWp * 0.72 * Math.cos(relYaw);
          }
          const fpLat = isActyCam ? -0.33 : (isMotoFp ? (-Math.sin(fpRoll) * 0.50 - fpRaceLean * 0.24) : 0);
          const ca = Math.cos(camVeh.a), sa = Math.sin(camVeh.a);
          _fpPosTmp.set(
            camVeh.x + sa * fpFwd + ca * fpLat,
            P.y + fpCamY,
            camVeh.z + ca * fpFwd - sa * fpLat
          );
          if (isMotoFp && Math.abs(fpRoll) > 0.005) {
            const camTilt = fpRoll * 0.38;
            const cy = Math.cos(input.camYaw), sy = Math.sin(input.camYaw);
            _fpUpTmp.set(-cy * Math.sin(camTilt), Math.cos(camTilt), sy * Math.sin(camTilt));
          }
        }
        const effLookPitch = fpWheeliePitch !== 0 ? cl(pitch + fpWheeliePitch, -1.25, 1.35) : pitch;
        const effCosPitch = fpWheeliePitch !== 0 ? Math.cos(effLookPitch) : cosPitch;
        const effSinPitch = fpWheeliePitch !== 0 ? Math.sin(effLookPitch) : sinPitch;
        _fpLookTmp.set(
          _fpPosTmp.x + Math.sin(input.camYaw) * 14 * effCosPitch,
          _fpPosTmp.y - 0.18 + effSinPitch * 14,
          _fpPosTmp.z + Math.cos(input.camYaw) * 14 * effCosPitch
        );
        if (!needTp) {
          _camDist = null;
          _camY = null;
          _tpSpringInited = false;
        }
      } else {
        const eyeY = P.y + 1.66 * PERSON_SCALE;
        _fpPosTmp.set(
          P.x + Math.sin(input.camYaw) * 0.18,
          eyeY,
          P.z + Math.cos(input.camYaw) * 0.18
        );
        _fpLookTmp.set(
          _fpPosTmp.x + Math.sin(input.camYaw) * 12 * cosPitch,
          eyeY - 0.18 + sinPitch * 12,
          _fpPosTmp.z + Math.cos(input.camYaw) * 12 * cosPitch
        );
        if (!needTp) {
          _camDist = 0.2;
          _camY = eyeY;
          _tpSpringInited = false;
        }
      }
    }

    /* 2) Pose objetivo de tercera persona (cuando está en 3ª o en transición) */
    if (needTp) {
      if (isIndoorTp) {
        const r = world.R_[G.inside];
        const pitch = input.camPitch || 0;
        const intDist = 2.35 - 0.5 * aimCamK;
        const intShoulder = 0.55 + 0.15 * aimCamK;
        const intRightX = -Math.cos(input.camYaw) * intShoulder;
        const intRightZ = Math.sin(input.camYaw) * intShoulder;
        const intTargetY = Math.max(P.y + 0.65, P.y + (1.85 - 0.22 * aimCamK) - Math.sin(pitch) * (1.2 - 0.35 * aimCamK));
        SCRATCH.camTarget.set(
          cl(P.x - Math.sin(input.camYaw) * intDist + intRightX, r.x - r.w / 2 + 0.8, r.x + r.w / 2 - 0.8),
          intTargetY,
          cl(P.z - Math.cos(input.camYaw) * intDist + intRightZ, 2000 - r.d / 2 + 0.8, 2000 + r.d / 2 - 0.8)
        );
        _tpLookTmp.set(P.x + intRightX, P.y + 1.45 * PERSON_SCALE + Math.sin(pitch) * 1.2, P.z + intRightZ);
        if (!_camInited || _fpZoomSnapTp || _camY == null || _tpPosTmp.distanceTo(SCRATCH.camTarget) > 35) {
          _camY = intTargetY;
        } else {
          _camY += (intTargetY - _camY) * camK;
        }
        _camDist = intDist;
        _tpPosTmp.set(SCRATCH.camTarget.x, _camY, SCRATCH.camTarget.z);
        _tpSpringPos.copy(_tpPosTmp);
        _tpSpringInited = true;
      } else {
        const camAnchorX = camVeh ? camVeh.x : P.x;
        const camAnchorZ = camVeh ? camVeh.z : P.z;
        const camAnchorY = camVeh ? (camVeh.y != null ? camVeh.y : onSlab(camVeh.x, camVeh.z)) : P.y;
        const isTowTrailerCam = !!(camVeh && camVeh._isOffroadTowTruck && GameState.hooks?.isOffroadTrailerAttached?.());
        const isInsideTrailerCam = !!(G.inside < 0 && !SH.open && SH.t <= 0 && GameState.hooks?.isPointInsideOffroadTrailer?.(camAnchorX, camAnchorZ, false));
        const isMotoCam = !!(camVeh && camVeh.type === 'moto' && !camVeh.bike);
        const baseDist = camVeh
          ? (isTowTrailerCam
            ? 14.2 + 1.6 * _vehZoomT
            : camVeh.type === 'bus'
              ? 10.5 + 1.1 * _vehZoomT
              : isMotoCam
                ? (isInsideTrailerCam ? 2.55 : 3.06 + 0.53 * _vehZoomT)
                : (isInsideTrailerCam && camVeh.type === 'moto')
                  ? 2.65
                  : 4.9 + 0.85 * _vehZoomT)
          : (isInsideTrailerCam ? (1.85 - 0.35 * aimCamK) : (2.5 - 0.65 * aimCamK));
        const backX = -Math.sin(input.camYaw);
        const backZ = -Math.cos(input.camYaw);
        let safeDist = baseDist;
        if (G.inside < 0 && !SH.open && SH.t <= 0) {
          const dC = rayWall(camAnchorX, camAnchorZ, backX, backZ, baseDist + 0.6, 0.5);
          const sideX = Math.cos(input.camYaw) * 0.35;
          const sideZ = -Math.sin(input.camYaw) * 0.35;
          const lite = !!GameState.O.perf || IS_MOBILE_PHYS;
          const dL = lite ? dC : rayWall(camAnchorX + sideX, camAnchorZ + sideZ, backX, backZ, baseDist + 0.4, 0.75);
          const dR = lite ? dC : rayWall(camAnchorX - sideX, camAnchorZ - sideZ, backX, backZ, baseDist + 0.4, 0.75);
          const minW = Math.min(dC, dL, dR);
          safeDist = Math.max(1.25, Math.min(baseDist, minW - 0.65));
        }
        const pitch = input.camPitch || 0;
        const yBase = camVeh
          ? (isTowTrailerCam
            ? 5.4
            : camVeh.type === 'bus'
              ? 3.9
              : isMotoCam
                ? (isInsideTrailerCam ? 1.55 : 1.80)
                : (isInsideTrailerCam && camVeh.type === 'moto')
                  ? 1.55
                  : camVeh.type === 'truck'
                    ? 2.3
                    : camVeh.type === 'yukon'
                      ? 2.15
                      : 2.05)
          : (isInsideTrailerCam ? (1.50 - 0.15 * aimCamK) : (1.85 - 0.25 * aimCamK));
        const shoulder = camVeh ? 0 : (0.55 + 0.15 * aimCamK);
        const rightX = -Math.cos(input.camYaw) * shoulder;
        const rightZ = Math.sin(input.camYaw) * shoulder;
        const useSpringFollow = !!(camVeh || SH.open || SH.t > 0 || P.exitingVeh);

        if (useSpringFollow) {
          const isVehChase = !!(camVeh && !SH.open && SH.t <= 0);
          const yOff = Math.max(0.55, yBase * (0.68 + 0.32 * (safeDist / baseDist)) - Math.sin(pitch) * safeDist * 0.75);
          const camX = camAnchorX + backX * safeDist + rightX;
          const camZ = camAnchorZ + backZ * safeDist + rightZ;
          const minCamY = (G.inside < 0 && !SH.open && SH.t <= 0) ? (onSlab(camX, camZ, camAnchorY) + 0.65) : -1e9;
          SCRATCH.camTarget.set(
            camX,
            Math.max(camAnchorY + yOff, minCamY),
            camZ
          );
          const vehLookY = camVeh
            ? (isTowTrailerCam ? 2.05 : camVeh.type === 'bus' ? 1.95 : isMotoCam ? 1.26 : camVeh.type === 'truck' ? 1.48 : camVeh.type === 'yukon' ? 1.42 : 1.38)
            : (1.55 * PERSON_SCALE);
          _tpLookTmp.set(camAnchorX + rightX, camAnchorY + vehLookY + Math.sin(pitch) * 1.6, camAnchorZ + rightZ);

          if (SH.s && e > 0) {
            SCRATCH.v1.set(SH.s.cam[0], SH.s.cam[1], SH.s.cam[2]);
            SCRATCH.v2.set(SH.s.look[0], SH.s.look[1], SH.s.look[2]);
            SCRATCH.camTarget.lerp(SCRATCH.v1, e);
            _tpLookTmp.lerp(SCRATCH.v2, e);
          }

          if (!_camInited || _fpZoomSnapTp || !_tpSpringInited || _tpSpringPos.distanceTo(SCRATCH.camTarget) > 35) {
            _tpSpringPos.copy(SCRATCH.camTarget);
          } else {
            /* Acompañar el desplazamiento del vehículo para evitar lag brusco por velocidad */
            if (isVehChase && _camAnchorValid) {
              const dxA = camAnchorX - _camAnchorX;
              const dzA = camAnchorZ - _camAnchorZ;
              if (Math.hypot(dxA, dzA) < 10) {
                _tpSpringPos.x += dxA;
                _tpSpringPos.z += dzA;
              }
            }
            _tpSpringPos.lerp(SCRATCH.camTarget, camK);
          }
          _tpSpringInited = true;
          if (isVehChase) {
            _camAnchorX = camAnchorX;
            _camAnchorZ = camAnchorZ;
            _camAnchorValid = true;
          } else {
            _camAnchorValid = false;
          }
          _tpPosTmp.copy(_tpSpringPos);
          _camDist = cl(Math.hypot(_tpSpringPos.x - (camAnchorX + rightX), _tpSpringPos.z - (camAnchorZ + rightZ)), 1.25, 22);
          _camY = _tpSpringPos.y;
        } else {
          const farReset = !_camInited || _fpZoomSnapTp || _camDist == null || _camY == null ||
            Math.hypot(_tpPosTmp.x - (P.x + backX * safeDist + rightX), _tpPosTmp.z - (P.z + backZ * safeDist + rightZ)) > 35;
          if (farReset) {
            _camDist = safeDist;
          } else {
            const distK = (safeDist < _camDist && safeDist < baseDist - 0.05) ? (1 - Math.exp(-24 * dt)) : camK;
            _camDist += (safeDist - _camDist) * distK;
          }
          const yOff = Math.max(0.55, yBase * (0.68 + 0.32 * (_camDist / baseDist)) - Math.sin(pitch) * _camDist * 0.75);
          const camX = P.x + backX * _camDist + rightX;
          const camZ = P.z + backZ * _camDist + rightZ;
          const minCamY = (G.inside < 0 && !SH.open && SH.t <= 0) ? (onSlab(camX, camZ, P.y) + 0.65) : -1e9;
          const targetY = Math.max(P.y + yOff, minCamY);
          if (farReset) {
            _camY = targetY;
          } else {
            _camY = Math.max(_camY + (targetY - _camY) * camK, minCamY);
          }
          _tpPosTmp.set(camX, _camY, camZ);
          _tpLookTmp.set(P.x + rightX, P.y + 1.55 * PERSON_SCALE + Math.sin(pitch) * 1.6, P.z + rightZ);
          _tpSpringPos.copy(_tpPosTmp);
          _tpSpringInited = true;
        }
      }
      _fpZoomSnapTp = false;
    }

    /* 3) Mezcla progresiva zoom in/out entre 3ª y 1ª persona */
    if (needFp && !needTp) {
      Cam.position.copy(_fpPosTmp);
      Cam.up.copy(_fpUpTmp);
      SCRATCH.lk.copy(_fpLookTmp);
    } else if (needTp && !needFp) {
      Cam.position.copy(_tpPosTmp);
      Cam.up.set(0, 1, 0);
      SCRATCH.lk.copy(_tpLookTmp);
    } else {
      Cam.position.lerpVectors(_tpPosTmp, _fpPosTmp, _fpBlend);
      Cam.up.set(0, 1, 0).lerp(_fpUpTmp, _fpBlend).normalize();
      _tpDirTmp.subVectors(_tpLookTmp, _tpPosTmp);
      if (_tpDirTmp.lengthSq() > 1e-6) _tpDirTmp.normalize();
      else _tpDirTmp.set(Math.sin(input.camYaw), 0, Math.cos(input.camYaw));
      _fpDirTmp.subVectors(_fpLookTmp, _fpPosTmp);
      if (_fpDirTmp.lengthSq() > 1e-6) _fpDirTmp.normalize();
      else _fpDirTmp.copy(_tpDirTmp);
      _fpDirTmp.lerpVectors(_tpDirTmp, _fpDirTmp, _fpBlend);
      if (_fpDirTmp.lengthSq() > 1e-6) _fpDirTmp.normalize();
      else _fpDirTmp.copy(_tpDirTmp);
      SCRATCH.lk.copy(Cam.position).addScaledVector(_fpDirTmp, 12);
    }

    if (!camVeh && _fpBlend >= 0.98) {
      if (!runtime.fpCamPos) runtime.fpCamPos = new THREE.Vector3();
      if (!runtime.fpCamDir) runtime.fpCamDir = new THREE.Vector3();
      runtime.fpCamPos.copy(Cam.position);
      runtime.fpCamDir.subVectors(SCRATCH.lk, Cam.position).normalize();
      runtime.fpCamReady = true;
    }

    _camInited = true;

    if (fx.shake > 0.005) {
      if (isIndoorTp && !needFp) {
        const amp = fx.shake * fx.shake * 0.35;
        SCRATCH.lk.x += rnd(-amp, amp);
        SCRATCH.lk.y += rnd(-amp * 0.7, amp * 0.7);
        SCRATCH.lk.z += rnd(-amp, amp);
      } else {
        const amp = fx.shake * fx.shake * (0.45 - 0.10 * _fpBlend);
        Cam.position.x += rnd(-amp, amp);
        Cam.position.y += rnd(-amp * 0.6, amp * 0.6);
        Cam.position.z += rnd(-amp, amp);
        SCRATCH.lk.x += rnd(-amp * 0.5, amp * 0.5);
        SCRATCH.lk.y += rnd(-amp * 0.4, amp * 0.4);
      }
    }
    Cam.lookAt(SCRATCH.lk);
  }

  /* FOV dinámico vehicular + zoom tienda + zoom óptico progresivo 3ª<->1ª + efecto relax */
  const baseFov = camVeh ? (62 + _vehZoomT * 11) : (62 - 15 * aimCamK);
  const targetFov = baseFov - 24 * e + (P.fx > 0 ? Math.sin(time.last / 600) * 2.5 : 0);
  _curFov += (targetFov - _curFov) * (1 - Math.exp(-8 * dt));
  const fpFovDelta = (camVeh ? (28 - _vehZoomT) : 28) * _fpBlend;
  const finalFov = _curFov + fpFovDelta;
  const isMotoFpNear = !!(camVeh && (camVeh.type === 'moto' || camVeh.bike) && _fpBlend > 0.72);
  const targetNear = (isBusRideCam && _fpBlend > 0.5) ? 0.06 : isMotoFpNear ? 0.045 : ((_fpBlend > 0.8 && !camVeh && !SH.open && SH.t <= 0 && P.cur === 'ak' && _aimT > 0.05) ? 0.045 : 0.1);
  if (Math.abs(finalFov - Cam.fov) > 0.03 || Math.abs(targetNear - Cam.near) > 1e-4) {
    Cam.fov = finalFov;
    Cam.near = targetNear;
    Cam.updateProjectionMatrix();
  }
}
/* ===== Física de choques compartida con los NPCs ===== */
/* Mientras el auto trompea, vuelca o queda dado vuelta, el NPC no lo controla. Devuelve true en ese caso. */
export function npcCrashStep(v, dt) {
  const step = Math.min(dt, 0.05);
  const down = !v.tumbling && Math.abs(wrapAngle(v.roll || 0)) > 1.22;
  if (v.spinT > 0) v.spinT -= step;
  if (!v.tumbling && !down && !(v.spinT > 0)) return false;
  if (v.tumbling) stepTumble(v, step, spd => GameState.hooks?.spawnSparks?.(v.x, onSlab(v.x, v.z) + 0.3, v.z, 8, 0xffcc44));
  if (down) {
    /* Tras unos segundos se reincorpora para poder seguir su recorrido */
    v._downT = (v._downT || 0) + step;
    if (v._downT > 3) { v.roll = 0; v.rollVel = 0; v._downT = 0; }
  }
  const slow = Math.exp(-(v.spinT > 0 ? 1.0 : 2.5) * step);
  v.vx = (v.vx || 0) * slow;
  v.vz = (v.vz || 0) * slow;
  v.yawVel = (v.yawVel || 0) * Math.exp(-1.3 * step);
  v.a += v.yawVel * step;
  npcMove(v, step);
  return true;
}

/* Avance con choques contra paredes */
export function npcMove(v, dt) {
  const vx = v.vx || 0, vz = v.vz || 0;
  v.vx = vx; v.vz = vz;
  const wall = moveWithWalls(v, dt, hit);
  if (wall && wall.speed > 3) {
    startSpin(v, wall.speed);
    hitRoll(v, v.vx - vx, v.vz - vz);
  }
  v.v = v.vx * Math.sin(v.a) + v.vz * Math.cos(v.a);
}

/* Choque entre un auto de NPC y cualquier otro vehículo: reaccionan los dos */
export function npcCrashPair(a, b) {
  const ax = a.vx || 0, az = a.vz || 0, bx = b.vx || 0, bz = b.vz || 0;
  const crash = collidePair(a, getVehStats(a).mass, b, getVehStats(b).mass);
  if (crash && crash.speed > 3) {
    startSpin(a, crash.speed);
    startSpin(b, crash.speed);
    hitRoll(a, a.vx - ax, a.vz - az);
    hitRoll(b, b.vx - bx, b.vz - bz);
  }
  return crash;
}
