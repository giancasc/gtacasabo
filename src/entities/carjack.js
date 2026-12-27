/* ===== src/entities/carjack.js — Robo estilo GTA de autos NPC: abrir puerta, agarrar conductor, arrojarlo hacia atrás y activar ragdoll ===== */
import { GameState, PERSON_SCALE, cl, es_, registerResetHandler } from '../state.js';
import { WORLD_ROOT } from '../graphics.js';
import { onSlab } from '../world.js';
import { ensureVehicleDoors, getVehicleSeatSpec, getVehicleSeatWorldPose, hit, setVehicleDoor } from '../physics.js';
import { animateHumanoid, bubble, resetHumanoidPose, setF } from '../humanoid.js';
import { RagdollSystem } from '../ragdoll.js';
import { entCtx } from './shared.js';
import { spawnSparks } from './fx.js';
import { reportCrime } from './police.js';

const DUR_APPROACH = 0.25;
const DUR_OPEN_DOOR = 0.35;
const DUR_GRAB = 0.45;
const DUR_THROW = 0.40;
const DUR_ENTER = 0.35;
const RELEASE_U = 0.58; // Momento exacto en que se suelta al NPC dentro de la fase de lanzamiento
const CARJACK_COOLDOWN = 0.55;
const MAX_CARJACK_SPEED = 18.5;
const MAX_CARJACK_DIST = 5.8;

const _tmpPos = new THREE.Vector3();
const _tmpQuat = new THREE.Quaternion();
const _tmpScale = new THREE.Vector3();
const _seatPose = { spec: null, x: 0, y: 0, z: 0, pitch: 0, yaw: 0, roll: 0 };
const _probe = { x: 0, z: 0 };

let _carjackCooldown = 0;

registerResetHandler(() => {
  GameState.P.carjack = null;
  _carjackCooldown = 0;
});

function wrapAngle(a) {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

function lerpAngle(a, b, t) {
  return a + wrapAngle(b - a) * t;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function isTwoWheel(v) {
  return !v || !!v.bike || v.type === 'moto' || !!v.isQuad || v.type === 'yamaha_raptor_700' || v.type === 'canam_outlander_1000' || v.type === 'buggy_baja';
}

function isFlipped(v) {
  if (!v || isTwoWheel(v)) return false;
  return Math.abs(wrapAngle(v.roll || 0)) > 1.2 || Math.abs(wrapAngle(v.pitch || 0)) > 1.2;
}

/* Obtiene la referencia al grupo humanoide del conductor NPC (compatible con driverNpc / driverMesh) */
function getNpcDriverMesh(v) {
  if (!v) return null;
  if (v.driverNpc && v.driverNpc.rig) return v.driverNpc;
  if (v.driverMesh && v.driverMesh.rig) return v.driverMesh;
  return null;
}

/* Resuelve lado de conducción (LHD vs RHD, ej. Honda Acty) y posiciones locales del asiento y puerta */
function getDriverSideInfo(v) {
  const spec = getVehicleSeatSpec(v);
  let seatLx = v.seatLocalX != null ? v.seatLocalX : spec.lx;
  let seatLz = v.seatLocalZ != null ? v.seatLocalZ : spec.lz;
  let doorLx = v.doorLocalX != null ? v.doorLocalX : spec.doorLx;
  let doorLz = v.doorLocalZ != null ? v.doorLocalZ : spec.doorLz;
  /* traffic.js expone driverScale como multiplicador sobre PERSON_SCALE y seatLocalY como el tope del asiento */
  const driverScale = (v.driverScale != null ? v.driverScale : spec.baseScale) * PERSON_SCALE;
  const seatLy = v.seatBaseYOff != null
    ? v.seatBaseYOff
    : (v.seatLocalY != null ? v.seatLocalY - 0.58 * driverScale : spec.baseYOff);

  /* Respetar flag explícito v.driverSide ('right' / 'left') si lo provee traffic.js */
  if (v.driverSide === 'right' && v.doorLocalX == null && v.seatLocalX == null) {
    /* En el sistema local de este repo (+Z adelante), +X es lado izquierdo y -X es lado derecho */
    seatLx = -Math.abs(seatLx || 0.36);
    doorLx = -Math.abs(doorLx || 1.44);
  } else if (v.driverSide === 'left' && v.doorLocalX == null && v.seatLocalX == null) {
    seatLx = Math.abs(seatLx || 0.36);
    doorLx = Math.abs(doorLx || 1.44);
  }

  const sideSign = v.doorSideKey === 'fr' ? -1 : v.doorSideKey === 'fl' ? 1 : (doorLx >= 0 ? 1 : -1);
  /* En physics.js: doorSide 'fl' = +X (izquierda del vehículo), 'fr' = -X (derecha del vehículo) */
  const doorSide = v.type === 'bus' ? 'both' : (v.doorSideKey || (sideSign >= 0 ? 'fl' : 'fr'));
  const armSide = doorSide === 'fr' ? 'R' : 'L';
  const standOutDist = Math.max(Math.abs(doorLx), 1.42);
  const isRhd = v.driverSide === 'right' || sideSign < 0;

  return {
    spec,
    isRhd,
    sideSign,
    seatLx,
    seatLy,
    seatLz,
    doorLx: sideSign * standOutDist,
    doorLz,
    doorSide,
    armSide,
    driverScale
  };
}

function localToWorld(v, lx, lz, out) {
  const cs = Math.cos(v.a || 0);
  const sn = Math.sin(v.a || 0);
  out.x = v.x + cs * lx + sn * lz;
  out.z = v.z - sn * lx + cs * lz;
  return out;
}

function getVehicleDriverSeatWorld(v, info, out) {
  if (v.seatLocalX != null || v.seatLocalY != null || v.seatLocalZ != null) {
    const baseY = v.airborne ? (v.y != null ? v.y : onSlab(v.x, v.z)) : (onSlab(v.x, v.z) + (v._liftY || 0) + (v.squat || 0));
    const effP = (v.pitch || 0) + (v._slopeP || 0);
    const effY = v.a || 0;
    const effR = (v.roll || 0) + (v._slopeR || 0);
    const eul = getVehicleDriverSeatWorld._eul || (getVehicleDriverSeatWorld._eul = new THREE.Euler(0, 0, 0, 'YXZ'));
    eul.set(effP, effY, effR, 'YXZ');
    _tmpQuat.setFromEuler(eul);
    _tmpPos.set(info.seatLx, info.seatLy, info.seatLz).applyQuaternion(_tmpQuat);
    out.x = v.x + _tmpPos.x;
    out.y = baseY + _tmpPos.y;
    out.z = v.z + _tmpPos.z;
    out.pitch = effP;
    out.yaw = effY;
    out.roll = effR;
    out.spec = info.spec;
    return out;
  }
  return getVehicleSeatWorldPose(v, info.seatLx, info.seatLz, out, 0);
}

/* Abre/cierra la puerta del conductor usando el API real de traffic.js si existe, o fallback de physics.js */
function setCarDoorProgress(v, doorSide, t, playSfx = false, targetOpen = null) {
  if (!v || isTwoWheel(v)) return;
  const u = cl(t, 0, 1);

  if (typeof v.setDoorOpen === 'function') {
    v.setDoorOpen(u, doorSide);
    if (v.doors && v.doors[doorSide === 'fr' ? 'fr' : 'fl']) {
      const ds = v.doors[doorSide === 'fr' ? 'fr' : 'fl'];
      ds.open = u;
      ds.target = targetOpen != null ? (targetOpen ? 1 : 0) : (u > 0.5 ? 1 : 0);
      ds.mode = 'idle';
      ds.sfxTimer = -1;
    }
    if (playSfx) {
      if (targetOpen) GameState.hooks?.onDoorOpen?.(v.type || 'car');
      else GameState.hooks?.onDoorClose?.(v.type || 'car');
    }
    return;
  }

  /* Si traffic.js expuso un pivot directo de puerta sin setter */
  if (v.doorPivot) {
    const axis = v.doorOpenAxis || 'y';
    const maxAng = v.doorOpenAngle != null ? v.doorOpenAngle : (doorSide === 'fr' ? 1.15 : -1.15);
    v.doorPivot.rotation[axis] = maxAng * u;
    if (playSfx) {
      if (targetOpen) GameState.hooks?.onDoorOpen?.(v.type || 'car');
      else GameState.hooks?.onDoorClose?.(v.type || 'car');
    }
    return;
  }

  /* Fallback compatible con el rig de puertas de physics.js (_doorRig / procedural) */
  if (targetOpen != null) {
    ensureVehicleDoors(v);
    setVehicleDoor(v, doorSide, !!targetOpen, playSfx);
  }
}

/* Etiqueta legible para HUD / notificaciones */
export function getVehicleDisplayName(v) {
  if (!v) return 'auto';
  if (v.displayName) return v.displayName;
  const key = v.model || v.modelId || v.type;
  if (key === 'porsche_911_dakar') return 'Porsche 911 Dakar';
  if (key === 'buggy_baja') return 'Buggy Baja Tubular';
  if (key === 'ford_f150_raptor') return 'Ford F-150 Raptor';
  if (key === 'toyota_hilux_dakar') return 'Toyota Hilux 4x4 Dakar';
  if (key === 'yamaha_raptor_700') return 'Yamaha Raptor 700R';
  if (key === 'canam_outlander_1000') return 'Can-Am Outlander 1000';
  if (key === 'ktm_450_sxf' || v.isKtm450) return 'KTM 450 SX-F';
  if (key === 'honda_crf450_rally' || v.isCrf450) return 'Honda CRF450 Rally';
  if (v.type === 'honda_acty' || v.type === 'acty' || v.isActy || v.modelId === 'honda_acty') return 'Honda Acty';
  if (v.type === 'bus') return 'ómnibus';
  if (v.type === 'truck') return 'camioneta';
  if (v.type === 'moto') return 'moto';
  if (v.bike) return 'bici';
  return 'auto';
}

export function canCarjackVehicle(v) {
  const { G, P, SH, SEAT, runtime } = GameState;
  if (!v || !v.npcDriven || v._raceLocked || v._mpHiddenBy || v.destroyed || v._hijackActive) return false;
  if (G.paused || G.busy || G.inside >= 0 || SH.open || SEAT.on || runtime.dap) return false;
  if (P.veh || P.passenger || P.carjack || P.enteringVeh || P.exitingVeh) return false;
  if (P.ragdollT > 0 || (runtime.pm && RagdollSystem.isActive(runtime.pm))) return false;
  if (isFlipped(v)) return false;
  if (Math.hypot(v.vx || 0, v.vz || 0) > MAX_CARJACK_SPEED) return false;
  return true;
}

/* Busca el vehículo NPC robable más cercano al jugador */
export function npcVehNear(maxDist = MAX_CARJACK_DIST) {
  const { G, P, world } = GameState;
  if (G.inside >= 0 || P.veh || P.passenger || P.carjack) return null;
  const vehs = world.vehs || [];
  let best = null;
  let bestD = maxDist;
  for (let i = 0; i < vehs.length; i++) {
    const v = vehs[i];
    if (!v || !v.npcDriven || v._raceLocked || v._heistRecoveryDrive || v._mpHiddenBy || v.destroyed || isFlipped(v)) continue;
    if (Math.hypot(v.vx || 0, v.vz || 0) > MAX_CARJACK_SPEED) continue;
    const d = Math.hypot(v.x - P.x, v.z - P.z);
    const reach = v.type === 'bus' ? Math.max(maxDist, 6.8) : maxDist;
    if (d < reach && d < bestD) {
      bestD = d;
      best = v;
    }
  }
  return best;
}

/* Poses procedurales limpias para abrir puerta, agarrar/tirar del conductor y arrojarlo hacia atrás */
function applyBoneRot(bone, rx, ry, rz, k) {
  if (!bone) return;
  bone.rotation.x += (rx - bone.rotation.x) * k;
  bone.rotation.y += (ry - bone.rotation.y) * k;
  bone.rotation.z += (rz - bone.rotation.z) * k;
}

function posePlayerOpenDoor(pm, armSide, u, dt) {
  if (!pm || !pm.rig || pm.rig.ragdoll) return;
  const k = 1 - Math.exp(-18 * Math.min(dt, 0.05));
  const b = pm.rig.bones;
  const reach = Math.sin(u * Math.PI * 0.72);
  const pull = u > 0.35 ? es_((u - 0.35) / 0.65) : 0;
  const isR = armSide === 'R';
  const sg = isR ? 1 : -1;

  b.hips.position.y += ((0.86 - reach * 0.03) - b.hips.position.y) * k;
  applyBoneRot(b.hips, 0.06 * reach, -sg * 0.14 * pull, 0, k);
  applyBoneRot(b.spine, 0.14 * reach, -sg * 0.22 * pull, 0, k);
  applyBoneRot(b.chest, 0.10 * reach, -sg * 0.20 * pull, 0, k);
  applyBoneRot(b.neck, -0.06 * reach, sg * 0.18 * pull, 0, k);
  applyBoneRot(b.head, -0.04 * reach, sg * 0.16 * pull, 0, k);

  /* Brazo principal alcanza la manija y tira la puerta hacia afuera */
  const uaMain = isR ? b.upperArmR : b.upperArmL;
  const laMain = isR ? b.lowerArmR : b.lowerArmL;
  const uaOff = isR ? b.upperArmL : b.upperArmR;
  const laOff = isR ? b.lowerArmL : b.lowerArmR;

  applyBoneRot(uaMain, -1.35 * reach + 0.18 * pull, sg * (-0.12 + 0.55 * pull), sg * (0.08 + 0.25 * pull), k);
  applyBoneRot(laMain, -0.35 - 0.45 * pull, 0, 0, k);
  applyBoneRot(uaOff, -0.25 * reach, 0, -sg * 0.14, k);
  applyBoneRot(laOff, -0.45 * reach, 0, 0, k);

  /* Base estable */
  applyBoneRot(b.thighL, -0.14, 0, -0.06, k);
  applyBoneRot(b.shinL, 0.22, 0, 0, k);
  applyBoneRot(b.thighR, 0.12, 0, 0.06, k);
  applyBoneRot(b.shinR, 0.18, 0, 0, k);
}

function posePlayerGrab(pm, u, dt) {
  if (!pm || !pm.rig || pm.rig.ragdoll) return;
  const k = 1 - Math.exp(-20 * Math.min(dt, 0.05));
  const b = pm.rig.bones;
  /* Primero se inclina adentro a agarrar (u: 0..0.45), luego tira fuerte hacia atrás (u: 0.45..1) */
  const leanIn = u < 0.45 ? es_(u / 0.45) : (1 - es_((u - 0.45) / 0.55));
  const pullBack = u > 0.35 ? es_((u - 0.35) / 0.65) : 0;

  b.hips.position.y += ((0.84 - leanIn * 0.08 - pullBack * 0.04) - b.hips.position.y) * k;
  applyBoneRot(b.hips, 0.12 * leanIn - 0.08 * pullBack, 0, 0, k);
  applyBoneRot(b.spine, 0.42 * leanIn - 0.16 * pullBack, 0.12 * pullBack, 0, k);
  applyBoneRot(b.chest, 0.24 * leanIn - 0.12 * pullBack, 0.16 * pullBack, 0, k);
  applyBoneRot(b.neck, -0.18 * leanIn + 0.08 * pullBack, -0.10 * pullBack, 0, k);
  applyBoneRot(b.head, -0.14 * leanIn + 0.06 * pullBack, -0.08 * pullBack, 0, k);

  /* Ambos brazos extendidos agarrando el torso/hombros del conductor */
  const armReach = -1.62 * leanIn - 1.18 * pullBack;
  const elbowBend = -0.18 * leanIn - 1.05 * pullBack;
  applyBoneRot(b.upperArmL, armReach, 0.24, -0.10, k);
  applyBoneRot(b.lowerArmL, elbowBend, 0, 0, k);
  applyBoneRot(b.upperArmR, armReach, -0.24, 0.10, k);
  applyBoneRot(b.lowerArmR, elbowBend, 0, 0, k);

  /* Piernas flexionadas haciendo palanca */
  applyBoneRot(b.thighL, -0.42 - 0.14 * leanIn, 0, -0.08, k);
  applyBoneRot(b.shinL, 0.62 + 0.18 * leanIn, 0, 0, k);
  applyBoneRot(b.thighR, 0.26 - 0.10 * pullBack, 0, 0.08, k);
  applyBoneRot(b.shinR, 0.34 + 0.12 * pullBack, 0, 0, k);
}

function posePlayerThrow(pm, sideSign, u, dt) {
  if (!pm || !pm.rig || pm.rig.ragdoll) return;
  const k = 1 - Math.exp(-24 * Math.min(dt, 0.05));
  const b = pm.rig.bones;
  /* Gira el torso cargando impulso (u < 0.35), revolea hacia atrás (u: 0.35..0.65) y recupera (u > 0.65) */
  const wind = u < 0.35 ? es_(u / 0.35) : 0;
  const whip = u >= 0.35 && u < 0.72 ? es_((u - 0.35) / 0.25) : (u >= 0.72 ? 1 - es_((u - 0.72) / 0.28) : 0);
  const twist = (wind * -0.68 + whip * 0.92) * sideSign;

  b.hips.position.y += ((0.83 + whip * 0.04) - b.hips.position.y) * k;
  applyBoneRot(b.hips, -0.08 * whip, twist * 0.45, 0, k);
  applyBoneRot(b.spine, 0.14 * wind - 0.16 * whip, twist * 0.65, 0, k);
  applyBoneRot(b.chest, 0.10 * wind - 0.12 * whip, twist * 0.75, 0, k);
  applyBoneRot(b.neck, 0.04, -twist * 0.45, 0, k);
  applyBoneRot(b.head, 0.04, -twist * 0.35, 0, k);

  /* Ambos brazos empujan y sueltan al NPC con fuerza hacia atrás */
  const armX = lerp(-1.12, -1.78, whip) + wind * 0.18;
  const elbowX = lerp(-1.05, -0.14, whip);
  applyBoneRot(b.upperArmL, armX, 0.28 - whip * 0.45, -0.16 - whip * 0.12, k);
  applyBoneRot(b.lowerArmL, elbowX, 0, 0, k);
  applyBoneRot(b.upperArmR, armX, -0.28 + whip * 0.45, 0.16 + whip * 0.12, k);
  applyBoneRot(b.lowerArmR, elbowX, 0, 0, k);

  applyBoneRot(b.thighL, -0.35 + whip * 0.22, 0, -0.10, k);
  applyBoneRot(b.shinL, 0.48 - whip * 0.16, 0, 0, k);
  applyBoneRot(b.thighR, 0.28 - whip * 0.32, 0, 0.10, k);
  applyBoneRot(b.shinR, 0.36 - whip * 0.12, 0, 0, k);
}

function poseNpcFlail(npc, u, t, dt) {
  if (!npc || !npc.rig || npc.rig.ragdoll) return;
  const k = 1 - Math.exp(-22 * Math.min(dt, 0.05));
  const b = npc.rig.bones;
  const fl = Math.sin(t * 28);

  b.hips.position.y += (lerp(0.68, 0.88, es_(u)) - b.hips.position.y) * k;
  applyBoneRot(b.spine, -0.22 + 0.18 * fl, 0.24 * Math.cos(t * 20), 0.12 * fl, k);
  applyBoneRot(b.chest, -0.18, -0.22 * fl, 0, k);
  applyBoneRot(b.neck, 0.28, -0.25 * fl, 0, k);
  applyBoneRot(b.head, 0.22, 0.28 * Math.sin(t * 22), 0, k);

  /* Brazos al aire en pánico */
  applyBoneRot(b.upperArmL, -2.15 + 0.55 * fl, 0.2, -0.55 - 0.2 * fl, k);
  applyBoneRot(b.lowerArmL, -0.55 + 0.35 * Math.cos(t * 26), 0, 0, k);
  applyBoneRot(b.upperArmR, -2.15 - 0.55 * fl, -0.2, 0.55 + 0.2 * fl, k);
  applyBoneRot(b.lowerArmR, -0.55 - 0.35 * Math.cos(t * 26), 0, 0, k);

  /* Piernas saliendo del asiento y pataleando */
  const legOut = 1 - es_(u);
  applyBoneRot(b.thighL, -1.25 * legOut + 0.42 * fl, 0.08, -0.12, k);
  applyBoneRot(b.shinL, 1.1 * legOut + 0.35 * Math.max(0, -fl), 0, 0, k);
  applyBoneRot(b.thighR, -1.25 * legOut - 0.42 * fl, -0.08, 0.12, k);
  applyBoneRot(b.shinR, 1.1 * legOut + 0.35 * Math.max(0, fl), 0, 0, k);
}

/* Registra al conductor arrojado dentro de world.npcs para que colisiones, balas y huida funcionen naturalmente */
function registerEjectedDriver(npc, x, z, vx, vz, dn) {
  const npcs = GameState.world.npcs;
  for (let i = 0; i < npcs.length; i++) {
    if (npcs[i] && npcs[i].m === npc) {
      const existing = npcs[i];
      existing.x = x;
      existing.z = z;
      existing.vx = vx;
      existing.vz = vz;
      existing.dn = dn;
      existing._ejectedDriver = true;
      existing.fleeT = 0;
      existing.dead = 0;
      existing.arr = 0;
      return existing;
    }
  }
  const entry = {
    m: npc,
    x,
    z,
    vx,
    vz,
    dn,
    hp: 80,
    ax: 0,
    dir: 1,
    ph: 0,
    md: 2,
    mt: 6,
    th: 0,
    arr: 0,
    dead: 0,
    _ejectedDriver: true,
    fleeT: 0,
    _ragPrevVis: true
  };
  npcs.push(entry);
  return entry;
}

/* Inicia la secuencia completa de carjacking */
export function tryStartCarjack(v) {
  if (v && v._raceLocked) {
    entCtx._say('🏁 Ganale la carrera al dueño para quedarte con su ' + (v._raceCarLabel || 'auto'));
    return false;
  }
  if (_carjackCooldown > 0) return false;
  if (!canCarjackVehicle(v)) return false;

  const { P, runtime } = GameState;
  const pm = runtime.pm;
  if (!pm) return false;

  const info = getDriverSideInfo(v);
  const doorWorld = localToWorld(v, info.doorLx, info.doorLz, { x: 0, z: 0 });
  /* Verificar que el lado de la puerta no esté bloqueado contra una pared; si lo está, usar el lado opuesto */
  _probe.x = doorWorld.x;
  _probe.z = doorWorld.z;
  let useInfo = info;
  if (hit(_probe, 0.36) && !v.driverSide) {
    useInfo = Object.assign({}, info, {
      sideSign: -info.sideSign,
      doorLx: -info.doorLx,
      doorSide: v.type === 'bus' ? 'both' : (info.doorSide === 'fl' ? 'fr' : 'fl'),
      armSide: info.doorSide === 'fl' ? 'R' : 'L'
    });
  }

  /* Pausar IA de tráfico y evitar que el auto atropelle al jugador mientras se sube */
  v._hijackActive = true;
  v._hijackPaused = true;
  v._hitPlayerCd = 2.5;
  if (typeof v.setAiPaused === 'function') v.setAiPaused(true);

  P.doorAction = null;
  P.enteringVeh = null;
  P.vx = 0;
  P.vz = 0;
  P.vy = 0;
  P.pc = 0;

  const cs = Math.cos(v.a || 0);
  const sn = Math.sin(v.a || 0);
  const outX = cs * useInfo.sideSign;
  const outZ = -sn * useInfo.sideSign;
  const backX = -sn;
  const backZ = -cs;

  const npc = getNpcDriverMesh(v);
  const startDoorPos = localToWorld(v, useInfo.doorLx, useInfo.doorLz, { x: 0, z: 0 });

  P.carjack = {
    v,
    info: useInfo,
    phase: 'approach',
    t: 0,
    totalT: 0,
    startX: P.x,
    startY: P.y,
    startZ: P.z,
    startA: P.a,
    doorX: startDoorPos.x,
    doorY: onSlab(startDoorPos.x, startDoorPos.z),
    doorZ: startDoorPos.z,
    outX,
    outZ,
    backX,
    backZ,
    npc,
    npcReleased: false,
    npcEjected: false,
    npcEntry: null,
    npcStartPos: { x: 0, y: 0, z: 0 },
    npcGrabPos: { x: 0, y: 0, z: 0 },
    npcWindPos: { x: 0, y: 0, z: 0 },
    npcBaseScale: npc ? (npc.rig?.baseScale || PERSON_SCALE) : PERSON_SCALE,
    doorOpenedSfx: false,
    doorClosedSfx: false,
    crimeReported: false,
    hasCustomDoor: typeof v.setDoorOpen === 'function' || !!v.doorPivot,
    savedCur: P.cur,
    savedHold: P.hold
  };

  return true;
}

/* Detaches the NPC driver from the vehicle mesh preserving world transform */
function detachNpcDriver(cj) {
  const { v, npc } = cj;
  if (!npc || cj.npcReleased) return;
  cj.npcReleased = true;

  npc.updateMatrixWorld(true);
  npc.matrixWorld.decompose(_tmpPos, _tmpQuat, _tmpScale);
  WORLD_ROOT.add(npc);
  npc.position.copy(_tmpPos);
  npc.quaternion.copy(_tmpQuat);
  npc.scale.copy(_tmpScale);
  npc.visible = true;

  cj.npcStartPos.x = _tmpPos.x;
  cj.npcStartPos.y = _tmpPos.y;
  cj.npcStartPos.z = _tmpPos.z;
  cj.npcBaseScale = npc.rig?.baseScale || PERSON_SCALE;

  if (typeof v.releaseDriver === 'function') {
    v.releaseDriver();
  }
  v._driverReleased = true;
  if (v.driverNpc === npc) v.driverNpc = null;
  if (v.driverMesh === npc) v.driverMesh = null;

  setF(npc, 2);
  bubble(npc, 2);
}

/* Suelta al NPC hacia atrás y activa inmediatamente RagdollSystem con impulso uniforme + giro */
function launchNpcRagdoll(cj) {
  if (cj.npcEjected || !cj.npc) return;
  cj.npcEjected = true;
  const { npc, v, info, outX, outZ, backX, backZ } = cj;

  /* Dirección claramente hacia atrás (lejos de la puerta / detrás del jugador + hacia atrás del auto) */
  let tX = outX * 0.86 + backX * 0.51;
  let tZ = outZ * 0.86 + backZ * 0.51;
  const tLen = Math.hypot(tX, tZ) || 1;
  tX /= tLen;
  tZ /= tLen;

  /* Asegurar que el cuerpo salga libre de la puerta abierta antes de activar Verlet */
  const safeDist = Math.abs(info.doorLx) + 0.72;
  const relX = v.x + outX * safeDist + backX * 0.55;
  const relZ = v.z + outZ * safeDist + backZ * 0.55;
  const groundY = onSlab(relX, relZ);
  const relY = Math.max(npc.position.y, groundY + 0.16);

  npc.visible = true;
  npc.scale.setScalar(cj.npcBaseScale);
  npc.position.set(relX, relY, relZ);
  npc.rotation.set(0, Math.atan2(-tX, -tZ), 0);
  npc.updateMatrixWorld(true);

  const throwSpd = 8.4;
  const liftY = 3.7;
  const tumbleRate = 4.6;
  const yawSpin = info.sideSign * 1.9;
  const vx = tX * throwSpd;
  const vz = tZ * throwSpd;

  const entry = registerEjectedDriver(npc, relX, relZ, vx, vz, 3.8);
  cj.npcEntry = entry;

  setF(npc, 4);
  RagdollSystem.trigger(npc, {
    vx,
    vy: liftY,
    vz,
    /* Eje perpendicular horizontal para voltereta hacia atrás (head whips back along tX,tZ) */
    angVx: tZ * tumbleRate,
    angVy: yawSpin,
    angVz: -tX * tumbleRate,
    uniform: true,
    hitZone: 'chest',
    duration: 3.8,
    stayDown: false,
    onRecover: (_g, ex, ez) => {
      entry.x = ex;
      entry.z = ez;
      entry.vx = 0;
      entry.vz = 0;
      entry.dn = 0;
      entry.fleeT = 14.0;
      setF(npc, 2);
      bubble(npc, 2);
    }
  });

  /* Feedback sensorial: sacudida breve + polvo/chispas + reacción policial */
  GameState.fx.shake = Math.min(1, (GameState.fx.shake || 0) + 0.24);
  spawnSparks(relX, groundY + 0.85 * PERSON_SCALE, relZ, 12, 0xd8d2c5);
  GameState.hooks?.onCrash?.(5.2);

  if (!cj.crimeReported) {
    cj.crimeReported = true;
    reportCrime(1, 1, 'Robo de auto');
  }
}

/* Cancela de forma limpia el carjack (ej. daño letal / ragdoll / reset / auto destruido) */
export function cancelCarjack(snapPlayerBack = true) {
  const { P, runtime } = GameState;
  const cj = P.carjack;
  if (!cj) return;
  const { v, info, npc } = cj;
  P.carjack = null;
  _carjackCooldown = 0.45;

  if (v) {
    v._hijackActive = false;
    /* Si el NPC ya fue sacado, dejar el auto abandonado sin conductor en vez de reactivar IA fantasma */
    if (cj.npcReleased) {
      v.npcDriven = false;
      v._hijackPaused = false;
      if (typeof v.setAiPaused === 'function') v.setAiPaused(false);
    } else {
      v._hijackPaused = false;
      if (typeof v.setAiPaused === 'function') v.setAiPaused(false);
      /* Devolver al NPC sentado dentro del auto si todavía no salió */
      if (npc && v.m) {
        v.m.add(npc);
        npc.position.set(info.seatLx, info.seatLy, info.seatLz);
        npc.rotation.set(0, 0, 0);
        npc.scale.setScalar(info.driverScale);
        npc.visible = true;
        animateHumanoid(npc, 'sit_car', { steer: 0 }, 0.016);
      }
    }
    if (!isTwoWheel(v)) {
      setCarDoorProgress(v, info.doorSide, 0, false, false);
    }
  }

  /* Si el NPC ya fue sacado y todavía no se lanzó en ragdoll (ej. cancelación en fase 'grab'), lanzarlo para que no quede flotando */
  if (cj.npcReleased && !cj.npcEjected && npc) {
    launchNpcRagdoll(cj);
  }

  if (snapPlayerBack && runtime.pm && !RagdollSystem.isActive(runtime.pm)) {
    resetHumanoidPose(runtime.pm);
    runtime.pm.scale.setScalar(runtime.pm.rig?.baseScale || PERSON_SCALE);
    runtime.pm.position.set(P.x, onSlab(P.x, P.z), P.z);
    runtime.pm.rotation.set(0, P.a, 0);
  }
}

/* Actualiza por frame la secuencia de carjacking y la fuga post-ragdoll de conductores expulsados */
export function updateCarjack(dt) {
  if (_carjackCooldown > 0) _carjackCooldown = Math.max(0, _carjackCooldown - dt);

  const { G, P, SH, runtime } = GameState;
  const cj = P.carjack;
  if (!cj) return;

  const pm = runtime.pm;
  const { v, info } = cj;

  /* Abortar limpiamente si el contexto deja de ser válido */
  if (!pm || !v || v.destroyed || isFlipped(v) || G.paused || G.inside >= 0 || SH.open || GameState.fx.fainting || RagdollSystem.isActive(pm)) {
    cancelCarjack(false);
    return;
  }

  const simDt = Math.min(dt, 0.05);
  cj.t += simDt;
  cj.totalT += simDt;
  v._hitPlayerCd = 1.5;

  /* Frenado suave del vehículo en Fase 1 y detención firme en Fases 2–5 */
  if (cj.phase === 'approach') {
    const brakeK = Math.exp(-14 * simDt);
    v.vx = (v.vx || 0) * brakeK;
    v.vz = (v.vz || 0) * brakeK;
    v.v = (v.v || 0) * brakeK;
    if (Math.hypot(v.vx, v.vz) < 0.18) {
      v.vx = 0; v.vz = 0; v.v = 0;
    }
    v.yawVel = (v.yawVel || 0) * Math.exp(-18 * simDt);
    v.pitch = lerp(v.pitch || 0, Math.min(0.06, Math.hypot(v.vx, v.vz) * 0.012), 1 - Math.exp(-12 * simDt));
  } else {
    v.vx = 0; v.vz = 0; v.v = 0;
    v.yawVel = 0;
    v.pitch = (v.pitch || 0) * Math.exp(-10 * simDt);
  }

  /* Recalcular vectores mundiales del auto por si terminó de deslizar al frenar */
  const cs = Math.cos(v.a || 0);
  const sn = Math.sin(v.a || 0);
  cj.outX = cs * info.sideSign;
  cj.outZ = -sn * info.sideSign;
  cj.backX = -sn;
  cj.backZ = -cs;
  const dw = localToWorld(v, info.doorLx, info.doorLz, { x: 0, z: 0 });
  cj.doorX = dw.x;
  cj.doorZ = dw.z;
  cj.doorY = onSlab(dw.x, dw.z);
  const faceCarA = Math.atan2(-cj.outX, -cj.outZ);

  /* Neutralizar velocidad peatonal residual */
  P.vx = 0; P.vz = 0; P.vy = 0; P.pc = 0;

  if (cj.phase === 'approach') {
    const u = cl(cj.t / DUR_APPROACH, 0, 1);
    const k = es_(u);
    P.x = lerp(cj.startX, cj.doorX, k);
    P.z = lerp(cj.startZ, cj.doorZ, k);
    P.y = onSlab(P.x, P.z);
    P.a = lerpAngle(cj.startA, faceCarA, k);

    pm.visible = true;
    pm.scale.setScalar(pm.rig?.baseScale || PERSON_SCALE);
    pm.position.set(P.x, P.y, P.z);
    pm.rotation.set(0, P.a, 0);
    P.ph = (P.ph || 0) + simDt * 9.5;
    animateHumanoid(pm, 'run', { ph: P.ph, speed: 6.5, lockArmR: false }, simDt);

    if (u >= 1) {
      cj.phase = isTwoWheel(v) ? 'grab' : 'openDoor';
      cj.t = 0;
      if (cj.phase === 'openDoor') {
        setCarDoorProgress(v, info.doorSide, cj.hasCustomDoor ? 0 : 1, true, true);
        cj.doorOpenedSfx = true;
      }
    }
    return;
  }

  if (cj.phase === 'openDoor') {
    const u = cl(cj.t / DUR_OPEN_DOOR, 0, 1);
    const k = es_(u);
    P.x = cj.doorX;
    P.z = cj.doorZ;
    P.y = cj.doorY;
    P.a = lerpAngle(P.a, faceCarA, 1 - Math.exp(-16 * simDt));

    if (cj.hasCustomDoor) {
      setCarDoorProgress(v, info.doorSide, k, false, true);
    }

    pm.visible = true;
    pm.scale.setScalar(pm.rig?.baseScale || PERSON_SCALE);
    pm.position.set(P.x, P.y, P.z);
    pm.rotation.set(0, P.a, 0);
    posePlayerOpenDoor(pm, info.armSide, u, simDt);

    if (u >= 1) {
      if (cj.hasCustomDoor) setCarDoorProgress(v, info.doorSide, 1, false, true);
      cj.t = 0;
      if (cj.npc) {
        cj.phase = 'grab';
        detachNpcDriver(cj);
      } else {
        /* Edge case: el vehículo ya no tenía conductor -> entrar directamente */
        cj.phase = 'enter';
        cj.enterStartX = P.x;
        cj.enterStartY = P.y;
        cj.enterStartZ = P.z;
        cj.enterStartA = P.a;
        if (!isTwoWheel(v) && cj.hasCustomDoor) {
          setCarDoorProgress(v, info.doorSide, 1, false, false);
        }
      }
    }
    return;
  }

  if (cj.phase === 'grab') {
    if (!cj.npcReleased && cj.npc) detachNpcDriver(cj);
    const u = cl(cj.t / DUR_GRAB, 0, 1);
    const k = es_(u);

    P.x = cj.doorX;
    P.z = cj.doorZ;
    P.y = cj.doorY;
    P.a = lerpAngle(P.a, faceCarA, 1 - Math.exp(-16 * simDt));

    pm.visible = true;
    pm.scale.setScalar(pm.rig?.baseScale || PERSON_SCALE);
    pm.position.set(P.x, P.y, P.z);
    pm.rotation.set(0, P.a, 0);
    posePlayerGrab(pm, u, simDt);

    if (cj.npc) {
      /* Tirar del NPC hacia afuera a través de la puerta abierta hasta quedar frente al jugador */
      const pullX = v.x + cj.outX * (Math.abs(info.doorLx) - 0.12) + cj.backX * 0.15;
      const pullZ = v.z + cj.outZ * (Math.abs(info.doorLx) - 0.12) + cj.backZ * 0.15;
      const pullY = onSlab(pullX, pullZ) + 0.08;
      cj.npc.visible = true;
      cj.npc.position.set(
        lerp(cj.npcStartPos.x, pullX, k),
        lerp(cj.npcStartPos.y, pullY, k) + Math.sin(u * Math.PI) * 0.08,
        lerp(cj.npcStartPos.z, pullZ, k)
      );
      const tgtNpcA = Math.atan2(-cj.outX, -cj.outZ);
      cj.npc.rotation.set(0, lerpAngle(v.a, tgtNpcA, k), 0);
      cj.npc.scale.setScalar(lerp(info.driverScale, cj.npcBaseScale, k));
      poseNpcFlail(cj.npc, u, cj.totalT, simDt);
    }

    if (u >= 1) {
      cj.phase = 'throw';
      cj.t = 0;
      if (cj.npc) {
        cj.npcGrabPos.x = cj.npc.position.x;
        cj.npcGrabPos.y = cj.npc.position.y;
        cj.npcGrabPos.z = cj.npc.position.z;
        cj.npcWindPos.x = v.x + cj.outX * (Math.abs(info.doorLx) + 0.55) + cj.backX * 0.45;
        cj.npcWindPos.z = v.z + cj.outZ * (Math.abs(info.doorLx) + 0.55) + cj.backZ * 0.45;
        cj.npcWindPos.y = onSlab(cj.npcWindPos.x, cj.npcWindPos.z) + 0.22;
      }
    }
    return;
  }

  if (cj.phase === 'throw') {
    const u = cl(cj.t / DUR_THROW, 0, 1);

    /* El jugador gira ligeramente hacia atrás al arrojar al NPC */
    const throwYaw = Math.atan2(cj.outX * 0.85 + cj.backX * 0.52, cj.outZ * 0.85 + cj.backZ * 0.52);
    const lookT = u < 0.7 ? es_(u / 0.55) : (1 - es_((u - 0.7) / 0.3));
    P.x = cj.doorX;
    P.z = cj.doorZ;
    P.y = cj.doorY;
    P.a = lerpAngle(faceCarA, throwYaw, lookT * 0.85);

    pm.visible = true;
    pm.scale.setScalar(pm.rig?.baseScale || PERSON_SCALE);
    pm.position.set(P.x, P.y, P.z);
    pm.rotation.set(0, P.a, 0);
    posePlayerThrow(pm, info.sideSign, u, simDt);

    /* Arrastrar al NPC durante la carga y soltarlo al pico del movimiento */
    if (!cj.npcEjected && cj.npc) {
      const pullU = es_(cl(u / RELEASE_U, 0, 1));
      cj.npc.visible = true;
      cj.npc.position.set(
        lerp(cj.npcGrabPos.x, cj.npcWindPos.x, pullU),
        lerp(cj.npcGrabPos.y, cj.npcWindPos.y, pullU) + Math.sin(pullU * Math.PI) * 0.14,
        lerp(cj.npcGrabPos.z, cj.npcWindPos.z, pullU)
      );
      cj.npc.rotation.set(-0.25 * pullU, throwYaw + Math.PI, 0.18 * info.sideSign * pullU);
      cj.npc.scale.setScalar(cj.npcBaseScale);
      poseNpcFlail(cj.npc, 1, cj.totalT, simDt);

      if (u >= RELEASE_U) {
        launchNpcRagdoll(cj);
      }
    }

    if (u >= 1) {
      if (!cj.npcEjected && cj.npc) launchNpcRagdoll(cj);
      cj.phase = 'enter';
      cj.t = 0;
      cj.enterStartX = P.x;
      cj.enterStartY = P.y;
      cj.enterStartZ = P.z;
      cj.enterStartA = P.a;
      if (!isTwoWheel(v) && !cj.hasCustomDoor) {
        setCarDoorProgress(v, info.doorSide, 0, true, false);
        cj.doorClosedSfx = true;
      }
    }
    return;
  }

  if (cj.phase === 'enter') {
    const u = cl(cj.t / DUR_ENTER, 0, 1);
    const k = es_(u);
    const seatPose = getVehicleDriverSeatWorld(v, info, _seatPose);

    P.x = lerp(cj.enterStartX, seatPose.x, k);
    P.y = lerp(cj.enterStartY, seatPose.y, k);
    P.z = lerp(cj.enterStartZ, seatPose.z, k);
    P.a = lerpAngle(cj.enterStartA, v.a || 0, k);

    if (cj.hasCustomDoor && !isTwoWheel(v)) {
      /* Cerrar la puerta suavemente mientras el jugador se termina de sentar */
      const closeU = cl((u - 0.18) / 0.82, 0, 1);
      setCarDoorProgress(v, info.doorSide, 1 - es_(closeU), false, false);
      if (closeU > 0.72 && !cj.doorClosedSfx) {
        cj.doorClosedSfx = true;
        GameState.hooks?.onDoorClose?.(v.type || 'car');
      }
    }

    pm.visible = !(GameState.input.fp && u > 0.78);
    pm.position.set(P.x, P.y, P.z);
    pm.scale.setScalar(lerp(pm.rig?.baseScale || PERSON_SCALE, info.driverScale, k));
    pm.rotation.set(seatPose.pitch * k, P.a, seatPose.roll * k);
    if (isTwoWheel(v)) {
      animateHumanoid(pm, 'sit_moto', { steer: 0, sport: !!(v.isKamikaze || v.isDragon || v.isGsxr) }, simDt);
    } else {
      animateHumanoid(pm, 'clip', { clip: info.armSide === 'R' ? 'CarEnterR' : 'CarEnterL', t: u * 0.43 }, simDt);
    }

    if (u >= 1) {
      if (!isTwoWheel(v)) setCarDoorProgress(v, info.doorSide, 0, false, false);
      /* Transferencia definitiva al control del jugador */
      v.npcDriven = false;
      v._hijackActive = false;
      v._hijackPaused = false;
      if (typeof v.setAiPaused === 'function') v.setAiPaused(false);
      v._hitPlayerCd = 0;
      P.veh = v;
      P.x = v.x;
      P.z = v.z;
      P.y = v.y != null ? v.y : onSlab(v.x, v.z);
      P.a = v.a || 0;
      P.carjack = null;
      _carjackCooldown = CARJACK_COOLDOWN;

      if (!cj.crimeReported) {
        cj.crimeReported = true;
        reportCrime(1, 1, 'Robo de auto');
      }
      entCtx._say('🚗 ¡Robaste el ' + getVehicleDisplayName(v) + '!');
    }
  }
}

/* Fuga en pánico de conductores NPC expulsados tras levantarse del ragdoll */
export function stepEjectedDriver(n, dt) {
  const { P, world } = GameState;
  const wb = world && world.worldBounds;
  const minX = wb ? wb.minX + 6 : -188;
  const maxX = wb ? wb.maxX - 6 : 188;
  const minZ = wb ? wb.minZ + 6 : -188;
  const maxZ = wb ? wb.maxZ - 6 : 188;
  n.fleeT = Math.max(0, (n.fleeT || 0) - dt);
  let dx = n.x - P.x;
  let dz = n.z - P.z;
  const d = Math.hypot(dx, dz) || 1;
  dx /= d;
  dz /= d;
  const spd = 6.2;
  n.x = cl(n.x + dx * spd * dt, minX, maxX);
  n.z = cl(n.z + dz * spd * dt, minZ, maxZ);
  hit(n, 0.5);
  n.ph = (n.ph || 0) + dt * 10.5;
  n.m.rotation.x = 0;
  n.m.rotation.y = Math.atan2(dx, dz);
  n.m.position.set(n.x, onSlab(n.x, n.z), n.z);
  animateHumanoid(n.m, 'run', { ph: n.ph, speed: spd }, dt);
  if (n.fleeT <= 0) {
    n._ejectedDriver = false;
    n.ax = 0;
    n.dir = dx >= 0 ? 1 : -1;
    setF(n.m, 2);
  }
}
