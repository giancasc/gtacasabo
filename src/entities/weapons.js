/* ===== src/entities/weapons.js — Disparo, melee (puños/bate), ciclo de armas y animaciones de golpe ===== */
import { GUN, GameState, PERSON_SCALE, cl, es_ } from '../state.js';
import { onSlab } from '../world.js';
import { animateHumanoid, triggerWeaponRecoil } from '../humanoid.js';
import { RagdollSystem, testCapsuleVsHumanoid } from '../ragdoll.js';
import { firePlayerWeapon, updateCrosshairAim } from '../ballistics.js';
import {
  _batHandle, _batTip, _eFistCur, _eFistPrev, _enemyHitRes, _fistCur, _fistPrev, _idleParams,
  _meleeBestHit, _meleeCandHit, entCtx
} from './shared.js';
import { _muzzlePos, getWeaponMuzzleWorldPos, muzzleSprite, puff, spawnSparks } from './fx.js';
import { looseOfficers, reportCrime } from './police.js';
import { dmg, hitOfficer, hurt, ragdollPlayer, turHit } from './damage.js';
import { hurtZombie, summonPalancaDealer } from './zombies.js';
import {
  getRemotePlayersForCombat, notifyLocalMelee, notifyLocalShoot, reportHitRemotePlayer
} from '../multiplayer.js';

export function shoot() {
  const { G, P, input, runtime } = GameState;
  const g = GUN[P.cur];
  if (!g || runtime.dap || runtime.gcd > 0 || P.ragdollT > 0 || RagdollSystem.isActive(runtime.pm) || GameState.hooks?.isTuningOpen?.()) return false;

  const infiniteAmmo = G.inside === 10;
  if (!infiniteAmmo && P.ammo < 1) {
    if (entCtx._emptyGunCd <= 0) {
      entCtx._emptyGunCd = 0.45;
      GameState.hooks?.onEmptyGun?.();
      entCtx._say('Sin balas · comprá en la Armería');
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

  const fireRes = firePlayerWeapon(P.cur, _muzzlePos);
  if (fireRes && fireRes.aimDir) {
    notifyLocalShoot({
      cur: P.cur,
      ox: muzzleX, oy: muzzleY, oz: muzzleZ,
      dx: fireRes.aimDir.x, dy: fireRes.aimDir.y, dz: fireRes.aimDir.z,
      yaw: aimYaw
    });
  }

  /* Disparar resorte de recoil visual realista por arma */
  entCtx._recoilWeapon = P.cur;
  if (pm) triggerWeaponRecoil(pm, P.cur, !!input.aiming);

  /* Fogonazo en la punta exacta del cañón */
  muzzleSprite.position.set(muzzleX, muzzleY, muzzleZ);
  const flashScale = P.cur === 'esc' ? 1.55 : P.cur === 'smg' ? 0.34 : P.cur === 'ak' ? 0.42 : 0.92;
  muzzleSprite.scale.set(flashScale, flashScale, 1);
  if (muzzleSprite.material) muzzleSprite.material.opacity = (P.cur === 'smg' || P.cur === 'ak') ? 0.45 : 1.0;
  muzzleSprite.visible = true;
  entCtx.muzzleT = P.cur === 'esc' ? 0.065 : 0.04;
  if (P.cur === 'esc') {
    spawnSparks(muzzleX, muzzleY, muzzleZ, 8, 0xffcc44);
  }

  /* Audio diferenciado por arma */
  if (GameState.hooks?.onShoot) GameState.hooks.onShoot(P.cur);
  else entCtx._snd(P.cur === 'esc' ? 'shotgun' : P.cur === 'ak' ? 'ak' : P.cur === 'smg' ? 'smg' : 'shot');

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

  /* 3c. Jugadores remotos en Multijugador (PvP cuerpo a cuerpo) */
  const remotes = getRemotePlayersForCombat();
  for (let i = 0; i < remotes.length; i++) {
    const rp = remotes[i];
    if (!rp || !rp.m || !rp.m.visible) continue;
    tryHumanoid('remotePlayer', rp, null, rp.m, rp.x, rp.z);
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
    entCtx._snd('forceDoor');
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
    entCtx._snd('punch');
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
  } else if (_meleeBestHit.kind === 'remotePlayer') {
    const rp = _meleeBestHit.ref;
    if (rp && rp.id) {
      reportHitRemotePlayer(rp.id, {
        dmg: Math.round(dmgAmt * 0.65),
        weapon: isBat ? 'bate' : 'fist',
        head: zone === 'head',
        fx: dirX / dLen,
        fy: 0.25,
        fz: dirZ / dLen
      });
    }
  }

  /* Audio, hitstop, shake y chispas en el punto exacto 3D donde el puño/bate tocó el hueso */
  if (isBat) {
    if (GameState.hooks?.onBatHit) GameState.hooks.onBatHit();
    else entCtx._snd('punch');
    GameState.fx.hitstop = Math.max(GameState.fx.hitstop || 0, 0.060);
    GameState.fx.shake = Math.min(1, (GameState.fx.shake || 0) + 0.26);
    spawnSparks(_meleeBestHit.pointX, _meleeBestHit.pointY, _meleeBestHit.pointZ, 10, 0xffe066);
  } else if (isUppercut) {
    if (GameState.hooks?.onUppercutHit) GameState.hooks.onUppercutHit();
    else entCtx._snd('punch');
    GameState.fx.hitstop = Math.max(GameState.fx.hitstop || 0, 0.068);
    GameState.fx.shake = Math.min(1, (GameState.fx.shake || 0) + 0.28);
    spawnSparks(_meleeBestHit.pointX, _meleeBestHit.pointY, _meleeBestHit.pointZ, 12, 0xffca58);
  } else {
    entCtx._snd('punch');
    GameState.fx.hitstop = Math.max(GameState.fx.hitstop || 0, 0.045);
    GameState.fx.shake = Math.min(1, (GameState.fx.shake || 0) + 0.14);
    spawnSparks(_meleeBestHit.pointX, _meleeBestHit.pointY, _meleeBestHit.pointZ, 6, 0xffffff);
  }
}

/* Barrido físico 3D del puño de enemigos (Policías, Turros, El Reja) contra el esqueleto del jugador */
export function stepEnemyFistHit(stateObj, mesh, u, side, force, vy, dur, dmgAmt, sayMsg) {
  const { G, P, SH, SEAT, runtime } = GameState;
  const pm = runtime.pm;
  if (!pm || !mesh || !mesh.rig || P.veh || P.passenger || G.busy || SH.open || SEAT.on) return false;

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
  entCtx._snd('punch');
  GameState.fx.hitstop = Math.max(GameState.fx.hitstop || 0, 0.042);
  GameState.fx.shake = Math.min(1, (GameState.fx.shake || 0) + 0.16);
  spawnSparks(_enemyHitRes.pointX, _enemyHitRes.pointY, _enemyHitRes.pointZ, 6, 0xffd54a);
  if (sayMsg) entCtx._say(sayMsg);
  return true;
}

export function punch() {
  const { G, P, SH, input, runtime } = GameState;
  if (G.paused || G.busy || runtime.mOpen || runtime.dap || P.veh || P.passenger || SH.open || GameState.hooks?.isTuningOpen?.()) return;
  if (P.ragdollT > 0 || RagdollSystem.isActive(runtime.pm)) return;
  if (P.hold === 'palanca') {
    if (!(P.inv.palanca > 0)) { P.hold = 'fist'; return; }
    if (G.inside === 10) {
      entCtx._say('Ya estás en el otro plano');
      return;
    }
    if (runtime.palancaSmokeT > 0) return;
    P.inv.palanca--;
    runtime.palancaSmokeT = 0.85;
    entCtx._snd('click');
    entCtx._say('🚬 Fumando Palanca...');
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
  notifyLocalMelee(isBat ? 'bat' : 'fist', P._meleeSide);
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
    entCtx._say('🎒 Sin armas');
    return;
  }
  const idx = l.indexOf(P.hold);
  const n = l[(idx + 1) % l.length];
  P.hold = n;
  P.cur = GUN[n] ? n : null;
  runtime.eqT = 0.4;
  if (GameState.hooks?.onClick) GameState.hooks.onClick();
  else entCtx._snd('click');
  entCtx._say('🎒 ' + ({ fist: 'Puños', bate: 'Bate', palanca: '🚬 Palanca' }[n] || GUN[n].n));
}

/* ---------- Animaciones ---------- */
export function idle(g, dt, noArm, lockArmL = false, lockArmR = false) {
  if (!g || !g.rig || RagdollSystem.isActive(g)) return;
  _idleParams.noArm = noArm;
  _idleParams.lockArmL = !!lockArmL;
  _idleParams.lockArmR = !!lockArmR;
  _idleParams.onPuff = GameState.O.perf ? null : puff;
  animateHumanoid(g, 'idle', _idleParams, dt);
}

export function punchAnim(dt) {
  const { P, SEAT, input, runtime } = GameState;
  const pm = runtime.pm;
  if (!pm || P.cur || P.veh || P.passenger || SEAT.on || !(P.pc > 0) || RagdollSystem.isActive(pm)) {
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
