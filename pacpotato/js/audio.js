// Sonidos de PacPotato sintetizados con WebAudio. Ver docs/ARCHITECTURE.md.
(function (root) {
  'use strict';
  const PP = (root.PP = root.PP || {});

  const VOLUME = 0.22;
  const DROP_GAP = 0.07; // segundos mínimos entre gotas

  let ctx = null;
  let master = null;
  let noise = null;
  let muted = false;
  let lastDrop = -1;
  let plip = false;

  function unlock() {
    try {
      if (!ctx) {
        const AC = root.AudioContext || root.webkitAudioContext;
        if (!AC) return;
        ctx = new AC();
        master = ctx.createGain();
        master.gain.value = muted ? 0 : VOLUME;
        const limiter = ctx.createDynamicsCompressor();
        master.connect(limiter);
        limiter.connect(ctx.destination);
        noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
        const data = noise.getChannelData(0);
        for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
      }
      if (ctx.state !== 'running') {
        const p = ctx.resume();
        if (p && p.catch) p.catch(() => {});
      }
    } catch (e) { /* sin audio también se juega */ }
  }

  // Volumen: ataque corto y caída exponencial
  function envelope(t, dur, gain, attack) {
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    return g;
  }

  // Nota que recorre `freqs` a lo largo de `dur`. `o.filter` = [tipo, frecuencia, Q]
  function tone(at, dur, freqs, o) {
    o = o || {};
    const t = ctx.currentTime + at;
    const osc = ctx.createOscillator();
    osc.type = o.type || 'sine';
    osc.frequency.setValueAtTime(freqs[0], t);
    freqs.slice(1).forEach((f, i) => {
      osc.frequency.exponentialRampToValueAtTime(f, t + (dur * (i + 1)) / (freqs.length - 1));
    });
    route(osc, t, dur, o);
    if (o.wobble) {
      const lfo = ctx.createOscillator();
      const depth = ctx.createGain();
      lfo.frequency.value = o.wobble[0];
      depth.gain.value = o.wobble[1];
      lfo.connect(depth);
      depth.connect(osc.frequency);
      lfo.start(t);
      lfo.stop(t + dur + 0.02);
    }
  }

  function hiss(at, dur, o) {
    const src = ctx.createBufferSource();
    src.buffer = noise;
    src.loop = true;
    route(src, ctx.currentTime + at, dur, o);
  }

  function route(src, t, dur, o) {
    const g = envelope(t, dur, o.gain || 0.5, o.attack || 0.006);
    let head = src;
    if (o.filter) {
      const f = ctx.createBiquadFilter();
      f.type = o.filter[0];
      f.frequency.value = o.filter[1];
      f.Q.value = o.filter[2] || 1;
      src.connect(f);
      head = f;
    }
    head.connect(g);
    g.connect(master);
    src.start(t);
    src.stop(t + dur + 0.02);
  }

  function melody(notes, step, o) {
    notes.forEach((f, i) => tone(i * step, step * 1.7, [f, f], o));
  }

  const SOUNDS = {
    start() { melody([392, 494, 587, 784, 587, 784], 0.12, { type: 'triangle', gain: 0.5 }); },
    drop() {
      if (ctx.currentTime - lastDrop < DROP_GAP) return;
      lastDrop = ctx.currentTime;
      plip = !plip;
      const f = plip ? 620 : 480;
      tone(0, 0.07, [f, f * 1.9], { gain: 0.3 });
    },
    // Tres tragos
    jug() {
      [0, 0.13, 0.26].forEach((t, i) => {
        tone(t, 0.12, [330 - i * 30, 120, 260 - i * 20], { gain: 0.8, filter: ['lowpass', 900] });
      });
      tone(0.42, 0.16, [500, 1100], { gain: 0.3 });
    },
    jump() { tone(0, 0.3, [170, 520, 400], { type: 'triangle', gain: 0.6, wobble: [26, 45] }); },
    land() {
      tone(0, 0.09, [150, 60], { gain: 0.6 });
      hiss(0, 0.05, { gain: 0.12, filter: ['lowpass', 500] });
    },
    dodge() { melody([880, 1175, 1568], 0.06, { type: 'triangle', gain: 0.35 }); },
    // Chillido y ronquido
    eatpig() {
      tone(0, 0.2, [420, 1050, 620], { type: 'sawtooth', gain: 0.45, wobble: [38, 90], filter: ['bandpass', 1300, 1.5] });
      tone(0.2, 0.16, [210, 130], { type: 'sawtooth', gain: 0.6, wobble: [30, 40], filter: ['bandpass', 600, 2] });
      hiss(0.2, 0.14, { gain: 0.25, filter: ['bandpass', 700, 3] });
    },
    die() {
      [440, 392, 330, 262].forEach((f, i) => {
        tone(i * 0.22, 0.24, [f, f * 0.82], { type: 'triangle', gain: 0.55, wobble: [9, 10] });
      });
      tone(0.9, 0.5, [220, 60], { type: 'triangle', gain: 0.6 });
    },
    levelclear() { melody([523, 659, 784, 1047, 784, 1047, 1319], 0.11, { type: 'triangle', gain: 0.5 }); },
    gameover() { melody([330, 294, 262, 196], 0.24, { type: 'triangle', gain: 0.5 }); },
    extralife() { melody([784, 988, 1175, 1568], 0.09, { gain: 0.45 }); },
  };

  function play(name) {
    // Con el contexto aún despertando solo se agenda la melodía inicial
    if (!ctx || muted || !Object.prototype.hasOwnProperty.call(SOUNDS, name)) return;
    if (ctx.state !== 'running' && name !== 'start') return;
    try { SOUNDS[name](); } catch (e) { /* un sonido nunca detiene el juego */ }
  }

  function setMuted(value) {
    muted = !!value;
    try {
      if (master) master.gain.setTargetAtTime(muted ? 0 : VOLUME, ctx.currentTime, 0.01);
    } catch (e) { /* nada */ }
  }

  PP.audio = { unlock, play, setMuted, isMuted: () => muted };
  if (typeof module !== 'undefined') module.exports = PP;
})(typeof window !== 'undefined' ? window : globalThis);
