/* ===== src/entities/vehicleLoader.js — Carga asíncrona de modelos GLB de vehículos ===== */
import { GameState } from '../state.js';
import { M, hl, markShared, peuGlow, tailMat } from '../graphics.js';
import { _nightBackMats, _nightFrontMats, entCtx } from './shared.js';
import { attachGlbDetail, optimizeGlbMeshes, rigWheelObjects, splitMeshByPredicate } from './builders.js';
import {
  BENTLEY_MODEL_URL, BMW_M1_MODEL_URL, CLE53_MODEL_URL, SL_R129_MODEL_URL, CORVETTE_MODEL_URL, DRAGON_MODEL_URL, DUCATI_MODEL_URL, ELECTRIC_MODEL_URL, GSXR_MODEL_URL, SUPERMOTO_MODEL_URL, HONDA_ACTY_MODEL_URL, HONDA_ACTY_SPEC, HURACAN_MODEL_URL, KAMIKAZE_MODEL_URL, LAMBO_MODEL_URL, PAGANI_MODEL_URL, ROLLS_MODEL_URL, SAVEIRO_MODEL_URL,
  PORSCHE_DAKAR_MODEL_URL, BUGGY_BAJA_MODEL_URL, FORD_RAPTOR_MODEL_URL, TOYOTA_HILUX_MODEL_URL, YAMAHA_RAPTOR_MODEL_URL, CANAM_OUTLANDER_MODEL_URL, KTM_450_MODEL_URL, HONDA_CRF450_MODEL_URL, CITROEN_POLICIA_MODEL_URL, GUARDIA_REPUBLICANA_MODEL_URL,
  applyBentleyModel, applyBmwM1Model, applyCle53Model, applySlR129Model, applyCorvetteModel, applyDragonModel, applyDucatiModel, applyElectricCarModel, applyGsxrModel, applySupermotoModel, applyHuracanModel, applyKamikazeModel, applyLamboModel, applyPaganiModel, applyRollsModel, applySaveiroModel,
  applyPorscheDakarModel, applyBuggyBajaModel, applyFordRaptorModel, applyToyotaHiluxModel, applyYamahaRaptorModel, applyCanamOutlanderModel, applyKtm450Model, applyHondaCrf450Model, applyCitroenPoliciaModel, applyGuardiaRepublicanaModel, bmx,
  cutcsa, hondaActy, peu, pickup, setVehGlbTemplate, useBikeModel, useBus, useHondaActy, usePeu, usePickup, useVespa, vespa
} from './vehicleModels.js';

export function loadVehicleModels() {
  if (entCtx._glbLoadStarted) return;
  entCtx._glbLoadStarted = true;
  let tries = 0;
  const startLoad = () => {
    if (!THREE.GLTFLoader) {
      if (++tries < 80) setTimeout(startLoad, 100);
      else console.warn('GLTFLoader no disponible; usando vehículos simples.');
      return;
    }
    const loader = new THREE.GLTFLoader();

    /* Cargador de modelos de dos ruedas (BMX) */
    const loadRaceBike = (url, store, key, targetLen = 2.15) => {
      loader.load(url, gl => {
        const root = gl.scene;
        const paint = new Map();
        const cv = sm => {
          if (!sm) return M(0x222222);
          if (paint.has(sm)) return paint.get(sm);
          if (sm.map) { sm.map.colorSpace = THREE.SRGBColorSpace; markShared(sm.map); }
          const m = new THREE.MeshLambertMaterial({
            map: sm.map || null,
            color: sm.color ? sm.color.clone() : new THREE.Color(0xffffff),
            side: THREE.FrontSide
          });
          markShared(m);
          paint.set(sm, m);
          return m;
        };
        root.traverse(o => {
          if (o.isMesh) {
            markShared(o.geometry);
            o.material = cv(o.material);
            o.castShadow = true;
          }
        });
        root.updateMatrixWorld(true);
        let bb = new THREE.Box3().setFromObject(root);
        const sz = bb.getSize(new THREE.Vector3());
        root.scale.multiplyScalar(targetLen / Math.max(sz.z, 0.01));
        root.updateMatrixWorld(true);
        bb = new THREE.Box3().setFromObject(root);
        root.position.set(-(bb.min.x + bb.max.x) / 2, -bb.min.y, -(bb.min.z + bb.max.z) / 2);
        const w = new THREE.Group();
        w.add(root);
        if (key === 'bmx') {
          const tires = root.getObjectByName('Object_5');
          const rims = root.getObjectByName('Object_6');
          const frontParts = [], rearParts = [];
          for (const part of [tires, rims]) {
            if (!part) continue;
            const split = splitMeshByPredicate(part, w, (cx, cy, cz) => (cz > 0 ? 'F' : 'B'));
            if (split.F) frontParts.push(split.F);
            if (split.B) rearParts.push(split.B);
          }
          rigWheelObjects(w, [
            { spin: frontParts, isFront: true },
            { spin: rearParts, isFront: false }
          ]);
        }
        optimizeGlbMeshes(w);
        store.tpl = w;
        store.list.forEach(g => useBikeModel(store, key, g));
        store.list.length = 0;
      }, undefined, e => console.warn(url + ' GLB load error:', e));
    };
    loadRaceBike('assets/models/bmx.glb', bmx, 'bmx', 1.29);

    /* Pickup Truck (camiones) */
    loader.load('assets/models/Pickup Truck by Quaternius - qn4grQgHm8.glb', gl => {
      const root = gl.scene;
      const paint = new Map();
      const cv = sm => {
        if (!sm) return M(0x455a64);
        if (paint.has(sm)) return paint.get(sm);
        if (sm.map) { sm.map.colorSpace = THREE.SRGBColorSpace; markShared(sm.map); }
        const m = new THREE.MeshLambertMaterial({
          map: sm.map || null,
          color: sm.color ? sm.color.clone() : new THREE.Color(0xffffff),
          side: THREE.FrontSide
        });
        markShared(m);
        paint.set(sm, m);
        return m;
      };
      root.traverse(o => {
        if (o.isMesh) {
          markShared(o.geometry);
          o.material = cv(o.material);
          o.castShadow = true;
        }
      });
      root.updateMatrixWorld(true);
      let bb = new THREE.Box3().setFromObject(root);
      const sz = bb.getSize(new THREE.Vector3());
      root.scale.multiplyScalar(5.4 / Math.max(sz.z, 0.01));
      root.updateMatrixWorld(true);
      bb = new THREE.Box3().setFromObject(root);
      root.position.set(-(bb.min.x + bb.max.x) / 2, -bb.min.y, -(bb.min.z + bb.max.z) / 2);
      const w = new THREE.Group();
      w.add(root);
      const fl = root.getObjectByName('FrontWheel_L');
      const fr = root.getObjectByName('FrontWheel_R');
      const bw = root.getObjectByName('BackWheels');
      const entries = [];
      if (fl) entries.push({ spin: [fl], isFront: true });
      if (fr) entries.push({ spin: [fr], isFront: true });
      if (bw) {
        const backSplit = splitMeshByPredicate(bw, w, (cx) => (cx < 0 ? 'BR' : 'BL'));
        if (backSplit.BL) entries.push({ spin: [backSplit.BL], isFront: false });
        if (backSplit.BR) entries.push({ spin: [backSplit.BR], isFront: false });
      }
      rigWheelObjects(w, entries);
      optimizeGlbMeshes(w);
      pickup.clips = gl.animations || [];
      pickup.tpl = w;
      pickup.list.forEach(usePickup);
      pickup.list.length = 0;
    }, undefined, e => console.warn('Pickup Truck GLB load error:', e));

    /* Peugeot 208 WRX (solo deportivos y patrullas) */
    loader.load('assets/models/peugeot.glb', gl => {
      const root = gl.scene;
      const paint = new Map();
      const cv = sm => {
        if (paint.has(sm)) return paint.get(sm);
        const nm = sm.name || '';
        if (sm.map) sm.map.colorSpace = THREE.SRGBColorSpace;
        let m;
        if (nm === 'glass') m = new THREE.MeshLambertMaterial({ color: 0x0b1620, transparent: true, opacity: 0.5, depthWrite: false, side: THREE.DoubleSide });
        else if (nm === 'light_glaass') m = new THREE.MeshLambertMaterial({ color: 0x202020, transparent: true, opacity: 0.35, depthWrite: false, side: THREE.DoubleSide });
        else if (nm === 'glows') { peuGlow.map = peuGlow.emissiveMap = sm.map; peuGlow.needsUpdate = true; m = peuGlow; }
        else m = new THREE.MeshLambertMaterial({ map: sm.map || null, color: nm === 'plate' ? 0xffffff : sm.color, side: THREE.FrontSide });
        m.name = nm;
        m.userData = m.userData || {};
        m.userData.nc = nm === 'glass' || nm === 'light_glaass' || nm === 'glows';
        markShared(m);
        if (m.map) markShared(m.map);
        paint.set(sm, m);
        return m;
      };
      root.traverse(o => {
        if (o.isMesh) {
          markShared(o.geometry);
          o.material = cv(o.material);
          o.castShadow = !o.material.userData.nc;
        }
      });
      root.updateMatrixWorld(true);
      let bb = new THREE.Box3().setFromObject(root);
      const sz = bb.getSize(new THREE.Vector3());
      root.scale.multiplyScalar(4.1 / sz.z);
      root.updateMatrixWorld(true);
      bb = new THREE.Box3().setFromObject(root);
      root.position.set(-(bb.min.x + bb.max.x) / 2, -bb.min.y, -(bb.min.z + bb.max.z) / 2);
      const w = new THREE.Group();
      w.add(root);
      const peuW = { FL: { spin: [], steer: [] }, FR: { spin: [], steer: [] }, BL: { spin: [], steer: [] }, BR: { spin: [], steer: [] } };
      root.traverse(o => {
        if (!o.isMesh) return;
        const nm = o.name || '';
        const wm = nm.match(/Wheel(FL|FR|BL|BR)/);
        if (wm) { peuW[wm[1]].spin.push(o); return; }
        const cm = nm.match(/caliper_(FL|FR|BL|BR)/);
        if (cm) peuW[cm[1]].steer.push(o);
      });
      rigWheelObjects(w, [
        { spin: peuW.FL.spin, steer: peuW.FL.steer, isFront: true },
        { spin: peuW.FR.spin, steer: peuW.FR.steer, isFront: true },
        { spin: peuW.BL.spin, steer: peuW.BL.steer, isFront: false },
        { spin: peuW.BR.spin, steer: peuW.BR.steer, isFront: false }
      ]);
      optimizeGlbMeshes(w);
      peu.clips = gl.animations || [];
      peu.tpl = w;
      peu.list.forEach(usePeu);
      peu.list.length = 0;
    }, undefined, e => console.warn('Peugeot GLB load error:', e));

    /* Black SUV (Brabus G 800 Widestar — negro azabache profundo + 4 ruedas independientes) */
    loader.load('assets/models/brabus_g800.glb', gl => {
      const root = gl.scene;
      const paint = new Map();
      const DS = THREE.DoubleSide;
      const FS = THREE.FrontSide;
      const NC = new Set(['Mat_Brabus_LimoGlass', 'Mat_Brabus_HeadlightGlass', 'Mat_Brabus_TaillightLED', 'Mat_Brabus_HeadlightLED']);
      const cv = sm => {
        if (!sm) return new THREE.MeshPhongMaterial({ color: 0x030305, specular: 0x424856, shininess: 120, side: FS });
        if (paint.has(sm)) return paint.get(sm);
        const nm = sm.name || '';
        if (sm.map) { sm.map.colorSpace = THREE.SRGBColorSpace; markShared(sm.map); }
        let m;
        if (nm === 'Mat_Brabus_JetBlack') {
          m = new THREE.MeshPhongMaterial({ color: 0x030305, emissive: 0x000000, specular: 0x444b5a, shininess: 125, side: FS });
        } else if (nm === 'Mat_Brabus_Carbon') {
          m = new THREE.MeshPhongMaterial({ map: sm.map || null, color: 0x8a909a, specular: 0x555c68, shininess: 105, side: FS });
        } else if (nm === 'Mat_Brabus_PianoBlack') {
          m = new THREE.MeshPhongMaterial({ color: 0x020203, specular: 0x626a78, shininess: 130, side: FS });
        } else if (nm === 'Mat_Brabus_MatteBlack') {
          m = new THREE.MeshPhongMaterial({ color: 0x050507, specular: 0x101114, shininess: 12, side: FS });
        } else if (nm === 'Mat_Brabus_LimoGlass') {
          m = new THREE.MeshPhongMaterial({
            color: 0x020306, specular: 0x52647a, shininess: 120,
            transparent: true, opacity: 0.46, depthWrite: false, side: DS
          });
        } else if (nm === 'Mat_Brabus_HeadlightGlass') {
          m = new THREE.MeshPhongMaterial({
            color: 0xcfe3f0, specular: 0xffffff, shininess: 110,
            transparent: true, opacity: 0.22, depthWrite: false, side: DS
          });
        } else if (nm === 'Mat_Brabus_Red') {
          m = new THREE.MeshPhongMaterial({ color: 0xc81010, emissive: 0x240202, specular: 0xff7777, shininess: 90, side: FS });
        } else if (nm === 'Mat_Brabus_RedGlow') {
          m = new THREE.MeshPhongMaterial({ color: 0xe61414, emissive: 0xd90808, emissiveIntensity: 0.95, specular: 0xff8888, shininess: 100, side: FS });
        } else if (nm === 'Mat_Brabus_TaillightLED') {
          m = tailMat;
        } else if (nm === 'Mat_Brabus_HeadlightLED') {
          m = hl;
        } else if (nm === 'Mat_Brabus_AmberLED') {
          m = new THREE.MeshPhongMaterial({ color: 0xe86a0c, emissive: 0xc84c00, emissiveIntensity: 0.75, specular: 0xffbb66, shininess: 90, side: FS });
        } else if (nm === 'Mat_Brabus_DarkChrome') {
          m = new THREE.MeshPhongMaterial({ color: 0x323640, specular: 0xc8d2e0, shininess: 120, side: FS });
        } else {
          m = new THREE.MeshPhongMaterial({
            map: sm.map || null,
            color: sm.map ? 0xffffff : 0x040406,
            specular: 0x555b66,
            shininess: 70,
            side: FS
          });
        }
        if (m !== tailMat && m !== hl) {
          m.name = nm;
          m.userData = m.userData || {};
          m.userData.nc = NC.has(nm);
          markShared(m);
        }
        paint.set(sm, m);
        return m;
      };
      root.traverse(o => {
        if (!o.isMesh) return;
        markShared(o.geometry);
        const nm = o.material ? o.material.name : '';
        o.material = cv(o.material);
        o.castShadow = !NC.has(nm);
        o.receiveShadow = true;
      });
      root.updateMatrixWorld(true);
      let bb = new THREE.Box3().setFromObject(root);
      const sz = bb.getSize(new THREE.Vector3());
      root.scale.multiplyScalar(4.95 / sz.z);
      root.updateMatrixWorld(true);
      bb = new THREE.Box3().setFromObject(root);
      root.position.set(-(bb.min.x + bb.max.x) / 2, -bb.min.y, -(bb.min.z + bb.max.z) / 2);
      const w = new THREE.Group();
      w.add(root);
      const mercWheels = [];
      root.traverse(o => {
        if (/wheel/i.test(o.name || '') && o.isMesh) mercWheels.push({ spin: [o] });
      });
      rigWheelObjects(w, mercWheels);
      optimizeGlbMeshes(w);
      w._doorClips = gl.animations || [];
      setVehGlbTemplate('yukon', w, gl.animations || []);
    }, undefined, e => console.warn('Brabus G 800 GLB load error:', e));

    /* Superauto Eléctrico (cargar GLB automáticamente cuando se configure ELECTRIC_MODEL_URL) */
    if (ELECTRIC_MODEL_URL) {
      applyElectricCarModel(ELECTRIC_MODEL_URL);
    }
    /* Lamborghini Huracán Super Trofeo Evo */
    if (LAMBO_MODEL_URL) {
      applyLamboModel(LAMBO_MODEL_URL);
    }
    /* Bentley Continental GT */
    if (BENTLEY_MODEL_URL) {
      applyBentleyModel(BENTLEY_MODEL_URL);
    }
    /* Rolls-Royce */
    if (ROLLS_MODEL_URL) {
      applyRollsModel(ROLLS_MODEL_URL);
    }
    /* VW Saveiro G5 */
    if (SAVEIRO_MODEL_URL) {
      applySaveiroModel(SAVEIRO_MODEL_URL);
    }
    /* Mercedes-AMG CLE 53 Coupe (punta noreste del mapa) */
    if (CLE53_MODEL_URL) {
      applyCle53Model(CLE53_MODEL_URL);
    }
    /* Mercedes-Benz SL R129 Hardtop Coupe Rosa (P1 del Vice Parking) */
    if (SL_R129_MODEL_URL) {
      applySlR129Model(SL_R129_MODEL_URL);
    }
    /* Pagani Zonda Negro Opaco (Fortaleza del Cerro) */
    if (PAGANI_MODEL_URL) {
      applyPaganiModel(PAGANI_MODEL_URL);
    }
    /* BMW M1 Baroque Damask (Cancha azul de la Playa del Cerro) */
    if (BMW_M1_MODEL_URL) {
      applyBmwM1Model(BMW_M1_MODEL_URL);
    }
    /* Lamborghini Huracán Widebody (Concesionaria) */
    if (HURACAN_MODEL_URL) {
      applyHuracanModel(HURACAN_MODEL_URL);
    }
    /* Chevrolet Corvette C5 (Villa del Cerro) */
    if (CORVETTE_MODEL_URL) {
      applyCorvetteModel(CORVETTE_MODEL_URL);
    }

    /* Superbike Kamikaze 1000 (SC-Project, carbono, blanca) */
    if (KAMIKAZE_MODEL_URL) {
      applyKamikazeModel(KAMIKAZE_MODEL_URL);
    }

    /* Moto Dragón iridiscente (Explanada del Cerro) */
    if (DRAGON_MODEL_URL) {
      applyDragonModel(DRAGON_MODEL_URL);
    }

    /* Suzuki GSX-R Rosa con llamas plateadas (Cancha azul de la Playa del Cerro) */
    if (GSXR_MODEL_URL) {
      applyGsxrModel(GSXR_MODEL_URL);
    }

    /* Ducati Panigale V4 S (estacionada dentro del doble garage de Casa de Anuel) */
    if (DUCATI_MODEL_URL) {
      applyDucatiModel(DUCATI_MODEL_URL);
    }

    /* Supermoto 450 Negro Mate (P1 del Vice Parking) */
    if (SUPERMOTO_MODEL_URL) {
      applySupermotoModel(SUPERMOTO_MODEL_URL);
    }

    /* 8 Vehículos Off-Road (Paddock Circuito Off-Road Casabó) */
    if (PORSCHE_DAKAR_MODEL_URL) applyPorscheDakarModel(PORSCHE_DAKAR_MODEL_URL);
    if (BUGGY_BAJA_MODEL_URL) applyBuggyBajaModel(BUGGY_BAJA_MODEL_URL);
    if (FORD_RAPTOR_MODEL_URL) applyFordRaptorModel(FORD_RAPTOR_MODEL_URL);
    if (TOYOTA_HILUX_MODEL_URL) applyToyotaHiluxModel(TOYOTA_HILUX_MODEL_URL);
    if (YAMAHA_RAPTOR_MODEL_URL) applyYamahaRaptorModel(YAMAHA_RAPTOR_MODEL_URL);
    if (CANAM_OUTLANDER_MODEL_URL) applyCanamOutlanderModel(CANAM_OUTLANDER_MODEL_URL);
    if (KTM_450_MODEL_URL) applyKtm450Model(KTM_450_MODEL_URL);
    if (HONDA_CRF450_MODEL_URL) applyHondaCrf450Model(HONDA_CRF450_MODEL_URL);
    if (CITROEN_POLICIA_MODEL_URL) applyCitroenPoliciaModel(CITROEN_POLICIA_MODEL_URL);
    if (GUARDIA_REPUBLICANA_MODEL_URL) applyGuardiaRepublicanaModel(GUARDIA_REPUBLICANA_MODEL_URL);

    /* Lifan Dynamic 125 (todas las motos del mundo; reemplaza vespa_scooter_optimized.glb) */
    loader.load('assets/models/lifan_dynamic_125.glb', gl => {
      const root = gl.scene;
      const matMap = new Map();
      const convertMat = sm => {
        if (!sm) return M(0x767c84);
        if (matMap.has(sm)) return matMap.get(sm);
        const nm = sm.name || '';
        if (sm.map) { sm.map.colorSpace = THREE.SRGBColorSpace; markShared(sm.map); }
        if (sm.emissiveMap) { sm.emissiveMap.colorSpace = THREE.SRGBColorSpace; markShared(sm.emissiveMap); }

        if (nm === 'Mat_Headlight_Glow') {
          const m = new THREE.MeshPhongMaterial({
            color: 0xf6f8ff, emissive: 0xffecc8, emissiveIntensity: 0.0,
            specular: 0xffffff, shininess: 120, side: THREE.FrontSide
          });
          m.name = nm;
          markShared(m); _nightFrontMats.push(m); matMap.set(sm, m); return m;
        }
        if (nm === 'Mat_Taillight_Red') {
          const m = new THREE.MeshPhongMaterial({
            color: 0xc00e12, emissive: 0xe60808, emissiveIntensity: 0.0,
            specular: 0xff7070, shininess: 105, side: THREE.FrontSide
          });
          m.name = nm;
          markShared(m); _nightBackMats.push(m); matMap.set(sm, m); return m;
        }
        if (nm === 'Mat_Headlight_Glass') {
          const m = new THREE.MeshPhongMaterial({
            color: 0xdce8f6, specular: 0xffffff, shininess: 135,
            transparent: true, opacity: 0.24, depthWrite: false, side: THREE.DoubleSide
          });
          m.name = nm;
          m.userData = { nc: true };
          markShared(m); matMap.set(sm, m); return m;
        }

        let m;
        if (nm === 'Mat_Tank_Lifan' || nm === 'Mat_SidePanel_R' || nm === 'Mat_SidePanel_L') {
          m = new THREE.MeshPhongMaterial({
            map: sm.map || null, color: 0xffffff, specular: 0xd4dce6, shininess: 96, side: THREE.FrontSide
          });
        } else if (nm === 'Mat_Fender_Flames') {
          m = new THREE.MeshPhongMaterial({
            map: sm.map || null, color: 0xffffff, specular: 0x9aa4b4, shininess: 112, side: THREE.FrontSide
          });
        } else if (nm === 'Mat_Engine_Lifan') {
          m = new THREE.MeshPhongMaterial({
            map: sm.map || null, color: 0xffffff, specular: 0xeaf0f6, shininess: 108, side: THREE.FrontSide
          });
        } else if (nm === 'Mat_Plate_UY' || nm === 'Mat_Dashboard') {
          m = new THREE.MeshPhongMaterial({
            map: sm.map || null, color: 0xffffff, specular: 0x555c66, shininess: 48, side: THREE.FrontSide
          });
        } else if (nm === 'Mat_Nardo_Gray') {
          m = new THREE.MeshPhongMaterial({ color: 0x767c84, specular: 0xd4dce6, shininess: 96, side: THREE.FrontSide });
        } else if (nm === 'Mat_Red_Anodized') {
          m = new THREE.MeshPhongMaterial({ color: 0xb21016, specular: 0xff8088, shininess: 128, side: THREE.FrontSide });
        } else if (nm === 'Mat_Red_Metallic') {
          m = new THREE.MeshPhongMaterial({ color: 0xca1418, specular: 0xff8888, shininess: 112, side: THREE.FrontSide });
        } else if (nm === 'Mat_Fender_Black') {
          m = new THREE.MeshPhongMaterial({ color: 0x0b0c0f, specular: 0x9aa4b4, shininess: 118, side: THREE.FrontSide });
        } else if (nm === 'Mat_Frame_Black' || nm === 'Mat_Carbon_Black') {
          m = new THREE.MeshPhongMaterial({ color: 0x16181c, specular: 0x48505c, shininess: 52, side: THREE.FrontSide });
        } else if (nm === 'Mat_Seat_Black' || nm === 'Mat_Tire_Rubber' || nm === 'Mat_Rubber_Matte') {
          m = new THREE.MeshPhongMaterial({ color: 0x17181b, specular: 0x262a30, shininess: 18, side: THREE.FrontSide });
        } else if (nm === 'Mat_Grip_Gray') {
          m = new THREE.MeshPhongMaterial({ color: 0x848688, specular: 0x424448, shininess: 22, side: THREE.FrontSide });
        } else if (nm === 'Mat_Chrome') {
          m = new THREE.MeshPhongMaterial({ color: 0xe2e8ee, specular: 0xffffff, shininess: 145, side: THREE.FrontSide });
        } else if (nm === 'Mat_Alloy_Silver' || nm === 'Mat_Engine_Aluminum') {
          m = new THREE.MeshPhongMaterial({ color: 0xc0c6cd, specular: 0xf0f4f8, shininess: 110, side: THREE.FrontSide });
        } else if (nm === 'Mat_Dark_Metal') {
          m = new THREE.MeshPhongMaterial({ color: 0x3a3e44, specular: 0x8e96a4, shininess: 88, side: THREE.FrontSide });
        } else if (nm === 'Mat_Reflector_Amber' || nm === 'Mat_Turn_Amber') {
          m = new THREE.MeshPhongMaterial({
            color: 0xe08210, emissive: 0x502200, emissiveIntensity: 0.25,
            specular: 0xffcc77, shininess: 95, side: THREE.FrontSide
          });
        } else {
          m = new THREE.MeshPhongMaterial({
            map: sm.map || null,
            color: sm.map ? 0xffffff : (sm.color ? sm.color.getHex() : 0x767c84),
            specular: 0x666c78,
            shininess: 72,
            side: THREE.FrontSide
          });
        }
        m.name = nm;
        m.userData = m.userData || { nc: false };
        markShared(m);
        matMap.set(sm, m);
        return m;
      };
      root.traverse(o => {
        if (!o.isMesh) return;
        markShared(o.geometry);
        o.material = Array.isArray(o.material) ? o.material.map(convertMat) : convertMat(o.material);
        const isGlass = !Array.isArray(o.material) && o.material.userData && o.material.userData.nc;
        o.castShadow = !isGlass;
        o.receiveShadow = true;
      });
      root.updateMatrixWorld(true);
      let bb = new THREE.Box3().setFromObject(root);
      let sz = bb.getSize(new THREE.Vector3());
      const refLen = sz.z > 0.01 ? sz.z : Math.max(sz.x, 0.01);
      root.scale.multiplyScalar(2.00 / refLen);
      root.updateMatrixWorld(true);
      bb = new THREE.Box3().setFromObject(root);
      root.position.set(-(bb.min.x + bb.max.x) / 2, -bb.min.y, -(bb.min.z + bb.max.z) / 2);
      const w = new THREE.Group();
      w.add(root);
      const wf = root.getObjectByName('Wheel_Front');
      const wr = root.getObjectByName('Wheel_Rear');
      const vEntries = [];
      if (wf) vEntries.push({ spin: [wf], isFront: true, radius: 0.31 });
      if (wr) vEntries.push({ spin: [wr], isFront: false, radius: 0.31 });
      rigWheelObjects(w, vEntries);
      optimizeGlbMeshes(w);
      vespa.tpl = w;
      vespa.list.forEach(useVespa);
      vespa.list.length = 0;
    }, undefined, e => console.warn('Lifan Dynamic 125 GLB load error:', e));

    /* Cutcsa 561 (ómnibus Marcopolo Torino) */
    loader.load('assets/models/cutcsa_561.glb', gl => {
      const root = gl.scene;
      const matMap = new Map();
      const convertMat = sm => {
        if (!sm) return M(0xf2f4f7);
        if (matMap.has(sm)) return matMap.get(sm);
        const nm = sm.name || '';
        if (sm.map) { sm.map.colorSpace = THREE.SRGBColorSpace; markShared(sm.map); }
        if (sm.emissiveMap) { sm.emissiveMap.colorSpace = THREE.SRGBColorSpace; markShared(sm.emissiveMap); }
        const isGlass = nm === 'Mat_Window_Glass' || !!sm.transparent || (sm.opacity != null && sm.opacity < 0.98);
        if (isGlass) {
          const gm = new THREE.MeshPhongMaterial({
            color: 0x0f1a24,
            specular: 0x8ab4d8,
            shininess: 95,
            transparent: true,
            opacity: 0.34,
            depthWrite: false,
            side: THREE.DoubleSide
          });
          gm.userData = { nc: true };
          markShared(gm);
          matMap.set(sm, gm);
          return gm;
        }
        const colHex = sm.map ? 0xffffff : (sm.color ? sm.color.getHex() : 0xf2f4f7);
        const emHex = sm.emissive ? sm.emissive.getHex() : 0x000000;
        const hasEm = !!(sm.emissiveMap || emHex);
        const m = new THREE.MeshPhongMaterial({
          map: sm.map || null,
          emissiveMap: sm.emissiveMap || null,
          emissive: sm.emissiveMap ? 0xffffff : emHex,
          emissiveIntensity: hasEm ? 0.95 : 0,
          color: colHex,
          specular: nm === 'Mat_Chrome' || nm === 'Mat_Mirror_Glass' ? 0xffffff : 0x555e68,
          shininess: nm === 'Mat_Chrome' || nm === 'Mat_Mirror_Glass' ? 110 : 62,
          transparent: false,
          opacity: 1.0,
          depthWrite: true,
          side: THREE.FrontSide
        });
        markShared(m);
        matMap.set(sm, m);
        return m;
      };
      root.traverse(o => {
        if (!o.isMesh) return;
        markShared(o.geometry);
        o.material = Array.isArray(o.material) ? o.material.map(convertMat) : convertMat(o.material);
        const isGlass = !Array.isArray(o.material) && o.material.userData && o.material.userData.nc;
        o.castShadow = !isGlass;
        o.receiveShadow = true;
      });
      root.updateMatrixWorld(true);
      let bb = new THREE.Box3().setFromObject(root);
      let sz = bb.getSize(new THREE.Vector3());
      const refLen = sz.z > 0.01 ? sz.z : Math.max(sz.x, 0.01);
      const busScale = 10.2 / refLen;
      root.scale.multiplyScalar(busScale);
      root.updateMatrixWorld(true);
      bb = new THREE.Box3().setFromObject(root);
      root.position.set(-(bb.min.x + bb.max.x) / 2, -bb.min.y, -(bb.min.z + bb.max.z) / 2);
      const w = new THREE.Group();
      w.add(root);
      const busWheels = [];
      for (const nm of ['Wheel_FL', 'Wheel_FR', 'Wheel_RL', 'Wheel_RR']) {
        const obj = root.getObjectByName(nm);
        if (obj) busWheels.push({ spin: [obj], radius: 0.503 * busScale, isFront: nm.endsWith('FL') || nm.endsWith('FR') });
      }
      for (const nm of ['Door_FL_Pivot', 'Door_FR_Pivot', 'Door_Center_Left', 'Door_Center_Right', 'LED_Destination_Sign']) {
        const obj = root.getObjectByName(nm);
        if (obj) {
          obj.traverse(ch => {
            ch.userData = ch.userData || {};
            ch.userData.keepSeparate = true;
          });
        }
      }
      rigWheelObjects(w, busWheels);
      optimizeGlbMeshes(w);
      cutcsa.clips = gl.animations || [];
      cutcsa.tpl = w;
      cutcsa.list.forEach(useBus);
      cutcsa.list.length = 0;
    }, undefined, e => console.warn('Cutcsa 561 GLB load error:', e));

    /* Honda Acty kei truck (negro brillante + llantas BBS doradas + ventanas semi-transparentes + puertas articuladas) */
    if (HONDA_ACTY_MODEL_URL) {
      loader.load(HONDA_ACTY_MODEL_URL, gl => {
        const root = gl.scene;
        const matMap = new Map();
        const matByName = new Map();
        const convertMat = sm => {
          if (!sm) return new THREE.MeshPhongMaterial({ color: 0x0a0b0e, specular: 0x9aa6b8, shininess: 120, side: THREE.FrontSide });
          if (matMap.has(sm)) return matMap.get(sm);
          const nm = sm.name || '';
          if (nm && matByName.has(nm)) {
            const cached = matByName.get(nm);
            matMap.set(sm, cached);
            return cached;
          }
          const nml = nm.toLowerCase();
          if (sm.map) { sm.map.colorSpace = THREE.SRGBColorSpace; markShared(sm.map); }
          if (sm.emissiveMap) { sm.emissiveMap.colorSpace = THREE.SRGBColorSpace; markShared(sm.emissiveMap); }

          let m;
          if (nm === 'Mat_Headlight_Glow') {
            m = new THREE.MeshPhongMaterial({
              color: 0xf8fbff, emissive: 0xffecc8, emissiveIntensity: 0.0,
              specular: 0xffffff, shininess: 135, side: THREE.FrontSide
            });
            m.name = nm;
            markShared(m); _nightFrontMats.push(m); matMap.set(sm, m); matByName.set(nm, m); return m;
          }
          if (nm === 'Mat_Tail_Red') {
            m = new THREE.MeshPhongMaterial({
              color: 0xc81014, emissive: 0xe60808, emissiveIntensity: 0.0,
              specular: 0xff7070, shininess: 120, side: THREE.FrontSide
            });
            m.name = nm;
            markShared(m); _nightBackMats.push(m); matMap.set(sm, m); matByName.set(nm, m); return m;
          }
          if (nm === 'Mat_Headlight_Lens') {
            m = new THREE.MeshPhongMaterial({
              color: 0xe0edf8, specular: 0xffffff, shininess: 145,
              transparent: true, opacity: 0.28, depthWrite: false, side: THREE.DoubleSide
            });
            m.userData = { nc: true };
          } else if (nm === 'Mat_Glass_Tinted' || !!sm.transparent || (sm.opacity != null && sm.opacity < 0.96)) {
            m = new THREE.MeshPhongMaterial({
              color: 0x080f18, specular: 0xa2cae6, shininess: 135,
              transparent: true, opacity: 0.44, depthWrite: false, side: THREE.DoubleSide
            });
            m.userData = { nc: true };
          } else if (nm === 'Mat_Body_Black') {
            m = new THREE.MeshPhongMaterial({
              map: sm.map || null,
              color: sm.map ? 0xffffff : 0x06070a,
              emissive: 0x010102,
              specular: 0x9aa8be,
              shininess: 140,
              side: THREE.FrontSide
            });
          } else if (nm === 'Mat_Rim_Gold') {
            m = new THREE.MeshPhongMaterial({
              map: sm.map || null,
              color: sm.map ? 0xffffff : 0xe2ae28,
              emissive: 0x2a1a02,
              specular: 0xfff3b8,
              shininess: 148,
              side: THREE.FrontSide
            });
          } else if (nm === 'Mat_Rim_Silver') {
            m = new THREE.MeshPhongMaterial({
              color: 0xdce2ea, specular: 0xffffff, shininess: 145, side: THREE.FrontSide
            });
          } else if (nm === 'Mat_Brake_Caliper') {
            m = new THREE.MeshPhongMaterial({
              color: sm.color ? sm.color.getHex() : 0xc21414,
              specular: 0xff9090, shininess: 110, side: THREE.FrontSide
            });
          } else if (nm === 'Mat_Tail_Amber') {
            m = new THREE.MeshPhongMaterial({
              color: 0xef7808, emissive: 0xb04800, emissiveIntensity: 0.35,
              specular: 0xffcc77, shininess: 105, side: THREE.FrontSide
            });
          } else if (nm === 'Mat_Tail_White') {
            m = new THREE.MeshPhongMaterial({
              color: 0xebedf2, specular: 0xffffff, shininess: 115, side: THREE.FrontSide
            });
          } else if (nm === 'Mat_Chrome') {
            m = new THREE.MeshPhongMaterial({
              color: 0xe6edf4, specular: 0xffffff, shininess: 150, side: THREE.DoubleSide
            });
          } else if (nm === 'Mat_Interior_Dash') {
            m = new THREE.MeshPhongMaterial({
              map: sm.map || null,
              color: sm.map ? 0xffffff : (sm.color ? sm.color.getHex() : 0x1b1e24),
              specular: 0x353942, shininess: 26, side: THREE.DoubleSide
            });
          } else if (nm === 'Mat_Interior_Seat') {
            m = new THREE.MeshPhongMaterial({
              map: sm.map || null,
              color: sm.map ? 0xffffff : (sm.color ? sm.color.getHex() : 0x262930),
              specular: 0x2e323b, shininess: 20, side: THREE.DoubleSide
            });
          } else if (nm === 'Mat_Trim_SatinBlack') {
            m = new THREE.MeshPhongMaterial({
              color: 0x15171b, specular: 0x454c58, shininess: 46, side: THREE.FrontSide
            });
          } else if (nm === 'Mat_Chassis_Black') {
            m = new THREE.MeshPhongMaterial({
              color: 0x101216, specular: 0x2a2e36, shininess: 24, side: THREE.FrontSide
            });
          } else if (nm === 'Mat_Brake_Disc') {
            m = new THREE.MeshPhongMaterial({
              color: 0xa4acb6, specular: 0xf4f8fc, shininess: 118, side: THREE.FrontSide
            });
          } else if (nm === 'Mat_Exhaust_Steel') {
            m = new THREE.MeshPhongMaterial({
              color: 0x8b8e94, specular: 0xffe8d0, shininess: 112, side: THREE.FrontSide
            });
          } else if (nm === 'Mat_WorkLight') {
            m = new THREE.MeshPhongMaterial({
              color: 0xfff6dc, emissive: 0xffdfa0, emissiveIntensity: 0.25,
              specular: 0xffffff, shininess: 125, side: THREE.FrontSide
            });
          } else if (nm === 'Mat_Rubber_Matte' || nm === 'Mat_Tire_Rubber') {
            m = new THREE.MeshPhongMaterial({
              color: 0x14161a, specular: 0x22262e, shininess: 16, side: THREE.FrontSide
            });
          } else {
            const colHex = sm.map ? 0xffffff : (sm.color ? sm.color.getHex() : (nml.includes('gold') ? 0xe2ae28 : 0x16181c));
            m = new THREE.MeshPhongMaterial({
              map: sm.map || null,
              emissiveMap: sm.emissiveMap || null,
              emissive: sm.emissive ? sm.emissive.getHex() : 0x000000,
              emissiveIntensity: sm.emissiveMap ? 0.9 : 0,
              color: colHex,
              specular: 0x555c68,
              shininess: 72,
              side: THREE.FrontSide
            });
          }
          m.name = nm;
          m.userData = m.userData || { nc: false };
          markShared(m);
          matMap.set(sm, m);
          if (nm) matByName.set(nm, m);
          return m;
        };
        root.traverse(o => {
          if (!o.isMesh) return;
          markShared(o.geometry);
          o.material = Array.isArray(o.material) ? o.material.map(convertMat) : convertMat(o.material);
          const isGlass = !Array.isArray(o.material) && o.material.userData && o.material.userData.nc;
          o.castShadow = !isGlass;
          o.receiveShadow = true;
        });
        root.updateMatrixWorld(true);
        let bb = new THREE.Box3().setFromObject(root);
        let sz = bb.getSize(new THREE.Vector3());
        if (sz.x > sz.z * 1.15) {
          root.rotation.y = Math.PI / 2;
          root.updateMatrixWorld(true);
          bb = new THREE.Box3().setFromObject(root);
          sz = bb.getSize(new THREE.Vector3());
        }
        const refLen = sz.z > 0.01 ? sz.z : Math.max(sz.x, 0.01);
        const scaleFactor = HONDA_ACTY_SPEC.targetLength / refLen;
        root.scale.multiplyScalar(scaleFactor);
        root.updateMatrixWorld(true);
        bb = new THREE.Box3().setFromObject(root);
        root.position.set(-(bb.min.x + bb.max.x) / 2, -bb.min.y, -(bb.min.z + bb.max.z) / 2);
        const w = new THREE.Group();
        w.add(root);
        const actyWheels = [];
        for (const tag of ['FL', 'FR', 'RL', 'RR']) {
          const grp = root.getObjectByName('Wheel_' + tag);
          if (!grp) continue;
          const isFront = tag[0] === 'F';
          const spin = [];
          const steer = [];
          grp.traverse(ch => {
            if (ch === grp || !ch.isMesh) return;
            const cnm = ch.name || '';
            if (/_Caliper/i.test(cnm)) steer.push(ch);
            else if (/_(Tire|Lip|GoldMesh|Disc|Hub)/i.test(cnm)) spin.push(ch);
          });
          if (spin.length) {
            actyWheels.push({ spin, steer, isFront, radius: 0.324 * scaleFactor });
          } else {
            actyWheels.push({ spin: [grp], isFront, radius: 0.324 * scaleFactor });
          }
        }
        if (actyWheels.length) rigWheelObjects(w, actyWheels);
        optimizeGlbMeshes(w);
        hondaActy.clips = gl.animations || [];
        hondaActy.tpl = w;
        hondaActy.list.forEach(useHondaActy);
        hondaActy.list.length = 0;
      }, undefined, e => console.warn('Honda Acty GLB load error (usando fallback kei truck):', e));
    }
  };
  startLoad();
}
