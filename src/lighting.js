/* ===== src/lighting.js — Revamp completo de iluminación 24h (Sol, Luna, Domo Celeste, Faroles y Clima) ===== */
import { GameState, SCRATCH } from './state.js';
import {
  R, S, Cam, WORLD_ROOT, hemi, sun, plight, sk,
  winMat, lampMat, hl, peuGlow, markShared, GraphicsController
} from './graphics.js';

const PI = Math.PI;
const INDOOR_EXPOSURE = 1.15;

function smoothstep(e0, e1, x) {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

/* ---------- Tabla de 10 keyframes del ciclo de 24 horas (estilo GTA V / costa vibrante) ---------- */
const RAW_KEYS = [
  {
    t: 0.0,
    label: 'Medianoche lunar',
    skyTop: 0x0b1838, skyHor: 0x1e355e, skyBand: 0x294678, bandStr: 0.34,
    hemiSky: 0x7399d4, hemiGnd: 0x2f4160, hemiInt: 0.56,
    dirCol: 0xbad6ff, dirInt: 0.54,
    sunSpriteCol: 0xff9d66, sunGlowCol: 0xff8040, sunGlow: 0.0, moonGlow: 0.85,
    cloudCol: 0x455c85, waterCol: 0x1e4361, outerWaterCol: 0x132b42,
    exposure: 1.24
  },
  {
    t: 4.5,
    label: 'Madrugada',
    skyTop: 0x111f45, skyHor: 0x2c406e, skyBand: 0x4f4c7d, bandStr: 0.42,
    hemiSky: 0x7a99d1, hemiGnd: 0x344361, hemiInt: 0.55,
    dirCol: 0xb5d0ff, dirInt: 0.42,
    sunSpriteCol: 0xff9a62, sunGlowCol: 0xff8552, sunGlow: 0.08, moonGlow: 0.65,
    cloudCol: 0x586991, waterCol: 0x224666, outerWaterCol: 0x152f47,
    exposure: 1.23
  },
  {
    t: 5.8,
    label: 'Alba',
    skyTop: 0x2c4987, skyHor: 0xe39484, skyBand: 0xffb38f, bandStr: 0.68,
    hemiSky: 0xd1aec9, hemiGnd: 0x5c535c, hemiInt: 0.64,
    dirCol: 0xffb485, dirInt: 0.48,
    sunSpriteCol: 0xff9e68, sunGlowCol: 0xff9a6e, sunGlow: 0.62, moonGlow: 0.14,
    cloudCol: 0xffc6b5, waterCol: 0x3b5e7d, outerWaterCol: 0x223d57,
    exposure: 1.18
  },
  {
    t: 7.0,
    label: 'Amanecer fresco',
    skyTop: 0x2c6cc7, skyHor: 0xf7be9c, skyBand: 0xffd5ad, bandStr: 0.58,
    hemiSky: 0xe8dad0, hemiGnd: 0x6c6e5c, hemiInt: 0.75,
    dirCol: 0xffd5a6, dirInt: 0.96,
    sunSpriteCol: 0xffd9a3, sunGlowCol: 0xffbe7d, sunGlow: 0.48, moonGlow: 0.0,
    cloudCol: 0xffebd9, waterCol: 0x3d7d9c, outerWaterCol: 0x22516b,
    exposure: 1.15
  },
  {
    t: 9.5,
    label: 'Mañana clara',
    skyTop: 0x1e66d1, skyHor: 0x94cdff, skyBand: 0xc2e6ff, bandStr: 0.32,
    hemiSky: 0xd4eaff, hemiGnd: 0x627554, hemiInt: 0.82,
    dirCol: 0xfff4de, dirInt: 1.24,
    sunSpriteCol: 0xfff6dc, sunGlowCol: 0xffe4b3, sunGlow: 0.18, moonGlow: 0.0,
    cloudCol: 0xffffff, waterCol: 0x3c89ab, outerWaterCol: 0x1f5573,
    exposure: 1.14
  },
  {
    t: 13.0,
    label: 'Mediodía costero',
    skyTop: 0x155bc7, skyHor: 0x82c4ff, skyBand: 0xb8e2ff, bandStr: 0.25,
    hemiSky: 0xdbedff, hemiGnd: 0x687a57, hemiInt: 0.86,
    dirCol: 0xfff8ed, dirInt: 1.32,
    sunSpriteCol: 0xfffaf0, sunGlowCol: 0xfff0cc, sunGlow: 0.12, moonGlow: 0.0,
    cloudCol: 0xffffff, waterCol: 0x388eb5, outerWaterCol: 0x1d5473,
    exposure: 1.12
  },
  {
    t: 16.4,
    label: 'Golden Hour',
    skyTop: 0x2462b8, skyHor: 0xf2b97e, skyBand: 0xffc778, bandStr: 0.56,
    hemiSky: 0xffe2b8, hemiGnd: 0x756a4f, hemiInt: 0.78,
    dirCol: 0xffca82, dirInt: 1.14,
    sunSpriteCol: 0xffcf80, sunGlowCol: 0xffad52, sunGlow: 0.52, moonGlow: 0.0,
    cloudCol: 0xffedc9, waterCol: 0x3e7d96, outerWaterCol: 0x224f69,
    exposure: 1.14
  },
  {
    t: 18.0,
    label: 'Atardecer costero',
    skyTop: 0x2d2e6e, skyHor: 0xf27950, skyBand: 0xff8a4d, bandStr: 0.78,
    hemiSky: 0xe69783, hemiGnd: 0x5c474f, hemiInt: 0.67,
    dirCol: 0xff8d52, dirInt: 0.72,
    sunSpriteCol: 0xff8042, sunGlowCol: 0xff6e38, sunGlow: 0.82, moonGlow: 0.10,
    cloudCol: 0xffa887, waterCol: 0x4a597a, outerWaterCol: 0x283652,
    exposure: 1.17
  },
  {
    t: 19.2,
    label: 'Hora azul',
    skyTop: 0x152757, skyHor: 0x454f8a, skyBand: 0x8f567a, bandStr: 0.52,
    hemiSky: 0x7e98d1, hemiGnd: 0x3a4666, hemiInt: 0.59,
    dirCol: 0xa8c8ff, dirInt: 0.36,
    sunSpriteCol: 0xff7538, sunGlowCol: 0xd96452, sunGlow: 0.22, moonGlow: 0.58,
    cloudCol: 0x7379a6, waterCol: 0x294b6e, outerWaterCol: 0x19324d,
    exposure: 1.22
  },
  {
    t: 21.2,
    label: 'Noche lunar',
    skyTop: 0x0d1c40, skyHor: 0x213863, skyBand: 0x2d4a7d, bandStr: 0.36,
    hemiSky: 0x759bd6, hemiGnd: 0x324566, hemiInt: 0.56,
    dirCol: 0xbad6ff, dirInt: 0.52,
    sunSpriteCol: 0xff9d66, sunGlowCol: 0xff8040, sunGlow: 0.0, moonGlow: 0.84,
    cloudCol: 0x475f87, waterCol: 0x1f4463, outerWaterCol: 0x142e45,
    exposure: 1.24
  }
];

const TIME_KEYS = RAW_KEYS.map(k => ({
  t: k.t,
  label: k.label,
  skyTop: new THREE.Color(k.skyTop),
  skyHor: new THREE.Color(k.skyHor),
  skyBand: new THREE.Color(k.skyBand),
  bandStr: k.bandStr,
  hemiSky: new THREE.Color(k.hemiSky),
  hemiGnd: new THREE.Color(k.hemiGnd),
  hemiInt: k.hemiInt,
  dirCol: new THREE.Color(k.dirCol),
  dirInt: k.dirInt,
  sunSpriteCol: new THREE.Color(k.sunSpriteCol),
  sunGlowCol: new THREE.Color(k.sunGlowCol),
  sunGlow: k.sunGlow,
  moonGlow: k.moonGlow,
  cloudCol: new THREE.Color(k.cloudCol),
  waterCol: new THREE.Color(k.waterCol),
  outerWaterCol: new THREE.Color(k.outerWaterCol),
  exposure: k.exposure
}));

/* ---------- Estado base pre-clima (0 alocaciones por frame) ---------- */
const _base = {
  skyTop: new THREE.Color(0x1e66d1),
  skyHor: new THREE.Color(0x94cdff),
  skyBand: new THREE.Color(0xc2e6ff),
  bandStr: 0.3,
  hemiSky: new THREE.Color(0xd4eaff),
  hemiGnd: new THREE.Color(0x627554),
  hemiInt: 0.82 * PI,
  dirCol: new THREE.Color(0xfff4de),
  dirInt: 1.2 * PI,
  sunSpriteCol: new THREE.Color(0xfff6dc),
  sunGlowCol: new THREE.Color(0xffe4b3),
  sunGlow: 0.15,
  moonGlow: 0.0,
  cloudCol: new THREE.Color(0xffffff),
  waterCol: new THREE.Color(0x3c89ab),
  outerWaterCol: new THREE.Color(0x1f5573),
  exposure: 1.15,
  isMoonPhase: false,
  nightAmt: 0,
  dayAmt: 1,
  sunElev: 0.5,
  phaseLabel: 'Mañana clara'
};

/* Colores de apoyo pre-alocados */
const _zombiePlaneBg = new THREE.Color(0x0a0d12);
const _skyFlash = new THREE.Color(0xdce8ff);
const _overcastDay = new THREE.Color(0x8e99a8);
const _overcastTwilight = new THREE.Color(0x4b546e);
const _overcastNight = new THREE.Color(0x233552);
const _overcastCol = new THREE.Color();
const _overcastTop = new THREE.Color();
const _overcastWater = new THREE.Color(0x2c4a5e);
const _overcastOuterWater = new THREE.Color(0x1b3040);
const _overcastCloud = new THREE.Color();
const _moonGlowColor = new THREE.Color(0x9bc4ff);
const _sunDirTmp = new THREE.Vector3(0, 1, 0);
const _moonDirTmp = new THREE.Vector3(0, -1, 0);
const _tmpWater = new THREE.Color();

/* ---------- Pool de 4 PointLights cálidos para los faroles más cercanos ---------- */
const STREET_LAMP_POOL_SIZE = 4;
const STREET_LAMP_RANGE = 25;
const STREET_LAMP_MAX_DIST = 48;
const STREET_LAMP_FADE_START = 26;
const _streetLampPool = [];
let _streetLampPoolInited = false;
const _bestIdx = new Int32Array(STREET_LAMP_POOL_SIZE);
const _bestD2 = new Float32Array(STREET_LAMP_POOL_SIZE);

export function initStreetLampPool() {
  if (_streetLampPoolInited) return;
  _streetLampPoolInited = true;
  for (let i = 0; i < STREET_LAMP_POOL_SIZE; i++) {
    const l = new THREE.PointLight(0xffc978, 0, STREET_LAMP_RANGE, 0);
    l.castShadow = false;
    l.visible = false;
    WORLD_ROOT.add(l);
    _streetLampPool.push(l);
  }
}

export function updateStreetLampLights(px, pz, isOut, perfOn) {
  if (!_streetLampPoolInited) return;
  const lamps = GameState.world.lp;
  const nightAmt = _base.nightAmt;
  if (!isOut || perfOn || nightAmt <= 0.04 || !lamps || lamps.length === 0) {
    for (let i = 0; i < STREET_LAMP_POOL_SIZE; i++) {
      const l = _streetLampPool[i];
      if (l.visible || l.intensity !== 0) {
        l.intensity = 0;
        l.visible = false;
      }
    }
    return;
  }

  const maxD2 = STREET_LAMP_MAX_DIST * STREET_LAMP_MAX_DIST;
  for (let k = 0; k < STREET_LAMP_POOL_SIZE; k++) {
    _bestIdx[k] = -1;
    _bestD2[k] = maxD2;
  }

  for (let i = 0, len = lamps.length; i < len; i++) {
    const lp = lamps[i];
    const dx = lp.x - px;
    const dz = lp.z - pz;
    const d2 = dx * dx + dz * dz;
    if (d2 >= _bestD2[STREET_LAMP_POOL_SIZE - 1]) continue;

    /* Evitar colocar 2 PointLights pegados al mismo par de faroles (< 6 m) */
    let dup = false;
    for (let k = 0; k < STREET_LAMP_POOL_SIZE; k++) {
      const bi = _bestIdx[k];
      if (bi < 0) break;
      const ex = lamps[bi].x - lp.x;
      const ez = lamps[bi].z - lp.z;
      if (ex * ex + ez * ez < 36) {
        if (d2 < _bestD2[k]) {
          _bestIdx[k] = i;
          _bestD2[k] = d2;
          /* Reordenar hacia arriba si quedó más chico que el anterior */
          for (let m = k; m > 0 && _bestD2[m] < _bestD2[m - 1]; m--) {
            const ti = _bestIdx[m - 1]; _bestIdx[m - 1] = _bestIdx[m]; _bestIdx[m] = ti;
            const td = _bestD2[m - 1]; _bestD2[m - 1] = _bestD2[m]; _bestD2[m] = td;
          }
        }
        dup = true;
        break;
      }
    }
    if (dup) continue;

    let pos = STREET_LAMP_POOL_SIZE - 1;
    while (pos > 0 && d2 < _bestD2[pos - 1]) {
      _bestIdx[pos] = _bestIdx[pos - 1];
      _bestD2[pos] = _bestD2[pos - 1];
      pos--;
    }
    _bestIdx[pos] = i;
    _bestD2[pos] = d2;
  }

  const baseLampInt = 1.25 * PI * smoothstep(0.04, 0.55, nightAmt);
  for (let k = 0; k < STREET_LAMP_POOL_SIZE; k++) {
    const l = _streetLampPool[k];
    const idx = _bestIdx[k];
    if (idx < 0) {
      if (l.visible || l.intensity !== 0) {
        l.intensity = 0;
        l.visible = false;
      }
      continue;
    }
    const lp = lamps[idx];
    const dist = Math.sqrt(_bestD2[k]);
    const fade = 1 - smoothstep(STREET_LAMP_FADE_START, STREET_LAMP_MAX_DIST, dist);
    const inten = baseLampInt * fade;
    if (inten > 0.02) {
      l.position.set(lp.x, lp.y - 0.45, lp.z);
      l.intensity = inten;
      l.visible = true;
    } else {
      l.intensity = 0;
      l.visible = false;
    }
  }
}

/* ---------- Texturas mejoradas del Sol y la Luna ---------- */
export function makeSunTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');

  /* Halo atmosférico amplio */
  const outer = g.createRadialGradient(128, 128, 14, 128, 128, 126);
  outer.addColorStop(0.0, 'rgba(255,255,255,1.0)');
  outer.addColorStop(0.18, 'rgba(255,250,235,0.96)');
  outer.addColorStop(0.30, 'rgba(255,235,195,0.58)');
  outer.addColorStop(0.58, 'rgba(255,215,155,0.18)');
  outer.addColorStop(1.0, 'rgba(255,195,120,0.0)');
  g.fillStyle = outer;
  g.fillRect(0, 0, 256, 256);

  /* Disco solar nítido */
  const core = g.createRadialGradient(128, 128, 0, 128, 128, 30);
  core.addColorStop(0.0, 'rgba(255,255,255,1.0)');
  core.addColorStop(0.76, 'rgba(255,252,240,1.0)');
  core.addColorStop(1.0, 'rgba(255,244,215,0.0)');
  g.fillStyle = core;
  g.beginPath();
  g.arc(128, 128, 30, 0, PI * 2);
  g.fill();

  const t = markShared(new THREE.CanvasTexture(c));
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function makeMoonTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');

  /* Halo plateado-azulado suave alrededor de la luna */
  const halo = g.createRadialGradient(128, 128, 36, 128, 128, 126);
  halo.addColorStop(0.0, 'rgba(218,234,255,0.72)');
  halo.addColorStop(0.28, 'rgba(170,206,255,0.34)');
  halo.addColorStop(0.62, 'rgba(120,168,240,0.10)');
  halo.addColorStop(1.0, 'rgba(110,155,230,0.0)');
  g.fillStyle = halo;
  g.fillRect(0, 0, 256, 256);

  /* Disco lunar con ligero sombreado de limbo y mares lunares */
  g.save();
  g.beginPath();
  g.arc(128, 128, 46, 0, PI * 2);
  const disc = g.createRadialGradient(116, 116, 8, 128, 128, 48);
  disc.addColorStop(0.0, '#ffffff');
  disc.addColorStop(0.7, '#eef4ff');
  disc.addColorStop(1.0, '#c8d7ee');
  g.fillStyle = disc;
  g.fill();
  g.clip();

  /* Mares lunares sutiles */
  const craters = [
    [110, 114, 15, 'rgba(142,160,190,0.30)'],
    [144, 134, 18, 'rgba(138,156,188,0.28)'],
    [122, 152, 11, 'rgba(145,162,192,0.26)'],
    [146, 108, 10, 'rgba(150,168,198,0.22)'],
    [100, 140, 9,  'rgba(148,165,195,0.22)'],
    [128, 98,  8,  'rgba(155,172,200,0.18)']
  ];
  for (let i = 0; i < craters.length; i++) {
    const [cx, cy, cr, col] = craters[i];
    g.fillStyle = col;
    g.beginPath();
    g.arc(cx, cy, cr, 0, PI * 2);
    g.fill();
  }
  g.restore();

  const t = markShared(new THREE.CanvasTexture(c));
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/* ---------- Domo celeste mejorado (banda de horizonte + halo solar dinámico + halo lunar) ---------- */
export function createSkyDome() {
  const skyUniforms = {
    uTopColor:      { value: new THREE.Color(0x1e66d1) },
    uHorizonColor:  { value: new THREE.Color(0x94cdff) },
    uBandColor:     { value: new THREE.Color(0xc2e6ff) },
    uBandStrength:  { value: 0.32 },
    uGroundColor:   { value: new THREE.Color(0x3a4f66) },
    uSunDir:        { value: new THREE.Vector3(0, 1, 0) },
    uSunGlowColor:  { value: new THREE.Color(0xffbe7d) },
    uSunGlow:       { value: 0.15 },
    uMoonDir:       { value: new THREE.Vector3(0, -1, 0) },
    uMoonGlowColor: { value: _moonGlowColor.clone() },
    uMoonGlow:      { value: 0.0 }
  };

  const skyGeo = markShared(new THREE.SphereGeometry(100, 28, 16));
  const skyMat = markShared(new THREE.ShaderMaterial({
    uniforms: skyUniforms,
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: false,
    fog: false,
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uTopColor;
      uniform vec3 uHorizonColor;
      uniform vec3 uBandColor;
      uniform float uBandStrength;
      uniform vec3 uGroundColor;
      uniform vec3 uSunDir;
      uniform vec3 uSunGlowColor;
      uniform float uSunGlow;
      uniform vec3 uMoonDir;
      uniform vec3 uMoonGlowColor;
      uniform float uMoonGlow;
      varying vec3 vDir;

      void main() {
        vec3 dir = normalize(vDir);
        float h = dir.y;
        vec3 col;

        if (h >= 0.0) {
          float t = pow(clamp(h, 0.0, 1.0), 0.52);
          col = mix(uHorizonColor, uTopColor, t);
          /* Banda atmosférica sobre el horizonte (amanecer, atardecer y bruma lunar) */
          float band = exp(-h * 6.8) * uBandStrength;
          float sunAz = max(0.0, dot(normalize(vec3(dir.x, 0.0, dir.z)), normalize(vec3(uSunDir.x, 0.0, uSunDir.z) + vec3(1e-4))));
          float azBoost = mix(0.65, 1.25, pow(sunAz, 1.6));
          col = mix(col, uBandColor, clamp(band * azBoost, 0.0, 0.85));
        } else {
          float t = clamp(-h * 4.0, 0.0, 1.0);
          col = mix(uHorizonColor, uGroundColor, t);
        }

        if (uSunGlow > 0.001) {
          float sd = max(0.0, dot(dir, normalize(uSunDir)));
          float horFade = 1.0 - clamp(abs(h) * 1.45, 0.0, 0.72);
          float wideGlow = pow(sd, 4.5) * 0.58 * horFade;
          float coreGlow = pow(sd, 36.0) * 0.42;
          col += uSunGlowColor * (wideGlow + coreGlow) * uSunGlow;
        }

        if (uMoonGlow > 0.001) {
          float md = max(0.0, dot(dir, normalize(uMoonDir)));
          float mHalo = (pow(md, 10.0) * 0.24 + pow(md, 72.0) * 0.32) * uMoonGlow;
          col += uMoonGlowColor * mHalo * smoothstep(-0.08, 0.14, h);
        }

        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `
  }));

  const skyDome = new THREE.Mesh(skyGeo, skyMat);
  skyDome.frustumCulled = false;
  skyDome.renderOrder = -100;
  return { skyDome, skyUniforms };
}

/* ---------- Interpolación cíclica de keyframes de 24h ---------- */
function sampleTimeKeys(rawHour) {
  const h = ((rawHour % 24) + 24) % 24;
  const n = TIME_KEYS.length;
  let i0 = n - 1;
  let i1 = 0;

  for (let i = 0; i < n; i++) {
    if (TIME_KEYS[i].t <= h) {
      i0 = i;
      i1 = (i + 1) % n;
    } else {
      break;
    }
  }

  const k0 = TIME_KEYS[i0];
  const k1 = TIME_KEYS[i1];
  const span = i1 === 0 ? (24 - k0.t + k1.t) : (k1.t - k0.t);
  const offset = h >= k0.t ? (h - k0.t) : (24 - k0.t + h);
  const u = span > 0 ? Math.max(0, Math.min(1, offset / span)) : 0;
  /* Suavizado hermite para transiciones sin quiebres entre tramos */
  const f = u * u * (3 - 2 * u);

  _base.skyTop.copy(k0.skyTop).lerp(k1.skyTop, f);
  _base.skyHor.copy(k0.skyHor).lerp(k1.skyHor, f);
  _base.skyBand.copy(k0.skyBand).lerp(k1.skyBand, f);
  _base.bandStr = k0.bandStr + (k1.bandStr - k0.bandStr) * f;
  _base.hemiSky.copy(k0.hemiSky).lerp(k1.hemiSky, f);
  _base.hemiGnd.copy(k0.hemiGnd).lerp(k1.hemiGnd, f);
  _base.hemiInt = (k0.hemiInt + (k1.hemiInt - k0.hemiInt) * f) * PI;
  _base.dirCol.copy(k0.dirCol).lerp(k1.dirCol, f);
  _base.dirInt = (k0.dirInt + (k1.dirInt - k0.dirInt) * f) * PI;
  _base.sunSpriteCol.copy(k0.sunSpriteCol).lerp(k1.sunSpriteCol, f);
  _base.sunGlowCol.copy(k0.sunGlowCol).lerp(k1.sunGlowCol, f);
  _base.sunGlow = k0.sunGlow + (k1.sunGlow - k0.sunGlow) * f;
  _base.moonGlow = k0.moonGlow + (k1.moonGlow - k0.moonGlow) * f;
  _base.cloudCol.copy(k0.cloudCol).lerp(k1.cloudCol, f);
  _base.waterCol.copy(k0.waterCol).lerp(k1.waterCol, f);
  _base.outerWaterCol.copy(k0.outerWaterCol).lerp(k1.outerWaterCol, f);
  _base.exposure = k0.exposure + (k1.exposure - k0.exposure) * f;
  _base.phaseLabel = f < 0.5 ? k0.label : k1.label;
}

/* ---------- Actualización principal del ciclo Sol/Luna (reemplaza el núcleo de skyU) ---------- */
export function updateTimeOfDayLighting(worldRefs) {
  const { G, P, time } = GameState;
  const a = (time.T - 6) / 12 * PI;
  const s = Math.sin(a);
  const cosA = Math.cos(a);

  sampleTimeKeys(time.T);

  const dayAmt = smoothstep(-0.04, 0.24, s);
  const nightAmt = 1 - smoothstep(-0.02, 0.28, s);
  _base.dayAmt = dayAmt;
  _base.nightAmt = nightAmt;
  _base.sunElev = s;
  time.night = nightAmt;

  /* Vectores exactos de Sol y Luna */
  _sunDirTmp.set(cosA * 90, s * 100, 35).normalize();
  _moonDirTmp.copy(_sunDirTmp).negate();

  /* Transición suave sin salto de sombras entre Sol (s >= 0) y Luna (s < 0) */
  const isMoonPhase = s < 0;
  _base.isMoonPhase = isMoonPhase;
  const activeWeight = isMoonPhase
    ? smoothstep(0.0, 0.16, -s)
    : smoothstep(0.0, 0.14, s);
  _base.dirInt *= activeWeight;

  const isZombiePlane = G.inside === 10;
  const ind = G.inside >= 0;

  sk.copy(_base.skyHor);
  S.background = isZombiePlane ? _zombiePlaneBg : sk;
  S.fog.color.copy(isZombiePlane ? _zombiePlaneBg : sk);

  if (worldRefs.skyDome) {
    worldRefs.skyDome.visible = !GameState.O.perf && !isZombiePlane;
  }

  if (worldRefs.skyUniforms) {
    const u = worldRefs.skyUniforms;
    u.uTopColor.value.copy(_base.skyTop);
    u.uHorizonColor.value.copy(_base.skyHor);
    u.uBandColor.value.copy(_base.skyBand);
    u.uBandStrength.value = _base.bandStr;
    u.uGroundColor.value.copy(_base.hemiGnd).multiplyScalar(0.68);
    u.uSunDir.value.copy(_sunDirTmp);
    u.uSunGlowColor.value.copy(_base.sunGlowCol);
    u.uSunGlow.value = _base.sunGlow;
    u.uMoonDir.value.copy(_moonDirTmp);
    u.uMoonGlow.value = _base.moonGlow;
  }

  /* Luces principales y exposición ACESFilmic */
  if (Cam && sun) {
    hemi.color.copy(_base.hemiSky);
    hemi.groundColor.copy(_base.hemiGnd);
    hemi.intensity = ind ? 0 : _base.hemiInt;

    sun.color.copy(_base.dirCol);
    sun.intensity = ind ? 0 : _base.dirInt;

    const sx = Math.round(P.x * 0.5) * 2;
    const sz = Math.round(P.z * 0.5) * 2;
    const sy = Math.max(0, Math.round(P.y * 0.5) * 2);

    if (isMoonPhase) {
      const mElev = Math.max(0.24, -s);
      sun.position.set(sx - cosA * 90, sy + mElev * 100 + 8, sz - 35);
    } else {
      const sElev = Math.max(0.16, s);
      sun.position.set(sx + cosA * 90, sy + sElev * 100 + 8, sz + 35);
    }
    sun.target.position.set(sx, sy, sz);
    plight.intensity = 0;

    /* Sombras activas tanto de día (sol) como de noche (luna) cuando hay intensidad direccional */
    GraphicsController.syncSunShadowActive(!ind && sun.intensity > 0.08);
  }

  R.toneMappingExposure = ind ? INDOOR_EXPOSURE : _base.exposure;

  /* Emisivos de barrio: ventanas cálidas y faroles encendidos al caer el sol */
  const em = smoothstep(0.05, 0.72, nightAmt);
  winMat.emissive.setRGB(em * 1.05, em * 0.80, em * 0.42);
  lampMat.emissive.setRGB(em * 1.15, em * 0.94, em * 0.56);

  /* Las ópticas de vehículos se controlan por vehículo en updateVehicleLights() */
  hl.emissive.setRGB(0, 0, 0);
  peuGlow.emissive.setRGB(0, 0, 0);

  const hgm = worldRefs.houseGlassMats;
  if (hgm) {
    for (let i = 0; i < hgm.length; i++) {
      hgm[i].emissive.setRGB(em * 0.78, em * 0.58, em * 0.28);
    }
  }
}

/* ---------- Actualización visual de Sol, Luna, Nubes y Estrellas (desde updateWorld) ---------- */
export function updateCelestialVisuals(worldRefs, isOut, perfOn) {
  const { W, time } = GameState;
  const a = (time.T - 6) / 12 * PI;
  const s = Math.sin(a);
  const wc = W.cl || 0;
  const skyDist = Math.min(270, (Cam.far || 270) * 0.88);
  SCRATCH.dv.set(Math.cos(a) * 90, s * 100, 35).normalize();

  if (worldRefs.sn) {
    worldRefs.sn.position.copy(Cam.position).addScaledVector(SCRATCH.dv, skyDist);
    worldRefs.sn.material.color.copy(_base.sunSpriteCol);
    const sunOp = smoothstep(-0.04, 0.14, s) * (1 - wc * 0.78);
    worldRefs.sn.material.opacity = sunOp;
    worldRefs.sn.visible = isOut && sunOp > 0.01;
  }

  if (worldRefs.moon) {
    worldRefs.moon.position.copy(Cam.position).addScaledVector(SCRATCH.dv, -skyDist);
    const moonElev = -SCRATCH.dv.y;
    const moonOp = smoothstep(-0.08, 0.18, moonElev) * (1 - _base.dayAmt * 0.88) * (1 - wc * 0.75);
    worldRefs.moon.material.opacity = moonOp;
    worldRefs.moon.visible = isOut && moonOp > 0.01;
  }

  if (worldRefs.st && !perfOn) {
    worldRefs.st.position.copy(Cam.position);
    const stScale = Math.min(1, ((Cam.far || 290) * 0.86) / 290);
    worldRefs.st.scale.setScalar(stScale);
    const stOp = smoothstep(0.18, 0.88, _base.nightAmt) * (1 - wc * 0.92) * (isOut ? 1 : 0);
    worldRefs.st.material.opacity = stOp;
    worldRefs.st.visible = stOp > 0.01;
  }

  if (!perfOn && worldRefs.cloudMat) {
    const cloudOp = Math.min(0.95, (0.24 + 0.44 * _base.dayAmt + 0.12 * _base.nightAmt) * (1 + wc * 0.95));
    worldRefs.cloudMat.opacity = cloudOp;
    _overcastCloud.copy(_overcastNight).lerp(_overcastDay, _base.dayAmt).multiplyScalar(1.18);
    worldRefs.cloudMat.color.copy(_base.cloudCol).lerp(_overcastCloud, wc * 0.65);
  }
}

/* ---------- Integración climática no-acumulativa (llamada cada frame desde weather.js) ---------- */
export function applyWeatherLighting(worldRefs, cloudFrac, fogFrac, rainFrac, flashAmt) {
  const { G } = GameState;
  const wc = Math.max(0, Math.min(1, cloudFrac || 0));
  const wf = Math.max(0, Math.min(1, fogFrac || 0));
  const wr = Math.max(0, Math.min(1, rainFrac || 0));
  const fl = Math.max(0, Math.min(1, flashAmt || 0));
  const isOut = G.inside < 0;
  const isZombiePlane = G.inside === 10;

  /* Color nublado/bruma dependiente de la hora — piso nocturno azul-grisáceo legible, nunca negro */
  const day = _base.dayAmt;
  const twi = Math.max(0, 1 - Math.abs(_base.sunElev) * 4.5);
  _overcastCol.copy(_overcastNight).lerp(_overcastDay, day);
  if (twi > 0.01) _overcastCol.lerp(_overcastTwilight, twi * 0.55);

  const wMix = Math.min(0.82, wc * 0.62 + wf * 0.44);
  sk.copy(_base.skyHor).lerp(_overcastCol, wMix);
  if (fl > 0.01 && isOut) {
    sk.lerp(_skyFlash, Math.min(0.42, fl * 0.35));
  }

  /* Niebla alineada al horizonte (excepto plano zombie) */
  if (isZombiePlane) {
    S.fog.color.setHex(0x0a0d12);
    S.fog.near = 12;
    S.fog.far = 58;
  } else {
    S.fog.color.copy(sk);
    S.fog.far = Cam.far * 0.80 * (1 - 0.62 * wf - 0.14 * wr);
    S.fog.near = Math.max(2, Cam.far * 0.18 * (1 - 0.82 * wf));
  }

  /* Sincronizar SkyDome desde valores base (sin drift acumulativo) */
  if (worldRefs.skyDome && worldRefs.skyDome.visible && worldRefs.skyUniforms) {
    const u = worldRefs.skyUniforms;
    const domeMix = Math.min(0.86, wc * 0.70 + wf * 0.42);
    _overcastTop.copy(_overcastCol).multiplyScalar(0.82);
    u.uHorizonColor.value.copy(sk);
    u.uTopColor.value.copy(_base.skyTop).lerp(_overcastTop, domeMix);
    u.uBandColor.value.copy(_base.skyBand).lerp(sk, domeMix * 0.85);
    u.uBandStrength.value = _base.bandStr * (1 - wc * 0.65);
    u.uSunGlow.value = _base.sunGlow * Math.max(0, 1 - wc * 0.88);
    u.uMoonGlow.value = _base.moonGlow * Math.max(0.12, 1 - wc * 0.78);
    if (fl > 0.01 && isOut) {
      const fm = Math.min(0.45, fl * 0.38);
      u.uTopColor.value.lerp(_skyFlash, fm);
      u.uHorizonColor.value.lerp(_skyFlash, fm);
      u.uBandColor.value.lerp(_skyFlash, fm);
    }
    u.uGroundColor.value.copy(_base.hemiGnd).lerp(sk, 0.35).multiplyScalar(0.65);
  }

  /* Modular luces exteriores siempre desde _base (corrige el bug de perf + clima) */
  if (isOut) {
    const dirAtten = _base.isMoonPhase
      ? (1 - 0.45 * wc - 0.10 * wf)
      : (1 - 0.60 * wc - 0.12 * wf);
    const hemiAtten = _base.isMoonPhase
      ? (1 - 0.06 * wc)
      : (1 - 0.16 * wc);

    sun.intensity = Math.max(0, _base.dirInt * dirAtten);
    hemi.intensity = Math.max(0, _base.hemiInt * hemiAtten) + fl * 2.1 * PI;
    GraphicsController.syncSunShadowActive(sun.intensity > 0.08);
  }

  /* Teñido suave del agua del mar según hora del día y clima */
  const waterWeatherMix = Math.min(0.65, wc * 0.5 + wr * 0.25);
  if (worldRefs.seaWaterMat) {
    _tmpWater.copy(_overcastWater).multiplyScalar(0.55 + 0.55 * day);
    worldRefs.seaWaterMat.color.copy(_base.waterCol).lerp(_tmpWater, waterWeatherMix);
  }
  if (worldRefs.outerSeaMat) {
    _tmpWater.copy(_overcastOuterWater).multiplyScalar(0.55 + 0.55 * day);
    worldRefs.outerSeaMat.color.copy(_base.outerWaterCol).lerp(_tmpWater, waterWeatherMix);
  }
}

export function getLightingDebugInfo() {
  const h = ((GameState.time.T % 24) + 24) % 24;
  const hh = String(Math.floor(h)).padStart(2, '0');
  const mm = String(Math.floor((h % 1) * 60)).padStart(2, '0');
  return {
    time: `${hh}:${mm}`,
    phase: _base.phaseLabel,
    source: _base.isMoonPhase ? 'Luna' : 'Sol',
    nightAmt: +_base.nightAmt.toFixed(2),
    exposure: +R.toneMappingExposure.toFixed(2)
  };
}
