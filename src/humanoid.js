/* ===== src/humanoid.js — Rig esquelético 17 huesos, piel humanoide low-poly (SkinnedMesh) y animador procedural ===== */
import { PERSON_SCALE, rnd, pick, cl, es_ } from './state.js';
import { M, UNIT_BOX, UNIT_SPH, markShared } from './graphics.js';

/* ---------- Atlas facial único compartido (1 CanvasTexture + 1 Material, 6 frames UV) ---------- */
const faceAtlas = (() => {
  const FW = 128, PI = Math.PI;
  const fc = document.createElement('canvas');
  fc.width = FW * 6;
  fc.height = FW;
  const g = fc.getContext('2d');
  const K = '#2a1a14';
  const E = [[11, 13, 6], 0, [15, 18, 3], [11, 9, 6], 0, [16, 16, 4]];
  g.lineCap = 'round';
  for (let e = 0; e < 6; e++) {
    g.save();
    g.translate(e * FW, 0);
    for (const s of [-1, 1]) {
      const x = 64 + s * 24, y = 58;
      g.strokeStyle = K;
      g.lineWidth = 6;
      g.beginPath();
      if (e === 1) g.arc(x, y + 4, 10, PI * 1.1, PI * 1.9);
      else if (e === 4) { g.moveTo(x - 9, y - 9); g.lineTo(x + 9, y + 9); g.moveTo(x + 9, y - 9); g.lineTo(x - 9, y + 9); }
      g.stroke();
      if (e !== 1 && e !== 4) {
        const [rx, ry, pr] = E[e];
        g.fillStyle = '#fff';
        g.beginPath(); g.ellipse(x, y, rx, ry, 0, 0, 7); g.fill();
        g.lineWidth = 3; g.stroke();
        g.fillStyle = '#1a0f0a';
        g.beginPath(); g.arc(x + (e === 5 ? s * 3 : 0), y + (e === 3 ? 3 : 0), pr, 0, 7); g.fill();
      }
      g.lineWidth = 6;
      g.beginPath();
      const by = e === 5 ? (s < 0 ? 26 : 38) : e === 2 ? 30 : e === 1 ? 34 : 40;
      if (e === 3) { g.moveTo(x + s * 14, by - 8); g.lineTo(x - s * 14, by + 8); }
      else if (e === 2) { g.moveTo(x + s * 14, by + 8); g.lineTo(x - s * 14, by - 6); }
      else { g.moveTo(x - 12, by); g.quadraticCurveTo(x, by - (e === 1 ? 10 : 2), x + 12, by); }
      g.stroke();
    }
    g.strokeStyle = K;
    g.lineWidth = 5;
    g.beginPath();
    if (e === 0) { g.moveTo(50, 96); g.lineTo(78, 96); g.stroke(); }
    else if (e === 1 || e === 5) { const r = e === 5 ? 28 : 22; g.arc(64, 84, r, 0.1 * PI, 0.9 * PI); g.closePath(); g.fillStyle = '#fff'; g.fill(); g.stroke(); }
    else if (e === 3) { g.arc(64, 112, 18, PI * 1.2, PI * 1.8); g.stroke(); }
    else { g.ellipse(64, 98, e === 2 ? 9 : 12, e === 2 ? 12 : 8, 0, 0, 7); g.fillStyle = '#5a1a1a'; g.fill(); g.stroke(); }
    if (e === 1) { g.fillStyle = 'rgba(255,90,90,.35)'; g.beginPath(); g.arc(26, 86, 9, 0, 7); g.arc(102, 86, 9, 0, 7); g.fill(); }
    if (e === 2) { g.fillStyle = '#6ec6ff'; g.beginPath(); g.ellipse(106, 30, 5, 8, 0, 0, 7); g.fill(); }
    g.restore();
  }
  const tex = markShared(new THREE.CanvasTexture(fc));
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = markShared(new THREE.MeshLambertMaterial({ map: tex, transparent: true, alphaTest: 0.05 }));
  const frames = [0, 1, 2, 3, 4, 5].map(e => {
    const geo = markShared(new THREE.PlaneGeometry(0.25, 0.25));
    const uv = geo.attributes.uv;
    for (let i = 0; i < uv.count; i++) {
      uv.setX(i, (uv.getX(i) + e) / 6);
    }
    uv.needsUpdate = true;
    return geo;
  });
  return { mat, frames };
})();

const EM = ['', '😄', '😨', '😠', '😵', '🤪'];
const emojiTexCache = {};
function etex(e) {
  if (emojiTexCache[e]) return emojiTexCache[e];
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  g.font = '48px sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(EM[e], 32, 34);
  const t = markShared(new THREE.CanvasTexture(c));
  t.colorSpace = THREE.SRGBColorSpace;
  emojiTexCache[e] = t;
  return t;
}

export function setF(g, e) {
  if (!g) return;
  if (g.rig && g.rig.skin === 'classic' && g.rig.classicGlbMounted) {
    if (g.fe !== e) {
      g.fe = e;
      applyClassicExpression(g, e);
    }
    return;
  }
  if (g.rig && (g.rig.skin === 'hoodie_cargo' || g.rig.skin === 'capucha_lentes' || g.rig.skin === 'gian' || g.rig.skin === 'alexandro' || g.rig.skin === 'deiongress' || g.rig.skin === 'portugal' || g.rig.skin === 'pelado' || g.rig.skin === 'steampunk' || g.rig.skin === 'anuel')) {
    g.fe = e;
    return;
  }
  if (g.fm && g.fe !== e) {
    g.fe = e;
    const frames = g.faceFrames || faceAtlas.frames;
    g.fm.geometry = frames[e] || frames[0];
  }
}

export function bubble(g, e) {
  if (!g) return;
  if (!g.bb) {
    g.bb = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthTest: false }));
    g.bb.scale.set(0.7, 0.7, 1);
    g.bb.position.y = 2.38;
    g.add(g.bb);
  }
  g.bb.material.map = etex(e);
  g.bb.material.needsUpdate = true;
  g.bb.visible = true;
  g.bt = 2.2;
}

/* ---------- Definición anatómica de los 17 huesos ---------- */
export const BONE_DEFS = [
  { name: 'hips',      parent: -1, pos: [0,     0.88, 0] }, // 0
  { name: 'spine',     parent: 0,  pos: [0,     0.22, 0] }, // 1 (bind Y = 1.10)
  { name: 'chest',     parent: 1,  pos: [0,     0.28, 0] }, // 2 (bind Y = 1.38)
  { name: 'neck',      parent: 2,  pos: [0,     0.20, 0] }, // 3 (bind Y = 1.58)
  { name: 'head',      parent: 3,  pos: [0,     0.14, 0] }, // 4 (bind Y = 1.72)
  { name: 'upperArmL', parent: 2,  pos: [-0.31, 0.12, 0] }, // 5 (bind -0.31, 1.50, 0)
  { name: 'lowerArmL', parent: 5,  pos: [0,    -0.30, 0] }, // 6 (bind -0.31, 1.20, 0)
  { name: 'handL',     parent: 6,  pos: [0,    -0.27, 0] }, // 7 (bind -0.31, 0.93, 0)
  { name: 'upperArmR', parent: 2,  pos: [0.31,  0.12, 0] }, // 8 (bind +0.31, 1.50, 0)
  { name: 'lowerArmR', parent: 8,  pos: [0,    -0.30, 0] }, // 9 (bind +0.31, 1.20, 0)
  { name: 'handR',     parent: 9,  pos: [0,    -0.27, 0] }, // 10 (bind +0.31, 0.93, 0)
  { name: 'thighL',    parent: 0,  pos: [-0.14,-0.04, 0] }, // 11 (bind -0.14, 0.84, 0)
  { name: 'shinL',     parent: 11, pos: [0,    -0.40, 0] }, // 12 (bind -0.14, 0.44, 0)
  { name: 'footL',     parent: 12, pos: [0,    -0.38, 0] }, // 13 (bind -0.14, 0.06, 0)
  { name: 'thighR',    parent: 0,  pos: [0.14, -0.04, 0] }, // 14 (bind +0.14, 0.84, 0)
  { name: 'shinR',     parent: 14, pos: [0,    -0.40, 0] }, // 15 (bind +0.14, 0.44, 0)
  { name: 'footR',     parent: 15, pos: [0,    -0.38, 0] }  // 16 (bind +0.14, 0.06, 0)
];

export const BONE_INDEX = {};
for (let i = 0; i < BONE_DEFS.length; i++) BONE_INDEX[BONE_DEFS[i].name] = i;

/* ---------- Cache de materiales para mallas esqueléticas (Three.js r150+ detecta skinning automáticamente) ---------- */
const skinnedMats = {};
export function getSkinnedMat(hex) {
  let m = skinnedMats[hex];
  if (!m) {
    m = markShared(new THREE.MeshLambertMaterial({ color: hex }));
    skinnedMats[hex] = m;
  }
  return m;
}

/* ---------- Constructor de Malla Low-Poly Lofted con Pesos Esqueléticos ---------- */
function buildBodyGeometry(style = 'casual') {
  const isJacket = style === 'jacket';
  const pos = [];
  const sIdx = [];
  const sWgt = [];
  const triGroups = [[], [], [], [], []]; // 0:skin, 1:shirt, 2:pants, 3:shoes, 4:detail

  function pushVert(x, y, z, i0, w0, i1, w1, i2 = 0, w2 = 0) {
    const sum = w0 + w1 + w2 || 1;
    const idx = pos.length / 3;
    pos.push(x, y, z);
    sIdx.push(i0, i1, i2, 0);
    sWgt.push(w0 / sum, w1 / sum, w2 / sum, 0);
    return idx;
  }

  function addTri(matIdx, a, b, c) {
    triGroups[matIdx].push(a, b, c);
  }

  function addQuad(matIdx, a, b, c, d) {
    triGroups[matIdx].push(a, b, c, a, c, d);
  }

  /* Loft de secciones elípticas/octogonales */
  function buildLoft(rings, segs, capBottomMat, capTopMat) {
    const ringVerts = [];
    for (let r = 0; r < rings.length; r++) {
      const rg = rings[r];
      const cx = rg.cx || 0;
      const cy = rg.cy;
      const cz = rg.cz || 0;
      const rx = rg.rx;
      const rz = rg.rz;
      const vs = [];
      for (let k = 0; k < segs; k++) {
        const th = (k / segs) * Math.PI * 2 + (rg.phase || 0);
        const cs = Math.cos(th);
        const sn = Math.sin(th);
        const px = cx + cs * rx;
        const pz = cz + sn * rz + (rg.frontPush && sn > 0 ? sn * rg.frontPush : 0);
        vs.push(pushVert(px, cy, pz, rg.i0, rg.w0, rg.i1 || 0, rg.w1 || 0, rg.i2 || 0, rg.w2 || 0));
      }
      ringVerts.push(vs);
    }
    for (let r = 0; r < rings.length - 1; r++) {
      const mat = rings[r + 1].mat != null ? rings[r + 1].mat : rings[r].mat;
      const A = ringVerts[r];
      const B = ringVerts[r + 1];
      for (let k = 0; k < segs; k++) {
        const k1 = (k + 1) % segs;
        addQuad(mat, A[k], B[k], B[k1], A[k1]);
      }
    }
    if (capBottomMat != null) {
      const r0 = rings[0];
      const v0 = ringVerts[0];
      const center = pushVert(r0.cx || 0, r0.cy, r0.cz || 0, r0.i0, r0.w0, r0.i1 || 0, r0.w1 || 0, r0.i2 || 0, r0.w2 || 0);
      for (let k = 0; k < segs; k++) {
        addTri(capBottomMat, center, v0[k], v0[(k + 1) % segs]);
      }
    }
    if (capTopMat != null) {
      const rL = rings[rings.length - 1];
      const vL = ringVerts[ringVerts.length - 1];
      const center = pushVert(rL.cx || 0, rL.cy, rL.cz || 0, rL.i0, rL.w0, rL.i1 || 0, rL.w1 || 0, rL.i2 || 0, rL.w2 || 0);
      for (let k = 0; k < segs; k++) {
        addTri(capTopMat, center, vL[(k + 1) % segs], vL[k]);
      }
    }
  }

  /* 1. Torso + Pelvis + Cinturón + Cuello (8 lados) */
  buildLoft([
    { cy: 0.78, rx: 0.21, rz: 0.145, mat: 2, i0: 0, w0: 1 },                         // base pelvis
    { cy: 0.89, rx: 0.235, rz: 0.155, mat: 2, i0: 0, w0: 0.9, i1: 1, w1: 0.1 },      // caderas
    { cy: 0.93, rx: 0.228, rz: 0.15,  mat: 4, i0: 0, w0: 0.7, i1: 1, w1: 0.3 },      // cinturón
    { cy: 1.00, rx: 0.225, rz: 0.148, mat: 1, i0: 0, w0: 0.35, i1: 1, w1: 0.65 },    // cintura baja
    { cy: 1.14, rx: 0.245, rz: 0.155, mat: 1, i0: 1, w0: 0.7, i1: 2, w1: 0.3 },      // abdomen
    { cy: 1.32, rx: 0.285, rz: 0.175, frontPush: 0.02, mat: 1, i0: 2, w0: 0.8, i1: 1, w1: 0.2 }, // pecho
    { cy: 1.48, rx: 0.305, rz: 0.168, frontPush: 0.015, mat: 1, i0: 2, w0: 0.95, i1: 3, w1: 0.05 }, // hombros
    { cy: 1.54, rx: 0.155, rz: 0.13,  mat: 1, i0: 2, w0: 0.6, i1: 3, w1: 0.4 },      // base cuello camisa
    { cy: 1.58, rx: 0.088, rz: 0.088, mat: 0, i0: 3, w0: 0.75, i1: 2, w1: 0.25 },    // cuello bajo
    { cy: 1.67, rx: 0.084, rz: 0.086, mat: 0, i0: 4, w0: 0.7, i1: 3, w1: 0.3 }       // cuello alto dentro cabeza
  ], 8, 2, 0);

  /* 2. Brazos izquierdo (-X, hueso 5,6,7) y derecho (+X, hueso 8,9,10) (6 lados, triple anillo en codo) */
  for (let side = 0; side < 2; side++) {
    const sx = side === 0 ? -0.31 : 0.31;
    const bUp = side === 0 ? 5 : 8;
    const bLow = side === 0 ? 6 : 9;
    const bHand = side === 0 ? 7 : 10;
    const sleeveMat = 1;
    const foreMat = isJacket ? 1 : 0;
    const ph = Math.PI / 6;
    buildLoft([
      { cx: sx, cy: 0.82, cz: 0.01,  rx: 0.058, rz: 0.068, phase: ph, mat: 0, i0: bHand, w0: 0.95, i1: bLow, w1: 0.05 }, // nudillos/dedos
      { cx: sx, cy: 0.92, cz: 0.01,  rx: 0.064, rz: 0.066, phase: ph, mat: 0, i0: bHand, w0: 0.65, i1: bLow, w1: 0.35 }, // muñeca
      { cx: sx, cy: 1.04, cz: 0.0,   rx: 0.072, rz: 0.072, phase: ph, mat: foreMat, i0: bLow, w0: 0.95, i1: bHand, w1: 0.05 }, // antebrazo bajo
      { cx: sx, cy: 1.155, cz: -0.004, rx: 0.080, rz: 0.080, phase: ph, mat: foreMat, i0: bLow, w0: 0.85, i1: bUp, w1: 0.15 }, // codo inferior
      { cx: sx, cy: 1.20, cz: -0.014, rx: 0.084, rz: 0.086, phase: ph, mat: foreMat, i0: bLow, w0: 0.50, i1: bUp, w1: 0.50 }, // olécranon / codo centro
      { cx: sx, cy: 1.245, cz: -0.004, rx: 0.086, rz: 0.084, phase: ph, mat: isJacket ? 1 : 0, i0: bUp, w0: 0.85, i1: bLow, w1: 0.15 }, // codo superior
      { cx: sx, cy: 1.33, cz: 0.0,   rx: 0.095, rz: 0.095, phase: ph, mat: sleeveMat, i0: bUp, w0: 0.95, i1: 2, w1: 0.05 }, // borde manga
      { cx: sx, cy: 1.49, cz: 0.0,   rx: 0.105, rz: 0.105, phase: ph, mat: sleeveMat, i0: bUp, w0: 0.72, i1: 2, w1: 0.28 }, // deltoides
      { cx: sx * 0.78, cy: 1.54, cz: 0.0, rx: 0.095, rz: 0.095, phase: ph, mat: sleeveMat, i0: 2, w0: 0.7, i1: bUp, w1: 0.3 } // encastre hombro
    ], 6, 0, 1);
  }

  /* 3. Piernas izquierda (-X, hueso 11,12,13) y derecha (+X, hueso 14,15,16) (6 lados, triple anillo en rodilla) */
  for (let side = 0; side < 2; side++) {
    const lx = side === 0 ? -0.14 : 0.14;
    const bThigh = side === 0 ? 11 : 14;
    const bShin = side === 0 ? 12 : 15;
    const bFoot = side === 0 ? 13 : 16;
    const ph = Math.PI / 6;
    buildLoft([
      { cx: lx, cy: 0.00,  cz: 0.055, rx: 0.094, rz: 0.155, frontPush: 0.025, phase: ph, mat: 4, i0: bFoot, w0: 1 }, // suela
      { cx: lx, cy: 0.045, cz: 0.055, rx: 0.092, rz: 0.150, frontPush: 0.025, phase: ph, mat: 3, i0: bFoot, w0: 0.95, i1: bShin, w1: 0.05 }, // zapatilla
      { cx: lx, cy: 0.105, cz: 0.015, rx: 0.084, rz: 0.102, phase: ph, mat: 3, i0: bFoot, w0: 0.65, i1: bShin, w1: 0.35 }, // tobillo zapatilla
      { cx: lx, cy: 0.19,  cz: 0.0,   rx: 0.085, rz: 0.092, phase: ph, mat: 2, i0: bShin, w0: 0.95, i1: bFoot, w1: 0.05 }, // pantorrilla baja
      { cx: lx, cy: 0.29,  cz: -0.015, rx: 0.098, rz: 0.106, phase: ph, mat: 2, i0: bShin, w0: 0.95, i1: bThigh, w1: 0.05 }, // gemelo
      { cx: lx, cy: 0.385, cz: 0.004, rx: 0.095, rz: 0.100, phase: ph, mat: 2, i0: bShin, w0: 0.85, i1: bThigh, w1: 0.15 }, // rodilla inferior
      { cx: lx, cy: 0.44,  cz: 0.010, rx: 0.098, rz: 0.105, frontPush: 0.024, phase: ph, mat: 2, i0: bShin, w0: 0.52, i1: bThigh, w1: 0.48 }, // rótula / rodilla centro
      { cx: lx, cy: 0.495, cz: 0.004, rx: 0.102, rz: 0.106, phase: ph, mat: 2, i0: bThigh, w0: 0.85, i1: bShin, w1: 0.15 }, // rodilla superior
      { cx: lx, cy: 0.66,  cz: 0.0,   rx: 0.114, rz: 0.118, phase: ph, mat: 2, i0: bThigh, w0: 0.9, i1: bShin, w1: 0.1 },  // muslo
      { cx: lx, cy: 0.84,  cz: 0.0,   rx: 0.122, rz: 0.125, phase: ph, mat: 2, i0: bThigh, w0: 0.72, i1: 0, w1: 0.28 },    // cadera
      { cx: lx * 0.9, cy: 0.90, cz: 0.0, rx: 0.112, rz: 0.115, phase: ph, mat: 2, i0: 0, w0: 0.75, i1: bThigh, w1: 0.25 } // encastre pelvis
    ], 6, 4, 2);
  }

  /* Convertir a geometría no-indexada ordenada por grupo de material para facetado low-poly nítido */
  const flatPos = [];
  const flatIdx = [];
  const flatWgt = [];
  const geo = new THREE.BufferGeometry();
  let vertCursor = 0;

  for (let m = 0; m < triGroups.length; m++) {
    const tris = triGroups[m];
    const start = vertCursor;
    for (let t = 0; t < tris.length; t++) {
      const vi = tris[t];
      flatPos.push(pos[vi * 3], pos[vi * 3 + 1], pos[vi * 3 + 2]);
      flatIdx.push(sIdx[vi * 4], sIdx[vi * 4 + 1], sIdx[vi * 4 + 2], sIdx[vi * 4 + 3]);
      flatWgt.push(sWgt[vi * 4], sWgt[vi * 4 + 1], sWgt[vi * 4 + 2], sWgt[vi * 4 + 3]);
      vertCursor++;
    }
    if (tris.length > 0) {
      geo.addGroup(start, tris.length, m);
    }
  }

  geo.setAttribute('position', new THREE.Float32BufferAttribute(flatPos, 3));
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(flatIdx, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(flatWgt, 4));
  geo.computeVertexNormals();
  return markShared(geo);
}

const BODY_GEOS = {
  casual: buildBodyGeometry('casual'),
  jacket: buildBodyGeometry('jacket')
};

/* ---------- Helpers compartidos para personajes 3D (.glb) con esqueleto de 17 huesos ---------- */
function remapSkinnedGeometryToGameRig(srcMesh) {
  const geo = srcMesh.geometry.clone();
  const sIdx = geo.attributes.skinIndex;
  if (sIdx && srcMesh.skeleton && srcMesh.skeleton.bones) {
    const remap = srcMesh.skeleton.bones.map(b => (BONE_INDEX[b.name] != null ? BONE_INDEX[b.name] : 0));
    const arr = new Uint16Array(sIdx.count * 4);
    for (let i = 0; i < sIdx.count; i++) {
      arr[i * 4]     = remap[sIdx.getX(i)] || 0;
      arr[i * 4 + 1] = remap[sIdx.getY(i)] || 0;
      arr[i * 4 + 2] = remap[sIdx.getZ(i)] || 0;
      arr[i * 4 + 3] = remap[sIdx.getW(i)] || 0;
    }
    geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(arr, 4));
  }
  return markShared(geo);
}

function loadSkinnedCharacterGlb(state, url, convertMatFn, mountFn, extraPartFn = null, retryCount = 0) {
  if (state.loaded || state.loading) return;
  if (!THREE.GLTFLoader) {
    if (retryCount < 25) setTimeout(() => loadSkinnedCharacterGlb(state, url, convertMatFn, mountFn, extraPartFn, retryCount + 1), 250);
    else console.warn('GLTFLoader no disponible para ' + url);
    return;
  }
  state.loading = true;
  const loader = new THREE.GLTFLoader();
  loader.load(
    url,
    gl => {
      const parts = [];
      const matCache = new Map();
      gl.scene.updateMatrixWorld(true);
      gl.scene.traverse(o => {
        if (!o.isSkinnedMesh) return;
        const geo = remapSkinnedGeometryToGameRig(o);
        const morphPos = geo.morphAttributes && geo.morphAttributes.position;
        const morphNrm = geo.morphAttributes && geo.morphAttributes.normal;
        const morphCount = morphPos ? morphPos.length : 0;
        const hasMorphs = morphCount > 0;
        const hasMorphNormals = !!(morphNrm && morphNrm.length > 0);
        const mat = Array.isArray(o.material)
          ? o.material.map(m => convertMatFn(m, hasMorphs, hasMorphNormals, matCache))
          : convertMatFn(o.material, hasMorphs, hasMorphNormals, matCache);
        const morphDict = o.morphTargetDictionary ? Object.assign({}, o.morphTargetDictionary) : null;
        const part = {
          name: o.name || '',
          geometry: geo,
          material: mat,
          morphCount,
          morphDict
        };
        if (extraPartFn) extraPartFn(o, part);
        parts.push(part);
      });
      state.parts = parts;
      state.loaded = true;
      state.loading = false;
      const waiters = state.waiters.splice(0, state.waiters.length);
      for (let i = 0; i < waiters.length; i++) {
        mountFn(waiters[i]);
      }
    },
    undefined,
    err => {
      state.loading = false;
      state.failed = true;
      console.warn('Error cargando ' + url + ':', err);
    }
  );
}

const _IDENTITY_BIND = new THREE.Matrix4();

/* ---------- Modelo 3D Hoodie Cargo desde Blender (assets/models/personaje_hoodie_cargo.glb, 17 huesos) ---------- */
const HOODIE_CARGO_GLB_URL = 'assets/models/personaje_hoodie_cargo.glb?v=1';
const _hoodieCargoGlb = {
  loading: false,
  loaded: false,
  failed: false,
  parts: null,
  waiters: []
};

const HOODIE_CARGO_MAT_TUNING = {
  Mat_Skin:       { specular: 0x2c221b, shininess: 16 },
  Mat_Eye:        { specular: 0xffffff, shininess: 140 },
  Mat_Hair:       { specular: 0x26201c, shininess: 18, normalScale: 0.9 },
  Mat_Hoodie:     { specular: 0x16181c, shininess: 8 },
  Mat_Undershirt: { specular: 0x181a1e, shininess: 10 },
  Mat_Denim:      { specular: 0x181b22, shininess: 10, normalScale: 0.85 },
  Mat_Sneakers:   { specular: 0x30343c, shininess: 22 }
};

function convertHoodieCargoGlbMaterial(sm, _hasMorphs, _hasMorphNormals, cache) {
  const nm = (sm && sm.name) ? sm.name : '';
  const key = sm ? (sm.uuid + '|' + nm) : 'null';
  if (cache.has(key)) return cache.get(key);

  const map = sm && sm.map ? sm.map : null;
  const normalMap = sm && sm.normalMap ? sm.normalMap : null;
  if (map) {
    map.colorSpace = THREE.SRGBColorSpace;
    markShared(map);
  }
  if (normalMap) markShared(normalMap);

  const tune = HOODIE_CARGO_MAT_TUNING[nm] || { specular: 0x22262e, shininess: 14 };
  const opts = {
    map,
    normalMap,
    color: sm && sm.color ? sm.color.clone() : (map ? 0xffffff : 0xcccccc),
    specular: tune.specular,
    shininess: tune.shininess,
    side: sm && sm.side != null ? sm.side : THREE.FrontSide
  };
  if (normalMap && tune.normalScale != null) {
    opts.normalScale = new THREE.Vector2(tune.normalScale, tune.normalScale);
  }
  const mat = markShared(new THREE.MeshPhongMaterial(opts));
  mat.name = nm;
  cache.set(key, mat);
  return mat;
}

function mountHoodieCargoGlb(g) {
  if (!g || !g.rig || !g.rig.hoodieCargoGroup) return;
  const rig = g.rig;
  if (!_hoodieCargoGlb.loaded) {
    if (_hoodieCargoGlb.waiters.indexOf(g) < 0) _hoodieCargoGlb.waiters.push(g);
    loadSkinnedCharacterGlb(_hoodieCargoGlb, HOODIE_CARGO_GLB_URL, convertHoodieCargoGlbMaterial, mountHoodieCargoGlb);
    return;
  }
  if (!rig.hoodieCargoMounted) {
    rig.hoodieCargoMounted = true;
    const parts = _hoodieCargoGlb.parts || [];
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      const sm = new THREE.SkinnedMesh(part.geometry, part.material);
      sm.name = part.name;
      sm.frustumCulled = false;
      sm.castShadow = !!(rig.useClassicGlb || (rig.baseOpts && rig.baseOpts.castShadow));
      sm.receiveShadow = true;
      sm.bind(rig.skeleton, _IDENTITY_BIND);
      rig.hoodieCargoGroup.add(sm);
    }
  }
  const active = (rig.skin === 'hoodie_cargo');
  rig.hoodieCargoGroup.visible = active;
  if (active) {
    rig.mesh.visible = false;
    rig.headVisuals.visible = false;
  }
}

/* ---------- Modelo 3D Capucha Lentes desde Blender (assets/models/personaje_capucha_lentes.glb, 17 huesos) ---------- */
const CAPUCHA_LENTES_GLB_URL = 'assets/models/personaje_capucha_lentes.glb?v=1';
const _capuchaLentesGlb = {
  loading: false,
  loaded: false,
  failed: false,
  parts: null,
  waiters: []
};

const CAPUCHA_LENTES_MAT_TUNING = {
  Mat_Skin:             { specular: 0x2c221b, shininess: 16 },
  Mat_Cap:              { specular: 0x16181c, shininess: 10 },
  Mat_Sunglasses_Frame: { specular: 0x626872, shininess: 56 },
  Mat_Sunglasses_Lens:  { specular: 0xd0dce8, shininess: 145 },
  Mat_Hoodie:           { specular: 0x16181c, shininess: 8 },
  Mat_Hoodie_Dark:      { specular: 0x14161a, shininess: 8 },
  Mat_Undershirt:       { specular: 0x181a1e, shininess: 10 },
  Mat_Hoodie_Cord:      { specular: 0x181a1e, shininess: 10 },
  Mat_Pants:            { specular: 0x16181e, shininess: 10 },
  Mat_Sneaker_Sole:     { specular: 0x2c2e34, shininess: 18 },
  Mat_Sneaker_Upper:    { specular: 0x242830, shininess: 16 },
  Mat_Sneaker_Panel:    { specular: 0x242830, shininess: 16 },
  Mat_Sneaker_Laces:    { specular: 0x1e2024, shininess: 12 }
};

function convertCapuchaLentesGlbMaterial(sm, _hasMorphs, _hasMorphNormals, cache) {
  const nm = (sm && sm.name) ? sm.name : '';
  const key = sm ? (sm.uuid + '|' + nm) : 'null';
  if (cache.has(key)) return cache.get(key);

  const map = sm && sm.map ? sm.map : null;
  const normalMap = sm && sm.normalMap ? sm.normalMap : null;
  if (map) {
    map.colorSpace = THREE.SRGBColorSpace;
    markShared(map);
  }
  if (normalMap) markShared(normalMap);

  const tune = CAPUCHA_LENTES_MAT_TUNING[nm] || { specular: 0x22262e, shininess: 14 };
  const opts = {
    map,
    normalMap,
    color: sm && sm.color ? sm.color.clone() : (map ? 0xffffff : 0xcccccc),
    specular: tune.specular,
    shininess: tune.shininess,
    side: sm && sm.side != null ? sm.side : THREE.FrontSide
  };
  const mat = markShared(new THREE.MeshPhongMaterial(opts));
  mat.name = nm;
  cache.set(key, mat);
  return mat;
}

function mountCapuchaLentesGlb(g) {
  if (!g || !g.rig || !g.rig.capuchaLentesGroup) return;
  const rig = g.rig;
  if (!_capuchaLentesGlb.loaded) {
    if (_capuchaLentesGlb.waiters.indexOf(g) < 0) _capuchaLentesGlb.waiters.push(g);
    loadSkinnedCharacterGlb(_capuchaLentesGlb, CAPUCHA_LENTES_GLB_URL, convertCapuchaLentesGlbMaterial, mountCapuchaLentesGlb);
    return;
  }
  if (!rig.capuchaLentesMounted) {
    rig.capuchaLentesMounted = true;
    const parts = _capuchaLentesGlb.parts || [];
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      const sm = new THREE.SkinnedMesh(part.geometry, part.material);
      sm.name = part.name;
      sm.frustumCulled = false;
      sm.castShadow = !!(rig.useClassicGlb || (rig.baseOpts && rig.baseOpts.castShadow));
      sm.receiveShadow = true;
      sm.bind(rig.skeleton, _IDENTITY_BIND);
      rig.capuchaLentesGroup.add(sm);
    }
  }
  const active = (rig.skin === 'capucha_lentes');
  rig.capuchaLentesGroup.visible = active;
  if (active) {
    rig.mesh.visible = false;
    rig.headVisuals.visible = false;
  }
}

/* ---------- Modelo 3D Clásico del jugador desde Blender (assets/models/character_brasil.glb, 17 huesos + 5 shape keys) ---------- */
const CLASSIC_GLB_URL = 'assets/models/character_brasil.glb';
const _classicGlb = {
  loading: false,
  loaded: false,
  failed: false,
  parts: null,
  waiters: []
};

function convertClassicGlbMaterial(sm, hasMorphs, hasMorphNormals, cache) {
  const nm = (sm && sm.name) ? sm.name : '';
  const isShirt = nm === 'Mat_Brasil_Polo' || nm === 'Mat_ClassicShirt';
  const key = (sm ? sm.uuid : 'null') + '|' + (hasMorphs ? 1 : 0) + '|' + (hasMorphNormals ? 1 : 0);
  if (!isShirt && cache.has(key)) return cache.get(key);

  const map = sm && sm.map ? sm.map : null;
  const normalMap = sm && sm.normalMap ? sm.normalMap : null;
  if (map) {
    map.colorSpace = THREE.SRGBColorSpace;
    markShared(map);
  }
  if (normalMap) markShared(normalMap);

  const opts = {
    map,
    normalMap,
    color: map ? 0xffffff : (sm && sm.color ? sm.color.clone() : 0xcccccc),
    specular: 0x2a2e36,
    shininess: 18,
    side: sm && sm.side != null ? sm.side : THREE.FrontSide
  };

  if (isShirt) {
    opts.color = 0xffffff;
    opts.specular = 0x20242c;
    opts.shininess = 14;
    if (normalMap) opts.normalScale = new THREE.Vector2(0.95, 0.95);
  } else if (nm === 'Mat_Brasil_RoyalBlue' || nm === 'Mat_Brasil_Shorts') {
    opts.specular = 0x1e2838;
    opts.shininess = 14;
  } else if (nm === 'Mat_Brasil_CapNavy') {
    opts.specular = 0x1c2230;
    opts.shininess = 14;
  } else if (nm === 'Mat_Brasil_Skin' || nm === 'Mat_Brasil_Face') {
    opts.specular = 0x3d3026;
    opts.shininess = 20;
  } else if (nm === 'Mat_Brasil_Hair') {
    opts.specular = 0x2e2824;
    opts.shininess = 20;
  } else if (nm === 'Mat_Brasil_ChainSilver') {
    opts.emissive = 0x1c2026;
    opts.specular = 0xf2f6fa;
    opts.shininess = 130;
  } else if (nm === 'Mat_Brasil_Socks') {
    opts.specular = 0x181a1e;
    opts.shininess = 10;
  } else if (nm === 'Mat_Brasil_SneakerUpper' || nm === 'Mat_Brasil_SneakerWhite') {
    opts.specular = 0x383e48;
    opts.shininess = 28;
  } else if (nm === 'Mat_Brasil_SneakerDark') {
    opts.specular = 0x1a1e26;
    opts.shininess = 14;
  }

  const mat = new THREE.MeshPhongMaterial(opts);
  mat.name = nm;
  if (!isShirt) {
    markShared(mat);
    cache.set(key, mat);
  }
  return mat;
}

function tagClassicShirtPart(o, part) {
  const rawMats = Array.isArray(o.material) ? o.material : [o.material];
  part.isShirtPart = rawMats.some(m => m && (m.name === 'Mat_Brasil_Polo' || m.name === 'Mat_ClassicShirt'));
}

function applyClassicExpression(g, e) {
  if (!g || !g.rig || !g.rig.classicMorphMeshes) return;
  const list = g.rig.classicMorphMeshes;
  const wSmile  = (e === 1) ? 0.95 : 0.0;
  const wScared = (e === 2) ? 0.95 : 0.0;
  const wCombat = (e === 3) ? 0.95 : 0.0;
  const wKO     = (e === 4) ? 1.00 : 0.0;
  const wCrazy  = (e === 5) ? 0.95 : 0.0;
  for (let i = 0; i < list.length; i++) {
    const sm = list[i];
    const dict = sm.morphTargetDictionary;
    const inf = sm.morphTargetInfluences;
    if (!dict || !inf) continue;
    if (dict.Smile != null)  inf[dict.Smile]  = wSmile;
    if (dict.Scared != null) inf[dict.Scared] = wScared;
    if (dict.Combat != null) inf[dict.Combat] = wCombat;
    if (dict.KO != null)     inf[dict.KO]     = wKO;
    if (dict.Crazy != null)  inf[dict.Crazy]  = wCrazy;
  }
}

function mountClassicPlayerGlb(g) {
  if (!g || !g.rig || !g.rig.classicGroup) return;
  const rig = g.rig;
  if (!_classicGlb.loaded) {
    if (_classicGlb.waiters.indexOf(g) < 0) _classicGlb.waiters.push(g);
    loadSkinnedCharacterGlb(_classicGlb, CLASSIC_GLB_URL, convertClassicGlbMaterial, mountClassicPlayerGlb, tagClassicShirtPart);
    return;
  }
  if (!rig.classicGlbMounted) {
    rig.classicGlbMounted = true;
    rig.classicMorphMeshes = [];
    rig.classicShirtMat = null;
    const parts = _classicGlb.parts || [];
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      let mat = part.material;
      if (part.isShirtPart) {
        if (Array.isArray(mat)) {
          mat = mat.map(m => {
            if (m && (m.name === 'Mat_Brasil_Polo' || m.name === 'Mat_ClassicShirt')) {
              const cloned = m.clone();
              rig.classicShirtMat = cloned;
              return cloned;
            }
            return m;
          });
        } else if (mat && (mat.name === 'Mat_Brasil_Polo' || mat.name === 'Mat_ClassicShirt')) {
          mat = mat.clone();
          rig.classicShirtMat = mat;
        }
      }
      const sm = new THREE.SkinnedMesh(part.geometry, mat);
      sm.name = part.name;
      sm.frustumCulled = false;
      sm.castShadow = true;
      sm.receiveShadow = true;
      if (part.morphCount > 0) {
        sm.morphTargetDictionary = part.morphDict;
        sm.morphTargetInfluences = new Array(part.morphCount).fill(0);
        rig.classicMorphMeshes.push(sm);
      }
      sm.bind(rig.skeleton, _IDENTITY_BIND);
      rig.classicGroup.add(sm);
    }
  }
  if (rig.classicShirtMat) {
    rig.classicShirtMat.color.setHex(rig.currentShirtCol != null ? rig.currentShirtCol : rig.baseShirtCol);
  }
  const active = (rig.skin === 'classic');
  rig.classicGroup.visible = active;
  if (active) {
    rig.mesh.visible = false;
    rig.headVisuals.visible = false;
  }
  applyClassicExpression(g, g.fe || 0);
}

/* ---------- Modelo 3D NPC Gian desde Blender (assets/models/gian.glb, 17 huesos) ---------- */
const GIAN_GLB_URL = 'assets/models/gian.glb';
const _gianGlb = {
  loading: false,
  loaded: false,
  failed: false,
  parts: null,
  waiters: []
};

const GIAN_MAT_TUNING = {
  Mat_Gian_EyeWhite:  { specular: 0x606670, shininess: 90 },
  Mat_Gian_EyeDark:   { specular: 0x606670, shininess: 90 },
  Mat_Gian_WhiteSole: { specular: 0x484e58, shininess: 36 },
  Mat_Gian_Buttons:   { specular: 0x3e4450, shininess: 30 },
  Mat_Gian_Skin:      { specular: 0x32261e, shininess: 18 },
  Mat_Gian_Mouth:     { specular: 0x32261e, shininess: 18 },
  Mat_Gian_Hair:      { specular: 0x26221e, shininess: 16 },
  Mat_Gian_Shirt:     { specular: 0x1a1d24, shininess: 12 },
  Mat_Gian_Pants:     { specular: 0x1a1d24, shininess: 12 },
  Mat_Gian_ShoeUpper: { specular: 0x1a1d24, shininess: 14 }
};

function convertGianGlbMaterial(sm, _hasMorphs, _hasMorphNormals, cache) {
  const nm = (sm && sm.name) ? sm.name : '';
  const key = sm ? (sm.uuid + '|' + nm) : 'null';
  if (cache.has(key)) return cache.get(key);

  const tune = GIAN_MAT_TUNING[nm] || { specular: 0x22262e, shininess: 16 };
  const mat = markShared(new THREE.MeshPhongMaterial({
    color: sm && sm.color ? sm.color.clone() : 0xcccccc,
    specular: tune.specular,
    shininess: tune.shininess,
    side: sm && sm.side != null ? sm.side : THREE.FrontSide
  }));
  mat.name = nm;
  cache.set(key, mat);
  return mat;
}

function mountGianGlb(g) {
  if (!g || !g.rig || !g.rig.gianGroup) return;
  const rig = g.rig;
  if (!_gianGlb.loaded) {
    if (_gianGlb.waiters.indexOf(g) < 0) _gianGlb.waiters.push(g);
    loadSkinnedCharacterGlb(_gianGlb, GIAN_GLB_URL, convertGianGlbMaterial, mountGianGlb);
    return;
  }
  if (!rig.gianMounted) {
    rig.gianMounted = true;
    const parts = _gianGlb.parts || [];
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      const sm = new THREE.SkinnedMesh(part.geometry, part.material);
      sm.name = part.name;
      sm.frustumCulled = false;
      sm.castShadow = !!(rig.baseOpts && rig.baseOpts.castShadow);
      sm.receiveShadow = true;
      sm.bind(rig.skeleton, _IDENTITY_BIND);
      rig.gianGroup.add(sm);
    }
  }
  const active = (rig.skin === 'gian');
  rig.gianGroup.visible = active;
  if (active) {
    rig.mesh.visible = false;
    rig.headVisuals.visible = false;
  }
}

/* ---------- Modelo 3D NPC Alexandro desde Blender (assets/models/alexandro.glb, 17 huesos) ---------- */
const ALEXANDRO_GLB_URL = 'assets/models/alexandro.glb';
const _alexandroGlb = {
  loading: false,
  loaded: false,
  failed: false,
  parts: null,
  waiters: []
};

const ALEXANDRO_MAT_TUNING = {
  Mat_Coat_Exterior: { specular: 0x1a1d24, shininess: 10 },
  Mat_Coat_Lining:   { specular: 0x261214, shininess: 12 },
  Mat_Coat_Zipper:   { specular: 0x554040, shininess: 42 },
  Mat_Coat_Sleeve:   { specular: 0x1a1d24, shininess: 10 },
  Mat_TShirt:        { specular: 0x14161b, shininess: 8 },
  Mat_Cap:           { specular: 0x24221e, shininess: 10 },
  Mat_Cap_Strap:     { specular: 0x24221e, shininess: 12 },
  Mat_Hair:          { specular: 0x26221e, shininess: 18 },
  Mat_Head_Skin:     { specular: 0x32261e, shininess: 18 },
  Mat_Body_Skin:     { specular: 0x32261e, shininess: 18 },
  Mat_Shorts:        { specular: 0x181a20, shininess: 10 },
  Mat_Shorts_Stripe: { specular: 0x22201c, shininess: 14 },
  Mat_Socks:         { specular: 0x14161a, shininess: 8 },
  Mat_Sneaker_Upper: { specular: 0x2a2e36, shininess: 20 },
  Mat_Sneaker_Cage:  { specular: 0x484f5a, shininess: 44 },
  Mat_Sneaker_Lace:  { specular: 0x22262c, shininess: 14 },
  Mat_Sneaker_Sole:  { specular: 0x626b78, shininess: 76 }
};

function convertAlexandroGlbMaterial(sm, _hasMorphs, _hasMorphNormals, cache) {
  const nm = (sm && sm.name) ? sm.name : '';
  const key = sm ? (sm.uuid + '|' + nm) : 'null';
  if (cache.has(key)) return cache.get(key);

  const map = sm && sm.map ? sm.map : null;
  if (map) {
    map.colorSpace = THREE.SRGBColorSpace;
    markShared(map);
  }
  const tune = ALEXANDRO_MAT_TUNING[nm] || { specular: 0x22262e, shininess: 16 };
  const mat = markShared(new THREE.MeshPhongMaterial({
    map,
    color: map ? 0xffffff : (sm && sm.color ? sm.color.clone() : 0xcccccc),
    specular: tune.specular,
    shininess: tune.shininess,
    side: sm && sm.side != null ? sm.side : THREE.FrontSide
  }));
  mat.name = nm;
  cache.set(key, mat);
  return mat;
}

function mountAlexandroGlb(g) {
  if (!g || !g.rig || !g.rig.alexandroGroup) return;
  const rig = g.rig;
  if (!_alexandroGlb.loaded) {
    if (_alexandroGlb.waiters.indexOf(g) < 0) _alexandroGlb.waiters.push(g);
    loadSkinnedCharacterGlb(_alexandroGlb, ALEXANDRO_GLB_URL, convertAlexandroGlbMaterial, mountAlexandroGlb);
    return;
  }
  if (!rig.alexandroMounted) {
    rig.alexandroMounted = true;
    const parts = _alexandroGlb.parts || [];
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      const sm = new THREE.SkinnedMesh(part.geometry, part.material);
      sm.name = part.name;
      sm.frustumCulled = false;
      sm.castShadow = !!(rig.baseOpts && rig.baseOpts.castShadow);
      sm.receiveShadow = true;
      sm.bind(rig.skeleton, _IDENTITY_BIND);
      rig.alexandroGroup.add(sm);
    }
  }
  const active = (rig.skin === 'alexandro');
  rig.alexandroGroup.visible = active;
  if (active) {
    rig.mesh.visible = false;
    rig.headVisuals.visible = false;
  }
}

/* ---------- Modelo 3D NPC Deiongress desde Blender (assets/models/personaje_deiongress.glb, 17 huesos) ---------- */
const DEIONGRESS_GLB_URL = 'assets/models/personaje_deiongress.glb?v=2';
const _deiongressGlb = {
  loading: false,
  loaded: false,
  failed: false,
  parts: null,
  waiters: []
};

const DEIONGRESS_MAT_TUNING = {
  TShirt_Mat:          { specular: 0x16181d, shininess: 8 },
  Raglan_Piping_Mat:   { specular: 0x181a1e, shininess: 10 },
  Jeans_Mat:           { specular: 0x181a1f, shininess: 10 },
  Sneaker_Leather_Mat: { specular: 0x2a2e36, shininess: 22 },
  Sneaker_Sole_Mat:    { specular: 0x1a1c20, shininess: 12 },
  Silver_Chain_Mat:    { specular: 0xf2f6fa, shininess: 120, emissive: 0x181c22 },
  Hair_Mat:            { specular: 0x26201c, shininess: 18 },
  Eyebrow_Mat:         { specular: 0x1a1412, shininess: 12 },
  Skin_Face_Mat:       { specular: 0x30241c, shininess: 16 },
  Skin_Mat:            { specular: 0x30241c, shininess: 16 },
  Eye_Mat:             { specular: 0xffffff, shininess: 140 },
  Eyelash_Mat:         { specular: 0x181210, shininess: 12 }
};

function convertDeiongressGlbMaterial(sm, _hasMorphs, _hasMorphNormals, cache) {
  const nm = (sm && sm.name) ? sm.name : '';
  const key = sm ? (sm.uuid + '|' + nm) : 'null';
  if (cache.has(key)) return cache.get(key);

  const map = sm && sm.map ? sm.map : null;
  if (map) {
    map.colorSpace = THREE.SRGBColorSpace;
    markShared(map);
  }
  const tune = DEIONGRESS_MAT_TUNING[nm] || { specular: 0x22262e, shininess: 16 };
  const opts = {
    map,
    color: map ? 0xffffff : (sm && sm.color ? sm.color.clone() : 0xcccccc),
    specular: tune.specular,
    shininess: tune.shininess,
    side: sm && sm.side != null ? sm.side : THREE.FrontSide
  };
  if (tune.emissive != null) opts.emissive = tune.emissive;
  const mat = markShared(new THREE.MeshPhongMaterial(opts));
  mat.name = nm;
  cache.set(key, mat);
  return mat;
}

function loadDeiongressGlb(retryCount = 0) {
  if (_deiongressGlb.loaded || _deiongressGlb.loading) return;
  if (!THREE.GLTFLoader) {
    if (retryCount < 25) setTimeout(() => loadDeiongressGlb(retryCount + 1), 250);
    else console.warn('GLTFLoader no disponible para ' + DEIONGRESS_GLB_URL);
    return;
  }
  _deiongressGlb.loading = true;
  const loader = new THREE.GLTFLoader();
  loader.load(
    DEIONGRESS_GLB_URL,
    gl => {
      const parts = [];
      const matCache = new Map();
      gl.scene.updateMatrixWorld(true);
      gl.scene.traverse(o => {
        if (!o.isSkinnedMesh) return;
        const geo = remapSkinnedGeometryToGameRig(o);
        const mat = Array.isArray(o.material)
          ? o.material.map(m => convertDeiongressGlbMaterial(m, false, false, matCache))
          : convertDeiongressGlbMaterial(o.material, false, false, matCache);
        parts.push({ name: o.name || '', geometry: geo, material: mat });
      });
      _deiongressGlb.parts = parts;
      _deiongressGlb.loaded = true;
      _deiongressGlb.loading = false;
      const waiters = _deiongressGlb.waiters.splice(0, _deiongressGlb.waiters.length);
      for (let i = 0; i < waiters.length; i++) mountDeiongressGlb(waiters[i]);
    },
    undefined,
    err => {
      _deiongressGlb.loading = false;
      _deiongressGlb.failed = true;
      console.warn('Error cargando ' + DEIONGRESS_GLB_URL + ':', err);
    }
  );
}

function mountDeiongressGlb(g) {
  if (!g || !g.rig || !g.rig.deiongressGroup) return;
  const rig = g.rig;
  if (!_deiongressGlb.loaded) {
    if (_deiongressGlb.waiters.indexOf(g) < 0) _deiongressGlb.waiters.push(g);
    loadDeiongressGlb();
    return;
  }
  if (!rig.deiongressMounted) {
    rig.deiongressMounted = true;
    const parts = _deiongressGlb.parts || [];
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      const sm = new THREE.SkinnedMesh(part.geometry, part.material);
      sm.name = part.name;
      sm.frustumCulled = false;
      sm.castShadow = !!(rig.baseOpts && rig.baseOpts.castShadow);
      sm.receiveShadow = true;
      sm.bind(rig.skeleton, _IDENTITY_BIND);
      rig.deiongressGroup.add(sm);
    }
  }
  const active = (rig.skin === 'deiongress');
  rig.deiongressGroup.visible = active;
  if (active) {
    rig.mesh.visible = false;
    rig.headVisuals.visible = false;
  }
}

/* ---------- Modelo 3D NPC Portugal desde Blender (assets/models/personaje_portugal.glb, 17 huesos) ---------- */
const PORTUGAL_GLB_URL = 'assets/models/personaje_portugal.glb?v=1';
const _portugalGlb = {
  loading: false,
  loaded: false,
  failed: false,
  parts: null,
  waiters: []
};

const PORTUGAL_MAT_TUNING = {
  Mat_Eye:         { specular: 0xffffff, shininess: 145 },
  Mat_FaceSkin:    { specular: 0x261c16, shininess: 16 },
  Mat_BodySkin:    { specular: 0x261c16, shininess: 14 },
  Mat_EarSkin:     { specular: 0x2a1c16, shininess: 14 },
  Mat_EyelidSkin:  { specular: 0x241a15, shininess: 14 },
  Mat_Hair:        { specular: 0x261e18, shininess: 18 },
  Mat_BrowHair:    { specular: 0x1a1410, shininess: 12 },
  Mat_Jersey:      { specular: 0x221616, shininess: 12 },
  Mat_GreenCollar: { specular: 0x142218, shininess: 10 },
  Mat_GoldPiping:  { specular: 0xd8bc5a, shininess: 64 },
  Mat_Shorts:      { specular: 0x142218, shininess: 10 },
  Mat_Socks:       { specular: 0x1a1212, shininess: 8 },
  Mat_BootLeather: { specular: 0x423836, shininess: 36 },
  Mat_BootLaces:   { specular: 0x241616, shininess: 10 },
  Mat_BootSole:    { specular: 0x4a4e52, shininess: 32 },
  Mat_BootStuds:   { specular: 0x38663a, shininess: 38 }
};

function convertPortugalGlbMaterial(sm, _hasMorphs, _hasMorphNormals, cache) {
  const nm = (sm && sm.name) ? sm.name : '';
  const key = sm ? (sm.uuid + '|' + nm) : 'null';
  if (cache.has(key)) return cache.get(key);

  const map = sm && sm.map ? sm.map : null;
  if (map) {
    map.colorSpace = THREE.SRGBColorSpace;
    markShared(map);
  }
  const tune = PORTUGAL_MAT_TUNING[nm] || { specular: 0x22262e, shininess: 14 };
  const mat = markShared(new THREE.MeshPhongMaterial({
    map,
    color: map ? 0xffffff : (sm && sm.color ? sm.color.clone() : 0xcccccc),
    specular: tune.specular,
    shininess: tune.shininess,
    side: sm && sm.side != null ? sm.side : THREE.FrontSide
  }));
  mat.name = nm;
  cache.set(key, mat);
  return mat;
}

function mountPortugalGlb(g) {
  if (!g || !g.rig || !g.rig.portugalGroup) return;
  const rig = g.rig;
  if (!_portugalGlb.loaded) {
    if (_portugalGlb.waiters.indexOf(g) < 0) _portugalGlb.waiters.push(g);
    loadSkinnedCharacterGlb(_portugalGlb, PORTUGAL_GLB_URL, convertPortugalGlbMaterial, mountPortugalGlb);
    return;
  }
  if (!rig.portugalMounted) {
    rig.portugalMounted = true;
    const parts = _portugalGlb.parts || [];
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      const sm = new THREE.SkinnedMesh(part.geometry, part.material);
      sm.name = part.name;
      sm.frustumCulled = false;
      sm.castShadow = !!(rig.baseOpts && rig.baseOpts.castShadow);
      sm.receiveShadow = true;
      sm.bind(rig.skeleton, _IDENTITY_BIND);
      rig.portugalGroup.add(sm);
    }
  }
  const active = (rig.skin === 'portugal');
  rig.portugalGroup.visible = active;
  if (active) {
    rig.mesh.visible = false;
    rig.headVisuals.visible = false;
  }
}

/* ---------- Modelo 3D NPC Pelado desde Blender (assets/models/npc_pelado.glb, 17 huesos) ---------- */
const PELADO_GLB_URL = 'assets/models/npc_pelado.glb?v=1';
const _peladoGlb = {
  loading: false,
  loaded: false,
  failed: false,
  parts: null,
  waiters: []
};

const PELADO_MAT_TUNING = {
  Mat_Bald_Face:   { specular: 0x2c221b, shininess: 16 },
  Mat_Bald_Skin:   { specular: 0x2c221b, shininess: 16 },
  Mat_Bald_Tank:   { specular: 0x16181c, shininess: 8 },
  Mat_Bald_Sweats: { specular: 0x15171b, shininess: 8 },
  Mat_Bald_Trim:   { specular: 0x181a1e, shininess: 10 },
  Mat_Bald_Sandal: { specular: 0x2e3034, shininess: 22 },
  Mat_Bald_Sole:   { specular: 0x1a1b1f, shininess: 12 }
};

function convertPeladoGlbMaterial(sm, _hasMorphs, _hasMorphNormals, cache) {
  const nm = (sm && sm.name) ? sm.name : '';
  const key = sm ? (sm.uuid + '|' + nm) : 'null';
  if (cache.has(key)) return cache.get(key);

  const map = sm && sm.map ? sm.map : null;
  if (map) {
    map.colorSpace = THREE.SRGBColorSpace;
    markShared(map);
  }
  const tune = PELADO_MAT_TUNING[nm] || { specular: 0x22262e, shininess: 14 };
  const mat = markShared(new THREE.MeshPhongMaterial({
    map,
    color: map ? 0xffffff : (sm && sm.color ? sm.color.clone() : 0xcccccc),
    specular: tune.specular,
    shininess: tune.shininess,
    side: sm && sm.side != null ? sm.side : THREE.FrontSide
  }));
  mat.name = nm;
  cache.set(key, mat);
  return mat;
}

function mountPeladoGlb(g) {
  if (!g || !g.rig || !g.rig.peladoGroup) return;
  const rig = g.rig;
  if (!_peladoGlb.loaded) {
    if (_peladoGlb.waiters.indexOf(g) < 0) _peladoGlb.waiters.push(g);
    loadSkinnedCharacterGlb(_peladoGlb, PELADO_GLB_URL, convertPeladoGlbMaterial, mountPeladoGlb);
    return;
  }
  if (!rig.peladoMounted) {
    rig.peladoMounted = true;
    const parts = _peladoGlb.parts || [];
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      const sm = new THREE.SkinnedMesh(part.geometry, part.material);
      sm.name = part.name;
      sm.frustumCulled = false;
      sm.castShadow = !!(rig.baseOpts && rig.baseOpts.castShadow);
      sm.receiveShadow = true;
      sm.bind(rig.skeleton, _IDENTITY_BIND);
      rig.peladoGroup.add(sm);
    }
  }
  const active = (rig.skin === 'pelado');
  rig.peladoGroup.visible = active;
  if (active) {
    rig.mesh.visible = false;
    rig.headVisuals.visible = false;
  }
}

/* ---------- Modelo 3D NPC Steampunk desde Blender (assets/models/npc_steampunk.glb, 17 huesos) ---------- */
const STEAMPUNK_GLB_URL = 'assets/models/npc_steampunk.glb?v=1';
const _steampunkGlb = {
  loading: false,
  loaded: false,
  failed: false,
  parts: null,
  waiters: []
};

const STEAMPUNK_MAT_TUNING = {
  Mat_Elder_Face:     { specular: 0x2c221b, shininess: 16 },
  Mat_Elder_Skin:     { specular: 0x2c221b, shininess: 16 },
  Mat_Elder_Beard:    { specular: 0x1e1d1a, shininess: 10 },
  Mat_Elder_Cardigan: { specular: 0x141518, shininess: 8 },
  Mat_Elder_Rib:      { specular: 0x141518, shininess: 8 },
  Mat_Elder_Shirt:    { specular: 0x14161a, shininess: 12 },
  Mat_Elder_Toggle:   { specular: 0x4a3826, shininess: 30 },
  Mat_Elder_Leather:  { specular: 0x52565e, shininess: 56 },
  Mat_Elder_Boot:     { specular: 0x4c5058, shininess: 52 },
  Mat_Elder_Hat:      { specular: 0x1a1a1d, shininess: 16 },
  Mat_Elder_Brass:    { specular: 0xe8c474, shininess: 96 },
  Mat_Elder_Band:     { specular: 0x3a2a1c, shininess: 26 },
  Mat_Elder_Lens:     { specular: 0xc8dce8, shininess: 140 }
};

function convertSteampunkGlbMaterial(sm, _hasMorphs, _hasMorphNormals, cache) {
  const nm = (sm && sm.name) ? sm.name : '';
  const key = sm ? (sm.uuid + '|' + nm) : 'null';
  if (cache.has(key)) return cache.get(key);

  const map = sm && sm.map ? sm.map : null;
  if (map) {
    map.colorSpace = THREE.SRGBColorSpace;
    markShared(map);
  }
  const tune = STEAMPUNK_MAT_TUNING[nm] || { specular: 0x22262e, shininess: 14 };
  const mat = markShared(new THREE.MeshPhongMaterial({
    map,
    color: map ? 0xffffff : (sm && sm.color ? sm.color.clone() : 0xcccccc),
    specular: tune.specular,
    shininess: tune.shininess,
    side: sm && sm.side != null ? sm.side : THREE.FrontSide
  }));
  mat.name = nm;
  cache.set(key, mat);
  return mat;
}

function mountSteampunkGlb(g) {
  if (!g || !g.rig || !g.rig.steampunkGroup) return;
  const rig = g.rig;
  if (!_steampunkGlb.loaded) {
    if (_steampunkGlb.waiters.indexOf(g) < 0) _steampunkGlb.waiters.push(g);
    loadSkinnedCharacterGlb(_steampunkGlb, STEAMPUNK_GLB_URL, convertSteampunkGlbMaterial, mountSteampunkGlb);
    return;
  }
  if (!rig.steampunkMounted) {
    rig.steampunkMounted = true;
    const parts = _steampunkGlb.parts || [];
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      const sm = new THREE.SkinnedMesh(part.geometry, part.material);
      sm.name = part.name;
      sm.frustumCulled = false;
      sm.castShadow = !!(rig.baseOpts && rig.baseOpts.castShadow);
      sm.receiveShadow = true;
      sm.bind(rig.skeleton, _IDENTITY_BIND);
      rig.steampunkGroup.add(sm);
    }
  }
  const active = (rig.skin === 'steampunk');
  rig.steampunkGroup.visible = active;
  if (active) {
    rig.mesh.visible = false;
    rig.headVisuals.visible = false;
  }
}

/* ---------- Modelo 3D NPC Anuel desde Blender (assets/models/personaje_anuel.glb, 17 huesos) ---------- */
const ANUEL_GLB_URL = 'assets/models/personaje_anuel.glb?v=1';
const _anuelGlb = {
  loading: false,
  loaded: false,
  failed: false,
  parts: null,
  waiters: []
};

const ANUEL_MAT_TUNING = {
  Mat_Anuel_Skin:         { specular: 0x32251c, shininess: 18 },
  Mat_Anuel_Hair:         { specular: 0x241e1a, shininess: 18 },
  Mat_Anuel_Beard:        { specular: 0x1e1a16, shininess: 14 },
  Mat_Anuel_GlassFrame:   { specular: 0xb8bec8, shininess: 86 },
  Mat_Anuel_GlassLens:    { specular: 0xe6f0fa, shininess: 155 },
  Mat_Anuel_GlassEmblem:  { specular: 0xfff0c2, shininess: 140, emissive: 0x18140a },
  Mat_Anuel_IcedSilver:   { specular: 0xffffff, shininess: 160, emissive: 0x22262e },
  Mat_Anuel_Turtleneck:   { specular: 0x1c1e22, shininess: 10 },
  Mat_Anuel_PendantHeart: { specular: 0xffd6d6, shininess: 130, emissive: 0x22080a },
  Mat_Anuel_RoseGold:     { specular: 0xffe0c4, shininess: 145, emissive: 0x1e120c },
  Mat_Anuel_Jacket:       { specular: 0x22201c, shininess: 12 },
  Mat_Anuel_JacketSnap:   { specular: 0xd8dce4, shininess: 110 },
  Mat_Anuel_JacketPatch:  { specular: 0x24211c, shininess: 14 },
  Mat_Anuel_WatchDial:    { specular: 0xe8f2ff, shininess: 140, emissive: 0x101824 },
  Mat_Anuel_Jeans:        { specular: 0x1e1c18, shininess: 10 },
  Mat_Anuel_SneakerSole:  { specular: 0x2e3036, shininess: 22 },
  Mat_Anuel_SneakerUpper: { specular: 0x3a3e46, shininess: 28 },
  Mat_Anuel_SneakerPanel: { specular: 0x32363e, shininess: 24 },
  Mat_Anuel_SneakerLaces: { specular: 0x222428, shininess: 14 }
};

function convertAnuelGlbMaterial(sm, _hasMorphs, _hasMorphNormals, cache) {
  const nm = (sm && sm.name) ? sm.name : '';
  const key = sm ? (sm.uuid + '|' + nm) : 'null';
  if (cache.has(key)) return cache.get(key);

  const map = sm && sm.map ? sm.map : null;
  const normalMap = sm && sm.normalMap ? sm.normalMap : null;
  if (map) {
    map.colorSpace = THREE.SRGBColorSpace;
    markShared(map);
  }
  if (normalMap) markShared(normalMap);

  const tune = ANUEL_MAT_TUNING[nm] || { specular: 0x22262e, shininess: 16 };
  const opts = {
    map,
    normalMap,
    color: sm && sm.color ? sm.color.clone() : (map ? 0xffffff : 0xcccccc),
    specular: tune.specular,
    shininess: tune.shininess,
    side: sm && sm.side != null ? sm.side : THREE.FrontSide
  };
  if (tune.emissive != null) opts.emissive = tune.emissive;
  if (sm && sm.emissive && (sm.emissive.r + sm.emissive.g + sm.emissive.b > 0.02)) {
    opts.emissive = sm.emissive.clone();
  }
  const mat = markShared(new THREE.MeshPhongMaterial(opts));
  mat.name = nm;
  cache.set(key, mat);
  return mat;
}

function mountAnuelGlb(g) {
  if (!g || !g.rig || !g.rig.anuelGroup) return;
  const rig = g.rig;
  if (!_anuelGlb.loaded) {
    if (_anuelGlb.waiters.indexOf(g) < 0) _anuelGlb.waiters.push(g);
    loadSkinnedCharacterGlb(_anuelGlb, ANUEL_GLB_URL, convertAnuelGlbMaterial, mountAnuelGlb);
    return;
  }
  if (!rig.anuelMounted) {
    rig.anuelMounted = true;
    const parts = _anuelGlb.parts || [];
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      const sm = new THREE.SkinnedMesh(part.geometry, part.material);
      sm.name = part.name;
      sm.frustumCulled = false;
      sm.castShadow = !!(rig.baseOpts && rig.baseOpts.castShadow);
      sm.receiveShadow = true;
      sm.bind(rig.skeleton, _IDENTITY_BIND);
      rig.anuelGroup.add(sm);
    }
  }
  const active = (rig.skin === 'anuel');
  rig.anuelGroup.visible = active;
  if (active) {
    rig.mesh.visible = false;
    rig.headVisuals.visible = false;
  }
}

/* ---------- Clips de animación desde Blender (assets/models/humanoid_anims.glb, compartidos por todos los humanoides) ---------- */
const HUMANOID_ANIMS_GLB_URL = 'assets/models/humanoid_anims.glb';
const _animLib = {
  loading: false,
  loaded: false,
  failed: false,
  clips: Object.create(null)
};

/* Scratch objects sin alocaciones por frame para muestreo rápido de clips */
const _qK0 = new THREE.Quaternion();
const _qK1 = new THREE.Quaternion();
const _qS = new THREE.Quaternion();
const _qS2 = new THREE.Quaternion();
const _qAdd = new THREE.Quaternion();
const _eAdd = new THREE.Euler(0, 0, 0, 'YXZ');
const _vPos = new THREE.Vector3();
const _vPos2 = new THREE.Vector3();
const _TWO_PI = Math.PI * 2;
const _KEY_HINT = { i0: 0, i1: 0, alpha: 0 };

function compileBlenderClip(clip) {
  const rotTracks = new Array(BONE_DEFS.length).fill(null);
  let hipPosTrack = null;
  const tracks = clip.tracks || [];
  for (let i = 0; i < tracks.length; i++) {
    const tr = tracks[i];
    if (!tr || !tr.name || !tr.times || !tr.times.length) continue;
    const dot = tr.name.lastIndexOf('.');
    if (dot < 0) continue;
    const rawNode = tr.name.slice(0, dot);
    const prop = tr.name.slice(dot + 1);
    const slash = rawNode.lastIndexOf('/');
    const boneName = slash >= 0 ? rawNode.slice(slash + 1) : rawNode;
    const idx = BONE_INDEX[boneName];
    if (idx == null) continue;
    if (prop === 'quaternion' && tr.values && tr.values.length >= tr.times.length * 4) {
      rotTracks[idx] = { times: tr.times, values: tr.values };
    } else if (prop === 'position' && idx === 0 && tr.values && tr.values.length >= tr.times.length * 3) {
      hipPosTrack = { times: tr.times, values: tr.values };
    }
  }
  return {
    name: clip.name,
    duration: clip.duration > 1e-4 ? clip.duration : 1.0,
    rotTracks,
    hipPosTrack
  };
}

function loadHumanoidAnimsGlb(retryCount = 0) {
  if (_animLib.loaded || _animLib.loading) return;
  if (!THREE.GLTFLoader) {
    if (retryCount < 25) setTimeout(() => loadHumanoidAnimsGlb(retryCount + 1), 250);
    else console.warn('GLTFLoader no disponible para humanoid_anims.glb');
    return;
  }
  _animLib.loading = true;
  const loader = new THREE.GLTFLoader();
  loader.load(
    HUMANOID_ANIMS_GLB_URL,
    gl => {
      const anims = gl && gl.animations ? gl.animations : [];
      for (let i = 0; i < anims.length; i++) {
        const compiled = compileBlenderClip(anims[i]);
        _animLib.clips[compiled.name] = compiled;
      }
      _animLib.loaded = true;
      _animLib.loading = false;
    },
    undefined,
    err => {
      _animLib.loading = false;
      _animLib.failed = true;
      console.warn('Error cargando assets/models/humanoid_anims.glb:', err);
    }
  );
}

/* ---------- Clips de apuntado realista desde Blender 3.6 (assets/models/weapon_aim_anims.glb) ---------- */
const WEAPON_AIM_ANIMS_GLB_URL = 'assets/models/weapon_aim_anims.glb';
const _aimLib = {
  loading: false,
  loaded: false,
  failed: false,
  clips: Object.create(null)
};

/* Huesos del tren superior usados en la máscara de apuntado (incluye simulación de clavículas en upperArmL/R) */
const AIM_UPPER_BONES = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]; // spine, chest, neck, head, armL(3), armR(3)
const AIM_PITCH_UP_RAD = 38 * Math.PI / 180;
const AIM_PITCH_DN_RAD = 34 * Math.PI / 180;
const _qAim0 = new THREE.Quaternion();
const _qAim1 = new THREE.Quaternion();
const _qAim2 = new THREE.Quaternion();
const _vAim0 = new THREE.Vector3();
const _vAim1 = new THREE.Vector3();
const _vAim2 = new THREE.Vector3();
const _vBindTmp = new THREE.Vector3();

/* Scratch y constantes para pose relajada (1 mano en cortas, 2 manos con IK en largas) */
const _Q_GUN_M = new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2, 0, 0));
const _Q_LONG_SLOT = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0.16, 0));
const _V_FOREND_AK = new THREE.Vector3(0.035, 0.030, 0.332);
const _V_FOREND_ESC = new THREE.Vector3(0.050, 0.025, 0.365);
const _eRelTmp = new THREE.Euler(0, 0, 0, 'XYZ');
const _qRelUaL = new THREE.Quaternion();
const _qRelLaL = new THREE.Quaternion();
const _qRelHandL = new THREE.Quaternion();
const _qRelUaR = new THREE.Quaternion();
const _qRelLaR = new THREE.Quaternion();
const _qRelHandR = new THREE.Quaternion();
const _vRelElbow = new THREE.Vector3();
const _vRelHand = new THREE.Vector3();
const _vRelGun = new THREE.Vector3();
const _vRelSlot = new THREE.Vector3();
const _vRelForend = new THREE.Vector3();
const _qRelFore = new THREE.Quaternion();
const _qRelHand = new THREE.Quaternion();
const _qRelGun = new THREE.Quaternion();
const _qRelSlot = new THREE.Quaternion();
const _vIkDir = new THREE.Vector3();
const _vIkPole = new THREE.Vector3();
const _vIkElbowDir = new THREE.Vector3();
const _vIkUpper = new THREE.Vector3();
const _vIkFore = new THREE.Vector3();
const _vIkX = new THREE.Vector3();
const _vIkY = new THREE.Vector3();
const _vIkZ = new THREE.Vector3();
const _mIkBasis = new THREE.Matrix4();

function solveRelaxedArmIKQuats(shoulderPos, targetChest, poleX, poleY, poleZ, outUpperQ, outLowerQ) {
  const L1 = 0.30;
  const L2 = 0.305;
  _vIkDir.subVectors(targetChest, shoulderPos);
  const rawDist = _vIkDir.length();
  if (rawDist < 1e-4) return false;
  _vIkDir.divideScalar(rawDist);

  const d = cl(rawDist, 0.10, L1 + L2 - 0.008);
  const cosBend = cl((d * d - L1 * L1 - L2 * L2) / (2 * L1 * L2), -0.985, 0.985);
  const bend = Math.acos(cosBend);
  const cosAlpha = cl((d * d + L1 * L1 - L2 * L2) / (2 * L1 * d), -1, 1);
  const alpha = Math.acos(cosAlpha);

  _vIkPole.set(poleX, poleY, poleZ);
  _vIkElbowDir.copy(_vIkPole).addScaledVector(_vIkDir, -_vIkPole.dot(_vIkDir));
  if (_vIkElbowDir.lengthSq() < 1e-6) {
    _vIkElbowDir.set(poleX >= 0 ? 1 : -1, -0.5, -0.5);
  }
  _vIkElbowDir.normalize();

  _vIkUpper.copy(_vIkDir).multiplyScalar(Math.cos(alpha)).addScaledVector(_vIkElbowDir, Math.sin(alpha)).normalize();
  _vIkFore.copy(_vIkDir).multiplyScalar(d).addScaledVector(_vIkUpper, -L1);
  if (_vIkFore.lengthSq() > 1e-6) _vIkFore.normalize();
  else _vIkFore.copy(_vIkUpper);

  _vIkY.copy(_vIkUpper).negate();
  _vIkZ.copy(_vIkFore).addScaledVector(_vIkUpper, -_vIkFore.dot(_vIkUpper));
  if (_vIkZ.lengthSq() < 1e-6) {
    _vIkZ.copy(_vIkElbowDir).negate();
  }
  _vIkZ.normalize();
  _vIkX.crossVectors(_vIkY, _vIkZ).normalize();
  _vIkZ.crossVectors(_vIkX, _vIkY).normalize();

  _mIkBasis.makeBasis(_vIkX, _vIkY, _vIkZ);
  outUpperQ.setFromRotationMatrix(_mIkBasis);
  _eRelTmp.set(-bend, 0, 0, 'YXZ');
  outLowerQ.setFromEuler(_eRelTmp);
  return true;
}

function computeRelaxedRightArmQuats(wkey, timeSec, isMoving, outUaQ, outLaQ, outHandQ) {
  const breath = Math.sin(timeSec * 1.9);
  if (wkey === 'esc' || wkey === 'ak') {
    const moveBob = isMoving ? Math.sin(timeSec * 8.5) : 0;
    const moveSway = isMoving ? Math.cos(timeSec * 4.25) : 0;
    _eRelTmp.set(-0.14 + breath * 0.014 + moveBob * 0.032, 1.06 + moveSway * 0.028, -0.14, 'XYZ');
    outUaQ.setFromEuler(_eRelTmp);
    _eRelTmp.set(-0.98 - breath * 0.018 - moveBob * 0.036, 0, 0, 'XYZ');
    outLaQ.setFromEuler(_eRelTmp);
    _eRelTmp.set(-0.16, -0.46, 0.16 + moveSway * 0.018, 'XYZ');
    outHandQ.setFromEuler(_eRelTmp);
  } else if (wkey === 'smg') {
    _eRelTmp.set(-0.10 + breath * 0.018, 0.06, -0.12, 'XYZ');
    outUaQ.setFromEuler(_eRelTmp);
    _eRelTmp.set(-0.28 - breath * 0.024, 0, 0, 'XYZ');
    outLaQ.setFromEuler(_eRelTmp);
    _eRelTmp.set(-0.14, 0, -0.06, 'XYZ');
    outHandQ.setFromEuler(_eRelTmp);
  } else {
    _eRelTmp.set(-0.08 + breath * 0.018, 0.04, -0.09, 'XYZ');
    outUaQ.setFromEuler(_eRelTmp);
    _eRelTmp.set(-0.26 - breath * 0.024, 0, 0, 'XYZ');
    outLaQ.setFromEuler(_eRelTmp);
    _eRelTmp.set(-0.18, 0, -0.04, 'XYZ');
    outHandQ.setFromEuler(_eRelTmp);
  }
}

function computeLongForendInChestSpace(upperArmL, lowerArmL, handL, wkey, outTarget) {
  _vRelElbow.set(0, -0.30, 0).applyQuaternion(upperArmL.quaternion).add(upperArmL.position);
  _qRelFore.copy(upperArmL.quaternion).multiply(lowerArmL.quaternion);
  _vRelHand.set(0, -0.27, 0).applyQuaternion(_qRelFore).add(_vRelElbow);
  _qRelHand.copy(_qRelFore).multiply(handL.quaternion);
  _vRelGun.set(0, -0.05, 0.01).applyQuaternion(_qRelHand).add(_vRelHand);
  _qRelGun.copy(_qRelHand).multiply(_Q_GUN_M);
  _vRelSlot.set(0.01, 0.03, -0.02).applyQuaternion(_qRelGun).add(_vRelGun);
  _qRelSlot.copy(_qRelGun).multiply(_Q_LONG_SLOT);
  outTarget.copy(wkey === 'ak' ? _V_FOREND_AK : _V_FOREND_ESC).applyQuaternion(_qRelSlot).add(_vRelSlot);
  return outTarget;
}

function compileAimClip(clip) {
  const rotTracks = new Array(BONE_DEFS.length).fill(null);
  const posTracks = new Array(BONE_DEFS.length).fill(null);
  const tracks = clip.tracks || [];
  for (let i = 0; i < tracks.length; i++) {
    const tr = tracks[i];
    if (!tr || !tr.name || !tr.times || !tr.times.length) continue;
    const dot = tr.name.lastIndexOf('.');
    if (dot < 0) continue;
    const rawNode = tr.name.slice(0, dot);
    const prop = tr.name.slice(dot + 1);
    const slash = rawNode.lastIndexOf('/');
    const boneName = slash >= 0 ? rawNode.slice(slash + 1) : rawNode;
    const idx = BONE_INDEX[boneName];
    if (idx == null) continue;
    if (prop === 'quaternion' && tr.values && tr.values.length >= tr.times.length * 4) {
      rotTracks[idx] = { times: tr.times, values: tr.values };
    } else if (prop === 'position' && (idx === 5 || idx === 8) && tr.values && tr.values.length >= tr.times.length * 3) {
      posTracks[idx] = { times: tr.times, values: tr.values };
    }
  }
  return {
    name: clip.name,
    duration: clip.duration > 1e-4 ? clip.duration : 1.0,
    rotTracks,
    posTracks
  };
}

function loadWeaponAimAnimsGlb(retryCount = 0) {
  if (_aimLib.loaded || _aimLib.loading) return;
  if (!THREE.GLTFLoader) {
    if (retryCount < 25) setTimeout(() => loadWeaponAimAnimsGlb(retryCount + 1), 250);
    else console.warn('GLTFLoader no disponible para weapon_aim_anims.glb');
    return;
  }
  _aimLib.loading = true;
  const loader = new THREE.GLTFLoader();
  loader.load(
    WEAPON_AIM_ANIMS_GLB_URL,
    gl => {
      const anims = gl && gl.animations ? gl.animations : [];
      for (let i = 0; i < anims.length; i++) {
        const compiled = compileAimClip(anims[i]);
        _aimLib.clips[compiled.name] = compiled;
      }
      _aimLib.loaded = true;
      _aimLib.loading = false;
    },
    undefined,
    err => {
      _aimLib.loading = false;
      _aimLib.failed = true;
      console.warn('Error cargando assets/models/weapon_aim_anims.glb:', err);
    }
  );
}

export function resetShoulderPositions(g, dt = 0.016) {
  if (!g || !g.rig) return;
  const { boneList, bindPos } = g.rig;
  const k = 1 - Math.exp(-16 * Math.min(dt || 0.016, 0.05));
  for (let s = 0; s < 2; s++) {
    const idx = s === 0 ? 5 : 8;
    const b = boneList[idx];
    const bp = bindPos[idx];
    if (!b || !bp) continue;
    if (Math.abs(b.position.x - bp[0]) > 1e-5 || Math.abs(b.position.y - bp[1]) > 1e-5 || Math.abs(b.position.z - bp[2]) > 1e-5) {
      b.position.x += (bp[0] - b.position.x) * k;
      b.position.y += (bp[1] - b.position.y) * k;
      b.position.z += (bp[2] - b.position.z) * k;
    }
  }
}

/* Superpone las animaciones de apuntado de Blender 3.6 sobre el tren superior (cabeza, hombros y brazos)
   mezclando porte relajado (1 mano en cortas, 2 manos con IK en largas), porte listo (hip), apuntado ADS (center)
   y aim-offset vertical (up/down) con respiración viva */
export function applyWeaponAim(g, weaponKey, opts = {}, dt = 0.016) {
  if (!g || !g.rig || g.rig.ragdoll) return false;
  if (!_aimLib.loaded) {
    if (!_aimLib.loading && !_aimLib.failed) loadWeaponAimAnimsGlb();
    return false;
  }

  const wkey = (weaponKey === 'esc' || weaponKey === 'ak' || weaponKey === 'smg') ? weaponKey : 'pist';
  const cHip = _aimLib.clips['Aim_' + wkey + '_hip'];
  const cCenter = _aimLib.clips['Aim_' + wkey + '_center'];
  if (!cHip || !cCenter) return false;
  const cUp = _aimLib.clips['Aim_' + wkey + '_up'];
  const cDown = _aimLib.clips['Aim_' + wkey + '_down'];

  const rawAimT = cl(opts.aimT != null ? opts.aimT : 0, 0, 1);
  const rawReadyT = cl(opts.readyT != null ? opts.readyT : 1, 0, 1);
  const effReadyT = Math.max(rawReadyT, rawAimT);
  const sReady = effReadyT * effReadyT * (3 - 2 * effReadyT);
  const relaxedAmt = 1 - sReady;
  const weight = cl(opts.weight != null ? opts.weight : 1, 0, 1);
  if (weight <= 1e-4) return true;

  /* Curvas escalonadas orgánicas: hombros se arman primero -> brazos encuadran -> cabeza apoya cheek-weld */
  const sArm = rawAimT * rawAimT * (3 - 2 * rawAimT);
  const shU = cl(rawAimT * 1.18, 0, 1);
  const sShoulder = shU * shU * (3 - 2 * shU);
  const hdU = cl((rawAimT - 0.10) / 0.90, 0, 1);
  const sHead = hdU * hdU * (3 - 2 * hdU);

  const pitch = cl(opts.pitch || 0, -AIM_PITCH_DN_RAD, AIM_PITCH_UP_RAD);
  const pitchClip = pitch >= 0 ? cUp : cDown;
  const pitchAmt = pitch >= 0
    ? cl(pitch / AIM_PITCH_UP_RAD, 0, 1)
    : cl(-pitch / AIM_PITCH_DN_RAD, 0, 1);

  const timeSec = opts.time || 0;
  const tHip = ((timeSec % cHip.duration) + cHip.duration) % cHip.duration;
  const tCen = ((timeSec % cCenter.duration) + cCenter.duration) % cCenter.duration;
  const tPit = pitchClip ? (((timeSec % pitchClip.duration) + pitchClip.duration) % pitchClip.duration) : 0;

  const isMoving = !!opts.isMoving;
  const hipPitchInfluence = opts.hipPitch ? cl(opts.hipPitch, 0, 1) : 0;
  const isLongWeapon = (wkey === 'esc' || wkey === 'ak');
  const hipLeftFree = !isLongWeapon;
  const { boneList, bindPos } = g.rig;

  /* Restaurar escala de pecho para evitar distorsión con la respiración procedural */
  const ch = boneList[2];
  if (ch && (ch.scale.x !== 1 || ch.scale.y !== 1 || ch.scale.z !== 1)) {
    ch.scale.set(1, 1, 1);
  }

  /* Simulación de clavículas primero (para que IK del brazo izquierdo en armas largas use la posición exacta de hombro) */
  const posK = 1 - Math.exp(-18 * Math.min(dt || 0.016, 0.05));
  for (let s = 0; s < 2; s++) {
    const idx = s === 0 ? 5 : 8;
    const bone = boneList[idx];
    const bp = bindPos[idx];
    if (!bone || !bp) continue;
    _vBindTmp.set(bp[0], bp[1], bp[2]);

    const pHip = cHip.posTracks[idx];
    const pCen = cCenter.posTracks[idx];
    const pPit = (pitchClip && pitchAmt > 1e-4) ? pitchClip.posTracks[idx] : null;

    if ((!pHip && !pCen) || sReady <= 1e-4) {
      bone.position.lerp(_vBindTmp, posK);
      continue;
    }

    if (pCen) {
      sampleTrackPos(pCen, tCen, _vAim1);
      if (pPit) {
        sampleTrackPos(pPit, tPit, _vAim2);
        _vAim1.lerp(_vAim2, pitchAmt);
      }
    } else {
      _vAim1.copy(_vBindTmp);
    }

    if (pHip) {
      sampleTrackPos(pHip, tHip, _vAim0);
    } else {
      _vAim0.copy(_vBindTmp);
    }

    _vAim0.lerp(_vAim1, sShoulder);
    _vBindTmp.lerp(_vAim0, weight * sReady);
    bone.position.lerp(_vBindTmp, posK);
  }

  if (relaxedAmt > 1e-4) {
    computeRelaxedRightArmQuats(wkey, timeSec, isMoving, _qRelUaL, _qRelLaL, _qRelHandL);
  }

  let longIkReady = false;
  for (let k = 0; k < AIM_UPPER_BONES.length; k++) {
    const idx = AIM_UPPER_BONES[k];
    const bone = boneList[idx];

    /* Justo antes de procesar el brazo izquierdo (armR: 8,9,10) en armas largas relajadas,
       resolver IK exacta hacia el guardamanos del arma según la pose actual del brazo derecho */
    if (idx === 8 && isLongWeapon && relaxedAmt > 1e-4) {
      computeLongForendInChestSpace(boneList[5], boneList[6], boneList[7], wkey, _vRelForend);
      longIkReady = solveRelaxedArmIKQuats(boneList[8].position, _vRelForend, 0.55, -0.75, -0.45, _qRelUaR, _qRelLaR);
      _eRelTmp.set(0.14, 0.12, 0.06, 'XYZ');
      _qRelHandR.setFromEuler(_eRelTmp);
    }

    const trHip = cHip.rotTracks[idx];
    const trCen = cCenter.rotTracks[idx];
    if (!trHip && !trCen) continue;

    /* Determinar factor hip->ADS según zona anatómica */
    const isHeadZone = idx === 3 || idx === 4;
    const isTorsoZone = idx === 1 || idx === 2;
    const isLeftArm = idx >= 8 && idx <= 10;
    const mixAim = isHeadZone ? sHead : (isTorsoZone ? sShoulder : sArm);

    /* Peso de capa sobre la animación base (Idle/Walk/Run):
       - Cuando está relajado (sReady = 0), torso y cabeza siguen 100% libres con Idle/Walk/Run
       - En Glock/Uzi relajada caminando/corriendo, el brazo derecho conserva balanceo natural
       - En Glock/Uzi sin apuntar, el brazo izquierdo (armR) queda 100% libre para Walk/Run/Idle */
    let layerW = weight;
    if (isLeftArm && hipLeftFree) {
      layerW = weight * sArm;
    } else if (idx === 1) {
      layerW = weight * sReady * (isMoving ? (0.35 + 0.35 * sShoulder) : (0.55 + 0.40 * sShoulder));
    } else if (idx === 2) {
      layerW = weight * sReady * (isMoving ? (0.55 + 0.38 * sShoulder) : (0.70 + 0.28 * sShoulder));
    } else if (isHeadZone) {
      layerW = weight * sReady * (0.25 + 0.75 * Math.max(sHead, hipPitchInfluence * 0.65));
    } else if (hipLeftFree && idx === 5 && relaxedAmt > 1e-4) {
      layerW = weight * ((isMoving ? 0.50 : 0.90) * relaxedAmt + sReady);
    } else if (hipLeftFree && idx === 6 && relaxedAmt > 1e-4) {
      layerW = weight * ((isMoving ? 0.72 : 0.92) * relaxedAmt + sReady);
    }
    if (layerW <= 1e-4) continue;

    /* Muestrear pose ADS (center mezclada con up/down según pitch de cámara) */
    if (trCen) {
      sampleTrackQuat(trCen, tCen, _qAim1);
      if (pitchClip && pitchAmt > 1e-4) {
        const trPit = pitchClip.rotTracks[idx];
        if (trPit) {
          sampleTrackQuat(trPit, tPit, _qAim2);
          _qAim1.slerp(_qAim2, pitchAmt);
        }
      }
    }

    if (isLeftArm && hipLeftFree && trCen) {
      /* En Glock/Uzi, al apuntar el brazo izquierdo entra directo desde la pose de marcha/idle hacia ADS */
      bone.quaternion.slerp(_qAim1, layerW);
    } else if (trHip && trCen) {
      sampleTrackQuat(trHip, tHip, _qAim0);
      /* Si dispara desde la cadera o en 1ª persona sin ADS, inclinar sutilmente con el pitch */
      if (hipPitchInfluence > 1e-4 && sReady > 1e-4 && pitchClip && pitchAmt > 1e-4 && mixAim < 0.99) {
        const trPit = pitchClip.rotTracks[idx];
        if (trPit) {
          sampleTrackQuat(trPit, tPit, _qAim2);
          _qAim0.slerp(_qAim2, pitchAmt * hipPitchInfluence * 0.65 * sReady);
        }
      }
      /* Mezclar con porte relajado cuando no apunta ni dispara */
      if (relaxedAmt > 1e-4) {
        if (idx === 5) _qAim0.slerp(_qRelUaL, relaxedAmt);
        else if (idx === 6) _qAim0.slerp(_qRelLaL, relaxedAmt);
        else if (idx === 7) _qAim0.slerp(_qRelHandL, relaxedAmt);
        else if (longIkReady && idx === 8) _qAim0.slerp(_qRelUaR, relaxedAmt);
        else if (longIkReady && idx === 9) _qAim0.slerp(_qRelLaR, relaxedAmt);
        else if (longIkReady && idx === 10) _qAim0.slerp(_qRelHandR, relaxedAmt);
      }
      _qAim0.slerp(_qAim1, mixAim);
      bone.quaternion.slerp(_qAim0, layerW);
    } else if (trCen) {
      bone.quaternion.slerp(_qAim1, layerW);
    } else if (trHip) {
      sampleTrackQuat(trHip, tHip, _qAim0);
      if (relaxedAmt > 1e-4) {
        if (idx === 5) _qAim0.slerp(_qRelUaL, relaxedAmt);
        else if (idx === 6) _qAim0.slerp(_qRelLaL, relaxedAmt);
        else if (idx === 7) _qAim0.slerp(_qRelHandL, relaxedAmt);
        else if (longIkReady && idx === 8) _qAim0.slerp(_qRelUaR, relaxedAmt);
        else if (longIkReady && idx === 9) _qAim0.slerp(_qRelLaR, relaxedAmt);
        else if (longIkReady && idx === 10) _qAim0.slerp(_qRelHandR, relaxedAmt);
      }
      bone.quaternion.slerp(_qAim0, layerW);
    }
  }

  return true;
}

/* ---------- Recoil visual realista (resorte amortiguado por arma y pose) ---------- */
const WEAPON_RECOIL_PROFILES = {
  pist: { backImp: 0.34, pitchImp: 0.77, rollImp: 0.19, maxBack: 0.026, maxPitch: 0.062, maxRoll: 0.022, stiffness: 290, damping: 27, armScale: 0.85 },
  esc:  { backImp: 0.72, pitchImp: 1.27, rollImp: 0.25, maxBack: 0.052, maxPitch: 0.105, maxRoll: 0.032, stiffness: 210, damping: 23, armScale: 1.0 },
  smg:  { backImp: 0.25, pitchImp: 0.40, rollImp: 0.15, maxBack: 0.020, maxPitch: 0.040, maxRoll: 0.018, stiffness: 320, damping: 29, armScale: 0.65 },
  ak:   { backImp: 0.36, pitchImp: 0.55, rollImp: 0.16, maxBack: 0.032, maxPitch: 0.050, maxRoll: 0.020, stiffness: 260, damping: 26, armScale: 0.78 }
};

function ensureWeaponRecoilState(g) {
  if (!g._weaponRecoil) {
    g._weaponRecoil = { back: 0, backVel: 0, pitch: 0, pitchVel: 0, roll: 0, rollVel: 0 };
  }
  return g._weaponRecoil;
}

export function resetWeaponRecoil(g) {
  if (!g || !g._weaponRecoil) return;
  const st = g._weaponRecoil;
  st.back = st.backVel = 0;
  st.pitch = st.pitchVel = 0;
  st.roll = st.rollVel = 0;
}

export function triggerWeaponRecoil(g, weaponKey, isAiming = false) {
  if (!g) return;
  const prof = WEAPON_RECOIL_PROFILES[weaponKey] || WEAPON_RECOIL_PROFILES.pist;
  const st = ensureWeaponRecoilState(g);
  const aimMul = isAiming ? 0.72 : 1.0;
  const backHeadroom = cl(1 - (st.back / prof.maxBack) * 0.65, 0.25, 1);
  const pitchHeadroom = cl(1 - (st.pitch / prof.maxPitch) * 0.65, 0.25, 1);
  st.backVel += prof.backImp * aimMul * backHeadroom;
  st.pitchVel += prof.pitchImp * aimMul * pitchHeadroom;
  st.rollVel += (Math.random() * 2 - 1) * prof.rollImp * aimMul;
}

export function stepWeaponRecoil(g, weaponKey, dt, opts = {}) {
  if (!g || !g.rig || !g._weaponRecoil) return false;
  const st = g._weaponRecoil;
  const prof = WEAPON_RECOIL_PROFILES[weaponKey] || WEAPON_RECOIL_PROFILES.pist;

  const totalDt = Math.min(Math.max(dt || 0, 0), 0.05);
  if (totalDt > 0) {
    const steps = Math.max(1, Math.ceil(totalDt * 120));
    const h = totalDt / steps;
    const k = prof.stiffness;
    const d = prof.damping;
    for (let s = 0; s < steps; s++) {
      st.backVel += (-k * st.back - d * st.backVel) * h;
      st.back += st.backVel * h;
      if (st.back < 0) { st.back = 0; if (st.backVel < 0) st.backVel = 0; }
      else if (st.back > prof.maxBack) { st.back = prof.maxBack; if (st.backVel > 0) st.backVel = 0; }

      st.pitchVel += (-k * st.pitch - d * st.pitchVel) * h;
      st.pitch += st.pitchVel * h;
      if (st.pitch < 0) { st.pitch = 0; if (st.pitchVel < 0) st.pitchVel = 0; }
      else if (st.pitch > prof.maxPitch) { st.pitch = prof.maxPitch; if (st.pitchVel > 0) st.pitchVel = 0; }

      st.rollVel += (-k * 1.15 * st.roll - d * 1.05 * st.rollVel) * h;
      st.roll += st.rollVel * h;
      if (st.roll > prof.maxRoll) { st.roll = prof.maxRoll; if (st.rollVel > 0) st.rollVel = 0; }
      else if (st.roll < -prof.maxRoll) { st.roll = -prof.maxRoll; if (st.rollVel < 0) st.rollVel = 0; }
    }
  }

  const active = (
    st.back > 1e-5 || Math.abs(st.backVel) > 1e-4 ||
    st.pitch > 1e-5 || Math.abs(st.pitchVel) > 1e-4 ||
    Math.abs(st.roll) > 1e-5 || Math.abs(st.rollVel) > 1e-4
  );
  if (!active) {
    resetWeaponRecoil(g);
    return false;
  }

  const b = g.rig.bones;
  const twoHanded = weaponKey === 'esc' || weaponKey === 'ak' || (weaponKey === 'pist' && !!opts.aiming);
  const fpAds = !!opts.fpAds;

  /* En 3ª persona o desde la cadera, los brazos absorben el golpe sin torcer el agarre */
  if (!fpAds && b) {
    const armK = prof.armScale * (opts.aiming ? 0.80 : 1.0);
    const armLift = st.pitch * armK;
    const armBack = st.back * 4.5 * armK;
    b.upperArmL.rotation.x -= armLift * 0.70 - armBack * 0.25;
    b.lowerArmL.rotation.x -= armBack * 0.55 + armLift * 0.15;
    b.handL.rotation.x -= armLift * 0.35;
    if (twoHanded) {
      b.upperArmR.rotation.x -= armLift * 0.70 - armBack * 0.25;
      b.lowerArmR.rotation.x -= armBack * 0.45 + armLift * 0.15;
    }
  }

  /* Retroceso directo sobre el modelo del arma (en local: -Z hacia atrás, -X eleva el cañón) */
  const slot = opts.slot;
  if (slot) {
    const slotPitchMul = fpAds ? 0.88 : 0.65;
    const slotBackMul = fpAds ? 0.92 : 1.0;
    slot.translateZ(-st.back * slotBackMul);
    slot.rotateX(-st.pitch * slotPitchMul);
    slot.rotateZ(st.roll * (fpAds ? 0.55 : 0.9));
  }
  return true;
}

export function applyWeaponRecoil(g, weaponKey, t) {
  return false;
}

function findKeyframeSpan(times, t) {
  const n = times.length;
  if (n <= 1 || t <= times[0]) {
    _KEY_HINT.i0 = 0; _KEY_HINT.i1 = 0; _KEY_HINT.alpha = 0;
    return _KEY_HINT;
  }
  const last = n - 1;
  if (t >= times[last]) {
    _KEY_HINT.i0 = last; _KEY_HINT.i1 = last; _KEY_HINT.alpha = 0;
    return _KEY_HINT;
  }
  let lo = 0, hi = last;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (times[mid] <= t) lo = mid;
    else hi = mid;
  }
  const t0 = times[lo], t1 = times[hi];
  _KEY_HINT.i0 = lo;
  _KEY_HINT.i1 = hi;
  _KEY_HINT.alpha = t1 > t0 ? (t - t0) / (t1 - t0) : 0;
  return _KEY_HINT;
}

function sampleClipToRig(rig, clip, t, blend, opts) {
  const boneList = rig.boneList;
  const rotTracks = clip.rotTracks;
  const noArm = !!(opts && opts.noArm);
  const lockArmL = noArm || !!(opts && opts.lockArmL);
  const lockArmR = noArm || !!(opts && opts.lockArmR);
  const neckYaw = opts && opts.neckYaw ? opts.neckYaw : 0;
  const headYaw = opts && opts.headYaw ? opts.headYaw : 0;
  const hipBlend = opts && opts.hipBlend != null ? opts.hipBlend : blend;

  /* Restaurar escala de pecho (la respiración ahora es esquelética desde Blender) */
  const ch = boneList[2];
  if (ch.scale.x !== 1 || ch.scale.y !== 1 || ch.scale.z !== 1) {
    ch.scale.set(1, 1, 1);
  }

  for (let i = 0; i < boneList.length; i++) {
    if (lockArmL && i >= 5 && i <= 7) continue;
    if (lockArmR && i >= 8 && i <= 10) continue;
    const tr = rotTracks[i];
    if (!tr) continue;
    const span = findKeyframeSpan(tr.times, t);
    const v = tr.values;
    const o0 = span.i0 * 4;
    _qK0.set(v[o0], v[o0 + 1], v[o0 + 2], v[o0 + 3]);
    if (span.i1 !== span.i0 && span.alpha > 0) {
      const o1 = span.i1 * 4;
      _qK1.set(v[o1], v[o1 + 1], v[o1 + 2], v[o1 + 3]);
      _qS.copy(_qK0).slerp(_qK1, span.alpha);
    } else {
      _qS.copy(_qK0);
    }
    if (i === 3 && neckYaw) {
      _eAdd.set(0, neckYaw, 0);
      _qAdd.setFromEuler(_eAdd);
      _qS.multiply(_qAdd);
    } else if (i === 4 && headYaw) {
      _eAdd.set(0, headYaw, 0);
      _qAdd.setFromEuler(_eAdd);
      _qS.multiply(_qAdd);
    }
    boneList[i].quaternion.slerp(_qS, blend);
  }

  const ht = clip.hipPosTrack;
  if (ht) {
    const span = findKeyframeSpan(ht.times, t);
    const v = ht.values;
    const o0 = span.i0 * 3;
    if (span.i1 !== span.i0 && span.alpha > 0) {
      const o1 = span.i1 * 3;
      const a = span.alpha;
      _vPos.set(
        v[o0] + (v[o1] - v[o0]) * a,
        v[o0 + 1] + (v[o1 + 1] - v[o0 + 1]) * a,
        v[o0 + 2] + (v[o1 + 2] - v[o0 + 2]) * a
      );
    } else {
      _vPos.set(v[o0], v[o0 + 1], v[o0 + 2]);
    }
    boneList[0].position.lerp(_vPos, hipBlend);
  }
}

function sampleTrackQuat(tr, t, outQ) {
  const span = findKeyframeSpan(tr.times, t);
  const v = tr.values;
  const o0 = span.i0 * 4;
  _qK0.set(v[o0], v[o0 + 1], v[o0 + 2], v[o0 + 3]);
  if (span.i1 !== span.i0 && span.alpha > 0) {
    const o1 = span.i1 * 4;
    _qK1.set(v[o1], v[o1 + 1], v[o1 + 2], v[o1 + 3]);
    outQ.copy(_qK0).slerp(_qK1, span.alpha);
  } else {
    outQ.copy(_qK0);
  }
}

function sampleTrackPos(ht, t, outV) {
  const span = findKeyframeSpan(ht.times, t);
  const v = ht.values;
  const o0 = span.i0 * 3;
  if (span.i1 !== span.i0 && span.alpha > 0) {
    const o1 = span.i1 * 3;
    const a = span.alpha;
    outV.set(
      v[o0] + (v[o1] - v[o0]) * a,
      v[o0 + 1] + (v[o1 + 1] - v[o0 + 1]) * a,
      v[o0 + 2] + (v[o1 + 2] - v[o0 + 2]) * a
    );
  } else {
    outV.set(v[o0], v[o0 + 1], v[o0 + 2]);
  }
}

/* Mezcla continua de 2 clips sincronizados en fase (ej. Walk + WalkTurnL/R o Run + RunTurnL/R) */
function sampleBlendedClipsToRig(rig, clipA, clipB, t, clipMix, blend, opts) {
  if (!clipB || clipMix <= 0.005) {
    sampleClipToRig(rig, clipA, t, blend, opts);
    return;
  }
  const mix = cl(clipMix, 0, 1);
  const boneList = rig.boneList;
  const rotA = clipA.rotTracks;
  const rotB = clipB.rotTracks;
  const noArm = !!(opts && opts.noArm);
  const lockArmL = noArm || !!(opts && opts.lockArmL);
  const lockArmR = noArm || !!(opts && opts.lockArmR);
  const hipBlend = opts && opts.hipBlend != null ? opts.hipBlend : blend;

  const ch = boneList[2];
  if (ch.scale.x !== 1 || ch.scale.y !== 1 || ch.scale.z !== 1) {
    ch.scale.set(1, 1, 1);
  }

  for (let i = 0; i < boneList.length; i++) {
    if (lockArmL && i >= 5 && i <= 7) continue;
    if (lockArmR && i >= 8 && i <= 10) continue;
    const trA = rotA[i];
    if (!trA) continue;
    sampleTrackQuat(trA, t, _qS);
    const trB = rotB[i];
    if (trB) {
      sampleTrackQuat(trB, t, _qS2);
      _qS.slerp(_qS2, mix);
    }
    boneList[i].quaternion.slerp(_qS, blend);
  }

  if (clipA.hipPosTrack) {
    sampleTrackPos(clipA.hipPosTrack, t, _vPos);
    if (clipB.hipPosTrack) {
      sampleTrackPos(clipB.hipPosTrack, t, _vPos2);
      _vPos.lerp(_vPos2, mix);
    }
    boneList[0].position.lerp(_vPos, hipBlend);
  }
}

/* ---------- Cabeza Low-Poly Esculpida + Peinados Low-Poly Compartidos ---------- */
const HEAD_GEO = (() => {
  /* Cabeza facetada centrada en (0, 0, 0) relativo al hueso head (bind Y = 1.72) */
  const rings = [
    { cy: -0.15, cz: 0.015, rx: 0.105, rz: 0.115 }, // mentón / mandíbula inferior
    { cy: -0.08, cz: 0.015, rx: 0.165, rz: 0.175 }, // pómulos / mandíbula
    { cy:  0.00, cz: 0.005, rx: 0.190, rz: 0.195 }, // zona ojos
    { cy:  0.10, cz: 0.000, rx: 0.185, rz: 0.195 }, // frente
    { cy:  0.18, cz: -0.005, rx: 0.145, rz: 0.160 }, // corona baja
    { cy:  0.22, cz: -0.010, rx: 0.075, rz: 0.085 }  // coronilla
  ];
  const segs = 8;
  const pos = [];
  const tris = [];
  const ringVs = [];
  for (let r = 0; r < rings.length; r++) {
    const rg = rings[r];
    const vs = [];
    for (let k = 0; k < segs; k++) {
      const th = (k / segs) * Math.PI * 2 + Math.PI / segs;
      vs.push(pos.length / 3);
      pos.push(Math.cos(th) * rg.rx, rg.cy, rg.cz + Math.sin(th) * rg.rz);
    }
    ringVs.push(vs);
  }
  for (let r = 0; r < rings.length - 1; r++) {
    const A = ringVs[r], B = ringVs[r + 1];
    for (let k = 0; k < segs; k++) {
      const k1 = (k + 1) % segs;
      tris.push(A[k], B[k], B[k1], A[k], B[k1], A[k1]);
    }
  }
  const cBot = pos.length / 3; pos.push(0, -0.16, 0.015);
  for (let k = 0; k < segs; k++) tris.push(cBot, ringVs[0][k], ringVs[0][(k + 1) % segs]);
  const cTop = pos.length / 3; pos.push(0, 0.23, -0.01);
  const topR = ringVs[ringVs.length - 1];
  for (let k = 0; k < segs; k++) tris.push(cTop, topR[(k + 1) % segs], topR[k]);

  /* Nariz y orejas fusionadas en la misma geometría (ahorra 3 draw calls por humanoide) */
  const sph = new THREE.SphereGeometry(1, 8, 6);
  const sp = sph.attributes.position, si = sph.index.array;
  const addBlob = (sx, sy, sz, px, py, pz) => {
    const base = pos.length / 3;
    for (let i = 0; i < sp.count; i++) pos.push(sp.getX(i) * sx + px, sp.getY(i) * sy + py, sp.getZ(i) * sz + pz);
    for (let i = 0; i < si.length; i++) tris.push(base + si[i]);
  };
  addBlob(0.032, 0.036, 0.042, 0, -0.025, 0.21);
  addBlob(0.028, 0.052, 0.04, -0.195, -0.005, 0);
  addBlob(0.028, 0.052, 0.04, 0.195, -0.005, 0);
  sph.dispose();

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(tris);
  const nonIdx = g.toNonIndexed();
  g.dispose();
  nonIdx.computeVertexNormals();
  return markShared(nonIdx);
})();

const HAIR_GEOS = (() => {
  const ensureNonIdx = (geo) => {
    if (!geo.index) return markShared(geo);
    const out = geo.toNonIndexed();
    geo.dispose();
    return markShared(out);
  };
  /* 0: Corte clásico / fade */
  const g0 = ensureNonIdx(new THREE.SphereGeometry(0.208, 8, 6, 0, Math.PI * 2, 0, 1.38));
  g0.computeVertexNormals();
  /* 1: Jopo / copete */
  const g1 = ensureNonIdx(new THREE.BoxGeometry(0.36, 0.16, 0.39));
  g1.translate(0, 0.16, 0.02);
  g1.computeVertexNormals();
  /* 2: Melena / bob */
  const g2 = ensureNonIdx(new THREE.CylinderGeometry(0.205, 0.23, 0.34, 8));
  g2.translate(0, 0.06, -0.025);
  g2.computeVertexNormals();
  /* 3: Buzz / militar corto */
  const g3 = ensureNonIdx(new THREE.SphereGeometry(0.198, 8, 5, 0, Math.PI * 2, 0, 1.2));
  g3.computeVertexNormals();
  /* 4: Rulos / afro */
  const g4 = ensureNonIdx(new THREE.DodecahedronGeometry(0.245, 0));
  g4.translate(0, 0.08, -0.015);
  g4.computeVertexNormals();
  return [g0, g1, g2, g3, g4];
})();

const HAIR_COLORS = [0x151515, 0x3b2314, 0x6d4220, 0xd8b467, 0x7c1d18, 0x263238];
const SHOE_COLORS = [0x1d1f24, 0x2a2f3a, 0x3b2820, 0xeaeaea, 0x1565c0];

function buildCopHat(headBone) {
  const cap = new THREE.Group();
  const crown = new THREE.Mesh(UNIT_BOX, M(0x141d52));
  crown.scale.set(0.38, 0.14, 0.40);
  crown.position.set(0, 0.22, -0.01);
  cap.add(crown);

  const band = new THREE.Mesh(UNIT_BOX, M(0x0c112e));
  band.scale.set(0.395, 0.05, 0.41);
  band.position.set(0, 0.155, -0.005);
  cap.add(band);

  const visor = new THREE.Mesh(UNIT_BOX, M(0x111111));
  visor.scale.set(0.35, 0.025, 0.18);
  visor.position.set(0, 0.135, 0.22);
  visor.rotation.x = 0.18;
  cap.add(visor);

  const badge = new THREE.Mesh(UNIT_BOX, M(0xffd54f));
  badge.scale.set(0.06, 0.06, 0.02);
  badge.position.set(0, 0.22, 0.195);
  cap.add(badge);

  headBone.add(cap);
  return cap;
}

function buildHeadVisuals(g, skinCol, o) {
  const hv = g.rig.headVisuals;
  while (hv.children.length) hv.remove(hv.children[0]);

  hv.visible = true;
  /* Cabeza clásica */
  const skinMat = M(skinCol);
  const headMesh = new THREE.Mesh(HEAD_GEO, skinMat);
  headMesh.userData.isHead = true;
  hv.add(headMesh);

  const facePlane = new THREE.Mesh(faceAtlas.frames[0], faceAtlas.mat);
  facePlane.position.set(0, 0.008, 0.203);
  hv.add(facePlane);

  const hairCol = o.hairCol != null ? o.hairCol : pick(HAIR_COLORS);
  const hairIdx = o.hair != null ? cl(o.hair | 0, 0, HAIR_GEOS.length - 1) : ((Math.random() * HAIR_GEOS.length) | 0);
  const hairMesh = new THREE.Mesh(HAIR_GEOS[hairIdx], M(hairCol));
  if (hairIdx === 0 || hairIdx === 3) {
    hairMesh.position.set(0, 0.04, -0.01);
  }
  hairMesh.userData.isHair = true;
  hv.add(hairMesh);

  if (hairIdx === 0 && Math.random() < 0.45 && o.hat !== 'cop') {
    const backHair = new THREE.Mesh(UNIT_BOX, M(hairCol));
    backHair.scale.set(0.36, 0.24, 0.12);
    backHair.position.set(0, -0.03, -0.15);
    hv.add(backHair);
  }

  if (o.hat === 'cop') {
    buildCopHat(hv);
  }

  g.faceFrames = faceAtlas.frames;
  g.fm = facePlane;
  g.fe = 0;
}

const VALID_HUMANOID_SKINS = new Set([
  'classic', 'hoodie_cargo', 'capucha_lentes',
  'gian', 'alexandro', 'deiongress', 'portugal', 'pelado', 'steampunk', 'anuel'
]);

function normalizeHumanoidSkin(skin) {
  return VALID_HUMANOID_SKINS.has(skin) ? skin : 'classic';
}

/* ---------- Creación del Humanoide Completo ---------- */
export function createHumanoid(shirtCol, pantsCol, skinCol, parent = null, opts = null) {
  const o = opts || {};
  const skinId = normalizeHumanoidSkin(o.skin);
  const classicStyle = o.style === 'jacket' ? 'jacket' : 'casual';
  const g = new THREE.Group();
  g.rotation.order = 'YXZ';

  /* 1. Crear 17 huesos directamente bajo g (así ocultar mallas de piel nunca oculta armas en handR ni accesorios) */
  const boneList = [];
  const bones = {};
  const bindPos = [];
  for (let i = 0; i < BONE_DEFS.length; i++) {
    const d = BONE_DEFS[i];
    const b = new THREE.Bone();
    b.name = d.name;
    b.position.set(d.pos[0], d.pos[1], d.pos[2]);
    b.rotation.order = 'YXZ';
    if (d.parent >= 0) boneList[d.parent].add(b);
    boneList.push(b);
    bones[d.name] = b;
    bindPos.push([d.pos[0], d.pos[1], d.pos[2]]);
  }
  g.add(bones.hips);

  /* 2. SkinnedMesh clásico + contenedores dedicados para personajes 3D (.glb) compartiendo el mismo skeleton */
  const shoeCol = o.shoeCol != null ? o.shoeCol : pick(SHOE_COLORS);
  const classicMats = [
    getSkinnedMat(skinCol),
    getSkinnedMat(shirtCol),
    getSkinnedMat(pantsCol),
    getSkinnedMat(shoeCol),
    getSkinnedMat(0x181a1f)
  ];
  const mesh = new THREE.SkinnedMesh(BODY_GEOS[classicStyle], classicMats);
  mesh.frustumCulled = false;
  mesh.castShadow = false;
  mesh.receiveShadow = true;

  g.add(mesh);
  /* Actualizar matrices mundiales de g y sus 17 huesos en pose de reposo antes de calcular boneInverses */
  g.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(boneList);
  skeleton.calculateInverses();
  mesh.bind(skeleton, _IDENTITY_BIND);
  mesh.visible = true;

  const classicGroup = new THREE.Group();
  classicGroup.name = 'ClassicPlayerGlbGroup';
  classicGroup.visible = false;
  g.add(classicGroup);

  const hoodieCargoGroup = new THREE.Group();
  hoodieCargoGroup.name = 'HoodieCargoGlbGroup';
  hoodieCargoGroup.visible = false;
  g.add(hoodieCargoGroup);

  const capuchaLentesGroup = new THREE.Group();
  capuchaLentesGroup.name = 'CapuchaLentesGlbGroup';
  capuchaLentesGroup.visible = false;
  g.add(capuchaLentesGroup);

  const gianGroup = new THREE.Group();
  gianGroup.name = 'GianGlbGroup';
  gianGroup.visible = false;
  g.add(gianGroup);

  const alexandroGroup = new THREE.Group();
  alexandroGroup.name = 'AlexandroGlbGroup';
  alexandroGroup.visible = false;
  g.add(alexandroGroup);

  const deiongressGroup = new THREE.Group();
  deiongressGroup.name = 'DeiongressGlbGroup';
  deiongressGroup.visible = false;
  g.add(deiongressGroup);

  const portugalGroup = new THREE.Group();
  portugalGroup.name = 'PortugalGlbGroup';
  portugalGroup.visible = false;
  g.add(portugalGroup);

  const peladoGroup = new THREE.Group();
  peladoGroup.name = 'PeladoGlbGroup';
  peladoGroup.visible = false;
  g.add(peladoGroup);

  const steampunkGroup = new THREE.Group();
  steampunkGroup.name = 'SteampunkGlbGroup';
  steampunkGroup.visible = false;
  g.add(steampunkGroup);

  const anuelGroup = new THREE.Group();
  anuelGroup.name = 'AnuelGlbGroup';
  anuelGroup.visible = false;
  g.add(anuelGroup);

  /* 3. Contenedor de visuales de cabeza clásica */
  const headVisuals = new THREE.Group();
  bones.head.add(headVisuals);

  const useClassicGlb = !!o.useClassicGlb;
  const baseScale = PERSON_SCALE * (o.varyBuild ? rnd(0.95, 1.05) : 1);
  g.rig = {
    bones,
    boneList,
    skeleton,
    mesh,
    classicGroup,
    useClassicGlb,
    classicGlbMounted: false,
    classicMorphMeshes: null,
    classicShirtMat: null,
    hoodieCargoGroup,
    hoodieCargoMounted: false,
    capuchaLentesGroup,
    capuchaLentesMounted: false,
    gianGroup,
    gianMounted: false,
    alexandroGroup,
    alexandroMounted: false,
    deiongressGroup,
    deiongressMounted: false,
    portugalGroup,
    portugalMounted: false,
    peladoGroup,
    peladoMounted: false,
    steampunkGroup,
    steampunkMounted: false,
    anuelGroup,
    anuelMounted: false,
    headVisuals,
    skin: skinId,
    style: classicStyle,
    classicMats,
    baseShirtCol: shirtCol,
    currentShirtCol: shirtCol,
    baseSkinCol: skinCol,
    baseOpts: o,
    baseScale,
    bindPos,
    ragdoll: null
  };

  buildHeadVisuals(g, skinCol, Object.assign({}, o, { skin: skinId }));
  if (skinId === 'hoodie_cargo') {
    mountHoodieCargoGlb(g);
  } else if (skinId === 'capucha_lentes') {
    mountCapuchaLentesGlb(g);
  } else if (skinId === 'gian') {
    mountGianGlb(g);
  } else if (skinId === 'alexandro') {
    mountAlexandroGlb(g);
  } else if (skinId === 'deiongress') {
    mountDeiongressGlb(g);
  } else if (skinId === 'portugal') {
    mountPortugalGlb(g);
  } else if (skinId === 'pelado') {
    mountPeladoGlb(g);
  } else if (skinId === 'steampunk') {
    mountSteampunkGlb(g);
  } else if (skinId === 'anuel') {
    mountAnuelGlb(g);
  } else if (useClassicGlb) {
    mountClassicPlayerGlb(g);
  }

  g.arms = [bones.upperArmL, bones.upperArmR];
  g.legs = [bones.thighL, bones.thighR];
  g.hg = bones.head;
  g.tor = bones.chest;
  g.handL = bones.handL;
  g.handR = bones.handR;
  g.headMount = bones.head;
  g.ia = { t: rnd(0, 9), lt: 0, ly: 0, lyCur: 0, ar: 0, ai: 0, comb: 0, combDur: 2.2 };

  if (!_animLib.loaded && !_animLib.loading && !_animLib.failed) {
    loadHumanoidAnimsGlb();
  }
  if (!_aimLib.loaded && !_aimLib.loading && !_aimLib.failed) {
    loadWeaponAimAnimsGlb();
  }

  g.scale.setScalar(baseScale);
  if (parent) parent.add(g);
  return g;
}

export function setHumanoidSkin(g, skinId) {
  if (!g || !g.rig) return;
  const nextSkin = normalizeHumanoidSkin(skinId);
  const rig = g.rig;
  rig.skin = nextSkin;
  rig.baseScale = PERSON_SCALE;

  if (rig.classicGroup) rig.classicGroup.visible = false;
  if (rig.hoodieCargoGroup) rig.hoodieCargoGroup.visible = false;
  if (rig.capuchaLentesGroup) rig.capuchaLentesGroup.visible = false;
  if (rig.gianGroup) rig.gianGroup.visible = false;
  if (rig.alexandroGroup) rig.alexandroGroup.visible = false;
  if (rig.deiongressGroup) rig.deiongressGroup.visible = false;
  if (rig.portugalGroup) rig.portugalGroup.visible = false;
  if (rig.peladoGroup) rig.peladoGroup.visible = false;
  if (rig.steampunkGroup) rig.steampunkGroup.visible = false;
  if (rig.anuelGroup) rig.anuelGroup.visible = false;

  const glbSkins = {
    hoodie_cargo:   { mounted: 'hoodieCargoMounted',   group: 'hoodieCargoGroup',   mount: mountHoodieCargoGlb },
    capucha_lentes: { mounted: 'capuchaLentesMounted', group: 'capuchaLentesGroup', mount: mountCapuchaLentesGlb },
    gian:           { mounted: 'gianMounted',          group: 'gianGroup',          mount: mountGianGlb },
    alexandro:      { mounted: 'alexandroMounted',     group: 'alexandroGroup',     mount: mountAlexandroGlb },
    deiongress:     { mounted: 'deiongressMounted',    group: 'deiongressGroup',    mount: mountDeiongressGlb },
    portugal:       { mounted: 'portugalMounted',      group: 'portugalGroup',      mount: mountPortugalGlb },
    pelado:         { mounted: 'peladoMounted',        group: 'peladoGroup',        mount: mountPeladoGlb },
    steampunk:      { mounted: 'steampunkMounted',     group: 'steampunkGroup',     mount: mountSteampunkGlb },
    anuel:          { mounted: 'anuelMounted',         group: 'anuelGroup',         mount: mountAnuelGlb }
  };

  const entry = glbSkins[nextSkin];
  if (entry) {
    if (rig[entry.mounted]) {
      rig.mesh.visible = false;
      rig.headVisuals.visible = false;
      if (rig[entry.group]) rig[entry.group].visible = true;
    } else {
      rig.mesh.geometry = BODY_GEOS[rig.style || 'casual'];
      rig.mesh.material = rig.classicMats;
      rig.mesh.visible = true;
      buildHeadVisuals(g, rig.baseSkinCol, Object.assign({}, rig.baseOpts || {}, { skin: nextSkin }));
      entry.mount(g);
    }
    g.scale.setScalar(rig.baseScale);
    return;
  }

  if (rig.useClassicGlb) {
    if (rig.classicGlbMounted) {
      rig.mesh.visible = false;
      rig.headVisuals.visible = false;
      rig.classicGroup.visible = true;
      if (rig.classicShirtMat) {
        rig.classicShirtMat.color.setHex(rig.currentShirtCol != null ? rig.currentShirtCol : rig.baseShirtCol);
      }
      applyClassicExpression(g, g.fe || 0);
    } else {
      rig.mesh.geometry = BODY_GEOS[rig.style || 'casual'];
      rig.mesh.material = rig.classicMats;
      rig.mesh.visible = true;
      buildHeadVisuals(g, rig.baseSkinCol, Object.assign({}, rig.baseOpts || {}, { skin: nextSkin }));
      mountClassicPlayerGlb(g);
    }
    g.scale.setScalar(rig.baseScale);
    return;
  }

  rig.mesh.geometry = BODY_GEOS[rig.style || 'casual'];
  rig.mesh.material = rig.classicMats;
  rig.mesh.visible = true;
  buildHeadVisuals(g, rig.baseSkinCol, Object.assign({}, rig.baseOpts || {}, { skin: nextSkin }));
  g.scale.setScalar(rig.baseScale);
}

export function setShirtColor(g, hex) {
  if (!g || !g.rig) return;
  g.rig.currentShirtCol = hex;
  if (g.rig.classicShirtMat) {
    g.rig.classicShirtMat.color.setHex(hex);
  }
  if (g.rig.skin !== 'classic') return;
  const mats = g.rig.mesh.material;
  if (Array.isArray(mats) && mats.length > 1) {
    mats[1] = getSkinnedMat(hex);
  }
}

export function resetShirtColor(g) {
  if (!g || !g.rig) return;
  setShirtColor(g, g.rig.baseShirtCol);
}

export function attachToBone(g, obj, boneName, x = 0, y = 0, z = 0) {
  if (!g || !g.rig || !obj) return obj;
  const b = g.rig.bones[boneName] || g;
  obj.position.set(x, y, z);
  b.add(obj);
  return obj;
}

/* Adjunta automáticamente un objeto definido en espacio del personaje completo (0..2.2m) al hueso correcto */
export function attachAuto(g, obj, x, y, z) {
  if (!g || !g.rig || !obj) return obj;
  let boneName = 'chest';
  let by = 1.38;
  if (y >= 1.60) {
    boneName = 'head';
    by = 1.72;
  } else if (y < 1.00) {
    boneName = 'hips';
    by = 0.88;
  }
  return attachToBone(g, obj, boneName, x, y - by, z);
}

export function resetHumanoidPose(g) {
  if (!g || !g.rig) return;
  const { boneList, bindPos, baseScale } = g.rig;
  for (let i = 0; i < boneList.length; i++) {
    const b = boneList[i];
    const bp = bindPos[i];
    b.position.set(bp[0], bp[1], bp[2]);
    b.quaternion.identity();
    b.scale.set(1, 1, 1);
  }
  g.rotation.set(0, g.rotation.y || 0, 0);
  g.scale.setScalar(baseScale || PERSON_SCALE);
}

export function disposeHumanoid(g) {
  if (!g || !g.rig) return;
  if (g.rig.skeleton) {
    try { g.rig.skeleton.dispose(); } catch (_) {}
  }
}

/* ---------- Helpers biomecánicos de marcha y combate ---------- */
const _legEval = { thigh: 0, shin: 0, foot: 0 };
function evalGaitLeg(phase, isRun, amp) {
  const s = Math.sin(phase);
  const swingLift = Math.max(0, -Math.sin(phase - 1.25));
  const stanceFlex = Math.max(0, Math.sin(phase - 0.35)) * (isRun ? 0.28 : 0.16);

  if (isRun) {
    _legEval.thigh = (-s * 0.96 - 0.14) * amp;
    _legEval.shin = (0.14 + Math.pow(swingLift, 0.85) * 1.55 + stanceFlex) * amp;
    _legEval.foot = (-_legEval.shin * 0.30 + (s < 0 ? 0.34 : -0.22) * Math.abs(s)) * amp;
  } else {
    _legEval.thigh = (-s * 0.56 - 0.04) * amp;
    _legEval.shin = (0.08 + swingLift * 0.92 + stanceFlex) * amp;
    _legEval.foot = (-_legEval.shin * 0.36 + (s < 0 ? 0.28 : -0.24) * Math.abs(s)) * amp;
  }
  return _legEval;
}

function evalBackwardWalkLeg(phase, amp) {
  const s = Math.sin(phase);
  const lift = Math.max(0, Math.sin(phase - 0.85));
  const brace = Math.max(0, -Math.sin(phase - 0.25)) * 0.18;
  _legEval.thigh = (s * 0.44 - 0.08) * amp;
  _legEval.shin = (0.14 + lift * 0.72 + brace) * amp;
  _legEval.foot = (-_legEval.shin * 0.34 + (s > 0 ? -0.20 : 0.18) * Math.abs(s)) * amp;
  return _legEval;
}

/* ---------- IK analítico de 2 huesos para brazos (en espacio local del hueso chest) ---------- */
const _ikTarget = new THREE.Vector3();
const _ikDir = new THREE.Vector3();
const _ikPole = new THREE.Vector3();
const _ikElbowDir = new THREE.Vector3();
const _ikUpper = new THREE.Vector3();
const _ikFore = new THREE.Vector3();
const _ikX = new THREE.Vector3();
const _ikY = new THREE.Vector3();
const _ikZ = new THREE.Vector3();
const _ikMat = new THREE.Matrix4();
const _ikChestMat = new THREE.Matrix4();
const _ikInvChest = new THREE.Matrix4();
const _ikQ = new THREE.Quaternion();

function solveArmIKInChestSpace(upperArm, lowerArm, hand, targetChest, poleX, poleY, poleZ, blend) {
  const L1 = 0.30;
  const L2 = 0.305;
  _ikDir.subVectors(targetChest, upperArm.position);
  const rawDist = _ikDir.length();
  if (rawDist < 1e-4) return;
  _ikDir.divideScalar(rawDist);

  const d = cl(rawDist, 0.10, L1 + L2 - 0.008);
  const cosBend = cl((d * d - L1 * L1 - L2 * L2) / (2 * L1 * L2), -0.985, 0.985);
  const bend = Math.acos(cosBend);
  const cosAlpha = cl((d * d + L1 * L1 - L2 * L2) / (2 * L1 * d), -1, 1);
  const alpha = Math.acos(cosAlpha);

  _ikPole.set(poleX, poleY, poleZ);
  _ikElbowDir.copy(_ikPole).addScaledVector(_ikDir, -_ikPole.dot(_ikDir));
  if (_ikElbowDir.lengthSq() < 1e-6) {
    _ikElbowDir.set(poleX >= 0 ? 1 : -1, -0.5, -0.5);
  }
  _ikElbowDir.normalize();

  _ikUpper.copy(_ikDir).multiplyScalar(Math.cos(alpha)).addScaledVector(_ikElbowDir, Math.sin(alpha)).normalize();
  _ikFore.copy(_ikDir).multiplyScalar(d).addScaledVector(_ikUpper, -L1);
  if (_ikFore.lengthSq() > 1e-6) _ikFore.normalize();
  else _ikFore.copy(_ikUpper);

  _ikY.copy(_ikUpper).negate();
  _ikZ.copy(_ikFore).addScaledVector(_ikUpper, -_ikFore.dot(_ikUpper));
  if (_ikZ.lengthSq() < 1e-6) {
    _ikZ.copy(_ikElbowDir).negate();
  }
  _ikZ.normalize();
  _ikX.crossVectors(_ikY, _ikZ).normalize();
  _ikZ.crossVectors(_ikX, _ikY).normalize();

  _ikMat.makeBasis(_ikX, _ikY, _ikZ);
  _ikQ.setFromRotationMatrix(_ikMat);
  upperArm.quaternion.slerp(_ikQ, blend);

  _eAdd.set(-bend, 0, 0, 'YXZ');
  _qAdd.setFromEuler(_eAdd);
  lowerArm.quaternion.slerp(_qAdd, blend);

  lerpR(hand, 0.10, 0, 0, blend);
}

/* ---------- Animador Procedural Esquelético ---------- */
let _lk = 0.3;
function lerpR(bone, ax, ay, az, blend = _lk) {
  const r = bone.rotation;
  r.x += (ax - r.x) * blend;
  r.y += (ay - r.y) * blend;
  r.z += (az - r.z) * blend;
}

export function animateHumanoid(g, mode, params, dt = 0.016) {
  if (!g || !g.rig || g.rig.ragdoll) return;
  clearLeatherBagHoldOffset(g);
  const b = g.rig.bones;
  const p = params || {};
  const k = 1 - Math.exp(-18 * Math.min(dt, 0.05));
  _lk = k;

  /* Restaurar altura de caderas por defecto excepto sentado/golpe */
  let hipX = 0;
  let hipY = 0.88;
  let hipZ = 0;

  if (mode === 'clip') {
    if (g.ia) g.ia.comb = 0;
    const cname = p.clip;
    const clip = cname ? _animLib.clips[cname] : null;
    if (clip) {
      const t = cl(p.t != null ? p.t : 0, 0, Math.max(0.001, clip.duration - 0.0001));
      const blend = p.blend != null ? p.blend : (1 - Math.exp(-20 * Math.min(dt, 0.05)));
      sampleClipToRig(g.rig, clip, t, blend, {
        lockArmL: !!p.lockArmL,
        lockArmR: !!p.lockArmR
      });
      return;
    }
  }

  if (mode === 'walk' || mode === 'run') {
    if (g.ia) g.ia.comb = 0;
    const ph = p.ph || 0;
    const spd = p.speed != null ? p.speed : 4.5;
    const isRun = mode === 'run' || spd > 6.2;

    const clip = isRun ? _animLib.clips.Run : _animLib.clips.Walk;
    if (clip) {
      const u = (((ph % _TWO_PI) + _TWO_PI) % _TWO_PI) / _TWO_PI;
      const t = u * clip.duration;
      const blend = 1 - Math.exp(-(isRun ? 18 : 15) * Math.min(dt, 0.05));
      const turn = cl(p.turn || 0, -1, 1);
      const turnClip = turn > 0
        ? (isRun ? _animLib.clips.RunTurnL : _animLib.clips.WalkTurnL)
        : (isRun ? _animLib.clips.RunTurnR : _animLib.clips.WalkTurnR);
      sampleBlendedClipsToRig(g.rig, clip, turnClip, t, Math.abs(turn), blend, {
        lockArmL: !!p.lockArmL,
        lockArmR: !!p.lockArmR
      });
      return;
    }

    const amp = isRun
      ? cl(0.80 + (spd / 8.5) * 0.25, 0.78, 1.08)
      : cl(0.72 + (spd / 5.7) * 0.30, 0.70, 1.05);
    const s = Math.sin(ph);
    const c = Math.cos(ph);

    /* Caderas con rebote vertical y balanceo pélvico real */
    hipY = isRun
      ? (0.855 + Math.cos(ph * 2) * 0.065 * amp)
      : (0.875 - Math.abs(s) * 0.042 * amp);
    lerpR(b.hips, 0, s * (isRun ? 0.16 : 0.10) * amp, c * (isRun ? 0.06 : 0.045) * amp);

    /* Torso inclinado adelante + contratorsión contra caderas + cabeza estabilizada */
    lerpR(b.spine, (isRun ? 0.24 : 0.07) * amp, -s * (isRun ? 0.18 : 0.10) * amp, -c * 0.025 * amp);
    lerpR(b.chest, (isRun ? 0.13 : 0.04) * amp, -s * (isRun ? 0.16 : 0.09) * amp, 0);
    lerpR(b.neck, -(isRun ? 0.20 : 0.06) * amp, s * (isRun ? 0.18 : 0.10) * amp, 0);
    lerpR(b.head, -(isRun ? 0.08 : 0.02) * amp, s * (isRun ? 0.08 : 0.05) * amp, 0);

    /* Piernas con flexión real de rodilla y tobillo */
    const legL = evalGaitLeg(ph, isRun, amp);
    lerpR(b.thighL, legL.thigh, 0, -0.025);
    lerpR(b.shinL, legL.shin, 0, 0);
    lerpR(b.footL, legL.foot, 0, 0);

    const legR = evalGaitLeg(ph + Math.PI, isRun, amp);
    lerpR(b.thighR, legR.thigh, 0, 0.025);
    lerpR(b.shinR, legR.shin, 0, 0);
    lerpR(b.footR, legR.foot, 0, 0);

    /* Brazos opuestos a las piernas con flexión dinámica de codo */
    const uaL = s * (isRun ? 1.05 : 0.52) * amp;
    const uaR = -s * (isRun ? 1.05 : 0.52) * amp;
    const fwdL = Math.max(0, -uaL);
    const fwdR = Math.max(0, -uaR);
    const elL = isRun
      ? (-1.08 - fwdL * 0.72)
      : (-0.14 - fwdL * 1.22);
    const elR = isRun
      ? (-1.08 - fwdR * 0.72)
      : (-0.14 - fwdR * 1.22);

    if (!p.lockArmL) {
      lerpR(b.upperArmL, uaL, fwdL * (isRun ? 0.22 : 0.08), -0.08);
      lerpR(b.lowerArmL, elL, 0, 0);
      lerpR(b.handL, 0, 0, 0);
    }
    if (!p.lockArmR) {
      lerpR(b.upperArmR, uaR, -fwdR * (isRun ? 0.22 : 0.08), 0.08);
      lerpR(b.lowerArmR, elR, 0, 0);
      lerpR(b.handR, 0, 0, 0);
    }
  } else if (mode === 'punch') {
    const u = cl(p.u || 0, 0, 1);
    const side = p.side === 0 ? 0 : 1; // 0: der anatómico (-X), 1: izq anatómico (+X)
    const sg = side === 1 ? 1 : -1;
    const pitch = cl(p.pitch || 0, -0.65, 0.72);
    const upAmt = Math.max(0, pitch);
    const downAmt = Math.max(0, -pitch);
    const w = 0.20, s = 0.38, r = 0.86;
    const wt = es_(u / 0.10) * (u > r ? 1 - es_((u - r) / (1 - r)) : 1);
    const seg = (a0, a1) => {
      if (u < w) return a0 * es_(u / w);
      if (u < s) {
        const t = (u - w) / (s - w);
        return a0 + (a1 - a0) * (1 - Math.pow(1 - t, 3));
      }
      return a1 * (1 - es_((u - s) / (1 - s)));
    };

    const legBlend = p.isMoving ? wt * 0.65 : wt;
    hipY = 0.88 - (0.10 + downAmt * 0.22) * wt;
    hipZ = 0.05 * wt;

    /* Caderas y torso con látigo de golpe + inclinación vertical según cámara */
    const twist = seg(-0.42, 0.58) * sg;
    const spinePitch = (seg(-0.08, 0.24) + downAmt * 0.34 - upAmt * 0.10) * wt;
    const chestPitch = (seg(-0.04, 0.12) + downAmt * 0.22 - upAmt * 0.14) * wt;
    lerpR(b.hips, 0, -twist * 0.25, 0, 0.85);
    lerpR(b.spine, spinePitch, -twist * 0.45, 0, 0.85);
    lerpR(b.chest, chestPitch, -twist * 0.55, 0, 0.85);
    lerpR(b.neck, (-0.14 - pitch * 0.22) * wt, twist * 0.55, 0, 0.85);
    lerpR(b.head, (-0.04 - pitch * 0.28) * wt, twist * 0.35, 0, 0.85);

    /* Stance de boxeo: rodilla adelantada absorbe, rodilla trasera empuja */
    const thFront = side === 1 ? b.thighL : b.thighR;
    const shFront = side === 1 ? b.shinL : b.shinR;
    const ftFront = side === 1 ? b.footL : b.footR;
    const thBack = side === 1 ? b.thighR : b.thighL;
    const shBack = side === 1 ? b.shinR : b.shinL;
    const ftBack = side === 1 ? b.footR : b.footL;
    const crouchExtra = downAmt * 0.38;

    lerpR(thFront, (-0.58 - crouchExtra) * legBlend, 0, -sg * 0.06 * legBlend, 0.85);
    lerpR(shFront, (0.72 + crouchExtra * 1.15) * legBlend, 0, 0, 0.85);
    lerpR(ftFront, -0.14 * legBlend, 0, 0, 0.85);
    lerpR(thBack, (0.46 - crouchExtra * 0.45) * legBlend, 0, sg * 0.08 * legBlend, 0.85);
    lerpR(shBack, (0.52 + crouchExtra * 0.85) * legBlend, 0, 0, 0.85);
    lerpR(ftBack, -0.22 * legBlend, 0, 0, 0.85);

    /* Brazo atacante: carga codo doblado -> extiende explosivo a la altura apuntada */
    const uaAtk = side === 0 ? b.upperArmL : b.upperArmR;
    const laAtk = side === 0 ? b.lowerArmL : b.lowerArmR;
    const hdAtk = side === 0 ? b.handL : b.handR;
    const uaGrd = side === 0 ? b.upperArmR : b.upperArmL;
    const laGrd = side === 0 ? b.lowerArmR : b.lowerArmL;
    const hdGrd = side === 0 ? b.handR : b.handL;

    let elbowAtk;
    if (u < w) {
      elbowAtk = -0.3 - 1.68 * es_(u / w);
    } else if (u < s) {
      const t = (u - w) / (s - w);
      elbowAtk = -1.98 + 1.90 * (1 - Math.pow(1 - t, 3));
    } else if (u < r) {
      elbowAtk = -0.08 - 1.18 * es_((u - s) / (r - s));
    } else {
      elbowAtk = -1.26 + 1.02 * es_((u - r) / (1 - r));
    }

    const atkTargetX = -1.58 - upAmt * 0.56 + downAmt * 0.42;
    lerpR(uaAtk, seg(0.45, atkTargetX), -sg * seg(-0.1, 0.24), sg * 0.10 * wt, 0.9);
    lerpR(laAtk, elbowAtk, 0, 0, 0.9);
    lerpR(hdAtk, 0.22 * wt, 0, 0, 0.9);
    /* Brazo de guardia protegiendo la cara */
    lerpR(uaGrd, (-0.95 - upAmt * 0.20) * wt, sg * 0.35 * wt, -sg * 0.14 * wt, 0.85);
    lerpR(laGrd, -1.90 * wt, 0, 0, 0.85);
    lerpR(hdGrd, 0.20 * wt, 0, 0, 0.85);
  } else if (mode === 'uppercut') {
    const u = cl(p.u || 0, 0, 1);
    const side = p.side === 0 ? 0 : 1; // 0: mano derecha dominante (-X)
    const sg = side === 1 ? 1 : -1;
    const pitch = cl(p.pitch || 0, -0.65, 0.72);
    const upAmt = Math.max(0, pitch);
    const downAmt = Math.max(0, -pitch);
    const w = 0.25, s = 0.54, r = 0.88;
    const wt = es_(u / 0.10) * (u > r ? 1 - es_((u - r) / (1 - r)) : 1);
    const seg = (a0, a1) => {
      if (u < w) return a0 * es_(u / w);
      if (u < s) {
        const t = (u - w) / (s - w);
        return a0 + (a1 - a0) * (1 - Math.pow(1 - t, 3));
      }
      return a1 * (1 - es_((u - s) / (1 - s)));
    };

    /* Flexión profunda de carga (0..w) + empuje explosivo de piernas hacia arriba (w..s) */
    const legBlend = p.isMoving ? wt * 0.72 : wt;
    if (u < w) {
      hipY = 0.88 - (0.20 + downAmt * 0.08) * es_(u / w);
    } else if (u < s) {
      const t = 1 - Math.pow(1 - (u - w) / (s - w), 2.4);
      const lowY = 0.68 - downAmt * 0.08;
      const highY = 0.94 + upAmt * 0.03 - downAmt * 0.08;
      hipY = lowY + (highY - lowY) * t;
    } else {
      const highY = 0.94 + upAmt * 0.03 - downAmt * 0.08;
      hipY = highY + (0.88 - highY) * es_((u - s) / (1 - s));
    }
    hipZ = 0.09 * wt;

    /* Torsión cargando el hombro atrás/abajo y proyectando el pecho hacia arriba */
    const twist = seg(-0.54, 0.72) * sg;
    const spinePitch = (seg(0.28, -0.12) + downAmt * 0.28 - upAmt * 0.12) * wt;
    const chestPitch = (seg(0.18, -0.10) + downAmt * 0.18 - upAmt * 0.12) * wt;
    lerpR(b.hips, 0, -twist * 0.28, -sg * seg(0.08, -0.06) * wt, 0.88);
    lerpR(b.spine, spinePitch, -twist * 0.46, -sg * seg(0.10, -0.08) * wt, 0.88);
    lerpR(b.chest, chestPitch, -twist * 0.58, -sg * seg(0.12, -0.10) * wt, 0.88);
    lerpR(b.neck, (-0.08 - pitch * 0.24) * wt, twist * 0.52, 0, 0.88);
    lerpR(b.head, (-0.04 - pitch * 0.28) * wt, twist * 0.36, 0, 0.88);

    /* Piernas: sentadilla explosiva en carga y extensión potente al subir el gancho */
    const crouch = u < w ? es_(u / w) : (1 - es_(Math.min(1, (u - w) / (s - w))));
    const thFront = side === 1 ? b.thighL : b.thighR;
    const shFront = side === 1 ? b.shinL : b.shinR;
    const ftFront = side === 1 ? b.footL : b.footR;
    const thBack = side === 1 ? b.thighR : b.thighL;
    const shBack = side === 1 ? b.shinR : b.shinL;
    const ftBack = side === 1 ? b.footR : b.footL;

    lerpR(thFront, (-0.42 - 0.52 * crouch) * legBlend, 0, -sg * 0.07 * legBlend, 0.88);
    lerpR(shFront, (0.48 + 0.68 * crouch) * legBlend, 0, 0, 0.88);
    lerpR(ftFront, (-0.08 - 0.18 * crouch) * legBlend, 0, 0, 0.88);
    lerpR(thBack, (0.38 - 0.44 * crouch) * legBlend, 0, sg * 0.09 * legBlend, 0.88);
    lerpR(shBack, (0.36 + 0.64 * crouch) * legBlend, 0, 0, 0.88);
    lerpR(ftBack, (-0.28 + 0.10 * crouch) * legBlend, 0, 0, 0.88);

    /* Brazo del uppercut: baja a la cintura y sube en arco vertical cerrado (J-arc) con puño supinado */
    const uaAtk = side === 0 ? b.upperArmL : b.upperArmR;
    const laAtk = side === 0 ? b.lowerArmL : b.lowerArmR;
    const hdAtk = side === 0 ? b.handL : b.handR;
    const uaGrd = side === 0 ? b.upperArmR : b.upperArmL;
    const laGrd = side === 0 ? b.lowerArmR : b.lowerArmL;
    const hdGrd = side === 0 ? b.handR : b.handL;

    let uaX, elbowAtk;
    const apexX = -1.92 - upAmt * 0.34 + downAmt * 0.36;
    if (u < w) {
      const k0 = es_(u / w);
      uaX = 0.24 * k0;
      elbowAtk = -0.35 - 1.28 * k0;
    } else if (u < s) {
      const t = (u - w) / (s - w);
      const easeOut = 1 - Math.pow(1 - t, 2.7);
      uaX = 0.24 + (apexX - 0.24) * easeOut;
      /* Codo se mantiene armado (~70°-85°) para impulsar verticalmente como un pistón */
      elbowAtk = -1.63 + 0.52 * Math.sin(t * Math.PI * 0.85);
    } else {
      const kRec = es_((u - s) / (1 - s));
      uaX = apexX * (1 - kRec);
      elbowAtk = -1.18 * (1 - kRec) - 0.24 * kRec;
    }

    lerpR(uaAtk, uaX, -sg * seg(-0.14, 0.28), -sg * 0.24 * wt, 0.92);
    lerpR(laAtk, elbowAtk, 0, 0, 0.92);
    lerpR(hdAtk, 0.16 * wt, -sg * 1.35 * wt, 0, 0.92);

    /* Guardia cerrada protegiendo la sien opuesta */
    lerpR(uaGrd, -1.05 * wt, sg * 0.38 * wt, -sg * 0.18 * wt, 0.88);
    lerpR(laGrd, -1.95 * wt, 0, 0, 0.88);
    lerpR(hdGrd, 0.22 * wt, 0, 0, 0.88);
  } else if (mode === 'bat') {
    const u = cl(p.u || 0, 0, 1);
    const pitch = cl(p.pitch || 0, -0.65, 0.72);
    const upAmt = Math.max(0, pitch);
    const downAmt = Math.max(0, -pitch);
    const w = 0.30, s = 0.52, r = 0.92;
    const wt = es_(u / 0.10) * (u > r ? 1 - es_((u - r) / (1 - r)) : 1);
    const seg = (a0, a1) => {
      if (u < w) return a0 * es_(u / w);
      if (u < s) {
        const t = (u - w) / (s - w);
        return a0 + (a1 - a0) * (1 - Math.pow(1 - t, 3));
      }
      return a1 * (1 - es_((u - s) / (1 - s)));
    };

    hipY = 0.88 - (0.12 + downAmt * 0.20) * wt;
    const tw = seg(0.55, -0.78);
    lerpR(b.hips, 0, tw * 0.3, 0, 0.85);
    lerpR(b.spine, (seg(-0.10, 0.28) + downAmt * 0.32 - upAmt * 0.10) * wt, tw * 0.45, 0, 0.85);
    lerpR(b.chest, (seg(-0.05, 0.14) + downAmt * 0.20 - upAmt * 0.12) * wt, tw * 0.55, 0, 0.85);
    lerpR(b.neck, (-0.14 - pitch * 0.22) * wt, -tw * 0.65, 0, 0.85);
    lerpR(b.head, -pitch * 0.24 * wt, -tw * 0.25, 0, 0.85);

    lerpR(b.thighL, (-0.62 - downAmt * 0.32) * wt, 0, -0.08 * wt, 0.85);
    lerpR(b.shinL, (0.76 + downAmt * 0.42) * wt, 0, 0, 0.85);
    lerpR(b.footL, -0.14 * wt, 0, 0, 0.85);
    lerpR(b.thighR, (0.44 - downAmt * 0.20) * wt, 0, 0.08 * wt, 0.85);
    lerpR(b.shinR, (0.60 + downAmt * 0.32) * wt, 0, 0, 0.85);
    lerpR(b.footR, -0.22 * wt, 0, 0, 0.85);

    const elbowR = u < w
      ? -0.35 - 1.05 * es_(u / w)
      : u < s
        ? -1.40 + 1.28 * (1 - Math.pow(1 - (u - w) / (s - w), 3))
        : -0.12 - 0.85 * es_((u - s) / (1 - s));

    const batEndX = -1.10 - upAmt * 0.42 + downAmt * 0.36;
    lerpR(b.upperArmR, seg(-2.35, batEndX), seg(0.35, -0.95), seg(0.55, -0.35), 0.9);
    lerpR(b.lowerArmR, elbowR, 0, 0, 0.9);
    lerpR(b.upperArmL, seg(-1.15, -0.85 - upAmt * 0.25 + downAmt * 0.22), -0.35 * wt, -0.15 * wt, 0.85);
    lerpR(b.lowerArmL, -1.55 * wt, 0, 0, 0.85);
  } else if (mode === 'pivot') {
    if (g.ia) g.ia.comb = 0;
    const dir = (p.dir || 1) >= 0 ? 1 : -1;
    const clip = dir >= 0 ? _animLib.clips.PivotL : _animLib.clips.PivotR;
    if (clip) {
      const t = cl(p.t != null ? p.t : (p.u || 0) * clip.duration, 0, clip.duration);
      const blend = 1 - Math.exp(-(p.blendRate || 20) * Math.min(dt, 0.05));
      sampleClipToRig(g.rig, clip, t, blend, {
        lockArmL: !!p.lockArmL,
        lockArmR: !!p.lockArmR
      });
      return;
    }
    /* Fallback procedural si aún está cargando el GLB */
    hipY = 0.78;
    lerpR(b.hips, -0.06, dir * 0.25, -dir * 0.12);
    lerpR(b.spine, -0.10, dir * 0.22, -dir * 0.08);
    lerpR(b.chest, -0.06, dir * 0.24, -dir * 0.05);
    lerpR(b.neck, 0.08, dir * 0.30, 0);
    lerpR(b.thighL, -0.45, 0, -0.12);
    lerpR(b.shinL, 0.85, 0, 0);
    lerpR(b.thighR, -0.45, 0, 0.12);
    lerpR(b.shinR, 0.85, 0, 0);
    if (!p.lockArmL) lerpR(b.upperArmL, -0.4, 0, -0.55);
    if (!p.lockArmR) lerpR(b.upperArmR, -0.4, 0, 0.55);
  } else if (mode === 'jump_up' || mode === 'jump_fall' || mode === 'jump_land' || mode === 'air') {
    if (g.ia) g.ia.comb = 0;
    const cUp = _animLib.clips.JumpUp;
    const cFall = _animLib.clips.JumpFall;
    const cLand = _animLib.clips.JumpLand;
    if (mode === 'jump_up' && cUp) {
      const t = cl(p.t || 0, 0, cUp.duration);
      const blend = 1 - Math.exp(-24 * Math.min(dt, 0.05));
      sampleClipToRig(g.rig, cUp, t, blend, { lockArmL: !!p.lockArmL, lockArmR: !!p.lockArmR });
      return;
    }
    if ((mode === 'jump_fall' || mode === 'air') && cFall) {
      const t = (((p.t || 0) % cFall.duration) + cFall.duration) % cFall.duration;
      const blend = 1 - Math.exp(-14 * Math.min(dt, 0.05));
      sampleClipToRig(g.rig, cFall, t, blend, { lockArmL: !!p.lockArmL, lockArmR: !!p.lockArmR });
      return;
    }
    if (mode === 'jump_land' && cLand) {
      const t = cl(p.t != null ? p.t : (p.u || 0) * cLand.duration, 0, cLand.duration);
      const blend = 1 - Math.exp(-(p.blendRate || 24) * Math.min(dt, 0.05));
      sampleClipToRig(g.rig, cLand, t, blend, { lockArmL: !!p.lockArmL, lockArmR: !!p.lockArmR });
      return;
    }

    hipY = 0.90;
    lerpR(b.spine, 0.14, 0, 0);
    lerpR(b.chest, 0.08, 0, 0);
    lerpR(b.neck, -0.1, 0, 0);
    lerpR(b.thighL, -0.55, 0, -0.08);
    lerpR(b.thighR, 0.25, 0, 0.08);
    lerpR(b.shinL, 0.95, 0, 0);
    lerpR(b.shinR, 0.45, 0, 0);
    lerpR(b.upperArmL, -0.45, 0, -0.42);
    lerpR(b.upperArmR, -0.45, 0, 0.42);
    lerpR(b.lowerArmL, -0.75, 0, 0);
    lerpR(b.lowerArmR, -0.75, 0, 0);
  } else if (mode === 'sit_car') {
    const steer = p.steer || 0;
    hipY = 0.68;
    hipZ = -0.05;
    lerpR(b.hips, 0, 0, 0);
    lerpR(b.spine, -0.10, 0, 0);
    lerpR(b.chest, -0.06, 0, 0);
    lerpR(b.neck, 0.10, steer * 0.25, 0);
    lerpR(b.head, 0, 0, 0);
    lerpR(b.thighL, -1.42, 0.06, -0.05);
    lerpR(b.thighR, -1.42, -0.06, 0.05);
    lerpR(b.shinL, 1.32, 0, 0);
    lerpR(b.shinR, 1.32, 0, 0);
    lerpR(b.footL, -0.2, 0, 0);
    lerpR(b.footR, -0.2, 0, 0);
    lerpR(b.upperArmL, -0.92 - steer * 0.22, 0.15, 0.06);
    lerpR(b.upperArmR, -0.92 + steer * 0.22, -0.15, -0.06);
    lerpR(b.lowerArmL, -0.55, 0, 0);
    lerpR(b.lowerArmR, -0.55, 0, 0);
  } else if (mode === 'sit_moto') {
    const steer = p.steer || 0;
    const sport = !!p.sport;
    const lean = cl(p.lean || 0, -1, 1); // +1 descolgue hacia la derecha (-X), -1 hacia la izquierda (+X)
    const absLean = Math.abs(lean);
    const inR = Math.max(0, lean);
    const inL = Math.max(0, -lean);

    hipX = -lean * (sport ? 0.15 : 0.13);
    hipY = 0.72 - absLean * (sport ? 0.05 : 0.04);
    hipZ = (sport ? -0.02 : -0.04) - absLean * 0.02;

    if (sport) {
      lerpR(b.hips,  0.22 + absLean * 0.08, -lean * 0.10, lean * 0.13);
      lerpR(b.spine, 0.54 + absLean * 0.14,  lean * 0.10, lean * 0.22);
      lerpR(b.chest, 0.42 + absLean * 0.10,  lean * 0.24, lean * 0.16);
      lerpR(b.neck, -0.54 - absLean * 0.26, steer * 0.30 - lean * 0.26, -lean * 0.30);
      lerpR(b.head, -0.48 - absLean * 0.22, -lean * 0.22, -lean * 0.28);
      /* Pierna derecha anatómica (thighL, -X): abre rodilla al doblar a la derecha; izquierda (thighR, +X): al doblar a la izquierda */
      lerpR(b.thighL, -1.12 - inR * 0.12 - inL * 0.04,  0.16 - inR * 0.34 - inL * 0.22, -0.24 - inR * 0.26 - inL * 0.10);
      lerpR(b.thighR, -1.12 - inL * 0.12 - inR * 0.04, -0.16 + inL * 0.34 + inR * 0.22,  0.24 + inL * 0.26 + inR * 0.10);
      lerpR(b.shinL, 1.38 + inR * 0.10 + inL * 0.04, 0, 0);
      lerpR(b.shinR, 1.38 + inL * 0.10 + inR * 0.04, 0, 0);
      lerpR(b.footL, 0.12 + inR * 0.16, 0, -inR * 0.14);
      lerpR(b.footR, 0.12 + inL * 0.16, 0,  inL * 0.14);
    } else {
      lerpR(b.hips,  0.12 + absLean * 0.08, -lean * 0.08, lean * 0.11);
      lerpR(b.spine, 0.44 + absLean * 0.18,  lean * 0.08, lean * 0.19);
      lerpR(b.chest, 0.32 + absLean * 0.14,  lean * 0.18, lean * 0.14);
      lerpR(b.neck, -0.44 - absLean * 0.28, steer * 0.30 - lean * 0.26, -lean * 0.30);
      lerpR(b.head, -0.34 - absLean * 0.22, -lean * 0.22, -lean * 0.28);
      lerpR(b.thighL, -1.00 - inR * 0.12 - inL * 0.04,  0.18 - inR * 0.34 - inL * 0.22, -0.24 - inR * 0.26 - inL * 0.10);
      lerpR(b.thighR, -1.00 - inL * 0.12 - inR * 0.04, -0.18 + inL * 0.34 + inR * 0.22,  0.24 + inL * 0.26 + inR * 0.10);
      lerpR(b.shinL, 1.24 + inR * 0.10 + inL * 0.04, 0, 0);
      lerpR(b.shinR, 1.24 + inL * 0.10 + inR * 0.04, 0, 0);
      lerpR(b.footL, inR * 0.14, 0, -inR * 0.12);
      lerpR(b.footR, inL * 0.14, 0,  inL * 0.12);
    }

    if (absLean > 0.01) {
      /* Mantener ambas manos firmes en los puños del manubrio mediante IK mientras el torso se descuelga */
      b.hips.position.x += (hipX - b.hips.position.x) * k;
      b.hips.position.y += (hipY - b.hips.position.y) * k;
      b.hips.position.z += (hipZ - b.hips.position.z) * k;
      b.hips.updateMatrix();
      b.spine.updateMatrix();
      b.chest.updateMatrix();
      _ikChestMat.multiplyMatrices(b.hips.matrix, b.spine.matrix).multiply(b.chest.matrix);
      _ikInvChest.copy(_ikChestMat).invert();

      const armBlend = 1 - Math.exp(-20 * Math.min(dt, 0.05));
      const hw = sport ? 0.375 : 0.365;
      const barY = sport ? 0.826 : 0.892;
      const barZ = sport ? 0.742 : 0.632;
      const csSt = Math.cos(steer * 0.55);
      const snSt = Math.sin(steer * 0.55);

      /* Mano izquierda anatómica (upperArmR/lowerArmR/handR, +X) -> puño izquierdo (+X) */
      _ikTarget.set(hw * csSt, barY, barZ - hw * snSt).applyMatrix4(_ikInvChest);
      solveArmIKInChestSpace(
        b.upperArmR, b.lowerArmR, b.handR, _ikTarget,
        0.65 - inR * 0.22 + inL * 0.22,
        -0.70 - inR * 0.08 + inL * 0.16,
        -0.35,
        armBlend
      );

      /* Mano derecha anatómica (upperArmL/lowerArmL/handL, -X) -> puño derecho (-X) */
      _ikTarget.set(-hw * csSt, barY, barZ + hw * snSt).applyMatrix4(_ikInvChest);
      solveArmIKInChestSpace(
        b.upperArmL, b.lowerArmL, b.handL, _ikTarget,
        -0.65 + inL * 0.22 - inR * 0.22,
        -0.70 - inL * 0.08 + inR * 0.16,
        -0.35,
        armBlend
      );
      return;
    }

    if (sport) {
      slerpEulerBone(b.upperArmL, -1.80 - steer * 0.25, 0, -0.14, k);
      slerpEulerBone(b.upperArmR, -1.80 + steer * 0.25, 0, 0.14, k);
      slerpEulerBone(b.lowerArmL, -0.50, 0, 0, k);
      slerpEulerBone(b.lowerArmR, -0.50, 0, 0, k);
      slerpEulerBone(b.handL, 0, 0, 0, k);
      slerpEulerBone(b.handR, 0, 0, 0, k);
    } else {
      slerpEulerBone(b.upperArmL, -1.45 - steer * 0.25, 0, -0.12, k);
      slerpEulerBone(b.upperArmR, -1.45 + steer * 0.25, 0, 0.12, k);
      slerpEulerBone(b.lowerArmL, -0.58, 0, 0, k);
      slerpEulerBone(b.lowerArmR, -0.58, 0, 0, k);
      slerpEulerBone(b.handL, 0, 0, 0, k);
      slerpEulerBone(b.handR, 0, 0, 0, k);
    }
  } else if (mode === 'sit_stadium') {
    hipY = 0.66;
    lerpR(b.hips, 0, 0, 0);
    lerpR(b.spine, 0.05, 0, 0);
    lerpR(b.chest, 0, 0, 0);
    lerpR(b.thighL, -1.45, 0, -0.04);
    lerpR(b.thighR, -1.45, 0, 0.04);
    lerpR(b.shinL, 1.38, 0, 0);
    lerpR(b.shinR, 1.38, 0, 0);
    const cheer = p.cheer ? (-2.3 + Math.sin((p.time || 0) * 12) * 0.35) : -0.45;
    lerpR(b.upperArmL, cheer, 0, p.cheer ? -0.28 : -0.08);
    lerpR(b.upperArmR, cheer, 0, p.cheer ? 0.28 : 0.08);
    lerpR(b.lowerArmL, p.cheer ? -0.35 : -0.75, 0, 0);
    lerpR(b.lowerArmR, p.cheer ? -0.35 : -0.75, 0, 0);
  } else if (mode === 'handsup') {
    lerpR(b.hips, 0, 0, 0);
    lerpR(b.spine, -0.05, 0, 0);
    lerpR(b.chest, 0, 0, 0);
    lerpR(b.thighL, 0, 0, -0.04);
    lerpR(b.thighR, 0, 0, 0.04);
    lerpR(b.shinL, 0.06, 0, 0);
    lerpR(b.shinR, 0.06, 0, 0);
    lerpR(b.upperArmL, -2.55, 0, -0.22);
    lerpR(b.upperArmR, -2.55, 0, 0.22);
    lerpR(b.lowerArmL, -0.45, 0, 0);
    lerpR(b.lowerArmR, -0.45, 0, 0);
  } else if (mode === 'wave') {
    const t = p.time || 0;
    lerpR(b.hips, 0, 0, 0);
    lerpR(b.spine, 0.02, 0, 0);
    lerpR(b.chest, 0, 0, 0);
    lerpR(b.thighL, 0, 0, -0.03);
    lerpR(b.thighR, 0, 0, 0.03);
    lerpR(b.shinL, 0.04, 0, 0);
    lerpR(b.shinR, 0.04, 0, 0);
    lerpR(b.upperArmL, 0.04, 0, -0.08);
    lerpR(b.lowerArmL, -0.18, 0, 0);
    lerpR(b.upperArmR, -2.35 + Math.sin(t * 7) * 0.25, 0, 0.25);
    lerpR(b.lowerArmR, -0.45 + Math.cos(t * 7) * 0.25, 0, 0);
  } else if (mode === 'dap') {
    /* Dap estilo barrio: envión lateral del brazo derecho (upperArmL en -X), choque a la altura del pecho y leve saludo de cabeza */
    const u = cl(p.u || 0, 0, 1);
    const inW = es_(u / 0.12);
    const outW = u > 0.82 ? 1 - es_((u - 0.82) / 0.18) : 1;
    const w = inW * outW;
    let armX = -0.15, armY = 0, armZ = -0.10, foreX = -0.25, handX = 0, handZ = 0;
    let chestY = 0, chestX = 0, nod = 0, leanZ = 0;
    if (u < 0.24) {
      /* Preparación: brazo derecho abierto hacia el costado */
      const k = es_(u / 0.24);
      armX = -0.15 + (-1.05 - (-0.15)) * k;
      armY = -0.22 * k;
      armZ = -0.10 + (-0.98 - (-0.10)) * k;
      foreX = -0.25 - 0.42 * k;
      handX = -0.12 * k;
      handZ = -0.20 * k;
      chestY = -0.24 * k;
      leanZ = -0.02 * k;
    } else if (u < 0.44) {
      /* Envión fuerte hacia el centro a la altura del pecho */
      const t = (u - 0.24) / 0.20;
      const k = 1 - Math.pow(1 - t, 3);
      armX = -1.05 + (-1.50 - (-1.05)) * k;
      armY = -0.22 + (0.28 - (-0.22)) * k;
      armZ = -0.98 + (0.34 - (-0.98)) * k;
      foreX = -0.67 + (-0.26 - (-0.67)) * k;
      handX = -0.12 + (-0.22 - (-0.12)) * k;
      handZ = -0.20 + (0.12 - (-0.20)) * k;
      chestY = -0.24 + (0.22 - (-0.24)) * k;
      chestX = 0.08 * k;
      leanZ = -0.02 + 0.08 * k;
    } else if (u < 0.60) {
      /* Choque / rebote corto mano con mano */
      const k = es_((u - 0.44) / 0.16);
      const bounce = Math.sin(k * Math.PI) * 0.12;
      armX = -1.50 + 0.12 * k;
      armY = 0.28 - 0.08 * k;
      armZ = 0.34 - 0.16 * k - bounce;
      foreX = -0.26 - 0.34 * k;
      handX = -0.22 + 0.06 * k;
      handZ = 0.12 * (1 - k);
      chestY = 0.22 * (1 - k * 0.55);
      chestX = 0.08 * (1 - k * 0.3);
      leanZ = 0.06 - 0.03 * k;
      nod = 0.10 * k;
    } else if (u < 0.82) {
      /* Pullback relajado + saludo de cabeza */
      const k = es_((u - 0.60) / 0.22);
      armX = -1.38 + (-0.30 - (-1.38)) * k;
      armY = 0.20 * (1 - k);
      armZ = 0.18 + (-0.10 - 0.18) * k;
      foreX = -0.60 + (-0.28 - (-0.60)) * k;
      handX = -0.16 * (1 - k);
      chestY = 0.10 * (1 - k);
      chestX = 0.056 * (1 - k);
      leanZ = 0.03 * (1 - k);
      nod = 0.10 + Math.sin(k * Math.PI) * 0.22;
    } else {
      const k = es_((u - 0.82) / 0.18);
      armX = -0.30 * (1 - k);
      armZ = -0.10 * (1 - k);
      foreX = -0.28 * (1 - k);
      nod = 0.10 * (1 - k);
    }
    hipY = 0.88 - 0.03 * w;
    hipZ = leanZ * w;
    lerpR(b.hips, 0, -chestY * 0.35 * w, 0, 0.9);
    lerpR(b.spine, chestX * 0.5 * w, chestY * 0.35 * w, 0, 0.9);
    lerpR(b.chest, chestX * w, chestY * w, 0, 0.9);
    lerpR(b.neck, nod * 0.5 * w, 0, 0, 0.9);
    lerpR(b.head, nod * w, -chestY * 0.45 * w, 0, 0.9);
    lerpR(b.thighL, -0.06 * w, 0, -0.04 * w, 0.9);
    lerpR(b.thighR, 0.08 * w, 0, 0.04 * w, 0.9);
    lerpR(b.shinL, 0.10 * w, 0, 0, 0.9);
    lerpR(b.shinR, 0.06 * w, 0, 0, 0.9);
    lerpR(b.upperArmL, armX, armY, armZ, 0.92);
    lerpR(b.lowerArmL, foreX, 0, 0, 0.92);
    lerpR(b.handL, handX, 0, handZ, 0.92);
    /* Brazo izquierdo relajado acompañando el balanceo */
    lerpR(b.upperArmR, 0.08 * w, 0, 0.16 * w, 0.85);
    lerpR(b.lowerArmR, -0.26 * w, 0, 0, 0.85);
    lerpR(b.handR, 0, 0, 0, 0.85);
  } else if (mode === 'open_trailer_door' || mode === 'openTrailerDoor') {
    /* Abrir puerta trasera / rampa del tráiler: alcanzar traba, destrabar/tirar y acompañar bajada */
    if (g.ia) g.ia.comb = 0;
    if (b.chest.scale.x !== 1 || b.chest.scale.y !== 1 || b.chest.scale.z !== 1) b.chest.scale.set(1, 1, 1);
    const u = cl(p.u != null ? p.u : 0, 0, 1);
    const h = cl(p.height != null ? p.height : 0.55, 0, 1);
    const handMode = p.hand || 'both';
    const useR = handMode === 'both' || handMode === 'R'; // brazo derecho anatómico (upperArmL, -X)
    const useL = handMode === 'both' || handMode === 'L'; // brazo izquierdo anatómico (upperArmR, +X)
    const reachElev = -1.28 - (h - 0.5) * 0.78;
    const rec = u > 0.88 ? es_((u - 0.88) / 0.12) : 0;
    const w = 1 - rec;

    let armX = 0, armY = 0, elbowX = -0.25, spineX = 0, chestX = 0, headX = 0, braceY = 0;
    if (u < 0.28) {
      /* Fase 1: extender brazos hacia la traba trasera */
      const f = es_(u / 0.28);
      armX = reachElev * f;
      armY = 0.18 * f;
      elbowX = -0.25 - 0.38 * f;
      spineX = 0.14 * f;
      chestX = 0.10 * f;
      headX = (0.45 - h) * 0.35 * f;
      braceY = -0.02 * f;
    } else if (u < 0.52) {
      /* Fase 2: destrabar y tirar hacia atrás con peso del cuerpo */
      const f = es_((u - 0.28) / 0.24);
      armX = reachElev + 0.20 * f;
      armY = 0.18 - 0.06 * f;
      elbowX = -0.63 - 0.56 * f;
      spineX = 0.14 - 0.22 * f;
      chestX = 0.10 - 0.14 * f;
      headX = (0.45 - h) * 0.35 + 0.08 * f;
      braceY = -0.02 - 0.04 * f;
    } else {
      /* Fase 3: guiar y acompañar la bajada de la rampa */
      const f = es_(cl((u - 0.52) / 0.36, 0, 1));
      const startArmX = reachElev + 0.20;
      armX = (startArmX + (-0.62 - startArmX) * f) * w;
      armY = (0.12 * (1 - f * 0.5)) * w;
      elbowX = (-1.19 + 0.82 * f) * w - 0.22 * rec;
      spineX = (-0.08 + 0.30 * f) * w;
      chestX = (-0.04 + 0.18 * f) * w;
      headX = (0.08 + 0.22 * f) * w;
      braceY = (-0.06 + 0.04 * f) * w;
    }

    const yawBias = (useR && !useL) ? 0.16 * w : (useL && !useR) ? -0.16 * w : 0;
    hipY = 0.88 + braceY;
    hipZ = (u >= 0.28 && u < 0.56 ? -0.05 : 0.03) * w;

    lerpR(b.hips, 0.04 * w, yawBias * 0.4, 0);
    lerpR(b.spine, spineX, yawBias * 0.6, 0);
    lerpR(b.chest, chestX, yawBias * 0.6, 0);
    lerpR(b.neck, -spineX * 0.35 + headX * 0.4, -yawBias * 0.5, 0);
    lerpR(b.head, headX * 0.6, -yawBias * 0.4, 0);

    /* Postura firme de piernas haciendo palanca */
    lerpR(b.thighL, -0.22 * w, 0, -0.06 * w);
    lerpR(b.shinL, 0.34 * w, 0, 0);
    lerpR(b.footL, -0.10 * w, 0, 0);
    lerpR(b.thighR, 0.16 * w, 0, 0.06 * w);
    lerpR(b.shinR, 0.22 * w, 0, 0);
    lerpR(b.footR, -0.14 * w, 0, 0);

    if (useR) {
      lerpR(b.upperArmL, armX, armY, -0.08 * w);
      lerpR(b.lowerArmL, elbowX, 0, 0);
      lerpR(b.handL, 0.16 * w, 0, 0);
    } else {
      lerpR(b.upperArmL, -0.18 * w, 0, -0.14 * w);
      lerpR(b.lowerArmL, -0.35 * w, 0, 0);
      lerpR(b.handL, 0, 0, 0);
    }
    if (useL) {
      lerpR(b.upperArmR, armX, -armY, 0.08 * w);
      lerpR(b.lowerArmR, elbowX, 0, 0);
      lerpR(b.handR, 0.16 * w, 0, 0);
    } else {
      lerpR(b.upperArmR, -0.18 * w, 0, 0.14 * w);
      lerpR(b.lowerArmR, -0.35 * w, 0, 0);
      lerpR(b.handR, 0, 0, 0);
    }
  } else if (mode === 'push_moto' || mode === 'walk_with_moto' || mode === 'pushBike') {
    /* Caminar al costado de la moto agarrando ambos puños del manubrio (adelante, reversa o quieto) */
    if (g.ia) g.ia.comb = 0;
    if (b.chest.scale.x !== 1 || b.chest.scale.y !== 1 || b.chest.scale.z !== 1) b.chest.scale.set(1, 1, 1);

    const side = (p.side != null && p.side < 0) ? -1 : 1; // +1: costado izquierdo de la moto (+X), -1: derecho (-X)
    const speed = Math.abs(p.speed != null ? p.speed : 0);
    const walkDir = p.walkDir != null ? Math.sign(p.walkDir) : (speed > 0.08 ? 1 : 0);
    const ph = p.ph || 0;
    const steer = cl(p.steer || 0, -0.65, 0.65);
    const sport = !!p.sport;
    const slope = cl(p.slope || 0, -0.4, 0.4);
    const moving = speed > 0.08 && walkDir !== 0;
    const amp = moving ? cl(0.45 + (speed / 3.0) * 0.55, 0.45, 1.0) : 0;

    const gaitBob = moving ? Math.abs(Math.sin(ph)) * 0.032 * amp : 0;
    const gaitSway = moving ? Math.sin(ph) * 0.06 * amp : 0;
    const backLean = walkDir < 0 ? -0.05 * amp : 0.06 * amp;

    /* Caderas y torso ligeramente orientados e inclinados hacia el manubrio */
    hipX = -side * 0.07;
    hipY = 0.865 - gaitBob - (sport ? 0.03 : 0);
    hipZ = 0.05 + (walkDir < 0 ? -0.03 * amp : 0.02 * amp);

    const torsoYaw = -side * 0.24;
    const leanFwd = (sport ? 0.22 : 0.14) + backLean + slope * 0.25;
    lerpR(b.hips, 0.04, torsoYaw * 0.35 + gaitSway, side * 0.04);
    lerpR(b.spine, leanFwd, torsoYaw * 0.55 - gaitSway * 0.5, -side * 0.05);
    lerpR(b.chest, (sport ? 0.14 : 0.09), torsoYaw * 0.55, -side * 0.04);
    lerpR(b.neck, -leanFwd * 0.55, -torsoYaw * 0.55 + steer * 0.18, 0);
    lerpR(b.head, -0.05 + (walkDir < 0 ? 0.06 : 0.02), -torsoYaw * 0.45 + steer * 0.18, 0);

    /* Marcha realista de piernas: adelante, marcha atrás (sacando la moto) o parado firme */
    if (moving) {
      const legL = walkDir < 0 ? evalBackwardWalkLeg(ph, amp) : evalGaitLeg(ph, false, amp);
      const legR = walkDir < 0 ? evalBackwardWalkLeg(ph + Math.PI, amp) : evalGaitLeg(ph + Math.PI, false, amp);
      lerpR(b.thighL, legL.thigh, 0, -0.04);
      lerpR(b.shinL, legL.shin, 0, 0);
      lerpR(b.footL, legL.foot, 0, 0);
      lerpR(b.thighR, legR.thigh, 0, 0.04);
      lerpR(b.shinR, legR.shin, 0, 0);
      lerpR(b.footR, legR.foot, 0, 0);
    } else {
      lerpR(b.thighL, -0.10, 0, -0.06);
      lerpR(b.shinL, 0.16, 0, 0);
      lerpR(b.footL, -0.06, 0, 0);
      lerpR(b.thighR, 0.08, 0, 0.06);
      lerpR(b.shinR, 0.14, 0, 0);
      lerpR(b.footR, -0.08, 0, 0);
    }

    b.hips.position.x += (hipX - b.hips.position.x) * k;
    b.hips.position.y += (hipY - b.hips.position.y) * k;
    b.hips.position.z += (hipZ - b.hips.position.z) * k;

    /* Resolver ambos brazos con IK analítico de 2 huesos directo a los puños izquierdo y derecho */
    const hasWorldGrips = !!(
      p.gripL && p.gripR &&
      Number.isFinite(p.gripL.x) && Number.isFinite(p.gripL.y) && Number.isFinite(p.gripL.z) &&
      Number.isFinite(p.gripR.x) && Number.isFinite(p.gripR.y) && Number.isFinite(p.gripR.z)
    );
    if (hasWorldGrips) {
      g.updateMatrixWorld(true);
      _ikInvChest.copy(b.chest.matrixWorld).invert();
    } else {
      b.hips.updateMatrix();
      b.spine.updateMatrix();
      b.chest.updateMatrix();
      _ikChestMat.multiplyMatrices(b.hips.matrix, b.spine.matrix).multiply(b.chest.matrix);
      _ikInvChest.copy(_ikChestMat).invert();
    }

    const armBlend = 1 - Math.exp(-22 * Math.min(dt, 0.05));
    const bikeCx = -side * 0.42;
    const hw = sport ? 0.32 : 0.36;
    const barZ = 0.44;
    const barY = (sport ? 1.24 : 1.36) + slope * 0.25;
    const csSt = Math.cos(steer);
    const snSt = Math.sin(steer);

    /* Puño izquierdo de la moto (+X en moto) -> mano izquierda anatómica (upperArmR/lowerArmR/handR, +X) */
    if (hasWorldGrips) {
      _ikTarget.set(p.gripL.x, p.gripL.y, p.gripL.z).applyMatrix4(_ikInvChest);
    } else {
      _ikTarget.set(bikeCx + hw * csSt, barY, barZ - hw * snSt).applyMatrix4(_ikInvChest);
    }
    solveArmIKInChestSpace(b.upperArmR, b.lowerArmR, b.handR, _ikTarget, 0.55, -0.68, -0.48, armBlend);

    /* Puño derecho de la moto (-X en moto) -> mano derecha anatómica (upperArmL/lowerArmL/handL, -X) */
    if (hasWorldGrips) {
      _ikTarget.set(p.gripR.x, p.gripR.y, p.gripR.z).applyMatrix4(_ikInvChest);
    } else {
      _ikTarget.set(bikeCx - hw * csSt, barY, barZ + hw * snSt).applyMatrix4(_ikInvChest);
    }
    solveArmIKInChestSpace(b.upperArmL, b.lowerArmL, b.handL, _ikTarget, -0.55, -0.68, -0.48, armBlend);
    return;
  } else if (mode === 'mount_moto' || mode === 'mountMoto') {
    /* Subirse a la moto: manos en el manubrio, pierna interna pasa por encima del asiento y encastra 1:1 en sit_moto */
    if (g.ia) g.ia.comb = 0;
    if (b.chest.scale.x !== 1 || b.chest.scale.y !== 1 || b.chest.scale.z !== 1) b.chest.scale.set(1, 1, 1);

    const u = cl(p.u != null ? p.u : 0, 0, 1);
    const side = (p.side != null && p.side < 0) ? -1 : 1; // +1: sube desde izquierda (+X), -1: desde derecha (-X)
    const sport = !!p.sport;
    const steer = p.steer || 0;

    const swing = Math.sin(cl((u - 0.08) / 0.64, 0, 1) * Math.PI);
    const settle = es_(cl((u - 0.22) / 0.78, 0, 1));
    const liftPlant = es_(cl((u - 0.62) / 0.38, 0, 1));

    /* Valores exactos de sit_moto al final (u = 1) para transición sin salto */
    const endHipsX = sport ? 0.22 : 0.12;
    const endSpineX = sport ? 0.54 : 0.44;
    const endChestX = sport ? 0.42 : 0.32;
    const endNeckX = sport ? -0.54 : -0.44;
    const endHeadX = sport ? -0.48 : -0.34;
    const endThighX = sport ? -1.12 : -1.00;
    const endThighY = sport ? 0.16 : 0.18;
    const endShinX = sport ? 1.38 : 1.24;
    const endFootX = sport ? 0.12 : 0;
    const endArmX = sport ? -1.80 : -1.45;
    const endArmZ = sport ? 0.14 : 0.12;
    const endElbowX = sport ? -0.50 : -0.58;
    const endHipZ = sport ? -0.02 : -0.04;

    hipY = (0.87 + 0.055 * swing) * (1 - settle) + 0.72 * settle;
    hipZ = (0.04 * (1 - settle)) + endHipZ * settle;

    const leanSide = -side * 0.16 * swing;
    const yawTwist = -side * 0.22 * (1 - settle);
    lerpR(b.hips, 0.06 * (1 - settle) + endHipsX * settle, yawTwist * 0.4, leanSide * 0.7);
    lerpR(b.spine, (0.26 + 0.14 * swing) * (1 - settle) + endSpineX * settle, yawTwist * 0.5, -leanSide * 0.4);
    lerpR(b.chest, (0.18 + 0.10 * swing) * (1 - settle) + endChestX * settle, yawTwist * 0.4, 0);
    lerpR(b.neck, (-0.22 * (1 - settle)) + endNeckX * settle, steer * 0.3 * settle - yawTwist * 0.4, 0);
    lerpR(b.head, (-0.14 * (1 - settle)) + endHeadX * settle, -yawTwist * 0.3, 0);

    /* Brazos se mantienen agarrados al manubrio durante toda la subida (slerp evita salto Euler al salir de IK) */
    slerpEulerBone(b.upperArmL, (-1.35 * (1 - settle) + (endArmX - steer * 0.25) * settle), 0.14 * (1 - settle), -endArmZ, k);
    slerpEulerBone(b.upperArmR, (-1.35 * (1 - settle) + (endArmX + steer * 0.25) * settle), -0.14 * (1 - settle), endArmZ, k);
    slerpEulerBone(b.lowerArmL, -0.68 * (1 - settle) + endElbowX * settle, 0, 0, k);
    slerpEulerBone(b.lowerArmR, -0.68 * (1 - settle) + endElbowX * settle, 0, 0, k);
    slerpEulerBone(b.handL, 0.08 * (1 - settle), 0, 0, k);
    slerpEulerBone(b.handR, 0.08 * (1 - settle), 0, 0, k);

    /* Pierna que cruza por encima del asiento (der anatómica thighL si sube por izq +1; izq thighR si sube por der -1) */
    const isLeftMount = side >= 0;
    const swThigh = isLeftMount ? b.thighL : b.thighR;
    const swShin = isLeftMount ? b.shinL : b.shinR;
    const swFoot = isLeftMount ? b.footL : b.footR;
    const plThigh = isLeftMount ? b.thighR : b.thighL;
    const plShin = isLeftMount ? b.shinR : b.shinL;
    const plFoot = isLeftMount ? b.footR : b.footL;
    const swSign = isLeftMount ? -1 : 1; // -1 para thighL (-X), +1 para thighR (+X)

    const swThighX = (0.04 + 0.34 * swing) * (1 - settle) + (endThighX + 0.45 * swing) * settle;
    const swThighY = (-swSign) * endThighY * settle;
    const swThighZ = swSign * (0.24 * settle + 0.95 * swing);
    const swShinX = (0.14 + 0.92 * swing) * (1 - settle) + endShinX * settle;
    lerpR(swThigh, swThighX, swThighY, swThighZ);
    lerpR(swShin, swShinX, 0, 0);
    lerpR(swFoot, 0.18 * swing + endFootX * settle, 0, 0);

    /* Pierna de apoyo firme en el suelo hasta que se sienta, luego sube al pedalín */
    const plSign = -swSign;
    lerpR(plThigh, -0.16 * (1 - liftPlant) + endThighX * liftPlant, (-plSign) * endThighY * liftPlant, plSign * (0.06 * (1 - liftPlant) + 0.24 * liftPlant));
    lerpR(plShin, 0.24 * (1 - liftPlant) + endShinX * liftPlant, 0, 0);
    lerpR(plFoot, -0.06 * (1 - liftPlant) + endFootX * liftPlant, 0, 0);
  } else if (mode === 'open_car_door' || mode === 'openCarDoor') {
    /* Abrir puerta de auto (usa clip de Blender si está cargado, o fallback procedural limpio) */
    if (g.ia) g.ia.comb = 0;
    const u = cl(p.u != null ? p.u : 0, 0, 1);
    const isR = p.armSide === 'R';
    if (!p.procedural) {
      const clip = _animLib.clips[isR ? 'DoorOpenR' : 'DoorOpenL'];
      if (clip) {
        sampleClipToRig(g.rig, clip, u * Math.min(0.42, clip.duration), 1 - Math.exp(-20 * Math.min(dt, 0.05)), {});
        return;
      }
    }
    if (b.chest.scale.x !== 1 || b.chest.scale.y !== 1 || b.chest.scale.z !== 1) b.chest.scale.set(1, 1, 1);
    const reach = Math.sin(u * Math.PI * 0.72);
    const pull = u > 0.35 ? es_((u - 0.35) / 0.65) : 0;
    const sg = isR ? 1 : -1;
    hipY = 0.86 - reach * 0.03;
    lerpR(b.hips, 0.06 * reach, -sg * 0.14 * pull, 0);
    lerpR(b.spine, 0.14 * reach, -sg * 0.22 * pull, 0);
    lerpR(b.chest, 0.10 * reach, -sg * 0.20 * pull, 0);
    lerpR(b.neck, -0.06 * reach, sg * 0.18 * pull, 0);
    lerpR(b.head, -0.04 * reach, sg * 0.16 * pull, 0);
    const uaMain = isR ? b.upperArmR : b.upperArmL;
    const laMain = isR ? b.lowerArmR : b.lowerArmL;
    const uaOff = isR ? b.upperArmL : b.upperArmR;
    const laOff = isR ? b.lowerArmL : b.lowerArmR;
    lerpR(uaMain, -1.35 * reach + 0.18 * pull, sg * (-0.12 + 0.55 * pull), sg * (0.08 + 0.25 * pull));
    lerpR(laMain, -0.35 - 0.45 * pull, 0, 0);
    lerpR(uaOff, -0.25 * reach, 0, -sg * 0.14);
    lerpR(laOff, -0.45 * reach, 0, 0);
    lerpR(b.thighL, -0.14, 0, -0.06);
    lerpR(b.shinL, 0.22, 0, 0);
    lerpR(b.footL, -0.06, 0, 0);
    lerpR(b.thighR, 0.12, 0, 0.06);
    lerpR(b.shinR, 0.18, 0, 0);
    lerpR(b.footR, -0.06, 0, 0);
  } else if (mode === 'enter_car' || mode === 'enterCar') {
    /* Entrar al auto: agacha cabeza/torso, mete pierna y encastra 1:1 en sit_car */
    if (g.ia) g.ia.comb = 0;
    const u = cl(p.u != null ? p.u : 0, 0, 1);
    const isR = p.armSide === 'R';
    if (!p.procedural) {
      const clip = _animLib.clips[isR ? 'CarEnterR' : 'CarEnterL'];
      if (clip) {
        sampleClipToRig(g.rig, clip, u * Math.min(0.43, clip.duration), 1 - Math.exp(-20 * Math.min(dt, 0.05)), {});
        return;
      }
    }
    if (b.chest.scale.x !== 1 || b.chest.scale.y !== 1 || b.chest.scale.z !== 1) b.chest.scale.set(1, 1, 1);
    const duck = Math.sin(u * Math.PI);
    const sit = es_(u);
    const steer = p.steer || 0;
    const sg = isR ? 1 : -1;
    hipY = 0.86 * (1 - sit) + 0.68 * sit - 0.05 * duck;
    hipZ = -0.05 * sit;
    lerpR(b.hips, 0.10 * duck, -sg * 0.25 * (1 - sit), 0);
    lerpR(b.spine, 0.42 * duck - 0.10 * sit, -sg * 0.20 * (1 - sit), 0);
    lerpR(b.chest, 0.26 * duck - 0.06 * sit, -sg * 0.15 * (1 - sit), 0);
    lerpR(b.neck, 0.12 * duck + 0.10 * sit, steer * 0.25 * sit, 0);
    lerpR(b.head, 0.18 * duck, 0, 0);
    const leadStep = es_(cl(u / 0.65, 0, 1));
    const trailStep = es_(cl((u - 0.30) / 0.70, 0, 1));
    const lFactor = isR ? trailStep : leadStep;
    const rFactor = isR ? leadStep : trailStep;
    lerpR(b.thighL, -1.42 * lFactor, 0.06 * sit, -0.05);
    lerpR(b.shinL, 1.32 * lFactor + 0.25 * duck * (1 - lFactor), 0, 0);
    lerpR(b.footL, -0.20 * sit, 0, 0);
    lerpR(b.thighR, -1.42 * rFactor, -0.06 * sit, 0.05);
    lerpR(b.shinR, 1.32 * rFactor + 0.25 * duck * (1 - rFactor), 0, 0);
    lerpR(b.footR, -0.20 * sit, 0, 0);
    lerpR(b.upperArmL, (-0.55 * duck) * (1 - sit) + (-0.92 - steer * 0.22) * sit, 0.15 * sit, 0.06 * sit);
    lerpR(b.upperArmR, (-0.55 * duck) * (1 - sit) + (-0.92 + steer * 0.22) * sit, -0.15 * sit, -0.06 * sit);
    lerpR(b.lowerArmL, -0.55 * sit - 0.45 * duck * (1 - sit), 0, 0);
    lerpR(b.lowerArmR, -0.55 * sit - 0.45 * duck * (1 - sit), 0, 0);
  } else if (mode === 'chase_sprint' || mode === 'chase') {
    /* Carrera enojada persiguiendo al ladrón del tráiler (sprint enérgico + brazo en alto agitando/señalando) */
    if (g.ia) g.ia.comb = 0;
    const ph = p.ph || 0;
    const spd = p.speed != null ? p.speed : 6.8;
    const tSec = p.time != null ? p.time : (ph * 0.11);
    const autoWave = Math.max(0, Math.sin(tSec * 2.7) * 1.4 - 0.25);
    const waveAmt = cl(p.wave != null ? p.wave : autoWave, 0, 1);
    const shake = Math.sin(tSec * 15.0);
    const runClip = _animLib.clips.Run;

    if (runClip) {
      const u = (((ph % _TWO_PI) + _TWO_PI) % _TWO_PI) / _TWO_PI;
      const tClip = u * runClip.duration;
      const blend = 1 - Math.exp(-20 * Math.min(dt, 0.05));
      sampleClipToRig(g.rig, runClip, tClip, blend, {
        lockArmL: waveAmt > 0.05,
        lockArmR: false
      });
      if (waveAmt > 0.05) {
        /* Brazo derecho anatómico (upperArmL, -X) levantado agitando el puño/señalando */
        const wk = 1 - Math.exp(-18 * Math.min(dt, 0.05));
        slerpEulerBone(b.upperArmL, -2.18 + shake * 0.28 * waveAmt, 0.16 * waveAmt, -0.26 * waveAmt, wk);
        slerpEulerBone(b.lowerArmL, -0.72 + Math.cos(tSec * 15.0) * 0.24 * waveAmt, 0, 0, wk);
        slerpEulerBone(b.handL, 0.20 * waveAmt, 0, 0, wk);
      }
      return;
    }

    if (b.chest.scale.x !== 1 || b.chest.scale.y !== 1 || b.chest.scale.z !== 1) b.chest.scale.set(1, 1, 1);
    const amp = cl(0.95 + (spd / 8.5) * 0.22, 0.90, 1.18);
    const s = Math.sin(ph);
    const c = Math.cos(ph);

    hipY = 0.845 + Math.cos(ph * 2) * 0.072 * amp;
    lerpR(b.hips, 0.04, s * 0.18 * amp, c * 0.065 * amp);
    lerpR(b.spine, 0.28 * amp, -s * 0.20 * amp, -c * 0.03 * amp);
    lerpR(b.chest, 0.16 * amp, -s * 0.18 * amp, 0);
    lerpR(b.neck, -0.24 * amp, s * 0.18 * amp, 0);
    lerpR(b.head, -0.12 * amp, s * 0.08 * amp, 0);

    const legL = evalGaitLeg(ph, true, amp);
    lerpR(b.thighL, legL.thigh, 0, -0.025);
    lerpR(b.shinL, legL.shin, 0, 0);
    lerpR(b.footL, legL.foot, 0, 0);

    const legR = evalGaitLeg(ph + Math.PI, true, amp);
    lerpR(b.thighR, legR.thigh, 0, 0.025);
    lerpR(b.shinR, legR.shin, 0, 0);
    lerpR(b.footR, legR.foot, 0, 0);

    const uaL = s * 1.12 * amp;
    const uaR = -s * 1.12 * amp;
    const fwdL = Math.max(0, -uaL);
    const fwdR = Math.max(0, -uaR);
    const runArmLX = uaL * (1 - waveAmt) + (-2.18 + shake * 0.28) * waveAmt;
    const runElLX = (-1.12 - fwdL * 0.72) * (1 - waveAmt) + (-0.72 + Math.cos(tSec * 15.0) * 0.24) * waveAmt;

    lerpR(b.upperArmL, runArmLX, fwdL * 0.22 * (1 - waveAmt) + 0.16 * waveAmt, -0.08 - 0.18 * waveAmt);
    lerpR(b.lowerArmL, runElLX, 0, 0);
    lerpR(b.handL, 0.20 * waveAmt, 0, 0);

    lerpR(b.upperArmR, uaR, -fwdR * 0.22, 0.08);
    lerpR(b.lowerArmR, -1.12 - fwdR * 0.72, 0, 0);
    lerpR(b.handR, 0, 0, 0);
  } else if (mode === 'restrained') {
    /* Jugador inmovilizado por 2 dueños agarrándolo de los brazos */
    if (g.ia) g.ia.comb = 0;
    if (b.chest.scale.x !== 1 || b.chest.scale.y !== 1 || b.chest.scale.z !== 1) b.chest.scale.set(1, 1, 1);
    const t = p.time || 0;
    const s = Math.sin(t * 7.2);
    const s2 = Math.cos(t * 4.1);
    hipY = 0.86;
    lerpR(b.hips, 0.03, s2 * 0.05, s * 0.02);
    lerpR(b.spine, 0.06, -s2 * 0.06, 0);
    lerpR(b.chest, 0.04, 0, 0);
    lerpR(b.neck, -0.04, s2 * 0.08, 0);
    lerpR(b.head, 0, 0, 0);
    lerpR(b.thighL, -0.06, 0, -0.08);
    lerpR(b.thighR, -0.06, 0, 0.08);
    lerpR(b.shinL, 0.12, 0, 0);
    lerpR(b.shinR, 0.12, 0, 0);
    lerpR(b.footL, -0.05, 0, 0);
    lerpR(b.footR, -0.05, 0, 0);
    lerpR(b.upperArmL, 0.28 + s * 0.05, 0.25, -0.58);
    lerpR(b.lowerArmL, -0.68, 0, 0);
    lerpR(b.handL, 0, 0, 0);
    lerpR(b.upperArmR, 0.28 - s * 0.05, -0.25, 0.58);
    lerpR(b.lowerArmR, -0.68, 0, 0);
    lerpR(b.handR, 0, 0, 0);
  } else if (mode === 'grab_hold') {
    /* Dueños agarrando e inmovilizando al jugador (y empujón final al ragdoll) */
    if (g.ia) g.ia.comb = 0;
    if (b.chest.scale.x !== 1 || b.chest.scale.y !== 1 || b.chest.scale.z !== 1) b.chest.scale.set(1, 1, 1);
    const shove = cl(p.shove || 0, 0, 1);
    hipY = 0.84 - shove * 0.04;
    lerpR(b.hips, 0.04 + shove * 0.06, 0, 0);
    lerpR(b.spine, 0.18 + shove * 0.20, 0, 0);
    lerpR(b.chest, 0.12 + shove * 0.12, 0, 0);
    lerpR(b.neck, -0.14, 0, 0);
    lerpR(b.head, -0.08, 0, 0);
    lerpR(b.thighL, -0.24, 0, -0.10);
    lerpR(b.thighR, 0.18, 0, 0.10);
    lerpR(b.shinL, 0.36, 0, 0);
    lerpR(b.shinR, 0.22, 0, 0);
    lerpR(b.footL, -0.12, 0, 0);
    lerpR(b.footR, -0.10, 0, 0);
    lerpR(b.upperArmL, -1.18 - shove * 0.45, 0.28, -0.18);
    lerpR(b.lowerArmL, -0.78 + shove * 0.55, 0, 0);
    lerpR(b.handL, 0.15, 0, 0);
    lerpR(b.upperArmR, -1.18 - shove * 0.45, -0.28, 0.18);
    lerpR(b.lowerArmR, -0.78 + shove * 0.55, 0, 0);
    lerpR(b.handR, 0.15, 0, 0);
  } else if (mode === 'scold') {
    /* Tercer dueño hablando de frente indignado y señalando */
    if (g.ia) g.ia.comb = 0;
    if (b.chest.scale.x !== 1 || b.chest.scale.y !== 1 || b.chest.scale.z !== 1) b.chest.scale.set(1, 1, 1);
    const t = p.time || 0;
    const gest = Math.sin(t * 6.5);
    const headShake = Math.sin(t * 3.8);
    hipY = 0.87;
    lerpR(b.hips, 0, headShake * 0.03, 0);
    lerpR(b.spine, 0.10, headShake * 0.06, 0);
    lerpR(b.chest, 0.06, 0, 0);
    lerpR(b.neck, -0.06, headShake * 0.18, 0);
    lerpR(b.head, -0.04, headShake * 0.08, 0);
    lerpR(b.thighL, -0.05, 0, -0.06);
    lerpR(b.thighR, -0.05, 0, 0.06);
    lerpR(b.shinL, 0.08, 0, 0);
    lerpR(b.shinR, 0.08, 0, 0);
    lerpR(b.footL, -0.03, 0, 0);
    lerpR(b.footR, -0.03, 0, 0);
    lerpR(b.upperArmL, -1.48 + gest * 0.24, 0.12, -0.18);
    lerpR(b.lowerArmL, -0.45 + Math.cos(t * 6.5) * 0.24, 0, 0);
    lerpR(b.handL, 0.20, 0, 0);
    lerpR(b.upperArmR, -0.38, -0.20, 0.34);
    lerpR(b.lowerArmR, -1.05, 0, 0);
    lerpR(b.handR, 0, 0, 0);
  } else if (mode === 'sit_truck_bed') {
    /* Sentado en la caja trasera abierta de la camioneta */
    if (g.ia) g.ia.comb = 0;
    if (b.chest.scale.x !== 1 || b.chest.scale.y !== 1 || b.chest.scale.z !== 1) b.chest.scale.set(1, 1, 1);
    hipY = 0.56;
    hipZ = -0.04;
    lerpR(b.hips, 0, 0, 0);
    lerpR(b.spine, 0.08, 0, 0);
    lerpR(b.chest, 0.04, 0, 0);
    lerpR(b.neck, -0.06, 0, 0);
    lerpR(b.head, 0, 0, 0);
    lerpR(b.thighL, -1.38, 0.22, -0.14);
    lerpR(b.thighR, -1.38, -0.22, 0.14);
    lerpR(b.shinL, 1.52, 0, 0);
    lerpR(b.shinR, 1.52, 0, 0);
    lerpR(b.footL, -0.15, 0, 0);
    lerpR(b.footR, -0.15, 0, 0);
    lerpR(b.upperArmL, -0.62, 0.18, -0.34);
    lerpR(b.lowerArmL, -0.52, 0, 0);
    lerpR(b.upperArmR, -0.62, -0.18, 0.34);
    lerpR(b.lowerArmR, -0.52, 0, 0);
  } else {
    /* idle (Blender Idle + Comb automático + giro de cabeza y fumar por código) */
    const a = g.ia;
    a.t += dt;
    a.lt -= dt;
    if (p.noArm || p.lockArmR || g.sm) a.comb = 0;
    const combClip = _animLib.clips.Comb;
    const idleClip = _animLib.clips.Idle;
    const combDur = combClip ? combClip.duration : 1.9;
    if (a.lt <= 0) {
      a.lt = rnd(1.5, 4);
      a.ly = pick([-0.75, -0.4, 0, 0.4, 0.75]);
      if (Math.random() < 0.35) { a.ar = 1.4; a.ai = Math.random() < 0.5 ? 0 : 1; }
      else if (!g.sm && !p.noArm && !p.lockArmR && Math.random() < 0.28) {
        a.comb = combDur;
        a.combDur = combDur;
      }
    }
    a.ar = Math.max(0, a.ar - dt);
    a.comb = Math.max(0, (a.comb || 0) - dt);
    a.lyCur = (a.lyCur || 0) + (((a.comb > 0 ? 0 : a.ly) - (a.lyCur || 0)) * (1 - Math.exp(-3.2 * Math.min(dt, 0.05))));

    if (a.comb > 0 && combClip && !p.noArm && !p.lockArmR && !g.sm) {
      const tComb = cl((a.combDur || combClip.duration) - a.comb, 0, combClip.duration);
      const blend = 1 - Math.exp(-12 * Math.min(dt, 0.05));
      sampleClipToRig(g.rig, combClip, tComb, blend, {
        lockArmL: !!p.lockArmL,
        lockArmR: false
      });
      return;
    }

    if (idleClip) {
      const tIdle = a.t % idleClip.duration;
      const blend = 1 - Math.exp(-10 * Math.min(dt, 0.05));
      const smokeArmR = !!(g.sm && !p.noArm && !p.lockArmR);
      sampleClipToRig(g.rig, idleClip, tIdle, blend, {
        noArm: !!p.noArm,
        lockArmL: !!p.lockArmL,
        lockArmR: !!(p.lockArmR || smokeArmR),
        neckYaw: a.lyCur * 0.35,
        headYaw: a.lyCur * 0.65
      });
      if (smokeArmR) {
        const u = (a.t % 4) / 4;
        const lift = u < 0.3 ? Math.sin((u / 0.3) * Math.PI) : 0;
        if (lift > 0.9 && p.onPuff && Math.random() < 0.2) p.onPuff(g);
        const ax = -lift * 1.35 + Math.sin(a.t * 1.7 + 1) * 0.04;
        const az = 0.08;
        lerpR(b.upperArmR, ax, 0, az, blend);
        lerpR(b.lowerArmR, -0.26 - lift * 0.58, 0, 0, blend);
      }
      return;
    }

    const combP = a.comb > 0 ? 1 - a.comb / 1.9 : 0;
    const combW = a.comb > 0 ? Math.sin(Math.PI * combP) : 0;
    const br = Math.sin(a.t * 2.2);

    lerpR(b.hips, 0, 0, 0);
    lerpR(b.spine, br * 0.015, 0, 0);
    lerpR(b.chest, -br * 0.02, 0, 0);
    b.chest.scale.set(1 + br * 0.02, 1 + br * 0.015, 1 + br * 0.025);
    lerpR(b.neck, Math.sin(a.t * 0.9) * 0.04, a.ly * 0.35, 0, 1 - Math.exp(-3 * dt));
    lerpR(b.head, Math.sin(a.t * 0.9) * 0.03 - combW * 0.16, a.ly * 0.65 * (1 - combW * 0.7), 0, 1 - Math.exp(-3 * dt));

    lerpR(b.thighL, -0.04, 0, -0.035);
    lerpR(b.thighR, 0.02, 0, 0.035);
    lerpR(b.shinL, 0.09, 0, 0);
    lerpR(b.shinR, 0.07, 0, 0);
    lerpR(b.footL, -0.04, 0, 0);
    lerpR(b.footR, -0.07, 0, 0);

    if (!p.noArm) {
      for (let i = 0; i < 2; i++) {
        if ((i === 0 && p.lockArmL) || (i === 1 && p.lockArmR)) continue;
        const ua = i === 0 ? b.upperArmL : b.upperArmR;
        const la = i === 0 ? b.lowerArmL : b.lowerArmR;
        if (i === 1 && combW > 0.01) {
          const sweep = Math.sin(combP * Math.PI * 2) * 0.22;
          lerpR(ua, -2.55 * combW + sweep * 0.4, 0, -0.785 * combW);
          lerpR(la, -0.26 - 1.45 * combW - sweep, 0, 0);
          continue;
        }
        let lift = a.ar > 0 && i === a.ai ? Math.sin(Math.PI * (1 - a.ar / 1.4)) : 0;
        if (g.sm && i === 1) {
          const u = (a.t % 4) / 4;
          lift = u < 0.3 ? Math.sin((u / 0.3) * Math.PI) : 0;
          if (lift > 0.9 && p.onPuff && Math.random() < 0.2) p.onPuff(g);
        }
        const ax = -lift * (g.sm ? 1.35 : 1.1) + Math.sin(a.t * 1.7 + i) * 0.04;
        const az = (i ? 1 : -1) * (0.06 + br * 0.02);
        lerpR(ua, ax, 0, az);
        lerpR(la, -0.26 - lift * 0.58, 0, 0);
      }
    }
  }

  b.hips.position.x += (hipX - b.hips.position.x) * k;
  b.hips.position.y += (hipY - b.hips.position.y) * k;
  b.hips.position.z += (hipZ - b.hips.position.z) * k;
}

function slerpEulerBone(bone, rx, ry, rz, w) {
  _eAdd.set(rx, ry, rz, 'YXZ');
  _qAdd.setFromEuler(_eAdd);
  bone.quaternion.slerp(_qAdd, w);
}

/* Superpone suavemente la guardia de boxeo (Click Derecho con puños) sobre idle o caminata */
export function applyBoxingGuard(g, guardW, pitch = 0, timeSec = 0, isMoving = false) {
  if (!g || !g.rig || g.rig.ragdoll || guardW <= 1e-4) return;
  const w = cl(guardW, 0, 1);
  const b = g.rig.bones;
  const p = cl(pitch || 0, -0.55, 0.65);
  const bob = Math.sin(timeSec * 5.4) * 0.024;
  const sway = Math.cos(timeSec * 2.7) * 0.03;

  /* Torso ligeramente perfilado (hombro izquierdo adelante, hombro derecho cargado atrás para el uppercut) */
  slerpEulerBone(b.spine, 0.14 - p * 0.22 + bob * 0.4, -0.16 + sway, 0, w * 0.85);
  slerpEulerBone(b.chest, 0.08 - p * 0.18 + bob * 0.3, -0.18 + sway, 0, w * 0.9);
  slerpEulerBone(b.neck, -0.08 - p * 0.25, 0.18, 0, w * 0.85);
  slerpEulerBone(b.head, -0.06 - p * 0.30, 0.16, 0, w * 0.85);

  /* Mano adelantada izquierda (upperArmR, +X): guardia media-alta al frente */
  slerpEulerBone(b.upperArmR, -1.08 - p * 0.48 + bob * 0.8, -0.30, 0.12, w);
  slerpEulerBone(b.lowerArmR, -1.72 + bob * 0.5, 0, 0, w);
  slerpEulerBone(b.handR, 0.24, 0, 0, w);

  /* Mano atrasada derecha (upperArmL, -X): pegada al mentón lista para el uppercut */
  slerpEulerBone(b.upperArmL, -0.92 - p * 0.45 - bob * 0.6, 0.38, -0.16, w);
  slerpEulerBone(b.lowerArmL, -1.96 - bob * 0.4, 0, 0, w);
  slerpEulerBone(b.handL, 0.26, 0, 0, w);

  /* Si está quieto en guardia, flexionar rodillas en postura de combate */
  if (!isMoving) {
    const lw = w * 0.85;
    slerpEulerBone(b.hips, 0, -0.18, 0, lw);
    slerpEulerBone(b.thighR, -0.28, 0, 0.05, lw);
    slerpEulerBone(b.shinR, 0.42, 0, 0, lw);
    slerpEulerBone(b.footR, -0.14, 0, 0, lw);
    slerpEulerBone(b.thighL, 0.20, 0, -0.06, lw);
    slerpEulerBone(b.shinL, 0.34, 0, 0, lw);
    slerpEulerBone(b.footL, -0.18, 0, 0, lw);
    b.hips.position.y += ((0.835 + bob * 0.6) - b.hips.position.y) * lw;
  }
}

/* Superpone la pose de seña para parar el ómnibus: solo el brazo derecho anatómico (upperArmL, -X) en T-pose horizontal */
export function applyBusHailPose(g, hailW) {
  if (!g || !g.rig || g.rig.ragdoll || hailW <= 1e-4) return;
  const u = cl(hailW, 0, 1);
  const w = u * u * (3 - 2 * u);
  const b = g.rig.bones;
  if (!b || !b.upperArmL || !b.lowerArmL || !b.handL) return;
  slerpEulerBone(b.upperArmL, 0, 0, -Math.PI * 0.5, w);
  slerpEulerBone(b.lowerArmL, 0, 0, 0, w);
  slerpEulerBone(b.handL, 0, 0, 0, w);
}

/* Superpone animación procedural de agarrar bolso del suelo y colgarlo en el hombro izquierdo anatómico (upperArmR, +X) */
export function applyLeatherBagGrabPose(g, progress, isMoving = false) {
  if (!g || !g.rig || g.rig.ragdoll) return;
  const u = cl(progress, 0, 1);
  if (u <= 1e-4 || u >= 0.9999) return;
  const b = g.rig.bones;
  if (!b || !b.spine || !b.chest || !b.upperArmR || !b.lowerArmR || !b.handR) return;
  if (g.ia) g.ia.comb = 0;

  const pickU = 0.42;
  const settleU = 0.78;

  /* Peso global suave: entra en los primeros ~18% y sale limpiamente en el último 22% */
  const fadeIn = es_(u / 0.16);
  const fadeOut = u <= settleU ? 1 : (1 - es_((u - settleU) / (1 - settleU)));
  const w = fadeIn * fadeOut;
  if (w <= 1e-4) return;

  let spineX = 0, spineY = 0, spineZ = 0;
  let chestX = 0, chestY = 0, chestZ = 0;
  let headPitch = 0;
  let uaX = 0, uaY = 0, uaZ = 0;
  let laX = 0;
  let handX = 0;
  let crouchAmt = 0;

  if (u <= pickU) {
    /* Fase 1: inclinarse hacia adelante y bajar el brazo izquierdo anatómico (+X) a agarrar la correa */
    const p1 = es_(u / pickU);
    spineX = 0.44 * p1;
    spineY = -0.18 * p1;
    spineZ = -0.07 * p1;
    chestX = 0.34 * p1;
    chestY = -0.22 * p1;
    chestZ = -0.06 * p1;
    headPitch = -0.22 * p1;
    uaX = -0.96 * p1;
    uaY = -0.12 * p1;
    uaZ = 0.16 * p1;
    laX = -0.34 * p1;
    handX = 0.24 * p1;
    crouchAmt = p1;
  } else {
    /* Fase 2: enderezar torso, levantar bolso y pasar la correa sobre el hombro izquierdo */
    const p2 = es_((u - pickU) / (settleU - pickU));
    const liftArc = Math.sin(p2 * Math.PI);
    spineX = 0.44 * (1 - p2) - 0.04 * p2;
    spineY = -0.18 * (1 - p2) + 0.08 * p2;
    spineZ = -0.07 * (1 - p2) + 0.04 * p2;
    chestX = 0.34 * (1 - p2) - 0.03 * p2;
    chestY = -0.22 * (1 - p2) + 0.10 * p2;
    chestZ = -0.06 * (1 - p2) + 0.03 * p2;
    headPitch = -0.22 * (1 - p2);

    /* Brazo izquierdo sube en arco amplio para colgar la correa y acomodarla sobre el hombro */
    uaX = (-0.96 * (1 - p2) - 0.56 * p2) - 0.88 * liftArc;
    uaY = (-0.12 * (1 - p2) - 0.14 * p2) - 0.16 * liftArc;
    uaZ = (0.16 * (1 - p2) + 0.26 * p2) + 0.24 * liftArc;
    laX = (-0.34 * (1 - p2) - 0.98 * p2) - 0.62 * liftArc;
    handX = 0.24 * (1 - p2) + 0.12 * p2;
    crouchAmt = 1 - p2;
  }

  slerpEulerBone(b.spine, spineX, spineY, spineZ, w * 0.9);
  slerpEulerBone(b.chest, chestX, chestY, chestZ, w * 0.92);
  if (b.neck) slerpEulerBone(b.neck, headPitch * 0.45, 0, 0, w * 0.65);
  if (b.head) slerpEulerBone(b.head, headPitch * 0.55, 0, 0, w * 0.65);

  slerpEulerBone(b.upperArmR, uaX, uaY, uaZ, w);
  slerpEulerBone(b.lowerArmR, laX, 0, 0, w);
  slerpEulerBone(b.handR, handX, 0, 0, w);

  /* Flexión suave de rodillas solo cuando está quieto para acompañar el agachado sin pelear con la caminata */
  if (!isMoving && crouchAmt > 1e-3) {
    const cw = w * crouchAmt * 0.85;
    if (b.hips) b.hips.position.y += ((0.88 - 0.085 * crouchAmt) - b.hips.position.y) * cw;
    if (b.thighL) slerpEulerBone(b.thighL, -0.24 * crouchAmt, 0, -0.04, cw);
    if (b.shinL)  slerpEulerBone(b.shinL,   0.46 * crouchAmt, 0, 0, cw);
    if (b.footL)  slerpEulerBone(b.footL,  -0.22 * crouchAmt, 0, 0, cw);
    if (b.thighR) slerpEulerBone(b.thighR, -0.24 * crouchAmt, 0, 0.04, cw);
    if (b.shinR)  slerpEulerBone(b.shinR,   0.46 * crouchAmt, 0, 0, cw);
    if (b.footR)  slerpEulerBone(b.footR,  -0.22 * crouchAmt, 0, 0, cw);
  }
}

/* ---------- Pose de sostener bolso en el hombro izquierdo anatómico (upperArmR, +X) ----------
   Cuando el jugador lleva el bolso quieto o caminando (no corriendo), levanta el codo hacia
   afuera (+Z en espacio del pecho) preservando exactamente el ángulo del antebrazo en espacio
   del pecho para que parezca que agarra/acomoda la bolsa en vez de atravesarla. */
const _BAG_HOLD_Z_AXIS = new THREE.Vector3(0, 0, 1);
const _BAG_HOLD_ELBOW_LIFT = 0.68; // ~39° hacia afuera/arriba
const _bagHoldLiftQ = new THREE.Quaternion();
const _bagHoldOrigUaQ = new THREE.Quaternion();
const _bagHoldForeQ = new THREE.Quaternion();
const _bagHoldInvQ = new THREE.Quaternion();

function clearLeatherBagHoldOffset(g) {
  const st = g && g._bagHold;
  if (!st || !st.applied) return;
  st.applied = false;
  const b = g.rig && g.rig.bones;
  if (!b || !b.upperArmR || !b.lowerArmR) return;
  /* Preservar orientación actual del antebrazo en espacio del pecho y deshacer la elevación del codo */
  _bagHoldForeQ.copy(b.upperArmR.quaternion).multiply(b.lowerArmR.quaternion);
  _bagHoldInvQ.copy(st.liftQ).invert();
  b.upperArmR.quaternion.premultiply(_bagHoldInvQ);
  _bagHoldInvQ.copy(b.upperArmR.quaternion).invert();
  b.lowerArmR.quaternion.copy(_bagHoldInvQ).multiply(_bagHoldForeQ);
}

export function applyLeatherBagHoldPose(g, active, dt = 0.016) {
  if (!g || !g.rig || g.rig.ragdoll) {
    if (g && g._bagHold) {
      g._bagHold.applied = false;
      g._bagHold.w = 0;
    }
    return;
  }
  const b = g.rig.bones;
  if (!b || !b.upperArmR || !b.lowerArmR) return;

  let st = g._bagHold;
  if (!st) {
    st = { w: 0, applied: false, liftQ: new THREE.Quaternion() };
    g._bagHold = st;
  }

  /* Deshacer la elevación previa si no pasó por animateHumanoid en este frame (evita acumulación) */
  clearLeatherBagHoldOffset(g);

  const target = active ? 1 : 0;
  const rate = active ? 12 : 14;
  st.w += (target - st.w) * (1 - Math.exp(-rate * Math.min(dt || 0.016, 0.05)));
  if (st.w < 1e-4) {
    st.w = 0;
    return;
  }

  const s = st.w * st.w * (3 - 2 * st.w);
  _bagHoldLiftQ.setFromAxisAngle(_BAG_HOLD_Z_AXIS, _BAG_HOLD_ELBOW_LIFT * s);
  st.liftQ.copy(_bagHoldLiftQ);
  st.applied = true;

  /* Guardar orientación actual del antebrazo en espacio del pecho */
  _bagHoldOrigUaQ.copy(b.upperArmR.quaternion);
  _bagHoldForeQ.copy(_bagHoldOrigUaQ).multiply(b.lowerArmR.quaternion);

  /* Levantar el codo hacia afuera (+Z en espacio del pecho) */
  b.upperArmR.quaternion.premultiply(_bagHoldLiftQ);

  /* Compensar el antebrazo para mantener exactamente su ángulo en espacio del pecho */
  _bagHoldInvQ.copy(b.upperArmR.quaternion).invert();
  b.lowerArmR.quaternion.copy(_bagHoldInvQ).multiply(_bagHoldForeQ);
}

/* ---------- Animaciones dedicadas del NPC único Anuel y secuencia de entrega del bolso ---------- */

/* Rutina de trabajo mecánico dentro de Los Diablos Custom (ajustar, revisar, manipular herramientas) */
export function applyAnuelWorkPose(g, timeSec = 0, stationKind = 'workbench', dt = 0.016) {
  if (!g || !g.rig || g.rig.ragdoll) return;
  const b = g.rig.bones;
  if (!b || !b.spine || !b.chest) return;
  if (g.ia) g.ia.comb = 0;

  const k = 1 - Math.exp(-12 * Math.min(dt || 0.016, 0.05));
  const t = timeSec || 0;
  /* Alternar fases entre ajustar/atornillar y revisar la pieza */
  const cycle = (t % 7.5) / 7.5;
  const inspectPhase = cycle > 0.68 ? Math.sin(((cycle - 0.68) / 0.32) * Math.PI) : 0;
  const wrench = Math.sin(t * 6.8) * (1 - inspectPhase * 0.7);
  const wrench2 = Math.cos(t * 6.8) * (1 - inspectPhase * 0.7);
  const sway = Math.sin(t * 1.45) * 0.06;
  const leanExtra = stationKind === 'welding' ? 0.08 : (stationKind === 'paint' ? -0.04 : 0.02);

  if (b.chest.scale.x !== 1 || b.chest.scale.y !== 1 || b.chest.scale.z !== 1) {
    b.chest.scale.set(1, 1, 1);
  }
  b.hips.position.x += (0 - b.hips.position.x) * k;
  b.hips.position.y += ((0.855 - inspectPhase * 0.015) - b.hips.position.y) * k;
  b.hips.position.z += (0.03 - b.hips.position.z) * k;

  slerpEulerBone(b.hips, 0.04, sway * 0.5, 0, k);
  slerpEulerBone(b.spine, 0.16 + leanExtra + wrench * 0.03, sway, 0, k);
  slerpEulerBone(b.chest, 0.12 + leanExtra * 0.6 + wrench * 0.03, sway * 1.2 + wrench2 * 0.05, 0, k);
  slerpEulerBone(b.neck, 0.14 - inspectPhase * 0.08, -sway * 0.6 + inspectPhase * 0.18, 0, k);
  slerpEulerBone(b.head, 0.18 - inspectPhase * 0.10, inspectPhase * 0.22 * Math.sin(t * 2.2), 0, k);

  /* Postura firme frente al banco de trabajo */
  slerpEulerBone(b.thighL, -0.10, 0, -0.06, k);
  slerpEulerBone(b.shinL, 0.18, 0, 0, k);
  slerpEulerBone(b.footL, -0.08, 0, 0, k);
  slerpEulerBone(b.thighR, 0.08, 0, 0.06, k);
  slerpEulerBone(b.shinR, 0.14, 0, 0, k);
  slerpEulerBone(b.footR, -0.06, 0, 0, k);

  /* Brazo derecho anatómico (upperArmL, -X): movimiento rítmico de llave/herramienta */
  const rArmX = -0.96 - leanExtra * 0.8 + wrench * 0.22 - inspectPhase * 0.28;
  const rArmY = 0.22 + wrench2 * 0.16 - inspectPhase * 0.14;
  const rArmZ = -0.10 - Math.abs(wrench) * 0.08;
  const rElbowX = -1.12 - wrench * 0.34 - inspectPhase * 0.32;
  slerpEulerBone(b.upperArmL, rArmX, rArmY, rArmZ, k);
  slerpEulerBone(b.lowerArmL, rElbowX, 0, 0, k);
  slerpEulerBone(b.handL, 0.18 + wrench2 * 0.28, 0, wrench * 0.25, k);

  /* Brazo izquierdo anatómico (upperArmR, +X): sostiene/estabiliza la pieza sobre el banco */
  const lArmX = -0.82 - leanExtra * 0.6 - wrench * 0.06 - inspectPhase * 0.18;
  const lArmY = -0.26 + inspectPhase * 0.12;
  const lArmZ = 0.10 + inspectPhase * 0.10;
  const lElbowX = -1.04 + wrench2 * 0.08 - inspectPhase * 0.25;
  slerpEulerBone(b.upperArmR, lArmX, lArmY, lArmZ, k);
  slerpEulerBone(b.lowerArmR, lElbowX, 0, 0, k);
  slerpEulerBone(b.handR, 0.12, -0.15, 0, k);
}

/* Sostiene el bolso de cuero en la mano derecha anatómica (handL, -X) al caminar o estar quieto */
export function applyAnuelBagHoldPose(g, isMoving = false, phase = 0, dt = 0.016) {
  if (!g || !g.rig || g.rig.ragdoll) return;
  const b = g.rig.bones;
  if (!b || !b.upperArmL || !b.lowerArmL || !b.handL) return;
  const k = 1 - Math.exp(-16 * Math.min(dt || 0.016, 0.05));
  const sway = isMoving ? Math.sin(phase) * 0.09 : Math.sin(phase * 0.5) * 0.02;
  slerpEulerBone(b.upperArmL, -0.16 + sway, 0.06, -0.16, k);
  slerpEulerBone(b.lowerArmL, -0.28 - Math.max(0, sway) * 0.25, 0, 0, k);
  slerpEulerBone(b.handL, 0.14, 0, -0.06, k);
}

/* Beat 2 (Jugador): sube mano izquierda anatómica (upperArmR, +X) al hombro, se saca el bolso y lo extiende hacia Anuel */
export function applyPlayerBagHandoffPose(g, progress, dt = 0.016) {
  if (!g || !g.rig || g.rig.ragdoll) return;
  const b = g.rig.bones;
  if (!b) return;
  if (g.ia) g.ia.comb = 0;
  const u = cl(progress, 0, 1);
  const k = 1 - Math.exp(-18 * Math.min(dt || 0.016, 0.05));

  let spX = 0, spY = 0, chX = 0, chY = 0, hdY = 0;
  let uaRX = 0, uaRY = 0, uaRZ = 0.08, laRX = -0.24, hdRX = 0;

  if (u < 0.34) {
    /* Sub-fase A: mano izquierda sube al hombro izquierdo a agarrar la correa */
    const t = es_(u / 0.34);
    spX = 0.04 * t;
    spY = 0.10 * t;
    chY = 0.14 * t;
    hdY = -0.10 * t;
    uaRX = -1.18 * t;
    uaRY = -0.22 * t;
    uaRZ = 0.08 + 0.46 * t;
    laRX = -0.24 - 1.56 * t;
    hdRX = 0.24 * t;
  } else if (u < 0.68) {
    /* Sub-fase B: levanta el bolso por encima/fuera del hombro y lo trae adelante */
    const t = es_((u - 0.34) / 0.34);
    const arc = Math.sin(t * Math.PI);
    spX = 0.04 + 0.04 * t;
    spY = 0.10 * (1 - t) - 0.08 * t;
    chY = 0.14 * (1 - t) - 0.12 * t;
    hdY = -0.10 * (1 - t);
    uaRX = -1.18 - 0.52 * arc + 0.06 * t;
    uaRY = -0.22 + 0.06 * t;
    uaRZ = 0.54 * (1 - t) + 0.14 * t + 0.12 * arc;
    laRX = -1.80 * (1 - t) - 0.56 * t;
    hdRX = 0.24 * (1 - t) + 0.16 * t;
  } else {
    /* Sub-fase C: extiende el brazo izquierdo hacia adelante entregando el bolso a Anuel */
    const t = es_((u - 0.68) / 0.32);
    spX = 0.08 + 0.06 * t;
    spY = -0.08 - 0.08 * t;
    chX = 0.06 * t;
    chY = -0.12 - 0.08 * t;
    hdY = 0.10 * t;
    uaRX = -1.12 - 0.22 * t;
    uaRY = -0.16 - 0.10 * t;
    uaRZ = 0.14 * (1 - t) - 0.06 * t;
    laRX = -0.56 + 0.30 * t;
    hdRX = 0.16 + 0.10 * t;
  }

  b.hips.position.y += (0.87 - b.hips.position.y) * k;
  slerpEulerBone(b.hips, 0, -spY * 0.3, 0, k);
  slerpEulerBone(b.spine, spX, spY, 0, k);
  slerpEulerBone(b.chest, chX, chY, 0, k);
  slerpEulerBone(b.neck, -spX * 0.4, hdY * 0.5, 0, k);
  slerpEulerBone(b.head, -0.02, hdY * 0.5, 0, k);

  /* Piernas estables */
  slerpEulerBone(b.thighL, -0.05, 0, -0.04, k);
  slerpEulerBone(b.shinL, 0.10, 0, 0, k);
  slerpEulerBone(b.footL, -0.04, 0, 0, k);
  slerpEulerBone(b.thighR, 0.06, 0, 0.04, k);
  slerpEulerBone(b.shinR, 0.08, 0, 0, k);
  slerpEulerBone(b.footR, -0.05, 0, 0, k);

  /* Brazo izquierdo anatómico (upperArmR, +X) ejecuta la entrega */
  slerpEulerBone(b.upperArmR, uaRX, uaRY, uaRZ, k);
  slerpEulerBone(b.lowerArmR, laRX, 0, 0, k);
  slerpEulerBone(b.handR, hdRX, 0, 0, k);

  /* Brazo derecho anatómico (upperArmL, -X) relajado */
  slerpEulerBone(b.upperArmL, 0.02, 0, -0.10, k);
  slerpEulerBone(b.lowerArmL, -0.24, 0, 0, k);
  slerpEulerBone(b.handL, 0, 0, 0, k);
}

/* Beat 2-3 (Anuel): extiende mano derecha anatómica (upperArmL, -X) a recibir el bolso y la recoge sosteniéndolo */
export function applyAnuelReceiveBagPose(g, stage, progress, dt = 0.016) {
  if (!g || !g.rig || g.rig.ragdoll) return;
  const b = g.rig.bones;
  if (!b) return;
  if (g.ia) g.ia.comb = 0;
  const u = cl(progress, 0, 1);
  const k = 1 - Math.exp(-18 * Math.min(dt || 0.016, 0.05));

  let spX = 0, chY = 0, uaLX = 0, uaLY = 0, uaLZ = -0.10, laLX = -0.24, hdLX = 0;
  if (stage === 'reach') {
    /* Durante Beat 2: espera atento y a partir de u=0.52 extiende mano derecha a recibir el bolso */
    const t = es_(cl((u - 0.50) / 0.50, 0, 1));
    spX = 0.08 * t;
    chY = 0.14 * t;
    uaLX = -1.26 * t;
    uaLY = 0.22 * t;
    uaLZ = -0.10 + 0.18 * t;
    laLX = -0.24 - 0.10 * t;
    hdLX = 0.18 * t;
  } else {
    /* Durante Beat 3: toma el bolso y lo recoge a su costado manteniéndolo visiblemente en handL */
    const t = es_(u);
    spX = 0.08 * (1 - t);
    chY = 0.14 * (1 - t);
    uaLX = -1.26 * (1 - t) + (-0.22) * t;
    uaLY = 0.22 * (1 - t) + 0.06 * t;
    uaLZ = 0.08 * (1 - t) + (-0.16) * t;
    laLX = -0.34 * (1 - t) + (-0.30) * t;
    hdLX = 0.18 * (1 - t) + 0.14 * t;
  }

  b.hips.position.y += (0.875 - b.hips.position.y) * k;
  slerpEulerBone(b.hips, 0, 0, 0, k);
  slerpEulerBone(b.spine, spX * 0.6, chY * 0.5, 0, k);
  slerpEulerBone(b.chest, spX * 0.4, chY, 0, k);
  slerpEulerBone(b.neck, 0.04, -chY * 0.4, 0, k);
  slerpEulerBone(b.head, 0.05, -chY * 0.3, 0, k);

  slerpEulerBone(b.thighL, -0.04, 0, -0.04, k);
  slerpEulerBone(b.shinL, 0.08, 0, 0, k);
  slerpEulerBone(b.footL, -0.04, 0, 0, k);
  slerpEulerBone(b.thighR, 0.04, 0, 0.04, k);
  slerpEulerBone(b.shinR, 0.08, 0, 0, k);
  slerpEulerBone(b.footR, -0.04, 0, 0, k);

  /* Brazo derecho anatómico (upperArmL, -X) recibe y sostiene el bolso */
  slerpEulerBone(b.upperArmL, uaLX, uaLY, uaLZ, k);
  slerpEulerBone(b.lowerArmL, laLX, 0, 0, k);
  slerpEulerBone(b.handL, hdLX, 0, -0.04, k);

  /* Brazo izquierdo anatómico (upperArmR, +X) libre y relajado */
  slerpEulerBone(b.upperArmR, 0.04, 0, 0.10, k);
  slerpEulerBone(b.lowerArmR, -0.24, 0, 0, k);
  slerpEulerBone(b.handR, 0, 0, 0, k);
}

/* Beat 3 (Jugador): baja su brazo izquierdo ya vacío y espera el pago */
export function applyPlayerRelaxAfterHandoffPose(g, progress, dt = 0.016) {
  if (!g || !g.rig || g.rig.ragdoll) return;
  const b = g.rig.bones;
  if (!b) return;
  const t = es_(cl(progress, 0, 1));
  const k = 1 - Math.exp(-16 * Math.min(dt || 0.016, 0.05));

  b.hips.position.y += (0.875 - b.hips.position.y) * k;
  slerpEulerBone(b.hips, 0, 0, 0, k);
  slerpEulerBone(b.spine, 0.10 * (1 - t), -0.10 * (1 - t), 0, k);
  slerpEulerBone(b.chest, 0.06 * (1 - t), -0.14 * (1 - t), 0, k);
  slerpEulerBone(b.neck, 0, 0, 0, k);
  slerpEulerBone(b.head, 0, 0, 0, k);

  slerpEulerBone(b.upperArmR, -1.34 * (1 - t), -0.26 * (1 - t), -0.06 * (1 - t) + 0.08 * t, k);
  slerpEulerBone(b.lowerArmR, -0.26, 0, 0, k);
  slerpEulerBone(b.handR, 0.24 * (1 - t), 0, 0, k);

  slerpEulerBone(b.upperArmL, 0.02, 0, -0.10, k);
  slerpEulerBone(b.lowerArmL, -0.24, 0, 0, k);
  slerpEulerBone(b.handL, 0, 0, 0, k);
}

/* Beat 4 (Anuel): mantiene el bolso en handL y con la OTRA mano libre (upperArmR/handR, vacía) hace gesto de entregar plata */
export function applyAnuelPayEmptyHandPose(g, progress, dt = 0.016) {
  if (!g || !g.rig || g.rig.ragdoll) return;
  const b = g.rig.bones;
  if (!b) return;
  if (g.ia) g.ia.comb = 0;
  const u = cl(progress, 0, 1);
  const k = 1 - Math.exp(-18 * Math.min(dt || 0.016, 0.05));

  let spX = 0, chY = 0, nod = 0;
  let uaRX = 0.04, uaRY = 0, uaRZ = 0.10, laRX = -0.24, hdRX = 0, hdRY = 0;

  if (u < 0.28) {
    /* Lleva la mano libre brevemente hacia el bolsillo/cintura */
    const t = es_(u / 0.28);
    spX = 0.02 * t;
    chY = 0.10 * t;
    uaRX = 0.04 + 0.18 * t;
    uaRY = -0.18 * t;
    uaRZ = 0.10 + 0.10 * t;
    laRX = -0.24 - 0.86 * t;
    hdRX = 0.10 * t;
  } else if (u < 0.62) {
    /* Extiende la mano libre vacía hacia adelante en gesto claro de entrega */
    const t = es_((u - 0.28) / 0.34);
    spX = 0.02 + 0.10 * t;
    chY = 0.10 * (1 - t) - 0.16 * t;
    nod = 0.12 * t;
    uaRX = 0.22 + (-1.36 - 0.22) * t;
    uaRY = -0.18 - 0.06 * t;
    uaRZ = 0.20 + (-0.06 - 0.20) * t;
    laRX = -1.10 + (-0.22 - (-1.10)) * t;
    hdRX = 0.10 + 0.22 * t;
    hdRY = 0.32 * t;
  } else if (u < 0.78) {
    /* Pausa breve en el ápice de la entrega (cuando se acreditan los $2000) */
    const t = es_((u - 0.62) / 0.16);
    spX = 0.12 - 0.02 * t;
    chY = -0.16;
    nod = 0.12 + Math.sin(t * Math.PI) * 0.12;
    uaRX = -1.36 + 0.04 * t;
    uaRY = -0.24;
    uaRZ = -0.06;
    laRX = -0.22 - 0.06 * t;
    hdRX = 0.32;
    hdRY = 0.32;
  } else {
    /* Baja suavemente la mano libre mientras conserva el bolso en la otra */
    const t = es_((u - 0.78) / 0.22);
    spX = 0.10 * (1 - t);
    chY = -0.16 * (1 - t);
    nod = 0.12 * (1 - t);
    uaRX = -1.32 * (1 - t) + 0.04 * t;
    uaRY = -0.24 * (1 - t);
    uaRZ = -0.06 * (1 - t) + 0.10 * t;
    laRX = -0.28;
    hdRX = 0.32 * (1 - t);
    hdRY = 0.32 * (1 - t);
  }

  b.hips.position.y += (0.875 - b.hips.position.y) * k;
  slerpEulerBone(b.hips, 0, -chY * 0.25, 0, k);
  slerpEulerBone(b.spine, spX * 0.6, chY * 0.5, 0, k);
  slerpEulerBone(b.chest, spX * 0.5, chY, 0, k);
  slerpEulerBone(b.neck, nod * 0.5, -chY * 0.35, 0, k);
  slerpEulerBone(b.head, nod, -chY * 0.25, 0, k);

  slerpEulerBone(b.thighL, -0.04, 0, -0.04, k);
  slerpEulerBone(b.shinL, 0.08, 0, 0, k);
  slerpEulerBone(b.footL, -0.04, 0, 0, k);
  slerpEulerBone(b.thighR, 0.04, 0, 0.04, k);
  slerpEulerBone(b.shinR, 0.08, 0, 0, k);
  slerpEulerBone(b.footR, -0.04, 0, 0, k);

  /* Mano derecha anatómica (handL) SIGUE sosteniendo el bolso */
  slerpEulerBone(b.upperArmL, -0.20, 0.06, -0.16, k);
  slerpEulerBone(b.lowerArmL, -0.30, 0, 0, k);
  slerpEulerBone(b.handL, 0.14, 0, -0.06, k);

  /* Mano izquierda anatómica (handR, VACÍA) realiza el gesto de entregar */
  slerpEulerBone(b.upperArmR, uaRX, uaRY, uaRZ, k);
  slerpEulerBone(b.lowerArmR, laRX, 0, 0, k);
  slerpEulerBone(b.handR, hdRX, hdRY, 0, k);
}

/* Beat 4 (Jugador): extiende mano derecha anatómica (handL) a recibir el pago */
export function applyPlayerReceivePayPose(g, progress, dt = 0.016) {
  if (!g || !g.rig || g.rig.ragdoll) return;
  const b = g.rig.bones;
  if (!b) return;
  const u = cl(progress, 0, 1);
  const k = 1 - Math.exp(-16 * Math.min(dt || 0.016, 0.05));

  let reach = 0;
  if (u >= 0.30 && u < 0.64) reach = es_((u - 0.30) / 0.34);
  else if (u >= 0.64 && u < 0.80) reach = 1;
  else if (u >= 0.80) reach = 1 - es_((u - 0.80) / 0.20);

  b.hips.position.y += (0.875 - b.hips.position.y) * k;
  slerpEulerBone(b.hips, 0, 0, 0, k);
  slerpEulerBone(b.spine, 0.06 * reach, 0.08 * reach, 0, k);
  slerpEulerBone(b.chest, 0.04 * reach, 0.10 * reach, 0, k);
  slerpEulerBone(b.neck, 0.04 * reach, 0, 0, k);
  slerpEulerBone(b.head, 0.08 * reach, 0, 0, k);

  slerpEulerBone(b.upperArmL, -1.16 * reach, 0.18 * reach, -0.10 + 0.14 * reach, k);
  slerpEulerBone(b.lowerArmL, -0.26 - 0.16 * reach, 0, 0, k);
  slerpEulerBone(b.handL, 0.24 * reach, -0.24 * reach, 0, k);

  slerpEulerBone(b.upperArmR, 0.02, 0, 0.10, k);
  slerpEulerBone(b.lowerArmR, -0.24, 0, 0, k);
  slerpEulerBone(b.handR, 0, 0, 0, k);
}

/* Beat 6 (Anuel): frente a la puerta de Casa de Anuel, levanta el brazo derecho (handL) y lanza el bolso hacia adentro */
export function applyAnuelBagTossPose(g, progress, dt = 0.016) {
  if (!g || !g.rig || g.rig.ragdoll) return;
  const b = g.rig.bones;
  if (!b) return;
  if (g.ia) g.ia.comb = 0;
  const u = cl(progress, 0, 1);
  const k = 1 - Math.exp(-20 * Math.min(dt || 0.016, 0.05));

  let spX = 0, chY = 0, hdX = 0;
  let uaLX = -0.20, uaLY = 0.06, uaLZ = -0.16, laLX = -0.30, hdLX = 0.14;

  if (u < 0.30) {
    /* Preparación: echa ligeramente el brazo hacia atrás y abajo */
    const t = es_(u / 0.30);
    spX = -0.07 * t;
    chY = -0.18 * t;
    hdX = -0.04 * t;
    uaLX = -0.20 + (0.46 - (-0.20)) * t;
    uaLY = 0.06 - 0.14 * t;
    uaLZ = -0.16 - 0.12 * t;
    laLX = -0.30 - 0.24 * t;
    hdLX = 0.14 - 0.10 * t;
  } else if (u < 0.64) {
    /* Lanzamiento: levanta el brazo en arco amplio hacia adelante y arriba arrojando el bolso hacia adentro de la casa */
    const raw = (u - 0.30) / 0.34;
    const t = 1 - Math.pow(1 - raw, 2.4);
    spX = -0.07 + (0.18 - (-0.07)) * t;
    chY = -0.18 + (0.24 - (-0.18)) * t;
    hdX = -0.04 - 0.10 * t;
    uaLX = 0.46 + (-2.38 - 0.46) * t;
    uaLY = -0.08 + (0.18 - (-0.08)) * t;
    uaLZ = -0.28 + (-0.08 - (-0.28)) * t;
    laLX = -0.54 + (-0.14 - (-0.54)) * t;
    hdLX = 0.04 + 0.26 * t;
  } else {
    /* Remate y bajada relajada del brazo ya vacío */
    const t = es_((u - 0.64) / 0.36);
    spX = 0.18 * (1 - t);
    chY = 0.24 * (1 - t);
    hdX = -0.14 * (1 - t);
    uaLX = -2.38 * (1 - t) + 0.02 * t;
    uaLY = 0.18 * (1 - t);
    uaLZ = -0.08 * (1 - t) + (-0.10) * t;
    laLX = -0.14 * (1 - t) + (-0.24) * t;
    hdLX = 0.30 * (1 - t);
  }

  b.hips.position.y += ((0.875 - Math.max(0, spX) * 0.12) - b.hips.position.y) * k;
  slerpEulerBone(b.hips, 0, -chY * 0.25, 0, k);
  slerpEulerBone(b.spine, spX * 0.6, chY * 0.45, 0, k);
  slerpEulerBone(b.chest, spX * 0.5, chY, 0, k);
  slerpEulerBone(b.neck, hdX * 0.5, -chY * 0.35, 0, k);
  slerpEulerBone(b.head, hdX, -chY * 0.25, 0, k);

  slerpEulerBone(b.thighL, -0.10, 0, -0.05, k);
  slerpEulerBone(b.shinL, 0.16, 0, 0, k);
  slerpEulerBone(b.footL, -0.06, 0, 0, k);
  slerpEulerBone(b.thighR, 0.12, 0, 0.05, k);
  slerpEulerBone(b.shinR, 0.14, 0, 0, k);
  slerpEulerBone(b.footR, -0.08, 0, 0, k);

  slerpEulerBone(b.upperArmL, uaLX, uaLY, uaLZ, k);
  slerpEulerBone(b.lowerArmL, laLX, 0, 0, k);
  slerpEulerBone(b.handL, hdLX, 0, 0, k);

  /* Brazo libre de contrapeso */
  slerpEulerBone(b.upperArmR, 0.18 * Math.sin(u * Math.PI), 0, 0.18, k);
  slerpEulerBone(b.lowerArmR, -0.35, 0, 0, k);
  slerpEulerBone(b.handR, 0, 0, 0, k);
}
