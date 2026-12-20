/* ===== src/audio.js — Motor Web Audio 3-bus + Compressor, streaming <audio> MP3, radio 3D y SFX procedurales ===== */
import { GameState, $, rnd, cl, registerResetHandler } from './state.js';
import { MENU_MUSIC_META, createMenuMusicController } from './menuMusic.js';

export const ST = [
  { n: 'Apagada' },
  { n: 'Black SUV', mp3: 'assets/audio/bsuv.mp3' },
  { n: 'Frutiger Aero x Cumbia', mp3: 'assets/audio/frut.mp3' },
  { n: 'Wachiturros · Tirate un paso', mp3: 'assets/audio/wach.mp3' },
  { n: '¿Quién va a cantar?', mp3: 'assets/audio/qvc.mp3' },
  { n: 'Rada · Muriendo de plena', mp3: 'assets/audio/rada.mp3' },
  { n: 'Cosmic Kid · Cashback', mp3: 'assets/audio/cash.mp3' },
  { n: 'Rvssian · Santa', mp3: 'assets/audio/sant.mp3' },
  { n: 'Duki · Sudaca', mp3: 'assets/audio/suda.mp3' },
  { n: 'YSY A · Siempre es Viernes', mp3: 'assets/audio/vier.mp3' }
];

export const MENU_TRACK = {
  ...MENU_MUSIC_META,
  b: MENU_MUSIC_META.bpm,
  procedural: true
};

const menuMusic = createMenuMusicController();

/* Contexto, sub-buses y compresor maestro */
let AC = null, MG = null, COMP = null;
let BUS_SFX = null, BUS_MUS = null, BUS_AMB = null;
let RDB = null, RDBass = null, RDCab = null, RDMid = null, RDF = null, RDP = null, NBF = null;
let OUT = null, ag = null, mpG = null;
let unl = 0;

let mode = null, step = 0, nextT = 0;
let activeAudioEl = null, activeAudioUrl = null;
const mpCache = new Map();

/* Audio 3D dedicado para la música siempre-activa del Peugeot del NPC */
let npcPeuAudio = null; // { el, src, g, f, p, url }

/* Motores procedurales */
const EPR = {
  car:      { f0: 60,  f1: 112, c0: 420, c1: 1700, sub: 0.55, lf0: 9,  lf1: 26, g: 1,    n: 4, vm: 36 },
  moto:     { f0: 92,  f1: 250, c0: 700, c1: 3000, sub: 0.25, lf0: 16, lf1: 48, g: 0.9,  n: 5, vm: 34 },
  yukon:    { f0: 50,  f1: 96,  c0: 360, c1: 1400, sub: 0.7,  lf0: 8,  lf1: 23, g: 1.1,  n: 4, vm: 40 },
  truck:    { f0: 42,  f1: 78,  c0: 300, c1: 950,  sub: 0.8,  lf0: 7,  lf1: 17, g: 1.15, n: 3, vm: 18 },
  bus:      { f0: 36,  f1: 68,  c0: 260, c1: 860,  sub: 0.9,  lf0: 6,  lf1: 15, g: 1.2,  n: 4, vm: 24 },
  electric: { electric: true, f0: 140, f1: 760, c0: 900, c1: 4200, sub: 0.35, lf0: 6, lf1: 24, g: 0.75, n: 1, vm: 54 }
};
const ENG = new Map();
let engAcc = 0, engPV = null;
const WSC = (() => {
  const c = new Float32Array(256);
  for (let i = 0; i < 256; i++) c[i] = Math.tanh((i / 128 - 1) * 2.6);
  return c;
})();

/* Nodos continuos: clima, derrape, sirena policial, hinchada */
let wxSnd = null;
let skidNode = null;
let sirenNode = null;
let crowdNode = null;
let extSirenT = 0;
let crowdExt = null;
let crowdExtT = 0;

/* Ambiente ciudad */
let aT = 8, bdT = 0;
let seqAcc = 0, spaceAcc = 0, modeAcc = 0;
let _menuVisible = () => false;
let _loadingVisible = () => !!(GameState.runtime && GameState.runtime.loading);

/* ---------- Persistencia defensiva en gtac_o (sin pisar claves existentes) ---------- */
function persistAudioOptions() {
  try {
    const Opt = GameState.O;
    let data = {};
    try {
      const raw = JSON.parse(localStorage.getItem('gtac_o'));
      if (raw && typeof raw === 'object') data = raw;
    } catch (_) {}
    data.vol = Opt.vol;
    data.volMus = Opt.volMus;
    data.volSfx = Opt.volSfx;
    data.muted = Opt.muted ? 1 : 0;
    localStorage.setItem('gtac_o', JSON.stringify(data));
  } catch (_) {}
}

function syncFallbackAudioElements() {
  const Opt = GameState.O;
  const effVol = Opt.muted ? 0 : cl(Opt.vol * Opt.volMus, 0, 1);
  for (const entry of mpCache.values()) {
    if (entry && entry.el && !entry.src) {
      entry.el.muted = !!Opt.muted;
      entry.el.volume = effVol;
    }
  }
}

function applyGainSmooth(gainNode, targetVal, tc = 0.025) {
  if (!gainNode) return;
  if (AC) {
    gainNode.gain.setTargetAtTime(targetVal, AC.currentTime, tc);
  } else {
    gainNode.gain.value = targetVal;
  }
}

function applyBusGains(tc = 0.025) {
  const Opt = GameState.O;
  const vol = cl(Number.isFinite(Opt.vol) ? Opt.vol : 0.6, 0, 1);
  const volMus = cl(Number.isFinite(Opt.volMus) ? Opt.volMus : 1, 0, 1);
  const volSfx = cl(Number.isFinite(Opt.volSfx) ? Opt.volSfx : 1, 0, 1);
  Opt.vol = vol;
  Opt.volMus = volMus;
  Opt.volSfx = volSfx;
  applyGainSmooth(MG, Opt.muted ? 0 : vol, tc);
  applyGainSmooth(BUS_MUS, volMus, tc);
  applyGainSmooth(BUS_SFX, volSfx, tc);
  applyGainSmooth(BUS_AMB, volSfx, tc);
  syncFallbackAudioElements();
}

/* ---------- Exports públicos de control ---------- */
export function isAudioUnlocked() { return !!unl; }
export function getMasterGain() { return MG; }
export function getMusicBus() {
  return { ctx: AC, bus: BUS_MUS, unlocked: () => !!unl };
}
export function stopMenuAudioImmediate() {
  menuMusic.stop(0.14);
  setMode(null);
  silenceContinuousFx();
}

export function setMasterVolume(v) {
  const nv = cl(Number(v), 0, 1);
  if (!Number.isFinite(nv)) return;
  GameState.O.vol = nv;
  applyBusGains(0.025);
  persistAudioOptions();
}

export function isMuted() {
  return !!GameState.O.muted;
}

export function toggleMute() {
  GameState.O.muted = GameState.O.muted ? 0 : 1;
  applyBusGains(0.025);
  persistAudioOptions();
  return !!GameState.O.muted;
}

export function setBusVolumes(opts = {}) {
  const Opt = GameState.O;
  if (opts && typeof opts === 'object') {
    if (opts.vol != null && Number.isFinite(+opts.vol)) Opt.vol = cl(+opts.vol, 0, 1);
    if (opts.volMus != null && Number.isFinite(+opts.volMus)) Opt.volMus = cl(+opts.volMus, 0, 1);
    if (opts.volSfx != null && Number.isFinite(+opts.volSfx)) Opt.volSfx = cl(+opts.volSfx, 0, 1);
    if (opts.muted != null) Opt.muted = opts.muted ? 1 : 0;
  }
  applyBusGains(0.025);
  persistAudioOptions();
}

export function getBusVolumes() {
  const Opt = GameState.O;
  return {
    vol: Opt.vol,
    volMus: Opt.volMus,
    volSfx: Opt.volSfx,
    muted: !!Opt.muted
  };
}

export function suspendAudio() {
  if (AC && AC.state === 'running') AC.suspend();
  if (activeAudioEl && !activeAudioEl.paused) activeAudioEl.pause();
  if (npcPeuAudio && npcPeuAudio.el && !npcPeuAudio.el.paused) npcPeuAudio.el.pause();
}

export function resumeAudio() {
  if (unl && AC && AC.state === 'suspended') AC.resume();
  if (unl && activeAudioEl && activeAudioUrl && activeAudioEl.paused && !document.hidden) {
    activeAudioEl.play().catch(() => {});
  }
  syncNpcPeugeotAudio();
}

/* ---------- Primitivas de síntesis ---------- */
export function tn(f, d, ty, v, at, fe) {
  if (!AC || !unl) return;
  at = at || 0;
  const t = AC.currentTime + at;
  const o = AC.createOscillator(), g = AC.createGain();
  o.type = ty || 'square';
  o.frequency.setValueAtTime(Math.max(10, f), t);
  if (fe) o.frequency.exponentialRampToValueAtTime(Math.max(10, fe), t + d);
  g.gain.setValueAtTime(Math.max(0.0001, v || 0.1), t);
  g.gain.exponentialRampToValueAtTime(0.001, t + d);
  o.connect(g);
  g.connect(OUT || BUS_SFX || MG);
  o.start(t);
  o.stop(t + d + 0.05);
}

export function nz(d, v, fq, at, ft, q) {
  if (!AC || !unl || !NBF) return;
  at = at || 0;
  const t = AC.currentTime + at;
  const s = AC.createBufferSource(), f = AC.createBiquadFilter(), g = AC.createGain();
  s.buffer = NBF;
  s.loop = true;
  f.type = ft || 'lowpass';
  f.frequency.setValueAtTime(fq || 1500, t);
  if (q) f.Q.value = q;
  g.gain.setValueAtTime(Math.max(0.0001, v || 0.3), t);
  g.gain.exponentialRampToValueAtTime(0.001, t + d);
  s.connect(f);
  f.connect(g);
  g.connect(OUT || BUS_SFX || MG);
  s.start(t);
  s.stop(t + d + 0.05);
}

function nzSweep(d, v, f0, f1, ft = 'bandpass', q = 1.6, at = 0) {
  if (!AC || !unl || !NBF) return;
  const t = AC.currentTime + at;
  const s = AC.createBufferSource(), f = AC.createBiquadFilter(), g = AC.createGain();
  s.buffer = NBF;
  s.loop = true;
  f.type = ft;
  f.Q.value = q;
  f.frequency.setValueAtTime(Math.max(40, f0), t);
  f.frequency.exponentialRampToValueAtTime(Math.max(40, f1), t + d);
  g.gain.setValueAtTime(0.001, t);
  g.gain.linearRampToValueAtTime(v, t + Math.min(0.02, d * 0.25));
  g.gain.exponentialRampToValueAtTime(0.001, t + d);
  s.connect(f);
  f.connect(g);
  g.connect(OUT || BUS_SFX || MG);
  s.start(t);
  s.stop(t + d + 0.04);
}

/* ---------- Banco de SFX procedurales ---------- */
export const SFX = {
  /* Armas */
  shot: () => {
    nz(0.14, 0.48, 2200, 0, 'bandpass', 1.1);
    nz(0.13, 0.36, 900, 0, 'lowpass');
    tn(220, 0.09, 'sawtooth', 0.24, 0, 52);
  },
  smg: () => {
    /* Disparo silenciado seco para Uzi con silenciador */
    nz(0.042, 0.16, 2600, 0, 'bandpass', 2.2);
    nz(0.032, 0.10, 4800, 0, 'highpass');
    tn(190, 0.032, 'triangle', 0.10, 0, 75);
    tn(1100, 0.015, 'sine', 0.04, 0.012, 420);
  },
  ak: () => {
    /* Disparo silenciado nítido y con cuerpo de AK-47 7.62mm con PBS-1 ("PFFW-TCHK") */
    nzSweep(0.11, 0.65, 3200, 900, 'bandpass', 1.1, 0);
    nz(0.085, 0.34, 2800, 0, 'highpass');
    nz(0.095, 0.36, 950, 0, 'lowpass');
    tn(210, 0.085, 'triangle', 0.38, 0, 56);
    tn(125, 0.095, 'sine', 0.32, 0, 44);
    /* Golpe mecánico metálico del cerrojo AK */
    nz(0.032, 0.24, 3800, 0.022, 'bandpass', 2.2);
    tn(1350, 0.022, 'triangle', 0.14, 0.022, 520);
  },
  shotgun: () => {
    nz(0.38, 0.62, 680, 0, 'lowpass');
    nz(0.22, 0.45, 1650, 0, 'bandpass', 0.9);
    tn(115, 0.26, 'sawtooth', 0.42, 0, 30);
    tn(85, 0.32, 'sine', 0.36, 0, 26);
    /* Corredera (pump-action) en 2 tiempos: "CHK" atrás (0.28s) + "CHK" adelante (0.43s) */
    nz(0.065, 0.26, 2600, 0.28, 'bandpass', 2.4);
    tn(460, 0.045, 'triangle', 0.12, 0.285, 210);
    nz(0.075, 0.30, 1950, 0.43, 'bandpass', 2.0);
    tn(340, 0.055, 'triangle', 0.16, 0.435, 140);
  },
  empty: () => {
    tn(1600, 0.025, 'square', 0.12, 0, 1250);
    nz(0.02, 0.09, 3600, 0, 'highpass');
  },
  bulletImpact: (matType = 'concrete') => {
    const p = rnd(0.88, 1.15);
    if (matType === 'metal') {
      nz(0.045, 0.22, 3400 * p, 0, 'bandpass', 2.6);
      tn(2400 * p, 0.065, 'triangle', 0.16, 0, 980 * p);
      if (Math.random() < 0.45) {
        /* Rebote metálico agudo sutil */
        tn(3200 * p, 0.14, 'sine', 0.075, 0.012, 1150 * p);
      }
    } else if (matType === 'glass') {
      nz(0.14, 0.28, 5200 * p, 0, 'highpass');
      tn(3900 * p, 0.055, 'triangle', 0.11, 0, 2200 * p);
      tn(5100 * p, 0.07, 'sine', 0.08, 0.025, 2900 * p);
    } else if (matType === 'tire') {
      tn(150 * p, 0.07, 'sine', 0.24, 0, 48);
      nzSweep(0.28, 0.22, 3600 * p, 1200 * p, 'bandpass', 1.8, 0.015);
    } else if (matType === 'wood') {
      nz(0.055, 0.22, 1350 * p, 0, 'bandpass', 1.7);
      tn(210 * p, 0.055, 'triangle', 0.18, 0, 82);
    } else if (matType === 'dirt') {
      nz(0.065, 0.18, 620 * p, 0, 'lowpass');
      tn(115 * p, 0.06, 'sine', 0.16, 0, 45);
    } else {
      /* Concreto / asfalto */
      nz(0.05, 0.22, 2300 * p, 0, 'bandpass', 1.6);
      tn(340 * p, 0.04, 'triangle', 0.13, 0, 120);
      if (Math.random() < 0.22) {
        tn(2700 * p, 0.11, 'sine', 0.055, 0.01, 1050 * p);
      }
    }
  },
  explosion: () => {
    nz(1.05, 0.72, 420, 0, 'lowpass');
    nzSweep(0.75, 0.48, 1600, 220, 'bandpass', 0.9, 0.02);
    tn(95, 0.68, 'sawtooth', 0.46, 0, 24);
    tn(62, 0.82, 'sine', 0.52, 0, 20);
    nz(0.35, 0.26, 2600, 0.08, 'highpass');
  },
  hitmarker: (isHead = false) => {
    if (isHead) {
      tn(2250, 0.045, 'triangle', 0.15, 0, 1650);
      tn(3150, 0.055, 'sine', 0.12, 0.028, 2400);
    } else {
      tn(1450, 0.032, 'triangle', 0.10, 0, 920);
    }
  },
  swing: () => {
    nzSweep(0.12, 0.2, 720, 310, 'bandpass', 1.8);
  },
  uppercutSwing: () => {
    nzSweep(0.18, 0.26, 260, 880, 'bandpass', 1.6, 0.04);
    tn(125, 0.14, 'sine', 0.12, 0.02, 210);
  },
  uppercutHit: () => {
    tn(135, 0.18, 'sine', 0.44, 0, 38);
    tn(260, 0.09, 'triangle', 0.28, 0, 75);
    nz(0.13, 0.46, 980, 0, 'bandpass', 1.3);
    nz(0.05, 0.24, 2400, 0, 'highpass');
  },
  bat: () => {
    nzSweep(0.16, 0.28, 460, 190, 'bandpass', 1.5);
    tn(180, 0.12, 'sine', 0.09, 0, 85);
  },
  batHit: () => {
    tn(165, 0.13, 'triangle', 0.36, 0, 50);
    tn(680, 0.065, 'sine', 0.2, 0, 320);
    nz(0.09, 0.38, 1450, 0, 'bandpass', 1.4);
  },

  /* Movimiento y colisiones */
  step: (hard) => {
    const pitch = rnd(0.88, 1.14);
    if (hard) {
      nz(0.045, 0.13, 1280 * pitch, 0, 'bandpass', 2.0);
      tn(110 * pitch, 0.05, 'sine', 0.11, 0, 48);
    } else {
      nz(0.055, 0.1, 660 * pitch, 0, 'lowpass');
      tn(85 * pitch, 0.05, 'sine', 0.08, 0, 40);
    }
  },
  jump: () => {
    tn(140, 0.11, 'sine', 0.12, 0, 310);
    nzSweep(0.09, 0.12, 520, 1150, 'bandpass', 1.5);
  },
  land: (speed) => {
    const k = cl((Number.isFinite(speed) ? Math.abs(speed) : 6) / 14, 0.25, 1.3);
    tn(115, 0.09 + 0.05 * k, 'sine', 0.18 * k, 0, 38);
    nz(0.08 + 0.03 * k, 0.17 * k, 650 + 380 * k, 0, 'lowpass');
  },
  crash: (speed) => {
    const k = cl((Number.isFinite(speed) ? Math.abs(speed) : 14) / 30, 0.22, 1.25);
    tn(95, 0.18 + 0.14 * k, 'triangle', 0.36 * k, 0, 28);
    nz(0.16 + 0.14 * k, 0.36 * k, 1350, 0, 'bandpass', 1.3);
    nz(0.14 + 0.1 * k, 0.32 * k, 420, 0, 'lowpass');
    if (k > 0.45) {
      nz(0.2, 0.18 * k, 3200, 0.025, 'highpass');
      tn(520, 0.14, 'sawtooth', 0.1 * k, 0.02, 210);
    }
  },
  doorOpen: (vehType = 'car') => {
    if (vehType === 'bus') {
      /* Puerta neumática de ómnibus: siseo de aire + destrabe mecánico */
      nzSweep(0.28, 0.2, 4200, 1400, 'bandpass', 2.2, 0);
      tn(240, 0.065, 'triangle', 0.14, 0.04, 145);
      nz(0.055, 0.15, 1300, 0.05, 'bandpass', 2.4);
      return;
    }
    const heavy = vehType === 'truck' || vehType === 'yukon' || vehType === 'rolls';
    const fMul = heavy ? 0.86 : 1.0;
    /* 1. Perilla / manija levantándose (click metálico/plástico agudo) */
    tn(1950 * fMul, 0.022, 'triangle', 0.12, 0, 1180 * fMul);
    nz(0.018, 0.18, 3800 * fMul, 0, 'highpass');
    /* 2. Mecanismo / pestillo destrabando (clack mecánico seco) */
    tn(680 * fMul, 0.036, 'square', 0.11, 0.045, 310 * fMul);
    nz(0.032, 0.22, 1650 * fMul, 0.045, 'bandpass', 2.6);
    tn(195 * fMul, 0.055, 'sine', 0.15, 0.05, 92 * fMul);
    /* 3. Despegue de burlete y movimiento leve de bisagra */
    nzSweep(0.11, heavy ? 0.1 : 0.08, 580 * fMul, 1020 * fMul, 'bandpass', 2.0, 0.09);
  },
  doorClose: (vehType = 'car') => {
    if (vehType === 'bus') {
      /* Cierre neumático de ómnibus: golpe de hojas con goma + descarga breve */
      nz(0.14, 0.14, 2400, 0, 'bandpass', 1.8);
      tn(118, 0.14, 'sine', 0.28, 0.04, 42);
      nz(0.10, 0.24, 520, 0.04, 'lowpass');
      nz(0.03, 0.16, 1900, 0.05, 'bandpass', 2.2);
      return;
    }
    const heavy = vehType === 'truck' || vehType === 'yukon' || vehType === 'rolls';
    /* 1. Traba metálica al hacer contacto con el marco */
    nz(heavy ? 0.024 : 0.02, heavy ? 0.2 : 0.18, heavy ? 2200 : 2500, 0, 'bandpass', 2.1);
    tn(heavy ? 420 : 510, 0.028, 'triangle', heavy ? 0.14 : 0.12, 0, heavy ? 160 : 210);
    /* 2. Golpe grave de chapa + compresión de cabina */
    tn(heavy ? 98 : 126, heavy ? 0.17 : 0.13, 'sine', heavy ? 0.42 : 0.34, 0.011, heavy ? 34 : 42);
    tn(heavy ? 152 : 195, heavy ? 0.10 : 0.08, 'triangle', heavy ? 0.22 : 0.18, 0.011, heavy ? 54 : 72);
    nz(heavy ? 0.13 : 0.10, heavy ? 0.34 : 0.28, heavy ? 340 : 430, 0.011, 'lowpass');
    /* 3. Click seco del pestillo trabando */
    nz(0.02, heavy ? 0.18 : 0.15, heavy ? 2800 : 3100, heavy ? 0.035 : 0.028, 'highpass');
  },
  door: (vehType = 'car') => SFX.doorClose(vehType),
  gatePush: (k = 0.6) => {
    const v = cl(k, 0.25, 1);
    nz(0.08, 0.14 * v, 1400, 0, 'bandpass', 2.2);
    tn(260, 0.12, 'triangle', 0.12 * v, 0, 190);
  },
  electricGate: (opening = true) => {
    tn(opening ? 150 : 210, 0.32, 'sine', 0.09, 0, opening ? 235 : 135);
    nz(0.28, 0.06, 620, 0, 'bandpass', 1.6);
  },
  horn: () => {
    if (!AC || !unl) return;
    const t = AC.currentTime;
    const dur = 0.34;
    const f = AC.createBiquadFilter();
    const g = AC.createGain();
    f.type = 'lowpass';
    f.frequency.value = 1750;
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(0.14, t + 0.018);
    g.gain.setValueAtTime(0.14, t + dur - 0.05);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    f.connect(g);
    g.connect(OUT || BUS_SFX || MG);
    for (const freq of [390, 490]) {
      const o = AC.createOscillator();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(freq, t);
      o.connect(f);
      o.start(t);
      o.stop(t + dur + 0.03);
    }
  },

  /* Clásicos preservados y mejorados */
  boom: () => { nz(0.7, 0.5, 500); tn(90, 0.5, 'sine', 0.4, 0, 30); },
  punch: () => { nz(0.1, 0.4, 700); tn(110, 0.1, 'sine', 0.3, 0, 50); },
  cash: () => { tn(880, 0.08, 'square', 0.08); tn(1320, 0.15, 'square', 0.08, 0.07); },
  ouch: () => tn(300, 0.2, 'sawtooth', 0.12, 0, 120),
  notif: () => { tn(880, 0.12, 'sine', 0.2); tn(1175, 0.2, 'sine', 0.2, 0.13); tn(1568, 0.3, 'sine', 0.18, 0.28); },
  launch: () => nz(0.6, 0.12, 3000, 0, 'bandpass'),
  click: () => {
    tn(960, 0.032, 'triangle', 0.1, 0, 620);
    nz(0.015, 0.06, 2800, 0, 'highpass');
  },
  roar: () => nz(1.6, 0.3, 1200, 0, 'bandpass'),
  meow: () => tn(700, 0.35, 'triangle', 0.1, 0, 420),
  knife: () => nz(0.12, 0.25, 5000, 0, 'highpass'),
  breaker: () => {
    nz(0.06, 0.28, 1900, 0, 'bandpass', 2.2);
    tn(180, 0.08, 'square', 0.16, 0, 55);
    tn(260, 0.42, 'sine', 0.14, 0.04, 48);
    nz(0.18, 0.16, 3600, 0.02, 'highpass');
  },
  forceDoor: () => {
    nz(0.14, 0.38, 1400, 0, 'bandpass', 1.4);
    tn(145, 0.16, 'sawtooth', 0.22, 0, 52);
    nz(0.18, 0.32, 820, 0.16, 'lowpass');
    tn(210, 0.14, 'triangle', 0.18, 0.16, 70);
  },
  locked: () => {
    tn(220, 0.07, 'square', 0.12, 0, 180);
    tn(175, 0.09, 'square', 0.12, 0.09, 140);
  },
  keyPickup: () => {
    tn(1046, 0.09, 'sine', 0.16, 0);
    tn(1318, 0.11, 'sine', 0.16, 0.08);
    tn(1568, 0.18, 'triangle', 0.18, 0.16);
    tn(2093, 0.26, 'sine', 0.14, 0.24);
  },
  alarm: () => {
    for (let i = 0; i < 6; i++) {
      const off = i * 0.26;
      tn(880, 0.12, 'sawtooth', 0.14, off, 660);
      tn(660, 0.12, 'sawtooth', 0.13, off + 0.13, 880);
    }
  },
  hydraulic: () => {
    tn(95, 1.4, 'sawtooth', 0.09, 0, 58);
    nz(1.2, 0.07, 620, 0.05, 'lowpass');
  },
  whistle: () => {
    if (!AC || !unl) return;
    const t = AC.currentTime;
    const dur = 0.52;
    const g = AC.createGain();
    const o1 = AC.createOscillator(), o2 = AC.createOscillator();
    const lfo = AC.createOscillator(), lg = AC.createGain();
    o1.type = 'sine'; o1.frequency.setValueAtTime(2720, t);
    o2.type = 'triangle'; o2.frequency.setValueAtTime(2860, t);
    lfo.type = 'sine'; lfo.frequency.setValueAtTime(32, t);
    lg.gain.value = 95;
    lfo.connect(lg);
    lg.connect(o1.frequency);
    lg.connect(o2.frequency);
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(0.11, t + 0.025);
    g.gain.setValueAtTime(0.11, t + dur - 0.08);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o1.connect(g); o2.connect(g);
    g.connect(OUT || BUS_SFX || MG);
    o1.start(t); o2.start(t); lfo.start(t);
    o1.stop(t + dur + 0.04); o2.stop(t + dur + 0.04); lfo.stop(t + dur + 0.04);
    nz(dur * 0.85, 0.05, 3200, 0, 'bandpass', 2.5);
  },
  dap: () => {
    if (!AC || !unl) return;
    if (_dapMp3.status === 'ready' && _dapMp3.buffer) {
      const src = AC.createBufferSource();
      const g = AC.createGain();
      src.buffer = _dapMp3.buffer;
      g.gain.value = 0.95;
      src.connect(g);
      g.connect(OUT || BUS_SFX || MG);
      src.start();
      return;
    }
    ensureDapMp3Loaded();
    /* Palmada seca procedural (fallback mientras no exista assets/audio/dap.mp3) */
    nz(0.048, 0.52, 1850, 0, 'bandpass', 1.45);
    nz(0.024, 0.34, 3600, 0, 'highpass');
    tn(275, 0.075, 'triangle', 0.28, 0, 92);
    nz(0.06, 0.16, 980, 0.012, 'bandpass', 2.0);
  }
};

/* Carga única opcional de assets/audio/dap.mp3 (si no existe, usa la palmada procedural) */
const DAP_MP3_URL = 'assets/audio/dap.mp3';
const _dapMp3 = { status: 'idle', buffer: null };
function ensureDapMp3Loaded() {
  if (_dapMp3.status !== 'idle' || !AC || typeof fetch !== 'function') return;
  _dapMp3.status = 'loading';
  fetch(DAP_MP3_URL)
    .then(res => {
      if (!res.ok) throw new Error('missing');
      return res.arrayBuffer();
    })
    .then(buf => AC.decodeAudioData(buf))
    .then(decoded => {
      _dapMp3.buffer = decoded;
      _dapMp3.status = 'ready';
    })
    .catch(() => {
      _dapMp3.status = 'missing';
    });
}

export function snd(n) {
  if (unl && SFX[n]) SFX[n]();
}

export function playThunder(delaySec) {
  setTimeout(() => {
    if (!unl || document.hidden) return;
    const prev = OUT;
    OUT = BUS_AMB || MG;
    try {
      nz(2.4, 0.55, 260, 0, 'lowpass');
      tn(55, 1.7, 'sine', 0.5, 0, 28);
      nz(1.3, 0.3, 120, 0.5, 'lowpass');
    } finally {
      OUT = prev;
    }
  }, delaySec * 1000);
}

/* ---------- Chirrido continuo de frenada / derrape (bandpass 1800-2400Hz) ---------- */
function ensureSkidNode() {
  if (skidNode || !AC || !NBF) return;
  const s = AC.createBufferSource();
  const bp = AC.createBiquadFilter();
  const g = AC.createGain();
  s.buffer = NBF;
  s.loop = true;
  bp.type = 'bandpass';
  bp.frequency.value = 2050;
  bp.Q.value = 5.5;
  g.gain.value = 0;
  s.connect(bp);
  bp.connect(g);
  g.connect(BUS_SFX || MG);
  s.start();
  skidNode = { s, bp, g };
}

export function updateSkidSound(intensity) {
  if (!AC || !unl) return;
  const { G } = GameState;
  const val = (!G.paused && !_menuVisible() && Number.isFinite(intensity)) ? cl(intensity, 0, 1) : 0;
  if (val <= 0.02) {
    if (skidNode) skidNode.g.gain.setTargetAtTime(0, AC.currentTime, 0.04);
    return;
  }
  ensureSkidNode();
  if (!skidNode) return;
  const t = AC.currentTime;
  const freq = cl(1800 + val * 560 + Math.sin(t * 24) * 40, 1800, 2400);
  skidNode.bp.frequency.setTargetAtTime(freq, t, 0.04);
  skidNode.g.gain.setTargetAtTime(val * 0.22, t, 0.04);
}

/* ---------- Sirena policial espacial (LFO 650-980Hz + 1 - d/80 + StereoPannerNode) ---------- */
function ensureSirenNode() {
  if (sirenNode || !AC) return;
  const osc = AC.createOscillator();
  const lfo = AC.createOscillator();
  const lfoGain = AC.createGain();
  const lp = AC.createBiquadFilter();
  const g = AC.createGain();
  const pan = AC.createStereoPanner ? AC.createStereoPanner() : null;

  osc.type = 'sawtooth';
  osc.frequency.value = 815; // centro de 650–980 Hz
  lfo.type = 'sine';
  lfo.frequency.value = 1.15;
  lfoGain.gain.value = 165; // 815 ± 165 = 650..980 Hz

  lp.type = 'lowpass';
  lp.frequency.value = 1900;
  lp.Q.value = 1.0;
  g.gain.value = 0;

  lfo.connect(lfoGain);
  lfoGain.connect(osc.frequency);
  osc.connect(lp);
  lp.connect(g);
  if (pan) {
    g.connect(pan);
    pan.connect(BUS_SFX || MG);
  } else {
    g.connect(BUS_SFX || MG);
  }
  osc.start();
  lfo.start();
  sirenNode = { osc, lfo, g, pan };
}

export function updateSpatialSiren(dist, pan, active) {
  if (!AC || !unl) return;
  const { G } = GameState;
  const d = Number.isFinite(dist) ? Math.max(0, dist) : 999;
  const att = active && !G.paused && !_menuVisible() ? Math.max(0, 1 - d / 80) : 0;
  if (att <= 0.001) {
    if (sirenNode) sirenNode.g.gain.setTargetAtTime(0, AC.currentTime, 0.08);
    return;
  }
  ensureSirenNode();
  if (!sirenNode) return;
  const t = AC.currentTime;
  sirenNode.g.gain.setTargetAtTime(att * att * 0.13, t, 0.08);
  if (sirenNode.pan) {
    sirenNode.pan.pan.setTargetAtTime(cl(Number.isFinite(pan) ? pan : 0, -1, 1), t, 0.08);
  }
}

/* ---------- Bucle de murmullo de hinchada en el Estadio (bandpass ~600Hz en BUS_AMB) ---------- */
function ensureCrowdNode() {
  if (crowdNode || !AC || !NBF) return;
  const s = AC.createBufferSource();
  const bp = AC.createBiquadFilter();
  const mod = AC.createGain();
  const lfo = AC.createOscillator();
  const lfoG = AC.createGain();
  const g = AC.createGain();

  s.buffer = NBF;
  s.loop = true;
  bp.type = 'bandpass';
  bp.frequency.value = 600;
  bp.Q.value = 1.1;

  mod.gain.value = 0.85;
  lfo.type = 'sine';
  lfo.frequency.value = 0.23;
  lfoG.gain.value = 0.15;

  g.gain.value = 0;

  lfo.connect(lfoG);
  lfoG.connect(mod.gain);
  s.connect(bp);
  bp.connect(mod);
  mod.connect(g);
  g.connect(BUS_AMB || MG);

  s.start();
  lfo.start();
  crowdNode = { s, bp, g, lfo };
}

export function setCrowdActive(active) {
  crowdExt = !!active;
  crowdExtT = 1.2;
  applyCrowdGain(crowdExt);
}

function applyCrowdGain(active) {
  if (!AC || !unl) return;
  const { G } = GameState;
  const on = !!active && !G.paused && !_menuVisible();
  if (!on) {
    if (crowdNode) crowdNode.g.gain.setTargetAtTime(0, AC.currentTime, 0.25);
    return;
  }
  ensureCrowdNode();
  if (!crowdNode) return;
  crowdNode.g.gain.setTargetAtTime(0.16, AC.currentTime, 0.35);
}

/* ---------- Streaming MP3 vía <audio> + MediaElementAudioSourceNode (ítem 2.1) ---------- */
function mp3Sync() {
  const url = mode && mode.mp3 ? mode.mp3 : null;
  if (!url || (activeAudioEl && activeAudioUrl !== url)) {
    if (activeAudioEl) {
      try { activeAudioEl.pause(); } catch (_) {}
      activeAudioEl = null;
      activeAudioUrl = null;
    }
    if (!url) return;
  }
  if (!unl || !AC) return;
  if (activeAudioEl && activeAudioUrl === url) {
    if (activeAudioEl.paused && !document.hidden) activeAudioEl.play().catch(() => {});
    return;
  }
  let entry = mpCache.get(url);
  if (!entry) {
    const el = document.createElement('audio');
    el.src = url;
    el.loop = true;
    el.preload = 'auto';
    el.crossOrigin = 'anonymous';
    if (!mpG) {
      mpG = AC.createGain();
      mpG.gain.value = 0.9;
      mpG.connect(RDB);
    }
    try {
      const src = AC.createMediaElementSource(el);
      src.connect(mpG);
      entry = { el, src };
    } catch (e) {
      console.warn('MediaElementSource fallback:', e);
      entry = { el, src: null };
    }
    mpCache.set(url, entry);
    syncFallbackAudioElements();
  }
  activeAudioEl = entry.el;
  activeAudioUrl = url;
  if (!document.hidden) activeAudioEl.play().catch(() => {});
}

function setMode(m) {
  if (m !== mode) {
    mode = m;
    step = 0;
    nextT = 0;
    mp3Sync();
  }
}

export function rsrc() {
  const { P, runtime, world } = GameState;
  let b = null, bd = 1e9;
  if (runtime.rVeh && runtime.radio > 0) {
    bd = Math.hypot(runtime.rVeh.x - P.x, runtime.rVeh.z - P.z);
    b = { v: runtime.rVeh, st: runtime.radio };
  }
  const RDL = world.RDL;
  for (let i = 0; i < RDL.length; i++) {
    const r = RDL[i];
    if (!r.st) continue;
    const d = Math.hypot(r.x - P.x, r.z - P.z) * (r.pt ? 0.2 : 1);
    if (d < bd && d < 70) { bd = d; b = r; }
  }
  return b;
}

function radioSpace() {
  if (!AC || !RDB) return;
  const { G, P, input } = GameState;
  const t = AC.currentTime;
  let vol = 1, pan = 0, cut = 20000, q = 0.707;
  let bassGain = 0, cabGain = 0, midGain = 0;
  let tc = 0.1;
  const b = rsrc();
  if (_menuVisible() || !b) {
    // default full stereo for menu
  } else if (b.v) {
    const rv = b.v;
    const enclosed = !rv.bike && rv.type !== 'moto';
    if (G.inside >= 0) {
      vol = 0;
    } else if (P.veh !== rv) {
      const dx = rv.x - P.x, dz = rv.z - P.z;
      const d = Math.hypot(dx, dz) || 1;
      pan = cl((dx * -Math.cos(input.camYaw) + dz * Math.sin(input.camYaw)) / d, -1, 1) * Math.min(1, d / 5);
      if (enclosed) {
        const physOpen = rv.doors ? Math.max(rv.doors.fl?.open || 0, rv.doors.fr?.open || 0) : 0;
        const animDoorOpen = (P.exitingVeh && !P.exitingVeh.isMoto && d < 6)
          || (P.enteringVeh && P.enteringVeh.v === rv && (P.enteringVeh.phase === 'openDoor' || P.enteringVeh.phase === 'board'));
        const oAmt = cl(Math.max(physOpen, animDoorOpen ? 0.85 : 0), 0, 1);

        /* Mezcla continua entre auto cerrado realista (oAmt=0) y puerta abierta (oAmt=1) */
        const kClosed = Math.max(0, 1 - d / 50);
        const kOpen = Math.max(0, 1 - d / 65);
        const volClosed = Math.pow(kClosed, 1.55) * 0.62;
        const volOpen = Math.pow(kOpen, 1.55) * 0.90;
        const cutClosed = 190 + Math.pow(kClosed, 1.55) * 660;
        const cutOpen = 850 + Math.pow(kOpen, 1.35) * 6800;

        vol = volClosed + (volOpen - volClosed) * oAmt;
        cut = cutClosed + (cutOpen - cutClosed) * oAmt;
        q = 1.15 + (0.75 - 1.15) * oAmt;
        bassGain = 5.5 * (1 - oAmt) + 1.0 * oAmt;
        cabGain = (3.5 * kClosed) * (1 - oAmt) + (0.6 * kOpen) * oAmt;
        midGain = (-3.5 * kClosed) * (1 - oAmt) + (-0.5 * kOpen) * oAmt;
        tc = oAmt > 0.05 ? 0.05 : 0.065;
      } else {
        /* Vehículo abierto (Vespa/moto): sonido al aire libre */
        const k = Math.max(0, 1 - d / 70);
        vol = Math.pow(k, 1.6);
        cut = 900 + k * 9000;
      }
    } else {
      /* Adentro del vehículo: transición rápida a audio limpio */
      tc = 0.06;
    }
  } else if (b.pt) {
    // portátil en mano
  } else if (G.inside >= 0) {
    vol = 0;
  } else {
    const dx = b.x - P.x, dz = b.z - P.z;
    const d = Math.hypot(dx, dz) || 1;
    const k = Math.max(0, 1 - d / 45);
    vol = Math.pow(k, 1.6);
    cut = 900 + k * 9000;
    pan = cl((dx * -Math.cos(input.camYaw) + dz * Math.sin(input.camYaw)) / d, -1, 1) * Math.min(1, d / 5);
  }
  RDB.gain.setTargetAtTime(vol, t, tc);
  if (RDBass) RDBass.gain.setTargetAtTime(bassGain, t, tc);
  if (RDCab) RDCab.gain.setTargetAtTime(cabGain, t, tc);
  if (RDMid) RDMid.gain.setTargetAtTime(midGain, t, tc);
  RDF.frequency.setTargetAtTime(cut, t, tc);
  RDF.Q.setTargetAtTime(q, t, tc);
  if (RDP) RDP.pan.setTargetAtTime(pan, t, 0.08);
}

/* ---------- Música 3D siempre-activa del Peugeot del NPC (lista en orden aleatorio) ---------- */
function buildShuffledQueue(list, lastUrl) {
  const arr = list.slice();
  for (let i = arr.length - 1; i > 0; i--) {
    const j = (Math.random() * (i + 1)) | 0;
    const tmp = arr[i]; arr[i] = arr[j]; arr[j] = tmp;
  }
  if (arr.length > 1 && lastUrl && arr[0] === lastUrl) {
    const swapIdx = 1 + ((Math.random() * (arr.length - 1)) | 0);
    const tmp = arr[0]; arr[0] = arr[swapIdx]; arr[swapIdx] = tmp;
  }
  return arr;
}

function tryPlayNpcPeugeot(aud) {
  if (!aud || !aud.el || aud.playPending) return;
  const now = performance.now();
  if (now < (aud.nextPlayTry || 0)) return;
  if (document.hidden || GameState.G.paused || _menuVisible()) return;
  aud.playPending = true;
  const p = aud.el.play();
  if (p && typeof p.then === 'function') {
    p.then(() => {
      aud.playPending = false;
      aud.errCount = 0;
    }).catch(() => {
      aud.playPending = false;
      aud.nextPlayTry = performance.now() + 500;
    });
  } else {
    aud.playPending = false;
  }
}

function nextNpcPeugeotTrack(aud, list) {
  if (!aud || !list || !list.length) return;
  if (!aud.queue || !aud.queue.length) {
    aud.queue = buildShuffledQueue(list, aud.url);
  }
  const nextUrl = aud.queue.shift();
  aud.url = nextUrl;
  aud.playPending = false;
  aud.nextPlayTry = 0;
  aud.el.loop = list.length <= 1;
  aud.el.src = nextUrl;
  aud.el.load();
  tryPlayNpcPeugeot(aud);
}

function makeCarSatCurve(drive = 5.2) {
  const n = 512;
  const c = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    /* Saturación asimétrica de parlante pasado de rosca + vibración de chapa */
    c[i] = Math.tanh(x * drive + 0.14 * x * x) * 0.92;
  }
  return c;
}

const CAR_SAT_CURVE = makeCarSatCurve(5.2);

function ensureNpcPeugeotAudio(tracks) {
  if (!AC || !unl || !tracks) return null;
  const list = Array.isArray(tracks) ? tracks.filter(Boolean) : [tracks];
  if (!list.length) return null;
  if (npcPeuAudio) {
    npcPeuAudio.list = list;
    if (!list.includes(npcPeuAudio.url)) {
      npcPeuAudio.queue = buildShuffledQueue(list, npcPeuAudio.url);
      nextNpcPeugeotTrack(npcPeuAudio, list);
    }
    return npcPeuAudio;
  }
  const el = document.createElement('audio');
  el.preload = 'auto';
  el.crossOrigin = 'anonymous';

  /* Cadena DSP de equipo de auto real con vidrios cerrados, graves inflados y saturación sucia */
  const bassShelf = AC.createBiquadFilter();
  bassShelf.type = 'lowshelf';
  bassShelf.frequency.value = 115;
  bassShelf.gain.value = 13.5;

  const cabinRes = AC.createBiquadFilter();
  cabinRes.type = 'peaking';
  cabinRes.frequency.value = 185;
  cabinRes.Q.value = 1.7;
  cabinRes.gain.value = 4.5;

  const midDip = AC.createBiquadFilter();
  midDip.type = 'peaking';
  midDip.frequency.value = 480;
  midDip.Q.value = 1.1;
  midDip.gain.value = -4.5;

  const drive = AC.createGain();
  drive.gain.value = 2.4;

  const sat = AC.createWaveShaper();
  sat.curve = CAR_SAT_CURVE;
  sat.oversample = '2x';

  const satTrim = AC.createGain();
  satTrim.gain.value = 0.48;

  const f = AC.createBiquadFilter();
  f.type = 'lowpass';
  f.frequency.value = 650;
  f.Q.value = 1.35;

  const g = AC.createGain();
  g.gain.value = 0;

  const p = AC.createStereoPanner ? AC.createStereoPanner() : null;

  bassShelf.connect(cabinRes);
  cabinRes.connect(midDip);
  midDip.connect(drive);
  drive.connect(sat);
  sat.connect(satTrim);
  satTrim.connect(f);
  f.connect(g);
  if (p) { g.connect(p); p.connect(BUS_MUS || MG); } else g.connect(BUS_MUS || MG);

  let src = null;
  try {
    src = AC.createMediaElementSource(el);
    src.connect(bassShelf);
  } catch (e) {
    console.warn('NPC Peugeot MediaElementSource fallback:', e);
  }
  npcPeuAudio = { el, src, g, f, p, url: null, list, queue: [], playPending: false, nextPlayTry: 0, errCount: 0 };
  el.addEventListener('ended', () => {
    if (!npcPeuAudio || !npcPeuAudio.list || npcPeuAudio.list.length <= 1) return;
    nextNpcPeugeotTrack(npcPeuAudio, npcPeuAudio.list);
  });
  el.addEventListener('canplay', () => {
    if (npcPeuAudio && npcPeuAudio.el === el && el.paused && !el.ended) {
      tryPlayNpcPeugeot(npcPeuAudio);
    }
  });
  el.addEventListener('error', () => {
    if (!npcPeuAudio || !npcPeuAudio.list || npcPeuAudio.list.length <= 1) return;
    npcPeuAudio.playPending = false;
    npcPeuAudio.errCount = (npcPeuAudio.errCount || 0) + 1;
    const delay = Math.min(4000, 400 * npcPeuAudio.errCount);
    setTimeout(() => {
      if (npcPeuAudio && npcPeuAudio.el === el && (el.error || el.paused)) {
        nextNpcPeugeotTrack(npcPeuAudio, npcPeuAudio.list);
      }
    }, delay);
  });
  nextNpcPeugeotTrack(npcPeuAudio, list);
  return npcPeuAudio;
}

function syncNpcPeugeotAudio() {
  if (!AC || !unl) return;
  const { G, P, O, input, runtime } = GameState;
  const rv = runtime.npcPeugeot;
  const tracks = rv && rv.npcMusic ? rv.npcMusic : null;
  if (!rv || !tracks || (Array.isArray(tracks) && !tracks.length)) {
    if (npcPeuAudio && npcPeuAudio.el && !npcPeuAudio.el.paused) npcPeuAudio.el.pause();
    return;
  }
  const aud = ensureNpcPeugeotAudio(tracks);
  if (!aud) return;
  const pausedOrMenu = G.paused || _menuVisible() || document.hidden;
  if (pausedOrMenu) {
    if (!aud.el.paused) aud.el.pause();
    if (aud.src) aud.g.gain.setTargetAtTime(0, AC.currentTime, 0.05);
    else aud.el.volume = 0;
    return;
  }
  if (aud.el.ended && aud.list && aud.list.length > 1) {
    nextNpcPeugeotTrack(aud, aud.list);
  } else if (aud.el.paused) {
    tryPlayNpcPeugeot(aud);
  }

  const t = AC.currentTime;
  let vol = 0, pan = 0, cut = 200;
  if (G.inside < 0) {
    const dx = rv.x - P.x, dz = rv.z - P.z;
    const d = Math.hypot(dx, dz) || 1;
    const maxDist = 96;
    if (d < maxDist) {
      const k = Math.max(0, 1 - d / maxDist);
      vol = Math.pow(k, 1.35) * 0.62;
      /* De lejos (80-96m) solo retumba el bajo (~200-350 Hz); al acercarse entra la cabina cerrada (~2150 Hz) */
      cut = 190 + Math.pow(k, 1.75) * 1960;
      pan = cl((dx * -Math.cos(input.camYaw) + dz * Math.sin(input.camYaw)) / d, -1, 1) * Math.min(1, d / 5);
    }
  }
  if (aud.src) {
    aud.g.gain.setTargetAtTime(vol, t, 0.08);
    aud.f.frequency.setTargetAtTime(cut, t, 0.08);
    if (aud.p) aud.p.pan.setTargetAtTime(pan, t, 0.08);
  } else {
    aud.el.muted = !!O.muted;
    aud.el.volume = O.muted ? 0 : cl(O.vol * O.volMus * vol, 0, 1);
  }
}

/* ---------- Motores procedurales (en BUS_AMB) ---------- */
function mkEng(type) {
  const p = EPR[type] || EPR.car;
  const mk = (t, f) => { const o = AC.createOscillator(); o.type = t; o.frequency.value = f; return o; };
  if (p.electric) {
    const o1 = mk('sine', p.f0), o2 = mk('triangle', p.f0 * 2), o3 = mk('sine', p.f0 * 0.5), lfo = mk('sine', 6);
    const m1 = AC.createGain(), m2 = AC.createGain(), m3 = AC.createGain();
    const lp = AC.createBiquadFilter();
    const am = AC.createGain(), ld = AC.createGain(), out = AC.createGain();
    const ns = AC.createBufferSource(), nf = AC.createBiquadFilter(), ng = AC.createGain();
    const pn = AC.createStereoPanner ? AC.createStereoPanner() : null;
    m1.gain.value = 0.45; m2.gain.value = 0.22; m3.gain.value = p.sub * 0.4;
    lp.type = 'lowpass'; lp.Q.value = 1.6;
    am.gain.value = 0.92; ld.gain.value = 0.08; out.gain.value = 0;
    o1.connect(m1); o2.connect(m2); o3.connect(m3);
    m1.connect(lp); m2.connect(lp); m3.connect(lp);
    lp.connect(am);
    lfo.connect(ld); ld.connect(am.gain);
    ns.buffer = NBF; ns.loop = true;
    nf.type = 'bandpass'; nf.Q.value = 1.8; ng.gain.value = 0;
    ns.connect(nf); nf.connect(ng); ng.connect(out);
    am.connect(out);
    const dest = BUS_AMB || MG;
    if (pn) { out.connect(pn); pn.connect(dest); } else out.connect(dest);
    [o1, o2, o3, lfo, ns].forEach(o => o.start());
    return { p, o1, o2, o3, lfo, lp, nf, ng, out, pn, src: [o1, o2, o3, lfo, ns] };
  }
  const o1 = mk('sawtooth', 60), o2 = mk('sawtooth', 60), o3 = mk('square', 30), lfo = mk('sine', 10);
  const m1 = AC.createGain(), m2 = AC.createGain(), m3 = AC.createGain();
  const ws = AC.createWaveShaper(), lp = AC.createBiquadFilter();
  const am = AC.createGain(), ld = AC.createGain(), out = AC.createGain();
  const ns = AC.createBufferSource(), nf = AC.createBiquadFilter(), ng = AC.createGain();
  const pn = AC.createStereoPanner ? AC.createStereoPanner() : null;
  m1.gain.value = 0.5; m2.gain.value = 0.35; m3.gain.value = p.sub * 0.5;
  ws.curve = WSC; ws.oversample = '2x';
  lp.type = 'lowpass'; lp.Q.value = 1.2;
  am.gain.value = 0.78; ld.gain.value = 0.22; out.gain.value = 0;
  o1.connect(m1); o2.connect(m2); o3.connect(m3);
  m1.connect(ws); m2.connect(ws); m3.connect(ws);
  ws.connect(lp); lp.connect(am);
  lfo.connect(ld); ld.connect(am.gain);
  ns.buffer = NBF; ns.loop = true;
  nf.type = 'bandpass'; nf.Q.value = 0.7; ng.gain.value = 0;
  ns.connect(nf); nf.connect(ng); ng.connect(out);
  am.connect(out);
  const dest = BUS_AMB || MG;
  if (pn) { out.connect(pn); pn.connect(dest); } else out.connect(dest);
  [o1, o2, o3, lfo, ns].forEach(o => o.start());
  return { p, o1, o2, o3, lfo, lp, nf, ng, out, pn, src: [o1, o2, o3, lfo, ns] };
}

function setEng(e, sp, thr, vol, pan) {
  const p = e.p;
  const t = AC.currentTime;
  const S_ = (a, v, c) => a.setTargetAtTime(v, t, c || 0.07);
  if (p.electric) {
    const spdNorm = Math.min(1, Math.abs(sp) / p.vm);
    const f = p.f0 + (p.f1 - p.f0) * Math.pow(spdNorm, 0.85) + thr * 35;
    S_(e.o1.frequency, f);
    S_(e.o2.frequency, f * 1.995);
    S_(e.o3.frequency, f * 0.5);
    S_(e.lfo.frequency, p.lf0 + (p.lf1 - p.lf0) * spdNorm);
    S_(e.lp.frequency, p.c0 + (p.c1 - p.c0) * (spdNorm * 0.75 + thr * 0.25));
    S_(e.nf.frequency, 900 + spdNorm * 2400);
    S_(e.ng.gain, (spdNorm * 0.045 + thr * 0.035));
    const idleHum = spdNorm < 0.02 && thr < 0.05 ? 0.14 : (0.28 + 0.52 * spdNorm + 0.26 * thr);
    S_(e.out.gain, vol * idleHum * p.g, 0.08);
    if (e.pn) S_(e.pn.pan, pan, 0.1);
    return;
  }
  const k = Math.min(0.999, Math.abs(sp) / p.vm);
  const g = Math.floor(k * p.n), w = k * p.n - g;
  const rpm = Math.min(1, Math.max(0, 0.15 + 0.85 * (g ? 0.4 + 0.6 * w : w) + thr * 0.08));
  const f = p.f0 + (p.f1 - p.f0) * rpm;
  S_(e.o1.frequency, f);
  S_(e.o2.frequency, f * 1.008);
  S_(e.o3.frequency, f * 0.5);
  S_(e.lfo.frequency, p.lf0 + (p.lf1 - p.lf0) * rpm);
  S_(e.lp.frequency, p.c0 + (p.c1 - p.c0) * (rpm * 0.7 + thr * 0.3));
  S_(e.nf.frequency, 400 + rpm * 1500);
  S_(e.ng.gain, thr * 0.1 * (0.3 + rpm));
  S_(e.out.gain, vol * (0.55 + 0.3 * rpm + 0.35 * thr) * p.g, 0.08);
  if (e.pn) S_(e.pn.pan, pan, 0.1);
}

function killEng(e) {
  const t = AC.currentTime;
  e.out.gain.setTargetAtTime(0, t, 0.05);
  setTimeout(() => {
    e.src.forEach(o => { try { o.stop(); } catch (_) {} });
    try { e.out.disconnect(); } catch (_) {}
  }, 600);
}

export function engOff() {
  if (!ENG.size || !AC) return;
  const t = AC.currentTime;
  for (const e of ENG.values()) e.out.gain.setTargetAtTime(0, t, 0.03);
}

function engTick(dt) {
  const { G, P, SEAT, input, world } = GameState;
  if (G.paused || _menuVisible()) { engOff(); return; }
  engAcc += dt;
  if (engAcc < 0.05) return;
  engAcc = 0;
  if (!unl || !AC) return;

  const want = new Map();
  const v = P.veh;
  if (v !== engPV) {
    engPV = v;
    if (v && !v.bike) {
      if (v.type === 'electric') {
        tn(440, 0.14, 'sine', 0.11, 0, 660);
        tn(660, 0.22, 'triangle', 0.1, 0.11, 880);
      } else {
        nz(0.3, 0.12, 900, 0, 'bandpass');
        tn(160, 0.35, 'sawtooth', 0.09, 0, 260);
      }
    }
  }
  if (v && !v.bike && !SEAT.on) {
    const keys = input.keys;
    const ky = (keys.KeyW || keys.ArrowUp ? 1 : 0) - (keys.KeyS || keys.ArrowDown ? 1 : 0);
    const engType = (v.type === 'patrol' || v.type === 'lambo' || v.type === 'huracan' || v.type === 'saveiro' || v.type === 'cle53' || v.type === 'pagani' || v.type === 'corvette') ? 'car' : (v.type === 'bentley' || v.type === 'rolls') ? 'yukon' : v.type;
    want.set(v, { type: engType, sp: v.v, thr: v.wl > 0 ? 1 : Math.min(1, Math.max(Math.abs(ky), Math.abs(input.jy), (input.vehGas || input.vehRev) ? 1 : 0)), vol: 0.17, pan: 0 });
  }
  if (G.inside < 0) {
    const rx = -Math.cos(input.camYaw), rz = Math.sin(input.camYaw);
    const add = (o, sp, thr = 0.5, volMul = 0.15) => {
      const dx = o.x - P.x, dz = o.z - P.z, d = Math.hypot(dx, dz);
      if (sp < 0.8 || d > 95) return;
      want.set(o, { type: 'car', sp, thr, vol: volMul * Math.pow(1 - d / 95, 2), pan: Math.max(-1, Math.min(1, (dx * rx + dz * rz) / 30)) });
    };
    for (const c of world.cops) add(c, Math.abs(c.v || 0));
    const peu = GameState.runtime.npcPeugeot;
    if (peu) {
      const revSp = peu._revBoost || 0;
      const baseSp = Math.abs(peu.v || 0);
      const effSp = Math.max(baseSp, revSp);
      const effThr = revSp > 1 ? 1.0 : (peu._sprintMode ? 0.95 : 0.55);
      const effVol = revSp > 1 ? 0.36 : (peu._sprintMode ? 0.24 : 0.16);
      add(peu, effSp, effThr, effVol);
    }
  }
  for (const [o, e] of ENG) if (!want.has(o)) { killEng(e); ENG.delete(o); }
  for (const [o, w] of want) {
    let e = ENG.get(o);
    if (!e) { e = mkEng(w.type); ENG.set(o, e); }
    setEng(e, w.sp, w.thr, w.vol, w.pan);
  }
}

/* ---------- Mini explosión espacial 3D tipo balazo / corte seco de escape ---------- */
function playSpatialBackfire(dist, pan = 0) {
  if (!AC || !unl || !NBF) return;
  const { G } = GameState;
  if (G.paused || _menuVisible() || G.inside >= 0) return;
  const maxD = 145;
  if (dist >= maxD) return;
  const k = Math.pow(Math.max(0, 1 - dist / maxD), 1.0);
  if (k < 0.015) return;

  const t = AC.currentTime;
  const pitch = rnd(0.9, 1.15);

  const ws = AC.createWaveShaper();
  ws.curve = WSC;
  const master = AC.createGain();
  master.gain.value = k * 1.85;
  ws.connect(master);

  const pn = AC.createStereoPanner ? AC.createStereoPanner() : null;
  if (pn) {
    pn.pan.setValueAtTime(cl(pan, -1, 1), t);
    master.connect(pn);
    pn.connect(BUS_SFX || MG);
  } else {
    master.connect(BUS_SFX || MG);
  }

  /* 1. Latigazo supersónico seco (transiente instantáneo de balazo) */
  const sCrack = AC.createBufferSource(), fCrack = AC.createBiquadFilter(), gCrack = AC.createGain();
  sCrack.buffer = NBF; sCrack.loop = true;
  fCrack.type = 'bandpass'; fCrack.Q.value = 0.7;
  fCrack.frequency.setValueAtTime(3200 * pitch, t);
  fCrack.frequency.exponentialRampToValueAtTime(950 * pitch, t + 0.042);
  gCrack.gain.setValueAtTime(1.5, t);
  gCrack.gain.exponentialRampToValueAtTime(0.001, t + 0.048);
  sCrack.connect(fCrack); fCrack.connect(gCrack); gCrack.connect(ws);
  sCrack.start(t); sCrack.stop(t + 0.06);

  /* 2. Explosión de boca (cuerpo seco del disparo) */
  const sBody = AC.createBufferSource(), fBody = AC.createBiquadFilter(), gBody = AC.createGain();
  sBody.buffer = NBF; sBody.loop = true;
  fBody.type = 'lowpass';
  fBody.frequency.setValueAtTime(1500 * pitch, t);
  fBody.frequency.exponentialRampToValueAtTime(280, t + 0.11);
  gBody.gain.setValueAtTime(1.2, t);
  gBody.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
  sBody.connect(fBody); fBody.connect(gBody); gBody.connect(ws);
  sBody.start(t); sBody.stop(t + 0.14);

  /* 3. Patada seca de presión (golpe instantáneo en pecho) */
  const o = AC.createOscillator(), go = AC.createGain();
  o.type = 'triangle';
  o.frequency.setValueAtTime(260 * pitch, t);
  o.frequency.exponentialRampToValueAtTime(34, t + 0.055);
  go.gain.setValueAtTime(0.95, t);
  go.gain.exponentialRampToValueAtTime(0.001, t + 0.065);
  o.connect(go); go.connect(ws);
  o.start(t); o.stop(t + 0.08);

  /* 4. Eco urbano breve rebotando en las casas */
  const sEcho = AC.createBufferSource(), fEcho = AC.createBiquadFilter(), gEcho = AC.createGain();
  sEcho.buffer = NBF; sEcho.loop = true;
  fEcho.type = 'bandpass'; fEcho.Q.value = 0.85;
  fEcho.frequency.setValueAtTime(900 * pitch, t + 0.045);
  fEcho.frequency.exponentialRampToValueAtTime(360, t + 0.24);
  gEcho.gain.setValueAtTime(0.001, t + 0.04);
  gEcho.gain.linearRampToValueAtTime(0.38, t + 0.055);
  gEcho.gain.exponentialRampToValueAtTime(0.001, t + 0.25);
  sEcho.connect(fEcho); fEcho.connect(gEcho); gEcho.connect(master);
  sEcho.start(t + 0.04); sEcho.stop(t + 0.27);
}

/* ---------- Ambiente clima (en BUS_AMB) ---------- */
function ensureWxSnd() {
  if (wxSnd || !AC) return;
  const mk = (ft, f, q) => {
    const s = AC.createBufferSource(), b = AC.createBiquadFilter(), g = AC.createGain();
    s.buffer = NBF; s.loop = true;
    b.type = ft; b.frequency.value = f;
    if (q) b.Q.value = q;
    g.gain.value = 0;
    s.connect(b); b.connect(g); g.connect(BUS_AMB || MG);
    s.start();
    return { b, g };
  };
  wxSnd = { rain: mk('highpass', 1600), wind: mk('bandpass', 500, 0.8) };
}

/* Ambiente aleatorio de barrio (sin duplicado de grillos nocturnos) */
function ambRandom(dt) {
  const { G, time } = GameState;
  aT -= dt;
  if (aT > 0 || !unl || G.inside >= 0) return;
  aT = 8 + Math.random() * 14;
  const T = time.T;
  const r = Math.random();
  const prev = OUT;
  OUT = BUS_AMB || MG;
  try {
    if (T > 5.5 && T < 8 && r < 0.4) {
      /* Gallo al amanecer */
      tn(500, 0.25, 'sawtooth', 0.04, 0, 800);
      tn(700, 0.2, 'sawtooth', 0.04, 0.3, 520);
      tn(650, 0.5, 'sawtooth', 0.04, 0.55, 900);
    } else if (r < 0.32) {
      /* Ladrido lejano */
      tn(420, 0.12, 'sawtooth', 0.055, 0, 220);
      tn(380, 0.12, 'sawtooth', 0.055, 0.22, 200);
      nz(0.1, 0.05, 900, 0);
    } else if (r < 0.48) {
      /* Bocina lejana de ciudad */
      tn(390, 0.35, 'square', 0.024, 0);
      tn(490, 0.35, 'square', 0.02, 0);
    }
  } finally {
    OUT = prev;
  }
}

function silenceContinuousFx() {
  if (!AC) return;
  const t = AC.currentTime;
  if (ag) ag.gain.setTargetAtTime(0, t, 0.08);
  engOff();
  if (wxSnd) {
    wxSnd.rain.g.gain.setTargetAtTime(0, t, 0.15);
    wxSnd.wind.g.gain.setTargetAtTime(0, t, 0.15);
  }
  if (skidNode) skidNode.g.gain.setTargetAtTime(0, t, 0.04);
  if (sirenNode) sirenNode.g.gain.setTargetAtTime(0, t, 0.08);
  if (crowdNode) crowdNode.g.gain.setTargetAtTime(0, t, 0.15);
}

/* ---------- Inicialización y registro de hooks ---------- */
export function initAudio(deps = {}) {
  _menuVisible = deps.isMenuVisible || (() => $('menu') && $('menu').style.display !== 'none');
  if (typeof deps.isLoadingVisible === 'function') {
    _loadingVisible = deps.isLoadingVisible;
  }

  /* Contrato compartido GameState.hooks (siempre registrado defensivamente) */
  GameState.hooks = GameState.hooks || {};
  Object.assign(GameState.hooks, {
    onStep: (hard) => { if (unl) SFX.step(hard); },
    onJump: () => { if (unl) SFX.jump(); },
    onLand: (speed) => { if (unl) SFX.land(speed); },
    onCrash: (speed) => { if (unl) SFX.crash(speed); },
    onSkid: (intensity) => updateSkidSound(intensity),
    onDoor: (vehType) => { if (unl) SFX.doorClose(vehType); },
    onDoorOpen: (vehType) => { if (unl) SFX.doorOpen(vehType); },
    onDoorClose: (vehType) => { if (unl) SFX.doorClose(vehType); },
    onGatePush: (k) => { if (unl) SFX.gatePush(k); },
    onElectricGate: (opening) => { if (unl) SFX.electricGate(opening); },
    onHorn: () => { if (unl) SFX.horn(); },
    onShoot: (weaponId) => {
      if (!unl) return;
      if (weaponId === 'smg') SFX.smg();
      else if (weaponId === 'ak') SFX.ak();
      else if (weaponId === 'esc') SFX.shotgun();
      else SFX.shot();
    },
    onEmptyGun: () => { if (unl) SFX.empty(); },
    onBulletImpact: (matType) => { if (unl) SFX.bulletImpact(matType); },
    onExplosion: () => { if (unl) SFX.explosion(); },
    onHitmarker: (isHead) => { if (unl) SFX.hitmarker(isHead); },
    onSwing: (isBat, isUppercut) => {
      if (!unl) return;
      if (isBat) SFX.bat();
      else if (isUppercut) SFX.uppercutSwing();
      else SFX.swing();
    },
    onUppercutHit: () => { if (unl) SFX.uppercutHit(); },
    onBatHit: () => { if (unl) SFX.batHit(); },
    onClick: () => { if (unl) SFX.click(); },
    onWhistle: () => { if (unl) SFX.whistle(); },
    onCrowd: (active) => setCrowdActive(active),
    onSiren: (dist, pan, active) => {
      extSirenT = 0.5;
      updateSpatialSiren(dist, pan, active);
    },
    onBackfire: (dist, pan) => playSpatialBackfire(dist, pan),
    toggleMute: () => toggleMute(),
    isMuted: () => isMuted(),
    setBusVolumes: (opts) => setBusVolumes(opts),
    getBusVolumes: () => getBusVolumes()
  });

  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return;
  AC = new Ctx();

  /* 3 sub-buses -> DynamicsCompressorNode -> MG -> destination */
  MG = AC.createGain();
  MG.gain.value = GameState.O.muted ? 0 : cl(GameState.O.vol ?? 0.6, 0, 1);
  MG.connect(AC.destination);

  COMP = AC.createDynamicsCompressor();
  COMP.threshold.value = -12;
  COMP.knee.value = 18;
  COMP.ratio.value = 6;
  COMP.attack.value = 0.005;
  COMP.release.value = 0.15;
  COMP.connect(MG);

  BUS_SFX = AC.createGain();
  BUS_MUS = AC.createGain();
  BUS_AMB = AC.createGain();
  BUS_SFX.gain.value = cl(GameState.O.volSfx ?? 1, 0, 1);
  BUS_MUS.gain.value = cl(GameState.O.volMus ?? 1, 0, 1);
  BUS_AMB.gain.value = cl(GameState.O.volSfx ?? 1, 0, 1);
  BUS_SFX.connect(COMP);
  BUS_MUS.connect(COMP);
  BUS_AMB.connect(COMP);

  OUT = BUS_SFX;

  /* Radio espacial 3D -> cadena de cabina cerrada (neutra en interior/aire libre) -> BUS_MUS */
  RDB = AC.createGain();
  RDBass = AC.createBiquadFilter();
  RDBass.type = 'lowshelf';
  RDBass.frequency.value = 110;
  RDBass.gain.value = 0;

  RDCab = AC.createBiquadFilter();
  RDCab.type = 'peaking';
  RDCab.frequency.value = 185;
  RDCab.Q.value = 1.6;
  RDCab.gain.value = 0;

  RDMid = AC.createBiquadFilter();
  RDMid.type = 'peaking';
  RDMid.frequency.value = 520;
  RDMid.Q.value = 1.0;
  RDMid.gain.value = 0;

  RDF = AC.createBiquadFilter();
  RDP = AC.createStereoPanner ? AC.createStereoPanner() : null;
  RDF.type = 'lowpass';
  RDF.frequency.value = 20000;
  RDF.Q.value = 0.707;

  RDB.connect(RDBass);
  RDBass.connect(RDCab);
  RDCab.connect(RDMid);
  RDMid.connect(RDF);
  if (RDP) { RDF.connect(RDP); RDP.connect(BUS_MUS); } else RDF.connect(BUS_MUS);

  /* Buffer de ruido blanco reutilizable */
  NBF = AC.createBuffer(1, AC.sampleRate, AC.sampleRate);
  const nd = NBF.getChannelData(0);
  for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;

  /* Fondo urbano suave -> BUS_AMB */
  const AMB = AC.createBufferSource(), af = AC.createBiquadFilter();
  ag = AC.createGain();
  AMB.buffer = NBF; AMB.loop = true;
  af.type = 'lowpass'; af.frequency.value = 380;
  ag.gain.value = 0;
  AMB.connect(af); af.connect(ag); ag.connect(BUS_AMB);
  AMB.start();

  const unlock = () => {
    if (AC.state !== 'running') AC.resume();
    if (!unl) {
      unl = 1;
      const h = $('snd');
      if (h) h.remove();
      mp3Sync();
      syncNpcPeugeotAudio();
      ensureDapMp3Loaded();
    }
  };
  ['pointerdown', 'keydown', 'touchstart'].forEach(e => addEventListener(e, unlock, { passive: true }));

  registerResetHandler(() => {
    engPV = null;
    extSirenT = 0;
    crowdExt = null;
    crowdExtT = 0;
    silenceContinuousFx();
  });
}

/* Tick siempre-activo para música de menú y radio incluso en pausa (sin setInterval) */
export function updateAudioAlways(dt) {
  if (!AC || !unl) return;
  const { G, P, runtime } = GameState;
  const mu = _menuVisible();
  const ld = _loadingVisible();

  if (ld) {
    menuMusic.tick(AC, BUS_MUS || MG, { active: false, fadeSec: 0.14 });
    if (mode !== null) setMode(null);
    silenceContinuousFx();
    return;
  }

  const menuEl = $('menu');
  const isPauseMenu = !!(mu && menuEl && menuEl.classList.contains('pm'));
  menuMusic.tick(AC, BUS_MUS || MG, { active: mu, paused: isPauseMenu, fadeSec: 0.34 });

  modeAcc += dt;
  if (modeAcc >= 0.15) {
    modeAcc = 0;
    if (P.veh && !P.veh.bike) runtime.rVeh = P.veh;
    if (mu && !isPauseMenu) runtime.rVeh = null;
    const rb = rsrc();
    setMode(mu ? null : rb ? ST[rb.st] : null);
    if (mu || G.paused) {
      silenceContinuousFx();
    }
  }

  /* Secuenciador synth (solo si no es MP3) -> RDB -> BUS_MUS */
  seqAcc += dt;
  if (seqAcc >= 0.08) {
    seqAcc = 0;
    if (!mode || mode.mp3) {
      nextT = 0;
    } else {
      const m = mode, d = 60 / m.b / 2, now = AC.currentTime;
      if (nextT < now) nextT = now + 0.05;
      OUT = RDB;
      try {
        while (nextT < now + 0.25) {
          const at = nextT - now, i = step % 16;
          const b = m.bs[i % 8], l = m.ld[i];
          if (b && i % 2 === 0) tn(b, d * 1.7, 'sine', 0.2, at);
          if (l) tn(l, d * 0.9, m.w, 0.04, at);
          if (m.k[i] === 'x') nz(0.07, 0.3, 160, at);
          if (i % 4 === 2) nz(0.03, 0.1, 6000, at, 'highpass');
          step++;
          nextT += d;
        }
      } finally {
        OUT = BUS_SFX;
      }
    }
  }

  spaceAcc += dt;
  if (spaceAcc >= 0.05) {
    spaceAcc = 0;
    radioSpace();
    syncNpcPeugeotAudio();
  }
}

let _wxAcc = 0;
let _sirenAcc = 0;

/* Tick de gameplay (solo cuando !G.paused) */
export function updateAudio(dt) {
  if (!AC || !unl) return;
  const { G, P, W, input, world, time } = GameState;
  const out2 = G.inside < 0;
  const tSec = time.last * 0.001;

  _wxAcc += dt;
  const doWx = _wxAcc >= 0.1;
  if (doWx) {
    _wxAcc = 0;
    if (ag) ag.gain.setTargetAtTime(out2 ? 0.05 + 0.02 * Math.sin(tSec * 0.3) : 0, AC.currentTime, 0.15);
  }

  /* Pájaros de día y un único generador limpio de grillos de noche (en BUS_AMB) */
  bdT -= dt;
  if (out2 && bdT <= 0) {
    bdT = rnd(2.4, 5.4);
    const prev = OUT;
    OUT = BUS_AMB || MG;
    try {
      if (time.T > 7 && time.T < 19) {
        tn(rnd(2800, 3700), 0.09, 'sine', 0.038, 0, rnd(2000, 4200));
        tn(rnd(2800, 3700), 0.09, 'sine', 0.038, 0.14);
      } else if (time.T > 20 || time.T < 5.5) {
        const cf = rnd(4200, 4550);
        const pulses = 3 + ((Math.random() * 3) | 0);
        for (let i = 0; i < pulses; i++) tn(cf, 0.045, 'sine', 0.024, i * 0.085);
      }
    } finally {
      OUT = prev;
    }
  }

  engTick(dt);

  /* Sirena policial espacial automática si no está siendo conducida por hook externo */
  if (extSirenT > 0) {
    extSirenT -= dt;
  } else {
    _sirenAcc += dt;
    if (_sirenAcc >= 0.1) {
      _sirenAcc = 0;
      if (out2) {
        let bestD2 = 6400, bestDx = 0, bestDz = 0;
        for (let i = 0; i < world.cops.length; i++) {
          const c = world.cops[i];
          if (c.mode === 0) continue;
          const dx = c.x - P.x, dz = c.z - P.z, d2 = dx * dx + dz * dz;
          if (d2 < bestD2) { bestD2 = d2; bestDx = dx; bestDz = dz; }
        }
        for (let i = 0; i < world.vehs.length; i++) {
          const w = world.vehs[i];
          if (w.type !== 'patrol' || !w.sirenOn) continue;
          const dx = w.x - P.x, dz = w.z - P.z, d2 = dx * dx + dz * dz;
          if (d2 < bestD2) { bestD2 = d2; bestDx = dx; bestDz = dz; }
        }
        if (bestD2 < 6400) {
          const bestD = Math.sqrt(bestD2);
          const rx = -Math.cos(input.camYaw), rz = Math.sin(input.camYaw);
          const pan = cl((bestDx * rx + bestDz * rz) / Math.max(8, bestD), -1, 1);
          updateSpatialSiren(bestD, pan, true);
        } else {
          updateSpatialSiren(999, 0, false);
        }
      } else {
        updateSpatialSiren(999, 0, false);
      }
    }
  }

  /* Murmullo de hinchada en el Estadio (room 4) o controlado por onCrowd */
  if (crowdExtT > 0) {
    crowdExtT -= dt;
    applyCrowdGain(crowdExt && G.inside === 4);
  } else {
    applyCrowdGain(G.inside === 4);
  }

  ensureWxSnd();
  if (wxSnd && doWx) {
    const t = AC.currentTime;
    const o = out2 ? 1 : 0.25;
    wxSnd.rain.g.gain.setTargetAtTime(W.rn * 0.1 * o, t, 0.3);
    wxSnd.wind.g.gain.setTargetAtTime(W.w * 0.15 * o, t, 0.4);
    wxSnd.wind.b.frequency.setTargetAtTime(350 + W.w * 450 + Math.sin(time.last / 1300) * 120, t, 0.5);
  }
  ambRandom(dt);
}
