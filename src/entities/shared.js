/* ===== src/entities/shared.js — Estado compartido, scratch reutilizable y utilidades comunes de entidades ===== */
import { GameState, P_ } from '../state.js';

/* Inicialización defensiva del contrato compartido */
GameState.hooks = GameState.hooks || {};
GameState.fx = GameState.fx || {};
if (GameState.P.wantTimer == null) GameState.P.wantTimer = 0;
export const _nightFrontMats = [];
export const _nightBackMats = [];

export const SIDEWALK_OFFS = [7.2, P_ - 7.2];
export const _policeCtrl = { steer: 0, throttle: 0, brake: 0 };
export const _walkParams = { ph: 0, speed: 0, lockArmR: false };
export const _runParams = { ph: 0, speed: 0, lockArmR: false };
export const _idleParams = { noArm: false, lockArmR: false, onPuff: null };
export const _punchParams = { u: 0, side: 1, isMoving: false, pitch: 0 };

/* Scratch reutilizable para colisiones físicas 3D de puños y bate (cero alocaciones por frame) */
export const _fistPrev = new THREE.Vector3();
export const _fistCur = new THREE.Vector3();
export const _batHandle = new THREE.Vector3();

/* Constantes y scratch reutilizable para apuntado por mira de hierro (AK-47 Silenciada en 1ª persona) */
export const AK_SLOT_BASE_POS = new THREE.Vector3(0.01, 0.03, -0.02);
export const AK_SLOT_BASE_QUAT = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0.16, 0));
export const AK_FP_SIGHT_Y = 0.1315;
export const AK_FP_CAM_Z = 0.085;
export const _akWorldUp = new THREE.Vector3(0, 1, 0);
export const _akXAxis = new THREE.Vector3();
export const _akYAxis = new THREE.Vector3();
export const _akZAxis = new THREE.Vector3();
export const _akBasis = new THREE.Matrix4();
export const _akGunInv = new THREE.Matrix4();
export const _akWorldPos = new THREE.Vector3();
export const _akWorldQuat = new THREE.Quaternion();
export const _akGunWorldQuat = new THREE.Quaternion();
export const _akAdsLocalPos = new THREE.Vector3();
export const _akAdsLocalQuat = new THREE.Quaternion();
export const _batTip = new THREE.Vector3();
export const _eFistPrev = new THREE.Vector3();
export const _eFistCur = new THREE.Vector3();
const _cratePt = new THREE.Vector3();
export const _meleeCandHit = { hit: false, s: 0, zone: 'chest', nodeA: 3, nodeB: 3, segT: 0, pointX: 0, pointY: 0, pointZ: 0 };
export const _meleeBestHit = {
  kind: '', ref: null, trRef: null,
  s: 1e9, zone: 'chest', nodeA: 3, nodeB: 3, segT: 0,
  pointX: 0, pointY: 0, pointZ: 0
};
export const _enemyHitRes = { hit: false, s: 0, zone: 'chest', nodeA: 3, nodeB: 3, segT: 0, pointX: 0, pointY: 0, pointZ: 0 };

export function animStep(idx, distSq, perf) {
  const d1 = perf ? 484 : 1024;
  if (distSq < d1) return 1;
  const d2 = perf ? 2304 : 4225;
  if (distSq < d2) return ((entCtx._entFrame + idx) & 1) === 0 ? 2 : 0;
  return ((entCtx._entFrame + idx) & 3) === 0 ? 4 : 0;
}

/* Estado mutable compartido entre submódulos (antes variables 'let' de módulo en entities.js) */
export const entCtx = {
  _say: () => {},
  _snd: () => {},
  _sms: () => {},
  _onPlayerFaint: () => {},
  _emptyGunCd: 0,
  _aimPoseT: 0,
  _guardPoseT: 0,
  _crimeScore: 0,
  _wasInStadium: false,
  _whistleCd: 0,
  _kickoffWhistled: -1,
  _fulltimeWhistled: -1,
  _sirenWasActive: false,
  _entFrame: 0,
  _glbLoadStarted: false,
  muzzleT: 0,
  _recoilWeapon: null,
  smokeHadActive: false,
  sparksHadActive: false,
  redHadActive: false,
  fwT: 0
};
