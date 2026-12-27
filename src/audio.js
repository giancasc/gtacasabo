/* ===== src/audio.js — Motor Web Audio 3-bus + Compressor, streaming <audio> MP3, radio 3D y SFX procedurales ===== */
import { GameState, $, rnd, cl, registerResetHandler } from './state.js';
import { MENU_MUSIC_META, createMenuMusicController } from './menuMusic.js';
import { createSampleBank } from './audioSamples.js';

export const ST = [
  { n: 'Apagada' },
  { n: 'Black SUV', mp3: 'assets/audio/bsuv.mp3', dur: 164 },
  { n: 'Cosmic Kid · Cashback', mp3: 'assets/audio/cash.mp3', dur: 140 },
  { n: 'Rvssian · Santa', mp3: 'assets/audio/sant.mp3', dur: 193 },
  { n: 'Duki · Sudaca', mp3: 'assets/audio/suda.mp3', dur: 170 },
  { n: 'YSY A · Siempre es Viernes', mp3: 'assets/audio/vier.mp3', dur: 132 },
  { n: 'Alan Gomez · En el Titán', mp3: 'assets/audio/tita.mp3', dur: 215 },
  { n: 'El Noba · Tamo Chelo', mp3: 'assets/audio/chelo.mp3', dur: 112 },
  { n: 'Hoy te paso a buscar (Blam Blam)', mp3: 'assets/audio/blam.mp3', dur: 156 },
  { n: 'Soy tu Baraja', mp3: 'assets/audio/baraja.mp3', dur: 123 },
  { n: 'Bad Bunny · Otra Noche en Miami', mp3: 'assets/audio/miami.mp3', dur: 233 }
];

/* Reloj global de emisión de la radio (segundos reales desde que inicia la partida) */
let radioClockSec = 0;
let _radioLastPerf = 0;

export function getRadioClockState() {
  const tracks = [];
  let total = 0;
  for (let i = 1; i < ST.length; i++) {
    const t = ST[i];
    if (!t || !t.mp3) continue;
    const d = (Number.isFinite(t.dur) && t.dur > 1) ? t.dur : 180;
    tracks.push({ idx: i, track: t, dur: d });
    total += d;
  }
  if (!tracks.length || total <= 0) {
    return { idx: 0, track: ST[0], offset: 0, dur: 0, clock: radioClockSec, total: 0 };
  }
  let pos = ((radioClockSec % total) + total) % total;
  for (let i = 0; i < tracks.length; i++) {
    const item = tracks[i];
    if (pos < item.dur) {
      return {
        idx: item.idx,
        track: item.track,
        offset: pos,
        dur: item.dur,
        clock: radioClockSec,
        total
      };
    }
    pos -= item.dur;
  }
  const last = tracks[tracks.length - 1];
  return { idx: last.idx, track: last.track, offset: 0, dur: last.dur, clock: radioClockSec, total };
}

export const MENU_TRACK = {
  ...MENU_MUSIC_META,
  b: MENU_MUSIC_META.bpm,
  procedural: true
};

const menuMusic = createMenuMusicController();
const SAMPLE_BANK = createSampleBank();

const IS_MOBILE_AUDIO = typeof navigator !== 'undefined' && (
  (navigator.maxTouchPoints || 0) > 0 || /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '')
);

/* Contexto, sub-buses y compresor maestro */
let AC = null, MG = null, COMP = null;
let BUS_SFX = null, BUS_MUS = null, BUS_MUS_DUCK = null, BUS_AMB = null;
let REV_SEND = null, REV_NODE = null, REV_OUT = null;
let RDB = null, RDBass = null, RDCab = null, RDMid = null, RDF = null, RDP = null, NBF = null;
let OUT = null, mpG = null;
let unl = 0;
let _duckUntil = 0, _duckActive = false;
let _lastVehThr = 0, _lastVehSp = 0, _popCooldown = 0, _bovCooldown = 0;
let _roadWindNode = null;
let _envAmbNode = null;
let _cricketTimer = 1.6;
const _npcPrevPos = new Map();

let mode = null, step = 0, nextT = 0;
let activeAudioEl = null, activeAudioUrl = null;
const mpCache = new Map();

/* Audio 3D dedicado para la música siempre-activa del Peugeot del NPC */
let npcPeuAudio = null; // { el, src, g, f, p, url }

/* Motores procedurales (y perfiles de categoría para samples reales) */
const EPR = {
  v10:      { f0: 96,  f1: 265, c0: 680, c1: 2900, sub: 0.42, lf0: 14, lf1: 42, g: 1.08, n: 6, vm: 58 },
  v8:       { f0: 64,  f1: 158, c0: 460, c1: 2150, sub: 0.68, lf0: 10, lf1: 30, g: 1.08, n: 5, vm: 50 },
  car:      { f0: 60,  f1: 112, c0: 420, c1: 1700, sub: 0.55, lf0: 9,  lf1: 26, g: 1,    n: 4, vm: 36 },
  moto:     { f0: 92,  f1: 250, c0: 700, c1: 3000, sub: 0.25, lf0: 16, lf1: 48, g: 0.9,  n: 5, vm: 34 },
  yukon:    { f0: 50,  f1: 96,  c0: 360, c1: 1400, sub: 0.7,  lf0: 8,  lf1: 23, g: 1.1,  n: 4, vm: 40 },
  truck:    { f0: 42,  f1: 78,  c0: 300, c1: 950,  sub: 0.8,  lf0: 7,  lf1: 17, g: 1.15, n: 3, vm: 18 },
  bus:      { f0: 36,  f1: 68,  c0: 260, c1: 860,  sub: 0.9,  lf0: 6,  lf1: 15, g: 1.2,  n: 4, vm: 24 },
  electric: { electric: true, f0: 140, f1: 760, c0: 900, c1: 4200, sub: 0.35, lf0: 6, lf1: 24, g: 0.75, n: 1, vm: 54 }
};
const ENGINE_CATEGORY_MAP = {
  lambo: 'v10',
  huracan: 'v10',
  pagani: 'v10',
  corvette: 'v8',
  cle53: 'v8',
  sl_r129: 'v8',
  bmw_m1: 'v8',
  patrol: 'car',
  saveiro: 'car',
  bentley: 'yukon',
  rolls: 'yukon',
  porsche_911_dakar: 'v8',
  buggy_baja: 'v8',
  ford_f150_raptor: 'yukon',
  toyota_hilux_dakar: 'yukon',
  yamaha_raptor_700: 'moto',
  canam_outlander_1000: 'moto'
};
function resolveEngineCategory(vehType) {
  return ENGINE_CATEGORY_MAP[vehType] || vehType || 'car';
}
const ENG = new Map();
let engAcc = 0, engPV = null, engLastVeh = null;
const WSC = (() => {
  const c = new Float32Array(256);
  for (let i = 0; i < 256; i++) c[i] = Math.tanh((i / 128 - 1) * 2.6);
  return c;
})();

/* Nodos continuos: derrape y sirena policial (procedurales + loops de samples) */
let skidNode = null;
let skidLoop = null;
let sirenNode = null;
let sirenLoop = null;
let extSirenT = 0;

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
export function getSampleBankStatus() {
  return SAMPLE_BANK.getStatus();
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

/* ---------- Punch, Ducking de música y Eco urbano en memoria ---------- */
function makeSoftClipCurve(drive = 1.65) {
  const n = 512;
  const c = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    c[i] = Math.tanh(x * drive) * 0.94;
  }
  return c;
}
const SFX_CLIP_CURVE = makeSoftClipCurve(1.65);

function createUrbanImpulseBuffer(ac, seconds = 0.95) {
  const rate = ac.sampleRate;
  const len = Math.max(1, Math.floor(rate * seconds));
  const buf = ac.createBuffer(2, len, rate);
  /* Reflexiones tempranas de fachadas / calle (en segundos) */
  const taps = [
    { t: 0.055, g: 0.65, ch: 0 },
    { t: 0.072, g: 0.58, ch: 1 },
    { t: 0.135, g: 0.42, ch: 1 },
    { t: 0.165, g: 0.36, ch: 0 },
    { t: 0.245, g: 0.25, ch: 0 },
    { t: 0.285, g: 0.22, ch: 1 }
  ];
  for (let ch = 0; ch < 2; ch++) {
    const data = buf.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < len; i++) {
      const u = i / len;
      const env = Math.pow(1 - u, 2.7);
      const white = Math.random() * 2 - 1;
      lp = lp * 0.62 + white * 0.38;
      data[i] = lp * env * 0.55;
    }
    for (let k = 0; k < taps.length; k++) {
      const tap = taps[k];
      if (tap.ch !== ch) continue;
      const idx = Math.floor(tap.t * rate);
      for (let j = 0; j < 26 && idx + j < len; j++) {
        data[idx + j] += (Math.random() * 2 - 1) * tap.g * Math.exp(-j / 9);
      }
    }
  }
  return buf;
}

function duckMusic(amount = 0.45, holdMs = 240) {
  if (!AC || !BUS_MUS_DUCK || !unl) return;
  const target = cl(1 - amount, 0.18, 1);
  const now = AC.currentTime;
  const nextVal = _duckActive ? Math.min(target, BUS_MUS_DUCK.gain.value) : target;
  BUS_MUS_DUCK.gain.setTargetAtTime(nextVal, now, 0.014);
  _duckUntil = Math.max(_duckUntil, performance.now() + holdMs);
  _duckActive = true;
}

function updateDuckRelease() {
  if (!_duckActive || !AC || !BUS_MUS_DUCK) return;
  if (performance.now() >= _duckUntil) {
    BUS_MUS_DUCK.gain.setTargetAtTime(1.0, AC.currentTime, 0.18);
    _duckActive = false;
  }
}

function sendUrbanEcho(amount = 0.36, dur = 0.22, freq = 1450) {
  if (!AC || !REV_SEND || !NBF || !unl) return;
  const t = AC.currentTime;
  const s = AC.createBufferSource();
  const f = AC.createBiquadFilter();
  const g = AC.createGain();
  s.buffer = NBF;
  s.loop = true;
  f.type = 'bandpass';
  f.frequency.setValueAtTime(freq, t);
  f.Q.value = 0.75;
  g.gain.setValueAtTime(Math.max(0.001, amount), t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  s.connect(f);
  f.connect(g);
  g.connect(REV_SEND);
  s.start(t);
  s.stop(t + dur + 0.04);
}

/* ---------- Silbido breve de descarga turbo / blow-off valve ---------- */
function playBlowOff(strength = 0.65) {
  if (!AC || !unl || !NBF) return;
  const k = cl(strength, 0.2, 1);
  nzSweep(0.32, 0.14 * k, 4600, 1450, 'bandpass', 2.4, 0);
  nzSweep(0.24, 0.08 * k, 2800, 1100, 'highpass', 1.2, 0.03);
}

/* ---------- Pop seco corto de escape (pops & bangs al soltar acelerador) ---------- */
function playExhaustPop(intensity = 0.7) {
  if (!AC || !unl || !NBF) return;
  const k = cl(intensity, 0.25, 1.1);
  if (SAMPLE_BANK.play('backfire', { dest: BUS_SFX || MG, gain: 0.55 * k, jitter: 0.12, maxDuration: 0.45 })) {
    duckMusic(0.18 * k, 140);
    sendUrbanEcho(0.26 * k, 0.18, 1200);
    return;
  }
  const p = rnd(0.88, 1.22);
  nz(0.055, 0.44 * k, 1650 * p, 0, 'bandpass', 1.0);
  tn(180 * p, 0.06, 'triangle', 0.34 * k, 0, 42);
  sendUrbanEcho(0.32 * k, 0.2, 1100 * p);
  duckMusic(0.18 * k, 140);
}

/* ---------- Trueno procedural (clima tormenta) ---------- */
function playThunder(intensity = 0.85) {
  if (!AC || !unl || !NBF) return;
  const { G } = GameState;
  if (G.paused || _menuVisible()) return;
  const k = cl(Number.isFinite(intensity) ? intensity : 0.85, 0.3, 1.1) * (G.inside >= 0 ? 0.32 : 1.0);
  duckMusic(0.32 * k, 650);
  sendUrbanEcho(0.55 * k, 0.65, 380);
  const t = AC.currentTime;

  /* 1. Quebrado lejano de descarga eléctrica */
  nzSweep(0.45, 0.30 * k, 1350, 260, 'bandpass', 0.9, 0);
  /* 2. Retumbo sub-grave rodante de 2.4s */
  const s = AC.createBufferSource();
  const lp = AC.createBiquadFilter();
  const g = AC.createGain();
  s.buffer = NBF;
  s.loop = true;
  lp.type = 'lowpass';
  lp.Q.value = 1.4;
  lp.frequency.setValueAtTime(190, t);
  lp.frequency.exponentialRampToValueAtTime(68, t + 2.3);
  g.gain.setValueAtTime(0.001, t);
  g.gain.linearRampToValueAtTime(0.62 * k, t + 0.14);
  g.gain.linearRampToValueAtTime(0.36 * k, t + 0.72);
  g.gain.linearRampToValueAtTime(0.46 * k, t + 1.05);
  g.gain.exponentialRampToValueAtTime(0.001, t + 2.55);
  s.connect(lp);
  lp.connect(g);
  g.connect(BUS_AMB || MG);
  s.start(t);
  s.stop(t + 2.62);
}

/* ---------- Ambiente vivo (costa Río de la Plata, brisa del Cerro, lluvia y grillos nocturnos) ---------- */
function ensureEnvAmbNode() {
  if (_envAmbNode || !AC || !NBF) return;
  const dest = BUS_AMB || MG;

  const sSurf = AC.createBufferSource();
  const fSurf = AC.createBiquadFilter();
  const gSurf = AC.createGain();
  sSurf.buffer = NBF; sSurf.loop = true;
  fSurf.type = 'lowpass'; fSurf.frequency.value = 380; fSurf.Q.value = 0.7;
  gSurf.gain.value = 0;
  sSurf.connect(fSurf); fSurf.connect(gSurf); gSurf.connect(dest);

  const sBreeze = AC.createBufferSource();
  const fBreeze = AC.createBiquadFilter();
  const gBreeze = AC.createGain();
  sBreeze.buffer = NBF; sBreeze.loop = true;
  fBreeze.type = 'bandpass'; fBreeze.frequency.value = 440; fBreeze.Q.value = 0.75;
  gBreeze.gain.value = 0;
  sBreeze.connect(fBreeze); fBreeze.connect(gBreeze); gBreeze.connect(dest);

  const sRain = AC.createBufferSource();
  const fRain = AC.createBiquadFilter();
  const gRain = AC.createGain();
  sRain.buffer = NBF; sRain.loop = true;
  fRain.type = 'bandpass'; fRain.frequency.value = 2400; fRain.Q.value = 0.55;
  gRain.gain.value = 0;
  sRain.connect(fRain); fRain.connect(gRain); gRain.connect(dest);

  sSurf.start();
  sBreeze.start();
  sRain.start();
  _envAmbNode = { sSurf, fSurf, gSurf, sBreeze, fBreeze, gBreeze, sRain, fRain, gRain };
}

function playCricketChirp() {
  if (!AC || !unl) return;
  const dest = BUS_AMB || MG;
  const baseF = rnd(4050, 4450);
  const t0 = AC.currentTime;
  const pulses = Math.random() < 0.5 ? 2 : 3;
  for (let i = 0; i < pulses; i++) {
    const t = t0 + i * 0.068;
    const o = AC.createOscillator();
    const g = AC.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(baseF, t);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.013, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.044);
    o.connect(g);
    g.connect(dest);
    o.start(t);
    o.stop(t + 0.05);
  }
}

function updateEnvironmentAmbience(dt) {
  if (!AC || !unl) return;
  const { G, P, W, time } = GameState;
  const outdoors = G.inside < 0;
  if (G.paused || _menuVisible() || !outdoors) {
    if (_envAmbNode) {
      const t = AC.currentTime;
      _envAmbNode.gSurf.gain.setTargetAtTime(0, t, 0.14);
      _envAmbNode.gBreeze.gain.setTargetAtTime(0, t, 0.14);
      _envAmbNode.gRain.gain.setTargetAtTime(0, t, 0.14);
    }
    return;
  }
  ensureEnvAmbNode();
  if (!_envAmbNode) return;

  const t = AC.currentTime;
  const inClosedCar = !!(P.veh && !P.veh.bike && P.veh.type !== 'moto' && !P.veh.isQuad && P.veh.type !== 'buggy_baja');
  const carAtt = inClosedCar ? 0.36 : 1.0;

  /* 1. Oleaje costero de Playa del Cerro (z > 390) y bordes costeros del mapa */
  const beachProx = cl((P.z - 390) / 145, 0, 1);
  const westCoast = cl((-155 - P.x) / 90, 0, 1);
  const eastCoast = cl((P.x - 535) / 110, 0, 1);
  const northCoast = cl((-255 - P.z) / 85, 0, 1);
  const coastK = Math.max(beachProx, westCoast * 0.65, eastCoast * 0.72, northCoast * 0.55);
  const swell = 0.58 + 0.42 * Math.sin(t * 0.78) * Math.sin(t * 0.31 + 0.9);
  const windK = cl((W && Number.isFinite(W.w)) ? W.w : 0.16, 0, 1);
  const surfGain = coastK * swell * (0.095 + windK * 0.055) * carAtt;
  _envAmbNode.fSurf.frequency.setTargetAtTime(240 + swell * 340 + windK * 140, t, 0.16);
  _envAmbNode.gSurf.gain.setTargetAtTime(surfGain, t, 0.16);

  /* 2. Brisa del Cerro y aire urbano sutil (más presente en la cima del Cerro y con viento) */
  const altK = cl((P.y || 0) / 48, 0, 1);
  const breezeGain = (0.016 + altK * 0.032 + windK * 0.044) * (inClosedCar ? 0.25 : 1.0);
  _envAmbNode.fBreeze.frequency.setTargetAtTime(340 + windK * 480 + altK * 240, t, 0.18);
  _envAmbNode.gBreeze.gain.setTargetAtTime(breezeGain, t, 0.18);

  /* 3. Lluvia continua (amortiguada dentro de autos cerrados) */
  const rn = cl((W && Number.isFinite(W.rn)) ? W.rn : 0, 0, 1);
  const rainGain = rn > 0.02 ? (0.03 + rn * 0.145) * (inClosedCar ? 0.48 : 1.0) : 0;
  _envAmbNode.fRain.frequency.setTargetAtTime(inClosedCar ? 920 : (1900 + rn * 1200), t, 0.14);
  _envAmbNode.gRain.gain.setTargetAtTime(rainGain, t, 0.14);

  /* 4. Grillos nocturnos de barrio cuando hay calma */
  const night = (time && Number.isFinite(time.night)) ? time.night : 0;
  const spd = P.veh ? Math.abs(P.veh.v || 0) : 0;
  if (night > 0.38 && rn < 0.22 && !inClosedCar && spd < 12) {
    _cricketTimer -= dt;
    if (_cricketTimer <= 0) {
      _cricketTimer = rnd(0.95, 2.25);
      playCricketChirp();
    }
  }
}

/* ---------- Ambiente continuo: rodadura + viento al manejar, aire suave a pie ---------- */
function ensureRoadWindNode() {
  if (_roadWindNode || !AC || !NBF) return;
  const sRoad = AC.createBufferSource();
  const fRoad = AC.createBiquadFilter();
  const gRoad = AC.createGain();
  sRoad.buffer = NBF; sRoad.loop = true;
  fRoad.type = 'lowpass'; fRoad.frequency.value = 280; fRoad.Q.value = 0.8;
  gRoad.gain.value = 0;
  sRoad.connect(fRoad); fRoad.connect(gRoad); gRoad.connect(BUS_AMB || MG);

  const sWind = AC.createBufferSource();
  const fWind = AC.createBiquadFilter();
  const gWind = AC.createGain();
  sWind.buffer = NBF; sWind.loop = true;
  fWind.type = 'bandpass'; fWind.frequency.value = 460; fWind.Q.value = 0.9;
  gWind.gain.value = 0;
  sWind.connect(fWind); fWind.connect(gWind); gWind.connect(BUS_AMB || MG);

  sRoad.start();
  sWind.start();
  _roadWindNode = { sRoad, fRoad, gRoad, sWind, fWind, gWind };
}

function updateRoadWind(speed, inVeh, outdoors) {
  if (!AC || !unl) return;
  const { G } = GameState;
  if (G.paused || _menuVisible() || !outdoors || !inVeh) {
    if (_roadWindNode) {
      _roadWindNode.gRoad.gain.setTargetAtTime(0, AC.currentTime, 0.12);
      _roadWindNode.gWind.gain.setTargetAtTime(0, AC.currentTime, 0.12);
    }
    return;
  }
  ensureRoadWindNode();
  if (!_roadWindNode) return;
  const t = AC.currentTime;
  const sp = Math.abs(speed || 0);
  const k = cl(sp / 44, 0, 1);
  const roadGain = k * 0.13;
  const windGain = k * k * 0.16;
  _roadWindNode.fRoad.frequency.setTargetAtTime(220 + k * 420, t, 0.1);
  _roadWindNode.gRoad.gain.setTargetAtTime(roadGain, t, 0.1);
  _roadWindNode.fWind.frequency.setTargetAtTime(340 + k * 1150, t, 0.1);
  _roadWindNode.gWind.gain.setTargetAtTime(windGain, t, 0.1);
}

/* ---------- Helper para intentar reproducir un sample real antes del fallback procedural ---------- */
function playSample(slotName, opts = {}) {
  if (!AC || !unl) return false;
  return SAMPLE_BANK.play(slotName, {
    dest: OUT || BUS_SFX || MG,
    ...opts
  });
}

/* ---------- Banco de SFX (samples reales con fallback procedural automático) ---------- */
export const SFX = {
  /* Armas */
  shot: () => {
    duckMusic(0.38, 190);
    sendUrbanEcho(0.42, 0.2, 1650);
    if (playSample('shot', { gain: 0.95, jitter: 0.05 })) return;
    nz(0.14, 0.58, 2200, 0, 'bandpass', 1.1);
    nz(0.14, 0.44, 900, 0, 'lowpass');
    tn(220, 0.1, 'sawtooth', 0.30, 0, 50);
  },
  smg: () => {
    duckMusic(0.22, 120);
    sendUrbanEcho(0.18, 0.12, 2200);
    if (playSample('smg', { gain: 0.78, jitter: 0.06 })) return;
    /* Disparo silenciado seco para Uzi con silenciador */
    nz(0.045, 0.22, 2600, 0, 'bandpass', 2.2);
    nz(0.036, 0.14, 4800, 0, 'highpass');
    tn(190, 0.035, 'triangle', 0.14, 0, 72);
    tn(1100, 0.016, 'sine', 0.05, 0.012, 420);
  },
  ak: () => {
    duckMusic(0.42, 210);
    sendUrbanEcho(0.45, 0.22, 1500);
    if (playSample('ak', { gain: 0.96, jitter: 0.05 })) return;
    /* Disparo silenciado nítido y con cuerpo de AK-47 7.62mm con PBS-1 ("PFFW-TCHK") */
    nzSweep(0.11, 0.72, 3200, 900, 'bandpass', 1.1, 0);
    nz(0.088, 0.40, 2800, 0, 'highpass');
    nz(0.1, 0.44, 950, 0, 'lowpass');
    tn(210, 0.09, 'triangle', 0.44, 0, 52);
    tn(125, 0.105, 'sine', 0.38, 0, 42);
    /* Golpe mecánico metálico del cerrojo AK */
    nz(0.032, 0.26, 3800, 0.022, 'bandpass', 2.2);
    tn(1350, 0.022, 'triangle', 0.16, 0.022, 520);
  },
  shotgun: () => {
    duckMusic(0.56, 340);
    sendUrbanEcho(0.62, 0.32, 1100);
    if (playSample('shotgun', { gain: 1.0, jitter: 0.04 })) {
      playSample('shotgunPump', { delay: 0.28, gain: 0.8, jitter: 0.04 });
      return;
    }
    nz(0.4, 0.74, 680, 0, 'lowpass');
    nz(0.24, 0.54, 1650, 0, 'bandpass', 0.9);
    tn(115, 0.28, 'sawtooth', 0.48, 0, 28);
    tn(82, 0.34, 'sine', 0.44, 0, 24);
    /* Corredera (pump-action) en 2 tiempos: "CHK" atrás (0.28s) + "CHK" adelante (0.43s) */
    nz(0.065, 0.28, 2600, 0.28, 'bandpass', 2.4);
    tn(460, 0.045, 'triangle', 0.14, 0.285, 210);
    nz(0.075, 0.32, 1950, 0.43, 'bandpass', 2.0);
    tn(340, 0.055, 'triangle', 0.18, 0.435, 140);
  },
  empty: () => {
    if (playSample('empty', { gain: 0.65, jitter: 0.05 })) return;
    tn(1600, 0.025, 'square', 0.12, 0, 1250);
    nz(0.02, 0.09, 3600, 0, 'highpass');
  },
  bulletImpact: (matType = 'concrete') => {
    if (playSample(`bulletImpact_${matType}`, { gain: 0.75, jitter: 0.1 })) return;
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
    duckMusic(0.72, 540);
    sendUrbanEcho(0.85, 0.48, 720);
    if (playSample('explosion', { gain: 1.0, jitter: 0.05 })) return;
    nz(1.15, 0.85, 420, 0, 'lowpass');
    nzSweep(0.82, 0.56, 1600, 200, 'bandpass', 0.9, 0.02);
    tn(95, 0.74, 'sawtooth', 0.54, 0, 22);
    tn(58, 0.92, 'sine', 0.62, 0, 18);
    nz(0.38, 0.32, 2600, 0.08, 'highpass');
  },
  hitmarker: (isHead = false) => {
    if (playSample(isHead ? 'hitmarkerHead' : 'hitmarker', { gain: isHead ? 0.75 : 0.65, jitter: 0.04 })) return;
    if (isHead) {
      tn(2250, 0.045, 'triangle', 0.15, 0, 1650);
      tn(3150, 0.055, 'sine', 0.12, 0.028, 2400);
    } else {
      tn(1450, 0.032, 'triangle', 0.10, 0, 920);
    }
  },
  swing: () => {
    if (playSample('swing', { gain: 0.7, jitter: 0.08 })) return;
    nzSweep(0.12, 0.2, 720, 310, 'bandpass', 1.8);
  },
  uppercutSwing: () => {
    if (playSample('uppercutSwing', { gain: 0.8, jitter: 0.06 })) return;
    nzSweep(0.18, 0.26, 260, 880, 'bandpass', 1.6, 0.04);
    tn(125, 0.14, 'sine', 0.12, 0.02, 210);
  },
  uppercutHit: () => {
    duckMusic(0.28, 160);
    if (playSample('uppercutHit', { gain: 0.94, jitter: 0.06 })) return;
    tn(135, 0.18, 'sine', 0.50, 0, 36);
    tn(260, 0.09, 'triangle', 0.32, 0, 72);
    nz(0.13, 0.52, 980, 0, 'bandpass', 1.3);
    nz(0.05, 0.28, 2400, 0, 'highpass');
  },
  bat: () => {
    if (playSample('bat', { gain: 0.82, jitter: 0.07 })) return;
    nzSweep(0.16, 0.3, 460, 190, 'bandpass', 1.5);
    tn(180, 0.12, 'sine', 0.1, 0, 85);
  },
  batHit: () => {
    duckMusic(0.28, 160);
    if (playSample('batHit', { gain: 0.94, jitter: 0.06 })) return;
    tn(165, 0.14, 'triangle', 0.44, 0, 48);
    tn(680, 0.065, 'sine', 0.24, 0, 320);
    nz(0.09, 0.44, 1450, 0, 'bandpass', 1.4);
  },

  /* Movimiento y colisiones */
  step: (hard) => {
    if (playSample(hard ? 'stepHard' : 'stepSoft', { gain: hard ? 0.45 : 0.36, jitter: 0.12, gainJitter: 0.1 })) return;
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
    if (playSample('jump', { gain: 0.55, jitter: 0.06 })) return;
    tn(140, 0.11, 'sine', 0.12, 0, 310);
    nzSweep(0.09, 0.12, 520, 1150, 'bandpass', 1.5);
  },
  land: (speed) => {
    const k = cl((Number.isFinite(speed) ? Math.abs(speed) : 6) / 14, 0.25, 1.3);
    if (playSample('land', { gain: cl(0.65 * k, 0.18, 1.0), jitter: 0.07 })) return;
    tn(115, 0.09 + 0.05 * k, 'sine', 0.18 * k, 0, 38);
    nz(0.08 + 0.03 * k, 0.17 * k, 650 + 380 * k, 0, 'lowpass');
  },
  crash: (speed) => {
    const k = cl((Number.isFinite(speed) ? Math.abs(speed) : 14) / 30, 0.22, 1.25);
    duckMusic(cl(0.26 + 0.32 * k, 0.24, 0.62), Math.round(240 + 180 * k));
    sendUrbanEcho(cl(0.28 * k, 0.12, 0.55), 0.24, 980);
    const crashGain = cl(0.95 * k, 0.24, 1.15);
    if (k > 0.45 && playSample('crashHeavy', { gain: crashGain, jitter: 0.06 })) return;
    if (playSample('crashLight', { gain: crashGain, jitter: 0.07 })) return;
    tn(95, 0.2 + 0.15 * k, 'triangle', 0.46 * k, 0, 26);
    nz(0.18 + 0.15 * k, 0.46 * k, 1350, 0, 'bandpass', 1.3);
    nz(0.16 + 0.12 * k, 0.40 * k, 420, 0, 'lowpass');
    if (k > 0.45) {
      nz(0.24, 0.24 * k, 3200, 0.025, 'highpass');
      tn(520, 0.15, 'sawtooth', 0.14 * k, 0.02, 210);
    }
  },
  doorOpen: (vehType = 'car') => {
    if (vehType === 'bus') {
      if (playSample('doorOpenBus', { gain: 0.78, jitter: 0.04 })) return;
      /* Puerta neumática de ómnibus: siseo de aire + destrabe mecánico */
      nzSweep(0.28, 0.2, 4200, 1400, 'bandpass', 2.2, 0);
      tn(240, 0.065, 'triangle', 0.14, 0.04, 145);
      nz(0.055, 0.15, 1300, 0.05, 'bandpass', 2.4);
      return;
    }
    const heavy = vehType === 'truck' || vehType === 'yukon' || vehType === 'rolls';
    if (heavy && playSample('doorOpenHeavy', { gain: 0.78, jitter: 0.04 })) return;
    if (playSample('doorOpen', { gain: 0.72, jitter: 0.05 })) return;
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
      if (playSample('doorCloseBus', { gain: 0.82, jitter: 0.04 })) return;
      /* Cierre neumático de ómnibus: golpe de hojas con goma + descarga breve */
      nz(0.14, 0.14, 2400, 0, 'bandpass', 1.8);
      tn(118, 0.14, 'sine', 0.28, 0.04, 42);
      nz(0.10, 0.24, 520, 0.04, 'lowpass');
      nz(0.03, 0.16, 1900, 0.05, 'bandpass', 2.2);
      return;
    }
    const heavy = vehType === 'truck' || vehType === 'yukon' || vehType === 'rolls';
    if (heavy && playSample('doorCloseHeavy', { gain: 0.84, jitter: 0.04 })) return;
    if (playSample('doorClose', { gain: 0.78, jitter: 0.05 })) return;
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
    if (playSample('gatePush', { gain: 0.65 * v, jitter: 0.06 })) return;
    nz(0.08, 0.14 * v, 1400, 0, 'bandpass', 2.2);
    tn(260, 0.12, 'triangle', 0.12 * v, 0, 190);
  },
  electricGate: (opening = true) => {
    if (playSample('electricGate', { gain: 0.55, rate: opening ? 1 : 0.94, jitter: 0.03 })) return;
    tn(opening ? 150 : 210, 0.32, 'sine', 0.09, 0, opening ? 235 : 135);
    nz(0.28, 0.06, 620, 0, 'bandpass', 1.6);
  },
  garageMotor: (opening = true) => {
    if (playSample('garageMotor', { gain: 0.48, rate: opening ? 1 : 0.95, jitter: 0.02 })) return;
    /* Motor + cadena de portón seccional eléctrico (suave ~1.8s) */
    if (!AC || !unl) return;
    tn(opening ? 82 : 96, 1.75, 'sawtooth', 0.032, 0, opening ? 104 : 74);
    tn(opening ? 164 : 148, 1.65, 'triangle', 0.028, 0.05, opening ? 196 : 132);
    nz(1.55, 0.036, 480, 0.08, 'bandpass', 2.4);
    /* Clic metálico inicial y final */
    tn(opening ? 520 : 420, 0.07, 'square', 0.04, 0, 260);
    tn(opening ? 320 : 180, 0.14, 'triangle', 0.05, 1.68, 110);
  },
  horn: () => {
    if (playSample('horn', { gain: 0.68, jitter: 0.03 })) return;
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
  boom: () => {
    if (playSample('boom', { gain: 0.9, jitter: 0.06 })) return;
    nz(0.7, 0.5, 500); tn(90, 0.5, 'sine', 0.4, 0, 30);
  },
  punch: () => {
    if (playSample('punch', { gain: 0.85, jitter: 0.07 })) return;
    nz(0.1, 0.4, 700); tn(110, 0.1, 'sine', 0.3, 0, 50);
  },
  cash: () => {
    if (playSample('cash', { gain: 0.6, jitter: 0.02 })) return;
    tn(880, 0.08, 'square', 0.08); tn(1320, 0.15, 'square', 0.08, 0.07);
  },
  ouch: () => {
    if (playSample('ouch', { gain: 0.72, jitter: 0.08 })) return;
    tn(300, 0.2, 'sawtooth', 0.12, 0, 120);
  },
  notif: () => {
    if (playSample('notif', { gain: 0.65, jitter: 0.01 })) return;
    tn(880, 0.12, 'sine', 0.2); tn(1175, 0.2, 'sine', 0.2, 0.13); tn(1568, 0.3, 'sine', 0.18, 0.28);
  },
  launch: () => {
    if (playSample('launch', { gain: 0.7, jitter: 0.04 })) return;
    nz(0.6, 0.12, 3000, 0, 'bandpass');
  },
  click: () => {
    if (playSample('click', { gain: 0.55, jitter: 0.03 })) return;
    tn(960, 0.032, 'triangle', 0.1, 0, 620);
    nz(0.015, 0.06, 2800, 0, 'highpass');
  },
  roar: () => {
    if (playSample('roar', { gain: 0.8, jitter: 0.05 })) return;
    nz(1.6, 0.3, 1200, 0, 'bandpass');
  },
  meow: () => {
    if (playSample('meow', { gain: 0.65, jitter: 0.07 })) return;
    tn(700, 0.35, 'triangle', 0.1, 0, 420);
  },
  knife: () => {
    if (playSample('knife', { gain: 0.72, jitter: 0.07 })) return;
    nz(0.12, 0.25, 5000, 0, 'highpass');
  },
  breaker: () => {
    if (playSample('breaker', { gain: 0.8, jitter: 0.03 })) return;
    nz(0.06, 0.28, 1900, 0, 'bandpass', 2.2);
    tn(180, 0.08, 'square', 0.16, 0, 55);
    tn(260, 0.42, 'sine', 0.14, 0.04, 48);
    nz(0.18, 0.16, 3600, 0.02, 'highpass');
  },
  forceDoor: () => {
    if (playSample('forceDoor', { gain: 0.85, jitter: 0.05 })) return;
    nz(0.14, 0.38, 1400, 0, 'bandpass', 1.4);
    tn(145, 0.16, 'sawtooth', 0.22, 0, 52);
    nz(0.18, 0.32, 820, 0.16, 'lowpass');
    tn(210, 0.14, 'triangle', 0.18, 0.16, 70);
  },
  locked: () => {
    if (playSample('locked', { gain: 0.65, jitter: 0.03 })) return;
    tn(220, 0.07, 'square', 0.12, 0, 180);
    tn(175, 0.09, 'square', 0.12, 0.09, 140);
  },
  keyPickup: () => {
    if (playSample('keyPickup', { gain: 0.72, jitter: 0.02 })) return;
    tn(1046, 0.09, 'sine', 0.16, 0);
    tn(1318, 0.11, 'sine', 0.16, 0.08);
    tn(1568, 0.18, 'triangle', 0.18, 0.16);
    tn(2093, 0.26, 'sine', 0.14, 0.24);
  },
  alarm: () => {
    if (playSample('alarm', { gain: 0.7, jitter: 0.02 })) return;
    for (let i = 0; i < 6; i++) {
      const off = i * 0.26;
      tn(880, 0.12, 'sawtooth', 0.14, off, 660);
      tn(660, 0.12, 'sawtooth', 0.13, off + 0.13, 880);
    }
  },
  hydraulic: () => {
    if (playSample('hydraulic', { gain: 0.65, jitter: 0.03 })) return;
    tn(95, 1.4, 'sawtooth', 0.09, 0, 58);
    nz(1.2, 0.07, 620, 0.05, 'lowpass');
  },
  busBell: () => {
    /* Timbre clásico STM "ding-dong" de parada solicitada */
    tn(1318.5, 0.22, 'sine', 0.24, 0, 1300);
    tn(2637.0, 0.14, 'triangle', 0.09, 0, 2600);
    tn(987.8, 0.34, 'sine', 0.22, 0.16, 975);
    tn(1975.5, 0.18, 'triangle', 0.07, 0.16, 1950);
  },
  whistle: () => {
    if (playSample('whistle', { gain: 0.7, jitter: 0.04 })) return;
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
    if (playSample('dap', { gain: 0.95, jitter: 0.04 })) return;
    /* Palmada seca procedural (sin fetch externo que provoque 404) */
    nz(0.048, 0.52, 1850, 0, 'bandpass', 1.45);
    nz(0.024, 0.34, 3600, 0, 'highpass');
    tn(275, 0.075, 'triangle', 0.28, 0, 92);
    nz(0.06, 0.16, 980, 0.012, 'bandpass', 2.0);
  },
  wasted() {
    duckMusic(0.62, 2400);
    /* Golpe subgrave cinematográfico estilo GTA V + barrido atmosférico grave */
    tn(94, 1.55, 'sine', 0.44, 0, 32);
    tn(142, 1.15, 'triangle', 0.16, 0, 44);
    nzSweep(1.25, 0.22, 620, 130, 'lowpass', 1.15, 0.015);
    tn(220, 1.5, 'sine', 0.075, 0.07, 174.6);
    tn(164.8, 1.55, 'sine', 0.08, 0.09, 130.8);
  }
};

export function snd(n) {
  if (unl && SFX[n]) SFX[n]();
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
    if (skidLoop) skidLoop.set(0, 1, null, 0.04);
    if (skidNode) skidNode.g.gain.setTargetAtTime(0, AC.currentTime, 0.04);
    return;
  }
  if (SAMPLE_BANK.has('skid')) {
    if (!skidLoop || !skidLoop.isActive()) {
      skidLoop = SAMPLE_BANK.createLoop('skid', { dest: BUS_SFX || MG });
    }
    if (skidLoop) {
      if (skidNode) skidNode.g.gain.setTargetAtTime(0, AC.currentTime, 0.04);
      skidLoop.set(val * 0.56, 0.88 + val * 0.28, null, 0.04);
      return;
    }
  }
  if (skidLoop) skidLoop.set(0, 1, null, 0.04);
  ensureSkidNode();
  if (!skidNode) return;
  const t = AC.currentTime;
  const freq = cl(1800 + val * 560 + Math.sin(t * 24) * 40, 1800, 2400);
  skidNode.bp.frequency.setTargetAtTime(freq, t, 0.04);
  skidNode.g.gain.setTargetAtTime(val * 0.34, t, 0.04);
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
    if (sirenLoop) sirenLoop.set(0, 1, null, 0.08);
    if (sirenNode) sirenNode.g.gain.setTargetAtTime(0, AC.currentTime, 0.08);
    return;
  }
  const safePan = cl(Number.isFinite(pan) ? pan : 0, -1, 1);
  if (SAMPLE_BANK.has('siren')) {
    if (!sirenLoop || !sirenLoop.isActive()) {
      sirenLoop = SAMPLE_BANK.createLoop('siren', { dest: BUS_SFX || MG });
    }
    if (sirenLoop) {
      if (sirenNode) sirenNode.g.gain.setTargetAtTime(0, AC.currentTime, 0.08);
      sirenLoop.set(att * att * 0.52, 1.0, safePan, 0.08);
      return;
    }
  }
  if (sirenLoop) sirenLoop.set(0, 1, null, 0.08);
  ensureSirenNode();
  if (!sirenNode) return;
  const t = AC.currentTime;
  sirenNode.g.gain.setTargetAtTime(att * att * 0.22, t, 0.08);
  if (sirenNode.pan) {
    sirenNode.pan.pan.setTargetAtTime(safePan, t, 0.08);
  }
}

/* ---------- Streaming MP3 vía <audio> + MediaElementAudioSourceNode (ítem 2.1) ---------- */
function seekAudioToOffset(el, offset) {
  if (!el || !Number.isFinite(offset) || offset < 0) return;
  const apply = () => {
    try {
      const dur = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : null;
      const target = dur ? cl(offset, 0, Math.max(0, dur - 0.15)) : offset;
      el.currentTime = target;
    } catch (_) {}
  };
  if (el.readyState >= 1) {
    apply();
  } else {
    el.addEventListener('loadedmetadata', apply, { once: true });
  }
}

function mp3Sync(forceOffset = null) {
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
  const switching = !(activeAudioEl && activeAudioUrl === url);
  if (!switching) {
    if (activeAudioEl.paused && !document.hidden) activeAudioEl.play().catch(() => {});
    return;
  }
  let entry = mpCache.get(url);
  if (!entry) {
    const el = document.createElement('audio');
    el.src = url;
    el.loop = false;
    el.preload = 'auto';
    el.crossOrigin = 'anonymous';
    el.addEventListener('loadedmetadata', () => {
      if (Number.isFinite(el.duration) && el.duration > 1) {
        const stItem = ST.find(s => s && s.mp3 === url);
        if (stItem) stItem.dur = el.duration;
      }
    });
    el.addEventListener('ended', () => {
      if (activeAudioEl !== el || !mode || mode.mp3 !== url) return;
      const cur = getRadioClockState();
      if (cur && cur.track && cur.track.mp3 === url) {
        const rem = Math.max(0.05, (cur.dur || 0) - (cur.offset || 0));
        radioClockSec += rem + 0.05;
        const nextLive = getRadioClockState();
        if (nextLive && nextLive.track) {
          setMode(nextLive.track, nextLive.offset);
        }
      }
    });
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
  if (forceOffset !== null && Number.isFinite(forceOffset)) {
    seekAudioToOffset(activeAudioEl, forceOffset);
  }
  if (!document.hidden) activeAudioEl.play().catch(() => {});
}

function setMode(m, offset = null) {
  if (m !== mode) {
    mode = m;
    step = 0;
    nextT = 0;
    mp3Sync(offset);
  } else if (m && m.mp3 && offset !== null) {
    mp3Sync(offset);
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
    const enclosed = !rv.bike && rv.type !== 'moto' && !rv.isQuad && rv.type !== 'buggy_baja';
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
  sat.oversample = 'none';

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
  const pausedOrMenu = G.paused || _menuVisible() || document.hidden;
  const maxDist = 96;
  const dx = rv.x - P.x, dz = rv.z - P.z;
  const d = Math.hypot(dx, dz) || 1;
  const outOfRange = G.inside >= 0 || d >= (npcPeuAudio && !npcPeuAudio.el.paused ? maxDist + 8 : maxDist);

  if (pausedOrMenu || outOfRange) {
    if (npcPeuAudio) {
      if (npcPeuAudio.src) npcPeuAudio.g.gain.setTargetAtTime(0, AC.currentTime, 0.06);
      else npcPeuAudio.el.volume = 0;
      if (!npcPeuAudio.el.paused) npcPeuAudio.el.pause();
    }
    return;
  }

  const aud = ensureNpcPeugeotAudio(tracks);
  if (!aud) return;
  if (aud.el.ended && aud.list && aud.list.length > 1) {
    nextNpcPeugeotTrack(aud, aud.list);
  } else if (aud.el.paused) {
    tryPlayNpcPeugeot(aud);
  }

  const t = AC.currentTime;
  const k = Math.max(0, 1 - d / maxDist);
  const vol = Math.pow(k, 1.35) * 0.62;
  /* De lejos (80-96m) solo retumba el bajo (~200-350 Hz); al acercarse entra la cabina cerrada (~2150 Hz) */
  const cut = 190 + Math.pow(k, 1.75) * 1960;
  const pan = cl((dx * -Math.cos(input.camYaw) + dz * Math.sin(input.camYaw)) / d, -1, 1) * Math.min(1, d / 5);
  if (aud.src) {
    aud.g.gain.setTargetAtTime(vol, t, 0.08);
    aud.f.frequency.setTargetAtTime(cut, t, 0.08);
    if (aud.p) aud.p.pan.setTargetAtTime(pan, t, 0.08);
  } else {
    aud.el.muted = !!O.muted;
    aud.el.volume = O.muted ? 0 : cl(O.vol * O.volMus * vol, 0, 1);
  }
}

/* ---------- Música ambiental del garage "Los Diablos Custom" ---------- */
const LOS_DIABLOS_MP3_URL = 'assets/audio/los_diablos_custom.mp3';
let losDiablosAudio = null;

function ensureLosDiablosAudio() {
  if (!AC || !unl) return null;
  if (losDiablosAudio) return losDiablosAudio;
  const el = document.createElement('audio');
  el.src = LOS_DIABLOS_MP3_URL;
  el.loop = true;
  el.preload = 'metadata';
  el.crossOrigin = 'anonymous';

  const f = AC.createBiquadFilter();
  f.type = 'lowpass';
  f.frequency.value = 18000;
  f.Q.value = 0.7;

  const g = AC.createGain();
  g.gain.value = 0;

  const p = AC.createStereoPanner ? AC.createStereoPanner() : null;
  f.connect(g);
  if (p) { g.connect(p); p.connect(BUS_MUS || MG); } else g.connect(BUS_MUS || MG);

  let src = null;
  try {
    src = AC.createMediaElementSource(el);
    src.connect(f);
  } catch (e) {
    console.warn('Los Diablos Custom MediaElementSource fallback:', e);
  }
  losDiablosAudio = { el, src, f, g, p, playPending: false, nextPlayTry: 0 };
  return losDiablosAudio;
}

function syncLosDiablosAudio() {
  if (!AC || !unl) return;
  const { G, P, O, input, world } = GameState;
  const lmList = world && Array.isArray(world.LM) ? world.LM : null;
  const spot = lmList ? lmList.find(l => l && l.n === 'Los Diablos Custom') : null;
  if (!spot) {
    if (losDiablosAudio && losDiablosAudio.el && !losDiablosAudio.el.paused) {
      losDiablosAudio.el.pause();
    }
    return;
  }

  const pausedOrMenu = G.paused || _menuVisible() || document.hidden;
  const maxDist = 52;
  const bay = world && world.tuningBay;
  const cx = bay ? (bay.hx + 12 * Math.cos(bay.rotY || 0)) : (spot.x + 12); /* Centro aproximado del interior del taller */
  const cz = bay ? (bay.hz - 12 * Math.sin(bay.rotY || 0)) : spot.z;
  const dx = cx - P.x, dz = cz - P.z;
  const d = Math.hypot(dx, dz) || 1;

  if (pausedOrMenu || G.inside >= 0 || d >= maxDist + 8) {
    if (losDiablosAudio) {
      if (losDiablosAudio.src) losDiablosAudio.g.gain.setTargetAtTime(0, AC.currentTime, 0.08);
      else losDiablosAudio.el.volume = 0;
      if (!losDiablosAudio.el.paused && (pausedOrMenu || d >= maxDist + 8)) {
        losDiablosAudio.el.pause();
      }
    }
    return;
  }

  const aud = ensureLosDiablosAudio();
  if (!aud) return;

  if (aud.el.paused && !aud.playPending) {
    const now = performance.now();
    if (now >= aud.nextPlayTry) {
      aud.playPending = true;
      aud.nextPlayTry = now + 900;
      const pr = aud.el.play();
      if (pr && typeof pr.then === 'function') {
        pr.then(() => { aud.playPending = false; }).catch(() => { aud.playPending = false; });
      } else {
        aud.playPending = false;
      }
    }
  }

  const t = AC.currentTime;
  let vol = 0, pan = 0, cut = 900;
  if (d < maxDist) {
    const k = Math.max(0, 1 - d / maxDist);
    /* Volumen medio-bajo: pico 0.24 dentro del garage */
    vol = Math.pow(k, 1.35) * 0.24;
    cut = 650 + Math.pow(k, 1.4) * 15500;
    pan = cl((dx * -Math.cos(input.camYaw) + dz * Math.sin(input.camYaw)) / d, -1, 1) * Math.min(1, d / 6);
  }
  if (aud.src) {
    aud.g.gain.setTargetAtTime(vol, t, 0.12);
    aud.f.frequency.setTargetAtTime(cut, t, 0.12);
    if (aud.p) aud.p.pan.setTargetAtTime(pan, t, 0.12);
  } else {
    aud.el.muted = !!O.muted;
    aud.el.volume = O.muted ? 0 : cl(O.vol * O.volMus * vol, 0, 1);
  }
}

/* ---------- Motores (samples reales por categoría con fallback procedural, en BUS_AMB) ---------- */
function mkEng(type) {
  const p = EPR[type] || EPR.car;
  if (SAMPLE_BANK.hasEngine(type)) {
    const sampleLoop = SAMPLE_BANK.createEngineLoop(type, { dest: BUS_AMB || MG });
    if (sampleLoop) return { p, type, sampleLoop };
  }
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
    return { p, type, o1, o2, o3, lfo, lp, nf, ng, out, pn, src: [o1, o2, o3, lfo, ns] };
  }
  const o1 = mk('sawtooth', 60), o2 = IS_MOBILE_AUDIO ? null : mk('sawtooth', 60), o3 = mk('square', 30), lfo = mk('sine', 10);
  const m1 = AC.createGain(), m2 = o2 ? AC.createGain() : null, m3 = AC.createGain();
  const ws = AC.createWaveShaper(), lp = AC.createBiquadFilter();
  const am = AC.createGain(), ld = AC.createGain(), out = AC.createGain();
  const ns = AC.createBufferSource(), nf = AC.createBiquadFilter(), ng = AC.createGain();
  const pn = AC.createStereoPanner ? AC.createStereoPanner() : null;
  m1.gain.value = o2 ? 0.5 : 0.72;
  if (m2) m2.gain.value = 0.35;
  m3.gain.value = p.sub * 0.5;
  ws.curve = WSC; ws.oversample = 'none';
  lp.type = 'lowpass'; lp.Q.value = 1.2;
  am.gain.value = 0.78; ld.gain.value = 0.22; out.gain.value = 0;
  o1.connect(m1); m1.connect(ws);
  if (o2 && m2) { o2.connect(m2); m2.connect(ws); }
  o3.connect(m3); m3.connect(ws);
  ws.connect(lp); lp.connect(am);
  lfo.connect(ld); ld.connect(am.gain);
  ns.buffer = NBF; ns.loop = true;
  nf.type = 'bandpass'; nf.Q.value = 0.7; ng.gain.value = 0;
  ns.connect(nf); nf.connect(ng); ng.connect(out);
  am.connect(out);
  const dest = BUS_AMB || MG;
  if (pn) { out.connect(pn); pn.connect(dest); } else out.connect(dest);
  const srcs = o2 ? [o1, o2, o3, lfo, ns] : [o1, o3, lfo, ns];
  srcs.forEach(o => o.start());
  return { p, type, o1, o2, o3, lfo, lp, nf, ng, out, pn, src: srcs };
}

function setEng(e, sp, thr, vol, pan, doppler = 1) {
  const p = e.p;
  const absSp = Math.abs(sp || 0);
  const dop = cl(Number.isFinite(doppler) ? doppler : 1, 0.78, 1.28);
  const idleAmt = cl(1 - absSp / 2.2, 0, 1) * (1 - cl(thr, 0, 1));
  const t = AC.currentTime;
  if (e.sampleLoop) {
    if (p.electric) {
      const spdNorm = Math.min(1, absSp / p.vm);
      const idleHum = spdNorm < 0.02 && thr < 0.05 ? 0.34 : (0.48 + 0.45 * spdNorm + 0.22 * thr);
      e.sampleLoop.update(cl(spdNorm * dop, 0, 1), thr, vol * idleHum * p.g * 1.9, pan, 0.08);
      return;
    }
    const k = Math.min(0.999, absSp / p.vm);
    const g = Math.floor(k * p.n), w = k * p.n - g;
    const rawRpm = absSp < 0.5 && thr < 0.05 ? 0.08 : (0.12 + 0.88 * (g ? 0.4 + 0.6 * w : w) + thr * 0.12);
    const rpm = Math.min(1, Math.max(0, rawRpm * dop));
    const gainBoost = idleAmt > 0.5 ? 0.72 : (0.66 + 0.30 * rpm + 0.34 * thr);
    e.sampleLoop.update(rpm, thr, vol * gainBoost * p.g * 1.9, pan, 0.08);
    return;
  }
  const S_ = (a, v, c) => a.setTargetAtTime(v, t, c || 0.07);
  if (p.electric) {
    const spdNorm = Math.min(1, absSp / p.vm);
    const f = (p.f0 + (p.f1 - p.f0) * Math.pow(spdNorm, 0.85) + thr * 35) * dop;
    S_(e.o1.frequency, f);
    S_(e.o2.frequency, f * 1.995);
    S_(e.o3.frequency, f * 0.5);
    S_(e.lfo.frequency, p.lf0 + (p.lf1 - p.lf0) * spdNorm);
    S_(e.lp.frequency, p.c0 + (p.c1 - p.c0) * (spdNorm * 0.75 + thr * 0.25));
    S_(e.nf.frequency, 900 + spdNorm * 2400);
    S_(e.ng.gain, (0.015 * idleAmt + spdNorm * 0.05 + thr * 0.04));
    const idleHum = spdNorm < 0.02 && thr < 0.05 ? 0.26 : (0.34 + 0.52 * spdNorm + 0.26 * thr);
    S_(e.out.gain, vol * idleHum * p.g, 0.08);
    if (e.pn) S_(e.pn.pan, pan, 0.1);
    return;
  }
  const k = Math.min(0.999, absSp / p.vm);
  const g = Math.floor(k * p.n), w = k * p.n - g;
  const baseRpm = 0.12 + 0.88 * (g ? 0.4 + 0.6 * w : w) + thr * 0.1;
  const rpm = Math.min(1, Math.max(0, absSp < 0.5 && thr < 0.05 ? 0.06 : baseRpm));
  /* Respiración irregular sutil al ralentí ("motor quieto") para que suene vivo */
  const lopeDepth = (e.type === 'v8' || e.type === 'v10' || e.type === 'truck' || e.type === 'bus' || e.type === 'yukon') ? 0.055 : (e.type === 'moto' ? 0.045 : 0.032);
  const lope = idleAmt > 0.05
    ? (Math.sin(t * 9.5) * 0.6 + Math.sin(t * 16.3) * 0.4) * lopeDepth * idleAmt
    : 0;
  const f = (p.f0 + (p.f1 - p.f0) * rpm) * (1 + lope) * dop;
  S_(e.o1.frequency, f);
  if (e.o2) S_(e.o2.frequency, f * (1.008 + idleAmt * 0.01));
  S_(e.o3.frequency, f * 0.5);
  S_(e.lfo.frequency, p.lf0 + (p.lf1 - p.lf0) * rpm + lope * 14);
  const idleCutBoost = idleAmt * 180;
  S_(e.lp.frequency, p.c0 + idleCutBoost + (p.c1 - p.c0) * (rpm * 0.72 + thr * 0.3));
  S_(e.nf.frequency, 280 + rpm * 1500 + idleAmt * 140);
  S_(e.ng.gain, (0.055 * idleAmt) + thr * 0.12 * (0.3 + rpm));
  const outMul = 0.68 + 0.30 * rpm + 0.36 * thr + 0.08 * idleAmt;
  S_(e.out.gain, vol * outMul * p.g, 0.08);
  if (e.pn) S_(e.pn.pan, pan, 0.1);
}

function killEng(e) {
  if (e.sampleLoop) {
    e.sampleLoop.stop();
    return;
  }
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
  for (const e of ENG.values()) {
    if (e.sampleLoop) e.sampleLoop.update(0, 0, 0, 0, 0.03);
    else e.out.gain.setTargetAtTime(0, t, 0.03);
  }
}

function engTick(dt) {
  const { G, P, SEAT, input, world } = GameState;
  if (G.paused || _menuVisible()) {
    engOff();
    updateRoadWind(0, false, false);
    return;
  }
  if (_popCooldown > 0) _popCooldown -= dt;
  if (_bovCooldown > 0) _bovCooldown -= dt;
  engAcc += dt;
  const engStep = (IS_MOBILE_AUDIO || GameState.O.perf) ? 0.075 : 0.05;
  if (engAcc < engStep) return;
  const stepDt = engAcc;
  engAcc = 0;
  if (!unl || !AC) return;

  const want = new Map();
  const v = P.veh;
  if (v !== engPV) {
    engPV = v;
    _lastVehThr = 0;
    _lastVehSp = 0;
    if (v && !v.bike) {
      engLastVeh = v;
      if (v.type === 'electric') {
        tn(440, 0.14, 'sine', 0.11, 0, 660);
        tn(660, 0.22, 'triangle', 0.1, 0.11, 880);
      } else {
        nz(0.32, 0.18, 900, 0, 'bandpass');
        tn(160, 0.38, 'sawtooth', 0.14, 0, 260);
      }
    }
  }
  if (v && !v.bike && !v.destroyed && !SEAT.on) {
    const keys = input.keys;
    const ky = (keys.KeyW || keys.ArrowUp ? 1 : 0) - (keys.KeyS || keys.ArrowDown ? 1 : 0);
    const engType = resolveEngineCategory(v.type);
    const thr = v.wl > 0 ? 1 : Math.min(1, Math.max(Math.abs(ky), Math.abs(input.jy), (input.vehGas || input.vehRev) ? 1 : 0));
    const absSp = Math.abs(v.v || 0);
    /* Blow-off valve / turbo y pops & bangs al soltar acelerador en autos deportivos o moto */
    if (_lastVehThr > 0.65 && thr < 0.2 && absSp > 12) {
      if ((engType === 'v10' || engType === 'v8') && _bovCooldown <= 0) {
        playBlowOff(cl(absSp / 38, 0.45, 1));
        _bovCooldown = 0.9;
      }
      if ((engType === 'v10' || engType === 'v8' || engType === 'moto') && _popCooldown <= 0) {
        playExhaustPop(cl(absSp / 36, 0.45, 1));
        if (engType === 'v10' && Math.random() < 0.65) {
          setTimeout(() => { if (unl && !GameState.G.paused) playExhaustPop(0.62); }, 95 + ((Math.random() * 65) | 0));
        }
        _popCooldown = 0.55;
      }
    }
    _lastVehThr = thr;
    _lastVehSp = absSp;
    want.set(v, { type: engType, sp: v.v, thr, vol: 0.34, pan: 0, doppler: 1 });
  }
  let introEngVeh = null;
  if (GameState.intro && GameState.intro.active && world.vehs) {
    for (let i = 0; i < world.vehs.length; i++) {
      const w = world.vehs[i];
      if (!w || !w._introEngineOn || w.bike || w.destroyed) continue;
      introEngVeh = w;
      const dx = w.x - P.x, dz = w.z - P.z, d = Math.hypot(dx, dz);
      const att = P._introSeated ? 1 : Math.pow(Math.max(0, 1 - d / 85), 1.4);
      const sp = Math.abs(w.v || 0) + (w._introRev || 0);
      const thr = w._introThr != null ? w._introThr : (sp > 2 ? 0.65 : 0.08);
      const vol = (w._introEngVol != null ? w._introEngVol : 0.34) * att;
      if (vol > 0.004) {
        want.set(w, { type: resolveEngineCategory(w.type), sp, thr, vol, pan: 0, doppler: 1 });
      }
      break;
    }
  }
  const windSpd = v ? v.v : (introEngVeh && P._introSeated ? (introEngVeh.v || 0) : 0);
  updateRoadWind(windSpd, !!((v && !SEAT.on) || (introEngVeh && P._introSeated)), G.inside < 0);

  if (G.inside < 0) {
    const rx = -Math.cos(input.camYaw), rz = Math.sin(input.camYaw);
    /* Último vehículo del jugador: queda regulando (ralentí) cerca cuando te bajás */
    if (engLastVeh && engLastVeh !== v && !engLastVeh.bike && !engLastVeh.destroyed && !engLastVeh.flipped) {
      const dx = engLastVeh.x - P.x, dz = engLastVeh.z - P.z, d = Math.hypot(dx, dz);
      if (d < 28) {
        const k = 1 - d / 28;
        want.set(engLastVeh, {
          type: resolveEngineCategory(engLastVeh.type),
          sp: Math.abs(engLastVeh.v || 0),
          thr: 0,
          vol: 0.24 * k * k,
          pan: Math.max(-1, Math.min(1, (dx * rx + dz * rz) / Math.max(8, d))),
          doppler: 1
        });
      }
    }
    const npcCandidates = [];
    const seenNpc = new Set();
    const consider = (o, sp, thr, volMul, typeOverride) => {
      if (!o || o === v || o.bike || o.destroyed) return;
      const dx = o.x - P.x, dz = o.z - P.z, d = Math.hypot(dx, dz);
      const isIdle = sp < 0.8;
      const maxD = isIdle ? (IS_MOBILE_AUDIO ? 22 : 40) : (IS_MOBILE_AUDIO ? 58 : 98);
      if (d >= maxD) return;
      const att = Math.pow(1 - d / maxD, 1.85);
      const vol = (isIdle ? volMul * 0.72 : volMul) * att;
      if (vol < 0.004) return;
      /* Efecto Doppler real aproximando velocidad radial respecto al jugador */
      let doppler = 1;
      const prev = _npcPrevPos.get(o);
      if (prev && stepDt > 0.005) {
        const vx = (o.x - prev.x) / stepDt;
        const vz = (o.z - prev.z) / stepDt;
        const vRad = (dx * vx + dz * vz) / Math.max(2, d); // >0 se aleja, <0 se acerca
        doppler = cl(1 - vRad / 185, 0.78, 1.28);
      }
      _npcPrevPos.set(o, { x: o.x, z: o.z });
      seenNpc.add(o);
      npcCandidates.push({
        o,
        d,
        cfg: {
          type: typeOverride || resolveEngineCategory(o.type),
          sp,
          thr: isIdle ? 0 : thr,
          vol,
          pan: Math.max(-1, Math.min(1, (dx * rx + dz * rz) / 30)),
          doppler
        }
      });
    };
    for (const c of world.cops) consider(c, Math.abs(c.v || 0), 0.55, 0.25, 'car');
    const peu = GameState.runtime.npcPeugeot;
    if (peu) {
      const revSp = peu._revBoost || 0;
      const baseSp = Math.abs(peu.v || 0);
      const effSp = Math.max(baseSp, revSp);
      const effThr = revSp > 1 ? 1.0 : (peu._sprintMode ? 0.95 : 0.6);
      const effVol = revSp > 1 ? 0.46 : (peu._sprintMode ? 0.34 : 0.24);
      consider(peu, effSp, effThr, effVol, 'car');
    }
    if (world.vehs) {
      for (let i = 0; i < world.vehs.length; i++) {
        const w = world.vehs[i];
        if (!w || !w.npcDriven || w === peu || w === v) continue;
        consider(w, Math.abs(w.v || 0), 0.5, 0.22);
      }
    }
    for (const key of _npcPrevPos.keys()) {
      if (!seenNpc.has(key)) _npcPrevPos.delete(key);
    }
    npcCandidates.sort((a, b) => a.d - b.d);
    const maxNpc = Math.min((IS_MOBILE_AUDIO || GameState.O.perf) ? 2 : 4, npcCandidates.length);
    for (let i = 0; i < maxNpc; i++) {
      const it = npcCandidates[i];
      if (!want.has(it.o)) want.set(it.o, it.cfg);
    }
  }
  for (const [o, e] of ENG) if (!want.has(o)) { killEng(e); ENG.delete(o); }
  for (const [o, w] of want) {
    let e = ENG.get(o);
    if (!e || (e.type !== w.type) || (!e.sampleLoop && SAMPLE_BANK.hasEngine(w.type))) {
      if (e) killEng(e);
      e = mkEng(w.type);
      ENG.set(o, e);
    }
    setEng(e, w.sp, w.thr, w.vol, w.pan, w.doppler);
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

  duckMusic(cl(0.18 + 0.38 * k, 0.15, 0.55), 220);
  sendUrbanEcho(cl(0.65 * k, 0.15, 0.75), 0.34, 980);

  if (SAMPLE_BANK.play('backfire', {
    dest: BUS_SFX || MG,
    gain: k * 1.4,
    pan: cl(pan, -1, 1),
    jitter: 0.08,
    maxDuration: 0.8
  })) return;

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

function silenceContinuousFx() {
  if (!AC) return;
  const t = AC.currentTime;
  engOff();
  if (skidLoop) skidLoop.set(0, 1, null, 0.04);
  if (skidNode) skidNode.g.gain.setTargetAtTime(0, t, 0.04);
  if (sirenLoop) sirenLoop.set(0, 1, null, 0.08);
  if (sirenNode) sirenNode.g.gain.setTargetAtTime(0, t, 0.08);
  if (_roadWindNode) {
    _roadWindNode.gRoad.gain.setTargetAtTime(0, t, 0.06);
    _roadWindNode.gWind.gain.setTargetAtTime(0, t, 0.06);
  }
  if (_envAmbNode) {
    _envAmbNode.gSurf.gain.setTargetAtTime(0, t, 0.06);
    _envAmbNode.gBreeze.gain.setTargetAtTime(0, t, 0.06);
    _envAmbNode.gRain.gain.setTargetAtTime(0, t, 0.06);
  }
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
    onGarageMotor: (opening) => { if (unl) SFX.garageMotor(opening); },
    onHorn: () => { if (unl) SFX.horn(); },
    onBusBell: () => { if (unl) SFX.busBell(); },
    onLocked: () => { if (unl) SFX.locked(); },
    onCash: () => { if (unl) SFX.cash(); },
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
    onSiren: (dist, pan, active) => {
      extSirenT = 0.5;
      updateSpatialSiren(dist, pan, active);
    },
    onBackfire: (dist, pan) => playSpatialBackfire(dist, pan),
    onThunder: (intensity) => playThunder(intensity),
    playSfx: (name) => snd(name),
    toggleMute: () => toggleMute(),
    isMuted: () => isMuted(),
    setBusVolumes: (opts) => setBusVolumes(opts),
    getBusVolumes: () => getBusVolumes(),
    getSampleBankStatus: () => getSampleBankStatus()
  });

  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return;
  try {
    AC = new Ctx({ latencyHint: IS_MOBILE_AUDIO ? 'playback' : 'interactive' });
  } catch (_) {
    AC = new Ctx();
  }

  /* 3 sub-buses -> DynamicsCompressorNode -> MG -> destination */
  MG = AC.createGain();
  MG.gain.value = GameState.O.muted ? 0 : cl(GameState.O.vol ?? 0.6, 0, 1);
  MG.connect(AC.destination);

  COMP = AC.createDynamicsCompressor();
  COMP.threshold.value = -14;
  COMP.knee.value = 12;
  COMP.ratio.value = 8;
  COMP.attack.value = 0.003;
  COMP.release.value = 0.14;
  COMP.connect(MG);

  BUS_SFX = AC.createGain();
  BUS_MUS = AC.createGain();
  BUS_MUS_DUCK = AC.createGain();
  BUS_AMB = AC.createGain();
  BUS_SFX.gain.value = cl(GameState.O.volSfx ?? 1, 0, 1);
  BUS_MUS.gain.value = cl(GameState.O.volMus ?? 1, 0, 1);
  BUS_MUS_DUCK.gain.value = 1.0;
  BUS_AMB.gain.value = cl(GameState.O.volSfx ?? 1, 0, 1);

  /* Cadena de punch para SFX: realce de subgraves + presencia + soft-clipper */
  const sfxBass = AC.createBiquadFilter();
  sfxBass.type = 'lowshelf';
  sfxBass.frequency.value = 85;
  sfxBass.gain.value = 5.5;
  const sfxPres = AC.createBiquadFilter();
  sfxPres.type = 'peaking';
  sfxPres.frequency.value = 2800;
  sfxPres.Q.value = 0.9;
  sfxPres.gain.value = 3.5;
  const sfxDrive = AC.createWaveShaper();
  sfxDrive.curve = SFX_CLIP_CURVE;
  sfxDrive.oversample = 'none';
  BUS_SFX.connect(sfxBass);
  sfxBass.connect(sfxPres);
  sfxPres.connect(sfxDrive);
  sfxDrive.connect(COMP);

  /* Música con ducking automático ante disparos, explosiones y choques */
  BUS_MUS.connect(BUS_MUS_DUCK);
  BUS_MUS_DUCK.connect(COMP);

  /* Cadena de cuerpo para motores / ambiente */
  const ambBass = AC.createBiquadFilter();
  ambBass.type = 'lowshelf';
  ambBass.frequency.value = 80;
  ambBass.gain.value = 4.5;
  const ambPres = AC.createBiquadFilter();
  ambPres.type = 'peaking';
  ambPres.frequency.value = 1900;
  ambPres.Q.value = 0.85;
  ambPres.gain.value = 2.5;
  BUS_AMB.connect(ambBass);
  ambBass.connect(ambPres);
  ambPres.connect(COMP);

  /* Eco urbano: en móvil usa DelayNode liviano (evita FFT convolución estéreo continua que satura el hilo de audio Android) */
  if (IS_MOBILE_AUDIO && AC.createDelay) {
    REV_SEND = AC.createGain();
    REV_SEND.gain.value = 1.0;
    const revDelay = AC.createDelay(0.3);
    revDelay.delayTime.value = 0.085;
    const revLP = AC.createBiquadFilter();
    revLP.type = 'lowpass';
    revLP.frequency.value = 1600;
    REV_OUT = AC.createGain();
    REV_OUT.gain.value = 0.28;
    REV_SEND.connect(revDelay);
    revDelay.connect(revLP);
    revLP.connect(REV_OUT);
    REV_OUT.connect(COMP);
    REV_NODE = revDelay;
  } else if (AC.createConvolver) {
    REV_SEND = AC.createGain();
    REV_SEND.gain.value = 1.0;
    REV_NODE = AC.createConvolver();
    REV_NODE.buffer = createUrbanImpulseBuffer(AC, 0.95);
    const revHP = AC.createBiquadFilter();
    revHP.type = 'highpass';
    revHP.frequency.value = 180;
    REV_OUT = AC.createGain();
    REV_OUT.gain.value = 0.42;
    REV_SEND.connect(REV_NODE);
    REV_NODE.connect(revHP);
    revHP.connect(REV_OUT);
    REV_OUT.connect(COMP);
  }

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

  SAMPLE_BANK.init(AC, { sfx: BUS_SFX, mus: BUS_MUS, amb: BUS_AMB });

  const unlock = () => {
    if (AC.state !== 'running') AC.resume();
    if (!unl) {
      unl = 1;
      const h = $('snd');
      if (h) h.remove();
      SAMPLE_BANK.init(AC, { sfx: BUS_SFX, mus: BUS_MUS, amb: BUS_AMB });
      mp3Sync();
      syncNpcPeugeotAudio();
    }
  };
  ['pointerdown', 'keydown', 'touchstart'].forEach(e => addEventListener(e, unlock, { passive: true }));

  registerResetHandler(() => {
    radioClockSec = 0;
    _radioLastPerf = 0;
    engPV = null;
    engLastVeh = null;
    _lastVehThr = 0;
    _lastVehSp = 0;
    _popCooldown = 0;
    _bovCooldown = 0;
    _duckActive = false;
    _npcPrevPos.clear();
    if (BUS_MUS_DUCK && AC) BUS_MUS_DUCK.gain.setTargetAtTime(1.0, AC.currentTime, 0.05);
    extSirenT = 0;
    silenceContinuousFx();
  });
}

/* Tick siempre-activo para música de menú y radio incluso en pausa (sin setInterval) */
export function updateAudioAlways(dt) {
  if (!AC || !unl) return;
  updateDuckRelease();
  const { G, P, runtime } = GameState;
  const mu = _menuVisible();
  const ld = _loadingVisible();

  if (ld) {
    _radioLastPerf = 0;
    menuMusic.tick(AC, BUS_MUS || MG, { active: false, fadeSec: 0.14 });
    if (mode !== null) setMode(null);
    silenceContinuousFx();
    return;
  }

  const menuEl = $('menu');
  const isPauseMenu = !!(mu && menuEl && menuEl.classList.contains('pm'));
  const nowPerf = performance.now();
  if (!mu || isPauseMenu) {
    if (_radioLastPerf > 0) {
      const realDt = (nowPerf - _radioLastPerf) / 1000;
      if (realDt > 0 && realDt < 30) radioClockSec += realDt;
    }
    _radioLastPerf = nowPerf;
  } else {
    _radioLastPerf = 0;
  }
  menuMusic.tick(AC, BUS_MUS || MG, { active: mu, paused: isPauseMenu, fadeSec: 0.34 });

  modeAcc += dt;
  if (modeAcc >= 0.15) {
    modeAcc = 0;
    if (P.veh && !P.veh.bike) runtime.rVeh = P.veh;
    if (mu && !isPauseMenu) runtime.rVeh = null;
    const rb = rsrc();
    if (mu || !rb || !rb.st) {
      setMode(null);
    } else {
      const live = getRadioClockState();
      setMode(live.track, live.offset);
    }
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
    syncLosDiablosAudio();
  }
}

let _sirenAcc = 0;

/* Tick de gameplay (solo cuando !G.paused) */
export function updateAudio(dt) {
  if (!AC || !unl) return;
  const { G, P, input, world } = GameState;
  const out2 = G.inside < 0;

  engTick(dt);
  updateEnvironmentAmbience(dt);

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
}
