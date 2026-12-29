/* ===== src/entities/update.js — updateEntities: loop por frame de entidades ===== */
import { GUN, GameState, O, PERSON_SCALE, P_, SCRATCH, SZ0, after, cl, isMatchDay, pick } from '../state.js';
import { BlobShadows, FrustumCull, R, W2 } from '../graphics.js';
import { onSlab, out, worldRefs } from '../world.js';
import { hit } from '../physics.js';
import { animateHumanoid, applyBoxingGuard, applyBusHailPose, applyWeaponAim, resetShoulderPositions, resetWeaponRecoil, stepWeaponRecoil } from '../humanoid.js';
import { RagdollSystem } from '../ragdoll.js';
import { updateBallistics, updateCrosshairAim } from '../ballistics.js';
import {
  AK_FP_CAM_Z, AK_FP_SIGHT_Y, AK_SLOT_BASE_POS, AK_SLOT_BASE_QUAT, SIDEWALK_OFFS, _akAdsLocalPos,
  _akAdsLocalQuat, _akBasis, _akGunInv, _akGunWorldQuat, _akWorldPos, _akWorldQuat, _akWorldUp,
  _akXAxis, _akYAxis, _akZAxis, _idleParams, _punchParams, _runParams, _walkParams, animStep, entCtx
} from './shared.js';
import {
  MAX_RED_FX, MAX_SPARKS, NPC_CRASH_SPARK_COL, RED_LIFE, RED_POS, RED_VEL, SL, SM, SP_LIFE, SP_POS,
  SP_VEL, _muzzlePos, getWeaponMuzzleWorldPos, muzzleSprite, puff, redGeo, redPts, releaseCash,
  releaseTracer, smg, smp, spGeo, spPts, spawnSparks
} from './fx.js';
import { clearWanted, crime, reportCrime } from './police.js';
import { hurt, ragdollPlayer, stopPlayerRagdoll } from './damage.js';
import { isLeatherBagGrabActive, updateLeatherBags } from './leatherBag.js';
import { pickupMansionDoorKey, updatePalancaDealer, updateZombiePlane } from './zombies.js';
import { updateArmory } from './armory.js';
import { stepCompanion, stepDap } from './companion.js';
import { stepAnuelNpc } from './anuelNpc.js';
import { isNpcOnCall, stepNpcCalls } from './npcCall.js';
import { idle, punchAnim, shoot, stepEnemyFistHit } from './weapons.js';
import { catTick, fwTick, mood, stadTick, thief, turTick } from './npcs.js';
import { stepNpcBmx, stepTrafficVehicles } from './traffic.js';
import { stepBusSystem } from './busSystem.js';
import { updateFpArms } from './fpArms.js';
import { cancelCarjack, stepEjectedDriver, updateCarjack } from './carjack.js';
import { updateVehicleLights } from './vehicleLights.js';

GameState.hooks = GameState.hooks || {};
GameState.hooks.cancelCarjack = cancelCarjack;

/* ---------- Update por frame (0 alocaciones por frame) ---------- */
export function updateEntities(dt) {
  entCtx._entFrame++;
  const { G, P, SH, SEAT, MV, input, runtime, world, time } = GameState;
  const fx = GameState.fx || (GameState.fx = {});
  const pm = runtime.pm;
  const v = P.veh;
  const isRidingPass = !!(P.passenger && (P.passenger.phase === 'seated' || P.passenger.phase === 'exitOpenDoor'));
  const sit = !!((v || isRidingPass || P.busRide) && !SH.open);
  const out2 = G.inside < 0;
  const perf = !!GameState.O.perf;

  /* Decaimiento de flash de daño y cooldown de arma vacía */
  if (fx.dmgFlash > 0) fx.dmgFlash = Math.max(0, fx.dmgFlash - dt * 2.2);
  if (entCtx._emptyGunCd > 0) entCtx._emptyGunCd = Math.max(0, entCtx._emptyGunCd - dt);

  /* Fogonazo breve */
  if (entCtx.muzzleT > 0) {
    entCtx.muzzleT -= dt;
    if (entCtx.muzzleT <= 0) {
      muzzleSprite.visible = false;
    } else if (P.cur) {
      getWeaponMuzzleWorldPos(_muzzlePos, Math.sin(P.a), Math.cos(P.a));
      muzzleSprite.position.copy(_muzzlePos);
    }
  }

  /* Chispas / partículas de impacto y derrape (actualizan incluso en hitstop) */
  if (entCtx.sparksHadActive) {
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
    entCtx.sparksHadActive = anySpark;
    spPts.visible = anySpark;
  }

  if (entCtx.redHadActive) {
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
    entCtx.redHadActive = anyRed;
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
  const gunReady = !!P.cur && !P.veh && !P.passenger && !P.busRide && !P.carjack && !SH.open && !G.busy && !runtime.mOpen && !GameState.hooks?.isOffroadConfrontationActive?.();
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
          entCtx._snd('alarm');
          entCtx._snd('hydraulic');
          entCtx._say('🚨 ¡Asalto a la concesionaria! La recepcionista levantó las manos y bajó los 4 cilindros.');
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
    entCtx._sms('Club Nacional', '⚽ Hoy es el clásico: Nacional vs Peñarol a las 17:00. Entrada $1000.');
  }
  if (isMatchDay() && !MV.done && time.T >= 18.5) {
    MV.done = 1;
    if (MV.nn !== MV.np) {
      runtime.fw = { team: MV.nn > MV.np ? 'na' : 'pe', day: time.dayN };
      entCtx._sms('Resultado', 'Final: Nacional ' + MV.nn + ' - ' + MV.np + ' Peñarol. ' + (MV.nn > MV.np ? '¡Gana Nacional!' : '¡Gana Peñarol!'));
    } else {
      entCtx._sms('Resultado', 'Final: empate ' + MV.nn + ' a ' + MV.np);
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
    entCtx._say('🖤 ¡Arrancaste la Black SUV en Los Diablos Custom!');
  }
  if (runtime.ev && P.veh === runtime.ev && !runtime.ev.seen) {
    runtime.ev.seen = 1;
    entCtx._say('⚡ ¡Arrancaste el Superauto Eléctrico!');
  }

  /* Crimen, Wanted y policía */
  crime(dt);

  /* Trazadores (pool) */
  const TR = world.TR;
  for (let i = TR.length - 1; i >= 0; i--) {
    TR[i].t -= dt;
    if (TR[i].t < 0) { releaseTracer(TR[i].m); TR.splice(i, 1); }
  }

  /* Peatones + ragdoll + emociones + atropellos con hitstop (solo en la autoridad de mundo en MP) */
  const isAuth = GameState.hooks?.isWorldAuthority ? GameState.hooks.isWorldAuthority() : true;
  const npcs = world.npcs;
  const maxNpcD = perf ? 78 : 130;
  const maxNpcD2 = maxNpcD * maxNpcD;
  for (let i = 0; i < npcs.length; i++) {
    if (!isAuth) break;
    const n = npcs[i];
    if (runtime.dap?.npc === n || runtime.companion === n || isNpcOnCall(n) || n._offroadControlled || n._introControlled || n._anuelNpc) continue;
    if (n.raceRival) {
      if (n.raceActive || (n.raceWon && !n.m.visible)) {
        if (n.m.visible) n.m.visible = false;
        if (n.lb && n.lb.visible) n.lb.visible = false;
        continue;
      }
    }
    if ((n._gianNpc || n._alexandroNpc || n._deiongressNpc || n._portugalNpc) && (n._inInterior != null ? n._inInterior : -1) !== G.inside) {
      if (n.m.visible) n.m.visible = false;
      if (n.lb && n.lb.visible) n.lb.visible = false;
      continue;
    }
    const g = onSlab(n.x, n.z);
    const dxN = n.x - P.x, dzN = n.z - P.z;
    const dSq = dxN * dxN + dzN * dzN;
    const nVis = (n.arr > 0 || (n._mansionBoss && n.dead && GameState.mansion.hasDoorKey))
      ? false
      : ((n._ejectedDriver && RagdollSystem.isActive(n.m)) || (dSq < maxNpcD2 && (dSq < 400 || FrustumCull.intersects(n.x, g + 1.0, n.z, 1.4))));
    if (n.m.visible !== nVis) n.m.visible = nVis;
    const step = nVis ? animStep(i, dSq, perf) : 0;

    if (n.dn > 0 || RagdollSystem.isActive(n.m)) {
      if (!n.dead) n.dn = Math.max(0, n.dn - dt);
      if (RagdollSystem.isActive(n.m)) {
        const pPos = RagdollSystem.getPelvisPos(n.m);
        if (n._terminalWaiter || n._gianNpc || n._alexandroNpc || n._deiongressNpc || n._portugalNpc) {
          n.x = pPos.x;
          n.z = pPos.z;
        } else {
          const wb = world.worldBounds;
          const minX = wb ? wb.minX + 6 : -188;
          const maxX = wb ? wb.maxX - 6 : 188;
          const minZ = wb ? wb.minZ + 6 : -188;
          const maxZ = wb ? wb.maxZ - 6 : 188;
          n.x = cl(pPos.x, minX, maxX);
          n.z = cl(pPos.z, minZ, maxZ);
        }
      }
      if ((n._mansionBoss && n.dead && n.lb) || ((n._gianNpc || n._alexandroNpc || n._deiongressNpc || n._portugalNpc) && n.lb)) n.lb.visible = false;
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
      if (n.aggro && !P.veh && !P.passenger && out2 && dp < 28) {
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
    } else if (n._terminalWaiter || n._gianNpc || n._alexandroNpc || n._deiongressNpc || n._portugalNpc) {
      n.m.rotation.x = 0;
      let moving = false;
      if (n._gianNpc || n._alexandroNpc || n._deiongressNpc || n._portugalNpc) {
        if ((n.pauseT || 0) > 0) {
          n.pauseT = Math.max(0, n.pauseT - dt);
          n.m.rotation.y = n.face || 0;
        } else {
          const targetX = n.hx + (n.dir || 1) * n.pace;
          const dxW = targetX - n.x;
          const dzW = n.hz - n.z;
          const distW = Math.hypot(dxW, dzW);
          if (distW > 0.08) {
            const stepLen = Math.min(distW, 1.35 * dt);
            n.x += (dxW / distW) * stepLen;
            n.z += (dzW / distW) * stepLen;
            hit(n, 0.5);
            n.ph += dt * 5.2;
            n.m.rotation.y = Math.atan2(dxW, dzW);
            moving = true;
          } else {
            n.dir = -(n.dir || 1);
            n.pauseT = 1.8;
            n.m.rotation.y = n.face || 0;
          }
        }
      } else if (n.pace > 0.2) {
        n.ph += dt * 3.8;
        const targetX = n.hx + Math.sin(n.ph * 0.28) * n.pace;
        const dxW = targetX - n.x;
        if (Math.abs(dxW) > 0.04) {
          n.x += Math.sign(dxW) * Math.min(Math.abs(dxW), 1.05 * dt);
          n.m.rotation.y = dxW > 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
          moving = true;
        } else {
          n.m.rotation.y = n.face || 0;
        }
      } else {
        n.m.rotation.y = n.face || 0;
      }
      const nBg = onSlab(n.x, n.z);
      n.m.position.set(n.x, nBg, n.z);
      if (n.lb) {
        n.lb.position.set(n.x, nBg + 2.4 * PERSON_SCALE, n.z);
        n.lb.visible = nVis && dSq < 2500;
      }
      if (step) {
        if (moving) {
          _walkParams.ph = n.ph; _walkParams.speed = (n._gianNpc || n._alexandroNpc || n._portugalNpc) ? 1.35 : 1.2; _walkParams.lockArmR = false;
          animateHumanoid(n.m, 'walk', _walkParams, dt * step);
        } else {
          _idleParams.noArm = false; _idleParams.lockArmR = false; _idleParams.onPuff = null;
          animateHumanoid(n.m, 'idle', _idleParams, dt * step);
        }
      }
    } else if (n.raceRival) {
      n.m.rotation.x = 0;
      if (!n.raceWon && !n.raceActive) {
        const hx = n.raceHomeX != null ? n.raceHomeX : n.x;
        const hz = n.raceHomeZ != null ? n.raceHomeZ : n.z;
        n.x = hx;
        n.z = hz;
        const targetA = dSq < 100
          ? Math.atan2(P.x - n.x, P.z - n.z)
          : (n.raceHomeA != null ? n.raceHomeA : (n.m.rotation.y || 0));
        const curA = n.m.rotation.y || 0;
        const da = Math.atan2(Math.sin(targetA - curA), Math.cos(targetA - curA));
        n.m.rotation.y = curA + da * (1 - Math.exp(-6 * dt));
        if (n._raceSayCd > 0) n._raceSayCd = Math.max(0, n._raceSayCd - dt);
        const playerSlowOrFoot = !v || Math.hypot(v.vx || 0, v.vz || 0) < 4.5;
        if (out2 && playerSlowOrFoot && !n.dead && n.hp > 0 && !SH.open && !G.busy && !runtime.mOpen && !runtime.dap && dSq < 56.25 && !(n._raceSayCd > 0)) {
          n._raceSayCd = 12;
          entCtx._say('💬 Eu, si me ganás en esta carrera te regalo mi ' + (n.raceCarLabel || 'auto') + ' (acercate y dale DAP)');
        }
      }
      const rBg = onSlab(n.x, n.z);
      n.m.position.set(n.x, rBg, n.z);
      if (n.lb) {
        n.lb.position.set(n.x, rBg + 2.4 * PERSON_SCALE, n.z);
        n.lb.visible = nVis && dSq < 2500;
      }
      if (step) {
        _idleParams.noArm = false; _idleParams.lockArmR = false; _idleParams.onPuff = null;
        animateHumanoid(n.m, 'idle', _idleParams, dt * step);
      }
    } else if (n._ejectedDriver && (n.fleeT || 0) > 0) {
      stepEjectedDriver(n, dt);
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
    if (((entCtx._entFrame + i) & 3) === 0 && (!perf || dSq < 625)) {
      mood(n, dt * 4);
    }
  }

  /* Brazos, idle y equipamiento del jugador (fricción normalizada por dt) */
  const inDap = !!runtime.dap;
  const inCarjack = !!P.carjack;
  if (pm) {
    const pRag = RagdollSystem.isActive(pm);
    const showGun = !!P.cur && !sit && !pRag && !inDap && !inCarjack;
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
    if (!sit && !SEAT.on && !pRag && !P.enteringVeh && !P.passenger && !P.busRide && !inDap && !inCarjack && !GameState.hooks?.isOffroadConfrontationActive?.() && !(GameState.intro && GameState.intro.active)) {
      const movingNow = mvg || Math.hypot(P.vx || 0, P.vz || 0) > 0.35;
      // Auto-bajar brazo derecho si corre, saca arma, golpea o entra en algún estado incompatible
      if (P.hailingBus && (P.cur || P.pc > 0 || runtime.phO || (input.run && movingNow) || G.inside >= 0)) {
        P.hailingBus = false;
      }
      P.hailArmT = cl((P.hailArmT || 0) + (P.hailingBus ? dt * 6.5 : -dt * 6.5), 0, 1);
      const hailLockL = !!(P.hailingBus || P.hailArmT > 0.01);
      const wantAimPose = !!(P.cur && input.aiming && !SH.open && !G.busy && !runtime.mOpen && !runtime.phO);
      entCtx._aimPoseT += ((wantAimPose ? 1 : 0) - entCtx._aimPoseT) * (1 - Math.exp(-13 * dt));
      if (entCtx._aimPoseT < 1e-4) entCtx._aimPoseT = 0;
      if (entCtx._hipFireT > 0) entCtx._hipFireT = Math.max(0, entCtx._hipFireT - dt);
      if (P.cur && entCtx._recoilWeapon !== P.cur) {
        entCtx._hipFireT = 0;
      }
      const hasAmmoOrInf = G.inside === 10 || P.ammo > 0;
      const wantReadyPose = !!(
        P.cur &&
        (wantAimPose || input.fp || entCtx._hipFireT > 0 || (input.firing && hasAmmoOrInf)) &&
        !SH.open && !G.busy && !runtime.mOpen && !runtime.phO
      );
      const readyRate = wantReadyPose ? 18 : 7.5;
      entCtx._readyPoseT += ((wantReadyPose ? 1 : 0) - entCtx._readyPoseT) * (1 - Math.exp(-readyRate * dt));
      if (entCtx._readyPoseT < 1e-4) entCtx._readyPoseT = 0;
      runtime.weaponReadyT = entCtx._readyPoseT;
      const isLongGun = P.cur === 'esc' || P.cur === 'ak';
      const lockL = isLongGun || (!!P.cur && (wantReadyPose || entCtx._readyPoseT > 0.05)) || hailLockL;
      const lockR = !!(
        isLongGun ||
        ((P.cur === 'pist' || P.cur === 'smg') && (wantAimPose || entCtx._aimPoseT > 0.02)) ||
        runtime.eqT > 0 || runtime.phO || P.pc > 0 || runtime.palancaSmokeT > 0
      );
      if (!mvg && P.pc <= 0 && !(P._landT > 0) && !(P._pivotT > 0) && Math.hypot(P.vx || 0, P.vz || 0) <= 0.25 && P.y <= onSlab(P.x, P.z, P.y) + 0.08) {
        idle(pm, dt, false, lockL, lockR);
      } else if (Math.abs(P._turnAnim || 0) < 0.05 && !(P._pivotT > 0)) {
        pm.hg.rotation.y *= Math.exp(-13 * dt);
      }
      const b = pm.rig.bones;
      if (P.cur) {
        const aT = entCtx._aimPoseT;
        const rT = Math.max(entCtx._readyPoseT, aT);
        const aimPitch = (input.fp || aT > 0.01 || input.firing || entCtx._hipFireT > 0 || P.pc > 0) ? cl(input.camPitch || 0, -0.59, 0.66) : 0;
        const appliedBlenderAim = applyWeaponAim(pm, P.cur, {
          aimT: aT,
          readyT: rT,
          pitch: aimPitch,
          time: time.elapsed || 0,
          isMoving: movingNow,
          hipPitch: (input.fp || input.firing || entCtx._hipFireT > 0) ? 1.0 : 0.0,
          fp: !!input.fp
        }, dt);
        if (!appliedBlenderAim) {
          /* Fallback procedural breve mientras carga weapon_aim_anims.glb */
          const lr = (a, b_) => a + (b_ - a) * aT;
          const lrel = (rel, hip) => rel + (hip - rel) * rT;
          if (P.cur === 'esc' || P.cur === 'ak') {
            const fpAk = !!(input.fp && P.cur === 'ak');
            b.upperArmL.rotation.set(lr(lrel(-0.14, -0.82), fpAk ? -0.76 : -0.62) - aimPitch * (fpAk ? 0.90 : 0.85) * rT, lr(lrel(1.06, 0.14), fpAk ? 0.24 : 0.0), lr(lrel(-0.14, -0.08), fpAk ? -0.22 : 0.02));
            b.lowerArmL.rotation.set(lr(lrel(-0.98, -0.76), -1.76), 0, lr(0, 0.02));
            b.handL.rotation.set(lr(lrel(-0.16, 0), 0.81), lrel(-0.46, 0) * (1 - aT), lr(lrel(0.16, 0), -0.16));
            b.upperArmR.rotation.set(lr(lrel(-0.32, -1.18), fpAk ? -1.52 : -1.38) - aimPitch * (fpAk ? 0.90 : 0.85) * rT, lr(lrel(-0.32, -0.62), 0.0), lr(lrel(0.10, 0.16), fpAk ? -0.58 : -0.64));
            b.lowerArmR.rotation.set(lr(lrel(-0.85, -0.34), -0.26), lr(lrel(0, -0.28), 0), lr(0, -0.26));
            b.handR.rotation.set(lrel(0.14, 0) * (1 - aT), lrel(0.12, 0) * (1 - aT), lrel(0.06, 0) * (1 - aT));
          } else if (P.cur === 'smg') {
            const baseYaw = input.fp ? 0.14 : 0.04;
            b.upperArmL.rotation.set(lr(lrel(-0.10, -1.42), -0.58) - aimPitch * 0.90 * rT, lr(lrel(0.06, baseYaw), 0.0), lr(lrel(-0.12, 0), 0.04));
            b.lowerArmL.rotation.set(lr(lrel(-0.28, -0.18), -1.78), 0, lr(0, 0.04));
            b.handL.rotation.set(lr(lrel(-0.14, 0), 0.79), 0, lr(lrel(-0.06, 0), -0.06));
          } else {
            const baseYaw = input.fp ? 0.14 : 0.04;
            b.upperArmL.rotation.set(lr(lrel(-0.08, -1.42), -0.82) - aimPitch * 0.90 * rT, lr(lrel(0.04, baseYaw), 0.0), lr(lrel(-0.09, 0), 0.05));
            b.lowerArmL.rotation.set(lr(lrel(-0.26, -0.18), -1.32), 0, lr(0, 0.05));
            b.handL.rotation.set(lr(lrel(-0.18, 0), 0.57), 0, lr(lrel(-0.04, 0), -0.08));
          }
          if (aT > 0) {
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
        }
        if (entCtx._recoilWeapon !== P.cur) {
          resetWeaponRecoil(pm);
          entCtx._recoilWeapon = P.cur;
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
        resetShoulderPositions(pm, dt);
        entCtx._recoilWeapon = null;
        entCtx._readyPoseT = 0;
        entCtx._hipFireT = 0;
        runtime.weaponReadyT = 0;
        const wantGuard = !!(P.hold === 'fist' && input.aiming && !(P.pc > 0) && !SH.open && !G.busy && !runtime.mOpen && !runtime.phO && !(runtime.eqT > 0));
        entCtx._guardPoseT += ((wantGuard ? 1 : 0) - entCtx._guardPoseT) * (1 - Math.exp(-16 * dt));
        if (entCtx._guardPoseT < 1e-4) entCtx._guardPoseT = 0;
        if (entCtx._guardPoseT > 0 && !(P.pc > 0)) {
          applyBoxingGuard(pm, entCtx._guardPoseT, input.camPitch || 0, time.elapsed || 0, movingNow);
        }
        const headResetK = Math.exp(-14 * dt);
        if (Math.abs(b.neck.rotation.z) > 1e-4) b.neck.rotation.z *= headResetK;
        if (Math.abs(b.head.rotation.z) > 1e-4) b.head.rotation.z *= headResetK;
      }
      if (P.hailArmT > 0.001 && !P.cur && !pRag) {
        applyBusHailPose(pm, P.hailArmT);
      }
    } else {
      P.hailingBus = false;
      P.hailArmT = 0;
      resetWeaponRecoil(pm);
      resetShoulderPositions(pm, dt);
      entCtx._recoilWeapon = null;
      entCtx._aimPoseT = 0;
      entCtx._readyPoseT = 0;
      entCtx._hipFireT = 0;
      runtime.weaponReadyT = 0;
      entCtx._guardPoseT = 0;
    }
    const grabbingBagNow = isLeatherBagGrabActive();
    if (runtime.batM) runtime.batM.visible = P.hold === 'bate' && !sit && !pRag && !inDap && !inCarjack && !grabbingBagNow;
    if (runtime.palancaM) runtime.palancaM.visible = (P.hold === 'palanca' || runtime.palancaSmokeT > 0) && !sit && !pRag && !inDap && !inCarjack && !grabbingBagNow;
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
            GameState.hooks?.cancelPassengerImmediate?.(false);
            GameState.hooks?.cancelBusRideImmediate?.(false);
            P.hailingBus = false;
            P.hailArmT = 0;
            if (P.veh) {
              if (GameState.hooks?.forceDetachPlayerVehicle) {
                GameState.hooks.forceDetachPlayerVehicle();
              } else {
                P.veh.v = 0;
                P.veh.wl = 0;
                P.veh = null;
              }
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
            entCtx._say('😶‍🌫️ Te desmayaste... apareciste en otro plano');
          });
        }
      }
    }
    if (runtime.eqT > 0) {
      runtime.eqT -= dt;
      if (!sit && !pRag && !inDap) {
        const eqArm = P.cur ? pm.rig.bones.upperArmL : pm.rig.bones.upperArmR;
        const eqFore = P.cur ? pm.rig.bones.lowerArmL : pm.rig.bones.lowerArmR;
        eqArm.rotation.x = -2.2 * Math.sin(Math.PI * (1 - runtime.eqT / 0.4));
        eqFore.rotation.x = -0.4;
      }
    }
    if (!inDap && !inCarjack) punchAnim(dt);
  }
  if (P.enteringVeh && P.enteringVeh.v && P.enteringVeh.v._raceLocked) {
    const lv = P.enteringVeh.v;
    P.enteringVeh = null;
    const nowT = time.elapsed || 0;
    if (!lv._raceLockSayT || nowT - lv._raceLockSayT > 1.8) {
      lv._raceLockSayT = nowT;
      entCtx._say('🏁 Ganale la carrera al dueño para quedarte con su ' + (lv._raceCarLabel || 'auto'));
    }
  }
  updateCarjack(dt);
  stepDap(dt);
  stepAnuelNpc(dt);
  stepCompanion(dt);
  stepNpcCalls(dt);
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
      entCtx._say('+$' + c.v);
    }
  }

  /* Bolsos de cuero soltados por turros */
  updateLeatherBags(dt);

  /* Tráfico NPC recorriendo el mapa (Peugeot, Honda Acty, civiles) + BMX NPC en Explanada/Plaza */
  if (isAuth && !(GameState.intro && GameState.intro.active)) {
    stepTrafficVehicles(dt);
    stepBusSystem(dt);
    if (runtime.npcBmx) stepNpcBmx(runtime.npcBmx, dt);
  }

  /* Exterior: gatos, turros, humo */
  if (out2) {
    if (isAuth) {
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
        if (d < 5 && !tr_.said) { tr_.said = 1; entCtx._say('🛵 Turros: ¿Qué mirás, loco?'); }
        if (d > 25) tr_.said = 0;
      }
    }
    if (entCtx.smokeHadActive) {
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
      entCtx.smokeHadActive = anySmoke;
      smp.visible = anySmoke;
    }
  }

  /* Cohetes post-clásico */
  const fw = runtime.fw;
  fwTick(dt, fw && fw.day === time.dayN && time.T >= 19.5 && out2
    ? (fw.team === 'na' ? [0xff2222, 0x2a62ff, 0xffffff] : [0xffd600, 0xffc107, 0xffee58])
    : null);

  /* Estadio + hook onWhistle */
  const inStad = G.inside === 4;
  if (inStad !== entCtx._wasInStadium) {
    entCtx._wasInStadium = inStad;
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
    if (P.carjack) cancelCarjack(false);
    fx.fainting = true;
    if (pm && !P.veh && !P.passenger && !P.busRide && !RagdollSystem.isActive(pm)) {
      ragdollPlayer(-Math.sin(P.a) * 2.5, 1.8, -Math.cos(P.a) * 2.5, 'chest', 99, true);
    }
    const doRespawn = () => {
      stopPlayerRagdoll();
      clearWanted(true);
      entCtx._onPlayerFaint();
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
    if (!P.veh && !P.passenger && !P.busRide && !P._introSeated && pm && pm.visible) BlobShadows.add(P.x, onSlab(P.x, P.z, P.y), P.z, pShadow, pShadow);
    for (let i = 0; i < world.vehs.length; i++) {
      const w = world.vehs[i];
      if (!w.m.visible) continue;
      const dxB = w.x - P.x, dzB = w.z - P.z;
      if (dxB * dxB + dzB * dzB > maxBlobD2) continue;
      const sx = w.type === 'bus' ? 3.0 : (w.type === 'truck' || w.type === 'ford_f150_raptor' || w.type === 'toyota_hilux_dakar') ? 2.6 : w.type === 'yukon' ? 2.8 : (w.type === 'electric' || w.type === 'lambo' || w.type === 'huracan' || w.type === 'rolls' || w.type === 'cle53' || w.type === 'sl_r129' || w.type === 'pagani' || w.type === 'bmw_m1' || w.type === 'corvette' || w.type === 'porsche_911_dakar') ? 2.6 : (w.type === 'saveiro' || w.type === 'buggy_baja') ? 2.2 : w.type === 'canam_outlander_1000' ? 1.45 : w.type === 'yamaha_raptor_700' ? 1.32 : w.bike ? 0.6 : w.type === 'moto' ? 1.0 : 2.4;
      const sz = w.type === 'bus' ? 10.8 : (w.type === 'truck' || w.type === 'ford_f150_raptor' || w.type === 'toyota_hilux_dakar') ? 5.6 : w.type === 'yukon' ? 5.6 : w.type === 'rolls' ? 5.4 : (w.type === 'electric' || w.type === 'lambo' || w.type === 'saveiro' || w.type === 'cle53') ? 4.8 : (w.type === 'pagani' || w.type === 'bmw_m1' || w.type === 'sl_r129' || w.type === 'corvette' || w.type === 'huracan' || w.type === 'porsche_911_dakar') ? 4.6 : w.type === 'buggy_baja' ? 4.1 : w.type === 'canam_outlander_1000' ? 2.3 : w.type === 'yamaha_raptor_700' ? 2.0 : w.bike ? 1.3 : w.type === 'moto' ? 2.1 : 4.6;
      BlobShadows.add(w.x, (w._vy != null ? w._vy : onSlab(w.x, w.z, w.y)) + (w._liftY || 0), w.z, sx, sz, w.a);
    }
    for (let i = 0; i < world.cops.length; i++) {
      const c = world.cops[i];
      if (c.m.visible) BlobShadows.add(c.x, c._vy != null ? c._vy : onSlab(c.x, c.z), c.z, 2.4, 4.6, c.a);
      if (c.of && c.of.m.visible) BlobShadows.add(c.of.x, c.of.m.position.y, c.of.z, nShadow, nShadow);
    }
    for (let i = 0; i < npcs.length; i++) {
      const n = npcs[i];
      if (!n.m.visible) continue;
      if (n._introSeated || (n._comp && (n._comp.state === 'seated' || n._comp.state === 'board' || n._comp.state === 'exit' || n._comp.state === 'exitOpenDoor'))) continue;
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
    const bags = world.leatherBags;
    if (bags && bags.length) {
      for (let i = 0; i < bags.length; i++) {
        const b = bags[i];
        if (!b || !b.m || !b.m.visible || b.grabLifted) continue;
        const dxB = b.x - P.x, dzB = b.z - P.z;
        if (dxB * dxB + dzB * dzB < maxBlobD2) {
          BlobShadows.add(b.x, b.y, b.z, 0.72, 0.44, b.rotY);
        }
      }
    }
    BlobShadows.commit();
  } else {
    BlobShadows.begin();
    BlobShadows.commit();
  }
  updateFpArms(dt);
}
