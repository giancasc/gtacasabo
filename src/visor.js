/* ===== src/visor.js — Visor aéreo libre del mapa GTA Casabó con capturas a capturas/ ===== */
import './three-globals.js';
import {
  GameState,
  DEALERSHIP_BI, DEALERSHIP_BJ, LAMBO_X, LAMBO_Z, LAMBO_ANG,
  YKX, YKZ, YK_ANG, EVX, EVZ, SAVEIRO_X, SAVEIRO_Z, SAVEIRO_ANG,
  O, P_, cl, pick, rnd
} from './state.js';
import {
  R, S, Cam, sun, WORLD_ROOT, M, GL, hl,
  GraphicsController, FrustumCull, BlobShadows, onResize
} from './graphics.js';
import {
  initWorld, updateWorld, skyU, onSlab, getTerrainHeight, worldRefs
} from './world.js';
import { person, bx, wheel, spawnVeh, loadVehicleModels } from './entities.js';
import { wrapLowPoly, updateVehicleDetailHook, setVehicleShadowFlag } from './entities/builders.js';
import { updateVehicleLights } from './entities/vehicleLights.js';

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
  dragDist: 0,
  lastX: 0,
  lastY: 0,
  btn: 0
};

let serverCaptureReady = false;
let isCapturing = false;
let toastTimer = null;
let fpsFrames = 0;
let fpsAcc = 0;
let lastNow = performance.now();
let _visorFrame = 0;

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

/* ---------- Inicialización de Mundo y Autos Estacionados ---------- */
function initVisorWorld() {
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

  spawnVeh('moto', O + 4 * P_ - 3, O + 3 * P_ + 20, 0);
  runtime.bentley = spawnVeh('bentley', O + 4 * P_ + 3.4, O + 3 * P_ + 16, Math.PI);
  runtime.rolls = spawnVeh('rolls', O + 4 * P_ + 9.0, O + 3 * P_ + 16, Math.PI);
  runtime.saveiro = spawnVeh(
    'saveiro',
    uhp ? uhp.saveiroX : SAVEIRO_X,
    uhp ? uhp.saveiroZ : SAVEIRO_Z,
    uhp ? uhp.saveiroA : SAVEIRO_ANG
  );

  /* Autos estacionados repartidos por las calles */
  for (let n = 0; n < 16; n++) {
    const t = pick(['car', 'car', 'car', 'moto', 'truck', 'car']);
    const k = 1 + ((Math.random() * 6) | 0);
    const h = Math.random() < 0.5;
    const u = rnd(-170, 170);
    const w = O + k * P_ + pick([-3.2, 3.2]);
    const x = h ? u : w;
    const z = h ? w : u;
    if (x > 90 && z > 90) continue;
    spawnVeh(t, x, z, h ? pick([1, -1]) * Math.PI / 2 : pick([0, Math.PI]));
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
  GameState.hooks?.syncDealership?.();

  /* Superauto Eléctrico en la Mansión Privada */
  const ev = spawnVeh('electric', mp ? mp.evX : EVX, mp ? mp.evZ : EVZ, mp ? mp.evA : 0, { locked: true });
  runtime.ev = ev;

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
  for (const cfg of busRoutes) {
    const pose = sampleBusPose(cfg.route, cfg.frac, cfg.lane, cfg.fb);
    spawnVeh('bus', pose.x, pose.z, pose.a);
  }
  if (world.mapTerminalPlaya?.bays) {
    for (const bay of world.mapTerminalPlaya.bays) spawnVeh('bus', bay.x, bay.z, bay.a);
  }
  if (world.mapTerminalCerro?.bays) {
    for (const bay of world.mapTerminalCerro.bays) spawnVeh('bus', bay.x, bay.z, bay.a);
  }

  for (const w of world.vehs) placeStaticVehicle(w);
}

function placeStaticVehicle(w) {
  if (!w || !w.m) return;
  const vy = onSlab(w.x, w.z);
  const liftY = w._liftY || 0;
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
    if (!settings.cars) {
      if (w.m.visible) w.m.visible = false;
      continue;
    }
    if (w._onLift || w._liftY) {
      w.m.position.set(w.x, (w._vy != null ? w._vy : onSlab(w.x, w.z)) + (w._liftY || 0), w.z);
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
      const sx = w.type === 'bus' ? 3.0 : w.type === 'truck' ? 2.6 : w.type === 'yukon' ? 2.8 : (w.type === 'electric' || w.type === 'lambo' || w.type === 'rolls') ? 2.6 : w.type === 'saveiro' ? 2.2 : w.type === 'moto' ? 1.0 : 2.4;
      const sz = w.type === 'bus' ? 10.8 : w.type === 'truck' ? 5.6 : w.type === 'yukon' ? 5.6 : w.type === 'rolls' ? 5.4 : (w.type === 'electric' || w.type === 'lambo' || w.type === 'saveiro') ? 4.8 : w.type === 'moto' ? 2.1 : 4.6;
      BlobShadows.add(w.x, (w._vy != null ? w._vy : onSlab(w.x, w.z)) + (w._liftY || 0), w.z, sx, sz, w.a);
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
  { id: '__conce',      name: '🚙 Concesionaria Mercedes', pos: [-188, 22, -138], look: [-146, 5, -104] },
  { id: '__mansion',    name: '🏛️ Mansión Privada', pos: [242, 34, 198], look: [288, 12, 240] },
  { id: '__explanada',  name: '🌊 Explanada del Cerro', pos: [445, 34, 125], look: [501, 6, 180] }
];

const QUICK_IDS = ['__panoramica', '__fortaleza', '__playa', '__rotonda', '__conce', '__mansion'];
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
  Cam.position.set(px, py, pz);
  const dx = lx - px;
  const dy = ly - py;
  const dz = lz - pz;
  const horiz = Math.hypot(dx, dz) || 1;
  camState.yaw = Math.atan2(-dx, -dz);
  camState.pitch = cl(Math.atan2(dy, horiz), -1.52, 1.52);
  applyCameraRotation();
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

  Cam.getWorldDirection(_fwd).normalize();
  _right.crossVectors(_fwd, Cam.up).normalize();

  const lenMove = Math.hypot(f, s, v) || 1;
  const inv = 1 / lenMove;
  Cam.position.addScaledVector(_fwd, f * inv * dist);
  Cam.position.addScaledVector(_right, s * inv * dist);
  Cam.position.y += v * inv * dist;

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

async function captureScreenshot() {
  if (isCapturing) return;
  isCapturing = true;
  document.body.classList.add('capturing');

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
    syncWorldToCamera(0);
    R.render(S, Cam);
    document.body.classList.remove('capturing');
  }

  triggerShutterFlash();
  const filename = `casabo_${getTimestampSlug()}_${getCurrentZoneSlug()}.png`;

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
    updateServerBadge(true);
    showToast('📸 Captura guardada en capturas/', info.relPath || ('capturas/' + filename), dataUrl, true);
  } catch (err) {
    console.warn('No se pudo guardar directo en capturas/, usando descarga:', err);
    downloadFallback(dataUrl, filename);
    showToast('⚠️ Descargada por navegador', filename + ' (abrí con abrir_visor.bat para guardar en capturas/)', dataUrl, false);
  } finally {
    isCapturing = false;
  }
}

async function openCapturasFolder() {
  try {
    const resp = await fetch('/api/abrir-capturas', { method: 'POST' });
    if (!resp.ok) throw new Error('HTTP ' + resp.status);
  } catch (_) {
    showToast('Carpeta capturas/', 'Abrí el visor con abrir_visor.bat para abrir la carpeta automáticamente.', null, false);
  }
}

function updateServerBadge(ok) {
  ui.srvStatus.classList.toggle('ok', !!ok);
  ui.srvStatus.classList.toggle('warn', !ok);
  ui.srvStatus.textContent = ok ? '📁 capturas/ listo' : '⚠️ Sin endpoint capturas/';
}

async function checkServerPing() {
  try {
    const res = await fetch('/api/ping', { cache: 'no-store' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const data = await res.json();
    serverCaptureReady = !!(data && data.ok && data.capturas);
    updateServerBadge(serverCaptureReady);
  } catch (_) {
    serverCaptureReady = false;
    updateServerBadge(false);
  }
}

/* ---------- Eventos UI y Entrada ---------- */
function toggleHud(force) {
  const next = force !== undefined ? !!force : !document.body.classList.contains('hud-hidden');
  document.body.classList.toggle('hud-hidden', next);
  if (next && document.pointerLockElement === ui.canvas) {
    /* Mantener pointerLock si ya estaba volando */
  }
}

function setSpeed(val) {
  settings.speed = cl(Math.round(val), 5, 260);
  ui.rngSpeed.value = settings.speed;
  ui.lblSpeed.textContent = settings.speed + ' m/s';
  ui.speedPill.innerHTML = `Vel: <b>${settings.speed} m/s</b>`;
}

function bindEvents() {
  /* Mouse: clic para PointerLock, arrastrar para rotar sin lock */
  ui.canvas.addEventListener('pointerdown', e => {
    if (e.button !== 0 && e.button !== 2) return;
    camState.dragging = true;
    camState.dragDist = 0;
    camState.lastX = e.clientX;
    camState.lastY = e.clientY;
    camState.btn = e.button;
  });

  window.addEventListener('pointermove', e => {
    if (document.pointerLockElement === ui.canvas) {
      camState.yaw -= e.movementX * 0.0022;
      camState.pitch = cl(camState.pitch - e.movementY * 0.0022, -1.52, 1.52);
      applyCameraRotation();
      return;
    }
    if (!camState.dragging) return;
    const dx = e.clientX - camState.lastX;
    const dy = e.clientY - camState.lastY;
    camState.lastX = e.clientX;
    camState.lastY = e.clientY;
    camState.dragDist += Math.hypot(dx, dy);
    camState.yaw -= dx * 0.0032;
    camState.pitch = cl(camState.pitch - dy * 0.0032, -1.52, 1.52);
    applyCameraRotation();
  });

  window.addEventListener('pointerup', e => {
    if (!camState.dragging) return;
    camState.dragging = false;
    if (e.target === ui.canvas && camState.btn === 0 && camState.dragDist < 5 && document.pointerLockElement !== ui.canvas) {
      try { ui.canvas.requestPointerLock(); } catch (_) {}
    }
  });

  ui.canvas.addEventListener('contextmenu', e => e.preventDefault());

  document.addEventListener('pointerlockchange', () => {
    const locked = document.pointerLockElement === ui.canvas;
    document.body.classList.toggle('pointer-locked', locked);
  });

  ui.canvas.addEventListener('wheel', e => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.15 : 0.87;
    setSpeed(settings.speed * factor);
  }, { passive: false });

  /* Teclado */
  window.addEventListener('keydown', e => {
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
    const activeTag = document.activeElement?.tagName;
    if (activeTag === 'INPUT' && document.activeElement.type !== 'checkbox' && document.activeElement.type !== 'range') return;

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

  if (R.shadowMap.enabled && sun.castShadow && (_visorFrame++ & 1) === 0) {
    R.shadowMap.needsUpdate = true;
  }
  R.render(S, Cam);

  if ((_visorFrame & 7) === 0) {
    ui.coords.textContent = `X ${Math.round(Cam.position.x)} · Y ${Math.round(Cam.position.y)} · Z ${Math.round(Cam.position.z)}`;
    ui.zone.textContent = getCurrentZoneName();
  }
}

/* ---------- Arranque ---------- */
initVisorWorld();
buildTeleportList();
bindEvents();
applyVisorEnvironment(true);
teleportTo('__panoramica');
checkServerPing();

window.__VISOR = {
  cam: Cam,
  settings,
  capture: captureScreenshot,
  teleportTo
};

requestAnimationFrame(tick);
