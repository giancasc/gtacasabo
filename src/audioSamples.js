/* ===== src/audioSamples.js — Cargador híbrido de samples reales (Web Audio) con fallback procedural ===== */

/** Ruta base por defecto donde residen los archivos de sonido opcionales. */
export const SAMPLE_BASE_URL = 'assets/audio/sfx/';

/** Ruta por defecto del manifiesto de samples reales. */
export const SAMPLE_MANIFEST_URL = 'assets/audio/sfx/manifest.json';

const ENGINE_LAYERS = ['idle', 'mid', 'high'];

const ENGINE_LAYER_CFG = {
  idle: { center: 0.15, slope: 1.2,  minRate: 0.58, maxRate: 2.0,  singleMin: 0.78, singleSpan: 1.15 },
  mid:  { center: 0.55, slope: 1.2,  minRate: 0.55, maxRate: 1.95, singleMin: 0.62, singleSpan: 1.05 },
  high: { center: 0.95, slope: 0.85, minRate: 0.55, maxRate: 1.65, singleMin: 0.52, singleSpan: 0.88 }
};

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function isPlainObject(v) {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

/**
 * Normaliza una entrada de manifiesto (string o array de strings) a una lista de strings no vacíos.
 * @param {unknown} entry
 * @returns {string[]}
 */
function normalizeUrlList(entry) {
  if (typeof entry === 'string') {
    const trimmed = entry.trim();
    return trimmed ? [trimmed] : [];
  }
  if (Array.isArray(entry)) {
    const out = [];
    for (const item of entry) {
      if (typeof item === 'string') {
        const trimmed = item.trim();
        if (trimmed) out.push(trimmed);
      }
    }
    return out;
  }
  return [];
}

/**
 * Resuelve una ruta relativa respecto a `basePath` sin duplicar prefijos
 * en URLs absolutas, rutas raíz o rutas que ya comienzan con `assets/`.
 * @param {string} rawPath
 * @param {string} basePath
 * @returns {string}
 */
function resolveSampleUrl(rawPath, basePath) {
  if (typeof rawPath !== 'string') return '';
  let p = rawPath.trim();
  if (!p) return '';
  if (/^(https?:|data:|blob:)/i.test(p) || p.startsWith('/') || p.startsWith('assets/')) {
    return p;
  }
  if (p.startsWith('./')) {
    p = p.slice(2);
  }
  const base = (typeof basePath === 'string' && basePath.trim()) ? basePath.trim() : SAMPLE_BASE_URL;
  return base.endsWith('/') ? `${base}${p}` : `${base}/${p}`;
}

/**
 * Decodifica un ArrayBuffer compatible con navegadores que usan Promise o callbacks legacy.
 * @param {AudioContext} ac
 * @param {ArrayBuffer} arrayBuffer
 * @returns {Promise<AudioBuffer>}
 */
function decodeBufferSafe(ac, arrayBuffer) {
  const copy = arrayBuffer.slice(0);
  return new Promise((resolve, reject) => {
    try {
      const maybePromise = ac.decodeAudioData(copy, resolve, reject);
      if (maybePromise && typeof maybePromise.then === 'function') {
        maybePromise.then(resolve, reject);
      }
    } catch (err) {
      reject(err);
    }
  });
}

/**
 * Ejecuta tareas asíncronas sobre una lista con concurrencia acotada.
 * @template T
 * @param {T[]} items
 * @param {number} limit
 * @param {(item: T) => Promise<void>} worker
 * @returns {Promise<void>}
 */
async function runWithConcurrency(items, limit, worker) {
  if (!items.length) return;
  const maxWorkers = Math.max(1, Math.min(limit | 0 || 4, items.length));
  let cursor = 0;

  async function next() {
    while (cursor < items.length) {
      const idx = cursor++;
      await worker(items[idx]);
    }
  }

  const tasks = [];
  for (let i = 0; i < maxWorkers; i++) {
    tasks.push(next());
  }
  await Promise.all(tasks);
}

/**
 * Calcula los pesos de mezcla equal-power para 1, 2 o 3 capas de motor según RPM normalizado (0..1).
 * @param {string[]} activeLayers
 * @param {number} rpm
 * @returns {Record<string, number>}
 */
function computeEngineWeights(activeLayers, rpm) {
  const r = clamp(Number.isFinite(rpm) ? rpm : 0, 0, 1);
  const weights = {};
  const count = activeLayers.length;

  if (count === 1) {
    weights[activeLayers[0]] = 1;
    return weights;
  }

  if (count === 2) {
    const [lowKey, highKey] = activeLayers;
    const cLow = ENGINE_LAYER_CFG[lowKey].center;
    const cHigh = ENGINE_LAYER_CFG[highKey].center;
    if (r <= cLow) {
      weights[lowKey] = 1;
      weights[highKey] = 0;
    } else if (r >= cHigh) {
      weights[lowKey] = 0;
      weights[highKey] = 1;
    } else {
      const t = (r - cLow) / Math.max(0.001, cHigh - cLow);
      weights[lowKey] = Math.cos(t * Math.PI * 0.5);
      weights[highKey] = Math.sin(t * Math.PI * 0.5);
    }
    return weights;
  }

  // 3 capas: idle, mid, high
  const cIdle = ENGINE_LAYER_CFG.idle.center;
  const cMid = ENGINE_LAYER_CFG.mid.center;
  const cHigh = ENGINE_LAYER_CFG.high.center;

  if (r <= cIdle) {
    weights.idle = 1;
    weights.mid = 0;
    weights.high = 0;
  } else if (r <= cMid) {
    const t = (r - cIdle) / Math.max(0.001, cMid - cIdle);
    weights.idle = Math.cos(t * Math.PI * 0.5);
    weights.mid = Math.sin(t * Math.PI * 0.5);
    weights.high = 0;
  } else if (r <= cHigh) {
    const t = (r - cMid) / Math.max(0.001, cHigh - cMid);
    weights.idle = 0;
    weights.mid = Math.cos(t * Math.PI * 0.5);
    weights.high = Math.sin(t * Math.PI * 0.5);
  } else {
    weights.idle = 0;
    weights.mid = 0;
    weights.high = 1;
  }

  return weights;
}

/**
 * Crea un banco de samples de audio opcionales respaldado por `AudioContext`.
 * Nunca lanza excepciones ni solicita archivos no declarados en `manifest.json`.
 *
 * @param {object} [options]
 * @param {string} [options.manifestUrl] URL del manifiesto JSON.
 * @param {string} [options.baseUrl] Prefijo base si el manifiesto no define `basePath`.
 * @param {number} [options.concurrency=4] Cantidad máxima de descargas simultáneas.
 */
export function createSampleBank(options = {}) {
  const manifestUrl = (typeof options.manifestUrl === 'string' && options.manifestUrl.trim())
    ? options.manifestUrl.trim()
    : SAMPLE_MANIFEST_URL;
  const defaultBaseUrl = (typeof options.baseUrl === 'string' && options.baseUrl.trim())
    ? options.baseUrl.trim()
    : SAMPLE_BASE_URL;
  const concurrency = Math.max(1, Number.isFinite(options.concurrency) ? options.concurrency | 0 : 4);

  /** @type {AudioContext | null} */
  let ac = null;
  /** @type {{ sfx: GainNode | null, amb: GainNode | null, mus: GainNode | null }} */
  let buses = { sfx: null, amb: null, mus: null };

  /** @type {'idle' | 'loading' | 'ready' | 'empty' | 'partial' | 'missing' | 'error'} */
  let state = 'idle';
  let manifestLoaded = false;
  /** @type {Promise<object | null> | null} */
  let loadPromise = null;
  /** @type {object | null} */
  let parsedManifest = null;

  /** Mapas de URL -> AudioBuffer / ArrayBuffer pendiente si `init` llega después */
  const bufferCache = new Map();
  const rawCache = new Map();
  const failedUrls = new Set();

  /** Tablas de entradas resueltas del manifiesto */
  const sfxUrlMap = new Map();     // slot -> string[]
  const loopUrlMap = new Map();    // slot -> string[]
  const engineUrlMap = new Map();  // category -> { idle?: string, mid?: string, high?: string }

  /** Tablas de AudioBuffers ya decodificados */
  const sfxBuffers = new Map();    // slot -> AudioBuffer[]
  const loopBuffers = new Map();   // slot -> AudioBuffer[]
  const engineBuffers = new Map(); // category -> { idle?: AudioBuffer, mid?: AudioBuffer, high?: AudioBuffer }

  /** Control de variaciones y voces activas por slot */
  const lastVariation = new Map();
  const activeVoices = new Map();

  let pendingDecodePromise = null;

  function rebuildDecodedMaps() {
    sfxBuffers.clear();
    loopBuffers.clear();
    engineBuffers.clear();

    for (const [slot, urls] of sfxUrlMap.entries()) {
      const list = [];
      for (const u of urls) {
        const buf = bufferCache.get(u);
        if (buf) list.push(buf);
      }
      if (list.length) sfxBuffers.set(slot, list);
    }

    for (const [slot, urls] of loopUrlMap.entries()) {
      const list = [];
      for (const u of urls) {
        const buf = bufferCache.get(u);
        if (buf) list.push(buf);
      }
      if (list.length) loopBuffers.set(slot, list);
    }

    for (const [category, layerUrls] of engineUrlMap.entries()) {
      const layers = {};
      let hasAny = false;
      for (const layerName of ENGINE_LAYERS) {
        const u = layerUrls[layerName];
        if (!u) continue;
        const buf = bufferCache.get(u);
        if (buf) {
          layers[layerName] = buf;
          hasAny = true;
        }
      }
      if (hasAny) engineBuffers.set(category, layers);
    }
  }

  function updateFinalState(totalUniqueUrls) {
    if (totalUniqueUrls === 0) {
      state = 'empty';
      return;
    }
    const decodedCount = bufferCache.size;
    if (decodedCount === 0) {
      state = 'error';
    } else if (failedUrls.size > 0) {
      state = 'partial';
    } else {
      state = 'ready';
    }
  }

  async function flushPendingDecodes(totalUniqueUrls) {
    if (!ac || ac.state === 'closed' || rawCache.size === 0) return;
    if (pendingDecodePromise) return pendingDecodePromise;

    pendingDecodePromise = (async () => {
      const entries = Array.from(rawCache.entries());
      for (const [url, raw] of entries) {
        if (bufferCache.has(url)) {
          rawCache.delete(url);
          continue;
        }
        try {
          const decoded = await decodeBufferSafe(ac, raw);
          bufferCache.set(url, decoded);
        } catch (_) {
          failedUrls.add(url);
        } finally {
          rawCache.delete(url);
        }
      }
      rebuildDecodedMaps();
      if (typeof totalUniqueUrls === 'number') {
        updateFinalState(totalUniqueUrls);
      } else {
        const total = new Set([
          ...Array.from(sfxUrlMap.values()).flat(),
          ...Array.from(loopUrlMap.values()).flat(),
          ...Array.from(engineUrlMap.values()).flatMap((obj) => Object.values(obj))
        ]).size;
        updateFinalState(total);
      }
    })().finally(() => {
      pendingDecodePromise = null;
    });

    return pendingDecodePromise;
  }

  function getBuffersForSlot(slotName, preferLoop = false) {
    if (typeof slotName !== 'string' || !slotName) return null;
    const primary = preferLoop ? loopBuffers.get(slotName) : sfxBuffers.get(slotName);
    if (primary && primary.length) return primary;
    const secondary = preferLoop ? sfxBuffers.get(slotName) : loopBuffers.get(slotName);
    if (secondary && secondary.length) return secondary;
    return null;
  }

  function pickVariationIndex(slotName, length) {
    if (length <= 1) {
      lastVariation.set(slotName, 0);
      return 0;
    }
    const prev = lastVariation.has(slotName) ? lastVariation.get(slotName) : -1;
    let idx = Math.floor(Math.random() * length);
    if (idx === prev) {
      idx = (idx + 1 + Math.floor(Math.random() * (length - 1))) % length;
    }
    lastVariation.set(slotName, idx);
    return idx;
  }

  function resolveDestination(explicitDest, preferAmb = false) {
    if (explicitDest) return explicitDest;
    if (preferAmb && buses.amb) return buses.amb;
    if (buses.sfx) return buses.sfx;
    if (buses.amb) return buses.amb;
    return ac ? ac.destination : null;
  }

  /**
   * Asocia el `AudioContext` y los sub-buses (`{ sfx, amb, mus }`) e inicia la carga del manifiesto.
   * @param {AudioContext | null} audioCtx
   * @param {{ sfx?: GainNode | null, amb?: GainNode | null, mus?: GainNode | null } | null} [audioBuses]
   * @returns {Promise<object | null>}
   */
  function init(audioCtx, audioBuses = null) {
    if (audioCtx) {
      ac = audioCtx;
    }
    if (isPlainObject(audioBuses)) {
      buses = {
        sfx: audioBuses.sfx || null,
        amb: audioBuses.amb || null,
        mus: audioBuses.mus || null
      };
    }

    if (ac && rawCache.size > 0) {
      flushPendingDecodes();
    }

    return loadManifest();
  }

  /**
   * Carga `manifest.json` de forma idempotente y precarga los samples declarados con concurrencia limitada.
   * Nunca lanza errores si el manifiesto o algún archivo falta.
   * @returns {Promise<object | null>}
   */
  function loadManifest() {
    if (loadPromise) return loadPromise;

    state = 'loading';
    loadPromise = (async () => {
      let manifest = null;
      try {
        const res = await fetch(manifestUrl, { cache: 'no-cache' });
        if (!res.ok) {
          state = res.status === 404 ? 'missing' : 'error';
          manifestLoaded = true;
          return null;
        }
        const json = await res.json();
        if (!isPlainObject(json)) {
          state = 'error';
          manifestLoaded = true;
          return null;
        }
        manifest = json;
      } catch (_) {
        state = 'error';
        manifestLoaded = true;
        return null;
      }

      parsedManifest = manifest;
      const basePath = (typeof manifest.basePath === 'string' && manifest.basePath.trim())
        ? manifest.basePath.trim()
        : defaultBaseUrl;

      sfxUrlMap.clear();
      loopUrlMap.clear();
      engineUrlMap.clear();
      const uniqueUrls = new Set();

      if (isPlainObject(manifest.sfx)) {
        for (const [slot, entry] of Object.entries(manifest.sfx)) {
          const resolved = normalizeUrlList(entry)
            .map((p) => resolveSampleUrl(p, basePath))
            .filter(Boolean);
          if (resolved.length) {
            sfxUrlMap.set(slot, resolved);
            for (const u of resolved) uniqueUrls.add(u);
          }
        }
      }

      if (isPlainObject(manifest.loops)) {
        for (const [slot, entry] of Object.entries(manifest.loops)) {
          const resolved = normalizeUrlList(entry)
            .map((p) => resolveSampleUrl(p, basePath))
            .filter(Boolean);
          if (resolved.length) {
            loopUrlMap.set(slot, resolved);
            for (const u of resolved) uniqueUrls.add(u);
          }
        }
      }

      if (isPlainObject(manifest.engines)) {
        for (const [category, entry] of Object.entries(manifest.engines)) {
          if (!isPlainObject(entry)) continue;
          const layerObj = {};
          let hasAny = false;
          for (const layerName of ENGINE_LAYERS) {
            const list = normalizeUrlList(entry[layerName]);
            const resolved = list.length ? resolveSampleUrl(list[0], basePath) : '';
            if (resolved) {
              layerObj[layerName] = resolved;
              uniqueUrls.add(resolved);
              hasAny = true;
            }
          }
          if (hasAny) {
            engineUrlMap.set(category, layerObj);
          }
        }
      }

      const urlList = Array.from(uniqueUrls);
      if (urlList.length === 0) {
        manifestLoaded = true;
        updateFinalState(0);
        return parsedManifest;
      }

      await runWithConcurrency(urlList, concurrency, async (url) => {
        if (bufferCache.has(url) || failedUrls.has(url)) return;
        try {
          const res = await fetch(url);
          if (!res.ok) {
            failedUrls.add(url);
            return;
          }
          const raw = await res.arrayBuffer();
          if (ac && ac.state !== 'closed') {
            const decoded = await decodeBufferSafe(ac, raw);
            bufferCache.set(url, decoded);
          } else {
            rawCache.set(url, raw);
          }
        } catch (_) {
          failedUrls.add(url);
        }
      });

      if (ac && ac.state !== 'closed' && rawCache.size > 0) {
        await flushPendingDecodes(urlList.length);
      } else {
        rebuildDecodedMaps();
        updateFinalState(urlList.length);
      }

      manifestLoaded = true;
      return parsedManifest;
    })();

    return loadPromise;
  }

  /**
   * Indica si el intento de lectura del manifiesto ya finalizó.
   * @returns {boolean}
   */
  function isLoaded() {
    return manifestLoaded;
  }

  /**
   * Indica si existe al menos un AudioBuffer decodificado para un slot de `sfx` o `loops`.
   * @param {string} slotName
   * @returns {boolean}
   */
  function has(slotName) {
    return !!getBuffersForSlot(slotName, false);
  }

  /**
   * Indica si existe al menos una capa decodificada (`idle`, `mid` o `high`) para una categoría de motor.
   * @param {string} category
   * @returns {boolean}
   */
  function hasEngine(category) {
    return !!(typeof category === 'string' && engineBuffers.has(category));
  }

  /**
   * Reproduce un one-shot real si está disponible.
   * Devuelve `true` si se reprodujo (o se limitó por `maxVoices`), o `false` para activar fallback procedural.
   *
   * @param {string} slotName
   * @param {object} [opts]
   * @param {AudioNode} [opts.dest]
   * @param {number} [opts.gain=1]
   * @param {number} [opts.rate=1]
   * @param {number} [opts.jitter=0.05]
   * @param {number} [opts.gainJitter=0.06]
   * @param {number | null} [opts.pan=null]
   * @param {number} [opts.delay=0]
   * @param {number} [opts.maxDuration=0]
   * @param {boolean} [opts.loop=false]
   * @param {number} [opts.maxVoices=8]
   * @returns {boolean}
   */
  function play(slotName, opts = {}) {
    if (!ac || ac.state === 'closed') return false;
    const buffers = getBuffersForSlot(slotName, false);
    if (!buffers || !buffers.length) return false;

    const targetDest = resolveDestination(opts.dest, false);
    if (!targetDest) return false;

    const maxVoices = (Number.isFinite(opts.maxVoices) && opts.maxVoices > 0) ? (opts.maxVoices | 0) : 8;
    const currentCount = activeVoices.get(slotName) || 0;
    if (currentCount >= maxVoices) {
      return true;
    }

    const baseGain = Number.isFinite(opts.gain) ? opts.gain : 1;
    const baseRate = Number.isFinite(opts.rate) ? opts.rate : 1;
    const jitter = Number.isFinite(opts.jitter) ? Math.max(0, opts.jitter) : 0.05;
    const gainJitter = Number.isFinite(opts.gainJitter) ? Math.max(0, opts.gainJitter) : 0.06;
    const delay = Number.isFinite(opts.delay) ? Math.max(0, opts.delay) : 0;
    const maxDuration = Number.isFinite(opts.maxDuration) ? Math.max(0, opts.maxDuration) : 0;
    const loop = !!opts.loop;
    const usePan = opts.pan !== null && opts.pan !== undefined && Number.isFinite(opts.pan) && typeof ac.createStereoPanner === 'function';

    const idx = pickVariationIndex(slotName, buffers.length);
    const buffer = buffers[idx];
    if (!buffer) return false;

    const startTime = ac.currentTime + delay;
    const finalRate = clamp(baseRate * (1 + (Math.random() * 2 - 1) * jitter), 0.25, 4);
    const finalGain = Math.max(0, baseGain * (1 + (Math.random() * 2 - 1) * gainJitter));

    let source = null;
    let gainNode = null;
    let panner = null;
    let cleaned = false;

    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      const nextCount = Math.max(0, (activeVoices.get(slotName) || 1) - 1);
      if (nextCount === 0) {
        activeVoices.delete(slotName);
      } else {
        activeVoices.set(slotName, nextCount);
      }
      try { if (source) source.disconnect(); } catch (_) {}
      try { if (gainNode) gainNode.disconnect(); } catch (_) {}
      try { if (panner) panner.disconnect(); } catch (_) {}
    };

    try {
      source = ac.createBufferSource();
      source.buffer = buffer;
      source.loop = loop;
      source.playbackRate.setValueAtTime(finalRate, startTime);

      gainNode = ac.createGain();
      gainNode.gain.setValueAtTime(finalGain, startTime);

      source.connect(gainNode);
      if (usePan) {
        panner = ac.createStereoPanner();
        panner.pan.setValueAtTime(clamp(opts.pan, -1, 1), startTime);
        gainNode.connect(panner);
        panner.connect(targetDest);
      } else {
        gainNode.connect(targetDest);
      }

      activeVoices.set(slotName, currentCount + 1);
      source.onended = cleanup;

      source.start(startTime);
      if (maxDuration > 0) {
        const stopAt = startTime + maxDuration;
        if (maxDuration > 0.015) {
          const fade = Math.min(0.03, maxDuration * 0.25);
          gainNode.gain.setValueAtTime(finalGain, Math.max(startTime, stopAt - fade));
          gainNode.gain.linearRampToValueAtTime(0, stopAt);
        }
        source.stop(stopAt + 0.005);
      }
      return true;
    } catch (_) {
      cleanup();
      return false;
    }
  }

  /**
   * Crea un reproductor en bucle continuo (ej. `skid`, `siren`).
   * Devuelve `null` si el slot no tiene ningún buffer decodificado.
   *
   * @param {string} slotName
   * @param {object} [opts]
   * @param {AudioNode} [opts.dest]
   * @param {number} [opts.gain=0]
   * @param {number} [opts.rate=1]
   * @param {number | null} [opts.pan=null]
   * @returns {{ set(gain?: number, rate?: number, pan?: number | null, tc?: number): void, stop(fadeSec?: number): void, isActive(): boolean } | null}
   */
  function createLoop(slotName, opts = {}) {
    if (!ac || ac.state === 'closed') return null;
    const buffers = getBuffersForSlot(slotName, true);
    if (!buffers || !buffers.length) return null;

    const targetDest = resolveDestination(opts.dest, false);
    if (!targetDest) return null;

    const idx = pickVariationIndex(slotName, buffers.length);
    const buffer = buffers[idx];
    if (!buffer) return null;

    let source = null;
    let gainNode = null;
    let panner = null;
    let active = true;
    let cleaned = false;
    let stopTimer = null;

    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      active = false;
      if (stopTimer !== null) {
        clearTimeout(stopTimer);
        stopTimer = null;
      }
      try { if (source) source.disconnect(); } catch (_) {}
      try { if (gainNode) gainNode.disconnect(); } catch (_) {}
      try { if (panner) panner.disconnect(); } catch (_) {}
    };

    try {
      const now = ac.currentTime;
      const initGain = Number.isFinite(opts.gain) ? Math.max(0, opts.gain) : 0;
      const initRate = Number.isFinite(opts.rate) ? clamp(opts.rate, 0.25, 4) : 1;

      source = ac.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      source.playbackRate.setValueAtTime(initRate, now);

      gainNode = ac.createGain();
      gainNode.gain.setValueAtTime(initGain, now);

      source.connect(gainNode);
      if (typeof ac.createStereoPanner === 'function') {
        panner = ac.createStereoPanner();
        const initPan = (opts.pan !== null && opts.pan !== undefined && Number.isFinite(opts.pan))
          ? clamp(opts.pan, -1, 1)
          : 0;
        panner.pan.setValueAtTime(initPan, now);
        gainNode.connect(panner);
        panner.connect(targetDest);
      } else {
        gainNode.connect(targetDest);
      }

      source.onended = cleanup;
      source.start(now);
    } catch (_) {
      cleanup();
      return null;
    }

    return {
      set(gain, rate, pan, tc = 0.06) {
        if (!active || !ac || ac.state === 'closed') return;
        const now = ac.currentTime;
        const tau = Math.max(0.005, Number.isFinite(tc) ? tc : 0.06);
        if (Number.isFinite(gain)) {
          gainNode.gain.setTargetAtTime(Math.max(0, gain), now, tau);
        }
        if (Number.isFinite(rate)) {
          source.playbackRate.setTargetAtTime(clamp(rate, 0.25, 4), now, tau);
        }
        if (panner && pan !== null && pan !== undefined && Number.isFinite(pan)) {
          panner.pan.setTargetAtTime(clamp(pan, -1, 1), now, tau);
        }
      },
      stop(fadeSec = 0.08) {
        if (!active) return;
        active = false;
        const fade = Math.max(0.01, Number.isFinite(fadeSec) ? fadeSec : 0.08);
        try {
          if (ac && ac.state !== 'closed') {
            const now = ac.currentTime;
            gainNode.gain.cancelScheduledValues(now);
            gainNode.gain.setTargetAtTime(0, now, fade * 0.35);
            source.stop(now + fade + 0.04);
          } else {
            cleanup();
            return;
          }
        } catch (_) {
          cleanup();
          return;
        }
        stopTimer = setTimeout(cleanup, Math.round(fade * 1000) + 120);
      },
      isActive() {
        return active;
      }
    };
  }

  /**
   * Crea un controlador multicapa de motor (`idle`, `mid`, `high`) con crossfade equal-power por RPM.
   * Funciona con 1, 2 o 3 capas disponibles; devuelve `null` si no hay ninguna capa decodificada.
   *
   * @param {string} category
   * @param {object} [opts]
   * @param {AudioNode} [opts.dest]
   * @param {number} [opts.gain=0]
   * @param {number | null} [opts.pan=null]
   * @returns {{ update(rpm: number, throttle?: number, vol?: number, pan?: number | null, tc?: number): void, stop(fadeSec?: number): void, isActive(): boolean } | null}
   */
  function createEngineLoop(category, opts = {}) {
    if (!ac || ac.state === 'closed') return null;
    if (typeof category !== 'string') return null;
    const layerBufs = engineBuffers.get(category);
    if (!layerBufs) return null;

    const activeLayerNames = ENGINE_LAYERS.filter((name) => !!layerBufs[name]);
    if (!activeLayerNames.length) return null;

    const targetDest = resolveDestination(opts.dest, true);
    if (!targetDest) return null;

    /** @type {Array<{ name: string, source: AudioBufferSourceNode, gain: GainNode }>} */
    const layers = [];
    let masterGain = null;
    let panner = null;
    let active = true;
    let cleaned = false;
    let stopTimer = null;
    let endedCount = 0;

    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      active = false;
      if (stopTimer !== null) {
        clearTimeout(stopTimer);
        stopTimer = null;
      }
      for (const layer of layers) {
        try { layer.source.disconnect(); } catch (_) {}
        try { layer.gain.disconnect(); } catch (_) {}
      }
      try { if (masterGain) masterGain.disconnect(); } catch (_) {}
      try { if (panner) panner.disconnect(); } catch (_) {}
    };

    try {
      const now = ac.currentTime;
      const initGain = Number.isFinite(opts.gain) ? Math.max(0, opts.gain) : 0;

      masterGain = ac.createGain();
      masterGain.gain.setValueAtTime(initGain, now);

      if (typeof ac.createStereoPanner === 'function') {
        panner = ac.createStereoPanner();
        const initPan = (opts.pan !== null && opts.pan !== undefined && Number.isFinite(opts.pan))
          ? clamp(opts.pan, -1, 1)
          : 0;
        panner.pan.setValueAtTime(initPan, now);
        masterGain.connect(panner);
        panner.connect(targetDest);
      } else {
        masterGain.connect(targetDest);
      }

      const initWeights = computeEngineWeights(activeLayerNames, 0.1);
      for (const name of activeLayerNames) {
        const source = ac.createBufferSource();
        source.buffer = layerBufs[name];
        source.loop = true;

        const gain = ac.createGain();
        gain.gain.setValueAtTime(initWeights[name] || 0, now);

        source.connect(gain);
        gain.connect(masterGain);
        source.onended = () => {
          endedCount++;
          if (endedCount >= layers.length) {
            cleanup();
          }
        };
        layers.push({ name, source, gain });
      }

      for (const layer of layers) {
        layer.source.start(now);
      }
    } catch (_) {
      cleanup();
      return null;
    }

    const singleLayerMode = layers.length === 1;

    return {
      update(rpm, throttle = 0, vol = 0, pan = null, tc = 0.06) {
        if (!active || !ac || ac.state === 'closed') return;
        const now = ac.currentTime;
        const tau = Math.max(0.008, Number.isFinite(tc) ? tc : 0.06);
        const r = clamp(Number.isFinite(rpm) ? rpm : 0, 0, 1);
        const thr = clamp(Number.isFinite(throttle) ? throttle : 0, 0, 1);
        const v = Math.max(0, Number.isFinite(vol) ? vol : 0);

        const weights = computeEngineWeights(activeLayerNames, r);
        const throttleMaster = 0.78 + thr * 0.34;
        masterGain.gain.setTargetAtTime(v * throttleMaster, now, tau);

        if (panner && pan !== null && pan !== undefined && Number.isFinite(pan)) {
          panner.pan.setTargetAtTime(clamp(pan, -1, 1), now, tau);
        }

        for (const layer of layers) {
          const cfg = ENGINE_LAYER_CFG[layer.name];
          let targetRate;
          if (singleLayerMode) {
            targetRate = clamp(cfg.singleMin + r * cfg.singleSpan, 0.35, 3.0);
          } else {
            targetRate = clamp(1 + (r - cfg.center) * cfg.slope, cfg.minRate, cfg.maxRate);
          }
          const loadTilt = layer.name === 'idle' ? 1 : (0.86 + thr * 0.24);
          const targetWeight = (weights[layer.name] || 0) * loadTilt;

          layer.gain.gain.setTargetAtTime(targetWeight, now, tau);
          layer.source.playbackRate.setTargetAtTime(targetRate, now, tau);
        }
      },
      stop(fadeSec = 0.12) {
        if (!active) return;
        active = false;
        const fade = Math.max(0.01, Number.isFinite(fadeSec) ? fadeSec : 0.12);
        try {
          if (ac && ac.state !== 'closed') {
            const now = ac.currentTime;
            masterGain.gain.cancelScheduledValues(now);
            masterGain.gain.setTargetAtTime(0, now, fade * 0.35);
            for (const layer of layers) {
              try { layer.source.stop(now + fade + 0.04); } catch (_) {}
            }
          } else {
            cleanup();
            return;
          }
        } catch (_) {
          cleanup();
          return;
        }
        stopTimer = setTimeout(cleanup, Math.round(fade * 1000) + 140);
      },
      isActive() {
        return active;
      }
    };
  }

  /**
   * Devuelve un resumen diagnóstico del estado de carga y los slots decodificados.
   */
  function getStatus() {
    return {
      state,
      manifestLoaded,
      loadedSlots: Array.from(sfxBuffers.keys()).sort(),
      loadedLoops: Array.from(loopBuffers.keys()).sort(),
      loadedEngines: Array.from(engineBuffers.keys()).sort(),
      failedUrls: Array.from(failedUrls),
      totalDecoded: bufferCache.size
    };
  }

  return {
    init,
    loadManifest,
    isLoaded,
    has,
    hasEngine,
    play,
    createLoop,
    createEngineLoop,
    getStatus
  };
}
