/* ===== src/entities/zombies.js — Llave de la mansión, dealer Palanca, plano zombi y jefe de la mansión ===== */
import { GameState, PERSON_SCALE, cl, pick, rnd } from '../state.js';
import { INTERIORS_ROOT, M, UNIT_BOX, WORLD_ROOT, disposeObj, markShared } from '../graphics.js';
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
  if (G.inside >= 0 || P.veh || mansion.hasDoorKey || !kd || !kd.active || !kd.landed || kd.pickupCd > 0) return null;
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
const ZOMBIE_BEST_KEY = 'gtac_zbest';
let _zombiePlaneRoot = null;

/* Geometrías y materiales compartidos para pickups brillantes en Otro Plano (cero fugas GPU) */
const ZDROP_HALO_GEO = markShared(new THREE.TorusGeometry(0.46, 0.045, 8, 22));
const ZDROP_CORE_MATS = {
  med:      markShared(new THREE.MeshBasicMaterial({ color: 0xf5fff5 })),
  medCross: markShared(new THREE.MeshBasicMaterial({ color: 0x00e676 })),
  armor:    markShared(new THREE.MeshBasicMaterial({ color: 0x29b6f6 })),
  armorRim: markShared(new THREE.MeshBasicMaterial({ color: 0x81d4fa })),
  ammo:     markShared(new THREE.MeshBasicMaterial({ color: 0xffb300 })),
  ammoBand: markShared(new THREE.MeshBasicMaterial({ color: 0xffe082 })),
  cash:     markShared(new THREE.MeshBasicMaterial({ color: 0x4caf50 })),
  cashBand: markShared(new THREE.MeshBasicMaterial({ color: 0xc8e6c9 })),
  eliteEye: markShared(new THREE.MeshBasicMaterial({ color: 0xff1744 }))
};
const ZDROP_HALO_MATS = {
  med:   markShared(new THREE.MeshBasicMaterial({ color: 0x00e676, transparent: true, opacity: 0.82 })),
  armor: markShared(new THREE.MeshBasicMaterial({ color: 0x29b6f6, transparent: true, opacity: 0.85 })),
  ammo:  markShared(new THREE.MeshBasicMaterial({ color: 0xffca28, transparent: true, opacity: 0.85 })),
  cash:  markShared(new THREE.MeshBasicMaterial({ color: 0x69f0ae, transparent: true, opacity: 0.82 }))
};

function loadZombieBestWave() {
  try {
    const v = parseInt(localStorage.getItem(ZOMBIE_BEST_KEY) || '0', 10);
    return Number.isFinite(v) && v > 0 ? v : 0;
  } catch (_) {
    return 0;
  }
}

function saveZombieBestWave(wave) {
  try {
    localStorage.setItem(ZOMBIE_BEST_KEY, String(Math.max(0, wave | 0)));
  } catch (_) {}
}

function calcZombieWaveBonus(wave) {
  const w = Math.max(1, wave | 0);
  return Math.round(75 * w + 25 * w * w);
}

function calcElitesForWave(wave) {
  if (wave < 2) return 0;
  return Math.min(6, Math.max(1, Math.floor(wave * 0.75)));
}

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
  zp.elitesToSpawn = 0;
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
  zp.elitesToSpawn = 0;
  zp.spawnT = 0.8;
  zp.intermissionT = 0;
  zp.bestWave = loadZombieBestWave();
  const bestTxt = zp.bestWave > 0 ? (' · 🏆 Récord: Oleada ' + zp.bestWave) : '';
  entCtx._say('🧟 OLEADA 1 · AK-47 Silenciada (balas infinitas)' + bestTxt);
}

function spawnZombieDrop(x, z, forcedType = null) {
  const zp = GameState.runtime.zombiePlane;
  if (!zp || zp.drops.length >= 20) return;
  let type = forcedType;
  if (!type) {
    const r = Math.random();
    if (r < 0.34) type = 'med';
    else if (r < 0.62) type = 'armor';
    else if (r < 0.84) type = 'ammo';
    else type = 'cash';
  }

  const dx = cl(x, ZOMBIE_PLANE_CX - ZOMBIE_PLANE_HALF + 2, ZOMBIE_PLANE_CX + ZOMBIE_PLANE_HALF - 2);
  const dz = cl(z, ZOMBIE_PLANE_CZ - ZOMBIE_PLANE_HALF + 2, ZOMBIE_PLANE_CZ + ZOMBIE_PLANE_HALF - 2);

  const g = new THREE.Group();
  const itemGrp = new THREE.Group();

  if (type === 'med') {
    const box = new THREE.Mesh(UNIT_BOX, ZDROP_CORE_MATS.med);
    box.scale.set(0.46, 0.24, 0.36);
    const crossH = new THREE.Mesh(UNIT_BOX, ZDROP_CORE_MATS.medCross);
    crossH.scale.set(0.26, 0.27, 0.09);
    const crossV = new THREE.Mesh(UNIT_BOX, ZDROP_CORE_MATS.medCross);
    crossV.scale.set(0.09, 0.27, 0.26);
    itemGrp.add(box, crossH, crossV);
  } else if (type === 'armor') {
    const plate = new THREE.Mesh(UNIT_BOX, ZDROP_CORE_MATS.armor);
    plate.scale.set(0.42, 0.44, 0.22);
    const trim = new THREE.Mesh(UNIT_BOX, ZDROP_CORE_MATS.armorRim);
    trim.scale.set(0.46, 0.12, 0.26);
    trim.position.y = 0.06;
    itemGrp.add(plate, trim);
  } else if (type === 'ammo') {
    const crate = new THREE.Mesh(UNIT_BOX, ZDROP_CORE_MATS.ammo);
    crate.scale.set(0.48, 0.28, 0.34);
    const band = new THREE.Mesh(UNIT_BOX, ZDROP_CORE_MATS.ammoBand);
    band.scale.set(0.50, 0.08, 0.36);
    band.position.y = 0.03;
    itemGrp.add(crate, band);
  } else {
    const bill = new THREE.Mesh(UNIT_BOX, ZDROP_CORE_MATS.cash);
    bill.scale.set(0.48, 0.16, 0.28);
    const band = new THREE.Mesh(UNIT_BOX, ZDROP_CORE_MATS.cashBand);
    band.scale.set(0.14, 0.18, 0.30);
    itemGrp.add(bill, band);
  }
  itemGrp.position.y = 0.42;

  const halo = new THREE.Mesh(ZDROP_HALO_GEO, ZDROP_HALO_MATS[type] || ZDROP_HALO_MATS.cash);
  halo.rotation.x = Math.PI * 0.5;
  halo.position.y = 0.08;

  g.add(itemGrp, halo);
  g.position.set(dx, 0, dz);
  getZombiePlaneRoot().add(g);
  zp.drops.push({ m: g, itemGrp, halo, x: dx, z: dz, type, spin: rnd(0, 6.28), life: 45 });
}

function spawnWaveSupplyDrops() {
  const { P } = GameState;
  const needMed = P.hp < 75;
  const needArm = (P.arm || 0) < 60;
  const firstType = needMed ? 'med' : (needArm ? 'armor' : 'med');
  const secondType = needArm && firstType !== 'armor' ? 'armor' : 'ammo';
  const a1 = rnd(0, Math.PI * 2);
  const a2 = a1 + Math.PI + rnd(-0.4, 0.4);
  const r1 = rnd(4.5, 7.5);
  const r2 = rnd(4.5, 7.5);
  spawnZombieDrop(P.x + Math.cos(a1) * r1, P.z + Math.sin(a1) * r1, firstType);
  spawnZombieDrop(P.x + Math.cos(a2) * r2, P.z + Math.sin(a2) * r2, secondType);
}

function spawnEdgeZombie(wave, isElite = false) {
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
    isElite ? pick([0x7b1fa2, 0xb71c1c, 0x1a1a2e]) : pick([0xe53935, 0x43a047, 0xfdd835, 0x8e24aa, 0xff7043, 0xeeeeee, 0x1e88e5]),
    isElite ? 0x111116 : pick([0x333333, 0x1a237e, 0x4e342e, 0x263238]),
    isElite ? 0x5c7a58 : pick([0x7fa074, 0x8ea885, 0x9eb092, 0x6f8f68]),
    getZombiePlaneRoot(),
    { style: isElite ? 'jacket' : (Math.random() < 0.35 ? 'jacket' : 'casual'), varyBuild: !isElite }
  );
  if (isElite) {
    m.scale.setScalar(PERSON_SCALE * 1.18);
    if (m.rig) m.rig.baseScale = PERSON_SCALE * 1.18;
    const crown = new THREE.Mesh(UNIT_BOX, ZDROP_CORE_MATS.eliteEye);
    crown.scale.set(0.32, 0.08, 0.32);
    crown.position.set(0, 1.92, 0);
    if (m.rig && m.rig.bones && m.rig.bones.head) {
      crown.position.set(0, 0.34, 0);
      m.rig.bones.head.add(crown);
    } else {
      m.add(crown);
    }
  }
  setF(m, pick([3, 5]));
  m.position.set(x, 0, z);
  m.rotation.y = Math.atan2(P.x - x, P.z - z);

  zp.zombies.push({
    m,
    x,
    z,
    ph: rnd(0, 6),
    hp: isElite ? (120 + Math.min(140, (wave - 1) * 20)) : (55 + Math.min(75, (wave - 1) * 9)),
    speed: isElite ? (rnd(2.85, 3.65) + Math.min(1.6, (wave - 1) * 0.14)) : (rnd(2.35, 3.25) + Math.min(1.75, (wave - 1) * 0.16)),
    atkCd: 0.4,
    atkDmg: isElite ? 18 : 12,
    elite: isElite ? 1 : 0,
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
  const appliedDmg = z.elite && dmgAmt >= 900 ? Math.max(95, z.hp * 0.65) : dmgAmt;
  z.hp = Math.max(0, z.hp - appliedDmg);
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
  const killPay = z.elite ? 75 : 25;
  P.money += killPay;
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
  if (z.elite) {
    spawnSparks(z.x, 1.15, z.z, 20, 0xff5252);
    entCtx._snd('cash');
    entCtx._say('💀 ¡Zombi Élite eliminado! +$' + killPay + ' · soltó suministros');
    spawnZombieDrop(z.x, z.z, pick(['armor', 'med', 'ammo']));
  } else if (Math.random() < 0.30) {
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
      const spawnElite = (zp.elitesToSpawn || 0) > 0 && (zp.toSpawn <= zp.elitesToSpawn || Math.random() < 0.32);
      if (spawnElite) zp.elitesToSpawn--;
      spawnEdgeZombie(zp.wave, spawnElite);
      zp.toSpawn--;
      livingCount++;
      zp.spawnT = Math.max(0.30, 0.85 - zp.wave * 0.04);
    }
  } else if (livingCount === 0) {
    if (zp.intermissionT <= 0) {
      zp.intermissionT = 3.4;
      const bonus = calcZombieWaveBonus(zp.wave);
      P.money += bonus;
      const prevBest = zp.bestWave || loadZombieBestWave();
      const isNewBest = zp.wave > prevBest;
      if (isNewBest) {
        zp.bestWave = zp.wave;
        saveZombieBestWave(zp.wave);
      } else {
        zp.bestWave = prevBest;
      }
      spawnWaveSupplyDrops();
      spawnSparks(P.x, 1.25, P.z, 20, isNewBest ? 0xffd54f : 0x69f0ae);
      entCtx._snd('cash');
      entCtx._snd(isNewBest ? 'keyPickup' : 'notif');
      const recTag = isNewBest
        ? ' · 🏆 ¡NUEVO RÉCORD!'
        : (' · Récord: Oleada ' + zp.bestWave);
      entCtx._say('🔥 ¡OLEADA ' + zp.wave + ' SUPERADA! +$' + bonus + recTag + ' · 📦 Suministros en la arena');
    } else {
      zp.intermissionT -= dt;
      if (zp.intermissionT <= 0) {
        zp.wave++;
        zp.toSpawn = 5 + (zp.wave - 1) * 3;
        zp.elitesToSpawn = calcElitesForWave(zp.wave);
        zp.spawnT = 0.4;
        entCtx._snd('roar');
        const eliteMsg = zp.elitesToSpawn > 0
          ? (' · ' + zp.elitesToSpawn + (zp.elitesToSpawn === 1 ? ' Élite' : ' Élites'))
          : '';
        entCtx._say('🧟 ¡OLEADA ' + zp.wave + '! (' + zp.toSpawn + ' zombis' + eliteMsg + ')');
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
    if (dist < (z.elite ? 1.55 : 1.35) && z.atkCd <= 0 && P.hp > 0) {
      z.atkCd = z.elite ? 0.95 : 1.05;
      dmg(z.atkDmg || 12);
      entCtx._snd('punch');
      entCtx._snd('ouch');
    }
  }

  const drops = zp.drops;
  for (let i = drops.length - 1; i >= 0; i--) {
    const d = drops[i];
    d.spin += dt * 2.8;
    d.life = (d.life != null ? d.life : 45) - dt;
    if (d.life <= 0) {
      disposeObj(d.m);
      drops.splice(i, 1);
      continue;
    }
    if (d.itemGrp) {
      d.itemGrp.rotation.y = d.spin;
      d.itemGrp.position.y = 0.44 + Math.sin(d.spin * 1.6) * 0.11;
    } else {
      d.m.rotation.y = d.spin;
      d.m.position.y = 0.35 + Math.sin(d.spin * 1.5) * 0.08;
    }
    if (d.halo) {
      const pulse = 1 + Math.sin(d.spin * 2.2) * 0.12;
      d.halo.scale.set(pulse, pulse, 1);
    }
    if (Math.hypot(d.x - P.x, d.z - P.z) < 1.55) {
      if (d.type === 'med') {
        if (P.hp < 100) {
          P.hp = Math.min(100, P.hp + 35);
          entCtx._snd('keyPickup');
          spawnSparks(d.x, 0.7, d.z, 12, 0x00e676);
          entCtx._say('🩹 Botiquín · +35 vida');
        } else {
          P.money += 40;
          entCtx._snd('cash');
          spawnSparks(d.x, 0.7, d.z, 10, 0x00e676);
          entCtx._say('🩹 Vida llena · +$40');
        }
      } else if (d.type === 'armor') {
        if ((P.arm || 0) < 100) {
          P.arm = Math.min(100, (P.arm || 0) + 35);
          entCtx._snd('keyPickup');
          spawnSparks(d.x, 0.7, d.z, 12, 0x29b6f6);
          entCtx._say('🦺 Blindaje · +35 armadura');
        } else {
          P.money += 45;
          entCtx._snd('cash');
          spawnSparks(d.x, 0.7, d.z, 10, 0x29b6f6);
          entCtx._say('🦺 Armadura llena · +$45');
        }
      } else if (d.type === 'ammo') {
        const extraBullets = 45;
        P.ammo = (P.ammo || 0) + extraBullets;
        if (zp.savedLoadout) zp.savedLoadout.ammo = (zp.savedLoadout.ammo || 0) + extraBullets;
        P.sp = Math.max(P.sp || 0, 8);
        entCtx._snd('click');
        spawnSparks(d.x, 0.7, d.z, 14, 0xffca28);
        entCtx._say('📦 +' + extraBullets + ' balas de reserva · ⚡ Adrenalina 8s');
      } else {
        const cashAmt = 40 + (zp.wave || 1) * 15;
        P.money += cashAmt;
        entCtx._snd('cash');
        spawnSparks(d.x, 0.7, d.z, 10, 0x69f0ae);
        entCtx._say('💵 +$' + cashAmt);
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
