/* ===== src/graphics.js — Renderer, escena, geometrías unitarias, GraphicsController y BlobShadows ===== */
import { GameState, SCRATCH, $, cl } from './state.js';

export const GPU = !!globalThis.__WEBGPU;
export const R = new (GPU ? THREE.WebGPURenderer : THREE.WebGLRenderer)({ canvas: $('c'), antialias: true, powerPreference: 'high-performance' });
if (GPU) {
  let ok = false;
  try { await R.init(); ok = !!R.backend.isWebGPUBackend; } catch (e) { console.error(e); }
  if (!ok) {
    /* El equipo no puede con WebGPU: volver a WebGL */
    localStorage.removeItem('gtac_webgpu');
    location.reload();
    await new Promise(() => {});
  }
}
R.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
R.shadowMap.enabled = true;
R.shadowMap.autoUpdate = false;
R.shadowMap.needsUpdate = true;
R.toneMapping = THREE.ACESFilmicToneMapping;
R.toneMappingExposure = 1.15;
R.outputColorSpace = THREE.SRGBColorSpace;

export const S = new THREE.Scene();
export const Cam = new THREE.PerspectiveCamera(62, 1, 0.1, 330);
S.fog = new THREE.Fog(0x8ec5ff, 50, 250);

export const cD = new THREE.Color(0x8ec5ff);
export const cN = new THREE.Color(0x070b1f);
export const cS = new THREE.Color(0xff9560);
export const sk = new THREE.Color();
S.background = sk;

/* Luces */
export const hemi = new THREE.HemisphereLight(0xcfe3ff, 0x556644, 0.7 * Math.PI);
export const sun = new THREE.DirectionalLight(0xfff2d8, 1.1 * Math.PI);
export const plight = new THREE.PointLight(0xffd9a0, 0, 45, 0);
plight.visible = false;
export const iL = new THREE.PointLight(0xfff0d8, 0, 40, 0);

sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024);
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.03;
{
  const c = sun.shadow.camera;
  c.left = c.bottom = -55;
  c.right = c.top = 55;
  c.far = 260;
}
S.add(hemi, sun, sun.target, plight);

/* WebGPURenderer controla la actualización de sombras por luz */
if (GPU) {
  sun.shadow.autoUpdate = false;
  sun.shadow.needsUpdate = true;
  Object.defineProperty(R.shadowMap, 'needsUpdate', {
    get: () => sun.shadow.needsUpdate,
    set: v => { if (v) sun.shadow.needsUpdate = true; }
  });
}

/* Partículas: WebGPU solo dibuja puntos de 1 px, así que ahí se usan sprites instanciados */
export function mkPoints(geo, opts) {
  if (!GPU) return new THREE.Points(geo, new THREE.PointsMaterial(opts));
  const { instancedBufferAttribute, texture, uv, vec4 } = globalThis.TSL;
  const inst = name => {
    const a = new THREE.InstancedBufferAttribute(geo.getAttribute(name).array, 3);
    geo.setAttribute(name, a);
    return a;
  };
  const pos = inst('position');
  const { vertexColors, ...rest } = opts;
  const m = new THREE.PointsNodeMaterial(rest);
  m.positionNode = instancedBufferAttribute(pos);
  if (vertexColors) m.colorNode = vec4(instancedBufferAttribute(inst('color')), 1).mul(texture(opts.map, uv()));
  const s = new THREE.Sprite(m);
  s.count = pos.count;
  s.raycast = () => {};
  return s;
}

/* Raíces de mundo e interiores */
export const WORLD_ROOT = new THREE.Group();
export const INTERIORS_ROOT = new THREE.Group();
INTERIORS_ROOT.visible = false;
INTERIORS_ROOT.add(iL);
S.add(WORLD_ROOT, INTERIORS_ROOT);

export const W2 = new THREE.Group();
WORLD_ROOT.add(W2);

/* Registro WeakSet de recursos compartidos (compatible con Three.js r128 sin depender de .userData en Texture) */
const _sharedResources = new WeakSet();

export function markShared(res) {
  if (res && typeof res === 'object') _sharedResources.add(res);
  return res;
}

export function isShared(res) {
  return !!(res && typeof res === 'object' && _sharedResources.has(res));
}

/* Geometrías unitarias compartidas (ítem 2.4) */
export const UNIT_BOX = markShared(new THREE.BoxGeometry(1, 1, 1));
export const UNIT_BOX_GROUND = markShared(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0));
export const UNIT_CYL = markShared(new THREE.CylinderGeometry(1, 1, 1, 10));
export const UNIT_CYL_6 = markShared(new THREE.CylinderGeometry(0.5, 0.5, 1, 6).translate(0, 0.5, 0));
export const UNIT_SPH = markShared(new THREE.SphereGeometry(1, 8, 6));
export const UNIT_SPH_HI = markShared(new THREE.SphereGeometry(1, 14, 10));
export const UNIT_HAIR_HI = markShared(new THREE.SphereGeometry(1, 14, 10, 0, 6.29, 0, 1.12));
export const UNIT_CONE = markShared(new THREE.ConeGeometry(0.7071, 1, 4).rotateY(Math.PI / 4).translate(0, 0.5, 0));
export const UNIT_TRACER = markShared(new THREE.BoxGeometry(0.05, 0.05, 1));
export const UNIT_BAG = markShared(new THREE.SphereGeometry(0.5, 8, 6));

/* Materiales compartidos */
const mats = {};
export function M(c) {
  let m = mats[c];
  if (!m) {
    m = markShared(new THREE.MeshLambertMaterial({ color: c }));
    m.userData.isPlainLambert = true;
    mats[c] = m;
  }
  return m;
}

export const winMat = markShared(new THREE.MeshLambertMaterial({ color: 0xffffff, emissive: 0 }));
export const lampMat = markShared(new THREE.MeshLambertMaterial({ color: 0xfff3c0, emissive: 0 }));
export const hl = markShared(new THREE.MeshLambertMaterial({ color: 0xffffee, emissive: 0 }));
export const peuGlow = markShared(new THREE.MeshLambertMaterial({ color: 0xffffff, emissive: 0x000000, side: THREE.DoubleSide }));
export const GL = markShared(new THREE.MeshLambertMaterial({ color: 0x223344, transparent: true, opacity: 0.35 }));
export const tailMat = markShared(new THREE.MeshLambertMaterial({ color: 0xb01212, emissive: 0x000000 }));
export const rearWMat = markShared(new THREE.MeshLambertMaterial({ color: 0xe6e6e6 }));
export const tracerMat = markShared(new THREE.MeshBasicMaterial({ color: 0xffe066 }));

/* Textura radial reutilizable (nubes, sol, blob-shadows, partículas) */
export function rg(a, b, srgb = true) {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  r.addColorStop(0, a);
  r.addColorStop(1, b);
  g.fillStyle = r;
  g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export const MATERIAL_TEXTURE_KEYS = [
  'map',
  'emissiveMap',
  'normalMap',
  'roughnessMap',
  'metalnessMap',
  'alphaMap',
  'aoMap',
  'bumpMap',
  'specularMap',
  'lightMap',
  'displacementMap',
  'envMap',
  'clearcoatMap',
  'clearcoatNormalMap',
  'clearcoatRoughnessMap',
  'sheenColorMap',
  'sheenRoughnessMap',
  'transmissionMap',
  'thicknessMap',
  'specularColorMap',
  'specularIntensityMap',
  'iridescenceMap',
  'iridescenceThicknessMap',
  'anisotropyMap',
  'gradientMap',
  'matcap'
];

export function disposeMaterial(mat, disposedTex = null) {
  if (!mat || isShared(mat)) return;
  const seenTex = disposedTex || new Set();
  for (let i = 0; i < MATERIAL_TEXTURE_KEYS.length; i++) {
    const key = MATERIAL_TEXTURE_KEYS[i];
    const tex = mat[key];
    if (!tex || typeof tex.dispose !== 'function') continue;
    if (key === 'envMap' && tex === S.environment) continue;
    if (isShared(tex) || seenTex.has(tex)) continue;
    seenTex.add(tex);
    tex.dispose();
  }
  if (typeof mat.dispose === 'function') mat.dispose();
}

/* Limpieza segura de recursos GPU en remociones temporales (ítem 2.4) */
export function disposeObj(obj) {
  if (!obj) return;
  if (GameState.hooks?.onDisposeObject) {
    GameState.hooks.onDisposeObject(obj);
  }
  if (obj.parent) obj.parent.remove(obj);
  const disposedGeos = new Set();
  const disposedMats = new Set();
  const disposedTex = new Set();
  obj.traverse(o => {
    if (o.isInstancedMesh && !isShared(o) && typeof o.dispose === 'function') {
      o.dispose();
    }
    if (o.geometry && !isShared(o.geometry) && !disposedGeos.has(o.geometry)) {
      disposedGeos.add(o.geometry);
      o.geometry.dispose();
    }
    if (o.material) {
      const list = Array.isArray(o.material) ? o.material : [o.material];
      for (let i = 0; i < list.length; i++) {
        const m = list[i];
        if (!m || isShared(m) || disposedMats.has(m)) continue;
        disposedMats.add(m);
        disposeMaterial(m, disposedTex);
      }
    }
  });
}

/* Blob-shadows circulares por InstancedMesh (ítem 2.4) */
const MAX_BLOBS = 180;
const blobGeo = markShared(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2));
const blobTex = markShared(rg('rgba(0,0,0,0.52)', 'rgba(0,0,0,0)', false));
const blobMat = markShared(new THREE.MeshBasicMaterial({
  map: blobTex,
  transparent: true,
  depthWrite: false,
  polygonOffset: true,
  polygonOffsetFactor: -1,
  polygonOffsetUnits: -1
}));
const blobMesh = new THREE.InstancedMesh(blobGeo, blobMat, MAX_BLOBS);
blobMesh.frustumCulled = false;
blobMesh.renderOrder = 1;
blobMesh.count = 0;
WORLD_ROOT.add(blobMesh);

export const BlobShadows = {
  mesh: blobMesh,
  _count: 0,
  begin() {
    this._count = 0;
  },
  add(x, y, z, rx, rz, yaw = 0) {
    if (this._count >= MAX_BLOBS) return;
    const d = SCRATCH.dummy;
    d.position.set(x, y + 0.04, z);
    d.rotation.set(0, yaw, 0);
    d.scale.set(rx, 1, rz);
    d.updateMatrix();
    blobMesh.setMatrixAt(this._count++, d.matrix);
  },
  commit() {
    blobMesh.count = this._count;
    blobMesh.visible = this._count > 0;
    if (this._count > 0) blobMesh.instanceMatrix.needsUpdate = true;
  }
};

/* Culling por frustum sin alocaciones por frame */
const _frustum = new THREE.Frustum();
const _projScreenMatrix = new THREE.Matrix4();
const _cullSphere = new THREE.Sphere();

export const FrustumCull = {
  update(cam) {
    cam.updateMatrixWorld();
    _projScreenMatrix.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    _frustum.setFromProjectionMatrix(_projScreenMatrix);
  },
  intersects(x, y, z, r = 1) {
    _cullSphere.center.set(x, y, z);
    _cullSphere.radius = r;
    return _frustum.intersectsSphere(_cullSphere);
  }
};

/* Presets gráficos unificados (ítem 2.3) */
const PRESETS = [
  { pr: 0.65, sh: 0, far: 150, m: 512,  shRange: 36, t: null },                       // 0: Baja (solo blob-shadows)
  { pr: 1.0,  sh: 1, far: 230, m: 1024, shRange: 40, t: THREE.PCFShadowMap },         // 1: Media (1024 PCF)
  { pr: 1.0,  sh: 1, far: 300, m: 2048, shRange: 55, t: THREE.PCFSoftShadowMap },     // 2: Alta (2048 PCFSoft)
  { pr: Math.min(devicePixelRatio || 1, 2),   sh: 1, far: 420, m: 2048, shRange: 58, t: THREE.PCFSoftShadowMap }  // 3: Ultra (2048 PCFSoft)
];

const _resizeListeners = [];
export function onResize(fn) {
  _resizeListeners.push(fn);
}

const _applyListeners = [];
export function onGraphicsApply(fn) {
  _applyListeners.push(fn);
}

export function rs() {
  R.setSize(innerWidth, innerHeight);
  Cam.aspect = innerWidth / innerHeight;
  Cam.updateProjectionMatrix();
  GraphicsController.markDirty();
  for (const fn of _resizeListeners) fn();
}

export const GraphicsController = {
  needsRedraw: true,
  _hills: null,
  _wantShadow: true,
  _sunShadowActive: true,
  _lastShadowEnabled: null,
  _lastShadowType: null,
  _lastShadowSize: 1024,
  _lastShadowRange: 55,
  _lastW: 0,
  _lastH: 0,
  _lastPR: 0,
  _adapt: { k: 1, ema: 16, accMs: 0, upSec: 0, ceil: 1, ceilSec: 0, bad: 0, coolSec: 0 },

  setHills(group) {
    this._hills = group;
    if (group) group.visible = !GameState.O.perf;
  },

  markDirty() {
    this.needsRedraw = true;
  },

  requestShadowUpdate() {
    if (R.shadowMap.enabled) R.shadowMap.needsUpdate = true;
  },

  syncSunShadowActive(active) {
    const next = !!(this._wantShadow && active);
    if (this._sunShadowActive !== next) {
      this._sunShadowActive = next;
      sun.castShadow = next;
      if (next) R.shadowMap.needsUpdate = true;
    }
  },

  applyBrightnessOnly() {
    const br = GameState.G.br;
    $('c').style.filter = Math.abs(br - 1) > 0.005 ? 'brightness(' + br + ')' : '';
    this.markDirty();
  },

  updateExposure(nightAmt = 0, sunsetAmt = 0, indoor = false) {
    const target = indoor
      ? 1.12
      : cl(1.14 + sunsetAmt * 0.07 + nightAmt * 0.14, 1.08, 1.32);
    if (Math.abs(R.toneMappingExposure - target) > 0.004) {
      R.toneMappingExposure = target;
    }
  },

  apply() {
    const { G, O: Opt, time } = GameState;
    const pf = Opt.perf ? 1 : 0;
    const Q = PRESETS[cl(G.q | 0, 0, 3)];
    const wantShadow = !pf && !!Q.sh;
    const wantType = wantShadow ? Q.t : null;
    const wantSize = wantShadow ? Q.m : 512;
    const basePr = pf ? Math.min(Q.pr, 0.78) : Q.pr;

    this._wantShadow = wantShadow;
    this._adapt.k = 1;
    this._adapt.ceil = 1;
    this._adapt.accMs = 0;
    this._adapt.upSec = 0;
    this._adapt.bad = 0;
    this._adapt.coolSec = 0;

    const targetPR = Math.max(0.45, basePr * G.res * this._adapt.k);
    const prChanged = this._lastPR !== targetPR;
    if (prChanged) {
      R.setPixelRatio(targetPR);
      this._lastPR = targetPR;
    }

    let shaderDirty = false;
    if (this._lastShadowEnabled !== wantShadow) {
      R.shadowMap.enabled = wantShadow;
      sun.castShadow = wantShadow && this._sunShadowActive;
      this._lastShadowEnabled = wantShadow;
      shaderDirty = true;
    } else {
      sun.castShadow = wantShadow && this._sunShadowActive;
    }
    if (wantShadow && wantType && this._lastShadowType !== wantType) {
      R.shadowMap.type = wantType;
      this._lastShadowType = wantType;
      shaderDirty = true;
    }
    if (wantShadow && this._lastShadowSize !== wantSize) {
      sun.shadow.mapSize.set(wantSize, wantSize);
      if (!GPU && sun.shadow.map) {
        sun.shadow.map.dispose();
        sun.shadow.map = null;
      }
      this._lastShadowSize = wantSize;
      shaderDirty = true;
    }
    if (wantShadow && this._lastShadowRange !== Q.shRange) {
      const sc = sun.shadow.camera;
      sc.left = sc.bottom = -Q.shRange;
      sc.right = sc.top = Q.shRange;
      sc.far = 220;
      sc.updateProjectionMatrix();
      this._lastShadowRange = Q.shRange;
    }

    R.toneMapping = THREE.ACESFilmicToneMapping;
    R.outputColorSpace = THREE.SRGBColorSpace;

    const wantFar = pf ? Math.min(Q.far, 128) : Q.far;
    if (Cam.far !== wantFar) {
      Cam.far = wantFar;
      Cam.updateProjectionMatrix();
    }
    S.fog.far = wantFar * 0.78;
    S.fog.near = wantFar * 0.18;

    if (shaderDirty) {
      const seenMats = new Set();
      S.traverse(o => {
        if (o.material) {
          if (Array.isArray(o.material)) {
            for (let i = 0; i < o.material.length; i++) {
              const m = o.material[i];
              if (m && !seenMats.has(m)) { seenMats.add(m); m.needsUpdate = true; }
            }
          } else if (!seenMats.has(o.material)) {
            seenMats.add(o.material);
            o.material.needsUpdate = true;
          }
        }
      });
    }

    if (typeof document !== 'undefined' && document.body) {
      document.body.classList.toggle('perf-mode', !!pf);
    }

    if (this._hills) this._hills.visible = !pf;
    this.applyBrightnessOnly();
    time.FI = G.fps ? 1000 / G.fps : 0;
    if (this._lastW !== innerWidth || this._lastH !== innerHeight || prChanged) {
      R.setSize(innerWidth, innerHeight);
      this._lastW = innerWidth;
      this._lastH = innerHeight;
    }
    Cam.aspect = innerWidth / innerHeight;
    Cam.updateProjectionMatrix();
    this.markDirty();
    if (wantShadow) R.shadowMap.needsUpdate = true;
    for (let i = 0; i < _applyListeners.length; i++) _applyListeners[i](pf);
  },

  /* Resolución adaptativa integrada al game loop (con histéresis y cooldown para evitar realocar el framebuffer ante picos breves) */
  tickAdapt(frameMs) {
    if (frameMs <= 0 || frameMs >= 250) return;
    const ad = this._adapt;
    const sampleMs = Math.min(frameMs, 60);
    ad.ema += (sampleMs - ad.ema) * 0.06;
    ad.accMs += frameMs;
    const sec = frameMs * 0.001;
    ad.ceilSec += sec;
    if (ad.coolSec > 0) ad.coolSec = Math.max(0, ad.coolSec - sec);
    if (ad.ceilSec >= 60) {
      ad.ceilSec = 0;
      ad.ceil = Math.min(1, ad.ceil + 0.1);
    }
    if (ad.accMs < 2500) return;
    ad.accMs = 0;
    ad.upSec += 2.5;
    if (ad.coolSec > 0) return;
    const pf = !!GameState.O.perf;
    const tg = 1000 / (GameState.G.fps || 60);
    const dropFactor = pf ? 1.30 : 1.45;
    const minK = pf ? 0.50 : 0.55;
    const upWait = pf ? 12 : 10;
    if (ad.ema > tg * dropFactor && ad.k > minK) {
      ad.bad++;
      if (ad.bad >= 2) {
        ad.bad = 0;
        ad.ceil = ad.k;
        ad.k = Math.max(minK, ad.k - 0.1);
        ad.upSec = 0;
        ad.coolSec = 5.0;
        this._applyAdaptPixelRatio();
      }
    } else {
      ad.bad = 0;
      if (ad.ema < tg * 1.12 && ad.k < ad.ceil && ad.upSec > upWait) {
        ad.k = Math.min(1, ad.k + 0.05);
        ad.upSec = 0;
        ad.coolSec = 5.0;
        this._applyAdaptPixelRatio();
      }
    }
  },

  _applyAdaptPixelRatio() {
    const { G, O: Opt } = GameState;
    const pf = Opt.perf ? 1 : 0;
    const Q = PRESETS[cl(G.q | 0, 0, 3)];
    const basePr = pf ? Math.min(Q.pr, 0.78) : Q.pr;
    const pr = Math.max(0.45, basePr * G.res * this._adapt.k);
    if (this._lastPR !== pr) {
      R.setPixelRatio(pr);
      this._lastPR = pr;
      R.setSize(innerWidth, innerHeight, false);
      this._lastW = innerWidth;
      this._lastH = innerHeight;
      this.markDirty();
    }
  }
};

addEventListener('resize', rs);
rs();
