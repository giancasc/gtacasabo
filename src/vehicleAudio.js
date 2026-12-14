/* ===== src/vehicleAudio.js — Sistema hiperrealista de audio vehicular (13 perfiles, tren motriz, BOV, petardeos, Doppler, bocinas, rodadura) ===== */
import { GameState, cl, rnd } from './state.js';

const SPEED_OF_SOUND = 340;
const WORKLET_URL = new URL('./vehicleAudioWorklet.js', import.meta.url).href;

/* ---------- Perfiles físicos y acústicos de los 13 vehículos del juego ---------- */
export const VEHICLE_PROFILES = {
  /* 1. Mazda RX-7 1993 (autos civiles) — Rotativo Wankel 13B Twin-Turbo */
  rx7: {
    id: 'rx7',
    name: 'Mazda RX-7 (13B Twin-Turbo)',
    enclosed: true,
    vMax: 35,
    idleRpm: 950,
    redlineRpm: 8600,
    revLimitHz: 15.5,
    gears: [3.48, 2.02, 1.39, 1.00, 0.72],
    shiftUpNorm: 0.89,
    shiftDownNorm: 0.42,
    shiftDur: 0.14,
    rpmRiseRate: 9.8,
    rpmFallRate: 5.4,
    hasTurbo: true,
    turboSpoolRate: 4.5,
    bovType: 'flutter',
    bovGain: 0.44,
    overrunPopProb: 0.52,
    overrunPopPitch: 1.18,
    overrunPopGain: 0.34,
    shiftPopProb: 0.55,
    crankDur: 0.46,
    crankBarkRpm: 2500,
    horn: { kind: 'dual', f1: 422, f2: 528, wave: 'sawtooth', cut: 1950, gain: 0.14, dur: 0.34 },
    skid: { f1: 1950, f2: 2680, q: 5.5, gain: 0.24 },
    tireGain: 0.13,
    windGain: 0.10,
    dsp: {
      mode: 'rotary',
      cycleDeg: 360,
      firingAngles: [0, 120, 240],
      bankAssign: [0, 1, 0],
      cylVar: [1.0, 0.97, 1.03],
      idleRpm: 950,
      redlineRpm: 8600,
      pulseWidthMs: 4.3,
      pulseBrightness: 0.72,
      subWeight: 0.38,
      bodyFreq: 145,
      bodyQ: 1.6,
      exhaustDelayL: 0.0044,
      exhaustDelayR: 0.0047,
      exhaustFb: 0.52,
      exhaustDamp: 0.46,
      drive: 2.3,
      asym: 0.14,
      intakeGain: 0.30,
      intakeFreq: 680,
      intakeQ: 1.4,
      valvetrainGain: 0.06,
      dieselKnock: 0,
      rotaryMix: 0.52,
      twoStrokeMiss: 0,
      turboGain: 0.34,
      turboBaseHz: 2650,
      turboSpanHz: 5900,
      whineGain: 0.05,
      whineBaseHz: 420,
      whineSpanHz: 1400,
      cabinLowpass: 1080,
      cabinResFreq: 175,
      cabinResGain: 0.32,
      cabinAtten: 0.68,
      outGain: 0.92,
      lopeAmt: 0.055,
      lopeRate: 7.2,
      crankFreq: 188
    }
  },

  /* 2. Peugeot 208 WRX — 2.0 Turbo Rally con caja secuencial, anti-lag y BOV fuerte */
  peugeot_wrx: {
    id: 'peugeot_wrx',
    name: 'Peugeot 208 WRX',
    enclosed: true,
    vMax: 38,
    idleRpm: 1120,
    redlineRpm: 7900,
    revLimitHz: 17.0,
    gears: [3.35, 2.25, 1.62, 1.22, 0.95, 0.75],
    shiftUpNorm: 0.91,
    shiftDownNorm: 0.46,
    shiftDur: 0.095,
    rpmRiseRate: 11.5,
    rpmFallRate: 6.2,
    hasTurbo: true,
    turboSpoolRate: 6.2,
    bovType: 'flutter',
    bovGain: 0.62,
    overrunPopProb: 0.82,
    overrunPopPitch: 1.06,
    overrunPopGain: 0.56,
    shiftPopProb: 0.85,
    crankDur: 0.42,
    crankBarkRpm: 2700,
    horn: { kind: 'dual', f1: 388, f2: 486, wave: 'sawtooth', cut: 1850, gain: 0.15, dur: 0.32 },
    skid: { f1: 1880, f2: 2560, q: 5.2, gain: 0.25 },
    tireGain: 0.14,
    windGain: 0.11,
    dsp: {
      mode: 'ice',
      cycleDeg: 720,
      firingAngles: [0, 180, 360, 540],
      bankAssign: [0, 1, 0, 1],
      cylVar: [1.06, 0.92, 1.08, 0.94],
      idleRpm: 1120,
      redlineRpm: 7900,
      pulseWidthMs: 4.8,
      pulseBrightness: 0.78,
      subWeight: 0.46,
      bodyFreq: 132,
      bodyQ: 1.55,
      exhaustDelayL: 0.0049,
      exhaustDelayR: 0.0053,
      exhaustFb: 0.56,
      exhaustDamp: 0.50,
      drive: 2.85,
      asym: 0.22,
      intakeGain: 0.36,
      intakeFreq: 620,
      intakeQ: 1.35,
      valvetrainGain: 0.12,
      dieselKnock: 0,
      rotaryMix: 0,
      twoStrokeMiss: 0,
      turboGain: 0.52,
      turboBaseHz: 2450,
      turboSpanHz: 6500,
      whineGain: 0.38,
      whineBaseHz: 390,
      whineSpanHz: 1850,
      cabinLowpass: 1450,
      cabinResFreq: 185,
      cabinResGain: 0.38,
      cabinAtten: 0.78,
      outGain: 1.02,
      lopeAmt: 0.068,
      lopeRate: 6.4,
      crankFreq: 165
    }
  },

  /* 3. Patrullero (Peugeot 208 WRX Policía) */
  patrol: {
    id: 'patrol',
    name: 'Patrullero WRX',
    enclosed: true,
    vMax: 44,
    idleRpm: 920,
    redlineRpm: 7200,
    revLimitHz: 14.0,
    gears: [3.40, 2.18, 1.54, 1.14, 0.88, 0.70],
    shiftUpNorm: 0.88,
    shiftDownNorm: 0.43,
    shiftDur: 0.13,
    rpmRiseRate: 9.6,
    rpmFallRate: 5.2,
    hasTurbo: true,
    turboSpoolRate: 5.0,
    bovType: 'hiss',
    bovGain: 0.36,
    overrunPopProb: 0.25,
    overrunPopPitch: 1.0,
    overrunPopGain: 0.24,
    shiftPopProb: 0.22,
    crankDur: 0.44,
    crankBarkRpm: 2200,
    horn: { kind: 'bullhorn', f1: 310, f2: 465, wave: 'sawtooth', cut: 1500, gain: 0.20, dur: 0.38 },
    skid: { f1: 1920, f2: 2620, q: 5.4, gain: 0.25 },
    tireGain: 0.13,
    windGain: 0.10,
    dsp: {
      mode: 'ice',
      cycleDeg: 720,
      firingAngles: [0, 180, 360, 540],
      bankAssign: [0, 1, 0, 1],
      cylVar: [1.03, 0.96, 1.04, 0.97],
      idleRpm: 920,
      redlineRpm: 7200,
      pulseWidthMs: 5.2,
      pulseBrightness: 0.64,
      subWeight: 0.48,
      bodyFreq: 122,
      bodyQ: 1.4,
      exhaustDelayL: 0.0054,
      exhaustDelayR: 0.0057,
      exhaustFb: 0.46,
      exhaustDamp: 0.44,
      drive: 2.35,
      asym: 0.16,
      intakeGain: 0.30,
      intakeFreq: 560,
      intakeQ: 1.25,
      valvetrainGain: 0.09,
      dieselKnock: 0,
      rotaryMix: 0,
      twoStrokeMiss: 0,
      turboGain: 0.32,
      turboBaseHz: 2500,
      turboSpanHz: 5600,
      whineGain: 0.12,
      whineBaseHz: 360,
      whineSpanHz: 1450,
      cabinLowpass: 980,
      cabinResFreq: 170,
      cabinResGain: 0.32,
      cabinAtten: 0.64,
      outGain: 0.94,
      lopeAmt: 0.04,
      lopeRate: 5.2,
      crankFreq: 158
    }
  },

  /* 4. Brabus G 800 Widestar (Black SUV) — V8 4.0L Biturbo Crossplane con escapes laterales */
  brabus_g800: {
    id: 'brabus_g800',
    name: 'Brabus G 800 V8 Biturbo',
    enclosed: true,
    vMax: 42,
    idleRpm: 650,
    redlineRpm: 6700,
    revLimitHz: 13.5,
    gears: [4.20, 2.85, 2.02, 1.52, 1.18, 0.95, 0.78, 0.65],
    shiftUpNorm: 0.87,
    shiftDownNorm: 0.40,
    shiftDur: 0.11,
    rpmRiseRate: 9.0,
    rpmFallRate: 4.5,
    hasTurbo: true,
    turboSpoolRate: 4.8,
    bovType: 'hiss',
    bovGain: 0.42,
    overrunPopProb: 0.74,
    overrunPopPitch: 0.74,
    overrunPopGain: 0.56,
    shiftPopProb: 0.78,
    crankDur: 0.54,
    crankBarkRpm: 2400,
    horn: { kind: 'dual', f1: 392, f2: 494, wave: 'sawtooth', cut: 1580, gain: 0.17, dur: 0.38 },
    skid: { f1: 1620, f2: 2220, q: 4.6, gain: 0.26 },
    tireGain: 0.14,
    windGain: 0.11,
    dsp: {
      mode: 'ice',
      cycleDeg: 720,
      /* Orden V8 crossplane: bancos L y R asimétricos para el gorgoteo V8 real */
      firingAngles: [0, 90, 180, 270, 360, 450, 540, 630],
      bankAssign: [0, 1, 0, 0, 1, 1, 0, 1],
      cylVar: [1.14, 0.88, 1.08, 0.92, 1.12, 0.86, 1.05, 0.95],
      idleRpm: 650,
      redlineRpm: 6700,
      pulseWidthMs: 7.4,
      pulseBrightness: 0.62,
      subWeight: 0.82,
      bodyFreq: 86,
      bodyQ: 1.7,
      exhaustDelayL: 0.0074,
      exhaustDelayR: 0.0086,
      exhaustFb: 0.56,
      exhaustDamp: 0.34,
      drive: 3.05,
      asym: 0.26,
      intakeGain: 0.32,
      intakeFreq: 420,
      intakeQ: 1.1,
      valvetrainGain: 0.07,
      dieselKnock: 0,
      rotaryMix: 0,
      twoStrokeMiss: 0,
      turboGain: 0.34,
      turboBaseHz: 2150,
      turboSpanHz: 5100,
      whineGain: 0.03,
      whineBaseHz: 300,
      whineSpanHz: 950,
      cabinLowpass: 780,
      cabinResFreq: 138,
      cabinResGain: 0.44,
      cabinAtten: 0.58,
      outGain: 1.08,
      lopeAmt: 0.078,
      lopeRate: 4.8,
      crankFreq: 122
    }
  },

  /* 5. Mercedes-AMG CLE 53 Coupe (tipo interno 'lambo') — 6 en línea 3.0L Biturbo AMG */
  amg_cle53: {
    id: 'amg_cle53',
    name: 'Mercedes-AMG CLE 53',
    enclosed: true,
    vMax: 58,
    idleRpm: 740,
    redlineRpm: 7250,
    revLimitHz: 16.0,
    gears: [4.35, 2.96, 2.08, 1.56, 1.22, 0.98, 0.80, 0.66, 0.55],
    shiftUpNorm: 0.90,
    shiftDownNorm: 0.44,
    shiftDur: 0.085,
    rpmRiseRate: 11.2,
    rpmFallRate: 5.8,
    hasTurbo: true,
    turboSpoolRate: 5.8,
    bovType: 'dsg',
    bovGain: 0.52,
    overrunPopProb: 0.85,
    overrunPopPitch: 0.96,
    overrunPopGain: 0.52,
    shiftPopProb: 0.90,
    crankDur: 0.45,
    crankBarkRpm: 2650,
    horn: { kind: 'dual', f1: 408, f2: 512, wave: 'sawtooth', cut: 1750, gain: 0.16, dur: 0.35 },
    skid: { f1: 1980, f2: 2740, q: 5.8, gain: 0.25 },
    tireGain: 0.12,
    windGain: 0.095,
    dsp: {
      mode: 'ice',
      cycleDeg: 720,
      firingAngles: [0, 120, 240, 360, 480, 600],
      bankAssign: [0, 1, 0, 1, 0, 1],
      cylVar: [1.04, 0.97, 1.03, 0.96, 1.05, 0.95],
      idleRpm: 740,
      redlineRpm: 7250,
      pulseWidthMs: 5.6,
      pulseBrightness: 0.76,
      subWeight: 0.58,
      bodyFreq: 112,
      bodyQ: 1.65,
      exhaustDelayL: 0.0056,
      exhaustDelayR: 0.0061,
      exhaustFb: 0.56,
      exhaustDamp: 0.44,
      drive: 2.75,
      asym: 0.20,
      intakeGain: 0.36,
      intakeFreq: 580,
      intakeQ: 1.35,
      valvetrainGain: 0.08,
      dieselKnock: 0,
      rotaryMix: 0,
      twoStrokeMiss: 0,
      turboGain: 0.40,
      turboBaseHz: 2550,
      turboSpanHz: 6100,
      whineGain: 0.05,
      whineBaseHz: 380,
      whineSpanHz: 1350,
      cabinLowpass: 920,
      cabinResFreq: 158,
      cabinResGain: 0.36,
      cabinAtten: 0.62,
      outGain: 1.04,
      lopeAmt: 0.048,
      lopeRate: 5.8,
      crankFreq: 152
    }
  },

  /* 6. Bentley Continental GT — W12 6.0L Biturbo refinado y profundo */
  bentley_w12: {
    id: 'bentley_w12',
    name: 'Bentley Continental GT (W12)',
    enclosed: true,
    vMax: 52,
    idleRpm: 640,
    redlineRpm: 6500,
    revLimitHz: 12.5,
    gears: [4.10, 2.74, 1.94, 1.45, 1.12, 0.90, 0.74, 0.61],
    shiftUpNorm: 0.86,
    shiftDownNorm: 0.38,
    shiftDur: 0.12,
    rpmRiseRate: 8.6,
    rpmFallRate: 4.4,
    hasTurbo: true,
    turboSpoolRate: 4.2,
    bovType: 'soft',
    bovGain: 0.22,
    overrunPopProb: 0.34,
    overrunPopPitch: 0.72,
    overrunPopGain: 0.26,
    shiftPopProb: 0.30,
    crankDur: 0.50,
    crankBarkRpm: 1950,
    horn: { kind: 'dual', f1: 334, f2: 420, wave: 'sawtooth', cut: 1350, gain: 0.16, dur: 0.40 },
    skid: { f1: 1760, f2: 2420, q: 5.0, gain: 0.22 },
    tireGain: 0.095,
    windGain: 0.07,
    dsp: {
      mode: 'ice',
      cycleDeg: 720,
      /* W12: 12 disparos levemente escalonados (72°/48°) que dan el terciopelo grave Bentley */
      firingAngles: [0, 56, 120, 176, 240, 296, 360, 416, 480, 536, 600, 656],
      bankAssign: [0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1],
      cylVar: [1.05, 0.96, 1.03, 0.97, 1.04, 0.95, 1.04, 0.97, 1.02, 0.98, 1.04, 0.96],
      idleRpm: 640,
      redlineRpm: 6500,
      pulseWidthMs: 6.4,
      pulseBrightness: 0.48,
      subWeight: 0.74,
      bodyFreq: 94,
      bodyQ: 1.5,
      exhaustDelayL: 0.0068,
      exhaustDelayR: 0.0073,
      exhaustFb: 0.48,
      exhaustDamp: 0.32,
      drive: 2.15,
      asym: 0.12,
      intakeGain: 0.22,
      intakeFreq: 460,
      intakeQ: 1.05,
      valvetrainGain: 0.04,
      dieselKnock: 0,
      rotaryMix: 0,
      twoStrokeMiss: 0,
      turboGain: 0.22,
      turboBaseHz: 2250,
      turboSpanHz: 4600,
      whineGain: 0.02,
      whineBaseHz: 310,
      whineSpanHz: 900,
      cabinLowpass: 620,
      cabinResFreq: 132,
      cabinResGain: 0.34,
      cabinAtten: 0.48,
      outGain: 0.95,
      lopeAmt: 0.032,
      lopeRate: 4.5,
      crankFreq: 136
    }
  },

  /* 7. Rolls-Royce — V12 6.75L ultra insonorizado, susurro sedoso y solemne */
  rolls_v12: {
    id: 'rolls_v12',
    name: 'Rolls-Royce V12',
    enclosed: true,
    vMax: 49,
    idleRpm: 560,
    redlineRpm: 5800,
    revLimitHz: 11.0,
    gears: [4.25, 2.78, 1.92, 1.42, 1.09, 0.88, 0.72, 0.60],
    shiftUpNorm: 0.82,
    shiftDownNorm: 0.35,
    shiftDur: 0.16,
    rpmRiseRate: 7.4,
    rpmFallRate: 3.9,
    hasTurbo: true,
    turboSpoolRate: 3.4,
    bovType: 'none',
    bovGain: 0,
    overrunPopProb: 0,
    overrunPopPitch: 0.7,
    overrunPopGain: 0,
    shiftPopProb: 0,
    crankDur: 0.48,
    crankBarkRpm: 1250,
    horn: { kind: 'dual', f1: 304, f2: 384, wave: 'triangle', cut: 1150, gain: 0.18, dur: 0.46 },
    skid: { f1: 1680, f2: 2300, q: 4.8, gain: 0.18 },
    tireGain: 0.065,
    windGain: 0.045,
    dsp: {
      mode: 'ice',
      cycleDeg: 720,
      firingAngles: [0, 60, 120, 180, 240, 300, 360, 420, 480, 540, 600, 660],
      bankAssign: [0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1],
      cylVar: [1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0],
      idleRpm: 560,
      redlineRpm: 5800,
      pulseWidthMs: 7.0,
      pulseBrightness: 0.30,
      subWeight: 0.72,
      bodyFreq: 78,
      bodyQ: 1.2,
      exhaustDelayL: 0.0076,
      exhaustDelayR: 0.0078,
      exhaustFb: 0.36,
      exhaustDamp: 0.24,
      drive: 1.45,
      asym: 0.05,
      intakeGain: 0.12,
      intakeFreq: 380,
      intakeQ: 0.9,
      valvetrainGain: 0.015,
      dieselKnock: 0,
      rotaryMix: 0,
      twoStrokeMiss: 0,
      turboGain: 0.08,
      turboBaseHz: 2300,
      turboSpanHz: 3800,
      whineGain: 0,
      whineBaseHz: 300,
      whineSpanHz: 800,
      cabinLowpass: 420,
      cabinResFreq: 118,
      cabinResGain: 0.24,
      cabinAtten: 0.34,
      outGain: 0.76,
      lopeAmt: 0.012,
      lopeRate: 4.0,
      crankFreq: 128
    }
  },

  /* 8. VW Saveiro G5 — 1.6L aspirado con escape deportivo/libre y corte bien rutero */
  saveiro_g5: {
    id: 'saveiro_g5',
    name: 'VW Saveiro G5 (Escape Deportivo)',
    enclosed: true,
    vMax: 44,
    idleRpm: 890,
    redlineRpm: 6850,
    revLimitHz: 16.5,
    gears: [3.45, 2.05, 1.38, 1.02, 0.78],
    shiftUpNorm: 0.90,
    shiftDownNorm: 0.42,
    shiftDur: 0.145,
    rpmRiseRate: 10.2,
    rpmFallRate: 5.5,
    hasTurbo: false,
    turboSpoolRate: 0,
    bovType: 'none',
    bovGain: 0,
    overrunPopProb: 0.64,
    overrunPopPitch: 1.08,
    overrunPopGain: 0.42,
    shiftPopProb: 0.46,
    crankDur: 0.48,
    crankBarkRpm: 2350,
    horn: { kind: 'dual', f1: 414, f2: 518, wave: 'sawtooth', cut: 1950, gain: 0.15, dur: 0.34 },
    skid: { f1: 1960, f2: 2650, q: 5.6, gain: 0.24 },
    tireGain: 0.14,
    windGain: 0.11,
    dsp: {
      mode: 'ice',
      cycleDeg: 720,
      firingAngles: [0, 180, 360, 540],
      bankAssign: [0, 0, 1, 1],
      cylVar: [1.05, 0.95, 1.06, 0.94],
      idleRpm: 890,
      redlineRpm: 6850,
      pulseWidthMs: 5.4,
      pulseBrightness: 0.74,
      subWeight: 0.56,
      bodyFreq: 126,
      bodyQ: 1.75,
      exhaustDelayL: 0.0055,
      exhaustDelayR: 0.0058,
      exhaustFb: 0.60,
      exhaustDamp: 0.48,
      drive: 2.85,
      asym: 0.24,
      intakeGain: 0.38,
      intakeFreq: 540,
      intakeQ: 1.3,
      valvetrainGain: 0.10,
      dieselKnock: 0,
      rotaryMix: 0,
      twoStrokeMiss: 0,
      turboGain: 0,
      turboBaseHz: 2400,
      turboSpanHz: 5000,
      whineGain: 0.04,
      whineBaseHz: 360,
      whineSpanHz: 1150,
      cabinLowpass: 1180,
      cabinResFreq: 172,
      cabinResGain: 0.40,
      cabinAtten: 0.70,
      outGain: 1.00,
      lopeAmt: 0.052,
      lopeRate: 5.9,
      crankFreq: 162
    }
  },

  /* 9. Tesla Model S — Superauto eléctrico dual-motor + inversor PWM + regenerativo */
  tesla_ev: {
    id: 'tesla_ev',
    name: 'Tesla Model S (Eléctrico)',
    enclosed: true,
    vMax: 54,
    idleRpm: 0,
    redlineRpm: 14000,
    revLimitHz: 0,
    gears: [1.0],
    singleSpeed: true,
    shiftUpNorm: 1,
    shiftDownNorm: 0,
    shiftDur: 0,
    rpmRiseRate: 14,
    rpmFallRate: 10,
    hasTurbo: false,
    turboSpoolRate: 0,
    bovType: 'none',
    bovGain: 0,
    overrunPopProb: 0,
    overrunPopPitch: 1,
    overrunPopGain: 0,
    shiftPopProb: 0,
    crankDur: 0.30,
    crankBarkRpm: 0,
    horn: { kind: 'dual', f1: 438, f2: 550, wave: 'sawtooth', cut: 1700, gain: 0.14, dur: 0.30 },
    skid: { f1: 2040, f2: 2780, q: 5.8, gain: 0.24 },
    tireGain: 0.16,
    windGain: 0.13,
    dsp: {
      mode: 'electric',
      idleRpm: 0,
      redlineRpm: 14000,
      evBaseHz: 105,
      evSpanHz: 790,
      evPwmHz: 2350,
      cabinLowpass: 1450,
      cabinResFreq: 150,
      cabinResGain: 0.12,
      cabinAtten: 0.56,
      outGain: 0.72
    }
  },

  /* 10. Vespa Scooter — Monocilíndrico 2 tiempos con transmisión CVT continua */
  vespa_2t: {
    id: 'vespa_2t',
    name: 'Vespa Scooter (2T CVT)',
    enclosed: false,
    vMax: 40,
    idleRpm: 1650,
    redlineRpm: 8800,
    revLimitHz: 18.0,
    gears: [1.0],
    cvt: true,
    shiftUpNorm: 1,
    shiftDownNorm: 0,
    shiftDur: 0,
    rpmRiseRate: 11.0,
    rpmFallRate: 6.2,
    hasTurbo: false,
    turboSpoolRate: 0,
    bovType: 'none',
    bovGain: 0,
    overrunPopProb: 0.14,
    overrunPopPitch: 1.55,
    overrunPopGain: 0.16,
    shiftPopProb: 0,
    crankDur: 0.36,
    crankBarkRpm: 3100,
    horn: { kind: 'single', f1: 555, f2: 1110, wave: 'sawtooth', cut: 2400, gain: 0.13, dur: 0.25 },
    skid: { f1: 2250, f2: 3150, q: 6.8, gain: 0.19 },
    tireGain: 0.10,
    windGain: 0.18,
    dsp: {
      mode: 'twostroke',
      cycleDeg: 360,
      firingAngles: [0],
      bankAssign: [0],
      cylVar: [1.0],
      idleRpm: 1650,
      redlineRpm: 8800,
      pulseWidthMs: 3.1,
      pulseBrightness: 0.85,
      subWeight: 0.22,
      bodyFreq: 215,
      bodyQ: 2.1,
      exhaustDelayL: 0.0029,
      exhaustDelayR: 0.0031,
      exhaustFb: 0.54,
      exhaustDamp: 0.58,
      drive: 2.5,
      asym: 0.24,
      intakeGain: 0.26,
      intakeFreq: 950,
      intakeQ: 1.7,
      valvetrainGain: 0.06,
      dieselKnock: 0,
      rotaryMix: 0,
      twoStrokeMiss: 0.24,
      turboGain: 0,
      turboBaseHz: 2400,
      turboSpanHz: 5000,
      whineGain: 0.06,
      whineBaseHz: 520,
      whineSpanHz: 1100,
      cabinLowpass: 9500,
      cabinResFreq: 220,
      cabinResGain: 0,
      cabinAtten: 1.0,
      outGain: 0.82,
      lopeAmt: 0.065,
      lopeRate: 9.2,
      crankFreq: 235
    }
  },

  /* 11. BMX — Bicicleta mecánica (cadena al pedalear + piñón libre freehub + timbre metálico) */
  bmx: {
    id: 'bmx',
    name: 'BMX',
    enclosed: false,
    isBike: true,
    vMax: 11,
    idleRpm: 0,
    redlineRpm: 1000,
    revLimitHz: 0,
    gears: [1.0],
    singleSpeed: true,
    shiftUpNorm: 1,
    shiftDownNorm: 0,
    shiftDur: 0,
    rpmRiseRate: 12,
    rpmFallRate: 12,
    hasTurbo: false,
    turboSpoolRate: 0,
    bovType: 'none',
    bovGain: 0,
    overrunPopProb: 0,
    overrunPopPitch: 1,
    overrunPopGain: 0,
    shiftPopProb: 0,
    crankDur: 0,
    crankBarkRpm: 0,
    horn: { kind: 'bell', f1: 2680, f2: 4020, gain: 0.16, dur: 0.42 },
    skid: { f1: 2450, f2: 3300, q: 4.5, gain: 0.12 },
    tireGain: 0.08,
    windGain: 0.15,
    dsp: {
      mode: 'bike',
      outGain: 0.95
    }
  },

  /* 12. Pickup Truck — V8 utilitario pesado de bajo régimen y torque grueso */
  pickup_v8: {
    id: 'pickup_v8',
    name: 'Pickup Truck V8',
    enclosed: true,
    vMax: 21,
    idleRpm: 620,
    redlineRpm: 4850,
    revLimitHz: 10.5,
    gears: [3.85, 2.38, 1.54, 1.08, 0.78],
    shiftUpNorm: 0.86,
    shiftDownNorm: 0.40,
    shiftDur: 0.21,
    rpmRiseRate: 6.4,
    rpmFallRate: 3.4,
    hasTurbo: false,
    turboSpoolRate: 0,
    bovType: 'none',
    bovGain: 0,
    overrunPopProb: 0.16,
    overrunPopPitch: 0.68,
    overrunPopGain: 0.22,
    shiftPopProb: 0.10,
    crankDur: 0.64,
    crankBarkRpm: 1750,
    horn: { kind: 'dual', f1: 288, f2: 364, wave: 'sawtooth', cut: 1320, gain: 0.18, dur: 0.42 },
    skid: { f1: 1480, f2: 2050, q: 4.4, gain: 0.24 },
    tireGain: 0.15,
    windGain: 0.11,
    dsp: {
      mode: 'ice',
      cycleDeg: 720,
      firingAngles: [0, 90, 180, 270, 360, 450, 540, 630],
      bankAssign: [0, 1, 0, 0, 1, 1, 0, 1],
      cylVar: [1.10, 0.90, 1.08, 0.94, 1.12, 0.88, 1.06, 0.92],
      idleRpm: 620,
      redlineRpm: 4850,
      pulseWidthMs: 8.4,
      pulseBrightness: 0.54,
      subWeight: 0.86,
      bodyFreq: 76,
      bodyQ: 1.55,
      exhaustDelayL: 0.0086,
      exhaustDelayR: 0.0094,
      exhaustFb: 0.50,
      exhaustDamp: 0.30,
      drive: 2.55,
      asym: 0.22,
      intakeGain: 0.34,
      intakeFreq: 350,
      intakeQ: 1.05,
      valvetrainGain: 0.11,
      dieselKnock: 0.12,
      dieselKnockFreq: 1650,
      rotaryMix: 0,
      twoStrokeMiss: 0,
      turboGain: 0,
      turboBaseHz: 1900,
      turboSpanHz: 3800,
      whineGain: 0.05,
      whineBaseHz: 260,
      whineSpanHz: 800,
      cabinLowpass: 840,
      cabinResFreq: 134,
      cabinResGain: 0.38,
      cabinAtten: 0.64,
      outGain: 1.02,
      lopeAmt: 0.068,
      lopeRate: 4.3,
      crankFreq: 108
    }
  },

  /* 13. Cutcsa 561 (Marcopolo Torino) — 6 cil turbodiésel urbano + caja ZF + frenos de aire */
  cutcsa_bus: {
    id: 'cutcsa_bus',
    name: 'Cutcsa 561 (Turbodiésel)',
    enclosed: true,
    vMax: 24,
    idleRpm: 610,
    redlineRpm: 2550,
    revLimitHz: 7.5,
    gears: [4.65, 2.98, 2.02, 1.44, 1.06, 0.82],
    shiftUpNorm: 0.84,
    shiftDownNorm: 0.42,
    shiftDur: 0.28,
    rpmRiseRate: 4.6,
    rpmFallRate: 2.8,
    hasTurbo: true,
    turboSpoolRate: 3.2,
    bovType: 'diesel_flutter',
    bovGain: 0.38,
    hasAirBrakes: true,
    overrunPopProb: 0,
    overrunPopPitch: 0.6,
    overrunPopGain: 0,
    shiftPopProb: 0,
    crankDur: 0.78,
    crankBarkRpm: 1180,
    horn: { kind: 'airhorn', f1: 164, f2: 207, wave: 'sawtooth', cut: 980, gain: 0.24, dur: 0.56 },
    skid: { f1: 1250, f2: 1780, q: 3.8, gain: 0.23 },
    tireGain: 0.16,
    windGain: 0.09,
    dsp: {
      mode: 'diesel',
      cycleDeg: 720,
      firingAngles: [0, 120, 240, 360, 480, 600],
      bankAssign: [0, 0, 1, 1, 0, 1],
      cylVar: [1.08, 0.94, 1.05, 0.95, 1.06, 0.92],
      idleRpm: 610,
      redlineRpm: 2550,
      pulseWidthMs: 11.5,
      pulseBrightness: 0.48,
      subWeight: 0.92,
      bodyFreq: 68,
      bodyQ: 1.5,
      exhaustDelayL: 0.0108,
      exhaustDelayR: 0.0114,
      exhaustFb: 0.44,
      exhaustDamp: 0.26,
      drive: 2.45,
      asym: 0.18,
      intakeGain: 0.26,
      intakeFreq: 290,
      intakeQ: 1.0,
      valvetrainGain: 0.15,
      dieselKnock: 0.95,
      dieselKnockFreq: 1850,
      rotaryMix: 0,
      twoStrokeMiss: 0,
      turboGain: 0.56,
      turboBaseHz: 1850,
      turboSpanHz: 5400,
      whineGain: 0.30,
      whineBaseHz: 240,
      whineSpanHz: 920,
      cabinLowpass: 920,
      cabinResFreq: 125,
      cabinResGain: 0.42,
      cabinAtten: 0.66,
      outGain: 1.08,
      lopeAmt: 0.045,
      lopeRate: 3.6,
      crankFreq: 86
    }
  }
};

/* ---------- Clasificador exacto de vehículo -> ID de perfil ---------- */
export function resolveVehicleProfileId(v) {
  if (!v) return 'rx7';
  if (v.bike) return 'bmx';
  switch (v.type) {
    case 'moto':     return 'vespa_2t';
    case 'bus':      return 'cutcsa_bus';
    case 'truck':    return 'pickup_v8';
    case 'yukon':    return 'brabus_g800';
    case 'lambo':    return 'amg_cle53';
    case 'bentley':  return 'bentley_w12';
    case 'rolls':    return 'rolls_v12';
    case 'saveiro':  return 'saveiro_g5';
    case 'electric': return 'tesla_ev';
    case 'patrol':   return 'patrol';
    case 'car': {
      const rt = GameState.runtime;
      if (v === rt.npcPeugeot || v.sport || (v.m && v.m.userData && v.m.userData.peuVariant === 'sport')) {
        return 'peugeot_wrx';
      }
      return 'rx7';
    }
    default:
      return 'rx7';
  }
}

export function getVehicleProfile(v) {
  return VEHICLE_PROFILES[resolveVehicleProfileId(v)] || VEHICLE_PROFILES.rx7;
}

/* ---------- Simulador de tren motriz, RPM, marchas, turbo y eventos ---------- */
class DrivetrainSim {
  constructor(profile) {
    this.p = profile;
    this.rpm = profile.idleRpm || 0;
    this.gear = 1; // -1 = R, 1..N = forward
    this.shiftT = 0;
    this.shiftCut = 0;
    this.load = 0.06;
    this.overrun = 0;
    this.turboBoost = 0;
    this.turboSpool = 0;
    this.cut = 0;
    this.revLimPhase = 0;
    this.crankT = 0;
    this.crankActive = 0;
    this.ignition = 'off'; // 'off' | 'cranking' | 'running' | 'stopping'
    this.stopT = 0;
    this.prevThrottle = 0;
    this.burbleT = 0;
    this.burbleCooldown = 0;
    this.brakeAccum = 0;
    this.wasBraking = false;
    this.airBrakeCd = 0;
    this.prevSpeed = 0;
    this.gearWhine = 0;
  }

  startIgnition(skipCrank = false) {
    const p = this.p;
    if (p.isBike) {
      this.ignition = 'running';
      this.crankActive = 0;
      return { started: false };
    }
    if (skipCrank || p.crankDur <= 0.02) {
      this.ignition = 'running';
      this.rpm = p.idleRpm;
      this.crankActive = 0;
      return { started: true, mode: p.dsp.mode };
    }
    this.ignition = 'cranking';
    this.crankT = p.crankDur;
    this.crankActive = 1;
    this.rpm = Math.min(340, Math.max(190, p.idleRpm * 0.34));
    this.stopT = 0;
    return { started: true, mode: p.dsp.mode };
  }

  stopIgnition() {
    if (this.p.isBike) {
      this.ignition = 'off';
      return false;
    }
    if (this.ignition === 'off' || this.ignition === 'stopping') return false;
    this.ignition = 'stopping';
    this.stopT = this.p.dsp.mode === 'electric' ? 0.25 : 0.42;
    this.crankActive = 0;
    return true;
  }

  step(dt, tel, callbacks) {
    const p = this.p;
    const sDt = cl(dt, 0.001, 0.05);
    const speedSigned = tel.speedSigned || 0;
    const absSpeed = Math.abs(speedSigned);
    const maxV = Math.max(4, tel.maxV || p.vMax || 35);
    const speedNorm = cl(absSpeed / maxV, 0, 1.38);
    const throttle = cl(tel.throttle || 0, 0, 1);
    const brake = cl(tel.brake || 0, 0, 1);
    const handbrake = !!tel.handbrake;
    const slip = cl(tel.slip || 0, 0, 1);
    const airborne = !!tel.airborne;
    const revBoost = tel.revBoost || 0;

    /* BMX: no tiene ignición ni caja de cambios */
    if (p.isBike) {
      this.load = throttle;
      this.overrun = brake;
      this.rpm = absSpeed * 55;
      this.gearWhine = 0;
      this.cut = 0;
      this.crankActive = 0;
      return { speedNorm };
    }

    /* Tesla EV: 1 marcha continua + regeneración al frenar/soltar */
    if (p.dsp.mode === 'electric') {
      if (this.ignition === 'cranking') {
        this.crankT -= sDt;
        this.crankActive = 0;
        if (this.crankT <= 0) this.ignition = 'running';
      } else if (this.ignition === 'stopping') {
        this.stopT -= sDt;
        if (this.stopT <= 0) this.ignition = 'off';
      }
      const targetLoad = this.ignition === 'running' ? throttle : 0;
      this.load += (targetLoad - this.load) * (1 - Math.exp(-12 * sDt));
      const decel = (this.prevSpeed - absSpeed) / sDt;
      const regenTarget = (absSpeed > 1.8 && (brake > 0.1 || (throttle < 0.08 && decel > 0.6)))
        ? cl(brake * 0.9 + cl(decel / 12, 0, 0.6), 0, 1) : 0;
      this.overrun += (regenTarget - this.overrun) * (1 - Math.exp(-8 * sDt));
      this.rpm = speedNorm * p.redlineRpm;
      this.prevSpeed = absSpeed;
      return { speedNorm };
    }

    /* Fase de arranque (burro -> encendido -> flare) */
    if (this.ignition === 'cranking') {
      this.crankT -= sDt;
      this.crankActive = 1;
      const prog = 1 - cl(this.crankT / Math.max(0.05, p.crankDur), 0, 1);
      this.rpm = 210 + prog * 180;
      this.load = 0.25;
      this.overrun = 0;
      this.cut = 0;
      if (this.crankT <= 0) {
        this.ignition = 'running';
        this.crankActive = 0;
        /* Flare de encendido característico al arrancar */
        this.rpm = p.crankBarkRpm || (p.idleRpm * 1.9);
        this.load = 0.55;
        callbacks?.onIgnitionCatch?.();
      }
      return { speedNorm };
    }

    /* Fase de apagado (caída de RPM con sacudida de compresión) */
    if (this.ignition === 'stopping') {
      this.stopT -= sDt;
      this.crankActive = 0;
      this.cut = 1;
      this.load *= Math.exp(-14 * sDt);
      this.turboBoost *= Math.exp(-10 * sDt);
      this.turboSpool *= Math.exp(-5 * sDt);
      this.rpm = Math.max(0, this.rpm * Math.exp(-7.5 * sDt) - 350 * sDt);
      if (this.stopT <= 0 || this.rpm < 45) {
        this.rpm = 0;
        this.ignition = 'off';
      }
      return { speedNorm };
    }

    if (this.ignition === 'off') {
      this.rpm = 0;
      this.load = 0;
      this.overrun = 0;
      this.turboBoost = 0;
      this.turboSpool = 0;
      this.cut = 0;
      this.crankActive = 0;
      return { speedNorm };
    }

    /* ---- Motor encendido ('running') ---- */
    const idle = p.idleRpm;
    const red = p.redlineRpm;
    const span = Math.max(500, red - idle);

    /* 1. Selección de marcha (CVT vs marchas discretas + reversa) */
    const reversing = speedSigned < -0.65;
    let targetRpm;

    if (p.cvt) {
      /* Vespa CVT: variador continuo que mantiene el motor alegre en banda de potencia */
      this.gear = reversing ? -1 : 1;
      const cvtBase = idle + span * Math.pow(cl(speedNorm, 0, 1.1), 0.72) * 0.78;
      const cvtThrLift = throttle * span * (0.28 + 0.16 * (1 - cl(speedNorm, 0, 1)));
      targetRpm = cl(cvtBase + cvtThrLift, idle, red * 1.01);
      if (handbrake && throttle > 0.25) {
        targetRpm = idle + span * (0.55 + 0.42 * throttle);
      }
    } else {
      const gears = p.gears;
      const numGears = gears.length;

      if (reversing) {
        this.gear = -1;
      } else if (this.gear < 1) {
        this.gear = 1;
      }

      /* Cálculo de RPM acoplado a la rueda en la marcha actual */
      const topRatio = gears[numGears - 1];
      const curRatio = this.gear === -1 ? gears[0] * 1.12 : gears[cl(this.gear - 1, 0, numGears - 1)];
      /* Velocidad tope en la marcha actual proporcional a topRatio / curRatio */
      const gearMaxV = maxV * (topRatio / curRatio) * (tel.overdrive ? 1.15 : 1.0);
      const wheelRatio = cl(absSpeed / Math.max(2.5, gearMaxV), 0, 1.12);
      const wheelRpm = idle + span * (0.12 + 0.88 * wheelRatio);

      /* Burnout / wheelspin / salto / acelerón NPC */
      const freeRev = (handbrake && throttle > 0.22 && absSpeed < 8)
        || (airborne && throttle > 0.18)
        || (slip > 0.24 && throttle > 0.35)
        || revBoost > 1;

      if (!reversing && this.shiftT <= 0 && !freeRev) {
        const rpmNormNow = (this.rpm - idle) / span;
        /* Subir marcha */
        const upThresh = p.shiftUpNorm - (1 - throttle) * 0.22;
        if (this.gear < numGears && rpmNormNow >= upThresh && throttle > 0.12 && absSpeed > 3.2) {
          this.gear++;
          this.shiftT = p.shiftDur;
          this.shiftCut = 1;
          /* Al subir marcha con turbo o escape deportivo: BOV / DSG pop */
          if (p.hasTurbo && this.turboBoost > 0.28 && p.bovGain > 0) {
            callbacks?.onBov?.(this.turboBoost);
          }
          if (throttle > 0.55 && Math.random() < (p.shiftPopProb || 0)) {
            callbacks?.onShiftPop?.(cl(0.55 + throttle * 0.45, 0.4, 1.0));
          }
        } else if (this.gear > 1) {
          /* Rebaje (downshift) */
          const downThresh = p.shiftDownNorm + (throttle > 0.75 ? 0.12 : 0) + (brake > 0.3 ? 0.08 : 0);
          if (rpmNormNow < downThresh || absSpeed < 2.2) {
            this.gear--;
            if (absSpeed > 6 && (brake > 0.2 || throttle < 0.15)) {
              /* Rev-match blip en rebaje */
              this.rpm = Math.min(red * 0.92, this.rpm + span * 0.16);
              if (Math.random() < (p.overrunPopProb || 0) * 0.75) {
                callbacks?.onOverrunPop?.(0.65);
              }
            }
          }
        }
      }

      /* Recalcular RPM objetivo tras posible cambio */
      const nextRatio = this.gear === -1 ? gears[0] * 1.12 : gears[cl(this.gear - 1, 0, numGears - 1)];
      const nextGearMaxV = maxV * (topRatio / nextRatio) * (tel.overdrive ? 1.15 : 1.0);
      const nextWheelRatio = cl(absSpeed / Math.max(2.5, nextGearMaxV), 0, 1.10);
      const coupledRpm = idle + span * (0.06 + 0.94 * nextWheelRatio);

      if (revBoost > 1) {
        /* Acelerón del Peugeot NPC */
        const revNorm = cl(revBoost / 34, 0, 1.04);
        targetRpm = idle + span * revNorm;
      } else if (handbrake && throttle > 0.22 && absSpeed < 8) {
        /* Burnout / acelerando frenado */
        targetRpm = idle + span * (0.35 + 0.67 * throttle);
      } else if (airborne && throttle > 0.18) {
        /* Ruedas en el aire: sube rápido al corte */
        targetRpm = idle + span * (0.45 + 0.58 * throttle);
      } else if (slip > 0.22 && throttle > 0.30) {
        /* Derrape patinando ruedas traseras */
        targetRpm = Math.min(red * 1.02, coupledRpm + span * slip * 0.38 * throttle);
      } else if (absSpeed < 1.0 && throttle > 0.1) {
        /* Patinamiento inicial de embrague al salir de cero */
        targetRpm = Math.max(coupledRpm, idle + span * (0.16 + 0.24 * throttle));
      } else {
        targetRpm = coupledRpm;
      }
    }

    /* 2. Temporizador de cambio de marcha */
    if (this.shiftT > 0) {
      this.shiftT = Math.max(0, this.shiftT - sDt);
      this.shiftCut = this.shiftT > p.shiftDur * 0.35 ? 1 : 0;
    } else {
      this.shiftCut = 0;
    }

    /* 3. Inercia realista de RPM (cigüeñal + volante) */
    const rising = targetRpm > this.rpm;
    const rate = this.shiftT > 0
      ? p.rpmFallRate * 1.9
      : (rising ? p.rpmRiseRate * (0.45 + 0.75 * throttle) : p.rpmFallRate * (0.75 + 0.5 * brake));
    this.rpm += (targetRpm - this.rpm) * (1 - Math.exp(-rate * sDt));
    this.rpm = cl(this.rpm, idle * 0.85, red * 1.025);

    /* 4. Corte de inyección (Rev limiter bounce al redline) */
    let limCut = 0;
    if (p.revLimitHz > 0 && this.rpm >= red * 0.975 && throttle > 0.35 && this.shiftT <= 0) {
      this.revLimPhase += p.revLimitHz * sDt;
      if (this.revLimPhase >= 1) {
        this.revLimPhase -= 1;
        /* Micro-rebote de RPM y petardeo ocasional en el corte */
        this.rpm -= span * 0.035;
        if (Math.random() < 0.42 && (p.overrunPopProb > 0.25 || p.id === 'saveiro_g5')) {
          callbacks?.onOverrunPop?.(0.78);
        }
      }
      limCut = this.revLimPhase < 0.46 ? 1 : 0;
    } else {
      this.revLimPhase = 0;
    }
    this.cut = Math.max(this.shiftCut, limCut);

    /* 5. Carga del motor (load) y retención / freno motor (overrun) */
    const effThr = this.shiftCut > 0.5 ? 0.04 : throttle;
    const rpmNorm = cl((this.rpm - idle) / span, 0, 1.1);
    const loadTarget = cl(0.06 + effThr * 0.94 + (slip * 0.2 * effThr), 0.04, 1.15);
    this.load += (loadTarget - this.load) * (1 - Math.exp(-11 * sDt));

    const liftedOff = this.prevThrottle > 0.38 && throttle < 0.14;
    if (liftedOff && rpmNorm > 0.38) {
      this.burbleT = rnd(0.55, 1.35);
      /* Soltar acelerador con presión de turbo -> Blow-Off Valve! */
      if (p.hasTurbo && this.turboBoost > 0.34 && p.bovGain > 0) {
        callbacks?.onBov?.(this.turboBoost);
      }
    }

    const overrunTarget = (throttle < 0.12 && rpmNorm > 0.22 && absSpeed > 3.5)
      ? cl((rpmNorm - 0.18) * 1.15, 0, 1) : 0;
    this.overrun += (overrunTarget - this.overrun) * (1 - Math.exp(-7 * sDt));

    /* 6. Overrun burbles / pops & bangs deportivos al soltar el gas */
    if (this.burbleT > 0) {
      this.burbleT -= sDt;
      this.burbleCooldown -= sDt;
      if (throttle > 0.25 || rpmNorm < 0.20) {
        this.burbleT = 0;
      } else if (this.burbleCooldown <= 0 && p.overrunPopProb > 0) {
        this.burbleCooldown = rnd(0.075, 0.22);
        if (Math.random() < p.overrunPopProb) {
          callbacks?.onOverrunPop?.(cl(0.35 + rpmNorm * 0.65, 0.3, 1.0));
        }
      }
    }

    /* 7. Dinámica del turbocompresor (spool + presión de boost) */
    if (p.hasTurbo) {
      const spoolTarget = cl(rpmNorm * (0.28 + 0.82 * effThr) * (1 - this.shiftCut * 0.35), 0, 1.15);
      const spRate = spoolTarget > this.turboSpool ? p.turboSpoolRate : p.turboSpoolRate * 0.72;
      this.turboSpool += (spoolTarget - this.turboSpool) * (1 - Math.exp(-spRate * sDt));
      const boostTarget = cl((this.turboSpool - 0.22) * 1.25 * effThr, 0, 1.1);
      this.turboBoost += (boostTarget - this.turboBoost) * (1 - Math.exp(-6.5 * sDt));
    } else {
      this.turboSpool = 0;
      this.turboBoost = 0;
    }

    /* 8. Whine de transmisión (caja recta WRX / ZF Cutcsa / marcha atrás en cualquier auto) */
    let whineTarget = 0;
    if (this.gear === -1 && absSpeed > 0.6) {
      whineTarget = cl(absSpeed / 10, 0.15, 1.0);
    } else if (p.dsp.whineGain > 0.08) {
      whineTarget = cl(speedNorm * (0.45 + 0.55 * effThr + 0.35 * this.overrun), 0, 1.1);
    }
    this.gearWhine += (whineTarget - this.gearWhine) * (1 - Math.exp(-9 * sDt));

    /* 9. Frenos de aire neumáticos del Cutcsa 561 ("psssshhh") */
    if (p.hasAirBrakes) {
      this.airBrakeCd = Math.max(0, this.airBrakeCd - sDt);
      const brakingHard = (brake > 0.35 || handbrake) && absSpeed > 1.2;
      if (brakingHard) {
        this.brakeAccum = Math.min(2.0, this.brakeAccum + sDt);
        this.wasBraking = true;
      } else if (this.wasBraking) {
        if ((this.brakeAccum > 0.32 || absSpeed < 1.2) && this.airBrakeCd <= 0) {
          callbacks?.onAirBrake?.(cl(0.45 + this.brakeAccum * 0.45, 0.45, 1.0));
          this.airBrakeCd = 1.6;
        }
        this.wasBraking = false;
        this.brakeAccum = 0;
      }
    }

    this.prevThrottle = throttle;
    this.prevSpeed = absSpeed;
    return { speedNorm };
  }
}

/* ---------- Fallback Web Audio si AudioWorklet no está disponible (ej. file://) ---------- */
class FallbackEngineVoice {
  constructor(ac, noiseBuf, dest, profile) {
    this.ac = ac;
    this.p = profile;
    const d = profile.dsp;

    this.o1 = ac.createOscillator();
    this.o2 = ac.createOscillator();
    this.o3 = ac.createOscillator();
    this.m1 = ac.createGain();
    this.m2 = ac.createGain();
    this.m3 = ac.createGain();
    this.ws = ac.createWaveShaper();
    this.lp = ac.createBiquadFilter();
    this.ns = ac.createBufferSource();
    this.nf = ac.createBiquadFilter();
    this.ng = ac.createGain();
    this.out = ac.createGain();

    const isEv = d.mode === 'electric';
    const isBike = d.mode === 'bike';
    this.o1.type = isEv ? 'sine' : 'sawtooth';
    this.o2.type = isEv ? 'triangle' : 'sawtooth';
    this.o3.type = isEv ? 'sine' : 'square';

    this.m1.gain.value = isBike ? 0 : 0.45;
    this.m2.gain.value = isBike ? 0 : 0.30;
    this.m3.gain.value = isBike ? 0 : (d.subWeight || 0.4) * 0.42;

    const curve = new Float32Array(256);
    const drv = d.drive || 2.0;
    for (let i = 0; i < 256; i++) {
      const x = (i / 127.5) - 1;
      curve[i] = Math.tanh(x * drv);
    }
    this.ws.curve = curve;
    this.lp.type = 'lowpass';
    this.lp.frequency.value = 900;
    this.lp.Q.value = 1.3;

    this.ns.buffer = noiseBuf;
    this.ns.loop = true;
    this.nf.type = 'bandpass';
    this.nf.frequency.value = isBike ? 3200 : 750;
    this.nf.Q.value = isBike ? 3.5 : 1.1;
    this.ng.gain.value = 0;

    this.out.gain.value = 0;

    this.o1.connect(this.m1); this.o2.connect(this.m2); this.o3.connect(this.m3);
    this.m1.connect(this.ws); this.m2.connect(this.ws); this.m3.connect(this.ws);
    this.ws.connect(this.lp); this.lp.connect(this.out);
    this.ns.connect(this.nf); this.nf.connect(this.ng); this.ng.connect(this.out);
    this.out.connect(dest);

    this.o1.start(); this.o2.start(); this.o3.start(); this.ns.start();
  }

  update(params, now) {
    const d = this.p.dsp;
    const rpm = Math.max(0, params.rpm);
    const load = cl(params.load, 0, 1.2);
    const spd = cl(params.speedNorm, 0, 1.3);
    const cab = cl(params.cabin, 0, 1);

    if (d.mode === 'bike') {
      const coast = spd > 0.03 && load < 0.08 ? spd : 0;
      this.nf.frequency.setTargetAtTime(2800 + spd * 1400, now, 0.04);
      this.ng.gain.setTargetAtTime((coast * 0.25 + load * spd * 0.14) * params.masterGain, now, 0.04);
      this.out.gain.setTargetAtTime(1, now, 0.03);
      return;
    }

    if (d.mode === 'electric') {
      const f = (d.evBaseHz || 110) + (d.evSpanHz || 760) * Math.pow(spd, 0.85) + load * 35;
      this.o1.frequency.setTargetAtTime(f, now, 0.04);
      this.o2.frequency.setTargetAtTime(f * 2.002, now, 0.04);
      this.o3.frequency.setTargetAtTime(f * 0.5, now, 0.04);
      this.lp.frequency.setTargetAtTime(3200 - cab * 1800, now, 0.05);
      this.out.gain.setTargetAtTime(params.masterGain * (0.14 + 0.55 * spd + 0.28 * load) * (d.outGain || 0.7), now, 0.04);
      return;
    }

    const cyl = (d.firingAngles && d.firingAngles.length) || 4;
    const firingHz = Math.max(20, (rpm / 60) * (d.cycleDeg === 360 ? 1 : 0.5) * cyl * 0.5);
    const cutMul = params.cut > 0.5 ? 0.25 : 1.0;
    this.o1.frequency.setTargetAtTime(firingHz, now, 0.03);
    this.o2.frequency.setTargetAtTime(firingHz * 1.007, now, 0.03);
    this.o3.frequency.setTargetAtTime(Math.max(18, firingHz * 0.5), now, 0.03);
    const lpCut = (420 + (rpm / Math.max(1500, this.p.redlineRpm)) * 2200 + load * 900) * (1 - cab * 0.55);
    this.lp.frequency.setTargetAtTime(cl(lpCut, 180, 7500), now, 0.04);
    this.nf.frequency.setTargetAtTime(550 + load * 1200, now, 0.04);
    this.ng.gain.setTargetAtTime(load * 0.09, now, 0.04);
    const vol = params.masterGain * (0.42 + 0.45 * load) * (d.outGain || 0.9) * cutMul * (1 - cab * (1 - (d.cabinAtten || 0.65)));
    this.out.gain.setTargetAtTime(rpm > 40 ? vol : 0, now, 0.035);
  }

  triggerPop() {}

  dispose(now) {
    try { this.out.gain.setTargetAtTime(0, now, 0.04); } catch (_) {}
    setTimeout(() => {
      for (const n of [this.o1, this.o2, this.o3, this.ns]) { try { n.stop(); } catch (_) {} }
      try { this.out.disconnect(); } catch (_) {}
    }, 350);
  }
}

/* ---------- Voz de motor (envuelve AudioWorklet o Fallback + cadena espacial 3D) ---------- */
class EngineVoice {
  constructor(ac, noiseBuf, destBus, profile, useWorklet) {
    this.ac = ac;
    this.p = profile;
    this.profileId = profile.id;
    this.sim = new DrivetrainSim(profile);
    this.useWorklet = useWorklet;

    /* Cadena espacial 3D: voz -> filtro de absorción de aire por distancia -> ganancia -> StereoPanner -> bus */
    this.distLp = ac.createBiquadFilter();
    this.distLp.type = 'lowpass';
    this.distLp.frequency.value = 18000;
    this.distLp.Q.value = 0.707;

    this.pan = ac.createStereoPanner ? ac.createStereoPanner() : null;
    if (this.pan) {
      this.distLp.connect(this.pan);
      this.pan.connect(destBus);
    } else {
      this.distLp.connect(destBus);
    }

    if (useWorklet) {
      try {
        this.worklet = new AudioWorkletNode(ac, 'vehicle-engine-processor', {
          numberOfInputs: 0,
          numberOfOutputs: 1,
          outputChannelCount: [1],
          processorOptions: { profile: profile.dsp }
        });
        this.worklet.connect(this.distLp);
        this.params = {
          rpm:        this.worklet.parameters.get('rpm'),
          load:       this.worklet.parameters.get('load'),
          overrun:    this.worklet.parameters.get('overrun'),
          turboBoost: this.worklet.parameters.get('turboBoost'),
          turboSpool: this.worklet.parameters.get('turboSpool'),
          cut:        this.worklet.parameters.get('cut'),
          crank:      this.worklet.parameters.get('crank'),
          cabin:      this.worklet.parameters.get('cabin'),
          speedNorm:  this.worklet.parameters.get('speedNorm'),
          gearWhine:  this.worklet.parameters.get('gearWhine'),
          masterGain: this.worklet.parameters.get('masterGain')
        };
      } catch (e) {
        console.warn('AudioWorkletNode fallback:', e);
        this.useWorklet = false;
      }
    }

    if (!this.useWorklet) {
      this.fallback = new FallbackEngineVoice(ac, noiseBuf, this.distLp, profile);
    }

    /* Estado de Doppler y ralentí exterior */
    this.prevDist = null;
    this.dopplerRatio = 1.0;
    this.exteriorIdleT = 0;
  }

  applyParams(rpm, load, overrun, turboBoost, turboSpool, cut, crank, cabin, speedNorm, gearWhine, masterGain, panVal, distCutoff, now) {
    if (this.useWorklet && this.params) {
      this.params.rpm.setTargetAtTime(rpm, now, 0.018);
      this.params.load.setTargetAtTime(load, now, 0.02);
      this.params.overrun.setTargetAtTime(overrun, now, 0.025);
      this.params.turboBoost.setTargetAtTime(turboBoost, now, 0.025);
      this.params.turboSpool.setTargetAtTime(turboSpool, now, 0.025);
      this.params.cut.setTargetAtTime(cut, now, 0.006);
      this.params.crank.setTargetAtTime(crank, now, 0.015);
      this.params.cabin.setTargetAtTime(cabin, now, 0.04);
      this.params.speedNorm.setTargetAtTime(speedNorm, now, 0.025);
      this.params.gearWhine.setTargetAtTime(gearWhine, now, 0.025);
      this.params.masterGain.setTargetAtTime(masterGain, now, 0.03);
    } else if (this.fallback) {
      this.fallback.update({ rpm, load, overrun, cut, crank, cabin, speedNorm, masterGain }, now);
    }
    this.distLp.frequency.setTargetAtTime(cl(distCutoff, 350, 18000), now, 0.05);
    if (this.pan) this.pan.pan.setTargetAtTime(cl(panVal, -1, 1), now, 0.045);
  }

  triggerWorkletPop(intensity, pitch) {
    if (this.useWorklet && this.worklet) {
      try { this.worklet.port.postMessage({ type: 'pop', intensity, pitch }); } catch (_) {}
    }
  }

  silence(now) {
    if (this.useWorklet && this.params) {
      this.params.masterGain.setTargetAtTime(0, now, 0.03);
    } else if (this.fallback) {
      this.fallback.out.gain.setTargetAtTime(0, now, 0.03);
    }
  }

  dispose(now) {
    const dlp = this.distLp;
    const pn = this.pan;
    if (this.useWorklet && this.worklet) {
      try { this.params.masterGain.setTargetAtTime(0, now, 0.035); } catch (_) {}
      const w = this.worklet;
      setTimeout(() => {
        try { w.disconnect(); } catch (_) {}
        try { dlp.disconnect(); } catch (_) {}
        try { if (pn) pn.disconnect(); } catch (_) {}
      }, 360);
    } else if (this.fallback) {
      this.fallback.dispose(now);
      setTimeout(() => {
        try { dlp.disconnect(); } catch (_) {}
        try { if (pn) pn.disconnect(); } catch (_) {}
      }, 380);
    }
  }
}

/* ---------- Gestor principal de Audio Vehicular ---------- */
export function createVehicleAudioManager() {
  let AC = null;
  let NBF = null;
  let BUS_VEH = null;
  let BUS_SFX = null;
  let workletReady = false;
  let workletLoading = false;

  const voices = new Map(); // vehObj -> EngineVoice
  let prevPlayerVeh = null;
  let exteriorIdleVeh = null;

  /* Nodos continuos del vehículo del jugador: rodadura + viento + derrape mejorado */
  let roadWind = null;
  let skidRig = null;

  function init(ac, noiseBuf, busSfx, busAmb) {
    AC = ac;
    NBF = noiseBuf;
    BUS_SFX = busSfx;
    /* Sub-bus vehicular dedicado conectado al mismo nivel que BUS_SFX para presencia equilibrada */
    BUS_VEH = AC.createGain();
    BUS_VEH.gain.value = 1.0;
    BUS_VEH.connect(busAmb || busSfx);

    if (AC.audioWorklet && !workletLoading && !workletReady) {
      workletLoading = true;
      AC.audioWorklet.addModule(WORKLET_URL).then(() => {
        workletReady = true;
        workletLoading = false;
        /* Actualizar voces fallback existentes a Worklet limpiamente */
        const now = AC.currentTime;
        for (const [veh, voice] of voices.entries()) {
          if (!voice.useWorklet) {
            const prevSim = voice.sim;
            voice.dispose(now);
            const upgraded = new EngineVoice(AC, NBF, BUS_VEH, voice.p, true);
            upgraded.sim = prevSim;
            voices.set(veh, upgraded);
          }
        }
      }).catch((err) => {
        workletLoading = false;
        console.warn('Vehicle AudioWorklet unavailable, using fallback DSP:', err);
      });
    }
  }

  /* ---------- SFX Vehiculares Únicos (BOV, Pop, Air-Brake, Ignition, Shutdown, Horns) ---------- */
  function playBov(profile, boost, pan = 0, distAtt = 1) {
    if (!AC || !NBF || !BUS_SFX || distAtt < 0.03) return;
    const t = AC.currentTime;
    const gain = (profile.bovGain || 0.35) * cl(boost, 0.25, 1.15) * distAtt * 0.36;
    if (gain < 0.004) return;

    const pn = AC.createStereoPanner ? AC.createStereoPanner() : null;
    const dest = pn || BUS_SFX;
    if (pn) { pn.pan.setValueAtTime(cl(pan, -1, 1), t); pn.connect(BUS_SFX); }

    if (profile.bovType === 'flutter' || profile.bovType === 'diesel_flutter') {
      /* Stutututu! Wastegate / compressor surge flutter realista */
      const pulses = profile.bovType === 'diesel_flutter' ? 3 : 4;
      const baseHz = profile.bovType === 'diesel_flutter' ? 2100 : 3400;
      const step = profile.bovType === 'diesel_flutter' ? 0.072 : 0.056;
      for (let i = 0; i < pulses; i++) {
        const at = t + i * step;
        const decay = Math.pow(0.68, i);
        const s = AC.createBufferSource();
        const bp = AC.createBiquadFilter();
        const g = AC.createGain();
        s.buffer = NBF; s.loop = true;
        bp.type = 'bandpass';
        bp.Q.value = 3.2;
        bp.frequency.setValueAtTime(baseHz * (1.12 - i * 0.14), at);
        bp.frequency.exponentialRampToValueAtTime(baseHz * 0.55, at + step * 0.9);
        g.gain.setValueAtTime(0.001, at);
        g.gain.linearRampToValueAtTime(gain * decay, at + 0.008);
        g.gain.exponentialRampToValueAtTime(0.001, at + step * 0.92);
        s.connect(bp); bp.connect(g); g.connect(dest);
        s.start(at); s.stop(at + step + 0.02);
      }
    } else if (profile.bovType === 'dsg') {
      /* AMG / DSG upshift crack-brap + descarga rápida de turbo */
      const s = AC.createBufferSource(), bp = AC.createBiquadFilter(), g = AC.createGain();
      s.buffer = NBF; s.loop = true;
      bp.type = 'bandpass'; bp.Q.value = 2.0;
      bp.frequency.setValueAtTime(4200, t);
      bp.frequency.exponentialRampToValueAtTime(1400, t + 0.14);
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(gain * 0.72, t + 0.012);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.15);
      s.connect(bp); bp.connect(g); g.connect(dest);
      s.start(t); s.stop(t + 0.18);
    } else {
      /* Válvula de alivio atmosférica clásica ("pssshhh") */
      const dur = 0.24;
      const s = AC.createBufferSource(), bp = AC.createBiquadFilter(), g = AC.createGain();
      s.buffer = NBF; s.loop = true;
      bp.type = 'bandpass'; bp.Q.value = 2.4;
      bp.frequency.setValueAtTime(4800, t);
      bp.frequency.exponentialRampToValueAtTime(1600, t + dur);
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(gain, t + 0.015);
      g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      s.connect(bp); bp.connect(g); g.connect(dest);
      s.start(t); s.stop(t + dur + 0.03);
    }
  }

  function playExhaustPop(profile, intensity, isShift, pan = 0, distAtt = 1, cabinAmt = 0) {
    if (!AC || !NBF || !BUS_SFX || distAtt < 0.03) return;
    const baseG = (profile.overrunPopGain || 0.3) * intensity * distAtt * (1 - cabinAmt * 0.42);
    if (baseG < 0.008) return;
    const t = AC.currentTime;
    const pitch = (profile.overrunPopPitch || 1.0) * rnd(0.86, 1.16);

    const pn = AC.createStereoPanner ? AC.createStereoPanner() : null;
    const dest = pn || BUS_SFX;
    if (pn) { pn.pan.setValueAtTime(cl(pan, -1, 1), t); pn.connect(BUS_SFX); }

    /* Cuerpo grave del petardeo en escape */
    const o = AC.createOscillator(), go = AC.createGain();
    o.type = 'triangle';
    o.frequency.setValueAtTime((isShift ? 195 : 155) * pitch, t);
    o.frequency.exponentialRampToValueAtTime(38, t + (isShift ? 0.065 : 0.085));
    go.gain.setValueAtTime(baseG * 0.48, t);
    go.gain.exponentialRampToValueAtTime(0.001, t + (isShift ? 0.07 : 0.095));
    o.connect(go); go.connect(dest);
    o.start(t); o.stop(t + 0.11);

    /* Chasquido seco del gas quemándose en el caño */
    const s = AC.createBufferSource(), f = AC.createBiquadFilter(), gn = AC.createGain();
    s.buffer = NBF; s.loop = true;
    f.type = 'bandpass'; f.Q.value = 1.1;
    f.frequency.setValueAtTime((isShift ? 1850 : 1280) * pitch * (1 - cabinAmt * 0.45), t);
    f.frequency.exponentialRampToValueAtTime(290, t + 0.085);
    gn.gain.setValueAtTime(baseG * 0.55, t);
    gn.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
    s.connect(f); f.connect(gn); gn.connect(dest);
    s.start(t); s.stop(t + 0.11);
  }

  function playAirBrakePurge(intensity = 0.8, pan = 0, distAtt = 1) {
    if (!AC || !NBF || !BUS_SFX || distAtt < 0.04) return;
    const t = AC.currentTime;
    const gAmt = 0.24 * cl(intensity, 0.3, 1.0) * distAtt;
    const dur = 0.34 + intensity * 0.22;

    const pn = AC.createStereoPanner ? AC.createStereoPanner() : null;
    const dest = pn || BUS_SFX;
    if (pn) { pn.pan.setValueAtTime(cl(pan, -1, 1), t); pn.connect(BUS_SFX); }

    /* Descarga de válvula neumática ("PSSSSSHH") */
    const s = AC.createBufferSource(), bp = AC.createBiquadFilter(), g = AC.createGain();
    s.buffer = NBF; s.loop = true;
    bp.type = 'bandpass'; bp.Q.value = 1.8;
    bp.frequency.setValueAtTime(4400, t);
    bp.frequency.exponentialRampToValueAtTime(1650, t + dur);
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(gAmt, t + 0.015);
    g.gain.setValueAtTime(gAmt * 0.85, t + dur * 0.55);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    s.connect(bp); bp.connect(g); g.connect(dest);
    s.start(t); s.stop(t + dur + 0.04);

    /* Golpe metálico seco de válvula cerrando */
    const o = AC.createOscillator(), go = AC.createGain();
    o.type = 'triangle';
    o.frequency.setValueAtTime(520, t + dur * 0.82);
    o.frequency.exponentialRampToValueAtTime(190, t + dur * 0.88);
    go.gain.setValueAtTime(0.08 * distAtt, t + dur * 0.82);
    go.gain.exponentialRampToValueAtTime(0.001, t + dur * 0.90);
    o.connect(go); go.connect(dest);
    o.start(t + dur * 0.82); o.stop(t + dur * 0.92);
  }

  function playElectricPowerTone(powerOn = true) {
    if (!AC || !BUS_SFX) return;
    const t = AC.currentTime;
    const notes = powerOn ? [523.25, 659.25, 1046.5] : [783.99, 523.25];
    notes.forEach((hz, idx) => {
      const at = t + idx * 0.075;
      const o = AC.createOscillator(), g = AC.createGain();
      o.type = 'sine';
      o.frequency.setValueAtTime(hz, at);
      g.gain.setValueAtTime(0.001, at);
      g.gain.linearRampToValueAtTime(0.075, at + 0.015);
      g.gain.exponentialRampToValueAtTime(0.001, at + 0.22);
      o.connect(g); g.connect(BUS_SFX);
      o.start(at); o.stop(at + 0.25);
    });
  }

  function playShutdownShudder(profile, pan = 0, distAtt = 1) {
    if (!AC || !NBF || !BUS_SFX || distAtt < 0.04 || profile.isBike) return;
    if (profile.dsp.mode === 'electric') {
      playElectricPowerTone(false);
      return;
    }
    const t = AC.currentTime;
    const heavy = profile.id === 'cutcsa_bus' || profile.id === 'pickup_v8' || profile.id === 'brabus_g800';
    const pn = AC.createStereoPanner ? AC.createStereoPanner() : null;
    const dest = pn || BUS_SFX;
    if (pn) { pn.pan.setValueAtTime(cl(pan, -1, 1), t); pn.connect(BUS_SFX); }

    /* Sacudida mecánica de compresión final + click de relé de contacto */
    const o = AC.createOscillator(), g = AC.createGain();
    o.type = 'triangle';
    o.frequency.setValueAtTime(heavy ? 74 : 105, t);
    o.frequency.exponentialRampToValueAtTime(24, t + (heavy ? 0.26 : 0.18));
    g.gain.setValueAtTime((heavy ? 0.22 : 0.14) * distAtt, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + (heavy ? 0.28 : 0.20));
    o.connect(g); g.connect(dest);
    o.start(t); o.stop(t + 0.30);

    const s = AC.createBufferSource(), f = AC.createBiquadFilter(), gs = AC.createGain();
    s.buffer = NBF; s.loop = true;
    f.type = 'lowpass'; f.frequency.setValueAtTime(heavy ? 320 : 480, t);
    gs.gain.setValueAtTime((heavy ? 0.16 : 0.09) * distAtt, t);
    gs.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
    s.connect(f); f.connect(gs); gs.connect(dest);
    s.start(t); s.stop(t + 0.21);
  }

  /* ---------- Bocina única por vehículo (los 13 vehículos) ---------- */
  function playHorn(veh) {
    if (!AC || !BUS_SFX) return;
    const v = veh || GameState.P.veh;
    const profile = getVehicleProfile(v);
    const h = profile.horn;
    if (!h) return;
    const t = AC.currentTime;

    /* 1. Timbre metálico de BMX ("dring-dring!") */
    if (h.kind === 'bell') {
      for (let hit = 0; hit < 2; hit++) {
        const at = t + hit * 0.13;
        for (const [freq, amp] of [[h.f1, 0.14], [h.f2, 0.07], [h.f1 * 2.41, 0.04]]) {
          const o = AC.createOscillator(), g = AC.createGain();
          o.type = 'sine';
          o.frequency.setValueAtTime(freq, at);
          g.gain.setValueAtTime(0.001, at);
          g.gain.linearRampToValueAtTime(amp, at + 0.004);
          g.gain.exponentialRampToValueAtTime(0.0008, at + 0.34);
          o.connect(g); g.connect(BUS_SFX);
          o.start(at); o.stop(at + 0.37);
        }
      }
      return;
    }

    /* 2. Bocina neumática de ómnibus Cutcsa 561 (aire + doble trompeta grave) */
    if (h.kind === 'airhorn') {
      const dur = h.dur;
      const lp = AC.createBiquadFilter();
      const g = AC.createGain();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(h.cut, t);
      lp.Q.value = 1.6;
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(h.gain, t + 0.032);
      g.gain.setValueAtTime(h.gain, t + dur - 0.08);
      g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      lp.connect(g); g.connect(BUS_SFX);
      for (const freq of [h.f1, h.f2, h.f1 * 2.005]) {
        const o = AC.createOscillator();
        o.type = 'sawtooth';
        o.frequency.setValueAtTime(freq * 0.96, t);
        o.frequency.linearRampToValueAtTime(freq, t + 0.045);
        o.connect(lp);
        o.start(t); o.stop(t + dur + 0.04);
      }
      if (NBF) {
        const ns = AC.createBufferSource(), bp = AC.createBiquadFilter(), ng = AC.createGain();
        ns.buffer = NBF; ns.loop = true;
        bp.type = 'bandpass'; bp.frequency.value = 1150; bp.Q.value = 1.2;
        ng.gain.setValueAtTime(0.05, t);
        ng.gain.exponentialRampToValueAtTime(0.001, t + dur);
        ns.connect(bp); bp.connect(ng); ng.connect(BUS_SFX);
        ns.start(t); ns.stop(t + dur + 0.03);
      }
      return;
    }

    /* 3. Bocinas duales / scooter / policiales */
    const dur = h.dur || 0.34;
    const lp = AC.createBiquadFilter();
    const g = AC.createGain();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(h.cut || 1750, t);
    lp.Q.value = h.kind === 'bullhorn' ? 2.4 : 1.15;

    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(h.gain || 0.15, t + 0.016);
    g.gain.setValueAtTime(h.gain || 0.15, t + dur - 0.045);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    lp.connect(g); g.connect(BUS_SFX);

    const freqs = h.kind === 'single' ? [h.f1] : [h.f1, h.f2];
    for (const freq of freqs) {
      const o = AC.createOscillator();
      o.type = h.wave || 'sawtooth';
      o.frequency.setValueAtTime(freq, t);
      o.connect(lp);
      o.start(t); o.stop(t + dur + 0.03);
    }
  }

  /* ---------- Rodadura de neumáticos + viento aerodinámico + goma pinchada ---------- */
  function ensureRoadWind() {
    if (roadWind || !AC || !NBF || !BUS_VEH) return;
    /* Capa 1: Rodadura sobre asfalto */
    const sRoad = AC.createBufferSource();
    const lpRoad = AC.createBiquadFilter();
    const bpRoad = AC.createBiquadFilter();
    const gRoad = AC.createGain();
    sRoad.buffer = NBF; sRoad.loop = true;
    lpRoad.type = 'lowpass'; lpRoad.frequency.value = 340;
    bpRoad.type = 'peaking'; bpRoad.frequency.value = 180; bpRoad.Q.value = 1.2; bpRoad.gain.value = 4;
    gRoad.gain.value = 0;
    sRoad.connect(lpRoad); lpRoad.connect(bpRoad); bpRoad.connect(gRoad); gRoad.connect(BUS_VEH);
    sRoad.start();

    /* Capa 2: Viento aerodinámico */
    const sWind = AC.createBufferSource();
    const bpWind = AC.createBiquadFilter();
    const gWind = AC.createGain();
    sWind.buffer = NBF; sWind.loop = true;
    bpWind.type = 'bandpass'; bpWind.frequency.value = 620; bpWind.Q.value = 0.75;
    gWind.gain.value = 0;
    sWind.connect(bpWind); bpWind.connect(gWind); gWind.connect(BUS_VEH);
    sWind.start();

    roadWind = { lpRoad, gRoad, bpWind, gWind, flatPhase: 0 };
  }

  function updateRoadWind(v, profile, dt, cabinAmt, active) {
    if (!AC) return;
    const t = AC.currentTime;
    if (!active || !v || GameState.O.perf) {
      if (roadWind) {
        roadWind.gRoad.gain.setTargetAtTime(0, t, 0.06);
        roadWind.gWind.gain.setTargetAtTime(0, t, 0.06);
      }
      return;
    }
    ensureRoadWind();
    if (!roadWind) return;

    const spd = Math.hypot(v.vx || 0, v.vz || 0);
    const onGround = !v.airborne;
    const spdNorm = cl(spd / 38, 0, 1.4);

    /* Rodadura + golpeteo de goma pinchada si _flatCount > 0 */
    const flatCnt = v._flatCount || 0;
    let flatMod = 1.0;
    if (flatCnt > 0 && onGround && spd > 1.5) {
      roadWind.flatPhase = (roadWind.flatPhase + spd * 2.6 * dt) % (Math.PI * 2);
      flatMod = 1.0 + Math.max(0, Math.sin(roadWind.flatPhase)) * (0.75 + flatCnt * 0.35);
    }
    const roadGain = onGround && spd > 0.6
      ? cl(Math.pow(spdNorm, 0.9) * (profile.tireGain || 0.12) * flatMod * (1 - cabinAmt * 0.35), 0, 0.32)
      : 0;
    roadWind.lpRoad.frequency.setTargetAtTime(cl((220 + spdNorm * 680) * (1 - cabinAmt * 0.32), 140, 1400), t, 0.06);
    roadWind.gRoad.gain.setTargetAtTime(roadGain, t, 0.06);

    /* Viento aerodinámico (entra fuerte a velocidades altas o en moto/BMX) */
    const windSpd = cl((spd - 8) / 36, 0, 1.3);
    const windGain = windSpd > 0
      ? cl(windSpd * windSpd * (profile.windGain || 0.10) * (1 - cabinAmt * 0.55), 0, 0.24)
      : 0;
    roadWind.bpWind.frequency.setTargetAtTime(420 + windSpd * 1100, t, 0.07);
    roadWind.gWind.gain.setTargetAtTime(windGain, t, 0.07);
  }

  /* ---------- Chirrido de derrape diferenciado por vehículo ---------- */
  function ensureSkidRig() {
    if (skidRig || !AC || !NBF || !BUS_SFX) return;
    const s = AC.createBufferSource();
    const bp1 = AC.createBiquadFilter();
    const bp2 = AC.createBiquadFilter();
    const g1 = AC.createGain();
    const g2 = AC.createGain();
    const out = AC.createGain();
    s.buffer = NBF; s.loop = true;
    bp1.type = 'bandpass'; bp1.frequency.value = 1950; bp1.Q.value = 5.5;
    bp2.type = 'bandpass'; bp2.frequency.value = 2650; bp2.Q.value = 7.0;
    g1.gain.value = 0.72;
    g2.gain.value = 0.38;
    out.gain.value = 0;
    s.connect(bp1); bp1.connect(g1); g1.connect(out);
    s.connect(bp2); bp2.connect(g2); g2.connect(out);
    out.connect(BUS_SFX);
    s.start();
    skidRig = { bp1, bp2, out };
  }

  function updateSkid(intensity, veh) {
    if (!AC) return;
    const { G, P, input } = GameState;
    const val = (!G.paused && Number.isFinite(intensity)) ? cl(intensity, 0, 1) : 0;
    if (val <= 0.02) {
      if (skidRig) skidRig.out.gain.setTargetAtTime(0, AC.currentTime, 0.04);
      return;
    }
    ensureSkidRig();
    if (!skidRig) return;
    const profile = getVehicleProfile(veh || P.veh);
    const sk = profile.skid || { f1: 1950, f2: 2650, q: 5.5, gain: 0.24 };
    const t = AC.currentTime;
    const wob = Math.sin(t * 27) * 45 + Math.sin(t * 11) * 28;
    const cabAtt = (profile.enclosed && input.fp) ? 0.68 : 1.0;
    skidRig.bp1.frequency.setTargetAtTime(cl(sk.f1 + val * 380 + wob, 900, 3800), t, 0.035);
    skidRig.bp1.Q.setTargetAtTime(sk.q, t, 0.05);
    skidRig.bp2.frequency.setTargetAtTime(cl(sk.f2 + val * 440 - wob * 0.7, 1200, 4400), t, 0.035);
    skidRig.out.gain.setTargetAtTime(val * sk.gain * cabAtt, t, 0.035);
  }

  /* ---------- Helper para calcular cabinAmt y puerta abierta ---------- */
  function computeCabinFactor(v, profile, isPlayerDriving) {
    if (!profile.enclosed) return 0;
    if (!isPlayerDriving) return 0; // escuchándolo desde afuera siempre es exterior puro
    const doorOpen = v.doors ? Math.max(v.doors.fl?.open || 0, v.doors.fr?.open || 0) : 0;
    if (GameState.input.fp) {
      /* Primera persona: cabina aislada; abrir la puerta abre el sonido exterior */
      return cl(1.0 - doorOpen * 0.72, 0.15, 1.0);
    }
    /* Tercera persona: escape protagonista con leve cuerpo */
    return 0.12;
  }

  /* ---------- Helper de gestión de voces ---------- */
  function getOrCreateVoice(v, forcedProfileId = null) {
    const pid = forcedProfileId || resolveVehicleProfileId(v);
    let voice = voices.get(v);
    if (voice && voice.profileId === pid) return voice;
    if (voice) {
      voice.dispose(AC.currentTime);
      voices.delete(v);
    }
    const profile = VEHICLE_PROFILES[pid] || VEHICLE_PROFILES.rx7;
    voice = new EngineVoice(AC, NBF, BUS_VEH, profile, workletReady);
    voices.set(v, voice);
    return voice;
  }

  /* ---------- Tick continuo de gameplay (llamado cada frame desde audio.js) ---------- */
  function update(dt, menuVisible) {
    if (!AC || !BUS_VEH) return;
    const { G, P, SEAT, input, world, runtime, O } = GameState;
    const now = AC.currentTime;

    if (G.paused || menuVisible) {
      silenceAll();
      return;
    }

    const v = P.veh;
    const want = new Set();

    /* 1. Detectar subida / bajada del jugador */
    if (v !== prevPlayerVeh) {
      if (prevPlayerVeh && !prevPlayerVeh.bike && !prevPlayerVeh.destroyed) {
        /* Dejar el vehículo anterior regulando unos segundos afuera en 3D */
        const oldVoice = voices.get(prevPlayerVeh);
        if (oldVoice && oldVoice.sim.ignition === 'running') {
          exteriorIdleVeh = prevPlayerVeh;
          oldVoice.exteriorIdleT = 5.5;
        }
      }
      prevPlayerVeh = v;
      if (v) {
        if (v === exteriorIdleVeh) exteriorIdleVeh = null;
        const voice = getOrCreateVoice(v);
        if (voice.sim.ignition === 'off' || voice.sim.ignition === 'stopping') {
          const res = voice.sim.startIgnition(false);
          if (res.started && res.mode === 'electric') {
            playElectricPowerTone(true);
          }
        }
      }
    }

    /* 2. Vehículo del jugador */
    let activeRoadVeh = null;
    let activeRoadProfile = null;
    let activeRoadCabin = 0;

    if (v && !SEAT.on && !v.destroyed) {
      want.add(v);
      const voice = getOrCreateVoice(v);
      const profile = voice.p;
      const keys = input.keys;
      const ky = (keys.KeyW || keys.ArrowUp ? 1 : 0) - (keys.KeyS || keys.ArrowDown ? 1 : 0);
      const rawThr = v._throttle != null ? v._throttle : (Math.abs(ky) > Math.abs(input.jy) ? ky : -input.jy);
      const throttle = v.wl > 0 ? 1 : cl(Math.abs(rawThr), 0, 1);
      const brake = v._brake != null ? v._brake : (rawThr < -0.15 && (v.v || 0) > 1.0 ? 1 : 0);
      const handbrake = !!(v._hb || input.handbrake || keys.Space);
      const cabinAmt = computeCabinFactor(v, profile, true);

      const res = voice.sim.step(dt, {
        speedSigned: v.v || 0,
        maxV: v._mxs || profile.vMax,
        throttle,
        brake,
        handbrake,
        slip: v._slip || 0,
        airborne: !!v.airborne,
        overdrive: !!v.overdrive
      }, {
        onBov: (boost) => playBov(profile, boost, 0, 1.0),
        onShiftPop: (inten) => {
          voice.triggerWorkletPop(inten, profile.overrunPopPitch);
          playExhaustPop(profile, inten, true, 0, 1.0, cabinAmt);
        },
        onOverrunPop: (inten) => {
          voice.triggerWorkletPop(inten * 0.8, profile.overrunPopPitch);
          playExhaustPop(profile, inten, false, 0, 1.0, cabinAmt);
        },
        onAirBrake: (inten) => playAirBrakePurge(inten, 0, 1.0)
      });

      /* Volumen equilibrado con radio y dinámica de 1ra persona */
      const baseVol = profile.isBike ? 0.34 : 0.38;
      voice.applyParams(
        voice.sim.rpm,
        voice.sim.load,
        voice.sim.overrun,
        voice.sim.turboBoost,
        voice.sim.turboSpool,
        voice.sim.cut,
        voice.sim.crankActive,
        cabinAmt,
        res.speedNorm,
        voice.sim.gearWhine,
        baseVol,
        0,
        18000,
        now
      );
      activeRoadVeh = v;
      activeRoadProfile = profile;
      activeRoadCabin = cabinAmt;
    }

    updateRoadWind(activeRoadVeh, activeRoadProfile, dt, activeRoadCabin, !!activeRoadVeh);

    /* 3. Vehículo recién abandonado: ralentí exterior 3D breve antes de apagarse */
    if (exteriorIdleVeh && exteriorIdleVeh !== v && G.inside < 0 && !exteriorIdleVeh.destroyed) {
      const ev = exteriorIdleVeh;
      const voice = voices.get(ev);
      if (voice) {
        const dx = ev.x - P.x, dz = ev.z - P.z;
        const d = Math.hypot(dx, dz);
        voice.exteriorIdleT -= dt;

        if (voice.exteriorIdleT <= 0 && voice.sim.ignition === 'running') {
          const rx = -Math.cos(input.camYaw), rz = Math.sin(input.camYaw);
          const pan = cl((dx * rx + dz * rz) / Math.max(8, d), -1, 1);
          const att = Math.pow(cl(1 - d / 55, 0, 1), 1.6);
          voice.sim.stopIgnition();
          playShutdownShudder(voice.p, pan, att);
        }

        if (voice.sim.ignition !== 'off' && d < 65) {
          want.add(ev);
          const rx = -Math.cos(input.camYaw), rz = Math.sin(input.camYaw);
          const pan = cl((dx * rx + dz * rz) / Math.max(7, d), -1, 1);
          const k = cl(1 - d / 65, 0, 1);
          const att = k * k * 0.30;
          const res = voice.sim.step(dt, {
            speedSigned: ev.v || 0,
            maxV: voice.p.vMax,
            throttle: 0,
            brake: 0
          }, null);
          voice.applyParams(
            voice.sim.rpm, voice.sim.load, voice.sim.overrun,
            voice.sim.turboBoost, voice.sim.turboSpool, voice.sim.cut,
            0, 0, res.speedNorm, 0, att, pan, 1400 + k * 14000, now
          );
        } else {
          exteriorIdleVeh = null;
        }
      } else {
        exteriorIdleVeh = null;
      }
    }

    /* 4. Vehículos NPC espacializados en 3D con perfil real + efecto Doppler */
    if (G.inside < 0) {
      const rx = -Math.cos(input.camYaw), rz = Math.sin(input.camYaw);
      const npcCandidates = [];

      /* Peugeot 208 WRX del NPC (prioridad alta) */
      const peu = runtime.npcPeugeot;
      if (peu && !peu.destroyed && peu !== v) {
        const d = Math.hypot(peu.x - P.x, peu.z - P.z);
        const revSp = peu._revBoost || 0;
        const spd = Math.hypot(peu.vx || 0, peu.vz || 0);
        if (d < 105 && (spd > 0.4 || revSp > 0.5)) {
          npcCandidates.push({
            obj: peu,
            pid: 'peugeot_wrx',
            d,
            maxD: 105,
            spdSigned: peu.v || spd,
            thr: revSp > 1 ? 1.0 : (peu._sprintMode ? 0.94 : cl(spd / 20 + 0.18, 0.12, 0.78)),
            revBoost: revSp,
            volScale: revSp > 1 ? 0.42 : (peu._sprintMode ? 0.34 : 0.28)
          });
        }
      }

      /* Patrulleros policiales cercanos */
      const cops = world.cops || [];
      for (let i = 0; i < cops.length; i++) {
        const c = cops[i];
        if (!c || c === v) continue;
        const d = Math.hypot(c.x - P.x, c.z - P.z);
        const spd = Math.hypot(c.vx || 0, c.vz || 0);
        if (d < 95 && spd > 0.7) {
          npcCandidates.push({
            obj: c,
            pid: 'patrol',
            d,
            maxD: 95,
            spdSigned: c.v || spd,
            thr: cl(spd / 24 + 0.22, 0.2, 0.95),
            revBoost: 0,
            volScale: 0.27
          });
        }
      }

      /* BMX del NPC en la Explanada */
      const bmxNpc = runtime.npcBmx;
      if (bmxNpc && bmxNpc !== v) {
        const d = Math.hypot(bmxNpc.x - P.x, bmxNpc.z - P.z);
        const spd = Math.hypot(bmxNpc.vx || 0, bmxNpc.vz || 0);
        if (d < 32 && spd > 0.5) {
          npcCandidates.push({
            obj: bmxNpc,
            pid: 'bmx',
            d,
            maxD: 32,
            spdSigned: spd,
            thr: (bmxNpc._ai && bmxNpc._ai.pedaling) ? 0.65 : 0.0,
            revBoost: 0,
            volScale: 0.26
          });
        }
      }

      /* Ordenar por cercanía y limitar según modo Rendimiento (O.perf) */
      npcCandidates.sort((a, b) => a.d - b.d);
      const maxNpcVoices = O.perf ? 1 : 3;

      for (let i = 0; i < Math.min(npcCandidates.length, maxNpcVoices); i++) {
        const item = npcCandidates[i];
        const o = item.obj;
        want.add(o);
        const voice = getOrCreateVoice(o, item.pid);
        if (voice.sim.ignition === 'off' || voice.sim.ignition === 'stopping') {
          voice.sim.startIgnition(true);
        }

        const dx = o.x - P.x, dz = o.z - P.z;
        const d = Math.max(0.5, item.d);
        const pan = cl((dx * rx + dz * rz) / Math.max(9, d), -1, 1);
        const k = cl(1 - d / item.maxD, 0, 1);
        const att = k * k * item.volScale;

        /* Cálculo físico de Doppler suavizado */
        if (voice.prevDist != null && dt > 0.001) {
          const vRadial = cl((d - voice.prevDist) / dt, -55, 55);
          const rawDoppler = cl(SPEED_OF_SOUND / (SPEED_OF_SOUND + vRadial), 0.78, 1.28);
          voice.dopplerRatio += (rawDoppler - voice.dopplerRatio) * (1 - Math.exp(-8 * dt));
        }
        voice.prevDist = d;

        const res = voice.sim.step(dt, {
          speedSigned: item.spdSigned,
          maxV: voice.p.vMax,
          throttle: item.thr,
          brake: 0,
          revBoost: item.revBoost
        }, {
          onBov: (boost) => { if (!O.perf) playBov(voice.p, boost, pan, k * k); },
          onShiftPop: (inten) => {
            if (!O.perf) {
              voice.triggerWorkletPop(inten, voice.p.overrunPopPitch);
              playExhaustPop(voice.p, inten * 0.85, true, pan, k * k, 0);
            }
          },
          onOverrunPop: (inten) => {
            if (!O.perf) playExhaustPop(voice.p, inten * 0.75, false, pan, k * k, 0);
          }
        });

        voice.applyParams(
          voice.sim.rpm * voice.dopplerRatio,
          voice.sim.load,
          voice.sim.overrun,
          voice.sim.turboBoost,
          voice.sim.turboSpool,
          voice.sim.cut,
          0,
          0,
          res.speedNorm * voice.dopplerRatio,
          voice.sim.gearWhine,
          att,
          pan,
          900 + k * 14500,
          now
        );
      }
    }

    /* 5. Liberar voces que ya no se necesitan */
    for (const [obj, voice] of voices.entries()) {
      if (!want.has(obj)) {
        voice.dispose(now);
        voices.delete(obj);
      }
    }
  }

  function silenceAll() {
    if (!AC) return;
    const now = AC.currentTime;
    for (const voice of voices.values()) voice.silence(now);
    if (roadWind) {
      roadWind.gRoad.gain.setTargetAtTime(0, now, 0.04);
      roadWind.gWind.gain.setTargetAtTime(0, now, 0.04);
    }
    if (skidRig) skidRig.out.gain.setTargetAtTime(0, now, 0.04);
  }

  function reset() {
    prevPlayerVeh = null;
    exteriorIdleVeh = null;
    if (AC) {
      const now = AC.currentTime;
      for (const voice of voices.values()) voice.dispose(now);
    }
    voices.clear();
    silenceAll();
  }

  return {
    init,
    update,
    silenceAll,
    reset,
    playHorn,
    updateSkid,
    getProfile: getVehicleProfile,
    resolveProfileId: resolveVehicleProfileId
  };
}
