/* ===== src/loading.js — Pantalla de carga cinematográfica estilo GTA 5 (capas en paralaje, secuencia extensible y música atmosférica) ===== */
import { GameState, $ } from './state.js';

/* ---------- Configuración general (fácil de ajustar) ---------- */
export const LOADING_CONFIG = {
  /** Duración base por foto en segundos */
  slideDuration: 7.2,
  /** Tiempo mínimo cinematográfico antes de habilitar el salto rápido (segundos) */
  minReadyGraceSec: 1.8,
  /** Duración de los fundidos a negro (ms) */
  fadeInMs: 550,
  crossfadeMs: 550,
  fadeOutMs: 520,
  revealMs: 520,
  /**
   * Cantidad máxima de escenas a mostrar por carga en orden secuencial.
   * null o 0 = muestra todas las escenas de LOADING_SLIDES en bucle hasta que el usuario continúe.
   */
  maxSlidesPerLoad: null,
  /**
   * MP3 opcional para la música de carga (ej: 'assets/audio/loading.mp3').
   * Si es null, suena la música atmosférica sintetizada estilo GTA 5.
   */
  musicUrl: null,
  /** Tiempo máximo extra esperando modelos 3D pendientes antes de entrar igual (segundos) */
  assetWaitTimeout: 8
};

const LOADING_TIPS = [
  'Pasá por Los Diablos Custom para tunear motor, turbo, neón, alerón y reparar tu vehículo.',
  'Abrí el celular (P) para activar Buber, depositar en MyMoney o correr Contrarreloj callejero.',
  'Cambiá el clima desde Opciones o dejalo en Auto para ver lluvia, niebla y tormentas en el Cerro.',
  'Subí a la azotea del Vice Parking para probar la rampa de Stunt Jump hacia el oeste.',
  'Los faroles de hormigón y sodio iluminan la rambla y Casabó al caer el sol.'
];

const LOADING_EXTRA_CSS = `
#gta-loading .ls-tip-wrap{
  position:absolute;
  left:calc(env(safe-area-inset-left,0px) + clamp(20px,3.2vw,48px));
  bottom:calc(env(safe-area-inset-bottom,0px) + clamp(18px,3.6vh,40px));
  z-index:8;
  max-width:min(520px,58vw);
  padding:8px 14px;
  border-radius:3px;
  background:rgba(8,10,14,.68);
  color:#e8edf5;
  font:600 clamp(12px,1.1vw,14px)/1.4 'Segoe UI',system-ui,-apple-system,sans-serif !important;
  text-shadow:0 1px 2px #000;
  pointer-events:none;
  opacity:0;
  transition:opacity .45s ease;
}
#gta-loading .ls-ready-btn{
  display:none;
  align-items:center;
  justify-content:center;
  padding:8px 16px;
  border-radius:3px;
  border:none;
  background:rgba(8,10,14,.68);
  color:#e8edf5;
  font:600 clamp(13px,1.15vw,15px)/1.2 'Segoe UI',system-ui,-apple-system,sans-serif !important;
  text-shadow:0 1px 2px #000;
  cursor:pointer;
  pointer-events:auto;
  transition:background .15s ease,color .15s ease,transform .08s ease;
}
#gta-loading .ls-ready-btn:hover,
#gta-loading .ls-ready-btn:active{
  background:rgba(8,10,14,.86);
  color:#ffffff;
  transform:scale(.98);
}
#gta-loading .ls-ready-btn.on{display:inline-flex}
@media (max-width:640px){
  #gta-loading .ls-tip-wrap{display:none}
}
`;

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
let _getMusicBus = null; let _noiseBuf = null;
const _music = { active: false, masterGain: null, delayNode: null, delayFb: null, timer: null, mp3El: null, mp3Src: null };
/* Cm9 → Abmaj7 → Fm9 → G7sus (84 BPM): [bajo, pad, arpegio] */
const CHORDS = [
  [65.41, [130.81, 196.00, 233.08, 293.66, 311.13], [311.13, 392.00, 466.16, 587.33, 466.16, 392.00, 311.13, 293.66]],
  [51.91, [103.83, 155.56, 196.00, 261.63, 311.13], [311.13, 392.00, 523.25, 466.16, 392.00, 311.13, 261.63, 311.13]],
  [43.65, [116.54, 174.61, 207.65, 261.63, 311.13], [349.23, 311.13, 261.63, 311.13, 392.00, 349.23, 311.13, 261.63]],
  [49.00, [98.00, 146.83, 196.00, 233.08, 293.66], [293.66, 349.23, 392.00, 466.16, 392.00, 349.23, 293.66, 233.08]]
];
const chain = (...n) => { for (let i = 1; i < n.length; i++) n[i - 1].connect(n[i]); return n[n.length - 1]; };
/* Automatización: 's' = fijar, 'l' = rampa lineal, 'e' = rampa exponencial */
const RAMP = { s: 'setValueAtTime', l: 'linearRampToValueAtTime', e: 'exponentialRampToValueAtTime' };
function ev(param, ...a) { for (let i = 0; i < a.length; i += 3) param[RAMP[a[i]]](a[i + 1], a[i + 2]); }
function osc(ctx, type, freq, t, end) {
  const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(freq, t); o.start(t); o.stop(end);
  return o;
}
function filter(ctx, type, freq) {
  const f = ctx.createBiquadFilter(); f.type = type; if (freq) f.frequency.value = freq; return f;
}
/* Envolvente percusiva */
function perc(ctx, t, peak, att, dec) {
  const g = ctx.createGain(); ev(g.gain, 's', 0.0001, t, 'l', peak, t + att, 'e', 0.0001, t + dec); return g;
}

function playPadChord(ctx, dest, notes, t, dur) {
  const g = ctx.createGain(), lp = filter(ctx, 'lowpass'), n = Math.sqrt(notes.length); lp.Q.value = 1.2;
  ev(lp.frequency, 's', 520, t, 'l', 780, t + dur * 0.55, 'l', 480, t + dur);
  ev(g.gain, 's', 0.0001, t, 'l', 0.11 / n, t + 0.65,
    's', 0.10 / n, t + Math.max(0.7, dur - 0.85), 'e', 0.0001, t + dur + 0.35);
  chain(lp, g, dest);
  for (const f of notes) {
    osc(ctx, 'sawtooth', f * 0.997, t, t + dur + 0.4).connect(lp);
    osc(ctx, 'triangle', f * 1.003, t, t + dur + 0.4).connect(lp);
  }
}

function playBassNote(ctx, dest, freq, t, dur) {
  const lp = filter(ctx, 'lowpass'); ev(lp.frequency, 's', 280, t, 'e', 140, t + dur);
  osc(ctx, 'triangle', freq * 2, t, t + dur + 0.05).connect(lp);
  osc(ctx, 'sine', freq, t, t + dur + 0.05).connect(lp); chain(lp, perc(ctx, t, 0.24, 0.035, dur), dest);
}

function playRhodes(ctx, dest, delayIn, freq, t, vel) {
  const g1 = perc(ctx, t, vel, 0.014, 1.15); chain(osc(ctx, 'sine', freq, t, t + 1.25), g1, dest);
  chain(osc(ctx, 'triangle', freq * 2, t, t + 0.3), perc(ctx, t, vel * 0.25, 0.008, 0.22), dest); g1.connect(delayIn);
}

function playKick(ctx, dest, t) {
  const o = osc(ctx, 'sine', 108, t, t + 0.27); o.frequency.exponentialRampToValueAtTime(42, t + 0.14);
  chain(o, perc(ctx, t, 0.24, 0.008, 0.24), dest);
}

/* Caja y hi-hat: ruido filtrado */
function playNoise(ctx, dest, t, type, freq, q, peak, att, dec, len) {
  if (!_noiseBuf || _noiseBuf.sampleRate !== ctx.sampleRate) {
    _noiseBuf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.5), ctx.sampleRate);
    const d = _noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const src = ctx.createBufferSource(), flt = filter(ctx, type, freq); src.buffer = _noiseBuf; if (q) flt.Q.value = q;
  chain(src, flt, perc(ctx, t, peak, att, dec), dest); src.start(t); src.stop(t + len);
}

function startSynthLoadingMusic(ctx, bus) {
  if (ctx.state === 'suspended') ctx.resume().catch(() => {}); const master = ctx.createGain(), now = ctx.currentTime;
  ev(master.gain, 's', 0.0001, now, 'l', 0.88, now + 0.95); master.connect(bus);
  const delay = ctx.createDelay(1.0), fb = ctx.createGain(), wet = ctx.createGain();
  const dlp = filter(ctx, 'lowpass', 1450); delay.delayTime.value = (60 / 84) * 0.75; fb.gain.value = 0.32;
  wet.gain.value = 0.36; chain(delay, dlp, fb, delay); chain(dlp, wet, master);
  Object.assign(_music, { active: true, masterGain: master, delayNode: delay, delayFb: fb });
  const step = 60 / 84 / 4;
  /* Bajo sincopado: step -> [duración en steps, multiplicador de frecuencia] */
  const BASS = { 0: [6, 1], 6: [4, 1], 10: [3, 1.122], 14: [2, 1] }; let n = 0, t = now + 0.06;
  const tick = () => {
    if (!_music.active) return;
    for (; t < ctx.currentTime + 0.3; n++, t += step) {
      const s = n % 16, [bass, pad, arp] = CHORDS[Math.floor(n / 16) % CHORDS.length];
      if (s === 0) playPadChord(ctx, master, pad, t, step * 16);
      if (BASS[s]) playBassNote(ctx, master, bass * BASS[s][1], t, step * BASS[s][0]);
      if ([0, 3, 6, 10, 14].includes(s)) {
        playRhodes(ctx, master, delay, arp[Math.floor(s / 2) % arp.length], t, s === 0 || s === 10 ? 0.095 : 0.065);
      }
      if (n < 8) continue; /* la base rítmica entra tras medio compás */
      if (s === 0 || s === 10) playKick(ctx, master, t);
      if (s === 4 || s === 12) playNoise(ctx, master, t, 'bandpass', 1350, 0.9, 0.065, 0.006, 0.14, 0.16);
      if (s % 2 === 0) playNoise(ctx, master, t, 'highpass', 7400, 0, s % 4 === 2 ? 0.026 : 0.014, 0.004, 0.055, 0.07);
    }
  };
  tick(); _music.timer = setInterval(tick, 90);
}

const musicBus = () => typeof _getMusicBus === 'function' ? _getMusicBus() : null;
function startLoadingMusic() {
  stopLoadingMusicImmediate(); const info = musicBus(); if (!info || !info.ctx || !info.bus) return;
  const { ctx, bus } = info;
  if (LOADING_CONFIG.musicUrl) { /* MP3 propio, con el synth como respaldo */
    try {
      const el = new Audio(LOADING_CONFIG.musicUrl); el.loop = true; el.crossOrigin = 'anonymous';
      const g = ctx.createGain(), now = ctx.currentTime; ev(g.gain, 's', 0.0001, now, 'l', 0.95, now + 0.9);
      const src = ctx.createMediaElementSource(el); chain(src, g, bus);
      Object.assign(_music, { active: true, mp3El: el, mp3Src: src, masterGain: g });
      el.play().catch(() => {
        stopLoadingMusicImmediate(); startSynthLoadingMusic(ctx, bus);
      });
      return;
    } catch (_) {}
  }
  startSynthLoadingMusic(ctx, bus);
}

function fadeOutLoadingMusic(durationMs = 900) {
  if (!_music.active) return; clearInterval(_music.timer); _music.timer = null; const ctx = musicBus()?.ctx;
  if (ctx && _music.masterGain) {
    try {
      const now = ctx.currentTime, gain = _music.masterGain.gain; gain.cancelScheduledValues(now);
      ev(gain, 's', Math.max(0.0001, gain.value), now, 'e', 0.0001, now + Math.max(0.15, durationMs / 1000));
    } catch (_) {}
  }
  _music.active = false; setTimeout(stopLoadingMusicImmediate, durationMs + 120);
}

function stopLoadingMusicImmediate() {
  _music.active = false; clearInterval(_music.timer); _music.timer = null;
  if (_music.mp3El) {
    try { _music.mp3El.pause(); _music.mp3El.currentTime = 0; } catch (_) {}
    _music.mp3El = null;
  }
  for (const k of ['mp3Src', 'delayFb', 'delayNode', 'masterGain']) {
    try { _music[k]?.disconnect(); } catch (_) {}
    _music[k] = null;
  }
}

/* ---------- Motor visual de la pantalla de carga ---------- */
let _root = null;
let _stage = null;
let _layersHost = null;
let _curtain = null;
let _indicator = null;
let _indText = null;
let _indSpinner = null;
let _readyBtn = null;
let _tipEl = null;

let _active = false;
let _rafId = 0;
let _runToken = 0;
let _activeLayers = []; // [{ el, cfg, anim }]
let _slideQueue = [];
let _slideIdx = 0;
let _loadStartMs = 0;
let _slideStartMs = 0;
let _slideDurMs = 7200;
let _readyToEnter = false;
let _tipIdx = 0;
let _tipStep = 0;
let _lastIndLabel = '';
let _state = 'idle'; // 'idle' | 'playing' | 'crossfade' | 'finishing' | 'revealing'
let _onComplete = null;
let _skipBound = false;

function ensureDOM() {
  if (_root) return;
  _root = $('gta-loading');
  if (!_root) return;
  if (!document.getElementById('gta-loading-extra-css')) {
    const st = document.createElement('style');
    st.id = 'gta-loading-extra-css';
    st.textContent = LOADING_EXTRA_CSS;
    document.head.appendChild(st);
  }
  _stage = _root.querySelector('.ls-stage');
  _layersHost = _root.querySelector('.ls-layers');
  _curtain = _root.querySelector('.ls-curtain');
  _indicator = _root.querySelector('.ls-indicator');
  _indText = _root.querySelector('.ls-text');
  _indSpinner = _root.querySelector('.ls-spinner');

  if (_indicator && !_readyBtn) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'ls-ready-btn';
    btn.textContent = 'Continuar';
    btn.addEventListener('pointerdown', e => {
      e.stopPropagation();
      e.preventDefault();
      tryFastEnter();
    });
    btn.addEventListener('click', e => {
      e.stopPropagation();
      e.preventDefault();
      tryFastEnter();
    });
    _indicator.appendChild(btn);
    _readyBtn = btn;
  }

  if (!_tipEl) {
    const tip = document.createElement('div');
    tip.className = 'ls-tip-wrap';
    _root.appendChild(tip);
    _tipEl = tip;
  }

  if (!_skipBound) {
    _skipBound = true;
    window.addEventListener('keydown', e => {
      if (!_active || !_readyToEnter || e.repeat) return;
      if (e.code === 'Space' || e.code === 'Enter') {
        e.preventDefault();
        tryFastEnter();
      }
    }, true);
  }
}

function setTipText(idx) {
  if (!_tipEl || !LOADING_TIPS.length) return;
  const text = LOADING_TIPS[((idx % LOADING_TIPS.length) + LOADING_TIPS.length) % LOADING_TIPS.length];
  _tipEl.textContent = text;
}

function syncLoadingIndicator(now) {
  const totalSec = (now - _loadStartMs) * 0.001;
  const readyNow = totalSec >= (LOADING_CONFIG.minReadyGraceSec || 1.8) && areWorldAssetsReady(Math.max(0, totalSec - 2));
  if (readyNow && !_readyToEnter) {
    _readyToEnter = true;
    if (_readyBtn) {
      _readyBtn.textContent = 'Continuar';
      _readyBtn.classList.add('on');
    }
    if (_indText) _indText.style.display = 'none';
    if (_indSpinner) _indSpinner.style.display = 'none';
  } else if (!_readyToEnter && _indText) {
    const tot = _assetState.total | 0;
    const ld = _assetState.loaded | 0;
    let label = 'Cargando';
    if (tot > 0 && ld < tot) {
      const pct = Math.min(99, Math.round((ld / tot) * 100));
      label = 'Cargando ' + pct + '%';
    }
    if (label !== _lastIndLabel) {
      _lastIndLabel = label;
      _indText.textContent = label;
    }
  }
}

function tryFastEnter() {
  if (!_active || !_readyToEnter) return;
  if (_state === 'finishing' || _state === 'revealing') return;
  beginFinishSequence(_runToken);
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

function formatLayerTransform(x, y, sc) {
  return `translate3d(${x.toFixed(4)}%, ${y.toFixed(4)}%, 0) scale(${sc.toFixed(5)})`;
}

function clearActiveLayerAnims() {
  for (let i = 0; i < _activeLayers.length; i++) {
    const anim = _activeLayers[i].anim;
    if (anim) {
      try { anim.cancel(); } catch (_) {}
    }
  }
}

function mountSlide(slide, durationMs) {
  if (!_layersHost || !slide) return;
  clearActiveLayerAnims();
  _layersHost.innerHTML = '';
  _activeLayers = [];

  const durMs = Math.max(1000, durationMs || ((slide.duration || LOADING_CONFIG.slideDuration || 7.2) * 1000));
  const extraMs = 4500;
  const totalMs = durMs + extraMs;
  const midOffset = durMs / totalMs;

  const layers = Array.isArray(slide.layers) ? slide.layers : [];
  let needsJsFallback = false;
  for (let i = 0; i < layers.length; i++) {
    const cfg = layers[i];
    const f = cfg.from || { x: 0, y: 0, scale: 1 };
    const to = cfg.to || f;
    const fx = f.x || 0;
    const fy = f.y || 0;
    const fsc = f.scale || 1;
    const tx = to.x || 0;
    const ty = to.y || 0;
    const tsc = to.scale || 1;
    const ex = tx + (tx - fx) * 0.22;
    const ey = ty + (ty - fy) * 0.22;
    const esc = tsc + (tsc - fsc) * 0.22;

    const img = document.createElement('img');
    img.className = 'ls-layer ls-layer-' + (cfg.role || 'mid');
    img.src = cfg.src;
    img.alt = '';
    img.draggable = false;
    img.style.zIndex = String(cfg.zIndex != null ? cfg.zIndex : i + 1);
    img.style.transformOrigin = cfg.origin || '50% 50%';
    img.style.transform = formatLayerTransform(fx, fy, fsc);
    _layersHost.appendChild(img);

    let anim = null;
    if (typeof img.animate === 'function') {
      try {
        anim = img.animate([
          { transform: formatLayerTransform(fx, fy, fsc), offset: 0, easing: 'linear' },
          { transform: formatLayerTransform(tx, ty, tsc), offset: midOffset, easing: 'ease-out' },
          { transform: formatLayerTransform(ex, ey, esc), offset: 1 }
        ], { duration: totalMs, fill: 'both' });
      } catch (_) {
        anim = null;
      }
    }
    if (!anim) needsJsFallback = true;
    _activeLayers.push({ el: img, cfg, anim });
  }

  if (needsJsFallback) applySlideProgress(0);
}

function applySlideProgress(p) {
  /* Si se pasa de 1.0 mientras espera carga 3D, sigue derivando con suavidad amortiguada sin congelarse */
  const t = p <= 1 ? p : 1 + Math.atan((p - 1) * 1.4) * 0.35;
  for (let i = 0; i < _activeLayers.length; i++) {
    const { el, cfg, anim } = _activeLayers[i];
    if (anim) continue;
    const f = cfg.from || { x: 0, y: 0, scale: 1 };
    const to = cfg.to || f;
    const x = f.x + (to.x - f.x) * t;
    const y = (f.y || 0) + ((to.y || 0) - (f.y || 0)) * t;
    const sc = (f.scale || 1) + ((to.scale || 1) - (f.scale || 1)) * t;
    el.style.transform = formatLayerTransform(x, y, sc);
  }
}

function setCurtain(opacity, durationMs) {
  if (!_curtain) return;
  _curtain.style.transition = `opacity ${durationMs}ms ease`;
  _curtain.style.opacity = String(opacity);
}

function transitionToNextSlide(token) {
  if (!_active || token !== _runToken || !_slideQueue.length) return;
  _state = 'crossfade';
  const halfFade = Math.round((LOADING_CONFIG.crossfadeMs || 600) * 0.55);
  setCurtain(1, halfFade);

  const nextIdx = (_slideIdx + 1) % _slideQueue.length;
  const nextSlide = _slideQueue[nextIdx];
  const preloadPromise = preloadSlide(nextSlide);

  setTimeout(() => {
    preloadPromise.then(() => {
      if (!_active || token !== _runToken || _state !== 'crossfade') return;
      _slideIdx = nextIdx;
      _tipStep++;
      _slideDurMs = ((nextSlide.duration || LOADING_CONFIG.slideDuration || 7.2) * 1000);
      mountSlide(nextSlide, _slideDurMs);
      setTipText(_tipIdx + _tipStep);
      _slideStartMs = performance.now();
      _state = 'playing';
      /* Precargar la escena siguiente en el bucle si existe */
      if (_slideQueue.length > 1) preloadSlide(_slideQueue[(nextIdx + 1) % _slideQueue.length]);
      requestAnimationFrame(() => {
        if (!_active || token !== _runToken || _state !== 'playing') return;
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
  if (_tipEl) {
    _tipEl.style.transition = `opacity ${Math.round(fadeOutMs * 0.7)}ms ease`;
    _tipEl.style.opacity = '0';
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
  _readyToEnter = false;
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
  clearActiveLayerAnims();
  if (_layersHost) _layersHost.innerHTML = '';
  _activeLayers = [];
  _lastIndLabel = '';
  stopLoadingMusicImmediate();
}

function tickLoading(now) {
  if (!_active) return;
  _rafId = requestAnimationFrame(tickLoading);

  const elapsedMs = Math.max(0, now - _slideStartMs);
  const p = _slideDurMs > 0 ? elapsedMs / _slideDurMs : 1;
  applySlideProgress(p);
  syncLoadingIndicator(now);

  if (_state === 'playing' && elapsedMs >= _slideDurMs) {
    if (_slideQueue.length > 1) {
      transitionToNextSlide(_runToken);
    } else if (_slideQueue.length === 1) {
      _slideStartMs = now;
      mountSlide(_slideQueue[0], _slideDurMs);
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
  _readyToEnter = false;
  _loadStartMs = performance.now();
  _tipIdx = (Math.random() * LOADING_TIPS.length) | 0;
  _tipStep = 0;
  _lastIndLabel = 'Cargando';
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
  if (_indText) { _indText.style.display = ''; _indText.textContent = 'Cargando'; }
  if (_indSpinner) _indSpinner.style.display = '';
  if (_readyBtn) _readyBtn.classList.remove('on');
  if (_tipEl) {
    setTipText(_tipIdx);
    _tipEl.style.transition = 'none';
    _tipEl.style.opacity = '0';
  }

  startLoadingMusic();

  const firstSlide = _slideQueue[0];
  _slideDurMs = (firstSlide.duration || LOADING_CONFIG.slideDuration || 7.2) * 1000;

  preloadSlide(firstSlide).then(() => {
    if (!_active || token !== _runToken) return;
    mountSlide(firstSlide, _slideDurMs);
    layoutStage();
    _slideStartMs = performance.now();
    _loadStartMs = _slideStartMs;

    /* Precargar la foto 2 si ya existe */
    if (_slideQueue[1]) preloadSlide(_slideQueue[1]);

    _rafId = requestAnimationFrame(tickLoading);

    /* Fundido cinematográfico desde negro hacia la escena + aparición de "Cargando" */
    requestAnimationFrame(() => {
      if (!_active || token !== _runToken) return;
      const fadeInMs = LOADING_CONFIG.fadeInMs || 550;
      setCurtain(0, fadeInMs);
      if (_indicator) {
        _indicator.style.transition = `opacity ${fadeInMs}ms ease`;
        _indicator.style.opacity = '1';
      }
      if (_tipEl) {
        _tipEl.style.transition = `opacity ${fadeInMs}ms ease`;
        _tipEl.style.opacity = '1';
      }
    });
  });
}
