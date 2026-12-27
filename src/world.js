/* ===== src/world2.js — Mundo 2: Casabó en relieve, rutas sinuosas y Fortaleza en la cima del Cerro ===== */
import { invalidatePerfCull } from './perfCull.js';
import {
  GameState, SCRATCH, P_, N, O, LIM_EXT, DEALERSHIP_BI, DEALERSHIP_BJ, MANSION_BI, MANSION_BJ, MX, MZ, SX0, SZ0, PERSON_SCALE, DX, DZ,
  rnd, pick, currentWeekday, ownsFlashlight, registerResetHandler
} from './state.js';
import {
  R, S, Cam, WORLD_ROOT, INTERIORS_ROOT, hemi, sun, plight, iL, sk, cD, cN, cS,
  M, winMat, lampMat, hl, peuGlow, rg, markShared, disposeObj,
  UNIT_BOX, UNIT_BOX_GROUND, UNIT_CYL, UNIT_CYL_6, UNIT_SPH, UNIT_CONE,
  GraphicsController, FrustumCull, onGraphicsApply, mkPoints, GPU
} from './graphics.js';
import { HOUSE_DEFS, HOUSE_BY_ID, HOUSE_INTERIOR_DEFS } from './housesData.js';
import { TREE_DEFS, TREE_BY_ID, resolveTreeDef, pickWeightedTreeId } from './treesData.js';
import {
  getMapOverrides, createSeededRng, sampleEditableRoute,
  signedDistToBase2D, buildConcreteBaseGroup, getBaseCentroidAndBounds, deepClone
} from './mapOverrides.js';
import {
  makeAsphaltTexture, makeSidewalkCurbTexture, makeSidewalkTileTexture,
  makeDashedYellowLineTexture, makeWhiteEdgeLineTexture, makeZebraPaintTexture, makeStormDrainTexture,
  makeGravelTexture
} from './roadTextures.js';
import {
  initStreetlightsSystem, rebuildStreetLampMeshes, buildPlazaAndLandmarkPoles,
  buildCustomMontevideoPoleGroup, updateStreetlights, getStreetlightActivation
} from './streetlights.js';
import {
  rebuildTerminalCerroComplex, terminalCerroComplexSurfaceY, updateTerminalCerroNightGlow
} from './terminalCerroComplex.js';
import {
  buildViceParking, viceParkingSurfaceY, updateViceParkingNightGlow, VICE_PARKING_CONFIG
} from './viceParking.js';
import { initWeather, updateWeather, getWeatherState } from './weather.js';
import {
  OFFROAD_PENINSULA_POLY, OFFROAD_GRAVEL_ROAD, OFFROAD_FENCE_PTS,
  OFFROAD_NPC_ANCHOR, OFFROAD_BOOTH_SPOT, OFFROAD_TRACK_WIDTH,
  OFFROAD_TRACK_LOOP, OFFROAD_TRACK_LENGTH, OFFROAD_START_LINE,
  OFFROAD_GRID_SLOTS, OFFROAD_RAMPS, OFFROAD_BERMS,
  offroadPeninsulaSignedDist, getOffroadReliefOffset, getOffroadRampElevation,
  getOffroadRampLongHeight, getOffroadBermElevation, getOffroadBermInfo,
  isPointInOffroadSculptFootprint, getOffroadSurfaceAt, sampleOffroadLoopAtDist
} from './offroadCircuitData.js';

let _editorMode = false;
let _inLandmarkGroup = false;
let _cachedRoadTex = null;
let _baseTerrainPads = [];
let _liveConcreteBases = [];
let _worldObjectFactory = null;

export function setWorldEditorMode(on) {
  _editorMode = !!on;
  if (_editorMode) {
    for (let i = 0; i < _landmarkCullList.length; i++) {
      const e = _landmarkCullList[i];
      if (!e.deleted) {
        e.outer.visible = true;
        e.lastVis = true;
      }
    }
  }
}

let _curRoot = WORLD_ROOT;
let _say = () => {};
let _sms = () => {};
let _fade = fn => fn();
let _invalidateHG = () => {};
let _personFn = null;

const _topDay = new THREE.Color(0x1a56b8);
const _topNight = new THREE.Color(0x020512);
const _topSunset = new THREE.Color(0x282756);
const _wxOvercastDay = new THREE.Color(0x7c8a98);
const _wxOvercastNight = new THREE.Color(0x090f1d);
const _wxFogDay = new THREE.Color(0xb6c6d4);
const _wxFogNight = new THREE.Color(0x111a28);
const _wxFlashCol = new THREE.Color(0xdcebff);
const _wxTarget = new THREE.Color();
const _skyTop = new THREE.Color();
const _zombiePlaneBg = new THREE.Color(0x0a0d12);

export const worldRefs = {
  road: null,
  terrain: null,
  hills: null,
  FER: null,
  cls: [],
  sn: null,
  moon: null,
  st: null,
  skyDome: null,
  skyUniforms: null,
  seaWaterUniforms: null,
  lintLight: null,
  stadiumLights: [],
  feriaRads: [],
  mansion: null,
  uHouse: null,
  dealership: null,
  dealershipStar: null,
  dealershipLights: [],
  dealershipGravel: null,
  offroadCircuitGroup: null,
  offroadTrafficLight: null,
  offroadLights: [],
  armoryLights: [],
  armory: null,
  terminalLights: [],
  terminal: null,
  terminalCerroLights: [],
  terminalCerro: null,
  terminalCerroMockup: null,
  houseInteriors: {},
  houseInteriorLights: {},
  houseGlassMats: [],
  houseInstancedMeshes: [],
  treeInstancedMeshes: [],
  zombiePlaneGroup: null,
  zombiePlaneLights: [],
  graffitiMesh: null,
  clutterMesh: null,
  lighthouseBeacon: null,
  labels: [],
  roadTerrainGroup: null,
  basesGroup: null,
  customObjectsGroup: null,
  houseTemplates: {},
  treeTemplates: {},
  editableObjectGroups: new Map()
};

const VC_DZ = 192; /* Desplazamiento base de Villa del Cerro (+Z) */
const BEACH_DZ = VC_DZ + 144; /* Extensión Sur (+144 m = +3 manzanas): Rambla/Playa en z = 504 */
const RAMBLA_ROAD_Z = 168 + BEACH_DZ; /* 504: Calle costera Rambla Suiza / Playa del Cerro */
export const WORLD_BOUNDS = { minX: -250, maxX: 645, minZ: -330, maxZ: Math.max(296 + BEACH_DZ, 675) };
let _worldFrame = 0;
let _labelsTrack = false;
let _batching = false;
const _boxBatches = { extCast: [], extNo: [], intNo: [] };

/* Registro de chunks espaciales para frustum/distance/shadow culling de InstancedMeshes */
const WORLD_CHUNK_SIZE = 96;
const WORLD_CHUNK_INV = 1 / WORLD_CHUNK_SIZE;
const _worldChunks = [];
const _worldChunkMap = new Map();

/* Batching + frustum/distance/shadow culling para landmarks movibles (buildMovableLandmark) */
const _landmarkCullList = [];
const _landmarkInstMat = markShared(new THREE.MeshLambertMaterial({ color: 0xffffff }));
const _UNIT_CYL_18 = markShared(new THREE.CylinderGeometry(1, 1, 1, 18));
const _lmBox = new THREE.Box3();
const _lmSphere = new THREE.Sphere();

/* Pool compartido de PointLights para landmarks (1 en móvil, 2 en escritorio; fijo visible=!perf para no recompilar al manejar) */
const IS_MOBILE_WORLD = typeof navigator !== 'undefined' && (
  (navigator.maxTouchPoints || 0) > 0 || /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '')
);
const LANDMARK_POINT_POOL_SIZE = IS_MOBILE_WORLD ? 1 : 2;
const _landmarkPointPool = [];
const _landmarkPointSources = [];
let _landmarkPoolVisible = false;

function addLandmarkPointSource(x, y, z, color, intensity, distance, decay, activeRange) {
  const src = {
    x, y, z, origX: x, origY: y, origZ: z,
    color, intensity, distance, decay, activeRange,
    deleted: false
  };
  _landmarkPointSources.push(src);
  return src;
}

function batchStaticLandmarkMeshes(inner) {
  const plainBuckets = new Map();
  const exactBuckets = new Map();
  const children = inner.children;
  for (let i = 0; i < children.length; i++) {
    const m = children[i];
    if (!m || !m.isMesh || m.isInstancedMesh || m.isSkinnedMesh) continue;
    if (!m.visible || m.children.length > 0) continue;
    if (m.userData && m.userData.noBatch) continue;
    const mat = m.material;
    if (!mat || Array.isArray(mat) || !m.geometry) continue;
    const cs = m.castShadow ? 1 : 0;
    const rs = m.receiveShadow ? 1 : 0;
    if (mat.userData && mat.userData.isPlainLambert) {
      const key = m.geometry.uuid + '|' + cs + '|' + rs;
      let list = plainBuckets.get(key);
      if (!list) { list = []; plainBuckets.set(key, list); }
      list.push(m);
    } else {
      const key = m.geometry.uuid + '|' + mat.uuid + '|' + cs + '|' + rs;
      let list = exactBuckets.get(key);
      if (!list) { list = []; exactBuckets.set(key, list); }
      list.push(m);
    }
  }
  const flushBuckets = (buckets, useInstanceColor) => {
    for (const list of buckets.values()) {
      if (list.length < 2) continue;
      const first = list[0];
      const mat = useInstanceColor ? _landmarkInstMat : first.material;
      const im = new THREE.InstancedMesh(first.geometry, mat, list.length);
      im.castShadow = first.castShadow;
      im.receiveShadow = first.receiveShadow;
      for (let i = 0; i < list.length; i++) {
        const o = list[i];
        o.updateMatrix();
        im.setMatrixAt(i, o.matrix);
        if (useInstanceColor) im.setColorAt(i, o.material.color);
        inner.remove(o);
      }
      im.instanceMatrix.needsUpdate = true;
      if (useInstanceColor && im.instanceColor) im.instanceColor.needsUpdate = true;
      if (typeof im.computeBoundingBox === 'function') im.computeBoundingBox();
      if (typeof im.computeBoundingSphere === 'function') im.computeBoundingSphere();
      im.frustumCulled = true;
      inner.add(im);
    }
  };
  flushBuckets(plainBuckets, true);
  flushBuckets(exactBuckets, false);
}

function computeLandmarkCullBounds(entry) {
  const o = entry.outer;
  o.updateMatrixWorld(true);
  _lmBox.setFromObject(o);
  const ox = o.position.x, oy = o.position.y, oz = o.position.z;
  const minR = entry.baseRadius * Math.abs(o.scale.x || 1) + 6;
  if (!_lmBox.isEmpty() && Number.isFinite(_lmBox.min.x)) {
    entry.minX = Math.min(_lmBox.min.x, ox - minR);
    entry.minY = _lmBox.min.y;
    entry.minZ = Math.min(_lmBox.min.z, oz - minR);
    entry.maxX = Math.max(_lmBox.max.x, ox + minR);
    entry.maxY = _lmBox.max.y;
    entry.maxZ = Math.max(_lmBox.max.z, oz + minR);
    _lmBox.min.set(entry.minX, entry.minY, entry.minZ);
    _lmBox.max.set(entry.maxX, entry.maxY, entry.maxZ);
    _lmBox.getBoundingSphere(_lmSphere);
    entry.cx = _lmSphere.center.x;
    entry.cy = _lmSphere.center.y;
    entry.cz = _lmSphere.center.z;
    entry.r = _lmSphere.radius + 2;
  } else {
    entry.cx = ox;
    entry.cy = oy + 4;
    entry.cz = oz;
    entry.r = minR;
    entry.minX = ox - minR; entry.maxX = ox + minR;
    entry.minY = oy - 2; entry.maxY = oy + 18;
    entry.minZ = oz - minR; entry.maxZ = oz + minR;
  }
  entry.lastVis = null;
  entry.lastCast = null;
}

function attachAsyncLandmarkMesh(landmarkId, mesh, castShadow) {
  mesh.userData.editableId = landmarkId;
  const outer = worldRefs.editableObjectGroups.get(landmarkId);
  const entry = outer && outer.userData ? outer.userData._cullEntry : null;
  if (!entry) return;
  if (castShadow && entry.castMeshes.indexOf(mesh) < 0) {
    entry.castMeshes.push(mesh);
    if (entry.lastCast !== null) mesh.castShadow = entry.lastCast;
  }
  computeLandmarkCullBounds(entry);
}

function registerWorldChunkMesh(gx, gz, mesh, minX, minY, minZ, maxX, maxY, maxZ, baseCastShadow, isClutter = false) {
  if (_inLandmarkGroup) return;
  const key = gx + ',' + gz;
  let ch = _worldChunkMap.get(key);
  if (!ch) {
    ch = {
      minX: Infinity, minY: Infinity, minZ: Infinity,
      maxX: -Infinity, maxY: -Infinity, maxZ: -Infinity,
      cx: 0, cy: 0, cz: 0, radius: 1,
      meshes: [],
      castMeshes: [],
      nonCastMeshes: [],
      lastMain: null,
      lastVis: null,
      lastCast: null,
      lastPerf: null
    };
    _worldChunkMap.set(key, ch);
    _worldChunks.push(ch);
  }
  if (minX < ch.minX) ch.minX = minX;
  if (minY < ch.minY) ch.minY = minY;
  if (minZ < ch.minZ) ch.minZ = minZ;
  if (maxX > ch.maxX) ch.maxX = maxX;
  if (maxY > ch.maxY) ch.maxY = maxY;
  if (maxZ > ch.maxZ) ch.maxZ = maxZ;
  ch.cx = (ch.minX + ch.maxX) * 0.5;
  ch.cy = (ch.minY + ch.maxY) * 0.5;
  ch.cz = (ch.minZ + ch.maxZ) * 0.5;
  ch.radius = Math.hypot(ch.maxX - ch.cx, ch.maxY - ch.cy, ch.maxZ - ch.cz);
  mesh.userData.isSpatialChunk = !isClutter;
  if (isClutter) mesh.userData.isClutter = true;
  ch.meshes.push(mesh);
  if (baseCastShadow) ch.castMeshes.push(mesh);
  else ch.nonCastMeshes.push(mesh);
  ch.lastMain = null;
  ch.lastVis = null;
  ch.lastCast = null;
  ch.lastPerf = null;
}

function expandChunkBounds(chunkKey, x, y, z, pad = 14) {
  if (!chunkKey) return;
  const ch = _worldChunkMap.get(chunkKey);
  if (!ch) return;
  let dirty = false;
  if (x - pad < ch.minX) { ch.minX = x - pad; dirty = true; }
  if (x + pad > ch.maxX) { ch.maxX = x + pad; dirty = true; }
  if (y - pad < ch.minY) { ch.minY = y - pad; dirty = true; }
  if (y + pad > ch.maxY) { ch.maxY = y + pad; dirty = true; }
  if (z - pad < ch.minZ) { ch.minZ = z - pad; dirty = true; }
  if (z + pad > ch.maxZ) { ch.maxZ = z + pad; dirty = true; }
  if (dirty) {
    ch.cx = (ch.minX + ch.maxX) * 0.5;
    ch.cy = (ch.minY + ch.maxY) * 0.5;
    ch.cz = (ch.minZ + ch.maxZ) * 0.5;
    ch.radius = Math.hypot(ch.maxX - ch.cx, ch.maxY - ch.cy, ch.maxZ - ch.cz);
    ch.lastMain = null;
    ch.lastVis = null;
  }
}

function updateWorldChunks(px, pz, perfOn, refreshFrustum = false) {
  const n = _worldChunks.length;
  const ln = _landmarkCullList.length;
  if (!n && !ln) return;
  if (refreshFrustum) FrustumCull.update(Cam);

  const camX = Cam.position.x;
  const camZ = Cam.position.z;
  const camFar = Cam.far || 330;
  const fogFar = (S.fog && S.fog.far) ? S.fog.far : camFar;
  const maxViewDist = Math.min(camFar, fogFar + 22);
  const maxViewD2 = maxViewDist * maxViewDist;
  const wantShadow = !!(R.shadowMap.enabled && sun.castShadow);
  const shRange = ((sun.shadow && sun.shadow.camera) ? Math.abs(sun.shadow.camera.right) : 50) + 8;

  for (let i = 0; i < n; i++) {
    const ch = _worldChunks[i];
    const dx = camX < ch.minX ? ch.minX - camX : (camX > ch.maxX ? camX - ch.maxX : 0);
    const dz = camZ < ch.minZ ? ch.minZ - camZ : (camZ > ch.maxZ ? camZ - ch.maxZ : 0);
    const inMain = (dx * dx + dz * dz <= maxViewD2) && FrustumCull.intersects(ch.cx, ch.cy, ch.cz, ch.radius);

    let inShadow = false;
    if (wantShadow && ch.castMeshes.length) {
      const sdx = px < ch.minX ? ch.minX - px : (px > ch.maxX ? px - ch.maxX : 0);
      const sdz = pz < ch.minZ ? ch.minZ - pz : (pz > ch.maxZ ? pz - ch.maxZ : 0);
      inShadow = sdx <= shRange && sdz <= shRange;
    }

    const perfChanged = perfOn !== ch.lastPerf;
    if (inMain !== ch.lastMain || perfChanged) {
      ch.lastMain = inMain;
      const ncs = ch.nonCastMeshes;
      for (let j = 0; j < ncs.length; j++) {
        const m = ncs[j];
        m.visible = inMain && !(perfOn && m.userData.isClutter);
      }
    }

    const castVis = inMain || inShadow;
    if (castVis !== ch.lastVis || perfChanged) {
      ch.lastVis = castVis;
      const cs = ch.castMeshes;
      for (let j = 0; j < cs.length; j++) {
        const m = cs[j];
        m.visible = castVis && !(perfOn && m.userData.isClutter);
      }
    }
    if (perfChanged) ch.lastPerf = perfOn;

    if (inShadow !== ch.lastCast) {
      ch.lastCast = inShadow;
      const cs = ch.castMeshes;
      for (let j = 0; j < cs.length; j++) {
        cs[j].castShadow = inShadow;
      }
    }
  }

  if (ln && !_editorMode) {
    const armHostile = !!(worldRefs.armory && worldRefs.armory.vendor && worldRefs.armory.vendor.hostile);
    for (let i = 0; i < ln; i++) {
      const e = _landmarkCullList[i];
      if (e.deleted) {
        if (e.outer.visible) e.outer.visible = false;
        continue;
      }
      const dxC = camX < e.minX ? e.minX - camX : (camX > e.maxX ? camX - e.maxX : 0);
      const dzC = camZ < e.minZ ? e.minZ - camZ : (camZ > e.maxZ ? camZ - e.maxZ : 0);
      const dP = Math.hypot(px - e.cx, pz - e.cz);
      const nearPlayer = dP <= e.r + 32;
      const keepVendor = armHostile && e.id === 'landmark_armory';
      const inMain = nearPlayer || keepVendor ||
        ((dxC * dxC + dzC * dzC <= maxViewD2) && FrustumCull.intersects(e.cx, e.cy, e.cz, e.r));

      let inShadow = false;
      if (wantShadow && e.castMeshes.length) {
        const sdx = px < e.minX ? e.minX - px : (px > e.maxX ? px - e.maxX : 0);
        const sdz = pz < e.minZ ? e.minZ - pz : (pz > e.maxZ ? pz - e.maxZ : 0);
        inShadow = sdx <= shRange && sdz <= shRange;
      }

      const vis = inMain || inShadow;
      if (vis !== e.lastVis) {
        e.lastVis = vis;
        e.outer.visible = vis;
      }
      if (inShadow !== e.lastCast) {
        e.lastCast = inShadow;
        const cm = e.castMeshes;
        for (let j = 0; j < cm.length; j++) {
          cm[j].castShadow = inShadow;
        }
      }
    }
  }
}

/* Fusiona múltiples sub-meshes con colores sólidos en 1 BufferGeometry indexada con vertexColors */
function mergeColoredGeometries(items) {
  let totalVerts = 0;
  let totalIndices = 0;
  for (let k = 0; k < items.length; k++) {
    const g = items[k].geom;
    if (!g.attributes.normal) g.computeVertexNormals();
    const vc = g.attributes.position.count;
    totalVerts += vc;
    totalIndices += g.index ? g.index.count : vc;
  }
  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const colors = new Float32Array(totalVerts * 3);
  const indices = totalVerts > 65535 ? new Uint32Array(totalIndices) : new Uint16Array(totalIndices);

  let vOff = 0;
  let iOff = 0;
  for (let k = 0; k < items.length; k++) {
    const { geom, color } = items[k];
    const posAttr = geom.attributes.position;
    const nrmAttr = geom.attributes.normal;
    const idxAttr = geom.index;
    const vc = posAttr.count;
    const cr = color.r, cg = color.g, cb = color.b;
    for (let i = 0; i < vc; i++) {
      const o = (vOff + i) * 3;
      positions[o]     = posAttr.getX(i);
      positions[o + 1] = posAttr.getY(i);
      positions[o + 2] = posAttr.getZ(i);
      normals[o]     = nrmAttr.getX(i);
      normals[o + 1] = nrmAttr.getY(i);
      normals[o + 2] = nrmAttr.getZ(i);
      colors[o]     = cr;
      colors[o + 1] = cg;
      colors[o + 2] = cb;
    }
    if (idxAttr) {
      const ic = idxAttr.count;
      for (let i = 0; i < ic; i++) {
        indices[iOff++] = idxAttr.getX(i) + vOff;
      }
    } else {
      for (let i = 0; i < vc; i++) {
        indices[iOff++] = vOff + i;
      }
    }
    vOff += vc;
    geom.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  merged.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  merged.setIndex(new THREE.BufferAttribute(indices, 1));
  merged.computeBoundingBox();
  merged.computeBoundingSphere();
  return merged;
}

/* ===== CONFIGURACIÓN DE TERRENO Y RUTAS DEL MUNDO 2 ===== */
const FORT_X = 124;
const FORT_Z = 216;
const FORT_Y = 53.0; /* Cima del Cerro: +100% más alta (doble de 26.5m) */
const FORT_R = 34;   /* Radio de la meseta superior de la Fortaleza */
const FORT_STAIR_Z = FORT_Z - 4; /* Escalinata de piedra Este hacia Av. José Batlle y Ordóñez */
const ROTONDA_X = -14;
const ROTONDA_Z = -8;
const ROTONDA_R = 13.5;
const FERIA_X = 12;
const FERIA_Z = -70;
const SUP_X = -46;
const SUP_Z = -56;
const MANSION_X = 288;
const MANSION_Z = 48 + VC_DZ;
const DEAL_X = -103;
const DEAL_Z = -106;
const DEAL_ROT_Y = 0.84; /* ~48° antihorario: paralelo a Bulevar Norte (frente hacia Suroeste, fondo pegado a la vereda) */
const DEAL_PATH_START_Z = -109.8; /* Mismo punto de inicio en la vereda Este de Circunvalación SO */
const DEAL_FLOOR_MIN_X = -4.85;
const DEAL_FLOOR_MAX_X = 13.85;
const DEAL_FLOOR_MIN_Z = -11.65;
const DEAL_FLOOR_MAX_Z = 18.5;
const DEAL_PARK_X = 9.2;
const ARM_X = 50;
const ARM_Z = -4;
const LICEO_X_NEW = -6;
const LICEO_Z_NEW = 134;
const RAMBLA_Y = 7.2;
const PARK_Y = 1.6;
const WATER_Y = 0.28;
const BEACH_STAIRS_X = [298, 360, 422];
const TERM_CERRO_X = 472;
const TERM_CERRO_Z = -226;
const TERM_CERRO_Y = 2.6;
const VAZ_PLAZA_X = -68;
const VAZ_PLAZA_Z = 268;
const VAZ_PLAZA_R = 8.4;
let _vazPlazaY = NaN;
const RAMBLA_GURVICH_CURVE = [
  [-166, 168], [-156, 236], [-126, 304], [-72, 368],
  [-4, 422], [74, 468], [148, 498], [216, RAMBLA_ROAD_Z]
];

/* Terrazas niveladas para edificios/complejos (se completan en initWorld con MX/MZ/DX/DZ) */
const _terrainPads = [];
/* Segmentos muestreados de la red vial sinuosa (para nivelado transversal, spawn y veredas) */
const _roadSegments = [];
const _roadSpots = [];
/* Grilla espacial 2D sobre _roadSegments para consultas O(1) en queryRoad / onSlab */
const ROAD_GRID_CELL = 16;
const ROAD_GRID_INV = 1 / ROAD_GRID_CELL;
let _rgCells = null;
let _rgMinX = 0;
let _rgMinZ = 0;
let _rgCols = 0;
let _rgRows = 0;
let _fortStairBotY = NaN;
const _rqScratch = { dist: Infinity, halfW: 0, roadY: 0, blend: 0, hasSidewalk: false, inCornerSpandrel: false };
const _rqExport = { dist: Infinity, halfW: 0, roadY: 0, blend: 0, hasSidewalk: false, inCornerSpandrel: false };
/* Configuración global de veredas 3D (cordón de cemento + baldosas de cubitos estilo Montevideo) */
const SIDEWALK_EXCLUDED_ROUTES = new Set([
  'anillo_cerro',
  'subida_cima_fortaleza',
  'acceso_fortaleza_azul',
  'empalme_fortaleza_villa',
  'tc_carril_bus',
  'tc_carril_corto',
  'tc_lazo_norte',
  'tc_acceso_castellino'
]);
const SIDEWALK_CURB_W = 0.30;    /* Borde superior plano de cemento liso */
const SIDEWALK_TILE_W = 2.20;    /* Franja de baldosas de cubitos (4 × 0.55 m) */
const SIDEWALK_TOTAL_W = 2.50;   /* Ancho total de vereda */
const SIDEWALK_TILE_SIZE = 0.55; /* Tamaño real de cada baldosa 3×3 panes */
const SIDEWALK_TILE_REPEAT_M = SIDEWALK_TILE_SIZE * 4; /* 4×4 baldosas por textura HD = 2.20 m exactos */
const SIDEWALK_CURB_JOINT_M = 1.20; /* Junta transversal del cordón cada ~1.2 m */
const SIDEWALK_CORNER_R = 2.50;  /* Radio de esquina redondeada estilo Montevideo en Villa del Cerro */
const MANSION_FENCE_R = 17.4;    /* Radio del cerco perimetral intacto de la Mansión Privada */
const RAMBLA_SOUTH_Z = 173.4 + BEACH_DZ; /* Límite Norte de la vereda de piedritas de la Rambla */
/* Cota base de la Mansión Privada (para escalinata en onSlab) */
let _mansionBaseY = 0;
/* Cota base y datos del camino de pedregullo de Los Diablos Custom */
let _dealershipBaseY = NaN;
let _dealershipGravel = null;
let _uHouseDriveY = NaN;
let _uHouseBaseY = NaN;
/* Parámetros del Bowl de Skate (hueco + relieve/rampa curva elevada al Norte) */
const BOWL_X = 475, BOWL_Z = 90.5, BOWL_RX = 6.8, BOWL_RZ = 4.4;
let _bowlRimY = 4.8;
/* Parámetros de la losa gris de la Explanada del Cerro y la Pista de Skate (para onSlab) */
const EXP_X = 492, EXP_Z = 105.5, EXP_W = 58, EXP_D = 17;
const SKATE_X = 474, SKATE_Z = 106, SKATE_W = 20, SKATE_D = 12;
let _explanadaTopY = NaN;
let _skatepadTopY = NaN;

/* Elevación progresiva del borde del bowl: empieza a ras de piso desde el SE (más atrás/izquierda visto desde la derecha) y sube por el Norte hasta el NO */
function bowlRimLift(ang) {
  let a = ang;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  const aStart = 0.32 * Math.PI;
  if (a > aStart || a < -0.86 * Math.PI) return 0;
  const t = Math.max(0, Math.min(1, (aStart - a) / (aStart + 0.68 * Math.PI)));
  const rise = t * t * (3 - 2 * t);
  const endCut = smoothstep(-0.86 * Math.PI, -0.72 * Math.PI, a);
  return 2.95 * rise * endCut;
}

function smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function sdBox(x, z, cx, cz, hx, hz) {
  const dx = Math.abs(x - cx) - hx;
  const dz = Math.abs(z - cz) - hz;
  return Math.hypot(Math.max(dx, 0), Math.max(dz, 0)) + Math.min(Math.max(dx, dz), 0);
}

function smin(a, b, k) {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}

/* Borde Este orgánico de la zona de Las Explanadas / Parque Débora Céspedes (z = -24..120) */
export function explanadaEastX(z) {
  const t = Math.max(0, Math.min(1, (z + 24) / 144));
  return 472 + 64 * Math.pow(t, 0.72) + 4.5 * Math.sin(z * 0.055 + 0.4) + 2.2 * Math.cos(z * 0.11);
}

/* Curva costera suave de Rambla José Gurvich (x = -166..216, empalma con Rambla Suiza en z = RAMBLA_ROAD_Z) */
export function ramblaCurveZ(x) {
  if (x <= -166) return 168;
  if (x >= 216) return RAMBLA_ROAD_Z;
  const pts = RAMBLA_GURVICH_CURVE;
  for (let i = 0; i < pts.length - 1; i++) {
    const x0 = pts[i][0], x1 = pts[i + 1][0];
    if (x >= x0 && x <= x1) {
      const t = (x - x0) / (x1 - x0);
      const zPrev = pts[Math.max(0, i - 1)][1];
      const z0 = pts[i][1];
      const z1 = pts[i + 1][1];
      const zNext = pts[Math.min(pts.length - 1, i + 2)][1];
      const t2 = t * t, t3 = t2 * t;
      const z = 0.5 * (
        (2 * z0) +
        (-zPrev + z1) * t +
        (2 * zPrev - 5 * z0 + 4 * z1 - zNext) * t2 +
        (-zPrev + 3 * z0 - 3 * z1 + zNext) * t3
      );
      return Math.min(RAMBLA_ROAD_Z, z);
    }
  }
  return RAMBLA_ROAD_Z;
}

/* Perfil unificado de Playa del Cerro + extensión curva hacia el oeste bajo Terminal y Rambla José Gurvich */
export function swBeachParams(x) {
  const zRoad = ramblaCurveZ(x);
  const beachFrac = smoothstep(-95, 175, x);
  const parkStart = zRoad + 15.4;
  const parkW = 8.0 + 32.6 * smoothstep(135, 224, x);
  const sandStart = parkStart + parkW;
  const sandW = 24.0 + 28.0 * beachFrac;
  const waterStart = sandStart + sandW;
  return { zRoad, beachFrac, parkStart, sandStart, waterStart };
}

/* Distancia firmada al borde orgánico de la isla (< 0 tierra firme, 0 borde bajo calles, > 0 costa rocosa y agua) */
function islandCoastDist(x, z) {
  const dCasabo = sdBox(x, z, 18, 2, 206, 186);
  const dCerro = Math.hypot(x - FORT_X, z - FORT_Z) - 112;
  const dVilla = sdBox(x, z, 338, 217, 130, 397);

  /* Expansión costera Suroeste: Parque Carlos Vaz Ferreira + Rambla José Gurvich + Terminal Playa del Cerro */
  const swXClamped = Math.max(-176, Math.min(224, x));
  const swSouthEdge = ramblaCurveZ(swXClamped) + 14.5;
  const swNorth = 100 - z;
  const swSouth = z - swSouthEdge;
  const swWest = -176 - x;
  const swEast = x - 224;
  const swMax = Math.max(swNorth, swSouth, swWest, swEast);
  const dSwPark = swMax > 0
    ? Math.hypot(Math.max(swWest, swEast, 0), Math.max(swNorth, swSouth, 0))
    : swMax;

  const zClamped = Math.max(-24, Math.min(124, z));
  const expMaxX = explanadaEastX(zClamped) + 7;
  const expCx = (452 + expMaxX) * 0.5;
  const expHx = (expMaxX - 452) * 0.5;
  const dExplanada = sdBox(x, z, expCx, 50, expHx, 74);

  /* Península Este: calle en U (2 cuadras de largo x 1 de ancho, x = 456..552, z = 120..168) */
  const dBlueU = sdBox(x, z, 509, 144, 57, 34);

  /* Expansión Noreste: Terminal del Cerro calibrada + gran playa diagonal de ómnibus + lote reservado del Banco BROU (x = 408..600, z = -288..-168) */
  const dTermCerro = sdBox(x, z, 504, -228, 114, 78);

  /* Expansión Suroeste: Península del Circuito Off-Road (it_1) + cuello de acceso de pedregullo (it_2) */
  const dOffroad = offroadPeninsulaSignedDist(x, z);
  const dOffroadNeck = sdBox(x, z, -184, 192, 16, 22);

  let d = smin(dCasabo, dCerro, 24);
  d = smin(d, dSwPark, 16);
  d = smin(d, dOffroad, 16);
  d = smin(d, dOffroadNeck, 12);
  d = smin(d, dVilla, 18);
  d = smin(d, dExplanada, 12);
  d = smin(d, dBlueU, 10);
  d = smin(d, dTermCerro, 14);

  /* Ondulaciones orgánicas en todo el contorno costero (preservando el frente limpio de Playa del Cerro y su extensión curva) */
  const isBeachFront = x > -95 && x < 466 && dOffroad > 16 && z > ramblaCurveZ(Math.max(-95, Math.min(216, x))) + 10;
  const wobbleAmp = isBeachFront ? 0.12 : 1.0;
  const wobble = wobbleAmp * (
    6.5 * Math.sin(x * 0.029 + z * 0.021 + 0.7) +
    4.2 * Math.cos(x * 0.053 - z * 0.041 + 1.4) +
    2.4 * Math.sin(x * 0.097 + z * 0.083)
  );
  return d + wobble;
}

/* Altura natural del terreno (Cerro de Montevideo + lomas + cañada), antes de nivelar terrazas */
function rawTerrainHeight(x, z) {
  /* 1. Gran Cerro de Montevideo centrado en la Fortaleza (124, 216) — +100% más grande en altura y volumen */
  const fdx = x - FORT_X;
  const fdz = z - FORT_Z;
  const fd = Math.hypot(fdx, fdz);
  const fang = Math.atan2(fdz, fdx);

  /* Meseta superior de la Fortaleza + cono elevado y macizo Sur expandido suavemente hasta la calle de la playa (z = 504) */
  let cerro = 0;
  if (fd <= FORT_R) {
    cerro = FORT_Y;
  } else {
    const ridge = 1 + 0.05 * Math.cos(fang * 3 + 0.6) + 0.03 * Math.sin(fang * 5 - 1.1);
    const southFrac = Math.max(0, fdz / Math.max(1, fd));
    const dirStretch = 1.0 + 0.14 * (fdx > 0 ? 1.0 : 0.5) + 0.10 * (fdz > 0 ? 1.0 : 0.0);
    const massifSouthBoost = 1.0 + 0.54 * southFrac * southFrac;
    const dOut = fd - FORT_R;
    const effPeak = dOut / (84 * ridge * dirStretch);
    const effMassif = dOut / (178 * ridge * dirStretch * massifSouthBoost);
    cerro = FORT_Y * (0.58 * Math.exp(-effPeak * effPeak * 1.15) + 0.42 * Math.exp(-effMassif * effMassif * 1.05));
  }

  /* 2. Promontorio del Balcón del Cerro (hombro mirador a media altura hacia el NO) */
  const bdx = x - 98;
  const bdz = z - 56;
  const bd = Math.hypot(bdx, bdz);
  const balconRidge = 2.6 * Math.exp(-(bd * bd) / (44 * 44));

  /* 3. Relieve barrial: loma oeste, terrazas norte y suave cañada diagonal */
  const westLoma = 6.8 * Math.exp(-(((x + 138) * (x + 138)) / (95 * 95) + ((z + 42) * (z + 42)) / (110 * 110)));
  const northLoma = 5.4 * Math.exp(-(((x - 28) * (x - 28)) / (115 * 115) + ((z + 152) * (z + 152)) / (62 * 62)));
  const swLoma = 4.4 * Math.exp(-(((x + 125) * (x + 125)) / (80 * 80) + ((z - 125) * (z - 125)) / (75 * 75)));

  /* Ondulación orgánica sutil */
  const waves =
    1.15 * Math.sin(x * 0.017 + 0.5) * Math.cos(z * 0.015 - 0.3) +
    0.55 * Math.sin((x + z) * 0.026) +
    0.35 * Math.cos((x - z) * 0.031 + 1.2);

  /* Cañada / valle suave que cruza el barrio desde el SO hacia el centro-norte */
  const valleyCenterX = -46 + 0.28 * z + 22 * Math.sin(z * 0.018);
  const vDist = Math.abs(x - valleyCenterX);
  const valleyCut = -2.2 * Math.exp(-(vDist * vDist) / (36 * 36)) * smoothstep(75, 130, fd);

  /* Relieve suave en Villa del Cerro (al Este, x > 205): baja gradualmente desde la ladera del Cerro */
  const villaBlend = smoothstep(200, 275, x);
  const villaBase = 2.6 + 1.6 * Math.sin(z * 0.011 + 0.4) + 1.2 * Math.exp(-((x - 245) * (x - 245)) / (120 * 120));

  /* Combinar relieve garantizando que la Fortaleza corone claramente la cima del Cerro */
  const barrioRelief = Math.max(0, 1.6 + westLoma + northLoma + swLoma + waves + valleyCut);
  const cerroBlend = smoothstep(65, 175, fd);
  let h = cerro + (barrioRelief * 0.72 * (1 - villaBlend) + villaBase * villaBlend) * cerroBlend + balconRidge * smoothstep(50, 78, fd);

  /* Garantizar pendiente descendente manejable (máx ~14°) fuera de la meseta de la Fortaleza */
  if (fd > FORT_R) {
    const maxSlopeH = Math.max(8.5, FORT_Y - (fd - FORT_R) * 0.26);
    if (h > maxSlopeH) h = maxSlopeH;
  }
  h = Math.max(0, h);

  /* Perfil costero Sur completo: Rambla José Gurvich + Rambla Suiza (z = 504, 7.2m) -> Parque (1.6m) -> Playa curva -> Agua */
  if (x > -176 && x < 492) {
    const bp = swBeachParams(x);
    const dzShore = z - bp.zRoad;
    if (dzShore > -36) {
      if (x >= 200) {
        /* Frente clásico de Villa del Cerro y Playa del Cerro (movido +144m al Sur en BEACH_DZ) */
        const zc = z - BEACH_DZ;
        const coastX = smoothstep(200, 220, x) * (1 - smoothstep(464, 492, x));
        const coastZ = smoothstep(138, 165, zc);
        const blend = coastX * coastZ;
        if (blend > 0.001) {
          let ch;
          if (zc <= 181.2) {
            ch = RAMBLA_Y;
          } else if (zc <= 183.4) {
            ch = RAMBLA_Y + (PARK_Y - RAMBLA_Y) * smoothstep(181.2, 183.4, zc);
          } else if (zc <= 224.0) {
            ch = PARK_Y;
          } else if (zc <= 276.0) {
            const u = (zc - 224.0) / 52.0;
            ch = PARK_Y * (1 - u) + 0.12 * u;
          } else {
            const u = Math.min(1, (zc - 276.0) / 50.0);
            ch = 0.12 - 1.65 * u;
          }
          h = h * (1 - blend) + ch * blend;
        }
      }
      /* Tramo Suroeste: Rambla José Gurvich y playa curva oeste (transición compacta para que el Cerro llegue hasta la calle) */
      if (x < 224) {
        const dOffSw = offroadPeninsulaSignedDist(x, z);
        const swEastFade = 1 - smoothstep(200, 224, x);
        const swWestFade = smoothstep(-174, -156, x);
        const roadShelfZ = smoothstep(-22, -3, dzShore);
        const hasBeach = smoothstep(-108, -78, x) * smoothstep(-4, 22, dOffSw);
        const shelfBlend = swEastFade * swWestFade * roadShelfZ * (dzShore > 13.2 ? smoothstep(-6, 18, dOffSw) : 1.0);
        if (shelfBlend > 0.001) {
          let ch = RAMBLA_Y;
          if (hasBeach > 0.001 && dzShore > 13.2) {
            let beachH;
            if (dzShore <= 21.0) {
              beachH = RAMBLA_Y + (PARK_Y - RAMBLA_Y) * smoothstep(13.2, 21.0, dzShore);
            } else if (z <= bp.sandStart) {
              beachH = PARK_Y;
            } else if (z <= bp.waterStart) {
              const u = (z - bp.sandStart) / Math.max(1, bp.waterStart - bp.sandStart);
              beachH = PARK_Y * (1 - u) + 0.12 * u;
            } else {
              const u = Math.min(1, (z - bp.waterStart) / 48.0);
              beachH = 0.12 - 1.65 * u;
            }
            ch = RAMBLA_Y * (1 - hasBeach) + beachH * hasBeach;
          }
          h = h * (1 - shelfBlend) + ch * shelfBlend;
        }
      }
    }
  }

  /* Nivelado exacto de Parque Débora Céspedes / Las Explanadas al nivel de la calle adyacente (Calle Egipto x = 456) */
  if (x > 454 && z > -28 && z < 126) {
    const zRef = Math.max(-24, Math.min(120, z));
    const expMaxX = explanadaEastX(zRef);
    if (x < expMaxX + 12) {
      const mX = smoothstep(455, 463, x) * (1 - smoothstep(expMaxX - 2, expMaxX + 10, x));
      const mZ = smoothstep(-27, -18, z) * (1 - smoothstep(115, 125, z));
      const expBlend = mX * mZ;
      if (expBlend > 0.001) {
        const sx = 456;
        const fdxS = sx - FORT_X, fdzS = zRef - FORT_Z;
        const fdS = Math.hypot(fdxS, fdzS);
        const fangS = Math.atan2(fdzS, fdxS);
        const ridgeS = 1 + 0.05 * Math.cos(fangS * 3 + 0.6) + 0.03 * Math.sin(fangS * 5 - 1.1);
        const dirS = 1.14 + 0.10 * (fdzS > 0 ? 1.0 : 0.0);
        const dOutS = Math.max(0, fdS - FORT_R);
        const cerroS = FORT_Y * (
          0.58 * Math.exp(-Math.pow(dOutS / (84 * ridgeS * dirS), 2) * 1.15) +
          0.42 * Math.exp(-Math.pow(dOutS / (178 * ridgeS * dirS), 2) * 1.05)
        );
        const vBaseS = 2.6 + 1.6 * Math.sin(zRef * 0.011 + 0.4) + 1.2 * Math.exp(-((sx - 245) * (sx - 245)) / (120 * 120));
        const streetY = cerroS + vBaseS * smoothstep(65, 175, fdS);
        h = h * (1 - expBlend) + streetY * expBlend;
      }
    }
  }

  /* Hueco / bowl hundido de skate en la esquina SO del parque (x = 475, z = 90.5): bajar bastante la tierra para que nunca atraviese el piso del bowl */
  if (x > 465 && x < 485 && z > 84 && z < 97) {
    const bdx = (x - BOWL_X) / (BOWL_RX * 0.96);
    const bdz = (z - BOWL_Z) / (BOWL_RZ * 0.96);
    const bd = Math.hypot(bdx, bdz);
    if (bd < 1.0) {
      h -= 3.6 * (1 - smoothstep(0.62, 1.0, bd));
    }
  }

  /* Expansión Suroeste del Circuito Off-Road: plataforma costera firme (~3.85 m) + dunas suaves + rampas analíticas */
  const dOffroad = offroadPeninsulaSignedDist(x, z);
  if (dOffroad < 24) {
    const offroadMask = (1 - smoothstep(-6, 18, dOffroad)) * smoothstep(192, 232, z);
    if (offroadMask > 0.001) {
      const baseOffroadY = 3.85 + 0.35 * Math.sin(x * 0.009) * Math.cos(z * 0.008);
      h = h * (1 - offroadMask) + baseOffroadY * offroadMask;
    }
    h += getOffroadReliefOffset(x, z) + getOffroadRampElevation(x, z) + getOffroadBermElevation(x, z);
  }

  /* Borde costero orgánico alrededor de todo el mapa: bajada bajo calles -> terraza rocosa ondulada -> agua */
  const inPlayaSand = x > -95 && x < 462 && dOffroad > 14 && z > ramblaCurveZ(Math.max(-95, Math.min(216, x))) + 13.0;
  if (!inPlayaSand) {
    const cd = islandCoastDist(x, z);
    if (cd > 0) {
      const rockUndul = (
        1.15 * Math.sin(x * 0.13 + z * 0.11) +
        0.72 * Math.cos(x * 0.22 - z * 0.18 + 0.6) +
        0.42 * Math.sin((x - z) * 0.31)
      ) * smoothstep(0, 5, cd) * (1 - smoothstep(15, 28, cd));

      const seaTarget = cd < 20
        ? 1.95 * (1 - smoothstep(2, 20, cd)) + 0.26 * (1 - smoothstep(16, 22, cd))
        : 0.26 - 2.46 * smoothstep(20, 38, cd);

      const coastBlend = smoothstep(0, 14, cd);
      h = h * (1 - coastBlend) + seaTarget * coastBlend + rockUndul;
    }
  }

  return h;
}

function buildRoadSegmentGrid() {
  const n = _roadSegments.length;
  if (!n) {
    _rgCells = null;
    _rgCols = 0;
    _rgRows = 0;
    _fortStairBotY = NaN;
    return;
  }
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (let i = 0; i < n; i++) {
    const s = _roadSegments[i];
    if (s.minX < minX) minX = s.minX;
    if (s.maxX > maxX) maxX = s.maxX;
    if (s.minZ < minZ) minZ = s.minZ;
    if (s.maxZ > maxZ) maxZ = s.maxZ;
  }
  _rgMinX = Math.floor(minX * ROAD_GRID_INV);
  _rgMinZ = Math.floor(minZ * ROAD_GRID_INV);
  const maxCX = Math.floor(maxX * ROAD_GRID_INV);
  const maxCZ = Math.floor(maxZ * ROAD_GRID_INV);
  _rgCols = maxCX - _rgMinX + 1;
  _rgRows = maxCZ - _rgMinZ + 1;
  const cells = new Array(_rgCols * _rgRows);
  for (let i = 0; i < n; i++) {
    const s = _roadSegments[i];
    const x0 = Math.floor(s.minX * ROAD_GRID_INV) - _rgMinX;
    const x1 = Math.floor(s.maxX * ROAD_GRID_INV) - _rgMinX;
    const z0 = Math.floor(s.minZ * ROAD_GRID_INV) - _rgMinZ;
    const z1 = Math.floor(s.maxZ * ROAD_GRID_INV) - _rgMinZ;
    for (let cz = z0; cz <= z1; cz++) {
      const rowOff = cz * _rgCols;
      for (let cx = x0; cx <= x1; cx++) {
        const idx = rowOff + cx;
        let bucket = cells[idx];
        if (!bucket) {
          bucket = [];
          cells[idx] = bucket;
        }
        bucket.push(s);
      }
    }
  }
  _rgCells = cells;
  _fortStairBotY = getTerrainHeight(FORT_X + 52.5, FORT_STAIR_Z) + 0.14;
}

function getRoadCell(x, z) {
  if (!_rgCells) return null;
  const cx = Math.floor(x * ROAD_GRID_INV) - _rgMinX;
  if (cx < 0 || cx >= _rgCols) return null;
  const cz = Math.floor(z * ROAD_GRID_INV) - _rgMinZ;
  if (cz < 0 || cz >= _rgRows) return null;
  return _rgCells[cz * _rgCols + cx] || null;
}

/* Consulta suave a la red vial: O(1) vía grilla espacial y cero alocaciones por llamada */
function queryRoadInto(x, z, out) {
  const list = _rgCells ? getRoadCell(x, z) : _roadSegments;
  if (!list || !list.length) {
    out.dist = Infinity;
    out.halfW = 0;
    out.roadY = 0;
    out.blend = 0;
    out.hasSidewalk = false;
    out.inCornerSpandrel = false;
    return out;
  }

  const inMansionInner =
    Math.abs(x - MANSION_X) < MANSION_FENCE_R - 0.1 &&
    Math.abs(z - MANSION_Z) < MANSION_FENCE_R - 0.1;

  let bestEdge = Infinity;
  let bestDist = Infinity;
  let bestHalfW = 0;
  let bestY = 0;
  let bestHasSw = false;
  let bestIsVc = false;
  let bestRt = '';
  let bestUx = 0;
  let bestUz = 0;
  let crossEdge = Infinity;
  let sumW = 0;
  let sumY = 0;
  let maxBlend = 0;

  for (let i = 0; i < list.length; i++) {
    const s = list[i];
    if (x < s.minX || x > s.maxX || z < s.minZ || z > s.maxZ) continue;
    const dx = s.dx;
    const dz = s.dz;
    const l2 = s.lenSq;
    let t = l2 > 1e-6 ? ((x - s.x0) * dx + (z - s.z0) * dz) / l2 : 0;
    if (t < 0) t = 0;
    else if (t > 1) t = 1;
    const px = s.x0 + t * dx;
    const pz = s.z0 + t * dz;
    const d2 = (x - px) * (x - px) + (z - pz) * (z - pz);
    const d = Math.sqrt(d2);
    const edge = d - s.hw;
    const segY = s.y0 + t * s.dy;

    let segSw = s.hasSidewalk && !inMansionInner;
    if (segSw && s.isRotonda) {
      const rdx = x - ROTONDA_X;
      const rdz = z - ROTONDA_Z;
      if (rdx * rdx + rdz * rdz < ROTONDA_R * ROTONDA_R) segSw = false;
    } else if (segSw && s.isRambla && z >= RAMBLA_SOUTH_Z) {
      segSw = false;
    } else if (segSw && s.rtName === 'rambla_gurvich' && x > 208 && z >= RAMBLA_SOUTH_Z) {
      segSw = false;
    }

    if (edge < bestEdge) {
      if (
        bestRt &&
        bestRt !== s.rtName &&
        bestHasSw &&
        Math.abs(bestUx * s.ux + bestUz * s.uz) < 0.45 &&
        bestEdge < crossEdge
      ) {
        crossEdge = bestEdge;
      }
      bestEdge = edge;
      bestDist = d;
      bestHalfW = s.hw;
      bestY = segY;
      bestHasSw = segSw;
      bestIsVc = s.isVcGrid;
      bestRt = s.rtName;
      bestUx = s.ux;
      bestUz = s.uz;
    } else if (
      bestRt &&
      bestRt !== s.rtName &&
      segSw &&
      Math.abs(bestUx * s.ux + bestUz * s.uz) < 0.45 &&
      edge < crossEdge
    ) {
      crossEdge = edge;
    }

    if (d2 < s.outerSq) {
      const flatHalf = segSw ? s.flatHalf : (s.hw + 1.2);
      const b = 1 - smoothstep(flatHalf, s.outer, d);
      if (b > maxBlend) maxBlend = b;
      const w = (b * b) / (d2 + 1.0);
      sumW += w;
      sumY += segY * w;
    }
  }

  let inCornerSpandrel = false;
  if (
    bestHasSw &&
    bestEdge > 0.05 &&
    bestEdge < SIDEWALK_CORNER_R &&
    crossEdge > 0 &&
    crossEdge < SIDEWALK_CORNER_R &&
    (Math.abs(x - MANSION_X) > 20.5 || Math.abs(z - MANSION_Z) > 20.5)
  ) {
    const crR = bestIsVc ? SIDEWALK_CORNER_R : 1.85;
    if (bestEdge < crR && crossEdge < crR) {
      const dr1 = crR - bestEdge;
      const dr2 = crR - crossEdge;
      if (dr1 * dr1 + dr2 * dr2 > crR * crR) {
        inCornerSpandrel = true;
      }
    }
  }

  out.dist = bestDist;
  out.halfW = bestHalfW;
  out.roadY = sumW > 1e-6 ? sumY / sumW : bestY;
  out.blend = maxBlend;
  out.hasSidewalk = bestHasSw;
  out.inCornerSpandrel = inCornerSpandrel;
  return out;
}

export function queryRoad(x, z) {
  return queryRoadInto(x, z, _rqExport);
}

/* Altura final del terreno en (x, z): nivela al 100% la calzada transversalmente para que nada se atraviese */
export function getTerrainHeight(x, z) {
  if (x > 1500) return 0;

  let rqBlend = 0;
  let rqRoadY = 0;
  if (_roadSegments.length) {
    const rq = queryRoadInto(x, z, _rqScratch);
    rqBlend = rq.blend;
    rqRoadY = rq.roadY;
    if (rqBlend >= 1) return rqRoadY;
  }

  let h = rawTerrainHeight(x, z);

  /* Nivelado suave en las terrazas de complejos/edificios principales y bases de cemento */
  for (let i = 0; i < _terrainPads.length; i++) {
    const p = _terrainPads[i];
    if (p.baseRef) {
      const sd = signedDistToBase2D(x, z, p.baseRef);
      if (sd <= 0) {
        if (p.blend > 0) h = p.y;
      } else if (sd < p.blend) {
        const w = 1 - smoothstep(0, p.blend, sd);
        h = h * (1 - w) + p.y * w;
      }
      continue;
    }
    if (p.circular) {
      const d = Math.hypot(x - p.x, z - p.z) - p.rx;
      if (d <= 0) {
        if (p.blend > 0) h = p.y;
      } else if (d < p.blend) {
        const w = 1 - smoothstep(0, p.blend, d);
        h = h * (1 - w) + p.y * w;
      }
      continue;
    }
    const ax = Math.abs(x - p.x);
    const az = Math.abs(z - p.z);
    if (ax <= p.rx && az <= p.rz) {
      if (p.blend > 0) h = p.y;
    } else {
      const ex = ax > p.rx ? ax - p.rx : 0;
      const ez = az > p.rz ? az - p.rz : 0;
      if (ex < p.blend && ez < p.blend) {
        const d = Math.hypot(ex, ez);
        if (d < p.blend) {
          const w = 1 - smoothstep(0, p.blend, d);
          h = h * (1 - w) + p.y * w;
        }
      }
    }
  }

  /* Calzada 100% nivelada transversalmente sobre toda la calle y transición suave al entorno */
  if (rqBlend > 0.0001) {
    h = h * (1 - rqBlend) + rqRoadY * rqBlend;
  }

  return h;
}

function flushBoxBatches() {
  const flush = (list, root, cast, receive) => {
    if (!list.length) return null;
    const sharedMat = markShared(new THREE.MeshLambertMaterial());
    const d = SCRATCH.dummy;
    const c = SCRATCH.col;
    d.rotation.set(0, 0, 0);

    if (root === WORLD_ROOT && list.length > 24) {
      const buckets = new Map();
      for (let i = 0; i < list.length; i++) {
        const o = list[i];
        const gx = Math.floor(o.x * WORLD_CHUNK_INV);
        const gz = Math.floor(o.z * WORLD_CHUNK_INV);
        const key = gx + ',' + gz;
        let b = buckets.get(key);
        if (!b) {
          b = { gx, gz, items: [] };
          buckets.set(key, b);
        }
        b.items.push(o);
      }
      for (const b of buckets.values()) {
        const items = b.items;
        const m = new THREE.InstancedMesh(UNIT_BOX, sharedMat, items.length);
        let minX = Infinity, minY = Infinity, minZ = Infinity;
        let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
        for (let i = 0; i < items.length; i++) {
          const o = items[i];
          d.position.set(o.x, o.y, o.z);
          d.scale.set(o.sx, o.sy, o.sz);
          d.updateMatrix();
          m.setMatrixAt(i, d.matrix);
          m.setColorAt(i, c.set(o.c));
          const hx = o.sx * 0.5, hy = o.sy * 0.5, hz = o.sz * 0.5;
          if (o.x - hx < minX) minX = o.x - hx;
          if (o.x + hx > maxX) maxX = o.x + hx;
          if (o.y - hy < minY) minY = o.y - hy;
          if (o.y + hy > maxY) maxY = o.y + hy;
          if (o.z - hz < minZ) minZ = o.z - hz;
          if (o.z + hz > maxZ) maxZ = o.z + hz;
        }
        m.castShadow = cast;
        m.receiveShadow = receive;
        m.frustumCulled = false;
        root.add(m);
        registerWorldChunkMesh(b.gx, b.gz, m, minX, minY, minZ, maxX, maxY, maxZ, cast, false);
      }
      list.length = 0;
      return null;
    }

    const m = new THREE.InstancedMesh(UNIT_BOX, sharedMat, list.length);
    for (let i = 0; i < list.length; i++) {
      const o = list[i];
      d.position.set(o.x, o.y, o.z);
      d.scale.set(o.sx, o.sy, o.sz);
      d.updateMatrix();
      m.setMatrixAt(i, d.matrix);
      m.setColorAt(i, c.set(o.c));
    }
    m.castShadow = cast;
    m.receiveShadow = receive;
    m.frustumCulled = false;
    root.add(m);
    list.length = 0;
    return m;
  };
  flush(_boxBatches.extCast, WORLD_ROOT, true, true);
  flush(_boxBatches.extNo, WORLD_ROOT, false, true);
  flush(_boxBatches.intNo, INTERIORS_ROOT, false, false);
}

/* Altura de piso para jugador, vehículos y física (pasada única sin duplicar queryRoad ni _terrainPads) */
export function onSlab(x, z, refY = null) {
  if (x > 1500) return 0;

  /* Estacionamiento Vice City multi-planta (4 pisos + 3 rampas zig-zag + rampa de salto azotea) */
  const vpY = viceParkingSurfaceY(x, z, refY);
  if (vpY !== null) return vpY;

  /* Complejo 3D Terminal del Cerro + Zona Alta (+1.2 m) + Gradas + Escalera + Azotea Hospital */
  const tcY = terminalCerroComplexSurfaceY(x, z, refY);
  if (tcY !== null) return tcY;

  /* Piso y rampa del tráiler Off-Road cuando la rampa está abierta */
  const trY = GameState.hooks?.getOffroadTrailerFloorY?.(x, z, refY);
  if (trY !== null && trY !== undefined) return trY;

  /* Escalinata y pórtico frontal de la Mansión Privada (orientada hacia -Z / Norte) */
  const mdx = Math.abs(x - MANSION_X);
  const mlz = MANSION_Z - z;
  if (mdx <= 4.2 && mlz >= 0 && mlz <= 3.6) return _mansionBaseY + 0.75;
  if (mdx <= 2.8 && mlz >= 3.525 && mlz <= 4.275) return _mansionBaseY + 0.56;
  if (mdx <= 3.1 && mlz >= 4.175 && mlz <= 4.925) return _mansionBaseY + 0.38;

  /* Quinta Calle en U (entrada de cemento + rampa de cordón + piso garage + patio + pileta) */
  if (!Number.isNaN(_uHouseBaseY)) {
    const uhp = GameState.world.uHousePos;
    const ux = uhp ? uhp.x : 508;
    const uz = uhp ? uhp.z : 144;
    if (Math.abs(x - ux) <= 30 && Math.abs(z - uz) <= 20) {
      const rot = (uhp && uhp.rotY) || 0;
      const dx = x - ux;
      const dz = z - uz;
      const cs = Math.cos(-rot), sn = Math.sin(-rot);
      const lx = dx * cs - dz * sn;
      const lz = dx * sn + dz * cs;
      /* Rampa de cordón de entrada de cemento (asfalto z=-18.8 -> vereda/entrada z=-16.4) */
      if (lx >= -13.9 && lx <= -6.5 && lz >= -18.8 && lz < -16.4) {
        const t = (lz - (-18.8)) / 2.4;
        return _uHouseBaseY + 0.14 + 0.20 * t;
      }
      /* Entrada de cemento plana */
      if (lx >= -13.9 && lx <= -6.5 && lz >= -16.4 && lz <= -6.1) {
        return _uHouseBaseY + 0.34;
      }
      /* Umbral suave al piso epóxico del garage */
      if (lx >= -13.9 && lx <= -6.5 && lz > -6.1 && lz < -5.5) {
        const t = (lz - (-6.1)) / 0.6;
        return _uHouseBaseY + 0.34 + 0.035 * t;
      }
      /* Piso interior del garage doble */
      if (lx >= -13.86 && lx <= -6.54 && lz >= -5.5 && lz <= 4.16) {
        return _uHouseBaseY + 0.375;
      }
      /* Sendero peatonal de losas flotantes */
      if (lx >= -4.85 && lx <= -2.15 && lz >= -16.25 && lz <= -6.1) {
        return _uHouseBaseY + 0.34;
      }
      /* Pileta (piso de venecitas bajo nivel del agua) */
      if (lx >= 14.4 && lx <= 24.4 && lz >= -6.2 && lz <= -1.2) {
        return _uHouseBaseY + 0.23;
      }
      /* Galería trasera, deck de madera, solárium y quincho */
      if ((lx >= -6.4 && lx <= 9.6 && lz >= 6.8 && lz <= 10.2) ||
          (lx >= 8.8 && lx <= 13.2 && lz >= 1.4 && lz <= 10.2) ||
          (lx >= 8.8 && lx <= 27.6 && lz >= -9.2 && lz <= 1.6) ||
          (lx >= 13.2 && lx <= 26.4 && lz >= 2.2 && lz <= 10.2)) {
        return _uHouseBaseY + 0.40;
      }
    }
  }

  /* Terraza rotada, rampita de acceso y bajada de vereda de Los Diablos Custom */
  if (_dealershipGravel) {
    const dg = _dealershipGravel;
    const dx = x - dg.cx, dz = z - dg.cz;
    const lx = dx * dg.cos - dz * dg.sin;
    const lz = dx * dg.sin + dz * dg.cos;
    if (lx >= DEAL_FLOOR_MIN_X - 0.05 && lx <= DEAL_FLOOR_MAX_X + 0.05 && lz >= DEAL_FLOOR_MIN_Z - 0.05 && lz <= DEAL_FLOOR_MAX_Z + 0.05) {
      return dg.yEast;
    }
    if (lx >= DEAL_FLOOR_MIN_X - dg.rampLen && lx <= DEAL_FLOOR_MIN_X + 0.08 && Math.abs(lz - dg.gateLocalZ) <= dg.pathHalfW + 0.08) {
      const u = Math.max(0, Math.min(1, (lx - (DEAL_FLOOR_MIN_X - dg.rampLen)) / Math.max(0.1, dg.rampLen)));
      const sx = dg.cx + (DEAL_FLOOR_MIN_X - dg.rampLen) * dg.cos + lz * dg.sin;
      const sz = dg.cz - (DEAL_FLOOR_MIN_X - dg.rampLen) * dg.sin + lz * dg.cos;
      const y0 = getTerrainHeight(sx, sz);
      return y0 + (dg.yEast - y0) * u + 0.012;
    }
    if (x >= dg.xSw - 0.10 && x <= dg.xSw + dg.swBlendLen && Math.abs(z - dg.startZ) <= dg.pathHalfW + 0.20) {
      const t = smoothstep(0, dg.swBlendLen, Math.max(0, x - dg.xSw));
      const th = getTerrainHeight(x, z);
      return dg.ySw * (1 - t) + th * t + 0.01;
    }
  }

  /* Escaleras suaves de bajada desde la Rambla de ladrillos al parque verde de la Playa del Cerro */
  if (z >= 181.0 + BEACH_DZ && z <= 192.8 + BEACH_DZ) {
    for (let si = 0; si < BEACH_STAIRS_X.length; si++) {
      if (Math.abs(x - BEACH_STAIRS_X[si]) <= 2.6) {
        const t = Math.max(0, Math.min(1, (z - (181.2 + BEACH_DZ)) / 11.4));
        return (RAMBLA_Y + 0.14) * (1 - t) + PARK_Y * t;
      }
    }
  }
  /* Vereda de piedritas y cemento de la Rambla del Cerro */
  if (x >= 210 && x <= 464 && z >= 173.4 + BEACH_DZ && z <= 181.6 + BEACH_DZ) {
    return RAMBLA_Y + 0.14;
  }
  /* Cancha azul de fútbol/básquet en la zona verde oeste (al pie del Cerro) */
  if (x >= 261 && x <= 291 && z >= 194.5 + BEACH_DZ && z <= 211.5 + BEACH_DZ) {
    return PARK_Y + 0.12;
  }

  /* Escalinata de piedra Este de la Fortaleza (desde Av. José Batlle y Ordóñez hasta el bastión) */
  if (x >= FORT_X + 31.5 && x <= FORT_X + 52.5 && Math.abs(z - FORT_STAIR_Z) <= 2.9) {
    const t = Math.max(0, Math.min(1, (x - (FORT_X + 32.0)) / 20.0));
    const botY = Number.isNaN(_fortStairBotY)
      ? (getTerrainHeight(FORT_X + 52.5, FORT_STAIR_Z) + 0.14)
      : _fortStairBotY;
    return (FORT_Y + 0.2) * (1 - t) + botY * t;
  }

  /* Hitbox completa del Bowl de Skate: interior curvo + rampa elevada Norte + plataforma perimetral sellada */
  if (x >= BOWL_X - 10.6 && x <= BOWL_X + 10.6 && z >= BOWL_Z - 6.6 && z <= BOWL_Z + 6.6) {
    const dx = (x - BOWL_X) / BOWL_RX;
    const dz = (z - BOWL_Z) / BOWL_RZ;
    const bd = Math.hypot(dx, dz);
    const ang = Math.atan2(dz, dx);
    const lift = bowlRimLift(ang);
    if (bd <= 1.02) {
      let f = 0;
      if (bd > 0.96) f = 0.92 + 0.08 * ((bd - 0.96) / 0.06);
      else if (bd > 0.87) f = 0.62 + 0.30 * ((bd - 0.87) / 0.09);
      else if (bd > 0.72) f = 0.24 + 0.38 * ((bd - 0.72) / 0.15);
      else if (bd > 0.52) f = 0.24 * ((bd - 0.52) / 0.20);
      const botY = _bowlRimY - 1.8;
      const topY = _bowlRimY + 0.14 + lift;
      return botY + (topY - botY) * f;
    }
    if (bd <= 1.44 && lift > 0.02) {
      return _bowlRimY + lift + 0.14;
    }
    return _bowlRimY + 0.14;
  }

  /* Piso gris de la Explanada del Cerro y base de la Pista de Skate */
  if (!Number.isNaN(_explanadaTopY) &&
      x >= EXP_X - EXP_W * 0.5 && x <= EXP_X + EXP_W * 0.5 &&
      z >= EXP_Z - EXP_D * 0.5 && z <= EXP_Z + EXP_D * 0.5) {
    if (!Number.isNaN(_skatepadTopY) &&
        x >= SKATE_X - SKATE_W * 0.5 && x <= SKATE_X + SKATE_W * 0.5 &&
        z >= SKATE_Z - SKATE_D * 0.5 && z <= SKATE_Z + SKATE_D * 0.5) {
      return _skatepadTopY;
    }
    return _explanadaTopY;
  }

  /* Meseta de la Fortaleza en la cima del Cerro */
  if (Math.abs(x - FORT_X) <= FORT_R && Math.abs(z - FORT_Z) <= FORT_R) {
    return FORT_Y + 0.2;
  }

  /* Consulta vial única: sobre calzada/vereda (blend === 1) evita rawTerrainHeight y _terrainPads */
  const inMansionFence =
    Math.abs(x - MANSION_X) <= MANSION_FENCE_R &&
    Math.abs(z - MANSION_Z) <= MANSION_FENCE_R;
  let rqDist = Infinity;
  let rqHalfW = 0;
  let rqBlend = 0;
  /* Bases de cemento editables (piso caminable y manejable en el juego y visor) */
  if (_liveConcreteBases.length) {
    for (let bi = 0; bi < _liveConcreteBases.length; bi++) {
      const cb = _liveConcreteBases[bi];
      if (x < cb.minX || x > cb.maxX || z < cb.minZ || z > cb.maxZ) continue;
      if (signedDistToBase2D(x, z, cb.base) <= 0.05) {
        return cb.topY;
      }
    }
  }

  let rqRoadY = 0;
  let rqHasSidewalk = false;
  let rqInCornerSpandrel = false;
  if (_roadSegments.length) {
    const rq = queryRoadInto(x, z, _rqScratch);
    rqDist = rq.dist;
    rqHalfW = rq.halfW;
    rqBlend = rq.blend;
    rqRoadY = rq.roadY;
    rqHasSidewalk = rq.hasSidewalk;
    rqInCornerSpandrel = rq.inCornerSpandrel;
    if (rqBlend >= 1) {
      if (rqDist <= rqHalfW || rqInCornerSpandrel) return rqRoadY + 0.14;
      if (rqHasSidewalk && !inMansionFence && rqDist <= rqHalfW + 2.55) {
        const curbT = rqDist < rqHalfW + 0.14 ? (rqDist - rqHalfW) / 0.14 : 1;
        return rqRoadY + 0.14 + 0.16 * curbT;
      }
      if (!rqHasSidewalk && !inMansionFence && rqDist <= rqHalfW + 3.2) return rqRoadY + 0.2;
    }
  }

  let h = rqBlend >= 1 ? rqRoadY : rawTerrainHeight(x, z);
  let insidePadY = NaN;
  for (let i = 0; i < _terrainPads.length; i++) {
    const p = _terrainPads[i];
    if (p.baseRef) {
      const sd = signedDistToBase2D(x, z, p.baseRef);
      if (sd <= 0) {
        if (Number.isNaN(insidePadY)) insidePadY = p.y;
        if (rqBlend < 1 && p.blend > 0) h = p.y;
      } else if (rqBlend < 1 && sd < p.blend) {
        const w = 1 - smoothstep(0, p.blend, sd);
        h = h * (1 - w) + p.y * w;
      }
      continue;
    }
    if (p.circular) {
      const d = Math.hypot(x - p.x, z - p.z) - p.rx;
      if (d <= 0) {
        if (Number.isNaN(insidePadY)) insidePadY = p.y;
        if (rqBlend < 1 && p.blend > 0) h = p.y;
      } else if (rqBlend < 1 && d < p.blend) {
        const w = 1 - smoothstep(0, p.blend, d);
        h = h * (1 - w) + p.y * w;
      }
      continue;
    }
    const ax = Math.abs(x - p.x);
    const az = Math.abs(z - p.z);
    if (ax <= p.rx && az <= p.rz) {
      if (Number.isNaN(insidePadY)) insidePadY = p.y;
      if (rqBlend < 1 && p.blend > 0) h = p.y;
    } else if (rqBlend < 1) {
      const ex = ax > p.rx ? ax - p.rx : 0;
      const ez = az > p.rz ? az - p.rz : 0;
      if (ex < p.blend && ez < p.blend) {
        const d = Math.hypot(ex, ez);
        if (d < p.blend) {
          const w = 1 - smoothstep(0, p.blend, d);
          h = h * (1 - w) + p.y * w;
        }
      }
    }
  }

  if (rqBlend > 0.0001 && rqBlend < 1) {
    h = h * (1 - rqBlend) + rqRoadY * rqBlend;
  }

  /* Si está sobre una calzada asfaltada (o esquina curva de asfalto), devuelve la cota del asfalto */
  if (rqDist <= rqHalfW || rqInCornerSpandrel) {
    return h + 0.14;
  }
  /* Vereda elevada 3D (+0.16 m sobre asfalto = +0.30 m) con bisel suave de cordón (0.14 m) */
  if (rqHasSidewalk && !inMansionFence && rqDist <= rqHalfW + 2.55) {
    const curbT = rqDist < rqHalfW + 0.14 ? (rqDist - rqHalfW) / 0.14 : 1;
    return h + 0.14 + 0.16 * curbT;
  }
  /* Banquinas clásicas (+0.20 m) solo en las 4 rutas excluidas de la Fortaleza */
  if (!rqHasSidewalk && !inMansionFence && rqDist <= rqHalfW + 3.2) {
    return h + 0.2;
  }
  if (!Number.isNaN(insidePadY)) {
    return insidePadY + 0.2;
  }
  return h;
}

export function B(w, h, d, c, x, y, z, col, cast = true) {
  if (col) GameState.world.colliders.push([x - w / 2, z - d / 2, x + w / 2, z + d / 2, y + h]);
  if (_batching) {
    const item = { x, y: y + h / 2, z, sx: w, sy: h, sz: d, c };
    if (_curRoot === INTERIORS_ROOT) _boxBatches.intNo.push(item);
    else if (cast) _boxBatches.extCast.push(item);
    else _boxBatches.extNo.push(item);
    return null;
  }
  const m = new THREE.Mesh(UNIT_BOX, M(c));
  m.scale.set(w, h, d);
  m.position.set(x, y + h / 2, z);
  m.castShadow = cast;
  m.receiveShadow = true;
  _curRoot.add(m);
  return m;
}

export function cyl(r, h, c, x, y, z, col, seg = 12) {
  const geo = seg <= 8 ? UNIT_CYL_6 : (seg <= 14 ? UNIT_CYL : _UNIT_CYL_18);
  const m = new THREE.Mesh(geo, M(c));
  if (seg <= 8) {
    m.scale.set(r * 2, h, r * 2);
    m.position.set(x, y, z);
  } else {
    m.scale.set(r, h, r);
    m.position.set(x, y + h / 2, z);
  }
  m.castShadow = true;
  _curRoot.add(m);
  if (col) GameState.world.colliders.push([x - r, z - r, x + r, z + r, y + h]);
  return m;
}

export function label(t, x, y, z, s = 1, par, track = null) {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 96;
  const g = c.getContext('2d');
  g.fillStyle = 'rgba(0,0,0,.65)';
  g.fillRect(0, 0, 512, 96);
  g.fillStyle = '#fff';
  g.font = 'bold 50px sans-serif';
  g.textAlign = 'center';
  g.fillText(t, 256, 67);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const p = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, fog: true }));
  p.position.set(x, y, z);
  p.scale.set(14 * s, 2.6 * s, 1);
  const targetParent = par || _curRoot;
  targetParent.add(p);
  const shouldTrack = track !== null ? !!track : (targetParent === WORLD_ROOT && _labelsTrack);
  if (shouldTrack) worldRefs.labels.push({ sprite: p, x, z, maxDist: s >= 1 ? 135 : 90 });
  return p;
}

function inst(geo, list, mat, cast = true, isClutter = false) {
  if (!list.length) return null;
  const sharedMat = mat || markShared(new THREE.MeshLambertMaterial());
  const d = SCRATCH.dummy;
  const c = SCRATCH.col;

  if (_curRoot === WORLD_ROOT && list.length > 24) {
    if (!geo.boundingBox) geo.computeBoundingBox();
    const bb = geo.boundingBox;
    const gEx = bb ? Math.max(Math.abs(bb.min.x), Math.abs(bb.max.x)) : 1;
    const gEz = bb ? Math.max(Math.abs(bb.min.z), Math.abs(bb.max.z)) : 1;
    const gMinY = bb ? bb.min.y : -1;
    const gMaxY = bb ? bb.max.y : 1;

    const buckets = new Map();
    for (let i = 0; i < list.length; i++) {
      const o = list[i];
      const gx = Math.floor(o.x * WORLD_CHUNK_INV);
      const gz = Math.floor(o.z * WORLD_CHUNK_INV);
      const key = gx + ',' + gz;
      let b = buckets.get(key);
      if (!b) {
        b = { gx, gz, items: [] };
        buckets.set(key, b);
      }
      b.items.push(o);
    }

    let firstMesh = null;
    for (const b of buckets.values()) {
      const items = b.items;
      const m = new THREE.InstancedMesh(geo, sharedMat, items.length);
      let minX = Infinity, minY = Infinity, minZ = Infinity;
      let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
      for (let i = 0; i < items.length; i++) {
        const o = items[i];
        const sx = o.sx || 1, sy = o.sy || 1, sz = o.sz || 1;
        d.position.set(o.x, o.y, o.z);
        d.rotation.set(o.rx || 0, o.ry || 0, o.rz || 0);
        d.scale.set(sx, sy, sz);
        d.updateMatrix();
        m.setMatrixAt(i, d.matrix);
        m.setColorAt(i, c.set(o.c));
        o._instRef = { mesh: m, index: i, chunkKey: b.gx + ',' + b.gz };
        const hr = Math.hypot(gEx * sx, gEz * sz);
        if (o.x - hr < minX) minX = o.x - hr;
        if (o.x + hr > maxX) maxX = o.x + hr;
        if (o.y + gMinY * sy < minY) minY = o.y + gMinY * sy;
        if (o.y + gMaxY * sy > maxY) maxY = o.y + gMaxY * sy;
        if (o.z - hr < minZ) minZ = o.z - hr;
        if (o.z + hr > maxZ) maxZ = o.z + hr;
      }
      m.castShadow = cast;
      m.receiveShadow = true;
      m.frustumCulled = false;
      _curRoot.add(m);
      registerWorldChunkMesh(b.gx, b.gz, m, minX, minY, minZ, maxX, maxY, maxZ, cast, isClutter);
      if (!firstMesh) firstMesh = m;
    }
    return firstMesh;
  }

  const m = new THREE.InstancedMesh(geo, sharedMat, list.length);
  for (let i = 0; i < list.length; i++) {
    const o = list[i];
    d.position.set(o.x, o.y, o.z);
    d.rotation.set(o.rx || 0, o.ry || 0, o.rz || 0);
    d.scale.set(o.sx || 1, o.sy || 1, o.sz || 1);
    d.updateMatrix();
    m.setMatrixAt(i, d.matrix);
    m.setColorAt(i, c.set(o.c));
    o._instRef = { mesh: m, index: i, chunkKey: null };
  }
  m.castShadow = cast;
  m.receiveShadow = true;
  m.frustumCulled = false;
  if (isClutter) m.userData.isClutter = true;
  _curRoot.add(m);
  return m;
}

/* Punto aleatorio sobre las nuevas rutas sinuosas (para tráfico y peatones) */
export function spot() {
  if (_roadSpots.length) {
    for (let n = 0; n < 20; n++) {
      const s = _roadSpots[(Math.random() * _roadSpots.length) | 0];
      if (Math.hypot(s.x - FORT_X, s.z - FORT_Z) > FORT_R + 6) {
        return { x: s.x, z: s.z, y: s.y, ax: s.ax, dir: s.dir };
      }
    }
  }
  return { x: ROTONDA_X + 16, z: ROTONDA_Z, y: getTerrainHeight(ROTONDA_X + 16, ROTONDA_Z), ax: false, dir: 0 };
}

export function nearP(r) {
  const P = GameState.P;
  let s;
  for (let i = 0; i < 14; i++) {
    s = spot();
    if (Math.hypot(s.x - P.x, s.z - P.z) < r) break;
  }
  return s;
}

export function setWorldVisible(v) {
  WORLD_ROOT.visible = v;
  INTERIORS_ROOT.visible = !v;
  if (!v) {
    plight.visible = false;
    plight.intensity = 0;
  }
  GraphicsController.markDirty();
  invalidatePerfCull();
}

function setStadiumLights(on) {
  const list = worldRefs.stadiumLights;
  for (let i = 0; i < list.length; i++) {
    list[i].visible = !!on;
  }
}

function setMansionInteriorLights(on) {
  const m = worldRefs.mansion;
  if (!m || !m.interiorLights) return;
  for (let i = 0; i < m.interiorLights.length; i++) {
    m.interiorLights[i].visible = !!on;
  }
}

function setHouseInteriorActive(roomId) {
  const groups = worldRefs.houseInteriors;
  const lightsMap = worldRefs.houseInteriorLights;
  for (const k in groups) {
    const active = Number(k) === roomId;
    if (groups[k]) groups[k].visible = active;
    const list = lightsMap[k];
    if (list) {
      for (let i = 0; i < list.length; i++) {
        list[i].visible = active;
      }
    }
  }
}

function setZombiePlaneActive(on) {
  if (worldRefs.zombiePlaneGroup) worldRefs.zombiePlaneGroup.visible = !!on;
  const list = worldRefs.zombiePlaneLights;
  if (list) {
    for (let i = 0; i < list.length; i++) list[i].visible = !!on;
  }
}

export function exitNow() {
  if (GameState.G.inside === 10) {
    GameState.hooks?.onExitZombiePlane?.();
  }
  GameState.G.inside = -1;
  GameState.G.lim = Math.max(LIM_EXT || 195, WORLD_BOUNDS.maxX, WORLD_BOUNDS.maxZ);
  setWorldVisible(true);
  setStadiumLights(false);
  setMansionInteriorLights(false);
  setHouseInteriorActive(-1);
  setZombiePlaneActive(false);
  if (worldRefs.mansion && worldRefs.mansion.keyLight) worldRefs.mansion.keyLight.visible = false;
  iL.intensity = 0;
  skyU();
  GraphicsController.requestShadowUpdate();
}

export function inn(d) {
  const { G, P, input, world, mansion } = GameState;
  if (G.busy) return;
  _fade(() => {
    G.out = { x: d.x, z: d.z, outA: d.outA, outX: d.outX, outZ: d.outZ };
    G.inside = d.i;
    G.lim = 1e5;
    setWorldVisible(false);
    setStadiumLights(d.i === 4);
    setMansionInteriorLights(d.i === 6);
    setHouseInteriorActive(d.i === 8 || d.i === 9 ? d.i : -1);
    setZombiePlaneActive(d.i === 10);
    if (d.i === 10) GameState.hooks?.onEnterZombiePlane?.();
    else GameState.hooks?.onExitZombiePlane?.();
    if (worldRefs.mansion && worldRefs.mansion.keyLight) {
      worldRefs.mansion.keyLight.visible = d.i === 6 && !mansion.hasKey;
    }
    sun.intensity = 0;
    hemi.intensity = 0;
    plight.intensity = 0;
    plight.visible = false;
    GraphicsController.syncSunShadowActive(false);
    const r = world.R_[d.i];
    const isHouseInt = d.i === 8 || d.i === 9;
    iL.position.set(r.x, d.i === 10 ? 12 : d.i === 7 ? 14 : d.i === 6 ? 7.5 : isHouseInt ? (d.i === 9 ? 3.8 : 3.4) : 3, 2000);
    iL.distance = d.i === 10 ? 120 : d.i === 7 ? 120 : d.i === 4 ? 85 : d.i === 6 ? 95 : d.i === 9 ? 46 : d.i === 8 ? 38 : 40;
    iL.intensity = (d.i === 10 ? 0.65 : d.i === 7 ? 1.25 : d.i === 4 ? 0.75 : d.i === 6 ? 0.85 : isHouseInt ? 0.55 : 1.1) * Math.PI;
    P.x = r.x;
    P.z = 2000 - r.d / 2 + 3.6;
    P.a = 0;
    input.camYaw = 0;
    P.y = 0;
    P.vy = 0;
    skyU();
    _say(d.n);
  });
}

export function enterRoomInstant(d, spawnOverride) {
  const { G, P, input, world, mansion } = GameState;
  if (!d) return;
  G.out = { x: d.x, z: d.z, outA: d.outA, outX: d.outX, outZ: d.outZ };
  G.inside = d.i;
  G.lim = 1e5;
  setWorldVisible(false);
  setStadiumLights(d.i === 4);
  setMansionInteriorLights(d.i === 6);
  setHouseInteriorActive(d.i === 8 || d.i === 9 ? d.i : -1);
  setZombiePlaneActive(d.i === 10);
  if (d.i === 10) GameState.hooks?.onEnterZombiePlane?.();
  else GameState.hooks?.onExitZombiePlane?.();
  if (worldRefs.mansion && worldRefs.mansion.keyLight) {
    worldRefs.mansion.keyLight.visible = d.i === 6 && !mansion.hasKey;
  }
  sun.intensity = 0;
  hemi.intensity = 0;
  plight.intensity = 0;
  plight.visible = false;
  GraphicsController.syncSunShadowActive(false);
  const r = world.R_[d.i];
  const isHouseInt = d.i === 8 || d.i === 9;
  iL.position.set(r.x, d.i === 10 ? 12 : d.i === 7 ? 14 : d.i === 6 ? 7.5 : isHouseInt ? (d.i === 9 ? 3.8 : 3.4) : 3, 2000);
  iL.distance = d.i === 10 ? 120 : d.i === 7 ? 120 : d.i === 4 ? 85 : d.i === 6 ? 95 : d.i === 9 ? 46 : d.i === 8 ? 38 : 40;
  iL.intensity = (d.i === 10 ? 0.65 : d.i === 7 ? 1.25 : d.i === 4 ? 0.75 : d.i === 6 ? 0.85 : isHouseInt ? 0.55 : 1.1) * Math.PI;
  P.x = spawnOverride && spawnOverride.x != null ? spawnOverride.x : r.x;
  P.z = spawnOverride && spawnOverride.z != null ? spawnOverride.z : (2000 - r.d / 2 + 3.6);
  P.a = spawnOverride && spawnOverride.a != null ? spawnOverride.a : 0;
  input.camYaw = P.a;
  input.camPitch = 0;
  P.y = 0;
  P.vy = 0;
  skyU();
  GraphicsController.markDirty();
  invalidatePerfCull();
}

export function getHomeDoor() {
  const { home, world } = GameState;
  const doors = world.DOORS;
  if (home && home.assigned) {
    let best = null;
    let bestD = 1e9;
    for (let i = 0; i < doors.length; i++) {
      const d = doors[i];
      if (d.modelId !== 'casa_08') continue;
      const dist = Math.hypot(d.x - home.x, d.z - home.z);
      if (dist < bestD) { bestD = dist; best = d; }
    }
    if (best && bestD < 8) return best;
  }
  for (let i = 0; i < doors.length; i++) {
    if (doors[i].modelId === 'casa_08') return doors[i];
  }
  return null;
}

export function syncHomeMarker() {
  const { home, world } = GameState;
  const doors = world.DOORS;
  for (let i = 0; i < doors.length; i++) {
    const d = doors[i];
    if (d.modelId === 'casa_08') {
      d.isPlayerHome = false;
      d.n = 'Casona Quinta de Casabó';
      d.shortLabel = 'Casona Quinta';
    }
  }
  if (!home || !home.assigned) return null;
  const hd = getHomeDoor();
  if (hd) {
    hd.isPlayerHome = true;
    hd.n = '🏠 Mi Casa · Casona Quinta';
    hd.shortLabel = '🏠 Mi Casa';
    home.x = hd.x;
    home.z = hd.z;
    home.houseX = hd.houseX != null ? hd.houseX : hd.x;
    home.houseZ = hd.houseZ != null ? hd.houseZ : hd.z;
    home.outA = hd.outA || 0;
  }
  return hd;
}

export function assignRandomHome() {
  const { home, world } = GameState;
  const candidates = [];
  for (let i = 0; i < world.DOORS.length; i++) {
    if (world.DOORS[i].modelId === 'casa_08') candidates.push(world.DOORS[i]);
  }
  if (!candidates.length) {
    home.assigned = 0;
    return null;
  }
  const chosen = candidates[(Math.random() * candidates.length) | 0];
  home.assigned = 1;
  home.x = chosen.x;
  home.z = chosen.z;
  home.houseX = chosen.houseX != null ? chosen.houseX : chosen.x;
  home.houseZ = chosen.houseZ != null ? chosen.houseZ : chosen.z;
  home.outA = chosen.outA || 0;
  home.modelId = 'casa_08';
  home.label = 'Mi Casa';
  syncHomeMarker();
  return chosen;
}

export function out() {
  const { G, P, input } = GameState;
  if (G.busy || G.inside < 0) return;
  _fade(() => {
    exitNow();
    P.x = G.out.outX != null ? G.out.outX : G.out.x;
    P.z = G.out.outZ != null ? G.out.outZ : (G.out.z - 0.5);
    P.y = onSlab(P.x, P.z);
    P.vy = 0;
    P.a = G.out.outA != null ? G.out.outA : Math.PI;
    input.camYaw = P.a;
    _say('Volviste a Casabó');
  });
}

export function dNear() {
  const { P, G, world } = GameState;
  if (P.veh || G.inside >= 0) return null;
  let best = null;
  let bestD = 2.8;
  for (let i = 0; i < world.DOORS.length; i++) {
    const d = world.DOORS[i];
    const dist = Math.hypot(P.x - d.x, P.z - d.z);
    if (dist < bestD) {
      bestD = dist;
      best = d;
    }
  }
  return best;
}

export function mansionKeyNear() {
  const { P, G, mansion } = GameState;
  const m = worldRefs.mansion;
  if (G.inside !== 6 || P.veh || mansion.hasKey || !m || !m.keyPos) return null;
  return Math.hypot(P.x - m.keyPos.x, P.z - m.keyPos.z) < 3.2 ? m.keyPos : null;
}

export function syncMansionVisuals() {
  const { G, mansion } = GameState;
  const m = worldRefs.mansion;
  if (!m) return;
  const hasDoorKey = !!mansion.hasDoorKey;
  const hasKey = !!mansion.hasKey;

  if (m.door && m.door.leafPivot) {
    m.door.leafPivot.rotation.y = hasDoorKey ? -1.08 : 0;
  }
  if (m.keyMesh) m.keyMesh.visible = !hasKey;
  if (m.keyLabel) m.keyLabel.visible = !hasKey;
  if (m.keyLight) m.keyLight.visible = (G.inside === 6) && !hasKey;
}

export function xNear() {
  const { P, G, world } = GameState;
  if (G.inside < 0) return false;
  const r = world.R_[G.inside];
  return r ? Math.hypot(P.x - r.x, P.z - (2000 - r.d / 2 + 1.5)) < 1.8 : false;
}

export function gateNear() {
  const { P, G, world } = GameState;
  if (G.inside >= 0 || P.veh) return null;
  return world.GT.find(g => Math.hypot(P.x - g.x, P.z - g.z) < 3.2) || null;
}

export function fAct() {
  const wd = currentWeekday();
  const T = GameState.time.T;
  return (wd === 6 || wd === 0) && T >= 8 && T < 14;
}

export function fSet(on) {
  const { runtime, world } = GameState;
  runtime.fOn = on ? 1 : 0;
  _invalidateHG();
  if (worldRefs.FER) worldRefs.FER.visible = !!on;
  for (const s of world.fs) {
    s.x = on ? s.fx : 1e5;
    s.z = on ? s.fz : 1e5;
  }
  for (const c of world.fc) {
    for (let i = 0; i < 4; i++) c.c[i] = on ? c.v[i] : 1e5;
  }
  for (const r of worldRefs.feriaRads) r.st = on ? 3 : 0;
  if (on) _say('🛍 ¡Abrió la feria en la plaza!');
}

/* Ciclo solar / emisivos / domo celeste / clima */
export function skyU() {
  const { G, P, time } = GameState;
  const wx = getWeatherState();
  const a = (time.T - 6) / 12 * Math.PI;
  const s = Math.sin(a);
  const d = Math.max(0, s);
  const k = Math.min(1, d * 3);
  const n = 1 - k;
  const sunset = d > 0.01 && d < 0.38 ? (1 - Math.abs(d - 0.17) / 0.21) : 0;
  sk.copy(cN).lerp(cD, k);
  if (d > 0.02 && d < 0.35) sk.lerp(cS, 0.55 * (1 - Math.abs(d - 0.17) / 0.18) * (1 - wx.skyDesat * 0.65));

  /* Tinte atmosférico del clima (nublado, lluvia, tormenta, neblina y relámpagos) */
  if (wx.skyDesat > 0.005) {
    _wxTarget.copy(_wxOvercastNight).lerp(_wxOvercastDay, k);
    sk.lerp(_wxTarget, wx.skyDesat * 0.78);
  }
  if (wx.fog > 0.15) {
    _wxTarget.copy(_wxFogNight).lerp(_wxFogDay, k);
    sk.lerp(_wxTarget, wx.fog * 0.52);
  }
  if (wx.flash > 0.005) {
    sk.lerp(_wxFlashCol, Math.min(0.62, wx.flash * 0.55));
  }

  const isZombiePlane = G.inside === 10;
  S.background = isZombiePlane ? _zombiePlaneBg : sk;
  S.fog.color.copy(isZombiePlane ? _zombiePlaneBg : sk);
  if (isZombiePlane) {
    S.fog.near = 12;
    S.fog.far = 58;
  } else {
    const fScale = wx.fogScale || 1.0;
    S.fog.near = Math.max(2, Cam.far * 0.18 * fScale);
    S.fog.far = Math.max(46, Cam.far * 0.78 * fScale);
  }
  if (worldRefs.skyDome) {
    worldRefs.skyDome.visible = !GameState.O.perf && !isZombiePlane;
  }

  if (worldRefs.skyUniforms) {
    const u = worldRefs.skyUniforms;
    _skyTop.copy(_topNight).lerp(_topDay, k);
    if (sunset > 0) _skyTop.lerp(_topSunset, sunset * 0.65);
    if (wx.skyDesat > 0.005) {
      _wxTarget.copy(_wxOvercastNight).lerp(_wxOvercastDay, k * 0.82);
      _skyTop.lerp(_wxTarget, wx.skyDesat * 0.82);
    }
    if (wx.flash > 0.005) {
      _skyTop.lerp(_wxFlashCol, Math.min(0.70, wx.flash * 0.62));
    }
    u.uTopColor.value.copy(_skyTop);
    u.uHorizonColor.value.copy(sk);
    u.uGroundColor.value.copy(sk).multiplyScalar(0.42);
    u.uSunDir.value.set(Math.cos(a) * 90, s * 100, 35).normalize();
    u.uSunGlow.value = sunset * 0.65 * (1 - wx.sunDim * 0.85);
  }

  time.night = n;
  if (Cam && sun) {
    const ind = G.inside >= 0;
    const sunMul = Math.max(0.18, 1 - wx.sunDim * 0.82);
    const hemiBase = (0.18 + 0.6 * k) * (1 - wx.rain * 0.18) + wx.flash * 0.95;
    hemi.intensity = ind ? 0 : hemiBase * Math.PI;
    sun.intensity = ind ? 0 : (Math.min(1.25, d * 2.2) * sunMul + wx.flash * 0.55) * Math.PI;
    const sx = Math.round(P.x * 0.5) * 2;
    const sz = Math.round(P.z * 0.5) * 2;
    const sy = Math.max(0, Math.round(P.y * 0.5) * 2);
    sun.position.set(sx + Math.cos(a) * 90, sy + s * 100 + 8, sz + 35);
    sun.target.position.set(sx, sy, sz);
    plight.intensity = 0;
    GraphicsController.syncSunShadowActive(!ind && sun.intensity > 0.02);
    GraphicsController.updateExposure(n, sunset * (1 - wx.sunDim * 0.6), ind);
  }
  const slOn = getStreetlightActivation();
  winMat.emissive.setRGB(n, n * 0.78, n * 0.4);
  lampMat.emissive.setRGB(slOn, slOn * 0.9, slOn * 0.6);
  /* Las ópticas de vehículos (hl, tailMat, peuGlow) se controlan por vehículo en updateVehicleLights() */
  hl.emissive.setRGB(0, 0, 0);
  peuGlow.emissive.setRGB(0, 0, 0);
  const hgm = worldRefs.houseGlassMats;
  for (let i = 0; i < hgm.length; i++) {
    hgm[i].emissive.setRGB(n * 0.72, n * 0.56, n * 0.28);
  }
}

/* Texturas procedurales */
function makeProcTextures() {
  const rn = Math.random;
  const tx = (w, f, repX, repY) => {
    const c = document.createElement('canvas');
    c.width = c.height = w;
    f(c.getContext('2d'), w);
    const t = markShared(new THREE.CanvasTexture(c));
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(repX, repY == null ? repX : repY);
    t.anisotropy = 4;
    return t;
  };
  const nz = (g, w, b, n, a) => {
    g.fillStyle = b;
    g.fillRect(0, 0, w, w);
    for (let i = 0; i < n; i++) {
      g.fillStyle = rn() < 0.5 ? `rgba(0,0,0,${a})` : `rgba(255,255,255,${a})`;
      g.fillRect(rn() * w, rn() * w, 1 + rn() * 2, 1 + rn() * 2);
    }
  };
  /* Textura neutra clara de terreno para multiplicar por vertexColors (pasto, tierra, roca del Cerro) */
  const gr = tx(128, (g, w) => {
    nz(g, w, '#d8dfd2', 3200, 0.14);
    for (let i = 0; i < 40; i++) {
      g.fillStyle = rn() < 0.5 ? 'rgba(40,55,30,0.08)' : 'rgba(255,255,245,0.08)';
      g.fillRect(rn() * w, rn() * w, 4 + rn() * 10, 2 + rn() * 6);
    }
  }, 64);
  const as = makeAsphaltTexture();
  const wl = tx(128, (g, w) => {
    nz(g, w, '#f2f2f2', 1500, 0.09);
    g.fillStyle = 'rgba(0,0,0,.055)';
    for (let y = 0; y < w; y += 16) g.fillRect(0, y, w, 1);
    for (let i = 0; i < 22; i++) {
      g.fillStyle = 'rgba(70,50,30,' + (0.03 + rn() * 0.05) + ')';
      g.fillRect(rn() * w, rn() * w, 1 + rn() * 3, 5 + rn() * 24);
    }
    g.fillStyle = 'rgba(0,0,0,.08)';
    g.fillRect(0, w - 6, w, 6);
  }, 1);

  const foliage = tx(128, (g, w) => {
    g.fillStyle = '#dde5dc';
    g.fillRect(0, 0, w, w);
    for (let i = 0; i < 260; i++) {
      const x = rn() * w, y = rn() * w;
      const rx = 3 + rn() * 7, ry = 2 + rn() * 5;
      const shade = rn();
      g.fillStyle = shade < 0.33 ? 'rgba(255,255,255,0.28)' : shade < 0.68 ? 'rgba(20,45,18,0.16)' : 'rgba(60,95,45,0.14)';
      g.save();
      g.translate(x, y);
      g.rotate(rn() * Math.PI);
      g.beginPath();
      g.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
      g.fill();
      g.restore();
    }
  }, 2, 2);

  const bark = tx(128, (g, w) => {
    g.fillStyle = '#dfd8d0';
    g.fillRect(0, 0, w, w);
    for (let x = 0; x < w; x += 3) {
      const d = rn();
      g.fillStyle = d < 0.45 ? 'rgba(40,25,12,0.18)' : d < 0.78 ? 'rgba(255,250,242,0.16)' : 'rgba(20,12,6,0.24)';
      g.fillRect(x, 0, 1 + rn() * 2.5, w);
    }
    for (let i = 0; i < 45; i++) {
      g.fillStyle = rn() < 0.5 ? 'rgba(25,15,8,0.22)' : 'rgba(255,255,255,0.14)';
      g.fillRect(rn() * w, rn() * w, 2 + rn() * 4, 14 + rn() * 34);
    }
    for (let i = 0; i < 18; i++) {
      g.fillStyle = 'rgba(25,15,8,0.18)';
      g.fillRect(rn() * w, rn() * w, 5 + rn() * 9, 1.5);
    }
  }, 1, 2);

  /* Texturas procedurales HD estilo Montevideo: cordón, baldosas 4×4 (9 panes), pintura vial, cebras, bocas de tormenta y pedregullo */
  const swCurb = makeSidewalkCurbTexture();
  const swTile = makeSidewalkTileTexture();
  const yellowLineTex = makeDashedYellowLineTexture();
  const whiteLineTex = makeWhiteEdgeLineTexture();
  const zebraTex = makeZebraPaintTexture();
  const drainTex = makeStormDrainTexture();
  const gravel = makeGravelTexture();

  return { gr, as, wl, foliage, bark, swCurb, swTile, yellowLineTex, whiteLineTex, zebraTex, drainTex, gravel };
}

function addRadioProp(x, y, z, st0 = 0) {
  const { world } = GameState;
  const m = new THREE.Group();
  const b = new THREE.Mesh(UNIT_BOX, M(0x263238));
  b.scale.set(0.7, 0.42, 0.26);
  b.position.y = 0.21;
  m.add(b);
  const a = new THREE.Mesh(UNIT_CYL_6, M(0xcccccc));
  a.scale.set(0.03, 0.45, 0.03);
  a.position.set(0.28, 0.4, 0);
  a.rotation.z = -0.3;
  m.add(a);
  const spkGeo = new THREE.CircleGeometry(0.11, 10);
  for (const s of [-1, 1]) {
    const c = new THREE.Mesh(spkGeo, M(0xff8f00));
    c.position.set(s * 0.17, 0.21, 0.131);
    m.add(c);
  }
  m.position.set(x, y, z);
  WORLD_ROOT.add(m);
  const r = { x, z, st: st0 || 0 };
  world.RADS.push(r);
  world.RDL.push(r);
  return r;
}

/* ===== CONSTRUCCIÓN DE LA RED VIAL SINUOSA Y TERRENO 3D ===== */
function sampleCatmullRom(ctrlPts, segsPerSpan = 8, closed = false) {
  const out = [];
  const n = ctrlPts.length;
  if (n < 2) return out;
  const getP = idx => {
    if (closed) return ctrlPts[((idx % n) + n) % n];
    return ctrlPts[Math.max(0, Math.min(n - 1, idx))];
  };
  const spans = closed ? n : n - 1;
  for (let i = 0; i < spans; i++) {
    const p0 = getP(i - 1);
    const p1 = getP(i);
    const p2 = getP(i + 1);
    const p3 = getP(i + 2);
    const steps = i === spans - 1 && !closed ? segsPerSpan + 1 : segsPerSpan;
    for (let s = 0; s < steps; s++) {
      const t = s / segsPerSpan;
      const t2 = t * t;
      const t3 = t2 * t;
      const x = 0.5 * (
        (2 * p1[0]) +
        (-p0[0] + p2[0]) * t +
        (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 +
        (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3
      );
      const z = 0.5 * (
        (2 * p1[1]) +
        (-p0[1] + p2[1]) * t +
        (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 +
        (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3
      );
      out.push({ x, z });
    }
  }
  if (closed && out.length) out.push({ x: out[0].x, z: out[0].z });
  return out;
}

/* Desvía suavemente un punto de control si cae demasiado cerca de la Mansión o Concesionaria */
function deflectFromPad(pt, pad, margin) {
  const rx = pad.rx + margin;
  const rz = pad.rz + margin;
  const dx = pt[0] - pad.x;
  const dz = pt[1] - pad.z;
  if (Math.abs(dx) < rx && Math.abs(dz) < rz) {
    const pushX = rx - Math.abs(dx);
    const pushZ = rz - Math.abs(dz);
    if (pushX < pushZ) return [pad.x + (dx >= 0 ? rx : -rx), pt[1]];
    return [pt[0], pad.z + (dz >= 0 ? rz : -rz)];
  }
  return pt;
}

/* Helper para extruir una viga 3D continua (inclinada según la pendiente real entre p0 y p1) */
function push3DBeam(posArr, idxArr, vBase, x0, y0, z0, x1, y1, z1, halfW, halfH) {
  const dx = x1 - x0, dy = y1 - y0, dz = z1 - z0;
  const hLen = Math.hypot(dx, dz);
  if (hLen < 1e-4) return vBase;
  /* Vector lateral horizontal perpendicular al tramo */
  const rx = (-dz / hLen) * halfW;
  const rz = (dx / hLen) * halfW;

  /* 4 vértices en el inicio (y0 ± halfH) y 4 en el final (y1 ± halfH) */
  const pts = [
    [x0 - rx, y0 - halfH, z0 - rz], // 0: start L-bot
    [x0 + rx, y0 - halfH, z0 + rz], // 1: start R-bot
    [x0 + rx, y0 + halfH, z0 + rz], // 2: start R-top
    [x0 - rx, y0 + halfH, z0 - rz], // 3: start L-top
    [x1 - rx, y1 - halfH, z1 - rz], // 4: end L-bot
    [x1 + rx, y1 - halfH, z1 + rz], // 5: end R-bot
    [x1 + rx, y1 + halfH, z1 + rz], // 6: end R-top
    [x1 - rx, y1 + halfH, z1 - rz]  // 7: end L-top
  ];
  for (let k = 0; k < 8; k++) posArr.push(pts[k][0], pts[k][1], pts[k][2]);

  const b = vBase;
  /* Caras: arriba, abajo, derecha, izquierda, tapas inicio/fin */
  idxArr.push(
    b + 3, b + 2, b + 6,  b + 3, b + 6, b + 7, // top
    b + 0, b + 4, b + 5,  b + 0, b + 5, b + 1, // bottom
    b + 1, b + 5, b + 6,  b + 1, b + 6, b + 2, // right
    b + 0, b + 3, b + 7,  b + 0, b + 7, b + 4, // left
    b + 0, b + 1, b + 2,  b + 0, b + 2, b + 3, // start cap
    b + 4, b + 7, b + 6,  b + 4, b + 6, b + 5  // end cap
  );
  return vBase + 8;
}

function buildCurvedRoadsAndTerrain(asTex, grTex, swCurbTex, swTileTex) {
  if (worldRefs.roadTerrainGroup) {
    disposeObj(worldRefs.roadTerrainGroup);
    worldRefs.roadTerrainGroup = null;
  }
  const rtGroup = new THREE.Group();
  rtGroup.name = 'roadTerrainGroup';
  WORLD_ROOT.add(rtGroup);
  worldRefs.roadTerrainGroup = rtGroup;

  _roadSegments.length = 0;
  _rgCells = null;
  _rgCols = 0;
  _rgRows = 0;
  _fortStairBotY = NaN;
  _roadSpots.length = 0;

  /* 1. Red vial orgánica sin cortes sobre la rotonda y con subidas continuas al Cerro */
  const rotondaPts = [];
  for (let k = 0; k < 16; k++) {
    const ang = (k / 16) * Math.PI * 2;
    rotondaPts.push([ROTONDA_X + Math.cos(ang) * ROTONDA_R, ROTONDA_Z + Math.sin(ang) * ROTONDA_R]);
  }

  const rawRoutes = [
    /* Rotonda Central de Casabó (anillo cerrado limpio) */
    { name: 'rotonda', width: 10.6, closed: true, segs: 3, pts: rotondaPts, guardrails: false },

    /* Ruta 1: Av. José Batlle y Ordóñez (anillo panorámico perimetral alrededor del Cerro de Montevideo) */
    {
      name: 'anillo_cerro',
      width: 10.2,
      closed: true,
      segs: 6,
      guardrails: false,
      pts: [
        [FORT_X,      FORT_Z - 62], /* Norte */
        [FORT_X + 34, FORT_Z - 54], /* NNE */
        [FORT_X + 54, FORT_Z - 32], /* NE (Letras de Montevideo) */
        [FORT_X + 58, FORT_Z - 4],  /* Este (Base Escalinata de Piedra) */
        [FORT_X + 50, FORT_Z + 30], /* SE */
        [FORT_X + 26, FORT_Z + 56], /* SSE */
        [FORT_X - 4,  FORT_Z + 62], /* Sur */
        [FORT_X - 36, FORT_Z + 50], /* SO */
        [FORT_X - 56, FORT_Z + 24], /* OSO */
        [FORT_X - 60, FORT_Z - 8],  /* Oeste (Continuación Ecuador) */
        [FORT_X - 50, FORT_Z - 38], /* NO (ladera rocosa) */
        [FORT_X - 26, FORT_Z - 56]  /* NNO */
      ]
    },

    /* Ruta 1B: Acceso vehicular a la cima de la Fortaleza (desde el Norte del anillo hasta el portón) */
    {
      name: 'subida_cima_fortaleza',
      width: 9.0,
      closed: false,
      segs: 8,
      guardrails: false,
      pts: [
        [FORT_X, FORT_Z - 62], [FORT_X, FORT_Z - 48], [FORT_X, FORT_Z - 34]
      ]
    },

    /* Ruta azul principal: sale de Casabó (E), bordea el Cerro por Norte -> Este -> Sur y entra al SO de anillo_cerro */
    {
      name: 'acceso_fortaleza_azul',
      width: 10.4,
      closed: false,
      segs: 10,
      guardrails: false,
      pts: [
        [52, 108],                  /* Empalme exacto en Circunvalación Casabó */
        [88, 112],                  /* Tramo Norte exterior */
        [128, 116],                 /* Norte del Cerro */
        [168, 130],                 /* Curva Noreste */
        [194, 166],                 /* Bifurcación NE hacia Villa del Cerro */
        [199, 208],                 /* Tramo Este entre el anillo y Villa del Cerro */
        [192, 250],                 /* Bajada Sureste */
        [174, 284],                 /* Curva Sur-Este */
        [142, 302],                 /* Tramo Sur exterior */
        [104, 302],                 /* Tramo Sur-Oeste */
        [88, 288],                  /* Giro hacia el Norte */
        [FORT_X - 36, FORT_Z + 50]  /* Conexión exacta al SO de anillo_cerro (88, 266) */
      ]
    },

    /* Ramal azul Este: conecta la bifurcación NE del camino azul con el borde Oeste de Villa del Cerro */
    {
      name: 'empalme_fortaleza_villa',
      width: 10.6,
      closed: false,
      segs: 8,
      guardrails: false,
      pts: [
        [194, 166],
        [206, 192],
        [216, 216]
      ]
    },

    /* Ruta 3: Avenida de Circunvalación Sur-Oeste (gran curva perimetral) */
    {
      name: 'circunvalacion_so',
      width: 12.0,
      closed: false,
      segs: 12,
      guardrails: false,
      pts: [
        [-174, -142], [-178, -62], [-168, 22], [-162, 108],
        [-118, 162], [-44, 174], [24, 156], [52, 108], [36, 48]
      ]
    },

    /* Ruta 3B: Rambla José Gurvich (avenida costera Suroeste ampliada hacia el Sur hasta empalmar con Rambla Suiza en z = 504) */
    {
      name: 'rambla_gurvich',
      width: 12.4,
      closed: false,
      segs: 10,
      guardrails: false,
      pts: [
        [-162, 108], [-166, 168], [-156, 236], [-126, 304],
        [-72, 368], [-4, 422], [74, 468], [148, 498], [216, RAMBLA_ROAD_Z]
      ]
    },

    /* Ruta 4A: Bulevar Sinuoso Norte (desde NO hasta borde Norte de la Rotonda) */
    {
      name: 'bulevar_norte',
      width: 11.8,
      closed: false,
      segs: 10,
      guardrails: false,
      pts: [
        [-142, -172], [-96, -138], [-58, -104], [-24, -48],
        [ROTONDA_X, ROTONDA_Z - ROTONDA_R]
      ]
    },

    /* Ruta 4B: Bulevar Sinuoso Sureste (desde borde Este-Sur de la Rotonda hacia el Hub y base del Cerro) */
    {
      name: 'bulevar_sureste',
      width: 11.4,
      closed: false,
      segs: 10,
      guardrails: false,
      pts: [
        [ROTONDA_X + ROTONDA_R * 0.78, ROTONDA_Z + ROTONDA_R * 0.62],
        [14, 10], [38, 26], [36, 48]
      ]
    },

    /* Ruta 5A: Avenida del Comercio Oeste (desde el Oeste pasando por el Liceo hasta borde Oeste de la Rotonda) */
    {
      name: 'comercio_oeste',
      width: 11.0,
      closed: false,
      segs: 10,
      guardrails: false,
      pts: [
        [-176, -34], [-128, -56], [-94, -52], [-48, -22],
        [ROTONDA_X - ROTONDA_R, ROTONDA_Z]
      ]
    },

    /* Ruta 5B: Avenida del Comercio Este (desde borde Este de la Rotonda hacia el Este y base Norte del Cerro) */
    {
      name: 'comercio_este',
      width: 11.0,
      closed: false,
      segs: 10,
      guardrails: false,
      pts: [
        [ROTONDA_X + ROTONDA_R, ROTONDA_Z],
        [48, -28], [104, -44], [156, -24], [174, 22], [164, 52]
      ]
    },

    /* Ruta 6: Camino de las Lomas (ruta panorámica por la cresta norte) */
    {
      name: 'camino_lomas',
      width: 10.4,
      closed: false,
      segs: 10,
      guardrails: false,
      pts: [
        [-174, -142], [-116, -162], [-44, -148], [24, -158],
        [96, -144], [156, -112], [174, -58], [156, -24]
      ]
    },

    /* Ruta 7: Avenida del Estadio y la Cañada (conecta Estadio, Plaza Oeste y borde Sur de la Rotonda) */
    {
      name: 'avenida_estadio',
      width: 10.6,
      closed: false,
      segs: 10,
      guardrails: false,
      pts: [
        [-162, 108], [-104, 102], [-78, 62], [-54, 26],
        [ROTONDA_X, ROTONDA_Z + ROTONDA_R]
      ]
    },

    /* Ruta 8: Diagonal Residencial Sur */
    {
      name: 'diagonal_sur',
      width: 9.8,
      closed: false,
      segs: 10,
      guardrails: false,
      pts: [
        [-44, 174], [-34, 118], [-14, 74], [8, 52], [36, 48]
      ]
    },

    /* Ruta 9: Conector Norte-Este (une zona Feria con Concesionaria y Mansión) */
    {
      name: 'conector_ne',
      width: 10.0,
      closed: false,
      segs: 10,
      guardrails: false,
      pts: [
        [-44, -148], [-10, -104], [46, -106], [104, -102], [156, -112]
      ]
    },

    /* === CONECTORES HACIA VILLA DEL CERRO (EXTENSIÓN ESTE) === */
    /* Conector Comercio Este -> Villa del Cerro (z = 72) */
    {
      name: 'bajada_este_cerro',
      width: 10.0,
      closed: false,
      segs: 8,
      guardrails: false,
      pts: [
        [164, 52], [190, 62], [216, 72]
      ]
    },
    /* Empalme Comercio Este -> Av. Grecia (Villa del Cerro) */
    {
      name: 'empalme_villa_centro',
      width: 11.4,
      closed: false,
      segs: 8,
      guardrails: false,
      pts: [
        [174, 22], [196, 24], [216, 24]
      ]
    },
    /* Empalme Camino de las Lomas -> Villa del Cerro Norte */
    {
      name: 'empalme_villa_norte',
      width: 10.4,
      closed: false,
      segs: 8,
      guardrails: false,
      pts: [
        [156, -112], [186, -118], [216, -120]
      ]
    },
    /* Empalme Comercio Norte-Este -> Av. Principal E-O de Villa del Cerro */
    {
      name: 'empalme_villa_grecia',
      width: 11.6,
      closed: false,
      segs: 8,
      guardrails: false,
      pts: [
        [156, -24], [186, -24], [216, -24]
      ]
    },

    /* === CUADRÍCULA CLÁSICA DE VILLA DEL CERRO (x = 216..456, z = -168..504, 5x14 manzanas) === */
    /* Avenidas y calles Norte-Sur (6 corredores ortogonales) */
    { name: 'vc_ns_0', width: 10.6, closed: false, segs: 8, guardrails: false, pts: [[216, -168], [216, -72], [216, 24], [216, 120], [216, 216], [216, 312], [216, 408], [216, 504]] },
    { name: 'vc_ns_1', width: 12.6, closed: false, segs: 8, guardrails: false, pts: [[264, -168], [264, -72], [264, 24], [264, 120], [264, 216], [264, 312], [264, 408], [264, 504]] },
    { name: 'vc_ns_2', width: 10.4, closed: false, segs: 8, guardrails: false, pts: [[312, -168], [312, -72], [312, 24], [312, 120], [312, 216], [312, 312], [312, 408], [312, 504]] },
    { name: 'vc_ns_3', width: 10.4, closed: false, segs: 8, guardrails: false, pts: [[360, -168], [360, -72], [360, 24], [360, 120], [360, 216], [360, 312], [360, 408], [360, 504]] },
    { name: 'vc_ns_4', width: 10.4, closed: false, segs: 8, guardrails: false, pts: [[408, -168], [408, -72], [408, 24], [408, 120], [408, 216], [408, 312], [408, 408], [408, 504]] },
    { name: 'vc_ns_5', width: 10.8, closed: false, segs: 8, guardrails: false, pts: [[456, -168], [456, -72], [456, 24], [456, 120], [456, 216], [456, 312], [456, 408], [456, 504]] },

    /* Calles Este-Oeste (15 corredores ortogonales hasta x = 456; vc_ew_14 es la Rambla de la Playa del Cerro en z = 504) */
    { name: 'vc_ew_0',  width: 10.4, closed: false, segs: 6, guardrails: false, pts: [[216, -168], [264, -168], [312, -168], [360, -168], [408, -168], [456, -168]] },
    { name: 'vc_ew_1',  width: 10.2, closed: false, segs: 6, guardrails: false, pts: [[216, -120], [264, -120], [312, -120], [360, -120], [408, -120], [456, -120]] },
    { name: 'vc_ew_2',  width: 10.2, closed: false, segs: 6, guardrails: false, pts: [[216, -72],  [264, -72],  [312, -72],  [360, -72],  [408, -72],  [456, -72]]  },
    { name: 'vc_ew_3',  width: 12.2, closed: false, segs: 6, guardrails: false, pts: [[216, -24],  [264, -24],  [312, -24],  [360, -24],  [408, -24],  [456, -24]]  },
    { name: 'vc_ew_4',  width: 10.6, closed: false, segs: 6, guardrails: false, pts: [[216, 24],   [264, 24],   [312, 24],   [360, 24],   [408, 24],   [456, 24]]   },
    { name: 'vc_ew_5',  width: 10.2, closed: false, segs: 6, guardrails: false, pts: [[216, 72],   [264, 72],   [312, 72],   [360, 72],   [408, 72],   [456, 72]]   },
    { name: 'vc_ew_6',  width: 10.2, closed: false, segs: 6, guardrails: false, pts: [[216, 120],  [264, 120],  [312, 120],  [360, 120],  [408, 120],  [456, 120]]  },
    { name: 'vc_ew_7',  width: 12.2, closed: false, segs: 6, guardrails: false, pts: [[216, 168],  [264, 168],  [312, 168],  [360, 168],  [408, 168],  [456, 168]]  },
    { name: 'vc_ew_8',  width: 10.6, closed: false, segs: 6, guardrails: false, pts: [[216, 216],  [264, 216],  [312, 216],  [360, 216],  [408, 216],  [456, 216]]  },
    { name: 'vc_ew_9',  width: 10.2, closed: false, segs: 6, guardrails: false, pts: [[216, 264],  [264, 264],  [312, 264],  [360, 264],  [408, 264],  [456, 264]]  },
    { name: 'vc_ew_10', width: 10.2, closed: false, segs: 6, guardrails: false, pts: [[216, 312],  [264, 312],  [312, 312],  [360, 312],  [408, 312],  [456, 312]]  },
    { name: 'vc_ew_11', width: 10.4, closed: false, segs: 6, guardrails: false, pts: [[216, 360],  [264, 360],  [312, 360],  [360, 360],  [408, 360],  [456, 360]]  },
    { name: 'vc_ew_12', width: 10.2, closed: false, segs: 6, guardrails: false, pts: [[216, 408],  [264, 408],  [312, 408],  [360, 408],  [408, 408],  [456, 408]]  },
    { name: 'vc_ew_13', width: 10.2, closed: false, segs: 6, guardrails: false, pts: [[216, 456],  [264, 456],  [312, 456],  [360, 456],  [408, 456],  [456, 456]]  },
    { name: 'vc_ew_14', width: 10.8, closed: false, segs: 6, guardrails: false, pts: [[216, 504],  [264, 504],  [312, 504],  [360, 504],  [408, 504],  [456, 504]]  },

    /* === NUEVA ZONA ESTE: CALLE EN U (2 cuadras de largo x 1 de ancho, x = 456..552, z = 120..168) === */
    { name: 'vc_u_norte', width: 10.4, closed: false, segs: 6, guardrails: false, pts: [[456, 120], [504, 120], [552, 120]] },
    { name: 'vc_u_este',  width: 10.4, closed: false, segs: 6, guardrails: false, pts: [[552, 120], [552, 144], [552, 168]] },
    { name: 'vc_u_sur',   width: 10.4, closed: false, segs: 6, guardrails: false, pts: [[456, 168], [504, 168], [552, 168]] },

    /* === EXTENSIÓN NORESTE: TERMINAL DEL CERRO (ROTADA 90° IZQ.) + CALLES REALES MONTEVIDEO + LOTE BROU (x = 408..600, z = -288..-168) === */
    /* Prolongación de Av. Dr. Carlos María Ramírez (vc_ew_0 en z = -168, calle superior de Villa del Cerro) pasando Terminal y lote BROU */
    { name: 'vc_tc_ramirez',    width: 10.4, closed: false, segs: 6, guardrails: false, pts: [[456, -168], [496, -168], [536, -168], [600, -168]] },
    /* Prolongación Norte de Calle Turquía (vc_ns_4 en x = 408) hasta Dr. Pedro Castellino (borde Oeste de la Terminal) */
    { name: 'vc_tc_turquia',    width: 10.4, closed: false, segs: 6, guardrails: false, pts: [[408, -168], [408, -228], [408, -288]] },
    /* Calle Dr. Pedro Castellino (borde Norte trasero de la playa diagonal de ómnibus y lote BROU) */
    { name: 'vc_tc_castellino', width: 10.4, closed: false, segs: 6, guardrails: false, pts: [[408, -288], [474, -288], [536, -288], [600, -288]] },
    /* Calle Ramón Tabárez (x = 536: calle real divisoria entre la Terminal del Cerro y el Banco BROU esq. Carlos María Ramírez) */
    { name: 'vc_tc_tabarez',    width: 10.4, closed: false, segs: 6, guardrails: false, pts: [[536, -168], [536, -228], [536, -288]] },
    /* Borde Este del lote reservado del Banco BROU (x = 600) */
    { name: 'vc_tc_este',       width: 10.4, closed: false, segs: 6, guardrails: false, pts: [[600, -168], [600, -228], [600, -288]] },
    /* Carril interno de andenes del Ala Larga (entra desde Ramón Tabárez, corre E->O por el borde Norte del Ala Larga y sale a Turquía) */
    {
      name: 'tc_carril_bus',
      width: 9.6,
      closed: false,
      segs: 6,
      guardrails: false,
      pts: [
        [536.0, -212.0], [517.5, -212.0], [509.48, -218.99],
        [494.66, -223.52], [465.97, -232.29], [437.28, -241.06],
        [426.35, -242.94], [423.0, -238.5], [408.0, -242.0]
      ]
    },
    /* Carril de salida/acceso por Ala Corta directo a Av. Carlos María Ramírez (conexión real con Egipto / Ramírez) */
    {
      name: 'tc_carril_corto',
      width: 9.0,
      closed: false,
      segs: 6,
      guardrails: false,
      pts: [
        [492.0, -168.0], [488.06, -176.7], [496.53, -190.27], [507.13, -202.51], [517.5, -212.0]
      ]
    },
    /* Lazo curvo perimetral Norte rodeando la playa diagonal de 8 dársenas e isletas verdes (desde Ramón Tabárez hasta curva NO/Turquía) */
    {
      name: 'tc_lazo_norte',
      width: 9.4,
      closed: false,
      segs: 6,
      guardrails: false,
      pts: [
        [536.0, -212.0], [520.0, -221.0], [519.72, -231.96], [514.85, -243.38],
        [501.49, -252.7], [478.31, -262.4], [458.7, -268.39], [442.96, -268.19],
        [431.51, -261.54], [426.09, -250.65], [423.0, -238.5]
      ]
    },
    /* Conexión directa desde el lazo Norte hacia Calle Dr. Pedro Castellino (acceso norte de líneas barriales) */
    {
      name: 'tc_acceso_castellino',
      width: 9.2,
      closed: false,
      segs: 6,
      guardrails: false,
      pts: [
        [478.31, -262.4], [474.0, -276.0], [474.0, -288.0]
      ]
    }
  ];

  /* Guardar snapshot original de rutas para poder restaurar cualquier calle individual */
  if (!GameState.world.defaultRoutes) {
    GameState.world.defaultRoutes = rawRoutes.map(rt => ({
      name: rt.name,
      width: rt.width,
      closed: !!rt.closed,
      segs: rt.segs || 8,
      guardrails: !!rt.guardrails,
      hasSidewalk: !SIDEWALK_EXCLUDED_ROUTES.has(rt.name),
      curveMode: (rt.name.startsWith('vc_') ? 'fillet' : 'spline'),
      defaultCornerRadius: 0,
      cornerRadii: {},
      pts: rt.pts.map(p => [Math.round(p[0] * 100) / 100, Math.round(p[1] * 100) / 100])
    }));
  }

  /* Aplicar overrides de calles (eliminadas, modificadas y nuevas) */
  const ov = getMapOverrides();
  const ovRoutes = ov && ov.routes ? ov.routes : { modified: {}, added: [], deleted: [] };
  const deletedRouteSet = new Set(ovRoutes.deleted || []);
  const modifiedRouteMap = ovRoutes.modified || {};
  const activeRawRoutes = [];
  const vcGridIntactSet = new Set();

  for (let i = 0; i < rawRoutes.length; i++) {
    const baseRt = rawRoutes[i];
    if (deletedRouteSet.has(baseRt.name)) continue;
    const mod = modifiedRouteMap[baseRt.name];
    if (mod && Array.isArray(mod.pts) && mod.pts.length >= 2) {
      activeRawRoutes.push({
        ...baseRt,
        ...deepClone(mod),
        name: baseRt.name,
        _isModified: true
      });
    } else {
      const defSw = !SIDEWALK_EXCLUDED_ROUTES.has(baseRt.name);
      const isVcName =
        baseRt.name.startsWith('vc_ns_') ||
        baseRt.name.startsWith('vc_ew_') ||
        baseRt.name.startsWith('vc_u_') ||
        baseRt.name.startsWith('vc_tc_');
      if (isVcName && defSw) vcGridIntactSet.add(baseRt.name);
      activeRawRoutes.push({
        ...baseRt,
        hasSidewalk: defSw,
        curveMode: isVcName ? 'fillet' : 'spline',
        defaultCornerRadius: 0,
        cornerRadii: {}
      });
    }
  }
  for (let i = 0; i < (ovRoutes.added || []).length; i++) {
    const addedRt = ovRoutes.added[i];
    if (!addedRt || !addedRt.name || !Array.isArray(addedRt.pts) || addedRt.pts.length < 2) continue;
    activeRawRoutes.push({
      width: 10.4,
      closed: false,
      segs: 8,
      guardrails: false,
      hasSidewalk: true,
      curveMode: 'fillet',
      defaultCornerRadius: 0,
      cornerRadii: {},
      ...deepClone(addedRt),
      _isCustom: true
    });
  }

  /* Proteger pads dinámicos de Mansión y Concesionaria al trazar rutas originales (respetando exactamente las editadas) */
  const dynamicPads = _terrainPads.filter(p => p.protectRoad);
  const sampledRoutes = activeRawRoutes.map(rt => {
    const safePts = (rt.closed || rt._isModified || rt._isCustom)
      ? rt.pts
      : rt.pts.map((pt, idx) => {
          /* Mantener fijos el primer y último punto para que los empalmes coincidan exacto */
          if (idx === 0 || idx === rt.pts.length - 1) return pt;
          let p = pt;
          for (const pad of dynamicPads) p = deflectFromPad(p, pad, rt.width * 0.55 + 3.5);
          return p;
        });
    const useCustomSampler = rt._isModified || rt._isCustom || rt.curveMode === 'fillet' || rt.curveMode === 'straight';
    return {
      ...rt,
      samples: useCustomSampler ? sampleEditableRoute(rt, safePts) : sampleCatmullRom(safePts, rt.segs, rt.closed)
    };
  });

  /* 2. Calcular cotas suavizadas de cada segmento vial sobre el terreno */
  const evalBasePadHeight = (x, z) => {
    let h = rawTerrainHeight(x, z);
    for (let i = 0; i < _terrainPads.length; i++) {
      const p = _terrainPads[i];
      if (p.baseRef) {
        const sd = signedDistToBase2D(x, z, p.baseRef);
        if (sd <= 0) {
          h = p.y;
        } else if (sd < p.blend) {
          const w = 1 - smoothstep(0, p.blend, sd);
          h = h * (1 - w) + p.y * w;
        }
        continue;
      }
      if (p.circular) {
        const d = Math.max(0, Math.hypot(x - p.x, z - p.z) - p.rx);
        if (d < p.blend) {
          const w = 1 - smoothstep(0, p.blend, d);
          h = h * (1 - w) + p.y * w;
        }
        continue;
      }
      const ex = Math.max(0, Math.abs(x - p.x) - p.rx);
      const ez = Math.max(0, Math.abs(z - p.z) - p.rz);
      const d = Math.hypot(ex, ez);
      if (d < p.blend) {
        const w = 1 - smoothstep(0, p.blend, d);
        h = h * (1 - w) + p.y * w;
      }
    }
    return h;
  };

  for (const rt of sampledRoutes) {
    const pts = rt.samples;
    const ys = pts.map(p => {
      const h = evalBasePadHeight(p.x, p.z);
      return (rt._isModified || rt._isCustom) ? Math.max(WATER_Y + 0.55, h) : h;
    });
    /* Suavizado longitudinal (5 pasadas) manteniendo fijos los extremos para empalmes exactos */
    for (let pass = 0; pass < 5; pass++) {
      const copy = ys.slice();
      for (let i = 1; i < ys.length - 1; i++) {
        ys[i] = copy[i - 1] * 0.25 + copy[i] * 0.5 + copy[i + 1] * 0.25;
      }
    }
    const hw = rt.width * 0.5;
    const hasSidewalk = rt.hasSidewalk !== undefined ? !!rt.hasSidewalk : !SIDEWALK_EXCLUDED_ROUTES.has(rt.name);
    const isVcGrid = vcGridIntactSet.has(rt.name);
    const isRotonda = rt.name === 'rotonda';
    const isRambla = rt.name === 'vc_ew_14';
    rt.hasSidewalk = hasSidewalk;
    rt.isVcGrid = isVcGrid;
    for (let i = 0; i < pts.length; i++) pts[i].y = ys[i];
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1];
      const dx = b.x - a.x, dz = b.z - a.z;
      const lenSq = dx * dx + dz * dz;
      if (lenSq < 0.01) continue;
      const len = Math.sqrt(lenSq);
      const flatHalf = hasSidewalk ? (hw + 2.55) : (hw + 1.2);
      const outer = hasSidewalk ? (hw + 7.5) : (hw + 6.5);
      const padMargin = outer + 0.5;
      _roadSegments.push({
        x0: a.x, z0: a.z, y0: a.y,
        x1: b.x, z1: b.z, y1: b.y,
        dx, dz, dy: b.y - a.y,
        ux: dx / len, uz: dz / len,
        hw, flatHalf, outer, outerSq: outer * outer, lenSq,
        hasSidewalk,
        isVcGrid,
        isRotonda,
        isRambla,
        rtName: rt.name,
        segIdx: i,
        minX: Math.min(a.x, b.x) - padMargin,
        maxX: Math.max(a.x, b.x) + padMargin,
        minZ: Math.min(a.z, b.z) - padMargin,
        maxZ: Math.max(a.z, b.z) + padMargin
      });
    }
  }
  buildRoadSegmentGrid();

  /* 3. Malla 3D de Terreno ampliada (Casabó + Cerro expandido + Villa del Cerro + Explanadas + Península Este + Costa Rocosa) */
  const TERRAIN_W = 1280;
  const TERRAIN_D = 1420;
  const TERRAIN_CX = 185;
  const TERRAIN_CZ = 235;
  const tGeo = new THREE.PlaneGeometry(TERRAIN_W, TERRAIN_D, 260, 275);
  tGeo.rotateX(-Math.PI / 2);
  tGeo.translate(TERRAIN_CX, 0, TERRAIN_CZ);

  const posAttr = tGeo.attributes.position;
  const vCount = posAttr.count;
  const colors = new Float32Array(vCount * 3);

  const colLowGrass = new THREE.Color(0x4a8238);
  const colMidGrass = new THREE.Color(0x5b8f3e);
  const colDryGrass = new THREE.Color(0x7c8f46);
  const colRock = new THREE.Color(0x7d7668);
  const colCliff = new THREE.Color(0x635d52);
  const colWetRock = new THREE.Color(0x4a4740);
  const colSummit = new THREE.Color(0x5d8d45);
  const colSand = new THREE.Color(0xe6cf9e);
  const colWetSand = new THREE.Color(0xc2a675);
  const colSeabed = new THREE.Color(0x4e5f58);
  const colParkGrass = new THREE.Color(0x4b8c3b);
  const colExplanada = new THREE.Color(0xb8b2a4);
  const tmpCol = new THREE.Color();

  for (let i = 0; i < vCount; i++) {
    const vx = posAttr.getX(i);
    const vz = posAttr.getZ(i);
    let ty = getTerrainHeight(vx, vz);
    /* Evitar que triángulos gruesos (~5 m) del terreno atraviesen huecos del Doble, valles de Whoops o concavidades de peraltes */
    if (isPointInOffroadSculptFootprint(vx, vz)) {
      ty -= (getOffroadRampElevation(vx, vz) + getOffroadBermElevation(vx, vz));
    }
    posAttr.setY(i, ty);
  }
  tGeo.computeVertexNormals();
  const normAttr = tGeo.attributes.normal;

  for (let i = 0; i < vCount; i++) {
    const vx = posAttr.getX(i);
    const vy = posAttr.getY(i);
    const vz = posAttr.getZ(i);
    const ny = normAttr.getY(i);
    const slope = 1 - Math.max(0, Math.min(1, ny));

    const hFrac = Math.min(1, vy / FORT_Y);
    tmpCol.copy(colLowGrass).lerp(colMidGrass, smoothstep(0.05, 0.45, hFrac));
    tmpCol.lerp(colDryGrass, smoothstep(0.35, 0.78, hFrac) * 0.55);
    if (vy > FORT_Y - 1.2) tmpCol.lerp(colSummit, 0.7);

    const rockMix = smoothstep(0.06, 0.24, slope);
    if (rockMix > 0.01) tmpCol.lerp(slope > 0.22 ? colCliff : colRock, rockMix * 0.9);

    /* Pintar parque verde costero y arena de la Playa del Cerro + extensión curva hacia el oeste */
    const dOffCol = offroadPeninsulaSignedDist(vx, vz);
    const bpCol = (vx > -105 && vx < 484) ? swBeachParams(vx) : null;
    if (bpCol && dOffCol > 10 && vz > bpCol.zRoad + 13.0) {
      const cxM = smoothstep(-105, -60, vx) * (1 - smoothstep(462, 484, vx)) * smoothstep(10, 24, dOffCol);
      if (vz <= bpCol.sandStart - 1.0) {
        tmpCol.lerp(colParkGrass, cxM * 0.85);
      } else {
        const sandMix = smoothstep(bpCol.sandStart - 2.0, bpCol.sandStart + 5.0, vz) * cxM;
        tmpCol.lerp(colSand, sandMix);
        const wetMix = smoothstep(bpCol.waterStart - 12.0, bpCol.waterStart - 1.0, vz) * cxM;
        if (wetMix > 0.01) tmpCol.lerp(colWetSand, wetMix);
        const seaMix = smoothstep(bpCol.waterStart + 1.0, bpCol.waterStart + 16.0, vz) * cxM;
        if (seaMix > 0.01) tmpCol.lerp(colSeabed, seaMix);
      }
    } else {
      if (dOffCol < 6) {
        const surfOff = getOffroadSurfaceAt(vx, vz);
        if (surfOff === 'dirt_track') {
          tmpCol.lerp(colDryGrass, 0.55);
          tmpCol.setRGB(tmpCol.r * 1.08, tmpCol.g * 0.84, tmpCol.b * 0.62);
        } else if (surfOff === 'grass') {
          tmpCol.lerp(colMidGrass, 0.35);
        }
      }
      /* Pintar Parque Carlos Vaz Ferreira (césped verde continuo entre circunvalacion_so y Rambla José Gurvich, sin corte en x=-105) */
      if (vx > -166 && vx < 96 && vz > 120) {
        const zRamblaVaz = ramblaCurveZ(vx);
        const zNorthVaz = vx < -118
          ? 162 - ((-118 - vx) / 46) * 34
          : (vx < -44 ? 162 + ((vx + 118) / 74) * 12 : (vx < 24 ? 174 - ((vx + 44) / 68) * 18 : 156));
        if (vz > zNorthVaz - 2 && vz < zRamblaVaz - 5) {
          const dCerroVaz = Math.hypot(vx - FORT_X, vz - FORT_Z);
          const pMix = smoothstep(-164, -142, vx) *
            (1 - smoothstep(66, 96, vx)) *
            smoothstep(zNorthVaz - 2, zNorthVaz + 14, vz) *
            (1 - smoothstep(zRamblaVaz - 18, zRamblaVaz - 5, vz)) *
            smoothstep(68, 92, dCerroVaz);
          if (pMix > 0.01) tmpCol.lerp(colParkGrass, pMix * 0.74);
        }
      }
      /* Pintar Parque Débora Céspedes (césped verde) y Explanada del Cerro / Skatepark (hormigón al sur) */
      if (vx > 458 && vz > -24 && vz < 118) {
        const expMaxX = explanadaEastX(vz);
        if (vx < expMaxX) {
          const eX = smoothstep(459, 464, vx) * (1 - smoothstep(expMaxX - 6, expMaxX, vx));
          const eZ = smoothstep(-22, -14, vz) * (1 - smoothstep(112, 118, vz));
          const eMix = eX * eZ;
          if (eMix > 0.01) {
            const concreteMix = smoothstep(84, 92, vz);
            tmpCol.lerp(colParkGrass, eMix * (1 - concreteMix) * 0.85);
            if (concreteMix > 0.01) tmpCol.lerp(colExplanada, eMix * concreteMix * 0.92);
          }
        }
      }
      /* Pintar borde costero rocoso alrededor de toda la isla (rocas secas -> roca húmeda -> lecho marino) */
      const cd = islandCoastDist(vx, vz);
      if (cd > -1.5) {
        const coastRockMix = smoothstep(-1.5, 5.5, cd);
        tmpCol.lerp(cd > 8 ? colCliff : colRock, coastRockMix * 0.92);
        const wetMix = smoothstep(13, 19.5, cd);
        if (wetMix > 0.01) tmpCol.lerp(colWetRock, wetMix * 0.78);
        const bedMix = smoothstep(20, 30, cd);
        if (bedMix > 0.01) tmpCol.lerp(colSeabed, bedMix * 0.85);
      }
    }

    const grain = 0.96 + 0.08 * (0.5 + 0.5 * Math.sin(vx * 0.09 + vz * 0.07));
    colors[i * 3] = tmpCol.r * grain;
    colors[i * 3 + 1] = tmpCol.g * grain;
    colors[i * 3 + 2] = tmpCol.b * grain;
  }
  tGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  /* Dividir el terreno (260x250 quads) en 5x5=25 tiles con frustum culling individual y normales sin costuras */
  const terrainMat = markShared(new THREE.MeshLambertMaterial({ map: grTex, vertexColors: true }));
  const terrainGroup = new THREE.Group();
  terrainGroup.userData.ignoreBullets = true;
  const uvAttr = tGeo.attributes.uv;
  const SEG_X = 260, SEG_Z = 275;
  const COLS = SEG_X + 1;
  const TILES_X = 5, TILES_Z = 5;
  const TILE_SX = SEG_X / TILES_X;
  const TILE_SZ = SEG_Z / TILES_Z;

  for (let tz = 0; tz < TILES_Z; tz++) {
    const z0 = tz * TILE_SZ;
    for (let tx = 0; tx < TILES_X; tx++) {
      const x0 = tx * TILE_SX;
      const vw = TILE_SX + 1;
      const vh = TILE_SZ + 1;
      const vTotal = vw * vh;
      const tPos = new Float32Array(vTotal * 3);
      const tNrm = new Float32Array(vTotal * 3);
      const tUv = new Float32Array(vTotal * 2);
      const tCol = new Float32Array(vTotal * 3);
      for (let iz = 0; iz <= TILE_SZ; iz++) {
        const gz = z0 + iz;
        for (let ix = 0; ix <= TILE_SX; ix++) {
          const gx = x0 + ix;
          const srcIdx = gz * COLS + gx;
          const dstIdx = iz * vw + ix;
          const d3 = dstIdx * 3;
          const s3 = srcIdx * 3;
          tPos[d3]     = posAttr.getX(srcIdx);
          tPos[d3 + 1] = posAttr.getY(srcIdx);
          tPos[d3 + 2] = posAttr.getZ(srcIdx);
          tNrm[d3]     = normAttr.getX(srcIdx);
          tNrm[d3 + 1] = normAttr.getY(srcIdx);
          tNrm[d3 + 2] = normAttr.getZ(srcIdx);
          tUv[dstIdx * 2]     = uvAttr.getX(srcIdx);
          tUv[dstIdx * 2 + 1] = uvAttr.getY(srcIdx);
          tCol[d3]     = colors[s3];
          tCol[d3 + 1] = colors[s3 + 1];
          tCol[d3 + 2] = colors[s3 + 2];
        }
      }
      const tIndices = new Uint16Array(TILE_SX * TILE_SZ * 6);
      let idxOff = 0;
      for (let iz = 0; iz < TILE_SZ; iz++) {
        for (let ix = 0; ix < TILE_SX; ix++) {
          const a = iz * vw + ix;
          const b = a + vw;
          const c = b + 1;
          const d = a + 1;
          tIndices[idxOff++] = a; tIndices[idxOff++] = b; tIndices[idxOff++] = d;
          tIndices[idxOff++] = b; tIndices[idxOff++] = c; tIndices[idxOff++] = d;
        }
      }
      const tileGeo = new THREE.BufferGeometry();
      tileGeo.setAttribute('position', new THREE.BufferAttribute(tPos, 3));
      tileGeo.setAttribute('normal', new THREE.BufferAttribute(tNrm, 3));
      tileGeo.setAttribute('uv', new THREE.BufferAttribute(tUv, 2));
      tileGeo.setAttribute('color', new THREE.BufferAttribute(tCol, 3));
      tileGeo.setIndex(new THREE.BufferAttribute(tIndices, 1));
      tileGeo.computeBoundingBox();
      tileGeo.computeBoundingSphere();
      const tileMesh = new THREE.Mesh(tileGeo, terrainMat);
      tileMesh.receiveShadow = true;
      tileMesh.frustumCulled = true;
      terrainGroup.add(tileMesh);
    }
  }
  tGeo.dispose();
  rtGroup.add(terrainGroup);
  worldRefs.terrain = terrainGroup;

  /* Fondo marino exterior + gran lámina de agua rodeando todo el mapa (Río de la Plata y Bahía) */
  const outerPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(3200, 3200),
    new THREE.MeshLambertMaterial({ color: 0x1e4a62 })
  );
  outerPlane.rotation.x = -Math.PI / 2;
  outerPlane.position.set(185, -2.35, 165);
  outerPlane.receiveShadow = true;
  rtGroup.add(outerPlane);

  const seaWaterUniforms = {
    uTime:     { value: 0 },
    uSkyColor: { value: new THREE.Color(0x8ec5ff) },
    uSunDir:   { value: new THREE.Vector3(0.4, 0.7, 0.3).normalize() },
    uSunColor: { value: new THREE.Color(0xfff1d0) },
    uNight:    { value: 0 },
    uWind:     { value: 0.2 },
    uStorm:    { value: 0 },
    uFogColor: { value: new THREE.Color(0x8ec5ff) },
    uFogNear:  { value: 50 },
    uFogFar:   { value: 250 }
  };
  const seaWaterMat = markShared(GPU ? seaNodeMaterial(seaWaterUniforms) : new THREE.ShaderMaterial({
    uniforms: seaWaterUniforms,
    transparent: true,
    depthWrite: false,
    vertexShader: `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uSkyColor;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform float uNight;
      uniform float uWind;
      uniform float uStorm;
      uniform vec3 uFogColor;
      uniform float uFogNear;
      uniform float uFogFar;
      varying vec3 vWorldPos;

      void main() {
        vec2 p = vWorldPos.xz;
        float t = uTime * (0.85 + uWind * 1.15);

        /* Multi-onda liviana estilo Río de la Plata */
        float w1 = sin(p.x * 0.17 + p.y * 0.11 + t * 1.65);
        float w2 = cos(p.x * 0.09 - p.y * 0.21 + t * 1.25);
        float w3 = sin((p.x - p.y) * 0.31 - t * 2.15) * 0.55;
        float w4 = cos((p.x * 0.42 + p.y * 0.36) + t * 2.7) * 0.35;

        float amp = 0.045 + uWind * 0.055;
        vec3 nrm = normalize(vec3(
          (w1 * 0.6 + w3 * 0.7 + w4 * 0.4) * amp,
          1.0,
          (w2 * 0.65 - w3 * 0.55 + w4 * 0.45) * amp
        ));

        vec3 viewDir = normalize(cameraPosition - vWorldPos);
        float ndv = max(dot(nrm, viewDir), 0.0);
        float fresnel = pow(1.0 - ndv, 3.2);

        /* Paleta Río de la Plata: teal-ocre costero que oscurece de noche y en tormenta */
        vec3 deepDay = vec3(0.11, 0.27, 0.34);
        vec3 shallowDay = vec3(0.22, 0.44, 0.50);
        vec3 deepNight = vec3(0.02, 0.05, 0.11);
        vec3 stormCol = vec3(0.10, 0.15, 0.20);

        float crest = clamp((w1 + w2) * 0.25 + 0.5, 0.0, 1.0);
        vec3 waterCol = mix(deepDay, shallowDay, crest * 0.65);
        waterCol = mix(waterCol, stormCol, uStorm * 0.62);
        waterCol = mix(waterCol, deepNight, uNight * 0.86);

        vec3 reflCol = mix(waterCol, uSkyColor * (0.92 - uStorm * 0.22), clamp(0.16 + fresnel * 0.68, 0.0, 0.85));

        /* Brillo especular solar / lunar en crestas de olas */
        vec3 lightDir = normalize(uSunDir);
        vec3 halfV = normalize(lightDir + viewDir);
        float specPow = mix(72.0, 36.0, uWind);
        float spec = pow(max(dot(nrm, halfV), 0.0), specPow);
        float specStrength = mix(1.15, 0.42, uNight) * (1.0 - uStorm * 0.75);
        vec3 col = reflCol + uSunColor * spec * specStrength;

        /* Espuma costera suave cerca de Playa del Cerro (z ~ 545..585) */
        float shoreBand = exp(-pow((p.y - 558.0) / 16.0, 2.0)) * smoothstep(-140.0, -40.0, p.x) * (1.0 - smoothstep(420.0, 520.0, p.x));
        float foamWave = smoothstep(0.45, 0.92, sin(p.y * 0.38 - t * 2.2 + w1 * 1.4) * 0.5 + 0.5);
        float foam = shoreBand * foamWave * (0.38 + uWind * 0.28) * (1.0 - uNight * 0.45);
        col = mix(col, vec3(0.86, 0.93, 0.96), clamp(foam, 0.0, 0.55));

        /* Niebla lineal idéntica a S.fog */
        float dist = length(cameraPosition - vWorldPos);
        float fogF = smoothstep(uFogNear, uFogFar, dist);
        col = mix(col, uFogColor, fogF);

        float alpha = clamp(0.84 + fresnel * 0.13 + foam * 0.12, 0.82, 0.97);
        gl_FragColor = vec4(col, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `
  }));
  worldRefs.seaWaterUniforms = seaWaterUniforms;

  const seaWaterMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(3000, 3000),
    seaWaterMat
  );
  seaWaterMesh.rotation.x = -Math.PI / 2;
  seaWaterMesh.position.set(185, WATER_Y, 165);
  seaWaterMesh.renderOrder = 0;
  rtGroup.add(seaWaterMesh);

  /* 4. Mallas 3D de calles curvas (3 vértices de ancho = borde-centro-borde, 100% pegadas a onSlab) */
  const roadPos = [], roadUv = [], roadIdx = [];
  const curbPos = [], curbIdx = [];
  const linePos = [], lineUv = [], lineIdx = [];
  const whiteLinePos = [], whiteLineUv = [], whiteLineIdx = [];
  const zebraPos = [], zebraUv = [], zebraIdx = [];
  const rampPos = [], rampUv = [], rampIdx = [], rampCol = [];
  const drainPos = [], drainUv = [], drainIdx = [];
  const swCurbPos = [], swCurbUv = [], swCurbIdx = [], swCurbCol = [];
  const swTilePos = [], swTileUv = [], swTileIdx = [];
  let rVert = 0, cVert = 0;

  /* Helpers geométricos con orientación garantizada hacia normal objetivo (evita caras invertidas) */
  const pushOrientedTri = (pos, uv, idx, ax, ay, az, au, av, bx, by, bz, bu, bv, cx, cy, cz, cu, cv, tnx, tny, tnz) => {
    const e1x = bx - ax, e1y = by - ay, e1z = bz - az;
    const e2x = cx - ax, e2y = cy - ay, e2z = cz - az;
    const crx = e1y * e2z - e1z * e2y;
    const cry = e1z * e2x - e1x * e2z;
    const crz = e1x * e2y - e1y * e2x;
    if (crx * crx + cry * cry + crz * crz < 1e-10) return false;
    const base = pos.length / 3;
    pos.push(ax, ay, az, bx, by, bz, cx, cy, cz);
    uv.push(au, av, bu, bv, cu, cv);
    if (crx * tnx + cry * tny + crz * tnz >= 0) idx.push(base, base + 1, base + 2);
    else idx.push(base, base + 2, base + 1);
    return true;
  };

  const pushOrientedQuad = (pos, uv, idx, ax, ay, az, au, av, bx, by, bz, bu, bv, cx, cy, cz, cu, cv, dx, dy, dz, du, dv, tnx, tny, tnz) => {
    const e1x = bx - ax, e1y = by - ay, e1z = bz - az;
    const e2x = cx - ax, e2y = cy - ay, e2z = cz - az;
    const crx = e1y * e2z - e1z * e2y;
    const cry = e1z * e2x - e1x * e2z;
    const crz = e1x * e2y - e1y * e2x;
    const base = pos.length / 3;
    pos.push(ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz);
    uv.push(au, av, bu, bv, cu, cv, du, dv);
    if (crx * tnx + cry * tny + crz * tnz >= 0) idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    else idx.push(base, base + 2, base + 1, base, base + 3, base + 2);
    return true;
  };

  const pushCurbTri = (ax, ay, az, au, av, bx, by, bz, bu, bv, cx, cy, cz, cu, cv, tnx, tny, tnz, cr = 1, cg = 1, cb = 1) => {
    if (pushOrientedTri(swCurbPos, swCurbUv, swCurbIdx, ax, ay, az, au, av, bx, by, bz, bu, bv, cx, cy, cz, cu, cv, tnx, tny, tnz)) {
      swCurbCol.push(cr, cg, cb, cr, cg, cb, cr, cg, cb);
    }
  };

  const pushCurbQuad = (ax, ay, az, au, av, bx, by, bz, bu, bv, cx, cy, cz, cu, cv, dx, dy, dz, du, dv, tnx, tny, tnz, cr = 1, cg = 1, cb = 1) => {
    pushOrientedQuad(swCurbPos, swCurbUv, swCurbIdx, ax, ay, az, au, av, bx, by, bz, bu, bv, cx, cy, cz, cu, cv, dx, dy, dz, du, dv, tnx, tny, tnz);
    swCurbCol.push(cr, cg, cb, cr, cg, cb, cr, cg, cb, cr, cg, cb);
  };

  const CURB_YELLOW_R = 0.96, CURB_YELLOW_G = 0.74, CURB_YELLOW_B = 0.14;

  /* Jerarquía vial estilo Montevideo: avenidas/rambla, colectoras y calles barriales */
  const getRouteClass = (rt) => {
    const n = rt.name || '';
    if (
      rt.width >= 11.0 ||
      n === 'vc_ew_14' || n === 'vc_ew_0' || n === 'vc_ns_0' || n === 'vc_ns_5' ||
      n === 'rotonda' || n === 'rambla_gurvich' ||
      n === 'acceso_fortaleza_azul' || n === 'empalme_fortaleza_villa'
    ) return 'avenue';
    if (
      n === 'camino_lomas' || n === 'avenida_estadio' || n === 'conector_ne' ||
      n === 'anillo_cerro' || n === 'bajada_este_cerro' || n === 'vc_tc_ramirez'
    ) return 'collector';
    return 'local';
  };

  /* Detectar proximidad a otra calle para cortar pintura vial en cruces y evitar superposiciones */
  const isNearOtherRoad = (qx, qz, ownRtName, ownSegIdx = -1, extraMargin = 3.2, ownSegCount = 0) => {
    const list = _rgCells ? getRoadCell(qx, qz) : _roadSegments;
    if (!list || !list.length) return false;
    for (let si = 0; si < list.length; si++) {
      const s = list[si];
      if (qx < s.minX - extraMargin || qx > s.maxX + extraMargin || qz < s.minZ - extraMargin || qz > s.maxZ + extraMargin) continue;
      const sameRt = s.rtName === ownRtName;
      if (sameRt) {
        if (ownSegIdx < 0) continue;
        let diff = Math.abs(s.segIdx - ownSegIdx);
        if (ownSegCount > 0) diff = Math.min(diff, ownSegCount - diff);
        if (diff <= 8) continue;
      }
      const dx = s.dx, dz = s.dz;
      let t = s.lenSq > 1e-6 ? ((qx - s.x0) * dx + (qz - s.z0) * dz) / s.lenSq : 0;
      if (t < 0) t = 0;
      else if (t > 1) t = 1;
      const px_ = s.x0 + t * dx;
      const pz_ = s.z0 + t * dz;
      const d2 = (qx - px_) * (qx - px_) + (qz - pz_) * (qz - pz_);
      const lim = s.hw + extraMargin;
      if (d2 < lim * lim) return true;
    }
    return false;
  };

  /* Emisores de detalles urbanos montevideanos: cebras peatonales, bajadas de accesibilidad y bocas de tormenta */
  const emitZebra = (cx, cz, dirX, dirZ, roadW, depth = 2.7) => {
    const px = -dirZ, pz = dirX; /* perpendicular a la calle (sentido del cruce peatonal) */
    const usableW = Math.max(3.4, roadW - 1.5);
    const stripeW = 0.50;
    const pitch = 1.00;
    const count = Math.max(3, Math.floor((usableW + 0.45) / pitch));
    const span = (count - 1) * pitch + stripeW;
    const startOff = -span * 0.5 + stripeW * 0.5;
    const hd = depth * 0.5;
    const hs = stripeW * 0.5;
    for (let k = 0; k < count; k++) {
      const off = startOff + k * pitch;
      const sx = cx + px * off;
      const sz = cz + pz * off;
      const x0 = sx - px * hs - dirX * hd, z0 = sz - pz * hs - dirZ * hd;
      const x1 = sx + px * hs - dirX * hd, z1 = sz + pz * hs - dirZ * hd;
      const x2 = sx + px * hs + dirX * hd, z2 = sz + pz * hs + dirZ * hd;
      const x3 = sx - px * hs + dirX * hd, z3 = sz - pz * hs + dirZ * hd;
      const y0 = getTerrainHeight(x0, z0) + 0.168;
      const y1 = getTerrainHeight(x1, z1) + 0.168;
      const y2 = getTerrainHeight(x2, z2) + 0.168;
      const y3 = getTerrainHeight(x3, z3) + 0.168;
      pushOrientedQuad(
        zebraPos, zebraUv, zebraIdx,
        x0, y0, z0, 0, 0,
        x1, y1, z1, 1, 0,
        x2, y2, z2, 1, 1,
        x3, y3, z3, 0, 1,
        0, 1, 0
      );
    }
  };

  const emitCurbRamp = (cx, cz, outX, outZ, tanX, tanZ, width = 1.50, apronD = 0.58) => {
    /* Rampa de bajada de hormigón sobre la cuneta (-apronD -> +0.05) + franja podotáctil amarilla arriba de la vereda */
    const hwR = width * 0.5;
    const ax = cx - tanX * hwR - outX * apronD, az = cz - tanZ * hwR - outZ * apronD;
    const bx = cx + tanX * hwR - outX * apronD, bz = cz + tanZ * hwR - outZ * apronD;
    const cx_ = cx + tanX * hwR + outX * 0.05,  cz_ = cz + tanZ * hwR + outZ * 0.05;
    const dx = cx - tanX * hwR + outX * 0.05,   dz = cz - tanZ * hwR + outZ * 0.05;
    const ay = getTerrainHeight(ax, az) + 0.148;
    const by = getTerrainHeight(bx, bz) + 0.148;
    const cy = getTerrainHeight(cx_, cz_) + 0.305;
    const dy = getTerrainHeight(dx, dz) + 0.305;
    pushOrientedQuad(
      rampPos, rampUv, rampIdx,
      ax, ay, az, 0.34, 0,
      bx, by, bz, 0.34, 1,
      cx_, cy, cz_, 0.90, 1,
      dx, dy, dz, 0.90, 0,
      0, 1, 0
    );
    rampCol.push(0.84, 0.83, 0.80, 0.84, 0.83, 0.80, 0.84, 0.83, 0.80, 0.84, 0.83, 0.80);
    /* Franja táctil podotáctil amarilla al borde de la vereda */
    const t0 = 0.05, t1 = 0.44;
    const tx0 = cx - tanX * hwR + outX * t0, tz0 = cz - tanZ * hwR + outZ * t0;
    const tx1 = cx + tanX * hwR + outX * t0, tz1 = cz + tanZ * hwR + outZ * t0;
    const tx2 = cx + tanX * hwR + outX * t1, tz2 = cz + tanZ * hwR + outZ * t1;
    const tx3 = cx - tanX * hwR + outX * t1, tz3 = cz - tanZ * hwR + outZ * t1;
    const ty0 = getTerrainHeight(tx0, tz0) + 0.309;
    const ty1 = getTerrainHeight(tx1, tz1) + 0.309;
    const ty2 = getTerrainHeight(tx2, tz2) + 0.309;
    const ty3 = getTerrainHeight(tx3, tz3) + 0.309;
    pushOrientedQuad(
      rampPos, rampUv, rampIdx,
      tx0, ty0, tz0, 0.4, 0,
      tx1, ty1, tz1, 0.4, 1,
      tx2, ty2, tz2, 0.8, 1,
      tx3, ty3, tz3, 0.8, 0,
      0, 1, 0
    );
    rampCol.push(0.95, 0.78, 0.16, 0.95, 0.78, 0.16, 0.95, 0.78, 0.16, 0.95, 0.78, 0.16);
  };

  const emitStormDrain = (cx, cz, outX, outZ, tanX, tanZ) => {
    /* Boca de tormenta / alcantarilla metálica pegada al cordón sobre la cuneta */
    const halfL = 0.56;
    const wIn = 0.46;
    const x0 = cx - tanX * halfL - outX * wIn, z0 = cz - tanZ * halfL - outZ * wIn;
    const x1 = cx + tanX * halfL - outX * wIn, z1 = cz + tanZ * halfL - outZ * wIn;
    const x2 = cx + tanX * halfL - outX * 0.03, z2 = cz + tanZ * halfL - outZ * 0.03;
    const x3 = cx - tanX * halfL - outX * 0.03, z3 = cz - tanZ * halfL - outZ * 0.03;
    const y0 = getTerrainHeight(x0, z0) + 0.158;
    const y1 = getTerrainHeight(x1, z1) + 0.158;
    const y2 = getTerrainHeight(x2, z2) + 0.158;
    const y3 = getTerrainHeight(x3, z3) + 0.158;
    pushOrientedQuad(
      drainPos, drainUv, drainIdx,
      x0, y0, z0, 0, 0,
      x1, y1, z1, 1, 0,
      x2, y2, z2, 1, 1,
      x3, y3, z3, 0, 1,
      0, 1, 0
    );
  };

  /* Consulta espacial _rgCells: detecta si (qx, qz) invade la calzada de otra ruta o la Rambla sur */
  const hitsOtherAsphalt = (qx, qz, ownRtName, ownSegIdx = -1, margin = 0.04, excludeVcGrid = false, ownSegCount = 0) => {
    if (qz >= RAMBLA_SOUTH_Z - 0.02 && qx >= 209 && qx <= 465) return true;
    const list = _rgCells ? getRoadCell(qx, qz) : _roadSegments;
    if (!list || !list.length) return false;
    for (let si = 0; si < list.length; si++) {
      const s = list[si];
      if (qx < s.minX || qx > s.maxX || qz < s.minZ || qz > s.maxZ) continue;
      if (excludeVcGrid && s.isVcGrid) continue;
      const sameRt = s.rtName === ownRtName;
      if (sameRt) {
        if (ownSegIdx < 0) continue;
        let diff = Math.abs(s.segIdx - ownSegIdx);
        if (ownSegCount > 0) diff = Math.min(diff, ownSegCount - diff);
        if (diff <= 6) continue;
      }
      const dx = s.dx, dz = s.dz;
      let t = s.lenSq > 1e-6 ? ((qx - s.x0) * dx + (qz - s.z0) * dz) / s.lenSq : 0;
      if (t < 0) t = 0;
      else if (t > 1) t = 1;
      const px_ = s.x0 + t * dx;
      const pz_ = s.z0 + t * dz;
      const d2 = (qx - px_) * (qx - px_) + (qz - pz_) * (qz - pz_);
      const lim = s.hw + (sameRt ? -0.15 : margin);
      if (lim > 0 && d2 < lim * lim) return true;
    }
    return false;
  };

  /* Recorte exacto del ancho de vereda contra el cerco perimetral intacto de la Mansión (r = 17.4) */
  const clampWidthForMansion = (ix, iz, ox, oz, maxW) => {
    if (Math.abs(ix - MANSION_X) > 22 || Math.abs(iz - MANSION_Z) > 22) return maxW;
    const minX = MANSION_X - MANSION_FENCE_R;
    const maxX = MANSION_X + MANSION_FENCE_R;
    const minZ = MANSION_Z - MANSION_FENCE_R;
    const maxZ = MANSION_Z + MANSION_FENCE_R;
    let tMin = 0, tMax = maxW;
    if (Math.abs(ox) < 1e-6) {
      if (ix < minX || ix > maxX) return maxW;
    } else {
      let t1 = (minX - ix) / ox, t2 = (maxX - ix) / ox;
      if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
      tMin = Math.max(tMin, t1);
      tMax = Math.min(tMax, t2);
      if (tMin > tMax) return maxW;
    }
    if (Math.abs(oz) < 1e-6) {
      if (iz < minZ || iz > maxZ) return maxW;
    } else {
      let t1 = (minZ - iz) / oz, t2 = (maxZ - iz) / oz;
      if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
      tMin = Math.max(tMin, t1);
      tMax = Math.min(tMax, t2);
      if (tMin > tMax) return maxW;
    }
    return Math.max(0.28, Math.min(maxW, tMin));
  };

  /* Emisor de cinta 3D de vereda con relajación anti-pliegue en curvas cerradas y soporte de cordón amarillo en esquinas */
  const emitSidewalkStrip = (run, yellowOpts = null) => {
    if (run.length < 2) return;
    const nPts = run.length;
    const bPts = new Array(nPts);
    const ePts = new Array(nPts);
    const cwArr = new Float32Array(nPts);
    const twArr = new Float32Array(nPts);
    for (let k = 0; k < nPts; k++) {
      const P = run[k];
      const cw = Math.min(SIDEWALK_CURB_W, P.w);
      cwArr[k] = cw;
      twArr[k] = Math.max(0, P.w - cw);
      bPts[k] = { x: P.ix + P.ox * cw, z: P.iz + P.oz * cw };
      ePts[k] = { x: P.ix + P.ox * P.w, z: P.iz + P.oz * P.w };
    }
    /* Anti-foldover: evitar auto-intersección del borde exterior en curvas cerradas interiores */
    for (let pass = 0; pass < 2; pass++) {
      for (let k = 1; k < nPts; k++) {
        const A = run[k - 1], B = run[k];
        const idx_ = B.ix - A.ix, idz_ = B.iz - A.iz;
        const segL = Math.hypot(idx_, idz_);
        if (segL < 1e-4) continue;
        const tx = idx_ / segL, tz = idz_ / segL;
        const edx = ePts[k].x - ePts[k - 1].x;
        const edz = ePts[k].z - ePts[k - 1].z;
        const dot = edx * tx + edz * tz;
        if (dot < segL * 0.08) {
          const mx = (ePts[k - 1].x + ePts[k].x) * 0.5;
          const mz = (ePts[k - 1].z + ePts[k].z) * 0.5;
          const halfStep = Math.max(0.06, segL * 0.18);
          ePts[k - 1].x = mx - tx * halfStep;
          ePts[k - 1].z = mz - tz * halfStep;
          ePts[k].x = mx + tx * halfStep;
          ePts[k].z = mz + tz * halfStep;
          twArr[k - 1] = Math.hypot(ePts[k - 1].x - bPts[k - 1].x, ePts[k - 1].z - bPts[k - 1].z);
          twArr[k] = Math.hypot(ePts[k].x - bPts[k].x, ePts[k].z - bPts[k].z);
        }
      }
    }

    const totalDist = new Float32Array(nPts);
    for (let k = 1; k < nPts; k++) {
      totalDist[k] = totalDist[k - 1] + Math.hypot(run[k].ix - run[k - 1].ix, run[k].iz - run[k - 1].iz);
    }
    const runLenTotal = totalDist[nPts - 1];
    const allYellow = !!(yellowOpts && yellowOpts.all);
    const yStart = (yellowOpts && yellowOpts.startLen) || 0;
    const yEnd = (yellowOpts && yellowOpts.endLen) || 0;

    for (let k = 1; k < nPts; k++) {
      const A = run[k - 1], B = run[k];
      const segL = Math.hypot(B.ix - A.ix, B.iz - A.iz);
      if (segL < 1e-4) continue;

      const aAsph = A.baseY + 0.14, aTop = A.baseY + 0.30;
      const bAsph = B.baseY + 0.14, bTop = B.baseY + 0.30;
      const aCw = cwArr[k - 1], bCw = cwArr[k];

      const aBx = bPts[k - 1].x, aBz = bPts[k - 1].z;
      const bBx = bPts[k].x,     bBz = bPts[k].z;
      const aEx = ePts[k - 1].x, aEz = ePts[k - 1].z;
      const bEx = ePts[k].x,     bEz = ePts[k].z;

      const aSkirt = Math.min(aTop - 0.18, getTerrainHeight(aEx, aEz) - 1.6);
      const bSkirt = Math.min(bTop - 0.18, getTerrainHeight(bEx, bEz) - 1.6);

      const mox = (A.ox + B.ox) * 0.5;
      const moz = (A.oz + B.oz) * 0.5;

      const vCurbA = A.len / SIDEWALK_CURB_JOINT_M;
      const vCurbB = B.len / SIDEWALK_CURB_JOINT_M;

      const midD = (totalDist[k - 1] + totalDist[k]) * 0.5;
      const isYellow = allYellow || (yStart > 0 && midD <= yStart) || (yEnd > 0 && (runLenTotal - midD) <= yEnd);
      const cr = isYellow ? CURB_YELLOW_R : 1;
      const cg = isYellow ? CURB_YELLOW_G : 1;
      const cb = isYellow ? CURB_YELLOW_B : 1;

      /* 1. Cara vertical del cordón (+0.16 m desde borde de asfalto) */
      pushCurbQuad(
        A.ix, aAsph - 0.02, A.iz, 0.0, vCurbA,
        B.ix, bAsph - 0.02, B.iz, 0.0, vCurbB,
        B.ix, bTop, B.iz, 0.32, vCurbB,
        A.ix, aTop, A.iz, 0.32, vCurbA,
        -mox, 0, -moz,
        cr, cg, cb
      );

      /* 2. Borde superior plano de cemento liso (0.30 m) */
      const uCurbA = 0.32 + aCw / 0.50;
      const uCurbB = 0.32 + bCw / 0.50;
      pushCurbQuad(
        A.ix, aTop, A.iz, 0.32, vCurbA,
        B.ix, bTop, B.iz, 0.32, vCurbB,
        bBx, bTop, bBz, uCurbB, vCurbB,
        aBx, aTop, aBz, uCurbA, vCurbA,
        0, 1, 0,
        cr, cg, cb
      );

      /* 3. Franja de baldosas de cubitos (2.20 m = 4 baldosas exactas de 0.55 m) */
      const aTw = twArr[k - 1];
      const bTw = twArr[k];
      if (aTw > 0.01 || bTw > 0.01) {
        const uTileA = aTw / SIDEWALK_TILE_REPEAT_M;
        const uTileB = bTw / SIDEWALK_TILE_REPEAT_M;
        const vTileA = A.len / SIDEWALK_TILE_REPEAT_M;
        const vTileB = B.len / SIDEWALK_TILE_REPEAT_M;
        pushOrientedQuad(
          swTilePos, swTileUv, swTileIdx,
          aBx, aTop, aBz, 0, vTileA,
          bBx, bTop, bBz, 0, vTileB,
          bEx, bTop, bEz, uTileB, vTileB,
          aEx, aTop, aEz, uTileA, vTileA,
          0, 1, 0
        );
      }

      /* 4. Falda exterior de contención hacia el terreno (siempre hormigón gris) */
      const uSkA = (aTop - aSkirt) / 0.50;
      const uSkB = (bTop - bSkirt) / 0.50;
      pushCurbQuad(
        aEx, aTop, aEz, 0.92, vCurbA,
        bEx, bTop, bEz, 0.92, vCurbB,
        bEx, bSkirt, bEz, 0.92 + uSkB, vCurbB,
        aEx, aSkirt, aEz, 0.92 + uSkA, vCurbA,
        mox, 0, moz,
        1, 1, 1
      );
    }
  };

  /* Tapa de cierre vertical de cemento para extremos abiertos de vereda */
  const emitSidewalkCap = (pt, dirX, dirZ) => {
    const asphY = pt.baseY + 0.14;
    const topY = pt.baseY + 0.30;
    const ex = pt.ix + pt.ox * pt.w;
    const ez = pt.iz + pt.oz * pt.w;
    const skirtY = Math.min(topY - 0.18, getTerrainHeight(ex, ez) - 1.6);
    const vW = pt.w / SIDEWALK_CURB_JOINT_M;
    pushCurbQuad(
      pt.ix, asphY - 0.02, pt.iz, 0.0, 0,
      ex, asphY - 0.02, ez, 0.0, vW,
      ex, topY, ez, 0.32, vW,
      pt.ix, topY, pt.iz, 0.32, 0,
      dirX, 0, dirZ,
      1, 1, 1
    );
    if (skirtY < asphY - 0.03) {
      pushCurbTri(
        pt.ix, asphY - 0.02, pt.iz, 0.0, 0,
        ex, skirtY, ez, 0.5, vW,
        ex, asphY - 0.02, ez, 0.0, vW,
        dirX, 0, dirZ,
        1, 1, 1
      );
    }
  };

  const curvedEndpoints = [];
  const streetLampSites = [];
  const _lampCellSet = new Map();
  const LAMP_DEDUP_CELL = 12;
  const isLampTooClose = (lx, lz, minD = 11.5) => {
    const cx = Math.floor(lx / LAMP_DEDUP_CELL);
    const cz = Math.floor(lz / LAMP_DEDUP_CELL);
    const minD2 = minD * minD;
    for (let gx = cx - 1; gx <= cx + 1; gx++) {
      for (let gz = cz - 1; gz <= cz + 1; gz++) {
        const list = _lampCellSet.get(gx + ',' + gz);
        if (!list) continue;
        for (let k = 0; k < list.length; k++) {
          const dx = lx - list[k][0], dz = lz - list[k][1];
          if (dx * dx + dz * dz < minD2) return true;
        }
      }
    }
    return false;
  };
  const regLampPos = (lx, lz) => {
    const key = Math.floor(lx / LAMP_DEDUP_CELL) + ',' + Math.floor(lz / LAMP_DEDUP_CELL);
    let list = _lampCellSet.get(key);
    if (!list) { list = []; _lampCellSet.set(key, list); }
    list.push([lx, lz]);
  };

  /* Precalcular nodos de la cuadrícula de Villa del Cerro para recortar asfalto NS en cruces (cero z-fighting) */
  const vcNsX = [216, 264, 312, 360, 408, 456];
  const vcEwZ = [-168, -120, -72, -24, 24, 72, 120, 168, 216, 264, 312, 360, 408, 456, 504];
  const intactHw = (name, fallback = 0) => {
    if (!vcGridIntactSet.has(name)) return 0;
    const r = activeRawRoutes.find(rt => rt.name === name);
    return r ? r.width * 0.5 : fallback;
  };
  const vcNsHw = vcNsX.map((_, i) => intactHw('vc_ns_' + i, 5.2));
  const vcEwHw = vcEwZ.map((_, j) => intactHw('vc_ew_' + j, 5.1));
  const vcUNorteHw = intactHw('vc_u_norte', 5.2);
  const vcUEsteHw = intactHw('vc_u_este', 5.2);
  const vcUSurHw = intactHw('vc_u_sur', 5.2);
  const vcTcRamirezHw = intactHw('vc_tc_ramirez', 5.2);
  const vcTcTurquiaHw = intactHw('vc_tc_turquia', 5.2);
  const vcTcCastellinoHw = intactHw('vc_tc_castellino', 5.2);
  const vcTcTabarezHw = intactHw('vc_tc_tabarez', 5.2);
  const vcTcEsteHw = intactHw('vc_tc_este', 5.2);
  sampledRoutes.vcGrid = {
    nsX: vcNsX,
    nsHw: vcNsHw.map(v => v || 5.2),
    ewZ: vcEwZ,
    ewHw: vcEwHw.map(v => v || 5.1)
  };

  const nodeMap = new Map();
  const getNode = (x, z) => {
    const key = x + ',' + z;
    let nd = nodeMap.get(key);
    if (!nd) {
      nd = { x, z, wHw: 0, eHw: 0, nHw: 0, sHw: 0 };
      nodeMap.set(key, nd);
    }
    return nd;
  };
  for (let i = 0; i < vcNsX.length; i++) {
    const x = vcNsX[i], hwN = vcNsHw[i];
    for (let j = 0; j < vcEwZ.length; j++) {
      const z = vcEwZ[j], hwE = vcEwHw[j];
      const nd = getNode(x, z);
      if (i > 0) nd.wHw = hwE;
      if (i < vcNsX.length - 1) nd.eHw = hwE;
      if (j > 0) nd.nHw = hwN;
      if (j < vcEwZ.length - 1) nd.sHw = hwN;
    }
  }
  getNode(456, 120).eHw = vcUNorteHw;
  getNode(456, 168).eHw = vcUSurHw;
  {
    const nNE = getNode(552, 120);
    nNE.wHw = vcUNorteHw; nNE.sHw = vcUEsteHw;
    const nSE = getNode(552, 168);
    nSE.wHw = vcUSurHw; nSE.nHw = vcUEsteHw;
  }
  getNode(408, -168).nHw = vcTcTurquiaHw;
  getNode(456, -168).eHw = vcTcRamirezHw;
  {
    const nNW = getNode(408, -288);
    nNW.eHw = vcTcCastellinoHw; nNW.sHw = vcTcTurquiaHw;
    const nTabN = getNode(536, -288);
    nTabN.wHw = vcTcCastellinoHw; nTabN.eHw = vcTcCastellinoHw; nTabN.sHw = vcTcTabarezHw;
    const nTabS = getNode(536, -168);
    nTabS.wHw = vcTcRamirezHw; nTabS.eHw = vcTcRamirezHw; nTabS.nHw = vcTcTabarezHw;
    const nNE = getNode(600, -288);
    nNE.wHw = vcTcCastellinoHw; nNE.sHw = vcTcEsteHw;
    const nSE = getNode(600, -168);
    nSE.wHw = vcTcRamirezHw; nSE.nHw = vcTcEsteHw;
  }

  const vcNsRouteMeta = new Map();
  for (let i = 0; i < vcNsX.length; i++) {
    if (vcNsHw[i] > 0) vcNsRouteMeta.set('vc_ns_' + i, { x: vcNsX[i], hw: vcNsHw[i], zList: vcEwZ });
  }
  if (vcUEsteHw > 0) vcNsRouteMeta.set('vc_u_este', { x: 552, hw: vcUEsteHw, zList: [120, 168] });
  if (vcTcTurquiaHw > 0) vcNsRouteMeta.set('vc_tc_turquia', { x: 408, hw: vcTcTurquiaHw, zList: [-288, -168] });
  if (vcTcTabarezHw > 0) vcNsRouteMeta.set('vc_tc_tabarez', { x: 536, hw: vcTcTabarezHw, zList: [-288, -168] });
  if (vcTcEsteHw > 0) vcNsRouteMeta.set('vc_tc_este', { x: 600, hw: vcTcEsteHw, zList: [-288, -168] });

  /* Emisor de asfalto Norte-Sur recortado exactamente en bordes Este-Oeste (cero superposición / z-fighting) */
  const emitVcNsAsphalt = (x, hw, zList) => {
    const emitBand = (xL, xR, uL, uR, z0, z1) => {
      if (z1 - z0 < 0.04) return;
      const subs = Math.max(1, Math.ceil((z1 - z0) / 6.0));
      const xm = (xL + xR) * 0.5;
      const uM = (uL + uR) * 0.5;
      let prevZ = z0;
      let prevYL = getTerrainHeight(xL, prevZ) + 0.14;
      let prevYM = getTerrainHeight(xm, prevZ) + 0.14;
      let prevYR = getTerrainHeight(xR, prevZ) + 0.14;
      for (let s = 1; s <= subs; s++) {
        const curZ = z0 + ((z1 - z0) * s) / subs;
        const curYL = getTerrainHeight(xL, curZ) + 0.14;
        const curYM = getTerrainHeight(xm, curZ) + 0.14;
        const curYR = getTerrainHeight(xR, curZ) + 0.14;
        const v0 = prevZ * 0.14, v1 = curZ * 0.14;
        pushOrientedQuad(
          roadPos, roadUv, roadIdx,
          xL, prevYL, prevZ, uL, v0,
          xm, prevYM, prevZ, uM, v0,
          xm, curYM, curZ, uM, v1,
          xL, curYL, curZ, uL, v1,
          0, 1, 0
        );
        pushOrientedQuad(
          roadPos, roadUv, roadIdx,
          xm, prevYM, prevZ, uM, v0,
          xR, prevYR, prevZ, uR, v0,
          xR, curYR, curZ, uR, v1,
          xm, curYM, curZ, uM, v1,
          0, 1, 0
        );
        prevZ = curZ; prevYL = curYL; prevYM = curYM; prevYR = curYR;
      }
    };

    for (let j = 0; j < zList.length - 1; j++) {
      const zA = zList[j], zB = zList[j + 1];
      const ndA = getNode(x, zA), ndB = getNode(x, zB);
      const hwEwA = Math.max(ndA.wHw, ndA.eHw);
      const hwEwB = Math.max(ndB.wHw, ndB.eHw);
      const spanStart = zA + hwEwA;
      const spanEnd = zB - hwEwB;
      /* Tramo completo entre cruces */
      emitBand(x - hw, x + hw, 0, 1, spanStart, spanEnd);
      /* Medios-tramos de borde exterior (x=216 lado oeste o x=456 lado este) donde solo hay brazo EW de un lado */
      if (hwEwA > 0) {
        if (ndA.wHw === 0 && ndA.eHw > 0) emitBand(x - hw, x, 0, 0.5, zA, spanStart);
        else if (ndA.eHw === 0 && ndA.wHw > 0) emitBand(x, x + hw, 0.5, 1, zA, spanStart);
      }
      if (hwEwB > 0) {
        if (ndB.wHw === 0 && ndB.eHw > 0) emitBand(x - hw, x, 0, 0.5, spanEnd, zB);
        else if (ndB.eHw === 0 && ndB.wHw > 0) emitBand(x, x + hw, 0.5, 1, spanEnd, zB);
      }
    }
  };

  /* Buffers para guardarraíles continuos e inclinados según la pendiente real */
  const guardrailPosts = [];
  const guardrailCaps = [];
  const railPos = [], railIdx = [];
  let railVert = 0;
  let customRouteIdx = 0;

  for (const rt of sampledRoutes) {
    const pts = rt.samples;
    const hw = rt.width * 0.5;
    const curbW = 1.05;
    const rtClass = getRouteClass(rt);
    const segCount = rt.closed ? pts.length - 1 : 0;
    const vcNsMeta = vcNsRouteMeta.get(rt.name) || null;
    const yLayer = rt.isVcGrid
      ? 0
      : (rt.name === 'rotonda' ? 0.016 : rt._isCustom ? (0.008 + ((customRouteIdx++ % 4) * 0.003)) : rtClass === 'avenue' ? 0.012 : 0.006);

    if (vcNsMeta) {
      emitVcNsAsphalt(vcNsMeta.x, vcNsMeta.hw, vcNsMeta.zList);
    }

    let accumLen = 0;
    let nextSpotDist = 8;
    const isAvenueLamp = rtClass === 'avenue' && rt.name !== 'rotonda' && rt.name !== 'acceso_fortaleza_azul' && rt.name !== 'empalme_fortaleza_villa';
    const lampStep = isAvenueLamp ? 24 : (rt.hasSidewalk ? 26 : 36);
    let nextLampDist = rt.isVcGrid ? 15 : 14;
    let lampToggle = 0;
    let nextDrainDist = 34;

    /* Trazas continuas izquierda/derecha para construir guardarraíles inclinados sin cortes */
    const railRunsL = [];
    const railRunsR = [];
    let curRunL = null;
    let curRunR = null;

    let prevP = null, prevTx = 0, prevTz = 0, prevNx = 0, prevNz = 0, prevLen = 0;
    let rStart = roadPos.length / 3;
    let rLocalVert = 0;

    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      const prev = pts[Math.max(0, i - 1)];
      const next = pts[Math.min(pts.length - 1, i + 1)];
      let tx = next.x - prev.x;
      let tz = next.z - prev.z;
      const tLen = Math.hypot(tx, tz) || 1;
      tx /= tLen;
      tz /= tLen;
      const nx = -tz;
      const nz = tx;

      if (i > 0) accumLen += Math.hypot(p.x - prev.x, p.z - prev.z);

      /* Cota exacta sincronizada con getTerrainHeight + 0.14 (+ yLayer suave en curvas para evitar z-fighting) */
      const lx = p.x + nx * hw, lz = p.z + nz * hw;
      const rx = p.x - nx * hw, rz = p.z - nz * hw;
      const cy = getTerrainHeight(p.x, p.z) + 0.14 + yLayer;
      const ly = getTerrainHeight(lx, lz) + 0.14 + yLayer;
      const ry = getTerrainHeight(rx, rz) + 0.14 + yLayer;

      if (!vcNsMeta) {
        roadPos.push(lx, ly, lz, p.x, cy, p.z, rx, ry, rz);
        roadUv.push(0, accumLen * 0.14, 0.5, accumLen * 0.14, 1, accumLen * 0.14);
      }

      /* Banquinas / cordones clásicos SOLO para las 4 rutas excluidas de la Fortaleza */
      if (!rt.hasSidewalk) {
        const clx = p.x + nx * (hw + curbW), clz = p.z + nz * (hw + curbW);
        const crx = p.x - nx * (hw + curbW), crz = p.z - nz * (hw + curbW);
        const cly = Math.min(ly - 0.18, getTerrainHeight(clx, clz) - 1.6);
        const cry = Math.min(ry - 0.18, getTerrainHeight(crx, crz) - 1.6);
        curbPos.push(
          lx, ly + 0.04, lz, clx, cly, clz,
          rx, ry + 0.04, rz, crx, cry, crz
        );
      }

      if (i > 0) {
        if (!vcNsMeta) {
          /* 2 franjas (izquierda-centro y centro-derecha) mirando hacia +Y */
          const a0 = rStart + rLocalVert - 3, a1 = rStart + rLocalVert - 2, a2 = rStart + rLocalVert - 1;
          const b0 = rStart + rLocalVert,     b1 = rStart + rLocalVert + 1, b2 = rStart + rLocalVert + 2;
          roadIdx.push(a0, b0, a1, a1, b0, b1);
          roadIdx.push(a1, b1, a2, a2, b1, b2);
        }

        /* Pintura vial jerárquica: cortada automáticamente antes de cada cruce o cebra */
        const midX = (prevP.x + p.x) * 0.5;
        const midZ = (prevP.z + p.z) * 0.5;
        const vLine0 = prevLen * 0.15;
        const vLine1 = accumLen * 0.15;

        if ((rtClass === 'avenue' || rtClass === 'collector') && rt.name !== 'rotonda') {
          const inCross =
            isNearOtherRoad(midX, midZ, rt.name, i, 4.3, segCount) ||
            isNearOtherRoad(prevP.x, prevP.z, rt.name, i - 1, 3.6, segCount) ||
            isNearOtherRoad(p.x, p.z, rt.name, i, 3.6, segCount);
          if (!inCross) {
            const lhw = rtClass === 'avenue' ? 0.18 : 0.15;
            const y0 = getTerrainHeight(prevP.x, prevP.z) + 0.165 + yLayer;
            const y1 = getTerrainHeight(p.x, p.z) + 0.165 + yLayer;
            pushOrientedQuad(
              linePos, lineUv, lineIdx,
              prevP.x + prevNx * lhw, y0, prevP.z + prevNz * lhw, 0, vLine0,
              prevP.x - prevNx * lhw, y0, prevP.z - prevNz * lhw, 1, vLine0,
              p.x - nx * lhw, y1, p.z - nz * lhw, 1, vLine1,
              p.x + nx * lhw, y1, p.z + nz * lhw, 0, vLine1,
              0, 1, 0
            );
          }
        }

        /* Líneas blancas de borde de calzada en avenidas principales, Rambla y Rotonda */
        if (rtClass === 'avenue' && rt.hasSidewalk) {
          const edgeOff = hw - 0.36;
          const ew = 0.07;
          for (const side of [-1, 1]) {
            const ax0 = prevP.x + prevNx * side * edgeOff, az0 = prevP.z + prevNz * side * edgeOff;
            const bx0 = p.x + nx * side * edgeOff,         bz0 = p.z + nz * side * edgeOff;
            const emx = (ax0 + bx0) * 0.5, emz = (az0 + bz0) * 0.5;
            if (rt.name === 'vc_ew_14' && emz >= RAMBLA_ROAD_Z + 1.0) continue;
            if (isNearOtherRoad(emx, emz, rt.name, i, 2.3, segCount)) continue;
            const ey0 = getTerrainHeight(ax0, az0) + 0.164 + yLayer;
            const ey1 = getTerrainHeight(bx0, bz0) + 0.164 + yLayer;
            pushOrientedQuad(
              whiteLinePos, whiteLineUv, whiteLineIdx,
              ax0 + prevNx * ew, ey0, az0 + prevNz * ew, 0, vLine0,
              ax0 - prevNx * ew, ey0, az0 - prevNz * ew, 1, vLine0,
              bx0 - nx * ew, ey1, bz0 - nz * ew, 1, vLine1,
              bx0 + nx * ew, ey1, bz0 + nz * ew, 0, vLine1,
              0, 1, 0
            );
          }
        }

        if (!rt.hasSidewalk) {
          /* Winding corregido hacia arriba/afuera para las banquinas de la Fortaleza */
          const ca = cVert - 4, cb = cVert - 3, cc = cVert, cd = cVert + 1;
          curbIdx.push(ca, cb, cc, cb, cd, cc);
          const ce = cVert - 2, cf = cVert - 1, cg = cVert + 2, ch = cVert + 3;
          curbIdx.push(ce, cg, cf, cf, cg, ch);
        }
      }
      if (!vcNsMeta) rLocalVert += 3;
      if (!rt.hasSidewalk) cVert += 4;
      prevP = p; prevTx = tx; prevTz = tz; prevNx = nx; prevNz = nz; prevLen = accumLen;

      /* Puntos de spawn sobre la calzada */
      if (accumLen >= nextSpotDist) {
        nextSpotDist = accumLen + 14;
        const dir = Math.atan2(tx, tz);
        const laneOff = ((i & 1) ? 1 : -1) * (hw * 0.42);
        const sx = p.x + nx * laneOff;
        const sz = p.z + nz * laneOff;
        _roadSpots.push({
          x: sx, z: sz, y: getTerrainHeight(sx, sz) + 0.14,
          dir, ax: Math.abs(tx) < Math.abs(tz)
        });
      }

      /* Bocas de tormenta periódicas en avenidas curvas de Casabó y Rambla Gurvich */
      if (rt.hasSidewalk && !rt.isVcGrid && rtClass === 'avenue' && rt.name !== 'rotonda' && accumLen >= nextDrainDist) {
        nextDrainDist = accumLen + 62;
        const dSide = (lampToggle & 1) ? 1 : -1;
        const dx_ = p.x + nx * dSide * hw;
        const dz_ = p.z + nz * dSide * hw;
        if (!isNearOtherRoad(dx_, dz_, rt.name, i, 2.2, segCount)) {
          emitStormDrain(dx_, dz_, nx * dSide, nz * dSide, tx, tz);
        }
      }

      /* Faroles típicos de Montevideo (columna de hormigón IM + brazo cuello de cisne mirando al asfalto) */
      const isTcYardRoute = rt.name === 'tc_carril_bus' || rt.name === 'tc_carril_corto' || rt.name === 'tc_lazo_norte' || rt.name === 'tc_acceso_castellino';
      if (!isTcYardRoute && accumLen >= nextLampDist && p.x > -186 && p.x < 614 && p.z > -302 && p.z < 186 + BEACH_DZ) {
        nextLampDist = accumLen + lampStep;
        lampToggle++;

        const candidateSides = [];
        if (rt.name === 'rotonda' || rt.name === 'vc_ew_14') {
          candidateSides.push(-1);
        } else if (isAvenueLamp && rt.hasSidewalk) {
          /* En avenidas anchas y Rambla Gurvich: ambos lados de la calle */
          candidateSides.push(1, -1);
        } else {
          /* En calles barriales: tresbolillo real alternando izquierda/derecha */
          candidateSides.push((lampToggle & 1) ? 1 : -1);
        }

        const isLedZone =
          rt.isVcGrid ||
          rtClass === 'avenue' ||
          rt.name === 'rambla_gurvich' ||
          rt.name === 'bajada_este_cerro' ||
          rt.name.startsWith('empalme_villa') ||
          p.x > 195;
        const tone = isLedZone ? 'led' : 'sodium';
        const poleH = isAvenueLamp ? 8.3 : 7.3;

        for (let si = 0; si < candidateSides.length; si++) {
          const side = candidateSides[si];
          const lampOff = rt.hasSidewalk ? (hw + 0.42) : (hw + 1.35);
          const fx = p.x + nx * side * lampOff;
          const fz = p.z + nz * side * lampOff;
          if (rt.name === 'vc_ew_14' && fz >= RAMBLA_SOUTH_Z - 0.5) continue;
          const fy = getTerrainHeight(fx, fz);
          if (fy <= WATER_Y + 0.15) continue;
          if (Math.hypot(fx - FORT_X, fz - FORT_Z) <= FORT_R + 3) continue;
          if (Math.abs(fx - MANSION_X) < MANSION_FENCE_R + 0.65 && Math.abs(fz - MANSION_Z) < MANSION_FENCE_R + 0.65) continue;
          /* Dejar libres esquinas, cebras y cruces de otras calles */
          if (hitsOtherAsphalt(fx, fz, rt.name, i, rt.hasSidewalk ? 4.4 : 2.2, false, segCount)) continue;
          if (isLampTooClose(fx, fz, isAvenueLamp ? 10.2 : 12.0)) continue;

          regLampPos(fx, fz);
          const baseY = rt.hasSidewalk ? (fy + 0.30) : (fy + 0.14);
          /* Orientación +Z local del brazo apuntando perpendicularmente hacia el centro de la calzada */
          const inX = -nx * side;
          const inZ = -nz * side;
          const yaw = Math.atan2(inX, inZ);
          streetLampSites.push({
            x: fx,
            y: baseY,
            z: fz,
            yaw,
            tone,
            style: 'im',
            height: poleH,
            rtName: rt.name,
            breakable: true
          });
        }
      }

      /* Recolectar tramos continuos de guardarraíles sin invadir jamás otra calle ni cruces */
      if (rt.guardrails) {
        const hitsRoad = (qx, qz, ownSeg, extraOther = 1.8) => {
          const list = _rgCells ? getRoadCell(qx, qz) : _roadSegments;
          if (!list || !list.length) return false;
          for (let si = 0; si < list.length; si++) {
            const s = list[si];
            if (qx < s.minX || qx > s.maxX || qz < s.minZ || qz > s.maxZ) continue;
            const sameRt = s.rtName === rt.name;
            if (sameRt && Math.abs(s.segIdx - ownSeg) <= 5) continue;
            const dx = s.dx, dz = s.dz;
            let t = s.lenSq > 1e-6 ? ((qx - s.x0) * dx + (qz - s.z0) * dz) / s.lenSq : 0;
            if (t < 0) t = 0; else if (t > 1) t = 1;
            const px_ = s.x0 + t * dx, pz_ = s.z0 + t * dz;
            const d2 = (qx - px_) * (qx - px_) + (qz - pz_) * (qz - pz_);
            const limit = s.hw + (sameRt ? 0.35 : extraOther);
            if (d2 < limit * limit) return true;
          }
          return false;
        };
        const checkSide = (side, runs, cur) => {
          /* Dejar libres los empalmes de inicio/fin de ruta y portones de la Fortaleza */
          if (i < 2 || i > pts.length - 3) return null;
          const gx = p.x + nx * side * (hw + 0.42);
          const gz = p.z + nz * side * (hw + 0.42);
          const ox = p.x + nx * side * (hw + 2.0);
          const oz = p.z + nz * side * (hw + 2.0);
          if (Math.hypot(gx - FORT_X, gz - (FORT_Z - FORT_R)) < 9.5 || Math.hypot(gx - (FORT_X + FORT_R), gz - FORT_STAIR_Z) < 9.5) return null;
          if (hitsRoad(gx, gz, i, 2.0) || hitsRoad(ox, oz, i, 1.0)) return null;
          const gy = getTerrainHeight(gx, gz) + 0.14;
          const outY = getTerrainHeight(gx + nx * side * 3.5, gz + nz * side * 3.5);
          const needRail = (gy - outY > 0.25) || gy > 8.5;
          if (needRail) {
            if (!cur) {
              cur = [];
              runs.push(cur);
            }
            cur.push({ x: gx, y: gy, z: gz, seg: i });
            return cur;
          }
          return null;
        };
        curRunL = checkSide(1, railRunsL, curRunL);
        curRunR = checkSide(-1, railRunsR, curRunR);
      }
    }

    /* Veredas 3D en rutas curvas (Casabó, Rotonda y conectores hacia Villa del Cerro) */
    if (rt.hasSidewalk && !rt.isVcGrid) {
      const segCount = rt.closed ? pts.length - 1 : 0;
      /* Subdividir suavemente a pasos de ~1.8 m para recortes precisos en cruces */
      const dense = [];
      let dLen = 0;
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i], b = pts[i + 1];
        const sLen = Math.hypot(b.x - a.x, b.z - a.z);
        const subs = Math.max(1, Math.ceil(sLen / 1.8));
        for (let s = 0; s < subs; s++) {
          const t = s / subs;
          const px = a.x + (b.x - a.x) * t;
          const pz = a.z + (b.z - a.z) * t;
          if (dense.length) {
            const lp_ = dense[dense.length - 1];
            dLen += Math.hypot(px - lp_.x, pz - lp_.z);
          }
          dense.push({ x: px, z: pz, len: dLen, segIdx: i });
        }
      }
      const lastP = pts[pts.length - 1];
      if (dense.length) {
        const lp_ = dense[dense.length - 1];
        dLen += Math.hypot(lastP.x - lp_.x, lastP.z - lp_.z);
      }
      dense.push({ x: lastP.x, z: lastP.z, len: dLen, segIdx: Math.max(0, pts.length - 2) });

      /* Tangente y normal unitaria en cada muestra */
      const dCount = dense.length;
      for (let k = 0; k < dCount; k++) {
        const prev = k === 0 ? (rt.closed ? dense[dCount - 2] : dense[0]) : dense[k - 1];
        const next = k === dCount - 1 ? (rt.closed ? dense[1] : dense[dCount - 1]) : dense[k + 1];
        let tx = next.x - prev.x, tz = next.z - prev.z;
        const tl = Math.hypot(tx, tz) || 1;
        dense[k].tx = tx / tl;
        dense[k].tz = tz / tl;
      }

      /* Rotonda lleva vereda solo en el borde exterior (side = -1); las demás a ambos lados */
      const sides = rt.name === 'rotonda' ? [-1] : [1, -1];
      const evalSampleAt = (k0, k1, frac, side) => {
        const a = dense[k0], b = dense[k1];
        const x = a.x + (b.x - a.x) * frac;
        const z = a.z + (b.z - a.z) * frac;
        let tx = a.tx + (b.tx - a.tx) * frac;
        let tz = a.tz + (b.tz - a.tz) * frac;
        const tl = Math.hypot(tx, tz) || 1;
        tx /= tl; tz /= tl;
        const ox = side * (-tz), oz = side * tx;
        const ix = x + ox * hw, iz = z + oz * hw;
        const len = a.len + (b.len - a.len) * frac;
        const segIdx = frac < 0.5 ? a.segIdx : b.segIdx;
        return { ix, iz, ox, oz, tx, tz, len, segIdx };
      };
      const computeSafeWidth = (sp) => {
        let w = clampWidthForMansion(sp.ix, sp.iz, sp.ox, sp.oz, SIDEWALK_TOTAL_W);
        const ex = sp.ix + sp.ox * w, ez = sp.iz + sp.oz * w;
        if (!hitsOtherAsphalt(ex, ez, rt.name, sp.segIdx, 0.04, false, segCount)) return w;
        let lo = SIDEWALK_CURB_W, hi = w;
        if (hitsOtherAsphalt(sp.ix + sp.ox * lo, sp.iz + sp.oz * lo, rt.name, sp.segIdx, 0.04, false, segCount)) {
          return SIDEWALK_CURB_W;
        }
        for (let it = 0; it < 7; it++) {
          const mid = (lo + hi) * 0.5;
          if (hitsOtherAsphalt(sp.ix + sp.ox * mid, sp.iz + sp.oz * mid, rt.name, sp.segIdx, 0.04, false, segCount)) hi = mid;
          else lo = mid;
        }
        return lo;
      };

      for (const side of sides) {
        const runs = [];
        let curRun = null;
        let prevHit = true;
        for (let k = 0; k < dCount; k++) {
          const sp = evalSampleAt(k, k, 0, side);
          const hit = hitsOtherAsphalt(sp.ix, sp.iz, rt.name, sp.segIdx, 0.05, false, segCount);

          if (k === 0) {
            if (!hit) {
              const w = computeSafeWidth(sp);
              curRun = { pts: [{ ...sp, w, baseY: getTerrainHeight(sp.ix, sp.iz) }], startClipped: false, endClipped: false };
              runs.push(curRun);
            }
          } else {
            if (prevHit && !hit) {
              /* Transición dentro -> fuera de calzada ajena: bisección exacta al borde del asfalto */
              let lo = 0, hi = 1;
              for (let it = 0; it < 7; it++) {
                const mid = (lo + hi) * 0.5;
                const mp = evalSampleAt(k - 1, k, mid, side);
                if (hitsOtherAsphalt(mp.ix, mp.iz, rt.name, mp.segIdx, 0.05, false, segCount)) lo = mid;
                else hi = mid;
              }
              const cutP = evalSampleAt(k - 1, k, hi, side);
              const cutW = computeSafeWidth(cutP);
              const w = computeSafeWidth(sp);
              curRun = {
                pts: [{ ...cutP, w: cutW, baseY: getTerrainHeight(cutP.ix, cutP.iz) }],
                startClipped: true,
                endClipped: false
              };
              if (Math.hypot(sp.ix - cutP.ix, sp.iz - cutP.iz) > 0.05) {
                curRun.pts.push({ ...sp, w, baseY: getTerrainHeight(sp.ix, sp.iz) });
              }
              runs.push(curRun);
            } else if (!prevHit && hit) {
              /* Transición fuera -> dentro de calzada ajena: bisección exacta y cierre del tramo */
              let lo = 0, hi = 1;
              for (let it = 0; it < 7; it++) {
                const mid = (lo + hi) * 0.5;
                const mp = evalSampleAt(k - 1, k, mid, side);
                if (hitsOtherAsphalt(mp.ix, mp.iz, rt.name, mp.segIdx, 0.05, false, segCount)) hi = mid;
                else lo = mid;
              }
              const cutP = evalSampleAt(k - 1, k, lo, side);
              const cutW = computeSafeWidth(cutP);
              if (curRun) {
                const last = curRun.pts[curRun.pts.length - 1];
                if (Math.hypot(cutP.ix - last.ix, cutP.iz - last.iz) > 0.05) {
                  curRun.pts.push({ ...cutP, w: cutW, baseY: getTerrainHeight(cutP.ix, cutP.iz) });
                }
                curRun.endClipped = true;
                curRun = null;
              }
            } else if (!prevHit && !hit && curRun) {
              const w = computeSafeWidth(sp);
              curRun.pts.push({ ...sp, w, baseY: getTerrainHeight(sp.ix, sp.iz) });
            }
          }
          prevHit = hit;
        }

        /* Unir costura de anillo cerrado (Rotonda) si el inicio y fin no fueron cortados */
        if (rt.closed && runs.length >= 2 && !runs[0].startClipped && !runs[runs.length - 1].endClipped) {
          const lastR = runs.pop();
          const firstR = runs[0];
          const merged = lastR.pts.concat(firstR.pts.slice(1));
          runs[0] = { pts: merged, startClipped: lastR.startClipped, endClipped: firstR.endClipped };
        }

        for (let ri = 0; ri < runs.length; ri++) {
          const rObj = runs[ri];
          if (rObj.pts.length < 2) continue;
          emitSidewalkStrip(rObj.pts, {
            startLen: rObj.startClipped ? 2.0 : 0,
            endLen: rObj.endClipped ? 2.0 : 0
          });
          const closedLoop = rt.closed && runs.length === 1 && !rObj.startClipped && !rObj.endClipped;
          if (!closedLoop) {
            const pStart = rObj.pts[0];
            const pEnd = rObj.pts[rObj.pts.length - 1];
            const regEp = (ep, dirX, dirZ, clipped) => {
              const cw = Math.min(SIDEWALK_CURB_W, ep.w);
              curvedEndpoints.push({
                ix: ep.ix, iz: ep.iz,
                bx: ep.ix + ep.ox * cw, bz: ep.iz + ep.oz * cw,
                ex: ep.ix + ep.ox * ep.w, ez: ep.iz + ep.oz * ep.w,
                ox: ep.ox, oz: ep.oz,
                dirX, dirZ,
                baseY: ep.baseY, w: ep.w,
                clipped, rtName: rt.name, matched: false
              });
            };
            regEp(pStart, -pStart.tx, -pStart.tz, rObj.startClipped);
            regEp(pEnd, pEnd.tx, pEnd.tz, rObj.endClipped);
          }
        }
      }
    }

    /* Construir guardarraíles 3D continuos e inclinados para cada tramo recolectado */
    const emitGuardrailRuns = (runs) => {
      const midHitsAnyRoad = (mx, mz, segA, segB) => {
        const list = _rgCells ? getRoadCell(mx, mz) : _roadSegments;
        if (!list || !list.length) return false;
        for (let si = 0; si < list.length; si++) {
          const s = list[si];
          if (mx < s.minX || mx > s.maxX || mz < s.minZ || mz > s.maxZ) continue;
          const sameRt = s.rtName === rt.name;
          if (sameRt && (Math.abs(s.segIdx - segA) <= 5 || Math.abs(s.segIdx - segB) <= 5)) continue;
          const dx = s.dx, dz = s.dz;
          let t = s.lenSq > 1e-6 ? ((mx - s.x0) * dx + (mz - s.z0) * dz) / s.lenSq : 0;
          if (t < 0) t = 0; else if (t > 1) t = 1;
          const px_ = s.x0 + t * dx, pz_ = s.z0 + t * dz;
          const d2 = (mx - px_) * (mx - px_) + (mz - pz_) * (mz - pz_);
          const limit = s.hw + (sameRt ? 0.25 : 1.4);
          if (d2 < limit * limit) return true;
        }
        return false;
      };
      for (const run of runs) {
        if (run.length < 2) continue;
        let postDist = 0;
        for (let k = 0; k < run.length; k++) {
          const a = run[k];
          if (k === 0 || k === run.length - 1 || postDist >= 4.2) {
            /* Poste vertical firmemente enterrado en el talud */
            guardrailPosts.push({ x: a.x, y: a.y - 0.85, z: a.z, sx: 0.18, sy: 1.82, sz: 0.18, c: 0x606870 });
            guardrailCaps.push({ x: a.x, y: a.y + 0.97, z: a.z, sx: 0.22, sy: 0.08, sz: 0.22, c: 0xffb300 });
            postDist = 0;
          }
          if (k > 0) {
            const prevA = run[k - 1];
            const mx = (prevA.x + a.x) * 0.5, mz = (prevA.z + a.z) * 0.5;
            if (midHitsAnyRoad(mx, mz, prevA.seg, a.seg)) continue;
            postDist += Math.hypot(a.x - prevA.x, a.z - prevA.z);
            /* Dos barras horizontales inclinadas 3D conectadas de punto a punto (superior e inferior) */
            railVert = push3DBeam(railPos, railIdx, railVert, prevA.x, prevA.y + 0.78, prevA.z, a.x, a.y + 0.78, a.z, 0.075, 0.11);
            railVert = push3DBeam(railPos, railIdx, railVert, prevA.x, prevA.y + 0.42, prevA.z, a.x, a.y + 0.42, a.z, 0.065, 0.07);
          }
        }
      }
    };
    emitGuardrailRuns(railRunsL);
    emitGuardrailRuns(railRunsR);
  }

  /* ===== 4B. VEREDAS, OCHAVAS AMARILLAS, CEBRAS, RAMPAS Y BOCAS DE TORMENTA EN VILLA DEL CERRO ===== */
  {
    /* Ancho disponible en un cuadrante (sx, sz) de un nodo (respeta el cerco intacto de la Mansión) */
    const getCornerWidths = (nx, nz, sx, sz, hwNS, hwEW) => {
      if (nx + sx * 24 === MANSION_X && nz + sz * 24 === MANSION_Z) {
        return {
          wX: Math.max(SIDEWALK_CURB_W, (24 - hwNS) - MANSION_FENCE_R),
          wZ: Math.max(SIDEWALK_CURB_W, (24 - hwEW) - MANSION_FENCE_R)
        };
      }
      return { wX: SIDEWALK_TOTAL_W, wZ: SIDEWALK_TOTAL_W };
    };

    /* 1. Emitir esquinas redondeadas internas (con cordón amarillo de ochava) y curvas exteriores en L */
    for (const nd of nodeMap.values()) {
      const { x: nx, z: nz } = nd;
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          /* Omitir lado Sur de la Rambla (vc_ew_14, z = 504) */
          if (nz === RAMBLA_ROAD_Z && sz > 0) continue;
          const armX = sx > 0 ? nd.eHw : nd.wHw;
          const armZ = sz > 0 ? nd.sHw : nd.nHw;
          const oppX = sx > 0 ? nd.wHw : nd.eHw;
          const oppZ = sz > 0 ? nd.nHw : nd.sHw;

          if (armX > 0 && armZ > 0) {
            /* Esquina interior 90° -> esquina redondeada estilo Montevideo + spandrel de asfalto */
            const hwNS = armZ, hwEW = armX;
            const ax = nx + sx * hwNS;
            const az = nz + sz * hwEW;
            const { wX, wZ } = getCornerWidths(nx, nz, sx, sz, hwNS, hwEW);
            const bx = ax + sx * wX;
            const bz = az + sz * wZ;
            const R = Math.min(SIDEWALK_CORNER_R, wX, wZ);
            const cx = ax + sx * R;
            const cz = az + sz * R;
            const rIn = Math.max(0, R - SIDEWALK_CURB_W);
            const yAxAz = getTerrainHeight(ax, az);
            const yCen = getTerrainHeight(cx, cz);

            const arcSegs = 6;
            const arcPts = [];
            for (let k = 0; k <= arcSegs; k++) {
              const th = (k / arcSegs) * (Math.PI * 0.5);
              const dx = -sx * Math.cos(th);
              const dz = -sz * Math.sin(th);
              const px = cx + dx * R, pz = cz + dz * R;
              const qx = cx + dx * rIn, qz = cz + dz * rIn;
              arcPts.push({
                px, pz, py: getTerrainHeight(px, pz),
                qx, qz, qy: getTerrainHeight(qx, qz),
                dx, dz, s: th * R
              });
            }

            for (let k = 0; k < arcSegs; k++) {
              const p0 = arcPts[k], p1 = arcPts[k + 1];
              /* Spandrel de asfalto en la curva para que jamás asome terreno fuera del cordón */
              pushOrientedTri(
                roadPos, roadUv, roadIdx,
                ax, yAxAz + 0.14, az, 0.5 + (ax - nx) * 0.08, (az - nz) * 0.14,
                p0.px, p0.py + 0.14, p0.pz, 0.5 + (p0.px - nx) * 0.08, (p0.pz - nz) * 0.14,
                p1.px, p1.py + 0.14, p1.pz, 0.5 + (p1.px - nx) * 0.08, (p1.pz - nz) * 0.14,
                0, 1, 0
              );
              /* Cara vertical curva del cordón (pintado amarillo prohibido estacionar en ochava) */
              const v0 = p0.s / SIDEWALK_CURB_JOINT_M;
              const v1 = p1.s / SIDEWALK_CURB_JOINT_M;
              const mdx = p0.dx + p1.dx, mdz = p0.dz + p1.dz;
              pushCurbQuad(
                p0.px, p0.py + 0.12, p0.pz, 0.0, v0,
                p1.px, p1.py + 0.12, p1.pz, 0.0, v1,
                p1.px, p1.py + 0.30, p1.pz, 0.32, v1,
                p0.px, p0.py + 0.30, p0.pz, 0.32, v0,
                mdx, 0, mdz,
                CURB_YELLOW_R, CURB_YELLOW_G, CURB_YELLOW_B
              );
              /* Borde superior curvo de cemento liso (0.30 m, pintado amarillo en ochava) */
              if (rIn > 0.01) {
                pushCurbQuad(
                  p0.px, p0.py + 0.30, p0.pz, 0.32, v0,
                  p1.px, p1.py + 0.30, p1.pz, 0.32, v1,
                  p1.qx, p1.qy + 0.30, p1.qz, 0.92, v1,
                  p0.qx, p0.qy + 0.30, p0.qz, 0.92, v0,
                  0, 1, 0,
                  CURB_YELLOW_R, CURB_YELLOW_G, CURB_YELLOW_B
                );
                /* Abanico de baldosas de cubitos alineado con las juntas de las veredas rectas */
                pushOrientedTri(
                  swTilePos, swTileUv, swTileIdx,
                  cx, yCen + 0.30, cz, (cx - bx) / SIDEWALK_TILE_REPEAT_M, (cz - bz) / SIDEWALK_TILE_REPEAT_M,
                  p0.qx, p0.qy + 0.30, p0.qz, (p0.qx - bx) / SIDEWALK_TILE_REPEAT_M, (p0.qz - bz) / SIDEWALK_TILE_REPEAT_M,
                  p1.qx, p1.qy + 0.30, p1.qz, (p1.qx - bx) / SIDEWALK_TILE_REPEAT_M, (p1.qz - bz) / SIDEWALK_TILE_REPEAT_M,
                  0, 1, 0
                );
              } else {
                pushCurbTri(
                  p0.px, p0.py + 0.30, p0.pz, 0.32, v0,
                  p1.px, p1.py + 0.30, p1.pz, 0.32, v1,
                  cx, yCen + 0.30, cz, 0.92, (v0 + v1) * 0.5,
                  0, 1, 0,
                  CURB_YELLOW_R, CURB_YELLOW_G, CURB_YELLOW_B
                );
              }
            }

            /* Extensión recta auxiliar en esquinas asimétricas (los 4 vértices de la Mansión) */
            if (wZ > R + 0.005) {
              emitSidewalkStrip([
                { ix: ax, iz: cz, ox: sx, oz: 0, w: wX, len: 0, baseY: getTerrainHeight(ax, cz) },
                { ix: ax, iz: bz, ox: sx, oz: 0, w: wX, len: wZ - R, baseY: getTerrainHeight(ax, bz) }
              ], { all: true });
            }
            if (wX > R + 0.005) {
              emitSidewalkStrip([
                { ix: cx, iz: az, ox: 0, oz: sz, w: wZ, len: 0, baseY: getTerrainHeight(cx, az) },
                { ix: bx, iz: az, ox: 0, oz: sz, w: wZ, len: wX - R, baseY: getTerrainHeight(bx, az) }
              ], { all: true });
            }
          } else if (armX === 0 && armZ === 0 && oppX > 0 && oppZ > 0) {
            /* Esquina exterior en L (NO, NE de Villa del Cerro y NE, SE de la calle en U) */
            const hwNS = oppZ, hwEW = oppX;
            const arcSegs = 6;
            const yN = getTerrainHeight(nx, nz);
            const runPts = [];
            let arcAcc = 0;
            for (let k = 0; k <= arcSegs; k++) {
              const th = (k / arcSegs) * (Math.PI * 0.5);
              const ct = Math.cos(th), st = Math.sin(th);
              const ix = nx + sx * hwNS * ct;
              const iz = nz + sz * hwEW * st;
              const ox = sx * ct, oz = sz * st;
              if (k > 0) arcAcc += Math.hypot(ix - runPts[k - 1].ix, iz - runPts[k - 1].iz);
              runPts.push({ ix, iz, ox, oz, w: SIDEWALK_TOTAL_W, len: arcAcc, baseY: getTerrainHeight(ix, iz) });
            }
            for (let k = 0; k < arcSegs; k++) {
              const p0 = runPts[k], p1 = runPts[k + 1];
              pushOrientedTri(
                roadPos, roadUv, roadIdx,
                nx, yN + 0.14, nz, 0.5, 0,
                p0.ix, p0.baseY + 0.14, p0.iz, 0.5 + (p0.ix - nx) * 0.08, (p0.iz - nz) * 0.14,
                p1.ix, p1.baseY + 0.14, p1.iz, 0.5 + (p1.ix - nx) * 0.08, (p1.iz - nz) * 0.14,
                0, 1, 0
              );
            }
            emitSidewalkStrip(runPts, { all: true });
          }
        }
      }

      /* Cebras peatonales, bajadas de esquina y bocas de tormenta en cruces principales de Villa del Cerro */
      const isMainNode =
        nx === 216 || nx === 264 || nx === 456 ||
        nz === -168 || nz === -24 || nz === 168 || nz === RAMBLA_ROAD_Z;
      const nearMansion = Math.abs(nx - MANSION_X) < 30 && Math.abs(nz - MANSION_Z) < 30;
      if (isMainNode && !nearMansion) {
        const crossArms = [
          { hw: nd.nHw, crossHw: Math.max(nd.wHw, nd.eHw), dx: 0, dz: -1, hasL: nd.wHw > 0, hasR: nd.eHw > 0 },
          { hw: nd.sHw, crossHw: Math.max(nd.wHw, nd.eHw), dx: 0, dz: 1,  hasL: nd.wHw > 0, hasR: nd.eHw > 0 },
          { hw: nd.wHw, crossHw: Math.max(nd.nHw, nd.sHw), dx: -1, dz: 0, hasL: nd.nHw > 0, hasR: nd.sHw > 0 },
          { hw: nd.eHw, crossHw: Math.max(nd.nHw, nd.sHw), dx: 1, dz: 0,  hasL: nd.nHw > 0, hasR: nd.sHw > 0 }
        ];
        for (let ai = 0; ai < crossArms.length; ai++) {
          const arm = crossArms[ai];
          if (arm.hw <= 0 || arm.crossHw <= 0) continue;
          const zOff = arm.crossHw + SIDEWALK_CORNER_R + 1.45;
          const zx = nx + arm.dx * zOff;
          const zz = nz + arm.dz * zOff;
          if (zz >= RAMBLA_SOUTH_Z - 0.8) continue;
          if (hitsOtherAsphalt(zx, zz, '__none__', -1, -0.5, true)) continue;
          emitZebra(zx, zz, arm.dx, arm.dz, arm.hw * 2, 2.7);

          /* Rampas de accesibilidad alineadas con la cebra a cada lado de la vereda */
          const px = -arm.dz, pz = arm.dx;
          for (const side of [-1, 1]) {
            const rx = zx + px * side * arm.hw;
            const rz = zz + pz * side * arm.hw;
            if (rz >= RAMBLA_SOUTH_Z - 0.5) continue;
            if (Math.abs(rx - MANSION_X) < MANSION_FENCE_R + 1.0 && Math.abs(rz - MANSION_Z) < MANSION_FENCE_R + 1.0) continue;
            emitCurbRamp(rx, rz, px * side, pz * side, arm.dx, arm.dz);
          }
        }
      }
      /* Bocas de tormenta en cunetas antes de esquinas (alternadas para realismo urbano) */
      if ((Math.abs(nx + nz) % 96) === 0 && !nearMansion && nz < RAMBLA_ROAD_Z) {
        if (nd.eHw > 0 && nd.sHw > 0) {
          emitStormDrain(nx + nd.sHw + SIDEWALK_CORNER_R + 4.8, nz + nd.eHw, 0, 1, 1, 0);
        }
        if (nd.wHw > 0 && nd.nHw > 0) {
          emitStormDrain(nx - nd.nHw - SIDEWALK_CORNER_R - 4.8, nz - nd.wHw, 0, -1, -1, 0);
        }
      }
    }

    /* Cebras peatonales en los 5 accesos a la Rotonda de Casabó */
    for (const [angDeg, wArm] of [[-90, 11.4], [38, 11.0], [180, 10.6], [0, 10.6], [90, 10.2]]) {
      const ang = (angDeg * Math.PI) / 180;
      const dx = Math.cos(ang), dz = Math.sin(ang);
      const dist = ROTONDA_R + 7.2;
      const zx = ROTONDA_X + dx * dist;
      const zz = ROTONDA_Z + dz * dist;
      emitZebra(zx, zz, dx, dz, wArm, 2.6);
    }

    /* Parches de asfalto en esquinas SO y SE de Villa del Cerro contra la Rambla (z = 504..509.4) */
    for (const [cx_, hwN_, sx_] of [[216, vcNsHw[0], -1], [456, vcNsHw[5], 1]]) {
      const z0 = RAMBLA_ROAD_Z, z1 = RAMBLA_ROAD_Z + vcEwHw[vcEwHw.length - 1];
      const x0 = cx_, x1 = cx_ + sx_ * hwN_;
      const y00 = getTerrainHeight(x0, z0) + 0.14;
      const y10 = getTerrainHeight(x1, z0) + 0.14;
      const y11 = getTerrainHeight(x1, z1) + 0.14;
      const y01 = getTerrainHeight(x0, z1) + 0.14;
      pushOrientedQuad(
        roadPos, roadUv, roadIdx,
        x0, y00, z0, 0.5, 0,
        x1, y10, z0, 1.0, 0,
        x1, y11, z1, 1.0, (z1 - z0) * 0.14,
        x0, y01, z1, 0.5, (z1 - z0) * 0.14,
        0, 1, 0
      );
    }

    /* Helper para emitir tramos rectos de Villa del Cerro recortando contra conectores curvos de Casabó */
    const emitVcStraightSide = (x0, z0, x1, z1, ox, oz, rtName, capStart, capEnd, yellowStart = 0, yellowEnd = 0) => {
      const totalL = Math.hypot(x1 - x0, z1 - z0);
      if (totalL < 0.08) return;
      const tx = (x1 - x0) / totalL;
      const tz = (z1 - z0) / totalL;
      const steps = Math.max(1, Math.ceil(totalL / 2.2));
      const evalAt = (frac) => {
        const ix = x0 + (x1 - x0) * frac;
        const iz = z0 + (z1 - z0) * frac;
        const w = clampWidthForMansion(ix, iz, ox, oz, SIDEWALK_TOTAL_W);
        return { ix, iz, ox, oz, w, len: Math.abs(tx) > 0.5 ? ix : iz, baseY: getTerrainHeight(ix, iz) };
      };
      const runs = [];
      let curRun = null;
      let prevHit = true;
      for (let s = 0; s <= steps; s++) {
        const frac = s / steps;
        const pt = evalAt(frac);
        const hit = hitsOtherAsphalt(pt.ix, pt.iz, rtName, -1, 0.05, true);
        if (s === 0) {
          if (!hit) {
            curRun = { pts: [pt], startClipped: false, endClipped: false };
            runs.push(curRun);
          }
        } else {
          if (prevHit && !hit) {
            let lo = (s - 1) / steps, hi = frac;
            for (let it = 0; it < 7; it++) {
              const mid = (lo + hi) * 0.5;
              const mp = evalAt(mid);
              if (hitsOtherAsphalt(mp.ix, mp.iz, rtName, -1, 0.05, true)) lo = mid;
              else hi = mid;
            }
            const cutP = evalAt(hi);
            curRun = { pts: [cutP], startClipped: true, endClipped: false };
            if (Math.hypot(pt.ix - cutP.ix, pt.iz - cutP.iz) > 0.04) curRun.pts.push(pt);
            runs.push(curRun);
          } else if (!prevHit && hit) {
            let lo = (s - 1) / steps, hi = frac;
            for (let it = 0; it < 7; it++) {
              const mid = (lo + hi) * 0.5;
              const mp = evalAt(mid);
              if (hitsOtherAsphalt(mp.ix, mp.iz, rtName, -1, 0.05, true)) hi = mid;
              else lo = mid;
            }
            const cutP = evalAt(lo);
            if (curRun) {
              const last = curRun.pts[curRun.pts.length - 1];
              if (Math.hypot(cutP.ix - last.ix, cutP.iz - last.iz) > 0.04) curRun.pts.push(cutP);
              curRun.endClipped = true;
              curRun = null;
            }
          } else if (!prevHit && !hit && curRun) {
            curRun.pts.push(pt);
          }
        }
        prevHit = hit;
      }

      for (let ri = 0; ri < runs.length; ri++) {
        const rObj = runs[ri];
        if (rObj.pts.length < 2) continue;
        const yOpts = {
          startLen: rObj.startClipped ? 2.0 : (ri === 0 ? yellowStart : 0),
          endLen: rObj.endClipped ? 2.0 : (ri === runs.length - 1 ? yellowEnd : 0)
        };
        emitSidewalkStrip(rObj.pts, yOpts);
        const pS = rObj.pts[0], pE = rObj.pts[rObj.pts.length - 1];
        if (rObj.startClipped) {
          const cw = Math.min(SIDEWALK_CURB_W, pS.w);
          curvedEndpoints.push({
            ix: pS.ix, iz: pS.iz, bx: pS.ix + ox * cw, bz: pS.iz + oz * cw,
            ex: pS.ix + ox * pS.w, ez: pS.iz + oz * pS.w,
            ox, oz, dirX: -tx, dirZ: -tz, baseY: pS.baseY, w: pS.w,
            clipped: true, rtName, matched: false
          });
        } else if (capStart) {
          emitSidewalkCap(pS, -tx, -tz);
        }
        if (rObj.endClipped) {
          const cw = Math.min(SIDEWALK_CURB_W, pE.w);
          curvedEndpoints.push({
            ix: pE.ix, iz: pE.iz, bx: pE.ix + ox * cw, bz: pE.iz + oz * cw,
            ex: pE.ix + ox * pE.w, ez: pE.iz + oz * pE.w,
            ox, oz, dirX: tx, dirZ: tz, baseY: pE.baseY, w: pE.w,
            clipped: true, rtName, matched: false
          });
        } else if (capEnd) {
          emitSidewalkCap(pE, tx, tz);
        }
      }
    };

    /* 2. Emitir todos los tramos rectos Norte-Sur de Villa del Cerro + vc_u_este + Terminal del Cerro */
    const nsSpecs = vcNsX.map((x, i) => ({ x, hw: vcNsHw[i], zList: vcEwZ, name: 'vc_ns_' + i }));
    nsSpecs.push({ x: 552, hw: vcUEsteHw, zList: [120, 168], name: 'vc_u_este' });
    nsSpecs.push({ x: 408, hw: vcTcTurquiaHw, zList: [-288, -168], name: 'vc_tc_turquia' });
    nsSpecs.push({ x: 536, hw: vcTcTabarezHw, zList: [-288, -168], name: 'vc_tc_tabarez' });
    nsSpecs.push({ x: 600, hw: vcTcEsteHw,    zList: [-288, -168], name: 'vc_tc_este' });
    for (const sp of nsSpecs) {
      if (sp.hw <= 0) continue;
      for (let j = 0; j < sp.zList.length - 1; j++) {
        const zA = sp.zList[j], zB = sp.zList[j + 1];
        const ndA = getNode(sp.x, zA), ndB = getNode(sp.x, zB);
        for (const side of [-1, 1]) {
          const armA = side > 0 ? ndA.eHw : ndA.wHw;
          const armB = side > 0 ? ndB.eHw : ndB.wHw;
          let zStart = zA;
          if (armA > 0) {
            const cw = getCornerWidths(sp.x, zA, side, 1, sp.hw, armA);
            zStart = zA + armA + cw.wZ;
          }
          let zEnd = zB;
          let capEnd = false;
          if (armB > 0) {
            const cw = getCornerWidths(sp.x, zB, side, -1, sp.hw, armB);
            zEnd = zB - armB - cw.wZ;
          } else if (zB === RAMBLA_ROAD_Z) {
            /* Borde exterior oeste (x=216) o este (x=456) llegando hasta la vereda de la Rambla */
            zEnd = RAMBLA_SOUTH_Z;
            capEnd = true;
          }
          const ix = sp.x + side * sp.hw;
          emitVcStraightSide(ix, zStart, ix, zEnd, side, 0, sp.name, false, capEnd, armA > 0 ? 2.2 : 0, armB > 0 ? 2.2 : 0);
        }
      }
    }

    /* 3. Emitir todos los tramos rectos Este-Oeste de Villa del Cerro + vc_u_norte / vc_u_sur + Terminal del Cerro */
    const ewSpecs = vcEwZ.map((z, j) => ({ z, hw: vcEwHw[j], xList: vcNsX, name: 'vc_ew_' + j }));
    ewSpecs.push({ z: 120, hw: vcUNorteHw, xList: [456, 552], name: 'vc_u_norte' });
    ewSpecs.push({ z: 168, hw: vcUSurHw, xList: [456, 552], name: 'vc_u_sur' });
    ewSpecs.push({ z: -168, hw: vcTcRamirezHw,    xList: [456, 536, 600], name: 'vc_tc_ramirez' });
    ewSpecs.push({ z: -288, hw: vcTcCastellinoHw, xList: [408, 536, 600], name: 'vc_tc_castellino' });
    for (const sp of ewSpecs) {
      if (sp.hw <= 0) continue;
      for (let i = 0; i < sp.xList.length - 1; i++) {
        const xA = sp.xList[i], xB = sp.xList[i + 1];
        const ndA = getNode(xA, sp.z), ndB = getNode(xB, sp.z);
        for (const side of [-1, 1]) {
          if (sp.z === RAMBLA_ROAD_Z && side > 0) continue; /* Omitir lado Sur de vc_ew_14 (Rambla) */
          const armA = side > 0 ? ndA.sHw : ndA.nHw;
          const armB = side > 0 ? ndB.sHw : ndB.nHw;
          let xStart = xA;
          if (armA > 0) {
            const cw = getCornerWidths(xA, sp.z, 1, side, armA, sp.hw);
            xStart = xA + armA + cw.wX;
          }
          let xEnd = xB;
          if (armB > 0) {
            const cw = getCornerWidths(xB, sp.z, -1, side, armB, sp.hw);
            xEnd = xB - armB - cw.wX;
          }
          const iz = sp.z + side * sp.hw;
          emitVcStraightSide(xStart, iz, xEnd, iz, 0, side, sp.name, false, false, armA > 0 ? 2.2 : 0, armB > 0 ? 2.2 : 0);
        }
      }
    }
  }

  /* ===== 4C. EMPALME Y CIERRE DE ESQUINAS CURVAS (CASABÓ, ROTONDA, CONECTORES Y CALLES EDITADAS) ===== */
  {
    const pairs = [];
    for (let i = 0; i < curvedEndpoints.length; i++) {
      const A = curvedEndpoints[i];
      for (let j = i + 1; j < curvedEndpoints.length; j++) {
        const B = curvedEndpoints[j];
        if (A.rtName === B.rtName) continue;
        if (!A.clipped && !B.clipped) continue;
        const dIn = Math.hypot(A.ix - B.ix, A.iz - B.iz);
        if (dIn > 6.8) continue;
        const dOut = Math.hypot(A.ex - B.ex, A.ez - B.ez);
        if (dOut > 11.5) continue;
        const dirDot = A.dirX * B.dirX + A.dirZ * B.dirZ;
        if (dirDot > 0.85) continue;
        pairs.push({ i, j, score: dIn + dOut * 0.25 });
      }
    }
    pairs.sort((a, b) => a.score - b.score);

    const intersectRays2D = (ax, az, adx, adz, bx, bz, bdx, bdz) => {
      const det = adx * (-bdz) - adz * (-bdx);
      if (Math.abs(det) < 0.14) return null;
      const rx = bx - ax, rz = bz - az;
      const s = (rx * (-bdz) - rz * (-bdx)) / det;
      const u = (adx * rz - adz * rx) / det;
      if (s < -0.6 || s > 6.2 || u < -0.6 || u > 6.2) return null;
      return { x: ax + adx * s, z: az + adz * s };
    };

    for (let pi = 0; pi < pairs.length; pi++) {
      const A = curvedEndpoints[pairs[pi].i];
      const B = curvedEndpoints[pairs[pi].j];
      if (A.matched || B.matched) continue;
      A.matched = true;
      B.matched = true;

      /* Vértice exterior de esquina (intersección de bordes exteriores o punto medio empujado) */
      let pOut = intersectRays2D(A.ex, A.ez, A.dirX, A.dirZ, B.ex, B.ez, B.dirX, B.dirZ);
      const midOutX = (A.ex + B.ex) * 0.5;
      const midOutZ = (A.ez + B.ez) * 0.5;
      if (!pOut || Math.hypot(pOut.x - midOutX, pOut.z - midOutZ) > 5.0 || hitsOtherAsphalt(pOut.x, pOut.z, '__none__', -1, 0.02)) {
        const nox = A.ox + B.ox, noz = A.oz + B.oz;
        const nLen = Math.hypot(nox, noz) || 1;
        const candX = midOutX + (nox / nLen) * 0.45;
        const candZ = midOutZ + (noz / nLen) * 0.45;
        pOut = !hitsOtherAsphalt(candX, candZ, '__none__', -1, 0.02)
          ? { x: candX, z: candZ }
          : { x: midOutX, z: midOutZ };
      }

      /* Curva Bezier suave uniendo ambos cordones de esquina (A -> B) sin invadir asfalto */
      let ctrlIn = intersectRays2D(A.ix, A.iz, A.dirX, A.dirZ, B.ix, B.iz, B.dirX, B.dirZ);
      const midInX = (A.ix + B.ix) * 0.5;
      const midInZ = (A.iz + B.iz) * 0.5;
      if (!ctrlIn || Math.hypot(ctrlIn.x - midInX, ctrlIn.z - midInZ) > 3.8 || hitsOtherAsphalt(ctrlIn.x, ctrlIn.z, '__none__', -1, -0.1)) {
        ctrlIn = { x: midInX, z: midInZ };
      }
      let ctrlMid = intersectRays2D(A.bx, A.bz, A.dirX, A.dirZ, B.bx, B.bz, B.dirX, B.dirZ);
      const midBx = (A.bx + B.bx) * 0.5;
      const midBz = (A.bz + B.bz) * 0.5;
      if (!ctrlMid || Math.hypot(ctrlMid.x - midBx, ctrlMid.z - midBz) > 3.8) {
        ctrlMid = { x: midBx, z: midBz };
      }

      const steps = 6;
      const yOut = getTerrainHeight(pOut.x, pOut.z);
      const curvePts = [];
      let cAcc = 0;
      for (let k = 0; k <= steps; k++) {
        const t = k / steps;
        const omt = 1 - t;
        const ix = omt * omt * A.ix + 2 * omt * t * ctrlIn.x + t * t * B.ix;
        const iz = omt * omt * A.iz + 2 * omt * t * ctrlIn.z + t * t * B.iz;
        const bx = omt * omt * A.bx + 2 * omt * t * ctrlMid.x + t * t * B.bx;
        const bz = omt * omt * A.bz + 2 * omt * t * ctrlMid.z + t * t * B.bz;
        if (k > 0) cAcc += Math.hypot(ix - curvePts[k - 1].ix, iz - curvePts[k - 1].iz);
        curvePts.push({
          ix, iz, iy: getTerrainHeight(ix, iz),
          bx, bz, by: getTerrainHeight(bx, bz),
          s: cAcc
        });
      }

      /* Proyección UV local coherente con la dirección del tramo A (evita cortes de textura en esquinas curvas) */
      const localU = (px_, pz_) => ((px_ - A.bx) * A.ox + (pz_ - A.bz) * A.oz) / SIDEWALK_TILE_REPEAT_M;
      const localV = (px_, pz_) => ((px_ - A.bx) * A.dirX + (pz_ - A.bz) * A.dirZ) / SIDEWALK_TILE_REPEAT_M;

      const avgRoadNx = -(A.ox + B.ox);
      const avgRoadNz = -(A.oz + B.oz);
      for (let k = 0; k < steps; k++) {
        const c0 = curvePts[k], c1 = curvePts[k + 1];
        const v0 = c0.s / SIDEWALK_CURB_JOINT_M;
        const v1 = c1.s / SIDEWALK_CURB_JOINT_M;
        /* Cara vertical del cordón curvo (pintado amarillo en ochava) */
        pushCurbQuad(
          c0.ix, c0.iy + 0.12, c0.iz, 0.0, v0,
          c1.ix, c1.iy + 0.12, c1.iz, 0.0, v1,
          c1.ix, c1.iy + 0.30, c1.iz, 0.32, v1,
          c0.ix, c0.iy + 0.30, c0.iz, 0.32, v0,
          avgRoadNx, 0, avgRoadNz,
          CURB_YELLOW_R, CURB_YELLOW_G, CURB_YELLOW_B
        );
        /* Borde superior de cemento liso (0.30 m, pintado amarillo en ochava) */
        pushCurbQuad(
          c0.ix, c0.iy + 0.30, c0.iz, 0.32, v0,
          c1.ix, c1.iy + 0.30, c1.iz, 0.32, v1,
          c1.bx, c1.by + 0.30, c1.bz, 0.92, v1,
          c0.bx, c0.by + 0.30, c0.bz, 0.92, v0,
          0, 1, 0,
          CURB_YELLOW_R, CURB_YELLOW_G, CURB_YELLOW_B
        );
        /* Abanico de baldosas de cubitos hasta el vértice exterior de la esquina */
        pushOrientedTri(
          swTilePos, swTileUv, swTileIdx,
          pOut.x, yOut + 0.30, pOut.z, localU(pOut.x, pOut.z), localV(pOut.x, pOut.z),
          c0.bx, c0.by + 0.30, c0.bz, localU(c0.bx, c0.bz), localV(c0.bx, c0.bz),
          c1.bx, c1.by + 0.30, c1.bz, localU(c1.bx, c1.bz), localV(c1.bx, c1.bz),
          0, 1, 0
        );
      }
      /* Triángulos laterales cerrando los bordes A_out..A_mid y B_mid..B_out */
      pushOrientedTri(
        swTilePos, swTileUv, swTileIdx,
        pOut.x, yOut + 0.30, pOut.z, localU(pOut.x, pOut.z), localV(pOut.x, pOut.z),
        A.ex, A.baseY + 0.30, A.ez, localU(A.ex, A.ez), localV(A.ex, A.ez),
        A.bx, A.baseY + 0.30, A.bz, localU(A.bx, A.bz), localV(A.bx, A.bz),
        0, 1, 0
      );
      pushOrientedTri(
        swTilePos, swTileUv, swTileIdx,
        pOut.x, yOut + 0.30, pOut.z, localU(pOut.x, pOut.z), localV(pOut.x, pOut.z),
        B.bx, B.baseY + 0.30, B.bz, localU(B.bx, B.bz), localV(B.bx, B.bz),
        B.ex, B.baseY + 0.30, B.ez, localU(B.ex, B.ez), localV(B.ex, B.ez),
        0, 1, 0
      );
      /* Falda exterior de contención alrededor del vértice exterior de la esquina */
      const skA = Math.min(A.baseY + 0.12, getTerrainHeight(A.ex, A.ez) - 1.6);
      const skP = Math.min(yOut + 0.12, getTerrainHeight(pOut.x, pOut.z) - 1.6);
      const skB = Math.min(B.baseY + 0.12, getTerrainHeight(B.ex, B.ez) - 1.6);
      const lenAP = Math.hypot(pOut.x - A.ex, pOut.z - A.ez);
      const lenPB = Math.hypot(B.ex - pOut.x, B.ez - pOut.z);
      if (lenAP > 0.04) {
        pushCurbQuad(
          A.ex, A.baseY + 0.30, A.ez, 0.92, 0,
          pOut.x, yOut + 0.30, pOut.z, 0.92, lenAP / SIDEWALK_CURB_JOINT_M,
          pOut.x, skP, pOut.z, 0.92 + (yOut + 0.30 - skP) / 0.50, lenAP / SIDEWALK_CURB_JOINT_M,
          A.ex, skA, A.ez, 0.92 + (A.baseY + 0.30 - skA) / 0.50, 0,
          A.ox, 0, A.oz,
          1, 1, 1
        );
      }
      if (lenPB > 0.04) {
        pushCurbQuad(
          pOut.x, yOut + 0.30, pOut.z, 0.92, 0,
          B.ex, B.baseY + 0.30, B.ez, 0.92, lenPB / SIDEWALK_CURB_JOINT_M,
          B.ex, skB, B.ez, 0.92 + (B.baseY + 0.30 - skB) / 0.50, lenPB / SIDEWALK_CURB_JOINT_M,
          pOut.x, skP, pOut.z, 0.92 + (yOut + 0.30 - skP) / 0.50, 0,
          B.ox, 0, B.oz,
          1, 1, 1
        );
      }
    }

    /* Cerrar con tapa de cemento cualquier extremo abierto (ej. empalmes con las 4 rutas de la Fortaleza) */
    for (let i = 0; i < curvedEndpoints.length; i++) {
      const ep = curvedEndpoints[i];
      if (!ep.matched) emitSidewalkCap(ep, ep.dirX, ep.dirZ);
    }
  }

  sampledRoutes.streetLampSites = streetLampSites;

  /* Malla de asfalto */
  const roadGeo = new THREE.BufferGeometry();
  roadGeo.setAttribute('position', new THREE.Float32BufferAttribute(roadPos, 3));
  roadGeo.setAttribute('uv', new THREE.Float32BufferAttribute(roadUv, 2));
  roadGeo.setIndex(roadIdx);
  roadGeo.computeVertexNormals();
  const roadMat = new THREE.MeshLambertMaterial({
    map: asTex,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1
  });
  const roadMesh = new THREE.Mesh(roadGeo, roadMat);
  roadMesh.receiveShadow = true;
  rtGroup.add(roadMesh);
  worldRefs.road = roadMesh;

  /* Malla de banquinas / cordones clásicos (solo las 4 rutas excluidas de la Fortaleza) */
  if (curbPos.length) {
    const curbGeo = new THREE.BufferGeometry();
    curbGeo.setAttribute('position', new THREE.Float32BufferAttribute(curbPos, 3));
    curbGeo.setIndex(curbIdx);
    curbGeo.computeVertexNormals();
    const curbMesh = new THREE.Mesh(curbGeo, markShared(new THREE.MeshLambertMaterial({ color: 0x8f8c84 })));
    curbMesh.receiveShadow = true;
    rtGroup.add(curbMesh);
  }

  /* Mallas 3D unificadas de veredas: cordón con ochavas amarillas (vertexColors) + baldosas HD de 9 panes */
  if (swCurbPos.length) {
    while (swCurbCol.length < swCurbPos.length) swCurbCol.push(1, 1, 1);
    const swCurbGeo = new THREE.BufferGeometry();
    swCurbGeo.setAttribute('position', new THREE.Float32BufferAttribute(swCurbPos, 3));
    swCurbGeo.setAttribute('uv', new THREE.Float32BufferAttribute(swCurbUv, 2));
    swCurbGeo.setAttribute('color', new THREE.Float32BufferAttribute(swCurbCol, 3));
    swCurbGeo.setIndex(swCurbIdx);
    swCurbGeo.computeVertexNormals();
    const swCurbMat = new THREE.MeshLambertMaterial({
      map: swCurbTex,
      vertexColors: true
    });
    const sidewalkCurbMesh = new THREE.Mesh(swCurbGeo, swCurbMat);
    sidewalkCurbMesh.receiveShadow = true;
    rtGroup.add(sidewalkCurbMesh);
    worldRefs.sidewalkCurb = sidewalkCurbMesh;
  }
  if (swTilePos.length) {
    const swTileGeo = new THREE.BufferGeometry();
    swTileGeo.setAttribute('position', new THREE.Float32BufferAttribute(swTilePos, 3));
    swTileGeo.setAttribute('uv', new THREE.Float32BufferAttribute(swTileUv, 2));
    swTileGeo.setIndex(swTileIdx);
    swTileGeo.computeVertexNormals();
    const swTileMat = new THREE.MeshLambertMaterial({
      map: swTileTex
    });
    const sidewalkTileMesh = new THREE.Mesh(swTileGeo, swTileMat);
    sidewalkTileMesh.receiveShadow = true;
    rtGroup.add(sidewalkTileMesh);
    worldRefs.sidewalkTile = sidewalkTileMesh;
  }

  /* Malla de líneas amarillas discontinuas (iluminadas por sol, faros y alumbrado público) */
  const yLineTex = (_cachedRoadTex && _cachedRoadTex.yellowLineTex) || makeDashedYellowLineTexture();
  if (linePos.length) {
    const lineGeo = new THREE.BufferGeometry();
    lineGeo.setAttribute('position', new THREE.Float32BufferAttribute(linePos, 3));
    lineGeo.setAttribute('uv', new THREE.Float32BufferAttribute(lineUv, 2));
    lineGeo.setIndex(lineIdx);
    lineGeo.computeVertexNormals();
    const lineMesh = new THREE.Mesh(lineGeo, new THREE.MeshLambertMaterial({
      map: yLineTex, transparent: true, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2
    }));
    lineMesh.receiveShadow = false;
    lineMesh.renderOrder = 1;
    rtGroup.add(lineMesh);
  }

  /* Malla de líneas blancas de borde de calzada en avenidas principales */
  const wLineTex = (_cachedRoadTex && _cachedRoadTex.whiteLineTex) || makeWhiteEdgeLineTexture();
  if (whiteLinePos.length) {
    const wlGeo = new THREE.BufferGeometry();
    wlGeo.setAttribute('position', new THREE.Float32BufferAttribute(whiteLinePos, 3));
    wlGeo.setAttribute('uv', new THREE.Float32BufferAttribute(whiteLineUv, 2));
    wlGeo.setIndex(whiteLineIdx);
    wlGeo.computeVertexNormals();
    const wlMesh = new THREE.Mesh(wlGeo, new THREE.MeshLambertMaterial({
      map: wLineTex, transparent: true, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2
    }));
    wlMesh.receiveShadow = false;
    wlMesh.renderOrder = 1;
    rtGroup.add(wlMesh);
  }

  /* Malla unificada de cebras peatonales montevideanas */
  const zTex = (_cachedRoadTex && _cachedRoadTex.zebraTex) || makeZebraPaintTexture();
  if (zebraPos.length) {
    const zGeo = new THREE.BufferGeometry();
    zGeo.setAttribute('position', new THREE.Float32BufferAttribute(zebraPos, 3));
    zGeo.setAttribute('uv', new THREE.Float32BufferAttribute(zebraUv, 2));
    zGeo.setIndex(zebraIdx);
    zGeo.computeVertexNormals();
    const zebraMesh = new THREE.Mesh(zGeo, new THREE.MeshLambertMaterial({
      map: zTex, transparent: true, opacity: 0.90, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2
    }));
    zebraMesh.receiveShadow = false;
    zebraMesh.renderOrder = 2;
    rtGroup.add(zebraMesh);
  }

  /* Malla unificada de bajadas / rampas peatonales de accesibilidad en esquinas */
  if (rampPos.length) {
    const rGeo = new THREE.BufferGeometry();
    rGeo.setAttribute('position', new THREE.Float32BufferAttribute(rampPos, 3));
    rGeo.setAttribute('uv', new THREE.Float32BufferAttribute(rampUv, 2));
    rGeo.setAttribute('color', new THREE.Float32BufferAttribute(rampCol, 3));
    rGeo.setIndex(rampIdx);
    rGeo.computeVertexNormals();
    const rampMesh = new THREE.Mesh(rGeo, new THREE.MeshLambertMaterial({
      map: swCurbTex, vertexColors: true,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2
    }));
    rampMesh.receiveShadow = true;
    rampMesh.renderOrder = 2;
    rtGroup.add(rampMesh);
  }

  /* Malla unificada de bocas de tormenta / alcantarillas de fundición */
  const dTex = (_cachedRoadTex && _cachedRoadTex.drainTex) || makeStormDrainTexture();
  if (drainPos.length) {
    const dGeo = new THREE.BufferGeometry();
    dGeo.setAttribute('position', new THREE.Float32BufferAttribute(drainPos, 3));
    dGeo.setAttribute('uv', new THREE.Float32BufferAttribute(drainUv, 2));
    dGeo.setIndex(drainIdx);
    dGeo.computeVertexNormals();
    const drainMesh = new THREE.Mesh(dGeo, new THREE.MeshLambertMaterial({
      map: dTex,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2
    }));
    drainMesh.receiveShadow = false;
    drainMesh.renderOrder = 2;
    rtGroup.add(drainMesh);
  }

  /* Guardarraíles metálicos continuos e inclinados + postes con reflector */
  if (railPos.length) {
    const railGeo = new THREE.BufferGeometry();
    railGeo.setAttribute('position', new THREE.Float32BufferAttribute(railPos, 3));
    railGeo.setIndex(railIdx);
    railGeo.computeVertexNormals();
    const railMesh = new THREE.Mesh(railGeo, new THREE.MeshLambertMaterial({ color: 0xd0d6dc }));
    railMesh.castShadow = true;
    railMesh.receiveShadow = true;
    rtGroup.add(railMesh);
  }
  const prevRootGR = _curRoot;
  _curRoot = rtGroup;
  inst(UNIT_BOX_GROUND, guardrailPosts, null, true);
  inst(UNIT_BOX_GROUND, guardrailCaps, null, false);
  _curRoot = prevRootGR;

  /* Guardar trazas viales y límites en GameState.world para el minimapa y mapa HD */
  GameState.world.worldBounds = WORLD_BOUNDS;
  GameState.world.mapBounds = { minX: -270, maxX: 675, minZ: -355, maxZ: Math.max(335 + BEACH_DZ, 695) };
  const swBeachCurve = [];
  for (let bx = -96; bx <= 464; bx += 8) {
    const bpM = swBeachParams(bx);
    if (
      offroadPeninsulaSignedDist(bx, bpM.parkStart) < 13.5 ||
      offroadPeninsulaSignedDist(bx, bpM.sandStart) < 13.5 ||
      offroadPeninsulaSignedDist(bx, bpM.waterStart) < 13.5
    ) continue;
    swBeachCurve.push({ x: bx, zRoad: bpM.zRoad, parkStart: bpM.parkStart, sandStart: bpM.sandStart, waterStart: bpM.waterStart });
  }
  const westVolleyZ = swBeachParams(56).sandStart + 18;
  const mapVolleyCourts = [];
  if (offroadPeninsulaSignedDist(56, westVolleyZ) >= 16) {
    mapVolleyCourts.push({ x: 56, z: westVolleyZ, w: 16, d: 8, rot: 0.42 });
  }
  mapVolleyCourts.push({ x: 326, z: 244 + BEACH_DZ, w: 16, d: 8, rot: 0 });
  GameState.world.mapBeach = {
    x0: 210, x1: 464,
    promZ0: 173.4 + BEACH_DZ, promZ1: 181.6 + BEACH_DZ,
    parkZ0: 181.6 + BEACH_DZ, parkZ1: 224 + BEACH_DZ,
    sandZ0: 224 + BEACH_DZ, sandZ1: 274 + BEACH_DZ,
    waterZ0: 274 + BEACH_DZ, waterZ1: 335 + BEACH_DZ,
    court: { x: 276, z: 203 + BEACH_DZ, w: 28, d: 16 },
    swCurve: swBeachCurve,
    volleyballCourts: mapVolleyCourts
  };
  GameState.world.mapTerminalCerro = {
    x: TERM_CERRO_X, z: TERM_CERRO_Z, y: TERM_CERRO_Y,
    /* 8 Cutcsa 561 manejables calibrados (6 en hilera diagonal Norte + 2 en andenes bajo cubierta azul) */
    bays: [
      { x: 495.45, z: -239.80, a: -0.8203, kind: 'diag' },
      { x: 490.48, z: -241.32, a: -0.8203, kind: 'diag' },
      { x: 485.51, z: -242.84, a: -0.8203, kind: 'diag' },
      { x: 480.53, z: -244.36, a: -0.8203, kind: 'diag' },
      { x: 475.56, z: -245.88, a: -0.8203, kind: 'diag' },
      { x: 470.59, z: -247.40, a: -0.8203, kind: 'diag' },
      { x: 468.39, z: -228.25, a: -1.8675, kind: 'platform_long' },
      { x: 493.31, z: -189.92, a: -0.5585, kind: 'platform_short' }
    ],
    diagBays: [
      { x: 495.45, z: -239.80, a: -0.8203 },
      { x: 490.48, z: -241.32, a: -0.8203 },
      { x: 485.51, z: -242.84, a: -0.8203 },
      { x: 480.53, z: -244.36, a: -0.8203 },
      { x: 475.56, z: -245.88, a: -0.8203 },
      { x: 470.59, z: -247.40, a: -0.8203 },
      { x: 465.61, z: -248.92, a: -0.8203 },
      { x: 460.64, z: -250.44, a: -0.8203 }
    ],
    roofPoly: [
      [485.2, -180.25], [495.8, -197.21], [504.07, -203.84], [504.0, -210.8],
      [508.74, -216.91], [479.98, -223.4], [478.9, -224.99], [457.38, -231.57],
      [455.6, -230.86], [427.86, -239.34], [425.0, -229.97], [452.73, -221.49],
      [454.17, -221.05], [475.68, -214.47], [477.12, -214.03], [492.23, -209.41],
      [494.8, -209.5], [490.81, -206.58], [488.26, -202.51], [477.4, -185.13]
    ],
    modRoofs: [
      [[482.43, -200.12], [469.71, -204.01], [471.73, -210.61], [484.45, -206.72]],
      [[468.58, -202.68], [453.94, -207.16], [456.43, -215.29], [471.06, -210.81]],
      [[453.1, -206.79],  [437.99, -211.41], [440.65, -220.11], [455.76, -215.49]],
      [[437.55, -212.38], [422.92, -216.85], [425.35, -224.79], [439.98, -220.32]]
    ],
    yardMain: [
      [505.03, -214.7], [516.5, -204.0], [521.5, -216.0], [522.2, -228.5], [518.5, -242.0],
      [503.5, -256.5], [458.0, -272.0], [439.5, -274.0], [424.5, -263.5],
      [419.8, -243.5], [423.5, -229.5], [428.05, -238.24]
    ],
    yardShort: [
      [482.59, -177.76], [491.66, -172.09], [515.0, -198.0], [521.2, -214.0],
      [505.5, -216.0], [499.98, -205.22]
    ],
    apronPoly: [
      [499.58, -227.66], [443.16, -244.91], [442.48, -252.96], [453.94, -263.05],
      [474.79, -257.72], [495.8, -246.07], [504.55, -235.34]
    ],
    eastIsland: [
      [505.38, -226.1], [498.97, -228.06], [504.16, -235.46], [511.26, -235.07],
      [515.98, -231.01], [516.34, -226.72], [512.02, -224.9]
    ],
    nwIsland: [
      [444.18, -244.81], [435.95, -248.68], [435.04, -255.97], [440.91, -261.49],
      [448.17, -259.59], [449.68, -252.54]
    ],
    wedgeLawn: [
      [475.74, -187.94], [487.66, -207.02], [485.33, -203.26], [461.5, -207.0], [473.5, -180.5]
    ],
    glorieta: { x: 506.4, z: -211.2, r: 4.15 },
    /* Lote reservado real del Banco BROU (Ramón Tabárez esq. Av. Carlos María Ramírez, lado Este de Ramón Tabárez) */
    brouLot: { x0: 543.7, x1: 592.3, z0: -280.3, z1: -175.7 }
  };
  GameState.world.mapVazPlaza = { x: VAZ_PLAZA_X, z: VAZ_PLAZA_Z, r: VAZ_PLAZA_R };
  /* Polígono de la zona de Las Explanadas (para minimapa y mapa HD) */
  const expPoly = [[461, -24]];
  for (let ez = -24; ez <= 116; ez += 10) {
    expPoly.push([explanadaEastX(ez) - 4, ez]);
  }
  expPoly.push([461, 116]);
  GameState.world.mapExplanada = expPoly;
  GameState.world.mapRoutes = sampledRoutes.map(rt => ({
    name: rt.name,
    width: rt.width,
    closed: !!rt.closed,
    pts: rt.samples.map(p => [p.x, p.z])
  }));
  GameState.world.activeRoutes = activeRawRoutes.map(rt => ({
    name: rt.name,
    width: rt.width,
    closed: !!rt.closed,
    segs: rt.segs || 8,
    guardrails: !!rt.guardrails,
    hasSidewalk: rt.hasSidewalk !== undefined ? !!rt.hasSidewalk : !SIDEWALK_EXCLUDED_ROUTES.has(rt.name),
    curveMode: rt.curveMode || 'spline',
    defaultCornerRadius: rt.defaultCornerRadius || 0,
    cornerRadii: rt.cornerRadii ? deepClone(rt.cornerRadii) : {},
    pts: rt.pts.map(p => [Math.round(p[0] * 100) / 100, Math.round(p[1] * 100) / 100]),
    isCustom: !!rt._isCustom,
    isModified: !!rt._isModified
  }));
  GameState.world.mapRotonda = { x: ROTONDA_X, z: ROTONDA_Z, r: ROTONDA_R - 5.2 };

  return sampledRoutes;
}

/* Sincronizar pads de terreno de bases de cemento + reconstruir mallas de bases y calles en vivo */
export function syncConcreteBasePads() {
  _terrainPads.length = 0;
  for (let i = 0; i < _baseTerrainPads.length; i++) {
    _terrainPads.push(_baseTerrainPads[i]);
  }
  const ov = getMapOverrides();
  const bases = (ov && Array.isArray(ov.bases)) ? ov.bases : [];
  for (let i = 0; i < bases.length; i++) {
    const b = bases[i];
    if (!b || b.flattenTerrain === false) continue;
    if (!_editorMode && !b.visibleInGame) continue;
    const cb = getBaseCentroidAndBounds(b);
    const cx = b.shape === 'poly' ? cb.cx : b.x;
    const cz = b.shape === 'poly' ? cb.cz : b.z;
    const baseY = b.autoY !== false ? (Math.max(0.8, rawTerrainHeight(cx, cz)) + (b.yOffset || 0)) : b.y;
    _terrainPads.push({
      x: cx,
      z: cz,
      rx: cb.spanW * 0.5,
      rz: cb.spanD * 0.5,
      y: baseY,
      blend: Math.max(1, b.padBlend || 9),
      protectRoad: false,
      baseRef: b
    });
  }
}

export function rebuildConcreteBases() {
  if (worldRefs.basesGroup) {
    disposeObj(worldRefs.basesGroup);
    worldRefs.basesGroup = null;
  }
  _liveConcreteBases.length = 0;
  const grp = new THREE.Group();
  grp.name = 'concreteBasesGroup';
  const ov = getMapOverrides();
  const bases = (ov && Array.isArray(ov.bases)) ? ov.bases : [];
  for (let i = 0; i < bases.length; i++) {
    const b = bases[i];
    if (!b) continue;
    const bg = buildConcreteBaseGroup(b, _editorMode, getTerrainHeight);
    if (!bg) continue;
    grp.add(bg);
    if (_editorMode || b.visibleInGame) {
      const cb = getBaseCentroidAndBounds(b);
      const padM = 0.6;
      const topY = (bg.userData.computedY != null ? bg.userData.computedY : b.y) + Math.max(0.12, b.height || 0.35);
      _liveConcreteBases.push({
        id: b.id,
        base: b,
        topY,
        minX: cb.minX - padM,
        maxX: cb.maxX + padM,
        minZ: cb.minZ - padM,
        maxZ: cb.maxZ + padM
      });
    }
  }
  WORLD_ROOT.add(grp);
  worldRefs.basesGroup = grp;
  if (_roadSegments.length) {
    worldRefs.terminalCerroMockup = rebuildTerminalCerroComplex({
      WORLD_ROOT,
      basesGroup: worldRefs.basesGroup,
      liveConcreteBases: _liveConcreteBases,
      queryRoad,
      getTerrainHeight,
      sidewalkTotalW: SIDEWALK_TOTAL_W,
      previousGroup: worldRefs.terminalCerroMockup
    });
  }
  GraphicsController.markDirty();
  invalidatePerfCull();
  return grp;
}

function isNearDealershipGravel(x, z, margin = 2.0) {
  if (!_dealershipGravel || !_dealershipGravel.pts) return false;
  const pts = _dealershipGravel.pts;
  const lim = _dealershipGravel.pathHalfW + margin;
  const lim2 = lim * lim;
  for (let i = 0; i < pts.length; i++) {
    const dx = x - pts[i].x, dz = z - pts[i].z;
    if (dx * dx + dz * dz < lim2) return true;
  }
  return false;
}

function buildLosDiablosGravelPath(gravelTex) {
  if (worldRefs.dealershipGravel) {
    disposeObj(worldRefs.dealershipGravel);
    worldRefs.dealershipGravel = null;
  }
  _dealershipGravel = null;

  const ov = getMapOverrides();
  const objDel = (ov && ov.objects && Array.isArray(ov.objects.deleted)) ? ov.objects.deleted : [];
  const objMod = (ov && ov.objects && ov.objects.modified) || {};
  if (objDel.includes('landmark_dealership') || objMod.landmark_dealership) return null;
  if (!_roadSegments.length || Number.isNaN(_dealershipBaseY)) return null;

  const gateLocalZ = -5.8; /* Eje local del portón principal de Los Diablos Custom */
  const pathHalfW = 2.55;  /* 5.1 m de ancho exacto (igual a la apertura del portón de entrada) */
  const rampLen = 2.2;     /* Pequeña rampita que conecta el terreno original con el piso del taller */
  const swBlendLen = 1.4;
  const yEast = _dealershipBaseY + 0.20;
  const cos = Math.cos(DEAL_ROT_Y);
  const sin = Math.sin(DEAL_ROT_Y);
  const toWorld = (lx, lz) => [DEAL_X + lx * cos + lz * sin, DEAL_Z - lx * sin + lz * cos];

  const sampleRoadEastEdge = targetZ => {
    let bestErr = Infinity;
    let best = null;
    for (let i = 0; i < _roadSegments.length; i++) {
      const s = _roadSegments[i];
      if (s.rtName !== 'circunvalacion_so') continue;
      const sMinZ = Math.min(s.z0, s.z1) - 0.8;
      const sMaxZ = Math.max(s.z0, s.z1) + 0.8;
      if (targetZ < sMinZ || targetZ > sMaxZ) continue;
      const t = Math.abs(s.dz) > 1e-4 ? Math.max(0, Math.min(1, (targetZ - s.z0) / s.dz)) : 0.5;
      const px = s.x0 + t * s.dx;
      const pz = s.z0 + t * s.dz;
      const err = Math.abs(pz - targetZ);
      if (err < bestErr) {
        bestErr = err;
        let nx = s.uz;
        let nz = -s.ux;
        if (nx < 0) { nx = -nx; nz = -nz; }
        const swOff = s.hw + (s.hasSidewalk ? SIDEWALK_TOTAL_W : 0);
        const edgeX = px + nx * swOff;
        const edgeZ = pz + nz * swOff;
        const projX = Math.abs(s.uz) > 0.15 ? edgeX + ((targetZ - edgeZ) * s.ux) / s.uz : edgeX;
        const ry = s.y0 + t * s.dy;
        const ySw = ry + (s.hasSidewalk ? 0.30 : 0.14);
        best = { z: targetZ, xSw: projX, ySw };
      }
    }
    return best;
  };

  const startHit = sampleRoadEastEdge(DEAL_PATH_START_Z);
  if (!startHit) return null;

  /* Punto de llegada al pie de la rampita (alineado con el portón rotado) */
  const [rampStartX, rampStartZ] = toWorld(DEAL_FLOOR_MIN_X - rampLen, gateLocalZ);
  /* Vector saliente del portón (-X local rotado) para entrar recto a la rampa */
  const outX = -cos;
  const outZ = sin;

  /* Curva natural con un par de curvitas suaves desde el mismo punto de la vereda hasta la rampita */
  const ctrlPts = [
    [startHit.xSw - 0.08, DEAL_PATH_START_Z],
    [startHit.xSw + 10.5, DEAL_PATH_START_Z + 4.3],
    [startHit.xSw + 22.5, DEAL_PATH_START_Z + 3.3],
    [startHit.xSw + 34.5, DEAL_PATH_START_Z + 15.3],
    [rampStartX + outX * 6.5, rampStartZ + outZ * 6.5],
    [rampStartX - outX * 0.12, rampStartZ - outZ * 0.12]
  ];
  const pts = sampleCatmullRom(ctrlPts, 8, false);
  if (pts.length < 4) return null;

  _dealershipGravel = {
    cx: DEAL_X,
    cz: DEAL_Z,
    rotY: DEAL_ROT_Y,
    cos,
    sin,
    gateLocalZ,
    pathHalfW,
    rampLen,
    yEast,
    xSw: startHit.xSw,
    ySw: startHit.ySw,
    startZ: DEAL_PATH_START_Z,
    swBlendLen,
    pts
  };
  if (GameState.world) {
    GameState.world.dealershipMapData = {
      cx: DEAL_X,
      cz: DEAL_Z,
      rotY: DEAL_ROT_Y,
      gateLocalZ,
      pathHalfW,
      rampLen,
      pts: pts.map(p => ({ x: p.x, z: p.z }))
    };
  }

  const grp = new THREE.Group();
  grp.name = 'losDiablosGravelPath';

  /* 1. Franja curva de pedregullo apoyada directamente sobre el terreno original (sin cordones ni paredes) */
  const wOffs = [-2.80, -2.55, -1.90, -1.25, -0.60, 0, 0.60, 1.25, 1.90, 2.55, 2.80];
  const NW = wOffs.length - 1;
  const NS = pts.length;
  const gPos = [];
  const gUv = [];
  const gCol = [];
  const gIdx = [];
  const tileM = 2.4;

  let arcLen = 0;
  for (let i = 0; i < NS; i++) {
    const p = pts[i];
    if (i > 0) arcLen += Math.hypot(p.x - pts[i - 1].x, p.z - pts[i - 1].z);
    const prev = pts[Math.max(0, i - 1)];
    const next = pts[Math.min(NS - 1, i + 1)];
    let tx = next.x - prev.x;
    let tz = next.z - prev.z;
    const tLen = Math.hypot(tx, tz) || 1;
    tx /= tLen;
    tz /= tLen;
    /* Normal lateral derecha (-tz, tx) */
    const nx = -tz;
    const nz = tx;

    for (let iw = 0; iw <= NW; iw++) {
      const wOff = wOffs[iw];
      const isOuter = iw === 0 || iw === NW;
      const wx = p.x + nx * wOff;
      const wz = p.z + nz * wOff;
      const terrY = getTerrainHeight(wx, wz);
      let baseY = terrY;
      if (arcLen < swBlendLen) {
        const bt = smoothstep(0, swBlendLen, arcLen);
        baseY = startHit.ySw * (1 - bt) + terrY * bt;
      }
      const lift = isOuter ? -0.065 : 0.032;
      gPos.push(wx, baseY + lift, wz);
      gUv.push(arcLen / tileM, wOff / tileM);

      const trackD = Math.min(Math.abs(wOff + 0.85), Math.abs(wOff - 0.85));
      const trackWear = trackD < 0.62 ? Math.exp(-(trackD * trackD) / 0.14) * 0.09 : 0;
      const edgeShade = isOuter ? 0.78 : (Math.abs(wOff) >= pathHalfW - 0.05 ? 0.88 : 1.0);
      const shade = Math.max(0.72, (0.98 - trackWear) * edgeShade);
      gCol.push(shade, shade * 0.99, shade * 0.95);
    }
  }

  const stride = NW + 1;
  for (let i = 0; i < NS - 1; i++) {
    for (let iw = 0; iw < NW; iw++) {
      const a = i * stride + iw;
      const b = a + stride;
      const c = a + 1;
      const d = b + 1;
      gIdx.push(a, c, b, b, c, d);
    }
  }

  const gGeo = new THREE.BufferGeometry();
  gGeo.setAttribute('position', new THREE.Float32BufferAttribute(gPos, 3));
  gGeo.setAttribute('uv', new THREE.Float32BufferAttribute(gUv, 2));
  gGeo.setAttribute('color', new THREE.Float32BufferAttribute(gCol, 3));
  gGeo.setIndex(gIdx);
  gGeo.computeVertexNormals();
  gGeo.computeBoundingSphere();

  const gMat = new THREE.MeshLambertMaterial({
    color: 0xffffff,
    map: gravelTex || null,
    vertexColors: true,
    side: THREE.FrontSide,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1
  });
  const gMesh = new THREE.Mesh(gGeo, gMat);
  gMesh.receiveShadow = true;
  gMesh.castShadow = false;
  grp.add(gMesh);

  /* 2. Pequeña rampita de hormigón rotada conectando el camino con el piso de Los Diablos Custom */
  const zN = gateLocalZ - pathHalfW - 0.05;
  const zS = gateLocalZ + pathHalfW + 0.05;
  const lx0 = DEAL_FLOOR_MIN_X - rampLen;
  const lx1 = DEAL_FLOOR_MIN_X + 0.08;
  const [p0Nx, p0Nz] = toWorld(lx0, zN);
  const [p0Sx, p0Sz] = toWorld(lx0, zS);
  const [p1Nx, p1Nz] = toWorld(lx1, zN);
  const [p1Sx, p1Sz] = toWorld(lx1, zS);
  const y0N = getTerrainHeight(p0Nx, p0Nz) + 0.015;
  const y0S = getTerrainHeight(p0Sx, p0Sz) + 0.015;
  const y1 = yEast + 0.012;
  const yBot = Math.min(y0N, y0S, y1) - 0.55;

  const rPos = [];
  const rIdx = [];
  const pushQuad = (ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz) => {
    const base = rPos.length / 3;
    rPos.push(ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz);
    rIdx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };

  /* Superficie superior inclinada (+Y) */
  pushQuad(p0Nx, y0N, p0Nz, p0Sx, y0S, p0Sz, p1Sx, y1, p1Sz, p1Nx, y1, p1Nz);
  /* Costados enterrados para que nunca flote */
  pushQuad(p0Nx, y0N, p0Nz, p1Nx, y1, p1Nz, p1Nx, yBot, p1Nz, p0Nx, yBot, p0Nz);
  pushQuad(p1Sx, y1, p1Sz, p0Sx, y0S, p0Sz, p0Sx, yBot, p0Sz, p1Sx, yBot, p1Sz);

  const rGeo = new THREE.BufferGeometry();
  rGeo.setAttribute('position', new THREE.Float32BufferAttribute(rPos, 3));
  rGeo.setIndex(rIdx);
  rGeo.computeVertexNormals();
  const rMesh = new THREE.Mesh(rGeo, new THREE.MeshLambertMaterial({ color: 0x5c5e62 }));
  rMesh.receiveShadow = true;
  rMesh.castShadow = false;
  grp.add(rMesh);

  WORLD_ROOT.add(grp);
  worldRefs.dealershipGravel = grp;
  return grp;
}

/* ===== CIRCUITO OFF-ROAD CASABÓ: PISTA DE TIERRA, PEDREGULLO, 7 RAMPAS, CERCA DE ALAMBRE, ARCO Y CASETA ===== */
let _offroadDirtTex = null;
let _offroadWireTex = null;

function makeOffroadDirtTexture() {
  if (_offroadDirtTex) return _offroadDirtTex;
  const rng = createSeededRng(20261226);
  const rn = () => rng.next();
  const cv = document.createElement('canvas');
  cv.width = 512;
  cv.height = 512;
  const g = cv.getContext('2d');
  /* Base de tierra rojiza/ocre uruguaya compactada */
  g.fillStyle = '#8b5d3b';
  g.fillRect(0, 0, 512, 512);
  /* Bandas longitudinales suaves de polvo y humedad */
  for (let i = 0; i < 28; i++) {
    const x = rn() * 512;
    const w = 18 + rn() * 44;
    g.fillStyle = rn() < 0.5 ? 'rgba(116,74,44,0.22)' : 'rgba(168,124,84,0.18)';
    g.fillRect(x, 0, w, 512);
  }
  /* Huellas paralelas sutiles de neumáticos (rodadas oscuras) */
  for (const rx of [150, 362]) {
    const grad = g.createLinearGradient(rx - 44, 0, rx + 44, 0);
    grad.addColorStop(0, 'rgba(62,38,20,0)');
    grad.addColorStop(0.5, 'rgba(58,34,18,0.34)');
    grad.addColorStop(1, 'rgba(62,38,20,0)');
    g.fillStyle = grad;
    g.fillRect(rx - 44, 0, 88, 512);
  }
  /* Granulado orgánico de tierra, piedritas y marcas de tacos */
  for (let i = 0; i < 6500; i++) {
    const x = rn() * 512;
    const y = rn() * 512;
    const r = 1 + rn() * 2.6;
    const pickV = rn();
    g.fillStyle = pickV < 0.42
      ? 'rgba(56,34,18,0.28)'
      : pickV < 0.78
        ? 'rgba(182,140,98,0.24)'
        : 'rgba(130,98,70,0.30)';
    g.fillRect(x, y, r, r * (0.8 + rn() * 0.9));
  }
  /* Marcas sutiles de tacos de motocross a lo largo de las rodadas */
  g.fillStyle = 'rgba(48,28,14,0.22)';
  for (let y = 0; y < 512; y += 16) {
    g.fillRect(138 + Math.sin(y * 0.1) * 4, y, 22, 4);
    g.fillRect(352 + Math.cos(y * 0.1) * 4, y + 8, 22, 4);
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  _offroadDirtTex = markShared(tex);
  return _offroadDirtTex;
}

function makeWireFenceTexture() {
  if (_offroadWireTex) return _offroadWireTex;
  const cv = document.createElement('canvas');
  cv.width = 256;
  cv.height = 256;
  const g = cv.getContext('2d');
  g.clearRect(0, 0, 256, 256);
  /* Malla romboidal de alambre tejido galvanizado */
  g.strokeStyle = 'rgba(188,198,206,0.78)';
  g.lineWidth = 2.4;
  const step = 32;
  for (let k = -256; k <= 512; k += step) {
    g.beginPath();
    g.moveTo(k, 0);
    g.lineTo(k + 256, 256);
    g.stroke();
    g.beginPath();
    g.moveTo(k, 256);
    g.lineTo(k + 256, 0);
    g.stroke();
  }
  /* Brillo sutil superior/inferior de borde de tejido */
  g.strokeStyle = 'rgba(218,226,232,0.85)';
  g.lineWidth = 3.5;
  g.beginPath();
  g.moveTo(0, 6); g.lineTo(256, 6);
  g.moveTo(0, 250); g.lineTo(256, 250);
  g.stroke();
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  _offroadWireTex = markShared(tex);
  return _offroadWireTex;
}

function makeOffroadBannerTexture(title, subtitle, bgTop, bgBot, accent) {
  const cv = document.createElement('canvas');
  cv.width = 1024;
  cv.height = 256;
  const g = cv.getContext('2d');
  const gr = g.createLinearGradient(0, 0, 0, 256);
  gr.addColorStop(0, bgTop);
  gr.addColorStop(1, bgBot);
  g.fillStyle = gr;
  g.fillRect(0, 0, 1024, 256);
  /* Bordes a cuadros de bandera de carrera en ambos extremos */
  const sq = 32;
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 3; col++) {
      g.fillStyle = (row + col) % 2 === 0 ? '#f8fafc' : '#11161e';
      g.fillRect(col * sq, row * sq, sq, sq);
      g.fillRect(1024 - (col + 1) * sq, row * sq, sq, sq);
    }
  }
  /* Franjas de acento naranja/rojo */
  g.fillStyle = accent;
  g.fillRect(96, 0, 832, 14);
  g.fillRect(96, 242, 832, 14);
  /* Tipografía principal */
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = '900 72px Impact, "Arial Black", sans-serif';
  g.lineWidth = 10;
  g.strokeStyle = 'rgba(0,0,0,0.82)';
  g.strokeText(title, 512, 106);
  g.fillStyle = '#ffffff';
  g.fillText(title, 512, 106);
  if (subtitle) {
    g.font = 'bold 38px sans-serif';
    g.fillStyle = '#ffcf5c';
    g.fillText(subtitle, 512, 186);
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function buildOffroadCircuitVisuals(gravelTex, addColliders = true) {
  if (worldRefs.offroadCircuitGroup) {
    disposeObj(worldRefs.offroadCircuitGroup);
    worldRefs.offroadCircuitGroup = null;
  }
  worldRefs.offroadTrafficLight = null;
  const grp = new THREE.Group();
  grp.name = 'offroadCircuitGroup';
  const colliders = GameState.world.colliders;
  const dirtTex = makeOffroadDirtTexture();
  const wireTex = makeWireFenceTexture();

  /* Exponer geometría en GameState.world para utilidades/mapas */
  GameState.world.offroadCircuit = {
    peninsulaPoly: OFFROAD_PENINSULA_POLY,
    gravelRoad: OFFROAD_GRAVEL_ROAD,
    trackLoop: OFFROAD_TRACK_LOOP,
    fencePts: OFFROAD_FENCE_PTS,
    npcAnchor: OFFROAD_NPC_ANCHOR,
    boothSpot: OFFROAD_BOOTH_SPOT,
    startLine: OFFROAD_START_LINE,
    ramps: OFFROAD_RAMPS,
    berms: OFFROAD_BERMS
  };

  /* 1. Pista de tierra cerrada de alta resolución (it_6, ~1316 m, muestreo fino cada ~1.0 m para whoops, doble y peraltes) */
  {
    const stepM = 1.0;
    const N = Math.max(400, Math.round(OFFROAD_TRACK_LENGTH / stepM));
    const hw = OFFROAD_TRACK_WIDTH * 0.5;
    const wOffs = [
      -(hw + 1.15), -hw, -hw * 0.78, -hw * 0.52, -hw * 0.26,
      0,
      hw * 0.26, hw * 0.52, hw * 0.78, hw, hw + 1.15
    ];
    const NW = wOffs.length - 1;
    const stride = wOffs.length;
    const pos = [];
    const uv = [];
    const col = [];
    const idx = [];

    for (let i = 0; i <= N; i++) {
      const d = (i / N) * OFFROAD_TRACK_LENGTH;
      const s = sampleOffroadLoopAtDist(d);
      const nx = -s.dirZ;
      const nz = s.dirX;
      /* Micro-elevación de 1.5 cm en la pasada NNO sobre los 2 cruces en X para cero z-fighting */
      const crossLift = 0.015 * smoothstep(1045, 1082, d) * (1 - smoothstep(1138, 1175, d));

      for (let iw = 0; iw <= NW; iw++) {
        const wOff = wOffs[iw];
        const isOuter = iw === 0 || iw === NW;
        const wx = s.x + nx * wOff;
        const wz = s.z + nz * wOff;
        const terrY = getTerrainHeight(wx, wz);
        const rampH = getOffroadRampElevation(wx, wz);
        const bermInfo = getOffroadBermInfo(wx, wz);
        const bermH = bermInfo ? bermInfo.elevation : 0;
        const lift = isOuter ? -0.11 : (0.052 + crossLift + (rampH > 0.05 ? 0.015 : 0));
        pos.push(wx, terrY + lift, wz);
        uv.push((wOff + hw + 1.15) / (OFFROAD_TRACK_WIDTH + 2.3), d / 11.5);

        const rutD = Math.min(Math.abs(wOff + 2.15), Math.abs(wOff - 2.15));
        let rutWear = rutD < 1.15 ? Math.exp(-(rutD * rutD) / 0.45) * 0.12 : 0;
        /* Rodada alta oscura marcada sobre la línea rápida de apoyo en los peraltes */
        let bermTint = 0;
        if (bermInfo && bermH > 0.12) {
          const highRutD = Math.abs(bermInfo.outerLat - 3.65);
          if (highRutD < 1.35) {
            rutWear = Math.max(rutWear, Math.exp(-(highRutD * highRutD) / 0.55) * 0.17 * bermInfo.longFade);
          }
          bermTint = Math.min(0.11, bermH * 0.055);
        }
        const rampBright = rampH > 0.15 ? Math.min(0.14, rampH * 0.06) : 0;
        const edgeTint = isOuter ? 0.80 : (Math.abs(wOff) >= hw - 0.05 ? 0.91 : 1.0);
        const rC = Math.min(1.12, (0.98 - rutWear + rampBright + bermTint) * edgeTint);
        const gC = Math.min(1.08, (0.95 - rutWear + (rampBright + bermTint) * 0.84) * edgeTint);
        const bC = Math.min(1.04, (0.90 - rutWear + (rampBright + bermTint) * 0.64) * edgeTint);
        col.push(rC, gC, bC);
      }
    }

    for (let i = 0; i < N; i++) {
      for (let iw = 0; iw < NW; iw++) {
        const a = i * stride + iw;
        const b = a + stride;
        const c = a + 1;
        const d = b + 1;
        idx.push(a, c, b, b, c, d);
      }
    }

    const tGeo = new THREE.BufferGeometry();
    tGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    tGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    tGeo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    tGeo.setIndex(idx);
    tGeo.computeVertexNormals();
    tGeo.computeBoundingSphere();

    const tMat = new THREE.MeshLambertMaterial({
      color: 0xffffff,
      map: dirtTex,
      vertexColors: true,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2
    });
    const tMesh = new THREE.Mesh(tGeo, tMat);
    tMesh.receiveShadow = true;
    tMesh.castShadow = false;
    tMesh.userData.ignoreBullets = true;
    grp.add(tMesh);
  }

  /* 2. Camino de acceso de pedregullo (it_2) + explanada de paddock */
  {
    const gSamples = sampleCatmullRom(OFFROAD_GRAVEL_ROAD.pts, 10, false);
    const hw = OFFROAD_GRAVEL_ROAD.width * 0.5;
    const wOffs = [-(hw + 0.85), -hw, -hw * 0.52, 0, hw * 0.52, hw, hw + 0.85];
    const NW = wOffs.length - 1;
    const stride = wOffs.length;
    const pos = [];
    const uv = [];
    const col = [];
    const idx = [];
    let arcLen = 0;

    for (let i = 0; i < gSamples.length; i++) {
      const p = gSamples[i];
      if (i > 0) arcLen += Math.hypot(p.x - gSamples[i - 1].x, p.z - gSamples[i - 1].z);
      const prev = gSamples[Math.max(0, i - 1)];
      const next = gSamples[Math.min(gSamples.length - 1, i + 1)];
      let tx = next.x - prev.x;
      let tz = next.z - prev.z;
      const tLen = Math.hypot(tx, tz) || 1;
      tx /= tLen; tz /= tLen;
      const nx = -tz;
      const nz = tx;

      for (let iw = 0; iw <= NW; iw++) {
        const wOff = wOffs[iw];
        const isOuter = iw === 0 || iw === NW;
        const wx = p.x + nx * wOff;
        const wz = p.z + nz * wOff;
        const baseY = i < 4 ? Math.max(getTerrainHeight(wx, wz), onSlab(wx, wz) - 0.08) : getTerrainHeight(wx, wz);
        const lift = isOuter ? -0.09 : 0.045;
        pos.push(wx, baseY + lift, wz);
        uv.push(arcLen / 3.2, wOff / 3.2);
        const shade = isOuter ? 0.78 : (Math.abs(wOff) >= hw - 0.05 ? 0.90 : 0.99);
        col.push(shade, shade * 0.98, shade * 0.94);
      }
    }

    for (let i = 0; i < gSamples.length - 1; i++) {
      for (let iw = 0; iw < NW; iw++) {
        const a = i * stride + iw;
        const b = a + stride;
        const c = a + 1;
        const d = b + 1;
        idx.push(a, c, b, b, c, d);
      }
    }

    const gGeo = new THREE.BufferGeometry();
    gGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    gGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    gGeo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    gGeo.setIndex(idx);
    gGeo.computeVertexNormals();
    const gMat = new THREE.MeshLambertMaterial({
      color: 0xffffff,
      map: gravelTex || null,
      vertexColors: true,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1
    });
    const gMesh = new THREE.Mesh(gGeo, gMat);
    gMesh.receiveShadow = true;
    gMesh.userData.ignoreBullets = true;
    grp.add(gMesh);

    /* Explanada ovalada de pedregullo del paddock (une acceso, caseta de inscripción y los 3 NPCs) */
    const padCx = -182.5, padCz = 295.5, padRx = 14.8, padRz = 14.0;
    const rings = 4, segs = 28;
    const pPos = [padCx, getTerrainHeight(padCx, padCz) + 0.044, padCz];
    const pUv = [0, 0];
    const pCol = [0.98, 0.96, 0.92];
    const pIdx = [];
    for (let r = 1; r <= rings; r++) {
      const rf = r / rings;
      const isEdge = r === rings;
      const shade = isEdge ? 0.78 : (r === rings - 1 ? 0.91 : 0.97);
      for (let s = 0; s < segs; s++) {
        const ang = (s / segs) * Math.PI * 2;
        const wx = padCx + Math.cos(ang) * padRx * rf;
        const wz = padCz + Math.sin(ang) * padRz * rf;
        const wy = getTerrainHeight(wx, wz) + (isEdge ? -0.07 : 0.044);
        pPos.push(wx, wy, wz);
        pUv.push((wx - padCx) / 3.4, (wz - padCz) / 3.4);
        pCol.push(shade, shade * 0.98, shade * 0.94);
      }
    }
    for (let s = 0; s < segs; s++) {
      const sNext = (s + 1) % segs;
      pIdx.push(0, 1 + sNext, 1 + s);
    }
    for (let r = 1; r < rings; r++) {
      const base0 = 1 + (r - 1) * segs;
      const base1 = 1 + r * segs;
      for (let s = 0; s < segs; s++) {
        const sNext = (s + 1) % segs;
        pIdx.push(base0 + s, base0 + sNext, base1 + s, base0 + sNext, base1 + sNext, base1 + s);
      }
    }
    const padGeo = new THREE.BufferGeometry();
    padGeo.setAttribute('position', new THREE.Float32BufferAttribute(pPos, 3));
    padGeo.setAttribute('uv', new THREE.Float32BufferAttribute(pUv, 2));
    padGeo.setAttribute('color', new THREE.Float32BufferAttribute(pCol, 3));
    padGeo.setIndex(pIdx);
    padGeo.computeVertexNormals();
    const padMesh = new THREE.Mesh(padGeo, gMat);
    padMesh.receiveShadow = true;
    padMesh.userData.ignoreBullets = true;
    grp.add(padMesh);
  }

  /* 3. 7 Rampas de tierra 3D diferenciadas de alta resolución + postes rojo/blanco + 6 Peraltes esculpidos */
  {
    const rampDirtMat = new THREE.MeshLambertMaterial({
      color: 0xffffff,
      map: dirtTex,
      vertexColors: true,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3
    });
    const bermDirtMat = new THREE.MeshLambertMaterial({
      color: 0xffffff,
      map: dirtTex,
      vertexColors: true,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1
    });
    const redMat = markShared(new THREE.MeshLambertMaterial({ color: 0xe53935 }));
    const whiteMat = markShared(new THREE.MeshLambertMaterial({ color: 0xf5f5f5 }));
    const orangeFlagMat = markShared(new THREE.MeshLambertMaterial({ color: 0xff6d00, side: THREE.DoubleSide }));

    for (let ri = 0; ri < OFFROAD_RAMPS.length; ri++) {
      const r = OFFROAD_RAMPS[ri];
      const halfL = r.length * 0.5;
      const halfW = r.width * 0.5;
      const outerW = halfW + 2.6;
      const nx = -r.dirZ;
      const nz = r.dirX;
      const segL = r.kind === 'whoops' ? 96 : (r.kind === 'double' ? 68 : (r.kind === 'stepup' || r.kind === 'camelback' ? 56 : 36));
      const segW = 12;
      const stride = segW + 1;
      const rPos = [];
      const rUv = [];
      const rCol = [];
      const rIdx = [];

      const sTake = r.kind === 'double'
        ? (r.takeoffPeak != null ? r.takeoffPeak : -7.2)
        : r.kind === 'tabletop' && r.flatTop > 0
          ? -(r.flatTop * 0.5)
          : r.kind === 'kicker'
            ? -0.20 * r.length
            : r.kind === 'stepup'
              ? -5.5
              : r.kind === 'camelback'
                ? -6.2
                : -0.08 * r.length;

      const sLand = r.kind === 'double'
        ? (r.landingPeak != null ? r.landingPeak : 4.0)
        : r.kind === 'stepup'
          ? 2.0
          : r.kind === 'camelback'
            ? 5.2
            : r.kind === 'tabletop' && r.flatTop > 0
              ? (r.flatTop * 0.5)
              : null;

      for (let il = 0; il <= segL; il++) {
        const u = il / segL;
        const s = -halfL + u * r.length;
        const isEnd = il === 0 || il === segL;
        const longH = getOffroadRampLongHeight(r, s);
        const hNorm = r.height > 0.01 ? Math.min(1, longH / r.height) : 0;

        for (let iw = 0; iw <= segW; iw++) {
          const v = iw / segW;
          const lat = -outerW + v * (outerW * 2);
          const absLat = Math.abs(lat);
          const isOuterSide = iw === 0 || iw === segW;
          const wx = r.x + r.dirX * s + nx * lat;
          const wz = r.z + r.dirZ * s + nz * lat;
          const terrY = getTerrainHeight(wx, wz);
          const lift = (isEnd || isOuterSide) ? -0.35 : 0.068;
          rPos.push(wx, terrY + lift, wz);
          rUv.push((lat + outerW) / (outerW * 2), (s + halfL) / 8.0);

          const onDeck = absLat <= halfW * 0.92;
          if (!onDeck) {
            rCol.push(0.76, 0.68, 0.58);
          } else if (r.kind === 'whoops') {
            /* Contraste cresta iluminada / valle sombreado para leer los 6 lomos a velocidad */
            const crestK = 0.80 + 0.34 * hNorm;
            rCol.push(crestK, crestK * 0.91, crestK * 0.80);
          } else if (r.kind === 'double') {
            const nearTake = Math.abs(s - sTake) < 0.85;
            const nearLand = Math.abs(s - sLand) < 0.85;
            const inGap = s > (r.gapStart != null ? r.gapStart : -4.6) - 0.5 && s < (r.gapEnd != null ? r.gapEnd : 1.2) + 0.5;
            if (nearTake) {
              rCol.push(1.22, 0.96, 0.70);
            } else if (nearLand) {
              rCol.push(1.14, 0.94, 0.74);
            } else if (inGap) {
              rCol.push(0.72, 0.64, 0.55);
            } else {
              const cShade = 0.94 + 0.16 * hNorm;
              rCol.push(cShade, cShade * 0.91, cShade * 0.81);
            }
          } else {
            const nearTake = Math.abs(s - sTake) < 0.85;
            const nearSecond = sLand != null && Math.abs(s - sLand) < 0.85;
            if (nearTake || nearSecond) {
              rCol.push(1.18, 0.95, 0.72);
            } else {
              const cShade = 0.96 + 0.14 * hNorm;
              rCol.push(cShade, cShade * 0.92, cShade * 0.82);
            }
          }
        }
      }
      for (let il = 0; il < segL; il++) {
        for (let iw = 0; iw < segW; iw++) {
          const a = il * stride + iw;
          const b = a + stride;
          const c = a + 1;
          const d = b + 1;
          rIdx.push(a, c, b, b, c, d);
        }
      }
      const rGeo = new THREE.BufferGeometry();
      rGeo.setAttribute('position', new THREE.Float32BufferAttribute(rPos, 3));
      rGeo.setAttribute('uv', new THREE.Float32BufferAttribute(rUv, 2));
      rGeo.setAttribute('color', new THREE.Float32BufferAttribute(rCol, 3));
      rGeo.setIndex(rIdx);
      rGeo.computeVertexNormals();
      const rMesh = new THREE.Mesh(rGeo, rampDirtMat);
      rMesh.receiveShadow = true;
      rMesh.castShadow = true;
      rMesh.userData.ignoreBullets = true;
      grp.add(rMesh);

      /* Postes rojo/blanco en los labios clave según cada tipo de obstáculo */
      const poleLongs = r.kind === 'whoops'
        ? [-halfL + 0.6, halfL - 0.6]
        : (sLand != null ? [sTake, sLand] : [sTake]);
      const rampYaw = Math.atan2(r.dirX, r.dirZ);
      for (const ps of poleLongs) {
        for (const side of [-1, 1]) {
          const px = r.x + r.dirX * ps + nx * (side * (halfW + 0.65));
          const pz = r.z + r.dirZ * ps + nz * (side * (halfW + 0.65));
          const py = getTerrainHeight(px, pz);
          for (let band = 0; band < 4; band++) {
            const bm = new THREE.Mesh(UNIT_CYL_6, band % 2 === 0 ? redMat : whiteMat);
            bm.scale.set(0.11, 0.55, 0.11);
            bm.position.set(px, py + 0.275 + band * 0.55, pz);
            bm.castShadow = true;
            grp.add(bm);
          }
          const flag = new THREE.Mesh(new THREE.PlaneGeometry(0.65, 0.36), orangeFlagMat);
          flag.position.set(px + nx * side * 0.32, py + 2.02, pz + nz * side * 0.32);
          flag.rotation.y = rampYaw + Math.PI * 0.5;
          grp.add(flag);
        }
      }
    }

    /* 3b. Mallas 3D de tierra esculpida para los 6 Peraltes (cubren la pared exterior y talud trasero sin objetos extra) */
    const baseOuterOffs = [-3.6, -1.8, 0.0, 1.8, 3.2, 4.4, 5.25, 5.85, 6.45, 7.5, 8.8, 10.2, 11.6];
    for (let bi = 0; bi < OFFROAD_BERMS.length; bi++) {
      const b = OFFROAD_BERMS[bi];
      const span = Math.max(8, b.distEnd - b.distStart);
      const segL = Math.max(24, Math.round(span / 1.15));
      /* Ordenar offsets laterales siempre en sentido +n para garantizar normales hacia arriba (+Y) */
      const latList = b.outerSign > 0
        ? baseOuterOffs
        : baseOuterOffs.slice().reverse().map(v => -v);
      const segW = latList.length - 1;
      const stride = latList.length;
      const bPos = [];
      const bUv = [];
      const bCol = [];
      const bIdx = [];

      for (let il = 0; il <= segL; il++) {
        const u = il / segL;
        const d = b.distStart + u * span;
        const s = sampleOffroadLoopAtDist(d);
        const nx = -s.dirZ;
        const nz = s.dirX;
        const isEnd = il === 0 || il === segL;

        for (let iw = 0; iw <= segW; iw++) {
          const lat = latList[iw];
          const outerLat = lat * b.outerSign;
          const isEdge = isEnd || iw === 0 || iw === segW;
          const wx = s.x + nx * lat;
          const wz = s.z + nz * lat;
          const terrY = getTerrainHeight(wx, wz);
          /* Debajo de la pista (outerLat <= 5.2) queda 1 cm por debajo de la cinta principal; en el paredón exterior sobresale limpio */
          const lift = isEdge ? -0.35 : (outerLat <= 5.15 ? 0.036 : 0.062);
          bPos.push(wx, terrY + lift, wz);
          bUv.push((outerLat + 3.6) / 15.2, (d - b.distStart) / 9.5);

          if (outerLat > 6.4) {
            /* Talud exterior de tierra compactada fundiéndose al pasto */
            const backK = 0.78 - 0.10 * smoothstep(6.4, 11.6, outerLat);
            bCol.push(backK, backK * 0.90, backK * 0.78);
          } else if (outerLat > 4.6) {
            /* Corona y borde superior del peralte: arcilla/tierra más clara y visible */
            bCol.push(1.06, 0.95, 0.82);
          } else {
            bCol.push(0.92, 0.86, 0.78);
          }
        }
      }
      for (let il = 0; il < segL; il++) {
        for (let iw = 0; iw < segW; iw++) {
          const a = il * stride + iw;
          const b0 = a + stride;
          const c = a + 1;
          const d0 = b0 + 1;
          bIdx.push(a, c, b0, b0, c, d0);
        }
      }
      const bGeo = new THREE.BufferGeometry();
      bGeo.setAttribute('position', new THREE.Float32BufferAttribute(bPos, 3));
      bGeo.setAttribute('uv', new THREE.Float32BufferAttribute(bUv, 2));
      bGeo.setAttribute('color', new THREE.Float32BufferAttribute(bCol, 3));
      bGeo.setIndex(bIdx);
      bGeo.computeVertexNormals();
      const bMesh = new THREE.Mesh(bGeo, bermDirtMat);
      bMesh.receiveShadow = true;
      bMesh.castShadow = true;
      bMesh.userData.ignoreBullets = true;
      grp.add(bMesh);
    }
  }

  /* 4. Cerca de alambre perimetral (it_4) con postes instanciados, 4 alambres tensores, tejido y portón abierto en it_2 */
  {
    const fPts = OFFROAD_FENCE_PTS;
    const postData = [];
    const meshPos = [];
    const meshUv = [];
    const meshIdx = [];
    const wirePos = [];
    const wireIdx = [];
    const wireHeights = [0.42, 0.88, 1.34, 1.82];
    const fenceTopH = 1.92;
    const fenceBotH = 0.06;

    for (let i = 0; i < fPts.length; i++) {
      const [px, pz] = fPts[i];
      const py = getTerrainHeight(px, pz);
      postData.push({ x: px, y: py - 0.30, z: pz, sx: 0.14, sy: 2.32, sz: 0.14, c: i % 3 === 0 ? 0x5d4635 : 0x6e5642 });
    }

    for (let i = 0; i < fPts.length - 1; i++) {
      const [ax, az] = fPts[i];
      const [bx, bz] = fPts[i + 1];
      const dx = bx - ax;
      const dz = bz - az;
      const segLen = Math.hypot(dx, dz);
      if (segLen < 0.2) continue;
      const ay = getTerrainHeight(ax, az);
      const by = getTerrainHeight(bx, bz);

      /* Panel translúcido de tejido romboidal entre postes */
      const mb = meshPos.length / 3;
      const uLen = segLen / 2.2;
      meshPos.push(
        ax, ay + fenceBotH, az,
        bx, by + fenceBotH, bz,
        bx, by + fenceTopH, bz,
        ax, ay + fenceTopH, az
      );
      meshUv.push(0, 0, uLen, 0, uLen, 1, 0, 1);
      meshIdx.push(mb, mb + 1, mb + 2, mb, mb + 2, mb + 3);

      /* 4 hilos horizontales de alambre galvanizado tensado */
      for (let wi = 0; wi < wireHeights.length; wi++) {
        const wh = wireHeights[wi];
        const wb = wirePos.length / 3;
        wirePos.push(
          ax, ay + wh - 0.018, az,
          bx, by + wh - 0.018, bz,
          bx, by + wh + 0.018, bz,
          ax, ay + wh + 0.018, az
        );
        wireIdx.push(wb, wb + 1, wb + 2, wb, wb + 2, wb + 3);
      }

      /* Colisionadores compactos siguiendo exactamente la curva de la cerca (salteando la entrada abierta) */
      if (addColliders) {
        const subSteps = Math.max(2, Math.ceil(segLen / 2.2));
        for (let k = 0; k < subSteps; k++) {
          const t = (k + 0.5) / subSteps;
          const cx = ax + dx * t;
          const cz = az + dz * t;
          const cy = ay + (by - ay) * t;
          colliders.push([cx - 0.55, cz - 0.55, cx + 0.55, cz + 0.55, cy + 2.3]);
        }
      }
    }

    if (postData.length) {
      const pMat = markShared(new THREE.MeshLambertMaterial({ color: 0xffffff }));
      const pInst = new THREE.InstancedMesh(UNIT_BOX_GROUND, pMat, postData.length);
      const dm = SCRATCH.dummy;
      const clTmp = SCRATCH.col;
      dm.rotation.set(0, 0, 0);
      for (let i = 0; i < postData.length; i++) {
        const o = postData[i];
        dm.position.set(o.x, o.y, o.z);
        dm.scale.set(o.sx, o.sy, o.sz);
        dm.updateMatrix();
        pInst.setMatrixAt(i, dm.matrix);
        pInst.setColorAt(i, clTmp.set(o.c));
      }
      pInst.castShadow = true;
      pInst.receiveShadow = true;
      pInst.frustumCulled = false;
      grp.add(pInst);
    }

    if (meshPos.length) {
      const mGeo = new THREE.BufferGeometry();
      mGeo.setAttribute('position', new THREE.Float32BufferAttribute(meshPos, 3));
      mGeo.setAttribute('uv', new THREE.Float32BufferAttribute(meshUv, 2));
      mGeo.setIndex(meshIdx);
      mGeo.computeVertexNormals();
      const mMat = new THREE.MeshLambertMaterial({
        map: wireTex,
        transparent: true,
        opacity: 0.72,
        alphaTest: 0.14,
        side: THREE.DoubleSide
      });
      const mMesh = new THREE.Mesh(mGeo, mMat);
      mMesh.userData.ignoreBullets = true;
      grp.add(mMesh);
    }

    if (wirePos.length) {
      const wGeo = new THREE.BufferGeometry();
      wGeo.setAttribute('position', new THREE.Float32BufferAttribute(wirePos, 3));
      wGeo.setIndex(wireIdx);
      wGeo.computeVertexNormals();
      const wMesh = new THREE.Mesh(
        wGeo,
        markShared(new THREE.MeshLambertMaterial({ color: 0xa2adb5, side: THREE.DoubleSide }))
      );
      wMesh.userData.ignoreBullets = true;
      grp.add(wMesh);
    }

    /* Portón de establo de madera (dos grandes hojas ya abiertas, sin físicas) en la entrada de pedregullo */
    const [gx0, gz0] = fPts[0];
    const [gx1, gz1] = fPts[fPts.length - 1];
    const gy0 = getTerrainHeight(gx0, gz0);
    const gy1 = getTerrainHeight(gx1, gz1);
    const gateSpan = Math.hypot(gx1 - gx0, gz1 - gz0);
    const gateMidX = (gx0 + gx1) * 0.5;
    const gateMidZ = (gz0 + gz1) * 0.5;
    const gateMidY = Math.max(gy0, gy1);
    const gateAng = Math.atan2(gx1 - gx0, gz1 - gz0);
    const gatePostMat = markShared(new THREE.MeshLambertMaterial({ color: 0x4e342e }));
    const barnTrimMat = markShared(new THREE.MeshLambertMaterial({ color: 0x3e2723 }));
    const barnIronMat = markShared(new THREE.MeshLambertMaterial({ color: 0x1e2228 }));
    for (const [px, py, pz] of [[gx0, gy0, gz0], [gx1, gy1, gz1]]) {
      const pier = new THREE.Mesh(UNIT_BOX_GROUND, gatePostMat);
      pier.scale.set(0.45, 5.2, 0.45);
      pier.position.set(px, py - 0.3, pz);
      pier.castShadow = true;
      grp.add(pier);
      if (addColliders) colliders.push([px - 0.35, pz - 0.35, px + 0.35, pz + 0.35, py + 5.0]);
    }
    const gateBeam = new THREE.Mesh(UNIT_BOX, gatePostMat);
    gateBeam.scale.set(0.32, 0.38, gateSpan + 0.9);
    gateBeam.position.set(gateMidX, gateMidY + 4.75, gateMidZ);
    gateBeam.rotation.y = gateAng;
    gateBeam.castShadow = true;
    grp.add(gateBeam);

    /* Textura procedural de tablones rústicos de madera para las dos hojas de establo */
    const barnWoodTex = (() => {
      const c = document.createElement('canvas');
      c.width = 256;
      c.height = 256;
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#6d4329';
      ctx.fillRect(0, 0, 256, 256);
      const planks = 12;
      const pw = 256 / planks;
      const tones = ['#73472b', '#683f25', '#7b4d30', '#613a22', '#704429', '#774a2d'];
      for (let i = 0; i < planks; i++) {
        ctx.fillStyle = tones[i % tones.length];
        ctx.fillRect(i * pw, 0, pw - 2, 256);
        /* Vetas verticales sutiles */
        ctx.fillStyle = 'rgba(35, 18, 8, 0.16)';
        ctx.fillRect(i * pw + pw * 0.25, 0, 2, 256);
        ctx.fillStyle = 'rgba(255, 220, 180, 0.06)';
        ctx.fillRect(i * pw + pw * 0.6, 0, 1.5, 256);
        /* Ranura entre tablones */
        ctx.fillStyle = '#2b170d';
        ctx.fillRect((i + 1) * pw - 2, 0, 2, 256);
      }
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      return markShared(tex);
    })();
    const barnPanelMat = markShared(new THREE.MeshLambertMaterial({ map: barnWoodTex }));

    /* Dos grandes hojas de establo montadas en los postes del marco, abiertas hacia adentro (~104°), sin colisión */
    const leafW = Math.min(7.6, gateSpan * 0.47);
    const leafH = 4.25;
    const leafThick = 0.14;
    const diagLen = Math.hypot(leafW - 0.5, leafH - 0.5);
    const diagAng = Math.atan2(leafH - 0.5, leafW - 0.5);
    const openSwingRad = 1.82; /* ~104° abiertas hacia el interior del circuito dejando libre todo el pedregullo */

    const buildBarnLeaf = (px, py, pz, sideSign) => {
      /* sideSign: +1 para poste P0 (abre rotando desde +Z hacia +X), -1 para poste P1 (desde -Z hacia +X) */
      const pivot = new THREE.Group();
      pivot.position.set(px, py + 0.24, pz);
      /* En espacio local del marco: +Z va de P0 a P1, +X apunta hacia el interior del circuito */
      pivot.rotation.y = gateAng + sideSign * openSwingRad;

      const dir = sideSign; /* +1 extiende hacia +Z en reposo; -1 extiende hacia -Z en reposo */
      const cz = dir * (leafW * 0.5 + 0.24);
      const cy = leafH * 0.5;

      /* Paño principal de tablones verticales */
      const panel = new THREE.Mesh(UNIT_BOX, barnPanelMat);
      panel.scale.set(leafThick, leafH, leafW);
      panel.position.set(0, cy, cz);
      panel.castShadow = true;
      panel.receiveShadow = true;
      panel.userData.ignoreBullets = true;
      pivot.add(panel);

      /* Largueros horizontales (superior, medio e inferior) y parantes laterales en ambas caras */
      for (const railY of [0.16, leafH * 0.5, leafH - 0.16]) {
        const rail = new THREE.Mesh(UNIT_BOX, barnTrimMat);
        rail.scale.set(leafThick + 0.08, 0.24, leafW + 0.04);
        rail.position.set(0, railY, cz);
        rail.castShadow = true;
        rail.userData.ignoreBullets = true;
        pivot.add(rail);
      }
      for (const stileZ of [dir * 0.34, dir * (leafW + 0.14)]) {
        const stile = new THREE.Mesh(UNIT_BOX, barnTrimMat);
        stile.scale.set(leafThick + 0.08, leafH + 0.02, 0.24);
        stile.position.set(0, cy, stileZ);
        stile.castShadow = true;
        stile.userData.ignoreBullets = true;
        pivot.add(stile);
      }

      /* Cruces en X clásicas de puerta de establo (refuerzos diagonales) */
      for (const sDiag of [-1, 1]) {
        const brace = new THREE.Mesh(UNIT_BOX, barnTrimMat);
        brace.scale.set(leafThick + 0.07, 0.22, diagLen);
        brace.position.set(0, cy, cz);
        brace.rotation.x = sDiag * diagAng;
        brace.castShadow = true;
        brace.userData.ignoreBullets = true;
        pivot.add(brace);
      }

      /* Bisagras largas de hierro forjado junto al poste + tirador/herraje en el borde libre */
      for (const hY of [0.65, leafH * 0.5, leafH - 0.65]) {
        const hinge = new THREE.Mesh(UNIT_BOX, barnIronMat);
        hinge.scale.set(leafThick + 0.11, 0.14, 1.35);
        hinge.position.set(0, hY, dir * 0.72);
        hinge.userData.ignoreBullets = true;
        pivot.add(hinge);
      }
      const latch = new THREE.Mesh(UNIT_BOX, barnIronMat);
      latch.scale.set(leafThick + 0.16, 0.52, 0.18);
      latch.position.set(0, leafH * 0.48, dir * (leafW - 0.18));
      latch.userData.ignoreBullets = true;
      pivot.add(latch);

      grp.add(pivot);
    };

    buildBarnLeaf(gx0, gy0, gz0, +1);
    buildBarnLeaf(gx1, gy1, gz1, -1);
  }

  /* 5. Arco de Largada / Meta de madera y cartel ("CIRCUITO OFF-ROAD CASABÓ") + marcas de grilla */
  {
    const sl = OFFROAD_START_LINE;
    const sy = getTerrainHeight(sl.x, sl.z);
    const archGrp = new THREE.Group();
    archGrp.position.set(sl.x, sy, sl.z);
    archGrp.rotation.y = sl.heading;

    const spanHalf = OFFROAD_TRACK_WIDTH * 0.5 + 1.55; /* 6.8 m a cada lado: 100% fuera de la pista */
    const archH = 6.4;
    const timberMat = markShared(new THREE.MeshLambertMaterial({ color: 0x5d4037 }));
    const trussMat = markShared(new THREE.MeshLambertMaterial({ color: 0x263238 }));
    const lampGlowMat = markShared(new THREE.MeshBasicMaterial({ color: 0xffe082 }));

    for (const side of [-1, 1]) {
      const lx = side * spanHalf;
      /* Dos columnas por torre + travesaño de refuerzo */
      for (const dz of [-0.55, 0.55]) {
        const colM = new THREE.Mesh(UNIT_BOX_GROUND, timberMat);
        colM.scale.set(0.36, archH + 0.6, 0.36);
        colM.position.set(lx, -0.4, dz);
        colM.castShadow = true;
        archGrp.add(colM);
      }
      const cap = new THREE.Mesh(UNIT_BOX, trussMat);
      cap.scale.set(0.65, 0.42, 1.55);
      cap.position.set(lx, archH, 0);
      archGrp.add(cap);

      /* Pila de cubiertas decorativa en la base de cada torre */
      const tireMat = markShared(new THREE.MeshLambertMaterial({ color: 0x1b1e22 }));
      for (let ti = 0; ti < 2; ti++) {
        const tire = new THREE.Mesh(UNIT_CYL_6, tireMat);
        tire.scale.set(0.95, 0.34, 0.95);
        tire.position.set(lx + side * 0.55, 0.17 + ti * 0.34, 0);
        archGrp.add(tire);
      }

      if (addColliders) {
        const cs = Math.cos(sl.heading), sn = Math.sin(sl.heading);
        const wx = sl.x + lx * cs;
        const wz = sl.z - lx * sn;
        colliders.push([wx - 0.55, wz - 0.55, wx + 0.55, wz + 0.55, sy + archH]);
      }
    }

    /* Viga superior de madera + semáforo horizontal funcional en el medio del marco (doble cara, sin cartel) */
    const topBeam = new THREE.Mesh(UNIT_BOX, timberMat);
    topBeam.scale.set(spanHalf * 2 + 1.1, 0.44, 0.56);
    topBeam.position.set(0, archH, 0);
    topBeam.castShadow = true;
    archGrp.add(topBeam);

    const tlHousingMat = markShared(new THREE.MeshLambertMaterial({ color: 0x1e242b }));
    const tlTrimMat = markShared(new THREE.MeshLambertMaterial({ color: 0x455a64 }));
    const tlRimMat = markShared(new THREE.MeshLambertMaterial({ color: 0x111418 }));
    const tlY = archH - 0.72;

    for (const sx of [-1.12, 1.12]) {
      const hanger = new THREE.Mesh(UNIT_BOX, trussMat);
      hanger.scale.set(0.12, 0.50, 0.12);
      hanger.position.set(sx, archH - 0.25, 0);
      hanger.castShadow = true;
      archGrp.add(hanger);
    }

    const tlBox = new THREE.Mesh(UNIT_BOX, tlHousingMat);
    tlBox.scale.set(3.36, 0.88, 0.44);
    tlBox.position.set(0, tlY, 0);
    tlBox.castShadow = true;
    archGrp.add(tlBox);

    /* Marco delgado alrededor del semáforo horizontal */
    const tlTopTrim = new THREE.Mesh(UNIT_BOX, tlTrimMat);
    tlTopTrim.scale.set(3.48, 0.06, 0.48);
    tlTopTrim.position.set(0, tlY + 0.45, 0);
    archGrp.add(tlTopTrim);
    const tlBotTrim = new THREE.Mesh(UNIT_BOX, tlTrimMat);
    tlBotTrim.scale.set(3.48, 0.06, 0.48);
    tlBotTrim.position.set(0, tlY - 0.45, 0);
    archGrp.add(tlBotTrim);
    for (const sx of [-1.71, 1.71]) {
      const tlSideTrim = new THREE.Mesh(UNIT_BOX, tlTrimMat);
      tlSideTrim.scale.set(0.06, 0.96, 0.48);
      tlSideTrim.position.set(sx, tlY, 0);
      archGrp.add(tlSideTrim);
    }

    const redMat = new THREE.MeshBasicMaterial({ color: 0x330a0a });
    const yellowMat = new THREE.MeshBasicMaterial({ color: 0x332806 });
    const greenMat = new THREE.MeshBasicMaterial({ color: 0x082b12 });

    const redHaloMat = new THREE.MeshBasicMaterial({
      map: rg('rgba(255,40,40,0.92)', 'rgba(255,20,20,0)'),
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, side: THREE.DoubleSide
    });
    const yellowHaloMat = new THREE.MeshBasicMaterial({
      map: rg('rgba(255,210,30,0.92)', 'rgba(255,180,0,0)'),
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, side: THREE.DoubleSide
    });
    const greenHaloMat = new THREE.MeshBasicMaterial({
      map: rg('rgba(40,255,95,0.92)', 'rgba(20,220,70,0)'),
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, side: THREE.DoubleSide
    });

    const lensGeo = markShared(new THREE.CylinderGeometry(0.25, 0.25, 0.06, 18));
    lensGeo.rotateX(Math.PI / 2);
    const rimGeo = markShared(new THREE.CylinderGeometry(0.31, 0.31, 0.05, 16));
    rimGeo.rotateX(Math.PI / 2);
    const haloGeo = markShared(new THREE.PlaneGeometry(0.95, 0.95));

    const redHalos = [];
    const yellowHalos = [];
    const greenHalos = [];
    const lightDefs = [
      { lx: -1.00, mat: redMat, haloMat: redHaloMat, halos: redHalos },
      { lx: 0.00, mat: yellowMat, haloMat: yellowHaloMat, halos: yellowHalos },
      { lx: 1.00, mat: greenMat, haloMat: greenHaloMat, halos: greenHalos }
    ];

    for (const face of [-1, 1]) {
      for (let li = 0; li < lightDefs.length; li++) {
        const ld = lightDefs[li];
        const rim = new THREE.Mesh(rimGeo, tlRimMat);
        rim.position.set(ld.lx, tlY, face * 0.22);
        archGrp.add(rim);

        const lens = new THREE.Mesh(lensGeo, ld.mat);
        lens.position.set(ld.lx, tlY, face * 0.23);
        archGrp.add(lens);

        /* Visera superior + aletas laterales cortas */
        const hood = new THREE.Mesh(UNIT_BOX, tlRimMat);
        hood.scale.set(0.60, 0.06, 0.30);
        hood.position.set(ld.lx, tlY + 0.30, face * 0.36);
        hood.rotation.x = face * 0.20;
        archGrp.add(hood);
        for (const side of [-1, 1]) {
          const blinder = new THREE.Mesh(UNIT_BOX, tlRimMat);
          blinder.scale.set(0.05, 0.34, 0.22);
          blinder.position.set(ld.lx + side * 0.30, tlY + 0.12, face * 0.33);
          archGrp.add(blinder);
        }

        const halo = new THREE.Mesh(haloGeo, ld.haloMat);
        halo.position.set(ld.lx, tlY, face * 0.28);
        if (face < 0) halo.rotation.y = Math.PI;
        halo.visible = false;
        halo.userData.ignoreBullets = true;
        archGrp.add(halo);
        ld.halos.push(halo);
      }
    }

    worldRefs.offroadTrafficLight = {
      redMat,
      yellowMat,
      greenMat,
      redHalos,
      yellowHalos,
      greenHalos,
      lastState: ''
    };

    /* Focos superiores sobre el arco */
    for (const fx of [-3.6, 0, 3.6]) {
      const fBody = new THREE.Mesh(UNIT_BOX, trussMat);
      fBody.scale.set(0.65, 0.22, 0.32);
      fBody.position.set(fx, archH + 0.32, 0);
      archGrp.add(fBody);
      const fBulb = new THREE.Mesh(UNIT_BOX, lampGlowMat);
      fBulb.scale.set(0.55, 0.12, 0.36);
      fBulb.position.set(fx, archH + 0.26, 0);
      archGrp.add(fBulb);
    }

    /* Franja a cuadros pintada sobre la tierra en la línea de meta */
    const chkCv = document.createElement('canvas');
    chkCv.width = 256; chkCv.height = 64;
    const cg = chkCv.getContext('2d');
    for (let r = 0; r < 2; r++) {
      for (let c = 0; c < 16; c++) {
        cg.fillStyle = (r + c) % 2 === 0 ? 'rgba(245,245,245,0.86)' : 'rgba(22,22,22,0.82)';
        cg.fillRect(c * 16, r * 32, 16, 32);
      }
    }
    const chkTex = new THREE.CanvasTexture(chkCv);
    chkTex.colorSpace = THREE.SRGBColorSpace;
    const chkStrip = new THREE.Mesh(
      new THREE.PlaneGeometry(OFFROAD_TRACK_WIDTH - 0.4, 1.45),
      new THREE.MeshLambertMaterial({ map: chkTex, transparent: true, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 })
    );
    chkStrip.rotation.x = -Math.PI / 2;
    chkStrip.position.set(0, 0.085, 0);
    archGrp.add(chkStrip);

    batchStaticLandmarkMeshes(archGrp);
    grp.add(archGrp);

    /* Marcas sutiles de grilla de largada en los 8 cajones */
    const gridMarkMat = markShared(new THREE.MeshBasicMaterial({ color: 0xf5f5f5, transparent: true, opacity: 0.72, side: THREE.DoubleSide }));
    for (let gi = 0; gi < OFFROAD_GRID_SLOTS.length; gi++) {
      const gs = OFFROAD_GRID_SLOTS[gi];
      const gy = getTerrainHeight(gs.x, gs.z) + 0.085;
      const bar = new THREE.Mesh(new THREE.PlaneGeometry(2.1, 0.26), gridMarkMat);
      bar.rotation.x = -Math.PI / 2;
      bar.rotation.z = gs.a;
      bar.position.set(gs.x + Math.sin(gs.a) * 1.4, gy, gs.z + Math.cos(gs.a) * 1.4);
      grp.add(bar);
    }

    if (addColliders) {
      addLandmarkPointSource(sl.x, sy + 5.8, sl.z, 0xffd180, 1.15 * Math.PI, 26, 1.4, 70);
    }
  }

  /* 6. Caseta / Kiosco de inscripción de carreras en OFFROAD_BOOTH_SPOT */
  {
    const bs = OFFROAD_BOOTH_SPOT;
    const by = getTerrainHeight(bs.x, bs.z);
    const boothGrp = new THREE.Group();
    boothGrp.position.set(bs.x, by, bs.z);
    boothGrp.rotation.y = bs.a; /* +Z local mira hacia el frente del kiosco (Oeste hacia el camino de pedregullo) */

    const woodDark = markShared(new THREE.MeshLambertMaterial({ color: 0x4e342e }));
    const woodMid = markShared(new THREE.MeshLambertMaterial({ color: 0x795548 }));
    const roofMat = markShared(new THREE.MeshLambertMaterial({ color: 0x37474f }));
    const accentMat = markShared(new THREE.MeshLambertMaterial({ color: 0xff5722 }));
    const tireMat = markShared(new THREE.MeshLambertMaterial({ color: 0x1d2024 }));
    const glowMat = markShared(new THREE.MeshBasicMaterial({ color: 0xffe082 }));

    /* Tarima base */
    const deck = new THREE.Mesh(UNIT_BOX_GROUND, woodDark);
    deck.scale.set(3.8, 0.28, 2.6);
    deck.position.set(0, -0.08, 0);
    deck.receiveShadow = true;
    boothGrp.add(deck);

    /* Mostrador frontal + pared trasera */
    const counter = new THREE.Mesh(UNIT_BOX_GROUND, woodMid);
    counter.scale.set(3.4, 1.08, 0.55);
    counter.position.set(0, 0.18, 0.88);
    counter.castShadow = true;
    boothGrp.add(counter);

    const counterTop = new THREE.Mesh(UNIT_BOX, accentMat);
    counterTop.scale.set(3.55, 0.10, 0.72);
    counterTop.position.set(0, 1.30, 0.90);
    boothGrp.add(counterTop);

    const backWall = new THREE.Mesh(UNIT_BOX_GROUND, woodMid);
    backWall.scale.set(3.5, 2.45, 0.18);
    backWall.position.set(0, 0.18, -1.05);
    backWall.castShadow = true;
    boothGrp.add(backWall);

    /* 4 columnas de madera */
    for (const [px, pz] of [[-1.65, 1.0], [1.65, 1.0], [-1.65, -1.0], [1.65, -1.0]]) {
      const colM = new THREE.Mesh(UNIT_BOX_GROUND, woodDark);
      colM.scale.set(0.18, 2.95, 0.18);
      colM.position.set(px, 0.16, pz);
      colM.castShadow = true;
      boothGrp.add(colM);
    }

    /* Techo inclinado de chapa */
    const roof = new THREE.Mesh(UNIT_BOX, roofMat);
    roof.scale.set(4.3, 0.14, 3.2);
    roof.position.set(0, 3.12, 0.05);
    roof.rotation.x = -0.10;
    roof.castShadow = true;
    boothGrp.add(roof);

    /* Cartel principal de inscripción (estilo Los Diablos / Motorsport) */
    const bTex = makeOffroadBannerTexture('INSCRIPCIÓN OFF-ROAD', 'SOLO 3 NIVELES · AMIGOS MP · [E]', '#16181f', '#0d0f14', '#ff5722');
    const bSign = new THREE.Mesh(
      new THREE.BoxGeometry(4.15, 1.05, 0.14),
      [
        roofMat, roofMat, roofMat, roofMat,
        new THREE.MeshLambertMaterial({ map: bTex }),
        new THREE.MeshLambertMaterial({ map: bTex })
      ]
    );
    bSign.position.set(0, 3.68, 1.25);
    bSign.castShadow = true;
    boothGrp.add(bSign);

    /* Tablero de tiempos y categorías en la pared trasera interior */
    const boardTex = makeOffroadBannerTexture('CIRCUITO CASABÓ', 'LVL 1 $3K · LVL 2 $7.5K · LVL 3 $15K', '#12151c', '#0b0d12', '#ff9800');
    const innerBoard = new THREE.Mesh(
      new THREE.PlaneGeometry(3.1, 1.0),
      new THREE.MeshLambertMaterial({ map: boardTex })
    );
    innerBoard.position.set(0, 1.88, -0.94);
    boothGrp.add(innerBoard);

    /* Lámpara cálida colgante bajo el techo */
    const bulb = new THREE.Mesh(UNIT_SPH, glowMat);
    bulb.scale.setScalar(0.18);
    bulb.position.set(0, 2.86, 0.65);
    boothGrp.add(bulb);

    /* Pilas de neumáticos de motocross al costado de la caseta */
    for (const sx of [-2.25, 2.25]) {
      for (let ti = 0; ti < 3; ti++) {
        const tM = new THREE.Mesh(UNIT_CYL_6, tireMat);
        tM.scale.set(0.82, 0.30, 0.82);
        tM.position.set(sx, 0.15 + ti * 0.30, 0.35);
        tM.castShadow = true;
        boothGrp.add(tM);
      }
    }

    batchStaticLandmarkMeshes(boothGrp);
    grp.add(boothGrp);

    if (addColliders) {
      colliders.push([bs.x - 1.4, bs.z - 2.0, bs.x + 1.4, bs.z + 2.0, by + 3.4]);
      addLandmarkPointSource(bs.x - 1.2, by + 3.2, bs.z, 0xffcc80, 1.05 * Math.PI, 22, 1.4, 65);
    }
  }

  WORLD_ROOT.add(grp);
  worldRefs.offroadCircuitGroup = grp;
  return grp;
}

function updateOffroadTrafficLight() {
  const tl = worldRefs.offroadTrafficLight;
  if (!tl) return;
  const orState = GameState.hooks?.getOffroadRaceState?.();
  const tNow = GameState.time.elapsed || (performance.now() * 0.001);
  let redOn = false;
  let yellowOn = false;
  let greenOn = false;
  let greenScale = 1.0;

  if (orState && orState.active) {
    if (orState.phase === 'staging') {
      yellowOn = Math.sin(tNow * 5.0) > 0;
    } else if (orState.phase === 'countdown') {
      if ((orState.countdown || 0) > 1.75) redOn = true;
      else yellowOn = true;
    } else if (orState.phase === 'racing') {
      greenOn = true;
      if ((orState.goFlashT || 0) > 0) greenScale = 1.28;
    }
  } else {
    const cyc = ((tNow % 14.0) + 14.0) % 14.0;
    if (cyc < 6.5) greenOn = true;
    else if (cyc < 9.0) yellowOn = true;
    else redOn = true;
  }

  const stateKey = (redOn ? '1' : '0') + (yellowOn ? '1' : '0') + (greenOn ? '1' : '0') + ':' + greenScale;
  if (tl.lastState === stateKey) return;
  tl.lastState = stateKey;

  tl.redMat.color.setHex(redOn ? 0xff2020 : 0x330a0a);
  tl.yellowMat.color.setHex(yellowOn ? 0xffcc1a : 0x332806);
  tl.greenMat.color.setHex(greenOn ? 0x22ff55 : 0x082b12);

  for (let i = 0; i < tl.redHalos.length; i++) tl.redHalos[i].visible = redOn;
  for (let i = 0; i < tl.yellowHalos.length; i++) tl.yellowHalos[i].visible = yellowOn;
  for (let i = 0; i < tl.greenHalos.length; i++) {
    tl.greenHalos[i].visible = greenOn;
    tl.greenHalos[i].scale.setScalar(greenScale);
  }
}

export function rebuildRoadsAndTerrain() {
  if (!_cachedRoadTex) return null;
  syncConcreteBasePads();
  const sampled = buildCurvedRoadsAndTerrain(
    _cachedRoadTex.as,
    _cachedRoadTex.gr,
    _cachedRoadTex.swCurb,
    _cachedRoadTex.swTile
  );
  buildLosDiablosGravelPath(_cachedRoadTex.gravel);
  buildOffroadCircuitVisuals(_cachedRoadTex.gravel, false);
  const ov = getMapOverrides();
  const objMod = (ov && ov.objects && ov.objects.modified) || {};
  const objDel = new Set((ov && ov.objects && ov.objects.deleted) || []);
  rebuildStreetLampMeshes((sampled && sampled.streetLampSites) || [], objMod, objDel);
  rebuildConcreteBases();
  /* Re-apoyar objetos editados/custom sobre la nueva altura del terreno */
  const list = GameState.world.editableObjects || [];
  for (let i = 0; i < list.length; i++) {
    const rec = list[i];
    if (!rec || rec.deleted || !rec.applyTransform) continue;
    if (rec.isCustom || rec.isModified) {
      rec.applyTransform(rec.x, rec.z, rec.dy || 0, rec.rotY || 0, rec.scale || 1, false);
    }
  }
  GraphicsController.markDirty();
  invalidatePerfCull();
  return sampled;
}

function buildGraffitis() {
  const { hb } = GameState.world;
  const PI = Math.PI, rn = Math.random;
  const cv = document.createElement('canvas');
  cv.width = 1024;
  cv.height = 512;
  const g = cv.getContext('2d');
  const tile = (i, f) => {
    g.save();
    g.translate((i % 4) * 256, (i >> 2) * 256);
    g.beginPath();
    g.rect(0, 0, 256, 256);
    g.clip();
    g.lineJoin = 'round';
    g.lineCap = 'round';
    f();
    g.restore();
  };
  const tx = (s, x, y, sz, fill, stk, rot) => {
    g.save();
    g.translate(x, y);
    g.rotate(rot || 0);
    g.font = '900 ' + sz + 'px Impact,Arial Black,sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineWidth = sz * 0.17;
    g.strokeStyle = stk;
    g.strokeText(s, 0, 0);
    g.fillStyle = fill;
    g.fillText(s, 0, 0);
    g.restore();
  };
  const drips = (x0, x1, y, c) => {
    g.fillStyle = c;
    for (let x = x0; x < x1; x += 11 + rn() * 14) {
      const l = 8 + rn() * 34;
      g.fillRect(x, y, 3, l);
      g.beginPath();
      g.arc(x + 1.5, y + l, 3, 0, 7);
      g.fill();
    }
  };
  const plate = c => {
    g.fillStyle = c;
    g.beginPath();
    if (g.roundRect) g.roundRect(8, 40, 240, 176, 16);
    else g.rect(8, 40, 240, 176);
    g.fill();
  };
  tile(0, () => {
    plate('rgba(12,30,80,.55)');
    tx('NACIONAL', 128, 108, 50, '#fff', '#0d47a1');
    g.fillStyle = '#d32f2f'; g.fillRect(24, 146, 208, 10);
    g.fillStyle = '#fff'; g.fillRect(24, 156, 208, 7);
    g.fillStyle = '#1565c0'; g.fillRect(24, 163, 208, 10);
    drips(30, 226, 172, '#1565c0');
  });
  tile(1, () => {
    plate('rgba(0,0,0,.55)');
    tx('PEÑAROL', 128, 108, 56, '#ffd600', '#000');
    for (let x = 24; x < 232; x += 26) { g.fillStyle = '#ffd600'; g.fillRect(x, 148, 13, 24); }
    drips(30, 226, 172, '#ffd600');
  });
  tile(2, () => {
    g.fillStyle = '#ffca28';
    g.beginPath();
    g.moveTo(80, 70); g.lineTo(96, 42); g.lineTo(116, 64); g.lineTo(128, 36);
    g.lineTo(140, 64); g.lineTo(160, 42); g.lineTo(176, 70); g.closePath();
    g.fill(); g.strokeStyle = '#000'; g.lineWidth = 4; g.stroke();
    tx('RUZOK', 128, 128, 88, '#ff6f00', '#311b92', -0.1);
    drips(30, 226, 162, '#ff6f00');
  });
  tile(3, () => {
    tx('THE', 70, 76, 44, '#fff', '#000', -0.08);
    tx('CREW99', 128, 138, 66, '#76ff03', '#000', 0.05);
    g.strokeStyle = '#000'; g.lineWidth = 11; g.beginPath(); g.moveTo(24, 190); g.quadraticCurveTo(128, 166, 232, 190); g.stroke();
    g.strokeStyle = '#76ff03'; g.lineWidth = 5; g.stroke();
    drips(30, 226, 176, '#76ff03');
  });
  tile(4, () => {
    const gr = g.createLinearGradient(0, 20, 0, 236);
    gr.addColorStop(0, '#ffcc80'); gr.addColorStop(1, '#ff7043');
    g.fillStyle = gr;
    g.beginPath();
    if (g.roundRect) g.roundRect(8, 20, 240, 216, 18);
    else g.rect(8, 20, 240, 216);
    g.fill();
    g.fillStyle = '#ffee58'; g.beginPath(); g.arc(54, 70, 24, 0, 7); g.fill();
    g.strokeStyle = '#ffee58'; g.lineWidth = 4;
    for (let a = 0; a < 12; a++) {
      g.beginPath();
      g.moveTo(54 + Math.cos(a * 0.52) * 30, 70 + Math.sin(a * 0.52) * 30);
      g.lineTo(54 + Math.cos(a * 0.52) * 42, 70 + Math.sin(a * 0.52) * 42);
      g.stroke();
    }
    g.fillStyle = '#2e7d32';
    g.beginPath(); g.moveTo(8, 190); g.quadraticCurveTo(128, 60, 248, 190); g.lineTo(248, 236); g.lineTo(8, 236); g.fill();
    g.fillStyle = '#9e9e9e'; g.fillRect(112, 104, 36, 16); g.fillRect(108, 98, 8, 8); g.fillRect(144, 98, 8, 8);
    g.fillStyle = '#1565c0'; g.fillRect(128, 84, 2, 16); g.fillRect(130, 84, 12, 7);
    tx('CASABÓ', 128, 204, 48, '#fff', '#000');
  });
  tile(5, () => {
    g.fillStyle = '#e53935'; g.strokeStyle = '#000'; g.lineWidth = 7;
    g.beginPath(); g.moveTo(128, 196);
    g.bezierCurveTo(10, 120, 60, 30, 128, 86);
    g.bezierCurveTo(196, 30, 246, 120, 128, 196);
    g.fill(); g.stroke();
    g.fillStyle = 'rgba(255,255,255,.5)'; g.beginPath(); g.ellipse(86, 82, 14, 8, -0.6, 0, 7); g.fill();
    tx('CASABÓ', 128, 222, 44, '#ffd600', '#000');
  });
  tile(6, () => {
    g.fillStyle = '#ffd600'; g.strokeStyle = '#000'; g.lineWidth = 7;
    g.beginPath(); g.arc(128, 106, 70, 0, 7); g.fill(); g.stroke();
    g.fillStyle = '#000'; g.fillRect(78, 86, 44, 22); g.fillRect(134, 86, 44, 22); g.fillRect(120, 92, 16, 6);
    g.lineWidth = 6; g.beginPath(); g.arc(128, 118, 36, 0.15 * PI, 0.85 * PI); g.stroke();
    tx('VAMO ARRIBA', 128, 222, 34, '#fff', '#000');
  });
  tile(7, () => {
    g.fillStyle = '#fff'; g.strokeStyle = '#000'; g.lineWidth = 7;
    g.beginPath(); g.arc(128, 100, 60, 0, 7); g.fill(); g.stroke();
    g.fillStyle = '#000';
    for (let a = 0; a < 5; a++) { g.beginPath(); g.arc(128 + Math.cos(a * 1.257) * 36, 100 + Math.sin(a * 1.257) * 36, 11, 0, 7); g.fill(); }
    g.beginPath(); g.arc(128, 100, 13, 0, 7); g.fill();
    g.fillStyle = '#ffd600'; g.fillRect(40, 172, 86, 12);
    g.fillStyle = '#1565c0'; g.fillRect(130, 172, 86, 12);
    g.fillStyle = '#d32f2f'; g.fillRect(130, 184, 86, 8);
    g.fillStyle = '#000'; g.fillRect(40, 184, 86, 8);
    tx('EL CLÁSICO', 128, 222, 38, '#fff', '#000');
  });

  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const mat = new THREE.MeshLambertMaterial({
    map: tex, transparent: true, alphaTest: 0.05, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2
  });
  const pos = [], uv = [], nr = [], ix = [], pool = [0, 0, 1, 1, 2, 2, 3, 3, 4, 5, 6, 7];
  let n = 0;
  const quad = (cx, cy, cz, nx, nz, w, h, t) => {
    const rx = -nz, rz = nx;
    const u0 = (t % 4) / 4, u1 = u0 + 0.25;
    const v1 = 1 - (t >> 2) / 2, v0 = v1 - 0.5;
    const o = 0.07;
    for (const [a, b, u, v] of [[-1, -1, u0, v0], [1, -1, u1, v0], [1, 1, u1, v1], [-1, 1, u0, v1]]) {
      pos.push(cx + nx * o + rx * a * w / 2, cy + b * h / 2, cz + nz * o + rz * a * w / 2);
      uv.push(u, v);
      nr.push(nx, 0, nz);
    }
    ix.push(n, n + 1, n + 2, n, n + 2, n + 3);
    n += 4;
  };
  for (const h of hb) {
    if (h.isGlb || rn() > 0.4) continue;
    const ax = h.ax != null ? !!h.ax : (rn() < 0.5);
    const sg = h.sg != null ? h.sg : pick([-1, 1]);
    const ww = ax ? h.sz : h.sx;
    const w = Math.min(3.8, ww - 1), hh = Math.min(w, h.sy - 1.3);
    if (w < 1.8 || hh < 1.6) continue;
    const nx = ax ? sg : 0, nz = ax ? 0 : sg;
    quad(h.x + nx * h.sx / 2, h.y + hh / 2 + 0.7, h.z + nz * h.sz / 2, nx, nz, w, hh, pick(pool));
  }
  /* Graffitis discretos en la muralla oeste/sur de la Fortaleza */
  const fx0 = FORT_X - 30, fx1 = FORT_X + 30, fz0 = FORT_Z - 30, fz1 = FORT_Z + 30;
  const fortWalls = [
    [fx0 + 4, fz1 + 1.5, fx1 - 4, fz1 + 1.5, 0, 1],
    [fx0 - 1.5, fz0 + 4, fx0 - 1.5, fz1 - 4, -1, 0]
  ];
  for (const [a, b, c, d, nx, nz] of fortWalls) {
    for (let i = 0; i < 2; i++) {
      const f = (i + 0.5) / 2;
      quad(a + (c - a) * f, FORT_Y + 2.1, b + (d - b) * f, nx, nz, 4.2, 3.6, pick(pool));
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nr, 3));
  geo.setIndex(ix);
  const m = new THREE.Mesh(geo, mat);
  m.frustumCulled = false;
  m.renderOrder = 2;
  WORLD_ROOT.add(m);
  worldRefs.graffitiMesh = m;
}

function buildFeria(feriaY) {
  const { world } = GameState;
  const rn = Math.random, PI = Math.PI;
  const FER = new THREE.Group();
  FER.visible = false;
  WORLD_ROOT.add(FER);
  worldRefs.FER = FER;

  const cx = FERIA_X, cz = FERIA_Z;
  const fy = feriaY;
  const feriaBoxes = [];
  const bx_ = (w, h, d, c, x, y, z, rx = 0) => {
    feriaBoxes.push({ w, h, d, c, x, y: fy + y, z, rx });
  };
  const TYPES = [
    { n: 'ROPA', it: ['campera', 'remN', 'remP', 'zapas'], c: [0xe53935, 0x1e88e5], g: [0xe53935, 0xfdd835, 0x1e88e5, 0xffffff, 0x43a047], hi: ['¡Llevá ropa barata, vecino!', 'Camisetas del clásico, a precio de feria.'] },
    { n: 'COMIDA', it: ['chori', 'torta', 'biz', 'chivi', 'churro', 'jugo'], c: [0xff8f00, 0xfdd835], g: [0xbf8040, 0xffb74d, 0xd7ccc8, 0x8d6e63], hi: ['¡Calentito el choripán!', 'Torta frita recién hecha, pasá.'] },
    { n: 'VARIOS', it: ['radioU', 'lintU', 'botF', 'mateF'], c: [0x26a69a, 0x7e57c2], g: [0x607d8b, 0x9e9e9e, 0x8bc34a, 0xff7043], hi: ['Cosas usadas, todo funciona.', 'A buen precio, llevá nomás.'] }
  ];
  const slots = [];
  [[-9, 1], [9, -1]].forEach(([dz, f]) => [-14, -7, 0, 7, 14].forEach(dx => slots.push({ x: cx + dx, z: cz + dz, f })));
  slots.push({ x: cx - 11, z: cz + 2, f: 1, man: 1 }, { x: cx + 11, z: cz - 2, f: -1, man: 1 });
  for (let q = slots.length; q--;) {
    if (Math.hypot(slots[q].x + 35, slots[q].z + 62) < 13) slots.splice(q, 1);
  }
  const order = [0, 1, 2, 1, 0, 2, 1, 0, 1, 2, 2, 0];
  slots.forEach((s, i) => {
    const T_ = TYPES[order[i % 12]];
    const { x, z, f } = s;
    if (s.man) {
      bx_(3.4, 0.05, 2.2, T_.c[1], x, 0.22, z + f * 0.4);
    } else {
      bx_(3.4, 0.9, 1.1, 0x8d6e63, x, 0.65, z);
      for (const [px, pz] of [[-1.8, -0.9], [1.8, -0.9], [-1.8, 0.9], [1.8, 0.9]]) {
        bx_(0.12, 2.6, 0.12, 0xcfd8dc, x + px, 1.5, z + pz);
      }
      bx_(4.2, 0.14, 2.8, T_.c[0], x, 2.85, z, f * 0.12);
      bx_(4.2, 0.15, 0.5, T_.c[1], x, 2.9, z + f * 1.15, f * 0.12);
      const col = [x - 1.75, z - 0.6, x + 1.75, z + 0.6];
      world.colliders.push(col);
      world.fc.push({ c: col, v: col.slice() });
    }
    for (let q = 0; q < 6; q++) {
      const c = T_.g[q % T_.g.length];
      bx_(0.35 + rn() * 0.3, 0.18 + rn() * 0.2, 0.3, c, x - 1.3 + q * 0.52, s.man ? 0.35 : 1.2, z + (rn() - 0.5) * 0.5);
    }
    const v = _personFn(pick([0xe53935, 0x43a047, 0xfdd835, 0x1e88e5, 0xff7043]), 0x333333, pick([0xf1c27d, 0xc68642, 0x8d5524]), FER);
    v.position.set(x, fy + 0.2, z - f * (s.man ? 1.4 : 1.5));
    v.rotation.y = f > 0 ? 0 : PI;
    const sh = {
      x, z: z + f * (s.man ? 2.2 : 2.5), t: 'feria', r: 2.7, npc: v, always: 1,
      items: T_.it, cam: [x + 3.2, fy + 1.7, z + f * 6], look: [x, fy + 1.5 * PERSON_SCALE, z - f * 1.4],
      hi: T_.hi, fx: 0, fz: 0, by: v.rotation.y
    };
    sh.fx = sh.x;
    sh.fz = sh.z;
    world.shops.push(sh);
    world.fs.push(sh);
  });
  if (feriaBoxes.length) {
    const fm = new THREE.InstancedMesh(UNIT_BOX, markShared(new THREE.MeshLambertMaterial()), feriaBoxes.length);
    const fd = SCRATCH.dummy, fc = SCRATCH.col;
    for (let i = 0; i < feriaBoxes.length; i++) {
      const b = feriaBoxes[i];
      fd.position.set(b.x, b.y, b.z);
      fd.rotation.set(b.rx || 0, 0, 0);
      fd.scale.set(b.w, b.h, b.d);
      fd.updateMatrix();
      fm.setMatrixAt(i, fd.matrix);
      fm.setColorAt(i, fc.set(b.c));
    }
    fm.castShadow = false;
    fm.receiveShadow = true;
    fm.frustumCulled = false;
    FER.add(fm);
  }
  worldRefs.feriaRads = [addRadioProp(cx - 7, fy + 1.1, cz - 9, 0), addRadioProp(cx + 7, fy + 1.1, cz - 9, 0)];
  fSet(0);
}

function makeMoonTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const halo = g.createRadialGradient(64, 64, 18, 64, 64, 64);
  halo.addColorStop(0, 'rgba(230,240,255,0.95)');
  halo.addColorStop(0.42, 'rgba(200,220,255,0.38)');
  halo.addColorStop(1, 'rgba(180,205,255,0)');
  g.fillStyle = halo;
  g.fillRect(0, 0, 128, 128);
  g.save();
  g.beginPath();
  g.arc(64, 64, 24, 0, Math.PI * 2);
  g.fillStyle = '#f4f7ff';
  g.fill();
  g.clip();
  g.fillStyle = 'rgba(155,170,195,0.32)';
  g.beginPath(); g.arc(56, 58, 7, 0, Math.PI * 2); g.fill();
  g.beginPath(); g.arc(73, 68, 9, 0, Math.PI * 2); g.fill();
  g.beginPath(); g.arc(62, 76, 5, 0, Math.PI * 2); g.fill();
  g.restore();
  const t = markShared(new THREE.CanvasTexture(c));
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function buildSkyAndHills() {
  const rn = Math.random, PI = Math.PI;

  const skyUniforms = {
    uTopColor:     { value: new THREE.Color(0x1a56b8) },
    uHorizonColor: { value: new THREE.Color(0x8ec5ff) },
    uGroundColor:  { value: new THREE.Color(0x3a4f66) },
    uSunDir:       { value: new THREE.Vector3(0, 1, 0) },
    uSunGlow:      { value: 0.0 }
  };
  const skyGeo = markShared(new THREE.SphereGeometry(100, 24, 14));
  const skyMat = markShared(GPU ? skyNodeMaterial(skyUniforms) : new THREE.ShaderMaterial({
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
      uniform vec3 uGroundColor;
      uniform vec3 uSunDir;
      uniform float uSunGlow;
      varying vec3 vDir;
      void main() {
        vec3 dir = normalize(vDir);
        float h = dir.y;
        vec3 col;
        if (h >= 0.0) {
          float t = pow(clamp(h, 0.0, 1.0), 0.55);
          col = mix(uHorizonColor, uTopColor, t);
        } else {
          float t = clamp(-h * 4.0, 0.0, 1.0);
          col = mix(uHorizonColor, uGroundColor, t);
        }
        if (uSunGlow > 0.001) {
          float sd = max(0.0, dot(dir, normalize(uSunDir)));
          float glow = pow(sd, 5.0) * (1.0 - clamp(abs(h) * 2.5, 0.0, 1.0)) * uSunGlow;
          col += vec3(1.0, 0.48, 0.22) * glow;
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
  WORLD_ROOT.add(skyDome);
  worldRefs.skyDome = skyDome;
  worldRefs.skyUniforms = skyUniforms;

  const spr = (t, o) => new THREE.Sprite(new THREE.SpriteMaterial(Object.assign({ map: t, transparent: true, depthWrite: false, fog: false }, o)));
  const sn = spr(markShared(rg('rgba(255,244,200,1)', 'rgba(255,200,100,0)')));
  sn.scale.set(70, 70, 1);
  WORLD_ROOT.add(sn);
  worldRefs.sn = sn;

  const moon = spr(makeMoonTexture(), { opacity: 0 });
  moon.scale.set(44, 44, 1);
  WORLD_ROOT.add(moon);
  worldRefs.moon = moon;

  const sa = [];
  for (let i = 0; i < 500; i++) {
    const a = rn() * PI * 2, e = rn() * 1.3 + 0.1;
    sa.push(Math.cos(a) * Math.cos(e) * 290, Math.sin(e) * 290, Math.sin(a) * Math.cos(e) * 290);
  }
  const sg = new THREE.BufferGeometry();
  sg.setAttribute('position', new THREE.Float32BufferAttribute(sa, 3));
  const st = mkPoints(sg, { size: 2, sizeAttenuation: false, fog: false, transparent: true, depthWrite: false });
  st.frustumCulled = false;
  WORLD_ROOT.add(st);
  worldRefs.st = st;

  /* Grupo vacío de lomas lejanas (cerros en el agua y el cerro del medio del circuito eliminados) */
  const hills = new THREE.Group();
  WORLD_ROOT.add(hills);
  worldRefs.hills = hills;
  GraphicsController.setHills(hills);
}

export function initWorld(deps) {
  _personFn = deps.person;
  _say = deps.say || (() => {});
  _sms = deps.sms || (() => {});
  _fade = deps.fade || (fn => fn());
  _invalidateHG = deps.invalidateHG || (() => {});
  _labelsTrack = true;
  _batching = true;
  _worldChunks.length = 0;
  _worldChunkMap.clear();
  _landmarkCullList.length = 0;
  _landmarkPointSources.length = 0;
  for (let i = 0; i < _landmarkPointPool.length; i++) {
    if (_landmarkPointPool[i].parent) _landmarkPointPool[i].parent.remove(_landmarkPointPool[i]);
  }
  _landmarkPointPool.length = 0;
  _landmarkPoolVisible = false;
  for (let i = 0; i < LANDMARK_POINT_POOL_SIZE; i++) {
    const pl_ = new THREE.PointLight(0xffffff, 0, 30, 0);
    pl_.castShadow = false;
    pl_.visible = true;
    WORLD_ROOT.add(pl_);
    _landmarkPointPool.push(pl_);
  }
  worldRefs.dealershipLights.length = 0;
  worldRefs.armoryLights.length = 0;
  worldRefs.terminalLights.length = 0;
  worldRefs.terminalCerroLights.length = 0;

  const { world } = GameState;
  const { colliders, LM, shops, sp, DOORS, R_, GT, sl, hb, hr, tr, cr, pl, lp, wn, dw, ex } = world;
  const { gr, as, wl, foliage, bark, swCurb, swTile, yellowLineTex, whiteLineTex, zebraTex, drainTex, gravel } = makeProcTextures();
  _cachedRoadTex = { gr, as, wl, foliage, bark, swCurb, swTile, yellowLineTex, whiteLineTex, zebraTex, drainTex, gravel };

  const _ov = getMapOverrides();
  const _objModMap = (_ov && _ov.objects && _ov.objects.modified) || {};
  const _objDelSet = new Set((_ov && _ov.objects && _ov.objects.deleted) || []);
  const _objAddedList = (_ov && _ov.objects && Array.isArray(_ov.objects.added)) ? _ov.objects.added : [];

  world.editableObjects = [];
  world.editableObjectMap = new Map();
  worldRefs.editableObjectGroups.clear();
  worldRefs.houseTemplates = {};
  worldRefs.treeTemplates = {};
  if (worldRefs.customObjectsGroup) {
    disposeObj(worldRefs.customObjectsGroup);
    worldRefs.customObjectsGroup = null;
  }
  const customObjectsGroup = new THREE.Group();
  customObjectsGroup.name = 'customObjectsGroup';
  WORLD_ROOT.add(customObjectsGroup);
  worldRefs.customObjectsGroup = customObjectsGroup;

  const registerEditableObject = rec => {
    world.editableObjects.push(rec);
    world.editableObjectMap.set(rec.id, rec);
    return rec;
  };

  /* PRNG determinista por sección para que casas, árboles, kioscos y rocas conserven IDs idénticos entre Visor y Juego */
  const _rngVc = createSeededRng(202601);
  const _rngCasabo = createSeededRng(202602);
  const _rngNature = createSeededRng(202603);
  let _activeRng = _rngVc;
  const wRand = () => _activeRng.next();
  const wRnd = (a, b) => _activeRng.rnd(a, b);
  const wPick = arr => _activeRng.pick(arr);

  /* Helper para ubicar pads de landmarks respetando sus overrides guardados */
  const lmPadPos = (id, bx, bz) => {
    if (_objDelSet.has(id)) return null;
    const m = _objModMap[id];
    if (m && Number.isFinite(+m.x) && Number.isFinite(+m.z)) return { x: +m.x, z: +m.z, dy: +m.dy || 0 };
    return { x: bx, z: bz, dy: 0 };
  };

  /* ===== 1. REGISTRAR TERRAZAS DE COMPLEJOS Y EDIFICIOS PRINCIPALES ===== */
  _terrainPads.length = 0;
  const addPad = (x, z, rx, rz, y, blend = 16, protectRoad = false) => {
    const pad = { x, z, rx, rz, y, blend, protectRoad };
    _terrainPads.push(pad);
    return pad;
  };
  const addLmPad = (id, bx, bz, rx, rz, yFn, blend = 16, protectRoad = false) => {
    const p = lmPadPos(id, bx, bz);
    if (!p) return null;
    const py = typeof yFn === 'function' ? yFn(p.x, p.z) : yFn;
    return addPad(p.x, p.z, rx, rz, py + (p.dy || 0), blend, protectRoad);
  };

  /* Cima del Cerro: Fortaleza (punto más alto del mundo) */
  addLmPad('landmark_fortress', FORT_X, FORT_Z, FORT_R, FORT_R, FORT_Y, 18, false);

  /* Balcón del Cerro: mirador elevado en la ladera alta del Cerro */
  const BALCON_X = 98, BALCON_Z = 56;
  const BALCON_Y = Math.max(16.5, rawTerrainHeight(BALCON_X, BALCON_Z) + 1.5);
  addLmPad('landmark_balcon', BALCON_X, BALCON_Z, 18, 18, (x, z) => Math.max(16.5, rawTerrainHeight(x, z) + 1.5), 16, true);

  /* Mansión Privada (Villa del Cerro, frente al Norte -Z) y Garage Los Diablos Custom (paralelo a Bulevar Norte, frente al Suroeste) */
  _mansionBaseY = rawTerrainHeight(MANSION_X, MANSION_Z);
  const DEALERSHIP_Y = +(rawTerrainHeight(DEAL_X, DEAL_Z)).toFixed(3);
  _dealershipBaseY = DEALERSHIP_Y;
  addLmPad('landmark_mansion', MANSION_X, MANSION_Z, 18.5, 18.5, (x, z) => rawTerrainHeight(x, z), 12, false);
  const _dealPad = addLmPad('landmark_dealership', DEAL_X, DEAL_Z, 19.0, 19.0, DEALERSHIP_Y, 8, false);
  if (_dealPad && !_objModMap.landmark_dealership) {
    _dealPad.baseRef = { shape: 'rect', x: DEAL_X, z: DEAL_Z, width: 38.0, depth: 38.0, rotY: DEAL_ROT_Y, cornerRadius: 0 };
  }

  /* Publicar nuevas posiciones para entities.js y physics.js */
  world.mansionPos = {
    x: MANSION_X, z: MANSION_Z, frontDir: -1,
    evX: MANSION_X - 8.7, evZ: MANSION_Z - 9.5, evA: Math.PI
  };
  world.dealershipPos = {
    x: DEAL_X, z: DEAL_Z,
    ykX: DEAL_X + DEAL_PARK_X, ykZ: DEAL_Z + 5.6, ykA: -Math.PI / 2,
    lamboX: DEAL_X + DEAL_PARK_X, lamboZ: DEAL_Z + 10.2, lamboA: -Math.PI / 2,
    huracanX: DEAL_X + DEAL_PARK_X, huracanZ: DEAL_Z + 14.8, huracanA: -Math.PI / 2
  };

  /* Complejos emblemáticos de Casabó */
  const FERIA_Y = rawTerrainHeight(FERIA_X, FERIA_Z);
  addLmPad('landmark_plaza_feria', FERIA_X, FERIA_Z, 20, 20, (x, z) => rawTerrainHeight(x, z), 14, true);
  world.feriaPos = { x: FERIA_X, z: FERIA_Z };
  const SUP_Y = rawTerrainHeight(SUP_X, SUP_Z);
  addLmPad('landmark_super', SUP_X, SUP_Z, 8, 7, (x, z) => rawTerrainHeight(x, z), 10, true); /* Supermercado al oeste del Bulevar Norte */

  const PLAZA2_X = -118, PLAZA2_Z = 42;
  const PLAZA2_Y = rawTerrainHeight(PLAZA2_X, PLAZA2_Z);
  addLmPad('landmark_plaza_oeste', PLAZA2_X, PLAZA2_Z, 18, 18, (x, z) => rawTerrainHeight(x, z), 14, true);

  const LICEO_X = LICEO_X_NEW, LICEO_Z = LICEO_Z_NEW;
  const LICEO_Y = rawTerrainHeight(LICEO_X, LICEO_Z);
  addLmPad('landmark_liceo', LICEO_X, LICEO_Z, 18.5, 18.5, (x, z) => rawTerrainHeight(x, z), 14, false);

  const EST_X = -131, EST_Z = 82;
  const EST_Y = rawTerrainHeight(EST_X, EST_Z);
  addLmPad('landmark_estadio', EST_X, EST_Z, 11, 10, (x, z) => rawTerrainHeight(x, z), 12, true);

  const PIZZA_X = 24, PIZZA_Z = -34;
  const PIZZA_Y = rawTerrainHeight(PIZZA_X, PIZZA_Z);
  addLmPad('landmark_pizza', PIZZA_X, PIZZA_Z, 9, 9, (x, z) => rawTerrainHeight(x, z), 10, true);

  const ELECTRO_X = -26, ELECTRO_Z = 34;
  const ELECTRO_Y = rawTerrainHeight(ELECTRO_X, ELECTRO_Z);
  addLmPad('landmark_electro', ELECTRO_X, ELECTRO_Z, 10, 10, (x, z) => rawTerrainHeight(x, z), 10, true);

  /* Nueva Armería céntrica (exterior + interior caminable directo en Blender) */
  const ARM_Y = rawTerrainHeight(ARM_X, ARM_Z);
  addLmPad('landmark_armory', ARM_X, ARM_Z, 11.5, 10.5, (x, z) => rawTerrainHeight(x, z), 12, true);

  /* Rotonda Central */
  addLmPad('landmark_rotonda', ROTONDA_X, ROTONDA_Z, ROTONDA_R + 5, ROTONDA_R + 5, (x, z) => rawTerrainHeight(x, z), 14, false);

  /* Terrazas de complejos emblemáticos en Villa del Cerro (cuadrícula Este) */
  const VC_PLAZA_X = 288, VC_PLAZA_Z = -48 + VC_DZ;
  const VC_PLAZA_Y = rawTerrainHeight(VC_PLAZA_X, VC_PLAZA_Z);
  addLmPad('landmark_plaza_vc', VC_PLAZA_X, VC_PLAZA_Z, 18, 18, (x, z) => rawTerrainHeight(x, z), 12, false);

  const VC_CANCHA_X = 336, VC_CANCHA_Z = 96 + VC_DZ;
  const VC_CANCHA_Y = rawTerrainHeight(VC_CANCHA_X, VC_CANCHA_Z);
  addLmPad('landmark_cancha_vc', VC_CANCHA_X, VC_CANCHA_Z, 18, 18, (x, z) => rawTerrainHeight(x, z), 12, false);

  /* Terraza nivelada para la nueva Quinta Calle en U (casa + garage doble + entrada + patio/pileta/quincho) */
  const U_HOUSE_X = 508, U_HOUSE_Z = 144;
  const U_HOUSE_Y = rawTerrainHeight(U_HOUSE_X, U_HOUSE_Z);
  addLmPad('landmark_u_house', U_HOUSE_X, U_HOUSE_Z, 29, 14.5, (x, z) => rawTerrainHeight(x, z), 7, false);
  world.uHousePos = {
    x: U_HOUSE_X, z: U_HOUSE_Z, rotY: 0,
    doorX: U_HOUSE_X - 10.2, doorZ: U_HOUSE_Z - 5.42,
    saveiroX: U_HOUSE_X - 8.5, saveiroZ: U_HOUSE_Z - 10.8, saveiroA: 0
  };

  /* Terraza nivelada de Terminal del Cerro calibrada + playa diagonal + lote reservado del Banco BROU */
  addLmPad('landmark_term_cerro', 504, -228, 98, 62, TERM_CERRO_Y, 14, false);

  /* Terraza nivelada a la altura de la vereda de Av. Carlos María Ramírez para el Estacionamiento Vice City */
  const VICE_PARKING_Y = +(rawTerrainHeight(VICE_PARKING_CONFIG.x, -168) + 0.30).toFixed(3);
  addLmPad(
    VICE_PARKING_CONFIG.id,
    VICE_PARKING_CONFIG.x,
    VICE_PARKING_CONFIG.z,
    VICE_PARKING_CONFIG.halfW + 6,
    VICE_PARKING_CONFIG.halfD + 6,
    VICE_PARKING_Y - 0.20,
    14,
    false
  );

  /* Plazoleta circular nivelada de Parque Carlos Vaz Ferreira (meseta circular suave en la ladera) */
  _vazPlazaY = +(rawTerrainHeight(VAZ_PLAZA_X, VAZ_PLAZA_Z)).toFixed(3);
  const _vazPlazaPad = addPad(VAZ_PLAZA_X, VAZ_PLAZA_Z, VAZ_PLAZA_R, VAZ_PLAZA_R, _vazPlazaY, 12, false);
  if (_vazPlazaPad) _vazPlazaPad.circular = true;

  /* Guardar snapshot de pads base y anexar pads de bases de cemento editables */
  _baseTerrainPads = _terrainPads.slice();
  syncConcreteBasePads();

  /* Ampliar límite exterior para poder recorrer Villa del Cerro sin paredes invisibles */
  GameState.G.lim = Math.max(GameState.G.lim || 195, WORLD_BOUNDS.maxX, WORLD_BOUNDS.maxZ);

  /* ===== 2. CONSTRUIR TERRENO 3D Y RED VIAL SINUOSA + FAROLES MONTEVIDEO + BASES DE CEMENTO ===== */
  initStreetlightsSystem({ getTerrainHeight, onSlab, registerEditableObject });
  const sampledRoutes = buildCurvedRoadsAndTerrain(as, gr, swCurb, swTile);
  buildLosDiablosGravelPath(gravel);
  buildOffroadCircuitVisuals(gravel, true);
  LM.push({ n: 'Circuito Off-Road', x: OFFROAD_BOOTH_SPOT.x, z: OFFROAD_BOOTH_SPOT.z });
  rebuildStreetLampMeshes(sampledRoutes.streetLampSites || [], _objModMap, _objDelSet);
  rebuildConcreteBases();

  /* ===== 3. CONSTRUCTORES DE CASAS Y EDIFICIOS (MISMOS MODELOS, ANCLADOS AL RELIEVE) ===== */
  const hc = [0xe8d9b5, 0xd9a88f, 0x9fc3d1, 0xb7d4a0, 0xe4c1d6, 0xf0e68c, 0xc9b6e4, 0xf4a261, 0xe9edc9];
  const rc = [0xa5482f, 0x6b6b70, 0x8a3b2b];
  let DEC = 0;

  /* Cimiento / muro de contención bajo edificios en pendiente para que nunca floten */
  const foundation = (x, z, w, d, topY, depth = 4.5, col = 0x7a766d) => {
    if (_inLandmarkGroup) {
      const m = new THREE.Mesh(UNIT_BOX_GROUND, M(col));
      m.position.set(x, topY - depth, z);
      m.scale.set(w, depth + 0.2, d);
      m.receiveShadow = true;
      _curRoot.add(m);
      return null;
    }
    const item = { x, y: topY - depth, z, sx: w, sy: depth + 0.2, sz: d, c: col };
    sl.push(item);
    return item;
  };

  const win = (x, y, z, ax) => {
    const sx = ax ? 0.15 : 1.6, sy = 1.4, sz = ax ? 1.6 : 0.15;
    if (_inLandmarkGroup) {
      const m = new THREE.Mesh(UNIT_BOX_GROUND, DEC ? M(0x15130f) : winMat);
      m.position.set(x, y, z);
      m.scale.set(sx, sy, sz);
      _curRoot.add(m);
      return;
    }
    (DEC && wRand() < 0.55 ? dw : wn).push({
      x, y, z, sx, sy, sz, c: DEC ? 0x15130f : 0x33445a
    });
  };

  /* Registro de árboles low-poly GLB agrupados por modelo para InstancedMesh + balanceo de viento GPU */
  const treePlacements = {};
  for (const def of TREE_DEFS) treePlacements[def.id] = [];
  const _pendingCustomTrees = [];
  let _treeSeq = 0;

  const _pickTreeColorHex = (def, opts) => {
    if (opts && opts.colorHex) return opts.colorHex;
    if (opts && opts.paletteKey && Array.isArray(def[opts.paletteKey]) && def[opts.paletteKey].length) {
      return wPick(def[opts.paletteKey]);
    }
    return wPick(def.palette);
  };

  const placeTree = (modelId, x, z, opts = null) => {
    const def = resolveTreeDef(modelId);
    const isCustom = !!(opts && opts.isCustom);
    const origRotY = (opts && Number.isFinite(+opts.rotY)) ? +opts.rotY : wRnd(0, Math.PI * 2);
    const baseScale = (opts && Number.isFinite(+opts.scale))
      ? +opts.scale
      : wRnd(def.scaleRange[0], def.scaleRange[1]);
    const colorHex = _pickTreeColorHex(def, opts);
    const colorInt = parseInt(colorHex.slice(1), 16);
    const forcedY = (opts && opts.forcedY != null) ? +opts.forcedY : null;

    if (_inLandmarkGroup) {
      const ty = forcedY != null ? forcedY : getTerrainHeight(x, z);
      const grp = new THREE.Group();
      grp.position.set(x, ty, z);
      grp.rotation.y = origRotY;
      grp.scale.setScalar(baseScale);
      _curRoot.add(grp);
      _pendingCustomTrees.push({ holder: grp, modelId: def.id, colorHex });
      if (def.colliderRadius > 0) {
        const crR = def.colliderRadius * baseScale;
        colliders.push([x - crR, z - crR, x + crR, z + crR, ty + (def.height || 8) * baseScale]);
      }
      return;
    }

    const id = (opts && opts.id) || ('tree_' + (_treeSeq++));
    const isDel = !isCustom && _objDelSet.has(id);
    const mod = !isCustom ? _objModMap[id] : null;
    const halfW = def.width * 0.5;
    const halfD = def.depth * 0.5;
    const rad = Math.max(halfW, halfD) * 0.85;

    if (isDel && !_editorMode) {
      registerEditableObject({
        id, kind: 'tree', subType: def.id, label: def.name,
        origX: x, origZ: z, origDy: 0, origRotY, origScale: baseScale,
        x, z, dy: 0, rotY: origRotY, scale: baseScale, colorHex,
        radius: rad, halfW, halfD, height: def.height,
        deleted: true, isCustom, isModified: false,
        applyTransform: () => {}
      });
      return;
    }

    const fx = (mod && Number.isFinite(+mod.x)) ? +mod.x : x;
    const fz = (mod && Number.isFinite(+mod.z)) ? +mod.z : z;
    const fdy = (mod && Number.isFinite(+mod.dy)) ? +mod.dy : ((opts && +opts.dy) || 0);
    const frot = (mod && Number.isFinite(+mod.rotY)) ? +mod.rotY : origRotY;
    const fsc = (mod && Number.isFinite(+mod.scale)) ? +mod.scale : baseScale;
    const ty = (forcedY != null && !mod ? forcedY : getTerrainHeight(fx, fz)) + fdy;

    if (!isDel && def.colliderRadius > 0) {
      const colR = def.colliderRadius * fsc;
      colliders.push([fx - colR, fz - colR, fx + colR, fz + colR, ty + (def.height || 8) * fsc]);
    }
    /* Huella 2D para mapa HD (isGlb evita dibujar esferas primitivas viejas) */
    if (!isDel) {
      cr.push({
        x: fx, y: ty, z: fz,
        sx: def.width * 0.45 * fsc, sy: def.height * fsc, sz: def.depth * 0.45 * fsc,
        c: colorInt, isGlb: true
      });
    }

    const placement = {
      id, x: fx, y: ty, z: fz, rotY: frot, scale: isDel ? 0 : fsc,
      colorHex, _instRefs: []
    };
    treePlacements[def.id].push(placement);

    const rec = registerEditableObject({
      id, kind: 'tree', subType: def.id, label: def.name,
      origX: x, origZ: z, origDy: 0, origRotY, origScale: baseScale,
      x: fx, z: fz, dy: fdy, rotY: frot, scale: fsc, colorHex,
      radius: rad, halfW, halfD, height: def.height,
      deleted: isDel, isCustom, isModified: !!mod,
      placement,
      applyTransform(nx, nz, ndy, nrot, nscale, ndel) {
        rec.x = nx; rec.z = nz; rec.dy = ndy || 0; rec.rotY = nrot || 0; rec.scale = nscale || baseScale; rec.deleted = !!ndel;
        const gy = getTerrainHeight(nx, nz) + rec.dy;
        const sc = rec.deleted ? 0 : rec.scale;
        placement.x = nx; placement.y = gy; placement.z = nz;
        placement.rotY = rec.rotY; placement.scale = sc;
        const dm = SCRATCH.dummy;
        const refs = placement._instRefs;
        if (refs && refs.length) {
          dm.position.set(nx, gy, nz);
          dm.rotation.set(0, rec.rotY, 0);
          dm.scale.set(sc, sc, sc);
          dm.updateMatrix();
          for (let ri = 0; ri < refs.length; ri++) {
            const r = refs[ri];
            r.mesh.setMatrixAt(r.index, dm.matrix);
            r.mesh.instanceMatrix.needsUpdate = true;
            expandChunkBounds(r.chunkKey, nx, gy + def.height * 0.5, nz, Math.max(def.width, def.height) + 4);
          }
        }
      }
    });
    return rec;
  };

  const tree = (x, z, forcedY = null, zone = 'street') => {
    const modelId = pickWeightedTreeId(zone, wRand);
    let paletteKey = null;
    if (modelId === 'arbol_barrio_b' && wRand() < 0.14) paletteKey = 'autumnPalette';
    else if (modelId === 'jacaranda') {
      const r = wRand();
      if (r < 0.22) paletteKey = 'pinkPalette';
      else if (r < 0.36) paletteKey = 'greenPalette';
    }
    return placeTree(modelId, x, z, { forcedY, paletteKey, zone });
  };

  /* Helper genérico que envuelve cualquier landmark/kiosco/parada en un grupo 3D movible a 60 FPS */
  const buildMovableLandmark = (id, labelName, baseX, baseZ, baseY, radius, buildFn, opts = {}) => {
    const kind = opts.kind || 'landmark';
    const isDel = _objDelSet.has(id);
    const mod = _objModMap[id];
    const tx = (mod && Number.isFinite(+mod.x)) ? +mod.x : baseX;
    const tz = (mod && Number.isFinite(+mod.z)) ? +mod.z : baseZ;
    const dy = (mod && Number.isFinite(+mod.dy)) ? +mod.dy : 0;
    const defaultRotY = Number.isFinite(+opts.defaultRotY) ? +opts.defaultRotY : 0;
    const rotY = (mod && Number.isFinite(+mod.rotY)) ? +mod.rotY : defaultRotY;
    const scale = (mod && Number.isFinite(+mod.scale)) ? +mod.scale : 1;

    if (isDel && !_editorMode) {
      registerEditableObject({
        id, kind, subType: opts.subType || id, label: labelName,
        origX: baseX, origZ: baseZ, origDy: 0, origRotY: defaultRotY, origScale: 1,
        x: tx, z: tz, dy, rotY, scale,
        radius, halfW: opts.halfW || radius, halfD: opts.halfD || radius, height: opts.height || 8,
        deleted: true, isCustom: !!opts.isCustom, isModified: !!mod,
        group: null, applyTransform: () => {}
      });
      return null;
    }

    const outer = new THREE.Group();
    outer.name = id;
    outer.userData.editableId = id;
    const inner = new THREE.Group();
    inner.position.set(-baseX, -baseY, -baseZ);
    outer.add(inner);

    const movedXZ = Math.hypot(tx - baseX, tz - baseZ) > 0.05;
    const targetY = (!movedXZ ? baseY : getTerrainHeight(tx, tz)) + dy;
    outer.position.set(tx, targetY, tz);
    outer.rotation.y = rotY;
    outer.scale.setScalar(scale);
    outer.visible = !isDel;
    const parentGrp = opts.parentGroup || WORLD_ROOT;
    parentGrp.add(outer);
    worldRefs.editableObjectGroups.set(id, outer);

    const prevRoot = _curRoot;
    const prevBatch = _batching;
    const prevInLm = _inLandmarkGroup;
    const prevChildLen = WORLD_ROOT.children.length;
    const colStart = colliders.length;
    const shopStart = shops.length;
    const doorStart = DOORS.length;
    const gtStart = GT.length;
    const lmStart = LM.length;
    const radStart = world.radQueue.length;
    const hrStart = hr.length;
    const plStart = pl.length;
    const lpStart = lp.length;
    const lpSrcStart = _landmarkPointSources.length;

    _curRoot = inner;
    _batching = false;
    _inLandmarkGroup = true;
    try {
      buildFn();
    } finally {
      _curRoot = prevRoot;
      _batching = prevBatch;
      _inLandmarkGroup = prevInLm;
    }

    const landmarkPtSources = _landmarkPointSources.slice(lpSrcStart);

    /* Reparentar cualquier mesh que el constructor haya agregado directo a WORLD_ROOT (dejando luces fuera para evitar recompilación de shaders al hacer culling) */
    const detachedLights = [];
    if (WORLD_ROOT.children.length > prevChildLen) {
      const addedChildren = WORLD_ROOT.children.slice(prevChildLen);
      for (let i = 0; i < addedChildren.length; i++) {
        const ch = addedChildren[i];
        if (ch === outer) continue;
        if (ch.isLight) {
          detachedLights.push({ light: ch, origX: ch.position.x, origY: ch.position.y, origZ: ch.position.z });
          continue;
        }
        inner.add(ch);
      }
    }
    /* Convertir techos cónicos y faroles emitidos dentro del landmark en meshes locales del grupo */
    while (hr.length > hrStart) {
      const o = hr.pop();
      const m = new THREE.Mesh(UNIT_CONE, M(o.c));
      m.position.set(o.x, o.y, o.z);
      m.scale.set(o.sx || 1, o.sy || 1, o.sz || 1);
      m.castShadow = true;
      inner.add(m);
    }
    while (pl.length > plStart) {
      const o = pl.pop();
      const m = new THREE.Mesh(UNIT_CYL_6, M(o.c));
      m.position.set(o.x, o.y, o.z);
      m.scale.set(o.sx || 1, o.sy || 1, o.sz || 1);
      inner.add(m);
    }
    while (lp.length > lpStart) {
      const o = lp.pop();
      const m = new THREE.Mesh(UNIT_SPH, lampMat);
      m.position.set(o.x, o.y, o.z);
      m.scale.set(o.sx || 1, o.sy || 1, o.sz || 1);
      inner.add(m);
    }

    /* Agrupar meshes estáticos repetitivos del landmark en InstancedMeshes para reducir draw calls */
    batchStaticLandmarkMeshes(inner);

    /* Etiquetar todos los sub-meshes con editableId para raycast directo en el visor y registrar shadow casters */
    const castMeshes = [];
    outer.traverse(ch => {
      if (ch.isMesh) {
        ch.userData.editableId = id;
        if (ch.castShadow) castMeshes.push(ch);
      }
    });
    outer.userData.isSpatialChunk = !isDel;
    outer.userData._detachedLights = detachedLights;
    outer.userData._virtualLights = landmarkPtSources;

    const cullEntry = {
      id, outer, baseRadius: radius, deleted: isDel, castMeshes,
      minX: 0, minY: 0, minZ: 0, maxX: 0, maxY: 0, maxZ: 0,
      cx: tx, cy: targetY + 4, cz: tz, r: radius * scale + 6,
      lastVis: null, lastCast: null
    };
    outer.userData._cullEntry = cullEntry;
    computeLandmarkCullBounds(cullEntry);
    _landmarkCullList.push(cullEntry);

    const xfPt = (px, pz) => {
      const lx = (px - baseX) * scale;
      const lz = (pz - baseZ) * scale;
      const cos = Math.cos(rotY), sin = Math.sin(rotY);
      return [tx + lx * cos + lz * sin, tz - lx * sin + lz * cos];
    };

    if (isDel) {
      colliders.length = colStart;
      shops.length = shopStart;
      DOORS.length = doorStart;
      GT.length = gtStart;
      world.radQueue.length = radStart;
      for (let i = 0; i < detachedLights.length; i++) detachedLights[i].light.intensity = 0;
      for (let i = 0; i < landmarkPtSources.length; i++) landmarkPtSources[i].deleted = true;
    } else if (mod || Math.abs(rotY) > 1e-4) {
      const dYWorld = targetY - baseY;
      for (let i = 0; i < detachedLights.length; i++) {
        const dl = detachedLights[i];
        const p = xfPt(dl.origX, dl.origZ);
        dl.light.position.set(p[0], targetY + (dl.origY - baseY) * scale, p[1]);
      }
      for (let i = 0; i < landmarkPtSources.length; i++) {
        const vs = landmarkPtSources[i];
        const p = xfPt(vs.origX, vs.origZ);
        vs.x = p[0];
        vs.y = targetY + (vs.origY - baseY) * scale;
        vs.z = p[1];
      }
      for (let i = colStart; i < colliders.length; i++) {
        const c = colliders[i];
        const p1 = xfPt(c[0], c[1]), p2 = xfPt(c[2], c[1]), p3 = xfPt(c[2], c[3]), p4 = xfPt(c[0], c[3]);
        c[0] = Math.min(p1[0], p2[0], p3[0], p4[0]);
        c[1] = Math.min(p1[1], p2[1], p3[1], p4[1]);
        c[2] = Math.max(p1[0], p2[0], p3[0], p4[0]);
        c[3] = Math.max(p1[1], p2[1], p3[1], p4[1]);
        if (c.length >= 5) c[4] = targetY + (c[4] - baseY) * scale;
      }
      for (let i = shopStart; i < shops.length; i++) {
        const sh = shops[i];
        const p = xfPt(sh.x, sh.z);
        sh.x = p[0]; sh.z = p[1];
        if (sh.cam) { const cp = xfPt(sh.cam[0], sh.cam[2]); sh.cam = [cp[0], sh.cam[1] + dYWorld, cp[1]]; }
        if (sh.look) { const lp_ = xfPt(sh.look[0], sh.look[2]); sh.look = [lp_[0], sh.look[1] + dYWorld, lp_[1]]; }
      }
      for (let i = doorStart; i < DOORS.length; i++) {
        const dr = DOORS[i];
        const p = xfPt(dr.x, dr.z);
        dr.x = p[0]; dr.z = p[1];
        if (dr.outX != null) { const op = xfPt(dr.outX, dr.outZ); dr.outX = op[0]; dr.outZ = op[1]; }
        if (dr.outA != null) dr.outA += rotY;
      }
      for (let i = gtStart; i < GT.length; i++) {
        const g = GT[i];
        const p = xfPt(g.x, g.z);
        g.x = p[0]; g.z = p[1];
      }
      for (let i = lmStart; i < LM.length; i++) {
        const l = LM[i];
        const p = xfPt(l.x, l.z);
        l.x = p[0]; l.z = p[1];
      }
      for (let i = radStart; i < world.radQueue.length; i++) {
        const r = world.radQueue[i];
        const p = xfPt(r.x, r.z);
        r.x = p[0]; r.z = p[1]; r.y += dYWorld;
      }
      if (opts.onTransformPos) opts.onTransformPos(xfPt, rotY, dYWorld);
    }

    const rec = registerEditableObject({
      id, kind, subType: opts.subType || id, label: labelName,
      origX: baseX, origZ: baseZ, origDy: 0, origRotY: defaultRotY, origScale: 1,
      x: tx, z: tz, dy, rotY, scale,
      radius, halfW: opts.halfW || radius, halfD: opts.halfD || radius, height: opts.height || 9,
      deleted: isDel, isCustom: !!opts.isCustom, isModified: !!mod,
      group: outer,
      applyTransform(nx, nz, ndy, nrot, nscale, ndel) {
        rec.x = nx; rec.z = nz; rec.dy = ndy || 0; rec.rotY = nrot || 0; rec.scale = nscale || 1; rec.deleted = !!ndel;
        const mv = Math.hypot(nx - baseX, nz - baseZ) > 0.05;
        const gy = !mv ? baseY : getTerrainHeight(nx, nz);
        outer.position.set(nx, gy + rec.dy, nz);
        outer.rotation.y = rec.rotY;
        outer.scale.setScalar(rec.scale);
        outer.visible = !rec.deleted;
        outer.userData.isSpatialChunk = !rec.deleted;
        cullEntry.deleted = rec.deleted;
        if (detachedLights.length || landmarkPtSources.length) {
          const cos = Math.cos(rec.rotY), sin = Math.sin(rec.rotY);
          const curY = gy + rec.dy;
          for (let i = 0; i < detachedLights.length; i++) {
            const dl = detachedLights[i];
            const lx = (dl.origX - baseX) * rec.scale;
            const lz = (dl.origZ - baseZ) * rec.scale;
            dl.light.position.set(nx + lx * cos + lz * sin, curY + (dl.origY - baseY) * rec.scale, nz - lx * sin + lz * cos);
            if (rec.deleted) dl.light.intensity = 0;
          }
          for (let i = 0; i < landmarkPtSources.length; i++) {
            const vs = landmarkPtSources[i];
            const lx = (vs.origX - baseX) * rec.scale;
            const lz = (vs.origZ - baseZ) * rec.scale;
            vs.x = nx + lx * cos + lz * sin;
            vs.y = curY + (vs.origY - baseY) * rec.scale;
            vs.z = nz - lx * sin + lz * cos;
            vs.deleted = rec.deleted;
          }
        }
        computeLandmarkCullBounds(cullEntry);
      }
    });
    return rec;
  };

  /* Registro de casas GLB agrupadas por modelo para InstancedMesh (CERO LAG) */
  const housePlacements = {};
  for (const def of HOUSE_DEFS) housePlacements[def.id] = [];
  const doorMats = [];
  const houseRotY = (ax, sg) => {
    if (ax) return sg > 0 ? Math.PI / 2 : -Math.PI / 2;
    return sg > 0 ? 0 : Math.PI;
  };

  let _vcBlockFootprints = null;
  let _houseSeq = 0;

  const placeHouse = (modelId, hx, hz, ax, sg, forcedColorHex = null, customOpts = null) => {
    const def = HOUSE_BY_ID[modelId] || HOUSE_DEFS[0];
    const id = customOpts?.id || ('house_' + (_houseSeq++));
    const isDel = !customOpts && _objDelSet.has(id);
    const mod = !customOpts ? _objModMap[id] : null;
    const origRotY = customOpts?.rotY != null ? customOpts.rotY : houseRotY(ax, sg);
    const colorHex = forcedColorHex || customOpts?.colorHex || wPick(def.palette);
    const colorInt = parseInt(colorHex.slice(1), 16);

    if (isDel && !_editorMode) {
      registerEditableObject({
        id, kind: 'house', subType: def.id, label: def.name,
        origX: hx, origZ: hz, origDy: 0, origRotY, origScale: 1,
        x: hx, z: hz, dy: 0, rotY: origRotY, scale: 1,
        radius: Math.hypot(def.width, def.depth) * 0.5,
        halfW: def.width * 0.5, halfD: def.depth * 0.5, height: def.height,
        deleted: true, isCustom: false, isModified: false,
        applyTransform: () => {}
      });
      return;
    }

    const fx = (mod && Number.isFinite(+mod.x)) ? +mod.x : hx;
    const fz = (mod && Number.isFinite(+mod.z)) ? +mod.z : hz;
    const fdy = (mod && Number.isFinite(+mod.dy)) ? +mod.dy : (customOpts?.dy || 0);
    const frot = (mod && Number.isFinite(+mod.rotY)) ? +mod.rotY : origRotY;
    const fsc = (mod && Number.isFinite(+mod.scale)) ? +mod.scale : (customOpts?.scale || 1);
    const by = getTerrainHeight(fx, fz) + fdy;

    const worldW = (ax ? def.depth : def.width) * fsc;
    const worldD = (ax ? def.width : def.depth) * fsc;
    const colHW = (ax ? def.colliderHalfD : def.colliderHalfW) * fsc;
    const colHD = (ax ? def.colliderHalfW : def.colliderHalfD) * fsc;

    const slItem = foundation(fx, fz, isDel ? 0 : (worldW + 0.4), isDel ? 0 : (worldD + 0.4), by - 0.02, 8.5, 0x8a867e);
    if (slItem) {
      slItem.ry = frot;
      if (isDel) slItem.sy = 0;
    }
    if (_vcBlockFootprints && !isDel && !mod) {
      _vcBlockFootprints.push({
        x: fx, z: fz,
        hw: worldW * 0.5 + 0.45,
        hd: worldD * 0.5 + 0.45,
        capY: by + 0.17
      });
    }
    if (!isDel) colliders.push([fx - colHW, fz - colHD, fx + colHW, fz + colHD, by + (def.height || 6) * fsc]);

    /* Huella 2D para minimapa y mapa HD (isGlb omite cajita 3D vieja y graffitis) */
    if (!isDel) hb.push({ x: fx, y: by + 0.2, z: fz, sx: worldW, sy: def.height * fsc, sz: worldD, ax, sg, c: colorInt, isGlb: true });
    const placement = {
      id, x: fx, y: by + 0.2, z: fz, rotY: frot, scale: isDel ? 0 : fsc,
      colorHex, _instRefs: [], _slItem: slItem, _matItem: null
    };
    housePlacements[def.id].push(placement);

    /* Puerta accesible con E para casa_04 (room 8) y casa_08 (room 9) */
    if (def.hasInterior && def.interior) {
      const cosR = Math.cos(frot);
      const sinR = Math.sin(frot);
      const lx = def.doorLocal.x * fsc;
      const lzTrig = (Math.max(def.doorLocal.z, def.colliderHalfD) + 1.1) * fsc;
      const trigX = fx + lx * cosR + lzTrig * sinR;
      const trigZ = fz - lx * sinR + lzTrig * cosR;
      if (!isDel) {
        DOORS.push({
          x: trigX,
          z: trigZ,
          i: def.interior.roomId,
          n: def.interior.label,
          shortLabel: def.interior.shortLabel,
          modelId: def.id,
          houseX: fx,
          houseZ: fz,
          p: 0,
          outX: trigX,
          outZ: trigZ,
          outA: frot
        });
      }

      const lzMat = (Math.max(def.doorLocal.z, def.colliderHalfD) + 0.52) * fsc;
      const matX = fx + lx * cosR + lzMat * sinR;
      const matZ = fz - lx * sinR + lzMat * cosR;
      const matY = Math.max(by + 0.21, getTerrainHeight(matX, matZ) + 0.06);
      const matItem = {
        x: matX, y: matY, z: matZ,
        ry: frot, sx: isDel ? 0 : 1.55 * fsc, sy: isDel ? 0 : 0.06, sz: isDel ? 0 : 0.85 * fsc,
        c: def.id === 'casa_08' ? 0xd9a84c : 0xc97b42
      };
      doorMats.push(matItem);
      placement._matItem = matItem;
    }

    const rec = registerEditableObject({
      id, kind: 'house', subType: def.id, label: def.name,
      origX: hx, origZ: hz, origDy: 0, origRotY, origScale: 1,
      x: fx, z: fz, dy: fdy, rotY: frot, scale: fsc, colorHex,
      radius: Math.hypot(def.width, def.depth) * 0.5,
      halfW: def.width * 0.5, halfD: def.depth * 0.5, height: def.height,
      deleted: isDel, isCustom: !!customOpts, isModified: !!mod,
      applyTransform(nx, nz, ndy, nrot, nscale, ndel) {
        rec.x = nx; rec.z = nz; rec.dy = ndy || 0; rec.rotY = nrot || 0; rec.scale = nscale || 1; rec.deleted = !!ndel;
        const gy = getTerrainHeight(nx, nz) + rec.dy;
        const sc = rec.deleted ? 0 : rec.scale;
        placement.x = nx; placement.y = gy + 0.2; placement.z = nz; placement.rotY = rec.rotY; placement.scale = sc;
        const dm = SCRATCH.dummy;
        dm.position.set(nx, gy + 0.2, nz);
        dm.rotation.set(0, rec.rotY, 0);
        dm.scale.set(sc, sc, sc);
        dm.updateMatrix();
        for (let ri = 0; ri < placement._instRefs.length; ri++) {
          const ref = placement._instRefs[ri];
          ref.mesh.setMatrixAt(ref.index, dm.matrix);
          ref.mesh.instanceMatrix.needsUpdate = true;
          expandChunkBounds(ref.chunkKey, nx, gy + 2, nz, 18);
        }
        if (placement._slItem && placement._slItem._instRef) {
          const sr = placement._slItem._instRef;
          dm.position.set(nx, gy - 8.52, nz);
          dm.rotation.set(0, rec.rotY, 0);
          dm.scale.set(sc ? (def.width * sc + 0.4) : 0, sc ? 8.7 : 0, sc ? (def.depth * sc + 0.4) : 0);
          dm.updateMatrix();
          sr.mesh.setMatrixAt(sr.index, dm.matrix);
          sr.mesh.instanceMatrix.needsUpdate = true;
          expandChunkBounds(sr.chunkKey, nx, gy, nz, 18);
        }
        if (placement._matItem && placement._matItem._instRef && def.hasInterior) {
          const mr = placement._matItem._instRef;
          const cosR = Math.cos(rec.rotY), sinR = Math.sin(rec.rotY);
          const lx = def.doorLocal.x * rec.scale;
          const lzMat = (Math.max(def.doorLocal.z, def.colliderHalfD) + 0.52) * rec.scale;
          const mx = nx + lx * cosR + lzMat * sinR;
          const mz = nz - lx * sinR + lzMat * cosR;
          dm.position.set(mx, Math.max(gy + 0.21, getTerrainHeight(mx, mz) + 0.06), mz);
          dm.rotation.set(0, rec.rotY, 0);
          dm.scale.set(sc ? 1.55 * sc : 0, sc ? 0.06 : 0, sc ? 0.85 * sc : 0);
          dm.updateMatrix();
          mr.mesh.setMatrixAt(mr.index, dm.matrix);
          mr.mesh.instanceMatrix.needsUpdate = true;
          expandChunkBounds(mr.chunkKey, mx, gy, mz, 8);
        }
      }
    });
    return rec;
  };

  const pizza = (x, z, by) => {
    foundation(x, z - 1.5, 15.5, 16.0, by, 3.8, 0x9b9890);
    B(14.5, 0.12, 6.2, 0xd8cfc0, x, by + 0.2, z - 7.4, false, false);
    B(10, 5, 9, 0xc0392b, x, by + 0.2, z, true);
    B(10.6, 0.4, 9.6, 0x7a1f16, x, by + 5.2, z, false);
    B(10, 0.25, 2.6, 0xf1c40f, x, by + 3.3, z - 5.7, false);
    /* Chimenea de horno a leña */
    B(1.4, 2.6, 1.4, 0x8d4b32, x + 3.2, by + 5.4, z + 2.2, false);
    B(1.7, 0.25, 1.7, 0x4e342e, x + 3.2, by + 8.0, z + 2.2, false);
    /* Mesas exteriores con sombrillas */
    for (const ox of [-4.6, 4.6]) {
      cyl(0.85, 0.85, 0xffffff, x + ox, by + 0.25, z - 7.8, true, 10);
      cyl(0.08, 2.5, 0x5d4037, x + ox, by + 0.9, z - 7.8, false, 6);
      cyl(1.6, 0.25, 0xe53935, x + ox, by + 3.1, z - 7.8, false, 10);
    }
    for (const o of [-2.8, 2.8]) win(x + o, by + 1.7, z - 4.55, 0);
    cyl(1.4, 0.3, 0xffb74d, x, by + 5.6, z, false);
    LM.push({ n: 'Pizzería Lele', x, z });
    shops.push({ x, z: z - 7, t: 'lele' });
  };

  let _kioskSeq = 0;
  const kioskRaw = (x, z, by) => {
    foundation(x + 0.4, z, 8.2, 8.2, by, 3.5, 0x989a9c);
    if (_vcBlockFootprints) {
      _vcBlockFootprints.push({
        x: x + 0.4, z,
        hw: 4.3,
        hd: 4.3,
        capY: by + 0.17
      });
    }
    const wallCol = wPick([0xff7043, 0x26a69a, 0x42a5f5, 0xffca28]);
    B(6.8, 0.18, 7.2, 0xb0bec5, x + 0.3, by + 0.2, z, false);
    B(6, 3.6, 6.4, wallCol, x, by + 0.2, z, true);
    B(6.4, 0.38, 6.8, 0x263238, x, by + 3.75, z, false);
    B(0.18, 1.5, 4.6, 0x263238, x + 3.02, by + 1.35, z, false);
    B(0.12, 1.25, 4.2, 0xffe082, x + 3.06, by + 1.45, z, false);
    for (let s = -2; s <= 2; s++) {
      B(2.1, 0.22, 1.15, (s & 1) ? 0xffffff : 0xe53935, x + 4.0, by + 2.85, z + s * 1.15, false);
    }
    B(1.0, 1.15, 5.0, 0x5d4037, x + 3.85, by + 0.2, z, true);
    B(1.08, 0.14, 5.1, 0xd7ccc8, x + 3.85, by + 1.32, z, false);
    B(0.95, 2.0, 1.0, 0x1e88e5, x + 3.45, by + 0.2, z - 2.95, true);
    B(0.1, 1.45, 0.78, 0xb3e5fc, x + 3.94, by + 0.55, z - 2.95, false);
    const k = _personFn(0xffffff, 0x37474f, 0xf1c27d, _curRoot);
    const a = new THREE.Group();
    const ar = new THREE.Mesh(UNIT_BOX, M(0xffffff));
    ar.scale.set(0.15, 0.6, 0.15);
    a.position.set(0.38, 1.5, 0);
    ar.position.y = -0.3;
    a.add(ar);
    k.add(a);
    k.arm = a;
    k.position.set(x + 3.1, by + 0.2, z);
    k.rotation.y = Math.PI / 2;
    k.visible = false;
    k.scale.setScalar(0.01);
    shops.push({
      x: x + 5.1, z, t: 'kiosk', npc: k, items: ['alf', 'mate', 'gas', 'bot', 'bate', 'chal'],
      cam: [x + 9.2, by + 1.9, z + 3.4], look: [x + 3.0, by + 1.5 * PERSON_SCALE, z],
      hi: ['¡Buenas, vecino! Bienvenido al kiosco. ¿Qué te sirvo hoy?', '¡Epa, pasá! Tengo de todo, mirá lo que hay.']
    });
  };
  const kiosk = (x, z, customOpts = null) => {
    const id = customOpts?.id || ('kiosk_' + (_kioskSeq++));
    const by = getTerrainHeight(x, z);
    return buildMovableLandmark(id, 'Kiosco', x, z, by, 5.2, () => kioskRaw(x, z, by), {
      kind: 'kiosk', subType: 'kiosk', halfW: 4.5, halfD: 4.5, height: 4.2,
      isCustom: !!customOpts, parentGroup: customOpts?.parentGroup
    });
  };

  const plaza = (cx, cz, n, by, bounds = null) => {
    const fCx = bounds ? (bounds.x0 + bounds.x1) * 0.5 : cx;
    const fCz = bounds ? (bounds.z0 + bounds.z1) * 0.5 : cz;
    const fW = bounds ? (bounds.x1 - bounds.x0 + 0.08) : 36;
    const fD = bounds ? (bounds.z1 - bounds.z0 + 0.08) : 36;
    const gW = bounds ? Math.min(32, fW - 2.0) : 32;
    const gD = bounds ? Math.min(32, fD - 2.0) : 32;
    foundation(fCx, fCz, fW, fD, by, 3.6, 0xa9a8a2);
    B(gW, 0.12, gD, 0x4f9a45, fCx, by + 0.2, fCz, false);
    B(gW, 0.14, 3.4, 0xcfc7b0, fCx, by + 0.2, cz, false);
    B(3.4, 0.14, gD, 0xcfc7b0, cx, by + 0.2, fCz, false);
    /* Plazoleta central circular + fuente de dos niveles + canteros */
    cyl(5.8, 0.16, 0xd8d1c2, cx, by + 0.2, cz, false, 20);
    cyl(3.0, 0.8, 0xbbbbbb, cx, by + 0.25, cz, true, 16);
    cyl(2.55, 0.9, 0x4aa3df, cx, by + 0.25, cz, false, 16);
    cyl(0.5, 3.1, 0xaaaaaa, cx, by + 0.25, cz, false, 10);
    cyl(1.3, 0.2, 0xcccccc, cx, by + 2.2, cz, false, 12);
    for (const [a, b] of [[8, 5], [-8, 5], [8, -5], [-8, -5]]) {
      B(3, 0.5, 0.8, 0x8d6e63, cx + a, by + 0.4, cz + b, true);
      B(3, 0.45, 0.18, 0x6d4c41, cx + a, by + 0.85, cz + b + (b > 0 ? 0.35 : -0.35), false);
    }
    /* Canteros florales y 4 faroles cálidos de plaza */
    for (const [fx, fz] of [[11.5, 11.5], [-11.5, 11.5], [11.5, -11.5], [-11.5, -11.5]]) {
      B(2.4, 0.32, 2.4, 0x8d6e63, cx + fx, by + 0.22, cz + fz, false, false);
      B(1.9, 0.38, 1.9, pick([0xe53935, 0xffca28, 0xab47bc]), cx + fx, by + 0.32, cz + fz, false, false);
      pl.push({ x: cx + fx * 0.68, y: by + 0.2, z: cz + fz * 0.68, sx: 0.2, sy: 4.4, sz: 0.2, c: 0x37474f });
      lp.push({ x: cx + fx * 0.68, y: by + 4.75, z: cz + fz * 0.68, sx: 0.4, sy: 0.4, sz: 0.4, c: 0xfff3c0 });
    }
    for (let i = 0; i < 8; i++) {
      const tx = cx + rnd(-14, 14), tz = cz + rnd(-14, 14);
      if (Math.hypot(tx - cx, tz - cz) > 6.5) tree(tx, tz, by + 0.2, 'plaza');
    }
    LM.push({ n, x: cx, z: cz });
    sp.push([cx, cz, 0x4f9a45]);
  };

  const electro = (x, z, by) => {
    foundation(x, z + 1.5, 16, 16, by, 3.8, 0x9b9890);
    B(12, 5.5, 8, 0x2b3a55, x, by + 0.2, z, true);
    B(12.6, 0.5, 8.6, 0x10151f, x, by + 5.7, z, false);
    B(12.7, 0.16, 0.16, 0x00e5ff, x, by + 5.75, z + 4.32, false);
    B(10, 1.3, 0.3, 0x00e5ff, x, by + 3.9, z + 4.1, false);
    B(8.4, 2.4, 0.15, 0x6fa8ff, x, by + 0.9, z + 4.08, false);
    /* Tótem LED exterior */
    B(0.9, 4.4, 0.45, 0x161d2b, x + 7.0, by + 0.2, z + 5.2, true);
    B(0.62, 3.2, 0.5, 0x00e5ff, x + 7.0, by + 0.9, z + 5.2, false);
    LM.push({ n: 'Electrónica Tecno Casabó', x, z: z + 6 });
    B(7, 1.1, 0.8, 0x37474f, x, by + 0.2, z + 5.8, true);
    const k = _personFn(0xffffff, 0x263238, 0xc68642, WORLD_ROOT);
    k.position.set(x, by + 0.2, z + 4.9);
    k.visible = false;
    k.scale.setScalar(0.01);
    shops.push({
      x, z: z + 7.8, t: 'kiosk', npc: k, items: ['radio', 'lint'],
      cam: [x + 5, by + 1.7, z + 11], look: [x, by + 1.5 * PERSON_SCALE, z + 4.9],
      hi: ['¡Bienvenido a Tecno Casabó! Radios y linternas.', 'Tecnología al mejor precio del barrio, pasá.']
    });
    world.radQueue.push({ x: x - 4.6, y: by + 1.3, z: z + 5.8 }, { x: x + 4.6, y: by + 1.3, z: z + 5.8 });
  };

  const liceo = (cx, cz, by) => {
    /* Frente orientado hacia -X (Oeste): rotY = +PI/2 => (lx, lz) -> (cx + lz, cz - lx), swap (w, d) */
    const BL = (w, h, d, col, lx, y, lz, cFlag, cast = true) => B(d, h, w, col, cx + lz, y, cz - lx, cFlag, cast);
    const winL = (lx, y, lz, ax) => win(cx + lz, y, cz - lx, ax ? 0 : 1);
    foundation(cx, cz, 36, 36, by, 3.8, 0xa9a8a2);
    const c = 0xe6dcc3;
    BL(32, 8, 8, c, 0, by + 0.2, -12, true);
    BL(8, 8, 22, c, -12, by + 0.2, 2, true);
    BL(8, 8, 22, c, 12, by + 0.2, 2, true);
    BL(33, 0.6, 9, 0x777777, 0, by + 8.2, -12, false);
    BL(9, 0.6, 23, 0x777777, -12, by + 8.2, 2, false);
    BL(9, 0.6, 23, 0x777777, 12, by + 8.2, 2, false);
    for (let x = -14; x <= 14; x += 4) for (const y of [1.8, 5]) winL(x, by + y, -16.05, 0);
    for (let z = -6; z <= 12; z += 4) for (const y of [1.8, 5]) { winL(-16.05, by + y, z, 1); winL(16.05, by + y, z, 1); }
    BL(14, 0.12, 16, 0x3b7a57, 0, by + 0.2, 4, false);
    BL(12.4, 0.14, 0.2, 0xffffff, 0, by + 0.22, 4, false);
    for (const s of [-1, 1]) {
      BL(0.2, 3.4, 0.2, 0x37474f, 0, by + 0.2, 4 + s * 7.2, false);
      BL(1.4, 0.9, 0.1, 0xffffff, 0, by + 3.1, 4 + s * 6.9, false);
    }
    cyl(0.15, 9, 0xdddddd, cx - 5, by + 0.2, cz + 5, false);
    BL(2.4, 1.4, 0.1, 0x6ab7ff, -3.9, by + 8, -5, false);
    BL(8, 3, 0.6, 0x2a5db0, 0, by + 2.2, -16.3, false);
    LM.push({ n: 'Liceo', x: cx, z: cz });
    sp.push([cx, cz, 0xe6dcc3]);
  };

  const balcon = (cx, cz, by) => {
    /* Muro de contención de piedra bajo el mirador del Balcón del Cerro */
    foundation(cx, cz, 35, 35, by, 7.0, 0x7e786c);
    B(34, 0.12, 34, 0xc8b896, cx, by + 0.2, cz, false);
    /* Balaustrada panorámica hacia el Norte y Oeste */
    B(34, 1.05, 0.48, 0x8d8578, cx, by + 0.25, cz - 16.5, true);
    B(34.4, 0.18, 0.65, 0xd8d0c0, cx, by + 1.3, cz - 16.5, false);
    B(0.48, 1.05, 34, 0x8d8578, cx - 16.5, by + 0.25, cz, true);
    B(0.65, 0.18, 34.4, 0xd8d0c0, cx - 16.5, by + 1.3, cz, false);
    for (let x = -16; x <= 16; x += 4) {
      B(0.42, 1.55, 0.42, 0x7a7366, cx + x, by + 0.2, cz - 16.5, false);
      if (x % 8 === 0) {
        pl.push({ x: cx + x, y: by + 1.75, z: cz - 16.5, sx: 0.14, sy: 1.6, sz: 0.14, c: 0x263238 });
        lp.push({ x: cx + x, y: by + 3.45, z: cz - 16.5, sx: 0.34, sy: 0.34, sz: 0.34, c: 0xfff3c0 });
      }
    }
    /* Pérgola de madera + bancos panorámicos */
    for (const o of [-9, 0, 9]) {
      B(3.2, 0.5, 0.85, 0x8d6e63, cx + o, by + 0.4, cz - 10.5, true);
      B(0.24, 3.2, 0.24, 0x5d4037, cx + o - 1.8, by + 0.2, cz - 8.5, false);
      B(0.24, 3.2, 0.24, 0x5d4037, cx + o + 1.8, by + 0.2, cz - 8.5, false);
    }
    B(23, 0.2, 3.2, 0x6d4c41, cx, by + 3.4, cz - 9.4, false);
    /* Dos telescopios miradores */
    for (const tx of [-13, 13]) {
      cyl(0.24, 1.45, 0x546e7a, cx + tx, by + 0.2, cz - 14.2, true, 10);
      B(0.26, 0.26, 0.9, 0xb0bec5, cx + tx, by + 1.62, cz - 14.3, false);
    }
    for (let i = 0; i < 5; i++) tree(cx + rnd(-13, 13), cz + rnd(2, 14), by + 0.2, 'plaza');
    LM.push({ n: 'Balcón del Cerro', x: cx, z: cz - 8 });
    sp.push([cx, cz, 0xc8b896]);
  };

  /* Fortaleza General Artigas (Cerro de Montevideo): muralla de piedra + parapeto blanco + garitas + Faro + Escalinata + Letras de Montevideo */
  const fortress = (fy) => {
    const rn = Math.random;
    const fx = FORT_X, fz = FORT_Z;

    /* Textura procedural de mampostería de piedra oscura (talud y bastión de la Fortaleza) */
    const stCv = document.createElement('canvas');
    stCv.width = stCv.height = 128;
    const sg = stCv.getContext('2d');
    sg.fillStyle = '#5a5347';
    sg.fillRect(0, 0, 128, 128);
    for (let r = 0; r < 8; r++) {
      const y = r * 16;
      const off = (r & 1) ? 10 : 0;
      for (let x = -16; x < 144; x += 22) {
        const bw = 18 + (rn() * 6 | 0);
        sg.fillStyle = pick(['#6f6657', '#635b4e', '#787061', '#585145', '#807666', '#4f493e']);
        sg.fillRect(x + off + 1, y + 1, bw, 14);
      }
    }
    const stoneTex = markShared(new THREE.CanvasTexture(stCv));
    stoneTex.colorSpace = THREE.SRGBColorSpace;
    stoneTex.wrapS = stoneTex.wrapT = THREE.RepeatWrapping;
    stoneTex.repeat.set(6, 2);
    const stoneMat = markShared(new THREE.MeshLambertMaterial({ map: stoneTex }));
    const whiteWallMat = markShared(new THREE.MeshLambertMaterial({ color: 0xf4f3ee }));
    const whiteTrimMat = markShared(new THREE.MeshLambertMaterial({ color: 0xe6e4dc }));

    const addStoneBox = (w, h, d, x, y, z, col = false) => {
      const m = new THREE.Mesh(UNIT_BOX, stoneMat);
      m.scale.set(w, h, d);
      m.position.set(x, y + h / 2, z);
      m.castShadow = true;
      m.receiveShadow = true;
      WORLD_ROOT.add(m);
      if (col) colliders.push([x - w / 2, z - d / 2, x + w / 2, z + d / 2]);
      return m;
    };
    const addWhiteBox = (w, h, d, x, y, z, col = false) => {
      const m = new THREE.Mesh(UNIT_BOX, whiteWallMat);
      m.scale.set(w, h, d);
      m.position.set(x, y + h / 2, z);
      m.castShadow = true;
      m.receiveShadow = true;
      WORLD_ROOT.add(m);
      if (col) colliders.push([x - w / 2, z - d / 2, x + w / 2, z + d / 2]);
      return m;
    };

    /* 1. Basamento rocoso / talud inclinado de piedra que ancla la Fortaleza en la cima */
    addStoneBox(68, 6.2, 68, fx, fy - 6.0, fz, false);
    addStoneBox(65, 2.2, 65, fx, fy - 1.8, fz, false);
    /* Patio interior verde y empedrado */
    B(60, 0.2, 60, 0x5c8f48, fx, fy, fz, false, false);
    B(8.5, 0.08, 30, 0xb8ae9c, fx, fy + 0.2, fz - 16, false, false);
    B(30, 0.08, 7.5, 0xb8ae9c, fx + 15, fy + 0.2, FORT_STAIR_Z, false, false);

    /* 2. Murallas perimetrales: base de piedra oscura (3.2m) + parapeto blanco colonial (2.6m) */
    const half = 30;
    const xL = fx - half, xR = fx + half, zN = fz - half, zS = fz + half;
    const fortSeg = (a, b, c, d) => {
      const w = c - a, dep = d - b, mx_ = (a + c) * 0.5, mz_ = (b + d) * 0.5;
      addStoneBox(w + 0.6, 3.2, dep + 0.6, mx_, fy + 0.2, mz_, true);
      addWhiteBox(w, 2.5, dep, mx_, fy + 3.4, mz_, false);
      B(w + 0.35, 0.26, dep + 0.35, 0xe8e6de, mx_, fy + 5.9, mz_, false);
    };
    /* Muro Norte (con portón vehicular central) */
    fortSeg(xL, zN, fx - 6.5, zN + 3.0);
    fortSeg(fx + 6.5, zN, xR, zN + 3.0);
    /* Muro Sur (continuo) */
    fortSeg(xL, zS - 3.0, xR, zS);
    /* Muro Oeste (continuo, visible desde Av. Batlle y Ordóñez NO/O) */
    fortSeg(xL, zN, xL + 3.0, zS);
    /* Muro Este (con acceso directo desde la Escalinata de Piedra) */
    fortSeg(xR - 3.0, zN, xR, FORT_STAIR_Z - 3.4);
    fortSeg(xR - 3.0, FORT_STAIR_Z + 3.4, xR, zS);

    /* Portones blancos con arco superior en Norte y Este + faroles coloniales */
    addWhiteBox(14.5, 1.9, 3.2, fx, fy + 4.1, zN + 1.5, false);
    addWhiteBox(3.2, 1.9, 8.2, xR - 1.5, fy + 4.1, FORT_STAIR_Z, false);
    for (const [lx, lz] of [[fx - 6.8, zN - 0.6], [fx + 6.8, zN - 0.6], [xR + 0.6, FORT_STAIR_Z - 3.6], [xR + 0.6, FORT_STAIR_Z + 3.6]]) {
      pl.push({ x: lx, y: fy + 0.2, z: lz, sx: 0.2, sy: 4.2, sz: 0.2, c: 0x263238 });
      lp.push({ x: lx, y: fy + 4.6, z: lz, sx: 0.42, sy: 0.42, sz: 0.42, c: 0xfff3c0 });
    }

    /* 3. Cuatro Garitas Blancas de esquina (icónicas de la Fortaleza del Cerro) */
    const garitaCapGeo = new THREE.ConeGeometry(1.65, 1.4, 12);
    for (const [gx, gz] of [[xL + 1.2, zN + 1.2], [xR - 1.2, zN + 1.2], [xL + 1.2, zS - 1.2], [xR - 1.2, zS - 1.2]]) {
      /* Baluarte angular de piedra + remate blanco */
      addStoneBox(6.8, 3.6, 6.8, gx, fy + 0.2, gz, true);
      addWhiteBox(6.2, 2.4, 6.2, gx, fy + 3.6, gz, false);
      /* Garita cilíndrica blanca sobresaliendo sobre la esquina */
      cyl(1.45, 3.2, 0xf6f6f2, gx, fy + 5.8, gz, false, 12);
      const cap = new THREE.Mesh(garitaCapGeo, whiteTrimMat);
      cap.position.set(gx, fy + 9.7, gz);
      cap.castShadow = true;
      WORLD_ROOT.add(cap);
    }

    /* 4. Bastión exterior de piedra y edificio rústico junto a la Escalinata Este (foto de referencia) */
    addStoneBox(8.5, 4.4, 15.0, xR + 4.2, fy - 2.6, FORT_STAIR_Z - 11.0, true);
    B(7.2, 0.2, 13.5, 0x9b9282, xR + 4.2, fy + 1.8, FORT_STAIR_Z - 11.0, false, false);
    /* Caseta de piedra oscura con ventanas de madera sobre el bastión */
    addStoneBox(5.4, 3.2, 9.2, xR + 3.8, fy + 1.8, FORT_STAIR_Z - 11.0, true);
    B(5.8, 0.3, 9.6, 0x4f483d, xR + 3.8, fy + 5.0, FORT_STAIR_Z - 11.0, false);
    for (const oz of [-2.8, 0, 2.8]) {
      B(0.18, 1.4, 1.2, 0x5d3a1f, xR + 6.55, fy + 2.6, FORT_STAIR_Z - 11.0 + oz, false);
    }

    /* 5. Escalinata de Piedra Este subiendo desde Av. José Batlle y Ordóñez hasta la Fortaleza */
    {
      const sxTop = fx + 32.0;
      const sxBot = fx + 52.0;
      const botY = getTerrainHeight(sxBot + 0.5, FORT_STAIR_Z) + 0.14;
      const topY = fy + 0.2;
      const steps = 22;
      const stepW = (sxBot - sxTop) / steps;
      for (let st = 0; st < steps; st++) {
        const frac = (st + 0.5) / steps;
        const sx = sxTop + frac * (sxBot - sxTop);
        const sy = topY * (1 - frac) + botY * frac;
        const hBlock = Math.max(0.5, sy - (botY - 1.2));
        B(stepW + 0.12, hBlock, 5.4, (st & 1) ? 0xa69d8d : 0x9b9283, sx, botY - 1.2, FORT_STAIR_Z, false, false);
      }
      /* Muretes laterales de piedra acompañando la escalinata */
      for (const sd of [-2.95, 2.95]) {
        for (let k = 0; k < 5; k++) {
          const frac = (k + 0.5) / 5;
          const sx = sxTop + frac * (sxBot - sxTop);
          const sy = topY * (1 - frac) + botY * frac;
          addStoneBox((sxBot - sxTop) / 5 + 0.12, 1.35, 0.52, sx, sy - 0.35, FORT_STAIR_Z + sd, true);
        }
      }
    }

    /* 6. Cañones históricos sobre las murallas mirando hacia la Bahía y Villa del Cerro */
    for (const [cx_, cz_, rot] of [
      [fx - 15, zN + 4.5, 0], [fx + 15, zN + 4.5, 0],
      [xR - 4.5, fz - 14, 1], [xR - 4.5, fz + 12, 1],
      [xR + 4.0, FORT_STAIR_Z - 5.5, 1]
    ]) {
      const cy_ = cx_ > xR ? fy + 1.9 : fy + 0.2;
      B(rot ? 1.5 : 1.1, 0.7, rot ? 1.1 : 1.5, 0x5d4037, cx_, cy_, cz_, true);
      B(rot ? 2.5 : 0.45, 0.45, rot ? 0.45 : 2.5, 0x22262a, cx_, cy_ + 0.9, cz_, false);
    }

    /* 7. Pabellón Blanco Central + Faro del Cerro de Montevideo */
    addWhiteBox(18, 7.6, 18, fx, fy + 0.2, fz, true);
    B(19.2, 0.6, 19.2, 0xe2dfd5, fx, fy + 7.8, fz, false);
    /* Faro blanco tradicional */
    cyl(2.4, 5.8, 0xf7f7f3, fx, fy + 8.4, fz, false, 16);
    cyl(2.85, 0.35, 0x263238, fx, fy + 14.2, fz, false, 16);
    const beacon = new THREE.Mesh(UNIT_SPH, markShared(new THREE.MeshBasicMaterial({ color: 0xfff5c0 })));
    beacon.scale.set(1.35, 1.35, 1.35);
    beacon.position.set(fx, fy + 15.3, fz);
    beacon.userData.noBatch = true;
    WORLD_ROOT.add(beacon);
    worldRefs.lighthouseBeacon = beacon;
    const faroRoof = new THREE.Mesh(new THREE.ConeGeometry(2.5, 2.2, 14), whiteTrimMat);
    faroRoof.position.set(fx, fy + 17.2, fz);
    WORLD_ROOT.add(faroRoof);

    /* Puerta del Coliseo en el pabellón central */
    B(3.2, 4.4, 0.3, 0x4e342e, fx, fy + 0.2, fz - 9.1, false);
    DOORS.push({ x: fx, z: fz - 10.8, i: 7, n: 'COLISEO DE LA FORTALEZA', p: 0, outZ: fz - 11.2, outA: Math.PI });

    /* Bandera de Uruguay */
    cyl(0.15, 9, 0xdddddd, fx - 7.5, fy + 8.4, fz - 7.5, false);
    B(2.8, 1.6, 0.1, 0x6ab7ff, fx - 6.0, fy + 15.7, fz - 7.5, false);

    LM.push({ n: 'Fortaleza del Cerro', x: fx, z: fz });
    sp.push([fx, fz, 0x5c8f48, 1]);

    /* 8. Cartel icónico "Letras de Montevideo - Cerro" al Este de Av. José Batlle y Ordóñez */
    {
      const lx = fx + 62; /* x = 186 */
      const lz = fz - 42; /* z = 174 */
      const ly = getTerrainHeight(lx, lz);
      const lCv = document.createElement('canvas');
      lCv.width = 1024; lCv.height = 256;
      const lg = lCv.getContext('2d');
      lg.clearRect(0, 0, 1024, 256);
      lg.font = '900 148px "Arial Black", Impact, sans-serif';
      lg.textAlign = 'center';
      lg.textBaseline = 'middle';
      lg.lineWidth = 14;
      lg.strokeStyle = '#0f3d28';
      lg.strokeText('Montevideo', 512, 146);
      lg.fillStyle = '#1b6b46';
      lg.fillText('Montevideo', 512, 146);
      const letTex = markShared(new THREE.CanvasTexture(lCv));
      letTex.colorSpace = THREE.SRGBColorSpace;
      letTex.anisotropy = 4;

      const letGrp = new THREE.Group();
      letGrp.position.set(lx, ly, lz);
      letGrp.rotation.y = -Math.PI * 0.42; /* Mirando hacia la Fortaleza / Av. Batlle y Ordóñez, con la bahía y Villa del Cerro detrás */

      /* Base de hormigón del cartel */
      const plinth = new THREE.Mesh(UNIT_BOX, M(0x9ea3a6));
      plinth.scale.set(13.8, 0.65, 1.1);
      plinth.position.set(0, 0.2, 0);
      plinth.castShadow = true;
      plinth.receiveShadow = true;
      letGrp.add(plinth);

      /* Panel 3D doble faz con las letras verdes "Montevideo" */
      const signMat = markShared(new THREE.MeshLambertMaterial({ map: letTex, transparent: true, alphaTest: 0.25, side: THREE.DoubleSide }));
      for (const oz of [-0.18, 0, 0.18]) {
        const plane = new THREE.Mesh(new THREE.PlaneGeometry(13.2, 3.3), signMat);
        plane.position.set(0, 1.85, oz);
        letGrp.add(plane);
      }

      /* Banco de piedra rústica frente a las letras (foto de referencia) */
      const bench = new THREE.Mesh(UNIT_BOX, stoneMat);
      bench.scale.set(2.4, 0.58, 0.72);
      bench.position.set(0.8, 0.29, 3.2);
      letGrp.add(bench);

      WORLD_ROOT.add(letGrp);
      colliders.push([lx - 2.0, lz - 6.5, lx + 2.0, lz + 6.5]);

      /* Palmera y árboles enmarcando las Letras de Montevideo */
      const palmX = lx + 4.2, palmZ = lz + 5.8;
      placeTree('palmera_costera', palmX, palmZ, { scale: 0.96 });
      tree(lx + 4.5, lz - 6.8, null, 'plaza');
      LM.push({ n: 'Letras de Montevideo - Cerro', x: lx, z: lz });
    }

    /* 9. Eucaliptos altos bordeando Blvr. José Batlle y Ordóñez (foto de referencia) */
    const eucTree = (ex_, ez_, sc = 1.0) => {
      placeTree('eucalipto_alto', ex_, ez_, { scale: sc * 0.94 });
    };
    for (const [ex_, ez_, sc] of [
      [206, 154, 1.15], [184, 134, 1.05], [176, 152, 1.0],
      [208, 236, 1.1], [206, 268, 1.15], [188, 294, 1.05],
      [76, 144, 1.1], [58, 228, 1.0]
    ]) eucTree(ex_, ez_, sc);
  };

  /* Mansión Privada con rejas perimetrales, patio y portones sobre su terraza */
  const mansionStateRefs = {
    breaker: null,
    door: null,
    extWinMat: null,
    extLampMat: null,
    keyMesh: null,
    keyLabel: null,
    keyLight: null,
    keyPos: null,
    interiorLights: [],
    pedGates: [],
    evGates: [],
    evGateLedMat: null
  };
  worldRefs.mansion = mansionStateRefs;

  const mansionEstate = (cx, cz, by) => {
    /* Orientada hacia -Z (Norte): rotación 180° => (cx + dx, cz + dz) -> (cx - dx, cz - dz) */
    const rx = x => 2 * cx - x;
    const rz = z => 2 * cz - z;
    const BM = (w, h, d, col, x, y, z, colF, cast = true) => B(w, h, d, col, rx(x), y, rz(z), colF, cast);
    const cylM = (r_, h, col, x, y, z, colF, seg = 12) => cyl(r_, h, col, rx(x), y, rz(z), colF, seg);
    const treeM = (x, z, fy) => tree(rx(x), rz(z), fy, 'quinta');

    foundation(cx, cz, 35, 35, by, 4.8, 0xb8ae9c);
    const extWinMat = markShared(new THREE.MeshLambertMaterial({ color: 0xffe8b0, emissive: 0x664c1f }));
    const extLampMat = markShared(new THREE.MeshLambertMaterial({ color: 0xfff4cc, emissive: 0xd9a74a }));
    const evChargerGlow = markShared(new THREE.MeshLambertMaterial({ color: 0x00e5ff, emissive: 0x00b8d4 }));
    mansionStateRefs.extWinMat = extWinMat;
    mansionStateRefs.extLampMat = extLampMat;

    const Bm = (w, h, d, mat, x, y, z, col = false, cast = true) => {
      const wx = rx(x), wz = rz(z);
      const m = new THREE.Mesh(UNIT_BOX, mat);
      m.scale.set(w, h, d);
      m.position.set(wx, y + h / 2, wz);
      m.castShadow = cast;
      m.receiveShadow = true;
      WORLD_ROOT.add(m);
      if (col) colliders.push([wx - w / 2, wz - d / 2, wx + w / 2, wz + d / 2]);
      return m;
    };

    BM(35.0, 0.08, 35.0, 0x3b7a38, cx, by + 0.2, cz, false, false);
    BM(4.6, 0.1, 13.6, 0xd8d1c2, cx, by + 0.21, cz + 10.6, false, false);
    BM(5.2, 0.09, 13.6, 0xb8ae9c, cx, by + 0.205, cz + 10.6, false, false);
    BM(7.6, 0.1, 14.6, 0x62676f, cx + 8.7, by + 0.21, cz + 10.1, false, false);
    BM(8.2, 0.09, 14.6, 0xcac2b4, cx + 8.7, by + 0.205, cz + 10.1, false, false);
    BM(10.8, 0.1, 2.2, 0xcfc8b8, cx - 7.6, by + 0.21, cz + 4.4, false, false);
    BM(2.4, 0.1, 10.2, 0xcfc8b8, cx - 12.2, by + 0.21, cz - 0.6, false, false);

    BM(0.55, 1.55, 0.42, 0x263238, cx + 13.0, by + 0.28, cz + 9.2, true);
    Bm(0.14, 0.85, 0.45, evChargerGlow, cx + 12.75, by + 0.72, cz + 9.2, false, false);
    BM(0.75, 0.15, 0.6, 0x37474f, cx + 13.0, by + 0.2, cz + 9.2, false);

    cylM(2.4, 0.55, 0xd9d2c5, cx - 9.4, by + 0.25, cz + 10.6, true, 14);
    cylM(2.05, 0.58, 0x29b6f6, cx - 9.4, by + 0.28, cz + 10.6, false, 14);
    cylM(0.38, 1.85, 0xeae4d8, cx - 9.4, by + 0.28, cz + 10.6, false, 10);
    cylM(0.95, 0.2, 0xeae4d8, cx - 9.4, by + 1.4, cz + 10.6, false, 12);
    cylM(0.75, 0.22, 0x4fc3f7, cx - 9.4, by + 1.43, cz + 10.6, false, 12);

    for (const [hx, hz, hw, hd] of [
      [cx - 3.3, cz + 10.6, 0.7, 9.0],
      [cx + 3.3, cz + 10.6, 0.7, 9.0],
      [cx - 15.2, cz + 14.5, 2.2, 1.2],
      [cx - 15.2, cz - 14.5, 2.2, 1.2],
      [cx + 15.2, cz - 14.5, 2.2, 1.2]
    ]) {
      BM(hw, 0.85, hd, 0x2a6128, hx, by + 0.25, hz, true);
    }
    for (const [tx, tz] of [
      [cx - 14.8, cz + 11.2], [cx - 14.8, cz - 10.2],
      [cx + 14.8, cz - 10.2], [cx + 14.8, cz + 14.6]
    ]) {
      treeM(tx, tz, by + 0.2);
    }

    for (const [lx, lz] of [
      [cx - 3.1, cz + 5.8], [cx + 3.1, cz + 5.8],
      [cx - 3.1, cz + 15.0], [cx + 3.1, cz + 15.0],
      [cx - 14.0, cz + 4.4], [cx - 14.0, cz - 4.5]
    ]) {
      BM(0.18, 2.1, 0.18, 0x1d2228, lx, by + 0.25, lz, false);
      Bm(0.36, 0.4, 0.36, extLampMat, lx, by + 2.35, lz, false, false);
    }

    const fenceBars = [];
    const addFenceSeg = (x0, z0, x1, z1) => {
      const len = Math.hypot(x1 - x0, z1 - z0);
      const horiz = Math.abs(x1 - x0) >= Math.abs(z1 - z0);
      const mx_ = (x0 + x1) / 2, mz_ = (z0 + z1) / 2;
      const bw = horiz ? len : 0.44;
      const bd = horiz ? 0.44 : len;
      BM(bw, 0.68, bd, 0xd4ccbe, mx_, by + 0.2, mz_, true);
      BM(horiz ? len : 0.52, 0.1, horiz ? 0.52 : len, 0xebe4d6, mx_, by + 0.88, mz_, false);
      BM(horiz ? len : 0.1, 0.08, horiz ? 0.1 : len, 0x181c20, mx_, by + 1.12, mz_, false);
      BM(horiz ? len : 0.1, 0.08, horiz ? 0.1 : len, 0x181c20, mx_, by + 2.55, mz_, false);
      const step = 0.72;
      const cnt = Math.max(1, Math.floor(len / step));
      for (let k = 0; k <= cnt; k++) {
        const f = cnt === 0 ? 0.5 : k / cnt;
        const bx_ = rx(x0 + (x1 - x0) * f);
        const bz_ = rz(z0 + (z1 - z0) * f);
        fenceBars.push({ x: bx_, y: by + 0.96, z: bz_, sx: 0.06, sy: 1.85, sz: 0.06, c: 0x1b2026 });
        fenceBars.push({ x: bx_, y: by + 2.81, z: bz_, sx: 0.11, sy: 0.16, sz: 0.11, c: 0xc9a84c });
      }
    };
    const addPillar = (px, pz, tall = false) => {
      const h = tall ? 3.25 : 2.75;
      BM(0.76, h, 0.76, 0xded6c8, px, by + 0.2, pz, true);
      BM(0.92, 0.18, 0.92, 0xf2ece0, px, by + 0.2 + h, pz, false);
      Bm(0.38, 0.42, 0.38, extLampMat, px, by + 0.38 + h, pz, false, false);
    };
    const r = 17.4;
    addFenceSeg(cx - r, cz - r, cx + r, cz - r);
    addFenceSeg(cx - r, cz - r, cx - r, cz + r);
    addFenceSeg(cx + r, cz - r, cx + r, cz + r);
    addFenceSeg(cx - r, cz + r, cx - 2.6, cz + r);
    addFenceSeg(cx + 2.6, cz + r, cx + 4.8, cz + r);
    addFenceSeg(cx + 12.6, cz + r, cx + r, cz + r);
    for (const [px, pz, t] of [
      [cx - r, cz - r, 0], [cx, cz - r, 0], [cx + r, cz - r, 0],
      [cx - r, cz, 0], [cx + r, cz, 0],
      [cx - r, cz + r, 0], [cx - 10, cz + r, 0],
      [cx - 2.6, cz + r, 1], [cx + 2.6, cz + r, 1],
      [cx + 4.8, cz + r, 1], [cx + 12.6, cz + r, 1],
      [cx + r, cz + r, 0]
    ]) addPillar(px, pz, !!t);

    const evGateLedMat = markShared(new THREE.MeshBasicMaterial({ color: 0xff3d00 }));
    mansionStateRefs.evGateLedMat = evGateLedMat;
    for (const px of [cx + 4.8, cx + 12.6]) {
      Bm(0.18, 0.18, 0.08, evGateLedMat, px, by + 2.65, cz + r + 0.41, false, false);
    }

    const buildIronGateLeaf = (hx, hz, len, dir, opts = {}) => {
      const pivot = new THREE.Group();
      pivot.position.set(hx, by + 0.2, hz);
      const parts = [];
      const addPart = (w, h, d, col, lx, ly, lz) => parts.push({ w, h, d, col, lx, ly, lz });
      const midX = dir * len / 2;
      addPart(len, 0.58, 0.09, 0x161a20, midX, 0.36, 0);
      addPart(len, 0.09, 0.10, 0x1a1e24, midX, 0.68, 0);
      addPart(len, 0.08, 0.10, 0x1a1e24, midX, 1.55, 0);
      addPart(len, 0.10, 0.11, 0x1a1e24, midX, 2.38, 0);
      addPart(len, 0.09, 0.12, 0xc9a84c, midX, 2.47, 0);
      addPart(0.10, 2.42, 0.11, 0x181c22, dir * 0.05, 1.26, 0);
      addPart(0.10, 2.42, 0.11, 0x181c22, dir * (len - 0.05), 1.26, 0);
      for (let s = 0.24; s <= len - 0.22; s += 0.36) {
        addPart(0.05, 1.80, 0.05, 0x1b2026, dir * s, 1.54, 0);
        addPart(0.09, 0.14, 0.09, 0xc9a84c, dir * s, 2.55, 0);
      }
      if (opts.handle) addPart(0.07, 0.24, 0.18, 0xd4af37, dir * (len - 0.16), 1.18, 0);
      if (parts.length) {
        const gm = new THREE.InstancedMesh(UNIT_BOX, markShared(new THREE.MeshLambertMaterial()), parts.length);
        const gd = SCRATCH.dummy, gc = SCRATCH.col;
        gd.rotation.set(0, 0, 0);
        for (let i = 0; i < parts.length; i++) {
          const p = parts[i];
          gd.position.set(p.lx, p.ly, p.lz);
          gd.scale.set(p.w, p.h, p.d);
          gd.updateMatrix();
          gm.setMatrixAt(i, gd.matrix);
          gm.setColorAt(i, gc.set(p.col));
        }
        gm.castShadow = false;
        gm.receiveShadow = true;
        pivot.add(gm);
      }
      if (opts.evBadge) {
        const m = new THREE.Mesh(UNIT_BOX, evChargerGlow);
        m.scale.set(0.48, 0.08, 0.13);
        m.position.set(dir * (len - 0.42), 1.12, 0);
        pivot.add(m);
      }
      WORLD_ROOT.add(pivot);
      return pivot;
    };

    const pedL = {
      id: 'mansion_ped_L', kind: 'swing', hx: rx(cx - 2.22), hz: rz(cz + r), dir: -1, len: 2.20, halfT: 0.09,
      ang: 0, omega: 0, minAng: -1.85, maxAng: 1.85, inertia: 0.52, springK: 0.85, dampK: 2.15, sndCd: 0,
      pivot: buildIronGateLeaf(rx(cx - 2.22), rz(cz + r), 2.20, -1, { handle: true })
    };
    const pedR = {
      id: 'mansion_ped_R', kind: 'swing', hx: rx(cx + 2.22), hz: rz(cz + r), dir: 1, len: 2.20, halfT: 0.09,
      ang: 0, omega: 0, minAng: -1.85, maxAng: 1.85, inertia: 0.52, springK: 0.85, dampK: 2.15, sndCd: 0,
      pivot: buildIronGateLeaf(rx(cx + 2.22), rz(cz + r), 2.20, 1, { handle: true })
    };
    const evL = {
      id: 'mansion_ev_L', kind: 'ev_auto', isPrimary: true, hx: rx(cx + 5.18), hz: rz(cz + r), dir: -1, len: 3.50, halfT: 0.09,
      ang: 0, omega: 0, openAng: Math.PI / 2, gateCx: rx(cx + 8.7), gateCz: rz(cz + r), wasOpen: false, ledMat: evGateLedMat,
      pivot: buildIronGateLeaf(rx(cx + 5.18), rz(cz + r), 3.50, -1, { evBadge: true })
    };
    const evR = {
      id: 'mansion_ev_R', kind: 'ev_auto', isPrimary: false, hx: rx(cx + 12.22), hz: rz(cz + r), dir: 1, len: 3.50, halfT: 0.09,
      ang: 0, omega: 0, openAng: -Math.PI / 2, gateCx: rx(cx + 8.7), gateCz: rz(cz + r), wasOpen: false, ledMat: evGateLedMat,
      pivot: buildIronGateLeaf(rx(cx + 12.22), rz(cz + r), 3.50, 1, { evBadge: true })
    };
    GameState.world.gates.push(pedL, pedR, evL, evR);
    mansionStateRefs.pedGates = [pedL, pedR];
    mansionStateRefs.evGates = [evL, evR];
    inst(UNIT_BOX_GROUND, fenceBars, null, false);

    const mcz = cz - 6.0;
    BM(20.6, 0.65, 12.6, 0xc8bfb0, cx, by + 0.2, mcz, false);
    BM(20.0, 8.6, 12.0, 0xf2eadb, cx, by + 0.85, mcz, true);
    BM(5.8, 8.6, 1.3, 0xebe1cf, cx - 7.1, by + 0.85, cz + 0.6, true);
    BM(5.8, 8.6, 1.3, 0xebe1cf, cx + 7.1, by + 0.85, cz + 0.6, true);
    BM(20.8, 0.34, 12.8, 0xffffff, cx, by + 4.95, mcz, false);
    BM(21.2, 0.48, 13.2, 0xfaf5eb, cx, by + 9.35, mcz, false);
    BM(6.3, 0.34, 1.6, 0xffffff, cx - 7.1, by + 4.95, cz + 0.6, false);
    BM(6.3, 0.34, 1.6, 0xffffff, cx + 7.1, by + 4.95, cz + 0.6, false);

    for (const sx of [-10.0, -4.3, 4.3, 10.0]) {
      BM(0.55, 8.7, 0.55, 0xffffff, cx + sx, by + 0.8, cz + 0.05, false);
      BM(0.55, 8.7, 0.55, 0xffffff, cx + sx, by + 0.8, cz - 12.05, false);
    }

    BM(8.4, 0.55, 3.6, 0xe8e0d2, cx, by + 0.2, cz + 1.8, false);
    BM(5.6, 0.36, 0.75, 0xdfd6c7, cx, by + 0.2, cz + 3.9, false);
    BM(6.2, 0.18, 0.75, 0xd6ccbc, cx, by + 0.2, cz + 4.55, false);
    for (const colX of [-3.6, -1.65, 1.65, 3.6]) {
      cylM(0.32, 4.4, 0xfaf7f0, cx + colX, by + 0.75, cz + 3.15, true, 12);
      BM(0.86, 0.24, 0.86, 0xffffff, cx + colX, by + 0.75, cz + 3.15, false);
      BM(0.86, 0.26, 0.86, 0xffffff, cx + colX, by + 4.95, cz + 3.15, false);
    }
    BM(8.8, 0.45, 3.8, 0xf5efe4, cx, by + 5.15, cz + 1.85, false);
    BM(8.4, 0.12, 0.14, 0x1c2026, cx, by + 6.55, cz + 3.6, false);
    BM(0.14, 0.12, 3.5, 0x1c2026, cx - 4.15, by + 6.55, cz + 1.85, false);
    BM(0.14, 0.12, 3.5, 0x1c2026, cx + 4.15, by + 6.55, cz + 1.85, false);
    for (let bx_ = -3.9; bx_ <= 3.95; bx_ += 0.65) {
      BM(0.06, 0.95, 0.06, 0x1c2026, cx + bx_, by + 5.6, cz + 3.6, false, false);
    }
    BM(8.2, 0.35, 0.55, 0xffffff, cx, by + 9.6, cz + 0.3, false);
    BM(5.2, 1.1, 0.45, 0xebe1cf, cx, by + 9.95, cz + 0.25, false);
    BM(3.0, 0.7, 0.45, 0xebe1cf, cx, by + 11.0, cz + 0.25, false);

    BM(19.6, 1.1, 11.6, 0x2c323b, cx, by + 9.8, mcz, false);
    BM(16.2, 1.15, 8.8, 0x232830, cx, by + 10.9, mcz, false);
    BM(12.0, 0.85, 5.8, 0x1c2028, cx, by + 12.05, mcz, false);
    Bm(5.2, 0.45, 2.8, extWinMat, cx, by + 12.88, mcz, false, false);
    BM(1.5, 3.4, 1.5, 0x8d8478, cx - 6.8, by + 9.8, mcz - 2.2, false);
    BM(1.85, 0.28, 1.85, 0x5c564e, cx - 6.8, by + 13.2, mcz - 2.2, false);

    const addMansionWin = (wx, wy, wz, w, h, side) => {
      const fw = side ? 0.18 : w + 0.32;
      const fd = side ? w + 0.32 : 0.18;
      BM(fw, h + 0.32, fd, 0x23272e, wx, by + wy, wz, false, false);
      Bm(side ? 0.22 : w, h, side ? w : 0.22, extWinMat, wx, by + wy + 0.16, wz, false, false);
      BM(side ? 0.26 : w + 0.45, 0.18, side ? w + 0.45 : 0.26, 0xffffff, wx, by + wy - 0.12, wz, false, false);
    };
    for (const sx of [-7.1, 7.1]) {
      addMansionWin(cx + sx, 1.6, cz + 1.28, 2.6, 2.2, false);
      addMansionWin(cx + sx, 5.8, cz + 1.28, 2.6, 2.2, false);
    }
    addMansionWin(cx, 5.75, cz + 0.08, 3.2, 2.4, false);
    for (const sx of [-2.8, 2.8]) addMansionWin(cx + sx, 5.85, cz + 0.08, 1.4, 2.2, false);
    for (const sx of [-6.8, -2.3, 2.3, 6.8]) {
      addMansionWin(cx + sx, 1.6, cz - 12.06, 2.3, 2.1, false);
      addMansionWin(cx + sx, 5.8, cz - 12.06, 2.3, 2.1, false);
    }
    for (const sz of [-9.0, -3.0]) {
      addMansionWin(cx - 10.06, 5.8, cz + sz, 2.2, 2.1, true);
      addMansionWin(cx + 10.06, 1.6, cz + sz, 2.2, 2.1, true);
      addMansionWin(cx + 10.06, 5.8, cz + sz, 2.2, 2.1, true);
    }
    addMansionWin(cx - 10.06, 1.6, cz - 9.0, 2.2, 2.1, true);

    for (const sx of [-1.85, 1.85]) {
      BM(0.2, 0.52, 0.22, 0x1a1e24, cx + sx, by + 2.8, cz + 0.12, false, false);
      Bm(0.16, 0.34, 0.16, extLampMat, cx + sx, by + 2.88, cz + 0.18, false, false);
    }

    BM(2.65, 3.35, 0.28, 0x2a1c15, cx, by + 0.75, cz + 0.05, false);
    BM(2.9, 0.26, 0.35, 0xc9a84c, cx, by + 4.05, cz + 0.08, false);
    BM(2.15, 3.1, 0.1, 0x0c0e14, cx, by + 0.75, cz - 0.02, false, false);
    BM(1.04, 3.05, 0.16, 0x4a2c1c, cx - 0.54, by + 0.75, cz + 0.14, false);
    BM(0.7, 2.4, 0.18, 0x5d3924, cx - 0.54, by + 1.05, cz + 0.15, false, false);
    BM(0.1, 0.42, 0.22, 0xd4af37, cx - 0.12, by + 2.0, cz + 0.18, false, false);
    const leafHolder = new THREE.Group();
    leafHolder.position.set(rx(cx + 1.06), by + 0.75, rz(cz + 0.14));
    leafHolder.rotation.y = Math.PI;
    const leafPivot = new THREE.Group();
    const leafMesh = new THREE.Mesh(UNIT_BOX, M(0x4a2c1c));
    leafMesh.scale.set(1.04, 3.05, 0.16);
    leafMesh.position.set(-0.52, 1.525, 0);
    leafPivot.add(leafMesh);
    const leafPanel = new THREE.Mesh(UNIT_BOX, M(0x5d3924));
    leafPanel.scale.set(0.7, 2.4, 0.18);
    leafPanel.position.set(-0.52, 1.5, 0.01);
    leafPivot.add(leafPanel);
    const leafHandle = new THREE.Mesh(UNIT_BOX, M(0xd4af37));
    leafHandle.scale.set(0.1, 0.42, 0.22);
    leafHandle.position.set(-0.92, 1.46, 0.04);
    leafPivot.add(leafHandle);
    leafHolder.add(leafPivot);
    WORLD_ROOT.add(leafHolder);

    mansionStateRefs.door = { x: rx(cx), z: rz(cz + 2.2), leafPivot };
    DOORS.push({
      x: rx(cx), z: rz(cz + 2.2), i: 6, n: 'Mansión Privada',
      mansionLock: true, outA: Math.PI, outZ: rz(cz + 4.35)
    });

    LM.push({ n: 'Mansión Privada', x: cx, z: cz });
    sp.push([cx, cz, 0x3b7a38]);
  };

  /* Garage "Los Diablos Custom" (modelado en Blender: assets/models/los_diablos_custom.glb) */
  /* Reemplaza la antigua Concesionaria Mercedes y deja sus 3 autos estacionados al lado (lado Sur) */
  const losDiablosGarage = (cx, cz, by) => {
    worldRefs.dealership = null;
    worldRefs.dealershipStar = null;

    /* Base nivelada de asfalto solo bajo el taller y la zona derecha de estacionamientos */
    const floorW = DEAL_FLOOR_MAX_X - DEAL_FLOOR_MIN_X;
    const floorD = DEAL_FLOOR_MAX_Z - DEAL_FLOOR_MIN_Z;
    const floorCX = cx + (DEAL_FLOOR_MIN_X + DEAL_FLOOR_MAX_X) * 0.5;
    const floorCZ = cz + (DEAL_FLOOR_MIN_Z + DEAL_FLOOR_MAX_Z) * 0.5;
    foundation(floorCX, floorCZ, floorW, floorD, by, 4.8, 0x262b34);
    B(floorW - 0.4, 0.02, floorD - 0.4, 0x1b1e24, floorCX, by + 0.202, floorCZ, false, false);

    /* Posición del garage (frente hacia -X Oeste, entrada abierta y fondo hacia +X Este) */
    const hx = cx - 4.5;
    const hz = cz - 5.8;
    const hy = by + 0.21;

    /* Estacionamiento exterior (lado derecho/Sur, ubicado al fondo del piso) */
    const parkX = cx + DEAL_PARK_X;
    const stallZs = [cz + 5.6, cz + 10.2, cz + 14.8];
    B(9.0, 0.024, 14.8, 0x1f232b, cx + 8.9, by + 0.204, cz + 10.2, false, false);
    for (const lineZ of [cz + 3.3, cz + 7.9, cz + 12.5, cz + 17.1]) {
      B(6.2, 0.028, 0.14, 0xd9dde2, parkX, by + 0.208, lineZ, false, false);
    }
    B(0.14, 0.028, 13.9, 0xd9dde2, parkX + 3.1, by + 0.208, cz + 10.2, false, false);
    for (const stZ of stallZs) {
      B(0.24, 0.10, 1.9, 0xd6960a, parkX + 2.65, by + 0.21, stZ, false, false);
    }

    /* Borde bajo de seguridad en el fondo del estacionamiento */
    B(0.35, 0.18, 18.2, 0x4b4f58, cx + DEAL_FLOOR_MAX_X - 0.2, by + 0.20, cz + 9.2, false, false);

    /* Colisiones caminables/vehiculares (segmentadas para mantener precisión al rotar el taller) */
    for (let k = 0; k < 8; k++) {
      const sx0 = hx - 0.35 + (18.7 / 8) * k;
      const sx1 = hx - 0.35 + (18.7 / 8) * (k + 1);
      colliders.push(
        [sx0, hz - 5.85, sx1, hz - 5.50], /* Pared Norte */
        [sx0, hz + 5.50, sx1, hz + 5.85]  /* Pared Sur */
      );
      const sz0 = hz - 5.85 + (11.7 / 8) * k;
      const sz1 = hz - 5.85 + (11.7 / 8) * (k + 1);
      colliders.push([hx + 18.00, sz0, hx + 18.35, sz1]); /* Pared trasera */
    }
    for (let k = 0; k < 2; k++) {
      const n0 = hz - 5.85 + (3.3 / 2) * k, n1 = hz - 5.85 + (3.3 / 2) * (k + 1);
      const s0 = hz + 2.55 + (3.3 / 2) * k, s1 = hz + 2.55 + (3.3 / 2) * (k + 1);
      colliders.push(
        [hx - 0.40, n0, hx + 0.05, n1], /* Frente Norte del portón */
        [hx - 0.40, s0, hx + 0.05, s1]  /* Frente Sur del portón */
      );
    }
    colliders.push(
      [hx + 11.81, hz - 2.08, hx + 12.19, hz - 1.70], /* Columna elevador Norte */
      [hx + 11.81, hz + 1.70, hx + 12.19, hz + 2.08], /* Columna elevador Sur */
      [hx + 17.00, hz - 4.00, hx + 18.00, hz + 3.05], /* Banco de trabajo y cajas traseras */
      [hx + 1.25, hz - 5.45, hx + 4.55, hz - 4.60],  /* Rack cubiertas pared Norte */
      [hx + 5.90, hz - 5.45, hx + 10.10, hz - 4.35], /* Compresor y tambores pared Norte */
      [hx + 11.55, hz - 5.45, hx + 14.05, hz - 4.70], /* Estantería pinturas pared Norte */
      [hx + 2.70, hz + 4.60, hx + 5.50, hz + 5.45],  /* Estantería repuestos pared Sur */
      [hx + 14.10, hz + 4.45, hx + 16.55, hz + 5.45] /* Mesa soldadura y tubo gas pared Sur */
    );

    /* Contenedor 3D del modelo Blender (.glb) */
    const holder = new THREE.Group();
    holder.position.set(hx, hy, hz);
    holder.rotation.y = -Math.PI / 2;
    WORLD_ROOT.add(holder);

    const loadGarageGlb = (tries = 0) => {
      if (typeof THREE.GLTFLoader === 'undefined') {
        if (tries < 60) setTimeout(() => loadGarageGlb(tries + 1), 150);
        else console.warn('GLTFLoader no disponible para assets/models/los_diablos_custom.glb');
        return;
      }
      const loader = new THREE.GLTFLoader();
      loader.load(
        'assets/models/los_diablos_custom.glb',
        gl => {
          const root = gl.scene;
          root.updateMatrixWorld(true);
          const identityMat = new THREE.Matrix4();
          const opaqueItems = [];
          const glassItems = [];
          const emissiveItems = [];
          const origMats = new Set();

          root.traverse(o => {
            if (!o.isMesh || !o.geometry) return;
            const sm = Array.isArray(o.material) ? o.material[0] : o.material;
            if (Array.isArray(o.material)) {
              for (let k = 0; k < o.material.length; k++) if (o.material[k]) origMats.add(o.material[k]);
            } else if (sm) {
              origMats.add(sm);
            }
            const geom = o.geometry.clone();
            if (!o.matrixWorld.equals(identityMat)) {
              geom.applyMatrix4(o.matrixWorld);
            }
            o.geometry.dispose();

            const isGlass = !!(sm && (sm.transparent || (sm.opacity != null && sm.opacity < 0.95) || /glass/i.test(sm.name || '')));
            const hasEmissive = !!(sm && sm.emissive && (sm.emissive.r + sm.emissive.g + sm.emissive.b > 0.05));
            if (hasEmissive) {
              emissiveItems.push({ geom, color: sm.emissive.clone() });
            } else if (isGlass) {
              glassItems.push({ geom, color: sm && sm.color ? sm.color.clone() : new THREE.Color(0x9ec8eb) });
            } else {
              opaqueItems.push({ geom, color: sm && sm.color ? sm.color.clone() : new THREE.Color(0xffffff) });
            }
          });
          for (const om of origMats) om.dispose();

          if (opaqueItems.length) {
            const g = markShared(mergeColoredGeometries(opaqueItems));
            const mat = markShared(new THREE.MeshLambertMaterial({ color: 0xffffff, vertexColors: true, side: THREE.FrontSide }));
            const m = new THREE.Mesh(g, mat);
            m.castShadow = true;
            m.receiveShadow = true;
            holder.add(m);
            attachAsyncLandmarkMesh('landmark_dealership', m, true);
          }
          if (glassItems.length) {
            const g = markShared(mergeColoredGeometries(glassItems));
            const mat = markShared(new THREE.MeshLambertMaterial({
              color: 0xffffff, vertexColors: true, transparent: true, opacity: 0.30, depthWrite: false, side: THREE.DoubleSide
            }));
            const m = new THREE.Mesh(g, mat);
            m.castShadow = false;
            m.receiveShadow = true;
            holder.add(m);
            attachAsyncLandmarkMesh('landmark_dealership', m, false);
          }
          if (emissiveItems.length) {
            const g = markShared(mergeColoredGeometries(emissiveItems));
            const mat = markShared(new THREE.MeshBasicMaterial({ color: 0xffffff, vertexColors: true, side: THREE.DoubleSide }));
            const m = new THREE.Mesh(g, mat);
            m.castShadow = false;
            m.receiveShadow = false;
            holder.add(m);
            attachAsyncLandmarkMesh('landmark_dealership', m, false);
          }
          updateWorldChunks(GameState.P.x, GameState.P.z, !!GameState.O.perf, true);
          GraphicsController.markDirty();
          invalidatePerfCull();
        },
        undefined,
        err => console.warn('Error cargando assets/models/los_diablos_custom.glb:', err)
      );
    };
    loadGarageGlb();

    /* Iluminación interior del taller y zona del elevador + brillo cálido exterior */
    for (const [lx, ly, lz, col, inten, dist] of [
      [hx + 4.8,  by + 4.3, hz,       0xf0f6ff, 1.15, 22],
      [hx + 12.1, by + 4.2, hz,       0xf5f9ff, 1.65, 26],
      [hx + 17.1, by + 3.4, hz,       0xff3b24, 0.95, 14],
      [hx - 1.6,  by + 4.4, hz,       0xffb06b, 1.05, 18],
      [parkX,     by + 5.2, cz + 10.2, 0xfff0d4, 0.85, 22]
    ]) {
      addLandmarkPointSource(lx, ly, lz, col, inten * Math.PI, dist, 0, 56);
    }

    LM.push({ n: 'Los Diablos Custom', x: hx - 6.0, z: hz });
    /* La huella rotada y el camino de pedregullo se dibujan vía world.dealershipMapData en ui.js */
  };

  /* Nueva Armería (exterior + interior caminable modelada en Blender: assets/models/armeria.glb) */
  const armoryBuilding = (cx, cz, by) => {
    foundation(cx, cz, 16.4, 14.8, by, 4.0, 0x7a766d);

    /* Colisiones caminables: paredes perimetrales con entrada abierta al Norte (-Z, 3.1m libres) */
    colliders.push(
      [cx - 7.1, cz - 6.2, cx - 1.55, cz - 5.6], /* Fachada frente izquierda */
      [cx + 1.55, cz - 6.2, cx + 7.1, cz - 5.6], /* Fachada frente derecha */
      [cx - 7.1, cz + 5.6, cx + 7.1, cz + 6.2],  /* Pared trasera */
      [cx - 7.1, cz - 6.2, cx - 6.2, cz + 6.2],  /* Pared izquierda + exhibidores */
      [cx + 6.2, cz - 6.2, cx + 7.1, cz + 6.2],  /* Pared derecha */
      [cx - 3.85, cz + 1.65, cx + 3.85, cz + 2.75], /* Mostrador principal */
      [cx - 4.25, cz + 2.2, cx - 3.25, cz + 4.65],  /* Retorno izquierdo del mostrador */
      [cx + 5.4, cz - 3.3, cx + 6.45, cz - 0.05]    /* Cajas tácticas pared derecha */
    );

    /* Contenedor 3D del modelo Blender (.glb) */
    const holder = new THREE.Group();
    holder.position.set(cx, by - 0.18, cz);
    WORLD_ROOT.add(holder);

    const loadArmoryGlb = (tries = 0) => {
      if (typeof THREE.GLTFLoader === 'undefined') {
        if (tries < 60) setTimeout(() => loadArmoryGlb(tries + 1), 150);
        else console.warn('GLTFLoader no disponible para assets/models/armeria.glb');
        return;
      }
      const loader = new THREE.GLTFLoader();
      loader.load(
        'assets/models/armeria.glb',
        gl => {
          const root = gl.scene;
          root.updateMatrixWorld(true);
          const identityMat = new THREE.Matrix4();
          const opaqueItems = [];
          const glassItems = [];
          const emissiveItems = [];
          const origMats = new Set();

          root.traverse(o => {
            if (!o.isMesh || !o.geometry) return;
            const sm = Array.isArray(o.material) ? o.material[0] : o.material;
            if (Array.isArray(o.material)) {
              for (let k = 0; k < o.material.length; k++) if (o.material[k]) origMats.add(o.material[k]);
            } else if (sm) {
              origMats.add(sm);
            }
            const geom = o.geometry.clone();
            if (!o.matrixWorld.equals(identityMat)) {
              geom.applyMatrix4(o.matrixWorld);
            }
            o.geometry.dispose();

            const isGlass = !!(sm && (sm.transparent || (sm.opacity != null && sm.opacity < 0.95) || /glass/i.test(sm.name || '')));
            const hasEmissive = !!(sm && sm.emissive && (sm.emissive.r + sm.emissive.g + sm.emissive.b > 0.05));
            if (hasEmissive) {
              emissiveItems.push({ geom, color: sm.emissive.clone() });
            } else if (isGlass) {
              glassItems.push({ geom, color: sm && sm.color ? sm.color.clone() : new THREE.Color(0x9ec8eb) });
            } else {
              opaqueItems.push({ geom, color: sm && sm.color ? sm.color.clone() : new THREE.Color(0xffffff) });
            }
          });
          for (const om of origMats) om.dispose();

          if (opaqueItems.length) {
            const g = markShared(mergeColoredGeometries(opaqueItems));
            const mat = markShared(new THREE.MeshLambertMaterial({ color: 0xffffff, vertexColors: true, side: THREE.FrontSide }));
            const m = new THREE.Mesh(g, mat);
            m.castShadow = true;
            m.receiveShadow = true;
            holder.add(m);
            attachAsyncLandmarkMesh('landmark_armory', m, true);
          }
          if (glassItems.length) {
            const g = markShared(mergeColoredGeometries(glassItems));
            const mat = markShared(new THREE.MeshLambertMaterial({
              color: 0xffffff, vertexColors: true, transparent: true, opacity: 0.28, depthWrite: false, side: THREE.DoubleSide
            }));
            const m = new THREE.Mesh(g, mat);
            m.castShadow = false;
            m.receiveShadow = true;
            holder.add(m);
            attachAsyncLandmarkMesh('landmark_armory', m, false);
          }
          if (emissiveItems.length) {
            const g = markShared(mergeColoredGeometries(emissiveItems));
            const mat = markShared(new THREE.MeshBasicMaterial({ color: 0xffffff, vertexColors: true }));
            const m = new THREE.Mesh(g, mat);
            m.castShadow = false;
            m.receiveShadow = false;
            holder.add(m);
            attachAsyncLandmarkMesh('landmark_armory', m, false);
          }
          updateWorldChunks(GameState.P.x, GameState.P.z, !!GameState.O.perf, true);
          GraphicsController.markDirty();
          invalidatePerfCull();
        },
        undefined,
        err => console.warn('Error cargando assets/models/armeria.glb:', err)
      );
    };
    loadArmoryGlb();

    /* Iluminación cálida interior usando el pool compartido de landmarks */
    for (const [lx, ly, lz, col, inten, dist] of [
      [cx, by + 3.6, cz - 0.5, 0xfff2dc, 1.05, 16],
      [cx, by + 3.5, cz + 4.2, 0xffd78a, 1.15, 14]
    ]) {
      addLandmarkPointSource(lx, ly, lz, col, inten * Math.PI, dist, 0, 48);
    }

    /* Vendedor detrás del mostrador */
    const vn = _personFn(0x263238, 0x111111, 0xc68642, WORLD_ROOT);
    const vnHomeX = cx;
    const vnHomeZ = cz + 3.55;
    vn.position.set(vnHomeX, by + 0.02, vnHomeZ);
    vn.rotation.y = Math.PI;

    /* Escopeta del vendedor (mismo modelo assets/models/escopeta.glb, visible cuando se pone hostil) */
    const vnGunGroup = new THREE.Group();
    vnGunGroup.position.set(0, -0.45, 0.14);
    vnGunGroup.rotation.set(Math.PI * 0.45, 0, 0);
    vnGunGroup.visible = false;
    if (vn.userData && vn.userData.armR) {
      vn.userData.armR.add(vnGunGroup);
    } else {
      vnGunGroup.position.set(0.32, 1.15, 0.28);
      vnGunGroup.rotation.set(0, 0, 0);
      vn.add(vnGunGroup);
    }

    /* Helper para carteles de precio con textura canvas */
    const makeArmorySign = (line1, line2, w = 0.92, h = 0.28) => {
      const cv = document.createElement('canvas');
      cv.width = 256;
      cv.height = 80;
      const g2 = cv.getContext('2d');
      g2.fillStyle = '#181c22';
      g2.fillRect(0, 0, 256, 80);
      g2.strokeStyle = '#d4a64a';
      g2.lineWidth = 4;
      g2.strokeRect(3, 3, 250, 74);
      g2.fillStyle = '#f5f5f5';
      g2.font = 'bold 26px sans-serif';
      g2.textAlign = 'center';
      g2.textBaseline = 'middle';
      g2.fillText(line1, 128, 27);
      g2.fillStyle = '#ffd54f';
      g2.font = 'bold 24px sans-serif';
      g2.fillText(line2, 128, 56);
      const tex = new THREE.CanvasTexture(cv);
      tex.needsUpdate = true;
      const mat = new THREE.MeshBasicMaterial({ map: tex, side: THREE.FrontSide });
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
      return mesh;
    };

    /* Helper para construir una caja de munición 3D */
    const makeAmmoBoxMesh = (scale = 1) => {
      const grp = new THREE.Group();
      const bodyMat = markShared(new THREE.MeshLambertMaterial({ color: 0x3b4d2b }));
      const lidMat = markShared(new THREE.MeshLambertMaterial({ color: 0x2f3e22 }));
      const bandMat = markShared(new THREE.MeshLambertMaterial({ color: 0xd9a72e }));
      const brassMat = markShared(new THREE.MeshLambertMaterial({ color: 0xc59b32 }));

      const body = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.26, 0.24), bodyMat);
      body.position.y = 0.13;
      body.castShadow = true;
      grp.add(body);

      const lid = new THREE.Mesh(new THREE.BoxGeometry(0.49, 0.06, 0.27), lidMat);
      lid.position.y = 0.28;
      grp.add(lid);

      const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.47, 0.055, 0.246), bandMat);
      stripe.position.y = 0.14;
      grp.add(stripe);

      const clasp = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.09, 0.03), brassMat);
      clasp.position.set(0, 0.23, 0.13);
      grp.add(clasp);

      const handle = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.03, 0.04), brassMat);
      handle.position.set(0, 0.33, 0);
      grp.add(handle);

      grp.scale.setScalar(scale);
      return grp;
    };

    /* Exhibidores de pared izquierda (4 armas actuales) */
    const rackBoardMat = markShared(new THREE.MeshLambertMaterial({ color: 0x26292e }));
    const rackPegMat = markShared(new THREE.MeshLambertMaterial({ color: 0x8e96a0 }));
    const weaponSpecs = [
      { key: 'pist', itemKey: 'pist', name: 'GLOCK', price: 400, url: 'assets/models/glock.glb', zOff: -3.2, yOff: 1.55, wallScale: 1.85, counterScale: 1.35, rotY: Math.PI * 0.5, boardW: 0.92, boardH: 0.62 },
      { key: 'esc',  itemKey: 'esc',  name: 'ESCOPETA', price: 900, url: 'assets/models/escopeta.glb', zOff: -1.35, yOff: 1.55, wallScale: 1.65, counterScale: 1.12, rotY: Math.PI * 0.5, boardW: 1.28, boardH: 0.62 },
      { key: 'smg',  itemKey: 'smg',  name: 'UZI SIL.', price: 1400, url: 'assets/models/uzi_silenciada.glb', zOff: 0.55, yOff: 1.55, wallScale: 1.75, counterScale: 1.22, rotY: Math.PI * 0.5, boardW: 1.12, boardH: 0.62 },
      { key: 'ak',   itemKey: 'ak',   name: 'AK-47 SIL.', price: 2200, url: 'assets/models/ak47_silenciada.glb', zOff: 2.45, yOff: 1.55, wallScale: 1.62, counterScale: 1.08, rotY: Math.PI * 0.5, boardW: 1.36, boardH: 0.62 }
    ];

    const armoryDisplays = [];
    const armoryWeaponTemplates = {};
    const leftWallX = cx - 5.95;

    for (const ws of weaponSpecs) {
      const mount = new THREE.Group();
      mount.position.set(leftWallX, by + ws.yOff, cz + ws.zOff);
      WORLD_ROOT.add(mount);

      const board = new THREE.Mesh(new THREE.BoxGeometry(0.08, ws.boardH, ws.boardW), rackBoardMat);
      mount.add(board);

      for (const pzOff of [-ws.boardW * 0.25, ws.boardW * 0.25]) {
        const peg = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.04, 0.04), rackPegMat);
        peg.position.set(0.11, -0.06, pzOff);
        mount.add(peg);
      }

      const sign = makeArmorySign(ws.name, '$' + ws.price, Math.min(ws.boardW, 1.05), 0.28);
      sign.position.set(0.06, -ws.boardH * 0.5 - 0.19, 0);
      sign.rotation.y = Math.PI * 0.5;
      mount.add(sign);

      const modelSlot = new THREE.Group();
      modelSlot.position.set(0.16, 0.02, 0);
      mount.add(modelSlot);

      armoryDisplays.push({
        id: 'w_' + ws.key,
        kind: 'weapon',
        itemKey: ws.itemKey,
        gunKey: ws.key,
        name: ws.name,
        price: ws.price,
        x: leftWallX + 0.55,
        y: by + ws.yOff,
        z: cz + ws.zOff,
        wallScale: ws.wallScale,
        counterScale: ws.counterScale,
        available: true,
        restockT: 0,
        mount,
        modelSlot
      });
    }

    /* Estante y 3 cajas de munición en la pared derecha (despejado de las cajas tácticas en cz - 3.3 .. -0.05) */
    const rightWallX = cx + 5.88;
    const shelfMat = markShared(new THREE.MeshLambertMaterial({ color: 0x32363c }));
    const shelfBoard = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.06, 3.65), shelfMat);
    shelfBoard.position.set(rightWallX - 0.12, by + 1.12, cz + 2.05);
    shelfBoard.castShadow = true;
    WORLD_ROOT.add(shelfBoard);

    for (const bz of [0.65, 2.05, 3.45]) {
      const bracket = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.26, 0.06), rackPegMat);
      bracket.position.set(rightWallX - 0.08, by + 0.96, cz + bz);
      WORLD_ROOT.add(bracket);
    }

    const ammoZOffsets = [0.85, 2.05, 3.25];
    for (let i = 0; i < ammoZOffsets.length; i++) {
      const az = cz + ammoZOffsets[i];
      const mount = new THREE.Group();
      mount.position.set(rightWallX - 0.14, by + 1.15, az);
      WORLD_ROOT.add(mount);

      const modelSlot = new THREE.Group();
      const boxMesh = makeAmmoBoxMesh(1.0);
      boxMesh.rotation.y = -Math.PI * 0.5;
      modelSlot.add(boxMesh);
      mount.add(modelSlot);

      const sign = makeArmorySign('BALAS x30', '$60', 0.82, 0.24);
      sign.position.set(-0.22, -0.20, 0);
      sign.rotation.y = -Math.PI * 0.5;
      mount.add(sign);

      armoryDisplays.push({
        id: 'ammo_' + i,
        kind: 'ammo',
        itemKey: 'muni',
        gunKey: null,
        name: 'Munición x30',
        price: 60,
        ammoAmt: 30,
        x: rightWallX - 0.55,
        y: by + 1.25,
        z: az,
        wallScale: 1.0,
        counterScale: 0.92,
        available: true,
        restockT: 0,
        mount,
        modelSlot
      });
    }

    /* Grupo visual para los ítems apoyados sobre el mostrador */
    const counterItemsGroup = new THREE.Group();
    counterItemsGroup.position.set(cx, by + 1.07, cz + 2.2);
    WORLD_ROOT.add(counterItemsGroup);

    /* Cargar los GLB reales de las 4 armas fusionados en 1-2 draw calls c/u para exhibidores y escopeta del vendedor */
    const armoryWepOpaqueMat = markShared(new THREE.MeshLambertMaterial({ color: 0xffffff, vertexColors: true }));
    const armoryWepEmissiveMat = markShared(new THREE.MeshBasicMaterial({ color: 0xffffff, vertexColors: true }));
    const loadArmoryWeapons = (tries = 0) => {
      if (typeof THREE.GLTFLoader === 'undefined') {
        if (tries < 60) setTimeout(() => loadArmoryWeapons(tries + 1), 150);
        return;
      }
      const loader = new THREE.GLTFLoader();
      const identityMat = new THREE.Matrix4();
      for (const ws of weaponSpecs) {
        loader.load(
          ws.url,
          gl => {
            const rawRoot = gl.scene;
            rawRoot.updateMatrixWorld(true);
            const opaqueItems = [];
            const emissiveItems = [];
            const origMats = new Set();
            rawRoot.traverse(o => {
              if (!o.isMesh || !o.geometry) return;
              const sm = Array.isArray(o.material) ? o.material[0] : o.material;
              if (Array.isArray(o.material)) {
                for (let k = 0; k < o.material.length; k++) if (o.material[k]) origMats.add(o.material[k]);
              } else if (sm) {
                origMats.add(sm);
              }
              const geom = o.geometry.clone();
              if (!o.matrixWorld.equals(identityMat)) geom.applyMatrix4(o.matrixWorld);
              o.geometry.dispose();
              const hasEm = !!(sm && sm.emissive && (sm.emissive.r + sm.emissive.g + sm.emissive.b > 0.05));
              if (hasEm) {
                emissiveItems.push({ geom, color: sm.emissive.clone() });
              } else {
                opaqueItems.push({ geom, color: sm && sm.color ? sm.color.clone() : new THREE.Color(0x222222) });
              }
            });
            for (const om of origMats) om.dispose();

            const root = new THREE.Group();
            if (opaqueItems.length) {
              const g = markShared(mergeColoredGeometries(opaqueItems));
              const m = new THREE.Mesh(g, armoryWepOpaqueMat);
              m.castShadow = false;
              root.add(m);
            }
            if (emissiveItems.length) {
              const g = markShared(mergeColoredGeometries(emissiveItems));
              const m = new THREE.Mesh(g, armoryWepEmissiveMat);
              m.castShadow = false;
              root.add(m);
            }
            armoryWeaponTemplates[ws.key] = root;

            const disp = armoryDisplays.find(d => d.gunKey === ws.key);
            if (disp) {
              const wallClone = root.clone(true);
              wallClone.scale.setScalar(ws.wallScale);
              wallClone.rotation.set(0, ws.rotY, 0);
              wallClone.traverse(ch => { if (ch.isMesh) ch.userData.editableId = 'landmark_armory'; });
              disp.modelSlot.add(wallClone);
            }

            if (ws.key === 'esc') {
              const vnShotgun = root.clone(true);
              vnShotgun.scale.setScalar(1.08);
              vnShotgun.position.set(0, 0, 0.06);
              vnGunGroup.add(vnShotgun);
            }
          },
          undefined,
          err => console.warn('Error cargando arma de armería', ws.url, err)
        );
      }
    };
    loadArmoryWeapons();

    worldRefs.armory = {
      cx, cz, by,
      bounds: { xMin: cx - 6.45, xMax: cx + 6.45, zMin: cz - 5.65, zMax: cz + 5.85 },
      exitZ: cz - 5.75,
      counter: { x: cx, z: cz + 1.65, y: by + 1.07, r: 2.35, exitX: cx + 4.35, exitZ: cz + 2.2 },
      displays: armoryDisplays,
      weaponTemplates: armoryWeaponTemplates,
      makeAmmoBoxMesh,
      counterItemsGroup,
      cart: [],
      onCounter: [],
      vendor: {
        m: vn,
        gunGroup: vnGunGroup,
        x: vnHomeX,
        z: vnHomeZ,
        homeX: vnHomeX,
        homeZ: vnHomeZ,
        baseY: by + 0.02,
        yaw: Math.PI,
        hp: 100,
        maxHp: 100,
        dead: false,
        hostile: false,
        leavingCounter: false,
        shootCd: 0.8,
        respawnT: 0,
        walkPhase: 0
      }
    };

    shops.push({
      x: cx, z: cz + 0.7, t: 'gun', r: 3.4, npc: vn, always: 1,
      items: ['pist', 'esc', 'smg', 'ak', 'muni'],
      cam: [cx + 3.8, by + 1.95, cz - 0.8], look: [cx, by + 1.55 * PERSON_SCALE, cz + 3.55],
      hi: ['Agarrá las armas o balas de las paredes y apoyalas acá para pagar.']
    });

    LM.push({ n: 'Armería', x: cx, z: cz - 6 });
    sp.push([cx, cz, 0x37474f]);
  };

  /* ===== 4. COLOCAR TODOS LOS EDIFICIOS EMBLEMÁTICOS (MOVIBLES EN VISOR Y JUEGO) ===== */
  buildMovableLandmark('landmark_fortress', 'Fortaleza del Cerro', FORT_X, FORT_Z, FORT_Y, 34, () => fortress(FORT_Y), { fixedY: FORT_Y, height: 18 });
  buildMovableLandmark('landmark_balcon', 'Balcón del Cerro', BALCON_X, BALCON_Z, BALCON_Y, 18, () => balcon(BALCON_X, BALCON_Z, BALCON_Y), { fixedY: BALCON_Y, height: 6 });
  buildMovableLandmark('landmark_mansion', 'Mansión Privada', MANSION_X, MANSION_Z, _mansionBaseY, 19, () => mansionEstate(MANSION_X, MANSION_Z, _mansionBaseY), {
    height: 12,
    onTransformPos(xfPt, rotY) {
      const mp = xfPt(MANSION_X, MANSION_Z);
      const evp = xfPt(MANSION_X - 8.7, MANSION_Z - 9.5);
      world.mansionPos = { x: mp[0], z: mp[1], frontDir: -1, evX: evp[0], evZ: evp[1], evA: Math.PI + rotY };
    }
  });
  buildMovableLandmark('landmark_dealership', 'Los Diablos Custom', DEAL_X, DEAL_Z, DEALERSHIP_Y, 19, () => losDiablosGarage(DEAL_X, DEAL_Z, DEALERSHIP_Y), {
    height: 8,
    defaultRotY: DEAL_ROT_Y,
    onTransformPos(xfPt, rotY) {
      const dp = xfPt(DEAL_X, DEAL_Z);
      const gp = xfPt(DEAL_X - 4.5, DEAL_Z - 5.8);
      const yp = xfPt(DEAL_X + DEAL_PARK_X, DEAL_Z + 5.6);
      const lp_ = xfPt(DEAL_X + DEAL_PARK_X, DEAL_Z + 10.2);
      const hp_ = xfPt(DEAL_X + DEAL_PARK_X, DEAL_Z + 14.8);
      world.tuningBay = { hx: gp[0], hz: gp[1], rotY };
      world.dealershipPos = { x: dp[0], z: dp[1], ykX: yp[0], ykZ: yp[1], ykA: -Math.PI / 2 + rotY, lamboX: lp_[0], lamboZ: lp_[1], lamboA: -Math.PI / 2 + rotY, huracanX: hp_[0], huracanZ: hp_[1], huracanA: -Math.PI / 2 + rotY };
    }
  });
  buildMovableLandmark('landmark_plaza_feria', 'Plaza de la Feria', FERIA_X, FERIA_Z, FERIA_Y, 19, () => plaza(FERIA_X, FERIA_Z, 'PLAZA', FERIA_Y), {
    height: 5,
    onTransformPos(xfPt) { const fp = xfPt(FERIA_X, FERIA_Z); world.feriaPos = { x: fp[0], z: fp[1] }; }
  });
  buildMovableLandmark('landmark_plaza_oeste', 'Plaza Oeste', PLAZA2_X, PLAZA2_Z, PLAZA2_Y, 18, () => plaza(PLAZA2_X, PLAZA2_Z, 'PLAZA', PLAZA2_Y), { height: 5 });
  buildMovableLandmark('landmark_liceo', 'Liceo', LICEO_X, LICEO_Z, LICEO_Y, 19, () => liceo(LICEO_X, LICEO_Z, LICEO_Y), { height: 9 });
  buildMovableLandmark('landmark_pizza', 'Pizzería Lele', PIZZA_X, PIZZA_Z, PIZZA_Y, 9, () => pizza(PIZZA_X, PIZZA_Z, PIZZA_Y), { height: 8 });
  buildMovableLandmark('landmark_electro', 'Electrónica Tecno Casabó', ELECTRO_X, ELECTRO_Z, ELECTRO_Y, 10, () => electro(ELECTRO_X, ELECTRO_Z, ELECTRO_Y), { height: 7 });
  buildMovableLandmark('landmark_armory', 'Armería', ARM_X, ARM_Z, ARM_Y, 10, () => armoryBuilding(ARM_X, ARM_Z, ARM_Y), { height: 7 });

  /* Isla central ajardinada de la Rotonda de Casabó (movible como landmark sin duplicarse al reconstruir calles) */
  {
    const rotY0 = getTerrainHeight(ROTONDA_X, ROTONDA_Z);
    const rotRadius = ROTONDA_R - 5.2;
    buildMovableLandmark('landmark_rotonda', 'Rotonda de Casabó', ROTONDA_X, ROTONDA_Z, rotY0, rotRadius + 1, () => {
      cyl(rotRadius, 0.65, 0xb8b2a6, ROTONDA_X, rotY0, ROTONDA_Z, false, 24);
      cyl(ROTONDA_R - 5.9, 0.76, 0x4f9a45, ROTONDA_X, rotY0, ROTONDA_Z, false, 24);
      cyl(3.8, 0.92, 0xd8d1c2, ROTONDA_X, rotY0, ROTONDA_Z, false, 18);
      cyl(2.2, 1.35, 0x9e978b, ROTONDA_X, rotY0 + 0.6, ROTONDA_Z, false, 14);
      GameState.world.circleColliders = GameState.world.circleColliders || [];
      GameState.world.circleColliders.push({ x: ROTONDA_X, z: ROTONDA_Z, r: rotRadius });
      B(1.6, 3.6, 1.6, 0xd8d2c6, ROTONDA_X, rotY0 + 1.8, ROTONDA_Z, false);
      B(1.1, 2.4, 1.1, 0xeae4d8, ROTONDA_X, rotY0 + 5.4, ROTONDA_Z, false);
      cyl(0.14, 5.2, 0xdddddd, ROTONDA_X, rotY0 + 7.6, ROTONDA_Z, false, 8);
      B(2.5, 1.4, 0.1, 0x6ab7ff, ROTONDA_X + 1.3, rotY0 + 11.2, ROTONDA_Z, false);
      for (let fk = 0; fk < 8; fk++) {
        const fa = (fk / 8) * Math.PI * 2;
        const fx = ROTONDA_X + Math.cos(fa) * 5.2;
        const fz = ROTONDA_Z + Math.sin(fa) * 5.2;
        B(1.2, 0.45, 1.2, (fk & 1) ? 0xe53935 : 0xffca28, fx, rotY0 + 0.75, fz, false, false);
        if ((fk & 1) === 0) {
          pl.push({ x: fx, y: rotY0 + 0.75, z: fz, sx: 0.18, sy: 3.6, sz: 0.18, c: 0x37474f });
          lp.push({ x: fx, y: rotY0 + 4.5, z: fz, sx: 0.36, sy: 0.36, sz: 0.36, c: 0xfff3c0 });
        }
      }
      LM.push({ n: 'Rotonda de Casabó', x: ROTONDA_X, z: ROTONDA_Z });
    }, { height: 12 });
  }

  /* Puertas de Estadio y Supermercado en exterior */
  const gate = (gx, gz, w, d, c, name, k, hh, by) => {
    foundation(gx, gz, w + 2.5, d + 2.5, by, 3.2, 0x8d8a82);
    B(w, hh, d, c, gx, by + 0.2, gz, true);
    B(w + 0.6, 0.5, d + 0.6, 0x333333, gx, by + hh + 0.2, gz, false);
    B(0.2, 3, 2.4, 0x4e342e, gx + w / 2 + 0.1, by + 0.2, gz, false);
    LM.push({ n: name, x: gx, z: gz });
    return { x: gx + w / 2 + 1.8, z: gz, k };
  };
  buildMovableLandmark('landmark_estadio', 'Estadio', EST_X, EST_Z, EST_Y, 10, () => {
    GT.push(gate(EST_X, EST_Z, 10, 7, 0x1565c0, 'ESTADIO', 'est', 7, EST_Y));
    B(10.2, 0.7, 7.2, 0xd32f2f, EST_X, EST_Y + 4.6, EST_Z, false);
    B(10.2, 0.7, 7.2, 0xffd600, EST_X, EST_Y + 1.2, EST_Z, false);
    B(2.4, 2.6, 2.2, 0x1565c0, EST_X + 6.8, EST_Y + 0.2, EST_Z - 4.4, true);
    B(2.4, 2.6, 2.2, 0xffd600, EST_X + 6.8, EST_Y + 0.2, EST_Z + 4.4, true);
  }, { height: 8 });
  buildMovableLandmark('landmark_super', 'Supermercado', SUP_X, SUP_Z, SUP_Y, 8, () => {
    GT.push(gate(SUP_X, SUP_Z, 8, 6, 0x2e7d32, 'SUPERMERCADO', 'sup', 5, SUP_Y));
    B(2.0, 0.22, 6.2, 0x43a047, SUP_X + 4.8, SUP_Y + 3.2, SUP_Z, false);
    B(1.6, 1.1, 3.2, 0xb0bec5, SUP_X + 4.5, SUP_Y + 0.2, SUP_Z - 4.8, true);
  }, { height: 6 });

  /* Paradas de ómnibus panorámicas (Casabó y Villa del Cerro), apoyadas limpiamente sobre onSlab */
  let _busStopSeq = 0;
  const busStop = (bx, bz, rotZ = 0, customOpts = null) => {
    const id = customOpts?.id || ('busStop_' + (_busStopSeq++));
    const by = Math.max(getTerrainHeight(bx, bz), onSlab(bx, bz) - 0.10);
    return buildMovableLandmark(id, 'Parada de Ómnibus', bx, bz, by, 3.2, () => {
      B(rotZ ? 1.8 : 4.2, 0.14, rotZ ? 4.2 : 1.8, 0xb0bec5, bx, by + 0.1, bz, false);
      B(rotZ ? 0.18 : 3.8, 2.4, rotZ ? 3.8 : 0.18, 0x1565c0, bx + (rotZ ? -0.75 : 0), by + 0.2, bz + (rotZ ? 0 : -0.75), true);
      B(rotZ ? 2.0 : 4.4, 0.18, rotZ ? 4.4 : 2.0, 0x1976d2, bx, by + 2.6, bz, false);
      B(rotZ ? 0.65 : 2.6, 0.48, rotZ ? 2.6 : 0.65, 0x8d6e63, bx, by + 0.25, bz, true);
    }, {
      kind: 'busStop', subType: 'busStop', halfW: rotZ ? 1.2 : 2.3, halfD: rotZ ? 2.3 : 1.2, height: 3.0,
      isCustom: !!customOpts, parentGroup: customOpts?.parentGroup
    });
  };
  busStop(-46, -12, 0);
  busStop(255, -14, 1);
  busStop(255, -14 + VC_DZ, 1);
  busStop(273, 56 + VC_DZ, 1);

  /* ===== VILLA DEL CERRO (ZONA ESTE CUADRICULADA, ESTILO CLÁSICO DE MANZANAS) ===== */
  _activeRng = _rngVc;
  const vcGrid = sampledRoutes.vcGrid;
  const getVcBlockInnerBounds = (vi, vj) => ({
    x0: vcGrid.nsX[vi] + vcGrid.nsHw[vi] + SIDEWALK_TOTAL_W,
    x1: vcGrid.nsX[vi + 1] - vcGrid.nsHw[vi + 1] - SIDEWALK_TOTAL_W,
    z0: vcGrid.ewZ[vj] + vcGrid.ewHw[vj] + SIDEWALK_TOTAL_W,
    z1: vcGrid.ewZ[vj + 1] - vcGrid.ewHw[vj + 1] - SIDEWALK_TOTAL_W
  });
  buildMovableLandmark('landmark_plaza_vc', 'Plaza Villa del Cerro', VC_PLAZA_X, VC_PLAZA_Z, VC_PLAZA_Y, 18, () => {
    plaza(VC_PLAZA_X, VC_PLAZA_Z, 'PLAZA VILLA DEL CERRO', VC_PLAZA_Y, getVcBlockInnerBounds(1, 6));
  }, { height: 5 });
  /* Cancha barrial del Cerro (336, 96 + VC_DZ) encajada dentro de sus 4 veredas perimetrales */
  buildMovableLandmark('landmark_cancha_vc', 'Cancha Villa del Cerro', VC_CANCHA_X, VC_CANCHA_Z, VC_CANCHA_Y, 18, () => {
    const cx = VC_CANCHA_X, cz = VC_CANCHA_Z, by = VC_CANCHA_Y;
    const cb = getVcBlockInnerBounds(2, 9);
    foundation((cb.x0 + cb.x1) * 0.5, (cb.z0 + cb.z1) * 0.5, (cb.x1 - cb.x0) + 0.08, (cb.z1 - cb.z0) + 0.08, by, 3.4, 0xa9a8a2);
    B(32, 0.14, 24, 0x2e7d32, cx, by + 0.2, cz, false);
    B(0.18, 0.16, 24, 0xffffff, cx, by + 0.22, cz, false);
    for (const s of [-1, 1]) {
      B(0.2, 2.4, 0.2, 0xffffff, cx + s * 15.5, by + 0.2, cz - 2.2, false);
      B(0.2, 2.4, 0.2, 0xffffff, cx + s * 15.5, by + 0.2, cz + 2.2, false);
      B(0.2, 0.2, 4.6, 0xffffff, cx + s * 15.5, by + 2.6, cz, false);
    }
    B(22, 1.3, 2.4, 0x9e9e9e, cx, by + 0.2, cz + 14.5, true);
    LM.push({ n: 'Cancha Villa del Cerro', x: cx, z: cz });
    sp.push([cx, cz, 0x2e7d32]);
  }, { height: 4 });

  /* Manzanas cuadriculadas 5x14 de Villa del Cerro (encajadas exactamente en sus 4 veredas perimetrales) */
  const HOUSE_DENSITY = 0.60; /* 40% menos densidad de casas */
  const shouldKeepHouse = (idx) => (((Math.imul(idx + 1, 2654435761) >>> 0) % 100) < Math.round(HOUSE_DENSITY * 100));
  let _densitySlot = 0;
  const vcKiosks = new Set(['0,2', '1,3', '2,1', '1,5', '3,4', '4,2', '4,5', '1,7', '3,8', '4,9', '1,11', '3,12']);
  const vcSmallPool = ['casa_01', 'casa_02'];
  const vcMedPool = ['casa_03', 'casa_04', 'casa_05', 'casa_06'];
  const vcChaletPool = ['casa_04', 'casa_05', 'casa_06'];
  const vcSlopedBlocks = [];
  for (let vi = 0; vi < 5; vi++) {
    for (let vj = 0; vj < 14; vj++) {
      const cx = 216 + vi * 48 + 24;
      const cz = -168 + vj * 48 + 24;
      if (cx === VC_PLAZA_X && cz === VC_PLAZA_Z) continue;
      if (cx === VC_CANCHA_X && cz === VC_CANCHA_Z) continue;
      if (cx === MANSION_X && cz === MANSION_Z) continue;
      const bb = getVcBlockInnerBounds(vi, vj);
      /* Recolectar huellas de casas/kioscos para construir el cemento base siguiendo el relieve sin tapar casas */
      const blockFootprints = [];
      vcSlopedBlocks.push({
        cx, cz,
        x0: bb.x0 - 0.04, x1: bb.x1 + 0.04,
        z0: bb.z0 - 0.04, z1: bb.z1 + 0.04,
        footprints: blockFootprints
      });
      _vcBlockFootprints = blockFootprints;

      /* Asegurar que ninguna casa ni kiosco sobresalga sobre las veredas en avenidas anchas */
      const placeVcHouse = (modelId, hx, hz, ax, sg) => {
        if (!shouldKeepHouse(_densitySlot++)) {
          _houseSeq++;
          return;
        }
        const def = HOUSE_BY_ID[modelId] || HOUSE_DEFS[0];
        const halfW = (ax ? def.depth : def.width) * 0.5 + 0.12;
        const halfD = (ax ? def.width : def.depth) * 0.5 + 0.12;
        const clampedX = Math.max(bb.x0 + halfW, Math.min(bb.x1 - halfW, hx));
        const clampedZ = Math.max(bb.z0 + halfD, Math.min(bb.z1 - halfD, hz));
        placeHouse(modelId, clampedX, clampedZ, ax, sg);
      };

      const hasKiosk = vcKiosks.has(vi + ',' + vj);
      if (hasKiosk) {
        const kx = Math.min(bb.x1 - 4.55, cx + 11.0);
        kiosk(kx, cz);
        if (((vi + vj) & 1) === 0) {
          /* Manzana con kiosco + 7 casas compactas (casa_01..casa_02) */
          for (const s of [-1, 1]) {
            placeVcHouse(wPick(vcSmallPool), cx - 10.8, cz + s * 11.4, 0, s);
            placeVcHouse('casa_01', cx, cz + s * 11.4, 0, s);
            placeVcHouse(wPick(vcSmallPool), cx + 10.8, cz + s * 11.4, 0, s);
          }
          placeVcHouse(wPick(vcSmallPool), cx - 11.5, cz, 1, -1);
          tree(cx - 2.4, cz - 2.0);
          tree(cx - 2.4, cz + 2.0);
        } else {
          /* Manzana con kiosco + 4 casas medianas (casa_03..casa_04) + 1 casa chica oeste */
          for (const s of [-1, 1]) {
            placeVcHouse((s < 0 ? 'casa_03' : 'casa_04'), cx - 8.2, cz + s * 11.2, 0, s);
            placeVcHouse((s < 0 ? 'casa_04' : 'casa_03'), cx + 8.2, cz + s * 11.2, 0, s);
          }
          placeVcHouse(wPick(vcSmallPool), cx - 11.4, cz, 1, -1);
          tree(cx - 2.0, cz);
        }
        continue;
      }

      const pat = (vi * 3 + vj * 5) % 6;
      if (pat === 0) {
        /* Manzana compacta de barrio: hasta 8 casas chicas (casa_01..casa_02) */
        for (const s of [-1, 1]) {
          placeVcHouse(wPick(vcSmallPool), cx - 10.8, cz + s * 11.4, 0, s);
          placeVcHouse('casa_01', cx, cz + s * 11.4, 0, s);
          placeVcHouse(wPick(vcSmallPool), cx + 10.8, cz + s * 11.4, 0, s);
          placeVcHouse(wPick(vcSmallPool), cx + s * 11.5, cz, 1, s);
        }
        tree(cx - 2.2, cz - 1.8);
        tree(cx + 2.2, cz + 1.8);
      } else if (pat === 1) {
        /* Manzana residencial media N-S: 4 casas (casa_03..casa_06) */
        for (const s of [-1, 1]) {
          placeVcHouse(wPick(vcMedPool), cx - 8.2, cz + s * 9.6, 0, s);
          placeVcHouse(wPick(vcMedPool), cx + 8.2, cz + s * 9.6, 0, s);
        }
        tree(cx - 3.0, cz);
        tree(cx + 3.0, cz);
      } else if (pat === 2) {
        /* Manzana residencial media E-O: 4 casas (casa_03..casa_06) */
        for (const s of [-1, 1]) {
          placeVcHouse(wPick(vcMedPool), cx + s * 9.6, cz - 8.2, 1, s);
          if (vi === 2 && vj === 13 && s === 1) {
            /* Cuadra 3 de abajo hacia la derecha frente a la playa: puerta especial del vendedor de Palanca */
            const pHx = cx + 9.6;
            const pHz = cz + 8.2;
            const pDef = HOUSE_BY_ID.casa_05;
            const pHalfW = pDef.depth * 0.5 + 0.12;
            const pHalfD = pDef.width * 0.5 + 0.12;
            const cHx = Math.max(bb.x0 + pHalfW, Math.min(bb.x1 - pHalfW, pHx));
            const cHz = Math.max(bb.z0 + pHalfD, Math.min(bb.z1 - pHalfD, pHz));
            placeHouse('casa_05', cHx, cHz, 1, 1);

            const rotY = houseRotY(1, 1);
            const cosR = Math.cos(rotY);
            const sinR = Math.sin(rotY);
            const lx = pDef.doorLocal.x;
            const lzDoor = Math.max(pDef.doorLocal.z, pDef.colliderHalfD);
            const doorX = cHx + lx * cosR + lzDoor * sinR;
            const doorZ = cHz - lx * sinR + lzDoor * cosR;
            const byDoor = getTerrainHeight(cHx, cHz);
            const lzMat = lzDoor + 0.52;
            const matX = cHx + lx * cosR + lzMat * sinR;
            const matZ = cHz - lx * sinR + lzMat * cosR;
            const matY = Math.max(byDoor + 0.21, getTerrainHeight(matX, matZ) + 0.06);
            doorMats.push({
              x: matX, y: matY, z: matZ,
              ry: rotY, sx: 1.55, sy: 0.06, sz: 0.85,
              c: 0x8d5a3b
            });

            const lzNpc = lzDoor + 1.25;
            const npcX = cHx + lx * cosR + lzNpc * sinR;
            const npcZ = cHz - lx * sinR + lzNpc * cosR;
            const lzOut = lzDoor + 1.85;
            const outX = cHx + lx * cosR + lzOut * sinR;
            const outZ = cHz - lx * sinR + lzOut * cosR;
            const npcY = byDoor + 0.15;
            const palancaShop = {
              x: npcX,
              z: npcZ,
              t: 'palancaDealer',
              r: 3.4,
              always: 1,
              active: false,
              items: ['palanca'],
              cam: [npcX + 3.0 * sinR + 0.5 * cosR, npcY + 1.85 * PERSON_SCALE, npcZ + 3.0 * cosR - 0.5 * sinR],
              look: [npcX, npcY + 1.45 * PERSON_SCALE, npcZ],
              hi: ['¿Qué golpeás así? Tengo Palanca de la buena a $450.']
            };
            shops.push(palancaShop);
            world.palancaShop = palancaShop;
            world.palancaDoor = {
              x: doorX,
              y: byDoor + 1.35,
              z: doorZ,
              baseY: byDoor,
              r: 1.05,
              npcX,
              npcZ,
              rotY,
              outX,
              outZ,
              outA: rotY,
              houseX: cHx,
              houseZ: cHz
            };
          } else {
            placeVcHouse(wPick(vcMedPool), cx + s * 9.6, cz + 8.2, 1, s);
          }
        }
        tree(cx, cz - 3.0);
        tree(cx, cz + 3.0);
      } else if (pat === 3) {
        /* Manzana chalets y dúplex: 2 casa_07 en diagonal + 2 casa_04..casa_06 */
        placeVcHouse('casa_07', cx - 8.4, cz - 9.4, 0, -1);
        placeVcHouse(wPick(vcChaletPool), cx + 8.4, cz - 9.4, 0, -1);
        placeVcHouse(wPick(vcChaletPool), cx - 8.4, cz + 9.4, 0, 1);
        placeVcHouse('casa_07', cx + 8.4, cz + 9.4, 0, 1);
        tree(cx - 3.4, cz);
        tree(cx + 3.4, cz);
      } else if (pat === 4) {
        /* Manzana quinta grande: 2 casonas (casa_08 + casa_07/casa_08) con jardines arbolados */
        if (((vi + vj) & 1) === 0) {
          placeVcHouse('casa_08', cx, cz - 8.6, 0, -1);
          placeVcHouse(((vi + vj) % 4 === 0) ? 'casa_08' : 'casa_07', cx, cz + 8.6, 0, 1);
          tree(cx - 12.6, cz - 10.2, null, 'quinta');
          tree(cx + 12.6, cz - 10.2, null, 'quinta');
          tree(cx - 12.6, cz + 10.2, null, 'quinta');
          tree(cx + 12.6, cz + 10.2, null, 'quinta');
        } else {
          placeVcHouse('casa_08', cx - 8.6, cz, 1, -1);
          placeVcHouse('casa_07', cx + 8.6, cz, 1, 1);
          tree(cx - 10.2, cz - 12.6, null, 'quinta');
          tree(cx + 10.2, cz - 12.6, null, 'quinta');
          tree(cx - 10.2, cz + 12.6, null, 'quinta');
          tree(cx + 10.2, cz + 12.6, null, 'quinta');
        }
      } else {
        /* Manzana quinta mixta: 1 casa_08 al Norte + 2 casas medianas (casa_04..casa_06) al Sur */
        placeVcHouse('casa_08', cx, cz - 8.6, 0, -1);
        placeVcHouse(wPick(vcChaletPool), cx - 8.2, cz + 9.8, 0, 1);
        placeVcHouse(wPick(vcChaletPool), cx + 8.2, cz + 9.8, 0, 1);
        tree(cx - 12.8, cz - 8.6, null, 'quinta');
        tree(cx + 12.8, cz - 8.6, null, 'quinta');
      }
    }
  }
  _vcBlockFootprints = null;

  /* Bases de cemento inclinadas para las manzanas de Villa del Cerro: ajustadas al borde interno exacto de las 4 veredas */
  {
    const SEG = 20;
    const STRIDE = SEG + 1;
    const CONCRETE_OFF = 0.05;
    const CLAMP_MARGIN = 1.6;
    const SKIRT_DROP = 0.65;
    const UV_SCALE = 0.14;

    const slabChunks = new Map();
    const gridY = new Float32Array(STRIDE * STRIDE);

    for (let bi = 0; bi < vcSlopedBlocks.length; bi++) {
      const blk = vcSlopedBlocks[bi];
      const { cx, cz, x0, x1, z0, z1, footprints: fps } = blk;
      const slabW = x1 - x0;
      const slabD = z1 - z0;
      const stepX = slabW / SEG;
      const stepZ = slabD / SEG;
      const gx = Math.floor(cx * WORLD_CHUNK_INV);
      const gz = Math.floor(cz * WORLD_CHUNK_INV);
      const key = gx + ',' + gz;
      let ch = slabChunks.get(key);
      if (!ch) {
        ch = {
          gx, gz,
          pos: [], uv: [], idx: [],
          minX: Infinity, minY: Infinity, minZ: Infinity,
          maxX: -Infinity, maxY: -Infinity, maxZ: -Infinity
        };
        slabChunks.set(key, ch);
      }

      const topBaseVert = ch.pos.length / 3;

      for (let iz = 0; iz <= SEG; iz++) {
        const vz = z0 + iz * stepZ;
        for (let ix = 0; ix <= SEG; ix++) {
          const vx = x0 + ix * stepX;
          const baseY = getTerrainHeight(vx, vz) + CONCRETE_OFF;
          let vy = baseY;
          for (let fi = 0; fi < fps.length; fi++) {
            const fp = fps[fi];
            const ex = Math.max(0, Math.abs(vx - fp.x) - fp.hw);
            const ez = Math.max(0, Math.abs(vz - fp.z) - fp.hd);
            if (ex < CLAMP_MARGIN && ez < CLAMP_MARGIN) {
              const d = Math.hypot(ex, ez);
              if (d < CLAMP_MARGIN) {
                const t = smoothstep(0, CLAMP_MARGIN, d);
                const cap = fp.capY * (1 - t) + baseY * t;
                if (cap < vy) vy = cap;
              }
            }
          }
          gridY[iz * STRIDE + ix] = vy;
          ch.pos.push(vx, vy, vz);
          ch.uv.push(ix * stepX * UV_SCALE, iz * stepZ * UV_SCALE);
          if (vx < ch.minX) ch.minX = vx;
          if (vx > ch.maxX) ch.maxX = vx;
          if (vy - SKIRT_DROP < ch.minY) ch.minY = vy - SKIRT_DROP;
          if (vy > ch.maxY) ch.maxY = vy;
          if (vz < ch.minZ) ch.minZ = vz;
          if (vz > ch.maxZ) ch.maxZ = vz;
        }
      }

      /* Cara superior mirando hacia +Y */
      for (let iz = 0; iz < SEG; iz++) {
        const row0 = topBaseVert + iz * STRIDE;
        const row1 = topBaseVert + (iz + 1) * STRIDE;
        for (let ix = 0; ix < SEG; ix++) {
          const a = row0 + ix;
          const b = row0 + ix + 1;
          const c = row1 + ix;
          const d = row1 + ix + 1;
          ch.idx.push(a, c, b, b, c, d);
        }
      }

      /* Falda perimetral vertical corta para evitar huecos en los 4 bordes */
      const addSkirtSide = (getCoord, stepLen, flip) => {
        const baseV = ch.pos.length / 3;
        for (let i = 0; i <= SEG; i++) {
          const { x, z, y } = getCoord(i);
          ch.pos.push(x, y, z, x, y - SKIRT_DROP, z);
          ch.uv.push(i * stepLen * UV_SCALE, 0, i * stepLen * UV_SCALE, SKIRT_DROP * UV_SCALE);
        }
        for (let i = 0; i < SEG; i++) {
          const t0 = baseV + i * 2;
          const b0 = t0 + 1;
          const t1 = t0 + 2;
          const b1 = t0 + 3;
          if (flip) ch.idx.push(t0, b0, t1, t1, b0, b1);
          else ch.idx.push(t0, t1, b0, t1, b1, b0);
        }
      };
      /* Norte (-Z), Sur (+Z), Oeste (-X), Este (+X) */
      addSkirtSide(i => ({ x: x0 + i * stepX, z: z0, y: gridY[i] }), stepX, false);
      addSkirtSide(i => ({ x: x0 + i * stepX, z: z1, y: gridY[SEG * STRIDE + i] }), stepX, true);
      addSkirtSide(i => ({ x: x0, z: z0 + i * stepZ, y: gridY[i * STRIDE] }), stepZ, true);
      addSkirtSide(i => ({ x: x1, z: z0 + i * stepZ, y: gridY[i * STRIDE + SEG] }), stepZ, false);
    }

    const vcSlabMat = markShared(new THREE.MeshLambertMaterial({
      map: wl,
      color: 0xa9a8a2,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1
    }));
    for (const ch of slabChunks.values()) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(ch.pos, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(ch.uv, 2));
      geo.setIndex(ch.idx);
      geo.computeVertexNormals();
      geo.computeBoundingBox();
      geo.computeBoundingSphere();
      const mesh = new THREE.Mesh(geo, vcSlabMat);
      mesh.castShadow = false;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      WORLD_ROOT.add(mesh);
      registerWorldChunkMesh(ch.gx, ch.gz, mesh, ch.minX, ch.minY, ch.minZ, ch.maxX, ch.maxY, ch.maxZ, false, false);
    }
  }

  /* ===== PLAYA DEL CERRO, RAMBLA DE LADRILLOS, PARQUE CON ÁRBOLES AÑOSOS Y CANCHA AZUL ===== */
  {
    const px0 = 210, px1 = 464, pW = px1 - px0, pCx = (px0 + px1) * 0.5;
    const rn = Math.random;

    /* Textura de vereda de piedritas y cemento */
    const pebCv = document.createElement('canvas');
    pebCv.width = pebCv.height = 128;
    const pg = pebCv.getContext('2d');
    pg.fillStyle = '#c4bfb4';
    pg.fillRect(0, 0, 128, 128);
    for (let i = 0; i < 950; i++) {
      pg.fillStyle = pick(['#8f897d', '#a8a296', '#d8d3c8', '#757067', '#b8ad9b', '#e2ddd2']);
      pg.beginPath();
      pg.arc(rn() * 128, rn() * 128, 0.8 + rn() * 1.9, 0, Math.PI * 2);
      pg.fill();
    }
    pg.strokeStyle = 'rgba(70,66,58,0.35)';
    pg.lineWidth = 2;
    pg.strokeRect(1, 1, 126, 62);
    pg.strokeRect(1, 65, 126, 62);
    const pebbleTex = markShared(new THREE.CanvasTexture(pebCv));
    pebbleTex.colorSpace = THREE.SRGBColorSpace;
    pebbleTex.wrapS = pebbleTex.wrapT = THREE.RepeatWrapping;
    pebbleTex.repeat.set(pW / 3.2, 2.5);
    const pebbleMat = markShared(new THREE.MeshLambertMaterial({ map: pebbleTex }));

    /* Textura de ladrillos rojos para muro de contención y micro pared/asiento */
    const brkCv = document.createElement('canvas');
    brkCv.width = brkCv.height = 128;
    const bg = brkCv.getContext('2d');
    bg.fillStyle = '#b9afa0';
    bg.fillRect(0, 0, 128, 128);
    const rows = 8, cols = 4, bh = 128 / rows, bw = 128 / cols;
    for (let r = 0; r < rows; r++) {
      const off = (r & 1) ? bw * 0.5 : 0;
      for (let c = -1; c <= cols; c++) {
        bg.fillStyle = pick(['#9c422c', '#a84b34', '#8f3926', '#b1533a', '#853524']);
        bg.fillRect(c * bw + off + 1.5, r * bh + 1.5, bw - 3, bh - 3);
      }
    }
    const brickTex = markShared(new THREE.CanvasTexture(brkCv));
    brickTex.colorSpace = THREE.SRGBColorSpace;
    brickTex.wrapS = brickTex.wrapT = THREE.RepeatWrapping;
    brickTex.repeat.set(32, 5);
    const brickMat = markShared(new THREE.MeshLambertMaterial({ map: brickTex }));
    const brickCapMat = markShared(new THREE.MeshLambertMaterial({ color: 0x8c3a27 }));

    /* 1. Vereda elevada de piedritas y cemento pegada a la calle costera (z = 173.4 .. 181.6 + BEACH_DZ) */
    const sidewalk = new THREE.Mesh(UNIT_BOX, pebbleMat);
    sidewalk.scale.set(pW, 0.28, 8.2);
    sidewalk.position.set(pCx, RAMBLA_Y, 177.5 + BEACH_DZ);
    sidewalk.receiveShadow = true;
    WORLD_ROOT.add(sidewalk);

    /* Cordón de cemento entre la calle y la vereda */
    B(pW, 0.22, 0.35, 0x9e9a90, pCx, RAMBLA_Y + 0.02, 173.45 + BEACH_DZ, false, false);

    /* 2. Muro de contención alto y micro pared/asiento de ladrillos (con 3 escaleras suaves de bajada) */
    const wallSpans = [];
    let curX = px0;
    for (let si = 0; si < BEACH_STAIRS_X.length; si++) {
      const sx = BEACH_STAIRS_X[si];
      if (sx - 2.5 > curX) wallSpans.push([curX, sx - 2.5]);
      curX = sx + 2.5;
    }
    if (curX < px1) wallSpans.push([curX, px1]);

    const retainH = (RAMBLA_Y + 0.14) - (PARK_Y - 0.45);
    const retainCy = (PARK_Y - 0.45) + retainH * 0.5;
    for (let wi = 0; wi < wallSpans.length; wi++) {
      const [xA, xB] = wallSpans[wi];
      const len = xB - xA;
      const mxW = (xA + xB) * 0.5;
      /* Pared de contención de ladrillos (baja desde la vereda 7.34m hasta el parque 1.6m) */
      const retain = new THREE.Mesh(UNIT_BOX, brickMat);
      retain.scale.set(len, retainH, 0.86);
      retain.position.set(mxW, retainCy, 181.55 + BEACH_DZ);
      retain.castShadow = true;
      retain.receiveShadow = true;
      WORLD_ROOT.add(retain);

      /* Contrafuertes de ladrillo cada 16m a lo largo del muro */
      for (let bx_ = xA + 8; bx_ < xB - 4; bx_ += 16) {
        const pil = new THREE.Mesh(UNIT_BOX, brickMat);
        pil.scale.set(0.65, retainH, 0.45);
        pil.position.set(bx_, retainCy, 182.12 + BEACH_DZ);
        pil.castShadow = true;
        pil.receiveShadow = true;
        WORLD_ROOT.add(pil);
      }

      /* Micro pared / asiento de ladrillos sobre el borde de la vereda (altura asiento 0.56m) */
      const seat = new THREE.Mesh(UNIT_BOX, brickMat);
      seat.scale.set(len, 0.56, 0.72);
      seat.position.set(mxW, RAMBLA_Y + 0.42, 181.55 + BEACH_DZ);
      seat.castShadow = true;
      seat.receiveShadow = true;
      WORLD_ROOT.add(seat);

      /* Remate superior plano para sentarse */
      const cap = new THREE.Mesh(UNIT_BOX, brickCapMat);
      cap.scale.set(len + 0.04, 0.09, 0.82);
      cap.position.set(mxW, RAMBLA_Y + 0.74, 181.55 + BEACH_DZ);
      cap.receiveShadow = true;
      WORLD_ROOT.add(cap);

      colliders.push([xA, 181.1 + BEACH_DZ, xB, 182.05 + BEACH_DZ]);
    }

    /* 3 escaleras largas y suaves de bajada desde la Rambla (7.34m) al parque verde (1.6m) */
    for (let si = 0; si < BEACH_STAIRS_X.length; si++) {
      const sx = BEACH_STAIRS_X[si];
      const steps = 15;
      const totalRun = 11.4;
      const stepD = totalRun / steps;
      const totalRise = (RAMBLA_Y + 0.14) - PARK_Y;
      for (let st = 0; st < steps; st++) {
        const topY = (RAMBLA_Y + 0.14) - (st + 1) * (totalRise / steps);
        const sz = 181.2 + BEACH_DZ + (st + 0.5) * stepD;
        const blockH = Math.max(0.35, topY - (PARK_Y - 0.3));
        B(4.8, blockH, stepD + 0.08, 0xbab4a8, sx, PARK_Y - 0.3, sz, false, false);
      }
      /* Barandas / muretes escalonados de ladrillo en ambos lados de cada escalera */
      for (const sd of [-2.55, 2.55]) {
        for (let k = 0; k < 4; k++) {
          const frac = (k + 0.5) / 4;
          const hCheek = (RAMBLA_Y + 0.65) * (1 - frac) + (PARK_Y + 0.85) * frac - (PARK_Y - 0.3);
          const cheek = new THREE.Mesh(UNIT_BOX, brickMat);
          cheek.scale.set(0.36, hCheek, totalRun / 4 + 0.06);
          cheek.position.set(sx + sd, (PARK_Y - 0.3) + hCheek * 0.5, 181.2 + BEACH_DZ + frac * totalRun);
          WORLD_ROOT.add(cheek);
        }
        colliders.push([sx + sd - 0.22, 181.1 + BEACH_DZ, sx + sd + 0.22, 192.6 + BEACH_DZ]);
      }
    }

    /* Faroles costeros estilo IM Montevideo sobre la vereda de la Rambla (brazo mirando hacia la Rambla / Norte) */
    for (let lx = px0 + 14; lx <= px1 - 14; lx += 28) {
      pl.push({ x: lx, y: RAMBLA_Y + 0.14, z: 179.8 + BEACH_DZ, sx: 0.22, sy: 6.4, sz: 0.22, c: 0x37474f, style: 'im', tone: 'led', yaw: Math.PI });
      lp.push({ x: lx, y: RAMBLA_Y + 6.7, z: 179.8 + BEACH_DZ, sx: 0.44, sy: 0.44, sz: 0.44, c: 0xfff3c0 });
    }

    /* 3. Cancha azul de fútbol/básquet en la zona verde izquierda (arco y aro unidos) */
    {
      const cx = 276, cz = 203 + BEACH_DZ, cw = 28, cd = 16, cy = PARK_Y;
      /* Textura azul con líneas blancas reglamentarias de básquet */
      const ctCv = document.createElement('canvas');
      ctCv.width = 1024; ctCv.height = 512;
      const cg = ctCv.getContext('2d');
      cg.fillStyle = '#1c5ea8';
      cg.fillRect(0, 0, 1024, 512);
      for (let i = 0; i < 2400; i++) {
        cg.fillStyle = rn() < 0.5 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.04)';
        cg.fillRect(rn() * 1024, rn() * 512, 3, 3);
      }
      cg.strokeStyle = '#ffffff';
      cg.lineWidth = 7;
      /* Perímetro */
      cg.strokeRect(24, 24, 976, 464);
      /* Línea central y círculo central */
      cg.beginPath(); cg.moveTo(512, 24); cg.lineTo(512, 488); cg.stroke();
      cg.beginPath(); cg.arc(512, 256, 62, 0, Math.PI * 2); cg.stroke();
      /* Zonas pintadas (llaves) y arcos de 3 puntos en ambos extremos */
      for (const side of [0, 1]) {
        const xBase = side === 0 ? 24 : 1000;
        const dir = side === 0 ? 1 : -1;
        /* Área / llave de tiro libre */
        cg.fillStyle = 'rgba(255,255,255,0.07)';
        const keyW = 175, keyH = 154;
        const kx = side === 0 ? xBase : xBase - keyW;
        cg.fillRect(kx, 256 - keyH / 2, keyW, keyH);
        cg.strokeRect(kx, 256 - keyH / 2, keyW, keyH);
        /* Círculo de tiro libre */
        cg.beginPath();
        cg.arc(xBase + dir * keyW, 256, 54, 0, Math.PI * 2);
        cg.stroke();
        /* Línea de 3 puntos */
        cg.beginPath();
        const a0 = side === 0 ? -Math.PI * 0.42 : Math.PI * 0.58;
        const a1 = side === 0 ? Math.PI * 0.42 : Math.PI * 1.42;
        cg.arc(xBase + dir * 48, 256, 198, a0, a1);
        cg.stroke();
        cg.beginPath();
        cg.moveTo(xBase, 256 - 192); cg.lineTo(xBase + dir * 96, 256 - 192);
        cg.moveTo(xBase, 256 + 192); cg.lineTo(xBase + dir * 96, 256 + 192);
        cg.stroke();
      }
      const courtTex = markShared(new THREE.CanvasTexture(ctCv));
      courtTex.colorSpace = THREE.SRGBColorSpace;
      courtTex.anisotropy = 4;

      /* Plataforma y piso azul */
      B(cw + 2.4, 0.22, cd + 2.4, 0xb8b4aa, cx, cy - 0.12, cz, false, false);
      const courtMesh = new THREE.Mesh(UNIT_BOX, markShared(new THREE.MeshLambertMaterial({ map: courtTex })));
      courtMesh.scale.set(cw, 0.08, cd);
      courtMesh.position.set(cx, cy + 0.08, cz);
      courtMesh.receiveShadow = true;
      WORLD_ROOT.add(courtMesh);

      /* Arcos de fútbol con aro de básquet integrado saliendo del arco (ambos extremos) */
      const rimMat = markShared(new THREE.MeshLambertMaterial({ color: 0xff5722 }));
      const netMat = markShared(new THREE.MeshLambertMaterial({ color: 0xf0f4f8, transparent: true, opacity: 0.78 }));
      const boardBackMat = markShared(new THREE.MeshLambertMaterial({ color: 0xffffff }));
      const rimGeo = markShared(new THREE.TorusGeometry(0.26, 0.032, 8, 20));
      const hoopNetGeo = markShared(new THREE.CylinderGeometry(0.24, 0.14, 0.42, 10, 1, true));

      for (const s of [-1, 1]) {
        const gx = cx + s * (cw * 0.5 - 0.55);
        const inward = -s; /* dirección hacia el centro de la cancha */
        /* Postes y travesaño del arco de fútbol */
        B(0.14, 2.2, 0.14, 0xf4f6f8, gx, cy + 0.12, cz - 1.8, true);
        B(0.14, 2.2, 0.14, 0xf4f6f8, gx, cy + 0.12, cz + 1.8, true);
        B(0.14, 0.14, 3.74, 0xf4f6f8, gx, cy + 2.25, cz, false);
        /* Estructura trasera del arco */
        const backX = gx - inward * 1.1;
        B(0.1, 1.9, 0.1, 0xd8dee4, backX, cy + 0.12, cz - 1.75, true);
        B(0.1, 1.9, 0.1, 0xd8dee4, backX, cy + 0.12, cz + 1.75, true);
        B(1.15, 0.1, 0.1, 0xd8dee4, (gx + backX) * 0.5, cy + 2.02, cz - 1.78, false);
        B(1.15, 0.1, 0.1, 0xd8dee4, (gx + backX) * 0.5, cy + 2.02, cz + 1.78, false);
        B(0.1, 0.1, 3.6, 0xd8dee4, backX, cy + 2.0, cz, false);
        /* Red sutil del arco */
        const backNet = new THREE.Mesh(UNIT_BOX, netMat);
        backNet.scale.set(0.05, 1.85, 3.5);
        backNet.position.set(backX, cy + 1.08, cz);
        WORLD_ROOT.add(backNet);

        /* Mástil del aro de básquet saliendo directamente del centro del travesaño del arco */
        B(0.14, 1.35, 0.14, 0xe8edf2, gx, cy + 2.32, cz, false);
        /* Brazo corto hacia la cancha */
        B(0.45, 0.12, 0.12, 0xe8edf2, gx + inward * 0.22, cy + 3.42, cz, false);
        /* Tablero de básquet blanco con recuadro rojo */
        const bxBoard = gx + inward * 0.48;
        const board = new THREE.Mesh(UNIT_BOX, boardBackMat);
        board.scale.set(0.08, 1.15, 1.75);
        board.position.set(bxBoard, cy + 3.65, cz);
        board.castShadow = true;
        WORLD_ROOT.add(board);
        /* Marco y cuadrado interior rojo */
        B(0.09, 0.07, 1.78, 0x263238, bxBoard, cy + 4.2, cz, false);
        B(0.09, 0.07, 1.78, 0x263238, bxBoard, cy + 3.08, cz, false);
        B(0.1, 0.42, 0.58, 0xe53935, bxBoard + inward * 0.015, cy + 3.34, cz, false);
        B(0.11, 0.3, 0.44, 0xffffff, bxBoard + inward * 0.02, cy + 3.4, cz, false);

        /* Aro naranja + red colgante */
        const rimX = bxBoard + inward * 0.32;
        const rim = new THREE.Mesh(rimGeo, rimMat);
        rim.rotation.x = Math.PI / 2;
        rim.position.set(rimX, cy + 3.22, cz);
        WORLD_ROOT.add(rim);
        const hNet = new THREE.Mesh(hoopNetGeo, netMat);
        hNet.position.set(rimX, cy + 2.98, cz);
        WORLD_ROOT.add(hNet);
      }
      LM.push({ n: 'Cancha Playa del Cerro', x: cx, z: cz });
    }

    /* 4. Árboles añosos muy grandes (+20 años) en la zona intermedia de pasto */
    let _bigTreeIdx = 0;
    const bigTree = (tx, tz, scale = 1.0) => {
      const modelId = (_bigTreeIdx++ % 3 === 1) ? 'ombu_centenario' : 'arbol_viejo_enorme';
      placeTree(modelId, tx, tz, { scale: scale * 0.96 });
    };

    const bigTreeCoords = [
      [246, 194, 1.05], [250, 214, 0.98],
      [310, 195, 1.18], [324, 214, 1.08], [342, 196, 1.22],
      [374, 213, 1.12], [388, 196, 1.25], [402, 215, 1.05],
      [434, 195, 1.16], [448, 212, 1.10]
    ];
    for (let i = 0; i < bigTreeCoords.length; i++) {
      bigTree(bigTreeCoords[i][0], bigTreeCoords[i][1] + BEACH_DZ, bigTreeCoords[i][2]);
    }

    /* Bancos de parque bajo la sombra de los árboles */
    for (const bx_ of [314, 344, 382, 408, 442]) {
      B(2.8, 0.48, 0.78, 0x795548, bx_, PARK_Y + 0.05, 190.5 + BEACH_DZ, true);
      B(2.8, 0.42, 0.16, 0x5d4037, bx_, PARK_Y + 0.5, 190.15 + BEACH_DZ, false);
    }

    /* 5. Playa del Cerro: arena, sombrillas, casilla de guardavidas y Río de la Plata */
    /* Casilla de Guardavidas elevada sobre pilotes */
    {
      const gx = 340, gz = 248 + BEACH_DZ, gy = getTerrainHeight(gx, gz);
      for (const [ox, oz] of [[-1.6, -1.4], [1.6, -1.4], [-1.6, 1.4], [1.6, 1.4]]) {
        B(0.24, 2.2, 0.24, 0x6d4c41, gx + ox, gy - 0.2, gz + oz, true);
      }
      B(4.0, 0.22, 3.6, 0x8d6e63, gx, gy + 1.95, gz, false);
      B(3.4, 2.2, 2.8, 0xf5f5f5, gx, gy + 2.17, gz - 0.1, true);
      B(3.5, 0.45, 2.9, 0xd32f2f, gx, gy + 3.4, gz - 0.1, false);
      B(4.2, 0.24, 3.8, 0xb71c1c, gx, gy + 4.35, gz, false);
    }

    /* Sombrillas coloridas y toallas sobre la arena */
    const umbCols = [0xe53935, 0x1e88e5, 0xffca28, 0x43a047, 0xff7043, 0x8e24aa];
    for (const [ux, uz] of [
      [266, 246], [292, 244], [316, 256], [368, 246], [396, 254], [428, 244], [446, 252]
    ]) {
      const uzS = uz + BEACH_DZ;
      const uy = getTerrainHeight(ux, uzS);
      const col = pick(umbCols);
      cyl(0.06, 2.3, 0xeeeeee, ux, uy, uzS, false, 6);
      cyl(1.75, 0.28, col, ux, uy + 2.15, uzS, false, 10);
      B(1.1, 0.05, 2.1, col, ux + 1.1, uy + 0.02, uzS + 0.5, false, false);
    }

    /* Escollera / rocas costeras en el nuevo extremo oeste de la playa extendida (solo fuera de la península Off-Road) */
    for (let r = 0; r < 10; r++) {
      const rx_ = -102 + rn() * 14;
      const bpR = swBeachParams(rx_);
      const rz_ = bpR.sandStart - 4 + r * 4.4;
      if (offroadPeninsulaSignedDist(rx_, rz_) < 16) continue;
      const ry_ = getTerrainHeight(rx_, rz_);
      if (ry_ > WATER_Y - 0.5) {
        B(2.6 + rn() * 2.0, 1.3 + rn() * 1.1, 2.8 + rn() * 1.8, 0x6f6a60, rx_, ry_ - 0.3, rz_, true);
      }
    }

    /* Espuma curva continua de orilla siguiendo toda la Playa del Cerro al Este de la península Off-Road */
    {
      const fPos = [], fIdx = [];
      let fStep = 0;
      for (let fx = 108; fx <= 466; fx += 8) {
        const bpF = swBeachParams(fx);
        const fz = bpF.waterStart - 2.6;
        fPos.push(fx, WATER_Y + 0.035, fz - 1.7, fx, WATER_Y + 0.035, fz + 1.7);
        if (fStep > 0) {
          const b = (fStep - 1) * 2;
          fIdx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
        }
        fStep++;
      }
      const foamGeo = new THREE.BufferGeometry();
      foamGeo.setAttribute('position', new THREE.Float32BufferAttribute(fPos, 3));
      foamGeo.setIndex(fIdx);
      foamGeo.computeVertexNormals();
      const foamMesh = new THREE.Mesh(
        foamGeo,
        markShared(new THREE.MeshBasicMaterial({ color: 0xeaf6fa, transparent: true, opacity: 0.62, depthWrite: false, side: THREE.DoubleSide }))
      );
      WORLD_ROOT.add(foamMesh);
    }

    LM.push({ n: 'Playa del Cerro', x: pCx, z: 248 + BEACH_DZ });
  }

  /* ===== 4B. NUEVA ZONA ESTE: PARQUE DÉBORA CÉSPEDES + PISTA DE SKATE + EXPLANADA DEL CERRO + CALLE EN U ===== */
  {
    /* Helper para senderos curvos continuos (malla ribbon con Catmull-Rom pegada al terreno, sin cortes) */
    const parkMapPaths = [];
    const addSmoothWalkway = (ctrlPts, width = 3.0, col = 0xc9c4b8, segs = 10) => {
      const samples = sampleCatmullRom(ctrlPts, segs, false);
      if (samples.length < 2) return samples;
      parkMapPaths.push({ width, pts: samples.map(p => [p.x, p.z]) });

      const hw = width * 0.5;
      const pos = [];
      const idx = [];
      for (let i = 0; i < samples.length; i++) {
        const p = samples[i];
        const prev = samples[Math.max(0, i - 1)];
        const next = samples[Math.min(samples.length - 1, i + 1)];
        const tx = next.x - prev.x;
        const tz = next.z - prev.z;
        const len = Math.hypot(tx, tz) || 1;
        const nx = -tz / len;
        const nz = tx / len;

        const lx = p.x + nx * hw, lz = p.z + nz * hw;
        const rx = p.x - nx * hw, rz = p.z - nz * hw;
        const ly = getTerrainHeight(lx, lz) + 0.08;
        const ry = getTerrainHeight(rx, rz) + 0.08;
        pos.push(lx, ly, lz, rx, ry, rz);
        if (i < samples.length - 1) {
          const b = i * 2;
          idx.push(b, b + 2, b + 1, b + 1, b + 2, b + 3);
        }
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setIndex(idx);
      geo.computeVertexNormals();
      const mesh = new THREE.Mesh(
        geo,
        markShared(new THREE.MeshLambertMaterial({ color: col, side: THREE.DoubleSide }))
      );
      mesh.receiveShadow = true;
      WORLD_ROOT.add(mesh);
      return samples;
    };

    /* 1. Rambla / caminito costero con curvas suaves terminando en la mitad del techito de la Explanada */
    const coastalPathPts = [
      [462, -16], [476, -3], [488, 12], [490, 26],
      [497, 36], [500, 46], [495, 56], [496, 65],
      [502, 75], [506, 83], [503, 91], [500, 97.5]
    ];
    addSmoothWalkway(coastalPathPts, 3.2, 0xcac5b9, 10);
    addSmoothWalkway([[463, 49], [482, 49], [499, 48]], 2.3, 0xc6c1b5, 6);
    addSmoothWalkway([[464, 73], [480, 66], [495, 58]], 2.1, 0xc6c1b5, 6);
    addSmoothWalkway([[476, 51], [486, 66], [495, 78], [504, 83]], 2.1, 0xc6c1b5, 8);
    world.mapParkPaths = parkMapPaths;

    /* Luminarias costeras altas estilo IM a lo largo del sendero curvo (brazo mirando al parque/sendero) */
    for (let i = 1; i < coastalPathPts.length; i += 2) {
      const [lx, lz] = coastalPathPts[i];
      const ly = getTerrainHeight(lx, lz);
      pl.push({ x: lx + 2.2, y: ly, z: lz, sx: 0.2, sy: 6.2, sz: 0.2, c: 0x37474f, style: 'im', tone: 'led', yaw: -Math.PI * 0.5 });
      lp.push({ x: lx + 2.2, y: ly + 6.4, z: lz, sx: 0.44, sy: 0.44, sz: 0.44, c: 0xfff3c0 });
    }

    /* 2. Cancha de Fútbol 5 (césped verde sintético, Norte junto a Calle Egipto) */
    {
      const fx = 472.5, fz = 14, fw = 14, fd = 20;
      const fy = getTerrainHeight(fx, fz);
      const fcCv = document.createElement('canvas');
      fcCv.width = 512; fcCv.height = 768;
      const fg = fcCv.getContext('2d');
      fg.fillStyle = '#2b6b3a';
      fg.fillRect(0, 0, 512, 768);
      for (let s = 0; s < 10; s++) {
        fg.fillStyle = (s & 1) ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.035)';
        fg.fillRect(0, s * 76.8, 512, 76.8);
      }
      fg.strokeStyle = '#eef5ef';
      fg.lineWidth = 6;
      fg.strokeRect(24, 24, 464, 720);
      fg.beginPath(); fg.moveTo(24, 384); fg.lineTo(488, 384); fg.stroke();
      fg.beginPath(); fg.arc(256, 384, 64, 0, Math.PI * 2); fg.stroke();
      fg.strokeRect(136, 24, 240, 110);
      fg.strokeRect(136, 634, 240, 110);
      const fTex = markShared(new THREE.CanvasTexture(fcCv));
      fTex.colorSpace = THREE.SRGBColorSpace;

      B(fw + 1.4, 0.16, fd + 1.4, 0x9ea39a, fx, fy - 0.04, fz, false, false);
      const pitch = new THREE.Mesh(UNIT_BOX, markShared(new THREE.MeshLambertMaterial({ map: fTex })));
      pitch.scale.set(fw, 0.08, fd);
      pitch.position.set(fx, fy + 0.12, fz);
      pitch.receiveShadow = true;
      WORLD_ROOT.add(pitch);

      /* Arcos de fútbol en ambos extremos */
      for (const sd of [-1, 1]) {
        const gz = fz + sd * (fd * 0.5 - 0.8);
        B(0.12, 2.0, 0.12, 0xf5f5f5, fx - 1.8, fy + 0.14, gz, true);
        B(0.12, 2.0, 0.12, 0xf5f5f5, fx + 1.8, fy + 0.14, gz, true);
        B(3.72, 0.12, 0.12, 0xf5f5f5, fx, fy + 2.1, gz, false);
      }
      /* Postes perimetrales bajos del cercado */
      for (const sx_ of [fx - fw * 0.5 - 0.3, fx + fw * 0.5 + 0.3]) {
        for (let pz_ = fz - fd * 0.5; pz_ <= fz + fd * 0.5 + 0.1; pz_ += 5) {
          B(0.12, 2.4, 0.12, 0x455a64, sx_, fy + 0.1, pz_, false, false);
        }
      }
      /* Plazoleta contigua al Este de la cancha de fútbol */
      const plY = getTerrainHeight(484.5, 19);
      B(7.2, 0.14, 8.0, 0xbab3bf, 484.5, plY + 0.02, 19, false, false);
    }

    /* 3. Cancha Polideportiva / Básquet de hormigón (al Sur de la de fútbol) */
    {
      const bx = 476, bz = 38, bw = 20, bd = 14;
      const by = getTerrainHeight(bx, bz);
      const bcCv = document.createElement('canvas');
      bcCv.width = 768; bcCv.height = 512;
      const bg = bcCv.getContext('2d');
      bg.fillStyle = '#c5c0b5';
      bg.fillRect(0, 0, 768, 512);
      bg.strokeStyle = '#ffffff';
      bg.lineWidth = 6;
      bg.strokeRect(24, 24, 720, 464);
      bg.beginPath(); bg.moveTo(384, 24); bg.lineTo(384, 488); bg.stroke();
      bg.beginPath(); bg.arc(384, 256, 56, 0, Math.PI * 2); bg.stroke();
      bg.strokeRect(24, 176, 130, 160);
      bg.strokeRect(614, 176, 130, 160);
      const bTex = markShared(new THREE.CanvasTexture(bcCv));
      bTex.colorSpace = THREE.SRGBColorSpace;

      B(bw + 1.2, 0.16, bd + 1.2, 0xa8a398, bx, by - 0.04, bz, false, false);
      const bCourt = new THREE.Mesh(UNIT_BOX, markShared(new THREE.MeshLambertMaterial({ map: bTex })));
      bCourt.scale.set(bw, 0.08, bd);
      bCourt.position.set(bx, by + 0.12, bz);
      bCourt.receiveShadow = true;
      WORLD_ROOT.add(bCourt);

      /* Aros de básquet en ambos extremos */
      for (const sd of [-1, 1]) {
        const px = bx + sd * (bw * 0.5 - 0.6);
        B(0.16, 3.5, 0.16, 0x37474f, px, by + 0.14, bz, true);
        B(0.1, 1.05, 1.6, 0xffffff, px - sd * 0.35, by + 3.25, bz, false);
        B(0.45, 0.08, 0.45, 0xff5722, px - sd * 0.62, by + 2.95, bz, false);
      }
      /* Bancos de hormigón mirando la cancha */
      for (const ox of [-5.5, 0, 5.5]) {
        B(2.4, 0.46, 0.65, 0x9b968c, bx + ox, by + 0.06, bz - bd * 0.5 - 1.5, true);
      }
    }

    /* 4. Edificio / Salón Comunal y Vestuarios alargado sobre Calle Egipto */
    {
      const ex_ = 467.5, ez_ = 61;
      const ey_ = getTerrainHeight(ex_, ez_);
      foundation(ex_, ez_, 7.0, 17.0, ey_, 2.5, 0x8a857b);
      B(6.0, 3.6, 16.0, 0xc4bfb4, ex_, ey_ + 0.1, ez_, true);
      B(7.0, 0.35, 17.2, 0x989389, ex_, ey_ + 3.7, ez_, false);
      /* Puertas y ventanales hacia el parque */
      for (const wz of [-5.2, -1.7, 1.7, 5.2]) {
        B(0.15, 2.2, 2.0, 0x37474f, ex_ + 3.02, ey_ + 1.0, ez_ + wz, false);
      }
      hb.push({ x: ex_, y: ey_ + 0.1, z: ez_, sx: 6.0, sy: 0.2, sz: 16.0, c: 0xc4bfb4 });
    }

    /* 5. Plaza circular de juegos/ejercicio al Sur del edificio */
    {
      const cx = 471, cz = 78.5;
      const cy = getTerrainHeight(cx, cz);
      cyl(4.6, 0.16, 0x9eaab8, cx, cy, cz, false, 20);
      cyl(4.1, 0.2, 0xb2bec9, cx, cy, cz, false, 20);
      /* Aparatos simples de calistenia / juegos */
      B(0.12, 2.2, 0.12, 0x1e88e5, cx - 1.5, cy + 0.18, cz - 1.0, true);
      B(0.12, 2.2, 0.12, 0x1e88e5, cx + 1.5, cy + 0.18, cz - 1.0, true);
      B(3.1, 0.1, 0.1, 0xeeeeee, cx, cy + 2.25, cz - 1.0, false);
      B(2.4, 0.45, 0.65, 0x8d6e63, cx, cy + 0.18, cz + 1.8, true);
    }

    /* 6. Hueco / Bowl hundido de skate con relieve y rampa curva elevada al Norte (desde la derecha hacia el NO) */
    {
      const bX = BOWL_X, bZ = BOWL_Z, rx = BOWL_RX, rz = BOWL_RZ, depth = 1.8;
      const rimY = getTerrainHeight(bX + rx + 1.5, bZ + 1.2);
      _bowlRimY = rimY;

      /* Plataforma continua de cemento rodeando todo el óvalo del bowl hasta el rectángulo exterior (sin ningún agujero) */
      const radSegs = 44;
      {
        const deckW = 10.6, deckN = 6.4, deckS = 6.6;
        const dPos = [], dIdx = [];
        for (let si = 0; si < radSegs; si++) {
          const ang = (si / radSegs) * Math.PI * 2;
          const ca = Math.cos(ang), sa = Math.sin(ang);
          const ix = bX + ca * rx * 1.005;
          const iz = bZ + sa * rz * 1.005;
          const tx = Math.abs(ca) > 1e-5 ? (ca > 0 ? deckW : -deckW) / ca : 1e9;
          const tz = Math.abs(sa) > 1e-5 ? (sa > 0 ? deckS : -deckN) / sa : 1e9;
          const tOut = Math.min(Math.abs(tx), Math.abs(tz));
          const ox = bX + ca * tOut;
          const oz = bZ + sa * tOut;
          dPos.push(ix, rimY + 0.13, iz, ox, rimY + 0.13, oz);
        }
        for (let si = 0; si < radSegs; si++) {
          const sn = (si + 1) % radSegs;
          const b0 = si * 2, b1 = sn * 2;
          dIdx.push(b0, b1, b0 + 1, b0 + 1, b1, b1 + 1);
        }
        const deckGeo = new THREE.BufferGeometry();
        deckGeo.setAttribute('position', new THREE.Float32BufferAttribute(dPos, 3));
        deckGeo.setIndex(dIdx);
        deckGeo.computeVertexNormals();
        const deckMesh = new THREE.Mesh(
          deckGeo,
          markShared(new THREE.MeshLambertMaterial({ color: 0xd0cbc0, side: THREE.DoubleSide }))
        );
        deckMesh.receiveShadow = true;
        WORLD_ROOT.add(deckMesh);
      }

      /* Malla 3D curva del bowl hundido: en el borde Norte la pared se expande hacia arriba siguiendo bowlRimLift(ang) */
      const ringSpecs = [
        { s: 0.0,  f: 0.00, c: 0xa4a096 },
        { s: 0.52, f: 0.00, c: 0xb2ada2 },
        { s: 0.72, f: 0.24, c: 0xc0bbb0 },
        { s: 0.87, f: 0.62, c: 0xccc7bc },
        { s: 0.96, f: 0.92, c: 0xd5d0c5 },
        { s: 1.02, f: 1.00, c: 0xd8d3c8 }
      ];
      const bPos = [], bCol = [], bIdx = [];
      const tmpC = new THREE.Color();
      const botY = rimY - depth;
      for (let ri = 0; ri < ringSpecs.length; ri++) {
        const rs = ringSpecs[ri];
        tmpC.setHex(rs.c);
        for (let si = 0; si < radSegs; si++) {
          const ang = (si / radSegs) * Math.PI * 2;
          const topY = rimY + 0.14 + bowlRimLift(ang);
          const y = botY + (topY - botY) * rs.f;
          bPos.push(bX + Math.cos(ang) * rx * rs.s, y, bZ + Math.sin(ang) * rz * rs.s);
          bCol.push(tmpC.r, tmpC.g, tmpC.b);
        }
      }
      for (let ri = 0; ri < ringSpecs.length - 1; ri++) {
        const row0 = ri * radSegs;
        const row1 = (ri + 1) * radSegs;
        for (let si = 0; si < radSegs; si++) {
          const sn = (si + 1) % radSegs;
          bIdx.push(row0 + si, row0 + sn, row1 + si, row0 + sn, row1 + sn, row1 + si);
        }
      }
      const bowlGeo = new THREE.BufferGeometry();
      bowlGeo.setAttribute('position', new THREE.Float32BufferAttribute(bPos, 3));
      bowlGeo.setAttribute('color', new THREE.Float32BufferAttribute(bCol, 3));
      bowlGeo.setIndex(bIdx);
      bowlGeo.computeVertexNormals();
      const bowlMesh = new THREE.Mesh(
        bowlGeo,
        markShared(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }))
      );
      bowlMesh.receiveShadow = true;
      WORLD_ROOT.add(bowlMesh);

      /* Rampa / camino curvo de cemento en el borde del bowl (empieza más atrás en el SE y sube hasta el relieve NO) */
      {
        const rSegs = 34;
        const aStart = 0.32 * Math.PI;
        const aEnd = -0.84 * Math.PI;
        const sIn = 1.01, sOut = 1.40;
        const rPos = [], rIdx = [];
        const wPos = [], wIdx = [];
        for (let i = 0; i <= rSegs; i++) {
          const u = i / rSegs;
          const ang = aStart + (aEnd - aStart) * u;
          const ca = Math.cos(ang), sa = Math.sin(ang);
          const topY = rimY + 0.14 + bowlRimLift(ang);
          const ix = bX + ca * rx * sIn, iz = bZ + sa * rz * sIn;
          const ox = bX + ca * rx * sOut, oz = bZ + sa * rz * sOut;
          /* Superficie superior transitable de la rampa */
          rPos.push(ix, topY, iz, ox, topY, oz);
          /* Muro exterior de hormigón cerrando el relieve hasta el piso */
          wPos.push(ox, topY, oz, ox, rimY - 0.12, oz);
          /* Hitbox sólida en la parte alta del muro exterior para no atravesarlo desde afuera */
          if (i < rSegs && (topY - rimY) > 0.95 && (i % 2 === 0)) {
            colliders.push([ox - 0.35, oz - 0.35, ox + 0.35, oz + 0.35]);
          }
          if (i < rSegs) {
            const b = i * 2;
            rIdx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
            wIdx.push(b, b + 2, b + 1, b + 1, b + 2, b + 3);
          }
        }
        /* Tapa vertical en el extremo izquierdo donde termina el relieve */
        const lastBase = wPos.length / 3;
        const caE = Math.cos(aEnd), saE = Math.sin(aEnd);
        const topE = rimY + 0.14 + bowlRimLift(aEnd);
        wPos.push(
          bX + caE * rx * sIn, topE, bZ + saE * rz * sIn,
          bX + caE * rx * sOut, topE, bZ + saE * rz * sOut,
          bX + caE * rx * sIn, rimY - 0.12, bZ + saE * rz * sIn,
          bX + caE * rx * sOut, rimY - 0.12, bZ + saE * rz * sOut
        );
        wIdx.push(lastBase, lastBase + 2, lastBase + 1, lastBase + 1, lastBase + 2, lastBase + 3);

        const rampTopGeo = new THREE.BufferGeometry();
        rampTopGeo.setAttribute('position', new THREE.Float32BufferAttribute(rPos, 3));
        rampTopGeo.setIndex(rIdx);
        rampTopGeo.computeVertexNormals();
        const rampTopMesh = new THREE.Mesh(
          rampTopGeo,
          markShared(new THREE.MeshLambertMaterial({ color: 0xd6d1c6, side: THREE.DoubleSide }))
        );
        rampTopMesh.receiveShadow = true;
        WORLD_ROOT.add(rampTopMesh);

        const rampWallGeo = new THREE.BufferGeometry();
        rampWallGeo.setAttribute('position', new THREE.Float32BufferAttribute(wPos, 3));
        rampWallGeo.setIndex(wIdx);
        rampWallGeo.computeVertexNormals();
        const rampWallMesh = new THREE.Mesh(
          rampWallGeo,
          markShared(new THREE.MeshLambertMaterial({ color: 0xb0aba0, side: THREE.DoubleSide }))
        );
        rampWallMesh.castShadow = true;
        rampWallMesh.receiveShadow = true;
        WORLD_ROOT.add(rampWallMesh);
      }

      /* Coping metálico continuo instanciado en 1 solo draw call (en vez de 44 meshes) */
      const copMat = markShared(new THREE.MeshLambertMaterial({ color: 0xdce3e8 }));
      const copInst = new THREE.InstancedMesh(UNIT_BOX, copMat, radSegs);
      const cd = SCRATCH.dummy;
      const prevOrder = cd.rotation.order;
      cd.rotation.order = 'YXZ';
      for (let si = 0; si < radSegs; si++) {
        const a0 = (si / radSegs) * Math.PI * 2;
        const a1 = ((si + 1) / radSegs) * Math.PI * 2;
        const x0 = bX + Math.cos(a0) * rx, z0 = bZ + Math.sin(a0) * rz;
        const x1 = bX + Math.cos(a1) * rx, z1 = bZ + Math.sin(a1) * rz;
        const y0 = rimY + 0.16 + bowlRimLift(a0);
        const y1 = rimY + 0.16 + bowlRimLift(a1);
        const dx = x1 - x0, dy = y1 - y0, dz = z1 - z0;
        const len = Math.hypot(dx, dy, dz);
        cd.scale.set(len + 0.08, 0.14, 0.14);
        cd.position.set((x0 + x1) * 0.5, (y0 + y1) * 0.5, (z0 + z1) * 0.5);
        cd.rotation.set(0, -Math.atan2(dz, dx), Math.atan2(dy, Math.hypot(dx, dz)));
        cd.updateMatrix();
        copInst.setMatrixAt(si, cd.matrix);
      }
      cd.rotation.order = prevOrder;
      cd.rotation.set(0, 0, 0);
      copInst.instanceMatrix.needsUpdate = true;
      copInst.frustumCulled = false;
      WORLD_ROOT.add(copInst);
      registerWorldChunkMesh(
        Math.floor(bX * WORLD_CHUNK_INV), Math.floor(bZ * WORLD_CHUNK_INV),
        copInst, bX - rx - 1, rimY - 1, bZ - rz - 1, bX + rx + 1, rimY + 4, bZ + rz + 1, false, false
      );
    }

    /* 7. Explanada del Cerro + Pista de Skate (abajo a la izquierda en las explanadas) + Techito al borde Norte */
    {
      const exX = EXP_X, exZ = EXP_Z, exW = EXP_W, exD = EXP_D;
      const exY = getTerrainHeight(exX, exZ);
      _explanadaTopY = exY + 0.18;
      B(exW, 0.2, exD, 0xccc6ba, exX, exY - 0.02, exZ, false, false);
      /* Borde / cordón perimetral de hormigón */
      B(exW + 0.8, 0.14, 0.5, 0xa8a296, exX, exY + 0.08, exZ + exD * 0.5, false, false);

      /* Pista de Skate street (abajo a la izquierda dentro de la Explanada: x = 464..484, z = 100..112) */
      const skX = SKATE_X, skZ = SKATE_Z, skW = SKATE_W, skD = SKATE_D;
      const skY = getTerrainHeight(skX, skZ);
      _skatepadTopY = skY + 0.21;
      B(skW, 0.22, skD, 0xd6d1c6, skX, skY - 0.01, skZ, false, false);

      /* Quarter-pipes escalonados en extremos Oeste y Este (con coping metálico) */
      for (const sd of [-1, 1]) {
        const qx = skX + sd * (skW * 0.5 - 2.2);
        B(1.4, 1.45, 7.0, 0xb8b3a8, qx + sd * 1.2, skY + 0.18, skZ, true);
        const ramp = new THREE.Mesh(UNIT_BOX, markShared(new THREE.MeshLambertMaterial({ color: 0xc8c3b8 })));
        ramp.scale.set(2.5, 0.34, 7.0);
        ramp.position.set(qx - sd * 0.3, skY + 0.84, skZ);
        ramp.rotation.z = sd * 0.44;
        ramp.receiveShadow = true;
        WORLD_ROOT.add(ramp);
        cyl(0.06, 7.1, 0xdce3e8, qx + sd * 0.62, skY + 1.58, skZ, false, 6);
      }
      /* Funbox / pirámide central + rail y cajón de grind */
      B(4.4, 0.8, 3.6, 0xc2bdb2, skX, skY + 0.18, skZ, true);
      for (const sd of [-1, 1]) {
        const slope = new THREE.Mesh(UNIT_BOX, markShared(new THREE.MeshLambertMaterial({ color: 0xccc7bc })));
        slope.scale.set(2.0, 0.24, 3.6);
        slope.position.set(skX + sd * 3.0, skY + 0.5, skZ);
        slope.rotation.z = -sd * 0.34;
        WORLD_ROOT.add(slope);
      }
      B(0.1, 0.65, 0.1, 0x37474f, skX - 2.3, skY + 0.18, skZ + 3.6, false);
      B(0.1, 0.65, 0.1, 0x37474f, skX + 2.3, skY + 0.18, skZ + 3.6, false);
      B(5.0, 0.1, 0.1, 0xe0e6eb, skX, skY + 0.82, skZ + 3.6, false);
      B(5.2, 0.52, 1.2, 0xb6b1a6, skX, skY + 0.18, skZ - 3.9, true);
      B(5.26, 0.08, 0.12, 0x455a64, skX, skY + 0.71, skZ - 3.34, false);

      LM.push({ n: 'Pista de Skate', x: skX, z: skZ });

      /* Techito / pérgola larga justo sobre el borde Norte del piso de cemento (z = 97..101.8) */
      const pgX = 500, pgZ = 99.4, pgL = 28, pgW = 4.6;
      const pgY = getTerrainHeight(pgX, pgZ);
      for (let px = pgX - pgL * 0.5; px <= pgX + pgL * 0.5 + 0.1; px += 4.0) {
        B(0.32, 3.6, 0.32, 0x9b968c, px, pgY + 0.14, pgZ - pgW * 0.5, true);
        B(0.32, 3.6, 0.32, 0x9b968c, px, pgY + 0.14, pgZ + pgW * 0.5, true);
      }
      /* Vigas longitudinales y listones superiores de sombra */
      B(pgL + 0.8, 0.26, 0.36, 0x7d7870, pgX, pgY + 3.74, pgZ - pgW * 0.5, false);
      B(pgL + 0.8, 0.26, 0.36, 0x7d7870, pgX, pgY + 3.74, pgZ + pgW * 0.5, false);
      for (let px = pgX - pgL * 0.5; px <= pgX + pgL * 0.5 + 0.1; px += 1.4) {
        B(0.18, 0.22, pgW + 0.8, 0x8c877e, px, pgY + 3.96, pgZ, false);
      }
      /* Bancos bajo el techito */
      for (const ox of [-9, -3, 3, 9]) {
        B(3.0, 0.48, 0.72, 0x8d887e, pgX + ox, pgY + 0.14, pgZ, true);
      }
      /* Luminarias en el frente Sur de la Explanada (brazo hacia la Explanada / Norte) */
      for (const lx of [468, 484, 500, 516]) {
        const ly = getTerrainHeight(lx, 112.5);
        pl.push({ x: lx, y: ly, z: 112.5, sx: 0.2, sy: 6.4, sz: 0.2, c: 0x37474f, style: 'im', tone: 'led', yaw: Math.PI });
        lp.push({ x: lx, y: ly + 6.6, z: 112.5, sx: 0.44, sy: 0.44, sz: 0.44, c: 0xfff3c0 });
      }

      LM.push({ n: 'Explanada del Cerro', x: 501, z: exZ });
      LM.push({ n: 'Parque Débora Céspedes', x: 488, z: 46 });
    }

    /* Nueva Quinta Moderna Calle en U (Blender 3.6 GLB + Garage doble funcional + Portón seccional animado + Patio completo) */
    const hx = U_HOUSE_X, hz = U_HOUSE_Z;
    const hy = getTerrainHeight(hx, hz);
    const uModelYOff = 0.18; /* eleva el piso local 0.16 a +0.34 (sobre la vereda +0.30) y rampa -0.04 a +0.14 (asfalto) */
    _uHouseBaseY = hy;
    _uHouseDriveY = hy + 0.34;

    const uState = {
      gate: null,
      panels: [],
      doorGroup: null,
      ledMat: null,
      interiorLightSrc: null,
      patioLightSrc: null,
      poolWater: null,
      baseY: hy,
      modelYOff: uModelYOff
    };
    worldRefs.uHouse = uState;

    /* Parámetros exactos de la guía seccional (coinciden con Blender build_quinta_u.py) */
    const GAR_PH = 0.484;
    const GAR_Y_BASE = 0.18;
    const GAR_Y_CURVE = 2.68;
    const GAR_R = 0.44;
    const GAR_ARC = 0.5 * Math.PI * GAR_R;
    const GAR_S1 = GAR_Y_CURVE - GAR_Y_BASE;
    const GAR_S2 = GAR_S1 + GAR_ARC;
    const GAR_Z_FRONT = -5.42;
    const GAR_TRAVEL = 3.05;

    const poseUGaragePanels = (prog, isMoving = false) => {
      const panels = uState.panels;
      for (let i = 0; i < panels.length; i++) {
        const p = panels[i];
        if (!p) continue;
        const s = (i + 0.5) * GAR_PH + prog * GAR_TRAVEL;
        let ty, tz, rx;
        if (s <= GAR_S1) {
          ty = GAR_Y_BASE + s;
          tz = GAR_Z_FRONT;
          rx = 0;
        } else if (s <= GAR_S2) {
          const u = (s - GAR_S1) / GAR_ARC;
          const ang = u * 0.5 * Math.PI;
          ty = GAR_Y_CURVE + GAR_R * Math.sin(ang);
          tz = (GAR_Z_FRONT + GAR_R) - GAR_R * Math.cos(ang);
          rx = -ang;
        } else {
          const d = s - GAR_S2;
          ty = GAR_Y_CURVE + GAR_R;
          tz = (GAR_Z_FRONT + GAR_R) + d;
          rx = -0.5 * Math.PI;
        }
        p.position.set(-10.20, ty, tz);
        p.rotation.set(rx, 0, 0);
      }
      if (uState.ledMat) {
        if (isMoving) uState.ledMat.color.setHex(0xffab00);
        else if (prog > 0.5) uState.ledMat.color.setHex(0x00e676);
        else uState.ledMat.color.setHex(0xff3d00);
      }
      if (uState.interiorLightSrc) {
        uState.interiorLightSrc.intensity = prog > 0.03 ? (1.2 + 3.4 * Math.min(1, prog * 1.6)) : 0;
      }
    };

    const setUGarageOpen = (open, fromNet = false, instant = false) => {
      const g = uState.gate;
      if (!g) return;
      const want = !!open;
      const changed = (!!g.wantOpen !== want);
      g.wantOpen = want;
      if (instant) {
        g.prog = want ? 1 : 0;
        g.moving = false;
        poseUGaragePanels(g.prog, false);
        return;
      }
      if (changed) {
        GameState.hooks?.onGarageMotor?.(want);
        if (!fromNet) GameState.hooks?.onUGarageToggle?.(want);
      }
    };

    const toggleUGarage = () => {
      if (!uState.gate) return;
      setUGarageOpen(!uState.gate.wantOpen, false, false);
    };

    const uGarageActionNear = () => {
      const g = uState.gate;
      if (!g || GameState.G.inside >= 0) return null;
      const uhp = world.uHousePos;
      if (!uhp) return null;
      const P_ = GameState.P;
      const dist = Math.hypot(P_.x - uhp.doorX, P_.z - uhp.doorZ);
      const maxD = P_.veh ? 14.5 : 7.0;
      if (dist > maxD) return null;
      const isOpen = !!g.wantOpen;
      return {
        type: 'uGarage',
        dist,
        label: isOpen ? '🚪 CERRAR GARAGE' : '🚪 ABRIR GARAGE',
        run: () => {
          toggleUGarage();
          _say(isOpen ? '🔽 Cerrando portón del garage...' : '🔼 Abriendo portón del garage...');
        }
      };
    };

    GameState.hooks = GameState.hooks || {};
    GameState.hooks.uGarageActionNear = uGarageActionNear;
    GameState.hooks.setUGarageOpen = setUGarageOpen;
    GameState.hooks.toggleUGarage = toggleUGarage;

    buildMovableLandmark('landmark_u_house', 'Quinta Calle en U', hx, hz, hy, 28, () => {
      /* Helper local-box collider (x0..x1, z0..z1 relative to hx,hz) */
      const colL = (x0, z0, x1, z1) => {
        colliders.push([hx + Math.min(x0, x1), hz + Math.min(z0, z1), hx + Math.max(x0, x1), hz + Math.max(z0, z1)]);
      };
      /* Garage doble paredes huecas + mobiliario interior */
      colL(-14.20, -5.50, -13.85, 4.50); /* Pared Oeste garage */
      colL(-6.55, -5.50, -6.15, 4.50);   /* Pared Este garage (compartida con casa) */
      colL(-14.20, 4.15, -6.15, 4.50);   /* Pared Sur fondo garage */
      colL(-14.20, -5.50, -13.00, -5.15);/* Pilar frontal Oeste */
      colL(-7.40, -5.50, -6.15, -5.15);  /* Pilar frontal Este */
      colL(-12.60, 3.38, -7.05, 4.15);   /* Banco de trabajo + caja roja */
      colL(-13.85, 0.62, -13.38, 3.30);  /* Estantería interior Oeste */
      colL(-13.70, 3.34, -12.98, 4.06);  /* Neumáticos de repuesto */
      /* Casa principal + chimenea + columnas */
      colL(-6.20, -4.80, 8.80, 6.80);
      colL(8.55, 2.60, 9.45, 4.20);
      colL(-5.95, -6.00, -5.68, -5.72);
      colL(-5.96, 8.85, -5.74, 9.07);
      colL(-1.11, 8.85, -0.89, 9.07);
      colL(3.74, 8.85, 3.96, 9.07);
      colL(8.74, 8.85, 8.96, 9.07);
      /* Muro bajo frontal + pilares (sin portón en la entrada de cemento!) */
      colL(-22.00, -15.65, -14.08, -15.10);
      colL(-6.32, -15.68, -4.82, -15.12);
      colL(-2.22, -15.68, 28.45, -15.10);
      colL(27.90, -15.25, 28.40, -9.95);
      /* Quincho / pérgola / parrillero / mesa / sofá galería */
      colL(13.43, 2.43, 13.67, 2.67);
      colL(25.93, 2.43, 26.17, 2.67);
      colL(13.43, 9.73, 13.67, 9.97);
      colL(25.93, 9.73, 26.17, 9.97);
      colL(14.00, 8.35, 24.40, 10.12);
      colL(16.70, 4.60, 20.50, 5.80);
      colL(2.00, 7.60, 5.80, 8.60);
      /* Registro en mapa HD / minimapa */
      hb.push({ x: hx + 1.3, y: hy + 0.4, z: hz + 1.0, sx: 15.0, sy: 0.2, sz: 11.6, c: 0xeee9df });
      hb.push({ x: hx - 10.2, y: hy + 0.4, z: hz - 0.5, sx: 8.0, sy: 0.2, sz: 10.0, c: 0xd8d5ce });
      hb.push({ x: hx + 19.4, y: hy + 0.4, z: hz - 3.6, sx: 10.0, sy: 0.2, sz: 5.0, c: 0x26a6c7 });
      hb.push({ x: hx + 19.8, y: hy + 0.4, z: hz + 6.2, sx: 12.8, sy: 0.2, sz: 7.6, c: 0x7a6a58 });

      /* Contenedor raíz del modelo Blender (preserva texturas, vidrio y LEDs) */
      const uHolder = new THREE.Group();
      uHolder.position.set(hx, hy + uModelYOff, hz);
      WORLD_ROOT.add(uHolder);

      /* LED indicador dinámico en el teclado del garage */
      const ledMat = markShared(new THREE.MeshBasicMaterial({ color: 0xff3d00 }));
      uState.ledMat = ledMat;
      const ledMesh = new THREE.Mesh(UNIT_BOX, ledMat);
      ledMesh.scale.set(0.11, 0.05, 0.03);
      ledMesh.position.set(-6.83, 1.50, -5.635);
      ledMesh.userData.noBatch = true;
      uHolder.add(ledMesh);

      /* Contenedor del portón seccional animado (6 paneles) */
      const doorGroup = new THREE.Group();
      doorGroup.userData.noBatch = true;
      uHolder.add(doorGroup);
      uState.doorGroup = doorGroup;

      /* Registro en GameState.world.gates (colisión + animación + raycast de balas) */
      const garGate = {
        id: 'u_garage_sectional',
        kind: 'u_garage_sectional',
        hx: hx - 13.02,
        hz: hz + GAR_Z_FRONT,
        dir: 1,
        len: 5.64,
        halfT: 0.14,
        ang: 0,
        omega: 0,
        prog: 0,
        wantOpen: false,
        moving: false,
        gateCx: hx - 10.20,
        gateCz: hz + GAR_Z_FRONT,
        m: doorGroup,
        applyPose: poseUGaragePanels
      };
      GameState.world.gates.push(garGate);
      uState.gate = garGate;

      /* Fuentes de luz en pool compartido (cero recompilación de shaders!) */
      uState.interiorLightSrc = addLandmarkPointSource(
        hx - 10.2, hy + uModelYOff + 3.05, hz - 0.6,
        0xeaf4ff, 0, 18, 1.4, 34
      );
      uState.patioLightSrc = addLandmarkPointSource(
        hx + 18.8, hy + uModelYOff + 2.55, hz + 5.2,
        0xffd79e, 0, 22, 1.5, 42
      );

      const convertGlbMaterial = (origMat) => {
        if (!origMat) return markShared(new THREE.MeshLambertMaterial({ color: 0xdddddd }));
        const nm = origMat.name || '';
        const isLed = /Mat_LED_/i.test(nm);
        const isWinGlow = /Mat_Win_WarmCurtain/i.test(nm);
        const isGlass = /Mat_Glass_/i.test(nm);
        const isWater = /Mat_Pool_Water/i.test(nm);
        if (origMat.map) {
          origMat.map.colorSpace = THREE.SRGBColorSpace;
          origMat.map.anisotropy = 4;
          origMat.map.wrapS = THREE.RepeatWrapping;
          origMat.map.wrapT = THREE.RepeatWrapping;
          origMat.map.needsUpdate = true;
        }
        if (isLed) {
          const em = origMat.emissive && (origMat.emissive.r + origMat.emissive.g + origMat.emissive.b > 0.05)
            ? origMat.emissive.clone() : new THREE.Color(0xffe0a0);
          return markShared(new THREE.MeshBasicMaterial({ color: em }));
        }
        if (isWater) {
          return markShared(new THREE.MeshLambertMaterial({
            color: origMat.color ? origMat.color.clone() : new THREE.Color(0x1699bd),
            transparent: true, opacity: 0.62, depthWrite: false, side: THREE.DoubleSide
          }));
        }
        if (isGlass) {
          const frost = /Frost/i.test(nm);
          return markShared(new THREE.MeshLambertMaterial({
            color: origMat.color ? origMat.color.clone() : new THREE.Color(frost ? 0xb8d6e6 : 0x162938),
            transparent: true, opacity: frost ? 0.72 : 0.44, depthWrite: false, side: THREE.DoubleSide
          }));
        }
        const lm = markShared(new THREE.MeshLambertMaterial({
          color: origMat.map ? new THREE.Color(0xffffff) : (origMat.color ? origMat.color.clone() : new THREE.Color(0xffffff)),
          map: origMat.map || null,
          emissive: isWinGlow ? new THREE.Color(0x7a572c) : new THREE.Color(0x000000),
          emissiveIntensity: isWinGlow ? 0.85 : 0
        }));
        return lm;
      };

      const loadQuintaU = (tries = 0) => {
        if (typeof THREE.GLTFLoader === 'undefined') {
          if (tries < 60) setTimeout(() => loadQuintaU(tries + 1), 150);
          else console.warn('GLTFLoader no disponible para assets/models/casas/quinta_u.glb');
          return;
        }
        const loader = new THREE.GLTFLoader();
        const matCache = new Map();
        const getCachedMat = (orig) => {
          if (!orig) return convertGlbMaterial(null);
          if (matCache.has(orig.uuid)) return matCache.get(orig.uuid);
          const nm = convertGlbMaterial(orig);
          matCache.set(orig.uuid, nm);
          return nm;
        };

        loader.load(
          'assets/models/casas/quinta_u.glb',
          gl => {
            const root = gl.scene;
            const toAdd = [];
            root.traverse(o => {
              if (!o.isMesh || !o.geometry) return;
              const nm = o.name || '';
              const origMat = Array.isArray(o.material) ? o.material[0] : o.material;
              const matNm = (origMat && origMat.name) || '';
              const isTransp = /Glass|Water/i.test(matNm);
              const isLed = /Mat_LED_/i.test(matNm);
              const isFloor = /concrete|travertine|garage_floor|paint_white|gravel|pool_tile/i.test(nm);
              o.material = getCachedMat(origMat);
              o.castShadow = !isTransp && !isLed && !isFloor;
              o.receiveShadow = !isLed;
              o.userData.noBatch = true;
              if (/pool_water/i.test(nm)) uState.poolWater = o;
              toAdd.push(o);
            });
            uHolder.add(root);
            for (let i = 0; i < toAdd.length; i++) {
              attachAsyncLandmarkMesh('landmark_u_house', toAdd[i], toAdd[i].castShadow);
            }
            updateWorldChunks(GameState.P.x, GameState.P.z, !!GameState.O.perf, true);
            GraphicsController.markDirty();
            invalidatePerfCull();
          },
          undefined,
          err => console.warn('Error cargando assets/models/casas/quinta_u.glb:', err)
        );

        loader.load(
          'assets/models/casas/quinta_u_porton.glb',
          gl => {
            const root = gl.scene;
            const panels = new Array(6).fill(null);
            root.traverse(o => {
              if (!o.isObject3D) return;
              const m = /^GaragePanel_(\d)$/.exec(o.name || '');
              if (m) {
                const idx = parseInt(m[1], 10);
                panels[idx] = o;
              }
              if (o.isMesh) {
                if (Array.isArray(o.material)) {
                  o.material = o.material.map(getCachedMat);
                } else {
                  o.material = getCachedMat(o.material);
                }
                o.castShadow = true;
                o.receiveShadow = true;
                o.userData.noBatch = true;
              }
            });
            /* Reparentar paneles (o sus grupos padre multi-material) a doorGroup */
            for (let i = 0; i < panels.length; i++) {
              if (!panels[i]) continue;
              doorGroup.add(panels[i]);
            }
            uState.panels = panels;
            poseUGaragePanels(garGate.prog || 0, !!garGate.moving);
            attachAsyncLandmarkMesh('landmark_u_house', doorGroup, true);
            updateWorldChunks(GameState.P.x, GameState.P.z, !!GameState.O.perf, true);
            GraphicsController.markDirty();
            invalidatePerfCull();
          },
          undefined,
          err => console.warn('Error cargando assets/models/casas/quinta_u_porton.glb:', err)
        );
      };
      loadQuintaU();
    }, {
      height: 9,
      onTransformPos(xfPt, rotY) {
        const up = xfPt(hx, hz);
        const sp_ = xfPt(hx - 8.5, hz - 10.8);
        const dpL = xfPt(hx - 13.02, hz + GAR_Z_FRONT);
        const dpC = xfPt(hx - 10.20, hz + GAR_Z_FRONT);
        world.uHousePos = {
          x: up[0], z: up[1], rotY,
          doorX: dpC[0], doorZ: dpC[1],
          saveiroX: sp_[0], saveiroZ: sp_[1], saveiroA: rotY
        };
        if (uState.gate) {
          uState.gate.hx = dpL[0];
          uState.gate.hz = dpL[1];
          uState.gate.ang = rotY;
          uState.gate.gateCx = dpC[0];
          uState.gate.gateCz = dpC[1];
        }
      }
    });

    /* Múltiples especies de árboles GLB dentro y alrededor de la calle en U, Vaz Ferreira y Playa */
    const uPine = (tx, tz, sc = 1.0) => placeTree('pino_alto', tx, tz, { scale: sc });
    const uJacaranda = (tx, tz, sc = 1.0, pink = false) =>
      placeTree('jacaranda', tx, tz, { scale: sc, paletteKey: pink ? 'pinkPalette' : 'palette' });
    const uEucalyptus = (tx, tz, sc = 1.0) => placeTree('eucalipto_alto', tx, tz, { scale: sc * 0.92 });
    const uAutumn = (tx, tz, sc = 1.0) =>
      placeTree(wRand() < 0.58 ? 'arbol_barrio_b' : 'jacaranda', tx, tz, { scale: sc * 0.95, paletteKey: 'autumnPalette' });
    const uOmbu = (tx, tz, sc = 1.0) => placeTree('ombu_centenario', tx, tz, { scale: sc * 0.92 });
    const uPalm = (tx, tz, sc = 1.0) => placeTree('palmera_costera', tx, tz, { scale: sc });

    /* Bosque variado dentro de la U (x = 464..544, z = 128..160) dejando despejada la nueva Quinta, driveway y patio/pileta/quincho (x=485..538, z=127..156) */
    const uTreePlan = [
      /* Sector Oeste del parque dentro de la U (x = 467..482) */
      [468, 131, 'pine', 1.05], [476, 130, 'jacaranda', 1.0], [482, 132, 'palm', 0.96],
      [469, 141, 'ombu', 1.05], [479, 140, 'autumn', 0.95],
      [468, 151, 'eucalyptus', 1.0], [477, 150, 'pink', 1.0], [483, 152, 'pine', 0.95],
      [472, 158.5, 'autumn', 1.0], [482, 158.5, 'jacaranda', 0.95],
      /* Franja verde Sur detrás de la casa/quincho */
      [496, 158.5, 'jacaranda', 0.88], [509, 158.5, 'autumn', 0.88], [522, 158.5, 'pink', 0.90], [534, 158.5, 'palm', 0.92],
      /* Franja verde Este junto a la vereda */
      [541, 132, 'palm', 1.0], [541.5, 143, 'jacaranda', 0.95], [541, 154, 'autumn', 0.95],
      /* Algunos árboles bordeando el lado exterior de la U (costa de la península) */
      [560, 126, 'palm', 1.05], [561, 144, 'eucalyptus', 1.0], [560, 162, 'pine', 1.0],
      [480, 176, 'jacaranda', 0.95], [508, 176, 'palm', 1.0], [536, 176, 'autumn', 0.95],
      /* Palmeras en el acceso de la Explanada del Cerro y árboles puntuales en Parque Débora Céspedes */
      [463.5, 97.5, 'palm', 1.05], [486, 113, 'palm', 1.08],
      [498, 113, 'palm', 1.05], [512, 113, 'palm', 1.05],
      [469, -4, 'eucalyptus', 0.95], [492, 34, 'jacaranda', 0.92],
      [489, 62, 'ombu', 0.85], [500, 82, 'palm', 1.0]
    ];
    for (let i = 0; i < uTreePlan.length; i++) {
      const [tx, tz, kind, sc] = uTreePlan[i];
      if (kind === 'pine') uPine(tx, tz, sc);
      else if (kind === 'jacaranda') uJacaranda(tx, tz, sc, false);
      else if (kind === 'pink') uJacaranda(tx, tz, sc, true);
      else if (kind === 'eucalyptus') uEucalyptus(tx, tz, sc);
      else if (kind === 'autumn') uAutumn(tx, tz, sc);
      else if (kind === 'ombu') uOmbu(tx, tz, sc);
      else if (kind === 'palm') uPalm(tx, tz, sc);
    }

    /* ===== 4C. PARQUE CARLOS VAZ FERREIRA, RAMBLA JOSÉ GURVICH, EXTENSIÓN PLAYA DEL CERRO Y TERMINAL PLAYA DEL CERRO ===== */
    {
      const pcx = VAZ_PLAZA_X;
      const pcz = VAZ_PLAZA_Z;
      const pcr = VAZ_PLAZA_R;
      const pcy = getTerrainHeight(pcx, pcz);
      const plazaTopY = pcy + 0.20;

      /* Textura procedural de senderos de granitullo/adoquín de parque con cordones claros */
      const makeVazPathTex = () => {
        const cv = document.createElement('canvas');
        cv.width = 256;
        cv.height = 256;
        const g = cv.getContext('2d');
        g.fillStyle = '#c8c0ae';
        g.fillRect(0, 0, 256, 256);
        /* Cordones claros en ambos bordes laterales (u = 0..0.11 y 0.89..1.0) */
        g.fillStyle = '#dad4c6';
        g.fillRect(0, 0, 28, 256);
        g.fillRect(228, 0, 28, 256);
        g.fillStyle = 'rgba(70,65,55,0.22)';
        g.fillRect(27, 0, 2, 256);
        g.fillRect(227, 0, 2, 256);
        /* Adoquines / losetas sutiles con leve variación tonal */
        const rows = 16;
        const rowH = 256 / rows;
        for (let r = 0; r < rows; r++) {
          const y0 = r * rowH;
          const cols = 6;
          const colW = 198 / cols;
          const off = (r & 1) ? colW * 0.5 : 0;
          for (let c = -1; c <= cols; c++) {
            const x0 = 29 + c * colW + off;
            const shade = ((r * 13 + c * 7) % 5) * 4 - 8;
            g.fillStyle = `rgb(${200 + shade}, ${192 + shade}, ${175 + shade})`;
            g.fillRect(Math.max(29, x0 + 1), y0 + 1, Math.min(227, x0 + colW - 1) - Math.max(29, x0 + 1), rowH - 2);
          }
          g.fillStyle = 'rgba(90,84,72,0.16)';
          g.fillRect(29, y0, 198, 1);
          g.fillStyle = 'rgba(110,104,92,0.18)';
          g.fillRect(0, y0, 27, 1);
          g.fillRect(229, y0, 27, 1);
        }
        const t = markShared(new THREE.CanvasTexture(cv));
        t.colorSpace = THREE.SRGBColorSpace;
        t.wrapS = THREE.ClampToEdgeWrapping;
        t.wrapT = THREE.RepeatWrapping;
        return t;
      };

      /* Textura radial de baldosas para la plazoleta circular central */
      const makeVazPlazaTex = () => {
        const cv = document.createElement('canvas');
        cv.width = 512;
        cv.height = 512;
        const g = cv.getContext('2d');
        const cx = 256, cy = 256;
        g.fillStyle = '#c9c2b2';
        g.fillRect(0, 0, 512, 512);
        const rings = [
          { r0: 0,   r1: 92,  col: '#b8b1a2', segs: 16 },
          { r0: 92,  r1: 148, col: '#cfc8b8', segs: 24 },
          { r0: 148, r1: 204, col: '#c4bdb0', segs: 32 },
          { r0: 204, r1: 242, col: '#d2cbbd', segs: 36 },
          { r0: 242, r1: 256, col: '#9e998e', segs: 40 }
        ];
        for (let ri = 0; ri < rings.length; ri++) {
          const rg = rings[ri];
          g.beginPath();
          g.arc(cx, cy, rg.r1, 0, Math.PI * 2);
          g.fillStyle = rg.col;
          g.fill();
          g.strokeStyle = 'rgba(72,68,60,0.22)';
          g.lineWidth = 2;
          g.stroke();
          for (let s = 0; s < rg.segs; s++) {
            const a = (s / rg.segs) * Math.PI * 2;
            g.beginPath();
            g.moveTo(cx + Math.cos(a) * rg.r0, cy + Math.sin(a) * rg.r0);
            g.lineTo(cx + Math.cos(a) * rg.r1, cy + Math.sin(a) * rg.r1);
            g.strokeStyle = 'rgba(78,74,64,0.18)';
            g.lineWidth = 1.5;
            g.stroke();
          }
        }
        /* Grano mineral sutil */
        for (let i = 0; i < 4500; i++) {
          const rx = (i * 73) % 512;
          const ry = (i * 197 + ((i >> 4) * 31)) % 512;
          g.fillStyle = (i & 1) ? 'rgba(255,255,255,0.05)' : 'rgba(50,45,38,0.05)';
          g.fillRect(rx, ry, 2, 2);
        }
        const t = markShared(new THREE.CanvasTexture(cv));
        t.colorSpace = THREE.SRGBColorSpace;
        return t;
      };

      const vazPathMat = markShared(new THREE.MeshLambertMaterial({
        map: makeVazPathTex(),
        side: THREE.DoubleSide
      }));
      const vazPlazaMat = markShared(new THREE.MeshLambertMaterial({ map: makeVazPlazaTex() }));

      /* 1. Senderos curvos continuos de Parque Carlos Vaz Ferreira (con falda lateral enterrada y corona suave, sin clipear ni hacer z-fighting en la plazoleta) */
      const vazPaths = [];
      const addVazWalkway = (ctrlPts, width = 2.8, segs = 14, clipPlaza = true) => {
        const rawSamples = sampleCatmullRom(ctrlPts, segs, false);
        if (rawSamples.length < 2) return rawSamples;
        vazPaths.push({ width, pts: rawSamples.map(p => [p.x, p.z]) });

        /* Dividir en sub-tramos fuera del interior de la plazoleta (terminan bajo el borde r = pcr - 0.35 para cero z-fighting) */
        const clipR = pcr - 0.35;
        const segments = [];
        let cur = [];
        const pushPoint = (pt) => {
          if (!cur.length || Math.hypot(pt.x - cur[cur.length - 1].x, pt.z - cur[cur.length - 1].z) > 0.15) {
            cur.push(pt);
          }
        };
        if (!clipPlaza) {
          segments.push(rawSamples);
        } else {
          for (let i = 0; i < rawSamples.length; i++) {
            const p = rawSamples[i];
            const d = Math.hypot(p.x - pcx, p.z - pcz);
            const inside = d < clipR;
            if (i > 0) {
              const prev = rawSamples[i - 1];
              const dPrev = Math.hypot(prev.x - pcx, prev.z - pcz);
              const prevIn = dPrev < clipR;
              if (prevIn !== inside) {
                const denom = Math.abs(d - dPrev) || 1;
                const t = Math.max(0, Math.min(1, (clipR - dPrev) / (d - dPrev || 1e-5)));
                const bx = prev.x + (p.x - prev.x) * t;
                const bz = prev.z + (p.z - prev.z) * t;
                if (denom > 1e-4) {
                  if (!prevIn && inside) {
                    pushPoint({ x: bx, z: bz });
                    if (cur.length >= 2) segments.push(cur);
                    cur = [];
                  } else if (prevIn && !inside) {
                    cur = [{ x: bx, z: bz }];
                  }
                }
              }
            }
            if (!inside) pushPoint(p);
          }
          if (cur.length >= 2) segments.push(cur);
        }

        const hw = width * 0.5;
        const skirtOff = hw + 0.30;
        for (let si = 0; si < segments.length; si++) {
          const pts = segments[si];
          const pos = [];
          const uv = [];
          const idx = [];
          let accLen = 0;
          for (let i = 0; i < pts.length; i++) {
            const p = pts[i];
            const prev = pts[Math.max(0, i - 1)];
            const next = pts[Math.min(pts.length - 1, i + 1)];
            if (i > 0) accLen += Math.hypot(p.x - prev.x, p.z - prev.z);
            const tx = next.x - prev.x;
            const tz = next.z - prev.z;
            const len = Math.hypot(tx, tz) || 1;
            const nx = -tz / len;
            const nz = tx / len;

            const lox = p.x + nx * skirtOff, loz = p.z + nz * skirtOff;
            const lx  = p.x + nx * hw,       lz  = p.z + nz * hw;
            const cx_ = p.x,                 cz_ = p.z;
            const rx  = p.x - nx * hw,       rz  = p.z - nz * hw;
            const rox = p.x - nx * skirtOff, roz = p.z - nz * skirtOff;

            const distP = Math.hypot(cx_ - pcx, cz_ - pcz);
            const nearPlaza = Math.max(0, 1 - Math.max(0, distP - clipR) / 2.2);
            const topLift = 0.11 + nearPlaza * 0.065;
            const midLift = 0.135 + nearPlaza * 0.045;

            const loy = getTerrainHeight(lox, loz) - 0.16;
            const ly  = getTerrainHeight(lx, lz) + topLift;
            const cy_ = getTerrainHeight(cx_, cz_) + midLift;
            const ry  = getTerrainHeight(rx, rz) + topLift;
            const roy = getTerrainHeight(rox, roz) - 0.16;

            const vCoord = accLen * 0.32;
            pos.push(
              lox, loy, loz,
              lx,  ly,  lz,
              cx_, cy_, cz_,
              rx,  ry,  rz,
              rox, roy, roz
            );
            uv.push(
              0.0,  vCoord,
              0.11, vCoord,
              0.50, vCoord,
              0.89, vCoord,
              1.0,  vCoord
            );
            if (i < pts.length - 1) {
              const b = i * 5;
              for (let k = 0; k < 4; k++) {
                idx.push(b + k, b + k + 5, b + k + 1, b + k + 1, b + k + 5, b + k + 6);
              }
            }
          }
          const geo = new THREE.BufferGeometry();
          geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
          geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
          geo.setIndex(idx);
          geo.computeVertexNormals();
          const mesh = new THREE.Mesh(geo, vazPathMat);
          mesh.receiveShadow = true;
          WORLD_ROOT.add(mesh);
        }
        return rawSamples;
      };

      const vazMain = addVazWalkway([
        [-140, 174], [-118, 216], [-92, 249], [pcx, pcz],
        [-28, 304], [14, 354], [48, 404], [76, 456]
      ], 3.0, 14, true);
      const vazBranchNE = addVazWalkway([[pcx, pcz], [-50, 224], [-38, 183]], 2.5, 10, true);
      const vazBranchSW = addVazWalkway([[pcx, pcz], [-96, 290], [-114, 302]], 2.5, 10, true);
      const vazBranchS  = addVazWalkway([[-28, 304], [-34, 352], [-32, 390]], 2.4, 10, false);
      const vazBranchE  = addVazWalkway([[14, 354], [30, 272], [28, 165]], 2.4, 10, false);
      world.mapVazFerreiraPaths = vazPaths;

      /* Helper de distancia a cualquier sendero o a la plazoleta de Parque Carlos Vaz Ferreira */
      const minDistToVazPaths = (qx, qz, excludeMain = false) => {
        let best = Infinity;
        for (let pi = excludeMain ? 1 : 0; pi < vazPaths.length; pi++) {
          const pts = vazPaths[pi].pts;
          const hw = (vazPaths[pi].width || 2.5) * 0.5;
          for (let j = 0; j < pts.length - 1; j++) {
            const x0 = pts[j][0], z0 = pts[j][1];
            const x1 = pts[j + 1][0], z1 = pts[j + 1][1];
            const dx = x1 - x0, dz = z1 - z0;
            const l2 = dx * dx + dz * dz;
            const t = l2 > 1e-6 ? Math.max(0, Math.min(1, ((qx - x0) * dx + (qz - z0) * dz) / l2)) : 0;
            const d = Math.hypot(qx - (x0 + t * dx), qz - (z0 + t * dz)) - hw;
            if (d < best) best = d;
          }
        }
        return best;
      };
      world._isOnVazFeature = (qx, qz, margin = 2.0) => {
        if (Math.hypot(qx - pcx, qz - pcz) < pcr + margin + 1.2) return true;
        return minDistToVazPaths(qx, qz, false) < margin;
      };

      /* Helper de banco de parque montevideano (hierro fundido + listones de madera cálida + respaldo inclinado + apoyabrazos + rotación real) */
      const benchWoodMat = markShared(new THREE.MeshLambertMaterial({ color: 0x8b5a36 }));
      const benchWoodTrimMat = markShared(new THREE.MeshLambertMaterial({ color: 0x764a2b }));
      const benchIronMat = markShared(new THREE.MeshLambertMaterial({ color: 0x263238 }));
      const benchPadMat = markShared(new THREE.MeshLambertMaterial({ color: 0xbcb5a7 }));
      const benchPart = (grp, geo, mat, sx, sy, sz, x, y, z, rx = 0, cast = true) => {
        const m = new THREE.Mesh(geo, mat);
        m.scale.set(sx, sy, sz);
        m.position.set(x, y, z);
        if (rx) m.rotation.x = rx;
        m.castShadow = cast;
        m.receiveShadow = true;
        grp.add(m);
      };
      const addParkBench = (bx, bz, yaw, yBase, withPad = false) => {
        const grp = new THREE.Group();
        grp.position.set(bx, yBase, bz);
        grp.rotation.y = yaw;
        if (withPad) {
          /* Loseta de piedra nivelada con base enterrada para que los bancos en ladera jamás floten */
          benchPart(grp, UNIT_BOX, benchPadMat, 2.75, 0.42, 1.48, 0, -0.18, 0.04, 0, false);
        }
        /* Patas, soportes laterales y apoyabrazos de hierro fundido */
        for (const sx of [-0.86, 0.86]) {
          benchPart(grp, UNIT_BOX, benchIronMat, 0.065, 0.46, 0.065, sx, 0.21, 0.20, 0, true);
          benchPart(grp, UNIT_BOX, benchIronMat, 0.065, 0.46, 0.065, sx, 0.21, -0.20, 0, true);
          benchPart(grp, UNIT_BOX, benchIronMat, 0.075, 0.055, 0.50, sx, 0.42, 0.0, 0, true);
          benchPart(grp, UNIT_BOX, benchIronMat, 0.055, 0.48, 0.055, sx, 0.65, -0.25, -0.22, true);
          benchPart(grp, UNIT_BOX, benchIronMat, 0.055, 0.045, 0.45, sx, 0.61, 0.0, 0, true);
          benchPart(grp, UNIT_BOX, benchIronMat, 0.05, 0.18, 0.05, sx, 0.51, 0.20, 0, true);
        }
        /* Travesaño inferior estructural */
        benchPart(grp, UNIT_BOX, benchIronMat, 1.72, 0.04, 0.04, 0, 0.19, -0.18, 0, false);
        /* 3 listones de madera del asiento */
        benchPart(grp, UNIT_BOX, benchWoodMat,     2.12, 0.045, 0.135, 0, 0.46,  0.165, 0.04, true);
        benchPart(grp, UNIT_BOX, benchWoodTrimMat, 2.12, 0.045, 0.135, 0, 0.455, 0.0,   0,    true);
        benchPart(grp, UNIT_BOX, benchWoodMat,     2.12, 0.045, 0.135, 0, 0.45, -0.165, 0,    true);
        /* 2 listones inclinados del respaldo */
        benchPart(grp, UNIT_BOX, benchWoodMat,     2.12, 0.125, 0.04,  0, 0.65, -0.235, -0.22, true);
        benchPart(grp, UNIT_BOX, benchWoodTrimMat, 2.12, 0.125, 0.04,  0, 0.81, -0.275, -0.22, true);
        WORLD_ROOT.add(grp);

        /* Collider ajustado a la orientación real del banco */
        const ca = Math.abs(Math.cos(yaw));
        const sa = Math.abs(Math.sin(yaw));
        const hx = ca * 1.08 + sa * 0.36;
        const hz = sa * 1.08 + ca * 0.36;
        colliders.push([bx - hx, bz - hz, bx + hx, bz + hz, yBase + 0.92]);
        return grp;
      };

      const binMetalMat = markShared(new THREE.MeshLambertMaterial({ color: 0x354742 }));
      const binRimMat = markShared(new THREE.MeshLambertMaterial({ color: 0x212c29 }));
      const addParkBin = (tx, tz, ty) => {
        const g = new THREE.Group();
        g.position.set(tx, ty, tz);
        const body = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.21, 0.72, 10), binMetalMat);
        body.position.y = 0.36;
        body.castShadow = true;
        body.receiveShadow = true;
        g.add(body);
        const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.25, 0.08, 10), binRimMat);
        rim.position.y = 0.74;
        g.add(rim);
        WORLD_ROOT.add(g);
      };

      /* 2. Plazoleta circular central de Parque Carlos Vaz Ferreira (nivelada sobre la ladera + cantero + monolito + 4 bancos radiales + 4 faroles) */
      {
        /* Zócalo de contención de piedra enterrado (evita cualquier hueco en el borde de la meseta) */
        const plinth = new THREE.Mesh(
          new THREE.CylinderGeometry(pcr + 0.16, pcr + 0.62, 1.40, 32),
          markShared(new THREE.MeshLambertMaterial({ color: 0x9b968c }))
        );
        plinth.position.set(pcx, plazaTopY - 0.72, pcz);
        plinth.receiveShadow = true;
        WORLD_ROOT.add(plinth);

        /* Piso circular con textura de baldosas radiales a cota exacta de onSlab (plazaTopY) */
        const disc = new THREE.Mesh(
          new THREE.CylinderGeometry(pcr - 0.02, pcr + 0.04, 0.08, 32),
          vazPlazaMat
        );
        disc.position.set(pcx, plazaTopY - 0.04, pcz);
        disc.receiveShadow = true;
        WORLD_ROOT.add(disc);

        /* Cantero circular central de granito + césped + flores + monolito conmemorativo */
        const planterMat = markShared(new THREE.MeshLambertMaterial({ color: 0xb5afa4 }));
        const planterRimMat = markShared(new THREE.MeshLambertMaterial({ color: 0xc9c3b8 }));
        const planterWall = new THREE.Mesh(new THREE.CylinderGeometry(2.52, 2.68, 0.50, 24), planterMat);
        planterWall.position.set(pcx, plazaTopY + 0.25, pcz);
        planterWall.castShadow = true;
        planterWall.receiveShadow = true;
        WORLD_ROOT.add(planterWall);

        const planterRim = new THREE.Mesh(new THREE.CylinderGeometry(2.62, 2.60, 0.09, 24), planterRimMat);
        planterRim.position.set(pcx, plazaTopY + 0.50, pcz);
        planterRim.receiveShadow = true;
        WORLD_ROOT.add(planterRim);

        const planterLawn = new THREE.Mesh(
          new THREE.CylinderGeometry(2.26, 2.28, 0.12, 20),
          markShared(new THREE.MeshLambertMaterial({ color: 0x457d36 }))
        );
        planterLawn.position.set(pcx, plazaTopY + 0.46, pcz);
        planterLawn.receiveShadow = true;
        WORLD_ROOT.add(planterLawn);
        colliders.push([pcx - 2.6, pcz - 2.6, pcx + 2.6, pcz + 2.6, plazaTopY + 2.8]);

        /* Flores y matas ornamentales bajas rodeando el monolito */
        const flowerCols = [0x9c6ade, 0xe8b931, 0xd9534f, 0x4e9442];
        for (let f = 0; f < 8; f++) {
          const fa = f * (Math.PI * 0.25) + 0.2;
          const fx = pcx + Math.cos(fa) * 1.68;
          const fz = pcz + Math.sin(fa) * 1.68;
          const bush = new THREE.Mesh(
            new THREE.DodecahedronGeometry(0.36, 0),
            markShared(new THREE.MeshLambertMaterial({ color: (f & 1) ? 0x3b7832 : 0x49883b }))
          );
          bush.scale.set(1.15, 0.65, 1.15);
          bush.position.set(fx, plazaTopY + 0.62, fz);
          bush.castShadow = true;
          WORLD_ROOT.add(bush);
          const bloom = new THREE.Mesh(
            new THREE.DodecahedronGeometry(0.18, 0),
            markShared(new THREE.MeshLambertMaterial({ color: flowerCols[f % flowerCols.length] }))
          );
          bloom.position.set(fx, plazaTopY + 0.80, fz);
          WORLD_ROOT.add(bloom);
        }

        /* Monolito de granito con placa conmemorativa "Parque Carlos Vaz Ferreira" */
        const monoGrp = new THREE.Group();
        monoGrp.position.set(pcx, plazaTopY + 0.50, pcz);
        monoGrp.rotation.y = -Math.PI * 0.25;
        const mStep = new THREE.Mesh(UNIT_BOX, markShared(new THREE.MeshLambertMaterial({ color: 0x8f8a81 })));
        mStep.scale.set(1.42, 0.28, 1.02);
        mStep.position.y = 0.14;
        mStep.castShadow = true;
        mStep.receiveShadow = true;
        monoGrp.add(mStep);
        const mBody = new THREE.Mesh(UNIT_BOX, markShared(new THREE.MeshLambertMaterial({ color: 0xa6a198 })));
        mBody.scale.set(1.06, 1.85, 0.46);
        mBody.position.y = 1.20;
        mBody.castShadow = true;
        mBody.receiveShadow = true;
        monoGrp.add(mBody);
        const mCap = new THREE.Mesh(UNIT_BOX, markShared(new THREE.MeshLambertMaterial({ color: 0xbfb9ae })));
        mCap.scale.set(1.16, 0.14, 0.56);
        mCap.position.y = 2.18;
        mCap.castShadow = true;
        monoGrp.add(mCap);

        const pqCv = document.createElement('canvas');
        pqCv.width = 256; pqCv.height = 144;
        const pqG = pqCv.getContext('2d');
        pqG.fillStyle = '#3b3328';
        pqG.fillRect(0, 0, 256, 144);
        pqG.strokeStyle = '#d4af5a';
        pqG.lineWidth = 6;
        pqG.strokeRect(8, 8, 240, 128);
        pqG.fillStyle = '#efd287';
        pqG.textAlign = 'center';
        pqG.font = 'bold 20px Georgia, serif';
        pqG.fillText('PARQUE', 128, 48);
        pqG.font = 'bold 24px Georgia, serif';
        pqG.fillText('CARLOS VAZ', 128, 84);
        pqG.fillText('FERREIRA', 128, 114);
        const pqTex = markShared(new THREE.CanvasTexture(pqCv));
        pqTex.colorSpace = THREE.SRGBColorSpace;
        const pqMat = markShared(new THREE.MeshLambertMaterial({ map: pqTex }));
        for (const side of [-1, 1]) {
          const plaque = new THREE.Mesh(UNIT_BOX, pqMat);
          plaque.scale.set(0.84, 0.48, 0.04);
          plaque.position.set(0, 1.38, side * 0.24);
          monoGrp.add(plaque);
        }
        WORLD_ROOT.add(monoGrp);

        /* 4 bancos radiales y 4 faroles ornamentales ubicados en los 4 cuadrantes LIBRES entre los senderos diagonales (0°, 90°, 180°, 270°) */
        const plazaSectors = [0, Math.PI * 0.5, Math.PI, Math.PI * 1.5];
        for (let k = 0; k < plazaSectors.length; k++) {
          const ang = plazaSectors[k];
          const ca = Math.cos(ang), sa = Math.sin(ang);
          const bx = pcx + ca * 6.05;
          const bz = pcz + sa * 6.05;
          /* Frente del banco (+Z local) apuntando exactamente al centro del cantero */
          const yaw = Math.atan2(-ca, -sa);
          addParkBench(bx, bz, yaw, plazaTopY, false);

          /* Papelera junto a dos bancos alternados */
          if ((k & 1) === 0) {
            const ta = ang + 0.24;
            addParkBin(pcx + Math.cos(ta) * 6.15, pcz + Math.sin(ta) * 6.15, plazaTopY);
          }

          /* Farol ornamental sobre el borde nivelado detrás del banco, 100% fuera de los senderos */
          const lx = pcx + ca * 7.75;
          const lz = pcz + sa * 7.75;
          pl.push({ x: lx, y: plazaTopY, z: lz, sx: 0.18, sy: 4.15, sz: 0.18, c: 0x263038, style: 'plaza', tone: 'sodium' });
          lp.push({ x: lx, y: plazaTopY + 4.05, z: lz, sx: 0.36, sy: 0.36, sz: 0.36, c: 0xfff3c0 });
        }

        /* Arbustos ornamentales enmarcando suavemente el entorno exterior de la plazoleta */
        for (const a of [0.16, 1.42, 1.72, 2.98, 3.30, 4.55, 4.88, 6.12]) {
          const sx = pcx + Math.cos(a) * (pcr + 2.4);
          const sz = pcz + Math.sin(a) * (pcr + 2.4);
          if (minDistToVazPaths(sx, sz, false) > 1.6) {
            placeTree('arbusto_arbolito', sx, sz, { scale: 0.78 });
          }
        }
      }

      /* 3. Luminarias peatonales bien espaciadas y perpendiculares a los senderos (sin meterse en la plazoleta ni chocar con calles) */
      const vazLampPts = [];
      for (const ang of [0, Math.PI * 0.5, Math.PI, Math.PI * 1.5]) {
        vazLampPts.push([pcx + Math.cos(ang) * 7.75, pcz + Math.sin(ang) * 7.75]);
      }
      const placeWalkwayLamps = (samples, halfW, spacing = 26, startDist = 18) => {
        let acc = 0;
        let nextD = startDist;
        let toggle = 0;
        for (let i = 1; i < samples.length - 1; i++) {
          const prev = samples[i - 1];
          const p = samples[i];
          const next = samples[i + 1];
          acc += Math.hypot(p.x - prev.x, p.z - prev.z);
          if (acc < nextD) continue;
          const tx = next.x - prev.x;
          const tz = next.z - prev.z;
          const len = Math.hypot(tx, tz) || 1;
          const nx = -tz / len;
          const nz = tx / len;
          const side = (toggle & 1) ? 1 : -1;
          const off = halfW + 1.25;
          const lx = p.x + nx * side * off;
          const lz = p.z + nz * side * off;
          if (Math.hypot(lx - pcx, lz - pcz) < pcr + 5.8) continue;
          const rqL = queryRoad(lx, lz);
          if (rqL.dist < rqL.halfW + 7.5) continue;
          if (minDistToVazPaths(lx, lz, false) < 0.75) continue;
          let tooClose = false;
          for (let k = 0; k < vazLampPts.length; k++) {
            if (Math.hypot(lx - vazLampPts[k][0], lz - vazLampPts[k][1]) < 18.0) { tooClose = true; break; }
          }
          if (tooClose) continue;
          const ly = getTerrainHeight(lx, lz);
          pl.push({ x: lx, y: ly, z: lz, sx: 0.18, sy: 4.15, sz: 0.18, c: 0x263038, style: 'plaza', tone: 'sodium' });
          lp.push({ x: lx, y: ly + 4.05, z: lz, sx: 0.36, sy: 0.36, sz: 0.36, c: 0xfff3c0 });
          vazLampPts.push([lx, lz]);
          nextD = acc + spacing;
          toggle++;
        }
      };
      placeWalkwayLamps(vazMain, 1.5, 26, 17);
      placeWalkwayLamps(vazBranchNE, 1.25, 28, 22);
      placeWalkwayLamps(vazBranchSW, 1.25, 28, 22);
      placeWalkwayLamps(vazBranchS, 1.2, 30, 24);
      placeWalkwayLamps(vazBranchE, 1.2, 32, 26);

      /* 4. Bancos orientados paralelamente a los senderos con loseta nivelada (nunca flotan en pendiente) */
      const placeBenchOnPath = (samples, frac, halfW, side) => {
        const idx = Math.max(1, Math.min(samples.length - 2, Math.round(frac * (samples.length - 1))));
        const prev = samples[idx - 1];
        const p = samples[idx];
        const next = samples[idx + 1];
        const tx = next.x - prev.x;
        const tz = next.z - prev.z;
        const len = Math.hypot(tx, tz) || 1;
        const nx = -tz / len;
        const nz = tx / len;
        const off = halfW + 1.45;
        const bx = p.x + nx * side * off;
        const bz = p.z + nz * side * off;
        if (Math.hypot(bx - pcx, bz - pcz) < pcr + 5.0) return;
        const rqB = queryRoad(bx, bz);
        if (rqB.dist < rqB.halfW + 6.0) return;
        const by = getTerrainHeight(bx, bz) + 0.08;
        /* Frente del banco (+Z local) mirando hacia el sendero */
        const yaw = Math.atan2(-nx * side, -nz * side);
        addParkBench(bx, bz, yaw, by, true);
      };
      placeBenchOnPath(vazMain, 0.16, 1.5,  1);
      placeBenchOnPath(vazMain, 0.56, 1.5, -1);
      placeBenchOnPath(vazMain, 0.72, 1.5,  1);
      placeBenchOnPath(vazMain, 0.86, 1.5, -1);
      placeBenchOnPath(vazBranchNE, 0.55, 1.25, 1);
      placeBenchOnPath(vazBranchE,  0.48, 1.20, -1);

      /* Cartel de entrada de Parque Carlos Vaz Ferreira junto al acceso NO (a un costado del sendero, sin invadirlo) */
      {
        const sx = -128.5, sz = 183.5;
        const sy = getTerrainHeight(sx, sz);
        const signGrp = new THREE.Group();
        signGrp.position.set(sx, sy, sz);
        signGrp.rotation.y = -0.58;
        const postMat = markShared(new THREE.MeshLambertMaterial({ color: 0x5c3d28 }));
        const stoneMat = markShared(new THREE.MeshLambertMaterial({ color: 0x9b958a }));
        const base = new THREE.Mesh(UNIT_BOX, stoneMat);
        base.scale.set(2.9, 0.72, 0.68);
        base.position.y = -0.02;
        base.receiveShadow = true;
        signGrp.add(base);
        for (const px of [-1.15, 1.15]) {
          const post = new THREE.Mesh(UNIT_BOX, postMat);
          post.scale.set(0.16, 2.25, 0.16);
          post.position.set(px, 1.12, 0);
          post.castShadow = true;
          signGrp.add(post);
        }
        const sCv = document.createElement('canvas');
        sCv.width = 512; sCv.height = 160;
        const sG = sCv.getContext('2d');
        sG.fillStyle = '#2d4a2d';
        sG.fillRect(0, 0, 512, 160);
        sG.strokeStyle = '#dfd6be';
        sG.lineWidth = 8;
        sG.strokeRect(10, 10, 492, 140);
        sG.fillStyle = '#f5efe0';
        sG.textAlign = 'center';
        sG.font = 'bold 34px Georgia, serif';
        sG.fillText('PARQUE', 256, 62);
        sG.font = 'bold 40px Georgia, serif';
        sG.fillText('CARLOS VAZ FERREIRA', 256, 118);
        const sTex = markShared(new THREE.CanvasTexture(sCv));
        sTex.colorSpace = THREE.SRGBColorSpace;
        const board = new THREE.Mesh(UNIT_BOX, markShared(new THREE.MeshLambertMaterial({ map: sTex })));
        board.scale.set(2.45, 0.82, 0.12);
        board.position.set(0, 1.68, 0);
        board.castShadow = true;
        signGrp.add(board);
        WORLD_ROOT.add(signGrp);
        colliders.push([sx - 1.3, sz - 1.3, sx + 1.3, sz + 1.3, sy + 2.3]);
      }

      /* Arboleda variada de Parque Carlos Vaz Ferreira + ladera Sur expandida del Cerro hasta z=504 */
      const vazTreePlan = [
        [-146, 158, 'eucalyptus', 1.05], [-136, 198, 'jacaranda', 1.02], [-130, 242, 'pine', 1.0],
        [-112, 194, 'ombu', 1.08], [-102, 232, 'eucalyptus', 1.04], [-102, 276, 'autumn', 0.96],
        [-84, 200, 'pine', 1.02], [-84, 294, 'jacaranda', 1.0], [-74, 332, 'eucalyptus', 1.06],
        [-56, 208, 'pink', 0.95], [-52, 314, 'ombu', 1.12], [-44, 358, 'pine', 1.0],
        [-38, 250, 'eucalyptus', 1.05], [-18, 212, 'jacaranda', 1.02], [-14, 324, 'autumn', 0.98],
        [-8, 378, 'eucalyptus', 1.08], [6, 236, 'pine', 1.05], [10, 304, 'ombu', 1.04],
        [18, 392, 'jacaranda', 1.0], [26, 218, 'eucalyptus', 1.02], [32, 336, 'pink', 0.96],
        [40, 384, 'pine', 1.06], [48, 424, 'eucalyptus', 1.04], [58, 344, 'ombu', 1.06],
        [68, 422, 'jacaranda', 1.0], [78, 386, 'pine', 1.0],
        /* Ladera Sur expandida del Cerro (entre el anillo en z=302 y la nueva calle de la playa en z=504) */
        [92, 336, 'eucalyptus', 1.12], [116, 332, 'ombu', 1.10], [142, 338, 'pine', 1.08],
        [174, 334, 'eucalyptus', 1.06], [194, 352, 'jacaranda', 1.02],
        [86, 374, 'pine', 1.08], [112, 378, 'eucalyptus', 1.12], [138, 384, 'ombu', 1.08],
        [168, 376, 'pine', 1.06], [192, 394, 'eucalyptus', 1.04],
        [88, 418, 'ombu', 1.08], [116, 418, 'pine', 1.06], [144, 416, 'eucalyptus', 1.08],
        [176, 418, 'jacaranda', 1.02], [198, 434, 'pine', 1.04],
        [98, 456, 'eucalyptus', 1.06], [114, 466, 'pine', 1.02], [202, 466, 'ombu', 1.0],
        /* Palmeras costeras bordeando Rambla José Gurvich */
        [-142, 248, 'palm', 1.0], [-118, 294, 'palm', 1.02], [-68, 352, 'palm', 1.02],
        [-2, 404, 'palm', 1.05], [52, 444, 'palm', 1.06], [100, 468, 'palm', 1.04]
      ];
      for (let i = 0; i < vazTreePlan.length; i++) {
        const [tx, tz, kind, sc] = vazTreePlan[i];
        const rqT = queryRoad(tx, tz);
        if (rqT.dist < rqT.halfW + 4.0) continue;
        if (world._isOnVazFeature(tx, tz, 2.2)) continue;
        if (kind === 'pine') uPine(tx, tz, sc);
        else if (kind === 'jacaranda') uJacaranda(tx, tz, sc, false);
        else if (kind === 'pink') uJacaranda(tx, tz, sc, true);
        else if (kind === 'eucalyptus') uEucalyptus(tx, tz, sc);
        else if (kind === 'autumn') uAutumn(tx, tz, sc);
        else if (kind === 'ombu') uOmbu(tx, tz, sc);
        else if (kind === 'palm') uPalm(tx, tz, sc);
      }

      LM.push({ n: 'Parque Carlos Vaz Ferreira', x: pcx, z: pcz });

      /* Nota: Rambla José Gurvich ya cuenta con alumbrado automático IM perpendicular en ambas veredas vía streetLampSites */

      /* 3. Extensión de Playa del Cerro: palmeras, sombrillas oeste y 2 canchas de vóley playero */
      const beachPalmCoords = [
        /* Palmeras en la playa principal (borde parque/arena) */
        [232, 222 + BEACH_DZ, 1.06], [262, 222 + BEACH_DZ, 1.04], [296, 222 + BEACH_DZ, 1.08],
        [332, 222 + BEACH_DZ, 1.04], [368, 222 + BEACH_DZ, 1.06], [404, 222 + BEACH_DZ, 1.05],
        [436, 222 + BEACH_DZ, 1.08], [454, 222 + BEACH_DZ, 1.02],
        /* Palmeras acompañando la playa curva oeste bajo Terminal y Rambla Gurvich */
        [194, swBeachParams(194).sandStart - 2, 1.06],
        [164, swBeachParams(164).sandStart - 2, 1.08],
        [130, swBeachParams(130).sandStart - 2, 1.05],
        [94,  swBeachParams(94).sandStart - 2, 1.04],
        [40,  swBeachParams(40).sandStart - 2, 1.02],
        [-4,  swBeachParams(-4).sandStart - 2, 0.98],
        [-44, swBeachParams(-44).sandStart - 2, 0.96]
      ];
      for (let i = 0; i < beachPalmCoords.length; i++) {
        if (offroadPeninsulaSignedDist(beachPalmCoords[i][0], beachPalmCoords[i][1]) < 16) continue;
        uPalm(beachPalmCoords[i][0], beachPalmCoords[i][1], beachPalmCoords[i][2]);
      }

      /* Sombrillas extra en la arena curva oeste */
      const umbWestCols = [0xe53935, 0x1e88e5, 0xffca28, 0x43a047, 0xff7043];
      for (const ux of [104, 134, 166, 198, 226, 20, -18]) {
        const bpU = swBeachParams(ux);
        const uz = bpU.sandStart + (bpU.waterStart - bpU.sandStart) * 0.45;
        if (offroadPeninsulaSignedDist(ux, uz) < 16) continue;
        const uy = getTerrainHeight(ux, uz);
        const col = pick(umbWestCols);
        cyl(0.06, 2.3, 0xeeeeee, ux, uy, uz, false, 6);
        cyl(1.75, 0.28, col, ux, uy + 2.15, uz, false, 10);
        B(1.1, 0.05, 2.1, col, ux + 1.05, uy + 0.02, uz + 0.4, false, false);
      }

      /* 2 Canchas de Vóley Playero (una en la playa curva oeste y una en Playa del Cerro principal) */
      const buildBeachVolleyball = (vx, vz, rotY) => {
        const vy = getTerrainHeight(vx, vz);
        const grp = new THREE.Group();
        grp.position.set(vx, vy + 0.06, vz);
        grp.rotation.y = rotY;
        const lineMat = markShared(new THREE.MeshLambertMaterial({ color: 0xfafafa }));
        const postMat = markShared(new THREE.MeshLambertMaterial({ color: 0x37474f }));
        const netMat = markShared(new THREE.MeshLambertMaterial({ color: 0xf4f8fc, transparent: true, opacity: 0.72, side: THREE.DoubleSide }));
        const cw = 16.0, cd = 8.0;
        /* Cintas blancas delimitadoras sobre la arena */
        const mkLine = (w, d, lx, lz) => {
          const m = new THREE.Mesh(UNIT_BOX, lineMat);
          m.scale.set(w, 0.04, d);
          m.position.set(lx, 0.02, lz);
          grp.add(m);
        };
        mkLine(cw, 0.14, 0, -cd * 0.5);
        mkLine(cw, 0.14, 0,  cd * 0.5);
        mkLine(0.14, cd, -cw * 0.5, 0);
        mkLine(0.14, cd,  cw * 0.5, 0);
        mkLine(0.10, cd, 0, 0);
        /* Postes y red reglamentaria al medio */
        for (const s of [-1, 1]) {
          const post = new THREE.Mesh(UNIT_BOX, postMat);
          post.scale.set(0.12, 2.55, 0.12);
          post.position.set(0, 1.25, s * (cd * 0.5 + 0.35));
          post.castShadow = true;
          grp.add(post);
        }
        const net = new THREE.Mesh(new THREE.PlaneGeometry(cd + 0.5, 1.0), netMat);
        net.rotation.y = Math.PI * 0.5;
        net.position.set(0, 1.92, 0);
        grp.add(net);
        const topTape = new THREE.Mesh(UNIT_BOX, lineMat);
        topTape.scale.set(0.06, 0.08, cd + 0.6);
        topTape.position.set(0, 2.42, 0);
        grp.add(topTape);
        WORLD_ROOT.add(grp);
      };
      if (offroadPeninsulaSignedDist(56, swBeachParams(56).sandStart + 18) >= 16) {
        buildBeachVolleyball(56, swBeachParams(56).sandStart + 18, 0.42);
      }
      buildBeachVolleyball(326, 244 + BEACH_DZ, 0);

      /* 5. TERMINAL DEL CERRO CALIBRADA (rotada 90° izq., alineada geográficamente sobre Av. Carlos María Ramírez, Turquía, Pedro Castellino y Ramón Tabárez + lote BROU) */
      buildMovableLandmark('landmark_term_cerro', 'Terminal del Cerro', TERM_CERRO_X, TERM_CERRO_Z, TERM_CERRO_Y, 52, () => {
        const tx = TERM_CERRO_X, tz = TERM_CERRO_Z, ty = TERM_CERRO_Y;
        const baseY = ty + 0.14;
        const rotLong = 2.8449; /* Local +X -> UL (-0.9563, -0.2924 WNW), Local +Z -> +NL (+0.2924, -0.9563 NNE) */

        /* 5A. Demarcaciones de dársenas de ascenso sobre el carril del Ala Larga (ANDÉN 1..6 + SOLO BUS) */
        {
          const cv = document.createElement('canvas');
          cv.width = 1024; cv.height = 256;
          const g = cv.getContext('2d');
          g.clearRect(0, 0, 1024, 256);
          /* Línea amarilla continua pegada al cordón del andén (borde superior = -NL) */
          g.fillStyle = 'rgba(242,192,55,0.94)';
          g.fillRect(14, 12, 996, 14);
          /* 6 dársenas numeradas pegadas al andén */
          const labels = ['ANDÉN 1', 'ANDÉN 2', 'ANDÉN 3', 'ANDÉN 4', 'ANDÉN 5', 'ANDÉN 6'];
          const slotW = 960 / labels.length;
          g.strokeStyle = 'rgba(240,244,248,0.88)';
          g.lineWidth = 4;
          for (let i = 0; i < labels.length; i++) {
            const bx = 32 + i * slotW;
            g.strokeRect(bx + 8, 34, slotW - 16, 86);
            g.fillStyle = 'rgba(255,255,255,0.90)';
            g.font = 'bold 24px sans-serif';
            g.textAlign = 'center';
            g.textBaseline = 'middle';
            g.fillText(labels[i], bx + slotW * 0.5, 78);
          }
          /* Línea blanca discontinua separadora del carril de paso */
          g.strokeStyle = 'rgba(235,240,245,0.78)';
          g.lineWidth = 5;
          g.setLineDash([26, 20]);
          g.beginPath();
          g.moveTo(18, 146); g.lineTo(1006, 146);
          g.stroke();
          g.setLineDash([]);
          /* Flechas de circulación SOLO BUS */
          g.fillStyle = 'rgba(242,192,55,0.86)';
          g.font = 'bold 34px sans-serif';
          g.textAlign = 'center';
          g.textBaseline = 'middle';
          for (let ai = 0; ai < 3; ai++) {
            g.fillText('SOLO BUS   \u2192', 175 + ai * 335, 202);
          }
          const tex = markShared(new THREE.CanvasTexture(cv));
          tex.colorSpace = THREE.SRGBColorSpace;
          tex.anisotropy = 4;
          const geo = new THREE.PlaneGeometry(66.0, 9.2);
          geo.rotateX(-Math.PI / 2);
          geo.rotateY(rotLong);
          const mesh = new THREE.Mesh(geo, markShared(new THREE.MeshBasicMaterial({
            map: tex, transparent: true, depthWrite: false,
            polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2
          })));
          mesh.position.set(466.33, baseY + 0.025, -231.76);
          mesh.renderOrder = 2;
          WORLD_ROOT.add(mesh);
        }

        /* 5B. Demarcación de las 8 dársenas diagonales a 60° (espina de pescado) sobre la playa Norte de hormigón */
        {
          const cv = document.createElement('canvas');
          cv.width = 1024; cv.height = 512;
          const g = cv.getContext('2d');
          g.clearRect(0, 0, 1024, 512);
          const lenM = 44.0, widM = 13.5;
          const pxX = 1024 / lenM;
          const pxY = 512 / widM;
          g.fillStyle = 'rgba(242,192,55,0.82)';
          g.fillRect(16, 22, 992, 10);
          g.fillRect(16, 480, 992, 10);
          for (let i = 0; i < 8; i++) {
            const sRel = (12.0 + i * 5.20) - 30.2;
            const cx = (sRel + lenM * 0.5) * pxX;
            const cy = 256;
            g.save();
            g.translate(cx, cy);
            g.rotate(-Math.PI / 3);
            const bw = 10.8 * pxX;
            const bh = 3.15 * pxY;
            g.strokeStyle = 'rgba(248,250,252,0.88)';
            g.lineWidth = 4;
            g.strokeRect(-bw * 0.5, -bh * 0.5, bw, bh);
            g.fillStyle = 'rgba(242,192,55,0.92)';
            g.fillRect(bw * 0.5 - 14, -bh * 0.44, 10, bh * 0.88);
            g.fillStyle = 'rgba(255,255,255,0.82)';
            g.font = 'bold 34px sans-serif';
            g.textAlign = 'center';
            g.textBaseline = 'middle';
            g.fillText('E' + (i + 1), -bw * 0.25, 0);
            g.restore();
          }
          const tex = markShared(new THREE.CanvasTexture(cv));
          tex.colorSpace = THREE.SRGBColorSpace;
          tex.anisotropy = 4;
          const geo = new THREE.PlaneGeometry(lenM, widM);
          geo.rotateX(-Math.PI / 2);
          geo.rotateY(rotLong);
          const mesh = new THREE.Mesh(geo, markShared(new THREE.MeshBasicMaterial({
            map: tex, transparent: true, depthWrite: false,
            polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2
          })));
          mesh.position.set(478.05, baseY + 0.036, -245.12);
          mesh.renderOrder = 2;
          WORLD_ROOT.add(mesh);
        }

        /* 5C. Sendas peatonales (cebras) en Av. Carlos María Ramírez (Egipto y Ala Corta), Ramón Tabárez (Glorieta/BROU) y Turquía */
        const makeZebra = (cx, cz, w, d, rotY = 0) => {
          const cv = document.createElement('canvas');
          cv.width = 256; cv.height = 128;
          const g = cv.getContext('2d');
          g.fillStyle = 'rgba(242,245,248,0.86)';
          for (let sx = 12; sx < 244; sx += 34) g.fillRect(sx, 10, 18, 108);
          const tex = markShared(new THREE.CanvasTexture(cv));
          tex.colorSpace = THREE.SRGBColorSpace;
          const geo = new THREE.PlaneGeometry(w, d);
          geo.rotateX(-Math.PI / 2);
          if (rotY) geo.rotateY(rotY);
          const m = new THREE.Mesh(geo, markShared(new THREE.MeshBasicMaterial({
            map: tex, transparent: true, depthWrite: false,
            polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2
          })));
          m.position.set(cx, baseY + 0.025, cz);
          m.renderOrder = 2;
          WORLD_ROOT.add(m);
        };
        makeZebra(456.0, -168.0, 9.6, 3.6, Math.PI / 2); /* Cruce Egipto / Carlos María Ramírez */
        makeZebra(482.0, -168.0, 9.6, 3.6, Math.PI / 2); /* Cruce peatonal Ala Corta / Ramírez */
        makeZebra(524.0, -168.0, 9.6, 3.6, Math.PI / 2); /* Cruce esquina Ramón Tabárez / Ramírez */
        makeZebra(536.0, -198.0, 9.6, 3.6, 0);           /* Cruce Glorieta Terminal <-> Lote BROU sobre Ramón Tabárez */
        makeZebra(408.0, -228.0, 9.6, 3.6, 0);           /* Cruce sobre Calle Turquía */

        /* 5D. Hitboxes de Terminal del Cerro eliminadas */

        /* 5E. Contenedor 3D del modelo Blender 3.6 calibrado (assets/models/terminal_del_cerro.glb) */
        const tcHolder = new THREE.Group();
        tcHolder.position.set(tx, baseY, tz);
        WORLD_ROOT.add(tcHolder);
        worldRefs.terminalCerro = tcHolder;

        const loadTerminalCerroGlb = (tries = 0) => {
          if (typeof THREE.GLTFLoader === 'undefined') {
            if (tries < 60) setTimeout(() => loadTerminalCerroGlb(tries + 1), 150);
            else console.warn('GLTFLoader no disponible para assets/models/terminal_del_cerro.glb');
            return;
          }
          const loader = new THREE.GLTFLoader();
          loader.load(
            'assets/models/terminal_del_cerro.glb',
            gl => {
              const root = gl.scene;
              root.updateMatrixWorld(true);
              const identityMat = new THREE.Matrix4();
              const opaqueItems = [];
              const glassItems = [];
              const emissiveItems = [];
              const origMats = new Set();

              root.traverse(o => {
                if (!o.isMesh || !o.geometry) return;
                const sm = Array.isArray(o.material) ? o.material[0] : o.material;
                if (Array.isArray(o.material)) {
                  for (let k = 0; k < o.material.length; k++) if (o.material[k]) origMats.add(o.material[k]);
                } else if (sm) {
                  origMats.add(sm);
                }
                const geom = o.geometry.clone();
                if (!o.matrixWorld.equals(identityMat)) geom.applyMatrix4(o.matrixWorld);
                o.geometry.dispose();

                const isGlass = !!(sm && (sm.transparent || (sm.opacity != null && sm.opacity < 0.95) || /glass/i.test(sm.name || '')));
                const hasEmissive = !!(sm && sm.emissive && (sm.emissive.r + sm.emissive.g + sm.emissive.b > 0.05));
                if (hasEmissive) {
                  emissiveItems.push({ geom, color: sm.emissive.clone() });
                } else if (isGlass) {
                  glassItems.push({ geom, color: sm && sm.color ? sm.color.clone() : new THREE.Color(0x9ec8eb) });
                } else {
                  opaqueItems.push({ geom, color: sm && sm.color ? sm.color.clone() : new THREE.Color(0xffffff) });
                }
              });
              for (const om of origMats) om.dispose();

              if (opaqueItems.length) {
                const g = markShared(mergeColoredGeometries(opaqueItems));
                const mat = markShared(new THREE.MeshLambertMaterial({ color: 0xffffff, vertexColors: true, side: THREE.FrontSide }));
                const m = new THREE.Mesh(g, mat);
                m.castShadow = true;
                m.receiveShadow = true;
                tcHolder.add(m);
                attachAsyncLandmarkMesh('landmark_term_cerro', m, true);
              }
              if (glassItems.length) {
                const g = markShared(mergeColoredGeometries(glassItems));
                const mat = markShared(new THREE.MeshLambertMaterial({
                  color: 0xffffff, vertexColors: true, transparent: true, opacity: 0.34, depthWrite: false, side: THREE.DoubleSide
                }));
                const m = new THREE.Mesh(g, mat);
                m.castShadow = false;
                m.receiveShadow = true;
                tcHolder.add(m);
                attachAsyncLandmarkMesh('landmark_term_cerro', m, false);
              }
              if (emissiveItems.length) {
                const g = markShared(mergeColoredGeometries(emissiveItems));
                const mat = markShared(new THREE.MeshBasicMaterial({ color: 0xffffff, vertexColors: true }));
                const m = new THREE.Mesh(g, mat);
                m.castShadow = false;
                m.receiveShadow = false;
                tcHolder.add(m);
                attachAsyncLandmarkMesh('landmark_term_cerro', m, false);
              }
              updateWorldChunks(GameState.P.x, GameState.P.z, !!GameState.O.perf, true);
              GraphicsController.markDirty();
              invalidatePerfCull();
            },
            undefined,
            err => console.warn('Error cargando assets/models/terminal_del_cerro.glb:', err)
          );
        };
        loadTerminalCerroGlb();

        /* 5F. Cartelería STM prolija en glorieta Este (hacia Ramón Tabárez), cenefas principales y módulos traseros */
        const makeStmSign = (title, subtitle, wM, hM, showBusIcon = true) => {
          const scv = document.createElement('canvas');
          scv.width = 1024; scv.height = 144;
          const sg = scv.getContext('2d');
          sg.fillStyle = '#0952a5';
          sg.fillRect(0, 0, 1024, 144);
          sg.fillStyle = '#1b8ce8';
          sg.fillRect(0, 120, 1024, 24);
          if (showBusIcon) {
            sg.fillStyle = '#ffffff';
            sg.fillRect(34, 24, 72, 74);
            sg.fillStyle = '#0952a5';
            sg.fillRect(42, 32, 56, 30);
            sg.fillStyle = '#f2c037';
            sg.fillRect(42, 74, 14, 12);
            sg.fillRect(84, 74, 14, 12);
          }
          sg.fillStyle = '#ffffff';
          sg.font = subtitle ? 'bold 52px Impact, "Arial Black", sans-serif' : 'bold 58px Impact, "Arial Black", sans-serif';
          sg.textAlign = 'center';
          sg.textBaseline = 'middle';
          const textX = showBusIcon ? 556 : 512;
          sg.fillText(title, textX, subtitle ? 50 : 62);
          if (subtitle) {
            sg.fillStyle = '#e0f2ff';
            sg.font = 'bold 24px sans-serif';
            sg.fillText(subtitle, textX, 98);
          }
          const sTex = markShared(new THREE.CanvasTexture(scv));
          sTex.colorSpace = THREE.SRGBColorSpace;
          return new THREE.Mesh(
            new THREE.PlaneGeometry(wM, hM),
            markShared(new THREE.MeshBasicMaterial({ map: sTex }))
          );
        };
        const placeSign = (title, sub, x, y, z, ry, w, h, icon = true) => {
          const m = makeStmSign(title, sub, w, h, icon);
          m.position.set(x, y, z);
          m.rotation.y = ry;
          WORLD_ROOT.add(m);
        };
        placeSign('TERMINAL DEL CERRO', 'ACCESO RAMÓN TABÁREZ · STM', 510.22, 5.90, -211.20, 1.5708, 4.4, 0.54, true);
        placeSign('TERMINAL DEL CERRO', 'ANDENES 1 - 6 · CUTCSA · COETC · UCOT', 468.43, 8.20, -228.36, 2.8449, 14.8, 0.72, true);
        placeSign('TERMINAL DEL CERRO', 'STM MONTEVIDEO · AV. CARLOS MARÍA RAMÍREZ', 491.17, 8.20, -189.50, 1.0123, 11.4, 0.72, true);
        placeSign('CONTROL STM · RECARGA', '', 477.86, 5.74, -207.93, 2.8449, 8.2, 0.42, false);
        placeSign('BAÑOS · SERVICIOS STM', '', 463.52, 5.94, -212.31, 2.8449, 9.4, 0.42, false);

        /* 5G. Mural barrial pintado sobre el muro largo detrás del patio abierto SO */
        {
          const mcv = document.createElement('canvas');
          mcv.width = 1024; mcv.height = 192;
          const mg = mcv.getContext('2d');
          mg.fillStyle = '#ece9e1';
          mg.fillRect(0, 0, 1024, 192);
          mg.fillStyle = '#146bc7';
          mg.fillRect(0, 134, 1024, 58);
          mg.fillStyle = '#2da0e8';
          mg.fillRect(0, 114, 1024, 24);
          mg.fillStyle = '#3f8f46';
          mg.beginPath();
          mg.moveTo(40, 134); mg.quadraticCurveTo(220, 32, 410, 134);
          mg.lineTo(540, 134); mg.quadraticCurveTo(730, 52, 960, 134);
          mg.closePath();
          mg.fill();
          mg.fillStyle = '#f2c037';
          mg.beginPath(); mg.arc(510, 58, 34, 0, Math.PI * 2); mg.fill();
          const cols = ['#d94e34', '#f2b705', '#1b8a5a', '#1565c0', '#8e3b8a', '#e67e22'];
          for (let k = 0; k < 14; k++) {
            mg.fillStyle = cols[k % cols.length];
            mg.globalAlpha = 0.78;
            mg.fillRect(26 + k * 70, 146 + ((k & 1) ? 8 : 0), 54, 24);
          }
          mg.globalAlpha = 1.0;
          mg.fillStyle = '#ffffff';
          mg.strokeStyle = '#0d3c73';
          mg.lineWidth = 6;
          mg.font = '900 44px Impact, "Arial Black", sans-serif';
          mg.textAlign = 'center';
          mg.textBaseline = 'middle';
          mg.strokeText('VILLA DEL CERRO · MONTEVIDEO', 512, 98);
          mg.fillText('VILLA DEL CERRO · MONTEVIDEO', 512, 98);
          const mTex = markShared(new THREE.CanvasTexture(mcv));
          mTex.colorSpace = THREE.SRGBColorSpace;
          const muralMesh = new THREE.Mesh(
            new THREE.PlaneGeometry(28.49, 2.45),
            markShared(new THREE.MeshLambertMaterial({ map: mTex }))
          );
          muralMesh.position.set(467.72, baseY + 1.42, -193.85);
          muralMesh.rotation.y = 1.9960;
          WORLD_ROOT.add(muralMesh);
        }

        /* 5H. Arboleda densa alta SO (sobre Av. Carlos María Ramírez y Turquía) + arbolitos del corredor + palmeras en isleta NO */
        const tcBigTree = (ax, az, kind, sc = 1.0) => {
          const gy = ty + 0.14;
          if (kind === 'ombu') {
            placeTree(wRand() < 0.52 ? 'ombu_centenario' : 'arbol_viejo_enorme', ax, az, { forcedY: gy, scale: sc * 0.88 });
          } else if (kind === 'eucalyptus') {
            placeTree('eucalipto_alto', ax, az, { forcedY: gy, scale: sc * 0.88 });
          } else if (kind === 'palm') {
            placeTree('palmera_costera', ax, az, { forcedY: gy + 0.12, scale: sc * 0.90 });
          } else {
            placeTree(wRand() < 0.65 ? 'arbol_chico_joven' : 'arbol_barrio_a', ax, az, { forcedY: gy + 0.08, scale: sc });
          }
        };
        /* Gran arboleda densa SO entre Turquía, Av. Carlos María Ramírez, muro mural y galería azul */
        for (const [ax, az, sp, sc] of [
          [427, -182, 'eucalyptus', 1.12], [427, -192, 'ombu', 1.18], [428, -202, 'eucalyptus', 1.08], [428, -212, 'ombu', 1.05],
          [437, -181, 'ombu', 1.20], [437, -191, 'ombu', 1.16], [438, -200, 'eucalyptus', 1.12], [439, -209, 'ombu', 1.10],
          [447, -182, 'eucalyptus', 1.15], [447, -191, 'ombu', 1.20], [448, -201, 'ombu', 1.12], [450, -208, 'eucalyptus', 1.05],
          [458, -182, 'ombu', 1.15], [458, -191, 'ombu', 1.12], [457, -199, 'eucalyptus', 1.06],
          [468, -181, 'eucalyptus', 1.02], [467, -190, 'ombu', 1.08]
        ]) tcBigTree(ax, az, sp, sc);
        /* Arbolitos ordenados en el pasillo trasero y patio abierto */
        for (const [ax, az, sc] of [
          [485.74, -208.05, 0.72], [471.88, -212.29, 0.72], [456.58, -216.97, 0.72],
          [441.28, -221.64, 0.72], [428.84, -225.45, 0.72],
          [479.5, -190.5, 0.85], [476.5, -199.5, 0.90], [484.5, -205.0, 0.78]
        ]) tcBigTree(ax, az, 'small', sc);
        /* Palmeras y arbolito en la isleta verde NO */
        tcBigTree(444.12, -251.65, 'palm', 0.88);
        tcBigTree(440.82, -255.45, 'palm', 0.92);
        tcBigTree(444.52, -256.45, 'small', 0.75);

        /* 5I. Iluminación cálida nocturna bajo la cubierta azul y glorieta Este (pool compartido de landmarks) */
        for (const [lx, lz, lyOff, dist, inten] of [
          [491.24, -215.78, 4.4, 30, 1.25],
          [472.12, -221.63, 4.4, 30, 1.25],
          [452.99, -227.47, 4.4, 30, 1.25],
          [433.87, -233.32, 4.4, 30, 1.25],
          [490.11, -195.46, 4.4, 28, 1.20],
          [506.40, -211.20, 3.0, 22, 1.15]
        ]) {
          addLandmarkPointSource(lx, baseY + lyOff, lz, 0xfff1d2, inten, dist, 1.5, 120);
        }

        /* Faroles urbanos en las isletas verdes y borde Norte de la playa de ómnibus */
        for (const [fx, fz] of [
          [508.5, -230.0], [442.5, -254.0],
          [495.0, -264.0], [460.0, -276.0], [428.0, -270.0], [520.0, -196.0]
        ]) {
          pl.push({ x: fx, y: baseY + 0.14, z: fz, sx: 0.22, sy: 6.2, sz: 0.22, c: 0x37474f });
          lp.push({ x: fx, y: baseY + 6.55, z: fz, sx: 0.46, sy: 0.46, sz: 0.46, c: 0xfff3c0 });
        }

        LM.push({ n: 'Terminal del Cerro', x: tx + 10, z: tz + 6 });
      }, { fixedY: TERM_CERRO_Y, height: 12 });
    }

    /* Estacionamiento Masivo Vice City (4 plantas Art Decó + rampas zig-zag + salto stunt) */
    buildMovableLandmark(
      VICE_PARKING_CONFIG.id,
      'Estacionamiento Vice City',
      VICE_PARKING_CONFIG.x,
      VICE_PARKING_CONFIG.z,
      VICE_PARKING_Y,
      36,
      () => buildViceParking({
        baseY: VICE_PARKING_Y,
        B,
        attachAsyncLandmarkMesh,
        WORLD_ROOT,
        GraphicsController,
        updateWorldChunks,
        LM,
        sp
      }),
      { fixedY: VICE_PARKING_Y, height: 19 }
    );
  }

  /* ===== 5. DISTRIBUCIÓN ORGÁNICA DE CASAS Y KIOSCOS SIGUIENDO LAS RUTAS CURVAS ===== */
  _activeRng = _rngCasabo;
  const placedLots = [];
  const spawnX0 = O + 4 * P_ + 6;
  const spawnZ0 = O + 3 * P_ + 10;
  const canPlaceLot = (x, z, hw, hd) => {
    if (x < -180 || x > 192 || Math.abs(z) > 180) return false;
    /* No invadir la zona de spawn del jugador */
    if (Math.abs(x - spawnX0) < hw + 5.5 && Math.abs(z - spawnZ0) < hd + 5.5) return false;
    /* No invadir la cima ni el parque perimetral de la Fortaleza */
    if (Math.hypot(x - FORT_X, z - FORT_Z) < 76) return false;
    /* No superponerse con ningún complejo / plaza / rotonda */
    for (let i = 0; i < _terrainPads.length; i++) {
      const p = _terrainPads[i];
      if (p.baseRef) {
        if (signedDistToBase2D(x, z, p.baseRef) < Math.max(hw, hd) + 2.5) return false;
        continue;
      }
      if (Math.abs(x - p.x) < p.rx + hw + 2.5 && Math.abs(z - p.z) < p.rz + hd + 2.5) return false;
    }
    /* No invadir el camino de pedregullo de acceso a Los Diablos Custom */
    if (isNearDealershipGravel(x, z, Math.max(hw, hd) + 1.5)) return false;
    /* No invadir la calzada ni las veredas 3D de ninguna calle curva */
    const rq = queryRoad(x, z);
    const roadClear = rq.hasSidewalk ? 2.7 : 1.8;
    if (rq.dist < rq.halfW + Math.max(hw, hd) + roadClear) return false;
    /* Evitar pendientes excesivas en barrancos del Cerro */
    const h0 = getTerrainHeight(x, z);
    const sx = Math.abs(getTerrainHeight(x + 4, z) - h0) / 4;
    const sz = Math.abs(getTerrainHeight(x, z + 4) - h0) / 4;
    if (Math.hypot(sx, sz) > 0.36) return false;
    /* No superponerse con otra casa o kiosco */
    for (let i = 0; i < placedLots.length; i++) {
      const o = placedLots[i];
      if (Math.abs(x - o.x) < hw + o.hw + 2.4 && Math.abs(z - o.z) < hd + o.hd + 2.4) return false;
    }
    return true;
  };

  /* Helper para orientar la fachada (+Z local) hacia la calle más cercana (acelerado con grilla espacial) */
  const nearestRoadFacing = (x, z) => {
    let bestD2 = Infinity;
    let bestPx = x;
    let bestPz = z + 1;
    const testList = (list) => {
      for (let i = 0; i < list.length; i++) {
        const s = list[i];
        const dx = s.dx;
        const dz = s.dz;
        let t = s.lenSq > 1e-6 ? ((x - s.x0) * dx + (z - s.z0) * dz) / s.lenSq : 0;
        if (t < 0) t = 0; else if (t > 1) t = 1;
        const px = s.x0 + t * dx;
        const pz = s.z0 + t * dz;
        const d2 = (x - px) * (x - px) + (z - pz) * (z - pz);
        if (d2 < bestD2) {
          bestD2 = d2;
          bestPx = px;
          bestPz = pz;
        }
      }
    };
    if (_rgCells) {
      const cx0 = Math.floor(x * ROAD_GRID_INV) - _rgMinX;
      const cz0 = Math.floor(z * ROAD_GRID_INV) - _rgMinZ;
      let foundRing = -1;
      for (let rad = 0; rad <= 4; rad++) {
        const minCX = Math.max(0, cx0 - rad);
        const maxCX = Math.min(_rgCols - 1, cx0 + rad);
        const minCZ = Math.max(0, cz0 - rad);
        const maxCZ = Math.min(_rgRows - 1, cz0 + rad);
        for (let cz = minCZ; cz <= maxCZ; cz++) {
          const rowOff = cz * _rgCols;
          for (let cx = minCX; cx <= maxCX; cx++) {
            if (rad > 0 && cx > cx0 - rad && cx < cx0 + rad && cz > cz0 - rad && cz < cz0 + rad) continue;
            const bucket = _rgCells[rowOff + cx];
            if (bucket) testList(bucket);
          }
        }
        if (bestD2 < Infinity && foundRing < 0) foundRing = rad;
        /* Un anillo adicional tras encontrar el primero garantiza que ningún segmento vecino quede más cerca */
        if (foundRing >= 0 && rad >= foundRing + 1) break;
      }
    }
    if (bestD2 === Infinity) {
      testList(_roadSegments);
    }
    const vx = bestPx - x;
    const vz = bestPz - z;
    if (Math.abs(vx) > Math.abs(vz)) return { ax: 1, sg: vx >= 0 ? 1 : -1 };
    return { ax: 0, sg: vz >= 0 ? 1 : -1 };
  };

  /* Garantizar al menos 1 casa_04 y 1 casa_08 accesibles y deterministas cerca del spawn (6, -38) */
  const showcaseHouses = {};
  const placeShowcaseNearSpawn = (modelId, minDist, maxDist) => {
    const def = HOUSE_BY_ID[modelId];
    const candidates = [];
    for (let dx = -maxDist; dx <= maxDist; dx += 4) {
      for (let dz = -maxDist; dz <= maxDist; dz += 4) {
        const dist = Math.hypot(dx, dz);
        if (dist < minDist || dist > maxDist) continue;
        candidates.push({ x: spawnX0 + dx, z: spawnZ0 + dz, dist });
      }
    }
    candidates.sort((a, b) => a.dist - b.dist);
    for (let i = 0; i < candidates.length; i++) {
      const c = candidates[i];
      const rq = queryRoad(c.x, c.z);
      if (rq.dist > 28) continue;
      const { ax, sg } = nearestRoadFacing(c.x, c.z);
      const hw = (ax ? def.depth : def.width) * 0.5;
      const hd = (ax ? def.width : def.depth) * 0.5;
      if (!canPlaceLot(c.x, c.z, hw, hd)) continue;
      const rotY = houseRotY(ax, sg);
      const lzTrig = Math.max(def.doorLocal.z, def.colliderHalfD) + 1.1;
      const trigX = c.x + def.doorLocal.x * Math.cos(rotY) + lzTrig * Math.sin(rotY);
      const trigZ = c.z - def.doorLocal.x * Math.sin(rotY) + lzTrig * Math.cos(rotY);
      let doorBlocked = false;
      for (let p = 0; p < _terrainPads.length; p++) {
        const pad = _terrainPads[p];
        if (Math.abs(trigX - pad.x) < pad.rx + 1.0 && Math.abs(trigZ - pad.z) < pad.rz + 1.0) {
          doorBlocked = true;
          break;
        }
      }
      if (doorBlocked) continue;
      placedLots.push({ x: c.x, z: c.z, hw, hd });
      placeHouse(modelId, c.x, c.z, ax, sg, def.palette[0]);
      showcaseHouses[modelId] = { x: c.x, z: c.z, doorX: +trigX.toFixed(2), doorZ: +trigZ.toFixed(2), ax, sg };
      return;
    }
  };
  placeShowcaseNearSpawn('casa_04', 14, 95);
  placeShowcaseNearSpawn('casa_08', 18, 120);

  const casaboModelBag = [
    'casa_01', 'casa_01', 'casa_02', 'casa_02', 'casa_03', 'casa_03',
    'casa_04', 'casa_04', 'casa_05', 'casa_05', 'casa_06', 'casa_06',
    'casa_07', 'casa_08'
  ];
  const fallbackSmallIds = ['casa_04', 'casa_03', 'casa_02', 'casa_01'];

  const pickFittingHouse = (hx, hz, ax) => {
    const firstId = wPick(casaboModelBag);
    const tryOrder = [firstId];
    for (let i = 0; i < fallbackSmallIds.length; i++) {
      if (fallbackSmallIds[i] !== firstId) tryOrder.push(fallbackSmallIds[i]);
    }
    for (let i = 0; i < tryOrder.length; i++) {
      const id = tryOrder[i];
      const def = HOUSE_BY_ID[id];
      const hw = (ax ? def.depth : def.width) * 0.5;
      const hd = (ax ? def.width : def.depth) * 0.5;
      if (canPlaceLot(hx, hz, hw, hd)) return { id, hw, hd };
    }
    return null;
  };

  let kioskCount = 0;
  /* Primera pasada: hileras de casas y kioscos bordeando las calles curvas */
  for (const rt of sampledRoutes) {
    if (rt.name === 'rotonda' || rt.name.startsWith('vc_') || rt.name.startsWith('tc_') || rt.name.startsWith('empalme_villa')) continue;
    const pts = rt.samples;
    const roadHW = rt.width * 0.5;
    let acc = 0;
    let nextTry = 10;
    for (let i = 1; i < pts.length; i++) {
      const prev = pts[i - 1], cur = pts[i];
      const dx = cur.x - prev.x, dz = cur.z - prev.z;
      const segL = Math.hypot(dx, dz) || 1;
      acc += segL;
      if (acc < nextTry) continue;
      nextTry = acc + 14.5;

      const nx = -dz / segL;
      const nz = dx / segL;
      for (const side of [-1, 1]) {
        const facingX = Math.abs(nx) > Math.abs(nz);
        const ax = facingX ? 1 : 0;
        const sg = facingX ? (nx * side > 0 ? -1 : 1) : (nz * side > 0 ? -1 : 1);

        if (kioskCount < 9 && wRand() < 0.09) {
          const kx = cur.x + nx * side * (roadHW + 7.4);
          const kz = cur.z + nz * side * (roadHW + 7.4);
          if (canPlaceLot(kx, kz, 4.5, 4.5) && canPlaceLot(kx + 2.5, kz, 4.5, 4.5)) {
            placedLots.push({ x: kx, z: kz, hw: 4.5, hd: 4.5 });
            kiosk(kx, kz);
            kioskCount++;
            continue;
          }
        }

        const firstId = wPick(casaboModelBag);
        const tryOrder = [firstId];
        for (let t = 0; t < fallbackSmallIds.length; t++) {
          if (fallbackSmallIds[t] !== firstId) tryOrder.push(fallbackSmallIds[t]);
        }
        for (let t = 0; t < tryOrder.length; t++) {
          const id = tryOrder[t];
          const def = HOUSE_BY_ID[id];
          const hw = (ax ? def.depth : def.width) * 0.5;
          const hd = (ax ? def.width : def.depth) * 0.5;
          const off = roadHW + Math.max(hw, hd) + (rt.hasSidewalk ? 2.9 : 2.3) + wRnd(0, 1.4);
          const hx = cur.x + nx * side * off;
          const hz = cur.z + nz * side * off;
          if (!canPlaceLot(hx, hz, hw, hd)) continue;
          placedLots.push({ x: hx, z: hz, hw, hd });
          if (wRand() < 0.13) {
            tree(hx, hz);
          } else if (shouldKeepHouse(_densitySlot++)) {
            placeHouse(id, hx, hz, ax, sg);
          } else {
            _houseSeq++;
          }
          break;
        }
      }
    }
  }

  /* Segunda pasada: terrazas barriales interiores en lomas y entre avenidas */
  for (let gx = -162; gx <= 156; gx += 18) {
    for (let gz = -162; gz <= 156; gz += 18) {
      const hx = gx + wRnd(-4.5, 4.5);
      const hz = gz + wRnd(-4.5, 4.5);
      const rq = queryRoad(hx, hz);
      if (rq.dist > 44) continue; /* Mantener zonas naturales abiertas en laderas alejadas */
      const { ax, sg } = nearestRoadFacing(hx, hz);
      const fit = pickFittingHouse(hx, hz, ax);
      if (!fit) continue;
      placedLots.push({ x: hx, z: hz, hw: fit.hw, hd: fit.hd });
      if (wRand() < 0.24) {
        tree(hx, hz, null, 'quinta');
      } else if (shouldKeepHouse(_densitySlot++)) {
        placeHouse(fit.id, hx, hz, ax, sg);
      } else {
        _houseSeq++;
      }
    }
  }

  /* Estadísticas de casas colocadas (útil para verificación) */
  const houseCounts = {};
  let houseTotal = 0;
  for (const def of HOUSE_DEFS) {
    const cnt = housePlacements[def.id].length;
    houseCounts[def.id] = cnt;
    houseTotal += cnt;
  }
  world.houseStats = { counts: houseCounts, total: houseTotal, showcase: showcaseHouses };

  /* Arboleda natural y peñascos rocosos en las laderas del Cerro (como en las fotos de referencia) */
  _activeRng = _rngNature;
  const rocks = [];
  for (let i = 0; i < 95; i++) {
    const ang = wRnd(0, Math.PI * 2);
    const dist = wRnd(FORT_R + 2.5, 54.5);
    const rx = FORT_X + Math.cos(ang) * dist;
    const rz = FORT_Z + Math.sin(ang) * dist;
    /* Dejar libre la escalinata Este y la rampa vehicular Norte */
    if (rx > FORT_X + 28 && Math.abs(rz - FORT_STAIR_Z) < 5.5) continue;
    if (Math.abs(rx - FORT_X) < 7.5 && rz < FORT_Z - FORT_R + 2) continue;
    const rq = queryRoad(rx, rz);
    if (rq.dist < rq.halfW + 1.8) continue;
    const ry = getTerrainHeight(rx, rz);
    rocks.push({
      x: rx, y: ry + 0.15, z: rz,
      sx: wRnd(1.1, 2.9), sy: wRnd(0.65, 1.55), sz: wRnd(1.1, 2.7),
      ry: wRnd(0, Math.PI), c: wPick([0x6e685c, 0x5c574d, 0x7a7467, 0x4f4b42, 0x666356])
    });
  }
  for (let i = 0; i < 110; i++) {
    const tx = wRnd(-182, 182);
    const tz = wRnd(-182, 182);
    if (Math.hypot(tx - FORT_X, tz - FORT_Z) < 70) continue;
    const rq = queryRoad(tx, tz);
    if (rq.dist < rq.halfW + 3.2) continue;
    let blocked = false;
    for (let j = 0; j < _terrainPads.length; j++) {
      const p = _terrainPads[j];
      if (p.baseRef ? (signedDistToBase2D(tx, tz, p.baseRef) < 2.0) : (Math.abs(tx - p.x) < p.rx + 2 && Math.abs(tz - p.z) < p.rz + 2)) { blocked = true; break; }
    }
    if (!blocked && isNearDealershipGravel(tx, tz, 2.2)) blocked = true;
    if (blocked) continue;
    for (let j = 0; j < placedLots.length; j++) {
      const o = placedLots[j];
      if (Math.abs(tx - o.x) < o.hw + 2.2 && Math.abs(tz - o.z) < o.hd + 2.2) { blocked = true; break; }
    }
    if (blocked) continue;
    const ty = getTerrainHeight(tx, tz);
    if (ty > 11.5 && wRand() < 0.45) {
      /* Peñasco rocoso en las faldas altas del Cerro */
      rocks.push({
        x: tx, y: ty + 0.4, z: tz,
        sx: wRnd(1.8, 3.8), sy: wRnd(1.1, 2.3), sz: wRnd(1.8, 3.6),
        ry: wRnd(0, Math.PI), c: wPick([0x7a7468, 0x696359, 0x878175])
      });
    } else {
      tree(tx, tz, ty, 'cerro');
    }
  }

  /* Leve enriquecimiento natural en laderas abiertas del Cerro (arbolitos jóvenes y matorrales bajos sin bloquear calles/casas) */
  for (let i = 0; i < 65; i++) {
    const tx = wRnd(-182, 182);
    const tz = wRnd(-182, 182);
    if (Math.hypot(tx - FORT_X, tz - FORT_Z) < 62) continue;
    const rq = queryRoad(tx, tz);
    if (rq.dist < rq.halfW + 3.6) continue;
    let blocked = false;
    for (let j = 0; j < _terrainPads.length; j++) {
      const p = _terrainPads[j];
      if (p.baseRef ? (signedDistToBase2D(tx, tz, p.baseRef) < 2.2) : (Math.abs(tx - p.x) < p.rx + 2.2 && Math.abs(tz - p.z) < p.rz + 2.2)) { blocked = true; break; }
    }
    if (!blocked && isNearDealershipGravel(tx, tz, 2.4)) blocked = true;
    if (blocked) continue;
    for (let j = 0; j < placedLots.length; j++) {
      const o = placedLots[j];
      if (Math.abs(tx - o.x) < o.hw + 2.4 && Math.abs(tz - o.z) < o.hd + 2.4) { blocked = true; break; }
    }
    if (blocked) continue;
    const ty = getTerrainHeight(tx, tz);
    if (ty < WATER_Y + 1.2) continue;
    tree(tx, tz, ty, 'cerro_scrub');
  }
  for (let i = 0; i < 24; i++) {
    const tx = wRnd(-135, 196);
    const tz = wRnd(190, 468);
    const rq = queryRoad(tx, tz);
    if (rq.dist < rq.halfW + 4.2) continue;
    if (world._isOnVazFeature && world._isOnVazFeature(tx, tz, 2.8)) continue;
    const ty = getTerrainHeight(tx, tz);
    if (ty < WATER_Y + 1.8) continue;
    tree(tx, tz, ty, 'cerro_scrub');
  }

  /* Rocas y piedras costeras en todo el borde del mapa (más abajo de las calles, junto al agua) */
  {
    const coastRockCols = [0x6e685c, 0x5c574d, 0x7a7467, 0x4f4b42, 0x666356, 0x847d70, 0x565249];
    /* Afloramientos rocosos naturales en la ladera Sur expandida del Cerro (z = 315..480) */
    for (let i = 0; i < 42; i++) {
      const rx = wRnd(68, 200);
      const rz = wRnd(314, 480);
      const rq = queryRoad(rx, rz);
      if (rq.dist < rq.halfW + 3.5) continue;
      if (world._isOnVazFeature && world._isOnVazFeature(rx, rz, 2.8)) continue;
      const ry = getTerrainHeight(rx, rz);
      if (ry < 8.5) continue;
      rocks.push({
        x: rx, y: ry + 0.2, z: rz,
        sx: wRnd(1.5, 3.4), sy: wRnd(0.8, 1.9), sz: wRnd(1.5, 3.2),
        ry: wRnd(0, Math.PI), c: wPick(coastRockCols)
      });
    }
    for (let gx = -260; gx <= 616; gx += 11) {
      for (let gz = -310; gz <= 676; gz += 11) {
        const rx = gx + wRnd(-4.2, 4.2);
        const rz = gz + wRnd(-4.2, 4.2);
        /* Preservar el frente de arena limpia de la Playa del Cerro y su extensión curva hacia el oeste */
        if (rx > -95 && rx < 462 && offroadPeninsulaSignedDist(rx, rz) > 14 && rz > ramblaCurveZ(Math.max(-95, Math.min(216, rx))) + 13.0) continue;
        const cd = islandCoastDist(rx, rz);
        if (cd < 2.2 || cd > 22.0) continue;
        const rq = queryRoad(rx, rz);
        if (rq.dist < rq.halfW + 3.2) continue;
        const ry = getTerrainHeight(rx, rz);
        if (ry < WATER_Y - 0.65) continue;

        /* Peñasco principal en el borde costero */
        const isShore = cd > 13.5;
        const big = wRand() < (isShore ? 0.52 : 0.38);
        const sx = big ? wRnd(2.2, 4.8) : wRnd(1.1, 2.6);
        const sy = big ? wRnd(1.1, 2.5) : wRnd(0.55, 1.45);
        const sz = big ? wRnd(2.0, 4.5) : wRnd(1.0, 2.5);
        rocks.push({
          x: rx, y: ry + sy * 0.22 - 0.25, z: rz,
          sx, sy, sz,
          ry: wRnd(0, Math.PI),
          c: isShore ? wPick([0x4f4b42, 0x5c574d, 0x47453f]) : wPick(coastRockCols)
        });
        /* Piedras satélite alrededor para formar afloramientos rocosos naturales */
        if (wRand() < 0.65) {
          const ox = rx + wRnd(-2.6, 2.6);
          const oz = rz + wRnd(-2.6, 2.6);
          const oy = getTerrainHeight(ox, oz);
          if (oy > WATER_Y - 0.55) {
            rocks.push({
              x: ox, y: oy + 0.08, z: oz,
              sx: wRnd(0.7, 1.7), sy: wRnd(0.38, 0.95), sz: wRnd(0.7, 1.6),
              ry: wRnd(0, Math.PI),
              c: wPick(coastRockCols)
            });
          }
        }
      }
    }
  }

  /* Faroles de plazas, parques, Rambla y terminales integrados al sistema funcional de alumbrado de Montevideo */
  buildPlazaAndLandmarkPoles(pl, lp, _objModMap, _objDelSet);

  const _editableRockRecords = [];
  for (let i = 0; i < rocks.length; i++) {
    const id = 'rock_' + i;
    const rItem = rocks[i];
    const isDel = _objDelSet.has(id);
    const mod = _objModMap[id];
    const origX = rItem.x, origZ = rItem.z, origRotY = rItem.ry || 0;
    const origSx = rItem.sx, origSy = rItem.sy, origSz = rItem.sz;
    const fx = (mod && Number.isFinite(+mod.x)) ? +mod.x : origX;
    const fz = (mod && Number.isFinite(+mod.z)) ? +mod.z : origZ;
    const fdy = (mod && Number.isFinite(+mod.dy)) ? +mod.dy : 0;
    const frot = (mod && Number.isFinite(+mod.rotY)) ? +mod.rotY : origRotY;
    const fsc = (mod && Number.isFinite(+mod.scale)) ? +mod.scale : 1;
    if (mod || isDel) {
      const py = (mod ? getTerrainHeight(fx, fz) + 0.15 : rItem.y) + fdy;
      rItem.x = fx; rItem.z = fz; rItem.y = py; rItem.ry = frot;
      rItem.sx = isDel ? 0 : origSx * fsc;
      rItem.sy = isDel ? 0 : origSy * fsc;
      rItem.sz = isDel ? 0 : origSz * fsc;
    }
    _editableRockRecords.push({
      id, kind: 'rock', subType: 'rock', label: 'Roca',
      origX, origZ, origDy: 0, origRotY, origScale: 1,
      x: fx, z: fz, dy: fdy, rotY: frot, scale: fsc,
      radius: Math.max(origSx, origSz) * 0.8, halfW: origSx * 0.7, halfD: origSz * 0.7, height: origSy * 1.4,
      deleted: isDel, isCustom: false, isModified: !!mod,
      rItem, origSx, origSy, origSz
    });
  }

  /* Instanciar casas custom agregadas desde el visor antes de loadHouseModels() para cero draw calls extra */
  const _nonHouseAdded = [];
  for (let i = 0; i < _objAddedList.length; i++) {
    const spObj = _objAddedList[i];
    if (!spObj || !spObj.id) continue;
    if (spObj.kind === 'house') {
      placeHouse(spObj.modelId || 'casa_01', +spObj.x || 0, +spObj.z || 0, 0, 1, spObj.colorHex || null, {
        id: spObj.id,
        dy: +spObj.dy || 0,
        rotY: +spObj.rotY || 0,
        scale: +spObj.scale || 1,
        colorHex: spObj.colorHex || null
      });
    } else if (spObj.kind === 'tree') {
      placeTree(spObj.modelId || 'arbol_barrio_a', +spObj.x || 0, +spObj.z || 0, {
        id: spObj.id,
        dy: +spObj.dy || 0,
        rotY: +spObj.rotY || 0,
        scale: +spObj.scale || 1,
        colorHex: spObj.colorHex || null,
        isCustom: true
      });
    } else if (spObj.kind !== 'vehicle') {
      _nonHouseAdded.push(spObj);
    }
  }

  /* InstancedMeshes de ciudad */
  const wallTexMat = markShared(new THREE.MeshLambertMaterial({ map: wl }));
  const barkMat = markShared(new THREE.MeshLambertMaterial({ map: bark }));
  const foliageMat = markShared(new THREE.MeshLambertMaterial({ map: foliage }));
  const rockFlatMat = markShared(new THREE.MeshLambertMaterial({ flatShading: true }));
  inst(UNIT_BOX_GROUND, sl, wallTexMat, false);
  inst(UNIT_BOX_GROUND, hb.filter(h => !h.isGlb), wallTexMat);
  inst(UNIT_BOX_GROUND, doorMats, null, false);
  inst(UNIT_CONE, hr);
  inst(UNIT_BOX_GROUND, wn, winMat, false);
  inst(UNIT_BOX_GROUND, dw, null, false);
  worldRefs.clutterMesh = inst(UNIT_BOX_GROUND, ex, null, false, true);
  inst(UNIT_CYL_6, tr, barkMat);
  inst(UNIT_SPH, cr.filter(c => !c.isGlb), foliageMat, false);
  inst(UNIT_SPH, rocks, rockFlatMat, false);

  /* Registrar rocas instanciadas con applyTransform a 60 FPS (los árboles GLB se registran en placeTree) */
  for (let i = 0; i < _editableRockRecords.length; i++) {
    const rec = _editableRockRecords[i];
    rec.applyTransform = (nx, nz, ndy, nrot, nscale, ndel) => {
      rec.x = nx; rec.z = nz; rec.dy = ndy || 0; rec.rotY = nrot || 0; rec.scale = nscale || 1; rec.deleted = !!ndel;
      const gy = getTerrainHeight(nx, nz) + 0.15 + rec.dy;
      const sc = rec.deleted ? 0 : rec.scale;
      const dm = SCRATCH.dummy;
      if (rec.rItem && rec.rItem._instRef) {
        const ref = rec.rItem._instRef;
        dm.position.set(nx, gy, nz);
        dm.rotation.set(0, rec.rotY, 0);
        dm.scale.set(rec.origSx * sc, rec.origSy * sc, rec.origSz * sc);
        dm.updateMatrix();
        ref.mesh.setMatrixAt(ref.index, dm.matrix);
        ref.mesh.instanceMatrix.needsUpdate = true;
        expandChunkBounds(ref.chunkKey, nx, gy, nz, 8);
      }
    };
    registerEditableObject(rec);
  }

  /* Fábrica viva para crear objetos custom (tanto al cargar overrides como en tiempo real en el Visor) */
  const _pendingCustomHouses = [];
  const hydrateCustomHouseMesh = (holder, modelId, colorHex) => {
    const parts = worldRefs.houseTemplates[modelId];
    if (!parts || !parts.length) return false;
    while (holder.children.length) {
      const ch = holder.children[0];
      holder.remove(ch);
    }
    const def = HOUSE_BY_ID[modelId] || HOUSE_DEFS[0];
    /* Base / cimiento local */
    const fnd = new THREE.Mesh(UNIT_BOX_GROUND, wallTexMat);
    fnd.position.set(0, -8.52, 0);
    fnd.scale.set(def.width + 0.4, 8.7, def.depth + 0.4);
    fnd.receiveShadow = true;
    holder.add(fnd);
    for (let pi = 0; pi < parts.length; pi++) {
      const part = parts[pi];
      const mat = part.isTint
        ? new THREE.MeshLambertMaterial({ color: new THREE.Color(colorHex || def.palette[0]) })
        : part.mat;
      const m = new THREE.Mesh(part.geom, mat);
      m.position.y = 0.2;
      m.castShadow = part.cast;
      m.receiveShadow = part.receive;
      m.userData.editableId = holder.userData.editableId;
      holder.add(m);
    }
    return true;
  };

  const hydrateCustomTreeMesh = (holder, modelId, colorHex) => {
    const tpl = worldRefs.treeTemplates[modelId];
    if (!tpl || !tpl.parts || !tpl.parts.length) return false;
    while (holder.children.length) {
      const ch = holder.children[0];
      holder.remove(ch);
    }
    const def = resolveTreeDef(modelId);
    const tint = colorHex || def.palette[0];
    for (let pi = 0; pi < tpl.parts.length; pi++) {
      const part = tpl.parts[pi];
      let mat = part.mat;
      if (part.isFoliage) {
        mat = new THREE.MeshLambertMaterial({
          name: 'foliage_' + def.id,
          color: new THREE.Color(tint),
          vertexColors: true,
          flatShading: true,
          side: part.side
        });
      }
      const m = new THREE.Mesh(part.geom, mat);
      m.name = part.isFoliage ? ('foliage_' + def.id) : ('bark_' + def.id);
      m.castShadow = part.cast;
      m.receiveShadow = part.receive;
      if (holder.userData && holder.userData.editableId) m.userData.editableId = holder.userData.editableId;
      holder.add(m);
    }
    return true;
  };

  _worldObjectFactory = spec => {
    const id = spec.id;
    const x = +spec.x || 0;
    const z = +spec.z || 0;
    const dy = +spec.dy || 0;
    const rotY = +spec.rotY || 0;
    const scale = +spec.scale || 1;
    const kind = spec.kind || 'house';

    if (kind === 'kiosk') {
      const rec = kiosk(x, z, { id, parentGroup: customObjectsGroup });
      if (rec) {
        rec.applyTransform(x, z, dy, rotY, scale, false);
        rec.isCustom = true;
      }
      return rec;
    }
    if (kind === 'busStop') {
      const rec = busStop(x, z, 0, { id, parentGroup: customObjectsGroup });
      if (rec) {
        rec.applyTransform(x, z, dy, rotY, scale, false);
        rec.isCustom = true;
      }
      return rec;
    }

    const grp = new THREE.Group();
    grp.name = id;
    grp.userData.editableId = id;
    let labelName = spec.label || 'Objeto';
    let subType = spec.modelId || kind;
    let radius = 3.0, halfW = 2.0, halfD = 2.0, height = 4.0;

    if (kind === 'house') {
      const def = HOUSE_BY_ID[spec.modelId] || HOUSE_DEFS[0];
      subType = def.id;
      labelName = spec.label || def.name;
      radius = Math.hypot(def.width, def.depth) * 0.5;
      halfW = def.width * 0.5;
      halfD = def.depth * 0.5;
      height = def.height;
      const colorHex = spec.colorHex || def.palette[0];
      if (!hydrateCustomHouseMesh(grp, def.id, colorHex)) {
        const ph = new THREE.Mesh(UNIT_BOX_GROUND, M(parseInt(colorHex.slice(1), 16)));
        ph.scale.set(def.width, def.height, def.depth);
        ph.userData.editableId = id;
        grp.add(ph);
        _pendingCustomHouses.push({ holder: grp, modelId: def.id, colorHex });
      }
    } else if (kind === 'tree') {
      const def = resolveTreeDef(spec.modelId);
      subType = def.id;
      labelName = spec.label || def.name;
      halfW = def.width * 0.5;
      halfD = def.depth * 0.5;
      radius = Math.max(halfW, halfD) * 0.85;
      height = def.height;
      const colorHex = spec.colorHex || def.palette[0];
      if (!hydrateCustomTreeMesh(grp, def.id, colorHex)) {
        const tM = new THREE.Mesh(UNIT_CYL_6, barkMat);
        tM.scale.set(Math.max(0.3, def.colliderRadius || 0.35), Math.min(3.5, def.height * 0.45), Math.max(0.3, def.colliderRadius || 0.35));
        tM.castShadow = true;
        tM.userData.editableId = id;
        const cM = new THREE.Mesh(UNIT_SPH, M(parseInt(colorHex.slice(1), 16)));
        cM.position.set(0, def.height * 0.65, 0);
        cM.scale.set(def.width * 0.36, def.height * 0.32, def.depth * 0.36);
        cM.userData.editableId = id;
        grp.add(tM, cM);
        _pendingCustomTrees.push({ holder: grp, modelId: def.id, colorHex });
      }
    } else if (kind === 'pole') {
      labelName = 'Farol Montevideo (IM)';
      radius = 1.2; halfW = 0.8; halfD = 0.8; height = 7.4;
      const poleGrp = buildCustomMontevideoPoleGroup(id, spec.tone || 'led');
      grp.add(poleGrp);
    } else if (kind === 'rock') {
      labelName = 'Roca';
      radius = 2.2; halfW = 1.9; halfD = 1.9; height = 1.8;
      const rM = new THREE.Mesh(UNIT_SPH, rockFlatMat);
      rM.material = markShared(new THREE.MeshLambertMaterial({ color: 0x6e685c, flatShading: true }));
      rM.scale.set(2.1, 1.2, 1.9);
      rM.position.y = 0.25;
      rM.userData.editableId = id;
      grp.add(rM);
    }

    const gy = getTerrainHeight(x, z) + dy;
    grp.position.set(x, gy, z);
    grp.rotation.y = rotY;
    grp.scale.setScalar(scale);
    customObjectsGroup.add(grp);
    worldRefs.editableObjectGroups.set(id, grp);

    const rec = registerEditableObject({
      id, kind, subType, label: labelName,
      origX: x, origZ: z, origDy: dy, origRotY: rotY, origScale: scale,
      x, z, dy, rotY, scale, colorHex: spec.colorHex || null,
      radius, halfW, halfD, height,
      deleted: false, isCustom: true, isModified: false,
      group: grp,
      applyTransform(nx, nz, ndy, nrot, nscale, ndel) {
        rec.x = nx; rec.z = nz; rec.dy = ndy || 0; rec.rotY = nrot || 0; rec.scale = nscale || 1; rec.deleted = !!ndel;
        grp.position.set(nx, getTerrainHeight(nx, nz) + rec.dy, nz);
        grp.rotation.y = rec.rotY;
        grp.scale.setScalar(rec.scale);
        grp.visible = !rec.deleted;
      }
    });
    return rec;
  };

  for (let i = 0; i < _nonHouseAdded.length; i++) {
    _worldObjectFactory(_nonHouseAdded[i]);
  }

  /* Carga asíncrona única por modelo GLB -> sub-meshes fusionados + InstancedMeshes por chunks espaciales */
  worldRefs.houseGlassMats.length = 0;
  worldRefs.houseInstancedMeshes.length = 0;
  const houseTintMat = markShared(new THREE.MeshLambertMaterial({ color: 0xffffff }));
  const houseOpaqueDoubleMat = markShared(new THREE.MeshLambertMaterial({ color: 0xffffff, vertexColors: true, side: THREE.DoubleSide }));
  const houseOpaqueFrontMat = markShared(new THREE.MeshLambertMaterial({ color: 0xffffff, vertexColors: true, side: THREE.FrontSide }));
  const houseEmissiveMat = markShared(new THREE.MeshBasicMaterial({ color: 0xffffff, vertexColors: true, side: THREE.DoubleSide }));

  const loadHouseModels = (tries = 0) => {
    if (typeof THREE.GLTFLoader === 'undefined') {
      if (tries < 60) setTimeout(() => loadHouseModels(tries + 1), 150);
      else console.warn('GLTFLoader no disponible para assets/models/casas/*.glb');
      return;
    }
    const loader = new THREE.GLTFLoader();
    const dummy = new THREE.Object3D();
    const tmpCol = new THREE.Color();
    const identityMat = new THREE.Matrix4();

    for (const def of HOUSE_DEFS) {
      const list = housePlacements[def.id];
      if (!list || !list.length) continue;

      /* Pre-agrupar las casas de este modelo por chunk espacial */
      const chunkBuckets = new Map();
      const houseRad = Math.hypot(def.width, def.depth) * 0.5 + 1.0;
      for (let i = 0; i < list.length; i++) {
        const p = list[i];
        const gx = Math.floor(p.x * WORLD_CHUNK_INV);
        const gz = Math.floor(p.z * WORLD_CHUNK_INV);
        const key = gx + ',' + gz;
        let b = chunkBuckets.get(key);
        if (!b) {
          b = {
            gx, gz, items: [],
            minX: Infinity, minY: Infinity, minZ: Infinity,
            maxX: -Infinity, maxY: -Infinity, maxZ: -Infinity
          };
          chunkBuckets.set(key, b);
        }
        b.items.push(p);
        if (p.x - houseRad < b.minX) b.minX = p.x - houseRad;
        if (p.x + houseRad > b.maxX) b.maxX = p.x + houseRad;
        if (p.y - 0.5 < b.minY) b.minY = p.y - 0.5;
        if (p.y + def.height + 1.5 > b.maxY) b.maxY = p.y + def.height + 1.5;
        if (p.z - houseRad < b.minZ) b.minZ = p.z - houseRad;
        if (p.z + houseRad > b.maxZ) b.maxZ = p.z + houseRad;
      }

      loader.load(
        def.glb,
        gl => {
          const root = gl.scene;
          root.updateMatrixWorld(true);
          const meshes = [];
          root.traverse(o => {
            if (o.isMesh && o.geometry) meshes.push(o);
          });

          const tintItems = [];
          const opaqueItems = [];
          const glassItems = [];
          const emissiveItems = [];
          let opaqueDoubleSide = false;
          let glassColor = null;
          let glassSide = THREE.FrontSide;
          const origMats = new Set();

          for (let mi = 0; mi < meshes.length; mi++) {
            const src = meshes[mi];
            const sm = Array.isArray(src.material) ? src.material[0] : src.material;
            if (Array.isArray(src.material)) {
              for (let k = 0; k < src.material.length; k++) if (src.material[k]) origMats.add(src.material[k]);
            } else if (sm) {
              origMats.add(sm);
            }

            const matName = (sm && sm.name) || '';
            const isTintWall = matName === (def.tintMaterial || 'Wall_Main');
            const isEmissive = !!(sm && (
              /Lamp_Emissive|Light_Warm|Lantern_Glow|Emissive/i.test(matName) ||
              (sm.emissive && (sm.emissive.r + sm.emissive.g + sm.emissive.b > 0.05))
            ));
            const isGlass = /Glass_Window/i.test(matName);

            const geom = src.geometry.clone();
            if (!src.matrixWorld.equals(identityMat)) {
              geom.applyMatrix4(src.matrixWorld);
            }
            src.geometry.dispose();

            if (isEmissive) {
              const emCol = (sm && sm.emissive && (sm.emissive.r + sm.emissive.g + sm.emissive.b > 0.05))
                ? sm.emissive
                : (sm && sm.color ? sm.color : tmpCol.set(0xffe0a0));
              emissiveItems.push({ geom, color: emCol.clone() });
            } else if (isTintWall) {
              tintItems.push({ geom, color: new THREE.Color(0xffffff) });
            } else if (isGlass) {
              const gc = sm && sm.color ? sm.color : new THREE.Color(0x557799);
              if (!glassColor) {
                glassColor = gc.clone();
                glassSide = (sm && sm.side) || THREE.FrontSide;
              }
              glassItems.push({ geom, color: new THREE.Color(0xffffff) });
            } else {
              if (sm && sm.side === THREE.DoubleSide) opaqueDoubleSide = true;
              const oc = sm && sm.color ? sm.color.clone() : new THREE.Color(0xcccccc);
              opaqueItems.push({ geom, color: oc });
            }
          }
          for (const om of origMats) om.dispose();

          /* Armar hasta 4 partes fusionadas por modelo (de 9-10 -> 3-4) */
          const parts = [];
          if (tintItems.length) {
            const g = tintItems.length === 1 ? tintItems[0].geom : mergeColoredGeometries(tintItems);
            g.computeBoundingBox();
            g.computeBoundingSphere();
            parts.push({ geom: markShared(g), mat: houseTintMat, isTint: true, cast: true, receive: true });
          }
          if (opaqueItems.length) {
            const g = mergeColoredGeometries(opaqueItems);
            parts.push({
              geom: markShared(g),
              mat: houseOpaqueFrontMat,
              isTint: false, cast: true, receive: true
            });
          }
          if (glassItems.length) {
            const g = glassItems.length === 1 ? glassItems[0].geom : mergeColoredGeometries(glassItems);
            g.computeBoundingBox();
            g.computeBoundingSphere();
            const glassMat = markShared(new THREE.MeshLambertMaterial({
              name: 'Glass_Window',
              color: glassColor || new THREE.Color(0x557799),
              side: glassSide
            }));
            worldRefs.houseGlassMats.push(glassMat);
            parts.push({ geom: markShared(g), mat: glassMat, isTint: false, cast: false, receive: true });
          }
          if (emissiveItems.length) {
            const g = mergeColoredGeometries(emissiveItems);
            parts.push({ geom: markShared(g), mat: houseEmissiveMat, isTint: false, cast: false, receive: false });
          }

          /* Guardar plantilla fusionada por modelo para spawneo instantáneo desde el Visor */
          worldRefs.houseTemplates[def.id] = parts;
          for (let hi = _pendingCustomHouses.length - 1; hi >= 0; hi--) {
            const ph = _pendingCustomHouses[hi];
            if (ph.modelId === def.id && hydrateCustomHouseMesh(ph.holder, def.id, ph.colorHex)) {
              _pendingCustomHouses.splice(hi, 1);
            }
          }

          /* Instanciar cada parte fusionada por chunk espacial con culling y sombras solo en rango */
          for (const b of chunkBuckets.values()) {
            const items = b.items;
            const cKey = b.gx + ',' + b.gz;
            for (let pi = 0; pi < parts.length; pi++) {
              const part = parts[pi];
              const instMesh = new THREE.InstancedMesh(part.geom, part.mat, items.length);
              for (let i = 0; i < items.length; i++) {
                const p = items[i];
                const sc = p.scale != null ? p.scale : 1;
                dummy.position.set(p.x, p.y, p.z);
                dummy.rotation.set(0, p.rotY, 0);
                dummy.scale.set(sc, sc, sc);
                dummy.updateMatrix();
                instMesh.setMatrixAt(i, dummy.matrix);
                if (part.isTint) {
                  tmpCol.set(p.colorHex).convertSRGBToLinear();
                  instMesh.setColorAt(i, tmpCol);
                }
                if (p._instRefs) p._instRefs.push({ mesh: instMesh, index: i, chunkKey: cKey });
              }
              instMesh.instanceMatrix.needsUpdate = true;
              if (part.isTint && instMesh.instanceColor) {
                instMesh.instanceColor.needsUpdate = true;
              }
              instMesh.castShadow = part.cast;
              instMesh.receiveShadow = part.receive;
              instMesh.frustumCulled = false;
              WORLD_ROOT.add(instMesh);
              worldRefs.houseInstancedMeshes.push(instMesh);
              registerWorldChunkMesh(b.gx, b.gz, instMesh, b.minX, b.minY, b.minZ, b.maxX, b.maxY, b.maxZ, part.cast, false);
            }
          }
          skyU();
          updateWorldChunks(GameState.P.x, GameState.P.z, !!GameState.O.perf, true);
          GraphicsController.markDirty();
          invalidatePerfCull();
        },
        undefined,
        err => console.warn('Error cargando ' + def.glb + ':', err)
      );
    }
  };
  loadHouseModels();

  /* ===== 5B. CARGADOR DE ÁRBOLES LOW-POLY GLB POR CHUNKS + SHADER GPU DE VIENTO ===== */
  worldRefs.treeInstancedMeshes.length = 0;

  const treeBarkMat = markShared(new THREE.MeshLambertMaterial({
    name: 'bark_tree',
    color: 0xffffff,
    vertexColors: true,
    flatShading: true
  }));
  const treeFoliageFrontMat = markShared(new THREE.MeshLambertMaterial({
    name: 'foliage_tree',
    color: 0xffffff,
    vertexColors: true,
    flatShading: true,
    side: THREE.FrontSide
  }));
  const treeFoliageDoubleMat = markShared(new THREE.MeshLambertMaterial({
    name: 'foliage_palm',
    color: 0xffffff,
    vertexColors: true,
    flatShading: true,
    side: THREE.DoubleSide
  }));

  const loadTreeModels = (tries = 0) => {
    if (typeof THREE.GLTFLoader === 'undefined') {
      if (tries < 60) setTimeout(() => loadTreeModels(tries + 1), 150);
      else console.warn('GLTFLoader no disponible para assets/models/arboles/*.glb');
      return;
    }
    const loader = new THREE.GLTFLoader();
    const dummy = new THREE.Object3D();
    const tmpCol = new THREE.Color();
    const identityMat = new THREE.Matrix4();

    /* Estadísticas de árboles para inspección */
    const treeCounts = {};
    let treeTotal = 0;
    for (const def of TREE_DEFS) {
      const cnt = (treePlacements[def.id] || []).length;
      treeCounts[def.id] = cnt;
      treeTotal += cnt;
    }
    world.treeStats = { counts: treeCounts, total: treeTotal };

    for (const def of TREE_DEFS) {
      const list = treePlacements[def.id] || [];
      const chunkBuckets = new Map();
      const treeRad = Math.hypot(def.width, def.depth) * 0.5 + 1.2;
      for (let i = 0; i < list.length; i++) {
        const p = list[i];
        const gx = Math.floor(p.x * WORLD_CHUNK_INV);
        const gz = Math.floor(p.z * WORLD_CHUNK_INV);
        const key = gx + ',' + gz;
        let b = chunkBuckets.get(key);
        if (!b) {
          b = {
            gx, gz, items: [],
            minX: Infinity, minY: Infinity, minZ: Infinity,
            maxX: -Infinity, maxY: -Infinity, maxZ: -Infinity
          };
          chunkBuckets.set(key, b);
        }
        b.items.push(p);
        const scMax = Math.max(0.5, p.scale || 1);
        const rScaled = treeRad * scMax;
        if (p.x - rScaled < b.minX) b.minX = p.x - rScaled;
        if (p.x + rScaled > b.maxX) b.maxX = p.x + rScaled;
        if (p.y - 0.8 < b.minY) b.minY = p.y - 0.8;
        if (p.y + def.height * scMax + 1.2 > b.maxY) b.maxY = p.y + def.height * scMax + 1.2;
        if (p.z - rScaled < b.minZ) b.minZ = p.z - rScaled;
        if (p.z + rScaled > b.maxZ) b.maxZ = p.z + rScaled;
      }

      loader.load(
        def.glb,
        gl => {
          const root = gl.scene;
          root.updateMatrixWorld(true);
          const meshes = [];
          root.traverse(o => {
            if (o.isMesh && o.geometry) meshes.push(o);
          });

          const parts = [];
          const origMats = new Set();
          for (let mi = 0; mi < meshes.length; mi++) {
            const src = meshes[mi];
            const sm = Array.isArray(src.material) ? src.material[0] : src.material;
            if (Array.isArray(src.material)) {
              for (let k = 0; k < src.material.length; k++) if (src.material[k]) origMats.add(src.material[k]);
            } else if (sm) {
              origMats.add(sm);
            }

            const matName = (sm && sm.name) || '';
            const meshName = src.name || '';
            const isFoliage = /Foliage/i.test(matName) || /Foliage/i.test(meshName);

            const geom = src.geometry.clone();
            if (!src.matrixWorld.equals(identityMat)) {
              geom.applyMatrix4(src.matrixWorld);
            }
            src.geometry.dispose();

            /* Garantizar atributo vertex color (RGB) */
            const posAttr = geom.attributes.position;
            const vCount = posAttr ? posAttr.count : 0;
            if (!geom.attributes.color && vCount > 0) {
              const ones = new Float32Array(vCount * 3);
              ones.fill(1);
              geom.setAttribute('color', new THREE.BufferAttribute(ones, 3));
            }
            geom.computeBoundingBox();
            geom.computeBoundingSphere();

            const side = (isFoliage && def.doubleSide) ? THREE.DoubleSide : THREE.FrontSide;
            parts.push({
              geom: markShared(geom),
              mat: isFoliage ? (def.doubleSide ? treeFoliageDoubleMat : treeFoliageFrontMat) : treeBarkMat,
              isFoliage,
              side,
              cast: true,
              receive: true
            });
          }
          for (const om of origMats) om.dispose();

          worldRefs.treeTemplates[def.id] = { parts };

          /* Hidratar árboles custom o dentro de landmarks que esperaban este modelo */
          for (let ti = _pendingCustomTrees.length - 1; ti >= 0; ti--) {
            const pt = _pendingCustomTrees[ti];
            if (pt.modelId === def.id && hydrateCustomTreeMesh(pt.holder, def.id, pt.colorHex)) {
              _pendingCustomTrees.splice(ti, 1);
            }
          }

          /* Instanciar tronco y copa por chunk espacial con sombras solo en rango cercano */
          for (const b of chunkBuckets.values()) {
            const items = b.items;
            const cKey = b.gx + ',' + b.gz;
            for (let pi = 0; pi < parts.length; pi++) {
              const part = parts[pi];
              const instMesh = new THREE.InstancedMesh(part.geom, part.mat, items.length);
              instMesh.name = (part.isFoliage ? 'foliage_' : 'bark_') + def.id;
              for (let i = 0; i < items.length; i++) {
                const p = items[i];
                const sc = p.scale != null ? p.scale : 1;
                dummy.position.set(p.x, p.y, p.z);
                dummy.rotation.set(0, p.rotY, 0);
                dummy.scale.set(sc, sc, sc);
                dummy.updateMatrix();
                instMesh.setMatrixAt(i, dummy.matrix);
                if (part.isFoliage) {
                  tmpCol.set(p.colorHex).convertSRGBToLinear();
                  instMesh.setColorAt(i, tmpCol);
                }
                if (p._instRefs) p._instRefs.push({ mesh: instMesh, index: i, chunkKey: cKey });
              }
              instMesh.instanceMatrix.needsUpdate = true;
              if (part.isFoliage && instMesh.instanceColor) {
                instMesh.instanceColor.needsUpdate = true;
              }
              instMesh.castShadow = part.cast;
              instMesh.receiveShadow = part.receive;
              instMesh.frustumCulled = false;
              WORLD_ROOT.add(instMesh);
              worldRefs.treeInstancedMeshes.push(instMesh);
              registerWorldChunkMesh(b.gx, b.gz, instMesh, b.minX, b.minY, b.minZ, b.maxX, b.maxY, b.maxZ, part.cast, false);
            }
          }
          updateWorldChunks(GameState.P.x, GameState.P.z, !!GameState.O.perf, true);
          GraphicsController.markDirty();
          invalidatePerfCull();
        },
        undefined,
        err => console.warn('Error cargando ' + def.glb + ':', err)
      );
    }
  };
  loadTreeModels();

  /* ===== 6. INTERIORES BAJO INTERIORS_ROOT (IDÉNTICOS AL MUNDO ORIGINAL) ===== */
  const room = (i, w, d, fc, wc) => {
    const x = 2000 + i * 80, z = 2000;
    R_[i] = { x, d, w };
    B(w, 0.2, d, fc, x, -0.2, z, false);
    B(w, 0.2, d, 0xeeeeee, x, 4, z, false, false);
    B(w, 4, 0.4, wc, x, 0, z + d / 2, true);
    B(w, 4, 0.4, wc, x, 0, z - d / 2, true);
    B(0.4, 4, d, wc, x - w / 2, 0, z, true);
    B(0.4, 4, d, wc, x + w / 2, 0, z, true);
    B(2.2, 3, 0.2, 0x6d4c41, x, 0, z - d / 2 + 0.3, false);
    label('SALIDA', x, 3.4, z - d / 2 + 0.6, 0.35);
    return [x, z];
  };
  const tab = (x, z, w, d, c) => B(w, 0.8, d, c || 0x8d6e63, x, 0, z, true);
  const plant = (x, z) => { cyl(0.3, 0.5, 0x8d6e63, x, 0, z, false, 8); B(0.7, 0.9, 0.7, 0x2e7d32, x, 0.5, z, false); };

  _curRoot = INTERIORS_ROOT;
  {
    let [x, z] = room(5, 20, 16, 0xe0e0e0, 0xf5f5f5);
    tab(x, z + 1.5, 8, 1.2, 0x5d4037);
    for (const s of [-1, 1]) {
      B(1.2, 2.2, 10, 0x78909c, x + s * 8.4, 0, z - 1.5, true);
      [0.4, 1, 1.6].forEach(y => B(1.3, 0.3, 10, pick([0xe53935, 0xfdd835, 0x43a047, 0x1e88e5]), x + s * 8.4, y, z - 1.5, false));
      B(1, 1.8, 6, 0x78909c, x + s * 3.5, 0, z - 4.5, true);
      [0.4, 1, 1.5].forEach(y => B(1.1, 0.3, 6, pick([0xff7043, 0x8e24aa, 0x26a69a]), x + s * 3.5, y, z - 4.5, false));
    }
    const vnSup = _personFn(0xd32f2f, 0x263238, 0xf1c27d, INTERIORS_ROOT);
    vnSup.position.set(x, 0, z + 2.9);
    vnSup.rotation.y = Math.PI;
    shops.push({
      x, z: z - 1, t: 'super', r: 4.2, npc: vnSup, always: 1, items: [
        'leche', 'pan', 'fideos', 'arroz', 'huevos', 'carne', 'manzana', 'banana', 'queso', 'agua',
        'pucho', 'alf', 'gas', 'mate'
      ],
      cam: [x + 5, 1.85, z - 3.5], look: [x, 1.5 * PERSON_SCALE, z + 2.9],
      hi: ['Bienvenido al súper. ¿Qué te llevás hoy?', 'Tenemos de todo: leche, pan, carne, puchos y más...']
    });

    /* Estadio (room 4) */
    R_[4] = { x: SX0, d: 44, w: 60 };
    const sx = SX0, sz = SZ0;
    B(60, 0.2, 44, 0x777777, sx, -0.2, sz, false);
    B(40, 0.2, 26, 0x2e7d32, sx, -0.18, sz, false);
    B(0.15, 0.03, 26, 0xffffff, sx, 0.02, sz, false);
    for (const [a, b, c, d] of [[sx - 20.5, sz, 0.3, 27], [sx + 20.5, sz, 0.3, 27], [sx, sz - 13.5, 41, 0.3], [sx, sz + 13.5, 41, 0.3]]) {
      B(c, 0.9, d, 0x333333, a, 0, b, true);
    }
    B(60, 6, 0.4, 0x90a4ae, sx, 0, sz + 22, true);
    B(60, 6, 0.4, 0x90a4ae, sx, 0, sz - 22, true);
    B(0.4, 6, 44, 0x90a4ae, sx - 30, 0, sz, true);
    B(0.4, 6, 44, 0x90a4ae, sx + 30, 0, sz, true);
    B(2.2, 3, 0.2, 0x6d4c41, sx, 0, sz - 21.7, false);
    label('SALIDA', sx, 3.4, sz - 21.4, 0.35);
    for (const s of [-1, 1]) {
      B(0.2, 2.4, 0.2, 0xffffff, sx + s * 20.5, 0, sz - 1.8, false);
      B(0.2, 2.4, 0.2, 0xffffff, sx + s * 20.5, 0, sz + 1.8, false);
      B(0.2, 0.2, 3.8, 0xffffff, sx + s * 20.5, 2.4, sz, false);
    }
    const cr2 = [];
    for (let k = 0; k < 4; k++) {
      B(54, 0.6 * (k + 1), 1.4, 0x9e9e9e, sx, 0, sz + 16 + k * 1.4, true);
      for (let j = -26; j <= 26; j += 1.5) {
        const hh = 0.6 * (k + 1);
        const L = j < 0;
        const cc = L ? pick([0x1565c0, 0xd32f2f, 0xffffff]) : pick([0xffd600, 0x111111, 0xffd600]);
        cr2.push(
          { x: sx + j, y: hh, z: sz + 16.7 + k * 1.4, sx: 0.5, sy: 0.7, sz: 0.4, c: cc },
          { x: sx + j, y: hh + 0.7, z: sz + 16.7 + k * 1.4, sx: 0.3, sy: 0.3, sz: 0.3, c: 0xe0ac69 }
        );
      }
    }
    inst(UNIT_BOX_GROUND, cr2, null, false);

    const stadLampMat = markShared(new THREE.MeshLambertMaterial({ color: 0xffffff, emissive: 0xfff5d4 }));
    const stadGlowTex = markShared(rg('rgba(255,248,215,0.85)', 'rgba(255,240,180,0)'));
    const stadGlowMat = markShared(new THREE.SpriteMaterial({
      map: stadGlowTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false
    }));
    const corners = [[sx - 27, sz - 19], [sx + 27, sz - 19], [sx - 27, sz + 19], [sx + 27, sz + 19]];
    for (let i = 0; i < corners.length; i++) {
      const [tx, tz] = corners[i];
      cyl(0.42, 15, 0x546e7a, tx, 0, tz, true, 6);
      const head = new THREE.Group();
      head.position.set(tx, 15.4, tz);
      head.lookAt(sx, 0, sz);
      const frame = new THREE.Mesh(UNIT_BOX, M(0x37474f));
      frame.scale.set(3.4, 1.5, 0.45);
      head.add(frame);
      const bank = new THREE.Mesh(UNIT_BOX, stadLampMat);
      bank.scale.set(3.0, 1.15, 0.14);
      bank.position.z = 0.24;
      head.add(bank);
      INTERIORS_ROOT.add(head);

      const glow = new THREE.Sprite(stadGlowMat);
      glow.position.set(tx, 15.4, tz);
      glow.scale.set(9.5, 9.5, 1);
      INTERIORS_ROOT.add(glow);

      const tl = new THREE.PointLight(0xfff5d6, 0.95 * Math.PI, 58, 0);
      tl.position.set(tx + (sx - tx) * 0.1, 14.8, tz + (sz - tz) * 0.1);
      tl.castShadow = false;
      tl.visible = false;
      INTERIORS_ROOT.add(tl);
      worldRefs.stadiumLights.push(tl);
    }

    /* Coliseo de la Fortaleza (room 7) */
    {
      const fx = 2800, fz = 2000, fw = 72, fd = 72;
      R_[7] = { x: fx, d: fd, w: fw };
      const addCol = (w, h, d, col, x, y, z, solid = false) => {
        const m = new THREE.Mesh(UNIT_BOX, M(col));
        m.scale.set(w, h, d);
        m.position.set(x, y + h / 2, z);
        INTERIORS_ROOT.add(m);
        if (solid) colliders.push([x - w / 2, z - d / 2, x + w / 2, z + d / 2]);
        return m;
      };
      addCol(fw, 0.25, fd, 0x7d7463, fx, -0.25, fz, false);
      addCol(54, 0.26, 54, 0xd7b889, fx, -0.22, fz, false);
      const colCylGeo = markShared(new THREE.CylinderGeometry(1, 1, 1, 16));
      const ring = new THREE.Mesh(colCylGeo, M(0xc49e6c));
      ring.scale.set(16, 0.08, 16);
      ring.position.set(fx, 0.01, fz);
      INTERIORS_ROOT.add(ring);

      addCol(fw, 14, 0.8, 0x8a8374, fx, 0, fz + fd / 2, true);
      addCol(fw, 14, 0.8, 0x8a8374, fx, 0, fz - fd / 2, true);
      addCol(0.8, 14, fd, 0x8a8374, fx - fw / 2, 0, fz, true);
      addCol(0.8, 14, fd, 0x8a8374, fx + fw / 2, 0, fz, true);

      for (let t = 0; t < 3; t++) {
        const th = 1.4 * (t + 1);
        const off = 28 + t * 2.2;
        addCol(58 + t * 4, th, 2.2, 0x978f7c, fx, 0, fz + off, true);
        addCol(2.2, th, 58 + t * 4, 0x978f7c, fx - off, 0, fz, true);
        addCol(2.2, th, 58 + t * 4, 0x978f7c, fx + off, 0, fz, true);
      }

      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        const px = fx + Math.cos(a) * 26;
        const pz = fz + Math.sin(a) * 26;
        const p = new THREE.Mesh(colCylGeo, M(0xa19986));
        p.scale.set(0.85, 11, 0.85);
        p.position.set(px, 5.5, pz);
        INTERIORS_ROOT.add(p);
        colliders.push([px - 0.85, pz - 0.85, px + 0.85, pz + 0.85]);
      }

      addCol(2.8, 3.8, 0.25, 0x4e342e, fx, 0, fz - fd / 2 + 0.5, false);
      label('SALIDA', fx, 4.3, fz - fd / 2 + 0.9, 0.4);
    }

    /* Mansión Privada interior TARDIS (room 6) */
    {
      const mx = 2600, mz = 2000;
      const mw = 64, md = 52, mh = 9.0;
      R_[6] = { x: mx, d: md, w: mw };

      const BmIn = (w, h, d, mat, x, y, z, col = false) => {
        const m = new THREE.Mesh(UNIT_BOX, mat);
        m.scale.set(w, h, d);
        m.position.set(x, y + h / 2, z);
        INTERIORS_ROOT.add(m);
        if (col) colliders.push([x - w / 2, z - d / 2, x + w / 2, z + d / 2]);
        return m;
      };
      const addWallSeg = (x0, z0, x1, z1, h = mh) => {
        const len = Math.hypot(x1 - x0, z1 - z0);
        const horiz = Math.abs(x1 - x0) >= Math.abs(z1 - z0);
        const cx_ = (x0 + x1) / 2, cz_ = (z0 + z1) / 2;
        const w = horiz ? len : 0.55;
        const d = horiz ? 0.55 : len;
        B(w, h, d, 0xf2ead9, cx_, 0, cz_, true, false);
        B(horiz ? len : 0.64, 1.25, horiz ? 0.64 : len, 0x422a1e, cx_, 0, cz_, false, false);
        B(horiz ? len : 0.68, 0.14, horiz ? 0.68 : len, 0xc9a84c, cx_, 1.25, cz_, false, false);
        B(horiz ? len : 0.72, 0.24, horiz ? 0.72 : len, 0xffffff, cx_, h - 0.24, cz_, false, false);
      };
      const addArchHeader = (x0, z0, x1, z1) => {
        const len = Math.hypot(x1 - x0, z1 - z0);
        const horiz = Math.abs(x1 - x0) >= Math.abs(z1 - z0);
        const cx_ = (x0 + x1) / 2, cz_ = (z0 + z1) / 2;
        B(horiz ? len : 0.6, mh - 4.4, horiz ? 0.6 : len, 0xf2ead9, cx_, 4.4, cz_, false, false);
        B(horiz ? len + 0.3 : 0.78, 0.28, horiz ? 0.78 : len + 0.3, 0xc9a84c, cx_, 4.28, cz_, false, false);
      };

      B(mw, 0.25, md, 0xeee7da, mx, -0.25, mz, false, false);
      const tileInst = [];
      for (let tx = -12; tx <= 12; tx += 3) {
        for (let tz = -24; tz <= 8; tz += 3) {
          if (((tx + tz) / 3) % 2 === 0) {
            tileInst.push({ x: mx + tx, y: 0.005, z: mz + tz, sx: 2.95, sy: 0.02, sz: 2.95, c: 0x262a32 });
          }
        }
      }
      inst(UNIT_BOX_GROUND, tileInst, null, false);

      B(mw, 0.35, md, 0xf5efe2, mx, mh, mz, false, false);
      for (let gz = -20; gz <= 20; gz += 8) B(mw - 1, 0.5, 0.7, 0xd8cdb8, mx, mh - 0.5, mz + gz, false, false);
      for (let gx = -24; gx <= 24; gx += 12) B(0.7, 0.5, md - 1, 0xd8cdb8, mx + gx, mh - 0.5, mz, false, false);
      const skylightMat = markShared(new THREE.MeshLambertMaterial({ color: 0xb7dcff, emissive: 0x284361 }));
      BmIn(14, 0.25, 22, skylightMat, mx, mh - 0.12, mz - 10, false);

      addWallSeg(mx - 32, mz - 26, mx + 32, mz - 26);
      addWallSeg(mx - 32, mz + 26, mx + 32, mz + 26);
      addWallSeg(mx - 32, mz - 26, mx - 32, mz + 26);
      addWallSeg(mx + 32, mz - 26, mx + 32, mz + 26);

      addWallSeg(mx - 13.5, mz - 26, mx - 13.5, mz - 19);
      addArchHeader(mx - 13.5, mz - 19, mx - 13.5, mz - 13);
      addWallSeg(mx - 13.5, mz - 13, mx - 13.5, mz - 3);
      addArchHeader(mx - 13.5, mz - 3, mx - 13.5, mz + 3);
      addWallSeg(mx - 13.5, mz + 3, mx - 13.5, mz + 10);
      addArchHeader(mx - 13.5, mz + 10, mx - 13.5, mz + 18);
      addWallSeg(mx - 13.5, mz + 18, mx - 13.5, mz + 26);

      addWallSeg(mx + 13.5, mz - 26, mx + 13.5, mz - 19);
      addArchHeader(mx + 13.5, mz - 19, mx + 13.5, mz - 13);
      addWallSeg(mx + 13.5, mz - 13, mx + 13.5, mz - 3);
      addArchHeader(mx + 13.5, mz - 3, mx + 13.5, mz + 3);
      addWallSeg(mx + 13.5, mz + 3, mx + 13.5, mz + 10);
      addArchHeader(mx + 13.5, mz + 10, mx + 13.5, mz + 18);
      addWallSeg(mx + 13.5, mz + 18, mx + 13.5, mz + 26);

      addWallSeg(mx - 32, mz - 5.5, mx - 20.5, mz - 5.5);
      addArchHeader(mx - 20.5, mz - 5.5, mx - 13.5, mz - 5.5);
      addArchHeader(mx + 13.5, mz - 5.5, mx + 20.5, mz - 5.5);
      addWallSeg(mx + 20.5, mz - 5.5, mx + 32, mz - 5.5);

      B(3.8, 4.4, 0.3, 0x422416, mx, 0, mz - 25.62, false, false);
      B(4.3, 0.32, 0.42, 0xc9a84c, mx, 4.4, mz - 25.58, false, false);
      label('SALIDA', mx, 5.2, mz - 25.1, 0.55);

      B(4.4, 0.05, 28.0, 0x8e1922, mx, 0.01, mz - 11.5, false, false);
      B(5.0, 0.04, 28.6, 0xc9a84c, mx, 0.005, mz - 11.5, false, false);
      for (const cx_ of [-10.2, 10.2]) {
        for (const cz_ of [-21, -15, -9, -3, 3, 9]) {
          cyl(0.48, mh - 0.5, 0xfaf7f0, mx + cx_, 0.25, mz + cz_, true, 12);
          B(1.25, 0.36, 1.25, 0xffffff, mx + cx_, 0, mz + cz_, false, false);
          B(1.28, 0.34, 1.28, 0xc9a84c, mx + cx_, mh - 0.65, mz + cz_, false, false);
        }
      }
      const waterGlowMat = markShared(new THREE.MeshLambertMaterial({ color: 0x26c6da, emissive: 0x006064 }));
      cyl(3.2, 0.65, 0xeae3d5, mx, 0, mz - 11.5, true, 16);
      const fWater = new THREE.Mesh(new THREE.CylinderGeometry(2.8, 2.8, 0.68, 16), waterGlowMat);
      fWater.position.set(mx, 0.36, mz - 11.5);
      INTERIORS_ROOT.add(fWater);
      cyl(0.55, 2.6, 0xfaf7f0, mx, 0.3, mz - 11.5, false, 12);
      cyl(1.4, 0.22, 0xc9a84c, mx, 2.1, mz - 11.5, false, 14);
      const statOrb = new THREE.Mesh(UNIT_SPH, M(0xd4af37));
      statOrb.scale.setScalar(0.58);
      statOrb.position.set(mx, 3.25, mz - 11.5);
      INTERIORS_ROOT.add(statOrb);

      const chanMat = markShared(new THREE.MeshLambertMaterial({ color: 0xfff5d6, emissive: 0x997c36 }));
      cyl(0.12, 2.1, 0xc9a84c, mx, mh - 2.1, mz - 11.5, false, 8);
      for (const [rad, yy, cnt] of [[2.6, mh - 2.3, 12], [1.8, mh - 2.9, 8], [1.0, mh - 3.45, 6]]) {
        cyl(rad, 0.18, 0xd4af37, mx, yy, mz - 11.5, false, 16);
        for (let k = 0; k < cnt; k++) {
          const ang = (k / cnt) * Math.PI * 2;
          const b = new THREE.Mesh(UNIT_SPH, chanMat);
          b.scale.setScalar(0.16);
          b.position.set(mx + Math.cos(ang) * (rad - 0.1), yy + 0.18, mz - 11.5 + Math.sin(ang) * (rad - 0.1));
          INTERIORS_ROOT.add(b);
        }
      }

      for (let st = 0; st < 8; st++) {
        B(8.4 - st * 0.25, 0.45, 0.85, 0xe8e0d2, mx, st * 0.45, mz + 2.2 + st * 0.68, st === 0);
        B(4.0, 0.04, 0.88, 0x8e1922, mx, (st + 1) * 0.45, mz + 2.2 + st * 0.68, false, false);
      }
      B(12.2, 0.45, 3.2, 0xe2d8c5, mx, 3.6, mz + 8.6, true);
      B(12.2, 0.16, 0.18, 0xc9a84c, mx, 4.75, mz + 7.1, false, false);
      for (let bx_ = -5.6; bx_ <= 5.65; bx_ += 0.9) {
        B(0.08, 1.0, 0.08, 0xc9a84c, mx + bx_, 3.75, mz + 7.1, false, false);
      }
      B(4.8, 2.8, 0.18, 0xc9a84c, mx, 5.2, mz + 10.1, false, false);
      B(4.2, 2.2, 0.2, 0x1d3557, mx, 5.5, mz + 10.05, false, false);

      B(11.5, 0.05, 11.5, 0x264653, mx - 23.0, 0.01, mz - 16.5, false, false);
      B(10.5, 0.06, 10.5, 0x2a9d8f, mx - 23.0, 0.015, mz - 16.5, false, false);
      B(1.5, 3.6, 5.2, 0xdfd8cc, mx - 31.0, 0, mz - 16.5, true);
      B(1.75, 0.3, 5.6, 0xffffff, mx - 30.9, 3.6, mz - 16.5, false, false);
      B(0.9, 1.8, 3.0, 0x161212, mx - 30.6, 0.18, mz - 16.5, false, false);
      const emberMat = markShared(new THREE.MeshLambertMaterial({ color: 0xff6d00, emissive: 0xd84315 }));
      BmIn(0.45, 0.36, 2.0, emberMat, mx - 30.5, 0.25, mz - 16.5, false);
      B(0.18, 2.4, 3.4, 0xc9a84c, mx - 31.6, 4.3, mz - 16.5, false, false);
      B(0.2, 1.95, 2.9, 0x607d8b, mx - 31.56, 4.52, mz - 16.5, false, false);
      B(7.2, 0.65, 1.6, 0x1b4d44, mx - 23.0, 0, mz - 21.5, true);
      B(7.2, 0.95, 0.36, 0x1b4d44, mx - 23.0, 0.65, mz - 22.15, false);
      B(1.6, 0.65, 6.2, 0x1b4d44, mx - 18.6, 0, mz - 17.5, true);
      B(0.36, 0.95, 6.2, 0x1b4d44, mx - 17.95, 0.65, mz - 17.5, false);
      B(3.4, 0.52, 2.0, 0x222831, mx - 23.4, 0, mz - 16.8, true);
      B(3.55, 0.1, 2.15, 0xc9a84c, mx - 23.4, 0.52, mz - 16.8, false);
      B(2.4, 0.42, 3.2, 0x111318, mx - 28.0, 0.85, mz - 23.0, true);
      for (const [px, pz] of [[-1.0, -1.3], [1.0, -1.3], [0, 1.3]]) B(0.18, 0.85, 0.18, 0x111318, mx - 28.0 + px, 0, mz - 23.0 + pz, false);
      B(2.1, 0.12, 0.45, 0xfafafa, mx - 28.0, 1.02, mz - 21.25, false, false);
      const pianoLid = new THREE.Mesh(UNIT_BOX, M(0x161920));
      pianoLid.scale.set(2.3, 0.08, 2.8);
      pianoLid.position.set(mx - 28.2, 1.65, mz - 23.1);
      pianoLid.rotation.z = 0.42;
      INTERIORS_ROOT.add(pianoLid);
      B(1.4, 0.55, 0.6, 0x2c1b14, mx - 28.0, 0, mz - 20.3, true);
      const screenMat = markShared(new THREE.MeshLambertMaterial({ color: 0xdbeeff, emissive: 0x182b40 }));
      B(9.2, 4.4, 0.2, 0x12151c, mx - 26.2, 1.35, mz - 5.95, false, false);
      BmIn(8.4, 3.7, 0.14, screenMat, mx - 26.2, 1.7, mz - 6.08, false);
      for (const sx of [-30.9, -21.5]) B(0.65, 2.8, 0.65, 0x181c24, mx + sx, 0, mz - 6.3, true);
      for (const cx_ of [-29.0, -27.1, -25.2, -23.3]) {
        B(1.25, 0.62, 1.25, 0x7b1420, mx + cx_, 0, mz - 10.6, true);
        B(1.25, 1.0, 0.28, 0x7b1420, mx + cx_, 0.62, mz - 11.1, false);
      }

      B(17.8, 0.04, 30.8, 0xd8d0c2, mx - 22.8, 0.005, mz + 10.2, false, false);
      B(11.4, 0.32, 18.4, 0xf4f0e8, mx - 24.0, 0, mz + 7.2, false, false);
      BmIn(10.0, 0.28, 17.0, waterGlowMat, mx - 24.0, 0.06, mz + 7.2, true);
      for (const lz of [-0.5, 4.0, 8.5, 13.0]) {
        B(2.2, 0.42, 0.95, 0xfaf7f0, mx - 16.3, 0, mz + lz, true);
        B(0.55, 0.35, 0.9, 0x00acc1, mx - 15.5, 0.42, mz + lz, false);
      }
      cyl(2.8, 0.85, 0xeae3d5, mx - 24.0, 0, mz + 21.5, true, 16);
      const jacWater = new THREE.Mesh(new THREE.CylinderGeometry(2.35, 2.35, 0.82, 16), waterGlowMat);
      jacWater.position.set(mx - 24.0, 0.45, mz + 21.5);
      INTERIORS_ROOT.add(jacWater);
      B(1.8, 3.6, 6.2, 0x8d5b34, mx - 30.8, 0, mz + 21.0, true);
      B(0.18, 2.6, 1.5, 0x90caf9, mx - 29.85, 0.3, mz + 21.0, false, false);
      plant(mx - 30.2, mz - 2.5);
      plant(mx - 30.2, mz + 15.5);
      plant(mx - 15.4, mz + 23.5);

      B(3.0, 0.92, 10.6, 0x4a2818, mx + 21.0, 0, mz - 16.5, true);
      B(1.1, 0.05, 10.2, 0x8e1922, mx + 21.0, 0.92, mz - 16.5, false, false);
      for (const cz_ of [-20.0, -18.2, -16.5, -14.8, -13.0]) {
        for (const s of [-1, 1]) {
          B(0.85, 0.55, 0.85, 0x5d1822, mx + 21.0 + s * 2.0, 0, mz + cz_, true);
          B(0.18, 0.9, 0.85, 0x5d1822, mx + 21.0 + s * 2.38, 0.55, mz + cz_, false);
        }
      }
      for (const cz_ of [-19.2, -16.5, -13.8]) {
        cyl(0.12, 0.65, 0xd4af37, mx + 21.0, 0.94, mz + cz_, false, 8);
        B(0.75, 0.08, 0.1, 0xd4af37, mx + 21.0, 1.48, mz + cz_, false, false);
      }
      B(1.4, 1.2, 9.6, 0x1c222a, mx + 28.0, 0, mz - 16.5, true);
      B(1.7, 0.16, 9.9, 0xfaf5eb, mx + 28.0, 1.2, mz - 16.5, false);
      for (let bz_ = -20.0; bz_ <= -12.8; bz_ += 1.8) {
        cyl(0.32, 0.82, 0x4e342e, mx + 26.4, 0, mz + bz_, true, 10);
        cyl(0.38, 0.12, 0xc9a84c, mx + 26.4, 0.82, mz + bz_, false, 10);
      }
      B(0.8, 3.8, 9.4, 0x3b2316, mx + 31.2, 0, mz - 16.5, true);
      B(4.4, 0.85, 2.5, 0x4a2818, mx + 21.5, 0, mz - 23.4, true);
      B(3.9, 0.1, 2.0, 0x1b6b3a, mx + 21.5, 0.85, mz - 23.4, false, false);

      const books = [];
      const bookCols = [0x8e1922, 0x1b4965, 0x2d6a4f, 0x7f4f24, 0xc9a84c, 0x4a1942, 0x37474f];
      for (const bz_ of [-1.5, 4.5]) {
        B(1.1, 5.4, 5.2, 0x3e2214, mx + 31.0, 0, mz + bz_, true);
        for (let row = 0; row < 5; row++) {
          const ry = 0.55 + row * 0.95;
          for (let bk = -2.2; bk <= 2.25; bk += 0.34) {
            books.push({ x: mx + 30.35, y: ry, z: mz + bz_ + bk, sx: 0.36, sy: 0.52 + (Math.abs(bk * 7 + row) % 3) * 0.08, sz: 0.24, c: bookCols[((row * 5 + Math.round(bk * 3) + 20) % bookCols.length)] });
          }
        }
      }
      inst(UNIT_BOX_GROUND, books, null, false);
      for (const [gx, gz, col] of [
        [mx + 22.0, mz + 0.5, 0xd4af37],
        [mx + 22.0, mz + 6.5, 0xe0e6ed],
        [mx + 27.0, mz + 11.5, 0x00e5ff]
      ]) {
        B(1.3, 1.35, 1.3, 0xfaf7f0, gx, 0, gz, true);
        B(1.45, 0.14, 1.45, 0xc9a84c, gx, 1.35, gz, false);
        const sc = new THREE.Mesh(UNIT_SPH, M(col));
        sc.scale.set(0.45, 0.62, 0.45);
        sc.position.set(gx, 2.05, gz);
        INTERIORS_ROOT.add(sc);
      }
      for (const px of [23.0, 28.5]) {
        B(3.2, 2.2, 0.16, 0xc9a84c, mx + px, 2.5, mz - 5.1, false, false);
        B(2.7, 1.7, 0.2, pick([0xc62828, 0x1565c0, 0x2e7d32, 0x6a1b9a]), mx + px, 2.75, mz - 5.08, false, false);
      }

      B(6.6, 0.05, 7.6, 0x4a192c, mx - 8.5, 0.01, mz + 19.8, false, false);
      B(3.6, 0.72, 4.2, 0x4e2d1d, mx - 8.5, 0, mz + 21.0, true);
      B(3.3, 0.36, 3.8, 0xfaf5eb, mx - 8.5, 0.72, mz + 21.0, false);
      B(3.1, 0.28, 0.85, 0xd4af37, mx - 8.5, 1.08, mz + 22.3, false);
      for (const [px, pz] of [[-1.7, -2.0], [1.7, -2.0], [-1.7, 2.0], [1.7, 2.0]]) {
        cyl(0.1, 3.6, 0xc9a84c, mx - 8.5 + px, 0.7, mz + 21.0 + pz, false, 8);
      }
      B(3.7, 0.18, 4.3, 0x6d141d, mx - 8.5, 4.25, mz + 21.0, false, false);

      B(5.2, 0.9, 2.0, 0x3e2214, mx + 22.0, 0, mz + 20.5, true);
      B(1.4, 0.65, 1.2, 0x161a20, mx + 22.0, 0, mz + 22.4, true);
      B(1.4, 1.05, 0.28, 0x161a20, mx + 22.0, 0.65, mz + 22.9, false);
      for (const gx of [-5.2, 5.2]) {
        B(2.2, 1.05, 1.2, 0x1e242c, mx + gx, 0, mz + 24.0, true);
        B(1.6, 0.28, 0.65, 0xffd54f, mx + gx, 1.1, mz + 24.0, false, false);
      }
      for (const [rad, thick, col, zOff] of [
        [2.4, 0.42, 0x37474f, 25.45],
        [1.85, 0.48, 0x546e7a, 25.35],
        [0.52, 0.6, 0xc9a84c, 25.25]
      ]) {
        const vd = new THREE.Mesh(new THREE.CylinderGeometry(rad, rad, thick, 20), M(col));
        vd.rotation.x = Math.PI / 2;
        vd.position.set(mx, 2.8, mz + zOff);
        INTERIORS_ROOT.add(vd);
      }

      const kx = mx, kz = mz + 18.5;
      cyl(4.2, 0.18, 0x1b2028, kx, 0, kz, false, 20);
      cyl(3.2, 0.34, 0x262d38, kx, 0, kz, false, 20);
      cyl(3.28, 0.06, 0xc9a84c, kx, 0.34, kz, false, 20);
      const beamGlowMat = markShared(new THREE.MeshBasicMaterial({ color: 0x00e5ff, transparent: true, opacity: 0.72 }));
      for (const [dx, dz] of [[-2.1, -2.1], [2.1, -2.1], [-2.1, 2.1], [2.1, 2.1]]) {
        B(0.45, 0.6, 0.45, 0x181d24, kx + dx, 0.34, kz + dz, false);
        BmIn(0.12, 3.2, 0.12, beamGlowMat, kx + dx, 0.94, kz + dz, false);
        B(0.45, 0.2, 0.45, 0xc9a84c, kx + dx, 4.14, kz + dz, false);
      }
      B(1.4, 1.15, 1.4, 0x1a2028, kx, 0.34, kz, true);
      B(1.56, 0.16, 1.56, 0xd4af37, kx, 1.49, kz, false);
      B(1.05, 0.1, 1.05, 0x8e1922, kx, 1.65, kz, false);

      const keyGroup = new THREE.Group();
      keyGroup.position.set(kx, 2.15, kz);
      const fobBody = new THREE.Mesh(UNIT_BOX, M(0x181d24));
      fobBody.scale.set(0.32, 0.14, 0.6);
      keyGroup.add(fobBody);
      const fobTrim = new THREE.Mesh(UNIT_BOX, M(0xd4af37));
      fobTrim.scale.set(0.36, 0.06, 0.64);
      keyGroup.add(fobTrim);
      const fobGlowMat = markShared(new THREE.MeshBasicMaterial({ color: 0x00e5ff }));
      const fobCore = new THREE.Mesh(UNIT_BOX, fobGlowMat);
      fobCore.scale.set(0.16, 0.17, 0.28);
      fobCore.position.z = 0.05;
      keyGroup.add(fobCore);
      const keyBlade = new THREE.Mesh(UNIT_BOX, M(0xe0e6eb));
      keyBlade.scale.set(0.09, 0.05, 0.4);
      keyBlade.position.z = 0.46;
      keyGroup.add(keyBlade);
      const haloRing = new THREE.Mesh(
        new THREE.TorusGeometry(0.55, 0.04, 8, 28),
        markShared(new THREE.MeshBasicMaterial({ color: 0x00e5ff, transparent: true, opacity: 0.85 }))
      );
      haloRing.rotation.x = Math.PI / 2;
      keyGroup.add(haloRing);
      INTERIORS_ROOT.add(keyGroup);

      const keyLabel = label('🔑 LLAVE SUPERAUTO ELÉCTRICO', kx, 3.35, kz, 0.6, INTERIORS_ROOT);
      const keyLight = new THREE.PointLight(0x00e5ff, 1.9 * Math.PI, 16, 0);
      keyLight.position.set(kx, 3.0, kz);
      keyLight.castShadow = false;
      keyLight.visible = false;
      INTERIORS_ROOT.add(keyLight);

      for (const [lx, ly, lz, col, inten, dist] of [
        [mx - 22, 7.2, mz - 14, 0xffe8c2, 0.9, 44],
        [mx - 22, 7.2, mz + 10, 0xb8f4ff, 0.95, 44],
        [mx + 22, 7.2, mz - 14, 0xffe4b8, 0.9, 44],
        [mx + 22, 7.2, mz + 10, 0xffecc8, 0.9, 44]
      ]) {
        const ml = new THREE.PointLight(col, inten * Math.PI, dist, 0);
        ml.position.set(lx, ly, lz);
        ml.castShadow = false;
        ml.visible = false;
        INTERIORS_ROOT.add(ml);
        mansionStateRefs.interiorLights.push(ml);
      }

      mansionStateRefs.keyMesh = keyGroup;
      mansionStateRefs.keyLabel = keyLabel;
      mansionStateRefs.keyLight = keyLight;
      mansionStateRefs.keyPos = { x: kx, z: kz };
    }

    /* Interiores aislados de casas accesibles (room 8: casa_04, room 9: casa_08) */
    {
      worldRefs.houseInteriors = {};
      worldRefs.houseInteriorLights = {};
      for (const cfg of HOUSE_INTERIOR_DEFS) {
        const rx = cfg.worldX;
        const rz = cfg.worldZ;
        R_[cfg.roomId] = { x: rx, w: cfg.width, d: cfg.depth };

        /* Colliders interiores síncronos desplazados al cuarto aislado */
        for (let ci = 0; ci < cfg.colliders.length; ci++) {
          const c = cfg.colliders[ci];
          colliders.push([rx + c[0], rz + c[1], rx + c[2], rz + c[3]]);
        }

        const grp = new THREE.Group();
        grp.visible = false;
        INTERIORS_ROOT.add(grp);
        worldRefs.houseInteriors[cfg.roomId] = grp;

        label('SALIDA', rx, cfg.signY, rz + cfg.signZOff, 0.35, grp, false);

        const lights = [];
        for (let li = 0; li < cfg.lights.length; li++) {
          const l = cfg.lights[li];
          const pl_ = new THREE.PointLight(l.color, l.intensity * 0.85 * Math.PI, l.distance, 0);
          pl_.position.set(rx + l.x, l.y, rz + l.z);
          pl_.castShadow = false;
          pl_.visible = false;
          grp.add(pl_);
          lights.push(pl_);
        }
        worldRefs.houseInteriorLights[cfg.roomId] = lights;
      }

      const loadHouseInteriors = (tries = 0) => {
        if (typeof THREE.GLTFLoader === 'undefined') {
          if (tries < 60) setTimeout(() => loadHouseInteriors(tries + 1), 150);
          else console.warn('GLTFLoader no disponible para interiores de casas');
          return;
        }
        const loader = new THREE.GLTFLoader();
        for (const cfg of HOUSE_INTERIOR_DEFS) {
          const grp = worldRefs.houseInteriors[cfg.roomId];
          if (!grp) continue;
          loader.load(
            cfg.glb,
            gl => {
              const root = gl.scene;
              root.position.set(cfg.worldX, 0, cfg.worldZ);
              root.traverse(o => {
                if (!o.isMesh) return;
                markShared(o.geometry);
                const mats = Array.isArray(o.material) ? o.material : [o.material];
                const conv = mats.map(sm => {
                  if (!sm) return M(0xcccccc);
                  const nm = sm.name || '';
                  const hasEm = (sm.emissive && (sm.emissive.r + sm.emissive.g + sm.emissive.b > 0.05)) ||
                                /Emissive|Glow/i.test(nm);
                  if (hasEm) {
                    const emCol = (sm.emissive && (sm.emissive.r + sm.emissive.g + sm.emissive.b > 0.05))
                      ? sm.emissive.clone()
                      : (sm.color ? sm.color.clone() : new THREE.Color(0xffe8c2));
                    return markShared(new THREE.MeshBasicMaterial({ color: emCol }));
                  }
                  const isTransGlass = sm.transparent || (sm.opacity != null && sm.opacity < 0.95);
                  return markShared(new THREE.MeshLambertMaterial({
                    color: sm.color ? sm.color.clone() : new THREE.Color(0xffffff),
                    transparent: isTransGlass,
                    opacity: isTransGlass ? sm.opacity : 1.0,
                    depthWrite: !isTransGlass,
                    side: isTransGlass ? THREE.DoubleSide : (sm.side || THREE.FrontSide)
                  }));
                });
                o.material = Array.isArray(o.material) ? conv : conv[0];
                o.castShadow = false;
                o.receiveShadow = false;
              });
              grp.add(root);
              GraphicsController.markDirty();
              invalidatePerfCull();
            },
            undefined,
            err => console.warn('Error cargando ' + cfg.glb + ':', err)
          );
        }
      };
      loadHouseInteriors();
    }

    /* Plano aislado vacío (room 10: Otro Plano — futuro minijuego de zombis) */
    {
      const zpId = 10;
      const zx = 3600;
      const zz = 2000;
      const zw = 80;
      const zd = 80;
      R_[zpId] = { x: zx, w: zw, d: zd };

      colliders.push(
        [zx - zw * 0.5 - 1, zz - zd * 0.5 - 1, zx + zw * 0.5 + 1, zz - zd * 0.5],
        [zx - zw * 0.5 - 1, zz + zd * 0.5, zx + zw * 0.5 + 1, zz + zd * 0.5 + 1],
        [zx - zw * 0.5 - 1, zz - zd * 0.5, zx - zw * 0.5, zz + zd * 0.5],
        [zx + zw * 0.5, zz - zd * 0.5, zx + zw * 0.5 + 1, zz + zd * 0.5]
      );

      const grp = new THREE.Group();
      grp.visible = false;
      INTERIORS_ROOT.add(grp);
      worldRefs.zombiePlaneGroup = grp;

      const floorMesh = new THREE.Mesh(
        new THREE.PlaneGeometry(zw, zd),
        markShared(new THREE.MeshLambertMaterial({ color: 0x1e222a }))
      );
      floorMesh.rotation.x = -Math.PI / 2;
      floorMesh.position.set(zx, 0, zz);
      grp.add(floorMesh);

      const gridHelper = new THREE.GridHelper(zw, 20, 0x333c4d, 0x262c38);
      gridHelper.position.set(zx, 0.015, zz);
      grp.add(gridHelper);

      const borderMat = markShared(new THREE.MeshLambertMaterial({ color: 0x2a313e }));
      for (const [bx, bz, bw, bd] of [
        [zx, zz - zd * 0.5, zw + 0.6, 0.45],
        [zx, zz + zd * 0.5, zw + 0.6, 0.45],
        [zx - zw * 0.5, zz, 0.45, zd],
        [zx + zw * 0.5, zz, 0.45, zd]
      ]) {
        const bm = new THREE.Mesh(UNIT_BOX, borderMat);
        bm.scale.set(bw, 0.45, bd);
        bm.position.set(bx, 0.225, bz);
        grp.add(bm);
      }

      const exitZ = zz - zd * 0.5 + 1.5;
      const exitRing = new THREE.Mesh(
        new THREE.RingGeometry(0.95, 1.35, 24),
        markShared(new THREE.MeshBasicMaterial({ color: 0x00e5ff, side: THREE.DoubleSide, transparent: true, opacity: 0.78 }))
      );
      exitRing.rotation.x = -Math.PI / 2;
      exitRing.position.set(zx, 0.03, exitZ);
      grp.add(exitRing);
      label('SALIDA', zx, 2.2, exitZ - 0.3, 0.45, grp, false);

      const zHemi = new THREE.HemisphereLight(0x8899bb, 0x222630, 0.8 * Math.PI);
      zHemi.visible = false;
      grp.add(zHemi);
      const zExitLight = new THREE.PointLight(0x00e5ff, 0.9 * Math.PI, 14, 0);
      zExitLight.position.set(zx, 2.4, exitZ);
      zExitLight.visible = false;
      grp.add(zExitLight);
      worldRefs.zombiePlaneLights = [zHemi, zExitLight];
    }
  }
  _curRoot = WORLD_ROOT;
  _batching = false;
  flushBoxBatches();
  _invalidateHG();

  const applyPadVisual = pad => {
    const h = Math.max(0, pad.lift);
    pad.platGroup.position.y = pad.by + 0.22 + h;
    const showCol = h > 0.04;
    pad.outerCyl.visible = showCol;
    pad.innerCyl.visible = showCol;
    if (showCol) {
      const oh = Math.max(0.02, h * 0.58);
      pad.outerCyl.scale.set(1, oh, 1);
      pad.outerCyl.position.y = pad.by + 0.22 + oh * 0.5;
      pad.innerCyl.scale.set(1, h, 1);
      pad.innerCyl.position.y = pad.by + 0.22 + h * 0.5;
    }
    const wantCol = h > 0.35;
    if (wantCol !== pad.colActive) {
      pad.colActive = wantCol;
      for (let i = 0; i < 4; i++) pad.col[i] = wantCol ? pad.colOrig[i] : 1e5;
      _invalidateHG();
    }
  };

  const syncDealership = () => {
    const dl = worldRefs.dealership;
    if (!dl) return;
    const owned = GameState.dealership?.owned || {};
    const robbed = !!GameState.dealership?.robbed;
    for (let i = 0; i < dl.pads.length; i++) {
      const pad = dl.pads[i];
      const down = robbed || (pad.carKey && !!owned[pad.carKey]);
      pad.targetLift = down ? 0 : pad.maxLift;
      pad.lift = pad.targetLift;
      pad.lowered = down;
      pad.platGroup.rotation.y = 0;
      applyPadVisual(pad);
      if (pad.carKey) {
        const car = GameState.runtime[pad.carKey];
        if (car) {
          car._liftY = pad.lift;
          car._onLift = !down;
        }
      }
    }
    const rec = dl.receptionist;
    if (rec && rec.m) {
      rec.handsUp = false;
      rec.shot = false;
      rec.aimT = 0;
      rec.scaredT = 0;
      rec.m.position.set(rec.x, rec.baseY, rec.z);
      rec.m.rotation.set(0, rec.baseRotY, 0);
      if (rec.m.arms && rec.m.arms[0] && rec.m.arms[1]) {
        rec.m.arms[0].rotation.set(0, 0, 0);
        rec.m.arms[1].rotation.set(0, 0, 0);
      }
      if (rec.m.rig?.bones?.lowerArmL) rec.m.rig.bones.lowerArmL.rotation.set(0, 0, 0);
      if (rec.m.rig?.bones?.lowerArmR) rec.m.rig.bones.lowerArmR.rotation.set(0, 0, 0);
    }
    if (dl.padLedMat) dl.padLedMat.color.setHex(0xe8f4ff);
  };

  const lowerDealershipPad = (targetKey = 'all') => {
    const dl = worldRefs.dealership;
    if (!dl) return false;
    let triggered = false;
    for (let i = 0; i < dl.pads.length; i++) {
      const pad = dl.pads[i];
      if (targetKey === 'all' || pad.carKey === targetKey) {
        if (pad.targetLift > 0) {
          pad.targetLift = 0;
          triggered = true;
        }
      }
    }
    return triggered;
  };

  GameState.hooks = GameState.hooks || {};
  GameState.hooks.syncMansion = syncMansionVisuals;
  GameState.hooks.syncDealership = syncDealership;
  GameState.hooks.lowerDealershipPad = lowerDealershipPad;
  GameState.hooks.applyDealershipPadVisual = applyPadVisual;
  GameState.hooks.assignRandomHome = assignRandomHome;
  GameState.hooks.syncHomeMarker = syncHomeMarker;
  GameState.hooks.getHomeDoor = getHomeDoor;
  GameState.hooks.enterRoomInstant = enterRoomInstant;

  /* Linterna SpotLight (visible solo cuando se enciende la linterna para no sumar SpotLight al shader de día/sin linterna) */
  const lintLight = new THREE.SpotLight(0xfff3d0, 0, 36, Math.PI / 6, 0.45, 0);
  lintLight.castShadow = false;
  lintLight.visible = false;
  S.add(lintLight, lintLight.target);
  worldRefs.lintLight = lintLight;

  registerResetHandler(() => {
    if (worldRefs.lintLight) {
      worldRefs.lintLight.intensity = 0;
      worldRefs.lintLight.visible = false;
    }
    plight.intensity = 0;
    plight.visible = false;
    setStadiumLights(false);
    setMansionInteriorLights(false);
    setHouseInteriorActive(-1);
    setZombiePlaneActive(false);
    const gates = GameState.world.gates;
    for (let i = 0; i < gates.length; i++) {
      const g = gates[i];
      g.ang = 0;
      g.omega = 0;
      g.wasOpen = false;
      g.sndCd = 0;
      if (g.kind === 'u_garage_sectional') {
        g.prog = 0;
        g.wantOpen = false;
        g.moving = false;
        if (typeof g.applyPose === 'function') g.applyPose(0, false);
      } else if (g.pivot) {
        g.pivot.rotation.y = 0;
      }
    }
    if (worldRefs.mansion && worldRefs.mansion.evGateLedMat) {
      worldRefs.mansion.evGateLedMat.color.setHex(0xff3d00);
    }
    syncMansionVisuals();
    syncDealership();
  });

  syncMansionVisuals();
  syncDealership();

  /* Radios del mundo */
  for (const q of world.radQueue) addRadioProp(q.x, q.y, q.z, 0);
  addRadioProp(-16, FERIA_Y + 0.9, -67, 0);

  /* Graffitis, Feria, Cielo, Clima y Lomas lejanas */
  buildGraffitis();
  buildFeria(FERIA_Y);
  buildSkyAndHills();
  initWeather({ worldRefs, onSkyDirty: () => skyU() });
  _labelsTrack = false;
  skyU();

  onGraphicsApply(pf => {
    if (worldRefs.skyDome) worldRefs.skyDome.visible = !pf && GameState.G.inside !== 10;
    if (worldRefs.graffitiMesh) worldRefs.graffitiMesh.visible = !pf;
    if (worldRefs.clutterMesh && !worldRefs.clutterMesh.userData.isClutter) worldRefs.clutterMesh.visible = !pf;
    if (worldRefs.st && pf) worldRefs.st.visible = false;
    if (pf) _landmarkPoolVisible = false;
    for (let i = 0; i < _landmarkPointPool.length; i++) {
      _landmarkPointPool[i].visible = !pf;
      if (pf) _landmarkPointPool[i].intensity = 0;
    }
    updateWorldChunks(GameState.P.x, GameState.P.z, !!pf, true);
  });
}

export function updateWorld(dt) {
  const { G, time, P, LIGHT, runtime, world } = GameState;
  const PI = Math.PI;
  const a = (time.T - 6) / 12 * PI;
  const s = Math.sin(a);
  const d = Math.max(0, s);
  const k = Math.min(1, d * 3);
  const isOut = G.inside < 0;

  if (worldRefs.skyDome && worldRefs.skyDome.visible) {
    worldRefs.skyDome.position.copy(Cam.position);
  }

  const perfOn = !!GameState.O.perf;

  if (isOut) {
    updateWorldChunks(P.x, P.z, perfOn, false);
  }

  const lintOn_ = !!(LIGHT.on && ownsFlashlight());
  const plVis = isOut && lintOn_;
  if (plight.visible !== plVis) plight.visible = plVis;
  const plTargetI = plVis ? 1.7 * Math.PI : 0;
  if (plight.intensity !== plTargetI) plight.intensity = plTargetI;
  if (plVis) plight.position.set(P.x, P.y + 4, P.z);

  /* Pool compartido de 2 PointLights para landmarks (siempre visible=true; se controla solo por intensity para evitar recompilar shaders) */
  const plPoolLen = _landmarkPointPool.length;
  if (plPoolLen) {
    let best0 = null, best0D2 = Infinity;
    let best1 = null, best1D2 = Infinity;
    if (isOut && !perfOn) {
      const hyst = _landmarkPoolVisible ? 14 : 0;
      for (let i = 0; i < _landmarkPointSources.length; i++) {
        const src = _landmarkPointSources[i];
        if (src.deleted || src.intensity <= 0.001) continue;
        const dx = P.x - src.x, dz = P.z - src.z;
        const d2 = dx * dx + dz * dz;
        const rng = src.activeRange + hyst;
        if (d2 > rng * rng) continue;
        if (d2 < best0D2) {
          best1 = best0; best1D2 = best0D2;
          best0 = src; best0D2 = d2;
        } else if (d2 < best1D2) {
          best1 = src; best1D2 = d2;
        }
      }
    }
    const wantPoolVis = !!(isOut && !perfOn && best0);
    if (wantPoolVis !== _landmarkPoolVisible) {
      _landmarkPoolVisible = wantPoolVis;
      if (!wantPoolVis) {
        for (let i = 0; i < plPoolLen; i++) {
          if (_landmarkPointPool[i].intensity !== 0) _landmarkPointPool[i].intensity = 0;
        }
      }
    }
    if (wantPoolVis) {
      for (let i = 0; i < plPoolLen; i++) {
        const pl_ = _landmarkPointPool[i];
        const src = i === 0 ? best0 : best1;
        if (!src) {
          if (pl_.intensity !== 0) pl_.intensity = 0;
          continue;
        }
        pl_.position.set(src.x, src.y, src.z);
        if (pl_.userData._colorHex !== src.color) {
          pl_.userData._colorHex = src.color;
          pl_.color.setHex(src.color);
        }
        if (pl_.distance !== src.distance) pl_.distance = src.distance;
        if (pl_.decay !== src.decay) pl_.decay = src.decay;
        if (pl_.intensity !== src.intensity) pl_.intensity = src.intensity;
      }
    }
  }

  /* Clima dinámico (nubes instanciadas, lluvia y relámpagos) */
  updateWeather(dt, Cam, isOut, perfOn);
  const wx = getWeatherState();

  /* Uniforms del agua animada del Río de la Plata */
  if (worldRefs.seaWaterUniforms && isOut) {
    const wu = worldRefs.seaWaterUniforms;
    wu.uTime.value = time.elapsed || (performance.now() * 0.001);
    wu.uSkyColor.value.copy(sk);
    const useMoon = s < 0.05;
    wu.uSunDir.value.set(
      (useMoon ? -Math.cos(a) : Math.cos(a)) * 90,
      Math.max(12, Math.abs(s) * 100),
      useMoon ? -35 : 35
    ).normalize();
    if (useMoon) wu.uSunColor.value.setHex(0xb8d4ff);
    else wu.uSunColor.value.setHex(d < 0.35 ? 0xffb878 : 0xfff3d6);
    wu.uNight.value = 1 - k;
    wu.uWind.value = wx.wind;
    wu.uStorm.value = Math.min(1, wx.rain * 0.85 + wx.skyDesat * 0.25);
    if (S.fog) {
      wu.uFogColor.value.copy(S.fog.color);
      wu.uFogNear.value = S.fog.near;
      wu.uFogFar.value = S.fog.far;
    }
  }

  /* Alumbrado público funcional de Montevideo (luces reales dinámicas, charcos, halos, conos y postes derribados) */
  updateStreetlights(dt, _editorMode);
  updateViceParkingNightGlow(1 - k);
  updateTerminalCerroNightGlow(1 - k);
  updateOffroadTrafficLight();

  if ((_worldFrame++ & 3) === 0 && isOut) {
    const lbs = worldRefs.labels;
    const ds = perfOn ? 0.55 : 1;
    for (let i = 0; i < lbs.length; i++) {
      const l = lbs[i];
      const dx = l.x - P.x, dz = l.z - P.z;
      const md = l.maxDist * ds;
      const vis = dx * dx + dz * dz < md * md && FrustumCull.intersects(l.x, l.sprite.position.y, l.z, 8);
      if (l.sprite.visible !== vis) l.sprite.visible = vis;
    }
  }
  const skyDist = Math.min(270, (Cam.far || 270) * 0.88);
  SCRATCH.dv.set(Math.cos(a) * 90, s * 100, 35).normalize();

  if (worldRefs.sn) {
    worldRefs.sn.position.copy(Cam.position).addScaledVector(SCRATCH.dv, skyDist);
    worldRefs.sn.material.opacity = Math.min(1, d * 4);
    worldRefs.sn.visible = isOut && worldRefs.sn.material.opacity > 0.01;
  }
  if (worldRefs.moon) {
    worldRefs.moon.position.copy(Cam.position).addScaledVector(SCRATCH.dv, -skyDist);
    const moonElev = -SCRATCH.dv.y;
    const moonOp = Math.min(1, Math.max(0, (moonElev + 0.08) * 3.5)) * (1 - k * 0.85);
    worldRefs.moon.material.opacity = moonOp;
    worldRefs.moon.visible = isOut && moonOp > 0.01;
  }
  if (worldRefs.st && !perfOn) {
    worldRefs.st.position.copy(Cam.position);
    const stScale = Math.min(1, ((Cam.far || 290) * 0.86) / 290);
    worldRefs.st.scale.setScalar(stScale);
    const stOp = (1 - k) * (isOut ? 1 : 0);
    worldRefs.st.material.opacity = stOp;
    worldRefs.st.visible = stOp > 0.01;
  }

  if (worldRefs.lintLight) {
    const lintOn = !!(LIGHT.on && ownsFlashlight());
    if (worldRefs.lintLight.visible !== lintOn) worldRefs.lintLight.visible = lintOn;
    const targetI = lintOn ? 2.6 * Math.PI : 0;
    if (worldRefs.lintLight.intensity !== targetI) worldRefs.lintLight.intensity = targetI;
    if (lintOn) {
      const ang = P.veh ? P.veh.a : P.a;
      const fx = Math.sin(ang);
      const fz = Math.cos(ang);
      worldRefs.lintLight.position.set(P.x + fx * 0.35, P.y + 1.55 * PERSON_SCALE, P.z + fz * 0.35);
      worldRefs.lintLight.target.position.set(P.x + fx * 14, P.y + 0.85 * PERSON_SCALE, P.z + fz * 14);
      worldRefs.lintLight.target.updateMatrixWorld();
    }
  }

  if (isOut && !perfOn && worldRefs.dealershipStar) {
    const dxS = P.x - DEAL_X, dzS = P.z - DEAL_Z;
    if (dxS * dxS + dzS * dzS < 100 * 100) {
      worldRefs.dealershipStar.rotation.y += dt * 0.48;
    }
  }

  /* Concesionaria: cilindros hidráulicos, rotación de autos elevados y recepcionista */
  if (isOut && worldRefs.dealership) {
    const dl = worldRefs.dealership;
    const dDeal = Math.hypot(P.x - dl.cx, P.z - dl.cz);
    const applyVis = GameState.hooks?.applyDealershipPadVisual;
    const liftSpeed = dl.maxLift / 4.5;

    if (GameState.dealership && GameState.dealership.alarmT > 0) {
      GameState.dealership.alarmT = Math.max(0, GameState.dealership.alarmT - dt);
      const flash = Math.sin(time.last * 0.018) > 0;
      if (dl.padLedMat) dl.padLedMat.color.setHex(GameState.dealership.alarmT > 0 ? (flash ? 0xff2a2a : 0xffb300) : 0xe8f4ff);
    }

    for (let i = 0; i < dl.pads.length; i++) {
      const pad = dl.pads[i];
      if (pad.lift > pad.targetLift) {
        pad.lift = Math.max(pad.targetLift, pad.lift - liftSpeed * dt);
        if (applyVis) applyVis(pad);
        if (pad.lift <= 0.01) {
          pad.lift = 0;
          pad.lowered = true;
          if (applyVis) applyVis(pad);
        }
      }
      if (pad.carKey) {
        const car = GameState.runtime[pad.carKey];
        if (car) {
          if (!pad.lowered) {
            car._liftY = pad.lift;
            car._onLift = true;
            car.x = pad.wx;
            car.z = pad.wz;
            car.v = 0;
            car.vx = 0;
            car.vz = 0;
            if (pad.lift > 0.35 && dDeal < 85) {
              const rotStep = dt * 0.35 * Math.min(1, (pad.lift - 0.35) / 1.0);
              car.a += rotStep;
              pad.platGroup.rotation.y += rotStep;
            }
          } else if (car._onLift || car._liftY) {
            car._liftY = 0;
            car._onLift = false;
          }
        }
      } else if (pad.lift > 0.35 && dDeal < 85) {
        pad.platGroup.rotation.y += dt * 0.35 * Math.min(1, (pad.lift - 0.35) / 1.0);
      }
    }

    const rec = dl.receptionist;
    if (rec && rec.m) {
      if ((rec.handsUp || rec.shot) && dDeal > 36) {
        rec.handsUp = false;
        rec.shot = false;
        rec.aimT = 0;
        rec.m.position.y = rec.baseY;
        rec.m.rotation.y = rec.baseRotY;
      }
      const armL = rec.m.arms && rec.m.arms[0];
      const armR = rec.m.arms && rec.m.arms[1];
      const lowL = rec.m.rig?.bones?.lowerArmL;
      const lowR = rec.m.rig?.bones?.lowerArmR;
      const kArm = 1 - Math.exp(-8 * dt);
      if (rec.shot) {
        rec.m.position.y += ((rec.baseY - 0.52) - rec.m.position.y) * kArm;
        if (armL && armR) {
          armL.rotation.x += (-2.35 - armL.rotation.x) * kArm;
          armR.rotation.x += (-2.35 - armR.rotation.x) * kArm;
          armL.rotation.z += (-0.45 - armL.rotation.z) * kArm;
          armR.rotation.z += (0.45 - armR.rotation.z) * kArm;
        }
        if (lowL && lowR) {
          lowL.rotation.x += (-1.1 - lowL.rotation.x) * kArm;
          lowR.rotation.x += (-1.1 - lowR.rotation.x) * kArm;
        }
      } else if (rec.handsUp) {
        const tremble = Math.sin(time.last * 0.028) * 0.06;
        const angToP = Math.atan2(P.x - rec.x, P.z - rec.z);
        rec.m.rotation.y = angToP;
        rec.m.position.y += (rec.baseY - rec.m.position.y) * kArm;
        if (armL && armR) {
          armL.rotation.x += (-2.85 + tremble - armL.rotation.x) * kArm;
          armR.rotation.x += (-2.85 - tremble - armR.rotation.x) * kArm;
          armL.rotation.z += (0.32 - armL.rotation.z) * kArm;
          armR.rotation.z += (-0.32 - armR.rotation.z) * kArm;
        }
        if (lowL && lowR) {
          lowL.rotation.x += (-0.28 - lowL.rotation.x) * kArm;
          lowR.rotation.x += (-0.28 - lowR.rotation.x) * kArm;
        }
      } else {
        rec.m.position.y += (rec.baseY - rec.m.position.y) * kArm;
        rec.m.rotation.y += (rec.baseRotY - rec.m.rotation.y) * kArm;
        if (armL && armR) {
          armL.rotation.x += (0 - armL.rotation.x) * kArm;
          armR.rotation.x += (0 - armR.rotation.x) * kArm;
          armL.rotation.z += (0 - armL.rotation.z) * kArm;
          armR.rotation.z += (0 - armR.rotation.z) * kArm;
        }
        if (lowL && lowR) {
          lowL.rotation.x += (0 - lowL.rotation.x) * kArm;
          lowR.rotation.x += (0 - lowR.rotation.x) * kArm;
        }
      }
      if (rec.lb) rec.lb.visible = !rec.shot && dDeal < 26;
    }
  }
  if (isOut && worldRefs.lighthouseBeacon) {
    const pulse = 1.0 + 0.32 * Math.sin(time.last * 0.0045) * (1 - k * 0.6);
    worldRefs.lighthouseBeacon.scale.setScalar(1.35 * pulse);
  }
  if (isOut && worldRefs.uHouse) {
    const uh = worldRefs.uHouse;
    if (uh.patioLightSrc) {
      /* Luz cálida del quincho/pérgola que enciende automáticamente al caer el sol */
      const nightK = Math.max(0, Math.min(1, 1 - k * 1.15));
      uh.patioLightSrc.intensity = nightK > 0.08 ? 3.2 * nightK : 0;
    }
    if (uh.poolWater && !perfOn) {
      uh.poolWater.position.y = Math.sin(time.last * 0.0022) * 0.006;
    }
  }

  if (G.inside === 6 && worldRefs.mansion && worldRefs.mansion.keyMesh && worldRefs.mansion.keyMesh.visible) {
    const km = worldRefs.mansion.keyMesh;
    const t = time.last * 0.0025;
    km.rotation.y = t;
    km.position.y = 2.15 + Math.sin(t * 1.4) * 0.12;
  }

  const on = fAct();
  if (on !== !!runtime.fOn) fSet(on);
  if (on && runtime.fNote !== time.dayN && time.T >= 8.02) {
    runtime.fNote = time.dayN;
    _sms('Vecinos de Casabó', '🛍 Hoy hay feria en la plaza: ropa, comida y cosas usadas a precios bajos. Abierta de 8 a 14 hs.');
  }
  if (runtime.fOn) {
    const t = time.last * 0.001;
    const fs = world.fs;
    const maxFeriaD2 = perfOn ? 60 * 60 : 95 * 95;
    for (let i = 0; i < fs.length; i++) {
      const s = fs[i];
      const dxF = P.x - s.fx, dzF = P.z - s.fz;
      const dSqF = dxF * dxF + dzF * dzF;
      const visF = isOut && dSqF < maxFeriaD2;
      if (s.npc.visible !== visF) s.npc.visible = visF;
      if (dSqF < 196) {
        s.npc.rotation.y = s.by + Math.sin(t + i) * 0.15;
        s.npc.arms[1].rotation.x = -1.2 * Math.max(0, Math.sin(t * 2 + i));
        if (s.npc.rig?.bones?.lowerArmR) s.npc.rig.bones.lowerArmR.rotation.x = -0.35;
      }
    }
  }
}

export function spawnCustomWorldObject(spec) {
  if (!_worldObjectFactory || !spec || !spec.id) return null;
  const existing = GameState.world.editableObjectMap?.get(spec.id);
  if (existing) {
    existing.applyTransform(
      +spec.x || 0,
      +spec.z || 0,
      +spec.dy || 0,
      +spec.rotY || 0,
      +spec.scale || 1,
      false
    );
    return existing;
  }
  return _worldObjectFactory(spec);
}

export function removeCustomWorldObject(id) {
  const map = GameState.world.editableObjectMap;
  if (!map) return false;
  const rec = map.get(id);
  if (!rec) return false;
  if (rec.group) {
    const cIdx = _landmarkCullList.findIndex(e => e.outer === rec.group || e.id === id);
    if (cIdx >= 0) _landmarkCullList.splice(cIdx, 1);
    const vLights = rec.group.userData && rec.group.userData._virtualLights;
    if (vLights && vLights.length) {
      for (let i = 0; i < vLights.length; i++) {
        const vi = _landmarkPointSources.indexOf(vLights[i]);
        if (vi >= 0) _landmarkPointSources.splice(vi, 1);
      }
    }
    disposeObj(rec.group);
    worldRefs.editableObjectGroups.delete(id);
  } else if (rec.applyTransform) {
    rec.applyTransform(rec.x, rec.z, rec.dy, rec.rotY, rec.scale, true);
  }
  map.delete(id);
  const arr = GameState.world.editableObjects;
  const idx = arr.indexOf(rec);
  if (idx >= 0) arr.splice(idx, 1);
  GraphicsController.markDirty();
  invalidatePerfCull();
  return true;
}

/* Versiones WebGPU (TSL) de los shaders de cielo y agua. Reemplazan cada uniform por un nodo con el mismo .value */
function toNodes(u) {
  for (const k in u) u[k] = globalThis.TSL.uniform(u[k].value);
  return u;
}

function skyNodeMaterial(u) {
  const { positionLocal, mix, pow, clamp, max, dot, abs, step, vec3, vec4, float } = globalThis.TSL;
  toNodes(u);
  const dir = positionLocal.normalize();
  const h = dir.y;
  const up = mix(u.uHorizonColor, u.uTopColor, pow(clamp(h, 0, 1), 0.55));
  const down = mix(u.uHorizonColor, u.uGroundColor, clamp(h.mul(-4), 0, 1));
  const glow = pow(max(dot(dir, u.uSunDir.normalize()), 0), 5)
    .mul(float(1).sub(clamp(abs(h).mul(2.5), 0, 1))).mul(u.uSunGlow);
  const col = mix(down, up, step(0, h)).add(vec3(1, 0.48, 0.22).mul(glow));
  const m = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false });
  m.colorNode = vec4(col, 1);
  return m;
}

function seaNodeMaterial(u) {
  const { positionWorld, cameraPosition, sin, cos, mix, pow, clamp, max, dot, exp, smoothstep, length, vec3, float } = globalThis.TSL;
  toNodes(u);
  const p = positionWorld.xz;
  const t = u.uTime.mul(u.uWind.mul(1.15).add(0.85));
  const w1 = sin(p.x.mul(0.17).add(p.y.mul(0.11)).add(t.mul(1.65)));
  const w2 = cos(p.x.mul(0.09).sub(p.y.mul(0.21)).add(t.mul(1.25)));
  const w3 = sin(p.x.sub(p.y).mul(0.31).sub(t.mul(2.15))).mul(0.55);
  const w4 = cos(p.x.mul(0.42).add(p.y.mul(0.36)).add(t.mul(2.7))).mul(0.35);
  const amp = u.uWind.mul(0.055).add(0.045);
  const nrm = vec3(
    w1.mul(0.6).add(w3.mul(0.7)).add(w4.mul(0.4)).mul(amp),
    1,
    w2.mul(0.65).sub(w3.mul(0.55)).add(w4.mul(0.45)).mul(amp)
  ).normalize();
  const viewDir = cameraPosition.sub(positionWorld).normalize();
  const fresnel = pow(float(1).sub(max(dot(nrm, viewDir), 0)), 3.2);
  const crest = clamp(w1.add(w2).mul(0.25).add(0.5), 0, 1);
  let water = mix(vec3(0.11, 0.27, 0.34), vec3(0.22, 0.44, 0.50), crest.mul(0.65));
  water = mix(water, vec3(0.10, 0.15, 0.20), u.uStorm.mul(0.62));
  water = mix(water, vec3(0.02, 0.05, 0.11), u.uNight.mul(0.86));
  let col = mix(water, u.uSkyColor.mul(float(0.92).sub(u.uStorm.mul(0.22))), clamp(fresnel.mul(0.68).add(0.16), 0, 0.85));
  const halfV = u.uSunDir.normalize().add(viewDir).normalize();
  const spec = pow(max(dot(nrm, halfV), 0), mix(72, 36, u.uWind));
  const strength = mix(1.15, 0.42, u.uNight).mul(float(1).sub(u.uStorm.mul(0.75)));
  col = col.add(u.uSunColor.mul(spec).mul(strength));
  const d = p.y.sub(558).div(16);
  const shore = exp(d.mul(d).negate()).mul(smoothstep(-140, -40, p.x)).mul(float(1).sub(smoothstep(420, 520, p.x)));
  const wave = smoothstep(0.45, 0.92, sin(p.y.mul(0.38).sub(t.mul(2.2)).add(w1.mul(1.4))).mul(0.5).add(0.5));
  const foam = shore.mul(wave).mul(u.uWind.mul(0.28).add(0.38)).mul(float(1).sub(u.uNight.mul(0.45)));
  col = mix(col, vec3(0.86, 0.93, 0.96), clamp(foam, 0, 0.55));
  const fogF = smoothstep(u.uFogNear, u.uFogFar, length(cameraPosition.sub(positionWorld)));
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false });
  m.colorNode = mix(col, u.uFogColor, fogF);
  m.opacityNode = clamp(fresnel.mul(0.13).add(foam.mul(0.12)).add(0.84), 0.82, 0.97);
  return m;
}
