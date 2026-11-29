/* ===== src/ragdoll.js — Motor de físicas Ragdoll Verlet multi-cuerpo con colisiones y recuperación suave ===== */
import { GameState, PERSON_SCALE, cl, es_, rnd } from './state.js';
import { onSlab } from './world.js';
import { hit } from './physics.js';
import { BONE_DEFS, resetHumanoidPose } from './humanoid.js';

/* Índices de los 13 nodos físicos */
const N_PELVIS     = 0;
const N_CHEST      = 1;
const N_HEAD       = 2;
const N_SHOULDER_L = 3;
const N_ELBOW_L    = 4;
const N_HAND_L     = 5;
const N_SHOULDER_R = 6;
const N_ELBOW_R    = 7;
const N_HAND_R     = 8;
const N_KNEE_L     = 9;
const N_FOOT_L     = 10;
const N_KNEE_R     = 11;
const N_FOOT_R     = 12;
const NODE_COUNT   = 13;

/* Masas y radios anatómicos base (multiplicados por escala al activar) */
const NODE_MASS = [4.0, 4.5, 2.2, 1.2, 0.9, 0.6, 1.2, 0.9, 0.6, 1.3, 0.9, 1.3, 0.9];
const NODE_RAD  = [0.16, 0.18, 0.16, 0.10, 0.08, 0.07, 0.10, 0.08, 0.07, 0.09, 0.08, 0.09, 0.08];

/* Mapeo de cada nodo a su hueso origen al muestrear la pose actual */
const NODE_BONE_MAP = [
  'hips', 'chest', 'head',
  'upperArmL', 'lowerArmL', 'handL',
  'upperArmR', 'lowerArmR', 'handR',
  'shinL', 'footL',
  'shinR', 'footR'
];

/* Posiciones en bind-pose (sin escala) para distancias exactas de reposo */
const BIND_WORLD = [
  [0,     0.88, 0], // 0 PELVIS
  [0,     1.38, 0], // 1 CHEST
  [0,     1.72, 0], // 2 HEAD
  [-0.31, 1.50, 0], // 3 SHOULDER_L
  [-0.31, 1.20, 0], // 4 ELBOW_L
  [-0.31, 0.93, 0], // 5 HAND_L
  [0.31,  1.50, 0], // 6 SHOULDER_R
  [0.31,  1.20, 0], // 7 ELBOW_R
  [0.31,  0.93, 0], // 8 HAND_R
  [-0.14, 0.44, 0], // 9 KNEE_L
  [-0.14, 0.06, 0], // 10 FOOT_L
  [0.14,  0.44, 0], // 11 KNEE_R
  [0.14,  0.06, 0]  // 12 FOOT_R
];

function bindDist(a, b) {
  const A = BIND_WORLD[a], B = BIND_WORLD[b];
  return Math.hypot(A[0] - B[0], A[1] - B[1], A[2] - B[2]);
}

/* Restricciones rígidas exactas [nodoA, nodoB, distBase, rigidez] */
const EXACT_CONSTRAINTS = [
  [N_PELVIS, N_CHEST, bindDist(N_PELVIS, N_CHEST), 1.0],
  [N_CHEST, N_HEAD, bindDist(N_CHEST, N_HEAD), 1.0],
  [N_CHEST, N_SHOULDER_L, bindDist(N_CHEST, N_SHOULDER_L), 1.0],
  [N_CHEST, N_SHOULDER_R, bindDist(N_CHEST, N_SHOULDER_R), 1.0],
  [N_SHOULDER_L, N_SHOULDER_R, bindDist(N_SHOULDER_L, N_SHOULDER_R), 1.0],
  [N_PELVIS, N_SHOULDER_L, bindDist(N_PELVIS, N_SHOULDER_L), 0.95],
  [N_PELVIS, N_SHOULDER_R, bindDist(N_PELVIS, N_SHOULDER_R), 0.95],
  [N_SHOULDER_L, N_ELBOW_L, bindDist(N_SHOULDER_L, N_ELBOW_L), 1.0],
  [N_ELBOW_L, N_HAND_L, bindDist(N_ELBOW_L, N_HAND_L), 1.0],
  [N_SHOULDER_R, N_ELBOW_R, bindDist(N_SHOULDER_R, N_ELBOW_R), 1.0],
  [N_ELBOW_R, N_HAND_R, bindDist(N_ELBOW_R, N_HAND_R), 1.0],
  [N_PELVIS, N_KNEE_L, bindDist(N_PELVIS, N_KNEE_L), 1.0],
  [N_KNEE_L, N_FOOT_L, bindDist(N_KNEE_L, N_FOOT_L), 1.0],
  [N_PELVIS, N_KNEE_R, bindDist(N_PELVIS, N_KNEE_R), 1.0],
  [N_KNEE_R, N_FOOT_R, bindDist(N_KNEE_R, N_FOOT_R), 1.0]
];

/* Restricciones de distancia mínima (anti-colapso / anti-plegado irreal) */
const MIN_CONSTRAINTS = [
  [N_PELVIS, N_HEAD, bindDist(N_PELVIS, N_HEAD) * 0.78],
  [N_HEAD, N_SHOULDER_L, bindDist(N_HEAD, N_SHOULDER_L) * 0.72],
  [N_HEAD, N_SHOULDER_R, bindDist(N_HEAD, N_SHOULDER_R) * 0.72],
  [N_KNEE_L, N_KNEE_R, 0.22],
  [N_FOOT_L, N_FOOT_R, 0.20],
  [N_CHEST, N_KNEE_L, bindDist(N_CHEST, N_KNEE_L) * 0.56],
  [N_CHEST, N_KNEE_R, bindDist(N_CHEST, N_KNEE_R) * 0.56],
  [N_SHOULDER_L, N_HAND_L, bindDist(N_SHOULDER_L, N_HAND_L) * 0.34],
  [N_SHOULDER_R, N_HAND_R, bindDist(N_SHOULDER_R, N_HAND_R) * 0.34]
];

/* Vectores y cuaterniones scratch pre-alocados (cero alocaciones por frame) */
const _vA = new THREE.Vector3();
const _vB = new THREE.Vector3();
const _up = new THREE.Vector3();
const _right = new THREE.Vector3();
const _fwd = new THREE.Vector3();
const _orthoR = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _hipOff = new THREE.Vector3();
const _socket = new THREE.Vector3();
const _mat4 = new THREE.Matrix4();
const _qHips = new THREE.Quaternion();
const _qParent = new THREE.Quaternion();
const _qParentInv = new THREE.Quaternion();
const _qWorld = new THREE.Quaternion();
const _qDelta = new THREE.Quaternion();
const _qTarget = new THREE.Quaternion();
const _qTmp = new THREE.Quaternion();
const _axisY = new THREE.Vector3(0, 1, 0);
const _axisNegY = new THREE.Vector3(0, -1, 0);
const _probe = { x: 0, z: 0 };

const RECOVER_DURATION = 0.45;
const activeRagdolls = [];

function createNodeArrays() {
  const pos = new Float32Array(NODE_COUNT * 3);
  const prev = new Float32Array(NODE_COUNT * 3);
  const rad = new Float32Array(NODE_COUNT);
  return { pos, prev, rad };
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

function solveDistanceMin(pos, a, b, minD, invMa, invMb) {
  const ia = a * 3, ib = b * 3;
  const dx = pos[ib] - pos[ia];
  const dy = pos[ib + 1] - pos[ia + 1];
  const dz = pos[ib + 2] - pos[ia + 2];
  const d = Math.hypot(dx, dy, dz);
  if (d >= minD || d < 1e-6) return;
  const wSum = invMa + invMb;
  if (wSum <= 0) return;
  const diff = ((d - minD) / d) * 0.7 / wSum;
  const pa = diff * invMa;
  const pb = diff * invMb;
  pos[ia]     += dx * pa;
  pos[ia + 1] += dy * pa;
  pos[ia + 2] += dz * pa;
  pos[ib]     -= dx * pb;
  pos[ib + 1] -= dy * pb;
  pos[ib + 2] -= dz * pb;
}

function computeTorsoBasis(pos) {
  _up.set(
    pos[N_CHEST * 3] - pos[N_PELVIS * 3],
    pos[N_CHEST * 3 + 1] - pos[N_PELVIS * 3 + 1],
    pos[N_CHEST * 3 + 2] - pos[N_PELVIS * 3 + 2]
  );
  if (_up.lengthSq() < 1e-6) _up.set(0, 1, 0);
  else _up.normalize();

  _right.set(
    pos[N_SHOULDER_R * 3] - pos[N_SHOULDER_L * 3],
    pos[N_SHOULDER_R * 3 + 1] - pos[N_SHOULDER_L * 3 + 1],
    pos[N_SHOULDER_R * 3 + 2] - pos[N_SHOULDER_L * 3 + 2]
  );
  if (_right.lengthSq() < 1e-6) _right.set(1, 0, 0);
  else _right.normalize();

  /* En bind pose: right = +X, up = +Y => X × Y = +Z (frente) */
  _fwd.crossVectors(_right, _up);
  if (_fwd.lengthSq() < 1e-6) _fwd.set(0, 0, 1);
  else _fwd.normalize();

  _orthoR.crossVectors(_up, _fwd);
  if (_orthoR.lengthSq() < 1e-6) _orthoR.set(1, 0, 0);
  else _orthoR.normalize();
}

const KNEE_PAIRS = [[N_KNEE_L, N_FOOT_L], [N_KNEE_R, N_FOOT_R]];

function solveJointAngles(pos, scale) {
  computeTorsoBasis(pos);

  /* Evitar hiperextensión de rodillas hacia adelante (+fwd) */
  for (let i = 0; i < 2; i++) {
    const kIdx = KNEE_PAIRS[i][0] * 3;
    const fIdx = KNEE_PAIRS[i][1] * 3;
    const kx = pos[kIdx] - pos[N_PELVIS * 3];
    const ky = pos[kIdx + 1] - pos[N_PELVIS * 3 + 1];
    const kz = pos[kIdx + 2] - pos[N_PELVIS * 3 + 2];
    const fx = pos[fIdx] - pos[kIdx];
    const fy = pos[fIdx + 1] - pos[kIdx + 1];
    const fz = pos[fIdx + 2] - pos[kIdx + 2];

    /* Si el pie apunta hacia adelante respecto a la rodilla, empujar suavemente hacia atrás (-fwd) */
    const bendFwd = fx * _fwd.x + fy * _fwd.y + fz * _fwd.z;
    if (bendFwd > 0.08 * scale) {
      const push = (bendFwd - 0.08 * scale) * 0.45;
      pos[fIdx]     -= _fwd.x * push;
      pos[fIdx + 1] -= _fwd.y * push;
      pos[fIdx + 2] -= _fwd.z * push;
      pos[kIdx]     += _fwd.x * push * 0.5;
      pos[kIdx + 1] += _fwd.y * push * 0.5;
      pos[kIdx + 2] += _fwd.z * push * 0.5;
    }

    /* Suavizar que la rodilla no quede demasiado detrás respecto al torso */
    const kneeBack = kx * _fwd.x + ky * _fwd.y + kz * _fwd.z;
    if (kneeBack < -0.22 * scale) {
      const push = (-0.22 * scale - kneeBack) * 0.25;
      pos[kIdx]     += _fwd.x * push;
      pos[kIdx + 1] += _fwd.y * push;
      pos[kIdx + 2] += _fwd.z * push;
    }
  }

  /* Mantener la cabeza alineada dentro de un cono cómodo respecto al cuello */
  const hIdx = N_HEAD * 3;
  const cIdx = N_CHEST * 3;
  const hx = pos[hIdx] - pos[cIdx];
  const hy = pos[hIdx + 1] - pos[cIdx + 1];
  const hz = pos[hIdx + 2] - pos[cIdx + 2];
  const hLen = Math.hypot(hx, hy, hz);
  if (hLen > 1e-5) {
    const dotUp = (hx * _up.x + hy * _up.y + hz * _up.z) / hLen;
    if (dotUp < 0.35) {
      const corr = (0.35 - dotUp) * hLen * 0.45;
      pos[hIdx]     += _up.x * corr;
      pos[hIdx + 1] += _up.y * corr;
      pos[hIdx + 2] += _up.z * corr;
    }
  }
}

function orientLimbBone(bone, qParentWorld, fromVec, toVec, restAxis) {
  _dir.subVectors(toVec, fromVec);
  if (_dir.lengthSq() < 1e-8) return;
  _dir.normalize();

  /* Quaternion de mundo para este hueso: alinea restAxis con _dir preservando twist del padre */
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

  /* 1. Raíz en PELVIS sin rotación */
  g.position.set(pos[N_PELVIS * 3], pos[N_PELVIS * 3 + 1], pos[N_PELVIS * 3 + 2]);
  g.rotation.set(0, 0, 0);
  g.scale.setScalar(scale);

  b.hips.position.set(0, 0, 0);

  /* 2. Base ortonormal del torso */
  computeTorsoBasis(pos);
  _mat4.makeBasis(_orthoR, _up, _fwd);
  _qHips.setFromRotationMatrix(_mat4);
  b.hips.quaternion.copy(_qHips);
  b.spine.quaternion.identity();
  b.chest.quaternion.identity();
  b.chest.scale.set(1, 1, 1);

  /* 3. Cuello y cabeza (40% neck, 60% head) */
  _vA.set(pos[N_CHEST * 3], pos[N_CHEST * 3 + 1], pos[N_CHEST * 3 + 2]);
  _vB.set(pos[N_HEAD * 3], pos[N_HEAD * 3 + 1], pos[N_HEAD * 3 + 2]);
  _dir.subVectors(_vB, _vA);
  if (_dir.lengthSq() > 1e-8) {
    _dir.normalize();
    _vA.copy(_axisY).applyQuaternion(_qHips).normalize();
    _qDelta.setFromUnitVectors(_vA, _dir);
    _qWorld.multiplyQuaternions(_qDelta, _qHips);
    _qParentInv.copy(_qHips).invert();
    _qTarget.multiplyQuaternions(_qParentInv, _qWorld);
    _qTmp.identity();
    b.neck.quaternion.copy(_qTmp).slerp(_qTarget, 0.42);
    b.head.quaternion.copy(_qTmp).slerp(_qTarget, 0.58);
  }

  /* 4. Brazo izquierdo */
  _vA.set(pos[N_SHOULDER_L * 3], pos[N_SHOULDER_L * 3 + 1], pos[N_SHOULDER_L * 3 + 2]);
  _vB.set(pos[N_ELBOW_L * 3], pos[N_ELBOW_L * 3 + 1], pos[N_ELBOW_L * 3 + 2]);
  orientLimbBone(b.upperArmL, _qHips, _vA, _vB, _axisNegY);
  _qParent.multiplyQuaternions(_qHips, b.upperArmL.quaternion);
  _vA.set(pos[N_HAND_L * 3], pos[N_HAND_L * 3 + 1], pos[N_HAND_L * 3 + 2]);
  orientLimbBone(b.lowerArmL, _qParent, _vB, _vA, _axisNegY);
  b.handL.rotation.set(0.18, 0, 0);

  /* 5. Brazo derecho */
  _vA.set(pos[N_SHOULDER_R * 3], pos[N_SHOULDER_R * 3 + 1], pos[N_SHOULDER_R * 3 + 2]);
  _vB.set(pos[N_ELBOW_R * 3], pos[N_ELBOW_R * 3 + 1], pos[N_ELBOW_R * 3 + 2]);
  orientLimbBone(b.upperArmR, _qHips, _vA, _vB, _axisNegY);
  _qParent.multiplyQuaternions(_qHips, b.upperArmR.quaternion);
  _vA.set(pos[N_HAND_R * 3], pos[N_HAND_R * 3 + 1], pos[N_HAND_R * 3 + 2]);
  orientLimbBone(b.lowerArmR, _qParent, _vB, _vA, _axisNegY);
  b.handR.rotation.set(0.18, 0, 0);

  /* 6. Pierna izquierda (calculando socket de cadera desde pelvis) */
  _hipOff.set(-0.14 * scale, -0.04 * scale, 0).applyQuaternion(_qHips);
  _socket.set(pos[N_PELVIS * 3] + _hipOff.x, pos[N_PELVIS * 3 + 1] + _hipOff.y, pos[N_PELVIS * 3 + 2] + _hipOff.z);
  _vB.set(pos[N_KNEE_L * 3], pos[N_KNEE_L * 3 + 1], pos[N_KNEE_L * 3 + 2]);
  orientLimbBone(b.thighL, _qHips, _socket, _vB, _axisNegY);
  _qParent.multiplyQuaternions(_qHips, b.thighL.quaternion);
  _vA.set(pos[N_FOOT_L * 3], pos[N_FOOT_L * 3 + 1], pos[N_FOOT_L * 3 + 2]);
  orientLimbBone(b.shinL, _qParent, _vB, _vA, _axisNegY);
  b.footL.rotation.set(0.32, 0, 0);

  /* 7. Pierna derecha */
  _hipOff.set(0.14 * scale, -0.04 * scale, 0).applyQuaternion(_qHips);
  _socket.set(pos[N_PELVIS * 3] + _hipOff.x, pos[N_PELVIS * 3 + 1] + _hipOff.y, pos[N_PELVIS * 3 + 2] + _hipOff.z);
  _vB.set(pos[N_KNEE_R * 3], pos[N_KNEE_R * 3 + 1], pos[N_KNEE_R * 3 + 2]);
  orientLimbBone(b.thighR, _qHips, _socket, _vB, _axisNegY);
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

  /* Calcular posición final de pie y orientación según hacia dónde quedó mirando el torso */
  computeTorsoBasis(rag.pos);
  const px = rag.pos[N_PELVIS * 3];
  const pz = rag.pos[N_PELVIS * 3 + 2];
  const floorY = onSlab(px, pz);
  rag.endRootPos = [px, floorY, pz];
  rag.endYaw = Math.atan2(_fwd.x, _fwd.z);

  /* Mover la rotación Y al grupo raíz al final; durante recuperación interpolamos hips hacia (0, 0.88, 0) y yaw */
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

function applyImpulseToNodes(rag, vx, vy, vz, hitZone = 'chest', addSpin = true) {
  const pos = rag.pos;
  const prev = rag.prev;
  const dtRef = rag.lastDt || 0.016;
  const spX = addSpin ? rnd(-2.2, 2.2) : 0;
  const spZ = addSpin ? rnd(-2.2, 2.2) : 0;

  for (let i = 0; i < NODE_COUNT; i++) {
    let w = 0.85;
    if (hitZone === 'pelvis' || hitZone === 'legs') {
      if (i === N_PELVIS || i === N_KNEE_L || i === N_KNEE_R) w = 1.28;
      else if (i === N_FOOT_L || i === N_FOOT_R) w = 1.15;
      else if (i === N_CHEST) w = 0.72;
      else if (i === N_HEAD) w = 0.56;
      else w = 0.78;
    } else if (hitZone === 'head') {
      if (i === N_HEAD) w = 1.35;
      else if (i === N_CHEST || i === N_SHOULDER_L || i === N_SHOULDER_R) w = 0.95;
      else if (i === N_PELVIS) w = 0.6;
      else w = 0.45;
    } else {
      /* chest / golpe cuerpo a cuerpo / disparo */
      if (i === N_CHEST || i === N_SHOULDER_L || i === N_SHOULDER_R) w = 1.22;
      else if (i === N_HEAD) w = 0.92;
      else if (i === N_PELVIS) w = 0.88;
      else if (i === N_KNEE_L || i === N_KNEE_R || i === N_FOOT_L || i === N_FOOT_R) w = 0.45;
      else w = 0.95;
    }

    const jitter = addSpin && i >= 3 ? rnd(0.85, 1.18) : 1;
    const o = i * 3;
    const nvx = vx * w * jitter + (i === N_HEAD || i === N_HAND_L ? spX : i === N_HAND_R ? -spX : 0);
    const nvy = vy * (i === N_PELVIS || i === N_CHEST ? 1.05 : 0.92) + (addSpin && i >= 3 ? rnd(0, 1.2) : 0);
    const nvz = vz * w * jitter + (i === N_HEAD || i === N_HAND_R ? spZ : i === N_HAND_L ? -spZ : 0);
    prev[o]     = pos[o]     - nvx * dtRef;
    prev[o + 1] = pos[o + 1] - nvy * dtRef;
    prev[o + 2] = pos[o + 2] - nvz * dtRef;
  }
}

export const RagdollSystem = {
  active: activeRagdolls,

  isActive(g) {
    return !!(g && g.rig && g.rig.ragdoll);
  },

  getPelvisPos(g, out = null) {
    const target = out || _vA;
    if (g && g.rig && g.rig.ragdoll) {
      const rag = g.rig.ragdoll;
      if (rag.recovering) {
        target.copy(g.position);
      } else {
        target.set(rag.pos[0], rag.pos[1], rag.pos[2]);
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
    const vy = o.vy != null ? o.vy : 2.5;
    const vz = o.vz || 0;
    const hitZone = o.hitZone || 'chest';
    const duration = o.duration != null ? o.duration : 2.8;
    const stayDown = !!o.stayDown;

    if (g.rig.ragdoll) {
      const rag = g.rig.ragdoll;
      if (rag.recovering) {
        rag.recovering = false;
      }
      rag.stayDown = rag.stayDown || stayDown;
      rag.timer = Math.max(rag.timer, duration);
      if (o.onRecover) rag.onRecover = o.onRecover;
      this.impulse(g, vx, vy, vz, hitZone);
      return rag;
    }

    g.updateMatrixWorld(true);
    const scale = g.rig.baseScale || PERSON_SCALE;
    const { pos, prev, rad } = createNodeArrays();
    const bones = g.rig.bones;

    for (let i = 0; i < NODE_COUNT; i++) {
      const bone = bones[NODE_BONE_MAP[i]];
      bone.getWorldPosition(_vA);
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
    applyImpulseToNodes(rag, vx, vy, vz, hitZone, true);
    applyRagdollToSkeleton(rag);
    return rag;
  },

  impulse(g, vx, vy, vz, hitZone = 'chest') {
    if (!g || !g.rig || !g.rig.ragdoll) return;
    const rag = g.rig.ragdoll;
    if (rag.recovering) rag.recovering = false;
    const pos = rag.pos;
    const prev = rag.prev;
    const dtRef = rag.lastDt || 0.016;
    for (let i = 0; i < NODE_COUNT; i++) {
      const o = i * 3;
      const curVx = (pos[o] - prev[o]) / dtRef;
      const curVy = (pos[o + 1] - prev[o + 1]) / dtRef;
      const curVz = (pos[o + 2] - prev[o + 2]) / dtRef;
      let w = 0.85;
      if (hitZone === 'pelvis') w = (i === N_PELVIS || i === N_KNEE_L || i === N_KNEE_R) ? 1.25 : 0.72;
      else if (hitZone === 'head') w = i === N_HEAD ? 1.3 : 0.7;
      prev[o]     = pos[o]     - (curVx + vx * w) * dtRef;
      prev[o + 1] = pos[o + 1] - (curVy + vy) * dtRef;
      prev[o + 2] = pos[o + 2] - (curVz + vz * w) * dtRef;
    }
  },

  stop(g) {
    if (!g || !g.rig || !g.rig.ragdoll) return;
    const rag = g.rig.ragdoll;
    const px = rag.pos[0], pz = rag.pos[2];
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
    const gc = world.GC;
    const perf = !!GameState.O.perf;
    const substeps = (perf || activeRagdolls.length > 3) ? 1 : (simDt > 0.022 ? 2 : 1);
    const iters = perf ? 4 : 7;
    const subDt = simDt / substeps;
    const grav = -24.0 * subDt * subDt;

    for (let r = activeRagdolls.length - 1; r >= 0; r--) {
      const rag = activeRagdolls[r];
      if (!rag || !rag.g || !rag.g.visible && rag.g !== GameState.runtime.pm) {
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

      const pos = rag.pos;
      const prev = rag.prev;
      const rad = rag.rad;
      const scale = rag.scale;
      const ratio = subDt / (rag.lastDt || subDt);
      rag.lastDt = subDt;
      if (rag.vehHitCd > 0) rag.vehHitCd -= simDt;

      for (let step = 0; step < substeps; step++) {
        const useRatio = step === 0 ? ratio : 1;

        /* 1. Integración Verlet */
        for (let i = 0; i < NODE_COUNT; i++) {
          const o = i * 3;
          const vx = (pos[o]     - prev[o])     * useRatio * 0.993;
          const vy = (pos[o + 1] - prev[o + 1]) * useRatio * 0.993;
          const vz = (pos[o + 2] - prev[o + 2]) * useRatio * 0.993;
          prev[o]     = pos[o];
          prev[o + 1] = pos[o + 1];
          prev[o + 2] = pos[o + 2];
          pos[o]     += vx;
          pos[o + 1] += vy + grav;
          pos[o + 2] += vz;
        }

        /* 2. Restricciones de distancia y ángulos (7 iteraciones) */
        for (let it = 0; it < iters; it++) {
          for (let c = 0; c < EXACT_CONSTRAINTS.length; c++) {
            const con = EXACT_CONSTRAINTS[c];
            const a = con[0], b = con[1];
            solveDistanceExact(pos, a, b, con[2] * scale, 1 / NODE_MASS[a], 1 / NODE_MASS[b], con[3]);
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
            const floorY = onSlab(pos[o], pos[o + 2]) + pr;
            if (pos[o + 1] < floorY) {
              const vy = pos[o + 1] - prev[o + 1];
              pos[o + 1] = floorY;
              if (vy < -2.0 * subDt) {
                prev[o + 1] = floorY + vy * 0.22;
              } else {
                prev[o + 1] = floorY;
              }
              /* Fricción de suelo Coulomb */
              const dx = pos[o] - prev[o];
              const dz = pos[o + 2] - prev[o + 2];
              const tang = Math.hypot(dx, dz);
              const fric = tang < 0.35 * subDt ? 0.35 : 0.74;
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
        const px = pos[0], pz = pos[2];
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
        if (!hitVeh) {
          for (let i = 0; i < gc.length; i++) {
            const c = gc[i];
            if (c.md !== 1 && Math.hypot(px - c.x, pz - c.z) < 2.3) {
              hitVeh = c;
              hvx = Math.sin(c.m.rotation.y) * 11;
              hvz = Math.cos(c.m.rotation.y) * 11;
              hSpd = 11;
              break;
            }
          }
        }
        if (hitVeh && !(isPlayer && P.veh === hitVeh)) {
          rag.vehHitCd = 0.28;
          this.impulse(rag.g, hvx * 0.9, cl(hSpd * 0.28, 2.5, 8.0), hvz * 0.9, 'pelvis');
          GameState.hooks?.spawnSparks?.(px, pos[1] + 0.3, pz, 12, 0xff1818);
        }
      }

      /* 4. Aplicar simulación al esqueleto */
      applyRagdollToSkeleton(rag);

      /* 5. Temporizador de recuperación */
      rag.timer -= simDt;
      rag.maxTimer -= simDt;
      if (!rag.stayDown && rag.timer <= 0) {
        const vxP = (pos[0] - prev[0]) / subDt;
        const vzP = (pos[2] - prev[2]) / subDt;
        const vxC = (pos[3] - prev[3]) / subDt;
        const vzC = (pos[5] - prev[5]) / subDt;
        const bodySpd = Math.hypot(vxP + vxC, vzP + vzC) * 0.5;
        if (bodySpd < 1.1 || rag.maxTimer <= 0) {
          beginRecovery(rag);
        }
      }
    }
  }
};
