// Everything is synthesised; there are no sound files.
import { clamp } from './track.js';
import { store } from './store.js';
export const BRAKES = { hot: 4, cool: .7, max: 5 }; // seconds of braking before they squeal, how fast that wears off, and the most they remember
export class Sound {
  constructor() { this.muted = store.get('loam.mute') === '1'; }
  start() {
    if (this.c) return this.c.resume(); const C = window.AudioContext || window.webkitAudioContext; if (!C) return; const c = new C();
    this.wire(c);
  }
  wire(c) {
    this.c = c; const at = (v, to) => { const g = c.createGain(); g.gain.setValueAtTime(v, 0); g.connect(to); return g; }; // levels are set as events: Firefox forgets a plain `.value` and starts from full volume
    this.main = at(this.muted ? 0 : .7, c.destination); this.out = at(0, this.main); this.line = at(1, this.main); // `out` is the race, `line` the starter, who is heard while the race is still silent
    const b = (this.noise = c.createBuffer(1, c.sampleRate * 2, c.sampleRate)), d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const loop = (type, f, q, to = this.out) => { const s = c.createBufferSource(), fl = c.createBiquadFilter(), g = c.createGain(); s.buffer = b; s.loop = true; fl.type = type; fl.frequency.value = f; fl.Q.value = q; g.gain.setValueAtTime(0, 0); s.connect(fl).connect(g).connect(to); s.start(); return { g, fl }; };
    this.tyre = loop('bandpass', 400, .7); this.wind = loop('lowpass', 500, .3); this.rainS = loop('highpass', 2600, .3, this.main); this.breath = loop('bandpass', 1100, 1.5); this.damper = loop('bandpass', 900, 1.1);
    const voice = (type, filters) => { const o = c.createOscillator(), g = c.createGain(); o.type = type; o.frequency.value = 20; g.gain.setValueAtTime(0, 0); for (const [t, f, q, a] of filters) { const fl = c.createBiquadFilter(), k = c.createGain(); fl.type = t; fl.frequency.value = f; fl.Q.value = q; k.gain.value = a; o.connect(fl).connect(k).connect(g); } g.connect(this.out); o.start(); return { o, g }; };
    this.crowdL = loop('bandpass', 620, .8); this.crowdH = loop('bandpass', 1500, 1); // murmur and roar
    this.applause = this.hands(c); this.shot = this.gun(c);
    this.hub = voice('sawtooth', [['bandpass', 3100, 2.2, 1], ['bandpass', 5200, 3, .6]]); // freehub ratchet: every tooth is a click
    // wet rotors: a detuned howl with a fast flutter, so it gobbles rather than beeps
    this.howl = voice('sawtooth', [['bandpass', 380, 4, 1], ['bandpass', 760, 6, .5], ['bandpass', 1250, 6, .15]]); const lfo = c.createOscillator(), dep = c.createGain(); lfo.frequency.value = 27; dep.gain.value = 14; lfo.connect(dep).connect(this.howl.o.frequency); lfo.start();
  }
  mute() { this.muted = !this.muted; store.set('loam.mute', this.muted ? '1' : '0'); this.soften(this.soft ?? 1); return this.muted; }
  /** the game steps back while someone is talking */
  soften(k) { this.soft = k; if (this.c) this.main.gain.setTargetAtTime(this.muted ? 0 : .7 * k, this.c.currentTime, this.muted ? .01 : .12); }
  /** on the start line: nothing is heard but rain and the starter, until `open` */
  hush() { if (!this.c) return; const g = this.out.gain, n = this.c.currentTime; g.cancelScheduledValues(0); g.setValueAtTime(0, n); }
  open(after = 0, t = .02) { if (!this.c) return; const g = this.out.gain, n = this.c.currentTime; g.cancelScheduledValues(n); g.setValueAtTime(0, n); g.setTargetAtTime(1, n + after, t); }
  /** a countdown pip */
  pip() { if (!this.c) return; const c = this.c, n = c.currentTime, o = c.createOscillator(), g = c.createGain(); o.type = 'triangle'; o.frequency.value = 520; g.gain.setValueAtTime(0, n); g.gain.linearRampToValueAtTime(.32, n + .015); g.gain.setValueAtTime(.32, n + .12); g.gain.linearRampToValueAtTime(0, n + .2); o.connect(g).connect(this.line); o.start(n); o.stop(n + .21); }
  tone(f, t = .12, v = .2, type = 'sine', to = f, delay = 0) { if (!this.c) return; const c = this.c, n = c.currentTime + delay, o = c.createOscillator(), g = c.createGain(); o.type = type; o.frequency.setValueAtTime(f, n); o.frequency.exponentialRampToValueAtTime(to, n + t); g.gain.setValueAtTime(v, n); g.gain.exponentialRampToValueAtTime(.001, n + t); o.connect(g).connect(this.out); o.start(n); o.stop(n + t); }
  hiss(f, t, v, delay = 0) { if (!this.c) return; const c = this.c, n = c.currentTime + delay, s = c.createBufferSource(), l = c.createBiquadFilter(), g = c.createGain(); s.buffer = this.noise; l.type = 'lowpass'; l.frequency.value = f; g.gain.setValueAtTime(v, n); g.gain.exponentialRampToValueAtTime(.001, n + t); s.connect(l).connect(g).connect(this.out); s.start(n, Math.random()); s.stop(n + t); }
  // --- the crowd
  /** one voice shouting: pitch glides f0 > f1 > f2 through a mouth shape */
  shout(f0, f1, f2, t, v, [a, b], delay = 0) {
    if (!this.c) return; const c = this.c, n = c.currentTime + delay, o = c.createOscillator(), g = c.createGain(); o.type = 'sawtooth'; o.frequency.setValueAtTime(f0, n); o.frequency.linearRampToValueAtTime(f1, n + t * .35); o.frequency.linearRampToValueAtTime(f2, n + t);
    g.gain.setValueAtTime(.001, n); g.gain.linearRampToValueAtTime(v, n + t * .18); g.gain.setValueAtTime(v, n + t * .55); g.gain.linearRampToValueAtTime(.001, n + t);
    for (const [f, k] of [[a, 1], [b, .5]]) { const l = c.createBiquadFilter(), m = c.createGain(); l.type = 'bandpass'; l.frequency.value = f; l.Q.value = 5; m.gain.value = k; o.connect(l).connect(m).connect(g); } g.connect(this.out); o.start(n); o.stop(n + t);
  }
  /** somebody in the crowd: a man, a woman or a child, with a mouth to match */
  body() { const u = Math.random(), m = u < .42 ? 1 : u < .82 ? 1.22 : 1.5; return { p: (m === 1 ? 135 : m < 1.3 ? 235 : 330) * (.85 + Math.random() * .35), m }; }
  woo(v, d = 0) { const { p, m } = this.body(); this.shout(p * 1.3, p * 2, p * 1.45, .55 + Math.random() * .45, v, [430 * m, 900 * m], d); }
  yeah(v, d = 0) { const { p, m } = this.body(); this.shout(p * 1.35, p * 1.6, p * 1.4, .2, v * .8, [330 * m, 2150 * m], d); this.shout(p * 1.6, p * 1.5, p * .95, .45, v, [720 * m, 1250 * m], d + .14); } // "ye-ahh!"
  gogo(v, d = 0) { const { p, m } = this.body(), n = 3 + Math.floor(Math.random() * 2); for (let i = 0; i < n; i++) this.shout(p * 1.5, p * 1.6, p * 1.15, .19, v, [480 * m, 860 * m], d + i * .27); } // "go, go, go!"
  whistle(v, d = 0) { const f = 2100 + Math.random() * 700; this.tone(f * .8, .16, v, 'sine', f * 1.25, d); this.tone(f * 1.25, .3 + Math.random() * .25, v, 'sine', f * .85, d + .17); this.sweep(f * 1.3, f, .3, v * .5, 6, d + .1); } // through the fingers
  /** `notes` held together through a brassy throat: an air horn, or a car honking from the car park */
  honk(notes, t, v, d = 0, throat = 1500) {
    if (!this.c) return; const c = this.c, n = c.currentTime + d, g = c.createGain(), l = c.createBiquadFilter(); l.type = 'lowpass'; l.frequency.value = throat; l.Q.value = 1.2; g.gain.setValueAtTime(.001, n); g.gain.linearRampToValueAtTime(v, n + .025); g.gain.setValueAtTime(v, n + t - .05); g.gain.linearRampToValueAtTime(.001, n + t); l.connect(g).connect(this.out);
    for (const f of notes) { const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.setValueAtTime(f * .94, n); o.frequency.linearRampToValueAtTime(f, n + .04); o.connect(l); o.start(n); o.stop(n + t); }
  }
  airhorn(v, d = 0) { const f = 440 + Math.random() * 90, n = Math.random() < .5 ? 1 : 3; for (let i = 0; i < n; i++) this.honk([f, f * 1.007, f * 1.26], n > 1 && i < 2 ? .16 : .6 + Math.random() * .4, v * .45, d + i * .22, 2300); }
  car(v, d = 0) { const f = 330 + Math.random() * 60, n = 2 + Math.floor(Math.random() * 2); for (let i = 0; i < n; i++) this.honk([f, f * 1.25], i === n - 1 ? .34 : .13, v * .55, d + i * .21, 950); }
  /** twenty people clapping, each at their own pace, as one endless loop */
  hands(c) {
    const T = 6, b = c.createBuffer(1, c.sampleRate * T, c.sampleRate), x = b.getChannelData(0), len = Math.floor(c.sampleRate * .02);
    for (let who = 0; who < 20; who++) { const beats = Math.round(T * (2.6 + Math.random() * 1.8)), gap = T / beats, off = Math.random() * gap, loud = .25 + Math.random() * .75, w = 2 * Math.PI * (900 + Math.random() * 1300) / c.sampleRate; // cupped or flat palms
      for (let k = 0; k < beats; k++) { const at = Math.floor((off + (k + (Math.random() - .5) * .16) * gap + T) % T * c.sampleRate), v = loud * (.7 + Math.random() * .3); for (let i = 0; i < len; i++) x[(at + i) % x.length] += v * Math.exp(-i / (len * .16)) * ((Math.random() * 2 - 1) * .6 + Math.sin(w * i) * .5) * .3; } }
    const s = c.createBufferSource(), g = c.createGain(); s.buffer = b; s.loop = true; g.gain.setValueAtTime(0, 0); s.connect(g).connect(this.out); s.start(); return g;
  }
  yes(v) { const p = 165 + Math.random() * 45; this.shout(p, p * 1.45, p * 1.1, .34, v, [520, 1950]); this.sweep(6200, 5400, .34, v * 1.1, 1.2, .27); } // "yesss!"
  angry(v) { const p = 120 + Math.random() * 25; this.shout(p * 1.25, p * 1.15, p * .75, .5, v, [640, 1080]); [.3, .9].forEach((d) => this.tone(130, .07, v * .8, 'triangle', 70, d)); } // "argh", and a fist on the bars
  hop(v) { const p = 150 + Math.random() * 130; for (let i = 0; i < 3; i++) this.shout(p, p * 1.12, p * .85, .2, v, [560, 980], i * .34); } // "hop, hop, hop!"
  allez(v) { const p = 170 + Math.random() * 150, n = Math.random() < .35 ? 3 : 2; for (let i = 0; i < n; i++) { const d = i * .52; this.shout(p, p * 1.12, p * 1.15, .2, v, [780, 1250], d); this.shout(p * 1.35, p * 1.4, p * 1.05, .32, v, [420, 2050], d + .16); } } // "al-lez, al-lez!"
  clap(v, d = 0) { this.sweep(1500 + Math.random() * 900, 1100, .035, v, 1.6, d); }
  cowbell(v) { const f = 520 + Math.random() * 240, n = 5 + Math.floor(Math.random() * 6); for (let i = 0; i < n; i++) { const d = i * (.13 + Math.random() * .02); this.tone(f, .11, v, 'square', f * .99, d); this.tone(f * 1.505, .08, v * .7, 'square', f * 1.5, d); } }
  /** the rescue helicopter: blades thudding through a low roar, a turbine whining on top */
  chopper(k) {
    if (!this.c || (!k && !this.heli)) return; const c = this.c, n = c.currentTime;
    if (!this.heli) { const g = c.createGain(), src = c.createBufferSource(), low = c.createBiquadFilter(), chop = c.createGain(), beat = c.createOscillator(), dep = c.createGain(), jet = c.createOscillator(), jg = c.createGain(); g.gain.setValueAtTime(0, n); src.buffer = this.noise; src.loop = true; low.type = 'lowpass'; low.frequency.value = 340; low.Q.value = 1.2; chop.gain.value = .5; beat.type = 'sawtooth'; beat.frequency.value = 12.5; dep.gain.value = -.5; beat.connect(dep).connect(chop.gain); src.connect(low).connect(chop).connect(g); jet.type = 'triangle'; jet.frequency.value = 1240; jg.gain.value = .012; jet.connect(jg).connect(g); g.connect(this.main); for (const o of [src, beat, jet]) o.start(); this.heli = { g, low, nodes: [src, beat, jet] }; }
    const h = this.heli; if (!k) { h.quiet = (h.quiet || 0) + 1; if (h.quiet > 90) { h.nodes.forEach((o) => o.stop()); h.g.disconnect(); this.heli = null; return; } } else h.quiet = 0; h.g.gain.setTargetAtTime(k * k * .8, n, .08); h.low.frequency.setTargetAtTime(160 + 420 * k, n, .1);
  }
  pistol() { if (!this.c) return; const s = this.c.createBufferSource(); s.buffer = this.shot; s.connect(this.line); s.start(); }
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
    if (!this.c) return; const c = this.c, n = c.currentTime, t = .35 + Math.random() * .5, f = 5200 + Math.random() * 900, g = c.createGain(), lfo = c.createOscillator(), dep = c.createGain(); g.gain.setValueAtTime(0, n); g.gain.linearRampToValueAtTime(v, n + .08); g.gain.setValueAtTime(v, n + t * .7); g.gain.linearRampToValueAtTime(0, n + t); g.connect(this.out); lfo.frequency.value = 31; dep.gain.value = 50; lfo.connect(dep); lfo.start(n); lfo.stop(n + t);
    const o = c.createOscillator(); o.type = 'sine'; o.frequency.setValueAtTime(f * .97, n); o.frequency.linearRampToValueAtTime(f * 1.03, n + t); dep.connect(o.frequency); o.connect(g); o.start(n); o.stop(n + t);
  }
  /** a hand bell swung hard: two notes, the clapper hitting both sides */
  bell(k) { if (k < .03) return; for (let i = 0; i < 9; i++) { const d = i * .23, v = k * .2 * (1 - i * .07), f = i % 2 ? 1175 : 1245; this.tone(f, .8, v, 'sine', f * .998, d); this.tone(f * 2.76, .35, v * .45, 'sine', f * 2.75, d); this.tone(f * 5.4, .09, v * .3, 'triangle', f * 5.3, d); } }
  react(e, x) {
    const k = this.near || 0; if (k < .08) return; const many = (a, b) => a + Math.round(k * b), roar = (n, up = 1) => { this.surge = Math.max(this.surge || 0, up); for (let i = 0; i < n; i++) this.woo(.06 + k * .07, Math.random() * .6); };
    if (e === 'crash' || e === 'chain' || e === 'puncture' || (e === 'msg' && x.text === 'landed sideways!')) { // a gasp, then "ohhh"
      this.sweep(700, 2600, .3, .1 + k * .3, 1.2); this.surge = 0; for (let i = 0; i < many(3, 6); i++) { const p = 150 + Math.random() * 120; this.shout(p * 1.35, p * 1.2, p * .75, .8 + Math.random() * .3, .07 + k * .06, [450, 820], .2 + Math.random() * .18); }
    } else if (e === 'remount') { roar(many(1, 2), .4); this.allez(.07 + k * .06); for (let i = 0; i < many(6, 14); i++) this.clap(.12 + k * .15, i * .11 + Math.random() * .04); } // back up: they clap you on
    else if (e === 'pass') { roar(x.sprint ? many(4, 7) : 1, x.sprint ? 1.3 : .3); if (x.sprint) { this.allez(.08 + k * .07); this.cowbell(.03 + k * .03); this.cowbell(.03 + k * .03); } }
    else if (e === 'whip') { roar(many(4, 8), 1.5); this.cowbell(.03 + k * .03); this.whistle(.02 + k * .025, .3); this.airhorn(.025 + k * .03, .5); }
    else if ((e === 'land' && x.air > .4) || e === 'lap' || e === 'finish' || (e === 'msg' && x.text === 'whip!')) { roar(many(3, 6)); this.yeah(.05 + k * .05, .15); if (e === 'finish' || e === 'lap') this.airhorn(.03 + k * .035, .4); }
  }
  /** one sound per event: 'go' is the starter's pistol, 'bell' the last lap */
  play(e, x = {}) {
    this.react(e, x);
    if (e === 'shift') { this.hiss(5000, .04, .25); this.tone(1500, .03, .06, 'square'); } else if (e === 'rock') { this.tone(110, .1, clamp(x.sev * .05, .05, .4), 'triangle', 50); this.hiss(900, .08, .25); } else if (e === 'splash') { this.sweep(900, 3200, .16, clamp(x.v * .2, .3, 1.5), .8); this.sweep(2600, 1100, .3, clamp(x.v * .11, .2, .9), .8, .07); } else if (e === 'rail') { this.sweep(1500, 420, .22, .3 + x.k * .8, 1.6); this.tone(95, .12, .2 + x.k * .15, 'triangle', 45); } else if (e === 'root') this.tone(85, .07, .16, 'triangle', 50);
    else if (e === 'land') { this.tone(90, .18, clamp(x.impact * .08, .05, .5), 'sine', 40); this.hiss(700, .15, .3); } else if (e === 'crash') { this.hiss(1600, .5, .6); this.tone(140, .3, .4, 'sawtooth', 40); this.tone(900, .25, .08, 'square', 500, .12); }
    else if (e === 'puncture') { this.tone(700, .05, .4, 'square', 90); this.hiss(7000, 1.3, .3); } else if (e === 'pickup') { this.tone(660, .1, .15); this.tone(990, .16, .15, 'sine', 990, .08); } else if (e === 'drank' || e === 'ate') this.tone(520, .12, .1, 'sine', 700);
    else if (e === 'surge') { this.sweep(260, 620 + 260 * x.k, .28, .1 + .1 * x.k, .8); this.tone(92, .1, .1 * x.k, 'sine', 60); } else if (e === 'pump') { this.hiss(1100, .3, .22); this.tone(150, .12, .08, 'sine', 90); } else if (e === 'link') { this.tone(1900, .04, .14, 'square', 1300); this.tone(620, .07, .1, 'triangle', 400, .05); } else if (e === 'cork') { this.tone(780, .05, .4, 'sine', 170); this.hiss(1800, .06, .5); if (x.first) for (let i = 0; i < 4; i++) this.sweep(3400 - i * 300, 1900, .95, .34 - i * .06, .8, .05 + i * .75); } else if (e === 'trophy') [[523, 0], [523, .16], [523, .3], [698, .44], [880, .72], [1047, 1]].forEach(([f, d]) => { this.tone(f, d < .4 ? .13 : .42, .13, 'triangle', f, d); this.tone(f / 2, d < .4 ? .13 : .42, .07, 'square', f / 2, d); }); else if (e === 'angry' || e === 'yes') { if (x.k > .02) this[e](x.k * .3); } else if (e === 'beep') this.pip(); else if (e === 'go') { this.pistol(); this.open(.45, .3); } else if (e === 'bell') this.bell(x.k); else if (e === 'lap' || e === 'finish') [0, .12, .24].forEach((d, i) => this.tone([523, 659, 784][i], .25, .16, 'triangle', [523, 659, 784][i], d)); else if (e === 'thunder') this.hiss(180, 2.6, 1.2, .5);
    else if (e === 'hop') { this.sweep(420, 1300, .13, .1 * (x.k || 1), 1.2); this.sweep(1800, 700, .05, .06, 3, .03); }
    else if (e === 'strain') [0, .05, .11, .17].forEach((d) => { this.sweep(2100, 900, .05, .9, 4, d); this.tone(240, .04, .16, 'square', 150, d); }); else if (e === 'chain') { this.tone(1900, .07, .4, 'square', 320); this.sweep(4200, 1200, .12, 1.4, 2); for (let i = 0; i < 7; i++) this.tone(1500 - i * 90, .03, .13, 'square', 900, .1 + i * .045); } else if (e === 'rut') { this.tone(x.out ? 120 : 85, .12, .22, 'sine', 55); this.sweep(700, 300, .14, .25, 1.5); } else if (e === 'wheel') { this.sweep(520, 260, .16 + x.k * .14, .5 + x.k * .9, 3); this.tone(92, .14, .16 + x.k * .3, 'square', 60); if (x.k > .5) this.hiss(2400, .12, .35); } else if (e === 'shoulder') { this.tone(150, .11, .3 + .35 * x.k, 'triangle', 65); this.hiss(650, .1, .3 + .4 * x.k); this.sweep(1500, 700, .12, .5 * x.k, 1.2, .03); } else if (e === 'whip') this.sweep(350, 1500, .3, 1.1, .9);
  }
  /** filtered noise that sweeps from one pitch to another */
  sweep(f0, f1, t, v, q = 1.4, delay = 0) { if (!this.c) return; const c = this.c, n = c.currentTime + delay, s = c.createBufferSource(), l = c.createBiquadFilter(), g = c.createGain(); s.buffer = this.noise; l.type = 'bandpass'; l.Q.value = q; l.frequency.setValueAtTime(f0, n); l.frequency.exponentialRampToValueAtTime(f1, n + t); g.gain.setValueAtTime(.001, n); g.gain.exponentialRampToValueAtTime(v, n + t * .2); g.gain.exponentialRampToValueAtTime(.001, n + t); s.connect(l).connect(g).connect(this.out); s.start(n, Math.random()); s.stop(n + t); }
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
    env.gain.setValueAtTime(.0001, n); env.gain.exponentialRampToValueAtTime(1.2 * k, n + .07); env.gain.setValueAtTime(1.2 * k, n + t * .45); env.gain.exponentialRampToValueAtTime(.001, n + t); env.connect(this.out);
    for (const [f, q, g] of [[430 + Math.random() * 130, 5, 1.3], [980 + Math.random() * 160, 7, .7], [2350, 8, .18]]) { const b = c.createBiquadFilter(), a = c.createGain(); b.type = 'bandpass'; b.frequency.value = f; b.Q.value = q; a.gain.value = g; o.connect(b).connect(a).connect(env); }
    o.start(n); lfo.start(n); o.stop(n + t); lfo.stop(n + t); this.hiss(1500, t * .8, .07 * k, t * .55); this.groans = (this.groans || 0) + 1;
  }
  chainFix() { for (let i = 0; i < 12; i++) this.tone(1500 + (i % 3) * 160, .025, .07, 'square', 1100, 1.7 + i * .16); this.tone(700, .06, .25, 'square', 260, 3.7); for (let i = 0; i < 14; i++) this.tone(1900, .015, .05, 'square', 1500, 4.4 + i * .06); }
  wheelChange() { [1.75, 1.9].forEach((d) => this.tone(1900, .04, .1, 'square', 1300, d)); this.tone(150, .1, .3, 'triangle', 60, 3.45); for (let i = 0; i < 7; i++) this.tone(1500 + i * 60, .03, .08, 'square', 1200, 3.7 + i * .11); this.tone(120, .12, .3, 'sine', 50, 5.65); }
  update(r, w, crowd, on, bike) { // not before the clock runs: Firefox lets a fade at time zero replace the silence set at time zero, and starts it from full volume
    if (!this.c?.currentTime) return; const n = this.c.currentTime, set = (p, v, k = .06) => p.setTargetAtTime(v, n, k), v = on ? r.v : 0, roll = r.state === 'ride' && !r.air;
    const skid = clamp((r.sliding ? .7 : 0) + (r.spinning ? .5 : 0) + Math.abs(r.slipF || 0) * .5, 0, 1); // tyres are near silent rolling: they speak up on rough ground and when they let go
    set(this.tyre.g.gain, roll ? clamp(v / 14, 0, 1) * (.018 + ({ grass: .02, rock: .08, mud: .03 }[r.surface] || 0) + clamp(r.bump, 0, .6) * .16) + skid * clamp(v / 6, 0, 1) * .22 : 0); set(this.tyre.fl.frequency, ({ grass: 260, mud: 330, rock: 700 }[r.surface] || 480) + v * 28); set(this.wind.g.gain, clamp(v / 16, 0, 1) ** 2 * .1 + w.rain * .06); set(this.rainS.g.gain, w.rain * .13);
    // freehub: wheel turning, feet not. 36 clicks per wheel turn, so it ticks at walking pace and buzzes at speed
    const rev = v / 2.645; set(this.hub.g.gain, r.state !== 'service' && !r.pedalling && v > .3 ? (r.state === 'ride' ? .3 : .16) * clamp(.55 + v / 14, 0, 1.1) : 0, .02); if (v > .3) set(this.hub.o.frequency, Math.max(4, rev * 36), .03);
    // cranks: a soft push for each leg
    const load = clamp((100 - r.cadence) / 60, .15, 1), turning = on && r.state === 'ride' && r.pedalling && r.cadence > 4, leg = Math.floor(r.crank / Math.PI);
    if (turning && leg !== this.leg) this.push(r.sprinting ? 1 : load); this.leg = leg;
    // suspension: a stroke per hit and a soft hiss while it keeps working
    const work = on && bike ? bike.work : 0; set(this.damper.g.gain, clamp((work - .3) * .3, 0, .2), .02); set(this.damper.fl.frequency, 1700 + work * 1100, .02); if (on && bike) for (const h of bike.hits) if (h.v > .35) this.stroke(h, bike.hard);
    set(this.breath.g.gain, on ? clamp((55 - r.stamina) / 55, 0, 1) * .07 * (.5 + .5 * Math.sin(n * 7.5)) : 0);
    // wet rotors howl low until braking wipes them clean. Dry ones are silent until they have been held for a very long time; letting go cools them. `hot` is seconds of braking
    const br = on && r.state === 'ride' && r.braking && v > .8, lap = Math.min(.1, Math.max(0, n - (this.brakeT ?? n))); this.brakeT = n; this.hot = on ? clamp((this.hot || 0) + (br ? lap : -lap * BRAKES.cool), 0, BRAKES.max) : 0;
    set(this.howl.g.gain, br ? r.squeal * (.2 + clamp(v / 12, 0, 1) * .25) : 0, .025); if (br) set(this.howl.o.frequency, 250 + v * 10 + (1 - r.squeal) * 60, .04);
    if (br && r.squeal < .15 && this.hot > BRAKES.hot && n > (this.nextSqueak || 0)) { this.nextSqueak = n + .9 + Math.random() * 1.2; this.squeak(.05); }
    // heartbeat: creeps in at 160 bpm, loud from the red line on, always at the real rate
    if (on && (r.hr > 160 || r.bonked) && n > (this.beat || 0)) { const T = 60 / r.hr, v = r.bonked ? 1 : clamp((r.hr - 156) / 18, .15, 1); this.beat = n + T; this.thump(v); this.thump(v * .7, T * .32); }
    // groans: one per turn of the cranks once a heavy gear has been ground for a moment
    const cad = r.cadence, grind = on && r.state === 'ride' && r.pedalling && cad < 62; this.ground = grind ? (this.ground || 0) + Math.max(0, Math.min(.1, n - (this.last || n))) : 0; this.last = n;
    if (this.ground > .9 && n > (this.nextGroan || 0)) { this.nextGroan = n + clamp(60 / Math.max(cad, 20), .95, 1.7) * (.95 + Math.random() * .15); this.groan(clamp((68 - cad) / 36, .55, 1)); }
    // crowd: a murmur that grows into a roar, with claps, bells and shouts scattered by how many people are close
    const k = (this.near = on ? crowd : 0), el = Math.min(.1, Math.max(0, n - (this.crowdT ?? n))); this.crowdT = n; this.surge = Math.max(0, (this.surge || 0) - el * .5); const loud = k * (1 + this.surge);
    set(this.crowdL.g.gain, loud * .2, .25); set(this.crowdH.g.gain, loud * loud * .13 * (.8 + .2 * Math.sin(n * 3.1)), .25); const chance = (perSecond) => Math.random() < perSecond * el; // same rate at any frame rate
    set(this.applause.gain, k > .03 ? clamp(.1 + loud * .6, 0, .85) * (.8 + .2 * Math.sin(n * .7)) : 0, .3);
    if (k > .03) {
      if (chance(1 + loud * 4)) this.clap(.08 + loud * .14); if (chance(.25 + loud * 1.2)) this.cowbell(.016 + loud * .032); if (chance(.3 + loud * 1.5)) this.woo(.03 + loud * .06); if (chance(.15 + loud * .8)) this.yeah(.035 + loud * .06); if (chance(.12 + loud * .5)) this.gogo(.035 + loud * .06); if (chance(.2 + loud * .5)) this.hop(.035 + loud * .06); if (chance(.3 + loud * .8)) this.allez(.045 + loud * .07);
      if (chance(.05 + loud * .28)) this.whistle(.012 + loud * .025); if (n > (this.nextHorn || 0) && chance(.05 + loud * .22)) { this.nextHorn = n + 5; if (Math.random() < .65) this.airhorn(.02 + loud * .035); else this.car(.025 + loud * .03); } // horns: a treat, not a traffic jam
    }
  }
}
