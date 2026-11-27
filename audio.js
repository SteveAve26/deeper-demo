// DEEPER — sound.
// A small mixer on the Web Audio API: sampled one-shots (Kenney packs, public domain / CC0 — see
// audio/KENNEY-LICENSE.txt) layered with sounds synthesized here (torch fire, tomb room tone, the rumble
// that grows with depth, the collapse, the win motifs). play.html drives it through window.AUDIO.
//
// Rules built in (see reports/DEEPER game sound effects.md):
//  - the outcome sound is chosen from (return, stake): a celebration only when the return is MORE than
//    the stake, a plain neutral tone when it is at or below it, and the collapse for a loss;
//  - tension reads only public state (depth/heat), never the hidden collapse room;
//  - every result is also shown on screen; sound is never the only signal; one mute control stops it all.
(function () {
  const AC = window.AudioContext || window.webkitAudioContext;
  const DIR = 'audio/sfx/';
  // background music: path of one looping track (mp3/ogg/m4a), or '' for none. It plays on the music bus,
  // drops away during a collapse and stops with the mute button like everything else.
  const MUSIC = 'audio/music/osiris_tomb_loop.mp3';
  // sound name -> sample files (several = variations, never the same one twice running)
  const FILES = {
    step: ['footstep_concrete_000', 'footstep_concrete_001', 'footstep_concrete_002', 'footstep_concrete_003', 'footstep_concrete_004'],
    rock: ['impactMining_000', 'impactMining_001', 'impactMining_002', 'impactMining_003', 'impactMining_004'],
    thud: ['impactPunch_heavy_000', 'impactPunch_heavy_001'],
    body: ['impactSoft_heavy_000', 'impactSoft_heavy_001'],
    tick: ['impactGeneric_light_000', 'impactGeneric_light_001', 'impactGeneric_light_002'],
    wood: ['impactPlank_medium_000'],
    coin: ['chips-collide-1', 'chips-collide-2', 'chips-collide-3', 'chips-collide-4', 'chip-lay-1', 'chip-lay-2', 'chip-lay-3'],
    coins: ['handleCoins', 'handleCoins2', 'chips-stack-1', 'chips-stack-2', 'chips-stack-3'],
    latch: ['metalLatch'], door: ['doorOpen_1'], creak: ['creak1', 'creak2', 'creak3'], cloth: ['cloth1', 'cloth2', 'cloth3'],
    click: ['click_001'], click2: ['click_002'], select: ['select_001'], sw: ['switch_001'], toggle: ['toggle_001'],
    confirm: ['confirmation_001'], error: ['error_001'], uiTick: ['tick_001'], open: ['open_001'], close: ['close_001'],
  };
  // the scale the game sings in: D "Phrygian dominant", the mode that reads as ancient Egypt
  const SCALE = [0, 1, 4, 5, 7, 8, 10], ROOT = 293.66;   // D4
  const note = i => ROOT * Math.pow(2, (SCALE[((i % 7) + 7) % 7] + 12 * Math.floor(i / 7)) / 12);

  let ctx = null, master, comp, bus = {}, buf = {}, last = {}, beds = null;
  let muted = false, heat = 0, inRound = false, started = false, lastFeed = 0, detailT = null, collapsedUntil = 0;
  let outcomeUntil = 0, duckUntil = 0, musicOn = false, meter = null;   // outcomeUntil: a result is sounding, so background ticks stay out of its way
  let defBus = 'sfx';             // the bus a sound goes to unless it says otherwise; outcome events switch it while they schedule
  const rnd = (a, b) => a + Math.random() * (b - a);

  // ---------- engine ----------
  function boot() {
    if (ctx || !AC) return;
    ctx = new AC();
    comp = ctx.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 4; comp.attack.value = .004; comp.release.value = .2;
    master = ctx.createGain(); master.gain.value = muted ? 0 : .9; master.connect(comp).connect(ctx.destination);
    meter = ctx.createAnalyser(); meter.fftSize = 2048; comp.connect(meter);   // level meter for _meter(), not heard
    for (const [name, v] of [['ui', .5], ['sfx', .85], ['hit', .6], ['win', .85], ['amb', .55], ['music', .45]]) { bus[name] = ctx.createGain(); bus[name].gain.value = v; bus[name].connect(master); }
    load();
  }
  async function load() {
    const all = [...new Set(Object.values(FILES).flat())];
    await Promise.all(all.map(async f => {
      try {
        const data = await (await fetch(DIR + f + '.ogg')).arrayBuffer();
        buf[f] = await new Promise((ok, no) => { const p = ctx.decodeAudioData(data, ok, no); if (p && p.catch) p.catch(no); });
      } catch (e) { /* this browser cannot decode the file: the synthesized layer of each event still plays */ }
    }));
  }
  const now = () => ctx.currentTime;
  /** play a sampled sound; returns false if it is not available */
  function play(name, { vol = 1, rate = 1, vary = .06, at = 0, to = defBus, pan = 0 } = {}) {
    if (!ctx) return false;
    const list = (FILES[name] || []).filter(f => buf[f]); if (!list.length) return false;
    let f = list[(Math.random() * list.length) | 0]; if (list.length > 1 && f === last[name]) f = list[(list.indexOf(f) + 1) % list.length]; last[name] = f;
    const s = ctx.createBufferSource(); s.buffer = buf[f]; s.playbackRate.value = rate * (1 + rnd(-vary, vary));
    const g = ctx.createGain(); g.gain.value = vol;
    let out = g; if (pan && ctx.createStereoPanner) { const p = ctx.createStereoPanner(); p.pan.value = pan; g.connect(p); out = p; }
    s.connect(g); out.connect(bus[to]); s.start(now() + at); return true;
  }
  /** a synthesized note: plucked or held */
  function tone(freq, dur, { type = 'triangle', vol = .2, at = 0, slide = 0, attack = .005, to = defBus, detune = 0 } = {}) {
    if (!ctx) return;
    const t = now() + at, o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t); o.detune.value = detune; if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, slide), t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(bus[to]); o.start(t); o.stop(t + dur + .05);
  }
  let noiseBuf = null;
  function noiseSrc() {
    if (!noiseBuf) { const n = ctx.sampleRate * 2; noiseBuf = ctx.createBuffer(1, n, ctx.sampleRate); const d = noiseBuf.getChannelData(0); for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1; }
    const s = ctx.createBufferSource(); s.buffer = noiseBuf; s.loop = true; s.loopStart = Math.random(); return s;
  }
  /** a burst of filtered noise: dust, debris, rumble */
  function noise(dur, { vol = .3, at = 0, type = 'lowpass', freq = 600, q = .7, sweep = 0, attack = .01, to = defBus } = {}) {
    if (!ctx) return;
    const t = now() + at, s = noiseSrc(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    f.type = type; f.frequency.setValueAtTime(freq, t); f.Q.value = q; if (sweep) f.frequency.exponentialRampToValueAtTime(Math.max(30, sweep), t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(bus[to]); s.start(t); s.stop(t + dur + .05);
  }

  // ---------- beds: torch fire, tomb room tone, the rumble ----------
  function startBeds() {
    if (beds || !ctx) return;
    beds = {};
    // torch: a steady low roar plus irregular crackles
    { const s = noiseSrc(), f = ctx.createBiquadFilter(), g = ctx.createGain(); f.type = 'bandpass'; f.frequency.value = 420; f.Q.value = .5; g.gain.value = .0001;
      const lfo = ctx.createOscillator(), lg = ctx.createGain(); lfo.frequency.value = 7.3; lg.gain.value = .035; lfo.connect(lg).connect(g.gain); lfo.start();
      s.connect(f).connect(g).connect(bus.amb); s.start(); beds.fire = g; }
    // room tone: very low air, and a faint drone on the game's root note
    { const s = noiseSrc(), f = ctx.createBiquadFilter(), g = ctx.createGain(); f.type = 'lowpass'; f.frequency.value = 140; g.gain.value = .0001; s.connect(f).connect(g).connect(bus.amb); s.start(); beds.air = g;
      const d = ctx.createGain(); d.gain.value = .0001; d.connect(bus.music);
      for (const [fr, v] of [[ROOT / 4, 1], [ROOT / 4 * 1.5, .5], [ROOT / 2 * 1.002, .25]]) { const o = ctx.createOscillator(), og = ctx.createGain(); o.type = 'sine'; o.frequency.value = fr; og.gain.value = v; o.connect(og).connect(d); o.start(); }
      const lfo = ctx.createOscillator(), lg = ctx.createGain(); lfo.frequency.value = .09; lg.gain.value = .02; lfo.connect(lg).connect(d.gain); lfo.start(); beds.drone = d; }
    // rumble: silent at the entrance, rises with depth
    { const s = noiseSrc(), f = ctx.createBiquadFilter(), g = ctx.createGain(); f.type = 'lowpass'; f.frequency.value = 70; f.Q.value = 1.2; g.gain.value = .0001; s.connect(f).connect(g).connect(bus.amb); s.start(); beds.rumble = g; beds.rumbleF = f; }
    startMusic(); applyBeds(1.5); crackle(); detail();
  }
  let musicEl = null, musicG = null;
  function startMusic() {         // streamed, not decoded up front, so a long track costs no load time
    if (!MUSIC || musicEl || !ctx) return;
    musicEl = new Audio(MUSIC); musicEl.loop = true; musicEl.preload = 'auto';
    musicG = ctx.createGain(); musicG.gain.value = .0001;
    ctx.createMediaElementSource(musicEl).connect(musicG).connect(bus.music);
    // while the track really plays, the synthesized drone steps aside so two tonal beds never fight
    musicEl.addEventListener('playing', () => { musicOn = true; applyBeds(2); });
    musicEl.addEventListener('error', () => { musicOn = false; applyBeds(2); });
    musicEl.play().catch(() => {});
  }
  /** an outcome is sounding: pull the music and drone down by about 12 dB for `sec` seconds */
  function duck(sec) { if (!ctx) return; duckUntil = now() + sec; applyBeds(.08); setTimeout(() => applyBeds(1.2), sec * 1000 + 60); }
  function applyBeds(time = .6) {
    if (!beds) return;
    const t = now(), down = t < collapsedUntil, ducked = t < duckUntil;
    beds.fire.gain.setTargetAtTime(down ? .02 : .1, t, time);
    beds.air.gain.setTargetAtTime(inRound ? .5 : .32, t, time);
    beds.drone.gain.setTargetAtTime(down || musicOn ? .0001 : (inRound ? .075 : .05) * (ducked ? .25 : 1), t, time);
    beds.rumble.gain.setTargetAtTime(inRound && !down ? .08 + heat * heat * .85 : .0001, t, time);
    beds.rumbleF.frequency.setTargetAtTime(60 + heat * 90, t, time);
    if (musicG) musicG.gain.setTargetAtTime(down ? .04 : ducked ? .15 : .6, t, down || ducked ? .12 : Math.max(time, 1.2));
  }
  function crackle() {
    if (!ctx) return;
    if (ctx.state === 'running' && now() > collapsedUntil) noise(rnd(.02, .06), { vol: rnd(.04, .13), type: 'highpass', freq: rnd(1500, 4200), attack: .002, to: 'amb' });
    setTimeout(crackle, rnd(60, 420));
  }
  function detail() {            // the tomb settling: a creak or a sift of sand at long, uneven intervals
    clearTimeout(detailT);
    detailT = setTimeout(() => { if (ctx && ctx.state === 'running' && now() > collapsedUntil) { if (Math.random() < .5) play('creak', { vol: .18, rate: rnd(.6, .85), to: 'amb', pan: rnd(-.7, .7) }); else noise(rnd(.5, 1.1), { vol: .05, type: 'bandpass', freq: rnd(2500, 5000), q: .6, attack: .15, to: 'amb' }); } detail(); }, rnd(6000, 19000));
  }

  // ---------- win motifs ----------
  function pluck(i, at, vol = .2, dur = .5) { tone(note(i), dur, { type: 'triangle', vol, at }); tone(note(i) * 2, dur * .6, { type: 'sine', vol: vol * .35, at, detune: 6 }); }
  function coinsBurst(n, span, at = 0) {
    for (let i = 0; i < n; i++) { const t = at + Math.pow(Math.random(), 1.4) * span; if (!play('coin', { vol: rnd(.25, .55), rate: rnd(1.1, 1.7), at: t, pan: rnd(-.8, .8) })) tone(rnd(2400, 4200), .07, { type: 'sine', vol: .05, at: t }); }
    play('coins', { vol: .55, at: at + .05 }); play('coins', { vol: .45, at: at + span * .45, rate: 1.15 });
  }
  function winMotif(mult, at) {
    if (mult < 2) { [7, 9, 11].forEach((n, k) => pluck(n, at + k * .09, .2)); }
    else if (mult < 10) { [7, 9, 11, 14].forEach((n, k) => pluck(n, at + k * .1, .22)); pluck(7, at + .42, .16, .9); pluck(11, at + .42, .14, .9); }
    else if (mult < 50) { [7, 8, 9, 11, 12, 14].forEach((n, k) => pluck(n, at + k * .09, .22)); [7, 11, 14, 18].forEach(n => pluck(n, at + .62, .17, 1.4)); noise(1.2, { vol: .05, type: 'highpass', freq: 6000, at: at + .6, attack: .05 }); }
    else { [7, 8, 9, 11, 12, 14, 15, 16, 18].forEach((n, k) => pluck(n, at + k * .085, .22)); for (let r = 0; r < 3; r++)[7, 11, 14, 18, 21].forEach(n => pluck(n, at + .85 + r * .55, .16 - r * .03, 1.6)); noise(2.4, { vol: .06, type: 'highpass', freq: 6000, at: at + .8, attack: .08 }); }
  }

  // ---------- the game's events ----------
  const A = {
    get ready() { return !!ctx; },
    /** testing aid: is the sound engine running, and how many sample files decoded */
    _stats() { return { state: ctx ? ctx.state : 'none', loaded: Object.keys(buf).length, wanted: new Set(Object.values(FILES).flat()).size, muted, heat, inRound, music: musicEl ? { paused: musicEl.paused, time: musicEl.currentTime, duration: musicEl.duration, error: musicEl.error && musicEl.error.code, gain: musicG.gain.value } : null }; },
    /** testing aid: peak and RMS of the final output over the last ~43 ms, in dBFS */
    _meter() { if (!meter) return null; const d = new Float32Array(meter.fftSize); meter.getFloatTimeDomainData(d); let pk = 0, sq = 0; for (const v of d) { pk = Math.max(pk, Math.abs(v)); sq += v * v; } const db = x => +(20 * Math.log10(Math.max(x, 1e-6))).toFixed(1); return { peak: db(pk), rms: db(Math.sqrt(sq / d.length)) }; },
    /** call from the first click or key press: browsers keep sound off until the player acts */
    unlock() { boot(); if (!ctx) return; if (ctx.state !== 'running') ctx.resume(); if (!started) { started = true; startBeds(); } },
    setMuted(m) { muted = m; if (ctx) master.gain.setTargetAtTime(m ? 0 : .9, now(), .03); },
    setHeat(h) { heat = Math.max(0, Math.min(1, h || 0)); applyBeds(.8); },
    setRound(on) { inRound = on; if (!on) heat = 0; applyBeds(.5); },

    tap() { if (!play('click', { vol: .5, to: 'ui', vary: .02 })) tone(660, .05, { type: 'square', vol: .06, to: 'ui' }); },
    /** a switch (turbo, sound): higher for on, lower for off, so the direction is audible */
    toggle(on = true) { if (!play('toggle', { vol: .5, to: 'ui', rate: on ? 1.12 : .86, vary: 0 })) tone(on ? 760 : 520, .05, { type: 'square', vol: .06, to: 'ui' }); },
    /** stake changed: the pitch follows the stake level. moved=false means the press did nothing (already at the limit) */
    bet(idx, max, moved = true) { if (!moved) return A.denied(); tone(note(idx - 2), .09, { type: 'triangle', vol: .22, to: 'ui' }); play('tick', { vol: .4, to: 'ui', rate: 1.4 }); },
    /** the press was refused (not enough balance, control locked): short, low, neutral; never a win or loss sound */
    denied() { if (!play('error', { vol: .22, to: 'ui', vary: .02 })) tone(180, .09, { type: 'square', vol: .05, to: 'ui' }); },
    /** a panel opens or closes (help, verify) */
    card(open) { if (!play(open ? 'open' : 'close', { vol: .42, to: 'ui' })) tone(open ? 520 : 390, .06, { type: 'triangle', vol: .08, to: 'ui' }); },
    /** a toast with plain information (credits topped up) */
    notify() { if (!play('uiTick', { vol: .3, to: 'ui', rate: .9 })) tone(880, .05, { type: 'sine', vol: .06, to: 'ui' }); },
    /** the result card is dismissed: the same plain click after a win or a loss, nothing that invites another round */
    dismiss() { A.tap(); },

    /** PLAY: the stake is committed — a stone latch, the torch flares */
    roundStart() { play('latch', { vol: .5, rate: .8 }); play('door', { vol: .25, rate: .7, at: .05 }); tone(ROOT / 2, .5, { type: 'sawtooth', vol: .05, slide: ROOT / 2 * 1.5 }); noise(.5, { vol: .07, type: 'bandpass', freq: 500, sweep: 1400, attack: .05 }); },
    /** GO DEEPER pressed: immediate confirm, then the run */
    deeperPress() { play('select', { vol: .65, to: 'ui' }); play('cloth', { vol: .3 }); noise(.35, { vol: .06, type: 'bandpass', freq: 700, sweep: 1600, attack: .08 }); },
    step() { if (!play('step', { vol: rnd(.3, .42), rate: rnd(.92, 1.08) })) tone(170, .06, { type: 'sine', vol: .1, slide: 90 }); },
    /** a room survived: one more step up a ladder of notes that never comes to rest */
    roomCleared(n) { const i = Math.min(n - 1, 13); pluck(i, 0, .15, .35); play('tick', { vol: .35, rate: 1 + i * .03 }); },
    /** a pebble drops from the ceiling */
    pebble(big) { play('rock', { vol: big ? .3 : rnd(.08, .2), rate: big ? rnd(.9, 1.1) : rnd(1.5, 2.3), pan: rnd(-.8, .8) }); if (big) noise(.5, { vol: .04, type: 'bandpass', freq: 3000, attack: .05 }); },

    /** the vault comes down. cardAt = seconds until the result card appears */
    collapse(cardAt = 1.75) {
      if (!ctx) return;
      collapsedUntil = now() + 6; outcomeUntil = now() + cardAt + 1; applyBeds(.15); defBus = 'hit';
      play('rock', { vol: .9, rate: .55 }); noise(.25, { vol: .35, type: 'highpass', freq: 1800, attack: .003 });                 // the crack
      tone(72, 1.3, { type: 'sine', vol: .5, slide: 26, at: .08 }); noise(1.6, { vol: .5, freq: 220, sweep: 60, at: .08 });        // the boom
      for (const [t, r] of [[.45, .5], [.7, .42], [.95, .55], [1.2, .4], [1.5, .48], [1.85, .44], [2.2, .5]]) { play('rock', { vol: rnd(.5, .8), rate: r, at: t, pan: rnd(-.7, .7) }); play('thud', { vol: .5, rate: rnd(.5, .7), at: t }); tone(rnd(46, 62), .35, { type: 'sine', vol: .28, slide: 30, at: t }); }
      noise(2.6, { vol: .16, type: 'bandpass', freq: 2400, q: .5, sweep: 900, at: .3, attack: .3 });                                // debris and dust
      play('body', { vol: .6, at: .55 }); play('wood', { vol: .4, at: .78, rate: .8 }); play('tick', { vol: .25, at: .95, rate: .7 });   // he falls; the torch clatters
      noise(2.2, { vol: .05, type: 'highpass', freq: 5000, at: 2.2, attack: .6 });                                                  // dust settling
      tone(196, .5, { type: 'sine', vol: .12, slide: 147, at: cardAt });                                                           // the result: one plain low tone
      defBus = 'sfx';
      setTimeout(() => applyBeds(1.5), 6100);
    },
    /**
     * ESCAPE pressed. The celebration is chosen from what he actually takes home:
     * more than the stake -> motif and coins scaled to the multiple; at or below the stake -> a plain tone only.
     */
    escape(ret, stake, cardAt = .95) {
      if (!ctx) return;
      play('confirm', { vol: .5, to: 'ui' });
      if (!(ret > stake)) { outcomeUntil = now() + cardAt + .5; tone(note(4), .25, { type: 'sine', vol: .12, at: cardAt }); return; }
      pluck(7, 0, .14, .3);                                              // the ladder comes home to its root note: wins only
      const m = ret / stake, tier = m < 2 ? 0 : m < 10 ? 1 : m < 50 ? 2 : 3;
      outcomeUntil = now() + cardAt + [.6, 1.2, 2.2, 3.4][tier];
      if (tier >= 2) duck(cardAt + [0, 0, 2.2, 3.4][tier]);            // big wins get the room to themselves
      bus.win.gain.setValueAtTime([.5, .68, .85, 1][tier], now()); defBus = 'win';
      coinsBurst([10, 22, 40, 60][tier], [.7, 1.1, 1.5, 2.2][tier], .12);
      winMotif(m, cardAt);
      defBus = 'sfx';
    },
    /**
     * One of two bets is taken out while the round goes on. A plain confirm; coins only once what has been
     * paid out already beats the whole round's stake, so a take at or below the total stake is never celebrated.
     */
    take(paid, stake) { if (!ctx) return; play('confirm', { vol: .45, to: 'ui' }); if (paid > stake) { bus.win.gain.setValueAtTime(.5, now()); defBus = 'win'; coinsBurst(8, .5, .05); defBus = 'sfx'; } },
    jackpot() { if (!ctx) return; outcomeUntil = now() + 4; duck(4); bus.win.gain.setValueAtTime(1, now()); for (let k = 0; k < 14; k++) pluck(7 + k, k * .08, .2, .5); for (let r = 0; r < 4; r++)[7, 11, 14, 18, 21].forEach(n => pluck(n, 1.2 + r * .6, .17, 1.8)); coinsBurst(80, 3, .2); },
    /** another player's result in the live feed: barely there, and never more than a few a second */
    feedTick() { if (!ctx || now() - lastFeed < .35 || now() < outcomeUntil) return; lastFeed = now(); play('uiTick', { vol: .06, to: 'ui', rate: rnd(1.2, 1.5) }); },
  };

  // the first gesture anywhere turns sound on; keep listening, because phones suspend it again
  for (const ev of ['pointerdown', 'keydown', 'touchend']) addEventListener(ev, () => A.unlock(), { passive: true });
  document.addEventListener('visibilitychange', () => { if (!ctx) return; if (document.hidden) { ctx.suspend(); if (musicEl) musicEl.pause(); } else { ctx.resume().catch(() => {}); if (musicEl) musicEl.play().catch(() => {}); } });
  window.AUDIO = A;
})();
