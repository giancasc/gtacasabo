/* ===== src/entities/init.js — initEntities: creación del jugador, NPCs, vehículos y registro de hooks ===== */
import {
  DEALERSHIP_BI, DEALERSHIP_BJ, EVX, EVZ, GameState, HURACAN_ANG, HURACAN_X, HURACAN_Z, LAMBO_ANG, LAMBO_X, LAMBO_Z, MANSION_BI,
  MANSION_BJ, O, PERSON_SCALE, P_, SAVEIRO_ANG, SAVEIRO_X, SAVEIRO_Z, CLE53_ANG, CLE53_X, CLE53_Z, PAGANI_ANG, PAGANI_X, PAGANI_Z, BMW_M1_ANG, BMW_M1_X, BMW_M1_Z, CORVETTE_ANG, CORVETTE_X, CORVETTE_Z, KAMIKAZE_ANG, KAMIKAZE_X, KAMIKAZE_Z, DRAGON_ANG, DRAGON_X, DRAGON_Z, GSXR_ANG, GSXR_X, GSXR_Z, SX0, SZ0, YKX, YKZ, YK_ANG,
  cl, pick, registerResetHandler, rnd
} from '../state.js';
import {
  GL, INTERIORS_ROOT, M, S, UNIT_BOX, UNIT_SPH, W2, WORLD_ROOT, hl, markShared,
  onGraphicsApply
} from '../graphics.js';
import { label, onSlab, spot } from '../world.js';
import { VICE_PARKING_SPAWNS } from '../viceParking.js';
import { getCasaAnuelDucatiSpawn } from '../casaAnuel.js';
import { OFFROAD_PADDOCK_VEHICLES } from '../offroadCircuitData.js';
import { getMapOverrides } from '../mapOverrides.js';
import {
  animateHumanoid, attachAuto, attachToBone, disposeHumanoid, resetHumanoidPose, resetShirtColor,
  resetWeaponRecoil, setF, setHumanoidSkin
} from '../humanoid.js';
import { RagdollSystem } from '../ragdoll.js';
import { initBallistics } from '../ballistics.js';
import { AK_SLOT_BASE_POS, AK_SLOT_BASE_QUAT, entCtx } from './shared.js';
import {
  bx, optimizeGlbMeshes, person, setVehicleDetail, setVehicleShadowFlag, updateVehicleDetailHook,
  wheel, wrapLowPoly
} from './builders.js';
import { bike, moto, spawnVeh, yukonCar } from './vehicleModels.js';
import { loadVehicleModels } from './vehicleLoader.js';
import { initFpArms } from './fpArms.js';
import {
  MAX_RED_FX, MAX_SPARKS, RED_LIFE, RED_POS, SL, SM, SP_LIFE, SP_POS, cash, muzzleSprite, redGeo,
  releaseFirework, releaseTracer, smg, spGeo, spawnDirectionalBlood, spawnSparks
} from './fx.js';
import { guardiaPool, looseOfficers, patrolPool, releaseOfficer, releasePatrol, reportCrime } from './police.js';
import {
  handleBulletHitHumanoid, handleBulletHitPlayer, handleBulletHitReceptionist,
  handleVehicleExplosion, ragdollPlayer, stopPlayerRagdoll
} from './damage.js';
import {
  cancelLeatherBagGrab, clearLeatherBags, equipPlayerLeatherBag, getNearbyLeatherBag,
  hasPlayerLeatherBag, isLeatherBagGrabActive, removePlayerLeatherBag, syncPlayerLeatherBag,
  tryInteractLeatherBag
} from './leatherBag.js';
import { enterZombiePlane, exitZombiePlane, hidePalancaDealer, syncMansionBossState } from './zombies.js';
import { armoryActionNear, handleBulletHitArmoryVendor } from './armory.js';
import { dapActionNear, resetCompanion } from './companion.js';
import { initAnuelNpc, resetAnuelNpc } from './anuelNpc.js';
import {
  EXPLANADA_BMX_SPAWN, attachCarjackApi, attachExhaustFlame, initNpcBmxAI, initNpcPeugeotAI, pickRandomNpcPeugeotSpawn,
  resetNpcBmx, resetNpcPeugeot, resetTrafficVehicles, spawnCirculatingTraffic
} from './traffic.js';
import { getVehicleSeatSpec } from '../physics.js';
import { initBusSystem, resetBusSystem } from './busSystem.js';

/* ---------- Inicialización de entidades ---------- */
export function initEntities(deps) {
  entCtx._say = deps.say || (() => {});
  entCtx._snd = deps.snd || (() => {});
  entCtx._sms = deps.sms || (() => {});
  entCtx._onPlayerFaint = deps.onPlayerFaint || (() => {});

  GameState.hooks = GameState.hooks || {};
  GameState.hooks.spawnSparks = spawnSparks;
  GameState.hooks.syncMansionBoss = syncMansionBossState;
  GameState.hooks.hidePalancaDealer = hidePalancaDealer;
  GameState.hooks.armoryActionNear = armoryActionNear;
  GameState.hooks.dapActionNear = dapActionNear;
  GameState.hooks.getNearbyLeatherBag = getNearbyLeatherBag;
  GameState.hooks.tryInteractLeatherBag = tryInteractLeatherBag;
  GameState.hooks.hasPlayerLeatherBag = hasPlayerLeatherBag;
  GameState.hooks.equipPlayerLeatherBag = equipPlayerLeatherBag;
  GameState.hooks.removePlayerLeatherBag = removePlayerLeatherBag;
  GameState.hooks.isLeatherBagGrabActive = isLeatherBagGrabActive;
  GameState.hooks.cancelLeatherBagGrab = cancelLeatherBagGrab;
  GameState.hooks.syncPlayerLeatherBag = syncPlayerLeatherBag;
  GameState.hooks.onEnterZombiePlane = enterZombiePlane;
  GameState.hooks.onExitZombiePlane = exitZombiePlane;
  GameState.hooks.ragdollPlayer = ragdollPlayer;
  GameState.hooks.stopPlayerRagdoll = stopPlayerRagdoll;
  GameState.hooks.stopAllRagdolls = () => RagdollSystem.stopAll();
  GameState.hooks.updateVehicleDetail = updateVehicleDetailHook;
  GameState.hooks.setVehicleShadow = setVehicleShadowFlag;
  GameState.hooks.onDisposeObject = obj => {
    if (!obj || !obj.rig) return;
    RagdollSystem.stop(obj);
    disposeHumanoid(obj);
  };
  GameState.hooks.setPlayerSkin = skinId => {
    if (!GameState.runtime.pm) return;
    RagdollSystem.stop(GameState.runtime.pm);
    setHumanoidSkin(GameState.runtime.pm, skinId);
    syncPlayerLeatherBag();
  };

  /* Inicializar motor balístico 3D unificado */
  initBallistics({
    getLooseOfficers: () => looseOfficers,
    onHitHumanoid: handleBulletHitHumanoid,
    onHitReceptionist: handleBulletHitReceptionist,
    onHitArmoryVendor: handleBulletHitArmoryVendor,
    onHitPlayer: handleBulletHitPlayer,
    onVehicleExplosion: handleVehicleExplosion,
    spawnSparks,
    spawnBlood: spawnDirectionalBlood,
    onImpactSound: (matType) => GameState.hooks?.onBulletImpact?.(matType),
    onExplosionSound: () => {
      if (GameState.hooks?.onExplosion) GameState.hooks.onExplosion();
      else entCtx._snd('boom');
    },
    onHitmarkerSound: (isHead) => GameState.hooks?.onHitmarker?.(isHead),
    say: entCtx._say,
    reportCrime,
    isTouch: () => !!(document.body && document.body.classList.contains('is-touch'))
  });

  const { runtime, world } = GameState;

  /* Jugador (en S directamente, visible en exterior e interior) */
  const pm = person(0xffffff, 0x1565c0, 0xd29c74, S, {
    hair: 1,
    hairCol: 0x1d1815,
    skin: GameState.O.skin || 'classic',
    useClassicGlb: true
  });
  /* Contenedor de armas 3D en mano DERECHA real (handL, x = -0.31 mirando hacia +Z) */
  const gunM = new THREE.Group();
  gunM.rotation.x = Math.PI / 2;
  attachToBone(pm, gunM, 'handL', 0, -0.05, 0.01);
  pm.gun = gunM;
  pm.gunSlots = {
    pist: new THREE.Group(),
    esc: new THREE.Group(),
    smg: new THREE.Group(),
    ak: new THREE.Group()
  };
  const muzzleOffsets = {
    pist: [0, 0.103, 0.270],
    esc:  [0, 0.067, 0.885],
    smg:  [0, 0.097, 0.538],
    ak:   [0, 0.061, 0.949]
  };
  for (const k of ['pist', 'esc', 'smg', 'ak']) {
    const slot = pm.gunSlots[k];
    slot.visible = false;
    if (k === 'esc' || k === 'ak') {
      /* Escopeta / AK-47: gatillo en la mano derecha, culata apoyada en el hombro derecho, cañón al frente */
      if (k === 'ak') {
        slot.quaternion.copy(AK_SLOT_BASE_QUAT);
        slot.position.copy(AK_SLOT_BASE_POS);
      } else {
        slot.rotation.set(0, 0.16, 0);
        slot.position.set(0.01, 0.03, -0.02);
      }
    }
    const tip = new THREE.Object3D();
    const mo = muzzleOffsets[k];
    tip.position.set(mo[0], mo[1], mo[2]);
    slot.add(tip);
    slot.userData.muzzleTip = tip;
    gunM.add(slot);
  }
  /* Fallback temporal mientras cargan los .glb */
  const gunFallback = new THREE.Mesh(UNIT_BOX, M(0x222222));
  gunFallback.scale.set(0.05, 0.09, 0.28);
  gunFallback.position.set(0, 0.06, 0.10);
  gunM.add(gunFallback);
  pm.gunFallback = gunFallback;
  pm.gun.visible = false;

  const loadWeaponModels = (tries = 0) => {
    if (typeof THREE.GLTFLoader === 'undefined') {
      if (tries < 60) setTimeout(() => loadWeaponModels(tries + 1), 150);
      return;
    }
    const loader = new THREE.GLTFLoader();
    const specs = [
      { key: 'pist', url: 'assets/models/glock.glb', scale: 1.05, pos: [0, 0.0, 0.02] },
      { key: 'esc',  url: 'assets/models/escopeta.glb', scale: 1.05, pos: [0, 0.0, 0.05] },
      { key: 'smg',  url: 'assets/models/uzi_silenciada.glb', scale: 1.05, pos: [0, 0.0, 0.03] },
      { key: 'ak',   url: 'assets/models/ak47_silenciada.glb', scale: 1.05, pos: [0, 0.0, 0.05] }
    ];
    let loadedAny = false;
    for (const sp_ of specs) {
      loader.load(
        sp_.url,
        gl => {
          const root = gl.scene;
          root.traverse(o => {
            if (!o.isMesh) return;
            markShared(o.geometry);
            const mats = Array.isArray(o.material) ? o.material : [o.material];
            const conv = mats.map(sm => {
              if (!sm) return M(0x222222);
              const hasEm = sm.emissive && (sm.emissive.r + sm.emissive.g + sm.emissive.b > 0.05);
              if (hasEm) {
                const em = new THREE.MeshBasicMaterial({ color: sm.emissive.clone() });
                markShared(em);
                return em;
              }
              const m = new THREE.MeshLambertMaterial({
                color: sm.color ? sm.color.clone() : new THREE.Color(0xffffff)
              });
              markShared(m);
              return m;
            });
            o.material = Array.isArray(o.material) ? conv : conv[0];
            o.castShadow = false;
          });
          optimizeGlbMeshes(root, true);
          root.scale.setScalar(sp_.scale);
          root.position.set(sp_.pos[0], sp_.pos[1], sp_.pos[2]);
          const slot = pm.gunSlots[sp_.key];
          if (slot) {
            slot.add(root);
            slot.userData.loaded = true;
          }
          if (!loadedAny) {
            loadedAny = true;
            if (pm.gunFallback) pm.gunFallback.visible = false;
          }
        },
        undefined,
        err => console.warn('Error cargando arma ' + sp_.url + ':', err)
      );
    }
  };
  loadWeaponModels();

  const batM = new THREE.Mesh(UNIT_BOX, M(0xa0703a));
  batM.scale.set(0.08, 0.85, 0.08);
  batM.rotation.x = 0.25;
  attachToBone(pm, batM, 'handR', 0, -0.26, 0.12);

  const palancaM = new THREE.Group();
  const palPaper = new THREE.Mesh(UNIT_BOX, M(0xf2ead7));
  palPaper.scale.set(0.022, 0.12, 0.022);
  const palTip = new THREE.Mesh(UNIT_BOX, markShared(new THREE.MeshBasicMaterial({ color: 0xff5722 })));
  palTip.scale.set(0.024, 0.024, 0.024);
  palTip.position.y = -0.072;
  palancaM.add(palPaper, palTip);
  palancaM.rotation.x = 0.45;
  attachToBone(pm, palancaM, 'handR', 0, -0.05, 0.08);

  batM.visible = palancaM.visible = false;
  runtime.pm = pm;
  runtime.batM = batM;
  runtime.palancaM = palancaM;

  /* Vehículos iniciales: ex-Concesionaria (Lambo, Huracán, G-Class) y ex-Cancha Azul (BMW M1, GSX-R) dispersos en el Vice Parking */
  const applyParkingPose = (veh, pose) => {
    if (!veh || !pose) return;
    veh.x = pose.x;
    veh.z = pose.z;
    veh.y = pose.y;
    veh._vy = pose.y;
    veh.vy = 0;
    veh.a = pose.a;
    veh.v = 0;
    veh.vx = 0;
    veh.vz = 0;
    veh.airborne = false;
    veh.roll = 0;
    veh.pitch = 0;
    veh._placed = false;
    if (veh.m) {
      veh.m.position.set(pose.x, pose.y, pose.z);
      veh.m.rotation.y = pose.a;
    }
  };
  const mp = world.mansionPos;
  const lambo = spawnVeh('lambo', VICE_PARKING_SPAWNS.lambo.x, VICE_PARKING_SPAWNS.lambo.z, VICE_PARKING_SPAWNS.lambo.a);
  applyParkingPose(lambo, VICE_PARKING_SPAWNS.lambo);
  runtime.lambo = lambo;
  const huracan = spawnVeh('huracan', VICE_PARKING_SPAWNS.huracan.x, VICE_PARKING_SPAWNS.huracan.z, VICE_PARKING_SPAWNS.huracan.a);
  applyParkingPose(huracan, VICE_PARKING_SPAWNS.huracan);
  runtime.huracan = huracan;
  const peuPose = pickRandomNpcPeugeotSpawn();
  const npcPeu = spawnVeh('car', peuPose.x, peuPose.z, peuPose.a, { sport: true });
  npcPeu.npcDriven = true;
  npcPeu.npcMusic = [
    'assets/audio/peugeot_npc.mp3',
    'assets/audio/peugeot_npc_2.mp3',
    'assets/audio/peugeot_npc_3.mp3',
    'assets/audio/peugeot_npc_4.mp3',
    'assets/audio/peugeot_npc_5.mp3',
    'assets/audio/peugeot_npc_6.mp3'
  ];
  const peuSpec = getVehicleSeatSpec(npcPeu);
  const peuDriver = person(0x1f2937, 0x1e3a5f, 0xd9a066, npcPeu.m, { style: 'jacket', hair: 1, hairCol: 0x1b1512 });
  peuDriver.scale.setScalar(peuSpec.baseScale * PERSON_SCALE);
  peuDriver.position.set(peuSpec.lx, peuSpec.baseYOff, peuSpec.lz);
  peuDriver.rotation.set(0, 0, 0);
  animateHumanoid(peuDriver, 'sit_car', { steer: 0 }, 0.016);
  npcPeu.driverMesh = peuDriver;
  attachCarjackApi(npcPeu);
  attachExhaustFlame(npcPeu);
  initNpcPeugeotAI(npcPeu);
  npcPeu._netId = 'npc_peugeot';
  runtime.npcPeugeot = npcPeu;
  /* Tráfico NPC circulante: Honda Acty RHD cerca del spawn + 2º Acty + 3 autos/camionetas con conductores visibles */
  spawnCirculatingTraffic({ spawnVeh, person });
  const spMoto = spawnVeh('moto', O + 4 * P_ - 3, O + 3 * P_ + 20, 0);
  spMoto._netId = 'spawn_moto';
  /* Superbike Kamikaze 1000 estacionada en el lado izquierdo (oeste) de Casabó, sobre Av. del Estadio */
  const kamikaze = spawnVeh('kamikaze', KAMIKAZE_X, KAMIKAZE_Z, KAMIKAZE_ANG);
  runtime.kamikaze = kamikaze;
  /* Moto Dragón iridiscente estacionada en la Explanada del Cerro */
  const dragon = spawnVeh('dragon', DRAGON_X, DRAGON_Z, DRAGON_ANG);
  runtime.dragon = dragon;
  /* Bentley Continental GT estacionado cerca del inicio para probar sus puertas animadas */
  const bentley = spawnVeh('bentley', O + 4 * P_ + 3.4, O + 3 * P_ + 16, Math.PI);
  runtime.bentley = bentley;
  /* Rolls-Royce estacionado en el spawn */
  const rolls = spawnVeh('rolls', O + 4 * P_ + 9.0, O + 3 * P_ + 16, Math.PI);
  runtime.rolls = rolls;
  /* VW Saveiro G5 blanca al piso con subwoofer gigante estacionada en la entrada de la quinta junto a la Explanada */
  const uhp = world.uHousePos;
  const saveiro = spawnVeh(
    'saveiro',
    uhp ? uhp.saveiroX : SAVEIRO_X,
    uhp ? uhp.saveiroZ : SAVEIRO_Z,
    uhp ? uhp.saveiroA : SAVEIRO_ANG
  );
  runtime.saveiro = saveiro;
  /* Mercedes-AMG CLE 53 Coupe estacionado en la punta noreste (arriba a la derecha) del mapa */
  const cle53 = spawnVeh('cle53', CLE53_X, CLE53_Z, CLE53_ANG);
  runtime.cle53 = cle53;
  /* Mercedes-Benz SL R129 Hardtop Coupe Rosa estacionado en planta baja (P1) del Vice Parking */
  const sl_r129 = spawnVeh('sl_r129', VICE_PARKING_SPAWNS.sl_r129.x, VICE_PARKING_SPAWNS.sl_r129.z, VICE_PARKING_SPAWNS.sl_r129.a);
  applyParkingPose(sl_r129, VICE_PARKING_SPAWNS.sl_r129);
  runtime.sl_r129 = sl_r129;
  /* Pagani Zonda Negro Opaco estacionado en el patio de la Fortaleza del Cerro */
  const pagani = spawnVeh('pagani', PAGANI_X, PAGANI_Z, PAGANI_ANG);
  runtime.pagani = pagani;
  /* BMW M1 Baroque Damask estacionado en el piso 2 (P3) del Vice Parking */
  const bmw_m1 = spawnVeh('bmw_m1', VICE_PARKING_SPAWNS.bmw_m1.x, VICE_PARKING_SPAWNS.bmw_m1.z, VICE_PARKING_SPAWNS.bmw_m1.a);
  applyParkingPose(bmw_m1, VICE_PARKING_SPAWNS.bmw_m1);
  runtime.bmw_m1 = bmw_m1;
  /* Suzuki GSX-R Rosa con llamas plateadas estacionada en el piso 1 (P2) del Vice Parking */
  const gsxr = spawnVeh('gsxr', VICE_PARKING_SPAWNS.gsxr.x, VICE_PARKING_SPAWNS.gsxr.z, VICE_PARKING_SPAWNS.gsxr.a);
  applyParkingPose(gsxr, VICE_PARKING_SPAWNS.gsxr);
  runtime.gsxr = gsxr;
  /* Ducati Panigale V4 S (2025/2026) estacionada dentro del doble garage de Casa de Anuel */
  const ducatiSpawn = getCasaAnuelDucatiSpawn();
  const ducati = spawnVeh('ducati', ducatiSpawn.x, ducatiSpawn.z, ducatiSpawn.a);
  ducati.y = ducatiSpawn.y;
  ducati._vy = ducatiSpawn.y;
  ducati.vy = 0;
  ducati._placed = false;
  if (ducati.m) {
    ducati.m.position.set(ducatiSpawn.x, ducatiSpawn.y, ducatiSpawn.z);
    ducati.m.rotation.set(0, ducatiSpawn.a, 0);
  }
  runtime.ducati = ducati;
  /* Supermoto 450 Negro Mate estacionada en planta baja (P1) del Vice Parking */
  const supermoto = spawnVeh('supermoto', VICE_PARKING_SPAWNS.supermoto.x, VICE_PARKING_SPAWNS.supermoto.z, VICE_PARKING_SPAWNS.supermoto.a);
  applyParkingPose(supermoto, VICE_PARKING_SPAWNS.supermoto);
  runtime.supermoto = supermoto;
  /* Chevrolet Corvette C5 estacionado en Villa del Cerro (av. principal vc_ns_1) */
  const corvette = spawnVeh('corvette', CORVETTE_X, CORVETTE_Z, CORVETTE_ANG);
  runtime.corvette = corvette;

  /* 8 Vehículos Off-Road estacionados en el Paddock del Circuito Off-Road Casabó */
  runtime.offroadPaddockVehs = OFFROAD_PADDOCK_VEHICLES.map(cfg => {
    const ov = spawnVeh(cfg.type, cfg.x, cfg.z, cfg.a);
    ov._spawnPose = { x: cfg.x, z: cfg.z, a: cfg.a };
    ov._paddockId = cfg.id;
    return ov;
  });
  for (let n = 0; n < 14; n++) {
    const t = pick(['car', 'car', 'car', 'moto', 'truck', 'car']);
    const k = 1 + ((Math.random() * 6) | 0), h = Math.random() < 0.5;
    const u = rnd(-170, 170), w = O + k * P_ + pick([-3, 3]);
    const x = h ? u : w, z = h ? w : u;
    if (x > 90 && z > 90) continue;
    const rv = spawnVeh(t, x, z, h ? pick([1, -1]) * Math.PI / 2 : pick([0, Math.PI]));
    rv._netId = 'rv' + n;
    rv._netRandom = true;
    rv._netType = t;
  }

  /* Black SUV (Mercedes-Benz G-Class) exhibida en la Concesionaria Mercedes */
  const g0 = yukonCar();
  WORLD_ROOT.add(g0);
  const yk = { m: g0, x: VICE_PARKING_SPAWNS.yk.x, z: VICE_PARKING_SPAWNS.yk.z, a: VICE_PARKING_SPAWNS.yk.a, v: 0, vx: 0, vz: 0, roll: 0, pitch: 0, type: 'yukon', r: 2.2, hid: 0 };
  applyParkingPose(yk, VICE_PARKING_SPAWNS.yk);
  world.vehs.push(yk);
  runtime.yk = yk;
  GameState.hooks?.syncDealership?.();

  /* Superauto Eléctrico estacionado afuera de la Mansión Privada (requiere llave interior) */
  const ev = spawnVeh('electric', mp ? mp.evX : EVX, mp ? mp.evZ : EVZ, mp ? mp.evA : 0, { locked: true });
  ev.keyRequired = 'electric';
  runtime.ev = ev;

  /* 5 Ómnibus Cutcsa 561 dispersados por todo el mapa sobre vías principales */
  const sampleBusPose = (routeName, frac, lane = 1, fallback) => {
    const rt = (world.mapRoutes || []).find(r => r.name === routeName);
    if (!rt || !rt.pts || rt.pts.length < 2) return fallback;
    const f = cl(frac, 0.05, 0.95);
    const pos = f * (rt.pts.length - 1);
    const idx = Math.min(rt.pts.length - 2, pos | 0);
    const t = pos - idx;
    const p0 = rt.pts[idx], p1 = rt.pts[idx + 1];
    const cx = p0[0] + (p1[0] - p0[0]) * t;
    const cz = p0[1] + (p1[1] - p0[1]) * t;
    const dx = (p1[0] - p0[0]) * lane, dz = (p1[1] - p0[1]) * lane;
    const len = Math.hypot(dx, dz) || 1;
    const tx = dx / len, tz = dz / len;
    const laneOff = Math.min(2.7, (rt.width || 10.6) * 0.24);
    return {
      x: cx - tz * laneOff,
      z: cz + tx * laneOff,
      a: Math.atan2(tx, tz)
    };
  };
  const busRoutes = [
    { route: 'comercio_oeste',    frac: 0.34, lane: 1,  fb: { x: -120, z: -53, a: Math.PI / 2 } },
    { route: 'comercio_este',     frac: 0.38, lane: -1, fb: { x: 76,   z: -36, a: -Math.PI / 2 } },
    { route: 'circunvalacion_so', frac: 0.50, lane: 1,  fb: { x: -102, z: 166, a: Math.PI / 2 } },
    { route: 'vc_ns_1',           frac: 0.14, lane: 1,  fb: { x: 261,  z: -94, a: 0 } },
    { route: 'vc_ew_14',          frac: 0.50, lane: 1,  fb: { x: 336,  z: 507, a: Math.PI / 2 } }
  ];
  runtime.buses = busRoutes.map(cfg => {
    const pose = sampleBusPose(cfg.route, cfg.frac, cfg.lane, cfg.fb);
    const b = spawnVeh('bus', pose.x, pose.z, pose.a);
    b._spawnPose = pose;
    return b;
  });

  /* 1 Ómnibus Cutcsa 561 en la calle de Playa del Cerro (reemplaza los 3 de la terminal eliminada) */
  {
    const pose = { x: 141.89, z: 442.28, a: -1.8326 };
    const b = spawnVeh('bus', pose.x, pose.z, pose.a);
    b._spawnPose = pose;
    runtime.buses.push(b);
  }

  /* Ómnibus de la Terminal del Cerro vieja desactivados (reemplazados por maqueta 2D en el piso) */
  if (false && world.mapTerminalCerro && world.mapTerminalCerro.bays) {
    for (let bi = 0; bi < world.mapTerminalCerro.bays.length; bi++) {
      const bay = world.mapTerminalCerro.bays[bi];
      const pose = { x: bay.x, z: bay.z, a: bay.a };
      const b = spawnVeh('bus', pose.x, pose.z, pose.a);
      b._spawnPose = pose;
      runtime.buses.push(b);
    }
  }

  /* Aplicar overrides de vehículos guardados desde el Visor Aéreo (posiciones, borrados y vehículos nuevos) */
  {
    const ov = getMapOverrides();
    const objMod = (ov && ov.objects && ov.objects.modified) || {};
    const objDel = new Set((ov && ov.objects && ov.objects.deleted) || []);
    const namedVehs = [
      ['veh_lambo', runtime.lambo],
      ['veh_huracan', runtime.huracan],
      ['veh_bentley', runtime.bentley],
      ['veh_rolls', runtime.rolls],
      ['veh_saveiro', runtime.saveiro],
      ['veh_cle53', runtime.cle53],
      ['veh_sl_r129', runtime.sl_r129],
      ['veh_pagani', runtime.pagani],
      ['veh_bmw_m1', runtime.bmw_m1],
      ['veh_gsxr', runtime.gsxr],
      ['veh_ducati', runtime.ducati],
      ['veh_supermoto', runtime.supermoto],
      ['veh_corvette', runtime.corvette],
      ['veh_kamikaze', runtime.kamikaze],
      ['veh_dragon', runtime.dragon],
      ['veh_yk', runtime.yk],
      ['veh_ev', runtime.ev]
    ];
    if (Array.isArray(runtime.buses)) {
      for (let bi = 0; bi < runtime.buses.length; bi++) {
        namedVehs.push(['veh_bus_' + bi, runtime.buses[bi]]);
      }
    }
    if (Array.isArray(runtime.offroadPaddockVehs)) {
      for (let oi = 0; oi < runtime.offroadPaddockVehs.length; oi++) {
        const ov = runtime.offroadPaddockVehs[oi];
        namedVehs.push(['veh_offroad_' + (ov._paddockId || oi), ov]);
      }
    }
    for (let ni = 0; ni < namedVehs.length; ni++) {
      const [vid, w] = namedVehs[ni];
      if (!w) continue;
      w._editorId = vid;
      w._netId = vid;
      if (objDel.has(vid)) {
        if (w.m && w.m.parent) w.m.parent.remove(w.m);
        const idx = world.vehs.indexOf(w);
        if (idx >= 0) world.vehs.splice(idx, 1);
        continue;
      }
      const mod = objMod[vid];
      if (mod) {
        if (Number.isFinite(+mod.x)) w.x = +mod.x;
        if (Number.isFinite(+mod.z)) w.z = +mod.z;
        if (Number.isFinite(+mod.rotY)) w.a = +mod.rotY;
        if (w._spawnPose) {
          w._spawnPose.x = w.x;
          w._spawnPose.z = w.z;
          w._spawnPose.a = w.a;
        }
      }
    }
    const addedObjs = (ov && ov.objects && Array.isArray(ov.objects.added)) ? ov.objects.added : [];
    for (let ai = 0; ai < addedObjs.length; ai++) {
      const spObj = addedObjs[ai];
      if (!spObj || spObj.kind !== 'vehicle') continue;
      const v = spawnVeh(spObj.vehType || 'car', +spObj.x || 0, +spObj.z || 0, +spObj.rotY || 0);
      if (v) { v._editorId = spObj.id; v._netId = spObj.id; }
    }
  }

  /* Sistema integral de ómnibus STM (6 recorridos distintos hacia Terminal del Cerro + pasajeros NPC + puertas + cartelera) */
  if (Array.isArray(runtime.buses) && runtime.buses.length) {
    initBusSystem(runtime.buses);
  }

  /* NPC único en la plaza lejana (Plaza del Estadio, suroeste) que suelta la llave de la Mansión */
  {
    const bx0 = -112, bz0 = 65;
    const bm = person(0x16181f, 0x111318, 0xf1c27d, WORLD_ROOT, { style: 'jacket', hair: 0, hairCol: 0x222222 });
    /* Corbata dorada + sombrero elegante montados en huesos */
    const tie = new THREE.Mesh(UNIT_BOX, M(0xd4af37));
    tie.scale.set(0.09, 0.46, 0.04);
    attachAuto(bm, tie, 0, 1.24, 0.17);
    const brim = new THREE.Mesh(UNIT_BOX, M(0x111318));
    brim.scale.set(0.56, 0.05, 0.56);
    attachAuto(bm, brim, 0, 1.92, 0);
    const crown = new THREE.Mesh(UNIT_BOX, M(0x16181f));
    crown.scale.set(0.36, 0.24, 0.36);
    attachAuto(bm, crown, 0, 2.05, 0);
    const band = new THREE.Mesh(UNIT_BOX, M(0xd4af37));
    band.scale.set(0.38, 0.05, 0.38);
    attachAuto(bm, band, 0, 1.96, 0);
    bm.position.set(bx0, onSlab(bx0, bz0), bz0);
    const boss = {
      m: bm, lb: null, x: bx0, z: bz0, hx: bx0, hz: bz0, ax: 0, dir: 1, ph: 0,
      dn: 0, dead: 0, hp: 100, aggro: 0, atkCd: 0, ang: 0, vx: 0, vz: 0, _mansionBoss: 1, _netId: 'boss'
    };
    world.npcs.push(boss);
    runtime.mansionBoss = boss;

    /* Objeto 3D de la llave dorada que suelta al morir */
    const kg = new THREE.Group();
    const kInner = new THREE.Group();
    kInner.rotation.x = -0.35;
    kInner.scale.setScalar(1.25);
    const kGold = markShared(new THREE.MeshBasicMaterial({ color: 0xffd54f }));
    const kHead = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.06, 8, 18), kGold);
    kHead.position.z = -0.22;
    kInner.add(kHead);
    const kStem = new THREE.Mesh(UNIT_BOX, kGold);
    kStem.scale.set(0.09, 0.07, 0.52);
    kStem.position.z = 0.16;
    kInner.add(kStem);
    const kTooth1 = new THREE.Mesh(UNIT_BOX, kGold);
    kTooth1.scale.set(0.08, 0.14, 0.08);
    kTooth1.position.set(0, -0.09, 0.26);
    kInner.add(kTooth1);
    const kTooth2 = new THREE.Mesh(UNIT_BOX, kGold);
    kTooth2.scale.set(0.08, 0.18, 0.08);
    kTooth2.position.set(0, -0.11, 0.38);
    kInner.add(kTooth2);
    kg.add(kInner);
    const kHalo = new THREE.Mesh(
      new THREE.TorusGeometry(0.62, 0.04, 8, 24),
      markShared(new THREE.MeshBasicMaterial({ color: 0xffe082, transparent: true, opacity: 0.82 }))
    );
    kHalo.rotation.x = Math.PI / 2;
    kg.add(kHalo);
    kg.visible = false;
    WORLD_ROOT.add(kg);
    const klb = label('🗝️ LLAVE DE LA MANSIÓN', bx0, 1.85, bz0, 0.45, WORLD_ROOT);
    klb.visible = false;
    runtime.mansionKeyDrop = {
      m: kg, lb: klb, x: bx0, y: 0, z: bz0, vx: 0, vy: 0, vz: 0, spin: 0, landed: 0, pickupCd: 0, active: 0
    };
  }

  /* Única BMX del mapa: en la Explanada del Cerro con un NPC recorriendo toda la plaza y la explanada */
  {
    const bmxMesh = bike();
    const npcBmx = {
      m: bmxMesh,
      x: EXPLANADA_BMX_SPAWN.x,
      z: EXPLANADA_BMX_SPAWN.z,
      a: EXPLANADA_BMX_SPAWN.a,
      v: 0, vx: 0, vz: 0,
      roll: 0, pitch: 0,
      type: 'moto', bike: 1, r: 0.6,
      npcDriven: true
    };
    const bmxRider = person(0xe53935, 0x263238, 0xd9a066, bmxMesh, { style: 'casual', hair: 1, hairCol: 0x1b1512 });
    const bmxCap = new THREE.Mesh(UNIT_BOX, M(0x1565c0));
    bmxCap.scale.set(0.42, 0.08, 0.52);
    attachAuto(bmxRider, bmxCap, 0, 1.88, 0.05);
    const bmxSpec = getVehicleSeatSpec(npcBmx);
    bmxRider.scale.setScalar(bmxSpec.baseScale * PERSON_SCALE);
    bmxRider.position.set(bmxSpec.lx, bmxSpec.baseYOff, bmxSpec.lz);
    bmxRider.rotation.set(0, 0, 0);
    animateHumanoid(bmxRider, 'sit_moto', { steer: 0 }, 0.016);
    npcBmx.driverMesh = bmxRider;
    initNpcBmxAI(npcBmx);
    npcBmx._netId = 'npc_bmx';
    world.vehs.push(npcBmx);
    runtime.npcBmx = npcBmx;
  }

  /* Peatones (reemplazados alternando entre los nuevos personajes GLB de Blender: pelado y steampunk) */
  for (let n = 0; n < 30; n++) {
    const ax = Math.random() < 0.5 ? 0 : 1, k = 1 + ((Math.random() * 6) | 0);
    const l = pick([-7.2, 7.2]), u = rnd(-170, 170), o = O + k * P_ + l;
    const x = ax ? o : u, z = ax ? u : o;
    if (x > 95 && z > 95) continue;
    const pedSkin = (n % 2 === 0) ? 'pelado' : 'steampunk';
    world.npcs.push({
      m: person(
        pedSkin === 'pelado' ? 0x9a9ea4 : 0x26272a,
        pedSkin === 'pelado' ? 0x808389 : 0x16171a,
        0xd6a68a,
        WORLD_ROOT,
        { skin: pedSkin, varyBuild: true }
      ),
      x, z, ax, dir: pick([-1, 1]), ph: rnd(0, 6), dn: 0, vx: 0, vz: 0,
      _netId: 'ped' + n, _netPed: true
    });
  }

  /* NPC único "Gian" (assets/models/gian.glb) caminando cerca del spawn del jugador */
  {
    const gx = O + 4 * P_ + 10.6;
    const gz = O + 3 * P_ + 11.4;
    const gm = person(0x1b1c20, 0x2b2e35, 0xd8a282, WORLD_ROOT, {
      skin: 'gian',
      hair: 1,
      hairCol: 0x181615
    });
    const gY = onSlab(gx, gz);
    const gFace = -Math.PI * 0.72;
    gm.position.set(gx, gY, gz);
    gm.rotation.y = gFace;
    const gianNpc = {
      m: gm, lb: null, x: gx, z: gz, hx: gx, hz: gz,
      _origHx: gx, _origHz: gz, _origFace: gFace, _inInterior: -1,
      face: gFace, pace: 2.2, ax: 0, dir: 1, ph: 0, pauseT: 0,
      dn: 0, vx: 0, vz: 0, _gianNpc: 1, _netId: 'gian'
    };
    world.npcs.push(gianNpc);
    runtime.gianNpc = gianNpc;
  }

  /* NPC único "Alexandro" (assets/models/alexandro.glb) en la zona de la Explanada del Cerro */
  {
    const ax = 496.5;
    const az = 103.0;
    const am = person(0x1d1e23, 0x26282e, 0xdca886, WORLD_ROOT, {
      skin: 'alexandro',
      hair: 1,
      hairCol: 0x181512
    });
    const aY = onSlab(ax, az);
    const aFace = 0;
    am.position.set(ax, aY, az);
    am.rotation.y = aFace;
    const alexandroNpc = {
      m: am, lb: null, x: ax, z: az, hx: ax, hz: az,
      _origHx: ax, _origHz: az, _origFace: aFace, _inInterior: -1,
      face: aFace, pace: 2.8, ax: 0, dir: 1, ph: 0, pauseT: 0,
      dn: 0, vx: 0, vz: 0, _alexandroNpc: 1, _netId: 'alexandro'
    };
    world.npcs.push(alexandroNpc);
    runtime.alexandroNpc = alexandroNpc;
  }

  /* NPC único "Deiongress" (assets/models/personaje_deiongress.glb) estacionado cerca de la superbike Kamikaze */
  {
    const dx = KAMIKAZE_X + 2.4;
    const dz = KAMIKAZE_Z + 1.4;
    const dm = person(0xf3f3f0, 0x6b6d70, 0xdca886, WORLD_ROOT, {
      skin: 'deiongress',
      hair: 1,
      hairCol: 0x24160e
    });
    const dY = onSlab(dx, dz);
    const dFace = Math.atan2(KAMIKAZE_X - dx, KAMIKAZE_Z - dz);
    dm.position.set(dx, dY, dz);
    dm.rotation.y = dFace;
    const deiongressNpc = {
      m: dm, lb: null, x: dx, z: dz, hx: dx, hz: dz,
      _origHx: dx, _origHz: dz, _origFace: dFace, _inInterior: -1,
      face: dFace, pace: 1.6, ax: 0, dir: 1, ph: 0, pauseT: 0,
      dn: 0, vx: 0, vz: 0, _deiongressNpc: 1, _netId: 'deiongress'
    };
    world.npcs.push(deiongressNpc);
    runtime.deiongressNpc = deiongressNpc;
  }

  /* NPC único "Portugal" (assets/models/personaje_portugal.glb) en la Cancha de Fútbol 5 de Parque Débora Céspedes */
  {
    const px = 472.5;
    const pz = 14.0;
    const pm = person(0xb81d24, 0x16783e, 0xd8a282, WORLD_ROOT, {
      skin: 'portugal',
      hair: 1,
      hairCol: 0x3b261a
    });
    const pY = onSlab(px, pz);
    const pFace = 0;
    pm.position.set(px, pY, pz);
    pm.rotation.y = pFace;
    const portugalNpc = {
      m: pm, lb: null, x: px, z: pz, hx: px, hz: pz,
      _origHx: px, _origHz: pz, _origFace: pFace, _inInterior: -1,
      face: pFace, pace: 2.4, ax: 0, dir: 1, ph: 0, pauseT: 0,
      dn: 0, vx: 0, vz: 0, _portugalNpc: 1, _netId: 'portugal'
    };
    world.npcs.push(portugalNpc);
    runtime.portugalNpc = portugalNpc;
  }

  /* NPC único "Anuel" (assets/models/personaje_anuel.glb) en la zona de Casa de Anuel y Los Diablos Custom */
  initAnuelNpc();

  /* Billetes iniciales */
  for (let n = 0; n < 10; n++) cash(rnd(-150, 150), O + (1 + n % 6) * P_ + 7.5, Math.ceil(rnd(5, 40)));

  /* Turros + motos */
  for (let n = 0; n < 3; n++) {
    const sp_ = spot(), cols = [0x212121, 0x37474f, 0xb71c1c, 0x4e342e], ps = [];
    for (let i = 0; i < 3; i++) {
      const a = i * 2.1;
      const g = person(pick(cols), 0x263238, pick([0xf1c27d, 0xc68642, 0x8d5524]), W2, { style: 'jacket' });
      const cap = new THREE.Mesh(UNIT_BOX, M(pick([0x111111, 0xe53935, 0x1565c0])));
      cap.scale.set(0.42, 0.08, 0.52);
      attachAuto(g, cap, 0, 1.88, 0.05);
      g.sm = 1;
      const cig = new THREE.Mesh(UNIT_BOX, M(0xffffff));
      cig.scale.set(0.03, 0.03, 0.14);
      attachToBone(g, cig, 'handR', 0, -0.02, 0.08);
      const x = sp_.x + Math.cos(a) * 2.2, z = sp_.z + Math.sin(a) * 2.2;
      g.position.set(x, onSlab(x, z), z);
      g.rotation.y = a + Math.PI;
      g._netId = 'tur' + n + '_' + i;
      ps.push(g);
    }
    for (let i = 0; i < 2; i++) {
      const m = moto(), a = rnd(0, 6.28), x = sp_.x + Math.cos(a) * 4, z = sp_.z + Math.sin(a) * 4;
      WORLD_ROOT.add(m);
      m.rotation.order = 'YXZ';
      world.vehs.push({ m, x, z, a: rnd(0, 6.28), v: 0, vx: 0, vz: 0, roll: 0, pitch: 0, type: 'moto', r: 1, _netId: 'tm' + n + '_' + i, _netRandom: true, _netType: 'moto' });
    }
    world.TUR.push({ ps, x: sp_.x, z: sp_.z, said: 0, ang: 0 });
  }

  /* Gatos */
  for (let n = 0; n < 8; n++) {
    const g = new THREE.Group(), c = pick([0xe08a3c, 0x777777, 0x151515, 0xeeeeee, 0xb0834f]);
    bx(g, 0.2, 0.2, 0.45, c, 0, 0.25, 0);
    bx(g, 0.17, 0.17, 0.17, c, 0, 0.38, 0.3);
    bx(g, 0.05, 0.08, 0.05, c, -0.06, 0.5, 0.3);
    bx(g, 0.05, 0.08, 0.05, c, 0.06, 0.5, 0.3);
    g.tail = bx(g, 0.05, 0.05, 0.35, c, 0, 0.38, -0.38);
    for (const x of [-0.07, 0.07]) for (const z of [-0.15, 0.15]) bx(g, 0.05, 0.15, 0.05, c, x, 0.08, z);
    W2.add(g);
    const sp_ = spot();
    world.CATS.push({ g, x: sp_.x, z: sp_.z, a: rnd(0, 6), md: 0, tm: 0, mw: 0, _netId: 'cat' + n });
  }

  /* Jugadores y pelota del Estadio (en INTERIORS_ROOT) */
  for (let i = 0; i < 10; i++) {
    const pe = i < 5;
    const g = person(pe ? 0xffd600 : 0xffffff, pe ? 0x111111 : 0x1565c0, pick([0xf1c27d, 0xc68642, 0x8d5524]), INTERIORS_ROOT);
    if (!pe) {
      const sash = new THREE.Mesh(UNIT_BOX, M(0xd32f2f));
      sash.scale.set(0.56, 0.13, 0.32);
      attachToBone(g, sash, 'chest', 0, -0.14, 0);
    }
    const bx0 = (pe ? -1 : 1) * rnd(3, 14), bz0 = rnd(-9, 9);
    world.PL.push({ g, x: SX0 + bx0, z: SZ0 + bz0, bx: bx0, bz: bz0, pe });
  }
  const BALL = new THREE.Mesh(UNIT_SPH, M(0xffffff));
  BALL.scale.setScalar(0.28);
  INTERIORS_ROOT.add(BALL);
  runtime.BALL = BALL;

  /* Reset handler de entidades */
  registerResetHandler(() => {
    RagdollSystem.stopAll();
    resetCompanion();
    for (const t of world.TR) releaseTracer(t.m);
    world.TR.length = 0;
    for (const c of world.cops) {
      if (c.of) { releaseOfficer(c.of.m); c.of = null; }
      releasePatrol(c.m);
    }
    world.cops.length = 0;
    for (const o of looseOfficers) releaseOfficer(o.m);
    looseOfficers.length = 0;
    for (let i = world.vehs.length - 1; i >= 0; i--) {
      if (world.vehs[i].stolenPatrol) {
        releasePatrol(world.vehs[i].m);
        world.vehs.splice(i, 1);
      }
    }
    for (let i = world.npcs.length - 1; i >= 0; i--) {
      const n = world.npcs[i];
      if (n._mansionBoss || n._anuelNpc) continue;
      if (n.th || n.arr > 0) { n.th = 0; n.arr = 0; n.loot = 0; resetShirtColor(n.m); }
      RagdollSystem.stop(n.m);
      resetHumanoidPose(n.m);
      n.dn = 0; n.vx = n.vz = 0; n.m.visible = true; n.m.rotation.x = 0;
      if (n._gianNpc || n._alexandroNpc || n._deiongressNpc || n._portugalNpc) {
        n.x = n.hx; n.z = n.hz; n.ph = 0; n.pauseT = 0; n.dir = 1;
        const gyR = onSlab(n.x, n.z);
        n.m.position.set(n.x, gyR, n.z);
        n.m.rotation.y = n.face;
        if (n.lb) {
          n.lb.position.set(n.x, gyR + 2.4 * PERSON_SCALE, n.z);
          n.lb.visible = true;
        }
      }
      setF(n.m, 0);
    }
    resetAnuelNpc();
    for (const f of world.FW) releaseFirework(f);
    world.FW.length = 0;
    world.FQ.length = 0;
    SL.fill(0);
    for (let i = 0; i < 80; i++) SM[i * 3 + 1] = -50;
    smg.attributes.position.needsUpdate = true;
    entCtx.smokeHadActive = false;
    SP_LIFE.fill(0);
    for (let i = 0; i < MAX_SPARKS; i++) SP_POS[i * 3 + 1] = -90;
    spGeo.attributes.position.needsUpdate = true;
    entCtx.sparksHadActive = false;
    RED_LIFE.fill(0);
    for (let i = 0; i < MAX_RED_FX; i++) RED_POS[i * 3 + 1] = -90;
    redGeo.attributes.position.needsUpdate = true;
    entCtx.redHadActive = false;
    muzzleSprite.visible = false;
    entCtx.muzzleT = 0;
  entCtx._recoilWeapon = null;
  if (GameState.runtime.pm) resetWeaponRecoil(GameState.runtime.pm);
  entCtx._aimPoseT = 0;
  entCtx._readyPoseT = 0;
  entCtx._hipFireT = 0;
  entCtx._guardPoseT = 0;
  GameState.runtime.weaponReadyT = 0;
    GameState.P.want = 0;
    GameState.P.wantTimer = 0;
    GameState.P._meleePending = false;
    GameState.P._meleePrevValid = false;
    entCtx._crimeScore = 0;
    entCtx._emptyGunCd = 0;
    entCtx._kickoffWhistled = -1;
    entCtx._fulltimeWhistled = -1;
    if (entCtx._wasInStadium) { entCtx._wasInStadium = false; }
    if (entCtx._sirenWasActive) { entCtx._sirenWasActive = false; GameState.hooks?.onSiren?.(999, 0, false); }
    if (GameState.fx) {
      GameState.fx.fainting = false;
      GameState.fx.dmgFlash = 0;
      GameState.fx.reticle = false;
      GameState.fx.reticleLock = false;
    }
    clearLeatherBags();
    for (const tr_ of world.TUR) {
      tr_.ang = 0; tr_.said = 0;
      tr_.ps.forEach(g => {
        RagdollSystem.stop(g);
        resetHumanoidPose(g);
        g.dn = 0;
        g.hp = 85;
        g._bolsoRolled = false;
        if (g.hx !== undefined) g.position.set(g.hx, onSlab(g.hx, g.hz), g.hz);
      });
    }
    const dpR = world.dealershipPos;
    const mpR = world.mansionPos;
    if (runtime.ev) {
      runtime.ev.x = mpR ? mpR.evX : EVX;
      runtime.ev.z = mpR ? mpR.evZ : EVZ;
      runtime.ev.a = mpR ? mpR.evA : 0;
      runtime.ev.seen = 0;
      runtime.ev.locked = 1;
    }
    if (runtime.lambo) {
      applyParkingPose(runtime.lambo, VICE_PARKING_SPAWNS.lambo);
    }
    if (runtime.huracan) {
      applyParkingPose(runtime.huracan, VICE_PARKING_SPAWNS.huracan);
    }
    if (runtime.bentley) {
      runtime.bentley.x = O + 4 * P_ + 3.4;
      runtime.bentley.z = O + 3 * P_ + 16;
      runtime.bentley.a = Math.PI;
      runtime.bentley.v = 0;
      runtime.bentley.vx = 0;
      runtime.bentley.vz = 0;
    }
    if (runtime.rolls) {
      runtime.rolls.x = O + 4 * P_ + 9.0;
      runtime.rolls.z = O + 3 * P_ + 16;
      runtime.rolls.a = Math.PI;
      runtime.rolls.v = 0;
      runtime.rolls.vx = 0;
      runtime.rolls.vz = 0;
    }
    const uhpR = world.uHousePos;
    if (runtime.saveiro) {
      runtime.saveiro.x = uhpR ? uhpR.saveiroX : SAVEIRO_X;
      runtime.saveiro.z = uhpR ? uhpR.saveiroZ : SAVEIRO_Z;
      runtime.saveiro.a = uhpR ? uhpR.saveiroA : SAVEIRO_ANG;
      runtime.saveiro.v = 0;
      runtime.saveiro.vx = 0;
      runtime.saveiro.vz = 0;
    }
    if (runtime.cle53) {
      runtime.cle53.x = CLE53_X;
      runtime.cle53.z = CLE53_Z;
      runtime.cle53.a = CLE53_ANG;
      runtime.cle53.v = 0;
      runtime.cle53.vx = 0;
      runtime.cle53.vz = 0;
    }
    if (runtime.sl_r129) {
      applyParkingPose(runtime.sl_r129, VICE_PARKING_SPAWNS.sl_r129);
    }
    if (runtime.pagani) {
      runtime.pagani.x = PAGANI_X;
      runtime.pagani.z = PAGANI_Z;
      runtime.pagani.a = PAGANI_ANG;
      runtime.pagani.v = 0;
      runtime.pagani.vx = 0;
      runtime.pagani.vz = 0;
    }
    if (runtime.bmw_m1) {
      applyParkingPose(runtime.bmw_m1, VICE_PARKING_SPAWNS.bmw_m1);
    }
    if (runtime.corvette) {
      runtime.corvette.x = CORVETTE_X;
      runtime.corvette.z = CORVETTE_Z;
      runtime.corvette.a = CORVETTE_ANG;
      runtime.corvette.v = 0;
      runtime.corvette.vx = 0;
      runtime.corvette.vz = 0;
    }
    if (runtime.kamikaze) {
      runtime.kamikaze.x = KAMIKAZE_X;
      runtime.kamikaze.z = KAMIKAZE_Z;
      runtime.kamikaze.a = KAMIKAZE_ANG;
      runtime.kamikaze.v = 0;
      runtime.kamikaze.vx = 0;
      runtime.kamikaze.vz = 0;
    }
    if (runtime.dragon) {
      runtime.dragon.x = DRAGON_X;
      runtime.dragon.z = DRAGON_Z;
      runtime.dragon.a = DRAGON_ANG;
      runtime.dragon.v = 0;
      runtime.dragon.vx = 0;
      runtime.dragon.vz = 0;
    }
    if (runtime.gsxr) {
      applyParkingPose(runtime.gsxr, VICE_PARKING_SPAWNS.gsxr);
    }
    if (runtime.ducati) {
      const ds = getCasaAnuelDucatiSpawn();
      const gyD = onSlab(ds.x, ds.z);
      runtime.ducati.x = ds.x;
      runtime.ducati.z = ds.z;
      runtime.ducati.y = gyD;
      runtime.ducati._vy = gyD;
      runtime.ducati.vy = 0;
      runtime.ducati.a = ds.a;
      runtime.ducati.v = 0;
      runtime.ducati.vx = 0;
      runtime.ducati.vz = 0;
      runtime.ducati.roll = 0;
      runtime.ducati.pitch = 0;
      runtime.ducati.airborne = false;
      runtime.ducati._placed = false;
      if (runtime.ducati.m) {
        runtime.ducati.m.position.set(ds.x, gyD, ds.z);
        runtime.ducati.m.rotation.set(0, ds.a, 0);
      }
    }
    if (runtime.supermoto) {
      applyParkingPose(runtime.supermoto, VICE_PARKING_SPAWNS.supermoto);
    }
    if (runtime.yk) {
      applyParkingPose(runtime.yk, VICE_PARKING_SPAWNS.yk);
      runtime.yk.seen = 0;
    }
    if (runtime.buses) {
      resetBusSystem();
    }
    if (runtime.offroadPaddockVehs) {
      for (const ov of runtime.offroadPaddockVehs) {
        if (!ov || !ov._spawnPose) continue;
        const gyO = onSlab(ov._spawnPose.x, ov._spawnPose.z);
        ov.x = ov._spawnPose.x;
        ov.z = ov._spawnPose.z;
        ov.y = gyO;
        ov._vy = gyO;
        ov.vy = 0;
        ov.a = ov._spawnPose.a;
        ov.v = 0;
        ov.vx = 0;
        ov.vz = 0;
        ov.roll = 0;
        ov.pitch = 0;
        ov.airborne = false;
        ov._placed = false;
        if (ov.m) {
          ov.m.position.set(ov.x, gyO, ov.z);
          ov.m.rotation.set(0, ov.a, 0);
        }
      }
    }
    if (runtime.npcPeugeot) {
      resetNpcPeugeot(runtime.npcPeugeot);
    }
    resetTrafficVehicles();
    if (runtime.npcBmx) {
      resetNpcBmx(runtime.npcBmx);
    }
    syncMansionBossState();
  });

  onGraphicsApply(pf => {
    if (!pf && !entCtx._glbLoadStarted) loadVehicleModels();
    const { P, world } = GameState;
    for (let i = 0; i < world.vehs.length; i++) {
      const w = world.vehs[i];
      if (pf) {
        setVehicleDetail(w.m, false);
        setVehicleShadowFlag(w, false);
      } else {
        updateVehicleDetailHook(w, Math.hypot(w.x - P.x, w.z - P.z), w === P.veh);
      }
    }
    for (let i = 0; i < world.cops.length; i++) {
      const c = world.cops[i];
      if (pf) {
        setVehicleDetail(c.m, false);
        setVehicleShadowFlag(c, false);
      } else {
        updateVehicleDetailHook(c, Math.hypot(c.x - P.x, c.z - P.z), false);
      }
    }
    for (let i = 0; i < patrolPool.length; i++) {
      if (pf) {
        setVehicleDetail(patrolPool[i], false);
        setVehicleShadowFlag({ m: patrolPool[i] }, false);
      }
    }
    for (let i = 0; i < guardiaPool.length; i++) {
      if (pf) {
        setVehicleDetail(guardiaPool[i], false);
        setVehicleShadowFlag({ m: guardiaPool[i] }, false);
      }
    }
  });

  if (!GameState.O.perf) loadVehicleModels();
  initFpArms();
}
