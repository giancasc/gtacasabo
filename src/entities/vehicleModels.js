/* ===== src/entities/vehicleModels.js — Fábricas de vehículos (autos, motos, bus, patrulla) y spawnVeh ===== */
import { GameState, pick } from '../state.js';
import { GL, M, WORLD_ROOT, hl, markShared, tailMat } from '../graphics.js';
import { _nightBackMats, _nightFrontMats } from './shared.js';
import {
  attachGlbDetail, bx, optimizeGlbMeshes, rigMergedFourWheelGlb, rigWheelObjects, wheel, wrapLowPoly
} from './builders.js';

/* ---------- Caché genérica de templates GLB para vehículos (permite clonar en multijugador sin caer a low-poly) ---------- */
const _vehGlbStores = Object.create(null);

function getVehGlbStore(key) {
  return _vehGlbStores[key] || (_vehGlbStores[key] = { tpl: null, clips: null, list: [] });
}

function registerVehGlb(key, g) {
  const st = getVehGlbStore(key);
  if (st.tpl) {
    if (!g.userData['glb_' + key]) {
      g.userData['glb_' + key] = 1;
      attachGlbDetail(g, st.tpl.clone(), 1.52, 1.8, st.clips);
    }
  } else {
    st.list.push(g);
  }
  return g;
}

export function setVehGlbTemplate(key, w, clips = null) {
  const st = getVehGlbStore(key);
  st.tpl = w;
  st.clips = clips || (w && w._doorClips) || null;
  for (let i = 0; i < st.list.length; i++) {
    const g = st.list[i];
    if (g && !g.userData['glb_' + key]) {
      g.userData['glb_' + key] = 1;
      attachGlbDetail(g, w.clone(), 1.52, 1.8, st.clips);
    }
  }
  st.list.length = 0;
}

/* ---------- Vehículos: PEU64 reservado para deportivos y patrullas + sedanes civiles coloridos (ítem 4.3) ---------- */
export const peu = { tpl: null, list: [], paintCache: new Map() };
const SPORT_COLORS = [0xd32f2f, 0xfdd835, 0x1e88e5, 0xff6f00, 0xeeeeee, 0x00acc1];
const CIVIL_COLORS = [0xd32f2f, 0x1976d2, 0xf9a825, 0xeeeeee, 0x2e7d32, 0x6a1b9a, 0x37474f, 0xff7043, 0x00897b, 0xc0ca33];

function getVariantPaintMat(baseMat, variantKey, hexColor, clearMap = false) {
  const cacheKey = variantKey + '_' + (baseMat.name || '') + '_' + hexColor;
  if (peu.paintCache.has(cacheKey)) return peu.paintCache.get(cacheKey);
  const cloned = baseMat.clone();
  cloned.color.setHex(hexColor);
  if (clearMap) cloned.map = null;
  cloned.userData = Object.assign({}, baseMat.userData || {});
  markShared(cloned);
  peu.paintCache.set(cacheKey, cloned);
  return cloned;
}

export function usePeu(g) {
  if (!peu.tpl || g.userData.peu) return;
  g.userData.peu = 1;
  wrapLowPoly(g);
  const inst = peu.tpl.clone();
  const variant = g.userData.peuVariant || 'sport';
  const sportCol = g.userData.sportColor || 0xd32f2f;
  inst.traverse(o => {
    if (!o.isMesh || !o.material) return;
    const nm = o.material.name || '';
    if (variant === 'patrol') {
      if (nm === 'caarPaint') {
        o.material = getVariantPaintMat(o.material, 'patrol_w', 0xf5f5f5, true);
      } else if (nm === 'car_rally_peugeot_208_wrxNone1') {
        o.material = getVariantPaintMat(o.material, 'patrol_n', 0x1a237e, true);
      }
    } else if (variant === 'sport') {
      if (nm === 'caarPaint') {
        o.material = getVariantPaintMat(o.material, 'sport', sportCol, false);
      }
    }
  });
  attachGlbDetail(g, inst, 1.52, 1.8, peu.clips);
}

function peuAdd(g, variant = 'sport', sportColor = null) {
  g.userData.peuVariant = variant;
  if (sportColor != null) g.userData.sportColor = sportColor;
  peu.tpl ? usePeu(g) : peu.list.push(g);
  return g;
}

export function car(opts = null) {
  const isSport = !!(opts && opts.sport);
  const bodyCol = isSport ? pick(SPORT_COLORS) : pick(CIVIL_COLORS);
  const g = new THREE.Group();
  /* Sedán civil estilizado (carrocería baja, capó/baúl, cabina, paragolpes, ópticas y ruedas) */
  bx(g, 1.92, 0.62, 4.25, bodyCol, 0, 0.68, 0, null, true);
  bx(g, 1.88, 0.16, 4.34, 0x263238, 0, 0.36, 0, null, false);
  bx(g, 1.56, 0.56, 2.05, bodyCol, 0, 1.24, -0.15, null, true);
  bx(g, 1.6, 0.44, 1.88, 0x1c2b3a, 0, 1.24, -0.15, GL, false);
  bx(g, 1.72, 0.18, 0.12, 0x1a1a1a, 0, 0.62, 2.13, null, false);
  for (const s of [-1, 1]) {
    bx(g, 0.38, 0.2, 0.1, 0, s * 0.64, 0.72, 2.12, hl, false);
    bx(g, 0.38, 0.18, 0.1, 0, s * 0.64, 0.72, -2.12, tailMat, false);
    wheel(g, s * 0.98, 1.32, 0.38);
    wheel(g, s * 0.98, -1.32, 0.38);
  }
  wrapLowPoly(g);
  return isSport ? peuAdd(g, 'sport', bodyCol) : g;
}

/* Superauto eléctrico (nuevo tipo 'electric' con soporte para modelo 3D GLB) */
export const ELECTRIC_MODEL_URL = 'assets/models/unbranded_tesla_model_s_high-poly.glb';
const evCyanGlow = markShared(new THREE.MeshBasicMaterial({ color: 0x00e5ff }));
const evTailGlow = markShared(new THREE.MeshBasicMaterial({ color: 0xff1744 }));
const evCabinGlass = markShared(new THREE.MeshLambertMaterial({ color: 0x0c1a28, transparent: true, opacity: 0.62 }));

export function electricCar() {
  const g = new THREE.Group();
  g.userData.vehicleType = 'electric';
  /* Chasis aerodinámico bajo + difusor de fibra de carbono */
  bx(g, 2.08, 0.48, 4.55, 0xf2f6fa, 0, 0.54, 0, null, true);
  bx(g, 2.12, 0.14, 4.65, 0x161b22, 0, 0.26, 0, null, false);
  /* Capó esculpido en cuña */
  const hood = bx(g, 1.92, 0.22, 1.65, 0xe8eff5, 0, 0.78, 1.15, null, true);
  hood.rotation.x = 0.08;
  /* Cabina panorámica oscurecida + techo deportivo */
  bx(g, 1.64, 0.46, 1.95, 0x141b24, 0, 1.04, -0.18, evCabinGlass, false);
  bx(g, 1.52, 0.1, 1.45, 0x1c2530, 0, 1.26, -0.24, null, true);
  /* Alerón trasero aerodinámico */
  bx(g, 1.98, 0.08, 0.34, 0x181e26, 0, 1.04, -2.08, null, true);
  for (const s of [-0.62, 0.62]) bx(g, 0.08, 0.28, 0.22, 0x181e26, s, 0.88, -2.04, null, false);
  /* Barras LED frontales y traseras futuristas + acentos laterales cian */
  bx(g, 1.88, 0.1, 0.08, 0, 0, 0.66, 2.28, evCyanGlow, false);
  bx(g, 1.94, 0.12, 0.08, 0, 0, 0.68, -2.28, evTailGlow, false);
  for (const s of [-1, 1]) {
    bx(g, 0.06, 0.08, 2.1, 0, s * 1.05, 0.35, 0, evCyanGlow, false);
    wheel(g, s * 1.04, 1.42, 0.4);
    wheel(g, s * 1.04, -1.42, 0.4);
  }
  return registerVehGlb('electric', wrapLowPoly(g));
}

export function applyElectricCarModel(url, targetLength = 4.65) {
  if (!url || !THREE.GLTFLoader || getVehGlbStore('electric').tpl) return;
  const loader = new THREE.GLTFLoader();
  loader.load(url, gl => {
    const root = gl.scene;
    const matMap = new Map();
    const convertMat = sm => {
      if (!sm) return M(0xdce4ec);
      if (matMap.has(sm)) return matMap.get(sm);
      if (sm.map) {
        sm.map.colorSpace = THREE.SRGBColorSpace;
        markShared(sm.map);
      }
      if (sm.emissiveMap) {
        sm.emissiveMap.colorSpace = THREE.SRGBColorSpace;
        markShared(sm.emissiveMap);
      }
      if (sm.normalMap) markShared(sm.normalMap);
      const m = new THREE.MeshPhongMaterial({
        map: sm.map || null,
        emissiveMap: sm.emissiveMap || null,
        emissive: sm.emissiveMap ? 0xffffff : 0x000000,
        emissiveIntensity: sm.emissiveMap ? 1.0 : 0,
        normalMap: sm.normalMap || null,
        color: sm.map ? 0xffffff : (sm.color ? sm.color.getHex() : 0xdce4ec),
        specular: 0x55606e,
        shininess: 65,
        transparent: false,
        depthWrite: true,
        side: THREE.FrontSide
      });
      markShared(m);
      matMap.set(sm, m);
      return m;
    };
    root.traverse(o => {
      if (!o.isMesh) return;
      markShared(o.geometry);
      o.material = Array.isArray(o.material) ? o.material.map(convertMat) : convertMat(o.material);
      o.castShadow = true;
      o.receiveShadow = true;
    });
    /* El modelo viene orientado con el frente hacia -X; rotar +90° en Y para alinearlo a +Z */
    root.rotation.y = Math.PI / 2;
    root.updateMatrixWorld(true);
    let bb = new THREE.Box3().setFromObject(root);
    const sz = bb.getSize(new THREE.Vector3());
    const refLen = sz.z > 0.01 ? sz.z : Math.max(sz.x, 0.01);
    root.scale.multiplyScalar(targetLength / refLen);
    root.updateMatrixWorld(true);
    bb = new THREE.Box3().setFromObject(root);
    root.position.set(-(bb.min.x + bb.max.x) / 2, -bb.min.y, -(bb.min.z + bb.max.z) / 2);
    const w = new THREE.Group();
    w.add(root);
    rigMergedFourWheelGlb(w, 0.355);
    optimizeGlbMeshes(w);
    w._doorClips = gl.animations || [];
    setVehGlbTemplate('electric', w, gl.animations || []);
  }, undefined, e => console.warn('Electric GLB load error:', e));
}

/* Mercedes-AMG CLE 53 Coupe (tipo 'lambo', exhibido en la Concesionaria Mercedes) */
export const LAMBO_MODEL_URL = 'assets/models/mercedes_amg_cle53.glb';

export function lamboCar() {
  const g = new THREE.Group();
  g.userData.vehicleType = 'lambo';
  bx(g, 1.96, 0.56, 4.7, 0x161920, 0, 0.54, 0, null, true);
  bx(g, 2.0, 0.14, 4.78, 0x101216, 0, 0.24, 0, null, false);
  bx(g, 1.58, 0.48, 2.0, 0x141820, 0, 1.02, -0.15, evCabinGlass, false);
  for (const s of [-1, 1]) {
    wheel(g, s * 0.98, 1.42, 0.38);
    wheel(g, s * 0.98, -1.42, 0.38);
  }
  return registerVehGlb('lambo', wrapLowPoly(g));
}

export function applyLamboModel(url, targetLength = 4.80) {
  if (!url || !THREE.GLTFLoader || getVehGlbStore('lambo').tpl) return;
  const loader = new THREE.GLTFLoader();
  loader.load(url, gl => {
    const root = gl.scene;
    const matMap = new Map();
    const convertMat = sm => {
      if (!sm) return M(0x161920);
      if (matMap.has(sm)) return matMap.get(sm);
      const nm = sm.name || '';
      if (sm.map) { sm.map.colorSpace = THREE.SRGBColorSpace; markShared(sm.map); }
      if (sm.emissiveMap) { sm.emissiveMap.colorSpace = THREE.SRGBColorSpace; markShared(sm.emissiveMap); }

      const isWindow = nm === 'Mat_Glass_Tinted' || nm === 'w206_glass' || nm === 'w206_glass_F';
      const isClearGlass = nm === 'Mat_Glass_Headlight' || nm === 'w206_glass_int' || nm === 'w206_glass_head';
      const isFrontLight = nm === 'Mat_LED_DRL' || nm === 'w206_drl_L' || nm === 'w206_drl_R' || nm === 'w206_lowbeam' || nm === 'w206_highbeam' || nm === 'w206_headlight';
      const isBackLight = nm === 'Mat_LED_Taillight' || nm === 'w206_lights_global' || nm === 'w206_shader_brake_0' || nm === 'w206_red';
      const isReverseLight = nm === 'w206_reverese';
      const isChrome = nm === 'Mat_Chrome' || nm === 'Mat_Mirror' || nm === 'w206_chrome' || nm === 'w206_metallic' || nm === 'mirror.001';
      const isDarkChrome = nm === 'Mat_DarkChrome';
      const isMattePaint = nm === 'Mat_AMG_MagnoBlack';
      const isWidebodyKit = nm === 'Mat_AMG_WidebodyKit';
      const isGlossBlack = nm === 'Mat_AMG_GlossBlack';
      const isCaliper = nm === 'Mat_AMG_CaliperRed';
      const isPaint = nm === 'w206_paint';

      if (isFrontLight) {
        const m = new THREE.MeshPhongMaterial({ color: 0xf4f8ff, emissive: 0xe6f2ff, emissiveIntensity: 0.0, specular: 0xffffff, shininess: 110, side: THREE.FrontSide });
        markShared(m); _nightFrontMats.push(m); matMap.set(sm, m); return m;
      }
      if (isBackLight) {
        const m = new THREE.MeshPhongMaterial({ color: 0xaa0a0a, emissive: 0xe00000, emissiveIntensity: 0.0, specular: 0xff6666, shininess: 95, side: THREE.FrontSide });
        markShared(m); _nightBackMats.push(m); matMap.set(sm, m); return m;
      }
      if (isReverseLight) {
        const m = new THREE.MeshPhongMaterial({ color: 0xffffff, emissive: 0xdddddd, emissiveIntensity: 0.5, specular: 0xffffff, shininess: 90, side: THREE.FrontSide });
        markShared(m); matMap.set(sm, m); return m;
      }
      if (isWindow) {
        const m = new THREE.MeshPhongMaterial({
          color: 0x0a111a, specular: 0x7a9ec0, shininess: 105,
          transparent: true, opacity: 0.45, depthWrite: false, side: THREE.DoubleSide
        });
        m.userData = { nc: true };
        markShared(m); matMap.set(sm, m); return m;
      }
      if (isClearGlass) {
        const m = new THREE.MeshPhongMaterial({
          color: 0xdce8f4, specular: 0xffffff, shininess: 110,
          transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide
        });
        m.userData = { nc: true };
        markShared(m); matMap.set(sm, m); return m;
      }
      if (isChrome) {
        const m = new THREE.MeshPhongMaterial({
          color: 0xdce2ea, specular: 0xffffff, shininess: 125,
          side: THREE.FrontSide
        });
        markShared(m); matMap.set(sm, m); return m;
      }
      if (isDarkChrome) {
        const m = new THREE.MeshPhongMaterial({
          color: 0x454c58, specular: 0xcbd4e2, shininess: 110,
          side: THREE.FrontSide
        });
        markShared(m); matMap.set(sm, m); return m;
      }
      if (isMattePaint) {
        const m = new THREE.MeshPhongMaterial({
          color: 0x242933, emissive: 0x06070a, specular: 0x626c7e, shininess: 36,
          side: THREE.FrontSide
        });
        markShared(m); matMap.set(sm, m); return m;
      }
      if (isWidebodyKit) {
        const m = new THREE.MeshPhongMaterial({
          color: 0x15181e, emissive: 0x030406, specular: 0x4c5464, shininess: 40,
          side: THREE.FrontSide
        });
        markShared(m); matMap.set(sm, m); return m;
      }
      if (isGlossBlack) {
        const m = new THREE.MeshPhongMaterial({
          color: 0x0b0d11, specular: 0xb0bac8, shininess: 115,
          side: THREE.FrontSide
        });
        markShared(m); matMap.set(sm, m); return m;
      }
      if (isCaliper) {
        const m = new THREE.MeshPhongMaterial({
          color: 0xc21414, emissive: 0x260303, specular: 0xff8888, shininess: 85,
          side: THREE.FrontSide
        });
        markShared(m); matMap.set(sm, m); return m;
      }
      if (isPaint) {
        const m = new THREE.MeshPhongMaterial({
          color: 0x101318, emissive: 0x06080c, specular: 0x9aa6b8, shininess: 105,
          side: THREE.FrontSide
        });
        markShared(m); matMap.set(sm, m); return m;
      }

      const colHex = sm.map ? 0xffffff : (sm.color ? sm.color.getHex() : 0x222428);
      const emHex = sm.emissive ? sm.emissive.getHex() : 0x000000;
      const m = new THREE.MeshPhongMaterial({
        map: sm.map || null,
        emissiveMap: sm.emissiveMap || null,
        emissive: emHex,
        emissiveIntensity: sm.emissiveIntensity != null ? sm.emissiveIntensity : (emHex ? 1.0 : 0),
        color: colHex,
        specular: 0x666c78,
        shininess: 78,
        transparent: false,
        opacity: 1.0,
        depthWrite: true,
        side: THREE.FrontSide
      });
      markShared(m);
      matMap.set(sm, m);
      return m;
    };
    root.traverse(o => {
      if (!o.isMesh) return;
      markShared(o.geometry);
      o.material = Array.isArray(o.material) ? o.material.map(convertMat) : convertMat(o.material);
      const isGlass = !Array.isArray(o.material) && o.material.userData && o.material.userData.nc;
      o.castShadow = !isGlass;
      o.receiveShadow = true;
    });
    root.updateMatrixWorld(true);
    let bb = new THREE.Box3().setFromObject(root);
    let sz = bb.getSize(new THREE.Vector3());
    if (sz.x > sz.z * 1.15) {
      root.rotation.y = Math.PI / 2;
      root.updateMatrixWorld(true);
      bb = new THREE.Box3().setFromObject(root);
      sz = bb.getSize(new THREE.Vector3());
    }
    const refLen = sz.z > 0.01 ? sz.z : Math.max(sz.x, 0.01);
    root.scale.multiplyScalar(targetLength / refLen);
    root.updateMatrixWorld(true);
    bb = new THREE.Box3().setFromObject(root);
    root.position.set(-(bb.min.x + bb.max.x) / 2, -bb.min.y, -(bb.min.z + bb.max.z) / 2);
    const w = new THREE.Group();
    w.add(root);
    const lamboWheels = [];
    root.traverse(o => { if (/wheel/i.test(o.name || '') && o.isMesh) lamboWheels.push({ spin: [o] }); });
    if (lamboWheels.length >= 4) rigWheelObjects(w, lamboWheels);
    else rigMergedFourWheelGlb(w, 0.35);
    optimizeGlbMeshes(w);
    w._doorClips = gl.animations || [];
    setVehGlbTemplate('lambo', w, gl.animations || []);
  }, undefined, e => console.warn('Mercedes-AMG CLE 53 GLB load error:', e));
}

/* Bentley Continental GT (tipo 'bentley', modelado en Blender con puertas animadas e interior) */
export const BENTLEY_MODEL_URL = 'assets/models/bentley_continental_gt.glb';

export function bentleyCar() {
  const g = new THREE.Group();
  g.userData.vehicleType = 'bentley';
  bx(g, 2.02, 0.58, 4.84, 0x0a281d, 0, 0.56, 0, null, true);
  bx(g, 2.06, 0.14, 4.90, 0x121518, 0, 0.24, 0, null, false);
  bx(g, 1.56, 0.46, 2.05, 0x0f1a20, 0, 1.05, -0.10, evCabinGlass, false);
  for (const s of [-1, 1]) {
    wheel(g, s * 0.98, 1.44, 0.36);
    wheel(g, s * 0.98, -1.41, 0.36);
  }
  return registerVehGlb('bentley', wrapLowPoly(g));
}

export function applyBentleyModel(url, targetLength = 4.85) {
  if (!url || !THREE.GLTFLoader || getVehGlbStore('bentley').tpl) return;
  const loader = new THREE.GLTFLoader();
  loader.load(url, gl => {
    const root = gl.scene;
    const matMap = new Map();
    const convertMat = sm => {
      if (!sm) return M(0x0a281d);
      if (matMap.has(sm)) return matMap.get(sm);
      const nm = sm.name || '';
      const isGlass = nm === 'Mat_Bentley_Glass' || nm === 'Mat_Bentley_TailGlass' || !!sm.transparent || (sm.opacity != null && sm.opacity < 0.95);
      let m;
      if (nm === 'Mat_Bentley_TailGlass') {
        m = new THREE.MeshPhongMaterial({
          color: 0x3a0508, specular: 0xffd0d4, shininess: 140,
          transparent: true, opacity: 0.26, depthWrite: false, side: THREE.DoubleSide
        });
        m.userData = { nc: true };
      } else if (isGlass) {
        m = new THREE.MeshPhongMaterial({
          color: 0x0b161c, specular: 0x9ec4d8, shininess: 115,
          transparent: true, opacity: 0.44, depthWrite: false, side: THREE.DoubleSide
        });
        m.userData = { nc: true };
      } else if (nm === 'Mat_Bentley_Paint') {
        m = new THREE.MeshPhongMaterial({ color: 0x0b3424, specular: 0x6ea68e, shininess: 125, side: THREE.FrontSide });
      } else if (nm === 'Mat_Bentley_Chrome' || nm === 'Mat_Bentley_Mirror') {
        m = new THREE.MeshPhongMaterial({ color: 0xd8dfe6, specular: 0xffffff, shininess: 140, side: THREE.FrontSide });
      } else if (nm === 'Mat_Bentley_HeadLED') {
        m = hl;
      } else if (nm === 'Mat_Bentley_TailLED') {
        m = new THREE.MeshPhongMaterial({
          color: 0xd90814, emissive: 0xc8040e, emissiveIntensity: 1.35,
          specular: 0xff8088, shininess: 110, side: THREE.FrontSide
        });
      } else if (nm === 'Mat_Bentley_TailDark') {
        m = new THREE.MeshPhongMaterial({ color: 0x120305, specular: 0x552228, shininess: 95, side: THREE.FrontSide });
      } else if (nm === 'Mat_Bentley_RevLED') {
        m = new THREE.MeshPhongMaterial({
          color: 0xf4f7fc, emissive: 0xdbe6f6, emissiveIntensity: 0.65,
          specular: 0xffffff, shininess: 120
        });
      } else if (nm === 'Mat_Bentley_Leather') {
        m = new THREE.MeshPhongMaterial({ color: 0x8b4f26, specular: 0x3b2414, shininess: 28, side: THREE.FrontSide });
      } else if (nm === 'Mat_Bentley_Wood') {
        m = new THREE.MeshPhongMaterial({ color: 0x3b1a0c, specular: 0x7c4a2d, shininess: 85, side: THREE.FrontSide });
      } else if (nm === 'Mat_Bentley_Caliper') {
        m = new THREE.MeshPhongMaterial({ color: 0xb81414, specular: 0xff8080, shininess: 75 });
      } else if (nm === 'Mat_Bentley_Rotor') {
        m = new THREE.MeshPhongMaterial({ color: 0x9aa2ad, specular: 0xffffff, shininess: 110, side: THREE.FrontSide });
      } else if (nm === 'Mat_Bentley_WheelDark') {
        m = new THREE.MeshPhongMaterial({ color: 0x1d2026, specular: 0x626a78, shininess: 85, side: THREE.FrontSide });
      } else if (nm === 'Mat_Bentley_Plate') {
        m = new THREE.MeshPhongMaterial({ color: 0xf2f2ee, specular: 0x444444, shininess: 35 });
      } else {
        m = new THREE.MeshPhongMaterial({
          color: sm.color ? sm.color.getHex() : 0x16191e,
          specular: 0x303640, shininess: 40, side: THREE.FrontSide
        });
      }
      if (m !== hl && m !== tailMat) markShared(m);
      matMap.set(sm, m);
      return m;
    };
    root.traverse(o => {
      if (!o.isMesh) return;
      markShared(o.geometry);
      o.material = Array.isArray(o.material) ? o.material.map(convertMat) : convertMat(o.material);
      const isGlass = !Array.isArray(o.material) && o.material.userData && o.material.userData.nc;
      o.castShadow = !isGlass;
      o.receiveShadow = true;
    });
    root.updateMatrixWorld(true);
    let bb = new THREE.Box3().setFromObject(root);
    const sz = bb.getSize(new THREE.Vector3());
    const refLen = sz.z > 0.01 ? sz.z : Math.max(sz.x, 0.01);
    root.scale.multiplyScalar(targetLength / refLen);
    root.updateMatrixWorld(true);
    bb = new THREE.Box3().setFromObject(root);
    root.position.set(-(bb.min.x + bb.max.x) / 2, -bb.min.y, -(bb.min.z + bb.max.z) / 2);
    const w = new THREE.Group();
    w.add(root);
    const bentleyWheels = [];
    for (const nm of ['Wheel_FL', 'Wheel_FR', 'Wheel_RL', 'Wheel_RR']) {
      const obj = root.getObjectByName(nm);
      if (obj) bentleyWheels.push({ spin: [obj], isFront: nm.endsWith('FL') || nm.endsWith('FR') });
    }
    if (bentleyWheels.length >= 4) rigWheelObjects(w, bentleyWheels);
    optimizeGlbMeshes(w);
    w._doorClips = gl.animations || [];
    setVehGlbTemplate('bentley', w, gl.animations || []);
  }, undefined, e => console.warn('Bentley Continental GT GLB load error:', e));
}

/* Rolls-Royce (tipo 'rolls', estacionado en el spawn) */
export const ROLLS_MODEL_URL = 'assets/models/Rolls Royce by David Sirera - 3DtJTlxgO_U.glb';

export function rollsCar() {
  const g = new THREE.Group();
  g.userData.vehicleType = 'rolls';
  bx(g, 1.96, 0.62, 5.36, 0x8e95a0, 0, 0.58, 0, null, true);
  bx(g, 1.98, 0.14, 5.42, 0x11141a, 0, 0.24, 0, null, false);
  bx(g, 1.62, 0.50, 2.38, 0x11141a, 0, 1.12, -0.22, evCabinGlass, false);
  bx(g, 1.56, 0.10, 2.10, 0x11141a, 0, 1.38, -0.26, null, true);
  bx(g, 0.72, 0.44, 0.08, 0xcfd6df, 0, 0.62, 2.68, null, false);
  for (const s of [-1, 1]) {
    bx(g, 0.42, 0.18, 0.08, 0, s * 0.68, 0.70, 2.68, hl, false);
    bx(g, 0.36, 0.22, 0.08, 0xb80c12, s * 0.68, 0.70, -2.68, null, false);
    wheel(g, s * 0.96, 1.62, 0.37);
    wheel(g, s * 0.96, -1.62, 0.37);
  }
  return registerVehGlb('rolls', wrapLowPoly(g));
}

export function applyRollsModel(url, targetLength = 5.40) {
  if (!url || !THREE.GLTFLoader || getVehGlbStore('rolls').tpl) return;
  const loader = new THREE.GLTFLoader();
  loader.load(url, gl => {
    const root = gl.scene;
    const matMap = new Map();
    const convertMat = sm => {
      if (!sm) return M(0x8e95a0);
      if (matMap.has(sm)) return matMap.get(sm);
      const nm = sm.name || '';
      if (sm.map) { sm.map.colorSpace = THREE.SRGBColorSpace; markShared(sm.map); }
      if (sm.emissiveMap) { sm.emissiveMap.colorSpace = THREE.SRGBColorSpace; markShared(sm.emissiveMap); }

      let m;
      if (nm === 'light') {
        m = new THREE.MeshPhongMaterial({
          color: 0xf4f8ff, emissive: 0xe6f2ff, emissiveIntensity: 0.0,
          specular: 0xffffff, shininess: 115, side: THREE.FrontSide
        });
        markShared(m); _nightFrontMats.push(m); matMap.set(sm, m); return m;
      }
      if (nm === 'rearlight') {
        m = new THREE.MeshPhongMaterial({
          color: 0xb80c12, emissive: 0xe60000, emissiveIntensity: 0.0,
          specular: 0xff7070, shininess: 100, side: THREE.FrontSide
        });
        markShared(m); _nightBackMats.push(m); matMap.set(sm, m); return m;
      }
      if (nm === 'glass') {
        m = new THREE.MeshPhongMaterial({
          color: 0x0d1824, specular: 0x9ec8e6, shininess: 135,
          transparent: true, opacity: 0.42, depthWrite: false, side: THREE.DoubleSide
        });
        m.userData = { nc: true };
      } else if (nm === 'car') {
        m = new THREE.MeshPhongMaterial({
          color: 0x8e95a0, specular: 0xf0f5ff, shininess: 125, side: THREE.FrontSide
        });
      } else if (nm === 'black') {
        m = new THREE.MeshPhongMaterial({
          color: 0x11141a, specular: 0x9ea8b8, shininess: 115, side: THREE.FrontSide
        });
      } else if (/^grey/i.test(nm)) {
        m = new THREE.MeshPhongMaterial({
          color: 0xcfd6df, specular: 0xffffff, shininess: 135, side: THREE.FrontSide
        });
      } else if (/^tire/i.test(nm)) {
        m = new THREE.MeshPhongMaterial({
          color: 0x1a1c20, specular: 0x262a32, shininess: 22, side: THREE.FrontSide
        });
      } else if (/^black\./i.test(nm)) {
        m = new THREE.MeshPhongMaterial({
          color: 0x121418, specular: 0x454c58, shininess: 50, side: THREE.FrontSide
        });
      } else {
        m = new THREE.MeshPhongMaterial({
          map: sm.map || null,
          color: sm.map ? 0xffffff : (sm.color ? sm.color.getHex() : 0x8e95a0),
          specular: 0x666c78, shininess: 75, side: THREE.FrontSide
        });
      }
      markShared(m);
      matMap.set(sm, m);
      return m;
    };
    root.traverse(o => {
      if (!o.isMesh) return;
      markShared(o.geometry);
      o.material = Array.isArray(o.material) ? o.material.map(convertMat) : convertMat(o.material);
      const isGlass = !Array.isArray(o.material) && o.material.userData && o.material.userData.nc;
      o.castShadow = !isGlass;
      o.receiveShadow = true;
    });
    root.updateMatrixWorld(true);
    let bb = new THREE.Box3().setFromObject(root);
    let sz = bb.getSize(new THREE.Vector3());
    if (sz.x > sz.z * 1.15) {
      root.rotation.y = Math.PI / 2;
      root.updateMatrixWorld(true);
      bb = new THREE.Box3().setFromObject(root);
      sz = bb.getSize(new THREE.Vector3());
    }
    const refLen = sz.z > 0.01 ? sz.z : Math.max(sz.x, 0.01);
    root.scale.multiplyScalar(targetLength / refLen);
    root.updateMatrixWorld(true);
    bb = new THREE.Box3().setFromObject(root);
    root.position.set(-(bb.min.x + bb.max.x) / 2, -bb.min.y, -(bb.min.z + bb.max.z) / 2);
    const w = new THREE.Group();
    w.add(root);
    const rrWheels = [];
    root.traverse(o => {
      if (/^wheel/i.test(o.name || '') && !/^wheel/i.test((o.parent && o.parent.name) || '')) {
        rrWheels.push({ spin: [o] });
      }
    });
    if (rrWheels.length >= 4) rigWheelObjects(w, rrWheels);
    else rigMergedFourWheelGlb(w, 0.36);
    optimizeGlbMeshes(w);
    w._doorClips = gl.animations || [];
    setVehGlbTemplate('rolls', w, gl.animations || []);
  }, undefined, e => console.warn('Rolls Royce GLB load error:', e));
}

/* VW Saveiro G5 Cabina Simple Blanca (tipo 'saveiro', suspensión al piso + subwoofer en caja) */
export const SAVEIRO_MODEL_URL = 'assets/models/saveiro_g5.glb';

export function saveiroCar() {
  const g = new THREE.Group();
  g.userData.vehicleType = 'saveiro';
  bx(g, 1.70, 0.56, 4.50, 0xf2f4f7, 0, 0.42, 0, null, true);
  bx(g, 1.56, 0.48, 1.55, 0x0d1620, 0, 1.06, 0.22, evCabinGlass, false);
  bx(g, 1.24, 0.14, 1.55, 0x15171a, 0, 0.44, -1.35, null, false);
  const sub = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.46, 0.52, 16), M(0x181a1e));
  sub.rotation.x = Math.PI / 2 - 0.26;
  sub.position.set(0, 0.90, -1.45);
  g.add(sub);
  for (const s of [-1, 1]) {
    wheel(g, s * 0.74, 1.40, 0.31);
    wheel(g, s * 0.74, -1.35, 0.31);
  }
  return registerVehGlb('saveiro', wrapLowPoly(g));
}

export function applySaveiroModel(url) {
  if (!url || !THREE.GLTFLoader || getVehGlbStore('saveiro').tpl) return;
  const loader = new THREE.GLTFLoader();
  loader.load(url, gl => {
    const root = gl.scene;
    const matMap = new Map();
    const convertMat = sm => {
      if (!sm) return M(0xf2f4f7);
      if (matMap.has(sm)) return matMap.get(sm);
      const nm = sm.name || '';
      let m;
      if (nm === 'Car_White') {
        m = new THREE.MeshPhongMaterial({ color: 0xf2f4f7, specular: 0xffffff, shininess: 120, side: THREE.FrontSide });
      } else if (nm === 'Trim_Black' || nm === 'Bedliner_Dark') {
        m = new THREE.MeshPhongMaterial({ color: 0x141619, specular: 0x2a2e35, shininess: 24, side: THREE.FrontSide });
      } else if (nm === 'Tire_Rubber') {
        m = new THREE.MeshPhongMaterial({ color: 0x16181b, specular: 0x22262c, shininess: 18, side: THREE.FrontSide });
      } else if (nm === 'Alloy_Silver') {
        m = new THREE.MeshPhongMaterial({ color: 0xd0d6de, specular: 0xffffff, shininess: 138, side: THREE.FrontSide });
      } else if (nm === 'Dark_Metal') {
        m = new THREE.MeshPhongMaterial({ color: 0x2c3038, specular: 0x9098a8, shininess: 105, side: THREE.FrontSide });
      } else if (nm === 'Caliper_Red') {
        m = new THREE.MeshPhongMaterial({ color: 0xba1410, specular: 0xff7070, shininess: 85, side: THREE.FrontSide });
      } else if (nm === 'Chrome') {
        m = new THREE.MeshPhongMaterial({ color: 0xe6ecf2, specular: 0xffffff, shininess: 145, side: THREE.FrontSide });
      } else if (nm === 'Glass_Dark') {
        m = new THREE.MeshPhongMaterial({
          color: 0x0b151e, specular: 0xa8d0e8, shininess: 135,
          transparent: true, opacity: 0.46, depthWrite: false, side: THREE.DoubleSide
        });
        m.userData = { nc: true };
      } else if (nm === 'Headlight_Glass') {
        m = new THREE.MeshPhongMaterial({
          color: 0xd8ecff, specular: 0xffffff, shininess: 135,
          transparent: true, opacity: 0.24, depthWrite: false, side: THREE.DoubleSide
        });
        m.userData = { nc: true };
      } else if (nm === 'Headlight_Glow') {
        m = new THREE.MeshPhongMaterial({
          color: 0xf4f8ff, emissive: 0xe6f2ff, emissiveIntensity: 0.0,
          specular: 0xffffff, shininess: 115, side: THREE.FrontSide
        });
        markShared(m); _nightFrontMats.push(m); matMap.set(sm, m); return m;
      } else if (nm === 'Amber_Light') {
        m = new THREE.MeshPhongMaterial({
          color: 0xf27405, emissive: 0xb84800, emissiveIntensity: 0.45,
          specular: 0xffbb66, shininess: 95, side: THREE.FrontSide
        });
      } else if (nm === 'Taillight_Red') {
        m = new THREE.MeshPhongMaterial({
          color: 0xb80c12, emissive: 0xe60000, emissiveIntensity: 0.0,
          specular: 0xff7070, shininess: 105, side: THREE.FrontSide
        });
        markShared(m); _nightBackMats.push(m); matMap.set(sm, m); return m;
      } else if (nm === 'Taillight_White') {
        m = new THREE.MeshPhongMaterial({ color: 0xebedf2, specular: 0xffffff, shininess: 110, side: THREE.FrontSide });
      } else if (nm === 'Sub_Cone') {
        m = new THREE.MeshPhongMaterial({ color: 0x262930, specular: 0x8892a0, shininess: 85, side: THREE.FrontSide });
      } else if (nm === 'Sub_Surround') {
        m = new THREE.MeshPhongMaterial({ color: 0x181a1e, specular: 0x353942, shininess: 28, side: THREE.FrontSide });
      } else if (nm === 'Sub_Cap') {
        m = new THREE.MeshPhongMaterial({ color: 0x1f2228, specular: 0x7c8696, shininess: 95, side: THREE.FrontSide });
      } else if (nm === 'Sub_Text') {
        m = new THREE.MeshPhongMaterial({ color: 0xc8ced8, specular: 0xffffff, shininess: 130, side: THREE.FrontSide });
      } else if (nm === 'Cable_Copper') {
        m = new THREE.MeshPhongMaterial({ color: 0xc8581c, specular: 0xffa870, shininess: 90, side: THREE.FrontSide });
      } else if (nm === 'Plate_White') {
        m = new THREE.MeshPhongMaterial({ color: 0xebecee, specular: 0x444444, shininess: 35, side: THREE.FrontSide });
      } else if (nm === 'Plate_Blue') {
        m = new THREE.MeshPhongMaterial({ color: 0x0d267a, specular: 0x4466aa, shininess: 40, side: THREE.FrontSide });
      } else {
        m = new THREE.MeshPhongMaterial({
          color: sm.color ? sm.color.getHex() : 0x22252a,
          specular: 0x404650, shininess: 45, side: THREE.FrontSide
        });
      }
      markShared(m);
      matMap.set(sm, m);
      return m;
    };
    root.traverse(o => {
      if (!o.isMesh) return;
      markShared(o.geometry);
      o.material = Array.isArray(o.material) ? o.material.map(convertMat) : convertMat(o.material);
      const isGlass = !Array.isArray(o.material) && o.material.userData && o.material.userData.nc;
      o.castShadow = !isGlass;
      o.receiveShadow = true;
    });
    root.updateMatrixWorld(true);
    const bb = new THREE.Box3().setFromObject(root);
    root.position.set(-(bb.min.x + bb.max.x) / 2, -bb.min.y, 0);
    const w = new THREE.Group();
    w.add(root);
    const saveiroWheels = [];
    for (const tag of ['FR', 'FL', 'RR', 'RL']) {
      const tire = root.getObjectByName('Wheel_' + tag + '_Tire');
      const rim = root.getObjectByName('Wheel_' + tag + '_Rim');
      const brake = root.getObjectByName('Wheel_' + tag + '_Brake');
      const caliper = root.getObjectByName('Wheel_' + tag + '_Caliper');
      if (tire || rim) {
        saveiroWheels.push({
          spin: [tire, rim].filter(Boolean),
          steer: [brake, caliper].filter(Boolean),
          isFront: tag.startsWith('F'),
          radius: 0.31
        });
      }
    }
    if (saveiroWheels.length >= 4) rigWheelObjects(w, saveiroWheels);
    optimizeGlbMeshes(w);
    setVehGlbTemplate('saveiro', w, gl.animations || []);
  }, undefined, e => console.warn('Saveiro G5 GLB load error:', e));
}

/* Mercedes-AMG CLE 53 Coupe custom (tipo 'cle53', punta noreste del mapa) */
export const CLE53_MODEL_URL = 'assets/models/mercedes_cle53_coupe.glb';

export function cle53Car() {
  const g = new THREE.Group();
  g.userData.vehicleType = 'cle53';
  bx(g, 1.94, 0.54, 4.82, 0x3b4048, 0, 0.56, 0, null, true);
  bx(g, 1.96, 0.12, 4.86, 0x101216, 0, 0.24, 0, null, false);
  bx(g, 1.56, 0.48, 2.05, 0x12161c, 0, 1.04, -0.14, evCabinGlass, false);
  for (const s of [-1, 1]) {
    bx(g, 0.36, 0.12, 0.08, 0, s * 0.66, 0.68, 2.40, hl, false);
    bx(g, 0.42, 0.10, 0.08, 0, s * 0.56, 0.84, -2.40, tailMat, false);
    wheel(g, s * 0.94, 1.57, 0.37);
    wheel(g, s * 0.94, -1.39, 0.37);
  }
  return registerVehGlb('cle53', wrapLowPoly(g));
}

export function applyCle53Model(url, targetLength = 4.85) {
  if (!url || !THREE.GLTFLoader || getVehGlbStore('cle53').tpl) return;
  const loader = new THREE.GLTFLoader();
  loader.load(url, gl => {
    const root = gl.scene;
    const matMap = new Map();
    const convertMat = sm => {
      if (!sm) return M(0x3b4048);
      if (matMap.has(sm)) return matMap.get(sm);
      const nm = sm.name || '';
      if (sm.map) { sm.map.colorSpace = THREE.SRGBColorSpace; markShared(sm.map); }
      if (sm.emissiveMap) { sm.emissiveMap.colorSpace = THREE.SRGBColorSpace; markShared(sm.emissiveMap); }

      let m;
      if (nm === 'Mat_HeadDRL' || nm === 'Mat_HeadProj') {
        m = new THREE.MeshPhongMaterial({
          color: 0xf4f8ff, emissive: 0xe6f2ff, emissiveIntensity: 0.95,
          specular: 0xffffff, shininess: 120, side: THREE.FrontSide
        });
        m.name = nm;
        markShared(m); _nightFrontMats.push(m); matMap.set(sm, m); return m;
      }
      if (nm === 'Mat_TailLED') {
        m = new THREE.MeshPhongMaterial({
          color: 0xe01018, emissive: 0xd90810, emissiveIntensity: 0.95,
          specular: 0xff6666, shininess: 105, side: THREE.FrontSide
        });
        m.name = nm;
        markShared(m); _nightBackMats.push(m); matMap.set(sm, m); return m;
      }
      if (nm === 'Mat_RearReflector') {
        m = new THREE.MeshPhongMaterial({
          color: 0x990c12, emissive: 0x450408, emissiveIntensity: 0.4,
          specular: 0xff5555, shininess: 95, side: THREE.FrontSide
        });
      } else if (nm === 'Mat_GlassTinted') {
        m = new THREE.MeshPhongMaterial({
          color: 0x0b1218, specular: 0x8ea8c2, shininess: 120,
          transparent: true, opacity: 0.45, depthWrite: false, side: THREE.DoubleSide
        });
        m.userData = { nc: true };
      } else if (nm === 'Mat_HeadLens') {
        m = new THREE.MeshPhongMaterial({
          color: 0x0c121a, specular: 0xffffff, shininess: 140,
          transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide
        });
        m.userData = { nc: true };
      } else if (nm === 'Mat_TailRed') {
        m = new THREE.MeshPhongMaterial({
          color: 0x4d0408, specular: 0xff8080, shininess: 130,
          transparent: true, opacity: 0.50, depthWrite: false, side: THREE.DoubleSide
        });
        m.userData = { nc: true };
      } else if (nm === 'Mat_GlassRoof') {
        m = new THREE.MeshPhongMaterial({
          color: 0x06070a, specular: 0xc0ccd8, shininess: 135, side: THREE.FrontSide
        });
      } else if (nm === 'Mat_SatinGraphite') {
        m = new THREE.MeshPhongMaterial({
          color: 0x3b4048, emissive: 0x080a0d, specular: 0x9ca6b6, shininess: 38, side: THREE.FrontSide
        });
      } else if (nm === 'Mat_GlossBlack' || nm === 'Mat_HeadCavity') {
        m = new THREE.MeshPhongMaterial({
          color: 0x0b0c10, specular: 0xaab4c4, shininess: 115, side: THREE.FrontSide
        });
      } else if (nm === 'Mat_TailCavity') {
        m = new THREE.MeshPhongMaterial({
          color: 0x1e0406, specular: 0x802024, shininess: 85, side: THREE.FrontSide
        });
      } else if (nm === 'Mat_Chrome') {
        m = new THREE.MeshPhongMaterial({
          color: 0xe2e6ec, specular: 0xffffff, shininess: 140, side: THREE.FrontSide
        });
      } else if (nm === 'Mat_DarkChrome' || nm === 'Mat_GrilleSlat') {
        m = new THREE.MeshPhongMaterial({
          color: 0x626874, specular: 0xe0e8f2, shininess: 115, side: THREE.FrontSide
        });
      } else if (nm === 'Mat_BrakeRed') {
        m = new THREE.MeshPhongMaterial({
          color: 0xc21414, emissive: 0x240303, specular: 0xff8888, shininess: 92, side: THREE.FrontSide
        });
      } else if (nm === 'Mat_BrakeDisc') {
        m = new THREE.MeshPhongMaterial({
          color: 0x8e949e, specular: 0xf0f4f8, shininess: 105, side: THREE.FrontSide
        });
      } else if (nm === 'Mat_RimBlack') {
        m = new THREE.MeshPhongMaterial({
          color: 0x15171c, specular: 0x626a78, shininess: 62, side: THREE.FrontSide
        });
      } else if (nm === 'Mat_TireRubber') {
        m = new THREE.MeshPhongMaterial({
          color: 0x16171a, specular: 0x22262e, shininess: 18, side: THREE.FrontSide
        });
      } else if (nm === 'Mat_PlateRecess') {
        m = new THREE.MeshPhongMaterial({
          color: 0x2c3036, specular: 0x707884, shininess: 30, side: THREE.FrontSide
        });
      } else if (nm === 'Mat_Interior' || nm === 'Mat_InteriorMid') {
        m = new THREE.MeshPhongMaterial({
          color: nm === 'Mat_InteriorMid' ? 0x353840 : 0x1c1e22, specular: 0x383c44, shininess: 22, side: THREE.FrontSide
        });
      } else {
        m = new THREE.MeshPhongMaterial({
          color: sm.color ? sm.color.getHex() : 0x14161a, specular: 0x323842, shininess: 32, side: THREE.FrontSide
        });
      }
      m.name = nm;
      m.userData = m.userData || {};
      if (nm === 'Mat_GlassTinted' || nm === 'Mat_HeadLens' || nm === 'Mat_TailRed') m.userData.nc = true;
      markShared(m);
      matMap.set(sm, m);
      return m;
    };
    root.traverse(o => {
      if (!o.isMesh) return;
      markShared(o.geometry);
      o.material = Array.isArray(o.material) ? o.material.map(convertMat) : convertMat(o.material);
      const isGlass = !Array.isArray(o.material) && o.material.userData && o.material.userData.nc;
      o.castShadow = !isGlass;
      o.receiveShadow = true;
    });
    root.updateMatrixWorld(true);
    let bb = new THREE.Box3().setFromObject(root);
    let sz = bb.getSize(new THREE.Vector3());
    if (sz.x > sz.z * 1.15) {
      root.rotation.y = Math.PI / 2;
      root.updateMatrixWorld(true);
      bb = new THREE.Box3().setFromObject(root);
      sz = bb.getSize(new THREE.Vector3());
    }
    const refLen = sz.z > 0.01 ? sz.z : Math.max(sz.x, 0.01);
    root.scale.multiplyScalar(targetLength / refLen);
    root.updateMatrixWorld(true);
    bb = new THREE.Box3().setFromObject(root);
    root.position.set(-(bb.min.x + bb.max.x) / 2, -bb.min.y, -(bb.min.z + bb.max.z) / 2);
    const w = new THREE.Group();
    w.add(root);
    const cleWheels = [];
    for (const nm of ['Wheel_FL', 'Wheel_FR', 'Wheel_RL', 'Wheel_RR']) {
      const obj = root.getObjectByName(nm);
      if (obj) cleWheels.push({ spin: [obj], isFront: nm.endsWith('FL') || nm.endsWith('FR'), radius: 0.370 });
    }
    if (cleWheels.length >= 4) rigWheelObjects(w, cleWheels);
    optimizeGlbMeshes(w);
    setVehGlbTemplate('cle53', w, gl.animations || []);
  }, undefined, e => console.warn('CLE 53 Coupe GLB load error:', e));
}

/* Mercedes-Benz SL R129 Hardtop Coupe Rosa (tipo 'sl_r129', P1 del Vice Parking) */
export const SL_R129_MODEL_URL = 'assets/models/mercedes_sl_r129.glb';

export function slR129Car() {
  const g = new THREE.Group();
  g.userData.vehicleType = 'sl_r129';
  bx(g, 1.86, 0.50, 4.48, 0xe87ea4, 0, 0.48, 0, null, true);
  bx(g, 1.88, 0.12, 4.50, 0x20151b, 0, 0.16, 0, null, false);
  bx(g, 1.46, 0.42, 1.85, 0x16181c, 0, 0.96, -0.18, evCabinGlass, false);
  bx(g, 1.50, 0.06, 0.28, 0xe87ea4, 0, 0.96, -2.02, null, true);
  for (const s of [-1, 1]) {
    bx(g, 0.34, 0.14, 0.08, 0, s * 0.58, 0.52, 2.18, hl, false);
    bx(g, 0.42, 0.14, 0.08, 0, s * 0.58, 0.58, -2.18, tailMat, false);
    wheel(g, s * 0.82, 1.31, 0.32);
    wheel(g, s * 0.82, -1.20, 0.32);
  }
  return registerVehGlb('sl_r129', wrapLowPoly(g));
}

export function applySlR129Model(url, targetLength = 4.52) {
  if (!url || !THREE.GLTFLoader || getVehGlbStore('sl_r129').tpl) return;
  const loader = new THREE.GLTFLoader();
  loader.load(url, gl => {
    const root = gl.scene;
    const matMap = new Map();
    const convertMat = sm => {
      if (!sm) return M(0xe87ea4);
      if (matMap.has(sm)) return matMap.get(sm);
      const nm = sm.name || '';
      if (sm.map) { sm.map.colorSpace = THREE.SRGBColorSpace; markShared(sm.map); }
      if (sm.emissiveMap) { sm.emissiveMap.colorSpace = THREE.SRGBColorSpace; markShared(sm.emissiveMap); }

      let m;
      if (nm === 'Mat_PearlPink') {
        m = new THREE.MeshPhongMaterial({
          color: 0xe67da4, emissive: 0x1c0810, specular: 0xffe4ef, shininess: 118, side: THREE.DoubleSide
        });
      } else if (nm === 'Mat_GlassTinted') {
        m = new THREE.MeshPhongMaterial({
          color: 0x0b0e12, specular: 0x8ea4b8, shininess: 128,
          transparent: true, opacity: 0.68, depthWrite: false, side: THREE.DoubleSide
        });
        m.userData = { nc: true };
      } else if (nm === 'Mat_HeadlightGlass') {
        m = new THREE.MeshPhongMaterial({
          color: 0xe8eff6, specular: 0xffffff, shininess: 145,
          transparent: true, opacity: 0.24, depthWrite: false, side: THREE.DoubleSide
        });
        m.userData = { nc: true };
      } else if (nm === 'Mat_CornerTurnLens') {
        m = new THREE.MeshPhongMaterial({
          color: 0xd8d4d0, specular: 0xffffff, shininess: 132,
          transparent: true, opacity: 0.42, depthWrite: false, side: THREE.DoubleSide
        });
        m.userData = { nc: true };
      } else if (nm === 'Mat_Reflector') {
        m = new THREE.MeshPhongMaterial({
          color: 0xdce2ea, emissive: 0x181c22, emissiveIntensity: 0.0,
          specular: 0xffffff, shininess: 140, side: THREE.DoubleSide
        });
        m.name = nm;
        markShared(m); _nightFrontMats.push(m); matMap.set(sm, m); return m;
      } else if (nm === 'Mat_TailSmokedPurple') {
        m = new THREE.MeshPhongMaterial({
          color: 0x5c2e72, specular: 0xe0c4f0, shininess: 130,
          transparent: true, opacity: 0.66, depthWrite: false, side: THREE.DoubleSide
        });
        m.userData = { nc: true };
      } else if (nm === 'Mat_TailRedCell') {
        m = new THREE.MeshPhongMaterial({
          color: 0x721c44, emissive: 0x6a1436, emissiveIntensity: 0.35,
          specular: 0xffa8cc, shininess: 110, side: THREE.DoubleSide
        });
        m.name = nm;
        markShared(m); _nightBackMats.push(m); matMap.set(sm, m); return m;
      } else if (nm === 'Mat_TailClearCell') {
        m = new THREE.MeshPhongMaterial({
          color: 0x9c8cb0, specular: 0xf4ecff, shininess: 115, side: THREE.DoubleSide
        });
      } else if (nm === 'Mat_TailBacking') {
        m = new THREE.MeshPhongMaterial({
          color: 0x2c1638, specular: 0x705080, shininess: 80, side: THREE.DoubleSide
        });
      } else if (nm === 'Mat_Chrome') {
        m = new THREE.MeshPhongMaterial({
          color: 0xe8ecf2, specular: 0xffffff, shininess: 150, side: THREE.DoubleSide
        });
      } else if (nm === 'Mat_RimSilver') {
        m = new THREE.MeshPhongMaterial({
          color: 0x8a909a, specular: 0xf0f4f8, shininess: 108, side: THREE.FrontSide
        });
      } else if (nm === 'Mat_BarrelBlack') {
        m = new THREE.MeshPhongMaterial({
          color: 0x16171a, specular: 0x353942, shininess: 32, side: THREE.FrontSide
        });
      } else if (nm === 'Mat_TireRubber') {
        m = new THREE.MeshPhongMaterial({
          color: 0x16171a, specular: 0x22262e, shininess: 16, side: THREE.FrontSide
        });
      } else if (nm === 'Mat_BrakeDisc') {
        m = new THREE.MeshPhongMaterial({
          color: 0x7c828c, specular: 0xe8eef4, shininess: 102, side: THREE.FrontSide
        });
      } else if (nm === 'Mat_BrakeCaliper') {
        m = new THREE.MeshPhongMaterial({
          color: 0x2c3038, specular: 0x707886, shininess: 78, side: THREE.FrontSide
        });
      } else if (nm === 'Mat_GlossBlack') {
        m = new THREE.MeshPhongMaterial({
          color: 0x0c0d10, specular: 0xb0b8c4, shininess: 122, side: THREE.DoubleSide
        });
      } else if (nm === 'Mat_MatteBlack' || nm === 'Mat_PanelSeam') {
        m = new THREE.MeshPhongMaterial({
          color: 0x141416, specular: 0x222428, shininess: 16, side: THREE.DoubleSide
        });
      } else if (nm === 'Mat_InteriorDark' || nm === 'Mat_InteriorLeather') {
        m = new THREE.MeshPhongMaterial({
          color: nm === 'Mat_InteriorLeather' ? 0x2b2d34 : 0x18191e,
          specular: 0x343840, shininess: 24, side: THREE.DoubleSide
        });
      } else {
        m = new THREE.MeshPhongMaterial({
          color: sm.color ? sm.color.getHex() : 0x202228,
          specular: 0x484e58, shininess: 40, side: THREE.FrontSide
        });
      }
      m.name = nm;
      m.userData = m.userData || {};
      if (nm === 'Mat_GlassTinted' || nm === 'Mat_HeadlightGlass' || nm === 'Mat_CornerTurnLens' || nm === 'Mat_TailSmokedPurple') {
        m.userData.nc = true;
      }
      markShared(m);
      matMap.set(sm, m);
      return m;
    };
    root.traverse(o => {
      if (!o.isMesh) return;
      markShared(o.geometry);
      o.material = Array.isArray(o.material) ? o.material.map(convertMat) : convertMat(o.material);
      const isGlass = !Array.isArray(o.material) && o.material.userData && o.material.userData.nc;
      o.castShadow = !isGlass;
      o.receiveShadow = true;
    });
    root.updateMatrixWorld(true);
    let bb = new THREE.Box3().setFromObject(root);
    let sz = bb.getSize(new THREE.Vector3());
    if (sz.x > sz.z * 1.15) {
      root.rotation.y = Math.PI / 2;
      root.updateMatrixWorld(true);
      bb = new THREE.Box3().setFromObject(root);
      sz = bb.getSize(new THREE.Vector3());
    }
    const refLen = sz.z > 0.01 ? sz.z : Math.max(sz.x, 0.01);
    root.scale.multiplyScalar(targetLength / refLen);
    root.updateMatrixWorld(true);
    bb = new THREE.Box3().setFromObject(root);
    root.position.set(-(bb.min.x + bb.max.x) / 2, -bb.min.y, -(bb.min.z + bb.max.z) / 2);
    const w = new THREE.Group();
    w.add(root);
    const slWheels = [];
    for (const tag of ['FL', 'FR', 'RL', 'RR']) {
      const obj = root.getObjectByName('Wheel_' + tag);
      const cal = root.getObjectByName('R129_BrakeCaliper_' + tag);
      if (obj) {
        slWheels.push({
          spin: [obj],
          steer: cal ? [cal] : [],
          isFront: tag[0] === 'F',
          radius: 0.318
        });
      }
    }
    if (slWheels.length >= 4) rigWheelObjects(w, slWheels);
    optimizeGlbMeshes(w);
    setVehGlbTemplate('sl_r129', w, gl.animations || []);
  }, undefined, e => console.warn('SL R129 GLB load error:', e));
}

/* Pagani Zonda Negro Opaco (tipo 'pagani', estacionado en la Fortaleza del Cerro) */
export const PAGANI_MODEL_URL = 'assets/models/pagani_zonda.glb';

export function paganiCar() {
  const g = new THREE.Group();
  g.userData.vehicleType = 'pagani';
  bx(g, 2.04, 0.48, 4.46, 0x16181c, 0, 0.48, 0, null, true);
  bx(g, 2.06, 0.10, 4.48, 0x0d0f12, 0, 0.20, 0, null, false);
  bx(g, 1.48, 0.42, 1.88, 0x12161c, 0, 0.90, -0.10, evCabinGlass, false);
  bx(g, 1.66, 0.06, 0.28, 0x14161a, 0, 1.04, -2.08, null, true);
  for (const s of [-1, 1]) {
    bx(g, 0.30, 0.10, 0.08, 0, s * 0.68, 0.56, 2.18, hl, false);
    bx(g, 0.20, 0.28, 0.08, 0, s * 0.78, 0.54, -2.16, tailMat, false);
    wheel(g, s * 0.86, 1.35, 0.34);
    wheel(g, s * 0.86, -1.38, 0.36);
  }
  return registerVehGlb('pagani', wrapLowPoly(g));
}

export function applyPaganiModel(url, targetLength = 4.54) {
  if (!url || !THREE.GLTFLoader || getVehGlbStore('pagani').tpl) return;
  const loader = new THREE.GLTFLoader();
  loader.load(url, gl => {
    const root = gl.scene;
    const matMap = new Map();
    const convertMat = sm => {
      if (!sm) return M(0x16181c);
      if (matMap.has(sm)) return matMap.get(sm);
      const nm = sm.name || '';
      if (sm.map) { sm.map.colorSpace = THREE.SRGBColorSpace; markShared(sm.map); }
      if (sm.emissiveMap) { sm.emissiveMap.colorSpace = THREE.SRGBColorSpace; markShared(sm.emissiveMap); }

      let m;
      if (nm === 'Mat_Pagani_HeadLED') {
        m = new THREE.MeshPhongMaterial({
          color: 0xf4f8ff, emissive: 0xe6f2ff, emissiveIntensity: 0.95,
          specular: 0xffffff, shininess: 120, side: THREE.FrontSide
        });
        m.name = nm;
        markShared(m); _nightFrontMats.push(m); matMap.set(sm, m); return m;
      }
      if (nm === 'Mat_Pagani_TailLED') {
        m = new THREE.MeshPhongMaterial({
          color: 0xe01018, emissive: 0xd90810, emissiveIntensity: 0.95,
          specular: 0xff6666, shininess: 105, side: THREE.FrontSide
        });
        m.name = nm;
        markShared(m); _nightBackMats.push(m); matMap.set(sm, m); return m;
      }
      if (nm === 'Mat_Pagani_TailAmber') {
        m = new THREE.MeshPhongMaterial({
          color: 0xf27405, emissive: 0xb84800, emissiveIntensity: 0.55,
          specular: 0xffbb66, shininess: 95, side: THREE.FrontSide
        });
      } else if (nm === 'Mat_Pagani_TailRev') {
        m = new THREE.MeshPhongMaterial({
          color: 0xebedf2, emissive: 0x9aa4b4, emissiveIntensity: 0.35,
          specular: 0xffffff, shininess: 110, side: THREE.FrontSide
        });
      } else if (nm === 'Mat_Pagani_GlassTinted') {
        m = new THREE.MeshPhongMaterial({
          color: 0x0a1118, specular: 0x8ea8c2, shininess: 125,
          transparent: true, opacity: 0.45, depthWrite: false, side: THREE.DoubleSide
        });
        m.userData = { nc: true };
      } else if (nm === 'Mat_Pagani_HeadLens') {
        m = new THREE.MeshPhongMaterial({
          color: 0x0c121a, specular: 0xffffff, shininess: 140,
          transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide
        });
        m.userData = { nc: true };
      } else if (nm === 'Mat_Pagani_MatteBlack') {
        m = new THREE.MeshPhongMaterial({
          color: 0x16181c, emissive: 0x030405, specular: 0x454c58, shininess: 28, side: THREE.FrontSide
        });
      } else if (nm === 'Mat_Pagani_Carbon') {
        m = new THREE.MeshPhongMaterial({
          color: 0x202329, emissive: 0x040507, specular: 0x626b78, shininess: 52, side: THREE.FrontSide
        });
      } else if (nm === 'Mat_Pagani_Titanium') {
        m = new THREE.MeshPhongMaterial({
          color: 0xbcb6ac, specular: 0xfff5e8, shininess: 118, side: THREE.FrontSide
        });
      } else if (nm === 'Mat_Pagani_Chrome' || nm === 'Mat_Chrome' || nm === 'Mat_Pagani_Mirror') {
        m = new THREE.MeshPhongMaterial({
          color: 0xe2e6ec, specular: 0xffffff, shininess: 140, side: THREE.FrontSide
        });
      } else if (nm === 'Mat_DarkChrome') {
        m = new THREE.MeshPhongMaterial({
          color: 0x626874, specular: 0xe0e8f2, shininess: 115, side: THREE.FrontSide
        });
      } else if (nm === 'Mat_BrakeRed') {
        m = new THREE.MeshPhongMaterial({
          color: 0xc21414, emissive: 0x240303, specular: 0xff8888, shininess: 92, side: THREE.FrontSide
        });
      } else if (nm === 'Mat_BrakeDisc') {
        m = new THREE.MeshPhongMaterial({
          color: 0x8e949e, specular: 0xf0f4f8, shininess: 105, side: THREE.FrontSide
        });
      } else if (nm === 'Mat_RimBlack') {
        m = new THREE.MeshPhongMaterial({
          color: 0x15171c, specular: 0x626a78, shininess: 62, side: THREE.FrontSide
        });
      } else if (nm === 'Mat_TireRubber') {
        m = new THREE.MeshPhongMaterial({
          color: 0x16171a, specular: 0x22262e, shininess: 18, side: THREE.FrontSide
        });
      } else if (nm === 'Mat_Pagani_Grille' || nm === 'Mat_Pagani_ExhaustInner' || nm === 'Mat_Pagani_Underbody') {
        m = new THREE.MeshPhongMaterial({
          color: 0x101114, specular: 0x282d35, shininess: 22, side: THREE.FrontSide
        });
      } else if (nm === 'Mat_Pagani_InteriorDark' || nm === 'Mat_Pagani_InteriorAccent') {
        m = new THREE.MeshPhongMaterial({
          color: nm === 'Mat_Pagani_InteriorAccent' ? 0x353332 : 0x14161a, specular: 0x30343c, shininess: 20, side: THREE.FrontSide
        });
      } else {
        m = new THREE.MeshPhongMaterial({
          color: sm.color ? sm.color.getHex() : 0x16181c, specular: 0x323842, shininess: 30, side: THREE.FrontSide
        });
      }
      m.name = nm;
      m.userData = m.userData || {};
      if (nm === 'Mat_Pagani_GlassTinted' || nm === 'Mat_Pagani_HeadLens') m.userData.nc = true;
      markShared(m);
      matMap.set(sm, m);
      return m;
    };
    root.traverse(o => {
      if (!o.isMesh) return;
      markShared(o.geometry);
      o.material = Array.isArray(o.material) ? o.material.map(convertMat) : convertMat(o.material);
      const isGlass = !Array.isArray(o.material) && o.material.userData && o.material.userData.nc;
      o.castShadow = !isGlass;
      o.receiveShadow = true;
    });
    root.updateMatrixWorld(true);
    let bb = new THREE.Box3().setFromObject(root);
    let sz = bb.getSize(new THREE.Vector3());
    if (sz.x > sz.z * 1.15) {
      root.rotation.y = Math.PI / 2;
      root.updateMatrixWorld(true);
      bb = new THREE.Box3().setFromObject(root);
      sz = bb.getSize(new THREE.Vector3());
    }
    const refLen = sz.z > 0.01 ? sz.z : Math.max(sz.x, 0.01);
    root.scale.multiplyScalar(targetLength / refLen);
    root.updateMatrixWorld(true);
    bb = new THREE.Box3().setFromObject(root);
    root.position.set(-(bb.min.x + bb.max.x) / 2, -bb.min.y, -(bb.min.z + bb.max.z) / 2);
    const w = new THREE.Group();
    w.add(root);
    const paganiWheels = [];
    for (const nm of ['Wheel_FL', 'Wheel_FR', 'Wheel_RL', 'Wheel_RR']) {
      const obj = root.getObjectByName(nm);
      const isFront = nm.endsWith('FL') || nm.endsWith('FR');
      if (obj) paganiWheels.push({ spin: [obj], isFront, radius: isFront ? 0.340 : 0.360 });
    }
    if (paganiWheels.length >= 4) rigWheelObjects(w, paganiWheels);
    optimizeGlbMeshes(w);
    setVehGlbTemplate('pagani', w, gl.animations || []);
  }, undefined, e => console.warn('Pagani Zonda GLB load error:', e));
}

/* BMW M1 (E26) Baroque Damask (tipo 'bmw_m1', estacionado en la cancha azul de la Playa del Cerro) */
export const BMW_M1_MODEL_URL = 'assets/models/bmw_m1.glb';

export function bmwM1Car() {
  const g = new THREE.Group();
  g.userData.vehicleType = 'bmw_m1';
  bx(g, 1.86, 0.44, 4.38, 0x1a0e14, 0, 0.48, 0, null, true);
  bx(g, 1.88, 0.10, 4.40, 0x101114, 0, 0.22, 0, null, false);
  bx(g, 1.44, 0.38, 1.66, 0x14181e, 0, 0.90, -0.06, evCabinGlass, false);
  bx(g, 1.72, 0.06, 0.32, 0x2a1420, 0, 1.18, -2.06, null, true);
  for (const s of [-1, 1]) {
    bx(g, 0.22, 0.08, 0.08, 0, s * 0.56, 0.32, 2.12, hl, false);
    bx(g, 0.46, 0.14, 0.08, 0, s * 0.58, 0.64, -2.14, tailMat, false);
    wheel(g, s * 0.78, 1.25, 0.315);
    wheel(g, s * 0.77, -1.31, 0.325);
  }
  return registerVehGlb('bmw_m1', wrapLowPoly(g));
}

export function applyBmwM1Model(url, targetLength = 4.503) {
  if (!url || !THREE.GLTFLoader || getVehGlbStore('bmw_m1').tpl) return;
  const loader = new THREE.GLTFLoader();
  loader.load(url, gl => {
    const root = gl.scene;
    const matByKey = new Map();
    const convertMat = sm => {
      if (!sm) return M(0x1a0e14);
      const nm = sm.name || '';
      const key = nm + (sm.map ? '_tex' : '');
      if (matByKey.has(key)) return matByKey.get(key);
      if (sm.map) {
        sm.map.colorSpace = THREE.SRGBColorSpace;
        sm.map.wrapS = sm.map.wrapT = THREE.RepeatWrapping;
        markShared(sm.map);
      }
      if (sm.emissiveMap) {
        sm.emissiveMap.colorSpace = THREE.SRGBColorSpace;
        markShared(sm.emissiveMap);
      }

      let m;
      if (nm === 'Mat_M1_FrontFogLight') {
        m = new THREE.MeshPhongMaterial({
          color: 0xffd280, emissive: 0xffbe55, emissiveIntensity: 0.75,
          specular: 0xffffff, shininess: 120, side: THREE.DoubleSide
        });
        m.name = nm;
        markShared(m); _nightFrontMats.push(m); matByKey.set(key, m); return m;
      }
      if (nm === 'Mat_M1_TailRed') {
        m = new THREE.MeshPhongMaterial({
          color: 0xaa0b0b, emissive: 0xd60808, emissiveIntensity: 0.65,
          specular: 0xff6666, shininess: 105, side: THREE.DoubleSide
        });
        m.name = nm;
        markShared(m); _nightBackMats.push(m); matByKey.set(key, m); return m;
      }
      if (nm === 'Mat_M1_DamaskPaint') {
        m = new THREE.MeshPhongMaterial({
          map: sm.map || null,
          color: sm.map ? 0xffffff : 0x2b121e,
          specular: 0xb08898,
          shininess: 98,
          side: THREE.DoubleSide
        });
      } else if (nm === 'Mat_M1_GlassTinted') {
        m = new THREE.MeshPhongMaterial({
          color: 0x0d1518, specular: 0x9ab8c4, shininess: 130,
          transparent: true, opacity: 0.56, depthWrite: false, side: THREE.DoubleSide
        });
        m.userData = { nc: true };
      } else if (nm === 'Mat_M1_ClearLens') {
        m = new THREE.MeshPhongMaterial({
          color: 0xe6eff6, specular: 0xffffff, shininess: 145,
          transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide
        });
        m.userData = { nc: true };
      } else if (nm === 'Mat_M1_AmberSignal') {
        m = new THREE.MeshPhongMaterial({
          color: 0xd85808, emissive: 0x9a3a02, emissiveIntensity: 0.45,
          specular: 0xffc070, shininess: 98, side: THREE.DoubleSide
        });
      } else if (nm === 'Mat_M1_TailReverse') {
        m = new THREE.MeshPhongMaterial({
          color: 0xd6dce2, emissive: 0x808690, emissiveIntensity: 0.22,
          specular: 0xffffff, shininess: 100, side: THREE.DoubleSide
        });
      } else if (nm === 'Mat_M1_Chrome' || nm === 'Mat_Chrome') {
        m = new THREE.MeshPhongMaterial({
          color: 0xe2e6ec, specular: 0xffffff, shininess: 145, side: THREE.DoubleSide
        });
      } else if (nm === 'Mat_M1_SilverAlloy') {
        m = new THREE.MeshPhongMaterial({
          color: 0xc2c7ce, specular: 0xf4f8fc, shininess: 112, side: THREE.FrontSide
        });
      } else if (nm === 'Mat_BrakeDisc') {
        m = new THREE.MeshPhongMaterial({
          color: 0x8e949e, specular: 0xf0f4f8, shininess: 105, side: THREE.FrontSide
        });
      } else if (nm === 'Mat_BrakeRed') {
        m = new THREE.MeshPhongMaterial({
          color: 0xc21414, emissive: 0x240303, specular: 0xff8888, shininess: 95, side: THREE.FrontSide
        });
      } else if (nm === 'Mat_M1_GlossBlack') {
        m = new THREE.MeshPhongMaterial({
          color: 0x0f1014, specular: 0x8892a2, shininess: 115, side: THREE.DoubleSide
        });
      } else if (nm === 'Mat_M1_MatteBlack' || nm === 'Mat_M1_RubberTrim' || nm === 'Mat_M1_Grille') {
        m = new THREE.MeshPhongMaterial({
          color: 0x131519, specular: 0x2e333c, shininess: 28, side: THREE.DoubleSide
        });
      } else if (nm === 'Mat_TireRubber') {
        m = new THREE.MeshPhongMaterial({
          color: 0x16171a, specular: 0x22262e, shininess: 18, side: THREE.FrontSide
        });
      } else if (nm === 'Mat_M1_BMWBlue') {
        m = new THREE.MeshPhongMaterial({
          color: 0x1565c0, specular: 0x88ccff, shininess: 110, side: THREE.DoubleSide
        });
      } else if (nm === 'Mat_M1_BMWWhite') {
        m = new THREE.MeshPhongMaterial({
          color: 0xf0f2f5, specular: 0xffffff, shininess: 110, side: THREE.DoubleSide
        });
      } else if (nm === 'Mat_M1_InteriorDark' || nm === 'Mat_M1_InteriorSeat') {
        m = new THREE.MeshPhongMaterial({
          color: nm === 'Mat_M1_InteriorSeat' ? 0x242024 : 0x141518,
          specular: 0x2c3038, shininess: 20, side: THREE.DoubleSide
        });
      } else {
        m = new THREE.MeshPhongMaterial({
          map: sm.map || null,
          color: sm.map ? 0xffffff : (sm.color ? sm.color.getHex() : 0x1a0e14),
          specular: 0x454a54, shininess: 48, side: THREE.DoubleSide
        });
      }
      m.name = nm;
      m.userData = m.userData || {};
      if (nm === 'Mat_M1_GlassTinted' || nm === 'Mat_M1_ClearLens') m.userData.nc = true;
      markShared(m);
      matByKey.set(key, m);
      return m;
    };
    root.traverse(o => {
      if (!o.isMesh) return;
      markShared(o.geometry);
      o.material = Array.isArray(o.material) ? o.material.map(convertMat) : convertMat(o.material);
      const isGlass = !Array.isArray(o.material) && o.material.userData && o.material.userData.nc;
      o.castShadow = !isGlass;
      o.receiveShadow = true;
    });
    root.updateMatrixWorld(true);
    let bb = new THREE.Box3().setFromObject(root);
    let sz = bb.getSize(new THREE.Vector3());
    if (sz.x > sz.z * 1.15) {
      root.rotation.y = Math.PI / 2;
      root.updateMatrixWorld(true);
      bb = new THREE.Box3().setFromObject(root);
      sz = bb.getSize(new THREE.Vector3());
    }
    const refLen = sz.z > 0.01 ? sz.z : Math.max(sz.x, 0.01);
    root.scale.multiplyScalar(targetLength / refLen);
    root.updateMatrixWorld(true);
    bb = new THREE.Box3().setFromObject(root);
    root.position.set(-(bb.min.x + bb.max.x) / 2, -bb.min.y, -(bb.min.z + bb.max.z) / 2);
    const w = new THREE.Group();
    w.add(root);
    const m1Wheels = [];
    for (const key of ['FL', 'FR', 'RL', 'RR']) {
      const obj = root.getObjectByName('Wheel_' + key);
      const cal = root.getObjectByName('Wheel_Caliper_' + key);
      const isFront = key[0] === 'F';
      if (obj) {
        m1Wheels.push({
          spin: [obj],
          steer: isFront && cal ? [cal] : [],
          isFront,
          radius: isFront ? 0.315 : 0.325
        });
      }
    }
    if (m1Wheels.length >= 4) rigWheelObjects(w, m1Wheels);
    optimizeGlbMeshes(w);
    setVehGlbTemplate('bmw_m1', w, gl.animations || []);
  }, undefined, e => console.warn('BMW M1 GLB load error:', e));
}

/* Lamborghini Huracán Widebody blanco con detalles dorados y llantas blancas (tipo 'huracan', Concesionaria) */
export const HURACAN_MODEL_URL = 'assets/models/lamborghini_huracan.glb';

export function huracanCar() {
  const g = new THREE.Group();
  g.userData.vehicleType = 'huracan';
  bx(g, 2.06, 0.42, 4.48, 0xf4f6f8, 0, 0.44, 0, null, true);
  bx(g, 2.08, 0.08, 4.50, 0x16181c, 0, 0.16, 0, null, false);
  bx(g, 1.52, 0.40, 1.88, 0x162626, 0, 0.88, -0.08, evCabinGlass, false);
  bx(g, 1.98, 0.06, 0.25, 0xf4f6f8, 0, 1.07, -2.04, null, true);
  for (const s of [-1, 1]) {
    bx(g, 0.34, 0.08, 0.08, 0, s * 0.65, 0.56, 2.05, hl, false);
    bx(g, 0.38, 0.08, 0.08, 0, s * 0.64, 0.75, -2.14, tailMat, false);
    wheel(g, s * 0.88, 1.335, 0.335);
    wheel(g, s * 0.87, -1.285, 0.350);
  }
  return registerVehGlb('huracan', wrapLowPoly(g));
}

export function applyHuracanModel(url, targetLength = 4.504) {
  if (!url || !THREE.GLTFLoader || getVehGlbStore('huracan').tpl) return;
  const loader = new THREE.GLTFLoader();
  loader.load(url, gl => {
    const root = gl.scene;
    const matByName = new Map();
    const convertMat = sm => {
      if (!sm) return M(0xf4f6f8);
      const nm = sm.name || '';
      if (matByName.has(nm)) return matByName.get(nm);
      if (sm.map) { sm.map.colorSpace = THREE.SRGBColorSpace; markShared(sm.map); }
      if (sm.emissiveMap) { sm.emissiveMap.colorSpace = THREE.SRGBColorSpace; markShared(sm.emissiveMap); }

      let m;
      if (nm === 'Mat_Huracan_HeadDRL') {
        m = new THREE.MeshPhongMaterial({
          color: 0xf8fbff, emissive: 0xeef6ff, emissiveIntensity: 0.0,
          specular: 0xffffff, shininess: 140, side: THREE.DoubleSide
        });
        m.name = nm;
        markShared(m); _nightFrontMats.push(m); matByName.set(nm, m); return m;
      }
      if (nm === 'Mat_Huracan_TailLED') {
        m = new THREE.MeshPhongMaterial({
          color: 0xf01810, emissive: 0xe60804, emissiveIntensity: 0.0,
          specular: 0xff8080, shininess: 120, side: THREE.DoubleSide
        });
        m.name = nm;
        markShared(m); _nightBackMats.push(m); matByName.set(nm, m); return m;
      }
      if (nm === 'Mat_Huracan_GlassTinted') {
        m = new THREE.MeshPhongMaterial({
          color: 0x162626, specular: 0xc2e4de, shininess: 135,
          transparent: true, opacity: 0.44, depthWrite: false, side: THREE.DoubleSide
        });
        m.userData = { nc: true };
      } else if (nm === 'Mat_Huracan_HeadLens') {
        m = new THREE.MeshPhongMaterial({
          color: 0xe6f2fc, specular: 0xffffff, shininess: 145,
          transparent: true, opacity: 0.18, depthWrite: false, side: THREE.DoubleSide
        });
        m.userData = { nc: true };
      } else if (nm === 'Mat_Huracan_TailLens') {
        m = new THREE.MeshPhongMaterial({
          color: 0x260406, specular: 0xff8888, shininess: 135,
          transparent: true, opacity: 0.40, depthWrite: false, side: THREE.DoubleSide
        });
        m.userData = { nc: true };
      } else if (nm === 'Mat_Huracan_WhitePaint') {
        m = new THREE.MeshPhongMaterial({
          color: 0xf4f6f8, specular: 0xffffff, shininess: 125, side: THREE.DoubleSide
        });
      } else if (nm === 'Mat_Huracan_WhiteRim') {
        m = new THREE.MeshPhongMaterial({
          color: 0xf8f9fb, specular: 0xffffff, shininess: 135, side: THREE.DoubleSide
        });
      } else if (nm === 'Mat_Huracan_Gold') {
        m = new THREE.MeshPhongMaterial({
          color: 0xe5ad32, emissive: 0x261803, specular: 0xfff2be, shininess: 135, side: THREE.DoubleSide
        });
      } else if (nm === 'Mat_Huracan_GoldCaliper') {
        m = new THREE.MeshPhongMaterial({
          color: 0xdea328, emissive: 0x221502, specular: 0xffe8a0, shininess: 120, side: THREE.DoubleSide
        });
      } else if (nm === 'Mat_Huracan_Chrome') {
        m = new THREE.MeshPhongMaterial({
          color: 0xe4eaf2, specular: 0xffffff, shininess: 145, side: THREE.DoubleSide
        });
      } else if (nm === 'Mat_Huracan_BrakeDisc') {
        m = new THREE.MeshPhongMaterial({
          color: 0x9aa2ad, specular: 0xf4f8fc, shininess: 110, side: THREE.DoubleSide
        });
      } else if (nm === 'Mat_Huracan_HeadInner') {
        m = new THREE.MeshPhongMaterial({
          color: 0x090a0d, specular: 0x20242c, shininess: 22, side: THREE.DoubleSide
        });
      } else if (nm === 'Mat_Huracan_GlossBlack') {
        m = new THREE.MeshPhongMaterial({
          color: 0x0e1014, specular: 0x8e99aa, shininess: 115, side: THREE.DoubleSide
        });
      } else if (nm === 'Mat_Huracan_Grille') {
        m = new THREE.MeshPhongMaterial({
          color: 0x111317, specular: 0x353b46, shininess: 38, side: THREE.DoubleSide
        });
      } else if (nm === 'Mat_Huracan_MatteBlack') {
        m = new THREE.MeshPhongMaterial({
          color: 0x14161a, specular: 0x262a32, shininess: 22, side: THREE.DoubleSide
        });
      } else if (nm === 'Mat_Huracan_Tire') {
        m = new THREE.MeshPhongMaterial({
          color: 0x16181c, specular: 0x242830, shininess: 18, side: THREE.FrontSide
        });
      } else if (nm === 'Mat_Huracan_InteriorLight') {
        m = new THREE.MeshPhongMaterial({
          color: 0xc2c4be, specular: 0x454642, shininess: 30, side: THREE.DoubleSide
        });
      } else if (nm === 'Mat_Huracan_InteriorDark') {
        m = new THREE.MeshPhongMaterial({
          color: 0x1b1d22, specular: 0x30343c, shininess: 22, side: THREE.DoubleSide
        });
      } else {
        m = new THREE.MeshPhongMaterial({
          map: sm.map || null, color: sm.map ? 0xffffff : (sm.color ? sm.color.getHex() : 0xf4f6f8),
          specular: 0x555c68, shininess: 65, side: THREE.DoubleSide
        });
      }
      m.name = nm;
      m.userData = m.userData || {};
      if (nm === 'Mat_Huracan_GlassTinted' || nm === 'Mat_Huracan_HeadLens' || nm === 'Mat_Huracan_TailLens') {
        m.userData.nc = true;
      }
      markShared(m);
      matByName.set(nm, m);
      return m;
    };
    root.traverse(o => {
      if (!o.isMesh) return;
      markShared(o.geometry);
      o.material = Array.isArray(o.material) ? o.material.map(convertMat) : convertMat(o.material);
      const isGlass = !Array.isArray(o.material) && o.material.userData && o.material.userData.nc;
      o.castShadow = !isGlass;
      o.receiveShadow = true;
    });
    root.updateMatrixWorld(true);
    let bb = new THREE.Box3().setFromObject(root);
    let sz = bb.getSize(new THREE.Vector3());
    if (sz.x > sz.z * 1.15) {
      root.rotation.y = Math.PI / 2;
      root.updateMatrixWorld(true);
      bb = new THREE.Box3().setFromObject(root);
      sz = bb.getSize(new THREE.Vector3());
    }
    const refLen = sz.z > 0.01 ? sz.z : Math.max(sz.x, 0.01);
    root.scale.multiplyScalar(targetLength / refLen);
    root.updateMatrixWorld(true);
    bb = new THREE.Box3().setFromObject(root);
    root.position.set(-(bb.min.x + bb.max.x) / 2, -bb.min.y, -(bb.min.z + bb.max.z) / 2);
    const w = new THREE.Group();
    w.add(root);
    const huracanWheels = [];
    for (const key of ['FL', 'FR', 'RL', 'RR']) {
      const obj = root.getObjectByName('Wheel_' + key);
      const cal = root.getObjectByName('Wheel_Caliper_' + key);
      const isFront = key[0] === 'F';
      if (obj) {
        huracanWheels.push({
          spin: [obj],
          steer: isFront && cal ? [cal] : [],
          isFront,
          radius: isFront ? 0.335 : 0.350
        });
      }
    }
    if (huracanWheels.length >= 4) rigWheelObjects(w, huracanWheels);
    optimizeGlbMeshes(w);
    setVehGlbTemplate('huracan', w, gl.animations || []);
  }, undefined, e => console.warn('Lamborghini Huracán GLB load error:', e));
}

/* Chevrolet Corvette C5 (tipo 'corvette', estacionado en Villa del Cerro) */
export const CORVETTE_MODEL_URL = 'assets/models/corvette_c5.glb';

export function corvetteCar() {
  const g = new THREE.Group();
  g.userData.vehicleType = 'corvette';
  bx(g, 1.96, 0.50, 4.60, 0x9aa0a8, 0, 0.48, 0, null, true);
  bx(g, 1.98, 0.10, 4.62, 0x16181c, 0, 0.20, 0, null, false);
  bx(g, 1.50, 0.40, 1.85, 0x141820, 0, 0.92, -0.18, evCabinGlass, false);
  for (const s of [-1, 1]) {
    bx(g, 0.30, 0.10, 0.08, 0, s * 0.60, 0.63, 2.04, hl, false);
    bx(g, 0.20, 0.12, 0.08, 0, s * 0.54, 0.73, -2.26, tailMat, false);
    wheel(g, s * 0.80, 1.32, 0.324);
    wheel(g, s * 0.80, -1.33, 0.335);
  }
  return registerVehGlb('corvette', wrapLowPoly(g));
}

export function applyCorvetteModel(url, targetLength = 4.635) {
  if (!url || !THREE.GLTFLoader || getVehGlbStore('corvette').tpl) return;
  const loader = new THREE.GLTFLoader();
  loader.load(url, gl => {
    const root = gl.scene;
    const matMap = new Map();
    const convertMat = sm => {
      if (!sm) return M(0x9aa0a8);
      if (matMap.has(sm)) return matMap.get(sm);
      const nm = sm.name || '';
      const baseHex = sm.color ? sm.color.getHex() : 0x9aa0a8;
      if (sm.map) { sm.map.colorSpace = THREE.SRGBColorSpace; markShared(sm.map); }
      if (sm.emissiveMap) { sm.emissiveMap.colorSpace = THREE.SRGBColorSpace; markShared(sm.emissiveMap); }

      let m;
      if (nm === 'C5_Headlight_Glow') {
        m = new THREE.MeshPhongMaterial({
          color: 0xf4f8ff, emissive: 0xe6f2ff, emissiveIntensity: 0.95,
          specular: 0xffffff, shininess: 130, side: THREE.FrontSide
        });
        m.name = nm;
        markShared(m); _nightFrontMats.push(m); matMap.set(sm, m); return m;
      }
      if (nm === 'C5_Taillight_Red') {
        m = new THREE.MeshPhongMaterial({
          color: 0xb80c10, emissive: 0xd90810, emissiveIntensity: 0.85,
          specular: 0xff6666, shininess: 110, side: THREE.FrontSide
        });
        m.name = nm;
        markShared(m); _nightBackMats.push(m); matMap.set(sm, m); return m;
      }
      if (nm === 'C5_Amber_Lens') {
        m = new THREE.MeshPhongMaterial({
          color: 0xf07008, emissive: 0xb04800, emissiveIntensity: 0.45,
          specular: 0xffbb66, shininess: 95, side: THREE.DoubleSide
        });
      } else if (nm === 'C5_Reverse_White') {
        m = new THREE.MeshPhongMaterial({
          color: 0xe8ecf2, emissive: 0x9aa4b4, emissiveIntensity: 0.35,
          specular: 0xffffff, shininess: 105, side: THREE.FrontSide
        });
      } else if (nm === 'C5_Tinted_Glass') {
        m = new THREE.MeshPhongMaterial({
          color: 0x0b121a, specular: 0x8ea8c2, shininess: 125,
          transparent: true, opacity: 0.45, depthWrite: false, side: THREE.DoubleSide
        });
        m.userData = { nc: true };
      } else if (nm === 'C5_Clear_Lens') {
        m = new THREE.MeshPhongMaterial({
          color: 0xdce8f6, specular: 0xffffff, shininess: 140,
          transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide
        });
        m.userData = { nc: true };
      } else if (nm === 'C5_Silver_Paint') {
        m = new THREE.MeshPhongMaterial({
          color: sm.color ? sm.color.clone().lerp(new THREE.Color(0xc8cfd8), 0.35).getHex() : 0xbfc6cf,
          specular: 0xf0f4f8, shininess: 112, side: THREE.DoubleSide
        });
      } else if (nm === 'C5_Chrome') {
        m = new THREE.MeshPhongMaterial({
          color: 0xe8edf4, specular: 0xffffff, shininess: 145, side: THREE.DoubleSide
        });
      } else if (nm === 'C5_Wheel_Alloy') {
        m = new THREE.MeshPhongMaterial({
          color: 0xb0b6be, specular: 0xf0f4f8, shininess: 96, side: THREE.FrontSide
        });
      } else if (nm === 'C5_Brake_Rotor') {
        m = new THREE.MeshPhongMaterial({
          color: 0x8e949e, specular: 0xeaf0f6, shininess: 95, side: THREE.FrontSide
        });
      } else if (nm === 'C5_Caliper_Red' || nm === 'C5_Emblem_Red') {
        m = new THREE.MeshPhongMaterial({
          color: 0xc21414, emissive: 0x1e0202, specular: 0xff8080, shininess: 96, side: THREE.DoubleSide
        });
      } else if (nm === 'C5_Gloss_Black') {
        m = new THREE.MeshPhongMaterial({
          color: 0x111216, specular: 0x7a8494, shininess: 110, side: THREE.DoubleSide
        });
      } else if (nm === 'C5_Black_Aero' || nm === 'C5_Grille_Mesh') {
        m = new THREE.MeshPhongMaterial({
          color: 0x181a1f, specular: 0x454c58, shininess: 38, side: THREE.DoubleSide
        });
      } else if (nm === 'C5_Tire_Rubber' || nm === 'C5_Interior_Dark') {
        m = new THREE.MeshPhongMaterial({
          color: baseHex < 0x1a1a1a ? 0x18191d : baseHex, specular: 0x262a32, shininess: 18, side: THREE.DoubleSide
        });
      } else {
        m = new THREE.MeshPhongMaterial({
          map: sm.map || null, color: sm.map ? 0xffffff : baseHex,
          specular: 0x555c68, shininess: 60, side: THREE.DoubleSide
        });
      }
      m.name = nm;
      m.userData = m.userData || {};
      if (nm === 'C5_Tinted_Glass' || nm === 'C5_Clear_Lens') m.userData.nc = true;
      markShared(m);
      matMap.set(sm, m);
      return m;
    };
    root.traverse(o => {
      if (!o.isMesh) return;
      markShared(o.geometry);
      o.material = Array.isArray(o.material) ? o.material.map(convertMat) : convertMat(o.material);
      const isGlass = !Array.isArray(o.material) && o.material.userData && o.material.userData.nc;
      o.castShadow = !isGlass;
      o.receiveShadow = true;
    });
    root.updateMatrixWorld(true);
    let bb = new THREE.Box3().setFromObject(root);
    let sz = bb.getSize(new THREE.Vector3());
    if (sz.x > sz.z * 1.15) {
      root.rotation.y = Math.PI / 2;
      root.updateMatrixWorld(true);
      bb = new THREE.Box3().setFromObject(root);
      sz = bb.getSize(new THREE.Vector3());
    }
    const refLen = sz.z > 0.01 ? sz.z : Math.max(sz.x, 0.01);
    root.scale.multiplyScalar(targetLength / refLen);
    root.updateMatrixWorld(true);
    bb = new THREE.Box3().setFromObject(root);
    root.position.set(-(bb.min.x + bb.max.x) / 2, -bb.min.y, -(bb.min.z + bb.max.z) / 2);
    const w = new THREE.Group();
    w.add(root);
    const c5Wheels = [];
    for (const key of ['FL', 'FR', 'RL', 'RR']) {
      const obj = root.getObjectByName('Wheel_' + key);
      const cal = root.getObjectByName('Caliper_' + key);
      const isFront = key[0] === 'F';
      if (obj) {
        c5Wheels.push({
          spin: [obj],
          steer: isFront && cal ? [cal] : [],
          isFront,
          radius: isFront ? 0.324 : 0.335
        });
      }
    }
    if (c5Wheels.length >= 4) rigWheelObjects(w, c5Wheels);
    optimizeGlbMeshes(w);
    setVehGlbTemplate('corvette', w, gl.animations || []);
  }, undefined, e => console.warn('Corvette C5 GLB load error:', e));
}

/* Black SUV (Brabus G 800 Widestar, tipo 'yukon') */
export function yukonCar() {
  const g = new THREE.Group();
  g.userData.vehicleType = 'yukon';
  bx(g, 2.2, 0.9, 5.4, 0x15161a, 0, 0.75, 0, null, true);
  bx(g, 1.9, 0.7, 2.8, 0x223344, 0, 1.5, -0.2, GL, false);
  for (const s of [-1, 1]) {
    bx(g, 0.5, 0.25, 0.1, 0, s * 0.7, 0.8, 2.7, hl, false);
    bx(g, 0.5, 0.25, 0.1, 0xaa0000, s * 0.7, 0.8, -2.7, null, false);
    wheel(g, s * 1.1, 1.8, 0.45);
    wheel(g, s * 1.1, -1.8, 0.45);
  }
  g.rotation.order = 'YXZ';
  return registerVehGlb('yukon', wrapLowPoly(g));
}

export const KAMIKAZE_MODEL_URL = 'assets/models/kamikaze.glb?v=2';
export const kamikazeStore = { tpl: null, list: [] };

export function useKamikaze(g) {
  if (!kamikazeStore.tpl || g.userData.kamikaze) return;
  g.userData.kamikaze = 1;
  attachGlbDetail(g, kamikazeStore.tpl.clone());
}

export function kamikazeMoto() {
  const g = new THREE.Group();
  g.userData.vehicleType = 'moto';
  g.userData.isKamikaze = true;
  /* Fallback low-poly mientras carga assets/models/kamikaze.glb */
  bx(g, 0.42, 0.56, 1.85, 0xf2f2ef, 0, 0.72, 0.02, null, true);
  bx(g, 0.36, 0.24, 0.72, 0x1a1c20, 0, 0.94, 0.12, null, false);
  bx(g, 0.34, 0.16, 0.62, 0x1a1c20, 0, 0.92, -0.58, null, false);
  bx(g, 0.68, 0.06, 0.08, 0x181a1e, 0, 0.98, 0.52, null, false);
  bx(g, 0.28, 0.08, 0.08, 0, 0, 0.74, 0.92, hl, false);
  wheel(g, 0, 0.715, 0.305);
  wheel(g, 0, -0.715, 0.320);
  wrapLowPoly(g);
  kamikazeStore.tpl ? useKamikaze(g) : kamikazeStore.list.push(g);
  return g;
}

export function applyKamikazeModel(url, targetLen = 2.15) {
  if (!url || !THREE.GLTFLoader || kamikazeStore.tpl) return;
  const loader = new THREE.GLTFLoader();
  loader.load(url, gl => {
    const root = gl.scene;
    const matMap = new Map();
    const convertMat = sm => {
      if (!sm) return M(0xefefef);
      if (matMap.has(sm)) return matMap.get(sm);
      const nm = sm.name || '';
      if (sm.map) { sm.map.colorSpace = THREE.SRGBColorSpace; markShared(sm.map); }
      if (sm.emissiveMap) { sm.emissiveMap.colorSpace = THREE.SRGBColorSpace; markShared(sm.emissiveMap); }

      if (nm === 'Mat_LED_White') {
        const m = new THREE.MeshPhongMaterial({
          color: 0xf4f9ff, emissive: 0xe6f2ff, emissiveIntensity: 0.0,
          specular: 0xffffff, shininess: 135, side: THREE.FrontSide
        });
        m.name = nm;
        markShared(m); _nightFrontMats.push(m); matMap.set(sm, m); return m;
      }
      if (nm === 'Mat_LED_Red') {
        const m = new THREE.MeshPhongMaterial({
          color: 0xc80e14, emissive: 0xf01014, emissiveIntensity: 0.0,
          specular: 0xff7070, shininess: 110, side: THREE.FrontSide
        });
        m.name = nm;
        markShared(m); _nightBackMats.push(m); matMap.set(sm, m); return m;
      }
      if (nm === 'Mat_Windscreen') {
        const m = new THREE.MeshPhongMaterial({
          color: 0xaab4c0, specular: 0xffffff, shininess: 140,
          transparent: true, opacity: 0.34, depthWrite: false, side: THREE.DoubleSide
        });
        m.name = nm;
        m.userData = { nc: true };
        markShared(m); matMap.set(sm, m); return m;
      }
      if (nm === 'Mat_Dash_Screen') {
        const m = new THREE.MeshPhongMaterial({
          color: 0x0d2238, emissive: 0x2688dd, emissiveIntensity: 0.9,
          specular: 0x88ccff, shininess: 95, side: THREE.FrontSide
        });
        m.name = nm;
        markShared(m); matMap.set(sm, m); return m;
      }

      let m;
      if (nm === 'Mat_White_Fairing') {
        m = new THREE.MeshPhongMaterial({ color: 0xf2f2ee, specular: 0xffffff, shininess: 120, side: THREE.DoubleSide });
      } else if (nm === 'Mat_Carbon_Fiber') {
        if (sm.map) { sm.map.wrapS = sm.map.wrapT = THREE.RepeatWrapping; }
        m = new THREE.MeshPhongMaterial({ map: sm.map || null, color: sm.map ? 0xffffff : 0x22242a, specular: 0x9aa4b4, shininess: 92, side: THREE.DoubleSide });
      } else if (nm === 'Mat_Carbon_Matte') {
        if (sm.map) { sm.map.wrapS = sm.map.wrapT = THREE.RepeatWrapping; }
        m = new THREE.MeshPhongMaterial({ map: sm.map || null, color: sm.map ? 0xe0e2e6 : 0x1c1e22, specular: 0x565e6b, shininess: 48, side: THREE.DoubleSide });
      } else if (nm === 'Mat_Titanium_Heat') {
        m = new THREE.MeshPhongMaterial({ map: sm.map || null, color: sm.map ? 0xffffff : 0xb59568, specular: 0xffe8c8, shininess: 118, side: THREE.FrontSide });
      } else if (nm === 'Mat_Anodized_Red') {
        m = new THREE.MeshPhongMaterial({ color: 0xb80d12, specular: 0xff8088, shininess: 128, side: THREE.FrontSide });
      } else if (nm === 'Mat_Anodized_Gold') {
        m = new THREE.MeshPhongMaterial({ color: 0xd49a2a, specular: 0xffe8a0, shininess: 132, side: THREE.FrontSide });
      } else if (nm === 'Mat_Chrome') {
        m = new THREE.MeshPhongMaterial({ color: 0xe6ecf2, specular: 0xffffff, shininess: 150, side: THREE.FrontSide });
      } else if (nm === 'Mat_Steel_Disc') {
        m = new THREE.MeshPhongMaterial({ color: 0xaab0b8, specular: 0xf4f8fc, shininess: 115, side: THREE.FrontSide });
      } else if (nm === 'Mat_Brembo_Grey') {
        m = new THREE.MeshPhongMaterial({ color: 0x70757d, specular: 0xd0d6de, shininess: 98, side: THREE.FrontSide });
      } else if (nm === 'Mat_Engine_Cast') {
        m = new THREE.MeshPhongMaterial({ color: 0x1c1e22, specular: 0x58606d, shininess: 68, side: THREE.FrontSide });
      } else if (nm === 'Mat_Rubber_Tire' || nm === 'Mat_Seat_Alcantara') {
        m = new THREE.MeshPhongMaterial({ color: 0x15161a, specular: 0x22262c, shininess: 16, side: THREE.FrontSide });
      } else if (nm === 'Mat_Gloss_Black' || nm === 'Mat_Headlight_Housing') {
        m = new THREE.MeshPhongMaterial({ color: 0x111216, specular: 0x808a98, shininess: 105, side: THREE.FrontSide });
      } else if (nm === 'Mat_Matte_Black') {
        m = new THREE.MeshPhongMaterial({ color: 0x191b20, specular: 0x404650, shininess: 36, side: THREE.DoubleSide });
      } else if (nm === 'Mat_Decal_Black') {
        m = new THREE.MeshPhongMaterial({ color: 0x121215, specular: 0x3a3e46, shininess: 42, side: THREE.DoubleSide });
      } else if (nm === 'Mat_Decal_White') {
        m = new THREE.MeshPhongMaterial({ color: 0xf8f8f8, specular: 0xffffff, shininess: 60, side: THREE.DoubleSide });
      } else if (nm === 'Mat_Decal_Red') {
        m = new THREE.MeshPhongMaterial({ color: 0xc81418, specular: 0xff8080, shininess: 65, side: THREE.DoubleSide });
      } else {
        m = new THREE.MeshPhongMaterial({
          map: sm.map || null,
          color: sm.map ? 0xffffff : (sm.color ? sm.color.getHex() : 0xcccccc),
          specular: 0x606875,
          shininess: 64,
          side: THREE.FrontSide
        });
      }
      m.name = nm;
      m.userData = m.userData || { nc: false };
      markShared(m);
      matMap.set(sm, m);
      return m;
    };
    root.traverse(o => {
      if (!o.isMesh) return;
      markShared(o.geometry);
      o.material = Array.isArray(o.material) ? o.material.map(convertMat) : convertMat(o.material);
      const isGlass = !Array.isArray(o.material) && o.material.userData && o.material.userData.nc;
      o.castShadow = !isGlass;
      o.receiveShadow = true;
    });
    root.updateMatrixWorld(true);
    let bb = new THREE.Box3().setFromObject(root);
    let sz = bb.getSize(new THREE.Vector3());
    if (sz.x > sz.z * 1.15) {
      root.rotation.y = Math.PI / 2;
      root.updateMatrixWorld(true);
      bb = new THREE.Box3().setFromObject(root);
      sz = bb.getSize(new THREE.Vector3());
    }
    const refLen = sz.z > 0.01 ? sz.z : Math.max(sz.x, 0.01);
    const scaleFactor = targetLen / refLen;
    root.scale.multiplyScalar(scaleFactor);
    root.updateMatrixWorld(true);
    bb = new THREE.Box3().setFromObject(root);
    root.position.set(-(bb.min.x + bb.max.x) / 2, -bb.min.y, -(bb.min.z + bb.max.z) / 2);
    const w = new THREE.Group();
    w.add(root);
    const wf = root.getObjectByName('Wheel_Front');
    const wr = root.getObjectByName('Wheel_Rear');
    const kEntries = [];
    if (wf) kEntries.push({ spin: [wf], isFront: true, radius: 0.305 * scaleFactor });
    if (wr) kEntries.push({ spin: [wr], isFront: false, radius: 0.320 * scaleFactor });
    if (kEntries.length) rigWheelObjects(w, kEntries);
    optimizeGlbMeshes(w);
    kamikazeStore.tpl = w;
    kamikazeStore.list.forEach(useKamikaze);
    kamikazeStore.list.length = 0;
  }, undefined, e => console.warn('Kamikaze GLB load error:', e));
}

export const DRAGON_MODEL_URL = 'assets/models/moto_dragon.glb';
export const dragonStore = { tpl: null, list: [] };

export function useDragon(g) {
  if (!dragonStore.tpl || g.userData.dragon) return;
  g.userData.dragon = 1;
  attachGlbDetail(g, dragonStore.tpl.clone());
}

export function dragonMoto() {
  const g = new THREE.Group();
  g.userData.vehicleType = 'moto';
  g.userData.isDragon = true;
  /* Fallback low-poly mientras carga assets/models/moto_dragon.glb */
  bx(g, 0.46, 0.58, 1.90, 0x5c2c8e, 0, 0.72, 0.02, null, true);
  bx(g, 0.36, 0.24, 0.70, 0x1a1c20, 0, 0.94, 0.12, null, false);
  bx(g, 0.38, 0.18, 0.65, 0x5c2c8e, 0, 0.92, -0.58, null, false);
  bx(g, 0.68, 0.06, 0.08, 0x181a1e, 0, 0.98, 0.52, null, false);
  bx(g, 0.28, 0.08, 0.08, 0xff2208, 0, 0.80, 0.90, hl, false);
  wheel(g, 0, 0.71, 0.310);
  wheel(g, 0, -0.71, 0.315);
  wrapLowPoly(g);
  dragonStore.tpl ? useDragon(g) : dragonStore.list.push(g);
  return g;
}

export function applyDragonModel(url, targetLen = 2.08) {
  if (!url || !THREE.GLTFLoader || dragonStore.tpl) return;
  const loader = new THREE.GLTFLoader();
  loader.load(url, gl => {
    const root = gl.scene;
    const matMap = new Map();
    const convertMat = sm => {
      if (!sm) return M(0x5c2c8e);
      if (matMap.has(sm)) return matMap.get(sm);
      const nm = sm.name || '';
      if (sm.map) { sm.map.colorSpace = THREE.SRGBColorSpace; markShared(sm.map); }
      if (sm.emissiveMap) { sm.emissiveMap.colorSpace = THREE.SRGBColorSpace; markShared(sm.emissiveMap); }

      if (nm === 'Mat_Dragon_Eye_Glow') {
        const m = new THREE.MeshPhongMaterial({
          color: 0xff1e06, emissive: 0xff2808, emissiveIntensity: 1.6,
          specular: 0xffb090, shininess: 145, side: THREE.FrontSide
        });
        m.name = nm;
        markShared(m); matMap.set(sm, m); return m;
      }
      if (nm === 'Mat_Windscreen_Smoked') {
        const m = new THREE.MeshPhongMaterial({
          color: 0x181822, specular: 0xffffff, shininess: 140,
          transparent: true, opacity: 0.52, depthWrite: false, side: THREE.DoubleSide
        });
        m.name = nm;
        m.userData = { nc: true };
        markShared(m); matMap.set(sm, m); return m;
      }
      if (nm === 'Mat_LCD_Screen') {
        const m = new THREE.MeshPhongMaterial({
          color: 0x7090aa, emissive: 0x4ca0e0, emissiveIntensity: 0.85,
          specular: 0xaad8ff, shininess: 100, side: THREE.FrontSide
        });
        m.name = nm;
        markShared(m); matMap.set(sm, m); return m;
      }

      let m;
      if (nm === 'Mat_Dragon_Iridescent_Scales') {
        if (sm.map) { sm.map.wrapS = sm.map.wrapT = THREE.RepeatWrapping; }
        m = new THREE.MeshPhongMaterial({
          map: sm.map || null,
          color: sm.map ? 0xffffff : 0x7d3fb8,
          specular: 0xc2a8ff,
          shininess: 122,
          side: THREE.DoubleSide
        });
      } else if (nm === 'Mat_Dragon_Horn') {
        m = new THREE.MeshPhongMaterial({ color: 0x1e1a24, specular: 0x625a70, shininess: 56, side: THREE.FrontSide });
      } else if (nm === 'Mat_Dragon_Teeth') {
        m = new THREE.MeshPhongMaterial({ color: 0xf0ead6, specular: 0xffffff, shininess: 95, side: THREE.FrontSide });
      } else if (nm === 'Mat_Dragon_Eye_Pupil' || nm === 'Mat_Dark_Cavity') {
        m = new THREE.MeshPhongMaterial({ color: 0x0a090d, specular: 0x222026, shininess: 22, side: THREE.FrontSide });
      } else if (nm === 'Mat_Gold_Accent') {
        m = new THREE.MeshPhongMaterial({ color: 0xe6ae18, specular: 0xfff0a0, shininess: 135, side: THREE.FrontSide });
      } else if (nm === 'Mat_Caliper_Yellow') {
        m = new THREE.MeshPhongMaterial({ color: 0xf0bd08, specular: 0xfff4aa, shininess: 118, side: THREE.FrontSide });
      } else if (nm === 'Mat_Chrome_Steel' || nm === 'Mat_Mirror_Glass') {
        m = new THREE.MeshPhongMaterial({ color: 0xe6edf4, specular: 0xffffff, shininess: 150, side: THREE.DoubleSide });
      } else if (nm === 'Mat_Brake_Rotor') {
        m = new THREE.MeshPhongMaterial({ color: 0xb2b8c0, specular: 0xf4f8fc, shininess: 115, side: THREE.FrontSide });
      } else if (nm === 'Mat_Exhaust_Titanium') {
        m = new THREE.MeshPhongMaterial({ color: 0x988274, specular: 0xffdfc4, shininess: 112, side: THREE.FrontSide });
      } else if (nm === 'Mat_Rim_GlossBlack') {
        m = new THREE.MeshPhongMaterial({ color: 0x101116, specular: 0x808a98, shininess: 115, side: THREE.FrontSide });
      } else if (nm === 'Mat_Tire_Rubber' || nm === 'Mat_Seat_Alcantara') {
        m = new THREE.MeshPhongMaterial({ color: 0x141519, specular: 0x242830, shininess: 16, side: THREE.FrontSide });
      } else if (nm === 'Mat_Carbon_Grip') {
        m = new THREE.MeshPhongMaterial({ color: 0x20222a, specular: 0x626a7a, shininess: 52, side: THREE.FrontSide });
      } else if (nm === 'Mat_Brake_Fluid') {
        m = new THREE.MeshPhongMaterial({ color: 0xc2942c, specular: 0xfff0b0, shininess: 110, side: THREE.FrontSide });
      } else if (nm === 'Mat_Engine_Gunmetal') {
        m = new THREE.MeshPhongMaterial({ color: 0x22242a, specular: 0x606875, shininess: 72, side: THREE.FrontSide });
      } else if (nm === 'Mat_Frame_SatinBlack') {
        m = new THREE.MeshPhongMaterial({ color: 0x181a20, specular: 0x525866, shininess: 60, side: THREE.FrontSide });
      } else {
        m = new THREE.MeshPhongMaterial({
          map: sm.map || null,
          color: sm.map ? 0xffffff : (sm.color ? sm.color.getHex() : 0x7d3fb8),
          specular: 0x807095,
          shininess: 70,
          side: THREE.FrontSide
        });
      }
      m.name = nm;
      m.userData = m.userData || { nc: false };
      markShared(m);
      matMap.set(sm, m);
      return m;
    };
    root.traverse(o => {
      if (!o.isMesh) return;
      markShared(o.geometry);
      o.material = Array.isArray(o.material) ? o.material.map(convertMat) : convertMat(o.material);
      const isGlass = !Array.isArray(o.material) && o.material.userData && o.material.userData.nc;
      o.castShadow = !isGlass;
      o.receiveShadow = true;
    });
    root.updateMatrixWorld(true);
    let bb = new THREE.Box3().setFromObject(root);
    let sz = bb.getSize(new THREE.Vector3());
    if (sz.x > sz.z * 1.15) {
      root.rotation.y = Math.PI / 2;
      root.updateMatrixWorld(true);
      bb = new THREE.Box3().setFromObject(root);
      sz = bb.getSize(new THREE.Vector3());
    }
    const refLen = sz.z > 0.01 ? sz.z : Math.max(sz.x, 0.01);
    const scaleFactor = targetLen / refLen;
    root.scale.multiplyScalar(scaleFactor);
    root.updateMatrixWorld(true);
    bb = new THREE.Box3().setFromObject(root);
    root.position.set(-(bb.min.x + bb.max.x) / 2, -bb.min.y, -(bb.min.z + bb.max.z) / 2);
    const w = new THREE.Group();
    w.add(root);
    const wf = root.getObjectByName('Wheel_Front');
    const wr = root.getObjectByName('Wheel_Rear');
    const dEntries = [];
    if (wf) dEntries.push({ spin: [wf], isFront: true, radius: 0.310 * scaleFactor });
    if (wr) dEntries.push({ spin: [wr], isFront: false, radius: 0.315 * scaleFactor });
    if (dEntries.length) rigWheelObjects(w, dEntries);
    optimizeGlbMeshes(w);
    dragonStore.tpl = w;
    dragonStore.list.forEach(useDragon);
    dragonStore.list.length = 0;
  }, undefined, e => console.warn('Dragon Moto GLB load error:', e));
}

/* Suzuki GSX-R Rosa con llamas tribales plateadas (tipo 'gsxr', estacionada en la cancha azul de la Playa del Cerro) */
export const GSXR_MODEL_URL = 'assets/models/moto_gsxr_pink.glb';
export const gsxrStore = { tpl: null, list: [] };

export function useGsxr(g) {
  if (!gsxrStore.tpl || g.userData.gsxr) return;
  g.userData.gsxr = 1;
  attachGlbDetail(g, gsxrStore.tpl.clone());
}

export function gsxrMoto() {
  const g = new THREE.Group();
  g.userData.vehicleType = 'moto';
  g.userData.isGsxr = true;
  /* Fallback low-poly mientras carga assets/models/moto_gsxr_pink.glb */
  bx(g, 0.46, 0.56, 1.92, 0xe87ab0, 0, 0.70, 0.02, null, true);
  bx(g, 0.34, 0.22, 0.68, 0x1a1c20, 0, 0.90, 0.14, null, false);
  bx(g, 0.34, 0.18, 0.66, 0xe87ab0, 0, 0.94, -0.60, null, false);
  bx(g, 0.66, 0.06, 0.08, 0x181a1e, 0, 0.96, 0.52, null, false);
  bx(g, 0.20, 0.16, 0.08, 0xffffff, 0, 0.80, 0.86, hl, false);
  wheel(g, 0, 0.70, 0.300);
  wheel(g, 0, -0.70, 0.315);
  wrapLowPoly(g);
  gsxrStore.tpl ? useGsxr(g) : gsxrStore.list.push(g);
  return g;
}

export function applyGsxrModel(url, targetLen = 2.05) {
  if (!url || !THREE.GLTFLoader || gsxrStore.tpl) return;
  const loader = new THREE.GLTFLoader();
  loader.load(url, gl => {
    const root = gl.scene;
    const matMap = new Map();
    const convertMat = sm => {
      if (!sm) return M(0xe87ab0);
      if (matMap.has(sm)) return matMap.get(sm);
      const nm = sm.name || '';
      if (sm.map) { sm.map.colorSpace = THREE.SRGBColorSpace; markShared(sm.map); }
      if (sm.emissiveMap) { sm.emissiveMap.colorSpace = THREE.SRGBColorSpace; markShared(sm.emissiveMap); }

      if (nm === 'Mat_Headlight_LED') {
        const m = new THREE.MeshPhongMaterial({
          color: 0xffffff, emissive: 0xfff8e6, emissiveIntensity: 1.45,
          specular: 0xffffff, shininess: 145, side: THREE.FrontSide
        });
        m.name = nm;
        markShared(m); matMap.set(sm, m); return m;
      }
      if (nm === 'Mat_Taillight_Clear') {
        const m = new THREE.MeshPhongMaterial({
          color: 0xe6eaef, emissive: 0xd82228, emissiveIntensity: 0.65,
          specular: 0xffffff, shininess: 135, side: THREE.FrontSide
        });
        m.name = nm;
        markShared(m); matMap.set(sm, m); return m;
      }
      if (nm === 'Mat_Windscreen_Smoked') {
        const m = new THREE.MeshPhongMaterial({
          color: 0x14161c, specular: 0xffffff, shininess: 145,
          transparent: true, opacity: 0.54, depthWrite: false, side: THREE.DoubleSide
        });
        m.name = nm;
        m.userData = { nc: true };
        markShared(m); matMap.set(sm, m); return m;
      }
      if (nm === 'Mat_Glass_Clear') {
        const m = new THREE.MeshPhongMaterial({
          color: 0xe4f0fc, specular: 0xffffff, shininess: 155,
          transparent: true, opacity: 0.24, depthWrite: false, side: THREE.DoubleSide
        });
        m.name = nm;
        m.userData = { nc: true };
        markShared(m); matMap.set(sm, m); return m;
      }
      if (nm === 'Mat_LCD_Dash') {
        const m = new THREE.MeshPhongMaterial({
          color: 0x5880a0, emissive: 0x3c94d8, emissiveIntensity: 0.85,
          specular: 0xaad8ff, shininess: 100, side: THREE.FrontSide
        });
        m.name = nm;
        markShared(m); matMap.set(sm, m); return m;
      }

      let m;
      if (nm === 'Mat_Pink_Flame_Livery') {
        m = new THREE.MeshPhongMaterial({
          map: sm.map || null,
          color: sm.map ? 0xffffff : 0xe87ab0,
          specular: 0xffd4eb,
          shininess: 128,
          side: THREE.DoubleSide
        });
      } else if (nm === 'Mat_Pink_Solid') {
        m = new THREE.MeshPhongMaterial({
          color: 0xe874ab, specular: 0xffd4eb, shininess: 128, side: THREE.DoubleSide
        });
      } else if (nm === 'Mat_Chrome' || nm === 'Mat_Mirror_Glass') {
        m = new THREE.MeshPhongMaterial({
          color: 0xeaf0f6, specular: 0xffffff, shininess: 155, side: THREE.DoubleSide
        });
      } else if (nm === 'Mat_Alloy_Silver') {
        m = new THREE.MeshPhongMaterial({
          color: 0xc8ced6, specular: 0xffffff, shininess: 125, side: THREE.FrontSide
        });
      } else if (nm === 'Mat_Brake_Rotor') {
        m = new THREE.MeshPhongMaterial({
          color: 0xaeb4bc, specular: 0xf4f8fc, shininess: 115, side: THREE.FrontSide
        });
      } else if (nm === 'Mat_Fork_Gold') {
        m = new THREE.MeshPhongMaterial({
          color: 0xdfa224, specular: 0xfff0a0, shininess: 140, side: THREE.FrontSide
        });
      } else if (nm === 'Mat_Caliper_Gold') {
        m = new THREE.MeshPhongMaterial({
          color: 0xc89222, specular: 0xffe896, shininess: 118, side: THREE.FrontSide
        });
      } else if (nm === 'Mat_Exhaust_Steel') {
        m = new THREE.MeshPhongMaterial({
          color: 0xa69482, specular: 0xffe6cc, shininess: 120, side: THREE.FrontSide
        });
      } else if (nm === 'Mat_Carbon_Fiber') {
        if (sm.map) { sm.map.wrapS = sm.map.wrapT = THREE.RepeatWrapping; }
        m = new THREE.MeshPhongMaterial({
          map: sm.map || null,
          color: sm.map ? 0xffffff : 0x22242a,
          specular: 0x6a7280,
          shininess: 85,
          side: THREE.FrontSide
        });
      } else if (nm === 'Mat_Chain_Steel') {
        m = new THREE.MeshPhongMaterial({
          color: 0x3a3836, specular: 0x7c7a76, shininess: 68, side: THREE.FrontSide
        });
      } else if (nm === 'Mat_Tire_Rubber' || nm === 'Mat_Rubber_Grip') {
        m = new THREE.MeshPhongMaterial({
          color: 0x131418, specular: 0x242830, shininess: 18, side: THREE.FrontSide
        });
      } else if (nm === 'Mat_Seat_Quilted') {
        m = new THREE.MeshPhongMaterial({
          color: 0x18191f, specular: 0x3c404a, shininess: 32, side: THREE.FrontSide
        });
      } else if (nm === 'Mat_Fluid_Cup') {
        m = new THREE.MeshPhongMaterial({
          color: 0xe2dcc0, specular: 0xffffff, shininess: 90, side: THREE.FrontSide
        });
      } else if (nm === 'Mat_Dark_Cavity') {
        m = new THREE.MeshPhongMaterial({
          color: 0x09090c, specular: 0x1c1d22, shininess: 18, side: THREE.FrontSide
        });
      } else if (nm === 'Mat_Frame_Black' || nm === 'Mat_Engine_Black' || nm === 'Mat_Plastic_Black') {
        m = new THREE.MeshPhongMaterial({
          color: 0x16181e, specular: 0x505664, shininess: 56, side: THREE.FrontSide
        });
      } else {
        m = new THREE.MeshPhongMaterial({
          map: sm.map || null,
          color: sm.map ? 0xffffff : (sm.color ? sm.color.getHex() : 0xe87ab0),
          specular: 0xffd4eb,
          shininess: 80,
          side: THREE.FrontSide
        });
      }
      m.name = nm;
      m.userData = m.userData || { nc: false };
      markShared(m);
      matMap.set(sm, m);
      return m;
    };
    root.traverse(o => {
      if (!o.isMesh) return;
      markShared(o.geometry);
      o.material = Array.isArray(o.material) ? o.material.map(convertMat) : convertMat(o.material);
      const isGlass = !Array.isArray(o.material) && o.material.userData && o.material.userData.nc;
      o.castShadow = !isGlass;
      o.receiveShadow = true;
    });
    root.updateMatrixWorld(true);
    let bb = new THREE.Box3().setFromObject(root);
    let sz = bb.getSize(new THREE.Vector3());
    if (sz.x > sz.z * 1.15) {
      root.rotation.y = Math.PI / 2;
      root.updateMatrixWorld(true);
      bb = new THREE.Box3().setFromObject(root);
      sz = bb.getSize(new THREE.Vector3());
    }
    const refLen = sz.z > 0.01 ? sz.z : Math.max(sz.x, 0.01);
    const scaleFactor = targetLen / refLen;
    root.scale.multiplyScalar(scaleFactor);
    root.updateMatrixWorld(true);
    bb = new THREE.Box3().setFromObject(root);
    root.position.set(-(bb.min.x + bb.max.x) / 2, -bb.min.y, -(bb.min.z + bb.max.z) / 2);
    const w = new THREE.Group();
    w.add(root);
    const wf = root.getObjectByName('Wheel_Front');
    const wr = root.getObjectByName('Wheel_Rear');
    const gEntries = [];
    if (wf) gEntries.push({ spin: [wf], isFront: true, radius: 0.300 * scaleFactor });
    if (wr) gEntries.push({ spin: [wr], isFront: false, radius: 0.315 * scaleFactor });
    if (gEntries.length) rigWheelObjects(w, gEntries);
    optimizeGlbMeshes(w);
    gsxrStore.tpl = w;
    gsxrStore.list.forEach(useGsxr);
    gsxrStore.list.length = 0;
  }, undefined, e => console.warn('GSX-R Pink Moto GLB load error:', e));
}

/* Ducati Panigale V4 S (7ª gen 2025/2026 — estacionada dentro del doble garage de Casa de Anuel) */
export const DUCATI_MODEL_URL = 'assets/models/ducati_panigale_v4.glb';
export const ducatiStore = { tpl: null, list: [] };

export function useDucati(g) {
  if (!ducatiStore.tpl || g.userData.ducati) return;
  g.userData.ducati = 1;
  attachGlbDetail(g, ducatiStore.tpl.clone());
}

export function ducatiMoto() {
  const g = new THREE.Group();
  g.userData.vehicleType = 'moto';
  g.userData.isDucati = true;
  /* Fallback low-poly rojo Ducati mientras carga assets/models/ducati_panigale_v4.glb */
  bx(g, 0.46, 0.56, 1.98, 0xc80a15, 0, 0.70, 0.02, null, true);
  bx(g, 0.34, 0.22, 0.68, 0x16181c, 0, 0.88, 0.14, null, false);
  bx(g, 0.32, 0.16, 0.66, 0xc80a15, 0, 0.94, -0.62, null, false);
  bx(g, 0.66, 0.06, 0.08, 0x181a1e, 0, 0.96, 0.52, null, false);
  bx(g, 0.24, 0.12, 0.08, 0xffffff, 0, 0.74, 0.88, hl, false);
  wheel(g, 0, 0.74, 0.302);
  wheel(g, 0, -0.74, 0.320);
  wrapLowPoly(g);
  ducatiStore.tpl ? useDucati(g) : ducatiStore.list.push(g);
  return g;
}

export function applyDucatiModel(url, targetLen = 2.09) {
  if (!url || !THREE.GLTFLoader || ducatiStore.tpl) return;
  const loader = new THREE.GLTFLoader();
  loader.load(url, gl => {
    const root = gl.scene;
    const matMap = new Map();
    const convertMat = sm => {
      if (!sm) return M(0xc80a15);
      if (matMap.has(sm)) return matMap.get(sm);
      const nm = sm.name || '';
      if (sm.map) { sm.map.colorSpace = THREE.SRGBColorSpace; markShared(sm.map); }
      if (sm.emissiveMap) { sm.emissiveMap.colorSpace = THREE.SRGBColorSpace; markShared(sm.emissiveMap); }

      if (nm === 'Ducati_White_DRL') {
        const m = new THREE.MeshPhongMaterial({
          color: 0xffffff, emissive: 0xf4f9ff, emissiveIntensity: 1.65,
          specular: 0xffffff, shininess: 150, side: THREE.FrontSide
        });
        m.name = nm;
        markShared(m); matMap.set(sm, m); return m;
      }
      if (nm === 'Ducati_Red_LED_Tail') {
        const m = new THREE.MeshPhongMaterial({
          color: 0xff1824, emissive: 0xff141e, emissiveIntensity: 1.35,
          specular: 0xffffff, shininess: 140, side: THREE.FrontSide
        });
        m.name = nm;
        markShared(m); matMap.set(sm, m); return m;
      }
      if (nm === 'Mirror_Amber_Signal') {
        const m = new THREE.MeshPhongMaterial({
          color: 0xff9818, emissive: 0xff8810, emissiveIntensity: 0.95,
          specular: 0xffe0a0, shininess: 120, side: THREE.FrontSide
        });
        m.name = nm;
        markShared(m); matMap.set(sm, m); return m;
      }
      if (nm === 'Ducati_TFT_69') {
        const m = new THREE.MeshPhongMaterial({
          map: sm.map || null,
          color: 0xffffff,
          emissive: 0xffffff,
          emissiveMap: sm.map || null,
          emissiveIntensity: 0.95,
          specular: 0xd0e8ff,
          shininess: 120,
          side: THREE.FrontSide
        });
        m.name = nm;
        markShared(m); matMap.set(sm, m); return m;
      }
      if (nm === 'Smoked_Windscreen') {
        const m = new THREE.MeshPhongMaterial({
          color: 0x10141c, specular: 0xffffff, shininess: 155,
          transparent: true, opacity: 0.50, depthWrite: false, side: THREE.DoubleSide
        });
        m.name = nm;
        m.userData = { nc: true };
        markShared(m); matMap.set(sm, m); return m;
      }

      let m;
      if (nm === 'Ducati_Livery_Red_L' || nm === 'Ducati_Livery_Red_R') {
        m = new THREE.MeshPhongMaterial({
          map: sm.map || null,
          color: sm.map ? 0xffffff : 0xc80a15,
          specular: 0xffc6ca,
          shininess: 138,
          side: THREE.DoubleSide
        });
      } else if (nm === 'Ducati_Rosso_Corsa' || nm === 'Ducati_Rim_Stripe_Red') {
        m = new THREE.MeshPhongMaterial({
          color: nm === 'Ducati_Rim_Stripe_Red' ? 0xf21422 : 0xc80a15,
          specular: 0xffc6ca, shininess: 140, side: THREE.DoubleSide
        });
      } else if (nm === 'Ducati_Carbon_Fiber') {
        if (sm.map) { sm.map.wrapS = sm.map.wrapT = THREE.RepeatWrapping; }
        m = new THREE.MeshPhongMaterial({
          map: sm.map || null,
          color: sm.map ? 0xffffff : 0x202228,
          specular: 0x707888, shininess: 92, side: THREE.DoubleSide
        });
      } else if (nm === 'Ohlins_Anodized_Gold' || nm === 'Ohlins_TiN_Stanchion') {
        m = new THREE.MeshPhongMaterial({
          color: nm === 'Ohlins_TiN_Stanchion' ? 0xe5bc3c : 0xd8a224,
          specular: 0xfff2a8, shininess: 148, side: THREE.FrontSide
        });
      } else if (nm === 'Ohlins_Spring_Yellow') {
        m = new THREE.MeshPhongMaterial({
          color: 0xf4c800, specular: 0xfff4a8, shininess: 105, side: THREE.FrontSide
        });
      } else if (nm === 'Ducati_Cast_Aluminum' || nm === 'CNC_Billet_Silver' || nm === 'Brake_Rotor_Steel') {
        m = new THREE.MeshPhongMaterial({
          color: nm === 'CNC_Billet_Silver' ? 0xd0d6de : 0xb0b8c2,
          specular: 0xffffff, shininess: 128, side: THREE.FrontSide
        });
      } else if (nm === 'Mirror_Chrome') {
        m = new THREE.MeshPhongMaterial({
          color: 0xeef4fa, specular: 0xffffff, shininess: 160, side: THREE.FrontSide
        });
      } else if (nm === 'Desmo_Magnesium_Bronze' || nm === 'Titanium_Exhaust') {
        m = new THREE.MeshPhongMaterial({
          color: nm === 'Titanium_Exhaust' ? 0xb4a694 : 0x6c5e4e,
          specular: 0xffe8cc, shininess: 118, side: THREE.FrontSide
        });
      } else if (nm === 'Brembo_Hypure_Titanium') {
        m = new THREE.MeshPhongMaterial({
          color: 0x727882, specular: 0xe6ecf4, shininess: 115, side: THREE.FrontSide
        });
      } else if (nm === 'Pirelli_Supercorsa_Tire' || nm === 'Handlebar_Grip_Rubber' || nm === 'Alcantara_Race_Seat') {
        m = new THREE.MeshPhongMaterial({
          color: 0x131418, specular: 0x262a32, shininess: 20, side: THREE.FrontSide
        });
      } else if (nm === 'Dark_Intake_Cavity') {
        m = new THREE.MeshPhongMaterial({
          color: 0x090a0d, specular: 0x1c1e24, shininess: 22, side: THREE.FrontSide
        });
      } else if (nm === 'Forged_Rim_Black' || nm === 'Ducati_Frame_Anthracite' || nm === 'Desmo_Engine_Black' || nm === 'Satin_Black_Plastic' || nm === 'Brake_Carrier_Black') {
        m = new THREE.MeshPhongMaterial({
          color: nm === 'Ducati_Frame_Anthracite' ? 0x282c34 : 0x17191f,
          specular: 0x58606e, shininess: 68, side: THREE.FrontSide
        });
      } else {
        m = new THREE.MeshPhongMaterial({
          map: sm.map || null,
          color: sm.map ? 0xffffff : (sm.color ? sm.color.getHex() : 0xc80a15),
          specular: 0xffd0d4, shininess: 90, side: THREE.FrontSide
        });
      }
      m.name = nm;
      m.userData = m.userData || { nc: false };
      markShared(m);
      matMap.set(sm, m);
      return m;
    };
    root.traverse(o => {
      if (!o.isMesh) return;
      markShared(o.geometry);
      o.material = Array.isArray(o.material) ? o.material.map(convertMat) : convertMat(o.material);
      const isGlass = !Array.isArray(o.material) && o.material.userData && o.material.userData.nc;
      o.castShadow = !isGlass;
      o.receiveShadow = true;
    });
    root.updateMatrixWorld(true);
    let bb = new THREE.Box3().setFromObject(root);
    let sz = bb.getSize(new THREE.Vector3());
    if (sz.x > sz.z * 1.15) {
      root.rotation.y = Math.PI / 2;
      root.updateMatrixWorld(true);
      bb = new THREE.Box3().setFromObject(root);
      sz = bb.getSize(new THREE.Vector3());
    }
    const refLen = sz.z > 0.01 ? sz.z : Math.max(sz.x, 0.01);
    const scaleFactor = targetLen / refLen;
    root.scale.multiplyScalar(scaleFactor);
    root.updateMatrixWorld(true);
    bb = new THREE.Box3().setFromObject(root);
    root.position.set(-(bb.min.x + bb.max.x) / 2, -bb.min.y, -(bb.min.z + bb.max.z) / 2);
    const w = new THREE.Group();
    w.add(root);
    const wf = root.getObjectByName('Wheel_F');
    const wr = root.getObjectByName('Wheel_R');
    const gEntries = [];
    if (wf) gEntries.push({ spin: [wf], isFront: true, radius: 0.302 * scaleFactor });
    if (wr) gEntries.push({ spin: [wr], isFront: false, radius: 0.320 * scaleFactor });
    if (gEntries.length) rigWheelObjects(w, gEntries);
    optimizeGlbMeshes(w);
    ducatiStore.tpl = w;
    ducatiStore.list.forEach(useDucati);
    ducatiStore.list.length = 0;
  }, undefined, e => console.warn('Ducati Panigale V4 S GLB load error:', e));
}

export const vespa = { tpl: null, list: [] };

/* Supermoto 450 Negro Mate (Hinson, estacionada en P1 del Vice Parking) */
export const SUPERMOTO_MODEL_URL = 'assets/models/supermoto_450.glb';
export const supermotoStore = { tpl: null, list: [] };

export function useSupermoto(g) {
  if (!supermotoStore.tpl || g.userData.supermoto) return;
  g.userData.supermoto = 1;
  attachGlbDetail(g, supermotoStore.tpl.clone());
}

export function supermotoMoto() {
  const g = new THREE.Group();
  g.userData.vehicleType = 'moto';
  g.userData.isSupermoto = true;
  /* Fallback low-poly mientras carga assets/models/supermoto_450.glb */
  bx(g, 0.36, 0.52, 1.88, 0x16171a, 0, 0.68, 0.0, null, true);
  bx(g, 0.24, 0.14, 0.72, 0x121316, 0, 0.86, -0.05, null, false);
  bx(g, 0.84, 0.06, 0.08, 0x141518, 0, 1.04, 0.34, null, false);
  wheel(g, 0, 0.735, 0.310);
  wheel(g, 0, -0.735, 0.312);
  wrapLowPoly(g);
  supermotoStore.tpl ? useSupermoto(g) : supermotoStore.list.push(g);
  return g;
}

export function applySupermotoModel(url, targetLen = 2.09) {
  if (!url || !THREE.GLTFLoader || supermotoStore.tpl) return;
  const loader = new THREE.GLTFLoader();
  loader.load(url, gl => {
    const root = gl.scene;
    const matMap = new Map();
    const convertMat = sm => {
      if (!sm) return M(0x141518);
      if (matMap.has(sm)) return matMap.get(sm);
      const nm = sm.name || '';
      if (sm.map) { sm.map.colorSpace = THREE.SRGBColorSpace; markShared(sm.map); }
      let m;
      if (nm === 'SM_Plastic_Matte') {
        m = new THREE.MeshPhongMaterial({ color: 0x16171a, specular: 0x3b3e46, shininess: 48, side: THREE.DoubleSide });
      } else if (nm === 'SM_Plastic_Satin') {
        m = new THREE.MeshPhongMaterial({ color: 0x121316, specular: 0x525660, shininess: 76, side: THREE.DoubleSide });
      } else if (nm === 'SM_Tire_Rubber' || nm === 'SM_Seat_Gripper') {
        m = new THREE.MeshPhongMaterial({ color: 0x131416, specular: 0x24262b, shininess: 18, side: THREE.FrontSide });
      } else if (nm === 'SM_Fork_DLC') {
        m = new THREE.MeshPhongMaterial({ color: 0x1a1c20, specular: 0x9aa2b0, shininess: 140, side: THREE.FrontSide });
      } else if (nm === 'SM_Brake_Steel' || nm === 'SM_Chrome_Metal' || nm === 'SM_Bolt_Silver' || nm === 'SM_Hinson_Logo') {
        m = new THREE.MeshPhongMaterial({ color: nm === 'SM_Chrome_Metal' ? 0xd8dce2 : nm === 'SM_Hinson_Logo' ? 0xc2c6cc : 0xa6acb4, specular: 0xf4f6f8, shininess: 125, side: THREE.DoubleSide });
      } else if (nm === 'SM_Exhaust_Steel') {
        m = new THREE.MeshPhongMaterial({ color: 0x484642, specular: 0x8e8a82, shininess: 85, side: THREE.FrontSide });
      } else if (nm === 'SM_Engine_Cast' || nm === 'SM_Hinson_Cover') {
        m = new THREE.MeshPhongMaterial({ color: 0x23252a, specular: 0x5a5e68, shininess: 62, side: THREE.FrontSide });
      } else {
        m = new THREE.MeshPhongMaterial({ color: 0x15161a, specular: 0x4a4e58, shininess: 64, side: THREE.DoubleSide });
      }
      m.name = nm;
      markShared(m);
      matMap.set(sm, m);
      return m;
    };
    const frontWheelParts = [];
    const rearWheelParts = [];
    root.traverse(o => {
      if (!o.isMesh) return;
      markShared(o.geometry);
      o.material = Array.isArray(o.material) ? o.material.map(convertMat) : convertMat(o.material);
      o.castShadow = true;
      o.receiveShadow = true;
      if (/^SM_Front_(Tire|Rim|Hub|Spokes|Nipples|BrakeRotor)/.test(o.name)) {
        frontWheelParts.push(o);
      } else if (/^SM_Rear_(Tire|Rim|Hub|Spokes|Nipples|BrakeRotor|Sprocket)/.test(o.name)) {
        rearWheelParts.push(o);
      }
    });
    root.updateMatrixWorld(true);
    let bb = new THREE.Box3().setFromObject(root);
    let sz = bb.getSize(new THREE.Vector3());
    if (sz.x > sz.z * 1.15) {
      root.rotation.y = Math.PI / 2;
      root.updateMatrixWorld(true);
      bb = new THREE.Box3().setFromObject(root);
      sz = bb.getSize(new THREE.Vector3());
    }
    const refLen = sz.z > 0.01 ? sz.z : Math.max(sz.x, 0.01);
    const scaleFactor = targetLen / refLen;
    root.scale.multiplyScalar(scaleFactor);
    root.updateMatrixWorld(true);
    bb = new THREE.Box3().setFromObject(root);
    root.position.set(-(bb.min.x + bb.max.x) / 2, -bb.min.y, -(bb.min.z + bb.max.z) / 2);
    const w = new THREE.Group();
    w.add(root);
    const gEntries = [];
    if (frontWheelParts.length) gEntries.push({ spin: frontWheelParts, isFront: true, radius: 0.310 * scaleFactor });
    if (rearWheelParts.length) gEntries.push({ spin: rearWheelParts, isFront: false, radius: 0.312 * scaleFactor });
    if (gEntries.length) rigWheelObjects(w, gEntries);
    optimizeGlbMeshes(w);
    supermotoStore.tpl = w;
    supermotoStore.list.forEach(useSupermoto);
    supermotoStore.list.length = 0;
  }, undefined, e => console.warn('Supermoto 450 GLB load error:', e));
}

export function useBikeModel(store, key, g) {
  if (!store.tpl || g.userData[key]) return;
  g.userData[key] = 1;
  attachGlbDetail(g, store.tpl.clone());
}

export function useVespa(g) { useBikeModel(vespa, 'vespa', g); }

function vespaAdd(g) {
  vespa.tpl ? useVespa(g) : vespa.list.push(g);
  return g;
}

export function moto() {
  const g = new THREE.Group();
  bx(g, 0.35, 0.5, 1.7, pick([0xd32f2f, 0x1976d2, 0x222222, 0xff6f00]), 0, 0.75, 0, null, true);
  bx(g, 0.8, 0.08, 0.1, 0x222222, 0, 1.15, 0.6, null, false);
  bx(g, 0.4, 0.12, 0.7, 0x111111, 0, 1.05, -0.3, null, false);
  bx(g, 0.2, 0.2, 0.1, 0, 0, 0.95, 0.9, hl, false);
  wheel(g, 0, 0.8, 0.38);
  wheel(g, 0, -0.8, 0.38);
  wrapLowPoly(g);
  return vespaAdd(g);
}

export const pickup = { tpl: null, list: [], clips: null };

export function usePickup(g) {
  if (!pickup.tpl || g.userData.pickup) return;
  g.userData.pickup = 1;
  attachGlbDetail(g, pickup.tpl.clone(), 1.52, 1.8, pickup.clips);
}

function pickupAdd(g) {
  pickup.tpl ? usePickup(g) : pickup.list.push(g);
  return g;
}

export function truck() {
  const g = new THREE.Group();
  bx(g, 2.0, 0.9, 5.2, pick([0xc62828, 0x1565c0, 0xef6c00, 0x37474f]), 0, 0.75, 0, null, true);
  bx(g, 1.85, 0.75, 2.1, 0x223344, 0, 1.45, 0.4, GL, false);
  for (const s of [-1, 1]) {
    bx(g, 0.35, 0.25, 0.1, 0, s * 0.7, 0.85, 2.6, hl, false);
    wheel(g, s * 1.0, 1.6, 0.45);
    wheel(g, s * 1.0, -1.6, 0.45);
  }
  wrapLowPoly(g);
  return pickupAdd(g);
}

/* Ómnibus Cutcsa 561 (tipo 'bus' con modelo 3D GLB y fallback procedural low-poly) */
export const cutcsa = { tpl: null, list: [], clips: null };

export function useBus(g) {
  if (!cutcsa.tpl || g.userData.bus) return;
  g.userData.bus = 1;
  attachGlbDetail(g, cutcsa.tpl.clone(), 1.52, 1.8, cutcsa.clips);
  GameState.hooks?.onBusGlbAttached?.(g);
}

function busAdd(g) {
  cutcsa.tpl ? useBus(g) : cutcsa.list.push(g);
  return g;
}

export function bus() {
  const g = new THREE.Group();
  g.userData.vehicleType = 'bus';
  /* Carrocería blanca con franjas verde/rojo/azul Cutcsa y techo con A/C */
  bx(g, 2.18, 2.15, 10.1, 0xf2f4f7, 0, 1.45, 0, null, true);
  bx(g, 2.21, 0.28, 10.14, 0x1b8a3b, 0, 0.65, 0, null, false);
  bx(g, 2.21, 0.14, 10.14, 0xd32f2f, 0, 0.88, 0, null, false);
  bx(g, 2.21, 0.12, 10.14, 0x1565c0, 0, 1.04, 0, null, false);
  bx(g, 2.22, 0.85, 9.2, 0x182634, 0, 1.92, 0.05, GL, false);
  bx(g, 1.96, 0.92, 0.12, 0x182634, 0, 1.88, 5.02, GL, false);
  bx(g, 1.35, 0.24, 0.12, 0xffb300, 0, 2.48, 5.04, null, false);
  bx(g, 1.4, 0.26, 2.4, 0xdce2e8, 0, 2.66, -0.3, null, false);
  for (const s of [-1, 1]) {
    bx(g, 0.34, 0.22, 0.1, 0, s * 0.72, 0.68, 5.06, hl, false);
    bx(g, 0.34, 0.24, 0.1, 0, s * 0.72, 0.75, -5.06, tailMat, false);
    wheel(g, s * 0.94, 2.85, 0.44);
    wheel(g, s * 0.94, -2.35, 0.44);
  }
  wrapLowPoly(g);
  return busAdd(g);
}

export const HONDA_ACTY_MODEL_URL = 'assets/models/honda_acty.glb';

/* ---------- 8 Vehículos Off-Road (Autos, Camionetas, Quads y Motos — Paddock Circuito Off-Road Casabó) ---------- */
export const PORSCHE_DAKAR_MODEL_URL = 'assets/models/porsche_911_dakar.glb';
export const BUGGY_BAJA_MODEL_URL = 'assets/models/buggy_baja.glb';
export const FORD_RAPTOR_MODEL_URL = 'assets/models/ford_f150_raptor.glb';
export const TOYOTA_HILUX_MODEL_URL = 'assets/models/toyota_hilux_dakar.glb';
export const YAMAHA_RAPTOR_MODEL_URL = 'assets/models/yamaha_raptor_700.glb';
export const CANAM_OUTLANDER_MODEL_URL = 'assets/models/canam_outlander_1000.glb';
export const KTM_450_MODEL_URL = 'assets/models/ktm_450_sxf.glb';
export const HONDA_CRF450_MODEL_URL = 'assets/models/honda_crf450_rally.glb';

function applyOffroadGlbModel(key, url, targetLength, isTwoWheel = false) {
  if (!url || !THREE.GLTFLoader || getVehGlbStore(key).tpl) return;
  const loader = new THREE.GLTFLoader();
  loader.load(url, gl => {
    const root = gl.scene;
    const matMap = new Map();
    const convertMat = sm => {
      if (!sm) return M(0x3a4048);
      if (matMap.has(sm)) return matMap.get(sm);
      const nm = sm.name || '';
      const nml = nm.toLowerCase();
      if (sm.map) { sm.map.colorSpace = THREE.SRGBColorSpace; markShared(sm.map); }
      if (sm.emissiveMap) { sm.emissiveMap.colorSpace = THREE.SRGBColorSpace; markShared(sm.emissiveMap); }

      const em = sm.emissive;
      const emSum = em ? (em.r + em.g + em.b) : 0;
      const isGlass = !!sm.transparent || (sm.opacity != null && sm.opacity < 0.96) ||
        /glass|window|windscreen/.test(nml);
      const isTailEm = emSum > 0.05 && (/tail|led_red|emissivered/.test(nml) || (em.r > 0.4 && em.g < 0.25 && em.b < 0.25));
      const isHeadEm = emSum > 0.05 && !isTailEm &&
        (/headlight|lightbar|led_white|emissivewhite|rally_warm/.test(nml));
      const isOtherEm = emSum > 0.05 && !isTailEm && !isHeadEm;

      let m;
      if (isHeadEm) {
        m = new THREE.MeshPhongMaterial({
          color: sm.color ? sm.color.getHex() : 0xf6f8ff,
          emissive: em.getHex(),
          emissiveIntensity: 0.0,
          specular: 0xffffff,
          shininess: 125,
          side: THREE.FrontSide
        });
        m.name = nm;
        m.userData = { nc: false };
        markShared(m);
        _nightFrontMats.push(m);
        matMap.set(sm, m);
        return m;
      }
      if (isTailEm) {
        m = new THREE.MeshPhongMaterial({
          color: sm.color ? sm.color.getHex() : 0xc81014,
          emissive: em.getHex(),
          emissiveIntensity: 0.0,
          specular: 0xff7070,
          shininess: 110,
          side: THREE.FrontSide
        });
        m.name = nm;
        m.userData = { nc: false };
        markShared(m);
        _nightBackMats.push(m);
        matMap.set(sm, m);
        return m;
      }
      if (isGlass) {
        const isClearScreen = /windscreen/.test(nml);
        m = new THREE.MeshPhongMaterial({
          color: isClearScreen ? 0xd0e4f4 : 0x0a131c,
          specular: isClearScreen ? 0xffffff : 0x8eb8d8,
          shininess: 125,
          transparent: true,
          opacity: isClearScreen ? 0.34 : 0.46,
          depthWrite: false,
          side: THREE.DoubleSide
        });
        m.name = nm;
        m.userData = { nc: true };
        markShared(m);
        matMap.set(sm, m);
        return m;
      }
      if (isOtherEm) {
        const isLcd = /dash|gauge|lcd|gps|ico/.test(nml);
        m = new THREE.MeshPhongMaterial({
          map: sm.map || null,
          color: sm.color ? sm.color.getHex() : em.getHex(),
          emissive: em.getHex(),
          emissiveIntensity: isLcd ? 0.85 : 0.65,
          specular: 0xffe4b0,
          shininess: 95,
          side: THREE.FrontSide
        });
        m.name = nm;
        m.userData = { nc: false };
        markShared(m);
        matMap.set(sm, m);
        return m;
      }

      const rough = sm.roughness != null ? sm.roughness : 0.55;
      const metal = sm.metalness != null ? sm.metalness : 0.1;
      const isRubber = /tire|rubber|seat|grip|webbing|fabric|vinyl/.test(nml);
      const isChrome = /chrome|polished|stanchion/.test(nml);
      const shininess = isRubber ? 16 : isChrome ? 145 : Math.round(18 + (1 - Math.min(1, rough)) * 95 + metal * 25);
      const specVal = isRubber ? 0x22262c : isChrome ? 0xffffff : metal > 0.55 ? 0xc8d2de : rough > 0.62 ? 0x383d46 : 0x6c7482;
      const colHex = sm.map ? 0xffffff : (sm.color ? sm.color.getHex() : 0x3a4048);

      m = new THREE.MeshPhongMaterial({
        map: sm.map || null,
        color: colHex,
        specular: specVal,
        shininess,
        side: isTwoWheel ? THREE.DoubleSide : THREE.FrontSide
      });
      m.name = nm;
      m.userData = { nc: false };
      markShared(m);
      matMap.set(sm, m);
      return m;
    };

    root.traverse(o => {
      if (!o.isMesh) return;
      markShared(o.geometry);
      o.material = Array.isArray(o.material) ? o.material.map(convertMat) : convertMat(o.material);
      const isGlass = !Array.isArray(o.material) && o.material.userData && o.material.userData.nc;
      o.castShadow = !isGlass;
      o.receiveShadow = true;
    });

    root.updateMatrixWorld(true);
    let bb = new THREE.Box3().setFromObject(root);
    const sz = bb.getSize(new THREE.Vector3());
    const refLen = sz.z > 0.01 ? sz.z : Math.max(sz.x, 0.01);
    root.scale.multiplyScalar(targetLength / refLen);
    root.updateMatrixWorld(true);
    bb = new THREE.Box3().setFromObject(root);
    root.position.set(-(bb.min.x + bb.max.x) / 2, -bb.min.y, -(bb.min.z + bb.max.z) / 2);

    const w = new THREE.Group();
    w.add(root);
    const wheelNames = isTwoWheel
      ? ['Wheel_F', 'Wheel_R']
      : ['Wheel_FL', 'Wheel_FR', 'Wheel_RL', 'Wheel_RR'];
    const entries = [];
    for (let i = 0; i < wheelNames.length; i++) {
      const wn = wheelNames[i];
      const obj = root.getObjectByName(wn);
      if (obj) {
        entries.push({
          spin: [obj],
          isFront: wn === 'Wheel_F' || wn === 'Wheel_FL' || wn === 'Wheel_FR'
        });
      }
    }
    if (entries.length) rigWheelObjects(w, entries);
    optimizeGlbMeshes(w);
    w._doorClips = gl.animations || [];
    setVehGlbTemplate(key, w, gl.animations || []);
  }, undefined, e => console.warn(key + ' GLB load error:', e));
}

export function porscheDakarCar() {
  const g = new THREE.Group();
  g.userData.vehicleType = 'porsche_911_dakar';
  bx(g, 1.88, 0.56, 4.52, 0x5c6b60, 0, 0.62, 0, null, true);
  bx(g, 1.54, 0.48, 2.02, 0x161b20, 0, 1.12, -0.18, evCabinGlass, false);
  bx(g, 1.38, 0.08, 1.45, 0x1e2226, 0, 1.40, -0.15, null, false);
  for (const s of [-1, 1]) {
    bx(g, 0.32, 0.16, 0.08, 0, s * 0.64, 0.72, 2.25, hl, false);
    bx(g, 0.36, 0.14, 0.08, 0, s * 0.64, 0.72, -2.25, tailMat, false);
    wheel(g, s * 0.92, 1.36, 0.39);
    wheel(g, s * 0.92, -1.36, 0.39);
  }
  return registerVehGlb('porsche_911_dakar', wrapLowPoly(g));
}
export function applyPorscheDakarModel(url = PORSCHE_DAKAR_MODEL_URL, targetLength = 4.57) {
  applyOffroadGlbModel('porsche_911_dakar', url, targetLength, false);
}

export function buggyBajaCar() {
  const g = new THREE.Group();
  g.userData.vehicleType = 'buggy_baja';
  bx(g, 1.66, 0.44, 3.88, 0xe85a1a, 0, 0.66, 0, null, true);
  bx(g, 1.44, 0.62, 1.75, 0x262a30, 0, 1.20, -0.12, null, false);
  bx(g, 1.10, 0.12, 0.10, 0, 0, 1.52, 0.62, hl, false);
  for (const s of [-1, 1]) {
    wheel(g, s * 0.98, 1.38, 0.46);
    wheel(g, s * 0.98, -1.36, 0.48);
  }
  return registerVehGlb('buggy_baja', wrapLowPoly(g));
}
export function applyBuggyBajaModel(url = BUGGY_BAJA_MODEL_URL, targetLength = 3.96) {
  applyOffroadGlbModel('buggy_baja', url, targetLength, false);
}

export function fordRaptorCar() {
  const g = new THREE.Group();
  g.userData.vehicleType = 'ford_f150_raptor';
  bx(g, 2.16, 0.78, 5.52, 0x525a64, 0, 0.86, 0, null, true);
  bx(g, 1.98, 0.72, 2.35, 0x16202c, 0, 1.58, 0.35, evCabinGlass, false);
  for (const s of [-1, 1]) {
    bx(g, 0.40, 0.24, 0.10, 0, s * 0.78, 0.96, 2.75, hl, false);
    bx(g, 0.34, 0.30, 0.10, 0, s * 0.82, 0.98, -2.75, tailMat, false);
    wheel(g, s * 1.04, 1.76, 0.48);
    wheel(g, s * 1.04, -1.68, 0.48);
  }
  return registerVehGlb('ford_f150_raptor', wrapLowPoly(g));
}
export function applyFordRaptorModel(url = FORD_RAPTOR_MODEL_URL, targetLength = 5.58) {
  applyOffroadGlbModel('ford_f150_raptor', url, targetLength, false);
}

export function toyotaHiluxCar() {
  const g = new THREE.Group();
  g.userData.vehicleType = 'toyota_hilux_dakar';
  bx(g, 2.04, 0.72, 5.22, 0xc81822, 0, 0.82, 0, null, true);
  bx(g, 1.84, 0.66, 2.15, 0x161c24, 0, 1.48, 0.22, evCabinGlass, false);
  for (const s of [-1, 1]) {
    bx(g, 0.36, 0.20, 0.10, 0, s * 0.72, 0.92, 2.60, hl, false);
    bx(g, 0.32, 0.26, 0.10, 0, s * 0.76, 0.92, -2.60, tailMat, false);
    wheel(g, s * 0.98, 1.62, 0.46);
    wheel(g, s * 0.98, -1.58, 0.46);
  }
  return registerVehGlb('toyota_hilux_dakar', wrapLowPoly(g));
}
export function applyToyotaHiluxModel(url = TOYOTA_HILUX_MODEL_URL, targetLength = 5.29) {
  applyOffroadGlbModel('toyota_hilux_dakar', url, targetLength, false);
}

export function yamahaRaptorQuad() {
  const g = new THREE.Group();
  g.userData.vehicleType = 'yamaha_raptor_700';
  g.userData.isQuad = true;
  bx(g, 0.88, 0.42, 1.78, 0x1852b8, 0, 0.56, 0, null, true);
  bx(g, 0.36, 0.16, 0.68, 0x16181c, 0, 0.80, -0.14, null, false);
  bx(g, 0.78, 0.06, 0.08, 0x1e2228, 0, 1.04, 0.36, null, false);
  bx(g, 0.36, 0.12, 0.08, 0, 0, 0.74, 0.88, hl, false);
  for (const s of [-1, 1]) {
    wheel(g, s * 0.52, 0.62, 0.29);
    wheel(g, s * 0.54, -0.62, 0.28);
  }
  return registerVehGlb('yamaha_raptor_700', wrapLowPoly(g));
}
export function applyYamahaRaptorModel(url = YAMAHA_RAPTOR_MODEL_URL, targetLength = 1.89) {
  applyOffroadGlbModel('yamaha_raptor_700', url, targetLength, false);
}

export function canamOutlanderQuad() {
  const g = new THREE.Group();
  g.userData.vehicleType = 'canam_outlander_1000';
  g.userData.isQuad = true;
  bx(g, 1.08, 0.48, 2.10, 0xebb614, 0, 0.60, 0, null, true);
  bx(g, 0.42, 0.18, 0.76, 0x16181c, 0, 0.86, -0.18, null, false);
  bx(g, 0.82, 0.06, 0.08, 0x1e2228, 0, 1.12, 0.34, null, false);
  bx(g, 0.52, 0.14, 0.08, 0, 0, 0.80, 1.04, hl, false);
  for (const s of [-1, 1]) {
    wheel(g, s * 0.58, 0.72, 0.33);
    wheel(g, s * 0.58, -0.72, 0.33);
  }
  return registerVehGlb('canam_outlander_1000', wrapLowPoly(g));
}
export function applyCanamOutlanderModel(url = CANAM_OUTLANDER_MODEL_URL, targetLength = 2.20) {
  applyOffroadGlbModel('canam_outlander_1000', url, targetLength, false);
}

export function ktm450Moto() {
  const g = new THREE.Group();
  g.userData.vehicleType = 'moto';
  g.userData.isKtm450 = true;
  bx(g, 0.34, 0.52, 1.92, 0xf26410, 0, 0.74, 0, null, true);
  bx(g, 0.22, 0.14, 0.72, 0x141518, 0, 0.94, -0.10, null, false);
  bx(g, 0.82, 0.06, 0.08, 0x181a1e, 0, 1.16, 0.36, null, false);
  bx(g, 0.18, 0.14, 0.08, 0, 0, 0.96, 0.74, hl, false);
  wheel(g, 0, 0.74, 0.36);
  wheel(g, 0, -0.74, 0.34);
  return registerVehGlb('ktm_450_sxf', wrapLowPoly(g));
}
export function applyKtm450Model(url = KTM_450_MODEL_URL, targetLength = 2.18) {
  applyOffroadGlbModel('ktm_450_sxf', url, targetLength, true);
}

export function hondaCrf450Moto() {
  const g = new THREE.Group();
  g.userData.vehicleType = 'moto';
  g.userData.isCrf450 = true;
  bx(g, 0.38, 0.58, 1.98, 0xd81c22, 0, 0.76, 0, null, true);
  bx(g, 0.24, 0.14, 0.74, 0xb8181e, 0, 0.94, -0.14, null, false);
  bx(g, 0.82, 0.06, 0.08, 0x181a1e, 0, 1.16, 0.34, null, false);
  bx(g, 0.22, 0.22, 0.08, 0, 0, 1.02, 0.82, hl, false);
  wheel(g, 0, 0.76, 0.36);
  wheel(g, 0, -0.76, 0.34);
  return registerVehGlb('honda_crf450_rally', wrapLowPoly(g));
}
export function applyHondaCrf450Model(url = HONDA_CRF450_MODEL_URL, targetLength = 2.22) {
  applyOffroadGlbModel('honda_crf450_rally', url, targetLength, true);
}
export const HONDA_ACTY_SPEC = {
  targetLength: 3.340,
  driverSide: 'right',
  doorSideKey: 'fr',
  /* Coordenadas exactas del GLB en Three.js (+Z frente, +Y arriba, +X izquierda, -X derecha RHD) */
  seatLocalX: -0.330,
  seatLocalY: 0.894,
  seatLocalZ: 0.780,
  doorLocalX: -1.18,
  doorLocalZ: 0.88,
  driverScale: 0.96,
  outwardAngle: 1.117,
  headlight: { single: false, frontZ: 1.66, headX: 0.56, headY: 0.66, xenon: false }
};
export const hondaActy = { tpl: null, list: [], clips: null };

export function useHondaActy(g) {
  if (!hondaActy.tpl || g.userData.hondaActy) return;
  g.userData.hondaActy = 1;
  wrapLowPoly(g);
  attachGlbDetail(g, hondaActy.tpl.clone(), 1.52, 1.8, hondaActy.clips);
  if (typeof g._onDoorRigAttached === 'function') g._onDoorRigAttached();
}

export function hondaActyCar() {
  const g = new THREE.Group();
  g.userData.vehicleType = 'honda_acty';
  /* Fallback low-poly: Honda Acty kei truck negro brillante con llantas BBS doradas, cabina vidriada y caja trasera */
  const blackPaint = new THREE.MeshPhongMaterial({ color: 0x090a0d, specular: 0x8e98aa, shininess: 120 });
  const goldRim = new THREE.MeshPhongMaterial({ color: 0xd8a82e, specular: 0xfff0a8, shininess: 135 });
  const glassMat = new THREE.MeshPhongMaterial({
    color: 0x0d1a26, specular: 0x8fb8d8, shininess: 125,
    transparent: true, opacity: 0.44, depthWrite: false, side: THREE.DoubleSide
  });
  glassMat.userData = { nc: true };
  const bedMat = M(0x16181c);
  /* Chasis y caja trasera plana */
  bx(g, 1.40, 0.24, 3.32, 0x111316, 0, 0.34, 0, null, false);
  bx(g, 1.38, 0.14, 1.98, 0x090a0d, 0, 0.52, -0.64, blackPaint, true);
  bx(g, 1.32, 0.08, 1.90, 0x16181c, 0, 0.60, -0.64, bedMat, false);
  /* Barandas bajas de la caja */
  bx(g, 0.06, 0.34, 1.98, 0x090a0d, -0.67, 0.74, -0.64, blackPaint, true);
  bx(g, 0.06, 0.34, 1.98, 0x090a0d, 0.67, 0.74, -0.64, blackPaint, true);
  bx(g, 1.38, 0.34, 0.06, 0x090a0d, 0, 0.74, -1.61, blackPaint, true);
  /* Cabina delantera (kei truck cab-over) */
  bx(g, 1.38, 0.60, 1.24, 0x090a0d, 0, 0.74, 1.00, blackPaint, true);
  bx(g, 1.34, 0.12, 1.12, 0x090a0d, 0, 1.66, 0.90, blackPaint, true);
  /* Pilares finos + vidrios semi-transparentes para ver al conductor sentado adentro */
  bx(g, 1.30, 0.56, 0.06, 0x0d1a26, 0, 1.32, 1.54, glassMat, false);
  bx(g, 1.28, 0.48, 0.05, 0x0d1a26, 0, 1.32, 0.38, glassMat, false);
  for (const s of [-1, 1]) {
    bx(g, 0.08, 0.62, 0.08, 0x090a0d, s * 0.65, 1.32, 1.50, blackPaint, false);
    bx(g, 0.09, 0.64, 0.10, 0x090a0d, s * 0.65, 1.32, 0.40, blackPaint, false);
    /* Puertas laterales delanteras articuladas (pivote en bisagra delantera z=1.46) */
        bx(g, 0.06, 0.58, 1.02, 0x090a0d, s * 0.69, 0.76, 0.95, blackPaint, true);
    bx(g, 0.04, 0.48, 0.88, 0x0d1a26, s * 0.69, 1.28, 0.94, glassMat, false);
    bx(g, 0.07, 0.05, 0.14, 0xd8d8dc, s * 0.71, 0.94, 0.64, null, false);
  }
  /* Interior básico visible (asientos + tablero + volante RHD a la derecha -X) */
  bx(g, 1.24, 0.28, 0.34, 0x1a1c20, 0, 0.90, 1.38, null, false);
  bx(g, 0.40, 0.16, 0.42, 0x22242a, -0.36, 0.66, 0.76, null, false);
  bx(g, 0.40, 0.16, 0.42, 0x22242a, 0.36, 0.66, 0.76, null, false);
  bx(g, 0.40, 0.52, 0.10, 0x22242a, -0.36, 0.98, 0.56, null, false);
  bx(g, 0.40, 0.52, 0.10, 0x22242a, 0.36, 0.98, 0.56, null, false);
  const steer = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.02, 6, 14), M(0x16181c));
  steer.position.set(-0.36, 1.06, 1.18);
  steer.rotation.x = 0.52;
  g.add(steer);
  /* Faros delanteros y luces traseras */
  for (const s of [-1, 1]) {
    bx(g, 0.26, 0.14, 0.06, 0, s * 0.48, 0.64, 1.63, hl, false);
    bx(g, 0.24, 0.12, 0.06, 0, s * 0.48, 0.50, -1.64, tailMat, false);
    for (const wz of [1.02, -0.96]) {
      const ws = wheel(g, s * 0.64, wz, 0.28);
      /* Tono BBS dorado en llantas del fallback */
      ws.traverse(o => {
        if (!o.isMesh || !o.scale) return;
        const isRim = o.scale.y > 0.20 && o.scale.x < 0.22;
        const isSpoke = o.scale.x > 0.30 && o.scale.z < 0.10;
        if (isRim || isSpoke) o.material = goldRim;
      });
    }
  }
  wrapLowPoly(g);
  hondaActy.tpl ? useHondaActy(g) : hondaActy.list.push(g);
  return g;
}

export const bmx = { tpl: null, list: [] };

export function bike() {
  const g = new THREE.Group();
  wheel(g, 0, 0.75, 0.35);
  wheel(g, 0, -0.75, 0.35);
  bx(g, 0.06, 0.06, 1.3, 0x1565c0, 0, 0.65, 0, null, false);
  bx(g, 0.05, 0.5, 0.05, 0x1565c0, 0, 0.7, 0.55, null, false);
  bx(g, 0.5, 0.05, 0.05, 0x222222, 0, 1, 0.6, null, false);
  bx(g, 0.1, 0.05, 0.3, 0x222222, 0, 0.98, -0.35, null, false);
  g.rotation.order = 'YXZ';
  WORLD_ROOT.add(g);
  wrapLowPoly(g);
  if (g._lowPoly) g._lowPoly.scale.setScalar(0.6);
  bmx.tpl ? useBikeModel(bmx, 'bmx', g) : bmx.list.push(g);
  return g;
}

export const CITROEN_POLICIA_MODEL_URL = 'assets/models/citroen_policia.glb';
export const citroenPolicia = { tpl: null, list: [], clips: null };

export const GUARDIA_REPUBLICANA_MODEL_URL = 'assets/models/guardia_republicana_camioneta.glb';
export const guardiaRepublicana = { tpl: null, list: [], clips: null };

export function setPatrolSiren(g, on, phase = 0) {
  if (!g) return;
  const key = on ? (phase ? 2 : 1) : 0;
  if (g._sirenState === key) return;
  g._sirenState = key;

  const isGuardia = !!(g.userData && g.userData.guardiaRepublicana);

  /* Low-poly fallback roof lights */
  if (on) {
    if (isGuardia) {
      if (g.l1) g.l1.color.setHex(phase ? 0xff2a32 : 0x480c10);
      if (g.l2) g.l2.color.setHex(phase ? 0x0c2458 : 0x3898ff);
    } else {
      if (g.l1) g.l1.color.setHex(phase ? 0x3898ff : 0x0c2458);
      if (g.l2) g.l2.color.setHex(phase ? 0x0c2458 : 0x3898ff);
    }
  } else {
    if (g.l1) g.l1.color.setHex(isGuardia ? 0x6a1016 : 0x102860);
    if (g.l2) g.l2.color.setHex(0x102860);
  }

  /* High-detail LED lightbar domes (alternating strobe: red/blue for Guardia, blue/blue for Citroën) */
  if (g._balizaL) {
    if (isGuardia) {
      if (on) {
        g._balizaL.color.setHex(phase ? 0xff3b42 : 0x5c0e14);
        g._balizaL.emissive.setHex(phase ? 0xff1e26 : 0x260608);
        g._balizaL.emissiveIntensity = phase ? 2.2 : 0.14;
      } else {
        g._balizaL.color.setHex(0xd81822);
        g._balizaL.emissive.setHex(0x52080c);
        g._balizaL.emissiveIntensity = 0.14;
      }
    } else {
      if (on) {
        g._balizaL.color.setHex(phase ? 0x4ca8ff : 0x0e2a66);
        g._balizaL.emissive.setHex(phase ? 0x1e84ff : 0x071436);
        g._balizaL.emissiveIntensity = phase ? 2.1 : 0.14;
      } else {
        g._balizaL.color.setHex(0x1558e8);
        g._balizaL.emissive.setHex(0x0a2c78);
        g._balizaL.emissiveIntensity = 0.14;
      }
    }
  }
  if (g._balizaR) {
    if (on) {
      g._balizaR.color.setHex(phase ? 0x0e2a66 : 0x4ca8ff);
      g._balizaR.emissive.setHex(phase ? 0x071436 : 0x1e84ff);
      g._balizaR.emissiveIntensity = phase ? 0.14 : 2.1;
    } else {
      g._balizaR.color.setHex(isGuardia ? 0x1258e8 : 0x1558e8);
      g._balizaR.emissive.setHex(0x0a2c78);
      g._balizaR.emissiveIntensity = 0.14;
    }
  }
}

export function useCitroenPolicia(g) {
  if (!citroenPolicia.tpl || g.userData.citroenPolicia) return;
  g.userData.citroenPolicia = 1;
  wrapLowPoly(g);
  const inst = citroenPolicia.tpl.clone();
  g._balizaL = null;
  g._balizaR = null;
  inst.traverse(o => {
    if (!o.isMesh || !o.material) return;
    const nm = o.material.name || '';
    if (nm === 'Mat_Baliza_Blue_L') {
      const m = o.material.clone();
      g._balizaL = m;
      o.material = m;
    } else if (nm === 'Mat_Baliza_Blue_R') {
      const m = o.material.clone();
      g._balizaR = m;
      o.material = m;
    }
  });
  attachGlbDetail(g, inst, 1.52, 1.8, citroenPolicia.clips);
  g._sirenState = -1;
  setPatrolSiren(g, false, 0);
}

export function applyCitroenPoliciaModel(url = CITROEN_POLICIA_MODEL_URL, targetLength = 4.43) {
  if (!url || !THREE.GLTFLoader || citroenPolicia.tpl) return;
  const loader = new THREE.GLTFLoader();
  loader.load(url, gl => {
    const root = gl.scene;
    const matMap = new Map();
    const convertMat = sm => {
      if (!sm) return M(0x3a4048);
      if (matMap.has(sm)) return matMap.get(sm);
      const nm = sm.name || '';
      if (sm.map) { sm.map.colorSpace = THREE.SRGBColorSpace; markShared(sm.map); }
      if (sm.emissiveMap) { sm.emissiveMap.colorSpace = THREE.SRGBColorSpace; markShared(sm.emissiveMap); }

      let m;
      if (nm === 'Mat_Headlight_LED') {
        m = new THREE.MeshPhongMaterial({
          color: 0xf6f8ff, emissive: 0xfff3d4, emissiveIntensity: 0.0,
          specular: 0xffffff, shininess: 125, side: THREE.FrontSide
        });
        m.name = nm;
        m.userData = { nc: false };
        markShared(m);
        _nightFrontMats.push(m);
        matMap.set(sm, m);
        return m;
      }
      if (nm === 'Mat_Taillight_Red') {
        m = new THREE.MeshPhongMaterial({
          color: 0xb01218, emissive: 0xe61418, emissiveIntensity: 0.0,
          specular: 0xff7070, shininess: 112, side: THREE.FrontSide
        });
        m.name = nm;
        m.userData = { nc: false };
        markShared(m);
        _nightBackMats.push(m);
        matMap.set(sm, m);
        return m;
      }
      if (nm === 'Mat_Baliza_Blue_L' || nm === 'Mat_Baliza_Blue_R') {
        m = new THREE.MeshPhongMaterial({
          color: 0x1558e8, emissive: 0x0a2c78, emissiveIntensity: 0.14,
          specular: 0xaed4ff, shininess: 130, side: THREE.FrontSide
        });
        m.name = nm;
        m.userData = { nc: false };
        markShared(m);
        matMap.set(sm, m);
        return m;
      }
      if (nm === 'Mat_TintedGlass') {
        m = new THREE.MeshPhongMaterial({
          color: 0x121e28, specular: 0x90b8d8, shininess: 128,
          transparent: true, opacity: 0.50, depthWrite: false, side: THREE.DoubleSide
        });
        m.name = nm;
        m.userData = { nc: true };
        markShared(m);
        matMap.set(sm, m);
        return m;
      }
      if (nm === 'Mat_Headlight_Glass') {
        m = new THREE.MeshPhongMaterial({
          color: 0xd8e8f6, specular: 0xffffff, shininess: 135,
          transparent: true, opacity: 0.24, depthWrite: false, side: THREE.DoubleSide
        });
        m.name = nm;
        m.userData = { nc: true };
        markShared(m);
        matMap.set(sm, m);
        return m;
      }
      if (nm === 'Mat_Body_Police') {
        m = new THREE.MeshPhongMaterial({
          map: sm.map || null, color: 0xffffff,
          specular: 0x808a96, shininess: 96, side: THREE.FrontSide
        });
      } else if (nm === 'Mat_Chrome') {
        m = new THREE.MeshPhongMaterial({
          color: 0xdce2e8, specular: 0xffffff, shininess: 145, side: THREE.FrontSide
        });
      } else if (nm === 'Mat_RimSilver') {
        m = new THREE.MeshPhongMaterial({
          color: 0xbcc3cb, specular: 0xdfe6ee, shininess: 98, side: THREE.FrontSide
        });
      } else if (nm === 'Mat_Steel') {
        m = new THREE.MeshPhongMaterial({
          color: 0x8a929a, specular: 0xd0d8e0, shininess: 90, side: THREE.FrontSide
        });
      } else if (nm === 'Mat_GlossBlack' || nm === 'Mat_Baliza_Center') {
        m = new THREE.MeshPhongMaterial({
          color: nm === 'Mat_GlossBlack' ? 0x101216 : 0x2c3848,
          specular: 0x626c7a, shininess: 112, side: THREE.FrontSide
        });
      } else if (nm === 'Mat_SecurityPanel') {
        m = new THREE.MeshPhongMaterial({
          color: 0x9bb0b4, specular: 0x708084, shininess: 56, side: THREE.FrontSide
        });
      } else if (nm === 'Mat_TireRubber' || nm === 'Mat_DarkRecess' || nm === 'Mat_InteriorCharcoal') {
        const col = nm === 'Mat_InteriorCharcoal' ? 0x24282e : nm === 'Mat_TireRubber' ? 0x1a1b1e : 0x0e1013;
        m = new THREE.MeshPhongMaterial({
          color: col, specular: 0x20242a, shininess: 14, side: THREE.FrontSide
        });
      } else {
        m = new THREE.MeshPhongMaterial({
          map: sm.map || null,
          color: sm.map ? 0xffffff : (sm.color ? sm.color.getHex() : 0x22262c),
          specular: 0x48505a, shininess: 48, side: THREE.FrontSide
        });
      }
      m.name = nm;
      m.userData = { nc: false };
      markShared(m);
      matMap.set(sm, m);
      return m;
    };

    root.traverse(o => {
      if (!o.isMesh) return;
      markShared(o.geometry);
      o.material = Array.isArray(o.material) ? o.material.map(convertMat) : convertMat(o.material);
      const isGlass = !Array.isArray(o.material) && o.material.userData && o.material.userData.nc;
      o.castShadow = !isGlass;
      o.receiveShadow = true;
    });

    /* Mantener los domos izquierdo/derecho de la baliza sin fusionar para poder alternarlos */
    for (const sName of ['Siren_Left', 'Siren_Right']) {
      const sObj = root.getObjectByName(sName);
      if (sObj) sObj.userData.keepSeparate = true;
    }

    root.updateMatrixWorld(true);
    let bb = new THREE.Box3().setFromObject(root);
    const sz = bb.getSize(new THREE.Vector3());
    const refLen = sz.z > 0.01 ? sz.z : Math.max(sz.x, 0.01);
    root.scale.multiplyScalar(targetLength / refLen);
    root.updateMatrixWorld(true);
    bb = new THREE.Box3().setFromObject(root);
    root.position.set(-(bb.min.x + bb.max.x) / 2, -bb.min.y, -(bb.min.z + bb.max.z) / 2);

    const w = new THREE.Group();
    w.add(root);
    const entries = [];
    for (const wn of ['Wheel_FL', 'Wheel_FR', 'Wheel_RL', 'Wheel_RR']) {
      const obj = root.getObjectByName(wn);
      if (obj) {
        entries.push({
          spin: [obj],
          isFront: wn === 'Wheel_FL' || wn === 'Wheel_FR'
        });
      }
    }
    if (entries.length) rigWheelObjects(w, entries);
    optimizeGlbMeshes(w);
    citroenPolicia.clips = gl.animations || [];
    citroenPolicia.tpl = w;
    citroenPolicia.list.forEach(useCitroenPolicia);
    citroenPolicia.list.length = 0;
  }, undefined, e => console.warn('Citroen Policia GLB load error:', e));
}

export function patrol() {
  const g = new THREE.Group();
  bx(g, 1.88, 0.72, 4.35, 0xf2f4f7, 0, 0.68, 0, null, true);
  bx(g, 1.90, 0.28, 2.55, 0x152557, 0, 0.70, 0, null, false);
  bx(g, 1.56, 0.62, 2.05, 0x223344, 0, 1.32, -0.15, GL, false);
  g.l1 = new THREE.MeshBasicMaterial({ color: 0x102860 });
  g.l2 = new THREE.MeshBasicMaterial({ color: 0x102860 });
  bx(g, 0.48, 0.14, 0.28, 0, -0.34, 1.70, -0.05, g.l1, false);
  bx(g, 0.48, 0.14, 0.28, 0, 0.34, 1.70, -0.05, g.l2, false);
  for (const s of [-1, 1]) {
    bx(g, 0.38, 0.22, 0.1, 0, s * 0.60, 0.70, 2.18, hl, false);
    bx(g, 0.38, 0.22, 0.1, 0, s * 0.60, 0.72, -2.18, tailMat, false);
    wheel(g, s * 0.92, 1.30, 0.31);
    wheel(g, s * 0.92, -1.28, 0.31);
  }
  g.rotation.order = 'YXZ';
  WORLD_ROOT.add(g);
  wrapLowPoly(g);
  citroenPolicia.tpl ? useCitroenPolicia(g) : citroenPolicia.list.push(g);
  return g;
}

export function useGuardiaRepublicana(g) {
  if (!guardiaRepublicana.tpl || g.userData.guardiaRepublicanaLoaded) return;
  g.userData.guardiaRepublicanaLoaded = 1;
  g.userData.guardiaRepublicana = 1;
  wrapLowPoly(g);
  const inst = guardiaRepublicana.tpl.clone();
  g._balizaL = null;
  g._balizaR = null;
  inst.traverse(o => {
    if (!o.isMesh || !o.material) return;
    const nm = o.material.name || '';
    if (nm === 'Mat_Baliza_Red_L') {
      const m = o.material.clone();
      g._balizaL = m;
      o.material = m;
    } else if (nm === 'Mat_Baliza_Blue_R') {
      const m = o.material.clone();
      g._balizaR = m;
      o.material = m;
    }
  });
  attachGlbDetail(g, inst, 1.52, 1.8, guardiaRepublicana.clips);
  g._sirenState = -1;
  setPatrolSiren(g, false, 0);
}

export function applyGuardiaRepublicanaModel(url = GUARDIA_REPUBLICANA_MODEL_URL, targetLength = 5.26) {
  if (!url || !THREE.GLTFLoader || guardiaRepublicana.tpl) return;
  const loader = new THREE.GLTFLoader();
  loader.load(url, gl => {
    const root = gl.scene;
    const matMap = new Map();
    const convertMat = sm => {
      if (!sm) return M(0x3a4048);
      if (matMap.has(sm)) return matMap.get(sm);
      const nm = sm.name || '';
      if (sm.map) { sm.map.colorSpace = THREE.SRGBColorSpace; markShared(sm.map); }
      if (sm.emissiveMap) { sm.emissiveMap.colorSpace = THREE.SRGBColorSpace; markShared(sm.emissiveMap); }

      let m;
      if (nm === 'Mat_Headlight_LED') {
        m = new THREE.MeshPhongMaterial({
          color: 0xf6f9ff, emissive: 0xfff8ee, emissiveIntensity: 0.0,
          specular: 0xffffff, shininess: 125, side: THREE.FrontSide
        });
        m.name = nm;
        m.userData = { nc: false };
        markShared(m);
        _nightFrontMats.push(m);
        matMap.set(sm, m);
        return m;
      }
      if (nm === 'Mat_Taillight_Red') {
        m = new THREE.MeshPhongMaterial({
          color: 0xa81016, emissive: 0xe41218, emissiveIntensity: 0.0,
          specular: 0xff7070, shininess: 112, side: THREE.FrontSide
        });
        m.name = nm;
        m.userData = { nc: false };
        markShared(m);
        _nightBackMats.push(m);
        matMap.set(sm, m);
        return m;
      }
      if (nm === 'Mat_Baliza_Red_L') {
        m = new THREE.MeshPhongMaterial({
          color: 0xd81822, emissive: 0x52080c, emissiveIntensity: 0.14,
          specular: 0xffa8b0, shininess: 132, side: THREE.FrontSide
        });
        m.name = nm;
        m.userData = { nc: false };
        markShared(m);
        matMap.set(sm, m);
        return m;
      }
      if (nm === 'Mat_Baliza_Blue_R') {
        m = new THREE.MeshPhongMaterial({
          color: 0x1258e8, emissive: 0x0a2c78, emissiveIntensity: 0.14,
          specular: 0xaed4ff, shininess: 132, side: THREE.FrontSide
        });
        m.name = nm;
        m.userData = { nc: false };
        markShared(m);
        matMap.set(sm, m);
        return m;
      }
      if (nm === 'Mat_WindowMeshGrate') {
        if (sm.map) {
          sm.map.wrapS = THREE.RepeatWrapping;
          sm.map.wrapT = THREE.RepeatWrapping;
        }
        m = new THREE.MeshPhongMaterial({
          map: sm.map || null, color: 0xffffff,
          specular: 0x3a4048, shininess: 32,
          alphaTest: 0.42, transparent: false, side: THREE.DoubleSide
        });
        m.name = nm;
        m.userData = { nc: false };
        markShared(m);
        matMap.set(sm, m);
        return m;
      }
      if (nm === 'Mat_TintedGlass') {
        m = new THREE.MeshPhongMaterial({
          color: 0x162028, specular: 0x90b8d8, shininess: 128,
          transparent: true, opacity: 0.56, depthWrite: false, side: THREE.DoubleSide
        });
        m.name = nm;
        m.userData = { nc: true };
        markShared(m);
        matMap.set(sm, m);
        return m;
      }
      if (nm === 'Mat_Headlight_Glass') {
        m = new THREE.MeshPhongMaterial({
          color: 0xe8f0f6, specular: 0xffffff, shininess: 135,
          transparent: true, opacity: 0.18, depthWrite: false, side: THREE.DoubleSide
        });
        m.name = nm;
        m.userData = { nc: true };
        markShared(m);
        matMap.set(sm, m);
        return m;
      }
      if (nm === 'Mat_Body_GuardiaRepublicana') {
        m = new THREE.MeshPhongMaterial({
          map: sm.map || null, color: 0xffffff,
          specular: 0x808a96, shininess: 98, side: THREE.FrontSide
        });
      } else if (nm === 'Mat_Chrome') {
        m = new THREE.MeshPhongMaterial({
          color: 0xdce2e8, specular: 0xffffff, shininess: 145, side: THREE.FrontSide
        });
      } else if (nm === 'Mat_BrushedSilver') {
        m = new THREE.MeshPhongMaterial({
          color: 0xc6cdd5, specular: 0xe6edf4, shininess: 112, side: THREE.FrontSide
        });
      } else if (nm === 'Mat_RimSilver') {
        m = new THREE.MeshPhongMaterial({
          color: 0xc0c7cf, specular: 0xdfe6ee, shininess: 98, side: THREE.FrontSide
        });
      } else if (nm === 'Mat_Steel') {
        m = new THREE.MeshPhongMaterial({
          color: 0x8a929a, specular: 0xd0d8e0, shininess: 90, side: THREE.FrontSide
        });
      } else if (nm === 'Mat_Baliza_Center') {
        m = new THREE.MeshPhongMaterial({
          color: 0xdce4ee, emissive: 0xeef4ff, emissiveIntensity: 0.25,
          specular: 0xffffff, shininess: 120, side: THREE.FrontSide
        });
      } else if (nm === 'Mat_TurnAmber') {
        m = new THREE.MeshPhongMaterial({
          color: 0xe88b14, specular: 0xffd088, shininess: 85, side: THREE.FrontSide
        });
      } else if (nm === 'Mat_LicensePlate') {
        m = new THREE.MeshPhongMaterial({
          color: 0xdfe3e8, specular: 0x88929a, shininess: 48, side: THREE.FrontSide
        });
      } else if (nm === 'Mat_BlackSteel') {
        m = new THREE.MeshPhongMaterial({
          color: 0x121418, specular: 0x4e5662, shininess: 72, side: THREE.FrontSide
        });
      } else if (nm === 'Mat_TireRubber' || nm === 'Mat_DarkRecess' || nm === 'Mat_Bedliner' || nm === 'Mat_InteriorCharcoal') {
        const col = nm === 'Mat_InteriorCharcoal' ? 0x24272d : nm === 'Mat_TireRubber' ? 0x1a1b1e : nm === 'Mat_Bedliner' ? 0x141619 : 0x0c0e11;
        m = new THREE.MeshPhongMaterial({
          color: col, specular: 0x20242a, shininess: 14, side: THREE.FrontSide
        });
      } else {
        m = new THREE.MeshPhongMaterial({
          map: sm.map || null,
          color: sm.map ? 0xffffff : (sm.color ? sm.color.getHex() : 0x1a1d22),
          specular: 0x48505a, shininess: 44, side: THREE.FrontSide
        });
      }
      m.name = nm;
      m.userData = { nc: false };
      markShared(m);
      matMap.set(sm, m);
      return m;
    };

    root.traverse(o => {
      if (!o.isMesh) return;
      markShared(o.geometry);
      o.material = Array.isArray(o.material) ? o.material.map(convertMat) : convertMat(o.material);
      const isGlass = !Array.isArray(o.material) && o.material.userData && o.material.userData.nc;
      o.castShadow = !isGlass;
      o.receiveShadow = true;
    });

    /* Mantener los domos izquierdo/derecho de la baliza sin fusionar para poder alternarlos (rojo/azul) */
    for (const sName of ['Siren_Left', 'Siren_Right']) {
      const sObj = root.getObjectByName(sName);
      if (sObj) sObj.userData.keepSeparate = true;
    }

    root.updateMatrixWorld(true);
    let bb = new THREE.Box3().setFromObject(root);
    const sz = bb.getSize(new THREE.Vector3());
    const refLen = sz.z > 0.01 ? sz.z : Math.max(sz.x, 0.01);
    root.scale.multiplyScalar(targetLength / refLen);
    root.updateMatrixWorld(true);
    bb = new THREE.Box3().setFromObject(root);
    root.position.set(-(bb.min.x + bb.max.x) / 2, -bb.min.y, -(bb.min.z + bb.max.z) / 2);

    const w = new THREE.Group();
    w.add(root);
    const entries = [];
    for (const wn of ['Wheel_FL', 'Wheel_FR', 'Wheel_RL', 'Wheel_RR']) {
      const obj = root.getObjectByName(wn);
      if (obj) {
        entries.push({
          spin: [obj],
          isFront: wn === 'Wheel_FL' || wn === 'Wheel_FR'
        });
      }
    }
    if (entries.length) rigWheelObjects(w, entries);
    optimizeGlbMeshes(w);
    guardiaRepublicana.clips = gl.animations || [];
    guardiaRepublicana.tpl = w;
    guardiaRepublicana.list.forEach(useGuardiaRepublicana);
    guardiaRepublicana.list.length = 0;
  }, undefined, e => console.warn('Guardia Republicana GLB load error:', e));
}

export function guardiaPatrol() {
  const g = new THREE.Group();
  g.userData.guardiaRepublicana = 1;
  g.userData.isGuardiaModel = 1;
  bx(g, 1.92, 0.80, 5.15, 0xf3f5f8, 0, 0.78, 0, null, true);
  bx(g, 1.94, 0.28, 4.95, 0x111214, 0, 0.92, 0, null, false);
  bx(g, 1.68, 0.66, 2.05, 0x223344, 0, 1.48, 0.25, GL, false);
  g.l1 = new THREE.MeshBasicMaterial({ color: 0x6a1016 });
  g.l2 = new THREE.MeshBasicMaterial({ color: 0x102860 });
  bx(g, 0.50, 0.14, 0.28, 0, 0.34, 1.88, 0.02, g.l1, false);
  bx(g, 0.50, 0.14, 0.28, 0, -0.34, 1.88, 0.02, g.l2, false);
  for (const s of [-1, 1]) {
    bx(g, 0.40, 0.22, 0.1, 0, s * 0.64, 0.88, 2.58, hl, false);
    bx(g, 0.36, 0.38, 0.1, 0, s * 0.78, 0.92, -2.56, tailMat, false);
    wheel(g, s * 0.88, 1.60, 0.38);
    wheel(g, s * 0.88, -1.55, 0.38);
  }
  g.rotation.order = 'YXZ';
  WORLD_ROOT.add(g);
  wrapLowPoly(g);
  guardiaRepublicana.tpl ? useGuardiaRepublicana(g) : guardiaRepublicana.list.push(g);
  return g;
}

/* ---------- Spawns y utilidades de entidades ---------- */
export function spawnVeh(t, x, z, a, opts = null) {
  const isKamikaze = t === 'kamikaze';
  const isDragon = t === 'dragon';
  const isGsxr = t === 'gsxr';
  const isDucati = t === 'ducati';
  const isSupermoto = t === 'supermoto';
  const isKtm450 = t === 'ktm_450_sxf';
  const isCrf450 = t === 'honda_crf450_rally';
  const isActy = t === 'honda_acty';
  const isQuad = t === 'yamaha_raptor_700' || t === 'canam_outlander_1000';
  const isMotoVariant = isKamikaze || isDragon || isGsxr || isDucati || isSupermoto || isKtm450 || isCrf450;
  const effType = isMotoVariant ? 'moto' : t;
  const g = isKtm450 ? ktm450Moto()
    : isCrf450 ? hondaCrf450Moto()
    : isSupermoto ? supermotoMoto()
    : isDucati ? ducatiMoto()
    : isGsxr ? gsxrMoto()
    : isDragon ? dragonMoto()
    : isKamikaze ? kamikazeMoto()
    : isActy ? hondaActyCar()
    : t === 'porsche_911_dakar' ? porscheDakarCar()
    : t === 'buggy_baja' ? buggyBajaCar()
    : t === 'ford_f150_raptor' ? fordRaptorCar()
    : t === 'toyota_hilux_dakar' ? toyotaHiluxCar()
    : t === 'yamaha_raptor_700' ? yamahaRaptorQuad()
    : t === 'canam_outlander_1000' ? canamOutlanderQuad()
    : t === 'moto' ? moto()
    : t === 'truck' ? truck()
    : t === 'bus' ? bus()
    : t === 'electric' ? electricCar()
    : t === 'lambo' ? lamboCar()
    : t === 'bentley' ? bentleyCar()
    : t === 'rolls' ? rollsCar()
    : t === 'saveiro' ? saveiroCar()
    : t === 'cle53' ? cle53Car()
    : t === 'sl_r129' ? slR129Car()
    : t === 'pagani' ? paganiCar()
    : t === 'bmw_m1' ? bmwM1Car()
    : t === 'corvette' ? corvetteCar()
    : t === 'huracan' ? huracanCar()
    : car(opts);
  g.rotation.order = 'YXZ';
  WORLD_ROOT.add(g);
  const v = {
    m: g, x, z, a, v: 0, vx: 0, vz: 0, roll: 0, pitch: 0,
    type: effType,
    r: isMotoVariant ? 1.05 : ({
      car: 1.7, moto: 1, truck: 2.1, bus: 2.2, electric: 1.85, lambo: 1.85, bentley: 1.9, rolls: 2.0,
      saveiro: 1.8, cle53: 1.9, sl_r129: 1.86, pagani: 1.85, bmw_m1: 1.86, corvette: 1.88, huracan: 1.92,
      honda_acty: 1.55, porsche_911_dakar: 1.85, buggy_baja: 1.75, ford_f150_raptor: 2.15,
      toyota_hilux_dakar: 2.05, yamaha_raptor_700: 1.12, canam_outlander_1000: 1.22
    }[effType] || 1.7)
  };
  if (isActy) {
    v.model = 'honda_acty';
    v.isHondaActy = true;
    v.driverSide = 'right';
  }
  if (isKamikaze) { v.isKamikaze = true; v.model = 'kamikaze'; }
  if (isDragon) { v.isDragon = true; v.model = 'dragon'; }
  if (isGsxr) { v.isGsxr = true; v.model = 'gsxr'; }
  if (isDucati) { v.isDucati = true; v.model = 'ducati'; }
  if (isSupermoto) { v.isSupermoto = true; v.model = 'supermoto'; }
  if (isKtm450) { v.isKtm450 = true; v.model = 'ktm_450_sxf'; }
  if (isCrf450) { v.isCrf450 = true; v.model = 'honda_crf450_rally'; }
  if (isQuad) { v.isQuad = true; v.model = t; }
  if (t === 'porsche_911_dakar' || t === 'buggy_baja' || t === 'ford_f150_raptor' || t === 'toyota_hilux_dakar') {
    v.model = t;
    if (t === 'buggy_baja') v.isOpenCockpit = true;
  }
  if (opts && opts.locked) v.locked = 1;
  GameState.world.vehs.push(v);
  return v;
}
