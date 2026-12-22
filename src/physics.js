// Rider simulation. No rendering, no DOM: the tests drive it directly.
import { clamp, lerp, smooth, noise, angDiff } from './track.js';
import { makeSetup, gripOf } from './setup.js';

export const DT = 1 / 120;
const G = 9.81, WHEELBASE = 1.4, FRONT = .46, MASS = 82, POWER = 600;
const COGS = [52, 45, 39, 34, 30, 26, 23, 20, 17, 14, 12, 10];
export const GEARS = COGS.map((c) => (32 / c) * 2.3 * 1.15); // metres per crank turn
export const BAY = 6; // the mechanic works this far into a zone, clear of the bottle hand-ups
// Heart: spinning fast, sprinting and climbing push it up. Hold it in the red too long and the rider bonks.
export const HEART = { red: 174, max: 194, limit: 6, clear: 145 };
// Water only goes down, faster when working and in the heat. Below `dry` the rider weakens; at zero there is almost nothing left.
export const WATER = { sip: 34, dry: 25 };
// Shifts under load on a climb add up and fade by `fade` a second: three quick ones are noisy, more are a gamble.
export const CHAIN = { grade: .06, fade: 2, warn: 1.5, limit: 2.2 };
// Drops: how far to the safe side the roll-down starts, and the least speed (m/s) that clears the sheer edge.
export const DROP = { ramp: .68, speed: 4.3 };
// Long roots: crossing at more than `clean` radians is safe; below that the slide grows with speed, water and braking.
export const RAIL = { clean: .38, from: 2.2, span: 5.5, dry: .5, wet: .45, cost: 66, spill: 50 };
export const TIMES = { crash: 3.6, service: 6.5, drink: 1.1, eat: 1.7 };

const pedalShape = (c) => (c < 75 ? Math.max(c / 75, .02) : c < 105 ? 1 : clamp(1 - (c - 105) / 28, 0, 1));

/** Vertical motion shared by the player and rivals. Returns landing impact (m/s) or 0. */
function vertical(o, g, dt) {
  o.vy -= G * dt; o.y += o.vy * dt;
  let impact = 0;
  if (o.y <= g) {
    const gv = clamp((g - o.gPrev) / dt, -8, 8);
    if (o.airT > .1) impact = Math.max(0, gv - o.vy);
    o.y = g; o.vy = gv; o.airT = 0;
  } else o.airT += dt;
  o.gPrev = g; o.air = o.y - g > .1;
  return impact;
}

export class Rider {
  constructor(track, { s = 0, d = 0, laps = 3, rng = Math.random, setup } = {}) {
    this.setup = makeSetup(setup); this.t = track; this.rng = rng; this.laps = laps;
    const p = track.at(s, d);
    Object.assign(this, {
      x: p.x, z: p.z, yaw: p.th, s: track.wrap(s), d, dist: s, v: 0, vl: 0, vy: 0, airT: 0, air: false,
      steer: 0, gear: 4, cadence: 0, crank: 0, pedalling: false, sprinting: false, braking: false,
      stamina: 100, energy: 100, water: 100, parched: 0, balance: 100, tired: false, flat: 'front', hr: 96, redT: 0, bonked: false, bottles: [3], snacks: 1, eatLeft: 0,
      state: 'ride', stateT: 0, action: null, actionT: 0, grace: 0, fallSide: 1, lean: 0, pitch: 0, bump: 0,
      crashes: 0, punctures: 0, lap: 0, time: 0, lapStart: 0, lapTimes: [], finished: false, bestAir: 0, events: [], hit: new Map(), rootSlip: 0, surface: 'trail', brakeWet: 0, squeal: 0, w: 0, slipF: 0, sliding: '', wheelspin: 0, load: FRONT, whipA: 0, whipT: 0, shove: 0, strain: 0, pushing: false, chains: 0,
    });
    this.y = this.gPrev = track.ground(p.x, p.z, this.s);
  }
  emit(type, data = {}) { this.events.push({ type, ...data }); }
  get sips() { return this.bottles.reduce((a, b) => a + b, 0); }

  /** Automatic gears: keeps the legs near a comfortable cadence and never strains the chain. A press of A or Z takes over for a few seconds. */
  autoShift(dt, pushing) {
    this.autoWait = (this.autoWait ?? 0) - dt; if (this.state !== 'ride' || this.air || this.autoWait > 0) return;
    const cad = (g) => (this.v / GEARS[g]) * 60, g = this.gear, top = this.sprinting ? 106 : 95;
    const n = cad(g) > top && g < GEARS.length - 1 && cad(g + 1) > 72 ? 1 : cad(g) < 73 && g > 0 ? -1 : 0;
    if (n) { this.gear += n; this.autoWait = pushing ? .26 : .14; this.emit('shift'); }
  }
  /** The sheer drop just ahead, if this rider is on its bad side and too slow to clear it */
  slowDrop(reach = 16) {
    if (this.state !== 'ride') return null;
    return this.t.features.find((f) => { if (f.type !== 'drop' || this.d * f.safe > DROP.ramp) return false; const x = this.t.delta(f.s1, this.s); return x > -.45 && x < reach && this.v < DROP.speed; }) || null;
  }
  shift(n) {
    this.autoWait = 4; if (this.state !== 'ride') return;
    const g = clamp(this.gear + n, 0, GEARS.length - 1);
    if (g !== this.gear) { this.gear = g; this.emit('shift'); this._strain(); }
  }
  /** Rushing through the gears uphill with the power still on: the chain crunches, and sometimes lets go. Easing off the pedals while shifting is always safe. */
  _strain() {
    if (!this.pushing || this.pitch < CHAIN.grade || this.v < .5 || this.grace > 0) return;
    const was = this.strain; this.strain += 1; const over = this.strain - CHAIN.limit;
    if (over > 0 && this.rng() < clamp((over + .3) * .045 * (this.sprinting ? 1.6 : 1), 0, .25)) return this.snapChain();
    if (this.strain > CHAIN.warn && was <= CHAIN.warn) this.emit('strain');
  }
  snapChain() {
    if (this.state !== 'ride') return; this.flat = 'chain'; this.chains++; this.strain = 0; this.state = 'run'; this.stateT = 0; this.action = null; this.pedalling = false; this.emit('chain');
  }
  drink() {
    if (this.action || this.state === 'crash') return;
    if (!this.sips) return this.emit('msg', { text: 'bottles are empty' });
    this.action = 'drink'; this.actionT = 0;
  }
  eat() {
    if (this.action || this.state === 'crash') return;
    if (!this.snacks) return this.emit('msg', { text: 'no snacks left' });
    this.action = 'eat'; this.actionT = 0;
  }
  crash(why, flip = false) {
    if (this.state !== 'ride' || this.grace > 0) return; this.flip = flip;
    this.state = 'crash'; this.stateT = 0; this.crashes++; this.action = null; this.balance = 0;
    this.fallSide = this.vl || this.steer ? Math.sign(this.vl || this.steer) : 1; this.emit('crash', { why });
  }
  puncture(wheel = 'front') {
    if (this.state !== 'ride') return; this.flat = wheel;
    this.state = 'run'; this.stateT = 0; this.punctures++; this.action = null; this.emit('puncture', { wheel });
  }
  /** how harsh rough ground feels right now: some rear ends stiffen under braking, others when pedalling */
  get rough() { const S = this.setup; return S.rough * (this.braking ? S.brake : this.pedalling ? S.pedal : 1); }
  /** Water on the rotors: puddles soak them, braking boils it off. Until then they howl and barely bite. */
  _brakes(dt, env) {
    const film = env.wet > .25 ? env.wet * .3 : 0; // spray in the rain never lets them get quite dry
    if (this.braking && this.v > .3) this.brakeWet = Math.max(0, this.brakeWet - (.45 + this.v * .07) * dt);
    else this.brakeWet += clamp(film - this.brakeWet, -.04 * dt, .12 * dt);
    this.squeal = this.braking && this.v > .8 ? clamp(this.brakeWet * 1.6, 0, 1) : 0;
    if (env.wet > .25 && !this.air && this.v > 1) for (const p of this.t.near(this.t.puddleB, this.s)) {
      if (Math.abs(this.t.delta(p.s, this.s)) > p.r * 1.2 || Math.abs(p.d - this.d) > p.r * .95 || this.time - (this.hit.get(p) ?? -9) < 1.5) continue;
      this.hit.set(p, this.time); this.brakeWet = 1; this.v *= .985; this.emit('splash', { v: this.v });
    }
  }
  /** airborne style: throw the back end out and bring it home before the ground does */
  whip() {
    if (this.state !== 'ride' || !this.air || this.whipT > 0) return;
    const h = Math.max(0, this.y - this.t.ground(this.x, this.z, this.s)), left = (this.vy + Math.sqrt(Math.max(0, this.vy * this.vy + 2 * G * h))) / G;
    this.whipLen = clamp(left * 1.05, .34, .7); this.whipT = this.whipLen; this.whipSide = Math.sign(this.steer) || (this.rng() < .5 ? -1 : 1); this.whipped = true; this.emit('whip');
  }
  unsettle(n) { if (this.grace <= 0) this.balance -= n * (this.action ? 1.7 : 1); }
  /** Put the rider back on the trail (R key, or straying too far) */
  reset() {
    const p = this.t.at(this.s); this.x = p.x; this.z = p.z; this.yaw = p.th; this.v = this.vl = this.vy = this.w = this.slipF = this.tilt = 0; this.sliding = ''; this.airT = 0;
    this.y = this.gPrev = this.t.ground(p.x, p.z, this.s); this.balance = 100; this.grace = 1.5;
    if (this.state === 'crash') this.state = 'ride';
  }
  nearestZone() {
    let ahead = 1e9, back = 1e9;
    for (const z of this.t.zones) { ahead = Math.min(ahead, this.t.wrap(z.s0 + BAY - this.s)); back = Math.min(back, this.t.wrap(this.s - z.s1)); }
    return { ahead, back };
  }

  step(dt, inp, env) {
    if (!this.finished) this.time += dt;
    this.stateT += dt; this.grace -= dt; this.bump *= 1 - 9 * dt; this.rootSlip -= dt; this.strain = Math.max(0, this.strain - CHAIN.fade * dt); this.pushing = this.state === 'ride' && !!inp.pedal && !this.air; this.shove = (this.shove || 0) * (1 - 5 * dt);
    this.whipT = Math.max(0, (this.whipT || 0) - dt); this.whipA = this.whipT ? this.whipSide * Math.sin(Math.PI * (1 - this.whipT / this.whipLen)) : 0;
    this[this.state === 'service' ? '_service' : this.state === 'run' ? '_run' : this.state === 'crash' ? '_crash' : '_ride'](dt, inp, env);
    this._recover(dt, env); this._progress(env);
  }

  _recover(dt, env) {
    const E = this.energy / 100, hard = this.pedalling || (this.state === 'run' && this.v > 1);
    const legs = this.pedalling ? 1 + clamp((78 - this.cadence) / 78, 0, 1) * 3 : 1; // heavy gear, slow legs: the energy reserve pays
    this._heart(dt, env);
    // stamina comes back through clever riding: coasting, or spinning a gear that suits the legs; not by grinding, sprinting or drinking
    const c = this.cadence, smart = this.state === 'service' ? 1.5 : this.state === 'crash' ? 1 : this.sprinting ? 0 : !hard ? 1.7 : this.state === 'run' ? .5 : c >= 68 && c <= 100 ? .92 : .4;
    this.stamina += 5.2 * smart * (this.hr >= HEART.red ? .5 : 1) * this.t.air * (1 - .8 * this.parched) * dt;
    this.water -= (hard ? .27 + (this.sprinting ? .3 : 0) + clamp((this.hr - 140) / 50, 0, 1) * .12 : .1) * env.heat * env.heat * dt;
    if (hard) this.energy -= (.24 * legs + (this.sprinting ? .75 : 0)) * env.heat * dt;
    if (this.eatLeft > 0) { const e = Math.min(this.eatLeft, 5 * dt); this.eatLeft -= e; this.energy += e; }
    if (this.action) {
      this.actionT += dt;
      if (this.actionT >= TIMES[this.action]) {
        if (this.action === 'drink') { const i = this.bottles.findIndex((b) => b > 0); this.bottles[i]--; this.water += WATER.sip; this.emit('drank'); }
        else { this.snacks--; this.eatLeft += 24; this.emit('ate'); }
        this.action = null;
      }
    }
    this.energy = clamp(this.energy, 0, 100); this.stamina = clamp(this.stamina, 0, this.energy); // never fresher than the reserve allows
    this.water = clamp(this.water, 0, 100); const was = this.parched; this.parched = clamp(1 - this.water / WATER.dry, 0, 1);
    if (this.parched > 0 && !was) this.emit('thirsty'); if (this.parched >= 1 && was < 1) this.emit('parched');
    if (this.stamina <= 0 && !this.tired) { this.tired = true; this.emit('tired'); }
    if (this.stamina > Math.min(22, this.energy * .6)) this.tired = false;
  }

  _heart(dt, env) {
    let want = 96;
    if (this.state === 'run') want = this.v > 1 ? (this.sprinting ? 184 : 156) : 110;
    else if (this.pedalling) want = 96 + (this.bonked ? 24 : 52) * clamp(this.cadence / 85, .5, 1) + clamp((this.cadence - 96) / 30, 0, 1) * 38 + (this.sprinting ? 42 : 0) + clamp(Math.sin(this.pitch) * 130, -10, 20);
    want = Math.min(HEART.max + 4, want + (env.heat - 1) * 15);
    this.hr += (want - this.hr) * dt / (want > this.hr ? 7 : 10); this.hr = Math.min(this.hr, HEART.max);
    this.redT = clamp(this.redT + (this.hr >= HEART.red ? dt : -dt * .7), 0, HEART.limit);
    if (!this.bonked && this.redT >= HEART.limit) { this.bonked = true; this.emit('bonk'); }
    if (this.bonked && this.hr < HEART.clear) { this.bonked = false; this.redT = 0; this.emit('recovered'); }
  }

  _progress() {
    const p = this.t.project(this.x, this.z, this.s), ds = this.t.delta(p.s, this.s);
    this.s = p.s; this.d = p.d; this.dist += ds;
    if (this.t.deck(p.s) > .35) { // bridge railings
      const lim = this.t.width(p.s) - .3, over = Math.abs(p.d) - lim; if (over > 0) {
        const c = this.t.at(p.s), q = Math.sign(p.d), out = q * (this.v * Math.sin(angDiff(this.yaw, c.th)) + this.vl);
        this.x -= Math.cos(c.th) * q * over; this.z += Math.sin(c.th) * q * over; this.d = q * lim; this.vl = 0; this.yaw += angDiff(c.th, this.yaw) * .12;
        if (out > .6 && this.state === 'ride') { this.v *= 1 - Math.min(.25, out * .05); this.unsettle(Math.min(24, out * 6)); if (out > 1.2) this.emit('rock', { sev: Math.min(4, out) }); }
      }
    }
    const lap = Math.floor(this.dist / this.t.L);
    if (lap > this.lap && !this.finished) {
      this.lap = lap; const lt = this.time - this.lapStart; this.lapTimes.push(lt); this.lapStart = this.time;
      if (lap >= this.laps) { this.finished = true; this.emit('finish'); } else this.emit('lap', { time: lt, lap });
    }
    let lost = Math.abs(p.d) > 20; if (!lost && Math.abs(p.d) > 6) { const q = this.t.nearest(this.x, this.z); lost = Math.abs(this.t.delta(q.s, p.s)) > 30 && Math.abs(q.d) < this.t.width(q.s) * .8; } // wandered onto another part of the lap
    if (lost && this.state !== 'crash') { this.reset(); this.emit('msg', { text: 'back to the course' }); }
    if (this.state === 'ride' || this.state === 'run') for (const it of this.t.items) {
      if (Math.abs(this.t.delta(it.s, this.s)) > 1.2 || this.time - it.takenAt < 25 || Math.abs(it.d - this.d) > 1.35) continue;
      if (this.v > 9.5) { if (this.time - (it.missAt ?? -9) > 2) { it.missAt = this.time; this.emit('msg', { text: 'too fast to grab it' }); } continue; }
      if (it.kind === 'water') { const i = this.bottles.findIndex((b) => b < 3); if (this.bottles.length < 2) this.bottles.push(3); else if (i >= 0) this.bottles[i] = 3; else continue; }
      else { if (this.snacks >= 3) continue; this.snacks++; }
      it.takenAt = this.time; this.emit('pickup', { kind: it.kind });
    }
  }

  _slope(fx, fz) {
    const e = .45, a = this.t.ground(this.x + fx * e, this.z + fz * e, this.s, 3), b = this.t.ground(this.x - fx * e, this.z - fz * e, this.s, 3);
    return (a - b) / (2 * e);
  }

  _ride(dt, inp, env) {
    const T = this.t, W = T.width(this.s), off = Math.abs(this.d) > W + .3, contact = !this.air;
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw), slope = clamp(this._slope(fx, fz), -.6, .6);
    const mud = T.samp(T.mudM, this.s) * (off ? 0 : 1) * (.25 + .75 * env.wet), rock = T.samp(T.rockM, this.s);
    const wood = !off && (T.samp(T.bridgeM, this.s) > .5 || T.deck(this.s) > .35); this.surface = off ? 'grass' : mud > .5 ? 'mud' : rock > .5 ? 'rock' : 'trail';
    let mu = (off ? 6.2 : 8.4) * lerp(1, wood ? .5 : rock > .5 ? .62 : .72, env.wet) * (1 - .45 * mud);
    if (mud > .2) mu *= 1 + .22 * mud * noise(this.s * .8, this.d * .8 + 40); // mud is patchy: some of it is just grease
    // Each tyre has its own grip, and the weight on it moves: braking loads the front, climbing and pedalling the rear.
    const S = this.setup, M = S.mass, muF = mu * gripOf(S.lead, env.wet, mud), muR = mu * gripOf(S.drive, env.wet, mud);
    let capF = muF * Math.pow(this.load / FRONT, .8), capR = muR * Math.pow((1 - this.load) / (1 - FRONT), .8); const traction = M * capR * .56;

    // --- pedals and gears
    const dev = GEARS[this.gear], cad = (this.v / dev) * 60;
    this.pedalling = !!inp.pedal && contact; this.braking = !!inp.brake && contact;
    this.sprinting = this.pedalling && !!inp.sprint && !this.tired && !this.bonked && this.stamina > 1;
    this.cadence = this.pedalling ? cad : 0;
    let F = 0, useF = 0, useR = 0, tyre = 0; this.spinning = false; this.wheelspin *= 1 - 6 * dt;
    if (this.pedalling) {
      let P = POWER * S.power * (.6 + .4 * this.energy / 100) * (this.tired || this.bonked ? .5 : 1) * (this.sprinting ? 2 * S.sprint : 1) * (this.action ? .6 : 1);
      P = Math.max(P * (1 - .72 * this.parched), POWER * .19);
      F = Math.min((P * pedalShape(cad)) / Math.max(this.v, .025 * dev), 620);
      if (this.gear < 4) F *= 1 + 1.4 * clamp(1 - this.v / 1.8, 0, 1); // standing on the pedals to get moving
      this.spinning = F > traction; useR = Math.min(F / traction, 1) * .6; if (this.spinning) { this.wheelspin = Math.min(5, this.wheelspin + (F / traction - 1) * 30 * dt); useR = .8; } if (this.spinning) F = traction + (F - traction) * (.35 + .5 * clamp(1 - this.v / 1.5, 0, 1)); // rear wheel slips, power is lost
      this.stamina -= (4.7 * Math.pow(clamp(cad / 88, .45, 1.5), 1.4) + // light gear, fast legs: the heart and lungs pay 
        (this.sprinting ? 13 : 0)) * dt;
      this.crank += (Math.min(cad, 150) / 60) * Math.PI * 2 * dt;
      if (this.sprinting) this.unsettle(3 * dt * (off ? 3 : 1));
    }
    // --- longitudinal
    this._brakes(dt, env);
    if (contact) {
      const push = F; const crr = off ? .085 : .02 * S.roll + .07 * mud;
      F -= M * G * slope / Math.hypot(1, slope) + crr * M * G * Math.min(this.v, 1);
      tyre = push; if (inp.brake) { const bite = 1 - .65 * this.brakeWet, b = M * (muF * .65 + muR * .35) * .75 * bite; F -= b; tyre -= b; useF = .5 * bite; useR = .42 * bite; }
      if (off && this.v > 7) this.unsettle((this.v - 7) * 7 * dt);
    }
    F -= .27 * this.v * this.v;
    this.v = Math.max(0, this.v + (F / M) * dt);
    this.load += (clamp(FRONT - .45 * tyre / (M * G), .3, .7) - this.load) * Math.min(1, 10 * dt);

    // --- steering: full lock always asks for a bit more than dry grip can give
    const want = (inp.left ? 1 : 0) - (inp.right ? 1 : 0), dizzy = this.parched, str = clamp((inp.steer ?? want) * (1 - .3 * dizzy) + noise(this.time * 1.1, 77) * .5 * dizzy * clamp(this.v / 3, 0, 1), -1, 1); // dried out: slow hands and a wandering line
    this.steer += clamp(str - this.steer, -1, 1) * Math.min(1, (this.action ? 4 : 10) * (1 - .6 * dizzy) * dt);
    if (contact) {
      const turn = Math.sign(this.steer), lx = fz, lz = -fx, e = .35;
      const bank = turn ? (T.ground(this.x - lx * e * turn, this.z - lz * e * turn, this.s, 3) - T.ground(this.x + lx * e * turn, this.z + lz * e * turn, this.s, 3)) / (2 * e) : 0;
      this.vl -= T.samp(T.camber, this.s) * (off ? 0 : 1) * G * dt; // off-camber: gravity drags the tyres downhill
      const support = clamp(bank * G * 1.15, -2.5, 8);
      const a = 9.3 + Math.max(0, support), spent = (u) => Math.sqrt(1 - u * u); // braking or driving a tyre leaves less for cornering
      const slip = this.rootSlip > 0 ? .62 : 1; this.railT = Math.max(0, (this.railT || 0) - dt); capF = (capF * spent(useF) + support) * slip * (this.railT ? 1 - .8 * this.railK : 1); capR = (capR * spent(useR) + support) * slip;
      // Slow: the bars steer the bike directly. Fast: it has to be leaned first, and the lean makes the turn.
      const bars = this.steer * Math.min(this.v / 2.1, a / Math.max(this.v, 1)), tip = Math.atan(bars * this.v / G); this.tilt = (this.tilt ?? 0) + (tip - (this.tilt ?? 0)) * Math.min(1, (13 - Math.min(this.v, 12) * .4) * dt);
      let w = lerp(bars, Math.tan(this.tilt) * G / Math.max(this.v, 1), smooth((this.v - 2.5) / 4));
      // front tyre: ask for too much and it pushes wide
      const ask = Math.abs(w * this.v), over = ask - Math.max(capF, .4); this.slipF = clamp(this.slipF + (over > 0 ? over : -12) * dt, 0, 3); if (over > 0) w *= Math.max(capF, .4) / ask;
      this.yaw += w * dt; const drift = this.vl; this.vl -= w * this.v * dt; this.v = Math.max(0, this.v + Math.min(0, w * drift) * dt); // a slide trades forward speed, it never adds any; the rear tyre now has to bend our momentum round
      if (this.spinning && this.v > 1) { const loose = clamp(1 - capR / 7, 0, 1); this.vl += noise(this.time * 2.3, 11) * 9 * loose * dt; this.unsettle(9 * loose * dt); } // a spinning wheel wanders sideways
      const scrub = (Math.max(capR, .4) + Math.max(0, Math.abs(this.vl) - .9) * 4) * dt; this.vl -= clamp(this.vl, -scrub, scrub); // the further it slides the harder it digs in
      const back = Math.abs(this.vl); if (back > .3) { const step = -Math.sign(this.vl) * Math.min(back - .3, 1.5) * .35 * dt; this.yaw += step; this.vl -= step * this.v; } // the tail steps out
      this.w = w; const slide = Math.max(back, this.slipF); this.sliding = slide < .3 ? '' : this.slipF > back ? 'front' : 'rear';
      if (slide > .35) { this.unsettle((slide - .35) * 34 * clamp(this.v / 8, .3, 1.1) * dt); /* slow slides can be caught with a foot */ this.v = Math.max(0, this.v - Math.min(slide, 2) * 1.2 * dt); }
      const rut = T.samp(T.rutM, this.s);
      if (rut > .3 && !off) for (const r of T.rutLines(this.s)) {
        const q = r - this.d; if (Math.abs(q) > .26) continue;
        const p = T.at(this.s); this.yaw += clamp(angDiff(p.th, this.yaw), -1, 1) * 2.6 * rut * dt; // rut grabs the wheel
        this.unsettle((4 + Math.abs(this.steer) * this.v * 6.5) * (1 + env.wet * .6) * rut * dt); this.bump = Math.max(this.bump, .12);
      }
      this.lean = lerp(this.lean, clamp(Math.atan((w * this.v) / G), -.95, .95) - (turn ? turn * Math.atan(bank) * -.15 : 0), Math.min(1, 14 * dt));
      this.pitch = lerp(this.pitch, Math.atan(slope), Math.min(1, 14 * dt));
      this._obstacles(env);
    } else {
      this.w = 0; this.slipF = 0; this.sliding = ''; this.tilt = this.lean; this.yaw += this.steer * .8 * dt; this.vl -= this.steer * .8 * this.v * dt;
      this.pitch = lerp(this.pitch, Math.atan2(this.vy, Math.max(this.v, 3)) * .8, Math.min(1, 4 * dt));
      this.lean = lerp(this.lean, this.steer * .3, Math.min(1, 3 * dt));
    }
    if (this.state !== 'ride') return;
    // --- integrate; fx/fz use the updated heading
    const sx = Math.sin(this.yaw), sz = Math.cos(this.yaw);
    this.x += (sx * this.v + sz * this.vl) * dt; this.z += (sz * this.v - sx * this.vl) * dt;
    const p = T.project(this.x, this.z, this.s, 5), airT = this.airT, impact = vertical(this, T.heightAt(p.s, p.d, this.x, this.z), dt);
    // too slow over a sheer edge: the front wheel falls away and the rider goes with it
    if (this.grace <= 0) { const f = this.slowDrop(.05); if (f && T.delta(p.s, f.s1) > .12) { this.v = Math.max(this.v, 3.9); this.vl = -f.safe * 4.5; this.crash('over the bars', true); return; } }
    if (impact) {
      this.bestAir = Math.max(this.bestAir, airT);
      this.emit('land', { impact, air: airT }); this.bump = Math.max(this.bump, impact * .12);
      if (this.whipped) { const off = Math.abs(this.whipA); if (off > .3) { this.why = 'landed sideways'; this.unsettle(off * 45); this.vl += this.whipA * 1.2; this.emit('msg', { text: 'landed sideways!' }); } else this.emit('msg', { text: 'whip!' }); this.whipped = false; this.whipT = 0; }
      if (impact > 3) this.unsettle((impact - 3) * 13 * (.45 + .55 * this.rough));
      if (impact > 9) this.crash('landed flat and hard');
      else if (impact > 4.6 && this.v < 4.2 && !T.features.some((f) => f.type === 'drop' && p.d * f.safe > DROP.ramp - .3 && T.delta(p.s, f.s1) > 0 && T.delta(p.s, f.s1) < f.h * 5 + 2)) this.crash('over the bars'); // big drops need speed
    }
    const over = Math.abs(this.d) - W;
    if (over > .45 && T.samp(T.bridgeM, this.s) > .5) this.crash('off the boardwalk');
    else if (over > 2 && T.samp(T.edgeM, this.s) > .5 && Math.sign(this.d) === T.edge.side) this.crash('over the edge');
    const tree = over > .2 && T.treeHit(this.x, this.z);
    if (tree) {
      const nx = this.x - tree.x, nz = this.z - tree.z, n = Math.hypot(nx, nz) || 1; this.x = tree.x + (nx / n) * ((tree.rad ?? .5) + .05); this.z = tree.z + (nz / n) * ((tree.rad ?? .5) + .05);
      if (this.v > 3.5) { this.grace = 0; this.crash('hit a ' + (tree.name || 'tree')); } this.v *= .2; this.vl = 0;
    }
    this.balance = Math.min(100, this.balance + (this.air ? 0 : 19 * S.steady) * dt);
    if (this.balance <= 0) this.crash(this.why || 'lost balance');
  }

  _obstacles(env) {
    const T = this.t, sx = Math.sin(this.yaw), sz = Math.cos(this.yaw), wx = this.x + sx * .7, wz = this.z + sz * .7; // front wheel
    this.why = this.sliding === 'front' ? 'front wheel washed out' : this.sliding === 'rear' ? 'rear wheel slid out' : 'lost balance';
    for (const r of T.near(T.rockB, this.s)) {
      const dx = r.x - wx, dz = r.z - wz; if (dx * dx + dz * dz > (r.r + .12) ** 2 || this.time - (this.hit.get(r) ?? -9) < 1) continue;
      this.hit.set(r, this.time);
      const direct = clamp(1 - Math.abs(dx * sz - dz * sx) / (r.r + .12), 0, 1), big = r.r / .5, sev = this.v * big * (.35 + .65 * direct);
      this.bump = Math.max(this.bump, Math.min(.9, sev * .1)); this.why = 'bounced off a rock';
      this.unsettle(sev * 4.6 * this.rough * (1 + env.wet * .35)); this.v *= 1 - .22 * direct * Math.min(big, 1);
      this.vl += (this.rng() - .5) * sev * .12; this.emit('rock', { sev });
      // Square, fast hits on real rocks pinch the tube. Glancing or slow ones never do.
      if (r.r > .28 && direct > .45 && this.v > 4.5 && this.grace <= 0 && this.rng() < clamp((this.v - 3.5) / 9, 0, .8) * direct * big * this.setup.puncture) return this.puncture(this.rng() < this.setup.frontShare ? 'front' : 'rear');
    }
    for (const r of T.near(T.rootB, this.s)) {
      const c = T.at(r.s), rel = this.d - r.d; if (Math.abs(rel) > r.len / 2) continue;
      const along = (wx - c.x) * Math.sin(c.th) + (wz - c.z) * Math.cos(c.th) - Math.tan(r.ang) * rel;
      if (Math.abs(along) > .16 || this.time - (this.hit.get(r) ?? -9) < 1.5) continue;
      this.hit.set(r, this.time); this.bump = Math.max(this.bump, .1 + this.v * .02); this.v *= .985;
      const commit = Math.abs(this.steer) + (this.braking ? .9 : 0) + (this.sprinting ? .7 : 0); // anything but rolling straight
      const slick = 1 / gripOf(this.setup, 1, 0); // worn-smooth rubber has nothing to bite with
      this.unsettle(this.v * .45 * this.rough + slick * env.wet * this.v * (.3 + this.v * .06 + commit * 2.1)); this.emit('root', { wet: env.wet });
      if (env.wet > .35) { this.why = 'slipped on wet roots'; this.vl += -Math.sign(r.ang) * slick * env.wet * this.v * .009 * this.v * (1 + commit * 2); this.rootSlip = .16; }
    }
    this._rails(env, wx, wz);
  }
  /** Roots along the trail. Cross one at a good angle and the wheel climbs over. Drift onto it nearly parallel and the tyre rides the bark: it is dragged along the root and slides off. */
  _rails(env, wx, wz) {
    const T = this.t; let q = null;
    for (const o of T.rails) {
      if (Math.abs(T.delta(o.s, this.s)) > o.len / 2 + 1.5) continue; q ||= T.project(wx, wz, this.s, 5);
      const x = T.delta(q.s, o.s); if (Math.abs(x) > o.len / 2) continue;
      const off = q.d - T.railD(o, x), was = o === this.railO ? this.railOff : off; this.railO = o; this.railOff = off;
      if ((Math.abs(off) > o.r + .03 && off * was > 0) || this.time - (this.hit.get(o) ?? -9) < .8) continue;
      this.hit.set(o, this.time);
      const lie = Math.atan(o.slope + o.wob * 1.7 * Math.cos(x * 1.7 + o.ph)), rel = angDiff(this.yaw, T.at(q.s).th) - lie, flat = clamp(1 - Math.abs(rel) / RAIL.clean, 0, 1);
      const commit = 1 + (this.braking ? .7 : 0) + (this.sprinting ? .35 : 0), slick = clamp(1 / gripOf(this.setup.lead, env.wet, 0), .8, 1.6);
      const k = clamp(Math.sqrt(flat) * smooth((this.v - RAIL.from) / RAIL.span) * (RAIL.dry + RAIL.wet * env.wet) * slick * commit, 0, 1.3);
      this.bump = Math.max(this.bump, .12 + this.v * .02); this.emit('root', { wet: env.wet }); if (k < .04) { this.unsettle(this.v * .5 * this.rough); continue; }
      const away = Math.sign(off) || Math.sign(rel) || 1; this.railK = Math.min(1, k); this.railT = .18 + .22 * k; this.slipF = Math.max(this.slipF, 1.6 * k);
      this.yaw -= Math.sign(rel) * Math.min(Math.abs(rel), .16 * k); this.vl += away * k * 1.5; // turned along the root, then spat off its side
      this.why = 'front wheel slid on a root'; this.emit('rail', { k }); this.unsettle(k * (RAIL.cost + RAIL.spill * k)); if (this.state !== 'ride') return;
    }
  }

  _crash(dt) {
    const k = this.stateT / TIMES.crash; this.v = Math.max(0, this.v - (this.flip && this.stateT < .5 ? 1.5 : 9) * dt); this.vl *= 1 - 5 * dt; this.pedalling = this.sprinting = false; this.cadence = 0;
    const W = this.t.width(this.s), sx = Math.sin(this.yaw), sz = Math.cos(this.yaw), solid = this.t.treeHit(this.x + sx * .5, this.z + sz * .5);
    if (!solid) { const side = this.flip ? this.vl : 0; this.x += (sx * this.v + sz * side) * dt; this.z += (sz * this.v - sx * side) * dt; }
    if (k > .55) { // walk the bike back to the trail and point it the right way
      const p = this.t.at(this.s, clamp(this.d, -W * .6, W * .6)), q = Math.min(1, 3 * dt);
      this.x = lerp(this.x, p.x, q); this.z = lerp(this.z, p.z, q); this.yaw += angDiff(p.th, this.yaw) * q;
    }
    vertical(this, this.t.ground(this.x, this.z, this.s), dt); this.lean *= 1 - 6 * dt; this.pitch = lerp(this.pitch, 0, 4 * dt);
    if (k >= 1) { this.state = 'ride'; this.stateT = 0; this.balance = 100; this.grace = 1.6; this.v = 0; this.vl = 0; this.steer = this.w = this.slipF = this.tilt = 0; this.sliding = ''; this.emit('remount'); }
  }

  _run(dt, inp, env) {
    this.cadence = 0; this.pedalling = this.braking = false; this.sprinting = !!inp.sprint && !!inp.pedal && this.stamina > 1 && !this.tired && !this.bonked;
    const slope = this._slope(Math.sin(this.yaw), Math.cos(this.yaw)), max = inp.pedal ? (this.sprinting ? 5.8 : 4.3) * (this.tired || this.bonked ? .7 : 1) * (1 - clamp(slope, -.1, .4)) : 0;
    if (this.sprinting) this.stamina -= 12 * dt; else if (inp.pedal) this.stamina -= 2.5 * dt;
    this.v += clamp(max - this.v, -7 * dt, 5 * dt); if (inp.brake) this.v = Math.max(0, this.v - 8 * dt);
    const str = inp.steer ?? (inp.left ? 1 : 0) - (inp.right ? 1 : 0); this.steer = lerp(this.steer, str, 8 * dt); this.yaw += this.steer * 2.4 * dt;
    this.vl *= 1 - 8 * dt; this.lean = lerp(this.lean, 0, 6 * dt); this.pitch = lerp(this.pitch, Math.atan(slope), 8 * dt); this.crank += this.v * 1.7 * dt;
    this.x += Math.sin(this.yaw) * this.v * dt; this.z += Math.cos(this.yaw) * this.v * dt;
    const tree = this.t.treeHit(this.x, this.z, .6); if (tree) { const nx = this.x - tree.x, nz = this.z - tree.z, n = Math.hypot(nx, nz) || 1; const q = (tree.rad ?? .6) + .02; this.x = tree.x + nx / n * q; this.z = tree.z + nz / n * q; }
    vertical(this, this.t.ground(this.x, this.z, this.s), dt);
    const zone = this.t.zoneAt(this.s); if (zone && this.s >= zone.s0 + BAY && Math.abs(this.d) < this.t.width(this.s) + 4) { this.state = 'service'; this.stateT = 0; this.v = 0; this.sprinting = false; this.emit('service'); }
  }
  _service(dt) {
    this.v = 0; this.steer = 0;
    vertical(this, this.t.ground(this.x, this.z, this.s), dt);
    if (this.stateT >= TIMES.service) { this.state = 'ride'; this.stateT = 0; this.gear = 3; this.balance = 100; this.grace = 1; this.emit('fixed', { wheel: this.flat }); }
  }
}

/** Two riders in the same space. A hard hit takes both down; a gentle one is a shoulder-to-shoulder scrap. */
export const CONTACT = { long: 1.4, wide: .78, hard: 3.2 };
export function contact(me, r, dt) {
  const T = me.t, ds = T.delta(r.s, me.s), dd = r.d - me.d, q = dd >= 0 ? 1 : -1;
  r.clash = Math.max(0, (r.clash ?? 0) - dt);
  const near = me.state === 'ride' && Math.abs(ds) < CONTACT.long && Math.abs(dd) < CONTACT.wide && Math.abs(r.y - me.y) < .9;
  if (!near) { if (Math.abs(ds) > 2 || Math.abs(dd) > 1) r.touching = false; return; }
  const e = angDiff(me.yaw, T.at(me.s).th), side = me.v * Math.sin(e) + me.vl; // my speed towards the left of the trail
  const along = Math.abs(ds) > .6 ? Math.max(0, Math.sign(ds) * (me.v * Math.cos(e) - r.v)) : 0, across = Math.max(0, q * (side - (r.dv || 0)));
  const hit = Math.hypot(along, across * 1.3);
  if (hit > CONTACT.hard && !r.touching) { // only the first touch counts as a hit; leaning on each other does not
    if (me.grace > 0) { r.touching = true; return; }
    const down = r.state === 'crash'; me.crash(down ? `rode into ${r.name}` : `tangled with ${r.name}`); me.fallSide = -q;
    if (!down) { r.state = 'crash'; r.stateT = 0; r.fallSide = q; }
    r.touching = true; return;
  }
  r.touching = true; if (r.state === 'crash') { me.v *= 1 - 2 * dt; return; }
  // shoulders: they spring apart, whoever steers in pushes harder, and each shove rocks both riders
  const W = T.width(r.s), into = clamp(me.steer * q, 0, 1), p = T.at(me.s), give = 1 - Math.abs(dd) / CONTACT.wide;
  r.d = clamp(r.d + q * (1 + 2.2 * into) * (.3 + 2.4 * give) * dt, -W + .15, W - .15);
  const back = (1.5 - .7 * into) * (.3 + 2.4 * give) * dt; me.x -= Math.cos(p.th) * q * back; me.z += Math.sin(p.th) * q * back;
  if (ds > .5 && me.v > r.v) me.v = Math.max(r.v, me.v - 6 * dt);
  if (r.clash > 0) return;
  r.clash = .45; const k = clamp(.35 + hit * .22 + into * .35, .35, 1);
  me.shove = -q * k; r.shove = q * k; me.unsettle(7 + 9 * k); r.balance -= 6 + 20 * into; me.vl -= q * .35 * k; me.emit('shoulder', { k, name: r.name });
  if (r.balance <= 0) { r.state = 'crash'; r.stateT = 0; r.fallSide = q; r.balance = 100; me.emit('msg', { text: `${r.name} goes down` }); }
}

/** Rivals among themselves: they lean on each other, trade shoulder bumps, and whoever is worn down goes over. Returns those who fell. */
export function rub(rivals, dt, calm = false) {
  const fell = [], drop = (r, q) => { r.state = 'crash'; r.stateT = 0; r.fallSide = q; r.balance = 100; r.sprinting = false; r.mark = null; r.peace = TIMES.crash + 2.5; fell.push(r); };
  for (const r of rivals) r.peace = Math.max(0, (r.peace || 0) - dt);
  for (let i = 1; i < rivals.length; i++) for (let j = 0; j < i; j++) {
    const a = rivals[i], b = rivals[j], ds = a.t.delta(b.s, a.s), dd = b.d - a.d; if (Math.abs(ds) > CONTACT.long || Math.abs(dd) > CONTACT.wide || Math.abs(a.y - b.y) > .9) continue;
    const q = dd > 0 || (dd === 0 && i > j) ? 1 : -1, back = ds > 0 ? a : b, front = back === a ? b : a, closing = back.v - front.v;
    if (a.state !== 'ride' || b.state !== 'ride') { const up = a.state === 'ride' ? a : b; if (up.state === 'ride') up.v = Math.max(2.2, up.v - 7 * dt); continue; } // picking a way round someone on the ground
    if (!calm && closing > CONTACT.hard && Math.abs(ds) > .6 && !a.peace && !b.peace) { drop(back, back === a ? -q : q); drop(front, back === a ? q : -q); continue; }
    const give = 1 - Math.abs(dd) / CONTACT.wide, push = (2.5 + 9 * give) * dt; a.dv = (a.dv || 0) - q * push; b.dv = (b.dv || 0) + q * push;
    if (Math.abs(dd) < .4 && Math.abs(ds) > .3) back.v = Math.max(1.5, back.v - 3 * dt); // no room side by side: the one behind gives way
    if (calm || a.peace || b.peace || Math.abs(ds) > 1.1) continue;
    a.fight = (a.fight ?? .3) - dt; if (a.fight > 0) continue; a.fight = .5 + a.rng() * .35;
    const k = .45 + .5 * a.rng(), w = a.rng(); a.shove = -q * k; b.shove = q * k; a.balance -= 11 + 16 * w; b.balance -= 11 + 16 * (1 - w); a.dv -= q * .35 * k; b.dv += q * .35 * k;
    const loser = a.balance < b.balance ? a : b; if (loser.balance <= 0) { const other = loser === a ? b : a; drop(loser, loser === a ? -q : q); if (other.balance < 12) drop(other, other === a ? -q : q); }
  }
  return fell;
}

/** Inputs that ride the course sensibly. Used by the tests, the menu demo and the cool-down after the finish. */
export function autopilot(r, env, pace = 1) {
  const T = r.t, look = 2.2 + r.v * .55, s = r.s + look;
  const target = T.at(s, T.samp(T.rockM, s) > .1 || T.inFeature('rocks', s) ? T.line(s) : T.dodge(s));
  const e = angDiff(Math.atan2(target.x - r.x, target.z - r.z), r.yaw), lim = T.samp(T.vlim, r.s + r.v * .25) * (1 - .2 * env.wet) * pace;
  const cad = (r.v / GEARS[r.gear]) * 60; r._sh = (r._sh ?? 0) - 1;
  if (r._sh <= 0 && !(r.strain > .9)) { if (cad > 98) { r.shift(1); r._sh = 25; } else if (cad < 68) { r.shift(-1); r._sh = 25; } }
  const thirsty = r.water < 62 && r.sips, hungry = r.energy < 60 && r.snacks;
  if ((thirsty || hungry) && r.v < 9 && Math.abs(e) < .1 && !T.inFeature('rocks', r.s) && !T.inFeature('roots', r.s)) thirsty ? r.drink() : r.eat();
  return { steer: clamp(e * (2.2 + r.v * .28), -1, 1), pedal: r.v < lim - .2, brake: r.v > lim + .6, sprint: false };
}

/** A computer rider: follows the course by distance, using the same forces as the player. */
// Arms out at the line: only for the podium, and only with this many seconds in hand over whoever is behind.
export const JOY = { gap: 2, before: 14, hold: 5.5, podium: 3 };
/** Decide whether a rider celebrates. Sets r.joy (seconds since the arms went up, 0 = hands on the bars). Purely for show: it never changes speed or steering. */
export function celebrate(r, field, laps, dt) {
  const done = r.finished || r.finishTime != null, left = laps * r.t.L - r.dist;
  if (r.joy > 0) { r.joy += dt; if (r.state !== 'ride' || r.joy > JOY.hold) { r.joy = 0; r.joyDone = true; } return; }
  if (r.joyDone || r.state !== 'ride' || left > JOY.before || left < -8 || (!done && r.sprinting)) return; // still sprinting: wait for the line
  let ahead = 0, chase = Infinity; for (const o of field) if (o !== r) { if (o.dist > r.dist) ahead++; else chase = Math.min(chase, r.dist - o.dist); }
  if (ahead < JOY.podium && chase < Infinity && chase / Math.max(r.v, 4) >= JOY.gap) r.joy = dt;
}

export class Rival {
  /** Rivals run on the same idea as the player: a reserve that empties, and stamina that can't exceed it. `eager` ones burn it early, patient ones save it for the last lap. */
  _legs(dt, env, laps) {
    const T = this.t, left = laps * T.L - this.dist, done = this.finishTime != null, last = laps > 1 && left < T.L, zone = T.zoneAt(this.s);
    const key = zone && Math.floor(this.dist / T.L) + ':' + zone.s0; if (key && key !== this.fed) { this.fed = key; this.energy = Math.min(100, this.energy + 16); }
    // the longer sprint belongs to whoever has the most left
    this.sprinting = !done && !this.tired && this.pedalling && left < 90 + this.energy * 2.6 && this.stamina > 1;
    const effort = this.effort = done ? .55 : last ? 1.07 : .93 + this.eager * .16 - (this.energy < 30 ? .1 : 0);
    if (this.pedalling) this.energy -= (.31 * effort ** 4 + (this.sprinting ? .5 : 0)) * (env.heat ?? 1) * dt; this.energy = clamp(this.energy, 12, 100); // always enough left for one last dig
    this.stamina = clamp(this.stamina + (this.sprinting ? -5.5 : 3.5 * T.air) * dt, 0, this.energy);
    if (this.stamina <= 1) this.tired = true; else if (this.stamina > Math.min(25, this.energy * .8)) this.tired = false;
    return effort * (.66 + .34 * this.energy / 100) * (this.tired ? .72 : 1) * (this.sprinting ? 1.5 : 1);
  }
  constructor(track, { s, d, skill, name, color, rng = Math.random }) {
    this.t = track; this.rng = rng; Object.assign(this, { s: track.wrap(s), dist: s, d, lane: d * .45, home: d * .45, skill, name, color, v: 0, vl: 0, vy: 0, airT: 0, air: false, crank: rng() * 6, state: 'ride', stateT: 0, lean: 0, pitch: 0, steer: 0, bump: 0, balance: 100, fallSide: 1, phase: rng() * 9, pedalling: false, sprinting: false, action: null, finishTime: null, rolled: null, energy: 100, stamina: 100, tired: false, fed: '', eager: rng() });
    const p = track.at(s, d); this.x = p.x; this.z = p.z; this.yaw = p.th; this.y = this.gPrev = track.surf(this.s, d);
  }
  /** Pick a side to pass a slower rider on and stick with it. No room on either side: follow. */
  _pass(others, dt) {
    const T = this.t, W = T.width(this.s) - .35; this.lane = this.home; this.markT = (this.markT || 0) - dt; let block = null, near = 99;
    for (const o of others) { if (o === this) continue; const gap = T.delta(o.s, this.s), off = Math.abs(o.d - this.d); if (gap <= 0 || off > 1.05) continue;
      if (gap < Math.min(near, 4.5 + Math.max(0, this.v - o.v) * .9) && o.v < this.v + .3) { near = gap; block = o; }
      if (gap < 1.8 && off < .5 && o.v > 2 && this.v > o.v) this.v = Math.max(o.v, this.v - 9 * dt); // on their wheel
    }
    if (this.mark) { const g = T.delta(this.mark.s, this.s); if (g < -1.6 || g > 7 || (this.markT <= 0 && this.mark !== block)) this.mark = null; }
    if (block && (!this.mark || (this.mark !== block && this.markT <= 0))) {
      const left = W - block.d, right = W + block.d, off = this.d - block.d, q = left < .95 ? -1 : right < .95 ? 1 : Math.abs(off) > .2 ? Math.sign(off) : left > right ? 1 : -1;
      if (Math.max(left, right) >= .95) { this.mark = block; this.side = q; this.markT = 1.5; }
    }
    if (this.mark) this.lane = this.mark.d + this.side * 1.1;
  }
  step(dt, env, time, laps, others) {
    const T = this.t; this.shove = (this.shove || 0) * (1 - 5 * dt); this.balance = Math.min(100, this.balance + 9 * dt); this.stateT += dt; this.bump *= 1 - 9 * dt;
    if (this.state === 'crash') { this.v = Math.max(0, this.v - 8 * dt); if (this.stateT > TIMES.crash) this.state = 'ride'; }
    else {
      const slope = (T.surf(this.s + .6, this.d) - T.surf(this.s - .6, this.d)) / 1.2, lim = T.samp(T.vlim, this.s + this.v * .3) * (1 - .2 * env.wet) * (.9 + this.skill * .1) * (this.sprinting ? 1.05 : 1);
      const push = this.v < lim && !this.air; this.pedalling = push && slope > -.12;
      const P = POWER * this.skill * this._legs(dt, env, laps) * (1 + .07 * Math.sin(time * .13 + this.phase)) * (time < 6 ? 1.35 : 1);
      let F = push ? Math.min(P / Math.max(this.v, 1), 260) : this.v > lim + .4 ? -MASS * 5 : 0;
      if (this.air) F = 0; else F -= MASS * G * clamp(slope, -.6, .6) + .02 * MASS * G + T.samp(T.mudM, this.s) * env.wet * 45;
      this.v = Math.max(.6, this.v + ((F - .27 * this.v * this.v) / MASS) * dt);
      const tricky = T.inFeature('rocks', this.s) || T.inFeature('roots', this.s), key = tricky && tricky.label + Math.floor(this.dist / T.L);
      if (key && key !== this.rolled) { this.rolled = key; if (this.rng() < (.012 + .05 * env.wet) * (1.9 - this.skill)) { this.state = 'crash'; this.stateT = 0; this.sprinting = false; this.fallSide = this.rng() < .5 ? -1 : 1; } }
      if (this.pedalling) this.crank += (this.sprinting ? 12 : this.tired ? 7 : 9.2) * dt;
    }
    this._pass(others, dt);
    const W = T.width(this.s), want = clamp(T.inFeature('rocks', this.s + 3) && !this.mark ? T.line(this.s) + this.home * .25 : this.lane, -W + .4, W - .4);
    const aim = clamp((want - this.d) * 1.6, -1.4, 1.4) * Math.min(1, this.v / 3); this.dv = (this.dv || 0) + clamp((aim - (this.dv || 0)) * 8, -6, 6) * dt; // a bike can't change direction in an instant
    this.d += this.dv * dt; if (Math.abs(this.d) > W - .15) { this.d = clamp(this.d, -W + .15, W - .15); this.dv = 0; } const dd = this.dv;
    this.s = T.wrap(this.s + this.v * dt); this.dist += this.v * dt;
    if (this.finishTime == null && this.dist >= laps * T.L) this.finishTime = time;
    const p = T.at(this.s, this.d); this.x = p.x; this.z = p.z; this.yaw = p.th + Math.atan2(dd, Math.max(this.v, 2));
    const imp = vertical(this, T.surf(this.s, this.d), dt); if (imp > 2) this.bump = Math.min(.6, imp * .1);
    const sl = this.air ? Math.atan2(this.vy, Math.max(this.v, 3)) * .8 : Math.atan((T.surf(this.s + .5, this.d) - T.surf(this.s - .5, this.d)));
    this.pitch = lerp(this.pitch, sl, Math.min(1, 12 * dt)); this.lean = lerp(this.lean, clamp(Math.atan(this.v * this.v * T.samp(T.k, this.s) / G), -.9, .9), Math.min(1, 6 * dt)); this.steer = this.lean; this.w = this.v * T.samp(T.k, this.s);
  }
}
