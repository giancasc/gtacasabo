/* ===== src/streetlights.js — Faroles típicos de Montevideo (IM hormigón + cuello de cisne), iluminación nocturna funcional y física derribable estilo GTA ===== */
import { GameState, SCRATCH, cl, registerResetHandler } from './state.js';
import { WORLD_ROOT, Cam, markShared, disposeObj, FrustumCull } from './graphics.js';
import { makeConcretePoleTexture } from './roadTextures.js';

const CHUNK_SIZE = 96;
const CHUNK_INV = 1 / CHUNK_SIZE;
const POLE_GRID_CELL = 16;
const POLE_GRID_INV = 1 / POLE_GRID_CELL;

const IM_REF_H = 7.4;
const PLAZA_REF_H = 4.8;
const IM_ARM_REACH = 2.02;
const IM_LAMP_Y = 7.22;
const PLAZA_LAMP_Y = 4.55;

const REAL_LIGHT_POOL_MAX = 6;
const REAL_LIGHT_POOL_PERF = 2;
const MAX_FALLING_POLES = 16;

/* Paletas de luz típicas de Montevideo (LED IM 4000K vs Sodio HPS 2300K) */
const COL_LED_LENS_ON = new THREE.Color(0xfff9ee);
const COL_LED_POOL = new THREE.Color(0xffe9cc);
const COL_LED_HALO = new THREE.Color(0xfff6e5);
const COL_LED_POINT = 0xfff1dc;

const COL_SOD_LENS_ON = new THREE.Color(0xffb44c);
const COL_SOD_POOL = new THREE.Color(0xff9630);
const COL_SOD_HALO = new THREE.Color(0xffb04a);
const COL_SOD_POINT = 0xffa03c;
const COL_SOD_WARMUP = new THREE.Color(0xff5a18);

const COL_LENS_OFF_LED = new THREE.Color(0xbec6ce);
const COL_LENS_OFF_SOD = new THREE.Color(0xc8bda8);
const COL_LENS_BROKEN = new THREE.Color(0x2d3136);

/* Estado interno del sistema */
let _assets = null;
let _streetGroup = null;
let _plazaGroup = null;
let _fallingGroup = null;

const _streetPoles = [];
const _plazaPoles = [];
const _allPoles = [];
const _chunks = [];
const _poleGrid = new Map();
const _pointPool = [];
const _fallingPoles = [];

let _getTerrainHeight = () => 0;
let _onSlab = () => 0;
let _registerEditable = null;
let _resetHooked = false;
let _lastNightActive = false;
let _lastLightLevel = -1;
let _lastConeOp = -1;
let _lastPoolRainBoost = -1;
let _lightUpdateFrame = 0;

/* Scratch para evitar alocaciones por frame */
const _tmpCol = new THREE.Color();
const _tmpMat = new THREE.Matrix4();
const _tmpPos = new THREE.Vector3();
const _tmpQuat = new THREE.Quaternion();
const _tmpScale = new THREE.Vector3();
const _tmpUp = new THREE.Vector3(0, 1, 0);
const _tmpNorm = new THREE.Vector3();
const _tmpAxis = new THREE.Vector3();
const _nearCands = [];

/* ===== HELPERS DE GEOMETRÍA PROCEDURAL ===== */
function mergeGeometries(geos) {
  let totalVerts = 0;
  let totalIdx = 0;
  const prepared = [];
  for (let i = 0; i < geos.length; i++) {
    const g = geos[i];
    const pos = g.attributes.position;
    if (!pos) continue;
    const nrm = g.attributes.normal;
    const uv = g.attributes.uv;
    const idx = g.index;
    const vCount = pos.count;
    const iCount = idx ? idx.count : vCount;
    prepared.push({ pos, nrm, uv, idx, vCount, iCount });
    totalVerts += vCount;
    totalIdx += iCount;
  }
  const outPos = new Float32Array(totalVerts * 3);
  const outNrm = new Float32Array(totalVerts * 3);
  const outUv = new Float32Array(totalVerts * 2);
  const outIdx = totalVerts > 65535 ? new Uint32Array(totalIdx) : new Uint16Array(totalIdx);

  let vOff = 0;
  let iOff = 0;
  for (let i = 0; i < prepared.length; i++) {
    const p = prepared[i];
    outPos.set(p.pos.array, vOff * 3);
    if (p.nrm) outNrm.set(p.nrm.array, vOff * 3);
    if (p.uv) outUv.set(p.uv.array, vOff * 2);
    if (p.idx) {
      const arr = p.idx.array;
      for (let k = 0; k < p.iCount; k++) outIdx[iOff++] = arr[k] + vOff;
    } else {
      for (let k = 0; k < p.vCount; k++) outIdx[iOff++] = vOff + k;
    }
    vOff += p.vCount;
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(outPos, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(outNrm, 3));
  merged.setAttribute('uv', new THREE.BufferAttribute(outUv, 2));
  merged.setIndex(new THREE.BufferAttribute(outIdx, 1));
  for (let i = 0; i < geos.length; i++) geos[i].dispose();
  return merged;
}

function makeSoftGlowTexture(innerAlpha, midAlpha, midStop = 0.42) {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  r.addColorStop(0.0, `rgba(255,255,255,${innerAlpha})`);
  r.addColorStop(0.18, `rgba(255,255,255,${innerAlpha * 0.78})`);
  r.addColorStop(midStop, `rgba(255,255,255,${midAlpha})`);
  r.addColorStop(0.76, `rgba(255,255,255,${midAlpha * 0.22})`);
  r.addColorStop(1.0, 'rgba(255,255,255,0)');
  g.fillStyle = r;
  g.fillRect(0, 0, 128, 128);
  const t = markShared(new THREE.CanvasTexture(c));
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function makeConeBeamTexture() {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 128;
  const g = c.getContext('2d');
  const grad = g.createLinearGradient(0, 0, 0, 128);
  grad.addColorStop(0.0, 'rgba(255,255,255,0.85)');
  grad.addColorStop(0.18, 'rgba(255,255,255,0.45)');
  grad.addColorStop(0.58, 'rgba(255,255,255,0.14)');
  grad.addColorStop(1.0, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 128);
  const t = markShared(new THREE.CanvasTexture(c));
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function ensureAssets() {
  if (_assets) return _assets;

  /* 1. Columna de hormigón centrifugado típica de Montevideo (IM): zócalo enterrado + fuste troncocónico + bisel superior */
  const cPlinth = new THREE.CylinderGeometry(0.165, 0.20, 0.80, 8);
  cPlinth.translate(0, 0.05, 0); /* -0.35..+0.45 */
  const cShaft = new THREE.CylinderGeometry(0.088, 0.148, 5.88, 8);
  cShaft.translate(0, 3.34, 0); /* 0.40..6.28 */
  const cCap = new THREE.CylinderGeometry(0.068, 0.092, 0.14, 8);
  cCap.translate(0, 6.32, 0);
  const imConcreteGeo = markShared(mergeGeometries([cPlinth, cShaft, cCap]));

  /* 2. Brazo curvo "cuello de cisne" galvanizado + abrazadera + riostra + cabezal luminaria IM */
  const buildGooseneckArmGeos = () => {
    const collar = new THREE.CylinderGeometry(0.106, 0.112, 0.34, 8);
    collar.translate(0, 6.14, 0);
    const collarBot = new THREE.CylinderGeometry(0.114, 0.118, 0.08, 8);
    collarBot.translate(0, 5.96, 0);

    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 6.22, 0.0),
      new THREE.Vector3(0, 6.84, 0.16),
      new THREE.Vector3(0, 7.28, 0.64),
      new THREE.Vector3(0, 7.42, 1.32),
      new THREE.Vector3(0, 7.31, 1.88)
    ]);
    const tube = new THREE.TubeGeometry(curve, 12, 0.044, 6, false);

    /* Pequeña riostra diagonal metálica bajo la curva del pescante */
    const brace = new THREE.CylinderGeometry(0.020, 0.022, 0.82, 5);
    brace.rotateX(0.76);
    brace.translate(0, 6.84, 0.34);

    return [collar, collarBot, tube, brace];
  };

  /* 2A. Variante LED moderna de la IM (cabezal plano aerodinámico con aletas) */
  const ledHeadBody = new THREE.BoxGeometry(0.34, 0.095, 0.72);
  ledHeadBody.rotateX(-0.09);
  ledHeadBody.translate(0, 7.30, 2.02);
  const ledHeadCap = new THREE.BoxGeometry(0.28, 0.045, 0.60);
  ledHeadCap.rotateX(-0.09);
  ledHeadCap.translate(0, 7.36, 2.00);
  const ledNeck = new THREE.BoxGeometry(0.14, 0.09, 0.24);
  ledNeck.rotateX(-0.09);
  ledNeck.translate(0, 7.31, 1.68);
  const imMetalLedGeo = markShared(mergeGeometries([...buildGooseneckArmGeos(), ledHeadBody, ledHeadCap, ledNeck]));

  /* 2B. Variante Sodio clásica de Montevideo (cabezal cobra curvo más voluminoso) */
  const sodHeadTop = new THREE.CylinderGeometry(0.16, 0.21, 0.14, 8);
  sodHeadTop.scale(0.95, 1.0, 1.85);
  sodHeadTop.rotateX(-0.10);
  sodHeadTop.translate(0, 7.34, 2.02);
  const sodNeck = new THREE.BoxGeometry(0.16, 0.11, 0.28);
  sodNeck.rotateX(-0.10);
  sodNeck.translate(0, 7.31, 1.66);
  const imMetalSodiumGeo = markShared(mergeGeometries([...buildGooseneckArmGeos(), sodHeadTop, sodNeck]));

  /* 3. Lente / difusor luminoso en la cara inferior del cabezal IM */
  const lensPlate = new THREE.BoxGeometry(0.25, 0.065, 0.50);
  lensPlate.rotateX(-0.09);
  lensPlate.translate(0, IM_LAMP_Y, IM_ARM_REACH);
  const imLensGeo = markShared(lensPlate);

  /* 4. Farol ornamental de plaza / Rambla vieja / Fortaleza (columna oscura + tulipa clásica) */
  const pBase = new THREE.CylinderGeometry(0.14, 0.21, 0.85, 8);
  pBase.translate(0, 0.12, 0); /* -0.30..+0.55 */
  const pRing = new THREE.CylinderGeometry(0.145, 0.145, 0.09, 8);
  pRing.translate(0, 0.58, 0);
  const pShaft = new THREE.CylinderGeometry(0.058, 0.102, 3.60, 8);
  pShaft.translate(0, 2.38, 0);
  const pCradle = new THREE.CylinderGeometry(0.19, 0.08, 0.18, 8);
  pCradle.translate(0, 4.24, 0);
  const pHat = new THREE.ConeGeometry(0.32, 0.28, 8);
  pHat.translate(0, 4.92, 0);
  const pFinial = new THREE.ConeGeometry(0.045, 0.22, 6);
  pFinial.translate(0, 5.14, 0);
  const plazaPoleGeo = markShared(mergeGeometries([pBase, pRing, pShaft, pCradle, pHat, pFinial]));

  const plazaLensGeo = markShared(new THREE.CylinderGeometry(0.22, 0.15, 0.48, 8).translate(0, PLAZA_LAMP_Y, 0));

  /* 5. Geometría de charco de luz en el piso (plano horizontal unitario) */
  const groundPoolGeo = markShared(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2));

  /* 6. Halo estrella 3D liviano (3 planos cruzados centrados en el origen: sin rotación por frame!) */
  const h1 = new THREE.PlaneGeometry(1, 1);
  const h2 = new THREE.PlaneGeometry(1, 1).rotateY(Math.PI / 2);
  const h3 = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const haloGeo = markShared(mergeGeometries([h1, h2, h3]));

  /* 7. Cono volumétrico suave hacia abajo (origen en el foco, baja -1 en Y) */
  const coneGeo = markShared(new THREE.ConeGeometry(1, 1, 10, 1, true).translate(0, -0.5, 0));

  /* Materiales compartidos */
  const concreteTex = makeConcretePoleTexture();
  const concreteMat = markShared(new THREE.MeshLambertMaterial({ map: concreteTex }));
  const metalLedMat = markShared(new THREE.MeshPhongMaterial({
    color: 0xb2bac2,
    specular: new THREE.Color(0x66707a),
    shininess: 46
  }));
  const metalSodiumMat = markShared(new THREE.MeshPhongMaterial({
    color: 0x9aa0a4,
    specular: new THREE.Color(0x52585e),
    shininess: 32
  }));
  const plazaIronMat = markShared(new THREE.MeshPhongMaterial({
    color: 0x263038,
    specular: new THREE.Color(0x45525e),
    shininess: 38
  }));
  const lensMat = markShared(new THREE.MeshBasicMaterial({ color: 0xffffff }));

  const groundPoolTex = makeSoftGlowTexture(0.54, 0.22, 0.44);
  const groundPoolMat = markShared(new THREE.MeshBasicMaterial({
    map: groundPoolTex,
    color: 0xffffff,
    transparent: true,
    opacity: 0.72,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3
  }));

  const haloTex = makeSoftGlowTexture(0.95, 0.34, 0.36);
  const haloMat = markShared(new THREE.MeshBasicMaterial({
    map: haloTex,
    color: 0xffffff,
    transparent: true,
    opacity: 0.85,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide
  }));

  const coneTex = makeConeBeamTexture();
  const coneMat = markShared(new THREE.MeshBasicMaterial({
    map: coneTex,
    color: 0xffffff,
    transparent: true,
    opacity: 0.08,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide
  }));

  _assets = {
    imConcreteGeo,
    imMetalLedGeo,
    imMetalSodiumGeo,
    imLensGeo,
    plazaPoleGeo,
    plazaLensGeo,
    groundPoolGeo,
    haloGeo,
    coneGeo,
    concreteMat,
    metalLedMat,
    metalSodiumMat,
    plazaIronMat,
    lensMat,
    groundPoolMat,
    haloMat,
    coneMat
  };
  return _assets;
}

function ensurePointPool() {
  if (_pointPool.length === REAL_LIGHT_POOL_MAX) return;
  for (let i = 0; i < _pointPool.length; i++) {
    if (_pointPool[i].parent) _pointPool[i].parent.remove(_pointPool[i]);
  }
  _pointPool.length = 0;
  for (let i = 0; i < REAL_LIGHT_POOL_MAX; i++) {
    /* En Three.js r187 decay=1.0 + intensity ~14-18 ilumina con realismo a 7-8m de altura sin quemar toneMapping */
    const pl = new THREE.PointLight(COL_LED_POINT, 0, 29, 1.0);
    pl.castShadow = false;
    pl.visible = false;
    WORLD_ROOT.add(pl);
    _pointPool.push(pl);
  }
}

/* Determinismo por coordenadas para desfase orgánico de encendido y leve parpadeo barrial */
function hashCoord(x, z) {
  let h = (Math.imul((x * 13.7) | 0, 374761393) + Math.imul((z * 17.3) | 0, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function computePoleTipAndGround(pole) {
  const sc = pole.scale || 1;
  const refH = pole.style === 'plaza' ? PLAZA_REF_H : IM_REF_H;
  const hScale = sc * ((pole.height || refH) / refH);
  const sinY = Math.sin(pole.yaw || 0);
  const cosY = Math.cos(pole.yaw || 0);
  const reach = pole.style === 'plaza' ? 0 : IM_ARM_REACH * sc;
  const lampLocalY = (pole.style === 'plaza' ? PLAZA_LAMP_Y : IM_LAMP_Y) * hScale;

  pole.tipX = pole.x + sinY * reach;
  pole.tipZ = pole.z + cosY * reach;
  pole.tipY = pole.y + lampLocalY;

  const gx = pole.tipX;
  const gz = pole.tipZ;
  const g0 = _onSlab ? _onSlab(gx, gz) : (_getTerrainHeight ? _getTerrainHeight(gx, gz) + 0.14 : pole.y);
  pole.groundY = g0;
  /* Normal aproximada del piso para que el charco de luz copie pendientes del Cerro y Casabó */
  const eps = 2.0;
  const gPx = _getTerrainHeight ? _getTerrainHeight(gx + eps, gz) : g0;
  const gNx = _getTerrainHeight ? _getTerrainHeight(gx - eps, gz) : g0;
  const gPz = _getTerrainHeight ? _getTerrainHeight(gx, gz + eps) : g0;
  const gNz = _getTerrainHeight ? _getTerrainHeight(gx, gz - eps) : g0;
  _tmpNorm.set(-(gPx - gNx) / (2 * eps), 1, -(gPz - gNz) / (2 * eps)).normalize();
  pole.gnx = _tmpNorm.x;
  pole.gny = _tmpNorm.y;
  pole.gnz = _tmpNorm.z;
}

function makePoleRecord(spec, idx, sourceKind) {
  const hVal = hashCoord(spec.x, spec.z);
  const style = spec.style === 'plaza' ? 'plaza' : 'im';
  const tone = spec.tone === 'sodium' ? 'sodium' : 'led';
  const refH = style === 'plaza' ? PLAZA_REF_H : IM_REF_H;
  const height = spec.height || refH;
  const pole = {
    id: spec.id || (sourceKind + '_' + idx),
    sourceKind,
    style,
    tone,
    x: +spec.x || 0,
    y: +spec.y || 0,
    z: +spec.z || 0,
    origX: +spec.x || 0,
    origZ: +spec.z || 0,
    dy: +spec.dy || 0,
    yaw: +spec.yaw || 0,
    origYaw: +spec.yaw || 0,
    scale: +spec.scale || 1,
    height,
    rtName: spec.rtName || '',
    breakable: spec.breakable !== false,
    broken: false,
    deleted: !!spec.deleted,
    stagger: (hVal - 0.5) * 0.28, /* ±0.14 de ciclo crepuscular -> encendido escalonado por cuadra */
    flicker: tone === 'sodium' && style === 'im' && hVal > 0.945, /* ~5.5% de faroles de sodio de barrio con leve parpadeo */
    flickerPhase: hVal * 62.8,
    tipX: 0,
    tipY: 0,
    tipZ: 0,
    groundY: 0,
    gnx: 0,
    gny: 1,
    gnz: 0,
    _refs: null,
    _lastLit: -1
  };
  computePoleTipAndGround(pole);
  return pole;
}

function composePoleMatrices(pole, hidden = false) {
  const sc = (hidden || pole.deleted || pole.broken) ? 0 : (pole.scale || 1);
  const refH = pole.style === 'plaza' ? PLAZA_REF_H : IM_REF_H;
  const sy = sc * ((pole.height || refH) / refH);

  /* Matriz del poste (columna, brazo y lente) */
  _tmpPos.set(pole.x, pole.y, pole.z);
  _tmpQuat.setFromAxisAngle(_tmpUp, pole.yaw || 0);
  _tmpScale.set(sc, sy, sc);
  _tmpMat.compose(_tmpPos, _tmpQuat, _tmpScale);
  return _tmpMat;
}

function updatePoleInstanceTransforms(pole, hidden = false) {
  const refs = pole._refs;
  if (!refs) return;
  const hide = hidden || pole.deleted || pole.broken;
  const sc = hide ? 0 : (pole.scale || 1);

  const mPole = composePoleMatrices(pole, hide);
  if (refs.bodyMesh) {
    refs.bodyMesh.setMatrixAt(refs.bodyIdx, mPole);
    refs.bodyMesh.instanceMatrix.needsUpdate = true;
  }
  if (refs.metalMesh) {
    refs.metalMesh.setMatrixAt(refs.metalIdx, mPole);
    refs.metalMesh.instanceMatrix.needsUpdate = true;
  }
  if (refs.lensMesh) {
    refs.lensMesh.setMatrixAt(refs.lensIdx, mPole);
    refs.lensMesh.instanceMatrix.needsUpdate = true;
  }

  /* Charco de luz en el piso (a cota ligeramente sobre el cordón para bañar tanto calzada como vereda sin cortes) */
  if (refs.poolMesh) {
    const poolY = Math.max(pole.groundY + 0.14, pole.y + 0.04);
    if (hide) {
      _tmpScale.set(0, 0, 0);
      _tmpPos.set(pole.tipX, poolY, pole.tipZ);
      _tmpQuat.identity();
    } else {
      const poolDiam = pole.style === 'plaza'
        ? 10.5 * sc
        : (pole.height >= 8.0 ? 15.8 : 13.6) * sc;
      _tmpPos.set(pole.tipX, poolY, pole.tipZ);
      _tmpNorm.set(pole.gnx, pole.gny, pole.gnz);
      _tmpQuat.setFromUnitVectors(_tmpUp, _tmpNorm);
      _tmpScale.set(poolDiam, 1, poolDiam);
    }
    _tmpMat.compose(_tmpPos, _tmpQuat, _tmpScale);
    refs.poolMesh.setMatrixAt(refs.poolIdx, _tmpMat);
    refs.poolMesh.instanceMatrix.needsUpdate = true;
  }

  /* Halo en la luminaria */
  if (refs.haloMesh) {
    const hSize = hide ? 0 : (pole.style === 'plaza' ? 1.35 : 1.75) * sc;
    _tmpPos.set(pole.tipX, pole.tipY - 0.04, pole.tipZ);
    _tmpQuat.identity();
    _tmpScale.set(hSize, hSize, hSize);
    _tmpMat.compose(_tmpPos, _tmpQuat, _tmpScale);
    refs.haloMesh.setMatrixAt(refs.haloIdx, _tmpMat);
    refs.haloMesh.instanceMatrix.needsUpdate = true;
  }

  /* Cono volumétrico hacia abajo */
  if (refs.coneMesh) {
    if (hide) {
      _tmpScale.set(0, 0, 0);
      _tmpPos.set(pole.tipX, pole.tipY, pole.tipZ);
    } else {
      const dropH = Math.max(2.5, (pole.tipY - pole.groundY) * 0.94);
      const rad = (pole.style === 'plaza' ? 2.4 : 3.7) * sc;
      _tmpPos.set(pole.tipX, pole.tipY - 0.02, pole.tipZ);
      _tmpScale.set(rad, dropH, rad);
    }
    _tmpQuat.identity();
    _tmpMat.compose(_tmpPos, _tmpQuat, _tmpScale);
    refs.coneMesh.setMatrixAt(refs.coneIdx, _tmpMat);
    refs.coneMesh.instanceMatrix.needsUpdate = true;
  }
}

function buildInstancedChunksForList(poleList, targetGroup) {
  const assets = ensureAssets();
  const buckets = new Map();
  for (let i = 0; i < poleList.length; i++) {
    const p = poleList[i];
    const gx = Math.floor(p.x * CHUNK_INV);
    const gz = Math.floor(p.z * CHUNK_INV);
    const key = gx + ',' + gz;
    let b = buckets.get(key);
    if (!b) {
      b = { gx, gz, items: [] };
      buckets.set(key, b);
    }
    b.items.push(p);
  }

  const createdChunks = [];
  for (const b of buckets.values()) {
    const imItems = [];
    const imLedItems = [];
    const imSodItems = [];
    const plazaItems = [];

    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;

    for (let i = 0; i < b.items.length; i++) {
      const p = b.items[i];
      if (p.style === 'plaza') {
        plazaItems.push(p);
      } else {
        imItems.push(p);
        if (p.tone === 'sodium') imSodItems.push(p);
        else imLedItems.push(p);
      }
      if (p.x - 10 < minX) minX = p.x - 10;
      if (p.x + 10 > maxX) maxX = p.x + 10;
      if (p.y - 2 < minY) minY = p.y - 2;
      if (p.y + 12 > maxY) maxY = p.y + 12;
      if (p.z - 10 < minZ) minZ = p.z - 10;
      if (p.z + 10 > maxZ) maxZ = p.z + 10;
    }

    const meshes = [];
    const nightMeshes = [];
    const coneMeshes = [];

    const makeIM = (geo, mat, count, castShadow = false, receiveShadow = false) => {
      const im = new THREE.InstancedMesh(geo, mat, count);
      im.castShadow = castShadow;
      im.receiveShadow = receiveShadow;
      im.frustumCulled = false;
      targetGroup.add(im);
      return im;
    };

    const imConcreteMesh = imItems.length ? makeIM(assets.imConcreteGeo, assets.concreteMat, imItems.length, true, true) : null;
    const imLedMetalMesh = imLedItems.length ? makeIM(assets.imMetalLedGeo, assets.metalLedMat, imLedItems.length, false, false) : null;
    const imSodMetalMesh = imSodItems.length ? makeIM(assets.imMetalSodiumGeo, assets.metalSodiumMat, imSodItems.length, false, false) : null;
    const imLensMesh = imItems.length ? makeIM(assets.imLensGeo, assets.lensMat, imItems.length, false, false) : null;

    const plazaBodyMesh = plazaItems.length ? makeIM(assets.plazaPoleGeo, assets.plazaIronMat, plazaItems.length, true, true) : null;
    const plazaLensMesh = plazaItems.length ? makeIM(assets.plazaLensGeo, assets.lensMat, plazaItems.length, false, false) : null;

    const total = b.items.length;
    const poolMesh = makeIM(assets.groundPoolGeo, assets.groundPoolMat, total, false, false);
    const haloMesh = makeIM(assets.haloGeo, assets.haloMat, total, false, false);
    const coneMesh = makeIM(assets.coneGeo, assets.coneMat, total, false, false);
    poolMesh.renderOrder = 3;
    haloMesh.renderOrder = 4;
    coneMesh.renderOrder = 4;
    poolMesh.visible = false;
    haloMesh.visible = false;
    coneMesh.visible = false;

    if (imConcreteMesh) meshes.push(imConcreteMesh);
    if (imLedMetalMesh) meshes.push(imLedMetalMesh);
    if (imSodMetalMesh) meshes.push(imSodMetalMesh);
    if (imLensMesh) meshes.push(imLensMesh);
    if (plazaBodyMesh) meshes.push(plazaBodyMesh);
    if (plazaLensMesh) meshes.push(plazaLensMesh);
    nightMeshes.push(poolMesh, haloMesh);
    coneMeshes.push(coneMesh);

    const imIdxMap = new Map();
    for (let i = 0; i < imItems.length; i++) imIdxMap.set(imItems[i], i);
    const imLedIdxMap = new Map();
    for (let i = 0; i < imLedItems.length; i++) imLedIdxMap.set(imLedItems[i], i);
    const imSodIdxMap = new Map();
    for (let i = 0; i < imSodItems.length; i++) imSodIdxMap.set(imSodItems[i], i);
    const plazaIdxMap = new Map();
    for (let i = 0; i < plazaItems.length; i++) plazaIdxMap.set(plazaItems[i], i);

    for (let i = 0; i < total; i++) {
      const p = b.items[i];
      if (p.style === 'plaza') {
        const pi = plazaIdxMap.get(p);
        p._refs = {
          bodyMesh: plazaBodyMesh, bodyIdx: pi,
          metalMesh: null, metalIdx: -1,
          lensMesh: plazaLensMesh, lensIdx: pi,
          poolMesh, poolIdx: i,
          haloMesh, haloIdx: i,
          coneMesh, coneIdx: i
        };
      } else {
        const ii = imIdxMap.get(p);
        const isSod = p.tone === 'sodium';
        p._refs = {
          bodyMesh: imConcreteMesh, bodyIdx: ii,
          metalMesh: isSod ? imSodMetalMesh : imLedMetalMesh,
          metalIdx: isSod ? imSodIdxMap.get(p) : imLedIdxMap.get(p),
          lensMesh: imLensMesh, lensIdx: ii,
          poolMesh, poolIdx: i,
          haloMesh, haloIdx: i,
          coneMesh, coneIdx: i
        };
      }
      updatePoleInstanceTransforms(p, false);
      const offC = p.tone === 'sodium' ? COL_LENS_OFF_SOD : COL_LENS_OFF_LED;
      p._refs.lensMesh.setColorAt(p._refs.lensIdx, offC);
      const poolC = p.tone === 'sodium' ? COL_SOD_POOL : COL_LED_POOL;
      const haloC = p.tone === 'sodium' ? COL_SOD_HALO : COL_LED_HALO;
      poolMesh.setColorAt(i, poolC);
      haloMesh.setColorAt(i, haloC);
      coneMesh.setColorAt(i, haloC);
    }

    if (imLensMesh && imLensMesh.instanceColor) imLensMesh.instanceColor.needsUpdate = true;
    if (plazaLensMesh && plazaLensMesh.instanceColor) plazaLensMesh.instanceColor.needsUpdate = true;
    if (poolMesh.instanceColor) poolMesh.instanceColor.needsUpdate = true;
    if (haloMesh.instanceColor) haloMesh.instanceColor.needsUpdate = true;
    if (coneMesh.instanceColor) coneMesh.instanceColor.needsUpdate = true;

    const cx = (minX + maxX) * 0.5;
    const cy = (minY + maxY) * 0.5;
    const cz = (minZ + maxZ) * 0.5;
    const r = Math.hypot(maxX - cx, maxY - cy, maxZ - cz) + 4;
    createdChunks.push({
      group: targetGroup,
      cx, cy, cz, r,
      items: b.items,
      meshes,
      nightMeshes,
      coneMeshes,
      castMeshes: [imConcreteMesh, plazaBodyMesh].filter(Boolean),
      lastVis: null,
      lastNightVis: null,
      lastConeVis: null,
      lastCast: null
    });
  }
  return createdChunks;
}

function rebuildPoleSpatialGrid() {
  _poleGrid.clear();
  _allPoles.length = 0;
  for (let i = 0; i < _streetPoles.length; i++) _allPoles.push(_streetPoles[i]);
  for (let i = 0; i < _plazaPoles.length; i++) _allPoles.push(_plazaPoles[i]);

  for (let i = 0; i < _allPoles.length; i++) {
    const p = _allPoles[i];
    const gx = Math.floor(p.x * POLE_GRID_INV);
    const gz = Math.floor(p.z * POLE_GRID_INV);
    const key = gx * 4096 + gz;
    let bucket = _poleGrid.get(key);
    if (!bucket) {
      bucket = [];
      _poleGrid.set(key, bucket);
    }
    bucket.push(p);
  }
}

/* ===== API DE INICIALIZACIÓN Y RECONSTRUCCIÓN ===== */
export function initStreetlightsSystem(deps = {}) {
  if (deps.getTerrainHeight) _getTerrainHeight = deps.getTerrainHeight;
  if (deps.onSlab) _onSlab = deps.onSlab;
  if (deps.registerEditableObject) _registerEditable = deps.registerEditableObject;

  ensureAssets();
  ensurePointPool();

  if (!_fallingGroup) {
    _fallingGroup = new THREE.Group();
    _fallingGroup.name = 'fallingStreetlightsGroup';
    WORLD_ROOT.add(_fallingGroup);
  }
  clearFallingPoles();

  if (!_resetHooked) {
    _resetHooked = true;
    registerResetHandler(() => restoreAllBrokenStreetlights());
  }
}

function removeChunksForGroup(grp) {
  for (let i = _chunks.length - 1; i >= 0; i--) {
    if (_chunks[i].group === grp) _chunks.splice(i, 1);
  }
}

export function rebuildStreetLampMeshes(sites = [], objModMap = null, objDelSet = null) {
  ensureAssets();
  ensurePointPool();

  if (_streetGroup) {
    removeChunksForGroup(_streetGroup);
    disposeObj(_streetGroup);
    _streetGroup = null;
  }
  clearFallingPoles();

  _streetGroup = new THREE.Group();
  _streetGroup.name = 'montevideoStreetlightsGroup';
  WORLD_ROOT.add(_streetGroup);

  _streetPoles.length = 0;
  for (let i = 0; i < sites.length; i++) {
    const s = sites[i];
    const id = 'stpole_' + i;
    const isDel = !!(objDelSet && objDelSet.has(id));
    const mod = objModMap ? objModMap[id] : null;
    const fx = (mod && Number.isFinite(+mod.x)) ? +mod.x : s.x;
    const fz = (mod && Number.isFinite(+mod.z)) ? +mod.z : s.z;
    const fdy = (mod && Number.isFinite(+mod.dy)) ? +mod.dy : 0;
    const fy = mod ? (_getTerrainHeight(fx, fz) + 0.30 + fdy) : (s.y + fdy);
    const fyaw = (mod && Number.isFinite(+mod.rotY)) ? +mod.rotY : (s.yaw || 0);
    const fsc = (mod && Number.isFinite(+mod.scale)) ? +mod.scale : 1;

    const pole = makePoleRecord({
      ...s,
      id,
      x: fx,
      y: fy,
      z: fz,
      dy: fdy,
      yaw: fyaw,
      scale: fsc,
      deleted: isDel
    }, i, 'stpole');
    pole.origX = s.x;
    pole.origZ = s.z;
    pole.origYaw = s.yaw || 0;
    _streetPoles.push(pole);
  }

  const newChunks = buildInstancedChunksForList(_streetPoles, _streetGroup);
  for (let i = 0; i < newChunks.length; i++) _chunks.push(newChunks[i]);
  rebuildPoleSpatialGrid();

  /* Si el Visor Aéreo reconstruyó rutas en vivo, actualizar registros editables stpole_* */
  if (_registerEditable && GameState.world && Array.isArray(GameState.world.editableObjects) && GameState.world.editableObjects.length) {
    const eo = GameState.world.editableObjects;
    const em = GameState.world.editableObjectMap;
    for (let i = eo.length - 1; i >= 0; i--) {
      if (eo[i] && typeof eo[i].id === 'string' && eo[i].id.startsWith('stpole_')) {
        if (em) em.delete(eo[i].id);
        eo.splice(i, 1);
      }
    }
    registerStreetPolesEditable();
  }
  _lastLightLevel = -1;
}

function registerStreetPolesEditable() {
  if (!_registerEditable) return;
  for (let i = 0; i < _streetPoles.length; i++) {
    const pole = _streetPoles[i];
    if (GameState.world.editableObjectMap && GameState.world.editableObjectMap.has(pole.id)) continue;
    _registerEditable({
      id: pole.id,
      kind: 'pole',
      subType: 'pole_im',
      label: pole.tone === 'sodium' ? 'Farol Montevideo (Sodio)' : 'Farol Montevideo (LED)',
      origX: pole.origX, origZ: pole.origZ, origDy: 0, origRotY: pole.origYaw, origScale: 1,
      x: pole.x, z: pole.z, dy: pole.dy, rotY: pole.yaw, scale: pole.scale,
      radius: 1.2, halfW: 0.8, halfD: 0.8, height: pole.height,
      deleted: pole.deleted, isCustom: false, isModified: false,
      poleRef: pole,
      applyTransform(nx, nz, ndy, nrot, nscale, ndel) {
        this.x = nx; this.z = nz; this.dy = ndy || 0; this.rotY = nrot || 0; this.scale = nscale || 1; this.deleted = !!ndel;
        pole.x = nx;
        pole.z = nz;
        pole.dy = this.dy;
        pole.y = _getTerrainHeight(nx, nz) + 0.30 + this.dy;
        pole.yaw = this.rotY;
        pole.scale = this.scale;
        pole.deleted = this.deleted;
        computePoleTipAndGround(pole);
        updatePoleInstanceTransforms(pole, false);
        rebuildPoleSpatialGrid();
      }
    });
  }
}

export function buildPlazaAndLandmarkPoles(plList, lpList, objModMap = null, objDelSet = null) {
  ensureAssets();
  ensurePointPool();

  if (_plazaGroup) {
    removeChunksForGroup(_plazaGroup);
    disposeObj(_plazaGroup);
    _plazaGroup = null;
  }

  _plazaGroup = new THREE.Group();
  _plazaGroup.name = 'montevideoPlazaLightsGroup';
  WORLD_ROOT.add(_plazaGroup);

  _plazaPoles.length = 0;
  const editableRecords = [];

  for (let i = 0; i < plList.length; i++) {
    const pItem = plList[i];
    const id = 'pole_' + i;
    const isDel = !!(objDelSet && objDelSet.has(id));
    const mod = objModMap ? objModMap[id] : null;
    const origX = pItem.x, origZ = pItem.z;
    const origH = pItem.sy || 5.2;
    const style = pItem.style || (origH >= 5.3 ? 'im' : 'plaza');
    const tone = pItem.tone || (style === 'im' ? 'led' : 'sodium');
    const origYaw = Number.isFinite(pItem.yaw) ? pItem.yaw : 0;

    const fx = (mod && Number.isFinite(+mod.x)) ? +mod.x : origX;
    const fz = (mod && Number.isFinite(+mod.z)) ? +mod.z : origZ;
    const fdy = (mod && Number.isFinite(+mod.dy)) ? +mod.dy : 0;
    const fy = (mod ? _getTerrainHeight(fx, fz) : pItem.y) + fdy;
    const frot = (mod && Number.isFinite(+mod.rotY)) ? +mod.rotY : origYaw;
    const fsc = (mod && Number.isFinite(+mod.scale)) ? +mod.scale : 1;

    const pole = makePoleRecord({
      id,
      x: fx,
      y: fy,
      z: fz,
      dy: fdy,
      yaw: frot,
      scale: fsc,
      height: style === 'im' ? Math.max(6.2, origH + 1.2) : Math.max(3.2, origH),
      style,
      tone,
      breakable: pItem.breakable !== false && origH >= 4.2,
      deleted: isDel
    }, i, 'pole');
    pole.origX = origX;
    pole.origZ = origZ;
    pole.origYaw = origYaw;
    _plazaPoles.push(pole);

    editableRecords.push({
      id,
      kind: 'pole',
      subType: style === 'im' ? 'pole_im' : 'pole_plaza',
      label: style === 'im' ? 'Farol Montevideo (IM)' : 'Farol de Plaza',
      origX, origZ, origDy: 0, origRotY: origYaw, origScale: 1,
      x: fx, z: fz, dy: fdy, rotY: frot, scale: fsc,
      radius: 1.2, halfW: 0.8, halfD: 0.8, height: pole.height,
      deleted: isDel, isCustom: false, isModified: !!mod,
      poleRef: pole,
      applyTransform(nx, nz, ndy, nrot, nscale, ndel) {
        this.x = nx; this.z = nz; this.dy = ndy || 0; this.rotY = nrot || 0; this.scale = nscale || 1; this.deleted = !!ndel;
        pole.x = nx;
        pole.z = nz;
        pole.dy = this.dy;
        pole.y = _getTerrainHeight(nx, nz) + this.dy;
        pole.yaw = this.rotY;
        pole.scale = this.scale;
        pole.deleted = this.deleted;
        computePoleTipAndGround(pole);
        updatePoleInstanceTransforms(pole, false);
        rebuildPoleSpatialGrid();
      }
    });
  }

  const newChunks = buildInstancedChunksForList(_plazaPoles, _plazaGroup);
  for (let i = 0; i < newChunks.length; i++) _chunks.push(newChunks[i]);
  rebuildPoleSpatialGrid();

  /* Registrar también faroles de calles como editables en Visor Aéreo */
  if (_registerEditable) {
    for (let i = 0; i < editableRecords.length; i++) _registerEditable(editableRecords[i]);
    for (let i = 0; i < _streetPoles.length; i++) {
      const pole = _streetPoles[i];
      _registerEditable({
        id: pole.id,
        kind: 'pole',
        subType: 'pole_im',
        label: pole.tone === 'sodium' ? 'Farol Montevideo (Sodio)' : 'Farol Montevideo (LED)',
        origX: pole.origX, origZ: pole.origZ, origDy: 0, origRotY: pole.origYaw, origScale: 1,
        x: pole.x, z: pole.z, dy: pole.dy, rotY: pole.yaw, scale: pole.scale,
        radius: 1.2, halfW: 0.8, halfD: 0.8, height: pole.height,
        deleted: pole.deleted, isCustom: false, isModified: false,
        poleRef: pole,
        applyTransform(nx, nz, ndy, nrot, nscale, ndel) {
          this.x = nx; this.z = nz; this.dy = ndy || 0; this.rotY = nrot || 0; this.scale = nscale || 1; this.deleted = !!ndel;
          pole.x = nx;
          pole.z = nz;
          pole.dy = this.dy;
          pole.y = _getTerrainHeight(nx, nz) + 0.30 + this.dy;
          pole.yaw = this.rotY;
          pole.scale = this.scale;
          pole.deleted = this.deleted;
          computePoleTipAndGround(pole);
          updatePoleInstanceTransforms(pole, false);
          rebuildPoleSpatialGrid();
        }
      });
    }
  }
  _lastLightLevel = -1;
}

/* Fábrica visual para postes custom agregados desde el Visor Aéreo */
export function buildCustomMontevideoPoleGroup(editableId, tone = 'led') {
  const assets = ensureAssets();
  const grp = new THREE.Group();
  const cMesh = new THREE.Mesh(assets.imConcreteGeo, assets.concreteMat);
  cMesh.castShadow = true;
  cMesh.receiveShadow = true;
  cMesh.userData.editableId = editableId;
  const mMesh = new THREE.Mesh(
    tone === 'sodium' ? assets.imMetalSodiumGeo : assets.imMetalLedGeo,
    tone === 'sodium' ? assets.metalSodiumMat : assets.metalLedMat
  );
  mMesh.userData.editableId = editableId;
  const lMesh = new THREE.Mesh(assets.imLensGeo, new THREE.MeshBasicMaterial({
    color: tone === 'sodium' ? COL_SOD_LENS_ON : COL_LED_LENS_ON
  }));
  lMesh.userData.editableId = editableId;
  grp.add(cMesh, mMesh, lMesh);
  return grp;
}

/* ===== CÁLCULO DE ENCENDIDO INTELIGENTE (NOCHE + ATARDECER + TORMENTA / NIEBLA) ===== */
function smoothstep01(e0, e1, x) {
  const t = cl((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
}

export function getStreetlightActivation() {
  const { time, W } = GameState;
  const T = time && Number.isFinite(time.T) ? ((time.T % 24) + 24) % 24 : 12;

  /* Encendido automático al atardecer (~17:25..18:15) y apagado al amanecer (~06:15..06:55) */
  let nightLevel = 0;
  if (T >= 18.2 || T <= 6.2) {
    nightLevel = 1;
  } else if (T > 17.4 && T < 18.2) {
    nightLevel = smoothstep01(17.4, 18.2, T);
  } else if (T > 6.2 && T < 6.95) {
    nightLevel = 1 - smoothstep01(6.2, 6.95, T);
  }

  /* Encendido inteligente en tormenta eléctrica o niebla densa incluso de día */
  let weatherLevel = 0;
  if (W) {
    const fogAmt = smoothstep01(0.42, 0.78, W.fg || 0) * 0.88;
    const stormAmt = (W.ty === 'tormenta' ? 0.85 * Math.max(0.4, W.cl || 0) : 0)
      + smoothstep01(0.60, 0.92, (W.cl || 0) * 0.55 + (W.rn || 0) * 0.55) * 0.75;
    weatherLevel = Math.min(0.92, Math.max(fogAmt, stormAmt));
  }

  return Math.max(nightLevel, weatherLevel);
}

function evalPoleLitFactor(pole, baseLevel, elapsedSec) {
  if (pole.broken || pole.deleted || baseLevel <= 0.005) return 0;
  /* Encendido escalonado orgánico por cuadra durante el atardecer/amanecer */
  let lvl;
  if (baseLevel >= 0.995) {
    lvl = 1;
  } else {
    lvl = cl((baseLevel - 0.14 + pole.stagger) / 0.72, 0, 1);
  }
  if (lvl <= 0.01) return 0;

  /* Leve parpadeo atmosférico en ~5% de los faroles de sodio de Casabó */
  if (pole.flicker) {
    const cyc = (elapsedSec * 0.45 + pole.flickerPhase) % 9.0;
    if (cyc > 8.15 && cyc < 8.75) {
      const f = Math.sin(elapsedSec * 46.0 + pole.flickerPhase);
      if (f > 0.25) lvl *= 0.32;
    }
  }
  return lvl;
}

/* ===== FÍSICA DE POSTES DERRIBABLES ESTILO GTA ===== */
function clearFallingPoles() {
  for (let i = 0; i < _fallingPoles.length; i++) {
    const fp = _fallingPoles[i];
    if (fp.group && fp.group.parent) fp.group.parent.remove(fp.group);
  }
  _fallingPoles.length = 0;
}

export function restoreAllBrokenStreetlights() {
  clearFallingPoles();
  for (let i = 0; i < _allPoles.length; i++) {
    const p = _allPoles[i];
    if (p.broken) {
      p.broken = false;
      p._lastLit = -1;
      updatePoleInstanceTransforms(p, false);
    }
  }
  _lastLightLevel = -1;
}

function spawnFallingPoleVisual(pole, vx, vz, hitSpd) {
  const assets = ensureAssets();
  if (!_fallingGroup) return;

  /* Limitar simultáneos para no gastar memoria ni draw calls */
  while (_fallingPoles.length >= MAX_FALLING_POLES) {
    const oldest = _fallingPoles.shift();
    if (oldest.group && oldest.group.parent) oldest.group.parent.remove(oldest.group);
  }

  const grp = new THREE.Group();
  const sc = pole.scale || 1;
  const refH = pole.style === 'plaza' ? PLAZA_REF_H : IM_REF_H;
  const sy = sc * ((pole.height || refH) / refH);

  if (pole.style === 'plaza') {
    const b = new THREE.Mesh(assets.plazaPoleGeo, assets.plazaIronMat);
    const l = new THREE.Mesh(assets.plazaLensGeo, markShared(new THREE.MeshLambertMaterial({ color: 0x35393e })));
    grp.add(b, l);
  } else {
    const c = new THREE.Mesh(assets.imConcreteGeo, assets.concreteMat);
    const m = new THREE.Mesh(
      pole.tone === 'sodium' ? assets.imMetalSodiumGeo : assets.imMetalLedGeo,
      pole.tone === 'sodium' ? assets.metalSodiumMat : assets.metalLedMat
    );
    const l = new THREE.Mesh(assets.imLensGeo, markShared(new THREE.MeshLambertMaterial({ color: 0x30343a })));
    grp.add(c, m, l);
  }
  grp.scale.set(sc, sy, sc);
  grp.position.set(pole.x, pole.y, pole.z);
  _fallingGroup.add(grp);

  const dirLen = Math.hypot(vx, vz) || 1;
  const dx = vx / dirLen;
  const dz = vz / dirLen;
  const kick = cl(hitSpd * 0.52, 4.5, 16.5);

  _fallingPoles.push({
    pole,
    group: grp,
    x: pole.x,
    y: pole.y,
    z: pole.z,
    vx: dx * kick,
    vy: cl(1.4 + hitSpd * 0.14, 1.4, 4.2),
    vz: dz * kick,
    dirX: dx,
    dirZ: dz,
    yaw: pole.yaw || 0,
    fallAng: 0.08,
    fallVel: cl(1.9 + hitSpd * 0.16, 2.0, 5.2),
    spinVel: (Math.random() - 0.5) * 1.4,
    age: 0,
    bounced: false,
    settled: false
  });
}

function updateFallingPoles(dt, px, pz) {
  if (!_fallingPoles.length) return;
  for (let i = _fallingPoles.length - 1; i >= 0; i--) {
    const fp = _fallingPoles[i];
    fp.age += dt;

    /* Restaurar poste lejos del jugador tras 45s (como en GTA V) */
    const d2 = (fp.x - px) * (fp.x - px) + (fp.z - pz) * (fp.z - pz);
    if (fp.age > 45 && d2 > 135 * 135) {
      if (fp.group.parent) fp.group.parent.remove(fp.group);
      fp.pole.broken = false;
      fp.pole._lastLit = -1;
      updatePoleInstanceTransforms(fp.pole, false);
      _fallingPoles.splice(i, 1);
      continue;
    }

    if (fp.settled) continue;

    /* Integrar caída balística y volcado */
    fp.vy -= 17.5 * dt;
    fp.x += fp.vx * dt;
    fp.y += fp.vy * dt;
    fp.z += fp.vz * dt;
    fp.fallVel += 6.2 * dt;
    fp.fallAng = Math.min(Math.PI * 0.5, fp.fallAng + fp.fallVel * dt);
    fp.yaw += fp.spinVel * dt;

    const gY = _onSlab ? _onSlab(fp.x, fp.z) : fp.pole.y;
    const minY = gY + 0.14;
    if (fp.y <= minY) {
      fp.y = minY;
      if (!fp.bounced && Math.abs(fp.vy) > 1.8) {
        fp.vy = -fp.vy * 0.28;
        fp.vx *= 0.62;
        fp.vz *= 0.62;
        fp.fallVel *= 0.65;
        fp.bounced = true;
      } else {
        fp.vy = 0;
        const drag = Math.exp(-5.5 * dt);
        fp.vx *= drag;
        fp.vz *= drag;
        fp.spinVel *= drag;
      }
    }

    if (fp.fallAng >= Math.PI * 0.495 && Math.hypot(fp.vx, fp.vz) < 0.18 && Math.abs(fp.vy) < 0.05) {
      fp.fallAng = Math.PI * 0.5;
      fp.settled = true;
    }

    /* Orientar grupo: inclinación en la dirección del golpe (eje horizontal perpendicular a dirX,dirZ) */
    fp.group.position.set(fp.x, fp.y, fp.z);
    _tmpAxis.set(fp.dirZ, 0, -fp.dirX).normalize();
    _tmpQuat.setFromAxisAngle(_tmpAxis, fp.fallAng);
    _tmpMat.makeRotationY(fp.yaw);
    fp.group.quaternion.setFromRotationMatrix(_tmpMat);
    fp.group.quaternion.premultiply(_tmpQuat);
  }
}

/* Colisión sólida a pie o a baja velocidad (llamada desde hit() en physics.js) */
export function hitStreetlights(o, r) {
  if (!_poleGrid.size || GameState.G.inside >= 0) return false;
  const poleR = 0.24;
  const minR = r + poleR;
  const minR2 = minR * minR;
  const a0 = Math.floor((o.x - minR) * POLE_GRID_INV);
  const a1 = Math.floor((o.x + minR) * POLE_GRID_INV);
  const b0 = Math.floor((o.z - minR) * POLE_GRID_INV);
  const b1 = Math.floor((o.z + minR) * POLE_GRID_INV);

  let hitAny = false;
  for (let gx = a0; gx <= a1; gx++) {
    for (let gz = b0; gz <= b1; gz++) {
      const list = _poleGrid.get(gx * 4096 + gz);
      if (!list) continue;
      for (let i = 0; i < list.length; i++) {
        const p = list[i];
        if (p.broken || p.deleted) continue;
        const dx = o.x - p.x;
        const dz = o.z - p.z;
        const d2 = dx * dx + dz * dz;
        if (d2 < minR2) {
          hitAny = true;
          if (d2 > 1e-8) {
            const d = Math.sqrt(d2);
            o.x = p.x + (dx / d) * minR;
            o.z = p.z + (dz / d) * minR;
          } else {
            o.x = p.x + minR;
          }
        }
      }
    }
  }
  return hitAny;
}

/* Choque vehicular con faroles: rápido -> derriba el poste estilo GTA con chispas y apaga su luz */
export function collideVehicleWithStreetlights(v, hooks) {
  if (!_poleGrid.size || GameState.G.inside >= 0 || !v || v.bike) return false;
  const spd = Math.hypot(v.vx || 0, v.vz || 0);
  const breakThreshold = v.type === 'moto' ? 9.5 : 6.2;
  if (spd < breakThreshold) return false;

  const minR = (v.r || 1.2) + 0.28;
  const minR2 = minR * minR;
  const a0 = Math.floor((v.x - minR) * POLE_GRID_INV);
  const a1 = Math.floor((v.x + minR) * POLE_GRID_INV);
  const b0 = Math.floor((v.z - minR) * POLE_GRID_INV);
  const b1 = Math.floor((v.z + minR) * POLE_GRID_INV);

  let knocked = false;
  for (let gx = a0; gx <= a1; gx++) {
    for (let gz = b0; gz <= b1; gz++) {
      const list = _poleGrid.get(gx * 4096 + gz);
      if (!list) continue;
      for (let i = 0; i < list.length; i++) {
        const p = list[i];
        if (p.broken || p.deleted || !p.breakable) continue;
        const dx = v.x - p.x;
        const dz = v.z - p.z;
        const d2 = dx * dx + dz * dz;
        if (d2 < minR2) {
          p.broken = true;
          p._lastLit = -1;
          updatePoleInstanceTransforms(p, true);
          /* Apagar la lente y lanzar el poste caído en la dirección del vehículo */
          if (p._refs && p._refs.lensMesh) {
            p._refs.lensMesh.setColorAt(p._refs.lensIdx, COL_LENS_BROKEN);
            if (p._refs.lensMesh.instanceColor) p._refs.lensMesh.instanceColor.needsUpdate = true;
          }
          spawnFallingPoleVisual(p, v.vx || Math.sin(v.a || 0) * spd, v.vz || Math.cos(v.a || 0) * spd, spd);

          /* Frenado leve y sensación física de impacto sin clavar el auto en seco */
          const damp = (v.type === 'bus' || v.type === 'truck' || v.type === 'yukon') ? 0.93 : 0.86;
          v.vx *= damp;
          v.vz *= damp;
          v.v *= damp;
          v.pitchVel = (v.pitchVel || 0) + 0.22;

          hooks?.onCrash?.(Math.min(11, spd * 0.55));
          if (GameState.fx) {
            GameState.fx.shake = Math.min(1, (GameState.fx.shake || 0) + cl(spd / 32, 0.14, 0.42));
          }
          /* Chispas eléctricas en la base y arriba en la luminaria al cortarse el cableado */
          hooks?.spawnSparks?.(p.x, p.y + 0.75, p.z, 14, 0xffd25a);
          hooks?.spawnSparks?.(p.tipX, p.tipY - 0.1, p.tipZ, 12, p.tone === 'sodium' ? 0xff9e38 : 0xfff4d6);
          knocked = true;
        }
      }
    }
  }
  return knocked;
}

/* ===== ACTUALIZACIÓN POR FRAME: CULLING, COLORES EMISIVOS, CONOS, CHARCOS Y POOL DE LUCES REALES ===== */
export function updateStreetlights(dt, isEditorMode = false) {
  if (!_assets || !_allPoles.length) return;
  const { G, P, W, O: Opt, time } = GameState;
  const isOut = G.inside < 0;
  const perfOn = !!Opt.perf;
  const baseLevel = isOut ? getStreetlightActivation() : 0;
  const nightActive = isOut && baseLevel > 0.015;
  const elapsedSec = (time && time.elapsed) || (performance.now() * 0.001);

  /* Actualizar física de postes derribados */
  if (isOut && dt > 0) {
    updateFallingPoles(dt, P.x, P.z);
  }

  /* Ajustar opacidad global de conos volumétricos (más visibles en niebla y lluvia) y charcos en lluvia */
  const fogAmt = (W && W.fg) || 0;
  const rainAmt = (W && W.rn) || 0;
  const targetConeOp = nightActive ? cl(baseLevel * (0.055 + 0.16 * fogAmt + 0.08 * rainAmt), 0, 0.26) : 0;
  if (Math.abs(targetConeOp - _lastConeOp) > 0.004) {
    _lastConeOp = targetConeOp;
    _assets.coneMat.opacity = targetConeOp;
  }
  const targetPoolOp = nightActive ? cl(baseLevel * (0.64 + 0.28 * rainAmt), 0, 0.92) : 0;
  if (Math.abs(targetPoolOp - _lastPoolRainBoost) > 0.005) {
    _lastPoolRainBoost = targetPoolOp;
    _assets.groundPoolMat.opacity = targetPoolOp;
    _assets.haloMat.opacity = cl(baseLevel * (0.82 + 0.16 * fogAmt), 0, 0.96);
  }

  /* Actualizar colores individuales de lentes/charcos/halos en crepúsculo o faroles titilantes */
  const levelChanged = Math.abs(baseLevel - _lastLightLevel) > 0.012 || nightActive !== _lastNightActive;
  const doFlickerTick = nightActive && ((_lightUpdateFrame & 2) === 0);

  if (levelChanged || doFlickerTick) {
    _lastLightLevel = baseLevel;
    _lastNightActive = nightActive;

    for (let ci = 0; ci < _chunks.length; ci++) {
      const ch = _chunks[ci];
      if (ch.lastVis === false && !levelChanged) continue;
      let lensDirty = false;
      let poolDirty = false;
      let haloDirty = false;
      let coneDirty = false;

      const items = ch.items;
      for (let i = 0; i < items.length; i++) {
        const p = items[i];
        if (p.deleted) continue;
        if (!levelChanged && !p.flicker) continue;

        const lit = evalPoleLitFactor(p, baseLevel, elapsedSec);
        if (Math.abs(lit - p._lastLit) < 0.015) continue;
        p._lastLit = lit;

        const refs = p._refs;
        if (!refs) continue;

        /* Color de la lente */
        if (p.broken) {
          _tmpCol.copy(COL_LENS_BROKEN);
        } else if (lit <= 0.01) {
          _tmpCol.copy(p.tone === 'sodium' ? COL_LENS_OFF_SOD : COL_LENS_OFF_LED);
        } else if (p.tone === 'sodium') {
          /* Calentamiento realista de lámpara de sodio: arranca rojizo-anaranjado y pasa a dorado ámbar */
          const warmT = cl(lit * 1.4, 0, 1);
          _tmpCol.copy(COL_LENS_OFF_SOD).lerp(COL_SOD_WARMUP, Math.min(1, lit * 2.2)).lerp(COL_SOD_LENS_ON, warmT);
        } else {
          _tmpCol.copy(COL_LENS_OFF_LED).lerp(COL_LED_LENS_ON, lit);
        }
        refs.lensMesh.setColorAt(refs.lensIdx, _tmpCol);
        lensDirty = true;

        /* Intensidad individual del charco de luz, halo y cono */
        const basePool = p.tone === 'sodium' ? COL_SOD_POOL : COL_LED_POOL;
        const baseHalo = p.tone === 'sodium' ? COL_SOD_HALO : COL_LED_HALO;
        _tmpCol.copy(basePool).multiplyScalar(lit);
        refs.poolMesh.setColorAt(refs.poolIdx, _tmpCol);
        poolDirty = true;

        _tmpCol.copy(baseHalo).multiplyScalar(lit);
        refs.haloMesh.setColorAt(refs.haloIdx, _tmpCol);
        refs.coneMesh.setColorAt(refs.coneIdx, _tmpCol);
        haloDirty = true;
        coneDirty = true;
      }

      if (lensDirty) {
        for (let m = 0; m < ch.meshes.length; m++) {
          if (ch.meshes[m].instanceColor) ch.meshes[m].instanceColor.needsUpdate = true;
        }
      }
      if (poolDirty || haloDirty) {
        for (let m = 0; m < ch.nightMeshes.length; m++) {
          if (ch.nightMeshes[m].instanceColor) ch.nightMeshes[m].instanceColor.needsUpdate = true;
        }
      }
      if (coneDirty) {
        for (let m = 0; m < ch.coneMeshes.length; m++) {
          if (ch.coneMeshes[m].instanceColor) ch.coneMeshes[m].instanceColor.needsUpdate = true;
        }
      }
    }
  }

  /* Frustum + distance culling por chunks */
  const maxD = isEditorMode ? Math.max(420, Cam.far || 950) : (perfOn ? 155 : Math.max(210, (Cam.far || 320) * 0.92));
  const shadowD = perfOn ? 0 : 62;
  const wantCones = nightActive && !perfOn && targetConeOp > 0.012;

  for (let ci = 0; ci < _chunks.length; ci++) {
    const ch = _chunks[ci];
    const dx = ch.cx - P.x, dz = ch.cz - P.z;
    const d2 = dx * dx + dz * dz;
    const lim = maxD + ch.r;
    const vis = isOut && (isEditorMode || (d2 < lim * lim && FrustumCull.intersects(ch.cx, ch.cy, ch.cz, ch.r)));
    if (ch.lastVis !== vis) {
      ch.lastVis = vis;
      for (let m = 0; m < ch.meshes.length; m++) ch.meshes[m].visible = vis;
    }
    const nVis = vis && nightActive;
    if (ch.lastNightVis !== nVis) {
      ch.lastNightVis = nVis;
      for (let m = 0; m < ch.nightMeshes.length; m++) ch.nightMeshes[m].visible = nVis;
    }
    const cVis = nVis && wantCones && (isEditorMode || d2 < (135 + ch.r) * (135 + ch.r));
    if (ch.lastConeVis !== cVis) {
      ch.lastConeVis = cVis;
      for (let m = 0; m < ch.coneMeshes.length; m++) ch.coneMeshes[m].visible = cVis;
    }
    const cast = vis && shadowD > 0 && d2 < (shadowD + ch.r) * (shadowD + ch.r);
    if (ch.lastCast !== cast) {
      ch.lastCast = cast;
      for (let m = 0; m < ch.castMeshes.length; m++) ch.castMeshes[m].castShadow = cast;
    }
  }

  /* Pool dinámico de luces reales PointLight en los faroles más cercanos al jugador / cámara */
  const maxPool = perfOn ? REAL_LIGHT_POOL_PERF : REAL_LIGHT_POOL_MAX;
  if (!nightActive) {
    for (let i = 0; i < _pointPool.length; i++) {
      if (_pointPool[i].visible) _pointPool[i].visible = false;
      if (_pointPool[i].intensity !== 0) _pointPool[i].intensity = 0;
    }
    _lightUpdateFrame++;
    return;
  }

  /* Foco ligeramente adelantado hacia donde mira la cámara para iluminar siempre el camino por delante */
  let focusX = P.x;
  let focusZ = P.z;
  if (Cam) {
    Cam.getWorldDirection(SCRATCH.dv);
    const lookBias = isEditorMode ? 24 : (P.veh ? 18 : 10);
    focusX = P.x + SCRATCH.dv.x * lookBias;
    focusZ = P.z + SCRATCH.dv.z * lookBias;
  }

  const searchR = perfOn ? 50 : 76;
  const searchR2 = searchR * searchR;
  const gx0 = Math.floor((focusX - searchR) * POLE_GRID_INV);
  const gx1 = Math.floor((focusX + searchR) * POLE_GRID_INV);
  const gz0 = Math.floor((focusZ - searchR) * POLE_GRID_INV);
  const gz1 = Math.floor((focusZ + searchR) * POLE_GRID_INV);

  _nearCands.length = 0;
  for (let gx = gx0; gx <= gx1; gx++) {
    for (let gz = gz0; gz <= gz1; gz++) {
      const list = _poleGrid.get(gx * 4096 + gz);
      if (!list) continue;
      for (let i = 0; i < list.length; i++) {
        const p = list[i];
        if (p.broken || p.deleted) continue;
        const dx = p.tipX - focusX;
        const dz = p.tipZ - focusZ;
        const d2 = dx * dx + dz * dz;
        if (d2 < searchR2) {
          _nearCands.push({ p, d2 });
        }
      }
    }
  }
  _nearCands.sort((a, b) => a.d2 - b.d2);

  let used = 0;
  const fadeStart = searchR * 0.66;
  for (let i = 0; i < _nearCands.length && used < maxPool; i++) {
    const { p, d2 } = _nearCands[i];
    const lit = evalPoleLitFactor(p, baseLevel, elapsedSec);
    if (lit <= 0.02) continue;

    const d = Math.sqrt(d2);
    const distFade = d > fadeStart ? cl(1 - (d - fadeStart) / (searchR - fadeStart), 0, 1) : 1;
    const pl = _pointPool[used++];
    if (!pl.visible) pl.visible = true;
    pl.position.set(p.tipX, p.tipY - 0.35, p.tipZ);

    const targetHex = p.tone === 'sodium' ? COL_SOD_POINT : COL_LED_POINT;
    if (pl.userData._hex !== targetHex) {
      pl.userData._hex = targetHex;
      pl.color.setHex(targetHex);
    }
    const baseIntensity = p.style === 'plaza'
      ? 11.0
      : (p.tone === 'sodium' ? 16.5 : 18.0);
    pl.distance = p.style === 'plaza' ? 22 : (p.height >= 8.0 ? 31 : 27);
    pl.intensity = baseIntensity * lit * distFade;
  }

  for (let i = used; i < _pointPool.length; i++) {
    if (_pointPool[i].visible) _pointPool[i].visible = false;
    if (_pointPool[i].intensity !== 0) _pointPool[i].intensity = 0;
  }
  _lightUpdateFrame++;
}
