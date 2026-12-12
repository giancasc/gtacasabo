/* ===== src/entities.js — Entidades 3D, GLB selectivos, pools VFX, Wanted 1-3★, combate y AI ===== */
import {
  GameState, SCRATCH, P_, O, DEALERSHIP_BI, DEALERSHIP_BJ, YKX, YKZ, YK_ANG, LAMBO_X, LAMBO_Z, LAMBO_ANG, MANSION_BI, MANSION_BJ, EVX, EVZ,
  SX0, SZ0, GUN, PERSON_SCALE,
  rnd, pick, cl, es_, isMatchDay, getMatchScore, after, registerResetHandler
} from './state.js';
import {
  R, S, WORLD_ROOT, INTERIORS_ROOT, W2, M, hl, GL, peuGlow, tailMat, rearWMat, tracerMat, rg,
  UNIT_BOX, UNIT_CYL, UNIT_SPH, UNIT_SPH_HI, UNIT_HAIR_HI, UNIT_CRATE, UNIT_TRACER,
  BlobShadows, disposeObj, markShared, FrustumCull, onGraphicsApply
} from './graphics.js';
import { onSlab, spot, label, out, worldRefs, explanadaEastX } from './world.js';
import { hit, rayWall, updateVehicleWheels } from './physics.js';
import {
  createHumanoid, setShirtColor, resetShirtColor, setHumanoidSkin, attachToBone, attachAuto,
  resetHumanoidPose, animateHumanoid, applyBoxingGuard, triggerWeaponRecoil, stepWeaponRecoil, resetWeaponRecoil, disposeHumanoid, setF, bubble
} from './humanoid.js';
import { RagdollSystem, testCapsuleVsHumanoid } from './ragdoll.js';
import {
  initBallistics, firePlayerWeapon, fireEnemyBullet,
  updateCrosshairAim, updateBallistics
} from './ballistics.js';

export { setF, bubble, attachAuto, animateHumanoid };

/* Inicialización defensiva del contrato compartido */
GameState.hooks = GameState.hooks || {};
GameState.fx = GameState.fx || {};
if (GameState.P.wantTimer == null) GameState.P.wantTimer = 0;

let _say = () => {};
let _snd = () => {};
let _sms = () => {};
let _onPlayerFaint = () => {};

let _emptyGunCd = 0;
let _aimPoseT = 0;
let _guardPoseT = 0;
let _crimeScore = 0;
let _wasInStadium = false;
let _whistleCd = 0;
let _kickoffWhistled = -1;
let _fulltimeWhistled = -1;
let _sirenWasActive = false;
let _entFrame = 0;
let _glbLoadStarted = false;
const _nightFrontMats = [];
const _nightBackMats = [];

const SIDEWALK_OFFS = [7.2, P_ - 7.2];
const _policeCtrl = { steer: 0, throttle: 0, brake: 0 };
const _walkParams = { ph: 0, speed: 0, lockArmR: false };
const _runParams = { ph: 0, speed: 0, lockArmR: false };
const _idleParams = { noArm: false, lockArmR: false, onPuff: null };
const _punchParams = { u: 0, side: 1, isMoving: false, pitch: 0 };

/* Scratch reutilizable para colisiones físicas 3D de puños y bate (cero alocaciones por frame) */
const _fistPrev = new THREE.Vector3();
const _fistCur = new THREE.Vector3();
const _batHandle = new THREE.Vector3();

/* Constantes y scratch reutilizable para apuntado por mira de hierro (AK-47 Silenciada en 1ª persona) */
const AK_SLOT_BASE_POS = new THREE.Vector3(0.01, 0.03, -0.02);
const AK_SLOT_BASE_QUAT = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0.16, 0));
const AK_FP_SIGHT_Y = 0.1315;
const AK_FP_CAM_Z = 0.085;
const _akWorldUp = new THREE.Vector3(0, 1, 0);
const _akXAxis = new THREE.Vector3();
const _akYAxis = new THREE.Vector3();
const _akZAxis = new THREE.Vector3();
const _akBasis = new THREE.Matrix4();
const _akGunInv = new THREE.Matrix4();
const _akWorldPos = new THREE.Vector3();
const _akWorldQuat = new THREE.Quaternion();
const _akGunWorldQuat = new THREE.Quaternion();
const _akAdsLocalPos = new THREE.Vector3();
const _akAdsLocalQuat = new THREE.Quaternion();
const _batTip = new THREE.Vector3();
const _eFistPrev = new THREE.Vector3();
const _eFistCur = new THREE.Vector3();
const _cratePt = new THREE.Vector3();
const _meleeCandHit = { hit: false, s: 0, zone: 'chest', nodeA: 3, nodeB: 3, segT: 0, pointX: 0, pointY: 0, pointZ: 0 };
const _meleeBestHit = {
  kind: '', ref: null, trRef: null,
  s: 1e9, zone: 'chest', nodeA: 3, nodeB: 3, segT: 0,
  pointX: 0, pointY: 0, pointZ: 0
};
const _enemyHitRes = { hit: false, s: 0, zone: 'chest', nodeA: 3, nodeB: 3, segT: 0, pointX: 0, pointY: 0, pointZ: 0 };

function animStep(idx, distSq, perf) {
  const d1 = perf ? 484 : 1024;
  if (distSq < d1) return 1;
  const d2 = perf ? 2304 : 4225;
  if (distSq < d2) return ((_entFrame + idx) & 1) === 0 ? 2 : 0;
  return ((_entFrame + idx) & 3) === 0 ? 4 : 0;
}

/* ---------- Builders con geometrías unitarias compartidas (ítem 2.4 + ruedas giratorias 3.3) ---------- */
export function bx(g, w, h, d, c, x, y, z, mt, cast = false) {
  const m = new THREE.Mesh(UNIT_BOX, mt || M(c));
  m.scale.set(w, h, d);
  m.position.set(x, y, z);
  m.castShadow = cast;
  g.add(m);
  return m;
}

export function wheel(g, x, z, r = 0.4) {
  const susp = new THREE.Group();
  susp.position.set(x, r, z);
  const isFront = z > 0.05;
  susp.userData.wheelRig = true;
  susp.userData.radius = r;
  susp.userData.isFront = isFront;

  const steer = new THREE.Group();
  steer.name = '__wSteer';
  susp.add(steer);

  const spin = new THREE.Group();
  spin.name = '__wSpin';
  steer.add(spin);

  const tire = new THREE.Mesh(UNIT_CYL, M(0x161616));
  tire.scale.set(r, 0.3, r);
  tire.rotation.z = Math.PI / 2;
  spin.add(tire);

  const rim = new THREE.Mesh(UNIT_CYL, M(0x9ea7ad));
  rim.scale.set(r * 0.54, 0.315, r * 0.54);
  rim.rotation.z = Math.PI / 2;
  spin.add(rim);

  const spoke = new THREE.Mesh(UNIT_BOX, M(0xdce2e6));
  spoke.scale.set(0.325, r * 0.96, r * 0.16);
  spin.add(spoke);

  g.add(susp);
  if (!g.wheels) g.wheels = [];
  g.wheels.push({
    susp,
    steer,
    spin,
    radius: r,
    isFront,
    baseX: x,
    baseY: r,
    baseZ: z,
    suspY: 0,
    suspVel: 0,
    spinAng: 0,
    steerAng: 0
  });
  return susp;
}

/* ---------- Extracción y armado de pivotes de ruedas para modelos GLB ---------- */
function collectWheelRigs(root) {
  if (!root) return null;
  const list = [];
  root.traverse(o => {
    if (o.userData && o.userData.wheelRig) {
      const steer = o.getObjectByName('__wSteer') || o;
      const spin = o.getObjectByName('__wSpin') || steer;
      list.push({
        susp: o,
        steer,
        spin,
        radius: o.userData.radius || 0.4,
        isFront: !!o.userData.isFront,
        baseX: o.position.x,
        baseY: o.position.y,
        baseZ: o.position.z,
        suspY: 0,
        suspVel: 0,
        spinAng: 0,
        steerAng: 0
      });
    }
  });
  return list.length ? list : null;
}

function rigWheelObjects(w, entries) {
  if (!w || !entries || !entries.length) return;
  w.updateMatrixWorld(true);
  const bb = new THREE.Box3();
  const tmpBb = new THREE.Box3();
  const center = new THREE.Vector3();
  const size = new THREE.Vector3();

  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    const spinObjs = (entry.spin || []).filter(Boolean);
    const steerObjs = (entry.steer || []).filter(Boolean);
    if (!spinObjs.length) continue;

    bb.makeEmpty();
    for (let j = 0; j < spinObjs.length; j++) {
      tmpBb.setFromObject(spinObjs[j]);
      bb.union(tmpBb);
    }
    if (bb.isEmpty()) continue;

    bb.getCenter(center);
    bb.getSize(size);
    const radius = entry.radius || Math.max(0.16, Math.max(size.y, size.z) * 0.5);
    const isFront = entry.isFront != null ? !!entry.isFront : (center.z > 0.05);

    const susp = new THREE.Group();
    susp.name = '__wSusp_' + i;
    susp.position.copy(center);
    susp.userData.wheelRig = true;
    susp.userData.radius = radius;
    susp.userData.isFront = isFront;

    const steer = new THREE.Group();
    steer.name = '__wSteer';
    susp.add(steer);

    const spin = new THREE.Group();
    spin.name = '__wSpin';
    steer.add(spin);

    w.add(susp);
    w.updateMatrixWorld(true);

    for (let j = 0; j < spinObjs.length; j++) {
      spin.attach(spinObjs[j]);
    }
    for (let j = 0; j < steerObjs.length; j++) {
      steer.attach(steerObjs[j]);
    }
  }
}

function splitMeshByPredicate(mesh, w, classifyFn) {
  if (!mesh || !mesh.isMesh || !mesh.geometry) return {};
  w.updateMatrixWorld(true);
  const geom = mesh.geometry;
  const posAttr = geom.attributes.position;
  if (!posAttr) return {};
  const normAttr = geom.attributes.normal || null;
  const uvAttr = geom.attributes.uv || null;
  const colAttr = geom.attributes.color || null;
  const idxAttr = geom.index;

  const matW = mesh.matrixWorld;
  const normMat = new THREE.Matrix3().getNormalMatrix(matW);
  const v0 = new THREE.Vector3(), v1 = new THREE.Vector3(), v2 = new THREE.Vector3();
  const nTmp = new THREE.Vector3();
  const buckets = new Map();

  const triCount = idxAttr ? (idxAttr.count / 3) | 0 : (posAttr.count / 3) | 0;
  const flipWinding = matW.determinant() < 0;
  for (let t = 0; t < triCount; t++) {
    const i0 = idxAttr ? idxAttr.getX(t * 3) : t * 3;
    let i1 = idxAttr ? idxAttr.getX(t * 3 + 1) : t * 3 + 1;
    let i2 = idxAttr ? idxAttr.getX(t * 3 + 2) : t * 3 + 2;
    if (flipWinding) {
      const tmp = i1; i1 = i2; i2 = tmp;
    }

    v0.fromBufferAttribute(posAttr, i0).applyMatrix4(matW);
    v1.fromBufferAttribute(posAttr, i1).applyMatrix4(matW);
    v2.fromBufferAttribute(posAttr, i2).applyMatrix4(matW);

    const cx = (v0.x + v1.x + v2.x) / 3;
    const cy = (v0.y + v1.y + v2.y) / 3;
    const cz = (v0.z + v1.z + v2.z) / 3;

    const key = classifyFn(cx, cy, cz, v0, v1, v2);
    if (!key) continue;

    let b = buckets.get(key);
    if (!b) {
      b = { pos: [], norm: normAttr ? [] : null, uv: uvAttr ? [] : null, col: colAttr ? [] : null };
      buckets.set(key, b);
    }

    b.pos.push(v0.x, v0.y, v0.z, v1.x, v1.y, v1.z, v2.x, v2.y, v2.z);
    if (b.norm) {
      nTmp.fromBufferAttribute(normAttr, i0).applyMatrix3(normMat).normalize();
      b.norm.push(nTmp.x, nTmp.y, nTmp.z);
      nTmp.fromBufferAttribute(normAttr, i1).applyMatrix3(normMat).normalize();
      b.norm.push(nTmp.x, nTmp.y, nTmp.z);
      nTmp.fromBufferAttribute(normAttr, i2).applyMatrix3(normMat).normalize();
      b.norm.push(nTmp.x, nTmp.y, nTmp.z);
    }
    if (b.uv) {
      b.uv.push(
        uvAttr.getX(i0), uvAttr.getY(i0),
        uvAttr.getX(i1), uvAttr.getY(i1),
        uvAttr.getX(i2), uvAttr.getY(i2)
      );
    }
    if (b.col) {
      b.col.push(
        colAttr.getX(i0), colAttr.getY(i0), colAttr.getZ(i0),
        colAttr.getX(i1), colAttr.getY(i1), colAttr.getZ(i1),
        colAttr.getX(i2), colAttr.getY(i2), colAttr.getZ(i2)
      );
    }
  }

  const outMeshes = {};
  buckets.forEach((b, key) => {
    if (!b.pos.length) return;
    const ng = new THREE.BufferGeometry();
    ng.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
    if (b.norm) ng.setAttribute('normal', new THREE.Float32BufferAttribute(b.norm, 3));
    else ng.computeVertexNormals();
    if (b.uv) ng.setAttribute('uv', new THREE.Float32BufferAttribute(b.uv, 2));
    if (b.col) ng.setAttribute('color', new THREE.Float32BufferAttribute(b.col, 3));
    markShared(ng);
    const nm = new THREE.Mesh(ng, mesh.material);
    nm.castShadow = mesh.castShadow;
    nm.receiveShadow = mesh.receiveShadow;
    nm.name = (mesh.name || 'part') + '_' + key;
    w.add(nm);
    outMeshes[key] = nm;
  });

  if (mesh.parent) mesh.parent.remove(mesh);
  return outMeshes;
}

/* ---------- Fusión en runtime de sub-meshes GLB por ámbito animado (chasis, puertas, ruedas, armas) ---------- */
const _vehShadowProxyMat = markShared(new THREE.MeshBasicMaterial({
  colorWrite: false,
  depthWrite: false
}));
const _vehLodScaleByQ = [0.55, 0.75, 1.0, 1.15];
const _mergedLambertMats = new Map();
const _mergedBasicMats = new Map();
const _mergedPhongMats = new Map();

function getMergedSolidMat(mat, key) {
  if (mat.isMeshBasicMaterial) {
    let m = _mergedBasicMats.get(key);
    if (!m) {
      m = markShared(new THREE.MeshBasicMaterial({
        color: 0xffffff,
        vertexColors: true,
        side: mat.side
      }));
      _mergedBasicMats.set(key, m);
    }
    return m;
  }
  if (mat.isMeshPhongMaterial) {
    let m = _mergedPhongMats.get(key);
    if (!m) {
      m = markShared(new THREE.MeshPhongMaterial({
        color: 0xffffff,
        vertexColors: true,
        specular: mat.specular ? mat.specular.clone() : new THREE.Color(0x555555),
        shininess: mat.shininess != null ? mat.shininess : 30,
        emissive: mat.emissive ? mat.emissive.clone() : new THREE.Color(0x000000),
        emissiveIntensity: mat.emissiveIntensity != null ? mat.emissiveIntensity : 1,
        side: mat.side
      }));
      _mergedPhongMats.set(key, m);
    }
    return m;
  }
  let m = _mergedLambertMats.get(key);
  if (!m) {
    m = markShared(new THREE.MeshLambertMaterial({
      color: 0xffffff,
      vertexColors: true,
      emissive: mat.emissive ? mat.emissive.clone() : new THREE.Color(0x000000),
      emissiveIntensity: mat.emissiveIntensity != null ? mat.emissiveIntensity : 1,
      side: mat.side
    }));
    _mergedLambertMats.set(key, m);
  }
  return m;
}

function isProtectedVehicleMat(mat) {
  if (!mat) return true;
  if (mat.map || mat.emissiveMap || mat.normalMap || mat.transparent || mat.vertexColors) return true;
  if (mat === hl || mat === tailMat || mat === peuGlow) return true;
  if (mat.userData && mat.userData.nc) return true;
  const nm = mat.name || '';
  if (nm === 'caarPaint' || nm === 'car_rally_peugeot_208_wrxNone1') return true;
  if (_nightFrontMats.indexOf(mat) >= 0 || _nightBackMats.indexOf(mat) >= 0) return true;
  return false;
}

function getSolidMergeBucketKey(mat) {
  if (mat.isMeshBasicMaterial) {
    return 'basic|' + mat.side;
  }
  if (mat.isMeshPhongMaterial) {
    const sp = mat.specular ? mat.specular.getHex() : 0;
    const sh = Math.round(mat.shininess != null ? mat.shininess : 30);
    const em = mat.emissive ? mat.emissive.getHex() : 0;
    const ei = Math.round((mat.emissiveIntensity != null ? mat.emissiveIntensity : 1) * 100);
    return 'phong|' + mat.side + '|' + sp + '|' + sh + '|' + em + '|' + ei;
  }
  const em = mat.emissive ? mat.emissive.getHex() : 0;
  const ei = Math.round((mat.emissiveIntensity != null ? mat.emissiveIntensity : 1) * 100);
  return 'lambert|' + mat.side + '|' + em + '|' + ei;
}

function mergeMeshGroupIntoScope(scopeRoot, scopeInv, meshes, finalMat, writeSolidColor) {
  let totalVerts = 0;
  let totalIndices = 0;
  let needUV = !!(finalMat.map || finalMat.emissiveMap || finalMat.normalMap);
  let needColor = !!writeSolidColor;
  let anyReceive = false;

  for (let i = 0; i < meshes.length; i++) {
    const m = meshes[i];
    const g = m.geometry;
    if (!g.attributes.normal) g.computeVertexNormals();
    const vc = g.attributes.position.count;
    totalVerts += vc;
    totalIndices += g.index ? g.index.count : vc;
    if (g.attributes.uv) needUV = true;
    if (g.attributes.color && finalMat.vertexColors) needColor = true;
    if (m.receiveShadow) anyReceive = true;
  }
  if (totalVerts === 0 || totalIndices === 0) return null;

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const uvs = needUV ? new Float32Array(totalVerts * 2) : null;
  const colors = needColor ? new Float32Array(totalVerts * 3) : null;
  const indices = totalVerts > 65535 ? new Uint32Array(totalIndices) : new Uint16Array(totalIndices);

  const relMat = new THREE.Matrix4();
  const normMat = new THREE.Matrix3();
  const vTmp = new THREE.Vector3();
  const nTmp = new THREE.Vector3();

  let vOff = 0;
  let iOff = 0;
  for (let k = 0; k < meshes.length; k++) {
    const m = meshes[k];
    const g = m.geometry;
    const posAttr = g.attributes.position;
    const nrmAttr = g.attributes.normal;
    const uvAttr = g.attributes.uv || null;
    const colAttr = g.attributes.color || null;
    const idxAttr = g.index;
    const vc = posAttr.count;

    relMat.multiplyMatrices(scopeInv, m.matrixWorld);
    normMat.getNormalMatrix(relMat);
    const flipWinding = relMat.determinant() < 0;

    const mc = (writeSolidColor && m.material && m.material.color) ? m.material.color : null;
    const cr = mc ? mc.r : 1;
    const cg = mc ? mc.g : 1;
    const cb = mc ? mc.b : 1;

    for (let i = 0; i < vc; i++) {
      const o3 = (vOff + i) * 3;
      vTmp.fromBufferAttribute(posAttr, i).applyMatrix4(relMat);
      positions[o3]     = vTmp.x;
      positions[o3 + 1] = vTmp.y;
      positions[o3 + 2] = vTmp.z;

      nTmp.fromBufferAttribute(nrmAttr, i).applyMatrix3(normMat).normalize();
      normals[o3]     = nTmp.x;
      normals[o3 + 1] = nTmp.y;
      normals[o3 + 2] = nTmp.z;

      if (uvs) {
        const o2 = (vOff + i) * 2;
        if (uvAttr) {
          uvs[o2]     = uvAttr.getX(i);
          uvs[o2 + 1] = uvAttr.getY(i);
        }
      }
      if (colors) {
        if (colAttr) {
          colors[o3]     = colAttr.getX(i) * cr;
          colors[o3 + 1] = colAttr.getY(i) * cg;
          colors[o3 + 2] = colAttr.getZ(i) * cb;
        } else {
          colors[o3]     = cr;
          colors[o3 + 1] = cg;
          colors[o3 + 2] = cb;
        }
      }
    }

    if (idxAttr) {
      const ic = idxAttr.count;
      if (flipWinding) {
        for (let i = 0; i + 2 < ic; i += 3) {
          indices[iOff++] = idxAttr.getX(i) + vOff;
          indices[iOff++] = idxAttr.getX(i + 2) + vOff;
          indices[iOff++] = idxAttr.getX(i + 1) + vOff;
        }
      } else {
        for (let i = 0; i < ic; i++) {
          indices[iOff++] = idxAttr.getX(i) + vOff;
        }
      }
    } else if (flipWinding) {
      for (let i = 0; i + 2 < vc; i += 3) {
        indices[iOff++] = vOff + i;
        indices[iOff++] = vOff + i + 2;
        indices[iOff++] = vOff + i + 1;
      }
    } else {
      for (let i = 0; i < vc; i++) {
        indices[iOff++] = vOff + i;
      }
    }

    vOff += vc;
    if (m.parent) m.parent.remove(m);
  }

  const mergedGeo = new THREE.BufferGeometry();
  mergedGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  mergedGeo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  if (uvs) mergedGeo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  if (colors) mergedGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  mergedGeo.setIndex(new THREE.BufferAttribute(indices, 1));
  mergedGeo.computeBoundingBox();
  mergedGeo.computeBoundingSphere();
  markShared(mergedGeo);

  const outMesh = new THREE.Mesh(mergedGeo, finalMat);
  outMesh.castShadow = false;
  outMesh.receiveShadow = anyReceive;
  scopeRoot.add(outMesh);
  return outMesh;
}

function optimizeGlbMeshes(rootGroup, mergeSolidColors = true) {
  if (!rootGroup) return;
  rootGroup.updateMatrixWorld(true);

  const scopes = new Map();
  const isScopeNode = (o) => (
    o === rootGroup ||
    o.name === 'Door_FL_Pivot' ||
    o.name === 'Door_FR_Pivot' ||
    o.name === '__wSpin' ||
    o.name === '__wSteer' ||
    !!(o.userData && o.userData.wheelRig)
  );

  const collect = (o, curScope) => {
    const nextScope = isScopeNode(o) ? o : curScope;
    if (o.isMesh && !o.isSkinnedMesh && o.geometry && o.geometry.attributes.position &&
        !Array.isArray(o.material) && !(o.userData && o.userData.isShadowProxy)) {
      let arr = scopes.get(nextScope);
      if (!arr) {
        arr = [];
        scopes.set(nextScope, arr);
      }
      arr.push(o);
    }
    const ch = o.children;
    for (let i = 0; i < ch.length; i++) collect(ch[i], nextScope);
  };
  collect(rootGroup, rootGroup);

  const scopeInv = new THREE.Matrix4();
  for (const [scopeRoot, list] of scopes.entries()) {
    if (list.length <= 1) continue;
    scopeInv.copy(scopeRoot.matrixWorld).invert();

    const exactBuckets = new Map();
    const solidBuckets = new Map();
    for (let i = 0; i < list.length; i++) {
      const m = list[i];
      const mat = m.material;
      if (mergeSolidColors && !isProtectedVehicleMat(mat)) {
        const sk = getSolidMergeBucketKey(mat);
        let sb = solidBuckets.get(sk);
        if (!sb) {
          sb = { repMat: mat, meshes: [] };
          solidBuckets.set(sk, sb);
        }
        sb.meshes.push(m);
      } else {
        let eb = exactBuckets.get(mat);
        if (!eb) {
          eb = [];
          exactBuckets.set(mat, eb);
        }
        eb.push(m);
      }
    }

    for (const [mat, meshes] of exactBuckets.entries()) {
      if (meshes.length <= 1) continue;
      mergeMeshGroupIntoScope(scopeRoot, scopeInv, meshes, mat, false);
    }
    for (const [sk, sb] of solidBuckets.entries()) {
      if (sb.meshes.length <= 1) continue;
      const mergedMat = getMergedSolidMat(sb.repMat, sk);
      mergeMeshGroupIntoScope(scopeRoot, scopeInv, sb.meshes, mergedMat, true);
    }
  }
}

function rigMergedFourWheelGlb(w, radiusHint = 0.355) {
  w.updateMatrixWorld(true);
  const meshes = [];
  w.traverse(o => {
    if (!o.isMesh || !o.geometry || !o.geometry.attributes.position) return;
    let p = o.parent;
    while (p) {
      if (p.name === 'Door_FL_Pivot' || p.name === 'Door_FR_Pivot') return;
      p = p.parent;
    }
    meshes.push(o);
  });
  if (!meshes.length) return;

  /* Detectar centro Z y rango X de cada rueda a partir de los vértices en contacto con el piso (y < 0.08) */
  const quads = {
    FL: { sumZ: 0, cnt: 0, minX: Infinity, maxX: -Infinity },
    FR: { sumZ: 0, cnt: 0, minX: Infinity, maxX: -Infinity },
    RL: { sumZ: 0, cnt: 0, minX: Infinity, maxX: -Infinity },
    RR: { sumZ: 0, cnt: 0, minX: Infinity, maxX: -Infinity }
  };
  const v = new THREE.Vector3();
  for (let m = 0; m < meshes.length; m++) {
    const mesh = meshes[m];
    const pos = mesh.geometry.attributes.position;
    const matW = mesh.matrixWorld;
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(matW);
      if (v.y < 0.08 && Math.abs(v.x) > 0.45 && Math.abs(v.z) > 0.5) {
        const key = (v.z > 0 ? 'F' : 'R') + (v.x > 0 ? 'L' : 'R');
        const q = quads[key];
        q.sumZ += v.z;
        q.cnt++;
        if (v.x < q.minX) q.minX = v.x;
        if (v.x > q.maxX) q.maxX = v.x;
      }
    }
  }

  const zones = [];
  for (const key of ['FL', 'FR', 'RL', 'RR']) {
    const q = quads[key];
    if (q.cnt < 4) continue;
    const cz = q.sumZ / q.cnt;
    const cy = radiusHint;
    const rCut = radiusHint * 1.04;
    const xMin = q.minX - 0.14;
    const xMax = q.maxX + 0.14;
    zones.push({ key, cz, cy, rCut2: rCut * rCut, xMin, xMax, isFront: key[0] === 'F' });
  }
  if (zones.length < 4) return;

  const wheelMeshes = { FL: [], FR: [], RL: [], RR: [] };
  for (let m = 0; m < meshes.length; m++) {
    const parts = splitMeshByPredicate(meshes[m], w, (cx, cy, cz) => {
      for (let z = 0; z < zones.length; z++) {
        const zn = zones[z];
        if (cx >= zn.xMin && cx <= zn.xMax) {
          const dy = cy - zn.cy;
          const dz = cz - zn.cz;
          if (dy * dy + dz * dz <= zn.rCut2) return zn.key;
        }
      }
      return 'body';
    });
    for (const key of ['FL', 'FR', 'RL', 'RR']) {
      if (parts[key]) wheelMeshes[key].push(parts[key]);
    }
  }

  rigWheelObjects(w, zones.map(zn => ({
    spin: wheelMeshes[zn.key],
    isFront: zn.isFront
  })));
}

export function person(shirtCol, pantsCol, skinCol, parent = WORLD_ROOT, opts = null) {
  return createHumanoid(shirtCol, pantsCol, skinCol, parent, opts);
}

export function mkHead(g) {
  /* El esqueleto humanoide ya incluye cuello/cabeza articulados desde su creación */
  return g;
}

export function shirt(c) {
  const pm = GameState.runtime.pm;
  if (pm) setShirtColor(pm, c);
}

/* ---------- LOD de vehículos: malla procedural liviana + GLB detallado intercambiables ---------- */
function wrapLowPoly(g) {
  if (g._lowPoly) return g;
  const low = new THREE.Group();
  const kids = g.children.slice();
  for (let i = 0; i < kids.length; i++) {
    const c = kids[i];
    if (c.userData && c.userData.keep) continue;
    g.remove(c);
    low.add(c);
  }
  g._lowShadowMeshes = [];
  low.traverse(o => { if (o.isMesh && o.castShadow) g._lowShadowMeshes.push(o); });
  g.add(low);
  g._lowPoly = low;
  g._lowWheels = g.wheels || null;
  g._detailMode = 'low';
  g._detailRev = 0;
  return g;
}

export function setVehicleDetail(g, useHigh) {
  if (!g || !g._glb) return;
  const mode = (useHigh && !GameState.O.perf) ? 'high' : 'low';
  if (g._detailMode === mode) return;
  g._detailMode = mode;
  g._detailRev = (g._detailRev || 0) + 1;
  const hi = mode === 'high';
  g._glb.visible = hi;
  g._lowPoly.visible = !hi;
  g.wheels = hi ? (g._glbWheels || null) : g._lowWheels;
  for (let i = 0; i < g.children.length; i++) {
    const c = g.children[i];
    if (c.userData && c.userData.keep) c.position.y = hi ? g._keepYHigh : g._keepYLow;
  }
}

function extractQuatTrack(clip) {
  if (!clip || !clip.tracks || !clip.tracks.length) return null;
  for (let i = 0; i < clip.tracks.length; i++) {
    const tr = clip.tracks[i];
    if (!tr || !tr.name || !tr.times || !tr.times.length) continue;
    if (tr.name.endsWith('.quaternion') && tr.values && tr.values.length >= tr.times.length * 4) {
      return {
        times: tr.times,
        values: tr.values,
        duration: clip.duration > 1e-4 ? clip.duration : tr.times[tr.times.length - 1] || 0.35
      };
    }
  }
  return null;
}

function bindVehicleDoorRig(g, glb, clips) {
  let fl = glb.getObjectByName('Door_FL_Pivot');
  let fr = glb.getObjectByName('Door_FR_Pivot');
  if (!fl && !fr) {
    g._doorRig = null;
    return;
  }
  if (fl) fl.quaternion.set(0, 0, 0, 1);
  if (fr) fr.quaternion.set(0, 0, 0, 1);

  const byName = Object.create(null);
  if (clips) {
    for (let i = 0; i < clips.length; i++) {
      const c = clips[i];
      if (c && c.name) byName[c.name] = extractQuatTrack(c);
    }
  }
  let flTracks = { open: byName.DoorFL_Open || null, close: byName.DoorFL_Close || null };
  let frTracks = { open: byName.DoorFR_Open || null, close: byName.DoorFR_Close || null };

  /* Detectar lado real en espacio local del vehículo (corrige modelos rotados 90° como el Tesla) */
  if (fl && fr && g.userData.vehicleType !== 'bus') {
    glb.updateMatrixWorld(true);
    const invGlb = new THREE.Matrix4().copy(glb.matrixWorld).invert();
    const pFL = new THREE.Vector3().setFromMatrixPosition(fl.matrixWorld).applyMatrix4(invGlb);
    const pFR = new THREE.Vector3().setFromMatrixPosition(fr.matrixWorld).applyMatrix4(invGlb);
    if (pFL.x < -0.1 && pFR.x > 0.1) {
      const tmpP = fl; fl = fr; fr = tmpP;
      const tmpT = flTracks; flTracks = frTracks; frTracks = tmpT;
    }
  }

  g._doorRig = {
    pivots: { fl, fr },
    tracks: { fl: flTracks, fr: frTracks }
  };
}

function attachGlbDetail(g, glb, keepYHigh = 1.52, keepYLow = 1.8, doorClips = null) {
  wrapLowPoly(g);
  if (g._glb) g.remove(g._glb);
  g._glb = glb;
  g._glbWheels = collectWheelRigs(glb);
  bindVehicleDoorRig(g, glb, doorClips || glb._doorClips || null);
  g._keepYHigh = keepYHigh;
  g._keepYLow = keepYLow;

  /* Desactivar castShadow en sub-meshes high-poly y usar 1 proxy liviano (12 tris) para el shadow map */
  glb.traverse(o => {
    if (o.isMesh) o.castShadow = false;
  });
  glb.updateMatrixWorld(true);
  const proxyBb = new THREE.Box3().setFromObject(glb);
  let shadowProxy = null;
  if (!proxyBb.isEmpty()) {
    const pSize = new THREE.Vector3();
    const pCenter = new THREE.Vector3();
    proxyBb.getSize(pSize);
    proxyBb.getCenter(pCenter);
    const sx = Math.max(0.25, pSize.x * 0.90);
    const sy = Math.max(0.25, pSize.y * 0.78);
    const sz = Math.max(0.45, pSize.z * 0.94);
    shadowProxy = new THREE.Mesh(UNIT_BOX, _vehShadowProxyMat);
    shadowProxy.scale.set(sx, sy, sz);
    shadowProxy.position.set(pCenter.x, proxyBb.min.y + sy * 0.5 + pSize.y * 0.12, pCenter.z);
    shadowProxy.castShadow = false;
    shadowProxy.receiveShadow = false;
    shadowProxy.visible = false;
    shadowProxy.userData.isShadowProxy = true;
    shadowProxy.userData.ignoreBullets = true;
    glb.add(shadowProxy);
  }
  g._glbShadowMeshes = shadowProxy ? [shadowProxy] : [];
  glb.visible = false;
  g._detailMode = 'low';
  g.add(glb);
  setVehicleDetail(g, true);
}

function setVehicleShadowFlag(w, on) {
  const g = w.m;
  if (!g) return;
  if (g._lowPoly) {
    const a = g._lowShadowMeshes, b = g._glbShadowMeshes;
    for (let i = 0; i < a.length; i++) a[i].castShadow = on;
    if (b) {
      for (let i = 0; i < b.length; i++) {
        b[i].castShadow = on;
        if (b[i].userData && b[i].userData.isShadowProxy) b[i].visible = on;
      }
    }
    return;
  }
  if (!g._allShadowMeshes) {
    g._allShadowMeshes = [];
    g.traverse(o => { if (o.isMesh && !(o.material && o.material.userData && o.material.userData.nc)) g._allShadowMeshes.push(o); });
  }
  const l = g._allShadowMeshes;
  for (let i = 0; i < l.length; i++) l[i].castShadow = on;
}

function vehicleDetailRange(w) {
  const qScale = _vehLodScaleByQ[cl(GameState.G.q | 0, 0, 3)] || 1.0;
  const base = w.type === 'moto' ? 26 : w.type === 'bus' ? 64 : w.type === 'electric' ? 52 : 48;
  return base * qScale;
}

function updateVehicleDetailHook(w, dist, isPlayer) {
  const g = w.m;
  if (!g || !g._glb) return;
  const th = vehicleDetailRange(w) + (g._detailMode === 'high' ? 4 : 0);
  setVehicleDetail(g, isPlayer || dist < th);
}

/* ---------- Vehículos: PEU64 reservado para deportivos y patrullas + sedanes civiles coloridos (ítem 4.3) ---------- */
const peu = { tpl: null, list: [], paintCache: new Map() };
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

function usePeu(g) {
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

const mazda = { tpl: null, list: [], clips: null, pending: null };

function useMazda(g) {
  if (!mazda.tpl || g.userData.mazda) return;
  g.userData.mazda = 1;
  attachGlbDetail(g, mazda.tpl.clone(), 1.52, 1.8, mazda.clips);
}

function mazdaAdd(g) {
  mazda.tpl ? useMazda(g) : mazda.list.push(g);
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
  return isSport ? peuAdd(g, 'sport', bodyCol) : mazdaAdd(g);
}

/* Superauto eléctrico (nuevo tipo 'electric' con soporte para modelo 3D GLB) */
const ELECTRIC_MODEL_URL = 'assets/models/unbranded_tesla_model_s_high-poly.glb';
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
  return wrapLowPoly(g);
}

export function applyElectricCarModel(url, targetLength = 4.65) {
  const ev = GameState.runtime.ev;
  if (!ev || !url || !THREE.GLTFLoader) return;
  const loader = new THREE.GLTFLoader();
  loader.load(url, gl => {
    const root = gl.scene;
    const matMap = new Map();
    const convertMat = sm => {
      if (!sm) return M(0xdce4ec);
      if (matMap.has(sm)) return matMap.get(sm);
      if (sm.map) {
        sm.map.encoding = THREE.sRGBEncoding;
        markShared(sm.map);
      }
      if (sm.emissiveMap) {
        sm.emissiveMap.encoding = THREE.sRGBEncoding;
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
    attachGlbDetail(ev.m, w);
  }, undefined, e => console.warn('Electric GLB load error:', e));
}

/* Mercedes-AMG CLE 53 Coupe (tipo 'lambo', exhibido en la Concesionaria Mercedes) */
const LAMBO_MODEL_URL = 'assets/models/mercedes_amg_cle53.glb';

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
  return wrapLowPoly(g);
}

export function applyLamboModel(url, targetLength = 4.80) {
  const lb = GameState.runtime.lambo;
  if (!lb || !url || !THREE.GLTFLoader) return;
  const loader = new THREE.GLTFLoader();
  loader.load(url, gl => {
    const root = gl.scene;
    const matMap = new Map();
    const convertMat = sm => {
      if (!sm) return M(0x161920);
      if (matMap.has(sm)) return matMap.get(sm);
      const nm = sm.name || '';
      if (sm.map) { sm.map.encoding = THREE.sRGBEncoding; markShared(sm.map); }
      if (sm.emissiveMap) { sm.emissiveMap.encoding = THREE.sRGBEncoding; markShared(sm.emissiveMap); }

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
          transparent: true, opacity: 0.68, depthWrite: false, side: THREE.DoubleSide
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
    attachGlbDetail(lb.m, w);
  }, undefined, e => console.warn('Mercedes-AMG CLE 53 GLB load error:', e));
}

/* Bentley Continental GT (tipo 'bentley', modelado en Blender con puertas animadas e interior) */
const BENTLEY_MODEL_URL = 'assets/models/bentley_continental_gt.glb';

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
  return wrapLowPoly(g);
}

export function applyBentleyModel(url, targetLength = 4.85) {
  const bn = GameState.runtime.bentley;
  if (!bn || !url || !THREE.GLTFLoader) return;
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
    attachGlbDetail(bn.m, w);
  }, undefined, e => console.warn('Bentley Continental GT GLB load error:', e));
}

/* Rolls-Royce (tipo 'rolls', estacionado en el spawn) */
const ROLLS_MODEL_URL = 'assets/models/Rolls Royce by David Sirera - 3DtJTlxgO_U.glb';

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
  return wrapLowPoly(g);
}

export function applyRollsModel(url, targetLength = 5.40) {
  const rr = GameState.runtime.rolls;
  if (!rr || !url || !THREE.GLTFLoader) return;
  const loader = new THREE.GLTFLoader();
  loader.load(url, gl => {
    const root = gl.scene;
    const matMap = new Map();
    const convertMat = sm => {
      if (!sm) return M(0x8e95a0);
      if (matMap.has(sm)) return matMap.get(sm);
      const nm = sm.name || '';
      if (sm.map) { sm.map.encoding = THREE.sRGBEncoding; markShared(sm.map); }
      if (sm.emissiveMap) { sm.emissiveMap.encoding = THREE.sRGBEncoding; markShared(sm.emissiveMap); }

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
          color: 0x0d1824, specular: 0x9ec8e6, shininess: 135, side: THREE.DoubleSide
        });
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
      o.castShadow = true;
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
    attachGlbDetail(rr.m, w);
  }, undefined, e => console.warn('Rolls Royce GLB load error:', e));
}

/* VW Saveiro G5 Cabina Simple Blanca (tipo 'saveiro', suspensión al piso + subwoofer en caja) */
const SAVEIRO_MODEL_URL = 'assets/models/saveiro_g5.glb';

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
  return wrapLowPoly(g);
}

export function applySaveiroModel(url) {
  const sv = GameState.runtime.saveiro;
  if (!sv || !url || !THREE.GLTFLoader) return;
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
          transparent: true, opacity: 0.86, depthWrite: true, side: THREE.DoubleSide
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
    attachGlbDetail(sv.m, w);
  }, undefined, e => console.warn('Saveiro G5 GLB load error:', e));
}

const vespa = { tpl: null, list: [] };

function useBikeModel(store, key, g) {
  if (!store.tpl || g.userData[key]) return;
  g.userData[key] = 1;
  attachGlbDetail(g, store.tpl.clone());
}

function useVespa(g) { useBikeModel(vespa, 'vespa', g); }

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

const pickup = { tpl: null, list: [], clips: null };

function usePickup(g) {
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
const cutcsa = { tpl: null, list: [], clips: null };

function useBus(g) {
  if (!cutcsa.tpl || g.userData.bus) return;
  g.userData.bus = 1;
  attachGlbDetail(g, cutcsa.tpl.clone(), 1.52, 1.8, cutcsa.clips);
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

const bmx = { tpl: null, list: [] };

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

export function patrol() {
  const g = new THREE.Group();
  bx(g, 1.9, 0.75, 4.2, 0xf5f5f5, 0, 0.7, 0, null, true);
  bx(g, 1.92, 0.3, 2.2, 0x1a237e, 0, 0.7, 0, null, false);
  bx(g, 1.6, 0.65, 2.1, 0x223344, 0, 1.4, -0.2, GL, false);
  g.l1 = new THREE.MeshBasicMaterial({ color: 0x330000 });
  g.l2 = new THREE.MeshBasicMaterial({ color: 0x000033 });
  bx(g, 0.5, 0.18, 0.35, 0, -0.4, 1.8, -0.2, g.l1, false).userData.keep = 1;
  bx(g, 0.5, 0.18, 0.35, 0, 0.4, 1.8, -0.2, g.l2, false).userData.keep = 1;
  for (const s of [-1, 1]) {
    bx(g, 0.4, 0.25, 0.1, 0, s * 0.6, 0.75, 2.1, hl, false);
    bx(g, 0.4, 0.25, 0.1, 0, s * 0.6, 0.75, -2.1, tailMat, false);
    wheel(g, s * 1, 1.3);
    wheel(g, s * 1, -1.3);
  }
  g.rotation.order = 'YXZ';
  WORLD_ROOT.add(g);
  wrapLowPoly(g);
  return peuAdd(g, 'patrol');
}

export function loadVehicleModels() {
  if (_glbLoadStarted) return;
  _glbLoadStarted = true;
  let tries = 0;
  const startLoad = () => {
    if (!THREE.GLTFLoader) {
      if (++tries < 80) setTimeout(startLoad, 100);
      else console.warn('GLTFLoader no disponible; usando vehículos simples.');
      return;
    }
    const loader = new THREE.GLTFLoader();

    /* Cargador de modelos de dos ruedas (BMX) */
    const loadRaceBike = (url, store, key, targetLen = 2.15) => {
      loader.load(url, gl => {
        const root = gl.scene;
        const paint = new Map();
        const cv = sm => {
          if (!sm) return M(0x222222);
          if (paint.has(sm)) return paint.get(sm);
          if (sm.map) { sm.map.encoding = THREE.sRGBEncoding; markShared(sm.map); }
          const m = new THREE.MeshLambertMaterial({
            map: sm.map || null,
            color: sm.color ? sm.color.clone() : new THREE.Color(0xffffff),
            side: THREE.FrontSide
          });
          markShared(m);
          paint.set(sm, m);
          return m;
        };
        root.traverse(o => {
          if (o.isMesh) {
            markShared(o.geometry);
            o.material = cv(o.material);
            o.castShadow = true;
          }
        });
        root.updateMatrixWorld(true);
        let bb = new THREE.Box3().setFromObject(root);
        const sz = bb.getSize(new THREE.Vector3());
        root.scale.multiplyScalar(targetLen / Math.max(sz.z, 0.01));
        root.updateMatrixWorld(true);
        bb = new THREE.Box3().setFromObject(root);
        root.position.set(-(bb.min.x + bb.max.x) / 2, -bb.min.y, -(bb.min.z + bb.max.z) / 2);
        const w = new THREE.Group();
        w.add(root);
        if (key === 'bmx') {
          const tires = root.getObjectByName('Object_5');
          const rims = root.getObjectByName('Object_6');
          const frontParts = [], rearParts = [];
          for (const part of [tires, rims]) {
            if (!part) continue;
            const split = splitMeshByPredicate(part, w, (cx, cy, cz) => (cz > 0 ? 'F' : 'B'));
            if (split.F) frontParts.push(split.F);
            if (split.B) rearParts.push(split.B);
          }
          rigWheelObjects(w, [
            { spin: frontParts, isFront: true },
            { spin: rearParts, isFront: false }
          ]);
        }
        optimizeGlbMeshes(w);
        store.tpl = w;
        store.list.forEach(g => useBikeModel(store, key, g));
        store.list.length = 0;
      }, undefined, e => console.warn(url + ' GLB load error:', e));
    };
    loadRaceBike('assets/models/bmx.glb', bmx, 'bmx', 1.29);

    /* Montaje final del Mazda RX-7 reutilizando las 4 ruedas 3D funcionales del Peugeot */
    const finalizeMazdaModel = () => {
      if (mazda.tpl || !mazda.pending || !peu.tpl) return;
      const { w, slots, clips } = mazda.pending;

      peu.tpl.updateMatrixWorld(true);
      const donorByQuad = {};
      peu.tpl.traverse(o => {
        if (!o.userData || !o.userData.wheelRig) return;
        const spin = o.getObjectByName('__wSpin');
        if (!spin || !spin.children.length) return;
        const key = (o.position.z >= 0 ? 'F' : 'R') + (o.position.x >= 0 ? 'L' : 'R');
        donorByQuad[key] = spin;
      });

      const donorEntries = [];
      const srcBb = new THREE.Box3();
      const srcCenter = new THREE.Vector3();
      const srcSize = new THREE.Vector3();

      for (const key of ['FL', 'FR', 'RL', 'RR']) {
        const slot = slots[key];
        if (!slot) continue;
        const sideFallback = (key[0] === 'F' ? 'R' : 'F') + key[1];
        const donorSpin = donorByQuad[key] || donorByQuad[sideFallback];
        if (!donorSpin) continue;

        const wheelInner = donorSpin.clone(true);
        wheelInner.name = 'MazdaWheelInner_' + key;
        wheelInner.position.set(0, 0, 0);
        wheelInner.rotation.set(0, 0, 0);
        wheelInner.scale.set(1, 1, 1);
        wheelInner.updateMatrixWorld(true);

        srcBb.setFromObject(wheelInner);
        if (srcBb.isEmpty()) continue;
        srcBb.getCenter(srcCenter);
        srcBb.getSize(srcSize);

        const srcDiam = Math.max(srcSize.y, srcSize.z, 0.01);
        const srcWidth = Math.max(srcSize.x, 0.01);
        const scaleDiam = slot.diameter / srcDiam;
        const scaleWidth = slot.width / srcWidth;

        const wheelHolder = new THREE.Group();
        wheelHolder.name = 'MazdaWheel_' + key;
        wheelInner.position.set(-srcCenter.x, -srcCenter.y, -srcCenter.z);
        wheelHolder.add(wheelInner);
        wheelHolder.scale.set(scaleWidth, scaleDiam, scaleDiam);
        wheelHolder.position.set(slot.center.x, slot.radius, slot.center.z);
        w.add(wheelHolder);

        donorEntries.push({
          spin: [wheelHolder],
          isFront: slot.isFront,
          radius: slot.radius
        });
      }

      if (donorEntries.length) rigWheelObjects(w, donorEntries);
      optimizeGlbMeshes(w);
      mazda.clips = clips;
      mazda.tpl = w;
      mazda.pending = null;
      mazda.list.forEach(useMazda);
      mazda.list.length = 0;
    };

    /* Mazda RX-7 1993 (autos civiles sin modelo) */
    loader.load('assets/models/1993_mazda_rx-7.glb', gl => {
      const root = gl.scene;
      const paint = new Map();
      const cv = sm => {
        if (!sm) return M(0x37474f);
        if (paint.has(sm)) return paint.get(sm);
        if (sm.map) { sm.map.encoding = THREE.sRGBEncoding; markShared(sm.map); }
        const m = new THREE.MeshLambertMaterial({
          map: sm.map || null,
          color: sm.color ? sm.color.clone() : new THREE.Color(0xffffff),
          side: THREE.FrontSide
        });
        markShared(m);
        paint.set(sm, m);
        return m;
      };
      root.traverse(o => {
        if (o.isMesh) {
          markShared(o.geometry);
          o.material = cv(o.material);
          o.castShadow = true;
        }
      });
      root.updateMatrixWorld(true);
      let bb = new THREE.Box3().setFromObject(root);
      const sz = bb.getSize(new THREE.Vector3());
      root.scale.multiplyScalar(4.25 / Math.max(sz.z, 0.01));
      root.updateMatrixWorld(true);
      bb = new THREE.Box3().setFromObject(root);
      root.position.set(-(bb.min.x + bb.max.x) / 2, -bb.min.y, -(bb.min.z + bb.max.z) / 2);
      const w = new THREE.Group();
      w.add(root);
      w.updateMatrixWorld(true);

      /* Medir posiciones y tamaños exactos de las 4 ruedas originales del Mazda y borrarlas */
      const oldArm = root.getObjectByName('wheelfr_ARM.005_8') || root.getObjectByName('GLTF_created_0');
      const slotBoxes = {};
      const tmpBb = new THREE.Box3();
      const tmpCenter = new THREE.Vector3();
      if (oldArm) {
        oldArm.traverse(o => {
          if (!o.isMesh) return;
          tmpBb.setFromObject(o);
          if (tmpBb.isEmpty()) return;
          tmpBb.getCenter(tmpCenter);
          const key = (tmpCenter.z >= 0 ? 'F' : 'R') + (tmpCenter.x >= 0 ? 'L' : 'R');
          if (!slotBoxes[key]) slotBoxes[key] = tmpBb.clone();
          else slotBoxes[key].union(tmpBb);
        });
        if (oldArm.parent) oldArm.parent.remove(oldArm);
      }
      const staleWheelNodes = [];
      root.traverse(o => {
        if (/^wheelfr/i.test(o.name || '') || o.isSkinnedMesh) staleWheelNodes.push(o);
      });
      for (let i = 0; i < staleWheelNodes.length; i++) {
        const n = staleWheelNodes[i];
        if (n.parent) n.parent.remove(n);
      }

      const slots = {};
      for (const key of ['FL', 'FR', 'RL', 'RR']) {
        const sb = slotBoxes[key];
        if (!sb || sb.isEmpty()) continue;
        const c = sb.getCenter(new THREE.Vector3());
        const s = sb.getSize(new THREE.Vector3());
        const diam = Math.max(s.y, s.z);
        slots[key] = {
          center: c,
          width: s.x,
          diameter: diam,
          radius: diam * 0.5,
          isFront: key[0] === 'F'
        };
      }

      mazda.pending = { w, slots, clips: gl.animations || [] };
      finalizeMazdaModel();
    }, undefined, e => console.warn('Mazda RX-7 GLB load error:', e));

    /* Pickup Truck (camiones) */
    loader.load('assets/models/Pickup Truck by Quaternius - qn4grQgHm8.glb', gl => {
      const root = gl.scene;
      const paint = new Map();
      const cv = sm => {
        if (!sm) return M(0x455a64);
        if (paint.has(sm)) return paint.get(sm);
        if (sm.map) { sm.map.encoding = THREE.sRGBEncoding; markShared(sm.map); }
        const m = new THREE.MeshLambertMaterial({
          map: sm.map || null,
          color: sm.color ? sm.color.clone() : new THREE.Color(0xffffff),
          side: THREE.FrontSide
        });
        markShared(m);
        paint.set(sm, m);
        return m;
      };
      root.traverse(o => {
        if (o.isMesh) {
          markShared(o.geometry);
          o.material = cv(o.material);
          o.castShadow = true;
        }
      });
      root.updateMatrixWorld(true);
      let bb = new THREE.Box3().setFromObject(root);
      const sz = bb.getSize(new THREE.Vector3());
      root.scale.multiplyScalar(5.4 / Math.max(sz.z, 0.01));
      root.updateMatrixWorld(true);
      bb = new THREE.Box3().setFromObject(root);
      root.position.set(-(bb.min.x + bb.max.x) / 2, -bb.min.y, -(bb.min.z + bb.max.z) / 2);
      const w = new THREE.Group();
      w.add(root);
      const fl = root.getObjectByName('FrontWheel_L');
      const fr = root.getObjectByName('FrontWheel_R');
      const bw = root.getObjectByName('BackWheels');
      const entries = [];
      if (fl) entries.push({ spin: [fl], isFront: true });
      if (fr) entries.push({ spin: [fr], isFront: true });
      if (bw) {
        const backSplit = splitMeshByPredicate(bw, w, (cx) => (cx < 0 ? 'BR' : 'BL'));
        if (backSplit.BL) entries.push({ spin: [backSplit.BL], isFront: false });
        if (backSplit.BR) entries.push({ spin: [backSplit.BR], isFront: false });
      }
      rigWheelObjects(w, entries);
      optimizeGlbMeshes(w);
      pickup.clips = gl.animations || [];
      pickup.tpl = w;
      pickup.list.forEach(usePickup);
      pickup.list.length = 0;
    }, undefined, e => console.warn('Pickup Truck GLB load error:', e));

    /* Peugeot 208 WRX (solo deportivos y patrullas) */
    loader.load('assets/models/peugeot.glb', gl => {
      const root = gl.scene;
      const paint = new Map();
      const cv = sm => {
        if (paint.has(sm)) return paint.get(sm);
        const nm = sm.name || '';
        if (sm.map) sm.map.encoding = THREE.sRGBEncoding;
        let m;
        if (nm === 'glass') m = new THREE.MeshLambertMaterial({ color: 0x0b1620, transparent: true, opacity: 0.5, depthWrite: false, side: THREE.DoubleSide });
        else if (nm === 'light_glaass') m = new THREE.MeshLambertMaterial({ color: 0x202020, transparent: true, opacity: 0.35, depthWrite: false, side: THREE.DoubleSide });
        else if (nm === 'glows') { peuGlow.map = peuGlow.emissiveMap = sm.map; peuGlow.needsUpdate = true; m = peuGlow; }
        else m = new THREE.MeshLambertMaterial({ map: sm.map || null, color: nm === 'plate' ? 0xffffff : sm.color, side: THREE.FrontSide });
        m.name = nm;
        m.userData = m.userData || {};
        m.userData.nc = nm === 'glass' || nm === 'light_glaass' || nm === 'glows';
        markShared(m);
        if (m.map) markShared(m.map);
        paint.set(sm, m);
        return m;
      };
      root.traverse(o => {
        if (o.isMesh) {
          markShared(o.geometry);
          o.material = cv(o.material);
          o.castShadow = !o.material.userData.nc;
        }
      });
      root.updateMatrixWorld(true);
      let bb = new THREE.Box3().setFromObject(root);
      const sz = bb.getSize(new THREE.Vector3());
      root.scale.multiplyScalar(4.1 / sz.z);
      root.updateMatrixWorld(true);
      bb = new THREE.Box3().setFromObject(root);
      root.position.set(-(bb.min.x + bb.max.x) / 2, -bb.min.y, -(bb.min.z + bb.max.z) / 2);
      const w = new THREE.Group();
      w.add(root);
      const peuW = { FL: { spin: [], steer: [] }, FR: { spin: [], steer: [] }, BL: { spin: [], steer: [] }, BR: { spin: [], steer: [] } };
      root.traverse(o => {
        if (!o.isMesh) return;
        const nm = o.name || '';
        const wm = nm.match(/Wheel(FL|FR|BL|BR)/);
        if (wm) { peuW[wm[1]].spin.push(o); return; }
        const cm = nm.match(/caliper_(FL|FR|BL|BR)/);
        if (cm) peuW[cm[1]].steer.push(o);
      });
      rigWheelObjects(w, [
        { spin: peuW.FL.spin, steer: peuW.FL.steer, isFront: true },
        { spin: peuW.FR.spin, steer: peuW.FR.steer, isFront: true },
        { spin: peuW.BL.spin, steer: peuW.BL.steer, isFront: false },
        { spin: peuW.BR.spin, steer: peuW.BR.steer, isFront: false }
      ]);
      optimizeGlbMeshes(w);
      peu.clips = gl.animations || [];
      peu.tpl = w;
      peu.list.forEach(usePeu);
      peu.list.length = 0;
      finalizeMazdaModel();
    }, undefined, e => console.warn('Peugeot GLB load error:', e));

    /* Black SUV (Brabus G 800 Widestar — negro azabache profundo + 4 ruedas independientes) */
    loader.load('assets/models/brabus_g800.glb', gl => {
      const yk = GameState.runtime.yk;
      if (!yk) return;
      const root = gl.scene;
      const paint = new Map();
      const DS = THREE.DoubleSide;
      const FS = THREE.FrontSide;
      const NC = new Set(['Mat_Brabus_LimoGlass', 'Mat_Brabus_HeadlightGlass', 'Mat_Brabus_TaillightLED', 'Mat_Brabus_HeadlightLED']);
      const cv = sm => {
        if (!sm) return new THREE.MeshPhongMaterial({ color: 0x030305, specular: 0x424856, shininess: 120, side: FS });
        if (paint.has(sm)) return paint.get(sm);
        const nm = sm.name || '';
        if (sm.map) { sm.map.encoding = THREE.sRGBEncoding; markShared(sm.map); }
        let m;
        if (nm === 'Mat_Brabus_JetBlack') {
          m = new THREE.MeshPhongMaterial({ color: 0x030305, emissive: 0x000000, specular: 0x444b5a, shininess: 125, side: FS });
        } else if (nm === 'Mat_Brabus_Carbon') {
          m = new THREE.MeshPhongMaterial({ map: sm.map || null, color: 0x8a909a, specular: 0x555c68, shininess: 105, side: FS });
        } else if (nm === 'Mat_Brabus_PianoBlack') {
          m = new THREE.MeshPhongMaterial({ color: 0x020203, specular: 0x626a78, shininess: 130, side: FS });
        } else if (nm === 'Mat_Brabus_MatteBlack') {
          m = new THREE.MeshPhongMaterial({ color: 0x050507, specular: 0x101114, shininess: 12, side: FS });
        } else if (nm === 'Mat_Brabus_LimoGlass') {
          m = new THREE.MeshPhongMaterial({
            color: 0x020306, specular: 0x52647a, shininess: 120,
            transparent: true, opacity: 0.92, depthWrite: true, side: DS
          });
        } else if (nm === 'Mat_Brabus_HeadlightGlass') {
          m = new THREE.MeshPhongMaterial({
            color: 0xcfe3f0, specular: 0xffffff, shininess: 110,
            transparent: true, opacity: 0.22, depthWrite: false, side: DS
          });
        } else if (nm === 'Mat_Brabus_Red') {
          m = new THREE.MeshPhongMaterial({ color: 0xc81010, emissive: 0x240202, specular: 0xff7777, shininess: 90, side: FS });
        } else if (nm === 'Mat_Brabus_RedGlow') {
          m = new THREE.MeshPhongMaterial({ color: 0xe61414, emissive: 0xd90808, emissiveIntensity: 0.95, specular: 0xff8888, shininess: 100, side: FS });
        } else if (nm === 'Mat_Brabus_TaillightLED') {
          m = tailMat;
        } else if (nm === 'Mat_Brabus_HeadlightLED') {
          m = hl;
        } else if (nm === 'Mat_Brabus_AmberLED') {
          m = new THREE.MeshPhongMaterial({ color: 0xe86a0c, emissive: 0xc84c00, emissiveIntensity: 0.75, specular: 0xffbb66, shininess: 90, side: FS });
        } else if (nm === 'Mat_Brabus_DarkChrome') {
          m = new THREE.MeshPhongMaterial({ color: 0x323640, specular: 0xc8d2e0, shininess: 120, side: FS });
        } else {
          m = new THREE.MeshPhongMaterial({
            map: sm.map || null,
            color: sm.map ? 0xffffff : 0x040406,
            specular: 0x555b66,
            shininess: 70,
            side: FS
          });
        }
        if (m !== tailMat && m !== hl) {
          m.name = nm;
          m.userData = m.userData || {};
          m.userData.nc = NC.has(nm);
          markShared(m);
        }
        paint.set(sm, m);
        return m;
      };
      root.traverse(o => {
        if (!o.isMesh) return;
        markShared(o.geometry);
        const nm = o.material ? o.material.name : '';
        o.material = cv(o.material);
        o.castShadow = !NC.has(nm);
        o.receiveShadow = true;
      });
      root.updateMatrixWorld(true);
      let bb = new THREE.Box3().setFromObject(root);
      const sz = bb.getSize(new THREE.Vector3());
      root.scale.multiplyScalar(4.95 / sz.z);
      root.updateMatrixWorld(true);
      bb = new THREE.Box3().setFromObject(root);
      root.position.set(-(bb.min.x + bb.max.x) / 2, -bb.min.y, -(bb.min.z + bb.max.z) / 2);
      const w = new THREE.Group();
      w.add(root);
      const mercWheels = [];
      root.traverse(o => {
        if (/wheel/i.test(o.name || '') && o.isMesh) mercWheels.push({ spin: [o] });
      });
      rigWheelObjects(w, mercWheels);
      optimizeGlbMeshes(w);
      w._doorClips = gl.animations || [];
      attachGlbDetail(yk.m, w);
    }, undefined, e => console.warn('Brabus G 800 GLB load error:', e));

    /* Superauto Eléctrico (cargar GLB automáticamente cuando se configure ELECTRIC_MODEL_URL) */
    if (ELECTRIC_MODEL_URL) {
      applyElectricCarModel(ELECTRIC_MODEL_URL);
    }
    /* Lamborghini Huracán Super Trofeo Evo */
    if (LAMBO_MODEL_URL) {
      applyLamboModel(LAMBO_MODEL_URL);
    }
    /* Bentley Continental GT */
    if (BENTLEY_MODEL_URL) {
      applyBentleyModel(BENTLEY_MODEL_URL);
    }
    /* Rolls-Royce */
    if (ROLLS_MODEL_URL) {
      applyRollsModel(ROLLS_MODEL_URL);
    }
    /* VW Saveiro G5 */
    if (SAVEIRO_MODEL_URL) {
      applySaveiroModel(SAVEIRO_MODEL_URL);
    }

    /* Vespa Scooter (todas las motos del mundo) */
    loader.load('assets/models/vespa_scooter_optimized.glb', gl => {
      const root = gl.scene;
      const matMap = new Map();
      const convertMat = sm => {
        if (!sm) return M(0xd32f2f);
        if (matMap.has(sm)) return matMap.get(sm);
        if (sm.map) { sm.map.encoding = THREE.sRGBEncoding; markShared(sm.map); }
        if (sm.emissiveMap) { sm.emissiveMap.encoding = THREE.sRGBEncoding; markShared(sm.emissiveMap); }
        const isGlass = !!sm.transparent || (sm.opacity != null && sm.opacity < 0.98);
        const colHex = sm.map ? 0xffffff : (sm.color ? sm.color.getHex() : 0xd32f2f);
        const emHex = sm.emissive ? sm.emissive.getHex() : 0x000000;
        const m = new THREE.MeshPhongMaterial({
          map: sm.map || null,
          emissiveMap: sm.emissiveMap || null,
          emissive: emHex,
          emissiveIntensity: sm.emissiveIntensity != null ? sm.emissiveIntensity : (emHex ? 1.0 : 0),
          color: colHex,
          specular: 0x666c78,
          shininess: 72,
          transparent: isGlass,
          opacity: isGlass ? (sm.opacity != null ? sm.opacity : 0.45) : 1.0,
          depthWrite: !isGlass,
          side: isGlass ? THREE.DoubleSide : THREE.FrontSide
        });
        m.userData = { nc: isGlass };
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
      root.scale.multiplyScalar(1.95 / refLen);
      root.updateMatrixWorld(true);
      bb = new THREE.Box3().setFromObject(root);
      root.position.set(-(bb.min.x + bb.max.x) / 2, -bb.min.y, -(bb.min.z + bb.max.z) / 2);
      const w = new THREE.Group();
      w.add(root);
      const vf = root.getObjectByName('geo_FrontWheel');
      const vb = root.getObjectByName('geo_BackWheel');
      const vEntries = [];
      if (vf) vEntries.push({ spin: [vf], isFront: true });
      if (vb) vEntries.push({ spin: [vb], isFront: false });
      rigWheelObjects(w, vEntries);
      optimizeGlbMeshes(w);
      vespa.tpl = w;
      vespa.list.forEach(useVespa);
      vespa.list.length = 0;
    }, undefined, e => console.warn('Vespa GLB load error:', e));

    /* Cutcsa 561 (ómnibus Marcopolo Torino) */
    loader.load('assets/models/cutcsa_561.glb', gl => {
      const root = gl.scene;
      const matMap = new Map();
      const convertMat = sm => {
        if (!sm) return M(0xf2f4f7);
        if (matMap.has(sm)) return matMap.get(sm);
        const nm = sm.name || '';
        if (sm.map) { sm.map.encoding = THREE.sRGBEncoding; markShared(sm.map); }
        if (sm.emissiveMap) { sm.emissiveMap.encoding = THREE.sRGBEncoding; markShared(sm.emissiveMap); }
        const isGlass = nm === 'Mat_Window_Glass' || !!sm.transparent || (sm.opacity != null && sm.opacity < 0.98);
        if (isGlass) {
          const gm = new THREE.MeshPhongMaterial({
            color: 0x0f1a24,
            specular: 0x8ab4d8,
            shininess: 95,
            transparent: true,
            opacity: 0.34,
            depthWrite: false,
            side: THREE.DoubleSide
          });
          gm.userData = { nc: true };
          markShared(gm);
          matMap.set(sm, gm);
          return gm;
        }
        const colHex = sm.map ? 0xffffff : (sm.color ? sm.color.getHex() : 0xf2f4f7);
        const emHex = sm.emissive ? sm.emissive.getHex() : 0x000000;
        const hasEm = !!(sm.emissiveMap || emHex);
        const m = new THREE.MeshPhongMaterial({
          map: sm.map || null,
          emissiveMap: sm.emissiveMap || null,
          emissive: sm.emissiveMap ? 0xffffff : emHex,
          emissiveIntensity: hasEm ? 0.95 : 0,
          color: colHex,
          specular: nm === 'Mat_Chrome' || nm === 'Mat_Mirror_Glass' ? 0xffffff : 0x555e68,
          shininess: nm === 'Mat_Chrome' || nm === 'Mat_Mirror_Glass' ? 110 : 62,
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
      const refLen = sz.z > 0.01 ? sz.z : Math.max(sz.x, 0.01);
      const busScale = 10.2 / refLen;
      root.scale.multiplyScalar(busScale);
      root.updateMatrixWorld(true);
      bb = new THREE.Box3().setFromObject(root);
      root.position.set(-(bb.min.x + bb.max.x) / 2, -bb.min.y, -(bb.min.z + bb.max.z) / 2);
      const w = new THREE.Group();
      w.add(root);
      const busWheels = [];
      for (const nm of ['Wheel_FL', 'Wheel_FR', 'Wheel_RL', 'Wheel_RR']) {
        const obj = root.getObjectByName(nm);
        if (obj) busWheels.push({ spin: [obj], radius: 0.503 * busScale, isFront: nm.endsWith('FL') || nm.endsWith('FR') });
      }
      rigWheelObjects(w, busWheels);
      optimizeGlbMeshes(w);
      cutcsa.clips = gl.animations || [];
      cutcsa.tpl = w;
      cutcsa.list.forEach(useBus);
      cutcsa.list.length = 0;
    }, undefined, e => console.warn('Cutcsa 561 GLB load error:', e));
  };
  startLoad();
}

/* ---------- Pools reutilizables (ítem 2.4 + partículas radiales 4.3) ---------- */
const patrolPool = [];
function acquirePatrol(parent = WORLD_ROOT) {
  let g = patrolPool.pop();
  if (!g) g = patrol();
  g.visible = true;
  if (g.parent !== parent) parent.add(g);
  return g;
}
function releasePatrol(g) {
  if (!g) return;
  g.visible = false;
  patrolPool.push(g);
}

const officerPool = [];
function acquireOfficer() {
  let g = officerPool.pop();
  if (!g) g = person(0x1a237e, 0x111111, 0xe0ac69, WORLD_ROOT, { style: 'jacket', hat: 'cop', hair: 3 });
  RagdollSystem.stop(g);
  resetHumanoidPose(g);
  g.visible = true;
  g.rotation.set(0, 0, 0);
  return g;
}
function releaseOfficer(g) {
  if (!g) return;
  RagdollSystem.stop(g);
  resetHumanoidPose(g);
  g.visible = false;
  officerPool.push(g);
}

/* Oficiales a pie que quedaron sin patrulla (p. ej. al robarles el móvil) */
const looseOfficers = [];

const cashPool = [];
export function cash(x, z, v) {
  let m = cashPool.pop();
  if (!m) {
    m = new THREE.Mesh(UNIT_BOX, M(0x66bb6a));
    m.scale.set(0.6, 0.1, 0.3);
    WORLD_ROOT.add(m);
  }
  m.position.set(x, onSlab(x, z) + 0.7, z);
  m.visible = true;
  GameState.world.cashes.push({ m, x, z, v });
}
function releaseCash(m) {
  m.visible = false;
  cashPool.push(m);
}

const tracerPool = [];
export function spawnTracer(x, y, z, yaw, len, life = 0.07) {
  let m = tracerPool.pop();
  if (!m) {
    m = new THREE.Mesh(UNIT_TRACER, tracerMat);
    S.add(m);
  }
  m.scale.z = len;
  m.position.set(x, y, z);
  m.rotation.y = yaw;
  m.visible = true;
  GameState.world.TR.push({ m, t: life });
}
function releaseTracer(m) {
  m.visible = false;
  tracerPool.push(m);
}

/* Texturas radiales compartidas (ítem 4.3) */
const smokeTex = markShared(rg('rgba(255,255,255,0.88)', 'rgba(255,255,255,0)'));
const glowTex = markShared(rg('rgba(255,255,255,1)', 'rgba(255,255,255,0)'));

/* Fogonazo de disparo reutilizable */
const muzzleSprite = new THREE.Sprite(
  markShared(new THREE.SpriteMaterial({
    map: glowTex,
    color: 0xffe066,
    transparent: true,
    opacity: 0.95,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  }))
);
muzzleSprite.visible = false;
S.add(muzzleSprite);
let muzzleT = 0;
let _recoilWeapon = null;
const _muzzlePos = new THREE.Vector3();

function getWeaponMuzzleWorldPos(outVec, fallbackFx = 0, fallbackFz = 1) {
  const { P, runtime } = GameState;
  const pm = runtime.pm;
  if (pm && pm.gun && pm.gunSlots && P.cur) {
    const slot = pm.gunSlots[P.cur];
    const tip = slot && slot.userData ? slot.userData.muzzleTip : null;
    if (tip) {
      pm.updateMatrixWorld(true);
      tip.getWorldPosition(outVec);
      return outVec;
    }
  }
  outVec.set(P.x + fallbackFx * 0.8, P.y + 1.25 * PERSON_SCALE, P.z + fallbackFz * 0.8);
  return outVec;
}

/* Humo con textura radial rg() (ring buffer + dirty flag ítem 2.5 & 4.3) */
const SM = new Float32Array(240);
const SL = new Float32Array(80);
const smg = new THREE.BufferGeometry();
smg.setAttribute('position', new THREE.BufferAttribute(SM, 3));
const smp = new THREE.Points(smg, new THREE.PointsMaterial({
  map: smokeTex,
  color: 0xd6d6d6,
  size: 1.15,
  transparent: true,
  opacity: 0.55,
  depthWrite: false
}));
smp.frustumCulled = false;
smp.visible = false;
W2.add(smp);
let sk2 = 0;
let smokeHadActive = false;

export function puff(g) {
  if (GameState.O.perf) return;
  const i = sk2++ % 80;
  SM[i * 3] = g.position.x;
  SM[i * 3 + 1] = g.position.y + 1.8 * PERSON_SCALE;
  SM[i * 3 + 2] = g.position.z;
  SL[i] = 2;
  smokeHadActive = true;
  smp.visible = true;
}

/* Pool de partículas de chispas / impactos / derrapes (ítem 4.3) */
const MAX_SPARKS = 160;
const NPC_CRASH_SPARK_COL = 0xff1818;
const SP_POS = new Float32Array(MAX_SPARKS * 3);
const SP_COL = new Float32Array(MAX_SPARKS * 3);
const SP_VEL = new Float32Array(MAX_SPARKS * 3);
const SP_LIFE = new Float32Array(MAX_SPARKS);
for (let i = 0; i < MAX_SPARKS; i++) SP_POS[i * 3 + 1] = -90;
const spGeo = new THREE.BufferGeometry();
spGeo.setAttribute('position', new THREE.BufferAttribute(SP_POS, 3));
spGeo.setAttribute('color', new THREE.BufferAttribute(SP_COL, 3));
const spPts = new THREE.Points(spGeo, new THREE.PointsMaterial({
  map: glowTex,
  size: 0.65,
  vertexColors: true,
  transparent: true,
  opacity: 0.9,
  depthWrite: false,
  blending: THREE.AdditiveBlending
}));
spPts.frustumCulled = false;
spPts.visible = false;
S.add(spPts);
let spHead = 0;
let sparksHadActive = false;

/* Pool dedicado de partículas rojas opacas (NormalBlending) para choques contra NPCs */
const MAX_RED_FX = 180;
const RED_POS = new Float32Array(MAX_RED_FX * 3);
const RED_COL = new Float32Array(MAX_RED_FX * 3);
const RED_VEL = new Float32Array(MAX_RED_FX * 3);
const RED_LIFE = new Float32Array(MAX_RED_FX);
for (let i = 0; i < MAX_RED_FX; i++) RED_POS[i * 3 + 1] = -90;
const redDropTex = (() => {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const rad = g.createRadialGradient(32, 32, 0, 32, 32, 30);
  rad.addColorStop(0, 'rgba(255,255,255,1)');
  rad.addColorStop(0.58, 'rgba(255,255,255,0.96)');
  rad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = rad;
  g.fillRect(0, 0, 64, 64);
  return markShared(new THREE.CanvasTexture(c));
})();
const redGeo = new THREE.BufferGeometry();
redGeo.setAttribute('position', new THREE.BufferAttribute(RED_POS, 3));
redGeo.setAttribute('color', new THREE.BufferAttribute(RED_COL, 3));
const redPts = new THREE.Points(redGeo, new THREE.PointsMaterial({
  map: redDropTex,
  size: 0.22,
  vertexColors: true,
  transparent: true,
  opacity: 0.96,
  depthWrite: false,
  blending: THREE.NormalBlending
}));
redPts.frustumCulled = false;
redPts.visible = false;
S.add(redPts);
let redHead = 0;
let redHadActive = false;

function spawnRedImpact(x, y, z, count = 16) {
  const raw = GameState.O.perf ? Math.max(4, count >> 1) : count;
  const n = cl(raw | 0, 4, 36);
  for (let k = 0; k < n; k++) {
    const i = redHead++ % MAX_RED_FX;
    const o = i * 3;
    RED_POS[o] = x + rnd(-0.28, 0.28);
    RED_POS[o + 1] = y + rnd(0.05, 0.42);
    RED_POS[o + 2] = z + rnd(-0.28, 0.28);
    const ang = rnd(0, 6.28);
    const spd = rnd(2.2, 8.4);
    RED_VEL[o] = Math.cos(ang) * spd;
    RED_VEL[o + 1] = rnd(2.6, 6.6);
    RED_VEL[o + 2] = Math.sin(ang) * spd;
    SCRATCH.col.setHex(pick([0xd50000, 0xb00000, 0xff0808, 0x990000])).convertSRGBToLinear();
    RED_COL[o] = SCRATCH.col.r;
    RED_COL[o + 1] = SCRATCH.col.g;
    RED_COL[o + 2] = SCRATCH.col.b;
    RED_LIFE[i] = rnd(0.38, 0.75);
  }
  redGeo.attributes.color.needsUpdate = true;
  redHadActive = true;
  redPts.visible = true;
}

function spawnDirectionalBlood(x, y, z, count = 14, fx = 0, fy = 0, fz = 1) {
  const raw = GameState.O.perf ? Math.max(4, count >> 1) : count;
  const n = cl(raw | 0, 4, 32);
  for (let k = 0; k < n; k++) {
    const i = redHead++ % MAX_RED_FX;
    const o = i * 3;
    RED_POS[o] = x + rnd(-0.08, 0.08);
    RED_POS[o + 1] = y + rnd(-0.08, 0.08);
    RED_POS[o + 2] = z + rnd(-0.08, 0.08);
    /* Mezcla de spray de salida a favor de la bala y salpicadura de entrada */
    const exitSplash = k < (n * 0.65);
    const dirSign = exitSplash ? 1 : -0.45;
    const spd = exitSplash ? rnd(2.8, 7.6) : rnd(1.2, 3.6);
    RED_VEL[o] = fx * spd * dirSign + rnd(-1.8, 1.8);
    RED_VEL[o + 1] = fy * spd * dirSign + rnd(1.2, 4.4);
    RED_VEL[o + 2] = fz * spd * dirSign + rnd(-1.8, 1.8);
    SCRATCH.col.setHex(pick([0xd50000, 0xb00000, 0xff0808, 0x8a0000])).convertSRGBToLinear();
    RED_COL[o] = SCRATCH.col.r;
    RED_COL[o + 1] = SCRATCH.col.g;
    RED_COL[o + 2] = SCRATCH.col.b;
    RED_LIFE[i] = rnd(0.32, 0.68);
  }
  redGeo.attributes.color.needsUpdate = true;
  redHadActive = true;
  redPts.visible = true;
}

export function spawnSparks(x, y, z, count = 8, colorHex = 0xffcc44) {
  if (colorHex === NPC_CRASH_SPARK_COL) {
    spawnRedImpact(x, y + 0.2, z, Math.max(16, count | 0));
    return;
  }
  SCRATCH.col.setHex(colorHex);
  const r = SCRATCH.col.r, g = SCRATCH.col.g, b = SCRATCH.col.b;
  const raw = GameState.O.perf ? Math.max(2, count >> 1) : count;
  const n = cl(raw | 0, 1, 32);
  for (let k = 0; k < n; k++) {
    const i = spHead++ % MAX_SPARKS;
    const o = i * 3;
    SP_POS[o] = x + rnd(-0.18, 0.18);
    SP_POS[o + 1] = y + rnd(-0.1, 0.18);
    SP_POS[o + 2] = z + rnd(-0.18, 0.18);
    const ang = rnd(0, 6.28);
    const spd = rnd(2.2, 7.5);
    SP_VEL[o] = Math.cos(ang) * spd;
    SP_VEL[o + 1] = rnd(1.8, 5.5);
    SP_VEL[o + 2] = Math.sin(ang) * spd;
    SP_COL[o] = r;
    SP_COL[o + 1] = g;
    SP_COL[o + 2] = b;
    SP_LIFE[i] = rnd(0.22, 0.52);
  }
  spGeo.attributes.color.needsUpdate = true;
  sparksHadActive = true;
  spPts.visible = true;
}

/* Fuegos artificiales pool con rg() + AdditiveBlending (ítem 2.4 & 4.3) */
const fwPool = [];
let fwT = 0;
function acquireFirework(col) {
  let f = fwPool.pop();
  if (!f) {
    const pos = new Float32Array(48 * 3);
    const vel = new Float32Array(48 * 3);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const m = new THREE.PointsMaterial({
      map: glowTex,
      color: col,
      size: 3.4,
      transparent: true,
      depthWrite: false,
      fog: false,
      blending: THREE.AdditiveBlending
    });
    const p = new THREE.Points(g, m);
    p.frustumCulled = false;
    W2.add(p);
    f = { p, pos, vel, t: 0, g, m };
  } else {
    f.m.color.setHex(col);
    f.m.opacity = 1;
    f.p.visible = true;
    f.t = 0;
  }
  return f;
}
function releaseFirework(f) {
  f.p.visible = false;
  fwPool.push(f);
}

function burst(x, y, z, col) {
  const f = acquireFirework(col);
  for (let i = 0; i < 48; i++) {
    f.pos[i * 3] = x;
    f.pos[i * 3 + 1] = y;
    f.pos[i * 3 + 2] = z;
    const th = rnd(0, 6.28), ph = Math.acos(rnd(-1, 1)), s = rnd(8, 15);
    f.vel[i * 3] = Math.sin(ph) * Math.cos(th) * s;
    f.vel[i * 3 + 1] = Math.cos(ph) * s;
    f.vel[i * 3 + 2] = Math.sin(ph) * Math.sin(th) * s;
  }
  f.g.attributes.position.needsUpdate = true;
  GameState.world.FW.push(f);
  _snd('boom');
}

/* ---------- Spawns y utilidades de entidades ---------- */
export function spawnVeh(t, x, z, a, opts = null) {
  const g = t === 'moto' ? moto() : t === 'truck' ? truck() : t === 'bus' ? bus() : t === 'electric' ? electricCar() : t === 'lambo' ? lamboCar() : t === 'bentley' ? bentleyCar() : t === 'rolls' ? rollsCar() : t === 'saveiro' ? saveiroCar() : car(opts);
  g.rotation.order = 'YXZ';
  WORLD_ROOT.add(g);
  const v = {
    m: g, x, z, a, v: 0, vx: 0, vz: 0, roll: 0, pitch: 0,
    type: t, r: { car: 1.7, moto: 1, truck: 2.1, bus: 2.2, electric: 1.85, lambo: 1.85, bentley: 1.9, rolls: 2.0, saveiro: 1.8 }[t] || 1.7
  };
  if (opts && opts.locked) v.locked = 1;
  GameState.world.vehs.push(v);
  return v;
}

export function spawnCop(px, pz) {
  const ax = Math.random() < 0.5;
  const dir = pick([-1, 1]);
  const laneOff = ax ? (dir > 0 ? 3.0 : -3.0) : (dir > 0 ? -3.0 : 3.0);
  const w = O + cl(Math.round(((ax ? pz : px) - O) / P_), 1, 6) * P_ + laneOff;
  const p = cl(ax ? px : pz, -170, 170);
  const x = ax ? p : w, z = ax ? w : p;
  if (x > 95 && z > 95) return null;
  const initA = ax ? (dir > 0 ? Math.PI / 2 : -Math.PI / 2) : (dir > 0 ? 0 : Math.PI);
  const m = acquirePatrol(WORLD_ROOT);
  m.position.set(x, onSlab(x, z), z);
  m.rotation.set(0, initA, 0);
  const c = {
    m, x, z, a: initA,
    v: 6, vx: Math.sin(initA) * 6, vz: Math.cos(initA) * 6,
    steerAngle: 0, yawVel: 0, roll: 0, rollVel: 0, pitch: 0, pitchVel: 0,
    r: 1.9, mode: 0, life: rnd(70, 100), tgt: null, of: null, fl: 0, cd: 0,
    route: null, routeIdx: 0, routeT: 0,
    stuckT: 0, revT: 0, revSteer: 0, skidT: 0
  };
  GameState.world.cops.push(c);
  return c;
}

/* ---------- Sistema de Búsqueda (Wanted 0–3 estrellas, ítem 3.1) ---------- */
function dispatchPoliceForPlayer() {
  const { P, world } = GameState;
  const cops = world.cops;
  const desired = Math.min(3, Math.max(1, P.want | 0));
  let chasing = 0;
  for (let i = 0; i < cops.length; i++) {
    const c = cops[i];
    if (c.mode === 3 || c.mode === 4) {
      chasing++;
      c.life = Math.max(c.life, 60);
    }
  }
  for (let i = 0; i < cops.length && chasing < desired; i++) {
    const c = cops[i];
    if (c.mode === 0) {
      c.mode = 3;
      c.tgt = P;
      c.life = Math.max(c.life, 65);
      chasing++;
    }
  }
  let guard = 0;
  while (chasing < desired && cops.length < 3 && guard++ < 5) {
    const ang = rnd(0, 6.28);
    const dist = rnd(60, 105);
    const nc = spawnCop(P.x + Math.cos(ang) * dist, P.z + Math.sin(ang) * dist);
    if (nc) {
      nc.mode = 3;
      nc.tgt = P;
      nc.life = 75;
      chasing++;
    }
  }
}

function reportCrime(minStars, points = 1, reason = '') {
  const { G, P } = GameState;
  if (G.inside >= 0 || G.busy || GameState.fx.fainting) return;
  _crimeScore += points;
  let next = Math.max(P.want || 0, minStars);
  if (next < 2 && _crimeScore >= 3) next = 2;
  if (next < 3 && _crimeScore >= 6) next = 3;
  next = cl(next, 0, 3);
  const increased = next > (P.want || 0);
  P.want = next;
  P.wantTimer = next === 1 ? 22 : next === 2 ? 26 : 30;
  if (increased) {
    _say('★'.repeat(P.want) + ' ¡La policía te busca!' + (reason ? ' · ' + reason : ''));
  }
  dispatchPoliceForPlayer();
}

function clearWanted(silent = false) {
  const { P, world } = GameState;
  P.want = 0;
  P.wantTimer = 0;
  _crimeScore = 0;
  for (let i = 0; i < world.cops.length; i++) {
    const c = world.cops[i];
    if (c.mode === 3 || c.mode === 4) {
      c.mode = 0;
      c.tgt = null;
      c.route = null;
      c.routeIdx = 0;
      if (c.of) { releaseOfficer(c.of.m); c.of = null; }
    }
  }
  for (let i = looseOfficers.length - 1; i >= 0; i--) {
    const o = looseOfficers[i];
    if (o.chasePlayer) {
      releaseOfficer(o.m);
      looseOfficers.splice(i, 1);
    }
  }
  if (!silent) _say('✅ Perdiste a la policía');
}

export function callCops(n) {
  const P = GameState.P;
  if (n === P) {
    reportCrime(Math.max(1, P.want || 1), 1);
    return;
  }
  if (Math.random() > 0.65) return;
  const cops = GameState.world.cops;
  let b = null, bd = 160;
  for (let i = 0; i < cops.length; i++) {
    const c = cops[i];
    if (c.mode === 0) {
      const d = Math.hypot(c.x - n.x, c.z - n.z);
      if (d < bd) { bd = d; b = c; }
    }
  }
  if (!b && cops.length < 3) {
    const nc = spawnCop(n.x + rnd(-80, 80), n.z + rnd(-80, 80));
    if (nc) b = nc;
  }
  if (b) { b.mode = 1; b.tgt = n; b.life += 40; }
}

/* ---------- Daño y combate (3.2 + 4.3) ---------- */
export function dmg(n) {
  const P = GameState.P;
  if (GameState.fx.fainting) return;
  const a = Math.min(P.arm, n * 0.6);
  P.arm -= a;
  const net = n - a;
  P.hp -= net;
  GameState.fx.dmgFlash = Math.min(1, (GameState.fx.dmgFlash || 0) + cl(net / 24, 0.25, 1));
  GameState.fx.shake = Math.min(1, (GameState.fx.shake || 0) + cl(net / 22, 0.14, 0.65));
  GameState.hooks?.onDamage?.(net);
}

/* ---------- Ragdoll del Jugador (bidireccional: atropellos, golpes enemigos localizados, desmayo) ---------- */
export function ragdollPlayer(vx, vy, vz, hitZone = 'chest', duration = 1.4, stayDown = false, hitOpts = null) {
  const { G, P, SH, SEAT, runtime } = GameState;
  const pm = runtime.pm;
  if (!pm || P.veh || G.busy || SH.open || SEAT.on) return false;
  if (!stayDown && hitZone !== 'pelvis' && P.ragdollImmunity > 0 && !RagdollSystem.isActive(pm)) return false;

  const h = hitOpts || {};
  const prevVx = P.vx || 0;
  const prevVz = P.vz || 0;

  P._meleePending = false;
  P.pc = 0;
  P.vx = 0;
  P.vz = 0;
  P.vy = 0;

  const isAlready = RagdollSystem.isActive(pm);
  if (isAlready) {
    RagdollSystem.impulse(pm, vx, vy, vz, hitZone, h);
    P.ragdollT = Math.max(P.ragdollT || 0, duration);
    if (pm.rig?.ragdoll) {
      pm.rig.ragdoll.stayDown = pm.rig.ragdoll.stayDown || stayDown;
      pm.rig.ragdoll.timer = Math.max(pm.rig.ragdoll.timer, duration);
    }
    return true;
  }

  P.ragdollT = stayDown ? 99 : duration;
  setF(pm, 4);
  RagdollSystem.trigger(pm, {
    vx,
    vy,
    vz,
    hitZone,
    nodeA: h.nodeA,
    nodeB: h.nodeB,
    segT: h.segT,
    isUppercut: !!h.isUppercut,
    fromCar: !!h.fromCar,
    baseVx: prevVx,
    baseVz: prevVz,
    duration: stayDown ? 99 : duration,
    stayDown,
    onRecover: (_g, ex, ez, yaw) => {
      P.x = ex;
      P.z = ez;
      P.y = onSlab(ex, ez);
      P.vx = 0;
      P.vz = 0;
      P.vy = 0;
      P.a = yaw;
      P.ragdollT = 0;
      P.ragdollImmunity = 0.85;
      setF(pm, 0);
    }
  });
  return true;
}

export function stopPlayerRagdoll() {
  const { P, runtime } = GameState;
  if (runtime.pm) {
    RagdollSystem.stop(runtime.pm);
    setF(runtime.pm, 0);
  }
  P.ragdollT = 0;
  P.ragdollImmunity = 0;
}

export function hurt(n, vx, vz, fromPlayer = true, dmgAmt = 100, hitOpts = null) {
  const o = hitOpts || {};
  const fromCar = !!o.fromCar;
  const isUppercut = !!o.isUppercut;
  const spd = Math.hypot(vx, vz);
  const hitZone = o.hitZone || (fromCar ? 'pelvis' : 'chest');
  const vy = o.vy != null ? o.vy : (fromCar ? cl(spd * 0.34, 2.8, 9.5) : o.isBat ? 4.2 : o.isShotgun ? 4.2 : 2.1);

  if (n._mansionBoss) {
    if (n.dead) {
      if (RagdollSystem.isActive(n.m)) {
        RagdollSystem.impulse(n.m, vx, vy, vz, hitZone, o);
      }
      return;
    }
    n.hp = (n.hp == null ? 100 : n.hp) - dmgAmt;
    n.aggro = 1;
    if (n.hp > 0) {
      /* El Reja aguanta golpes normales de pie, pero un Uppercut (o atropello rápido / combo en el aire) lo derriba en ragdoll localizado */
      if ((fromCar && spd > 6) || isUppercut || RagdollSystem.isActive(n.m)) {
        const dur = isUppercut ? 1.85 : 1.5;
        n.dn = Math.max(n.dn || 0, dur);
        n.punchT = 0;
        n._punchPending = false;
        setF(n.m, 4);
        RagdollSystem.trigger(n.m, {
          vx,
          vy,
          vz,
          hitZone,
          nodeA: o.nodeA,
          nodeB: o.nodeB,
          segT: o.segT,
          isUppercut,
          fromCar,
          duration: dur,
          stayDown: false,
          onRecover: (_g, ex, ez) => { n.x = cl(ex, -135, -104); n.z = cl(ez, 56, 87); n.dn = 0; setF(n.m, 3); }
        });
      } else {
        n.x = cl(n.x + vx * 0.055, -135, -104);
        n.z = cl(n.z + vz * 0.055, 56, 87);
        hit(n, 0.5);
        setF(n.m, 3);
      }
      bubble(n.m, 3);
      const spX = o.pointX != null ? o.pointX : n.x;
      const spY = o.pointY != null ? o.pointY : (onSlab(n.x, n.z) + 1.2 * PERSON_SCALE);
      const spZ = o.pointZ != null ? o.pointZ : n.z;
      spawnSparks(spX, spY, spZ, 14, fromCar ? NPC_CRASH_SPARK_COL : 0xffd54a);
      _say('👔 El Reja: ¡Largate! (' + Math.max(1, Math.ceil(n.hp)) + ' HP)');
      return;
    }
    n.dead = 1;
    n.dn = 99;
    n.punchT = 0;
    n._punchPending = false;
    n.vx = vx;
    n.vz = vz;
    if (n.lb) n.lb.visible = false;
    setF(n.m, 4);
    RagdollSystem.trigger(n.m, {
      vx,
      vy: Math.max(vy, 2.8),
      vz,
      hitZone,
      nodeA: o.nodeA,
      nodeB: o.nodeB,
      segT: o.segT,
      isUppercut,
      fromCar,
      duration: 99,
      stayDown: true
    });
    dropMansionDoorKey(n.x, n.z);
    if (fromPlayer) reportCrime(2, 2, 'Asalto en la plaza');
    _say('💀 ¡Mataste a El Reja! Agarrá la llave de la Mansión que soltó.');
    return;
  }

  if (n.arr > 0 || n.dead) return;
  /* Re-impacto / combo aéreo o en caída sobre cuerpos ya en ragdoll */
  if (n.dn > 0 || RagdollSystem.isActive(n.m)) {
    if (RagdollSystem.isActive(n.m)) {
      const extDur = isUppercut ? 2.8 : (fromCar ? 3.0 : 2.1);
      n.dn = Math.max(n.dn || 0, extDur);
      RagdollSystem.trigger(n.m, {
        vx,
        vy,
        vz,
        hitZone,
        nodeA: o.nodeA,
        nodeB: o.nodeB,
        segT: o.segT,
        isUppercut,
        fromCar,
        duration: n.dn
      });
    }
    return;
  }
  if (n.th && n.loot) { cash(n.x, n.z, n.loot); n.loot = 0; }
  const dur = o.duration || (isUppercut ? 3.6 : 3.2);
  const walkVx = n.th ? 0 : (n.ax ? 0 : (n.dir || 0) * 1.5);
  const walkVz = n.th ? 0 : (n.ax ? (n.dir || 0) * 1.5 : 0);
  n.dn = dur;
  n.vx = vx;
  n.vz = vz;
  setF(n.m, 4);
  RagdollSystem.trigger(n.m, {
    vx,
    vy,
    vz,
    hitZone,
    nodeA: o.nodeA,
    nodeB: o.nodeB,
    segT: o.segT,
    isUppercut,
    fromCar,
    baseVx: walkVx,
    baseVz: walkVz,
    duration: dur,
    onRecover: (_g, ex, ez) => {
      n.x = ex;
      n.z = ez;
      n.vx = 0;
      n.vz = 0;
      n.dn = 0;
      setF(n.m, 0);
    }
  });
  if (Math.random() < 0.65) cash(n.x, n.z, Math.ceil(rnd(5, 45)));
  if (fromPlayer && !n.th) {
    reportCrime(1, 1, 'Agresión');
  }
}

function dropMansionDoorKey(x, z) {
  const { P, runtime } = GameState;
  const kd = runtime.mansionKeyDrop;
  if (!kd || GameState.mansion.hasDoorKey) return;
  const baseY = onSlab(x, z);
  let dx = x - P.x;
  let dz = z - P.z;
  const len = Math.hypot(dx, dz);
  if (len > 0.05) {
    dx /= len;
    dz /= len;
  } else {
    const ang = rnd(0, Math.PI * 2);
    dx = Math.cos(ang);
    dz = Math.sin(ang);
  }
  kd.x = x;
  kd.z = z;
  kd.y = baseY + 1.25;
  kd.vx = dx * 3.8;
  kd.vz = dz * 3.8;
  kd.vy = 4.6;
  kd.spin = 0;
  kd.landed = 0;
  kd.pickupCd = 1.0;
  kd.active = 1;
  kd.m.position.set(kd.x, kd.y, kd.z);
  kd.m.visible = true;
  if (kd.lb) {
    kd.lb.position.set(kd.x, kd.y + 1.15, kd.z);
    kd.lb.visible = true;
  }
  spawnSparks(x, baseY + 1.1, z, 16, 0xffd54a);
}

export function mansionDoorKeyNear() {
  const { P, G, runtime, mansion } = GameState;
  const kd = runtime.mansionKeyDrop;
  if (G.inside || P.veh || mansion.hasDoorKey || !kd || !kd.active || !kd.landed || kd.pickupCd > 0) return null;
  return Math.hypot(kd.x - P.x, kd.z - P.z) < 2.8 ? kd : null;
}

export function pickupMansionDoorKey() {
  const { runtime, mansion } = GameState;
  const kd = runtime.mansionKeyDrop;
  if (!kd || !kd.active || mansion.hasDoorKey) return false;
  kd.active = 0;
  kd.landed = 0;
  kd.pickupCd = 0;
  kd.vx = 0;
  kd.vy = 0;
  kd.vz = 0;
  kd.m.visible = false;
  if (kd.lb) kd.lb.visible = false;
  mansion.hasDoorKey = 1;
  GameState.hooks?.syncMansion?.();
  _snd('keyPickup');
  spawnSparks(kd.x, onSlab(kd.x, kd.z) + 0.9, kd.z, 18, 0xffd54a);
  _say('🗝️ ¡Agarraste la llave de la Mansión Privada!');
  return true;
}

function hidePalancaDealer() {
  const dealer = GameState.runtime.palancaDealer;
  if (dealer) {
    dealer.active = false;
    dealer.timer = 0;
    if (dealer.m) dealer.m.visible = false;
  }
  if (GameState.world.palancaShop) {
    GameState.world.palancaShop.active = false;
  }
}

function summonPalancaDealer() {
  const { world, runtime } = GameState;
  const door = world.palancaDoor;
  const shop = world.palancaShop;
  if (!door || !shop) return;

  let dealer = runtime.palancaDealer;
  if (!dealer) {
    const m = person(0x2b1d2e, 0x161820, 0xd69f72, WORLD_ROOT, { style: 'jacket', hair: 1, hairCol: 0x141210 });
    label('🚬 PALANCA $450', 0, 2.35, 0, 0.25, m, false);
    m.visible = false;
    dealer = { m, active: false, timer: 0, x: door.npcX, y: 0, z: door.npcZ, rotY: door.rotY };
    runtime.palancaDealer = dealer;
  }

  const wasActive = dealer.active;
  dealer.x = door.npcX;
  dealer.z = door.npcZ;
  dealer.y = onSlab(door.npcX, door.npcZ);
  dealer.rotY = door.rotY;
  dealer.timer = 14;
  dealer.active = true;
  dealer.m.position.set(dealer.x, dealer.y, dealer.z);
  dealer.m.rotation.set(0, dealer.rotY, 0);
  dealer.m.visible = true;
  shop.x = dealer.x;
  shop.z = dealer.z;
  shop.npc = dealer.m;
  shop.active = true;
  const sinR = Math.sin(door.rotY), cosR = Math.cos(door.rotY);
  shop.cam = [dealer.x + 3.0 * sinR + 0.5 * cosR, dealer.y + 1.85 * PERSON_SCALE, dealer.z + 3.0 * cosR - 0.5 * sinR];
  shop.look = [dealer.x, dealer.y + 1.45 * PERSON_SCALE, dealer.z];
  if (!wasActive) {
    _say('🚪 Salió alguien de la casa... acercate con [E]');
  }
}

function updatePalancaDealer(dt) {
  const { G, P, SH, runtime, world } = GameState;
  const dealer = runtime.palancaDealer;
  if (!dealer || !dealer.active) return;
  if (G.inside >= 0) {
    hidePalancaDealer();
    return;
  }
  const dx = P.x - dealer.x;
  const dz = P.z - dealer.z;
  dealer.rotY = Math.atan2(dx, dz);
  dealer.m.rotation.y = dealer.rotY;
  idle(dealer.m, dt, false);

  if (SH.open && SH.s === world.palancaShop) return;
  dealer.timer -= dt;
  if (dealer.timer <= 0) {
    const dist = Math.hypot(dx, dz);
    hidePalancaDealer();
    if (dist < 18) _say('🚪 El vendedor volvió adentro');
  }
}

const ZOMBIE_PLANE_CX = 3600;
const ZOMBIE_PLANE_CZ = 2000;
const ZOMBIE_PLANE_HALF = 38.2;
let _zombiePlaneRoot = null;

function getZombiePlaneRoot() {
  if (!_zombiePlaneRoot) {
    _zombiePlaneRoot = new THREE.Group();
    _zombiePlaneRoot.userData.ignoreBullets = true;
    INTERIORS_ROOT.add(_zombiePlaneRoot);
  }
  return _zombiePlaneRoot;
}

function exitZombiePlane() {
  const { P, runtime } = GameState;
  const zp = runtime.zombiePlane;
  if (!zp) return;
  for (let i = 0; i < zp.zombies.length; i++) {
    const z = zp.zombies[i];
    if (z && z.m) {
      RagdollSystem.stop(z.m);
      disposeObj(z.m);
    }
  }
  zp.zombies.length = 0;
  for (let i = 0; i < zp.drops.length; i++) {
    const d = zp.drops[i];
    if (d && d.m) disposeObj(d.m);
  }
  zp.drops.length = 0;
  if (zp.savedLoadout) {
    const lo = zp.savedLoadout;
    P.guns = Object.assign({}, lo.guns);
    P.cur = lo.cur;
    P.hold = lo.hold;
    P.ammo = lo.ammo;
    zp.savedLoadout = null;
  }
  zp.active = 0;
  zp.wave = 0;
  zp.kills = 0;
  zp.toSpawn = 0;
  zp.spawnT = 0;
  zp.intermissionT = 0;
}

function enterZombiePlane() {
  const { P, runtime } = GameState;
  const zp = runtime.zombiePlane;
  if (!zp) return;
  if (zp.active) exitZombiePlane();
  zp.savedLoadout = {
    guns: Object.assign({}, P.guns),
    cur: P.cur,
    hold: P.hold,
    ammo: P.ammo
  };
  P.guns.ak = 1;
  P.cur = 'ak';
  P.hold = 'ak';
  zp.active = 1;
  zp.wave = 1;
  zp.kills = 0;
  zp.toSpawn = 5;
  zp.spawnT = 0.8;
  zp.intermissionT = 0;
  _say('🧟 Oleada 1 · AK-47 Silenciada (balas infinitas)');
}

function spawnZombieDrop(x, z) {
  const zp = GameState.runtime.zombiePlane;
  if (!zp || zp.drops.length >= 16) return;
  const isMed = Math.random() < 0.5;
  const g = new THREE.Group();
  if (isMed) {
    const box = new THREE.Mesh(UNIT_BOX, M(0xffffff));
    box.scale.set(0.46, 0.24, 0.36);
    const crossH = new THREE.Mesh(UNIT_BOX, M(0x2e7d32));
    crossH.scale.set(0.24, 0.26, 0.09);
    const crossV = new THREE.Mesh(UNIT_BOX, M(0x2e7d32));
    crossV.scale.set(0.09, 0.26, 0.24);
    g.add(box, crossH, crossV);
  } else {
    const bill = new THREE.Mesh(UNIT_BOX, M(0x43a047));
    bill.scale.set(0.48, 0.14, 0.28);
    g.add(bill);
  }
  g.position.set(x, 0.35, z);
  getZombiePlaneRoot().add(g);
  zp.drops.push({ m: g, x, z, type: isMed ? 'med' : 'cash', spin: rnd(0, 6) });
}

function spawnEdgeZombie(wave) {
  const { P, runtime } = GameState;
  const zp = runtime.zombiePlane;
  if (!zp) return;

  let edge = (Math.random() * 4) | 0;
  let x = ZOMBIE_PLANE_CX;
  let z = ZOMBIE_PLANE_CZ;
  for (let tries = 0; tries < 2; tries++) {
    if (edge === 0) {
      x = rnd(ZOMBIE_PLANE_CX - ZOMBIE_PLANE_HALF, ZOMBIE_PLANE_CX + ZOMBIE_PLANE_HALF);
      z = ZOMBIE_PLANE_CZ - ZOMBIE_PLANE_HALF;
    } else if (edge === 1) {
      x = rnd(ZOMBIE_PLANE_CX - ZOMBIE_PLANE_HALF, ZOMBIE_PLANE_CX + ZOMBIE_PLANE_HALF);
      z = ZOMBIE_PLANE_CZ + ZOMBIE_PLANE_HALF;
    } else if (edge === 2) {
      x = ZOMBIE_PLANE_CX - ZOMBIE_PLANE_HALF;
      z = rnd(ZOMBIE_PLANE_CZ - ZOMBIE_PLANE_HALF, ZOMBIE_PLANE_CZ + ZOMBIE_PLANE_HALF);
    } else {
      x = ZOMBIE_PLANE_CX + ZOMBIE_PLANE_HALF;
      z = rnd(ZOMBIE_PLANE_CZ - ZOMBIE_PLANE_HALF, ZOMBIE_PLANE_CZ + ZOMBIE_PLANE_HALF);
    }
    if (Math.hypot(x - P.x, z - P.z) >= 12) break;
    edge = (edge + 1) % 4;
  }

  const m = person(
    pick([0xe53935, 0x43a047, 0xfdd835, 0x8e24aa, 0xff7043, 0xeeeeee, 0x1e88e5]),
    pick([0x333333, 0x1a237e, 0x4e342e, 0x263238]),
    pick([0x7fa074, 0x8ea885, 0x9eb092, 0x6f8f68]),
    getZombiePlaneRoot(),
    { style: Math.random() < 0.35 ? 'jacket' : 'casual', varyBuild: true }
  );
  setF(m, pick([3, 5]));
  m.position.set(x, 0, z);
  m.rotation.y = Math.atan2(P.x - x, P.z - z);

  zp.zombies.push({
    m,
    x,
    z,
    ph: rnd(0, 6),
    hp: 55 + Math.min(65, (wave - 1) * 8),
    speed: rnd(2.35, 3.25) + Math.min(1.75, (wave - 1) * 0.16),
    atkCd: 0.4,
    dead: 0,
    dn: 0
  });
}

function hurtZombie(z, vx, vz, dmgAmt, hitOpts = null) {
  const { P, runtime } = GameState;
  const zp = runtime.zombiePlane;
  if (!z || !zp) return;
  const o = hitOpts || {};
  const hitZone = o.hitZone || 'chest';
  const isUppercut = !!o.isUppercut;
  const vy = o.vy != null ? o.vy : (o.isBat ? 3.8 : 2.1);

  if (z.dead || RagdollSystem.isActive(z.m)) {
    if (RagdollSystem.isActive(z.m)) {
      RagdollSystem.impulse(z.m, vx * 0.85, vy * 0.75, vz * 0.85, hitZone, o);
    }
    return;
  }

  const spd = Math.hypot(vx, vz) || 1;
  const spX = o.pointX != null ? o.pointX : z.x;
  const spY = o.pointY != null ? o.pointY : (1.1 * PERSON_SCALE);
  const spZ = o.pointZ != null ? o.pointZ : z.z;
  z.hp = Math.max(0, z.hp - dmgAmt);
  spawnDirectionalBlood(spX, spY, spZ, z.hp <= 0 ? 18 : 10, vx / spd, 0.25, vz / spd);

  if (z.hp > 0) {
    z.x = cl(z.x + vx * 0.025, ZOMBIE_PLANE_CX - ZOMBIE_PLANE_HALF, ZOMBIE_PLANE_CX + ZOMBIE_PLANE_HALF);
    z.z = cl(z.z + vz * 0.025, ZOMBIE_PLANE_CZ - ZOMBIE_PLANE_HALF, ZOMBIE_PLANE_CZ + ZOMBIE_PLANE_HALF);
    z.m.position.set(z.x, 0, z.z);
    return;
  }

  z.dead = 1;
  z.dn = 2.6;
  zp.kills++;
  P.money += 25;
  setF(z.m, 4);
  RagdollSystem.trigger(z.m, {
    vx,
    vy: Math.max(vy, 2.5),
    vz,
    hitZone,
    nodeA: o.nodeA,
    nodeB: o.nodeB,
    segT: o.segT,
    isUppercut,
    duration: 99,
    stayDown: true
  });
  if (Math.random() < 0.28) {
    spawnZombieDrop(z.x, z.z);
  }
}

function updateZombiePlane(dt) {
  const { G, P, runtime } = GameState;
  const zp = runtime.zombiePlane;
  if (!zp || !zp.active || G.inside !== 10) return;

  const zombies = zp.zombies;
  let livingCount = 0;
  for (let i = 0; i < zombies.length; i++) {
    if (!zombies[i].dead) livingCount++;
  }

  if (zp.toSpawn > 0) {
    zp.spawnT -= dt;
    if (zp.spawnT <= 0 && livingCount < 16) {
      spawnEdgeZombie(zp.wave);
      zp.toSpawn--;
      livingCount++;
      zp.spawnT = Math.max(0.32, 0.85 - zp.wave * 0.04);
    }
  } else if (livingCount === 0) {
    if (zp.intermissionT <= 0) {
      zp.intermissionT = 3.0;
      const bonus = 50 * zp.wave;
      P.money += bonus;
      _say('🧟 ¡Oleada ' + zp.wave + ' superada! +$' + bonus);
    } else {
      zp.intermissionT -= dt;
      if (zp.intermissionT <= 0) {
        zp.wave++;
        zp.toSpawn = 5 + (zp.wave - 1) * 3;
        zp.spawnT = 0.4;
        _say('🧟 ¡Oleada ' + zp.wave + '!');
      }
    }
  }

  for (let i = zombies.length - 1; i >= 0; i--) {
    const z = zombies[i];
    if (z.dead) {
      z.dn -= dt;
      if (z.dn <= 0) {
        RagdollSystem.stop(z.m);
        disposeObj(z.m);
        zombies.splice(i, 1);
      }
      continue;
    }

    const dx = P.x - z.x;
    const dz = P.z - z.z;
    const dist = Math.hypot(dx, dz) || 1;
    let mx = dx / dist;
    let mz = dz / dist;

    /* Separación suave entre zombis para que no se amontonen en un solo punto */
    for (let j = 0; j < zombies.length; j++) {
      if (j === i || zombies[j].dead) continue;
      const oz = zombies[j];
      const sx = z.x - oz.x;
      const sz = z.z - oz.z;
      const d2 = sx * sx + sz * sz;
      if (d2 > 1e-4 && d2 < 1.1) {
        const d = Math.sqrt(d2);
        const push = (1.05 - d) * 1.4;
        mx += (sx / d) * push;
        mz += (sz / d) * push;
      }
    }
    const mLen = Math.hypot(mx, mz) || 1;
    if (dist > 0.95) {
      z.x = cl(z.x + (mx / mLen) * z.speed * dt, ZOMBIE_PLANE_CX - ZOMBIE_PLANE_HALF, ZOMBIE_PLANE_CX + ZOMBIE_PLANE_HALF);
      z.z = cl(z.z + (mz / mLen) * z.speed * dt, ZOMBIE_PLANE_CZ - ZOMBIE_PLANE_HALF, ZOMBIE_PLANE_CZ + ZOMBIE_PLANE_HALF);
    }

    z.m.position.set(z.x, 0, z.z);
    z.m.rotation.y = Math.atan2(dx, dz);
    z.ph += dt * z.speed * 1.45;
    animateHumanoid(z.m, 'walk', { ph: z.ph, speed: z.speed, lockArmL: true, lockArmR: true }, dt);
    if (z.m.rig && z.m.rig.bones) {
      const b = z.m.rig.bones;
      const sway = Math.sin(z.ph * 0.5) * 0.12;
      b.upperArmL.rotation.set(-2.22 + sway, 0.08, -0.14);
      b.lowerArmL.rotation.set(-0.28, 0, 0);
      b.upperArmR.rotation.set(-2.22 - sway, -0.08, 0.14);
      b.lowerArmR.rotation.set(-0.28, 0, 0);
    }

    if (z.atkCd > 0) z.atkCd -= dt;
    if (dist < 1.35 && z.atkCd <= 0 && P.hp > 0) {
      z.atkCd = 1.05;
      dmg(12);
      _snd('punch');
      _snd('ouch');
    }
  }

  const drops = zp.drops;
  for (let i = drops.length - 1; i >= 0; i--) {
    const d = drops[i];
    d.spin += dt * 2.6;
    d.m.rotation.y = d.spin;
    d.m.position.y = 0.35 + Math.sin(d.spin * 1.5) * 0.08;
    if (Math.hypot(d.x - P.x, d.z - P.z) < 1.35) {
      if (d.type === 'med') {
        if (P.hp < 100) {
          P.hp = Math.min(100, P.hp + 25);
          _say('🩹 +25 vida');
        } else {
          P.money += 15;
          _say('🩹 Vida llena · +$15');
        }
      } else {
        P.money += 35;
        _snd('cash');
        _say('💵 +$35');
      }
      disposeObj(d.m);
      drops.splice(i, 1);
    }
  }
}

function syncMansionBossState() {
  const { runtime, mansion } = GameState;
  const boss = runtime.mansionBoss;
  const kd = runtime.mansionKeyDrop;
  const hasDoorKey = !!mansion.hasDoorKey;
  if (kd) {
    kd.active = 0;
    kd.landed = 0;
    kd.pickupCd = 0;
    kd.vx = 0;
    kd.vy = 0;
    kd.vz = 0;
    kd.m.visible = false;
    if (kd.lb) kd.lb.visible = false;
  }
  if (boss) {
    if (hasDoorKey) {
      boss.dead = 1;
      boss.dn = 0.5;
      boss.hp = 0;
      boss.aggro = 0;
      boss.m.visible = false;
      if (boss.lb) boss.lb.visible = false;
    } else {
      boss.dead = 0;
      boss.dn = 0;
      boss.hp = 100;
      boss.aggro = 0;
      boss.atkCd = 0;
      boss.vx = 0;
      boss.vz = 0;
      boss.x = boss.hx;
      boss.z = boss.hz;
      boss.ang = 0;
      boss.m.visible = true;
      RagdollSystem.stop(boss.m);
      resetHumanoidPose(boss.m);
      boss.m.rotation.set(0, 0, 0);
      boss.m.position.set(boss.x, onSlab(boss.x, boss.z), boss.z);
      setF(boss.m, 0);
      if (boss.lb) {
        boss.lb.position.set(boss.x, onSlab(boss.x, boss.z) + 3.0 * PERSON_SCALE, boss.z);
        boss.lb.visible = true;
      }
    }
  }
}

function hitOfficer(o, fx, fz, force = 12, hitOpts = null) {
  if (!o) return false;
  const h = hitOpts || {};
  const fromCar = !!h.fromCar;
  const isUppercut = !!h.isUppercut;
  const hitZone = h.hitZone || (fromCar ? 'pelvis' : 'chest');
  const vx = h.vx != null ? h.vx : fx * force;
  const vz = h.vz != null ? h.vz : fz * force;
  const vy = h.vy != null ? h.vy : (fromCar ? cl(force * 0.34, 2.8, 9.0) : 2.3);

  o.punchT = 0;
  o._punchPending = false;

  if (o.dn > 0 || RagdollSystem.isActive(o.m)) {
    if (RagdollSystem.isActive(o.m)) {
      const extDur = isUppercut ? 2.8 : 2.2;
      o.dn = Math.max(o.dn || 0, extDur);
      RagdollSystem.trigger(o.m, {
        vx,
        vy,
        vz,
        hitZone,
        nodeA: h.nodeA,
        nodeB: h.nodeB,
        segT: h.segT,
        isUppercut,
        fromCar,
        duration: o.dn
      });
      return true;
    }
    return false;
  }

  const dur = h.duration || (isUppercut ? 4.0 : 3.6);
  o.dn = dur;
  o.vx = vx;
  o.vz = vz;
  setF(o.m, 4);
  RagdollSystem.trigger(o.m, {
    vx,
    vy,
    vz,
    hitZone,
    nodeA: h.nodeA,
    nodeB: h.nodeB,
    segT: h.segT,
    isUppercut,
    fromCar,
    duration: dur,
    onRecover: (_g, ex, ez) => {
      o.x = ex;
      o.z = ez;
      o.vx = 0;
      o.vz = 0;
      o.dn = 0;
      setF(o.m, 0);
    }
  });
  const spX = h.pointX != null ? h.pointX : o.x;
  const spY = h.pointY != null ? h.pointY : (onSlab(o.x, o.z) + 1.1 * PERSON_SCALE);
  const spZ = h.pointZ != null ? h.pointZ : o.z;
  spawnSparks(spX, spY, spZ, fromCar ? 16 : 8, fromCar ? NPC_CRASH_SPARK_COL : 0x4fc3f7);
  reportCrime(3, 3, 'Ataque a policía');
  return true;
}

function turHit(tr, g, vx, vz, hitOpts = null) {
  const h = hitOpts || {};
  const fromCar = !!h.fromCar;
  const isUppercut = !!h.isUppercut;
  const hitZone = h.hitZone || (fromCar ? 'pelvis' : 'chest');
  const spd = Math.hypot(vx, vz);
  const vy = h.vy != null ? h.vy : (fromCar ? cl(spd * 0.34, 2.8, 9.0) : 2.3);

  g.punchT = 0;
  g._punchPending = false;

  if (g.dn > 0 || RagdollSystem.isActive(g)) {
    if (RagdollSystem.isActive(g)) {
      const extDur = isUppercut ? 2.8 : 2.1;
      g.dn = Math.max(g.dn || 0, extDur);
      RagdollSystem.trigger(g, {
        vx,
        vy,
        vz,
        hitZone,
        nodeA: h.nodeA,
        nodeB: h.nodeB,
        segT: h.segT,
        isUppercut,
        fromCar,
        duration: g.dn
      });
    }
    return;
  }

  const dur = h.duration || (isUppercut ? 3.2 : 2.6);
  g.dn = dur;
  g.vx = vx;
  g.vz = vz;
  setF(g, 4);
  RagdollSystem.trigger(g, {
    vx,
    vy,
    vz,
    hitZone,
    nodeA: h.nodeA,
    nodeB: h.nodeB,
    segT: h.segT,
    isUppercut,
    fromCar,
    duration: dur,
    onRecover: () => {
      g.vx = 0;
      g.vz = 0;
      g.dn = 0;
      setF(g, 0);
    }
  });
  if (Math.random() < 0.65) cash(g.position.x, g.position.z, Math.ceil(rnd(15, 60)));
  if (!(tr.ang > 0)) _say('🛵 Turros: ¡Ahora vas a ver, gil!');
  tr.ang = 14;
  if (!h.silentPunchSnd) _snd('punch');
}

function estimateBulletZone(tx, tz, d, aimPitch) {
  const { P } = GameState;
  const hitY = (P.y + 1.38 * PERSON_SCALE + Math.tan(cl(aimPitch || 0, -0.55, 0.72)) * d) - onSlab(tx, tz);
  const hNorm = hitY / PERSON_SCALE;
  if (hNorm >= 1.50) return 'head';
  if (hNorm >= 1.16) return 'chest';
  if (hNorm >= 0.86) return 'abdomen';
  return Math.random() < 0.5 ? 'legL' : 'legR';
}

function turShot(fx, fz, maxR, sp, aimPitch = 0) {
  const P = GameState.P;
  const TUR = GameState.world.TUR;
  let any = false;
  for (let i = 0; i < TUR.length; i++) {
    const tr = TUR[i];
    for (let j = 0; j < tr.ps.length; j++) {
      const g = tr.ps[j];
      if (g.dn > 0) continue;
      const dx = g.position.x - P.x, dz = g.position.z - P.z;
      const d = Math.hypot(dx, dz) || 1;
      const u = (dx * fx + dz * fz) / d;
      if (d < maxR && u > 0 && Math.sqrt(Math.max(0, 1 - u * u)) < Math.max(sp, 0.9 / d)) {
        const hitZone = estimateBulletZone(g.position.x, g.position.z, d, aimPitch);
        turHit(tr, g, fx * 14, fz * 14, { vy: 2.8, hitZone });
        spawnSparks(g.position.x, onSlab(g.position.x, g.position.z) + 1.1 * PERSON_SCALE, g.position.z, 7, 0xffcc44);
        any = true;
      }
    }
  }
  return any;
}

/* Soft lock-on al objetivo más cercano en cono frontal ~18° (cos(18°) ≈ 0.951) */
function findAimTarget(range, coneCos = 0.95) {
  const { P, input, world } = GameState;
  const camFx = Math.sin(input.camYaw);
  const camFz = Math.cos(input.camYaw);
  let best = null;
  let bestScore = 1e9;

  const evalTarget = (tx, tz, hostileBonus) => {
    const dx = tx - P.x, dz = tz - P.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.6 || d > range) return;
    const ux = dx / d, uz = dz / d;
    const dot = ux * camFx + uz * camFz;
    if (dot < coneCos) return;
    if (rayWall(P.x, P.z, ux, uz, d, 1.5) < d - 1.1) return;
    const score = d * (1.25 - dot) - hostileBonus;
    if (score < bestScore) {
      bestScore = score;
      best = { x: tx, z: tz, yaw: Math.atan2(dx, dz), dist: d };
    }
  };

  /* Policías a pie */
  for (let i = 0; i < world.cops.length; i++) {
    const o = world.cops[i].of;
    if (o && !(o.dn > 0)) evalTarget(o.x, o.z, 12);
  }
  for (let i = 0; i < looseOfficers.length; i++) {
    const o = looseOfficers[i];
    if (o && !(o.dn > 0)) evalTarget(o.x, o.z, 12);
  }
  /* Turros */
  for (let i = 0; i < world.TUR.length; i++) {
    const tr = world.TUR[i];
    for (let j = 0; j < tr.ps.length; j++) {
      const g = tr.ps[j];
      if (!(g.dn > 0)) evalTarget(g.position.x, g.position.z, tr.ang > 0 ? 12 : 4);
    }
  }
  /* NPCs (priorizar ladrones y jefes) */
  for (let i = 0; i < world.npcs.length; i++) {
    const n = world.npcs[i];
    if (n.dn > 0 || n.arr > 0 || n.dead) continue;
    evalTarget(n.x, n.z, (n.th || n._mansionBoss) ? 14 : 0);
  }
  /* Recepcionista de la Concesionaria (permitir apuntar por encima del mostrador bajo) */
  const rec = worldRefs.dealership && worldRefs.dealership.receptionist;
  if (rec && !rec.shot && GameState.G.inside < 0) {
    const dx = rec.x - P.x, dz = rec.z - P.z;
    const d = Math.hypot(dx, dz);
    if (d > 0.6 && d <= Math.min(range, 18)) {
      const ux = dx / d, uz = dz / d;
      const dot = ux * camFx + uz * camFz;
      if (dot >= coneCos && rayWall(P.x, P.z, ux, uz, d, 1.5) >= d - 2.6) {
        const score = d * (1.25 - dot) - 6;
        if (score < bestScore) {
          bestScore = score;
          best = { x: rec.x, z: rec.z, yaw: Math.atan2(dx, dz), dist: d, isReceptionist: true };
        }
      }
    }
  }
  return best;
}

/* ---------- Resolución de impactos balísticos en personajes, recepcionista, jugador y explosiones ---------- */
function handleBulletHitHumanoid(kind, ref, extraRef, info) {
  const { P, G } = GameState;
  const hitZone = info.hitZone || 'chest';
  const isHead = hitZone === 'head';
  const isLeg = hitZone === 'legL' || hitZone === 'legR';
  const isShotgun = info.weaponKey === 'esc';
  const imp = info.impulse || 12;
  const vx = info.fx * imp;
  const vz = info.fz * imp;
  const vy = cl(info.fy * imp * 0.45 + (isHead ? 2.4 : isShotgun ? 3.2 : 1.5), 0.8, 5.5);

  const hitOpts = {
    isShotgun,
    hitZone,
    nodeA: info.nodeA,
    nodeB: info.nodeB,
    segT: info.segT,
    vy,
    pointX: info.pointX,
    pointY: info.pointY,
    pointZ: info.pointZ,
    silentPunchSnd: true
  };

  if (kind === 'npc') {
    const n = ref;
    if (!n || n.arr > 0) return;
    if (n._mansionBoss) {
      hurt(n, vx, vz, info.fromPlayer, info.dmgAmt, hitOpts);
      return;
    }
    if (n.dn > 0 || RagdollSystem.isActive(n.m)) {
      if (RagdollSystem.isActive(n.m)) {
        n.dn = Math.max(n.dn || 0, isHead ? 4.5 : 2.6);
        RagdollSystem.impulse(n.m, vx * 0.85, vy * 0.75, vz * 0.85, hitZone, hitOpts);
      }
      return;
    }
    if (n.hp == null) n.hp = 80;
    n.hp = info.headKill ? 0 : Math.max(0, n.hp - info.dmgAmt);
    const shouldKnockdown = info.headKill || n.hp <= 0 || isLeg || (isShotgun && info.dmgAmt >= 22);
    if (shouldKnockdown) {
      hitOpts.duration = info.headKill ? 6.2 : n.hp <= 0 ? 5.0 : 3.2;
      hurt(n, vx, vz, info.fromPlayer, info.dmgAmt, hitOpts);
      if (n.hp <= 0) n.hp = 80;
    } else {
      /* Stagger realista sin derribar todavía + reacción de pánico */
      n.x += info.fx * 0.28;
      n.z += info.fz * 0.28;
      hit(n, 0.45);
      setF(n.m, 2);
      bubble(n.m, 2);
      if (info.fromPlayer && !n.th && G.inside < 0) reportCrime(2, 2, 'Disparos');
    }
    return;
  }

  if (kind === 'officer') {
    const o = ref;
    if (!o) return;
    if (o.dn > 0 || RagdollSystem.isActive(o.m)) {
      if (RagdollSystem.isActive(o.m)) {
        o.dn = Math.max(o.dn || 0, isHead ? 4.8 : 2.5);
        RagdollSystem.impulse(o.m, vx * 0.85, vy * 0.75, vz * 0.85, hitZone, hitOpts);
      }
      return;
    }
    if (o.hp == null) o.hp = 92;
    o.hp = info.headKill ? 0 : Math.max(0, o.hp - info.dmgAmt);
    const shouldKnockdown = info.headKill || o.hp <= 0 || isLeg || (isShotgun && info.dmgAmt >= 22);
    if (shouldKnockdown) {
      hitOpts.duration = info.headKill ? 6.5 : o.hp <= 0 ? 5.2 : 3.3;
      hitOfficer(o, info.fx, info.fz, imp, hitOpts);
      if (o.hp <= 0) o.hp = 92;
    } else {
      o.x += info.fx * 0.24;
      o.z += info.fz * 0.24;
      hit(o, 0.45);
      setF(o.m, 3);
      if (info.fromPlayer && G.inside < 0) reportCrime(3, 3, 'Tiroteo');
    }
    return;
  }

  if (kind === 'turro') {
    const g = ref;
    const tr = extraRef;
    if (!g || !tr) return;
    if (g.dn > 0 || RagdollSystem.isActive(g)) {
      if (RagdollSystem.isActive(g)) {
        g.dn = Math.max(g.dn || 0, isHead ? 4.5 : 2.4);
        RagdollSystem.impulse(g, vx * 0.85, vy * 0.75, vz * 0.85, hitZone, hitOpts);
      }
      return;
    }
    if (g.hp == null) g.hp = 85;
    g.hp = info.headKill ? 0 : Math.max(0, g.hp - info.dmgAmt);
    const shouldKnockdown = info.headKill || g.hp <= 0 || isLeg || (isShotgun && info.dmgAmt >= 22);
    if (shouldKnockdown) {
      hitOpts.duration = info.headKill ? 5.8 : g.hp <= 0 ? 4.6 : 3.0;
      turHit(tr, g, vx, vz, hitOpts);
      if (g.hp <= 0) g.hp = 85;
    } else {
      g.position.x += info.fx * 0.24;
      g.position.z += info.fz * 0.24;
      setF(g, 3);
      bubble(g, 3);
      if (!(tr.ang > 0)) _say('🛵 Turros: ¡Ahora vas a ver, gil!');
      tr.ang = 14;
      if (info.fromPlayer && G.inside < 0) reportCrime(2, 2, 'Disparos');
    }
    return;
  }

  if (kind === 'zombie') {
    hurtZombie(ref, vx, vz, info.headKill ? 999 : info.dmgAmt, hitOpts);
  }
}

function handleBulletHitReceptionist(rec, px, py, pz) {
  if (!rec || rec.shot) return;
  rec.shot = true;
  rec.handsUp = true;
  if (!GameState.dealership.robbed) {
    GameState.dealership.robbed = 1;
    GameState.dealership.alarmT = 12;
    GameState.hooks?.lowerDealershipPad?.('all');
    _snd('alarm');
    _snd('hydraulic');
  }
  _say('🚨 ¡Le disparaste a la recepcionista! (3★)');
  reportCrime(3, 3, 'Disparo en la concesionaria');
}

/* ===== ARMERÍA FÍSICA: EXHIBIDORES, CARRITO, MOSTRADOR, ROBO Y VENDEDOR CON ESCOPETA ===== */
function clearArmoryCounterVisuals(arm) {
  if (!arm || !arm.counterItemsGroup) return;
  while (arm.counterItemsGroup.children.length > 0) {
    arm.counterItemsGroup.remove(arm.counterItemsGroup.children[0]);
  }
}

function rebuildArmoryCounterVisuals(arm) {
  if (!arm || !arm.counterItemsGroup) return;
  clearArmoryCounterVisuals(arm);
  const items = arm.onCounter;
  if (!items || !items.length) return;
  const count = items.length;
  const spacing = Math.min(0.68, 2.8 / Math.max(1, count));
  const startX = -((count - 1) * spacing) * 0.5;
  for (let i = 0; i < count; i++) {
    const it = items[i];
    const slot = new THREE.Group();
    slot.position.set(startX + i * spacing, 0.06, 0);
    if (it.kind === 'weapon' && arm.weaponTemplates && arm.weaponTemplates[it.gunKey]) {
      const m = arm.weaponTemplates[it.gunKey].clone(true);
      m.scale.setScalar(it.counterScale || 1.15);
      m.rotation.set(0, Math.PI * 0.5, -Math.PI * 0.5);
      slot.add(m);
    } else if (it.kind === 'ammo' && arm.makeAmmoBoxMesh) {
      const b = arm.makeAmmoBoxMesh(it.counterScale || 0.9);
      b.position.y = -0.06;
      slot.add(b);
    }
    arm.counterItemsGroup.add(slot);
  }
}

function grantArmoryItem(it) {
  const { P } = GameState;
  if (it.kind === 'weapon' && it.gunKey) {
    P.guns[it.gunKey] = 1;
    if (it.gunKey === 'pist') P.ammo = (P.ammo || 0) + 30;
    P.cur = it.gunKey;
    if (GameState.hooks?.syncWeaponVisuals) GameState.hooks.syncWeaponVisuals();
  } else if (it.kind === 'ammo') {
    P.ammo = (P.ammo || 0) + (it.ammoAmt || 30);
  }
}

function restockArmoryDisplays(arm) {
  if (!arm || !arm.displays) return;
  for (const d of arm.displays) {
    d.available = true;
    d.restockT = 0;
    if (d.modelSlot) d.modelSlot.visible = true;
  }
}

function triggerArmoryTheft(arm) {
  if (!arm || !arm.cart.length) return;
  const stolenCount = arm.cart.length;
  for (const it of arm.cart) {
    grantArmoryItem(it);
  }
  arm.cart.length = 0;
  _snd('alarm');
  _snd('gunshot');
  _say('🚨 ¡Te fuiste sin pagar ' + stolenCount + (stolenCount === 1 ? ' ítem' : ' ítems') + '! El vendedor sacó la escopeta (2★)');
  reportCrime(2, 2, 'Robo en la Armería');

  const v = arm.vendor;
  if (v && !v.dead) {
    v.hostile = true;
    v.leavingCounter = true;
    v.shootCd = 0.7;
    if (v.gunGroup) v.gunGroup.visible = true;
  }
}

function handleBulletHitArmoryVendor(v, dmgAmt, isHead, px, py, pz) {
  const arm = worldRefs.armory;
  if (!v || v.dead) return;
  const dmgFinal = (dmgAmt || 25) * (isHead ? 1.85 : 1);
  v.hp -= dmgFinal;
  if (v.hp <= 0) {
    v.hp = 0;
    v.dead = true;
    v.hostile = false;
    v.respawnT = 45;
    if (v.gunGroup) v.gunGroup.visible = false;
    if (v.m) {
      v.m.rotation.x = -Math.PI * 0.48;
      v.m.position.y = v.baseY + 0.15;
    }
    _say('💀 Abatiste al vendedor de la Armería');
    reportCrime(2, 2, 'Ataque en la Armería');
    return;
  }
  if (!v.hostile) {
    v.hostile = true;
    v.leavingCounter = true;
    v.shootCd = 0.55;
    if (v.gunGroup) v.gunGroup.visible = true;
    _say('¡El vendedor sacó su escopeta!');
    reportCrime(1, 1, 'Agresión al vendedor');
  }
  if (arm && arm.onCounter.length && !isHead) {
    /* Mantener los ítems en el mostrador */
  }
}

function armoryActionNear() {
  const { P, G } = GameState;
  if (G.inside >= 0 || P.veh) return null;
  const arm = worldRefs.armory;
  if (!arm || !arm.vendor || arm.vendor.dead) return null;

  /* 1. Cercanía al mostrador */
  const cDist = Math.hypot(P.x - arm.counter.x, P.z - arm.counter.z);
  if (cDist < arm.counter.r) {
    if (arm.cart.length > 0) {
      const totalCart = arm.cart.reduce((s, it) => s + it.price, 0);
      const count = arm.cart.length;
      return {
        type: 'armoryPlace',
        label: 'APOYAR EN MOSTRADOR (' + count + ' · $' + totalCart + ')',
        run: () => {
          for (const it of arm.cart) arm.onCounter.push(it);
          arm.cart.length = 0;
          rebuildArmoryCounterVisuals(arm);
          const totalAll = arm.onCounter.reduce((s, it) => s + it.price, 0);
          _say('💰 Vendedor: "Son $' + totalAll + '. Apretá E de nuevo para pagar."');
          _snd('click');
        }
      };
    }
    if (arm.onCounter.length > 0) {
      const totalAll = arm.onCounter.reduce((s, it) => s + it.price, 0);
      return {
        type: 'armoryPay',
        label: 'PAGAR $' + totalAll,
        run: () => {
          if (P.money < totalAll) {
            _say('No te alcanza la plata (necesitás $' + totalAll + '). Los ítems quedan en el mostrador.');
            return;
          }
          P.money -= totalAll;
          for (const it of arm.onCounter) grantArmoryItem(it);
          const n = arm.onCounter.length;
          arm.onCounter.length = 0;
          clearArmoryCounterVisuals(arm);
          _snd('buy');
          _say('✅ Compraste ' + n + (n === 1 ? ' ítem' : ' ítems') + ' por -$' + totalAll);
        }
      };
    }
  }

  /* 2. Cercanía a exhibidores de pared (armas izquierda / munición derecha) */
  let best = null;
  let bestD = 1.95;
  for (const d of arm.displays) {
    if (!d.available) continue;
    const dist = Math.hypot(P.x - d.x, P.z - d.z);
    if (dist < bestD) {
      bestD = dist;
      best = d;
    }
  }
  if (best) {
    return {
      type: 'armoryGrab',
      label: 'AGARRAR ' + best.name + ' ($' + best.price + ')',
      run: () => {
        if (best.kind === 'weapon' && P.guns[best.gunKey]) {
          _say('Ya tenés la ' + best.name + '.');
          return;
        }
        if (best.kind === 'weapon' && arm.cart.concat(arm.onCounter).some(x => x.gunKey === best.gunKey)) {
          _say('Ya estás llevando la ' + best.name + '.');
          return;
        }
        best.available = false;
        best.restockT = 60;
        if (best.modelSlot) best.modelSlot.visible = false;
        arm.cart.push({
          id: best.id,
          kind: best.kind,
          itemKey: best.itemKey,
          gunKey: best.gunKey,
          name: best.name,
          price: best.price,
          ammoAmt: best.ammoAmt || 30,
          counterScale: best.counterScale
        });
        _snd('pickup');
        const tot = arm.cart.reduce((s, it) => s + it.price, 0);
        _say('Llevás ' + arm.cart.length + (arm.cart.length === 1 ? ' ítem' : ' ítems') + ' ($' + tot + ') · apoyalo en el mostrador para pagar');
      }
    };
  }
  return null;
}

function updateArmory(dt) {
  const arm = worldRefs.armory;
  if (!arm || !arm.vendor) return;
  const { P, G } = GameState;
  const v = arm.vendor;

  /* Reposición gradual de exhibidores vacíos */
  for (const d of arm.displays) {
    if (!d.available && d.restockT > 0) {
      d.restockT -= dt;
      if (d.restockT <= 0) {
        const carried = arm.cart.some(x => x.id === d.id) || arm.onCounter.some(x => x.id === d.id);
        if (!carried) {
          d.available = true;
          d.restockT = 0;
          if (d.modelSlot) d.modelSlot.visible = true;
        } else {
          d.restockT = 15;
        }
      }
    }
  }

  /* Respawn del vendedor si fue abatido */
  if (v.dead) {
    v.respawnT -= dt;
    if (v.respawnT <= 0) {
      v.dead = false;
      v.hp = v.maxHp;
      v.hostile = false;
      v.leavingCounter = false;
      v.x = v.homeX;
      v.z = v.homeZ;
      v.yaw = Math.PI;
      if (v.gunGroup) v.gunGroup.visible = false;
      if (v.m) {
        v.m.visible = true;
        v.m.position.set(v.x, v.baseY, v.z);
        v.m.rotation.set(0, v.yaw, 0);
      }
      restockArmoryDisplays(arm);
      arm.onCounter.length = 0;
      clearArmoryCounterVisuals(arm);
    }
    return;
  }

  /* Detectar robo si el jugador sale de la armería llevando ítems sin pagar */
  if (G.inside < 0 && arm.cart.length > 0) {
    const b = arm.bounds;
    const outside = P.z < arm.exitZ || P.x < b.xMin - 0.35 || P.x > b.xMax + 0.35 || P.z > b.zMax + 0.5;
    if (outside) {
      triggerArmoryTheft(arm);
    }
  }

  /* Si el vendedor está hostil, sale del mostrador, persigue y dispara su escopeta */
  if (v.hostile) {
    if (P.hp <= 0 || G.inside >= 0) {
      v.hostile = false;
      v.leavingCounter = false;
      return;
    }
    const dxP = P.x - v.x;
    const dzP = P.z - v.z;
    const distP = Math.hypot(dxP, dzP);

    /* Si se alejó demasiado (> 65m), volver a su puesto */
    if (distP > 65) {
      v.hostile = false;
      v.leavingCounter = false;
      v.x = v.homeX;
      v.z = v.homeZ;
      v.yaw = Math.PI;
      if (v.gunGroup) v.gunGroup.visible = false;
      if (v.m) {
        v.m.position.set(v.x, v.baseY, v.z);
        v.m.rotation.set(0, v.yaw, 0);
      }
      return;
    }

    let tx = P.x;
    let tz = P.z;
    if (v.leavingCounter) {
      /* Rodear el mostrador por la derecha para salir hacia la puerta */
      if (v.x < arm.counter.exitX - 0.25 && v.z > arm.counter.z + 0.5) {
        tx = arm.counter.exitX;
        tz = v.homeZ;
      } else {
        v.leavingCounter = false;
      }
    }

    const mdx = tx - v.x;
    const mdz = tz - v.z;
    const mdist = Math.hypot(mdx, mdz);
    if (mdist > 0.25 && (v.leavingCounter || distP > 6.5)) {
      const spd = 4.6;
      const nx = v.x + (mdx / mdist) * Math.min(mdist, spd * dt);
      const nz = v.z + (mdz / mdist) * Math.min(mdist, spd * dt);
      v.x = nx;
      v.z = nz;
      v.baseY = Math.max(arm.by, onSlab(v.x, v.z));
      v.walkPhase += dt * 9;
    }

    v.yaw = Math.atan2(dxP, dzP);
    if (v.m) {
      v.m.position.set(v.x, v.baseY + (Math.sin(v.walkPhase) * 0.03), v.z);
      v.m.rotation.set(0, v.yaw, 0);
      if (v.m.userData && v.m.userData.armR) {
        v.m.userData.armR.rotation.x = -Math.PI * 0.45;
      }
    }

    v.shootCd -= dt;
    if (v.shootCd <= 0 && distP < 26 && !v.leavingCounter) {
      v.shootCd = 1.25;
      _snd('gunshot');
      const sy = v.baseY + 1.35;
      const py = (P.y || onSlab(P.x, P.z)) + 1.1;
      const dy = py - sy;
      const len = Math.hypot(dxP, dy, dzP) || 1;
      /* Perdigonada de escopeta */
      if (typeof fireNpcBullet === 'function') {
        for (let k = -1; k <= 1; k++) {
          const spAngle = k * 0.05;
          const bx = (dxP / len) * Math.cos(spAngle) - (dzP / len) * Math.sin(spAngle);
          const bz = (dxP / len) * Math.sin(spAngle) + (dzP / len) * Math.cos(spAngle);
          fireNpcBullet(v.x, sy, v.z, bx, dy / len, bz, 8, 52);
        }
      } else {
        const hitChance = Math.max(0.25, 1 - distP / 30);
        if (Math.random() < hitChance) dmg(12 + Math.floor(Math.random() * 7));
      }
      GameState.fx.shake = Math.min(1, (GameState.fx.shake || 0) + 0.14);
    }
  }
}

function handleBulletHitPlayer(dmgAmt, fx, fy, fz, zone) {
  const { P } = GameState;
  if (P.hp <= 0) return;
  dmg(dmgAmt);
  GameState.fx.shake = Math.min(1, (GameState.fx.shake || 0) + 0.22);
}

function handleVehicleExplosion(v, ex, ey, ez, radius = 11.5) {
  const { P, world, runtime } = GameState;

  /* Si el jugador estaba dentro del vehículo que explotó, expulsarlo en ragdoll */
  if (P.veh === v) {
    P.veh = null;
    if (runtime.pm) runtime.pm.visible = true;
    P.x = ex + 1.8;
    P.z = ez + 1.8;
    P.y = onSlab(P.x, P.z) + 0.5;
    ragdollPlayer(9, 6.2, 9, 'chest', 2.2);
    dmg(55);
  } else {
    const dp = Math.hypot(P.x - ex, P.z - ez);
    if (dp < radius) {
      const k = 1 - dp / radius;
      const ux = dp > 0.1 ? (P.x - ex) / dp : 1;
      const uz = dp > 0.1 ? (P.z - ez) / dp : 0;
      if (!P.veh && k > 0.25) {
        ragdollPlayer(ux * 15 * k, 4.5 + 4 * k, uz * 15 * k, 'chest', 1.8);
      }
      dmg(Math.round(48 * k));
    }
  }

  /* Onda expansiva a NPCs */
  for (let i = 0; i < world.npcs.length; i++) {
    const n = world.npcs[i];
    if (!n || n.arr > 0) continue;
    const dx = n.x - ex, dz = n.z - ez;
    const d = Math.hypot(dx, dz);
    if (d < radius) {
      const k = 1 - d / radius;
      const ux = d > 0.1 ? dx / d : 1, uz = d > 0.1 ? dz / d : 0;
      hurt(n, ux * (18 * k + 6), uz * (18 * k + 6), true, Math.round(120 * k), { vy: 4.5 + 4.5 * k, hitZone: 'chest', duration: 5.5 });
    }
  }

  /* Onda expansiva a policías */
  for (let i = 0; i < world.cops.length; i++) {
    const o = world.cops[i].of;
    if (!o) continue;
    const dx = o.x - ex, dz = o.z - ez;
    const d = Math.hypot(dx, dz);
    if (d < radius) {
      const k = 1 - d / radius;
      const ux = d > 0.1 ? dx / d : 1, uz = d > 0.1 ? dz / d : 0;
      hitOfficer(o, ux, uz, 18 * k + 6, { vy: 4.5 + 4 * k, hitZone: 'chest', duration: 5.5 });
    }
  }
  for (let i = 0; i < looseOfficers.length; i++) {
    const o = looseOfficers[i];
    if (!o) continue;
    const dx = o.x - ex, dz = o.z - ez;
    const d = Math.hypot(dx, dz);
    if (d < radius) {
      const k = 1 - d / radius;
      const ux = d > 0.1 ? dx / d : 1, uz = d > 0.1 ? dz / d : 0;
      hitOfficer(o, ux, uz, 18 * k + 6, { vy: 4.5 + 4 * k, hitZone: 'chest', duration: 5.5 });
    }
  }

  /* Onda expansiva a turros */
  for (let i = 0; i < world.TUR.length; i++) {
    const tr = world.TUR[i];
    for (let j = 0; j < tr.ps.length; j++) {
      const g = tr.ps[j];
      const dx = g.position.x - ex, dz = g.position.z - ez;
      const d = Math.hypot(dx, dz);
      if (d < radius) {
        const k = 1 - d / radius;
        const ux = d > 0.1 ? dx / d : 1, uz = d > 0.1 ? dz / d : 0;
        turHit(tr, g, ux * (18 * k + 6), uz * (18 * k + 6), { vy: 4.5 + 4 * k, hitZone: 'chest', duration: 5.0 });
      }
    }
  }

  /* Onda expansiva a cajas empujables */
  for (let i = 0; i < world.crates.length; i++) {
    const c = world.crates[i];
    const dx = c.x - ex, dz = c.z - ez;
    const d = Math.hypot(dx, dz);
    if (d < radius) {
      const k = 1 - d / radius;
      const ux = d > 0.1 ? dx / d : 1, uz = d > 0.1 ? dz / d : 0;
      c.vx = (c.vx || 0) + ux * (22 * k);
      c.vz = (c.vz || 0) + uz * (22 * k);
      c._placed = false;
    }
  }
}

export function shoot() {
  const { G, P, input, runtime } = GameState;
  const g = GUN[P.cur];
  if (!g || runtime.gcd > 0 || P.ragdollT > 0 || RagdollSystem.isActive(runtime.pm)) return false;

  const infiniteAmmo = G.inside === 10;
  if (!infiniteAmmo && P.ammo < 1) {
    if (_emptyGunCd <= 0) {
      _emptyGunCd = 0.45;
      GameState.hooks?.onEmptyGun?.();
      _say('Sin balas · comprá en la Armería');
    }
    return false;
  }

  /* Calcular el punto 3D exacto del crosshair y orientar cuerpo/cañón hacia ese objetivo */
  const aimState = updateCrosshairAim(Math.max(g.r + 35, 110));
  const aimPt = aimState.aimPoint;
  const dxAim = aimPt.x - P.x;
  const dzAim = aimPt.z - P.z;
  const horizDist = Math.hypot(dxAim, dzAim);
  const camFwdDot = dxAim * Math.sin(input.camYaw) + dzAim * Math.cos(input.camYaw);
  const aimYaw = input.fp ? input.camYaw : (horizDist > 1.2 && camFwdDot > 0.85 ? Math.atan2(dxAim, dzAim) : input.camYaw);
  P.a = aimYaw;

  /* Sincronizar rotación del personaje antes de leer la posición mundial exacta del cañón */
  const pm = runtime.pm;
  if (pm) {
    pm.rotation.y = P.a;
    pm.updateMatrixWorld(true);
  }

  runtime.gcd = g.cd;
  if (!infiniteAmmo) P.ammo--;

  const fx = Math.sin(aimYaw), fz = Math.cos(aimYaw);

  /* Leer punta exacta del cañón y lanzar proyectil(es) físicos 3D hacia el crosshair */
  getWeaponMuzzleWorldPos(_muzzlePos, fx, fz);
  const muzzleX = _muzzlePos.x;
  const muzzleY = _muzzlePos.y;
  const muzzleZ = _muzzlePos.z;

  firePlayerWeapon(P.cur, _muzzlePos);

  /* Disparar resorte de recoil visual realista por arma */
  _recoilWeapon = P.cur;
  if (pm) triggerWeaponRecoil(pm, P.cur, !!input.aiming);

  /* Fogonazo en la punta exacta del cañón */
  muzzleSprite.position.set(muzzleX, muzzleY, muzzleZ);
  const flashScale = P.cur === 'esc' ? 1.55 : P.cur === 'smg' ? 0.34 : P.cur === 'ak' ? 0.42 : 0.92;
  muzzleSprite.scale.set(flashScale, flashScale, 1);
  if (muzzleSprite.material) muzzleSprite.material.opacity = (P.cur === 'smg' || P.cur === 'ak') ? 0.45 : 1.0;
  muzzleSprite.visible = true;
  muzzleT = P.cur === 'esc' ? 0.065 : 0.04;
  if (P.cur === 'esc') {
    spawnSparks(muzzleX, muzzleY, muzzleZ, 8, 0xffcc44);
  }

  /* Audio diferenciado por arma */
  if (GameState.hooks?.onShoot) GameState.hooks.onShoot(P.cur);
  else _snd(P.cur === 'esc' ? 'boom' : P.cur === 'ak' ? 'ak' : P.cur === 'smg' ? 'smg' : 'shot');

  /* Disparar en vía pública sube nivel de búsqueda (las armas silenciadas alertan si hay testigos o impactos) */
  if (G.inside < 0) {
    if (P.cur !== 'smg' && P.cur !== 'ak') {
      reportCrime(1, 1, 'Disparos en vía pública');
    }
  }

  return true;
}

/* Evalúa intersección segmento->esfera para cajas empujables (devuelve s en [0,1] o -1) */
function segmentSphereHitS(p0, p1, cx, cy, cz, radSum) {
  const ux = p1.x - p0.x, uy = p1.y - p0.y, uz = p1.z - p0.z;
  const wx = cx - p0.x, wy = cy - p0.y, wz = cz - p0.z;
  const uLenSq = ux * ux + uy * uy + uz * uz;
  const s = uLenSq > 1e-8 ? cl((wx * ux + wy * uy + wz * uz) / uLenSq, 0, 1) : 0;
  const dx = cx - (p0.x + ux * s);
  const dy = cy - (p0.y + uy * s);
  const dz = cz - (p0.z + uz * s);
  return (dx * dx + dy * dy + dz * dz <= radSum * radSum) ? s : -1;
}

/* Barrido físico continuo 3D de la cápsula del puño (o del bate) contra todas las entidades cercanas.
   1 golpe = 1 impacto estricto en el primer hueso tocado a lo largo del recorrido del swing. */
function testMeleeSegmentAllTargets(p0, p1, strikeRad) {
  const { P, world, mansion } = GameState;
  const maxD2 = 15.5; // ~3.9m radio de descarte grueso

  const tryHumanoid = (kind, ref, trRef, mesh, tx, tz) => {
    if (!mesh || !mesh.rig) return;
    const dx = tx - P.x, dz = tz - P.z;
    if (dx * dx + dz * dz > maxD2) return;
    _meleeCandHit.hit = false;
    if (testCapsuleVsHumanoid(p0, p1, strikeRad, mesh, _meleeCandHit)) {
      if (_meleeCandHit.s < _meleeBestHit.s) {
        _meleeBestHit.kind = kind;
        _meleeBestHit.ref = ref;
        _meleeBestHit.trRef = trRef;
        _meleeBestHit.s = _meleeCandHit.s;
        _meleeBestHit.zone = _meleeCandHit.zone;
        _meleeBestHit.nodeA = _meleeCandHit.nodeA;
        _meleeBestHit.nodeB = _meleeCandHit.nodeB;
        _meleeBestHit.segT = _meleeCandHit.segT;
        _meleeBestHit.pointX = _meleeCandHit.pointX;
        _meleeBestHit.pointY = _meleeCandHit.pointY;
        _meleeBestHit.pointZ = _meleeCandHit.pointZ;
      }
    }
  };

  /* 1. Peatones, ladrones y El Reja (incluyendo cuerpos ya en ragdoll/en el aire) */
  const npcs = world.npcs;
  for (let i = 0; i < npcs.length; i++) {
    const n = npcs[i];
    if (n.arr > 0 || (n._mansionBoss && n.dead && mansion.hasDoorKey)) continue;
    tryHumanoid('npc', n, null, n.m, n.x, n.z);
  }

  /* 2. Policías a pie (de patrulleros y sueltos) */
  for (let i = 0; i < world.cops.length; i++) {
    const o = world.cops[i].of;
    if (o) tryHumanoid('officer', o, null, o.m, o.x, o.z);
  }
  for (let i = 0; i < looseOfficers.length; i++) {
    const o = looseOfficers[i];
    if (o) tryHumanoid('officer', o, null, o.m, o.x, o.z);
  }

  /* 3. Turros */
  const TUR = world.TUR;
  for (let i = 0; i < TUR.length; i++) {
    const tr = TUR[i];
    for (let j = 0; j < tr.ps.length; j++) {
      const g = tr.ps[j];
      tryHumanoid('turro', g, tr, g, g.position.x, g.position.z);
    }
  }

  /* 3b. Zombis en Otro Plano */
  if (GameState.G.inside === 10) {
    const zombies = GameState.runtime.zombiePlane && GameState.runtime.zombiePlane.zombies;
    if (zombies && zombies.length) {
      for (let i = 0; i < zombies.length; i++) {
        const z = zombies[i];
        if (!z || z.dead) continue;
        tryHumanoid('zombie', z, null, z.m, z.x, z.z);
      }
    }
  }

  /* 4. Cajas empujables 3D */
  const crates = world.crates;
  for (let i = 0; i < crates.length; i++) {
    const c = crates[i];
    const dx = c.x - P.x, dz = c.z - P.z;
    if (dx * dx + dz * dz > maxD2) continue;
    const cy = onSlab(c.x, c.z) + 0.42;
    const s = segmentSphereHitS(p0, p1, c.x, cy, c.z, strikeRad + 0.45);
    if (s >= 0 && s < _meleeBestHit.s) {
      _meleeBestHit.kind = 'crate';
      _meleeBestHit.ref = c;
      _meleeBestHit.trRef = null;
      _meleeBestHit.s = s;
      _meleeBestHit.pointX = p0.x + (p1.x - p0.x) * s;
      _meleeBestHit.pointY = p0.y + (p1.y - p0.y) * s;
      _meleeBestHit.pointZ = p0.z + (p1.z - p0.z) * s;
    }
  }

  /* 5. Puerta especial del vendedor de Palanca (solo con golpe de puño) */
  const pdDoor = world.palancaDoor;
  if (pdDoor && GameState.G.inside < 0 && P._meleeType !== 'bat') {
    const dx = pdDoor.x - P.x, dz = pdDoor.z - P.z;
    if (dx * dx + dz * dz <= maxD2) {
      const s = segmentSphereHitS(p0, p1, pdDoor.x, pdDoor.y, pdDoor.z, strikeRad + pdDoor.r);
      if (s >= 0 && s < _meleeBestHit.s) {
        _meleeBestHit.kind = 'palancaDoor';
        _meleeBestHit.ref = pdDoor;
        _meleeBestHit.trRef = null;
        _meleeBestHit.s = s;
        _meleeBestHit.pointX = p0.x + (p1.x - p0.x) * s;
        _meleeBestHit.pointY = p0.y + (p1.y - p0.y) * s;
        _meleeBestHit.pointZ = p0.z + (p1.z - p0.z) * s;
      }
    }
  }
}

function stepPlayerMeleeHitbox(pm, mode, side, u) {
  const { P, runtime } = GameState;
  if (!P._meleePending) return;

  const isBat = mode === 'bat';
  const isUppercut = mode === 'uppercut';
  const winStart = isBat ? 0.26 : isUppercut ? 0.22 : 0.18;
  const winEnd   = isBat ? 0.60 : isUppercut ? 0.60 : 0.50;
  if (u < winStart || u > winEnd) return;

  pm.updateMatrixWorld(true);
  const scale = pm.rig.baseScale || PERSON_SCALE;
  _meleeBestHit.kind = '';
  _meleeBestHit.ref = null;
  _meleeBestHit.trRef = null;
  _meleeBestHit.s = 1e9;

  let swX = 0, swY = 0, swZ = 0;

  if (isBat && runtime.batM) {
    /* Hitbox física a lo largo de la cápsula 3D del bate + barrido de la punta entre frames */
    _batHandle.set(0, 0.36, 0).applyMatrix4(runtime.batM.matrixWorld);
    _batTip.set(0, -0.50, 0).applyMatrix4(runtime.batM.matrixWorld);
    const rBat = 0.068;
    testMeleeSegmentAllTargets(_batHandle, _batTip, rBat);
    if (P._meleePrevValid) {
      swX = _batTip.x - _fistPrev.x;
      swY = _batTip.y - _fistPrev.y;
      swZ = _batTip.z - _fistPrev.z;
      testMeleeSegmentAllTargets(_fistPrev, _batTip, rBat);
    }
    _fistPrev.copy(_batTip);
    P._meleePrevValid = true;
  } else {
    /* Hitbox física estrictamente en el puño activo (nudillos de handL o handR) */
    const handBone = side === 0 ? pm.rig.bones.handL : pm.rig.bones.handR;
    _fistCur.set(0, -0.09, 0.015).applyMatrix4(handBone.matrixWorld);
    if (!P._meleePrevValid) {
      _fistPrev.set(0, 0.015, 0).applyMatrix4(handBone.matrixWorld);
      P._meleePrevValid = true;
    }
    swX = _fistCur.x - _fistPrev.x;
    swY = _fistCur.y - _fistPrev.y;
    swZ = _fistCur.z - _fistPrev.z;
    const rFist = 0.088 * scale;
    testMeleeSegmentAllTargets(_fistPrev, _fistCur, rFist);
    _fistPrev.copy(_fistCur);
  }

  if (!_meleeBestHit.kind) return;

  /* Impacto confirmado -> consumir este swing (1 golpe = 1 impacto) */
  P._meleePending = false;

  const fx = Math.sin(P.a), fz = Math.cos(P.a);
  const pitch = P._meleePitch || 0;

  if (_meleeBestHit.kind === 'palancaDoor') {
    _snd('forceDoor');
    GameState.fx.hitstop = Math.max(GameState.fx.hitstop || 0, 0.04);
    GameState.fx.shake = Math.min(1, (GameState.fx.shake || 0) + 0.08);
    spawnSparks(_meleeBestHit.pointX, _meleeBestHit.pointY, _meleeBestHit.pointZ, 5, 0xd8c4a0);
    summonPalancaDealer();
    return;
  }

  if (_meleeBestHit.kind === 'crate') {
    const c = _meleeBestHit.ref;
    const cForce = isBat ? 14 : isUppercut ? 12 : 10;
    c.vx = fx * cForce;
    c.vz = fz * cForce;
    _snd('punch');
    GameState.fx.hitstop = Math.max(GameState.fx.hitstop || 0, 0.04);
    GameState.fx.shake = Math.min(1, (GameState.fx.shake || 0) + 0.12);
    spawnSparks(_meleeBestHit.pointX, _meleeBestHit.pointY, _meleeBestHit.pointZ, 6, 0xffe082);
    return;
  }

  /* Calcular vector de impulso 3D combinando dirección de ataque y trayectoria real del puño/bate */
  const swHoriz = Math.hypot(swX, swZ);
  const sdx = swHoriz > 1e-4 ? swX / swHoriz : fx;
  const sdz = swHoriz > 1e-4 ? swZ / swHoriz : fz;
  const zone = _meleeBestHit.zone;

  let dirX, dirZ, horizForce, impVy, dmgAmt;
  if (isBat) {
    dirX = fx * 0.55 + sdx * 0.45;
    dirZ = fz * 0.55 + sdz * 0.45;
    horizForce = 16.0;
    impVy = cl(3.8 + Math.sin(pitch) * 3.0, 0.8, 6.8);
    dmgAmt = zone === 'head' ? 75 : 60;
  } else if (isUppercut) {
    dirX = fx * 0.82 + sdx * 0.18;
    dirZ = fz * 0.82 + sdz * 0.18;
    horizForce = 5.4;
    impVy = (zone === 'head' || zone === 'chest')
      ? (10.4 + Math.max(0, Math.sin(pitch)) * 1.6)
      : (zone === 'abdomen' || zone === 'pelvis' ? 9.6 : 9.0);
    dmgAmt = zone === 'head' ? 72 : 58;
  } else {
    dirX = fx * 0.76 + sdx * 0.24;
    dirZ = fz * 0.76 + sdz * 0.24;
    horizForce = zone === 'head' ? 10.4 : 9.6;
    impVy = cl(1.55 + Math.sin(pitch) * 3.4 + (swY > 0.02 ? 0.65 : 0), -1.2, 4.6);
    dmgAmt = zone === 'head' ? 45 : 35;
  }

  const dLen = Math.hypot(dirX, dirZ) || 1;
  const impVx = (dirX / dLen) * horizForce;
  const impVz = (dirZ / dLen) * horizForce;

  const hitOpts = {
    vy: impVy,
    vx: impVx,
    vz: impVz,
    hitZone: zone,
    nodeA: _meleeBestHit.nodeA,
    nodeB: _meleeBestHit.nodeB,
    segT: _meleeBestHit.segT,
    pointX: _meleeBestHit.pointX,
    pointY: _meleeBestHit.pointY,
    pointZ: _meleeBestHit.pointZ,
    isBat,
    isUppercut,
    silentPunchSnd: true
  };

  if (_meleeBestHit.kind === 'npc') {
    hurt(_meleeBestHit.ref, impVx, impVz, true, dmgAmt, hitOpts);
  } else if (_meleeBestHit.kind === 'officer') {
    hitOfficer(_meleeBestHit.ref, dirX / dLen, dirZ / dLen, horizForce, hitOpts);
  } else if (_meleeBestHit.kind === 'turro') {
    turHit(_meleeBestHit.trRef, _meleeBestHit.ref, impVx, impVz, hitOpts);
  } else if (_meleeBestHit.kind === 'zombie') {
    hurtZombie(_meleeBestHit.ref, impVx, impVz, dmgAmt, hitOpts);
  }

  /* Audio, hitstop, shake y chispas en el punto exacto 3D donde el puño/bate tocó el hueso */
  if (isBat) {
    if (GameState.hooks?.onBatHit) GameState.hooks.onBatHit();
    else _snd('punch');
    GameState.fx.hitstop = Math.max(GameState.fx.hitstop || 0, 0.060);
    GameState.fx.shake = Math.min(1, (GameState.fx.shake || 0) + 0.26);
    spawnSparks(_meleeBestHit.pointX, _meleeBestHit.pointY, _meleeBestHit.pointZ, 10, 0xffe066);
  } else if (isUppercut) {
    if (GameState.hooks?.onUppercutHit) GameState.hooks.onUppercutHit();
    else _snd('punch');
    GameState.fx.hitstop = Math.max(GameState.fx.hitstop || 0, 0.068);
    GameState.fx.shake = Math.min(1, (GameState.fx.shake || 0) + 0.28);
    spawnSparks(_meleeBestHit.pointX, _meleeBestHit.pointY, _meleeBestHit.pointZ, 12, 0xffca58);
  } else {
    _snd('punch');
    GameState.fx.hitstop = Math.max(GameState.fx.hitstop || 0, 0.045);
    GameState.fx.shake = Math.min(1, (GameState.fx.shake || 0) + 0.14);
    spawnSparks(_meleeBestHit.pointX, _meleeBestHit.pointY, _meleeBestHit.pointZ, 6, 0xffffff);
  }
}

/* Barrido físico 3D del puño de enemigos (Policías, Turros, El Reja) contra el esqueleto del jugador */
function stepEnemyFistHit(stateObj, mesh, u, side, force, vy, dur, dmgAmt, sayMsg) {
  const { G, P, SH, SEAT, runtime } = GameState;
  const pm = runtime.pm;
  if (!pm || !mesh || !mesh.rig || P.veh || G.busy || SH.open || SEAT.on) return false;

  /* Avance esquelético local en hips.z durante el golpe (sin mutar coordenadas de colisión del enemigo) */
  const lungeLocal = u < 0.38 ? 0.44 * es_(u / 0.38) : 0.44 * (1 - es_((u - 0.38) / 0.62));
  mesh.rig.bones.hips.position.z += lungeLocal;

  if (!stateObj._punchPending || u < 0.18 || u > 0.52) return false;

  mesh.updateMatrixWorld(true);
  const scale = mesh.rig.baseScale || PERSON_SCALE;
  const handBone = side === 0 ? mesh.rig.bones.handL : mesh.rig.bones.handR;
  _eFistCur.set(0, -0.09, 0.015).applyMatrix4(handBone.matrixWorld);
  if (!stateObj._punchPrevValid) {
    _eFistPrev.set(0, 0.015, 0).applyMatrix4(handBone.matrixWorld);
    stateObj._punchPrevValid = true;
  } else {
    _eFistPrev.set(stateObj._pfX, stateObj._pfY, stateObj._pfZ);
  }

  _enemyHitRes.hit = false;
  const hitPlayer = testCapsuleVsHumanoid(_eFistPrev, _eFistCur, 0.088 * scale, pm, _enemyHitRes);
  stateObj._pfX = _eFistCur.x;
  stateObj._pfY = _eFistCur.y;
  stateObj._pfZ = _eFistCur.z;

  if (!hitPlayer) return false;

  stateObj._punchPending = false;
  dmg(dmgAmt);

  const yaw = mesh.rotation.y || 0;
  const fx = Math.sin(yaw), fz = Math.cos(yaw);
  ragdollPlayer(fx * force, vy, fz * force, _enemyHitRes.zone, dur, false, _enemyHitRes);
  _snd('punch');
  GameState.fx.hitstop = Math.max(GameState.fx.hitstop || 0, 0.042);
  GameState.fx.shake = Math.min(1, (GameState.fx.shake || 0) + 0.16);
  spawnSparks(_enemyHitRes.pointX, _enemyHitRes.pointY, _enemyHitRes.pointZ, 6, 0xffd54a);
  if (sayMsg) _say(sayMsg);
  return true;
}

export function punch() {
  const { G, P, SH, input, runtime } = GameState;
  if (G.paused || G.busy || runtime.mOpen || P.veh || SH.open) return;
  if (P.ragdollT > 0 || RagdollSystem.isActive(runtime.pm)) return;
  if (P.hold === 'palanca') {
    if (!(P.inv.palanca > 0)) { P.hold = 'fist'; return; }
    if (G.inside === 10) {
      _say('Ya estás en el otro plano');
      return;
    }
    if (runtime.palancaSmokeT > 0) return;
    P.inv.palanca--;
    runtime.palancaSmokeT = 0.85;
    _snd('click');
    _say('🚬 Fumando Palanca...');
    return;
  }
  if (P.cur) { P.pc = 0; shoot(); return; }
  if (P.pc > 0) return;

  const isBat = P.hold === 'bate';
  const isUppercut = !isBat && P.hold === 'fist' && !!input.aiming;
  P._meleeType = isBat ? 'bat' : isUppercut ? 'uppercut' : 'punch';
  P._meleeBat = isBat;
  P.pd = isBat ? 0.44 : isUppercut ? 0.48 : 0.34;
  P.pc = P.pd;

  if (isBat) {
    P._meleeSide = 1;
  } else if (isUppercut) {
    /* Mano derecha dominante (-X, handL) para el uppercut */
    P._meleeSide = 0;
  } else if (P.hold === 'cel' || runtime.phO) {
    P._meleeSide = 0;
  } else {
    P.ps = -(P.ps || -1);
    P._meleeSide = P.ps > 0 ? 1 : 0;
  }

  P._meleeYaw = input.camYaw;
  P._meleePitch = cl(input.camPitch || 0, -0.65, 0.72);
  P._meleePending = true;
  P._meleePrevValid = false;
  GameState.hooks?.onSwing?.(isBat, isUppercut);
}

export function cycWeapon() {
  const { P, runtime } = GameState;
  const l = ['fist'];
  if (P.bat) l.push('bate');
  if (P.inv && P.inv.palanca > 0) l.push('palanca');
  for (const k in P.guns) if (P.guns[k]) l.push(k);
  if (l.length <= 1) {
    if (P.hold !== 'fist' || P.cur) {
      P.hold = 'fist';
      P.cur = null;
    }
    _say('🎒 Sin armas');
    return;
  }
  const idx = l.indexOf(P.hold);
  const n = l[(idx + 1) % l.length];
  P.hold = n;
  P.cur = GUN[n] ? n : null;
  runtime.eqT = 0.4;
  if (GameState.hooks?.onClick) GameState.hooks.onClick();
  else _snd('click');
  _say('🎒 ' + ({ fist: 'Puños', bate: 'Bate', palanca: '🚬 Palanca' }[n] || GUN[n].n));
}

/* ---------- Animaciones ---------- */
function idle(g, dt, noArm, lockArmL = false, lockArmR = false) {
  if (!g || !g.rig || RagdollSystem.isActive(g)) return;
  _idleParams.noArm = noArm;
  _idleParams.lockArmL = !!lockArmL;
  _idleParams.lockArmR = !!lockArmR;
  _idleParams.onPuff = GameState.O.perf ? null : puff;
  animateHumanoid(g, 'idle', _idleParams, dt);
}

function punchAnim(dt) {
  const { P, SEAT, input, runtime } = GameState;
  const pm = runtime.pm;
  if (!pm || P.cur || P.veh || SEAT.on || !(P.pc > 0) || RagdollSystem.isActive(pm)) {
    if (P.cur && P.pc > 0) P.pc = 0;
    P._meleePending = false;
    P._meleePrevValid = false;
    return;
  }
  const mode = P._meleeType || (P.hold === 'bate' ? 'bat' : 'punch');
  const D = P.pd || 0.34;
  const u = Math.min(1, Math.max(0, 1 - P.pc / D));
  const side = P._meleeSide != null ? P._meleeSide : 0;
  const isMoving = Math.hypot(P.vx || 0, P.vz || 0) > 0.6;

  /* Mantener apuntado vertical y horizontal fluido hacia la cámara durante la extensión del golpe */
  if (u < 0.55) {
    P._meleeYaw = input.camYaw;
    P._meleePitch = cl(input.camPitch || 0, -0.65, 0.72);
  }
  const pitch = P._meleePitch || 0;

  animateHumanoid(pm, mode, { u, side, isMoving, pitch }, dt);

  let ln;
  if (mode === 'bat') {
    ln = u < 0.52 ? 0.50 * es_(u / 0.52) : 0.50 * (1 - es_((u - 0.52) / 0.48));
  } else if (mode === 'uppercut') {
    ln = u < 0.50 ? 0.46 * es_(u / 0.50) : 0.46 * (1 - es_((u - 0.50) / 0.50));
  } else {
    ln = u < 0.38 ? 0.40 * es_(u / 0.38) : 0.40 * (1 - es_((u - 0.38) / 0.62));
  }
  pm.position.x += Math.sin(P.a) * ln;
  pm.position.z += Math.cos(P.a) * ln;

  /* Evaluar barrido físico 3D del puño o bate ya con la pose y avance mundial actualizados */
  stepPlayerMeleeHitbox(pm, mode, side, u);
}

/* ---------- AI Subsystems ---------- */
function endTh(n) {
  n.th = 0;
  resetShirtColor(n.m);
  n.z = cl(O + Math.round((n.z - O) / P_) * P_ + pick([-7.2, 7.2]), -185, 185);
  n.x = cl(n.x, -185, 185);
  n.ax = 0;
}

function thief(n, dt) {
  const { G, P, SH, world } = GameState;
  if (n.arr > 0) {
    n.arr -= dt;
    if (n.arr <= 0) {
      n.arr = 0; n.th = 0; n.loot = 0;
      resetShirtColor(n.m);
      n.x = rnd(-150, 150);
      n.z = O + (1 + ((Math.random() * 6) | 0)) * P_ + 7.2;
      n.ax = 0;
    }
    return;
  }
  n.m.rotation.x = 0;
  n.ph += dt * 10.5;
  let tx, tz;
  if (n.th === 1) {
    if (G.busy || G.inside >= 0) { if (G.inside >= 0) endTh(n); return; }
    tx = P.x - n.x; tz = P.z - n.z;
    const d = Math.hypot(tx, tz);
    if (P.veh || d > 70) { endTh(n); return; }
    if (d < 1.4 && !SH.open) {
      const s = Math.min(P.money, Math.ceil(rnd(20, 60)));
      P.money -= s;
      n.loot = s;
      n.th = 2;
      n.ft = 16;
      _say(s ? '¡Un ladrón te robó $' + s + '!' : '¡Un ladrón intentó robarte!');
      callCops(n);
    }
  } else {
    n.ft -= dt;
    let ox = P.x, oz = P.z;
    for (const c of world.cops) if (c.of && c.of.tgt === n) { ox = c.of.x; oz = c.of.z; }
    tx = n.x - ox; tz = n.z - oz;
    if (n.ft <= 0) { endTh(n); return; }
  }
  const l = Math.hypot(tx, tz) || 1;
  const sp_ = n.th === 1 ? 5.2 : 6.4;
  n.x += (tx / l) * sp_ * dt;
  n.z += (tz / l) * sp_ * dt;
  hit(n, 0.5);
  n.x = cl(n.x, -188, 188);
  n.z = cl(n.z, -188, 188);
  n.m.rotation.y = Math.atan2(tx, tz);
  animateHumanoid(n.m, 'run', { ph: n.ph, speed: sp_ }, dt);
  n.m.position.set(n.x, onSlab(n.x, n.z), n.z);
}

function offTick(o, dt) {
  const { G, P, SH } = GameState;
  const t = o.tgt, c = o.car;
  o.t += dt;

  /* Policía derribado (ragdoll) */
  if (o.dn > 0 || RagdollSystem.isActive(o.m)) {
    o.dn = Math.max(0, o.dn - dt);
    if (RagdollSystem.isActive(o.m)) {
      const pPos = RagdollSystem.getPelvisPos(o.m);
      o.x = cl(pPos.x, -188, 188);
      o.z = cl(pPos.z, -188, 188);
    }
    return;
  }

  /* Atropello por el jugador */
  if (P.veh && Math.abs(P.veh.v) > 4 && Math.hypot(o.x - P.veh.x, o.z - P.veh.z) < P.veh.r + 0.65) {
    const vSpd = Math.hypot(P.veh.vx || 0, P.veh.vz || 0);
    hitOfficer(o, Math.sin(P.veh.a), Math.cos(P.veh.a), Math.min(22, Math.max(5, vSpd)), { fromCar: true });
    GameState.fx.hitstop = Math.max(GameState.fx.hitstop || 0, 0.055);
    return;
  }

  /* Persecución a P (modo Wanted) */
  if (o.chasePlayer) {
    if (P.want <= 0 || G.inside >= 0 || Math.hypot(P.x - o.x, P.z - o.z) > 65) {
      releaseOfficer(o.m);
      if (c) c.of = null;
      o._remove = true;
      return;
    }
    const dx = P.x - o.x, dz = P.z - o.z;
    const l = Math.hypot(dx, dz) || 1;
    o.m.rotation.y = Math.atan2(dx, dz);
    o.m.rotation.x = 0;
    o.hitCd = Math.max(0, (o.hitCd || 0) - dt);
    o.shotCd = Math.max(0, (o.shotCd || 0) - dt);
    if (o.punchT > 0) o.punchT = Math.max(0, o.punchT - dt);

    const stopRange = P.want >= 2 ? 12 : 0.96;
    if (l > stopRange && !(o.punchT > 0)) {
      const spd = P.want >= 3 ? 6.9 : 6.1;
      o.x += (dx / l) * spd * dt;
      o.z += (dz / l) * spd * dt;
      hit(o, 0.5);
      o.x = cl(o.x, -188, 188);
      o.z = cl(o.z, -188, 188);
      o.ph = (o.ph || 0) + dt * 10.5;
      animateHumanoid(o.m, 'run', { ph: o.ph, speed: spd, lockArmR: P.want >= 2 }, dt);
      if (P.want >= 2) {
        o.m.rig.bones.upperArmR.rotation.x = -1.35;
        o.m.rig.bones.lowerArmR.rotation.x = -0.25;
      }
    } else if (o.punchT > 0) {
      animateHumanoid(o.m, 'punch', { u: 1 - o.punchT / 0.42, side: o.punchSide || 0 }, dt);
    } else {
      animateHumanoid(o.m, 'idle', { lockArmR: P.want >= 2 }, dt);
      if (P.want >= 2) {
        o.m.rig.bones.upperArmR.rotation.x = -1.38;
        o.m.rig.bones.lowerArmR.rotation.x = -0.25;
      }
    }

    o.m.position.set(o.x, onSlab(o.x, o.z), o.z);

    if (!G.busy && !SH.open) {
      if (P.want === 1) {
        /* 1★: persecución / arresto cuerpo a cuerpo con hitbox física real en el puño del policía */
        if (l < (P.veh ? P.veh.r + 1.2 : 1.75) && (!P.veh || Math.abs(P.veh.v) < 3.5)) {
          o.arrestT = (o.arrestT || 0) + dt;
          if (!P.veh && l < 1.38 && o.hitCd <= 0 && !(o.punchT > 0)) {
            o.hitCd = 1.0;
            o.punchT = 0.42;
            o.punchSide = o.punchSide ? 0 : 1;
            o._punchPending = true;
            o._punchPrevValid = false;
          }
          if (o.arrestT >= 1.6) {
            const fine = Math.min(P.money, 140);
            P.money -= fine;
            clearWanted(true);
            _say('🚔 ¡Arrestado! Pagaste $' + fine + ' de multa');
            return;
          }
        } else {
          o.arrestT = Math.max(0, (o.arrestT || 0) - dt * 0.5);
        }
        if (o.punchT > 0) {
          stepEnemyFistHit(o, o.m, 1 - o.punchT / 0.42, o.punchSide || 0, 7.8, 2.0, 1.15, 7, '🚔 ¡Alto ahí! La policía intenta arrestarte');
        }
      } else {
        /* 2–3★: tiroteo real con proyectiles balísticos 3D físicos (cobertura real detrás de autos/muros) */
        if (l < 36 && o.shotCd <= 0) {
          const los = rayWall(o.x, o.z, dx / l, dz / l, l, 1.2) >= l - 1.2;
          if (los) {
            o.shotCd = P.want >= 3 ? 0.95 : 1.45;
            o.m.rig.bones.upperArmR.rotation.x = -1.45;
            o.m.rig.bones.lowerArmR.rotation.x = -0.2;
            const copYaw = Math.atan2(dx, dz);
            const copOrigin = SCRATCH.v1.set(
              o.x + Math.sin(copYaw) * 0.65,
              onSlab(o.x, o.z) + 1.32 * PERSON_SCALE,
              o.z + Math.cos(copYaw) * 0.65
            );
            const tgtY = P.veh ? (P.y + 0.95) : (P.y + 1.22 * PERSON_SCALE);
            const tgtPos = SCRATCH.v2.set(P.x, tgtY, P.z);
            const spread = P.want >= 3 ? 0.032 : 0.048;
            fireEnemyBullet(copOrigin, tgtPos, o, 'cop_pist', spread);
            if (GameState.hooks?.onShoot) GameState.hooks.onShoot('pist');
            else _snd('shot');
          }
        }
      }
    }

    return;
  }

  /* Persecución a ladrón (comportamiento original preservado) */
  if (!t || t.arr > 0 || o.t > 14 || !t.th) {
    releaseOfficer(o.m);
    if (c) c.of = null;
    o._remove = true;
    return;
  }
  const dx = t.x - o.x, dz = t.z - o.z;
  const l = Math.hypot(dx, dz) || 1;
  if (l < 1.5) {
    t.arr = 22;
    RagdollSystem.stop(t.m);
    t.m.visible = false;
    const r = t.loot;
    if (r) { P.money += r; t.loot = 0; }
    _say('🚔 La policía arrestó al ladrón' + (r ? ' · recuperaste $' + r : ''));
    releaseOfficer(o.m);
    if (c) c.of = null;
    o._remove = true;
    return;
  }
  o.x += (dx / l) * 9 * dt;
  o.z += (dz / l) * 9 * dt;
  hit(o, 0.5);
  o.m.position.set(o.x, onSlab(o.x, o.z), o.z);
  o.m.rotation.y = Math.atan2(dx, dz);
  o.ph = (o.ph || 0) + dt * 12;
  animateHumanoid(o.m, 'run', { ph: o.ph, speed: 9 }, dt);
}

/* ---------- Conducción realista de patrullas (modelo bicicleta, deriva, suspensión, evasión y anti-atasco) ---------- */
function pickPatrolDest(fromX, fromZ) {
  for (let tries = 0; tries < 12; tries++) {
    const gx = 1 + ((Math.random() * 6) | 0);
    const gz = 1 + ((Math.random() * 6) | 0);
    const tx = O + gx * P_ + pick([-3.0, 3.0]);
    const tz = O + gz * P_ + pick([-3.0, 3.0]);
    if (tx > 94 && tz > 94) continue;
    if (Math.hypot(tx - fromX, tz - fromZ) > 42) return { x: tx, z: tz };
  }
  return { x: O + 3 * P_ + 3, z: O + 3 * P_ + 3 };
}

function stepPoliceVehiclePhysics(c, targetSteer, throttle, brake, maxV, accelRate, dt) {
  const simDt = Math.min(dt, 0.05);
  const { P, world } = GameState;
  const cr = c.r || 1.9;

  if (c.vx == null) { c.vx = Math.sin(c.a) * (c.v || 0); c.vz = Math.cos(c.a) * (c.v || 0); }
  if (c.steerAngle == null) c.steerAngle = 0;
  if (c.yawVel == null) c.yawVel = 0;
  if (c.roll == null) { c.roll = 0; c.rollVel = 0; c.pitch = 0; c.pitchVel = 0; }

  const fwdX = Math.sin(c.a), fwdZ = Math.cos(c.a);
  const rightX = Math.cos(c.a), rightZ = -Math.sin(c.a);
  let vLong = c.vx * fwdX + c.vz * fwdZ;
  let vLat = c.vx * rightX + c.vz * rightZ;
  const prevLong = vLong;
  const prevLat = vLat;
  const spd = Math.hypot(vLong, vLat);

  /* Dirección progresiva sensible a la velocidad */
  const speedSteerScale = 1 / (1 + spd * 0.028);
  const clampedSteer = cl(targetSteer, -0.58, 0.58) * speedSteerScale;
  const steerK = 1 - Math.exp(-6.2 * simDt);
  c.steerAngle += (clampedSteer - c.steerAngle) * steerK;

  /* Fuerzas longitudinales: motor, freno, resistencia aerodinámica y rodadura */
  let longForce = 0;
  const isBraking = brake > 0.05 || (throttle < -0.1 && vLong > 0.6) || (throttle > 0.1 && vLong < -0.6);
  if (brake > 0.05) {
    if (Math.abs(vLong) > 0.15) longForce -= Math.sign(vLong) * 32.0 * brake;
    else vLong = 0;
  } else if (isBraking) {
    longForce += Math.sign(throttle) * 30.0;
  } else if (Math.abs(throttle) > 0.05) {
    const maxRef = throttle > 0 ? Math.max(4, maxV) : 9.0;
    const speedRatio = cl(Math.abs(vLong) / maxRef, 0, 1);
    const torque = Math.max(0.22, 1.0 - 0.55 * speedRatio * speedRatio);
    longForce += throttle * (throttle > 0 ? accelRate : 12.0) * torque;
  }
  longForce += -0.0064 * vLong * Math.abs(vLong);
  if (Math.abs(vLong) > 0.05) longForce -= Math.sign(vLong) * 0.46;

  vLong += longForce * simDt;
  if (brake > 0.5 && Math.abs(vLong) < 0.25) vLong = 0;
  vLong = cl(vLong, -9.5, Math.max(6, maxV));
  const longAccel = (vLong - prevLong) / Math.max(simDt, 1e-4);

  /* Dinámica de giro Ackermann + auto-alineación */
  const dirSign = vLong >= -0.2 ? 1 : -1;
  const lowSpdBlend = cl(spd / 2.2, 0, 1);
  const ackermannYaw = (vLong / 2.68) * Math.tan(c.steerAngle);
  const slipAngle = spd > 1.2 ? Math.atan2(vLat, Math.abs(vLong) + 0.5) : 0;
  const alignTorque = -slipAngle * 1.9 * dirSign * lowSpdBlend;
  c.yawVel += ((ackermannYaw * lowSpdBlend - c.yawVel) * 5.6 + alignTorque) * simDt;
  c.yawVel = cl(c.yawVel, -3.1, 3.1);
  if (spd < 0.12) c.yawVel *= Math.exp(-12 * simDt);
  c.a += c.yawVel * simDt;

  /* Reproyectar velocidad + adherencia lateral con derrape realista */
  const nFwdX = Math.sin(c.a), nFwdZ = Math.cos(c.a);
  const nRightX = Math.cos(c.a), nRightZ = -Math.sin(c.a);
  const worldVx = vLong * fwdX + vLat * rightX;
  const worldVz = vLong * fwdZ + vLat * rightZ;
  let newLong = worldVx * nFwdX + worldVz * nFwdZ;
  let newLat = worldVx * nRightX + worldVz * nRightZ;

  const absLat = Math.abs(newLat);
  const saturation = 1 / (1 + Math.pow(absLat / 7.8, 1.55));
  const effGrip = 13.8 * (0.36 + 0.64 * saturation);
  const latDecel = Math.min(absLat, effGrip * Math.max(1.0, absLat * 0.35) * simDt);
  newLat -= Math.sign(newLat) * latDecel;
  if (absLat > 2.4) newLong *= Math.exp(-cl((absLat - 2.4) * 0.08, 0, 0.9) * simDt);

  c.vx = newLong * nFwdX + newLat * nRightX;
  c.vz = newLong * nFwdZ + newLat * nRightZ;
  c.v = newLong;

  /* Humo sutil de cubiertas si la patrulla derrapa fuerte en persecución */
  if (absLat > 3.6 && Math.hypot(c.vx, c.vz) > 9.5) {
    c.skidT = (c.skidT || 0) - simDt;
    if (c.skidT <= 0) {
      c.skidT = 0.06;
      const wy = onSlab(c.x, c.z) + 0.16;
      const rx = c.x - nFwdX * 1.35, rz = c.z - nFwdZ * 1.35;
      spawnSparks(rx + nRightX * 0.72, wy, rz + nRightZ * 0.72, 1, 0xc2c9cf);
      spawnSparks(rx - nRightX * 0.72, wy, rz - nRightZ * 0.72, 1, 0xc2c9cf);
    }
  }

  /* Suspensión con resorte-amortiguador (roll en curvas, pitch al acelerar/frenar) */
  const latAccel = (newLat - prevLat) / Math.max(simDt, 1e-4) + c.yawVel * newLong;
  const targetRoll = cl(latAccel * 0.0078, -0.14, 0.14);
  const targetPitch = cl(-longAccel * 0.0024, -0.075, 0.085);
  c.rollVel += ((targetRoll - c.roll) * 32 - c.rollVel * 8.2) * simDt;
  c.roll += c.rollVel * simDt;
  c.pitchVel += ((targetPitch - c.pitch) * 32 - c.pitchVel * 8.2) * simDt;
  c.pitch += c.pitchVel * simDt;

  /* Integración + colisión contra muros con rebote suave */
  const preX = c.x, preZ = c.z;
  c.x += c.vx * simDt;
  c.z += c.vz * simDt;
  const postX = c.x, postZ = c.z;
  let hitWall = false;
  if (hit(c, cr)) {
    hitWall = true;
    const pushX = c.x - postX, pushZ = c.z - postZ;
    const pushL = Math.hypot(pushX, pushZ);
    if (pushL > 1e-5) {
      const nx = pushX / pushL, nz = pushZ / pushL;
      const vn = c.vx * nx + c.vz * nz;
      if (vn < 0) {
        c.vx -= vn * nx * 1.12;
        c.vz -= vn * nz * 1.12;
        c.vx *= 0.72; c.vz *= 0.72;
        const cross = nFwdX * nz - nFwdZ * nx;
        c.yawVel += cross * cl(-vn * 0.12, -1.4, 1.4);
      }
    } else {
      c.x = preX; c.z = preZ;
      c.vx *= 0.25; c.vz *= 0.25;
    }
    c.v = c.vx * nFwdX + c.vz * nFwdZ;
  }

  /* Límites del mapa */
  const maxCopX = Math.max(186, (GameState.G.lim || 190) - 4); if (c.x < -186 || c.x > maxCopX) { c.x = cl(c.x, -186, maxCopX); c.vx *= -0.2; hitWall = true; }
  if (Math.abs(c.z) > 186) { c.z = cl(c.z, -186, 186); c.vz *= -0.2; hitWall = true; }

  /* Separación física contra vehículos estacionados (excluyendo P.veh que tiene su choque dedicado) */
  const vehs = world.vehs;
  for (let i = 0; i < vehs.length; i++) {
    const w = vehs[i];
    if (w === P.veh) continue;
    const dx = w.x - c.x, dz = w.z - c.z;
    const d = Math.hypot(dx, dz), minR = cr + w.r;
    if (d < minR && d > 0.01) {
      const nx = dx / d, nz = dz / d;
      const overlap = minR - d;
      c.x -= nx * overlap * 0.55;
      c.z -= nz * overlap * 0.55;
      w.x = cl(w.x + nx * overlap * 0.45, -190, 190);
      w.z = cl(w.z + nz * overlap * 0.45, -190, 190);
      hit(w, w.r);
      const relVn = (c.vx - (w.vx || 0)) * nx + (c.vz - (w.vz || 0)) * nz;
      if (relVn > 0) {
        w.vx = (w.vx || 0) + nx * relVn * 0.55;
        w.vz = (w.vz || 0) + nz * relVn * 0.55;
        c.vx -= nx * relVn * 0.65;
        c.vz -= nz * relVn * 0.65;
        c.v = c.vx * nFwdX + c.vz * nFwdZ;
      }
    }
  }

  /* Separación entre patrullas para que no se solapen */
  const cops = world.cops;
  for (let i = 0; i < cops.length; i++) {
    const o = cops[i];
    if (o === c) continue;
    const dx = c.x - o.x, dz = c.z - o.z;
    const d = Math.hypot(dx, dz), minR = cr + (o.r || 1.9);
    if (d < minR && d > 0.01) {
      const nx = dx / d, nz = dz / d;
      const push = (minR - d) * 0.5;
      c.x += nx * push; c.z += nz * push;
      o.x -= nx * push; o.z -= nz * push;
      c.vx *= 0.85; c.vz *= 0.85;
    }
  }
  return hitWall;
}

function computePoliceSteerAndThrottle(c, goalX, goalZ, desiredMaxV, isFinalStop, ignorePlayerVeh, dt) {
  const { P, world } = GameState;
  const fwdX = Math.sin(c.a), fwdZ = Math.cos(c.a);
  const rightX = Math.cos(c.a), rightZ = -Math.sin(c.a);

  /* 1. Maniobra de reversa anti-atasco */
  if ((c.revT || 0) > 0) {
    c.revT -= dt;
    _policeCtrl.steer = c.revSteer || 0.45;
    _policeCtrl.throttle = -0.78;
    _policeCtrl.brake = 0;
    return _policeCtrl;
  }

  const dx = goalX - c.x, dz = goalZ - c.z;
  const dist = Math.hypot(dx, dz);
  const goalAng = Math.atan2(dx, dz);
  const angErr = Math.atan2(Math.sin(goalAng - c.a), Math.cos(goalAng - c.a));

  /* Detectar atasco cuando intenta avanzar pero casi no se mueve */
  const spd = Math.hypot(c.vx || 0, c.vz || 0);
  if (desiredMaxV > 2.5 && dist > 3.5 && spd < 1.35) {
    c.stuckT = (c.stuckT || 0) + dt;
    if (c.stuckT > 0.85) {
      c.stuckT = 0;
      c.revT = 0.9;
      const rL = rayWall(c.x, c.z, Math.sin(c.a + 0.55), Math.cos(c.a + 0.55), 10, 1.0);
      const rR = rayWall(c.x, c.z, Math.sin(c.a - 0.55), Math.cos(c.a - 0.55), 10, 1.0);
      c.revSteer = rL < rR ? -0.52 : 0.52;
      c.routeT = 0;
      _policeCtrl.steer = c.revSteer;
      _policeCtrl.throttle = -0.78;
      _policeCtrl.brake = 0;
      return _policeCtrl;
    }
  } else {
    c.stuckT = Math.max(0, (c.stuckT || 0) - dt * 2.2);
  }

  /* Si el objetivo está justo detrás y cerca, hacer media vuelta con reversa */
  if (!isFinalStop && dist < 18 && Math.abs(angErr) > 2.25 && c.v < 3.5) {
    c.revT = 0.65;
    c.revSteer = angErr > 0 ? -0.52 : 0.52;
    _policeCtrl.steer = c.revSteer;
    _policeCtrl.throttle = -0.72;
    _policeCtrl.brake = 0;
    return _policeCtrl;
  }

  /* 2. Dirección base hacia el objetivo */
  let steer = cl(angErr * 1.5, -0.58, 0.58);
  let targetV = desiredMaxV;

  /* 3. Sensores de evasión de muros (3 rayos frontales) */
  const probeLen = cl(6.5 + Math.abs(c.v || 0) * 0.42, 7.0, 15.0);
  const dC = rayWall(c.x + fwdX * 1.4, c.z + fwdZ * 1.4, fwdX, fwdZ, probeLen, 1.1);
  const aL = c.a + 0.44, aR = c.a - 0.44;
  const dL = rayWall(c.x + fwdX * 1.1, c.z + fwdZ * 1.1, Math.sin(aL), Math.cos(aL), probeLen * 0.85, 1.1);
  const dR = rayWall(c.x + fwdX * 1.1, c.z + fwdZ * 1.1, Math.sin(aR), Math.cos(aR), probeLen * 0.85, 1.1);

  if (dL < probeLen * 0.78 || dR < probeLen * 0.78) {
    const avoidBias = ((dL - dR) / probeLen) * 0.95;
    steer = cl(steer + avoidBias, -0.58, 0.58);
  }
  if (dC < probeLen * 0.65) {
    steer = cl(steer + (dL >= dR ? 0.36 : -0.36), -0.58, 0.58);
    targetV = Math.min(targetV, Math.max(4.0, (dC / probeLen) * desiredMaxV));
  }

  /* 4. Evasión de vehículos estacionados y otras patrullas adelante */
  const avoidCheck = (ox, oz, orad) => {
    const rx = ox - c.x, rz = oz - c.z;
    const fwdDist = rx * fwdX + rz * fwdZ;
    if (fwdDist < 1.0 || fwdDist > 13.5) return;
    const latDist = rx * rightX + rz * rightZ;
    const safeLat = orad + 2.4;
    if (Math.abs(latDist) < safeLat) {
      const urgency = 1 - fwdDist / 13.5;
      const pushDir = latDist >= 0 ? 1 : -1; // rightX positivo -> girar izquierda (+steer)
      steer = cl(steer + pushDir * urgency * 0.68, -0.58, 0.58);
      if (fwdDist < 6.0 && Math.abs(latDist) < orad + 1.1) {
        targetV = Math.min(targetV, 5.0);
      }
    }
  };
  for (let i = 0; i < world.vehs.length; i++) {
    const w = world.vehs[i];
    if (ignorePlayerVeh && w === P.veh) continue;
    avoidCheck(w.x, w.z, w.r || 1.7);
  }
  for (let i = 0; i < world.cops.length; i++) {
    const o = world.cops[i];
    if (o !== c) avoidCheck(o.x, o.z, o.r || 1.9);
  }

  /* 5. Control de velocidad en curvas y frenado al destino */
  const turnFactor = cl(1 - Math.abs(angErr) * 0.52, 0.30, 1.0);
  targetV = Math.min(targetV, desiredMaxV * turnFactor);
  if (isFinalStop && dist < 16) {
    targetV = Math.min(targetV, Math.max(2.6, (dist / 16) * desiredMaxV));
  }

  let throttle = 0, brake = 0;
  if (c.v > targetV + 1.8) {
    brake = cl((c.v - targetV) / 9.0, 0.15, 1.0);
  } else if (c.v < targetV - 0.4) {
    throttle = cl((targetV - c.v) / 6.0 + 0.35, 0.25, 1.0);
  } else {
    throttle = 0.2;
  }
  _policeCtrl.steer = steer;
  _policeCtrl.throttle = throttle;
  _policeCtrl.brake = brake;
  return _policeCtrl;
}

function copTick(c, dt) {
  const { G, P } = GameState;
  const t = c.tgt;

  /* Validar transiciones de modo */
  if (c.mode === 1 && !(t && t.th === 2 && !(t.arr > 0))) { c.mode = 0; c.tgt = null; c.route = null; }
  if (c.mode === 2 && !c.of) { c.mode = 0; c.route = null; }
  if ((c.mode === 3 || c.mode === 4) && (P.want <= 0 || G.inside >= 0)) {
    c.mode = 0;
    c.tgt = null;
    c.route = null;
    if (c.of && c.of.chasePlayer) { releaseOfficer(c.of.m); c.of = null; }
  }
  if (c.mode === 4 && !c.of) { c.mode = P.want > 0 ? 3 : 0; c.route = null; }

  c.cd = Math.max(0, (c.cd || 0) - dt);
  c.routeT = Math.max(0, (c.routeT || 0) - dt);

  let steer = 0, throttle = 0, brake = 0;
  let maxV = 12.0, accelRate = 15.5;

  if (c.mode === 2 || c.mode === 4) {
    /* Oficial desplegado: frenar suavemente y quedarse estacionado */
    brake = 1.0;
    maxV = 12.0;
  } else if ((c.mode === 1 || c.mode === 3) && t) {
    /* Persecución activa (ladrón o jugador buscado) */
    const isPlayerChase = c.mode === 3;
    maxV = isPlayerChase ? (P.want >= 3 ? 31 : P.want === 2 ? 26 : 21) : 19;
    accelRate = isPlayerChase ? (P.want >= 3 ? 23 : 19.5) : 18.0;

    const dxT = t.x - c.x, dzT = t.z - c.z;
    const distT = Math.hypot(dxT, dzT);
    const hasLOS = distT < 42 && rayWall(c.x, c.z, dxT / (distT || 1), dzT / (distT || 1), distT, 1.5) >= distT - 1.5;

    let goalX = t.x, goalZ = t.z;
    if (hasLOS) {
      /* Intercepción directa anticipando la velocidad del objetivo */
      const tvx = isPlayerChase && P.veh ? (P.veh.vx || 0) : (t.vx || 0);
      const tvz = isPlayerChase && P.veh ? (P.veh.vz || 0) : (t.vz || 0);
      const leadT = cl(distT / 26, 0, 0.85);
      goalX = cl(t.x + tvx * leadT, -182, 182);
      goalZ = cl(t.z + tvz * leadT, -182, 182);
    } else {
      /* Navegación por calles usando buildStreetRoute con refresco periódico */
      if (!c.route || !c.route.length || c.routeT <= 0) {
        c.route = buildStreetRoute(c.x, c.z, t.x, t.z);
        c.routeIdx = 0;
        c.routeT = 0.7;
      }
      while (c.routeIdx < c.route.length - 1) {
        const wp = c.route[c.routeIdx];
        if (Math.hypot(wp.x - c.x, wp.z - c.z) < 7.5) c.routeIdx++;
        else break;
      }
      const wp = c.route[c.routeIdx] || { x: t.x, z: t.z };
      goalX = wp.x; goalZ = wp.z;
    }

    const ctrl = computePoliceSteerAndThrottle(c, goalX, goalZ, maxV, false, isPlayerChase, dt);
    steer = ctrl.steer; throttle = ctrl.throttle; brake = ctrl.brake;
  } else {
    /* Modo 0: Patrullaje natural por las calles de Casabó */
    maxV = 11.5;
    accelRate = 14.0;
    if (!c.route || !c.route.length || c.routeIdx >= c.route.length) {
      const dest = pickPatrolDest(c.x, c.z);
      c.route = buildStreetRoute(c.x, c.z, dest.x, dest.z);
      c.routeIdx = 0;
    }
    const wp = c.route[c.routeIdx];
    const dWp = Math.hypot(wp.x - c.x, wp.z - c.z);
    if (dWp < 6.5) {
      c.routeIdx++;
      if (c.routeIdx >= c.route.length) {
        const dest = pickPatrolDest(c.x, c.z);
        c.route = buildStreetRoute(c.x, c.z, dest.x, dest.z);
        c.routeIdx = 0;
      }
    }
    const curWp = c.route[c.routeIdx] || wp;
    const ctrl = computePoliceSteerAndThrottle(c, curWp.x, curWp.z, maxV, false, false, dt);
    steer = ctrl.steer; throttle = ctrl.throttle; brake = ctrl.brake;
  }

  stepPoliceVehiclePhysics(c, steer, throttle, brake, maxV, accelRate, dt);

  /* Desplegar oficial a pie contra ladrón o contra jugador buscado */
  if (c.mode === 1 && t && Math.hypot(t.x - c.x, t.z - c.z) < 24 && Math.abs(c.v) < 10) {
    c.mode = 2;
    const sx = cl(c.x + Math.cos(c.a) * 2.4, -186, 186);
    const sz = cl(c.z - Math.sin(c.a) * 2.4, -186, 186);
    c.of = { m: acquireOfficer(), x: sx, z: sz, tgt: t, car: c, t: 0, dn: 0, vx: 0, vz: 0 };
  } else if (c.mode === 3 && P.want > 0 && G.inside < 0) {
    const dp = Math.hypot(P.x - c.x, P.z - c.z);
    const playerFast = P.veh && Math.hypot(P.veh.vx || 0, P.veh.vz || 0) > 10;
    const deployDist = playerFast ? 14 : (P.veh ? 20 : 25);
    if (dp < deployDist && !c.of && (!playerFast || Math.abs(c.v) < 8)) {
      c.mode = 4;
      const sx = cl(c.x + Math.cos(c.a) * 2.4, -186, 186);
      const sz = cl(c.z - Math.sin(c.a) * 2.4, -186, 186);
      c.of = { m: acquireOfficer(), x: sx, z: sz, tgt: P, car: c, t: 0, dn: 0, vx: 0, vz: 0, chasePlayer: true, hitCd: 0.4, shotCd: 0.8, arrestT: 0 };
    }
  } else if (c.mode === 4 && c.of && Math.hypot(P.x - c.x, P.z - c.z) > 46) {
    /* Si el jugador escapa lejos, la patrulla vuelve a perseguir */
    releaseOfficer(c.of.m);
    c.of = null;
    c.mode = 3;
    c.route = null;
  }

  /* Colisión real entre patrulla y jugador / vehículo del jugador */
  if (G.inside < 0) {
    const cr = c.r || 1.9;
    if (P.veh) {
      const v = P.veh;
      const dx = v.x - c.x, dz = v.z - c.z;
      const d = Math.hypot(dx, dz), minR = cr + v.r;
      if (d < minR && d > 0.01) {
        const nx = dx / d, nz = dz / d;
        const overlap = minR - d;
        v.x = cl(v.x + nx * overlap * 0.55, -190, 190);
        v.z = cl(v.z + nz * overlap * 0.55, -190, 190);
        c.x = cl(c.x - nx * overlap * 0.45, -186, 186);
        c.z = cl(c.z - nz * overlap * 0.45, -186, 186);
        hit(v, v.r);
        hit(c, cr);
        P.x = v.x; P.z = v.z;
        const relVn = ((v.vx || 0) - (c.vx || 0)) * nx + ((v.vz || 0) - (c.vz || 0)) * nz;
        if (relVn < 0) {
          const imp = -relVn;
          v.vx = (v.vx || 0) + nx * imp * 0.72;
          v.vz = (v.vz || 0) + nz * imp * 0.72;
          v.vx *= 0.86; v.vz *= 0.86;
          v.v = v.vx * Math.sin(v.a) + v.vz * Math.cos(v.a);
          c.vx = (c.vx || 0) - nx * imp * 0.65;
          c.vz = (c.vz || 0) - nz * imp * 0.65;
          c.v = c.vx * Math.sin(c.a) + c.vz * Math.cos(c.a);
          if (imp > 4) {
            GameState.hooks?.onCrash?.(imp);
            GameState.fx.shake = Math.min(1, (GameState.fx.shake || 0) + cl(imp / 24, 0.14, 0.65));
            spawnSparks((v.x + c.x) * 0.5, onSlab(c.x, c.z) + 0.7, (v.z + c.z) * 0.5, 10, 0xffcc44);
            if (imp > 9) reportCrime(2, 2, 'Choque a patrulla');
          }
        }
      }
    } else {
      const dx = P.x - c.x, dz = P.z - c.z;
      const d = Math.hypot(dx, dz), minR = cr + 0.55;
      if (d < minR && d > 0.01) {
        const nx = dx / d, nz = dz / d;
        P.x = cl(c.x + nx * minR, -190, 190);
        P.z = cl(c.z + nz * minR, -190, 190);
        const impSpd = Math.hypot(c.vx || 0, c.vz || 0);
        if (impSpd > 4.2 && !(c._hitPlayerCd > 0)) {
          c._hitPlayerCd = 0.9;
          dmg(cl(impSpd * 0.9, 8, 22));
          ragdollPlayer((c.vx || 0) * 0.95 + nx * 3, cl(impSpd * 0.34, 3.0, 8.8), (c.vz || 0) * 0.95 + nz * 3, 'pelvis', 2.0);
          GameState.hooks?.onCrash?.(impSpd);
        }
      }
    }
    if (c._hitPlayerCd > 0) c._hitPlayerCd -= dt;
  }

  const cy = onSlab(c.x, c.z);
  c._vy = cy;
  c.m.position.set(c.x, cy, c.z);
  c.m.rotation.set(c.pitch || 0, c.a, c.roll || 0);
  const perf = !!GameState.O.perf;
  const distP = Math.hypot(c.x - P.x, c.z - P.z);
  const maxCopD = perf ? 105 : 165;
  const cVis = distP < maxCopD && (distP < 25 || FrustumCull.intersects(c.x, cy + 1.1, c.z, 3.6));
  if (c.m.visible !== cVis) c.m.visible = cVis;
  updateVehicleDetailHook(c, distP, false);
  const wantSh = R.shadowMap.enabled && distP < (GameState.G.q <= 1 ? 26 : 36);
  if (c._sh !== wantSh || c._shRev !== c.m._detailRev) {
    c._sh = wantSh;
    c._shRev = c.m._detailRev;
    setVehicleShadowFlag(c, wantSh);
  }

  updateVehicleWheels(c, dt, distP < 42, false);

  if (c.mode > 0) {
    c.fl += dt;
    const f = ((c.fl * 6) | 0) % 2;
    c.m.l1.color.setHex(f ? 0xff1111 : 0x330000);
    c.m.l2.color.setHex(f ? 0x000033 : 0x2255ff);
  } else {
    c.m.l1.color.setHex(0x330000);
    c.m.l2.color.setHex(0x000033);
  }
  if (c.of) offTick(c.of, dt);
}

/* ---------- Robo de autos policiales (patrullas activas) ---------- */
export function patrolNear(maxDist = 4.8) {
  const { G, P, world } = GameState;
  if (G.inside >= 0 || P.veh) return null;
  let best = null, bestD = maxDist, bestSource = null;

  for (let i = 0; i < world.cops.length; i++) {
    const c = world.cops[i];
    if (Math.hypot(c.vx || 0, c.vz || 0) > 12.5) continue;
    const d = Math.hypot(c.x - P.x, c.z - P.z);
    if (d < bestD) { bestD = d; best = c; bestSource = 'cops'; }
  }
  return best ? { cop: best, source: bestSource, dist: bestD } : null;
}

export function stealPoliceCar(target) {
  if (!target || !target.cop) return null;
  const { P, world } = GameState;
  const c = target.cop;
  const source = target.source;

  if (source === 'cops') {
    const idx = world.cops.indexOf(c);
    if (idx < 0) return null;
    world.cops.splice(idx, 1);

    /* Si ya había un oficial afuera, pasa a looseOfficers para no desaparecer */
    if (c.of) {
      c.of.car = null;
      c.of.tgt = P;
      c.of.chasePlayer = true;
      c.of.hitCd = 0.5;
      c.of.shotCd = 0.9;
      looseOfficers.push(c.of);
      c.of = null;
    } else {
      /* Sacar al policía conductor del patrullero hacia la calle */
      const sideX = Math.cos(c.a), sideZ = -Math.sin(c.a);
      const ex = cl(c.x - sideX * 2.3, -186, 186);
      const ez = cl(c.z - sideZ * 2.3, -186, 186);
      const om = acquireOfficer();
      om.position.set(ex, onSlab(ex, ez), ez);
      om.rotation.y = Math.atan2(P.x - ex, P.z - ez);
      const ejected = {
        m: om, x: ex, z: ez, tgt: P, car: null, t: 0, dn: 1.4, vx: 0, vz: 0,
        chasePlayer: true, hitCd: 0.7, shotCd: 1.1, arrestT: 0
      };
      hitOfficer(ejected, -sideX, -sideZ, 4.5);
      looseOfficers.push(ejected);
    }
  }

  /* Convertir el móvil policial en un vehículo manejable dentro de world.vehs */
  const veh = {
    m: c.m,
    x: c.x,
    z: c.z,
    a: c.a,
    v: c.v || 0,
    vx: c.vx || 0,
    vz: c.vz || 0,
    roll: c.roll || 0,
    rollVel: 0,
    pitch: c.pitch || 0,
    pitchVel: 0,
    yawVel: 0,
    steerAngle: 0,
    type: 'patrol',
    r: 1.9,
    stolenPatrol: true,
    sirenOn: true,
    fl: c.fl || 0
  };
  world.vehs.push(veh);
  if (GameState.hooks?.enterVehicle) {
    GameState.hooks.enterVehicle(veh);
  } else {
    P.veh = veh;
    GameState.hooks?.onDoor?.();
  }
  _say('🚔 ¡Robaste una patrulla! Tocá H / 🚨 para prender o apagar la sirena');
  reportCrime(2, 3, 'Robo de patrulla');
  return veh;
}

function crime(dt) {
  const { G, P, SH, input, runtime, world } = GameState;
  P.fx = Math.max(0, P.fx - dt);
  if (G.inside >= 0) { runtime.cT = 99; runtime.tT = 99; }
  runtime.tT -= dt;
  runtime.cT -= dt;

  if (runtime.tT <= 0) {
    runtime.tT = rnd(150, 300);
    if (!P.veh && !SH.open && !G.busy && G.inside < 0) {
      const cands = [];
      for (const n of world.npcs) {
        if (!n.th && !n.dn && !(n.arr > 0) && !n._mansionBoss) {
          const d = Math.hypot(n.x - P.x, n.z - P.z);
          if (d > 14 && d < 50) cands.push(n);
        }
      }
      if (cands.length) {
        const n = pick(cands);
        n.th = 1;
        setShirtColor(n.m, 0x111111);
      }
    }
  }

  if (runtime.cT <= 0) {
    runtime.cT = rnd(25, 45);
    if (world.cops.length < 2) {
      const a = rnd(0, 6.28), d = rnd(70, 110);
      spawnCop(P.x + Math.cos(a) * d, P.z + Math.sin(a) * d);
    }
  }

  /* Cooldown de Wanted fuera de línea de visión (20–30s) y refuerzos (ítem 3.1) */
  if (P.want > 0) {
    let seen = false;
    if (G.inside < 0) {
      dispatchPoliceForPlayer();
      for (let i = 0; i < world.cops.length; i++) {
        const c = world.cops[i];
        const dc = Math.hypot(c.x - P.x, c.z - P.z);
        if (dc < 44) {
          const los = rayWall(c.x, c.z, (P.x - c.x) / (dc || 1), (P.z - c.z) / (dc || 1), dc, 1.5) >= dc - 1.5;
          if (los) { seen = true; break; }
        }
        if (c.of && !(c.of.dn > 0)) {
          const do_ = Math.hypot(c.of.x - P.x, c.of.z - P.z);
          if (do_ < 36) {
            const losO = rayWall(c.of.x, c.of.z, (P.x - c.of.x) / (do_ || 1), (P.z - c.of.z) / (do_ || 1), do_, 1.5) >= do_ - 1.5;
            if (losO) { seen = true; break; }
          }
        }
      }
      if (!seen) {
        for (let i = 0; i < looseOfficers.length; i++) {
          const o = looseOfficers[i];
          if (o.dn > 0) continue;
          const do_ = Math.hypot(o.x - P.x, o.z - P.z);
          if (do_ < 36) {
            const losO = rayWall(o.x, o.z, (P.x - o.x) / (do_ || 1), (P.z - o.z) / (do_ || 1), do_, 1.5) >= do_ - 1.5;
            if (losO) { seen = true; break; }
          }
        }
      }
    }
    if (seen) {
      const targetCd = P.want === 1 ? 20 : P.want === 2 ? 25 : 30;
      P.wantTimer = Math.max(P.wantTimer || 0, targetCd);
    } else {
      P.wantTimer = (P.wantTimer || 22) - dt;
      if (P.wantTimer <= 0) {
        clearWanted(false);
      }
    }
  } else {
    P.wantTimer = 0;
  }

  const cops = world.cops;
  let nearestSiren = null;
  let nearestSirenDist = 90;

  for (let i = cops.length - 1; i >= 0; i--) {
    const c = cops[i];
    copTick(c, dt);
    if (c.mode > 0) {
      const d = Math.hypot(c.x - P.x, c.z - P.z);
      if (d < nearestSirenDist) { nearestSirenDist = d; nearestSiren = c; }
    }
    c.life -= dt;
    if (c.life < 0 && c.mode === 0 && Math.hypot(c.x - P.x, c.z - P.z) > 110) {
      if (c.of) { releaseOfficer(c.of.m); c.of = null; }
      releasePatrol(c.m);
      cops.splice(i, 1);
    }
  }

  for (let i = looseOfficers.length - 1; i >= 0; i--) {
    const o = looseOfficers[i];
    offTick(o, dt);
    if (o._remove) looseOfficers.splice(i, 1);
  }

  /* Balizas, sirena y reciclaje de patrullas robadas en world.vehs */
  let stolenCount = 0;
  for (let i = world.vehs.length - 1; i >= 0; i--) {
    const w = world.vehs[i];
    if (w.type !== 'patrol') continue;
    stolenCount++;
    if (w.sirenOn) {
      w.fl = (w.fl || 0) + dt;
      const f = ((w.fl * 6) | 0) % 2;
      if (w.m.l1) w.m.l1.color.setHex(f ? 0xff1111 : 0x330000);
      if (w.m.l2) w.m.l2.color.setHex(f ? 0x000033 : 0x2255ff);
      const d = Math.hypot(w.x - P.x, w.z - P.z);
      if (d < nearestSirenDist) { nearestSirenDist = d; nearestSiren = w; }
    } else {
      if (w.m.l1) w.m.l1.color.setHex(0x330000);
      if (w.m.l2) w.m.l2.color.setHex(0x000033);
    }
    if (w.stolenPatrol && w !== P.veh && stolenCount > 4 && Math.hypot(w.x - P.x, w.z - P.z) > 120) {
      releasePatrol(w.m);
      world.vehs.splice(i, 1);
      stolenCount--;
    }
  }

  /* Sirena policial espacial (dist, pan, active) */
  if (nearestSiren && G.inside < 0 && nearestSirenDist < 85) {
    const rx = -Math.cos(input.camYaw);
    const rz = Math.sin(input.camYaw);
    const pan = cl(((nearestSiren.x - P.x) * rx + (nearestSiren.z - P.z) * rz) / Math.max(nearestSirenDist, 1), -1, 1);
    GameState.hooks?.onSiren?.(nearestSirenDist, pan, true);
    _sirenWasActive = true;
  } else if (_sirenWasActive) {
    GameState.hooks?.onSiren?.(999, 0, false);
    _sirenWasActive = false;
  }
}

function clampGridIdx(v) {
  return cl(Math.round((v - O) / P_), 1, 6);
}

/* Ruta ortogonal por el centro de las calles de Casabó (evita cruzar manzanas/casas) */
function buildStreetRoute(sx, sz, tx, tz, forcedDestAxis = null) {
  const kx0 = clampGridIdx(sx), kz0 = clampGridIdx(sz);
  const stX0 = O + kx0 * P_, stZ0 = O + kz0 * P_;
  const startAxis = Math.abs(sx - stX0) <= Math.abs(sz - stZ0) ? 'x' : 'z';

  const kx1 = clampGridIdx(tx), kz1 = clampGridIdx(tz);
  const stX1 = O + kx1 * P_, stZ1 = O + kz1 * P_;
  const destAxis = forcedDestAxis || (Math.abs(tx - stX1) <= Math.abs(tz - stZ1) ? 'x' : 'z');

  const safeLane = (line, off, other) => {
    const cand = line + (other > 92 && line > 92 ? -Math.abs(off) : off);
    return cl(cand, -172, 172);
  };

  const sLineX = safeLane(stX0, sx >= stX0 ? 3.0 : -3.0, sz);
  const sLineZ = safeLane(stZ0, sz >= stZ0 ? 3.0 : -3.0, sx);
  const dLineX = destAxis === 'x' ? safeLane(stX1, cl(tx - stX1, -3.5, 3.5), tz) : stX1;
  const dLineZ = destAxis === 'z' ? safeLane(stZ1, cl(tz - stZ1, -3.5, 3.5), tx) : stZ1;

  const pts = [];
  const pushPt = (x, z) => {
    const prev = pts.length ? pts[pts.length - 1] : { x: sx, z: sz };
    if (Math.hypot(x - prev.x, z - prev.z) > 1.6) pts.push({ x, z });
  };

  const sameStreet = Math.hypot(tx - sx, tz - sz) < 16 &&
    ((startAxis === 'x' && destAxis === 'x' && kx0 === kx1) ||
     (startAxis === 'z' && destAxis === 'z' && kz0 === kz1));

  if (!sameStreet) {
    if (startAxis === 'x') {
      if (Math.abs(sx - sLineX) > 2.2) pushPt(sLineX, sz);
      if (destAxis === 'z') {
        pushPt(sLineX, dLineZ);
      } else if (Math.abs(sLineX - dLineX) > 8) {
        const midZ = O + clampGridIdx((sz + tz) * 0.5) * P_ + 3.0;
        pushPt(sLineX, midZ);
        pushPt(dLineX, midZ);
      }
    } else {
      if (Math.abs(sz - sLineZ) > 2.2) pushPt(sx, sLineZ);
      if (destAxis === 'x') {
        pushPt(dLineX, sLineZ);
      } else if (Math.abs(sLineZ - dLineZ) > 8) {
        const midX = O + clampGridIdx((sx + tx) * 0.5) * P_ + 3.0;
        pushPt(midX, sLineZ);
        pushPt(midX, dLineZ);
      }
    }
  }
  pushPt(tx, tz);
  if (!pts.length) pts.push({ x: tx, z: tz });
  return pts;
}

function turTick(tr, dt) {
  const { G, P, SH } = GameState;
  const v = P.veh;
  const perf = !!GameState.O.perf;
  const maxTurD = perf ? 65 : 105;
  if (tr.ang > 0) tr.ang -= dt;
  for (let i = 0; i < tr.ps.length; i++) {
    const g = tr.ps[i];
    if (g.hx === undefined) { g.hx = g.position.x; g.hz = g.position.z; g.cd = 0; g.wp = rnd(0, 6); g.dn = 0; }
    if (v && Math.abs(v.v) > 4 && !(g.dn > 0) && Math.hypot(g.position.x - v.x, g.position.z - v.z) < v.r + 0.6) {
      turHit(tr, g, Math.sin(v.a) * v.v * 0.9, Math.cos(v.a) * v.v * 0.9, { fromCar: true });
      GameState.fx.hitstop = Math.max(GameState.fx.hitstop || 0, 0.055);
      GameState.fx.shake = Math.min(1, (GameState.fx.shake || 0) + 0.25);
      spawnSparks(g.position.x, onSlab(g.position.x, g.position.z) + 0.9 * PERSON_SCALE, g.position.z, 16, NPC_CRASH_SPARK_COL);
    }
    const px = P.x - g.position.x, pz = P.z - g.position.z;
    const dSq = px * px + pz * pz;
    const tVis = dSq < maxTurD * maxTurD && (dSq < 400 || FrustumCull.intersects(g.position.x, g.position.y + 1.0, g.position.z, 1.4));
    if (g.visible !== tVis) g.visible = tVis;
    if (g.dn > 0 || RagdollSystem.isActive(g)) {
      g.dn = Math.max(0, g.dn - dt);
      continue;
    }
    const gy = onSlab(g.position.x, g.position.z);
    g.rotation.x = 0;
    g.position.y = gy;
    if (g.punchT > 0) g.punchT = Math.max(0, g.punchT - dt);
    const pd = Math.sqrt(dSq) || 1;
    const step = tVis ? animStep(i, dSq, perf) : 0;
    if (tr.ang > 0 && pd < 70 && !SH.open && !G.busy && G.inside < 0) {
      g.rotation.y = Math.atan2(px, pz);
      g.cd -= dt;
      if (pd > 0.96 && !(g.punchT > 0)) {
        g.position.x += (px / pd) * 5.4 * dt; g.position.z += (pz / pd) * 5.4 * dt;
        hit(g.position, 0.5);
        g.position.y = onSlab(g.position.x, g.position.z);
        g.wp += dt * 10.2;
        if (step) {
          _runParams.ph = g.wp; _runParams.speed = 5.4; _runParams.lockArmR = false;
          animateHumanoid(g, 'run', _runParams, dt * step);
        }
      } else {
        if (pd <= 1.38 && g.cd <= 0 && !v && !(g.punchT > 0)) {
          g.cd = 0.95;
          g.punchT = 0.42;
          g.punchSide = g.punchSide ? 0 : 1;
          g._punchPending = true;
          g._punchPrevValid = false;
        }
        if (g.punchT > 0) {
          const tu = 1 - g.punchT / 0.42;
          _punchParams.u = tu;
          _punchParams.side = g.punchSide || 0;
          _punchParams.isMoving = false;
          _punchParams.pitch = 0;
          animateHumanoid(g, 'punch', _punchParams, dt);
          stepEnemyFistHit(g, g, tu, g.punchSide || 0, 8.6, 2.2, 1.25, 6, '¡Los turros te están pegando!');
        } else if (step) {
          _idleParams.noArm = false; _idleParams.lockArmR = false; _idleParams.onPuff = null;
          animateHumanoid(g, 'idle', _idleParams, dt * step);
        }
      }
    } else {
      const hx = g.hx - g.position.x, hz = g.hz - g.position.z, hd = Math.hypot(hx, hz);
      if (hd > 0.6) {
        g.rotation.y = Math.atan2(hx, hz);
        g.position.x += (hx / hd) * 3 * dt; g.position.z += (hz / hd) * 3 * dt;
        hit(g.position, 0.5);
        g.wp += dt * 6.0;
        if (step) {
          _walkParams.ph = g.wp; _walkParams.speed = 3.0; _walkParams.lockArmR = false;
          animateHumanoid(g, 'walk', _walkParams, dt * step);
        }
      } else if (step) {
        idle(g, dt * step);
      }
    }
  }
}

function catTick(dt) {
  const { P, world, time } = GameState;
  const CATS = world.CATS;
  const perf = !!GameState.O.perf;
  const maxCatD = perf ? 55 : 85;
  const maxCatD2 = maxCatD * maxCatD;
  for (let i = 0; i < CATS.length; i++) {
    const c = CATS[i];
    const dx = c.x - P.x, dz = c.z - P.z;
    const dSq = dx * dx + dz * dz;
    const vis = dSq < maxCatD2 && (dSq < 256 || FrustumCull.intersects(c.x, 0.4, c.z, 0.8));
    if (c.g.visible !== vis) c.g.visible = vis;
    if (dSq >= maxCatD2) continue;
    const d = Math.sqrt(dSq);
    c.tm -= dt; c.mw -= dt;
    let sp = 0;
    if (d < 4) { c.a = Math.atan2(dx, dz); sp = 4.2; }
    else if (c.md) { sp = 1.1; if (c.tm <= 0) { c.md = 0; c.tm = rnd(2, 6); } }
    else if (c.tm <= 0) { c.md = 1; c.tm = rnd(2, 5); c.a = rnd(0, 6.28); }
    if (d < 3 && c.mw <= 0) { _snd('meow'); c.mw = 8; }
    c.x += Math.sin(c.a) * sp * dt; c.z += Math.cos(c.a) * sp * dt;
    hit(c, 0.3);
    c.x = cl(c.x, -185, 185); c.z = cl(c.z, -185, 185);
    c.g.position.set(c.x, onSlab(c.x, c.z), c.z);
    c.g.rotation.y = c.a;
    if (vis) c.g.tail.rotation.y = Math.sin(time.last / 300 + c.a) * 0.5;
  }
}

function mood(n, dt) {
  const { P, world } = GameState;
  const g = n.m;
  if (!g.fm) return;
  const d = Math.hypot(n.x - P.x, n.z - P.z);
  if (d > 45) return;
  let e;
  if (n.dn > 0) e = 4;
  else if (n.th) e = 3;
  else if (n.arr > 0) e = 2;
  else {
    e = n.md || 0;
    for (let i = 0; i < world.vehs.length; i++) {
      const v = world.vehs[i];
      if (Math.abs(v.v) > 9 && Math.hypot(v.x - n.x, v.z - n.z) < 7) { e = 2; break; }
    }
    if (e !== 2 && d < 4) e = P.hold === 'bate' ? 2 : 1;
  }
  if (g.fe !== e) {
    setF(g, e);
    if (e >= 2 || (e === 1 && d < 4)) bubble(g, e);
  }
  n.mt = (n.mt || 0) - dt;
  if (n.mt <= 0) { n.mt = Math.random() * 8 + 4; n.md = Math.random() < 0.5 ? 0 : 1; }
  if (g.bb && g.bb.visible) { g.bt -= dt; if (g.bt <= 0) g.bb.visible = false; }
}

function stadTick(dt) {
  const { MV, runtime, time, world } = GameState;
  const T = time.T;
  const m = cl((T - 17) / 1.5 * 90, 0, 90);
  const sc = getMatchScore(T >= 18.5 ? 90 : m);

  /* Silbato de inicio, goles y faltas periódicas (ítem 4.3/4.4) */
  if (isMatchDay() && T >= 17 && T < 18.5) {
    if (_kickoffWhistled !== time.dayN) {
      _kickoffWhistled = time.dayN;
      GameState.hooks?.onWhistle?.();
    }
    _whistleCd -= dt;
    if (_whistleCd <= 0) {
      _whistleCd = rnd(26, 42);
      GameState.hooks?.onWhistle?.();
    }
  }
  if (isMatchDay() && T >= 18.5 && _fulltimeWhistled !== time.dayN) {
    _fulltimeWhistled = time.dayN;
    GameState.hooks?.onWhistle?.();
  }

  if (sc[0] + sc[1] > MV.lg) {
    runtime.gdir = MV.g[MV.lg][1] === 'n' ? 1 : -1;
    MV.lg = sc[0] + sc[1];
    runtime.gt = 2;
    _snd('roar');
    GameState.hooks?.onWhistle?.();
    _say('⚽ ¡GOOOL de ' + (runtime.gdir > 0 ? 'Nacional' : 'Peñarol') + '!');
  }
  runtime.cit -= dt;
  if (runtime.cit <= 0) { runtime.cit = rnd(1.2, 2.5); runtime.ci = (Math.random() * 10) | 0; }
  runtime.gt = Math.max(0, runtime.gt - dt);
  const PL = world.PL;
  const BALL = runtime.BALL;
  if (!BALL || !PL.length) return;
  const c = PL[runtime.ci];
  const bxT = runtime.gt > 0 ? SX0 + runtime.gdir * 20.5 : c.x + Math.sin(c.g.rotation.y) * 0.8;
  const bzT = runtime.gt > 0 ? SZ0 : c.z + Math.cos(c.g.rotation.y) * 0.8;
  const k = 1 - Math.exp(-(runtime.gt > 0 ? 3 : 7) * dt);
  BALL.position.x += (bxT - BALL.position.x) * k;
  BALL.position.z += (bzT - BALL.position.z) * k;
  BALL.position.y = 0.28 + Math.abs(Math.sin(time.last / 200)) * 0.15;
  for (let i = 0; i < PL.length; i++) {
    const p = PL[i];
    const tx = SX0 + cl(p.bx + (BALL.position.x - SX0) * 0.6, -18, 18);
    const tz = SZ0 + cl(p.bz + (BALL.position.z - SZ0) * 0.5, -11, 11);
    const dx = tx - p.x, dz = tz - p.z, d = Math.hypot(dx, dz);
    if (d > 0.6) {
      p.x += (dx / d) * 4.5 * dt; p.z += (dz / d) * 4.5 * dt;
      p.g.rotation.y = Math.atan2(dx, dz);
      animateHumanoid(p.g, 'run', { ph: time.last * 0.0105 + p.bx, speed: 5.5 }, dt);
    } else {
      animateHumanoid(p.g, 'idle', {}, dt);
    }
    p.g.position.set(p.x, 0, p.z);
  }
}

function fwTick(dt, cols) {
  const { P, world } = GameState;
  const { FW, FQ } = world;
  if (cols && FW.length < 10) {
    fwT -= dt;
    if (fwT <= 0) {
      fwT = rnd(0.5, 1.4);
      const a = rnd(0, 6.28), d = rnd(35, 110);
      _snd('launch');
      FQ.push({ t: rnd(0.5, 1), x: P.x + Math.cos(a) * d, y: rnd(32, 62), z: P.z + Math.sin(a) * d, c: pick(cols) });
    }
  }
  for (let i = FQ.length - 1; i >= 0; i--) {
    const q = FQ[i];
    q.t -= dt;
    if (q.t < 0) { burst(q.x, q.y, q.z, q.c); FQ.splice(i, 1); }
  }
  for (let i = FW.length - 1; i >= 0; i--) {
    const f = FW[i];
    f.t += dt;
    for (let k = 0; k < 48; k++) {
      f.pos[k * 3] += f.vel[k * 3] * dt;
      f.pos[k * 3 + 1] += f.vel[k * 3 + 1] * dt;
      f.pos[k * 3 + 2] += f.vel[k * 3 + 2] * dt;
      f.vel[k * 3 + 1] -= 7 * dt;
    }
    f.g.attributes.position.needsUpdate = true;
    f.m.opacity = Math.max(0, 1 - f.t / 2.2);
    if (f.t > 2.2) { releaseFirework(f); FW.splice(i, 1); }
  }
}

/* ---------- Peugeot deportivo de NPC: recorre todo el mapa por la red vial con música propia ---------- */
let _npcPeuRoutes = null;
function getNpcPeuRoutes() {
  if (_npcPeuRoutes && _npcPeuRoutes.length) return _npcPeuRoutes;
  const routes = GameState.world.mapRoutes || [];
  _npcPeuRoutes = routes.filter(r => r && r.pts && r.pts.length >= 2 && r.name !== 'subida_cima_fortaleza');
  return _npcPeuRoutes;
}

function getRouteLanePoint(rt, ptIdx, dir) {
  const pts = rt.pts;
  const len = pts.length;
  const i0 = ((ptIdx % len) + len) % len;
  let i1 = i0 + dir;
  if (rt.closed) {
    i1 = ((i1 % len) + len) % len;
  } else {
    i1 = cl(i1, 0, len - 1);
    if (i1 === i0 && len >= 2) i1 = i0 === 0 ? 1 : len - 2;
  }
  const p0 = pts[i0], p1 = pts[i1];
  let dx = p1[0] - p0[0], dz = p1[1] - p0[1];
  if (!rt.closed && i1 < i0 && dir > 0) { dx = -dx; dz = -dz; }
  if (!rt.closed && i1 > i0 && dir < 0) { dx = -dx; dz = -dz; }
  const d = Math.hypot(dx, dz) || 1;
  const tx = dx / d, tz = dz / d;
  const laneOff = Math.min(2.4, (rt.width || 10.6) * 0.22);
  return {
    x: p0[0] - tz * laneOff,
    z: p0[1] + tx * laneOff,
    tx, tz
  };
}

/* ---------- Efecto visual de llama de rally en el escape del Peugeot ---------- */
let _exFlameOuterGeo = null, _exFlameInnerGeo = null;
let _exFlameOuterMat = null, _exFlameInnerMat = null, _exFlameGlowMat = null;

function ensureExhaustFlameAssets() {
  if (_exFlameOuterGeo) return;
  /* Cono apuntando hacia -Z (atrás del auto) con base en z=0 */
  _exFlameOuterGeo = markShared(new THREE.ConeGeometry(0.15, 0.92, 8, 1, true).rotateX(-Math.PI / 2).translate(0, 0, -0.46));
  _exFlameInnerGeo = markShared(new THREE.ConeGeometry(0.085, 0.56, 7, 1, true).rotateX(-Math.PI / 2).translate(0, 0, -0.28));
  _exFlameOuterMat = markShared(new THREE.MeshBasicMaterial({
    color: 0xff6d00, transparent: true, opacity: 0.92, depthWrite: false,
    side: THREE.DoubleSide, blending: THREE.AdditiveBlending
  }));
  _exFlameInnerMat = markShared(new THREE.MeshBasicMaterial({
    color: 0x60d8ff, transparent: true, opacity: 0.95, depthWrite: false,
    side: THREE.DoubleSide, blending: THREE.AdditiveBlending
  }));
  const glowTex = markShared(rg('rgba(255,190,85,1)', 'rgba(255,70,0,0)'));
  _exFlameGlowMat = markShared(new THREE.SpriteMaterial({
    map: glowTex, color: 0xff9830, transparent: true, opacity: 0.95,
    depthWrite: false, blending: THREE.AdditiveBlending
  }));
}

function attachExhaustFlame(v) {
  ensureExhaustFlameAssets();
  const grp = new THREE.Group();
  grp.position.set(0.44, 0.34, -2.06);
  const outer = new THREE.Mesh(_exFlameOuterGeo, _exFlameOuterMat);
  const inner = new THREE.Mesh(_exFlameInnerGeo, _exFlameInnerMat);
  const glow = new THREE.Sprite(_exFlameGlowMat);
  glow.scale.set(0.85, 0.85, 1);
  glow.position.set(0, 0, -0.14);
  grp.add(outer, inner, glow);
  grp.visible = false;
  v.m.add(grp);
  v._exFlame = { grp, outer, inner, glow, t: 0, dur: 0.14, len: 1, rad: 1 };
}

function triggerExhaustFlame(v) {
  if (!v) return;
  const { P, input } = GameState;
  const fl = v._exFlame;
  if (fl) {
    fl.dur = rnd(0.11, 0.16);
    fl.t = fl.dur;
    fl.len = rnd(0.8, 1.4);
    fl.rad = rnd(0.85, 1.28);
    fl.grp.visible = true;
    fl.grp.scale.set(fl.rad, fl.rad, fl.len);
  }
  const fwdX = Math.sin(v.a), fwdZ = Math.cos(v.a);
  const rightX = Math.cos(v.a), rightZ = -Math.sin(v.a);
  const exX = v.x - fwdX * 2.18 + rightX * 0.44;
  const exZ = v.z - fwdZ * 2.18 + rightZ * 0.44;
  const exY = onSlab(v.x, v.z) + 0.36;
  const dx = exX - P.x, dz = exZ - P.z;
  const dist = Math.hypot(dx, dz);
  if (dist < 75) {
    spawnSparks(exX, exY, exZ, 6, 0xffaa22);
    spawnSparks(exX, exY, exZ, 3, 0x64d8ff);
  }
  const rx = -Math.cos(input.camYaw), rz = Math.sin(input.camYaw);
  const pan = cl((dx * rx + dz * rz) / Math.max(8, dist), -1, 1);
  GameState.hooks?.onBackfire?.(dist, pan);
}

function updateExhaustFlame(v, dt) {
  const fl = v && v._exFlame;
  if (!fl || !fl.grp.visible) return;
  fl.t -= dt;
  if (fl.t <= 0) {
    fl.t = 0;
    fl.grp.visible = false;
    return;
  }
  const k = cl(fl.t / Math.max(0.01, fl.dur), 0, 1);
  const flick = 0.85 + Math.random() * 0.3;
  fl.grp.scale.set(fl.rad * (0.55 + 0.45 * k) * flick, fl.rad * (0.55 + 0.45 * k) * flick, fl.len * (0.35 + 0.65 * k) * flick);
  fl.glow.scale.setScalar(0.55 + 0.75 * k * flick);
}

function pickNpcSpeedMode(prevMode) {
  let next;
  if (prevMode === 'sprint') {
    next = Math.random() < 0.55 ? 'slow' : 'cruise';
  } else if (prevMode === 'slow') {
    next = Math.random() < 0.58 ? 'sprint' : 'cruise';
  } else {
    next = Math.random() < 0.45 ? 'slow' : 'sprint';
  }
  if (next === 'slow') return { mode: 'slow', dur: rnd(5.5, 10.0), spd: rnd(5.6, 7.0) };
  if (next === 'sprint') return { mode: 'sprint', dur: rnd(5.5, 10.5), spd: rnd(29.0, 34.5) };
  return { mode: 'cruise', dur: rnd(5.5, 9.5), spd: rnd(13.0, 15.5) };
}

function initNpcPeugeotAI(v) {
  const routes = getNpcPeuRoutes();
  if (!routes.length) {
    v._ai = null;
    return;
  }
  let bestRi = 0, bestPi = 0, bestD2 = 1e12;
  for (let ri = 0; ri < routes.length; ri++) {
    const pts = routes[ri].pts;
    for (let pi = 0; pi < pts.length; pi++) {
      const dx = pts[pi][0] - v.x, dz = pts[pi][1] - v.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestD2) { bestD2 = d2; bestRi = ri; bestPi = pi; }
    }
  }
  const rt = routes[bestRi];
  let dir = 1;
  if (!rt.closed && bestPi >= rt.pts.length - 1) dir = -1;
  const visited = new Float64Array(routes.length);
  visited[bestRi] = 1;
  v._revBoost = 0;
  v._sprintMode = false;
  v._ai = {
    routeIdx: bestRi,
    ptIdx: bestPi,
    dir,
    visited,
    visitClock: 1,
    turnCd: 2.0,
    stuckT: 0,
    hardStuckT: 0,
    revT: 0,
    revSteer: 0.48,
    speedMode: 'slow',
    modeT: rnd(5.0, 8.0),
    modeTargetV: rnd(5.8, 6.8),
    revCheckT: rnd(1.0, 2.2),
    revPopsLeft: 0,
    revPopT: 0,
    revHoldT: 0,
    skidT: 0
  };
}

function pickConnectingRoute(routes, curRi, px, pz, curFwdX, curFwdZ, maxDist, visited, allowUTurn) {
  let best = null;
  let bestScore = -1e9;
  const maxD2 = maxDist * maxDist;
  for (let ri = 0; ri < routes.length; ri++) {
    if (ri === curRi) continue;
    const rt = routes[ri];
    const pts = rt.pts;
    const len = pts.length;
    let nearPi = -1, nearD2 = maxD2;
    for (let pi = 0; pi < len; pi++) {
      const dx = pts[pi][0] - px, dz = pts[pi][1] - pz;
      const d2 = dx * dx + dz * dz;
      if (d2 < nearD2) { nearD2 = d2; nearPi = pi; }
    }
    if (nearPi < 0) continue;
    const dirs = [];
    if (rt.closed) {
      dirs.push(1, -1);
    } else {
      if (nearPi < len - 2) dirs.push(1);
      if (nearPi > 1) dirs.push(-1);
      if (!dirs.length) dirs.push(nearPi === 0 ? 1 : -1);
    }
    for (const d of dirs) {
      const lp = getRouteLanePoint(rt, nearPi, d);
      const dot = lp.tx * curFwdX + lp.tz * curFwdZ;
      if (!allowUTurn && dot < -0.45) continue;
      /* Preferir rutas menos visitadas recientemente para recorrer TODO el mapa sin quedarse en una zona */
      const recency = visited[ri] || 0;
      const score = -recency * 4.5 + dot * 1.3 + Math.random() * 2.0 - Math.sqrt(nearD2) * 0.08;
      if (score > bestScore) {
        bestScore = score;
        best = { routeIdx: ri, ptIdx: nearPi, dir: d };
      }
    }
  }
  return best;
}

function pickRandomNpcPeugeotSpawn() {
  const routes = getNpcPeuRoutes();
  const spawnRefX = O + 4 * P_, spawnRefZ = O + 3 * P_;
  if (!routes.length) {
    return { x: -120, z: -53, a: Math.PI / 2 };
  }
  for (let tries = 0; tries < 24; tries++) {
    const rt = pick(routes);
    if (!rt || !rt.pts || rt.pts.length < 2) continue;
    const len = rt.pts.length;
    const pi = (Math.random() * len) | 0;
    let dir = Math.random() < 0.5 ? 1 : -1;
    if (!rt.closed) {
      if (pi === 0) dir = 1;
      else if (pi >= len - 1) dir = -1;
    }
    const lp = getRouteLanePoint(rt, pi, dir);
    if (tries < 18 && Math.hypot(lp.x - spawnRefX, lp.z - spawnRefZ) < 75) continue;
    return { x: lp.x, z: lp.z, a: Math.atan2(lp.tx, lp.tz) };
  }
  const rt = routes[0];
  const lp = getRouteLanePoint(rt, 0, 1);
  return { x: lp.x, z: lp.z, a: Math.atan2(lp.tx, lp.tz) };
}

function resetNpcPeugeot(v) {
  if (!v) return;
  const pose = pickRandomNpcPeugeotSpawn();
  v.x = pose.x;
  v.z = pose.z;
  v.a = pose.a;
  v.v = 0; v.vx = 0; v.vz = 0;
  v.roll = 0; v.rollVel = 0;
  v.pitch = 0; v.pitchVel = 0;
  v.yawVel = 0; v.steerAngle = 0;
  v.airborne = false; v.vy = 0;
  v._placed = false;
  v._revBoost = 0;
  v._sprintMode = false;
  if (v._exFlame) { v._exFlame.t = 0; v._exFlame.grp.visible = false; }
  initNpcPeugeotAI(v);
}

function stepNpcPeugeot(v, dt) {
  if (!v || !v.npcDriven) return;
  const routes = getNpcPeuRoutes();
  if (!routes.length) return;
  if (!v._ai) initNpcPeugeotAI(v);
  const ai = v._ai;
  if (!ai) return;

  const { P, world } = GameState;
  const simDt = Math.min(dt, 0.05);
  ai.turnCd = Math.max(0, ai.turnCd - simDt);

  let rt = routes[ai.routeIdx];
  if (!rt || !rt.pts || rt.pts.length < 2) {
    initNpcPeugeotAI(v);
    return;
  }

  /* Avanzar waypoints a lo largo de la ruta actual y cambiar en intersecciones */
  for (let steps = 0; steps < 4; steps++) {
    const wpNow = getRouteLanePoint(rt, ai.ptIdx, ai.dir);
    if (Math.hypot(wpNow.x - v.x, wpNow.z - v.z) >= 8.5) break;

    ai.ptIdx += ai.dir;
    const len = rt.pts.length;
    const fwdX = Math.sin(v.a), fwdZ = Math.cos(v.a);

    const commitStraightRun = (forceSprintProb = 0.65) => {
      /* A veces seguir varias cuadras seguidas sin doblar e ir a tope */
      if (Math.random() < forceSprintProb) {
        ai.turnCd = rnd(7.5, 14.5);
        ai.speedMode = 'sprint';
        ai.modeT = rnd(6.0, 11.0);
        ai.modeTargetV = rnd(30.0, 35.0);
        ai.revPopsLeft = 0;
        ai.revHoldT = 0;
        v._revBoost = 0;
      } else {
        ai.turnCd = rnd(4.2, 7.0);
      }
    };

    if (rt.closed) {
      ai.ptIdx = ((ai.ptIdx % len) + len) % len;
      if (ai.turnCd <= 0) {
        const curPt = rt.pts[ai.ptIdx];
        const nextRt = pickConnectingRoute(routes, ai.routeIdx, curPt[0], curPt[1], fwdX, fwdZ, 8.5, ai.visited, false);
        if (nextRt && Math.random() < 0.72) {
          ai.routeIdx = nextRt.routeIdx;
          ai.ptIdx = nextRt.ptIdx;
          ai.dir = nextRt.dir;
          ai.visitClock += 1;
          ai.visited[ai.routeIdx] = ai.visitClock;
          rt = routes[ai.routeIdx];
          commitStraightRun(0.65);
        }
      }
    } else if (ai.ptIdx < 0 || ai.ptIdx >= len) {
      const endIdx = ai.ptIdx < 0 ? 0 : len - 1;
      const endPt = rt.pts[endIdx];
      const nextRt = pickConnectingRoute(routes, ai.routeIdx, endPt[0], endPt[1], fwdX, fwdZ, 18.0, ai.visited, true);
      if (nextRt) {
        ai.routeIdx = nextRt.routeIdx;
        ai.ptIdx = nextRt.ptIdx;
        ai.dir = nextRt.dir;
        ai.visitClock += 1;
        ai.visited[ai.routeIdx] = ai.visitClock;
        rt = routes[ai.routeIdx];
        commitStraightRun(0.62);
      } else {
        ai.dir = -ai.dir;
        ai.ptIdx = cl(endIdx + ai.dir, 0, len - 1);
        ai.turnCd = 3.5;
      }
    } else if (ai.turnCd <= 0) {
      const curPt = rt.pts[ai.ptIdx];
      const nextRt = pickConnectingRoute(routes, ai.routeIdx, curPt[0], curPt[1], fwdX, fwdZ, 7.5, ai.visited, false);
      if (nextRt && Math.random() < 0.34) {
        ai.routeIdx = nextRt.routeIdx;
        ai.ptIdx = nextRt.ptIdx;
        ai.dir = nextRt.dir;
        ai.visitClock += 1;
        ai.visited[ai.routeIdx] = ai.visitClock;
        rt = routes[ai.routeIdx];
        commitStraightRun(0.68);
      } else if (nextRt) {
        /* Decidió seguir derecho varias cuadras más: acelerar a tope */
        commitStraightRun(0.75);
      }
    }
  }

  /* Punto de mira adelantado (lookahead) para curvas suaves */
  const len = rt.pts.length;
  let lookIdx = ai.ptIdx + ai.dir;
  if (rt.closed) lookIdx = ((lookIdx % len) + len) % len;
  else lookIdx = cl(lookIdx, 0, len - 1);
  const goal = getRouteLanePoint(rt, lookIdx, ai.dir);

  const distP = Math.hypot(v.x - P.x, v.z - P.z);

  /* Variación de velocidad: lento (~20-25 km/h), crucero (~45-52 km/h) y acelerón enfermo (~95-115 km/h) */
  ai.modeT -= simDt;
  if (ai.modeT <= 0) {
    const nxt = pickNpcSpeedMode(ai.speedMode);
    ai.speedMode = nxt.mode;
    ai.modeT = nxt.dur;
    ai.modeTargetV = nxt.spd;
    if (ai.speedMode !== 'slow') {
      ai.revPopsLeft = 0;
      ai.revPopT = 0;
      ai.revHoldT = 0;
      v._revBoost = 0;
    } else {
      ai.revCheckT = rnd(1.0, 2.2);
    }
  }
  const isSprint = ai.speedMode === 'sprint';
  const isSlow = ai.speedMode === 'slow';
  v._sprintMode = isSprint;

  /* Embrague + aceleradas al corte con llama y mini explosión cuando va lento */
  if (isSlow && ai.revT <= 0 && distP < 95) {
    if (ai.revPopsLeft > 0) {
      ai.revPopT -= simDt;
      v._revBoost = 30 + 8 * Math.abs(Math.sin(ai.revPopT * 26));
      if (ai.revPopT <= 0) {
        triggerExhaustFlame(v);
        ai.revPopsLeft--;
        if (ai.revPopsLeft > 0) {
          ai.revPopT = rnd(0.20, 0.34);
        } else {
          ai.revHoldT = 0.28;
          ai.revCheckT = rnd(2.2, 4.2);
        }
      }
    } else {
      if (ai.revHoldT > 0) {
        ai.revHoldT = Math.max(0, ai.revHoldT - simDt);
        v._revBoost = 24 * (ai.revHoldT / 0.28);
      } else {
        v._revBoost = 0;
      }
      ai.revCheckT -= simDt;
      if (ai.revCheckT <= 0) {
        ai.revCheckT = rnd(1.8, 3.2);
        if (Math.random() < 0.48) {
          ai.revPopsLeft = 2 + ((Math.random() * 3) | 0);
          ai.revPopT = rnd(0.22, 0.32);
        }
      }
    }
  } else {
    ai.revPopsLeft = 0;
    ai.revHoldT = 0;
    v._revBoost = 0;
  }

  updateExhaustFlame(v, simDt);

  /* Si está lejos del jugador (>105m), avance cinemático liviano sobre la ruta para recorrer todo el mapa sin costo de CPU */
  if (distP > 105) {
    const dx = goal.x - v.x, dz = goal.z - v.z;
    const targetAng = Math.atan2(dx, dz);
    const angErr = Math.atan2(Math.sin(targetAng - v.a), Math.cos(targetAng - v.a));
    const maxTurn = 2.4 * simDt;
    v.a += cl(angErr, -maxTurn, maxTurn);
    const cruiseSpd = (ai.modeTargetV || 14.0) * cl(1 - Math.abs(angErr) * 0.45, 0.45, 1.0);
    v.v = cruiseSpd;
    v.vx = Math.sin(v.a) * cruiseSpd;
    v.vz = Math.cos(v.a) * cruiseSpd;
    v.x += v.vx * simDt;
    v.z += v.vz * simDt;
    v.steerAngle = cl(angErr * 0.8, -0.45, 0.45);
    v.roll = 0; v.pitch = 0; v.yawVel = 0;
    ai.stuckT = 0; ai.hardStuckT = 0; ai.revT = 0;
    return;
  }

  /* Conducción física realista cuando está cerca del jugador */
  if (v.vx == null) { v.vx = Math.sin(v.a) * (v.v || 0); v.vz = Math.cos(v.a) * (v.v || 0); }
  if (v.steerAngle == null) v.steerAngle = 0;
  if (v.yawVel == null) v.yawVel = 0;
  if (v.roll == null) { v.roll = 0; v.rollVel = 0; v.pitch = 0; v.pitchVel = 0; }

  const fwdX = Math.sin(v.a), fwdZ = Math.cos(v.a);
  const rightX = Math.cos(v.a), rightZ = -Math.sin(v.a);
  const dxG = goal.x - v.x, dzG = goal.z - v.z;
  const distG = Math.hypot(dxG, dzG);
  const goalAng = Math.atan2(dxG, dzG);
  const angErr = Math.atan2(Math.sin(goalAng - v.a), Math.cos(goalAng - v.a));
  const spd = Math.hypot(v.vx, v.vz);

  let steer = 0, throttle = 0, brake = 0;
  const desiredMaxV = ai.modeTargetV || 14.0;

  if (ai.revT > 0) {
    ai.revT -= simDt;
    steer = ai.revSteer;
    throttle = -0.75;
  } else {
    if (distG > 3.0 && spd < 1.2) {
      ai.stuckT += simDt;
      ai.hardStuckT += simDt;
      if (ai.hardStuckT > 4.5) {
        /* Rescate suave si quedó trabado */
        v.x = goal.x;
        v.z = goal.z;
        v.a = Math.atan2(goal.tx, goal.tz);
        v.vx = 0; v.vz = 0; v.v = 0;
        ai.stuckT = 0; ai.hardStuckT = 0; ai.revT = 0;
        return;
      }
      if (ai.stuckT > 1.05) {
        ai.stuckT = 0;
        ai.revT = 0.85;
        const rL = rayWall(v.x, v.z, Math.sin(v.a + 0.55), Math.cos(v.a + 0.55), 10, 1.0);
        const rR = rayWall(v.x, v.z, Math.sin(v.a - 0.55), Math.cos(v.a - 0.55), 10, 1.0);
        ai.revSteer = rL < rR ? -0.5 : 0.5;
        steer = ai.revSteer;
        throttle = -0.75;
      }
    } else {
      ai.stuckT = Math.max(0, ai.stuckT - simDt * 2.0);
      ai.hardStuckT = Math.max(0, ai.hardStuckT - simDt * 1.5);
    }

    if (ai.revT <= 0) {
      steer = cl(angErr * 1.45, -0.56, 0.56);
      let targetV = desiredMaxV;

      /* Evasión de muros */
      const probeLen = cl(6.0 + Math.abs(v.v || 0) * 0.38, 6.5, 13.5);
      const dC = rayWall(v.x + fwdX * 1.4, v.z + fwdZ * 1.4, fwdX, fwdZ, probeLen, 1.05);
      const aL = v.a + 0.44, aR = v.a - 0.44;
      const dL = rayWall(v.x + fwdX * 1.1, v.z + fwdZ * 1.1, Math.sin(aL), Math.cos(aL), probeLen * 0.85, 1.05);
      const dR = rayWall(v.x + fwdX * 1.1, v.z + fwdZ * 1.1, Math.sin(aR), Math.cos(aR), probeLen * 0.85, 1.05);
      if (dL < probeLen * 0.75 || dR < probeLen * 0.75) {
        steer = cl(steer + ((dL - dR) / probeLen) * 0.9, -0.56, 0.56);
      }
      if (dC < probeLen * 0.62) {
        steer = cl(steer + (dL >= dR ? 0.35 : -0.35), -0.56, 0.56);
        targetV = Math.min(targetV, Math.max(3.5, (dC / probeLen) * desiredMaxV));
      }

      /* Evasión de otros vehículos y patrullas */
      const avoidObj = (ox, oz, orad) => {
        const rx = ox - v.x, rz = oz - v.z;
        const fwdDist = rx * fwdX + rz * fwdZ;
        if (fwdDist < 1.0 || fwdDist > 13.0) return;
        const latDist = rx * rightX + rz * rightZ;
        if (Math.abs(latDist) < orad + 2.3) {
          const urgency = 1 - fwdDist / 13.0;
          steer = cl(steer + (latDist >= 0 ? 1 : -1) * urgency * 0.65, -0.56, 0.56);
          if (fwdDist < 6.0 && Math.abs(latDist) < orad + 1.1) targetV = Math.min(targetV, 4.5);
        }
      };
      for (let i = 0; i < world.vehs.length; i++) {
        const w = world.vehs[i];
        if (w !== v) avoidObj(w.x, w.z, w.r || 1.7);
      }
      for (let i = 0; i < world.cops.length; i++) {
        const o = world.cops[i];
        avoidObj(o.x, o.z, o.r || 1.9);
      }

      const turnFactor = isSprint
        ? cl(1 - Math.abs(angErr) * 0.42, 0.38, 1.0)
        : cl(1 - Math.abs(angErr) * 0.52, 0.32, 1.0);
      targetV = Math.min(targetV, desiredMaxV * turnFactor);
      if (v.v > targetV + 1.8) brake = cl((v.v - targetV) / 8.5, 0.15, 1.0);
      else if (v.v < targetV - 0.4) throttle = cl((targetV - v.v) / (isSprint ? 4.2 : 6.0) + (isSprint ? 0.55 : 0.35), 0.25, 1.0);
      else throttle = 0.2;
    }
  }

  /* Dinámica vehicular simplificada (modelo bicicleta + suspensión) */
  let vLong = v.vx * fwdX + v.vz * fwdZ;
  let vLat = v.vx * rightX + v.vz * rightZ;
  const prevLong = vLong, prevLat = vLat;
  const speedSteerScale = 1 / (1 + spd * 0.024);
  const clampedSteer = cl(steer, -0.56, 0.56) * speedSteerScale;
  v.steerAngle += (clampedSteer - v.steerAngle) * (1 - Math.exp(-6.5 * simDt));

  let longForce = 0;
  if (brake > 0.05) {
    if (Math.abs(vLong) > 0.15) longForce -= Math.sign(vLong) * 32.0 * brake;
    else vLong = 0;
  } else if (Math.abs(throttle) > 0.05) {
    const maxRef = throttle > 0 ? desiredMaxV : 8.5;
    const ratio = cl(Math.abs(vLong) / maxRef, 0, 1);
    const torque = Math.max(0.28, 1.0 - 0.52 * ratio * ratio);
    const accelRate = isSprint ? 25.5 : 15.0;
    longForce += throttle * (throttle > 0 ? accelRate : 11.5) * torque;
  }
  longForce += -0.0052 * vLong * Math.abs(vLong);
  if (Math.abs(vLong) > 0.05) longForce -= Math.sign(vLong) * 0.42;
  vLong = cl(vLong + longForce * simDt, -8.5, desiredMaxV + 2.0);
  const longAccel = (vLong - prevLong) / Math.max(simDt, 1e-4);

  const lowSpdBlend = cl(spd / 2.0, 0, 1);
  const ackermannYaw = (vLong / 2.62) * Math.tan(v.steerAngle);
  v.yawVel += ((ackermannYaw * lowSpdBlend - v.yawVel) * 5.8) * simDt;
  v.yawVel = cl(v.yawVel, -3.1, 3.1);
  if (spd < 0.12) v.yawVel *= Math.exp(-12 * simDt);
  v.a += v.yawVel * simDt;

  const nFwdX = Math.sin(v.a), nFwdZ = Math.cos(v.a);
  const nRightX = Math.cos(v.a), nRightZ = -Math.sin(v.a);
  const wVx = vLong * fwdX + vLat * rightX;
  const wVz = vLong * fwdZ + vLat * rightZ;
  let newLong = wVx * nFwdX + wVz * nFwdZ;
  let newLat = wVx * nRightX + wVz * nRightZ;
  const absLat = Math.abs(newLat);
  const latGrip = isSprint ? 9.4 : 14.0;
  const latDecel = Math.min(absLat, latGrip * Math.max(1.0, absLat * 0.35) * simDt);
  newLat -= Math.sign(newLat) * latDecel;

  v.vx = newLong * nFwdX + newLat * nRightX;
  v.vz = newLong * nFwdZ + newLat * nRightZ;
  v.v = newLong;

  /* Humo sutil de cubiertas al derrapar en curvas durante el acelerón enfermo */
  if (isSprint && absLat > 2.9 && Math.hypot(v.vx, v.vz) > 11.0 && distP < 75) {
    ai.skidT = (ai.skidT || 0) - simDt;
    if (ai.skidT <= 0) {
      ai.skidT = 0.055;
      const wy = onSlab(v.x, v.z) + 0.16;
      const rx = v.x - nFwdX * 1.35, rz = v.z - nFwdZ * 1.35;
      spawnSparks(rx + nRightX * 0.72, wy, rz + nRightZ * 0.72, 1, 0xc8cfd6);
      spawnSparks(rx - nRightX * 0.72, wy, rz - nRightZ * 0.72, 1, 0xc8cfd6);
    }
  }

  /* Suspensión roll/pitch */
  const latAccel = (newLat - prevLat) / Math.max(simDt, 1e-4) + v.yawVel * newLong;
  const targetRoll = cl(latAccel * 0.0075, -0.13, 0.13);
  const targetPitch = cl(-longAccel * 0.0022, -0.07, 0.08);
  v.rollVel = (v.rollVel || 0) + ((targetRoll - v.roll) * 30 - (v.rollVel || 0) * 8.0) * simDt;
  v.roll += v.rollVel * simDt;
  v.pitchVel = (v.pitchVel || 0) + ((targetPitch - v.pitch) * 30 - (v.pitchVel || 0) * 8.0) * simDt;
  v.pitch += v.pitchVel * simDt;

  /* Integración + colisión con muros y límites globales del mapa */
  const preX = v.x, preZ = v.z;
  v.x += v.vx * simDt;
  v.z += v.vz * simDt;
  const postX = v.x, postZ = v.z;
  if (hit(v, v.r)) {
    const pushX = v.x - postX, pushZ = v.z - postZ;
    const pushL = Math.hypot(pushX, pushZ);
    if (pushL > 1e-5) {
      const nx = pushX / pushL, nz = pushZ / pushL;
      const vn = v.vx * nx + v.vz * nz;
      if (vn < 0) {
        v.vx = (v.vx - vn * nx * 1.1) * 0.72;
        v.vz = (v.vz - vn * nz * 1.1) * 0.72;
      }
    } else {
      v.x = preX; v.z = preZ;
      v.vx *= 0.25; v.vz *= 0.25;
    }
    v.v = v.vx * nFwdX + v.vz * nFwdZ;
  }

  const wb = world.worldBounds;
  const minX = wb ? wb.minX + 5 : -186;
  const maxX = wb ? wb.maxX - 5 : Math.max(186, (GameState.G.lim || 190) - 4);
  const minZ = wb ? wb.minZ + 5 : -186;
  const maxZ = wb ? wb.maxZ - 5 : 186;
  if (v.x < minX || v.x > maxX) { v.x = cl(v.x, minX, maxX); v.vx *= -0.2; }
  if (v.z < minZ || v.z > maxZ) { v.z = cl(v.z, minZ, maxZ); v.vz *= -0.2; }

  /* Separación física contra otros vehículos estacionados */
  for (let i = 0; i < world.vehs.length; i++) {
    const w = world.vehs[i];
    if (w === v || w === P.veh) continue;
    const dx = w.x - v.x, dz = w.z - v.z;
    const d = Math.hypot(dx, dz), minR = v.r + (w.r || 1.7);
    if (d < minR && d > 0.01) {
      const nx = dx / d, nz = dz / d;
      const overlap = minR - d;
      v.x -= nx * overlap * 0.6;
      v.z -= nz * overlap * 0.6;
      w.x = cl(w.x + nx * overlap * 0.4, minX, maxX);
      w.z = cl(w.z + nz * overlap * 0.4, minZ, maxZ);
      hit(w, w.r);
      const relVn = (v.vx - (w.vx || 0)) * nx + (v.vz - (w.vz || 0)) * nz;
      if (relVn > 0) {
        w.vx = (w.vx || 0) + nx * relVn * 0.45;
        w.vz = (w.vz || 0) + nz * relVn * 0.45;
        v.vx -= nx * relVn * 0.6;
        v.vz -= nz * relVn * 0.6;
        v.v = v.vx * nFwdX + v.vz * nFwdZ;
      }
    }
  }

  /* Animar al conductor NPC sentado al volante */
  if (v.driverMesh && v.m.visible && distP < 48) {
    animateHumanoid(v.driverMesh, 'sit_car', { steer: v.steerAngle || 0 }, simDt);
  }
}

/* ---------- BMX única de NPC recorriendo la Explanada del Cerro y Parque Débora Céspedes ---------- */
const EXPLANADA_BMX_SPAWN = { x: 502, z: 107.5, a: Math.PI / 2 };

/* Circuito cerrado que recorre la Explanada del Cerro y toda la plaza (Parque Débora Céspedes) sin salir de la zona */
const EXPLANADA_BMX_ROUTE = [
  /* Explanada del Cerro (sur del techito, de Oeste a Este) */
  [489.5, 107.5],
  [502.0, 108.2],
  [516.8, 107.2],
  /* Rodeo por el extremo Este del techito hacia la rambla costera */
  [517.8, 97.0],
  [508.5, 88.5],
  [506.0, 77.0],
  [498.5, 65.0],
  [500.0, 50.0],
  [497.5, 36.0],
  [490.5, 24.0],
  [486.0, 10.0],
  [477.5, -3.5],
  /* Extremo Norte de Parque Débora Céspedes */
  [466.5, -13.0],
  /* Vuelta por el lado Oeste y senderos interiores de la plaza */
  [463.8, -2.0],
  [463.8, 26.8],
  [463.8, 49.0],
  [476.0, 49.5],
  /* Frente al salón comunal y junto a la plaza circular de juegos */
  [478.0, 62.0],
  [481.0, 74.0],
  /* Borde Noreste del bowl de skate de regreso hacia el Este del techito */
  [492.0, 83.0],
  [495.5, 92.5],
  [506.0, 93.5],
  [517.2, 96.5],
  /* Pasada de regreso por la Explanada (franja norte-sur frente al techito) */
  [516.8, 104.6],
  [503.0, 104.6],
  [489.5, 105.0]
];

function getExplanadaZoneMaxX(z) {
  const zRef = cl(z, -20, 114);
  const coastMax = explanadaEastX(zRef) - 5.5;
  return z >= 96 ? Math.min(coastMax, 519.2) : Math.min(coastMax, 520.0);
}

function clampToExplanadaZone(v) {
  const minX = 462.4;
  const minZ = -17.0;
  const maxZ = 112.0;
  let clamped = false;
  if (v.z < minZ) { v.z = minZ; if (v.vz < 0) v.vz *= -0.25; clamped = true; }
  else if (v.z > maxZ) { v.z = maxZ; if (v.vz > 0) v.vz *= -0.25; clamped = true; }
  const maxX = getExplanadaZoneMaxX(v.z);
  if (v.x < minX) { v.x = minX; if (v.vx < 0) v.vx *= -0.25; clamped = true; }
  else if (v.x > maxX) { v.x = maxX; if (v.vx > 0) v.vx *= -0.25; clamped = true; }
  return clamped;
}

function initNpcBmxAI(v) {
  v._bmxAi = {
    ptIdx: 2,
    dir: 1,
    targetV: rnd(6.8, 8.6),
    speedT: rnd(3.0, 6.5),
    stuckT: 0,
    hardStuckT: 0,
    revT: 0,
    revSteer: 0.45
  };
}

function resetNpcBmx(v) {
  if (!v) return;
  v.x = EXPLANADA_BMX_SPAWN.x;
  v.z = EXPLANADA_BMX_SPAWN.z;
  v.a = EXPLANADA_BMX_SPAWN.a;
  v.v = 0; v.vx = 0; v.vz = 0;
  v.roll = 0; v.rollVel = 0;
  v.pitch = 0; v.pitchVel = 0;
  v.yawVel = 0; v.steerAngle = 0;
  v.airborne = false; v.vy = 0;
  v._placed = false;
  initNpcBmxAI(v);
}

function stepNpcBmx(v, dt) {
  if (!v || !v.npcDriven) return;
  if (!v._bmxAi) initNpcBmxAI(v);
  const ai = v._bmxAi;
  const pts = EXPLANADA_BMX_ROUTE;
  const len = pts.length;
  const { P, world } = GameState;
  const simDt = Math.min(dt, 0.05);

  /* Avanzar waypoints del circuito cerrado */
  for (let steps = 0; steps < 3; steps++) {
    const wp = pts[ai.ptIdx];
    if (Math.hypot(wp[0] - v.x, wp[1] - v.z) >= 3.2) break;
    ai.ptIdx = (ai.ptIdx + ai.dir + len) % len;
    /* Ocasionalmente invertir sentido al volver a la Explanada para variar el recorrido */
    if (ai.ptIdx === 1 && Math.random() < 0.25) {
      ai.dir = -ai.dir;
    }
  }

  const goal = pts[ai.ptIdx];
  const distP = Math.hypot(v.x - P.x, v.z - P.z);

  /* Variación natural de ritmo de pedaleo */
  ai.speedT -= simDt;
  if (ai.speedT <= 0) {
    ai.speedT = rnd(3.2, 6.8);
    ai.targetV = rnd(6.0, 9.2);
  }

  /* Lejos del jugador (>95m): avance cinemático liviano dentro de la zona */
  if (distP > 95) {
    const dx = goal[0] - v.x, dz = goal[1] - v.z;
    const targetAng = Math.atan2(dx, dz);
    const angErr = Math.atan2(Math.sin(targetAng - v.a), Math.cos(targetAng - v.a));
    const maxTurn = 2.8 * simDt;
    v.a += cl(angErr, -maxTurn, maxTurn);
    const cruiseSpd = ai.targetV * cl(1 - Math.abs(angErr) * 0.45, 0.45, 1.0);
    v.v = cruiseSpd;
    v.vx = Math.sin(v.a) * cruiseSpd;
    v.vz = Math.cos(v.a) * cruiseSpd;
    v.x += v.vx * simDt;
    v.z += v.vz * simDt;
    clampToExplanadaZone(v);
    v.steerAngle = cl(angErr * 0.7, -0.5, 0.5);
    v.roll = cl(-v.steerAngle * 0.35, -0.25, 0.25);
    v.pitch = 0; v.yawVel = 0;
    ai.stuckT = 0; ai.hardStuckT = 0; ai.revT = 0;
    return;
  }

  /* Conducción física suave cuando el jugador está cerca */
  if (v.vx == null) { v.vx = Math.sin(v.a) * (v.v || 0); v.vz = Math.cos(v.a) * (v.v || 0); }
  if (v.steerAngle == null) v.steerAngle = 0;
  if (v.yawVel == null) v.yawVel = 0;
  if (v.roll == null) { v.roll = 0; v.rollVel = 0; v.pitch = 0; v.pitchVel = 0; }

  const fwdX = Math.sin(v.a), fwdZ = Math.cos(v.a);
  const rightX = Math.cos(v.a), rightZ = -Math.sin(v.a);
  const dxG = goal[0] - v.x, dzG = goal[1] - v.z;
  const distG = Math.hypot(dxG, dzG);
  const goalAng = Math.atan2(dxG, dzG);
  const angErr = Math.atan2(Math.sin(goalAng - v.a), Math.cos(goalAng - v.a));
  const spd = Math.hypot(v.vx, v.vz);

  let steer = 0, desiredV = ai.targetV;

  if (ai.revT > 0) {
    ai.revT -= simDt;
    steer = ai.revSteer;
    desiredV = -2.8;
  } else {
    if (distG > 1.8 && spd < 0.8) {
      ai.stuckT += simDt;
      ai.hardStuckT += simDt;
      if (ai.hardStuckT > 3.8) {
        v.x = goal[0];
        v.z = goal[1];
        const nextWp = pts[(ai.ptIdx + ai.dir + len) % len];
        v.a = Math.atan2(nextWp[0] - goal[0], nextWp[1] - goal[1]);
        v.vx = 0; v.vz = 0; v.v = 0;
        ai.stuckT = 0; ai.hardStuckT = 0; ai.revT = 0;
        clampToExplanadaZone(v);
        return;
      }
      if (ai.stuckT > 1.0) {
        ai.stuckT = 0;
        ai.revT = 0.7;
        const rL = rayWall(v.x, v.z, Math.sin(v.a + 0.65), Math.cos(v.a + 0.65), 6, 0.55);
        const rR = rayWall(v.x, v.z, Math.sin(v.a - 0.65), Math.cos(v.a - 0.65), 6, 0.55);
        ai.revSteer = rL < rR ? -0.55 : 0.55;
        steer = ai.revSteer;
        desiredV = -2.8;
      }
    } else {
      ai.stuckT = Math.max(0, ai.stuckT - simDt * 2.0);
      ai.hardStuckT = Math.max(0, ai.hardStuckT - simDt * 1.5);
    }

    if (ai.revT <= 0) {
      steer = cl(angErr * 1.55, -0.62, 0.62);

      /* Evasión de obstáculos y muros */
      const probeLen = cl(3.8 + Math.abs(v.v || 0) * 0.35, 4.2, 8.0);
      const dC = rayWall(v.x + fwdX * 0.7, v.z + fwdZ * 0.7, fwdX, fwdZ, probeLen, 0.58);
      const aL = v.a + 0.48, aR = v.a - 0.48;
      const dL = rayWall(v.x + fwdX * 0.6, v.z + fwdZ * 0.6, Math.sin(aL), Math.cos(aL), probeLen * 0.85, 0.58);
      const dR = rayWall(v.x + fwdX * 0.6, v.z + fwdZ * 0.6, Math.sin(aR), Math.cos(aR), probeLen * 0.85, 0.58);
      if (dL < probeLen * 0.78 || dR < probeLen * 0.78) {
        steer = cl(steer + ((dL - dR) / probeLen) * 1.0, -0.62, 0.62);
      }
      if (dC < probeLen * 0.65) {
        steer = cl(steer + (dL >= dR ? 0.42 : -0.42), -0.62, 0.62);
        desiredV = Math.min(desiredV, Math.max(2.4, (dC / probeLen) * ai.targetV));
      }

      /* Esquivar suavemente al jugador y otros vehículos */
      const avoidObj = (ox, oz, orad) => {
        const rx = ox - v.x, rz = oz - v.z;
        const fwdDist = rx * fwdX + rz * fwdZ;
        if (fwdDist < 0.6 || fwdDist > 8.5) return;
        const latDist = rx * rightX + rz * rightZ;
        if (Math.abs(latDist) < orad + 1.5) {
          const urgency = 1 - fwdDist / 8.5;
          steer = cl(steer + (latDist >= 0 ? 1 : -1) * urgency * 0.75, -0.62, 0.62);
          if (fwdDist < 3.6 && Math.abs(latDist) < orad + 0.75) desiredV = Math.min(desiredV, 2.5);
        }
      };
      avoidObj(P.x, P.z, P.veh ? (P.veh.r || 1.7) : 0.7);
      for (let i = 0; i < world.vehs.length; i++) {
        const w = world.vehs[i];
        if (w !== v) avoidObj(w.x, w.z, w.r || 1.5);
      }

      /* Frenar un poco en curvas cerradas */
      const turnFactor = cl(1 - Math.abs(angErr) * 0.5, 0.38, 1.0);
      desiredV *= turnFactor;
    }
  }

  /* Dinámica ágil de bicicleta BMX */
  v.steerAngle += (cl(steer, -0.62, 0.62) - v.steerAngle) * (1 - Math.exp(-8.5 * simDt));
  const curLong = v.vx * fwdX + v.vz * fwdZ;
  const accelK = desiredV < curLong ? 7.0 : 4.5;
  const newLong = curLong + (desiredV - curLong) * (1 - Math.exp(-accelK * simDt));

  const yawRate = (newLong / 1.35) * Math.tan(v.steerAngle);
  v.yawVel += (cl(yawRate, -2.9, 2.9) - v.yawVel) * (1 - Math.exp(-9.0 * simDt));
  v.a += v.yawVel * simDt;

  const nFwdX = Math.sin(v.a), nFwdZ = Math.cos(v.a);
  v.v = newLong;
  v.vx = nFwdX * newLong;
  v.vz = nFwdZ * newLong;

  /* Inclinación lateral natural de BMX en curvas */
  const targetRoll = cl(-v.yawVel * Math.abs(newLong) * 0.022, -0.34, 0.34);
  v.rollVel = (v.rollVel || 0) + ((targetRoll - v.roll) * 28 - (v.rollVel || 0) * 7.5) * simDt;
  v.roll += v.rollVel * simDt;
  v.pitch = 0;
  v.pitchVel = 0;

  /* Integración + colisión + límite estricto a la zona Plaza/Explanada */
  const preX = v.x, preZ = v.z;
  v.x += v.vx * simDt;
  v.z += v.vz * simDt;
  const postX = v.x, postZ = v.z;
  if (hit(v, v.r)) {
    const pushX = v.x - postX, pushZ = v.z - postZ;
    const pushL = Math.hypot(pushX, pushZ);
    if (pushL > 1e-5) {
      const nx = pushX / pushL, nz = pushZ / pushL;
      const vn = v.vx * nx + v.vz * nz;
      if (vn < 0) {
        v.vx = (v.vx - vn * nx * 1.1) * 0.65;
        v.vz = (v.vz - vn * nz * 1.1) * 0.65;
      }
    } else {
      v.x = preX; v.z = preZ;
      v.vx *= 0.25; v.vz *= 0.25;
    }
    v.v = v.vx * nFwdX + v.vz * nFwdZ;
  }

  if (clampToExplanadaZone(v)) {
    v.v = v.vx * nFwdX + v.vz * nFwdZ;
  }

  /* Animar al ciclista NPC sobre la BMX */
  if (v.driverMesh && v.m.visible && distP < 55) {
    animateHumanoid(v.driverMesh, 'sit_moto', { steer: v.steerAngle || 0 }, simDt);
  }
}

/* ---------- Inicialización de entidades ---------- */
export function initEntities(deps) {
  _say = deps.say || (() => {});
  _snd = deps.snd || (() => {});
  _sms = deps.sms || (() => {});
  _onPlayerFaint = deps.onPlayerFaint || (() => {});

  GameState.hooks = GameState.hooks || {};
  GameState.hooks.spawnSparks = spawnSparks;
  GameState.hooks.syncMansionBoss = syncMansionBossState;
  GameState.hooks.hidePalancaDealer = hidePalancaDealer;
  GameState.hooks.armoryActionNear = armoryActionNear;
  GameState.hooks.onEnterZombiePlane = enterZombiePlane;
  GameState.hooks.onExitZombiePlane = exitZombiePlane;
  GameState.hooks.ragdollPlayer = ragdollPlayer;
  GameState.hooks.stopPlayerRagdoll = stopPlayerRagdoll;
  GameState.hooks.stopAllRagdolls = () => RagdollSystem.stopAll();
  GameState.hooks.updateVehicleDetail = updateVehicleDetailHook;
  GameState.hooks.setVehicleShadow = setVehicleShadowFlag;
  GameState.hooks.onDisposeObject = obj => {
    if (!obj || !obj.rig) return;
    RagdollSystem.stop(obj);
    disposeHumanoid(obj);
  };
  GameState.hooks.setPlayerSkin = skinId => {
    if (!GameState.runtime.pm) return;
    RagdollSystem.stop(GameState.runtime.pm);
    setHumanoidSkin(GameState.runtime.pm, skinId);
  };

  /* Inicializar motor balístico 3D unificado */
  initBallistics({
    getLooseOfficers: () => looseOfficers,
    onHitHumanoid: handleBulletHitHumanoid,
    onHitReceptionist: handleBulletHitReceptionist,
    onHitArmoryVendor: handleBulletHitArmoryVendor,
    onHitPlayer: handleBulletHitPlayer,
    onVehicleExplosion: handleVehicleExplosion,
    spawnSparks,
    spawnBlood: spawnDirectionalBlood,
    onImpactSound: (matType) => GameState.hooks?.onBulletImpact?.(matType),
    onExplosionSound: () => {
      if (GameState.hooks?.onExplosion) GameState.hooks.onExplosion();
      else _snd('boom');
    },
    onHitmarkerSound: (isHead) => GameState.hooks?.onHitmarker?.(isHead),
    say: _say,
    reportCrime,
    isTouch: () => !!(document.body && document.body.classList.contains('is-touch'))
  });

  const { runtime, world } = GameState;

  /* Jugador (en S directamente, visible en exterior e interior) */
  const pm = person(0x6ab7ff, 0x223355, 0xe0ac69, S, {
    hair: 1,
    hairCol: 0x1a1412,
    skin: GameState.O.skin || 'classic',
    useClassicGlb: true
  });
  /* Contenedor de armas 3D en mano DERECHA real (handL, x = -0.31 mirando hacia +Z) */
  const gunM = new THREE.Group();
  gunM.rotation.x = Math.PI / 2;
  attachToBone(pm, gunM, 'handL', 0, -0.05, 0.01);
  pm.gun = gunM;
  pm.gunSlots = {
    pist: new THREE.Group(),
    esc: new THREE.Group(),
    smg: new THREE.Group(),
    ak: new THREE.Group()
  };
  const muzzleOffsets = {
    pist: [0, 0.103, 0.270],
    esc:  [0, 0.067, 0.885],
    smg:  [0, 0.097, 0.538],
    ak:   [0, 0.061, 0.949]
  };
  for (const k of ['pist', 'esc', 'smg', 'ak']) {
    const slot = pm.gunSlots[k];
    slot.visible = false;
    if (k === 'esc' || k === 'ak') {
      /* Escopeta / AK-47: gatillo en la mano derecha, culata apoyada en el hombro derecho, cañón al frente */
      if (k === 'ak') {
        slot.quaternion.copy(AK_SLOT_BASE_QUAT);
        slot.position.copy(AK_SLOT_BASE_POS);
      } else {
        slot.rotation.set(0, 0.16, 0);
        slot.position.set(0.01, 0.03, -0.02);
      }
    }
    const tip = new THREE.Object3D();
    const mo = muzzleOffsets[k];
    tip.position.set(mo[0], mo[1], mo[2]);
    slot.add(tip);
    slot.userData.muzzleTip = tip;
    gunM.add(slot);
  }
  /* Fallback temporal mientras cargan los .glb */
  const gunFallback = new THREE.Mesh(UNIT_BOX, M(0x222222));
  gunFallback.scale.set(0.05, 0.09, 0.28);
  gunFallback.position.set(0, 0.06, 0.10);
  gunM.add(gunFallback);
  pm.gunFallback = gunFallback;
  pm.gun.visible = false;

  const loadWeaponModels = (tries = 0) => {
    if (typeof THREE.GLTFLoader === 'undefined') {
      if (tries < 60) setTimeout(() => loadWeaponModels(tries + 1), 150);
      return;
    }
    const loader = new THREE.GLTFLoader();
    const specs = [
      { key: 'pist', url: 'assets/models/glock.glb', scale: 1.05, pos: [0, 0.0, 0.02] },
      { key: 'esc',  url: 'assets/models/escopeta.glb', scale: 1.05, pos: [0, 0.0, 0.05] },
      { key: 'smg',  url: 'assets/models/uzi_silenciada.glb', scale: 1.05, pos: [0, 0.0, 0.03] },
      { key: 'ak',   url: 'assets/models/ak47_silenciada.glb', scale: 1.05, pos: [0, 0.0, 0.05] }
    ];
    let loadedAny = false;
    for (const sp_ of specs) {
      loader.load(
        sp_.url,
        gl => {
          const root = gl.scene;
          root.traverse(o => {
            if (!o.isMesh) return;
            markShared(o.geometry);
            const mats = Array.isArray(o.material) ? o.material : [o.material];
            const conv = mats.map(sm => {
              if (!sm) return M(0x222222);
              const hasEm = sm.emissive && (sm.emissive.r + sm.emissive.g + sm.emissive.b > 0.05);
              if (hasEm) {
                const em = new THREE.MeshBasicMaterial({ color: sm.emissive.clone() });
                markShared(em);
                return em;
              }
              const m = new THREE.MeshLambertMaterial({
                color: sm.color ? sm.color.clone() : new THREE.Color(0xffffff)
              });
              markShared(m);
              return m;
            });
            o.material = Array.isArray(o.material) ? conv : conv[0];
            o.castShadow = false;
          });
          optimizeGlbMeshes(root, true);
          root.scale.setScalar(sp_.scale);
          root.position.set(sp_.pos[0], sp_.pos[1], sp_.pos[2]);
          const slot = pm.gunSlots[sp_.key];
          if (slot) {
            slot.add(root);
            slot.userData.loaded = true;
          }
          if (!loadedAny) {
            loadedAny = true;
            if (pm.gunFallback) pm.gunFallback.visible = false;
          }
        },
        undefined,
        err => console.warn('Error cargando arma ' + sp_.url + ':', err)
      );
    }
  };
  loadWeaponModels();

  const batM = new THREE.Mesh(UNIT_BOX, M(0xa0703a));
  batM.scale.set(0.08, 0.85, 0.08);
  batM.rotation.x = 0.25;
  attachToBone(pm, batM, 'handR', 0, -0.26, 0.12);

  const phM = new THREE.Mesh(UNIT_BOX, M(0x111111));
  phM.scale.set(0.09, 0.16, 0.03);
  attachToBone(pm, phM, 'handR', 0, -0.04, 0.10);

  const palancaM = new THREE.Group();
  const palPaper = new THREE.Mesh(UNIT_BOX, M(0xf2ead7));
  palPaper.scale.set(0.022, 0.12, 0.022);
  const palTip = new THREE.Mesh(UNIT_BOX, markShared(new THREE.MeshBasicMaterial({ color: 0xff5722 })));
  palTip.scale.set(0.024, 0.024, 0.024);
  palTip.position.y = -0.072;
  palancaM.add(palPaper, palTip);
  palancaM.rotation.x = 0.45;
  attachToBone(pm, palancaM, 'handR', 0, -0.05, 0.08);

  batM.visible = phM.visible = palancaM.visible = false;
  runtime.pm = pm;
  runtime.batM = batM;
  runtime.phM = phM;
  runtime.palancaM = palancaM;

  /* Vehículos iniciales: Mercedes/Lambo en la Concesionaria + 1 deportivo PEU64 + 1 moto cerca */
  const dp = world.dealershipPos;
  const mp = world.mansionPos;
  const lambo = spawnVeh('lambo', dp ? dp.lamboX : LAMBO_X, dp ? dp.lamboZ : LAMBO_Z, dp ? dp.lamboA : LAMBO_ANG);
  runtime.lambo = lambo;
  const peuPose = pickRandomNpcPeugeotSpawn();
  const npcPeu = spawnVeh('car', peuPose.x, peuPose.z, peuPose.a, { sport: true });
  npcPeu.npcDriven = true;
  npcPeu.npcMusic = [
    'assets/audio/peugeot_npc.mp3',
    'assets/audio/peugeot_npc_2.mp3',
    'assets/audio/peugeot_npc_3.mp3',
    'assets/audio/peugeot_npc_4.mp3',
    'assets/audio/peugeot_npc_5.mp3',
    'assets/audio/peugeot_npc_6.mp3'
  ];
  const peuDriver = person(0x1f2937, 0x1e3a5f, 0xd9a066, npcPeu.m, { style: 'jacket', hair: 1, hairCol: 0x1b1512 });
  peuDriver.scale.setScalar(0.68);
  peuDriver.position.set(0.38, -0.1, -0.05);
  peuDriver.rotation.set(0, 0, 0);
  animateHumanoid(peuDriver, 'sit_car', { steer: 0 }, 0.016);
  npcPeu.driverMesh = peuDriver;
  attachExhaustFlame(npcPeu);
  initNpcPeugeotAI(npcPeu);
  runtime.npcPeugeot = npcPeu;
  spawnVeh('moto', O + 4 * P_ - 3, O + 3 * P_ + 20, 0);
  /* Bentley Continental GT estacionado cerca del inicio para probar sus puertas animadas */
  const bentley = spawnVeh('bentley', O + 4 * P_ + 3.4, O + 3 * P_ + 16, Math.PI);
  runtime.bentley = bentley;
  /* Rolls-Royce estacionado en el spawn */
  const rolls = spawnVeh('rolls', O + 4 * P_ + 9.0, O + 3 * P_ + 16, Math.PI);
  runtime.rolls = rolls;
  /* VW Saveiro G5 blanca al piso con subwoofer gigante estacionada junto al spawn */
  const saveiro = spawnVeh('saveiro', O + 4 * P_ + 10.8, O + 3 * P_ + 11.8, -Math.PI * 0.78);
  runtime.saveiro = saveiro;
  for (let n = 0; n < 14; n++) {
    const t = pick(['car', 'car', 'car', 'moto', 'truck', 'car']);
    const k = 1 + ((Math.random() * 6) | 0), h = Math.random() < 0.5;
    const u = rnd(-170, 170), w = O + k * P_ + pick([-3, 3]);
    const x = h ? u : w, z = h ? w : u;
    if (x > 90 && z > 90) continue;
    spawnVeh(t, x, z, h ? pick([1, -1]) * Math.PI / 2 : pick([0, Math.PI]));
  }

  /* Black SUV (Mercedes-Benz G-Class) exhibida en la Concesionaria Mercedes */
  const g0 = new THREE.Group();
  bx(g0, 2.2, 0.9, 5.4, 0x15161a, 0, 0.75, 0, null, true);
  bx(g0, 1.9, 0.7, 2.8, 0x223344, 0, 1.5, -0.2, GL, false);
  for (const s of [-1, 1]) {
    bx(g0, 0.5, 0.25, 0.1, 0, s * 0.7, 0.8, 2.7, hl, false);
    bx(g0, 0.5, 0.25, 0.1, 0xaa0000, s * 0.7, 0.8, -2.7, null, false);
    wheel(g0, s * 1.1, 1.8, 0.45);
    wheel(g0, s * 1.1, -1.8, 0.45);
  }
  g0.rotation.order = 'YXZ';
  wrapLowPoly(g0);
  WORLD_ROOT.add(g0);
  const yk = { m: g0, x: dp ? dp.ykX : YKX, z: dp ? dp.ykZ : YKZ, a: dp ? dp.ykA : YK_ANG, v: 0, vx: 0, vz: 0, roll: 0, pitch: 0, type: 'yukon', r: 2.2, hid: 0 };
  world.vehs.push(yk);
  runtime.yk = yk;
  GameState.hooks?.syncDealership?.();

  /* Superauto Eléctrico estacionado afuera de la Mansión Privada (requiere llave interior) */
  const ev = spawnVeh('electric', mp ? mp.evX : EVX, mp ? mp.evZ : EVZ, mp ? mp.evA : 0, { locked: true });
  ev.keyRequired = 'electric';
  runtime.ev = ev;

  /* 5 Ómnibus Cutcsa 561 dispersados por todo el mapa sobre vías principales */
  const sampleBusPose = (routeName, frac, lane = 1, fallback) => {
    const rt = (world.mapRoutes || []).find(r => r.name === routeName);
    if (!rt || !rt.pts || rt.pts.length < 2) return fallback;
    const f = cl(frac, 0.05, 0.95);
    const pos = f * (rt.pts.length - 1);
    const idx = Math.min(rt.pts.length - 2, pos | 0);
    const t = pos - idx;
    const p0 = rt.pts[idx], p1 = rt.pts[idx + 1];
    const cx = p0[0] + (p1[0] - p0[0]) * t;
    const cz = p0[1] + (p1[1] - p0[1]) * t;
    const dx = (p1[0] - p0[0]) * lane, dz = (p1[1] - p0[1]) * lane;
    const len = Math.hypot(dx, dz) || 1;
    const tx = dx / len, tz = dz / len;
    const laneOff = Math.min(2.7, (rt.width || 10.6) * 0.24);
    return {
      x: cx - tz * laneOff,
      z: cz + tx * laneOff,
      a: Math.atan2(tx, tz)
    };
  };
  const busRoutes = [
    { route: 'comercio_oeste',    frac: 0.34, lane: 1,  fb: { x: -120, z: -53, a: Math.PI / 2 } },
    { route: 'comercio_este',     frac: 0.38, lane: -1, fb: { x: 76,   z: -36, a: -Math.PI / 2 } },
    { route: 'circunvalacion_so', frac: 0.50, lane: 1,  fb: { x: -102, z: 166, a: Math.PI / 2 } },
    { route: 'vc_ns_1',           frac: 0.14, lane: 1,  fb: { x: 261,  z: -94, a: 0 } },
    { route: 'vc_ew_11',          frac: 0.50, lane: 1,  fb: { x: 336,  z: 363, a: Math.PI / 2 } }
  ];
  runtime.buses = busRoutes.map(cfg => {
    const pose = sampleBusPose(cfg.route, cfg.frac, cfg.lane, cfg.fb);
    const b = spawnVeh('bus', pose.x, pose.z, pose.a);
    b._spawnPose = pose;
    return b;
  });

  /* NPC único en la plaza lejana (Plaza del Estadio, suroeste) que suelta la llave de la Mansión */
  {
    const bx0 = -112, bz0 = 65;
    const bm = person(0x16181f, 0x111318, 0xf1c27d, WORLD_ROOT, { style: 'jacket', hair: 0, hairCol: 0x222222 });
    /* Corbata dorada + sombrero elegante montados en huesos */
    const tie = new THREE.Mesh(UNIT_BOX, M(0xd4af37));
    tie.scale.set(0.09, 0.46, 0.04);
    attachAuto(bm, tie, 0, 1.24, 0.17);
    const brim = new THREE.Mesh(UNIT_BOX, M(0x111318));
    brim.scale.set(0.56, 0.05, 0.56);
    attachAuto(bm, brim, 0, 1.92, 0);
    const crown = new THREE.Mesh(UNIT_BOX, M(0x16181f));
    crown.scale.set(0.36, 0.24, 0.36);
    attachAuto(bm, crown, 0, 2.05, 0);
    const band = new THREE.Mesh(UNIT_BOX, M(0xd4af37));
    band.scale.set(0.38, 0.05, 0.38);
    attachAuto(bm, band, 0, 1.96, 0);
    bm.position.set(bx0, onSlab(bx0, bz0), bz0);
    const lb = label('👔 EL REJA', bx0, onSlab(bx0, bz0) + 3.0 * PERSON_SCALE, bz0, 0.48, WORLD_ROOT);
    const boss = {
      m: bm, lb, x: bx0, z: bz0, hx: bx0, hz: bz0, ax: 0, dir: 1, ph: 0,
      dn: 0, dead: 0, hp: 100, aggro: 0, atkCd: 0, ang: 0, vx: 0, vz: 0, _mansionBoss: 1
    };
    world.npcs.push(boss);
    runtime.mansionBoss = boss;

    /* Objeto 3D de la llave dorada que suelta al morir */
    const kg = new THREE.Group();
    const kInner = new THREE.Group();
    kInner.rotation.x = -0.35;
    kInner.scale.setScalar(1.25);
    const kGold = markShared(new THREE.MeshBasicMaterial({ color: 0xffd54f }));
    const kHead = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.06, 8, 18), kGold);
    kHead.position.z = -0.22;
    kInner.add(kHead);
    const kStem = new THREE.Mesh(UNIT_BOX, kGold);
    kStem.scale.set(0.09, 0.07, 0.52);
    kStem.position.z = 0.16;
    kInner.add(kStem);
    const kTooth1 = new THREE.Mesh(UNIT_BOX, kGold);
    kTooth1.scale.set(0.08, 0.14, 0.08);
    kTooth1.position.set(0, -0.09, 0.26);
    kInner.add(kTooth1);
    const kTooth2 = new THREE.Mesh(UNIT_BOX, kGold);
    kTooth2.scale.set(0.08, 0.18, 0.08);
    kTooth2.position.set(0, -0.11, 0.38);
    kInner.add(kTooth2);
    kg.add(kInner);
    const kHalo = new THREE.Mesh(
      new THREE.TorusGeometry(0.62, 0.04, 8, 24),
      markShared(new THREE.MeshBasicMaterial({ color: 0xffe082, transparent: true, opacity: 0.82 }))
    );
    kHalo.rotation.x = Math.PI / 2;
    kg.add(kHalo);
    kg.visible = false;
    WORLD_ROOT.add(kg);
    const klb = label('🗝️ LLAVE DE LA MANSIÓN', bx0, 1.85, bz0, 0.45, WORLD_ROOT);
    klb.visible = false;
    runtime.mansionKeyDrop = {
      m: kg, lb: klb, x: bx0, y: 0, z: bz0, vx: 0, vy: 0, vz: 0, spin: 0, landed: 0, pickupCd: 0, active: 0
    };
  }

  /* Única BMX del mapa: en la Explanada del Cerro con un NPC recorriendo toda la plaza y la explanada */
  {
    const bmxMesh = bike();
    const npcBmx = {
      m: bmxMesh,
      x: EXPLANADA_BMX_SPAWN.x,
      z: EXPLANADA_BMX_SPAWN.z,
      a: EXPLANADA_BMX_SPAWN.a,
      v: 0, vx: 0, vz: 0,
      roll: 0, pitch: 0,
      type: 'moto', bike: 1, r: 0.6,
      npcDriven: true
    };
    const bmxRider = person(0xe53935, 0x263238, 0xd9a066, bmxMesh, { style: 'casual', hair: 1, hairCol: 0x1b1512 });
    const bmxCap = new THREE.Mesh(UNIT_BOX, M(0x1565c0));
    bmxCap.scale.set(0.42, 0.08, 0.52);
    attachAuto(bmxRider, bmxCap, 0, 1.88, 0.05);
    const riderScale = 0.9 * PERSON_SCALE;
    bmxRider.scale.setScalar(riderScale);
    bmxRider.position.set(0, -0.02 + 0.78 * 0.9 * (1 - PERSON_SCALE), -0.12);
    bmxRider.rotation.set(0, 0, 0);
    animateHumanoid(bmxRider, 'sit_moto', { steer: 0 }, 0.016);
    npcBmx.driverMesh = bmxRider;
    initNpcBmxAI(npcBmx);
    world.vehs.push(npcBmx);
    runtime.npcBmx = npcBmx;
  }

  /* Peatones */
  for (let n = 0; n < 30; n++) {
    const ax = Math.random() < 0.5 ? 0 : 1, k = 1 + ((Math.random() * 6) | 0);
    const l = pick([-7.2, 7.2]), u = rnd(-170, 170), o = O + k * P_ + l;
    const x = ax ? o : u, z = ax ? u : o;
    if (x > 95 && z > 95) continue;
    world.npcs.push({
      m: person(
        pick([0xe53935, 0x43a047, 0xfdd835, 0x8e24aa, 0xff7043, 0xeeeeee, 0x1e88e5]),
        pick([0x333333, 0x1a237e, 0x4e342e, 0x263238]),
        pick([0xf1c27d, 0xc68642, 0x8d5524, 0xffdbac]),
        WORLD_ROOT,
        { style: Math.random() < 0.35 ? 'jacket' : 'casual', varyBuild: true }
      ),
      x, z, ax, dir: pick([-1, 1]), ph: rnd(0, 6), dn: 0, vx: 0, vz: 0
    });
  }

  /* Cajas empujables */
  for (let n = 0; n < 24; n++) {
    const i = (Math.random() * 7) | 0, j = (Math.random() * 7) | 0;
    if ((i > 5 && j > 5) || (i === MANSION_BI && j === MANSION_BJ) || (i === DEALERSHIP_BI && j === DEALERSHIP_BJ)) continue;
    const m = new THREE.Mesh(UNIT_CRATE, M(pick([0x8d6e63, 0x1565c0, 0xd84315])));
    m.castShadow = true;
    WORLD_ROOT.add(m);
    world.crates.push({ m, x: O + i * P_ + 24 + rnd(-14, 14), z: O + j * P_ + 24 + pick([-16.8, 16.8]), vx: 0, vz: 0 });
  }

  /* Billetes iniciales */
  for (let n = 0; n < 10; n++) cash(rnd(-150, 150), O + (1 + n % 6) * P_ + 7.5, Math.ceil(rnd(5, 40)));

  /* Turros + motos */
  for (let n = 0; n < 3; n++) {
    const sp_ = spot(), cols = [0x212121, 0x37474f, 0xb71c1c, 0x4e342e], ps = [];
    for (let i = 0; i < 3; i++) {
      const a = i * 2.1;
      const g = person(pick(cols), 0x263238, pick([0xf1c27d, 0xc68642, 0x8d5524]), W2, { style: 'jacket' });
      const cap = new THREE.Mesh(UNIT_BOX, M(pick([0x111111, 0xe53935, 0x1565c0])));
      cap.scale.set(0.42, 0.08, 0.52);
      attachAuto(g, cap, 0, 1.88, 0.05);
      g.sm = 1;
      const cig = new THREE.Mesh(UNIT_BOX, M(0xffffff));
      cig.scale.set(0.03, 0.03, 0.14);
      attachToBone(g, cig, 'handR', 0, -0.02, 0.08);
      const x = sp_.x + Math.cos(a) * 2.2, z = sp_.z + Math.sin(a) * 2.2;
      g.position.set(x, onSlab(x, z), z);
      g.rotation.y = a + Math.PI;
      ps.push(g);
    }
    for (let i = 0; i < 2; i++) {
      const m = moto(), a = rnd(0, 6.28), x = sp_.x + Math.cos(a) * 4, z = sp_.z + Math.sin(a) * 4;
      WORLD_ROOT.add(m);
      m.rotation.order = 'YXZ';
      world.vehs.push({ m, x, z, a: rnd(0, 6.28), v: 0, vx: 0, vz: 0, roll: 0, pitch: 0, type: 'moto', r: 1 });
    }
    world.TUR.push({ ps, x: sp_.x, z: sp_.z, said: 0, ang: 0 });
  }

  /* Gatos */
  for (let n = 0; n < 8; n++) {
    const g = new THREE.Group(), c = pick([0xe08a3c, 0x777777, 0x151515, 0xeeeeee, 0xb0834f]);
    bx(g, 0.2, 0.2, 0.45, c, 0, 0.25, 0);
    bx(g, 0.17, 0.17, 0.17, c, 0, 0.38, 0.3);
    bx(g, 0.05, 0.08, 0.05, c, -0.06, 0.5, 0.3);
    bx(g, 0.05, 0.08, 0.05, c, 0.06, 0.5, 0.3);
    g.tail = bx(g, 0.05, 0.05, 0.35, c, 0, 0.38, -0.38);
    for (const x of [-0.07, 0.07]) for (const z of [-0.15, 0.15]) bx(g, 0.05, 0.15, 0.05, c, x, 0.08, z);
    W2.add(g);
    const sp_ = spot();
    world.CATS.push({ g, x: sp_.x, z: sp_.z, a: rnd(0, 6), md: 0, tm: 0, mw: 0 });
  }

  /* Jugadores y pelota del Estadio (en INTERIORS_ROOT) */
  for (let i = 0; i < 10; i++) {
    const pe = i < 5;
    const g = person(pe ? 0xffd600 : 0xffffff, pe ? 0x111111 : 0x1565c0, pick([0xf1c27d, 0xc68642, 0x8d5524]), INTERIORS_ROOT);
    if (!pe) {
      const sash = new THREE.Mesh(UNIT_BOX, M(0xd32f2f));
      sash.scale.set(0.56, 0.13, 0.32);
      attachToBone(g, sash, 'chest', 0, -0.14, 0);
    }
    const bx0 = (pe ? -1 : 1) * rnd(3, 14), bz0 = rnd(-9, 9);
    world.PL.push({ g, x: SX0 + bx0, z: SZ0 + bz0, bx: bx0, bz: bz0, pe });
  }
  const BALL = new THREE.Mesh(UNIT_SPH, M(0xffffff));
  BALL.scale.setScalar(0.28);
  INTERIORS_ROOT.add(BALL);
  runtime.BALL = BALL;

  /* Reset handler de entidades */
  registerResetHandler(() => {
    RagdollSystem.stopAll();
    for (const t of world.TR) releaseTracer(t.m);
    world.TR.length = 0;
    for (const c of world.cops) {
      if (c.of) { releaseOfficer(c.of.m); c.of = null; }
      releasePatrol(c.m);
    }
    world.cops.length = 0;
    for (const o of looseOfficers) releaseOfficer(o.m);
    looseOfficers.length = 0;
    for (let i = world.vehs.length - 1; i >= 0; i--) {
      if (world.vehs[i].stolenPatrol) {
        releasePatrol(world.vehs[i].m);
        world.vehs.splice(i, 1);
      }
    }
    for (let i = world.npcs.length - 1; i >= 0; i--) {
      const n = world.npcs[i];
      if (n._mansionBoss) continue;
      if (n.th || n.arr > 0) { n.th = 0; n.arr = 0; n.loot = 0; resetShirtColor(n.m); }
      RagdollSystem.stop(n.m);
      resetHumanoidPose(n.m);
      n.dn = 0; n.vx = n.vz = 0; n.m.visible = true; n.m.rotation.x = 0;
      setF(n.m, 0);
    }
    for (const f of world.FW) releaseFirework(f);
    world.FW.length = 0;
    world.FQ.length = 0;
    SL.fill(0);
    for (let i = 0; i < 80; i++) SM[i * 3 + 1] = -50;
    smg.attributes.position.needsUpdate = true;
    smokeHadActive = false;
    SP_LIFE.fill(0);
    for (let i = 0; i < MAX_SPARKS; i++) SP_POS[i * 3 + 1] = -90;
    spGeo.attributes.position.needsUpdate = true;
    sparksHadActive = false;
    RED_LIFE.fill(0);
    for (let i = 0; i < MAX_RED_FX; i++) RED_POS[i * 3 + 1] = -90;
    redGeo.attributes.position.needsUpdate = true;
    redHadActive = false;
    muzzleSprite.visible = false;
    muzzleT = 0;
  _recoilWeapon = null;
  if (GameState.runtime.pm) resetWeaponRecoil(GameState.runtime.pm);
  _aimPoseT = 0;
  _guardPoseT = 0;
    GameState.P.want = 0;
    GameState.P.wantTimer = 0;
    GameState.P._meleePending = false;
    GameState.P._meleePrevValid = false;
    _crimeScore = 0;
    _emptyGunCd = 0;
    _kickoffWhistled = -1;
    _fulltimeWhistled = -1;
    if (_wasInStadium) { _wasInStadium = false; GameState.hooks?.onCrowd?.(false); }
    if (_sirenWasActive) { _sirenWasActive = false; GameState.hooks?.onSiren?.(999, 0, false); }
    if (GameState.fx) {
      GameState.fx.fainting = false;
      GameState.fx.dmgFlash = 0;
      GameState.fx.reticle = false;
      GameState.fx.reticleLock = false;
    }
    for (const tr_ of world.TUR) {
      tr_.ang = 0; tr_.said = 0;
      tr_.ps.forEach(g => {
        RagdollSystem.stop(g);
        resetHumanoidPose(g);
        g.dn = 0;
        if (g.hx !== undefined) g.position.set(g.hx, onSlab(g.hx, g.hz), g.hz);
      });
    }
    const dpR = world.dealershipPos;
    const mpR = world.mansionPos;
    if (runtime.ev) {
      runtime.ev.x = mpR ? mpR.evX : EVX;
      runtime.ev.z = mpR ? mpR.evZ : EVZ;
      runtime.ev.a = mpR ? mpR.evA : 0;
      runtime.ev.seen = 0;
      runtime.ev.locked = 1;
    }
    if (runtime.lambo) {
      runtime.lambo.x = dpR ? dpR.lamboX : LAMBO_X;
      runtime.lambo.z = dpR ? dpR.lamboZ : LAMBO_Z;
      runtime.lambo.a = dpR ? dpR.lamboA : LAMBO_ANG;
      runtime.lambo.v = 0;
      runtime.lambo.vx = 0;
      runtime.lambo.vz = 0;
    }
    if (runtime.bentley) {
      runtime.bentley.x = O + 4 * P_ + 3.4;
      runtime.bentley.z = O + 3 * P_ + 16;
      runtime.bentley.a = Math.PI;
      runtime.bentley.v = 0;
      runtime.bentley.vx = 0;
      runtime.bentley.vz = 0;
    }
    if (runtime.rolls) {
      runtime.rolls.x = O + 4 * P_ + 9.0;
      runtime.rolls.z = O + 3 * P_ + 16;
      runtime.rolls.a = Math.PI;
      runtime.rolls.v = 0;
      runtime.rolls.vx = 0;
      runtime.rolls.vz = 0;
    }
    if (runtime.saveiro) {
      runtime.saveiro.x = O + 4 * P_ + 10.8;
      runtime.saveiro.z = O + 3 * P_ + 11.8;
      runtime.saveiro.a = -Math.PI * 0.78;
      runtime.saveiro.v = 0;
      runtime.saveiro.vx = 0;
      runtime.saveiro.vz = 0;
    }
    if (runtime.yk) {
      runtime.yk.x = dpR ? dpR.ykX : YKX;
      runtime.yk.z = dpR ? dpR.ykZ : YKZ;
      runtime.yk.a = dpR ? dpR.ykA : YK_ANG;
      runtime.yk.v = 0;
      runtime.yk.vx = 0;
      runtime.yk.vz = 0;
      runtime.yk.seen = 0;
    }
    if (runtime.buses) {
      for (const b of runtime.buses) {
        if (!b._spawnPose) continue;
        b.x = b._spawnPose.x;
        b.z = b._spawnPose.z;
        b.a = b._spawnPose.a;
        b.v = 0;
        b.vx = 0;
        b.vz = 0;
      }
    }
    if (runtime.npcPeugeot) {
      resetNpcPeugeot(runtime.npcPeugeot);
    }
    if (runtime.npcBmx) {
      resetNpcBmx(runtime.npcBmx);
    }
    syncMansionBossState();
  });

  onGraphicsApply(pf => {
    if (!pf && !_glbLoadStarted) loadVehicleModels();
    const { P, world } = GameState;
    for (let i = 0; i < world.vehs.length; i++) {
      const w = world.vehs[i];
      if (pf) {
        setVehicleDetail(w.m, false);
        setVehicleShadowFlag(w, false);
      } else {
        updateVehicleDetailHook(w, Math.hypot(w.x - P.x, w.z - P.z), w === P.veh);
      }
    }
    for (let i = 0; i < world.cops.length; i++) {
      const c = world.cops[i];
      if (pf) {
        setVehicleDetail(c.m, false);
        setVehicleShadowFlag(c, false);
      } else {
        updateVehicleDetailHook(c, Math.hypot(c.x - P.x, c.z - P.z), false);
      }
    }
    for (let i = 0; i < patrolPool.length; i++) {
      if (pf) {
        setVehicleDetail(patrolPool[i], false);
        setVehicleShadowFlag({ m: patrolPool[i] }, false);
      }
    }
  });

  if (!GameState.O.perf) loadVehicleModels();
}

/* ---------- Sistema simple de luces de faros (solo SpotLights saliendo de los faros, sin conos ni sprites) ---------- */
const CAR_SPOT_POOL = [];
for (let i = 0; i < 6; i++) {
  const sl = new THREE.SpotLight(0xfff3d4, 0, 56, Math.PI / 4.3, 0.58, 1.25);
  sl.castShadow = false;
  S.add(sl, sl.target);
  CAR_SPOT_POOL.push(sl);
}

const _vehSpotCands = [];
const _hlOriginTmp = new THREE.Vector3();
const _hlTargetTmp = new THREE.Vector3();

function getVehicleHeadlightSpec(w) {
  if (!w || w.bike) return null;
  const t = w.type || 'car';
  if (t === 'moto') {
    return { single: true, frontZ: 0.92, headX: 0, headY: 0.95, xenon: false };
  }
  if (t === 'bus') {
    return { single: false, frontZ: 5.06, headX: 0.74, headY: 0.76, xenon: false };
  }
  if (t === 'truck') {
    return { single: false, frontZ: 2.58, headX: 0.72, headY: 0.88, xenon: false };
  }
  if (t === 'yukon') {
    return { single: false, frontZ: 2.46, headX: 0.74, headY: 0.94, xenon: true };
  }
  if (t === 'lambo') {
    return { single: false, frontZ: 2.36, headX: 0.70, headY: 0.70, xenon: true };
  }
  if (t === 'electric') {
    return { single: false, frontZ: 2.30, headX: 0.72, headY: 0.70, xenon: true };
  }
  if (t === 'rolls') {
    return { single: false, frontZ: 2.62, headX: 0.72, headY: 0.78, xenon: true };
  }
  if (t === 'bentley') {
    return { single: false, frontZ: 2.42, headX: 0.70, headY: 0.76, xenon: true };
  }
  if (t === 'saveiro') {
    return { single: false, frontZ: 2.26, headX: 0.62, headY: 0.50, xenon: true };
  }
  return { single: false, frontZ: 2.12, headX: 0.65, headY: 0.74, xenon: false };
}

function aimHeadlightSpot(sl, w, spec, lx, dist, intensity, angle) {
  const g = w.m;
  g.updateMatrixWorld();
  _hlOriginTmp.set(lx, spec.headY + 0.08, spec.frontZ + 0.12);
  g.localToWorld(_hlOriginTmp);
  _hlTargetTmp.set(lx * 0.65, spec.headY - 1.1, spec.frontZ + 20);
  g.localToWorld(_hlTargetTmp);

  sl.color.setHex(spec.xenon ? 0xe8f5ff : 0xfff3d4);
  sl.intensity = intensity;
  sl.distance = dist;
  sl.angle = angle;
  sl.position.copy(_hlOriginTmp);
  sl.target.position.copy(_hlTargetTmp);
  sl.target.updateMatrixWorld();
}

function isVehicleLightsOn(w, pv, SH, isCop) {
  if (!w || !w.m || w.bike || !w.m.visible) return false;
  if (Math.abs(w.roll || 0) >= 1.25) return false;
  if (w === pv && !(SH && SH.open)) return true;
  if (isCop) return !w.of;
  return !!w.npcDriven;
}

function cloneVehicleLightMat(mat, cache, bucket) {
  let kind = null;
  if (mat === hl) kind = 'hl';
  else if (mat === tailMat) kind = 'tail';
  else if (mat === peuGlow) kind = 'glow';
  else if (_nightFrontMats.indexOf(mat) >= 0) kind = 'nf';
  else if (_nightBackMats.indexOf(mat) >= 0) kind = 'nb';
  if (!kind) return mat;

  let cloned = cache.get(mat);
  if (!cloned) {
    cloned = mat.clone();
    if (kind === 'hl' || kind === 'tail' || kind === 'glow') {
      cloned.emissive.setRGB(0, 0, 0);
    } else {
      cloned.emissiveIntensity = 0;
    }
    cache.set(mat, cloned);
    if (kind === 'hl') bucket.hl.push(cloned);
    else if (kind === 'tail') bucket.tail.push(cloned);
    else if (kind === 'glow') bucket.glow.push(cloned);
    else if (kind === 'nf') bucket.nf.push(cloned);
    else if (kind === 'nb') bucket.nb.push(cloned);
  }
  return cloned;
}

function ensureVehicleLightMats(w) {
  if (!w || !w.m) return null;
  const childCount = w.m.children.length;
  if (w._hlMatsInit && w._hlChildCount === childCount) return w._hlMats;
  const bucket = w._hlMats || { hl: [], tail: [], glow: [], nf: [], nb: [] };
  const cache = new Map();
  w.m.traverse((obj) => {
    if (!obj.isMesh || !obj.material) return;
    if (Array.isArray(obj.material)) {
      let changed = false;
      for (let i = 0; i < obj.material.length; i++) {
        const cur = obj.material[i];
        const next = cloneVehicleLightMat(cur, cache, bucket);
        if (next !== cur) {
          obj.material[i] = next;
          changed = true;
        }
      }
      if (changed) obj.material = obj.material.slice();
    } else {
      const next = cloneVehicleLightMat(obj.material, cache, bucket);
      if (next !== obj.material) obj.material = next;
    }
  });
  w._hlMats = bucket;
  w._hlMatsInit = true;
  w._hlChildCount = childCount;
  return bucket;
}

function applyVehicleLightEmissive(w, amt) {
  const b = ensureVehicleLightMats(w);
  if (!b) return;
  for (let i = 0; i < b.hl.length; i++) {
    b.hl[i].emissive.setRGB(0.95 * amt, 0.92 * amt, 0.65 * amt);
  }
  for (let i = 0; i < b.tail.length; i++) {
    b.tail[i].emissive.setRGB(0.85 * amt, 0, 0);
  }
  for (let i = 0; i < b.glow.length; i++) {
    b.glow[i].emissive.setRGB(0.95 * amt, 0.95 * amt, 0.95 * amt);
  }
  for (let i = 0; i < b.nf.length; i++) {
    b.nf[i].emissiveIntensity = 0.95 * amt;
  }
  for (let i = 0; i < b.nb.length; i++) {
    b.nb[i].emissiveIntensity = 0.85 * amt;
  }
}

function updateVehicleLights() {
  const { G, P, SH, world, time } = GameState;
  const rawNight = time.night != null ? time.night : 0;
  const nightAmt = cl((rawNight - 0.08) / 0.92, 0, 1);
  const active = G.inside < 0 && nightAmt > 0.02;
  const pv = P.veh;

  /* Asegura que los materiales compartidos queden apagados (las ópticas se clonan por vehículo) */
  for (let i = 0; i < _nightFrontMats.length; i++) {
    if (_nightFrontMats[i].emissiveIntensity !== 0) _nightFrontMats[i].emissiveIntensity = 0;
  }
  for (let i = 0; i < _nightBackMats.length; i++) {
    if (_nightBackMats[i].emissiveIntensity !== 0) _nightBackMats[i].emissiveIntensity = 0;
  }
  if (tailMat.emissive.r !== 0 || tailMat.emissive.g !== 0 || tailMat.emissive.b !== 0) {
    tailMat.emissive.setRGB(0, 0, 0);
  }

  /* Ópticas emisivas individuales por vehículo */
  const syncList = (list, isCop) => {
    for (let i = 0; i < list.length; i++) {
      const w = list[i];
      if (!w || !w.m || w.bike) continue;
      const on = active && isVehicleLightsOn(w, pv, SH, isCop);
      const targetAmt = on ? nightAmt : 0;
      const needReinit = !w._hlMatsInit || w._hlChildCount !== w.m.children.length;
      if (needReinit || w._hlOn !== on || Math.abs((w._hlAmt || 0) - targetAmt) > 0.004) {
        applyVehicleLightEmissive(w, targetAmt);
        w._hlOn = on;
        w._hlAmt = targetAmt;
      }
    }
  };
  syncList(world.vehs, false);
  syncList(world.cops, true);

  if (!active) {
    for (let i = 0; i < CAR_SPOT_POOL.length; i++) {
      if (CAR_SPOT_POOL[i].intensity !== 0) CAR_SPOT_POOL[i].intensity = 0;
    }
    return;
  }

  const perf = !!GameState.O.perf;
  const maxSpotD2 = perf ? (44 * 44) : (64 * 64);
  const maxSpots = perf ? 2 : CAR_SPOT_POOL.length;
  let used = 0;

  if (pv && isVehicleLightsOn(pv, pv, SH, false)) {
    const spec = getVehicleHeadlightSpec(pv);
    if (spec) {
      if (spec.single) {
        if (used < maxSpots) {
          aimHeadlightSpot(CAR_SPOT_POOL[used++], pv, spec, 0, 48, 4.6 * nightAmt, Math.PI / 4.4);
        }
      } else if (used + 1 < maxSpots) {
        aimHeadlightSpot(CAR_SPOT_POOL[used++], pv, spec, -spec.headX, 58, 3.8 * nightAmt, Math.PI / 4.2);
        aimHeadlightSpot(CAR_SPOT_POOL[used++], pv, spec, spec.headX, 58, 3.8 * nightAmt, Math.PI / 4.2);
      } else if (used < maxSpots) {
        aimHeadlightSpot(CAR_SPOT_POOL[used++], pv, spec, 0, 56, 4.8 * nightAmt, Math.PI / 3.8);
      }
    }
  }

  if (used < maxSpots) {
    _vehSpotCands.length = 0;
    const collect = (list, isCop) => {
      for (let i = 0; i < list.length; i++) {
        const w = list[i];
        if (!w || w === pv) continue;
        if (!isVehicleLightsOn(w, pv, SH, isCop)) continue;
        const dx = w.x - P.x, dz = w.z - P.z;
        const d2 = dx * dx + dz * dz;
        if (d2 < maxSpotD2) _vehSpotCands.push({ w, d2 });
      }
    };
    collect(world.vehs, false);
    collect(world.cops, true);

    if (_vehSpotCands.length > 0) {
      _vehSpotCands.sort((a, b) => a.d2 - b.d2);
      for (let i = 0; i < _vehSpotCands.length && used < maxSpots; i++) {
        const { w, d2 } = _vehSpotCands[i];
        const spec = getVehicleHeadlightSpec(w);
        if (!spec) continue;
        if (!spec.single && d2 < 24 * 24 && used + 1 < maxSpots) {
          aimHeadlightSpot(CAR_SPOT_POOL[used++], w, spec, -spec.headX, 42, 3.1 * nightAmt, Math.PI / 4.3);
          aimHeadlightSpot(CAR_SPOT_POOL[used++], w, spec, spec.headX, 42, 3.1 * nightAmt, Math.PI / 4.3);
        } else {
          aimHeadlightSpot(CAR_SPOT_POOL[used++], w, spec, 0, 40, 3.6 * nightAmt, Math.PI / 3.9);
        }
      }
    }
  }

  for (let i = used; i < CAR_SPOT_POOL.length; i++) {
    if (CAR_SPOT_POOL[i].intensity !== 0) CAR_SPOT_POOL[i].intensity = 0;
  }
}

/* ---------- Update por frame (0 alocaciones por frame) ---------- */
export function updateEntities(dt) {
  _entFrame++;
  const { G, P, SH, SEAT, MV, input, runtime, world, time } = GameState;
  const fx = GameState.fx || (GameState.fx = {});
  const pm = runtime.pm;
  const v = P.veh;
  const sit = !!(v && !SH.open);
  const out2 = G.inside < 0;
  const perf = !!GameState.O.perf;

  /* Decaimiento de flash de daño y cooldown de arma vacía */
  if (fx.dmgFlash > 0) fx.dmgFlash = Math.max(0, fx.dmgFlash - dt * 2.2);
  if (_emptyGunCd > 0) _emptyGunCd = Math.max(0, _emptyGunCd - dt);

  /* Fogonazo breve */
  if (muzzleT > 0) {
    muzzleT -= dt;
    if (muzzleT <= 0) {
      muzzleSprite.visible = false;
    } else if (P.cur) {
      getWeaponMuzzleWorldPos(_muzzlePos, Math.sin(P.a), Math.cos(P.a));
      muzzleSprite.position.copy(_muzzlePos);
    }
  }

  /* Chispas / partículas de impacto y derrape (actualizan incluso en hitstop) */
  if (sparksHadActive) {
    let anySpark = false;
    for (let i = 0; i < MAX_SPARKS; i++) {
      if (SP_LIFE[i] > 0) {
        SP_LIFE[i] -= dt;
        const o = i * 3;
        SP_POS[o] += SP_VEL[o] * dt;
        SP_POS[o + 1] += SP_VEL[o + 1] * dt;
        SP_POS[o + 2] += SP_VEL[o + 2] * dt;
        SP_VEL[o + 1] -= 14 * dt;
        if (SP_POS[o + 1] < 0.08) { SP_POS[o + 1] = 0.08; SP_VEL[o + 1] *= -0.3; }
        anySpark = true;
      } else if (SP_POS[i * 3 + 1] !== -90) {
        SP_POS[i * 3 + 1] = -90;
        anySpark = true;
      }
    }
    spGeo.attributes.position.needsUpdate = true;
    sparksHadActive = anySpark;
    spPts.visible = anySpark;
  }

  if (redHadActive) {
    let anyRed = false;
    for (let i = 0; i < MAX_RED_FX; i++) {
      if (RED_LIFE[i] > 0) {
        RED_LIFE[i] -= dt;
        const o = i * 3;
        RED_POS[o] += RED_VEL[o] * dt;
        RED_POS[o + 1] += RED_VEL[o + 1] * dt;
        RED_POS[o + 2] += RED_VEL[o + 2] * dt;
        RED_VEL[o + 1] -= 15 * dt;
        if (RED_POS[o + 1] < 0.08) { RED_POS[o + 1] = 0.08; RED_VEL[o + 1] *= -0.22; }
        anyRed = true;
      } else if (RED_POS[i * 3 + 1] !== -90) {
        RED_POS[i * 3 + 1] = -90;
        anyRed = true;
      }
    }
    redGeo.attributes.position.needsUpdate = true;
    redHadActive = anyRed;
    redPts.visible = anyRed;
  }

  /* Durante hitstop, congelar animaciones/AI pero mantener FX activos */
  if (fx._inHitstop) return;

  /* Simulación de físicas Ragdoll para jugador y todos los NPCs */
  RagdollSystem.update(dt);
  if (P.ragdollImmunity > 0) P.ragdollImmunity = Math.max(0, P.ragdollImmunity - dt);
  if (pm && RagdollSystem.isActive(pm)) {
    P.ragdollT = Math.max(0.05, (P.ragdollT || 0) - dt);
  } else if (P.ragdollT > 0) {
    P.ragdollT = 0;
  }

  runtime.gcd = Math.max(0, runtime.gcd - dt);
  P.sp = Math.max(0, P.sp - dt);
  W2.visible = out2;

  /* Motor balístico 3D (balas en vuelo, impactos, casquillos, humo/fuego vehicular y recoil) */
  updateBallistics(dt);

  /* Retícula 3D exacta al crosshair + asalto a recepcionista + fuego continuo */
  const gunReady = !!P.cur && !P.veh && !SH.open && !G.busy && !runtime.mOpen;
  fx.reticle = gunReady;
  if (gunReady) {
    const g = GUN[P.cur];
    const aimState = updateCrosshairAim(g ? Math.max(g.r + 30, 100) : 80);
    fx.reticleLock = !!aimState.aimHasLock;
    /* Apuntar con crosshair real 3D a la recepcionista de la concesionaria (~1s -> levanta manos y bajan los 4 cilindros) */
    const rec = G.inside < 0 && worldRefs.dealership ? worldRefs.dealership.receptionist : null;
    if (rec && !rec.handsUp && !rec.shot) {
      const aimingAtRec = aimState.aimTargetKind === 'receptionist' && aimState.aimDist < 17;
      if (aimingAtRec) {
        rec.aimT += dt;
        if (rec.aimT >= 0.95) {
          rec.handsUp = true;
          GameState.dealership.robbed = 1;
          GameState.dealership.alarmT = 12;
          GameState.hooks?.lowerDealershipPad?.('all');
          _snd('alarm');
          _snd('hydraulic');
          _say('🚨 ¡Asalto a la concesionaria! La recepcionista levantó las manos y bajó los 4 cilindros.');
          reportCrime(2, 2, 'Asalto a la concesionaria');
        }
      } else if (rec.aimT > 0) {
        rec.aimT = Math.max(0, rec.aimT - dt * 1.5);
      }
    }
    if (input.firing) {
      shoot();
    }
  } else {
    fx.reticleLock = false;
    const rec = worldRefs.dealership ? worldRefs.dealership.receptionist : null;
    if (rec && rec.aimT > 0) rec.aimT = Math.max(0, rec.aimT - dt * 1.5);
  }

  /* Eventos diarios de partido */
  if (isMatchDay() && !MV.ann && time.T >= 9) {
    MV.ann = 1;
    _sms('Club Nacional', '⚽ Hoy es el clásico: Nacional vs Peñarol a las 17:00. Entrada $1000.');
  }
  if (isMatchDay() && !MV.done && time.T >= 18.5) {
    MV.done = 1;
    if (MV.nn !== MV.np) {
      runtime.fw = { team: MV.nn > MV.np ? 'na' : 'pe', day: time.dayN };
      _sms('Resultado', 'Final: Nacional ' + MV.nn + ' - ' + MV.np + ' Peñarol. ' + (MV.nn > MV.np ? '¡Gana Nacional!' : '¡Gana Peñarol!'));
    } else {
      _sms('Resultado', 'Final: empate ' + MV.nn + ' a ' + MV.np);
    }
    if (G.inside === 4) {
      GameState.hooks?.onWhistle?.();
      SEAT.on = 0;
      after(4, () => G.inside === 4 && out());
    }
  }

  /* Luces automáticas de vehículos de noche (por vehículo: jugador o NPC) */
  updateVehicleLights();
  if (runtime.yk && P.veh === runtime.yk && !runtime.yk.seen) {
    runtime.yk.seen = 1;
    runtime.yk.hid = 0;
    _say('🖤 ¡Arrancaste la Black SUV en la Concesionaria Mercedes!');
  }
  if (runtime.ev && P.veh === runtime.ev && !runtime.ev.seen) {
    runtime.ev.seen = 1;
    _say('⚡ ¡Arrancaste el Superauto Eléctrico!');
  }

  /* Crimen, Wanted y policía */
  crime(dt);

  /* Trazadores (pool) */
  const TR = world.TR;
  for (let i = TR.length - 1; i >= 0; i--) {
    TR[i].t -= dt;
    if (TR[i].t < 0) { releaseTracer(TR[i].m); TR.splice(i, 1); }
  }

  /* Peatones + ragdoll + emociones + atropellos con hitstop */
  const npcs = world.npcs;
  const maxNpcD = perf ? 78 : 130;
  const maxNpcD2 = maxNpcD * maxNpcD;
  for (let i = 0; i < npcs.length; i++) {
    const n = npcs[i];
    const g = onSlab(n.x, n.z);
    const dxN = n.x - P.x, dzN = n.z - P.z;
    const dSq = dxN * dxN + dzN * dzN;
    const nVis = (n.arr > 0 || (n._mansionBoss && n.dead && GameState.mansion.hasDoorKey))
      ? false
      : (dSq < maxNpcD2 && (dSq < 400 || FrustumCull.intersects(n.x, g + 1.0, n.z, 1.4)));
    if (n.m.visible !== nVis) n.m.visible = nVis;
    const step = nVis ? animStep(i, dSq, perf) : 0;

    if (n.dn > 0 || RagdollSystem.isActive(n.m)) {
      if (!n.dead) n.dn = Math.max(0, n.dn - dt);
      if (RagdollSystem.isActive(n.m)) {
        const pPos = RagdollSystem.getPelvisPos(n.m);
        n.x = cl(pPos.x, -188, 188);
        n.z = cl(pPos.z, -188, 188);
      }
      if (n._mansionBoss && n.dead && n.lb) n.lb.visible = false;
    } else if (n._mansionBoss) {
      if (n.dead) {
        n.m.visible = false;
        if (n.lb) n.lb.visible = false;
        continue;
      }
      n.m.rotation.x = 0;
      n.atkCd = Math.max(0, (n.atkCd || 0) - dt);
      if (n.punchT > 0) n.punchT = Math.max(0, n.punchT - dt);
      const dp = Math.sqrt(dSq);
      let mv = false;
      if (n.aggro && !P.veh && out2 && dp < 28) {
        const ang = Math.atan2(P.x - n.x, P.z - n.z);
        n.m.rotation.y = ang;
        if (dp > 1.02 && !(n.punchT > 0)) {
          n.x = cl(n.x + Math.sin(ang) * 3.95 * dt, -135, -104);
          n.z = cl(n.z + Math.cos(ang) * 3.95 * dt, 56, 87);
          hit(n, 0.5);
          mv = true;
        } else if (dp <= 1.45 && n.atkCd <= 0 && !(n.punchT > 0)) {
          n.atkCd = 1.05;
          n.punchT = 0.46;
          n.punchSide = n.punchSide ? 0 : 1;
          n._punchPending = true;
          n._punchPrevValid = false;
        }
      } else {
        n.ang = (n.ang || 0) + dt * 0.45;
        const tx = n.hx + Math.cos(n.ang) * 4.2;
        const tz = n.hz + Math.sin(n.ang) * 4.2;
        const dx = tx - n.x, dz = tz - n.z, d = Math.hypot(dx, dz);
        if (d > 0.15) {
          n.x += (dx / d) * 1.45 * dt;
          n.z += (dz / d) * 1.45 * dt;
          hit(n, 0.5);
          n.m.rotation.y = Math.atan2(dx, dz);
          mv = true;
        }
      }
      n.ph += dt * (mv ? (n.aggro ? 9.5 : 5.6) : 0);
      const bg = onSlab(n.x, n.z);
      n.m.position.set(n.x, bg, n.z);
      if (n.punchT > 0) {
        const bu = 1 - n.punchT / 0.46;
        _punchParams.u = bu;
        _punchParams.side = n.punchSide || 0;
        _punchParams.isMoving = false;
        _punchParams.pitch = 0;
        animateHumanoid(n.m, 'punch', _punchParams, dt);
        stepEnemyFistHit(n, n.m, bu, n.punchSide || 0, 11.2, 2.8, 1.45, 10, null);
      } else if (step) {
        if (mv) {
          _runParams.ph = n.ph; _runParams.speed = n.aggro ? 4.5 : 1.6; _runParams.lockArmR = false;
          animateHumanoid(n.m, n.aggro ? 'run' : 'walk', _runParams, dt * step);
        } else {
          _idleParams.noArm = false; _idleParams.lockArmR = false; _idleParams.onPuff = null;
          animateHumanoid(n.m, 'idle', _idleParams, dt * step);
        }
      }
      if (n.lb) {
        n.lb.position.set(n.x, bg + 3.0 * PERSON_SCALE, n.z);
        n.lb.visible = dSq < 4225;
      }
    } else if (n.th || n.arr > 0) {
      thief(n, dt);
    } else {
      n.m.rotation.x = 0;
      n.ph += dt * 5.8;
      let old = n.ax ? n.z : n.x;
      let p = old + n.dir * 1.5 * dt;
      const nx = n.ax ? n.x : p, nz = n.ax ? p : n.z;
      if (Math.abs(p) > 188 || (nx > 98 && nz > 98)) {
        n.dir *= -1;
        p = old;
        if (n.x > 98 && n.z > 98) { if (n.ax) n.z = 97; else n.x = 97; p = 97; }
      } else {
        const u = ((p - O) % P_ + P_) % P_;
        const uo = ((old - O) % P_ + P_) % P_;
        for (let si = 0; si < 2; si++) {
          const c = SIDEWALK_OFFS[si];
          if ((uo - c) * (u - c) < 0 && Math.abs(u - uo) < 2 && Math.random() < 0.4) {
            p = old - uo + c;
            if (n.ax) { n.z = p; n.ax = 0; } else { n.x = p; n.ax = 1; }
            n.dir = pick([-1, 1]);
            old = null;
            break;
          }
        }
      }
      if (old !== null) { if (n.ax) n.z = p; else n.x = p; }
      n.m.rotation.y = n.ax ? (n.dir > 0 ? 0 : Math.PI) : (n.dir > 0 ? Math.PI / 2 : -Math.PI / 2);
      if (step) {
        _walkParams.ph = n.ph; _walkParams.speed = 1.8; _walkParams.lockArmR = false;
        animateHumanoid(n.m, 'walk', _walkParams, dt * step);
      }
      n.m.position.set(n.x, g, n.z);
    }
    if (v && !(n.arr > 0)) {
      const vSpd = Math.hypot(v.vx || 0, v.vz || 0);
      if (vSpd > 4 && Math.hypot(n.x - v.x, n.z - v.z) < v.r + 0.6) {
        const wasDown = n.dn > 0;
        hurt(n, (v.vx || Math.sin(v.a) * v.v) * 0.95, (v.vz || Math.cos(v.a) * v.v) * 0.95, true, 100, { fromCar: true });
        if (!wasDown) {
          fx.hitstop = Math.max(fx.hitstop || 0, 0.055);
          fx.shake = Math.min(1, (fx.shake || 0) + cl(vSpd / 28, 0.16, 0.5));
          GameState.hooks?.onCrash?.(vSpd * 0.55);
          spawnSparks(n.x, onSlab(n.x, n.z) + 0.85 * PERSON_SCALE, n.z, 16, NPC_CRASH_SPARK_COL);
        }
      }
    }
    if (((_entFrame + i) & 3) === 0 && (!perf || dSq < 625)) {
      mood(n, dt * 4);
    }
  }

  /* Brazos, idle y equipamiento del jugador (fricción normalizada por dt) */
  if (pm) {
    const pRag = RagdollSystem.isActive(pm);
    const showGun = !!P.cur && !sit && !pRag;
    pm.gun.visible = showGun;
    if (pm.gunSlots) {
      let activeLoaded = false;
      for (const k of ['pist', 'esc', 'smg', 'ak']) {
        const slot = pm.gunSlots[k];
        const isCur = showGun && P.cur === k;
        slot.visible = isCur;
        if (k === 'ak' || k === 'esc') {
          slot.position.copy(AK_SLOT_BASE_POS);
          slot.quaternion.copy(AK_SLOT_BASE_QUAT);
        } else {
          slot.position.set(0, 0, 0);
          slot.quaternion.identity();
        }
        if (isCur && slot.userData.loaded) activeLoaded = true;
      }
      if (pm.gunFallback) pm.gunFallback.visible = showGun && !activeLoaded;
    }
    const keys = input.keys;
    const mvg = Math.abs(input.jx) + Math.abs(input.jy) > 0.15 || keys.KeyW || keys.KeyA || keys.KeyS || keys.KeyD || keys.ArrowUp || keys.ArrowDown || keys.ArrowLeft || keys.ArrowRight;
    if (P.cur && P.hold !== P.cur) { P.hold = P.cur; runtime.eqT = 0.4; }
    if (!P.cur && GUN[P.hold]) P.hold = 'fist';
    if (P.hold === 'palanca' && !(P.inv.palanca > 0) && !(runtime.palancaSmokeT > 0)) P.hold = 'fist';
    if (!sit && !SEAT.on && !pRag && !P.enteringVeh) {
      const lockL = !!P.cur;
      const lockR = !!(P.cur === 'esc' || P.cur === 'ak' || runtime.eqT > 0 || runtime.phO || P.pc > 0 || runtime.palancaSmokeT > 0);
      if (!mvg && P.pc <= 0 && !(P._landT > 0) && !(P._pivotT > 0) && Math.hypot(P.vx || 0, P.vz || 0) <= 0.25 && P.y <= onSlab(P.x, P.z) + 0.08) {
        idle(pm, dt, false, lockL, lockR);
      } else if (Math.abs(P._turnAnim || 0) < 0.05 && !(P._pivotT > 0)) {
        pm.hg.rotation.y *= Math.exp(-13 * dt);
      }
      const wantAimPose = !!(P.cur && input.aiming && !SH.open && !G.busy && !runtime.mOpen && !runtime.phO);
      _aimPoseT += ((wantAimPose ? 1 : 0) - _aimPoseT) * (1 - Math.exp(-14 * dt));
      if (_aimPoseT < 1e-4) _aimPoseT = 0;
      const b = pm.rig.bones;
      if (P.cur) {
        const aT = _aimPoseT;
        const aimPitch = (input.fp || aT > 0.01 || input.firing || P.pc > 0) ? cl(input.camPitch || 0, -0.55, 0.72) : 0;
        const lr = (a, b_) => a + (b_ - a) * aT;
        if (P.cur === 'esc' || P.cur === 'ak') {
          /* Escopeta / AK-47: al apuntar, codo más flexionado para apoyar la culata en el hombro derecho y alinear la mira */
          const fpAk = !!(input.fp && P.cur === 'ak');
          b.upperArmL.rotation.set(lr(-0.82, fpAk ? -0.76 : -0.62) - aimPitch * (fpAk ? 0.90 : 0.85), lr(0.14, fpAk ? 0.24 : 0.0), lr(-0.08, fpAk ? -0.22 : 0.02));
          b.lowerArmL.rotation.set(lr(-0.76, -1.76), 0, lr(0, 0.02));
          b.handL.rotation.set(lr(0, 0.81), 0, lr(0, -0.16));
          b.upperArmR.rotation.set(lr(-1.18, fpAk ? -1.52 : -1.38) - aimPitch * (fpAk ? 0.90 : 0.85), lr(-0.62, 0.0), lr(0.16, fpAk ? -0.58 : -0.64));
          b.lowerArmR.rotation.set(lr(-0.34, -0.26), lr(-0.28, 0), lr(0, -0.26));
          b.handR.rotation.set(0, 0, 0);
        } else if (P.cur === 'smg') {
          /* Uzi Silenciada: al apuntar, codo flexionado acercando la culata al hombro derecho */
          const baseYaw = input.fp ? 0.14 : 0.04;
          b.upperArmL.rotation.set(lr(-1.42, -0.58) - aimPitch * 0.90, lr(baseYaw, 0.0), lr(0, 0.04));
          b.lowerArmL.rotation.set(lr(-0.18, -1.78), 0, lr(0, 0.04));
          b.handL.rotation.set(lr(0, 0.79), 0, lr(0, -0.06));
        } else {
          /* Glock: al apuntar, codo más flexionado acercando el arma a la línea de mira */
          const baseYaw = input.fp ? 0.14 : 0.04;
          b.upperArmL.rotation.set(lr(-1.42, -0.82) - aimPitch * 0.90, lr(baseYaw, 0.0), lr(0, 0.05));
          b.lowerArmL.rotation.set(lr(-0.18, -1.32), 0, lr(0, 0.05));
          b.handL.rotation.set(lr(0, 0.57), 0, lr(0, -0.08));
        }
        if (aT > 0) {
          /* Inclinar cabeza y cuello hacia la derecha (+Z en rig orientado a +Z) para mirar por la mira */
          const invA = 1 - aT;
          b.neck.rotation.x = b.neck.rotation.x * invA + (0.07 - aimPitch * 0.35) * aT;
          b.neck.rotation.y = b.neck.rotation.y * invA;
          b.neck.rotation.z = b.neck.rotation.z * invA + 0.14 * aT;
          b.head.rotation.x = b.head.rotation.x * invA + (0.06 - aimPitch * 0.45) * aT;
          b.head.rotation.y = b.head.rotation.y * invA;
          b.head.rotation.z = b.head.rotation.z * invA + 0.22 * aT;
        } else {
          const headResetK = Math.exp(-14 * dt);
          if (Math.abs(b.neck.rotation.z) > 1e-4) b.neck.rotation.z *= headResetK;
          if (Math.abs(b.head.rotation.z) > 1e-4) b.head.rotation.z *= headResetK;
        }
        if (_recoilWeapon !== P.cur) {
          resetWeaponRecoil(pm);
          _recoilWeapon = P.cur;
        }
        /* Primera persona + AK-47 Silenciada: alinear la mira de hierro (alza trasera y guión) con el centro de cámara antes del retroceso */
        const fpAds = !!(input.fp && P.cur === 'ak' && aT > 0 && pm.gun && pm.gunSlots && pm.gunSlots.ak && runtime.fpCamReady && runtime.fpCamPos && runtime.fpCamDir);
        if (fpAds) {
          const akSlot = pm.gunSlots.ak;
          pm.updateMatrixWorld(true);
          _akZAxis.copy(runtime.fpCamDir).normalize();
          _akXAxis.crossVectors(_akWorldUp, _akZAxis).normalize();
          _akYAxis.crossVectors(_akZAxis, _akXAxis).normalize();
          _akBasis.makeBasis(_akXAxis, _akYAxis, _akZAxis);
          _akWorldQuat.setFromRotationMatrix(_akBasis);
          const pScale = pm.scale.x || PERSON_SCALE;
          _akWorldPos.copy(runtime.fpCamPos)
            .addScaledVector(_akYAxis, -AK_FP_SIGHT_Y * pScale)
            .addScaledVector(_akZAxis, -AK_FP_CAM_Z * pScale);
          _akGunInv.copy(pm.gun.matrixWorld).invert();
          _akAdsLocalPos.copy(_akWorldPos).applyMatrix4(_akGunInv);
          pm.gun.getWorldQuaternion(_akGunWorldQuat);
          _akAdsLocalQuat.copy(_akGunWorldQuat).invert().multiply(_akWorldQuat);
          const sT = aT * aT * (3 - 2 * aT);
          akSlot.position.copy(AK_SLOT_BASE_POS).lerp(_akAdsLocalPos, sT);
          akSlot.quaternion.copy(AK_SLOT_BASE_QUAT).slerp(_akAdsLocalQuat, sT);
        }
        stepWeaponRecoil(pm, P.cur, dt, {
          slot: pm.gunSlots ? pm.gunSlots[P.cur] : null,
          fpAds,
          aiming: !!input.aiming
        });
      } else {
        resetWeaponRecoil(pm);
        _recoilWeapon = null;
        const wantGuard = !!(P.hold === 'fist' && input.aiming && !(P.pc > 0) && !SH.open && !G.busy && !runtime.mOpen && !runtime.phO && !(runtime.eqT > 0));
        _guardPoseT += ((wantGuard ? 1 : 0) - _guardPoseT) * (1 - Math.exp(-16 * dt));
        if (_guardPoseT < 1e-4) _guardPoseT = 0;
        if (_guardPoseT > 0 && !(P.pc > 0)) {
          const movingNow = mvg || Math.hypot(P.vx || 0, P.vz || 0) > 0.35;
          applyBoxingGuard(pm, _guardPoseT, input.camPitch || 0, time.elapsed || 0, movingNow);
        }
        const headResetK = Math.exp(-14 * dt);
        if (Math.abs(b.neck.rotation.z) > 1e-4) b.neck.rotation.z *= headResetK;
        if (Math.abs(b.head.rotation.z) > 1e-4) b.head.rotation.z *= headResetK;
      }
    } else {
      resetWeaponRecoil(pm);
      _recoilWeapon = null;
      _aimPoseT = 0;
      _guardPoseT = 0;
    }
    if (runtime.batM) runtime.batM.visible = P.hold === 'bate' && !sit && !pRag;
    if (runtime.phM) runtime.phM.visible = (P.hold === 'cel' || runtime.phO) && !sit && !pRag;
    if (runtime.palancaM) runtime.palancaM.visible = (P.hold === 'palanca' || runtime.palancaSmokeT > 0) && !sit && !pRag;
    if (runtime.phO && !sit && !pRag && P.hold === 'fist' && P.pc <= 0) {
      pm.rig.bones.upperArmR.rotation.x = -1.15;
      pm.rig.bones.lowerArmR.rotation.x = -0.85;
    }
    if (runtime.palancaSmokeT > 0) {
      runtime.palancaSmokeT = Math.max(0, runtime.palancaSmokeT - dt);
      if (!sit && !pRag) {
        const b = pm.rig.bones;
        b.upperArmR.rotation.set(-1.65, -0.25, 0.35);
        b.lowerArmR.rotation.set(-1.35, 0, 0);
        if (Math.random() < dt * 12) puff(pm);
      }
      if (runtime.palancaSmokeT <= 0) {
        P.hold = P.inv.palanca > 0 ? 'palanca' : 'fist';
        P.cur = null;
        const door = GameState.world.palancaDoor;
        const fadeFn = GameState.hooks?.fade;
        const enterFn = GameState.hooks?.enterRoomInstant;
        if (fadeFn && enterFn && door) {
          fadeFn(() => {
            GameState.hooks?.stopPlayerRagdoll?.();
            SEAT.on = 0;
            P.enteringVeh = null;
            if (P.veh) {
              P.veh.v = 0;
              P.veh.wl = 0;
              P.veh = null;
              if (runtime.pm) runtime.pm.visible = true;
            }
            P.hold = 'fist';
            P.cur = null;
            enterFn(
              {
                x: door.outX,
                z: door.outZ,
                i: 10,
                n: 'Otro Plano',
                outX: door.outX,
                outZ: door.outZ,
                outA: door.outA
              },
              { x: 3600, z: 2000, a: Math.PI }
            );
            _say('😶‍🌫️ Te desmayaste... apareciste en otro plano');
          });
        }
      }
    }
    if (runtime.eqT > 0) {
      runtime.eqT -= dt;
      if (!sit && !pRag) {
        const eqArm = P.cur ? pm.rig.bones.upperArmL : pm.rig.bones.upperArmR;
        const eqFore = P.cur ? pm.rig.bones.lowerArmL : pm.rig.bones.lowerArmR;
        eqArm.rotation.x = -2.2 * Math.sin(Math.PI * (1 - runtime.eqT / 0.4));
        eqFore.rotation.x = -0.4;
      }
    }
    punchAnim(dt);
  }
  updatePalancaDealer(dt);
  updateArmory(dt);
  updateZombiePlane(dt);

  /* Llave dorada de la Mansión soltada por El Reja en la plaza */
  const kd = runtime.mansionKeyDrop;
  if (kd && kd.active && out2) {
    kd.spin = (kd.spin || 0) + dt * 3.0;
    kd.m.rotation.y = kd.spin;
    if (kd.pickupCd > 0) kd.pickupCd = Math.max(0, kd.pickupCd - dt);
    if (!kd.landed) {
      kd.vy -= 15 * dt;
      kd.x += kd.vx * dt;
      kd.z += kd.vz * dt;
      kd.y += kd.vy * dt;
      hit(kd, 0.35);
      const gy = onSlab(kd.x, kd.z) + 0.55;
      if (kd.y <= gy) {
        kd.y = gy;
        if (Math.abs(kd.vy) > 1.5) {
          kd.vy = -kd.vy * 0.42;
          kd.vx *= 0.45;
          kd.vz *= 0.45;
          spawnSparks(kd.x, gy, kd.z, 6, 0xffd54a);
        } else {
          kd.vy = 0;
          kd.vx = 0;
          kd.vz = 0;
          kd.landed = 1;
        }
      }
      kd.m.position.set(kd.x, kd.y, kd.z);
      if (kd.lb) kd.lb.position.set(kd.x, kd.y + 1.15, kd.z);
    } else {
      const groundY = onSlab(kd.x, kd.z) + 0.55;
      const bob = Math.sin(time.last * 0.004) * 0.14;
      kd.m.position.set(kd.x, groundY + 0.22 + bob, kd.z);
      if (kd.lb) kd.lb.position.set(kd.x, groundY + 1.35 + bob * 0.5, kd.z);
      if (!v && kd.pickupCd <= 0 && Math.hypot(kd.x - P.x, kd.z - P.z) < 1.15) {
        pickupMansionDoorKey();
      }
    }
  }

  /* Billetes (pool) */
  const cashes = world.cashes;
  for (let i = cashes.length - 1; i >= 0; i--) {
    const c = cashes[i];
    c.m.rotation.y += dt * 3;
    if (Math.hypot(c.x - P.x, c.z - P.z) < (v ? v.r + 2.2 : 2.6)) {
      P.money += c.v;
      releaseCash(c.m);
      cashes.splice(i, 1);
      _say('+$' + c.v);
    }
  }

  /* Peugeot deportivo de NPC recorriendo todo el mapa + BMX NPC en Explanada/Plaza */
  if (runtime.npcPeugeot) stepNpcPeugeot(runtime.npcPeugeot, dt);
  if (runtime.npcBmx) stepNpcBmx(runtime.npcBmx, dt);

  /* Exterior: gatos, turros, humo */
  if (out2) {
    catTick(dt);
    for (let i = 0; i < world.TUR.length; i++) {
      const tr_ = world.TUR[i];
      const d = Math.hypot(tr_.x - P.x, tr_.z - P.z);
      let anyDown = false;
      for (let j = 0; j < tr_.ps.length; j++) {
        if (tr_.ps[j].dn > 0) { anyDown = true; break; }
      }
      if (d < 80 || tr_.ang > 0 || anyDown) {
        turTick(tr_, dt);
      } else {
        for (let j = 0; j < tr_.ps.length; j++) {
          if (tr_.ps[j].visible) tr_.ps[j].visible = false;
        }
      }
      if (d < 5 && !tr_.said) { tr_.said = 1; _say('🛵 Turros: ¿Qué mirás, loco?'); }
      if (d > 25) tr_.said = 0;
    }
    if (smokeHadActive) {
      let anySmoke = false;
      const tSec = time.last * 0.001;
      for (let i = 0; i < 80; i++) {
        if (SL[i] > 0) {
          SL[i] -= dt;
          SM[i * 3 + 1] += dt * 0.8;
          SM[i * 3] += Math.sin(i + tSec) * dt * 0.2;
          anySmoke = true;
        } else if (SM[i * 3 + 1] !== -50) {
          SM[i * 3 + 1] = -50;
          anySmoke = true;
        }
      }
      smg.attributes.position.needsUpdate = true;
      smokeHadActive = anySmoke;
      smp.visible = anySmoke;
    }
  }

  /* Cohetes post-clásico */
  const fw = runtime.fw;
  fwTick(dt, fw && fw.day === time.dayN && time.T >= 19.5 && out2
    ? (fw.team === 'na' ? [0xff2222, 0x2a62ff, 0xffffff] : [0xffd600, 0xffc107, 0xffee58])
    : null);

  /* Estadio + hooks onCrowd / onWhistle */
  const inStad = G.inside === 4;
  if (inStad !== _wasInStadium) {
    _wasInStadium = inStad;
    GameState.hooks?.onCrowd?.(inStad);
    if (inStad && isMatchDay() && time.T >= 17 && time.T < 18.5) {
      GameState.hooks?.onWhistle?.();
    }
  }
  if (inStad) {
    stadTick(dt);
    if (SEAT.on && pm) {
      P.x = SEAT.x; P.z = SZ0 + 18.1;
      pm.position.set(P.x, SEAT.y, P.z);
      pm.rotation.set(0, Math.PI, 0);
      animateHumanoid(pm, 'sit_stadium', { cheer: runtime.gt > 0, time: time.last * 0.001 }, dt);
    }
  }

  /* Desmayo si HP <= 0 con guardia contra re-entrada (fx.fainting) y hook onFaint */
  if (P.hp <= 0 && !fx.fainting) {
    fx.fainting = true;
    if (pm && !P.veh && !RagdollSystem.isActive(pm)) {
      ragdollPlayer(-Math.sin(P.a) * 2.5, 1.8, -Math.cos(P.a) * 2.5, 'chest', 99, true);
    }
    const doRespawn = () => {
      stopPlayerRagdoll();
      clearWanted(true);
      _onPlayerFaint();
      fx.fainting = false;
    };
    if (GameState.hooks?.onFaint) {
      GameState.hooks.onFaint(doRespawn);
    } else {
      doRespawn();
    }
  }

  /* Blob-shadows InstancedMesh (ítem 2.4) */
  if (out2) {
    BlobShadows.begin();
    const pShadow = (pm && RagdollSystem.isActive(pm) ? 1.55 : 1.0) * PERSON_SCALE;
    const nShadow = 0.95 * PERSON_SCALE;
    const maxBlobD = perf ? 45 : (R.shadowMap.enabled ? 45 : 70);
    const maxBlobD2 = maxBlobD * maxBlobD;
    if (!P.veh && pm && pm.visible) BlobShadows.add(P.x, onSlab(P.x, P.z), P.z, pShadow, pShadow);
    for (let i = 0; i < world.vehs.length; i++) {
      const w = world.vehs[i];
      if (!w.m.visible) continue;
      const dxB = w.x - P.x, dzB = w.z - P.z;
      if (dxB * dxB + dzB * dzB > maxBlobD2) continue;
      const sx = w.type === 'bus' ? 3.0 : w.type === 'truck' ? 2.6 : w.type === 'yukon' ? 2.8 : (w.type === 'electric' || w.type === 'lambo' || w.type === 'rolls') ? 2.6 : w.type === 'saveiro' ? 2.2 : w.bike ? 0.6 : w.type === 'moto' ? 1.0 : 2.4;
      const sz = w.type === 'bus' ? 10.8 : w.type === 'truck' ? 5.6 : w.type === 'yukon' ? 5.6 : w.type === 'rolls' ? 5.4 : (w.type === 'electric' || w.type === 'lambo' || w.type === 'saveiro') ? 4.8 : w.bike ? 1.3 : w.type === 'moto' ? 2.1 : 4.6;
      BlobShadows.add(w.x, (w._vy != null ? w._vy : onSlab(w.x, w.z)) + (w._liftY || 0), w.z, sx, sz, w.a);
    }
    for (let i = 0; i < world.cops.length; i++) {
      const c = world.cops[i];
      if (c.m.visible) BlobShadows.add(c.x, c._vy != null ? c._vy : onSlab(c.x, c.z), c.z, 2.4, 4.6, c.a);
      if (c.of && c.of.m.visible) BlobShadows.add(c.of.x, c.of.m.position.y, c.of.z, nShadow, nShadow);
    }
    for (let i = 0; i < npcs.length; i++) {
      const n = npcs[i];
      if (!n.m.visible) continue;
      const dxB = n.x - P.x, dzB = n.z - P.z;
      if (dxB * dxB + dzB * dzB < maxBlobD2) {
        BlobShadows.add(n.x, n.m.position.y, n.z, nShadow, nShadow);
      }
    }
    for (let i = 0; i < world.TUR.length; i++) {
      const tr_ = world.TUR[i];
      const dxB = tr_.x - P.x, dzB = tr_.z - P.z;
      if (dxB * dxB + dzB * dzB < maxBlobD2) {
        for (let j = 0; j < tr_.ps.length; j++) {
          if (!tr_.ps[j].visible) continue;
          const p_ = tr_.ps[j].position;
          BlobShadows.add(p_.x, p_.y, p_.z, nShadow, nShadow);
        }
      }
    }
    BlobShadows.commit();
  } else {
    BlobShadows.begin();
    BlobShadows.commit();
  }
}