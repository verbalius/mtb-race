// Recordings where a real one exists, the rest worked out in code.
import { clamp } from './track.js';
import { store } from './store.js';
import { recordings, STRIKES } from './recorded.js';
import { crickets, leaves, pawls, rain, space, TEETH, throng, thunder, tyres } from './samples.js';
/** Seconds until a sound from `d` metres is heard. Sound is made slow here (150 m/s, not 343), so that the bend in pitch is plain at bike speeds. */
const lag = (d) => Math.min(1.1, d / 150);
/** a recorded click on top of a made-up one: the snap is real, the ring of the hub shell comes after it */
function geared(c, ring, snap) {
  const n = Math.max(ring.length, Math.floor((snap.length * c.sampleRate) / snap.sampleRate)),
    b = c.createBuffer(1, n, c.sampleRate),
    y = b.getChannelData(0),
    a = ring.getChannelData(0),
    s = snap.getChannelData(0),
    q = snap.sampleRate / c.sampleRate;
  for (let i = 0; i < n; i++) y[i] = (a[i] || 0) * 0.45 + (s[Math.floor(i * q)] || 0) * 0.6;
  return b;
}
export class Sound {
  constructor() {
    this.muted = store.get('loam.mute') === '1';
    this.vol = this.fanVol = 1;
  }
  /** how loud everything is, and the crowd within it, 0 to 1 */
  levels(all, crowd) {
    this.vol = all;
    this.fanVol = crowd;
    if (!this.c) return;
    this.soften(this.soft ?? 1);
    for (const g of [this.crowd, this.fans]) g.gain.setTargetAtTime(crowd, this.c.currentTime, 0.05);
  }
  start() {
    if (this.c) return this.c.resume();
    const C = window.AudioContext || window.webkitAudioContext;
    if (!C) return;
    const c = new C();
    this.wire(c);
  }
  wire(c) {
    this.c = c;
    const at = (v, to) => {
      const g = c.createGain();
      g.gain.setValueAtTime(v, 0);
      g.connect(to);
      return g;
    }; // levels are set as events: Firefox forgets a plain `.value` and starts from full volume
    // everything ends in one gentle compressor, so a crash in front of a full crowd is loud without breaking up
    const squash = c.createDynamicsCompressor(),
      end = at(0.95, c.destination);
    for (const [k, v] of [
      ['threshold', -17],
      ['knee', 14],
      ['ratio', 3.2],
      ['attack', 0.004],
      ['release', 0.16],
    ])
      squash[k].value = v;
    squash.connect(end);
    this.main = at(this.muted ? 0 : 0.7 * this.vol, squash);
    this.out = at(0, this.main);
    this.fans = at(this.fanVol, this.out);
    this.line = at(1, this.main); // `out` is the race, `line` the starter, who is heard while the race is still silent
    // the place itself: what you do yourself echoes a little, what happens further away echoes more
    const echo = (valley) => {
      const v = c.createConvolver(),
        g = at(valley ? 0.03 : 0.1, (this.out2 ||= at(1, this.main)));
      v.normalize = false;
      v.buffer = space(c, valley);
      v.connect(g);
      return { v, g };
    };
    this.woods = echo(false);
    this.valley = echo(true);
    this.verb = at(1, this.woods.v);
    this.verb.connect(this.valley.v);
    const own = at(0.1, this.verb);
    this.out.connect(own);
    const pan = (to) => {
      const p = c.createStereoPanner?.();
      if (!p) return { in: at(1, to), pan: null };
      p.connect(to);
      return { in: p, pan: p.pan };
    };
    this.panner = pan;
    {
      const q = pan(this.out),
        v = at(0.35, this.verb);
      this.crowd = at(this.fanVol, q.in);
      this.crowd.connect(v);
      this.crowdPan = q.pan;
    }
    const b = (this.noise = c.createBuffer(1, c.sampleRate * 2, c.sampleRate)),
      d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const loop = (type, f, q, to = this.out) => {
      const s = c.createBufferSource(),
        fl = c.createBiquadFilter(),
        g = c.createGain();
      s.buffer = b;
      s.loop = true;
      fl.type = type;
      fl.frequency.value = f;
      fl.Q.value = q;
      g.gain.setValueAtTime(0, 0);
      s.connect(fl).connect(g).connect(to);
      s.start();
      return { g, fl };
    };
    const play = (buf, to = this.out, rate = 1) => {
      const s = c.createBufferSource(),
        fl = c.createBiquadFilter(),
        g = c.createGain();
      s.buffer = buf;
      s.loop = true;
      s.playbackRate.value = rate;
      fl.type = 'lowpass';
      fl.frequency.value = 18000;
      g.gain.setValueAtTime(0, 0);
      s.connect(fl).connect(g).connect(to);
      s.start(0, Math.random() * buf.duration);
      return { g, fl, s };
    };
    const ground = tyres(c);
    this.tyres = Object.fromEntries(Object.entries(ground).map(([k, b]) => [k, play(b)]));
    this.skid = play(ground.trail, this.out, 0.8);
    this.film = loop('highpass', 3200, 0.4); // film: water thrown off the tread
    const L = pan(this.out),
      R = pan(this.out);
    L.pan?.setValueAtTime(-0.8, 0);
    R.pan?.setValueAtTime(0.8, 0);
    this.wind = [loop('lowpass', 400, 0.3, L.in), loop('lowpass', 460, 0.3, R.in)];
    this.rainS = play(rain(c), this.main);
    this.leaves = play(leaves(c));
    this.crickets = play(crickets(c));
    this.roll = thunder(c);
    this.damper = loop('bandpass', 900, 1.1);
    // three riders near you can be heard by themselves: their tyres, their freehub, where they are
    this.mates = [0, 1, 2].map(() => {
      const q = pan(this.out),
        v = at(0.25, this.verb),
        far = this.shifter(q.in),
        bus = at(1, far);
      bus.connect(v);
      return { pan: q.pan, far, tyre: play(ground.trail, bus, 0.9 + Math.random() * 0.25), hub: null, bus, who: null };
    });
    const voice = (type, filters) => {
      const o = c.createOscillator(),
        g = c.createGain();
      o.type = type;
      o.frequency.value = 20;
      g.gain.setValueAtTime(0, 0);
      for (const [t, f, q, a] of filters) {
        const fl = c.createBiquadFilter(),
          k = c.createGain();
        fl.type = t;
        fl.frequency.value = f;
        fl.Q.value = q;
        k.gain.value = a;
        o.connect(fl).connect(k).connect(g);
      }
      g.connect(this.out);
      o.start();
      return { o, g };
    };
    this.crowdL = loop('bandpass', 620, 0.8, this.crowd);
    this.crowdH = loop('bandpass', 1500, 1, this.crowd); // murmur and roar
    this.applause = this.hands(c);
    this.shot = this.gun(c);
    {
      const n = 900,
        re = new Float32Array(n),
        im = new Float32Array(n);
      for (let i = 1; i < n; i++) im[i] = 0.012 * (i % 3 ? 1 : 1.5);
      this.teeth = c.createPeriodicWave(re, im, { disableNormalization: true });
    } // freehub: pawls dropping off teeth, a train of sharp clicks ringing in the hub shell
    const ratchet = () => {
      const h = voice('sawtooth', [
        ['bandpass', 2700, 5, 1],
        ['bandpass', 4600, 7, 0.8],
        ['bandpass', 7400, 6, 0.5],
      ]);
      h.o.setPeriodicWave(this.teeth);
      return h;
    };
    {
      const g = at(0, this.out),
        v = at(0.12, this.verb);
      g.connect(v);
      this.hub = { g, clicks: pawls(c), next: 0, tooth: 0 };
    }
    for (const m of this.mates) {
      m.hub = ratchet();
      m.hub.g.disconnect();
      m.hub.g.connect(m.bus);
    }
    // wet rotors: a detuned howl with a fast flutter, so it gobbles rather than beeps
    this.howl = voice('sawtooth', [
      ['bandpass', 380, 4, 1],
      ['bandpass', 760, 6, 0.5],
      ['bandpass', 1250, 6, 0.15],
    ]);
    const lfo = c.createOscillator(),
      dep = c.createGain();
    lfo.frequency.value = 27;
    dep.gain.value = 14;
    lfo.connect(dep).connect(this.howl.o.frequency);
    lfo.start();
    this.real = {};
    this.voice = {}; // the countdown does not wait for the rest
    this.unpacked = recordings(c, (k, b) => k.startsWith('count') && (this.voice[k] = b)).then((r) => {
      this.ready = true;
      this.settle(r, play);
    });
  }
  /** the recordings are unpacked: they take over from the made-up sounds */
  settle(r, play) {
    this.real = r;
    const c = this.c,
      swap = (node, b, k = 1) => {
        if (!b || !node) return;
        const s = c.createBufferSource(),
          v = c.createGain();
        s.buffer = b;
        s.loop = true;
        v.gain.setValueAtTime(k, 0);
        s.connect(v).connect(node.fl);
        s.start(0, Math.random() * b.duration);
        node.s?.stop();
        node.s?.disconnect();
        node.s = s;
      };
    const dirt = r.dirt || r.tyres,
      k = r.dirt ? 0.32 : 1.5; // that one was recorded far louder
    swap(this.tyres.trail, dirt, k);
    swap(this.tyres.rock, r.rocks || dirt, r.rocks ? 0.36 : k); // a rock garden, recorded at Fort William
    swap(this.skid, dirt, k * 1.13);
    for (const m of this.mates) swap(m.tyre, dirt, k);
    if (r.ratchet) this.hub.clicks = this.hub.clicks.map((b, i) => geared(c, b, r.ratchet[(i * 7) % r.ratchet.length]));
    this.gather(r);
    if (r.hotbrake) this.scream = play(r.hotbrake);
    swap(this.rainS, r.rain, 2.4);
    if (r.birds) this.birds = play(r.birds);
    this.gathered = Promise.resolve().then(() => {
      if (!r.cheer || r.roar) return;
      this.roar = play(throng(c, r.cheer), this.crowd);
      this.talk = play(
        throng(c, r.cheer, { T: 17, n: 200, low: 0.8, high: 1.08, long: 0.9, level: 0.1, dull: 2600 }),
        this.crowd,
      );
    });
    /* the hum of a crowd: hundreds of scraps on top of each other, too many to make out a word */ if (
      r.wetbrake ||
      r.howl
    )
      this.wail = Object.assign(
        play(r.wetbrake || r.howl),
        r.wetbrake ? { low: 0.86, level: 1.7 } : { low: 0.72, level: 1 },
      ); // level: how loud each was recorded
  }
  /** Real crowds, standing in a few places near the trail. Each is heard from where it is, so it comes at you, sweeps by and drops away behind. */
  gather(r) {
    const c = this.c,
      beds = [r.roar, r.finish, r.mad, r.finish2].filter(Boolean);
    if (!beds.length) return;
    this.groups = beds.map((b, i) => {
      const q = this.panner(this.out),
        far = this.shifter(q.in),
        fl = c.createBiquadFilter(),
        g = c.createGain(),
        s = c.createBufferSource(),
        echo = c.createGain();
      s.buffer = b;
      s.loop = true;
      s.playbackRate.setValueAtTime(0.96 + i * 0.025, 0);
      fl.type = 'lowpass';
      g.gain.setValueAtTime(0, 0);
      echo.gain.setValueAtTime(0.3 * this.fanVol, 0);
      s.connect(fl).connect(g).connect(far);
      g.connect(echo).connect(this.verb);
      s.start(0, Math.random() * b.duration);
      return { g, fl, far, pan: q.pan, at: null, free: 0 };
    });
    if (r.hum) {
      const s = c.createBufferSource(),
        g = c.createGain(),
        fl = c.createBiquadFilter();
      s.buffer = r.hum;
      s.loop = true;
      fl.type = 'lowpass';
      fl.frequency.value = 3200;
      g.gain.setValueAtTime(0, 0);
      s.connect(fl).connect(g).connect(this.crowd);
      s.start();
      this.talk = { g, fl, s };
    }
  }
  /** Sound needs time to arrive, and that time changes as you ride: this delay is what bends the pitch, up as you close in and down once you are past, on any speaker. */
  shifter(to) {
    const d = this.c.createDelay(1.2);
    d.connect(to);
    return d;
  }
  /** move a sound to `d` metres away. `jump`: it is somewhere new, so do not slide there */
  shift(node, d, jump) {
    const t = lag(d),
      p = node.delayTime,
      n = this.c.currentTime;
    if (jump || Math.abs(t - (node.lag ?? t)) > 0.05) {
      p.cancelScheduledValues(n);
      p.setValueAtTime(t, n);
    } else p.setTargetAtTime(t, n, 0.05);
    node.lag = t;
  }
  /** once a frame: which people each crowd stands for, how loud they are and where */
  pass(k, loud, set) {
    const n = this.c.currentTime,
      e = this.ear;
    for (const q of this.groups) {
      const w = q.at && e ? this.whereIs(q.at) : null;
      if (k < 0.02 || !e || !w || w.d > 46) {
        set(q.g.gain, 0, 0.12);
        if (q.at) {
          q.at = null;
          q.free = n + 0.35; // let it die away before it moves
        } else if (k >= 0.02 && e && n > q.free) {
          const open = (this.faces || []).filter(
            (p) =>
              Math.hypot(p.x - e.x, p.z - e.z) < 42 &&
              this.groups.every((o) => !o.at || Math.hypot(o.at.x - p.x, o.at.z - p.z) > 8),
          );
          if (open.length) {
            q.at = open[Math.floor(Math.random() * open.length)];
            this.shift(q.far, this.whereIs(q.at).d, true);
          }
        }
        continue;
      }
      const close = 6 / (6 + w.d);
      this.shift(q.far, w.d);
      set(q.pan, w.side, 0.05);
      set(q.g.gain, close ** 1.3 * clamp(0.25 + loud * 0.75, 0, 1.5) * 0.85 * this.fanVol, 0.07);
      set(q.fl.frequency, (1400 + 15000 * close) * (w.back ? 0.6 : 1), 0.08); // duller once it is behind you
    }
  }
  /** a recording played once. `rate` changes its pitch, `from` and `t` take a piece out of it */
  once(name, v, { rate = 1, delay = 0, from = 0, t = 0 } = {}) {
    const have = this.real?.[name],
      b = Array.isArray(have) ? have[Math.floor(Math.random() * have.length)] : have;
    if (!this.c || !b) return false;
    const c = this.c,
      n = c.currentTime + delay,
      s = c.createBufferSource(),
      g = c.createGain();
    s.buffer = b;
    s.playbackRate.setValueAtTime(rate, 0);
    g.gain.setValueAtTime(v, 0);
    g.gain.setValueAtTime(v, n);
    if (t) g.gain.setTargetAtTime(0, n + t, 0.06);
    s.connect(g).connect(this.to || this.out);
    s.start(n, from);
    if (t) s.stop(n + t + 0.4);
    return true;
  }
  mute() {
    this.muted = !this.muted;
    store.set('loam.mute', this.muted ? '1' : '0');
    this.soften(this.soft ?? 1);
    return this.muted;
  }
  /** the game steps back while someone is talking */
  soften(k) {
    this.soft = k;
    if (this.c)
      this.main.gain.setTargetAtTime(this.muted ? 0 : 0.7 * k * this.vol, this.c.currentTime, this.muted ? 0.01 : 0.12);
  }
  /** on the start line: nothing is heard but rain and the starter, until `open` */
  hush() {
    if (!this.c) return;
    const g = this.out.gain,
      n = this.c.currentTime;
    g.cancelScheduledValues(0);
    g.setValueAtTime(0, n);
  }
  open(after = 0, t = 0.02) {
    if (!this.c) return;
    const g = this.out.gain,
      n = this.c.currentTime;
    g.cancelScheduledValues(n);
    g.setValueAtTime(0, n);
    g.setTargetAtTime(1, n + after, t);
  }
  /** Play what `f` plays from a place in the world: quieter, duller and more echoing with distance, on the side it is on. `near` is how far it carries. */
  from(p, f, near = 7, loud = 1) {
    if (!this.c || !p) return f();
    const c = this.c,
      e = this.ear,
      was = this.to;
    if (!e) return f();
    const { d, side, back } = this.whereIs(p),
      n = c.currentTime,
      a = c.createGain(),
      l = c.createBiquadFilter(),
      q = this.panner(this.out),
      v = c.createGain();
    a.gain.setValueAtTime((loud * near) / (near + d), n);
    l.type = 'lowpass';
    l.frequency.value = (600 + 15000 * Math.exp(-d / 45)) * (back ? 0.75 : 1);
    q.pan?.setValueAtTime(side, n);
    v.gain.setValueAtTime(Math.min(1, 0.15 + d / 45), n);
    // where it will be over the next seconds if you keep riding: louder and higher until you are level, then lower and fading
    const go = this.moving;
    if (go && Math.hypot(go.x, go.z) > 2) {
      const far = this.shifter(q.in);
      far.delayTime.setValueAtTime(lag(d), n);
      for (let i = 1; i <= 12; i++) {
        const t = i * 0.2,
          w = this.whereIs({ x: p.x - go.x * t, z: p.z - go.z * t, y: p.y });
        far.delayTime.linearRampToValueAtTime(lag(w.d), n + t);
        a.gain.linearRampToValueAtTime((loud * near) / (near + w.d), n + t);
        q.pan?.linearRampToValueAtTime(w.side, n + t);
      }
      a.connect(l).connect(far);
    } else a.connect(l).connect(q.in);
    l.connect(v).connect(this.verb);
    this.to = a;
    try {
      f();
    } finally {
      this.to = was;
    }
  }
  whereIs(p) {
    const e = this.ear,
      dx = p.x - e.x,
      dz = p.z - e.z,
      d = Math.hypot(dx, dz, (p.y ?? e.y) - e.y);
    return { d, side: clamp((dx * e.rx + dz * e.rz) / (d + 1.5), -1, 1) * 0.9, back: dx * -e.rz + dz * e.rx > 0 };
  }
  /** something solid rung by a blow: metal, stone or wood depending on its pitches */
  ring(freqs, t, v, delay = 0, type = 'sine') {
    freqs.forEach((f, i) =>
      this.tone(f * (0.97 + Math.random() * 0.06), t / (1 + i * 0.45), v / (1 + i * 0.6), type, f * 0.985, delay),
    );
  }
  clank(v, delay = 0) {
    if (this.once('metal', v * 2.6, { rate: 1 + Math.random() * 0.5, delay, t: 0.3 })) return;
    this.ring([395, 910, 1480, 2360, 3710], 0.16 + Math.random() * 0.1, v, delay);
    this.sweep(3600, 1800, 0.03, v * 1.6, 1.2, delay);
  } // a bike hitting the ground
  grit(n, v, t, delay = 0) {
    for (let i = 0; i < n; i++) {
      const d = delay + Math.random() ** 1.6 * t;
      this.sweep(2400 + Math.random() * 3600, 1500, 0.012 + Math.random() * 0.02, v * (0.3 + Math.random()), 2.5, d);
    }
  } // stones and soil coming down again
  /** birds: they keep to the trees, and stay quiet in the rain and near a crowd */
  bird(e, dusk) {
    if (this.birds) return; // real ones are singing
    const a = Math.random() * 6.283,
      d = 14 + Math.random() * 34,
      p = { x: e.x + Math.sin(a) * d, z: e.z + Math.cos(a) * d, y: e.y + 6 + Math.random() * 8 },
      u = Math.random(),
      k = 0.9 + Math.random() * 0.2;
    this.from(
      p,
      () => {
        if (u < 0.3) {
          let t = 0;
          for (let i = 0; i < 13; i++) {
            const f = (5300 - i * 190) * k;
            this.tone(f, 0.05, 0.085, 'sine', f * 0.8, t);
            t += 0.115 - i * 0.004;
          }
          this.tone(3600 * k, 0.1, 0.1, 'sine', 5200 * k, t);
          this.tone(5200 * k, 0.12, 0.09, 'sine', 3000 * k, t + 0.1);
        } // chaffinch: runs down the scale and signs off
        else if (u < 0.55) {
          for (let i = 0; i < 4 + Math.random() * 3; i++) {
            this.tone(4700 * k, 0.1, 0.09, 'sine', 4600 * k, i * 0.3);
            this.tone(3500 * k, 0.13, 0.08, 'sine', 3450 * k, i * 0.3 + 0.13);
          }
        } // great tit: "tea-cher, tea-cher"
        else if (u < 0.72) {
          let t = 0;
          for (let i = 0; i < 9; i++) {
            const f = (2200 + Math.random() * 2400) * k;
            this.tone(f, 0.06 + Math.random() * 0.12, 0.075, 'sine', f * (0.7 + Math.random() * 0.7), t);
            t += 0.08 + Math.random() * 0.16;
          }
        } // a blackbird making it up
        else if (u < 0.84) {
          for (let i = 0; i < 15; i++) {
            this.tone(880 * k, 0.03, 0.3 * Math.exp(-i * 0.09), 'triangle', 620 * k, i * 0.052);
          }
        } // woodpecker
        else {
          [0, 0.42].forEach((t, i) => this.tone((i ? 505 : 625) * k, 0.24, 0.17, 'sine', (i ? 495 : 610) * k, t));
        } // cuckoo
      },
      34,
    );
  }
  /** The start official counts: 10, 5 to 1, and 0 for "go". Said by somebody standing next to you, with the crowd a little lower under each word. Asked for before it is unpacked, it comes a moment later. False if there is no recording of it */
  count(n, late = 0) {
    const b = this.voice?.[`count${n}`];
    if (!this.c || (n > 5 && n !== 10)) return false;
    if (!b) {
      if (this.ready) return false;
      if (late < (n === 10 ? 3 : 0.5)) setTimeout(() => this.count(n, late + 0.05), 50);
      return true;
    }
    const c = this.c,
      t = c.currentTime,
      s = c.createBufferSource(),
      soft = c.createBiquadFilter(),
      g = c.createGain(),
      far = c.createGain(),
      ground = c.createDelay(0.05),
      low = c.createGain(),
      p = c.createPanner();
    s.buffer = b;
    // a person at your left elbow, a step ahead: not in your ears, but out in the air with you
    p.panningModel = 'HRTF';
    p.refDistance = 1;
    p.positionX.value = -1.25;
    p.positionY.value = 0.15;
    p.positionZ.value = -0.8;
    soft.type = 'lowpass';
    soft.frequency.value = 5200; // helmet over the ears
    g.gain.value = 0.72;
    ground.delayTime.value = 0.007; // and once more off the ground
    low.gain.value = 0.3;
    far.gain.value = 0.55;
    s.connect(soft).connect(g).connect(p).connect(this.line);
    g.connect(ground).connect(low).connect(p);
    g.connect(far).connect(this.verb);
    s.start(t);
    for (const q of [this.crowd, this.fans]) {
      q.gain.setTargetAtTime(this.fanVol * 0.45, t, 0.04);
      q.gain.setTargetAtTime(this.fanVol, t + b.duration, 0.18);
    }
    return true;
  }
  /** a countdown pip */
  pip() {
    if (!this.c) return;
    const c = this.c,
      n = c.currentTime,
      o = c.createOscillator(),
      g = c.createGain();
    o.type = 'triangle';
    o.frequency.value = 520;
    g.gain.setValueAtTime(0, n);
    g.gain.linearRampToValueAtTime(0.32, n + 0.015);
    g.gain.setValueAtTime(0.32, n + 0.12);
    g.gain.linearRampToValueAtTime(0, n + 0.2);
    o.connect(g).connect(this.line);
    o.start(n);
    o.stop(n + 0.21);
  }
  tone(f, t = 0.12, v = 0.2, type = 'sine', to = f, delay = 0) {
    if (!this.c) return;
    const c = this.c,
      n = c.currentTime + delay,
      o = c.createOscillator(),
      g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f, n);
    o.frequency.exponentialRampToValueAtTime(to, n + t);
    g.gain.setValueAtTime(v, n);
    g.gain.exponentialRampToValueAtTime(0.001, n + t);
    o.connect(g).connect(this.to || this.out);
    o.start(n);
    o.stop(n + t);
  }
  hiss(f, t, v, delay = 0) {
    if (!this.c) return;
    const c = this.c,
      n = c.currentTime + delay,
      s = c.createBufferSource(),
      l = c.createBiquadFilter(),
      g = c.createGain();
    s.buffer = this.noise;
    l.type = 'lowpass';
    l.frequency.value = f;
    g.gain.setValueAtTime(v, n);
    g.gain.exponentialRampToValueAtTime(0.001, n + t);
    s.connect(l)
      .connect(g)
      .connect(this.to || this.out);
    s.start(n, Math.random());
    s.stop(n + t);
  }
  // --- the crowd
  /** one voice shouting: pitch glides f0 > f1 > f2 through a mouth shape */
  shout(f0, f1, f2, t, v, [a, b], delay = 0) {
    if (!this.c) return;
    const c = this.c,
      n = c.currentTime + delay,
      o = c.createOscillator(),
      g = c.createGain();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(f0, n);
    o.frequency.linearRampToValueAtTime(f1, n + t * 0.35);
    o.frequency.linearRampToValueAtTime(f2, n + t);
    g.gain.setValueAtTime(0.001, n);
    g.gain.linearRampToValueAtTime(v, n + t * 0.18);
    g.gain.setValueAtTime(v, n + t * 0.55);
    g.gain.linearRampToValueAtTime(0.001, n + t);
    for (const [f, k] of [
      [a, 1],
      [b, 0.5],
    ]) {
      const l = c.createBiquadFilter(),
        m = c.createGain();
      l.type = 'bandpass';
      l.frequency.value = f;
      l.Q.value = 5;
      m.gain.value = k;
      o.connect(l).connect(m).connect(g);
    }
    g.connect(this.to || this.out);
    o.start(n);
    o.stop(n + t);
  }
  /** somebody in the crowd: a man, a woman or a child, with a mouth to match */
  body() {
    const u = Math.random(),
      m = u < 0.42 ? 1 : u < 0.82 ? 1.22 : 1.5;
    return { p: (m === 1 ? 135 : m < 1.3 ? 235 : 330) * (0.85 + Math.random() * 0.35), m };
  }
  /** a handful of people cheering at once: a soft swell of breathy noise, no single voice to be heard */
  cheer(v, d = 0) {
    if (this.once('shout', v * 1.4, { rate: 0.92 + Math.random() * 0.16, delay: d })) return;
    if (this.real?.cheer) {
      const D = this.real.cheer.duration;
      for (let i = 0; i < 2; i++)
        this.once('cheer', v * 1.5, {
          rate: 0.78 + Math.random() * 0.36,
          delay: d + Math.random() * 0.25,
          from: Math.random() * (D - 1.6),
          t: 0.5 + Math.random() * 0.7,
        });
      return;
    }
    const f = 700 + Math.random() * 500;
    this.sweep(f, f * 1.7, 0.5 + Math.random() * 0.4, v, 0.8, d);
    this.sweep(f * 2.2, f * 2.6, 0.5, v * 0.4, 0.8, d + 0.08);
  }
  /** A marshal's whistle: the pea inside makes it warble. The same whistle twice for a rider coming, three times for a rider down. */
  marshal(p) {
    if (!this.c) return;
    this.from(
      p,
      () => {
        for (const [d, t] of p.down
          ? [
              [0, 0.2],
              [0.32, 0.2],
              [0.64, 0.42],
            ]
          : [
              [0, 0.2],
              [0.36, 0.42],
            ])
          if (!this.once('pip', 0.95, { rate: 0.98 + Math.random() * 0.04, delay: d })) this.pea(0.45, t, d);
      },
      30,
      Math.max(this.fanVol, 0.5),
    );
  }
  pea(v, t, delay = 0) {
    const c = this.c,
      n = c.currentTime + delay,
      f = 2750 + Math.random() * 250,
      g = c.createGain(),
      warble = c.createOscillator(),
      deep = c.createGain(),
      bend = c.createGain();
    warble.frequency.value = 34 + Math.random() * 8;
    deep.gain.value = 0.35;
    bend.gain.value = 95;
    g.gain.setValueAtTime(0, n);
    g.gain.linearRampToValueAtTime(v * 0.6, n + 0.02);
    g.gain.setValueAtTime(v * 0.6, n + t - 0.05);
    g.gain.linearRampToValueAtTime(0, n + t);
    warble.connect(bend);
    const amp = c.createGain();
    amp.gain.value = 0.65;
    warble.connect(deep).connect(amp.gain);
    for (const [q, k] of [
      [1, 1],
      [1.13, 0.5],
      [2, 0.12],
    ]) {
      const o = c.createOscillator(),
        l = c.createGain();
      o.frequency.setValueAtTime(f * q * 0.93, n);
      o.frequency.exponentialRampToValueAtTime(f * q, n + 0.04);
      l.gain.value = k;
      bend.connect(o.frequency);
      o.connect(l).connect(amp);
      o.start(n);
      o.stop(n + t + 0.02);
    }
    amp.connect(g).connect(this.to || this.out);
    warble.start(n);
    warble.stop(n + t + 0.02);
    this.sweep(f, f * 1.02, t, v * 0.5, 5, delay); // breath
  }
  whistle(v, d = 0) {
    const f = 2100 + Math.random() * 700;
    this.tone(f * 0.8, 0.16, v, 'sine', f * 1.25, d);
    this.tone(f * 1.25, 0.3 + Math.random() * 0.25, v, 'sine', f * 0.85, d + 0.17);
    this.sweep(f * 1.3, f, 0.3, v * 0.5, 6, d + 0.1);
  } // through the fingers
  /** `notes` held together through a brassy throat: an air horn, or a car honking from the car park */
  honk(notes, t, v, d = 0, throat = 1500) {
    if (!this.c) return;
    const c = this.c,
      n = c.currentTime + d,
      g = c.createGain(),
      l = c.createBiquadFilter();
    l.type = 'lowpass';
    l.frequency.value = throat;
    l.Q.value = 1.2;
    g.gain.setValueAtTime(0.001, n);
    g.gain.linearRampToValueAtTime(v, n + 0.025);
    g.gain.setValueAtTime(v, n + t - 0.05);
    g.gain.linearRampToValueAtTime(0.001, n + t);
    l.connect(g).connect(this.to || this.out);
    for (const f of notes) {
      const o = c.createOscillator();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(f * 0.94, n);
      o.frequency.linearRampToValueAtTime(f, n + 0.04);
      o.connect(l);
      o.start(n);
      o.stop(n + t);
    }
  }
  airhorn(v, d = 0) {
    if (Math.random() < 0.6 && this.once('airhorn', v, { rate: 0.94 + Math.random() * 0.12, delay: d })) return;
    const f = 440 + Math.random() * 90,
      n = Math.random() < 0.5 ? 1 : 3;
    if (this.real?.horn) {
      const rate = 0.9 + Math.random() * 0.2,
        call = [[0.5], [0.14, 0.14, 0.5], [0.3, 0.7], [0.12, 0.12, 0.12, 0.12, 0.5]][Math.floor(Math.random() * 4)];
      let at = d;
      for (const t of call) {
        this.once('horn', v * 1.6, { rate, delay: at, t });
        at += t + 0.1;
      }
      return;
    }
    for (let i = 0; i < n; i++)
      this.honk(
        [f, f * 1.007, f * 1.26],
        n > 1 && i < 2 ? 0.16 : 0.6 + Math.random() * 0.4,
        v * 0.45,
        d + i * 0.22,
        2300,
      );
  }
  car(v, d = 0) {
    const f = 330 + Math.random() * 60,
      n = 2 + Math.floor(Math.random() * 2);
    for (let i = 0; i < n; i++) this.honk([f, f * 1.25], i === n - 1 ? 0.34 : 0.13, v * 0.55, d + i * 0.21, 950);
  }
  /** twenty people clapping, each at their own pace, as one endless loop */
  hands(c) {
    const T = 6,
      b = c.createBuffer(1, c.sampleRate * T, c.sampleRate),
      x = b.getChannelData(0),
      len = Math.floor(c.sampleRate * 0.02);
    for (let who = 0; who < 20; who++) {
      const beats = Math.round(T * (2.6 + Math.random() * 1.8)),
        gap = T / beats,
        off = Math.random() * gap,
        loud = 0.25 + Math.random() * 0.75,
        w = (2 * Math.PI * (900 + Math.random() * 1300)) / c.sampleRate; // cupped or flat palms
      for (let k = 0; k < beats; k++) {
        const at = Math.floor(((off + (k + (Math.random() - 0.5) * 0.16) * gap + T) % T) * c.sampleRate),
          v = loud * (0.7 + Math.random() * 0.3);
        for (let i = 0; i < len; i++)
          x[(at + i) % x.length] +=
            v * Math.exp(-i / (len * 0.16)) * ((Math.random() * 2 - 1) * 0.6 + Math.sin(w * i) * 0.5) * 0.3;
      }
    }
    const s = c.createBufferSource(),
      g = c.createGain();
    s.buffer = b;
    s.loop = true;
    g.gain.setValueAtTime(0, 0);
    s.connect(g).connect(this.crowd);
    s.start();
    return g;
  }
  yes(v) {
    const p = 165 + Math.random() * 45;
    this.shout(p, p * 1.45, p * 1.1, 0.34, v, [520, 1950]);
    this.sweep(6200, 5400, 0.34, v * 1.1, 1.2, 0.27);
  } // "yesss!"
  angry(v) {
    const p = 120 + Math.random() * 25;
    this.shout(p * 1.25, p * 1.15, p * 0.75, 0.5, v, [640, 1080]);
    [0.3, 0.9].forEach((d) => this.tone(130, 0.07, v * 0.8, 'triangle', 70, d));
  } // "argh", and a fist on the bars
  clap(v, d = 0) {
    this.sweep(1500 + Math.random() * 900, 1100, 0.035, v, 1.6, d);
  }
  /** each bell has its own size and arm: rung steadily for a few seconds, or shaken in a hurry */
  cowbell(v) {
    if (this.real?.cowbell) {
      const rate = 0.62 + Math.random() * 0.75,
        quick = Math.random() < 0.5,
        gap = quick ? 0.13 + Math.random() * 0.04 : 0.27 + Math.random() * 0.1,
        n = quick ? 8 + Math.floor(Math.random() * 10) : 5 + Math.floor(Math.random() * 6);
      for (let i = 0; i < n; i++)
        this.once('cowbell', v * 4 * (i % 2 ? 0.7 : 1) * (0.8 + Math.random() * 0.3), {
          rate: rate * (i % 2 ? 1.015 : 1),
          delay: i * gap * (0.95 + Math.random() * 0.1),
          from: STRIKES[Math.floor(Math.random() * STRIKES.length)],
          t: gap * 0.9,
        });
      return;
    }
    const f = 520 + Math.random() * 240,
      n = 5 + Math.floor(Math.random() * 6);
    for (let i = 0; i < n; i++) {
      const d = i * (0.13 + Math.random() * 0.02);
      this.tone(f, 0.11, v, 'square', f * 0.99, d);
      this.tone(f * 1.505, 0.08, v * 0.7, 'square', f * 1.5, d);
    }
  }
  /** the rescue helicopter: blades thudding through a low roar, a turbine whining on top */
  chopper(k) {
    if (!this.c || (!k && !this.heli)) return;
    const c = this.c,
      n = c.currentTime;
    if (!this.heli) {
      const g = c.createGain(),
        src = c.createBufferSource(),
        low = c.createBiquadFilter(),
        chop = c.createGain(),
        beat = c.createOscillator(),
        dep = c.createGain(),
        jet = c.createOscillator(),
        jg = c.createGain();
      g.gain.setValueAtTime(0, n);
      src.buffer = this.noise;
      src.loop = true;
      low.type = 'lowpass';
      low.frequency.value = 340;
      low.Q.value = 1.2;
      chop.gain.value = 0.5;
      beat.type = 'sawtooth';
      beat.frequency.value = 12.5;
      dep.gain.value = -0.5;
      beat.connect(dep).connect(chop.gain);
      src.connect(low).connect(chop).connect(g);
      jet.type = 'triangle';
      jet.frequency.value = 1240;
      jg.gain.value = 0.012;
      jet.connect(jg).connect(g);
      g.connect(this.main);
      for (const o of [src, beat, jet]) o.start();
      this.heli = { g, low, nodes: [src, beat, jet] };
    }
    const h = this.heli;
    if (!k) {
      h.quiet = (h.quiet || 0) + 1;
      if (h.quiet > 90) {
        h.nodes.forEach((o) => o.stop());
        h.g.disconnect();
        this.heli = null;
        return;
      }
    } else h.quiet = 0;
    h.g.gain.setTargetAtTime(k * k * 0.8, n, 0.08);
    h.low.frequency.setTargetAtTime(160 + 420 * k, n, 0.1);
  }
  pistol() {
    if (!this.c) return;
    const s = this.c.createBufferSource();
    s.buffer = this.shot;
    const g = this.c.createGain();
    g.gain.setValueAtTime(this.real?.shot ? 1.35 : 1.7, 0);
    s.connect(g).connect(this.line);
    s.start();
    const was = this.to;
    this.to = this.line;
    this.once('shot', 1.1, { rate: 1.35 });
    this.to = was;
  } // a sharp crack over a real shot, heard while the race is still silent
  /** the starter's gun: an instant crack across every pitch, a short hard body, then the shot rolling back off the hills */
  gun(c) {
    const R = c.sampleRate,
      b = c.createBuffer(1, R * 1.6, R),
      x = b.getChannelData(0),
      N = () => Math.random() * 2 - 1,
      back = [
        [0.085, 0.3, 0.45],
        [0.17, 0.24, 0.35],
        [0.29, 0.17, 0.25],
        [0.46, 0.11, 0.18],
        [0.7, 0.06, 0.13],
      ];
    let low = 0,
      dull = 0,
      was = 0;
    for (let i = 0; i < x.length; i++) {
      const t = i / R,
        w = N();
      low += (w - low) * 0.45;
      const crisp = w - was * 0.6;
      was = w; // `low` is the bark, `crisp` the snap
      let v =
        crisp * 1.6 * Math.exp(-t / 0.006) +
        low * 2.4 * Math.exp(-t / 0.028) +
        Math.sin(2 * Math.PI * (210 * t + 14 * (1 - Math.exp(-t / 0.012)))) * 0.9 * Math.exp(-t / 0.03);
      let far = low * 0.1 * Math.exp(-t / 0.38) * Math.min(1, t / 0.03);
      for (const [d, a, k] of back) if (t > d) far += w * a * Math.exp(-(t - d) / (0.03 + d * 0.12)) * (k + 0.3);
      dull += (far - dull) * 0.3;
      v = Math.tanh(v * 1.7) + dull * 1.5; // echoes lose their edge on the way
      x[i] = v * Math.min(1, (x.length - i) / (R * 0.2));
    }
    let top = 0;
    for (const v of x) top = Math.max(top, Math.abs(v));
    for (let i = 0; i < x.length; i++) x[i] *= 1.38 / top;
    return b; // as loud as it can be without breaking up
  }
  /** how much higher this rider's voice is: women's are */
  higher(who) {
    return this.women?.(who) ? 1.75 : 1;
  }
  /** riders shoving: a grunt each in their own voice, and tempers go if it carries on. `who` tells the voices apart, `k` is how hard and near */
  scrap(k, who = 0, d = 0) {
    if (!this.c || k < 0.04) return;
    const n = this.c.currentTime,
      t = (this.tempers ||= new Map()),
      was = t.get(who) || { at: n, hot: 0 },
      hot = clamp(was.hot - (n - was.at) * 0.14, 0, 1.2) + 0.3;
    t.set(who, { at: n, hot });
    const up = this.higher(who),
      p = (104 + ((who * 37) % 5) * 11) * up,
      m = (up > 1 ? 1.16 : 1) + ((who * 53) % 4) * 0.05,
      v = 0.1 + k * 0.2;
    this.shout(p * 1.35, p * 1.15, p * 0.8, 0.17 + k * 0.1, v, [520 * m, 1050 * m], d);
    this.sweep(900, 420, 0.16, v * 1.3, 1, d + 0.03);
    if (hot < 0.55) return; // "uhh"
    const e = d + 0.26 + Math.random() * 0.12,
      r = Math.random();
    if (r < 0.38)
      this.shout(p * 1.7, p * 2.1, p * 1.5, 0.3, v, [500 * m, 1900 * m], e); // "hey!"
    else if (r < 0.7) {
      this.shout(p * 1.6, p * 1.9, p * 1.7, 0.16, v, [470 * m, 820 * m], e);
      this.shout(p * 1.8, p * 1.7, p * 1.2, 0.16, v, [340 * m, 2150 * m], e + 0.13);
    } // "oi!"
    else {
      this.shout(p * 1.25, p * 1.45, p * 0.75, 0.55, v, [640 * m, 1150 * m], e);
      this.shout(p * 0.63, p * 0.72, p * 0.4, 0.5, v * 0.7, [420 * m, 900 * m], e + 0.02);
    } // "rrraagh"
  }
  /** going down: a short startled "waah!", and the wind knocked out on landing */
  yell(k, who = 0) {
    if (k < 0.04) return;
    const up = this.higher(who),
      p = (150 + ((who * 37) % 5) * 14) * up,
      m = (up > 1 ? 1.16 : 1) + ((who * 53) % 4) * 0.05,
      v = 0.26 * k,
      t = 0.3 + Math.random() * 0.16;
    this.shout(p * 1.5, p * 2.15, p * 1.35, t, v, [760 * m, 1280 * m], 0.02);
    this.shout(p * 0.85, p * 0.8, p * 0.55, 0.2, v * 0.9, [500 * m, 980 * m], t + 0.16);
    this.sweep(1100, 500, 0.2, v * 1.2, 1, t + 0.16);
  }
  /** into a tree. k: how hard. A knock gets an "ouch"; a real hit knocks the breath out of them, and then they groan */
  ouch(k, who = 0, loud = 1) {
    if (loud < 0.04) return;
    const up = this.higher(who),
      p = (142 + ((who * 37) % 5) * 12) * up,
      m = (up > 1 ? 1.16 : 1) + ((who * 53) % 4) * 0.05,
      v = (0.22 + 0.16 * k) * loud;
    this.tone(120, 0.12, (0.2 + 0.5 * k) * loud, 'sine', 55); // the thud
    if (k < 0.45) {
      this.shout(p * 1.35, p * 1.65, p * 1.25, 0.17, v, [820 * m, 1300 * m], 0.05); // "ow"
      this.shout(p * 1.25, p * 1.05, p * 0.8, 0.15, v * 0.8, [450 * m, 880 * m], 0.19);
      this.sweep(5200, 3600, 0.1, v * 0.8, 1.5, 0.33); // "ch"
    } else {
      this.sweep(1500, 420, 0.18, v * 1.3, 0.9, 0.03);
      this.shout(p * 1.15, p, p * 0.6, 0.2, v, [520 * m, 900 * m], 0.03); // "oof"
      this.groan((0.45 + 0.5 * k) * loud, who, 0.42);
    }
  }
  /** a hot rotor singing: one thin, very high, slightly trembling note */
  squeak(v) {
    if (!this.c) return;
    const c = this.c,
      n = c.currentTime,
      t = 0.35 + Math.random() * 0.5,
      f = 5200 + Math.random() * 900,
      g = c.createGain(),
      lfo = c.createOscillator(),
      dep = c.createGain();
    g.gain.setValueAtTime(0, n);
    g.gain.linearRampToValueAtTime(v, n + 0.08);
    g.gain.setValueAtTime(v, n + t * 0.7);
    g.gain.linearRampToValueAtTime(0, n + t);
    g.connect(this.to || this.out);
    lfo.frequency.value = 31;
    dep.gain.value = 50;
    lfo.connect(dep);
    lfo.start(n);
    lfo.stop(n + t);
    const o = c.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(f * 0.97, n);
    o.frequency.linearRampToValueAtTime(f * 1.03, n + t);
    dep.connect(o.frequency);
    o.connect(g);
    o.start(n);
    o.stop(n + t);
  }
  /** a hand bell swung hard: two notes, the clapper hitting both sides */
  bell(k) {
    if (k < 0.03) return;
    for (let i = 0; i < 9; i++) {
      const d = i * 0.23,
        v = k * 0.2 * (1 - i * 0.07),
        f = i % 2 ? 1175 : 1245;
      this.tone(f, 0.8, v, 'sine', f * 0.998, d);
      this.tone(f * 2.76, 0.35, v * 0.45, 'sine', f * 2.75, d);
      this.tone(f * 5.4, 0.09, v * 0.3, 'triangle', f * 5.3, d);
    }
  }
  /** one of the people standing near you does something */
  someone(f) {
    const p = this.faces?.length ? this.faces[Math.floor(Math.random() * this.faces.length)] : null;
    p ? this.from({ x: p.x, z: p.z }, f, 16, this.fanVol) : f();
  }
  react(e, x) {
    const k = this.near || 0;
    if (k < 0.08) return;
    const many = (a, b) => a + Math.round(k * b),
      roar = (n, up = 1) => {
        this.surge = Math.max(this.surge || 0, up);
        for (let i = 0; i < Math.min(n, 4); i++) this.someone(() => this.cheer(0.06 + k * 0.07, Math.random() * 0.6));
      };
    if (e === 'crash' || e === 'chain' || e === 'puncture' || (e === 'msg' && x.text === 'landed sideways!')) {
      // a gasp, then a sinking "ohh" of breath
      this.sweep(700, 2600, 0.3, 0.1 + k * 0.3, 1.2);
      this.surge = 0;
      for (let i = 0; i < many(2, 3); i++) this.sweep(900, 480, 0.7, 0.05 + k * 0.06, 0.8, 0.2 + Math.random() * 0.2);
    } else if (e === 'remount') {
      roar(many(1, 2), 0.4);
      for (let i = 0; i < many(6, 14); i++) this.clap(0.12 + k * 0.15, i * 0.11 + Math.random() * 0.04);
    } // back up: they clap you on
    else if (e === 'pass') {
      roar(x.sprint ? many(4, 7) : 1, x.sprint ? 1.3 : 0.3);
      if (x.sprint) {
        this.cowbell(0.03 + k * 0.03);
        this.cowbell(0.03 + k * 0.03);
      }
    } else if (x.whip) {
      // landed it: the whole hillside goes off, and keeps going
      const big = x.whip;
      roar(many(5, 8), 1.6 + big);
      for (let i = 0; i < 2 + Math.round(big * 3); i++) {
        this.someone(() => this.cheer(0.08 + k * 0.1, 0.35 + i * 0.4 + Math.random() * 0.3));
        this.cowbell(0.03 + k * 0.04);
      }
      this.whistle(0.025 + k * 0.03, 0.2);
      this.whistle(0.02 + k * 0.03, 0.9);
      this.airhorn(0.03 + k * 0.04, 0.3);
      if (big > 0.8) this.airhorn(0.03 + k * 0.035, 1.1);
      for (let i = 0; i < many(10, 22); i++) this.clap(0.12 + k * 0.18, 0.5 + i * 0.09 + Math.random() * 0.05);
    } else if (e === 'whip') {
      roar(many(4, 8), 1.5);
      this.cowbell(0.03 + k * 0.03);
      this.whistle(0.02 + k * 0.025, 0.3);
      this.airhorn(0.025 + k * 0.03, 0.5);
    } else if ((e === 'land' && x.air > 0.4) || e === 'lap' || e === 'finish') {
      roar(many(3, 6));
      if (e === 'finish' || e === 'lap') this.airhorn(0.03 + k * 0.035, 0.4);
    }
  }
  /** one sound per event: 'go' is the starter's pistol, 'bell' the last lap */
  play(e, x = {}) {
    if (x.at) {
      const { at, ...rest } = x;
      return this.from(at, () => this.play(e, { ...rest, theirs: true }));
    }
    if (!x.theirs) {
      const was = this.to;
      this.to = this.fans;
      try {
        this.react(e, x);
      } finally {
        this.to = was;
      }
    }
    if (e === 'shift') {
      this.sweep(5200, 3900, 0.014, 0.7, 2);
      this.ring([2350, 3900], 0.04, 0.05);
      this.sweep(3100, 2000, 0.022, 0.55, 2.4, 0.055);
      this.tone(230, 0.03, 0.07, 'triangle', 160, 0.058);
    } else if (e === 'rock') {
      const k = clamp(x.sev * 0.11, 0.14, 0.7);
      this.tone(118, 0.13, k * 1.1, 'sine', 46);
      this.ring([640, 1130, 1870], 0.045, k * 0.35, 0, 'triangle');
      this.sweep(700, 260, 0.09, k * 1.8, 0.9);
      this.grit(Math.round(2 + x.sev * 0.5), k * 0.5, 0.2, 0.02);
      if (x.sev > 5) this.ring([1960, 3120], 0.3, k * 0.07, 0.01);
    } else if (e === 'splash') {
      this.sweep(900, 3200, 0.16, clamp(x.v * 0.2, 0.3, 1.5), 0.8);
      this.sweep(2600, 1100, 0.3, clamp(x.v * 0.11, 0.2, 0.9), 0.8, 0.07);
    } else if (e === 'rail') {
      this.sweep(1500, 420, 0.22, 0.3 + x.k * 0.8, 1.6);
      this.tone(95, 0.12, 0.2 + x.k * 0.15, 'triangle', 45);
    } else if (e === 'skidsave') {
      this.sweep(1900, 700, 0.45, 0.9, 0.8);
      this.grit(14, 0.4, 0.5, 0.05);
      [0.5, 0.62].forEach((d) => this.ring([520, 1240], 0.06, 0.1, d));
      this.sweep(1500, 520, 0.7, 0.22, 0.9, 0.55);
    } else if (e === 'root') {
      this.tone(92, 0.1, 0.5, 'sine', 52);
      this.sweep(480, 190, 0.08, 1, 1);
      this.ring([310, 520], 0.05, 0.13, 0.004, 'triangle');
    } else if (e === 'land') {
      const k = clamp(x.impact * 0.13, 0.1, 1);
      this.tone(74, 0.24, k, 'sine', 36);
      this.tone(150, 0.09, k * 0.6, 'triangle', 60);
      this.sweep(520, 170, 0.16, k * 2.2, 0.7);
      this.grit(Math.round(k * 22), k * 0.45, 0.35, 0.03);
      if (x.impact > 3.5) {
        this.ring([520, 1240, 2280], 0.07, k * 0.13, 0.02);
        [0.05, 0.1, 0.17].forEach((d, i) => this.sweep(2700, 1900, 0.02, k / (1 + i), 3, d));
      }
    } else if (e === 'crash') {
      this.once('body', 0.8, { rate: 0.85 + Math.random() * 0.2 });
      this.once('body', 0.4, { rate: 1.05, delay: 0.42 });
      [
        [0, 1],
        [0.21, 0.65],
        [0.4, 0.4],
        [0.62, 0.2],
      ].forEach(([d, k]) => {
        d += Math.random() * 0.05 * (d ? 1 : 0);
        this.tone(98, 0.2, 0.6 * k, 'sine', 40, d);
        this.sweep(620, 190, 0.14, 1.4 * k, 0.7, d);
      });
      this.clank(0.2, 0.03);
      this.clank(0.13, 0.27 + Math.random() * 0.06);
      this.clank(0.08, 0.55 + Math.random() * 0.1);
      this.sweep(1500, 420, 0.8, 0.75, 0.7, 0.06);
      this.grit(26, 0.3, 1, 0.08);
      for (let i = 0; i < 16; i++)
        this.sweep(3400, 2700, 0.008, 0.28 * (1 - i / 18), 4, 0.75 + 0.02 * i + 0.0045 * i * i);
    } else if (e === 'cut') {
      this.hiss(6200, 1.6, 0.1);
    } else if (e === 'puncture') {
      this.tone(150, 0.09, 0.4, 'triangle', 70);
      this.tone(140, 0.09, 0.3, 'triangle', 65, 0.16);
      this.ring([900, 2100], 0.05, 0.12, 0.02);
    } else if (e === 'pickup') {
      this.tone(660, 0.1, 0.15);
      this.tone(990, 0.16, 0.15, 'sine', 990, 0.08);
    } else if (e === 'drank' || e === 'ate') this.tone(520, 0.12, 0.1, 'sine', 700);
    else if (e === 'surge') {
      this.sweep(260, 620 + 260 * x.k, 0.28, 0.1 + 0.1 * x.k, 0.8);
      this.tone(92, 0.1, 0.1 * x.k, 'sine', 60);
    } else if (e === 'pump') {
      this.hiss(1100, 0.3, 0.22);
      this.tone(150, 0.12, 0.08, 'sine', 90);
    } else if (e === 'link') {
      this.tone(1900, 0.04, 0.14, 'square', 1300);
      this.tone(620, 0.07, 0.1, 'triangle', 400, 0.05);
    } else if (e === 'cork') {
      this.tone(780, 0.05, 0.4, 'sine', 170);
      this.hiss(1800, 0.06, 0.5);
      if (x.first)
        for (let i = 0; i < 4; i++) this.sweep(3400 - i * 300, 1900, 0.95, 0.34 - i * 0.06, 0.8, 0.05 + i * 0.75);
    } else if (e === 'trophy')
      [
        [523, 0],
        [523, 0.16],
        [523, 0.3],
        [698, 0.44],
        [880, 0.72],
        [1047, 1],
      ].forEach(([f, d]) => {
        this.tone(f, d < 0.4 ? 0.13 : 0.42, 0.13, 'triangle', f, d);
        this.tone(f / 2, d < 0.4 ? 0.13 : 0.42, 0.07, 'square', f / 2, d);
      });
    else if (e === 'angry' || e === 'yes') {
      if (x.k > 0.02) this[e](x.k * 0.3);
    } else if (e === 'beep') this.pip();
    else if (e === 'go') {
      this.pistol();
      this.open(0.45, 0.3);
    } else if (e === 'bell') this.bell(x.k);
    else if (e === 'lap' || e === 'finish')
      [0, 0.12, 0.24].forEach((d, i) => this.tone([523, 659, 784][i], 0.25, 0.16, 'triangle', [523, 659, 784][i], d));
    else if (
      e === 'thunder' &&
      this.once('thunder', 1.5, { rate: 0.85 + Math.random() * 0.25, delay: 0.25 + Math.random() * 1.1 })
    ) {
      /* a real one */
    } else if (e === 'thunder') {
      const s = this.c?.createBufferSource();
      if (s) {
        s.buffer = this.roll;
        s.playbackRate.value = 0.8 + Math.random() * 0.35;
        const g = this.c.createGain();
        g.gain.value = 1.5;
        s.connect(g).connect(this.out);
        s.start(this.c.currentTime + 0.25 + Math.random() * 1.1);
      }
    } else if (e === 'hop') {
      this.sweep(420, 1300, 0.13, 0.1 * (x.k || 1), 1.2);
      this.sweep(1800, 700, 0.05, 0.06, 3, 0.03);
    } else if (e === 'strain')
      [0, 0.05, 0.11, 0.17].forEach((d) => {
        this.sweep(2100, 900, 0.05, 0.9, 4, d);
        this.tone(240, 0.04, 0.16, 'square', 150, d);
      });
    else if (e === 'chain') {
      this.tone(1900, 0.07, 0.4, 'square', 320);
      this.sweep(4200, 1200, 0.12, 1.4, 2);
      for (let i = 0; i < 7; i++) this.tone(1500 - i * 90, 0.03, 0.13, 'square', 900, 0.1 + i * 0.045);
    } else if (e === 'rut') {
      this.tone(x.out ? 120 : 85, 0.12, 0.22, 'sine', 55);
      this.sweep(700, 300, 0.14, 0.25, 1.5);
    } else if (e === 'wheel') {
      this.sweep(520, 260, 0.16 + x.k * 0.14, 0.5 + x.k * 0.9, 3);
      this.tone(92, 0.14, 0.16 + x.k * 0.3, 'square', 60);
      if (x.k > 0.5) this.hiss(2400, 0.12, 0.35);
    } else if (e === 'shoulder') {
      this.tone(150, 0.11, 0.3 + 0.35 * x.k, 'triangle', 65);
      this.hiss(650, 0.1, 0.3 + 0.4 * x.k);
      this.sweep(1500, 700, 0.12, 0.5 * x.k, 1.2, 0.03);
    } else if (e === 'whip') this.sweep(350, 1500, 0.3, 1.1, 0.9);
  }
  /** filtered noise that sweeps from one pitch to another */
  sweep(f0, f1, t, v, q = 1.4, delay = 0) {
    if (!this.c) return;
    const c = this.c,
      n = c.currentTime + delay,
      s = c.createBufferSource(),
      l = c.createBiquadFilter(),
      g = c.createGain();
    s.buffer = this.noise;
    l.type = 'bandpass';
    l.Q.value = q;
    l.frequency.setValueAtTime(f0, n);
    l.frequency.exponentialRampToValueAtTime(f1, n + t);
    g.gain.setValueAtTime(0.001, n);
    g.gain.exponentialRampToValueAtTime(v, n + t * 0.2);
    g.gain.exponentialRampToValueAtTime(0.001, n + t);
    s.connect(l)
      .connect(g)
      .connect(this.to || this.out);
    s.start(n, Math.random());
    s.stop(n + t);
  }
  /** a suspension stroke: oil squeezed one way, then the slower hiss back; a knock if it runs out of travel */
  stroke({ end, v }, hard) {
    if (end === 'bottom') {
      this.tone(240, 0.08, 0.36, 'triangle', 120);
      this.sweep(1500, 700, 0.06, 0.45);
      return;
    }
    if (end === 'rear' && hard) {
      [0, 0.045, 0.1].forEach((d, i) => this.sweep(2600, 1900, 0.025, clamp(v * 0.7, 0.2, 1.3) / (i + 1), 3, d));
      return;
    } // no shock: the chain slaps the frame instead
    const k = clamp(v / 3, 0.08, 1);
    this.sweep(1300, 3300, 0.09, 1.1 * k);
    this.sweep(3600, 1900, 0.16, 0.5 * k, 1.4, 0.09);
    this.tone(end === 'front' ? 330 : 260, 0.05, 0.2 * k, 'triangle', 170);
  }
  /** one leg pushing down: shoe, crank and bottom bracket; creaks when the gear is heavy */
  push(k) {
    this.sweep(300, 520, 0.11, 0.35 + 0.35 * k, 1);
    this.tone(190, 0.035, 0.07 + 0.1 * k, 'triangle', 120);
    if (k > 0.75) this.sweep(1150, 900, 0.06, 0.5, 9, 0.04);
  }
  /** one half of a heartbeat; the harmonics keep it audible on laptop speakers */
  thump(v, delay = 0) {
    this.tone(105, 0.13, 0.5 * v, 'sine', 46, delay);
    this.tone(170, 0.07, 0.16 * v, 'triangle', 80, delay);
    this.hiss(240, 0.06, 0.35 * v, delay);
  }
  /** a plastic pole slapped by the bars, then rattling as it swings back */
  pole(k) {
    this.sweep(1900, 700, 0.05, 0.3 + k * 0.4, 1.2);
    this.tone(310, 0.09, 0.12 + k * 0.14, 'triangle', 190);
    this.sweep(1300, 800, 0.04, 0.1 + k * 0.1, 2, 0.2);
  }
  /** a strained "hrngh": a buzzy voice through two vowel filters, plus breath */
  groan(k = 1, who = 0, delay = 0) {
    if (!this.c) return;
    const c = this.c,
      n = c.currentTime + delay,
      t = 0.34 + k * 0.2 + Math.random() * 0.08,
      f0 = (98 + Math.random() * 16 + k * 14) * this.higher(who),
      o = c.createOscillator(),
      lfo = c.createOscillator(),
      dep = c.createGain(),
      env = c.createGain();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(f0 * 0.88, n);
    o.frequency.linearRampToValueAtTime(f0 * 1.12, n + t * 0.3);
    o.frequency.exponentialRampToValueAtTime(f0 * 0.74, n + t);
    lfo.frequency.value = 23 + Math.random() * 8;
    dep.gain.value = 5 * k;
    lfo.connect(dep).connect(o.frequency); // vocal roughness
    env.gain.setValueAtTime(0.0001, n);
    env.gain.exponentialRampToValueAtTime(1.2 * k, n + 0.07);
    env.gain.setValueAtTime(1.2 * k, n + t * 0.45);
    env.gain.exponentialRampToValueAtTime(0.001, n + t);
    env.connect(this.to || this.out);
    for (const [f, q, g] of [
      [430 + Math.random() * 130, 5, 1.3],
      [980 + Math.random() * 160, 7, 0.7],
      [2350, 8, 0.18],
    ]) {
      const b = c.createBiquadFilter(),
        a = c.createGain();
      b.type = 'bandpass';
      b.frequency.value = f;
      b.Q.value = q;
      a.gain.value = g;
      o.connect(b).connect(a).connect(env);
    }
    o.start(n);
    lfo.start(n);
    o.stop(n + t);
    lfo.stop(n + t);
    this.hiss(1500, t * 0.8, 0.07 * k, t * 0.55);
    this.groans = (this.groans || 0) + 1;
  }
  chainFix() {
    for (let i = 0; i < 12; i++) this.tone(1500 + (i % 3) * 160, 0.025, 0.07, 'square', 1100, 1.7 + i * 0.16);
    this.tone(700, 0.06, 0.25, 'square', 260, 3.7);
    for (let i = 0; i < 14; i++) this.tone(1900, 0.015, 0.05, 'square', 1500, 4.4 + i * 0.06);
  }
  wheelChange() {
    [1.75, 1.9].forEach((d) => this.tone(1900, 0.04, 0.1, 'square', 1300, d));
    this.tone(150, 0.1, 0.3, 'triangle', 60, 3.45);
    for (let i = 0; i < 7; i++) this.tone(1500 + i * 60, 0.03, 0.08, 'square', 1200, 3.7 + i * 0.11);
    this.tone(120, 0.12, 0.3, 'sine', 50, 5.65);
  }
  /** `scene`: { ear: the camera { x, y, z, rx, rz (to its right) }, others: riders, woods: 0..1, wood: on planks, faces: people near, kind: weather } */
  update(r, w, crowd, on, bike, scene = {}) {
    // not before the clock runs: Firefox lets a fade at time zero replace the silence set at time zero, and starts it from full volume
    if (!this.c?.currentTime) return;
    const n = this.c.currentTime,
      set = (p, v, k = 0.06) => p?.setTargetAtTime(v, n, k),
      v = on ? r.v : 0,
      roll = r.state === 'ride' && !r.air,
      el = Math.min(0.1, Math.max(0, n - (this.crowdT ?? n))),
      chance = (perSecond) => Math.random() < perSecond * el;
    this.crowdT = n; // same rate at any frame rate
    this.ear = scene.ear || this.ear;
    if (this.ear && el > 0) {
      const was = this.was,
        vx = was ? (this.ear.x - was.x) / el : 0,
        vz = was ? (this.ear.z - was.z) / el : 0,
        q = Math.hypot(vx, vz) < 40 ? Math.min(1, el * 8) : 0; // a camera that jumps elsewhere is not speed
      const m = (this.moving ||= { x: 0, z: 0 });
      m.x += (vx - m.x) * q;
      m.z += (vz - m.z) * q;
      this.was = { x: this.ear.x, z: this.ear.z };
    }
    const trees = scene.woods ?? 0.5;
    set(this.woods.g.gain, 0.05 + 0.09 * trees, 0.5);
    set(this.valley.g.gain, 0.035 - 0.025 * trees, 0.5);
    // tyres: a texture for each surface, quicker with speed. Near silent on smooth trail, they speak up on rough ground and when they let go
    const skid = clamp((r.sliding ? 0.7 : 0) + (r.spinning ? 0.5 : 0) + Math.abs(r.slipF || 0) * 0.5, 0, 1),
      on_ = scene.wood && r.surface === 'trail' ? 'wood' : r.surface,
      pace = clamp(v / 13, 0, 1.2),
      rough = clamp(r.bump, 0, 0.6);
    for (const [k, t] of Object.entries(this.tyres)) {
      set(
        t.g.gain,
        roll && k === on_
          ? pace *
              (1 - 0.35 * (w.snow || 0)) *
              ({ trail: 0.1 + 0.16 * (w.snow || 0), rock: 0.34, grass: 0.24, mud: 0.3, wood: 0.5 }[k] + rough * 0.5)
          : roll && k === 'rock' && on_ === 'trail' && this.real.rocks
            ? pace * rough * 0.45 // loose stones on the trail knock too
            : 0,
      );
      set(
        t.s.playbackRate,
        this.real.tyres && (k === 'trail' || k === 'rock')
          ? (k !== 'rock' ? 0.75 : this.real.rocks ? 0.7 : 0.62) + v * (k === 'rock' && this.real.rocks ? 0.022 : 0.035)
          : 0.55 + v * 0.055,
        0.1,
      );
      set(t.fl.frequency, (900 + v * 420) * (1 - 0.6 * (w.snow || 0)), 0.1); // snow swallows the bright part of every sound
    }
    set(this.skid.g.gain, roll ? skid * clamp(v / 6, 0, 1) * 0.62 : 0, 0.03);
    set(this.skid.s.playbackRate, 0.6 + v * 0.045 + skid * 0.2);
    set(this.film.g.gain, roll ? (w.wet || 0) * pace * 0.035 : 0);
    if (on && roll && on_ === 'trail' && v > 3 && chance(v * 0.16))
      this.sweep(3000 + Math.random() * 3500, 2200, 0.014, 0.1 + Math.random() * 0.16, 3); // a stone flicked up
    // air: rises with the square of speed, a little different in each ear, and gusts on its own
    const gust = 0.5 + 0.5 * Math.sin(n * 0.37) * Math.sin(n * 0.23 + 2),
      rush = clamp(v / 16, 0, 1.2) ** 2,
      close = this.pov ? 1.9 : 1; // on the helmet the wind is right in the microphone, and it buffets
    this.wind.forEach((q, i) => {
      const sway =
        0.8 +
        0.2 * Math.sin(n * (1.3 + i * 0.4) + i * 2) +
        (this.pov ? 0.3 * Math.sin(n * (7.1 + i * 1.7)) * Math.sin(n * (2.3 + i) + i) : 0);
      set(q.g.gain, on ? rush * 0.3 * sway * close + (w.wind || 0) * 0.018 * gust : 0, this.pov ? 0.04 : 0.12);
      set(q.fl.frequency, 260 + v * 48 + i * 60, 0.1);
    });
    set(this.rainS.g.gain, w.rain * 0.5, 0.3);
    set(this.rainS.fl.frequency, 5000 + 9000 * (1 - trees), 0.5);
    set(this.leaves.g.gain, on ? trees * (0.05 + (w.wind || 0.6) * 0.13 * (0.35 + 0.65 * gust)) : 0, 0.4);
    const dusk = scene.kind === 'dusk',
      dry = !(w.rain > 0.15 || w.snow > 0.5);
    set(this.crickets.g.gain, on && dusk && dry ? 0.16 * (1 - clamp(crowd * 2, 0, 1)) : 0, 0.8);
    if (this.birds)
      set(
        this.birds.g.gain,
        on && dry && scene.kind !== 'fog'
          ? (0.05 + trees * 0.3) * (dusk ? 0.5 : 1) * (1 - clamp(crowd * 1.6, 0, 0.9))
          : 0,
        0.8,
      );
    if (
      on &&
      this.ear &&
      dry &&
      scene.kind !== 'fog' &&
      chance((0.05 + trees * 0.24) * (1 - clamp(crowd * 1.6, 0, 0.9)))
    )
      this.bird(this.ear, dusk);
    // freehub: wheel turning, feet not. 36 clicks per wheel turn, so it ticks at walking pace and buzzes at speed
    const buzz =
      on && r.state !== 'service' && !r.pedalling && v > 0.3
        ? (r.state === 'ride' ? 0.5 : 0.28) * clamp(0.55 + v / 14, 0, 1.1)
        : 0;
    set(this.hub.g.gain, buzz, 0.02);
    if (buzz) {
      const h = this.hub,
        gap = 2.645 / (Math.max(v, 0.3) * TEETH);
      if (h.next < n || h.next > n + gap + 0.1) h.next = n + 0.005; // each click is laid down just ahead of time, one tooth at a time, at the speed the wheel turns right now
      while (h.next < n + 0.07) {
        const s = this.c.createBufferSource();
        s.buffer = h.clicks[h.tooth++ % h.clicks.length];
        s.playbackRate.value = 0.97 + Math.random() * 0.06;
        s.connect(h.g);
        s.start(h.next);
        h.next += gap;
      }
    }
    // whoever is close: you hear them come up behind you
    const near =
      on && this.ear && scene.others
        ? scene.others
            .filter((o) => o !== r && o.state !== 'service')
            .map((o) => [Math.hypot(o.x - this.ear.x, o.z - this.ear.z), o])
            .filter((q) => q[0] < 34)
            .sort((a, b) => a[0] - b[0])
            .slice(0, 3)
            .map((q) => q[1])
        : [];
    for (const m of this.mates) if (!near.includes(m.who)) m.who = null;
    for (const o of near)
      if (!this.mates.some((m) => m.who === o)) {
        const m = this.mates.find((q) => !q.who);
        if (m) m.who = o;
      }
    for (const m of this.mates) {
      const o = m.who,
        on2 = o && o.state === 'ride' && !o.air,
        q = o && this.whereIs({ x: o.x, z: o.z }),
        k = q ? 4 / (4 + q.d) : 0;
      if (q) {
        set(m.pan, q.side, 0.05);
        this.shift(m.far, q.d, m.old !== o);
        m.old = o;
        set(m.tyre.s.playbackRate, 0.6 + o.v * 0.06);
        set(m.hub.o.frequency, Math.max(4, (o.v / 2.645) * TEETH), 0.03);
        set(m.tyre.fl.frequency, 1500 + 6000 * k, 0.1);
      }
      set(m.tyre.g.gain, on2 ? k * clamp(o.v / 12, 0, 1) * (0.4 + (o.sliding ? 0.5 : 0)) : 0);
      set(m.hub.g.gain, on2 && !o.pedalling ? k * 0.5 : 0, 0.03);
    }
    // cranks: a soft push for each leg
    const load = clamp((100 - r.cadence) / 60, 0.15, 1),
      turning = on && r.state === 'ride' && r.pedalling && r.cadence > 4,
      leg = Math.floor(r.crank / Math.PI);
    if (turning && leg !== this.leg) this.push(r.sprinting ? 1 : load);
    this.leg = leg;
    // suspension: a stroke per hit and a soft hiss while it keeps working
    const work = on && bike ? bike.work : 0;
    set(this.damper.g.gain, clamp((work - 0.3) * 0.3, 0, 0.2), 0.02);
    set(this.damper.fl.frequency, 1700 + work * 1100, 0.02);
    if (on && bike)
      for (const h of bike.hits)
        if (h.end === 'clip') {
          this.ring([1900, 3300], 0.035, 0.16);
          this.sweep(3600, 1900, 0.02, 0.4, 2);
        } else if (h.v > 0.35) this.stroke(h, bike.hard);
    // breathing: quicker and heavier with the heart rate, gasping when the legs are empty
    if (on && r.state === 'ride' && n > (this.nextBreath || 0)) {
      const hr = r.hr || 100,
        hard = clamp((hr - 118) / 62, 0, 1),
        empty = clamp((45 - r.stamina) / 45, 0, 1),
        k = Math.max(hard * 0.8, empty, this.pov ? 0.3 : 0), // on the helmet you always hear your own
        loud = this.pov ? 2.1 : 1;
      const T = 60 / (17 + 34 * Math.max(hard, empty * 0.8));
      this.nextBreath = n + T * (0.94 + Math.random() * 0.12);
      if (k > 0.08) {
        this.sweep(1250, 2300, T * 0.34, (0.02 + k * 0.06) * loud, 0.8);
        this.sweep(1500, 620, T * 0.46, (0.03 + k * 0.1) * loud, 0.9, T * 0.42);
      }
    }
    // wet rotors howl low until braking wipes them clean. Dry ones are silent until they overheat, then they scream, very high, for as long as they are squeezed
    const br = on && r.state === 'ride' && r.braking && v > 0.8;
    {
      const wail = br ? r.squeal * (0.2 + clamp(v / 12, 0, 1) * 0.25) : 0;
      set(this.howl.g.gain, this.wail ? 0 : wail, 0.025);
      if (this.wail) {
        set(this.wail.g.gain, wail * this.wail.level, 0.04);
        if (br) set(this.wail.s.playbackRate, this.wail.low + clamp(v / 12, 0, 1) * 0.22 + (1 - r.squeal) * 0.08, 0.06);
      }
    }
    if (br) set(this.howl.o.frequency, 250 + v * 10 + (1 - r.squeal) * 60, 0.04);
    const cooked = br && r.squeal < 0.15 ? clamp((r.fade || 0) / 0.2, 0, 1) : 0;
    if (this.scream) {
      set(this.scream.g.gain, cooked * (0.12 + clamp(v / 14, 0, 1) * 0.1), cooked ? 0.12 : 0.05);
      if (cooked) set(this.scream.s.playbackRate, 0.92 + clamp(v / 14, 0, 1) * 0.1, 0.15);
    } else if (cooked > 0.2 && n > (this.nextSqueak || 0)) {
      this.nextSqueak = n + 0.9 + Math.random() * 1.2;
      this.squeak(0.05);
    }
    // heartbeat: creeps in at 160 bpm, clear but in the background from the red line on, always at the real rate
    if (on && (r.hr > 160 || r.bonked) && n > (this.beat || 0)) {
      const T = 60 / r.hr,
        v = 0.4 * (r.bonked ? 1 : clamp((r.hr - 156) / 18, 0.15, 1));
      this.beat = n + T;
      this.thump(v);
      this.thump(v * 0.7, T * 0.32);
    }
    // groans: one per turn of the cranks once a heavy gear has been ground for a moment
    const cad = r.cadence,
      grind = on && r.state === 'ride' && r.pedalling && cad < 62;
    this.ground = grind ? (this.ground || 0) + Math.max(0, Math.min(0.1, n - (this.last || n))) : 0;
    this.last = n;
    if (this.ground > 0.9 && n > (this.nextGroan || 0)) {
      this.nextGroan = n + clamp(60 / Math.max(cad, 20), 0.95, 1.7) * (0.95 + Math.random() * 0.15);
      this.groan(clamp((68 - cad) / 36, 0.55, 1));
    }
    // crowd: a murmur that grows into a roar, with claps, bells and shouts scattered by how many people are close
    const k = (this.near = on ? crowd : 0);
    this.faces = scene.faces;
    this.surge = Math.max(0, (this.surge || 0) - el * 0.5);
    const loud = k * (1 + this.surge);
    if (scene.mid && this.ear) set(this.crowdPan, this.whereIs(scene.mid).side * 0.7, 0.25);
    set(this.crowdL.g.gain, this.talk ? 0 : k * 0.12, 0.25);
    if (this.talk) set(this.talk.g.gain, this.groups ? k * 0.22 : clamp(k * 1.5, 0, 1.1), 0.25);
    if (this.groups) this.pass(k, loud, set);
    set(this.crowdH.g.gain, this.roar || this.groups ? 0 : loud * loud * 0.1, 0.25);
    if (this.roar)
      set(this.roar.g.gain, clamp(loud * loud * 0.62 + k * 0.34, 0, 1.3) * (0.88 + 0.12 * Math.sin(n * 0.9)), 0.22); // the whole crowd gets louder as you come by
    set(this.applause.gain, k > 0.03 ? clamp(0.1 + loud * 0.6, 0, 0.85) * (0.8 + 0.2 * Math.sin(n * 0.7)) : 0, 0.3);
    if (k > 0.03) {
      if (chance(1 + loud * 4)) this.someone(() => this.clap((0.08 + loud * 0.14) * 1.5));
      if (n > (this.nextBell || 0) && chance(0.25 + loud * 1.2)) {
        this.nextBell = n + 1.5;
        this.someone(() => this.cowbell((0.016 + loud * 0.032) * 1.5));
      }
      if (n > (this.nextCheer || 0) && chance(0.15 + loud * 0.6)) {
        this.nextCheer = n + 2;
        this.someone(() => this.cheer(0.03 + loud * 0.05));
      }
      if (chance(0.05 + loud * 0.28)) this.someone(() => this.whistle((0.012 + loud * 0.025) * 1.5));
      if (n > (this.nextHorn || 0) && chance(0.03 + loud * 0.12)) {
        this.nextHorn = n + 14;
        this.someone(() => (Math.random() < 0.65 ? this.airhorn(0.03 + loud * 0.05) : this.car(0.035 + loud * 0.045)));
      } // horns: a treat, not a traffic jam
    }
  }
}
