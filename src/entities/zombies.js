/* ===== src/entities/zombies.js — Llave de la mansión, dealer Palanca, plano zombi y jefe de la mansión ===== */
import { GameState, PERSON_SCALE, cl, pick, rnd } from '../state.js';
import { INTERIORS_ROOT, M, UNIT_BOX, WORLD_ROOT, disposeObj } from '../graphics.js';
import { label, onSlab } from '../world.js';
import { animateHumanoid, resetHumanoidPose, setF } from '../humanoid.js';
import { RagdollSystem } from '../ragdoll.js';
import { entCtx } from './shared.js';
import { person } from './builders.js';
import { spawnDirectionalBlood, spawnSparks } from './fx.js';
import { dmg } from './damage.js';
import { idle } from './weapons.js';

export function dropMansionDoorKey(x, z) {
  const { P, runtime } = GameState;
  const kd = runtime.mansionKeyDrop;
  if (!kd || GameState.mansion.hasDoorKey) return;
  const baseY = onSlab(x, z);
  let dx = x - P.x;
  let dz = z - P.z;
  const len = Math.hypot(dx, dz);
  if (len > 0.05) {
    dx /= len;
    dz /= len;
  } else {
    const ang = rnd(0, Math.PI * 2);
    dx = Math.cos(ang);
    dz = Math.sin(ang);
  }
  kd.x = x;
  kd.z = z;
  kd.y = baseY + 1.25;
  kd.vx = dx * 3.8;
  kd.vz = dz * 3.8;
  kd.vy = 4.6;
  kd.spin = 0;
  kd.landed = 0;
  kd.pickupCd = 1.0;
  kd.active = 1;
  kd.m.position.set(kd.x, kd.y, kd.z);
  kd.m.visible = true;
  if (kd.lb) {
    kd.lb.position.set(kd.x, kd.y + 1.15, kd.z);
    kd.lb.visible = true;
  }
  spawnSparks(x, baseY + 1.1, z, 16, 0xffd54a);
}

export function mansionDoorKeyNear() {
  const { P, G, runtime, mansion } = GameState;
  const kd = runtime.mansionKeyDrop;
  if (G.inside || P.veh || mansion.hasDoorKey || !kd || !kd.active || !kd.landed || kd.pickupCd > 0) return null;
  return Math.hypot(kd.x - P.x, kd.z - P.z) < 2.8 ? kd : null;
}

export function pickupMansionDoorKey() {
  const { runtime, mansion } = GameState;
  const kd = runtime.mansionKeyDrop;
  if (!kd || !kd.active || mansion.hasDoorKey) return false;
  kd.active = 0;
  kd.landed = 0;
  kd.pickupCd = 0;
  kd.vx = 0;
  kd.vy = 0;
  kd.vz = 0;
  kd.m.visible = false;
  if (kd.lb) kd.lb.visible = false;
  mansion.hasDoorKey = 1;
  GameState.hooks?.syncMansion?.();
  entCtx._snd('keyPickup');
  spawnSparks(kd.x, onSlab(kd.x, kd.z) + 0.9, kd.z, 18, 0xffd54a);
  entCtx._say('🗝️ ¡Agarraste la llave de la Mansión Privada!');
  return true;
}

export function hidePalancaDealer() {
  const dealer = GameState.runtime.palancaDealer;
  if (dealer) {
    dealer.active = false;
    dealer.timer = 0;
    if (dealer.m) dealer.m.visible = false;
  }
  if (GameState.world.palancaShop) {
    GameState.world.palancaShop.active = false;
  }
}

export function summonPalancaDealer() {
  const { world, runtime } = GameState;
  const door = world.palancaDoor;
  const shop = world.palancaShop;
  if (!door || !shop) return;

  let dealer = runtime.palancaDealer;
  if (!dealer) {
    const m = person(0x2b1d2e, 0x161820, 0xd69f72, WORLD_ROOT, { style: 'jacket', hair: 1, hairCol: 0x141210 });
    label('🚬 PALANCA $450', 0, 2.35, 0, 0.25, m, false);
    m.visible = false;
    dealer = { m, active: false, timer: 0, x: door.npcX, y: 0, z: door.npcZ, rotY: door.rotY };
    runtime.palancaDealer = dealer;
  }

  const wasActive = dealer.active;
  dealer.x = door.npcX;
  dealer.z = door.npcZ;
  dealer.y = onSlab(door.npcX, door.npcZ);
  dealer.rotY = door.rotY;
  dealer.timer = 14;
  dealer.active = true;
  dealer.m.position.set(dealer.x, dealer.y, dealer.z);
  dealer.m.rotation.set(0, dealer.rotY, 0);
  dealer.m.visible = true;
  shop.x = dealer.x;
  shop.z = dealer.z;
  shop.npc = dealer.m;
  shop.active = true;
  const sinR = Math.sin(door.rotY), cosR = Math.cos(door.rotY);
  shop.cam = [dealer.x + 3.0 * sinR + 0.5 * cosR, dealer.y + 1.85 * PERSON_SCALE, dealer.z + 3.0 * cosR - 0.5 * sinR];
  shop.look = [dealer.x, dealer.y + 1.45 * PERSON_SCALE, dealer.z];
  if (!wasActive) {
    entCtx._say('🚪 Salió alguien de la casa... acercate con [E]');
  }
}

export function updatePalancaDealer(dt) {
  const { G, P, SH, runtime, world } = GameState;
  const dealer = runtime.palancaDealer;
  if (!dealer || !dealer.active) return;
  if (G.inside >= 0) {
    hidePalancaDealer();
    return;
  }
  const dx = P.x - dealer.x;
  const dz = P.z - dealer.z;
  dealer.rotY = Math.atan2(dx, dz);
  dealer.m.rotation.y = dealer.rotY;
  idle(dealer.m, dt, false);

  if (SH.open && SH.s === world.palancaShop) return;
  dealer.timer -= dt;
  if (dealer.timer <= 0) {
    const dist = Math.hypot(dx, dz);
    hidePalancaDealer();
    if (dist < 18) entCtx._say('🚪 El vendedor volvió adentro');
  }
}

const ZOMBIE_PLANE_CX = 3600;
const ZOMBIE_PLANE_CZ = 2000;
const ZOMBIE_PLANE_HALF = 38.2;
let _zombiePlaneRoot = null;

function getZombiePlaneRoot() {
  if (!_zombiePlaneRoot) {
    _zombiePlaneRoot = new THREE.Group();
    _zombiePlaneRoot.userData.ignoreBullets = true;
    INTERIORS_ROOT.add(_zombiePlaneRoot);
  }
  return _zombiePlaneRoot;
}

export function exitZombiePlane() {
  const { P, runtime } = GameState;
  const zp = runtime.zombiePlane;
  if (!zp) return;
  for (let i = 0; i < zp.zombies.length; i++) {
    const z = zp.zombies[i];
    if (z && z.m) {
      RagdollSystem.stop(z.m);
      disposeObj(z.m);
    }
  }
  zp.zombies.length = 0;
  for (let i = 0; i < zp.drops.length; i++) {
    const d = zp.drops[i];
    if (d && d.m) disposeObj(d.m);
  }
  zp.drops.length = 0;
  if (zp.savedLoadout) {
    const lo = zp.savedLoadout;
    P.guns = Object.assign({}, lo.guns);
    P.cur = lo.cur;
    P.hold = lo.hold;
    P.ammo = lo.ammo;
    zp.savedLoadout = null;
  }
  zp.active = 0;
  zp.wave = 0;
  zp.kills = 0;
  zp.toSpawn = 0;
  zp.spawnT = 0;
  zp.intermissionT = 0;
}

export function enterZombiePlane() {
  const { P, runtime } = GameState;
  const zp = runtime.zombiePlane;
  if (!zp) return;
  if (zp.active) exitZombiePlane();
  zp.savedLoadout = {
    guns: Object.assign({}, P.guns),
    cur: P.cur,
    hold: P.hold,
    ammo: P.ammo
  };
  P.guns.ak = 1;
  P.cur = 'ak';
  P.hold = 'ak';
  zp.active = 1;
  zp.wave = 1;
  zp.kills = 0;
  zp.toSpawn = 5;
  zp.spawnT = 0.8;
  zp.intermissionT = 0;
  entCtx._say('🧟 Oleada 1 · AK-47 Silenciada (balas infinitas)');
}

function spawnZombieDrop(x, z) {
  const zp = GameState.runtime.zombiePlane;
  if (!zp || zp.drops.length >= 16) return;
  const isMed = Math.random() < 0.5;
  const g = new THREE.Group();
  if (isMed) {
    const box = new THREE.Mesh(UNIT_BOX, M(0xffffff));
    box.scale.set(0.46, 0.24, 0.36);
    const crossH = new THREE.Mesh(UNIT_BOX, M(0x2e7d32));
    crossH.scale.set(0.24, 0.26, 0.09);
    const crossV = new THREE.Mesh(UNIT_BOX, M(0x2e7d32));
    crossV.scale.set(0.09, 0.26, 0.24);
    g.add(box, crossH, crossV);
  } else {
    const bill = new THREE.Mesh(UNIT_BOX, M(0x43a047));
    bill.scale.set(0.48, 0.14, 0.28);
    g.add(bill);
  }
  g.position.set(x, 0.35, z);
  getZombiePlaneRoot().add(g);
  zp.drops.push({ m: g, x, z, type: isMed ? 'med' : 'cash', spin: rnd(0, 6) });
}

function spawnEdgeZombie(wave) {
  const { P, runtime } = GameState;
  const zp = runtime.zombiePlane;
  if (!zp) return;

  let edge = (Math.random() * 4) | 0;
  let x = ZOMBIE_PLANE_CX;
  let z = ZOMBIE_PLANE_CZ;
  for (let tries = 0; tries < 2; tries++) {
    if (edge === 0) {
      x = rnd(ZOMBIE_PLANE_CX - ZOMBIE_PLANE_HALF, ZOMBIE_PLANE_CX + ZOMBIE_PLANE_HALF);
      z = ZOMBIE_PLANE_CZ - ZOMBIE_PLANE_HALF;
    } else if (edge === 1) {
      x = rnd(ZOMBIE_PLANE_CX - ZOMBIE_PLANE_HALF, ZOMBIE_PLANE_CX + ZOMBIE_PLANE_HALF);
      z = ZOMBIE_PLANE_CZ + ZOMBIE_PLANE_HALF;
    } else if (edge === 2) {
      x = ZOMBIE_PLANE_CX - ZOMBIE_PLANE_HALF;
      z = rnd(ZOMBIE_PLANE_CZ - ZOMBIE_PLANE_HALF, ZOMBIE_PLANE_CZ + ZOMBIE_PLANE_HALF);
    } else {
      x = ZOMBIE_PLANE_CX + ZOMBIE_PLANE_HALF;
      z = rnd(ZOMBIE_PLANE_CZ - ZOMBIE_PLANE_HALF, ZOMBIE_PLANE_CZ + ZOMBIE_PLANE_HALF);
    }
    if (Math.hypot(x - P.x, z - P.z) >= 12) break;
    edge = (edge + 1) % 4;
  }

  const m = person(
    pick([0xe53935, 0x43a047, 0xfdd835, 0x8e24aa, 0xff7043, 0xeeeeee, 0x1e88e5]),
    pick([0x333333, 0x1a237e, 0x4e342e, 0x263238]),
    pick([0x7fa074, 0x8ea885, 0x9eb092, 0x6f8f68]),
    getZombiePlaneRoot(),
    { style: Math.random() < 0.35 ? 'jacket' : 'casual', varyBuild: true }
  );
  setF(m, pick([3, 5]));
  m.position.set(x, 0, z);
  m.rotation.y = Math.atan2(P.x - x, P.z - z);

  zp.zombies.push({
    m,
    x,
    z,
    ph: rnd(0, 6),
    hp: 55 + Math.min(65, (wave - 1) * 8),
    speed: rnd(2.35, 3.25) + Math.min(1.75, (wave - 1) * 0.16),
    atkCd: 0.4,
    dead: 0,
    dn: 0
  });
}

export function hurtZombie(z, vx, vz, dmgAmt, hitOpts = null) {
  const { P, runtime } = GameState;
  const zp = runtime.zombiePlane;
  if (!z || !zp) return;
  const o = hitOpts || {};
  const hitZone = o.hitZone || 'chest';
  const isUppercut = !!o.isUppercut;
  const vy = o.vy != null ? o.vy : (o.isBat ? 3.8 : 2.1);

  if (z.dead || RagdollSystem.isActive(z.m)) {
    if (RagdollSystem.isActive(z.m)) {
      RagdollSystem.impulse(z.m, vx * 0.85, vy * 0.75, vz * 0.85, hitZone, o);
    }
    return;
  }

  const spd = Math.hypot(vx, vz) || 1;
  const spX = o.pointX != null ? o.pointX : z.x;
  const spY = o.pointY != null ? o.pointY : (1.1 * PERSON_SCALE);
  const spZ = o.pointZ != null ? o.pointZ : z.z;
  z.hp = Math.max(0, z.hp - dmgAmt);
  spawnDirectionalBlood(spX, spY, spZ, z.hp <= 0 ? 18 : 10, vx / spd, 0.25, vz / spd);

  if (z.hp > 0) {
    z.x = cl(z.x + vx * 0.025, ZOMBIE_PLANE_CX - ZOMBIE_PLANE_HALF, ZOMBIE_PLANE_CX + ZOMBIE_PLANE_HALF);
    z.z = cl(z.z + vz * 0.025, ZOMBIE_PLANE_CZ - ZOMBIE_PLANE_HALF, ZOMBIE_PLANE_CZ + ZOMBIE_PLANE_HALF);
    z.m.position.set(z.x, 0, z.z);
    return;
  }

  z.dead = 1;
  z.dn = 2.6;
  zp.kills++;
  P.money += 25;
  setF(z.m, 4);
  RagdollSystem.trigger(z.m, {
    vx,
    vy: Math.max(vy, 2.5),
    vz,
    hitZone,
    nodeA: o.nodeA,
    nodeB: o.nodeB,
    segT: o.segT,
    isUppercut,
    duration: 99,
    stayDown: true
  });
  if (Math.random() < 0.28) {
    spawnZombieDrop(z.x, z.z);
  }
}

export function updateZombiePlane(dt) {
  const { G, P, runtime } = GameState;
  const zp = runtime.zombiePlane;
  if (!zp || !zp.active || G.inside !== 10) return;

  const zombies = zp.zombies;
  let livingCount = 0;
  for (let i = 0; i < zombies.length; i++) {
    if (!zombies[i].dead) livingCount++;
  }

  if (zp.toSpawn > 0) {
    zp.spawnT -= dt;
    if (zp.spawnT <= 0 && livingCount < 16) {
      spawnEdgeZombie(zp.wave);
      zp.toSpawn--;
      livingCount++;
      zp.spawnT = Math.max(0.32, 0.85 - zp.wave * 0.04);
    }
  } else if (livingCount === 0) {
    if (zp.intermissionT <= 0) {
      zp.intermissionT = 3.0;
      const bonus = 50 * zp.wave;
      P.money += bonus;
      entCtx._say('🧟 ¡Oleada ' + zp.wave + ' superada! +$' + bonus);
    } else {
      zp.intermissionT -= dt;
      if (zp.intermissionT <= 0) {
        zp.wave++;
        zp.toSpawn = 5 + (zp.wave - 1) * 3;
        zp.spawnT = 0.4;
        entCtx._say('🧟 ¡Oleada ' + zp.wave + '!');
      }
    }
  }

  for (let i = zombies.length - 1; i >= 0; i--) {
    const z = zombies[i];
    if (z.dead) {
      z.dn -= dt;
      if (z.dn <= 0) {
        RagdollSystem.stop(z.m);
        disposeObj(z.m);
        zombies.splice(i, 1);
      }
      continue;
    }

    const dx = P.x - z.x;
    const dz = P.z - z.z;
    const dist = Math.hypot(dx, dz) || 1;
    let mx = dx / dist;
    let mz = dz / dist;

    /* Separación suave entre zombis para que no se amontonen en un solo punto */
    for (let j = 0; j < zombies.length; j++) {
      if (j === i || zombies[j].dead) continue;
      const oz = zombies[j];
      const sx = z.x - oz.x;
      const sz = z.z - oz.z;
      const d2 = sx * sx + sz * sz;
      if (d2 > 1e-4 && d2 < 1.1) {
        const d = Math.sqrt(d2);
        const push = (1.05 - d) * 1.4;
        mx += (sx / d) * push;
        mz += (sz / d) * push;
      }
    }
    const mLen = Math.hypot(mx, mz) || 1;
    if (dist > 0.95) {
      z.x = cl(z.x + (mx / mLen) * z.speed * dt, ZOMBIE_PLANE_CX - ZOMBIE_PLANE_HALF, ZOMBIE_PLANE_CX + ZOMBIE_PLANE_HALF);
      z.z = cl(z.z + (mz / mLen) * z.speed * dt, ZOMBIE_PLANE_CZ - ZOMBIE_PLANE_HALF, ZOMBIE_PLANE_CZ + ZOMBIE_PLANE_HALF);
    }

    z.m.position.set(z.x, 0, z.z);
    z.m.rotation.y = Math.atan2(dx, dz);
    z.ph += dt * z.speed * 1.45;
    animateHumanoid(z.m, 'walk', { ph: z.ph, speed: z.speed, lockArmL: true, lockArmR: true }, dt);
    if (z.m.rig && z.m.rig.bones) {
      const b = z.m.rig.bones;
      const sway = Math.sin(z.ph * 0.5) * 0.12;
      b.upperArmL.rotation.set(-2.22 + sway, 0.08, -0.14);
      b.lowerArmL.rotation.set(-0.28, 0, 0);
      b.upperArmR.rotation.set(-2.22 - sway, -0.08, 0.14);
      b.lowerArmR.rotation.set(-0.28, 0, 0);
    }

    if (z.atkCd > 0) z.atkCd -= dt;
    if (dist < 1.35 && z.atkCd <= 0 && P.hp > 0) {
      z.atkCd = 1.05;
      dmg(12);
      entCtx._snd('punch');
      entCtx._snd('ouch');
    }
  }

  const drops = zp.drops;
  for (let i = drops.length - 1; i >= 0; i--) {
    const d = drops[i];
    d.spin += dt * 2.6;
    d.m.rotation.y = d.spin;
    d.m.position.y = 0.35 + Math.sin(d.spin * 1.5) * 0.08;
    if (Math.hypot(d.x - P.x, d.z - P.z) < 1.35) {
      if (d.type === 'med') {
        if (P.hp < 100) {
          P.hp = Math.min(100, P.hp + 25);
          entCtx._say('🩹 +25 vida');
        } else {
          P.money += 15;
          entCtx._say('🩹 Vida llena · +$15');
        }
      } else {
        P.money += 35;
        entCtx._snd('cash');
        entCtx._say('💵 +$35');
      }
      disposeObj(d.m);
      drops.splice(i, 1);
    }
  }
}

export function syncMansionBossState() {
  const { runtime, mansion } = GameState;
  const boss = runtime.mansionBoss;
  const kd = runtime.mansionKeyDrop;
  const hasDoorKey = !!mansion.hasDoorKey;
  if (kd) {
    kd.active = 0;
    kd.landed = 0;
    kd.pickupCd = 0;
    kd.vx = 0;
    kd.vy = 0;
    kd.vz = 0;
    kd.m.visible = false;
    if (kd.lb) kd.lb.visible = false;
  }
  if (boss) {
    if (hasDoorKey) {
      boss.dead = 1;
      boss.dn = 0.5;
      boss.hp = 0;
      boss.aggro = 0;
      boss.m.visible = false;
      if (boss.lb) boss.lb.visible = false;
    } else {
      boss.dead = 0;
      boss.dn = 0;
      boss.hp = 100;
      boss.aggro = 0;
      boss.atkCd = 0;
      boss.vx = 0;
      boss.vz = 0;
      boss.x = boss.hx;
      boss.z = boss.hz;
      boss.ang = 0;
      boss.m.visible = true;
      RagdollSystem.stop(boss.m);
      resetHumanoidPose(boss.m);
      boss.m.rotation.set(0, 0, 0);
      boss.m.position.set(boss.x, onSlab(boss.x, boss.z), boss.z);
      setF(boss.m, 0);
      if (boss.lb) {
        boss.lb.position.set(boss.x, onSlab(boss.x, boss.z) + 3.0 * PERSON_SCALE, boss.z);
        boss.lb.visible = true;
      }
    }
  }
}
