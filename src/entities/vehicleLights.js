/* ===== src/entities/vehicleLights.js — Faros y luces de vehículos ===== */
import { GameState, cl } from '../state.js';
import { S, hl, peuGlow, tailMat } from '../graphics.js';
import { _nightBackMats, _nightFrontMats } from './shared.js';

const IS_MOBILE_VEH_LIGHTS = typeof navigator !== 'undefined' && (
  (navigator.maxTouchPoints || 0) > 0 || /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '')
);

/* ---------- Sistema simple de luces de faros (apagados de día para 0 SpotLights en shader; fijos de noche para 0 recompilaciones) ---------- */
const CAR_SPOT_POOL = [];
for (let i = 0; i < 3; i++) {
  const sl = new THREE.SpotLight(0xfff3d4, 0, 56, Math.PI / 4.3, 0.58, 0);
  sl.castShadow = false;
  sl.visible = false;
  S.add(sl, sl.target);
  CAR_SPOT_POOL.push(sl);
}

const _vehSpotCands = [];
const _hlOriginTmp = new THREE.Vector3();
const _hlTargetTmp = new THREE.Vector3();

function getVehicleHeadlightSpec(w) {
  if (!w || w.bike) return null;
  const t = w.type || 'car';
  if (t === 'moto') {
    if (w.isKtm450) {
      return { single: true, frontZ: 0.78, headX: 0, headY: 0.96, xenon: true };
    }
    if (w.isCrf450) {
      return { single: true, frontZ: 0.86, headX: 0, headY: 1.02, xenon: true };
    }
    if (w.isSupermoto) {
      return { single: true, frontZ: 0.72, headX: 0, headY: 0.90, xenon: true };
    }
    if (w.isDucati) {
      return { single: false, frontZ: 0.90, headX: 0.11, headY: 0.74, xenon: true };
    }
    if (w.isGsxr) {
      return { single: true, frontZ: 0.84, headX: 0, headY: 0.80, xenon: true };
    }
    if (w.isDragon) {
      return { single: false, frontZ: 0.90, headX: 0.13, headY: 0.82, xenon: false };
    }
    if (w.isKamikaze) {
      return { single: false, frontZ: 0.90, headX: 0.14, headY: 0.74, xenon: true };
    }
    return { single: true, frontZ: 0.62, headX: 0, headY: 0.86, xenon: false };
  }
  if (t === 'bus') {
    return { single: false, frontZ: 5.06, headX: 0.74, headY: 0.76, xenon: false };
  }
  if (t === 'truck') {
    return { single: false, frontZ: 2.58, headX: 0.72, headY: 0.88, xenon: false };
  }
  if (t === 'yukon') {
    return { single: false, frontZ: 2.46, headX: 0.74, headY: 0.94, xenon: true };
  }
  if (t === 'lambo') {
    return { single: false, frontZ: 2.36, headX: 0.70, headY: 0.70, xenon: true };
  }
  if (t === 'electric') {
    return { single: false, frontZ: 2.30, headX: 0.72, headY: 0.70, xenon: true };
  }
  if (t === 'rolls') {
    return { single: false, frontZ: 2.62, headX: 0.72, headY: 0.78, xenon: true };
  }
  if (t === 'bentley') {
    return { single: false, frontZ: 2.42, headX: 0.70, headY: 0.76, xenon: true };
  }
  if (t === 'saveiro') {
    return { single: false, frontZ: 2.26, headX: 0.62, headY: 0.50, xenon: true };
  }
  if (t === 'cle53') {
    return { single: false, frontZ: 2.40, headX: 0.68, headY: 0.68, xenon: true };
  }
  if (t === 'sl_r129') {
    return { single: false, frontZ: 2.18, headX: 0.56, headY: 0.52, xenon: false };
  }
  if (t === 'pagani') {
    return { single: false, frontZ: 2.18, headX: 0.74, headY: 0.54, xenon: true };
  }
  if (t === 'bmw_m1') {
    return { single: false, frontZ: 2.14, headX: 0.56, headY: 0.34, xenon: false };
  }
  if (t === 'corvette') {
    return { single: false, frontZ: 2.04, headX: 0.60, headY: 0.63, xenon: true };
  }
  if (t === 'huracan') {
    return { single: false, frontZ: 2.15, headX: 0.64, headY: 0.54, xenon: true };
  }
  if (t === 'honda_acty') {
    return { single: false, frontZ: 1.66, headX: 0.56, headY: 0.66, xenon: false };
  }
  if (t === 'porsche_911_dakar') {
    return { single: false, frontZ: 2.24, headX: 0.64, headY: 0.74, xenon: true };
  }
  if (t === 'buggy_baja') {
    return { single: false, frontZ: 1.84, headX: 0.48, headY: 0.92, xenon: true };
  }
  if (t === 'ford_f150_raptor') {
    return { single: false, frontZ: 2.74, headX: 0.78, headY: 1.02, xenon: true };
  }
  if (t === 'toyota_hilux_dakar') {
    return { single: false, frontZ: 2.58, headX: 0.72, headY: 0.96, xenon: true };
  }
  if (t === 'yamaha_raptor_700') {
    return { single: false, frontZ: 0.90, headX: 0.24, headY: 0.76, xenon: true };
  }
  if (t === 'canam_outlander_1000') {
    return { single: false, frontZ: 1.06, headX: 0.34, headY: 0.82, xenon: true };
  }
  if (t === 'patrol') {
    if (w.isGuardia) {
      return { single: false, frontZ: 2.58, headX: 0.72, headY: 0.94, xenon: true };
    }
    return { single: false, frontZ: 2.16, headX: 0.60, headY: 0.60, xenon: true };
  }
  return { single: false, frontZ: 2.12, headX: 0.65, headY: 0.74, xenon: false };
}

function aimHeadlightSpot(sl, w, spec, lx, dist, intensity, angle) {
  const g = w.m;
  g.updateMatrixWorld();
  _hlOriginTmp.set(lx, spec.headY + 0.08, spec.frontZ + 0.12);
  g.localToWorld(_hlOriginTmp);
  _hlTargetTmp.set(lx * 0.65, spec.headY - 1.1, spec.frontZ + 20);
  g.localToWorld(_hlTargetTmp);

  sl.color.setHex(spec.xenon ? 0xe8f5ff : 0xfff3d4);
  sl.intensity = intensity * Math.PI;
  sl.distance = dist;
  sl.angle = angle;
  sl.position.copy(_hlOriginTmp);
  sl.target.position.copy(_hlTargetTmp);
  sl.target.updateMatrixWorld();
}

function isVehicleLightsOn(w, pv, SH, isCop) {
  if (!w || !w.m || w.bike || !w.m.visible) return false;
  if (w._inTrailer || w._inOffroadTrailer) return false;
  if (w._lightsOffUntilMounted && !(w === pv && !(SH && SH.open)) && !w._npcMounted) return false;
  if (Math.abs(w.roll || 0) >= 1.25) return false;
  if (w === pv && !(SH && SH.open)) return true;
  if (isCop) return !w.of;
  return !!(w.npcDriven || w._npcCallerActive);
}

function cloneVehicleLightMat(mat, cache, bucket) {
  let kind = null;
  if (mat === hl) kind = 'hl';
  else if (mat === tailMat) kind = 'tail';
  else if (mat === peuGlow) kind = 'glow';
  else if (_nightFrontMats.indexOf(mat) >= 0) kind = 'nf';
  else if (_nightBackMats.indexOf(mat) >= 0) kind = 'nb';
  else if (mat && (mat.name === 'Mat_Dragon_Eye_Glow' || mat.name === 'Mat_LCD_Screen')) kind = 'dg';
  if (!kind) return mat;

  let cloned = cache.get(mat);
  if (!cloned) {
    cloned = mat.clone();
    if (kind === 'hl' || kind === 'tail' || kind === 'glow') {
      cloned.emissive.setRGB(0, 0, 0);
    } else if (kind === 'dg') {
      cloned.userData = Object.assign({}, cloned.userData, {
        _baseEmissiveIntensity: mat.emissiveIntensity != null ? mat.emissiveIntensity : 1.0
      });
      cloned.emissiveIntensity = 0;
    } else {
      cloned.emissiveIntensity = 0;
    }
    cache.set(mat, cloned);
    if (kind === 'hl') bucket.hl.push(cloned);
    else if (kind === 'tail') bucket.tail.push(cloned);
    else if (kind === 'glow') bucket.glow.push(cloned);
    else if (kind === 'nf') bucket.nf.push(cloned);
    else if (kind === 'nb') bucket.nb.push(cloned);
    else if (kind === 'dg') bucket.dg.push(cloned);
  }
  return cloned;
}

function ensureVehicleLightMats(w) {
  if (!w || !w.m) return null;
  const childCount = w.m.children.length;
  const glbRef = w.m._glb || null;
  if (w._hlMatsInit && w._hlChildCount === childCount && w._hlGlbRef === glbRef) return w._hlMats;
  const bucket = w._hlMats || { hl: [], tail: [], glow: [], nf: [], nb: [], dg: [] };
  if (!bucket.dg) bucket.dg = [];
  const cache = new Map();
  w.m.traverse((obj) => {
    if (!obj.isMesh || !obj.material) return;
    if (Array.isArray(obj.material)) {
      let changed = false;
      for (let i = 0; i < obj.material.length; i++) {
        const cur = obj.material[i];
        const next = cloneVehicleLightMat(cur, cache, bucket);
        if (next !== cur) {
          obj.material[i] = next;
          changed = true;
        }
      }
      if (changed) obj.material = obj.material.slice();
    } else {
      const next = cloneVehicleLightMat(obj.material, cache, bucket);
      if (next !== obj.material) obj.material = next;
    }
  });
  w._hlMats = bucket;
  w._hlMatsInit = true;
  w._hlChildCount = childCount;
  w._hlGlbRef = glbRef;
  return bucket;
}

function applyVehicleLightEmissive(w, amt, suppressAlwaysOn = false) {
  const b = ensureVehicleLightMats(w);
  if (!b) return;
  for (let i = 0; i < b.hl.length; i++) {
    b.hl[i].emissive.setRGB(0.95 * amt, 0.92 * amt, 0.65 * amt);
  }
  for (let i = 0; i < b.tail.length; i++) {
    b.tail[i].emissive.setRGB(0.85 * amt, 0, 0);
  }
  for (let i = 0; i < b.glow.length; i++) {
    b.glow[i].emissive.setRGB(0.95 * amt, 0.95 * amt, 0.95 * amt);
  }
  for (let i = 0; i < b.nf.length; i++) {
    b.nf[i].emissiveIntensity = 0.95 * amt;
  }
  for (let i = 0; i < b.nb.length; i++) {
    b.nb[i].emissiveIntensity = 0.85 * amt;
  }
  if (b.dg) {
    for (let i = 0; i < b.dg.length; i++) {
      const dm = b.dg[i];
      dm.emissiveIntensity = suppressAlwaysOn ? 0 : (dm.userData?._baseEmissiveIntensity ?? 1.0);
    }
  }
}

export function updateVehicleLights() {
  const { G, P, SH, world, time } = GameState;
  const rawNight = time.night != null ? time.night : 0;
  const nightAmt = cl((rawNight - 0.08) / 0.92, 0, 1);
  const active = G.inside < 0 && nightAmt > 0.02;
  const pv = P.veh;

  /* Asegura que los materiales compartidos queden apagados (las ópticas se clonan por vehículo) */
  for (let i = 0; i < _nightFrontMats.length; i++) {
    if (_nightFrontMats[i].emissiveIntensity !== 0) _nightFrontMats[i].emissiveIntensity = 0;
  }
  for (let i = 0; i < _nightBackMats.length; i++) {
    if (_nightBackMats[i].emissiveIntensity !== 0) _nightBackMats[i].emissiveIntensity = 0;
  }
  if (tailMat.emissive.r !== 0 || tailMat.emissive.g !== 0 || tailMat.emissive.b !== 0) {
    tailMat.emissive.setRGB(0, 0, 0);
  }

  /* Ópticas emisivas individuales por vehículo (solo clona materiales cuando el vehículo enciende luces; apagado usa compartidos en 0) */
  const syncList = (list, isCop) => {
    for (let i = 0; i < list.length; i++) {
      const w = list[i];
      if (!w || !w.m || w.bike) continue;
      const suppressAlwaysOn = !!(w._inTrailer || w._inOffroadTrailer || (w._lightsOffUntilMounted && w !== pv && !w._npcMounted));
      const on = active && isVehicleLightsOn(w, pv, SH, isCop);
      const targetAmt = on ? nightAmt : 0;
      const glbChanged = w._hlGlbRef !== (w.m._glb || null) || w._hlChildCount !== w.m.children.length;
      if (!on && !w._hlMatsInit && !(suppressAlwaysOn && w.isDragon)) {
        w._hlOn = false;
        w._hlAmt = 0;
        w._hlSuppressAlwaysOn = suppressAlwaysOn;
        continue;
      }
      if (!w._hlMatsInit || glbChanged || w._hlOn !== on || w._hlSuppressAlwaysOn !== suppressAlwaysOn || Math.abs((w._hlAmt || 0) - targetAmt) > 0.004) {
        applyVehicleLightEmissive(w, targetAmt, suppressAlwaysOn);
        w._hlOn = on;
        w._hlAmt = targetAmt;
        w._hlSuppressAlwaysOn = suppressAlwaysOn;
      }
    }
  };
  syncList(world.vehs, false);
  syncList(world.cops, true);

  if (!active) {
    for (let i = 0; i < CAR_SPOT_POOL.length; i++) {
      if (CAR_SPOT_POOL[i].intensity !== 0) CAR_SPOT_POOL[i].intensity = 0;
      if (CAR_SPOT_POOL[i].visible) CAR_SPOT_POOL[i].visible = false;
    }
    return;
  }

  const perf = !!GameState.O.perf;
  const maxSpotD2 = perf ? (44 * 44) : (64 * 64);
  const maxSpots = (perf || IS_MOBILE_VEH_LIGHTS) ? 2 : CAR_SPOT_POOL.length;
  for (let i = 0; i < CAR_SPOT_POOL.length; i++) {
    const wantVis = i < maxSpots;
    if (CAR_SPOT_POOL[i].visible !== wantVis) CAR_SPOT_POOL[i].visible = wantVis;
  }
  let used = 0;

  if (pv && isVehicleLightsOn(pv, pv, SH, false)) {
    const spec = getVehicleHeadlightSpec(pv);
    if (spec && used < maxSpots) {
      if (spec.single) {
        aimHeadlightSpot(CAR_SPOT_POOL[used++], pv, spec, 0, 48, 4.6 * nightAmt, Math.PI / 4.4);
      } else {
        aimHeadlightSpot(CAR_SPOT_POOL[used++], pv, spec, 0, 58, 4.8 * nightAmt, Math.PI / 3.7);
      }
    }
  }

  if (used < maxSpots) {
    _vehSpotCands.length = 0;
    const collect = (list, isCop) => {
      for (let i = 0; i < list.length; i++) {
        const w = list[i];
        if (!w || w === pv) continue;
        if (!isVehicleLightsOn(w, pv, SH, isCop)) continue;
        const dx = w.x - P.x, dz = w.z - P.z;
        const d2 = dx * dx + dz * dz;
        if (d2 < maxSpotD2) _vehSpotCands.push({ w, d2 });
      }
    };
    collect(world.vehs, false);
    collect(world.cops, true);

    if (_vehSpotCands.length > 0) {
      _vehSpotCands.sort((a, b) => a.d2 - b.d2);
      for (let i = 0; i < _vehSpotCands.length && used < maxSpots; i++) {
        const { w } = _vehSpotCands[i];
        const spec = getVehicleHeadlightSpec(w);
        if (!spec) continue;
        aimHeadlightSpot(CAR_SPOT_POOL[used++], w, spec, 0, 44, 3.8 * nightAmt, Math.PI / 3.9);
      }
    }
  }

  for (let i = used; i < CAR_SPOT_POOL.length; i++) {
    if (CAR_SPOT_POOL[i].intensity !== 0) CAR_SPOT_POOL[i].intensity = 0;
  }
}
