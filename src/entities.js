/* ===== src/entities.js — Fachada: reexporta la API pública de src/entities/*.js (entidades 3D, combate, policía, NPCs, tráfico) ===== */
import './entities/shared.js';
export { bx, wheel, person, mkHead, shirt, setVehicleDetail } from './entities/builders.js';
export {
  car, electricCar, applyElectricCarModel, lamboCar, applyLamboModel, bentleyCar, applyBentleyModel,
  rollsCar, applyRollsModel, saveiroCar, applySaveiroModel, cle53Car, applyCle53Model, paganiCar, applyPaganiModel, bmwM1Car, applyBmwM1Model,
  corvetteCar, applyCorvetteModel, huracanCar, applyHuracanModel, kamikazeMoto, applyKamikazeModel, dragonMoto, applyDragonModel, gsxrMoto, applyGsxrModel, ducatiMoto, applyDucatiModel, moto, truck, bus, bike, patrol, spawnVeh
} from './entities/vehicleModels.js';
export { loadVehicleModels } from './entities/vehicleLoader.js';
export { cash, spawnTracer, puff, spawnSparks } from './entities/fx.js';
export { spawnCop, callCops, patrolNear, stealPoliceCar, COP_VISION, looseOfficers } from './entities/police.js';
export { dmg, ragdollPlayer, stopPlayerRagdoll, hurt } from './entities/damage.js';
export { mansionDoorKeyNear, pickupMansionDoorKey } from './entities/zombies.js';
export { anuelGarageKeyNear, pickupAnuelGarageKey } from './entities/anuelNpc.js';
export {
  hasPlayerLeatherBag, equipPlayerLeatherBag, removePlayerLeatherBag,
  tryInteractLeatherBag, getNearbyLeatherBag
} from './entities/leatherBag.js';
import './entities/armory.js';
export { getUniqueNpcCallList, callUniqueNpc, cancelUniqueNpcCall, isNpcCallAllowed } from './entities/npcCall.js';
export { shoot, punch, cycWeapon } from './entities/weapons.js';
import './entities/npcs.js';
import './entities/traffic.js';
import './entities/vehicleLights.js';
export { initEntities } from './entities/init.js';
export { updateEntities } from './entities/update.js';
export { setF, bubble, attachAuto, animateHumanoid } from './humanoid.js';
