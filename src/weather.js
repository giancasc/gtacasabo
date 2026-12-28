/* ===== src/weather.js — Clima dinámico de Montevideo, nube instanciada (worldRefs.cls), lluvia y tormenta ===== */
import { GameState, SCRATCH, cl, rnd, registerResetHandler } from './state.js';
import { WORLD_ROOT, markShared, disposeObj } from './graphics.js';

export const WEATHER_PRESETS = {
  sol:      { cl: 0.22, rn: 0.00, w: 0.16, fg: 0.00, sunDim: 0.00, skyDesat: 0.00, fogScale: 1.00 },
  nublado:  { cl: 0.78, rn: 0.00, w: 0.36, fg: 0.22, sunDim: 0.42, skyDesat: 0.48, fogScale: 0.86 },
  neblina:  { cl: 0.62, rn: 0.00, w: 0.14, fg: 0.88, sunDim: 0.36, skyDesat: 0.56, fogScale: 0.44 },
  lluvia:   { cl: 0.92, rn: 0.68, w: 0.58, fg: 0.46, sunDim: 0.64, skyDesat: 0.66, fogScale: 0.68 },
  tormenta: { cl: 1.00, rn: 1.00, w: 0.95, fg: 0.64, sunDim: 0.82, skyDesat: 0.80, fogScale: 0.56 }
};

const VALID_TYPES = Object.keys(WEATHER_PRESETS);
const AUTO_WEIGHTS = [
  ['sol', 0.42],
  ['nublado', 0.26],
  ['lluvia', 0.14],
  ['neblina', 0.10],
  ['tormenta', 0.08]
];

const CLOUD_COUNT = 56;
const CLOUD_SPAN_X = 1160;
const CLOUD_SPAN_Z = 1160;
const CLOUD_CENTER_X = 185;
const CLOUD_CENTER_Z = 165;

const RAIN_MAX = 180;
const RAIN_PERF = 90;
const RAIN_BOX_W = 46;
const RAIN_BOX_H = 26;

let _mode = 'auto'; // 'auto' | 'sol' | 'nublado' | 'neblina' | 'lluvia' | 'tormenta'
let _worldRefs = null;
let _onSkyDirty = null;
let _initialized = false;
let _resetHooked = false;

let _cloudGeo = null;
let _cloudTex = null;
let _cloudMesh = null;
let _cloudMat = null;
let _clouds = [];
let _cloudColorAcc = 0;

let _rainLines = null;
let _rainMat = null;
let _rainPos = null;
let _rainDrop = null; // Float32Array: [x, y, z, spd] * RAIN_MAX
let _rainInit = false;

let _thunderDelay = -1;
let _thunderStrength = 0.8;
let _flashSecond = 0;

const _cur = {
  type: 'sol',
  cloud: 0.22,
  rain: 0.0,
  wind: 0.16,
  fog: 0.0,
  flash: 0.0,
  sunDim: 0.0,
  skyDesat: 0.0,
  fogScale: 1.0
};

const _cDay = new THREE.Color(0xf7fbff);
const _cSunset = new THREE.Color(0xffbfa0);
const _cNight = new THREE.Color(0x1f2b44);
const _cStorm = new THREE.Color(0x4c5868);
const _cStormNight = new THREE.Color(0x121826);
const _cFlash = new THREE.Color(0xdbeafe);
const _cTmp = new THREE.Color();

function pickWeightedWeather(prevType) {
  let r = Math.random();
  let chosen = 'sol';
  for (let i = 0; i < AUTO_WEIGHTS.length; i++) {
    r -= AUTO_WEIGHTS[i][1];
    if (r <= 0) {
      chosen = AUTO_WEIGHTS[i][0];
      break;
    }
  }
  if (chosen === prevType && Math.random() < 0.55) {
    chosen = prevType === 'sol' ? 'nublado' : 'sol';
  }
  return chosen;
}

function makeCloudTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const g = c.getContext('2d');
  g.clearRect(0, 0, 256, 128);
  const puffs = [
    [76, 74, 52, 0.58],
    [122, 56, 62, 0.72],
    [172, 72, 54, 0.60],
    [104, 82, 46, 0.52],
    [152, 82, 44, 0.50]
  ];
  for (let i = 0; i < puffs.length; i++) {
    const [x, y, rad, a] = puffs[i];
    const gr = g.createRadialGradient(x, y, rad * 0.1, x, y, rad);
    gr.addColorStop(0.0, `rgba(255,255,255,${a})`);
    gr.addColorStop(0.55, `rgba(248,252,255,${(a * 0.55).toFixed(3)})`);
    gr.addColorStop(1.0, 'rgba(255,255,255,0)');
    g.fillStyle = gr;
    g.beginPath();
    g.arc(x, y, rad, 0, Math.PI * 2);
    g.fill();
  }
  const tex = markShared(new THREE.CanvasTexture(c));
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function buildCloudGeo() {
  /* Dos planos cruzados livianos (horizontal + inclinado) en una sola geometría instanciada */
  const p1 = new THREE.PlaneGeometry(1, 0.52);
  p1.rotateX(-Math.PI * 0.5);
  const p2 = new THREE.PlaneGeometry(0.92, 0.44);
  p2.rotateX(-Math.PI * 0.16);
  p2.translate(0, 0.10, 0);

  const geos = [p1, p2];
  let vCount = 0;
  let iCount = 0;
  for (let i = 0; i < geos.length; i++) {
    vCount += geos[i].attributes.position.count;
    iCount += geos[i].index.count;
  }
  const pos = new Float32Array(vCount * 3);
  const uv = new Float32Array(vCount * 2);
  const idx = new Uint16Array(iCount);
  let vOff = 0;
  let iOff = 0;
  for (let i = 0; i < geos.length; i++) {
    const g = geos[i];
    pos.set(g.attributes.position.array, vOff * 3);
    uv.set(g.attributes.uv.array, vOff * 2);
    const arr = g.index.array;
    for (let k = 0; k < arr.length; k++) idx[iOff++] = arr[k] + vOff;
    vOff += g.attributes.position.count;
    g.dispose();
  }
  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  merged.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  merged.setIndex(new THREE.BufferAttribute(idx, 1));
  return markShared(merged);
}

function buildClouds(worldRefs) {
  if (_cloudMesh) {
    if (_cloudMesh.parent) _cloudMesh.parent.remove(_cloudMesh);
    _cloudMesh.dispose();
    _cloudMesh = null;
  }
  if (worldRefs && Array.isArray(worldRefs.cls)) {
    worldRefs.cls.length = 0;
  }

  if (!_cloudGeo) _cloudGeo = buildCloudGeo();
  if (!_cloudTex) _cloudTex = makeCloudTexture();
  if (!_cloudMat) {
    _cloudMat = markShared(new THREE.MeshBasicMaterial({
      map: _cloudTex,
      color: 0xffffff,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
      fog: false,
      side: THREE.DoubleSide
    }));
  } else {
    _cloudMat.color.setHex(0xffffff);
    _cloudMat.opacity = 0.42;
  }

  _cloudMesh = new THREE.InstancedMesh(_cloudGeo, _cloudMat, CLOUD_COUNT);
  _cloudMesh.frustumCulled = false;
  _cloudMesh.renderOrder = -20;

  _clouds = [];
  const d = SCRATCH.dummy;
  for (let i = 0; i < CLOUD_COUNT; i++) {
    const u = ((i * 0.6180339887) % 1);
    const v = ((i * 0.3819660113 + 0.17) % 1);
    const cx = CLOUD_CENTER_X + (u - 0.5) * CLOUD_SPAN_X;
    const cz = CLOUD_CENTER_Z + (v - 0.5) * CLOUD_SPAN_Z;
    const cy = 92 + ((i * 13) % 36);
    const sx = 54 + ((i * 23) % 58);
    const sz = 44 + ((i * 17) % 44);
    const sy = 14 + ((i * 7) % 14);
    const rotY = (i * 1.13) % (Math.PI * 2);
    const spd = 0.65 + ((i * 11) % 9) * 0.08;
    const tier = i / CLOUD_COUNT; // 0..1: controla qué nubes aparecen con poca nubosidad
    _clouds.push({ x: cx, y: cy, z: cz, sx, sy, sz, rotY, spd, tier });

    d.position.set(cx, cy, cz);
    d.rotation.set(0, rotY, 0);
    d.scale.set(sx, sy, sz);
    d.updateMatrix();
    _cloudMesh.setMatrixAt(i, d.matrix);
  }
  _cloudMesh.instanceMatrix.needsUpdate = true;
  WORLD_ROOT.add(_cloudMesh);

  if (worldRefs && Array.isArray(worldRefs.cls)) {
    worldRefs.cls.push(_cloudMesh);
  }
}

function buildRain() {
  if (_rainLines) {
    disposeObj(_rainLines);
    _rainLines = null;
    _rainMat = null;
  }
  _rainPos = new Float32Array(RAIN_MAX * 2 * 3);
  _rainDrop = new Float32Array(RAIN_MAX * 4);
  for (let i = 0; i < RAIN_MAX; i++) {
    const o = i * 4;
    _rainDrop[o] = rnd(-RAIN_BOX_W * 0.5, RAIN_BOX_W * 0.5);
    _rainDrop[o + 1] = rnd(0, RAIN_BOX_H);
    _rainDrop[o + 2] = rnd(-RAIN_BOX_W * 0.5, RAIN_BOX_W * 0.5);
    _rainDrop[o + 3] = rnd(26, 35);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(_rainPos, 3));
  geo.setDrawRange(0, 0);
  _rainMat = new THREE.LineBasicMaterial({
    color: 0xd4e8ff,
    transparent: true,
    opacity: 0.42,
    depthWrite: false
  });
  _rainLines = new THREE.LineSegments(geo, _rainMat);
  _rainLines.frustumCulled = false;
  _rainLines.visible = false;
  _rainLines.renderOrder = 6;
  WORLD_ROOT.add(_rainLines);
  _rainInit = false;
}

function syncGameStateW() {
  const W = GameState.W;
  if (!W) return;
  W.cl = _cur.cloud;
  W.rn = _cur.rain;
  W.w = _cur.wind;
  W.fg = _cur.fog;
  W.fl = _cur.flash;
}

function applyImmediateWeather(type) {
  const key = WEATHER_PRESETS[type] ? type : 'sol';
  const target = WEATHER_PRESETS[key];
  _cur.type = key;
  _cur.cloud = target.cl;
  _cur.rain = target.rn;
  _cur.wind = target.w;
  _cur.fog = target.fg;
  _cur.flash = 0;
  _cur.sunDim = target.sunDim;
  _cur.skyDesat = target.skyDesat;
  _cur.fogScale = target.fogScale;
  if (GameState.W) {
    GameState.W.ty = key;
    GameState.W.tt = rnd(105, 165);
    GameState.W.lt = rnd(5, 13);
  }
  syncGameStateW();
}

export function setWeatherMode(mode, instant = false) {
  const m = String(mode || 'auto').toLowerCase();
  if (m === 'auto') {
    _mode = 'auto';
    if (GameState.W) GameState.W.tt = Math.min(GameState.W.tt || 120, 90);
    if (_onSkyDirty) _onSkyDirty();
    return _mode;
  }
  if (!WEATHER_PRESETS[m]) return _mode;
  _mode = m;
  if (GameState.W) {
    GameState.W.ty = m;
    GameState.W.tt = 9999;
  }
  if (instant) {
    applyImmediateWeather(m);
  }
  if (_onSkyDirty) _onSkyDirty();
  return _mode;
}

export function getWeatherMode() {
  return _mode;
}

export function getWeatherState() {
  return _cur;
}

export function initWeather(deps = {}) {
  _worldRefs = deps.worldRefs || null;
  _onSkyDirty = typeof deps.onSkyDirty === 'function' ? deps.onSkyDirty : null;

  buildClouds(_worldRefs);
  buildRain();

  if (!_initialized) {
    _initialized = true;
    const initType = (GameState.W && WEATHER_PRESETS[GameState.W.ty]) ? GameState.W.ty : 'sol';
    applyImmediateWeather(initType);
  }

  GameState.hooks = GameState.hooks || {};
  GameState.hooks.setWeather = (mode) => setWeatherMode(mode, false);
  GameState.hooks.getWeatherMode = () => getWeatherMode();

  if (!_resetHooked) {
    _resetHooked = true;
    registerResetHandler(() => {
      _mode = 'auto';
      _thunderDelay = -1;
      _flashSecond = 0;
      applyImmediateWeather('sol');
      if (_rainLines) _rainLines.visible = false;
    });
  }
}

function updateClouds(dt, isOut, perfOn) {
  if (!_cloudMesh || !_cloudMat) return;
  if (!isOut) {
    if (_cloudMesh.visible) _cloudMesh.visible = false;
    return;
  }
  /* Respetar toggle de Visor (worldRefs.cls[0].visible controlado externamente cuando _editorMode) */
  if (perfOn) {
    if (_cloudMesh.visible) _cloudMesh.visible = false;
    return;
  }
  if (!_cloudMesh.visible) _cloudMesh.visible = true;

  const windDrift = (1.6 + _cur.wind * 8.5) * dt;
  const halfX = CLOUD_SPAN_X * 0.5;
  const halfZ = CLOUD_SPAN_Z * 0.5;
  const minX = CLOUD_CENTER_X - halfX;
  const maxX = CLOUD_CENTER_X + halfX;
  const minZ = CLOUD_CENTER_Z - halfZ;
  const maxZ = CLOUD_CENTER_Z + halfZ;

  /* Cantidad de nubes visibles escalada según nubosidad (incluso en 'sol' se ven ~18 nubes suaves) */
  const visFrac = cl(0.26 + _cur.cloud * 0.74, 0.24, 1.0);
  const d = SCRATCH.dummy;
  for (let i = 0; i < CLOUD_COUNT; i++) {
    const c = _clouds[i];
    c.x += windDrift * c.spd;
    c.z += windDrift * 0.28 * c.spd;
    if (c.x > maxX) c.x -= CLOUD_SPAN_X;
    if (c.z > maxZ) c.z -= CLOUD_SPAN_Z;
    if (c.x < minX) c.x += CLOUD_SPAN_X;
    if (c.z < minZ) c.z += CLOUD_SPAN_Z;

    const kScale = c.tier <= visFrac ? cl((visFrac - c.tier) * 4.5 + 0.45, 0, 1.15) : 0;
    d.position.set(c.x, c.y, c.z);
    d.rotation.set(0, c.rotY, 0);
    d.scale.set(c.sx * kScale, c.sy * kScale, c.sz * kScale);
    d.updateMatrix();
    _cloudMesh.setMatrixAt(i, d.matrix);
  }
  _cloudMesh.instanceMatrix.needsUpdate = true;

  /* Color y opacidad de las nubes según hora del día, atardecer, lluvia y relámpagos */
  _cloudColorAcc += dt;
  if (_cloudColorAcc >= 0.08 || _cur.flash > 0.02) {
    _cloudColorAcc = 0;
    const { time } = GameState;
    const a = ((time.T || 12) - 6) / 12 * Math.PI;
    const s = Math.sin(a);
    const dayH = Math.max(0, s);
    const kDay = Math.min(1, dayH * 3);
    const sunset = dayH > 0.01 && dayH < 0.38 ? (1 - Math.abs(dayH - 0.17) / 0.21) : 0;

    _cTmp.copy(_cNight).lerp(_cDay, kDay);
    if (sunset > 0) _cTmp.lerp(_cSunset, sunset * 0.55 * (1 - _cur.skyDesat * 0.65));

    const stormTint = cl(_cur.rain * 0.78 + _cur.cloud * 0.28, 0, 0.92);
    const darkTarget = kDay > 0.25 ? _cStorm : _cStormNight;
    _cTmp.lerp(darkTarget, stormTint);

    if (_cur.flash > 0.01) {
      _cTmp.lerp(_cFlash, cl(_cur.flash * 0.85, 0, 0.9));
    }

    _cloudMat.color.copy(_cTmp);
    const nightFade = 0.72 + 0.28 * kDay;
    _cloudMat.opacity = cl((0.36 + _cur.cloud * 0.46) * nightFade, 0.22, 0.86);
  }
}

function updateRain(dt, cam, isOut, perfOn) {
  if (!_rainLines || !_rainPos || !_rainDrop || !cam) return;
  const rn = _cur.rain;
  if (!isOut || rn <= 0.02) {
    if (_rainLines.visible) _rainLines.visible = false;
    return;
  }

  const maxDrops = perfOn ? RAIN_PERF : RAIN_MAX;
  const activeCount = Math.max(18, Math.round(maxDrops * cl(rn, 0.12, 1.0)));
  const cx = cam.position.x;
  const cy = cam.position.y;
  const cz = cam.position.z;

  if (!_rainInit) {
    _rainInit = true;
    for (let i = 0; i < RAIN_MAX; i++) {
      const o = i * 4;
      _rainDrop[o] = cx + rnd(-RAIN_BOX_W * 0.5, RAIN_BOX_W * 0.5);
      _rainDrop[o + 1] = cy + rnd(-4, RAIN_BOX_H - 4);
      _rainDrop[o + 2] = cz + rnd(-RAIN_BOX_W * 0.5, RAIN_BOX_W * 0.5);
    }
  }

  const halfW = RAIN_BOX_W * 0.5;
  const minY = cy - 5;
  const maxY = cy + RAIN_BOX_H - 5;
  const windX = 2.6 + _cur.wind * 7.5;
  const windZ = 1.0 + _cur.wind * 2.8;
  const streakLen = 0.65 + rn * 0.55;
  const sxOff = windX * 0.028;
  const szOff = windZ * 0.028;

  for (let i = 0; i < activeCount; i++) {
    const o = i * 4;
    let x = _rainDrop[o] + windX * dt;
    let y = _rainDrop[o + 1] - _rainDrop[o + 3] * dt;
    let z = _rainDrop[o + 2] + windZ * dt;

    /* Envolver alrededor de la cámara sin alocaciones */
    let dx = x - cx;
    if (dx > halfW) x -= RAIN_BOX_W;
    else if (dx < -halfW) x += RAIN_BOX_W;
    else if (Math.abs(dx) > RAIN_BOX_W) x = cx + rnd(-halfW, halfW);

    let dz = z - cz;
    if (dz > halfW) z -= RAIN_BOX_W;
    else if (dz < -halfW) z += RAIN_BOX_W;
    else if (Math.abs(dz) > RAIN_BOX_W) z = cz + rnd(-halfW, halfW);

    if (y < minY || y > maxY + 8) {
      y = maxY - Math.random() * 2.5;
      x = cx + rnd(-halfW, halfW);
      z = cz + rnd(-halfW, halfW);
    }

    _rainDrop[o] = x;
    _rainDrop[o + 1] = y;
    _rainDrop[o + 2] = z;

    const p = i * 6;
    _rainPos[p] = x;
    _rainPos[p + 1] = y;
    _rainPos[p + 2] = z;
    _rainPos[p + 3] = x - sxOff;
    _rainPos[p + 4] = y + streakLen;
    _rainPos[p + 5] = z - szOff;
  }

  _rainLines.geometry.setDrawRange(0, activeCount * 2);
  _rainLines.geometry.attributes.position.needsUpdate = true;
  const night = (GameState.time && GameState.time.night) || 0;
  _rainMat.opacity = cl((0.22 + rn * 0.32) * (1 - night * 0.25) + _cur.flash * 0.25, 0.16, 0.65);
  if (!_rainLines.visible) _rainLines.visible = true;
}

export function updateWeather(dt, cam, isOut, perfOn) {
  const W = GameState.W;
  if (!W) return;

  /* Auto-ciclo gradual solo en modo 'auto' */
  if (_mode === 'auto') {
    W.tt = (W.tt || 0) - dt;
    if (W.tt <= 0) {
      W.ty = pickWeightedWeather(W.ty);
      W.tt = rnd(110, 175);
    }
  } else if (W.ty !== _mode) {
    /* Si multiplayer u otro sistema cambió W.ty mientras estamos en manual, respetar en MP o mantener manual */
    W.ty = _mode;
  }

  const targetKey = WEATHER_PRESETS[W.ty] ? W.ty : 'sol';
  const target = WEATHER_PRESETS[targetKey];
  _cur.type = targetKey;

  /* Mezcla suave hacia el clima objetivo (~5-6s de transición) */
  const rate = 1 - Math.exp(-0.38 * dt);
  _cur.cloud += (target.cl - _cur.cloud) * rate;
  _cur.rain += (target.rn - _cur.rain) * rate;
  _cur.wind += (target.w - _cur.wind) * rate;
  _cur.fog += (target.fg - _cur.fog) * rate;
  _cur.sunDim += (target.sunDim - _cur.sunDim) * rate;
  _cur.skyDesat += (target.skyDesat - _cur.skyDesat) * rate;
  _cur.fogScale += (target.fogScale - _cur.fogScale) * rate;

  /* Relámpagos y truenos en tormenta */
  if (_cur.flash > 0.001) {
    _cur.flash = Math.max(0, _cur.flash - dt * 3.8);
  }
  if (_flashSecond > 0) {
    _flashSecond -= dt;
    if (_flashSecond <= 0) {
      _cur.flash = Math.max(_cur.flash, rnd(0.55, 0.92));
    }
  }
  if (_thunderDelay > 0) {
    _thunderDelay -= dt;
    if (_thunderDelay <= 0) {
      _thunderDelay = -1;
      if (isOut) {
        GameState.hooks?.onThunder?.(_thunderStrength);
      }
    }
  }

  if (isOut && _cur.rain > 0.76 && targetKey === 'tormenta') {
    W.lt = (W.lt || 0) - dt;
    if (W.lt <= 0) {
      W.lt = rnd(7.5, 17.5);
      _cur.flash = rnd(0.75, 1.0);
      if (Math.random() < 0.6) _flashSecond = rnd(0.11, 0.22);
      _thunderStrength = rnd(0.65, 1.0);
      _thunderDelay = rnd(0.38, 1.35);
    }
  }

  syncGameStateW();
  updateClouds(dt, isOut, perfOn);
  updateRain(dt, cam, isOut, perfOn);
}
