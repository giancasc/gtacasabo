/* ===== src/entities/armory.js — Armería: mostrador, robo, vendedor y acciones ===== */
import { GameState, PERSON_SCALE, SCRATCH } from '../state.js';
import { onSlab, worldRefs } from '../world.js';
import { rayWall } from '../physics.js';
import { fireEnemyBullet } from '../ballistics.js';
import { entCtx } from './shared.js';
import { reportCrime } from './police.js';

const STARTER_AMMO = {
  pist: 30,
  esc: 16,
  smg: 45,
  ak: 60
};

/* ===== ARMERÍA FÍSICA: EXHIBIDORES, CARRITO, MOSTRADOR, ROBO Y VENDEDOR CON ESCOPETA ===== */
function clearArmoryCounterVisuals(arm) {
  if (!arm || !arm.counterItemsGroup) return;
  while (arm.counterItemsGroup.children.length > 0) {
    arm.counterItemsGroup.remove(arm.counterItemsGroup.children[0]);
  }
}

function rebuildArmoryCounterVisuals(arm) {
  if (!arm || !arm.counterItemsGroup) return;
  clearArmoryCounterVisuals(arm);
  const items = arm.onCounter;
  if (!items || !items.length) return;
  const count = items.length;
  const spacing = Math.min(0.68, 2.8 / Math.max(1, count));
  const startX = -((count - 1) * spacing) * 0.5;
  for (let i = 0; i < count; i++) {
    const it = items[i];
    const slot = new THREE.Group();
    slot.position.set(startX + i * spacing, 0.06, 0);
    if (it.kind === 'weapon' && arm.weaponTemplates && arm.weaponTemplates[it.gunKey]) {
      const m = arm.weaponTemplates[it.gunKey].clone(true);
      m.scale.setScalar(it.counterScale || 1.15);
      m.rotation.set(0, Math.PI * 0.5, -Math.PI * 0.5);
      slot.add(m);
    } else if (it.kind === 'ammo' && arm.makeAmmoBoxMesh) {
      const b = arm.makeAmmoBoxMesh(it.counterScale || 0.9);
      b.position.y = -0.06;
      slot.add(b);
    }
    arm.counterItemsGroup.add(slot);
  }
}

function grantArmoryItem(it) {
  const { P } = GameState;
  if (it.kind === 'weapon' && it.gunKey) {
    P.guns[it.gunKey] = 1;
    P.ammo = (P.ammo || 0) + (STARTER_AMMO[it.gunKey] || 30);
    P.cur = it.gunKey;
    P.hold = it.gunKey;
    if (GameState.hooks?.syncWeaponVisuals) GameState.hooks.syncWeaponVisuals();
  } else if (it.kind === 'ammo') {
    P.ammo = (P.ammo || 0) + (it.ammoAmt || 30);
  }
}

function restockArmoryDisplays(arm) {
  if (!arm || !arm.displays) return;
  for (const d of arm.displays) {
    d.available = true;
    d.restockT = 0;
    if (d.modelSlot) d.modelSlot.visible = true;
  }
}

function triggerArmoryTheft(arm) {
  if (!arm || !arm.cart.length) return;
  const stolenCount = arm.cart.length;
  for (const it of arm.cart) {
    grantArmoryItem(it);
  }
  arm.cart.length = 0;
  entCtx._snd('alarm');
  entCtx._snd('shotgun');
  entCtx._say('🚨 ¡Te fuiste sin pagar ' + stolenCount + (stolenCount === 1 ? ' ítem' : ' ítems') + '! El vendedor sacó la escopeta (2★)');
  reportCrime(2, 2, 'Robo en la Armería');

  const v = arm.vendor;
  if (v && !v.dead) {
    v.hostile = true;
    v.leavingCounter = true;
    v.shootCd = 0.7;
    if (v.gunGroup) v.gunGroup.visible = true;
  }
}

export function handleBulletHitArmoryVendor(v, dmgAmt, isHead, px, py, pz) {
  const arm = worldRefs.armory;
  if (!v || v.dead) return;
  const dmgFinal = (dmgAmt || 25) * (isHead ? 1.85 : 1);
  v.hp -= dmgFinal;
  if (v.hp <= 0) {
    v.hp = 0;
    v.dead = true;
    v.hostile = false;
    v.respawnT = 45;
    if (v.gunGroup) v.gunGroup.visible = false;
    if (v.m) {
      v.m.rotation.x = -Math.PI * 0.48;
      v.m.position.y = v.baseY + 0.15;
    }
    if (arm && arm.cart.length > 0) {
      for (const it of arm.cart) grantArmoryItem(it);
      arm.cart.length = 0;
    }
    entCtx._say('💀 Abatiste al vendedor · podés saquear las armas de la pared');
    reportCrime(2, 2, 'Ataque en la Armería');
    return;
  }
  if (!v.hostile) {
    v.hostile = true;
    v.leavingCounter = true;
    v.shootCd = 0.55;
    if (v.gunGroup) v.gunGroup.visible = true;
    entCtx._say('¡El vendedor sacó su escopeta!');
    reportCrime(1, 1, 'Agresión al vendedor');
  }
  if (arm && arm.onCounter.length && !isHead) {
    /* Mantener los ítems en el mostrador */
  }
}

export function armoryActionNear() {
  const { P, G } = GameState;
  if (G.inside >= 0 || P.veh) return null;
  const arm = worldRefs.armory;
  if (!arm || !arm.vendor) return null;

  const vendorDead = !!arm.vendor.dead;

  /* 1. Cercanía al mostrador */
  const cDist = Math.hypot(P.x - arm.counter.x, P.z - arm.counter.z);
  if (cDist < arm.counter.r) {
    if (vendorDead) {
      if (arm.onCounter.length > 0) {
        const count = arm.onCounter.length;
        return {
          type: 'armoryLootCounter',
          label: 'SAQUEAR MOSTRADOR (' + count + (count === 1 ? ' ítem)' : ' ítems)'),
          run: () => {
            for (const it of arm.onCounter) grantArmoryItem(it);
            arm.onCounter.length = 0;
            clearArmoryCounterVisuals(arm);
            entCtx._snd('click');
            entCtx._say('🔫 ¡Saqueaste ' + count + (count === 1 ? ' ítem' : ' ítems') + ' del mostrador!');
            reportCrime(2, 1, 'Saqueo en la Armería');
          }
        };
      }
    } else {
      if (arm.cart.length > 0) {
        const totalCart = arm.cart.reduce((s, it) => s + it.price, 0);
        const count = arm.cart.length;
        return {
          type: 'armoryPlace',
          label: 'APOYAR EN MOSTRADOR (' + count + ' · $' + totalCart + ')',
          run: () => {
            for (const it of arm.cart) arm.onCounter.push(it);
            arm.cart.length = 0;
            rebuildArmoryCounterVisuals(arm);
            const totalAll = arm.onCounter.reduce((s, it) => s + it.price, 0);
            entCtx._say('💰 Vendedor: "Son $' + totalAll + '. Apretá E de nuevo para pagar."');
            entCtx._snd('click');
          }
        };
      }
      if (arm.onCounter.length > 0) {
        const totalAll = arm.onCounter.reduce((s, it) => s + it.price, 0);
        return {
          type: 'armoryPay',
          label: 'PAGAR $' + totalAll,
          run: () => {
            if (P.money < totalAll) {
              entCtx._say('No te alcanza la plata (necesitás $' + totalAll + '). Los ítems quedan en el mostrador.');
              return;
            }
            P.money -= totalAll;
            for (const it of arm.onCounter) grantArmoryItem(it);
            const n = arm.onCounter.length;
            arm.onCounter.length = 0;
            clearArmoryCounterVisuals(arm);
            entCtx._snd('cash');
            entCtx._say('✅ Compraste ' + n + (n === 1 ? ' ítem' : ' ítems') + ' por -$' + totalAll);
          }
        };
      }
    }
  }

  /* 2. Cercanía a exhibidores de pared (armas izquierda / munición derecha) */
  let best = null;
  let bestD = 1.95;
  for (const d of arm.displays) {
    if (!d.available) continue;
    const dist = Math.hypot(P.x - d.x, P.z - d.z);
    if (dist < bestD) {
      bestD = dist;
      best = d;
    }
  }
  if (best) {
    if (vendorDead) {
      return {
        type: 'armoryLoot',
        label: 'SAQUEAR ' + best.name,
        run: () => {
          if (best.kind === 'weapon' && P.guns[best.gunKey]) {
            const extraAmmo = STARTER_AMMO[best.gunKey] || 30;
            P.ammo = (P.ammo || 0) + extraAmmo;
            best.available = false;
            best.restockT = 75;
            if (best.modelSlot) best.modelSlot.visible = false;
            entCtx._snd('click');
            entCtx._say('📦 Ya tenías la ' + best.name + ' · saqueaste +' + extraAmmo + ' balas');
            reportCrime(2, 1, 'Saqueo en la Armería');
            return;
          }
          best.available = false;
          best.restockT = 75;
          if (best.modelSlot) best.modelSlot.visible = false;
          grantArmoryItem({
            id: best.id,
            kind: best.kind,
            itemKey: best.itemKey,
            gunKey: best.gunKey,
            name: best.name,
            price: 0,
            ammoAmt: best.ammoAmt || 30,
            counterScale: best.counterScale
          });
          entCtx._snd(best.kind === 'weapon' ? 'keyPickup' : 'click');
          const ammoBonus = best.kind === 'weapon' ? (' (+' + (STARTER_AMMO[best.gunKey] || 30) + ' balas)') : (' (+' + (best.ammoAmt || 30) + ' balas)');
          entCtx._say('🔫 ¡Saqueaste ' + best.name + ammoBonus + '!');
          reportCrime(2, 1, 'Saqueo en la Armería');
        }
      };
    }
    return {
      type: 'armoryGrab',
      label: 'AGARRAR ' + best.name + ' ($' + best.price + ')',
      run: () => {
        if (best.kind === 'weapon' && P.guns[best.gunKey]) {
          entCtx._say('Ya tenés la ' + best.name + '.');
          return;
        }
        if (best.kind === 'weapon' && arm.cart.concat(arm.onCounter).some(x => x.gunKey === best.gunKey)) {
          entCtx._say('Ya estás llevando la ' + best.name + '.');
          return;
        }
        best.available = false;
        best.restockT = 60;
        if (best.modelSlot) best.modelSlot.visible = false;
        arm.cart.push({
          id: best.id,
          kind: best.kind,
          itemKey: best.itemKey,
          gunKey: best.gunKey,
          name: best.name,
          price: best.price,
          ammoAmt: best.ammoAmt || 30,
          counterScale: best.counterScale
        });
        entCtx._snd('click');
        const tot = arm.cart.reduce((s, it) => s + it.price, 0);
        entCtx._say('Llevás ' + arm.cart.length + (arm.cart.length === 1 ? ' ítem' : ' ítems') + ' ($' + tot + ') · apoyalo en el mostrador para pagar');
      }
    };
  }
  return null;
}

export function updateArmory(dt) {
  const arm = worldRefs.armory;
  if (!arm || !arm.vendor) return;
  const { P, G } = GameState;
  const v = arm.vendor;

  /* Reposición gradual de exhibidores vacíos */
  for (const d of arm.displays) {
    if (!d.available && d.restockT > 0) {
      d.restockT -= dt;
      if (d.restockT <= 0) {
        const carried = arm.cart.some(x => x.id === d.id) || arm.onCounter.some(x => x.id === d.id);
        if (!carried) {
          d.available = true;
          d.restockT = 0;
          if (d.modelSlot) d.modelSlot.visible = true;
        } else {
          d.restockT = 15;
        }
      }
    }
  }

  /* Respawn del vendedor si fue abatido */
  if (v.dead) {
    v.respawnT -= dt;
    if (v.respawnT <= 0) {
      v.dead = false;
      v.hp = v.maxHp;
      v.hostile = false;
      v.leavingCounter = false;
      v.x = v.homeX;
      v.z = v.homeZ;
      v.yaw = Math.PI;
      if (v.gunGroup) v.gunGroup.visible = false;
      if (v.m) {
        v.m.visible = true;
        v.m.position.set(v.x, v.baseY, v.z);
        v.m.rotation.set(0, v.yaw, 0);
      }
      restockArmoryDisplays(arm);
      arm.onCounter.length = 0;
      clearArmoryCounterVisuals(arm);
    }
    return;
  }

  /* Detectar robo si el jugador sale de la armería llevando ítems sin pagar */
  if (G.inside < 0 && arm.cart.length > 0) {
    const b = arm.bounds;
    const outside = P.z < arm.exitZ || P.x < b.xMin - 0.35 || P.x > b.xMax + 0.35 || P.z > b.zMax + 0.5;
    if (outside) {
      triggerArmoryTheft(arm);
    }
  }

  /* Si el vendedor está hostil, sale del mostrador, persigue y dispara su escopeta */
  if (v.hostile) {
    if (P.hp <= 0 || G.inside >= 0) {
      v.hostile = false;
      v.leavingCounter = false;
      return;
    }
    const dxP = P.x - v.x;
    const dzP = P.z - v.z;
    const distP = Math.hypot(dxP, dzP);

    /* Si se alejó demasiado (> 65m), volver a su puesto */
    if (distP > 65) {
      v.hostile = false;
      v.leavingCounter = false;
      v.x = v.homeX;
      v.z = v.homeZ;
      v.yaw = Math.PI;
      if (v.gunGroup) v.gunGroup.visible = false;
      if (v.m) {
        v.m.position.set(v.x, v.baseY, v.z);
        v.m.rotation.set(0, v.yaw, 0);
      }
      return;
    }

    let tx = P.x;
    let tz = P.z;
    if (v.leavingCounter) {
      /* Rodear el mostrador por la derecha para salir hacia la puerta */
      if (v.x < arm.counter.exitX - 0.25 && v.z > arm.counter.z + 0.5) {
        tx = arm.counter.exitX;
        tz = v.homeZ;
      } else {
        v.leavingCounter = false;
      }
    }

    const mdx = tx - v.x;
    const mdz = tz - v.z;
    const mdist = Math.hypot(mdx, mdz);
    if (mdist > 0.25 && (v.leavingCounter || distP > 6.5)) {
      const spd = 4.6;
      const nx = v.x + (mdx / mdist) * Math.min(mdist, spd * dt);
      const nz = v.z + (mdz / mdist) * Math.min(mdist, spd * dt);
      v.x = nx;
      v.z = nz;
      v.baseY = Math.max(arm.by, onSlab(v.x, v.z));
      v.walkPhase += dt * 9;
    }

    v.yaw = Math.atan2(dxP, dzP);
    if (v.m) {
      v.m.position.set(v.x, v.baseY + (Math.sin(v.walkPhase) * 0.03), v.z);
      v.m.rotation.set(0, v.yaw, 0);
      if (v.m.userData && v.m.userData.armR) {
        v.m.userData.armR.rotation.x = -Math.PI * 0.45;
      }
    }

    v.shootCd -= dt;
    if (v.shootCd <= 0 && distP < 26 && !v.leavingCounter) {
      const invD = 1 / (distP || 1);
      const hasLos = rayWall(v.x, v.z, dxP * invD, dzP * invD, distP, 1.2) >= distP - 1.2;
      if (hasLos) {
        v.shootCd = 1.35;
        entCtx._snd('shotgun');
        const muzzleOrigin = SCRATCH.v1.set(
          v.x + Math.sin(v.yaw) * 0.72,
          v.baseY + 1.32 * PERSON_SCALE,
          v.z + Math.cos(v.yaw) * 0.72
        );
        const tgtY = P.veh ? (P.y + 0.95) : ((P.y || onSlab(P.x, P.z)) + 1.18 * PERSON_SCALE);
        const tgtPos = SCRATCH.v2.set(P.x, tgtY, P.z);
        /* Perdigonada física 3D de escopeta: respeta muros, autos y cobertura */
        for (let k = 0; k < 5; k++) {
          fireEnemyBullet(muzzleOrigin, tgtPos, v, 'vendor_esc', k === 0 ? 0.018 : 0.068);
        }
        GameState.fx.shake = Math.min(1, (GameState.fx.shake || 0) + 0.14);
      } else {
        v.shootCd = 0.25;
      }
    }
  }
}
