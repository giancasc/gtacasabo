/* ===== src/weather.js — Clima dinámico, lluvia, viento, relámpagos y niebla ===== */
import { GameState, $, registerResetHandler } from './state.js';
import { S, Cam, WORLD_ROOT, sun, hemi, sk } from './graphics.js';
import { worldRefs, updateSkyDomeWeather } from './world.js';

export const TG = {
  sol:      { cl: 0,   rn: 0,   w: 0.15, fg: 0 },
  nublado:  { cl: 0.6, rn: 0,   w: 0.25, fg: 0.1 },
  lluvia:   { cl: 0.8, rn: 0.7, w: 0.3,  fg: 0.25 },
  tormenta: { cl: 1,   rn: 1,   w: 0.6,  fg: 0.3 },
  viento:   { cl: 0.3, rn: 0,   w: 1,    fg: 0 },
  niebla:   { cl: 0.5, rn: 0,   w: 0.05, fg: 0.85 }
};

export const IC = {
  sol:      '☀️ Soleado',
  nublado:  '☁️ Nublado',
  lluvia:   '🌧️ Lluvia',
  tormenta: '⛈️ Tormenta eléctrica',
  viento:   '💨 Vientos fuertes',
  niebla:   '🌫️ Niebla'
};

export function pickW() {
  const cur = GameState.W.ty;
  let t;
  do {
    const r = Math.random();
    t = r < 0.28 ? 'sol' : r < 0.5 ? 'nublado' : r < 0.68 ? 'lluvia' : r < 0.78 ? 'tormenta' : r < 0.9 ? 'viento' : 'niebla';
  } while (t === cur);
  return t;
}

const NR = 700, NL = 140;
let rp, rl, rgGeo, rm;
let lp_, ll, lgGeo, lm;
let bolt;
let ltE = null;
const gray = new THREE.Color();
let fT = 0;
let _lastLtOp = -1;
let _lastRoadShade = -1;
let _lastRoadMeshRef = null;

let _say = () => {};
let _onThunder = () => {};

export function initWeather(deps = {}) {
  _say = deps.say || (() => {});
  _onThunder = deps.onThunder || (() => {});
  ltE = $('lt');

  const rn = Math.random;
  rp = new Float32Array(NR * 6);
  rl = [];
  rgGeo = new THREE.BufferGeometry();
  rgGeo.setAttribute('position', new THREE.BufferAttribute(rp, 3));
  for (let i = 0; i < NR; i++) rl.push({ x: rn() * 60 - 30, y: rn() * 26, z: rn() * 60 - 30, s: 0.8 + rn() * 0.4 });
  rm = new THREE.LineSegments(rgGeo, new THREE.LineBasicMaterial({ color: 0xb9d2ee, transparent: true, opacity: 0.45, fog: false, depthWrite: false }));
  rm.frustumCulled = false;
  rm.visible = false;
  WORLD_ROOT.add(rm);

  lp_ = new Float32Array(NL * 3);
  ll = [];
  lgGeo = new THREE.BufferGeometry();
  lgGeo.setAttribute('position', new THREE.BufferAttribute(lp_, 3));
  for (let i = 0; i < NL; i++) ll.push({ x: rn() * 60 - 30, y: rn() * 10, z: rn() * 60 - 30, p: rn() * 6 });
  lm = new THREE.Points(lgGeo, new THREE.PointsMaterial({ color: 0xc8b58a, size: 3, sizeAttenuation: false, transparent: true, opacity: 0.8, fog: false, depthWrite: false }));
  lm.frustumCulled = false;
  lm.visible = false;
  WORLD_ROOT.add(lm);

  bolt = new THREE.Line(
    new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(33), 3)),
    new THREE.LineBasicMaterial({ color: 0xffffff, fog: false })
  );
  bolt.frustumCulled = false;
  bolt.visible = false;
  WORLD_ROOT.add(bolt);

  registerResetHandler(() => {
    GameState.W.fl = 0;
    if (ltE) ltE.style.opacity = 0;
    if (bolt) bolt.visible = false;
  });
}

export function updateWeather(dt) {
  const { G, W, time } = GameState;
  const rn = Math.random, PI = Math.PI;

  W.tt -= dt;
  if (W.tt <= 0) {
    W.tt = 70 + rn() * 110;
    W.ty = pickW();
    if (!G.paused) _say(IC[W.ty]);
  }
  const g = TG[W.ty] || TG.sol;
  const k = Math.min(1, dt * 0.25);
  W.cl += (g.cl - W.cl) * k;
  W.rn += (g.rn - W.rn) * k;
  W.w += (g.w - W.w) * k;
  W.fg += (g.fg - W.fg) * k;

  if (W.ty === 'tormenta' && W.rn > 0.6) {
    W.lt -= dt;
    if (W.lt <= 0) {
      W.lt = 3 + rn() * 9;
      W.fl = 1;
      _onThunder(0.4 + rn() * 2.4);
      const a = rn() * 6.28, d = 80 + rn() * 70;
      const bp = bolt.geometry.attributes.position;
      let bx = Cam.position.x + Math.cos(a) * d;
      let bz = Cam.position.z + Math.sin(a) * d;
      for (let i = 0; i < 11; i++) {
        bp.setXYZ(i, bx, 130 - i * 13, bz);
        bx += (rn() - 0.5) * 14;
        bz += (rn() - 0.5) * 14;
      }
      bp.needsUpdate = true;
    }
  }
  W.fl = Math.max(0, W.fl - dt * 3.2);

  const perf = !!GameState.O.perf;
  const day = Math.min(1, Math.max(0, Math.sin((time.T - 6) / 12 * PI)) * 3);
  gray.setRGB(0.5, 0.53, 0.58).multiplyScalar(0.12 + 0.88 * day);
  sk.lerp(gray, Math.min(0.85, W.cl * 0.65 + W.fg * 0.4));
  if (G.inside === 10) {
    S.fog.color.setHex(0x0a0d12);
    S.fog.near = 12;
    S.fog.far = 58;
  } else {
    S.fog.color.copy(sk);
    S.fog.far = Cam.far * 0.78 * (1 - 0.65 * W.fg - 0.15 * W.rn);
    S.fog.near = Math.max(2, Cam.far * 0.18 * (1 - 0.85 * W.fg));
  }
  if (worldRefs.skyDome && worldRefs.skyDome.visible) {
    updateSkyDomeWeather(W.cl, W.fg, G.inside < 0 ? W.fl : 0);
  }

  if (G.inside < 0) {
    sun.intensity *= 1 - 0.65 * W.cl;
    hemi.intensity = hemi.intensity * (1 - 0.15 * W.cl) + W.fl * 2.2 * Math.PI;
  }
  const roadShade = 1 - 0.36 * W.rn;
  const roadChanged = worldRefs.road !== _lastRoadMeshRef;
  if (worldRefs.road && (roadChanged || Math.abs(roadShade - _lastRoadShade) > 0.005)) {
    _lastRoadShade = roadShade;
    _lastRoadMeshRef = worldRefs.road;
    const rMat = worldRefs.road.material;
    if (rMat) {
      rMat.color.setScalar(roadShade);
      if (rMat.specular) {
        rMat.specular.setRGB(0.09 + 0.42 * W.rn, 0.10 + 0.46 * W.rn, 0.12 + 0.52 * W.rn);
        rMat.shininess = 12 + 68 * W.rn;
      }
    }
    const swShade = 1 - 0.24 * W.rn;
    if (worldRefs.sidewalkTile && worldRefs.sidewalkTile.material) {
      const stMat = worldRefs.sidewalkTile.material;
      stMat.color.setScalar(swShade);
      if (stMat.specular) {
        stMat.specular.setRGB(0.08 + 0.28 * W.rn, 0.09 + 0.30 * W.rn, 0.10 + 0.33 * W.rn);
        stMat.shininess = 10 + 46 * W.rn;
      }
    }
    if (worldRefs.sidewalkCurb && worldRefs.sidewalkCurb.material) {
      const scMat = worldRefs.sidewalkCurb.material;
      scMat.color.setScalar(swShade);
      if (scMat.specular) {
        scMat.specular.setRGB(0.07 + 0.22 * W.rn, 0.08 + 0.24 * W.rn, 0.09 + 0.26 * W.rn);
        scMat.shininess = 8 + 38 * W.rn;
      }
    }
  }

  const out = G.inside < 0;
  const ltOp = W.fl > 0.05 && out ? W.fl * 0.55 : 0;
  if (ltE && Math.abs(ltOp - _lastLtOp) > 0.005) {
    _lastLtOp = ltOp;
    ltE.style.opacity = ltOp;
  }
  bolt.visible = W.fl > 0.4 && out;

  const cp = Cam.position;
  rm.visible = W.rn > 0.05 && out;
  lm.visible = W.w > 0.45 && out;

  if (rm.visible) {
    rm.material.opacity = 0.15 + 0.35 * W.rn;
    const sx = W.w * 0.5;
    const n = Math.min(NR, Math.ceil(NR * W.rn * (perf ? 0.32 : 1)));
    rgGeo.setDrawRange(0, n * 2);
    for (let i = 0; i < n; i++) {
      const d = rl[i];
      d.y -= dt * (24 + 8 * d.s);
      d.x += dt * W.w * 5;
      if (d.y < 0) { d.y += 26; d.x = rn() * 60 - 30; d.z = rn() * 60 - 30; }
      const o = i * 6;
      rp[o] = cp.x + d.x; rp[o + 1] = cp.y - 8 + d.y; rp[o + 2] = cp.z + d.z;
      rp[o + 3] = rp[o] - sx; rp[o + 4] = rp[o + 1] - 1; rp[o + 5] = rp[o + 2] - sx * 0.4;
    }
    rgGeo.attributes.position.needsUpdate = true;
  }

  if (lm.visible) {
    fT += dt;
    const nLeaves = perf ? Math.ceil(NL * 0.35) : NL;
    lgGeo.setDrawRange(0, nLeaves);
    for (let i = 0; i < nLeaves; i++) {
      const d = ll[i];
      d.x += dt * W.w * 16;
      d.z += dt * W.w * 5;
      d.y += Math.sin(fT * 2 + d.p) * dt * 1.5;
      if (d.x > 30) { d.x -= 60; d.z = rn() * 60 - 30; }
      if (d.y < 0) d.y = 8;
      if (d.y > 12) d.y = 2;
      lp_[i * 3] = cp.x + d.x; lp_[i * 3 + 1] = cp.y - 6 + d.y; lp_[i * 3 + 2] = cp.z + d.z;
    }
    lgGeo.attributes.position.needsUpdate = true;
    if (!perf && W.w > 0.8) {
      Cam.position.x += Math.sin(fT * 3) * 0.03 * W.w;
      Cam.position.y += Math.sin(fT * 4.1) * 0.02 * W.w;
    }
  }
}
