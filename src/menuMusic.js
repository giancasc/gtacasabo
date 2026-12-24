/* "Cerro Night Drive", versión ligera: pad, bajo, arpegio, melodía y batería */
export const MENU_MUSIC_META = {
  id: 'cerro_night_drive', title: 'Cerro Night Drive', bpm: 92, key: 'Cm',
  totalBars: 36, loopStartBar: 4, loopEndBar: 36
};
const STEP = 60 / 92 / 4;
const hz = m => 440 * 2 ** ((m - 69) / 12);

/* Acordes: [bajo, pad, arpegio] y acorde de cada compás */
const CHORDS = [
  [36,[48,55,58,62],[60,63,67,70,74,70,67,63]], [32,[51,55,56,60],[56,60,63,67,72,67,63,60]],
  [41,[53,56,60,63],[53,60,63,67,72,67,63,60]], [43,[53,55,59,63],[55,59,62,65,67,65,62,59]],
  [43,[53,55,60,62],[55,60,62,65,67,65,62,60]], [43,[53,55,59,62],[55,59,62,67,71,67,62,59]],
  [39,[51,55,58,62],[58,62,63,67,70,67,63,62]], [38,[50,53,58,62],[58,62,65,67,70,67,65,62]],
  [37,[49,53,56,60],[56,60,61,65,68,65,61,60]]
];
const BARS = [0,1,2,4,0,1,2,3,0,1,8,4,0,1,6,7,0,1,2,3,2,0,1,4,2,8,4,5,0,1,6,7,0,1,8,3];
/* Melodía por compás: [step, midi, duración] */
const LEAD = {
  2: [[4,72,6],[10,70,5]], 4: [[0,79,5],[6,75,2],[8,74,3],[12,72,2],[14,70,2]],
  5: [[0,72,4],[4,75,2],[6,79,6],[12,77,2],[14,75,2]], 6: [[0,80,4],[4,79,2],[6,77,4],[10,75,2],[12,72,4]],
  7: [[0,74,4],[4,75,2],[6,74,2],[8,71,6],[14,67,2]], 8: [[0,72,2],[2,75,2],[4,79,4],[8,77,2],[10,75,2],[12,74,4]],
  9: [[0,72,4],[4,67,2],[6,75,6],[12,72,4]], 10: [[0,77,4],[4,80,2],[6,79,2],[8,77,4],[12,73,4]],
  11: [[0,72,4],[4,74,4],[8,71,5],[14,67,2]], 12: [[0,84,2],[2,82,2],[4,79,4],[8,75,2],[10,79,3],[14,82,2]],
  13: [[0,84,4],[4,79,2],[6,75,5],[12,77,2],[14,79,2]], 14: [[0,82,8],[8,79,2],[10,77,2],[12,75,4]],
  15: [[0,77,4],[4,79,2],[6,77,2],[8,74,4],[12,77,4]], 16: [[0,79,4],[4,82,2],[6,84,4],[10,82,2],[12,79,4]],
  17: [[0,80,4],[4,79,2],[6,75,6],[12,79,4]], 18: [[0,84,3],[3,82,2],[6,80,3],[9,79,2],[11,77,3],[14,75,2]],
  19: [[0,74,5],[6,71,6],[12,67,3]], 22: [[0,72,10],[12,70,4]],
  23: [[0,68,8],[8,67,8]], 24: [[0,77,7],[8,75,7]],
  25: [[0,73,8],[8,72,7]], 26: [[0,72,8],[8,74,6]],
  27: [[0,71,8]], 28: [[0,84,2],[2,82,2],[4,79,4],[8,75,2],[10,79,3],[14,82,2]],
  29: [[0,84,4],[4,79,2],[6,75,5],[12,77,2],[14,79,2]], 30: [[0,82,8],[8,79,2],[10,77,2],[12,75,4]],
  31: [[0,77,4],[4,79,2],[6,77,2],[8,74,4],[12,77,4]], 32: [[0,79,4],[4,82,2],[6,84,4],[10,82,2],[12,79,4]],
  33: [[0,80,4],[4,79,2],[6,75,6],[12,72,4]], 34: [[0,77,4],[4,80,2],[6,79,2],[8,77,4],[12,73,4]],
  35: [[0,74,4],[4,75,2],[6,74,2],[8,71,5],[14,67,2]]
};

export function createMenuMusicController() {
  let ac = null, master = null, lp = null, noise = null, step = 0, next = 0, paused = false;

  /* Nota: oscilador con envolvente */
  function tone(type, freq, t, dur, vol, to) {
    const o = ac.createOscillator(), g = ac.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g);
    g.connect(lp);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  /* Ruido filtrado para caja y hi-hat */
  function hit(t, freq, dur, vol) {
    const s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
    s.buffer = noise;
    f.type = 'highpass';
    f.frequency.value = freq;
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f);
    f.connect(g);
    g.connect(lp);
    s.start(t);
    s.stop(t + dur);
  }

  function playStep(n, t) {
    const bar = Math.floor(n / 16), s = n % 16;
    const calm = bar < 4 || (bar >= 20 && bar < 28);
    const [root, pad, arp] = CHORDS[BARS[bar]];
    if (s === 0) for (const m of pad) tone('triangle', hz(m), t, STEP * 16, 0.028);
    if (bar > 1 && (s === 0 || (s === 10 && !calm))) tone('sine', hz(root), t, STEP * 6, 0.24);
    if ([0, 3, 6, 10, 14].includes(s)) tone('sine', hz(arp[s % arp.length]), t, 0.7, 0.06);
    for (const [at, midi, len] of LEAD[bar] || []) {
      if (at === s) tone('triangle', hz(midi), t, len * STEP, 0.11);
    }
    if (calm) return;
    if (s === 0 || s === 10) tone('sine', 110, t, 0.24, 0.3, 42);
    if (s === 4 || s === 12) hit(t, 1500, 0.14, 0.09);
    if (s % 2 === 0) hit(t, 7500, 0.05, 0.03);
  }

  function stop(fadeSec = 0.3) {
    if (!master) return;
    const old = master, now = ac.currentTime;
    master = null;
    old.gain.setTargetAtTime(0, now, fadeSec / 4);
    setTimeout(() => old.disconnect(), fadeSec * 1000 + 100);
  }

  function start(ctx, destBus, opts = {}) {
    if (!ctx || !destBus || master) return;
    ac = ctx;
    paused = !!opts.paused;
    master = ac.createGain();
    master.gain.setValueAtTime(0.0001, ac.currentTime);
    master.gain.linearRampToValueAtTime(0.88, ac.currentTime + 0.5);
    lp = ac.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = paused ? 680 : 20000;
    lp.connect(master);
    master.connect(destBus);
    if (!noise || noise.sampleRate !== ac.sampleRate) {
      noise = ac.createBuffer(1, ac.sampleRate / 2, ac.sampleRate);
      const d = noise.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    step = paused ? 20 * 16 : 0;
    next = ac.currentTime + 0.08;
  }

  function tick(ctx, destBus, opts = {}) {
    if (!opts.active) return stop(opts.fadeSec);
    start(ctx, destBus, opts);
    if (!master || ac.state !== 'running') return;
    if (paused !== !!opts.paused) {
      paused = !!opts.paused;
      lp.frequency.setTargetAtTime(paused ? 680 : 20000, ac.currentTime, 0.2);
    }
    if (next < ac.currentTime - 0.12) next = ac.currentTime + 0.05;
    for (; next < ac.currentTime + 0.3; next += STEP) {
      playStep(step, next);
      if (++step >= 36 * 16) step = 4 * 16;
    }
  }

  return { isActive: () => !!master, start, tick, stop };
}
