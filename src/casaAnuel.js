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

/* Estado del doble garage funcional de Casa de Anuel (2 portones seccionales sincronizados) */
const _garage = {
  gate: null,
  bayPanels: [],   // array de { centerX, panels: [Group...] }
  ledMat: null,
  prog: 0,
  wantOpen: false
};

/* Parámetros de guía seccional para los 2 portones de cedro + vidrio (z=+7.05 hacia interior -Z) */
const AG_Y_BASE = 0.14;
const AG_PANEL_H = 0.725;
const AG_Y_CURVE = 2.74;
const AG_R = 0.44;
const AG_ARC = 0.5 * Math.PI * AG_R;
const AG_S1 = AG_Y_CURVE - AG_Y_BASE;
const AG_S2 = AG_S1 + AG_ARC;
const AG_Z_FRONT = 7.05;
const AG_TRAVEL = 3.05;

export function getCasaAnuelDucatiSpawn() {
  const ca = GameState.world && GameState.world.casaAnuel;
  const cx = ca ? ca.x : _cx;
  const cz = ca ? ca.z : _cz;
  const baseY = ca ? ca.baseY : _baseY;
  return {
    x: cx - 8.30,
    z: cz + 1.40,
    y: baseY + 0.14,
    a: 0
  };
}

function buildFallbackColliders() {
  /* Colisionadores síncronos desde frame 0 con doble garage hueco para que la Ducati spawnee adentro sin expulsión */
  return [
    [-14.80, -7.60, -14.35, 7.25, -3.0, 4.35],   // Pared Oeste garage
    [-6.25, -7.60, -5.80, 7.25, -3.0, 4.35],     // Pared Este garage
    [-14.80, -7.60, -5.80, -6.40, -3.0, 4.35],   // Fondo Norte garage + banco
    [-14.80, 6.88, -14.00, 7.28, -3.0, 4.35],    // Pilar Oeste
    [-10.58, 6.88, -10.02, 7.28, -3.0, 4.35],    // Pilar central
    [-6.60, 6.88, -5.80, 7.28, -3.0, 4.35],      // Pilar Este
    [-14.80, -7.60, -5.80, 7.25, 3.12, 4.35],    // Dintel y techo garage
    [-5.80, -8.40, 14.40, 6.22, -3.0, 4.35],     // Planta baja casa principal
    [-15.20, -8.40, 14.60, 8.00, 4.35, 10.90]    // Planta alta
  ];
}

function buildFallbackWalkables() {
  return [
    [-14.45, -6.50, -6.15, 7.25, 0.14],          // Piso interior doble garage
    [-14.80, 7.20, -5.80, 10.20, 0.08]           // Rampa entrada garage
  ];
}

function poseAnuelGarageDoors(prog, isMoving = false) {
  _garage.prog = prog;
  for (let b = 0; b < _garage.bayPanels.length; b++) {
    const bay = _garage.bayPanels[b];
    const panels = bay.panels;
    for (let i = 0; i < panels.length; i++) {
      const p = panels[i];
      if (!p) continue;
      const s = (i + 0.5) * AG_PANEL_H + prog * AG_TRAVEL;
      let ty, tz, rx;
      if (s <= AG_S1) {
        ty = AG_Y_BASE + s;
        tz = AG_Z_FRONT;
        rx = 0;
      } else if (s <= AG_S2) {
        const u = (s - AG_S1) / AG_ARC;
        const ang = u * 0.5 * Math.PI;
        ty = AG_Y_CURVE + AG_R * Math.sin(ang);
        tz = (AG_Z_FRONT - AG_R) + AG_R * Math.cos(ang);
        rx = -ang;
      } else {
        const d = s - AG_S2;
        ty = AG_Y_CURVE + AG_R;
        tz = (AG_Z_FRONT - AG_R) - d;
        rx = -0.5 * Math.PI;
      }
      p.position.set(bay.centerX, ty, tz);
      p.rotation.set(rx, 0, 0);
    }
  }
  if (_garage.ledMat) {
    if (isMoving) _garage.ledMat.color.setHex(0xffab00);
    else if (prog > 0.5) _garage.ledMat.color.setHex(0x00e676);
    else _garage.ledMat.color.setHex(0xff2d2d);
  }
}

function buildAnuelGarageDoors(holder) {
  _garage.bayPanels = [];
  _garage.prog = 0;
  _garage.wantOpen = false;

  const doorRoot = new THREE.Group();
  doorRoot.name = 'casaAnuelGarageDoors';
  doorRoot.userData.noBatch = true;
  doorRoot.userData.noPerfCull = true;
  holder.add(doorRoot);

  const cedarMat = markShared(new THREE.MeshLambertMaterial({ color: 0x8d5b34 }));
  const trimMat = markShared(new THREE.MeshLambertMaterial({ color: 0x1b1e23 }));
  const glassMat = markShared(new THREE.MeshPhongMaterial({
    color: 0xaec4d4,
    emissive: 0x1b242c,
    emissiveIntensity: 0.35,
    specular: 0xffffff,
    shininess: 110,
    transparent: true,
    opacity: 0.78
  }));

  const bays = [
    { x0: -13.97, x1: -10.63 },
    { x0: -9.97,  x1: -6.63 }
  ];

  for (let b = 0; b < bays.length; b++) {
    const { x0, x1 } = bays[b];
    const bw = x1 - x0;
    const centerX = 0.5 * (x0 + x1);
    const panels = [];
    for (let s = 0; s < 4; s++) {
      const grp = new THREE.Group();
      /* Panel principal horizontal de cedro (lado izquierdo ~80%) */
      const woodW = bw - 0.62;
      const woodMesh = new THREE.Mesh(UNIT_BOX_GROUND, cedarMat);
      woodMesh.scale.set(woodW, AG_PANEL_H - 0.04, 0.09);
      woodMesh.position.set(-0.30, -(AG_PANEL_H - 0.04) * 0.5, 0);
      woodMesh.castShadow = true;
      woodMesh.receiveShadow = true;
      grp.add(woodMesh);

      /* Marco oscuro horizontal entre secciones */
      const seamMesh = new THREE.Mesh(UNIT_BOX_GROUND, trimMat);
      seamMesh.scale.set(bw, 0.04, 0.10);
      seamMesh.position.set(0, -AG_PANEL_H * 0.5, 0);
      grp.add(seamMesh);

      /* Columna vertical de vidrio esmerilado en el borde derecho */
      const glassMesh = new THREE.Mesh(UNIT_BOX_GROUND, glassMat);
      glassMesh.scale.set(0.50, AG_PANEL_H - 0.10, 0.07);
      glassMesh.position.set(bw * 0.5 - 0.30, -(AG_PANEL_H - 0.10) * 0.5, 0.005);
      grp.add(glassMesh);

      doorRoot.add(grp);
      panels.push(grp);
    }
    _garage.bayPanels.push({ centerX, panels });
  }

  /* LED indicador en el teclado del pilar central */
  const ledMat = markShared(new THREE.MeshBasicMaterial({ color: 0xff2d2d }));
  _garage.ledMat = ledMat;
  const ledMesh = new THREE.Mesh(UNIT_BOX_GROUND, ledMat);
  ledMesh.scale.set(0.09, 0.04, 0.025);
  ledMesh.position.set(-10.30, 1.56, 7.31);
  ledMesh.userData.noBatch = true;
  doorRoot.add(ledMesh);

  poseAnuelGarageDoors(0, false);

  /* Registrar compuerta en GameState.world.gates para animación fluida con updateGates */
  const gates = GameState.world && GameState.world.gates;
  if (Array.isArray(gates)) {
    for (let i = gates.length - 1; i >= 0; i--) {
      if (gates[i] && gates[i].id === 'anuel_garage_sectional') gates.splice(i, 1);
    }
    const gObj = {
      id: 'anuel_garage_sectional',
      kind: 'anuel_garage_sectional',
      hx: _cx - 14.00,
      hz: _cz + AG_Z_FRONT,
      dir: 1,
      len: 7.42,
      halfT: 0.14,
      ang: 0,
      omega: 0,
      prog: 0,
      wantOpen: false,
      moving: false,
      gateCx: _cx - 10.30,
      gateCz: _cz + AG_Z_FRONT,
      m: doorRoot,
      applyPose: poseAnuelGarageDoors
    };
    gates.push(gObj);
    _garage.gate = gObj;
  }
}

export function setAnuelGarageOpen(open, instant = false) {
  const g = _garage.gate;
  const want = !!open;
  _garage.wantOpen = want;
  if (GameState.anuelGarage) GameState.anuelGarage.open = want ? 1 : 0;
  if (!g) return;
  const changed = (!!g.wantOpen !== want);
  g.wantOpen = want;
  if (instant) {
    g.prog = want ? 1 : 0;
    g.moving = false;
    poseAnuelGarageDoors(g.prog, false);
    return;
  }
  if (changed) {
    GameState.hooks?.onGarageMotor?.(want);
  }
}

export function toggleAnuelGarage() {
  if (!_garage.gate) return false;
  setAnuelGarageOpen(!_garage.gate.wantOpen, false);
  return true;
}

export function resetAnuelGarage() {
  setAnuelGarageOpen(false, true);
}

export function anuelGarageActionNear() {
  if (!_active || !_garage.gate || GameState.G.inside >= 0) return null;
  const P = GameState.P;
  const doorX = _cx - 10.30;
  const doorZ = _cz + AG_Z_FRONT;
  const dist = Math.hypot(P.x - doorX, P.z - doorZ);
  /* También permitir abrir/cerrar desde adentro del garage cuando estás subido a la Ducati */
  const insideGarage = (P.x > _cx - 14.5 && P.x < _cx - 6.0 && P.z > _cz - 7.0 && P.z < _cz + 7.5);
  const maxD = P.veh ? 12.5 : 6.8;
  if (!insideGarage && dist > maxD) return null;

  const hasKey = !!(GameState.anuelGarage && GameState.anuelGarage.hasKey);
  if (!hasKey) {
    return {
      type: 'anuelGarageLocked',
      dist,
      label: '🔒 GARAGE DE ANUEL (SIN LLAVE)',
      run: () => {
        GameState.hooks?.onLockedDoor?.();
        GameState.hooks?.say?.('🔒 El garage de Anuel está cerrado. Conseguí la llave eliminando a Anuel.');
      }
    };
  }
  const isOpen = !!_garage.gate.wantOpen;
  return {
    type: 'anuelGarage',
    dist,
    label: isOpen ? '🚪 CERRAR GARAGE DE ANUEL' : '🗝️ ABRIR GARAGE DE ANUEL',
    run: () => {
      toggleAnuelGarage();
      GameState.hooks?.say?.(isOpen ? '🔽 Cerrando el doble garage de Anuel...' : '🔼 Abriendo el doble garage de Anuel...');
    }
  };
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

  /* Portones del doble garage cerrados: bloquean paso de jugador y vehículos hasta que se abran (prog >= 0.62) */
  if (_garage.prog < 0.62 && ly + actorH > 0.05 && ly < 3.10) {
    const gx0 = -14.04 - r;
    const gz0 = 6.86 - r;
    const gx1 = -6.56 + r;
    const gz1 = 7.24 + r;
    if (curLx > gx0 && curLx < gx1 && curLz > gz0 && curLz < gz1) {
      const dL = curLx - gx0;
      const dR = gx1 - curLx;
      const dN = curLz - gz0;
      const dS = gz1 - curLz;
      const m = Math.min(dL, dR, dN, dS);
      if (m === dL) curLx = gx0;
      else if (m === dR) curLx = gx1;
      else if (m === dN) curLz = gz0;
      else curLz = gz1;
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
  _walkableSurfaces = buildFallbackWalkables();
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

  GameState.hooks = GameState.hooks || {};
  GameState.hooks.anuelGarageActionNear = anuelGarageActionNear;
  GameState.hooks.setAnuelGarageOpen = setAnuelGarageOpen;
  GameState.hooks.toggleAnuelGarage = toggleAnuelGarage;
  GameState.hooks.resetAnuelGarage = resetAnuelGarage;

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

  buildAnuelGarageDoors(holder);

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
