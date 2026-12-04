/* ===== src/activities.js — Trabajos reequilibrados, Cama interactiva y GPS ===== */
import {
  GameState, P_, O, cl, saveSlot, newMatch, registerResetHandler
} from './state.js';
import {
  WORLD_ROOT, W2, M, UNIT_BAG, disposeObj
} from './graphics.js';
import { spot, nearP } from './world.js';

/* Inicialización defensiva del contrato compartido */
GameState.hooks = GameState.hooks || {};
GameState.fx = GameState.fx || {};

let _say = () => {};
let _snd = () => {};
let _sms = () => {};
let _fade = fn => fn();

let jm = null;
let rib = null;
let bm_ = null;
const bagMatTrash = M(0x111111);
const bagMatCarton = M(0xb08968);

let rtT = 0, rtX = 1e9, rtZ = 1e9;

/* Estado de HUD exportado para que ui.js renderice sin innerHTML por frame */
export const activityHudState = {
  jobActive: false,
  jobLine1: '',
  jobLine2: '',
  jobAngle: 0,
  wpVisible: false,
  wpText: ''
};

/* ---------- Cama interactiva en room(1..3) ---------- */
function handleBedRest() {
  const { G, P, time } = GameState;
  if (G.busy || G.inside < 1 || G.inside > 3) return;
  const doRest = () => {
    P.hp = 100;
    P.want = 0;
    P.wantTimer = 0;
    const oldT = time.T;
    time.T = (time.T + 6) % 24;
    if (time.T < oldT) {
      time.dayN++;
      newMatch();
    }
    time.pT = time.T;
    if (G.slot != null) saveSlot(G.slot);
    _say('🛏 Descansaste 6 horas · HP 100% · Partida guardada');
    if (GameState.hooks?.onClick) GameState.hooks.onClick();
    else _snd('click');
  };
  if (typeof _fade === 'function') _fade(doRest);
  else doRest();
}

/* ---------- Trabajos reequilibrados ($350-$900 + timers) ---------- */
export function endJ() {
  const JB = GameState.runtime.JB;
  if (JB && JB.bags) {
    for (const b of JB.bags) disposeObj(b);
  }
  GameState.runtime.JB = null;
  if (jm) jm.visible = false;
  activityHudState.jobActive = false;
}

export function startJ(k) {
  endJ();
  const P = GameState.P;
  let pts, pay, name, timeLimit, bags = null;
  if (k === 'taxi') {
    const a = nearP(120), b = spot();
    pts = [{ x: a.x, z: a.z, v: 1, t: 'Buscá al pasajero' }, { x: b.x, z: b.z, v: 1, t: 'Llevá al pasajero' }];
    pay = cl(420 + Math.round(Math.hypot(a.x - b.x, a.z - b.z) * 2.1), 450, 880);
    timeLimit = 105;
    name = '🚕 Taxista';
    if (!P.veh) _sms('Central', 'Subite a un auto para empezar.');
  } else if (k === 'trash') {
    pts = []; bags = [];
    for (let i = 0; i < 5; i++) {
      const s = nearP(90);
      pts.push({ x: s.x, z: s.z, t: 'Juntá la basura' });
      const b = new THREE.Mesh(UNIT_BAG, bagMatTrash);
      b.position.set(s.x, 0.5, s.z);
      W2.add(b);
      bags.push(b);
    }
    pay = 520; timeLimit = 140; name = '🗑 Recolector';
  } else if (k === 'pizza') {
    pts = [0, 1, 2].map(() => { const s = nearP(110); return { x: s.x, z: s.z, v: 1, t: 'Entregá la pizza 🍕' }; });
    pay = 620; timeLimit = 125; name = '🍕 Repartidor de pizzas';
    if (!P.veh) _sms('Lele', 'Agarrá un vehículo para repartir.');
  } else if (k === 'diario') {
    pts = [];
    for (let i = 0; i < 6; i++) { const s = nearP(80); pts.push({ x: s.x, z: s.z, t: 'Tirá el diario en la puerta' }); }
    pay = 450; timeLimit = 140; name = '📰 Diarios';
  } else if (k === 'mens') {
    pts = [0, 1, 2, 3].map(() => { const s = spot(); return { x: s.x, z: s.z, v: 1, t: 'Llevá el sobre rápido' }; });
    pay = 860; timeLimit = 155; name = '🏍 Mensajero express';
  } else if (k === 'cartn') {
    pts = []; bags = [];
    for (let i = 0; i < 7; i++) {
      const s = nearP(100);
      pts.push({ x: s.x, z: s.z, t: 'Juntá cartón' });
      const b = new THREE.Mesh(UNIT_BAG, bagMatCarton);
      b.position.set(s.x, 0.5, s.z);
      W2.add(b);
      bags.push(b);
    }
    pay = 580; timeLimit = 165; name = '📦 Cartonero';
  } else {
    const fp = GameState.world.feriaPos || { x: 12, z: -70 };
    const pz = Math.hypot(P.x - fp.x, P.z - fp.z) < Math.hypot(P.x + 120, P.z - 72) ? [fp.x, fp.z] : [-120, 72];
    pts = [[13, 13], [-13, 13], [-13, -13], [13, -13]].map(o => ({ x: pz[0] + o[0], z: pz[1] + o[1], t: 'Hacé la ronda' }));
    pay = 420; timeLimit = 110; name = '💂 Guardia de plaza';
  }
  GameState.runtime.JB = { k, pts, i: 0, pay, name, bags, t: timeLimit };
  _say(name + ': ¡empezaste! · $' + pay);
}

/* ---------- Rutas por calles (Dijkstra con fixNode para a y b) ---------- */
const nid = (i, j) => i * 9 + j;
const nx_ = i => O + i * P_;
const bad = (i, j) => nx_(i) >= 100 && nx_(j) >= 100;

function snap(x, z) {
  const i = cl(Math.round((x - O) / P_), 0, 8);
  const j = cl(Math.round((z - O) / P_), 0, 8);
  const sx = nx_(i), sz = nx_(j);
  const zz = cl(z, O, -O), xx = cl(x, O, -O);
  if (Math.abs(x - sx) <= Math.abs(z - sz)) {
    const j0 = Math.min(7, Math.floor((zz - O) / P_));
    return { x: sx, z: zz, e: [[i, j0], [i, j0 + 1]], id: 'v' + i + '_' + j0 };
  }
  const i0 = Math.min(7, Math.floor((xx - O) / P_));
  return { x: xx, z: sz, e: [[i0, j], [i0 + 1, j]], id: 'h' + j + '_' + i0 };
}

function fixNode(s, ox, oz) {
  if (!s.e.every(([i, j]) => bad(i, j))) return s;
  let best = 1e9, bi = 0, bj = 0;
  for (let i = 0; i < 9; i++) {
    for (let j = 0; j < 9; j++) {
      if (!bad(i, j)) {
        const d = Math.hypot(nx_(i) - ox, nx_(j) - oz);
        if (d < best) { best = d; bi = i; bj = j; }
      }
    }
  }
  return { x: nx_(bi), z: nx_(bj), e: [[bi, bj]], id: 'n_' + bi + '_' + bj };
}

export function routeCalc() {
  const P = GameState.P;
  const WP = GameState.runtime.WP;
  const a = fixNode(snap(P.x, P.z), P.x, P.z);
  const b = fixNode(snap(WP.x, WP.z), WP.x, WP.z);
  const V = 83;
  const D = new Array(V).fill(1e9);
  const pv = new Array(V).fill(-1);
  const dn = new Array(V).fill(0);
  const adj = Array.from({ length: V }, () => []);
  const ed = (u, v, w) => { adj[u].push([v, w]); adj[v].push([u, w]); };
  const pt = u => u === 81 ? a : u === 82 ? b : { x: nx_(Math.floor(u / 9)), z: nx_(u % 9) };

  for (let i = 0; i < 9; i++) {
    for (let j = 0; j < 9; j++) {
      if (bad(i, j)) continue;
      if (i < 8 && !bad(i + 1, j)) ed(nid(i, j), nid(i + 1, j), P_);
      if (j < 8 && !bad(i, j + 1)) ed(nid(i, j), nid(i, j + 1), P_);
    }
  }
  for (const [s, u] of [[a, 81], [b, 82]]) {
    for (const [i, j] of s.e) if (!bad(i, j)) ed(u, nid(i, j), Math.hypot(nx_(i) - s.x, nx_(j) - s.z));
  }
  if (a.id === b.id) ed(81, 82, Math.hypot(a.x - b.x, a.z - b.z));

  D[81] = 0;
  for (let n = 0; n < V; n++) {
    let u = -1, m = 1e9;
    for (let q = 0; q < V; q++) if (!dn[q] && D[q] < m) { m = D[q]; u = q; }
    if (u < 0) break;
    dn[u] = 1;
    for (const [v, w] of adj[u]) if (D[u] + w < D[v]) { D[v] = D[u] + w; pv[v] = u; }
  }
  const pts = [];
  if (D[82] < 1e9) {
    for (let u = 82; u >= 0; u = pv[u]) pts.unshift(pt(u));
  } else {
    pts.push(a, b);
  }
  return [{ x: P.x, z: P.z, leg: 1 }, ...pts.map(p => ({ x: p.x, z: p.z })), { x: WP.x, z: WP.z, leg: 1 }];
}

export function setWP(w) {
  const runtime = GameState.runtime;
  runtime.WP = w;
  rtX = 1e9;
  rtT = 0;
  if (!w) {
    runtime.rt = [];
    activityHudState.wpVisible = false;
    if (bm_) bm_.visible = false;
    if (rib) rib.visible = false;
  }
}

export function routeUpd(force) {
  const { G, P, runtime } = GameState;
  if (!runtime.WP || G.inside >= 0) return;
  if (!force && Math.hypot(P.x - rtX, P.z - rtZ) < 4) return;
  rtX = P.x;
  rtZ = P.z;
  const rt = routeCalc();
  runtime.rt = rt;
  if (!rib) return;
  const pa = rib.pa;
  let n = 0;
  for (let i = 0; i < rt.length - 1 && n < rib.mx; i++) {
    const p = rt[i], q = rt[i + 1];
    const dx = q.x - p.x, dz = q.z - p.z, l = Math.hypot(dx, dz);
    if (l < 0.3) continue;
    const w = (i === 0 || i === rt.length - 2) ? 0.35 : 0.5;
    const px = -dz / l * w, pz = dx / l * w;
    const y = (i === 0 || i === rt.length - 2) ? 0.32 : 0.08;
    const o = n * 12;
    pa[o] = p.x - px; pa[o + 1] = y; pa[o + 2] = p.z - pz;
    pa[o + 3] = p.x + px; pa[o + 4] = y; pa[o + 5] = p.z + pz;
    pa[o + 6] = q.x + px; pa[o + 7] = y; pa[o + 8] = q.z + pz;
    pa[o + 9] = q.x - px; pa[o + 10] = y; pa[o + 11] = q.z - pz;
    n++;
  }
  rib.geometry.setDrawRange(0, n * 6);
  rib.geometry.attributes.position.needsUpdate = true;
}

function getActiveObjective() {
  const { JB } = GameState.runtime;
  if (JB && JB.pts && JB.pts[JB.i]) {
    const p = JB.pts[JB.i];
    return {
      x: p.x,
      z: p.z,
      label: JB.name,
      color: '#ffee00'
    };
  }
  return null;
}

/* ---------- Inicialización ---------- */
export function initActivities(deps) {
  _say = deps.say || (() => {});
  _snd = deps.snd || (() => {});
  _sms = deps.sms || (() => {});
  _fade = deps.fade || (fn => fn());

  /* Registrar hooks compartidos */
  GameState.hooks = GameState.hooks || {};
  GameState.hooks.getActiveObjective = getActiveObjective;
  GameState.hooks.handleBedRest = handleBedRest;

  /* Marcadores 3D */
  jm = new THREE.Mesh(
    new THREE.CylinderGeometry(0.9, 0.9, 60, 12, 1, true),
    new THREE.MeshBasicMaterial({ color: 0xffee00, transparent: true, opacity: 0.35, depthWrite: false, fog: false })
  );
  jm.visible = false;
  W2.add(jm);

  /* Cinta GPS rosa */
  const mx = 64, pa = new Float32Array(mx * 12), g = new THREE.BufferGeometry(), ia = [];
  g.setAttribute('position', new THREE.BufferAttribute(pa, 3));
  for (let i = 0; i < mx; i++) ia.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3);
  g.setIndex(ia);
  rib = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0xff2d95, transparent: true, opacity: 0.8, depthWrite: false, side: THREE.DoubleSide, fog: false }));
  rib.frustumCulled = false;
  rib.renderOrder = 3;
  rib.visible = false;
  rib.pa = pa;
  rib.mx = mx;
  WORLD_ROOT.add(rib);

  bm_ = new THREE.Mesh(
    new THREE.CylinderGeometry(1.1, 1.1, 60, 16, 1, true),
    new THREE.MeshBasicMaterial({ color: 0xff2d95, transparent: true, opacity: 0.35, depthWrite: false, side: THREE.DoubleSide, fog: false })
  );
  bm_.visible = false;
  WORLD_ROOT.add(bm_);

  registerResetHandler(() => {
    endJ();
    setWP(null);
  });
}

export function updateActivities(dt) {
  const { G, P, input, runtime } = GameState;

  /* Trabajo activo con timer */
  const JB = runtime.JB;
  if (!JB || G.inside >= 0) {
    if (jm) jm.visible = false;
    activityHudState.jobActive = false;
  } else {
    if (JB.t > 0) {
      JB.t -= dt;
      if (JB.t <= 0) {
        _say('⏱ Se acabó el tiempo de ' + JB.name);
        endJ();
      }
    }
    if (runtime.JB) {
      const p = JB.pts[JB.i];
      if (jm) { jm.visible = true; jm.position.set(p.x, 30, p.z); }
      const dx = p.x - P.x, dz = p.z - P.z, d = Math.hypot(dx, dz);
      const rel = Math.atan2(dx, dz) - input.camYaw;
      activityHudState.jobActive = true;
      activityHudState.jobLine1 = JB.name + ' · ' + (JB.i + 1) + '/' + JB.pts.length;
      activityHudState.jobLine2 = p.t + ' · ' + (d | 0) + ' m' + (JB.t > 0 ? ' · ⏱ ' + Math.ceil(JB.t) + 's' : '');
      activityHudState.jobAngle = -rel;
      if (p.v ? (P.veh && d < 8 && Math.abs(P.veh.v) < 8) : (!P.veh && d < 3)) {
        JB.i++;
        if (GameState.hooks?.onClick) GameState.hooks.onClick();
        else _snd('click');
        if (JB.bags) JB.bags[JB.i - 1].visible = false;
        if (JB.i >= JB.pts.length) {
          P.money += JB.pay;
          _snd('cash');
          _sms('Trabajo', JB.name + ' terminado: +$' + JB.pay);
          endJ();
        } else {
          _say(JB.i === 1 && JB.k === 'taxi' ? 'Pasajero a bordo 🚕' : '✔ Listo');
        }
      }
    }
  }

  /* Waypoint GPS */
  const WP = runtime.WP;
  if (!WP) {
    activityHudState.wpVisible = false;
  } else {
    if (rib) rib.visible = false;
    if (bm_) bm_.visible = false;
    const d = Math.hypot(WP.x - P.x, WP.z - P.z);
    if (d < 6) {
      setWP(null);
      _say('📍 ¡Llegaste a tu destino!');
    } else {
      rtT -= dt;
      if (rtT <= 0) { rtT = 0.8; routeUpd(false); }
      activityHudState.wpVisible = G.inside < 0;
      activityHudState.wpText = '📍 Destino · ' + (d | 0) + ' m';
    }
  }
}
