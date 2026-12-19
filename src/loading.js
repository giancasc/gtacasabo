/* ===== src/loading.js — Pantalla de carga cinematográfica estilo GTA 5 (capas en paralaje, secuencia extensible y música atmosférica) ===== */
import { GameState, $ } from './state.js';

/* ---------- Configuración general (fácil de ajustar) ---------- */
export const LOADING_CONFIG = {
  /** Duración base por foto en segundos */
  slideDuration: 7.8,
  /** Duración de los fundidos a negro (ms) */
  fadeInMs: 650,
  crossfadeMs: 600,
  fadeOutMs: 750,
  revealMs: 650,
  /**
   * Cantidad máxima de escenas a mostrar por carga en orden secuencial.
   * null o 0 = muestra todas las escenas de LOADING_SLIDES en orden (Foto 1 → Foto 2 → ...).
   */
  maxSlidesPerLoad: null,
  /**
   * MP3 opcional para la música de carga (ej: 'assets/audio/loading.mp3').
   * Si es null, suena la música atmosférica sintetizada estilo GTA 5.
   */
  musicUrl: null,
  /** Tiempo máximo extra esperando modelos 3D pendientes antes de entrar igual (segundos) */
  assetWaitTimeout: 10
};

/* ---------- Lista secuencial de escenas (para agregar más fotos, sumá objetos acá) ---------- */
export const LOADING_SLIDES = [
  {
    id: 'slide1_cerro',
    duration: 7.8,
    layers: [
      {
        role: 'bg',
        src: 'assets/loading/slide1/bg.jpg',
        zIndex: 1,
        origin: '54% 42%',
        /* Fondo: zoom lento muy sutil (Ken Burns estilo GTA 5) */
        from: { x: 0, y: 0, scale: 1.02 },
        to:   { x: 0, y: 0, scale: 1.085 }
      },
      {
        role: 'mid',
        src: 'assets/loading/slide1/car.png',
        zIndex: 2,
        origin: '58% 88%',
        /* Auto (capa intermedia entre fondo y personaje): se mueve lentamente a la izquierda */
        from: { x: 2.3, y: 0, scale: 1.0 },
        to:   { x: -3.2, y: 0, scale: 1.022 }
      },
      {
        role: 'fg',
        src: 'assets/loading/slide1/char.png',
        zIndex: 3,
        origin: '28% 100%',
        /* Personaje (primer plano, anclado abajo): se mueve muy lentamente a la derecha */
        from: { x: -1.1, y: 0.5, scale: 1.015 },
        to:   { x: 1.5,  y: 0.5, scale: 1.04 }
      }
    ]
  },
  {
    id: 'slide2_cerro_rambla',
    duration: 7.8,
    layers: [
      {
        role: 'bg',
        src: 'assets/loading/slide2/bg.jpg',
        zIndex: 1,
        origin: '54% 42%',
        /* Fondo: mismo zoom lento que slide1 */
        from: { x: 0, y: 0, scale: 1.02 },
        to:   { x: 0, y: 0, scale: 1.085 }
      },
      {
        role: 'mid',
        src: 'assets/loading/slide2/car.png',
        zIndex: 2,
        origin: '33% 88%',
        /* Auto (capa intermedia): se mueve lentamente a la derecha con el mismo zoom que slide1 */
        from: { x: -2.3, y: 0, scale: 1.0 },
        to:   { x: 3.2,  y: 0, scale: 1.022 }
      },
      {
        role: 'fg',
        src: 'assets/loading/slide2/char.png',
        zIndex: 3,
        origin: '79% 100%',
        /* Personaje (primer plano, anclado abajo): se mueve lentamente a la izquierda con el mismo zoom que slide1 */
        from: { x: 1.1,  y: 0.5, scale: 1.015 },
        to:   { x: -1.5, y: 0.5, scale: 1.04 }
      }
    ]
  },
  {
    id: 'slide3_plaza_noche',
    duration: 7.8,
    layers: [
      {
        role: 'bg',
        src: 'assets/loading/slide3/bg.jpg',
        zIndex: 1,
        origin: '54% 46%',
        /* Fondo: mismo zoom lento que slide1, enfocado hacia la fuente y el camino iluminado */
        from: { x: 0, y: 0, scale: 1.02 },
        to:   { x: 0, y: 0, scale: 1.085 }
      },
      {
        role: 'mid',
        src: 'assets/loading/slide3/moto.png',
        zIndex: 2,
        origin: '69% 93%',
        /* Moto (capa intermedia entre fondo y personaje): se mueve lentamente a la izquierda como el auto de slide1 */
        from: { x: 2.3,  y: 0, scale: 1.0 },
        to:   { x: -3.2, y: 0, scale: 1.022 }
      },
      {
        role: 'fg',
        src: 'assets/loading/slide3/char.png',
        zIndex: 3,
        origin: '28% 97%',
        /* Personaje (primer plano, anclado en los pies): misma deriva a la derecha y escala que slide1 */
        from: { x: -1.1, y: 0.5, scale: 1.015 },
        to:   { x: 1.5,  y: 0.5, scale: 1.04 }
      }
    ]
  }
  /*
   * Ejemplo para agregar la Foto 4 más adelante:
   * ,{
   *   id: 'slide4_ejemplo',
   *   duration: 7.8,
   *   layers: [
   *     { role: 'bg',  src: 'assets/loading/slide4/bg.jpg',   zIndex: 1, origin: '50% 50%', from: { x: 0, y: 0, scale: 1.02 }, to: { x: 0, y: 0, scale: 1.08 } },
   *     { role: 'mid', src: 'assets/loading/slide4/mid.png',  zIndex: 2, origin: '50% 85%', from: { x: 2, y: 0, scale: 1.0 },  to: { x: -2.5, y: 0, scale: 1.02 } },
   *     { role: 'fg',  src: 'assets/loading/slide4/char.png', zIndex: 3, origin: '50% 100%', from: { x: -1.2, y: 0.5, scale: 1.015 }, to: { x: 1.4, y: 0.5, scale: 1.04 } }
   *   ]
   * }
   */
];

/* ---------- Seguimiento real de carga de modelos 3D (THREE.DefaultLoadingManager) ---------- */
const _assetState = {
  installed: false,
  pending: 0,
  total: 0,
  loaded: 0,
  errors: 0,
  lastActivity: 0
};

export function installAssetLoadingTracker() {
  if (_assetState.installed) return;
  _assetState.installed = true;
  const mgr = typeof THREE !== 'undefined' ? THREE.DefaultLoadingManager : null;
  if (!mgr) return;

  const prevStart = mgr.onStart;
  const prevProgress = mgr.onProgress;
  const prevLoad = mgr.onLoad;
  const prevError = mgr.onError;

  mgr.onStart = (url, itemsLoaded, itemsTotal) => {
    _assetState.total = Math.max(_assetState.total, itemsTotal | 0);
    _assetState.loaded = itemsLoaded | 0;
    _assetState.pending = Math.max(1, (itemsTotal | 0) - (itemsLoaded | 0));
    _assetState.lastActivity = performance.now();
    if (typeof prevStart === 'function') prevStart.call(mgr, url, itemsLoaded, itemsTotal);
  };

  mgr.onProgress = (url, itemsLoaded, itemsTotal) => {
    _assetState.total = Math.max(_assetState.total, itemsTotal | 0);
    _assetState.loaded = itemsLoaded | 0;
    _assetState.pending = Math.max(0, (itemsTotal | 0) - (itemsLoaded | 0));
    _assetState.lastActivity = performance.now();
    if (typeof prevProgress === 'function') prevProgress.call(mgr, url, itemsLoaded, itemsTotal);
  };

  mgr.onLoad = () => {
    _assetState.pending = 0;
    _assetState.loaded = _assetState.total;
    _assetState.lastActivity = performance.now();
    if (typeof prevLoad === 'function') prevLoad.call(mgr);
  };

  mgr.onError = (url) => {
    _assetState.errors++;
    _assetState.pending = Math.max(0, _assetState.pending - 1);
    _assetState.lastActivity = performance.now();
    if (typeof prevError === 'function') prevError.call(mgr, url);
  };
}

function areWorldAssetsReady(extraWaitSec) {
  if (_assetState.pending <= 0) return true;
  if (extraWaitSec >= (LOADING_CONFIG.assetWaitTimeout || 10)) return true;
  /* Si no hubo actividad de descarga en más de 4 s (ej. algún asset falló silenciosamente), no bloquear */
  if (_assetState.lastActivity > 0 && performance.now() - _assetState.lastActivity > 4000 && extraWaitSec >= 2) {
    return true;
  }
  return false;
}

/* ---------- Caché y precarga de imágenes de escenas ---------- */
const _imgCache = new Map();

function preloadImage(src) {
  if (_imgCache.has(src)) return _imgCache.get(src);
  const p = new Promise(resolve => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => {
      if (typeof img.decode === 'function') {
        img.decode().catch(() => {}).finally(() => resolve(img));
      } else {
        resolve(img);
      }
    };
    img.onerror = () => resolve(img);
    img.src = src;
  });
  _imgCache.set(src, p);
  return p;
}

function preloadSlide(slide) {
  if (!slide || !Array.isArray(slide.layers)) return Promise.resolve();
  return Promise.all(slide.layers.map(l => preloadImage(l.src)));
}

/* ---------- Música atmosférica estilo GTA 5 (Web Audio + soporte MP3) ---------- */
let _getMusicBus = null;
const _music = {
  active: false,
  masterGain: null,
  delayNode: null,
  delayFb: null,
  timer: null,
  step: 0,
  nextTime: 0,
  mp3El: null,
  mp3Src: null,
  mp3Gain: null,
  fadeInterval: null
};

/* Progresión chill estilo "Welcome to Los Santos" en Cm9 → Abmaj7 → Fm9 → G7sus4 (84 BPM) */
const CHORDS = [
  { bass: 65.41, pad: [130.81, 196.00, 233.08, 293.66, 311.13], arp: [311.13, 392.00, 466.16, 587.33, 466.16, 392.00, 311.13, 293.66] }, // Cm9
  { bass: 51.91, pad: [103.83, 155.56, 196.00, 261.63, 311.13], arp: [311.13, 392.00, 523.25, 466.16, 392.00, 311.13, 261.63, 311.13] }, // Abmaj7
  { bass: 43.65, pad: [116.54, 174.61, 207.65, 261.63, 311.13], arp: [349.23, 311.13, 261.63, 311.13, 392.00, 349.23, 311.13, 261.63] }, // Fm9
  { bass: 49.00, pad: [98.00,  146.83, 196.00, 233.08, 293.66], arp: [293.66, 349.23, 392.00, 466.16, 392.00, 349.23, 293.66, 233.08] }  // Gm7/G7sus
];

let _noiseBuf = null;
function getNoiseBuffer(ctx) {
  if (_noiseBuf && _noiseBuf.sampleRate === ctx.sampleRate) return _noiseBuf;
  const len = Math.floor(ctx.sampleRate * 0.5);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  _noiseBuf = buf;
  return buf;
}

function playPadChord(ctx, dest, notes, startTime, dur) {
  const chordGain = ctx.createGain();
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(520, startTime);
  filter.frequency.linearRampToValueAtTime(780, startTime + dur * 0.55);
  filter.frequency.linearRampToValueAtTime(480, startTime + dur);
  filter.Q.value = 1.2;

  chordGain.gain.setValueAtTime(0.0001, startTime);
  chordGain.gain.linearRampToValueAtTime(0.11 / Math.sqrt(notes.length), startTime + 0.65);
  chordGain.gain.setValueAtTime(0.10 / Math.sqrt(notes.length), startTime + Math.max(0.7, dur - 0.85));
  chordGain.gain.exponentialRampToValueAtTime(0.0001, startTime + dur + 0.35);

  filter.connect(chordGain);
  chordGain.connect(dest);

  for (let i = 0; i < notes.length; i++) {
    const f = notes[i];
    const o1 = ctx.createOscillator();
    const o2 = ctx.createOscillator();
    o1.type = 'sawtooth';
    o2.type = 'triangle';
    o1.frequency.setValueAtTime(f * 0.997, startTime);
    o2.frequency.setValueAtTime(f * 1.003, startTime);
    o1.connect(filter);
    o2.connect(filter);
    o1.start(startTime);
    o2.start(startTime);
    o1.stop(startTime + dur + 0.4);
    o2.stop(startTime + dur + 0.4);
  }
}

function playBassNote(ctx, dest, freq, startTime, dur) {
  const osc = ctx.createOscillator();
  const sub = ctx.createOscillator();
  const flt = ctx.createBiquadFilter();
  const g = ctx.createGain();
  osc.type = 'triangle';
  sub.type = 'sine';
  osc.frequency.setValueAtTime(freq * 2, startTime);
  sub.frequency.setValueAtTime(freq, startTime);

  flt.type = 'lowpass';
  flt.frequency.setValueAtTime(280, startTime);
  flt.frequency.exponentialRampToValueAtTime(140, startTime + dur);

  g.gain.setValueAtTime(0.0001, startTime);
  g.gain.linearRampToValueAtTime(0.24, startTime + 0.035);
  g.gain.exponentialRampToValueAtTime(0.0001, startTime + dur);

  osc.connect(flt);
  sub.connect(flt);
  flt.connect(g);
  g.connect(dest);
  osc.start(startTime);
  sub.start(startTime);
  osc.stop(startTime + dur + 0.05);
  sub.stop(startTime + dur + 0.05);
}

function playRhodesPluck(ctx, dest, delayIn, freq, startTime, vel = 0.085) {
  const o1 = ctx.createOscillator();
  const o2 = ctx.createOscillator();
  const g1 = ctx.createGain();
  const g2 = ctx.createGain();
  o1.type = 'sine';
  o2.type = 'triangle';
  o1.frequency.setValueAtTime(freq, startTime);
  o2.frequency.setValueAtTime(freq * 2, startTime);

  g1.gain.setValueAtTime(0.0001, startTime);
  g1.gain.linearRampToValueAtTime(vel, startTime + 0.014);
  g1.gain.exponentialRampToValueAtTime(0.0001, startTime + 1.15);

  g2.gain.setValueAtTime(0.0001, startTime);
  g2.gain.linearRampToValueAtTime(vel * 0.25, startTime + 0.008);
  g2.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.22);

  o1.connect(g1);
  o2.connect(g2);
  g1.connect(dest);
  g2.connect(dest);
  if (delayIn) g1.connect(delayIn);

  o1.start(startTime);
  o2.start(startTime);
  o1.stop(startTime + 1.25);
  o2.stop(startTime + 0.3);
}

function playSoftKick(ctx, dest, startTime) {
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = 'sine';
  o.frequency.setValueAtTime(108, startTime);
  o.frequency.exponentialRampToValueAtTime(42, startTime + 0.14);
  g.gain.setValueAtTime(0.0001, startTime);
  g.gain.linearRampToValueAtTime(0.24, startTime + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.24);
  o.connect(g);
  g.connect(dest);
  o.start(startTime);
  o.stop(startTime + 0.27);
}

function playSoftSnare(ctx, dest, startTime) {
  const src = ctx.createBufferSource();
  src.buffer = getNoiseBuffer(ctx);
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = 1350;
  bp.Q.value = 0.9;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, startTime);
  g.gain.linearRampToValueAtTime(0.065, startTime + 0.006);
  g.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.14);
  src.connect(bp);
  bp.connect(g);
  g.connect(dest);
  src.start(startTime);
  src.stop(startTime + 0.16);
}

function playSoftHat(ctx, dest, startTime, accent) {
  const src = ctx.createBufferSource();
  src.buffer = getNoiseBuffer(ctx);
  const hp = ctx.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.value = 7400;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, startTime);
  g.gain.linearRampToValueAtTime(accent ? 0.026 : 0.014, startTime + 0.004);
  g.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.055);
  src.connect(hp);
  hp.connect(g);
  g.connect(dest);
  src.start(startTime);
  src.stop(startTime + 0.07);
}

function startSynthLoadingMusic(ctx, bus) {
  if (ctx.state === 'suspended') {
    ctx.resume().catch(() => {});
  }
  const master = ctx.createGain();
  const now = ctx.currentTime;
  master.gain.setValueAtTime(0.0001, now);
  master.gain.linearRampToValueAtTime(0.88, now + 0.95);
  master.connect(bus);

  /* Delay cálido para el piano eléctrico (ambiente GTA V) */
  const delay = ctx.createDelay(1.0);
  delay.delayTime.value = (60 / 84) * 0.75; // corchea con puntillo a 84 BPM
  const delayFlt = ctx.createBiquadFilter();
  delayFlt.type = 'lowpass';
  delayFlt.frequency.value = 1450;
  const delayFb = ctx.createGain();
  delayFb.gain.value = 0.32;
  const delayWet = ctx.createGain();
  delayWet.gain.value = 0.36;

  delay.connect(delayFlt);
  delayFlt.connect(delayFb);
  delayFb.connect(delay);
  delayFlt.connect(delayWet);
  delayWet.connect(master);

  _music.active = true;
  _music.masterGain = master;
  _music.delayNode = delay;
  _music.delayFb = delayFb;
  _music.step = 0;
  _music.nextTime = now + 0.06;

  const stepDur = 60 / 84 / 4; // semicorchea a 84 BPM (~0.1786 s)

  const scheduleTick = () => {
    if (!_music.active) return;
    const tNow = ctx.currentTime;
    while (_music.nextTime < tNow + 0.3) {
      const s = _music.step;
      const bar = Math.floor(s / 16) % CHORDS.length;
      const stepInBar = s % 16;
      const chord = CHORDS[bar];
      const t = _music.nextTime;

      /* Colchón analógico al inicio de cada compás */
      if (stepInBar === 0) {
        playPadChord(ctx, master, chord.pad, t, stepDur * 16);
      }
      /* Bajo profundo sincopado */
      if (stepInBar === 0) {
        playBassNote(ctx, master, chord.bass, t, stepDur * 6);
      } else if (stepInBar === 6) {
        playBassNote(ctx, master, chord.bass, t, stepDur * 4);
      } else if (stepInBar === 10) {
        playBassNote(ctx, master, chord.bass * 1.122, t, stepDur * 3);
      } else if (stepInBar === 14) {
        playBassNote(ctx, master, chord.bass, t, stepDur * 2);
      }
      /* Notas atmosféricas Rhodes con delay */
      if (stepInBar === 0 || stepInBar === 3 || stepInBar === 6 || stepInBar === 10 || stepInBar === 14) {
        const arpIdx = Math.floor(stepInBar / 2) % chord.arp.length;
        const vel = stepInBar === 0 || stepInBar === 10 ? 0.095 : 0.065;
        playRhodesPluck(ctx, master, delay, chord.arp[arpIdx], t, vel);
      }
      /* Base rítmica chill (entra sutilmente después del primer medio compás) */
      if (s >= 8) {
        if (stepInBar === 0 || stepInBar === 10) playSoftKick(ctx, master, t);
        if (stepInBar === 4 || stepInBar === 12) playSoftSnare(ctx, master, t);
        if (stepInBar % 2 === 0) playSoftHat(ctx, master, t, stepInBar % 4 === 2);
      }

      _music.step++;
      _music.nextTime += stepDur;
    }
  };

  scheduleTick();
  _music.timer = setInterval(scheduleTick, 90);
}

function startLoadingMusic() {
  stopLoadingMusicImmediate();
  const busInfo = typeof _getMusicBus === 'function' ? _getMusicBus() : null;
  if (!busInfo || !busInfo.ctx || !busInfo.bus) return;
  const { ctx, bus } = busInfo;

  /* Si el usuario configuró un MP3 propio, reproducirlo por BUS_MUS con fallback al synth */
  if (LOADING_CONFIG.musicUrl) {
    try {
      const el = new Audio(LOADING_CONFIG.musicUrl);
      el.loop = true;
      el.crossOrigin = 'anonymous';
      const g = ctx.createGain();
      const now = ctx.currentTime;
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(0.95, now + 0.9);
      const src = ctx.createMediaElementSource(el);
      src.connect(g);
      g.connect(bus);
      _music.active = true;
      _music.mp3El = el;
      _music.mp3Src = src;
      _music.mp3Gain = g;
      _music.masterGain = g;
      el.play().catch(() => {
        stopLoadingMusicImmediate();
        startSynthLoadingMusic(ctx, bus);
      });
      return;
    } catch (_) {
      /* Fallback transparente al synth atmosférico */
    }
  }

  startSynthLoadingMusic(ctx, bus);
}

function fadeOutLoadingMusic(durationMs = 900) {
  if (!_music.active) return;
  if (_music.timer) {
    clearInterval(_music.timer);
    _music.timer = null;
  }
  const busInfo = typeof _getMusicBus === 'function' ? _getMusicBus() : null;
  const ctx = busInfo && busInfo.ctx;
  const durSec = Math.max(0.15, durationMs / 1000);

  if (ctx && _music.masterGain) {
    try {
      const now = ctx.currentTime;
      _music.masterGain.gain.cancelScheduledValues(now);
      _music.masterGain.gain.setValueAtTime(Math.max(0.0001, _music.masterGain.gain.value), now);
      _music.masterGain.gain.exponentialRampToValueAtTime(0.0001, now + durSec);
    } catch (_) {}
  }
  _music.active = false;
  setTimeout(stopLoadingMusicImmediate, durationMs + 120);
}

function stopLoadingMusicImmediate() {
  _music.active = false;
  if (_music.timer) {
    clearInterval(_music.timer);
    _music.timer = null;
  }
  if (_music.fadeInterval) {
    clearInterval(_music.fadeInterval);
    _music.fadeInterval = null;
  }
  if (_music.mp3El) {
    try { _music.mp3El.pause(); _music.mp3El.currentTime = 0; } catch (_) {}
    _music.mp3El = null;
  }
  if (_music.mp3Src) {
    try { _music.mp3Src.disconnect(); } catch (_) {}
    _music.mp3Src = null;
  }
  if (_music.delayFb) {
    try { _music.delayFb.disconnect(); } catch (_) {}
    _music.delayFb = null;
  }
  if (_music.delayNode) {
    try { _music.delayNode.disconnect(); } catch (_) {}
    _music.delayNode = null;
  }
  if (_music.masterGain) {
    try { _music.masterGain.disconnect(); } catch (_) {}
    _music.masterGain = null;
  }
  _music.mp3Gain = null;
}

/* ---------- Motor visual de la pantalla de carga ---------- */
let _root = null;
let _stage = null;
let _layersHost = null;
let _curtain = null;
let _indicator = null;

let _active = false;
let _rafId = 0;
let _runToken = 0;
let _activeLayers = []; // [{ el, cfg }]
let _slideQueue = [];
let _slideIdx = 0;
let _slideStartMs = 0;
let _slideDurMs = 7800;
let _state = 'idle'; // 'idle' | 'playing' | 'crossfade' | 'waiting_assets' | 'finishing' | 'revealing'
let _waitStartMs = 0;
let _onComplete = null;

function ensureDOM() {
  if (_root) return;
  _root = $('gta-loading');
  if (!_root) return;
  _stage = _root.querySelector('.ls-stage');
  _layersHost = _root.querySelector('.ls-layers');
  _curtain = _root.querySelector('.ls-curtain');
  _indicator = _root.querySelector('.ls-indicator');
}

function layoutStage() {
  if (!_stage) return;
  const vw = window.innerWidth || 1280;
  const vh = window.innerHeight || 720;
  const aspect = 16 / 9;

  let stageW, stageH;
  if (vw / vh >= aspect) {
    stageW = vw;
    stageH = vw / aspect;
  } else {
    stageH = vh;
    stageW = vh * aspect;
  }

  const left = (vw - stageW) * 0.5;
  /* En pantallas más anchas que 16:9, recortar máximo 10% arriba para no cortar gorra ni bandera,
     y garantizar que el borde inferior del personaje siempre quede anclado debajo del borde de pantalla */
  const overflowY = Math.max(0, stageH - vh);
  const top = overflowY > 0 ? -Math.min(overflowY * 0.45, stageH * 0.10) : 0;

  _stage.style.width = stageW.toFixed(2) + 'px';
  _stage.style.height = stageH.toFixed(2) + 'px';
  _stage.style.left = left.toFixed(2) + 'px';
  _stage.style.top = top.toFixed(2) + 'px';
}

function mountSlide(slide) {
  if (!_layersHost || !slide) return;
  _layersHost.innerHTML = '';
  _activeLayers = [];

  const layers = Array.isArray(slide.layers) ? slide.layers : [];
  for (let i = 0; i < layers.length; i++) {
    const cfg = layers[i];
    const img = document.createElement('img');
    img.className = 'ls-layer ls-layer-' + (cfg.role || 'mid');
    img.src = cfg.src;
    img.alt = '';
    img.draggable = false;
    img.style.zIndex = String(cfg.zIndex != null ? cfg.zIndex : i + 1);
    img.style.transformOrigin = cfg.origin || '50% 50%';
    _layersHost.appendChild(img);
    _activeLayers.push({ el: img, cfg });
  }

  applySlideProgress(0);
}

function applySlideProgress(p) {
  /* Si se pasa de 1.0 mientras espera carga 3D, sigue derivando con suavidad amortiguada sin congelarse */
  const t = p <= 1 ? p : 1 + Math.atan((p - 1) * 1.4) * 0.35;
  for (let i = 0; i < _activeLayers.length; i++) {
    const { el, cfg } = _activeLayers[i];
    const f = cfg.from || { x: 0, y: 0, scale: 1 };
    const to = cfg.to || f;
    const x = f.x + (to.x - f.x) * t;
    const y = (f.y || 0) + ((to.y || 0) - (f.y || 0)) * t;
    const sc = (f.scale || 1) + ((to.scale || 1) - (f.scale || 1)) * t;
    el.style.transform = `translate3d(${x.toFixed(4)}%, ${y.toFixed(4)}%, 0) scale(${sc.toFixed(5)})`;
  }
}

function setCurtain(opacity, durationMs) {
  if (!_curtain) return;
  _curtain.style.transition = `opacity ${durationMs}ms ease`;
  _curtain.style.opacity = String(opacity);
}

function transitionToNextSlide(token) {
  if (!_active || token !== _runToken) return;
  _state = 'crossfade';
  const halfFade = Math.round((LOADING_CONFIG.crossfadeMs || 600) * 0.55);
  setCurtain(1, halfFade);

  const nextIdx = _slideIdx + 1;
  const nextSlide = _slideQueue[nextIdx];
  const preloadPromise = preloadSlide(nextSlide);

  setTimeout(() => {
    preloadPromise.then(() => {
      if (!_active || token !== _runToken) return;
      _slideIdx = nextIdx;
      _slideDurMs = ((nextSlide.duration || LOADING_CONFIG.slideDuration || 7.8) * 1000);
      mountSlide(nextSlide);
      _slideStartMs = performance.now();
      _state = 'playing';
      /* Precargar la escena siguiente si existe */
      if (_slideQueue[_slideIdx + 1]) preloadSlide(_slideQueue[_slideIdx + 1]);
      requestAnimationFrame(() => {
        if (!_active || token !== _runToken) return;
        setCurtain(0, halfFade + 80);
      });
    });
  }, halfFade + 40);
}

function beginFinishSequence(token) {
  if (!_active || token !== _runToken || _state === 'finishing' || _state === 'revealing') return;
  _state = 'finishing';

  const fadeOutMs = LOADING_CONFIG.fadeOutMs || 750;
  const revealMs = LOADING_CONFIG.revealMs || 650;

  fadeOutLoadingMusic(fadeOutMs + 250);
  if (_indicator) {
    _indicator.style.transition = `opacity ${Math.round(fadeOutMs * 0.7)}ms ease`;
    _indicator.style.opacity = '0';
  }
  setCurtain(1, fadeOutMs);

  setTimeout(() => {
    if (token !== _runToken) return;
    _state = 'revealing';
    if (_rafId) {
      cancelAnimationFrame(_rafId);
      _rafId = 0;
    }

    /* Liberar estado de carga antes de arrancar la partida/intro detrás de la pantalla negra */
    _active = false;
    if (GameState.runtime) GameState.runtime.loading = 0;
    GameState.G.busy = 0;
    document.body.classList.remove('loading-active');

    /* Ocultar el arte detrás de la cortina negra antes de revelar el mundo 3D */
    if (_stage) _stage.style.visibility = 'hidden';
    if (_root) _root.style.pointerEvents = 'none';

    /* Ejecutar el arranque real de la partida (o intro) detrás de la pantalla negra */
    const cb = _onComplete;
    _onComplete = null;
    if (typeof cb === 'function') {
      try { cb(); } catch (err) { console.error('Error al entrar al juego desde carga:', err); }
    }

    /* Fundido suave desde negro hacia Casabó */
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        if (token !== _runToken) return;
        if (_root) {
          _root.style.transition = `opacity ${revealMs}ms ease`;
          _root.style.opacity = '0';
        }
        setTimeout(() => {
          if (token !== _runToken) return;
          cleanupLoadingScreen();
        }, revealMs + 40);
      });
    });
  }, fadeOutMs + 60);
}

function cleanupLoadingScreen() {
  _active = false;
  _state = 'idle';
  if (_rafId) {
    cancelAnimationFrame(_rafId);
    _rafId = 0;
  }
  if (GameState.runtime) GameState.runtime.loading = 0;
  document.body.classList.remove('loading-active');
  if (_root) {
    _root.classList.remove('on');
    _root.style.display = 'none';
    _root.style.opacity = '';
    _root.style.transition = '';
    _root.style.pointerEvents = '';
  }
  if (_stage) _stage.style.visibility = '';
  if (_layersHost) _layersHost.innerHTML = '';
  _activeLayers = [];
  stopLoadingMusicImmediate();
}

function tickLoading(now) {
  if (!_active) return;
  _rafId = requestAnimationFrame(tickLoading);

  const elapsedMs = Math.max(0, now - _slideStartMs);
  const p = _slideDurMs > 0 ? elapsedMs / _slideDurMs : 1;
  applySlideProgress(p);

  if (_state === 'playing' && elapsedMs >= _slideDurMs) {
    if (_slideIdx + 1 < _slideQueue.length) {
      transitionToNextSlide(_runToken);
    } else {
      _state = 'waiting_assets';
      _waitStartMs = now;
    }
  }

  if (_state === 'waiting_assets') {
    const extraSec = (now - _waitStartMs) * 0.001;
    if (areWorldAssetsReady(extraSec)) {
      beginFinishSequence(_runToken);
    }
  }
}

/* ---------- API pública ---------- */
export function isLoadingActive() {
  return _active;
}

export function initLoading(deps = {}) {
  _getMusicBus = deps.getMusicBus || null;
  installAssetLoadingTracker();
  ensureDOM();
  layoutStage();
  window.addEventListener('resize', layoutStage, { passive: true });
  window.addEventListener('orientationchange', () => setTimeout(layoutStage, 60), { passive: true });

  /* Precargar la primera escena apenas abre el juego para que entre sin parpadeos */
  if (LOADING_SLIDES.length > 0) {
    preloadSlide(LOADING_SLIDES[0]);
  }
}

export function startLoadingScreen(onComplete) {
  ensureDOM();
  if (!_root || LOADING_SLIDES.length === 0) {
    if (typeof onComplete === 'function') onComplete();
    return;
  }

  _runToken++;
  const token = _runToken;

  if (_rafId) {
    cancelAnimationFrame(_rafId);
    _rafId = 0;
  }

  const maxSlides = LOADING_CONFIG.maxSlidesPerLoad;
  _slideQueue = (maxSlides && maxSlides > 0)
    ? LOADING_SLIDES.slice(0, maxSlides)
    : LOADING_SLIDES.slice();

  _slideIdx = 0;
  _onComplete = onComplete || null;
  _active = true;
  _state = 'playing';

  if (GameState.runtime) GameState.runtime.loading = 1;
  GameState.G.paused = 1;
  GameState.G.busy = 1;
  document.body.classList.add('loading-active');

  layoutStage();

  /* Preparar pantalla en negro sólido antes de mostrar la primera foto */
  _root.style.transition = 'none';
  _root.style.opacity = '1';
  _root.style.display = 'block';
  _root.style.pointerEvents = 'auto';
  _root.classList.add('on');
  if (_stage) _stage.style.visibility = 'visible';
  if (_curtain) {
    _curtain.style.transition = 'none';
    _curtain.style.opacity = '1';
  }
  if (_indicator) {
    _indicator.style.transition = 'none';
    _indicator.style.opacity = '0';
  }

  startLoadingMusic();

  const firstSlide = _slideQueue[0];
  _slideDurMs = (firstSlide.duration || LOADING_CONFIG.slideDuration || 7.8) * 1000;

  preloadSlide(firstSlide).then(() => {
    if (!_active || token !== _runToken) return;
    mountSlide(firstSlide);
    layoutStage();
    _slideStartMs = performance.now();

    /* Precargar la foto 2 si ya existe */
    if (_slideQueue[1]) preloadSlide(_slideQueue[1]);

    _rafId = requestAnimationFrame(tickLoading);

    /* Fundido cinematográfico desde negro hacia la escena + aparición de "Cargando" */
    requestAnimationFrame(() => {
      if (!_active || token !== _runToken) return;
      const fadeInMs = LOADING_CONFIG.fadeInMs || 650;
      setCurtain(0, fadeInMs);
      if (_indicator) {
        _indicator.style.transition = `opacity ${fadeInMs}ms ease`;
        _indicator.style.opacity = '1';
      }
    });
  });
}
