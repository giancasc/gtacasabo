/* ===== src/lighting.js — Revamp completo de iluminación 24h (Sol, Luna, Domo Celeste, Faroles y Clima) ===== */
import { GameState, SCRATCH } from './state.js';
import {
  R, S, Cam, WORLD_ROOT, hemi, sun, plight, sk,
  winMat, lampMat, hl, peuGlow, markShared, GraphicsController
} from './graphics.js';

const PI = Math.PI;
const INDOOR_EXPOSURE = 1.15;

/* Compatibilidad automática Three.js r128 (legacy lights + sRGBEncoding) y r155+ (physical lights + SRGBColorSpace) */
const IS_MODERN_THREE = ('outputColorSpace' in R) && !('outputEncoding' in R);
const LIGHT_SCALE = IS_MODERN_THREE ? PI : 1.0;
const POINT_DECAY = IS_MODERN_THREE ? 0 : 1;

function setTextureSRGB(tex) {
  if ('colorSpace' in tex && THREE.SRGBColorSpace) {
    tex.colorSpace = THREE.SRGBColorSpace;
  } else if (THREE.sRGBEncoding !== undefined) {
    tex.encoding = THREE.sRGBEncoding;
  }
  return tex;
}

function smoothstep(e0, e1, x) {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

/* ---------- Tabla de 10 keyframes del ciclo de 24 horas (estilo GTA V / costa vibrante) ---------- */
/* Calibrada para ACESFilmicToneMapping + sRGBEncoding: noche azul-plateada legible, amanecer fresco, atardecer costero vibrante */
const RAW_KEYS = [
  {
    t: 0.0,
    label: 'Medianoche lunar',
    skyTop: 0x050c24, skyHor: 0x102145, skyBand: 0x19315e, bandStr: 0.34,
    hemiSky: 0x7099d8, hemiGnd: 0x2c3f5e, hemiInt: 0.52,
    dirCol: 0xb8d6ff, dirInt: 0.48,
    sunSpriteCol: 0xff9d66, sunGlowCol: 0xff8040, sunGlow: 0.0, moonGlow: 0.78,
    cloudCol: 0x293b5c, waterCol: 0x1a3d59, outerWaterCol: 0x11283d,
    exposure: 1.22
  },
  {
    t: 4.5,
    label: 'Madrugada',
    skyTop: 0x081330, skyHor: 0x1a2c54, skyBand: 0x353766, bandStr: 0.42,
    hemiSky: 0x7698d4, hemiGnd: 0x31405e, hemiInt: 0.51,
    dirCol: 0xb2d0ff, dirInt: 0.38,
    sunSpriteCol: 0xff9a62, sunGlowCol: 0xff8552, sunGlow: 0.08, moonGlow: 0.58,
    cloudCol: 0x38486b, waterCol: 0x1d405e, outerWaterCol: 0x132b42,
    exposure: 1.21
  },
  {
    t: 5.8,
    label: 'Alba',
    skyTop: 0x1c356e, skyHor: 0xd98475, skyBand: 0xffab85, bandStr: 0.66,
    hemiSky: 0xd1aec9, hemiGnd: 0x574e59, hemiInt: 0.62,
    dirCol: 0xffb382, dirInt: 0.48,
    sunSpriteCol: 0xff9e68, sunGlowCol: 0xff9a6e, sunGlow: 0.58, moonGlow: 0.12,
    cloudCol: 0xffbca8, waterCol: 0x355878, outerWaterCol: 0x1f3a54,
    exposure: 1.17
  },
  {
    t: 7.0,
    label: 'Amanecer fresco',
    skyTop: 0x2260bd, skyHor: 0xf5b893, skyBand: 0xffd2a6, bandStr: 0.54,
    hemiSky: 0xe8dad0, hemiGnd: 0x676b59, hemiInt: 0.74,
    dirCol: 0xffd5a6, dirInt: 0.94,
    sunSpriteCol: 0xffd9a3, sunGlowCol: 0xffbe7d, sunGlow: 0.44, moonGlow: 0.0,
    cloudCol: 0xffe8d6, waterCol: 0x3a7b99, outerWaterCol: 0x204d66,
    exposure: 1.15
  },
  {
    t: 9.5,
    label: 'Mañana clara',
    skyTop: 0x1b62cc, skyHor: 0x91cbff, skyBand: 0xbfe4ff, bandStr: 0.28,
    hemiSky: 0xd2e9ff, hemiGnd: 0x5e7250, hemiInt: 0.80,
    dirCol: 0xfff4de, dirInt: 1.20,
    sunSpriteCol: 0xfff6dc, sunGlowCol: 0xffe4b3, sunGlow: 0.16, moonGlow: 0.0,
    cloudCol: 0xffffff, waterCol: 0x3c88ab, outerWaterCol: 0x1e5370,
    exposure: 1.14
  },
  {
    t: 13.0,
    label: 'Mediodía costero',
    skyTop: 0x1457c2, skyHor: 0x80c2ff, skyBand: 0xb5e0ff, bandStr: 0.22,
    hemiSky: 0xd9ecff, hemiGnd: 0x647754, hemiInt: 0.84,
    dirCol: 0xfff8ed, dirInt: 1.28,
    sunSpriteCol: 0xfffaf0, sunGlowCol: 0xfff0cc, sunGlow: 0.10, moonGlow: 0.0,
    cloudCol: 0xffffff, waterCol: 0x378db5, outerWaterCol: 0x1c5270,
    exposure: 1.12
  },
  {
    t: 16.4,
    label: 'Golden Hour',
    skyTop: 0x1f5bb3, skyHor: 0xf0b578, skyBand: 0xffc475, bandStr: 0.54,
    hemiSky: 0xffe0b5, hemiGnd: 0x70664c, hemiInt: 0.77,
    dirCol: 0xffc880, dirInt: 1.12,
    sunSpriteCol: 0xffcc7a, sunGlowCol: 0xffaa4d, sunGlow: 0.48, moonGlow: 0.0,
    cloudCol: 0xffeac4, waterCol: 0x3d7a94, outerWaterCol: 0x204d66,
    exposure: 1.14
  },
  {
    t: 18.0,
    label: 'Atardecer costero',
    skyTop: 0x22235c, skyHor: 0xeb7046, skyBand: 0xff8345, bandStr: 0.74,
    hemiSky: 0xe3947f, hemiGnd: 0x57434b, hemiInt: 0.65,
    dirCol: 0xff8a4f, dirInt: 0.70,
    sunSpriteCol: 0xff7b3d, sunGlowCol: 0xff6a33, sunGlow: 0.76, moonGlow: 0.08,
    cloudCol: 0xffa380, waterCol: 0x455575, outerWaterCol: 0x25334d,
    exposure: 1.17
  },
  {
    t: 19.2,
    label: 'Hora azul',
    skyTop: 0x0d1b42, skyHor: 0x313c73, skyBand: 0x754569, bandStr: 0.48,
    hemiSky: 0x7b96d1, hemiGnd: 0x364363, hemiInt: 0.56,
    dirCol: 0xa6c6ff, dirInt: 0.34,
    sunSpriteCol: 0xff7538, sunGlowCol: 0xd15d4b, sunGlow: 0.18, moonGlow: 0.52,
    cloudCol: 0x565f8a, waterCol: 0x244669, outerWaterCol: 0x162e47,
    exposure: 1.21
  },
  {
    t: 21.2,
    label: 'Noche lunar',
    skyTop: 0x060f2b, skyHor: 0x12244a, skyBand: 0x1d3769, bandStr: 0.36,
    hemiSky: 0x729ad8, hemiGnd: 0x2e4263, hemiInt: 0.52,
    dirCol: 0xb8d6ff, dirInt: 0.47,
    sunSpriteCol: 0xff9d66, sunGlowCol: 0xff8040, sunGlow: 0.0, moonGlow: 0.76,
    cloudCol: 0x2c3f63, waterCol: 0x1c3f5c, outerWaterCol: 0x122a40,
    exposure: 1.22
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
  skyTop: new THREE.Color(0x1b62cc),
  skyHor: new THREE.Color(0x91cbff),
  skyBand: new THREE.Color(0xbfe4ff),
  bandStr: 0.28,
  hemiSky: new THREE.Color(0xd2e9ff),
  hemiGnd: new THREE.Color(0x5e7250),
  hemiInt: 0.80 * LIGHT_SCALE,
  dirCol: new THREE.Color(0xfff4de),
  dirInt: 1.20 * LIGHT_SCALE,
  sunSpriteCol: new THREE.Color(0xfff6dc),
  sunGlowCol: new THREE.Color(0xffe4b3),
  sunGlow: 0.16,
  moonGlow: 0.0,
  cloudCol: new THREE.Color(0xffffff),
  waterCol: new THREE.Color(0x3c88ab),
  outerWaterCol: new THREE.Color(0x1e5370),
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
const _overcastDay = new THREE.Color(0x8894a3);
const _overcastTwilight = new THREE.Color(0x3e4761);
const _overcastNight = new THREE.Color(0x17253d);
const _overcastCol = new THREE.Color();
const _overcastTop = new THREE.Color();
const _overcastWater = new THREE.Color(0x284659);
const _overcastOuterWater = new THREE.Color(0x182c3b);
const _overcastCloud = new THREE.Color();
const _moonGlowColor = new THREE.Color(0x98c2ff);
const _sunDirTmp = new THREE.Vector3(0, 1, 0);
const _moonDirTmp = new THREE.Vector3(0, -1, 0);
const _tmpWater = new THREE.Color();

/* ---------- Pool de 4 PointLights cálidos para los faroles más cercanos ---------- */
const STREET_LAMP_POOL_SIZE = 4;
const STREET_LAMP_RANGE = 24;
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
    const l = new THREE.PointLight(0xffc875, 0, STREET_LAMP_RANGE, POINT_DECAY);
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

  const baseLampInt = 1.35 * LIGHT_SCALE * smoothstep(0.04, 0.55, nightAmt);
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

  const outer = g.createRadialGradient(128, 128, 14, 128, 128, 126);
  outer.addColorStop(0.0, 'rgba(255,255,255,1.0)');
  outer.addColorStop(0.18, 'rgba(255,250,235,0.96)');
  outer.addColorStop(0.32, 'rgba(255,235,195,0.56)');
  outer.addColorStop(0.60, 'rgba(255,215,155,0.16)');
  outer.addColorStop(1.0, 'rgba(255,195,120,0.0)');
  g.fillStyle = outer;
  g.fillRect(0, 0, 256, 256);

  const core = g.createRadialGradient(128, 128, 0, 128, 128, 30);
  core.addColorStop(0.0, 'rgba(255,255,255,1.0)');
  core.addColorStop(0.76, 'rgba(255,252,240,1.0)');
  core.addColorStop(1.0, 'rgba(255,244,215,0.0)');
  g.fillStyle = core;
  g.beginPath();
  g.arc(128, 128, 30, 0, PI * 2);
  g.fill();

  return setTextureSRGB(markShared(new THREE.CanvasTexture(c)));
}

export function makeMoonTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');

  const halo = g.createRadialGradient(128, 128, 36, 128, 128, 126);
  halo.addColorStop(0.0, 'rgba(218,234,255,0.72)');
  halo.addColorStop(0.28, 'rgba(170,206,255,0.34)');
  halo.addColorStop(0.62, 'rgba(120,168,240,0.10)');
  halo.addColorStop(1.0, 'rgba(110,155,230,0.0)');
  g.fillStyle = halo;
  g.fillRect(0, 0, 256, 256);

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

  return setTextureSRGB(markShared(new THREE.CanvasTexture(c)));
}

/* ---------- Domo celeste mejorado (banda de horizonte + halo solar dinámico + halo lunar) ---------- */
export function createSkyDome() {
  const skyUniforms = {
    uTopColor:      { value: new THREE.Color(0x1b62cc) },
    uHorizonColor:  { value: new THREE.Color(0x91cbff) },
    uBandColor:     { value: new THREE.Color(0xbfe4ff) },
    uBandStrength:  { value: 0.28 },
    uGroundColor:   { value: new THREE.Color(0x3a4f66) },
    uSunDir:        { value: new THREE.Vector3(0, 1, 0) },
    uSunGlowColor:  { value: new THREE.Color(0xffbe7d) },
    uSunGlow:       { value: 0.16 },
    uMoonDir:       { value: new THREE.Vector3(0, -1, 0) },
    uMoonGlowColor: { value: _moonGlowColor.clone() },
    uMoonGlow:      { value: 0.0 }
  };

  const outputChunk = IS_MODERN_THREE
    ? '#include <colorspace_fragment>'
    : '#include <encodings_fragment>';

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
          float sunAz = max(0.0, dot(normalize(vec3(dir.x, 0.0, dir.z) + vec3(1e-4, 0.0, 0.0)), normalize(vec3(uSunDir.x, 0.0, uSunDir.z) + vec3(1e-4, 0.0, 0.0))));
          float azBoost = mix(0.65, 1.25, pow(sunAz, 1.6));
          col = mix(col, uBandColor, clamp(band * azBoost, 0.0, 0.85));
        } else {
          float t = clamp(-h * 4.0, 0.0, 1.0);
          col = mix(uHorizonColor, uGroundColor, t);
        }

        if (uSunGlow > 0.001) {
          float sd = max(0.0, dot(dir, normalize(uSunDir)));
          float horFade = 1.0 - clamp(abs(h) * 1.45, 0.0, 0.72);
          float wideGlow = pow(sd, 4.5) * 0.52 * horFade;
          float coreGlow = pow(sd, 36.0) * 0.36;
          col += uSunGlowColor * (wideGlow + coreGlow) * uSunGlow;
        }

        if (uMoonGlow > 0.001) {
          float md = max(0.0, dot(dir, normalize(uMoonDir)));
          float mHalo = (pow(md, 10.0) * 0.16 + pow(md, 72.0) * 0.24) * uMoonGlow;
          col += uMoonGlowColor * mHalo * smoothstep(-0.08, 0.14, h);
        }

        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        ${outputChunk}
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
  const f = u * u * (3 - 2 * u);

  _base.skyTop.copy(k0.skyTop).lerp(k1.skyTop, f);
  _base.skyHor.copy(k0.skyHor).lerp(k1.skyHor, f);
  _base.skyBand.copy(k0.skyBand).lerp(k1.skyBand, f);
  _base.bandStr = k0.bandStr + (k1.bandStr - k0.bandStr) * f;
  _base.hemiSky.copy(k0.hemiSky).lerp(k1.hemiSky, f);
  _base.hemiGnd.copy(k0.hemiGnd).lerp(k1.hemiGnd, f);
  _base.hemiInt = (k0.hemiInt + (k1.hemiInt - k0.hemiInt) * f) * LIGHT_SCALE;
  _base.dirCol.copy(k0.dirCol).lerp(k1.dirCol, f);
  _base.dirInt = (k0.dirInt + (k1.dirInt - k0.dirInt) * f) * LIGHT_SCALE;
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
    u.uGroundColor.value.copy(_base.hemiGnd).multiplyScalar(0.55);
    u.uSunDir.value.copy(_sunDirTmp);
    u.uSunGlowColor.value.copy(_base.sunGlowCol);
    u.uSunGlow.value = _base.sunGlow;
    u.uMoonDir.value.copy(_moonDirTmp);
    u.uMoonGlow.value = _base.moonGlow;
  }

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

    GraphicsController.syncSunShadowActive(!ind && sun.intensity > 0.03 * LIGHT_SCALE);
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
    const cloudOp = Math.min(0.95, (0.24 + 0.44 * _base.dayAmt + 0.14 * _base.nightAmt) * (1 + wc * 0.95));
    worldRefs.cloudMat.opacity = cloudOp;
    _overcastCloud.copy(_overcastNight).lerp(_overcastDay, _base.dayAmt).multiplyScalar(1.25);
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
    _overcastTop.copy(_overcastCol).multiplyScalar(0.80);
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
    u.uGroundColor.value.copy(_base.hemiGnd).lerp(sk, 0.35).multiplyScalar(0.55);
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
    hemi.intensity = Math.max(0, _base.hemiInt * hemiAtten) + fl * 2.1 * LIGHT_SCALE;
    GraphicsController.syncSunShadowActive(sun.intensity > 0.03 * LIGHT_SCALE);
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
