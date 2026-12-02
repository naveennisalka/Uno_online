// ============================================================
//  Wild Party — procedural music & sound effects (Web Audio API)
//  No audio files needed: everything is synthesized live.
// ============================================================
(function () {
  const AC = window.AudioContext || window.webkitAudioContext;
  let ctx = null, master, musicBus, sfxBus, delay, noiseBuf;
  const prefs = { music: 0.45, sfx: 0.8, musicOn: true, sfxOn: true };
  try { Object.assign(prefs, JSON.parse(localStorage.getItem('wp_audio') || '{}')); } catch (e) { /* ignore */ }

  const mtof = m => 440 * Math.pow(2, (m - 69) / 12);

  function init() {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain(); master.gain.value = 0.9;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 4;
    master.connect(comp); comp.connect(ctx.destination);
    musicBus = ctx.createGain(); musicBus.connect(master);
    sfxBus = ctx.createGain(); sfxBus.connect(master);
    // little echo for sparkle
    delay = ctx.createDelay(1); delay.delayTime.value = 0.27;
    const fb = ctx.createGain(); fb.gain.value = 0.28;
    const wet = ctx.createGain(); wet.gain.value = 0.35;
    delay.connect(fb); fb.connect(delay); delay.connect(wet); wet.connect(master);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 1, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    applyVolumes();
    if (prefs.musicOn) startMusic();
  }

  function applyVolumes() {
    if (!ctx) return;
    musicBus.gain.setTargetAtTime(prefs.musicOn ? prefs.music * 0.55 : 0, ctx.currentTime, 0.1);
    sfxBus.gain.setTargetAtTime(prefs.sfxOn ? prefs.sfx : 0, ctx.currentTime, 0.05);
  }
  function save() { try { localStorage.setItem('wp_audio', JSON.stringify(prefs)); } catch (e) { /* ignore */ } }

  // ---------------------------------------------------------- primitives
  function tone(freq, t, dur, { type = 'sine', gain = 0.2, dest = sfxBus, attack = 0.005, release = null, freqEnd = null, echo = false, filter = null } = {}) {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (freqEnd) o.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + (release || dur));
    let node = o;
    if (filter) {
      const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = filter;
      o.connect(f); node = f;
    }
    node.connect(g); g.connect(dest);
    if (echo) g.connect(delay);
    o.start(t); o.stop(t + (release || dur) + 0.05);
    return o;
  }
  function noise(t, dur, { gain = 0.2, type = 'bandpass', freq = 2000, freqEnd = null, q = 1, dest = sfxBus } = {}) {
    const s = ctx.createBufferSource(); s.buffer = noiseBuf;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(freq, t); f.Q.value = q;
    if (freqEnd) f.frequency.exponentialRampToValueAtTime(freqEnd, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(dest);
    s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.02);
  }

  // ---------------------------------------------------------- sound effects
  const FX = {
    click(t) { tone(660, t, 0.06, { type: 'square', gain: 0.06, freqEnd: 990 }); },
    hover(t) { tone(1200, t, 0.03, { type: 'sine', gain: 0.03 }); },
    card(t) { noise(t, 0.09, { freq: 3000, freqEnd: 900, gain: 0.35, q: 0.8 }); tone(240, t + 0.02, 0.07, { type: 'triangle', gain: 0.18, freqEnd: 120 }); },
    deal(t) { noise(t, 0.06, { freq: 4000, freqEnd: 1500, gain: 0.18 }); },
    draw(t) { noise(t, 0.2, { freq: 600, freqEnd: 4000, gain: 0.22, q: 2 }); tone(500, t + 0.05, 0.1, { gain: 0.05, freqEnd: 800 }); },
    shuffle(t) { for (let i = 0; i < 9; i++) noise(t + i * 0.055, 0.05, { freq: 2500 + Math.random() * 2500, gain: 0.16 }); },
    skip(t) { // cartoon boing
      const o = tone(180, t, 0.5, { type: 'sine', gain: 0.3, freqEnd: 520 });
      const lfo = ctx.createOscillator(); const lg = ctx.createGain();
      lfo.frequency.value = 16; lg.gain.value = 60; lfo.connect(lg); lg.connect(o.frequency);
      lfo.start(t); lfo.stop(t + 0.55);
    },
    reverse(t) { noise(t, 0.55, { freq: 300, freqEnd: 3500, gain: 0.3, q: 4 }); tone(300, t, 0.25, { type: 'triangle', gain: 0.12, freqEnd: 900 }); tone(900, t + 0.25, 0.25, { type: 'triangle', gain: 0.12, freqEnd: 300 }); },
    wild(t) { [72, 76, 79, 84, 88, 91].forEach((m, i) => tone(mtof(m), t + i * 0.055, 0.25, { type: 'triangle', gain: 0.12, echo: true })); },
    plus2(t) { tone(330, t, 0.12, { type: 'square', gain: 0.1, filter: 1500 }); tone(260, t + 0.14, 0.18, { type: 'square', gain: 0.1, filter: 1500 }); },
    plus4(t) {
      [392, 330, 262, 196].forEach((f, i) => tone(f, t + i * 0.11, 0.12, { type: 'sawtooth', gain: 0.09, filter: 1800 }));
      tone(90, t + 0.44, 0.45, { type: 'sine', gain: 0.5, freqEnd: 40 });
    },
    uno(t) {
      [67, 72, 76, 79].forEach((m, i) => tone(mtof(m), t + i * 0.08, 0.14, { type: 'square', gain: 0.07, filter: 3000 }));
      [72, 76, 79, 84].forEach(m => tone(mtof(m), t + 0.34, 0.5, { type: 'triangle', gain: 0.09, echo: true }));
    },
    caught(t) {
      const o = tone(110, t, 0.5, { type: 'sawtooth', gain: 0.18, filter: 900 });
      const lfo = ctx.createOscillator(); const lg = ctx.createGain();
      lfo.frequency.value = 22; lg.gain.value = 25; lfo.connect(lg); lg.connect(o.frequency); lfo.start(t); lfo.stop(t + 0.55);
    },
    turn(t) { tone(880, t, 0.3, { gain: 0.14, echo: true }); tone(1320, t + 0.12, 0.4, { gain: 0.12, echo: true }); },
    tick(t) { tone(1400, t, 0.03, { type: 'square', gain: 0.05 }); },
    chat(t) { tone(420, t, 0.07, { gain: 0.15, freqEnd: 950 }); },
    emote(t) { tone(700, t, 0.08, { gain: 0.15, freqEnd: 1500 }); tone(1500, t + 0.06, 0.06, { gain: 0.06 }); },
    error(t) { tone(220, t, 0.14, { type: 'triangle', gain: 0.25, freqEnd: 110 }); },
    jump(t) { tone(1600, t, 0.18, { type: 'square', gain: 0.07, freqEnd: 200, filter: 4000 }); },
    color(t) { [79, 83, 86, 91].forEach((m, i) => tone(mtof(m), t + i * 0.04, 0.3, { gain: 0.08, echo: true })); },
    challenge(t) { [196, 233, 277].forEach((f, i) => tone(f, t + i * 0.16, 0.18, { type: 'square', gain: 0.08, filter: 1400 })); },
    win(t) {
      const mel = [[72, 0], [72, 0.12], [72, 0.24], [76, 0.4], [79, 0.56], [76, 0.72], [84, 0.9]];
      mel.forEach(([m, d]) => tone(mtof(m), t + d, d === 0.9 ? 0.8 : 0.14, { type: 'square', gain: 0.08, filter: 3500, echo: d === 0.9 }));
      [60, 64, 67, 72].forEach(m => tone(mtof(m), t + 0.9, 0.9, { type: 'triangle', gain: 0.07 }));
    },
    lose(t) { // sad trombone: wah wah wah waaaah
      const notes = [[293.7, 0, 0.35], [277.2, 0.4, 0.35], [261.6, 0.8, 0.35], [246.9, 1.2, 1.1]];
      notes.forEach(([f, d, len], i) => {
        const o = tone(f, t + d, len, { type: 'sawtooth', gain: 0.14, attack: 0.04, filter: 1100 });
        if (i === 3) {
          const lfo = ctx.createOscillator(); const lg = ctx.createGain();
          lfo.frequency.value = 6; lg.gain.value = 6; lfo.connect(lg); lg.connect(o.frequency); lfo.start(t + d); lfo.stop(t + d + len);
        }
      });
    },
    pop(t) { tone(300, t, 0.08, { gain: 0.2, freqEnd: 1200 }); },
  };

  function play(name, delaySec = 0) {
    if (!ctx || !prefs.sfxOn || !FX[name]) return;
    try { FX[name](ctx.currentTime + 0.01 + delaySec); } catch (e) { /* ignore */ }
  }

  // ---------------------------------------------------------- music sequencer
  // Cheerful bouncy loop in C major. Sections: A (C G Am F) and B (F G Em Am).
  const CH = {
    C: { root: 36, notes: [60, 64, 67] }, G: { root: 43, notes: [59, 62, 67] },
    Am: { root: 45, notes: [57, 60, 64] }, F: { root: 41, notes: [57, 60, 65] }, Em: { root: 40, notes: [59, 64, 67] },
  };
  const _ = null;
  const SONG = [
    { chords: ['C', 'G', 'Am', 'F'], mel: [[76, _, 79, 81, 79, 76, 72, _], [74, _, 79, _, 74, 76, 74, _], [72, 76, 81, _, 79, 76, 74, 72], [74, _, 77, 76, 74, _, 72, _]] },
    { chords: ['C', 'G', 'Am', 'F'], mel: [[84, _, 81, 79, 76, _, 79, _], [83, _, 79, 74, 79, _, 74, _], [81, _, 84, 81, 79, 76, 81, _], [77, 76, 74, 72, 74, _, _, _]] },
    { chords: ['F', 'G', 'Em', 'Am'], mel: [[81, _, 79, 77, 76, _, 72, _], [79, _, 74, 76, 79, 81, 83, _], [84, _, 83, 79, 76, _, 79, _], [81, 79, 76, 74, 72, _, _, _]] },
    { chords: ['F', 'G', 'C', 'C'], mel: [[77, 79, 81, _, 77, _, 72, _], [79, 81, 83, _, 79, _, 74, _], [84, _, 79, _, 76, _, 79, 84], [_, _, _, _, _, _, _, _]] },
  ];
  let mode = 'menu', timer = null, nextTime = 0, step = 0;
  const bpm = () => (mode === 'game' ? 120 : 104);

  function scheduleStep(s, t) {
    const sixteenth = 60 / bpm() / 4;
    const bar = Math.floor(s / 16) % 16;
    const sec = SONG[Math.floor(bar / 4)];
    const ch = CH[sec.chords[bar % 4]];
    const st = s % 16;
    const full = mode === 'game';
    // drums
    if (st === 0 || st === 8 || (full && st === 10)) {
      const o = tone(140, t, 0.16, { gain: full ? 0.55 : 0.3, freqEnd: 45, dest: musicBus });
      o.type = 'sine';
    }
    if (full && (st === 4 || st === 12)) { noise(t, 0.14, { freq: 1800, gain: 0.22, q: 0.7, dest: musicBus }); tone(190, t, 0.07, { type: 'triangle', gain: 0.12, dest: musicBus }); }
    if (full && bar % 4 === 3 && st >= 13) noise(t, 0.08, { freq: 2200, gain: 0.12, dest: musicBus });
    if (st % 2 === 0) noise(t, 0.035, { type: 'highpass', freq: 7000, gain: st % 4 === 2 ? 0.1 : 0.05, dest: musicBus });
    // bass (bouncy)
    if ([0, 3, 6, 8, 11, 14].includes(st)) {
      const m = ch.root + (st === 6 || st === 14 ? 12 : 0) + 12;
      tone(mtof(m), t, sixteenth * 1.6, { type: 'triangle', gain: 0.32, filter: 700, dest: musicBus });
    }
    // off-beat chord stabs
    if (st % 4 === 2) ch.notes.forEach(m => tone(mtof(m), t, sixteenth * 1.2, { type: 'square', gain: 0.022, filter: 1800, dest: musicBus }));
    // melody (8th notes)
    if (st % 2 === 0) {
      const m = sec.mel[bar % 4][st / 2];
      if (m) tone(mtof(m), t, sixteenth * 1.8, { type: full ? 'square' : 'triangle', gain: full ? 0.045 : 0.07, filter: 2600, dest: musicBus, echo: !full });
    }
  }

  function startMusic() {
    if (!ctx || timer) return;
    nextTime = ctx.currentTime + 0.1;
    timer = setInterval(() => {
      // background tabs throttle timers; skip missed beats instead of playing them all at once
      if (nextTime < ctx.currentTime - 0.05) nextTime = ctx.currentTime + 0.05;
      while (nextTime < ctx.currentTime + 0.15) {
        try { scheduleStep(step, nextTime); } catch (e) { /* ignore */ }
        nextTime += 60 / bpm() / 4;
        step = (step + 1) % (16 * 16);
      }
    }, 30);
  }
  function stopMusic() { clearInterval(timer); timer = null; }

  window.Sound = {
    init, play, prefs,
    _test() { const errs = []; for (const k in FX) { try { FX[k](ctx.currentTime + 0.05); } catch (e) { errs.push(k + ': ' + e.message); } } try { for (let s = 0; s < 64; s++) scheduleStep(s, ctx.currentTime + 0.1); mode = 'game'; for (let s = 0; s < 256; s++) scheduleStep(s, ctx.currentTime + 0.1); mode = 'menu'; } catch (e) { errs.push('music: ' + e.message); } return { errs, state: ctx.state, n: Object.keys(FX).length }; },
    setMode(m) { if (m !== mode) { mode = m; } },
    setMusic(on) { prefs.musicOn = on; save(); if (ctx) { applyVolumes(); on ? startMusic() : stopMusic(); } },
    setSfx(on) { prefs.sfxOn = on; save(); applyVolumes(); },
    setVolume(kind, v) { prefs[kind] = v; save(); applyVolumes(); },
  };
})();
