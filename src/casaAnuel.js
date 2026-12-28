/* ===== src/casaAnuel.js — Casa de Anuel (mansión 3D Blender PBR + cerca de alambre perimetral estilo circuito off-road) =====
 * Basado fielmente en plano_casa_de_anuel_2026-12-28.json:
 *  - it_7 ("cerca de alambre", ~268 m): cerca perimetral de alambre tejido galvanizado + 4 hilos tensores + postes de madera,
 *    reutilizando el mismo constructor/geometría/materiales/colisionadores del Circuito Off-Road, con apertura natural en el borde Oeste
 *    (x ~ -167.76, z en [-121.61, -101.62]) frente a Circunvalación SO y camino de pedregullo.
 *  - it_8 ("casa de anuel", huella ~33.8 m x 22.8 m centrada en (-139.17, -137.15)): mansión 3D GLB alineada al terreno nivelado,
 *    con sombras, culling de landmark, brillo nocturno y colisiones 3D.
 */
import { GameState, SCRATCH } from './state.js';
import { UNIT_BOX_GROUND, markShared, disposeObj } from './graphics.js';

export const CASA_ANUEL_CONFIG = {
  id: 'landmark_casa_anuel',
  glb: 'assets/models/casa_anuel.glb',
  json: 'assets/models/casa_anuel.json',
  x: -139.17,
  z: -137.15,
  halfW: 16.93,
  halfD: 11.38,
  padRx: 16.5,
  padRz: 11.2,
  padBlend: 6.5,
  padLift: 0.25,
  gateGap: {
    x: -167.76,
    zNorth: -121.61,
    zSouth: -101.62
  }
};

/* Contorno it_7 ("cerca de alambre") simplificado (RDP 0.65m) y remuestreado limpiamente (~3..7.3m por tramo)
 * Preservando la apertura de ingreso en el borde Oeste entre [-167.76, -121.61] y [-167.76, -101.62] (~20 m) */
export const CASA_ANUEL_FENCE_PTS = [
  [-167.76, -121.61],
  [-167.76, -125.49],
  [-166.09, -129.38],
  [-166.09, -135.48],
  [-166.09, -141.59],
  [-164.98, -148.25],
  [-161.10, -153.80],
  [-156.38, -155.46],
  [-151.66, -157.13],
  [-145.28, -157.13],
  [-138.89, -157.13],
  [-135.56, -156.02],
  [-128.90, -155.74],
  [-122.24, -155.47],
  [-118.35, -153.25],
  [-116.13, -145.48],
  [-111.96, -142.42],
  [-107.80, -139.37],
  [-104.47, -134.10],
  [-101.14, -128.82],
  [-97.81, -125.49],
  [-91.89, -122.34],
  [-85.97, -119.20],
  [-80.05, -116.05],
  [-76.72, -112.72],
  [-73.38, -109.39],
  [-76.71, -103.29],
  [-78.94, -101.62],
  [-83.10, -95.52],
  [-87.26, -89.41],
  [-92.81, -85.52],
  [-99.48, -83.86],
  [-106.42, -83.58],
  [-113.35, -83.30],
  [-120.57, -83.86],
  [-127.78, -84.41],
  [-135.00, -84.97],
  [-141.66, -84.97],
  [-148.33, -84.97],
  [-154.99, -84.97],
  [-158.88, -86.63],
  [-163.04, -86.63],
  [-167.20, -86.63],
  [-168.87, -88.85],
  [-168.32, -95.24],
  [-167.76, -101.62]
];

const LOT_BOUNDS = {
  minX: -168.87,
  maxX: -73.38,
  minZ: -157.13,
  maxZ: -83.30
};

/* ============================================================================
 *  CONSTRUCTOR COMPARTIDO DE CERCA DE ALAMBRE (reutilizado por Circuito Off-Road y Casa de Anuel)
 * ============================================================================ */
let _sharedWireTex = null;

export function makeWireFenceTexture() {
  if (_sharedWireTex) return _sharedWireTex;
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
  _sharedWireTex = markShared(tex);
  return _sharedWireTex;
}

/**
 * Construye una cerca de alambre tejido galvanizado idéntica a la del Circuito Off-Road:
 * postes de madera instanciados, panel translúcido romboidal, 4 hilos tensores horizontales y colisionadores compactos.
 */
export function buildWireFence({
  points,
  getHeight,
  targetGroup,
  colliders = null,
  addColliders = true,
  wireTex = null
}) {
  if (!Array.isArray(points) || points.length < 2 || !targetGroup || typeof getHeight !== 'function') {
    return { postInst: null, meshMesh: null, wireMesh: null };
  }
  const tex = wireTex || makeWireFenceTexture();
  const colList = colliders || (GameState.world && GameState.world.colliders) || null;
  const postData = [];
  const meshPos = [];
  const meshUv = [];
  const meshIdx = [];
  const wirePos = [];
  const wireIdx = [];
  const wireHeights = [0.42, 0.88, 1.34, 1.82];
  const fenceTopH = 1.92;
  const fenceBotH = 0.06;

  for (let i = 0; i < points.length; i++) {
    const [px, pz] = points[i];
    const py = getHeight(px, pz);
    postData.push({
      x: px,
      y: py - 0.30,
      z: pz,
      sx: 0.14,
      sy: 2.32,
      sz: 0.14,
      c: i % 3 === 0 ? 0x5d4635 : 0x6e5642
    });
  }

  for (let i = 0; i < points.length - 1; i++) {
    const [ax, az] = points[i];
    const [bx, bz] = points[i + 1];
    const dx = bx - ax;
    const dz = bz - az;
    const segLen = Math.hypot(dx, dz);
    if (segLen < 0.2) continue;
    const ay = getHeight(ax, az);
    const by = getHeight(bx, bz);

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

    /* Colisionadores compactos siguiendo exactamente el contorno de la cerca */
    if (addColliders && colList) {
      const subSteps = Math.max(2, Math.ceil(segLen / 2.2));
      for (let k = 0; k < subSteps; k++) {
        const t = (k + 0.5) / subSteps;
        const cx = ax + dx * t;
        const cz = az + dz * t;
        const cy = ay + (by - ay) * t;
        colList.push([cx - 0.55, cz - 0.55, cx + 0.55, cz + 0.55, cy + 2.3]);
      }
    }
  }

  let postInst = null;
  let meshMesh = null;
  let wireMesh = null;

  if (postData.length) {
    const pMat = new THREE.MeshLambertMaterial({ color: 0xffffff });
    postInst = new THREE.InstancedMesh(UNIT_BOX_GROUND, pMat, postData.length);
    const dm = SCRATCH.dummy;
    const clTmp = SCRATCH.col;
    dm.rotation.set(0, 0, 0);
    for (let i = 0; i < postData.length; i++) {
      const o = postData[i];
      dm.position.set(o.x, o.y, o.z);
      dm.scale.set(o.sx, o.sy, o.sz);
      dm.updateMatrix();
      postInst.setMatrixAt(i, dm.matrix);
      postInst.setColorAt(i, clTmp.set(o.c));
    }
    postInst.castShadow = true;
    postInst.receiveShadow = true;
    postInst.frustumCulled = false;
    targetGroup.add(postInst);
  }

  if (meshPos.length) {
    const mGeo = new THREE.BufferGeometry();
    mGeo.setAttribute('position', new THREE.Float32BufferAttribute(meshPos, 3));
    mGeo.setAttribute('uv', new THREE.Float32BufferAttribute(meshUv, 2));
    mGeo.setIndex(meshIdx);
    mGeo.computeVertexNormals();
    const mMat = new THREE.MeshLambertMaterial({
      map: tex,
      transparent: true,
      opacity: 0.72,
      alphaTest: 0.14,
      side: THREE.DoubleSide
    });
    meshMesh = new THREE.Mesh(mGeo, mMat);
    meshMesh.userData.ignoreBullets = true;
    targetGroup.add(meshMesh);
  }

  if (wirePos.length) {
    const wGeo = new THREE.BufferGeometry();
    wGeo.setAttribute('position', new THREE.Float32BufferAttribute(wirePos, 3));
    wGeo.setIndex(wireIdx);
    wGeo.computeVertexNormals();
    wireMesh = new THREE.Mesh(
      wGeo,
      new THREE.MeshLambertMaterial({ color: 0xa2adb5, side: THREE.DoubleSide })
    );
    wireMesh.userData.ignoreBullets = true;
    targetGroup.add(wireMesh);
  }

  return { postInst, meshMesh, wireMesh };
}

/* ============================================================================
 *  EXCLUSIÓN DE LOTE (árboles, rocas y casas aleatorias fuera del predio cercado)
 * ============================================================================ */
function pointToSegDistSq2D(px, pz, ax, az, bx, bz) {
  const dx = bx - ax;
  const dz = bz - az;
  const l2 = dx * dx + dz * dz;
  if (l2 < 1e-8) {
    const ex = px - ax;
    const ez = pz - az;
    return ex * ex + ez * ez;
  }
  let t = ((px - ax) * dx + (pz - az) * dz) / l2;
  if (t < 0) t = 0;
  else if (t > 1) t = 1;
  const qx = ax + t * dx;
  const qz = az + t * dz;
  const ex = px - qx;
  const ez = pz - qz;
  return ex * ex + ez * ez;
}

export function isPointInCasaAnuelLot(x, z, margin = 0) {
  if (
    x < LOT_BOUNDS.minX - margin ||
    x > LOT_BOUNDS.maxX + margin ||
    z < LOT_BOUNDS.minZ - margin ||
    z > LOT_BOUNDS.maxZ + margin
  ) {
    return false;
  }
  const poly = CASA_ANUEL_FENCE_PTS;
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0], zi = poly[i][1];
    const xj = poly[j][0], zj = poly[j][1];
    const intersect = ((zi > z) !== (zj > z)) &&
      (x < (xj - xi) * (z - zi) / ((zj - zi) || 1e-9) + xi);
    if (intersect) inside = !inside;
  }
  if (inside) return true;
  if (margin > 0) {
    const m2 = margin * margin;
    for (let i = 0; i < poly.length - 1; i++) {
      if (pointToSegDistSq2D(x, z, poly[i][0], poly[i][1], poly[i + 1][0], poly[i + 1][1]) < m2) {
        return true;
      }
    }
  }
  return false;
}

/* ============================================================================
 *  ESTADO DE FÍSICA, SUPERFICIES Y BRILLO NOCTURNO DE CASA DE ANUEL
 * ============================================================================ */
const _cfg = CASA_ANUEL_CONFIG;
let _active = false;
let _cx = _cfg.x;
let _cz = _cfg.z;
let _baseY = 4.53;
let _colliders3D = [];       // [x0, z0, x1, z1, y0, y1] en coordenadas locales del GLB
let _walkableSurfaces = [];  // [x0, z0, x1, z1, y] en coordenadas locales del GLB
let _emissiveMats = [];      // { mat, baseIntensity, isAccent }
let _fenceGroup = null;

function buildFallbackColliders() {
  /* Caja sólida síncrona desde frame 0 cubriendo la huella de la mansión (~30 m x 20 m) hasta cargar casa_anuel.json */
  return [
    [-15.2, -10.2, 15.2, 10.2, -2.5, 11.5]
  ];
}

function normalizeColliderEntry(entry) {
  if (Array.isArray(entry) && entry.length >= 6) {
    return [
      Math.min(+entry[0], +entry[2]),
      Math.min(+entry[1], +entry[3]),
      Math.max(+entry[0], +entry[2]),
      Math.max(+entry[1], +entry[3]),
      +entry[4],
      +entry[5]
    ];
  }
  if (entry && typeof entry === 'object' && entry.x0 != null && entry.x1 != null) {
    return [
      Math.min(+entry.x0, +entry.x1),
      Math.min(+entry.z0, +entry.z1),
      Math.max(+entry.x0, +entry.x1),
      Math.max(+entry.z0, +entry.z1),
      entry.y0 != null ? +entry.y0 : -2.5,
      entry.y1 != null ? +entry.y1 : 10.0
    ];
  }
  return null;
}

function normalizeWalkableEntry(entry) {
  if (Array.isArray(entry) && entry.length >= 5) {
    return [
      Math.min(+entry[0], +entry[2]),
      Math.min(+entry[1], +entry[3]),
      Math.max(+entry[0], +entry[2]),
      Math.max(+entry[1], +entry[3]),
      +entry[4]
    ];
  }
  if (entry && typeof entry === 'object' && entry.x0 != null && entry.x1 != null && entry.y != null) {
    return [
      Math.min(+entry.x0, +entry.x1),
      Math.min(+entry.z0, +entry.z1),
      Math.max(+entry.x0, +entry.x1),
      Math.max(+entry.z0, +entry.z1),
      +entry.y
    ];
  }
  return null;
}

/* ============================================================================
 *  SUPERFICIE CAMINABLE (escalones, pórtico o terraza si casa_anuel.json los declara)
 * ============================================================================ */
export function casaAnuelSurfaceY(x, z, refY = null) {
  if (!_active || !_walkableSurfaces.length) return null;
  const lx = x - _cx;
  const lz = z - _cz;
  if (Math.abs(lx) > 22.0 || Math.abs(lz) > 16.0) return null;

  const hasRef = (refY != null && Number.isFinite(refY));
  const lyRef = hasRef ? (refY - _baseY) : 1.0;
  const maxStepUp = 1.15;
  let best = -Infinity;

  for (let i = 0; i < _walkableSurfaces.length; i++) {
    const s = _walkableSurfaces[i];
    if (lx >= s[0] && lx <= s[2] && lz >= s[1] && lz <= s[3]) {
      const sy = s[4];
      if ((!hasRef || sy <= lyRef + maxStepUp) && sy > best) {
        best = sy;
      }
    }
  }
  return best > -Infinity ? (_baseY + best) : null;
}

/* ============================================================================
 *  COLISIONES 3D DE CASA DE ANUEL (jugador y vehículos)
 * ============================================================================ */
export function collideCasaAnuel(o, r) {
  if (!_active || !_colliders3D.length) return false;
  const lx = o.x - _cx;
  const lz = o.z - _cz;
  if (Math.abs(lx) > 22.0 + r || Math.abs(lz) > 16.0 + r) return false;

  const ly = (o.y != null && Number.isFinite(o.y) ? o.y : _baseY) - _baseY;
  const actorH = r > 0.7 ? 1.85 : 1.70;
  let hit = false;
  let curLx = lx;
  let curLz = lz;

  for (let i = 0; i < _colliders3D.length; i++) {
    const c = _colliders3D[i];
    if (ly + actorH <= c[4] + 0.05 || ly >= c[5] - 0.05) continue;
    const x0 = c[0] - r;
    const z0 = c[1] - r;
    const x1 = c[2] + r;
    const z1 = c[3] + r;
    if (curLx > x0 && curLx < x1 && curLz > z0 && curLz < z1) {
      const dL = curLx - x0;
      const dR = x1 - curLx;
      const dN = curLz - z0;
      const dS = z1 - curLz;
      const m = Math.min(dL, dR, dN, dS);
      if (m === dL) curLx = x0;
      else if (m === dR) curLx = x1;
      else if (m === dN) curLz = z0;
      else curLz = z1;
      hit = true;
    }
  }

  if (hit) {
    o.x = _cx + curLx;
    o.z = _cz + curLz;
  }
  return hit;
}

/* ============================================================================
 *  BRILLO NOCTURNO DE LUCES EXTERIORES / VENTANAS EMISIVAS
 * ============================================================================ */
export function updateCasaAnuelNightGlow(nightAmount) {
  if (!_active || !_emissiveMats.length) return;
  const k = Math.max(0, Math.min(1, nightAmount || 0));
  for (let i = 0; i < _emissiveMats.length; i++) {
    const e = _emissiveMats[i];
    if (!e.mat) continue;
    e.mat.emissiveIntensity = e.isAccent
      ? e.baseIntensity * (0.25 + 1.45 * k)
      : e.baseIntensity * (0.15 + 1.10 * k);
  }
}

/* ============================================================================
 *  CERCA PERIMETRAL DE ALAMBRE (it_7) — REUTILIZA EXACTAMENTE buildWireFence()
 * ============================================================================ */
export function buildCasaAnuelFence({
  WORLD_ROOT,
  getTerrainHeight,
  addColliders = true,
  worldRefs = null
}) {
  if (_fenceGroup) {
    disposeObj(_fenceGroup);
    _fenceGroup = null;
  }
  if (worldRefs) worldRefs.casaAnuelFenceGroup = null;

  const grp = new THREE.Group();
  grp.name = 'casaAnuelFenceGroup';
  buildWireFence({
    points: CASA_ANUEL_FENCE_PTS,
    getHeight: getTerrainHeight,
    targetGroup: grp,
    colliders: GameState.world && GameState.world.colliders,
    addColliders
  });

  WORLD_ROOT.add(grp);
  _fenceGroup = grp;
  if (worldRefs) worldRefs.casaAnuelFenceGroup = grp;
  return grp;
}

/* ============================================================================
 *  CONSTRUCCIÓN Y CARGA DEL GLB DE CASA DE ANUEL (it_8)
 * ============================================================================ */
export function buildCasaAnuel(ctx) {
  const {
    cx = _cfg.x,
    cz = _cfg.z,
    baseY,
    attachAsyncLandmarkMesh,
    WORLD_ROOT,
    GraphicsController,
    updateWorldChunks,
    LM,
    sp,
    worldRefs
  } = ctx;

  _cx = cx;
  _cz = cz;
  _baseY = baseY;
  _cfg.x = cx;
  _cfg.z = cz;
  _colliders3D = buildFallbackColliders();
  _walkableSurfaces = [];
  _emissiveMats = [];
  _active = true;

  GameState.world.casaAnuel = {
    x: cx,
    z: cz,
    baseY,
    halfW: _cfg.halfW,
    halfD: _cfg.halfD,
    fencePts: CASA_ANUEL_FENCE_PTS,
    gateGap: _cfg.gateGap
  };

  /* Cargar metadatos exactos exportados desde Blender si existen */
  if (typeof fetch === 'function') {
    fetch(_cfg.json)
      .then(r => (r.ok ? r.json() : null))
      .then(meta => {
        if (!meta) return;
        if (Array.isArray(meta.colliders3D) && meta.colliders3D.length) {
          const parsed = [];
          for (let i = 0; i < meta.colliders3D.length; i++) {
            const c = normalizeColliderEntry(meta.colliders3D[i]);
            if (c) parsed.push(c);
          }
          if (parsed.length) _colliders3D = parsed;
        }
        if (Array.isArray(meta.walkableSurfaces) && meta.walkableSurfaces.length) {
          const parsedW = [];
          for (let i = 0; i < meta.walkableSurfaces.length; i++) {
            const w = normalizeWalkableEntry(meta.walkableSurfaces[i]);
            if (w) parsedW.push(w);
          }
          if (parsedW.length) _walkableSurfaces = parsedW;
        }
      })
      .catch(() => {});
  }

  const holder = new THREE.Group();
  holder.name = 'casaAnuelGroup';
  holder.position.set(cx, baseY, cz);
  WORLD_ROOT.add(holder);
  if (worldRefs) worldRefs.casaAnuel = holder;

  const loadGlb = (tries = 0) => {
    if (typeof THREE.GLTFLoader === 'undefined') {
      if (tries < 60) setTimeout(() => loadGlb(tries + 1), 150);
      else console.warn('GLTFLoader no disponible para', _cfg.glb);
      return;
    }
    const loader = new THREE.GLTFLoader();
    loader.load(
      _cfg.glb,
      gl => {
        const root = gl.scene;
        root.traverse(o => {
          if (!o.isMesh) return;

          const name = o.name || '';
          const isEmissiveObj = /Emissive|AccentLight|WindowGlow|LightFixture|Lamp/i.test(name);
          const isGlassObj = /Glass|RailingGlass|BalconyGlass/i.test(name);

          o.castShadow = !isEmissiveObj && !isGlassObj;
          o.receiveShadow = !isEmissiveObj;

          const mats = Array.isArray(o.material) ? o.material : [o.material];
          for (let i = 0; i < mats.length; i++) {
            const mat = mats[i];
            if (!mat) continue;
            const mName = mat.name || '';
            const hasEmissive = mat.emissive && (mat.emissive.r + mat.emissive.g + mat.emissive.b > 0.05);
            if (hasEmissive || isEmissiveObj || /Emissive|AccentLight|WindowGlow/i.test(mName)) {
              const isAccent = /AccentLight|Lamp|LightFixture|LED/i.test(mName) || /AccentLight|Lamp|LightFixture/i.test(name);
              const baseInt = Math.max(mat.emissiveIntensity || 1.0, isAccent ? 1.8 : 1.0);
              mat.emissiveIntensity = baseInt;
              if (!_emissiveMats.some(e => e.mat === mat)) {
                _emissiveMats.push({ mat, baseIntensity: baseInt, isAccent });
              }
            }
          }

          if (typeof attachAsyncLandmarkMesh === 'function') {
            attachAsyncLandmarkMesh(_cfg.id, o, o.castShadow);
          }
        });

        holder.add(root);

        if (typeof updateWorldChunks === 'function' && GameState.P) {
          updateWorldChunks(GameState.P.x, GameState.P.z, !!GameState.O.perf, true);
        }
        if (GraphicsController && GraphicsController.markDirty) {
          GraphicsController.markDirty();
        }
      },
      undefined,
      err => console.warn('Error cargando', _cfg.glb, err)
    );
  };
  loadGlb();

  if (Array.isArray(LM)) LM.push({ n: 'Casa de Anuel', x: cx, z: cz });
  if (Array.isArray(sp)) sp.push([cx, cz, 0xd8cfc4, 1]);

  return holder;
}
