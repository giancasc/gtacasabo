/* ===== src/entities/leatherBag.js — Drop interactivo [E], animación de agarrado y equipamiento en hombro del bolso de cuero (assets/models/bolso_cuero.glb) ===== */
import { GameState, PERSON_SCALE, cl, es_, rnd } from '../state.js';
import { M, UNIT_BOX, WORLD_ROOT, disposeObj, markShared } from '../graphics.js';
import { onSlab } from '../world.js';
import { hit } from '../physics.js';
import { BONE_INDEX, applyLeatherBagGrabPose } from '../humanoid.js';
import { RagdollSystem } from '../ragdoll.js';

export const LEATHER_BAG_MODEL_URL = 'assets/models/bolso_cuero.glb';
export const LEATHER_BAG_DROP_CHANCE = 0.20;

const GROUND_BAG_SCALE = 1.25 * PERSON_SCALE;
const WORN_BAG_SCALE = 1.12; /* En espacio del hueso chest (pm ya tiene scale = PERSON_SCALE) */
const MAX_LEATHER_BAGS = 12;
const LEATHER_BAG_TTL = 180;
const INTERACT_RADIUS = 2.2;
const GRAB_DURATION = 0.60;
const GRAB_PICK_U = 0.42;
const GRAB_EQUIP_U = 0.88;

/* Pose local exacta sobre el hueso `chest` (bind Y = 1.38, hombro izq. anatómico en +X):
   correa apoyada directamente sobre el hombro izquierdo sin flotar y bolso colgando recto al costado */
const WORN_BAG_POS = { x: 0.405, y: -0.445, z: -0.02 };
const WORN_BAG_ROT = { x: 0.0, y: 0.0, z: 0.22 };

const _bagProbe = { x: 0, z: 0 };
const _UP_AXIS = new THREE.Vector3(0, 1, 0);
const _tmpTargetPos = new THREE.Vector3();
const _tmpTargetQuat = new THREE.Quaternion();
const _tmpTargetScale = new THREE.Vector3();
const _tmpCurPos = new THREE.Vector3();
const _tmpCurQuat = new THREE.Quaternion();
const _tmpMat = new THREE.Matrix4();

/* Matriz local precomputada del visual del bolso equipado respecto al hueso `chest` */
const _wornVisualInChestMat = (() => {
  const pivotM = new THREE.Matrix4();
  const pivotQ = new THREE.Quaternion().setFromEuler(new THREE.Euler(WORN_BAG_ROT.x, WORN_BAG_ROT.y, WORN_BAG_ROT.z, 'ZYX'));
  pivotM.compose(
    new THREE.Vector3(WORN_BAG_POS.x, WORN_BAG_POS.y, WORN_BAG_POS.z),
    pivotQ,
    new THREE.Vector3(1, 1, 1)
  );
  const visM = new THREE.Matrix4();
  const visQ = new THREE.Quaternion().setFromAxisAngle(_UP_AXIS, Math.PI * 0.5);
  visM.compose(
    new THREE.Vector3(0, 0, 0),
    visQ,
    new THREE.Vector3(WORN_BAG_SCALE, WORN_BAG_SCALE, WORN_BAG_SCALE)
  );
  return pivotM.multiply(visM);
})();

const LEATHER_BAG_MAT_TUNING = {
  Mat_Leather_Cognac:   { specular: 0x4a3524, shininess: 30, normalScale: 0.60, emissive: 0x000000 },
  Mat_Leather_Chestnut: { specular: 0x3e2a1c, shininess: 36, normalScale: 0.70, emissive: 0x000000 },
  Mat_Metal_Hardware:   { specular: 0xe6d2a2, shininess: 96, normalScale: 0.35, emissive: 0x1a1408 },
  Mat_Zipper_Tape:      { specular: 0x1c1a18, shininess: 10, normalScale: 0.50, emissive: 0x000000 }
};

let _loadState = 'idle'; // 'idle' | 'loading' | 'ready' | 'error'
let _tplRoot = null;
let _wornBagSuppressed = false;
const _externalProps = new Set();

/* Estado interno de la animación de agarrado en curso */
const _grab = {
  active: false,
  bag: null,
  t: 0,
  dur: GRAB_DURATION,
  equipped: false,
  targetYaw: 0,
  startPos: new THREE.Vector3(),
  startQuat: new THREE.Quaternion(),
  startScale: GROUND_BAG_SCALE
};

function convertBagMaterial(sm, matCache) {
  if (!sm) return M(0x7c4320);
  if (matCache.has(sm)) return matCache.get(sm);

  const nm = sm.name || '';
  const map = sm.map || null;
  const normalMap = sm.normalMap || null;
  if (map) {
    map.colorSpace = THREE.SRGBColorSpace;
    markShared(map);
  }
  if (normalMap) {
    markShared(normalMap);
  }

  /* Liberar mapas PBR no usados por MeshPhongMaterial para ahorrar memoria en PCs modestas */
  const unusedKeys = ['roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap'];
  for (let i = 0; i < unusedKeys.length; i++) {
    const tex = sm[unusedKeys[i]];
    if (tex && tex !== map && tex !== normalMap && typeof tex.dispose === 'function') {
      tex.dispose();
    }
  }

  const tune = LEATHER_BAG_MAT_TUNING[nm] || { specular: 0x3a2a1e, shininess: 28, normalScale: 0.6, emissive: 0x000000 };
  const opts = {
    map,
    normalMap,
    color: sm.color ? sm.color.clone() : new THREE.Color(0xffffff),
    specular: tune.specular,
    shininess: tune.shininess,
    emissive: tune.emissive,
    side: sm.side != null ? sm.side : THREE.DoubleSide
  };
  if (normalMap) {
    opts.normalScale = new THREE.Vector2(tune.normalScale, tune.normalScale);
  }

  const mat = markShared(new THREE.MeshPhongMaterial(opts));
  mat.name = nm;
  matCache.set(sm, mat);
  return mat;
}

/* Silueta liviana normalizada (base Y=0, largo X≈0.55, alto correa Y≈0.56) mientras termina de cargar el GLB */
function buildFallbackVisual() {
  const g = new THREE.Group();
  const body = new THREE.Mesh(UNIT_BOX, M(0x7c4320));
  body.scale.set(0.54, 0.27, 0.28);
  body.position.y = 0.135;
  const strapL = new THREE.Mesh(UNIT_BOX, M(0x4a2613));
  strapL.scale.set(0.055, 0.285, 0.295);
  strapL.position.set(-0.14, 0.142, 0);
  const strapR = new THREE.Mesh(UNIT_BOX, M(0x4a2613));
  strapR.scale.set(0.055, 0.285, 0.295);
  strapR.position.set(0.14, 0.142, 0);
  const zip = new THREE.Mesh(UNIT_BOX, M(0xc9a354));
  zip.scale.set(0.48, 0.025, 0.03);
  zip.position.y = 0.275;
  /* Correa superior arqueada simplificada para el fallback */
  const archTop = new THREE.Mesh(UNIT_BOX, M(0x4a2613));
  archTop.scale.set(0.46, 0.035, 0.045);
  archTop.position.y = 0.54;
  const archF = new THREE.Mesh(UNIT_BOX, M(0x4a2613));
  archF.scale.set(0.04, 0.30, 0.045);
  archF.position.set(0.25, 0.40, 0);
  archF.rotation.z = 0.18;
  const archB = new THREE.Mesh(UNIT_BOX, M(0x4a2613));
  archB.scale.set(0.04, 0.30, 0.045);
  archB.position.set(-0.25, 0.40, 0);
  archB.rotation.z = -0.18;
  g.add(body, strapL, strapR, zip, archTop, archF, archB);
  return g;
}

function createBagVisualInstance(scale) {
  const usesFallback = !_tplRoot;
  const visual = usesFallback ? buildFallbackVisual() : _tplRoot.clone(true);
  visual.scale.setScalar(scale);
  return { visual, usesFallback };
}

function getPlayerChestBone(pm) {
  if (!pm || !pm.rig) return null;
  if (pm.rig.boneList && pm.rig.boneList[BONE_INDEX.chest]) {
    return pm.rig.boneList[BONE_INDEX.chest];
  }
  return pm.rig.bones ? pm.rig.bones.chest : null;
}

function ensureWornBagPivot(pm) {
  const chest = getPlayerChestBone(pm);
  if (!chest) return null;
  let pivot = pm._leatherBagPivot;
  if (!pivot) {
    pivot = new THREE.Group();
    pivot.name = 'PlayerLeatherBagPivot';
    pivot.userData.ignoreBullets = true;
    pivot.userData.noPerfCull = true;
    pivot.rotation.order = 'ZYX';
    pivot.position.set(WORN_BAG_POS.x, WORN_BAG_POS.y, WORN_BAG_POS.z);
    pivot.rotation.set(WORN_BAG_ROT.x, WORN_BAG_ROT.y, WORN_BAG_ROT.z);
    chest.add(pivot);
    pm._leatherBagPivot = pivot;
  } else if (pivot.parent !== chest) {
    chest.add(pivot);
  }
  return pivot;
}

function attachWornBagVisual(pm) {
  const pivot = ensureWornBagPivot(pm);
  if (!pivot) return false;
  if (pm._leatherBagVisual) {
    disposeObj(pm._leatherBagVisual);
    pm._leatherBagVisual = null;
  }
  const { visual, usesFallback } = createBagVisualInstance(WORN_BAG_SCALE);
  visual.rotation.y = Math.PI * 0.5;
  pivot.add(visual);
  pm._leatherBagVisual = visual;
  pm._leatherBagUsesFallback = usesFallback;
  if (usesFallback) ensureLeatherBagTemplate();
  return true;
}

function isPlayerInsideClosedVehicle() {
  const { P } = GameState;
  if (P.busRide) return true;
  if (P.veh) {
    const v = P.veh;
    const openAir = v.type === 'moto' || !!v.bike || !!v.isQuad || v.type === 'yamaha_raptor_700' || v.type === 'canam_outlander_1000';
    return !openAir;
  }
  if (P.passenger && (P.passenger.phase === 'seated' || P.passenger.phase === 'exitOpenDoor')) {
    const pv = P.passenger.veh;
    if (!pv) return true;
    const openAir = pv.type === 'moto' || !!pv.bike || !!pv.isQuad;
    return !openAir;
  }
  return false;
}

function syncWornBagVisibility() {
  const { P, input, runtime } = GameState;
  const pm = runtime && runtime.pm;
  if (!pm || !pm._leatherBagPivot) return;
  if (!P.hasLeatherBag || _wornBagSuppressed) {
    pm._leatherBagPivot.visible = false;
    return;
  }
  const fpBlend = runtime.fpBlend != null ? runtime.fpBlend : (input.fp ? 1 : 0);
  const inFp = fpBlend > 0.60 || (!!input.fp && fpBlend > 0.35);
  const inClosedVeh = isPlayerInsideClosedVehicle();
  pm._leatherBagPivot.visible = !inFp && !inClosedVeh;
}

export function setWornBagSuppressed(suppressed) {
  _wornBagSuppressed = !!suppressed;
  syncWornBagVisibility();
}

export function getPlayerWornBagWorldTransform(outPos, outQuat, outScale) {
  const pm = GameState.runtime && GameState.runtime.pm;
  const chest = getPlayerChestBone(pm);
  if (!pm || !chest) return false;
  pm.updateMatrixWorld(true);
  _tmpMat.multiplyMatrices(chest.matrixWorld, _wornVisualInChestMat);
  _tmpMat.decompose(outPos, outQuat, outScale);
  return true;
}

export function createLeatherBagMesh(scale = WORN_BAG_SCALE) {
  const holder = new THREE.Group();
  holder.name = 'LeatherBagProp';
  holder.userData.ignoreBullets = true;
  holder.userData.noPerfCull = true;
  const { visual, usesFallback } = createBagVisualInstance(scale);
  holder.add(visual);
  holder.userData._bagVisual = visual;
  holder.userData._bagScale = scale;
  holder.userData._usesFallback = usesFallback;
  if (usesFallback) {
    _externalProps.add(holder);
    ensureLeatherBagTemplate();
  }
  return holder;
}

export function disposeLeatherBagMesh(holder) {
  if (!holder) return;
  _externalProps.delete(holder);
  disposeObj(holder);
}

function upgradePendingBags() {
  if (!_tplRoot) return;
  const bags = GameState.world && GameState.world.leatherBags;
  if (bags && bags.length) {
    for (let i = 0; i < bags.length; i++) {
      const b = bags[i];
      if (!b || !b.usesFallback || !b.m) continue;
      const prevQuat = b.visual ? b.visual.quaternion.clone() : null;
      const prevScale = b.visual ? b.visual.scale.x : GROUND_BAG_SCALE;
      if (b.visual) disposeObj(b.visual);
      const vis = _tplRoot.clone(true);
      if (b.grabbing && prevQuat) {
        vis.quaternion.copy(prevQuat);
        vis.scale.setScalar(prevScale);
      } else {
        vis.rotation.y = b.rotY;
        vis.scale.setScalar(GROUND_BAG_SCALE);
      }
      b.m.add(vis);
      b.visual = vis;
      b.usesFallback = false;
    }
  }
  const pm = GameState.runtime && GameState.runtime.pm;
  if (pm && GameState.P.hasLeatherBag && pm._leatherBagUsesFallback) {
    attachWornBagVisual(pm);
    syncWornBagVisibility();
  }
  if (_externalProps.size) {
    for (const holder of _externalProps) {
      if (!holder || !holder.parent) {
        _externalProps.delete(holder);
        continue;
      }
      if (holder.userData._bagVisual) {
        disposeObj(holder.userData._bagVisual);
      }
      const vis = _tplRoot.clone(true);
      vis.scale.setScalar(holder.userData._bagScale || WORN_BAG_SCALE);
      holder.add(vis);
      holder.userData._bagVisual = vis;
      holder.userData._usesFallback = false;
      _externalProps.delete(holder);
    }
  }
}

/* Elimina las asas cortas superiores ("mini correa" rígida hacia arriba) y sus herrajes sin tocar el cuerpo ni la correa larga */
function stripMiniCarryHandles(mesh) {
  const geo = mesh.geometry;
  if (!geo || !geo.attributes || !geo.attributes.position) return;
  const matName = !Array.isArray(mesh.material) && mesh.material ? (mesh.material.name || '') : '';
  if (matName !== 'Mat_Leather_Chestnut' && matName !== 'Mat_Metal_Hardware') return;

  const pos = geo.attributes.position;
  const idx = geo.index;
  const triCount = idx ? Math.floor(idx.count / 3) : Math.floor(pos.count / 3);
  const kept = [];
  let removed = 0;

  for (let t = 0; t < triCount; t++) {
    const a = idx ? idx.getX(t * 3) : t * 3;
    const b = idx ? idx.getX(t * 3 + 1) : t * 3 + 1;
    const c = idx ? idx.getX(t * 3 + 2) : t * 3 + 2;
    const cx = (pos.getX(a) + pos.getX(b) + pos.getX(c)) / 3;
    const cy = (pos.getY(a) + pos.getY(b) + pos.getY(c)) / 3;
    const cz = (pos.getZ(a) + pos.getZ(b) + pos.getZ(c)) / 3;
    const ax = Math.abs(cx);
    const az = Math.abs(cz);

    let drop = false;
    if (matName === 'Mat_Leather_Chestnut') {
      /* Dos asas cortas verticales, sus 4 cuellos base y la abrazadera superior (Y∈[0.288, 0.418], |X|≤0.117) */
      drop = ax < 0.135 && cy > 0.283 && cy < 0.435;
    } else if (matName === 'Mat_Metal_Hardware') {
      /* 2 broches metálicos de la abrazadera + 4 anillas rectangulares que sostenían las asas cortas */
      const isSnap = ax < 0.06 && cy > 0.39 && cy < 0.42;
      const isRing = ax > 0.075 && ax < 0.135 && cy > 0.268 && cy < 0.305 && az > 0.028 && az < 0.058;
      drop = isSnap || isRing;
    }

    if (drop) {
      removed++;
    } else {
      kept.push(a, b, c);
    }
  }

  if (removed > 0) {
    const useU32 = pos.count > 65535;
    geo.setIndex(useU32 ? new THREE.Uint32BufferAttribute(kept, 1) : new THREE.Uint16BufferAttribute(kept, 1));
    geo.computeBoundingBox();
    geo.computeBoundingSphere();
  }
}

export function ensureLeatherBagTemplate(tries = 0) {
  if (_loadState === 'ready' || _loadState === 'loading') return;
  if (typeof THREE.GLTFLoader === 'undefined') {
    if (tries < 60) setTimeout(() => ensureLeatherBagTemplate(tries + 1), 150);
    return;
  }
  _loadState = 'loading';
  const loader = new THREE.GLTFLoader();
  loader.load(
    LEATHER_BAG_MODEL_URL,
    gl => {
      const root = gl.scene;
      const matCache = new Map();
      root.traverse(o => {
        if (!o.isMesh) return;
        stripMiniCarryHandles(o);
        markShared(o.geometry);
        if (Array.isArray(o.material)) {
          o.material = o.material.map(m => convertBagMaterial(m, matCache));
        } else {
          o.material = convertBagMaterial(o.material, matCache);
        }
        o.castShadow = false;
        o.receiveShadow = true;
      });
      matCache.forEach((_newMat, origMat) => {
        if (origMat && typeof origMat.dispose === 'function') origMat.dispose();
      });

      /* Normalizar en escala 1:1 con base exactamente en Y = 0 y centrado en X/Z */
      root.scale.setScalar(1);
      root.updateMatrixWorld(true);
      const bb = new THREE.Box3().setFromObject(root);
      if (!bb.isEmpty()) {
        root.position.set(
          -(bb.min.x + bb.max.x) * 0.5,
          -bb.min.y,
          -(bb.min.z + bb.max.z) * 0.5
        );
      }

      const tpl = new THREE.Group();
      tpl.name = 'BolsoCueroTemplate';
      tpl.userData.ignoreBullets = true;
      tpl.userData.noPerfCull = true;
      tpl.add(root);

      _tplRoot = tpl;
      _loadState = 'ready';
      upgradePendingBags();
    },
    undefined,
    err => {
      _loadState = 'error';
      console.warn('Error cargando ' + LEATHER_BAG_MODEL_URL + ':', err);
    }
  );
}

export function dropLeatherBag(x, z) {
  const world = GameState.world;
  if (!world) return null;
  if (!world.leatherBags) world.leatherBags = [];
  const bags = world.leatherBags;

  /* Mantener tope de bolsos activos (sin expulsar uno que esté siendo agarrado) */
  while (bags.length >= MAX_LEATHER_BAGS) {
    let dropIdx = 0;
    while (dropIdx < bags.length && bags[dropIdx] && bags[dropIdx].grabbing) dropIdx++;
    if (dropIdx >= bags.length) break;
    const oldest = bags.splice(dropIdx, 1)[0];
    if (oldest && oldest.m) disposeObj(oldest.m);
  }

  /* Desplazamiento aleatorio suave junto al turro, evitando quedar dentro de paredes */
  const ang = rnd(0, Math.PI * 2);
  const off = rnd(0.55, 1.2);
  _bagProbe.x = x + Math.cos(ang) * off;
  _bagProbe.z = z + Math.sin(ang) * off;
  hit(_bagProbe, 0.35);
  const bx = _bagProbe.x;
  const bz = _bagProbe.z;
  const by = onSlab(bx, bz);
  const rotY = rnd(0, Math.PI * 2);

  const grp = new THREE.Group();
  grp.userData.ignoreBullets = true;
  grp.userData.noPerfCull = true;
  grp.position.set(bx, by, bz);

  const { visual, usesFallback } = createBagVisualInstance(GROUND_BAG_SCALE);
  visual.rotation.y = rotY;
  grp.add(visual);

  WORLD_ROOT.add(grp);

  const bag = {
    m: grp,
    visual,
    x: bx,
    y: by,
    z: bz,
    rotY,
    life: LEATHER_BAG_TTL,
    pickupCd: 0.25,
    grabbing: false,
    grabLifted: false,
    usesFallback
  };
  bags.push(bag);

  if (usesFallback) ensureLeatherBagTemplate();
  return bag;
}

export function maybeDropLeatherBag(x, z) {
  if (Math.random() < LEATHER_BAG_DROP_CHANCE) {
    return dropLeatherBag(x, z);
  }
  return null;
}

/* ---------- API pública de estado y equipamiento del bolso en el jugador ---------- */
export function hasPlayerLeatherBag() {
  return !!(GameState.player && GameState.player.hasLeatherBag);
}

export function isLeatherBagGrabActive() {
  return !!_grab.active;
}

export function equipPlayerLeatherBag() {
  const pm = GameState.runtime && GameState.runtime.pm;
  GameState.player.hasLeatherBag = true;
  if (pm) {
    if (!pm._leatherBagVisual) {
      attachWornBagVisual(pm);
    } else if (pm._leatherBagUsesFallback && _tplRoot) {
      attachWornBagVisual(pm);
    } else {
      ensureWornBagPivot(pm);
    }
    syncWornBagVisibility();
  }
  return true;
}

export function removePlayerLeatherBag() {
  if (_grab.active) cancelLeatherBagGrab(false);
  GameState.player.hasLeatherBag = false;
  const pm = GameState.runtime && GameState.runtime.pm;
  if (pm) {
    if (pm._leatherBagVisual) {
      disposeObj(pm._leatherBagVisual);
      pm._leatherBagVisual = null;
    }
    if (pm._leatherBagPivot) {
      pm._leatherBagPivot.visible = false;
    }
    pm._leatherBagUsesFallback = false;
  }
  return true;
}

export function syncPlayerLeatherBag() {
  if (hasPlayerLeatherBag()) {
    equipPlayerLeatherBag();
  } else {
    removePlayerLeatherBag();
  }
}

function disposeWorldBag(bag) {
  if (!bag) return;
  const bags = GameState.world && GameState.world.leatherBags;
  if (bags) {
    const idx = bags.indexOf(bag);
    if (idx >= 0) bags.splice(idx, 1);
  }
  if (bag.m) {
    disposeObj(bag.m);
    bag.m = null;
  }
  bag.visual = null;
}

export function cancelLeatherBagGrab(completeIfLifted = false) {
  if (!_grab.active) return;
  const bag = _grab.bag;
  const lifted = _grab.t >= GRAB_PICK_U * _grab.dur;
  const alreadyEquipped = _grab.equipped;

  _grab.active = false;
  _grab.bag = null;
  _grab.t = 0;
  _grab.equipped = false;

  if (alreadyEquipped) return;

  if (completeIfLifted && lifted && bag) {
    disposeWorldBag(bag);
    equipPlayerLeatherBag();
  } else if (bag && bag.m && bag.visual) {
    bag.grabbing = false;
    bag.grabLifted = false;
    bag.m.position.set(bag.x, bag.y, bag.z);
    bag.visual.rotation.set(0, bag.rotY, 0);
    bag.visual.scale.setScalar(GROUND_BAG_SCALE);
  }
}

function canPlayerGrabLeatherBag() {
  const { G, P, SH, SEAT, runtime } = GameState;
  const pm = runtime && runtime.pm;
  if (G.inside >= 0) return false;
  if (P.veh || P.enteringVeh || P.exitingVeh || P.passenger || P.busRide || P.carjack || P.doorAction) return false;
  if (P.hp <= 0 || (GameState.fx && GameState.fx.fainting) || P.ragdollT > 0 || (pm && RagdollSystem.isActive(pm))) return false;
  if (SH.open || G.busy || SEAT.on || runtime.mOpen || runtime.dap || P.pc > 0) return false;
  if (GameState.intro && GameState.intro.active) return false;
  if (hasPlayerLeatherBag() || _grab.active) return false;
  return true;
}

export function getNearbyLeatherBag(maxRadius = INTERACT_RADIUS) {
  if (!canPlayerGrabLeatherBag()) return null;
  const { P, world } = GameState;
  const bags = world && world.leatherBags;
  if (!bags || !bags.length) return null;

  let best = null;
  let bestD2 = maxRadius * maxRadius;
  for (let i = 0; i < bags.length; i++) {
    const b = bags[i];
    if (!b || !b.m || b.grabbing || b.pickupCd > 0) continue;
    const dx = b.x - P.x;
    const dz = b.z - P.z;
    const d2 = dx * dx + dz * dz;
    if (d2 <= bestD2) {
      bestD2 = d2;
      best = b;
    }
  }
  if (!best) return null;
  return { bag: best, dist: Math.sqrt(bestD2) };
}

export function tryInteractLeatherBag() {
  const near = getNearbyLeatherBag(INTERACT_RADIUS);
  if (!near || !near.bag) return false;
  const bag = near.bag;
  const { P } = GameState;

  bag.grabbing = true;
  bag.grabLifted = false;
  _grab.active = true;
  _grab.bag = bag;
  _grab.t = 0;
  _grab.dur = GRAB_DURATION;
  _grab.equipped = false;
  _grab.startPos.set(bag.x, bag.y, bag.z);
  _grab.startQuat.setFromAxisAngle(_UP_AXIS, bag.rotY);
  _grab.startScale = GROUND_BAG_SCALE;

  const dx = bag.x - P.x;
  const dz = bag.z - P.z;
  _grab.targetYaw = (dx * dx + dz * dz > 0.02) ? Math.atan2(dx, dz) : P.a;
  return true;
}

function stepLeatherBagGrab(dt) {
  if (!_grab.active) return;
  const { G, P, SH, SEAT, input, runtime } = GameState;
  const pm = runtime && runtime.pm;
  const bag = _grab.bag;

  /* Cortar limpiamente si el jugador muere, entra en ragdoll, sube a un vehículo o cambia de estado */
  const deadOrRag = P.hp <= 0 || (GameState.fx && GameState.fx.fainting) || P.ragdollT > 0 || (pm && RagdollSystem.isActive(pm));
  if (deadOrRag || !pm) {
    cancelLeatherBagGrab(false);
    return;
  }
  const interruptedAlive = G.inside >= 0 || P.veh || P.enteringVeh || P.exitingVeh || P.passenger || P.busRide || P.carjack || SH.open || SEAT.on || runtime.dap;
  if (interruptedAlive) {
    cancelLeatherBagGrab(true);
    return;
  }
  if (!_grab.equipped && (!bag || !bag.m || !bag.visual)) {
    cancelLeatherBagGrab(false);
    return;
  }

  _grab.t += dt;
  const u = cl(_grab.t / _grab.dur, 0, 1);

  /* Orientar suavemente al jugador hacia el bolso durante el alcance (en 3ª persona) */
  if (u < GRAB_PICK_U && !input.fp) {
    const dA = Math.atan2(Math.sin(_grab.targetYaw - P.a), Math.cos(_grab.targetYaw - P.a));
    P.a = Math.atan2(Math.sin(P.a + dA * (1 - Math.exp(-12 * dt))), Math.cos(P.a + dA * (1 - Math.exp(-12 * dt))));
    pm.rotation.y = P.a;
  }

  const moveSpd = Math.hypot(P.vx || 0, P.vz || 0);
  const isMoving = moveSpd > 0.35;
  applyLeatherBagGrabPose(pm, u, isMoving);

  /* Fase 2: levantar el bolso desde el suelo en arco suave hacia el hombro izquierdo */
  if (!_grab.equipped && u >= GRAB_PICK_U) {
    bag.grabLifted = true;
    const chest = getPlayerChestBone(pm);
    if (chest) {
      pm.updateMatrixWorld(true);
      _tmpMat.multiplyMatrices(chest.matrixWorld, _wornVisualInChestMat);
      _tmpMat.decompose(_tmpTargetPos, _tmpTargetQuat, _tmpTargetScale);

      const liftT = es_((u - GRAB_PICK_U) / (GRAB_EQUIP_U - GRAB_PICK_U));
      const arc = Math.sin(liftT * Math.PI);
      const pScale = pm.scale.x || PERSON_SCALE;
      const leftX = Math.cos(P.a);
      const leftZ = -Math.sin(P.a);

      _tmpCurPos.lerpVectors(_grab.startPos, _tmpTargetPos, liftT);
      _tmpCurPos.x += leftX * arc * 0.20 * pScale;
      _tmpCurPos.y += arc * 0.24 * pScale;
      _tmpCurPos.z += leftZ * arc * 0.20 * pScale;

      _tmpCurQuat.copy(_grab.startQuat).slerp(_tmpTargetQuat, liftT);
      const curScale = _grab.startScale + (_tmpTargetScale.x - _grab.startScale) * liftT;

      bag.m.position.copy(_tmpCurPos);
      bag.visual.quaternion.copy(_tmpCurQuat);
      bag.visual.scale.setScalar(curScale);
    }

    if (u >= GRAB_EQUIP_U) {
      disposeWorldBag(bag);
      _grab.bag = null;
      _grab.equipped = true;
      equipPlayerLeatherBag();
    }
  }

  if (u >= 1) {
    if (!_grab.equipped && bag) {
      disposeWorldBag(bag);
      equipPlayerLeatherBag();
    }
    _grab.active = false;
    _grab.bag = null;
    _grab.t = 0;
    _grab.equipped = false;
  }
}

export function updateLeatherBags(dt) {
  const { G, P, world } = GameState;
  const bags = world && world.leatherBags;

  if (bags && bags.length) {
    const out2 = G.inside < 0;
    const perf = !!GameState.O.perf;
    const maxD = perf ? 65 : 105;
    const maxD2 = maxD * maxD;

    for (let i = bags.length - 1; i >= 0; i--) {
      const b = bags[i];
      if (!b || !b.m) {
        bags.splice(i, 1);
        continue;
      }
      if (b.grabbing) {
        if (!b.m.visible) b.m.visible = true;
        continue;
      }
      b.life -= dt;
      if (b.life <= 0) {
        disposeObj(b.m);
        bags.splice(i, 1);
        continue;
      }
      if (b.pickupCd > 0) b.pickupCd = Math.max(0, b.pickupCd - dt);

      const dx = b.x - P.x;
      const dz = b.z - P.z;
      const dSq = dx * dx + dz * dz;
      const vis = out2 && dSq < maxD2;
      if (b.m.visible !== vis) b.m.visible = vis;
    }
  }

  stepLeatherBagGrab(dt);
  syncWornBagVisibility();
}

export function clearLeatherBags() {
  removePlayerLeatherBag();
  const bags = GameState.world && GameState.world.leatherBags;
  if (!bags || !bags.length) return;
  for (let i = 0; i < bags.length; i++) {
    const b = bags[i];
    if (b && b.m) disposeObj(b.m);
  }
  bags.length = 0;
}
