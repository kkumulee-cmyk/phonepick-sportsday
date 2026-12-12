/* 사운드 엔진 — 오디오 파일 없이 Web Audio API로 BGM·효과음을 실시간 합성 (저작권 걱정 없음) */
window.PPSound = (() => {
  let ctx = null, master, comp, bgmBus, sfxBus, noiseBuf;
  const opts = { bgm: true, sfx: true, bgmVol: 0.5, sfxVol: 0.8 };
  const m2f = (m) => 440 * Math.pow(2, (m - 69) / 12);

  function init(existing) {
    if (ctx) return ctx;
    ctx = existing || new (window.AudioContext || window.webkitAudioContext)();
    comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 4;
    master = ctx.createGain(); master.gain.value = 0.9;
    master.connect(comp); comp.connect(ctx.destination);
    bgmBus = ctx.createGain(); bgmBus.connect(master);
    sfxBus = ctx.createGain(); sfxBus.connect(master);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    applyOpts();
    return ctx;
  }
  const ready = () => ctx && ctx.state === 'running';
  function unlock() { init(); return ctx.resume(); }

  function setOptions(o) { Object.assign(opts, o || {}); applyOpts(); }
  function applyOpts() {
    if (!ctx) return;
    bgmBus.gain.setTargetAtTime(opts.bgm ? opts.bgmVol * 1.1 : 0, ctx.currentTime, 0.1);
    sfxBus.gain.setTargetAtTime(opts.sfx ? opts.sfxVol : 0, ctx.currentTime, 0.05);
  }

  // ---------- 기본 음원 ----------
  function tone(freq, t, dur, o = {}) {
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = o.type || 'sine';
    osc.frequency.setValueAtTime(freq, t);
    if (o.slideTo) osc.frequency.exponentialRampToValueAtTime(o.slideTo, t + (o.slideTime || dur));
    if (o.detune) osc.detune.value = o.detune;
    if (o.vibrato) {
      const lfo = ctx.createOscillator(), lg = ctx.createGain();
      lfo.frequency.value = o.vibrato; lg.gain.value = o.vibDepth || freq * 0.03;
      lfo.connect(lg); lg.connect(osc.frequency); lfo.start(t); lfo.stop(t + dur + 0.1);
    }
    const a = o.attack ?? 0.005, peak = o.gain ?? 0.3;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + a);
    if (o.sustain) g.gain.setValueAtTime(peak, t + dur - (o.release ?? 0.05));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    let node = osc;
    if (o.lp) { const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = o.lp; f.Q.value = o.q || 0.7; osc.connect(f); node = f; }
    node.connect(g); g.connect(o.bus || sfxBus);
    osc.start(t); osc.stop(t + dur + 0.05);
  }
  function noise(t, dur, o = {}) {
    const src = ctx.createBufferSource(); src.buffer = noiseBuf; src.loop = true;
    const f = ctx.createBiquadFilter(); f.type = o.filter || 'highpass'; f.frequency.value = o.freq || 6000; f.Q.value = o.q || 0.7;
    const g = ctx.createGain(); const peak = o.gain ?? 0.2;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + (o.attack ?? 0.002));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f); f.connect(g); g.connect(o.bus || sfxBus);
    src.start(t, Math.random() * 0.5); src.stop(t + dur + 0.05);
  }
  const kick = (t, bus, gain = 0.9) => tone(150, t, 0.32, { slideTo: 42, slideTime: 0.12, gain, bus });
  const snare = (t, bus, gain = 0.35) => { noise(t, 0.16, { filter: 'bandpass', freq: 2200, q: 0.6, gain, bus }); tone(190, t, 0.08, { type: 'triangle', gain: gain * 0.6, bus }); };
  const hat = (t, bus, gain = 0.08, open = false) => noise(t, open ? 0.2 : 0.045, { freq: 8000, gain, bus });
  const crash = (t, bus = sfxBus, gain = 0.35) => noise(t, 1.8, { freq: 5000, gain, bus, attack: 0.003 });

  // ---------- BGM (16분음표 스텝 시퀀서) ----------
  // 화음: [근음 MIDI, 'M'|'m']. 모든 곡은 이 프로젝트를 위해 만든 단순한 루프입니다.
  const SONGS = {
    lobby: { // 산뜻한 대기실 (F장조, 104BPM)
      bpm: 104, chords: [[53, 'M'], [50, 'm'], [46, 'M'], [48, 'M']],
      kick: [0, 8, 10], snare: [4, 12], hat: [2, 6, 10, 14], hatGain: 0.05,
      bass: [0, 3, 8, 11], bassType: 'triangle', bassGain: 0.32,
      stab: [4, 12], stabGain: 0.06,
      arp: [0, 2, 4, 6, 8, 10, 12, 14], arpGain: 0.06, arpType: 'sine', arpOct: 24,
    },
    game: { // 경기 중 (A단조, 140BPM, 4비트 킥)
      bpm: 140, chords: [[57, 'm'], [53, 'M'], [48, 'M'], [55, 'M']],
      kick: [0, 4, 8, 12], snare: [4, 12], hat: [2, 6, 10, 14], hatGain: 0.07, hat16: true,
      bass: [0, 2, 4, 6, 8, 10, 12, 14], bassType: 'sawtooth', bassGain: 0.16, bassLp: 600, bassOctJump: true,
      stab: [], arp: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15], arpGain: 0.035, arpType: 'square', arpOct: 24, arpLp: 2400,
    },
    victory: { // 결과·시상식 (C장조, 118BPM)
      bpm: 118, chords: [[48, 'M'], [55, 'M'], [57, 'm'], [53, 'M']],
      kick: [0, 8], snare: [4, 12], hat: [2, 6, 10, 14], hatGain: 0.05,
      bass: [0, 6, 8], bassType: 'triangle', bassGain: 0.4, pad: true,
      stab: [4, 12], stabGain: 0.05, arp: [0, 3, 6, 8, 11, 14], arpGain: 0.12, arpType: 'triangle', arpOct: 36,
    },
  };
  let cur = null, songGain = null, step = 0, bar = 0, nextT = 0, arpI = 0, timer = null, intensity = 0;

  function setBgm(name) {
    if (!ctx) return;
    const want = name && SONGS[name] ? name : null;
    if (cur && want === cur.name) return;
    if (songGain) { const g = songGain; g.gain.setTargetAtTime(0, ctx.currentTime, 0.25); setTimeout(() => g.disconnect(), 2000); }
    songGain = null; cur = null;
    if (!want) return;
    songGain = ctx.createGain(); songGain.gain.value = 0; songGain.connect(bgmBus);
    songGain.gain.setTargetAtTime(1, ctx.currentTime, 0.3);
    cur = { name: want, ...SONGS[want] };
    step = 0; bar = 0; arpI = 0; intensity = 0;
    nextT = ctx.currentTime + 0.08;
    if (!timer) timer = setInterval(schedule, 25);
  }
  const setIntensity = (v) => (intensity = v);

  function schedule() {
    if (!cur || !ctx) return;
    const spb = 60 / cur.bpm / 4; // 16분음표 길이
    while (nextT < ctx.currentTime + 0.12) {
      playStep(cur, step, bar, nextT, spb);
      nextT += spb;
      if (++step === 16) { step = 0; bar++; }
    }
  }
  function playStep(s, st, b, t, spb) {
    const bus = songGain;
    const [root, q] = s.chords[b % s.chords.length];
    const tones = q === 'm' ? [0, 3, 7] : [0, 4, 7];
    if (s.kick.includes(st)) kick(t, bus, st === 10 ? 0.5 : 0.8);
    if (s.snare.includes(st)) snare(t, bus, 0.22);
    if (s.hat.includes(st)) hat(t, bus, s.hatGain, st === 14 && b % 2 === 1);
    else if (s.hat16 && intensity > 0) hat(t, bus, s.hatGain * 0.6);
    if (s.bass.includes(st)) {
      const up = s.bassOctJump && st % 4 === 2 ? 12 : 0;
      tone(m2f(root - 12 + up), t, spb * 1.8, { type: s.bassType, gain: s.bassGain, lp: s.bassLp, bus });
    }
    if (s.stab.includes(st)) tones.forEach((iv) => tone(m2f(root + 12 + iv), t, spb * 1.5, { type: 'square', gain: s.stabGain, lp: 1800, bus }));
    if (s.pad && st === 0) tones.forEach((iv) => tone(m2f(root + 12 + iv), t, spb * 16, { type: 'sawtooth', gain: 0.05, lp: 1200, attack: 0.3, sustain: true, release: 0.4, bus }));
    if (s.arp.includes(st)) {
      const n = tones[arpI % 3] + (Math.floor(arpI / 3) % 2) * 12;
      arpI++;
      tone(m2f(root + s.arpOct + n), t, spb * 1.6, { type: s.arpType, gain: s.arpGain * (intensity ? 1.3 : 1), lp: s.arpLp, bus });
    }
    if (intensity > 0 && st % 4 === 0 && s.name === 'game') noise(t, spb * 0.8, { filter: 'bandpass', freq: 1200 + st * 200, gain: 0.04, bus });
  }

  // ---------- 효과음 ----------
  const T = () => ctx.currentTime + 0.01;
  const SFX = {
    beep: () => tone(880, T(), 0.18, { type: 'square', gain: 0.18, lp: 3000 }),
    go: () => { const t = T(); tone(1320, t, 0.5, { type: 'square', gain: 0.2, lp: 4000, sustain: true }); tone(660, t, 0.5, { type: 'square', gain: 0.12, lp: 3000, sustain: true }); },
    whistle: () => { // 시작 호루라기 (짧게 두 번)
      const t = T();
      [0, 0.22].forEach((d, i) => {
        tone(2600, t + d, i ? 0.45 : 0.16, { gain: 0.07, vibrato: 28, vibDepth: 120, sustain: true, release: 0.04 });
        noise(t + d, i ? 0.45 : 0.16, { filter: 'bandpass', freq: 2600, q: 3, gain: 0.03 });
      });
    },
    endWhistle: () => { // 종료 호루라기 (길게 세 번)
      const t = T();
      [0, 0.35, 0.7].forEach((d, i) => tone(2500, t + d, i === 2 ? 0.8 : 0.25, { gain: 0.07, vibrato: 30, vibDepth: 140, sustain: true, release: 0.05 }));
    },
    fanfare: () => { // 팡파르 (자체 작곡 짧은 모티프)
      const t = T(), b = 0.13;
      const notes = [[60, 0, 1], [64, 1, 1], [67, 2, 1], [72, 3, 3.5], [67, 7, 1], [72, 8, 6]];
      notes.forEach(([m, at, len]) => [0, 7].forEach((det, i) =>
        tone(m2f(m + (i ? -12 : 0)), t + at * b, len * b + 0.1, { type: 'sawtooth', gain: i ? 0.07 : 0.11, lp: 2600, attack: 0.02, sustain: true, release: 0.08, detune: det })));
      crash(t + 8 * b, sfxBus, 0.18);
    },
    pop: () => { const t = T(); noise(t, 0.12, { filter: 'lowpass', freq: 3000, gain: 0.5 }); tone(300, t, 0.1, { slideTo: 60, gain: 0.35 }); },
    join: () => tone(700, T(), 0.09, { slideTo: 1400, slideTime: 0.06, gain: 0.08, type: 'triangle' }),
    chime: () => { const t = T(); tone(1568, t, 0.6, { gain: 0.1 }); tone(2093, t + 0.08, 0.8, { gain: 0.08 }); },
    ding: () => { const t = T(); tone(m2f(76), t, 0.7, { gain: 0.16, type: 'triangle' }); tone(m2f(72), t + 0.35, 0.9, { gain: 0.16, type: 'triangle' }); },
    tick: () => tone(1100, T(), 0.05, { gain: 0.12, type: 'square', lp: 2500 }),
    tickHi: () => tone(1500, T(), 0.07, { gain: 0.16, type: 'square', lp: 3000 }),
    clap: (dur = 2.6, gain = 0.35) => { // 박수 (짧은 잡음을 무작위로 많이)
      const t = T();
      for (let i = 0; i < dur * 45; i++) {
        const at = t + Math.random() * dur, fade = 1 - (at - t) / dur * 0.6;
        noise(at, 0.03 + Math.random() * 0.03, { filter: 'bandpass', freq: 900 + Math.random() * 1600, q: 1.2, gain: gain * fade * (0.5 + Math.random() * 0.5) });
      }
    },
    cheer: () => { // 환호 (박수 + 함성 느낌의 대역 잡음)
      SFX.clap(3, 0.32);
      const t = T();
      noise(t, 2.6, { filter: 'bandpass', freq: 700, q: 0.8, gain: 0.2, attack: 0.4 });
      noise(t + 0.1, 2.4, { filter: 'bandpass', freq: 1600, q: 1, gain: 0.06, attack: 0.5 });
    },
    drumroll: (dur = 2.4) => {
      const t = T(), n = Math.floor(dur / 0.045);
      for (let i = 0; i < n; i++) noise(t + i * 0.045, 0.06, { filter: 'bandpass', freq: 2000, q: 0.7, gain: 0.05 + (i / n) * 0.22 });
      kick(t + dur, sfxBus, 0.9); crash(t + dur);
    },
    win: () => { SFX.fanfare(); setTimeout(() => SFX.cheer(), 300); },
  };
  function play(name, ...args) {
    if (!ready() || !opts.sfx || !SFX[name]) return;
    SFX[name](...args);
  }

  /** 녹음/디버그용: 최종 출력 MediaStream */
  function tap() { const d = ctx.createMediaStreamDestination(); comp.connect(d); return d.stream; }

  return { tap, init, unlock, ready, setOptions, setBgm, setIntensity, play, get ctx() { return ctx; } };
})();
