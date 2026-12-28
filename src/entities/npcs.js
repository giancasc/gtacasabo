/* ===== src/entities/npcs.js — IA de NPCs a pie: ladrones, oficiales, turistas, gatos, ánimo, estadio y fuegos ===== */
import {
  GameState, O, PERSON_SCALE, P_, SCRATCH, SX0, SZ0, cl, getMatchScore, isMatchDay, pick, rnd
} from '../state.js';
import { FrustumCull } from '../graphics.js';
import { onSlab } from '../world.js';
import { hit, rayWall } from '../physics.js';
import { animateHumanoid, applyWeaponAim, bubble, resetShirtColor, resetShoulderPositions, setF, stepWeaponRecoil, triggerWeaponRecoil } from '../humanoid.js';
import { RagdollSystem } from '../ragdoll.js';
import { fireEnemyBullet } from '../ballistics.js';
import { calcRoadRoute } from '../activities.js';
import { _idleParams, _punchParams, _runParams, _walkParams, animStep, entCtx } from './shared.js';
import { NPC_CRASH_SPARK_COL, burst, releaseFirework, spawnSparks } from './fx.js';
import { callCops, canOfficerSeePlayer, clearWanted, getPoliceSearchState, releaseOfficer } from './police.js';
import { hitOfficer, turHit } from './damage.js';
import { idle, stepEnemyFistHit } from './weapons.js';

/* ---------- Límites globales del mapa (compatibles con Casabó + Villa del Cerro + Explanada + Fortaleza) ---------- */
function getWorldBounds(margin = 6) {
  const wb = GameState.world && GameState.world.worldBounds;
  if (wb) {
    return {
      minX: wb.minX + margin,
      maxX: wb.maxX - margin,
      minZ: wb.minZ + margin,
      maxZ: wb.maxZ - margin
    };
  }
  const lim = Math.max(186, (GameState.G.lim || 190) - margin);
  return { minX: -186, maxX: lim, minZ: -186, maxZ: 186 };
}

/* ---------- AI Subsystems ---------- */
function endTh(n) {
  const wb = getWorldBounds(6);
  n.th = 0;
  resetShirtColor(n.m);
  if (n.x >= -185 && n.x <= 185 && n.z >= -185 && n.z <= 185) {
    n.z = cl(O + Math.round((n.z - O) / P_) * P_ + pick([-7.2, 7.2]), wb.minZ, wb.maxZ);
  }
  n.x = cl(n.x, wb.minX, wb.maxX);
  n.z = cl(n.z, wb.minZ, wb.maxZ);
  n.ax = 0;
}

export function thief(n, dt) {
  const { G, P, SH, world } = GameState;
  if (n.arr > 0) {
    n.arr -= dt;
    if (n.arr <= 0) {
      n.arr = 0; n.th = 0; n.loot = 0;
      resetShirtColor(n.m);
      n.x = rnd(-150, 150);
      n.z = O + (1 + ((Math.random() * 6) | 0)) * P_ + 7.2;
      n.ax = 0;
    }
    return;
  }
  n.m.rotation.x = 0;
  n.ph += dt * 10.5;
  let tx, tz;
  if (n.th === 1) {
    if (G.busy || G.inside >= 0) { if (G.inside >= 0) endTh(n); return; }
    tx = P.x - n.x; tz = P.z - n.z;
    const d = Math.hypot(tx, tz);
    if (P.veh || d > 70) { endTh(n); return; }
    if (d < 1.4 && !SH.open) {
      const s = Math.min(P.money, Math.ceil(rnd(20, 60)));
      P.money -= s;
      n.loot = s;
      n.th = 2;
      n.ft = 16;
      entCtx._say(s ? '¡Un ladrón te robó $' + s + '!' : '¡Un ladrón intentó robarte!');
      callCops(n);
    }
  } else {
    n.ft -= dt;
    let ox = P.x, oz = P.z;
    for (const c of world.cops) if (c.of && c.of.tgt === n) { ox = c.of.x; oz = c.of.z; }
    tx = n.x - ox; tz = n.z - oz;
    if (n.ft <= 0) { endTh(n); return; }
  }
  const l = Math.hypot(tx, tz) || 1;
  const sp_ = n.th === 1 ? 5.2 : 6.4;
  const wb = getWorldBounds(5);
  n.x += (tx / l) * sp_ * dt;
  n.z += (tz / l) * sp_ * dt;
  hit(n, 0.5);
  n.x = cl(n.x, wb.minX, wb.maxX);
  n.z = cl(n.z, wb.minZ, wb.maxZ);
  n.m.rotation.y = Math.atan2(tx, tz);
  animateHumanoid(n.m, 'run', { ph: n.ph, speed: sp_ }, dt);
  n.m.position.set(n.x, onSlab(n.x, n.z), n.z);
}

export function offTick(o, dt) {
  const { G, P, SH } = GameState;
  const t = o.tgt, c = o.car;
  o.t += dt;

  /* Policía derribado (ragdoll) */
  if (o.dn > 0 || RagdollSystem.isActive(o.m)) {
    o.dn = Math.max(0, o.dn - dt);
    if (RagdollSystem.isActive(o.m)) {
      const wbR = getWorldBounds(5);
      const pPos = RagdollSystem.getPelvisPos(o.m);
      o.x = cl(pPos.x, wbR.minX, wbR.maxX);
      o.z = cl(pPos.z, wbR.minZ, wbR.maxZ);
    }
    return;
  }

  /* Atropello por el jugador */
  if (P.veh && Math.abs(P.veh.v) > 4 && Math.hypot(o.x - P.veh.x, o.z - P.veh.z) < P.veh.r + 0.65) {
    const vSpd = Math.hypot(P.veh.vx || 0, P.veh.vz || 0);
    hitOfficer(o, Math.sin(P.veh.a), Math.cos(P.veh.a), Math.min(22, Math.max(5, vSpd)), { fromCar: true });
    GameState.fx.hitstop = Math.max(GameState.fx.hitstop || 0, 0.055);
    return;
  }

  /* Persecución a P (modo Wanted) con visión real y búsqueda de última posición */
  if (o.chasePlayer) {
    if (P.want <= 0 || G.inside >= 0 || (!c && Math.hypot(P.x - o.x, P.z - o.z) > 78)) {
      releaseOfficer(o.m);
      if (c) c.of = null;
      o._remove = true;
      return;
    }
    const ws = getPoliceSearchState();
    const sees = canOfficerSeePlayer(o, P);
    o._seesPlayer = sees;
    o.hitCd = Math.max(0, (o.hitCd || 0) - dt);
    o.shotCd = Math.max(0, (o.shotCd || 0) - dt);
    if (o.punchT > 0) o.punchT = Math.max(0, o.punchT - dt);
    const wbO = getWorldBounds(5);
    const copArmed = P.want >= 2;

    if (!sees) {
      /* Sin visual: ir a revisar el último punto donde te vio y mirar alrededor */
      o.lostT = (o.lostT || 0) + dt;
      o.arrestT = Math.max(0, (o.arrestT || 0) - dt);
      if (!c && o.lostT > 16) {
        releaseOfficer(o.m);
        o._remove = true;
        return;
      }
      const hasRadio = !!(ws && ws.spotted);
      const tx = hasRadio ? ws.x : (o.lastX != null ? o.lastX : (ws ? ws.x : o.x));
      const tz = hasRadio ? ws.z : (o.lastZ != null ? o.lastZ : (ws ? ws.z : o.z));
      const sdx = tx - o.x, sdz = tz - o.z;
      const sl = Math.hypot(sdx, sdz);
      if (sl > 2.4 && sl < 36 && (hasRadio || o.lostT < 4.0)) {
        const searchSpd = hasRadio ? 5.2 : 4.1;
        o.m.rotation.y = Math.atan2(sdx, sdz);
        o.m.rotation.x = 0;
        o.x += (sdx / sl) * searchSpd * dt;
        o.z += (sdz / sl) * searchSpd * dt;
        hit(o, 0.5);
        o.x = cl(o.x, wbO.minX, wbO.maxX);
        o.z = cl(o.z, wbO.minZ, wbO.maxZ);
        o.ph = (o.ph || 0) + dt * 7.8;
        animateHumanoid(o.m, 'walk', { ph: o.ph, speed: searchSpd, lockArmL: copArmed, lockArmR: copArmed }, dt);
      } else {
        /* Escanear la zona mirando a ambos lados */
        o.m.rotation.y += Math.sin(o.t * 2.1) * 1.45 * dt;
        o.m.rotation.x = 0;
        animateHumanoid(o.m, 'idle', { lockArmL: copArmed, lockArmR: copArmed }, dt);
      }
      resetShoulderPositions(o.m, dt);
      o.m.position.set(o.x, onSlab(o.x, o.z), o.z);
      return;
    }

    /* Contacto visual directo con el jugador */
    o.lostT = 0;
    o.lastX = P.x;
    o.lastZ = P.z;
    const dx = P.x - o.x, dz = P.z - o.z;
    const l = Math.hypot(dx, dz) || 1;
    o.m.rotation.y = Math.atan2(dx, dz);
    o.m.rotation.x = 0;

    const copAgg = !!(o.isGuardia && P.want >= 3);
    const stopRange = P.want >= 2 ? 11.5 : 0.96;
    const shouldStrafe = copArmed && !P.veh && l <= stopRange && l > 3.5 && !(o.punchT > 0);
    const copMoving = (l > stopRange && !(o.punchT > 0)) || shouldStrafe;
    if (l > stopRange && !(o.punchT > 0)) {
      const spd = copAgg ? 6.8 : 5.8;
      o.x += (dx / l) * spd * dt;
      o.z += (dz / l) * spd * dt;
      hit(o, 0.5);
      o.x = cl(o.x, wbO.minX, wbO.maxX);
      o.z = cl(o.z, wbO.minZ, wbO.maxZ);
      o.ph = (o.ph || 0) + dt * 10.5;
      animateHumanoid(o.m, 'run', { ph: o.ph, speed: spd, lockArmL: copArmed, lockArmR: copArmed }, dt);
    } else if (shouldStrafe) {
      /* Desplazamiento táctico lateral (más agresivo para Guardia Republicana en 3★) */
      o._strafeT = (o._strafeT || 0) - dt;
      if (o._strafeT <= 0) {
        o._strafeDir = (o._strafeDir || 1) * -1;
        o._strafeT = rnd(1.1, 2.2);
      }
      const strafeSpd = copAgg ? 2.6 : 1.9;
      const sx = (-dz / l) * (o._strafeDir || 1);
      const sz = (dx / l) * (o._strafeDir || 1);
      const backPush = l < 6.5 ? -0.45 : 0;
      o.x += (sx + (dx / l) * backPush) * strafeSpd * dt;
      o.z += (sz + (dz / l) * backPush) * strafeSpd * dt;
      hit(o, 0.5);
      o.x = cl(o.x, wbO.minX, wbO.maxX);
      o.z = cl(o.z, wbO.minZ, wbO.maxZ);
      o.ph = (o.ph || 0) + dt * 5.8;
      animateHumanoid(o.m, 'walk', { ph: o.ph, speed: strafeSpd, lockArmL: copArmed, lockArmR: copArmed }, dt);
    } else if (o.punchT > 0) {
      animateHumanoid(o.m, 'punch', { u: 1 - o.punchT / 0.42, side: o.punchSide || 0 }, dt);
    } else {
      animateHumanoid(o.m, 'idle', { lockArmL: copArmed, lockArmR: copArmed }, dt);
    }

    const copGroundY = onSlab(o.x, o.z);
    if (copArmed && !(o.punchT > 0)) {
      const copEyeY = copGroundY + 1.45 * PERSON_SCALE;
      const tgtAimY = P.veh ? (P.y + 0.95) : (P.y + 1.25 * PERSON_SCALE);
      const copPitch = cl(Math.atan2(tgtAimY - copEyeY, Math.max(l, 0.8)), -0.52, 0.58);
      o._aimT = (o._aimT || 0) + dt;
      const appliedCopAim = applyWeaponAim(o.m, 'pist', {
        aimT: copMoving ? 0.78 : 1.0,
        pitch: copPitch,
        time: o._aimT,
        isMoving: copMoving,
        weight: 0.92
      }, dt);
      if (!appliedCopAim) {
        o.m.rig.bones.upperArmR.rotation.x = copMoving ? -1.35 : -1.38;
        o.m.rig.bones.lowerArmR.rotation.x = -0.25;
      }
      stepWeaponRecoil(o.m, 'pist', dt, { aiming: true });
    } else {
      resetShoulderPositions(o.m, dt);
    }

    o.m.position.set(o.x, copGroundY, o.z);

    if (!G.busy && !SH.open) {
      if (P.want === 1) {
        /* 1★: persecución / arresto cuerpo a cuerpo con hitbox física real en el puño del policía */
        if (l < (P.veh ? P.veh.r + 1.2 : 1.75) && (!P.veh || Math.abs(P.veh.v) < 3.5)) {
          o.arrestT = (o.arrestT || 0) + dt;
          if (!P.veh && l < 1.38 && o.hitCd <= 0 && !(o.punchT > 0)) {
            o.hitCd = 1.0;
            o.punchT = 0.42;
            o.punchSide = o.punchSide ? 0 : 1;
            o._punchPending = true;
            o._punchPrevValid = false;
          }
          if (o.arrestT >= 1.6) {
            const fine = Math.min(P.money, 140);
            P.money -= fine;
            clearWanted(true);
            entCtx._say('🚔 ¡Arrestado! Pagaste $' + fine + ' de multa');
            return;
          }
        } else {
          o.arrestT = Math.max(0, (o.arrestT || 0) - dt * 0.5);
        }
        if (o.punchT > 0) {
          stepEnemyFistHit(o, o.m, 1 - o.punchT / 0.42, o.punchSide || 0, 7.8, 2.0, 1.15, 7, '🚔 ¡Alto ahí! La policía intenta arrestarte');
        }
      } else {
        /* 2–3★: tiroteo real con proyectiles balísticos 3D físicos (cobertura real detrás de autos/muros) */
        if (l < 36 && o.shotCd <= 0) {
          const los = rayWall(o.x, o.z, dx / l, dz / l, l, 1.2) >= l - 1.2;
          if (los) {
            o.shotCd = copAgg ? 0.78 : 1.45;
            triggerWeaponRecoil(o.m, 'pist', true);
            const copYaw = Math.atan2(dx, dz);
            const copOrigin = SCRATCH.v1.set(
              o.x + Math.sin(copYaw) * 0.65,
              onSlab(o.x, o.z) + 1.32 * PERSON_SCALE,
              o.z + Math.cos(copYaw) * 0.65
            );
            const tgtY = P.veh ? (P.y + 0.95) : (P.y + 1.22 * PERSON_SCALE);
            const tgtPos = SCRATCH.v2.set(P.x, tgtY, P.z);
            const spread = copAgg ? 0.026 : 0.048;
            fireEnemyBullet(copOrigin, tgtPos, o, 'cop_pist', spread);
            if (GameState.hooks?.onShoot) GameState.hooks.onShoot('pist');
            else entCtx._snd('shot');
          }
        }
      }
    }

    return;
  }

  /* Persecución a ladrón (comportamiento original preservado) */
  if (!t || t.arr > 0 || o.t > 14 || !t.th) {
    releaseOfficer(o.m);
    if (c) c.of = null;
    o._remove = true;
    return;
  }
  const dx = t.x - o.x, dz = t.z - o.z;
  const l = Math.hypot(dx, dz) || 1;
  if (l < 1.5) {
    t.arr = 22;
    RagdollSystem.stop(t.m);
    t.m.visible = false;
    const r = t.loot;
    if (r) { P.money += r; t.loot = 0; }
    entCtx._say('🚔 La policía arrestó al ladrón' + (r ? ' · recuperaste $' + r : ''));
    releaseOfficer(o.m);
    if (c) c.of = null;
    o._remove = true;
    return;
  }
  o.x += (dx / l) * 9 * dt;
  o.z += (dz / l) * 9 * dt;
  hit(o, 0.5);
  o.m.position.set(o.x, onSlab(o.x, o.z), o.z);
  o.m.rotation.y = Math.atan2(dx, dz);
  o.ph = (o.ph || 0) + dt * 12;
  animateHumanoid(o.m, 'run', { ph: o.ph, speed: 9 }, dt);
}

function clampGridIdx(v) {
  return cl(Math.round((v - O) / P_), 1, 6);
}

/* Ruta vial real usando calcRoadRoute (mapRoutes de toda la ciudad) con fallback a cuadrícula heredada */
export function buildStreetRoute(sx, sz, tx, tz, forcedDestAxis = null) {
  const routes = GameState.world && GameState.world.mapRoutes;
  if (routes && routes.length) {
    const raw = calcRoadRoute(sx, sz, tx, tz);
    if (raw && raw.length) {
      const pts = [];
      for (let i = 0; i < raw.length; i++) {
        const p = raw[i];
        if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.z)) continue;
        if (i === 0 && Math.hypot(p.x - sx, p.z - sz) < 2.2) continue;
        const prev = pts.length ? pts[pts.length - 1] : { x: sx, z: sz };
        if (Math.hypot(p.x - prev.x, p.z - prev.z) > 1.8 || i === raw.length - 1) {
          pts.push({ x: p.x, z: p.z });
        }
      }
      if (pts.length) return pts;
    }
    return [{ x: tx, z: tz }];
  }

  const kx0 = clampGridIdx(sx), kz0 = clampGridIdx(sz);
  const stX0 = O + kx0 * P_, stZ0 = O + kz0 * P_;
  const startAxis = Math.abs(sx - stX0) <= Math.abs(sz - stZ0) ? 'x' : 'z';

  const kx1 = clampGridIdx(tx), kz1 = clampGridIdx(tz);
  const stX1 = O + kx1 * P_, stZ1 = O + kz1 * P_;
  const destAxis = forcedDestAxis || (Math.abs(tx - stX1) <= Math.abs(tz - stZ1) ? 'x' : 'z');

  const safeLane = (line, off, other) => {
    const cand = line + (other > 92 && line > 92 ? -Math.abs(off) : off);
    return cl(cand, -172, 172);
  };

  const sLineX = safeLane(stX0, sx >= stX0 ? 3.0 : -3.0, sz);
  const sLineZ = safeLane(stZ0, sz >= stZ0 ? 3.0 : -3.0, sx);
  const dLineX = destAxis === 'x' ? safeLane(stX1, cl(tx - stX1, -3.5, 3.5), tz) : stX1;
  const dLineZ = destAxis === 'z' ? safeLane(stZ1, cl(tz - stZ1, -3.5, 3.5), tx) : stZ1;

  const pts = [];
  const pushPt = (x, z) => {
    const prev = pts.length ? pts[pts.length - 1] : { x: sx, z: sz };
    if (Math.hypot(x - prev.x, z - prev.z) > 1.6) pts.push({ x, z });
  };

  const sameStreet = Math.hypot(tx - sx, tz - sz) < 16 &&
    ((startAxis === 'x' && destAxis === 'x' && kx0 === kx1) ||
     (startAxis === 'z' && destAxis === 'z' && kz0 === kz1));

  if (!sameStreet) {
    if (startAxis === 'x') {
      if (Math.abs(sx - sLineX) > 2.2) pushPt(sLineX, sz);
      if (destAxis === 'z') {
        pushPt(sLineX, dLineZ);
      } else if (Math.abs(sLineX - dLineX) > 8) {
        const midZ = O + clampGridIdx((sz + tz) * 0.5) * P_ + 3.0;
        pushPt(sLineX, midZ);
        pushPt(dLineX, midZ);
      }
    } else {
      if (Math.abs(sz - sLineZ) > 2.2) pushPt(sx, sLineZ);
      if (destAxis === 'x') {
        pushPt(dLineX, sLineZ);
      } else if (Math.abs(sLineZ - dLineZ) > 8) {
        const midX = O + clampGridIdx((sx + tx) * 0.5) * P_ + 3.0;
        pushPt(midX, sLineZ);
        pushPt(midX, dLineZ);
      }
    }
  }
  pushPt(tx, tz);
  if (!pts.length) pts.push({ x: tx, z: tz });
  return pts;
}

export function turTick(tr, dt) {
  const { G, P, SH } = GameState;
  const v = P.veh;
  const perf = !!GameState.O.perf;
  const maxTurD = perf ? 65 : 105;
  if (tr.ang > 0) tr.ang -= dt;
  for (let i = 0; i < tr.ps.length; i++) {
    const g = tr.ps[i];
    if (g.hx === undefined) { g.hx = g.position.x; g.hz = g.position.z; g.cd = 0; g.wp = rnd(0, 6); g.dn = 0; }
    if (v && Math.abs(v.v) > 4 && !(g.dn > 0) && Math.hypot(g.position.x - v.x, g.position.z - v.z) < v.r + 0.6) {
      turHit(tr, g, Math.sin(v.a) * v.v * 0.9, Math.cos(v.a) * v.v * 0.9, { fromCar: true });
      GameState.fx.hitstop = Math.max(GameState.fx.hitstop || 0, 0.055);
      GameState.fx.shake = Math.min(1, (GameState.fx.shake || 0) + 0.25);
      spawnSparks(g.position.x, onSlab(g.position.x, g.position.z) + 0.9 * PERSON_SCALE, g.position.z, 16, NPC_CRASH_SPARK_COL);
    }
    const px = P.x - g.position.x, pz = P.z - g.position.z;
    const dSq = px * px + pz * pz;
    const tVis = dSq < maxTurD * maxTurD && (dSq < 400 || FrustumCull.intersects(g.position.x, g.position.y + 1.0, g.position.z, 1.4));
    if (g.visible !== tVis) g.visible = tVis;
    if (g.dn > 0 || RagdollSystem.isActive(g)) {
      g.dn = Math.max(0, g.dn - dt);
      continue;
    }
    if (g._bolsoRolled) g._bolsoRolled = false;
    const gy = onSlab(g.position.x, g.position.z);
    g.rotation.x = 0;
    g.position.y = gy;
    if (g.punchT > 0) g.punchT = Math.max(0, g.punchT - dt);
    const pd = Math.sqrt(dSq) || 1;
    const step = tVis ? animStep(i, dSq, perf) : 0;
    if (tr.ang > 0 && pd < 70 && !SH.open && !G.busy && G.inside < 0) {
      g.rotation.y = Math.atan2(px, pz);
      g.cd -= dt;
      if (pd > 0.96 && !(g.punchT > 0)) {
        g.position.x += (px / pd) * 5.4 * dt; g.position.z += (pz / pd) * 5.4 * dt;
        hit(g.position, 0.5);
        g.position.y = onSlab(g.position.x, g.position.z);
        g.wp += dt * 10.2;
        if (step) {
          _runParams.ph = g.wp; _runParams.speed = 5.4; _runParams.lockArmR = false;
          animateHumanoid(g, 'run', _runParams, dt * step);
        }
      } else {
        if (pd <= 1.38 && g.cd <= 0 && !v && !(g.punchT > 0)) {
          g.cd = 0.95;
          g.punchT = 0.42;
          g.punchSide = g.punchSide ? 0 : 1;
          g._punchPending = true;
          g._punchPrevValid = false;
        }
        if (g.punchT > 0) {
          const tu = 1 - g.punchT / 0.42;
          _punchParams.u = tu;
          _punchParams.side = g.punchSide || 0;
          _punchParams.isMoving = false;
          _punchParams.pitch = 0;
          animateHumanoid(g, 'punch', _punchParams, dt);
          stepEnemyFistHit(g, g, tu, g.punchSide || 0, 8.6, 2.2, 1.25, 6, '¡Los turros te están pegando!');
        } else if (step) {
          _idleParams.noArm = false; _idleParams.lockArmR = false; _idleParams.onPuff = null;
          animateHumanoid(g, 'idle', _idleParams, dt * step);
        }
      }
    } else {
      const hx = g.hx - g.position.x, hz = g.hz - g.position.z, hd = Math.hypot(hx, hz);
      if (hd > 0.6) {
        g.rotation.y = Math.atan2(hx, hz);
        g.position.x += (hx / hd) * 3 * dt; g.position.z += (hz / hd) * 3 * dt;
        hit(g.position, 0.5);
        g.wp += dt * 6.0;
        if (step) {
          _walkParams.ph = g.wp; _walkParams.speed = 3.0; _walkParams.lockArmR = false;
          animateHumanoid(g, 'walk', _walkParams, dt * step);
        }
      } else if (step) {
        idle(g, dt * step);
      }
    }
  }
}

export function catTick(dt) {
  const { P, world, time } = GameState;
  const CATS = world.CATS;
  const perf = !!GameState.O.perf;
  const maxCatD = perf ? 55 : 85;
  const maxCatD2 = maxCatD * maxCatD;
  for (let i = 0; i < CATS.length; i++) {
    const c = CATS[i];
    const dx = c.x - P.x, dz = c.z - P.z;
    const dSq = dx * dx + dz * dz;
    const vis = dSq < maxCatD2 && (dSq < 256 || FrustumCull.intersects(c.x, 0.4, c.z, 0.8));
    if (c.g.visible !== vis) c.g.visible = vis;
    if (dSq >= maxCatD2) continue;
    const d = Math.sqrt(dSq);
    c.tm -= dt; c.mw -= dt;
    let sp = 0;
    if (d < 4) { c.a = Math.atan2(dx, dz); sp = 4.2; }
    else if (c.md) { sp = 1.1; if (c.tm <= 0) { c.md = 0; c.tm = rnd(2, 6); } }
    else if (c.tm <= 0) { c.md = 1; c.tm = rnd(2, 5); c.a = rnd(0, 6.28); }
    if (d < 3 && c.mw <= 0) { entCtx._snd('meow'); c.mw = 8; }
    const wbC = getWorldBounds(6);
    c.x += Math.sin(c.a) * sp * dt; c.z += Math.cos(c.a) * sp * dt;
    hit(c, 0.3);
    c.x = cl(c.x, wbC.minX, wbC.maxX); c.z = cl(c.z, wbC.minZ, wbC.maxZ);
    c.g.position.set(c.x, onSlab(c.x, c.z), c.z);
    c.g.rotation.y = c.a;
    if (vis) c.g.tail.rotation.y = Math.sin(time.last / 300 + c.a) * 0.5;
  }
}

export function mood(n, dt) {
  const { P, world } = GameState;
  const g = n.m;
  if (!g.fm && g.rig?.skin !== 'hoodie_cargo' && g.rig?.skin !== 'capucha_lentes' && g.rig?.skin !== 'gian' && g.rig?.skin !== 'alexandro' && g.rig?.skin !== 'deiongress' && g.rig?.skin !== 'portugal' && g.rig?.skin !== 'pelado' && g.rig?.skin !== 'steampunk' && g.rig?.skin !== 'anuel') return;
  const d = Math.hypot(n.x - P.x, n.z - P.z);
  if (d > 45) return;
  let e;
  if (n.dn > 0) e = 4;
  else if (n.th) e = 3;
  else if (n.arr > 0) e = 2;
  else {
    e = n.md || 0;
    for (let i = 0; i < world.vehs.length; i++) {
      const v = world.vehs[i];
      if (Math.abs(v.v) > 9 && Math.hypot(v.x - n.x, v.z - n.z) < 7) { e = 2; break; }
    }
    if (e !== 2 && d < 4) e = P.hold === 'bate' ? 2 : 1;
  }
  if (g.fe !== e) {
    setF(g, e);
    if (e >= 2 || (e === 1 && d < 4)) bubble(g, e);
  }
  n.mt = (n.mt || 0) - dt;
  if (n.mt <= 0) { n.mt = Math.random() * 8 + 4; n.md = Math.random() < 0.5 ? 0 : 1; }
  if (g.bb && g.bb.visible) { g.bt -= dt; if (g.bt <= 0) g.bb.visible = false; }
}

export function stadTick(dt) {
  const { MV, runtime, time, world } = GameState;
  const T = time.T;
  const m = cl((T - 17) / 1.5 * 90, 0, 90);
  const sc = getMatchScore(T >= 18.5 ? 90 : m);

  /* Silbato de inicio, goles y faltas periódicas (ítem 4.3/4.4) */
  if (isMatchDay() && T >= 17 && T < 18.5) {
    if (entCtx._kickoffWhistled !== time.dayN) {
      entCtx._kickoffWhistled = time.dayN;
      GameState.hooks?.onWhistle?.();
    }
    entCtx._whistleCd -= dt;
    if (entCtx._whistleCd <= 0) {
      entCtx._whistleCd = rnd(26, 42);
      GameState.hooks?.onWhistle?.();
    }
  }
  if (isMatchDay() && T >= 18.5 && entCtx._fulltimeWhistled !== time.dayN) {
    entCtx._fulltimeWhistled = time.dayN;
    GameState.hooks?.onWhistle?.();
  }

  if (sc[0] + sc[1] > MV.lg) {
    runtime.gdir = MV.g[MV.lg][1] === 'n' ? 1 : -1;
    MV.lg = sc[0] + sc[1];
    runtime.gt = 2;
    entCtx._snd('roar');
    GameState.hooks?.onWhistle?.();
    entCtx._say('⚽ ¡GOOOL de ' + (runtime.gdir > 0 ? 'Nacional' : 'Peñarol') + '!');
  }
  runtime.cit -= dt;
  if (runtime.cit <= 0) { runtime.cit = rnd(1.2, 2.5); runtime.ci = (Math.random() * 10) | 0; }
  runtime.gt = Math.max(0, runtime.gt - dt);
  const PL = world.PL;
  const BALL = runtime.BALL;
  if (!BALL || !PL.length) return;
  const c = PL[runtime.ci];
  const bxT = runtime.gt > 0 ? SX0 + runtime.gdir * 20.5 : c.x + Math.sin(c.g.rotation.y) * 0.8;
  const bzT = runtime.gt > 0 ? SZ0 : c.z + Math.cos(c.g.rotation.y) * 0.8;
  const k = 1 - Math.exp(-(runtime.gt > 0 ? 3 : 7) * dt);
  BALL.position.x += (bxT - BALL.position.x) * k;
  BALL.position.z += (bzT - BALL.position.z) * k;
  BALL.position.y = 0.28 + Math.abs(Math.sin(time.last / 200)) * 0.15;
  for (let i = 0; i < PL.length; i++) {
    const p = PL[i];
    const tx = SX0 + cl(p.bx + (BALL.position.x - SX0) * 0.6, -18, 18);
    const tz = SZ0 + cl(p.bz + (BALL.position.z - SZ0) * 0.5, -11, 11);
    const dx = tx - p.x, dz = tz - p.z, d = Math.hypot(dx, dz);
    if (d > 0.6) {
      p.x += (dx / d) * 4.5 * dt; p.z += (dz / d) * 4.5 * dt;
      p.g.rotation.y = Math.atan2(dx, dz);
      animateHumanoid(p.g, 'run', { ph: time.last * 0.0105 + p.bx, speed: 5.5 }, dt);
    } else {
      animateHumanoid(p.g, 'idle', {}, dt);
    }
    p.g.position.set(p.x, 0, p.z);
  }
}

export function fwTick(dt, cols) {
  const { P, world } = GameState;
  const { FW, FQ } = world;
  if (cols && FW.length < 10) {
    entCtx.fwT -= dt;
    if (entCtx.fwT <= 0) {
      entCtx.fwT = rnd(0.5, 1.4);
      const a = rnd(0, 6.28), d = rnd(35, 110);
      entCtx._snd('launch');
      FQ.push({ t: rnd(0.5, 1), x: P.x + Math.cos(a) * d, y: rnd(32, 62), z: P.z + Math.sin(a) * d, c: pick(cols) });
    }
  }
  for (let i = FQ.length - 1; i >= 0; i--) {
    const q = FQ[i];
    q.t -= dt;
    if (q.t < 0) { burst(q.x, q.y, q.z, q.c); FQ.splice(i, 1); }
  }
  for (let i = FW.length - 1; i >= 0; i--) {
    const f = FW[i];
    f.t += dt;
    for (let k = 0; k < 48; k++) {
      f.pos[k * 3] += f.vel[k * 3] * dt;
      f.pos[k * 3 + 1] += f.vel[k * 3 + 1] * dt;
      f.pos[k * 3 + 2] += f.vel[k * 3 + 2] * dt;
      f.vel[k * 3 + 1] -= 7 * dt;
    }
    f.g.attributes.position.needsUpdate = true;
    f.m.opacity = Math.max(0, 1 - f.t / 2.2);
    if (f.t > 2.2) { releaseFirework(f); FW.splice(i, 1); }
  }
}
