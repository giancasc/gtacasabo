/* ===== src/state.js — Estado consolidado GameState, constantes y persistencia ===== */

export const P_ = 48;
export const N = 8;
export const O = -192;
export const LIM_EXT = 190;
export const DEALERSHIP_BI = 4;
export const DEALERSHIP_BJ = 2;
export const DX = O + DEALERSHIP_BI * P_ + 24;
export const DZ = O + DEALERSHIP_BJ * P_ + 24;
export const YKX = DX - 0.5;
export const YKZ = DZ + 5.6;
export const YK_ANG = -Math.PI / 2;
export const LAMBO_X = DX - 0.5;
export const LAMBO_Z = DZ + 10.2;
export const LAMBO_ANG = -Math.PI / 2;
export const HURACAN_X = DX - 0.5;
export const HURACAN_Z = DZ + 14.8;
export const HURACAN_ANG = -Math.PI / 2;
export const MANSION_BI = 5;
export const MANSION_BJ = 2;
export const MX = O + MANSION_BI * P_ + 24;
export const MZ = O + MANSION_BJ * P_ + 24;
export const EVX = MX + 8.7;
export const EVZ = MZ + 10.2;
export const SAVEIRO_X = 499.5;
export const SAVEIRO_Z = 133.2;
export const SAVEIRO_ANG = 0;
export const CLE53_X = 588.0;
export const CLE53_Z = -280.0;
export const CLE53_ANG = -2.35;
export const SL_R129_X = 571.5;
export const SL_R129_Z = -191.25;
export const SL_R129_ANG = 0;
export const PAGANI_X = 124.0;
export const PAGANI_Z = 193.5;
export const PAGANI_ANG = Math.PI;
export const BMW_M1_X = 276.0;
export const BMW_M1_Z = 539.0;
export const BMW_M1_ANG = Math.PI / 2;
export const CORVETTE_X = 267.2;
export const CORVETTE_Z = 48.0;
export const CORVETTE_ANG = Math.PI;
export const KAMIKAZE_X = -132.0;
export const KAMIKAZE_Z = 101.2;
export const KAMIKAZE_ANG = 1.66;
export const DRAGON_X = 508.5;
export const DRAGON_Z = 110.6;
export const DRAGON_ANG = -Math.PI / 2;
export const GSXR_X = 276.0;
export const GSXR_Z = 542.6;
export const GSXR_ANG = Math.PI / 2;
export const SX0 = 2320;
export const SZ0 = 2000;
export const MAXS = 5;
export const MEV = 2;
export const PERSON_SCALE = 0.75;

export const DN = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];

export const $ = id => document.getElementById(id);
export const rnd = (a, b) => a + Math.random() * (b - a);
export const pick = a => a[(Math.random() * a.length) | 0];
export const cl = (v, a, b) => Math.max(a, Math.min(b, v));
export const es_ = x => { x = x < 0 ? 0 : x > 1 ? 1 : x; return x * x * (3 - 2 * x); };

/* Catálogo completo de ítems (base + armería + súper + electrónica + feria) */
export const ITEMS = {
  alf:     { e: '🍫', n: 'Alfajor', d: '+15 vida', p: 40, hp: 15 },
  mate:    { e: '🧉', n: 'Mate', d: '+8 vida', p: 25, hp: 8 },
  gas:     { e: '🥤', n: 'Gaseosa', d: '+10 vida', p: 30, hp: 10 },
  pizza:   { e: '🍕', n: 'Pizza', d: '+45 vida', p: 120, hp: 45 },
  bot:     { e: '🩹', n: 'Botiquín', d: '+60 vida', p: 110, hp: 60 },
  kush:    { e: '🌿', n: 'Kush', d: 'Relax 30s · +12 vida · máx 3', p: 90, hp: 12, fx: 30, max: 3, m: '😶‍🌫️ Te relajaste... (Kush)' },
  mari:    { e: '🍃', n: 'Marihuana', d: 'Relax 45s · +8 vida · máx 3', p: 60, hp: 8, fx: 45, max: 3, m: '😶‍🌫️ Te relajaste... (Marihuana)' },
  bate:    { e: '🏏', n: 'Bate', d: 'Objeto: golpes más fuertes', p: 220, eq: 1 },
  chal:    { e: '🦺', n: 'Chaleco', d: 'Objeto: armadura +50', p: 180, eq: 1 },
  pist:    { e: '🔫', n: 'Glock', d: 'Pistola 9mm · incluye 30 balas', p: 400, gun: 'pist', eq: 1 },
  esc:     { e: '💥', n: 'Escopeta', d: 'Corredera cal. 12 · corto alcance', p: 900, gun: 'esc', eq: 1 },
  smg:     { e: '🔇', n: 'Uzi Silenciada', d: 'Subfusil con silenciador · cadencia alta', p: 1400, gun: 'smg', eq: 1 },
  ak:      { e: '🔫', n: 'AK-47 Silenciada', d: 'Rifle de asalto con silenciador PBS-1 · alto daño y alcance', p: 2200, gun: 'ak', eq: 1 },
  muni:    { e: '📦', n: 'Munición', d: '+30 balas', p: 60, ammo: 30, eq: 1 },
  leche:   { e: '🥛', n: 'Leche', d: '+12 vida', p: 70, hp: 12 },
  pan:     { e: '🍞', n: 'Pan', d: '+14 vida', p: 50, hp: 14 },
  fideos:  { e: '🍝', n: 'Fideos', d: '+25 vida', p: 90, hp: 25 },
  arroz:   { e: '🍚', n: 'Arroz', d: '+22 vida', p: 80, hp: 22 },
  huevos:  { e: '🥚', n: 'Huevos', d: '+18 vida', p: 110, hp: 18 },
  carne:   { e: '🥩', n: 'Carne', d: '+40 vida', p: 260, hp: 40 },
  manzana: { e: '🍎', n: 'Manzana', d: '+10 vida', p: 30, hp: 10 },
  banana:  { e: '🍌', n: 'Banana', d: '+10 vida', p: 30, hp: 10 },
  queso:   { e: '🧀', n: 'Queso', d: '+16 vida', p: 140, hp: 16 },
  agua:    { e: '💧', n: 'Agua', d: '+8 vida', p: 45, hp: 8 },
  pucho:   { e: '🚬', n: 'Puchos', d: 'Relax 12s · -2 vida', p: 190, hp: -2, fx: 12, m: 'Te prendiste un pucho...' },
  palanca: { e: '🚬', n: 'Palanca', d: 'Equipá en mano y fumá · te lleva a otro plano', p: 450, max: 5, equipHold: 'palanca' },
  coca:    { e: '❄️', n: 'Cocaína', d: 'Velocidad 25s · -5 vida · máx 3', p: 320, hp: -5, sp: 25, max: 3, m: '⚡ Vas acelerado' },
  hero:    { e: '💉', n: 'Heroína', d: 'Relax 60s · +30 vida · máx 2', p: 450, hp: 30, fx: 60, max: 2, m: 'Todo va en cámara lenta...' },
  radio:   { e: '📻', n: 'Radio portátil', d: 'Escuchá música a pie · tocá para cambiar', p: 650, hp: 0, keep: 1, special: 'radio' },
  lint:    { e: '🔦', n: 'Linterna', d: 'Ilumina de noche · tocá para prender', p: 300, hp: 0, keep: 1, special: 'lint' },
  radioU:  { e: '📻', n: 'Radio usada', d: 'Feria · igual que la nueva', p: 350, hp: 0, keep: 1, special: 'radio' },
  lintU:   { e: '🔦', n: 'Linterna usada', d: 'Feria · ilumina de noche', p: 140, hp: 0, keep: 1, special: 'lint' },
  campera: { e: '🧥', n: 'Campera', d: 'Chaleco +30', p: 260, hp: 0, special: 'campera', m: '🧥 Abrigadito (+armadura)' },
  remN:    { e: '👕', n: 'Camiseta Nacional', d: 'Tricolor · +5 vida', p: 180, hp: 5, special: 'remN', m: '👕 ¡Vamo Nacional!' },
  remP:    { e: '👕', n: 'Camiseta Peñarol', d: 'Aurinegra · +5 vida', p: 180, hp: 5, special: 'remP', m: '👕 ¡Vamo Peñarol!' },
  zapas:   { e: '👟', n: 'Zapatillas', d: 'Velocidad 40s', p: 300, hp: 0, sp: 40, m: '👟 ¡Zapatillas nuevas!' },
  chori:   { e: '🌭', n: 'Choripán', d: '+30 vida', p: 70, hp: 30 },
  torta:   { e: '🥟', n: 'Torta frita', d: '+18 vida', p: 25, hp: 18 },
  biz:     { e: '🥐', n: 'Bizcocho', d: '+10 vida', p: 15, hp: 10 },
  chivi:   { e: '🥪', n: 'Chivito', d: '+45 vida', p: 110, hp: 45 },
  churro:  { e: '🍩', n: 'Churro', d: '+12 vida', p: 20, hp: 12 },
  jugo:    { e: '🧃', n: 'Jugo', d: '+8 vida', p: 20, hp: 8 },
  botF:    { e: '🩹', n: 'Botiquín', d: '+60 vida · feria', p: 65, hp: 60 },
  mateF:   { e: '🧉', n: 'Mate', d: '+8 vida · feria', p: 12, hp: 8 },
  buy_yk:      { e: '🚙', n: 'Black SUV Mercedes', d: 'Concesionaria · baja el cilindro y es tuya', p: 6000, dealershipCar: 'yk', eq: 1 },
  buy_lambo:   { e: '🏎️', n: 'Mercedes-AMG CLE 53', d: 'Concesionaria · baja el cilindro y es tuyo', p: 12000, dealershipCar: 'lambo', eq: 1 },
  buy_huracan: { e: '🏎️', n: 'Lamborghini Huracán', d: 'Concesionaria · widebody blanco y oro', p: 30000, dealershipCar: 'huracan', eq: 1 },
  cuotaPaper: { e: '📄', n: 'Boleta iPhone 19', d: 'Plan 12 cuotas de $7.000 · tocá para ver', p: 0, hp: 0, keep: 1, noSlot: 1, special: 'cuotaPaper' }
};

export const KIOSK = ['alf', 'mate', 'gas', 'bot', 'bate', 'chal'];
export const SUP = [
  'leche', 'pan', 'fideos', 'arroz', 'huevos', 'carne', 'manzana', 'banana', 'queso', 'agua',
  'pucho', 'alf', 'gas', 'mate'
];
export const GUN = {
  pist: { r: 45, cd: 0.35, sp: 0.05, n: 'Glock' },
  esc:  { r: 22, cd: 0.9,  sp: 0.35, n: 'Escopeta' },
  smg:  { r: 38, cd: 0.11, sp: 0.08, n: 'Uzi Silenciada' },
  ak:   { r: 60, cd: 0.14, sp: 0.045, n: 'AK-47 Silenciada' }
};

function makeEmptyInv() {
  const inv = {};
  for (const k in ITEMS) {
    if (!ITEMS[k].eq) inv[k] = 0;
  }
  return inv;
}

/* Vectores y colores scratch pre-alocados (cero alocaciones por frame) */
export const SCRATCH = {
  v1: new THREE.Vector3(),
  v2: new THREE.Vector3(),
  v3: new THREE.Vector3(),
  lk: new THREE.Vector3(),
  dv: new THREE.Vector3(),
  camTarget: new THREE.Vector3(),
  col: new THREE.Color(),
  dummy: new THREE.Object3D()
};

/* Estado consolidado único */
export const GameState = {
  G: {
    paused: 1,
    inside: -1,
    busy: 0,
    q: 2,
    res: 1,
    fps: 60,
    br: 1,
    slot: 0,
    pm: 0,
    started: 0,
    out: { x: O + 4 * P_ + 6, z: O + 3 * P_ + 10 },
    lim: LIM_EXT
  },
  O: {
    perf: 0,
    fps: 0,
    touchMode: 'auto',
    vol: 0.6,
    volMus: 1,
    volSfx: 1,
    muted: 0,
    skin: 'classic'
  },
  P: {
    x: O + 4 * P_ + 6,
    z: O + 3 * P_ + 10,
    y: 0.2,
    vy: 0,
    a: 0,
    hp: 100,
    money: 200,
    bank: 0,
    bankTx: [],
    inv: makeEmptyInv(),
    bat: 0,
    arm: 0,
    fx: 0,
    sp: 0,
    veh: null,
    pc: 0,
    pd: 0.34,
    ps: 1,
    ph: 0,
    guns: {},
    cur: null,
    ammo: 0,
    hold: 'fist',
    want: 0,
    enteringVeh: null,
    passenger: null,
    hailingBus: false,
    hailArmT: 0,
    busRide: null,
    ragdollT: 0,
    ragdollImmunity: 0,
    hasLeatherBag: false
  },
  SH: { s: null, t: 0, open: 0, pop: 0, ti: 0, cd: 0, cards: 0, txt: '' },
  SEAT: { on: 0, x: 0, y: 1.2 },
  LIGHT: { on: 0 },
  PR: { x: 0, z: 0, st: 0, pt: 1 },
  W: { ty: 'sol', cl: 0, rn: 0, w: 0, fg: 0, tt: 0, fl: 0, lt: 0 },
  MV: { g: [], nn: 0, np: 0, ann: 0, done: 0, lg: 0 },
  mansion: { hasDoorKey: 0, hasKey: 0 },
  anuelGarage: { hasKey: 0, open: 0 },
  dealership: { owned: { yk: 0, lambo: 0, huracan: 0 }, robbed: 0, alarmT: 0 },
  home: { assigned: 0, x: 0, z: 0, houseX: 0, houseZ: 0, outA: 0, modelId: 'casa_08', label: 'Mi Casa' },
  debt: { active: 0, item: 'iPhone 19', totalCuotas: 12, cuotaAmount: 7000, paidCuotas: 0, paperGiven: 0 },
  intro: { active: 0, phase: 'idle', t: 0, skipReq: 0 },
  race: {
    phase: 'idle',          // 'idle' | 'braking' | 'countdown' | 'racing' | 'finished'
    raceId: 0,
    opponentId: null,
    opponentName: '',
    candidateId: null,
    candidateName: '',
    canChallenge: false,
    role: null,             // 'initiator' | 'opponent' | null
    countdown: 0,           // 3 | 2 | 1 | 0
    goFlashT: 0,            // seconds remaining for '¡YA!' flash
    brakeStartMs: 0,
    countdownStartMs: 0,
    raceStartMs: 0,
    stopTarget: null,       // { x, z, yaw } aligned stop spot for local car
    laneSide: 0,            // -1 | +1
    finish: null,           // { x, z } | null
    route: null,            // [{ x, z }, ...] | null
    checkpoints: [],        // [{ x, z, r }, ...] mandatory sequential checkpoints
    nextCheckpointIdx: 0,   // 0..checkpoints.length
    oppCheckpointIdx: 0,
    missedFinishHintT: 0,   // seconds remaining for missed-checkpoint warning
    totalDist: 0,
    distLeft: 0,
    oppDistLeft: 0,
    winnerId: null,         // 'local' | peerId | null
    winnerName: '',
    resultText: '',
    resultT: 0
  },
  time: {
    T: 9,
    dayN: 0,
    pT: 9,
    last: performance.now(),
    elapsed: 0,
    FI: 1000 / 60,
    d0: new Date().getDay(),
    scale: 1,
    targetScale: 1
  },
  input: {
    keys: {},
    jx: 0,
    jy: 0,
    jid: null,
    did: null,
    lx: 0,
    run: 0,
    camYaw: 0,
    camPitch: 0,
    aiming: 0,
    firing: 0,
    handbrake: 0,
    wheelie: 0,
    horn: 0,
    vehLeft: 0,
    vehRight: 0,
    vehGas: 0,
    vehRev: 0,
    dragCooldown: 0,
    fp: 0
  },
  world: {
    colliders: [],
    LM: [],
    shops: [],
    vehs: [],
    npcs: [],
    cashes: [],
    leatherBags: [],
    cops: [],
    sp: [],
    DOORS: [],
    R_: [],
    GT: [],
    RADS: [],
    RDL: [],
    TUR: [],
    CATS: [],
    PL: [],
    FW: [],
    FQ: [],
    TR: [],
    TQ: [],
    fs: [],
    fc: [],
    sl: [],
    hb: [],
    hr: [],
    tr: [],
    cr: [],
    pl: [],
    lp: [],
    wn: [],
    dw: [],
    ex: [],
    radQueue: [],
    gates: [],
    palancaDoor: null,
    palancaShop: null
  },
  runtime: {
    pm: null,
    batM: null,
    palancaM: null,
    palancaDealer: null,
    palancaSmokeT: 0,
    zombiePlane: {
      active: 0,
      wave: 0,
      kills: 0,
      toSpawn: 0,
      spawnT: 0,
      intermissionT: 0,
      zombies: [],
      drops: [],
      savedLoadout: null
    },
    yk: null,
    ev: null,
    rolls: null,
    saveiro: null,
    cle53: null,
    sl_r129: null,
    pagani: null,
    bmw_m1: null,
    gsxr: null,
    supermoto: null,
    corvette: null,
    huracan: null,
    mansionBoss: null,
    mansionKeyDrop: null,
    BALL: null,
    JB: null,
    WP: null,
    rt: [],
    fOn: 0,
    fNote: -1,
    mOpen: 0,
    phO: 0,
    rVeh: null,
    radio: 1,
    eqT: 0,
    gcd: 0,
    tT: 150,
    cT: 5,
    fw: null,
    gt: 0,
    gdir: 1,
    ci: 0,
    cit: 0,
    mt: 0,
    lastFov: 62
  }
};

/* Alias semántico para el estado del jugador (comparte referencia exacta con GameState.P) */
GameState.player = GameState.P;

/* Registrar PR en RDL desde inicio */
GameState.world.RDL.push(GameState.PR);

/* Timers de juego (TQ) */
export function after(t, f) {
  GameState.world.TQ.push({ t, f });
}

export function tickTimers(dt) {
  const TQ = GameState.world.TQ;
  for (let i = TQ.length - 1; i >= 0; i--) {
    TQ[i].t -= dt;
    if (TQ[i].t <= 0) {
      const f = TQ[i].f;
      TQ.splice(i, 1);
      f();
    }
  }
}

export function clearTimers() {
  GameState.world.TQ.length = 0;
}

/* Utilidades de inventario */
export function usedSlots() {
  const inv = GameState.P.inv;
  let c = 0;
  for (const k in inv) {
    if (inv[k] > 0 && ITEMS[k] && !ITEMS[k].eq && !ITEMS[k].noSlot) c++;
  }
  return c;
}

export function isInvFull() {
  return usedSlots() >= MAXS;
}

export function ownsPortableRadio() {
  return GameState.P.inv.radio > 0 || GameState.P.inv.radioU > 0;
}

export function ownsFlashlight() {
  return GameState.P.inv.lint > 0 || GameState.P.inv.lintU > 0;
}

/* Partidos del estadio */
export function newMatch() {
  const nn = (Math.random() * 4) | 0;
  const np = (Math.random() * 4) | 0;
  const g = [];
  for (let i = 0; i < nn; i++) g.push([rnd(3, 88) | 0, 'n']);
  for (let i = 0; i < np; i++) g.push([rnd(3, 88) | 0, 'p']);
  g.sort((a, b) => a[0] - b[0]);
  GameState.MV = { g, nn, np, ann: 0, done: 0, lg: 0 };
}

export function isMatchDay() {
  return GameState.time.dayN % MEV === 0;
}

export function getMatchScore(m) {
  const g = GameState.MV.g;
  let n = 0, p = 0;
  for (let i = 0; i < g.length; i++) {
    if (g[i][0] <= m) {
      if (g[i][1] === 'n') n++;
      else p++;
    }
  }
  return [n, p];
}

export function currentWeekday() {
  return (GameState.time.dayN + GameState.time.d0) % 7;
}

/* Handlers de reset desacoplados */
const _resetHandlers = [];
export function registerResetHandler(fn) {
  _resetHandlers.push(fn);
}

export function resetWorldState() {
  const { G, P, SH, SEAT, LIGHT, PR, W, mansion, runtime, time } = GameState;
  clearTimers();
  SEAT.on = 0;
  LIGHT.on = 0;
  PR.st = 0;
  W.fl = 0;
  mansion.hasDoorKey = 0;
  mansion.hasKey = 0;
  if (GameState.anuelGarage) {
    GameState.anuelGarage.hasKey = 0;
    GameState.anuelGarage.open = 0;
  }
  GameState.hooks?.resetAnuelGarage?.();
  runtime.tT = 150;
  runtime.cT = 5;
  runtime.mt = 0;
  runtime.gcd = 0;
  runtime.eqT = 0;
  runtime.rVeh = null;
  runtime.fw = null;
  runtime.fNote = -1;
  runtime.palancaSmokeT = 0;
  GameState.hooks?.hidePalancaDealer?.();
  GameState.hooks?.onExitZombiePlane?.();
  GameState.hooks?.cancelActiveRace?.('reset');
  if (GameState.race) {
    Object.assign(GameState.race, {
      phase: 'idle',
      raceId: 0,
      opponentId: null,
      opponentName: '',
      candidateId: null,
      candidateName: '',
      canChallenge: false,
      role: null,
      countdown: 0,
      goFlashT: 0,
      brakeStartMs: 0,
      countdownStartMs: 0,
      raceStartMs: 0,
      stopTarget: null,
      laneSide: 0,
      finish: null,
      route: null,
      checkpoints: [],
      nextCheckpointIdx: 0,
      oppCheckpointIdx: 0,
      missedFinishHintT: 0,
      totalDist: 0,
      distLeft: 0,
      oppDistLeft: 0,
      winnerId: null,
      winnerName: '',
      resultText: '',
      resultT: 0
    });
  }
  P.hold = 'fist';
  P.sp = 0;
  P.pc = 0;
  P.fx = 0;
  P.veh = null;
  P.enteringVeh = null;
  P.passenger = null;
  P.want = 0;
  P.ragdollT = 0;
  P.ragdollImmunity = 0;
  P.hasLeatherBag = false;
  GameState.hooks?.stopAllRagdolls?.();
  if (runtime.pm) {
    runtime.pm.visible = true;
    runtime.pm.scale.setScalar(PERSON_SCALE);
    runtime.pm.rotation.set(0, 0, 0);
  }
  for (const v of GameState.world.vehs) {
    v.v = 0;
    v.wl = 0;
    v.wp = 0;
    v.wpVel = 0;
  }
  GameState.dealership.owned.yk = 0;
  GameState.dealership.owned.lambo = 0;
  GameState.dealership.owned.huracan = 0;
  GameState.dealership.robbed = 0;
  GameState.dealership.alarmT = 0;
  time.dayN = 0;
  time.pT = 9;
  time.scale = 1;
  time.targetScale = 1;
  newMatch();
  for (const fn of _resetHandlers) {
    try { fn(); } catch (e) { console.warn('reset handler', e); }
  }
  if (SH.open || SH.s) {
    SH.open = 0;
    SH.t = 0;
    SH.s = null;
  }
  G.busy = 0;
}

/* Persistencia: opciones y 3 slots + migración única gtac_mis */
export function loadOptions() {
  try {
    const raw = JSON.parse(localStorage.getItem('gtac_o'));
    if (raw) {
      if (raw.q != null) GameState.G.q = cl(raw.q | 0, 0, 3);
      if (raw.res != null) GameState.G.res = raw.res;
      if (raw.fps != null) GameState.G.fps = raw.fps;
      if (raw.br != null) GameState.G.br = raw.br;
      if (raw.touchMode) GameState.O.touchMode = raw.touchMode;
      if (raw.vol != null) GameState.O.vol = raw.vol;
      if (raw.volMus != null) GameState.O.volMus = raw.volMus;
      if (raw.volSfx != null) GameState.O.volSfx = raw.volSfx;
      if (raw.muted != null) GameState.O.muted = raw.muted ? 1 : 0;
      GameState.O.skin = (raw.skin === 'classic' || raw.skin === 'hoodie_cargo' || raw.skin === 'capucha_lentes') ? raw.skin : 'classic';
    }
  } catch (_) {}
  try {
    const p = localStorage.getItem('gtac_perf');
    if (p !== null) GameState.O.perf = +p ? 1 : 0;
    const f = localStorage.getItem('gtac_fps');
    if (f !== null) GameState.O.fps = +f ? 1 : 0;
  } catch (_) {}
}

export function saveOptions() {
  try {
    const { G, O: Opt } = GameState;
    localStorage.setItem('gtac_o', JSON.stringify({
      q: G.q, res: G.res, fps: G.fps, br: G.br,
      touchMode: Opt.touchMode, vol: Opt.vol, volMus: Opt.volMus, volSfx: Opt.volSfx, muted: Opt.muted,
      skin: Opt.skin || 'classic'
    }));
    localStorage.setItem('gtac_perf', String(Opt.perf ? 1 : 0));
    localStorage.setItem('gtac_fps', String(Opt.fps ? 1 : 0));
  } catch (_) {}
}

export function loadSlot(i) {
  try {
    return JSON.parse(localStorage.getItem('gtac_s' + i));
  } catch (_) {
    return null;
  }
}

export function saveSlot(i, sayFn) {
  const { G, P, W, PR, mansion, time, runtime } = GameState;
  const o = G.inside >= 0 ? G.out : P;
  const savedLo = (G.inside === 10 && runtime.zombiePlane && runtime.zombiePlane.savedLoadout) ? runtime.zombiePlane.savedLoadout : null;
  try {
    localStorage.setItem('gtac_s' + i, JSON.stringify({
      x: o.x, z: o.z, a: P.a, hp: P.hp, money: P.money,
      bank: P.bank | 0, bankTx: Array.isArray(P.bankTx) ? P.bankTx.slice(-20) : [],
      inv: P.inv, bat: P.bat, arm: P.arm,
      guns: savedLo ? savedLo.guns : P.guns,
      cur: savedLo ? savedLo.cur : P.cur,
      ammo: savedLo ? savedLo.ammo : P.ammo,
      hasLeatherBag: !!P.hasLeatherBag,
      T: time.T, dayN: time.dayN, wx: W.ty, prt: PR.st,
      mansion: { hasDoorKey: mansion.hasDoorKey ? 1 : 0, hasKey: mansion.hasKey ? 1 : 0 },
      anuelGarage: {
        hasKey: GameState.anuelGarage && GameState.anuelGarage.hasKey ? 1 : 0,
        open: GameState.anuelGarage && GameState.anuelGarage.open ? 1 : 0
      },
      dealership: {
        yk: GameState.dealership.owned.yk ? 1 : 0,
        lambo: GameState.dealership.owned.lambo ? 1 : 0,
        huracan: GameState.dealership.owned.huracan ? 1 : 0
      },
      home: GameState.home.assigned ? {
        assigned: 1,
        x: GameState.home.x,
        z: GameState.home.z,
        houseX: GameState.home.houseX,
        houseZ: GameState.home.houseZ,
        outA: GameState.home.outA || 0,
        modelId: GameState.home.modelId || 'casa_08'
      } : { assigned: 0 },
      debt: {
        active: GameState.debt.active ? 1 : 0,
        paidCuotas: Math.max(0, GameState.debt.paidCuotas | 0),
        paperGiven: GameState.debt.paperGiven ? 1 : 0
      },
      t: Date.now()
    }));
    if (sayFn) sayFn('💾 Guardado en espacio ' + (i + 1));
  } catch (_) {
    if (sayFn) sayFn('No se pudo guardar');
  }
}

export function newGame() {
  resetWorldState();
  const { P, G, time, input } = GameState;
  Object.assign(P, {
    x: O + 4 * P_ + 6, z: O + 3 * P_ + 10, y: 0.2, vy: 0, a: 0,
    hp: 100, money: 200, bank: 0, bankTx: [], bat: 0, arm: 0, fx: 0, sp: 0,
    hold: 'fist', veh: null, enteringVeh: null, guns: {}, cur: null, ammo: 0, want: 0,
    ragdollT: 0, ragdollImmunity: 0, hasLeatherBag: false
  });
  for (const k in P.inv) P.inv[k] = 0;
  time.T = 9;
  GameState.dealership.owned.yk = 0;
  GameState.dealership.owned.lambo = 0;
  GameState.dealership.owned.huracan = 0;
  GameState.dealership.robbed = 0;
  GameState.dealership.alarmT = 0;
  GameState.home.assigned = 0;
  GameState.debt.active = 1;
  GameState.debt.paidCuotas = 0;
  GameState.debt.paperGiven = 0;
  GameState.intro.active = 0;
  GameState.intro.phase = 'idle';
  GameState.intro.t = 0;
  GameState.intro.skipReq = 0;
  time.dayN = 0;
  time.pT = 9;
  input.camYaw = 0;
  input.camPitch = 0;
  input.aiming = 0;
  input.firing = 0;
  GameState.hooks?.assignRandomHome?.();
}

export function applySave(s, onSlabFn, validWeatherMap) {
  resetWorldState();
  const { P, G, W, PR, time, input } = GameState;
  const sx = s.x ?? (O + 4 * P_ + 6);
  const sz = s.z ?? (O + 3 * P_ + 10);
  Object.assign(P, {
    x: sx, z: sz, y: onSlabFn ? onSlabFn(sx, sz) : 0.2, vy: 0,
    a: s.a || 0, hp: s.hp ?? 100, money: s.money ?? 200,
    bank: Math.max(0, s.bank | 0),
    bankTx: Array.isArray(s.bankTx) ? s.bankTx.slice(-20) : [],
    bat: s.bat || 0, arm: s.arm || 0,
    guns: Object.assign({}, s.guns || {}),
    cur: s.cur || null, ammo: s.ammo || 0,
    hold: s.cur || 'fist', enteringVeh: null, want: 0,
    ragdollT: 0, ragdollImmunity: 0, hasLeatherBag: !!s.hasLeatherBag
  });
  input.camYaw = P.a;
  input.camPitch = 0;
  input.aiming = 0;
  input.firing = 0;
  for (const k in P.inv) P.inv[k] = 0;
  if (s.inv && typeof s.inv === 'object') {
    for (const k in s.inv) {
      if (ITEMS[k] && k in P.inv) P.inv[k] = s.inv[k] | 0;
    }
  }
  time.T = Number.isFinite(s.T) ? s.T : 9;
  if (s.dayN != null) {
    time.dayN = s.dayN;
    time.pT = time.T;
  }
  W.ty = 'sol';
  W.cl = 0;
  W.rn = 0;
  W.w = 0;
  W.fg = 0;
  W.fl = 0;
  PR.st = s.prt || 0;
  if (s.mansion && typeof s.mansion === 'object') {
    GameState.mansion.hasDoorKey = s.mansion.hasDoorKey ? 1 : 0;
    GameState.mansion.hasKey = s.mansion.hasKey ? 1 : 0;
  }
  if (s.anuelGarage && typeof s.anuelGarage === 'object') {
    GameState.anuelGarage.hasKey = s.anuelGarage.hasKey ? 1 : 0;
    GameState.anuelGarage.open = s.anuelGarage.open ? 1 : 0;
    GameState.hooks?.setAnuelGarageOpen?.(!!GameState.anuelGarage.open, true);
  }
  if (s.dealership && typeof s.dealership === 'object') {
    GameState.dealership.owned.yk = s.dealership.yk ? 1 : 0;
    GameState.dealership.owned.lambo = s.dealership.lambo ? 1 : 0;
    GameState.dealership.owned.huracan = s.dealership.huracan ? 1 : 0;
  }
  if (s.home && typeof s.home === 'object' && s.home.assigned) {
    Object.assign(GameState.home, {
      assigned: 1,
      x: s.home.x,
      z: s.home.z,
      houseX: s.home.houseX ?? s.home.x,
      houseZ: s.home.houseZ ?? s.home.z,
      outA: s.home.outA || 0,
      modelId: s.home.modelId || 'casa_08',
      label: 'Mi Casa'
    });
  } else {
    GameState.home.assigned = 0;
  }
  if (s.debt && typeof s.debt === 'object') {
    GameState.debt.active = s.debt.active ? 1 : 0;
    GameState.debt.paidCuotas = Math.min(GameState.debt.totalCuotas, Math.max(0, s.debt.paidCuotas | 0));
    GameState.debt.paperGiven = s.debt.paperGiven ? 1 : 0;
    if (GameState.debt.paperGiven && !P.inv.cuotaPaper) P.inv.cuotaPaper = 1;
  } else {
    GameState.debt.active = 0;
    GameState.debt.paidCuotas = 0;
    GameState.debt.paperGiven = 0;
  }
  GameState.intro.active = 0;
  GameState.intro.phase = 'idle';
  GameState.intro.t = 0;
  GameState.intro.skipReq = 0;
  GameState.hooks?.syncMansion?.();
  GameState.hooks?.syncMansionBoss?.();
  GameState.hooks?.syncDealership?.();
  GameState.hooks?.syncHomeMarker?.();
  GameState.hooks?.syncPlayerLeatherBag?.();
}

newMatch();
