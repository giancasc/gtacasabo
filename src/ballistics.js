/* ===== src/ballistics.js — Motor balístico 3D físico, raycast espacial, impactos por material, decals, casquillos y daño vehicular ===== */
import { GameState, PERSON_SCALE, cl, rnd, pick, registerResetHandler } from './state.js';
import { S, Cam, WORLD_ROOT, INTERIORS_ROOT, W2, markShared } from './graphics.js';
import { onSlab, queryRoad, worldRefs } from './world.js';
import { RagdollSystem, testCapsuleVsHumanoid } from './ragdoll.js';
import { getRemotePlayersForCombat, reportHitRemotePlayer } from './multiplayer.js';

/* ---------- Especificaciones balísticas por arma ---------- */
export const BALLISTICS_SPEC = {
  pist: {
    name: 'Glock',
    speed: 155,
    gravity: 9.8,
    maxRange: 72,
    pellets: 1,
    baseDmg: 42,
    headKill: true,
    bossHeadMul: 2.0,
    spreadBase: 0.0014,
    spreadAdsMul: 0.25,
    bloomPerShot: 0.009,
    bloomMax: 0.045,
    bloomDecay: 5.8,
    recoilPitch: 0.014,
    recoilYaw: 0.0022,
    recoilDrift: 0.0009,
    recoilHold: 0.07,
    recoilSnap: 32,
    recoilReturn: 10.5,
    recoilMaxPitch: 0.065,
    recoilMaxYaw: 0.020,
    recoilAdsMul: 0.62,
    shakeAdd: 0.040,
    impulse: 12.0,
    tracerLen: 1.55,
    tracerRad: 0.026,
    tracerColor: 0xffe484,
    tracerOpacity: 0.88,
    casingType: 'brass',
    silenced: false,
    vehDmg: 9
  },
  esc: {
    name: 'Escopeta',
    speed: 125,
    gravity: 11.5,
    maxRange: 34,
    pellets: 8,
    baseDmg: 28,
    falloffStart: 10,
    headKill: true,
    bossHeadMul: 1.75,
    spreadBase: 0.044,
    spreadAdsMul: 0.72,
    bloomPerShot: 0.022,
    bloomMax: 0.064,
    bloomDecay: 3.8,
    recoilPitch: 0.036,
    recoilYaw: 0.0045,
    recoilDrift: 0.0020,
    recoilHold: 0.10,
    recoilSnap: 26,
    recoilReturn: 7.2,
    recoilMaxPitch: 0.095,
    recoilMaxYaw: 0.026,
    recoilAdsMul: 0.68,
    shakeAdd: 0.15,
    impulse: 5.4,
    tracerLen: 1.15,
    tracerRad: 0.022,
    tracerColor: 0xffd26a,
    tracerOpacity: 0.82,
    casingType: 'shell',
    silenced: false,
    vehDmg: 5.2
  },
  smg: {
    name: 'Uzi Silenciada',
    speed: 142,
    gravity: 10.0,
    maxRange: 56,
    pellets: 1,
    baseDmg: 30,
    headKill: true,
    bossHeadMul: 1.9,
    spreadBase: 0.0024,
    spreadAdsMul: 0.35,
    bloomPerShot: 0.0075,
    bloomMax: 0.056,
    bloomDecay: 5.5,
    recoilPitch: 0.0068,
    recoilYaw: 0.0024,
    recoilDrift: 0.0008,
    recoilHold: 0.14,
    recoilSnap: 28,
    recoilReturn: 10.5,
    recoilMaxPitch: 0.070,
    recoilMaxYaw: 0.024,
    recoilAdsMul: 0.62,
    shakeAdd: 0.022,
    impulse: 9.2,
    tracerLen: 0.95,
    tracerRad: 0.018,
    tracerColor: 0xe6d6aa,
    tracerOpacity: 0.42,
    casingType: 'brass',
    silenced: true,
    vehDmg: 6.5
  },
  ak: {
    name: 'AK-47 Silenciada',
    speed: 205,
    gravity: 8.4,
    maxRange: 92,
    pellets: 1,
    baseDmg: 58,
    headKill: true,
    bossHeadMul: 2.0,
    spreadBase: 0.001,
    spreadAdsMul: 0.22,
    bloomPerShot: 0.0085,
    bloomMax: 0.048,
    bloomDecay: 5.4,
    recoilPitch: 0.010,
    recoilYaw: 0.0020,
    recoilDrift: 0.0012,
    recoilHold: 0.17,
    recoilSnap: 24,
    recoilReturn: 8.8,
    recoilMaxPitch: 0.080,
    recoilMaxYaw: 0.026,
    recoilAdsMul: 0.58,
    shakeAdd: 0.035,
    impulse: 15.2,
    tracerLen: 1.4,
    tracerRad: 0.021,
    tracerColor: 0xf0deb0,
    tracerOpacity: 0.52,
    casingType: 'rifle',
    silenced: true,
    vehDmg: 12.5
  },
  cop_pist: {
    name: 'Pistola Policial',
    speed: 112,
    gravity: 9.8,
    maxRange: 58,
    pellets: 1,
    baseDmg: 9,
    headKill: false,
    bossHeadMul: 1.5,
    spreadBase: 0.032,
    spreadAdsMul: 1.0,
    bloomPerShot: 0,
    bloomMax: 0.05,
    bloomDecay: 4.0,
    recoilPitch: 0,
    recoilYaw: 0,
    impulse: 8.5,
    tracerLen: 1.65,
    tracerRad: 0.026,
    tracerColor: 0xffb347,
    tracerOpacity: 0.9,
    casingType: null,
    silenced: false,
    vehDmg: 7
  },
  vendor_esc: {
    name: 'Escopeta Armería',
    speed: 118,
    gravity: 11.2,
    maxRange: 30,
    pellets: 1,
    baseDmg: 6,
    falloffStart: 9,
    headKill: false,
    bossHeadMul: 1.4,
    spreadBase: 0.055,
    spreadAdsMul: 1.0,
    bloomPerShot: 0,
    bloomMax: 0.08,
    bloomDecay: 4.0,
    recoilPitch: 0,
    recoilYaw: 0,
    impulse: 6.5,
    tracerLen: 1.1,
    tracerRad: 0.022,
    tracerColor: 0xffc14d,
    tracerOpacity: 0.85,
    casingType: null,
    silenced: false,
    vehDmg: 5.5
  }
};

/* ---------- Estado interno de bloom, recoil, hitmarker y callbacks ---------- */
const _deps = {
  getLooseOfficers: () => [],
  onHitHumanoid: null,
  onHitPlayer: null,
  onHitReceptionist: null,
  onHitArmoryVendor: null,
  onVehicleExplosion: null,
  spawnSparks: null,
  spawnBlood: null,
  onImpactSound: null,
  onExplosionSound: null,
  onHitmarkerSound: null,
  say: null,
  reportCrime: null,
  isTouch: () => false
};

const _recoilState = {
  bloom: 0,
  targetPitch: 0,
  targetYaw: 0,
  appliedPitch: 0,
  appliedYaw: 0,
  holdT: 0,
  burstCount: 0,
  driftSign: 1,
  lastCamPitch: 0,
  lastCamYaw: 0,
  lastTrackingValid: false,
  hitmarkerT: 0,
  hitmarkerHead: false,
  aimPoint: new THREE.Vector3(),
  aimHasLock: false,
  aimTargetKind: null,
  aimTargetRef: null,
  aimDist: 60
};

/* ---------- Vectores y objetos scratch (cero alocaciones por frame) ---------- */
const _v0 = new THREE.Vector3();
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _right = new THREE.Vector3();
const _up = new THREE.Vector3();
const _nrm = new THREE.Vector3();
const _camPos = new THREE.Vector3();
const _camDir = new THREE.Vector3();
const _locP0 = new THREE.Vector3();
const _locP1 = new THREE.Vector3();
const _locDir = new THREE.Vector3();
const _locNrm = new THREE.Vector3();
const _worldUp = new THREE.Vector3(0, 1, 0);
const _zAxis = new THREE.Vector3(0, 0, 1);
const _m4 = new THREE.Matrix4();
const _m4Inv = new THREE.Matrix4();
const _m3 = new THREE.Matrix3();
const _q0 = new THREE.Quaternion();
const _q1 = new THREE.Quaternion();
const _ray = new THREE.Ray();
const _raycaster = new THREE.Raycaster();
const _box3 = new THREE.Box3();
const _hitBoxPt = new THREE.Vector3();
const _capHit = { hit: false, s: 1, zone: 'chest', nodeA: 3, nodeB: 3, segT: 0, pointX: 0, pointY: 0, pointZ: 0 };
const _proxyMesh = new THREE.Mesh();
_proxyMesh.matrixAutoUpdate = false;

/* ---------- Utilidades geométricas rápidas ---------- */
function rayAABB(ox, oy, oz, dx, dy, dz, minX, minY, minZ, maxX, maxY, maxZ, maxT, outNormal) {
  let tmin = 0;
  let tmax = maxT;
  let hitAxis = -1;
  let hitSign = 0;

  // X
  if (Math.abs(dx) < 1e-8) {
    if (ox < minX || ox > maxX) return -1;
  } else {
    const inv = 1 / dx;
    let t1 = (minX - ox) * inv;
    let t2 = (maxX - ox) * inv;
    let sgn = -1;
    if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; sgn = 1; }
    if (t1 > tmin) { tmin = t1; hitAxis = 0; hitSign = sgn; }
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return -1;
  }

  // Y
  if (Math.abs(dy) < 1e-8) {
    if (oy < minY || oy > maxY) return -1;
  } else {
    const inv = 1 / dy;
    let t1 = (minY - oy) * inv;
    let t2 = (maxY - oy) * inv;
    let sgn = -1;
    if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; sgn = 1; }
    if (t1 > tmin) { tmin = t1; hitAxis = 1; hitSign = sgn; }
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return -1;
  }

  // Z
  if (Math.abs(dz) < 1e-8) {
    if (oz < minZ || oz > maxZ) return -1;
  } else {
    const inv = 1 / dz;
    let t1 = (minZ - oz) * inv;
    let t2 = (maxZ - oz) * inv;
    let sgn = -1;
    if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; sgn = 1; }
    if (t1 > tmin) { tmin = t1; hitAxis = 2; hitSign = sgn; }
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return -1;
  }

  if (tmin < 0 || tmin > maxT) return -1;
  if (outNormal) {
    if (hitAxis === 0) outNormal.set(hitSign, 0, 0);
    else if (hitAxis === 1) outNormal.set(0, hitSign, 0);
    else if (hitAxis === 2) outNormal.set(0, 0, hitSign);
    else outNormal.set(-dx, -dy, -dz).normalize();
  }
  return tmin;
}

function raySphere(ox, oy, oz, dx, dy, dz, cx, cy, cz, r, maxT) {
  const fx = ox - cx, fy = oy - cy, fz = oz - cz;
  const b = fx * dx + fy * dy + fz * dz;
  const c = fx * fx + fy * fy + fz * fz - r * r;
  if (c <= 0) return 0;
  if (b > 0) return -1;
  const disc = b * b - c;
  if (disc < 0) return -1;
  const t = -b - Math.sqrt(disc);
  return (t >= 0 && t <= maxT) ? t : -1;
}

function classifyMaterial(mat) {
  const m = Array.isArray(mat) ? mat[0] : mat;
  if (!m) return 'concrete';
  const name = (m.name || '').toLowerCase();
  if (
    /glass|window|vidrio|crystal|mirror/.test(name) ||
    (m.transparent && (m.opacity == null || m.opacity < 0.85)) ||
    (m.userData && m.userData.nc)
  ) {
    return 'glass';
  }
  if (/metal|steel|iron|chrome|alum|gate|rail|lamp|car|hood|roof_metal|tin/.test(name)) return 'metal';
  if (/wood|plank|crate|door|bark|tree|fence/.test(name)) return 'wood';
  if (/grass|dirt|sand|soil|ground|foliage|leaf/.test(name)) return 'dirt';
  return 'concrete';
}

/* ---------- Índice espacial 3D para geometría estática (WORLD_ROOT & INTERIORS_ROOT) ---------- */
const CELL_SIZE = 22;
function cellKey(cx, cz) {
  return ((cx + 256) << 12) | (cz + 256);
}

function createSpatialIndex() {
  return {
    grid: new Map(),
    entries: [],
    childCount: -1,
    houseCount: -1,
    stamp: 0
  };
}

const _extIndex = createSpatialIndex();
const _intIndex = createSpatialIndex();

function isIgnoredStaticObject(obj) {
  if (!obj) return true;
  if (obj === W2) return true;
  if (obj === worldRefs.skyDome || obj === worldRefs.sn || obj === worldRefs.moon || obj === worldRefs.st) return true;
  if (obj === worldRefs.terrain || obj === worldRefs.road || obj === worldRefs.graffitiMesh) return true;
  if (worldRefs.cls && worldRefs.cls.indexOf(obj) >= 0) return true;
  if (obj.isSprite || obj.isPoints || obj.isLight || obj.isLine || obj.isSkinnedMesh) return true;
  return false;
}

function addEntryToGrid(index, entry) {
  const idx = index.entries.length;
  index.entries.push(entry);
  const x0 = Math.floor(entry.minX / CELL_SIZE);
  const x1 = Math.floor(entry.maxX / CELL_SIZE);
  const z0 = Math.floor(entry.minZ / CELL_SIZE);
  const z1 = Math.floor(entry.maxZ / CELL_SIZE);
  for (let cx = x0; cx <= x1; cx++) {
    for (let cz = z0; cz <= z1; cz++) {
      const k = cellKey(cx, cz);
      let arr = index.grid.get(k);
      if (!arr) {
        arr = [];
        index.grid.set(k, arr);
      }
      arr.push(idx);
    }
  }
}

function rebuildSpatialIndex(index, root, isInterior) {
  index.grid.clear();
  index.entries.length = 0;

  /* Recolectar referencias de vehículos/cajas/NPCs dinámicos para excluirlos del índice estático */
  const dynamicRoots = new Set();
  const world = GameState.world;
  if (!isInterior) {
    dynamicRoots.add(W2);
    for (let i = 0; i < world.vehs.length; i++) if (world.vehs[i].m) dynamicRoots.add(world.vehs[i].m);
    for (let i = 0; i < world.crates.length; i++) if (world.crates[i].m) dynamicRoots.add(world.crates[i].m);
    for (let i = 0; i < world.cops.length; i++) {
      if (world.cops[i].m) dynamicRoots.add(world.cops[i].m);
      if (world.cops[i].of && world.cops[i].of.m) dynamicRoots.add(world.cops[i].of.m);
    }
    if (worldRefs.dealership && worldRefs.dealership.receptionist && worldRefs.dealership.receptionist.m) {
      dynamicRoots.add(worldRefs.dealership.receptionist.m);
    }
    if (worldRefs.armory && worldRefs.armory.vendor && worldRefs.armory.vendor.m) {
      dynamicRoots.add(worldRefs.armory.vendor.m);
    }
    for (let i = 0; i < world.gates.length; i++) {
      if (world.gates[i].m) dynamicRoots.add(world.gates[i].m);
    }
  }

  root.updateMatrixWorld(true);
  const tmpMat = new THREE.Matrix4();
  const tmpBox = new THREE.Box3();
  const tmpPos = new THREE.Vector3();
  const tmpQuat = new THREE.Quaternion();
  const tmpScale = new THREE.Vector3();

  const walk = (obj) => {
    if (!obj || (!obj.visible && !(obj.userData && obj.userData.isSpatialChunk)) || dynamicRoots.has(obj) || isIgnoredStaticObject(obj)) return;
    if (obj.userData && (obj.userData.isDecal || obj.userData.isBallisticFx || obj.userData.ignoreBullets)) return;

    if (obj.isInstancedMesh && obj.geometry && obj.count > 0) {
      const geo = obj.geometry;
      if (!geo.boundingBox) geo.computeBoundingBox();
      const baseBox = geo.boundingBox;
      if (!baseBox) return;

      /* Comprobar si es un cubo unitario (UNIT_BOX) para colisión OBB analítica ultrarrápida */
      const isUnitBox = geo.type === 'BoxGeometry' &&
        Math.abs((baseBox.max.x - baseBox.min.x) - 1) < 0.02 &&
        Math.abs((baseBox.max.y - baseBox.min.y) - 1) < 0.02 &&
        Math.abs((baseBox.max.z - baseBox.min.z) - 1) < 0.02;
      const matType = classifyMaterial(obj.material);

      for (let i = 0; i < obj.count; i++) {
        obj.getMatrixAt(i, tmpMat);
        tmpMat.premultiply(obj.matrixWorld);
        tmpBox.copy(baseBox).applyMatrix4(tmpMat);
        if (!Number.isFinite(tmpBox.min.x) || tmpBox.max.y < -15) continue;
        /* Ignorar objetos gigantes de fondo (cielo/mar/plano exterior) */
        const spanX = tmpBox.max.x - tmpBox.min.x;
        const spanZ = tmpBox.max.z - tmpBox.min.z;
        if (spanX > 220 || spanZ > 220) continue;

        if (isUnitBox) {
          tmpMat.decompose(tmpPos, tmpQuat, tmpScale);
          const isAxisAligned = Math.abs(tmpQuat.x) < 1e-4 && Math.abs(tmpQuat.y) < 1e-4 && Math.abs(tmpQuat.z) < 1e-4;
          if (isAxisAligned) {
            addEntryToGrid(index, {
              kind: 'aabb',
              minX: tmpBox.min.x, minY: tmpBox.min.y, minZ: tmpBox.min.z,
              maxX: tmpBox.max.x, maxY: tmpBox.max.y, maxZ: tmpBox.max.z,
              matType,
              stamp: 0
            });
          } else {
            const invMat = tmpMat.clone().invert();
            addEntryToGrid(index, {
              kind: 'obb',
              minX: tmpBox.min.x, minY: tmpBox.min.y, minZ: tmpBox.min.z,
              maxX: tmpBox.max.x, maxY: tmpBox.max.y, maxZ: tmpBox.max.z,
              matWorld: tmpMat.clone(),
              invMat,
              hx: 0.5, hy: 0.5, hz: 0.5,
              matType,
              stamp: 0
            });
          }
        } else {
          const invMat = tmpMat.clone().invert();
          addEntryToGrid(index, {
            kind: 'instMesh',
            mesh: obj,
            minX: tmpBox.min.x, minY: tmpBox.min.y, minZ: tmpBox.min.z,
            maxX: tmpBox.max.x, maxY: tmpBox.max.y, maxZ: tmpBox.max.z,
            matWorld: tmpMat.clone(),
            invMat,
            matType,
            stamp: 0
          });
        }
      }
      return;
    }

    if (obj.isMesh && obj.geometry) {
      const geo = obj.geometry;
      if (!geo.boundingBox) geo.computeBoundingBox();
      if (geo.boundingBox) {
        tmpBox.copy(geo.boundingBox).applyMatrix4(obj.matrixWorld);
        const spanX = tmpBox.max.x - tmpBox.min.x;
        const spanZ = tmpBox.max.z - tmpBox.min.z;
        /* Excluir mar / plano lejano / cielo gigante, mantener edificios, armeria, concesionaria, interiores */
        if (Number.isFinite(tmpBox.min.x) && spanX < 180 && spanZ < 180 && tmpBox.max.y > -10) {
          addEntryToGrid(index, {
            kind: 'mesh',
            mesh: obj,
            minX: tmpBox.min.x, minY: tmpBox.min.y, minZ: tmpBox.min.z,
            maxX: tmpBox.max.x, maxY: tmpBox.max.y, maxZ: tmpBox.max.z,
            matType: classifyMaterial(obj.material),
            stamp: 0
          });
        }
      }
    }

    const ch = obj.children;
    for (let i = 0; i < ch.length; i++) walk(ch[i]);
  };

  walk(root);
  index.childCount = root.children.length;
  index.houseCount = (worldRefs.houseInstancedMeshes ? worldRefs.houseInstancedMeshes.length : 0)
    + (worldRefs.treeInstancedMeshes ? worldRefs.treeInstancedMeshes.length : 0);
}

function ensureSpatialIndex(isInterior) {
  if (isInterior) {
    if (_intIndex.childCount !== INTERIORS_ROOT.children.length) {
      rebuildSpatialIndex(_intIndex, INTERIORS_ROOT, true);
    }
    return _intIndex;
  }
  const hc = (worldRefs.houseInstancedMeshes ? worldRefs.houseInstancedMeshes.length : 0)
    + (worldRefs.treeInstancedMeshes ? worldRefs.treeInstancedMeshes.length : 0);
  if (_extIndex.childCount !== WORLD_ROOT.children.length || _extIndex.houseCount !== hc) {
    rebuildSpatialIndex(_extIndex, WORLD_ROOT, false);
  }
  return _extIndex;
}

export function invalidateBallisticsIndex() {
  _extIndex.childCount = -1;
  _intIndex.childCount = -1;
}

/* ---------- Raycast contra el mundo estático (edificios, casas GLB, terreno, portones) ---------- */
function raycastStaticWorld(ox, oy, oz, dx, dy, dz, maxD, isInterior, outHit) {
  let bestT = maxD;
  let found = false;

  const index = ensureSpatialIndex(isInterior);
  const stamp = ++index.stamp;

  /* Recorrer celdas tocadas por el rayo usando DDA 2D simple */
  const x0 = ox, z0 = oz;
  const x1 = ox + dx * maxD, z1 = oz + dz * maxD;
  const cxMin = Math.floor(Math.min(x0, x1) / CELL_SIZE);
  const cxMax = Math.floor(Math.max(x0, x1) / CELL_SIZE);
  const czMin = Math.floor(Math.min(z0, z1) / CELL_SIZE);
  const czMax = Math.floor(Math.max(z0, z1) / CELL_SIZE);

  /* Si el segmento es largo (raycast de cámara), marchamos a lo largo de la línea en pasos de CELL_SIZE*0.75 */
  const cellSpan = (cxMax - cxMin + 1) * (czMax - czMin + 1);
  const testCell = (cx, cz) => {
    const arr = index.grid.get(cellKey(cx, cz));
    if (!arr) return;
    for (let k = 0; k < arr.length; k++) {
      const e = index.entries[arr[k]];
      if (e.stamp === stamp) continue;
      e.stamp = stamp;

      /* Descarte ultrarrápido contra AABB mundial */
      const boxT = rayAABB(ox, oy, oz, dx, dy, dz, e.minX, e.minY, e.minZ, e.maxX, e.maxY, e.maxZ, bestT, _nrm);
      if (boxT < 0 || boxT >= bestT) continue;

      if (e.kind === 'aabb') {
        bestT = boxT;
        found = true;
        outHit.t = boxT;
        outHit.px = ox + dx * boxT;
        outHit.py = oy + dy * boxT;
        outHit.pz = oz + dz * boxT;
        outHit.nx = _nrm.x;
        outHit.ny = _nrm.y;
        outHit.nz = _nrm.z;
        outHit.matType = e.matType;
        outHit.mesh = null;
      } else if (e.kind === 'obb') {
        _locP0.set(ox, oy, oz).applyMatrix4(e.invMat);
        _locP1.set(ox + dx * bestT, oy + dy * bestT, oz + dz * bestT).applyMatrix4(e.invMat);
        _locDir.subVectors(_locP1, _locP0);
        const locLen = _locDir.length();
        if (locLen < 1e-6) continue;
        _locDir.multiplyScalar(1 / locLen);
        const tLoc = rayAABB(_locP0.x, _locP0.y, _locP0.z, _locDir.x, _locDir.y, _locDir.z, -e.hx, -e.hy, -e.hz, e.hx, e.hy, e.hz, locLen, _locNrm);
        if (tLoc >= 0) {
          const tWorld = (tLoc / locLen) * bestT;
          if (tWorld < bestT) {
            bestT = tWorld;
            found = true;
            _m3.getNormalMatrix(e.matWorld);
            _locNrm.applyMatrix3(_m3).normalize();
            outHit.t = tWorld;
            outHit.px = ox + dx * tWorld;
            outHit.py = oy + dy * tWorld;
            outHit.pz = oz + dz * tWorld;
            outHit.nx = _locNrm.x;
            outHit.ny = _locNrm.y;
            outHit.nz = _locNrm.z;
            outHit.matType = e.matType;
            outHit.mesh = null;
          }
        }
      } else if (e.kind === 'instMesh') {
        if (!e.mesh.visible && !(e.mesh.userData && e.mesh.userData.isSpatialChunk)) continue;
        _locP0.set(ox, oy, oz).applyMatrix4(e.invMat);
        _locP1.set(ox + dx * bestT, oy + dy * bestT, oz + dz * bestT).applyMatrix4(e.invMat);
        _locDir.subVectors(_locP1, _locP0);
        const locLen = _locDir.length();
        if (locLen < 1e-6) continue;
        _locDir.multiplyScalar(1 / locLen);

        _proxyMesh.geometry = e.mesh.geometry;
        _proxyMesh.material = e.mesh.material;
        _proxyMesh.matrixWorld.identity();
        _raycaster.ray.origin.copy(_locP0);
        _raycaster.ray.direction.copy(_locDir);
        _raycaster.near = 0;
        _raycaster.far = locLen;
        const hits = _raycaster.intersectObject(_proxyMesh, false);
        if (hits.length > 0) {
          const h0 = hits[0];
          const tWorld = (h0.distance / locLen) * bestT;
          if (tWorld < bestT) {
            bestT = tWorld;
            found = true;
            if (h0.face) {
              _m3.getNormalMatrix(e.matWorld);
              _locNrm.copy(h0.face.normal).applyMatrix3(_m3).normalize();
              if (_locNrm.x * dx + _locNrm.y * dy + _locNrm.z * dz > 0) _locNrm.negate();
            } else {
              _locNrm.set(-dx, -dy, -dz);
            }
            outHit.t = tWorld;
            outHit.px = ox + dx * tWorld;
            outHit.py = oy + dy * tWorld;
            outHit.pz = oz + dz * tWorld;
            outHit.nx = _locNrm.x;
            outHit.ny = _locNrm.y;
            outHit.nz = _locNrm.z;
            outHit.matType = e.matType;
            outHit.mesh = e.mesh;
          }
        }
      } else if (e.kind === 'mesh') {
        if (!e.mesh.visible) continue;
        _raycaster.ray.origin.set(ox, oy, oz);
        _raycaster.ray.direction.set(dx, dy, dz);
        _raycaster.near = 0;
        _raycaster.far = bestT;
        const hits = _raycaster.intersectObject(e.mesh, false);
        if (hits.length > 0) {
          const h0 = hits[0];
          if (h0.distance < bestT) {
            bestT = h0.distance;
            found = true;
            if (h0.face) {
              _m3.getNormalMatrix(e.mesh.matrixWorld);
              _locNrm.copy(h0.face.normal).applyMatrix3(_m3).normalize();
              if (_locNrm.x * dx + _locNrm.y * dy + _locNrm.z * dz > 0) _locNrm.negate();
            } else {
              _locNrm.set(-dx, -dy, -dz);
            }
            outHit.t = h0.distance;
            outHit.px = h0.point.x;
            outHit.py = h0.point.y;
            outHit.pz = h0.point.z;
            outHit.nx = _locNrm.x;
            outHit.ny = _locNrm.y;
            outHit.nz = _locNrm.z;
            outHit.matType = e.matType;
            outHit.mesh = e.mesh;
          }
        }
      }
    }
  };

  if (cellSpan <= 9) {
    for (let cx = cxMin; cx <= cxMax; cx++) {
      for (let cz = czMin; cz <= czMax; cz++) {
        testCell(cx, cz);
      }
    }
  } else {
    const step = CELL_SIZE * 0.65;
    const steps = Math.ceil(maxD / step);
    let lastCx = 1e9, lastCz = 1e9;
    for (let s = 0; s <= steps; s++) {
      const dist = Math.min(maxD, s * step);
      if (dist > bestT + CELL_SIZE) break;
      const cx = Math.floor((ox + dx * dist) / CELL_SIZE);
      const cz = Math.floor((oz + dz * dist) / CELL_SIZE);
      if (cx !== lastCx || cz !== lastCz) {
        lastCx = cx;
        lastCz = cz;
        testCell(cx, cz);
        testCell(cx + 1, cz);
        testCell(cx - 1, cz);
        testCell(cx, cz + 1);
        testCell(cx, cz - 1);
      }
    }
  }

  /* Portones dinámicos de la mansión */
  if (!isInterior && GameState.world.gates) {
    const gates = GameState.world.gates;
    for (let i = 0; i < gates.length; i++) {
      const g = gates[i];
      if (!g.m || !g.m.visible) continue;
      const gx = Number.isFinite(g.gateCx) ? g.gateCx : g.m.position.x;
      const gz = Number.isFinite(g.gateCz) ? g.gateCz : g.m.position.z;
      if (Math.abs(gx - ox) > bestT + 8 || Math.abs(gz - oz) > bestT + 8) continue;
      _raycaster.ray.origin.set(ox, oy, oz);
      _raycaster.ray.direction.set(dx, dy, dz);
      _raycaster.near = 0;
      _raycaster.far = bestT;
      const hits = _raycaster.intersectObject(g.m, true);
      if (hits.length > 0 && hits[0].distance < bestT) {
        const h0 = hits[0];
        bestT = h0.distance;
        found = true;
        outHit.t = h0.distance;
        outHit.px = h0.point.x;
        outHit.py = h0.point.y;
        outHit.pz = h0.point.z;
        outHit.nx = -dx;
        outHit.ny = -dy;
        outHit.nz = -dz;
        outHit.matType = 'metal';
        outHit.mesh = h0.object;
      }
    }
  }

  /* Terreno exterior (onSlab) o suelo/techo de interior */
  if (!isInterior) {
    const segStep = bestT <= 8 ? 0.55 : 1.4;
    let prevT = 0;
    let prevH = oy - onSlab(ox, oz);
    if (prevH <= 0.01 && dy < 0) {
      bestT = 0.01;
      found = true;
      outHit.t = 0.01;
      outHit.px = ox;
      outHit.py = onSlab(ox, oz);
      outHit.pz = oz;
      outHit.nx = 0; outHit.ny = 1; outHit.nz = 0;
      const rq = queryRoad(ox, oz);
      outHit.matType = rq.dist <= rq.halfW + 0.3 ? 'asphalt' : (rq.dist <= rq.halfW + 3.4 ? 'concrete' : 'dirt');
      outHit.mesh = null;
    } else {
      for (let t = segStep; t <= bestT + segStep; t += segStep) {
        const tc = Math.min(t, bestT);
        const px = ox + dx * tc;
        const py = oy + dy * tc;
        const pz = oz + dz * tc;
        const h = py - onSlab(px, pz);
        if (h <= 0) {
          /* Refinamiento binario (5 iteraciones -> < 2cm de precisión) */
          let lo = prevT, hi = tc;
          for (let it = 0; it < 5; it++) {
            const mid = (lo + hi) * 0.5;
            const mh = (oy + dy * mid) - onSlab(ox + dx * mid, oz + dz * mid);
            if (mh <= 0) hi = mid;
            else lo = mid;
          }
          if (hi < bestT) {
            bestT = hi;
            found = true;
            const hx = ox + dx * hi;
            const hz = oz + dz * hi;
            const hy = onSlab(hx, hz);
            /* Normal real de pendiente del terreno por diferencias finitas */
            const eps = 0.35;
            const hL = onSlab(hx - eps, hz);
            const hR = onSlab(hx + eps, hz);
            const hD = onSlab(hx, hz - eps);
            const hU = onSlab(hx, hz + eps);
            _nrm.set(hL - hR, 2 * eps, hD - hU).normalize();
            outHit.t = hi;
            outHit.px = hx;
            outHit.py = hy;
            outHit.pz = hz;
            outHit.nx = _nrm.x;
            outHit.ny = _nrm.y;
            outHit.nz = _nrm.z;
            const rq = queryRoad(hx, hz);
            outHit.matType = rq.dist <= rq.halfW + 0.3 ? 'asphalt' : (rq.dist <= rq.halfW + 3.4 ? 'concrete' : 'dirt');
            outHit.mesh = null;
          }
          break;
        }
        prevT = tc;
        if (tc >= bestT) break;
      }
    }
  } else {
    const r = GameState.world.R_[GameState.G.inside];
    if (r) {
      /* Suelo interior (y = 0) y techo aproximado (y = 4.2) */
      if (dy < -1e-4 && oy > 0) {
        const tf = -oy / dy;
        if (tf > 0 && tf < bestT) {
          bestT = tf;
          found = true;
          outHit.t = tf;
          outHit.px = ox + dx * tf;
          outHit.py = 0.01;
          outHit.pz = oz + dz * tf;
          outHit.nx = 0; outHit.ny = 1; outHit.nz = 0;
          outHit.matType = 'concrete';
          outHit.mesh = null;
        }
      }
    }
  }

  return found;
}

/* ---------- Dimensiones de vehículos para hitboxes 3D orientadas (chasis, cabina/vidrios, motor) ---------- */
const _VEH_HIT_SPECS = {
  bus:      { hw: 1.25, hLow: 0.35, hBody: 1.55, hTop: 2.95, hl: 4.9,  cabZ0: -4.4,  cabZ1: 4.5,  engZ: -3.6, maxHp: 210 },
  truck:    { hw: 1.05, hLow: 0.35, hBody: 1.25, hTop: 2.05, hl: 2.65, cabZ0: -0.7,  cabZ1: 1.05, engZ: 1.8,  maxHp: 145 },
  yukon:    { hw: 1.04, hLow: 0.35, hBody: 1.28, hTop: 1.98, hl: 2.55, cabZ0: -1.8,  cabZ1: 0.85, engZ: 1.65, maxHp: 145 },
  lambo:    { hw: 0.98, hLow: 0.22, hBody: 0.84, hTop: 1.32, hl: 2.32, cabZ0: -1.05, cabZ1: 0.72, engZ: -1.4, maxHp: 105 },
  electric: { hw: 0.98, hLow: 0.22, hBody: 0.84, hTop: 1.32, hl: 2.32, cabZ0: -1.05, cabZ1: 0.72, engZ: 1.4,  maxHp: 105 },
  rolls:    { hw: 1.02, hLow: 0.26, hBody: 1.02, hTop: 1.56, hl: 2.62, cabZ0: -1.25, cabZ1: 0.85, engZ: 1.75, maxHp: 130 },
  bentley:  { hw: 1.02, hLow: 0.26, hBody: 1.02, hTop: 1.56, hl: 2.62, cabZ0: -1.25, cabZ1: 0.85, engZ: 1.75, maxHp: 130 },
  saveiro:  { hw: 0.90, hLow: 0.16, hBody: 0.88, hTop: 1.40, hl: 2.40, cabZ0: -0.60, cabZ1: 0.98, engZ: 1.55, maxHp: 115 },
  cle53:    { hw: 0.98, hLow: 0.20, hBody: 0.90, hTop: 1.48, hl: 2.42, cabZ0: -1.10, cabZ1: 0.72, engZ: 1.55, maxHp: 120 },
  sl_r129:  { hw: 0.96, hLow: 0.12, hBody: 0.80, hTop: 1.22, hl: 2.26, cabZ0: -0.96, cabZ1: 0.56, engZ: 1.45, maxHp: 120 },
  pagani:   { hw: 1.04, hLow: 0.16, hBody: 0.74, hTop: 1.16, hl: 2.27, cabZ0: -0.84, cabZ1: 0.92, engZ: -1.35, maxHp: 125 },
  bmw_m1:   { hw: 0.96, hLow: 0.15, hBody: 0.76, hTop: 1.24, hl: 2.25, cabZ0: -0.82, cabZ1: 0.84, engZ: -1.30, maxHp: 120 },
  corvette: { hw: 1.04, hLow: 0.14, hBody: 0.84, hTop: 1.23, hl: 2.32, cabZ0: -1.05, cabZ1: 0.72, engZ: 1.45,  maxHp: 120 },
  huracan:    { hw: 1.06, hLow: 0.12, hBody: 0.76, hTop: 1.17, hl: 2.25, cabZ0: -0.82, cabZ1: 0.90, engZ: -1.35, maxHp: 120 },
  honda_acty: { hw: 0.72, hLow: 0.20, hBody: 0.96, hTop: 1.72, hl: 1.68, cabZ0:  0.36, cabZ1: 1.56, engZ: -0.55, maxHp: 95  },
  moto:       { hw: 0.44, hLow: 0.22, hBody: 0.98, hTop: 1.08, hl: 1.05, cabZ0: 0,     cabZ1: 0,    engZ: 0.1,   maxHp: 55  },
  default:    { hw: 0.95, hLow: 0.26, hBody: 0.96, hTop: 1.50, hl: 2.25, cabZ0: -1.15, cabZ1: 0.75, engZ: 1.45,  maxHp: 105 }
};
function getVehHitSpec(v) {
  const t = v.type;
  if (t && _VEH_HIT_SPECS[t]) return _VEH_HIT_SPECS[t];
  if (v.isHondaActy || v.model === 'honda_acty') return _VEH_HIT_SPECS.honda_acty;
  if (v.bike) return _VEH_HIT_SPECS.moto;
  return _VEH_HIT_SPECS.default;
}

function testRayVsVehicle(ox, oy, oz, dx, dy, dz, maxD, v, outHit) {
  if (!v || !v.m || !v.m.visible) return false;
  const spec = getVehHitSpec(v);
  const radBroad = spec.hl + 1.4;
  /* Pre-chequeo esférico rápido */
  const vy = v.m.position.y + spec.hTop * 0.5;
  const tBroad = raySphere(ox, oy, oz, dx, dy, dz, v.m.position.x, vy, v.m.position.z, radBroad, maxD);
  if (tBroad < 0) return false;

  v.m.updateMatrixWorld(true);
  _m4Inv.copy(v.m.matrixWorld).invert();
  _locP0.set(ox, oy, oz).applyMatrix4(_m4Inv);
  _locP1.set(ox + dx * maxD, oy + dy * maxD, oz + dz * maxD).applyMatrix4(_m4Inv);
  _locDir.subVectors(_locP1, _locP0);
  const locLen = _locDir.length();
  if (locLen < 1e-6) return false;
  _locDir.multiplyScalar(1 / locLen);

  /* 1. Probar neumáticos individuales en espacio mundial (compatible con modelos GLB y procedurales) */
  const wheels = v.m.wheels;
  let bestWorldT = maxD;
  let hitZone = null;
  let hitWheelIdx = -1;
  _nrm.set(0, 1, 0);

  if (wheels && wheels.length) {
    for (let wi = 0; wi < wheels.length; wi++) {
      const wh = wheels[wi];
      if (!wh) continue;
      let wr = (wh.radius || wh.userData?.radius || 0.38) * 1.08;
      if (wh.susp && wh.susp.getWorldPosition) {
        wh.susp.getWorldPosition(_v3);
      } else if (wh.getWorldPosition) {
        wh.getWorldPosition(_v3);
      } else {
        continue;
      }
      const tw = raySphere(ox, oy, oz, dx, dy, dz, _v3.x, _v3.y, _v3.z, wr, bestWorldT);
      if (tw >= 0 && tw < bestWorldT) {
        bestWorldT = tw;
        hitZone = 'tire';
        hitWheelIdx = wi;
        _nrm.set(
          (ox + dx * tw) - _v3.x,
          (oy + dy * tw) - _v3.y,
          (oz + dz * tw) - _v3.z
        ).normalize();
      }
    }
  }

  let bestLocT = (bestWorldT / maxD) * locLen;
  let localHit = false;
  _locNrm.set(0, 1, 0);

  /* 2. Carrocería inferior (metal / motor) */
  const tBody = rayAABB(
    _locP0.x, _locP0.y, _locP0.z, _locDir.x, _locDir.y, _locDir.z,
    -spec.hw, spec.hLow, -spec.hl, spec.hw, spec.hBody, spec.hl,
    bestLocT, _v2
  );
  if (tBody >= 0 && tBody < bestLocT) {
    bestLocT = tBody;
    hitZone = 'metal';
    hitWheelIdx = -1;
    localHit = true;
    _locNrm.copy(_v2);
  }

  /* 3. Cabina superior y vidrios (en vehículos cerrados) */
  if (spec.cabZ1 > spec.cabZ0 && spec.hTop > spec.hBody + 0.12) {
    const tCab = rayAABB(
      _locP0.x, _locP0.y, _locP0.z, _locDir.x, _locDir.y, _locDir.z,
      -spec.hw * 0.88, spec.hBody, spec.cabZ0, spec.hw * 0.88, spec.hTop, spec.cabZ1,
      bestLocT, _v2
    );
    if (tCab >= 0 && tCab < bestLocT) {
      bestLocT = tCab;
      /* Techo = metal; parabrisas / luneta / ventanillas laterales = vidrio */
      hitZone = (_v2.y > 0.7) ? 'metal' : 'glass';
      hitWheelIdx = -1;
      localHit = true;
      _locNrm.copy(_v2);
    }
  }

  if (!hitZone) return false;
  const tWorld = localHit ? (bestLocT / locLen) * maxD : bestWorldT;
  if (tWorld >= maxD) return false;

  if (localHit) {
    _m3.getNormalMatrix(v.m.matrixWorld);
    _nrm.copy(_locNrm).applyMatrix3(_m3).normalize();
  }

  /* Verificar si impactó la zona del motor */
  const hitLocZ = _locP0.z + _locDir.z * bestLocT;
  const isEngine = hitZone === 'metal' && Math.abs(hitLocZ - spec.engZ) < 1.15;

  outHit.t = tWorld;
  outHit.px = ox + dx * tWorld;
  outHit.py = oy + dy * tWorld;
  outHit.pz = oz + dz * tWorld;
  outHit.nx = _nrm.x;
  outHit.ny = _nrm.y;
  outHit.nz = _nrm.z;
  outHit.matType = hitZone;
  outHit.wheelIdx = hitWheelIdx;
  outHit.isEngine = isEngine;
  outHit.veh = v;
  return true;
}

/* ---------- Raycast unificado de segmento 3D (para balas físicas y crosshair) ---------- */
const _tmpStaticHit = { t: 1e9, px: 0, py: 0, pz: 0, nx: 0, ny: 1, nz: 0, matType: 'concrete', mesh: null };
const _tmpVehHit = { t: 1e9, px: 0, py: 0, pz: 0, nx: 0, ny: 1, nz: 0, matType: 'metal', wheelIdx: -1, isEngine: false, veh: null };

function testSegmentAllTargets(p0, p1, opts, outHit) {
  const { world, G, P, runtime, mansion } = GameState;
  const isInterior = G.inside >= 0;
  const segDx = p1.x - p0.x, segDy = p1.y - p0.y, segDz = p1.z - p0.z;
  const segLen = Math.hypot(segDx, segDy, segDz);
  if (segLen < 1e-6) return false;
  const invLen = 1 / segLen;
  const dx = segDx * invLen, dy = segDy * invLen, dz = segDz * invLen;

  let bestT = segLen;
  outHit.kind = null;
  outHit.t = segLen;

  const bulletRad = opts.bulletRad != null ? opts.bulletRad : 0.035;
  const ignoreShooter = opts.shooterRef || null;
  const fromPlayer = !!opts.fromPlayer;
  const includeRagdoll = opts.includeRagdoll !== false;
  const includeVehicles = !isInterior && opts.includeVehicles !== false;
  const includeWorld = opts.includeWorld !== false;

  /* 1. Mundo estático y terreno */
  if (includeWorld) {
    if (raycastStaticWorld(p0.x, p0.y, p0.z, dx, dy, dz, bestT, isInterior, _tmpStaticHit) && _tmpStaticHit.t < bestT) {
      bestT = _tmpStaticHit.t;
      outHit.kind = 'world';
      outHit.t = _tmpStaticHit.t;
      outHit.px = _tmpStaticHit.px;
      outHit.py = _tmpStaticHit.py;
      outHit.pz = _tmpStaticHit.pz;
      outHit.nx = _tmpStaticHit.nx;
      outHit.ny = _tmpStaticHit.ny;
      outHit.nz = _tmpStaticHit.nz;
      outHit.matType = _tmpStaticHit.matType;
      outHit.ref = _tmpStaticHit.mesh;
    }
  }

  /* 2. Vehículos (world.vehs + patrulleros activos en world.cops) */
  if (includeVehicles) {
    const vehs = world.vehs;
    for (let i = 0; i < vehs.length; i++) {
      const v = vehs[i];
      if (!v || v === opts.ignoreVeh || v._mpHiddenBy) continue;
      if (testRayVsVehicle(p0.x, p0.y, p0.z, dx, dy, dz, bestT, v, _tmpVehHit) && _tmpVehHit.t < bestT) {
        bestT = _tmpVehHit.t;
        outHit.kind = 'vehicle';
        outHit.t = _tmpVehHit.t;
        outHit.px = _tmpVehHit.px;
        outHit.py = _tmpVehHit.py;
        outHit.pz = _tmpVehHit.pz;
        outHit.nx = _tmpVehHit.nx;
        outHit.ny = _tmpVehHit.ny;
        outHit.nz = _tmpVehHit.nz;
        outHit.matType = _tmpVehHit.matType;
        outHit.wheelIdx = _tmpVehHit.wheelIdx;
        outHit.isEngine = _tmpVehHit.isEngine;
        outHit.ref = v;
      }
    }
    const cops = world.cops;
    for (let i = 0; i < cops.length; i++) {
      const c = cops[i];
      if (!c || !c.m || !c.m.visible || c.stolen) continue;
      if (testRayVsVehicle(p0.x, p0.y, p0.z, dx, dy, dz, bestT, c, _tmpVehHit) && _tmpVehHit.t < bestT) {
        bestT = _tmpVehHit.t;
        outHit.kind = 'vehicle';
        outHit.t = _tmpVehHit.t;
        outHit.px = _tmpVehHit.px;
        outHit.py = _tmpVehHit.py;
        outHit.pz = _tmpVehHit.pz;
        outHit.nx = _tmpVehHit.nx;
        outHit.ny = _tmpVehHit.ny;
        outHit.nz = _tmpVehHit.nz;
        outHit.matType = _tmpVehHit.matType;
        outHit.wheelIdx = _tmpVehHit.wheelIdx;
        outHit.isEngine = _tmpVehHit.isEngine;
        outHit.ref = c;
      }
    }
  }

  /* 3. Cajas empujables 3D */
  if (!isInterior && world.crates) {
    const crates = world.crates;
    for (let i = 0; i < crates.length; i++) {
      const c = crates[i];
      if (!c.m || !c.m.visible) continue;
      const cy = c.m.position.y;
      const tc = rayAABB(p0.x, p0.y, p0.z, dx, dy, dz, c.x - 0.46, cy - 0.46, c.z - 0.46, c.x + 0.46, cy + 0.46, c.z + 0.46, bestT, _nrm);
      if (tc >= 0 && tc < bestT) {
        bestT = tc;
        outHit.kind = 'crate';
        outHit.t = tc;
        outHit.px = p0.x + dx * tc;
        outHit.py = p0.y + dy * tc;
        outHit.pz = p0.z + dz * tc;
        outHit.nx = _nrm.x;
        outHit.ny = _nrm.y;
        outHit.nz = _nrm.z;
        outHit.matType = 'wood';
        outHit.ref = c;
      }
    }
  }

  /* 4. Humanoides con hitboxes 3D exactas por hueso (testCapsuleVsHumanoid) */
  const tryHumanoid = (kind, ref, extraRef, mesh, cx, cy, cz) => {
    if (!mesh || !mesh.visible || ref === ignoreShooter) return;
    /* Pre-chequeo de esfera envolvente */
    const tSph = raySphere(p0.x, p0.y, p0.z, dx, dy, dz, cx, cy, cz, 1.35 * PERSON_SCALE, bestT);
    if (tSph < 0) return;

    _v1.set(p0.x + dx * bestT, p0.y + dy * bestT, p0.z + dz * bestT);
    _capHit.hit = false;
    if (testCapsuleVsHumanoid(p0, _v1, bulletRad, mesh, _capHit) && _capHit.hit) {
      const th = _capHit.s * bestT;
      if (th < bestT) {
        bestT = th;
        outHit.kind = kind;
        outHit.t = th;
        outHit.px = _capHit.pointX;
        outHit.py = _capHit.pointY;
        outHit.pz = _capHit.pointZ;
        outHit.nx = -dx;
        outHit.ny = -dy;
        outHit.nz = -dz;
        outHit.matType = 'flesh';
        outHit.zone = _capHit.zone;
        outHit.nodeA = _capHit.nodeA;
        outHit.nodeB = _capHit.nodeB;
        outHit.segT = _capHit.segT;
        outHit.ref = ref;
        outHit.extraRef = extraRef;
        outHit.mesh = mesh;
      }
    }
  };

  if (!isInterior) {
    /* Pre-filtro 2D en XZ para evitar decenas de consultas onSlab() por rayo sobre NPCs lejos del segmento */
    const xzNearRay = (x, z) => {
      const rx = x - p0.x, rz = z - p0.z;
      const proj = rx * dx + rz * dz;
      const tClamped = proj < 0 ? 0 : (proj > bestT ? bestT : proj);
      const ex = rx - dx * tClamped;
      const ez = rz - dz * tClamped;
      return ex * ex + ez * ez <= 4.0;
    };

    /* Peatones / ladrones / El Reja */
    const npcs = world.npcs;
    for (let i = 0; i < npcs.length; i++) {
      const n = npcs[i];
      if (!n || !n.m || !n.m.visible || n.arr > 0) continue;
      if (n._mansionBoss && n.dead && mansion.hasDoorKey) continue;
      const isRag = RagdollSystem.isActive(n.m);
      if (!includeRagdoll && (n.dn > 0 || isRag || n.dead)) continue;
      let cx = n.x, cy = 0, cz = n.z;
      if (isRag) {
        const pp = RagdollSystem.getPelvisPos(n.m);
        if (pp) { cx = pp.x; cy = pp.y; cz = pp.z; }
        else {
          if (!xzNearRay(cx, cz)) continue;
          cy = onSlab(cx, cz) + 0.95 * PERSON_SCALE;
        }
      } else {
        if (!xzNearRay(cx, cz)) continue;
        cy = onSlab(cx, cz) + 0.95 * PERSON_SCALE;
      }
      tryHumanoid('npc', n, null, n.m, cx, cy, cz);
    }

    /* Policías de patrullas y sueltos */
    const cops = world.cops;
    for (let i = 0; i < cops.length; i++) {
      const o = cops[i].of;
      if (!o || !o.m || !o.m.visible) continue;
      const isRag = RagdollSystem.isActive(o.m);
      if (!includeRagdoll && (o.dn > 0 || isRag)) continue;
      let cx = o.x, cy = 0, cz = o.z;
      if (isRag) {
        const pp = RagdollSystem.getPelvisPos(o.m);
        if (pp) { cx = pp.x; cy = pp.y; cz = pp.z; }
        else {
          if (!xzNearRay(cx, cz)) continue;
          cy = onSlab(cx, cz) + 0.95 * PERSON_SCALE;
        }
      } else {
        if (!xzNearRay(cx, cz)) continue;
        cy = onSlab(cx, cz) + 0.95 * PERSON_SCALE;
      }
      tryHumanoid('officer', o, cops[i], o.m, cx, cy, cz);
    }
    const loose = _deps.getLooseOfficers();
    for (let i = 0; i < loose.length; i++) {
      const o = loose[i];
      if (!o || !o.m || !o.m.visible) continue;
      const isRag = RagdollSystem.isActive(o.m);
      if (!includeRagdoll && (o.dn > 0 || isRag)) continue;
      let cx = o.x, cy = 0, cz = o.z;
      if (isRag) {
        const pp = RagdollSystem.getPelvisPos(o.m);
        if (pp) { cx = pp.x; cy = pp.y; cz = pp.z; }
        else {
          if (!xzNearRay(cx, cz)) continue;
          cy = onSlab(cx, cz) + 0.95 * PERSON_SCALE;
        }
      } else {
        if (!xzNearRay(cx, cz)) continue;
        cy = onSlab(cx, cz) + 0.95 * PERSON_SCALE;
      }
      tryHumanoid('officer', o, null, o.m, cx, cy, cz);
    }

    /* Turros */
    const TUR = world.TUR;
    for (let i = 0; i < TUR.length; i++) {
      const tr = TUR[i];
      for (let j = 0; j < tr.ps.length; j++) {
        const g = tr.ps[j];
        if (!g || !g.visible) continue;
        const isRag = RagdollSystem.isActive(g);
        if (!includeRagdoll && (g.dn > 0 || isRag)) continue;
        let cx = g.position.x, cy = g.position.y + 0.95 * PERSON_SCALE, cz = g.position.z;
        if (isRag) {
          const pp = RagdollSystem.getPelvisPos(g);
          if (pp) { cx = pp.x; cy = pp.y; cz = pp.z; }
        }
        tryHumanoid('turro', g, tr, g, cx, cy, cz);
      }
    }

    /* Recepcionista de la concesionaria */
    const rec = worldRefs.dealership && worldRefs.dealership.receptionist;
    if (rec && rec.m && rec.m.visible && !rec.shot) {
      tryHumanoid('receptionist', rec, null, rec.m, rec.x, (rec.baseY || onSlab(rec.x, rec.z)) + 0.95 * PERSON_SCALE, rec.z);
    }
    const av = worldRefs.armory && worldRefs.armory.vendor;
    if (av && av.m && av.m.visible && !av.dead) {
      tryHumanoid('armoryVendor', av, null, av.m, av.x, (av.baseY || onSlab(av.x, av.z)) + 0.95 * PERSON_SCALE, av.z);
    }
  } else if (G.inside === 10) {
    const zp = GameState.runtime.zombiePlane;
    const zombies = zp && zp.zombies;
    if (zombies && zombies.length) {
      for (let i = 0; i < zombies.length; i++) {
        const z = zombies[i];
        if (!z || !z.m || !z.m.visible) continue;
        const isRag = RagdollSystem.isActive(z.m);
        if (!includeRagdoll && (z.dead || isRag)) continue;
        let cx = z.x, cy = 0.95 * PERSON_SCALE, cz = z.z;
        if (isRag) {
          const pp = RagdollSystem.getPelvisPos(z.m);
          if (pp) { cx = pp.x; cy = pp.y; cz = pp.z; }
        }
        tryHumanoid('zombie', z, null, z.m, cx, cy, cz);
      }
    }
  }

  /* 4b. Jugadores remotos en Multijugador (PvP) */
  if (fromPlayer) {
    const remotes = getRemotePlayersForCombat();
    for (let i = 0; i < remotes.length; i++) {
      const rp = remotes[i];
      if (!rp || !rp.m || !rp.m.visible) continue;
      const cx = rp.x, cz = rp.z;
      const cy = rp.y + 0.95 * PERSON_SCALE;
      tryHumanoid('remotePlayer', rp, null, rp.m, cx, cy, cz);
    }
  }

  /* 5. Jugador (para balas disparadas por policías/enemigos) */
  if (!fromPlayer && runtime.pm && !P.veh && !P.passenger && P.hp > 0) {
    const isRag = RagdollSystem.isActive(runtime.pm);
    let cx = P.x, cy = P.y + 0.95 * PERSON_SCALE, cz = P.z;
    if (isRag) {
      const pp = RagdollSystem.getPelvisPos(runtime.pm);
      if (pp) { cx = pp.x; cy = pp.y; cz = pp.z; }
    }
    tryHumanoid('player', P, null, runtime.pm, cx, cy, cz);
  }

  return outHit.kind != null;
}

/* ---------- Cálculo del punto 3D exacto del Crosshair ---------- */
const _aimHit = { kind: null, t: 0, px: 0, py: 0, pz: 0, nx: 0, ny: 1, nz: 0, matType: '', ref: null, extraRef: null, zone: 'chest' };
let _lastAimElapsed = -1;
let _lastAimRange = 0;

export function updateCrosshairAim(maxRange = 130) {
  const { P, input, G, world, time } = GameState;
  /* Deduplicar llamadas repetidas en el mismo frame (updateEntities + shoot + firePlayerWeapon) */
  if (time && time.elapsed === _lastAimElapsed && maxRange <= _lastAimRange) {
    return _recoilState;
  }
  if (time) {
    _lastAimElapsed = time.elapsed;
    _lastAimRange = maxRange;
  }
  Cam.updateMatrixWorld();
  _camPos.setFromMatrixPosition(Cam.matrixWorld);
  Cam.getWorldDirection(_camDir).normalize();

  /* Empezar el rayo ligeramente por delante del plano del jugador para evitar paralaje detrás del cuerpo en 3ª persona */
  let tStart = 0.28;
  if (!input.fp) {
    const toPlayerDot = (P.x - _camPos.x) * _camDir.x + ((P.y + 1.35 * PERSON_SCALE) - _camPos.y) * _camDir.y + (P.z - _camPos.z) * _camDir.z;
    tStart = Math.max(0.35, toPlayerDot + 0.35);
  }

  _v0.copy(_camPos).addScaledVector(_camDir, tStart);
  _v1.copy(_camPos).addScaledVector(_camDir, maxRange);

  const hit = testSegmentAllTargets(_v0, _v1, {
    fromPlayer: true,
    bulletRad: 0.06,
    includeRagdoll: false,
    includeVehicles: true,
    includeWorld: true
  }, _aimHit);

  if (hit) {
    _recoilState.aimPoint.set(_aimHit.px, _aimHit.py, _aimHit.pz);
    _recoilState.aimDist = tStart + _aimHit.t;
    const isLiving = _aimHit.kind === 'npc' || _aimHit.kind === 'officer' || _aimHit.kind === 'turro' || _aimHit.kind === 'receptionist' || _aimHit.kind === 'armoryVendor' || _aimHit.kind === 'zombie' || _aimHit.kind === 'remotePlayer';
    _recoilState.aimHasLock = isLiving;
    _recoilState.aimTargetKind = _aimHit.kind;
    _recoilState.aimTargetRef = _aimHit.ref;
  } else {
    _recoilState.aimPoint.copy(_v1);
    _recoilState.aimDist = maxRange;
    _recoilState.aimHasLock = false;
    _recoilState.aimTargetKind = null;
    _recoilState.aimTargetRef = null;
  }

  /* Asistencia leve solo en controles táctiles/móviles (~4.5° alrededor del crosshair) */
  if (!_recoilState.aimHasLock && _deps.isTouch() && (G.inside < 0 || G.inside === 10)) {
    const assistCos = 0.9968; // ~4.6°
    let bestDot = assistCos;
    let bestPt = null;
    let bestKind = null;
    let bestRef = null;
    const checkAssist = (kind, ref, tx, ty, tz) => {
      const dx = tx - _camPos.x, dy = ty - _camPos.y, dz = tz - _camPos.z;
      const d = Math.hypot(dx, dy, dz);
      if (d < tStart + 0.5 || d > Math.min(maxRange, 45)) return;
      const dot = (dx * _camDir.x + dy * _camDir.y + dz * _camDir.z) / d;
      if (dot > bestDot) {
        bestDot = dot;
        bestPt = [tx, ty, tz, d];
        bestKind = kind;
        bestRef = ref;
      }
    };
    if (G.inside === 10) {
      const zombies = GameState.runtime.zombiePlane && GameState.runtime.zombiePlane.zombies;
      if (zombies) {
        for (let i = 0; i < zombies.length; i++) {
          const z = zombies[i];
          if (z && !z.dead && z.m && z.m.visible) checkAssist('zombie', z, z.x, 1.25 * PERSON_SCALE, z.z);
        }
      }
    } else {
      for (let i = 0; i < world.cops.length; i++) {
        const o = world.cops[i].of;
        if (o && !(o.dn > 0)) checkAssist('officer', o, o.x, onSlab(o.x, o.z) + 1.25 * PERSON_SCALE, o.z);
      }
      const loose = _deps.getLooseOfficers();
      for (let i = 0; i < loose.length; i++) {
        const o = loose[i];
        if (o && !(o.dn > 0)) checkAssist('officer', o, o.x, onSlab(o.x, o.z) + 1.25 * PERSON_SCALE, o.z);
      }
      for (let i = 0; i < world.TUR.length; i++) {
        const tr = world.TUR[i];
        for (let j = 0; j < tr.ps.length; j++) {
          const g = tr.ps[j];
          if (!(g.dn > 0)) checkAssist('turro', g, g.position.x, g.position.y + 1.25 * PERSON_SCALE, g.position.z);
        }
      }
      for (let i = 0; i < world.npcs.length; i++) {
        const n = world.npcs[i];
        if (n.dn > 0 || n.arr > 0 || n.dead) continue;
        checkAssist('npc', n, n.x, onSlab(n.x, n.z) + 1.25 * PERSON_SCALE, n.z);
      }
    }
    if (bestPt) {
      _recoilState.aimPoint.set(bestPt[0], bestPt[1], bestPt[2]);
      _recoilState.aimDist = bestPt[3];
      _recoilState.aimHasLock = true;
      _recoilState.aimTargetKind = bestKind;
      _recoilState.aimTargetRef = bestRef;
    }
  }

  return _recoilState;
}

export function getCrosshairAimState() {
  return _recoilState;
}

/* ---------- Pools visuales: Decals de agujeros de bala, trazadores 3D, casquillos y humo/fuego vehicular ---------- */
function makeBulletHoleTex(kind) {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  if (kind === 'glass') {
    g.strokeStyle = 'rgba(225,245,255,0.92)';
    g.lineWidth = 1.6;
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2 + (i % 2) * 0.18;
      g.beginPath();
      g.moveTo(32, 32);
      g.lineTo(32 + Math.cos(a) * 28, 32 + Math.sin(a) * 28);
      g.stroke();
    }
    g.strokeStyle = 'rgba(200,235,255,0.65)';
    g.beginPath(); g.arc(32, 32, 11, 0, Math.PI * 2); g.stroke();
    g.beginPath(); g.arc(32, 32, 20, 0, Math.PI * 2); g.stroke();
    g.fillStyle = 'rgba(15,24,32,0.85)';
    g.beginPath(); g.arc(32, 32, 5.5, 0, Math.PI * 2); g.fill();
  } else if (kind === 'metal') {
    const gr = g.createRadialGradient(32, 32, 2, 32, 32, 26);
    gr.addColorStop(0, 'rgba(8,8,10,0.98)');
    gr.addColorStop(0.32, 'rgba(25,26,30,0.95)');
    gr.addColorStop(0.50, 'rgba(195,205,215,0.85)');
    gr.addColorStop(0.72, 'rgba(70,74,80,0.45)');
    gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, 64, 64);
  } else {
    const gr = g.createRadialGradient(32, 32, 2, 32, 32, 28);
    gr.addColorStop(0, 'rgba(10,9,8,0.96)');
    gr.addColorStop(0.34, 'rgba(32,28,24,0.88)');
    gr.addColorStop(0.62, 'rgba(85,78,70,0.42)');
    gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, 64, 64);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return markShared(t);
}

const DECAL_GEO = markShared(new THREE.PlaneGeometry(1, 1));
const DECAL_MATS = {
  concrete: markShared(new THREE.MeshBasicMaterial({ map: makeBulletHoleTex('concrete'), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 })),
  metal: markShared(new THREE.MeshBasicMaterial({ map: makeBulletHoleTex('metal'), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 })),
  glass: markShared(new THREE.MeshBasicMaterial({ map: makeBulletHoleTex('glass'), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 })),
  wood: markShared(new THREE.MeshBasicMaterial({ map: makeBulletHoleTex('concrete'), color: 0xb89574, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }))
};

const MAX_DECALS = 72;
const _decals = [];
let _decalHead = 0;
/* Contenedores dedicados para decals: evita alterar WORLD_ROOT/INTERIORS_ROOT.children.length y reconstruir el índice espacial */
const _extDecalRoot = new THREE.Group();
_extDecalRoot.userData.ignoreBullets = true;
const _intDecalRoot = new THREE.Group();
_intDecalRoot.userData.ignoreBullets = true;
WORLD_ROOT.add(_extDecalRoot);
INTERIORS_ROOT.add(_intDecalRoot);

function spawnBulletDecal(px, py, pz, nx, ny, nz, matType, parentObj = null) {
  if (matType === 'flesh' || matType === 'dirt' || matType === 'tire') return;
  const limit = GameState.O.perf ? 24 : MAX_DECALS;
  const idx = _decalHead++ % limit;
  let d = _decals[idx];
  const mat = DECAL_MATS[matType] || DECAL_MATS.concrete;
  if (!d) {
    const m = new THREE.Mesh(DECAL_GEO, mat);
    m.renderOrder = 2;
    m.userData.isDecal = true;
    m.userData.ignoreBullets = true;
    d = { m, parent: null };
    _decals[idx] = d;
  } else {
    d.m.material = mat;
    if (d.parent && d.m.parent === d.parent) d.parent.remove(d.m);
  }

  const size = matType === 'glass' ? rnd(0.24, 0.36) : matType === 'metal' ? rnd(0.11, 0.16) : rnd(0.13, 0.21);
  const targetParent = parentObj || (GameState.G.inside >= 0 ? _intDecalRoot : _extDecalRoot);
  d.parent = targetParent;
  targetParent.add(d.m);

  _v0.set(px + nx * 0.014, py + ny * 0.014, pz + nz * 0.014);
  _nrm.set(nx, ny, nz).normalize();

  if (parentObj && parentObj !== WORLD_ROOT && parentObj !== INTERIORS_ROOT) {
    parentObj.updateMatrixWorld(true);
    _m4Inv.copy(parentObj.matrixWorld).invert();
    _v0.applyMatrix4(_m4Inv);
    _m3.getNormalMatrix(_m4Inv);
    _nrm.applyMatrix3(_m3).normalize();
  }

  d.m.position.copy(_v0);
  _q0.setFromUnitVectors(_zAxis, _nrm);
  _q1.setFromAxisAngle(_zAxis, rnd(0, Math.PI * 2));
  d.m.quaternion.copy(_q0).multiply(_q1);
  d.m.scale.set(size, size, 1);
  d.m.visible = true;
}

/* ---------- Casquillos expulsados (pool 3D con rebote) ---------- */
const CASING_GEO = markShared(new THREE.CylinderGeometry(0.012, 0.012, 0.045, 5));
const CASING_MATS = {
  brass: markShared(new THREE.MeshLambertMaterial({ color: 0xd9a843 })),
  rifle: markShared(new THREE.MeshLambertMaterial({ color: 0xc99636 })),
  shell: markShared(new THREE.MeshLambertMaterial({ color: 0xc62828 }))
};
const MAX_CASINGS = 32;
const _casings = [];
let _casingHead = 0;

function spawnCasing(originPos, rightVec, upVec, fwdVec, type) {
  if (!type) return;
  const limit = GameState.O.perf ? 10 : MAX_CASINGS;
  const idx = _casingHead++ % limit;
  let c = _casings[idx];
  const mat = CASING_MATS[type] || CASING_MATS.brass;
  if (!c) {
    const m = new THREE.Mesh(CASING_GEO, mat);
    m.userData.isBallisticFx = true;
    m.userData.ignoreBullets = true;
    S.add(m);
    c = { m, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, rx: 0, ry: 0, rz: 0, life: 0, bounces: 0 };
    _casings[idx] = c;
  } else {
    c.m.material = mat;
  }
  c.x = originPos.x - fwdVec.x * 0.22 + rightVec.x * 0.08;
  c.y = originPos.y + 0.04;
  c.z = originPos.z - fwdVec.z * 0.22 + rightVec.z * 0.08;
  const sideSpd = rnd(1.4, 2.5);
  const upSpd = rnd(1.5, 2.6);
  const backSpd = rnd(-0.6, 0.25);
  c.vx = rightVec.x * sideSpd + upVec.x * upSpd + fwdVec.x * backSpd;
  c.vy = rightVec.y * sideSpd + upVec.y * upSpd + fwdVec.y * backSpd;
  c.vz = rightVec.z * sideSpd + upVec.z * upSpd + fwdVec.z * backSpd;
  c.rx = rnd(-18, 18);
  c.ry = rnd(-18, 18);
  c.rz = rnd(-18, 18);
  c.life = 2.6;
  c.bounces = 0;
  c.m.scale.set(type === 'shell' ? 1.55 : 1, type === 'rifle' ? 1.35 : type === 'shell' ? 1.3 : 1, type === 'shell' ? 1.55 : 1);
  c.m.position.set(c.x, c.y, c.z);
  c.m.visible = true;
}

/* ---------- Partículas de humo / fuego / polvo de impacto (pool dedicado) ---------- */
const MAX_PUFFS = 110;
const PF_POS = new Float32Array(MAX_PUFFS * 3);
const PF_COL = new Float32Array(MAX_PUFFS * 3);
const PF_VEL = new Float32Array(MAX_PUFFS * 3);
const PF_LIFE = new Float32Array(MAX_PUFFS);
for (let i = 0; i < MAX_PUFFS; i++) PF_POS[i * 3 + 1] = -90;

const puffTex = (() => {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const rad = g.createRadialGradient(32, 32, 2, 32, 32, 30);
  rad.addColorStop(0, 'rgba(255,255,255,0.92)');
  rad.addColorStop(0.55, 'rgba(255,255,255,0.52)');
  rad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = rad;
  g.fillRect(0, 0, 64, 64);
  return markShared(new THREE.CanvasTexture(c));
})();

const pfGeo = new THREE.BufferGeometry();
pfGeo.setAttribute('position', new THREE.BufferAttribute(PF_POS, 3));
pfGeo.setAttribute('color', new THREE.BufferAttribute(PF_COL, 3));
const pfPts = new THREE.Points(pfGeo, markShared(new THREE.PointsMaterial({
  map: puffTex,
  size: 1.05,
  vertexColors: true,
  transparent: true,
  opacity: 0.78,
  depthWrite: false
})));
pfPts.frustumCulled = false;
pfPts.visible = false;
pfPts.userData.isBallisticFx = true;
S.add(pfPts);
let _pfHead = 0;
let _pfActive = false;
const _tmpColor = new THREE.Color();

function spawnPuffs(x, y, z, count, hex, spreadSpd = 2.0, upMin = 0.8, upMax = 2.6, lifeMin = 0.35, lifeMax = 0.85) {
  const n = GameState.O.perf ? Math.max(1, count >> 1) : count;
  _tmpColor.setHex(hex).convertSRGBToLinear();
  for (let k = 0; k < n; k++) {
    const i = _pfHead++ % MAX_PUFFS;
    const o = i * 3;
    PF_POS[o] = x + rnd(-0.18, 0.18);
    PF_POS[o + 1] = y + rnd(-0.12, 0.18);
    PF_POS[o + 2] = z + rnd(-0.18, 0.18);
    const a = rnd(0, 6.283);
    const s = rnd(0.2, spreadSpd);
    PF_VEL[o] = Math.cos(a) * s;
    PF_VEL[o + 1] = rnd(upMin, upMax);
    PF_VEL[o + 2] = Math.sin(a) * s;
    PF_COL[o] = _tmpColor.r;
    PF_COL[o + 1] = _tmpColor.g;
    PF_COL[o + 2] = _tmpColor.b;
    PF_LIFE[i] = rnd(lifeMin, lifeMax);
  }
  pfGeo.attributes.color.needsUpdate = true;
  _pfActive = true;
  pfPts.visible = true;
}

/* Esfera de bola de fuego para explosión vehicular */
const _expFlash = new THREE.Mesh(
  markShared(new THREE.SphereGeometry(1, 14, 10)),
  markShared(new THREE.MeshBasicMaterial({ color: 0xff8c24, transparent: true, opacity: 0.9, depthWrite: false }))
);
_expFlash.visible = false;
_expFlash.userData.isBallisticFx = true;
_expFlash.userData.ignoreBullets = true;
S.add(_expFlash);
let _expFlashT = 0;
let _expFlashMaxT = 0.42;

/* ---------- Pool de proyectiles físicos 3D + trazadores orientados ---------- */
const PROJ_TRACER_GEO = markShared(new THREE.BoxGeometry(1, 1, 1));
const MAX_PROJ = 64;
const _projectiles = [];
for (let i = 0; i < MAX_PROJ; i++) {
  const mat = new THREE.MeshBasicMaterial({ color: 0xffe484, transparent: true, opacity: 0.85, depthWrite: false });
  const m = new THREE.Mesh(PROJ_TRACER_GEO, mat);
  m.visible = false;
  m.frustumCulled = false;
  m.userData.isBallisticFx = true;
  m.userData.ignoreBullets = true;
  S.add(m);
  _projectiles.push({
    active: false,
    m,
    mat,
    x: 0, y: 0, z: 0,
    vx: 0, vy: 0, vz: 0,
    gravity: 9.8,
    dist: 0,
    maxRange: 65,
    weaponKey: 'pist',
    fromPlayer: true,
    shooterRef: null,
    baseDmg: 40,
    falloffStart: 0,
    headKill: true,
    bossHeadMul: 2.0,
    impulse: 12,
    vehDmg: 9,
    tracerLen: 1.4,
    tracerRad: 0.024,
    penetratedGlass: false
  });
}

function acquireProjectile() {
  for (let i = 0; i < MAX_PROJ; i++) {
    if (!_projectiles[i].active) return _projectiles[i];
  }
  /* Si el pool está lleno, reciclar el que más distancia haya recorrido */
  let oldest = _projectiles[0];
  for (let i = 1; i < MAX_PROJ; i++) {
    if (_projectiles[i].dist > oldest.dist) oldest = _projectiles[i];
  }
  return oldest;
}

function orientTracerMesh(p, prevX, prevY, prevZ) {
  const speed = Math.hypot(p.vx, p.vy, p.vz) || 1;
  const dirX = p.vx / speed, dirY = p.vy / speed, dirZ = p.vz / speed;
  const visLen = Math.min(p.tracerLen, Math.max(0.28, p.dist));
  const midOffset = visLen * 0.5;
  p.m.position.set(p.x - dirX * midOffset, p.y - dirY * midOffset, p.z - dirZ * midOffset);
  _dir.set(dirX, dirY, dirZ);
  _q0.setFromUnitVectors(_zAxis, _dir);
  p.m.quaternion.copy(_q0);
  p.m.scale.set(p.tracerRad, p.tracerRad, visLen);
}

/* ---------- Daño progresivo a vehículos (ruedas pinchadas, vidrios, humo, fuego, explosión) ---------- */
const _damagedVehs = new Set();

function shatterVehicleGlass(v) {
  if (!v || !v.m || v._glassBroken) return;
  v._glassHits = (v._glassHits || 0) + 1;
  if (v._glassHits >= 2) {
    v._glassBroken = true;
    v.m.traverse(o => {
      if (!o.isMesh || !o.material) return;
      const mat = Array.isArray(o.material) ? o.material[0] : o.material;
      const nm = ((mat && mat.name) || '').toLowerCase();
      if (/glass|window|vidrio/.test(nm) || (mat && mat.transparent && mat.opacity < 0.75)) {
        if (!/headlight|tail|light|lamp/.test(nm)) {
          o.visible = false;
        }
      }
    });
  }
}

function punctureVehicleTire(v, wheelIdx, hitPt) {
  if (!v || !v.m || !v.m.wheels || wheelIdx < 0) return;
  const wh = v.m.wheels[wheelIdx];
  if (!wh || wh.flat) return;
  wh.flat = true;
  v._flatCount = (v._flatCount || 0) + 1;
  const sideSign = (wh.baseX != null ? Math.sign(wh.baseX) : (wh.position ? Math.sign(wh.position.x) : 1)) || 1;
  v._flatPull = cl((v._flatPull || 0) + sideSign * 0.45, -1, 1);

  /* Deformación visual de rueda pinchada (cae un poco y se inclina leve) */
  if (wh.susp) {
    wh.susp.scale.y = 0.84;
    wh.susp.rotation.z = sideSign * 0.08;
  } else if (wh.scale) {
    wh.scale.y = 0.84;
  }
  spawnPuffs(hitPt.x, hitPt.y, hitPt.z, 6, 0xcfd8dc, 2.4, 0.4, 1.5, 0.25, 0.55);
  _deps.spawnSparks?.(hitPt.x, hitPt.y, hitPt.z, 5, 0xffe082);
  _deps.onImpactSound?.('tire');
}

function damageVehicle(v, dmgAmt, isEngine, hitPt) {
  if (!v || v.destroyed) return;
  const spec = getVehHitSpec(v);
  if (v.hp == null) v.hp = spec.maxHp;
  const mult = isEngine ? 1.55 : 1.0;
  v.hp = Math.max(0, v.hp - dmgAmt * mult);
  _damagedVehs.add(v);

  const ratio = v.hp / spec.maxHp;
  if (ratio <= 0.26 && !v.burning) {
    v.burning = true;
    v._burnT = 4.2;
    /* Si el jugador está adentro de un auto prendido fuego, avisarle */
    if (GameState.P.veh === v) {
      _deps.say?.('🔥 ¡El motor se prendió fuego! ¡Bajate del auto!');
    }
  }
  if (v.hp <= 0) {
    explodeVehicle(v);
  }
}

function explodeVehicle(v) {
  if (!v || v.destroyed) return;
  v.destroyed = true;
  v.burning = false;
  v.hp = 0;
  v.v = 0;
  v.vx = 0;
  v.vz = 0;

  const ex = v.m ? v.m.position.x : v.x;
  const ey = (v.m ? v.m.position.y : onSlab(v.x, v.z)) + 0.9;
  const ez = v.m ? v.m.position.z : v.z;

  /* Oscurecer/carbonizar visualmente el vehículo */
  if (v.m) {
    v.m.traverse(o => {
      if (!o.isMesh || !o.material || o.userData?.isDecal || o.userData?.isShadowProxy) return;
      if (!o.userData._clonedForBurn) {
        o.material = Array.isArray(o.material) ? o.material.map(m => m.clone()) : o.material.clone();
        o.userData._clonedForBurn = true;
      }
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (let i = 0; i < mats.length; i++) {
        if (mats[i].color) mats[i].color.multiplyScalar(0.22);
        if (mats[i].emissive) mats[i].emissive.setHex(0x1a0800);
      }
    });
  }

  /* Bola de fuego + chispas + humo denso + audio + sacudida de cámara */
  _expFlash.position.set(ex, ey, ez);
  _expFlash.scale.setScalar(1.2);
  _expFlash.material.opacity = 0.95;
  _expFlash.visible = true;
  _expFlashT = _expFlashMaxT;

  spawnPuffs(ex, ey + 0.5, ez, 24, 0xff6d00, 6.2, 2.2, 6.8, 0.5, 1.3);
  spawnPuffs(ex, ey + 1.0, ez, 22, 0x262626, 4.8, 3.0, 7.5, 1.0, 2.2);
  _deps.spawnSparks?.(ex, ey + 0.4, ez, 28, 0xffab40);
  _deps.onExplosionSound?.();

  const distP = Math.hypot(GameState.P.x - ex, GameState.P.z - ez);
  const shakeBoost = cl(1.15 - distP / 35, 0.15, 1.0);
  GameState.fx.shake = Math.min(1, (GameState.fx.shake || 0) + shakeBoost);

  /* Onda expansiva física (ragdoll a NPCs, policías, turros, cajas y jugador cercanos) */
  _deps.onVehicleExplosion?.(v, ex, ey, ez, 11.5);
  _deps.reportCrime?.(3, 3, 'Explosión vehicular');
}

/* ---------- Disparar armas del jugador y de enemigos ---------- */
export function firePlayerWeapon(weaponKey, muzzlePos) {
  const spec = BALLISTICS_SPEC[weaponKey] || BALLISTICS_SPEC.pist;
  const { input, P } = GameState;

  /* Actualizar el punto 3D exacto del crosshair justo antes de disparar */
  updateCrosshairAim(Math.max(spec.maxRange + 25, 110));
  const aimPt = _recoilState.aimPoint;

  /* Vector exacto desde la punta del cañón al punto del crosshair (con resguardo a quemarropa) */
  _v3.copy(muzzlePos);
  _dir.subVectors(aimPt, _v3);
  const fwdDot = _dir.dot(_camDir);
  if (fwdDot < 0.15) {
    /* Objetivo a quemarropa muy cerca de la boca del cañón: retroceder origen a la recámara para no disparar hacia atrás */
    _v3.addScaledVector(_camDir, -0.55);
    _dir.subVectors(aimPt, _v3);
  }
  const aimLen = _dir.length();
  if (aimLen < 0.2 || _dir.dot(_camDir) < 0.05) {
    _dir.copy(_camDir);
  } else {
    _dir.multiplyScalar(1 / aimLen);
  }

  /* Base ortonormal (right, up) perpendicular al disparo para dispersión 3D realista */
  _right.crossVectors(_dir, _worldUp);
  if (_right.lengthSq() < 1e-5) _right.set(1, 0, 0);
  else _right.normalize();
  _up.crossVectors(_right, _dir).normalize();

  /* Dispersión combinada: primer tiro ADS va clavado al crosshair; ráfaga suma bloom */
  const adsMul = input.aiming ? spec.spreadAdsMul : 1.0;
  const moveSpd = Math.hypot(P.vx || 0, P.vz || 0);
  const movePenalty = moveSpd > 0.6 ? cl(moveSpd * 0.0022, 0, 0.012) * (input.aiming ? 0.45 : 1.0) : 0;
  const totalSpread = spec.spreadBase * adsMul + _recoilState.bloom * (input.aiming ? 0.65 : 1.0) + movePenalty;

  /* Compensación mínima por gravedad a la distancia del objetivo para que el primer tiro vaya al crosshair */
  const estFlightT = Math.min(aimLen / spec.speed, 0.65);
  const gravCompY = 0.5 * spec.gravity * estFlightT * estFlightT * (input.aiming ? 0.82 : 0.45);
  const aimCompPitch = aimLen > 2 ? cl(gravCompY / aimLen, 0, 0.045) : 0;

  for (let p = 0; p < spec.pellets; p++) {
    let sx = 0, sy = 0;
    if (spec.pellets > 1) {
      /* Escopeta: 1 perdigón central preciso + 7 distribuidos en cono 3D circular */
      if (p > 0) {
        const ringAng = ((p - 1) / (spec.pellets - 1)) * Math.PI * 2 + rnd(-0.28, 0.28);
        const ringRad = totalSpread * rnd(0.32, 1.0);
        sx = Math.cos(ringAng) * ringRad;
        sy = Math.sin(ringAng) * ringRad;
      } else {
        sx = rnd(-0.006, 0.006);
        sy = rnd(-0.006, 0.006);
      }
    } else if (totalSpread > 0.0001) {
      const ang = rnd(0, Math.PI * 2);
      const rad = Math.sqrt(Math.random()) * totalSpread;
      sx = Math.cos(ang) * rad;
      sy = Math.sin(ang) * rad;
    }

    _v2.copy(_dir)
      .addScaledVector(_right, sx)
      .addScaledVector(_up, sy + aimCompPitch)
      .normalize();

    const proj = acquireProjectile();
    proj.active = true;
    proj.x = _v3.x;
    proj.y = _v3.y;
    proj.z = _v3.z;
    proj.vx = _v2.x * spec.speed;
    proj.vy = _v2.y * spec.speed;
    proj.vz = _v2.z * spec.speed;
    proj.gravity = spec.gravity;
    proj.dist = 0;
    proj.maxRange = spec.maxRange;
    proj.weaponKey = weaponKey;
    proj.fromPlayer = true;
    proj.shooterRef = P;
    proj.baseDmg = spec.baseDmg;
    proj.falloffStart = spec.falloffStart || 0;
    proj.headKill = spec.headKill;
    proj.bossHeadMul = spec.bossHeadMul;
    proj.impulse = spec.impulse;
    proj.vehDmg = spec.vehDmg;
    proj.tracerLen = spec.tracerLen;
    proj.tracerRad = spec.tracerRad;
    proj.penetratedGlass = false;

    proj.mat.color.setHex(spec.tracerColor);
    proj.mat.opacity = spec.tracerOpacity;
    proj.m.visible = true;
    orientTracerMesh(proj, proj.x, proj.y, proj.z);
  }

  /* Expulsar casquillo 3D */
  spawnCasing(muzzlePos, _right, _up, _dir, spec.casingType);

  /* Acumular bloom y retroceso realista de cámara (subida suave sin rebote serrucho entre balas) */
  _recoilState.bloom = Math.min(spec.bloomMax, _recoilState.bloom + spec.bloomPerShot);
  const recMul = input.aiming ? (spec.recoilAdsMul ?? 0.62) : 1.0;
  if (_recoilState.burstCount === 0) {
    _recoilState.driftSign = Math.random() < 0.72 ? 1 : -1;
  }
  const yawVarMul = _recoilState.burstCount === 0 ? 0.35 : 1.0;
  const maxPitch = spec.recoilMaxPitch ?? 0.085;
  const maxYaw = spec.recoilMaxYaw ?? 0.026;
  const yawStep = ((spec.recoilDrift || 0) * _recoilState.driftSign + rnd(-spec.recoilYaw, spec.recoilYaw) * yawVarMul) * recMul;
  _recoilState.targetPitch = Math.min(maxPitch, _recoilState.targetPitch + spec.recoilPitch * recMul);
  _recoilState.targetYaw = cl(_recoilState.targetYaw + yawStep, -maxYaw, maxYaw);
  _recoilState.holdT = spec.recoilHold ?? 0.12;
  _recoilState.burstCount++;

  /* Sacudida sutil de cámara por calibre (sin vibración excesiva en ráfagas) */
  const shakeAdd = spec.shakeAdd ?? 0.04;
  GameState.fx.shake = Math.min(1, (GameState.fx.shake || 0) + shakeAdd);

  return { aimDir: _dir, aimPoint: aimPt };
}

export function fireEnemyBullet(originPos, targetPos, shooterRef, weaponKey = 'cop_pist', inaccuracy = 0.035) {
  const spec = BALLISTICS_SPEC[weaponKey] || BALLISTICS_SPEC.cop_pist;
  _dir.subVectors(targetPos, originPos);
  const d = _dir.length() || 1;
  _dir.multiplyScalar(1 / d);

  _right.crossVectors(_dir, _worldUp);
  if (_right.lengthSq() < 1e-5) _right.set(1, 0, 0);
  else _right.normalize();
  _up.crossVectors(_right, _dir).normalize();

  const ang = rnd(0, Math.PI * 2);
  const rad = Math.sqrt(Math.random()) * inaccuracy;
  _v2.copy(_dir)
    .addScaledVector(_right, Math.cos(ang) * rad)
    .addScaledVector(_up, Math.sin(ang) * rad)
    .normalize();

  const proj = acquireProjectile();
  proj.active = true;
  proj.x = originPos.x;
  proj.y = originPos.y;
  proj.z = originPos.z;
  proj.vx = _v2.x * spec.speed;
  proj.vy = _v2.y * spec.speed;
  proj.vz = _v2.z * spec.speed;
  proj.gravity = spec.gravity;
  proj.dist = 0;
  proj.maxRange = spec.maxRange;
  proj.weaponKey = weaponKey;
  proj.fromPlayer = false;
  proj.shooterRef = shooterRef;
  proj.baseDmg = weaponKey === 'cop_pist' ? (GameState.P.want >= 3 ? 10 : 7) : (spec.baseDmg || 7);
  proj.falloffStart = spec.falloffStart || 0;
  proj.headKill = false;
  proj.bossHeadMul = 1.5;
  proj.impulse = spec.impulse;
  proj.vehDmg = spec.vehDmg;
  proj.tracerLen = spec.tracerLen;
  proj.tracerRad = spec.tracerRad;
  proj.penetratedGlass = false;

  proj.mat.color.setHex(spec.tracerColor);
  proj.mat.opacity = spec.tracerOpacity;
  proj.m.visible = true;
  orientTracerMesh(proj, proj.x, proj.y, proj.z);
}

/* ---------- Resolución de impactos por tipo de objetivo y material ---------- */
function resolveProjectileImpact(p, hit) {
  const spd = Math.hypot(p.vx, p.vy, p.vz) || 1;
  const fx = p.vx / spd, fy = p.vy / spd, fz = p.vz / spd;

  /* Factor de caída de daño a distancia (especialmente escopeta) */
  let dmgMul = 1.0;
  if (p.falloffStart > 0 && p.dist > p.falloffStart) {
    dmgMul = cl(1 - (p.dist - p.falloffStart) / Math.max(8, p.maxRange - p.falloffStart) * 0.72, 0.25, 1.0);
  }

  if (hit.kind === 'npc' || hit.kind === 'officer' || hit.kind === 'turro' || hit.kind === 'zombie') {
    const zone = hit.zone || 'chest';
    const isHead = zone === 'head';
    const isLimb = zone === 'legL' || zone === 'legR' || zone === 'armL' || zone === 'armR';
    const zoneMul = isHead ? p.bossHeadMul : isLimb ? 0.58 : 1.0;
    const finalDmg = Math.round(p.baseDmg * dmgMul * zoneMul);

    /* Sangre direccional en el punto exacto de impacto */
    _deps.spawnBlood?.(hit.px, hit.py, hit.pz, isHead ? 18 : 12, fx, fy, fz);

    if (p.fromPlayer) {
      _recoilState.hitmarkerT = isHead ? 0.22 : 0.14;
      _recoilState.hitmarkerHead = isHead;
      _deps.onHitmarkerSound?.(isHead);
    }

    _deps.onHitHumanoid?.(hit.kind, hit.ref, hit.extraRef, {
      fromPlayer: p.fromPlayer,
      weaponKey: p.weaponKey,
      dmgAmt: finalDmg,
      headKill: isHead && p.headKill && (p.weaponKey !== 'esc' || p.dist < 18),
      fx, fy, fz,
      impulse: p.impulse * dmgMul,
      hitZone: zone,
      nodeA: hit.nodeA,
      nodeB: hit.nodeB,
      segT: hit.segT,
      pointX: hit.px,
      pointY: hit.py,
      pointZ: hit.pz
    });

    p.active = false;
    p.m.visible = false;
    return;
  }

  if (hit.kind === 'receptionist') {
    _deps.spawnBlood?.(hit.px, hit.py, hit.pz, 14, fx, fy, fz);
    if (p.fromPlayer) {
      _recoilState.hitmarkerT = 0.16;
      _recoilState.hitmarkerHead = hit.zone === 'head';
      _deps.onHitmarkerSound?.(hit.zone === 'head');
    }
    _deps.onHitReceptionist?.(hit.ref, hit.px, hit.py, hit.pz);
    p.active = false;
    p.m.visible = false;
    return;
  }

  if (hit.kind === 'armoryVendor') {
    _deps.spawnBlood?.(hit.px, hit.py, hit.pz, 14, fx, fy, fz);
    if (p.fromPlayer) {
      _recoilState.hitmarkerT = 0.16;
      _recoilState.hitmarkerHead = hit.zone === 'head';
      _deps.onHitmarkerSound?.(hit.zone === 'head');
    }
    _deps.onHitArmoryVendor?.(hit.ref, p.baseDmg || 25, hit.zone === 'head', hit.px, hit.py, hit.pz);
    p.active = false;
    p.m.visible = false;
    return;
  }

  if (hit.kind === 'remotePlayer') {
    const rp = hit.ref;
    const isHead = hit.zone === 'head';
    const zoneMul = isHead ? 2.1 : (hit.zone === 'chest' || hit.zone === 'abdomen' ? 1.0 : 0.78);
    const finalDmg = Math.max(4, Math.round((p.baseDmg || 25) * dmgMul * zoneMul));
    _deps.spawnBlood?.(hit.px, hit.py, hit.pz, isHead ? 18 : 11, fx, fy, fz);
    if (p.fromPlayer) {
      _recoilState.hitmarkerT = 0.18;
      _recoilState.hitmarkerHead = isHead;
      _deps.onHitmarkerSound?.(isHead);
    }
    if (rp && rp.id) {
      reportHitRemotePlayer(rp.id, {
        dmg: finalDmg,
        weapon: p.weaponKey || 'pist',
        head: isHead,
        fx, fy, fz
      });
    }
    p.active = false;
    p.m.visible = false;
    return;
  }

  if (hit.kind === 'player') {
    _deps.spawnBlood?.(hit.px, hit.py, hit.pz, 10, fx, fy, fz);
    _deps.onHitPlayer?.(p.baseDmg, fx, fy, fz, hit.zone || 'chest');
    p.active = false;
    p.m.visible = false;
    return;
  }

  if (hit.kind === 'vehicle') {
    const v = hit.ref;
    if (hit.matType === 'tire') {
      punctureVehicleTire(v, hit.wheelIdx, { x: hit.px, y: hit.py, z: hit.pz });
      damageVehicle(v, p.vehDmg * 0.45, false, { x: hit.px, y: hit.py, z: hit.pz });
      p.active = false;
      p.m.visible = false;
      return;
    }
    if (hit.matType === 'glass') {
      shatterVehicleGlass(v);
      spawnBulletDecal(hit.px, hit.py, hit.pz, hit.nx, hit.ny, hit.nz, 'glass', v.m);
      _deps.spawnSparks?.(hit.px, hit.py, hit.pz, 9, 0xd8f3ff);
      _deps.onImpactSound?.('glass');
      damageVehicle(v, p.vehDmg * 0.35, false, { x: hit.px, y: hit.py, z: hit.pz });
      /* Penetrar el vidrio una vez con leve atenuación para poder alcanzar al conductor/ocupante */
      if (!p.penetratedGlass) {
        p.penetratedGlass = true;
        p.x = hit.px + fx * 0.14;
        p.y = hit.py + fy * 0.14;
        p.z = hit.pz + fz * 0.14;
        p.vx *= 0.82;
        p.vy *= 0.82;
        p.vz *= 0.82;
        p.baseDmg *= 0.85;
        return;
      }
      p.active = false;
      p.m.visible = false;
      return;
    }

    /* Chapa metálica / motor */
    spawnBulletDecal(hit.px, hit.py, hit.pz, hit.nx, hit.ny, hit.nz, 'metal', v.m);
    _deps.spawnSparks?.(hit.px, hit.py, hit.pz, 10, 0xffd166);
    _deps.onImpactSound?.('metal');
    damageVehicle(v, p.vehDmg * dmgMul, hit.isEngine, { x: hit.px, y: hit.py, z: hit.pz });
    /* Pequeño empujón físico al auto */
    if (!v.destroyed && v.vx != null) {
      v.vx += fx * 0.18;
      v.vz += fz * 0.18;
    }
    p.active = false;
    p.m.visible = false;
    return;
  }

  if (hit.kind === 'crate') {
    const c = hit.ref;
    c.vx = (c.vx || 0) + fx * (p.impulse * 0.55);
    c.vz = (c.vz || 0) + fz * (p.impulse * 0.55);
    c._placed = false;
    spawnBulletDecal(hit.px, hit.py, hit.pz, hit.nx, hit.ny, hit.nz, 'wood', c.m);
    _deps.spawnSparks?.(hit.px, hit.py, hit.pz, 7, 0xc49a6c);
    spawnPuffs(hit.px, hit.py, hit.pz, 3, 0xb8936a, 1.8, 0.5, 1.8, 0.2, 0.45);
    _deps.onImpactSound?.('wood');
    p.active = false;
    p.m.visible = false;
    return;
  }

  /* Mundo estático / terreno */
  const mt = hit.matType || 'concrete';
  if (mt === 'glass') {
    spawnBulletDecal(hit.px, hit.py, hit.pz, hit.nx, hit.ny, hit.nz, 'glass');
    _deps.spawnSparks?.(hit.px, hit.py, hit.pz, 10, 0xd8f3ff);
    _deps.onImpactSound?.('glass');
  } else if (mt === 'metal') {
    spawnBulletDecal(hit.px, hit.py, hit.pz, hit.nx, hit.ny, hit.nz, 'metal');
    _deps.spawnSparks?.(hit.px, hit.py, hit.pz, 10, 0xffd166);
    _deps.onImpactSound?.('metal');
  } else if (mt === 'wood') {
    spawnBulletDecal(hit.px, hit.py, hit.pz, hit.nx, hit.ny, hit.nz, 'wood');
    _deps.spawnSparks?.(hit.px, hit.py, hit.pz, 6, 0xc49a6c);
    spawnPuffs(hit.px, hit.py, hit.pz, 3, 0xa8845c, 1.6, 0.4, 1.5, 0.2, 0.42);
    _deps.onImpactSound?.('wood');
  } else if (mt === 'dirt') {
    spawnPuffs(hit.px, hit.py + 0.05, hit.pz, 5, 0x8d7b60, 2.2, 1.2, 3.0, 0.28, 0.62);
    _deps.onImpactSound?.('dirt');
  } else {
    /* Concreto / asfalto / ladrillo */
    spawnBulletDecal(hit.px, hit.py, hit.pz, hit.nx, hit.ny, hit.nz, 'concrete');
    _deps.spawnSparks?.(hit.px, hit.py, hit.pz, 6, 0xffe4a0);
    spawnPuffs(hit.px + hit.nx * 0.08, hit.py + hit.ny * 0.08, hit.pz + hit.nz * 0.08, 4, 0xc8c4bc, 2.0, 0.6, 2.0, 0.24, 0.55);
    _deps.onImpactSound?.('concrete');
  }

  p.active = false;
  p.m.visible = false;
}

/* ---------- Bucle por frame: balas físicas, recoil/bloom, casquillos, humo/fuego vehicular ---------- */
const _projHit = { kind: null, t: 0, px: 0, py: 0, pz: 0, nx: 0, ny: 1, nz: 0, matType: '', ref: null, extraRef: null, zone: 'chest', nodeA: 3, nodeB: 3, segT: 0, wheelIdx: -1, isEngine: false };
let _vehSmokeAcc = 0;

export function updateBallistics(dt) {
  if (dt <= 0) return;
  const { P, input, fx, G } = GameState;

  /* 1. Recuperación suave de bloom, retroceso de cámara y hitmarker */
  const spec = BALLISTICS_SPEC[P.cur] || BALLISTICS_SPEC.pist;
  if (_recoilState.bloom > 0) {
    _recoilState.bloom = Math.max(0, _recoilState.bloom - spec.bloomDecay * 0.015 * dt * (input.firing ? 0.35 : 1.0));
  }

  /* Descontar compensación manual del jugador (si baja la mira para controlar la ráfaga, no pelearle al soltar) */
  const curCamPitch = input.camPitch || 0;
  const curCamYaw = input.camYaw || 0;
  if (_recoilState.lastTrackingValid) {
    const userDPitch = curCamPitch - _recoilState.lastCamPitch;
    if (Math.abs(userDPitch) > 0.25) {
      /* Reset externo de cámara (entrada a interior, respawn, intro): reiniciar estado de recoil */
      _recoilState.targetPitch = 0;
      _recoilState.targetYaw = 0;
      _recoilState.appliedPitch = 0;
      _recoilState.appliedYaw = 0;
      _recoilState.holdT = 0;
      _recoilState.burstCount = 0;
    } else {
      if (userDPitch < 0 && _recoilState.appliedPitch > 0) {
        const compP = Math.min(_recoilState.appliedPitch, -userDPitch);
        _recoilState.appliedPitch -= compP;
        _recoilState.targetPitch = Math.max(_recoilState.appliedPitch, _recoilState.targetPitch - compP);
      }
      const rawDYaw = curCamYaw - _recoilState.lastCamYaw;
      const userDYaw = Math.atan2(Math.sin(rawDYaw), Math.cos(rawDYaw));
      if (_recoilState.appliedYaw !== 0 && userDYaw * _recoilState.appliedYaw < 0) {
        const compY = Math.min(Math.abs(_recoilState.appliedYaw), Math.abs(userDYaw));
        const sY = Math.sign(_recoilState.appliedYaw);
        _recoilState.appliedYaw -= sY * compY;
        _recoilState.targetYaw -= sY * Math.min(Math.abs(_recoilState.targetYaw), compY);
      }
    }
  }

  if (!P.cur || P.veh || P.passenger || G.busy) {
    _recoilState.holdT = 0;
    _recoilState.targetPitch *= Math.exp(-12 * dt);
    _recoilState.targetYaw *= Math.exp(-12 * dt);
    _recoilState.burstCount = 0;
  } else if (_recoilState.holdT > 0) {
    _recoilState.holdT = Math.max(0, _recoilState.holdT - dt);
  } else {
    const recDecay = Math.exp(-(spec.recoilReturn || 8.8) * dt);
    _recoilState.targetPitch *= recDecay;
    _recoilState.targetYaw *= recDecay;
    if (Math.abs(_recoilState.targetPitch) < 1e-4) _recoilState.targetPitch = 0;
    if (Math.abs(_recoilState.targetYaw) < 1e-4) _recoilState.targetYaw = 0;
    if (_recoilState.targetPitch < 0.002) _recoilState.burstCount = 0;
  }

  /* Aplicar delta suave de retroceso a la cámara (subida rápida, retorno progresivo al soltar) */
  const snapRate = spec.recoilSnap || 25;
  const pitchRate = _recoilState.targetPitch > _recoilState.appliedPitch ? snapRate : 14;
  const yawRate = Math.abs(_recoilState.targetYaw) > Math.abs(_recoilState.appliedYaw) ? snapRate : 14;
  const nextAppliedPitch = _recoilState.appliedPitch + (_recoilState.targetPitch - _recoilState.appliedPitch) * (1 - Math.exp(-pitchRate * dt));
  const nextAppliedYaw = _recoilState.appliedYaw + (_recoilState.targetYaw - _recoilState.appliedYaw) * (1 - Math.exp(-yawRate * dt));
  const dPitch = nextAppliedPitch - _recoilState.appliedPitch;
  const dYaw = nextAppliedYaw - _recoilState.appliedYaw;
  if (Math.abs(dPitch) > 1e-5 || Math.abs(dYaw) > 1e-5) {
    const prevP = input.camPitch || 0;
    const clampedP = cl(prevP + dPitch, -0.58, 0.72);
    input.camPitch = clampedP;
    input.camYaw = (input.camYaw || 0) + dYaw;
    _recoilState.appliedPitch += (clampedP - prevP);
    _recoilState.appliedYaw = nextAppliedYaw;
  }
  _recoilState.lastCamPitch = input.camPitch || 0;
  _recoilState.lastCamYaw = input.camYaw || 0;
  _recoilState.lastTrackingValid = true;

  if (_recoilState.hitmarkerT > 0) {
    _recoilState.hitmarkerT = Math.max(0, _recoilState.hitmarkerT - dt);
  }

  /* Publicar estado de crosshair dinámico para UI */
  fx.crosshairSpread = cl((_recoilState.bloom / 0.055) + (P.cur === 'esc' ? 0.55 : 0), 0, 1.5);
  fx.hitmarkerT = _recoilState.hitmarkerT;
  fx.hitmarkerHead = _recoilState.hitmarkerHead;

  /* 2. Avanzar proyectiles físicos 3D con colisión continua barrida */
  const subDt = Math.min(dt, 0.04);
  for (let i = 0; i < MAX_PROJ; i++) {
    const p = _projectiles[i];
    if (!p.active) continue;

    const prevX = p.x, prevY = p.y, prevZ = p.z;
    p.vy -= p.gravity * subDt;
    const nextX = prevX + p.vx * subDt;
    const nextY = prevY + p.vy * subDt;
    const nextZ = prevZ + p.vz * subDt;

    _v0.set(prevX, prevY, prevZ);
    _v1.set(nextX, nextY, nextZ);

    const hit = testSegmentAllTargets(_v0, _v1, {
      fromPlayer: p.fromPlayer,
      shooterRef: p.shooterRef,
      bulletRad: 0.036,
      includeRagdoll: true,
      includeVehicles: true,
      includeWorld: true
    }, _projHit);

    if (hit) {
      p.dist += _projHit.t;
      p.x = _projHit.px;
      p.y = _projHit.py;
      p.z = _projHit.pz;
      resolveProjectileImpact(p, _projHit);
      if (p.active) orientTracerMesh(p, prevX, prevY, prevZ);
    } else {
      const stepDist = Math.hypot(nextX - prevX, nextY - prevY, nextZ - prevZ);
      p.x = nextX;
      p.y = nextY;
      p.z = nextZ;
      p.dist += stepDist;
      if (p.dist >= p.maxRange || p.y < -15) {
        p.active = false;
        p.m.visible = false;
      } else {
        orientTracerMesh(p, prevX, prevY, prevZ);
      }
    }
  }

  /* 3. Actualizar casquillos expulsados */
  for (let i = 0; i < _casings.length; i++) {
    const c = _casings[i];
    if (!c || c.life <= 0) continue;
    c.life -= dt;
    if (c.life <= 0) {
      c.m.visible = false;
      continue;
    }
    if (c.bounces < 3) {
      c.vy -= 14.5 * dt;
      c.x += c.vx * dt;
      c.y += c.vy * dt;
      c.z += c.vz * dt;
      const gy = (G.inside >= 0 ? 0.02 : onSlab(c.x, c.z) + 0.02);
      if (c.y <= gy) {
        c.y = gy;
        c.vy = Math.abs(c.vy) * 0.38;
        c.vx *= 0.52;
        c.vz *= 0.52;
        c.rx *= 0.45;
        c.ry *= 0.45;
        c.rz *= 0.45;
        c.bounces++;
        if (c.bounces >= 3 || Math.abs(c.vy) < 0.25) {
          c.vx = c.vy = c.vz = 0;
          c.bounces = 3;
        }
      }
      c.m.position.set(c.x, c.y, c.z);
      c.m.rotation.x += c.rx * dt;
      c.m.rotation.y += c.ry * dt;
      c.m.rotation.z += c.rz * dt;
    }
  }

  /* 4. Actualizar humo / fuego de vehículos dañados */
  if (_damagedVehs.size > 0 && G.inside < 0) {
    _vehSmokeAcc += dt;
    const emitNow = _vehSmokeAcc >= 0.09;
    if (emitNow) _vehSmokeAcc = 0;

    for (const v of _damagedVehs) {
      if (!v || !v.m) { _damagedVehs.delete(v); continue; }
      const specV = getVehHitSpec(v);
      const ratio = (v.hp != null ? v.hp : specV.maxHp) / specV.maxHp;
      if (v.burning && !v.destroyed) {
        v._burnT = (v._burnT || 4.0) - dt;
        if (v._burnT <= 0) {
          explodeVehicle(v);
          continue;
        }
      }
      if (emitNow && v.m.visible) {
        const sinA = Math.sin(v.a || 0), cosA = Math.cos(v.a || 0);
        const hx = v.m.position.x + sinA * specV.engZ;
        const hy = v.m.position.y + specV.hBody + 0.1;
        const hz = v.m.position.z + cosA * specV.engZ;
        if (v.destroyed) {
          if (Math.random() < 0.45) spawnPuffs(hx, hy, hz, 1, 0x222222, 0.8, 1.4, 2.8, 0.6, 1.3);
        } else if (v.burning) {
          spawnPuffs(hx, hy, hz, 2, 0xff6d00, 1.1, 1.8, 3.6, 0.22, 0.45);
          spawnPuffs(hx, hy + 0.35, hz, 2, 0x2b2b2b, 1.2, 2.0, 3.8, 0.5, 1.0);
        } else if (ratio <= 0.58) {
          spawnPuffs(hx, hy, hz, 1, ratio <= 0.38 ? 0x555555 : 0xd0d4d8, 0.85, 1.4, 2.8, 0.45, 0.9);
        }
      }
    }
  }

  /* 5. Animar esfera de explosión vehicular */
  if (_expFlashT > 0) {
    _expFlashT = Math.max(0, _expFlashT - dt);
    const u = 1 - _expFlashT / _expFlashMaxT;
    _expFlash.scale.setScalar(1.2 + u * 5.8);
    _expFlash.material.opacity = (1 - u) * 0.88;
    if (_expFlashT <= 0) _expFlash.visible = false;
  }

  /* 6. Actualizar pool de puffs (polvo/humo/fuego) */
  if (_pfActive) {
    let any = false;
    for (let i = 0; i < MAX_PUFFS; i++) {
      if (PF_LIFE[i] > 0) {
        PF_LIFE[i] -= dt;
        const o = i * 3;
        PF_POS[o] += PF_VEL[o] * dt;
        PF_POS[o + 1] += PF_VEL[o + 1] * dt;
        PF_POS[o + 2] += PF_VEL[o + 2] * dt;
        PF_VEL[o] *= Math.exp(-2.2 * dt);
        PF_VEL[o + 1] *= Math.exp(-1.1 * dt);
        PF_VEL[o + 2] *= Math.exp(-2.2 * dt);
        any = true;
      } else if (PF_POS[i * 3 + 1] !== -90) {
        PF_POS[i * 3 + 1] = -90;
        any = true;
      }
    }
    pfGeo.attributes.position.needsUpdate = true;
    _pfActive = any;
    pfPts.visible = any;
  }
}

/* ---------- Inicialización y limpieza al reiniciar partida ---------- */
export function initBallistics(deps = {}) {
  Object.assign(_deps, deps);
  registerResetHandler(() => {
    for (let i = 0; i < MAX_PROJ; i++) {
      _projectiles[i].active = false;
      _projectiles[i].m.visible = false;
    }
    for (let i = 0; i < _decals.length; i++) {
      const d = _decals[i];
      if (d && d.m) {
        if (d.parent && d.m.parent === d.parent) d.parent.remove(d.m);
        d.parent = null;
        d.m.visible = false;
      }
    }
    _decalHead = 0;
    for (let i = 0; i < _casings.length; i++) {
      if (_casings[i]) {
        _casings[i].life = 0;
        _casings[i].m.visible = false;
      }
    }
    _damagedVehs.clear();
    _expFlashT = 0;
    _expFlash.visible = false;
    for (let i = 0; i < MAX_PUFFS; i++) {
      PF_LIFE[i] = 0;
      PF_POS[i * 3 + 1] = -90;
    }
    pfGeo.attributes.position.needsUpdate = true;
    _pfActive = false;
    pfPts.visible = false;

    _recoilState.bloom = 0;
    _recoilState.targetPitch = 0;
    _recoilState.targetYaw = 0;
    _recoilState.appliedPitch = 0;
    _recoilState.appliedYaw = 0;
    _recoilState.holdT = 0;
    _recoilState.burstCount = 0;
    _recoilState.driftSign = 1;
    _recoilState.lastCamPitch = 0;
    _recoilState.lastCamYaw = 0;
    _recoilState.lastTrackingValid = false;
    _recoilState.hitmarkerT = 0;
    _recoilState.hitmarkerHead = false;
    _recoilState.aimHasLock = false;
    invalidateBallisticsIndex();
  });
}
