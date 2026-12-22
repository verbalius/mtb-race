// Everything is synthesised; there are no sound files.
import { clamp } from './track.js';
import { store } from './store.js';
export class Sound {
  constructor() { this.muted = store.get('loam.mute') === '1'; }
  start() {
    if (this.c) return this.c.resume(); const C = window.AudioContext || window.webkitAudioContext; if (!C) return; const c = new C();
    this.wire(c);
  }
  wire(c) {
    this.c = c; this.out = c.createGain(); this.out.gain.value = this.muted ? 0 : .7; this.out.connect(c.destination);
    const b = (this.noise = c.createBuffer(1, c.sampleRate * 2, c.sampleRate)), d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const loop = (type, f, q) => { const s = c.createBufferSource(), fl = c.createBiquadFilter(), g = c.createGain(); s.buffer = b; s.loop = true; fl.type = type; fl.frequency.value = f; fl.Q.value = q; g.gain.value = 0; s.connect(fl).connect(g).connect(this.out); s.start(); return { g, fl }; };
    this.tyre = loop('bandpass', 400, .7); this.wind = loop('lowpass', 500, .3); this.rainS = loop('highpass', 2600, .3); this.breath = loop('bandpass', 1100, 1.5); this.damper = loop('bandpass', 900, 1.1); this.pads = loop('bandpass', 1100, .8);
    const voice = (type, filters) => { const o = c.createOscillator(), g = c.createGain(); o.type = type; o.frequency.value = 20; g.gain.value = 0; for (const [t, f, q, a] of filters) { const fl = c.createBiquadFilter(), k = c.createGain(); fl.type = t; fl.frequency.value = f; fl.Q.value = q; k.gain.value = a; o.connect(fl).connect(k).connect(g); } g.connect(this.out); o.start(); return { o, g }; };
    this.crowdL = loop('bandpass', 620, .8); this.crowdH = loop('bandpass', 1500, 1); // murmur and roar
    this.hub = voice('sawtooth', [['bandpass', 3100, 2.2, 1], ['bandpass', 5200, 3, .6]]); // freehub ratchet: every tooth is a click
    // wet rotors: a detuned howl with a fast flutter, so it gobbles rather than beeps
    this.howl = voice('sawtooth', [['bandpass', 380, 4, 1], ['bandpass', 760, 6, .5], ['bandpass', 1250, 6, .15]]); const lfo = c.createOscillator(), dep = c.createGain(); lfo.frequency.value = 27; dep.gain.value = 14; lfo.connect(dep).connect(this.howl.o.frequency); lfo.start();
  }
  mute() { this.muted = !this.muted; store.set('loam.mute', this.muted ? '1' : '0'); this.soften(this.soft ?? 1); return this.muted; }
  /** the game steps back while someone is talking */
  soften(k) { this.soft = k; if (this.c) this.out.gain.setTargetAtTime(this.muted ? 0 : .7 * k, this.c.currentTime, this.muted ? .01 : .12); }
  tone(f, t = .12, v = .2, type = 'sine', to = f, delay = 0) { if (!this.c) return; const c = this.c, n = c.currentTime + delay, o = c.createOscillator(), g = c.createGain(); o.type = type; o.frequency.setValueAtTime(f, n); o.frequency.exponentialRampToValueAtTime(to, n + t); g.gain.setValueAtTime(v, n); g.gain.exponentialRampToValueAtTime(.001, n + t); o.connect(g).connect(this.out); o.start(n); o.stop(n + t); }
  hiss(f, t, v, delay = 0) { if (!this.c) return; const c = this.c, n = c.currentTime + delay, s = c.createBufferSource(), l = c.createBiquadFilter(), g = c.createGain(); s.buffer = this.noise; l.type = 'lowpass'; l.frequency.value = f; g.gain.setValueAtTime(v, n); g.gain.exponentialRampToValueAtTime(.001, n + t); s.connect(l).connect(g).connect(this.out); s.start(n, Math.random()); s.stop(n + t); }
  // --- the crowd
  /** one voice shouting: pitch glides f0 > f1 > f2 through a mouth shape */
  shout(f0, f1, f2, t, v, [a, b], delay = 0) {
    if (!this.c) return; const c = this.c, n = c.currentTime + delay, o = c.createOscillator(), g = c.createGain(); o.type = 'sawtooth'; o.frequency.setValueAtTime(f0, n); o.frequency.linearRampToValueAtTime(f1, n + t * .35); o.frequency.linearRampToValueAtTime(f2, n + t);
    g.gain.setValueAtTime(.001, n); g.gain.linearRampToValueAtTime(v, n + t * .18); g.gain.setValueAtTime(v, n + t * .55); g.gain.linearRampToValueAtTime(.001, n + t);
    for (const [f, k] of [[a, 1], [b, .5]]) { const l = c.createBiquadFilter(), m = c.createGain(); l.type = 'bandpass'; l.frequency.value = f; l.Q.value = 5; m.gain.value = k; o.connect(l).connect(m).connect(g); } g.connect(this.out); o.start(n); o.stop(n + t);
  }
  woo(v, d = 0) { const p = 210 + Math.random() * 190; this.shout(p, p * 1.55, p * 1.1, .55 + Math.random() * .4, v, [430, 900], d); }
  yes(v) { const p = 165 + Math.random() * 45; this.shout(p, p * 1.45, p * 1.1, .34, v, [520, 1950]); this.sweep(6200, 5400, .34, v * 1.1, 1.2, .27); } // "yesss!"
  angry(v) { const p = 120 + Math.random() * 25; this.shout(p * 1.25, p * 1.15, p * .75, .5, v, [640, 1080]); [.3, .9].forEach((d) => this.tone(130, .07, v * .8, 'triangle', 70, d)); } // "argh", and a fist on the bars
  hop(v) { const p = 150 + Math.random() * 130; for (let i = 0; i < 3; i++) this.shout(p, p * 1.12, p * .85, .2, v, [560, 980], i * .34); } // "hop, hop, hop!"
  allez(v) { const p = 170 + Math.random() * 150, n = Math.random() < .35 ? 3 : 2; for (let i = 0; i < n; i++) { const d = i * .52; this.shout(p, p * 1.12, p * 1.15, .2, v, [780, 1250], d); this.shout(p * 1.35, p * 1.4, p * 1.05, .32, v, [420, 2050], d + .16); } } // "al-lez, al-lez!"
  clap(v, d = 0) { this.sweep(1500 + Math.random() * 900, 1100, .035, v, 1.6, d); }
  cowbell(v) { const f = 520 + Math.random() * 240, n = 5 + Math.floor(Math.random() * 6); for (let i = 0; i < n; i++) { const d = i * (.13 + Math.random() * .02); this.tone(f, .11, v, 'square', f * .99, d); this.tone(f * 1.505, .08, v * .7, 'square', f * 1.5, d); } }
  /** a hand bell swung hard: two notes, the clapper hitting both sides */
  bell(k) { if (k < .03) return; for (let i = 0; i < 9; i++) { const d = i * .23, v = k * .2 * (1 - i * .07), f = i % 2 ? 1175 : 1245; this.tone(f, .8, v, 'sine', f * .998, d); this.tone(f * 2.76, .35, v * .45, 'sine', f * 2.75, d); this.tone(f * 5.4, .09, v * .3, 'triangle', f * 5.3, d); } }
  react(e, x) {
    const k = this.near || 0; if (k < .08) return; const many = (a, b) => a + Math.round(k * b), roar = (n, up = 1) => { this.surge = Math.max(this.surge || 0, up); for (let i = 0; i < n; i++) this.woo(.06 + k * .07, Math.random() * .6); };
    if (e === 'crash' || e === 'chain' || e === 'puncture' || (e === 'msg' && x.text === 'landed sideways!')) { // a gasp, then "ohhh"
      this.sweep(700, 2600, .3, .1 + k * .3, 1.2); this.surge = 0; for (let i = 0; i < many(3, 6); i++) { const p = 150 + Math.random() * 120; this.shout(p * 1.35, p * 1.2, p * .75, .8 + Math.random() * .3, .07 + k * .06, [450, 820], .2 + Math.random() * .18); }
    } else if (e === 'remount') { roar(many(1, 2), .4); this.allez(.07 + k * .06); for (let i = 0; i < many(6, 14); i++) this.clap(.12 + k * .15, i * .11 + Math.random() * .04); } // back up: they clap you on
    else if (e === 'pass') { roar(x.sprint ? many(4, 7) : 1, x.sprint ? 1.3 : .3); if (x.sprint) { this.allez(.08 + k * .07); this.cowbell(.03 + k * .03); this.cowbell(.03 + k * .03); } }
    else if (e === 'whip') { roar(many(4, 8), 1.5); this.cowbell(.03 + k * .03); }
    else if ((e === 'land' && x.air > .4) || e === 'lap' || e === 'finish' || (e === 'msg' && x.text === 'whip!')) roar(many(3, 6));
  }
  /** one sound per event: 'go' is the starter's pistol, 'bell' the last lap */
  play(e, x = {}) {
    this.react(e, x);
    if (e === 'shift') { this.hiss(5000, .04, .25); this.tone(1500, .03, .06, 'square'); } else if (e === 'rock') { this.tone(110, .1, clamp(x.sev * .05, .05, .4), 'triangle', 50); this.hiss(900, .08, .25); } else if (e === 'splash') { this.sweep(900, 3200, .16, clamp(x.v * .2, .3, 1.5), .8); this.sweep(2600, 1100, .3, clamp(x.v * .11, .2, .9), .8, .07); } else if (e === 'rail') { this.sweep(1500, 420, .22, .3 + x.k * .8, 1.6); this.tone(95, .12, .2 + x.k * .15, 'triangle', 45); } else if (e === 'root') this.tone(85, .07, .16, 'triangle', 50);
    else if (e === 'land') { this.tone(90, .18, clamp(x.impact * .08, .05, .5), 'sine', 40); this.hiss(700, .15, .3); } else if (e === 'crash') { this.hiss(1600, .5, .6); this.tone(140, .3, .4, 'sawtooth', 40); this.tone(900, .25, .08, 'square', 500, .12); }
    else if (e === 'puncture') { this.tone(700, .05, .4, 'square', 90); this.hiss(7000, 1.3, .3); } else if (e === 'pickup') { this.tone(660, .1, .15); this.tone(990, .16, .15, 'sine', 990, .08); } else if (e === 'drank' || e === 'ate') this.tone(520, .12, .1, 'sine', 700);
    else if (e === 'pump') { this.hiss(1100, .3, .22); this.tone(150, .12, .08, 'sine', 90); } else if (e === 'link') { this.tone(1900, .04, .14, 'square', 1300); this.tone(620, .07, .1, 'triangle', 400, .05); } else if (e === 'cork') { this.tone(780, .05, .4, 'sine', 170); this.hiss(1800, .06, .5); if (x.first) for (let i = 0; i < 4; i++) this.sweep(3400 - i * 300, 1900, .95, .34 - i * .06, .8, .05 + i * .75); } else if (e === 'trophy') [[523, 0], [523, .16], [523, .3], [698, .44], [880, .72], [1047, 1]].forEach(([f, d]) => { this.tone(f, d < .4 ? .13 : .42, .13, 'triangle', f, d); this.tone(f / 2, d < .4 ? .13 : .42, .07, 'square', f / 2, d); }); else if (e === 'angry' || e === 'yes') { if (x.k > .02) this[e](x.k * .3); } else if (e === 'beep') this.tone(440, .16, .25, 'square'); else if (e === 'go') { this.hiss(6500, .05, 1.3); this.hiss(1500, .3, .9); this.tone(170, .16, .6, 'triangle', 45); this.hiss(700, .7, .22, .1); } else if (e === 'bell') this.bell(x.k); else if (e === 'lap' || e === 'finish') [0, .12, .24].forEach((d, i) => this.tone([523, 659, 784][i], .25, .16, 'triangle', [523, 659, 784][i], d)); else if (e === 'thunder') this.hiss(180, 2.6, 1.2, .5);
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
  update(r, w, crowd, on, bike) {
    if (!this.c) return; const n = this.c.currentTime, set = (p, v, k = .06) => p.setTargetAtTime(v, n, k), v = on ? r.v : 0, roll = r.state === 'ride' && !r.air;
    const skid = clamp((r.sliding ? .7 : 0) + (r.spinning ? .5 : 0) + Math.abs(r.slipF || 0) * .5, 0, 1); // tyres are near silent rolling: they speak up on rough ground and when they let go
    set(this.tyre.g.gain, roll ? clamp(v / 14, 0, 1) * (.018 + ({ grass: .02, rock: .08, mud: .03 }[r.surface] || 0) + clamp(r.bump, 0, .6) * .16) + skid * clamp(v / 6, 0, 1) * .22 : 0); set(this.tyre.fl.frequency, ({ grass: 260, mud: 330, rock: 700 }[r.surface] || 480) + v * 28); set(this.wind.g.gain, clamp(v / 16, 0, 1) ** 2 * .1 + w.rain * .06); set(this.rainS.g.gain, w.rain * .13);
    // freehub: wheel turning, feet not. 36 clicks per wheel turn, so it ticks at walking pace and buzzes at speed
    const rev = v / 2.645; set(this.hub.g.gain, r.state !== 'service' && !r.pedalling && v > .3 ? (r.state === 'ride' ? .3 : .16) * clamp(.55 + v / 14, 0, 1.1) : 0, .02); if (v > .3) set(this.hub.o.frequency, Math.max(4, rev * 36), .03);
    // cranks: a soft push for each leg
    const load = clamp((100 - r.cadence) / 60, .15, 1), turning = on && r.state === 'ride' && r.pedalling && r.cadence > 4, leg = Math.floor(r.crank / Math.PI);
    if (turning && leg !== this.leg) this.push(r.sprinting ? 1 : load); this.leg = leg;
    // suspension: a stroke per hit and a soft hiss while it keeps working
    const work = on && bike ? bike.work : 0; set(this.damper.g.gain, clamp((work - .3) * .3, 0, .2), .02); set(this.damper.fl.frequency, 1700 + work * 1100, .02); if (on && bike) for (const h of bike.hits) if (h.v > .35) this.stroke(h, bike.hard);
    // brakes: wet rotors howl until they are wiped clean, then just a dry scrub
    const br = on && r.state === 'ride' && r.braking && v > .5; set(this.howl.g.gain, br ? r.squeal * (.2 + clamp(v / 12, 0, 1) * .25) : 0, .025); if (br) set(this.howl.o.frequency, 250 + v * 10 + (1 - r.squeal) * 60, .04); set(this.pads.g.gain, br ? clamp(v / 12, .15, 1) * (.05 + .12 * r.squeal) : 0, .03); set(this.breath.g.gain, on ? clamp((55 - r.stamina) / 55, 0, 1) * .07 * (.5 + .5 * Math.sin(n * 7.5)) : 0);
    // heartbeat: creeps in at 160 bpm, loud from the red line on, always at the real rate
    if (on && (r.hr > 160 || r.bonked) && n > (this.beat || 0)) { const T = 60 / r.hr, v = r.bonked ? 1 : clamp((r.hr - 156) / 18, .15, 1); this.beat = n + T; this.thump(v); this.thump(v * .7, T * .32); }
    // groans: one per turn of the cranks once a heavy gear has been ground for a moment
    const cad = r.cadence, grind = on && r.state === 'ride' && r.pedalling && cad < 62; this.ground = grind ? (this.ground || 0) + Math.max(0, Math.min(.1, n - (this.last || n))) : 0; this.last = n;
    if (this.ground > .9 && n > (this.nextGroan || 0)) { this.nextGroan = n + clamp(60 / Math.max(cad, 20), .95, 1.7) * (.95 + Math.random() * .15); this.groan(clamp((68 - cad) / 36, .55, 1)); }
    // crowd: a murmur that grows into a roar, with claps, bells and shouts scattered by how many people are close
    const k = (this.near = on ? crowd : 0), el = Math.min(.1, Math.max(0, n - (this.crowdT ?? n))); this.crowdT = n; this.surge = Math.max(0, (this.surge || 0) - el * .5); const loud = k * (1 + this.surge);
    set(this.crowdL.g.gain, loud * .2, .25); set(this.crowdH.g.gain, loud * loud * .13 * (.8 + .2 * Math.sin(n * 3.1)), .25); const chance = (perSecond) => Math.random() < perSecond * el; // same rate at any frame rate
    if (k > .03) { if (chance(4 + loud * 22)) this.clap(.1 + loud * .22); if (chance(.3 + loud * 1.6)) this.cowbell(.018 + loud * .035); if (chance(.35 + loud * 2.4)) this.woo(.035 + loud * .07); if (chance(.25 + loud * .7)) this.hop(.04 + loud * .07); if (chance(.35 + loud * 1.1)) this.allez(.05 + loud * .08); }
  }
}
