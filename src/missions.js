/* ===== src/missions.js — Misiones MAIN/STR con entidades 3D, Trabajos reequilibrados, Cama y GPS ===== */
import {
  GameState, SCRATCH, P_, O, PERSON_SCALE, cl, saveSlot, newMatch, registerResetHandler
} from './state.js';
import {
  Cam, WORLD_ROOT, W2, M, UNIT_BOX, UNIT_CYL, UNIT_SPH, UNIT_BAG, disposeObj, FrustumCull
} from './graphics.js';
import { spot, nearP, label, onSlab } from './world.js';
import { person, setF, bx, attachAuto, animateHumanoid, moto } from './entities.js';

/* Inicialización defensiva del contrato compartido */
GameState.hooks = GameState.hooks || {};
GameState.fx = GameState.fx || {};

let _say = () => {};
let _snd = () => {};
let _sms = () => {};
let _dlg = () => {};
let _openScene = () => {};
let _formatLines = () => [];
let _fade = fn => fn();

export let MAIN = [];
export let STR = [];

let beam = null;
let jm = null;
let rib = null;
let bm_ = null;
const bagMatTrash = M(0x111111);
const bagMatCarton = M(0xb08968);

let rtT = 0, rtX = 1e9, rtZ = 1e9;
let tm = 0;

/* Estado de HUD exportado para que ui.js renderice sin innerHTML por frame */
export const missionHudState = {
  active: false,
  title: '',
  stepText: '',
  distText: '',
  arrowVisible: false,
  arrowTransform: '',
  jobActive: false,
  jobLine1: '',
  jobLine2: '',
  jobAngle: 0,
  wpVisible: false,
  wpText: ''
};

function findLM(sub) {
  const LM = GameState.world.LM;
  return LM.find(l => l.n.toLowerCase().includes(sub)) || LM[0] || { x: 0, z: 0 };
}

function go(p, r, txt, veh) {
  return { k: 'go', x: p.x, z: p.z, r, txt, veh };
}

function mkT(o) {
  const m = person(o.col[0], o.col[1], o.col[2], WORLD_ROOT);
  m.position.set(o.x, onSlab(o.x, o.z), o.z);
  if (o.ry != null) m.rotation.y = o.ry;
  if (o.acc) {
    const a = new THREE.Mesh(o.acc[0], M(o.acc[1]));
    attachAuto(m, a, o.acc[2], o.acc[3], o.acc[4]);
  }
  setF(m, o.md);
  const t = { m, x: o.x, z: o.z, def: o, boss: o.boss, md: o.md, lb: label(o.who, o.x, 3.2 * PERSON_SCALE, o.z, 0.5, WORLD_ROOT) };
  GameState.world.tk.push(t);
  return t;
}

function mkDebt(a) {
  const n = {
    m: person(0xe53935, 0x333333, 0xc68642, WORLD_ROOT),
    x: a[0], z: a[1], ax: 0, dir: 1, ph: 0, dn: 0, vx: 0, vz: 0, md: 3, _debt: 1
  };
  GameState.world.npcs.push(n);
  return n;
}

/* ---------- Entidades físicas 3D para misiones (ítem 3.4) ---------- */
function mkMissionKitten(x, z, col, stepIdx) {
  const g = new THREE.Group();
  bx(g, 0.24, 0.22, 0.48, col, 0, 0.26, 0);
  bx(g, 0.2, 0.2, 0.2, col, 0, 0.42, 0.3);
  bx(g, 0.06, 0.1, 0.06, col, -0.07, 0.56, 0.3);
  bx(g, 0.06, 0.1, 0.06, col, 0.07, 0.56, 0.3);
  /* Collar llamativo */
  bx(g, 0.22, 0.06, 0.08, 0xff2d95, 0, 0.34, 0.22);
  g.tail = bx(g, 0.06, 0.06, 0.36, col, 0, 0.38, -0.38);
  for (const lx of [-0.08, 0.08]) {
    for (const lz of [-0.15, 0.15]) bx(g, 0.06, 0.16, 0.06, col, lx, 0.08, lz);
  }
  const y0 = onSlab(x, z);
  g.position.set(x, y0, z);
  WORLD_ROOT.add(g);
  return { m: g, kind: 'kitten', stepIdx, x, z, y0 };
}

function mkFortCrate(x, z, stepIdx) {
  const g = new THREE.Group();
  bx(g, 1.25, 0.95, 1.25, 0x556b2f, 0, 0.48, 0);
  bx(g, 1.3, 0.14, 1.3, 0xffd54a, 0, 0.48, 0);
  bx(g, 0.2, 0.98, 1.3, 0x3b4a1e, 0, 0.48, 0);
  const beacon = new THREE.Mesh(
    UNIT_SPH,
    new THREE.MeshBasicMaterial({ color: 0xffd54a, transparent: true, opacity: 0.85 })
  );
  beacon.scale.setScalar(0.24);
  beacon.position.y = 1.35;
  g.add(beacon);
  g.beacon = beacon;
  const y0 = onSlab(x, z);
  g.position.set(x, y0, z);
  WORLD_ROOT.add(g);
  return { m: g, kind: 'crate', stepIdx, x, z, y0 };
}

function mkSkyLightPost(x, z, stepIdx) {
  const g = new THREE.Group();
  const mast = new THREE.Mesh(UNIT_CYL, M(0x78909c));
  mast.scale.set(0.14, 7.5, 0.14);
  mast.position.y = 3.75;
  g.add(mast);
  const dish = new THREE.Mesh(UNIT_CYL, M(0xcfd8dc));
  dish.scale.set(0.7, 0.15, 0.7);
  dish.position.y = 7.4;
  g.add(dish);
  const orbMat = new THREE.MeshBasicMaterial({ color: 0x00ffaa, transparent: true, opacity: 0.9 });
  const orb = new THREE.Mesh(UNIT_SPH, orbMat);
  orb.scale.setScalar(0.85);
  orb.position.y = 8.4;
  g.add(orb);
  const haloMat = new THREE.MeshBasicMaterial({ color: 0x76ff03, transparent: true, opacity: 0.45, side: THREE.DoubleSide });
  const halo = new THREE.Mesh(new THREE.RingGeometry(1.1, 1.6, 20), haloMat);
  halo.rotation.x = Math.PI / 2;
  halo.position.y = 8.4;
  g.add(halo);
  g.orb = orb;
  g.halo = halo;
  const y0 = onSlab(x, z);
  g.position.set(x, y0, z);
  WORLD_ROOT.add(g);
  return { m: g, kind: 'skylight', stepIdx, x, z, y0 };
}

function mkAbuelaRunner(startX, startZ, targetX, targetZ) {
  const m = person(0xff7043, 0x1a237e, 0xf1c27d, WORLD_ROOT);
  const hat = new THREE.Mesh(UNIT_BOX, M(0xffeb3b));
  hat.scale.set(0.5, 0.07, 0.5);
  attachAuto(m, hat, 0, 1.95, 0);
  setF(m, 1);
  m.position.set(startX, onSlab(startX, startZ), startZ);
  return { m, x: startX, z: startZ, tx: targetX, tz: targetZ, ph: 0, speed: 4.15, done: false };
}

function spawnMissionEntities(cur) {
  const d = cur.d;
  cur.props = [];
  cur.runner = null;
  if (d.id === 'marta') {
    const cols = [0xe08a3c, 0xf5f5f5, 0x263238];
    for (let i = 0; i < 3; i++) {
      const s = d.s[i];
      cur.props.push(mkMissionKitten(s.x, s.z, cols[i], i));
    }
  } else if (d.id === 'fort') {
    for (let i = 1; i <= 3; i++) {
      const s = d.s[i];
      cur.props.push(mkFortCrate(s.x, s.z, i));
    }
  } else if (d.id === 'tito') {
    for (let i = 0; i < 3; i++) {
      const s = d.s[i];
      cur.props.push(mkSkyLightPost(s.x, s.z, i));
    }
  } else if (d.id === 'abuela') {
    const s = d.s[0];
    if (cur.tk && cur.tk.m) cur.tk.m.visible = false;
    if (cur.tk && cur.tk.lb) cur.tk.lb.visible = false;
    cur.runner = mkAbuelaRunner(d.x, d.z, s.x, s.z);
  } else if (d.id === 'moto_race') {
    const s = d.s[0];
    if (cur.tk && cur.tk.m) cur.tk.m.visible = false;
    if (cur.tk && cur.tk.lb) cur.tk.lb.visible = false;
    const ducatiM = moto('ducati');
    const dx = -74, dz = 118.5;
    ducatiM.position.set(dx, onSlab(dx, dz), dz);
    ducatiM.rotation.set(0, Math.PI / 2, 0);
    WORLD_ROOT.add(ducatiM);
    const ducatiVeh = { m: ducatiM, x: dx, z: dz, a: Math.PI / 2, v: 0, vx: 0, vz: 0, roll: 0, pitch: 0, type: 'moto', r: 1, raceLock: true };
    GameState.world.vehs.push(ducatiVeh);
    cur.raceVehs = [ducatiVeh];

    GameState.P.enteringVeh = null;
    GameState.P.exitingVeh = null;
    GameState.P.veh = ducatiVeh;
    GameState.P.x = dx;
    GameState.P.z = dz;
    GameState.P.a = Math.PI / 2;

    const dynaM = moto('dynavolt');
    const rx = -74, rz = 121.5;
    dynaM.position.set(rx, onSlab(rx, rz), rz);
    dynaM.rotation.set(0, Math.PI / 2, 0);
    WORLD_ROOT.add(dynaM);
    const rival = person(0xd32f2f, 0x111111, 0xf1c27d, WORLD_ROOT);
    const helmet = new THREE.Mesh(UNIT_SPH, M(0x111111));
    helmet.scale.setScalar(0.24);
    attachAuto(rival, helmet, 0, 1.88, 0);
    setF(rival, 1);
    rival.position.set(rx, onSlab(rx, rz) + 0.55, rz);
    rival.rotation.set(0, Math.PI / 2, 0);
    cur.runner = { m: rival, bike: dynaM, x: rx, z: rz, tx: s.x, tz: s.z, speed: 19.5, done: false };
    cur.raceState = { phase: 'rollout', t: 0, dur: 2.2, cd: 3, lastCd: 4, ducati: ducatiVeh };
  }
}

export function cleanCur() {
  const { runtime, world } = GameState;
  const cur = runtime.cur;
  if (!cur) return;
  if (cur.tg) {
    disposeObj(cur.tg.m);
    const idx = world.npcs.indexOf(cur.tg);
    if (idx >= 0) world.npcs.splice(idx, 1);
  }
  if (cur.props) {
    for (let i = 0; i < cur.props.length; i++) {
      disposeObj(cur.props[i].m);
    }
    cur.props.length = 0;
  }
  if (cur.runner) {
    disposeObj(cur.runner.m);
    if (cur.runner.bike) disposeObj(cur.runner.bike);
    cur.runner = null;
  }
  if (cur.raceVehs) {
    for (let i = 0; i < cur.raceVehs.length; i++) {
      const rv = cur.raceVehs[i];
      if (GameState.P.veh === rv) {
        GameState.P.veh = null;
        if (runtime.pm) runtime.pm.visible = !GameState.input.fp;
      }
      const idx = world.vehs.indexOf(rv);
      if (idx >= 0) world.vehs.splice(idx, 1);
      disposeObj(rv.m);
    }
    cur.raceVehs = null;
  }
  if (cur.tk && cur.tk.m) cur.tk.m.visible = true;
  if (cur.tk && cur.tk.lb) cur.tk.lb.visible = true;
  runtime.cur = null;
  if (beam) beam.visible = false;
  missionHudState.active = false;
  missionHudState.arrowVisible = false;
}

export function beginMission(d, type, t) {
  const runtime = GameState.runtime;
  cleanCur();
  const cur = { d, i: 0, t: d.time || 0, type, tk: t, props: [], runner: null };
  cur.tg = d.mk ? mkDebt(d.mk) : null;
  spawnMissionEntities(cur);
  runtime.cur = cur;
  if (beam) beam.material.color.setHex(type === 'm' ? 0xffd54a : 0x7cff7c);
  _say('🎯 ' + d.n + ' · ' + d.s[0].txt);
}

export function endMission(win, msg) {
  const { P, SV, runtime } = GameState;
  const cur = runtime.cur;
  if (!cur) return;
  const d = cur.d, ty = cur.type, tk_ = cur.tk;
  cleanCur();
  if (win) {
    P.money += d.r;
    _snd('cash');
    if (ty === 'm') SV.m++;
    else SV.s[d.id] = 1;
    _say('✅ ' + d.n + ' · +$' + d.r);
    if (ty === 'm') _sms('Don Beto', 'Bien ahí, pibe. Te mandé $' + d.r + '.');
    if (tk_) setF(tk_.m, 1);
  } else {
    _say('❌ ' + d.n + ': ' + msg);
  }
}

export function nearMissionNPC() {
  const { G, P, world } = GameState;
  if (G.inside >= 0 || P.veh) return null;
  return world.tk.find(o => o.m.visible && Math.hypot(P.x - o.x, P.z - o.z) < 3.6) || null;
}

export function talkMissionNPC() {
  const o = nearMissionNPC();
  if (!o) return false;
  const { SV, runtime } = GameState;
  const cur = runtime.cur;
  const d = o.def;
  const ab = ['Abandonar misión', () => endMission(false, 'abandonada')];
  if (o.boss) {
    if (cur) { _dlg('<b>Don Beto</b><br>Ya tenés una misión en curso.', [['Seguir'], ab]); return true; }
    if (SV.m >= MAIN.length) { _dlg('<b>Don Beto</b><br>¡Sos leyenda en Casabó! Hiciste las 5 misiones.', [['Gracias']]); return true; }
    const m = MAIN[SV.m];
    _openScene(o, _formatLines('Don Beto', m, false), () => beginMission(m, 'm'));
    return true;
  }
  if (SV.s[d.id]) { _dlg('<b>' + d.who + '</b><br>¡Gracias por todo, vecino!', [['De nada']]); return true; }
  if (cur) { _dlg('<b>' + d.who + '</b><br>Primero terminá lo que estás haciendo.', [['OK'], ab]); return true; }
  _openScene(o, _formatLines(d.who, d, true), () => beginMission(d, 's', o));
  return true;
}

/* ---------- Cama interactiva en room(1..3) (ítem 3.1) ---------- */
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

/* ---------- Trabajos reequilibrados ($350-$900 + timers, ítem 3.1) ---------- */
export function endJ() {
  const JB = GameState.runtime.JB;
  if (JB && JB.bags) {
    for (const b of JB.bags) disposeObj(b);
  }
  GameState.runtime.JB = null;
  if (jm) jm.visible = false;
  missionHudState.jobActive = false;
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

/* ---------- Rutas por calles (Dijkstra con fixNode para a y b, ítem 1.5) ---------- */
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
    missionHudState.wpVisible = false;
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

function tgt(s, cur) {
  const { P, world } = GameState;
  if (!s) return null;
  if (s.k === 'veh') {
    let b = null, bd = 1e9;
    for (const v of world.vehs) {
      if (v.hid || (v.locked && !GameState.mansion.hasKey)) continue;
      const d = Math.hypot(P.x - v.x, P.z - v.z);
      if (d < bd) { bd = d; b = v; }
    }
    return b;
  }
  return s.k === 'ko' ? cur.tg : s;
}

function getActiveObjective() {
  const { cur, JB } = GameState.runtime;
  if (cur) {
    const p = tgt(cur.d.s[cur.i], cur);
    if (p) {
      return {
        x: p.x,
        z: p.z,
        label: cur.d.n,
        color: cur.type === 'm' ? '#ffd54a' : '#7cff7c'
      };
    }
  }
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
export function initMissions(deps) {
  _say = deps.say || (() => {});
  _snd = deps.snd || (() => {});
  _sms = deps.sms || (() => {});
  _dlg = deps.dlg || (() => {});
  _openScene = deps.openScene || (() => {});
  _formatLines = deps.formatLines || (() => []);
  _fade = deps.fade || (fn => fn());

  /* Registrar hooks compartidos */
  GameState.hooks = GameState.hooks || {};
  GameState.hooks.getActiveObjective = getActiveObjective;
  GameState.hooks.handleBedRest = handleBedRest;

  const EST = GameState.world.LM.find(l => /estadio/i.test(l.n)) || findLM('plaza');
  MAIN = [
    { id: 'pizzas', n: 'Pizzas para el Liceo', r: 900, time: 210, d: 'Pasá por la Pizzería Lele a buscar las pizzas y llevalas al Liceo antes de que se enfríen.', s: [go(findLM('lele'), 9, 'Buscá las pizzas en Lele'), go(findLM('liceo'), 16, 'Llevá las pizzas al Liceo')] },
    { id: 'prestado', n: 'Auto prestado', r: 1400, d: 'Necesito un vehículo para un mandado: subite a cualquiera y llevalo al Balcón del Cerro.', s: [{ k: 'veh', txt: 'Subite a un vehículo' }, go(findLM('balc'), 14, 'Llevá el vehículo al Balcón del Cerro', 1)] },
    { id: 'deuda', n: 'Cobrar la deuda', r: 2200, mk: [-144, 120], d: 'Un tipo de camisa roja me debe plata. Dale un buen susto y listo.', s: [{ k: 'ko', txt: 'Encontrá al deudor (camisa roja) y noqueálo' }] },
    { id: 'contra', n: 'Contrarreloj', r: 3200, time: 100, d: 'Carrera por el barrio: 100 segundos para pasar por 5 puntos manejando.', s: [[48, -48], [48, 48], [-48, 48], [-96, -48], [0, -48]].map((p, i) => go({ x: p[0], z: p[1] }, 10, 'Punto ' + (i + 1) + '/5 (en vehículo)', 1)) },
    { id: 'fort', n: 'Golpe en la Fortaleza', r: 5500, time: 260, d: 'Entrá a la Fortaleza del Cerro, juntá 3 cajas y volvé a Lele.', s: [go(findLM('fort'), 14, 'Andá a la Fortaleza del Cerro'), go({ x: 120, z: 122 }, 4, 'Caja 1/3'), go({ x: 172, z: 122 }, 4, 'Caja 2/3'), go({ x: 122, z: 172 }, 4, 'Caja 3/3'), go(findLM('lele'), 10, 'Volvé a la Pizzería Lele')] }
  ];
  STR = [
    { id: 'marta', who: 'Doña Marta', x: -48, z: -72, col: [0x8e24aa, 0x4e342e, 0xf1c27d], md: 2, acc: [new THREE.SphereGeometry(0.13, 8, 6), 0xdddddd, 0, 2.0, -0.1], r: 650, n: 'Los gatitos de Doña Marta', d: '¡Mis tres gatitos se escaparon! Buscalos por el barrio, por favor.', s: [go({ x: -96, z: -72 }, 5, 'Gatito 1/3'), go({ x: -144, z: -24 }, 5, 'Gatito 2/3'), go({ x: -48, z: 24 }, 5, 'Gatito 3/3'), { k: 'go', x: -48, z: -72, r: 4, txt: 'Devolvele los gatitos a Doña Marta' }] },
    { id: 'hincha', who: 'Hincha Loco', x: 96, z: -24, col: [0x1565c0, 0xffffff, 0xc68642], md: 3, acc: [new THREE.BoxGeometry(0.5, 0.12, 0.34), 0xe53935, 0, 1.5, 0.12], r: 850, n: 'Taxi al Estadio', d: '¡¡Hoy juega Nacional!! Llevame al estadio YA, en tu vehículo.', s: [{ k: 'pick', x: 96, z: -24, r: 6, txt: 'Acercate al Hincha en un vehículo' }, go(EST, 14, 'Llevá al Hincha al Estadio', 1)] },
    { id: 'tito', who: 'Tito el Paranoico', x: -96, z: 72, col: [0x43a047, 0x333333, 0xffdbac], md: 5, acc: [new THREE.ConeGeometry(0.2, 0.5, 8), 0xcfd8dc, 0, 2.18, 0], r: 1000, n: 'Luces en el cielo', d: 'Los marcianos me hablan por la antena. Andá a ver las 3 luces: Balcón, Liceo y Fortaleza.', s: [go(findLM('balc'), 16, 'Luz 1/3: Balcón del Cerro'), go(findLM('liceo'), 18, 'Luz 2/3: Liceo'), go(findLM('fort'), 18, 'Luz 3/3: Fortaleza'), { k: 'go', x: -96, z: 72, r: 4, txt: 'Contale a Tito lo que viste' }] },
    { id: 'abuela', who: 'Abuela Rita', x: 48, z: -120, col: [0xff7043, 0x1a237e, 0xf1c27d], md: 1, acc: [new THREE.BoxGeometry(0.5, 0.07, 0.5), 0xffeb3b, 0, 1.95, 0], r: 550, time: 22, n: 'La abuela corredora', d: '¡A ver si me alcanzás, pibe! Corré hasta la esquina en 22 segundos.', s: [go({ x: 48, z: -24 }, 6, '¡Corré hasta la esquina!')] },
    { id: 'moto_race', who: 'El Piloto', x: -72, z: 120, ry: Math.PI / 2, col: [0xd32f2f, 0x111111, 0xf1c27d], md: 4, acc: [new THREE.SphereGeometry(0.22, 10, 8), 0x111111, 0, 1.92, 0], r: 1800, time: 45, n: 'Carrera de motos', d: '¿Te animás a correrme una picada? Las motos están escondidas acá entre las casas. ¡Salgamos a la calle!', s: [go({ x: -48, z: -120 }, 10, '¡Llegá a la meta antes que el rival!', 1)] },
    { id: 'ham', who: 'El Hambriento', x: -144, z: 24, col: [0xd32f2f, 0xfdd835, 0x8d5524], md: 2, acc: [new THREE.CylinderGeometry(0.18, 0.18, 0.3, 10), 0xfdd835, 0, 2.05, 0], r: 1500, n: 'Hambre canina', d: 'Tengo un hambre... Traeme 2 pizzas de Lele y te pago el doble.', s: [{ k: 'give', x: -144, z: 24, r: 4, txt: 'Llevale 2 pizzas (Lele) al Hambriento' }] }
  ];

  mkT({ who: 'DON BETO · MISIONES', x: 7.4, z: -30, ry: -Math.PI / 2, col: [0x212121, 0x424242, 0xc68642], md: 1, boss: 1, acc: [new THREE.CylinderGeometry(0.26, 0.26, 0.2, 12), 0x111111, 0, 1.98, 0] });
  STR.forEach(mkT);

  /* Marcadores 3D */
  beam = new THREE.Mesh(
    new THREE.CylinderGeometry(1.4, 1.4, 70, 16, 1, true),
    new THREE.MeshBasicMaterial({ color: 0xffd54a, transparent: true, opacity: 0.35, depthWrite: false, side: THREE.DoubleSide, fog: false })
  );
  beam.position.y = 35;
  beam.visible = false;
  WORLD_ROOT.add(beam);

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
    cleanCur();
    endJ();
    setWP(null);
  });
}

let _misFrame = 0;
const _misWaveParams = { time: 0 };
const _misIdleParams = {};

export function updateMissions(dt) {
  _misFrame++;
  const { G, P, input, runtime, world, time } = GameState;
  const perf = !!GameState.O.perf;
  const maxTkD = perf ? 70 : 120;
  const maxTkD2 = maxTkD * maxTkD;
  const maxLbD2 = perf ? 55 * 55 : 85 * 85;
  tm += dt;

  /* Saludo de NPCs de misión */
  for (let i = 0; i < world.tk.length; i++) {
    const o = world.tk[i];
    if (!o.m.visible && !o._culled) {
      if (o.lb && o.lb.visible) o.lb.visible = false;
      continue;
    }
    const dx = P.x - o.x, dz = P.z - o.z;
    const dSq = dx * dx + dz * dz;
    const vis = G.inside < 0 && dSq < maxTkD2 && (dSq < 400 || FrustumCull.intersects(o.x, 1.0, o.z, 1.5));
    if (!vis) {
      if (o.m.visible) { o.m.visible = false; o._culled = true; }
      if (o.lb && o.lb.visible) o.lb.visible = false;
      continue;
    }
    if (!o.m.visible) { o.m.visible = true; o._culled = false; }
    if (o.lb) {
      const lbVis = dSq < maxLbD2;
      if (o.lb.visible !== lbVis) o.lb.visible = lbVis;
    }
    if (dSq < 196) {
      o.m.rotation.y = Math.atan2(dx, dz);
      _misWaveParams.time = tm;
      animateHumanoid(o.m, 'wave', _misWaveParams, dt);
    } else if (dSq < 1600) {
      const step = dSq < 484 ? 1 : (((_misFrame + i) & 1) === 0 ? 2 : 0);
      if (step) {
        if (o.def && o.def.ry != null) o.m.rotation.y = o.def.ry;
        animateHumanoid(o.m, 'idle', _misIdleParams, dt * step);
      }
    }
  }

  /* Misión activa */
  const cur = runtime.cur;
  if (!cur) {
    if (beam) beam.visible = false;
    missionHudState.active = false;
    missionHudState.arrowVisible = false;
  } else {
    /* Animar entidades 3D de misión */
    if (cur.props && cur.props.length) {
      for (let i = 0; i < cur.props.length; i++) {
        const pr = cur.props[i];
        if (!pr.m.visible) continue;
        if (pr.kind === 'kitten') {
          pr.m.rotation.y = Math.sin(tm * 2.2 + i) * 0.8;
          if (pr.m.tail) pr.m.tail.rotation.y = Math.sin(tm * 8 + i) * 0.55;
          pr.m.position.y = pr.y0 + Math.abs(Math.sin(tm * 3.5 + i)) * 0.12;
        } else if (pr.kind === 'crate') {
          if (pr.m.beacon) {
            pr.m.beacon.position.y = 1.35 + Math.sin(tm * 4 + i) * 0.18;
            pr.m.beacon.rotation.y = tm * 2;
          }
        } else if (pr.kind === 'skylight') {
          if (pr.m.orb) {
            const sc = 0.85 + Math.sin(tm * 5 + i) * 0.18;
            pr.m.orb.scale.setScalar(sc);
          }
          if (pr.m.halo) {
            pr.m.halo.rotation.z = tm * 1.8;
            pr.m.halo.position.y = 8.4 + Math.sin(tm * 3 + i) * 0.25;
          }
        }
      }
    }
    const rs = cur.raceState;
    if (rs && rs.phase === 'rollout') {
      rs.t += dt;
      const u = cl(rs.t / rs.dur, 0, 1);
      const k = u * u * (3 - 2 * u);
      const dv = rs.ducati;
      const r = cur.runner;
      /* Tramo 1: salir hacia la calle (+X); Tramo 2: girar al norte (-Z) y alinearse */
      const turnU = cl((u - 0.65) / 0.35, 0, 1);
      const turnK = turnU * turnU * (3 - 2 * turnU);
      const ang = Math.PI / 2 + (Math.PI / 2) * turnK;
      dv.x = -74 + (-49.8 - -74) * k;
      dv.z = 118.5 + (120 - 118.5) * k;
      dv.a = ang;
      dv.m.position.set(dv.x, onSlab(dv.x, dv.z), dv.z);
      dv.m.rotation.set(0, ang, 0);
      P.x = dv.x; P.z = dv.z; P.a = ang;
      if (GameState.runtime.pm) {
        GameState.runtime.pm.position.set(dv.x, onSlab(dv.x, dv.z), dv.z);
        GameState.runtime.pm.rotation.set(0, ang, 0);
      }
      GameState.input.camYaw += Math.atan2(Math.sin(ang - GameState.input.camYaw), Math.cos(ang - GameState.input.camYaw)) * (1 - Math.exp(-5 * dt));

      if (r && r.bike) {
        r.x = -74 + (-46.2 - -74) * k;
        r.z = 121.5 + (120 - 121.5) * k;
        const ry = onSlab(r.x, r.z);
        r.bike.position.set(r.x, ry, r.z);
        r.bike.rotation.set(0, ang, 0);
        r.m.position.set(r.x, ry + 0.55, r.z);
        r.m.rotation.set(0, ang, 0);
        animateHumanoid(r.m, 'sit_moto', { steer: 0 }, dt);
      }
      if (u >= 1) {
        rs.phase = 'countdown';
        rs.cd = 3;
        rs.lastCd = 4;
      }
    } else if (rs && rs.phase === 'countdown') {
      rs.cd -= dt;
      const ceil = Math.max(0, Math.ceil(rs.cd));
      if (ceil > 0 && ceil < rs.lastCd) {
        rs.lastCd = ceil;
        _say('🏁 ' + ceil + '...');
        _snd('click');
      }
      if (cur.runner && cur.runner.bike) {
        animateHumanoid(cur.runner.m, 'sit_moto', { steer: 0 }, dt);
      }
      if (rs.cd <= 0) {
        rs.phase = 'race';
        rs.ducati.raceLock = false;
        _say('🏁 ¡YA! ¡Corré hasta la meta!');
        _snd('click');
      }
    } else if (cur.runner && !cur.runner.done) {
      const r = cur.runner;
      const dx = r.tx - r.x, dz = r.tz - r.z, d = Math.hypot(dx, dz);
      if (d > (r.bike ? 8 : 1.2)) {
        r.x += (dx / d) * r.speed * dt;
        r.z += (dz / d) * r.speed * dt;
        const ang = Math.atan2(dx, dz);
        const ry = onSlab(r.x, r.z);
        if (r.bike) {
          r.bike.position.set(r.x, ry, r.z);
          r.bike.rotation.set(0, ang, 0);
          r.m.position.set(r.x, ry + 0.55, r.z);
          r.m.rotation.set(0, ang, 0);
          animateHumanoid(r.m, 'sit_moto', { steer: 0 }, dt);
        } else {
          r.ph += dt * 11;
          r.m.position.set(r.x, ry, r.z);
          r.m.rotation.y = ang;
          animateHumanoid(r.m, 'run', { ph: r.ph, speed: r.speed }, dt);
        }
      } else {
        r.done = true;
        if (r.bike) endMission(false, 'el rival llegó primero');
        else animateHumanoid(r.m, 'idle', {}, dt);
      }
    }

    const d = cur.d, s = d.s[cur.i];
    const raceActive = !cur.raceState || cur.raceState.phase === 'race';
    if (d.time && raceActive) {
      cur.t -= dt;
      if (cur.t <= 0) { endMission(false, 'se acabó el tiempo'); }
    }
    if (runtime.cur) {
      const dist = (x, z) => Math.hypot(P.x - x, P.z - z);
      let ok = false;
      if (s.k === 'veh') ok = !!P.veh;
      else if (s.k === 'ko') ok = !!(cur.tg && cur.tg.dn > 0);
      else if (s.k === 'give') { if (!P.veh && dist(s.x, s.z) < s.r && P.inv.pizza >= 2) { P.inv.pizza -= 2; ok = true; } }
      else if (s.k === 'pick') { if (P.veh && dist(s.x, s.z) < s.r) { ok = true; cur.tk.m.visible = false; if (cur.tk.lb) cur.tk.lb.visible = false; } }
      else ok = dist(s.x, s.z) < s.r && (!s.veh || P.veh);

      if (ok) {
        /* Ocultar/celebrar entidad física del paso completado */
        if (cur.props && cur.props.length) {
          for (let i = 0; i < cur.props.length; i++) {
            const pr = cur.props[i];
            if (pr.stepIdx === cur.i && pr.m.visible) {
              pr.m.visible = false;
              if (pr.kind === 'kitten') _snd('meow');
              else GameState.hooks?.spawnSparks?.(pr.x, pr.y0 + 1, pr.z, 10, pr.kind === 'skylight' ? 0x00ffaa : 0xffd54a);
            }
          }
        }
        cur.i++;
        if (GameState.hooks?.onClick) GameState.hooks.onClick();
        else _snd('click');
        if (cur.i >= d.s.length) {
          endMission(true);
        } else {
          _say('➡ ' + d.s[cur.i].txt);
        }
      }
      if (runtime.cur) {
        const p = tgt(d.s[cur.i], cur);
        if (!p || G.inside >= 0) {
          if (beam) beam.visible = false;
          missionHudState.arrowVisible = false;
        } else {
          if (beam) { beam.visible = true; beam.position.set(p.x, 35, p.z); }
          SCRATCH.v3.set(p.x, 1, p.z).project(Cam);
          let x = SCRATCH.v3.x, y = SCRATCH.v3.y;
          if (SCRATCH.v3.z > 1) { x = -x; y = -y; }
          if (SCRATCH.v3.z < 1 && Math.abs(x) < 0.85 && Math.abs(y) < 0.8) {
            missionHudState.arrowVisible = false;
          } else {
            const a = Math.atan2(x, y);
            const r = Math.min(innerWidth, innerHeight) * 0.34;
            missionHudState.arrowVisible = true;
            missionHudState.arrowTransform = `translate(${(Math.sin(a) * r).toFixed(1)}px,${(-Math.cos(a) * r).toFixed(1)}px) rotate(${a.toFixed(3)}rad)`;
          }
        }
        missionHudState.active = true;
        missionHudState.title = d.n;
        const rs = cur.raceState;
        missionHudState.stepText = rs && rs.phase === 'rollout'
          ? 'Saliendo a la calle...'
          : rs && rs.phase === 'countdown'
            ? 'Preparate: ' + Math.max(1, Math.ceil(rs.cd)) + '...'
            : d.s[Math.min(cur.i, d.s.length - 1)].txt;
        missionHudState.distText = (p ? ((Math.hypot(P.x - p.x, P.z - p.z) | 0) + ' m') : '') + (d.time ? ' · ⏱ ' + (cur.t | 0) + 's' : '');
      }
    }
  }

  /* Trabajo activo con timer */
  const JB = runtime.JB;
  if (!JB || G.inside >= 0) {
    if (jm) jm.visible = false;
    missionHudState.jobActive = false;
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
      missionHudState.jobActive = true;
      missionHudState.jobLine1 = JB.name + ' · ' + (JB.i + 1) + '/' + JB.pts.length;
      missionHudState.jobLine2 = p.t + ' · ' + (d | 0) + ' m' + (JB.t > 0 ? ' · ⏱ ' + Math.ceil(JB.t) + 's' : '');
      missionHudState.jobAngle = -rel;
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
    missionHudState.wpVisible = false;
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
      missionHudState.wpVisible = G.inside < 0;
      missionHudState.wpText = '📍 Destino · ' + (d | 0) + ' m';
    }
  }
}
