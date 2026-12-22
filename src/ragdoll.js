/* ===== src/ragdoll.js — Motor Ragdoll XPBD/Verlet articulado de 15 nodos con columna flexible, cápsulas óseas e impulsos localizados ===== */
import { GameState, PERSON_SCALE, cl, es_, rnd } from './state.js';
import { onSlab } from './world.js';
import { hit } from './physics.js';
import { resetHumanoidPose } from './humanoid.js';

/* Índices de los 15 nodos físicos articulados
   Nota de ejes del rig (mirando hacia +Z):
   - L (-X) corresponde al lado DERECHO anatómico del personaje
   - R (+X) corresponde al lado IZQUIERDO anatómico del personaje */
export const N_HIP_L      = 0;
export const N_HIP_R      = 1;
export const N_ABDOMEN    = 2;
export const N_CHEST      = 3;
export const N_HEAD       = 4;
export const N_SHOULDER_L = 5;
export const N_ELBOW_L    = 6;
export const N_HAND_L     = 7;
export const N_SHOULDER_R = 8;
export const N_ELBOW_R    = 9;
export const N_HAND_R     = 10;
export const N_KNEE_L     = 11;
export const N_FOOT_L     = 12;
export const N_KNEE_R     = 13;
export const N_FOOT_R     = 14;
export const NODE_COUNT   = 15;

/* Masas y radios anatómicos base (multiplicados por escala al activar) */
const NODE_MASS = [
  2.2, 2.2,       // 0..1 HIP_L, HIP_R
  3.0, 3.4, 2.0,  // 2..4 ABDOMEN, CHEST, HEAD
  1.3, 0.85, 0.55,// 5..7 SHOULDER_L, ELBOW_L, HAND_L
  1.3, 0.85, 0.55,// 8..10 SHOULDER_R, ELBOW_R, HAND_R
  1.25, 0.85,     // 11..12 KNEE_L, FOOT_L
  1.25, 0.85      // 13..14 KNEE_R, FOOT_R
];

const NODE_RAD = [
  0.13, 0.13,       // HIP_L, HIP_R
  0.15, 0.17, 0.155,// ABDOMEN, CHEST, HEAD
  0.10, 0.08, 0.07, // Brazo L (-X)
  0.10, 0.08, 0.07, // Brazo R (+X)
  0.095, 0.08,      // Pierna L (-X)
  0.095, 0.08       // Pierna R (+X)
];

/* Mapeo de cada nodo a su hueso origen + offset local al muestrear la pose actual */
const NODE_BONE_MAP = [
  'thighL', 'thighR',
  'spine', 'chest', 'head',
  'upperArmL', 'lowerArmL', 'handL',
  'upperArmR', 'lowerArmR', 'handR',
  'shinL', 'footL',
  'shinR', 'footR'
];

const NODE_LOCAL_Y = [
  0, 0,
  0, 0, 0.02,
  0, 0, -0.05,
  0, 0, -0.05,
  0, 0,
  0, 0
];

/* Posiciones en bind-pose (sin escala) para distancias exactas de reposo */
const BIND_WORLD = [
  [-0.14, 0.84, 0], // 0 HIP_L
  [0.14,  0.84, 0], // 1 HIP_R
  [0,     1.10, 0], // 2 ABDOMEN
  [0,     1.38, 0], // 3 CHEST
  [0,     1.74, 0], // 4 HEAD
  [-0.31, 1.50, 0], // 5 SHOULDER_L
  [-0.31, 1.20, 0], // 6 ELBOW_L
  [-0.31, 0.88, 0], // 7 HAND_L
  [0.31,  1.50, 0], // 8 SHOULDER_R
  [0.31,  1.20, 0], // 9 ELBOW_R
  [0.31,  0.88, 0], // 10 HAND_R
  [-0.14, 0.44, 0], // 11 KNEE_L
  [-0.14, 0.06, 0], // 12 FOOT_L
  [0.14,  0.44, 0], // 13 KNEE_R
  [0.14,  0.06, 0]  // 14 FOOT_R
];

function bindDist(a, b) {
  const A = BIND_WORLD[a], B = BIND_WORLD[b];
  return Math.hypot(A[0] - B[0], A[1] - B[1], A[2] - B[2]);
}

/* Restricciones estructurales exactas [nodoA, nodoB, distBase, rigidez] */
const EXACT_CONSTRAINTS = [
  /* Triángulo pélvico */
  [N_HIP_L, N_HIP_R, bindDist(N_HIP_L, N_HIP_R), 1.0],
  [N_HIP_L, N_ABDOMEN, bindDist(N_HIP_L, N_ABDOMEN), 0.96],
  [N_HIP_R, N_ABDOMEN, bindDist(N_HIP_R, N_ABDOMEN), 0.96],
  /* Columna lumbar-torácica y cuello */
  [N_ABDOMEN, N_CHEST, bindDist(N_ABDOMEN, N_CHEST), 0.98],
  [N_CHEST, N_HEAD, bindDist(N_CHEST, N_HEAD), 0.98],
  /* Triángulo escapular / caja torácica */
  [N_CHEST, N_SHOULDER_L, bindDist(N_CHEST, N_SHOULDER_L), 0.98],
  [N_CHEST, N_SHOULDER_R, bindDist(N_CHEST, N_SHOULDER_R), 0.98],
  [N_SHOULDER_L, N_SHOULDER_R, bindDist(N_SHOULDER_L, N_SHOULDER_R), 0.98],
  /* Brazos */
  [N_SHOULDER_L, N_ELBOW_L, bindDist(N_SHOULDER_L, N_ELBOW_L), 1.0],
  [N_ELBOW_L, N_HAND_L, bindDist(N_ELBOW_L, N_HAND_L), 1.0],
  [N_SHOULDER_R, N_ELBOW_R, bindDist(N_SHOULDER_R, N_ELBOW_R), 1.0],
  [N_ELBOW_R, N_HAND_R, bindDist(N_ELBOW_R, N_HAND_R), 1.0],
  /* Piernas */
  [N_HIP_L, N_KNEE_L, bindDist(N_HIP_L, N_KNEE_L), 1.0],
  [N_KNEE_L, N_FOOT_L, bindDist(N_KNEE_L, N_FOOT_L), 1.0],
  [N_HIP_R, N_KNEE_R, bindDist(N_HIP_R, N_KNEE_R), 1.0],
  [N_KNEE_R, N_FOOT_R, bindDist(N_KNEE_R, N_FOOT_R), 1.0]
];

/* Restricciones elásticas de rango [nodoA, nodoB, minDistBase, maxDistBase, rigidez]
   Permiten doblar el abdomen (gut-shot), arquear en uppercut y rotar hombros respecto a cadera sin colapsar */
const RANGE_CONSTRAINTS = [
  [N_HIP_L, N_SHOULDER_L, bindDist(N_HIP_L, N_SHOULDER_L) * 0.72, bindDist(N_HIP_L, N_SHOULDER_L) * 1.16, 0.34],
  [N_HIP_R, N_SHOULDER_R, bindDist(N_HIP_R, N_SHOULDER_R) * 0.72, bindDist(N_HIP_R, N_SHOULDER_R) * 1.16, 0.34],
  [N_HIP_L, N_SHOULDER_R, bindDist(N_HIP_L, N_SHOULDER_R) * 0.78, bindDist(N_HIP_L, N_SHOULDER_R) * 1.20, 0.28],
  [N_HIP_R, N_SHOULDER_L, bindDist(N_HIP_R, N_SHOULDER_L) * 0.78, bindDist(N_HIP_R, N_SHOULDER_L) * 1.20, 0.28],
  [N_HIP_L, N_CHEST, bindDist(N_HIP_L, N_CHEST) * 0.76, bindDist(N_HIP_L, N_CHEST) * 1.12, 0.32],
  [N_HIP_R, N_CHEST, bindDist(N_HIP_R, N_CHEST) * 0.76, bindDist(N_HIP_R, N_CHEST) * 1.12, 0.32]
];

/* Restricciones de distancia mínima (anti-colapso / anti-plegado irreal) */
const MIN_CONSTRAINTS = [
  [N_ABDOMEN, N_HEAD, bindDist(N_ABDOMEN, N_HEAD) * 0.72],
  [N_HEAD, N_SHOULDER_L, bindDist(N_HEAD, N_SHOULDER_L) * 0.68],
  [N_HEAD, N_SHOULDER_R, bindDist(N_HEAD, N_SHOULDER_R) * 0.68],
  [N_KNEE_L, N_KNEE_R, 0.19],
  [N_FOOT_L, N_FOOT_R, 0.17],
  [N_CHEST, N_KNEE_L, bindDist(N_CHEST, N_KNEE_L) * 0.50],
  [N_CHEST, N_KNEE_R, bindDist(N_CHEST, N_KNEE_R) * 0.50],
  [N_SHOULDER_L, N_HAND_L, bindDist(N_SHOULDER_L, N_HAND_L) * 0.32],
  [N_SHOULDER_R, N_HAND_R, bindDist(N_SHOULDER_R, N_HAND_R) * 0.32]
];

/* Grafo de adyacencia para propagación física decreciente desde el hueso impactado */
const NODE_ADJ = (() => {
  const adj = Array.from({ length: NODE_COUNT }, () => []);
  const link = (a, b) => {
    if (adj[a].indexOf(b) < 0) adj[a].push(b);
    if (adj[b].indexOf(a) < 0) adj[b].push(a);
  };
  link(N_HIP_L, N_HIP_R);
  link(N_HIP_L, N_ABDOMEN);
  link(N_HIP_R, N_ABDOMEN);
  link(N_ABDOMEN, N_CHEST);
  link(N_CHEST, N_HEAD);
  link(N_CHEST, N_SHOULDER_L);
  link(N_CHEST, N_SHOULDER_R);
  link(N_SHOULDER_L, N_ELBOW_L);
  link(N_ELBOW_L, N_HAND_L);
  link(N_SHOULDER_R, N_ELBOW_R);
  link(N_ELBOW_R, N_HAND_R);
  link(N_HIP_L, N_KNEE_L);
  link(N_KNEE_L, N_FOOT_L);
  link(N_HIP_R, N_KNEE_R);
  link(N_KNEE_R, N_FOOT_R);
  return adj;
})();

/* Tabla precalculada de saltos topológicos entre cada par de nodos (15x15) */
const HOP_DIST = (() => {
  const table = new Uint8Array(NODE_COUNT * NODE_COUNT);
  table.fill(99);
  for (let src = 0; src < NODE_COUNT; src++) {
    table[src * NODE_COUNT + src] = 0;
    const queue = [src];
    let head = 0;
    while (head < queue.length) {
      const u = queue[head++];
      const d = table[src * NODE_COUNT + u];
      const nbrs = NODE_ADJ[u];
      for (let i = 0; i < nbrs.length; i++) {
        const v = nbrs[i];
        if (table[src * NODE_COUNT + v] > d + 1) {
          table[src * NODE_COUNT + v] = d + 1;
          queue.push(v);
        }
      }
    }
  }
  return table;
})();

/* Vectores y cuaterniones scratch pre-alocados (cero alocaciones por frame) */
const _vA = new THREE.Vector3();
const _vB = new THREE.Vector3();
const _vC = new THREE.Vector3();
const _vD = new THREE.Vector3();
const _pelvisUp = new THREE.Vector3();
const _pelvisRight = new THREE.Vector3();
const _pelvisFwd = new THREE.Vector3();
const _pelvisOrthoR = new THREE.Vector3();
const _chestUp = new THREE.Vector3();
const _chestRight = new THREE.Vector3();
const _chestFwd = new THREE.Vector3();
const _chestOrthoR = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _mat4 = new THREE.Matrix4();
const _qHips = new THREE.Quaternion();
const _qChestWorld = new THREE.Quaternion();
const _qSpineWorld = new THREE.Quaternion();
const _qParent = new THREE.Quaternion();
const _qParentInv = new THREE.Quaternion();
const _qWorld = new THREE.Quaternion();
const _qDelta = new THREE.Quaternion();
const _qTarget = new THREE.Quaternion();
const _qTmp = new THREE.Quaternion();
const _axisY = new THREE.Vector3(0, 1, 0);
const _axisNegY = new THREE.Vector3(0, -1, 0);
const _probe = { x: 0, z: 0 };
const _nodeWeights = new Float32Array(NODE_COUNT);
const _nodeFloorY = new Float32Array(NODE_COUNT);

/* Scratch para detección de cápsulas óseas 3D */
const _capA = new THREE.Vector3();
const _capB = new THREE.Vector3();
const _segU = new THREE.Vector3();
const _segV = new THREE.Vector3();
const _segW = new THREE.Vector3();
const _ptP = new THREE.Vector3();
const _ptQ = new THREE.Vector3();
const _segHit = { distSq: 0, s: 0, t: 0 };

const RECOVER_DURATION = 0.48;
const activeRagdolls = [];

function createNodeArrays() {
  const pos = new Float32Array(NODE_COUNT * 3);
  const prev = new Float32Array(NODE_COUNT * 3);
  const rad = new Float32Array(NODE_COUNT);
  return { pos, prev, rad };
}

function getPelvisCenterFromPos(pos, out) {
  const il = N_HIP_L * 3, ir = N_HIP_R * 3;
  out.set(
    (pos[il] + pos[ir]) * 0.5,
    (pos[il + 1] + pos[ir + 1]) * 0.5,
    (pos[il + 2] + pos[ir + 2]) * 0.5
  );
  return out;
}

function solveDistanceExact(pos, a, b, targetD, invMa, invMb, stiffness) {
  const ia = a * 3, ib = b * 3;
  const dx = pos[ib] - pos[ia];
  const dy = pos[ib + 1] - pos[ia + 1];
  const dz = pos[ib + 2] - pos[ia + 2];
  const d = Math.hypot(dx, dy, dz);
  if (d < 1e-6) return;
  const wSum = invMa + invMb;
  if (wSum <= 0) return;
  const diff = ((d - targetD) / d) * stiffness / wSum;
  const pa = diff * invMa;
  const pb = diff * invMb;
  pos[ia]     += dx * pa;
  pos[ia + 1] += dy * pa;
  pos[ia + 2] += dz * pa;
  pos[ib]     -= dx * pb;
  pos[ib + 1] -= dy * pb;
  pos[ib + 2] -= dz * pb;
}

function solveDistanceRange(pos, a, b, minD, maxD, invMa, invMb, stiffness) {
  const ia = a * 3, ib = b * 3;
  const dx = pos[ib] - pos[ia];
  const dy = pos[ib + 1] - pos[ia + 1];
  const dz = pos[ib + 2] - pos[ia + 2];
  const d = Math.hypot(dx, dy, dz);
  if (d < 1e-6 || (d >= minD && d <= maxD)) return;
  const targetD = d < minD ? minD : maxD;
  const wSum = invMa + invMb;
  if (wSum <= 0) return;
  const diff = ((d - targetD) / d) * stiffness / wSum;
  const pa = diff * invMa;
  const pb = diff * invMb;
  pos[ia]     += dx * pa;
  pos[ia + 1] += dy * pa;
  pos[ia + 2] += dz * pa;
  pos[ib]     -= dx * pb;
  pos[ib + 1] -= dy * pb;
  pos[ib + 2] -= dz * pb;
}

function solveDistanceMin(pos, a, b, minD, invMa, invMb) {
  const ia = a * 3, ib = b * 3;
  const dx = pos[ib] - pos[ia];
  const dy = pos[ib + 1] - pos[ia + 1];
  const dz = pos[ib + 2] - pos[ia + 2];
  const d = Math.hypot(dx, dy, dz);
  if (d >= minD || d < 1e-6) return;
  const wSum = invMa + invMb;
  if (wSum <= 0) return;
  const diff = ((d - minD) / d) * 0.72 / wSum;
  const pa = diff * invMa;
  const pb = diff * invMb;
  pos[ia]     += dx * pa;
  pos[ia + 1] += dy * pa;
  pos[ia + 2] += dz * pa;
  pos[ib]     -= dx * pb;
  pos[ib + 1] -= dy * pb;
  pos[ib + 2] -= dz * pb;
}

function computePelvisAndChestBasis(pos) {
  const il = N_HIP_L * 3, ir = N_HIP_R * 3;
  const ia = N_ABDOMEN * 3, ic = N_CHEST * 3;
  const isl = N_SHOULDER_L * 3, isr = N_SHOULDER_R * 3;

  const midX = (pos[il] + pos[ir]) * 0.5;
  const midY = (pos[il + 1] + pos[ir + 1]) * 0.5;
  const midZ = (pos[il + 2] + pos[ir + 2]) * 0.5;

  _pelvisUp.set(pos[ia] - midX, pos[ia + 1] - midY, pos[ia + 2] - midZ);
  if (_pelvisUp.lengthSq() < 1e-6) _pelvisUp.set(0, 1, 0);
  else _pelvisUp.normalize();

  _pelvisRight.set(pos[ir] - pos[il], pos[ir + 1] - pos[il + 1], pos[ir + 2] - pos[il + 2]);
  if (_pelvisRight.lengthSq() < 1e-6) _pelvisRight.set(1, 0, 0);
  else _pelvisRight.normalize();

  /* Bind pose: right = +X, up = +Y => X × Y = +Z (frente) */
  _pelvisFwd.crossVectors(_pelvisRight, _pelvisUp);
  if (_pelvisFwd.lengthSq() < 1e-6) _pelvisFwd.set(0, 0, 1);
  else _pelvisFwd.normalize();

  _pelvisOrthoR.crossVectors(_pelvisUp, _pelvisFwd);
  if (_pelvisOrthoR.lengthSq() < 1e-6) _pelvisOrthoR.set(1, 0, 0);
  else _pelvisOrthoR.normalize();

  /* Base torácica independiente (permite torsión y flexión real respecto a pelvis) */
  _chestUp.set(pos[ic] - pos[ia], pos[ic + 1] - pos[ia + 1], pos[ic + 2] - pos[ia + 2]);
  if (_chestUp.lengthSq() < 1e-6) _chestUp.copy(_pelvisUp);
  else _chestUp.normalize();

  _chestRight.set(pos[isr] - pos[isl], pos[isr + 1] - pos[isl + 1], pos[isr + 2] - pos[isl + 2]);
  if (_chestRight.lengthSq() < 1e-6) _chestRight.copy(_pelvisOrthoR);
  else _chestRight.normalize();

  _chestFwd.crossVectors(_chestRight, _chestUp);
  if (_chestFwd.lengthSq() < 1e-6) _chestFwd.copy(_pelvisFwd);
  else _chestFwd.normalize();

  _chestOrthoR.crossVectors(_chestUp, _chestFwd);
  if (_chestOrthoR.lengthSq() < 1e-6) _chestOrthoR.copy(_pelvisOrthoR);
  else _chestOrthoR.normalize();
}

const LEG_CHAINS = [
  [N_HIP_L, N_KNEE_L, N_FOOT_L],
  [N_HIP_R, N_KNEE_R, N_FOOT_R]
];

const ARM_CHAINS = [
  [N_SHOULDER_L, N_ELBOW_L, N_HAND_L],
  [N_SHOULDER_R, N_ELBOW_R, N_HAND_R]
];

function solveJointAngles(pos, scale) {
  computePelvisAndChestBasis(pos);

  /* 1. Rodillas: evitar hiperextensión hacia adelante (+pelvisFwd) */
  for (let i = 0; i < 2; i++) {
    const hIdx = LEG_CHAINS[i][0] * 3;
    const kIdx = LEG_CHAINS[i][1] * 3;
    const fIdx = LEG_CHAINS[i][2] * 3;
    const kx = pos[kIdx] - pos[hIdx];
    const ky = pos[kIdx + 1] - pos[hIdx + 1];
    const kz = pos[kIdx + 2] - pos[hIdx + 2];
    const fx = pos[fIdx] - pos[kIdx];
    const fy = pos[fIdx + 1] - pos[kIdx + 1];
    const fz = pos[fIdx + 2] - pos[kIdx + 2];

    const bendFwd = fx * _pelvisFwd.x + fy * _pelvisFwd.y + fz * _pelvisFwd.z;
    if (bendFwd > 0.07 * scale) {
      const push = (bendFwd - 0.07 * scale) * 0.45;
      pos[fIdx]     -= _pelvisFwd.x * push;
      pos[fIdx + 1] -= _pelvisFwd.y * push;
      pos[fIdx + 2] -= _pelvisFwd.z * push;
      pos[kIdx]     += _pelvisFwd.x * push * 0.5;
      pos[kIdx + 1] += _pelvisFwd.y * push * 0.5;
      pos[kIdx + 2] += _pelvisFwd.z * push * 0.5;
    }

    const kneeBack = kx * _pelvisFwd.x + ky * _pelvisFwd.y + kz * _pelvisFwd.z;
    if (kneeBack < -0.22 * scale) {
      const push = (-0.22 * scale - kneeBack) * 0.28;
      pos[kIdx]     += _pelvisFwd.x * push;
      pos[kIdx + 1] += _pelvisFwd.y * push;
      pos[kIdx + 2] += _pelvisFwd.z * push;
    }
  }

  /* 2. Codos: evitar que el antebrazo se hiperextienda hacia atrás de la espalda (-chestFwd) */
  for (let i = 0; i < 2; i++) {
    const eIdx = ARM_CHAINS[i][1] * 3;
    const hIdx = ARM_CHAINS[i][2] * 3;
    const fx = pos[hIdx] - pos[eIdx];
    const fy = pos[hIdx + 1] - pos[eIdx + 1];
    const fz = pos[hIdx + 2] - pos[eIdx + 2];
    const backDot = fx * _chestFwd.x + fy * _chestFwd.y + fz * _chestFwd.z;
    if (backDot < -0.11 * scale) {
      const push = (-0.11 * scale - backDot) * 0.36;
      pos[hIdx]     += _chestFwd.x * push;
      pos[hIdx + 1] += _chestFwd.y * push;
      pos[hIdx + 2] += _chestFwd.z * push;
      pos[eIdx]     -= _chestFwd.x * push * 0.4;
      pos[eIdx + 1] -= _chestFwd.y * push * 0.4;
      pos[eIdx + 2] -= _chestFwd.z * push * 0.4;
    }
  }

  /* 3. Columna: permitir doblarse adelante (gut-shot) y arquear en uppercut, evitando quiebre > 70° */
  const cIdx = N_CHEST * 3;
  const aIdx = N_ABDOMEN * 3;
  const spineDot = _pelvisUp.x * _chestUp.x + _pelvisUp.y * _chestUp.y + _pelvisUp.z * _chestUp.z;
  const cLen = bindDist(N_ABDOMEN, N_CHEST) * scale;
  if (spineDot < 0.34) {
    const corr = (0.34 - spineDot) * cLen * 0.38;
    pos[cIdx]     += _pelvisUp.x * corr;
    pos[cIdx + 1] += _pelvisUp.y * corr;
    pos[cIdx + 2] += _pelvisUp.z * corr;
  }
  const cx = pos[cIdx] - pos[aIdx];
  const cy = pos[cIdx + 1] - pos[aIdx + 1];
  const cz = pos[cIdx + 2] - pos[aIdx + 2];
  const archBack = cx * _pelvisFwd.x + cy * _pelvisFwd.y + cz * _pelvisFwd.z;
  if (archBack < -0.14 * scale) {
    const corr = (-0.14 * scale - archBack) * 0.38;
    pos[cIdx]     += _pelvisFwd.x * corr;
    pos[cIdx + 1] += _pelvisFwd.y * corr;
    pos[cIdx + 2] += _pelvisFwd.z * corr;
  }

  /* 4. Cuello y cabeza: cono cervical respecto al eje superior del pecho */
  const hIdx = N_HEAD * 3;
  const hx = pos[hIdx] - pos[cIdx];
  const hy = pos[hIdx + 1] - pos[cIdx + 1];
  const hz = pos[hIdx + 2] - pos[cIdx + 2];
  const hLen = Math.hypot(hx, hy, hz);
  if (hLen > 1e-5) {
    const dotUp = (hx * _chestUp.x + hy * _chestUp.y + hz * _chestUp.z) / hLen;
    if (dotUp < 0.28) {
      const corr = (0.28 - dotUp) * hLen * 0.45;
      pos[hIdx]     += _chestUp.x * corr;
      pos[hIdx + 1] += _chestUp.y * corr;
      pos[hIdx + 2] += _chestUp.z * corr;
    }
  }
}

function orientLimbBone(bone, qParentWorld, fromVec, toVec, restAxis) {
  _dir.subVectors(toVec, fromVec);
  if (_dir.lengthSq() < 1e-8) return;
  _dir.normalize();

  _vA.copy(restAxis).applyQuaternion(qParentWorld).normalize();
  _qDelta.setFromUnitVectors(_vA, _dir);
  _qWorld.multiplyQuaternions(_qDelta, qParentWorld);

  _qParentInv.copy(qParentWorld).invert();
  bone.quaternion.multiplyQuaternions(_qParentInv, _qWorld);
}

function applyRagdollToSkeleton(rag) {
  const g = rag.g;
  const b = g.rig.bones;
  const pos = rag.pos;
  const scale = rag.scale;

  /* 1. Bases ortonormales independientes de pelvis y pecho */
  computePelvisAndChestBasis(pos);
  _mat4.makeBasis(_pelvisOrthoR, _pelvisUp, _pelvisFwd);
  _qHips.setFromRotationMatrix(_mat4);

  _mat4.makeBasis(_chestOrthoR, _chestUp, _chestFwd);
  _qChestWorld.setFromRotationMatrix(_mat4);

  /* Raíz g en la posición mundial real de hips (hipMid + 0.04*scale sobre eje pélvico) */
  getPelvisCenterFromPos(pos, _vA);
  g.position.set(
    _vA.x + _pelvisUp.x * 0.04 * scale,
    _vA.y + _pelvisUp.y * 0.04 * scale,
    _vA.z + _pelvisUp.z * 0.04 * scale
  );
  g.rotation.set(0, 0, 0);
  g.scale.setScalar(scale);

  b.hips.position.set(0, 0, 0);
  b.hips.quaternion.copy(_qHips);

  /* 2. Columna articulada: repartir flexión y torsión entre spine (52%) y chest (48%) */
  _qSpineWorld.copy(_qHips).slerp(_qChestWorld, 0.52);
  _qParentInv.copy(_qHips).invert();
  b.spine.quaternion.multiplyQuaternions(_qParentInv, _qSpineWorld);

  _qParentInv.copy(_qSpineWorld).invert();
  b.chest.quaternion.multiplyQuaternions(_qParentInv, _qChestWorld);
  b.chest.scale.set(1, 1, 1);

  /* 3. Cuello y cabeza respecto a _qChestWorld */
  _vA.set(pos[N_CHEST * 3], pos[N_CHEST * 3 + 1], pos[N_CHEST * 3 + 2]);
  _vB.set(pos[N_HEAD * 3], pos[N_HEAD * 3 + 1], pos[N_HEAD * 3 + 2]);
  _dir.subVectors(_vB, _vA);
  if (_dir.lengthSq() > 1e-8) {
    _dir.normalize();
    _vC.copy(_axisY).applyQuaternion(_qChestWorld).normalize();
    _qDelta.setFromUnitVectors(_vC, _dir);
    _qWorld.multiplyQuaternions(_qDelta, _qChestWorld);
    _qParentInv.copy(_qChestWorld).invert();
    _qTarget.multiplyQuaternions(_qParentInv, _qWorld);
    _qTmp.identity();
    b.neck.quaternion.copy(_qTmp).slerp(_qTarget, 0.42);
    b.head.quaternion.copy(_qTmp).slerp(_qTarget, 0.58);
  }

  /* 4. Brazo derecho anatómico (L, -X) respecto a _qChestWorld */
  _vA.set(pos[N_SHOULDER_L * 3], pos[N_SHOULDER_L * 3 + 1], pos[N_SHOULDER_L * 3 + 2]);
  _vB.set(pos[N_ELBOW_L * 3], pos[N_ELBOW_L * 3 + 1], pos[N_ELBOW_L * 3 + 2]);
  orientLimbBone(b.upperArmL, _qChestWorld, _vA, _vB, _axisNegY);
  _qParent.multiplyQuaternions(_qChestWorld, b.upperArmL.quaternion);
  _vA.set(pos[N_HAND_L * 3], pos[N_HAND_L * 3 + 1], pos[N_HAND_L * 3 + 2]);
  orientLimbBone(b.lowerArmL, _qParent, _vB, _vA, _axisNegY);
  b.handL.rotation.set(0.18, 0, 0);

  /* 5. Brazo izquierdo anatómico (R, +X) respecto a _qChestWorld */
  _vA.set(pos[N_SHOULDER_R * 3], pos[N_SHOULDER_R * 3 + 1], pos[N_SHOULDER_R * 3 + 2]);
  _vB.set(pos[N_ELBOW_R * 3], pos[N_ELBOW_R * 3 + 1], pos[N_ELBOW_R * 3 + 2]);
  orientLimbBone(b.upperArmR, _qChestWorld, _vA, _vB, _axisNegY);
  _qParent.multiplyQuaternions(_qChestWorld, b.upperArmR.quaternion);
  _vA.set(pos[N_HAND_R * 3], pos[N_HAND_R * 3 + 1], pos[N_HAND_R * 3 + 2]);
  orientLimbBone(b.lowerArmR, _qParent, _vB, _vA, _axisNegY);
  b.handR.rotation.set(0.18, 0, 0);

  /* 6. Pierna derecha anatómica (L, -X) desde N_HIP_L */
  _vA.set(pos[N_HIP_L * 3], pos[N_HIP_L * 3 + 1], pos[N_HIP_L * 3 + 2]);
  _vB.set(pos[N_KNEE_L * 3], pos[N_KNEE_L * 3 + 1], pos[N_KNEE_L * 3 + 2]);
  orientLimbBone(b.thighL, _qHips, _vA, _vB, _axisNegY);
  _qParent.multiplyQuaternions(_qHips, b.thighL.quaternion);
  _vA.set(pos[N_FOOT_L * 3], pos[N_FOOT_L * 3 + 1], pos[N_FOOT_L * 3 + 2]);
  orientLimbBone(b.shinL, _qParent, _vB, _vA, _axisNegY);
  b.footL.rotation.set(0.32, 0, 0);

  /* 7. Pierna izquierda anatómica (R, +X) desde N_HIP_R */
  _vA.set(pos[N_HIP_R * 3], pos[N_HIP_R * 3 + 1], pos[N_HIP_R * 3 + 2]);
  _vB.set(pos[N_KNEE_R * 3], pos[N_KNEE_R * 3 + 1], pos[N_KNEE_R * 3 + 2]);
  orientLimbBone(b.thighR, _qHips, _vA, _vB, _axisNegY);
  _qParent.multiplyQuaternions(_qHips, b.thighR.quaternion);
  _vA.set(pos[N_FOOT_R * 3], pos[N_FOOT_R * 3 + 1], pos[N_FOOT_R * 3 + 2]);
  orientLimbBone(b.shinR, _qParent, _vB, _vA, _axisNegY);
  b.footR.rotation.set(0.32, 0, 0);
}

function beginRecovery(rag) {
  const g = rag.g;
  const boneList = g.rig.boneList;
  rag.recovering = true;
  rag.recoverT = 0;

  rag.startRootPos = [g.position.x, g.position.y, g.position.z];
  rag.startHipsPos = [g.rig.bones.hips.position.x, g.rig.bones.hips.position.y, g.rig.bones.hips.position.z];
  rag.startQuats = [];
  for (let i = 0; i < boneList.length; i++) {
    rag.startQuats.push(boneList[i].quaternion.clone());
  }

  computePelvisAndChestBasis(rag.pos);
  getPelvisCenterFromPos(rag.pos, _vA);
  const px = _vA.x;
  const pz = _vA.z;
  const floorY = onSlab(px, pz);
  rag.endRootPos = [px, floorY, pz];
  rag.endYaw = Math.atan2(_chestFwd.x + _pelvisFwd.x, _chestFwd.z + _pelvisFwd.z);
  rag.endHipsQuat = new THREE.Quaternion().setFromAxisAngle(_axisY, rag.endYaw);
}

function stepRecovery(rag, dt) {
  const g = rag.g;
  const boneList = g.rig.boneList;
  rag.recoverT = Math.min(1, rag.recoverT + dt / RECOVER_DURATION);
  const u = es_(rag.recoverT);

  g.position.set(
    rag.startRootPos[0] + (rag.endRootPos[0] - rag.startRootPos[0]) * u,
    rag.startRootPos[1] + (rag.endRootPos[1] - rag.startRootPos[1]) * u,
    rag.startRootPos[2] + (rag.endRootPos[2] - rag.startRootPos[2]) * u
  );

  const hp = g.rig.bones.hips.position;
  hp.set(
    rag.startHipsPos[0] * (1 - u),
    rag.startHipsPos[1] + (0.88 - rag.startHipsPos[1]) * u,
    rag.startHipsPos[2] * (1 - u)
  );

  g.rig.bones.hips.quaternion.copy(rag.startQuats[0]).slerp(rag.endHipsQuat, u);
  for (let i = 1; i < boneList.length; i++) {
    boneList[i].quaternion.copy(rag.startQuats[i]).slerp(_qTmp.identity(), u);
  }

  if (rag.recoverT >= 1) {
    const onRecover = rag.onRecover;
    const endYaw = rag.endYaw;
    const ex = rag.endRootPos[0], ey = rag.endRootPos[1], ez = rag.endRootPos[2];
    removeRagdoll(rag);
    resetHumanoidPose(g);
    g.position.set(ex, ey, ez);
    g.rotation.set(0, endYaw, 0);
    if (onRecover) onRecover(g, ex, ez, endYaw);
  }
}

function removeRagdoll(rag) {
  if (!rag) return;
  if (rag.g && rag.g.rig) rag.g.rig.ragdoll = null;
  const idx = activeRagdolls.indexOf(rag);
  if (idx >= 0) activeRagdolls.splice(idx, 1);
}

/* Traduce un hitZone textual legado a un par (nodeA, nodeB, segT) si no se pasan nodos explícitos */
function resolveImpactSegment(hitZone, o) {
  if (o && o.nodeA != null) {
    return {
      nodeA: o.nodeA,
      nodeB: o.nodeB != null ? o.nodeB : o.nodeA,
      segT: o.segT != null ? cl(o.segT, 0, 1) : 0,
      broad: !!o.fromCar
    };
  }
  switch (hitZone) {
    case 'head':
      return { nodeA: N_HEAD, nodeB: N_CHEST, segT: 0.15, broad: false };
    case 'abdomen':
    case 'gut':
      return { nodeA: N_ABDOMEN, nodeB: N_ABDOMEN, segT: 0, broad: false };
    case 'armL':
    case 'shoulderL':
      return { nodeA: N_SHOULDER_L, nodeB: N_ELBOW_L, segT: 0.35, broad: false };
    case 'armR':
    case 'shoulderR':
      return { nodeA: N_SHOULDER_R, nodeB: N_ELBOW_R, segT: 0.35, broad: false };
    case 'legL':
      return { nodeA: N_HIP_L, nodeB: N_KNEE_L, segT: 0.65, broad: false };
    case 'legR':
      return { nodeA: N_HIP_R, nodeB: N_KNEE_R, segT: 0.65, broad: false };
    case 'pelvis':
    case 'legs':
      return { nodeA: N_HIP_L, nodeB: N_HIP_R, segT: 0.5, broad: true };
    default:
      return { nodeA: N_CHEST, nodeB: N_ABDOMEN, segT: 0.2, broad: false };
  }
}

/* Calcula pesos de impacto por nodo según distancia topológica al hueso golpeado:
   - Atropello (broad): empuja fuerte pelvis/piernas y arrastra torso para vuelo vehicular limpio.
   - Impacto localizado (puño, uppercut, bate, bala): concentra la fuerza en el hueso impactado y
     propaga un decaimiento físico hacia vecinos cercanos, dejando extremidades lejanas con inercia
     propia (generando plegado en abdomen, torsión en brazo/hombro, latigazo en cabeza o barrido de pierna). */
function computeImpactWeights(nodeA, nodeB, segT, hitZone, broad, isUppercut) {
  if (broad) {
    for (let i = 0; i < NODE_COUNT; i++) {
      if (i === N_HIP_L || i === N_HIP_R || i === N_KNEE_L || i === N_KNEE_R) _nodeWeights[i] = 1.22;
      else if (i === N_FOOT_L || i === N_FOOT_R) _nodeWeights[i] = 1.12;
      else if (i === N_ABDOMEN) _nodeWeights[i] = 0.92;
      else if (i === N_CHEST) _nodeWeights[i] = 0.76;
      else _nodeWeights[i] = 0.58;
    }
    return;
  }

  /* Tabla de decaimiento por saltos desde el segmento impactado */
  const falloff = isUppercut
    ? [1.00, 0.64, 0.36, 0.16, 0.05, 0.00]
    : [1.00, 0.50, 0.22, 0.06, 0.00, 0.00];

  const wA = 1 - segT;
  const wB = segT;

  for (let i = 0; i < NODE_COUNT; i++) {
    const dA = Math.min(5, HOP_DIST[nodeA * NODE_COUNT + i]);
    const dB = Math.min(5, HOP_DIST[nodeB * NODE_COUNT + i]);
    let w = falloff[dA] * wA + falloff[dB] * wB;

    /* Refinamiento biomecánico por zona para acentuar la silueta física del golpe */
    if (hitZone === 'abdomen') {
      /* Golpe al estómago: la cabeza y pies se quedan atrás -> el cuerpo se dobla en V */
      if (i === N_HEAD) w *= 0.08;
      else if (i === N_HAND_L || i === N_HAND_R) w = 0;
      else if (i === N_FOOT_L || i === N_FOOT_R) w = 0;
    } else if (hitZone === 'head') {
      /* Golpe al mentón/cabeza: latigazo cervical fuerte mientras pies quedan plantados */
      if (i === N_HEAD) w = Math.max(w, 1.32);
      else if (i === N_FOOT_L || i === N_FOOT_R || i === N_KNEE_L || i === N_KNEE_R) w *= 0.12;
    } else if (hitZone === 'armL' || hitZone === 'armR') {
      /* Golpe en un brazo u hombro: amplificar par de giro (hombro opuesto casi sin empuje) */
      const oppShoulder = hitZone === 'armL' ? N_SHOULDER_R : N_SHOULDER_L;
      const sameShoulder = hitZone === 'armL' ? N_SHOULDER_L : N_SHOULDER_R;
      if (i === sameShoulder) w = Math.max(w, 0.78);
      if (i === oppShoulder) w *= 0.12;
      if (i === N_FOOT_L || i === N_FOOT_R) w = 0;
    } else if (hitZone === 'legL' || hitZone === 'legR') {
      /* Golpe bajo en pierna/muslo: barre esa pierna mientras el torso superior cae encima */
      if (i === N_HEAD || i === N_CHEST) w *= 0.08;
    }

    /* Compensación suave por masa inversa en extremidades livianas (sin explotar manos) */
    const massScale = cl(2.1 / NODE_MASS[i], 0.78, 1.48);
    _nodeWeights[i] = w * massScale;
  }
}

function applyLocalizedImpulse(rag, vx, vy, vz, hitZone, o, additive) {
  const pos = rag.pos;
  const prev = rag.prev;
  const dtRef = rag.lastDt || 0.016;
  const isUppercut = !!(o && o.isUppercut);
  const isUniform = !!(o && o.uniform);
  const seg = resolveImpactSegment(hitZone, o);
  computeImpactWeights(seg.nodeA, seg.nodeB, seg.segT, hitZone, seg.broad, isUppercut);

  /* Al recibir un golpe localizado fuerte, activar substeps extra brevemente para máxima fidelidad */
  rag.impactBoostT = Math.max(rag.impactBoostT || 0, isUniform ? 0.30 : 0.18);

  const baseVx = (!additive && o && o.baseVx) ? o.baseVx : 0;
  const baseVy = (!additive && o && o.baseVy) ? o.baseVy : 0;
  const baseVz = (!additive && o && o.baseVz) ? o.baseVz : 0;

  const angVx = (o && o.angVx) || 0;
  const angVy = (o && o.angVy) || 0;
  const angVz = (o && o.angVz) || 0;
  const hasAng = (angVx !== 0 || angVy !== 0 || angVz !== 0);
  let comX = 0, comY = 0, comZ = 0;
  if (hasAng) {
    const iAb = N_ABDOMEN * 3, iCh = N_CHEST * 3;
    comX = (pos[iAb] + pos[iCh]) * 0.5;
    comY = (pos[iAb + 1] + pos[iCh + 1]) * 0.5;
    comZ = (pos[iAb + 2] + pos[iCh + 2]) * 0.5;
  }

  for (let i = 0; i < NODE_COUNT; i++) {
    const o3 = i * 3;
    const w = _nodeWeights[i];
    const curVx = additive ? (pos[o3] - prev[o3]) / dtRef : baseVx;
    const curVy = additive ? (pos[o3 + 1] - prev[o3 + 1]) / dtRef : baseVy;
    const curVz = additive ? (pos[o3 + 2] - prev[o3 + 2]) / dtRef : baseVz;

    let nvx, nvy, nvz;
    if (isUniform) {
      /* Lanzamiento de cuerpo completo (ej. arrojar conductor hacia atrás al robar un auto):
         toda la masa recibe la velocidad de vuelo + leve latigazo localizado para evitar anclaje de pies */
      const k = 1.0 + w * 0.14;
      const yBias = (i === N_HEAD || i === N_CHEST) ? 1.08 : (i === N_FOOT_L || i === N_FOOT_R ? 0.88 : 1.0);
      nvx = curVx + vx * k;
      nvy = curVy + vy * yBias;
      nvz = curVz + vz * k;
    } else {
      /* En uppercuts, toda la masa despega del suelo (0.55 base) pero la zona golpeada recibe un empuje
         vertical extra (+0.78*w) para liderar el vuelo; en golpes normales, wy sigue el peso localizado w */
      const wy = isUppercut
        ? (0.55 + w * 0.78)
        : (seg.broad ? (i === N_HIP_L || i === N_HIP_R ? 1.08 : 0.92) : w);
      nvx = curVx + vx * w;
      nvy = (isUppercut && additive ? Math.max(curVy * 0.35, 0) : curVy) + vy * wy;
      nvz = curVz + vz * w;
    }

    if (hasAng) {
      const rx = pos[o3] - comX;
      const ry = pos[o3 + 1] - comY;
      const rz = pos[o3 + 2] - comZ;
      nvx += angVy * rz - angVz * ry;
      nvy += angVz * rx - angVx * rz;
      nvz += angVx * ry - angVy * rx;
    }

    prev[o3]     = pos[o3]     - nvx * dtRef;
    prev[o3 + 1] = pos[o3 + 1] - nvy * dtRef;
    prev[o3 + 2] = pos[o3 + 2] - nvz * dtRef;
  }
}

/* Distancia mínima al cuadrado entre dos segmentos 3D: P(s)=p0+s*(p1-p0) y Q(t)=q0+t*(q1-q0) */
function closestDistSqSegments(p0, p1, q0, q1, out) {
  _segU.subVectors(p1, p0);
  _segV.subVectors(q1, q0);
  _segW.subVectors(p0, q0);
  const a = _segU.dot(_segU);
  const b = _segU.dot(_segV);
  const c = _segV.dot(_segV);
  const d = _segU.dot(_segW);
  const e = _segV.dot(_segW);
  const D = a * c - b * b;
  let sc, sN, sD = D;
  let tc, tN, tD = D;

  if (D < 1e-8) {
    sN = 0.0;
    sD = 1.0;
    tN = e;
    tD = c;
  } else {
    sN = (b * e - c * d);
    tN = (a * e - b * d);
    if (sN < 0.0) {
      sN = 0.0;
      tN = e;
      tD = c;
    } else if (sN > sD) {
      sN = sD;
      tN = e + b;
      tD = c;
    }
  }

  if (tN < 0.0) {
    tN = 0.0;
    if (-d < 0.0) sN = 0.0;
    else if (-d > a) sN = sD;
    else { sN = -d; sD = a; }
  } else if (tN > tD) {
    tN = tD;
    if ((-d + b) < 0.0) sN = 0.0;
    else if ((-d + b) > a) sN = sD;
    else { sN = (-d + b); sD = a; }
  }

  sc = Math.abs(sN) < 1e-8 ? 0.0 : sN / sD;
  tc = Math.abs(tN) < 1e-8 ? 0.0 : tN / tD;

  _ptP.copy(p0).addScaledVector(_segU, sc);
  _ptQ.copy(q0).addScaledVector(_segV, tc);
  out.s = sc;
  out.t = tc;
  out.distSq = _ptP.distanceToSquared(_ptQ);
}

function getBoneWorldOffset(bone, ly, lz, out) {
  out.set(0, ly, lz).applyMatrix4(bone.matrixWorld);
  return out;
}

/* Evalúa colisión de una cápsula barrida (puño p0->p1 o bate handle->tip) contra las 11 cápsulas anatómicas
   del esqueleto vivo de `targetGroup`. Devuelve true si impacta y rellena `outHit` con la primera parte tocada. */
export function testCapsuleVsHumanoid(p0, p1, strikeRad, targetGroup, outHit) {
  if (!targetGroup || !targetGroup.rig || !targetGroup.rig.bones) return false;
  targetGroup.updateMatrixWorld(true);

  const b = targetGroup.rig.bones;
  const s = targetGroup.rig.baseScale || PERSON_SCALE;
  let bestScore = 1e9;
  let found = false;

  const checkPart = (ax, ay, az, bx, by, bz, partRad, zone, nodeA, nodeB, segT0, segT1) => {
    _capA.set(ax, ay, az);
    _capB.set(bx, by, bz);
    closestDistSqSegments(p0, p1, _capA, _capB, _segHit);
    const rSum = strikeRad + partRad;
    if (_segHit.distSq <= rSum * rSum) {
      /* Priorizar el primer contacto real a lo largo del recorrido s (con ligero desempate por penetración) */
      const penRatio = Math.sqrt(_segHit.distSq) / (rSum || 1);
      const score = _segHit.s + penRatio * 0.12;
      if (score < bestScore) {
        bestScore = score;
        found = true;
        outHit.hit = true;
        outHit.s = _segHit.s;
        outHit.zone = zone;
        outHit.nodeA = nodeA;
        outHit.nodeB = nodeB;
        outHit.segT = segT0 + (segT1 - segT0) * _segHit.t;
        outHit.pointX = (_ptP.x + _ptQ.x) * 0.5;
        outHit.pointY = (_ptP.y + _ptQ.y) * 0.5;
        outHit.pointZ = (_ptP.z + _ptQ.z) * 0.5;
      }
    }
  };

  /* 1. Cabeza y mandíbula */
  getBoneWorldOffset(b.neck, -0.02, 0.02, _vA);
  getBoneWorldOffset(b.head, 0.11, 0.01, _vB);
  checkPart(_vA.x, _vA.y, _vA.z, _vB.x, _vB.y, _vB.z, 0.185 * s, 'head', N_CHEST, N_HEAD, 0.65, 1.0);

  /* 2. Pecho / tórax (ancho entre pectorales para detectar si dio a izq, centro o der) */
  getBoneWorldOffset(b.chest, 0.04, 0.02, _vA);
  getBoneWorldOffset(b.neck, -0.02, 0.01, _vB);
  checkPart(_vA.x, _vA.y, _vA.z, _vB.x, _vB.y, _vB.z, 0.215 * s, 'chest', N_CHEST, N_CHEST, 0, 0);

  /* 3. Abdomen / estómago / costillas bajas */
  getBoneWorldOffset(b.hips, 0.10, 0.01, _vA);
  getBoneWorldOffset(b.spine, 0.14, 0.02, _vB);
  checkPart(_vA.x, _vA.y, _vA.z, _vB.x, _vB.y, _vB.z, 0.205 * s, 'abdomen', N_ABDOMEN, N_ABDOMEN, 0, 0);

  /* 4. Pelvis / cadera (de cadera derecha L a cadera izquierda R) */
  b.thighL.getWorldPosition(_vA);
  b.thighR.getWorldPosition(_vB);
  checkPart(_vA.x, _vA.y, _vA.z, _vB.x, _vB.y, _vB.z, 0.165 * s, 'pelvis', N_HIP_L, N_HIP_R, 0.0, 1.0);

  /* 5. Brazo derecho anatómico (L: upperArmL -> lowerArmL -> handL) */
  b.upperArmL.getWorldPosition(_vA);
  b.lowerArmL.getWorldPosition(_vB);
  checkPart(_vA.x, _vA.y, _vA.z, _vB.x, _vB.y, _vB.z, 0.098 * s, 'armL', N_SHOULDER_L, N_ELBOW_L, 0.0, 1.0);
  getBoneWorldOffset(b.handL, -0.09, 0.01, _vC);
  checkPart(_vB.x, _vB.y, _vB.z, _vC.x, _vC.y, _vC.z, 0.085 * s, 'armL', N_ELBOW_L, N_HAND_L, 0.0, 1.0);

  /* 6. Brazo izquierdo anatómico (R: upperArmR -> lowerArmR -> handR) */
  b.upperArmR.getWorldPosition(_vA);
  b.lowerArmR.getWorldPosition(_vB);
  checkPart(_vA.x, _vA.y, _vA.z, _vB.x, _vB.y, _vB.z, 0.098 * s, 'armR', N_SHOULDER_R, N_ELBOW_R, 0.0, 1.0);
  getBoneWorldOffset(b.handR, -0.09, 0.01, _vC);
  checkPart(_vB.x, _vB.y, _vB.z, _vC.x, _vC.y, _vC.z, 0.085 * s, 'armR', N_ELBOW_R, N_HAND_R, 0.0, 1.0);

  /* 7. Pierna derecha anatómica (L: thighL -> shinL -> footL) */
  b.thighL.getWorldPosition(_vA);
  b.shinL.getWorldPosition(_vB);
  checkPart(_vA.x, _vA.y, _vA.z, _vB.x, _vB.y, _vB.z, 0.115 * s, 'legL', N_HIP_L, N_KNEE_L, 0.0, 1.0);
  b.footL.getWorldPosition(_vC);
  checkPart(_vB.x, _vB.y, _vB.z, _vC.x, _vC.y, _vC.z, 0.095 * s, 'legL', N_KNEE_L, N_FOOT_L, 0.0, 1.0);

  /* 8. Pierna izquierda anatómica (R: thighR -> shinR -> footR) */
  b.thighR.getWorldPosition(_vA);
  b.shinR.getWorldPosition(_vB);
  checkPart(_vA.x, _vA.y, _vA.z, _vB.x, _vB.y, _vB.z, 0.115 * s, 'legR', N_HIP_R, N_KNEE_R, 0.0, 1.0);
  b.footR.getWorldPosition(_vC);
  checkPart(_vB.x, _vB.y, _vB.z, _vC.x, _vC.y, _vC.z, 0.095 * s, 'legR', N_KNEE_R, N_FOOT_R, 0.0, 1.0);

  return found;
}

export const RagdollSystem = {
  active: activeRagdolls,

  isActive(g) {
    return !!(g && g.rig && g.rig.ragdoll);
  },

  getPelvisPos(g, out = null) {
    const target = out || _vD;
    if (g && g.rig && g.rig.ragdoll) {
      const rag = g.rig.ragdoll;
      if (rag.recovering) {
        target.copy(g.position);
      } else {
        getPelvisCenterFromPos(rag.pos, target);
      }
    } else if (g) {
      target.copy(g.position);
    }
    return target;
  },

  trigger(g, opts = null) {
    if (!g || !g.rig) return null;
    const o = opts || {};
    const vx = o.vx || 0;
    const vy = o.vy != null ? o.vy : 2.2;
    const vz = o.vz || 0;
    const hitZone = o.hitZone || 'chest';
    const duration = o.duration != null ? o.duration : 2.8;
    const stayDown = !!o.stayDown;

    if (g.rig.ragdoll) {
      const rag = g.rig.ragdoll;
      if (rag.recovering) {
        /* Si se golpea mientras se estaba incorporando, re-muestrear huesos actuales para transición continua */
        g.updateMatrixWorld(true);
        const bones = g.rig.bones;
        for (let i = 0; i < NODE_COUNT; i++) {
          const bone = bones[NODE_BONE_MAP[i]];
          getBoneWorldOffset(bone, NODE_LOCAL_Y[i], 0, _vA);
          const idx = i * 3;
          rag.pos[idx]     = rag.prev[idx]     = _vA.x;
          rag.pos[idx + 1] = rag.prev[idx + 1] = _vA.y;
          rag.pos[idx + 2] = rag.prev[idx + 2] = _vA.z;
        }
        rag.recovering = false;
      }
      rag.stayDown = rag.stayDown || stayDown;
      rag.timer = Math.max(rag.timer, duration);
      rag.maxTimer = Math.max(rag.maxTimer, duration + 1.4);
      if (o.onRecover) rag.onRecover = o.onRecover;
      applyLocalizedImpulse(rag, vx, vy, vz, hitZone, o, true);
      return rag;
    }

    g.updateMatrixWorld(true);
    const scale = g.rig.baseScale || PERSON_SCALE;
    const { pos, prev, rad } = createNodeArrays();
    const bones = g.rig.bones;

    for (let i = 0; i < NODE_COUNT; i++) {
      const bone = bones[NODE_BONE_MAP[i]];
      getBoneWorldOffset(bone, NODE_LOCAL_Y[i], 0, _vA);
      const idx = i * 3;
      pos[idx]     = prev[idx]     = _vA.x;
      pos[idx + 1] = prev[idx + 1] = _vA.y;
      pos[idx + 2] = prev[idx + 2] = _vA.z;
      rad[i] = NODE_RAD[i] * scale;
    }

    const rag = {
      g,
      pos,
      prev,
      rad,
      scale,
      timer: duration,
      maxTimer: duration + 1.4,
      stayDown,
      recovering: false,
      recoverT: 0,
      lastDt: 0.016,
      vehHitCd: 0,
      impactBoostT: 0.18,
      onRecover: o.onRecover || null,
      startRootPos: null,
      startHipsPos: null,
      startQuats: null,
      endRootPos: null,
      endHipsQuat: null,
      endYaw: 0
    };

    g.rig.ragdoll = rag;
    activeRagdolls.push(rag);
    applyLocalizedImpulse(rag, vx, vy, vz, hitZone, o, false);
    applyRagdollToSkeleton(rag);
    return rag;
  },

  impulse(g, vx, vy, vz, hitZone = 'chest', hitOpts = null) {
    if (!g || !g.rig || !g.rig.ragdoll) return;
    const rag = g.rig.ragdoll;
    if (rag.recovering) {
      g.updateMatrixWorld(true);
      const bones = g.rig.bones;
      for (let i = 0; i < NODE_COUNT; i++) {
        const bone = bones[NODE_BONE_MAP[i]];
        getBoneWorldOffset(bone, NODE_LOCAL_Y[i], 0, _vA);
        const idx = i * 3;
        rag.pos[idx]     = rag.prev[idx]     = _vA.x;
        rag.pos[idx + 1] = rag.prev[idx + 1] = _vA.y;
        rag.pos[idx + 2] = rag.prev[idx + 2] = _vA.z;
      }
      rag.recovering = false;
    }
    applyLocalizedImpulse(rag, vx, vy, vz, hitZone, hitOpts, true);
  },

  stop(g) {
    if (!g || !g.rig || !g.rig.ragdoll) return;
    const rag = g.rig.ragdoll;
    getPelvisCenterFromPos(rag.pos, _vA);
    const px = _vA.x, pz = _vA.z;
    removeRagdoll(rag);
    resetHumanoidPose(g);
    g.position.set(px, onSlab(px, pz), pz);
  },

  stopAll() {
    while (activeRagdolls.length > 0) {
      const rag = activeRagdolls[activeRagdolls.length - 1];
      this.stop(rag.g);
    }
  },

  update(dt) {
    if (activeRagdolls.length === 0) return;
    const simDt = Math.min(dt, 0.05);
    if (simDt <= 1e-5) return;

    const { G, P, world } = GameState;
    const LIM = G.lim || 190;
    const vehs = world.vehs;
    const cops = world.cops;
    const perf = !!GameState.O.perf;

    for (let r = activeRagdolls.length - 1; r >= 0; r--) {
      const rag = activeRagdolls[r];
      if (!rag || !rag.g || (!rag.g.visible && rag.g !== GameState.runtime.pm)) {
        if (!rag || !rag.g) activeRagdolls.splice(r, 1);
        else if (!rag.g.visible && !rag.stayDown) {
          this.stop(rag.g);
        }
        continue;
      }

      if (rag.recovering) {
        stepRecovery(rag, simDt);
        continue;
      }

      if (rag.impactBoostT > 0) rag.impactBoostT = Math.max(0, rag.impactBoostT - simDt);
      const substeps = (!perf && (rag.impactBoostT > 0 || simDt > 0.022) && activeRagdolls.length <= 4) ? 2 : 1;
      const iters = perf ? 5 : 8;
      const subDt = simDt / substeps;
      const grav = -24.0 * subDt * subDt;

      const pos = rag.pos;
      const prev = rag.prev;
      const rad = rag.rad;
      const scale = rag.scale;
      const ratio = subDt / (rag.lastDt || subDt);
      rag.lastDt = subDt;
      if (rag.vehHitCd > 0) rag.vehHitCd -= simDt;

      for (let step = 0; step < substeps; step++) {
        const useRatio = step === 0 ? ratio : 1;

        /* 1. Integración Verlet + muestreo único de piso por substep (evita 8x onSlab en el solver) */
        for (let i = 0; i < NODE_COUNT; i++) {
          const o = i * 3;
          const vx = (pos[o]     - prev[o])     * useRatio * 0.992;
          const vy = (pos[o + 1] - prev[o + 1]) * useRatio * 0.992;
          const vz = (pos[o + 2] - prev[o + 2]) * useRatio * 0.992;
          prev[o]     = pos[o];
          prev[o + 1] = pos[o + 1];
          prev[o + 2] = pos[o + 2];
          pos[o]     += vx;
          pos[o + 1] += vy + grav;
          pos[o + 2] += vz;
          _nodeFloorY[i] = onSlab(pos[o], pos[o + 2]) + rad[i];
        }

        /* 2. Solver articulado de restricciones exactas, elásticas y angulares */
        for (let it = 0; it < iters; it++) {
          for (let c = 0; c < EXACT_CONSTRAINTS.length; c++) {
            const con = EXACT_CONSTRAINTS[c];
            const a = con[0], b = con[1];
            solveDistanceExact(pos, a, b, con[2] * scale, 1 / NODE_MASS[a], 1 / NODE_MASS[b], con[3]);
          }
          for (let c = 0; c < RANGE_CONSTRAINTS.length; c++) {
            const con = RANGE_CONSTRAINTS[c];
            const a = con[0], b = con[1];
            solveDistanceRange(pos, a, b, con[2] * scale, con[3] * scale, 1 / NODE_MASS[a], 1 / NODE_MASS[b], con[4]);
          }
          if (it < Math.min(4, iters)) {
            for (let c = 0; c < MIN_CONSTRAINTS.length; c++) {
              const con = MIN_CONSTRAINTS[c];
              const a = con[0], b = con[1];
              solveDistanceMin(pos, a, b, con[2] * scale, 1 / NODE_MASS[a], 1 / NODE_MASS[b]);
            }
          }
          if (it === 1 || it === iters - 2) {
            solveJointAngles(pos, scale);
          }

          /* Colisiones con suelo, muros y límites dentro del solver */
          for (let i = 0; i < NODE_COUNT; i++) {
            const o = i * 3;
            const pr = rad[i];
            const floorY = _nodeFloorY[i];
            if (pos[o + 1] < floorY) {
              const vy = pos[o + 1] - prev[o + 1];
              pos[o + 1] = floorY;
              if (vy < -2.2 * subDt) {
                prev[o + 1] = floorY + vy * 0.20;
              } else {
                prev[o + 1] = floorY;
              }
              /* Fricción de suelo Coulomb (más agarre en pies para pivote realista al recibir golpe arriba) */
              const dx = pos[o] - prev[o];
              const dz = pos[o + 2] - prev[o + 2];
              const tang = Math.hypot(dx, dz);
              const isFoot = i === N_FOOT_L || i === N_FOOT_R;
              const fric = tang < 0.35 * subDt ? (isFoot ? 0.25 : 0.35) : (isFoot ? 0.64 : 0.75);
              prev[o]     = pos[o]     - dx * fric;
              prev[o + 2] = pos[o + 2] - dz * fric;
            }

            if (it === iters - 1) {
              _probe.x = pos[o];
              _probe.z = pos[o + 2];
              if (hit(_probe, pr)) {
                const pushX = _probe.x - pos[o];
                const pushZ = _probe.z - pos[o + 2];
                pos[o] = _probe.x;
                pos[o + 2] = _probe.z;
                prev[o] = pos[o] - (pos[o] - prev[o] + pushX * 0.4) * 0.6;
                prev[o + 2] = pos[o + 2] - (pos[o + 2] - prev[o + 2] + pushZ * 0.4) * 0.6;
              }
              pos[o] = cl(pos[o], -LIM, LIM);
              pos[o + 2] = cl(pos[o + 2], -LIM, LIM);
            }
          }
        }
      }

      /* 3. Re-impacto con vehículos en movimiento si el ragdoll está en la calle */
      if (rag.vehHitCd <= 0 && G.inside < 0) {
        getPelvisCenterFromPos(pos, _vA);
        const px = _vA.x, py = _vA.y, pz = _vA.z;
        const isPlayer = rag.g === GameState.runtime.pm;
        let hitVeh = null;
        let hvx = 0, hvz = 0, hSpd = 0;

        for (let i = 0; i < vehs.length; i++) {
          const w = vehs[i];
          const spd = Math.hypot(w.vx || 0, w.vz || 0);
          if (spd > 3.5 && Math.hypot(px - w.x, pz - w.z) < w.r + 0.55) {
            hitVeh = w;
            hvx = w.vx || Math.sin(w.a) * w.v;
            hvz = w.vz || Math.cos(w.a) * w.v;
            hSpd = spd;
            break;
          }
        }
        if (!hitVeh) {
          for (let i = 0; i < cops.length; i++) {
            const c = cops[i];
            if (Math.abs(c.v) > 3.5 && Math.hypot(px - c.x, pz - c.z) < (c.r || 1.9) + 0.55) {
              hitVeh = c;
              hvx = Math.sin(c.a) * c.v;
              hvz = Math.cos(c.a) * c.v;
              hSpd = Math.abs(c.v);
              break;
            }
          }
        }
        if (hitVeh && !(isPlayer && P.veh === hitVeh)) {
          rag.vehHitCd = 0.28;
          this.impulse(rag.g, hvx * 0.9, cl(hSpd * 0.28, 2.5, 8.0), hvz * 0.9, 'pelvis', { fromCar: true });
          GameState.hooks?.spawnSparks?.(px, py + 0.3, pz, 12, 0xff1818);
        }
      }

      /* 4. Aplicar simulación al esqueleto de 17 huesos */
      applyRagdollToSkeleton(rag);

      /* 5. Temporizador de recuperación */
      rag.timer -= simDt;
      rag.maxTimer -= simDt;
      if (!rag.stayDown && rag.timer <= 0) {
        const iHL = N_HIP_L * 3, iHR = N_HIP_R * 3, iCh = N_CHEST * 3;
        const vxP = ((pos[iHL] - prev[iHL]) + (pos[iHR] - prev[iHR])) * 0.5 / subDt;
        const vzP = ((pos[iHL + 2] - prev[iHL + 2]) + (pos[iHR + 2] - prev[iHR + 2])) * 0.5 / subDt;
        const vxC = (pos[iCh] - prev[iCh]) / subDt;
        const vzC = (pos[iCh + 2] - prev[iCh + 2]) / subDt;
        const bodySpd = Math.hypot(vxP + vxC, vzP + vzC) * 0.5;
        if (bodySpd < 1.1 || rag.maxTimer <= 0) {
          beginRecovery(rag);
        }
      }
    }
  }
};
