/* ===== src/world.js — Mapa de Casabó, interiores, Estadio, Feria, graffitis, cerros y cielo ===== */
import {
  GameState, SCRATCH, P_, N, O, LIM_EXT, DEALERSHIP_BI, DEALERSHIP_BJ, MANSION_BI, MANSION_BJ, MX, MZ, STATION_BI, STATION_BJ, SX0, SZ0, PERSON_SCALE, DX, DZ,
  rnd, pick, currentWeekday, ownsFlashlight, registerResetHandler
} from './state.js';
import {
  S, Cam, WORLD_ROOT, INTERIORS_ROOT, hemi, sun, plight, iL, sk, cD, cN, cS,
  M, winMat, lampMat, hl, peuGlow, rg, markShared,
  UNIT_BOX, UNIT_BOX_GROUND, UNIT_CYL_6, UNIT_SPH, UNIT_CONE,
  GraphicsController, FrustumCull, onGraphicsApply
} from './graphics.js';

let _curRoot = WORLD_ROOT;
let _say = () => {};
let _sms = () => {};
let _fade = fn => fn();
let _invalidateHG = () => {};
let _personFn = null;

const _topDay = new THREE.Color(0x1a56b8);
const _topNight = new THREE.Color(0x020512);
const _topSunset = new THREE.Color(0x282756);
const _skyTop = new THREE.Color();
const _skyGrayTop = new THREE.Color();
const _skyFlash = new THREE.Color(0xdce8ff);

export const worldRefs = {
  road: null,
  hills: null,
  FER: null,
  cls: [],
  sn: null,
  moon: null,
  st: null,
  skyDome: null,
  skyUniforms: null,
  lintLight: null,
  stadiumLights: [],
  feriaRads: [],
  mansion: null,
  dealershipStar: null,
  dealershipLights: [],
  cloudMat: null,
  graffitiMesh: null,
  clutterMesh: null,
  labels: []
};
let _worldFrame = 0;
let _labelsTrack = false;
let _batching = false;
const _boxBatches = { extCast: [], extNo: [], intNo: [] };

function flushBoxBatches() {
  const flush = (list, root, cast, receive) => {
    if (!list.length) return null;
    const m = new THREE.InstancedMesh(UNIT_BOX, markShared(new THREE.MeshLambertMaterial()), list.length);
    const d = SCRATCH.dummy;
    const c = SCRATCH.col;
    d.rotation.set(0, 0, 0);
    for (let i = 0; i < list.length; i++) {
      const o = list[i];
      d.position.set(o.x, o.y, o.z);
      d.scale.set(o.sx, o.sy, o.sz);
      d.updateMatrix();
      m.setMatrixAt(i, d.matrix);
      m.setColorAt(i, c.set(o.c));
    }
    m.castShadow = cast;
    m.receiveShadow = receive;
    m.frustumCulled = false;
    root.add(m);
    list.length = 0;
    return m;
  };
  flush(_boxBatches.extCast, WORLD_ROOT, true, true);
  flush(_boxBatches.extNo, WORLD_ROOT, false, true);
  flush(_boxBatches.intNo, INTERIORS_ROOT, false, false);
}

export function onSlab(x, z) {
  if (x > 1500) return 0;
  /* Escalinata y pórtico frontal de la Mansión Privada */
  const mdx = Math.abs(x - MX);
  if (mdx <= 4.2 && z >= MZ && z <= MZ + 3.6) return 0.75;
  if (mdx <= 2.8 && z >= MZ + 3.525 && z <= MZ + 4.275) return 0.56;
  if (mdx <= 3.1 && z >= MZ + 4.175 && z <= MZ + 4.925) return 0.38;
  const u = ((x - O) % P_ + P_) % P_;
  const v = ((z - O) % P_ + P_) % P_;
  return (u >= 6 && u <= 42 && v >= 6 && v <= 42) || (x > 101 && z > 101) ? 0.2 : 0;
}

export function B(w, h, d, c, x, y, z, col, cast = true) {
  if (col) GameState.world.colliders.push([x - w / 2, z - d / 2, x + w / 2, z + d / 2]);
  if (_batching) {
    const item = { x, y: y + h / 2, z, sx: w, sy: h, sz: d, c };
    if (_curRoot === INTERIORS_ROOT) _boxBatches.intNo.push(item);
    else if (cast) _boxBatches.extCast.push(item);
    else _boxBatches.extNo.push(item);
    return null;
  }
  const m = new THREE.Mesh(UNIT_BOX, M(c));
  m.scale.set(w, h, d);
  m.position.set(x, y + h / 2, z);
  m.castShadow = cast;
  m.receiveShadow = true;
  _curRoot.add(m);
  return m;
}

export function cyl(r, h, c, x, y, z, col, seg = 12) {
  const geo = seg <= 8 ? UNIT_CYL_6 : new THREE.CylinderGeometry(r, r, h, seg);
  const m = new THREE.Mesh(geo, M(c));
  if (seg <= 8) {
    m.scale.set(r * 2, h, r * 2);
    m.position.set(x, y, z);
  } else {
    m.position.set(x, y + h / 2, z);
  }
  m.castShadow = true;
  _curRoot.add(m);
  if (col) GameState.world.colliders.push([x - r, z - r, x + r, z + r]);
  return m;
}

export function label(t, x, y, z, s = 1, par, track = null) {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 96;
  const g = c.getContext('2d');
  g.fillStyle = 'rgba(0,0,0,.65)';
  g.fillRect(0, 0, 512, 96);
  g.fillStyle = '#fff';
  g.font = 'bold 50px sans-serif';
  g.textAlign = 'center';
  g.fillText(t, 256, 67);
  const tex = new THREE.CanvasTexture(c);
  tex.encoding = THREE.sRGBEncoding;
  const p = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, fog: true }));
  p.position.set(x, y, z);
  p.scale.set(14 * s, 2.6 * s, 1);
  const targetParent = par || _curRoot;
  targetParent.add(p);
  const shouldTrack = track !== null ? !!track : (targetParent === WORLD_ROOT && _labelsTrack);
  if (shouldTrack) worldRefs.labels.push({ sprite: p, x, z, maxDist: s >= 1 ? 125 : 85 });
  return p;
}

function inst(geo, list, mat, cast = true) {
  const m = new THREE.InstancedMesh(geo, mat || new THREE.MeshLambertMaterial(), list.length);
  const d = SCRATCH.dummy;
  const c = SCRATCH.col;
  for (let i = 0; i < list.length; i++) {
    const o = list[i];
    d.position.set(o.x, o.y, o.z);
    d.rotation.set(0, 0, 0);
    d.scale.set(o.sx || 1, o.sy || 1, o.sz || 1);
    d.updateMatrix();
    m.setMatrixAt(i, d.matrix);
    m.setColorAt(i, c.set(o.c));
  }
  m.castShadow = cast;
  m.receiveShadow = true;
  m.frustumCulled = false;
  _curRoot.add(m);
  return m;
}

export function spot() {
  for (let n = 0; n < 20; n++) {
    const ax = Math.random() < 0.5;
    const k = 1 + ((Math.random() * 6) | 0);
    const l = O + k * P_ + pick([-7.2, 7.2]);
    const u = rnd(-150, 150);
    const x = ax ? l : u;
    const z = ax ? u : l;
    if (!(x > 90 && z > 90)) return { x, z, ax };
  }
  return { x: 0, z: -40, ax: false };
}

export function nearP(r) {
  const P = GameState.P;
  let s;
  for (let i = 0; i < 10; i++) {
    s = spot();
    if (Math.hypot(s.x - P.x, s.z - P.z) < r) break;
  }
  return s;
}

export function setWorldVisible(v) {
  WORLD_ROOT.visible = v;
  INTERIORS_ROOT.visible = !v;
  const dl = worldRefs.dealershipLights;
  const showDeal = !!v && !GameState.O.perf;
  for (let i = 0; i < dl.length; i++) dl[i].visible = showDeal;
  GraphicsController.markDirty();
}

function setStadiumLights(on) {
  const list = worldRefs.stadiumLights;
  for (let i = 0; i < list.length; i++) {
    list[i].visible = !!on;
  }
}

function setMansionInteriorLights(on) {
  const m = worldRefs.mansion;
  if (!m || !m.interiorLights) return;
  for (let i = 0; i < m.interiorLights.length; i++) {
    m.interiorLights[i].visible = !!on;
  }
}

export function exitNow() {
  GameState.G.inside = -1;
  GameState.G.lim = LIM_EXT;
  setWorldVisible(true);
  setStadiumLights(false);
  setMansionInteriorLights(false);
  if (worldRefs.mansion && worldRefs.mansion.keyLight) worldRefs.mansion.keyLight.visible = false;
  iL.intensity = 0;
  iL.visible = false;
  skyU();
}

export function inn(d) {
  const { G, P, input, world, mansion } = GameState;
  if (G.busy) return;
  _fade(() => {
    G.out = { x: d.x, z: d.z, outA: d.outA, outZ: d.outZ };
    G.inside = d.i;
    G.lim = 1e5;
    setWorldVisible(false);
    setStadiumLights(d.i === 4);
    setMansionInteriorLights(d.i === 6);
    if (worldRefs.mansion && worldRefs.mansion.keyLight) {
      worldRefs.mansion.keyLight.visible = d.i === 6 && !mansion.hasKey;
    }
    sun.intensity = 0;
    hemi.intensity = 0;
    plight.intensity = 0;
    plight.visible = false;
    iL.visible = true;
    GraphicsController.syncSunShadowActive(false);
    const r = world.R_[d.i];
    iL.position.set(r.x, d.i === 7 ? 14 : d.i === 6 ? 7.5 : 3, 2000);
    iL.distance = d.i === 7 ? 120 : d.i === 4 ? 85 : d.i === 6 ? 95 : 40;
    iL.intensity = d.i === 7 ? 1.25 : d.i === 4 ? 0.75 : d.i === 6 ? 0.85 : 1.1;
    P.x = r.x;
    P.z = 2000 - r.d / 2 + 3.6;
    P.a = 0;
    input.camYaw = 0;
    P.y = 0;
    P.vy = 0;
    if (d.i === 7) GameState.hooks?.onEnterColosseum?.();
    _say(d.n);
  });
}

export function out() {
  const { G, P, input } = GameState;
  if (G.busy || G.inside < 0) return;
  _fade(() => {
    exitNow();
    P.x = G.out.x;
    P.z = G.out.outZ != null ? G.out.outZ : (G.out.z - 0.5);
    P.a = G.out.outA != null ? G.out.outA : Math.PI;
    input.camYaw = P.a;
    _say('Volviste a Casabó');
  });
}

export function dNear() {
  const { P, G, world } = GameState;
  if (P.veh || G.inside >= 0) return null;
  return world.DOORS.find(d => Math.hypot(P.x - d.x, P.z - d.z) < 2.6) || null;
}

export function mansionKeyNear() {
  const { P, G, mansion } = GameState;
  const m = worldRefs.mansion;
  if (G.inside !== 6 || P.veh || mansion.hasKey || !m || !m.keyPos) return null;
  return Math.hypot(P.x - m.keyPos.x, P.z - m.keyPos.z) < 3.2 ? m.keyPos : null;
}

export function syncMansionVisuals() {
  const { G, mansion } = GameState;
  const m = worldRefs.mansion;
  if (!m) return;
  const hasDoorKey = !!mansion.hasDoorKey;
  const hasKey = !!mansion.hasKey;

  if (m.door && m.door.leafPivot) {
    m.door.leafPivot.rotation.y = hasDoorKey ? -1.08 : 0;
  }
  if (m.keyMesh) m.keyMesh.visible = !hasKey;
  if (m.keyLabel) m.keyLabel.visible = !hasKey;
  if (m.keyLight) m.keyLight.visible = (G.inside === 6) && !hasKey;
}

export function xNear() {
  const { P, G, world } = GameState;
  if (G.inside < 0) return false;
  const r = world.R_[G.inside];
  return r ? Math.hypot(P.x - r.x, P.z - (2000 - r.d / 2 + 1.5)) < 1.8 : false;
}

export function gateNear() {
  const { P, G, world } = GameState;
  if (G.inside >= 0 || P.veh) return null;
  return world.GT.find(g => Math.hypot(P.x - g.x, P.z - g.z) < 3.2) || null;
}

export function bedNear() {
  const { P, G, world } = GameState;
  if (G.inside < 1 || G.inside > 3) return null;
  return world.beds.find(b => b.room === G.inside && Math.hypot(P.x - b.x, P.z - b.z) < 2.6) || null;
}

export function fAct() {
  const wd = currentWeekday();
  const T = GameState.time.T;
  return (wd === 6 || wd === 0) && T >= 8 && T < 14;
}

export function fSet(on) {
  const { runtime, world } = GameState;
  runtime.fOn = on ? 1 : 0;
  _invalidateHG();
  if (worldRefs.FER) worldRefs.FER.visible = !!on;
  for (const s of world.fs) {
    s.x = on ? s.fx : 1e5;
    s.z = on ? s.fz : 1e5;
  }
  for (const c of world.fc) {
    for (let i = 0; i < 4; i++) c.c[i] = on ? c.v[i] : 1e5;
  }
  for (const r of worldRefs.feriaRads) r.st = on ? 3 : 0;
  if (on) _say('🛍 ¡Abrió la feria en la plaza!');
}

/* Sincronización del domo celeste con clima (nubes/niebla/relámpagos, sin alocaciones) */
export function updateSkyDomeWeather(cloudFrac, fogFrac, flashAmt) {
  const u = worldRefs.skyUniforms;
  if (!u) return;
  const wc = cloudFrac || 0;
  const wf = fogFrac || 0;
  const fl = flashAmt || 0;
  u.uHorizonColor.value.copy(sk);
  const wMix = Math.min(0.88, wc * 0.72 + wf * 0.45);
  _skyGrayTop.copy(sk).multiplyScalar(0.75);
  u.uTopColor.value.lerp(_skyGrayTop, wMix);
  if (fl > 0.01) {
    const fm = Math.min(0.45, fl * 0.38);
    u.uTopColor.value.lerp(_skyFlash, fm);
    u.uHorizonColor.value.lerp(_skyFlash, fm);
  }
  u.uGroundColor.value.copy(u.uHorizonColor.value).multiplyScalar(0.42);
  u.uSunGlow.value *= Math.max(0, 1 - wc * 0.9);
}

/* Ciclo solar / emisivos / domo celeste */
export function skyU() {
  const { G, P, time } = GameState;
  const a = (time.T - 6) / 12 * Math.PI;
  const s = Math.sin(a);
  const d = Math.max(0, s);
  const k = Math.min(1, d * 3);
  const n = 1 - k;
  const sunset = d > 0.01 && d < 0.38 ? (1 - Math.abs(d - 0.17) / 0.21) : 0;
  sk.copy(cN).lerp(cD, k);
  if (d > 0.02 && d < 0.35) sk.lerp(cS, 0.55 * (1 - Math.abs(d - 0.17) / 0.18));
  S.fog.color.copy(sk);

  if (worldRefs.skyUniforms) {
    const u = worldRefs.skyUniforms;
    _skyTop.copy(_topNight).lerp(_topDay, k);
    if (sunset > 0) _skyTop.lerp(_topSunset, sunset * 0.65);
    u.uTopColor.value.copy(_skyTop);
    u.uHorizonColor.value.copy(sk);
    u.uGroundColor.value.copy(sk).multiplyScalar(0.42);
    u.uSunDir.value.set(Math.cos(a) * 90, s * 100, 35).normalize();
    u.uSunGlow.value = sunset * 0.65;
  }

  if (Cam && sun) {
    const ind = G.inside >= 0;
    hemi.intensity = ind ? 0 : 0.18 + 0.6 * k;
    sun.intensity = ind ? 0 : Math.min(1.25, d * 2.2);
    const sx = Math.round(P.x * 0.5) * 2;
    const sz = Math.round(P.z * 0.5) * 2;
    sun.position.set(sx + Math.cos(a) * 90, s * 100 + 8, sz + 35);
    sun.target.position.set(sx, 0, sz);
    plight.intensity = ind ? 0 : n * 1.4;
    plight.position.set(P.x, P.y + 4, P.z);
    plight.visible = !ind && plight.intensity > 0.02;
    GraphicsController.syncSunShadowActive(!ind && sun.intensity > 0.02);
  }
  winMat.emissive.setRGB(n, n * 0.78, n * 0.4);
  lampMat.emissive.setRGB(n, n * 0.9, n * 0.6);
  hl.emissive.setRGB(n * 0.9, n * 0.9, n * 0.5);
  peuGlow.emissive.setRGB(n * 0.9, n * 0.9, n * 0.9);
}

/* Texturas procedurales (todas marcadas con markShared, sRGBEncoding, sin tocar .userData en Texture) */
function makeProcTextures() {
  const rn = Math.random;
  const tx = (w, f, repX, repY) => {
    const c = document.createElement('canvas');
    c.width = c.height = w;
    f(c.getContext('2d'), w);
    const t = markShared(new THREE.CanvasTexture(c));
    t.encoding = THREE.sRGBEncoding;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(repX, repY == null ? repX : repY);
    t.anisotropy = 4;
    return t;
  };
  const nz = (g, w, b, n, a) => {
    g.fillStyle = b;
    g.fillRect(0, 0, w, w);
    for (let i = 0; i < n; i++) {
      g.fillStyle = rn() < 0.5 ? `rgba(0,0,0,${a})` : `rgba(255,255,255,${a})`;
      g.fillRect(rn() * w, rn() * w, 1 + rn() * 2, 1 + rn() * 2);
    }
  };
  const gr = tx(128, (g, w) => nz(g, w, '#4a8238', 3000, 0.12), 187);
  const as = tx(128, (g, w) => {
    nz(g, w, '#3a3d42', 3500, 0.1);
    g.fillStyle = 'rgba(0,0,0,.3)';
    for (let i = 0; i < 6; i++) g.fillRect(rn() * w, rn() * w, rn() * 34, 1);
  }, 50);
  const wl = tx(128, (g, w) => {
    nz(g, w, '#f2f2f2', 1500, 0.09);
    g.fillStyle = 'rgba(0,0,0,.055)';
    for (let y = 0; y < w; y += 16) g.fillRect(0, y, w, 1);
    for (let i = 0; i < 22; i++) {
      g.fillStyle = 'rgba(70,50,30,' + (0.03 + rn() * 0.05) + ')';
      g.fillRect(rn() * w, rn() * w, 1 + rn() * 3, 5 + rn() * 24);
    }
    g.fillStyle = 'rgba(0,0,0,.08)';
    g.fillRect(0, w - 6, w, 6);
  }, 1);

  /* Textura orgánica de follaje para cr (base clara neutra para multiplicar por instanceColor verde) */
  const foliage = tx(128, (g, w) => {
    g.fillStyle = '#dde5dc';
    g.fillRect(0, 0, w, w);
    for (let i = 0; i < 260; i++) {
      const x = rn() * w, y = rn() * w;
      const rx = 3 + rn() * 7, ry = 2 + rn() * 5;
      const shade = rn();
      g.fillStyle = shade < 0.33 ? 'rgba(255,255,255,0.28)' : shade < 0.68 ? 'rgba(20,45,18,0.16)' : 'rgba(60,95,45,0.14)';
      g.save();
      g.translate(x, y);
      g.rotate(rn() * Math.PI);
      g.beginPath();
      g.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
      g.fill();
      g.restore();
    }
  }, 2, 2);

  /* Textura orgánica de corteza para tr (vetas verticales neutras para multiplicar por instanceColor marrón) */
  const bark = tx(128, (g, w) => {
    g.fillStyle = '#dfd8d0';
    g.fillRect(0, 0, w, w);
    for (let x = 0; x < w; x += 3) {
      const d = rn();
      g.fillStyle = d < 0.45 ? 'rgba(40,25,12,0.18)' : d < 0.78 ? 'rgba(255,250,242,0.16)' : 'rgba(20,12,6,0.24)';
      g.fillRect(x, 0, 1 + rn() * 2.5, w);
    }
    for (let i = 0; i < 45; i++) {
      g.fillStyle = rn() < 0.5 ? 'rgba(25,15,8,0.22)' : 'rgba(255,255,255,0.14)';
      g.fillRect(rn() * w, rn() * w, 2 + rn() * 4, 14 + rn() * 34);
    }
    for (let i = 0; i < 18; i++) {
      g.fillStyle = 'rgba(25,15,8,0.18)';
      g.fillRect(rn() * w, rn() * w, 5 + rn() * 9, 1.5);
    }
  }, 1, 2);

  return { gr, as, wl, foliage, bark };
}

function addRadioProp(x, y, z, st0 = 0) {
  const { world } = GameState;
  const m = new THREE.Group();
  const b = new THREE.Mesh(UNIT_BOX, M(0x263238));
  b.scale.set(0.7, 0.42, 0.26);
  b.position.y = 0.21;
  m.add(b);
  const a = new THREE.Mesh(UNIT_CYL_6, M(0xcccccc));
  a.scale.set(0.03, 0.45, 0.03);
  a.position.set(0.28, 0.4, 0);
  a.rotation.z = -0.3;
  m.add(a);
  const spkGeo = new THREE.CircleGeometry(0.11, 10);
  for (const s of [-1, 1]) {
    const c = new THREE.Mesh(spkGeo, M(0xff8f00));
    c.position.set(s * 0.17, 0.21, 0.131);
    m.add(c);
  }
  m.position.set(x, y, z);
  WORLD_ROOT.add(m);
  const r = { x, z, st: st0 || 0 };
  world.RADS.push(r);
  world.RDL.push(r);
  return r;
}

function buildGraffitis() {
  const { hb } = GameState.world;
  const PI = Math.PI, rn = Math.random;
  const cv = document.createElement('canvas');
  cv.width = 1024;
  cv.height = 512;
  const g = cv.getContext('2d');
  const tile = (i, f) => {
    g.save();
    g.translate((i % 4) * 256, (i >> 2) * 256);
    g.beginPath();
    g.rect(0, 0, 256, 256);
    g.clip();
    g.lineJoin = 'round';
    g.lineCap = 'round';
    f();
    g.restore();
  };
  const tx = (s, x, y, sz, fill, stk, rot) => {
    g.save();
    g.translate(x, y);
    g.rotate(rot || 0);
    g.font = '900 ' + sz + 'px Impact,Arial Black,sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineWidth = sz * 0.17;
    g.strokeStyle = stk;
    g.strokeText(s, 0, 0);
    g.fillStyle = fill;
    g.fillText(s, 0, 0);
    g.restore();
  };
  const drips = (x0, x1, y, c) => {
    g.fillStyle = c;
    for (let x = x0; x < x1; x += 11 + rn() * 14) {
      const l = 8 + rn() * 34;
      g.fillRect(x, y, 3, l);
      g.beginPath();
      g.arc(x + 1.5, y + l, 3, 0, 7);
      g.fill();
    }
  };
  const plate = c => {
    g.fillStyle = c;
    g.beginPath();
    if (g.roundRect) g.roundRect(8, 40, 240, 176, 16);
    else g.rect(8, 40, 240, 176);
    g.fill();
  };
  tile(0, () => {
    plate('rgba(12,30,80,.55)');
    tx('NACIONAL', 128, 108, 50, '#fff', '#0d47a1');
    g.fillStyle = '#d32f2f'; g.fillRect(24, 146, 208, 10);
    g.fillStyle = '#fff'; g.fillRect(24, 156, 208, 7);
    g.fillStyle = '#1565c0'; g.fillRect(24, 163, 208, 10);
    drips(30, 226, 172, '#1565c0');
  });
  tile(1, () => {
    plate('rgba(0,0,0,.55)');
    tx('PEÑAROL', 128, 108, 56, '#ffd600', '#000');
    for (let x = 24; x < 232; x += 26) { g.fillStyle = '#ffd600'; g.fillRect(x, 148, 13, 24); }
    drips(30, 226, 172, '#ffd600');
  });
  tile(2, () => {
    g.fillStyle = '#ffca28';
    g.beginPath();
    g.moveTo(80, 70); g.lineTo(96, 42); g.lineTo(116, 64); g.lineTo(128, 36);
    g.lineTo(140, 64); g.lineTo(160, 42); g.lineTo(176, 70); g.closePath();
    g.fill(); g.strokeStyle = '#000'; g.lineWidth = 4; g.stroke();
    tx('RUZOK', 128, 128, 88, '#ff6f00', '#311b92', -0.1);
    drips(30, 226, 162, '#ff6f00');
  });
  tile(3, () => {
    tx('THE', 70, 76, 44, '#fff', '#000', -0.08);
    tx('CREW99', 128, 138, 66, '#76ff03', '#000', 0.05);
    g.strokeStyle = '#000'; g.lineWidth = 11; g.beginPath(); g.moveTo(24, 190); g.quadraticCurveTo(128, 166, 232, 190); g.stroke();
    g.strokeStyle = '#76ff03'; g.lineWidth = 5; g.stroke();
    drips(30, 226, 176, '#76ff03');
  });
  tile(4, () => {
    const gr = g.createLinearGradient(0, 20, 0, 236);
    gr.addColorStop(0, '#ffcc80'); gr.addColorStop(1, '#ff7043');
    g.fillStyle = gr;
    g.beginPath();
    if (g.roundRect) g.roundRect(8, 20, 240, 216, 18);
    else g.rect(8, 20, 240, 216);
    g.fill();
    g.fillStyle = '#ffee58'; g.beginPath(); g.arc(54, 70, 24, 0, 7); g.fill();
    g.strokeStyle = '#ffee58'; g.lineWidth = 4;
    for (let a = 0; a < 12; a++) {
      g.beginPath();
      g.moveTo(54 + Math.cos(a * 0.52) * 30, 70 + Math.sin(a * 0.52) * 30);
      g.lineTo(54 + Math.cos(a * 0.52) * 42, 70 + Math.sin(a * 0.52) * 42);
      g.stroke();
    }
    g.fillStyle = '#2e7d32';
    g.beginPath(); g.moveTo(8, 190); g.quadraticCurveTo(128, 60, 248, 190); g.lineTo(248, 236); g.lineTo(8, 236); g.fill();
    g.fillStyle = '#9e9e9e'; g.fillRect(112, 104, 36, 16); g.fillRect(108, 98, 8, 8); g.fillRect(144, 98, 8, 8);
    g.fillStyle = '#1565c0'; g.fillRect(128, 84, 2, 16); g.fillRect(130, 84, 12, 7);
    tx('CASABÓ', 128, 204, 48, '#fff', '#000');
  });
  tile(5, () => {
    g.fillStyle = '#e53935'; g.strokeStyle = '#000'; g.lineWidth = 7;
    g.beginPath(); g.moveTo(128, 196);
    g.bezierCurveTo(10, 120, 60, 30, 128, 86);
    g.bezierCurveTo(196, 30, 246, 120, 128, 196);
    g.fill(); g.stroke();
    g.fillStyle = 'rgba(255,255,255,.5)'; g.beginPath(); g.ellipse(86, 82, 14, 8, -0.6, 0, 7); g.fill();
    tx('CASABÓ', 128, 222, 44, '#ffd600', '#000');
  });
  tile(6, () => {
    g.fillStyle = '#ffd600'; g.strokeStyle = '#000'; g.lineWidth = 7;
    g.beginPath(); g.arc(128, 106, 70, 0, 7); g.fill(); g.stroke();
    g.fillStyle = '#000'; g.fillRect(78, 86, 44, 22); g.fillRect(134, 86, 44, 22); g.fillRect(120, 92, 16, 6);
    g.lineWidth = 6; g.beginPath(); g.arc(128, 118, 36, 0.15 * PI, 0.85 * PI); g.stroke();
    tx('VAMO ARRIBA', 128, 222, 34, '#fff', '#000');
  });
  tile(7, () => {
    g.fillStyle = '#fff'; g.strokeStyle = '#000'; g.lineWidth = 7;
    g.beginPath(); g.arc(128, 100, 60, 0, 7); g.fill(); g.stroke();
    g.fillStyle = '#000';
    for (let a = 0; a < 5; a++) { g.beginPath(); g.arc(128 + Math.cos(a * 1.257) * 36, 100 + Math.sin(a * 1.257) * 36, 11, 0, 7); g.fill(); }
    g.beginPath(); g.arc(128, 100, 13, 0, 7); g.fill();
    g.fillStyle = '#ffd600'; g.fillRect(40, 172, 86, 12);
    g.fillStyle = '#1565c0'; g.fillRect(130, 172, 86, 12);
    g.fillStyle = '#d32f2f'; g.fillRect(130, 184, 86, 8);
    g.fillStyle = '#000'; g.fillRect(40, 184, 86, 8);
    tx('EL CLÁSICO', 128, 222, 38, '#fff', '#000');
  });

  const tex = new THREE.CanvasTexture(cv);
  tex.encoding = THREE.sRGBEncoding;
  tex.anisotropy = 4;
  const mat = new THREE.MeshLambertMaterial({
    map: tex, transparent: true, alphaTest: 0.05, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2
  });
  const pos = [], uv = [], nr = [], ix = [], pool = [0, 0, 1, 1, 2, 2, 3, 3, 4, 5, 6, 7];
  let n = 0;
  const quad = (cx, cy, cz, nx, nz, w, h, t) => {
    const rx = -nz, rz = nx;
    const u0 = (t % 4) / 4, u1 = u0 + 0.25;
    const v1 = 1 - (t >> 2) / 2, v0 = v1 - 0.5;
    const o = 0.07;
    for (const [a, b, u, v] of [[-1, -1, u0, v0], [1, -1, u1, v0], [1, 1, u1, v1], [-1, 1, u0, v1]]) {
      pos.push(cx + nx * o + rx * a * w / 2, cy + b * h / 2, cz + nz * o + rz * a * w / 2);
      uv.push(u, v);
      nr.push(nx, 0, nz);
    }
    ix.push(n, n + 1, n + 2, n, n + 2, n + 3);
    n += 4;
  };
  for (const h of hb) {
    if (rn() > 0.4) continue;
    const ux = ((h.x - O) % P_ + P_) % P_;
    const uz = ((h.z - O) % P_ + P_) % P_;
    const dx = Math.min(ux, P_ - ux), dz = Math.min(uz, P_ - uz);
    const ax = dx < dz, sg = (ax ? ux : uz) < 24 ? -1 : 1;
    const ww = ax ? h.sz : h.sx;
    const w = Math.min(3.8, ww - 1), hh = Math.min(w, h.sy - 1.3);
    if (w < 1.8 || hh < 1.6) continue;
    const nx = ax ? sg : 0, nz = ax ? 0 : sg;
    quad(h.x + nx * h.sx / 2, 0.2 + hh / 2 + 0.7, h.z + nz * h.sz / 2, nx, nz, w, hh, pick(pool));
  }
  const fortWalls = [
    [110, 106, 136, 106, 0, -1], [154, 106, 184, 106, 0, -1],
    [106, 110, 106, 136, -1, 0], [106, 154, 106, 184, -1, 0],
    [110, 186, 136, 186, 0, 1],  [154, 186, 184, 186, 0, 1],
    [186, 110, 186, 136, 1, 0],  [186, 154, 186, 184, 1, 0]
  ];
  for (const [a, b, c, d, nx, nz] of fortWalls) {
    for (let i = 0; i < 2; i++) {
      const f = (i + 0.5) / 2;
      quad(a + (c - a) * f, 3.6, b + (d - b) * f, nx, nz, 5.4, 5.4, pick(pool));
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nr, 3));
  geo.setIndex(ix);
  const m = new THREE.Mesh(geo, mat);
  m.frustumCulled = false;
  m.renderOrder = 2;
  WORLD_ROOT.add(m);
  worldRefs.graffitiMesh = m;
}

function buildFeria() {
  const { world } = GameState;
  const rn = Math.random, PI = Math.PI;
  const FER = new THREE.Group();
  FER.visible = false;
  WORLD_ROOT.add(FER);
  worldRefs.FER = FER;

  const cx = -24, cz = -72;
  const feriaBoxes = [];
  const bx_ = (w, h, d, c, x, y, z, rx = 0) => {
    feriaBoxes.push({ w, h, d, c, x, y, z, rx });
  };
  const TYPES = [
    { n: 'ROPA', it: ['gorra', 'campera', 'remN', 'remP', 'zapas'], c: [0xe53935, 0x1e88e5], g: [0xe53935, 0xfdd835, 0x1e88e5, 0xffffff, 0x43a047], hi: ['¡Llevá ropa barata, vecino!', 'Camisetas del clásico, a precio de feria.'] },
    { n: 'COMIDA', it: ['chori', 'torta', 'biz', 'chivi', 'churro', 'jugo'], c: [0xff8f00, 0xfdd835], g: [0xbf8040, 0xffb74d, 0xd7ccc8, 0x8d6e63], hi: ['¡Calentito el choripán!', 'Torta frita recién hecha, pasá.'] },
    { n: 'VARIOS', it: ['radioU', 'lintU', 'botF', 'mateF'], c: [0x26a69a, 0x7e57c2], g: [0x607d8b, 0x9e9e9e, 0x8bc34a, 0xff7043], hi: ['Cosas usadas, todo funciona.', 'A buen precio, llevá nomás.'] }
  ];
  const slots = [];
  [[-9, 1], [9, -1]].forEach(([dz, f]) => [-14, -7, 0, 7, 14].forEach(dx => slots.push({ x: cx + dx, z: cz + dz, f })));
  slots.push({ x: cx - 11, z: cz + 2, f: 1, man: 1 }, { x: cx + 11, z: cz - 2, f: -1, man: 1 });
  for (let q = slots.length; q--;) {
    if (Math.hypot(slots[q].x + 35, slots[q].z + 62) < 13) slots.splice(q, 1);
  }
  const order = [0, 1, 2, 1, 0, 2, 1, 0, 1, 2, 2, 0];
  slots.forEach((s, i) => {
    const T_ = TYPES[order[i % 12]];
    const { x, z, f } = s;
    if (s.man) {
      bx_(3.4, 0.05, 2.2, T_.c[1], x, 0.22, z + f * 0.4);
    } else {
      bx_(3.4, 0.9, 1.1, 0x8d6e63, x, 0.65, z);
      for (const [px, pz] of [[-1.8, -0.9], [1.8, -0.9], [-1.8, 0.9], [1.8, 0.9]]) {
        bx_(0.12, 2.6, 0.12, 0xcfd8dc, x + px, 1.5, z + pz);
      }
      bx_(4.2, 0.14, 2.8, T_.c[0], x, 2.85, z, f * 0.12);
      bx_(4.2, 0.15, 0.5, T_.c[1], x, 2.9, z + f * 1.15, f * 0.12);
      label(T_.n, x, 4.3, z, 0.45, FER);
      const col = [x - 1.75, z - 0.6, x + 1.75, z + 0.6];
      world.colliders.push(col);
      world.fc.push({ c: col, v: col.slice() });
    }
    for (let q = 0; q < 6; q++) {
      const c = T_.g[q % T_.g.length];
      bx_(0.35 + rn() * 0.3, 0.18 + rn() * 0.2, 0.3, c, x - 1.3 + q * 0.52, s.man ? 0.35 : 1.2, z + (rn() - 0.5) * 0.5);
    }
    const v = _personFn(pick([0xe53935, 0x43a047, 0xfdd835, 0x1e88e5, 0xff7043]), 0x333333, pick([0xf1c27d, 0xc68642, 0x8d5524]), FER);
    v.position.set(x, 0.2, z - f * (s.man ? 1.4 : 1.5));
    v.rotation.y = f > 0 ? 0 : PI;
    const sh = {
      x, z: z + f * (s.man ? 2.2 : 2.5), t: 'feria', r: 2.7, npc: v, always: 1,
      items: T_.it, cam: [x + 3.2, 1.7, z + f * 6], look: [x, 1.5 * PERSON_SCALE, z - f * 1.4],
      hi: T_.hi, fx: 0, fz: 0, by: v.rotation.y
    };
    sh.fx = sh.x;
    sh.fz = sh.z;
    world.shops.push(sh);
    world.fs.push(sh);
  });
  label('🛍 FERIA DE CASABÓ · Sáb y Dom 8 a 14 hs', cx, 10.5, cz, 1.7, FER);
  if (feriaBoxes.length) {
    const fm = new THREE.InstancedMesh(UNIT_BOX, markShared(new THREE.MeshLambertMaterial()), feriaBoxes.length);
    const fd = SCRATCH.dummy, fc = SCRATCH.col;
    for (let i = 0; i < feriaBoxes.length; i++) {
      const b = feriaBoxes[i];
      fd.position.set(b.x, b.y, b.z);
      fd.rotation.set(b.rx || 0, 0, 0);
      fd.scale.set(b.w, b.h, b.d);
      fd.updateMatrix();
      fm.setMatrixAt(i, fd.matrix);
      fm.setColorAt(i, fc.set(b.c));
    }
    fm.castShadow = false;
    fm.receiveShadow = true;
    fm.frustumCulled = false;
    FER.add(fm);
  }
  worldRefs.feriaRads = [addRadioProp(cx - 7, 1.1, cz - 9, 0), addRadioProp(cx + 7, 1.1, cz - 9, 0)];
  fSet(0);
}

function makeMoonTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const halo = g.createRadialGradient(64, 64, 18, 64, 64, 64);
  halo.addColorStop(0, 'rgba(230,240,255,0.95)');
  halo.addColorStop(0.42, 'rgba(200,220,255,0.38)');
  halo.addColorStop(1, 'rgba(180,205,255,0)');
  g.fillStyle = halo;
  g.fillRect(0, 0, 128, 128);
  g.save();
  g.beginPath();
  g.arc(64, 64, 24, 0, Math.PI * 2);
  g.fillStyle = '#f4f7ff';
  g.fill();
  g.clip();
  g.fillStyle = 'rgba(155,170,195,0.32)';
  g.beginPath(); g.arc(56, 58, 7, 0, Math.PI * 2); g.fill();
  g.beginPath(); g.arc(73, 68, 9, 0, Math.PI * 2); g.fill();
  g.beginPath(); g.arc(62, 76, 5, 0, Math.PI * 2); g.fill();
  g.restore();
  const t = markShared(new THREE.CanvasTexture(c));
  t.encoding = THREE.sRGBEncoding;
  return t;
}

function buildSkyAndHills() {
  const rn = Math.random, PI = Math.PI;

  /* Domo celeste con gradiente cenit/horizonte (sin alocaciones por frame) */
  const skyUniforms = {
    uTopColor:     { value: new THREE.Color(0x1a56b8) },
    uHorizonColor: { value: new THREE.Color(0x8ec5ff) },
    uGroundColor:  { value: new THREE.Color(0x3a4f66) },
    uSunDir:       { value: new THREE.Vector3(0, 1, 0) },
    uSunGlow:      { value: 0.0 }
  };
  const skyGeo = markShared(new THREE.SphereGeometry(100, 24, 14));
  const skyMat = markShared(new THREE.ShaderMaterial({
    uniforms: skyUniforms,
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: false,
    fog: false,
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uTopColor;
      uniform vec3 uHorizonColor;
      uniform vec3 uGroundColor;
      uniform vec3 uSunDir;
      uniform float uSunGlow;
      varying vec3 vDir;
      void main() {
        vec3 dir = normalize(vDir);
        float h = dir.y;
        vec3 col;
        if (h >= 0.0) {
          float t = pow(clamp(h, 0.0, 1.0), 0.55);
          col = mix(uHorizonColor, uTopColor, t);
        } else {
          float t = clamp(-h * 4.0, 0.0, 1.0);
          col = mix(uHorizonColor, uGroundColor, t);
        }
        if (uSunGlow > 0.001) {
          float sd = max(0.0, dot(dir, normalize(uSunDir)));
          float glow = pow(sd, 5.0) * (1.0 - clamp(abs(h) * 2.5, 0.0, 1.0)) * uSunGlow;
          col += vec3(1.0, 0.48, 0.22) * glow;
        }
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <encodings_fragment>
      }
    `
  }));
  const skyDome = new THREE.Mesh(skyGeo, skyMat);
  skyDome.frustumCulled = false;
  skyDome.renderOrder = -100;
  WORLD_ROOT.add(skyDome);
  worldRefs.skyDome = skyDome;
  worldRefs.skyUniforms = skyUniforms;

  const spr = (t, o) => new THREE.Sprite(new THREE.SpriteMaterial(Object.assign({ map: t, transparent: true, depthWrite: false, fog: false }, o)));
  const ct = markShared(rg('rgba(255,255,255,.9)', 'rgba(255,255,255,0)'));
  const cloudMat = markShared(new THREE.SpriteMaterial({ map: ct, transparent: true, opacity: 0.6, depthWrite: false, fog: false }));
  worldRefs.cloudMat = cloudMat;
  for (let i = 0; i < 16; i++) {
    const m = new THREE.Sprite(cloudMat);
    m.scale.set(70 + rn() * 60, 30 + rn() * 15, 1);
    m.position.set(rn() * 600 - 300, 85 + rn() * 25, rn() * 600 - 300);
    WORLD_ROOT.add(m);
    worldRefs.cls.push(m);
  }
  const sn = spr(markShared(rg('rgba(255,244,200,1)', 'rgba(255,200,100,0)')));
  sn.scale.set(70, 70, 1);
  WORLD_ROOT.add(sn);
  worldRefs.sn = sn;

  const moon = spr(makeMoonTexture(), { opacity: 0 });
  moon.scale.set(44, 44, 1);
  WORLD_ROOT.add(moon);
  worldRefs.moon = moon;

  const sa = [];
  for (let i = 0; i < 500; i++) {
    const a = rn() * PI * 2, e = rn() * 1.3 + 0.1;
    sa.push(Math.cos(a) * Math.cos(e) * 290, Math.sin(e) * 290, Math.sin(a) * Math.cos(e) * 290);
  }
  const sg = new THREE.BufferGeometry();
  sg.setAttribute('position', new THREE.Float32BufferAttribute(sa, 3));
  const st = new THREE.Points(sg, new THREE.PointsMaterial({ size: 2, sizeAttenuation: false, fog: false, transparent: true, depthWrite: false }));
  st.frustumCulled = false;
  WORLD_ROOT.add(st);
  worldRefs.st = st;

  /* Cerros */
  const hills = new THREE.Group();
  const hmCache = {};
  const hm = c => hmCache[c] || (hmCache[c] = new THREE.MeshLambertMaterial({ color: c, flatShading: true }));
  const hillBoxes = [];
  const hill = (x, z, r, h, c) => {
    for (let k = 0; k < 3; k++) {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(r * (0.5 - 0.15 * k), r * (1 - 0.28 * k), h / 3, 9), hm(k ? c : 0x6d5a3a));
      m.position.set(x, h / 6 + k * h / 3 * 0.92, z);
      hills.add(m);
    }
    for (let k = 0; k < 5; k++) {
      const a = Math.random() * 6.28, d = r * (0.45 + Math.random() * 0.3);
      const hh = h * (1 - d / r) * 0.8;
      hillBoxes.push({ x: x + Math.cos(a) * d, y: hh + 1.2, z: z + Math.sin(a) * d, c: [0xe57373, 0x64b5f6, 0xffd54f, 0xa1887f][k % 4] });
    }
  };
  [
    [238, 238, 52, 34, 0x4f8a3c], [-240, -215, 46, 28, 0x558b2f], [245, -150, 42, 24, 0x5f9a45],
    [-245, 130, 48, 30, 0x4f8a3c], [0, 262, 50, 26, 0x5c8f48], [-130, 258, 42, 22, 0x558b2f],
    [150, 266, 44, 26, 0x4f8a3c], [266, 40, 40, 22, 0x5f9a45], [-268, -40, 40, 24, 0x558b2f],
    [60, -262, 46, 28, 0x4f8a3c], [-170, -262, 44, 24, 0x5c8f48]
  ].forEach(a => hill(...a));
  {
    const hbm = new THREE.InstancedMesh(UNIT_BOX, new THREE.MeshLambertMaterial({ flatShading: true }), hillBoxes.length);
    const hd = SCRATCH.dummy, hc = SCRATCH.col;
    hd.rotation.set(0, 0, 0);
    for (let i = 0; i < hillBoxes.length; i++) {
      const o = hillBoxes[i];
      hd.position.set(o.x, o.y, o.z);
      hd.scale.set(3.4, 2.4, 3.4);
      hd.updateMatrix();
      hbm.setMatrixAt(i, hd.matrix);
      hbm.setColorAt(i, hc.set(o.c));
    }
    hbm.frustumCulled = false;
    hills.add(hbm);
  }
  WORLD_ROOT.add(hills);
  worldRefs.hills = hills;
  GraphicsController.setHills(hills);
}

export function initWorld(deps) {
  _personFn = deps.person;
  _say = deps.say || (() => {});
  _sms = deps.sms || (() => {});
  _fade = deps.fade || (fn => fn());
  _invalidateHG = deps.invalidateHG || (() => {});
  _labelsTrack = true;
  _batching = true;

  const { world } = GameState;
  const { colliders, LM, shops, sp, DOORS, R_, GT, sl, hb, hr, tr, cr, pl, lp, wn, dw, ex, dealSp, beds } = world;
  const { gr, as, wl, foliage, bark } = makeProcTextures();

  /* Terreno y calles */
  const grassPlane = new THREE.Mesh(new THREE.PlaneGeometry(1500, 1500), new THREE.MeshLambertMaterial({ map: gr }));
  grassPlane.rotation.x = -Math.PI / 2;
  grassPlane.position.y = -0.05;
  grassPlane.receiveShadow = true;
  WORLD_ROOT.add(grassPlane);

  const roadPlane = new THREE.Mesh(new THREE.PlaneGeometry(392, 392), new THREE.MeshLambertMaterial({ map: as }));
  roadPlane.rotation.x = -Math.PI / 2;
  roadPlane.position.y = 0;
  roadPlane.receiveShadow = true;
  WORLD_ROOT.add(roadPlane);
  worldRefs.road = roadPlane;

  {
    const c = document.createElement('canvas');
    c.width = 64; c.height = 8;
    const g = c.getContext('2d');
    g.fillStyle = '#e8c84a';
    g.fillRect(0, 2, 32, 4);
    const t = new THREE.CanvasTexture(c);
    t.encoding = THREE.sRGBEncoding;
    t.wrapS = THREE.RepeatWrapping;
    t.repeat.set(64, 1);
    const mt = new THREE.MeshBasicMaterial({ map: t, transparent: true });
    const geH = new THREE.PlaneGeometry(384, 0.5).rotateX(-Math.PI / 2);
    const stripes = new THREE.InstancedMesh(geH, mt, (N + 1) * 2);
    const sd = SCRATCH.dummy;
    sd.scale.set(1, 1, 1);
    for (let k = 0; k <= N; k++) {
      sd.rotation.set(0, 0, 0);
      sd.position.set(0, 0.03, O + k * P_);
      sd.updateMatrix();
      stripes.setMatrixAt(k * 2, sd.matrix);
      sd.rotation.set(0, Math.PI / 2, 0);
      sd.position.set(O + k * P_, 0.03, 0);
      sd.updateMatrix();
      stripes.setMatrixAt(k * 2 + 1, sd.matrix);
    }
    stripes.frustumCulled = false;
    WORLD_ROOT.add(stripes);
  }

  /* Casas y edificios */
  const hc = [0xe8d9b5, 0xd9a88f, 0x9fc3d1, 0xb7d4a0, 0xe4c1d6, 0xf0e68c, 0xc9b6e4, 0xf4a261, 0xe9edc9];
  const rc = [0xa5482f, 0x6b6b70, 0x8a3b2b];
  let DEC = 0;
  const win = (x, y, z, ax) => (DEC && Math.random() < 0.55 ? dw : wn).push({
    x, y, z, sx: ax ? 0.15 : 1.6, sy: 1.4, sz: ax ? 1.6 : 0.15, c: DEC ? 0x15130f : 0x33445a
  });
  const tree = (x, z) => {
    tr.push({ x, y: 0.2, z, sx: 0.5, sy: 2.4, sz: 0.5, c: 0x6b4a2b });
    cr.push({ x, y: 3.6, z, sx: 1.7, sy: 1.6, sz: 1.7, c: pick([0x2f7d32, 0x3b8f3a, 0x4a9c3c, 0x2a6f2e]) });
    colliders.push([x - 0.4, z - 0.4, x + 0.4, z + 0.4]);
  };
  const house = (x, z, w, d, ax, sg) => {
    const h = rnd(4, 6.5);
    DEC = Math.random() < 0.3;
    hb.push({ x, y: 0.2, z, sx: w, sy: h, sz: d, c: DEC ? pick([0x8a8576, 0x7d7466, 0x6f7a6a, 0x877c70]) : pick(hc) });
    hr.push({ x, y: 0.2 + h, z, sx: w + 0.8, sy: 1.8, sz: d + 0.8, c: DEC ? 0x4a3a33 : pick(rc) });
    if (DEC) {
      ex.push({ x: ax ? x + sg * (w / 2 + 0.1) : x, y: 1.2, z: ax ? z : z + sg * (d / 2 + 0.1), sx: ax ? 0.06 : 2.4, sy: 1.1, sz: ax ? 2.4 : 0.06, c: pick([0xe53935, 0x7e57c2, 0xfdd835, 0x29b6f6]) });
      for (let q = 0; q < 3; q++) {
        ex.push({ x: ax ? x + sg * (w / 2 + 1.2) : x + rnd(-4, 4), y: 0.2, z: ax ? z + rnd(-5, 5) : z + sg * (d / 2 + 1.2), sx: 0.7, sy: 0.5, sz: 0.7, c: pick([0x222222, 0x3e2723, 0x455a64]) });
      }
      dealSp.push({ x: ax ? x + sg * (w / 2 + 1.4) : x + pick([-3.5, 3.5]), z: ax ? z + rnd(-4, 4) : z + sg * (d / 2 + 1.4), ax, sg });
    }
    colliders.push([x - w / 2, z - d / 2, x + w / 2, z + d / 2]);
    for (const o of [-2.8, 0, 2.8]) {
      for (const y of h > 5 ? [1.7, 3.8] : [1.7]) {
        ax ? win(x + sg * (w / 2 + 0.05), y, z + o, 1) : win(x + o, y, z + sg * (d / 2 + 0.05), 0);
      }
    }
    DEC = 0;
  };
  const pizza = (x, z) => {
    B(10, 5, 9, 0xc0392b, x, 0.2, z, true);
    B(10.6, 0.4, 9.6, 0x7a1f16, x, 5.2, z, false);
    B(10, 0.25, 2.6, 0xf1c40f, x, 3.3, z - 5.7, false);
    for (const o of [-2.8, 2.8]) win(x + o, 1.7, z - 4.55, 0);
    cyl(1.4, 0.3, 0xffb74d, x, 5.6, z, false);
    label('PIZZERÍA LELE', x, 8.6, z - 5, 1);
    LM.push({ n: 'Pizzería Lele', x, z });
    shops.push({ x, z: z - 7, t: 'lele' });
  };
  const kiosk = (x, z) => {
    const wallCol = pick([0xff7043, 0x26a69a, 0x42a5f5, 0xffca28]);
    /* Base, estructura principal más grande y cornisa de techo */
    B(6.8, 0.18, 7.2, 0xb0bec5, x + 0.3, 0.2, z, false);
    B(6, 3.6, 6.4, wallCol, x, 0.2, z, true);
    B(6.4, 0.38, 6.8, 0x263238, x, 3.75, z, false);
    /* Ventana iluminada frontal + marco */
    B(0.18, 1.5, 4.6, 0x263238, x + 3.02, 1.35, z, false);
    B(0.12, 1.25, 4.2, 0xffe082, x + 3.06, 1.45, z, false);
    /* Toldo rayado rojo y blanco */
    for (let s = -2; s <= 2; s++) {
      B(2.1, 0.22, 1.15, (s & 1) ? 0xffffff : 0xe53935, x + 4.0, 2.85, z + s * 1.15, false);
    }
    label('KIOSCO', x + 2.4, 6.0, z, 0.62);
    /* Mostrador amplio y heladera de bebidas */
    B(1.0, 1.15, 5.0, 0x5d4037, x + 3.85, 0.2, z, true);
    B(1.08, 0.14, 5.1, 0xd7ccc8, x + 3.85, 1.32, z, false);
    B(0.95, 2.0, 1.0, 0x1e88e5, x + 3.45, 0.2, z - 2.95, true);
    B(0.1, 1.45, 0.78, 0xb3e5fc, x + 3.94, 0.55, z - 2.95, false);
    const k = _personFn(0xffffff, 0x37474f, 0xf1c27d, WORLD_ROOT);
    const a = new THREE.Group();
    const ar = new THREE.Mesh(UNIT_BOX, M(0xffffff));
    ar.scale.set(0.15, 0.6, 0.15);
    a.position.set(0.38, 1.5, 0);
    ar.position.y = -0.3;
    a.add(ar);
    k.add(a);
    k.arm = a;
    k.position.set(x + 3.1, 0.2, z);
    k.rotation.y = Math.PI / 2;
    k.visible = false;
    k.scale.setScalar(0.01);
    shops.push({
      x: x + 5.1, z, t: 'kiosk', npc: k, items: ['alf', 'mate', 'gas', 'bot', 'bate', 'chal'],
      cam: [x + 9.2, 1.9, z + 3.4], look: [x + 3.0, 1.5 * PERSON_SCALE, z],
      hi: ['¡Buenas, vecino! Bienvenido al kiosco. ¿Qué te sirvo hoy?', '¡Epa, pasá! Tengo de todo, mirá lo que hay.']
    });
  };
  const plaza = (cx, cz, n) => {
    B(32, 0.12, 32, 0x4f9a45, cx, 0.2, cz, false);
    B(32, 0.14, 3, 0xcfc7b0, cx, 0.2, cz, false);
    B(3, 0.14, 32, 0xcfc7b0, cx, 0.2, cz, false);
    cyl(3, 0.8, 0xbbbbbb, cx, 0.2, cz, true);
    cyl(2.5, 0.9, 0x4aa3df, cx, 0.2, cz, false);
    cyl(0.5, 3, 0xaaaaaa, cx, 0.2, cz, false);
    for (const [a, b] of [[8, 5], [-8, 5], [8, -5], [-8, -5]]) B(3, 0.5, 0.8, 0x8d6e63, cx + a, 0.4, cz + b, true);
    for (let i = 0; i < 9; i++) tree(cx + rnd(-14, 14), cz + rnd(-14, 14));
    label(n, cx, 9, cz, 1);
    LM.push({ n, x: cx, z: cz });
    sp.push([cx, cz, 0x4f9a45]);
  };
  const electro = (x, z) => {
    B(12, 5.5, 8, 0x2b3a55, x, 0.2, z, true);
    B(12.6, 0.5, 8.6, 0x10151f, x, 5.7, z, false);
    B(10, 1.3, 0.3, 0x00e5ff, x, 3.9, z + 4.1, false);
    B(8.4, 2.4, 0.15, 0x6fa8ff, x, 0.9, z + 4.08, false);
    label('TECNO CASABÓ ⚡', x, 8.4, z + 4.4, 1);
    LM.push({ n: 'Electrónica Tecno Casabó', x, z: z + 6 });
    B(7, 1.1, 0.8, 0x37474f, x, 0.2, z + 5.8, true);
    const k = _personFn(0xffffff, 0x263238, 0xc68642, WORLD_ROOT);
    k.position.set(x, 0.2, z + 4.9);
    k.visible = false;
    k.scale.setScalar(0.01);
    shops.push({
      x, z: z + 7.8, t: 'kiosk', npc: k, items: ['radio', 'lint', 'consola', 'pbank'],
      cam: [x + 5, 1.7, z + 11], look: [x, 1.5 * PERSON_SCALE, z + 4.9],
      hi: ['¡Bienvenido a Tecno Casabó! Radios, linternas y más.', 'Tecnología al mejor precio del barrio, pasá.']
    });
    world.radQueue.push({ x: x - 4.6, y: 1.3, z: z + 5.8 }, { x: x + 4.6, y: 1.3, z: z + 5.8 });
  };
  const liceo = (cx, cz) => {
    const c = 0xe6dcc3;
    B(32, 8, 8, c, cx, 0.2, cz - 12, true);
    B(8, 8, 22, c, cx - 12, 0.2, cz + 2, true);
    B(8, 8, 22, c, cx + 12, 0.2, cz + 2, true);
    B(33, 0.6, 9, 0x777777, cx, 8.2, cz - 12, false);
    B(9, 0.6, 23, 0x777777, cx - 12, 8.2, cz + 2, false);
    B(9, 0.6, 23, 0x777777, cx + 12, 8.2, cz + 2, false);
    for (let x = -14; x <= 14; x += 4) for (const y of [1.8, 5]) win(cx + x, y, cz - 16.05, 0);
    for (let z = -6; z <= 12; z += 4) for (const y of [1.8, 5]) { win(cx - 16.05, y, cz + z, 1); win(cx + 16.05, y, cz + z, 1); }
    B(10, 0.1, 12, 0x3b7a57, cx, 0.2, cz + 4, false);
    cyl(0.15, 9, 0xdddddd, cx - 5, 0.2, cz - 5, false);
    B(2.4, 1.4, 0.1, 0x6ab7ff, cx - 3.9, 8, cz - 5, false);
    B(8, 3, 0.6, 0x2a5db0, cx, 2.2, cz - 16.3, false);
    label('LICEO', cx, 12, cz - 16, 1.3);
    LM.push({ n: 'Liceo', x: cx, z: cz });
    sp.push([cx, cz, 0xe6dcc3]);
  };
  const balcon = (cx, cz) => {
    B(34, 0.1, 34, 0xc8b896, cx, 0.2, cz, false);
    B(34, 1.1, 0.4, 0x2f2f33, cx, 0.3, cz + 16.5, true);
    for (let x = -16; x <= 16; x += 4) B(0.3, 1.4, 0.3, 0x222222, cx + x, 0.2, cz + 16.5, false);
    for (const o of [-9, 0, 9]) B(3, 0.5, 0.8, 0x8d6e63, cx + o, 0.4, cz + 11, true);
    cyl(0.3, 1.6, 0x555555, cx + 13, 0.2, cz + 13, true);
    for (let i = 0; i < 5; i++) tree(cx + rnd(-15, 15), cz + rnd(-15, 0));
    label('BALCÓN DEL CERRO', cx, 7, cz + 13, 1.2);
    LM.push({ n: 'Balcón del Cerro', x: cx, z: cz + 10 });
    sp.push([cx, cz, 0xc8b896]);
  };
  const fortress = () => {
    B(90, 0.2, 90, 0x5c8f48, 146, 0, 146, false, false);
    const Ww = (a, b, c, d) => B(c - a, 7, d - b, 0x8a8374, (a + c) / 2, 0.2, (b + d) / 2, true);
    Ww(106, 106, 138, 109); Ww(152, 106, 186, 109);
    Ww(106, 106, 109, 138); Ww(106, 152, 109, 186);
    Ww(106, 183, 186, 186); Ww(183, 106, 186, 186);
    const towerRoofGeo = new THREE.ConeGeometry(5.2, 4, 12);
    for (const [x, z] of [[108, 108], [184, 108], [108, 184], [184, 184]]) {
      cyl(4.5, 10, 0x978f7c, x, 0.2, z, true);
      const k = new THREE.Mesh(towerRoofGeo, M(0x7a3b2b));
      k.position.set(x, 12.2, z);
      k.castShadow = true;
      WORLD_ROOT.add(k);
    }
    B(18, 9, 18, 0x978f7c, 146, 0.2, 146, true);
    B(19, 1, 19, 0x6f6858, 146, 9.2, 146, false);
    B(3.2, 4.4, 0.3, 0x4e342e, 146, 0.2, 136.9, false);
    label('COLISEO', 146, 5.4, 136.4, 0.5);
    DOORS.push({ x: 146, z: 135.2, i: 7, n: 'COLISEO DE LA FORTALEZA', p: 0, outZ: 134.8, outA: Math.PI });
    cyl(0.15, 10, 0xdddddd, 146, 10.2, 146, false);
    B(2.6, 1.5, 0.1, 0x6ab7ff, 147.4, 18, 146, false);
    for (let i = 0; i < 14; i++) {
      const tx = rnd(112, 180), tz = rnd(165, 180);
      tree(tx, tz);
    }
    label('FORTALEZA DEL CERRO', 112, 13, 145, 1.3);
    LM.push({ n: 'Fortaleza del Cerro', x: 146, z: 146 });
    sp.push([146, 146, 0x5c8f48, 1]);
  };
  const hub = (cx, cz) => {
    for (const [n, c, o, i, p] of [
      ['ARMERÍA', 0x37474f, -13.5, 0, 0],
      ['CASA CHICA', 0xf4a261, -4.5, 1, 3000],
      ['DEPTO', 0x4a90d9, 4.5, 2, 8000],
      ['MANSIÓN', 0xf1c40f, 13.5, 3, 20000]
    ]) {
      const x = cx + o, z = cz - 8;
      B(8, 5, 8, c, x, 0.2, z, true);
      B(8.6, 0.5, 8.6, 0x333333, x, 5.2, z, false);
      B(1.8, 2.6, 0.2, 0x4e342e, x, 0.2, z - 4.1, false);
      label(n, x, 7.4, z - 4.4, 0.5);
      DOORS.push({ x, z: z - 6, i, n, p });
    }
    LM.push({ n: 'Armería y Casas', x: cx, z: cz - 8 });
    sp.push([cx, cz, 0x8bc34a]);
  };

  /* Mansión Privada con rejas perimetrales, patio y tablero de luz exterior */
  const mansionStateRefs = {
    breaker: null,
    door: null,
    extWinMat: null,
    extLampMat: null,
    keyMesh: null,
    keyLabel: null,
    keyLight: null,
    keyPos: null,
    interiorLights: [],
    pedGates: [],
    evGates: [],
    evGateLedMat: null
  };
  worldRefs.mansion = mansionStateRefs;

  const mansionEstate = (cx, cz) => {
    const extWinMat = markShared(new THREE.MeshLambertMaterial({ color: 0xffe8b0, emissive: 0x664c1f }));
    const extLampMat = markShared(new THREE.MeshLambertMaterial({ color: 0xfff4cc, emissive: 0xd9a74a }));
    const evChargerGlow = markShared(new THREE.MeshLambertMaterial({ color: 0x00e5ff, emissive: 0x00b8d4 }));
    mansionStateRefs.extWinMat = extWinMat;
    mansionStateRefs.extLampMat = extLampMat;

    const Bm = (w, h, d, mat, x, y, z, col = false, cast = true) => {
      const m = new THREE.Mesh(UNIT_BOX, mat);
      m.scale.set(w, h, d);
      m.position.set(x, y + h / 2, z);
      m.castShadow = cast;
      m.receiveShadow = true;
      WORLD_ROOT.add(m);
      if (col) colliders.push([x - w / 2, z - d / 2, x + w / 2, z + d / 2]);
      return m;
    };

    /* Césped de lujo, sendero de mármol, acceso lateral y entrada vehicular */
    B(35.0, 0.08, 35.0, 0x3b7a38, cx, 0.2, cz, false, false);
    /* Camino central peatonal (desde portón peatonal hasta escalinata) */
    B(4.6, 0.1, 13.6, 0xd8d1c2, cx, 0.21, cz + 10.6, false, false);
    B(5.2, 0.09, 13.6, 0xb8ae9c, cx, 0.205, cz + 10.6, false, false);
    /* Entrada vehicular / cochera exterior para el superauto eléctrico */
    B(7.6, 0.1, 14.6, 0x62676f, cx + 8.7, 0.21, cz + 10.1, false, false);
    B(8.2, 0.09, 14.6, 0xcac2b4, cx + 8.7, 0.205, cz + 10.1, false, false);
    /* Sendero de lajas hacia el patio oeste (lleva a la llave de luz) */
    B(10.8, 0.1, 2.2, 0xcfc8b8, cx - 7.6, 0.21, cz + 4.4, false, false);
    B(2.4, 0.1, 10.2, 0xcfc8b8, cx - 12.2, 0.21, cz - 0.6, false, false);

    /* Cargador EV moderno junto al estacionamiento del superauto */
    B(0.55, 1.55, 0.42, 0x263238, cx + 13.0, 0.28, cz + 9.2, true);
    Bm(0.14, 0.85, 0.45, evChargerGlow, cx + 12.75, 0.72, cz + 9.2, false, false);
    B(0.75, 0.15, 0.6, 0x37474f, cx + 13.0, 0.2, cz + 9.2, false);

    /* Fuente decorativa en el patio oeste */
    cyl(2.4, 0.55, 0xd9d2c5, cx - 9.4, 0.25, cz + 10.6, true, 14);
    cyl(2.05, 0.58, 0x29b6f6, cx - 9.4, 0.28, cz + 10.6, false, 14);
    cyl(0.38, 1.85, 0xeae4d8, cx - 9.4, 0.28, cz + 10.6, false, 10);
    cyl(0.95, 0.2, 0xeae4d8, cx - 9.4, 1.4, cz + 10.6, false, 12);
    cyl(0.75, 0.22, 0x4fc3f7, cx - 9.4, 1.43, cz + 10.6, false, 12);

    /* Setos bajos y árboles ornamentales (despejando el patio oeste y la cochera) */
    for (const [hx, hz, hw, hd] of [
      [cx - 3.3, cz + 10.6, 0.7, 9.0],
      [cx + 3.3, cz + 10.6, 0.7, 9.0],
      [cx - 15.2, cz + 14.5, 2.2, 1.2],
      [cx - 15.2, cz - 14.5, 2.2, 1.2],
      [cx + 15.2, cz - 14.5, 2.2, 1.2]
    ]) {
      B(hw, 0.85, hd, 0x2a6128, hx, 0.25, hz, true);
    }
    for (const [tx, tz] of [
      [cx - 14.8, cz + 11.2], [cx - 14.8, cz - 10.2],
      [cx + 14.8, cz - 10.2], [cx + 14.8, cz + 14.6]
    ]) {
      tree(tx, tz);
    }

    /* Faroles bajos de jardín (se apagan al bajar la llave de luz) */
    for (const [lx, lz] of [
      [cx - 3.1, cz + 5.8], [cx + 3.1, cz + 5.8],
      [cx - 3.1, cz + 15.0], [cx + 3.1, cz + 15.0],
      [cx - 14.0, cz + 4.4], [cx - 14.0, cz - 4.5]
    ]) {
      B(0.18, 2.1, 0.18, 0x1d2228, lx, 0.25, lz, false);
      Bm(0.36, 0.4, 0.36, extLampMat, lx, 2.35, lz, false, false);
    }

    /* ===== REJAS PERIMETRALES ALREDEDOR DE TODA LA CUADRA ===== */
    const fenceBars = [];
    const addFenceSeg = (x0, z0, x1, z1) => {
      const len = Math.hypot(x1 - x0, z1 - z0);
      const horiz = Math.abs(x1 - x0) >= Math.abs(z1 - z0);
      const mx_ = (x0 + x1) / 2, mz_ = (z0 + z1) / 2;
      const bw = horiz ? len : 0.44;
      const bd = horiz ? 0.44 : len;
      /* Murete base de piedra + colisionador sólido */
      B(bw, 0.68, bd, 0xd4ccbe, mx_, 0.2, mz_, true);
      B(horiz ? len : 0.52, 0.1, horiz ? 0.52 : len, 0xebe4d6, mx_, 0.88, mz_, false);
      /* Rieles horizontales de hierro forjado */
      B(horiz ? len : 0.1, 0.08, horiz ? 0.1 : len, 0x181c20, mx_, 1.12, mz_, false);
      B(horiz ? len : 0.1, 0.08, horiz ? 0.1 : len, 0x181c20, mx_, 2.55, mz_, false);
      /* Barrotes verticales instanciados */
      const step = 0.72;
      const cnt = Math.max(1, Math.floor(len / step));
      for (let k = 0; k <= cnt; k++) {
        const f = cnt === 0 ? 0.5 : k / cnt;
        const bx_ = x0 + (x1 - x0) * f;
        const bz_ = z0 + (z1 - z0) * f;
        fenceBars.push({ x: bx_, y: 0.96, z: bz_, sx: 0.06, sy: 1.85, sz: 0.06, c: 0x1b2026 });
        fenceBars.push({ x: bx_, y: 2.81, z: bz_, sx: 0.11, sy: 0.16, sz: 0.11, c: 0xc9a84c });
      }
    };
    const addPillar = (px, pz, tall = false) => {
      const h = tall ? 3.25 : 2.75;
      B(0.76, h, 0.76, 0xded6c8, px, 0.2, pz, true);
      B(0.92, 0.18, 0.92, 0xf2ece0, px, 0.2 + h, pz, false);
      Bm(0.38, 0.42, 0.38, extLampMat, px, 0.38 + h, pz, false, false);
    };
    const r = 17.4;
    /* Lados Norte, Oeste y Este completamente enrejados */
    addFenceSeg(cx - r, cz - r, cx + r, cz - r);
    addFenceSeg(cx - r, cz - r, cx - r, cz + r);
    addFenceSeg(cx + r, cz - r, cx + r, cz + r);
    /* Lado Sur con portón peatonal y amplio portón vehicular (cerrados por defecto) */
    addFenceSeg(cx - r, cz + r, cx - 2.6, cz + r);
    addFenceSeg(cx + 2.6, cz + r, cx + 4.8, cz + r);
    addFenceSeg(cx + 12.6, cz + r, cx + r, cz + r);
    /* Pilares perimetrales y de portones */
    for (const [px, pz, t] of [
      [cx - r, cz - r, 0], [cx, cz - r, 0], [cx + r, cz - r, 0],
      [cx - r, cz, 0], [cx + r, cz, 0],
      [cx - r, cz + r, 0], [cx - 10, cz + r, 0],
      [cx - 2.6, cz + r, 1], [cx + 2.6, cz + r, 1],
      [cx + 4.8, cz + r, 1], [cx + 12.6, cz + r, 1],
      [cx + r, cz + r, 0]
    ]) addPillar(px, pz, !!t);

    /* Portones articulados de hierro forjado (peatonal empujable + vehicular automático EV) */
    const evGateLedMat = markShared(new THREE.MeshBasicMaterial({ color: 0xff3d00 }));
    mansionStateRefs.evGateLedMat = evGateLedMat;
    for (const px of [cx + 4.8, cx + 12.6]) {
      Bm(0.18, 0.18, 0.08, evGateLedMat, px, 2.65, cz + r + 0.41, false, false);
    }

    const buildIronGateLeaf = (hx, hz, len, dir, opts = {}) => {
      const pivot = new THREE.Group();
      pivot.position.set(hx, 0.2, hz);
      const parts = [];
      const addPart = (w, h, d, col, lx, ly, lz) => {
        parts.push({ w, h, d, col, lx, ly, lz });
      };
      const midX = dir * len / 2;
      addPart(len, 0.58, 0.09, 0x161a20, midX, 0.36, 0);
      addPart(len, 0.09, 0.10, 0x1a1e24, midX, 0.68, 0);
      addPart(len, 0.08, 0.10, 0x1a1e24, midX, 1.55, 0);
      addPart(len, 0.10, 0.11, 0x1a1e24, midX, 2.38, 0);
      addPart(len, 0.09, 0.12, 0xc9a84c, midX, 2.47, 0);
      addPart(0.10, 2.42, 0.11, 0x181c22, dir * 0.05, 1.26, 0);
      addPart(0.10, 2.42, 0.11, 0x181c22, dir * (len - 0.05), 1.26, 0);
      for (let s = 0.24; s <= len - 0.22; s += 0.36) {
        addPart(0.05, 1.80, 0.05, 0x1b2026, dir * s, 1.54, 0);
        addPart(0.09, 0.14, 0.09, 0xc9a84c, dir * s, 2.55, 0);
      }
      if (opts.handle) {
        addPart(0.07, 0.24, 0.18, 0xd4af37, dir * (len - 0.16), 1.18, 0);
      }
      if (parts.length) {
        const gm = new THREE.InstancedMesh(UNIT_BOX, markShared(new THREE.MeshLambertMaterial()), parts.length);
        const gd = SCRATCH.dummy, gc = SCRATCH.col;
        gd.rotation.set(0, 0, 0);
        for (let i = 0; i < parts.length; i++) {
          const p = parts[i];
          gd.position.set(p.lx, p.ly, p.lz);
          gd.scale.set(p.w, p.h, p.d);
          gd.updateMatrix();
          gm.setMatrixAt(i, gd.matrix);
          gm.setColorAt(i, gc.set(p.col));
        }
        gm.castShadow = false;
        gm.receiveShadow = true;
        pivot.add(gm);
      }
      if (opts.evBadge) {
        const m = new THREE.Mesh(UNIT_BOX, evChargerGlow);
        m.scale.set(0.48, 0.08, 0.13);
        m.position.set(dir * (len - 0.42), 1.12, 0);
        pivot.add(m);
      }
      WORLD_ROOT.add(pivot);
      return pivot;
    };

    const pedL = {
      id: 'mansion_ped_L',
      kind: 'swing',
      hx: cx - 2.22,
      hz: cz + r,
      dir: 1,
      len: 2.20,
      halfT: 0.09,
      ang: 0,
      omega: 0,
      minAng: -1.85,
      maxAng: 1.85,
      inertia: 0.52,
      springK: 0.85,
      dampK: 2.15,
      sndCd: 0,
      pivot: buildIronGateLeaf(cx - 2.22, cz + r, 2.20, 1, { handle: true })
    };
    const pedR = {
      id: 'mansion_ped_R',
      kind: 'swing',
      hx: cx + 2.22,
      hz: cz + r,
      dir: -1,
      len: 2.20,
      halfT: 0.09,
      ang: 0,
      omega: 0,
      minAng: -1.85,
      maxAng: 1.85,
      inertia: 0.52,
      springK: 0.85,
      dampK: 2.15,
      sndCd: 0,
      pivot: buildIronGateLeaf(cx + 2.22, cz + r, 2.20, -1, { handle: true })
    };
    const evL = {
      id: 'mansion_ev_L',
      kind: 'ev_auto',
      isPrimary: true,
      hx: cx + 5.18,
      hz: cz + r,
      dir: 1,
      len: 3.50,
      halfT: 0.09,
      ang: 0,
      omega: 0,
      openAng: Math.PI / 2,
      gateCx: cx + 8.7,
      gateCz: cz + r,
      wasOpen: false,
      ledMat: evGateLedMat,
      pivot: buildIronGateLeaf(cx + 5.18, cz + r, 3.50, 1, { evBadge: true })
    };
    const evR = {
      id: 'mansion_ev_R',
      kind: 'ev_auto',
      isPrimary: false,
      hx: cx + 12.22,
      hz: cz + r,
      dir: -1,
      len: 3.50,
      halfT: 0.09,
      ang: 0,
      omega: 0,
      openAng: -Math.PI / 2,
      gateCx: cx + 8.7,
      gateCz: cz + r,
      wasOpen: false,
      ledMat: evGateLedMat,
      pivot: buildIronGateLeaf(cx + 12.22, cz + r, 3.50, -1, { evBadge: true })
    };
    GameState.world.gates.push(pedL, pedR, evL, evR);
    mansionStateRefs.pedGates = [pedL, pedR];
    mansionStateRefs.evGates = [evL, evR];
    inst(UNIT_BOX_GROUND, fenceBars, null, false);

    /* ===== MANSIÓN DETALLADA DE DOS PLANTAS ===== */
    const mcz = cz - 6.0; // cuerpo principal z ∈ [cz-12, cz], x ∈ [cx-10, cx+10]
    /* Basamento / zócalo */
    B(20.6, 0.65, 12.6, 0xc8bfb0, cx, 0.2, mcz, false);
    /* Cuerpo principal de dos pisos (colisionador principal) */
    B(20.0, 8.6, 12.0, 0xf2eadb, cx, 0.85, mcz, true);
    /* Alas laterales frontales salientes (relieve arquitectónico) */
    B(5.8, 8.6, 1.3, 0xebe1cf, cx - 7.1, 0.85, cz + 0.6, true);
    B(5.8, 8.6, 1.3, 0xebe1cf, cx + 7.1, 0.85, cz + 0.6, true);
    /* Molduras y cornisas horizontales de mármol */
    B(20.8, 0.34, 12.8, 0xffffff, cx, 4.95, mcz, false);
    B(21.2, 0.48, 13.2, 0xfaf5eb, cx, 9.35, mcz, false);
    B(6.3, 0.34, 1.6, 0xffffff, cx - 7.1, 4.95, cz + 0.6, false);
    B(6.3, 0.34, 1.6, 0xffffff, cx + 7.1, 4.95, cz + 0.6, false);

    /* Pilastras decorativas en esquinas */
    for (const sx of [-10.0, -4.3, 4.3, 10.0]) {
      B(0.55, 8.7, 0.55, 0xffffff, cx + sx, 0.8, cz + 0.05, false);
      B(0.55, 8.7, 0.55, 0xffffff, cx + sx, 0.8, cz - 12.05, false);
    }

    /* Gran pórtico frontal con 4 columnas clásicas, balcón superior y escalinata */
    B(8.4, 0.55, 3.6, 0xe8e0d2, cx, 0.2, cz + 1.8, false);
    B(5.6, 0.36, 0.75, 0xdfd6c7, cx, 0.2, cz + 3.9, false);
    B(6.2, 0.18, 0.75, 0xd6ccbc, cx, 0.2, cz + 4.55, false);
    for (const colX of [-3.6, -1.65, 1.65, 3.6]) {
      cyl(0.32, 4.4, 0xfaf7f0, cx + colX, 0.75, cz + 3.15, true, 12);
      B(0.86, 0.24, 0.86, 0xffffff, cx + colX, 0.75, cz + 3.15, false);
      B(0.86, 0.26, 0.86, 0xffffff, cx + colX, 4.95, cz + 3.15, false);
    }
    /* Techo del pórtico / terraza balcón de 2da planta */
    B(8.8, 0.45, 3.8, 0xf5efe4, cx, 5.15, cz + 1.85, false);
    /* Baranda del balcón superior */
    B(8.4, 0.12, 0.14, 0x1c2026, cx, 6.55, cz + 3.6, false);
    B(0.14, 0.12, 3.5, 0x1c2026, cx - 4.15, 6.55, cz + 1.85, false);
    B(0.14, 0.12, 3.5, 0x1c2026, cx + 4.15, 6.55, cz + 1.85, false);
    for (let bx_ = -3.9; bx_ <= 3.95; bx_ += 0.65) {
      B(0.06, 0.95, 0.06, 0x1c2026, cx + bx_, 5.6, cz + 3.6, false, false);
    }
    /* Frontón clásico y columnas altas en 2da planta */
    B(8.2, 0.35, 0.55, 0xffffff, cx, 9.6, cz + 0.3, false);
    B(5.2, 1.1, 0.45, 0xebe1cf, cx, 9.95, cz + 0.25, false);
    B(3.0, 0.7, 0.45, 0xebe1cf, cx, 11.0, cz + 0.25, false);

    /* Techo a cuatro aguas escalonado de pizarra oscura + claraboya + chimenea */
    B(19.6, 1.1, 11.6, 0x2c323b, cx, 9.8, mcz, false);
    B(16.2, 1.15, 8.8, 0x232830, cx, 10.9, mcz, false);
    B(12.0, 0.85, 5.8, 0x1c2028, cx, 12.05, mcz, false);
    /* Claraboya de vidrio iluminada */
    Bm(5.2, 0.45, 2.8, extWinMat, cx, 12.88, mcz, false, false);
    /* Chimenea de piedra en el techo oeste */
    B(1.5, 3.4, 1.5, 0x8d8478, cx - 6.8, 9.8, mcz - 2.2, false);
    B(1.85, 0.28, 1.85, 0x5c564e, cx - 6.8, 13.2, mcz - 2.2, false);

    /* Ventanas de lujo (2 plantas, las 4 fachadas, conectadas al corte de luz) */
    const addMansionWin = (wx, wy, wz, w, h, side) => {
      const fw = side ? 0.18 : w + 0.32;
      const fd = side ? w + 0.32 : 0.18;
      B(fw, h + 0.32, fd, 0x23272e, wx, wy, wz, false, false);
      Bm(side ? 0.22 : w, h, side ? w : 0.22, extWinMat, wx, wy + 0.16, wz, false, false);
      B(side ? 0.26 : w + 0.45, 0.18, side ? w + 0.45 : 0.26, 0xffffff, wx, wy - 0.12, wz, false, false);
    };
    /* Fachada Sur (frente): alas izquierda y derecha + ventanal balcón */
    for (const sx of [-7.1, 7.1]) {
      addMansionWin(cx + sx, 1.6, cz + 1.28, 2.6, 2.2, false);
      addMansionWin(cx + sx, 5.8, cz + 1.28, 2.6, 2.2, false);
    }
    addMansionWin(cx, 5.75, cz + 0.08, 3.2, 2.4, false);
    for (const sx of [-2.8, 2.8]) addMansionWin(cx + sx, 5.85, cz + 0.08, 1.4, 2.2, false);
    /* Fachada Norte (trasera) */
    for (const sx of [-6.8, -2.3, 2.3, 6.8]) {
      addMansionWin(cx + sx, 1.6, cz - 12.06, 2.3, 2.1, false);
      addMansionWin(cx + sx, 5.8, cz - 12.06, 2.3, 2.1, false);
    }
    /* Fachadas Oeste y Este */
    for (const sz of [-9.0, -3.0]) {
      addMansionWin(cx - 10.06, 5.8, cz + sz, 2.2, 2.1, true);
      addMansionWin(cx + 10.06, 1.6, cz + sz, 2.2, 2.1, true);
      addMansionWin(cx + 10.06, 5.8, cz + sz, 2.2, 2.1, true);
    }
    addMansionWin(cx - 10.06, 1.6, cz - 9.0, 2.2, 2.1, true);

    /* Apliques cálidos junto a la puerta principal */
    for (const sx of [-1.85, 1.85]) {
      B(0.2, 0.52, 0.22, 0x1a1e24, cx + sx, 2.8, cz + 0.12, false, false);
      Bm(0.16, 0.34, 0.16, extLampMat, cx + sx, 2.88, cz + 0.18, false, false);
    }

    /* ===== PUERTA PRINCIPAL DE LA MANSIÓN (REQUIERE LLAVE DEL DUEÑO) ===== */
    /* Marco dorado y fondo oscuro de vestíbulo */
    B(2.65, 3.35, 0.28, 0x2a1c15, cx, 0.75, cz + 0.05, false);
    B(2.9, 0.26, 0.35, 0xc9a84c, cx, 4.05, cz + 0.08, false);
    B(2.15, 3.1, 0.1, 0x0c0e14, cx, 0.75, cz - 0.02, false, false);
    /* Hoja izquierda fija */
    B(1.04, 3.05, 0.16, 0x4a2c1c, cx - 0.54, 0.75, cz + 0.14, false);
    B(0.7, 2.4, 0.18, 0x5d3924, cx - 0.54, 1.05, cz + 0.15, false, false);
    B(0.1, 0.42, 0.22, 0xd4af37, cx - 0.12, 2.0, cz + 0.18, false, false);
    /* Hoja derecha con pivote (se abre al conseguir la llave de la mansión) */
    const leafPivot = new THREE.Group();
    leafPivot.position.set(cx + 1.06, 0.75, cz + 0.14);
    const leafMesh = new THREE.Mesh(UNIT_BOX, M(0x4a2c1c));
    leafMesh.scale.set(1.04, 3.05, 0.16);
    leafMesh.position.set(-0.52, 1.525, 0);
    leafPivot.add(leafMesh);
    const leafPanel = new THREE.Mesh(UNIT_BOX, M(0x5d3924));
    leafPanel.scale.set(0.7, 2.4, 0.18);
    leafPanel.position.set(-0.52, 1.5, 0.01);
    leafPivot.add(leafPanel);
    const leafHandle = new THREE.Mesh(UNIT_BOX, M(0xd4af37));
    leafHandle.scale.set(0.1, 0.42, 0.22);
    leafHandle.position.set(-0.92, 1.46, 0.04);
    leafPivot.add(leafHandle);
    WORLD_ROOT.add(leafPivot);

    mansionStateRefs.door = { x: cx, z: cz + 2.2, leafPivot };
    DOORS.push({
      x: cx, z: cz + 2.2, i: 6, n: 'Mansión Privada',
      mansionLock: true, outA: 0, outZ: cz + 4.35
    });

    label('MANSIÓN PRIVADA', cx, 13.8, cz + 2.5, 1.15);
    LM.push({ n: 'Mansión Privada', x: cx, z: cz });
    sp.push([cx, cz, 0x3b7a38]);
  };

  /* ===== CONCESIONARIA TIPO MERCEDES-BENZ (CUADRA ENTERA, NEGRA Y VIDRIADA) ===== */
  const mercedesDealership = (cx, cz) => {
    const blackMat = markShared(new THREE.MeshPhongMaterial({ color: 0x0d0f14, specular: 0x2a303c, shininess: 48 }));
    const darkTrimMat = markShared(new THREE.MeshPhongMaterial({ color: 0x161a22, specular: 0x3a4252, shininess: 65 }));
    const chromeMat = markShared(new THREE.MeshPhongMaterial({ color: 0xd8e0e8, emissive: 0x26303c, specular: 0xffffff, shininess: 120 }));
    const ledMat = markShared(new THREE.MeshBasicMaterial({ color: 0xe8f4ff }));
    const glassMat = markShared(new THREE.MeshPhongMaterial({
      color: 0x9ec8eb, specular: 0xffffff, shininess: 120,
      transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide
    }));
    const upperGlassMat = markShared(new THREE.MeshPhongMaterial({
      color: 0x162230, specular: 0x8bb6db, shininess: 105,
      transparent: true, opacity: 0.68, depthWrite: false, side: THREE.DoubleSide
    }));

    const bmBatches = new Map();
    const Bm = (w, h, d, mat, x, y, z, col = false, cast = false) => {
      if (col) colliders.push([x - w / 2, z - d / 2, x + w / 2, z + d / 2]);
      let arr = bmBatches.get(mat);
      if (!arr) { arr = []; bmBatches.set(mat, arr); }
      arr.push({ w, h, d, x, y: y + h / 2, z, cast });
      return null;
    };
    const flushBm = () => {
      const dd = SCRATCH.dummy;
      dd.rotation.set(0, 0, 0);
      for (const [mat, list] of bmBatches) {
        if (!list.length) continue;
        const m = new THREE.InstancedMesh(UNIT_BOX, mat, list.length);
        for (let i = 0; i < list.length; i++) {
          const o = list[i];
          dd.position.set(o.x, o.y, o.z);
          dd.scale.set(o.w, o.h, o.d);
          dd.updateMatrix();
          m.setMatrixAt(i, dd.matrix);
        }
        m.castShadow = false;
        m.receiveShadow = !mat.transparent;
        m.frustumCulled = false;
        WORLD_ROOT.add(m);
      }
      bmBatches.clear();
    };

    const makeStarEmblem = (radius, depth = 0.22) => {
      const grp = new THREE.Group();
      const ring = new THREE.Mesh(new THREE.TorusGeometry(radius, radius * 0.085, 10, 32), chromeMat);
      grp.add(ring);
      const hubMesh = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.14, radius * 0.14, depth * 1.1, 12), chromeMat);
      hubMesh.rotation.x = Math.PI / 2;
      grp.add(hubMesh);
      const spokeLen = radius * 0.94;
      for (let k = 0; k < 3; k++) {
        const ang = (k * 2 * Math.PI) / 3;
        const spoke = new THREE.Mesh(UNIT_BOX, chromeMat);
        spoke.scale.set(radius * 0.11, spokeLen, depth);
        spoke.position.set(-Math.sin(ang) * (spokeLen * 0.48), Math.cos(ang) * (spokeLen * 0.48), 0);
        spoke.rotation.z = ang;
        grp.add(spoke);
      }
      return grp;
    };

    const makeSignMesh = (w, h) => {
      const cv = document.createElement('canvas');
      cv.width = 1024;
      cv.height = 192;
      const g = cv.getContext('2d');
      g.fillStyle = '#0c0e13';
      g.fillRect(0, 0, cv.width, cv.height);
      g.fillStyle = '#cfd8e3';
      g.fillRect(28, 18, cv.width - 56, 4);
      g.fillRect(28, cv.height - 22, cv.width - 56, 4);
      g.fillStyle = '#f4f8ff';
      g.font = '600 76px "Segoe UI", Arial, sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText('MERCEDES-BENZ', cv.width / 2, 82);
      g.fillStyle = '#9fb6cc';
      g.font = '500 32px "Segoe UI", Arial, sans-serif';
      g.fillText('CASABÓ  ·  SHOWROOM', cv.width / 2, 140);
      const tex = markShared(new THREE.CanvasTexture(cv));
      tex.encoding = THREE.sRGBEncoding;
      tex.anisotropy = 4;
      const mat = markShared(new THREE.MeshBasicMaterial({ map: tex }));
      return new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    };

    /* 1. Explanada negra de basalto ocupando toda la cuadra (35.8m x 35.8m) */
    B(35.8, 0.02, 35.8, 0x171a20, cx, 0.2, cz, false, false);
    /* Calzada de acceso vehicular al frente Sur */
    B(10.8, 0.024, 5.4, 0x262b34, cx, 0.202, cz + 15.3, false, false);
    for (const sx of [-5.5, 5.5]) {
      B(0.18, 0.028, 5.2, 0xb8c4d0, cx + sx, 0.202, cz + 15.3, false, false);
      for (const bz of [14.4, 16.9]) {
        Bm(0.28, 0.95, 0.28, darkTrimMat, cx + sx, 0.22, cz + bz, true, false);
        Bm(0.22, 0.16, 0.22, ledMat, cx + sx, 1.15, cz + bz, false, false);
      }
    }
    /* Canteros minimalistas negros en esquinas exteriores */
    for (const [px, pz] of [[-15.8, 15.8], [15.8, 15.8], [-15.8, -16.4], [15.8, -16.4]]) {
      Bm(2.6, 0.55, 1.8, darkTrimMat, cx + px, 0.22, cz + pz, true, false);
      B(2.1, 0.55, 1.3, 0x25592b, cx + px, 0.72, cz + pz, false, false);
    }

    /* 2. Piso interior de salón (grafito claro pulido para que destaquen los autos) */
    const bx0 = cx - 16.0, bx1 = cx + 16.0;
    const bz0 = cz - 15.0, bz1 = cz + 13.0;
    const bcz = (bz0 + bz1) / 2; // cz - 1.0, profundidad = 28m, ancho = 32m
    B(31.6, 0.02, 27.6, 0x3c414b, cx, 0.205, bcz, false, false);

    /* 4 plataformas circulares iluminadas de exhibición (2 ocupadas + 2 libres para futuros vehículos) */
    const padRingGeo = markShared(new THREE.CylinderGeometry(3.75, 3.75, 0.018, 28));
    const padTopGeo = markShared(new THREE.CylinderGeometry(3.55, 3.55, 0.024, 28));
    const padTopMat = M(0xdce2e8);
    for (const [px, pz] of [
      [cx - 7.8, cz + 3.2],
      [cx + 7.8, cz + 3.2],
      [cx - 8.2, cz - 6.2],
      [cx + 8.2, cz - 6.2]
    ]) {
      const ring = new THREE.Mesh(padRingGeo, ledMat);
      ring.position.set(px, 0.22, pz);
      WORLD_ROOT.add(ring);
      const top = new THREE.Mesh(padTopGeo, padTopMat);
      top.position.set(px, 0.224, pz);
      top.receiveShadow = true;
      WORLD_ROOT.add(top);
    }

    /* 3. Muro trasero Norte (sólido negro de diseño + recepción + estrella interior) */
    Bm(32.0, 10.2, 0.65, blackMat, cx, 0.2, bz0 + 0.32, true, false);
    for (let rx = -13.5; rx <= 13.5; rx += 1.5) {
      Bm(0.18, 5.8, 0.14, darkTrimMat, cx + rx, 0.25, bz0 + 0.72, false, false);
    }
    const wallStar = makeStarEmblem(1.85, 0.18);
    wallStar.position.set(cx, 4.3, bz0 + 0.85);
    WORLD_ROOT.add(wallStar);
    /* Mostrador de recepción minimalista */
    Bm(6.8, 1.12, 1.1, blackMat, cx, 0.22, bz0 + 3.2, true, false);
    Bm(6.9, 0.08, 1.2, chromeMat, cx, 1.34, bz0 + 3.2, false, false);
    Bm(6.4, 0.08, 0.08, ledMat, cx, 0.28, bz0 + 3.76, false, false);

    /* 4. Pilares estructurales negros en las 4 esquinas (monolito negro imponente) */
    for (const sx of [-15.3, 15.3]) {
      for (const sz of [bz0 + 0.8, bz1 - 0.8]) {
        Bm(1.8, 10.4, 1.8, blackMat, cx + sx, 0.2, sz, true, false);
      }
    }

    /* 5. Fachada Sur (Frente): gran entrada abierta de 9m + ventanales de piso a techo */
    const openHalf = 4.5;
    /* Ventanal Sur-Oeste (cx - 16 a cx - 4.5) y Sur-Este (cx + 4.5 a cx + 16) */
    for (const side of [-1, 1]) {
      const segW = 11.5;
      const segCx = cx + side * (openHalf + segW / 2);
      Bm(segW, 0.32, 0.36, darkTrimMat, segCx, 0.2, bz1, true, false);
      Bm(segW, 5.65, 0.12, glassMat, segCx, 0.52, bz1, false, false);
      for (const mx_ of [cx + side * 8.2, cx + side * 12.0]) {
        Bm(0.2, 6.0, 0.26, blackMat, mx_, 0.2, bz1, false, false);
      }
      /* Puertas corredizas de vidrio estacionadas abiertas a los costados */
      Bm(2.2, 4.8, 0.1, glassMat, cx + side * (openHalf + 1.15), 0.25, bz1 - 0.35, false, false);
      Bm(0.14, 5.2, 0.22, chromeMat, cx + side * openHalf, 0.2, bz1, true, false);
    }
    /* Dintel cromado y luz de portal sobre la entrada vehicular */
    Bm(9.2, 0.28, 0.42, chromeMat, cx, 5.35, bz1, false, false);
    Bm(9.0, 0.1, 0.14, ledMat, cx, 5.24, bz1 + 0.12, false, false);

    /* 6. Fachadas Oeste (hacia la Plaza) y Este (hacia la Mansión): ventanales gigantes transparentes */
    const sideLen = bz1 - bz0; // 28m
    for (const side of [-1, 1]) {
      const wx = cx + side * 16.0;
      Bm(0.36, 0.32, sideLen, darkTrimMat, wx, 0.2, bcz, true, false);
      Bm(0.12, 5.65, sideLen - 1.6, glassMat, wx, 0.52, bcz, false, false);
      for (let zOff = -9.5; zOff <= 9.5; zOff += 4.75) {
        Bm(0.28, 6.0, 0.24, blackMat, wx, 0.2, bcz + zOff, false, false);
      }
    }

    /* 7. Segunda planta vidriada oscura + fascia intermedia negra + gran techo en voladizo */
    /* Fascia horizontal intermedia (y = 6.2 a 7.15) */
    Bm(32.8, 0.95, 0.65, blackMat, cx, 6.2, bz1 + 0.1, false, false);
    Bm(32.8, 0.95, 0.65, blackMat, cx, 6.2, bz0 - 0.1, false, false);
    Bm(0.65, 0.95, sideLen + 0.8, blackMat, bx0 - 0.1, 6.2, bcz, false, false);
    Bm(0.65, 0.95, sideLen + 0.8, blackMat, bx1 + 0.1, 6.2, bcz, false, false);

    /* Muro cortina vidriado del 2do nivel (y = 7.15 a 10.0) */
    Bm(31.2, 2.85, 0.14, upperGlassMat, cx, 7.15, bz1, false, false);
    Bm(0.14, 2.85, sideLen - 1.6, upperGlassMat, bx0, 7.15, bcz, false, false);
    Bm(0.14, 2.85, sideLen - 1.6, upperGlassMat, bx1, 7.15, bcz, false, false);
    for (let xOff = -12; xOff <= 12; xOff += 4) {
      Bm(0.18, 2.85, 0.26, blackMat, cx + xOff, 7.15, bz1 + 0.04, false, false);
    }
    for (let zOff = -10; zOff <= 10; zOff += 5) {
      Bm(0.26, 2.85, 0.18, blackMat, bx0 - 0.04, 7.15, bcz + zOff, false, false);
      Bm(0.26, 2.85, 0.18, blackMat, bx1 + 0.04, 7.15, bcz + zOff, false, false);
    }

    /* Techo monumental negro en voladizo (y = 10.0 a 11.3, castShadow = false para luz natural) */
    const roofW = 34.4, roofD = 31.0, roofZ = bcz + 0.8;
    /* Marco perimetral del techo dejando un gran tragaluz central */
    Bm(roofW, 1.3, 6.5, blackMat, cx, 10.0, roofZ + roofD / 2 - 3.25, false, false);
    Bm(roofW, 1.3, 6.5, blackMat, cx, 10.0, roofZ - roofD / 2 + 3.25, false, false);
    Bm(7.2, 1.3, roofD - 13.0, blackMat, cx - roofW / 2 + 3.6, 10.0, roofZ, false, false);
    Bm(7.2, 1.3, roofD - 13.0, blackMat, cx + roofW / 2 - 3.6, 10.0, roofZ, false, false);
    /* Tragaluz acristalado en el centro del techo */
    Bm(roofW - 14.4, 0.16, roofD - 13.0, glassMat, cx, 10.9, roofZ, false, false);

    /* Tiras LED blancas arquitectónicas rodeando todo el borde del techo */
    Bm(roofW + 0.12, 0.14, 0.12, ledMat, cx, 10.08, roofZ + roofD / 2 + 0.02, false, false);
    Bm(roofW + 0.12, 0.14, 0.12, ledMat, cx, 10.08, roofZ - roofD / 2 - 0.02, false, false);
    Bm(0.12, 0.14, roofD + 0.12, ledMat, cx - roofW / 2 - 0.02, 10.08, roofZ, false, false);
    Bm(0.12, 0.14, roofD + 0.12, ledMat, cx + roofW / 2 + 0.02, 10.08, roofZ, false, false);

    /* Carteles luminosos MERCEDES-BENZ en frente Sur y fachada Oeste (hacia la Plaza) */
    const frontSign = makeSignMesh(13.5, 2.2);
    frontSign.position.set(cx, 10.68, roofZ + roofD / 2 + 0.08);
    WORLD_ROOT.add(frontSign);
    const westSign = makeSignMesh(12.0, 2.0);
    westSign.rotation.y = -Math.PI / 2;
    westSign.position.set(cx - roofW / 2 - 0.08, 10.68, bcz);
    WORLD_ROOT.add(westSign);

    /* 8. Pilón negro en azotea + Gran Estrella de 3 puntas cromada giratoria */
    const pylonZ = bz1 - 1.2;
    Bm(1.3, 4.4, 1.3, blackMat, cx, 11.3, pylonZ, false, false);
    Bm(1.45, 0.16, 1.45, chromeMat, cx, 15.65, pylonZ, false, false);
    const roofStar = makeStarEmblem(2.65, 0.3);
    roofStar.position.set(cx, 18.4, pylonZ);
    WORLD_ROOT.add(roofStar);
    worldRefs.dealershipStar = roofStar;

    /* 9. Iluminación interior del showroom (barras LED en techo + 2 PointLights) */
    for (const lx of [-8.0, 0, 8.0]) {
      Bm(0.32, 0.12, 18.0, ledMat, cx + lx, 9.75, bcz + 0.5, false, false);
    }
    for (const [lx, lz] of [[cx - 7.8, cz + 2.8], [cx + 7.8, cz + 2.8]]) {
      const pl_ = new THREE.PointLight(0xf2f7ff, 1.25, 34);
      pl_.position.set(lx, 5.6, lz);
      pl_.castShadow = false;
      WORLD_ROOT.add(pl_);
      worldRefs.dealershipLights.push(pl_);
    }

    LM.push({ n: 'Concesionaria Mercedes', x: cx, z: cz + 15 });
    sp.push([cx, cz, 0x161a22]);
    flushBm();
  };

  /* Manzanas 8x8 */
  const kb = new Set();
  while (kb.size < 9) {
    const ki = (Math.random() * 8) | 0, kj = (Math.random() * 8) | 0;
    if (ki === MANSION_BI && kj === MANSION_BJ) continue;
    if (ki === DEALERSHIP_BI && kj === DEALERSHIP_BJ) continue;
    if (ki === STATION_BI && kj === STATION_BJ) continue;
    kb.add(ki + ',' + kj);
  }
  for (let i = 0; i < N; i++) {
    for (let j = 0; j < N; j++) {
      if (i > 5 && j > 5) continue;
      const cx = O + i * P_ + 24, cz = O + j * P_ + 24;
      sl.push({ x: cx, y: 0, z: cz, sx: 36, sy: 0.2, sz: 36, c: 0xa9a8a2 });
      if (i === MANSION_BI && j === MANSION_BJ) { mansionEstate(cx, cz); continue; }
      if (i === DEALERSHIP_BI && j === DEALERSHIP_BJ) { mercedesDealership(cx, cz); continue; }
      if (i === 2 && j === 3) { liceo(cx, cz); continue; }
      if ((i === 3 && j === 2) || (i === 1 && j === 5)) { plaza(cx, cz, 'PLAZA'); continue; }
      if (i === 6 && j === 5) { balcon(cx, cz); continue; }
      if (i === 4 && j === 4) { hub(cx, cz); continue; }
      for (const s of [-1, 1]) {
        for (const k of [-11, 0, 11]) {
          const x = cx + k, z = cz + s * 11.5;
          if (i === 4 && j === 3 && s === -1 && k === 0) { pizza(x, z); continue; }
          if (i === 3 && j === 4 && s === 1 && k === 0) { electro(x, z); continue; }
          if (Math.random() < 0.12) { tree(x, z); continue; }
          house(x, z, 10, 9, 0, s);
        }
        const x = cx + s * 11.5;
        if (i === 2 && j === 6 && s === 1) continue;
        if (s === 1 && kb.has(i + ',' + j)) kiosk(x, cz);
        else if (Math.random() < 0.1) tree(x, cz);
        else house(x, cz, 9, 12, 1, s);
      }
      for (let q = 0; q < 2; q++) tree(cx + rnd(-4, 4), cz + rnd(-4, 4));
      for (const s of [-1, 1]) for (const o of [-8, 8]) tree(cx + o, cz + s * 17);
    }
  }
  fortress();

  /* Faroles */
  for (let k = 0; k <= N; k++) {
    for (let l = 0; l <= N; l++) {
      for (const [a, b] of [[1, 1], [-1, -1], [1, -1], [-1, 1]]) {
        const x = O + k * P_ + a * 7, z = O + l * P_ + b * 7;
        if (Math.abs(x) > 195 || Math.abs(z) > 195 || (x > 100 && z > 100)) continue;
        pl.push({ x, y: 0.2, z, sx: 0.25, sy: 6, sz: 0.25, c: 0x555a60 });
        lp.push({ x, y: 6.4, z, sx: 0.45, sy: 0.45, sz: 0.45, c: 0xfff3c0 });
      }
    }
  }

  /* InstancedMeshes de ciudad: textura de muro wl SOLO en veredas (sl) y casas (hb); orgánicas en tr/cr; limpios winMat/lampMat */
  const wallTexMat = markShared(new THREE.MeshLambertMaterial({ map: wl }));
  const barkMat = markShared(new THREE.MeshLambertMaterial({ map: bark }));
  const foliageMat = markShared(new THREE.MeshLambertMaterial({ map: foliage }));
  inst(UNIT_BOX_GROUND, sl, wallTexMat, false);
  inst(UNIT_BOX_GROUND, hb, wallTexMat);
  inst(UNIT_CONE, hr);
  inst(UNIT_BOX_GROUND, wn, winMat, false);
  inst(UNIT_BOX_GROUND, dw, null, false);
  worldRefs.clutterMesh = inst(UNIT_BOX_GROUND, ex, null, false);
  inst(UNIT_CYL_6, tr, barkMat);
  inst(UNIT_SPH, cr, foliageMat, false);
  inst(UNIT_CYL_6, pl, null, false);
  inst(UNIT_SPH, lp, lampMat, false);

  /* Puertas de Estadio y Supermercado en exterior */
  const gate = (gx, gz, w, d, c, name, k, hh) => {
    B(w, hh, d, c, gx, 0.2, gz, true);
    B(w + 0.6, 0.5, d + 0.6, 0x333333, gx, hh + 0.2, gz, false);
    B(0.2, 3, 2.4, 0x4e342e, gx + w / 2 + 0.1, 0.2, gz, false);
    label(name, gx, hh + 2.6, gz, 0.7);
    LM.push({ n: name, x: gx, z: gz });
    return { x: gx + w / 2 + 1.8, z: gz, k };
  };
  GT.push(
    gate(-131, 82, 10, 7, 0x1565c0, 'ESTADIO', 'est', 7),
    gate(-35, -62, 8, 6, 0x2e7d32, 'SUPERMERCADO', 'sup', 5)
  );
  B(10.2, 0.7, 7.2, 0xd32f2f, -131, 4.6, 82, false);
  B(10.2, 0.7, 7.2, 0xffd600, -131, 1.2, 82, false);

  /* Interiores bajo INTERIORS_ROOT */
  const room = (i, w, d, fc, wc) => {
    const x = 2000 + i * 80, z = 2000;
    R_[i] = { x, d, w };
    B(w, 0.2, d, fc, x, -0.2, z, false);
    B(w, 0.2, d, 0xeeeeee, x, 4, z, false, false);
    B(w, 4, 0.4, wc, x, 0, z + d / 2, true);
    B(w, 4, 0.4, wc, x, 0, z - d / 2, true);
    B(0.4, 4, d, wc, x - w / 2, 0, z, true);
    B(0.4, 4, d, wc, x + w / 2, 0, z, true);
    B(2.2, 3, 0.2, 0x6d4c41, x, 0, z - d / 2 + 0.3, false);
    label('SALIDA', x, 3.4, z - d / 2 + 0.6, 0.35);
    return [x, z];
  };
  const bed = (roomIdx, x, z, c) => {
    B(2.2, 0.5, 3, 0x6d4c41, x, 0, z, true);
    B(2, 0.3, 2.7, c, x, 0.5, z, false);
    B(1.8, 0.25, 0.6, 0xffffff, x, 0.8, z + 1);
    beds.push({ room: roomIdx, x, z });
  };
  const sofa = (x, z, c) => { B(3.2, 0.6, 1.2, c, x, 0, z, true); B(3.2, 0.9, 0.3, c, x, 0.6, z - 0.5, false); };
  const tv = (x, z) => { B(2.6, 0.6, 0.8, 0x4e342e, x, 0, z, true); B(2.2, 1.2, 0.1, 0x111111, x, 0.8, z); };
  const tab = (x, z, w, d, c) => B(w, 0.8, d, c || 0x8d6e63, x, 0, z, true);
  const lamp = (x, z) => { B(0.2, 1.6, 0.2, 0x333333, x, 0, z, false); B(0.7, 0.5, 0.7, 0xfff3c0, x, 1.6, z, false); };
  const plant = (x, z) => { cyl(0.3, 0.5, 0x8d6e63, x, 0, z, false, 8); B(0.7, 0.9, 0.7, 0x2e7d32, x, 0.5, z, false); };

  _curRoot = INTERIORS_ROOT;
  {
    let [x, z] = room(0, 14, 12, 0x555555, 0x3a3a40);
    tab(x, z + 1.5, 9, 1.2, 0x5d4037);
    for (let k = -5; k <= 5; k += 2.5) {
      B(0.9, 0.25, 0.15, 0x222222, x + k, 2.2, z + 5.7, false);
      B(0.3, 0.4, 0.15, 0x222222, x + k - 0.3, 1.9, z + 5.7, false);
    }
    const vn = _personFn(0x263238, 0x111111, 0xc68642, INTERIORS_ROOT);
    vn.position.set(x, 0, z + 2.9);
    vn.rotation.y = Math.PI;
    shops.push({
      x, z: z - 1, t: 'gun', r: 4.2, npc: vn, always: 1,
      items: ['pist', 'esc', 'smg', 'muni', 'chal'],
      cam: [x + 5, 1.85, z - 3.5], look: [x, 1.5 * PERSON_SCALE, z + 2.9],
      hi: ['Bienvenido a la Armería. Todo legal... más o menos. ¿Qué te llevás?', 'Mirá nomás: pistola, escopeta, subfusil y munición.']
    });

    [x, z] = room(1, 12, 10, 0xb08968, 0xe8d9b5);
    bed(1, x - 4, z + 2.5, 0x4a90d9); sofa(x + 2, z - 0.5, 0x8e44ad); tv(x + 2, z + 4.3); tab(x + 2, z + 1.6, 1.6, 0.8); lamp(x - 5, z - 3);

    [x, z] = room(2, 16, 12, 0xcdb38b, 0xdfe6e9);
    bed(2, x - 6, z + 3, 0xe84393); sofa(x + 3, z - 0.5, 0x16a085); tv(x + 3, z + 5);
    tab(x + 3, z + 1.8, 2, 1); tab(x - 5, z - 3, 4, 1, 0x95a5a6); tab(x - 6, z - 1.3, 4.4, 0.5, 0x7f8c8d);
    B(3, 2.2, 0.5, 0x5d4037, x + 7, 0, z + 2, true); lamp(x - 7.3, z + 0.5); plant(x + 7, z - 4);

    [x, z] = room(3, 22, 16, 0xd7ccc8, 0xfff3e0);
    bed(3, x - 9, z + 5, 0xc0392b); bed(3, x - 5, z + 5.5, 0x2980b9);
    sofa(x + 4, z - 2, 0x1abc9c); sofa(x + 8, z + 1, 0xf39c12); tv(x + 4, z + 7);
    B(4, 0.9, 2, 0x1b5e20, x - 6, 0, z - 1, true); B(4.4, 0.2, 2.4, 0x4e342e, x - 6, 0.9, z - 1, false);
    tab(x + 2, z + 3, 2.4, 1.2); tab(x - 2, z - 6, 8, 1, 0x4e342e);
    B(3, 2.6, 0.5, 0x5d4037, x + 10, 0, z + 3, true); B(3, 2.6, 0.5, 0x5d4037, x + 10, 0, z - 1, true);
    lamp(x - 10, z - 6); lamp(x + 9.5, z - 6); lamp(x, z + 7); plant(x + 9.5, z + 7); plant(x - 10, z + 7);
    for (const o of [-4, 4]) B(2, 1.4, 0.1, pick([0xe74c3c, 0x3498db, 0xf1c40f]), x + o * 2, 1.6, z + 7.8, false);

    /* Supermercado (room 5) */
    [x, z] = room(5, 20, 16, 0xe0e0e0, 0xf5f5f5);
    tab(x, z + 1.5, 8, 1.2, 0x5d4037);
    for (const s of [-1, 1]) {
      B(1.2, 2.2, 10, 0x78909c, x + s * 8.4, 0, z - 1.5, true);
      [0.4, 1, 1.6].forEach(y => B(1.3, 0.3, 10, pick([0xe53935, 0xfdd835, 0x43a047, 0x1e88e5]), x + s * 8.4, y, z - 1.5, false));
      B(1, 1.8, 6, 0x78909c, x + s * 3.5, 0, z - 4.5, true);
      [0.4, 1, 1.5].forEach(y => B(1.1, 0.3, 6, pick([0xff7043, 0x8e24aa, 0x26a69a]), x + s * 3.5, y, z - 4.5, false));
    }
    const vnSup = _personFn(0xd32f2f, 0x263238, 0xf1c27d, INTERIORS_ROOT);
    vnSup.position.set(x, 0, z + 2.9);
    vnSup.rotation.y = Math.PI;
    shops.push({
      x, z: z - 1, t: 'super', r: 4.2, npc: vnSup, always: 1, items: [
        'leche', 'pan', 'fideos', 'arroz', 'huevos', 'carne', 'manzana', 'banana', 'queso', 'agua',
        'pucho', 'deter', 'lavan', 'jabon', 'escoba', 'papel', 'espon', 'alf', 'gas', 'mate'
      ],
      cam: [x + 5, 1.85, z - 3.5], look: [x, 1.5 * PERSON_SCALE, z + 2.9],
      hi: ['Bienvenido al súper. ¿Qué te llevás hoy?', 'Tenemos de todo: leche, pan, carne, limpieza, puchos...']
    });

    /* Estadio (room 4) */
    R_[4] = { x: SX0, d: 44, w: 60 };
    const sx = SX0, sz = SZ0;
    B(60, 0.2, 44, 0x777777, sx, -0.2, sz, false);
    B(40, 0.2, 26, 0x2e7d32, sx, -0.18, sz, false);
    B(0.15, 0.03, 26, 0xffffff, sx, 0.02, sz, false);
    for (const [a, b, c, d] of [[sx - 20.5, sz, 0.3, 27], [sx + 20.5, sz, 0.3, 27], [sx, sz - 13.5, 41, 0.3], [sx, sz + 13.5, 41, 0.3]]) {
      B(c, 0.9, d, 0x333333, a, 0, b, true);
    }
    B(60, 6, 0.4, 0x90a4ae, sx, 0, sz + 22, true);
    B(60, 6, 0.4, 0x90a4ae, sx, 0, sz - 22, true);
    B(0.4, 6, 44, 0x90a4ae, sx - 30, 0, sz, true);
    B(0.4, 6, 44, 0x90a4ae, sx + 30, 0, sz, true);
    B(2.2, 3, 0.2, 0x6d4c41, sx, 0, sz - 21.7, false);
    label('SALIDA', sx, 3.4, sz - 21.4, 0.35);
    for (const s of [-1, 1]) {
      B(0.2, 2.4, 0.2, 0xffffff, sx + s * 20.5, 0, sz - 1.8, false);
      B(0.2, 2.4, 0.2, 0xffffff, sx + s * 20.5, 0, sz + 1.8, false);
      B(0.2, 0.2, 3.8, 0xffffff, sx + s * 20.5, 2.4, sz, false);
    }
    const cr2 = [];
    for (let k = 0; k < 4; k++) {
      B(54, 0.6 * (k + 1), 1.4, 0x9e9e9e, sx, 0, sz + 16 + k * 1.4, true);
      for (let j = -26; j <= 26; j += 1.5) {
        const hh = 0.6 * (k + 1);
        const L = j < 0;
        const cc = L ? pick([0x1565c0, 0xd32f2f, 0xffffff]) : pick([0xffd600, 0x111111, 0xffd600]);
        cr2.push(
          { x: sx + j, y: hh, z: sz + 16.7 + k * 1.4, sx: 0.5, sy: 0.7, sz: 0.4, c: cc },
          { x: sx + j, y: hh + 0.7, z: sz + 16.7 + k * 1.4, sx: 0.3, sy: 0.3, sz: 0.3, c: 0xe0ac69 }
        );
      }
    }
    inst(UNIT_BOX_GROUND, cr2, null, false);

    /* 4 torres de luz emisivas/puntuales en esquinas del Estadio (dentro de INTERIORS_ROOT) */
    const stadLampMat = markShared(new THREE.MeshLambertMaterial({ color: 0xffffff, emissive: 0xfff5d4 }));
    const stadGlowTex = markShared(rg('rgba(255,248,215,0.85)', 'rgba(255,240,180,0)'));
    const stadGlowMat = markShared(new THREE.SpriteMaterial({
      map: stadGlowTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false
    }));
    const corners = [
      [sx - 27, sz - 19], [sx + 27, sz - 19],
      [sx - 27, sz + 19], [sx + 27, sz + 19]
    ];
    for (let i = 0; i < corners.length; i++) {
      const [tx, tz] = corners[i];
      cyl(0.42, 15, 0x546e7a, tx, 0, tz, true, 6);
      const head = new THREE.Group();
      head.position.set(tx, 15.4, tz);
      head.lookAt(sx, 0, sz);
      const frame = new THREE.Mesh(UNIT_BOX, M(0x37474f));
      frame.scale.set(3.4, 1.5, 0.45);
      head.add(frame);
      const bank = new THREE.Mesh(UNIT_BOX, stadLampMat);
      bank.scale.set(3.0, 1.15, 0.14);
      bank.position.z = 0.24;
      head.add(bank);
      INTERIORS_ROOT.add(head);

      const glow = new THREE.Sprite(stadGlowMat);
      glow.position.set(tx, 15.4, tz);
      glow.scale.set(9.5, 9.5, 1);
      INTERIORS_ROOT.add(glow);

      const tl = new THREE.PointLight(0xfff5d6, 0.95, 58);
      tl.position.set(tx + (sx - tx) * 0.1, 14.8, tz + (sz - tz) * 0.1);
      tl.castShadow = false;
      tl.visible = false;
      INTERIORS_ROOT.add(tl);
      worldRefs.stadiumLights.push(tl);
    }

    /* ===== COLISEO DE LA FORTALEZA — INTERIOR TIPO TARDIS (72m x 72m, room 7) ===== */
    {
      const fx = 2800, fz = 2000, fw = 72, fd = 72;
      R_[7] = { x: fx, d: fd, w: fw };
      const addCol = (w, h, d, col, x, y, z, solid = false) => {
        const m = new THREE.Mesh(UNIT_BOX, M(col));
        m.scale.set(w, h, d);
        m.position.set(x, y + h / 2, z);
        INTERIORS_ROOT.add(m);
        if (solid) colliders.push([x - w / 2, z - d / 2, x + w / 2, z + d / 2]);
        return m;
      };
      /* Suelo de arena y círculo central de combate */
      addCol(fw, 0.25, fd, 0x7d7463, fx, -0.25, fz, false);
      addCol(54, 0.26, 54, 0xd7b889, fx, -0.22, fz, false);
      const colCylGeo = markShared(new THREE.CylinderGeometry(1, 1, 1, 16));
      const ring = new THREE.Mesh(colCylGeo, M(0xc49e6c));
      ring.scale.set(16, 0.08, 16);
      ring.position.set(fx, 0.01, fz);
      INTERIORS_ROOT.add(ring);

      /* Muros exteriores y gradas escalonadas del Coliseo */
      addCol(fw, 14, 0.8, 0x8a8374, fx, 0, fz + fd / 2, true);
      addCol(fw, 14, 0.8, 0x8a8374, fx, 0, fz - fd / 2, true);
      addCol(0.8, 14, fd, 0x8a8374, fx - fw / 2, 0, fz, true);
      addCol(0.8, 14, fd, 0x8a8374, fx + fw / 2, 0, fz, true);

      for (let t = 0; t < 3; t++) {
        const th = 1.4 * (t + 1);
        const off = 28 + t * 2.2;
        addCol(58 + t * 4, th, 2.2, 0x978f7c, fx, 0, fz + off, true);
        addCol(2.2, th, 58 + t * 4, 0x978f7c, fx - off, 0, fz, true);
        addCol(2.2, th, 58 + t * 4, 0x978f7c, fx + off, 0, fz, true);
      }

      /* Columnas de piedra alrededor de la arena */
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        const px = fx + Math.cos(a) * 26;
        const pz = fz + Math.sin(a) * 26;
        const p = new THREE.Mesh(colCylGeo, M(0xa19986));
        p.scale.set(0.85, 11, 0.85);
        p.position.set(px, 5.5, pz);
        INTERIORS_ROOT.add(p);
        colliders.push([px - 0.85, pz - 0.85, px + 0.85, pz + 0.85]);
      }

      /* Puerta de salida */
      addCol(2.8, 3.8, 0.25, 0x4e342e, fx, 0, fz - fd / 2 + 0.5, false);
      label('SALIDA', fx, 4.3, fz - fd / 2 + 0.9, 0.4);
    }

    /* ===== MANSIÓN PRIVADA — INTERIOR PALACIEGO TIPO TARDIS (64m x 52m x 9m, room 6) ===== */
    {
      const mx = 2600, mz = 2000;
      const mw = 64, md = 52, mh = 9.0;
      R_[6] = { x: mx, d: md, w: mw };

      const BmIn = (w, h, d, mat, x, y, z, col = false) => {
        const m = new THREE.Mesh(UNIT_BOX, mat);
        m.scale.set(w, h, d);
        m.position.set(x, y + h / 2, z);
        INTERIORS_ROOT.add(m);
        if (col) colliders.push([x - w / 2, z - d / 2, x + w / 2, z + d / 2]);
        return m;
      };
      const addWallSeg = (x0, z0, x1, z1, h = mh) => {
        const len = Math.hypot(x1 - x0, z1 - z0);
        const horiz = Math.abs(x1 - x0) >= Math.abs(z1 - z0);
        const cx_ = (x0 + x1) / 2, cz_ = (z0 + z1) / 2;
        const w = horiz ? len : 0.55;
        const d = horiz ? 0.55 : len;
        B(w, h, d, 0xf2ead9, cx_, 0, cz_, true, false);
        B(horiz ? len : 0.64, 1.25, horiz ? 0.64 : len, 0x422a1e, cx_, 0, cz_, false, false);
        B(horiz ? len : 0.68, 0.14, horiz ? 0.68 : len, 0xc9a84c, cx_, 1.25, cz_, false, false);
        B(horiz ? len : 0.72, 0.24, horiz ? 0.72 : len, 0xffffff, cx_, h - 0.24, cz_, false, false);
      };
      const addArchHeader = (x0, z0, x1, z1) => {
        const len = Math.hypot(x1 - x0, z1 - z0);
        const horiz = Math.abs(x1 - x0) >= Math.abs(z1 - z0);
        const cx_ = (x0 + x1) / 2, cz_ = (z0 + z1) / 2;
        B(horiz ? len : 0.6, mh - 4.4, horiz ? 0.6 : len, 0xf2ead9, cx_, 4.4, cz_, false, false);
        B(horiz ? len + 0.3 : 0.78, 0.28, horiz ? 0.78 : len + 0.3, 0xc9a84c, cx_, 4.28, cz_, false, false);
      };

      /* Piso base de mármol + tablero ajedrezado instanciado en el Gran Atrio */
      B(mw, 0.25, md, 0xeee7da, mx, -0.25, mz, false, false);
      const tileInst = [];
      for (let tx = -12; tx <= 12; tx += 3) {
        for (let tz = -24; tz <= 8; tz += 3) {
          if (((tx + tz) / 3) % 2 === 0) {
            tileInst.push({ x: mx + tx, y: 0.005, z: mz + tz, sx: 2.95, sy: 0.02, sz: 2.95, c: 0x262a32 });
          }
        }
      }
      inst(UNIT_BOX_GROUND, tileInst, null, false);

      /* Techo artesonado monumental a 9m + gran claraboya abovedada central */
      B(mw, 0.35, md, 0xf5efe2, mx, mh, mz, false, false);
      for (let gz = -20; gz <= 20; gz += 8) B(mw - 1, 0.5, 0.7, 0xd8cdb8, mx, mh - 0.5, mz + gz, false, false);
      for (let gx = -24; gx <= 24; gx += 12) B(0.7, 0.5, md - 1, 0xd8cdb8, mx + gx, mh - 0.5, mz, false, false);
      const skylightMat = markShared(new THREE.MeshLambertMaterial({ color: 0xb7dcff, emissive: 0x284361 }));
      BmIn(14, 0.25, 22, skylightMat, mx, mh - 0.12, mz - 10, false);

      /* Muros perimetrales exteriores del palacio interior */
      addWallSeg(mx - 32, mz - 26, mx + 32, mz - 26);
      addWallSeg(mx - 32, mz + 26, mx + 32, mz + 26);
      addWallSeg(mx - 32, mz - 26, mx - 32, mz + 26);
      addWallSeg(mx + 32, mz - 26, mx + 32, mz + 26);

      /* Tabiques interiores monumentales con grandes arcos de 6m–8m entre alas */
      /* Pared Oeste del Atrio (x = mx - 13.5) */
      addWallSeg(mx - 13.5, mz - 26, mx - 13.5, mz - 19);
      addArchHeader(mx - 13.5, mz - 19, mx - 13.5, mz - 13);
      addWallSeg(mx - 13.5, mz - 13, mx - 13.5, mz - 3);
      addArchHeader(mx - 13.5, mz - 3, mx - 13.5, mz + 3);
      addWallSeg(mx - 13.5, mz + 3, mx - 13.5, mz + 10);
      addArchHeader(mx - 13.5, mz + 10, mx - 13.5, mz + 18);
      addWallSeg(mx - 13.5, mz + 18, mx - 13.5, mz + 26);

      /* Pared Este del Atrio (x = mx + 13.5) */
      addWallSeg(mx + 13.5, mz - 26, mx + 13.5, mz - 19);
      addArchHeader(mx + 13.5, mz - 19, mx + 13.5, mz - 13);
      addWallSeg(mx + 13.5, mz - 13, mx + 13.5, mz - 3);
      addArchHeader(mx + 13.5, mz - 3, mx + 13.5, mz + 3);
      addWallSeg(mx + 13.5, mz + 3, mx + 13.5, mz + 10);
      addArchHeader(mx + 13.5, mz + 10, mx + 13.5, mz + 18);
      addWallSeg(mx + 13.5, mz + 18, mx + 13.5, mz + 26);

      /* Separadores Sur/Norte en Ala Oeste (Salón / Piscina) y Ala Este (Comedor / Biblioteca) */
      addWallSeg(mx - 32, mz - 5.5, mx - 20.5, mz - 5.5);
      addArchHeader(mx - 20.5, mz - 5.5, mx - 13.5, mz - 5.5);
      addArchHeader(mx + 13.5, mz - 5.5, mx + 20.5, mz - 5.5);
      addWallSeg(mx + 20.5, mz - 5.5, mx + 32, mz - 5.5);

      /* Puerta monumental de SALIDA (Sur del Atrio) */
      B(3.8, 4.4, 0.3, 0x422416, mx, 0, mz - 25.62, false, false);
      B(4.3, 0.32, 0.42, 0xc9a84c, mx, 4.4, mz - 25.58, false, false);
      label('SALIDA', mx, 5.2, mz - 25.1, 0.55);

      /* === 1. GRAN ATRIO CENTRAL: ALFOMBRA REAL, COLUMNATA, FUENTE, ARAÑA Y ESCALINATA === */
      B(4.4, 0.05, 28.0, 0x8e1922, mx, 0.01, mz - 11.5, false, false);
      B(5.0, 0.04, 28.6, 0xc9a84c, mx, 0.005, mz - 11.5, false, false);
      /* 12 Columnas corintias gigantes (8.6m) */
      for (const cx_ of [-10.2, 10.2]) {
        for (const cz_ of [-21, -15, -9, -3, 3, 9]) {
          cyl(0.48, mh - 0.5, 0xfaf7f0, mx + cx_, 0.25, mz + cz_, true, 12);
          B(1.25, 0.36, 1.25, 0xffffff, mx + cx_, 0, mz + cz_, false, false);
          B(1.28, 0.34, 1.28, 0xc9a84c, mx + cx_, mh - 0.65, mz + cz_, false, false);
        }
      }
      /* Fuente interior iluminada en el corazón del Atrio */
      const waterGlowMat = markShared(new THREE.MeshLambertMaterial({ color: 0x26c6da, emissive: 0x006064 }));
      cyl(3.2, 0.65, 0xeae3d5, mx, 0, mz - 11.5, true, 16);
      const fWater = new THREE.Mesh(new THREE.CylinderGeometry(2.8, 2.8, 0.68, 16), waterGlowMat);
      fWater.position.set(mx, 0.36, mz - 11.5);
      INTERIORS_ROOT.add(fWater);
      cyl(0.55, 2.6, 0xfaf7f0, mx, 0.3, mz - 11.5, false, 12);
      cyl(1.4, 0.22, 0xc9a84c, mx, 2.1, mz - 11.5, false, 14);
      const statOrb = new THREE.Mesh(UNIT_SPH, M(0xd4af37));
      statOrb.scale.setScalar(0.58);
      statOrb.position.set(mx, 3.25, mz - 11.5);
      INTERIORS_ROOT.add(statOrb);

      /* Araña de cristal gigante de 3 niveles */
      const chanMat = markShared(new THREE.MeshLambertMaterial({ color: 0xfff5d6, emissive: 0x997c36 }));
      cyl(0.12, 2.1, 0xc9a84c, mx, mh - 2.1, mz - 11.5, false, 8);
      for (const [rad, yy, cnt] of [[2.6, mh - 2.3, 12], [1.8, mh - 2.9, 8], [1.0, mh - 3.45, 6]]) {
        cyl(rad, 0.18, 0xd4af37, mx, yy, mz - 11.5, false, 16);
        for (let k = 0; k < cnt; k++) {
          const ang = (k / cnt) * Math.PI * 2;
          const b = new THREE.Mesh(UNIT_SPH, chanMat);
          b.scale.setScalar(0.16);
          b.position.set(mx + Math.cos(ang) * (rad - 0.1), yy + 0.18, mz - 11.5 + Math.sin(ang) * (rad - 0.1));
          INTERIORS_ROOT.add(b);
        }
      }

      /* Escalinata Imperial Monumental (centro-norte del Atrio, deja pasillos de 7.5m a izquierda y derecha) */
      for (let st = 0; st < 8; st++) {
        B(8.4 - st * 0.25, 0.45, 0.85, 0xe8e0d2, mx, st * 0.45, mz + 2.2 + st * 0.68, st === 0);
        B(4.0, 0.04, 0.88, 0x8e1922, mx, (st + 1) * 0.45, mz + 2.2 + st * 0.68, false, false);
      }
      B(12.2, 0.45, 3.2, 0xe2d8c5, mx, 3.6, mz + 8.6, true);
      B(12.2, 0.16, 0.18, 0xc9a84c, mx, 4.75, mz + 7.1, false, false);
      for (let bx_ = -5.6; bx_ <= 5.65; bx_ += 0.9) {
        B(0.08, 1.0, 0.08, 0xc9a84c, mx + bx_, 3.75, mz + 7.1, false, false);
      }
      /* Pasarela elevada decorativa con retratos y cortinas hacia el Norte */
      B(4.8, 2.8, 0.18, 0xc9a84c, mx, 5.2, mz + 10.1, false, false);
      B(4.2, 2.2, 0.2, 0x1d3557, mx, 5.5, mz + 10.05, false, false);

      /* === 2. ALA SUROESTE: GRAN SALÓN, CHIMENEA, PIANO DE COLA Y CINE PRIVADO === */
      B(11.5, 0.05, 11.5, 0x264653, mx - 23.0, 0.01, mz - 16.5, false, false);
      B(10.5, 0.06, 10.5, 0x2a9d8f, mx - 23.0, 0.015, mz - 16.5, false, false);
      /* Gran chimenea de mármol con brasas encendidas */
      B(1.5, 3.6, 5.2, 0xdfd8cc, mx - 31.0, 0, mz - 16.5, true);
      B(1.75, 0.3, 5.6, 0xffffff, mx - 30.9, 3.6, mz - 16.5, false, false);
      B(0.9, 1.8, 3.0, 0x161212, mx - 30.6, 0.18, mz - 16.5, false, false);
      const emberMat = markShared(new THREE.MeshLambertMaterial({ color: 0xff6d00, emissive: 0xd84315 }));
      BmIn(0.45, 0.36, 2.0, emberMat, mx - 30.5, 0.25, mz - 16.5, false);
      B(0.18, 2.4, 3.4, 0xc9a84c, mx - 31.6, 4.3, mz - 16.5, false, false);
      B(0.2, 1.95, 2.9, 0x607d8b, mx - 31.56, 4.52, mz - 16.5, false, false);
      /* Gran sofá en U de terciopelo esmeralda + mesa de mármol y oro */
      B(7.2, 0.65, 1.6, 0x1b4d44, mx - 23.0, 0, mz - 21.5, true);
      B(7.2, 0.95, 0.36, 0x1b4d44, mx - 23.0, 0.65, mz - 22.15, false);
      B(1.6, 0.65, 6.2, 0x1b4d44, mx - 18.6, 0, mz - 17.5, true);
      B(0.36, 0.95, 6.2, 0x1b4d44, mx - 17.95, 0.65, mz - 17.5, false);
      B(3.4, 0.52, 2.0, 0x222831, mx - 23.4, 0, mz - 16.8, true);
      B(3.55, 0.1, 2.15, 0xc9a84c, mx - 23.4, 0.52, mz - 16.8, false);
      /* Piano de cola negro brillante + banqueta */
      B(2.4, 0.42, 3.2, 0x111318, mx - 28.0, 0.85, mz - 23.0, true);
      for (const [px, pz] of [[-1.0, -1.3], [1.0, -1.3], [0, 1.3]]) B(0.18, 0.85, 0.18, 0x111318, mx - 28.0 + px, 0, mz - 23.0 + pz, false);
      B(2.1, 0.12, 0.45, 0xfafafa, mx - 28.0, 1.02, mz - 21.25, false, false);
      const pianoLid = new THREE.Mesh(UNIT_BOX, M(0x161920));
      pianoLid.scale.set(2.3, 0.08, 2.8);
      pianoLid.position.set(mx - 28.2, 1.65, mz - 23.1);
      pianoLid.rotation.z = 0.42;
      INTERIORS_ROOT.add(pianoLid);
      B(1.4, 0.55, 0.6, 0x2c1b14, mx - 28.0, 0, mz - 20.3, true);
      /* Cine Privado en muro Norte del Salón (z = mz - 5.9) */
      const screenMat = markShared(new THREE.MeshLambertMaterial({ color: 0xdbeeff, emissive: 0x182b40 }));
      B(9.2, 4.4, 0.2, 0x12151c, mx - 26.2, 1.35, mz - 5.95, false, false);
      BmIn(8.4, 3.7, 0.14, screenMat, mx - 26.2, 1.7, mz - 6.08, false);
      for (const sx of [-30.9, -21.5]) B(0.65, 2.8, 0.65, 0x181c24, mx + sx, 0, mz - 6.3, true);
      for (const cx_ of [-29.0, -27.1, -25.2, -23.3]) {
        B(1.25, 0.62, 1.25, 0x7b1420, mx + cx_, 0, mz - 10.6, true);
        B(1.25, 1.0, 0.28, 0x7b1420, mx + cx_, 0.62, mz - 11.1, false);
      }

      /* === 3. ALA NOROESTE: PISCINA CLIMATIZADA INTERIOR, JACUZZI Y SPA === */
      /* Deck de mármol travertino + piscina gigante 10m x 17m */
      B(17.8, 0.04, 30.8, 0xd8d0c2, mx - 22.8, 0.005, mz + 10.2, false, false);
      /* Borde de mármol de la piscina */
      B(11.4, 0.32, 18.4, 0xf4f0e8, mx - 24.0, 0, mz + 7.2, false, false);
      BmIn(10.0, 0.28, 17.0, waterGlowMat, mx - 24.0, 0.06, mz + 7.2, true);
      /* Escalerita metálica y 4 reposeras de lujo + palmeras */
      for (const lz of [-0.5, 4.0, 8.5, 13.0]) {
        B(2.2, 0.42, 0.95, 0xfaf7f0, mx - 16.3, 0, mz + lz, true);
        B(0.55, 0.35, 0.9, 0x00acc1, mx - 15.5, 0.42, mz + lz, false);
      }
      /* Jacuzzi circular al fondo Norte del Spa */
      cyl(2.8, 0.85, 0xeae3d5, mx - 24.0, 0, mz + 21.5, true, 16);
      const jacWater = new THREE.Mesh(new THREE.CylinderGeometry(2.35, 2.35, 0.82, 16), waterGlowMat);
      jacWater.position.set(mx - 24.0, 0.45, mz + 21.5);
      INTERIORS_ROOT.add(jacWater);
      /* Fachada de sauna de cedro en muro Oeste */
      B(1.8, 3.6, 6.2, 0x8d5b34, mx - 30.8, 0, mz + 21.0, true);
      B(0.18, 2.6, 1.5, 0x90caf9, mx - 29.85, 0.3, mz + 21.0, false, false);
      plant(mx - 30.2, mz - 2.5);
      plant(mx - 30.2, mz + 15.5);
      plant(mx - 15.4, mz + 23.5);

      /* === 4. ALA SURESTE: SALÓN DE BANQUETES, BAR DE CÓCTELES Y BILLAR === */
      /* Mesa real de banquetes (10m) + 10 sillas + candelabros dorados */
      B(3.0, 0.92, 10.6, 0x4a2818, mx + 21.0, 0, mz - 16.5, true);
      B(1.1, 0.05, 10.2, 0x8e1922, mx + 21.0, 0.92, mz - 16.5, false, false);
      for (const cz_ of [-20.0, -18.2, -16.5, -14.8, -13.0]) {
        for (const s of [-1, 1]) {
          B(0.85, 0.55, 0.85, 0x5d1822, mx + 21.0 + s * 2.0, 0, mz + cz_, true);
          B(0.18, 0.9, 0.85, 0x5d1822, mx + 21.0 + s * 2.38, 0.55, mz + cz_, false);
        }
      }
      for (const cz_ of [-19.2, -16.5, -13.8]) {
        cyl(0.12, 0.65, 0xd4af37, mx + 21.0, 0.94, mz + cz_, false, 8);
        B(0.75, 0.08, 0.1, 0xd4af37, mx + 21.0, 1.48, mz + cz_, false, false);
      }
      /* Gran Bar de Mármol Negro y Oro + 5 banquetas + botellero */
      B(1.4, 1.2, 9.6, 0x1c222a, mx + 28.0, 0, mz - 16.5, true);
      B(1.7, 0.16, 9.9, 0xfaf5eb, mx + 28.0, 1.2, mz - 16.5, false);
      for (let bz_ = -20.0; bz_ <= -12.8; bz_ += 1.8) {
        cyl(0.32, 0.82, 0x4e342e, mx + 26.4, 0, mz + bz_, true, 10);
        cyl(0.38, 0.12, 0xc9a84c, mx + 26.4, 0.82, mz + bz_, false, 10);
      }
      B(0.8, 3.8, 9.4, 0x3b2316, mx + 31.2, 0, mz - 16.5, true);
      /* Mesa de Billar de lujo al sur del Salón de Banquetes */
      B(4.4, 0.85, 2.5, 0x4a2818, mx + 21.5, 0, mz - 23.4, true);
      B(3.9, 0.1, 2.0, 0x1b6b3a, mx + 21.5, 0.85, mz - 23.4, false, false);

      /* === 5. ALA NORESTE: BIBLIOTECA DE DOS PISOS Y GALERÍA DE ARTE === */
      /* Estanterías monumentales con cientos de libros instanciados */
      const books = [];
      const bookCols = [0x8e1922, 0x1b4965, 0x2d6a4f, 0x7f4f24, 0xc9a84c, 0x4a1942, 0x37474f];
      for (const bz_ of [-1.5, 4.5]) {
        B(1.1, 5.4, 5.2, 0x3e2214, mx + 31.0, 0, mz + bz_, true);
        for (let row = 0; row < 5; row++) {
          const ry = 0.55 + row * 0.95;
          for (let bk = -2.2; bk <= 2.25; bk += 0.34) {
            books.push({ x: mx + 30.35, y: ry, z: mz + bz_ + bk, sx: 0.36, sy: 0.52 + (Math.abs(bk * 7 + row) % 3) * 0.08, sz: 0.24, c: bookCols[((row * 5 + Math.round(bk * 3) + 20) % bookCols.length)] });
          }
        }
      }
      inst(UNIT_BOX_GROUND, books, null, false);
      /* Galería de arte con pedestales de esculturas y cuadros iluminados */
      for (const [gx, gz, col] of [
        [mx + 22.0, mz + 0.5, 0xd4af37],
        [mx + 22.0, mz + 6.5, 0xe0e6ed],
        [mx + 27.0, mz + 11.5, 0x00e5ff]
      ]) {
        B(1.3, 1.35, 1.3, 0xfaf7f0, gx, 0, gz, true);
        B(1.45, 0.14, 1.45, 0xc9a84c, gx, 1.35, gz, false);
        const sc = new THREE.Mesh(UNIT_SPH, M(col));
        sc.scale.set(0.45, 0.62, 0.45);
        sc.position.set(gx, 2.05, gz);
        INTERIORS_ROOT.add(sc);
      }
      /* Cuadros en muro separador de la galería */
      for (const px of [23.0, 28.5]) {
        B(3.2, 2.2, 0.16, 0xc9a84c, mx + px, 2.5, mz - 5.1, false, false);
        B(2.7, 1.7, 0.2, pick([0xc62828, 0x1565c0, 0x2e7d32, 0x6a1b9a]), mx + px, 2.75, mz - 5.08, false, false);
      }

      /* === 6. ALA NORTE: SUITE PRINCIPAL, DESPACHO Y BÓVEDA DEL SUPERAUTO === */
      /* Suite Principal (Norte-Oeste del ala Norte) */
      B(6.6, 0.05, 7.6, 0x4a192c, mx - 8.5, 0.01, mz + 19.8, false, false);
      B(3.6, 0.72, 4.2, 0x4e2d1d, mx - 8.5, 0, mz + 21.0, true);
      B(3.3, 0.36, 3.8, 0xfaf5eb, mx - 8.5, 0.72, mz + 21.0, false);
      B(3.1, 0.28, 0.85, 0xd4af37, mx - 8.5, 1.08, mz + 22.3, false);
      for (const [px, pz] of [[-1.7, -2.0], [1.7, -2.0], [-1.7, 2.0], [1.7, 2.0]]) {
        cyl(0.1, 3.6, 0xc9a84c, mx - 8.5 + px, 0.7, mz + 21.0 + pz, false, 8);
      }
      B(3.7, 0.18, 4.3, 0x6d141d, mx - 8.5, 4.25, mz + 21.0, false, false);

      /* Despacho del Magnate + vitrinas de lingotes (Norte-Este del ala Norte) */
      B(5.2, 0.9, 2.0, 0x3e2214, mx + 22.0, 0, mz + 20.5, true);
      B(1.4, 0.65, 1.2, 0x161a20, mx + 22.0, 0, mz + 22.4, true);
      B(1.4, 1.05, 0.28, 0x161a20, mx + 22.0, 0.65, mz + 22.9, false);
      /* Vitrinas con lingotes de oro */
      for (const gx of [-5.2, 5.2]) {
        B(2.2, 1.05, 1.2, 0x1e242c, mx + gx, 0, mz + 24.0, true);
        B(1.6, 0.28, 0.65, 0xffd54f, mx + gx, 1.1, mz + 24.0, false, false);
      }
      /* Puerta blindada circular de bóveda en muro Norte central */
      for (const [rad, thick, col, zOff] of [
        [2.4, 0.42, 0x37474f, 25.45],
        [1.85, 0.48, 0x546e7a, 25.35],
        [0.52, 0.6, 0xc9a84c, 25.25]
      ]) {
        const vd = new THREE.Mesh(new THREE.CylinderGeometry(rad, rad, thick, 20), M(col));
        vd.rotation.x = Math.PI / 2;
        vd.position.set(mx, 2.8, mz + zOff);
        INTERIORS_ROOT.add(vd);
      }

      /* ===== SANTUARIO CENTRAL DE LA LLAVE DEL SUPERAUTO ELÉCTRICO (mx, mz + 18.5) ===== */
      const kx = mx, kz = mz + 18.5;
      /* Estrado circular escalonado de mármol negro y oro */
      cyl(4.2, 0.18, 0x1b2028, kx, 0, kz, false, 20);
      cyl(3.2, 0.34, 0x262d38, kx, 0, kz, false, 20);
      cyl(3.28, 0.06, 0xc9a84c, kx, 0.34, kz, false, 20);
      /* 4 pilares de energía cian enmarcando el pedestal */
      const beamGlowMat = markShared(new THREE.MeshBasicMaterial({ color: 0x00e5ff, transparent: true, opacity: 0.72 }));
      for (const [dx, dz] of [[-2.1, -2.1], [2.1, -2.1], [-2.1, 2.1], [2.1, 2.1]]) {
        B(0.45, 0.6, 0.45, 0x181d24, kx + dx, 0.34, kz + dz, false);
        BmIn(0.12, 3.2, 0.12, beamGlowMat, kx + dx, 0.94, kz + dz, false);
        B(0.45, 0.2, 0.45, 0xc9a84c, kx + dx, 4.14, kz + dz, false);
      }
      /* Pedestal central de mármol y terciopelo */
      B(1.4, 1.15, 1.4, 0x1a2028, kx, 0.34, kz, true);
      B(1.56, 0.16, 1.56, 0xd4af37, kx, 1.49, kz, false);
      B(1.05, 0.1, 1.05, 0x8e1922, kx, 1.65, kz, false);

      /* Modelo 3D animado de la LLAVE DEL SUPERAUTO ELÉCTRICO */
      const keyGroup = new THREE.Group();
      keyGroup.position.set(kx, 2.15, kz);
      const fobBody = new THREE.Mesh(UNIT_BOX, M(0x181d24));
      fobBody.scale.set(0.32, 0.14, 0.6);
      keyGroup.add(fobBody);
      const fobTrim = new THREE.Mesh(UNIT_BOX, M(0xd4af37));
      fobTrim.scale.set(0.36, 0.06, 0.64);
      keyGroup.add(fobTrim);
      const fobGlowMat = markShared(new THREE.MeshBasicMaterial({ color: 0x00e5ff }));
      const fobCore = new THREE.Mesh(UNIT_BOX, fobGlowMat);
      fobCore.scale.set(0.16, 0.17, 0.28);
      fobCore.position.z = 0.05;
      keyGroup.add(fobCore);
      const keyBlade = new THREE.Mesh(UNIT_BOX, M(0xe0e6eb));
      keyBlade.scale.set(0.09, 0.05, 0.4);
      keyBlade.position.z = 0.46;
      keyGroup.add(keyBlade);
      const haloRing = new THREE.Mesh(
        new THREE.TorusGeometry(0.55, 0.04, 8, 28),
        markShared(new THREE.MeshBasicMaterial({ color: 0x00e5ff, transparent: true, opacity: 0.85 }))
      );
      haloRing.rotation.x = Math.PI / 2;
      keyGroup.add(haloRing);
      INTERIORS_ROOT.add(keyGroup);

      const keyLabel = label('🔑 LLAVE SUPERAUTO ELÉCTRICO', kx, 3.35, kz, 0.6, INTERIORS_ROOT);
      const keyLight = new THREE.PointLight(0x00e5ff, 1.9, 16);
      keyLight.position.set(kx, 3.0, kz);
      keyLight.castShadow = false;
      keyLight.visible = false;
      INTERIORS_ROOT.add(keyLight);

      /* 4 luces interiores dedicadas para cubrir las 6 alas del palacio TARDIS (apagadas afuera) */
      for (const [lx, ly, lz, col, inten, dist] of [
        [mx - 22, 7.2, mz - 14, 0xffe8c2, 0.9, 44],
        [mx - 22, 7.2, mz + 10, 0xb8f4ff, 0.95, 44],
        [mx + 22, 7.2, mz - 14, 0xffe4b8, 0.9, 44],
        [mx + 22, 7.2, mz + 10, 0xffecc8, 0.9, 44]
      ]) {
        const ml = new THREE.PointLight(col, inten, dist);
        ml.position.set(lx, ly, lz);
        ml.castShadow = false;
        ml.visible = false;
        INTERIORS_ROOT.add(ml);
        mansionStateRefs.interiorLights.push(ml);
      }

      /* Carteles sutiles orientativos en las alas */
      label('🎬 SALÓN Y CINE', mx - 22, 5.2, mz - 16, 0.5, INTERIORS_ROOT);
      label('🏊 PISCINA Y SPA', mx - 22, 5.2, mz + 7, 0.5, INTERIORS_ROOT);
      label('🍸 BAR Y BANQUETES', mx + 22, 5.2, mz - 16, 0.5, INTERIORS_ROOT);
      label('📚 BIBLIOTECA Y GALERÍA', mx + 22, 5.2, mz + 4, 0.5, INTERIORS_ROOT);

      mansionStateRefs.keyMesh = keyGroup;
      mansionStateRefs.keyLabel = keyLabel;
      mansionStateRefs.keyLight = keyLight;
      mansionStateRefs.keyPos = { x: kx, z: kz };
    }
  }
  _curRoot = WORLD_ROOT;
  _batching = false;
  flushBoxBatches();

  GameState.hooks = GameState.hooks || {};
  GameState.hooks.syncMansion = syncMansionVisuals;

  /* Linterna SpotLight anclada a posición/orientación del jugador (castShadow=false, apagada por defecto) */
  const lintLight = new THREE.SpotLight(0xfff3d0, 2.6, 36, Math.PI / 6, 0.45);
  lintLight.castShadow = false;
  lintLight.visible = false;
  S.add(lintLight, lintLight.target);
  worldRefs.lintLight = lintLight;

  registerResetHandler(() => {
    if (worldRefs.lintLight) worldRefs.lintLight.visible = false;
    setStadiumLights(false);
    setMansionInteriorLights(false);
    const gates = GameState.world.gates;
    for (let i = 0; i < gates.length; i++) {
      const g = gates[i];
      g.ang = 0;
      g.omega = 0;
      g.wasOpen = false;
      g.sndCd = 0;
      if (g.pivot) g.pivot.rotation.y = 0;
    }
    if (worldRefs.mansion && worldRefs.mansion.evGateLedMat) {
      worldRefs.mansion.evGateLedMat.color.setHex(0xff3d00);
    }
    syncMansionVisuals();
  });

  syncMansionVisuals();

  /* Radios del mundo */
  for (const q of world.radQueue) addRadioProp(q.x, q.y, q.z, 0);
  addRadioProp(-16, 0.9, -67, 0);

  /* Graffitis, Feria, Cielo y Cerros */
  buildGraffitis();
  buildFeria();
  buildSkyAndHills();
  _labelsTrack = false;
  skyU();

  onGraphicsApply(pf => {
    if (worldRefs.skyDome) worldRefs.skyDome.visible = !pf;
    if (worldRefs.graffitiMesh) worldRefs.graffitiMesh.visible = !pf;
    if (worldRefs.clutterMesh) worldRefs.clutterMesh.visible = !pf;
    for (const c of worldRefs.cls) c.visible = !pf;
    if (worldRefs.st && pf) worldRefs.st.visible = false;
    if (pf) for (const l of worldRefs.dealershipLights) l.visible = false;
  });
}

export function updateWorld(dt) {
  const { G, time, W, P, LIGHT, runtime, world } = GameState;
  const PI = Math.PI;
  const a = (time.T - 6) / 12 * PI;
  const s = Math.sin(a);
  const d = Math.max(0, s);
  const k = Math.min(1, d * 3);
  const wc = W.cl || 0;
  const wind = W.w || 0;
  const isOut = G.inside < 0;

  if (worldRefs.skyDome && worldRefs.skyDome.visible) {
    worldRefs.skyDome.position.copy(Cam.position);
  }

  const perfOn = !!GameState.O.perf;

  /* Luces dinámicas: solo visibles cuando aportan */
  const lintOn_ = !!(LIGHT.on && ownsFlashlight());
  const plVis = isOut && (plight.intensity > 0.02 || lintOn_);
  if (plight.visible !== plVis) plight.visible = plVis;
  {
    const dl = worldRefs.dealershipLights;
    const dxD = P.x - DX, dzD = P.z - DZ;
    const showDeal = isOut && !perfOn && (dxD * dxD + dzD * dzD < 68 * 68);
    for (let i = 0; i < dl.length; i++) if (dl[i].visible !== showDeal) dl[i].visible = showDeal;
  }

  /* Carteles 3D: distancia + frustum cada 4 frames */
  if ((_worldFrame++ & 3) === 0 && isOut) {
    const lbs = worldRefs.labels;
    const ds = perfOn ? 0.55 : 1;
    for (let i = 0; i < lbs.length; i++) {
      const l = lbs[i];
      const dx = l.x - P.x, dz = l.z - P.z;
      const md = l.maxDist * ds;
      const vis = dx * dx + dz * dz < md * md && FrustumCull.intersects(l.x, l.sprite.position.y, l.z, 8);
      if (l.sprite.visible !== vis) l.sprite.visible = vis;
    }
  }
  if (!perfOn && worldRefs.cloudMat) {
    for (let i = 0; i < worldRefs.cls.length; i++) {
      const m = worldRefs.cls[i];
      m.position.x += dt * (1.5 + 9 * wind);
      if (m.position.x > 300) m.position.x = -300;
    }
    worldRefs.cloudMat.opacity = Math.min(1, (0.15 + 0.55 * k) * (1 + wc * 1.3));
    worldRefs.cloudMat.color.setScalar(1 - 0.5 * wc);
  }

  const skyDist = Math.min(270, (Cam.far || 270) * 0.88);
  SCRATCH.dv.set(Math.cos(a) * 90, s * 100, 35).normalize();

  if (worldRefs.sn) {
    worldRefs.sn.position.copy(Cam.position).addScaledVector(SCRATCH.dv, skyDist);
    worldRefs.sn.material.opacity = Math.min(1, d * 4) * (1 - wc * 0.75);
    worldRefs.sn.visible = isOut && worldRefs.sn.material.opacity > 0.01;
  }
  if (worldRefs.moon) {
    worldRefs.moon.position.copy(Cam.position).addScaledVector(SCRATCH.dv, -skyDist);
    const moonElev = -SCRATCH.dv.y;
    const moonOp = Math.min(1, Math.max(0, (moonElev + 0.08) * 3.5)) * (1 - k * 0.85) * (1 - wc * 0.85);
    worldRefs.moon.material.opacity = moonOp;
    worldRefs.moon.visible = isOut && moonOp > 0.01;
  }
  if (worldRefs.st && !perfOn) {
    worldRefs.st.position.copy(Cam.position);
    const stScale = Math.min(1, ((Cam.far || 290) * 0.86) / 290);
    worldRefs.st.scale.setScalar(stScale);
    const stOp = (1 - k) * (1 - wc) * (isOut ? 1 : 0);
    worldRefs.st.material.opacity = stOp;
    worldRefs.st.visible = stOp > 0.01;
  }

  /* Linterna SpotLight */
  if (worldRefs.lintLight) {
    const lintOn = !!(LIGHT.on && ownsFlashlight());
    worldRefs.lintLight.visible = lintOn;
    if (lintOn) {
      const ang = P.veh ? P.veh.a : P.a;
      const fx = Math.sin(ang);
      const fz = Math.cos(ang);
      worldRefs.lintLight.position.set(P.x + fx * 0.35, P.y + 1.55 * PERSON_SCALE, P.z + fz * 0.35);
      worldRefs.lintLight.target.position.set(P.x + fx * 14, P.y + 0.85 * PERSON_SCALE, P.z + fz * 14);
      worldRefs.lintLight.target.updateMatrixWorld();
    }
  }

  /* Rotación suave de la estrella de la concesionaria Mercedes */
  if (isOut && !perfOn && worldRefs.dealershipStar) {
    const dxS = P.x - DX, dzS = P.z - DZ;
    if (dxS * dxS + dzS * dzS < 100 * 100) {
      worldRefs.dealershipStar.rotation.y += dt * 0.48;
    }
  }

  /* Animación de la llave del superauto eléctrico dentro de la mansión */
  if (G.inside === 6 && worldRefs.mansion && worldRefs.mansion.keyMesh && worldRefs.mansion.keyMesh.visible) {
    const km = worldRefs.mansion.keyMesh;
    const t = time.last * 0.0025;
    km.rotation.y = t;
    km.position.y = 2.15 + Math.sin(t * 1.4) * 0.12;
  }

  /* Feria horarios */
  const on = fAct();
  if (on !== !!runtime.fOn) fSet(on);
  if (on && runtime.fNote !== time.dayN && time.T >= 8.02) {
    runtime.fNote = time.dayN;
    _sms('Vecinos de Casabó', '🛍 Hoy hay feria en la plaza: ropa, comida y cosas usadas a precios bajos. Abierta de 8 a 14 hs.');
  }
  if (runtime.fOn) {
    const t = time.last * 0.001;
    const fs = world.fs;
    const maxFeriaD2 = perfOn ? 60 * 60 : 95 * 95;
    for (let i = 0; i < fs.length; i++) {
      const s = fs[i];
      const dxF = P.x - s.fx, dzF = P.z - s.fz;
      const dSqF = dxF * dxF + dzF * dzF;
      const visF = isOut && dSqF < maxFeriaD2;
      if (s.npc.visible !== visF) s.npc.visible = visF;
      if (dSqF < 196) {
        s.npc.rotation.y = s.by + Math.sin(t + i) * 0.15;
        s.npc.arms[1].rotation.x = -1.2 * Math.max(0, Math.sin(t * 2 + i));
        if (s.npc.rig?.bones?.lowerArmR) s.npc.rig.bones.lowerArmR.rotation.x = -0.35;
      }
    }
  }
}
