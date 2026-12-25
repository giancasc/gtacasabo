/* ===== src/visor.js — Visor aéreo libre y Editor 3D del mapa GTA Casabó ===== */
import './three-globals.js';
import {
  GameState,
  DEALERSHIP_BI, DEALERSHIP_BJ, HURACAN_X, HURACAN_Z, HURACAN_ANG, LAMBO_X, LAMBO_Z, LAMBO_ANG,
  YKX, YKZ, YK_ANG, EVX, EVZ, SAVEIRO_X, SAVEIRO_Z, SAVEIRO_ANG, CLE53_X, CLE53_Z, CLE53_ANG, SL_R129_X, SL_R129_Z, SL_R129_ANG, PAGANI_X, PAGANI_Z, PAGANI_ANG, BMW_M1_X, BMW_M1_Z, BMW_M1_ANG, CORVETTE_X, CORVETTE_Z, CORVETTE_ANG, DRAGON_X, DRAGON_Z, DRAGON_ANG, GSXR_X, GSXR_Z, GSXR_ANG,
  O, P_, cl
} from './state.js';
import {
  R, S, Cam, sun, WORLD_ROOT, M, GL, hl,
  GraphicsController, FrustumCull, BlobShadows, onResize, disposeObj
} from './graphics.js';
import {
  initWorld, updateWorld, skyU, onSlab, getTerrainHeight, worldRefs,
  setWorldEditorMode
} from './world.js';
import { person, bx, wheel, spawnVeh, loadVehicleModels } from './entities.js';
import { wrapLowPoly, updateVehicleDetailHook, setVehicleShadowFlag } from './entities/builders.js';
import { updateVehicleLights } from './entities/vehicleLights.js';
import { loadMapOverrides, getMapOverrides, createSeededRng } from './mapOverrides.js';
import { createVisorEditor } from './visorEditor.js';

const $ = id => document.getElementById(id);

const ui = {
  canvas: $('c'),
  flash: $('v-flash'),
  zone: $('v-zone'),
  coords: $('v-coords'),
  speedPill: $('v-speed-pill'),
  fps: $('v-fps'),
  srvStatus: $('v-srv-status'),
  selRes: $('sel-res'),
  btnShot: $('btn-shot'),
  btnOpenDir: $('btn-open-dir'),
  btnHud: $('btn-hud'),
  btnHudRestore: $('btn-hud-restore'),
  btnPanel: $('btn-panel'),
  btnTopdown: $('btn-topdown'),
  panel: $('v-panel'),
  selTp: $('sel-tp'),
  tpQuick: $('tp-quick'),
  rngHour: $('rng-hour'),
  lblHour: $('lbl-hour'),
  chkFog: $('chk-fog'),
  chkClouds: $('chk-clouds'),
  chkShadows: $('chk-shadows'),
  chkCars: $('chk-cars'),
  chkLabels: $('chk-labels'),
  chkClock: $('chk-clock'),
  rngFar: $('rng-far'),
  lblFar: $('lbl-far'),
  rngSpeed: $('rng-speed'),
  lblSpeed: $('lbl-speed'),
  rngFov: $('rng-fov'),
  lblFov: $('lbl-fov'),
  selQuality: $('sel-quality'),
  toast: $('v-toast'),
  toastImg: $('v-toast-img'),
  toastTitle: $('v-toast-title'),
  toastPath: $('v-toast-path'),
  toastAct: $('v-toast-act')
};

const settings = {
  hour: 12.0,
  fog: false,
  clouds: true,
  shadows: true,
  cars: true,
  labels: true,
  clockRun: false,
  viewDist: 950,
  speed: 45,
  fov: 62,
  quality: 3
};

const camState = {
  yaw: 0,
  pitch: -0.35,
  keys: new Set(),
  dragging: false,
  panning: false,
  dragDist: 0,
  lastX: 0,
  lastY: 0,
  btn: 0,
  topDown: false,
  saved3D: null
};

let serverCaptureReady = false;
let serverOverridesReady = false;
let isCapturing = false;
let toastTimer = null;
let fpsFrames = 0;
let fpsAcc = 0;
let lastNow = performance.now();
let _visorFrame = 0;
let editor = null;

/* ---------- Utilidades ---------- */
function formatHour(h) {
  const norm = ((h % 24) + 24) % 24;
  const hh = Math.floor(norm);
  const mm = Math.floor((norm - hh) * 60);
  return String(hh).padStart(2, '0') + ':' + String(mm).padStart(2, '0');
}

function slugify(str) {
  return String(str || 'mapa')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 28) || 'mapa';
}

function getTimestampSlug() {
  const d = new Date();
  const p2 = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}_${p2(d.getHours())}-${p2(d.getMinutes())}-${p2(d.getSeconds())}`;
}

function dataUrlToUint8Array(dataUrl) {
  const b64 = dataUrl.split(',')[1] || '';
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

/* ---------- Vehículos Editables ---------- */
const VEH_LABELS = {
  lambo: 'Mercedes-AMG CLE 53',
  huracan: 'Lamborghini Huracán',
  bentley: 'Bentley Continental GT',
  rolls: 'Rolls-Royce',
  saveiro: 'VW Saveiro G5',
  cle53: 'Mercedes-AMG CLE 53 Coupe',
  sl_r129: 'Mercedes-Benz SL R129 Rosa',
  pagani: 'Pagani Zonda (Negro Opaco)',
  bmw_m1: 'BMW M1 (Barroco Rosa/Negro)',
  corvette: 'Chevrolet Corvette C5',
  dragon: 'Moto Dragón',
  gsxr: 'Suzuki GSX-R Rosa',
  yukon: 'Black SUV Mercedes',
  electric: 'Superauto Eléctrico',
  bus: 'Ómnibus Cutcsa 561',
  moto: 'Moto',
  truck: 'Camioneta / Camión',
  car: 'Auto Estacionado'
};

function registerEditableVehicle(w, vid, isCustom = false, customSpec = null) {
  if (!w || !w.m) return null;
  const ov = getMapOverrides();
  const objMod = (ov && ov.objects && ov.objects.modified) || {};
  const objDel = new Set((ov && ov.objects && ov.objects.deleted) || []);

  const origX = w.x, origZ = w.z, origRotY = w.a || 0;
  const isDel = !isCustom && objDel.has(vid);
  const mod = !isCustom ? objMod[vid] : null;
  const fx = mod && Number.isFinite(+mod.x) ? +mod.x : (customSpec ? +customSpec.x : origX);
  const fz = mod && Number.isFinite(+mod.z) ? +mod.z : (customSpec ? +customSpec.z : origZ);
  const fdy = mod && Number.isFinite(+mod.dy) ? +mod.dy : (customSpec ? (+customSpec.dy || 0) : 0);
  const frot = mod && Number.isFinite(+mod.rotY) ? +mod.rotY : (customSpec ? (+customSpec.rotY || 0) : origRotY);
  const fsc = mod && Number.isFinite(+mod.scale) ? +mod.scale : (customSpec ? (+customSpec.scale || 1) : 1);

  w._editorId = vid;
  w._deleted = isDel;
  w._dy = fdy;
  w.x = fx;
  w.z = fz;
  w.a = frot;
  w.m.userData.editableId = vid;
  w.m.scale.setScalar(fsc);
  placeStaticVehicle(w);
  if (isDel) w.m.visible = false;

  const rec = {
    id: vid,
    kind: 'vehicle',
    subType: w.type || 'car',
    label: VEH_LABELS[w.type] || ('Vehículo ' + (w.type || '')),
    origX, origZ, origDy: 0, origRotY, origScale: 1,
    x: fx, z: fz, dy: fdy, rotY: frot, scale: fsc,
    radius: w.type === 'bus' ? 5.6 : 2.8,
    halfW: 1.5, halfD: w.type === 'bus' ? 5.4 : 2.6, height: w.type === 'bus' ? 3.2 : 1.8,
    deleted: isDel,
    isCustom: !!isCustom,
    isModified: !!mod,
    group: w.m,
    vehRef: w,
    applyTransform(nx, nz, ndy, nrot, nscale, ndel) {
      rec.x = nx; rec.z = nz; rec.dy = ndy || 0; rec.rotY = nrot || 0; rec.scale = nscale || 1; rec.deleted = !!ndel;
      w.x = nx;
      w.z = nz;
      w.a = rec.rotY;
      w._dy = rec.dy;
      w._deleted = rec.deleted;
      w.m.scale.setScalar(rec.scale);
      placeStaticVehicle(w);
      w.m.visible = !rec.deleted && settings.cars;
    }
  };
  GameState.world.editableObjects.push(rec);
  GameState.world.editableObjectMap.set(vid, rec);
  return rec;
}

function spawnCustomVehicle(spec) {
  if (!spec || !spec.id) return null;
  const existing = GameState.world.editableObjectMap?.get(spec.id);
  if (existing) {
    existing.applyTransform(+spec.x || 0, +spec.z || 0, +spec.dy || 0, +spec.rotY || 0, +spec.scale || 1, false);
    return existing;
  }
  const w = spawnVeh(spec.vehType || 'car', +spec.x || 0, +spec.z || 0, +spec.rotY || 0);
  if (!w) return null;
  const rec = registerEditableVehicle(w, spec.id, true, spec);
  loadVehicleModels();
  return rec;
}

function removeCustomVehicle(id) {
  const map = GameState.world.editableObjectMap;
  if (!map) return false;
  const rec = map.get(id);
  if (!rec || !rec.vehRef) return false;
  const w = rec.vehRef;
  if (w.m) disposeObj(w.m);
  const vIdx = GameState.world.vehs.indexOf(w);
  if (vIdx >= 0) GameState.world.vehs.splice(vIdx, 1);
  map.delete(id);
  const arr = GameState.world.editableObjects;
  const eIdx = arr.indexOf(rec);
  if (eIdx >= 0) arr.splice(eIdx, 1);
  return true;
}

function repositionVehicles() {
  for (const w of (GameState.world.vehs || [])) placeStaticVehicle(w);
}

/* ---------- Inicialización de Mundo y Autos Estacionados ---------- */
async function initVisorWorld() {
  GameState.G.paused = 0;
  GameState.G.started = 1;
  GameState.G.inside = -1;
  GameState.G.busy = 0;
  GameState.G.q = settings.quality;
  GameState.G.res = 1;
  GameState.G.fps = 0;
  GameState.O.perf = 0;
  GameState.time.T = settings.hour;
  GameState.time.pT = settings.hour;

  await loadMapOverrides();
  setWorldEditorMode(true);

  initWorld({
    person,
    say: () => {},
    sms: () => {},
    fade: fn => fn(),
    invalidateHG: () => {}
  });

  GraphicsController.apply();

  GameState.hooks = GameState.hooks || {};
  GameState.hooks.updateVehicleDetail = updateVehicleDetailHook;
  GameState.hooks.setVehicleShadow = setVehicleShadowFlag;

  spawnStaticVehicles();
  loadVehicleModels();
}

function spawnStaticVehicles() {
  const { world, runtime } = GameState;
  const dp = world.dealershipPos;
  const mp = world.mansionPos;
  const uhp = world.uHousePos;

  const lambo = spawnVeh('lambo', dp ? dp.lamboX : LAMBO_X, dp ? dp.lamboZ : LAMBO_Z, dp ? dp.lamboA : LAMBO_ANG);
  runtime.lambo = lambo;
  registerEditableVehicle(lambo, 'veh_lambo');

  const huracan = spawnVeh('huracan', dp ? dp.huracanX : HURACAN_X, dp ? dp.huracanZ : HURACAN_Z, dp ? dp.huracanA : HURACAN_ANG);
  runtime.huracan = huracan;
  registerEditableVehicle(huracan, 'veh_huracan');

  const moto0 = spawnVeh('moto', O + 4 * P_ - 3, O + 3 * P_ + 20, 0);
  registerEditableVehicle(moto0, 'veh_moto_0');

  runtime.bentley = spawnVeh('bentley', O + 4 * P_ + 3.4, O + 3 * P_ + 16, Math.PI);
  registerEditableVehicle(runtime.bentley, 'veh_bentley');

  runtime.rolls = spawnVeh('rolls', O + 4 * P_ + 9.0, O + 3 * P_ + 16, Math.PI);
  registerEditableVehicle(runtime.rolls, 'veh_rolls');

  runtime.saveiro = spawnVeh(
    'saveiro',
    uhp ? uhp.saveiroX : SAVEIRO_X,
    uhp ? uhp.saveiroZ : SAVEIRO_Z,
    uhp ? uhp.saveiroA : SAVEIRO_ANG
  );
  registerEditableVehicle(runtime.saveiro, 'veh_saveiro');

  runtime.cle53 = spawnVeh('cle53', CLE53_X, CLE53_Z, CLE53_ANG);
  registerEditableVehicle(runtime.cle53, 'veh_cle53');

  runtime.sl_r129 = spawnVeh('sl_r129', SL_R129_X, SL_R129_Z, SL_R129_ANG);
  registerEditableVehicle(runtime.sl_r129, 'veh_sl_r129');

  runtime.pagani = spawnVeh('pagani', PAGANI_X, PAGANI_Z, PAGANI_ANG);
  registerEditableVehicle(runtime.pagani, 'veh_pagani');

  runtime.bmw_m1 = spawnVeh('bmw_m1', BMW_M1_X, BMW_M1_Z, BMW_M1_ANG);
  registerEditableVehicle(runtime.bmw_m1, 'veh_bmw_m1');

  runtime.gsxr = spawnVeh('gsxr', GSXR_X, GSXR_Z, GSXR_ANG);
  registerEditableVehicle(runtime.gsxr, 'veh_gsxr');

  runtime.corvette = spawnVeh('corvette', CORVETTE_X, CORVETTE_Z, CORVETTE_ANG);
  registerEditableVehicle(runtime.corvette, 'veh_corvette');

  runtime.dragon = spawnVeh('dragon', DRAGON_X, DRAGON_Z, DRAGON_ANG);
  registerEditableVehicle(runtime.dragon, 'veh_dragon');

  /* Autos estacionados deterministas repartidos por las calles */
  const vRng = createSeededRng(202604);
  let pSeq = 0;
  for (let n = 0; n < 16; n++) {
    const t = vRng.pick(['car', 'car', 'car', 'moto', 'truck', 'car']);
    const k = 1 + ((vRng.next() * 6) | 0);
    const h = vRng.next() < 0.5;
    const u = vRng.rnd(-170, 170);
    const w = O + k * P_ + vRng.pick([-3.2, 3.2]);
    const x = h ? u : w;
    const z = h ? w : u;
    if (x > 90 && z > 90) continue;
    const veh = spawnVeh(t, x, z, h ? vRng.pick([1, -1]) * Math.PI / 2 : vRng.pick([0, Math.PI]));
    registerEditableVehicle(veh, 'veh_parked_' + (pSeq++));
  }

  /* Black SUV (Mercedes-Benz G-Class) en Concesionaria Mercedes */
  const g0 = new THREE.Group();
  bx(g0, 2.2, 0.9, 5.4, 0x15161a, 0, 0.75, 0, null, true);
  bx(g0, 1.9, 0.7, 2.8, 0x223344, 0, 1.5, -0.2, GL, false);
  for (const s of [-1, 1]) {
    bx(g0, 0.5, 0.25, 0.1, 0, s * 0.7, 0.8, 2.7, hl, false);
    bx(g0, 0.5, 0.25, 0.1, 0xaa0000, s * 0.7, 0.8, -2.7, null, false);
    wheel(g0, s * 1.1, 1.8, 0.45);
    wheel(g0, s * 1.1, -1.8, 0.45);
  }
  g0.rotation.order = 'YXZ';
  wrapLowPoly(g0);
  WORLD_ROOT.add(g0);
  const yk = {
    m: g0,
    x: dp ? dp.ykX : YKX,
    z: dp ? dp.ykZ : YKZ,
    a: dp ? dp.ykA : YK_ANG,
    v: 0, vx: 0, vz: 0, roll: 0, pitch: 0, type: 'yukon', r: 2.2, hid: 0
  };
  world.vehs.push(yk);
  runtime.yk = yk;
  registerEditableVehicle(yk, 'veh_yk');
  GameState.hooks?.syncDealership?.();

  /* Superauto Eléctrico en la Mansión Privada */
  const ev = spawnVeh('electric', mp ? mp.evX : EVX, mp ? mp.evZ : EVZ, mp ? mp.evA : 0, { locked: true });
  runtime.ev = ev;
  registerEditableVehicle(ev, 'veh_ev');

  /* Ómnibus Cutcsa 561 en vías principales y terminales */
  const sampleBusPose = (routeName, frac, lane = 1, fallback) => {
    const rt = (world.mapRoutes || []).find(r => r.name === routeName);
    if (!rt || !rt.pts || rt.pts.length < 2) return fallback;
    const f = cl(frac, 0.05, 0.95);
    const pos = f * (rt.pts.length - 1);
    const idx = Math.min(rt.pts.length - 2, pos | 0);
    const t = pos - idx;
    const p0 = rt.pts[idx], p1 = rt.pts[idx + 1];
    const cx = p0[0] + (p1[0] - p0[0]) * t;
    const cz = p0[1] + (p1[1] - p0[1]) * t;
    const dx = (p1[0] - p0[0]) * lane, dz = (p1[1] - p0[1]) * lane;
    const len = Math.hypot(dx, dz) || 1;
    const tx = dx / len, tz = dz / len;
    const laneOff = Math.min(2.7, (rt.width || 10.6) * 0.24);
    return { x: cx - tz * laneOff, z: cz + tx * laneOff, a: Math.atan2(tx, tz) };
  };
  const busRoutes = [
    { route: 'comercio_oeste',    frac: 0.34, lane: 1,  fb: { x: -120, z: -53, a: Math.PI / 2 } },
    { route: 'comercio_este',     frac: 0.38, lane: -1, fb: { x: 76,   z: -36, a: -Math.PI / 2 } },
    { route: 'circunvalacion_so', frac: 0.50, lane: 1,  fb: { x: -102, z: 166, a: Math.PI / 2 } },
    { route: 'vc_ns_1',           frac: 0.14, lane: 1,  fb: { x: 261,  z: -94, a: 0 } },
    { route: 'vc_ew_14',          frac: 0.50, lane: 1,  fb: { x: 336,  z: 507, a: Math.PI / 2 } }
  ];
  let busSeq = 0;
  for (const cfg of busRoutes) {
    const pose = sampleBusPose(cfg.route, cfg.frac, cfg.lane, cfg.fb);
    const b = spawnVeh('bus', pose.x, pose.z, pose.a);
    registerEditableVehicle(b, 'veh_bus_' + (busSeq++));
  }
  /* 1 Ómnibus Cutcsa 561 en la calle de Playa del Cerro (reemplaza los 3 de la terminal eliminada) */
  {
    const b = spawnVeh('bus', 141.89, 442.28, -1.8326);
    registerEditableVehicle(b, 'veh_bus_' + (busSeq++));
  }
  /* Ómnibus de la Terminal del Cerro vieja desactivados (reemplazados por maqueta 2D en el piso) */
  if (false && world.mapTerminalCerro?.bays) {
    for (const bay of world.mapTerminalCerro.bays) {
      const b = spawnVeh('bus', bay.x, bay.z, bay.a);
      registerEditableVehicle(b, 'veh_bus_' + (busSeq++));
    }
  }

  /* Vehículos custom agregados en map_overrides.json */
  const ov = getMapOverrides();
  const added = (ov && ov.objects && Array.isArray(ov.objects.added)) ? ov.objects.added : [];
  for (let i = 0; i < added.length; i++) {
    const sp = added[i];
    if (sp && sp.kind === 'vehicle') {
      const w = spawnVeh(sp.vehType || 'car', +sp.x || 0, +sp.z || 0, +sp.rotY || 0);
      registerEditableVehicle(w, sp.id, true, sp);
    }
  }

  for (const w of world.vehs) placeStaticVehicle(w);
}

function placeStaticVehicle(w) {
  if (!w || !w.m) return;
  const vy = onSlab(w.x, w.z);
  const liftY = (w._liftY || 0) + (w._dy || 0);
  w._vy = vy;
  w.m.position.set(w.x, vy + liftY, w.z);
  w.m.rotation.y = w.a;

  const isTwoWheel = (w.type === 'moto' || !!w.bike);
  const halfL = w.type === 'bus' ? 3.6 : w.type === 'truck' ? 1.8 : isTwoWheel ? 0.85 : 1.45;
  const halfW = w.type === 'bus' ? 1.05 : isTwoWheel ? 0.35 : 0.9;
  const sf = Math.sin(w.a), cf = Math.cos(w.a);
  const yF = onSlab(w.x + sf * halfL, w.z + cf * halfL);
  const yB = onSlab(w.x - sf * halfL, w.z - cf * halfL);
  const yR = onSlab(w.x + cf * halfW, w.z - sf * halfW);
  const yL = onSlab(w.x - cf * halfW, w.z + sf * halfW);
  w._slopeP = cl(-Math.atan2(yF - yB, 2 * halfL), -0.38, 0.38);
  w._slopeR = cl(Math.atan2(yR - yL, 2 * halfW), -0.28, 0.28);
  w.m.rotation.x = w._slopeP;
  w.m.rotation.z = isTwoWheel ? 0 : w._slopeR;
}

function updateVehiclesVisuals(dt) {
  const vehs = GameState.world.vehs;
  const cx = Cam.position.x;
  const cz = Cam.position.z;
  const maxVehD = Math.max(220, Math.min(settings.viewDist, 420));
  const wantSunSh = R.shadowMap.enabled && settings.shadows;
  const shDist = settings.quality <= 1 ? 45 : 70;

  BlobShadows.begin();
  for (let i = 0; i < vehs.length; i++) {
    const w = vehs[i];
    if (!w || !w.m) continue;
    if (!settings.cars || w._deleted) {
      if (w.m.visible) w.m.visible = false;
      continue;
    }
    if (w._onLift || w._liftY || w._dy) {
      w.m.position.set(w.x, (w._vy != null ? w._vy : onSlab(w.x, w.z)) + (w._liftY || 0) + (w._dy || 0), w.z);
      w.m.rotation.y = w.a;
    }
    const dist = Math.hypot(w.x - cx, w.z - cz);
    const vis = dist < maxVehD && (dist < 30 || FrustumCull.intersects(w.x, (w._vy || 0) + 1.2, w.z, w.r + 2));
    if (w.m.visible !== vis) w.m.visible = vis;
    if (!vis) continue;

    updateVehicleDetailHook(w, dist, false);
    const nearSh = wantSunSh && dist < shDist;
    if (w._sh !== nearSh || w._shRev !== w.m._detailRev) {
      w._sh = nearSh;
      w._shRev = w.m._detailRev;
      setVehicleShadowFlag(w, nearSh);
    }
    if (dist < 85) {
      const sx = w.type === 'bus' ? 3.0 : w.type === 'truck' ? 2.6 : w.type === 'yukon' ? 2.8 : (w.type === 'electric' || w.type === 'lambo' || w.type === 'huracan' || w.type === 'rolls' || w.type === 'cle53' || w.type === 'sl_r129' || w.type === 'pagani' || w.type === 'bmw_m1' || w.type === 'corvette') ? 2.6 : w.type === 'saveiro' ? 2.2 : w.type === 'moto' ? 1.0 : 2.4;
      const sz = w.type === 'bus' ? 10.8 : w.type === 'truck' ? 5.6 : w.type === 'yukon' ? 5.6 : w.type === 'rolls' ? 5.4 : (w.type === 'electric' || w.type === 'lambo' || w.type === 'saveiro' || w.type === 'cle53') ? 4.8 : (w.type === 'pagani' || w.type === 'bmw_m1' || w.type === 'sl_r129' || w.type === 'corvette' || w.type === 'huracan') ? 4.6 : w.type === 'moto' ? 2.1 : 4.6;
      BlobShadows.add(w.x, (w._vy != null ? w._vy : onSlab(w.x, w.z)) + (w._liftY || 0) + (w._dy || 0), w.z, sx, sz, w.a);
    }
  }
  BlobShadows.commit();
  if (settings.cars) updateVehicleLights(dt);
}

/* ---------- Teletransportes y Zona Actual ---------- */
const CUSTOM_VIEWS = [
  { id: '__panoramica', name: '🌎 Vista Panorámica Alta', pos: [40, 175, -90], look: [120, 15, 170] },
  { id: '__fortaleza',  name: '🏰 Fortaleza del Cerro', pos: [70, 82, 162], look: [124, 54, 216] },
  { id: '__playa',      name: '🏖️ Playa y Rambla del Cerro', pos: [145, 42, 415], look: [200, 4, 520] },
  { id: '__rotonda',    name: '🛣️ Rotonda de Casabó', pos: [-56, 30, -48], look: [-14, 2, -8] },
  { id: '__conce',      name: '🔧 Los Diablos Custom', pos: [-160, 20, -68], look: [-110, 5.0, -104] },
  { id: '__mansion',    name: '🏛️ Mansión Privada', pos: [242, 34, 198], look: [288, 12, 240] },
  { id: '__explanada',  name: '🌊 Explanada del Cerro', pos: [445, 34, 125], look: [501, 6, 180] },
  { id: '__terminal_c', name: '🚌 Terminal del Cerro / BROU', pos: [460, 85, -310], look: [515, 4, -220] }
];

const QUICK_IDS = ['__panoramica', '__fortaleza', '__playa', '__rotonda', '__terminal_c', '__mansion'];
let teleportEntries = [];

function buildTeleportList() {
  teleportEntries = [];
  for (const cv of CUSTOM_VIEWS) teleportEntries.push(cv);

  const lms = GameState.world.LM || [];
  const seen = new Set(CUSTOM_VIEWS.map(v => slugify(v.name)));
  for (const lm of lms) {
    const s = slugify(lm.n);
    if (!lm.n || seen.has(s)) continue;
    seen.add(s);
    const groundY = Math.max(0, onSlab(lm.x, lm.z));
    teleportEntries.push({
      id: 'lm_' + s,
      name: '📍 ' + lm.n,
      pos: [lm.x - 42, groundY + 32, lm.z - 42],
      look: [lm.x, groundY + 4, lm.z]
    });
  }

  ui.selTp.innerHTML = '';
  for (const tp of teleportEntries) {
    const opt = document.createElement('option');
    opt.value = tp.id;
    opt.textContent = tp.name;
    ui.selTp.appendChild(opt);
  }

  ui.tpQuick.innerHTML = '';
  for (const qid of QUICK_IDS) {
    const tp = teleportEntries.find(t => t.id === qid);
    if (!tp) continue;
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'v-chip';
    b.textContent = tp.name;
    b.onclick = () => teleportTo(tp.id);
    ui.tpQuick.appendChild(b);
  }
}

function setCameraLookAt(px, py, pz, lx, ly, lz) {
  if (camState.topDown) {
    camState.topDown = false;
    if (ui.btnTopdown) ui.btnTopdown.classList.remove('active');
  }
  Cam.position.set(px, py, pz);
  const dx = lx - px;
  const dy = ly - py;
  const dz = lz - pz;
  const horiz = Math.hypot(dx, dz) || 1;
  camState.yaw = Math.atan2(-dx, -dz);
  camState.pitch = cl(Math.atan2(dy, horiz), -1.55, 1.52);
  applyCameraRotation();
}

function toggleTopDown() {
  if (!camState.topDown) {
    camState.saved3D = {
      x: Cam.position.x,
      y: Cam.position.y,
      z: Cam.position.z,
      yaw: camState.yaw,
      pitch: camState.pitch
    };
    /* Proyectar el punto que mira la cámara hacia el suelo para centrar la vista cenital ahí */
    const dir = new THREE.Vector3();
    Cam.getWorldDirection(dir);
    let tx = Cam.position.x, tz = Cam.position.z;
    if (dir.y < -0.08) {
      const t = cl((getTerrainHeight(tx, tz) - Cam.position.y) / dir.y, 10, 260);
      tx = cl(Cam.position.x + dir.x * t, -420, 780);
      tz = cl(Cam.position.z + dir.z * t, -480, 820);
    }
    const groundY = Math.max(0, getTerrainHeight(tx, tz));
    Cam.position.set(tx, cl(Math.max(Cam.position.y, groundY + 115), groundY + 35, 420), tz);
    camState.yaw = 0;
    camState.pitch = -1.555;
    camState.topDown = true;
    applyCameraRotation();
    if (ui.btnTopdown) ui.btnTopdown.classList.add('active');
    showToast('🧭 Vista Cenital 90°', 'WASD desplaza N/S/E/O · Rueda hace zoom · T vuelve a 3D', null, false);
  } else {
    camState.topDown = false;
    if (ui.btnTopdown) ui.btnTopdown.classList.remove('active');
    if (camState.saved3D) {
      const tx = Cam.position.x, tz = Cam.position.z;
      const groundY = Math.max(0, getTerrainHeight(tx, tz));
      camState.yaw = camState.saved3D.yaw;
      camState.pitch = cl(camState.saved3D.pitch, -1.2, 0.6);
      Cam.position.set(tx, cl(groundY + 55, groundY + 12, 320), tz + 45);
      applyCameraRotation();
    }
  }
  editor?.rebuildEditorVisuals();
}

function teleportTo(id) {
  const tp = teleportEntries.find(t => t.id === id);
  if (!tp) return;
  ui.selTp.value = tp.id;
  setCameraLookAt(tp.pos[0], tp.pos[1], tp.pos[2], tp.look[0], tp.look[1], tp.look[2]);
  syncWorldToCamera(0);
}

function getCurrentZoneName() {
  const lms = GameState.world.LM || [];
  let best = null;
  let bestD2 = Infinity;
  const cx = Cam.position.x;
  const cz = Cam.position.z;
  for (let i = 0; i < lms.length; i++) {
    const lm = lms[i];
    const dx = lm.x - cx;
    const dz = lm.z - cz;
    const d2 = dx * dx + dz * dz;
    if (d2 < bestD2) {
      bestD2 = d2;
      best = lm;
    }
  }
  if (!best) return 'Casabó';
  const dist = Math.round(Math.sqrt(bestD2));
  return dist < 55 ? best.n : `${best.n} (${dist} m)`;
}

function getCurrentZoneSlug() {
  const lms = GameState.world.LM || [];
  let best = null;
  let bestD2 = Infinity;
  const cx = Cam.position.x;
  const cz = Cam.position.z;
  for (let i = 0; i < lms.length; i++) {
    const lm = lms[i];
    const dx = lm.x - cx;
    const dz = lm.z - cz;
    const d2 = dx * dx + dz * dz;
    if (d2 < bestD2) {
      bestD2 = d2;
      best = lm;
    }
  }
  return best ? slugify(best.n) : 'casabo';
}

/* ---------- Ambiente, Gráficos y Sincronización ---------- */
function applyCameraRotation() {
  Cam.rotation.order = 'YXZ';
  Cam.rotation.y = camState.yaw;
  Cam.rotation.x = camState.pitch;
  Cam.rotation.z = 0;
}

function applyVisorEnvironment(forceQuality = false) {
  if (forceQuality) {
    GameState.G.q = settings.quality;
    GraphicsController.apply();
  }

  Cam.far = settings.viewDist;
  Cam.fov = settings.fov;
  Cam.updateProjectionMatrix();

  if (S.fog) {
    if (settings.fog) {
      S.fog.near = settings.viewDist * 0.20;
      S.fog.far = settings.viewDist * 0.86;
    } else {
      S.fog.near = 50000;
      S.fog.far = 50000;
    }
  }

  GraphicsController._wantShadow = settings.shadows;
  R.shadowMap.enabled = settings.shadows;
  sun.castShadow = settings.shadows;
  if (settings.shadows) R.shadowMap.needsUpdate = true;

  for (const c of worldRefs.cls) {
    c.visible = settings.clouds;
  }

  GameState.time.T = settings.hour;
  GameState.time.pT = settings.hour;
  skyU();
  if (!settings.shadows) {
    sun.castShadow = false;
  }
}

function syncWorldToCamera(dt) {
  const { P, time } = GameState;
  P.x = Cam.position.x;
  P.z = Cam.position.z;
  P.y = Math.max(0, getTerrainHeight(Cam.position.x, Cam.position.z));

  if (settings.clockRun && dt > 0) {
    settings.hour = (settings.hour + dt / 24) % 24;
    ui.rngHour.value = settings.hour.toFixed(2);
    ui.lblHour.textContent = formatHour(settings.hour);
  }
  time.T = settings.hour;
  time.pT = settings.hour;
  skyU();
  if (!settings.shadows) sun.castShadow = false;

  FrustumCull.update(Cam);
  updateWorld(dt);

  for (const c of worldRefs.cls) c.visible = settings.clouds;
  if (!settings.labels) {
    for (const l of worldRefs.labels) l.sprite.visible = false;
  }
  updateVehiclesVisuals(dt);
}

/* ---------- Controles de Vuelo ---------- */
const _fwd = new THREE.Vector3();
const _right = new THREE.Vector3();

function updateFlight(dt) {
  const k = camState.keys;
  let f = 0;
  let s = 0;
  let v = 0;
  if (k.has('KeyW') || k.has('ArrowUp')) f += 1;
  if (k.has('KeyS') || k.has('ArrowDown')) f -= 1;
  if (k.has('KeyD') || k.has('ArrowRight')) s += 1;
  if (k.has('KeyA') || k.has('ArrowLeft')) s -= 1;
  if (k.has('Space')) v += 1;
  if (k.has('KeyC') || k.has('KeyQ') || k.has('ControlLeft') || k.has('ControlRight')) v -= 1;

  if (!f && !s && !v) return;

  let mult = 1;
  if (k.has('ShiftLeft') || k.has('ShiftRight')) mult = 3.0;
  else if (k.has('AltLeft') || k.has('AltRight')) mult = 0.25;

  const dist = settings.speed * mult * dt;

  if (camState.topDown) {
    /* En Vista Cenital 90°: W/S mueve Norte/Sur y A/D mueve Oeste/Este limpiamente */
    const sy = Math.sin(camState.yaw), cy = Math.cos(camState.yaw);
    Cam.position.x += (-sy * f + cy * s) * dist * 1.4;
    Cam.position.z += (-cy * f - sy * s) * dist * 1.4;
    Cam.position.y += v * dist * 1.3;
  } else {
    Cam.getWorldDirection(_fwd).normalize();
    _right.crossVectors(_fwd, Cam.up).normalize();
    const lenMove = Math.hypot(f, s, v) || 1;
    const inv = 1 / lenMove;
    Cam.position.addScaledVector(_fwd, f * inv * dist);
    Cam.position.addScaledVector(_right, s * inv * dist);
    Cam.position.y += v * inv * dist;
  }

  Cam.position.x = cl(Cam.position.x, -450, 820);
  Cam.position.z = cl(Cam.position.z, -520, 860);
  const floorY = Math.max(-2, getTerrainHeight(Cam.position.x, Cam.position.z) + 0.6);
  Cam.position.y = cl(Cam.position.y, floorY, 450);
}

/* ---------- Capturas de pantalla en capturas/ ---------- */
function getCaptureDimensions() {
  const mode = ui.selRes.value;
  if (mode === '1080p') return { w: 1920, h: 1080, custom: true };
  if (mode === '4k') return { w: 3840, h: 2160, custom: true };
  const pr = R.getPixelRatio();
  return { w: Math.round(innerWidth * pr), h: Math.round(innerHeight * pr), custom: false };
}

function showToast(title, pathText, imgUrl, allowOpenBtn = true) {
  ui.toastTitle.textContent = title;
  ui.toastPath.textContent = pathText;
  if (imgUrl) {
    ui.toastImg.src = imgUrl;
    ui.toastImg.style.display = 'block';
  } else {
    ui.toastImg.style.display = 'none';
  }
  ui.toastAct.style.display = allowOpenBtn ? 'inline-block' : 'none';
  ui.toast.classList.add('show');
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => ui.toast.classList.remove('show'), 5500);
}

function triggerShutterFlash() {
  ui.flash.classList.add('on');
  requestAnimationFrame(() => {
    requestAnimationFrame(() => ui.flash.classList.remove('on'));
  });
}

function downloadFallback(dataUrl, filename) {
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

async function captureScreenshot(customFilename = null, keepBasesVisible = true) {
  if (isCapturing) return null;
  isCapturing = true;
  document.body.classList.add('capturing');

  /* Ocultar siempre los gizmos/nodos del editor durante cualquier captura */
  const prevEdVis = editor ? editor.editorRoot.visible : false;
  if (editor) editor.editorRoot.visible = false;

  const dim = getCaptureDimensions();
  const prevPR = R.getPixelRatio();
  const prevAspect = Cam.aspect;
  let dataUrl = '';

  try {
    if (dim.custom) {
      R.setPixelRatio(1);
      R.setSize(dim.w, dim.h, false);
      Cam.aspect = dim.w / dim.h;
      Cam.updateProjectionMatrix();
    }

    syncWorldToCamera(0);
    if (R.shadowMap.enabled && sun.castShadow) {
      R.shadowMap.needsUpdate = true;
    }
    R.render(S, Cam);
    dataUrl = R.domElement.toDataURL('image/png');
  } finally {
    if (dim.custom) {
      R.setPixelRatio(prevPR);
      R.setSize(innerWidth, innerHeight, false);
      Cam.aspect = prevAspect;
      Cam.updateProjectionMatrix();
    }
    if (editor) editor.editorRoot.visible = prevEdVis;
    syncWorldToCamera(0);
    R.render(S, Cam);
    document.body.classList.remove('capturing');
  }

  triggerShutterFlash();
  const filename = customFilename || `casabo_${getTimestampSlug()}_${getCurrentZoneSlug()}.png`;

  try {
    const bytes = dataUrlToUint8Array(dataUrl);
    const resp = await fetch('/api/capturas', {
      method: 'POST',
      headers: {
        'Content-Type': 'image/png',
        'X-Filename': filename
      },
      body: bytes
    });
    if (!resp.ok) throw new Error('HTTP ' + resp.status);
    const info = await resp.json();
    if (!info || !info.ok) throw new Error('Respuesta inválida');
    serverCaptureReady = true;
    updateServerBadge();
    const relPath = info.relPath || ('capturas/' + filename);
    if (!customFilename) {
      showToast('📸 Captura guardada en capturas/', relPath, dataUrl, true);
    }
    return relPath;
  } catch (err) {
    console.warn('No se pudo guardar directo en capturas/, usando descarga:', err);
    downloadFallback(dataUrl, filename);
    showToast('⚠️ Descargada por navegador', filename + ' (abrí con abrir_visor.bat para guardar en capturas/)', dataUrl, false);
    return 'capturas/' + filename;
  } finally {
    isCapturing = false;
  }
}

async function captureBaseScreenshot(baseLabel) {
  const filename = `base_${slugify(baseLabel)}_${getTimestampSlug()}.png`;
  return captureScreenshot(filename, true);
}

async function openCapturasFolder() {
  try {
    const resp = await fetch('/api/abrir-capturas', { method: 'POST' });
    if (!resp.ok) throw new Error('HTTP ' + resp.status);
  } catch (_) {
    showToast('Carpeta capturas/', 'Abrí el visor con abrir_visor.bat para abrir la carpeta automáticamente.', null, false);
  }
}

function updateServerBadge() {
  const ok = serverCaptureReady && serverOverridesReady;
  ui.srvStatus.classList.toggle('ok', ok);
  ui.srvStatus.classList.toggle('warn', !ok);
  if (ok) ui.srvStatus.textContent = '🟢 Guardado + capturas listo';
  else if (serverCaptureReady) ui.srvStatus.textContent = '⚠️ Reiniciá abrir_visor.bat (JSON)';
  else ui.srvStatus.textContent = '⚠️ Sin servidor local';
}

async function checkServerPing() {
  try {
    const res = await fetch('/api/ping', { cache: 'no-store' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const data = await res.json();
    serverCaptureReady = !!(data && data.ok && data.capturas);
    serverOverridesReady = !!(data && data.ok && data.mapOverrides);
    updateServerBadge();
  } catch (_) {
    serverCaptureReady = false;
    serverOverridesReady = false;
    updateServerBadge();
  }
}

/* ---------- Eventos UI y Entrada ---------- */
function toggleHud(force) {
  const next = force !== undefined ? !!force : !document.body.classList.contains('hud-hidden');
  document.body.classList.toggle('hud-hidden', next);
}

function setSpeed(val) {
  settings.speed = cl(Math.round(val), 5, 260);
  ui.rngSpeed.value = settings.speed;
  ui.lblSpeed.textContent = settings.speed + ' m/s';
  ui.speedPill.innerHTML = `Vel: <b>${settings.speed} m/s</b>`;
}

function bindEvents() {
  /* Mouse:
     - Modo Editor (defecto): Clic izq. edita/selecciona; Clic der. rota cámara; Medio o Shift+Der. panea
     - Modo Vuelo (Tab): Clic izq. PointerLock, arrastrar rota */
  ui.canvas.addEventListener('pointerdown', e => {
    const isEditor = editor && editor.state.mode === 'editor';
    if (isEditor && e.button === 0) {
      editor.onPointerDown(e);
      return;
    }
    if (e.button === 1 || (isEditor && e.button === 2 && e.shiftKey)) {
      e.preventDefault();
      camState.panning = true;
      camState.lastX = e.clientX;
      camState.lastY = e.clientY;
      document.body.classList.add('camera-orbit');
      return;
    }
    if (e.button !== 0 && e.button !== 2) return;
    camState.dragging = true;
    camState.dragDist = 0;
    camState.lastX = e.clientX;
    camState.lastY = e.clientY;
    camState.btn = e.button;
    if (isEditor) document.body.classList.add('camera-orbit');
  });

  ui.canvas.addEventListener('dblclick', e => {
    if (editor && editor.state.mode === 'editor') editor.onDoubleClick(e);
  });

  window.addEventListener('pointermove', e => {
    if (document.pointerLockElement === ui.canvas) {
      camState.yaw -= e.movementX * 0.0022;
      camState.pitch = cl(camState.pitch - e.movementY * 0.0022, -1.55, 1.52);
      applyCameraRotation();
      return;
    }
    if (camState.panning) {
      const dx = e.clientX - camState.lastX;
      const dy = e.clientY - camState.lastY;
      camState.lastX = e.clientX;
      camState.lastY = e.clientY;
      const panScale = Math.max(0.08, Cam.position.y * 0.0032);
      const sy = Math.sin(camState.yaw), cy = Math.cos(camState.yaw);
      Cam.position.x = cl(Cam.position.x - (cy * dx - sy * dy) * panScale, -450, 820);
      Cam.position.z = cl(Cam.position.z - (-sy * dx - cy * dy) * panScale, -520, 860);
      return;
    }
    if (camState.dragging) {
      const dx = e.clientX - camState.lastX;
      const dy = e.clientY - camState.lastY;
      camState.lastX = e.clientX;
      camState.lastY = e.clientY;
      camState.dragDist += Math.hypot(dx, dy);
      camState.yaw -= dx * 0.0032;
      if (!camState.topDown) {
        camState.pitch = cl(camState.pitch - dy * 0.0032, -1.55, 1.52);
      }
      applyCameraRotation();
      return;
    }
    if (editor && editor.state.mode === 'editor') {
      editor.onPointerMove(e);
    }
  });

  window.addEventListener('pointerup', e => {
    if (camState.panning) {
      camState.panning = false;
      document.body.classList.remove('camera-orbit');
      return;
    }
    if (camState.dragging) {
      camState.dragging = false;
      document.body.classList.remove('camera-orbit');
      const isFlight = !editor || editor.state.mode === 'flight';
      if (isFlight && e.target === ui.canvas && camState.btn === 0 && camState.dragDist < 5 && document.pointerLockElement !== ui.canvas) {
        try { ui.canvas.requestPointerLock(); } catch (_) {}
      }
      return;
    }
    if (editor && editor.state.mode === 'editor') {
      editor.onPointerUp(e);
    }
  });

  ui.canvas.addEventListener('contextmenu', e => e.preventDefault());

  document.addEventListener('pointerlockchange', () => {
    const locked = document.pointerLockElement === ui.canvas;
    document.body.classList.toggle('pointer-locked', locked);
  });

  ui.canvas.addEventListener('wheel', e => {
    e.preventDefault();
    const isEditor = editor && editor.state.mode === 'editor';
    if (camState.topDown) {
      const floorY = Math.max(4, getTerrainHeight(Cam.position.x, Cam.position.z) + 12);
      const factor = e.deltaY > 0 ? 1.16 : 0.86;
      Cam.position.y = cl(Cam.position.y * factor, floorY, 440);
      return;
    }
    if (isEditor && !e.altKey) {
      const step = Math.max(4, Math.min(36, Cam.position.y * 0.16)) * (e.deltaY < 0 ? 1 : -1);
      Cam.getWorldDirection(_fwd).normalize();
      Cam.position.addScaledVector(_fwd, step);
      Cam.position.x = cl(Cam.position.x, -450, 820);
      Cam.position.z = cl(Cam.position.z, -520, 860);
      const floorY = Math.max(-2, getTerrainHeight(Cam.position.x, Cam.position.z) + 0.6);
      Cam.position.y = cl(Cam.position.y, floorY, 450);
      return;
    }
    const factor = e.deltaY < 0 ? 1.15 : 0.87;
    setSpeed(settings.speed * factor);
  }, { passive: false });

  /* Teclado */
  window.addEventListener('keydown', e => {
    if (editor && editor.onKeyDown(e)) return;

    const activeTag = document.activeElement?.tagName;
    const isTextInput = (activeTag === 'INPUT' && document.activeElement.type !== 'checkbox' && document.activeElement.type !== 'range') || activeTag === 'TEXTAREA' || activeTag === 'SELECT';
    if (isTextInput) return;

    if (e.code === 'F2' || e.code === 'KeyP') {
      e.preventDefault();
      captureScreenshot();
      return;
    }
    if (e.code === 'KeyH') {
      e.preventDefault();
      toggleHud();
      return;
    }

    camState.keys.add(e.code);
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) {
      e.preventDefault();
    }
  });

  window.addEventListener('keyup', e => {
    camState.keys.delete(e.code);
  });

  window.addEventListener('blur', () => camState.keys.clear());
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) camState.keys.clear();
  });

  /* Botones superiores */
  ui.btnShot.onclick = () => captureScreenshot();
  ui.btnOpenDir.onclick = () => openCapturasFolder();
  ui.toastAct.onclick = () => openCapturasFolder();
  ui.btnHud.onclick = () => toggleHud(true);
  ui.btnHudRestore.onclick = () => toggleHud(false);
  ui.btnPanel.onclick = () => {
    const collapsed = ui.panel.classList.toggle('collapsed');
    ui.btnPanel.classList.toggle('active', !collapsed);
  };

  /* Controles del panel (sacar foco tras cambiar para seguir volando con WASD) */
  ui.selTp.onchange = () => {
    teleportTo(ui.selTp.value);
    ui.selTp.blur();
  };
  ui.selRes.onchange = () => ui.selRes.blur();

  ui.rngHour.oninput = () => {
    settings.hour = parseFloat(ui.rngHour.value);
    ui.lblHour.textContent = formatHour(settings.hour);
    applyVisorEnvironment(false);
  };
  document.querySelectorAll('.v-presets button[data-hour]').forEach(btn => {
    btn.onclick = () => {
      settings.hour = parseFloat(btn.dataset.hour);
      ui.rngHour.value = settings.hour;
      ui.lblHour.textContent = formatHour(settings.hour);
      applyVisorEnvironment(false);
    };
  });

  ui.chkFog.onchange = () => { settings.fog = ui.chkFog.checked; applyVisorEnvironment(false); ui.chkFog.blur(); };
  ui.chkClouds.onchange = () => { settings.clouds = ui.chkClouds.checked; applyVisorEnvironment(false); ui.chkClouds.blur(); };
  ui.chkShadows.onchange = () => { settings.shadows = ui.chkShadows.checked; applyVisorEnvironment(false); ui.chkShadows.blur(); };
  ui.chkCars.onchange = () => { settings.cars = ui.chkCars.checked; ui.chkCars.blur(); };
  ui.chkLabels.onchange = () => {
    settings.labels = ui.chkLabels.checked;
    if (settings.labels) {
      for (const l of worldRefs.labels) l.sprite.visible = true;
    } else {
      for (const l of worldRefs.labels) l.sprite.visible = false;
    }
    ui.chkLabels.blur();
  };
  ui.chkClock.onchange = () => { settings.clockRun = ui.chkClock.checked; ui.chkClock.blur(); };

  ui.rngFar.oninput = () => {
    settings.viewDist = parseInt(ui.rngFar.value, 10);
    ui.lblFar.textContent = settings.viewDist + ' m';
    applyVisorEnvironment(false);
  };
  ui.rngSpeed.oninput = () => setSpeed(parseFloat(ui.rngSpeed.value));
  ui.rngFov.oninput = () => {
    settings.fov = parseInt(ui.rngFov.value, 10);
    ui.lblFov.textContent = settings.fov + '°';
    applyVisorEnvironment(false);
  };
  ui.selQuality.onchange = () => {
    settings.quality = parseInt(ui.selQuality.value, 10);
    applyVisorEnvironment(true);
    ui.selQuality.blur();
  };

  /* Evitar que GraphicsController.apply() en resize pise nuestro far/fov/fog del visor */
  onResize(() => applyVisorEnvironment(false));
}

/* ---------- Loop Principal ---------- */
function tick(now) {
  requestAnimationFrame(tick);

  const rawMs = now - lastNow;
  lastNow = now;
  const dt = Math.min(0.05, Math.max(0.001, rawMs * 0.001));

  fpsFrames++;
  fpsAcc += rawMs;
  if (fpsAcc >= 400) {
    const fps = Math.round((fpsFrames * 1000) / fpsAcc);
    ui.fps.textContent = fps + ' FPS';
    fpsFrames = 0;
    fpsAcc = 0;
  }

  updateFlight(dt);
  syncWorldToCamera(dt);
  editor?.tickEditor();

  if (R.shadowMap.enabled && sun.castShadow && (_visorFrame++ & 1) === 0) {
    R.shadowMap.needsUpdate = true;
  }
  R.render(S, Cam);

  if ((_visorFrame & 7) === 0) {
    ui.coords.textContent = `X ${Math.round(Cam.position.x)} · Y ${Math.round(Cam.position.y)} · Z ${Math.round(Cam.position.z)}`;
    ui.zone.textContent = getCurrentZoneName();
  }
}

/* ---------- Arranque Asíncrono ---------- */
await initVisorWorld();
buildTeleportList();
editor = createVisorEditor({
  canvas: ui.canvas,
  showToast,
  setCameraLookAt,
  captureScreenshot,
  captureBaseScreenshot,
  spawnCustomVehicle,
  removeCustomVehicle,
  repositionVehicles,
  toggleTopDown,
  isTopDown: () => camState.topDown,
  onModeChange(mode) {
    if (mode === 'flight' && camState.topDown) toggleTopDown();
  }
});
bindEvents();
applyVisorEnvironment(true);
teleportTo('__panoramica');
checkServerPing();

window.__VISOR = {
  cam: Cam,
  settings,
  editor,
  capture: captureScreenshot,
  teleportTo,
  toggleTopDown
};

requestAnimationFrame(tick);
