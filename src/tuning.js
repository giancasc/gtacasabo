/* ===== src/tuning.js — Taller Los Diablos Custom: personalización completa, Pay'n'Spray y persistencia ===== */
import { GameState, registerResetHandler } from './state.js';
import { Cam, hl, peuGlow } from './graphics.js';
import { snd } from './audio.js';
import { say } from './ui.js';
import { _nightFrontMats } from './entities/shared.js';

/* Encuadre (metros, relativo al elevador) y ángulos cinematográficos por categoría */
const CAM_DEFAULT = { x: 3.5, y: 1.8, z: -2.6, mx: 0, my: 0.7, mz: 0 };
const CAM_PRESETS = {
  Pintura:    { x: 3.5,  y: 1.85, z: -2.6, mx: 0,    my: 0.72, mz: 0 },
  Motor:      { x: 3.6,  y: 1.65, z: -1.9, mx: 0.5,  my: 0.75, mz: 0 },
  Turbo:      { x: 3.3,  y: 1.55, z: -2.4, mx: 0.2,  my: 0.65, mz: 0 },
  Suspensión: { x: 1.4,  y: 0.92, z: -3.0, mx: 0,    my: 0.45, mz: 0 },
  Neón:       { x: 2.6,  y: 0.85, z: -2.8, mx: 0,    my: 0.35, mz: 0 },
  Llantas:    { x: 1.5,  y: 0.88, z: -2.9, mx: 0.25, my: 0.42, mz: 0 },
  Luces:      { x: 3.7,  y: 1.15, z: -1.6, mx: 0.8,  my: 0.62, mz: 0 },
  Alerón:     { x: -3.2, y: 1.65, z: -2.4, mx: -0.7, my: 0.82, mz: 0 }
};
const RUMBO = Math.PI / 2;
const DURA = 2.6; /* segundos que tarda en entrar al elevador */
const STORAGE_KEY = 'gtac_tuning_v1';

/* HP máximo por tipo (alineado con _VEH_HIT_SPECS en ballistics.js) */
const MAX_HP_BY_TYPE = {
  bus: 210, truck: 145, yukon: 145,
  rolls: 130, bentley: 130,
  pagani: 125,
  cle53: 120, sl_r129: 120, bmw_m1: 120, corvette: 120, huracan: 120,
  saveiro: 115,
  lambo: 105, electric: 105, car: 105, patrol: 105, honda_acty: 105,
  porsche_911_dakar: 130, buggy_baja: 120, ford_f150_raptor: 160, toyota_hilux_dakar: 155,
  yamaha_raptor_700: 75, canam_outlander_1000: 90,
  moto: 55, bike: 55
};

const VEHICLE_LABELS = {
  car: 'Auto Deportivo', car_sport: 'Peugeot 208 WRX', patrol: 'Citroën C-Elysée Policía',
  lambo: 'Mercedes-AMG CLE / Lambo', huracan: 'Lamborghini Huracán',
  electric: 'Superauto Eléctrico', yukon: 'Brabus G 800 SUV',
  bentley: 'Bentley Continental GT', rolls: 'Rolls-Royce',
  saveiro: 'VW Saveiro G5', cle53: 'Mercedes-AMG CLE 53',
  sl_r129: 'Mercedes SL R129', pagani: 'Pagani Zonda',
  bmw_m1: 'BMW M1 E26', corvette: 'Chevrolet Corvette',
  honda_acty: 'Honda Acty Kei Truck', truck: 'Camioneta Pickup',
  bus: 'Ómnibus CUTCSA', moto: 'Moto', bike: 'Bicicleta BMX',
  kamikaze: 'Moto Kamikaze', dragon: 'Moto Dragon',
  gsxr: 'Suzuki GSX-R', ducati: 'Ducati Panigale V4 S', supermoto: 'Supermoto',
  porsche_911_dakar: 'Porsche 911 Dakar', buggy_baja: 'Buggy Baja Tubular',
  ford_f150_raptor: 'Ford F-150 Raptor', toyota_hilux_dakar: 'Toyota Hilux 4x4 Dakar',
  yamaha_raptor_700: 'Yamaha Raptor 700R', canam_outlander_1000: 'Can-Am Outlander 1000',
  ktm_450_sxf: 'KTM 450 SX-F', honda_crf450_rally: 'Honda CRF450 Rally'
};

/* ===== Catálogos de personalización (precios balanceados con economía GTA Cerro) ===== */
const PAINTS = [
  { id: 'original',           n: 'Original',            finish: 'original',    tag: 'Fábrica',  hex: null,     price: 0 },
  /* Metálicos */
  { id: 'negro_onix',         n: 'Negro Ónix',          finish: 'metallic',    tag: 'Metálico', hex: 0x111318, spec: 0x6b7485, shine: 105, price: 300 },
  { id: 'blanco_perla',       n: 'Blanco Perla',        finish: 'metallic',    tag: 'Metálico', hex: 0xf0f2f6, spec: 0xffffff, shine: 112, price: 350 },
  { id: 'rojo_diablo',        n: 'Rojo Diablo',         finish: 'metallic',    tag: 'Metálico', hex: 0xc8102e, spec: 0xff8c98, shine: 102, price: 400 },
  { id: 'azul_casabo',        n: 'Azul Casabó',         finish: 'metallic',    tag: 'Metálico', hex: 0x1456d9, spec: 0x8ebaff, shine: 105, price: 400 },
  { id: 'plata_mercurio',     n: 'Plata Mercurio',      finish: 'metallic',    tag: 'Metálico', hex: 0xbac3cc, spec: 0xffffff, shine: 118, price: 400 },
  { id: 'verde_esmeralda',    n: 'Verde Esmeralda',     finish: 'metallic',    tag: 'Metálico', hex: 0x108a4c, spec: 0x7ef0b2, shine: 104, price: 450 },
  { id: 'dorado_imperial',    n: 'Dorado Imperial',     finish: 'metallic',    tag: 'Metálico', hex: 0xd8a31a, spec: 0xfff0aa, shine: 120, price: 550 },
  /* Mate */
  { id: 'negro_mate',         n: 'Negro Mate',          finish: 'matte',       tag: 'Mate',     hex: 0x15161a, spec: 0x0b0b0d, shine: 8,   price: 500 },
  { id: 'gris_nardo',         n: 'Gris Nardo Mate',     finish: 'matte',       tag: 'Mate',     hex: 0x6e7680, spec: 0x16181c, shine: 10,  price: 550 },
  { id: 'verde_militar',      n: 'Verde Militar Mate',  finish: 'matte',       tag: 'Mate',     hex: 0x3d4d35, spec: 0x121510, shine: 8,   price: 550 },
  { id: 'rojo_sangre_mate',   n: 'Rojo Sangre Mate',    finish: 'matte',       tag: 'Mate',     hex: 0x7c131f, spec: 0x1c080a, shine: 10,  price: 600 },
  /* Perlado */
  { id: 'naranja_sunset',     n: 'Naranja Sunset',      finish: 'pearlescent', tag: 'Perlado',  hex: 0xff5518, spec: 0xffe266, em: 0x330f04, shine: 126, price: 700 },
  { id: 'violeta_medianoche', n: 'Violeta Medianoche',  finish: 'pearlescent', tag: 'Perlado',  hex: 0x6e24e0, spec: 0xff6ee0, em: 0x20083e, shine: 132, price: 750 },
  { id: 'cian_electrico',     n: 'Cian Eléctrico',      finish: 'pearlescent', tag: 'Perlado',  hex: 0x00b8d4, spec: 0xb8ffff, em: 0x042834, shine: 132, price: 750 },
  { id: 'rosa_neon',          n: 'Rosa Vice',           finish: 'pearlescent', tag: 'Perlado',  hex: 0xe81e88, spec: 0xffb8ff, em: 0x300620, shine: 132, price: 750 },
  { id: 'camaleon',           n: 'Camaleón Turquesa',   finish: 'pearlescent', tag: 'Perlado',  hex: 0x12c89e, spec: 0x9c72ff, em: 0x082628, shine: 136, price: 900 }
];

const ENGINES = [
  { id: 0, n: 'Stock',                  desc: 'Rendimiento de fábrica',             engineMul: 1.00, accelMul: 1.00, topMul: 1.00, price: 0 },
  { id: 1, n: 'Stage 1 · Repro ECU',    desc: '+14% aceleración · +8% vel. máx.',   engineMul: 1.12, accelMul: 1.14, topMul: 1.08, price: 800 },
  { id: 2, n: 'Stage 2 · Admisión',     desc: '+28% aceleración · +16% vel. máx.',  engineMul: 1.24, accelMul: 1.28, topMul: 1.16, price: 1800 },
  { id: 3, n: 'Stage 3 · Forjado Pro',  desc: '+44% aceleración · +25% vel. máx.',  engineMul: 1.38, accelMul: 1.44, topMul: 1.25, price: 3500 }
];

const TURBOS = [
  { id: 0, n: 'Stock',            desc: 'Aspirado normal',                  accelMul: 1.00, topMul: 1.00, price: 0 },
  { id: 1, n: 'Turbo Calle',      desc: '+10% aceleración · +6% vel. máx.', accelMul: 1.10, topMul: 1.06, price: 1200 },
  { id: 2, n: 'Turbo Deportivo',  desc: '+20% aceleración · +12% vel. máx.',accelMul: 1.20, topMul: 1.12, price: 2600 }
];

const SUSPENSIONS = [
  { id: 'stock',   n: 'Stock',              desc: 'Altura original',                     suspOffset: 0,      gripMul: 1.00, price: 0 },
  { id: 'sport',   n: 'Deportiva',          desc: '-5.5 cm · +12% agarre en curvas',     suspOffset: -0.055, gripMul: 1.12, price: 700 },
  { id: 'stanced', n: 'Stanced / Planchada',desc: '-10 cm · +16% agarre · bien al piso', suspOffset: -0.10,  gripMul: 1.16, price: 1100 },
  { id: 'offroad', n: 'Off-Road / Alta',    desc: '+11 cm · +8% agarre · todoterreno',   suspOffset: 0.11,   gripMul: 1.08, price: 900 }
];

const NEONS = [
  { id: 'off',      n: 'Apagado',         hex: null,      swatch: null,      price: 0 },
  { id: 'cyan',     n: 'Cyan',            hex: 0x00f0ff,  swatch: '#00f0ff', price: 500 },
  { id: 'magenta',  n: 'Magenta',         hex: 0xff1ae6,  swatch: '#ff1ae6', price: 500 },
  { id: 'rojo',     n: 'Rojo',            hex: 0xff1a2b,  swatch: '#ff1a2b', price: 500 },
  { id: 'verde',    n: 'Verde',           hex: 0x1aff4a,  swatch: '#1aff4a', price: 500 },
  { id: 'dorado',   n: 'Dorado',          hex: 0xffc400,  swatch: '#ffc400', price: 550 },
  { id: 'blanco',   n: 'Blanco',          hex: 0xe8f6ff,  swatch: '#e8f6ff', price: 450 },
  { id: 'arcoiris', n: 'Arcoíris RGB',    hex: 'rainbow', swatch: 'linear-gradient(135deg,#ff2a55,#ffd000,#00f080,#00c8ff,#b84dff)', price: 950 }
];

const RIMS = [
  { id: 'original',     n: 'Original',          desc: 'Llantas de fábrica',        hex: null,     gripMul: 1.00, price: 0 },
  { id: 'negro_brillo', n: 'Negro Gloss Sport', desc: '+6% agarre deportivo',      hex: 0x17191f, gripMul: 1.06, price: 350 },
  { id: 'blanco_rally', n: 'Blanco Rally',      desc: '+7% agarre deportivo',      hex: 0xedf1f6, gripMul: 1.07, price: 400 },
  { id: 'bronce_jdm',   n: 'Bronce JDM',        desc: '+8% agarre deportivo',      hex: 0x9e6c3b, gripMul: 1.08, price: 500 },
  { id: 'dorado_bbs',   n: 'Dorado BBS',        desc: '+9% agarre deportivo',      hex: 0xd8a624, gripMul: 1.09, price: 550 },
  { id: 'rojo_racing',  n: 'Rojo Racing',       desc: '+9% agarre deportivo',      hex: 0xd81a28, gripMul: 1.09, price: 550 },
  { id: 'cian_drift',   n: 'Cian Drift',        desc: '+10% agarre deportivo',     hex: 0x00d4e8, gripMul: 1.10, price: 600 },
  { id: 'cromo_pro',    n: 'Cromo Pro',         desc: '+12% agarre máximo',        hex: 0xdce4ee, gripMul: 1.12, price: 650 }
];

const LIGHTS = [
  { id: 'stock',   n: 'Stock / Halógeno', desc: 'Luz cálida original',    hex: null,     swatch: '#fff3d4', price: 0 },
  { id: 'xenon',   n: 'Xenón Frío',       desc: '8000K blanco azulado',   hex: 0x9ce8ff, swatch: '#9ce8ff', price: 450 },
  { id: 'ambar',   n: 'Ámbar Rally',      desc: 'Amarillo dorado rally',  hex: 0xffaa18, swatch: '#ffaa18', price: 450 },
  { id: 'violeta', n: 'Violeta',          desc: 'Ópticas ultravioleta',   hex: 0xb84dff, swatch: '#b84dff', price: 600 },
  { id: 'verde',   n: 'Verde',            desc: 'Ópticas verde neón',     hex: 0x2eff78, swatch: '#2eff78', price: 600 }
];

const SPOILERS = [
  { id: 'none',  n: 'Ninguno',      desc: 'Sin alerón trasero',               price: 0 },
  { id: 'lip',   n: 'Lip',          desc: 'Lip deportivo discreto en baúl',   price: 450 },
  { id: 'gt',    n: 'GT Wing',      desc: 'Alerón GT con soportes dobles',    price: 850 },
  { id: 'drift', n: 'Drift Wing',   desc: 'Alerón alto doble plano aero',     price: 1250 }
];

const CATEGORIES = [
  { id: 'Pintura',    icon: '🎨', label: 'Pintura' },
  { id: 'Motor',      icon: '⚙️', label: 'Motor' },
  { id: 'Turbo',      icon: '🔥', label: 'Turbo' },
  { id: 'Suspensión', icon: '🛞', label: 'Suspensión' },
  { id: 'Neón',       icon: '💡', label: 'Neón' },
  { id: 'Llantas',    icon: '⭕', label: 'Llantas' },
  { id: 'Luces',      icon: '🔦', label: 'Luces' },
  { id: 'Alerón',     icon: '🏎️', label: 'Alerón' }
];

/* ===== Estado del módulo ===== */
let auto = null;
let panel = null;
let armado = true;
let paso = 0;
let desde = null;
let curCategory = null;
let garageBaseY = 0;
let camCur = { ...CAM_DEFAULT };
let _keyHandler = null;
let _neonTex = null;
let _storageCache = null;

const _tunedVehicles = new Set();
const _tmpCol = new THREE.Color();
const _tmpMatInv = new THREE.Matrix4();
const _tmpMatRel = new THREE.Matrix4();
const _tmpBox = new THREE.Box3();
const _tmpVec = new THREE.Vector3();

/* ===== Helpers generales de vehículo ===== */
function getVehicleKey(v) {
  if (!v) return 'car';
  if (v.bike) return 'bike';
  if (v.model) return String(v.model);
  if (v.isSupermoto) return 'supermoto';
  if (v.isDucati) return 'ducati';
  if (v.isGsxr) return 'gsxr';
  if (v.isDragon) return 'dragon';
  if (v.isKamikaze) return 'kamikaze';
  if (v.isHondaActy) return 'honda_acty';
  if (v.type === 'car' && v.sport) return 'car_sport';
  return v.type || 'car';
}

function getVehicleLabel(v) {
  return VEHICLE_LABELS[getVehicleKey(v)] || 'Vehículo';
}

function isTwoWheel(v) {
  return !!(v && (v.bike || v.type === 'moto' || v.isKamikaze || v.isDragon || v.isGsxr || v.isDucati || v.isSupermoto));
}

function supportsSpoiler(v) {
  return !!(v && !isTwoWheel(v) && !v.isQuad && v.type !== 'yamaha_raptor_700' && v.type !== 'canam_outlander_1000' && v.type !== 'bus');
}

function getMaxHp(v) {
  if (!v) return 105;
  if (v.bike) return MAX_HP_BY_TYPE.bike;
  return MAX_HP_BY_TYPE[v.type] || 105;
}

const esPieza = o => {
  for (; o; o = o.parent) {
    if (o.userData && (o.userData.tuning || o.userData.isDecal || o.userData.isShadowProxy)) return true;
  }
  return false;
};

const isWheelObj = (o, stopAt) => {
  for (; o && o !== stopAt; o = o.parent) {
    if ((o.userData && o.userData.wheelRig) || o.name === '__wSpin' || o.name === '__wSteer') return true;
  }
  return false;
};

function getBodyMeshes(v) {
  const list = [];
  if (!v || !v.m) return list;
  v.m.traverse(o => {
    if (o.isMesh && o.geometry && !esPieza(o) && !isWheelObj(o, v.m)) list.push(o);
  });
  return list;
}

/* ===== Persistencia en localStorage (gtac_tuning_v1) ===== */
function loadStore() {
  if (_storageCache) return _storageCache;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        _storageCache = parsed;
        return _storageCache;
      }
    }
  } catch (_) {}
  _storageCache = {};
  return _storageCache;
}

function saveStore() {
  if (!_storageCache) return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(_storageCache));
  } catch (_) {}
}

function makeDefaultRecord() {
  return {
    paint: 'original',
    engine: 0,
    turbo: 0,
    susp: 'stock',
    neon: 'off',
    rim: 'original',
    light: 'stock',
    spoiler: 'none',
    owned: {
      paint: ['original'],
      engine: [0],
      turbo: [0],
      susp: ['stock'],
      neon: ['off'],
      rim: ['original'],
      light: ['stock'],
      spoiler: ['none']
    }
  };
}

function getRecord(vehKey, createIfMissing = false) {
  const store = loadStore();
  let rec = store[vehKey];
  if (!rec) {
    if (!createIfMissing) return null;
    rec = makeDefaultRecord();
    store[vehKey] = rec;
  }
  if (!rec.owned || typeof rec.owned !== 'object') rec.owned = makeDefaultRecord().owned;
  const defs = makeDefaultRecord().owned;
  for (const k in defs) {
    if (!Array.isArray(rec.owned[k])) rec.owned[k] = defs[k].slice();
    if (!rec.owned[k].includes(defs[k][0])) rec.owned[k].push(defs[k][0]);
  }
  return rec;
}

function isOwned(rec, slot, id) {
  if (!rec || !rec.owned || !Array.isArray(rec.owned[slot])) return id === 'original' || id === 'stock' || id === 'off' || id === 'none' || id === 0;
  return rec.owned[slot].includes(id);
}

function markOwned(rec, slot, id) {
  if (!rec.owned[slot]) rec.owned[slot] = [];
  if (!rec.owned[slot].includes(id)) rec.owned[slot].push(id);
}

/* ===== Garantizar estructura v._tuning ===== */
function ensureTuningObj(v) {
  if (!v._tuning || typeof v._tuning !== 'object') {
    v._tuning = {
      engineStage: 0,
      engineMul: 1.0,
      accelMul: 1.0,
      topMul: 1.0,
      suspOffset: 0,
      gripMul: 1.0,
      paintId: 'original',
      turboStage: 0,
      suspId: 'stock',
      neonId: 'off',
      rimId: 'original',
      rimColor: null,
      lightId: 'stock',
      lightColor: null,
      spoilerId: 'none'
    };
  }
  return v._tuning;
}

function recomputeGripMul(v) {
  const t = ensureTuningObj(v);
  const sSpec = SUSPENSIONS.find(s => s.id === t.suspId) || SUSPENSIONS[0];
  const rSpec = RIMS.find(r => r.id === t.rimId) || RIMS[0];
  t.gripMul = Math.round(sSpec.gripMul * rSpec.gripMul * 1000) / 1000;
}

function recomputePowerMul(v) {
  const t = ensureTuningObj(v);
  const eSpec = ENGINES.find(e => e.id === t.engineStage) || ENGINES[0];
  const tbSpec = TURBOS.find(tb => tb.id === t.turboStage) || TURBOS[0];
  t.engineMul = eSpec.engineMul;
  t.accelMul = Math.round(eSpec.accelMul * tbSpec.accelMul * 1000) / 1000;
  t.topMul = Math.round(eSpec.topMul * tbSpec.topMul * 1000) / 1000;
}

/* ===== Caja local del vehículo (independiente de posición/rotación mundial) ===== */
function computeLocalVehicleBounds(v) {
  const fallback = isTwoWheel(v)
    ? { minX: -0.35, maxX: 0.35, minY: 0, maxY: 1.15, minZ: -0.95, maxZ: 0.95 }
    : { minX: -0.92, maxX: 0.92, minY: 0, maxY: 1.42, minZ: -2.15, maxZ: 2.15 };
  if (!v || !v.m) return fallback;
  v.m.updateMatrixWorld(true);
  _tmpMatInv.copy(v.m.matrixWorld).invert();
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  v.m.traverse(o => {
    if (!o.isMesh || !o.geometry || !o.visible || esPieza(o)) return;
    if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
    if (!o.geometry.boundingBox) return;
    _tmpMatRel.multiplyMatrices(_tmpMatInv, o.matrixWorld);
    _tmpBox.copy(o.geometry.boundingBox).applyMatrix4(_tmpMatRel);
    if (!Number.isFinite(_tmpBox.min.x)) return;
    if (_tmpBox.min.x < minX) minX = _tmpBox.min.x;
    if (_tmpBox.min.y < minY) minY = _tmpBox.min.y;
    if (_tmpBox.min.z < minZ) minZ = _tmpBox.min.z;
    if (_tmpBox.max.x > maxX) maxX = _tmpBox.max.x;
    if (_tmpBox.max.y > maxY) maxY = _tmpBox.max.y;
    if (_tmpBox.max.z > maxZ) maxZ = _tmpBox.max.z;
  });
  if (!Number.isFinite(minX) || maxZ - minZ < 0.3) return fallback;
  return { minX, maxX, minY, maxY, minZ, maxZ };
}

/* =====================================================================
 * 1. PINTURA (Metálico / Mate / Perlado + disposal completo sin fugas GPU)
 * ===================================================================== */
function disposePaintClones(v) {
  const p = v && v._pintura;
  if (!p) return;
  if (Array.isArray(p.partes)) {
    for (let i = 0; i < p.partes.length; i++) {
      const q = p.partes[i];
      if (q.o) {
        q.o.geometry = q.g;
        q.o.material = q.m;
      }
    }
  }
  if (Array.isArray(p.clonedGeos)) {
    for (let i = 0; i < p.clonedGeos.length; i++) {
      try { p.clonedGeos[i].dispose(); } catch (_) {}
    }
    p.clonedGeos.length = 0;
  }
  if (Array.isArray(p.clonedMats)) {
    for (let i = 0; i < p.clonedMats.length; i++) {
      try { p.clonedMats[i].dispose(); } catch (_) {}
    }
    p.clonedMats.length = 0;
  }
}

function buildPaintCache(v) {
  const area = {};
  const partes = [];
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const rev = v.m._detailRev || 0;
  for (const o of getBodyMeshes(v)) {
    const m = o.material;
    if (!m || Array.isArray(m) || m.transparent || m.isMeshBasicMaterial || (m.userData && m.userData.nc)) continue;
    if (m === hl || m === peuGlow || _nightFrontMats.indexOf(m) >= 0) continue;
    const g = o.geometry;
    const p = g.attributes && g.attributes.position;
    if (!p) continue;
    const col = m.vertexColors ? g.attributes.color : null;
    const ix = g.index;
    const claves = [];
    const n = ix ? ix.count : p.count;
    for (let i = 0; i + 2 < n; i += 3) {
      const i0 = ix ? ix.getX(i) : i;
      const i1 = ix ? ix.getX(i + 1) : i + 1;
      const i2 = ix ? ix.getX(i + 2) : i + 2;
      a.fromBufferAttribute(p, i0);
      b.fromBufferAttribute(p, i1);
      c.fromBufferAttribute(p, i2);
      const s = b.sub(a).cross(c.sub(a)).length();
      const k = col
        ? `${col.getX(i0).toFixed(2)},${col.getY(i0).toFixed(2)},${col.getZ(i0).toFixed(2)}`
        : (m.color ? m.color.getHexString() : 'ffffff');
      area[k] = (area[k] || 0) + s;
      claves.push([k, i0, i1, i2]);
    }
    partes.push({ o, g, m, claves, col: !!col });
  }
  const top = Object.keys(area).sort((x, y) => area[y] - area[x])[0];
  v._pintura = {
    rev,
    top,
    partes: top ? partes.filter(q => q.claves.some(k => k[0] === top)) : [],
    clonedGeos: [],
    clonedMats: []
  };
}

function makeFinishMaterial(baseMat, paintSpec, useVertexColors) {
  const isMate = paintSpec.finish === 'matte';
  const isPearl = paintSpec.finish === 'pearlescent';
  const mat = new THREE.MeshPhongMaterial({
    map: baseMat.map || null,
    color: useVertexColors ? 0xffffff : paintSpec.hex,
    vertexColors: !!useVertexColors,
    specular: new THREE.Color(paintSpec.spec != null ? paintSpec.spec : (isMate ? 0x0c0c0e : 0x8892a0)),
    shininess: paintSpec.shine != null ? paintSpec.shine : (isMate ? 8 : isPearl ? 130 : 105),
    emissive: new THREE.Color(paintSpec.em != null ? paintSpec.em : 0x000000),
    emissiveIntensity: isPearl ? 0.45 : 0,
    side: baseMat.side != null ? baseMat.side : THREE.FrontSide
  });
  mat.name = baseMat.name || 'tuning_paint';
  return mat;
}

function applyPaint(v, paintId) {
  if (!v || !v.m) return;
  const spec = PAINTS.find(p => p.id === paintId) || PAINTS[0];
  const t = ensureTuningObj(v);
  t.paintId = spec.id;
  v.color = spec.hex == null ? 'Original' : spec.hex;

  const curRev = v.m._detailRev || 0;
  if (v._pintura && v._pintura.rev !== curRev) {
    disposePaintClones(v);
    v._pintura = null;
  }
  if (!v._pintura) buildPaintCache(v);
  disposePaintClones(v);

  if (spec.finish === 'original' || spec.hex == null) return;

  const nuevo = new THREE.Color(spec.hex);
  const p = v._pintura;
  for (let i = 0; i < p.partes.length; i++) {
    const q = p.partes[i];
    if (q.col) {
      const g = q.g.clone();
      const col = g.attributes.color;
      for (let j = 0; j < q.claves.length; j++) {
        const clv = q.claves[j];
        if (clv[0] === p.top) {
          col.setXYZ(clv[1], nuevo.r, nuevo.g, nuevo.b);
          col.setXYZ(clv[2], nuevo.r, nuevo.g, nuevo.b);
          col.setXYZ(clv[3], nuevo.r, nuevo.g, nuevo.b);
        }
      }
      col.needsUpdate = true;
      q.o.geometry = g;
      p.clonedGeos.push(g);
      const fm = makeFinishMaterial(q.m, spec, true);
      q.o.material = fm;
      p.clonedMats.push(fm);
    } else {
      const fm = makeFinishMaterial(q.m, spec, false);
      q.o.material = fm;
      p.clonedMats.push(fm);
    }
  }
}

/* =====================================================================
 * 2. MOTOR & 3. TURBO & 4. SUSPENSIÓN
 * ===================================================================== */
function applyEngine(v, engineId) {
  const spec = ENGINES.find(e => e.id === engineId) || ENGINES[0];
  const t = ensureTuningObj(v);
  t.engineStage = spec.id;
  recomputePowerMul(v);
}

function applyTurbo(v, turboId) {
  const spec = TURBOS.find(e => e.id === turboId) || TURBOS[0];
  const t = ensureTuningObj(v);
  t.turboStage = spec.id;
  recomputePowerMul(v);
}

function applySuspension(v, suspId) {
  const spec = SUSPENSIONS.find(s => s.id === suspId) || SUSPENSIONS[0];
  const t = ensureTuningObj(v);
  t.suspId = spec.id;
  t.suspOffset = spec.suspOffset;
  recomputeGripMul(v);
  /* Forzar re-posicionamiento en physics.js incluso si el vehículo estaba marcado como idleParked */
  v._placed = false;
}

/* =====================================================================
 * 5. NEÓN (Underglow emisivo + tiras laterales, disposal limpio + RGB)
 * ===================================================================== */
function getNeonTexture() {
  if (_neonTex) return _neonTex;
  const size = 128;
  const cvs = document.createElement('canvas');
  cvs.width = size;
  cvs.height = size;
  const ctx = cvs.getContext('2d');
  const cx = size * 0.5, cy = size * 0.5;
  const grad = ctx.createRadialGradient(cx, cy, size * 0.08, cx, cy, size * 0.5);
  grad.addColorStop(0.0, 'rgba(255,255,255,0.95)');
  grad.addColorStop(0.45, 'rgba(255,255,255,0.58)');
  grad.addColorStop(0.78, 'rgba(255,255,255,0.16)');
  grad.addColorStop(1.0, 'rgba(255,255,255,0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(cvs);
  tex.colorSpace = THREE.SRGBColorSpace;
  _neonTex = tex;
  return tex;
}

function disposeTuningGroup(v, propName) {
  const grp = v && v[propName];
  if (!grp) return;
  if (grp.parent) grp.parent.remove(grp);
  const geos = new Set();
  const mats = new Set();
  grp.traverse(o => {
    if (o.isMesh) {
      if (o.geometry) geos.add(o.geometry);
      if (o.material) {
        if (Array.isArray(o.material)) {
          for (let i = 0; i < o.material.length; i++) if (o.material[i]) mats.add(o.material[i]);
        } else {
          mats.add(o.material);
        }
      }
    }
  });
  for (const g of geos) { try { g.dispose(); } catch (_) {} }
  for (const m of mats) { try { m.dispose(); } catch (_) {} }
  v[propName] = null;
}

function applyNeon(v, neonId) {
  if (!v || !v.m) return;
  const spec = NEONS.find(n => n.id === neonId) || NEONS[0];
  const t = ensureTuningObj(v);
  t.neonId = spec.id;

  disposeTuningGroup(v, '_neonGroup');
  if (spec.id === 'off' || spec.hex == null) return;

  const bb = computeLocalVehicleBounds(v);
  const twoW = isTwoWheel(v);
  const w = Math.max(twoW ? 0.55 : 1.45, Math.min(2.6, bb.maxX - bb.minX));
  const l = Math.max(twoW ? 1.35 : 2.9, Math.min(9.5, bb.maxZ - bb.minZ));
  const cx = (bb.minX + bb.maxX) * 0.5;
  const cz = (bb.minZ + bb.maxZ) * 0.5;

  const grp = new THREE.Group();
  grp.name = '__tuningNeon';
  grp.userData.tuning = true;
  grp.userData.isRainbow = spec.hex === 'rainbow';

  const initColor = spec.hex === 'rainbow' ? 0x00f0ff : spec.hex;

  /* Plano de halo suave proyectado sobre el suelo debajo del chasis */
  const planeGeo = new THREE.PlaneGeometry(w + (twoW ? 0.75 : 1.15), l + (twoW ? 0.65 : 1.05));
  const planeMat = new THREE.MeshBasicMaterial({
    map: getNeonTexture(),
    color: initColor,
    transparent: true,
    opacity: 0.78,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
    toneMapped: false
  });
  const plane = new THREE.Mesh(planeGeo, planeMat);
  plane.rotation.x = -Math.PI / 2;
  plane.position.set(cx, 0.045, cz);
  plane.renderOrder = 2;
  grp.add(plane);

  /* Tiras LED físicas bajo zócalos / paragolpes */
  const tubeMat = new THREE.MeshBasicMaterial({
    color: initColor,
    toneMapped: false
  });
  const sideLen = l * 0.58;
  const sideGeo = new THREE.BoxGeometry(0.055, 0.032, sideLen);
  const sideX = (w * 0.5) - (twoW ? 0.10 : 0.14);
  for (const s of [-1, 1]) {
    const strip = new THREE.Mesh(sideGeo, tubeMat);
    strip.position.set(cx + s * sideX, 0.15, cz);
    grp.add(strip);
  }
  if (!twoW) {
    const endW = w * 0.68;
    const endGeo = new THREE.BoxGeometry(endW, 0.032, 0.055);
    const frontStrip = new THREE.Mesh(endGeo, tubeMat);
    frontStrip.position.set(cx, 0.15, bb.maxZ - 0.18);
    const rearStrip = new THREE.Mesh(endGeo, tubeMat);
    rearStrip.position.set(cx, 0.15, bb.minZ + 0.18);
    grp.add(frontStrip, rearStrip);
  }

  grp.userData.mats = [planeMat, tubeMat];
  v.m.add(grp);
  v._neonGroup = grp;
}

/* =====================================================================
 * 6. LLANTAS (Tinte de aros/rayos + bonus de agarre deportivo)
 * ===================================================================== */
function disposeRimClones(v) {
  const rt = v && v._rimTune;
  if (!rt) return;
  if (rt.origMeshes) {
    for (let i = 0; i < rt.origMeshes.length; i++) {
      const item = rt.origMeshes[i];
      if (item.o) {
        item.o.geometry = item.g;
        item.o.material = item.m;
      }
    }
  }
  if (rt.clonedGeos) {
    for (let i = 0; i < rt.clonedGeos.length; i++) {
      try { rt.clonedGeos[i].dispose(); } catch (_) {}
    }
  }
  if (rt.clonedMats) {
    for (let i = 0; i < rt.clonedMats.length; i++) {
      try { rt.clonedMats[i].dispose(); } catch (_) {}
    }
  }
  if (rt.accentMeshes) {
    for (let i = 0; i < rt.accentMeshes.length; i++) {
      const m = rt.accentMeshes[i];
      if (m.parent) m.parent.remove(m);
      if (m.geometry) try { m.geometry.dispose(); } catch (_) {}
      if (m.material) try { m.material.dispose(); } catch (_) {}
    }
  }
  v._rimTune = null;
}

function applyRimTint(v, rimId) {
  if (!v || !v.m) return;
  const spec = RIMS.find(r => r.id === rimId) || RIMS[0];
  const t = ensureTuningObj(v);
  t.rimId = spec.id;
  t.rimColor = spec.hex;
  recomputeGripMul(v);

  disposeRimClones(v);
  if (spec.id === 'original' || spec.hex == null) return;

  const wheels = v.m.wheels;
  if (!Array.isArray(wheels) || !wheels.length) return;

  const origMeshes = [];
  const clonedGeos = [];
  const clonedMats = [];
  const accentMeshes = [];
  const rimCol = new THREE.Color(spec.hex);
  const rimSpecCol = new THREE.Color(spec.hex).lerp(new THREE.Color(0xffffff), 0.55);

  let tintedAny = false;

  for (let wi = 0; wi < wheels.length; wi++) {
    const wh = wheels[wi];
    const spin = wh && (wh.spin || wh.susp);
    if (!spin) continue;
    const rad = wh.radius || 0.36;
    const rimMaxR = rad * 0.74;
    let wheelTinted = false;

    spin.updateMatrixWorld(true);
    _tmpMatInv.copy(spin.matrixWorld).invert();

    spin.traverse(o => {
      if (!o.isMesh || !o.geometry || esPieza(o)) return;
      const mat = o.material;
      if (!mat) return;

      const mats = Array.isArray(mat) ? mat : [mat];
      const firstNm = ((mats[0] && mats[0].name) || '').toLowerCase();

      /* Caso 1: malla combinada con vertexColors -> colorear vértices interiores (aro/rayos), dejar goma intacta */
      if (!Array.isArray(mat) && mat.vertexColors && o.geometry.attributes && o.geometry.attributes.color) {
        const pos = o.geometry.attributes.position;
        if (!pos) return;
        _tmpMatRel.multiplyMatrices(_tmpMatInv, o.matrixWorld);
        const g = o.geometry.clone();
        const cAttr = g.attributes.color;
        let hitVerts = 0;
        for (let k = 0; k < pos.count; k++) {
          _tmpVec.fromBufferAttribute(pos, k).applyMatrix4(_tmpMatRel);
          const distR = Math.hypot(_tmpVec.y, _tmpVec.z);
          if (distR <= rimMaxR) {
            cAttr.setXYZ(k, rimCol.r, rimCol.g, rimCol.b);
            hitVerts++;
          }
        }
        if (hitVerts > 0) {
          cAttr.needsUpdate = true;
          const mClone = new THREE.MeshPhongMaterial({
            color: 0xffffff,
            vertexColors: true,
            specular: rimSpecCol,
            shininess: 95,
            side: mat.side != null ? mat.side : THREE.FrontSide
          });
          origMeshes.push({ o, g: o.geometry, m: o.material });
          o.geometry = g;
          o.material = mClone;
          clonedGeos.push(g);
          clonedMats.push(mClone);
          wheelTinted = true;
          tintedAny = true;
        } else {
          g.dispose();
        }
        return;
      }

      /* Caso 2: sub-mallas separadas -> identificar aro/rayos por nombre, luminancia o radio */
      if (/tire|tyre|rubber|goma|neumatico/.test(firstNm) && !/rim|alloy|wheel|spoke|hub/.test(firstNm)) return;

      const isNamedRim = /rim|alloy|spoke|chrome|silver|gold|hub|caliper|bbs/.test(firstNm);
      let isBright = false;
      if (!Array.isArray(mat) && mat.color) {
        const lum = mat.color.r * 0.299 + mat.color.g * 0.587 + mat.color.b * 0.114;
        if (lum > 0.16) isBright = true;
      }
      let isInnerPart = false;
      if (!isNamedRim && !isBright) {
        if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
        if (o.geometry.boundingBox) {
          _tmpMatRel.multiplyMatrices(_tmpMatInv, o.matrixWorld);
          _tmpBox.copy(o.geometry.boundingBox).applyMatrix4(_tmpMatRel);
          const maxR = Math.max(
            Math.abs(_tmpBox.min.y), Math.abs(_tmpBox.max.y),
            Math.abs(_tmpBox.min.z), Math.abs(_tmpBox.max.z)
          );
          if (maxR > 0.04 && maxR <= rad * 0.84) isInnerPart = true;
        }
      }

      if (isNamedRim || isBright || isInnerPart) {
        origMeshes.push({ o, g: o.geometry, m: o.material });
        if (Array.isArray(mat)) {
          const newArr = mat.map(sm => {
            const sn = ((sm && sm.name) || '').toLowerCase();
            if (/tire|tyre|rubber|goma/.test(sn)) return sm;
            const cm = new THREE.MeshPhongMaterial({
              map: sm.map || null,
              color: rimCol.clone(),
              specular: rimSpecCol.clone(),
              shininess: 98,
              side: sm.side != null ? sm.side : THREE.FrontSide
            });
            clonedMats.push(cm);
            return cm;
          });
          o.material = newArr;
        } else {
          const cm = new THREE.MeshPhongMaterial({
            map: mat.map || null,
            color: rimCol.clone(),
            specular: rimSpecCol.clone(),
            shininess: 98,
            side: mat.side != null ? mat.side : THREE.FrontSide
          });
          o.material = cm;
          clonedMats.push(cm);
        }
        wheelTinted = true;
        tintedAny = true;
      }
    });

    /* Fallback limpio si un GLB de rueda es una sola malla oscura texturada sin sub-partes */
    if (!wheelTinted) {
      const ringGeo = new THREE.RingGeometry(rad * 0.24, rad * 0.62, 16);
      const ringMat = new THREE.MeshPhongMaterial({
        color: rimCol.clone(),
        specular: rimSpecCol.clone(),
        shininess: 110,
        side: THREE.DoubleSide
      });
      const sideSign = (wh.baseX || 0) >= 0 ? 1 : -1;
      const offsetX = isTwoWheel(v) ? 0.095 : 0.145;
      const sides = isTwoWheel(v) ? [-1, 1] : [sideSign];
      for (let sIdx = 0; sIdx < sides.length; sIdx++) {
        const ring = new THREE.Mesh(ringGeo, ringMat);
        ring.rotation.y = sides[sIdx] > 0 ? Math.PI / 2 : -Math.PI / 2;
        ring.position.x = sides[sIdx] * offsetX;
        ring.userData.tuning = true;
        spin.add(ring);
        accentMeshes.push(ring);
      }
      tintedAny = true;
    }
  }

  if (tintedAny) {
    v._rimTune = { origMeshes, clonedGeos, clonedMats, accentMeshes };
  }
}

/* =====================================================================
 * 7. LUCES (Tintado de ópticas delanteras + v._tuning.lightColor)
 * ===================================================================== */
function disposeLightTune(v) {
  const lt = v && v._lightTune;
  if (!lt) return;
  if (lt.origMeshes) {
    for (let i = 0; i < lt.origMeshes.length; i++) {
      const item = lt.origMeshes[i];
      if (item.o) item.o.material = item.m;
    }
  }
  if (lt.clonedMats) {
    for (let i = 0; i < lt.clonedMats.length; i++) {
      try { lt.clonedMats[i].dispose(); } catch (_) {}
    }
  }
  v._lightTune = null;
  disposeTuningGroup(v, '_lightGlowGroup');
  /* Permitir que vehicleLights.js resincronice los materiales restaurados */
  if (v) v._hlMatsInit = false;
}

function isHeadlightMaterial(mat, v) {
  if (!mat) return false;
  if (mat === hl || mat === peuGlow || _nightFrontMats.indexOf(mat) >= 0) return true;
  if (v && v._hlMats) {
    if (v._hlMats.hl && v._hlMats.hl.indexOf(mat) >= 0) return true;
    if (v._hlMats.nf && v._hlMats.nf.indexOf(mat) >= 0) return true;
    if (v._hlMats.glow && v._hlMats.glow.indexOf(mat) >= 0) return true;
  }
  const nm = (mat.name || '').toLowerCase();
  if (/tail|rear|brake|stop|back|red/.test(nm)) return false;
  return /headlight|head_light|frontfog|headlens|drl|faro|frontlight|highbeam|lowbeam/.test(nm);
}

function applyHeadlightTint(v, lightId) {
  if (!v || !v.m) return;
  const spec = LIGHTS.find(l => l.id === lightId) || LIGHTS[0];
  const t = ensureTuningObj(v);
  t.lightId = spec.id;
  t.lightColor = spec.hex;

  disposeLightTune(v);
  if (spec.id === 'stock' || spec.hex == null) return;

  const col = new THREE.Color(spec.hex);
  const origMeshes = [];
  const clonedMats = [];
  const matCache = new Map();

  const cloneOptic = (sm) => {
    if (matCache.has(sm)) return matCache.get(sm);
    const cm = sm.clone();
    if (cm.color) cm.color.copy(col);
    if (cm.emissive) cm.emissive.copy(col);
    cm.emissiveIntensity = 1.15;
    matCache.set(sm, cm);
    clonedMats.push(cm);
    return cm;
  };

  v.m.traverse(o => {
    if (!o.isMesh || !o.material || esPieza(o)) return;
    if (Array.isArray(o.material)) {
      let hit = false;
      const next = o.material.map(sm => {
        if (isHeadlightMaterial(sm, v)) {
          hit = true;
          return cloneOptic(sm);
        }
        return sm;
      });
      if (hit) {
        origMeshes.push({ o, m: o.material });
        o.material = next;
      }
    } else if (isHeadlightMaterial(o.material, v)) {
      origMeshes.push({ o, m: o.material });
      o.material = cloneOptic(o.material);
    }
  });

  v._lightTune = { origMeshes, clonedMats, hex: spec.hex };

  /* Halo frontal sutil sobre los faros para que el tinte luzca nítido en el taller y de noche */
  const bb = computeLocalVehicleBounds(v);
  const twoW = isTwoWheel(v);
  const glowGrp = new THREE.Group();
  glowGrp.name = '__tuningLightGlow';
  glowGrp.userData.tuning = true;
  const glowMat = new THREE.MeshBasicMaterial({
    map: getNeonTexture(),
    color: spec.hex,
    transparent: true,
    opacity: 0.65,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
    toneMapped: false
  });
  const glowSize = twoW ? 0.34 : 0.44;
  const glowGeo = new THREE.PlaneGeometry(glowSize, glowSize * 0.72);
  const hy = bb.minY + (bb.maxY - bb.minY) * (twoW ? 0.68 : 0.48);
  const hz = bb.maxZ + 0.03;
  const halfW = (bb.maxX - bb.minX) * 0.5;
  const xs = twoW ? [0] : [-halfW * 0.68, halfW * 0.68];
  for (let i = 0; i < xs.length; i++) {
    const gMesh = new THREE.Mesh(glowGeo, glowMat);
    gMesh.position.set(xs[i], hy, hz);
    gMesh.renderOrder = 3;
    glowGrp.add(gMesh);
  }
  glowGrp.userData.mat = glowMat;
  v.m.add(glowGrp);
  v._lightGlowGroup = glowGrp;
}

/* =====================================================================
 * 8. ALERÓN (Procedural anclado al baúl, desactivado en motos/bicis/bus)
 * ===================================================================== */
function sampleTrunkAnchor(v, bb) {
  const w = bb.maxX - bb.minX;
  const h = bb.maxY - bb.minY;
  const l = bb.maxZ - bb.minZ;
  const cx = (bb.minX + bb.maxX) * 0.5;
  const zMinBand = bb.minZ + l * 0.03;
  const zMaxBand = bb.minZ + l * 0.22;
  const xLimit = w * 0.34;

  let bestY = -Infinity;
  let sumZ = 0, cnt = 0;

  v.m.updateMatrixWorld(true);
  _tmpMatInv.copy(v.m.matrixWorld).invert();
  v.m.traverse(o => {
    if (!o.isMesh || !o.geometry || !o.visible || esPieza(o) || isWheelObj(o, v.m)) return;
    const m = o.material;
    if (m && !Array.isArray(m) && (m.transparent || (m.userData && m.userData.nc))) return;
    const pos = o.geometry.attributes && o.geometry.attributes.position;
    if (!pos) return;
    _tmpMatRel.multiplyMatrices(_tmpMatInv, o.matrixWorld);
    const step = Math.max(1, Math.floor(pos.count / 600));
    for (let i = 0; i < pos.count; i += step) {
      _tmpVec.fromBufferAttribute(pos, i).applyMatrix4(_tmpMatRel);
      if (_tmpVec.z >= zMinBand && _tmpVec.z <= zMaxBand && Math.abs(_tmpVec.x - cx) <= xLimit) {
        if (_tmpVec.y > bestY) bestY = _tmpVec.y;
        if (_tmpVec.y >= bb.minY + h * 0.35) {
          sumZ += _tmpVec.z;
          cnt++;
        }
      }
    }
  });

  const fallbackY = bb.minY + h * 0.66;
  const anchorY = Number.isFinite(bestY)
    ? Math.max(bb.minY + h * 0.40, Math.min(bb.maxY - 0.02, bestY))
    : fallbackY;
  const anchorZ = cnt > 0
    ? Math.max(bb.minZ + 0.08, Math.min(bb.minZ + l * 0.16, sumZ / cnt))
    : (bb.minZ + Math.min(0.28, l * 0.07));
  return { x: cx, y: anchorY, z: anchorZ, width: w };
}

function applySpoiler(v, spoilerId) {
  if (!v || !v.m) return;
  const t = ensureTuningObj(v);
  disposeTuningGroup(v, '_spoilerGroup');

  if (!supportsSpoiler(v)) {
    t.spoilerId = 'none';
    return;
  }

  const spec = SPOILERS.find(s => s.id === spoilerId) || SPOILERS[0];
  t.spoilerId = spec.id;
  if (spec.id === 'none') return;

  const bb = computeLocalVehicleBounds(v);
  const anchor = sampleTrunkAnchor(v, bb);
  const spanW = Math.max(1.25, Math.min(2.05, anchor.width * 0.88));

  const grp = new THREE.Group();
  grp.name = '__tuningSpoiler';
  grp.userData.tuning = true;
  grp.position.set(anchor.x, anchor.y, anchor.z);

  const carbonMat = new THREE.MeshPhongMaterial({
    color: 0x16181e,
    specular: 0x5c6472,
    shininess: 92
  });
  const accentMat = new THREE.MeshPhongMaterial({
    color: 0xc8102e,
    specular: 0xff8898,
    shininess: 100
  });

  if (spec.id === 'lip') {
    /* Lip deportivo compacto pegado al borde trasero del baúl */
    const bladeGeo = new THREE.BoxGeometry(spanW * 0.88, 0.055, 0.17);
    const blade = new THREE.Mesh(bladeGeo, carbonMat);
    blade.position.set(0, 0.025, 0.01);
    blade.rotation.x = 0.22;
    blade.castShadow = true;
    grp.add(blade);

    const trimGeo = new THREE.BoxGeometry(spanW * 0.84, 0.016, 0.03);
    const trim = new THREE.Mesh(trimGeo, accentMat);
    trim.position.set(0, 0.055, -0.06);
    grp.add(trim);
  } else if (spec.id === 'gt') {
    /* GT Wing: soportes dobles + ala ancha + endplates */
    const wingY = 0.24;
    const strutGeo = new THREE.BoxGeometry(0.045, wingY + 0.04, 0.16);
    const strutX = spanW * 0.26;
    for (const s of [-1, 1]) {
      const st = new THREE.Mesh(strutGeo, carbonMat);
      st.position.set(s * strutX, wingY * 0.5 - 0.01, 0.02);
      st.rotation.x = -0.18;
      st.castShadow = true;
      grp.add(st);
    }

    const bladeGeo = new THREE.BoxGeometry(spanW, 0.042, 0.26);
    const blade = new THREE.Mesh(bladeGeo, carbonMat);
    blade.position.set(0, wingY, -0.02);
    blade.rotation.x = 0.12;
    blade.castShadow = true;
    grp.add(blade);

    const endGeo = new THREE.BoxGeometry(0.028, 0.14, 0.30);
    for (const s of [-1, 1]) {
      const ep = new THREE.Mesh(endGeo, carbonMat);
      ep.position.set(s * (spanW * 0.5 + 0.01), wingY, -0.02);
      ep.castShadow = true;
      grp.add(ep);
      const stripeGeo = new THREE.BoxGeometry(0.032, 0.028, 0.28);
      const stripe = new THREE.Mesh(stripeGeo, accentMat);
      stripe.position.set(s * (spanW * 0.5 + 0.012), wingY - 0.04, -0.02);
      grp.add(stripe);
    }
  } else if (spec.id === 'drift') {
    /* Drift Wing Pro: soportes altos agresivos + doble ala + grandes endplates */
    const wingY = 0.38;
    const strutGeo = new THREE.BoxGeometry(0.042, wingY + 0.05, 0.18);
    const strutX = spanW * 0.30;
    for (const s of [-1, 1]) {
      const st = new THREE.Mesh(strutGeo, carbonMat);
      st.position.set(s * strutX, wingY * 0.5 - 0.01, 0.03);
      st.rotation.x = -0.24;
      st.castShadow = true;
      grp.add(st);
    }

    const mainW = spanW * 1.08;
    const mainGeo = new THREE.BoxGeometry(mainW, 0.044, 0.28);
    const mainBlade = new THREE.Mesh(mainGeo, carbonMat);
    mainBlade.position.set(0, wingY, -0.03);
    mainBlade.rotation.x = 0.15;
    mainBlade.castShadow = true;
    grp.add(mainBlade);

    const upperGeo = new THREE.BoxGeometry(mainW * 0.96, 0.028, 0.14);
    const upperBlade = new THREE.Mesh(upperGeo, accentMat);
    upperBlade.position.set(0, wingY + 0.085, -0.10);
    upperBlade.rotation.x = 0.24;
    upperBlade.castShadow = true;
    grp.add(upperBlade);

    const endGeo = new THREE.BoxGeometry(0.03, 0.24, 0.38);
    for (const s of [-1, 1]) {
      const ep = new THREE.Mesh(endGeo, carbonMat);
      ep.position.set(s * (mainW * 0.5 + 0.012), wingY + 0.03, -0.05);
      ep.rotation.x = 0.08;
      ep.castShadow = true;
      grp.add(ep);
    }
  }

  v.m.add(grp);
  v._spoilerGroup = grp;
}

/* =====================================================================
 * 9. REPARAR AUTO (Pay'n'Spray: HP, fuego, pinchaduras, vidrios, 1-2★)
 * ===================================================================== */
function getRepairQuote(v) {
  const P = GameState.P;
  const maxHp = getMaxHp(v);
  const curHp = v.hp != null ? v.hp : maxHp;
  const dmgFrac = Math.max(0, Math.min(1, (maxHp - curHp) / maxHp));
  const flats = v._flatCount || 0;
  const glass = !!v._glassBroken;
  const fire = !!v.burning || !!v.destroyed;
  const want = P.want | 0;
  const canClearWant = want === 1 || want === 2;
  const needsRepair = dmgFrac > 0.02 || flats > 0 || glass || fire;

  if (!needsRepair && !canClearWant) {
    return { needed: false, cost: 0, dmgFrac, flats, glass, fire, canClearWant, want };
  }
  let cost = 120;
  if (needsRepair) {
    cost = Math.round(120 + dmgFrac * 180 + flats * 35 + (glass ? 40 : 0) + (fire ? 90 : 0));
  }
  if (canClearWant) {
    cost = Math.max(cost, want === 2 ? 300 : 180) + (needsRepair ? want * 60 : 0);
  }
  cost = Math.min(550, Math.round(cost / 10) * 10);
  return { needed: true, cost, dmgFrac, flats, glass, fire, canClearWant, want };
}

function repairVehicle(v) {
  if (!v) return false;
  const P = GameState.P;
  const q = getRepairQuote(v);
  if (!q.needed) {
    snd('click');
    say('✨ Tu vehículo ya está impecable');
    return false;
  }
  if ((P.money | 0) < q.cost) {
    snd('locked');
    say('💸 Necesitás $' + q.cost + ' para reparar');
    return false;
  }
  P.money = (P.money | 0) - q.cost;

  /* Restaurar HP, fuego y estado de destrucción */
  const maxHp = getMaxHp(v);
  v.hp = maxHp;
  v.burning = false;
  v._burnT = 0;
  v.destroyed = false;

  /* Restaurar neumáticos pinchados */
  v._flatCount = 0;
  v._flatPull = 0;
  if (v.m && Array.isArray(v.m.wheels)) {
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

  /* Restaurar vidrios rotos, marcas de quemadura y ocultar impactos de bala adheridos */
  v._glassBroken = false;
  v._glassHits = 0;
  if (v.m) {
    v.m.traverse(o => {
      if (!o.isMesh) return;
      if (o.userData && o.userData.isDecal) {
        o.visible = false;
        return;
      }
      if (o.userData && o.userData._clonedForBurn && o.material) {
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        for (let i = 0; i < mats.length; i++) {
          if (mats[i].color) mats[i].color.multiplyScalar(1 / 0.22);
          if (mats[i].emissive) mats[i].emissive.setHex(0x000000);
        }
        o.userData._clonedForBurn = false;
      }
      if (!o.visible && o.material && !esPieza(o)) {
        const mat = Array.isArray(o.material) ? o.material[0] : o.material;
        const nm = ((mat && mat.name) || '').toLowerCase();
        if (/glass|window|vidrio/.test(nm) || (mat && mat.transparent && mat.opacity < 0.75)) {
          o.visible = true;
        }
      }
    });
  }

  /* Re-aplicar pintura actual por si el vehículo tenía marcas de quemadura */
  if (v._tuning && v._tuning.paintId) {
    applyPaint(v, v._tuning.paintId);
  }

  /* Pay'n'Spray: limpia nivel de búsqueda 1★ y 2★ */
  let msg = '🔧 ¡Vehículo reparado al 100%!';
  if (P.want === 1 || P.want === 2) {
    P.want = 0;
    P.wantTimer = 0;
    msg = '🔧 ¡Reparado! La policía perdió tu rastro';
  } else if (P.want >= 3) {
    msg = '🔧 ¡Vehículo reparado! (3★: la policía sigue buscándote)';
  }

  snd('hydraulic');
  snd('cash');
  say(msg);
  return true;
}

/* =====================================================================
 * Aplicación completa y persistencia por vehículo
 * ===================================================================== */
function applyRecordToVehicle(v, rec) {
  if (!v || !v.m) return;
  const r = rec || makeDefaultRecord();
  ensureTuningObj(v);
  applyPaint(v, r.paint || 'original');
  applyEngine(v, r.engine | 0);
  applyTurbo(v, r.turbo | 0);
  applySuspension(v, r.susp || 'stock');
  applyNeon(v, r.neon || 'off');
  applyRimTint(v, r.rim || 'original');
  applyHeadlightTint(v, r.light || 'stock');
  applySpoiler(v, r.spoiler || 'none');
  v._tuningAppliedRev = v.m._detailRev || 0;
  v._tuningAppliedKey = getVehicleKey(v);
  _tunedVehicles.add(v);
}

export function applySavedTuning(veh, force = false) {
  if (!veh || !veh.m) return false;
  const key = getVehicleKey(veh);
  const rec = getRecord(key, false);
  if (!rec) return false;
  const curRev = veh.m._detailRev || 0;
  if (!force && veh._tuningAppliedKey === key && veh._tuningAppliedRev === curRev) {
    return true;
  }
  applyRecordToVehicle(veh, rec);
  return true;
}

/* =====================================================================
 * Compra / Equipado de ítems con verificación de plata y SFX válidos
 * ===================================================================== */
function selectUpgrade(slot, item, applyFn) {
  if (!auto) return;
  const P = GameState.P;
  const key = getVehicleKey(auto);
  const rec = getRecord(key, true);
  const owned = isOwned(rec, slot, item.id) || (item.price || 0) <= 0;

  if (!owned) {
    if ((P.money | 0) < item.price) {
      snd('locked');
      say('💸 Te faltan $' + (item.price - (P.money | 0)) + ' para ' + item.n);
      renderMenu(curCategory);
      return;
    }
    P.money = (P.money | 0) - item.price;
    markOwned(rec, slot, item.id);
    snd('cash');
    if (slot === 'susp') snd('hydraulic');
    say('✔ Comprado e instalado: ' + item.n + ' (-$' + item.price + ')');
  } else {
    snd(slot === 'susp' ? 'hydraulic' : 'click');
  }

  rec[slot] = item.id;
  saveStore();
  applyFn(auto, item.id);
  auto._tuningAppliedRev = auto.m ? (auto.m._detailRev || 0) : 0;
  auto._tuningAppliedKey = key;
  _tunedVehicles.add(auto);
  renderMenu(curCategory);
}

/* =====================================================================
 * Interfaz de Usuario del Taller (Los Diablos Custom)
 * ===================================================================== */
function formatMoney(n) {
  return '$' + Math.max(0, Math.floor(n || 0)).toLocaleString('es-UY');
}

function renderMenu(carpeta) {
  if (!panel || !auto) return;
  curCategory = carpeta || null;
  panel.textContent = '';

  const P = GameState.P;
  const money = P.money | 0;
  const vehKey = getVehicleKey(auto);
  const rec = getRecord(vehKey, false) || makeDefaultRecord();
  const t = ensureTuningObj(auto);
  const fontStack = 'var(--ui-font, system-ui, -apple-system, Segoe UI, sans-serif)';

  /* Banner superior */
  const header = document.createElement('div');
  header.style.cssText = `padding:12px 14px;background:linear-gradient(135deg,#b3261e 0%,#7a1310 100%);border-bottom:2px solid #ff5a36;font-family:${fontStack};`;
  const titleRow = document.createElement('div');
  titleRow.style.cssText = 'display:flex;justify-content:space-between;align-items:center;gap:8px;';
  const title = document.createElement('div');
  title.style.cssText = 'font-style:italic;font-weight:900;font-size:17px;letter-spacing:0.6px;color:#fff;text-shadow:0 1px 3px #000a;';
  title.textContent = 'LOS DIABLOS CUSTOM';
  const cashBadge = document.createElement('div');
  cashBadge.style.cssText = 'padding:3px 8px;border-radius:4px;background:#0008;border:1px solid #4ade8066;color:#4ade80;font-weight:800;font-size:13px;white-space:nowrap;';
  cashBadge.textContent = formatMoney(money);
  titleRow.append(title, cashBadge);

  const vehSub = document.createElement('div');
  vehSub.style.cssText = 'margin-top:4px;font-size:11px;color:#ffd8d0;font-weight:600;display:flex;justify-content:space-between;';
  vehSub.textContent = getVehicleLabel(auto);
  header.append(titleRow, vehSub);
  panel.appendChild(header);

  /* Sub-cabecera de categoría + barras de estado rápidas */
  const sub = document.createElement('div');
  sub.style.cssText = `padding:7px 14px;background:#0c0e13;border-bottom:1px solid #ffffff1a;font:700 11px ${fontStack};letter-spacing:1px;color:#cbd5e1;display:flex;justify-content:space-between;align-items:center;`;
  const subLeft = document.createElement('span');
  subLeft.textContent = carpeta ? carpeta.toUpperCase() : 'CATEGORÍAS';
  const subRight = document.createElement('span');
  subRight.style.cssText = 'color:#94a3b8;font-weight:600;letter-spacing:0;';
  const maxHp = getMaxHp(auto);
  const hpPct = Math.round(Math.max(0, Math.min(100, ((auto.hp != null ? auto.hp : maxHp) / maxHp) * 100)));
  subRight.textContent = `HP ${hpPct}% · Stage ${t.engineStage}${t.turboStage > 0 ? ' · TURBO' : ''}`;
  sub.append(subLeft, subRight);
  panel.appendChild(sub);

  const makeRow = ({ label, desc, swatch, rightText, rightColor, badgeText, badgeBg, active, disabled, onClick }) => {
    const b = document.createElement(onClick && !disabled ? 'button' : 'div');
    b.style.cssText = `display:flex;justify-content:space-between;align-items:center;gap:8px;width:100%;box-sizing:border-box;padding:9px 14px;border:0;border-bottom:1px solid #ffffff16;background:${active ? '#ffffff18' : 'transparent'};color:${disabled ? '#64748b' : '#f8fafc'};font-family:${fontStack};text-align:left;cursor:${onClick && !disabled ? 'pointer' : 'default'};transition:background 0.1s;`;

    const left = document.createElement('div');
    left.style.cssText = 'display:flex;flex-direction:column;gap:2px;min-width:0;flex:1;';
    const topL = document.createElement('div');
    topL.style.cssText = 'font-size:13.5px;font-weight:700;display:flex;align-items:center;gap:6px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;';
    topL.textContent = (active ? '✔ ' : '') + label;
    left.appendChild(topL);
    if (desc) {
      const subL = document.createElement('div');
      subL.style.cssText = 'font-size:11px;font-weight:500;color:#94a3b8;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;';
      subL.textContent = desc;
      left.appendChild(subL);
    }
    b.appendChild(left);

    const right = document.createElement('div');
    right.style.cssText = 'display:flex;align-items:center;gap:7px;flex-shrink:0;';
    if (swatch) {
      const sw = document.createElement('span');
      sw.style.cssText = `width:18px;height:18px;border-radius:4px;border:1px solid #ffffff88;background:${swatch};display:inline-block;box-shadow:0 0 6px #0006;`;
      right.appendChild(sw);
    }
    if (badgeText) {
      const bd = document.createElement('span');
      bd.style.cssText = `padding:2px 6px;border-radius:3px;font-size:10px;font-weight:800;letter-spacing:0.4px;background:${badgeBg || '#334155'};color:#fff;`;
      bd.textContent = badgeText;
      right.appendChild(bd);
    }
    if (rightText != null) {
      const rt = document.createElement('span');
      rt.style.cssText = `font-size:12.5px;font-weight:800;color:${rightColor || '#e2e8f0'};`;
      rt.textContent = rightText;
      right.appendChild(rt);
    }
    b.appendChild(right);

    if (onClick && !disabled) {
      b.onclick = onClick;
      b.onpointerenter = () => { b.style.background = '#ffffff2b'; };
      b.onpointerleave = () => { b.style.background = active ? '#ffffff18' : 'transparent'; };
    }
    panel.appendChild(b);
    return b;
  };

  /* Menú principal de categorías */
  if (!carpeta) {
    /* Pay'n'Spray: Reparar Auto destacado arriba */
    const rq = getRepairQuote(auto);
    const repairDesc = !rq.needed
      ? 'Chapa, motor, vidrios y neumáticos OK'
      : [
          rq.dmgFrac > 0.02 ? `Daño ${Math.round(rq.dmgFrac * 100)}%` : null,
          rq.fire ? 'Fuego' : null,
          rq.flats > 0 ? `${rq.flats} pinchada(s)` : null,
          rq.glass ? 'Vidrios rotos' : null,
          rq.canClearWant ? `Limpia ${rq.want}★ policía` : null
        ].filter(Boolean).join(' · ');

    makeRow({
      label: '🔧 Reparar Auto',
      desc: repairDesc,
      badgeText: rq.canClearWant ? `-${rq.want}★` : null,
      badgeBg: '#2563eb',
      rightText: rq.needed ? formatMoney(rq.cost) : 'IMPECABLE',
      rightColor: !rq.needed ? '#4ade80' : (money >= rq.cost ? '#facc15' : '#f87171'),
      onClick: () => {
        if (repairVehicle(auto)) renderMenu(null);
      }
    });

    for (let i = 0; i < CATEGORIES.length; i++) {
      const c = CATEGORIES[i];
      const disabled = c.id === 'Alerón' && !supportsSpoiler(auto);
      let curTag = '';
      if (c.id === 'Pintura') curTag = (PAINTS.find(x => x.id === t.paintId) || PAINTS[0]).n;
      else if (c.id === 'Motor') curTag = (ENGINES.find(x => x.id === t.engineStage) || ENGINES[0]).n.split(' · ')[0];
      else if (c.id === 'Turbo') curTag = (TURBOS.find(x => x.id === t.turboStage) || TURBOS[0]).n;
      else if (c.id === 'Suspensión') curTag = (SUSPENSIONS.find(x => x.id === t.suspId) || SUSPENSIONS[0]).n;
      else if (c.id === 'Neón') curTag = (NEONS.find(x => x.id === t.neonId) || NEONS[0]).n;
      else if (c.id === 'Llantas') curTag = (RIMS.find(x => x.id === t.rimId) || RIMS[0]).n;
      else if (c.id === 'Luces') curTag = (LIGHTS.find(x => x.id === t.lightId) || LIGHTS[0]).n;
      else if (c.id === 'Alerón') curTag = disabled ? 'No aplica a motos/bus' : (SPOILERS.find(x => x.id === t.spoilerId) || SPOILERS[0]).n;

      makeRow({
        label: `${c.icon} ${c.label}`,
        desc: curTag,
        rightText: disabled ? '—' : '›',
        rightColor: '#94a3b8',
        disabled,
        onClick: disabled ? null : () => { snd('click'); renderMenu(c.id); }
      });
    }

    makeRow({
      label: '✔ Salir del taller',
      desc: 'Esc / Backspace',
      rightText: 'SALIR',
      rightColor: '#4ade80',
      onClick: () => { snd('click'); cerrar(); }
    });
    return;
  }

  /* Helper para renderizar listas de mejoras con badges PROPIO / PUESTO / precio */
  const renderList = (slot, list, currentId, applyFn, swatchFn, descFn) => {
    for (let i = 0; i < list.length; i++) {
      const item = list[i];
      const active = currentId === item.id;
      const owned = isOwned(rec, slot, item.id) || (item.price || 0) <= 0;
      const canAfford = money >= (item.price || 0);
      makeRow({
        label: item.n,
        desc: descFn ? descFn(item) : (item.desc || ''),
        swatch: swatchFn ? swatchFn(item) : null,
        badgeText: active ? 'PUESTO' : (owned && item.price > 0 ? 'PROPIO' : null),
        badgeBg: active ? '#16a34a' : '#2563eb',
        rightText: active ? null : (owned ? 'GRATIS' : formatMoney(item.price)),
        rightColor: owned ? '#4ade80' : (canAfford ? '#facc15' : '#f87171'),
        active,
        onClick: () => selectUpgrade(slot, item, applyFn)
      });
    }
  };

  if (carpeta === 'Pintura') {
    renderList(
      'paint', PAINTS, t.paintId, applyPaint,
      item => item.hex != null ? '#' + item.hex.toString(16).padStart(6, '0') : null,
      item => item.tag
    );
  } else if (carpeta === 'Motor') {
    renderList('engine', ENGINES, t.engineStage, applyEngine, null, item => item.desc);
  } else if (carpeta === 'Turbo') {
    renderList('turbo', TURBOS, t.turboStage, applyTurbo, null, item => item.desc);
  } else if (carpeta === 'Suspensión') {
    renderList('susp', SUSPENSIONS, t.suspId, applySuspension, null, item => item.desc);
  } else if (carpeta === 'Neón') {
    renderList('neon', NEONS, t.neonId, applyNeon, item => item.swatch, item => item.id === 'arcoiris' ? 'Ciclo RGB animado' : (item.id === 'off' ? 'Sin luz inferior' : 'Underglow emisivo'));
  } else if (carpeta === 'Llantas') {
    renderList(
      'rim', RIMS, t.rimId, applyRimTint,
      item => item.hex != null ? '#' + item.hex.toString(16).padStart(6, '0') : null,
      item => item.desc
    );
  } else if (carpeta === 'Luces') {
    renderList('light', LIGHTS, t.lightId, applyHeadlightTint, item => item.swatch, item => item.desc);
  } else if (carpeta === 'Alerón') {
    if (!supportsSpoiler(auto)) {
      makeRow({ label: 'No disponible para este vehículo', desc: 'Solo autos y camionetas', disabled: true });
    } else {
      renderList('spoiler', SPOILERS, t.spoilerId, applySpoiler, null, item => item.desc);
    }
  }

  makeRow({
    label: '‹ Volver a categorías',
    rightText: 'ESC',
    rightColor: '#94a3b8',
    onClick: () => { snd('click'); renderMenu(null); }
  });
}

function mostrarMenu() {
  if (panel) panel.remove();
  if (document.pointerLockElement && document.exitPointerLock) {
    try { document.exitPointerLock(); } catch (_) {}
  }
  panel = document.createElement('div');
  panel.id = 'los-diablos-panel';
  panel.style.cssText = 'position:fixed;left:12px;top:12px;z-index:9999;width:min(42vw,310px);max-height:calc(100vh - 24px);overflow-y:auto;background:rgba(10,12,18,0.92);border:1px solid #ffffff26;border-radius:8px;box-shadow:0 12px 32px rgba(0,0,0,0.65);backdrop-filter:blur(6px);';
  for (const ev of ['pointerdown', 'touchstart', 'mousedown', 'wheel']) {
    panel.addEventListener(ev, e => e.stopPropagation(), { passive: true });
  }
  document.body.appendChild(panel);

  if (!_keyHandler) {
    _keyHandler = (e) => {
      if (!auto || !panel) return;
      if (e.key === 'Escape' || e.key === 'Backspace') {
        e.preventDefault();
        e.stopPropagation();
        snd('click');
        if (curCategory) renderMenu(null);
        else cerrar();
      }
    };
    window.addEventListener('keydown', _keyHandler, true);
  }

  renderMenu(null);
}

function cerrar() {
  if (_keyHandler) {
    window.removeEventListener('keydown', _keyHandler, true);
    _keyHandler = null;
  }
  if (auto) {
    auto._placed = false;
  }
  if (panel) {
    panel.remove();
    panel = null;
  }
  auto = null;
  curCategory = null;
  Cam.clearViewOffset();
}

/* =====================================================================
 * Actualización continua de efectos (RGB Neón, óptica nocturna, GLB reload)
 * ===================================================================== */
function updateTunedVehiclesEffects(dt) {
  const { P, time } = GameState;
  const elapsed = (time && time.elapsed) || 0;
  const rawNight = (time && time.night != null) ? time.night : 0;
  const nightAmt = Math.max(0, Math.min(1, (rawNight - 0.08) / 0.92));

  /* Auto-reaplicar tuning guardado al vehículo del jugador (y tras carga asíncrona de GLB) */
  if (P && P.veh && P.veh.m) {
    applySavedTuning(P.veh, false);
  }

  if (_tunedVehicles.size === 0) return;

  for (const v of _tunedVehicles) {
    if (!v || !v.m) {
      _tunedVehicles.delete(v);
      continue;
    }

    /* Si el modelo GLB terminó de cargar y reemplazó el fallback, reaplicar visuales */
    const curRev = v.m._detailRev || 0;
    if (v._tuningAppliedRev != null && v._tuningAppliedRev !== curRev) {
      applySavedTuning(v, true);
    }

    /* Animar neón Arcoíris RGB sin alocaciones */
    if (v._neonGroup && v._neonGroup.userData && v._neonGroup.userData.isRainbow) {
      _tmpCol.setHSL((elapsed * 0.28) % 1, 1.0, 0.56);
      const mats = v._neonGroup.userData.mats;
      if (mats) {
        for (let i = 0; i < mats.length; i++) {
          mats[i].color.copy(_tmpCol);
        }
      }
    }

    /* Mantener brillo de ópticas tintadas (intenso en taller o de noche, sutil de día) */
    if (v._lightTune && v._lightTune.clonedMats && v._lightTune.clonedMats.length) {
      const inGarage = v === auto;
      const isDriver = v === P.veh;
      const targetEm = inGarage ? 1.35 : (isDriver ? (0.45 + nightAmt * 0.95) : (0.20 + nightAmt * 0.65));
      const mats = v._lightTune.clonedMats;
      for (let i = 0; i < mats.length; i++) {
        if (Math.abs((mats[i].emissiveIntensity || 0) - targetEm) > 0.02) {
          mats[i].emissiveIntensity = targetEm;
        }
      }
      if (v._lightGlowGroup && v._lightGlowGroup.userData && v._lightGlowGroup.userData.mat) {
        v._lightGlowGroup.visible = inGarage || (isDriver && nightAmt > 0.12);
        v._lightGlowGroup.userData.mat.opacity = inGarage ? 0.62 : (0.25 + nightAmt * 0.55);
      }
    }
  }
}

/* =====================================================================
 * Loop principal del taller (llamado por main.js después de systems[])
 * ===================================================================== */
export function updateTuning(dt) {
  updateTunedVehiclesEffects(dt);

  const { G, P, SH, world } = GameState;
  if (auto && (G.inside >= 0 || SH.open)) {
    cerrar();
    return;
  }

  const bay = world && world.tuningBay;
  const lm = !bay && world && world.LM && world.LM.find(l => l && l.n === 'Los Diablos Custom');
  if (!bay && !lm) return;

  const hx = bay ? bay.hx : lm.x + 6;
  const hz = bay ? bay.hz : lm.z;
  const rotY = bay ? (bay.rotY || 0) : 0;
  const cos = Math.cos(rotY), sin = Math.sin(rotY);
  const elevX = hx + 12 * cos;
  const elevZ = hz - 12 * sin;
  const v = P.veh;

  let enPorton = false;
  if (v) {
    const dx = v.x - hx, dz = v.z - hz;
    const lx = dx * cos - dz * sin;
    const lz = dx * sin + dz * cos;
    enPorton = lx > -0.5 && lx < 18 && Math.abs(lz) < 2.8;
  }

  if (!v || Math.hypot(v.x - elevX, v.z - elevZ) > 16) armado = true;
  if (auto && auto !== v) cerrar();

  if (!auto && enPorton && armado && G.inside < 0 && !SH.open) {
    auto = v;
    armado = false;
    paso = 0;
    curCategory = null;
    desde = { x: v.x, z: v.z, a: v.a };
    garageBaseY = v._vy != null ? v._vy : (v.y != null ? v.y : v.m.position.y);
    camCur = { ...CAM_DEFAULT };
    applySavedTuning(v, false);
    ensureTuningObj(v);
    snd('garageMotor');
  }
  if (!auto) return;

  /* Entrada animada: avanza desde el portón hasta el elevador */
  paso = Math.min(1, paso + dt / DURA);
  const e = paso * paso * (3 - 2 * paso);
  const centrar = Math.min(1, e * 2.5);
  const rumbo = RUMBO + rotY;
  const giro = Math.atan2(Math.sin(rumbo - desde.a), Math.cos(rumbo - desde.a));
  const d0x = desde.x - hx, d0z = desde.z - hz;
  const l0x = d0x * cos - d0z * sin;
  const l0z = d0x * sin + d0z * cos;
  const curLx = l0x + (12 - l0x) * e;
  const curLz = l0z * (1 - centrar);

  v.x = hx + curLx * cos + curLz * sin;
  v.z = hz - curLx * sin + curLz * cos;
  v.a = desde.a + giro * centrar;
  v.v = v.vx = v.vz = v.roll = v.pitch = 0;

  /* physics.js aplica v._tuning.suspOffset a v.m.position.y cada frame sin doble desplazamiento */
  v.m.position.x = v.x;
  v.m.position.z = v.z;
  v.m.rotation.set(0, v.a, 0);
  v.m.visible = true;

  if (paso === 1 && !panel) mostrarMenu();

  /* Cámara suave con encuadre por categoría centrada en la mitad derecha */
  const tgt = (curCategory && CAM_PRESETS[curCategory]) || CAM_DEFAULT;
  const camK = 1 - Math.exp(-5.5 * dt);
  camCur.x  += (tgt.x  - camCur.x)  * camK;
  camCur.y  += (tgt.y  - camCur.y)  * camK;
  camCur.z  += (tgt.z  - camCur.z)  * camK;
  camCur.mx += (tgt.mx - camCur.mx) * camK;
  camCur.my += (tgt.my - camCur.my) * camK;
  camCur.mz += (tgt.mz - camCur.mz) * camK;

  /* Anclar cámara a la cota del suelo para que se note el cambio de altura de suspensión */
  const y = v._vy != null ? v._vy : garageBaseY;
  Cam.position.set(
    elevX + camCur.x * cos + camCur.z * sin,
    y + camCur.y,
    elevZ - camCur.x * sin + camCur.z * cos
  );
  Cam.lookAt(
    v.x + camCur.mx * cos + camCur.mz * sin,
    y + camCur.my,
    v.z - camCur.mx * sin + camCur.mz * cos
  );
  Cam.setViewOffset(innerWidth, innerHeight, -innerWidth * 0.25 * e, 0, innerWidth, innerHeight);
}

/* ===== Registro de hooks y reset handler ===== */
GameState.hooks = GameState.hooks || {};
GameState.hooks.isTuningOpen = () => !!auto;
GameState.hooks.applySavedTuning = (veh) => applySavedTuning(veh, false);

registerResetHandler(() => {
  cerrar();
  armado = true;
  paso = 0;
  desde = null;
  _tunedVehicles.clear();
});
