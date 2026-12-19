/* ===== src/menuMusic.js — Tema procedural cinematográfico del menú principal ("Cerro Night Drive") =====
 * Composición original de 36 compases (Intro de 4 compases + loop evolutivo de 32 compases) a 92 BPM en Cm.
 * Estilo: noir urbano / rambla nocturna / GTA IV-V con swing sutil, reverb estéreo por convolución,
 * delay ping-pong sincronizado, sidechain ducking, pads analógicos, Rhodes FM, brass stabs, bajo 808 con glide
 * y lead portamento. Se adapta suavemente en el menú de pausa (filtro pasa-bajos cálido).
 */

export const MENU_MUSIC_META = {
  id: 'cerro_night_drive',
  title: 'Cerro Night Drive',
  bpm: 92,
  key: 'Cm',
  totalBars: 36,
  loopStartBar: 4,
  loopEndBar: 36
};

const BPM = MENU_MUSIC_META.bpm;
const BEAT_DUR = 60 / BPM;          // ~0.65217 s
const STEP_DUR = BEAT_DUR / 4;      // ~0.16304 s (semicorchea)
const SWING_OFFSET = STEP_DUR * 0.11; // ~17.9 ms de swing sutil en semicorcheas impares

function midiToFreq(m) {
  return 440 * Math.pow(2, (m - 69) / 12);
}

/* ---------- Paleta armónica (MIDI exacto, sin choques entre cuerdas) ---------- */
const CHORDS = {
  Cm9:    { root: 36, bass2: 43, pad: [48, 55, 58, 62, 63], stab: [48, 55, 58, 63], arp: [60, 63, 67, 70, 74, 70, 67, 63] },
  Abmaj7: { root: 32, bass2: 44, pad: [51, 55, 56, 60, 63], stab: [51, 56, 60, 67], arp: [56, 60, 63, 67, 72, 67, 63, 60] },
  Fm9:    { root: 41, bass2: 29, pad: [53, 56, 60, 63, 67], stab: [53, 56, 60, 63], arp: [53, 60, 63, 67, 72, 67, 63, 60] },
  G7alt:  { root: 43, bass2: 31, pad: [53, 55, 59, 63],     stab: [53, 59, 63, 67], arp: [55, 59, 62, 65, 67, 65, 62, 59] },
  G7sus4: { root: 43, bass2: 31, pad: [53, 55, 60, 62],     stab: [55, 60, 62, 67], arp: [55, 60, 62, 65, 67, 65, 62, 60] },
  G7:     { root: 43, bass2: 31, pad: [53, 55, 59, 62],     stab: [55, 59, 62, 65], arp: [55, 59, 62, 67, 71, 67, 62, 59] },
  EbMaj7: { root: 39, bass2: 46, pad: [51, 55, 58, 62, 67], stab: [51, 55, 58, 62], arp: [58, 62, 63, 67, 70, 67, 63, 62] },
  BbD:    { root: 38, bass2: 46, pad: [50, 53, 58, 62, 65], stab: [50, 53, 58, 65], arp: [58, 62, 65, 67, 70, 67, 65, 62] },
  Dbmaj7: { root: 37, bass2: 44, pad: [49, 53, 56, 60, 65], stab: [49, 53, 56, 60], arp: [56, 60, 61, 65, 68, 65, 61, 60] }
};

/* ---------- Estructura de 36 compases ----------
 *  0–3  : Intro atmosférica (una sola vez al abrir menú principal)
 *  4–11 : Sección A — Tema Principal (groove urbano, Rhodes + Lead + Brass)
 * 12–19 : Sección B — Estribillo / Vista Nocturna (abre hacia EbMaj7 -> Bb/D)
 * 20–27 : Sección C — Breakdown Rambla (halftime íntimo + filtro que sube en compás 26–27)
 * 28–35 : Sección D — Final / Reprise completo (doble octava + 808 glides + fill -> vuelve al compás 4)
 */
const BAR_PLAN = [
  // Intro (0..3)
  { sec: 'intro', chord: 'Cm9',    halfChord: null,  kickVar: -1, fill: false, riser: false },
  { sec: 'intro', chord: 'Abmaj7', halfChord: null,  kickVar: -1, fill: false, riser: false },
  { sec: 'intro', chord: 'Fm9',    halfChord: null,  kickVar: 4,  fill: false, riser: false },
  { sec: 'intro', chord: 'G7sus4', halfChord: 'G7alt', kickVar: -1, fill: 'intro', riser: true },

  // Sección A — Tema principal (4..11)
  { sec: 'A', chord: 'Cm9',    halfChord: null, kickVar: 0, fill: false,  riser: false, stab: [0] },
  { sec: 'A', chord: 'Abmaj7', halfChord: null, kickVar: 1, fill: false,  riser: false, stab: [0, 10] },
  { sec: 'A', chord: 'Fm9',    halfChord: null, kickVar: 2, fill: false,  riser: false, stab: [0] },
  { sec: 'A', chord: 'G7alt',  halfChord: null, kickVar: 3, fill: 'turn', riser: false, stab: [0, 6] },
  { sec: 'A', chord: 'Cm9',    halfChord: null, kickVar: 0, fill: false,  riser: false, stab: [0] },
  { sec: 'A', chord: 'Abmaj7', halfChord: null, kickVar: 1, fill: false,  riser: false, stab: [0, 10] },
  { sec: 'A', chord: 'Dbmaj7', halfChord: null, kickVar: 2, fill: false,  riser: false, stab: [0, 14] },
  { sec: 'A', chord: 'G7sus4', halfChord: 'G7', kickVar: 3, fill: 'big',  riser: false, stab: [0, 8] },

  // Sección B — Estribillo / Vista Nocturna (12..19)
  { sec: 'B', chord: 'Cm9',    halfChord: null, kickVar: 0, fill: false,  riser: false, stab: [0, 10] },
  { sec: 'B', chord: 'Abmaj7', halfChord: null, kickVar: 1, fill: false,  riser: false, stab: [0, 14] },
  { sec: 'B', chord: 'EbMaj7', halfChord: null, kickVar: 2, fill: false,  riser: false, stab: [0, 10] },
  { sec: 'B', chord: 'BbD',    halfChord: null, kickVar: 3, fill: 'turn', riser: false, stab: [0, 6] },
  { sec: 'B', chord: 'Cm9',    halfChord: null, kickVar: 0, fill: false,  riser: false, stab: [0, 10] },
  { sec: 'B', chord: 'Abmaj7', halfChord: null, kickVar: 1, fill: false,  riser: false, stab: [0, 14] },
  { sec: 'B', chord: 'Fm9',    halfChord: null, kickVar: 2, fill: false,  riser: false, stab: [0, 6] },
  { sec: 'B', chord: 'G7alt',  halfChord: null, kickVar: 3, fill: 'drop', riser: false, stab: [0, 8] },

  // Sección C — Breakdown Rambla (20..27)
  { sec: 'C', chord: 'Fm9',    halfChord: null, kickVar: 4, fill: false,   riser: false },
  { sec: 'C', chord: 'Cm9',    halfChord: null, kickVar: 4, fill: false,   riser: false },
  { sec: 'C', chord: 'Abmaj7', halfChord: null, kickVar: 4, fill: false,   riser: false },
  { sec: 'C', chord: 'G7sus4', halfChord: null, kickVar: 4, fill: false,   riser: false },
  { sec: 'C', chord: 'Fm9',    halfChord: null, kickVar: 4, fill: false,   riser: false },
  { sec: 'C', chord: 'Dbmaj7', halfChord: null, kickVar: 4, fill: false,   riser: false },
  { sec: 'C', chord: 'G7sus4', halfChord: null, kickVar: 4, fill: false,   riser: false },
  { sec: 'C', chord: 'G7',     halfChord: null, kickVar: 5, fill: 'build', riser: true },

  // Sección D — Final / Reprise Completo (28..35)
  { sec: 'D', chord: 'Cm9',    halfChord: null, kickVar: 0, fill: false,  riser: false, stab: [0, 6, 10] },
  { sec: 'D', chord: 'Abmaj7', halfChord: null, kickVar: 1, fill: false,  riser: false, stab: [0, 10, 14] },
  { sec: 'D', chord: 'EbMaj7', halfChord: null, kickVar: 2, fill: false,  riser: false, stab: [0, 6, 10] },
  { sec: 'D', chord: 'BbD',    halfChord: null, kickVar: 3, fill: 'turn', riser: false, stab: [0, 6, 12] },
  { sec: 'D', chord: 'Cm9',    halfChord: null, kickVar: 0, fill: false,  riser: false, stab: [0, 10] },
  { sec: 'D', chord: 'Abmaj7', halfChord: null, kickVar: 1, fill: false,  riser: false, stab: [0, 10, 14] },
  { sec: 'D', chord: 'Dbmaj7', halfChord: null, kickVar: 2, fill: false,  riser: false, stab: [0, 6, 14] },
  { sec: 'D', chord: 'G7alt',  halfChord: null, kickVar: 3, fill: 'loop', riser: true,  stab: [0, 8] }
];

/* Patrones de bombo por variación (pasos 0..15) */
const KICK_PATTERNS = {
  0: [0, 10],
  1: [0, 3, 10],
  2: [0, 6, 10],
  3: [0, 10, 14],
  4: [0],           // pulso íntimo (intro / breakdown)
  5: [0, 4, 8]      // build-up antes del drop final
};

/* ---------- Melodía Principal: [step, midi, durSteps, vel, glideFromMidi?] ---------- */
const LEAD_PATTERNS = {
  // Tease ambiental en compás 2 de intro
  2:  [[4, 72, 6, 0.52], [10, 70, 5, 0.45, 72]],

  // Sección A — Hook icónico noir urbano
  4:  [[0, 79, 5, 0.92, 77], [6, 75, 2, 0.78], [8, 74, 3, 0.82], [12, 72, 2, 0.74], [14, 70, 2, 0.72]],
  5:  [[0, 72, 4, 0.84, 70], [4, 75, 2, 0.78], [6, 79, 6, 0.95], [12, 77, 2, 0.80], [14, 75, 2, 0.76]],
  6:  [[0, 80, 4, 0.96, 79], [4, 79, 2, 0.80], [6, 77, 4, 0.86], [10, 75, 2, 0.78], [12, 72, 4, 0.82]],
  7:  [[0, 74, 4, 0.88],     [4, 75, 2, 0.76], [6, 74, 2, 0.78], [8, 71, 6, 0.94, 74], [14, 67, 2, 0.70]],

  8:  [[0, 72, 2, 0.82],     [2, 75, 2, 0.82], [4, 79, 4, 0.92], [8, 77, 2, 0.78], [10, 75, 2, 0.78], [12, 74, 4, 0.85]],
  9:  [[0, 72, 4, 0.86],     [4, 67, 2, 0.74], [6, 75, 6, 0.92, 72], [12, 72, 4, 0.78]],
  10: [[0, 77, 4, 0.90, 75], [4, 80, 2, 0.88], [6, 79, 2, 0.84], [8, 77, 4, 0.84], [12, 73, 4, 0.88]], // Db5 exótico!
  11: [[0, 72, 4, 0.84],     [4, 74, 4, 0.86], [8, 71, 5, 0.94, 72], [14, 67, 2, 0.72]],

  // Sección B — Estribillo / Vista Nocturna (más alto y expansivo)
  12: [[0, 84, 2, 0.96, 79], [2, 82, 2, 0.86], [4, 79, 4, 0.92], [8, 75, 2, 0.78], [10, 79, 3, 0.88], [14, 82, 2, 0.84]],
  13: [[0, 84, 4, 0.96],     [4, 79, 2, 0.82], [6, 75, 5, 0.88], [12, 77, 2, 0.80], [14, 79, 2, 0.84]],
  14: [[0, 82, 8, 0.98, 79], [8, 79, 2, 0.82], [10, 77, 2, 0.80], [12, 75, 4, 0.88]],
  15: [[0, 77, 4, 0.88],     [4, 79, 2, 0.82], [6, 77, 2, 0.80], [8, 74, 4, 0.86], [12, 77, 4, 0.82]],

  16: [[0, 79, 4, 0.92, 77], [4, 82, 2, 0.86], [6, 84, 4, 0.98], [10, 82, 2, 0.84], [12, 79, 4, 0.86]],
  17: [[0, 80, 4, 0.94],     [4, 79, 2, 0.82], [6, 75, 6, 0.90], [12, 79, 4, 0.84]],
  18: [[0, 84, 3, 0.98, 82], [3, 82, 2, 0.86], [6, 80, 3, 0.92], [9, 79, 2, 0.82], [11, 77, 3, 0.84], [14, 75, 2, 0.78]],
  19: [[0, 74, 5, 0.90],     [6, 71, 6, 0.94, 74], [12, 67, 3, 0.72]],

  // Sección C — Breakdown (notas largas, melancólicas y espaciadas en reverb)
  22: [[0, 72, 10, 0.58],    [12, 70, 4, 0.52]],
  23: [[0, 68, 8, 0.56],     [8, 67, 8, 0.54]],
  24: [[0, 77, 7, 0.62, 75], [8, 75, 7, 0.58]],
  25: [[0, 73, 8, 0.64, 72], [8, 72, 7, 0.58]],
  26: [[0, 72, 8, 0.66],     [8, 74, 6, 0.70]],
  27: [[0, 71, 8, 0.74, 74]],

  // Sección D — Final / Reprise completo (doblado en octava grave + shimmer agudo!)
  28: [[0, 84, 2, 1.00, 79], [2, 82, 2, 0.88], [4, 79, 4, 0.94], [8, 75, 2, 0.80], [10, 79, 3, 0.90], [14, 82, 2, 0.88]],
  29: [[0, 84, 4, 1.00],     [4, 79, 2, 0.84], [6, 75, 5, 0.92], [12, 77, 2, 0.84], [14, 79, 2, 0.88]],
  30: [[0, 82, 8, 1.00, 79], [8, 79, 2, 0.84], [10, 77, 2, 0.82], [12, 75, 4, 0.90]],
  31: [[0, 77, 4, 0.90],     [4, 79, 2, 0.84], [6, 77, 2, 0.82], [8, 74, 4, 0.88], [12, 77, 4, 0.86]],

  32: [[0, 79, 4, 0.96, 77], [4, 82, 2, 0.88], [6, 84, 4, 1.00], [10, 82, 2, 0.86], [12, 79, 4, 0.88]],
  33: [[0, 80, 4, 0.96],     [4, 79, 2, 0.84], [6, 75, 6, 0.92], [12, 72, 4, 0.84]],
  34: [[0, 77, 4, 0.94, 75], [4, 80, 2, 0.90], [6, 79, 2, 0.86], [8, 77, 4, 0.88], [12, 73, 4, 0.92]],
  35: [[0, 74, 4, 0.92],     [4, 75, 2, 0.84], [6, 74, 2, 0.84], [8, 71, 5, 0.96, 74], [14, 67, 2, 0.72]]
};

/* ---------- Caché de buffers por AudioContext (IR de reverb estéreo, ruido y curva de saturación) ---------- */
const _ctxAssets = new WeakMap();

const SOFT_SAT_CURVE = (() => {
  const n = 512;
  const c = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    c[i] = Math.tanh(x * 2.15) / Math.tanh(2.15);
  }
  return c;
})();

function makeSeededRand(seed) {
  let s = seed | 0;
  return () => {
    s = (s * 1664525 + 1013904223) | 0;
    return ((s >>> 0) / 4294967296);
  };
}

function getContextAssets(ctx) {
  let a = _ctxAssets.get(ctx);
  if (a && a.sr === ctx.sampleRate) return a;

  const sr = ctx.sampleRate;
  const rng = makeSeededRand(20261219);

  /* Buffer de ruido blanco de 2 segundos */
  const nLen = Math.floor(sr * 2.0);
  const noiseBuf = ctx.createBuffer(1, nLen, sr);
  const nd = noiseBuf.getChannelData(0);
  for (let i = 0; i < nLen; i++) nd[i] = rng() * 2 - 1;

  /* Buffer estéreo de respuesta al impulso (plate/hall oscuro aterciopelado, ~1.65s, pre-delay 20ms) */
  const irDur = 1.65;
  const irLen = Math.floor(sr * irDur);
  const preDelay = Math.floor(sr * 0.02);
  const irBuf = ctx.createBuffer(2, irLen, sr);
  for (let ch = 0; ch < 2; ch++) {
    const d = irBuf.getChannelData(ch);
    let lp = 0;
    let lp2 = 0;
    for (let i = preDelay; i < irLen; i++) {
      const p = (i - preDelay) / (irLen - preDelay);
      // Envolvente exponencial suave con ataque progresivo
      const env = Math.min(1, (i - preDelay) / (sr * 0.024)) * Math.pow(1 - p, 2.8);
      // Amortiguación progresiva de agudos (suena como sala cálida real, nunca metálica)
      const coef = 0.16 + 0.56 * p;
      const white = rng() * 2 - 1;
      lp = lp + (1 - coef) * (white - lp);
      lp2 = lp2 + (1 - coef * 0.85) * (lp - lp2);
      // Reflexiones tempranas discretas
      let early = 0;
      if (i - preDelay < sr * 0.08) {
        const dt = i - preDelay;
        if (dt === Math.floor(sr * (ch === 0 ? 0.017 : 0.023)) ||
            dt === Math.floor(sr * (ch === 0 ? 0.041 : 0.049)) ||
            dt === Math.floor(sr * (ch === 0 ? 0.064 : 0.071))) {
          early = (ch === 0 ? 0.34 : -0.34);
        }
      }
      d[i] = (lp2 * 0.92 + early) * env;
    }
  }

  a = { sr, noiseBuf, irBuf };
  _ctxAssets.set(ctx, a);
  return a;
}

/* ---------- Helper de paneo seguro ---------- */
function connectPanned(ctx, node, pan, dest) {
  if (ctx.createStereoPanner && Math.abs(pan) > 0.005) {
    const p = ctx.createStereoPanner();
    p.pan.value = Math.max(-1, Math.min(1, pan));
    node.connect(p);
    p.connect(dest);
  } else {
    node.connect(dest);
  }
}

/* ---------- Grafo DSP maestro de música de menú ---------- */
function buildMenuGraph(ctx, destBus, initialPaused) {
  const assets = getContextAssets(ctx);
  const now = ctx.currentTime;

  const master = ctx.createGain();
  master.gain.setValueAtTime(0.0001, now);
  master.gain.linearRampToValueAtTime(initialPaused ? 0.56 : 0.88, now + 0.55);

  const pauseLPF = ctx.createBiquadFilter();
  pauseLPF.type = 'lowpass';
  pauseLPF.frequency.setValueAtTime(initialPaused ? 680 : 20000, now);
  pauseLPF.Q.value = 0.72;

  const lowShelf = ctx.createBiquadFilter();
  lowShelf.type = 'lowshelf';
  lowShelf.frequency.value = 105;
  lowShelf.gain.value = 2.0;

  const airShelf = ctx.createBiquadFilter();
  airShelf.type = 'highshelf';
  airShelf.frequency.value = 8800;
  airShelf.gain.value = 1.6;

  // Cadena de salida final -> BUS_MUS
  lowShelf.connect(airShelf);
  airShelf.connect(pauseLPF);
  pauseLPF.connect(master);
  master.connect(destBus);

  // Bus seco principal (batería, lead, keys directas)
  const dryBus = ctx.createGain();
  dryBus.gain.value = 1.0;
  dryBus.connect(lowShelf);

  // Bus con sidechain ducking suave (pads, bajo cola, swell de reverb)
  const duckBus = ctx.createGain();
  duckBus.gain.value = 1.0;
  duckBus.connect(lowShelf);

  // Envío a reverb estéreo por convolución (highpass en 250 Hz para no embarrar graves)
  const revSend = ctx.createGain();
  revSend.gain.value = 1.0;
  const revHP = ctx.createBiquadFilter();
  revHP.type = 'highpass';
  revHP.frequency.value = 250;
  const convolver = ctx.createConvolver();
  convolver.buffer = assets.irBuf;
  const revWet = ctx.createGain();
  revWet.gain.value = 0.34;
  revSend.connect(revHP);
  revHP.connect(convolver);
  convolver.connect(revWet);
  revWet.connect(duckBus);

  // Delay ping-pong estéreo sincronizado (L = corchea con puntillo, R = negra/tresillo cálido)
  const dlySend = ctx.createGain();
  dlySend.gain.value = 1.0;
  const dlyHP = ctx.createBiquadFilter();
  dlyHP.type = 'highpass';
  dlyHP.frequency.value = 320;
  const dlyL = ctx.createDelay(1.2);
  const dlyR = ctx.createDelay(1.2);
  dlyL.delayTime.value = BEAT_DUR * 0.75; // ~0.489s
  dlyR.delayTime.value = BEAT_DUR * 0.50; // ~0.326s
  const dlyFltL = ctx.createBiquadFilter();
  const dlyFltR = ctx.createBiquadFilter();
  dlyFltL.type = 'lowpass'; dlyFltL.frequency.value = 2100;
  dlyFltR.type = 'lowpass'; dlyFltR.frequency.value = 1850;
  const fbLR = ctx.createGain(); fbLR.gain.value = 0.30;
  const fbRL = ctx.createGain(); fbRL.gain.value = 0.28;
  const dlyWetL = ctx.createGain(); dlyWetL.gain.value = 0.28;
  const dlyWetR = ctx.createGain(); dlyWetR.gain.value = 0.24;

  dlySend.connect(dlyHP);
  dlyHP.connect(dlyL);
  dlyL.connect(dlyFltL);
  dlyFltL.connect(fbLR);
  fbLR.connect(dlyR);
  dlyR.connect(dlyFltR);
  dlyFltR.connect(fbRL);
  fbRL.connect(dlyL);

  const extraNodes = [];
  if (ctx.createStereoPanner) {
    const pL = ctx.createStereoPanner(); pL.pan.value = -0.62;
    const pR = ctx.createStereoPanner(); pR.pan.value = 0.62;
    dlyFltL.connect(dlyWetL); dlyWetL.connect(pL); pL.connect(duckBus);
    dlyFltR.connect(dlyWetR); dlyWetR.connect(pR); pR.connect(duckBus);
    pL.connect(revSend);
    pR.connect(revSend);
    extraNodes.push(pL, pR);
  } else {
    dlyFltL.connect(dlyWetL); dlyWetL.connect(duckBus);
    dlyFltR.connect(dlyWetR); dlyWetR.connect(duckBus);
  }

  // Cama de atmósfera urbana nocturna muy sutil (silencio vivo, nunca ruido molesto)
  const airSrc = ctx.createBufferSource();
  airSrc.buffer = assets.noiseBuf;
  airSrc.loop = true;
  const airBP = ctx.createBiquadFilter();
  airBP.type = 'bandpass';
  airBP.frequency.value = 340;
  airBP.Q.value = 0.7;
  const airGain = ctx.createGain();
  airGain.gain.setValueAtTime(0.011, now);
  airSrc.connect(airBP);
  airBP.connect(airGain);
  airGain.connect(duckBus);
  airSrc.start(now);

  return {
    assets, master, pauseLPF, lowShelf, airShelf,
    dryBus, duckBus, revSend, dlySend, airGain, airSrc,
    nodesToDisconnect: [
      master, pauseLPF, lowShelf, airShelf, dryBus, duckBus,
      revSend, revHP, convolver, revWet,
      dlySend, dlyHP, dlyL, dlyR, dlyFltL, dlyFltR, fbLR, fbRL, dlyWetL, dlyWetR,
      airBP, airGain, ...extraNodes
    ]
  };
}

/* ---------- Voces de síntesis ---------- */
function triggerDuck(graph, t, amount = 0.58, recSec = 0.24) {
  const g = graph.duckBus.gain;
  g.cancelScheduledValues(t);
  g.setValueAtTime(1.0, t);
  g.linearRampToValueAtTime(amount, t + 0.012);
  g.exponentialRampToValueAtTime(1.0, t + recSec);
}

function playKick(ctx, g, t, vel = 1.0, doDuck = true) {
  if (doDuck) triggerDuck(g, t, 0.58 - 0.10 * Math.max(0, Math.min(1, vel - 0.8)), 0.23);

  // Cuerpo sub-analógico con barrido rápido
  const body = ctx.createOscillator();
  const bg = ctx.createGain();
  body.type = 'sine';
  body.frequency.setValueAtTime(148, t);
  body.frequency.exponentialRampToValueAtTime(52, t + 0.068);
  body.frequency.exponentialRampToValueAtTime(42, t + 0.28);

  bg.gain.setValueAtTime(0.0001, t);
  bg.gain.linearRampToValueAtTime(0.46 * vel, t + 0.004);
  bg.gain.exponentialRampToValueAtTime(0.18 * vel, t + 0.09);
  bg.gain.exponentialRampToValueAtTime(0.0001, t + 0.34);

  // Saturación suave para armónico cálido en parlantes chicos
  const ws = ctx.createWaveShaper();
  ws.curve = SOFT_SAT_CURVE;
  body.connect(bg);
  bg.connect(ws);
  ws.connect(g.dryBus);

  // Golpe de parche / transiente de baqueta
  const click = ctx.createBufferSource();
  click.buffer = g.assets.noiseBuf;
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.setValueAtTime(2100, t);
  bp.Q.value = 1.3;
  const cg = ctx.createGain();
  cg.gain.setValueAtTime(0.0001, t);
  cg.gain.linearRampToValueAtTime(0.14 * vel, t + 0.002);
  cg.gain.exponentialRampToValueAtTime(0.0001, t + 0.014);
  click.connect(bp);
  bp.connect(cg);
  cg.connect(g.dryBus);

  body.start(t);
  body.stop(t + 0.38);
  click.start(t, Math.random() * 1.4, 0.03);
}

function playSnareClap(ctx, g, t, vel = 1.0, heavyClap = false) {
  // Cuerpo tonal
  const osc = ctx.createOscillator();
  const og = ctx.createGain();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(202, t);
  osc.frequency.exponentialRampToValueAtTime(126, t + 0.075);
  og.gain.setValueAtTime(0.0001, t);
  og.gain.linearRampToValueAtTime(0.15 * vel, t + 0.003);
  og.gain.exponentialRampToValueAtTime(0.0001, t + 0.13);
  osc.connect(og);
  og.connect(g.dryBus);
  osc.start(t);
  osc.stop(t + 0.16);

  // Ruido de bordona + cuerpo medio
  const s = ctx.createBufferSource();
  s.buffer = g.assets.noiseBuf;
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = 1850;
  bp.Q.value = 0.78;
  const ng = ctx.createGain();
  ng.gain.setValueAtTime(0.0001, t);
  ng.gain.linearRampToValueAtTime(0.19 * vel, t + 0.004);
  ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.17);
  s.connect(bp);
  bp.connect(ng);
  ng.connect(g.dryBus);

  const rs = ctx.createGain();
  rs.gain.value = 0.36;
  ng.connect(rs);
  rs.connect(g.revSend);
  s.start(t, Math.random() * 1.3, 0.21);

  // Micro-flam de palmas estéreo en compases principales
  if (heavyClap) {
    const offsets = [0, 0.009, 0.019];
    const pans = [-0.36, 0.02, 0.36];
    for (let i = 0; i < offsets.length; i++) {
      const ot = t + offsets[i];
      const cs = ctx.createBufferSource();
      cs.buffer = g.assets.noiseBuf;
      const cbp = ctx.createBiquadFilter();
      cbp.type = 'bandpass';
      cbp.frequency.value = 1320 + i * 240;
      cbp.Q.value = 1.65;
      const cg = ctx.createGain();
      cg.gain.setValueAtTime(0.0001, ot);
      cg.gain.linearRampToValueAtTime(0.085 * vel, ot + 0.002);
      cg.gain.exponentialRampToValueAtTime(0.0001, ot + (i === 2 ? 0.14 : 0.032));
      cs.connect(cbp);
      cbp.connect(cg);
      connectPanned(ctx, cg, pans[i], g.dryBus);
      const crs = ctx.createGain();
      crs.gain.value = 0.28;
      cg.connect(crs);
      crs.connect(g.revSend);
      cs.start(ot, Math.random() * 1.2, 0.18);
    }
  }
}

function playRimshot(ctx, g, t, vel = 0.75) {
  const s = ctx.createBufferSource();
  s.buffer = g.assets.noiseBuf;
  const bp1 = ctx.createBiquadFilter();
  bp1.type = 'bandpass'; bp1.frequency.value = 880; bp1.Q.value = 3.6;
  const bp2 = ctx.createBiquadFilter();
  bp2.type = 'bandpass'; bp2.frequency.value = 2350; bp2.Q.value = 2.8;
  const og = ctx.createGain();
  og.gain.setValueAtTime(0.0001, t);
  og.gain.linearRampToValueAtTime(0.22 * vel, t + 0.002);
  og.gain.exponentialRampToValueAtTime(0.0001, t + 0.048);

  s.connect(bp1); s.connect(bp2);
  bp1.connect(og); bp2.connect(og);
  connectPanned(ctx, og, 0.12, g.dryBus);

  const rs = ctx.createGain();
  rs.gain.value = 0.42;
  og.connect(rs);
  rs.connect(g.revSend);
  s.start(t, Math.random() * 1.4, 0.07);
}

function playHat(ctx, g, t, open = false, vel = 0.5, pan = -0.2) {
  const s = ctx.createBufferSource();
  s.buffer = g.assets.noiseBuf;
  const hp = ctx.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.value = open ? 6800 : 8200;
  const bp = ctx.createBiquadFilter();
  bp.type = 'peaking';
  bp.frequency.value = 10400;
  bp.gain.value = 3.5;

  const hg = ctx.createGain();
  const dur = open ? 0.28 : 0.048;
  hg.gain.setValueAtTime(0.0001, t);
  hg.gain.linearRampToValueAtTime((open ? 0.068 : 0.056) * vel, t + 0.0025);
  hg.gain.exponentialRampToValueAtTime(0.0001, t + dur);

  s.connect(hp);
  hp.connect(bp);
  bp.connect(hg);
  connectPanned(ctx, hg, pan, g.dryBus);

  if (open) {
    const rs = ctx.createGain();
    rs.gain.value = 0.22;
    hg.connect(rs);
    rs.connect(g.revSend);
  }
  s.start(t, Math.random() * 1.4, dur + 0.03);
}

function playShaker(ctx, g, t, vel = 0.4) {
  const s = ctx.createBufferSource();
  s.buffer = g.assets.noiseBuf;
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = 5400;
  bp.Q.value = 1.8;
  const sg = ctx.createGain();
  sg.gain.setValueAtTime(0.0001, t);
  sg.gain.linearRampToValueAtTime(0.036 * vel, t + 0.011);
  sg.gain.exponentialRampToValueAtTime(0.0001, t + 0.062);
  s.connect(bp);
  bp.connect(sg);
  connectPanned(ctx, sg, 0.34, g.dryBus);
  s.start(t, Math.random() * 1.4, 0.08);
}

function playBass(ctx, g, midi, t, dur, vel = 0.9, slideFromMidi = null) {
  const f = midiToFreq(midi);
  const fStart = slideFromMidi != null ? midiToFreq(slideFromMidi) : f;

  const sub = ctx.createOscillator();
  const grit = ctx.createOscillator();
  sub.type = 'sine';
  grit.type = 'sawtooth';
  sub.frequency.setValueAtTime(fStart, t);
  grit.frequency.setValueAtTime(fStart * 2, t);
  if (slideFromMidi != null) {
    sub.frequency.exponentialRampToValueAtTime(f, t + Math.min(0.095, dur * 0.45));
    grit.frequency.exponentialRampToValueAtTime(f * 2, t + Math.min(0.095, dur * 0.45));
  }

  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.Q.value = 1.4;
  lp.frequency.setValueAtTime(580, t);
  lp.frequency.exponentialRampToValueAtTime(190, t + Math.min(dur * 0.75, 0.45));

  const subG = ctx.createGain();
  const gritG = ctx.createGain();
  subG.gain.value = 0.25 * vel;
  gritG.gain.value = 0.09 * vel;

  const ws = ctx.createWaveShaper();
  ws.curve = SOFT_SAT_CURVE;

  const env = ctx.createGain();
  env.gain.setValueAtTime(0.0001, t);
  env.gain.linearRampToValueAtTime(1.0, t + 0.012);
  env.gain.setValueAtTime(0.84, t + Math.min(0.08, dur * 0.35));
  env.gain.exponentialRampToValueAtTime(0.0001, t + dur);

  sub.connect(subG);
  grit.connect(lp);
  lp.connect(gritG);
  subG.connect(ws);
  gritG.connect(ws);
  ws.connect(env);
  env.connect(g.duckBus);

  sub.start(t);
  grit.start(t);
  sub.stop(t + dur + 0.04);
  grit.stop(t + dur + 0.04);
}

function playPadChord(ctx, g, notes, t, dur, cutStart, cutPeak, vel = 1.0) {
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.Q.value = 1.05;
  lp.frequency.setValueAtTime(cutStart, t);
  lp.frequency.linearRampToValueAtTime(cutPeak, t + dur * 0.55);
  lp.frequency.linearRampToValueAtTime(cutStart * 1.05, t + dur);

  const env = ctx.createGain();
  const voiceScale = (0.084 * vel) / Math.sqrt(notes.length);
  env.gain.setValueAtTime(0.0001, t);
  env.gain.linearRampToValueAtTime(voiceScale, t + Math.min(0.55, dur * 0.25));
  env.gain.setValueAtTime(voiceScale * 0.92, t + Math.max(0.6, dur - 0.55));
  env.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.28);

  lp.connect(env);
  env.connect(g.duckBus);

  const rs = ctx.createGain();
  rs.gain.value = 0.52;
  env.connect(rs);
  rs.connect(g.revSend);

  // Reutilizar 2 panners L/R para abrir el pad en estéreo con pocos nodos
  const pL = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
  const pR = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
  if (pL && pR) {
    pL.pan.value = -0.46;
    pR.pan.value = 0.46;
    pL.connect(lp);
    pR.connect(lp);
  }
  const destL = pL || lp;
  const destR = pR || lp;

  for (let i = 0; i < notes.length; i++) {
    const f = midiToFreq(notes[i]);
    const o1 = ctx.createOscillator();
    const o2 = ctx.createOscillator();
    o1.type = 'sawtooth';
    o2.type = 'triangle';
    o1.frequency.setValueAtTime(f * 0.9965, t);
    o2.frequency.setValueAtTime(f * 1.0035, t);

    o1.connect(i % 2 === 0 ? destL : destR);
    o2.connect(i % 2 === 0 ? destR : destL);

    o1.start(t);
    o2.start(t);
    o1.stop(t + dur + 0.34);
    o2.stop(t + dur + 0.34);
  }
}

function playRhodesNote(ctx, g, midi, t, dur = 0.9, vel = 0.8) {
  const f = midiToFreq(midi);
  const pan = Math.max(-0.42, Math.min(0.42, (midi - 63) * 0.032));

  // Cuerpo fundamental cálido + armónico FM suave de púa metálica
  const car = ctx.createOscillator();
  const mod = ctx.createOscillator();
  const modG = ctx.createGain();
  const bodyG = ctx.createGain();

  car.type = 'sine';
  mod.type = 'sine';
  car.frequency.setValueAtTime(f, t);
  mod.frequency.setValueAtTime(f * 2.0, t);

  modG.gain.setValueAtTime(f * 1.15 * vel, t);
  modG.gain.exponentialRampToValueAtTime(Math.max(1, f * 0.04), t + 0.16);

  bodyG.gain.setValueAtTime(0.0001, t);
  bodyG.gain.linearRampToValueAtTime(0.115 * vel, t + 0.011);
  bodyG.gain.exponentialRampToValueAtTime(0.042 * vel, t + Math.min(0.28, dur * 0.4));
  bodyG.gain.exponentialRampToValueAtTime(0.0001, t + dur);

  mod.connect(modG);
  modG.connect(car.frequency);
  car.connect(bodyG);
  connectPanned(ctx, bodyG, pan, g.dryBus);

  const ds = ctx.createGain(); ds.gain.value = 0.30;
  const rs = ctx.createGain(); rs.gain.value = 0.38;
  bodyG.connect(ds); ds.connect(g.dlySend);
  bodyG.connect(rs); rs.connect(g.revSend);

  car.start(t);
  mod.start(t);
  car.stop(t + dur + 0.06);
  mod.stop(t + Math.min(dur, 0.28) + 0.05);
}

function playBrassStab(ctx, g, notes, t, dur = 0.28, vel = 0.85) {
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.Q.value = 2.0;
  lp.frequency.setValueAtTime(300, t);
  lp.frequency.exponentialRampToValueAtTime(2550, t + 0.028);
  lp.frequency.exponentialRampToValueAtTime(420, t + dur);

  const env = ctx.createGain();
  const scale = (0.17 * vel) / Math.sqrt(notes.length);
  env.gain.setValueAtTime(0.0001, t);
  env.gain.linearRampToValueAtTime(scale, t + 0.016);
  env.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.10);

  lp.connect(env);
  env.connect(g.dryBus);

  const rs = ctx.createGain();
  rs.gain.value = 0.34;
  env.connect(rs);
  rs.connect(g.revSend);

  // Reutilizar 2 panners L/R para toda la sección de bronces (ahorra nodos en cada acorde)
  const pL = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
  const pR = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
  if (pL && pR) {
    pL.pan.value = -0.32;
    pR.pan.value = 0.32;
    pL.connect(lp);
    pR.connect(lp);
  }
  const destL = pL || lp;
  const destR = pR || lp;

  for (let i = 0; i < notes.length; i++) {
    const f = midiToFreq(notes[i]);
    const o1 = ctx.createOscillator();
    const o2 = ctx.createOscillator();
    o1.type = 'sawtooth';
    o2.type = 'sawtooth';
    // Micro caída de afinación inicial = pegada realista de sección de bronces
    o1.frequency.setValueAtTime(f * 1.008, t);
    o1.frequency.exponentialRampToValueAtTime(f * 0.996, t + 0.04);
    o2.frequency.setValueAtTime(f * 1.012, t);
    o2.frequency.exponentialRampToValueAtTime(f * 1.004, t + 0.04);

    o1.connect(destL);
    o2.connect(destR);

    o1.start(t);
    o2.start(t);
    o1.stop(t + dur + 0.16);
    o2.stop(t + dur + 0.16);
  }
}

function playLeadNote(ctx, g, midi, t, dur, vel = 0.9, glideFromMidi = null, octaveDouble = false) {
  const f = midiToFreq(midi);
  const fStart = glideFromMidi != null ? midiToFreq(glideFromMidi) : f;

  // Voz solista estilo West-Coast / Cruiser (sine puro + triangle filtrado)
  const oMain = ctx.createOscillator();
  const oBody = ctx.createOscillator();
  oMain.type = 'sine';
  oBody.type = 'triangle';
  oMain.frequency.setValueAtTime(fStart, t);
  oBody.frequency.setValueAtTime(fStart, t);

  if (glideFromMidi != null) {
    const gt = Math.min(0.085, dur * 0.42);
    oMain.frequency.exponentialRampToValueAtTime(f, t + gt);
    oBody.frequency.exponentialRampToValueAtTime(f, t + gt);
  }

  // Vibrato expresivo que entra suavemente en notas largas (> 0.24s)
  let lfo = null;
  if (dur > 0.24) {
    lfo = ctx.createOscillator();
    const lg = ctx.createGain();
    lfo.type = 'sine';
    lfo.frequency.value = 5.4;
    lg.gain.setValueAtTime(0.0001, t);
    lg.gain.setValueAtTime(0.0001, t + 0.14);
    lg.gain.linearRampToValueAtTime(f * 0.0055, t + Math.min(dur, 0.42));
    lfo.connect(lg);
    lg.connect(oMain.frequency);
    lg.connect(oBody.frequency);
    lfo.start(t);
    lfo.stop(t + dur + 0.08);
  }

  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.setValueAtTime(2900, t);
  lp.frequency.exponentialRampToValueAtTime(1600, t + dur);
  lp.Q.value = 1.1;

  const gMain = ctx.createGain(); gMain.gain.value = 0.72;
  const gBody = ctx.createGain(); gBody.gain.value = 0.30;

  const env = ctx.createGain();
  env.gain.setValueAtTime(0.0001, t);
  env.gain.linearRampToValueAtTime(0.155 * vel, t + 0.018);
  env.gain.setValueAtTime(0.125 * vel, t + Math.min(0.12, dur * 0.45));
  env.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.05);

  oMain.connect(gMain);
  oBody.connect(gBody);
  gMain.connect(lp);
  gBody.connect(lp);
  lp.connect(env);
  env.connect(g.dryBus);

  const ds = ctx.createGain(); ds.gain.value = 0.28;
  const rs = ctx.createGain(); rs.gain.value = 0.36;
  env.connect(ds); ds.connect(g.dlySend);
  env.connect(rs); rs.connect(g.revSend);

  oMain.start(t);
  oBody.start(t);
  oMain.stop(t + dur + 0.09);
  oBody.stop(t + dur + 0.09);

  // Capa de octava grave en el Finale (sonido ancho cinematográfico)
  if (octaveDouble) {
    const oSub = ctx.createOscillator();
    oSub.type = 'triangle';
    oSub.frequency.setValueAtTime(fStart * 0.5, t);
    if (glideFromMidi != null) {
      oSub.frequency.exponentialRampToValueAtTime(f * 0.5, t + Math.min(0.085, dur * 0.42));
    }
    const subLp = ctx.createBiquadFilter();
    subLp.type = 'lowpass';
    subLp.frequency.value = 1150;
    const subEnv = ctx.createGain();
    subEnv.gain.setValueAtTime(0.0001, t);
    subEnv.gain.linearRampToValueAtTime(0.085 * vel, t + 0.022);
    subEnv.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.06);
    oSub.connect(subLp);
    subLp.connect(subEnv);
    connectPanned(ctx, subEnv, -0.18, g.dryBus);
    subEnv.connect(rs);
    oSub.start(t);
    oSub.stop(t + dur + 0.1);
  }
}

function playBellPluck(ctx, g, midi, t, vel = 0.65, pan = 0.28) {
  const f = midiToFreq(midi);
  const o1 = ctx.createOscillator();
  const o2 = ctx.createOscillator();
  const o2g = ctx.createGain();
  const env = ctx.createGain();

  o1.type = 'sine';
  o2.type = 'triangle';
  o1.frequency.setValueAtTime(f, t);
  o2.frequency.setValueAtTime(f * 3.0, t);

  o2g.gain.setValueAtTime(0.32, t);
  o2g.gain.exponentialRampToValueAtTime(0.001, t + 0.11);

  env.gain.setValueAtTime(0.0001, t);
  env.gain.linearRampToValueAtTime(0.068 * vel, t + 0.005);
  env.gain.exponentialRampToValueAtTime(0.0001, t + 0.58);

  o1.connect(env);
  o2.connect(o2g);
  o2g.connect(env);
  connectPanned(ctx, env, pan, g.dryBus);

  const ds = ctx.createGain(); ds.gain.value = 0.44;
  const rs = ctx.createGain(); rs.gain.value = 0.42;
  env.connect(ds); ds.connect(g.dlySend);
  env.connect(rs); rs.connect(g.revSend);

  o1.start(t);
  o2.start(t);
  o1.stop(t + 0.64);
  o2.stop(t + 0.16);
}

function playRiserSwell(ctx, g, t, dur) {
  const s = ctx.createBufferSource();
  s.buffer = g.assets.noiseBuf;
  s.loop = true;
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.Q.value = 1.6;
  bp.frequency.setValueAtTime(280, t);
  bp.frequency.exponentialRampToValueAtTime(3600, t + dur);

  const rg = ctx.createGain();
  rg.gain.setValueAtTime(0.0001, t);
  rg.gain.exponentialRampToValueAtTime(0.095, t + dur - 0.04);
  rg.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.03);

  s.connect(bp);
  bp.connect(rg);
  rg.connect(g.dryBus);

  const rs = ctx.createGain(); rs.gain.value = 0.4;
  rg.connect(rs); rs.connect(g.revSend);

  s.start(t);
  s.stop(t + dur + 0.08);
}

/* ---------- Planificador exacto por compás (reutilizable en tiempo real y en OfflineAudioContext) ---------- */
export function scheduleMenuBar(ctx, g, barIdx, barStartTime) {
  const cfg = BAR_PLAN[barIdx % BAR_PLAN.length];
  const sec = cfg.sec;
  const c1 = CHORDS[cfg.chord];
  const c2 = cfg.halfChord ? CHORDS[cfg.halfChord] : null;
  const barDur = STEP_DUR * 16;

  // Helper de tiempo con swing sutil en semicorcheas impares
  const st = (stepIdx) => barStartTime + stepIdx * STEP_DUR + (stepIdx % 2 === 1 ? SWING_OFFSET : 0);

  // Ambiente urbano solo en intro y breakdown
  const airTarget = (sec === 'intro' || sec === 'C') ? 0.012 : 0.003;
  g.airGain.gain.setTargetAtTime(airTarget, barStartTime, 0.35);

  // 1. Pad analógico estéreo (evoluciona apertura del filtro según sección)
  if (sec === 'intro') {
    const k = barIdx / 3;
    if (c2) {
      playPadChord(ctx, g, c1.pad, barStartTime, barDur * 0.5, 420 + k * 280, 760 + k * 360, 0.9);
      playPadChord(ctx, g, c2.pad, barStartTime + barDur * 0.5, barDur * 0.5, 580 + k * 250, 980 + k * 280, 0.98);
    } else {
      playPadChord(ctx, g, c1.pad, barStartTime, barDur, 360 + k * 220, 620 + k * 360, 0.72 + k * 0.24);
    }
  } else if (sec === 'C') {
    const buildK = Math.max(0, (barIdx - 23) / 4);
    playPadChord(ctx, g, c1.pad, barStartTime, barDur, 380 + buildK * 500, 650 + buildK * 750, 0.88 + buildK * 0.16);
  } else {
    const cutLo = sec === 'D' ? 680 : sec === 'B' ? 560 : 480;
    const cutHi = sec === 'D' ? 1480 : sec === 'B' ? 1240 : 980;
    const pVel = sec === 'D' ? 1.05 : sec === 'B' ? 0.95 : 0.86;
    if (c2) {
      playPadChord(ctx, g, c1.pad, barStartTime, barDur * 0.5, cutLo, cutHi, pVel);
      playPadChord(ctx, g, c2.pad, barStartTime + barDur * 0.5, barDur * 0.5, cutLo + 80, cutHi + 140, pVel);
    } else {
      playPadChord(ctx, g, c1.pad, barStartTime, barDur, cutLo, cutHi, pVel);
    }
  }

  // 2. Riser de transición antes de los drops
  if (cfg.riser) {
    playRiserSwell(ctx, g, barStartTime + STEP_DUR * 4, STEP_DUR * 12);
  }

  // 3. Batería con variaciones y fills
  const kicks = KICK_PATTERNS[cfg.kickVar] || [];
  for (let i = 0; i < kicks.length; i++) {
    const ks = kicks[i];
    const soft = (sec === 'intro' || sec === 'C') && barIdx < 27;
    playKick(ctx, g, st(ks), soft ? 0.62 : (ks === 0 ? 1.0 : 0.86), !soft);
  }

  if (sec === 'A' || sec === 'B' || sec === 'D') {
    const heavy = sec === 'B' || sec === 'D';
    playSnareClap(ctx, g, st(4), heavy ? 1.0 : 0.88, heavy);
    if (cfg.fill === 'big' || cfg.fill === 'drop' || cfg.fill === 'loop') {
      playSnareClap(ctx, g, st(12), 0.98, true);
      playSnareClap(ctx, g, st(13), 0.50, false);
      playSnareClap(ctx, g, st(14), 0.68, false);
      playSnareClap(ctx, g, st(15), 0.84, false);
    } else if (cfg.fill === 'turn') {
      playSnareClap(ctx, g, st(12), 0.94, heavy);
      playRimshot(ctx, g, st(14), 0.72);
      playSnareClap(ctx, g, st(15), 0.58, false);
    } else {
      playSnareClap(ctx, g, st(12), heavy ? 1.0 : 0.90, heavy);
    }

    // Hi-hats con groove y rolls sutiles
    for (let s = 0; s < 16; s += 2) {
      const isOpen = (s === 14 && !cfg.fill) || (sec === 'D' && s === 6);
      const v = (s % 4 === 2) ? 0.92 : 0.66;
      playHat(ctx, g, st(s), isOpen, v * (sec === 'D' ? 1.05 : 0.92), isOpen ? 0.28 : -0.22);
    }
    // Ghost 16th hats y roll de cierre
    if (sec === 'B' || sec === 'D') {
      playHat(ctx, g, st(5), false, 0.42, -0.32);
      playHat(ctx, g, st(9), false, 0.46, -0.10);
      playHat(ctx, g, st(11), false, 0.52, -0.26);
      if (barIdx % 2 === 1 && !cfg.fill) {
        // Mini-roll tresillado elegante antes del cierre
        const base = st(14);
        playHat(ctx, g, base, false, 0.62, -0.12);
        playHat(ctx, g, base + STEP_DUR * 0.5, false, 0.48, 0.14);
        playHat(ctx, g, base + STEP_DUR, false, 0.70, 0.24);
      }
      // Shaker en contratiempos
      for (let s = 1; s < 16; s += 2) {
        playShaker(ctx, g, st(s), sec === 'D' ? 0.95 : 0.68);
      }
    }
  } else if (sec === 'C') {
    // Breakdown: rimshot íntimo en 4 y 12 + hats suaves
    playRimshot(ctx, g, st(4), 0.72);
    playRimshot(ctx, g, st(12), 0.78);
    if (barIdx >= 22) {
      for (let s = 0; s < 16; s += 4) {
        playHat(ctx, g, st(s + 2), false, 0.44, -0.18);
      }
    }
    if (cfg.fill === 'build') {
      // Redoble ascendente que prepara el Finale
      for (let s = 8; s < 16; s++) {
        playSnareClap(ctx, g, st(s), 0.26 + (s - 8) * 0.10, s >= 14);
      }
    }
  } else if (cfg.fill === 'intro') {
    // Intro bar 3: pausa dramática y fill corto hacia el drop del compás 4
    playRimshot(ctx, g, st(4), 0.65);
    playRimshot(ctx, g, st(10), 0.72);
    playSnareClap(ctx, g, st(12), 0.62, false);
    playSnareClap(ctx, g, st(14), 0.78, false);
    playSnareClap(ctx, g, st(15), 0.94, true);
  }

  // 4. Bajo 808/sub con glide y octavas
  if (sec === 'intro') {
    if (barIdx === 2) {
      playBass(ctx, g, c1.root, st(0), STEP_DUR * 12, 0.65);
    } else if (barIdx === 3) {
      playBass(ctx, g, c1.root, st(0), STEP_DUR * 7, 0.72);
      playBass(ctx, g, c2.root, st(8), STEP_DUR * 4, 0.80);
    }
  } else if (sec === 'C') {
    playBass(ctx, g, c1.root, st(0), STEP_DUR * 10, 0.68);
    if (barIdx === 27) {
      playBass(ctx, g, c1.root + 12, st(8), STEP_DUR * 5, 0.76, c1.root);
    }
  } else {
    const bVel = sec === 'D' ? 1.05 : sec === 'B' ? 0.98 : 0.92;
    const isLastBar = barIdx === 35 || barIdx === 19 || barIdx === 11;
    if (c2) {
      playBass(ctx, g, c1.root, st(0), STEP_DUR * 6, bVel);
      playBass(ctx, g, c1.bass2, st(6), STEP_DUR * 2, bVel * 0.75);
      playBass(ctx, g, c2.root, st(8), STEP_DUR * 5, bVel);
      playBass(ctx, g, c2.root + 12, st(14), STEP_DUR * 2, bVel * 0.78, c2.root);
    } else if (isLastBar) {
      playBass(ctx, g, c1.root, st(0), STEP_DUR * 7, bVel);
      playBass(ctx, g, c1.root + 12, st(8), STEP_DUR * 3, bVel * 0.88, c1.root);
      // Slide dramático hacia la sensible B1 -> C2 (o Eb2 en compás 19, acorde de G7alt -> Fm9)
      const target = barIdx === 19 ? 39 : 35;
      playBass(ctx, g, target, st(12), STEP_DUR * 3.2, bVel * 0.85, c1.root + 12);
    } else {
      playBass(ctx, g, c1.root, st(0), STEP_DUR * 5.6, bVel);
      if (cfg.kickVar === 1) {
        playBass(ctx, g, c1.root, st(3), STEP_DUR * 2.5, bVel * 0.72);
      } else if (cfg.kickVar === 2) {
        playBass(ctx, g, c1.bass2, st(6), STEP_DUR * 3.5, bVel * 0.82);
      }
      playBass(ctx, g, c1.root, st(10), STEP_DUR * 3.6, bVel * 0.94);
      // Nota de paso diatónica según el acorde actual (evita notas fuera de Cm como A natural en Bb/D)
      let approach = null;
      if (cfg.chord === 'Cm9') approach = 43;       // G2 -> Ab2
      else if (cfg.chord === 'Abmaj7') approach = 44; // Ab2 -> F2 / Eb2
      else if (cfg.chord === 'Fm9') approach = 44;    // Ab2 -> G2
      else if (cfg.chord === 'EbMaj7') approach = 46; // Bb2 -> D2
      else if (cfg.chord === 'BbD') approach = 46;    // Bb2 -> C2
      else if (cfg.chord === 'Dbmaj7') approach = 41; // F2 -> G2
      else if (cfg.chord === 'G7alt' || cfg.chord === 'G7') approach = 35; // B1 -> C2
      if (approach != null && approach !== c1.root) {
        playBass(ctx, g, approach, st(14), STEP_DUR * 1.9, bVel * 0.76, c1.root);
      }
    }
  }

  // 5. Rhodes / Piano eléctrico arpegiado con delay estéreo
  if (sec === 'intro') {
    const idxList = [0, 4, 8, 12];
    for (let i = 0; i < idxList.length; i++) {
      const s = idxList[i];
      const ch = (c2 && s >= 8) ? c2 : c1;
      playRhodesNote(ctx, g, ch.arp[(i + barIdx) % ch.arp.length], st(s), 1.25, 0.52 + barIdx * 0.08);
    }
  } else if (sec === 'C') {
    const steps = [0, 3, 6, 8, 11, 14];
    for (let i = 0; i < steps.length; i++) {
      playRhodesNote(ctx, g, c1.arp[(i + (barIdx % 2)) % c1.arp.length], st(steps[i]), 1.15, i === 0 ? 0.82 : 0.66);
    }
  } else {
    const steps = [0, 3, 6, 10, 14];
    for (let i = 0; i < steps.length; i++) {
      const s = steps[i];
      const ch = (c2 && s >= 8) ? c2 : c1;
      const nIdx = (i + (barIdx % 3)) % ch.arp.length;
      const vel = (s === 0 || s === 10) ? 0.80 : 0.58;
      playRhodesNote(ctx, g, ch.arp[nIdx], st(s), 0.72, vel);
    }
  }

  // 6. Brass stabs cinematográficos (Secciones A / B / D)
  if (cfg.stab && cfg.stab.length) {
    for (let i = 0; i < cfg.stab.length; i++) {
      const s = cfg.stab[i];
      const ch = (c2 && s >= 8) ? c2 : c1;
      const vel = (s === 0) ? (sec === 'D' ? 1.0 : 0.86) : 0.68;
      playBrassStab(ctx, g, ch.stab, st(s), s === 0 ? 0.34 : 0.20, vel);
    }
  }

  // 7. Contramelodía brillante de campana (Secciones B y D)
  if (sec === 'B' || sec === 'D') {
    const bellSteps = sec === 'D' ? [2, 6, 10, 14] : [6, 14];
    for (let i = 0; i < bellSteps.length; i++) {
      const s = bellSteps[i];
      const ch = (c2 && s >= 8) ? c2 : c1;
      const midi = ch.arp[(i * 2 + 2) % ch.arp.length] + 12;
      playBellPluck(ctx, g, midi, st(s), sec === 'D' ? 0.72 : 0.52, (i % 2 === 0) ? 0.34 : -0.20);
    }
  }

  // 8. Melodía Lead portamento
  const phrase = LEAD_PATTERNS[barIdx];
  if (phrase && phrase.length) {
    const dbl = sec === 'D';
    for (let i = 0; i < phrase.length; i++) {
      const [s, midi, dSteps, vel, glideFrom] = phrase[i];
      playLeadNote(ctx, g, midi, st(s), dSteps * STEP_DUR * 0.96, vel, glideFrom ?? null, dbl);
    }
  }
}

/* ---------- Controlador en tiempo real (sin setInterval, manejado desde updateAudioAlways) ---------- */
export function createMenuMusicController() {
  let _active = false;
  let _paused = false;
  let _graph = null;
  let _ctx = null;
  let _barIdx = 0;
  let _nextBarTime = 0;
  let _runId = 0;
  let _fadeTimer = null;

  const barDur = STEP_DUR * 16;

  function teardownGraphNow(graph) {
    if (!graph) return;
    try { graph.airSrc.stop(); } catch (_) {}
    try { graph.airSrc.disconnect(); } catch (_) {}
    for (let i = 0; i < graph.nodesToDisconnect.length; i++) {
      try { graph.nodesToDisconnect[i].disconnect(); } catch (_) {}
    }
  }

  function applyMixState(graph, paused) {
    if (!graph || !_ctx) return;
    const now = _ctx.currentTime;
    const targetCut = paused ? 680 : 20000;
    const targetGain = paused ? 0.56 : 0.88;
    graph.pauseLPF.frequency.cancelScheduledValues(now);
    graph.pauseLPF.frequency.setTargetAtTime(targetCut, now, paused ? 0.18 : 0.24);
    graph.master.gain.cancelScheduledValues(now);
    graph.master.gain.setTargetAtTime(targetGain, now, 0.16);
  }

  return {
    isActive() {
      return _active;
    },

    start(ctx, destBus, opts = {}) {
      if (!ctx || !destBus) return;
      const paused = !!opts.paused;

      if (_fadeTimer) {
        clearTimeout(_fadeTimer);
        _fadeTimer = null;
      }

      if (_active && _graph && _ctx === ctx) {
        if (_paused !== paused) {
          _paused = paused;
          applyMixState(_graph, paused);
        }
        return;
      }

      if (_graph) {
        teardownGraphNow(_graph);
        _graph = null;
      }

      _runId++;
      _ctx = ctx;
      _paused = paused;
      _active = true;
      _graph = buildMenuGraph(ctx, destBus, paused);
      // En pausa arranca directo en el breakdown suave (compás 20); en menú principal, en la intro (compás 0)
      _barIdx = paused ? 20 : 0;
      _nextBarTime = ctx.currentTime + 0.08;
    },

    tick(ctx, destBus, opts = {}) {
      const wantActive = !!opts.active;
      const paused = !!opts.paused;

      if (!wantActive) {
        if (_active) this.stop(opts.fadeSec != null ? opts.fadeSec : 0.34);
        return;
      }
      if (!_active) {
        this.start(ctx, destBus, { paused });
      } else if (_paused !== paused) {
        _paused = paused;
        applyMixState(_graph, paused);
      }

      if (!_graph || !_ctx || _ctx.state !== 'running') return;

      const now = _ctx.currentTime;
      // Si la pestaña estuvo suspendida o se atrasó, reanclar sin disparar ráfaga de compases acumulados
      if (_nextBarTime < now - 0.12) {
        _nextBarTime = now + 0.06;
      }

      // Lookahead de ~0.9s: mantiene timing con precisión de muestra aunque baje el framerate
      while (_nextBarTime < now + 0.9) {
        scheduleMenuBar(_ctx, _graph, _barIdx, _nextBarTime);
        _nextBarTime += barDur;
        _barIdx++;
        if (_barIdx >= MENU_MUSIC_META.loopEndBar) {
          _barIdx = MENU_MUSIC_META.loopStartBar;
        }
      }
    },

    stop(fadeSec = 0.30) {
      if (!_active && !_graph) return;
      _active = false;
      const graph = _graph;
      const ctx = _ctx;
      const rid = ++_runId;
      _graph = null;

      if (_fadeTimer) {
        clearTimeout(_fadeTimer);
        _fadeTimer = null;
      }

      if (!graph) return;
      const dur = Math.max(0.05, Number(fadeSec) || 0.30);
      if (ctx) {
        try {
          const now = ctx.currentTime;
          graph.master.gain.cancelScheduledValues(now);
          graph.master.gain.setValueAtTime(Math.max(0.0001, graph.master.gain.value), now);
          graph.master.gain.exponentialRampToValueAtTime(0.0001, now + dur);
        } catch (_) {}
      }

      _fadeTimer = setTimeout(() => {
        if (_runId !== rid) return;
        _fadeTimer = null;
        teardownGraphNow(graph);
      }, Math.round((dur + 0.08) * 1000));
    }
  };
}

/* ---------- Helper para renderizado / verificación determinista en OfflineAudioContext ---------- */
export function scheduleMenuTrackForOffline(offlineCtx, destBus, barCount = 36, startBar = 0, startOffsetSec = 0.05) {
  const graph = buildMenuGraph(offlineCtx, destBus, false);
  graph.master.gain.cancelScheduledValues(0);
  graph.master.gain.setValueAtTime(0.88, 0);
  const barDur = STEP_DUR * 16;
  let b = startBar;
  let t = startOffsetSec;
  for (let i = 0; i < barCount; i++) {
    scheduleMenuBar(offlineCtx, graph, b, t);
    t += barDur;
    b++;
    if (b >= MENU_MUSIC_META.loopEndBar) b = MENU_MUSIC_META.loopStartBar;
  }
  return { graph, durationSec: t + 0.5, barDur };
}
