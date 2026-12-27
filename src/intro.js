/* ===== src/intro.js — Cinemática de introducción: robo del Pagani en La Fortaleza con Gian hasta el garage de la Quinta en U ===== */
import {
  GameState, PAGANI_ANG, PAGANI_X, PAGANI_Z, PERSON_SCALE, SCRATCH,
  cl, es_, registerResetHandler, saveSlot
} from './state.js';
import { Cam, GraphicsController, WORLD_ROOT } from './graphics.js';
import { onSlab } from './world.js';
import {
  getVehicleContactLift, getVehicleSeatSpec, getVehicleSeatWorldPose,
  setVehicleDoor, updateVehicleWheels
} from './physics.js';
import { calcRoadRoute } from './activities.js';
import { animateHumanoid, resetHumanoidPose } from './humanoid.js';

let _person = null;
let _say = null;
let _sms = null;
let _snd = null;
let _onEnd = null;

/* Referencias activas de la escena */
let _pagani = null;
let _gian = null;
let _route = null;          /* Array de muestras suavizadas [{x,z,s,a,kappa,v}] */
let _routeTotalS = 1;
let _driveS = 0;
let _driveV = 0;
let _drivePrevV = 0;
let _driveCurDialogue = -1;
let _dialogueLockT = 0;
let _activeSubKey = '';
let _camKey = '';
let _phaseT = 0;
let _garageRequested = false;
let _parkStartX = 0;
let _parkStartZ = 0;
let _parkEndX = 0;
let _parkEndZ = 0;
let _exitStartGian = null;
let _exitEndGian = null;
let _exitStartPlayer = null;
let _exitEndPlayer = null;
let _boardStart = null;
let _gianWalkPh = 0;
let _playerWalkPh = 0;
let _honkDone = false;
let _revBurstT = 0;

const _look = { x: 0, y: 0, z: 0 };
const _seatDriver = { spec: null, x: 0, y: 0, z: 0, pitch: 0, yaw: 0, roll: 0 };
const _seatPass = { spec: null, x: 0, y: 0, z: 0, pitch: 0, yaw: 0, roll: 0 };
const _uTmp = { x: 0, z: 0 };

/* Elementos DOM de cinemática (barras letterbox, subtítulos GTA abajo y botón saltar) */
let _elRoot = null;
let _elSub = null;
let _elSkip = null;

const INTRO_CSS = `
#gta-sub .who{display:block;font-size:.72em;letter-spacing:1.1px;text-transform:uppercase;color:#f5c542;margin-bottom:2px}
#gta-sub .who.player{color:#60a5fa}
#gta-sub i{font-style:normal;opacity:0;animation:gtaWord .10s forwards}
@keyframes gtaWord{to{opacity:1}}
#gta-intro-fade{position:absolute;inset:0;background:#000;opacity:0;pointer-events:none}
#gta-intro-overlay.on #gta-intro-fade{animation:gtaFade .95s ease-out}
@keyframes gtaFade{from{opacity:1}to{opacity:0}}`;

/* Puntos clave en La Fortaleza del Cerro */
const FORT_GATE_STOP_X = PAGANI_X;        /* 124.0 — salida del portón norte */
const FORT_GATE_STOP_Z = 179.0;           /* 7m afuera del portón norte (z=186) */
const PLAYER_START_X = PAGANI_X + 3.4;    /* 127.4 — lado copiloto del Pagani */
const PLAYER_START_Z = 179.0;
const GIAN_START_X = PAGANI_X - 6.2;      /* 117.8 — patio oeste de la Fortaleza */
const GIAN_START_Z = PAGANI_Z + 3.2;      /* 200.2 */

/* Diálogos durante el manejo desde La Fortaleza hasta la Quinta en U enfrente de las Explanadas */
const DRIVE_DIALOGUES = [
  {
    at: 0.015,
    minDur: 3.9,
    who: 'Gian',
    cls: 'gian',
    html: '¡Agarrate que nos caen los milicos! ¿Viste la nave que nos acabamos de levantar de la <span class="gta-sub-gold">Fortaleza</span>?'
  },
  {
    at: 0.13,
    minDur: 3.8,
    who: 'Gian',
    cls: 'gian',
    html: 'Un <span class="gta-sub-gold">Pagani Zonda</span> negro mate, bo... ¡escuchá cómo ruge ese V10 bajando el Cerro!'
  },
  {
    at: 0.25,
    minDur: 3.4,
    who: 'Vos',
    cls: 'player',
    html: '¡Estás re loco, Gian! ¿De dónde sacaste las llaves de esto?'
  },
  {
    at: 0.36,
    minDur: 3.7,
    who: 'Gian',
    cls: 'gian',
    html: '¿Llaves? Qué llaves, wacho... dos cables abajo del volante y arrancó al toque.'
  },
  {
    at: 0.49,
    minDur: 3.8,
    who: 'Gian',
    cls: 'gian',
    html: 'Vamos a fondo por la Villa. Hay que enfriar el auto antes de que salgan a buscarlo.'
  },
  {
    at: 0.61,
    minDur: 3.4,
    who: 'Vos',
    cls: 'player',
    html: '¿Y adónde lo metemos? No lo podemos dejar tirado en cualquier esquina.'
  },
  {
    at: 0.72,
    minDur: 4.1,
    who: 'Gian',
    cls: 'gian',
    html: 'Tranqui, vamos derecho a la <span class="gta-sub-green">casa en la U</span>, enfrente de las <span class="gta-sub-blue">Explanadas</span>. Ahí tenemos garage cerrado.'
  },
  {
    at: 0.85,
    minDur: 3.9,
    who: 'Gian',
    cls: 'gian',
    html: 'Mirá las <span class="gta-sub-blue">Explanadas</span> acá al lado... ya estamos llegando. Esperá que te abro el portón del garage.'
  }
];

function angleDiff(target, cur) {
  return Math.atan2(Math.sin(target - cur), Math.cos(target - cur));
}

function uLocalToWorld(lx, lz, out = _uTmp) {
  const uhp = GameState.world && GameState.world.uHousePos;
  const ux = uhp ? uhp.x : 508;
  const uz = uhp ? uhp.z : 144;
  const rot = (uhp && uhp.rotY) || 0;
  const cs = Math.cos(rot);
  const sn = Math.sin(rot);
  out.x = ux + lx * cs - lz * sn;
  out.z = uz + lx * sn + lz * cs;
  return out;
}

function getUHouseRot() {
  const uhp = GameState.world && GameState.world.uHousePos;
  return (uhp && uhp.rotY) || 0;
}

function getUGarageGate() {
  const gates = (GameState.world && GameState.world.gates) || [];
  for (let i = 0; i < gates.length; i++) {
    if (gates[i] && gates[i].kind === 'u_garage_sectional') return gates[i];
  }
  return null;
}

function ensureIntroDOM() {
  if (_elRoot) return;
  const root = document.createElement('div');
  root.id = 'gta-intro-overlay';
  root.innerHTML =
    '<style>' + INTRO_CSS + '</style><div id="gta-intro-fade"></div>' +
    '<div class="gta-bar top"></div>' +
    '<div class="gta-bar bot"></div>' +
    '<div id="gta-sub-wrap"><div id="gta-sub"></div></div>' +
    '<button type="button" id="gta-intro-skip">[ESPACIO] Saltar intro</button>';
  document.body.appendChild(root);
  _elRoot = root;
  _elSub = root.querySelector('#gta-sub');
  _elSkip = root.querySelector('#gta-intro-skip');
  _elSkip.addEventListener('pointerdown', e => {
    e.stopPropagation();
    skipIntro();
  });
}

/* Las palabras aparecen de a una, respetando los spans de color */
function wordByWord(html) {
  let n = 0;
  return html.replace(/(<[^>]+>)|([^<\s]+)/g, (m, tag, word) =>
    tag || '<i style="animation-delay:' + (n++ * 0.065).toFixed(3) + 's">' + word + '</i>');
}

function showSubtitle(key, who, html, cls = 'gian') {
  if (_activeSubKey === key) return;
  _activeSubKey = key;
  if (!_elSub) return;
  if (!key || !html) {
    _elSub.classList.remove('on');
    _elSub.innerHTML = '';
    return;
  }
  _elSub.innerHTML =
    '<span class="who ' + cls + '">' + who + '</span>' + wordByWord(html);
  _elSub.classList.add('on');
}

/* ---------- Construcción de ruta vial suavizada con fillets y perfil de velocidad ---------- */
function appendPolyline(dst, src) {
  for (let i = 0; i < src.length; i++) {
    const p = src[i];
    if (!p) continue;
    const x = p.x != null ? p.x : p[0];
    const z = p.z != null ? p.z : p[1];
    if (!Number.isFinite(x) || !Number.isFinite(z)) continue;
    if (dst.length) {
      const prev = dst[dst.length - 1];
      if (Math.hypot(x - prev.x, z - prev.z) < 0.75) continue;
    }
    dst.push({ x, z });
  }
}

/* Redondeo cuadrático de esquinas para curvas fluidas sin quiebres bruscos */
function filletPolyline(raw) {
  if (raw.length < 3) return raw.slice();
  const out = [raw[0]];
  for (let i = 1; i < raw.length - 1; i++) {
    const a = raw[i - 1];
    const b = raw[i];
    const c = raw[i + 1];
    const vx1 = b.x - a.x, vz1 = b.z - a.z;
    const vx2 = c.x - b.x, vz2 = c.z - b.z;
    const l1 = Math.hypot(vx1, vz1);
    const l2 = Math.hypot(vx2, vz2);
    if (l1 < 0.8 || l2 < 0.8) {
      out.push(b);
      continue;
    }
    const dot = cl((vx1 * vx2 + vz1 * vz2) / (l1 * l2), -1, 1);
    const turnAng = Math.acos(dot);
    if (turnAng < 0.16) {
      out.push(b);
      continue;
    }
    const cut = Math.min(7.5, l1 * 0.40, l2 * 0.40);
    const pStart = { x: b.x - (vx1 / l1) * cut, z: b.z - (vz1 / l1) * cut };
    const pEnd = { x: b.x + (vx2 / l2) * cut, z: b.z + (vz2 / l2) * cut };
    const steps = Math.max(4, Math.min(10, Math.round(turnAng * 5)));
    for (let k = 0; k <= steps; k++) {
      const t = k / steps;
      const it = 1 - t;
      out.push({
        x: it * it * pStart.x + 2 * it * t * b.x + t * t * pEnd.x,
        z: it * it * pStart.z + 2 * it * t * b.z + t * t * pEnd.z
      });
    }
  }
  out.push(raw[raw.length - 1]);
  return out;
}

/* Remuestreo uniforme por longitud de arco + curvatura y velocidad objetivo C1 */
function buildDriveRoute() {
  const raw = [];
  const uApproach = uLocalToWorld(-21.0, -24.0, {});
  const uCorner = uLocalToWorld(-10.20, -24.0, {});
  const uApron = uLocalToWorld(-10.20, -13.2, {});

  /* Tramo 1: desde afuera del portón norte de la Fortaleza hasta Av. Villa del Cerro (216, 120) */
  const leg1 = calcRoadRoute(FORT_GATE_STOP_X, FORT_GATE_STOP_Z, 216, 120);
  /* Tramo 2: recto al Este por Villa del Cerro pasando justo frente a Las Explanadas hasta la Calle en U */
  const leg2 = calcRoadRoute(216, 120, uApproach.x, uApproach.z);

  appendPolyline(raw, [{ x: FORT_GATE_STOP_X, z: FORT_GATE_STOP_Z }]);
  appendPolyline(raw, leg1);
  appendPolyline(raw, leg2);
  appendPolyline(raw, [uApproach, uCorner, uApron]);

  const smooth = filletPolyline(raw);

  /* Remuestrear cada ~1.5 m */
  const samples = [];
  let accS = 0;
  samples.push({ x: smooth[0].x, z: smooth[0].z, s: 0, a: PAGANI_ANG, kappa: 0, v: 18 });
  const STEP = 1.5;
  for (let i = 1; i < smooth.length; i++) {
    const p0 = smooth[i - 1];
    const p1 = smooth[i];
    const segLen = Math.hypot(p1.x - p0.x, p1.z - p0.z);
    if (segLen < 0.05) continue;
    const n = Math.max(1, Math.round(segLen / STEP));
    for (let k = 1; k <= n; k++) {
      const u = k / n;
      const x = p0.x + (p1.x - p0.x) * u;
      const z = p0.z + (p1.z - p0.z) * u;
      const prev = samples[samples.length - 1];
      const ds = Math.hypot(x - prev.x, z - prev.z);
      if (ds < 0.05) continue;
      accS += ds;
      samples.push({ x, z, s: accS, a: 0, kappa: 0, v: 26 });
    }
  }

  const len = samples.length;
  for (let i = 0; i < len; i++) {
    const prev = samples[Math.max(0, i - 1)];
    const next = samples[Math.min(len - 1, i + 1)];
    samples[i].a = Math.atan2(next.x - prev.x, next.z - prev.z);
  }
  /* Alinear exactamente la orientación final mirando de frente al portón del garage */
  const finalYaw = getUHouseRot();
  if (len >= 2) {
    samples[len - 1].a = finalYaw;
    samples[len - 2].a = finalYaw;
  }

  /* Curvatura firmada y límite de velocidad en curvas */
  for (let i = 0; i < len; i++) {
    const i0 = Math.max(0, i - 2);
    const i1 = Math.min(len - 1, i + 2);
    const ds = Math.max(0.5, samples[i1].s - samples[i0].s);
    const da = angleDiff(samples[i1].a, samples[i0].a);
    const kappa = da / ds;
    samples[i].kappa = kappa;
    const rem = accS - samples[i].s;
    let vLim = cl(Math.sqrt(11.5 / Math.max(0.008, Math.abs(kappa))), 8.5, 29.0);
    /* Tramo final frente a la casa en la U y giro a la entrada: más calmo y prolijo */
    if (rem < 34) vLim = Math.min(vLim, 10.5);
    if (rem < 16) vLim = Math.min(vLim, 6.2);
    samples[i].v = vLim;
  }
  samples[0].v = 4.0;
  samples[len - 1].v = 0.0;

  /* Pasada adelante (aceleración máxima) */
  for (let i = 1; i < len; i++) {
    const ds = samples[i].s - samples[i - 1].s;
    const vMax = Math.sqrt(samples[i - 1].v * samples[i - 1].v + 2 * 12.5 * ds);
    if (samples[i].v > vMax) samples[i].v = vMax;
  }
  /* Pasada atrás (frenado progresivo antes de cada curva y de la entrada) */
  for (let i = len - 2; i >= 0; i--) {
    const ds = samples[i + 1].s - samples[i].s;
    const vMax = Math.sqrt(samples[i + 1].v * samples[i + 1].v + 2 * 11.5 * ds);
    if (samples[i].v > vMax) samples[i].v = vMax;
  }

  _route = samples;
  _routeTotalS = Math.max(1, accS);
}

function sampleRouteAt(s) {
  const arr = _route;
  const n = arr.length;
  if (s <= 0) return arr[0];
  if (s >= _routeTotalS) return arr[n - 1];
  let lo = 0, hi = n - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (arr[mid].s <= s) lo = mid;
    else hi = mid;
  }
  const a = arr[lo];
  const b = arr[hi];
  const span = Math.max(1e-4, b.s - a.s);
  const u = cl((s - a.s) / span, 0, 1);
  return {
    x: a.x + (b.x - a.x) * u,
    z: a.z + (b.z - a.z) * u,
    s,
    a: a.a + angleDiff(b.a, a.a) * u,
    kappa: a.kappa + (b.kappa - a.kappa) * u,
    v: a.v + (b.v - a.v) * u
  };
}

/* ---------- Sincronización visual realista del Pagani (terreno, pendiente, suspensión y ruedas) ---------- */
function syncPaganiTransform(v, x, z, yaw, speed, steerTarget, longAccel, latAccel, dt) {
  if (!v || !v.m) return;
  v.x = x;
  v.z = z;
  v.a = yaw;
  v.v = speed;
  v.vx = Math.sin(yaw) * speed;
  v.vz = Math.cos(yaw) * speed;
  v.airborne = false;

  const steerK = 1 - Math.exp(-8 * dt);
  v.steerAngle = (v.steerAngle || 0) + (cl(steerTarget, -0.58, 0.58) - (v.steerAngle || 0)) * steerK;

  const targetRoll = cl(latAccel * 0.0068, -0.11, 0.11);
  const targetPitch = cl(-longAccel * 0.0020, -0.055, 0.065);
  const suspK = 1 - Math.exp(-10 * dt);
  v.roll = (v.roll || 0) + (targetRoll - (v.roll || 0)) * suspK;
  v.pitch = (v.pitch || 0) + (targetPitch - (v.pitch || 0)) * suspK;

  const vy = onSlab(x, z);
  v.y = vy;
  v._vy = vy;

  const halfL = 1.45, halfW = 0.90;
  const sf = Math.sin(yaw), cf = Math.cos(yaw);
  const yF = onSlab(x + sf * halfL, z + cf * halfL, vy);
  const yB = onSlab(x - sf * halfL, z - cf * halfL, vy);
  const yR = onSlab(x + cf * halfW, z - sf * halfW, vy);
  const yL = onSlab(x - cf * halfW, z + sf * halfW, vy);
  const tgtSlopeP = cl(-Math.atan2(yF - yB, 2 * halfL), -0.38, 0.38);
  const tgtSlopeR = cl(Math.atan2(yR - yL, 2 * halfW), -0.28, 0.28);
  const slK = 1 - Math.exp(-12 * dt);
  v._slopeP = (v._slopeP || 0) + (tgtSlopeP - (v._slopeP || 0)) * slK;
  v._slopeR = (v._slopeR || 0) + (tgtSlopeR - (v._slopeR || 0)) * slK;

  const effPitch = (v.pitch || 0) + (v._slopeP || 0);
  const effRoll = (v.roll || 0) + (v._slopeR || 0);
  const contactLift = getVehicleContactLift(v, v.roll || 0, v.pitch || 0);

  v.m.visible = true;
  v.m.position.set(x, vy + contactLift, z);
  v.m.rotation.order = 'YXZ';
  v.m.rotation.set(effPitch, yaw, effRoll);
  v._placed = false;

  updateVehicleWheels(v, dt, true, false);
}

function getDoorWorld(v, side) {
  const spec = getVehicleSeatSpec(v);
  const dLx = side === 'fr' ? -Math.abs(spec.doorLx) : Math.abs(spec.doorLx);
  const dLz = spec.doorLz;
  const cs = Math.cos(v.a);
  const sn = Math.sin(v.a);
  return {
    x: v.x + cs * dLx + sn * dLz,
    z: v.z - sn * dLx + cs * dLz
  };
}

function seatCharacterInPagani(mesh, v, isDriver, steer, dt, lookAtPartner = 0) {
  if (!mesh || !v) return null;
  const spec = getVehicleSeatSpec(v);
  const lx = isDriver ? Math.abs(spec.lx) : -Math.abs(spec.lx);
  const pose = getVehicleSeatWorldPose(v, lx, spec.lz, isDriver ? _seatDriver : _seatPass, 0);
  mesh.visible = true;
  mesh.position.set(pose.x, pose.y, pose.z);
  mesh.rotation.order = 'YXZ';
  mesh.rotation.set(pose.pitch, pose.yaw, pose.roll);
  mesh.scale.setScalar(pose.spec.baseScale * PERSON_SCALE);
  animateHumanoid(mesh, 'sit_car', { steer: isDriver ? steer : 0, sport: false }, dt);
  if (lookAtPartner && mesh.rig && mesh.rig.bones && mesh.rig.bones.head) {
    mesh.rig.bones.head.rotation.y += lookAtPartner;
  }
  return pose;
}

function setGroundPose(mesh, x, z, yaw, scaleMult = 1) {
  if (!mesh) return;
  const y = onSlab(x, z);
  mesh.visible = true;
  mesh.position.set(x, y, z);
  mesh.rotation.order = 'YXZ';
  mesh.rotation.set(0, yaw, 0);
  mesh.scale.setScalar(PERSON_SCALE * scaleMult);
}

/* Mueve la Saveiro al cordón frente a la casa para que el driveway del garage quede despejado */
function clearDrivewaySaveiro() {
  const sav = GameState.runtime && GameState.runtime.saveiro;
  if (!sav || !sav.m) return;
  const curb = uLocalToWorld(6.2, -20.2, {});
  const yaw = getUHouseRot() - Math.PI * 0.5;
  sav.x = curb.x;
  sav.z = curb.z;
  sav.a = yaw;
  sav.v = 0;
  sav.vx = 0;
  sav.vz = 0;
  sav.roll = 0;
  sav.pitch = 0;
  sav.yawVel = 0;
  const sy = onSlab(curb.x, curb.z);
  sav.y = sy;
  sav._vy = sy;
  sav.m.position.set(curb.x, sy, curb.z);
  sav.m.rotation.set(0, yaw, 0);
  sav._placed = false;
}

function setCamSmooth(key, tx, ty, tz, lx, ly, lz, dt, damp = 6.0, fov = 62) {
  const cut = key !== _camKey;
  _camKey = key;
  const minY = onSlab(tx, tz) + 0.55;
  const safeTy = Math.max(ty, minY);
  const k = cut ? 1 : (1 - Math.exp(-damp * dt));
  SCRATCH.camTarget.set(tx, safeTy, tz);
  Cam.position.lerp(SCRATCH.camTarget, k);
  if (cut) {
    _look.x = lx;
    _look.y = ly;
    _look.z = lz;
  } else {
    _look.x += (lx - _look.x) * k;
    _look.y += (ly - _look.y) * k;
    _look.z += (lz - _look.z) * k;
  }
  SCRATCH.lk.set(_look.x, _look.y, _look.z);
  Cam.lookAt(SCRATCH.lk);
  if (Math.abs(Cam.fov - fov) > 0.05) {
    Cam.fov += (fov - Cam.fov) * (cut ? 1 : (1 - Math.exp(-5 * dt)));
    Cam.updateProjectionMatrix();
  }
}

function cleanupIntroFlags() {
  const { P } = GameState;
  P._introSeated = false;
  if (_pagani) {
    _pagani._introControlled = false;
    _pagani._introEngineOn = false;
    _pagani._introRev = 0;
    _pagani._introThr = 0;
    _pagani._introEngVol = 0;
    _pagani._npcCallerActive = false;
  }
  if (_gian) {
    _gian._introControlled = false;
    _gian._introSeated = false;
  }
  if (_elRoot) _elRoot.classList.remove('on');
  showSubtitle('', '', '');
  if (Math.abs(Cam.fov - 62) > 0.1) {
    Cam.fov = 62;
    Cam.updateProjectionMatrix();
  }
}

export function initIntro(deps) {
  _person = deps.person || null;
  _say = deps.say || null;
  _sms = deps.sms || null;
  _snd = deps.snd || null;
  _onEnd = deps.onEnd || null;
  ensureIntroDOM();
  registerResetHandler(() => {
    cleanupIntroFlags();
    GameState.intro.active = 0;
    GameState.intro.phase = 'idle';
    GameState.intro.t = 0;
    GameState.intro.skipReq = 0;
  });
}

export function startNewGameIntro() {
  const { G, P, intro, input, runtime } = GameState;
  ensureIntroDOM();

  /* Asegurar exterior (sin quedar en ningún interior) */
  if (G.inside >= 0 && GameState.hooks?.exitNow) {
    GameState.hooks.exitNow();
  }
  G.inside = -1;
  P.veh = null;
  P.enteringVeh = null;
  P.passenger = null;
  P._introSeated = false;

  _pagani = runtime.pagani;
  _gian = runtime.gianNpc;

  if (!_pagani || !_gian || !_pagani.m || !_gian.m) {
    /* Fallback seguro si por algún motivo faltara el Pagani o Gian */
    intro.active = 0;
    intro.phase = 'idle';
    return;
  }

  /* Despejar el driveway de la Quinta en U (mover la Saveiro al cordón) y cerrar el portón del garage */
  clearDrivewaySaveiro();
  GameState.hooks?.setUGarageOpen?.(false, false, true);

  /* Asegurar Gian y jugador en WORLD_ROOT */
  if (_gian.m.parent !== WORLD_ROOT) WORLD_ROOT.add(_gian.m);
  if (_gian.lb && _gian.lb.parent !== WORLD_ROOT) WORLD_ROOT.add(_gian.lb);
  _gian._inInterior = -1;
  _gian._call = null;
  _gian.dn = 0;
  _gian._introControlled = true;
  _gian._introSeated = false;
  if (_gian.lb) _gian.lb.visible = false;
  resetHumanoidPose(_gian.m);

  /* Posicionar el Pagani en el patio de la Fortaleza */
  _pagani._introControlled = true;
  _pagani._introEngineOn = false;
  _pagani._introRev = 0;
  _pagani._introThr = 0;
  _pagani._introEngVol = 0.34;
  _pagani._npcCallerActive = false;
  _pagani.destroyed = false;
  setVehicleDoor(_pagani, 'both', false, false);
  syncPaganiTransform(_pagani, PAGANI_X, PAGANI_Z, PAGANI_ANG, 0, 0, 0, 0, 0.016);

  /* Posicionar a Gian corriendo hacia el Pagani dentro de la Fortaleza */
  _gian.x = GIAN_START_X;
  _gian.z = GIAN_START_Z;
  const gianStartYaw = Math.atan2(PAGANI_X - GIAN_START_X, PAGANI_Z - GIAN_START_Z);
  setGroundPose(_gian.m, GIAN_START_X, GIAN_START_Z, gianStartYaw, 1);

  /* Posicionar al jugador cerca de la Fortaleza (afuera del portón Norte) */
  P.x = PLAYER_START_X;
  P.z = PLAYER_START_Z;
  P.y = onSlab(PLAYER_START_X, PLAYER_START_Z);
  P.vy = 0;
  P.a = Math.atan2(PAGANI_X - PLAYER_START_X, PAGANI_Z - PLAYER_START_Z);
  if (runtime.pm) {
    resetHumanoidPose(runtime.pm);
    setGroundPose(runtime.pm, P.x, P.z, P.a, 1);
  }

  /* Construir ruta vial real Fortaleza -> Villa del Cerro -> Explanadas -> Quinta en U */
  buildDriveRoute();

  /* Reiniciar estado interno de la cinemática */
  _driveS = 0;
  _driveV = 0;
  _drivePrevV = 0;
  _driveCurDialogue = -1;
  _dialogueLockT = 0;
  _activeSubKey = '';
  _camKey = '';
  _phaseT = 0;
  _garageRequested = false;
  _gianWalkPh = 0;
  _playerWalkPh = 0;
  _honkDone = false;
  _revBurstT = 0;
  _boardStart = null;

  input.camYaw = P.a;
  input.camPitch = 0;
  input.aiming = 0;
  input.firing = 0;

  if (_elSkip) {
    _elSkip.textContent = document.body.classList.contains('is-touch')
      ? 'Saltar intro ▸▸'
      : '[ESPACIO] Saltar intro';
  }

  intro.active = 1;
  intro.phase = 'steal_run';
  intro.t = 0;
  intro.skipReq = 0;

  if (_elRoot) _elRoot.classList.add('on');
  showSubtitle('', '', '');
  GraphicsController.markDirty();
}

export function skipIntro() {
  const { intro } = GameState;
  if (!intro.active) return;
  intro.skipReq = 1;
}

export function finishIntro() {
  const { G, P, intro, input, runtime } = GameState;
  if (!intro.active) return;

  /* Posición final garantizada: Pagani estacionado adentro del garage abierto de la Quinta en U */
  clearDrivewaySaveiro();
  GameState.hooks?.setUGarageOpen?.(true, false, true);

  const uRot = getUHouseRot();
  const parkPos = uLocalToWorld(-10.20, -0.80, {});

  if (_pagani && _pagani.m) {
    setVehicleDoor(_pagani, 'both', false, false);
    syncPaganiTransform(_pagani, parkPos.x, parkPos.z, uRot, 0, 0, 0, 0, 0.016);
    _pagani.v = 0;
    _pagani.vx = 0;
    _pagani.vz = 0;
    _pagani.steerAngle = 0;
    _pagani.roll = 0;
    _pagani.pitch = 0;
  }

  /* Jugador parado al costado oeste del Pagani (dentro del garage abierto, listo para moverse) */
  const pFinal = uLocalToWorld(-11.85, -2.40, {});
  P.x = pFinal.x;
  P.z = pFinal.z;
  P.y = onSlab(pFinal.x, pFinal.z);
  P.vy = 0;
  P.a = uRot + Math.PI; /* mirando hacia afuera del garage y las Explanadas */
  if (runtime.pm) {
    resetHumanoidPose(runtime.pm);
    setGroundPose(runtime.pm, P.x, P.z, P.a, 1);
  }

  /* Gian parado al costado este del Pagani */
  if (_gian && _gian.m) {
    const gFinal = uLocalToWorld(-8.45, -1.10, {});
    _gian.x = gFinal.x;
    _gian.z = gFinal.z;
    _gian.hx = gFinal.x;
    _gian.hz = gFinal.z;
    _gian._inInterior = -1;
    _gian.face = Math.atan2(P.x - gFinal.x, P.z - gFinal.z);
    _gian.pauseT = 4.0;
    resetHumanoidPose(_gian.m);
    setGroundPose(_gian.m, gFinal.x, gFinal.z, _gian.face, 1);
  }

  cleanupIntroFlags();
  intro.active = 0;
  intro.phase = 'idle';
  intro.t = 0;
  intro.skipReq = 0;

  input.camYaw = P.a;
  input.camPitch = 0;

  if (G.slot != null) {
    saveSlot(G.slot);
  }

  if (_say) {
    _say('🏎️ El Pagani quedó guardado en el garage de la casa en la U');
  }
  if (_sms) {
    _sms(
      'Gian',
      'Che wacho, el Pagani quedó guardado acá en el garage de la casa en la U (enfrente de las Explanadas). Si precisás que caiga, llamame del celu.'
    );
  }
  if (_onEnd) _onEnd();
}

function setPhase(next) {
  GameState.intro.phase = next;
  _phaseT = 0;
}

export function updateIntro(dt) {
  const { intro, P, runtime } = GameState;
  if (!intro.active) return;

  if (intro.skipReq) {
    finishIntro();
    return;
  }

  const pm = runtime.pm;
  const v = _pagani;
  const g = _gian;
  if (!pm || !v || !g) {
    finishIntro();
    return;
  }

  intro.t += dt;
  _phaseT += dt;
  if (_dialogueLockT > 0) _dialogueLockT = Math.max(0, _dialogueLockT - dt);
  if (_revBurstT > 0) _revBurstT = Math.max(0, _revBurstT - dt);

  const phase = intro.phase;

  /* =====================================================================
     FASE 1: Gian corre dentro de la Fortaleza hacia el Pagani Zonda
     ===================================================================== */
  if (phase === 'steal_run') {
    const doorFl = getDoorWorld(v, 'fl');
    const dur = 1.35;
    const u = cl(_phaseT / dur, 0, 1);
    const k = es_(u);

    const gx = GIAN_START_X + (doorFl.x - GIAN_START_X) * k;
    const gz = GIAN_START_Z + (doorFl.z - GIAN_START_Z) * k;
    const gyaw = Math.atan2(doorFl.x - GIAN_START_X, doorFl.z - GIAN_START_Z);
    g.x = gx;
    g.z = gz;
    _gianWalkPh += dt * 10.5;
    setGroundPose(g.m, gx, gz, gyaw, 1);
    animateHumanoid(g.m, 'run', { ph: _gianWalkPh, speed: 5.5, lockArmR: false }, dt);

    setGroundPose(pm, P.x, P.z, P.a, 1);
    animateHumanoid(pm, 'idle', { t: intro.t }, dt);
    syncPaganiTransform(v, PAGANI_X, PAGANI_Z, PAGANI_ANG, 0, 0, 0, 0, dt);

    /* Plano amplio desde afuera del portón viendo la Fortaleza, al jugador y a Gian corriendo al Pagani */
    const fortY = onSlab(PAGANI_X, PAGANI_Z);
    setCamSmooth(
      'steal_run',
      PAGANI_X + 7.2 - u * 1.4,
      fortY + 3.2 - u * 0.4,
      174.2 + u * 2.2,
      PAGANI_X - 1.5 + u * 1.5,
      fortY + 1.15,
      PAGANI_Z - 1.0,
      dt,
      4.5,
      58
    );

    if (u >= 1) {
      setVehicleDoor(v, 'fl', true, true);
      _boardStart = { x: gx, y: onSlab(gx, gz), z: gz, a: gyaw };
      setPhase('steal_board');
    }
    return;
  }

  /* =====================================================================
     FASE 2: Gian abre la puerta del Pagani, se mete y lo prende al corte
     ===================================================================== */
  if (phase === 'steal_board') {
    setGroundPose(pm, P.x, P.z, P.a, 1);
    animateHumanoid(pm, 'idle', { t: intro.t }, dt);
    syncPaganiTransform(v, PAGANI_X, PAGANI_Z, PAGANI_ANG, 0, 0, 0, 0, dt);

    const spec = getVehicleSeatSpec(v);
    const driverPose = getVehicleSeatWorldPose(v, Math.abs(spec.lx), spec.lz, _seatDriver, 0);

    if (_phaseT < 0.36) {
      const faceA = Math.atan2(v.x - _boardStart.x, v.z - _boardStart.z);
      setGroundPose(g.m, _boardStart.x, _boardStart.z, faceA, 1);
      animateHumanoid(g.m, 'clip', { clip: 'DoorOpenL', t: _phaseT }, dt);
    } else if (_phaseT < 0.86) {
      const u = cl((_phaseT - 0.36) / 0.50, 0, 1);
      const k = es_(u);
      const px = _boardStart.x + (driverPose.x - _boardStart.x) * k;
      const py = _boardStart.y + (driverPose.y - _boardStart.y) * k;
      const pz = _boardStart.z + (driverPose.z - _boardStart.z) * k;
      const pa = _boardStart.a + angleDiff(driverPose.yaw, _boardStart.a) * k;
      g.x = px;
      g.z = pz;
      g.m.position.set(px, py, pz);
      g.m.rotation.order = 'YXZ';
      g.m.rotation.set(driverPose.pitch * k, pa, driverPose.roll * k);
      g.m.scale.setScalar((1 + (spec.baseScale - 1) * k) * PERSON_SCALE);
      animateHumanoid(g.m, 'clip', { clip: 'CarEnterL', t: u * 0.43 }, dt);
    } else {
      if (!g._introSeated) {
        g._introSeated = true;
        setVehicleDoor(v, 'fl', false, true);
        v._introEngineOn = true;
        v._npcCallerActive = true;
        v._introRev = 22;
        v._introThr = 0.95;
        v._introEngVol = 0.40;
        GameState.hooks?.onBackfire?.(6, 0);
      }
      seatCharacterInPagani(g.m, v, true, 0, dt);
    }

    const py = onSlab(PAGANI_X, PAGANI_Z);
    setCamSmooth(
      'steal_board',
      PAGANI_X - 4.4,
      py + 1.55,
      PAGANI_Z - 3.6,
      PAGANI_X - 0.2,
      py + 0.95,
      PAGANI_Z,
      dt,
      6.0,
      54
    );

    if (_phaseT >= 1.45) {
      setPhase('fort_exit');
    }
    return;
  }

  /* =====================================================================
     FASE 3: El Pagani sale arando por el portón de la Fortaleza y clava frenos al lado tuyo
     ===================================================================== */
  if (phase === 'fort_exit') {
    const dur = 2.15;
    const u = cl(_phaseT / dur, 0, 1);
    /* Acelera fuerte saliendo del portón y frena seco al lado del jugador */
    const easePos = u < 0.65
      ? Math.pow(u / 0.65, 1.55) * 0.72
      : 0.72 + (1 - Math.pow(1 - (u - 0.65) / 0.35, 2.2)) * 0.28;
    const curZ = PAGANI_Z + (FORT_GATE_STOP_Z - PAGANI_Z) * easePos;
    const approxSpd = u < 0.65
      ? (14.5 * Math.pow(u / 0.65, 0.55))
      : (14.5 * Math.pow(1 - (u - 0.65) / 0.35, 1.2));
    const longAcc = u < 0.65 ? 11.0 : -16.0;

    v._introRev = u < 0.55 ? 12 : 0;
    v._introThr = u < 0.60 ? 0.95 : 0.05;
    v._introEngVol = 0.40;

    if (u > 0.72 && !_honkDone) {
      _honkDone = true;
      GameState.hooks?.onHorn?.();
      GameState.hooks?.onBackfire?.(4, 0);
    }

    syncPaganiTransform(v, FORT_GATE_STOP_X, curZ, PAGANI_ANG, approxSpd, u > 0.78 ? -0.14 : 0, longAcc, 0, dt);
    seatCharacterInPagani(g.m, v, true, u > 0.78 ? -0.14 : 0, dt);

    /* El jugador gira la cabeza / cuerpo siguiendo al Pagani que sale del portón */
    const lookCarA = Math.atan2(v.x - P.x, v.z - P.z);
    P.a += angleDiff(lookCarA, P.a) * (1 - Math.exp(-8 * dt));
    setGroundPose(pm, P.x, P.z, P.a, 1);
    animateHumanoid(pm, 'idle', { t: intro.t }, dt);

    const carY = onSlab(v.x, v.z);
    setCamSmooth(
      'fort_exit',
      FORT_GATE_STOP_X + 5.6,
      carY + 1.38,
      FORT_GATE_STOP_Z - 5.2,
      v.x + 0.5,
      carY + 0.85,
      v.z,
      dt,
      6.5,
      58
    );

    if (u >= 1) {
      syncPaganiTransform(v, FORT_GATE_STOP_X, FORT_GATE_STOP_Z, PAGANI_ANG, 0, 0, 0, 0, dt);
      setVehicleDoor(v, 'fr', true, true);
      v._introRev = 3.5;
      v._introThr = 0.14;
      setPhase('call_player');
    }
    return;
  }

  /* =====================================================================
     FASE 4: Gian abre la puerta del copiloto y te grita "¡Dale wacho, subite rápido!"
     ===================================================================== */
  if (phase === 'call_player') {
    syncPaganiTransform(v, FORT_GATE_STOP_X, FORT_GATE_STOP_Z, PAGANI_ANG, 0, 0, 0, 0, dt);
    /* Gian gira la cabeza hacia el acompañante */
    seatCharacterInPagani(g.m, v, true, 0, dt, -0.52);

    const faceCar = Math.atan2(v.x - P.x, v.z - P.z);
    P.a += angleDiff(faceCar, P.a) * (1 - Math.exp(-10 * dt));
    setGroundPose(pm, P.x, P.z, P.a, 1);
    animateHumanoid(pm, 'idle', { t: intro.t }, dt);

    showSubtitle('call_player', 'Gian', '¡Dale wacho, subite rápido!', 'gian');

    const carY = onSlab(v.x, v.z);
    /* Plano cerrado por delante del capot/parabrisas encuadrando a Gian y al jugador con la Fortaleza atrás */
    setCamSmooth(
      'call_player',
      FORT_GATE_STOP_X + 3.2 - _phaseT * 0.18,
      carY + 1.36,
      FORT_GATE_STOP_Z - 3.6,
      FORT_GATE_STOP_X + 0.55,
      carY + 0.92,
      FORT_GATE_STOP_Z + 0.1,
      dt,
      5.5,
      50
    );

    if (_phaseT >= 2.35) {
      const doorFr = getDoorWorld(v, 'fr');
      _boardStart = {
        x: P.x,
        y: onSlab(P.x, P.z),
        z: P.z,
        a: P.a,
        doorX: doorFr.x,
        doorZ: doorFr.z
      };
      setPhase('player_board');
    }
    return;
  }

  /* =====================================================================
     FASE 5: El jugador trota a la puerta abierta, se sube al Pagani y salen arando
     ===================================================================== */
  if (phase === 'player_board') {
    syncPaganiTransform(v, FORT_GATE_STOP_X, FORT_GATE_STOP_Z, PAGANI_ANG, 0, 0, 0, 0, dt);
    seatCharacterInPagani(g.m, v, true, 0, dt, _phaseT < 0.7 ? -0.45 : 0);

    const spec = getVehicleSeatSpec(v);
    const passPose = getVehicleSeatWorldPose(v, -Math.abs(spec.lx), spec.lz, _seatPass, 0);

    if (_phaseT < 0.62) {
      const u = cl(_phaseT / 0.62, 0, 1);
      const k = es_(u);
      P.x = _boardStart.x + (_boardStart.doorX - _boardStart.x) * k;
      P.z = _boardStart.z + (_boardStart.doorZ - _boardStart.z) * k;
      P.y = onSlab(P.x, P.z);
      P.a = Math.atan2(_boardStart.doorX - _boardStart.x, _boardStart.doorZ - _boardStart.z);
      _playerWalkPh += dt * 9.5;
      setGroundPose(pm, P.x, P.z, P.a, 1);
      animateHumanoid(pm, 'run', { ph: _playerWalkPh, speed: 4.5, lockArmR: false }, dt);
    } else if (_phaseT < 1.12) {
      const u = cl((_phaseT - 0.62) / 0.50, 0, 1);
      const k = es_(u);
      const startY = onSlab(_boardStart.doorX, _boardStart.doorZ);
      const px = _boardStart.doorX + (passPose.x - _boardStart.doorX) * k;
      const py = startY + (passPose.y - startY) * k;
      const pz = _boardStart.doorZ + (passPose.z - _boardStart.doorZ) * k;
      const pa = P.a + angleDiff(passPose.yaw, P.a) * k;
      P.x = px;
      P.y = py;
      P.z = pz;
      pm.position.set(px, py, pz);
      pm.rotation.order = 'YXZ';
      pm.rotation.set(passPose.pitch * k, pa, passPose.roll * k);
      pm.scale.setScalar((1 + (spec.baseScale - 1) * k) * PERSON_SCALE);
      animateHumanoid(pm, 'clip', { clip: 'CarEnterR', t: u * 0.43 }, dt);
    } else {
      if (!P._introSeated) {
        P._introSeated = true;
        setVehicleDoor(v, 'fr', false, true);
        v._introRev = 18;
        v._introThr = 0.95;
        GameState.hooks?.onBackfire?.(2, 0);
      }
      seatCharacterInPagani(pm, v, false, 0, dt);
      P.x = v.x;
      P.y = v.y;
      P.z = v.z;
    }

    const carY = onSlab(v.x, v.z);
    setCamSmooth(
      'player_board',
      FORT_GATE_STOP_X + 4.0,
      carY + 1.55,
      FORT_GATE_STOP_Z + 2.8,
      FORT_GATE_STOP_X + 0.3,
      carY + 0.88,
      FORT_GATE_STOP_Z - 0.2,
      dt,
      6.0,
      56
    );

    if (_phaseT >= 1.55) {
      _driveS = 0;
      _driveV = 6.0;
      _drivePrevV = 6.0;
      _driveCurDialogue = -1;
      _dialogueLockT = 0;
      showSubtitle('', '', '');
      setPhase('drive');
    }
    return;
  }

  /* =====================================================================
     FASE 6: Gian maneja el Pagani desde La Fortaleza hasta la Quinta en U
     ===================================================================== */
  if (phase === 'drive') {
    const sampleNow = sampleRouteAt(_driveS);
    const targetV = Math.max(sampleNow.v, _driveS < _routeTotalS - 8 ? 5.5 : 1.4);
    const accelK = targetV > _driveV ? 3.2 : 4.2;
    _drivePrevV = _driveV;
    _driveV += (targetV - _driveV) * (1 - Math.exp(-accelK * dt));
    _driveS = Math.min(_routeTotalS, _driveS + _driveV * dt);

    const sample = sampleRouteAt(_driveS);
    const progress = cl(_driveS / _routeTotalS, 0, 1);
    const longAccel = (_driveV - _drivePrevV) / Math.max(dt, 1e-4);
    const latAccel = _driveV * _driveV * sample.kappa;
    const steerTarget = Math.atan(2.73 * sample.kappa);

    /* Motor V10 + pops ocasionales al frenar fuerte para curvas */
    v._introEngineOn = true;
    v._npcCallerActive = true;
    v._introRev = 0;
    v._introThr = cl(longAccel > 0.4 ? 0.92 : (longAccel < -2.5 ? 0.08 : 0.52), 0.05, 1);
    v._introEngVol = 0.36;
    if (longAccel < -5.5 && _driveV > 14 && _revBurstT <= 0) {
      _revBurstT = 2.4;
      GameState.hooks?.onBackfire?.(2.5, 0);
    }

    syncPaganiTransform(v, sample.x, sample.z, sample.a, _driveV, steerTarget, longAccel, latAccel, dt);

    /* Sentar a Gian (conductor) y jugador (copiloto) dentro del Pagani */
    const talkingGian = _driveCurDialogue >= 0 && DRIVE_DIALOGUES[_driveCurDialogue]?.who === 'Gian' && _dialogueLockT > 0.3;
    const talkingPlayer = _driveCurDialogue >= 0 && DRIVE_DIALOGUES[_driveCurDialogue]?.who === 'Vos' && _dialogueLockT > 0.3;
    seatCharacterInPagani(g.m, v, true, v.steerAngle || 0, dt, talkingGian ? -0.18 * Math.sin(intro.t * 2.4) : 0);
    seatCharacterInPagani(pm, v, false, 0, dt, talkingPlayer ? 0.24 : 0.14);

    /* Mantener P.x/y/z en el auto para culling, sombras, faroles y audio */
    P.x = v.x;
    P.y = v.y;
    P.z = v.z;
    P.a = v.a;
    g.x = v.x;
    g.z = v.z;

    /* Diálogos progresivos sincronizados con el recorrido */
    const nextIdx = _driveCurDialogue + 1;
    if (nextIdx < DRIVE_DIALOGUES.length && progress >= DRIVE_DIALOGUES[nextIdx].at && _dialogueLockT <= 0) {
      _driveCurDialogue = nextIdx;
      const d = DRIVE_DIALOGUES[nextIdx];
      _dialogueLockT = d.minDur;
      showSubtitle('drv_' + nextIdx, d.who, d.html, d.cls);
    } else if (_dialogueLockT <= 0 && _driveCurDialogue >= 0 && nextIdx < DRIVE_DIALOGUES.length && progress < DRIVE_DIALOGUES[nextIdx].at - 0.015) {
      /* Pequeño respiro entre líneas cuando aún falta recorrido para la siguiente */
      showSubtitle('', '', '');
    }

    /* Coreografía cinematográfica de cámara GTA durante el viaje */
    const fwdX = Math.sin(v.a), fwdZ = Math.cos(v.a);
    const rightX = Math.cos(v.a), rightZ = -Math.sin(v.a);
    const vy = v.y;

    if (progress < 0.19) {
      /* 1. Chase cam baja y dinámica bajando de la Fortaleza */
      setCamSmooth(
        'drv_chase1',
        v.x - fwdX * 7.2 + rightX * 1.4,
        vy + 2.45,
        v.z - fwdZ * 7.2 + rightZ * 1.4,
        v.x + fwdX * 6.0,
        vy + 1.05,
        v.z + fwdZ * 6.0,
        dt,
        7.5,
        66
      );
    } else if (progress < 0.35) {
      /* 2. Plano de parabrisas / capot mirando a Gian y vos charlando en pleno escape */
      const slopeOff = -(v._slopeP || 0) * 2.6;
      setCamSmooth(
        'drv_hood1',
        v.x + fwdX * 3.15 - rightX * 0.55,
        vy + 1.28 + slopeOff,
        v.z + fwdZ * 3.15 - rightZ * 0.55,
        v.x - fwdX * 0.6,
        vy + 0.88,
        v.z - fwdZ * 0.6,
        dt,
        14.0,
        48
      );
    } else if (progress < 0.53) {
      /* 3. Plano bajo lateral/trasero siguiendo el Pagani al entrar a Villa del Cerro */
      setCamSmooth(
        'drv_side',
        v.x - fwdX * 4.6 - rightX * 3.8,
        vy + 1.32,
        v.z - fwdZ * 4.6 - rightZ * 3.8,
        v.x + fwdX * 3.5,
        vy + 0.85,
        v.z + fwdZ * 3.5,
        dt,
        8.0,
        62
      );
    } else if (progress < 0.70) {
      /* 4. Chase cam rápida atravesando Villa del Cerro */
      setCamSmooth(
        'drv_chase2',
        v.x - fwdX * 6.8 - rightX * 1.1,
        vy + 2.25,
        v.z - fwdZ * 6.8 - rightZ * 1.1,
        v.x + fwdX * 7.5,
        vy + 1.0,
        v.z + fwdZ * 7.5,
        dt,
        7.5,
        67
      );
    } else if (progress < 0.84) {
      /* 5. Plano parabrisas cuando Gian cuenta que van a la casa en la U enfrente de las Explanadas */
      const slopeOff = -(v._slopeP || 0) * 2.6;
      setCamSmooth(
        'drv_hood2',
        v.x + fwdX * 3.10 + rightX * 0.58,
        vy + 1.28 + slopeOff,
        v.z + fwdZ * 3.10 + rightZ * 0.58,
        v.x - fwdX * 0.6,
        vy + 0.88,
        v.z - fwdZ * 0.6,
        dt,
        14.0,
        48
      );
    } else {
      /* 6. Plano panorámico pasando frente a Las Explanadas y doblando hacia la Quinta en U */
      setCamSmooth(
        'drv_arrive',
        v.x - fwdX * 7.8 + rightX * 2.2,
        vy + 2.75,
        v.z - fwdZ * 7.8 + rightZ * 2.2,
        v.x + fwdX * 6.5,
        vy + 1.05,
        v.z + fwdZ * 6.5,
        dt,
        6.5,
        62
      );
    }

    if (_driveS >= _routeTotalS - 0.25) {
      const endP = sampleRouteAt(_routeTotalS);
      syncPaganiTransform(v, endP.x, endP.z, getUHouseRot(), 0, 0, 0, 0, dt);
      v._introThr = 0.06;
      v._introRev = 1.5;
      _garageRequested = false;
      setPhase('open_garage');
    }
    return;
  }

  /* =====================================================================
     FASE 7: Frenado en la entrada de la casa en la U — abre el portón del garage
     ===================================================================== */
  if (phase === 'open_garage') {
    const uRot = getUHouseRot();
    const apron = uLocalToWorld(-10.20, -13.2, {});
    syncPaganiTransform(v, apron.x, apron.z, uRot, 0, 0, 0, 0, dt);
    seatCharacterInPagani(g.m, v, true, 0, dt);
    seatCharacterInPagani(pm, v, false, 0, dt);
    P.x = v.x;
    P.y = v.y;
    P.z = v.z;

    if (!_garageRequested && _phaseT >= 0.35) {
      _garageRequested = true;
      GameState.hooks?.setUGarageOpen?.(true, false, false);
    }

    showSubtitle(
      'open_garage',
      'Gian',
      'Listo, llegamos a la <span class="gta-sub-green">casa en la U</span>. Esperá que abro el portón del garage...',
      'gian'
    );

    /* Plano amplio mostrando el Pagani de 3/4 y el portón seccional subiendo con la luz interior */
    const camP = uLocalToWorld(-4.1, -16.8, {});
    const lookP = uLocalToWorld(-10.2, -5.8, {});
    const baseY = onSlab(apron.x, apron.z);
    setCamSmooth(
      'open_garage',
      camP.x,
      baseY + 2.15,
      camP.z,
      lookP.x,
      baseY + 1.55,
      lookP.z,
      dt,
      4.5,
      58
    );

    const gate = getUGarageGate();
    const isOpenEnough = gate ? (gate.prog || 0) >= 0.88 : (_phaseT >= 2.2);
    if (_garageRequested && (isOpenEnough || _phaseT >= 2.8)) {
      const endP = uLocalToWorld(-10.20, -0.80, {});
      _parkStartX = apron.x;
      _parkStartZ = apron.z;
      _parkEndX = endP.x;
      _parkEndZ = endP.z;
      setPhase('park_garage');
    }
    return;
  }

  /* =====================================================================
     FASE 8: Gian mete el Pagani suavemente adentro del garage iluminado
     ===================================================================== */
  if (phase === 'park_garage') {
    const dur = 2.95;
    const u = cl(_phaseT / dur, 0, 1);
    const k = es_(u);
    const uRot = getUHouseRot();
    const x = _parkStartX + (_parkEndX - _parkStartX) * k;
    const z = _parkStartZ + (_parkEndZ - _parkStartZ) * k;
    const distTot = Math.hypot(_parkEndX - _parkStartX, _parkEndZ - _parkStartZ);
    const speed = (distTot / dur) * 6 * u * (1 - u);
    const longAcc = u < 0.5 ? 2.6 : -2.6;

    v._introEngineOn = u < 0.96;
    v._introRev = 0;
    v._introThr = u < 0.55 ? 0.32 : 0.04;
    v._introEngVol = 0.28;

    syncPaganiTransform(v, x, z, uRot, speed, 0, longAcc, 0, dt);
    seatCharacterInPagani(g.m, v, true, 0, dt);
    seatCharacterInPagani(pm, v, false, 0, dt);
    P.x = v.x;
    P.y = v.y;
    P.z = v.z;

    showSubtitle(
      'park_garage',
      'Gian',
      'Adentro el <span class="gta-sub-gold">Pagani</span>... ni un rayón le hicimos, wacho.',
      'gian'
    );

    /* Cámara acompañando suavemente la entrada al garage */
    const camStart = uLocalToWorld(-5.0, -14.8, {});
    const camEnd = uLocalToWorld(-7.8, -7.2, {});
    const baseY = onSlab(x, z);
    setCamSmooth(
      'park_garage',
      camStart.x + (camEnd.x - camStart.x) * k,
      baseY + 2.0 - k * 0.25,
      camStart.z + (camEnd.z - camStart.z) * k,
      x,
      baseY + 0.95,
      z + 0.8,
      dt,
      5.5,
      56
    );

    if (u >= 1) {
      v._introEngineOn = false;
      v._npcCallerActive = false;
      syncPaganiTransform(v, _parkEndX, _parkEndZ, uRot, 0, 0, 0, 0, dt);
      setVehicleDoor(v, 'both', true, true);

      const spec = getVehicleSeatSpec(v);
      const drvP = getVehicleSeatWorldPose(v, Math.abs(spec.lx), spec.lz, _seatDriver, 0);
      const pasP = getVehicleSeatWorldPose(v, -Math.abs(spec.lx), spec.lz, _seatPass, 0);
      const gOut = uLocalToWorld(-8.45, -1.60, {});
      const pOut = uLocalToWorld(-11.85, -2.40, {});

      _exitStartGian = { x: drvP.x, y: drvP.y, z: drvP.z, a: drvP.yaw, sc: spec.baseScale };
      _exitEndGian = { x: gOut.x, y: onSlab(gOut.x, gOut.z), z: gOut.z };
      _exitStartPlayer = { x: pasP.x, y: pasP.y, z: pasP.z, a: pasP.yaw, sc: spec.baseScale };
      _exitEndPlayer = { x: pOut.x, y: onSlab(pOut.x, pOut.z), z: pOut.z };

      setPhase('exit_car');
    }
    return;
  }

  /* =====================================================================
     FASE 9: Se bajan ambos adentro del garage abierto y Gian cierra la intro
     ===================================================================== */
  if (phase === 'exit_car') {
    const uRot = getUHouseRot();
    syncPaganiTransform(v, _parkEndX, _parkEndZ, uRot, 0, 0, 0, 0, dt);

    if (_phaseT < 0.28) {
      seatCharacterInPagani(g.m, v, true, 0, dt);
      seatCharacterInPagani(pm, v, false, 0, dt);
    } else if (_phaseT < 0.78) {
      const u = cl((_phaseT - 0.28) / 0.50, 0, 1);
      const k = es_(u);

      const gx = _exitStartGian.x + (_exitEndGian.x - _exitStartGian.x) * k;
      const gy = _exitStartGian.y + (_exitEndGian.y - _exitStartGian.y) * k + Math.sin(u * Math.PI) * 0.08;
      const gz = _exitStartGian.z + (_exitEndGian.z - _exitStartGian.z) * k;
      g.x = gx;
      g.z = gz;
      g.m.position.set(gx, gy, gz);
      g.m.rotation.order = 'YXZ';
      g.m.rotation.set(0, _exitStartGian.a + angleDiff(uRot + Math.PI, _exitStartGian.a) * k, 0);
      g.m.scale.setScalar((_exitStartGian.sc + (1 - _exitStartGian.sc) * k) * PERSON_SCALE);
      animateHumanoid(g.m, 'clip', { clip: 'CarExitL', t: u * 0.43 }, dt);

      const px = _exitStartPlayer.x + (_exitEndPlayer.x - _exitStartPlayer.x) * k;
      const py = _exitStartPlayer.y + (_exitEndPlayer.y - _exitStartPlayer.y) * k + Math.sin(u * Math.PI) * 0.08;
      const pz = _exitStartPlayer.z + (_exitEndPlayer.z - _exitStartPlayer.z) * k;
      P.x = px;
      P.y = py;
      P.z = pz;
      pm.position.set(px, py, pz);
      pm.rotation.order = 'YXZ';
      pm.rotation.set(0, _exitStartPlayer.a + angleDiff(uRot + Math.PI, _exitStartPlayer.a) * k, 0);
      pm.scale.setScalar((_exitStartPlayer.sc + (1 - _exitStartPlayer.sc) * k) * PERSON_SCALE);
      animateHumanoid(pm, 'clip', { clip: 'CarExitR', t: u * 0.43 }, dt);
    } else {
      if (P._introSeated || g._introSeated) {
        P._introSeated = false;
        g._introSeated = false;
        setVehicleDoor(v, 'both', false, true);
      }
      const gFace = Math.atan2(_exitEndPlayer.x - _exitEndGian.x, _exitEndPlayer.z - _exitEndGian.z);
      const pFace = Math.atan2(_exitEndGian.x - _exitEndPlayer.x, _exitEndGian.z - _exitEndPlayer.z);
      g.x = _exitEndGian.x;
      g.z = _exitEndGian.z;
      setGroundPose(g.m, g.x, g.z, gFace, 1);
      animateHumanoid(g.m, 'idle', { t: intro.t }, dt);

      P.x = _exitEndPlayer.x;
      P.z = _exitEndPlayer.z;
      P.y = onSlab(P.x, P.z);
      P.a = pFace;
      setGroundPose(pm, P.x, P.z, P.a, 1);
      animateHumanoid(pm, 'idle', { t: intro.t }, dt);

      showSubtitle(
        'exit_car',
        'Gian',
        'Quedó guardado de diez acá. Date una vuelta por el barrio, cualquier cosa me pegás un tubazo.',
        'gian'
      );
    }

    const camP = uLocalToWorld(-10.2, -8.2, {});
    const baseY = onSlab(_parkEndX, _parkEndZ);
    setCamSmooth(
      'exit_car',
      camP.x,
      baseY + 1.85,
      camP.z,
      _parkEndX,
      baseY + 1.05,
      _parkEndZ,
      dt,
      4.5,
      56
    );

    if (_phaseT >= 3.45) {
      finishIntro();
    }
  }
}
