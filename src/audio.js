// Recordings where a real one exists, the rest worked out in code.
import { clamp } from './track.js';
import { store } from './store.js';
import { recordings, STRIKES } from './recorded.js';
import { crickets, leaves, pawls, rain, space, TEETH, throng, thunder, tyres } from './samples.js';
export const BRAKES = { hot: 4, cool: .7, max: 5 }; // seconds of braking before they squeal, how fast that wears off, and the most they remember
export class Sound {
  constructor() { this.muted = store.get('loam.mute') === '1'; }
  start() {
    if (this.c) return this.c.resume(); const C = window.AudioContext || window.webkitAudioContext; if (!C) return; const c = new C();
    this.wire(c);
  }
  wire(c) {
    this.c = c; const at = (v, to) => { const g = c.createGain(); g.gain.setValueAtTime(v, 0); g.connect(to); return g; }; // levels are set as events: Firefox forgets a plain `.value` and starts from full volume
    // everything ends in one gentle compressor, so a crash in front of a full crowd is loud without breaking up
    const squash = c.createDynamicsCompressor(), end = at(.95, c.destination); for (const [k, v] of [['threshold', -17], ['knee', 14], ['ratio', 3.2], ['attack', .004], ['release', .16]]) squash[k].value = v; squash.connect(end);
    this.main = at(this.muted ? 0 : .7, squash); this.out = at(0, this.main); this.line = at(1, this.main); // `out` is the race, `line` the starter, who is heard while the race is still silent
    // the place itself: what you do yourself echoes a little, what happens further away echoes more
    const echo = (valley) => { const v = c.createConvolver(), g = at(valley ? .03 : .1, this.out2 ||= at(1, this.main)); v.normalize = false; v.buffer = space(c, valley); v.connect(g); return { v, g }; }; this.woods = echo(false); this.valley = echo(true); this.verb = at(1, this.woods.v); this.verb.connect(this.valley.v); const own = at(.1, this.verb); this.out.connect(own);
    const pan = (to) => { const p = c.createStereoPanner?.(); if (!p) return { in: at(1, to), pan: null }; p.connect(to); return { in: p, pan: p.pan }; }; this.panner = pan;
    { const q = pan(this.out), v = at(.35, this.verb); this.crowd = at(1, q.in); this.crowd.connect(v); this.crowdPan = q.pan; }
    const b = (this.noise = c.createBuffer(1, c.sampleRate * 2, c.sampleRate)), d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const loop = (type, f, q, to = this.out) => { const s = c.createBufferSource(), fl = c.createBiquadFilter(), g = c.createGain(); s.buffer = b; s.loop = true; fl.type = type; fl.frequency.value = f; fl.Q.value = q; g.gain.setValueAtTime(0, 0); s.connect(fl).connect(g).connect(to); s.start(); return { g, fl }; };
    const play = (buf, to = this.out, rate = 1) => { const s = c.createBufferSource(), fl = c.createBiquadFilter(), g = c.createGain(); s.buffer = buf; s.loop = true; s.playbackRate.value = rate; fl.type = 'lowpass'; fl.frequency.value = 18000; g.gain.setValueAtTime(0, 0); s.connect(fl).connect(g).connect(to); s.start(0, Math.random() * buf.duration); return { g, fl, s }; };
    const ground = tyres(c); this.tyres = Object.fromEntries(Object.entries(ground).map(([k, b]) => [k, play(b)])); this.skid = play(ground.trail, this.out, .8); this.film = loop('highpass', 3200, .4); // film: water thrown off the tread
    const L = pan(this.out), R = pan(this.out); L.pan?.setValueAtTime(-.8, 0); R.pan?.setValueAtTime(.8, 0); this.wind = [loop('lowpass', 400, .3, L.in), loop('lowpass', 460, .3, R.in)];
    this.rainS = play(rain(c), this.main); this.leaves = play(leaves(c)); this.crickets = play(crickets(c)); this.roll = thunder(c); this.damper = loop('bandpass', 900, 1.1);
    // three riders near you can be heard by themselves: their tyres, their freehub, where they are
    this.mates = [0, 1, 2].map(() => { const q = pan(this.out), v = at(.25, this.verb), bus = at(1, q.in); bus.connect(v); return { pan: q.pan, tyre: play(ground.trail, bus, .9 + Math.random() * .25), hub: null, bus, who: null }; });
    const voice = (type, filters) => { const o = c.createOscillator(), g = c.createGain(); o.type = type; o.frequency.value = 20; g.gain.setValueAtTime(0, 0); for (const [t, f, q, a] of filters) { const fl = c.createBiquadFilter(), k = c.createGain(); fl.type = t; fl.frequency.value = f; fl.Q.value = q; k.gain.value = a; o.connect(fl).connect(k).connect(g); } g.connect(this.out); o.start(); return { o, g }; };
    this.crowdL = loop('bandpass', 620, .8, this.crowd); this.crowdH = loop('bandpass', 1500, 1, this.crowd); // murmur and roar
    this.applause = this.hands(c); this.shot = this.gun(c);
    { const n = 900, re = new Float32Array(n), im = new Float32Array(n); for (let i = 1; i < n; i++) im[i] = .012 * (i % 3 ? 1 : 1.5); this.teeth = c.createPeriodicWave(re, im, { disableNormalization: true }); } // freehub: pawls dropping off teeth, a train of sharp clicks ringing in the hub shell
    const ratchet = () => { const h = voice('sawtooth', [['bandpass', 2700, 5, 1], ['bandpass', 4600, 7, .8], ['bandpass', 7400, 6, .5]]); h.o.setPeriodicWave(this.teeth); return h; }; { const g = at(0, this.out), v = at(.12, this.verb); g.connect(v); this.hub = { g, clicks: pawls(c), next: 0, tooth: 0 }; } for (const m of this.mates) { m.hub = ratchet(); m.hub.g.disconnect(); m.hub.g.connect(m.bus); }
    // wet rotors: a detuned howl with a fast flutter, so it gobbles rather than beeps
    this.howl = voice('sawtooth', [['bandpass', 380, 4, 1], ['bandpass', 760, 6, .5], ['bandpass', 1250, 6, .15]]); const lfo = c.createOscillator(), dep = c.createGain(); lfo.frequency.value = 27; dep.gain.value = 14; lfo.connect(dep).connect(this.howl.o.frequency); lfo.start();
    this.real = {}; this.unpacked = recordings(c).then((r) => this.settle(r, play));
  }
  /** the recordings are unpacked: they take over from the made-up sounds */
  settle(r, play) {
    this.real = r; const c = this.c, swap = (node, b, k = 1) => { if (!b || !node) return; const s = c.createBufferSource(), v = c.createGain(); s.buffer = b; s.loop = true; v.gain.setValueAtTime(k, 0); s.connect(v).connect(node.fl); s.start(0, Math.random() * b.duration); node.s?.stop(); node.s?.disconnect(); node.s = s; };
    swap(this.tyres.trail, r.tyres, 1.5); swap(this.tyres.rock, r.tyres, 1.5); swap(this.skid, r.tyres, 1.7); for (const m of this.mates) swap(m.tyre, r.tyres, 1.5); swap(this.rainS, r.rain, 2.4);
    if (r.birds) this.birds = play(r.birds); this.gathered = Promise.resolve().then(() => { if (!r.cheer) return; this.roar = play(throng(c, r.cheer), this.crowd); this.talk = play(throng(c, r.cheer, { T: 17, n: 200, low: .8, high: 1.08, long: .9, level: .1, dull: 2600 }), this.crowd); }); /* the hum of a crowd: hundreds of scraps on top of each other, too many to make out a word */ if (r.howl) this.wail = play(r.howl);
  }
  /** a recording played once. `rate` changes its pitch, `from` and `t` take a piece out of it */
  once(name, v, { rate = 1, delay = 0, from = 0, t = 0 } = {}) {
    const have = this.real?.[name], b = Array.isArray(have) ? have[Math.floor(Math.random() * have.length)] : have; if (!this.c || !b) return false; const c = this.c, n = c.currentTime + delay, s = c.createBufferSource(), g = c.createGain(); s.buffer = b; s.playbackRate.setValueAtTime(rate, 0); g.gain.setValueAtTime(v, 0); g.gain.setValueAtTime(v, n);
    if (t) g.gain.setTargetAtTime(0, n + t, .06); s.connect(g).connect(this.to || this.out); s.start(n, from); if (t) s.stop(n + t + .4); return true;
  }
  mute() { this.muted = !this.muted; store.set('loam.mute', this.muted ? '1' : '0'); this.soften(this.soft ?? 1); return this.muted; }
  /** the game steps back while someone is talking */
  soften(k) { this.soft = k; if (this.c) this.main.gain.setTargetAtTime(this.muted ? 0 : .7 * k, this.c.currentTime, this.muted ? .01 : .12); }
  /** on the start line: nothing is heard but rain and the starter, until `open` */
  hush() { if (!this.c) return; const g = this.out.gain, n = this.c.currentTime; g.cancelScheduledValues(0); g.setValueAtTime(0, n); }
  open(after = 0, t = .02) { if (!this.c) return; const g = this.out.gain, n = this.c.currentTime; g.cancelScheduledValues(n); g.setValueAtTime(0, n); g.setTargetAtTime(1, n + after, t); }
  /** Play what `f` plays from a place in the world: quieter, duller and more echoing with distance, on the side it is on. `near` is how far it carries. */
  from(p, f, near = 7) {
    if (!this.c || !p) return f(); const c = this.c, e = this.ear, was = this.to; if (!e) return f(); const { d, side, back } = this.whereIs(p), n = c.currentTime, a = c.createGain(), l = c.createBiquadFilter(), q = this.panner(this.out), v = c.createGain(); a.gain.setValueAtTime(near / (near + d), n); l.type = 'lowpass'; l.frequency.value = (600 + 15000 * Math.exp(-d / 45)) * (back ? .75 : 1); q.pan?.setValueAtTime(side, n); v.gain.setValueAtTime(Math.min(1, .15 + d / 45), n);
    a.connect(l).connect(q.in); l.connect(v).connect(this.verb); this.to = a; try { f(); } finally { this.to = was; }
  }
  whereIs(p) { const e = this.ear, dx = p.x - e.x, dz = p.z - e.z, d = Math.hypot(dx, dz, (p.y ?? e.y) - e.y); return { d, side: clamp((dx * e.rx + dz * e.rz) / (d + 1.5), -1, 1) * .9, back: dx * -e.rz + dz * e.rx > 0 }; }
  /** something solid rung by a blow: metal, stone or wood depending on its pitches */
  ring(freqs, t, v, delay = 0, type = 'sine') { freqs.forEach((f, i) => this.tone(f * (.97 + Math.random() * .06), t / (1 + i * .45), v / (1 + i * .6), type, f * .985, delay)); }
  clank(v, delay = 0) { if (this.once('metal', v * 2.6, { rate: 1 + Math.random() * .5, delay, t: .3 })) return; this.ring([395, 910, 1480, 2360, 3710], .16 + Math.random() * .1, v, delay); this.sweep(3600, 1800, .03, v * 1.6, 1.2, delay); } // a bike hitting the ground
  grit(n, v, t, delay = 0) { for (let i = 0; i < n; i++) { const d = delay + Math.random() ** 1.6 * t; this.sweep(2400 + Math.random() * 3600, 1500, .012 + Math.random() * .02, v * (.3 + Math.random()), 2.5, d); } } // stones and soil coming down again
  /** birds: they keep to the trees, and stay quiet in the rain and near a crowd */
  bird(e, dusk) {
    if (this.birds) return; // real ones are singing
    const a = Math.random() * 6.283, d = 14 + Math.random() * 34, p = { x: e.x + Math.sin(a) * d, z: e.z + Math.cos(a) * d, y: e.y + 6 + Math.random() * 8 }, u = Math.random(), k = .9 + Math.random() * .2;
    this.from(p, () => {
      if (u < .3) { let t = 0; for (let i = 0; i < 13; i++) { const f = (5300 - i * 190) * k; this.tone(f, .05, .085, 'sine', f * .8, t); t += .115 - i * .004; } this.tone(3600 * k, .1, .1, 'sine', 5200 * k, t); this.tone(5200 * k, .12, .09, 'sine', 3000 * k, t + .1); } // chaffinch: runs down the scale and signs off
      else if (u < .55) { for (let i = 0; i < 4 + Math.random() * 3; i++) { this.tone(4700 * k, .1, .09, 'sine', 4600 * k, i * .3); this.tone(3500 * k, .13, .08, 'sine', 3450 * k, i * .3 + .13); } } // great tit: "tea-cher, tea-cher"
      else if (u < .72) { let t = 0; for (let i = 0; i < 9; i++) { const f = (2200 + Math.random() * 2400) * k; this.tone(f, .06 + Math.random() * .12, .075, 'sine', f * (.7 + Math.random() * .7), t); t += .08 + Math.random() * .16; } } // a blackbird making it up
      else if (u < .84) { for (let i = 0; i < 15; i++) { this.tone(880 * k, .03, .3 * Math.exp(-i * .09), 'triangle', 620 * k, i * .052); } } // woodpecker
      else { [0, .42].forEach((t, i) => this.tone((i ? 505 : 625) * k, .24, .17, 'sine', (i ? 495 : 610) * k, t)); } // cuckoo
    }, 34);
  }
  /** a countdown pip */
  pip() { if (!this.c) return; const c = this.c, n = c.currentTime, o = c.createOscillator(), g = c.createGain(); o.type = 'triangle'; o.frequency.value = 520; g.gain.setValueAtTime(0, n); g.gain.linearRampToValueAtTime(.32, n + .015); g.gain.setValueAtTime(.32, n + .12); g.gain.linearRampToValueAtTime(0, n + .2); o.connect(g).connect(this.line); o.start(n); o.stop(n + .21); }
  tone(f, t = .12, v = .2, type = 'sine', to = f, delay = 0) { if (!this.c) return; const c = this.c, n = c.currentTime + delay, o = c.createOscillator(), g = c.createGain(); o.type = type; o.frequency.setValueAtTime(f, n); o.frequency.exponentialRampToValueAtTime(to, n + t); g.gain.setValueAtTime(v, n); g.gain.exponentialRampToValueAtTime(.001, n + t); o.connect(g).connect(this.to || this.out); o.start(n); o.stop(n + t); }
  hiss(f, t, v, delay = 0) { if (!this.c) return; const c = this.c, n = c.currentTime + delay, s = c.createBufferSource(), l = c.createBiquadFilter(), g = c.createGain(); s.buffer = this.noise; l.type = 'lowpass'; l.frequency.value = f; g.gain.setValueAtTime(v, n); g.gain.exponentialRampToValueAtTime(.001, n + t); s.connect(l).connect(g).connect(this.to || this.out); s.start(n, Math.random()); s.stop(n + t); }
  // --- the crowd
  /** one voice shouting: pitch glides f0 > f1 > f2 through a mouth shape */
  shout(f0, f1, f2, t, v, [a, b], delay = 0) {
    if (!this.c) return; const c = this.c, n = c.currentTime + delay, o = c.createOscillator(), g = c.createGain(); o.type = 'sawtooth'; o.frequency.setValueAtTime(f0, n); o.frequency.linearRampToValueAtTime(f1, n + t * .35); o.frequency.linearRampToValueAtTime(f2, n + t);
    g.gain.setValueAtTime(.001, n); g.gain.linearRampToValueAtTime(v, n + t * .18); g.gain.setValueAtTime(v, n + t * .55); g.gain.linearRampToValueAtTime(.001, n + t);
    for (const [f, k] of [[a, 1], [b, .5]]) { const l = c.createBiquadFilter(), m = c.createGain(); l.type = 'bandpass'; l.frequency.value = f; l.Q.value = 5; m.gain.value = k; o.connect(l).connect(m).connect(g); } g.connect(this.to || this.out); o.start(n); o.stop(n + t);
  }
  /** somebody in the crowd: a man, a woman or a child, with a mouth to match */
  body() { const u = Math.random(), m = u < .42 ? 1 : u < .82 ? 1.22 : 1.5; return { p: (m === 1 ? 135 : m < 1.3 ? 235 : 330) * (.85 + Math.random() * .35), m }; }
  /** a handful of people cheering at once: a soft swell of breathy noise, no single voice to be heard */
  cheer(v, d = 0) { if (this.real?.cheer) { const D = this.real.cheer.duration; for (let i = 0; i < 2; i++) this.once('cheer', v * 1.5, { rate: .78 + Math.random() * .36, delay: d + Math.random() * .25, from: Math.random() * (D - 1.6), t: .5 + Math.random() * .7 }); return; } const f = 700 + Math.random() * 500; this.sweep(f, f * 1.7, .5 + Math.random() * .4, v, .8, d); this.sweep(f * 2.2, f * 2.6, .5, v * .4, .8, d + .08); }
  whistle(v, d = 0) { const f = 2100 + Math.random() * 700; this.tone(f * .8, .16, v, 'sine', f * 1.25, d); this.tone(f * 1.25, .3 + Math.random() * .25, v, 'sine', f * .85, d + .17); this.sweep(f * 1.3, f, .3, v * .5, 6, d + .1); } // through the fingers
  /** `notes` held together through a brassy throat: an air horn, or a car honking from the car park */
  honk(notes, t, v, d = 0, throat = 1500) {
    if (!this.c) return; const c = this.c, n = c.currentTime + d, g = c.createGain(), l = c.createBiquadFilter(); l.type = 'lowpass'; l.frequency.value = throat; l.Q.value = 1.2; g.gain.setValueAtTime(.001, n); g.gain.linearRampToValueAtTime(v, n + .025); g.gain.setValueAtTime(v, n + t - .05); g.gain.linearRampToValueAtTime(.001, n + t); l.connect(g).connect(this.to || this.out);
    for (const f of notes) { const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.setValueAtTime(f * .94, n); o.frequency.linearRampToValueAtTime(f, n + .04); o.connect(l); o.start(n); o.stop(n + t); }
  }
  airhorn(v, d = 0) { const f = 440 + Math.random() * 90, n = Math.random() < .5 ? 1 : 3; if (this.real?.horn) { const rate = .9 + Math.random() * .2, call = [[.5], [.14, .14, .5], [.3, .7], [.12, .12, .12, .12, .5]][Math.floor(Math.random() * 4)]; let at = d; for (const t of call) { this.once('horn', v * 1.6, { rate, delay: at, t }); at += t + .1; } return; } for (let i = 0; i < n; i++) this.honk([f, f * 1.007, f * 1.26], n > 1 && i < 2 ? .16 : .6 + Math.random() * .4, v * .45, d + i * .22, 2300); }
  car(v, d = 0) { const f = 330 + Math.random() * 60, n = 2 + Math.floor(Math.random() * 2); for (let i = 0; i < n; i++) this.honk([f, f * 1.25], i === n - 1 ? .34 : .13, v * .55, d + i * .21, 950); }
  /** twenty people clapping, each at their own pace, as one endless loop */
  hands(c) {
    const T = 6, b = c.createBuffer(1, c.sampleRate * T, c.sampleRate), x = b.getChannelData(0), len = Math.floor(c.sampleRate * .02);
    for (let who = 0; who < 20; who++) { const beats = Math.round(T * (2.6 + Math.random() * 1.8)), gap = T / beats, off = Math.random() * gap, loud = .25 + Math.random() * .75, w = 2 * Math.PI * (900 + Math.random() * 1300) / c.sampleRate; // cupped or flat palms
      for (let k = 0; k < beats; k++) { const at = Math.floor((off + (k + (Math.random() - .5) * .16) * gap + T) % T * c.sampleRate), v = loud * (.7 + Math.random() * .3); for (let i = 0; i < len; i++) x[(at + i) % x.length] += v * Math.exp(-i / (len * .16)) * ((Math.random() * 2 - 1) * .6 + Math.sin(w * i) * .5) * .3; } }
    const s = c.createBufferSource(), g = c.createGain(); s.buffer = b; s.loop = true; g.gain.setValueAtTime(0, 0); s.connect(g).connect(this.crowd); s.start(); return g;
  }
  yes(v) { const p = 165 + Math.random() * 45; this.shout(p, p * 1.45, p * 1.1, .34, v, [520, 1950]); this.sweep(6200, 5400, .34, v * 1.1, 1.2, .27); } // "yesss!"
  angry(v) { const p = 120 + Math.random() * 25; this.shout(p * 1.25, p * 1.15, p * .75, .5, v, [640, 1080]); [.3, .9].forEach((d) => this.tone(130, .07, v * .8, 'triangle', 70, d)); } // "argh", and a fist on the bars
  clap(v, d = 0) { this.sweep(1500 + Math.random() * 900, 1100, .035, v, 1.6, d); }
  /** each bell has its own size and arm: rung steadily for a few seconds, or shaken in a hurry */
  cowbell(v) { if (this.real?.cowbell) { const rate = .62 + Math.random() * .75, quick = Math.random() < .5, gap = quick ? .13 + Math.random() * .04 : .27 + Math.random() * .1, n = quick ? 8 + Math.floor(Math.random() * 10) : 5 + Math.floor(Math.random() * 6); for (let i = 0; i < n; i++) this.once('cowbell', v * 4 * (i % 2 ? .7 : 1) * (.8 + Math.random() * .3), { rate: rate * (i % 2 ? 1.015 : 1), delay: i * gap * (.95 + Math.random() * .1), from: STRIKES[Math.floor(Math.random() * STRIKES.length)], t: gap * .9 }); return; } const f = 520 + Math.random() * 240, n = 5 + Math.floor(Math.random() * 6); for (let i = 0; i < n; i++) { const d = i * (.13 + Math.random() * .02); this.tone(f, .11, v, 'square', f * .99, d); this.tone(f * 1.505, .08, v * .7, 'square', f * 1.5, d); } }
  /** the rescue helicopter: blades thudding through a low roar, a turbine whining on top */
  chopper(k) {
    if (!this.c || (!k && !this.heli)) return; const c = this.c, n = c.currentTime;
    if (!this.heli) { const g = c.createGain(), src = c.createBufferSource(), low = c.createBiquadFilter(), chop = c.createGain(), beat = c.createOscillator(), dep = c.createGain(), jet = c.createOscillator(), jg = c.createGain(); g.gain.setValueAtTime(0, n); src.buffer = this.noise; src.loop = true; low.type = 'lowpass'; low.frequency.value = 340; low.Q.value = 1.2; chop.gain.value = .5; beat.type = 'sawtooth'; beat.frequency.value = 12.5; dep.gain.value = -.5; beat.connect(dep).connect(chop.gain); src.connect(low).connect(chop).connect(g); jet.type = 'triangle'; jet.frequency.value = 1240; jg.gain.value = .012; jet.connect(jg).connect(g); g.connect(this.main); for (const o of [src, beat, jet]) o.start(); this.heli = { g, low, nodes: [src, beat, jet] }; }
    const h = this.heli; if (!k) { h.quiet = (h.quiet || 0) + 1; if (h.quiet > 90) { h.nodes.forEach((o) => o.stop()); h.g.disconnect(); this.heli = null; return; } } else h.quiet = 0; h.g.gain.setTargetAtTime(k * k * .8, n, .08); h.low.frequency.setTargetAtTime(160 + 420 * k, n, .1);
  }
  pistol() { if (!this.c) return; const s = this.c.createBufferSource(); s.buffer = this.shot; const g = this.c.createGain(); g.gain.setValueAtTime(this.real?.shot ? 1.35 : 1.7, 0); s.connect(g).connect(this.line); s.start(); const was = this.to; this.to = this.line; this.once('shot', 1.1, { rate: 1.35 }); this.to = was; } // a sharp crack over a real shot, heard while the race is still silent
  /** the starter's gun: an instant crack across every pitch, a short hard body, then the shot rolling back off the hills */
  gun(c) {
    const R = c.sampleRate, b = c.createBuffer(1, R * 1.6, R), x = b.getChannelData(0), N = () => Math.random() * 2 - 1, back = [[.085, .3, .45], [.17, .24, .35], [.29, .17, .25], [.46, .11, .18], [.7, .06, .13]]; let low = 0, dull = 0, was = 0;
    for (let i = 0; i < x.length; i++) {
      const t = i / R, w = N(); low += (w - low) * .45; const crisp = w - was * .6; was = w; // `low` is the bark, `crisp` the snap
      let v = crisp * 1.6 * Math.exp(-t / .006) + low * 2.4 * Math.exp(-t / .028) + Math.sin(2 * Math.PI * (210 * t + 14 * (1 - Math.exp(-t / .012)))) * .9 * Math.exp(-t / .03);
      let far = low * .1 * Math.exp(-t / .38) * Math.min(1, t / .03); for (const [d, a, k] of back) if (t > d) far += w * a * Math.exp(-(t - d) / (.03 + d * .12)) * (k + .3); dull += (far - dull) * .3; v = Math.tanh(v * 1.7) + dull * 1.5; // echoes lose their edge on the way
      x[i] = v * Math.min(1, (x.length - i) / (R * .2));
    }
    let top = 0; for (const v of x) top = Math.max(top, Math.abs(v)); for (let i = 0; i < x.length; i++) x[i] *= 1.38 / top; return b; // as loud as it can be without breaking up
  }
  /** riders shoving: a grunt each in their own voice, and tempers go if it carries on. `who` tells the voices apart, `k` is how hard and near */
  scrap(k, who = 0, d = 0) {
    if (!this.c || k < .04) return; const n = this.c.currentTime, t = (this.tempers ||= new Map()), was = t.get(who) || { at: n, hot: 0 }, hot = clamp(was.hot - (n - was.at) * .14, 0, 1.2) + .3; t.set(who, { at: n, hot });
    const p = 104 + ((who * 37) % 5) * 11, m = 1 + ((who * 53) % 4) * .05, v = .1 + k * .2;
    this.shout(p * 1.35, p * 1.15, p * .8, .17 + k * .1, v, [520 * m, 1050 * m], d); this.sweep(900, 420, .16, v * 1.3, 1, d + .03); if (hot < .55) return; // "uhh"
    const e = d + .26 + Math.random() * .12, r = Math.random(); if (r < .38) this.shout(p * 1.7, p * 2.1, p * 1.5, .3, v, [500 * m, 1900 * m], e); // "hey!"
    else if (r < .7) { this.shout(p * 1.6, p * 1.9, p * 1.7, .16, v, [470 * m, 820 * m], e); this.shout(p * 1.8, p * 1.7, p * 1.2, .16, v, [340 * m, 2150 * m], e + .13); } // "oi!"
    else { this.shout(p * 1.25, p * 1.45, p * .75, .55, v, [640 * m, 1150 * m], e); this.shout(p * .63, p * .72, p * .4, .5, v * .7, [420 * m, 900 * m], e + .02); } // "rrraagh"
  }
  /** going down: a short startled "waah!", and the wind knocked out on landing */
  yell(k, who = 0) {
    if (k < .04) return; const p = 150 + ((who * 37) % 5) * 14, m = 1 + ((who * 53) % 4) * .05, v = .26 * k, t = .3 + Math.random() * .16;
    this.shout(p * 1.5, p * 2.15, p * 1.35, t, v, [760 * m, 1280 * m], .02); this.shout(p * .85, p * .8, p * .55, .2, v * .9, [500 * m, 980 * m], t + .16); this.sweep(1100, 500, .2, v * 1.2, 1, t + .16);
  }
  /** a hot rotor singing: one thin, very high, slightly trembling note */
  squeak(v) {
    if (!this.c) return; const c = this.c, n = c.currentTime, t = .35 + Math.random() * .5, f = 5200 + Math.random() * 900, g = c.createGain(), lfo = c.createOscillator(), dep = c.createGain(); g.gain.setValueAtTime(0, n); g.gain.linearRampToValueAtTime(v, n + .08); g.gain.setValueAtTime(v, n + t * .7); g.gain.linearRampToValueAtTime(0, n + t); g.connect(this.to || this.out); lfo.frequency.value = 31; dep.gain.value = 50; lfo.connect(dep); lfo.start(n); lfo.stop(n + t);
    const o = c.createOscillator(); o.type = 'sine'; o.frequency.setValueAtTime(f * .97, n); o.frequency.linearRampToValueAtTime(f * 1.03, n + t); dep.connect(o.frequency); o.connect(g); o.start(n); o.stop(n + t);
  }
  /** a hand bell swung hard: two notes, the clapper hitting both sides */
  bell(k) { if (k < .03) return; for (let i = 0; i < 9; i++) { const d = i * .23, v = k * .2 * (1 - i * .07), f = i % 2 ? 1175 : 1245; this.tone(f, .8, v, 'sine', f * .998, d); this.tone(f * 2.76, .35, v * .45, 'sine', f * 2.75, d); this.tone(f * 5.4, .09, v * .3, 'triangle', f * 5.3, d); } }
  /** one of the people standing near you does something */
  someone(f) { const p = this.faces?.length ? this.faces[Math.floor(Math.random() * this.faces.length)] : null; p ? this.from({ x: p.x, z: p.z }, f, 16) : f(); }
  react(e, x) {
    const k = this.near || 0; if (k < .08) return; const many = (a, b) => a + Math.round(k * b), roar = (n, up = 1) => { this.surge = Math.max(this.surge || 0, up); for (let i = 0; i < Math.min(n, 4); i++) this.someone(() => this.cheer(.06 + k * .07, Math.random() * .6)); };
    if (e === 'crash' || e === 'chain' || e === 'puncture' || (e === 'msg' && x.text === 'landed sideways!')) { // a gasp, then a sinking "ohh" of breath
      this.sweep(700, 2600, .3, .1 + k * .3, 1.2); this.surge = 0; for (let i = 0; i < many(2, 3); i++) this.sweep(900, 480, .7, .05 + k * .06, .8, .2 + Math.random() * .2);
    } else if (e === 'remount') { roar(many(1, 2), .4); for (let i = 0; i < many(6, 14); i++) this.clap(.12 + k * .15, i * .11 + Math.random() * .04); } // back up: they clap you on
    else if (e === 'pass') { roar(x.sprint ? many(4, 7) : 1, x.sprint ? 1.3 : .3); if (x.sprint) { this.cowbell(.03 + k * .03); this.cowbell(.03 + k * .03); } }
    else if (e === 'whip') { roar(many(4, 8), 1.5); this.cowbell(.03 + k * .03); this.whistle(.02 + k * .025, .3); this.airhorn(.025 + k * .03, .5); }
    else if ((e === 'land' && x.air > .4) || e === 'lap' || e === 'finish' || (e === 'msg' && x.text === 'whip!')) { roar(many(3, 6)); if (e === 'finish' || e === 'lap') this.airhorn(.03 + k * .035, .4); }
  }
  /** one sound per event: 'go' is the starter's pistol, 'bell' the last lap */
  play(e, x = {}) {
    if (x.at) { const { at, ...rest } = x; return this.from(at, () => this.play(e, { ...rest, theirs: true })); } if (!x.theirs) this.react(e, x);
    if (e === 'shift') { this.sweep(5200, 3900, .014, .7, 2); this.ring([2350, 3900], .04, .05); this.sweep(3100, 2000, .022, .55, 2.4, .055); this.tone(230, .03, .07, 'triangle', 160, .058); } else if (e === 'rock') { const k = clamp(x.sev * .11, .14, .7); this.tone(118, .13, k * 1.1, 'sine', 46); this.ring([640, 1130, 1870], .045, k * .35, 0, 'triangle'); this.sweep(700, 260, .09, k * 1.8, .9); this.grit(Math.round(2 + x.sev * .5), k * .5, .2, .02); if (x.sev > 5) this.ring([1960, 3120], .3, k * .07, .01); } else if (e === 'splash') { this.sweep(900, 3200, .16, clamp(x.v * .2, .3, 1.5), .8); this.sweep(2600, 1100, .3, clamp(x.v * .11, .2, .9), .8, .07); } else if (e === 'rail') { this.sweep(1500, 420, .22, .3 + x.k * .8, 1.6); this.tone(95, .12, .2 + x.k * .15, 'triangle', 45); } else if (e === 'skidsave') { this.sweep(1900, 700, .45, .9, .8); this.grit(14, .4, .5, .05); [.5, .62].forEach((d) => this.ring([520, 1240], .06, .1, d)); this.sweep(1500, 520, .7, .22, .9, .55); }
    else if (e === 'root') { this.tone(92, .1, .5, 'sine', 52); this.sweep(480, 190, .08, 1, 1); this.ring([310, 520], .05, .13, .004, 'triangle'); }
    else if (e === 'land') { const k = clamp(x.impact * .13, .1, 1); this.tone(74, .24, k, 'sine', 36); this.tone(150, .09, k * .6, 'triangle', 60); this.sweep(520, 170, .16, k * 2.2, .7); this.grit(Math.round(k * 22), k * .45, .35, .03); if (x.impact > 3.5) { this.ring([520, 1240, 2280], .07, k * .13, .02); [.05, .1, .17].forEach((d, i) => this.sweep(2700, 1900, .02, k / (1 + i), 3, d)); } } else if (e === 'crash') { this.once('body', .8, { rate: .85 + Math.random() * .2 }); this.once('body', .4, { rate: 1.05, delay: .42 }); [[0, 1], [.21, .65], [.4, .4], [.62, .2]].forEach(([d, k]) => { d += Math.random() * .05 * (d ? 1 : 0); this.tone(98, .2, .6 * k, 'sine', 40, d); this.sweep(620, 190, .14, 1.4 * k, .7, d); }); this.clank(.2, .03); this.clank(.13, .27 + Math.random() * .06); this.clank(.08, .55 + Math.random() * .1); this.sweep(1500, 420, .8, .75, .7, .06); this.grit(26, .3, 1, .08); for (let i = 0; i < 16; i++) this.sweep(3400, 2700, .008, .28 * (1 - i / 18), 4, .75 + .02 * i + .0045 * i * i); }
    else if (e === 'cut') { this.hiss(6200, 1.6, .1); } else if (e === 'puncture') { this.tone(150, .09, .4, 'triangle', 70); this.tone(140, .09, .3, 'triangle', 65, .16); this.ring([900, 2100], .05, .12, .02); } else if (e === 'pickup') { this.tone(660, .1, .15); this.tone(990, .16, .15, 'sine', 990, .08); } else if (e === 'drank' || e === 'ate') this.tone(520, .12, .1, 'sine', 700);
    else if (e === 'surge') { this.sweep(260, 620 + 260 * x.k, .28, .1 + .1 * x.k, .8); this.tone(92, .1, .1 * x.k, 'sine', 60); } else if (e === 'pump') { this.hiss(1100, .3, .22); this.tone(150, .12, .08, 'sine', 90); } else if (e === 'link') { this.tone(1900, .04, .14, 'square', 1300); this.tone(620, .07, .1, 'triangle', 400, .05); } else if (e === 'cork') { this.tone(780, .05, .4, 'sine', 170); this.hiss(1800, .06, .5); if (x.first) for (let i = 0; i < 4; i++) this.sweep(3400 - i * 300, 1900, .95, .34 - i * .06, .8, .05 + i * .75); } else if (e === 'trophy') [[523, 0], [523, .16], [523, .3], [698, .44], [880, .72], [1047, 1]].forEach(([f, d]) => { this.tone(f, d < .4 ? .13 : .42, .13, 'triangle', f, d); this.tone(f / 2, d < .4 ? .13 : .42, .07, 'square', f / 2, d); }); else if (e === 'angry' || e === 'yes') { if (x.k > .02) this[e](x.k * .3); } else if (e === 'beep') this.pip(); else if (e === 'go') { this.pistol(); this.open(.45, .3); } else if (e === 'bell') this.bell(x.k); else if (e === 'lap' || e === 'finish') [0, .12, .24].forEach((d, i) => this.tone([523, 659, 784][i], .25, .16, 'triangle', [523, 659, 784][i], d)); else if (e === 'thunder' && this.once('thunder', 1.5, { rate: .85 + Math.random() * .25, delay: .25 + Math.random() * 1.1 })) { /* a real one */ } else if (e === 'thunder') { const s = this.c?.createBufferSource(); if (s) { s.buffer = this.roll; s.playbackRate.value = .8 + Math.random() * .35; const g = this.c.createGain(); g.gain.value = 1.5; s.connect(g).connect(this.out); s.start(this.c.currentTime + .25 + Math.random() * 1.1); } }
    else if (e === 'hop') { this.sweep(420, 1300, .13, .1 * (x.k || 1), 1.2); this.sweep(1800, 700, .05, .06, 3, .03); }
    else if (e === 'strain') [0, .05, .11, .17].forEach((d) => { this.sweep(2100, 900, .05, .9, 4, d); this.tone(240, .04, .16, 'square', 150, d); }); else if (e === 'chain') { this.tone(1900, .07, .4, 'square', 320); this.sweep(4200, 1200, .12, 1.4, 2); for (let i = 0; i < 7; i++) this.tone(1500 - i * 90, .03, .13, 'square', 900, .1 + i * .045); } else if (e === 'rut') { this.tone(x.out ? 120 : 85, .12, .22, 'sine', 55); this.sweep(700, 300, .14, .25, 1.5); } else if (e === 'wheel') { this.sweep(520, 260, .16 + x.k * .14, .5 + x.k * .9, 3); this.tone(92, .14, .16 + x.k * .3, 'square', 60); if (x.k > .5) this.hiss(2400, .12, .35); } else if (e === 'shoulder') { this.tone(150, .11, .3 + .35 * x.k, 'triangle', 65); this.hiss(650, .1, .3 + .4 * x.k); this.sweep(1500, 700, .12, .5 * x.k, 1.2, .03); } else if (e === 'whip') this.sweep(350, 1500, .3, 1.1, .9);
  }
  /** filtered noise that sweeps from one pitch to another */
  sweep(f0, f1, t, v, q = 1.4, delay = 0) { if (!this.c) return; const c = this.c, n = c.currentTime + delay, s = c.createBufferSource(), l = c.createBiquadFilter(), g = c.createGain(); s.buffer = this.noise; l.type = 'bandpass'; l.Q.value = q; l.frequency.setValueAtTime(f0, n); l.frequency.exponentialRampToValueAtTime(f1, n + t); g.gain.setValueAtTime(.001, n); g.gain.exponentialRampToValueAtTime(v, n + t * .2); g.gain.exponentialRampToValueAtTime(.001, n + t); s.connect(l).connect(g).connect(this.to || this.out); s.start(n, Math.random()); s.stop(n + t); }
  /** a suspension stroke: oil squeezed one way, then the slower hiss back; a knock if it runs out of travel */
  stroke({ end, v }, hard) {
    if (end === 'bottom') { this.tone(240, .08, .36, 'triangle', 120); this.sweep(1500, 700, .06, .45); return; }
    if (end === 'rear' && hard) { [0, .045, .1].forEach((d, i) => this.sweep(2600, 1900, .025, clamp(v * .7, .2, 1.3) / (i + 1), 3, d)); return; } // no shock: the chain slaps the frame instead
    const k = clamp(v / 3, .08, 1); this.sweep(1300, 3300, .09, 1.1 * k); this.sweep(3600, 1900, .16, .5 * k, 1.4, .09); this.tone(end === 'front' ? 330 : 260, .05, .2 * k, 'triangle', 170);
  }
  /** one leg pushing down: shoe, crank and bottom bracket; creaks when the gear is heavy */
  push(k) { this.sweep(300, 520, .11, .35 + .35 * k, 1); this.tone(190, .035, .07 + .1 * k, 'triangle', 120); if (k > .75) this.sweep(1150, 900, .06, .5, 9, .04); }
  /** one half of a heartbeat; the harmonics keep it audible on laptop speakers */
  thump(v, delay = 0) { this.tone(105, .13, .5 * v, 'sine', 46, delay); this.tone(170, .07, .16 * v, 'triangle', 80, delay); this.hiss(240, .06, .35 * v, delay); }
  /** a strained "hrngh": a buzzy voice through two vowel filters, plus breath */
  groan(k = 1) {
    if (!this.c) return; const c = this.c, n = c.currentTime, t = .34 + k * .2 + Math.random() * .08, f0 = 98 + Math.random() * 16 + k * 14, o = c.createOscillator(), lfo = c.createOscillator(), dep = c.createGain(), env = c.createGain();
    o.type = 'sawtooth'; o.frequency.setValueAtTime(f0 * .88, n); o.frequency.linearRampToValueAtTime(f0 * 1.12, n + t * .3); o.frequency.exponentialRampToValueAtTime(f0 * .74, n + t);
    lfo.frequency.value = 23 + Math.random() * 8; dep.gain.value = 5 * k; lfo.connect(dep).connect(o.frequency); // vocal roughness
    env.gain.setValueAtTime(.0001, n); env.gain.exponentialRampToValueAtTime(1.2 * k, n + .07); env.gain.setValueAtTime(1.2 * k, n + t * .45); env.gain.exponentialRampToValueAtTime(.001, n + t); env.connect(this.to || this.out);
    for (const [f, q, g] of [[430 + Math.random() * 130, 5, 1.3], [980 + Math.random() * 160, 7, .7], [2350, 8, .18]]) { const b = c.createBiquadFilter(), a = c.createGain(); b.type = 'bandpass'; b.frequency.value = f; b.Q.value = q; a.gain.value = g; o.connect(b).connect(a).connect(env); }
    o.start(n); lfo.start(n); o.stop(n + t); lfo.stop(n + t); this.hiss(1500, t * .8, .07 * k, t * .55); this.groans = (this.groans || 0) + 1;
  }
  chainFix() { for (let i = 0; i < 12; i++) this.tone(1500 + (i % 3) * 160, .025, .07, 'square', 1100, 1.7 + i * .16); this.tone(700, .06, .25, 'square', 260, 3.7); for (let i = 0; i < 14; i++) this.tone(1900, .015, .05, 'square', 1500, 4.4 + i * .06); }
  wheelChange() { [1.75, 1.9].forEach((d) => this.tone(1900, .04, .1, 'square', 1300, d)); this.tone(150, .1, .3, 'triangle', 60, 3.45); for (let i = 0; i < 7; i++) this.tone(1500 + i * 60, .03, .08, 'square', 1200, 3.7 + i * .11); this.tone(120, .12, .3, 'sine', 50, 5.65); }
  /** `scene`: { ear: the camera { x, y, z, rx, rz (to its right) }, others: riders, woods: 0..1, wood: on planks, faces: people near, kind: weather } */
  update(r, w, crowd, on, bike, scene = {}) { // not before the clock runs: Firefox lets a fade at time zero replace the silence set at time zero, and starts it from full volume
    if (!this.c?.currentTime) return; const n = this.c.currentTime, set = (p, v, k = .06) => p?.setTargetAtTime(v, n, k), v = on ? r.v : 0, roll = r.state === 'ride' && !r.air, el = Math.min(.1, Math.max(0, n - (this.crowdT ?? n))), chance = (perSecond) => Math.random() < perSecond * el; this.crowdT = n; // same rate at any frame rate
    this.ear = scene.ear || this.ear; const trees = scene.woods ?? .5; set(this.woods.g.gain, .05 + .09 * trees, .5); set(this.valley.g.gain, .035 - .025 * trees, .5);
    // tyres: a texture for each surface, quicker with speed. Near silent on smooth trail, they speak up on rough ground and when they let go
    const skid = clamp((r.sliding ? .7 : 0) + (r.spinning ? .5 : 0) + Math.abs(r.slipF || 0) * .5, 0, 1), on_ = scene.wood && r.surface === 'trail' ? 'wood' : r.surface, pace = clamp(v / 13, 0, 1.2), rough = clamp(r.bump, 0, .6);
    for (const [k, t] of Object.entries(this.tyres)) { set(t.g.gain, roll && k === on_ ? pace * ({ trail: .1, rock: .34, grass: .24, mud: .3, wood: .5 }[k] + rough * .5) : 0); set(t.s.playbackRate, this.real.tyres && (k === 'trail' || k === 'rock') ? (k === 'rock' ? .62 : .75) + v * .035 : .55 + v * .055, .1); set(t.fl.frequency, 900 + v * 420, .1); }
    set(this.skid.g.gain, roll ? skid * clamp(v / 6, 0, 1) * .62 : 0, .03); set(this.skid.s.playbackRate, .6 + v * .045 + skid * .2); set(this.film.g.gain, roll ? (w.wet || 0) * pace * .035 : 0);
    if (on && roll && on_ === 'trail' && v > 3 && chance(v * .16)) this.sweep(3000 + Math.random() * 3500, 2200, .014, .1 + Math.random() * .16, 3); // a stone flicked up
    // air: rises with the square of speed, a little different in each ear, and gusts on its own
    const gust = .5 + .5 * Math.sin(n * .37) * Math.sin(n * .23 + 2), rush = clamp(v / 16, 0, 1.2) ** 2; this.wind.forEach((q, i) => { const sway = .8 + .2 * Math.sin(n * (1.3 + i * .4) + i * 2); set(q.g.gain, on ? rush * .3 * sway + (w.wind || 0) * .018 * gust : 0, .12); set(q.fl.frequency, 260 + v * 48 + i * 60, .1); });
    set(this.rainS.g.gain, w.rain * .5, .3); set(this.rainS.fl.frequency, 5000 + 9000 * (1 - trees), .5); set(this.leaves.g.gain, on ? trees * (.05 + (w.wind || .6) * .13 * (.35 + .65 * gust)) : 0, .4);
    const dusk = scene.kind === 'dusk', dry = !(w.rain > .15); set(this.crickets.g.gain, on && dusk && dry ? .16 * (1 - clamp(crowd * 2, 0, 1)) : 0, .8); if (this.birds) set(this.birds.g.gain, on && dry && scene.kind !== 'fog' ? (.05 + trees * .3) * (dusk ? .5 : 1) * (1 - clamp(crowd * 1.6, 0, .9)) : 0, .8); if (on && this.ear && dry && scene.kind !== 'fog' && chance((.05 + trees * .24) * (1 - clamp(crowd * 1.6, 0, .9)))) this.bird(this.ear, dusk);
    // freehub: wheel turning, feet not. 36 clicks per wheel turn, so it ticks at walking pace and buzzes at speed
    const buzz = on && r.state !== 'service' && !r.pedalling && v > .3 ? (r.state === 'ride' ? .5 : .28) * clamp(.55 + v / 14, 0, 1.1) : 0; set(this.hub.g.gain, buzz, .02);
    if (buzz) { const h = this.hub, gap = 2.645 / (Math.max(v, .3) * TEETH); if (h.next < n || h.next > n + gap + .1) h.next = n + .005; // each click is laid down just ahead of time, one tooth at a time, at the speed the wheel turns right now
      while (h.next < n + .07) { const s = this.c.createBufferSource(); s.buffer = h.clicks[h.tooth++ % h.clicks.length]; s.playbackRate.value = .97 + Math.random() * .06; s.connect(h.g); s.start(h.next); h.next += gap; } }
    // whoever is close: you hear them come up behind you
    const near = on && this.ear && scene.others ? scene.others.filter((o) => o !== r && o.state !== 'service').map((o) => [Math.hypot(o.x - this.ear.x, o.z - this.ear.z), o]).filter((q) => q[0] < 34).sort((a, b) => a[0] - b[0]).slice(0, 3).map((q) => q[1]) : []; for (const m of this.mates) if (!near.includes(m.who)) m.who = null; for (const o of near) if (!this.mates.some((m) => m.who === o)) { const m = this.mates.find((q) => !q.who); if (m) m.who = o; }
    for (const m of this.mates) { const o = m.who, on2 = o && o.state === 'ride' && !o.air, q = o && this.whereIs({ x: o.x, z: o.z }), k = q ? 4 / (4 + q.d) : 0; if (q) { set(m.pan, q.side, .05); set(m.tyre.s.playbackRate, .6 + o.v * .06); set(m.hub.o.frequency, Math.max(4, o.v / 2.645 * TEETH), .03); set(m.tyre.fl.frequency, 1500 + 6000 * k, .1); } set(m.tyre.g.gain, on2 ? k * clamp(o.v / 12, 0, 1) * (.4 + (o.sliding ? .5 : 0)) : 0); set(m.hub.g.gain, on2 && !o.pedalling ? k * .5 : 0, .03); }
    // cranks: a soft push for each leg
    const load = clamp((100 - r.cadence) / 60, .15, 1), turning = on && r.state === 'ride' && r.pedalling && r.cadence > 4, leg = Math.floor(r.crank / Math.PI);
    if (turning && leg !== this.leg) this.push(r.sprinting ? 1 : load); this.leg = leg;
    // suspension: a stroke per hit and a soft hiss while it keeps working
    const work = on && bike ? bike.work : 0; set(this.damper.g.gain, clamp((work - .3) * .3, 0, .2), .02); set(this.damper.fl.frequency, 1700 + work * 1100, .02); if (on && bike) for (const h of bike.hits) if (h.end === 'clip') { this.ring([1900, 3300], .035, .16); this.sweep(3600, 1900, .02, .4, 2); } else if (h.v > .35) this.stroke(h, bike.hard);
    // breathing: quicker and heavier with the heart rate, gasping when the legs are empty
    if (on && r.state === 'ride' && n > (this.nextBreath || 0)) { const hr = r.hr || 100, hard = clamp((hr - 118) / 62, 0, 1), empty = clamp((45 - r.stamina) / 45, 0, 1), k = Math.max(hard * .8, empty); const T = 60 / (17 + 34 * Math.max(hard, empty * .8)); this.nextBreath = n + T * (.94 + Math.random() * .12); if (k > .08) { this.sweep(1250, 2300, T * .34, .02 + k * .06, .8); this.sweep(1500, 620, T * .46, .03 + k * .1, .9, T * .42); } }
    // wet rotors howl low until braking wipes them clean. Dry ones are silent until they have been held for a very long time; letting go cools them. `hot` is seconds of braking
    const br = on && r.state === 'ride' && r.braking && v > .8, lap = Math.min(.1, Math.max(0, n - (this.brakeT ?? n))); this.brakeT = n; this.hot = on ? clamp((this.hot || 0) + (br ? lap : -lap * BRAKES.cool), 0, BRAKES.max) : 0;
    { const wail = br ? r.squeal * (.2 + clamp(v / 12, 0, 1) * .25) : 0; set(this.howl.g.gain, this.wail ? 0 : wail, .025); if (this.wail) { set(this.wail.g.gain, wail, .04); if (br) set(this.wail.s.playbackRate, .72 + clamp(v / 12, 0, 1) * .22 + (1 - r.squeal) * .08, .06); } } if (br) set(this.howl.o.frequency, 250 + v * 10 + (1 - r.squeal) * 60, .04);
    if (br && r.squeal < .15 && this.hot > BRAKES.hot && n > (this.nextSqueak || 0)) { this.nextSqueak = n + .9 + Math.random() * 1.2; this.squeak(.05); }
    // heartbeat: creeps in at 160 bpm, clear but in the background from the red line on, always at the real rate
    if (on && (r.hr > 160 || r.bonked) && n > (this.beat || 0)) { const T = 60 / r.hr, v = .4 * (r.bonked ? 1 : clamp((r.hr - 156) / 18, .15, 1)); this.beat = n + T; this.thump(v); this.thump(v * .7, T * .32); }
    // groans: one per turn of the cranks once a heavy gear has been ground for a moment
    const cad = r.cadence, grind = on && r.state === 'ride' && r.pedalling && cad < 62; this.ground = grind ? (this.ground || 0) + Math.max(0, Math.min(.1, n - (this.last || n))) : 0; this.last = n;
    if (this.ground > .9 && n > (this.nextGroan || 0)) { this.nextGroan = n + clamp(60 / Math.max(cad, 20), .95, 1.7) * (.95 + Math.random() * .15); this.groan(clamp((68 - cad) / 36, .55, 1)); }
    // crowd: a murmur that grows into a roar, with claps, bells and shouts scattered by how many people are close
    const k = (this.near = on ? crowd : 0); this.faces = scene.faces; this.surge = Math.max(0, (this.surge || 0) - el * .5); const loud = k * (1 + this.surge);
    if (scene.mid && this.ear) set(this.crowdPan, this.whereIs(scene.mid).side * .7, .25); set(this.crowdL.g.gain, this.talk ? 0 : k * .12, .25); if (this.talk) set(this.talk.g.gain, clamp(k * 1.5, 0, 1.1), .25); set(this.crowdH.g.gain, this.roar ? 0 : loud * loud * .1, .25); if (this.roar) set(this.roar.g.gain, clamp(loud * loud * .62 + k * .34, 0, 1.3) * (.88 + .12 * Math.sin(n * .9)), .22); // the whole crowd gets louder as you come by
    set(this.applause.gain, k > .03 ? clamp(.1 + loud * .6, 0, .85) * (.8 + .2 * Math.sin(n * .7)) : 0, .3);
    if (k > .03) {
      if (chance(1 + loud * 4)) this.someone(() => this.clap((.08 + loud * .14) * 1.5)); if (n > (this.nextBell || 0) && chance(.25 + loud * 1.2)) { this.nextBell = n + 1.5; this.someone(() => this.cowbell((.016 + loud * .032) * 1.5)); } if (n > (this.nextCheer || 0) && chance(.15 + loud * .6)) { this.nextCheer = n + 2; this.someone(() => this.cheer(.03 + loud * .05)); }
      if (chance(.05 + loud * .28)) this.someone(() => this.whistle((.012 + loud * .025) * 1.5)); if (n > (this.nextHorn || 0) && chance(.03 + loud * .12)) { this.nextHorn = n + 14; this.someone(() => Math.random() < .65 ? this.airhorn(.03 + loud * .05) : this.car(.035 + loud * .045)); } // horns: a treat, not a traffic jam
    }
  }
}
