/* ===== src/offroadTrailer.js — Trailer cerrado de carreras Off-Road (3 motos, rampa trasera abrible, ruedas funcionales y acople para camioneta) ===== */
import { GameState, cl } from './state.js';
import { WORLD_ROOT, M, UNIT_BOX, UNIT_CYL, markShared, disposeObj } from './graphics.js';
import { onSlab } from './world.js';
import { invalidateHG } from './physics.js';

/* ===== Constantes de ubicación, geometría y bahías ===== */
export const TRUCK_DEFAULT_POSE = Object.freeze({
  x: -168.5,
  z: 287.60,
  yaw: Math.PI
});

export const TRAILER_DEFAULT_POSE = Object.freeze({
  x: -168.5,
  z: 294.67,
  yaw: Math.PI
});

const DECK_Y = 0.54;        /* > 0.50 para que physics.js ignore colisión auto-vs-moto estibada */
const BOX_W = 3.64;
const BOX_L = 5.80;
const BOX_H = 2.46;
const HALF_W = BOX_W * 0.5; /* 1.82 */
const HALF_L = BOX_L * 0.5; /* 2.90 */
const WALL_T = 0.11;
const RAMP_LEN = 2.38;
const RAMP_W = 3.34;
const HITCH_LOCAL_Z = 4.25;
const HITCH_LOCAL_Y = 0.52;
const AXLE_LOCAL_Z = -0.40;
const WHEEL_RADIUS = 0.40;
const WHEEL_Z_OFFSETS = [-0.82, 0.02];
const DOOR_OPEN_ANGLE = -(Math.PI * 0.5 + Math.asin(cl((DECK_Y - 0.03) / RAMP_LEN, 0.05, 0.6)));
const DOOR_SPEED = 0.78;    /* ~1.28 s apertura/cierre completo */

/* 3 bahías interiores en formación V mirando hacia la rampa trasera (-Z local) */
const BAY_DEFS = Object.freeze([
  Object.freeze({
    index: 0,
    level: 1,
    vehType: 'moto',
    label: 'Lifan Dynamic 125',
    localX: -1.10,
    localZ: -0.45,
    localYaw: Math.PI,
    walkSide: -1, /* Lado derecho de la moto = pasillo interior central */
    accentHex: 0x16a34a
  }),
  Object.freeze({
    index: 1,
    level: 2,
    vehType: 'supermoto',
    label: 'Supermoto 450',
    localX: 0.0,
    localZ: 0.55,
    localYaw: Math.PI,
    walkSide: 1,  /* Lado izquierdo de la moto = pasillo abierto */
    accentHex: 0xd97706
  }),
  Object.freeze({
    index: 2,
    level: 3,
    vehType: 'dragon',
    label: 'Moto Dragon',
    localX: 1.10,
    localZ: -0.45,
    localYaw: Math.PI,
    walkSide: 1,  /* Lado izquierdo de la moto = pasillo interior central */
    accentHex: 0xdc2626
  })
]);

/* Geometría aproximada de puños del manubrio en espacio local de cada moto (+Z adelante, +X izquierda) */
const HANDLEBAR_SPECS = Object.freeze({
  moto:      { gripX: 0.36, gripY: 1.04, gripZ: 0.46 },
  supermoto: { gripX: 0.41, gripY: 1.05, gripZ: 0.36 },
  dragon:    { gripX: 0.34, gripY: 0.96, gripZ: 0.48 }
});

export const TRAILER_SPECS = Object.freeze({
  width: BOX_W,
  length: BOX_L,
  boxHeight: BOX_H,
  deckY: DECK_Y,
  rampLength: RAMP_LEN,
  rearDoorLocalZ: -HALF_L,
  frontWallLocalZ: HALF_L,
  hitchLocalZ: HITCH_LOCAL_Z,
  hitchLocalY: HITCH_LOCAL_Y,
  axleLocalZ: AXLE_LOCAL_Z,
  wheelRadius: WHEEL_RADIUS,
  bays: BAY_DEFS
});

/* ===== Scratch reusables (cero allocs por frame) ===== */
const _tmpVec = new THREE.Vector3();
const _tmpVec2 = new THREE.Vector3();
const _tmpQuat = new THREE.Quaternion();
const _tmpEuler = new THREE.Euler(0, 0, 0, 'YXZ');
const _bayLocalQuats = BAY_DEFS.map(b =>
  new THREE.Quaternion().setFromEuler(new THREE.Euler(0, b.localYaw, 0, 'YXZ'))
);

/* ===== Estado del módulo ===== */
let _inited = false;
let _say = () => {};
let _snd = () => {};
let _ignoreFloorQuery = 0;
let _lastRoadSpeed = 0;
let _wheelsSpunThisFrame = false;
const _floorLoc = { lx: 0, lz: 0 };
const _floorVec = { x: 0, y: 0, z: 0 };
let _parentRoot = null;
let _rootGroup = null;
let _doorPivot = null;
let _rampFlap = null;
let _jackLeg = null;
let _interiorLight = null;
let _interiorStripMat = null;
let _wheelSpins = [];
let _wheelAngle = 0;

const _pose = {
  x: TRAILER_DEFAULT_POSE.x,
  y: 0,
  z: TRAILER_DEFAULT_POSE.z,
  yaw: TRAILER_DEFAULT_POSE.yaw,
  pitch: 0,
  roll: 0
};

let _doorProgress = 0;
let _doorTarget = 0;
let _hitched = true;
let _towing = false;
let _jackRetract = 1; /* 1 = retraído (enganchado), 0 = apoyado en suelo */

/* 3 slots de motos reales (`spawnVeh`) acopladas al interior */
const _attachedBikes = [null, null, null];

/* Colisionadores estáticos de paredes cuando el tráiler está estacionado en el paddock */
let _wallColliders = [];
let _rearDoorCollider = null;
let _parkedCollidersActive = false;
let _rearColliderActive = false;

let _cachedSideTex = null;
let _cachedRearTex = null;
let _cachedFloorTex = null;
let _cachedRampTex = null;

function wrapAng(a) {
  let x = (a || 0) % (Math.PI * 2);
  if (x > Math.PI) x -= Math.PI * 2;
  else if (x < -Math.PI) x += Math.PI * 2;
  return x;
}

function resolveBayIndex(levelOrIndex) {
  const n = Number(levelOrIndex);
  if (!Number.isFinite(n)) return 0;
  /* Acepta level 1..3 por defecto (el estándar del circuito) */
  if (n >= 1 && n <= 3) return (n | 0) - 1;
  return cl(n | 0, 0, 2);
}

/* ===== Texturas procedurales (Livery lateral, Puerta trasera, Piso antideslizante, Rampa) ===== */
function makeSideLiveryTexture() {
  if (_cachedSideTex) return _cachedSideTex;
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 512;
  const ctx = c.getContext('2d');

  /* Fondo metálico oscuro grafito */
  const bg = ctx.createLinearGradient(0, 0, 0, 512);
  bg.addColorStop(0, '#232832');
  bg.addColorStop(0.68, '#171b22');
  bg.addColorStop(1, '#101318');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 1024, 512);

  /* Franja inferior aluminio rayado protector */
  ctx.fillStyle = '#7c8591';
  ctx.fillRect(0, 412, 1024, 100);
  ctx.fillStyle = 'rgba(255,255,255,0.18)';
  for (let x = 0; x < 1024; x += 24) {
    ctx.fillRect(x, 422, 10, 4);
    ctx.fillRect(x + 12, 444, 10, 4);
    ctx.fillRect(x, 466, 10, 4);
    ctx.fillRect(x + 12, 488, 10, 4);
  }
  ctx.fillStyle = '#333a44';
  ctx.fillRect(0, 408, 1024, 6);

  /* Franjas diagonales motorsport naranja / rojo / blanco */
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(0, 320);
  ctx.lineTo(1024, 240);
  ctx.lineTo(1024, 305);
  ctx.lineTo(0, 385);
  ctx.closePath();
  ctx.fillStyle = '#ea580c';
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(0, 382);
  ctx.lineTo(1024, 302);
  ctx.lineTo(1024, 332);
  ctx.lineTo(0, 408);
  ctx.closePath();
  ctx.fillStyle = '#dc2626';
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(0, 310);
  ctx.lineTo(1024, 230);
  ctx.lineTo(1024, 242);
  ctx.lineTo(0, 322);
  ctx.closePath();
  ctx.fillStyle = '#f8fafc';
  ctx.fill();
  ctx.restore();

  /* Detalle damero racing en esquina superior izquierda */
  for (let r = 0; r < 3; r++) {
    for (let col = 0; col < 10; col++) {
      ctx.fillStyle = (r + col) % 2 === 0 ? 'rgba(248,250,252,0.85)' : 'rgba(15,23,42,0.85)';
      ctx.fillRect(36 + col * 20, 26 + r * 20, 20, 20);
    }
  }

  /* Remaches/costuras verticales de paneles */
  ctx.strokeStyle = 'rgba(255,255,255,0.08)';
  ctx.lineWidth = 2;
  for (let x = 128; x < 1024; x += 128) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 408);
    ctx.stroke();
  }

  /* Tipografía de equipo */
  ctx.fillStyle = '#f8fafc';
  ctx.font = '900 72px Impact, Arial Black, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = 'rgba(0,0,0,0.65)';
  ctx.shadowBlur = 10;
  ctx.fillText('CASABÓ OFF-ROAD', 540, 148);

  ctx.shadowBlur = 0;
  ctx.fillStyle = '#fdba74';
  ctx.font = '800 32px system-ui, Arial, sans-serif';
  ctx.fillText('MOTO RACING HAULER  ·  3 MOTOS PRO', 540, 212);

  /* Insignia #1 #2 #3 */
  ctx.fillStyle = 'rgba(15, 23, 42, 0.82)';
  ctx.fillRect(790, 28, 196, 56);
  ctx.strokeStyle = '#f97316';
  ctx.lineWidth = 3;
  ctx.strokeRect(790, 28, 196, 56);
  ctx.fillStyle = '#f8fafc';
  ctx.font = '800 24px system-ui, Arial, sans-serif';
  ctx.fillText('CIRCUITO UY', 888, 56);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  _cachedSideTex = markShared(tex);
  return _cachedSideTex;
}

function makeRearDoorTexture() {
  if (_cachedRearTex) return _cachedRearTex;
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d');

  ctx.fillStyle = '#1c2028';
  ctx.fillRect(0, 0, 512, 512);

  /* Marco perimetral metálico */
  ctx.strokeStyle = '#64748b';
  ctx.lineWidth = 18;
  ctx.strokeRect(9, 9, 494, 494);

  /* Franja de precaución roja/blanca inferior */
  for (let i = 0; i < 16; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#dc2626' : '#f8fafc';
    ctx.fillRect(22 + i * 29.25, 444, 29.25, 36);
  }

  /* Franja naranja superior */
  ctx.fillStyle = '#ea580c';
  ctx.fillRect(22, 34, 468, 18);

  /* Texto central */
  ctx.fillStyle = '#f8fafc';
  ctx.font = '900 46px Impact, Arial Black, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('OFF-ROAD TEAM', 256, 138);

  ctx.fillStyle = '#fb923c';
  ctx.font = '800 26px system-ui, Arial, sans-serif';
  ctx.fillText('RAMPA DE MOTOS · CASABÓ', 256, 192);

  /* Placa / señal de advertencia */
  ctx.fillStyle = '#facc15';
  ctx.fillRect(156, 372, 200, 44);
  ctx.fillStyle = '#111827';
  ctx.font = '900 20px system-ui, Arial, sans-serif';
  ctx.fillText('⚠ PUERTA RAMPA', 256, 395);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  _cachedRearTex = markShared(tex);
  return _cachedRearTex;
}

function makeDeckFloorTexture() {
  if (_cachedFloorTex) return _cachedFloorTex;
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d');

  ctx.fillStyle = '#242830';
  ctx.fillRect(0, 0, 512, 512);

  /* Patrón piso de goma antideslizante tipo moneda / diamond */
  ctx.fillStyle = '#323844';
  for (let y = 8; y < 512; y += 20) {
    for (let x = 8; x < 512; x += 20) {
      ctx.beginPath();
      ctx.arc(x, y, 4.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  /* Guías sutiles longitudinales */
  ctx.fillStyle = 'rgba(255,255,255,0.06)';
  for (let x = 32; x < 512; x += 64) {
    ctx.fillRect(x, 0, 3, 512);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 3);
  _cachedFloorTex = markShared(tex);
  return _cachedFloorTex;
}

function makeRampInnerTexture() {
  if (_cachedRampTex) return _cachedRampTex;
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d');

  ctx.fillStyle = '#2b3038';
  ctx.fillRect(0, 0, 512, 512);

  /* Bandas de tracción transversales antideslizantes */
  for (let y = 18; y < 500; y += 30) {
    ctx.fillStyle = '#181b20';
    ctx.fillRect(28, y, 456, 12);
    ctx.fillStyle = '#475569';
    ctx.fillRect(28, y + 12, 456, 3);
  }

  /* Bordes amarillos de seguridad a los costados de la rampa */
  ctx.fillStyle = '#facc15';
  ctx.fillRect(0, 0, 22, 512);
  ctx.fillRect(490, 0, 22, 512);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  _cachedRampTex = markShared(tex);
  return _cachedRampTex;
}

/* ===== Helpers de construcción 3D ===== */
function addBox(parent, w, h, d, mat, x, y, z, cast = false, recv = true) {
  const m = new THREE.Mesh(UNIT_BOX, mat);
  m.scale.set(w, h, d);
  m.position.set(x, y, z);
  m.castShadow = cast;
  m.receiveShadow = recv;
  parent.add(m);
  return m;
}

function buildTrailerWheel(parent, x, y, z, radius) {
  const wheelGrp = new THREE.Group();
  wheelGrp.position.set(x, y, z);

  const spinGrp = new THREE.Group();
  wheelGrp.add(spinGrp);

  const tireMat = markShared(new THREE.MeshPhongMaterial({ color: 0x15171b, specular: 0x262a32, shininess: 18 }));
  const rimMat = markShared(new THREE.MeshPhongMaterial({ color: 0x9aa4b2, specular: 0xf1f5f9, shininess: 110 }));
  const hubMat = markShared(new THREE.MeshPhongMaterial({ color: 0x2d333d, specular: 0x94a3b8, shininess: 85 }));
  const boltMat = markShared(new THREE.MeshPhongMaterial({ color: 0xe2e8f0, specular: 0xffffff, shininess: 130 }));

  const tireGeo = markShared(new THREE.CylinderGeometry(radius, radius, 0.24, 18));
  const tire = new THREE.Mesh(tireGeo, tireMat);
  tire.rotation.z = Math.PI / 2;
  tire.castShadow = true;
  tire.receiveShadow = true;
  spinGrp.add(tire);

  const rimGeo = markShared(new THREE.CylinderGeometry(radius * 0.56, radius * 0.56, 0.255, 14));
  const rim = new THREE.Mesh(rimGeo, rimMat);
  rim.rotation.z = Math.PI / 2;
  spinGrp.add(rim);

  const hubGeo = markShared(new THREE.CylinderGeometry(radius * 0.22, radius * 0.22, 0.275, 10));
  const hub = new THREE.Mesh(hubGeo, hubMat);
  hub.rotation.z = Math.PI / 2;
  spinGrp.add(hub);

  /* Radios y tuercas visibles para que se note bien el giro de la rueda */
  const sideSign = x >= 0 ? 1 : -1;
  for (let i = 0; i < 5; i++) {
    const ang = (i / 5) * Math.PI * 2;
    const spoke = new THREE.Mesh(UNIT_BOX, hubMat);
    spoke.scale.set(0.262, radius * 0.42, 0.055);
    spoke.position.set(0, Math.cos(ang) * radius * 0.26, Math.sin(ang) * radius * 0.26);
    spoke.rotation.x = ang;
    spinGrp.add(spoke);

    const lug = new THREE.Mesh(UNIT_CYL, boltMat);
    lug.scale.set(0.022, 0.04, 0.022);
    lug.rotation.z = Math.PI / 2;
    lug.position.set(sideSign * 0.132, Math.cos(ang) * radius * 0.32, Math.sin(ang) * radius * 0.32);
    spinGrp.add(lug);
  }

  parent.add(wheelGrp);
  _wheelSpins.push(spinGrp);
  return spinGrp;
}

function buildTrailerMesh() {
  const root = new THREE.Group();
  root.name = 'offroadMotoTrailer';
  root.rotation.order = 'YXZ';
  _wheelSpins = [];

  /* Materiales */
  const steelDark = markShared(new THREE.MeshPhongMaterial({ color: 0x1a1e24, specular: 0x525c6a, shininess: 65 }));
  const steelMid = markShared(new THREE.MeshPhongMaterial({ color: 0x3b424d, specular: 0x9aa4b2, shininess: 85 }));
  const alumTrim = markShared(new THREE.MeshPhongMaterial({ color: 0xcbd5e1, specular: 0xffffff, shininess: 120 }));
  const diamondPlate = markShared(new THREE.MeshPhongMaterial({ color: 0x94a3b8, specular: 0xe2e8f0, shininess: 105 }));
  const bodyDark = markShared(new THREE.MeshPhongMaterial({ color: 0x1e232b, specular: 0x64748b, shininess: 72 }));
  const roofMat = markShared(new THREE.MeshPhongMaterial({ color: 0xdbe2ea, specular: 0xffffff, shininess: 75 }));
  const innerWallMat = markShared(new THREE.MeshLambertMaterial({ color: 0xd8dde4 }));
  const accentOrange = markShared(new THREE.MeshPhongMaterial({ color: 0xea580c, specular: 0xffb380, shininess: 90 }));
  const tailRed = markShared(new THREE.MeshPhongMaterial({ color: 0xdc2626, emissive: 0x991b1b, emissiveIntensity: 0.75, specular: 0xff9999, shininess: 110 }));
  const amberLed = markShared(new THREE.MeshPhongMaterial({ color: 0xf59e0b, emissive: 0xb45309, emissiveIntensity: 0.65, specular: 0xffe082, shininess: 100 }));
  const whiteLed = markShared(new THREE.MeshBasicMaterial({ color: 0xf8fafc }));

  const sideMat = markShared(new THREE.MeshPhongMaterial({
    map: makeSideLiveryTexture(),
    specular: 0x556070,
    shininess: 65
  }));
  const rearDoorMat = markShared(new THREE.MeshPhongMaterial({
    map: makeRearDoorTexture(),
    specular: 0x556070,
    shininess: 60
  }));
  const floorMat = markShared(new THREE.MeshLambertMaterial({ map: makeDeckFloorTexture() }));
  const rampInnerMat = markShared(new THREE.MeshLambertMaterial({ map: makeRampInnerTexture() }));

  /* 1. Chasis inferior de acero + piso interior */
  addBox(root, BOX_W - 0.14, 0.14, BOX_L, steelDark, 0, DECK_Y - 0.09, 0, true, true);
  /* Largueros inferiores longitudinales */
  for (const sx of [-1.25, 1.25]) {
    addBox(root, 0.12, 0.16, BOX_L + 0.1, steelDark, sx, DECK_Y - 0.15, 0, false, false);
  }
  /* Piso interior antideslizante visible */
  addBox(root, BOX_W - WALL_T * 2, 0.04, BOX_L - WALL_T, floorMat, 0, DECK_Y - 0.015, 0.02, false, true);

  /* Paragolpes trasero inferior con topes de goma */
  addBox(root, BOX_W - 0.08, 0.14, 0.14, steelDark, 0, DECK_Y - 0.14, -HALF_L - 0.04, true, false);
  for (const sx of [-1.42, 1.42]) {
    addBox(root, 0.18, 0.12, 0.12, M(0x111216), sx, DECK_Y - 0.14, -HALF_L - 0.12, false, false);
  }

  /* 2. Lanza en A delantera (tow tongue) + enganche de bola + pata retráctil */
  const tongueStartZ = HALF_L - 0.12;
  const tongueEndZ = HITCH_LOCAL_Z - 0.12;
  const tongueLen = Math.hypot(1.05, tongueEndZ - tongueStartZ);
  const tongueAng = Math.atan2(1.05, tongueEndZ - tongueStartZ);
  const tongueMidZ = (tongueStartZ + tongueEndZ) * 0.5;
  for (const side of [-1, 1]) {
    const beam = addBox(root, 0.11, 0.13, tongueLen, steelDark, side * 0.525, HITCH_LOCAL_Y - 0.02, tongueMidZ, true, false);
    beam.rotation.y = -side * tongueAng;
  }
  /* Travesaño central de lanza */
  addBox(root, 1.12, 0.09, 0.10, steelDark, 0, HITCH_LOCAL_Y - 0.02, HALF_L + 0.52, false, false);
  /* Cabezal acoplador de bola exacto en (0, HITCH_LOCAL_Y, HITCH_LOCAL_Z) */
  addBox(root, 0.18, 0.14, 0.34, steelMid, 0, HITCH_LOCAL_Y, HITCH_LOCAL_Z - 0.08, true, false);
  const couplerCap = new THREE.Mesh(UNIT_CYL, alumTrim);
  couplerCap.scale.set(0.085, 0.11, 0.085);
  couplerCap.position.set(0, HITCH_LOCAL_Y + 0.03, HITCH_LOCAL_Z);
  root.add(couplerCap);
  /* Palanca de traba del acoplador + cadenas de seguridad */
  addBox(root, 0.04, 0.11, 0.14, accentOrange, 0, HITCH_LOCAL_Y + 0.11, HITCH_LOCAL_Z - 0.04, false, false);
  for (const side of [-1, 1]) {
    const chain = addBox(root, 0.03, 0.03, 0.56, alumTrim, side * 0.16, HITCH_LOCAL_Y - 0.11, HITCH_LOCAL_Z - 0.12, false, false);
    chain.rotation.x = 0.22;
    chain.rotation.y = side * 0.18;
  }

  /* Gato/pata delantera retráctil (se eleva al estar enganchado) */
  const jackTube = addBox(root, 0.09, 0.42, 0.09, steelDark, 0, HITCH_LOCAL_Y + 0.14, HALF_L + 0.65, false, false);
  addBox(jackTube, 1.6, 0.16, 1.6, accentOrange, 0, 0.58, 0, false, false);
  _jackLeg = new THREE.Group();
  _jackLeg.position.set(0, HITCH_LOCAL_Y - 0.06, HALF_L + 0.65);
  addBox(_jackLeg, 0.06, 0.42, 0.06, alumTrim, 0, -0.20, 0, false, false);
  const foot = addBox(_jackLeg, 0.18, 0.04, 0.18, steelMid, 0, -0.42, 0, false, false);
  foot.castShadow = false;
  root.add(_jackLeg);

  /* 3. Eje tándem + 4 ruedas funcionales giratorias + guardabarros de aluminio */
  for (let ai = 0; ai < WHEEL_Z_OFFSETS.length; ai++) {
    const wz = WHEEL_Z_OFFSETS[ai];
    /* Barra de eje transversal */
    const axle = new THREE.Mesh(UNIT_CYL, steelDark);
    axle.scale.set(0.055, BOX_W - 0.10, 0.055);
    axle.rotation.z = Math.PI / 2;
    axle.position.set(0, WHEEL_RADIUS, wz);
    root.add(axle);

    for (const side of [-1, 1]) {
      buildTrailerWheel(root, side * (HALF_W + 0.02), WHEEL_RADIUS, wz, WHEEL_RADIUS);
    }
  }
  /* Guardabarros tándem envolventes sobre las 2 ruedas de cada lado */
  const fenderMidZ = (WHEEL_Z_OFFSETS[0] + WHEEL_Z_OFFSETS[1]) * 0.5;
  for (const side of [-1, 1]) {
    const fx = side * (HALF_W + 0.06);
    addBox(root, 0.24, 0.06, 1.92, diamondPlate, fx, WHEEL_RADIUS * 2 + 0.12, fenderMidZ, true, false);
    const frontDrop = addBox(root, 0.24, 0.36, 0.06, diamondPlate, fx, WHEEL_RADIUS * 2 - 0.02, fenderMidZ + 1.04, false, false);
    frontDrop.rotation.x = 0.48;
    const rearDrop = addBox(root, 0.24, 0.36, 0.06, diamondPlate, fx, WHEEL_RADIUS * 2 - 0.02, fenderMidZ - 1.04, false, false);
    rearDrop.rotation.x = -0.48;
    /* Guardabarros interior dentro de la caja (compacto para no molestar bahías) */
    addBox(root, 0.14, 0.38, 1.88, steelMid, side * (HALF_W - WALL_T - 0.07), DECK_Y + 0.19, fenderMidZ, false, true);
  }

  /* 4. Paredes laterales (doble cara: livery afuera, revestimiento claro adentro), pared frontal y techo */
  const wallMidY = DECK_Y + BOX_H * 0.5;
  for (const side of [-1, 1]) {
    const wx = side * (HALF_W - WALL_T * 0.5);
    /* Núcleo estructural de pared */
    addBox(root, WALL_T, BOX_H, BOX_L, bodyDark, wx, wallMidY, 0, true, true);
    /* Panel exterior con livery */
    const extPanel = new THREE.Mesh(
      markShared(new THREE.PlaneGeometry(BOX_L - 0.06, BOX_H - 0.06)),
      sideMat
    );
    extPanel.position.set(side * (HALF_W + 0.006), wallMidY, 0);
    extPanel.rotation.y = side > 0 ? Math.PI / 2 : -Math.PI / 2;
    root.add(extPanel);
    /* Revestimiento interior luminoso */
    const intPanel = new THREE.Mesh(
      markShared(new THREE.PlaneGeometry(BOX_L - WALL_T * 2, BOX_H - 0.10)),
      innerWallMat
    );
    intPanel.position.set(side * (HALF_W - WALL_T - 0.006), wallMidY, 0);
    intPanel.rotation.y = side > 0 ? -Math.PI / 2 : Math.PI / 2;
    root.add(intPanel);

    /* Molduras de aluminio superior/inferior + luces laterales ámbar */
    addBox(root, 0.06, 0.09, BOX_L + 0.04, alumTrim, side * (HALF_W + 0.01), DECK_Y + BOX_H - 0.02, 0, false, false);
    addBox(root, 0.06, 0.09, BOX_L + 0.04, alumTrim, side * (HALF_W + 0.01), DECK_Y + 0.02, 0, false, false);
    for (const mz of [-2.45, 0.0, 2.45]) {
      addBox(root, 0.04, 0.06, 0.18, amberLed, side * (HALF_W + 0.03), DECK_Y + 0.14, mz, false, false);
    }
    addBox(root, 0.04, 0.06, 0.16, tailRed, side * (HALF_W + 0.03), DECK_Y + BOX_H - 0.16, -HALF_L + 0.20, false, false);
    addBox(root, 0.04, 0.06, 0.16, amberLed, side * (HALF_W + 0.03), DECK_Y + BOX_H - 0.16, HALF_L - 0.20, false, false);
  }

  /* Pared frontal + protector de aluminio contra piedras */
  addBox(root, BOX_W, BOX_H, WALL_T, bodyDark, 0, wallMidY, HALF_L - WALL_T * 0.5, true, true);
  addBox(root, BOX_W - 0.06, 0.72, 0.04, diamondPlate, 0, DECK_Y + 0.36, HALF_L + 0.015, false, false);
  addBox(root, BOX_W - WALL_T * 2, BOX_H - 0.10, 0.03, innerWallMat, 0, wallMidY, HALF_L - WALL_T - 0.01, false, true);

  /* Marco trasero alrededor del portón (jambas laterales + dintel superior) */
  const jambW = (BOX_W - RAMP_W) * 0.5; /* 0.15 m */
  for (const side of [-1, 1]) {
    addBox(root, jambW, BOX_H, 0.14, steelDark, side * (HALF_W - jambW * 0.5), wallMidY, -HALF_L + 0.04, true, false);
    /* Ópticas traseras LED en los pilares traseros */
    addBox(root, 0.09, 0.30, 0.05, tailRed, side * (HALF_W - 0.07), DECK_Y + 0.55, -HALF_L - 0.04, false, false);
    addBox(root, 0.09, 0.14, 0.05, amberLed, side * (HALF_W - 0.07), DECK_Y + 0.31, -HALF_L - 0.04, false, false);
    addBox(root, 0.09, 0.09, 0.05, whiteLed, side * (HALF_W - 0.07), DECK_Y + 0.18, -HALF_L - 0.04, false, false);
  }
  const headerH = BOX_H - RAMP_LEN + 0.04;
  addBox(root, BOX_W, headerH, 0.16, steelDark, 0, DECK_Y + BOX_H - headerH * 0.5, -HALF_L + 0.04, true, false);
  /* 3 luces rojas superiores reglamentarias de tráiler */
  for (const lx of [-0.36, 0, 0.36]) {
    addBox(root, 0.14, 0.05, 0.04, tailRed, lx, DECK_Y + BOX_H - 0.05, -HALF_L - 0.05, false, false);
  }

  /* Techo exterior + escotilla de ventilación + vigas interiores + 2 barras LED interiores */
  addBox(root, BOX_W + 0.04, 0.09, BOX_L + 0.04, roofMat, 0, DECK_Y + BOX_H + 0.03, 0, true, true);
  addBox(root, 0.72, 0.12, 0.72, alumTrim, 0, DECK_Y + BOX_H + 0.11, 0.65, false, false);
  for (const rz of [-1.8, -0.6, 0.6, 1.8]) {
    addBox(root, BOX_W - WALL_T * 2, 0.06, 0.08, steelMid, 0, DECK_Y + BOX_H - 0.04, rz, false, false);
  }
  _interiorStripMat = new THREE.MeshBasicMaterial({ color: 0xfff6e0 });
  for (const sx of [-0.88, 0.88]) {
    addBox(root, 0.10, 0.04, 3.60, _interiorStripMat, sx, DECK_Y + BOX_H - 0.08, 0.10, false, false);
  }

  /* 5. Equipamiento interior: 3 bahías numeradas con topes de rueda, argollas y estante delantero de taller */
  for (let i = 0; i < BAY_DEFS.length; i++) {
    const bay = BAY_DEFS[i];
    const accMat = markShared(new THREE.MeshLambertMaterial({ color: bay.accentHex }));
    /* Franja de guía de bahía en el piso */
    addBox(root, 0.56, 0.012, 2.18, accMat, bay.localX, DECK_Y + 0.008, bay.localZ, false, true);
    /* Tope / calzo metálico trasero de rueda (sostiene la moto quieta al remolcar) */
    const chockZ = bay.localZ + 0.92;
    addBox(root, 0.44, 0.06, 0.14, steelMid, bay.localX, DECK_Y + 0.03, chockZ, false, false);
    for (const cs of [-0.14, 0.14]) {
      addBox(root, 0.05, 0.34, 0.22, accentOrange, bay.localX + cs, DECK_Y + 0.18, chockZ + 0.08, false, false);
    }
    /* Argollas D-ring de sujeción a ambos lados */
    for (const ds of [-0.38, 0.38]) {
      addBox(root, 0.07, 0.03, 0.07, alumTrim, bay.localX + ds, DECK_Y + 0.02, bay.localZ - 0.65, false, false);
      addBox(root, 0.07, 0.03, 0.07, alumTrim, bay.localX + ds, DECK_Y + 0.02, bay.localZ + 0.65, false, false);
    }
  }

  /* Mueble de herramientas / bidones pegado a la pared delantera (localZ = +2.46, lejos de las motos) */
  addBox(root, 1.35, 0.82, 0.48, markShared(new THREE.MeshLambertMaterial({ color: 0xb91c1c })), -0.95, DECK_Y + 0.41, HALF_L - WALL_T - 0.28, false, true);
  addBox(root, 1.39, 0.05, 0.52, steelDark, -0.95, DECK_Y + 0.84, HALF_L - WALL_T - 0.28, false, false);
  /* Bidones de combustible racing + repuestos en esquina derecha */
  addBox(root, 0.34, 0.48, 0.26, accentOrange, 0.92, DECK_Y + 0.24, HALF_L - WALL_T - 0.24, false, false);
  addBox(root, 0.34, 0.48, 0.26, markShared(new THREE.MeshLambertMaterial({ color: 0x2563eb })), 1.32, DECK_Y + 0.24, HALF_L - WALL_T - 0.24, false, false);
  /* Neumático de repuesto montado en pared delantera alta */
  const spareTire = new THREE.Mesh(markShared(new THREE.CylinderGeometry(0.32, 0.32, 0.18, 14)), M(0x16181c));
  spareTire.rotation.x = Math.PI / 2;
  spareTire.position.set(0.15, DECK_Y + 1.55, HALF_L - WALL_T - 0.14);
  root.add(spareTire);

  /* 6. Puerta / rampa trasera abisagrada en el borde inferior (0, DECK_Y, -HALF_L) */
  _doorPivot = new THREE.Group();
  _doorPivot.name = 'trailerRearDoorPivot';
  _doorPivot.position.set(0, DECK_Y, -HALF_L);
  root.add(_doorPivot);

  /* 4 bisagras metálicas visibles en el eje de giro */
  for (const hx of [-1.35, -0.45, 0.45, 1.35]) {
    const hCyl = new THREE.Mesh(UNIT_CYL, alumTrim);
    hCyl.scale.set(0.042, 0.24, 0.042);
    hCyl.rotation.z = Math.PI / 2;
    hCyl.position.set(hx, DECK_Y, -HALF_L - 0.04);
    root.add(hCyl);
  }

  /* Hoja estructural de la puerta/rampa (en local de _doorPivot: y = 0..RAMP_LEN hacia arriba cuando está cerrada) */
  const doorThick = 0.09;
  addBox(_doorPivot, RAMP_W, RAMP_LEN, doorThick, steelDark, 0, RAMP_LEN * 0.5, -doorThick * 0.5, true, true);

  /* Cara exterior (visible atrás cuando está cerrada) */
  const doorExtFace = new THREE.Mesh(
    markShared(new THREE.PlaneGeometry(RAMP_W - 0.06, RAMP_LEN - 0.06)),
    rearDoorMat
  );
  doorExtFace.position.set(0, RAMP_LEN * 0.5, -doorThick - 0.005);
  doorExtFace.rotation.y = Math.PI;
  _doorPivot.add(doorExtFace);

  /* Cara interior (se convierte en la superficie pisable/rodable de la rampa al abrir!) */
  const doorIntFace = new THREE.Mesh(
    markShared(new THREE.PlaneGeometry(RAMP_W - 0.08, RAMP_LEN - 0.06)),
    rampInnerMat
  );
  doorIntFace.position.set(0, RAMP_LEN * 0.5, 0.005);
  _doorPivot.add(doorIntFace);

  /* Barras verticales de cierre tipo cam-lock en el exterior + manija central naranja para que el NPC la agarre */
  for (const bx of [-1.18, 1.18]) {
    addBox(_doorPivot, 0.045, RAMP_LEN - 0.16, 0.045, alumTrim, bx, RAMP_LEN * 0.5, -doorThick - 0.03, false, false);
    addBox(_doorPivot, 0.12, 0.08, 0.06, steelMid, bx, 0.18, -doorThick - 0.03, false, false);
    addBox(_doorPivot, 0.12, 0.08, 0.06, steelMid, bx, RAMP_LEN - 0.18, -doorThick - 0.03, false, false);
  }
  /* Manija/pestillo central en y = 0.92 (altura pecho/hombro al nivel del piso = 1.46 m) */
  addBox(_doorPivot, 0.38, 0.10, 0.06, steelMid, 0, 0.92, -doorThick - 0.03, false, false);
  addBox(_doorPivot, 0.28, 0.045, 0.07, accentOrange, 0, 0.92, -doorThick - 0.065, false, false);

  /* Solapa abatible de transición en la punta superior de la puerta (apoya plana en la tierra al bajar) */
  _rampFlap = new THREE.Group();
  _rampFlap.position.set(0, RAMP_LEN, -0.02);
  addBox(_rampFlap, RAMP_W - 0.12, 0.26, 0.035, diamondPlate, 0, 0.12, 0, false, true);
  _doorPivot.add(_rampFlap);

  /* Luz interior sutil (solo activa cuando se abre la puerta) */
  _interiorLight = new THREE.PointLight(0xfff1d6, 0, 10, 1.6);
  _interiorLight.position.set(0, DECK_Y + BOX_H - 0.25, -0.20);
  _interiorLight.visible = false;
  root.add(_interiorLight);

  return root;
}

/* ===== Gestión de colisionadores estáticos del paddock (sólido afuera, interior/rampa caminables al abrir, sin muros fantasma al remolcar) ===== */
function removeColliderRef(arr, ref) {
  if (!arr || !ref) return false;
  const idx = arr.indexOf(ref);
  if (idx >= 0) {
    arr.splice(idx, 1);
    return true;
  }
  return false;
}

function clearAllParkedColliders() {
  const colliders = GameState.world && GameState.world.colliders;
  if (!colliders) return;
  let changed = false;
  for (let i = 0; i < _wallColliders.length; i++) {
    if (removeColliderRef(colliders, _wallColliders[i])) changed = true;
  }
  if (_rearDoorCollider && removeColliderRef(colliders, _rearDoorCollider)) {
    changed = true;
  }
  _wallColliders = [];
  _rearDoorCollider = null;
  _parkedCollidersActive = false;
  _rearColliderActive = false;
  if (changed) invalidateHG();
}

function installParkedColliders() {
  const colliders = GameState.world && GameState.world.colliders;
  if (!colliders) return;
  clearAllParkedColliders();

  /* En TRAILER_DEFAULT_POSE (yaw = Math.PI): frente está en -Z mundo (z - HALF_L), portón trasero en +Z mundo (z + HALF_L) */
  const x = _pose.x;
  const z = _pose.z;
  const topY = _pose.y + DECK_Y + BOX_H + 0.25;

  const frontWall = [x - HALF_W, z - HALF_L - 0.06, x + HALF_W, z - HALF_L + 0.22, topY];
  const westWall  = [x - HALF_W - 0.04, z - HALF_L, x - HALF_W + 0.18, z + HALF_L, topY];
  const eastWall  = [x + HALF_W - 0.18, z - HALF_L, x + HALF_W + 0.04, z + HALF_L, topY];
  _rearDoorCollider = [x - (HALF_W - 0.12), z + HALF_L - 0.18, x + (HALF_W - 0.12), z + HALF_L + 0.12, topY];

  _wallColliders = [frontWall, westWall, eastWall];
  for (let i = 0; i < _wallColliders.length; i++) {
    colliders.push(_wallColliders[i]);
  }
  _parkedCollidersActive = true;

  if (_doorProgress < 0.35) {
    colliders.push(_rearDoorCollider);
    _rearColliderActive = true;
  } else {
    _rearColliderActive = false;
  }
  invalidateHG();
}

function syncParkedColliderState() {
  const playerInTowTruck = !!(
    (GameState.P && GameState.P.veh && GameState.P.veh._isOffroadTowTruck) ||
    (GameState.P && GameState.P.enteringVeh && GameState.P.enteringVeh._isOffroadTowTruck)
  );
  const parked = !_towing && !playerInTowTruck && isTrailerParkedAtDefault();
  if (!parked) {
    if (_parkedCollidersActive || _rearColliderActive) {
      clearAllParkedColliders();
    }
    return;
  }

  if (!_parkedCollidersActive) {
    installParkedColliders();
    return;
  }

  const colliders = GameState.world && GameState.world.colliders;
  if (!colliders || !_rearDoorCollider) return;
  const wantRearSolid = _doorProgress < 0.35;
  if (wantRearSolid && !_rearColliderActive) {
    colliders.push(_rearDoorCollider);
    _rearColliderActive = true;
    invalidateHG();
  } else if (!wantRearSolid && _rearColliderActive) {
    if (removeColliderRef(colliders, _rearDoorCollider)) {
      invalidateHG();
    }
    _rearColliderActive = false;
  }
}

function isTrailerParkedAtDefault() {
  const dx = _pose.x - TRAILER_DEFAULT_POSE.x;
  const dz = _pose.z - TRAILER_DEFAULT_POSE.z;
  const dyaw = Math.abs(wrapAng(_pose.yaw - TRAILER_DEFAULT_POSE.yaw));
  return (dx * dx + dz * dz) < 0.16 && dyaw < 0.06;
}

/* ===== Transformaciones local <-> mundo ===== */
function applyRootTransform() {
  if (!_rootGroup) return;
  _rootGroup.position.set(_pose.x, _pose.y, _pose.z);
  _rootGroup.rotation.order = 'YXZ';
  _rootGroup.rotation.set(_pose.pitch, _pose.yaw, _pose.roll);
  _rootGroup.updateMatrix();
}

function localPointToWorld(lx, ly, lz, out = null) {
  const dst = out || { x: 0, y: 0, z: 0 };
  if (_rootGroup) {
    _tmpVec.set(lx, ly, lz).applyMatrix4(_rootGroup.matrix);
    dst.x = _tmpVec.x;
    dst.y = _tmpVec.y;
    dst.z = _tmpVec.z;
    return dst;
  }
  const cs = Math.cos(_pose.yaw);
  const sn = Math.sin(_pose.yaw);
  dst.x = _pose.x + cs * lx + sn * lz;
  dst.y = _pose.y + ly;
  dst.z = _pose.z - sn * lx + cs * lz;
  return dst;
}

function worldXZToLocal(wx, wz, out = null) {
  const dst = out || { lx: 0, lz: 0 };
  const dx = wx - _pose.x;
  const dz = wz - _pose.z;
  const cs = Math.cos(_pose.yaw);
  const sn = Math.sin(_pose.yaw);
  dst.lx = cs * dx - sn * dz;
  dst.lz = sn * dx + cs * dz;
  return dst;
}

export function getGroundBelowTrailer(x, z, refY = null) {
  _ignoreFloorQuery++;
  try {
    return onSlab(x, z, refY);
  } finally {
    _ignoreFloorQuery--;
  }
}

/* ===== Sincronización sólida de las 3 motos reales dentro del tráiler ===== */
function syncSingleAttachedBike(bayIdx) {
  const veh = _attachedBikes[bayIdx];
  if (!veh || veh.destroyed) return;
  const bay = BAY_DEFS[bayIdx];
  if (!bay) return;

  localPointToWorld(bay.localX, DECK_Y, bay.localZ, _tmpVec2);

  let worldYaw = wrapAng(_pose.yaw + bay.localYaw);
  let worldPitch = 0;
  let worldRoll = 0;
  if (_rootGroup) {
    _tmpQuat.copy(_rootGroup.quaternion).multiply(_bayLocalQuats[bayIdx]);
    _tmpEuler.setFromQuaternion(_tmpQuat, 'YXZ');
    worldPitch = _tmpEuler.x;
    worldYaw = _tmpEuler.y;
    worldRoll = _tmpEuler.z;
  }

  const wx = _tmpVec2.x;
  const wy = _tmpVec2.y;
  const wz = _tmpVec2.z;
  const groundAtBike = getGroundBelowTrailer(wx, wz, wy);

  veh.x = wx;
  veh.z = wz;
  veh.y = wy;
  veh._vy = groundAtBike;
  veh.vy = 0;
  veh.a = worldYaw;
  veh.v = 0;
  veh.vx = 0;
  veh.vz = 0;
  veh.yawVel = 0;
  veh.steerAngle = 0;
  veh._steerInput = 0;
  veh.pitch = worldPitch;
  veh.roll = worldRoll;
  veh._slopeP = 0;
  veh._slopeR = 0;
  veh.wp = 0;
  veh.wpVel = 0;
  veh.wl = 0;
  veh.squat = 0;
  veh.airborne = false;
  veh.tumbling = false;
  veh.flipped = false;
  veh._placed = false;
  /* Mantener > 0.50 para que physics.js ignore colisión vehículo-vs-moto estibada */
  veh._liftY = Math.max(0.52, wy - groundAtBike);
  veh._inTrailer = true;
  veh._raceLocked = true;
  veh.npcDriven = false;
  veh._lightsOffUntilMounted = true;
  veh._npcMounted = false;

  if (veh.m) {
    veh.m.position.set(wx, wy, wz);
    veh.m.rotation.order = 'YXZ';
    veh.m.rotation.set(worldPitch, worldYaw, worldRoll);
  }
}

function syncAttachedBikes() {
  for (let i = 0; i < 3; i++) {
    if (_attachedBikes[i]) syncSingleAttachedBike(i);
  }
}

/* ===== Actualización visual de puerta trasera, pata de apoyo y luz interior ===== */
function applyDoorVisuals() {
  if (!_doorPivot) return;
  /* Curva suave S-curve al inicio y apoyo firme en tierra al final */
  const t = cl(_doorProgress, 0, 1);
  const eased = t * t * (3 - 2 * t);
  _doorPivot.rotation.x = DOOR_OPEN_ANGLE * eased;

  if (_rampFlap) {
    /* Desplegar la solapa al final de la apertura para alinear plana con la tierra */
    const flapAngle = Math.asin(cl((DECK_Y - 0.03) / RAMP_LEN, 0.05, 0.6));
    _rampFlap.rotation.x = flapAngle * eased;
  }

  if (_interiorLight) {
    const glow = cl((_doorProgress - 0.08) / 0.55, 0, 1);
    _interiorLight.visible = glow > 0.02;
    _interiorLight.intensity = glow * 1.45 * Math.PI;
  }
  if (_interiorStripMat) {
    _interiorStripMat.color.setHex(_doorProgress > 0.12 ? 0xfff8e7 : 0x9aa3b0);
  }
}

/* ===== API Pública del Tráiler ===== */
export function setDoorTarget(openFraction) {
  _doorTarget = cl(Number(openFraction) || 0, 0, 1);
}

export function setDoorOpen(open) {
  _doorTarget = open ? 1 : 0;
}

export function getDoorProgress() {
  return _doorProgress;
}

export function getDoorOpenFraction() {
  return _doorProgress;
}

export function isDoorOpen() {
  return _doorProgress >= 0.96;
}

export function setTrailerPose(x, y, z, yaw, pitch = 0, roll = 0) {
  _pose.x = Number.isFinite(x) ? x : _pose.x;
  _pose.y = Number.isFinite(y) ? y : getGroundBelowTrailer(_pose.x, _pose.z);
  _pose.z = Number.isFinite(z) ? z : _pose.z;
  _pose.yaw = Number.isFinite(yaw) ? wrapAng(yaw) : _pose.yaw;
  _pose.pitch = Number.isFinite(pitch) ? pitch : 0;
  _pose.roll = Number.isFinite(roll) ? roll : 0;
  applyRootTransform();
  syncAttachedBikes();
  syncParkedColliderState();
}

export function setTrailerWorldTransform(tf) {
  if (!tf) return;
  setTrailerPose(tf.x, tf.y, tf.z, tf.yaw, tf.pitch || 0, tf.roll || 0);
}

export function updateTrailerWheels(linearSpeed, dt) {
  if (!Number.isFinite(linearSpeed) || !Number.isFinite(dt)) return;
  _lastRoadSpeed = linearSpeed;
  _wheelsSpunThisFrame = true;
  if (Math.abs(linearSpeed) < 1e-4) return;
  _wheelAngle = (_wheelAngle + (linearSpeed / WHEEL_RADIUS) * dt) % (Math.PI * 2);
  for (let i = 0; i < _wheelSpins.length; i++) {
    _wheelSpins[i].rotation.x = _wheelAngle;
  }
}

export function attachBike(level, veh) {
  const idx = resolveBayIndex(level);
  if (!veh) return false;
  _attachedBikes[idx] = veh;
  syncSingleAttachedBike(idx);
  return true;
}

export function detachBike(level) {
  const idx = resolveBayIndex(level);
  const veh = _attachedBikes[idx];
  if (!veh) return null;
  _attachedBikes[idx] = null;
  veh._inTrailer = false;
  /* Mantener posición/altura actual sin teletransporte ni salto visual */
  return veh;
}

export function isBikeAttached(level) {
  const idx = resolveBayIndex(level);
  return !!_attachedBikes[idx];
}

export function claimBike(indexOrLevel) {
  const idx = resolveBayIndex(indexOrLevel);
  const veh = detachBike(idx + 1);
  const bay = BAY_DEFS[idx];
  const worldPose = localPointToWorld(bay.localX, DECK_Y, bay.localZ);
  return {
    index: idx,
    level: bay.level,
    vehType: bay.vehType,
    veh,
    mesh: veh ? veh.m : null,
    worldPos: worldPose,
    yaw: wrapAng(_pose.yaw + bay.localYaw),
    walkSide: bay.walkSide
  };
}

export function releaseBike(indexOrLevel, veh = null) {
  const idx = resolveBayIndex(indexOrLevel);
  if (veh) return attachBike(idx + 1, veh);
  return !!_attachedBikes[idx];
}

export function getLoadedBikeCount() {
  let count = 0;
  for (let i = 0; i < 3; i++) {
    if (_attachedBikes[i] && !_attachedBikes[i].destroyed) count++;
  }
  return count;
}

/* ===== Consultas de waypoints en mundo real y altura de piso/rampa ===== */
export function getRearLatchPose() {
  const standPt = localPointToWorld(0, 0, -HALF_L - 0.85);
  standPt.y = getGroundBelowTrailer(standPt.x, standPt.z, standPt.y);
  const latchPt = localPointToWorld(0, DECK_Y + 0.92, -HALF_L - 0.14);
  return {
    x: standPt.x,
    y: standPt.y,
    z: standPt.z,
    yaw: _pose.yaw, /* Mirando hacia +Z local = hacia la puerta trasera */
    latchX: latchPt.x,
    latchY: latchPt.y,
    latchZ: latchPt.z
  };
}

export function getStagingWaypoints(level) {
  const idx = resolveBayIndex(level);
  const bay = BAY_DEFS[idx];
  const faceInYaw = _pose.yaw;
  const faceOutYaw = wrapAng(_pose.yaw + Math.PI);

  const latch = getRearLatchPose();

  const rampBottom = localPointToWorld(bay.localX * 0.50, 0, -HALF_L - RAMP_LEN - 0.55);
  rampBottom.y = getGroundBelowTrailer(rampBottom.x, rampBottom.z, rampBottom.y);

  const rampTop = localPointToWorld(bay.localX * 0.65, DECK_Y, -HALF_L + 0.35);

  /* Posición del NPC parado al costado de la moto agarrando el manubrio */
  const npcSideDist = 0.54;
  const npcBikeLocalZ = 0.06;
  /* Como la moto mira a -Z local (localYaw = PI), +X moto = -X tráiler y +Z moto = -Z tráiler */
  const npcApproachLocalX = bay.localX - bay.walkSide * npcSideDist;
  const npcApproachLocalZ = bay.localZ - npcBikeLocalZ;
  const interiorApproach = localPointToWorld(npcApproachLocalX, DECK_Y, npcApproachLocalZ);

  const bikeSlot = localPointToWorld(bay.localX, DECK_Y, bay.localZ);

  const bikeExitFlat = localPointToWorld(bay.localX * 0.45, 0, -HALF_L - RAMP_LEN - 2.65);
  bikeExitFlat.y = getGroundBelowTrailer(bikeExitFlat.x, bikeExitFlat.z, bikeExitFlat.y);

  return {
    level: bay.level,
    index: bay.index,
    vehType: bay.vehType,
    walkSide: bay.walkSide,
    latch: {
      x: latch.x,
      y: latch.y,
      z: latch.z,
      yaw: latch.yaw,
      latchX: latch.latchX,
      latchY: latch.latchY,
      latchZ: latch.latchZ
    },
    rampBottom: { x: rampBottom.x, y: rampBottom.y, z: rampBottom.z, yaw: faceInYaw },
    rampTop: { x: rampTop.x, y: rampTop.y, z: rampTop.z, yaw: faceInYaw },
    interiorApproach: { x: interiorApproach.x, y: interiorApproach.y, z: interiorApproach.z, yaw: faceOutYaw },
    bikeSlot: { x: bikeSlot.x, y: bikeSlot.y, z: bikeSlot.z, yaw: faceOutYaw },
    bikeExitFlat: { x: bikeExitFlat.x, y: bikeExitFlat.y, z: bikeExitFlat.z, yaw: faceOutYaw },
    handlebarWalkOffset: {
      side: bay.walkSide,
      localX: bay.walkSide * npcSideDist,
      localZ: npcBikeLocalZ
    }
  };
}

export function getFloorHeightAt(worldX, worldZ) {
  if (!_rootGroup) return null;
  const loc = worldXZToLocal(worldX, worldZ, _floorLoc);
  const lx = loc.lx;
  const lz = loc.lz;

  /* Dentro de la plataforma del tráiler */
  if (Math.abs(lx) <= HALF_W - WALL_T + 0.04 && lz >= -HALF_L - 0.04 && lz <= HALF_L - WALL_T) {
    localPointToWorld(lx, DECK_Y, lz, _floorVec);
    return _floorVec.y;
  }

  /* Sobre la rampa trasera cuando está abierta */
  if (_doorProgress > 0.55 && Math.abs(lx) <= RAMP_W * 0.5 + 0.08 && lz < -HALF_L - 0.04 && lz >= -HALF_L - RAMP_LEN - 0.35) {
    const horizLen = RAMP_LEN * Math.cos(Math.asin(cl((DECK_Y - 0.03) / RAMP_LEN, 0.05, 0.6)));
    const t = cl((-HALF_L - lz) / Math.max(0.5, horizLen), 0, 1);
    const localY = DECK_Y * (1 - t);
    localPointToWorld(lx, localY, lz, _floorVec);
    const groundY = getGroundBelowTrailer(worldX, worldZ, _floorVec.y);
    return Math.max(groundY, _floorVec.y);
  }

  return null;
}

export function getOffroadTrailerFloorY(worldX, worldZ, refY = null) {
  if (!_inited || !_rootGroup || _ignoreFloorQuery > 0 || _doorProgress < 0.55) return null;
  const dx = worldX - _pose.x;
  const dz = worldZ - _pose.z;
  if (dx * dx + dz * dz > 42) return null;

  const loc = worldXZToLocal(worldX, worldZ, _floorLoc);
  const lx = loc.lx;
  const lz = loc.lz;

  /* Dentro de la plataforma del tráiler */
  if (Math.abs(lx) <= HALF_W - WALL_T + 0.04 && lz >= -HALF_L - 0.04 && lz <= HALF_L - WALL_T) {
    localPointToWorld(lx, DECK_Y, lz, _floorVec);
    return _floorVec.y;
  }

  /* Sobre la rampa trasera abierta */
  if (Math.abs(lx) <= RAMP_W * 0.5 + 0.08 && lz < -HALF_L - 0.04 && lz >= -HALF_L - RAMP_LEN - 0.35) {
    const horizLen = RAMP_LEN * Math.cos(Math.asin(cl((DECK_Y - 0.03) / RAMP_LEN, 0.05, 0.6)));
    const t = cl((-HALF_L - lz) / Math.max(0.5, horizLen), 0, 1);
    const localY = DECK_Y * (1 - t);
    localPointToWorld(lx, localY, lz, _floorVec);
    const groundY = getGroundBelowTrailer(worldX, worldZ, refY);
    return Math.max(groundY, _floorVec.y);
  }

  return null;
}

export function isPointInsideOffroadTrailer(worldX, worldZ, includeRamp = false) {
  if (!_inited || !_rootGroup) return false;
  const dx = worldX - _pose.x;
  const dz = worldZ - _pose.z;
  if (dx * dx + dz * dz > 45) return false;
  const loc = worldXZToLocal(worldX, worldZ, _floorLoc);
  const lx = loc.lx;
  const lz = loc.lz;
  const minZ = (includeRamp && _doorProgress >= 0.55) ? (-HALF_L - RAMP_LEN - 0.45) : (-HALF_L - 0.25);
  return Math.abs(lx) <= HALF_W && lz >= minZ && lz <= HALF_L;
}

function resolveCircleLocalAABB(loc, r, minX, minZ, maxX, maxZ) {
  const cx = cl(loc.lx, minX, maxX);
  const cz = cl(loc.lz, minZ, maxZ);
  const dx = loc.lx - cx;
  const dz = loc.lz - cz;
  const d2 = dx * dx + dz * dz;
  if (d2 >= r * r) return false;
  if (d2 > 1e-8) {
    const d = Math.sqrt(d2);
    loc.lx += (dx / d) * (r - d);
    loc.lz += (dz / d) * (r - d);
    return true;
  }
  const left = loc.lx - minX;
  const right = maxX - loc.lx;
  const back = loc.lz - minZ;
  const front = maxZ - loc.lz;
  const m = Math.min(left, right, back, front);
  if (m === left) loc.lx = minX - r;
  else if (m === right) loc.lx = maxX + r;
  else if (m === back) loc.lz = minZ - r;
  else loc.lz = maxZ + r;
  return true;
}

export function collideEntityWithTrailer(entity, radius = 0.42) {
  if (!_inited || !_rootGroup || !entity || _parkedCollidersActive) return false;
  if (entity._isOffroadTowTruck || entity._inTrailer || entity._inOffroadTrailer || entity._offroadStagingManaged) return false;
  const dist = Math.hypot(entity.x - _pose.x, entity.z - _pose.z);
  if (dist > HALF_L + radius + 3.0) return false;

  const loc = worldXZToLocal(entity.x, entity.z, _floorLoc);
  const origLx = loc.lx;
  const origLz = loc.lz;
  let hitAny = false;
  /* Paredes laterales (+X, -X) y pared frontal (+Z) */
  if (resolveCircleLocalAABB(loc, radius, HALF_W - 0.16, -HALF_L, HALF_W + 0.05, HALF_L)) hitAny = true;
  if (resolveCircleLocalAABB(loc, radius, -HALF_W - 0.05, -HALF_L, -HALF_W + 0.16, HALF_L)) hitAny = true;
  if (resolveCircleLocalAABB(loc, radius, -HALF_W, HALF_L - 0.22, HALF_W, HALF_L + 0.06)) hitAny = true;
  /* Portón trasero sólido cuando la rampa está cerrada */
  if (_doorProgress < 0.55) {
    if (resolveCircleLocalAABB(loc, radius, -HALF_W, -HALF_L - 0.12, HALF_W, -HALF_L + 0.16)) hitAny = true;
  }
  if (!hitAny) return false;

  const dlx = loc.lx - origLx;
  const dlz = loc.lz - origLz;
  const cs = Math.cos(_pose.yaw);
  const sn = Math.sin(_pose.yaw);
  const wx = cs * dlx + sn * dlz;
  const wz = -sn * dlx + cs * dlz;
  entity.x += wx;
  entity.z += wz;

  const wLen = Math.hypot(wx, wz);
  if (wLen > 1e-6) {
    const nx = wx / wLen;
    const nz = wz / wLen;
    const vn = (entity.vx || 0) * nx + (entity.vz || 0) * nz;
    if (vn < 0) {
      entity.vx -= vn * nx;
      entity.vz -= vn * nz;
    }
  }
  return true;
}

export function offroadTrailerActionNear() {
  if (!_inited || !_rootGroup) return null;
  const { G, P, SH, SEAT, runtime } = GameState;
  if (G.inside >= 0 || G.paused || G.busy || SH.open || SEAT.on || runtime.mOpen) return null;
  if (P.veh || P.passenger || P.enteringVeh || P.exitingVeh) return null;
  if (GameState.hooks?.isOffroadStagingActive?.() || GameState.hooks?.isOffroadConfrontationActive?.()) return null;

  const tt = GameState.hooks?.getOffroadTowTruck?.();
  const ttSpd = tt ? Math.hypot(tt.vx || 0, tt.vz || 0) : 0;
  if (ttSpd > 1.8 || Math.abs(_lastRoadSpeed) > 1.8) return null;

  const dx = P.x - _pose.x;
  const dz = P.z - _pose.z;
  if (dx * dx + dz * dz > 64) return null;

  const loc = worldXZToLocal(P.x, P.z, _floorLoc);
  const lx = loc.lx;
  const lz = loc.lz;
  const stolen = !!GameState.hooks?.isOffroadTrailerStolen?.();

  if (_doorProgress < 0.5) {
    if (Math.abs(lx) <= HALF_W + 0.9 && lz <= -HALF_L + 0.45 && lz >= -HALF_L - 2.65) {
      if (stolen) {
        return {
          type: 'offroadTrailerRamp',
          label: '🚪 ABRIR RAMPA DEL TRÁILER',
          run: () => {
            setDoorOpen(true);
            _snd('click');
            _say('🚪 Rampa del tráiler abierta. Entrá y elegí una moto.');
          }
        };
      }
      return {
        type: 'offroadTrailerRamp',
        label: '🔒 RAMPA DEL TRÁILER',
        run: () => {
          _snd('locked');
          _say('🔒 Robá la camioneta con el tráiler para abrir la rampa y sacar las motos.');
        }
      };
    }
  } else {
    if (Math.abs(lx) <= HALF_W + 1.15 && lz < -HALF_L - 1.45 && lz >= -HALF_L - RAMP_LEN - 2.1) {
      return {
        type: 'offroadTrailerRamp',
        label: '🚪 CERRAR RAMPA DEL TRÁILER',
        run: () => {
          setDoorOpen(false);
          _snd('click');
          _say('🚪 Cerrando rampa del tráiler.');
        }
      };
    }
  }
  return null;
}

export function claimStolenTrailerBike(veh) {
  if (!veh) return false;
  const bayIdx = _attachedBikes.indexOf(veh);
  if (bayIdx < 0) return false;
  detachBike(bayIdx + 1);

  veh._inTrailer = false;
  veh._inOffroadTrailer = false;
  veh._raceLocked = false;
  veh.npcDriven = false;
  veh._isOffroadRivalBike = false;
  veh._lightsOffUntilMounted = false;
  veh._npcMounted = false;
  veh._liftY = 0;
  veh._fromStolenTrailer = true;

  GameState.hooks?.onOffroadTrailerBikeStolen?.(veh);

  const { P } = GameState;
  P.doorAction = null;
  P.enteringVeh = {
    v: veh,
    phase: 'board',
    t: 0,
    waypoints: [],
    wpIdx: 0,
    doorSide: 'fl',
    armSide: 'L',
    startX: P.x,
    startY: P.y,
    startZ: P.z,
    startA: P.a
  };
  _snd('click');
  _say('🏍️ Sacaste la ' + (veh._raceCarLabel || 'moto') + ' del tráiler. ¡Acelerá para bajar por la rampa!');
  return true;
}

export function getBikeHandlebarWorldGrips(veh) {
  if (!veh) return null;
  const key = veh.isDragon ? 'dragon' : veh.isSupermoto ? 'supermoto' : 'moto';
  const sp = HANDLEBAR_SPECS[key] || HANDLEBAR_SPECS.moto;
  const a = veh.a || 0;
  const cs = Math.cos(a);
  const sn = Math.sin(a);
  const baseY = veh.y != null ? veh.y : getGroundBelowTrailer(veh.x, veh.z);
  const pitch = veh.pitch || 0;
  const steer = (veh.steerAngle || 0) * 0.55;
  const sC = Math.cos(steer);
  const sS = Math.sin(steer);

  const calcGrip = (sideSign) => {
    /* En local de la moto: +X izquierda (sideSign=+1), -X derecha (sideSign=-1), +Z adelante */
    const rx = sideSign * sp.gripX * sC;
    const rz = sp.gripZ - sideSign * sp.gripX * sS;
    const ry = sp.gripY - Math.sin(pitch) * rz;
    return {
      x: veh.x + cs * rx + sn * rz,
      y: baseY + ry,
      z: veh.z - sn * rx + cs * rz
    };
  };

  return {
    gripL: calcGrip(1),
    gripR: calcGrip(-1)
  };
}

/* ===== Objeto controlador retornado por getOffroadTrailer() ===== */
const _trailerHandle = {
  get group() { return _rootGroup; },
  get x() { return _pose.x; },
  get y() { return _pose.y; },
  get z() { return _pose.z; },
  get yaw() { return _pose.yaw; },
  get pitch() { return _pose.pitch; },
  get roll() { return _pose.roll; },
  get doorProgress() { return _doorProgress; },
  get doorTarget() { return _doorTarget; },
  get hitched() { return _hitched; },
  get towing() { return _towing; },
  specs: TRAILER_SPECS,
  defaultTruckPose: TRUCK_DEFAULT_POSE,
  getDefaultTruckPose() { return TRUCK_DEFAULT_POSE; },
  hitchLocalZ: HITCH_LOCAL_Z,
  hitchLocalY: HITCH_LOCAL_Y,
  axleLocalZ: AXLE_LOCAL_Z,
  wheelRadius: WHEEL_RADIUS,
  deckY: DECK_Y,
  width: BOX_W,
  halfWidth: HALF_W,
  length: BOX_L,
  rearLocalZ: -HALF_L,
  boxWidth: BOX_W,
  boxLength: BOX_L,
  rampLength: RAMP_LEN,
  setPose: setTrailerPose,
  setWorldTransform: setTrailerWorldTransform,
  updateWheels: updateTrailerWheels,
  setDoorOpen,
  setDoorTarget,
  getDoorProgress,
  isDoorOpen,
  setHitched(on) {
    _hitched = !!on;
  },
  setTowing(on) {
    _towing = !!on;
    syncParkedColliderState();
  },
  getHitchWorldPos(out = null) {
    return localPointToWorld(0, HITCH_LOCAL_Y, HITCH_LOCAL_Z, out);
  },
  getLoadedBikeCount,
  getAttachedBikes() {
    return _attachedBikes.slice();
  },
  isParkedAtPaddock: isTrailerParkedAtDefault,
  attachBike,
  detachBike,
  isBikeAttached,
  getRearLatchPose,
  getStagingWaypoints,
  getFloorHeightAt,
  getBikeHandlebarWorldGrips
};

export function getOffroadTrailer() {
  return _inited ? _trailerHandle : null;
}

/* ===== Ciclo de vida: init / update / reset ===== */
export function initOffroadTrailer(sceneOrDeps = null, maybeDeps = null) {
  let parent = WORLD_ROOT;
  let deps = maybeDeps;
  if (sceneOrDeps && typeof sceneOrDeps.add === 'function') {
    parent = sceneOrDeps;
  } else if (sceneOrDeps && typeof sceneOrDeps === 'object') {
    deps = sceneOrDeps;
    if (deps.parent && typeof deps.parent.add === 'function') parent = deps.parent;
  }
  if (deps && typeof deps.say === 'function') _say = deps.say;
  if (deps && typeof deps.snd === 'function') _snd = deps.snd;

  GameState.hooks = GameState.hooks || {};
  GameState.hooks.getOffroadTrailer = getOffroadTrailer;
  GameState.hooks.getOffroadTrailerFloorY = getOffroadTrailerFloorY;
  GameState.hooks.isPointInsideOffroadTrailer = isPointInsideOffroadTrailer;
  GameState.hooks.collideOffroadTrailer = collideEntityWithTrailer;
  GameState.hooks.offroadTrailerActionNear = offroadTrailerActionNear;
  GameState.hooks.claimStolenTrailerBike = claimStolenTrailerBike;
  GameState.hooks.isOffroadTrailerDoorOpen = () => _doorProgress >= 0.55;

  if (_inited && _rootGroup) {
    if (_rootGroup.parent !== parent) {
      parent.add(_rootGroup);
      _parentRoot = parent;
    }
    if (!_parkedCollidersActive && isTrailerParkedAtDefault()) {
      installParkedColliders();
    }
    return _trailerHandle;
  }

  _parentRoot = parent;
  _rootGroup = buildTrailerMesh();
  _parentRoot.add(_rootGroup);
  _inited = true;

  _pose.x = TRAILER_DEFAULT_POSE.x;
  _pose.z = TRAILER_DEFAULT_POSE.z;
  _pose.y = getGroundBelowTrailer(_pose.x, _pose.z);
  _pose.yaw = TRAILER_DEFAULT_POSE.yaw;
  _pose.pitch = 0;
  _pose.roll = 0;
  _doorProgress = 0;
  _doorTarget = 0;
  _hitched = true;
  _towing = false;
  _jackRetract = 1;
  _lastRoadSpeed = 0;
  if (_jackLeg) {
    _jackLeg.position.y = HITCH_LOCAL_Y - 0.06 + _jackRetract * 0.24;
  }

  applyRootTransform();
  applyDoorVisuals();
  installParkedColliders();

  if (GameState.world) {
    GameState.world.offroadTrailer = _trailerHandle;
  }
  return _trailerHandle;
}

export function updateOffroadTrailer(dt) {
  if (!_inited || !_rootGroup) return;
  const step = Math.min(Math.max(dt || 0, 0), 0.1);

  if (!_wheelsSpunThisFrame) {
    _lastRoadSpeed *= Math.exp(-8 * step);
    if (Math.abs(_lastRoadSpeed) < 0.02) _lastRoadSpeed = 0;
  }
  _wheelsSpunThisFrame = false;

  /* Animar apertura / cierre suave de la puerta trasera */
  if (Math.abs(_doorProgress - _doorTarget) > 1e-4) {
    const dir = _doorTarget > _doorProgress ? 1 : -1;
    _doorProgress = cl(_doorProgress + dir * DOOR_SPEED * step, 0, 1);
    if ((dir > 0 && _doorProgress > _doorTarget) || (dir < 0 && _doorProgress < _doorTarget)) {
      _doorProgress = _doorTarget;
    }
    applyDoorVisuals();
    syncParkedColliderState();
  }

  /* Retraer o apoyar pata delantera según estado de acople */
  const tgtJack = _hitched ? 1 : 0;
  if (_jackLeg && Math.abs(_jackRetract - tgtJack) > 1e-3) {
    _jackRetract += (tgtJack - _jackRetract) * (1 - Math.exp(-8 * step));
    _jackLeg.position.y = HITCH_LOCAL_Y - 0.06 + _jackRetract * 0.24;
  }

  /* Mantener estado de colisionadores sincronizado (desactiva paredes al subir a la camioneta) */
  syncParkedColliderState();

  /* Mantener motos estibadas sólidamente ancladas (corre después de updatePhysics) */
  syncAttachedBikes();
}

export function resetOffroadTrailer() {
  if (!_inited || !_rootGroup) return;
  _pose.x = TRAILER_DEFAULT_POSE.x;
  _pose.z = TRAILER_DEFAULT_POSE.z;
  _pose.y = getGroundBelowTrailer(_pose.x, _pose.z);
  _pose.yaw = TRAILER_DEFAULT_POSE.yaw;
  _pose.pitch = 0;
  _pose.roll = 0;
  _doorProgress = 0;
  _doorTarget = 0;
  _hitched = true;
  _towing = false;
  _jackRetract = 1;
  _wheelAngle = 0;
  _lastRoadSpeed = 0;
  for (let i = 0; i < _wheelSpins.length; i++) {
    _wheelSpins[i].rotation.x = 0;
  }
  if (_jackLeg) {
    _jackLeg.position.y = HITCH_LOCAL_Y - 0.06 + 0.24;
  }
  applyRootTransform();
  applyDoorVisuals();
  installParkedColliders();
  syncAttachedBikes();
}

export const resetTrailer = resetOffroadTrailer;

export function disposeOffroadTrailer() {
  clearAllParkedColliders();
  _attachedBikes[0] = _attachedBikes[1] = _attachedBikes[2] = null;
  if (_rootGroup) {
    disposeObj(_rootGroup);
    _rootGroup = null;
  }
  _doorPivot = null;
  _rampFlap = null;
  _jackLeg = null;
  _interiorLight = null;
  _interiorStripMat = null;
  _wheelSpins = [];
  _inited = false;
}
