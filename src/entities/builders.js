/* ===== src/entities/builders.js — Builders básicos, rigs de ruedas/puertas, merge de GLB y LOD de vehículos ===== */
import { GameState, cl } from '../state.js';
import { M, UNIT_BOX, UNIT_CYL, WORLD_ROOT, hl, markShared, peuGlow, tailMat } from '../graphics.js';
import { createHumanoid, setShirtColor } from '../humanoid.js';
import { _nightBackMats, _nightFrontMats } from './shared.js';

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

export function rigWheelObjects(w, entries) {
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

export function splitMeshByPredicate(mesh, w, classifyFn) {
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

export function optimizeGlbMeshes(rootGroup, mergeSolidColors = true) {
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

export function rigMergedFourWheelGlb(w, radiusHint = 0.355) {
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
export function wrapLowPoly(g) {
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

export function attachGlbDetail(g, glb, keepYHigh = 1.52, keepYLow = 1.8, doorClips = null) {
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

export function setVehicleShadowFlag(w, on) {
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

export function updateVehicleDetailHook(w, dist, isPlayer) {
  const g = w.m;
  if (!g || !g._glb) return;
  const th = vehicleDetailRange(w) + (g._detailMode === 'high' ? 4 : 0);
  setVehicleDetail(g, isPlayer || dist < th);
}
