/* ===== src/entities/fpArms.js — Brazos y manos 3D en primera persona (brazos_moto.glb) ===== */
import { GameState, cl } from '../state.js';
import { Cam, S, markShared } from '../graphics.js';

const ARMS_GLB_URL = 'assets/models/brazos_moto.glb';

/* Posición local respecto a la cámara en 1ª persona (Three.js: +X derecha, +Y arriba, -Z adelante).
   El rig de Blender tiene los hombros en Z≈1.48 m (Y≈1.48 en glTF). */
const MOTO_OFFSET = new THREE.Vector3(0.0, -1.60, -0.06);
const MOTO_ROT_X = 0.08;
const MOTO_SCALE = 1.0;

/* Poses disponibles exportadas desde Blender (Neutral_Open, Fist_Closed, Moto_Grip) */
const POSE_NAMES = ['Neutral_Open', 'Fist_Closed', 'Moto_Grip'];

const _state = {
  loading: false,
  loaded: false,
  root: null,
  model: null,
  mixer: null,
  actions: {},
  activePose: null,
  forcedPose: null,
  steerSmooth: 0,
  rollSmooth: 0,
  pitchSmooth: 0,
  time: 0,
};

const _tmpOffset = new THREE.Vector3();
const _tmpQuat = new THREE.Quaternion();
const _tmpEuler = new THREE.Euler(0, 0, 0, 'YXZ');

function isMotoVehicle(v) {
  if (!v) return false;
  return (
    v.type === 'moto'
    || !!v.bike
    || v.type === 'canam_outlander_1000'
    || v.type === 'yamaha_raptor_700'
    || !!v.isDucati
    || !!v.isKtm450
    || !!v.isHondaCrf450
    || !!v.isKamikaze
    || !!v.isDragon
    || !!v.isGsxr
    || !!v.isSupermoto
  );
}

function setPose(poseName, fadeDur = 0.16) {
  if (!_state.loaded || !_state.mixer) return false;
  const nextAct = _state.actions[poseName];
  if (!nextAct) return false;
  if (_state.activePose === poseName) return true;

  const prevAct = _state.activePose ? _state.actions[_state.activePose] : null;
  nextAct.reset().setEffectiveTimeScale(1).setEffectiveWeight(1).play();
  if (prevAct && prevAct !== nextAct) {
    prevAct.crossFadeTo(nextAct, fadeDur, false);
  }
  _state.activePose = poseName;
  return true;
}

function tuneArmMaterials(obj) {
  obj.traverse(child => {
    if (!child.isMesh) return;
    child.frustumCulled = false;
    child.castShadow = false;
    child.receiveShadow = false;
    if (child.geometry) markShared(child.geometry);
    const mats = Array.isArray(child.material) ? child.material : [child.material];
    const tuned = mats.map(m => {
      if (!m) return m;
      markShared(m);
      /* Evitar reflejos plásticos o recorte de normales en mangas/piel */
      if (m.name && m.name.includes('Sleeve')) {
        m.roughness = 0.90;
        m.metalness = 0.0;
      } else if (m.name && m.name.includes('Cuff')) {
        m.roughness = 0.92;
        m.metalness = 0.0;
      } else if (m.name && m.name.includes('Skin')) {
        m.roughness = 0.62;
        m.metalness = 0.0;
      }
      return m;
    });
    child.material = Array.isArray(child.material) ? tuned : tuned[0];
  });
}

function attachModel(gltf) {
  const root = new THREE.Group();
  root.name = 'FP_Arms_Moto_Root';
  root.userData.noCull = true;
  root.visible = false;

  const model = gltf.scene;
  /* En glTF export_yup=True el modelo mira hacia +Z; la cámara mira hacia -Z. */
  model.rotation.y = Math.PI;
  model.scale.setScalar(MOTO_SCALE);
  tuneArmMaterials(model);
  root.add(model);
  S.add(root);

  const mixer = new THREE.AnimationMixer(model);
  const actions = {};
  if (gltf.animations && gltf.animations.length) {
    for (const clip of gltf.animations) {
      actions[clip.name] = mixer.clipAction(clip);
    }
  }

  _state.root = root;
  _state.model = model;
  _state.mixer = mixer;
  _state.actions = actions;
  _state.loaded = true;
  _state.loading = false;

  /* Arranca en Moto_Grip si está disponible */
  if (actions.Moto_Grip) {
    setPose('Moto_Grip', 0.0);
  } else if (gltf.animations && gltf.animations[0]) {
    setPose(gltf.animations[0].name, 0.0);
  }

  if (GameState.runtime) {
    GameState.runtime.fpArms = api;
  }
}

export function loadFpArms(tries = 0) {
  if (_state.loaded || _state.loading) return;
  if (typeof THREE === 'undefined' || typeof THREE.GLTFLoader === 'undefined') {
    if (tries < 80) setTimeout(() => loadFpArms(tries + 1), 150);
    return;
  }
  _state.loading = true;
  const loader = new THREE.GLTFLoader();
  loader.load(
    ARMS_GLB_URL,
    gltf => attachModel(gltf),
    undefined,
    err => {
      _state.loading = false;
      console.warn('[fpArms] No se pudo cargar', ARMS_GLB_URL, err);
    }
  );
}

export function initFpArms() {
  if (GameState.runtime) {
    GameState.runtime.fpArms = api;
  }
  /* Disponible globalmente para pruebas rápidas en consola: __FP_ARMS__.setPose('Fist_Closed') */
  if (typeof window !== 'undefined') {
    window.__FP_ARMS__ = api;
  }
  loadFpArms();
}

export function updateFpArms(dt) {
  const root = _state.root;
  if (!_state.loaded || !root || !Cam) return;

  const { P, SH, G, input, runtime } = GameState;
  const fpBlend = runtime && runtime.fpBlend != null ? runtime.fpBlend : (input.fp ? 1 : 0);
  const inFp = fpBlend > 0.72;
  const onMoto = !!(P && P.veh && isMotoVehicle(P.veh));
  const blocked = !!(SH?.open || G?.busy || runtime?.mOpen || runtime?.phO);

  const showForced = !!(_state.forcedPose && inFp && !blocked);
  const showOnMoto = !!(onMoto && inFp && !blocked);
  const shouldShow = showForced || showOnMoto;

  root.visible = shouldShow;
  if (!shouldShow) return;

  /* Seleccionar pose activa */
  const targetPose = _state.forcedPose || (onMoto ? 'Moto_Grip' : 'Neutral_Open');
  if (_state.activePose !== targetPose && _state.actions[targetPose]) {
    setPose(targetPose, 0.14);
  }

  /* Avanzar AnimationMixer */
  const safeDt = Math.min(dt || 0.016, 0.05);
  _state.time += safeDt;
  if (_state.mixer) {
    _state.mixer.update(safeDt);
  }

  /* Reacción viva al manillar, inclinación y vibración de motor cuando está en moto */
  const v = onMoto ? P.veh : null;
  const rawSteer = v ? cl(v.steerAngle || 0, -0.7, 0.7) : 0;
  const rawRoll = v ? cl(v.roll || 0, -0.6, 0.6) : 0;
  const speed = v ? Math.abs(v.v || 0) : 0;
  const rawPitch = v ? cl((v.pitch || 0) * 0.5, -0.18, 0.18) : 0;

  const k = 1 - Math.exp(-12 * safeDt);
  _state.steerSmooth += (rawSteer - _state.steerSmooth) * k;
  _state.rollSmooth += (rawRoll - _state.rollSmooth) * k;
  _state.pitchSmooth += (rawPitch - _state.pitchSmooth) * k;

  const vibAmp = v && !v.bike ? (0.0008 + Math.min(speed / 60, 1) * 0.0022) : 0;
  const vibY = vibAmp * Math.sin(_state.time * 42.0);
  const vibX = vibAmp * 0.55 * Math.cos(_state.time * 31.0);

  /* Anclar exactamente a la cámara en 1ª persona sin lag */
  _tmpOffset.copy(MOTO_OFFSET);
  _tmpOffset.x += vibX + _state.steerSmooth * 0.025;
  _tmpOffset.y += vibY - Math.min(speed / 80, 1) * 0.012;
  _tmpOffset.z += (v && v.bike ? -0.02 : 0.0);
  _tmpOffset.applyQuaternion(Cam.quaternion);
  root.position.copy(Cam.position).add(_tmpOffset);

  _tmpEuler.set(
    MOTO_ROT_X + _state.pitchSmooth * 0.45,
    -_state.steerSmooth * 0.24,
    -_state.rollSmooth * 0.18 - _state.steerSmooth * 0.12
  );
  _tmpQuat.setFromEuler(_tmpEuler);
  root.quaternion.copy(Cam.quaternion).multiply(_tmpQuat);
}

const api = {
  get loaded() { return _state.loaded; },
  get root() { return _state.root; },
  get activePose() { return _state.activePose; },
  poses: POSE_NAMES,
  setPose(name) {
    if (!name) {
      _state.forcedPose = null;
      return;
    }
    _state.forcedPose = name;
    setPose(name, 0.14);
  },
  clearPose() {
    _state.forcedPose = null;
  },
  setOffset(x, y, z) {
    MOTO_OFFSET.set(x, y, z);
  },
};
