/* ===== src/entities/fx.js — Pools de VFX: dinero, trazadoras, fogonazo, humo, chispas, sangre y fuegos artificiales ===== */
import { GameState, PERSON_SCALE, SCRATCH, cl, pick, rnd } from '../state.js';
import { M, S, UNIT_BOX, UNIT_TRACER, W2, WORLD_ROOT, markShared, rg, tracerMat } from '../graphics.js';
import { onSlab } from '../world.js';
import { entCtx } from './shared.js';

const cashPool = [];
export function cash(x, z, v) {
  let m = cashPool.pop();
  if (!m) {
    m = new THREE.Mesh(UNIT_BOX, M(0x66bb6a));
    m.scale.set(0.6, 0.1, 0.3);
    WORLD_ROOT.add(m);
  }
  m.position.set(x, onSlab(x, z) + 0.7, z);
  m.visible = true;
  GameState.world.cashes.push({ m, x, z, v });
}
export function releaseCash(m) {
  m.visible = false;
  cashPool.push(m);
}

const tracerPool = [];
export function spawnTracer(x, y, z, yaw, len, life = 0.07) {
  let m = tracerPool.pop();
  if (!m) {
    m = new THREE.Mesh(UNIT_TRACER, tracerMat);
    S.add(m);
  }
  m.scale.z = len;
  m.position.set(x, y, z);
  m.rotation.y = yaw;
  m.visible = true;
  GameState.world.TR.push({ m, t: life });
}
export function releaseTracer(m) {
  m.visible = false;
  tracerPool.push(m);
}

/* Texturas radiales compartidas (ítem 4.3) */
const smokeTex = markShared(rg('rgba(255,255,255,0.88)', 'rgba(255,255,255,0)'));
const glowTex = markShared(rg('rgba(255,255,255,1)', 'rgba(255,255,255,0)'));

/* Fogonazo de disparo reutilizable */
export const muzzleSprite = new THREE.Sprite(
  markShared(new THREE.SpriteMaterial({
    map: glowTex,
    color: 0xffe066,
    transparent: true,
    opacity: 0.95,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  }))
);
muzzleSprite.visible = false;
S.add(muzzleSprite);
export const _muzzlePos = new THREE.Vector3();

export function getWeaponMuzzleWorldPos(outVec, fallbackFx = 0, fallbackFz = 1) {
  const { P, runtime } = GameState;
  const pm = runtime.pm;
  if (pm && pm.gun && pm.gunSlots && P.cur) {
    const slot = pm.gunSlots[P.cur];
    const tip = slot && slot.userData ? slot.userData.muzzleTip : null;
    if (tip) {
      pm.updateMatrixWorld(true);
      tip.getWorldPosition(outVec);
      return outVec;
    }
  }
  outVec.set(P.x + fallbackFx * 0.8, P.y + 1.25 * PERSON_SCALE, P.z + fallbackFz * 0.8);
  return outVec;
}

/* Humo con textura radial rg() (ring buffer + dirty flag ítem 2.5 & 4.3) */
export const SM = new Float32Array(240);
export const SL = new Float32Array(80);
export const smg = new THREE.BufferGeometry();
smg.setAttribute('position', new THREE.BufferAttribute(SM, 3));
export const smp = new THREE.Points(smg, new THREE.PointsMaterial({
  map: smokeTex,
  color: 0xd6d6d6,
  size: 1.15,
  transparent: true,
  opacity: 0.55,
  depthWrite: false
}));
smp.frustumCulled = false;
smp.visible = false;
W2.add(smp);
let sk2 = 0;

export function puff(g) {
  if (GameState.O.perf) return;
  const i = sk2++ % 80;
  SM[i * 3] = g.position.x;
  SM[i * 3 + 1] = g.position.y + 1.8 * PERSON_SCALE;
  SM[i * 3 + 2] = g.position.z;
  SL[i] = 2;
  entCtx.smokeHadActive = true;
  smp.visible = true;
}

/* Pool de partículas de chispas / impactos / derrapes (ítem 4.3) */
export const MAX_SPARKS = 160;
export const NPC_CRASH_SPARK_COL = 0xff1818;
export const SP_POS = new Float32Array(MAX_SPARKS * 3);
const SP_COL = new Float32Array(MAX_SPARKS * 3);
export const SP_VEL = new Float32Array(MAX_SPARKS * 3);
export const SP_LIFE = new Float32Array(MAX_SPARKS);
for (let i = 0; i < MAX_SPARKS; i++) SP_POS[i * 3 + 1] = -90;
export const spGeo = new THREE.BufferGeometry();
spGeo.setAttribute('position', new THREE.BufferAttribute(SP_POS, 3));
spGeo.setAttribute('color', new THREE.BufferAttribute(SP_COL, 3));
export const spPts = new THREE.Points(spGeo, new THREE.PointsMaterial({
  map: glowTex,
  size: 0.65,
  vertexColors: true,
  transparent: true,
  opacity: 0.9,
  depthWrite: false,
  blending: THREE.AdditiveBlending
}));
spPts.frustumCulled = false;
spPts.visible = false;
S.add(spPts);
let spHead = 0;

/* Pool dedicado de partículas rojas opacas (NormalBlending) para choques contra NPCs */
export const MAX_RED_FX = 180;
export const RED_POS = new Float32Array(MAX_RED_FX * 3);
const RED_COL = new Float32Array(MAX_RED_FX * 3);
export const RED_VEL = new Float32Array(MAX_RED_FX * 3);
export const RED_LIFE = new Float32Array(MAX_RED_FX);
for (let i = 0; i < MAX_RED_FX; i++) RED_POS[i * 3 + 1] = -90;
const redDropTex = (() => {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const rad = g.createRadialGradient(32, 32, 0, 32, 32, 30);
  rad.addColorStop(0, 'rgba(255,255,255,1)');
  rad.addColorStop(0.58, 'rgba(255,255,255,0.96)');
  rad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = rad;
  g.fillRect(0, 0, 64, 64);
  return markShared(new THREE.CanvasTexture(c));
})();
export const redGeo = new THREE.BufferGeometry();
redGeo.setAttribute('position', new THREE.BufferAttribute(RED_POS, 3));
redGeo.setAttribute('color', new THREE.BufferAttribute(RED_COL, 3));
export const redPts = new THREE.Points(redGeo, new THREE.PointsMaterial({
  map: redDropTex,
  size: 0.22,
  vertexColors: true,
  transparent: true,
  opacity: 0.96,
  depthWrite: false,
  blending: THREE.NormalBlending
}));
redPts.frustumCulled = false;
redPts.visible = false;
S.add(redPts);
let redHead = 0;

function spawnRedImpact(x, y, z, count = 16) {
  const raw = GameState.O.perf ? Math.max(4, count >> 1) : count;
  const n = cl(raw | 0, 4, 36);
  for (let k = 0; k < n; k++) {
    const i = redHead++ % MAX_RED_FX;
    const o = i * 3;
    RED_POS[o] = x + rnd(-0.28, 0.28);
    RED_POS[o + 1] = y + rnd(0.05, 0.42);
    RED_POS[o + 2] = z + rnd(-0.28, 0.28);
    const ang = rnd(0, 6.28);
    const spd = rnd(2.2, 8.4);
    RED_VEL[o] = Math.cos(ang) * spd;
    RED_VEL[o + 1] = rnd(2.6, 6.6);
    RED_VEL[o + 2] = Math.sin(ang) * spd;
    SCRATCH.col.setHex(pick([0xd50000, 0xb00000, 0xff0808, 0x990000])).convertSRGBToLinear();
    RED_COL[o] = SCRATCH.col.r;
    RED_COL[o + 1] = SCRATCH.col.g;
    RED_COL[o + 2] = SCRATCH.col.b;
    RED_LIFE[i] = rnd(0.38, 0.75);
  }
  redGeo.attributes.color.needsUpdate = true;
  entCtx.redHadActive = true;
  redPts.visible = true;
}

export function spawnDirectionalBlood(x, y, z, count = 14, fx = 0, fy = 0, fz = 1) {
  const raw = GameState.O.perf ? Math.max(4, count >> 1) : count;
  const n = cl(raw | 0, 4, 32);
  for (let k = 0; k < n; k++) {
    const i = redHead++ % MAX_RED_FX;
    const o = i * 3;
    RED_POS[o] = x + rnd(-0.08, 0.08);
    RED_POS[o + 1] = y + rnd(-0.08, 0.08);
    RED_POS[o + 2] = z + rnd(-0.08, 0.08);
    /* Mezcla de spray de salida a favor de la bala y salpicadura de entrada */
    const exitSplash = k < (n * 0.65);
    const dirSign = exitSplash ? 1 : -0.45;
    const spd = exitSplash ? rnd(2.8, 7.6) : rnd(1.2, 3.6);
    RED_VEL[o] = fx * spd * dirSign + rnd(-1.8, 1.8);
    RED_VEL[o + 1] = fy * spd * dirSign + rnd(1.2, 4.4);
    RED_VEL[o + 2] = fz * spd * dirSign + rnd(-1.8, 1.8);
    SCRATCH.col.setHex(pick([0xd50000, 0xb00000, 0xff0808, 0x8a0000])).convertSRGBToLinear();
    RED_COL[o] = SCRATCH.col.r;
    RED_COL[o + 1] = SCRATCH.col.g;
    RED_COL[o + 2] = SCRATCH.col.b;
    RED_LIFE[i] = rnd(0.32, 0.68);
  }
  redGeo.attributes.color.needsUpdate = true;
  entCtx.redHadActive = true;
  redPts.visible = true;
}

export function spawnSparks(x, y, z, count = 8, colorHex = 0xffcc44) {
  if (colorHex === NPC_CRASH_SPARK_COL) {
    spawnRedImpact(x, y + 0.2, z, Math.max(16, count | 0));
    return;
  }
  SCRATCH.col.setHex(colorHex);
  const r = SCRATCH.col.r, g = SCRATCH.col.g, b = SCRATCH.col.b;
  const raw = GameState.O.perf ? Math.max(2, count >> 1) : count;
  const n = cl(raw | 0, 1, 32);
  for (let k = 0; k < n; k++) {
    const i = spHead++ % MAX_SPARKS;
    const o = i * 3;
    SP_POS[o] = x + rnd(-0.18, 0.18);
    SP_POS[o + 1] = y + rnd(-0.1, 0.18);
    SP_POS[o + 2] = z + rnd(-0.18, 0.18);
    const ang = rnd(0, 6.28);
    const spd = rnd(2.2, 7.5);
    SP_VEL[o] = Math.cos(ang) * spd;
    SP_VEL[o + 1] = rnd(1.8, 5.5);
    SP_VEL[o + 2] = Math.sin(ang) * spd;
    SP_COL[o] = r;
    SP_COL[o + 1] = g;
    SP_COL[o + 2] = b;
    SP_LIFE[i] = rnd(0.22, 0.52);
  }
  spGeo.attributes.color.needsUpdate = true;
  entCtx.sparksHadActive = true;
  spPts.visible = true;
}

/* Fuegos artificiales pool con rg() + AdditiveBlending (ítem 2.4 & 4.3) */
const fwPool = [];
function acquireFirework(col) {
  let f = fwPool.pop();
  if (!f) {
    const pos = new Float32Array(48 * 3);
    const vel = new Float32Array(48 * 3);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const m = new THREE.PointsMaterial({
      map: glowTex,
      color: col,
      size: 3.4,
      transparent: true,
      depthWrite: false,
      fog: false,
      blending: THREE.AdditiveBlending
    });
    const p = new THREE.Points(g, m);
    p.frustumCulled = false;
    W2.add(p);
    f = { p, pos, vel, t: 0, g, m };
  } else {
    f.m.color.setHex(col);
    f.m.opacity = 1;
    f.p.visible = true;
    f.t = 0;
  }
  return f;
}
export function releaseFirework(f) {
  f.p.visible = false;
  fwPool.push(f);
}

export function burst(x, y, z, col) {
  const f = acquireFirework(col);
  for (let i = 0; i < 48; i++) {
    f.pos[i * 3] = x;
    f.pos[i * 3 + 1] = y;
    f.pos[i * 3 + 2] = z;
    const th = rnd(0, 6.28), ph = Math.acos(rnd(-1, 1)), s = rnd(8, 15);
    f.vel[i * 3] = Math.sin(ph) * Math.cos(th) * s;
    f.vel[i * 3 + 1] = Math.cos(ph) * s;
    f.vel[i * 3 + 2] = Math.sin(ph) * Math.sin(th) * s;
  }
  f.g.attributes.position.needsUpdate = true;
  GameState.world.FW.push(f);
  entCtx._snd('boom');
}
