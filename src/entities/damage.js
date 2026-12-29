/* ===== src/entities/damage.js — Daño, ragdoll del jugador e impactos de bala sobre humanoides y vehículos ===== */
import { GameState, PERSON_SCALE, cl, rnd } from '../state.js';
import { onSlab } from '../world.js';
import { hit } from '../physics.js';
import { bubble, setF } from '../humanoid.js';
import { RagdollSystem } from '../ragdoll.js';
import { entCtx } from './shared.js';
import { NPC_CRASH_SPARK_COL, cash, spawnSparks } from './fx.js';
import { maybeDropLeatherBag } from './leatherBag.js';
import { looseOfficers, reportCrime } from './police.js';
import { dropMansionDoorKey, hurtZombie } from './zombies.js';
import { clearAnuelBagOnDeath, dropAnuelGarageKey } from './anuelNpc.js';

/* ---------- Daño y combate (3.2 + 4.3) ---------- */
export function dmg(n) {
  const P = GameState.P;
  if (GameState.fx.fainting) return;
  const a = Math.min(P.arm, n * 0.6);
  P.arm -= a;
  const net = n - a;
  P.hp -= net;
  GameState.fx.dmgFlash = Math.min(1, (GameState.fx.dmgFlash || 0) + cl(net / 24, 0.25, 1));
  GameState.fx.shake = Math.min(1, (GameState.fx.shake || 0) + cl(net / 22, 0.14, 0.65));
  GameState.hooks?.onDamage?.(net);
}

/* ---------- Ragdoll del Jugador (bidireccional: atropellos, golpes enemigos localizados, desmayo) ---------- */
export function ragdollPlayer(vx, vy, vz, hitZone = 'chest', duration = 1.4, stayDown = false, hitOpts = null) {
  const { G, P, SH, SEAT, runtime } = GameState;
  const pm = runtime.pm;
  if (!pm || P.veh || P.passenger || G.busy || SH.open || SEAT.on) return false;
  if (P.carjack) {
    GameState.hooks?.cancelCarjack?.(false);
  }
  if (!stayDown && hitZone !== 'pelvis' && P.ragdollImmunity > 0 && !RagdollSystem.isActive(pm)) return false;

  const h = hitOpts || {};
  const prevVx = P.vx || 0;
  const prevVz = P.vz || 0;

  P._meleePending = false;
  P.pc = 0;
  P.vx = 0;
  P.vz = 0;
  P.vy = 0;

  const isAlready = RagdollSystem.isActive(pm);
  if (isAlready) {
    RagdollSystem.impulse(pm, vx, vy, vz, hitZone, h);
    P.ragdollT = Math.max(P.ragdollT || 0, duration);
    if (pm.rig?.ragdoll) {
      pm.rig.ragdoll.stayDown = pm.rig.ragdoll.stayDown || stayDown;
      pm.rig.ragdoll.timer = Math.max(pm.rig.ragdoll.timer, duration);
      if (h.vehHitCd > 0) pm.rig.ragdoll.vehHitCd = Math.max(pm.rig.ragdoll.vehHitCd || 0, h.vehHitCd);
    }
    return true;
  }

  P.ragdollT = stayDown ? 99 : duration;
  setF(pm, 4);
  const rag = RagdollSystem.trigger(pm, {
    vx,
    vy,
    vz,
    hitZone,
    nodeA: h.nodeA,
    nodeB: h.nodeB,
    segT: h.segT,
    isUppercut: !!h.isUppercut,
    fromCar: !!h.fromCar,
    uniform: !!h.uniform,
    angVx: h.angVx || 0,
    angVy: h.angVy || 0,
    angVz: h.angVz || 0,
    baseVx: prevVx,
    baseVz: prevVz,
    duration: stayDown ? 99 : duration,
    stayDown,
    onRecover: (_g, ex, ez, yaw) => {
      P.x = ex;
      P.z = ez;
      P.y = onSlab(ex, ez);
      P.vx = 0;
      P.vz = 0;
      P.vy = 0;
      P.a = yaw;
      P.ragdollT = 0;
      P.ragdollImmunity = 0.85;
      setF(pm, 0);
    }
  });
  if (rag && h.vehHitCd > 0) {
    rag.vehHitCd = Math.max(rag.vehHitCd || 0, h.vehHitCd);
  }
  return true;
}

export function stopPlayerRagdoll() {
  const { P, runtime } = GameState;
  if (runtime.pm) {
    RagdollSystem.stop(runtime.pm);
    setF(runtime.pm, 0);
  }
  P.ragdollT = 0;
  P.ragdollImmunity = 0;
}

export function hurt(n, vx, vz, fromPlayer = true, dmgAmt = 100, hitOpts = null) {
  const o = hitOpts || {};
  const fromCar = !!o.fromCar;
  const isUppercut = !!o.isUppercut;
  const spd = Math.hypot(vx, vz);
  const hitZone = o.hitZone || (fromCar ? 'pelvis' : 'chest');
  const vy = o.vy != null ? o.vy : (fromCar ? cl(spd * 0.34, 2.8, 9.5) : o.isBat ? 4.2 : o.isShotgun ? 4.2 : 2.1);

  if (n._mansionBoss) {
    if (n.dead) {
      if (RagdollSystem.isActive(n.m)) {
        RagdollSystem.impulse(n.m, vx, vy, vz, hitZone, o);
      }
      return;
    }
    n.hp = (n.hp == null ? 100 : n.hp) - dmgAmt;
    n.aggro = 1;
    if (n.hp > 0) {
      /* El Reja aguanta golpes normales de pie, pero un Uppercut (o atropello rápido / combo en el aire) lo derriba en ragdoll localizado */
      if ((fromCar && spd > 6) || isUppercut || RagdollSystem.isActive(n.m)) {
        const dur = isUppercut ? 1.85 : 1.5;
        n.dn = Math.max(n.dn || 0, dur);
        n.punchT = 0;
        n._punchPending = false;
        setF(n.m, 4);
        RagdollSystem.trigger(n.m, {
          vx,
          vy,
          vz,
          hitZone,
          nodeA: o.nodeA,
          nodeB: o.nodeB,
          segT: o.segT,
          isUppercut,
          fromCar,
          duration: dur,
          stayDown: false,
          onRecover: (_g, ex, ez) => { n.x = cl(ex, -135, -104); n.z = cl(ez, 56, 87); n.dn = 0; setF(n.m, 3); }
        });
      } else {
        n.x = cl(n.x + vx * 0.055, -135, -104);
        n.z = cl(n.z + vz * 0.055, 56, 87);
        hit(n, 0.5);
        setF(n.m, 3);
      }
      bubble(n.m, 3);
      const spX = o.pointX != null ? o.pointX : n.x;
      const spY = o.pointY != null ? o.pointY : (onSlab(n.x, n.z) + 1.2 * PERSON_SCALE);
      const spZ = o.pointZ != null ? o.pointZ : n.z;
      spawnSparks(spX, spY, spZ, 14, fromCar ? NPC_CRASH_SPARK_COL : 0xffd54a);
      entCtx._say('👔 El Reja: ¡Largate! (' + Math.max(1, Math.ceil(n.hp)) + ' HP)');
      return;
    }
    n.dead = 1;
    n.dn = 99;
    n.punchT = 0;
    n._punchPending = false;
    n.vx = vx;
    n.vz = vz;
    if (n.lb) n.lb.visible = false;
    setF(n.m, 4);
    RagdollSystem.trigger(n.m, {
      vx,
      vy: Math.max(vy, 2.8),
      vz,
      hitZone,
      nodeA: o.nodeA,
      nodeB: o.nodeB,
      segT: o.segT,
      isUppercut,
      fromCar,
      duration: 99,
      stayDown: true
    });
    dropMansionDoorKey(n.x, n.z);
    if (fromPlayer) reportCrime(2, 2, 'Asalto en la plaza');
    entCtx._say('💀 ¡Mataste a El Reja! Agarrá la llave de la Mansión que soltó.');
    return;
  }

  if (n.arr > 0 || n.dead) return;
  if (n._anuelNpc) {
    if ((GameState.runtime && GameState.runtime.dap && GameState.runtime.dap.npc === n) || n._state === 'toss_bag_inside') return;
    n.hp = (n.hp == null ? 100 : n.hp) - dmgAmt;
    if (n.hp > 0) {
      const dur = isUppercut ? 2.1 : (fromCar ? 2.4 : 1.5);
      n.dn = Math.max(n.dn || 0, dur);
      n.vx = vx;
      n.vz = vz;
      setF(n.m, 4);
      RagdollSystem.trigger(n.m, {
        vx,
        vy,
        vz,
        hitZone,
        nodeA: o.nodeA,
        nodeB: o.nodeB,
        segT: o.segT,
        isUppercut,
        fromCar,
        duration: dur,
        stayDown: false,
        onRecover: (_g, ex, ez) => {
          n.x = ex;
          n.z = ez;
          n.vx = 0;
          n.vz = 0;
          n.dn = 0;
          setF(n.m, 0);
        }
      });
      const spX = o.pointX != null ? o.pointX : n.x;
      const spY = o.pointY != null ? o.pointY : (onSlab(n.x, n.z) + 1.2 * PERSON_SCALE);
      const spZ = o.pointZ != null ? o.pointZ : n.z;
      spawnSparks(spX, spY, spZ, 12, fromCar ? NPC_CRASH_SPARK_COL : 0xffd54a);
      entCtx._say('🎤 Anuel: ¡Real hasta la muerte! (' + Math.max(1, Math.ceil(n.hp)) + ' HP)');
      return;
    }
    n.dead = 1;
    n.dn = 99;
    n.vx = vx;
    n.vz = vz;
    clearAnuelBagOnDeath(n);
    setF(n.m, 4);
    RagdollSystem.trigger(n.m, {
      vx,
      vy: Math.max(vy, 2.8),
      vz,
      hitZone,
      nodeA: o.nodeA,
      nodeB: o.nodeB,
      segT: o.segT,
      isUppercut,
      fromCar,
      duration: 99,
      stayDown: true
    });
    dropAnuelGarageKey(n.x, n.z);
    if (fromPlayer) reportCrime(2, 2, 'Ataque a Anuel');
    entCtx._say('💀 ¡Mataste a Anuel! Agarrá la llave del garage que soltó.');
    return;
  }
  /* Re-impacto / combo aéreo o en caída sobre cuerpos ya en ragdoll */
  if (n.dn > 0 || RagdollSystem.isActive(n.m)) {
    if (RagdollSystem.isActive(n.m)) {
      const extDur = isUppercut ? 2.8 : (fromCar ? 3.0 : 2.1);
      n.dn = Math.max(n.dn || 0, extDur);
      RagdollSystem.trigger(n.m, {
        vx,
        vy,
        vz,
        hitZone,
        nodeA: o.nodeA,
        nodeB: o.nodeB,
        segT: o.segT,
        isUppercut,
        fromCar,
        duration: n.dn
      });
    }
    return;
  }
  if (n.th && n.loot) { cash(n.x, n.z, n.loot); n.loot = 0; }
  const dur = o.duration || (isUppercut ? 3.6 : 3.2);
  const walkVx = n.th ? 0 : (n.ax ? 0 : (n.dir || 0) * 1.5);
  const walkVz = n.th ? 0 : (n.ax ? (n.dir || 0) * 1.5 : 0);
  n.dn = dur;
  n.vx = vx;
  n.vz = vz;
  setF(n.m, 4);
  RagdollSystem.trigger(n.m, {
    vx,
    vy,
    vz,
    hitZone,
    nodeA: o.nodeA,
    nodeB: o.nodeB,
    segT: o.segT,
    isUppercut,
    fromCar,
    baseVx: walkVx,
    baseVz: walkVz,
    duration: dur,
    onRecover: (_g, ex, ez) => {
      n.x = ex;
      n.z = ez;
      n.vx = 0;
      n.vz = 0;
      n.dn = 0;
      setF(n.m, 0);
    }
  });
  if (!n._anuelNpc && Math.random() < 0.65) cash(n.x, n.z, Math.ceil(rnd(5, 45)));
  if (fromPlayer && !n.th) {
    reportCrime(1, 1, 'Agresión');
  }
}

export function hitOfficer(o, fx, fz, force = 12, hitOpts = null) {
  if (!o) return false;
  const h = hitOpts || {};
  const fromCar = !!h.fromCar;
  const isUppercut = !!h.isUppercut;
  const hitZone = h.hitZone || (fromCar ? 'pelvis' : 'chest');
  const vx = h.vx != null ? h.vx : fx * force;
  const vz = h.vz != null ? h.vz : fz * force;
  const vy = h.vy != null ? h.vy : (fromCar ? cl(force * 0.34, 2.8, 9.0) : 2.3);

  o.punchT = 0;
  o._punchPending = false;

  if (o.dn > 0 || RagdollSystem.isActive(o.m)) {
    if (RagdollSystem.isActive(o.m)) {
      const extDur = isUppercut ? 2.8 : 2.2;
      o.dn = Math.max(o.dn || 0, extDur);
      RagdollSystem.trigger(o.m, {
        vx,
        vy,
        vz,
        hitZone,
        nodeA: h.nodeA,
        nodeB: h.nodeB,
        segT: h.segT,
        isUppercut,
        fromCar,
        duration: o.dn
      });
      return true;
    }
    return false;
  }

  const dur = h.duration || (isUppercut ? 4.0 : 3.6);
  o.dn = dur;
  o.vx = vx;
  o.vz = vz;
  setF(o.m, 4);
  RagdollSystem.trigger(o.m, {
    vx,
    vy,
    vz,
    hitZone,
    nodeA: h.nodeA,
    nodeB: h.nodeB,
    segT: h.segT,
    isUppercut,
    fromCar,
    duration: dur,
    onRecover: (_g, ex, ez) => {
      o.x = ex;
      o.z = ez;
      o.vx = 0;
      o.vz = 0;
      o.dn = 0;
      setF(o.m, 0);
    }
  });
  const spX = h.pointX != null ? h.pointX : o.x;
  const spY = h.pointY != null ? h.pointY : (onSlab(o.x, o.z) + 1.1 * PERSON_SCALE);
  const spZ = h.pointZ != null ? h.pointZ : o.z;
  spawnSparks(spX, spY, spZ, fromCar ? 16 : 8, fromCar ? NPC_CRASH_SPARK_COL : 0x4fc3f7);
  reportCrime(3, 3, 'Ataque a policía');
  return true;
}

export function turHit(tr, g, vx, vz, hitOpts = null) {
  const h = hitOpts || {};
  const fromCar = !!h.fromCar;
  const isUppercut = !!h.isUppercut;
  const hitZone = h.hitZone || (fromCar ? 'pelvis' : 'chest');
  const spd = Math.hypot(vx, vz);
  const vy = h.vy != null ? h.vy : (fromCar ? cl(spd * 0.34, 2.8, 9.0) : 2.3);

  g.punchT = 0;
  g._punchPending = false;

  if (g.dn > 0 || RagdollSystem.isActive(g)) {
    if (RagdollSystem.isActive(g)) {
      const extDur = isUppercut ? 2.8 : 2.1;
      g.dn = Math.max(g.dn || 0, extDur);
      RagdollSystem.trigger(g, {
        vx,
        vy,
        vz,
        hitZone,
        nodeA: h.nodeA,
        nodeB: h.nodeB,
        segT: h.segT,
        isUppercut,
        fromCar,
        duration: g.dn
      });
    }
    return;
  }

  const dur = h.duration || (isUppercut ? 3.2 : 2.6);
  g.dn = dur;
  g.vx = vx;
  g.vz = vz;
  setF(g, 4);
  RagdollSystem.trigger(g, {
    vx,
    vy,
    vz,
    hitZone,
    nodeA: h.nodeA,
    nodeB: h.nodeB,
    segT: h.segT,
    isUppercut,
    fromCar,
    duration: dur,
    onRecover: () => {
      g.vx = 0;
      g.vz = 0;
      g.dn = 0;
      g._bolsoRolled = false;
      setF(g, 0);
    }
  });
  if (Math.random() < 0.65) cash(g.position.x, g.position.z, Math.ceil(rnd(15, 60)));
  if (!g._bolsoRolled) {
    g._bolsoRolled = true;
    maybeDropLeatherBag(g.position.x, g.position.z);
  }
  if (!(tr.ang > 0)) entCtx._say('🛵 Turros: ¡Ahora vas a ver, gil!');
  tr.ang = 14;
  if (!h.silentPunchSnd) entCtx._snd('punch');
}

/* ---------- Resolución de impactos balísticos en personajes, recepcionista, jugador y explosiones ---------- */
export function handleBulletHitHumanoid(kind, ref, extraRef, info) {
  const { P, G } = GameState;
  const hitZone = info.hitZone || 'chest';
  const isHead = hitZone === 'head';
  const isLeg = hitZone === 'legL' || hitZone === 'legR';
  const isShotgun = info.weaponKey === 'esc';
  const imp = info.impulse || 12;
  const vx = info.fx * imp;
  const vz = info.fz * imp;
  const vy = cl(info.fy * imp * 0.45 + (isHead ? 2.4 : isShotgun ? 3.2 : 1.5), 0.8, 5.5);

  const hitOpts = {
    isShotgun,
    hitZone,
    nodeA: info.nodeA,
    nodeB: info.nodeB,
    segT: info.segT,
    vy,
    pointX: info.pointX,
    pointY: info.pointY,
    pointZ: info.pointZ,
    silentPunchSnd: true
  };

  if (kind === 'npc') {
    const n = ref;
    if (!n || n.arr > 0) return;
    if (n._mansionBoss) {
      hurt(n, vx, vz, info.fromPlayer, info.dmgAmt, hitOpts);
      return;
    }
    if (n.dn > 0 || RagdollSystem.isActive(n.m)) {
      if (RagdollSystem.isActive(n.m)) {
        n.dn = Math.max(n.dn || 0, isHead ? 4.5 : 2.6);
        RagdollSystem.impulse(n.m, vx * 0.85, vy * 0.75, vz * 0.85, hitZone, hitOpts);
      }
      return;
    }
    if (n.hp == null) n.hp = 80;
    n.hp = info.headKill ? 0 : Math.max(0, n.hp - info.dmgAmt);
    const shouldKnockdown = info.headKill || n.hp <= 0 || isLeg || (isShotgun && info.dmgAmt >= 22);
    if (shouldKnockdown) {
      hitOpts.duration = info.headKill ? 6.2 : n.hp <= 0 ? 5.0 : 3.2;
      hurt(n, vx, vz, info.fromPlayer, info.dmgAmt, hitOpts);
      if (n.hp <= 0) n.hp = 80;
    } else {
      /* Stagger realista sin derribar todavía + reacción de pánico */
      n.x += info.fx * 0.28;
      n.z += info.fz * 0.28;
      hit(n, 0.45);
      setF(n.m, 2);
      bubble(n.m, 2);
      if (info.fromPlayer && !n.th && G.inside < 0) reportCrime(2, 2, 'Disparos');
    }
    return;
  }

  if (kind === 'officer') {
    const o = ref;
    if (!o) return;
    if (o.dn > 0 || RagdollSystem.isActive(o.m)) {
      if (RagdollSystem.isActive(o.m)) {
        o.dn = Math.max(o.dn || 0, isHead ? 4.8 : 2.5);
        RagdollSystem.impulse(o.m, vx * 0.85, vy * 0.75, vz * 0.85, hitZone, hitOpts);
      }
      return;
    }
    if (o.hp == null) o.hp = 92;
    o.hp = info.headKill ? 0 : Math.max(0, o.hp - info.dmgAmt);
    const shouldKnockdown = info.headKill || o.hp <= 0 || isLeg || (isShotgun && info.dmgAmt >= 22);
    if (shouldKnockdown) {
      hitOpts.duration = info.headKill ? 6.5 : o.hp <= 0 ? 5.2 : 3.3;
      hitOfficer(o, info.fx, info.fz, imp, hitOpts);
      if (o.hp <= 0) o.hp = 92;
    } else {
      o.x += info.fx * 0.24;
      o.z += info.fz * 0.24;
      hit(o, 0.45);
      setF(o.m, 3);
      if (info.fromPlayer && G.inside < 0) reportCrime(3, 3, 'Tiroteo');
    }
    return;
  }

  if (kind === 'turro') {
    const g = ref;
    const tr = extraRef;
    if (!g || !tr) return;
    if (g.dn > 0 || RagdollSystem.isActive(g)) {
      if (RagdollSystem.isActive(g)) {
        g.dn = Math.max(g.dn || 0, isHead ? 4.5 : 2.4);
        RagdollSystem.impulse(g, vx * 0.85, vy * 0.75, vz * 0.85, hitZone, hitOpts);
      }
      return;
    }
    if (g.hp == null) g.hp = 85;
    g.hp = info.headKill ? 0 : Math.max(0, g.hp - info.dmgAmt);
    const shouldKnockdown = info.headKill || g.hp <= 0 || isLeg || (isShotgun && info.dmgAmt >= 22);
    if (shouldKnockdown) {
      hitOpts.duration = info.headKill ? 5.8 : g.hp <= 0 ? 4.6 : 3.0;
      turHit(tr, g, vx, vz, hitOpts);
      if (g.hp <= 0) g.hp = 85;
    } else {
      g.position.x += info.fx * 0.24;
      g.position.z += info.fz * 0.24;
      setF(g, 3);
      bubble(g, 3);
      if (!(tr.ang > 0)) entCtx._say('🛵 Turros: ¡Ahora vas a ver, gil!');
      tr.ang = 14;
      if (info.fromPlayer && G.inside < 0) reportCrime(2, 2, 'Disparos');
    }
    return;
  }

  if (kind === 'zombie') {
    hurtZombie(ref, vx, vz, info.headKill ? 999 : info.dmgAmt, hitOpts);
  }
}

export function handleBulletHitReceptionist(rec, px, py, pz) {
  if (!rec || rec.shot) return;
  rec.shot = true;
  rec.handsUp = true;
  if (!GameState.dealership.robbed) {
    GameState.dealership.robbed = 1;
    GameState.dealership.alarmT = 12;
    GameState.hooks?.lowerDealershipPad?.('all');
    entCtx._snd('alarm');
    entCtx._snd('hydraulic');
  }
  entCtx._say('🚨 ¡Le disparaste a la recepcionista! (3★)');
  reportCrime(3, 3, 'Disparo en la concesionaria');
}

export function handleBulletHitPlayer(dmgAmt, fx, fy, fz, zone) {
  const { P } = GameState;
  if (P.hp <= 0) return;
  dmg(dmgAmt);
  GameState.fx.shake = Math.min(1, (GameState.fx.shake || 0) + 0.22);
}

export function handleVehicleExplosion(v, ex, ey, ez, radius = 11.5) {
  const { P, world, runtime } = GameState;

  /* Si el jugador estaba dentro del vehículo que explotó, expulsarlo en ragdoll */
  if (P.veh === v) {
    if (GameState.hooks?.forceDetachPlayerVehicle) {
      GameState.hooks.forceDetachPlayerVehicle({ keepPos: true, silent: true });
    } else {
      P.veh = null;
      if (runtime.pm) runtime.pm.visible = true;
    }
    P.x = ex + 1.8;
    P.z = ez + 1.8;
    P.y = onSlab(P.x, P.z) + 0.5;
    ragdollPlayer(9, 6.2, 9, 'chest', 2.2);
    dmg(55);
  } else {
    const dp = Math.hypot(P.x - ex, P.z - ez);
    if (dp < radius) {
      const k = 1 - dp / radius;
      const ux = dp > 0.1 ? (P.x - ex) / dp : 1;
      const uz = dp > 0.1 ? (P.z - ez) / dp : 0;
      if (!P.veh && k > 0.25) {
        ragdollPlayer(ux * 15 * k, 4.5 + 4 * k, uz * 15 * k, 'chest', 1.8);
      }
      dmg(Math.round(48 * k));
    }
  }

  /* Onda expansiva a NPCs */
  for (let i = 0; i < world.npcs.length; i++) {
    const n = world.npcs[i];
    if (!n || n.arr > 0) continue;
    const dx = n.x - ex, dz = n.z - ez;
    const d = Math.hypot(dx, dz);
    if (d < radius) {
      const k = 1 - d / radius;
      const ux = d > 0.1 ? dx / d : 1, uz = d > 0.1 ? dz / d : 0;
      hurt(n, ux * (18 * k + 6), uz * (18 * k + 6), true, Math.round(120 * k), { vy: 4.5 + 4.5 * k, hitZone: 'chest', duration: 5.5 });
    }
  }

  /* Onda expansiva a policías */
  for (let i = 0; i < world.cops.length; i++) {
    const o = world.cops[i].of;
    if (!o) continue;
    const dx = o.x - ex, dz = o.z - ez;
    const d = Math.hypot(dx, dz);
    if (d < radius) {
      const k = 1 - d / radius;
      const ux = d > 0.1 ? dx / d : 1, uz = d > 0.1 ? dz / d : 0;
      hitOfficer(o, ux, uz, 18 * k + 6, { vy: 4.5 + 4 * k, hitZone: 'chest', duration: 5.5 });
    }
  }
  for (let i = 0; i < looseOfficers.length; i++) {
    const o = looseOfficers[i];
    if (!o) continue;
    const dx = o.x - ex, dz = o.z - ez;
    const d = Math.hypot(dx, dz);
    if (d < radius) {
      const k = 1 - d / radius;
      const ux = d > 0.1 ? dx / d : 1, uz = d > 0.1 ? dz / d : 0;
      hitOfficer(o, ux, uz, 18 * k + 6, { vy: 4.5 + 4 * k, hitZone: 'chest', duration: 5.5 });
    }
  }

  /* Onda expansiva a turros */
  for (let i = 0; i < world.TUR.length; i++) {
    const tr = world.TUR[i];
    for (let j = 0; j < tr.ps.length; j++) {
      const g = tr.ps[j];
      const dx = g.position.x - ex, dz = g.position.z - ez;
      const d = Math.hypot(dx, dz);
      if (d < radius) {
        const k = 1 - d / radius;
        const ux = d > 0.1 ? dx / d : 1, uz = d > 0.1 ? dz / d : 0;
        turHit(tr, g, ux * (18 * k + 6), uz * (18 * k + 6), { vy: 4.5 + 4 * k, hitZone: 'chest', duration: 5.0 });
      }
    }
  }
}
