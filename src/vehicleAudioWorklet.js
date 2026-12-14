/* ===== src/vehicleAudioWorklet.js — Sintetizador DSP físico de combustión y mecánica vehicular (AudioWorklet) ===== */

const TWO_PI = Math.PI * 2;

/* Generador PRNG xorshift32 sin alocaciones */
function nextRand(state) {
  let x = state[0] | 0;
  x ^= x << 13;
  x ^= x >>> 17;
  x ^= x << 5;
  state[0] = x;
  return (x >>> 0) / 4294967296;
}

function clamp(v, a, b) {
  return v < a ? a : v > b ? b : v;
}

/* Resonador waveguide / tubo de escape (comb filter con amortiguación pasa-bajos) */
class ExhaustPipe {
  constructor(maxSamples) {
    this.buf = new Float32Array(maxSamples);
    this.mask = maxSamples - 1;
    this.writeIdx = 0;
    this.lpState = 0;
  }

  process(input, delaySamples, feedback, damp) {
    const buf = this.buf;
    const mask = this.mask;
    const d = clamp(delaySamples, 2, mask - 2);
    const readPos = this.writeIdx - d;
    const i0 = Math.floor(readPos);
    const frac = readPos - i0;
    const idx0 = i0 & mask;
    const idx1 = (i0 + 1) & mask;
    const delayed = buf[idx0] + (buf[idx1] - buf[idx0]) * frac;

    /* Amortiguación térmica/acústica dentro del tubo */
    this.lpState += (delayed - this.lpState) * damp;
    const out = input + this.lpState * feedback;
    buf[this.writeIdx] = out;
    this.writeIdx = (this.writeIdx + 1) & mask;
    return out;
  }
}

/* Filtro SVF (State-Variable Filter) estable para formantes, cabina, inducción y golpeteo diésel */
class SVFilter {
  constructor() {
    this.ic1eq = 0;
    this.ic2eq = 0;
  }

  step(v0, freq, q, sr) {
    const f = clamp(freq, 22, sr * 0.44);
    const g = Math.tan(Math.PI * f / sr);
    const k = 1 / Math.max(0.35, q);
    const a1 = 1 / (1 + g * (g + k));
    const a2 = g * a1;
    const a3 = g * a2;
    const v3 = v0 - this.ic2eq;
    const v1 = a1 * this.ic1eq + a2 * v3;
    const v2 = this.ic2eq + a2 * this.ic1eq + a3 * v3;
    this.ic1eq = 2 * v1 - this.ic1eq;
    this.ic2eq = 2 * v2 - this.ic2eq;
    return { lp: v2, bp: v1, hp: v0 - k * v1 - v2 };
  }
}

class VehicleEngineProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: 'rpm',        defaultValue: 850,  minValue: 0,    maxValue: 14000, automationRate: 'k-rate' },
      { name: 'load',       defaultValue: 0.08, minValue: 0,    maxValue: 1.5,   automationRate: 'k-rate' },
      { name: 'overrun',    defaultValue: 0,    minValue: 0,    maxValue: 1,     automationRate: 'k-rate' },
      { name: 'turboBoost', defaultValue: 0,    minValue: 0,    maxValue: 1.5,   automationRate: 'k-rate' },
      { name: 'turboSpool', defaultValue: 0,    minValue: 0,    maxValue: 1.5,   automationRate: 'k-rate' },
      { name: 'cut',        defaultValue: 0,    minValue: 0,    maxValue: 1,     automationRate: 'k-rate' },
      { name: 'crank',      defaultValue: 0,    minValue: 0,    maxValue: 1,     automationRate: 'k-rate' },
      { name: 'cabin',      defaultValue: 0,    minValue: 0,    maxValue: 1,     automationRate: 'k-rate' },
      { name: 'speedNorm',  defaultValue: 0,    minValue: 0,    maxValue: 1.5,   automationRate: 'k-rate' },
      { name: 'gearWhine',  defaultValue: 0,    minValue: 0,    maxValue: 1.5,   automationRate: 'k-rate' },
      { name: 'masterGain', defaultValue: 0,    minValue: 0,    maxValue: 2.0,   automationRate: 'k-rate' }
    ];
  }

  constructor(options) {
    super();
    this.rng = new Uint32Array([((Math.random() * 0x7fffffff) | 0) ^ 0x5bd1e995 || 1234567]);

    /* Estado de configuración del perfil (actualizable vía port) */
    this.cfg = {
      mode: 'ice',
      cycleDeg: 720,
      firingAngles: [0, 180, 360, 540],
      bankAssign: [0, 1, 0, 1],
      cylVar: [1.0, 0.96, 1.04, 0.98],
      idleRpm: 800,
      redlineRpm: 7000,
      pulseWidthMs: 5.5,
      pulseBrightness: 0.55,
      subWeight: 0.45,
      bodyFreq: 110,
      bodyQ: 1.4,
      exhaustDelayL: 0.0052, // segundos (longitud física de múltiple/escape banco L)
      exhaustDelayR: 0.0059, // segundos (banco R — asimetría clave en V8/boxer/doble escape)
      exhaustFb: 0.48,
      exhaustDamp: 0.42,
      drive: 2.2,
      asym: 0.16,
      intakeGain: 0.28,
      intakeFreq: 520,
      intakeQ: 1.2,
      valvetrainGain: 0.08,
      dieselKnock: 0.0,
      dieselKnockFreq: 1950,
      rotaryMix: 0.0,
      twoStrokeMiss: 0.0,
      turboGain: 0.0,
      turboBaseHz: 2400,
      turboSpanHz: 5600,
      whineGain: 0.0,
      whineBaseHz: 340,
      whineSpanHz: 1400,
      cabinLowpass: 950,
      cabinResFreq: 165,
      cabinResGain: 0.35,
      cabinAtten: 0.65,
      outGain: 1.0,
      lopeAmt: 0.04,
      lopeRate: 5.5,
      crankFreq: 145,
      evBaseHz: 110,
      evSpanHz: 780,
      evPwmHz: 2400
    };

    /* Estado continuo de cigüeñal y osciladores */
    this.crankAngle = 0;
    this.lopePhase = 0;
    this.turboPhase = 0;
    this.turboPhase2 = 0;
    this.whinePhase = 0;
    this.crankPhase = 0;
    this.evPhase1 = 0;
    this.evPhase2 = 0;
    this.evPhase3 = 0;
    this.evPwmPhase = 0;
    this.bmxPawlPhase = 0;
    this.bmxChainPhase = 0;
    this.bmxPawlEnv = 0;
    this.bmxChainEnv = 0;

    /* Banco de 16 pulsos activos simultáneos (cero alocaciones por frame) */
    this.maxPulses = 16;
    this.pActive = new Uint8Array(this.maxPulses);
    this.pAge = new Float32Array(this.maxPulses);
    this.pDur = new Float32Array(this.maxPulses);
    this.pAmp = new Float32Array(this.maxPulses);
    this.pBank = new Uint8Array(this.maxPulses);
    this.pFreq = new Float32Array(this.maxPulses);
    this.pKnock = new Float32Array(this.maxPulses);
    this.pCursor = 0;

    /* Resonadores de escape (2048 muestras ≈ 42 ms @ 48 kHz) */
    this.pipeL = new ExhaustPipe(2048);
    this.pipeR = new ExhaustPipe(2048);

    /* Filtros de conformado acústico */
    this.bodyF = new SVFilter();
    this.intakeF = new SVFilter();
    this.knockF = new SVFilter();
    this.valveF = new SVFilter();
    this.turboNoiseF = new SVFilter();
    this.cabinLp = new SVFilter();
    this.cabinRes = new SVFilter();
    this.bmxClickF = new SVFilter();
    this.subLp = 0;
    this.pink0 = 0;
    this.pink1 = 0;
    this.pink2 = 0;
    this.dcPrevIn = 0;
    this.dcPrevOut = 0;

    /* Suavizado interno por muestra para evitar zipper noise */
    this.sRpm = 800;
    this.sLoad = 0.08;
    this.sOverrun = 0;
    this.sBoost = 0;
    this.sSpool = 0;
    this.sCut = 0;
    this.sCrank = 0;
    this.sCabin = 0;
    this.sSpeed = 0;
    this.sWhine = 0;
    this.sMaster = 0;
    this.burbleCooldown = 0;

    if (options && options.processorOptions && options.processorOptions.profile) {
      this._applyProfile(options.processorOptions.profile);
    }

    this.port.onmessage = (ev) => {
      const msg = ev.data;
      if (!msg) return;
      if (msg.type === 'config' && msg.profile) {
        this._applyProfile(msg.profile);
      } else if (msg.type === 'pop') {
        this._spawnExhaustPop(msg.intensity || 0.7, msg.pitch || 1.0);
      }
    };
  }

  _applyProfile(p) {
    Object.assign(this.cfg, p);
    if (!Array.isArray(this.cfg.firingAngles) || !this.cfg.firingAngles.length) {
      this.cfg.firingAngles = [0, 180, 360, 540];
    }
    const n = this.cfg.firingAngles.length;
    if (!Array.isArray(this.cfg.bankAssign) || this.cfg.bankAssign.length !== n) {
      this.cfg.bankAssign = new Array(n).fill(0).map((_, i) => i & 1);
    }
    if (!Array.isArray(this.cfg.cylVar) || this.cfg.cylVar.length !== n) {
      this.cfg.cylVar = new Array(n).fill(1);
    }
  }

  _whiteNoise() {
    return nextRand(this.rng) * 2 - 1;
  }

  _pinkNoise() {
    const w = this._whiteNoise();
    this.pink0 = 0.997 * this.pink0 + w * 0.029;
    this.pink1 = 0.985 * this.pink1 + w * 0.052;
    this.pink2 = 0.950 * this.pink2 + w * 0.095;
    return (this.pink0 + this.pink1 + this.pink2 + w * 0.14) * 1.4;
  }

  _triggerCylinder(cylIdx, rpm, load, overrun, cutAmt) {
    const cfg = this.cfg;
    const r = nextRand(this.rng);

    /* Corte de inyección / limitador / cambio: suprime combustión o genera petardeo crudo */
    if (cutAmt > 0.45) {
      if (r < 0.84) return;
    }

    /* Motores 2 tiempos (Vespa): característico "four-stroking" leve en ralentí */
    if (cfg.twoStrokeMiss > 0 && load < 0.22 && rpm < cfg.idleRpm * 1.7) {
      if (r < cfg.twoStrokeMiss) return;
    }

    const slot = this.pCursor;
    this.pCursor = (this.pCursor + 1) % this.maxPulses;

    const rpmNorm = clamp((rpm - cfg.idleRpm) / Math.max(800, cfg.redlineRpm - cfg.idleRpm), 0, 1.25);
    const cylV = cfg.cylVar[cylIdx] || 1.0;
    const jitter = 0.88 + nextRand(this.rng) * 0.24;

    /* Duración del pulso de presión: se estrecha al subir las RPM */
    const baseMs = cfg.pulseWidthMs * (1.0 - 0.52 * clamp(rpmNorm, 0, 1));
    const durSec = clamp(baseMs * 0.001, 0.0016, 0.018);

    const energy = (0.38 + 0.68 * clamp(load, 0, 1.2) + 0.16 * overrun) * cylV * jitter;
    const fundHz = clamp((rpm / 60) * (cfg.cycleDeg === 360 ? 1.0 : 0.5) * (cfg.firingAngles.length * 0.55 + 1.2), 38, 680);

    this.pActive[slot] = 1;
    this.pAge[slot] = 0;
    this.pDur[slot] = durSec;
    this.pAmp[slot] = energy;
    this.pBank[slot] = cfg.bankAssign[cylIdx] ? 1 : 0;
    this.pFreq[slot] = fundHz * (0.94 + nextRand(this.rng) * 0.12);
    this.pKnock[slot] = cfg.dieselKnock > 0
      ? cfg.dieselKnock * (0.65 + 0.55 * load + 0.35 * (1 - clamp(rpmNorm, 0, 1))) * jitter
      : 0;
  }

  _spawnExhaustPop(intensity, pitch) {
    const slot = this.pCursor;
    this.pCursor = (this.pCursor + 1) % this.maxPulses;
    this.pActive[slot] = 1;
    this.pAge[slot] = 0;
    this.pDur[slot] = 0.022 + nextRand(this.rng) * 0.018;
    this.pAmp[slot] = 1.65 * clamp(intensity, 0.2, 1.6);
    this.pBank[slot] = nextRand(this.rng) > 0.5 ? 1 : 0;
    this.pFreq[slot] = (140 + nextRand(this.rng) * 140) * pitch;
    this.pKnock[slot] = 0.85 * intensity;
  }

  _processElectric(out, n, sr) {
    const cfg = this.cfg;
    const invSr = 1 / sr;
    for (let i = 0; i < n; i++) {
      this._smoothParams();
      const mGain = this.sMaster;
      if (mGain < 0.0002) { out[i] = 0; continue; }

      const spd = clamp(this.sSpeed, 0, 1.3);
      const load = clamp(this.sLoad, 0, 1.2);
      const regen = clamp(this.sOverrun, 0, 1);

      /* Frecuencia fundamental del estator + armónicos de ranuras (3x y 6x) */
      const f1 = cfg.evBaseHz + cfg.evSpanHz * Math.pow(spd, 0.88) + load * 42 - regen * 28;
      const f2 = f1 * 2.003;
      const f3 = f1 * 3.0;
      const fPwm = cfg.evPwmHz + spd * 1850 + load * 600;

      this.evPhase1 = (this.evPhase1 + f1 * TWO_PI * invSr) % TWO_PI;
      this.evPhase2 = (this.evPhase2 + f2 * TWO_PI * invSr) % TWO_PI;
      this.evPhase3 = (this.evPhase3 + f3 * TWO_PI * invSr) % TWO_PI;
      this.evPwmPhase = (this.evPwmPhase + fPwm * TWO_PI * invSr) % TWO_PI;

      const s1 = Math.sin(this.evPhase1);
      const s2 = Math.sin(this.evPhase2);
      const s3 = Math.sin(this.evPhase3);
      /* Inversor SiC de alta frecuencia muy sutil modulado por torque y frenado regenerativo */
      const pwm = Math.sin(this.evPwmPhase) * (0.045 * load + 0.075 * regen * spd) * (0.35 + 0.65 * spd);

      const torquePresence = 0.14 + 0.62 * load + 0.45 * regen;
      const speedPresence = 0.06 + 0.94 * Math.pow(spd, 0.65);

      let sig = (s1 * 0.52 + s2 * 0.26 * (0.4 + 0.6 * load) + s3 * 0.14 * load) * torquePresence * speedPresence;
      sig += pwm;

      /* Suave zumbido de electrónica/refrigeración en parado + aire de enfriamiento */
      const air = this.intakeF.step(this._pinkNoise(), 850 + spd * 2400, 1.4, sr).bp * (0.018 + spd * 0.075);
      sig += air;

      /* Filtro de cabina (el Tesla es súper silencioso y limpio adentro) */
      const cabCut = 4800 - this.sCabin * (4800 - cfg.cabinLowpass);
      const filtered = this.cabinLp.step(sig, cabCut, 0.72, sr).lp;
      const cabAtt = 1.0 - this.sCabin * (1.0 - cfg.cabinAtten);

      out[i] = Math.tanh(filtered * 1.4) * cfg.outGain * cabAtt * mGain;
    }
  }

  _processBike(out, n, sr) {
    const cfg = this.cfg;
    const invSr = 1 / sr;
    for (let i = 0; i < n; i++) {
      this._smoothParams();
      const mGain = this.sMaster;
      if (mGain < 0.0002) { out[i] = 0; continue; }

      const spd = clamp(this.sSpeed, 0, 1.3);
      const pedaling = this.sLoad > 0.09 ? clamp(this.sLoad, 0, 1) : 0;

      /* 1. Piñón libre (freehub clicking): suena cuando rodás sin pedalear */
      let clickSig = 0;
      if (spd > 0.025 && pedaling < 0.08) {
        const clickRate = 6 + spd * 62; // clics por segundo proporcionales a la rueda
        this.bmxPawlPhase += clickRate * invSr;
        if (this.bmxPawlPhase >= 1) {
          this.bmxPawlPhase -= 1;
          this.bmxPawlEnv = 0.75 + nextRand(this.rng) * 0.35;
        }
      }
      if (this.bmxPawlEnv > 0.001) {
        const imp = this._whiteNoise() * this.bmxPawlEnv;
        this.bmxPawlEnv *= Math.exp(-380 * invSr);
        const cf = this.bmxClickF.step(imp, 3550 + spd * 750, 4.2, sr);
        clickSig = cf.bp * 0.52;
      }

      /* 2. Cadena y plato al pedalear */
      let chainSig = 0;
      if (pedaling > 0.05) {
        const toothRate = 18 + spd * 45 + pedaling * 22;
        this.bmxChainPhase += toothRate * invSr;
        if (this.bmxChainPhase >= 1) {
          this.bmxChainPhase -= 1;
          this.bmxChainEnv = 0.55 + nextRand(this.rng) * 0.3;
        }
        const chImp = this._whiteNoise() * this.bmxChainEnv * pedaling;
        this.bmxChainEnv *= Math.exp(-260 * invSr);
        chainSig = this.valveF.step(chImp, 2100 + spd * 900, 2.1, sr).bp * 0.24;
      }

      /* 3. Rodadura de cubiertas finas de BMX sobre asfalto */
      const roll = this.intakeF.step(this._pinkNoise(), 320 + spd * 950, 0.9, sr).bp * spd * 0.22;

      out[i] = Math.tanh((clickSig + chainSig + roll) * 1.45) * cfg.outGain * mGain;
    }
  }

  _smoothParams() {
    /* Constantes de suavizado rápidas (~4-8 ms) */
    this.sRpm     += (this._tRpm - this.sRpm) * 0.008;
    this.sLoad    += (this._tLoad - this.sLoad) * 0.006;
    this.sOverrun += (this._tOverrun - this.sOverrun) * 0.005;
    this.sBoost   += (this._tBoost - this.sBoost) * 0.005;
    this.sSpool   += (this._tSpool - this.sSpool) * 0.004;
    this.sCut     += (this._tCut - this.sCut) * 0.025;
    this.sCrank   += (this._tCrank - this.sCrank) * 0.015;
    this.sCabin   += (this._tCabin - this.sCabin) * 0.003;
    this.sSpeed   += (this._tSpeed - this.sSpeed) * 0.005;
    this.sWhine   += (this._tWhine - this.sWhine) * 0.006;
    this.sMaster  += (this._tMaster - this.sMaster) * 0.004;
  }

  process(inputs, outputs, parameters) {
    const output = outputs[0];
    if (!output || !output.length) return true;
    const out = output[0];
    const n = out.length;
    const sr = sampleRate;

    this._tRpm     = parameters.rpm[0];
    this._tLoad    = parameters.load[0];
    this._tOverrun = parameters.overrun[0];
    this._tBoost   = parameters.turboBoost[0];
    this._tSpool   = parameters.turboSpool[0];
    this._tCut     = parameters.cut[0];
    this._tCrank   = parameters.crank[0];
    this._tCabin   = parameters.cabin[0];
    this._tSpeed   = parameters.speedNorm[0];
    this._tWhine   = parameters.gearWhine[0];
    this._tMaster  = parameters.masterGain[0];

    const cfg = this.cfg;
    if (cfg.mode === 'electric') {
      this._processElectric(out, n, sr);
      return true;
    }
    if (cfg.mode === 'bike') {
      this._processBike(out, n, sr);
      return true;
    }

    const invSr = 1 / sr;
    const angles = cfg.firingAngles;
    const numCyl = angles.length;
    const cycleDeg = cfg.cycleDeg || 720;
    const maxPulses = this.maxPulses;
    const isRotary = cfg.mode === 'rotary';
    const isTwoStroke = cfg.mode === 'twostroke';

    for (let i = 0; i < n; i++) {
      this._smoothParams();
      const mGain = this.sMaster;
      if (mGain < 0.00015 && this.sCrank < 0.01) {
        out[i] = 0;
        continue;
      }

      const rpm = Math.max(0, this.sRpm);
      const load = clamp(this.sLoad, 0, 1.35);
      const overrun = clamp(this.sOverrun, 0, 1);
      const cutAmt = this.sCut;
      const crankAmt = this.sCrank;
      const rpmNorm = clamp((rpm - cfg.idleRpm) / Math.max(700, cfg.redlineRpm - cfg.idleRpm), 0, 1.3);

      /* 1. Lope / cabeceo orgánico en ralentí */
      this.lopePhase = (this.lopePhase + cfg.lopeRate * TWO_PI * invSr) % TWO_PI;
      const idleFactor = clamp(1 - rpmNorm * 3.0, 0, 1);
      const lopeMod = 1 + Math.sin(this.lopePhase) * cfg.lopeAmt * idleFactor;
      const effRpm = rpm * lopeMod;

      /* 2. Avance del ángulo de cigüeñal y disparo de cilindros exacto */
      const prevAngle = this.crankAngle;
      const dDeg = (effRpm / 60) * 360 * invSr;
      let nextAngle = prevAngle + dDeg;

      if (effRpm > 60) {
        const wrapped = nextAngle >= cycleDeg;
        if (wrapped) nextAngle -= cycleDeg;

        for (let c = 0; c < numCyl; c++) {
          const fa = angles[c];
          const hit = wrapped
            ? (fa >= prevAngle || fa < nextAngle)
            : (fa >= prevAngle && fa < nextAngle);
          if (hit) {
            this._triggerCylinder(c, effRpm, load, overrun, cutAmt);
          }
        }
      }
      this.crankAngle = nextAngle;

      /* 3. Suma de ondas de presión de combustión activas por banco L / R */
      let bankL = 0;
      let bankR = 0;
      let knockSum = 0;

      for (let p = 0; p < maxPulses; p++) {
        if (!this.pActive[p]) continue;
        const age = this.pAge[p];
        const dur = this.pDur[p];
        if (age >= dur) {
          this.pActive[p] = 0;
          continue;
        }
        const u = age / dur;
        /* Envolvente asimétrica de presión en cilindro: subida rápida (12%) + expansión exponencial */
        const env = u < 0.14
          ? (u / 0.14)
          : Math.exp(-(u - 0.14) * (isTwoStroke ? 5.6 : 4.2));

        const ph = age * this.pFreq[p] * TWO_PI;
        let wave;
        if (isRotary) {
          /* Wankel 13B: onda rotativa triangular-armónica limpia con sello de ápice */
          wave = Math.sin(ph) * 0.68 + Math.sin(ph * 2.0) * 0.34 + Math.sin(ph * 3.0) * (0.16 + 0.14 * load);
        } else if (isTwoStroke) {
          /* 2 tiempos: pulso filoso de lumbrera + armónicos nasales agudos */
          wave = Math.sin(ph * 1.15) * 0.55 + Math.sin(ph * 2.35) * 0.42 + Math.sin(ph * 3.8) * 0.25;
        } else {
          /* 4 tiempos ICE / Diésel: fundamental gorda + 2do/3er armónico modulados por carga */
          const br = cfg.pulseBrightness * (0.55 + 0.65 * load);
          wave = Math.sin(ph) * 0.72
            + Math.sin(ph * 2.0) * (0.34 * br)
            + Math.sin(ph * 3.0) * (0.18 * br)
            + (u < 0.22 ? (1 - u / 0.22) * 0.32 * load : 0);
        }

        const sampleVal = wave * env * this.pAmp[p];
        if (this.pBank[p]) bankR += sampleVal;
        else bankL += sampleVal;

        /* Golpeteo metálico de inyección diésel / detonación de petardeo en los primeros 1.4 ms */
        if (this.pKnock[p] > 0 && age < 0.0022) {
          const kEnv = 1 - age / 0.0022;
          knockSum += (this._whiteNoise() * 0.75 + Math.sin(ph * 6.5) * 0.25) * kEnv * kEnv * this.pKnock[p];
        }

        this.pAge[p] = age + invSr;
      }

      /* 4. Resonadores waveguide de escape dual (banco izquierdo + derecho) */
      /* La longitud efectiva acorta levemente con gases calientes a alta carga */
      const thermalShift = 1.0 - 0.08 * load;
      const dL = cfg.exhaustDelayL * thermalShift * sr;
      const dR = cfg.exhaustDelayR * thermalShift * sr;
      const fb = clamp(cfg.exhaustFb + 0.10 * load + 0.08 * overrun, 0.1, 0.78);
      const damp = clamp(cfg.exhaustDamp + 0.25 * load, 0.12, 0.92);

      const pipeOutL = this.pipeL.process(bankL, dL, fb, damp);
      const pipeOutR = this.pipeR.process(bankR, dR, fb, damp);
      let exhaust = (pipeOutL + pipeOutR) * 0.56;

      /* Capa armónica rotativa continua para el Mazda RX-7 en altas RPM */
      if (isRotary && cfg.rotaryMix > 0) {
        const rotHz = (effRpm / 60) * 3.0; // 3 caras por rotor
        this.evPhase1 = (this.evPhase1 + rotHz * TWO_PI * invSr) % TWO_PI;
        this.evPhase2 = (this.evPhase2 + rotHz * 2.0 * TWO_PI * invSr) % TWO_PI;
        const rotTone = (Math.sin(this.evPhase1) * 0.58 + Math.sin(this.evPhase2) * 0.28 + Math.sin(this.evPhase1 * 3) * 0.12);
        exhaust += rotTone * cfg.rotaryMix * (0.28 + 0.72 * rpmNorm) * (0.45 + 0.55 * load) * (1 - cutAmt * 0.85);
      }

      /* 5. Cuerpo sub-grave del bloque / resonancia de escape */
      const subTarget = exhaust;
      const subCoeff = clamp(TWO_PI * (cfg.bodyFreq * (0.8 + 0.55 * rpmNorm)) * invSr, 0.005, 0.25);
      this.subLp += (subTarget - this.subLp) * subCoeff;

      const bodyRes = this.bodyF.step(exhaust, cfg.bodyFreq * (0.85 + 0.9 * rpmNorm), cfg.bodyQ, sr).bp;
      exhaust = exhaust * 0.78 + this.subLp * cfg.subWeight + bodyRes * 0.34;

      /* Saturación asimétrica de caño de escape y silenciador */
      const drive = cfg.drive * (0.72 + 0.58 * load);
      const exClipped = Math.tanh(exhaust * drive + cfg.asym * exhaust * exhaust);

      /* 6. Admisión / inducción de aire (abre fuerte al pisar el acelerador) */
      const pn = this._pinkNoise();
      const intakeCut = cfg.intakeFreq * (0.65 + 1.9 * rpmNorm + 0.7 * load);
      const intake = this.intakeF.step(pn, intakeCut, cfg.intakeQ, sr).bp * cfg.intakeGain * (0.14 + 0.92 * load) * (0.35 + 0.65 * rpmNorm);

      /* 7. Golpeteo diésel filtrado (bandpass metálico característico del Cutcsa) */
      let knockOut = 0;
      if (knockSum !== 0) {
        knockOut = this.knockF.step(knockSum, cfg.dieselKnockFreq * (0.9 + 0.25 * rpmNorm), 2.2, sr).bp * 0.55;
      }

      /* 8. Ruido mecánico de distribución / válvulas */
      let valveOut = 0;
      if (cfg.valvetrainGain > 0 && effRpm > 120) {
        const vNoise = this._whiteNoise() * (0.25 + 0.75 * rpmNorm);
        valveOut = this.valveF.step(vNoise, 2400 + rpmNorm * 2800, 1.8, sr).bp * cfg.valvetrainGain * (0.5 + 0.5 * this.sCabin);
      }

      /* 9. Turbocharger spool (silbido fino de turbina + aire comprimido) */
      let turboOut = 0;
      if (cfg.turboGain > 0 && this.sSpool > 0.02) {
        const sp = clamp(this.sSpool, 0, 1.4);
        const tHz = cfg.turboBaseHz + cfg.turboSpanHz * Math.pow(sp, 0.85);
        this.turboPhase = (this.turboPhase + tHz * TWO_PI * invSr) % TWO_PI;
        this.turboPhase2 = (this.turboPhase2 + tHz * 1.498 * TWO_PI * invSr) % TWO_PI;
        const whistle = (Math.sin(this.turboPhase) * 0.72 + Math.sin(this.turboPhase2) * 0.28) * sp * sp;
        const compAir = this.turboNoiseF.step(this._whiteNoise(), clamp(tHz * 0.85, 1200, 9500), 3.2, sr).bp * sp * 0.42;
        turboOut = (whistle * 0.28 + compAir * 0.35) * cfg.turboGain;
      }

      /* 10. Whine de transmisión (caja recta WRX / planetaria ZF Cutcsa / marcha atrás) */
      let whineOut = 0;
      if (this.sWhine > 0.015) {
        const wGain = Math.max(cfg.whineGain, 0.16);
        const wHz = cfg.whineBaseHz + cfg.whineSpanHz * clamp(this.sSpeed, 0, 1.35) * (0.7 + 0.5 * rpmNorm);
        this.whinePhase = (this.whinePhase + wHz * TWO_PI * invSr) % TWO_PI;
        const wSig = Math.sin(this.whinePhase) * 0.7 + Math.sin(this.whinePhase * 2) * 0.22;
        whineOut = wSig * this.sWhine * wGain * 0.22 * (0.65 + 0.55 * this.sCabin);
      }

      /* 11. Burro de arranque (starter cranking rítmico por compresión) */
      let crankOut = 0;
      if (crankAmt > 0.01) {
        const compPulse = 0.58 + 0.42 * Math.sin(this.crankAngle * (TWO_PI / 180));
        const cHz = cfg.crankFreq * (0.88 + 0.24 * compPulse);
        this.crankPhase = (this.crankPhase + cHz * TWO_PI * invSr) % TWO_PI;
        const motorWhir = (Math.sin(this.crankPhase) * 0.55 + Math.sin(this.crankPhase * 3.0) * 0.30 + Math.sin(this.crankPhase * 5.0) * 0.15);
        const gearGrind = this._whiteNoise() * 0.18 * compPulse;
        crankOut = (motorWhir + gearGrind) * crankAmt * 0.48;
      }

      /* 12. Mezcla de perspectiva: Exterior (escape abierto) vs Interior de cabina (1ra persona) */
      const cab = clamp(this.sCabin, 0, 1);
      const rawMix = exClipped * (1.0 - 0.18 * cab)
        + intake * (1.0 + 0.35 * cab)
        + knockOut * (1.0 - 0.25 * cab)
        + valveOut
        + turboOut * (1.0 + 0.15 * cab)
        + whineOut
        + crankOut;

      /* Filtro pasa-bajos + resonancia cálida de habitáculo cuando cab > 0 */
      const cutHz = 13500 * Math.pow(cfg.cabinLowpass / 13500, cab);
      const lpRes = this.cabinLp.step(rawMix, cutHz, 0.74, sr).lp;
      const cabBody = cab > 0.02
        ? this.cabinRes.step(lpRes, cfg.cabinResFreq, 1.5, sr).bp * cfg.cabinResGain * cab
        : 0;

      const cabAtt = 1.0 - cab * (1.0 - cfg.cabinAtten);
      let finalSig = (lpRes + cabBody) * cfg.outGain * cabAtt;

      /* DC blocker suave para evitar offset en bajas frecuencias */
      const dcOut = finalSig - this.dcPrevIn + 0.995 * this.dcPrevOut;
      this.dcPrevIn = finalSig;
      this.dcPrevOut = dcOut;

      out[i] = Math.tanh(dcOut * 1.15) * mGain;
    }

    return true;
  }
}

registerProcessor('vehicle-engine-processor', VehicleEngineProcessor);
