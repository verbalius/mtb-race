// Rider simulation. No rendering, no DOM: the tests drive it directly.
import { clamp, lerp, smooth, noise, angDiff, RUT, CANYON } from './track.js';
import { makeSetup, gripOf, GEO, BUILDS } from './setup.js';

export const DT = 1 / 120;
const G = 9.81, MASS = 82, POWER = 600, HOP = 2.35; // HOP: m/s off the ground, a good racer's bunny hop: about 28 cm, less on a long heavy bike
const COGS = [52, 45, 39, 34, 30, 26, 23, 20, 17, 14, 12, 10];
export const GEARS = COGS.map((c) => (32 / c) * 2.3 * 1.15); // metres per crank turn
const DOWN = { slide: .5, land: .6, back: 1.4 }; // downhill racers slide and land hard all day: how much less that shakes them than a cross-country rider, and how much quicker they are settled again
const FLATS = .6; // how easily rocks cut a tyre, over and above what the tyre and its pressure do
export const BAY = 6; // the mechanic works this far into a zone, clear of the bottle hand-ups
// Heart: spinning fast, sprinting and climbing push it up. Hold it in the red too long and the rider bonks.
export const HEART = { red: 174, max: 194, limit: 6, clear: 145 };
// Water only goes down, faster when working and in the heat. Below `dry` the rider weakens; at zero there is almost nothing left.
export const WATER = { sip: 34, dry: 25 };
// Shifts under load on a climb add up and fade by `fade` a second: three quick ones are noisy, more are a gamble.
export const CHAIN = { grade: .06, fade: 2, warn: 1.5, limit: 2.2 };
// Drops: how far to the safe side the roll-down starts, and the least speed (m/s) that clears the sheer edge.
// Downhill help: from this gradient, at this share of a sensible racing speed, fully on this far (m/s) above it, slowing by this much (m/s2).
export const EASE = { grade: .035, pace: .96, span: 1.2, brake: 4.6 };
// Separate brakes: how fast a lever comes on (per second) and how much of the tyre a fully squeezed one uses up. The front stops hardest but steers least and can pitch the rider; the rear locks and lets the tail go.
export const LEVER = { pull: 3.2, front: .8, rear: .88, frontPower: 1.12, rearPower: .85, pitch: 26 };
/** Tyres: grip rises to a peak and drops once the rubber is really sliding (`slide` of it is left). The worn line is packed hard, the edges are covered in loose stones. */
/** a flat or heavy landing: how hard it has to be (m/s into the ground) before it takes balance, and what each step beyond that takes. RUTFIGHT: steering against the wall of a rut */
export const LAND = { from: 3, cost: 13 }, RUTFIGHT = 12, CARE = 1.5; // CARE: price of braking, turning or sprinting on wet roots
export const ROCK = { from: 4.6, cost: 8 }; // how hard a rock has to be hit before it counts as a mistake, and what each step beyond that takes
export const TYRE = { slide: .88, line: .05, loose: .07, lock: .74 };
/** Air: `sit` pedalling upright, `tuck` coasting fast with the elbows in, `sprint` out of the saddle. Rolling: what each surface takes, as a share of the weight on it. */
export const DRAG = { sit: .27, tuck: .215, sprint: .3, wake: 7 }, ROLL = { trail: .02, rock: .026, wood: .012, mud: .07, grass: .085, wet: .004 };
/** Brakes turn speed into heat. Discs shed it in the wind; cooked ones (`fade` onwards) bite less until they cool. */
export const DISC = { fade: .6, weak: .3, gain: .000011, cool: .035 };
/** how well packed the ground is here: 1 on the worn line, 0 out in the loose */
export const packed = (T, s, d) => Math.max(Math.exp(-(((d - .5 * noise(s / 17, 3)) / (.5 * T.width(s))) ** 2)), smooth(Math.abs(T.samp(T.berm, s)) * 4)); // a berm is beaten hard all the way up
export const DROP = { ramp: .68, speed: 4.3 };
// Long roots: crossing at more than `clean` radians is safe; below that the slide grows with speed, water and braking.
export const RAIL = { clean: .38, from: 2.2, span: 5.5, dry: .5, wet: .45, cost: 66, spill: 50 };
// Saddle height on descents: steeper than `from` the rider needs to get low; above `calm` m/s being perched up there gets frightening.
export const POST = { from: .05, span: .13, calm: 5.5, nerves: 27 };
// Getting going again after a fall: lie there, get up, fetch the bike, run it back to the trail, jump on.
export const FALL = { tumble: 1.5, rise: .7, fetch: .6, run: .7, jump: .75 }, JOG = { back: 2, push: 2.7, last: 2.2 }; // JOG, m/s: over to the bike, pushing it back to the trail, and the last steps before jumping on
/** how long this part of getting up takes. `apart`: how far the rider was thrown from the bike, which is walked at an ordinary pace */
export const fallTime = (r, stage = r.stage) => FALL[stage] + (stage === 'fetch' ? Math.max(r.flip ? .4 : 0, Math.min(r.apart || 0, 6) / (.7 * JOG.back) - FALL.fetch) : 0);
/** moves a fallen rider on to the next part; `there` says the bike is back where it can be ridden. True once they are riding again. */
function recover(r, dt, there = true) {
  if (!r.stage) { r.stage = 'tumble'; r.stageT = 0; r.apart = 0; } r.stageT += dt; const need = fallTime(r);
  if (r.stageT < need || (r.stage === 'run' && !there)) return false;
  const all = Object.keys(FALL), i = all.indexOf(r.stage); if (i === all.length - 1) { r.stage = null; return true; } r.stage = all[i + 1]; r.stageT = 0; return false;
}
// Riding on a flat, downhill only: how much grip the flat wheel keeps, how hard it drags, how much worse bumps feel, and the speed (m/s) above which the rim squirms
/** seconds between the cut and the rider noticing */
export const LEAK = { least: 1.2, more: 1 };
export const LIMP = { grip: .55, drag: .085, rough: 1.5, calm: 4.5, wobble: 2.6 };
export const mendTime = (r) => (r.flat === 'chain' ? 12 : 14); // seconds to fix it yourself at the side of the trail; a tech zone needs TIMES.service
export const TIMES = { crash: 4.3, service: 6.5, drink: 1.1, eat: 1.7 };

const pedalShape = (c) => (c < 75 ? Math.max(c / 75, .02) : c < 105 ? 1 : clamp(1 - (c - 105) / 28, 0, 1));

/** What the rider feels, in g: 1 standing still, 0 in the air, more in a hard corner, a compression or a landing. `up` and `side` in m/s². A body gives a little, so it is spread over a moment; the worst of it stays on show. */
/** Downhill only: landing harder than this (m/s) and crashing means a helicopter instead of getting up. `per`: g for each m/s of a landing that ends on the ground. */
export const EVAC = { from: 12, over: .5, per: .9 };
export const FELT = { give: .09, hold: 2.2, hard: 3.5 };
export function feelG(o, dt, up, side = 0) {
  const now = Math.hypot(up, side) / G; o.g = (o.g ?? 1) + (now - (o.g ?? 1)) * (1 - Math.exp(-dt / FELT.give)); o.gT = (o.gT || 0) - dt;
  if (o.g > (o.gPeak || 0) || o.gT < 0) { o.gPeak = o.g; o.gT = o.g > 1.8 ? FELT.hold : 0; } o.gMax = Math.max(o.gMax || 0, o.g); return o.g;
}
/** Vertical motion shared by the player and rivals. Returns landing impact (m/s) or 0. */
function vertical(o, g, dt) {
  o.vy -= G * dt; o.y += o.vy * dt;
  let impact = 0;
  if (o.y <= g) {
    const gv = clamp((g - o.gPrev) / dt, -8, 8);
    if (o.airT > .1) impact = Math.max(0, gv - o.vy);
    o.y = g; o.vy = gv; o.airT = 0;
  } else o.airT += dt;
  o.gPrev = g; o.air = o.y - g > .1; settle(o);
  return impact;
}

// ---- the sprung bike
// Rider and frame sit on two springs, one over each wheel. `a` and `b` are how far the wheels are ahead of and behind the centre of mass, `high` its
// height over the wheelbase, which decides how much weight moves forward under braking and back when climbing.
const COM = .08; // how far the centre of mass sits ahead of the cranks
const spots = (b) => ({ a: (b.front - COM) * GEO.scale, b: (b.rear + COM) * GEO.scale, high: .45 });
export const FRAME = spots(BUILDS.race), FRAMES = { race: FRAME, enduro: spots(BUILDS.enduro), dh: spots(BUILDS.dh) }, RIDES = { four: 'enduro', down: 'dh' }; // RIDES: what everyone else rides in each kind of racing
// The rider is not bolted on. Arms and legs are a second, longer suspension: over a rock or a root the bike comes up underneath while the body stays level, for as long as there is reach left.
// `reach`: how far the bike can come up towards the rider (m). `carry`: the push (in g) that gets through to the body meanwhile, braced and unbraced. `kept`: how much of the wheel's upward speed is passed on once arms and legs are fully bent.
export const LIMBS = { reach: .24, carry: [1.55, 2.6], kept: [.3, .65], lasts: .07 };
// The rider's weight on the bike: how quickly they pull themselves back to the middle (1/s), how far they can be moved (m), and what costs them their hold.
/** best: where on a wave to press (0.5 is the crest, 1 the bottom), span: how far off still counts, gain: m/s from a perfect one, top and slow: speeds where it stops helping */
export const PUMP = { best: .64, span: .27, gain: .75, cost: 1.2, top: 16, slow: 11 };
/** from: how far out on a bank (0 the middle, 1 the rim) it starts to turn the bike back, hold: how firmly (1/s), press: how hard the rider keeps the wheels on it (m/s2) */
export const CRADLE = { from: .15, hold: 16, press: 16 };
export const BODY = { chatter: .34, pull: 8.5, damp: .62, reach: { x: .26, z: .34, y: .24 }, jolt: 1.6, tight: .15, regrip: .75, share: .8 };
/** Moves the rider's weight. The bike speeds up, slows down or is knocked sideways underneath them and the body carries on; arms and legs pull it back. `dv`, `dvl`: change of forward and sideways speed that the rider feels, `load`: how hard the ground pushes, 1 at rest. */
export function sway(o, dt, { dv = 0, dvl = 0, load = 1, x0 = 0, z0 = 0, arms = 1 }) {
  const b = o.body || (o.body = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 }), w = BODY.pull * arms, c = 2 * BODY.damp * w, R = BODY.reach; b.vz -= clamp(dv, -3, 1); b.vx -= clamp(dvl, -1.5, 1.5) * .7;
  b.vx += (-w * w * (b.x - x0) - c * b.vx) * dt; b.vz += (-w * w * (b.z - z0) - c * b.vz) * dt; b.vy += ((1 - Math.min(load, 4)) * G * .45 - 90 * b.y - 14 * b.vy) * dt;
  for (const k of ['x', 'y', 'z']) { b[k] += b['v' + k] * dt; if (Math.abs(b[k]) > R[k]) { b[k] = Math.sign(b[k]) * R[k]; b['v' + k] = 0; } }
  return b;
}
/** Forget the suspension state: the next step starts settled at the rider's current height and pitch */
const settle = (o) => { o.ends = null; };
export function chassis(o, gF, gR, dt, { travF = GEO.travel * GEO.scale, travR = GEO.travel * GEO.scale, tyre = 0, bob = 0, high = FRAME.high, solid = null, brace = 0, shift = 0 } = {}) {
  const frame = o.frame || FRAME, LONG = frame.a + frame.b, onF = frame.b / LONG, onR = frame.a / LONG; // share of the weight on each wheel at rest
  const lean = Math.min(1.7, 1 / Math.max(.5, Math.cos(o.lean || 0))), tan = Math.tan(clamp(o.pitch || 0, -1, 1));
  if (!o.ends) { const e = (d, tr, g) => ({ h: o.y + tan * d - (o.y - .05 < (gF + gR) / 2 ? tr * .25 : 0), v: o.vy || 0, g, c: 0, n: 1, N: G, up: 0 }); o.ends = [e(frame.a, travF, gF), e(-frame.b, travR, gR)]; }
  else { const dy = o.y - o.yWas, dv = o.vy - o.vyWas; if (dy || dv) for (const e of o.ends) { e.h += dy; e.v += dv; } } // something else moved the rider
  const steep = Math.min(-8, clamp((gF - gR) / LONG, -.95, 0) * Math.max(0, o.v) * 1.1); /* how fast the ground can fall away under a wheel: 8 m/s is plenty for bumps, but down a steep slope at speed it is more */
  const [F, R] = o.ends; o.calm = (o.calm || 0) - dt; let impact = 0, hang = o.airT, thud = 0, touch = false; o.jolt = 0; const lean2 = shift * BODY.share * G / LONG; // the rider's weight over one wheel or the other
  // in the air, or with the front wheel hanging over an edge, the rider keeps the bike pointing where it is going
  const loose = F.c <= 0 && R.c <= 0 ? 1 : F.c <= 0 ? .45 : 0, spin = (F.v - R.v) / LONG, aim = loose ? clamp((32 * (Math.atan2(o.vy, Math.max(o.v, 3)) * .8 - Math.atan2(F.h - R.h, LONG)) - 9 * spin) * loose, -30, 30) : 0;
  for (const [e, g, trav, arm, move, bit] of [[F, gF, travF, frame.a, tyre * high / onF - lean2 / onF, solid ? solid[0] : 0], [R, gR, travR, -frame.b, bob - tyre * high / onR + lean2 / onR, solid ? solid[1] : 0]]) {
    e.soft = bit > .01 ? LIMBS.lasts : (e.soft || 0) - dt; const soft = e.soft > 0, flat = g - bit, fv = clamp((flat - (e.flat ?? flat)) / dt, -8, 8); e.flat = flat; // on a rock or a root: something short that arms and legs can swallow
    const gv = clamp((g - e.g) / dt, steep, 8), k = G / (.25 * trav), rel = gv - e.v; e.gv = gv; e.g = g; let N = 0;
    if (g > e.h) { touch = true; if (e.up > .1 && rel > 0) { impact = Math.max(impact, soft ? Math.max(0, fv - e.v) : rel); hang = Math.max(hang, e.up); } e.up = 0; N = Math.max(0, k * (g - e.h) + clamp(.9 * Math.sqrt(k) * rel, -14, 26)); if (soft) N = Math.min(N, G * lerp(LIMBS.carry[1], LIMBS.carry[0], brace)); }
    else e.up += dt;
    e.v += (N - G - (N > 0 ? G * (lean - 1) - move : 0) + aim * arm) * dt; e.h += e.v * dt;
    const all = trav + (soft ? LIMBS.reach * (.5 + .5 * brace) : 0); if (soft && g - e.h > all) { const hit = Math.max(0, gv - e.v); e.h = g - all; e.v += hit * lerp(LIMBS.kept[1], LIMBS.kept[0], brace); o.jolt = Math.max(o.jolt, hit); } // no reach left: now it hurts
    else if (!soft && g - e.h > trav) { const hit = Math.max(0, gv - e.v); e.h = g - trav; e.v += hit; N += hit / dt; thud = Math.max(thud, hit); } // bottomed out
    e.c = Math.min(trav, Math.max(0, g - e.h)); e.l = Math.max(0, g - e.h - trav); e.N = N; e.n += (Math.min(N / (G * lean), 2.6) - e.n) * Math.min(1, 22 * dt);
  }
  const wF = Math.max(gF, F.h), wR = Math.max(gR, R.h), at = frame.b / LONG, mid = gR + (gF - gR) * at;
  o.y = wR + (wF - wR) * at; o.vy = touch && F.c > 0 && R.c > 0 ? R.gv + (F.gv - R.gv) * at : R.v + (F.v - R.v) * at; o.pitch = Math.atan2(wF - wR, LONG); o.gPrev = mid;
  o.airT = touch ? 0 : o.airT + dt; o.air = !touch && o.y - mid > .06; o.yWas = o.y; o.vyWas = o.vy; o.thud = thud; if (thud > .8) o.thuds = (o.thuds || 0) + 1; o.susF = F.c; o.susR = R.c; o.limbF = F.l; o.limbR = R.l;
  if (!impact || o.calm > 0) return 0; // the second wheel coming down belongs to the same landing
  o.calm = .3; o.hang = hang; return impact;
}
/** How much of the wind the rider ahead takes: up to 30 % right on their wheel, nothing past 6 m */
export function shelter(r, others) {
  let best = 0; for (const o of others) { if (o === r) continue; const gap = r.t.delta(o.s, r.s); if (gap < .8 || gap > 6 || Math.abs(o.d - r.d) > .8 || o.v < 2) continue; best = Math.max(best, .3 * (1 - (gap - .8) / 5.2)); } return best;
}

export class Rider {
  constructor(track, { s = 0, d = 0, laps = 3, rng = Math.random, setup } = {}) {
    this.setup = makeSetup(setup); this.t = track; this.frame = FRAMES[this.setup.bike] || FRAME; this.low = 0; this.rng = rng; this.laps = laps;
    const p = track.at(s, d);
    Object.assign(this, {
      x: p.x, z: p.z, yaw: p.th, s: track.wrap(s), d, dist: s, v: 0, vl: 0, vy: 0, airT: 0, air: false,
      steer: 0, gear: 4, cadence: 0, crank: 0, pedalling: false, sprinting: false, braking: false,
      stamina: 100, energy: 100, water: 100, parched: 0, balance: 100, tired: false, flat: 'front', hr: 96, redT: 0, bonked: false, bottles: [3], snacks: 1, eatLeft: 0,
      state: 'ride', stateT: 0, action: null, actionT: 0, grace: 0, fallSide: 1, lean: 0, pitch: 0, bump: 0,
      crashes: 0, punctures: 0, limp: null, lap: 0, time: 0, lapStart: 0, lapTimes: [], finished: false, bestAir: 0, events: [], hit: new Map(), rootSlip: 0, surface: 'trail', brakeWet: 0, squeal: 0, heat: 0, fade: 0, saveT: 0, cooked: false, crouch: 0, w: 0, slipF: 0, sliding: '', wheelspin: 0, draft: 0, help: 0, easing: 0, levF: 0, levR: 0, endo: 0, susF: .03, susR: .03, thud: 0, whipA: 0, whipV: 0, shove: 0, strain: 0, pushing: false, chains: 0, body: null, brace: .6, loose: 0, jolt: 0, limbF: 0, limbR: 0,
    });
    this.y = this.gPrev = track.ground(p.x, p.z, this.s); this.light = track.course.kind === 'down'; if (this.light) { this.bottles = []; this.snacks = 0; } // a downhill run is over in two minutes: nobody carries food or water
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
  /** Downhill help: how firmly (0..1) to hold the bike back so it reaches whatever is ahead at a speed that can be ridden. Sprinting switches it off; so do climbs, flat ground and the air. `help` 1 brakes for the rider, .5 only takes the edge off. */
  _ease(env, contact) {
    if (!this.help || !contact || this.sprinting) return 0; const T = this.t, y = (o) => T.samp(T.py, this.s + o);
    if (Math.min(y(8) - y(0), y(0) - y(-8), y(-6) - y(-14)) / 8 > -EASE.grade) return 0; // going down, or only just off the slope
    let lim = Math.min(T.samp(T.vlim, this.s + this.v * .2), T.samp(T.vlim, this.s + this.v * .5)) * (1 - .2 * env.wet) * (1 - .12 * (this.high || 0)) * (this.limp ? .7 : 1) * (this.help < 1 ? 1.12 : EASE.pace) * (this.surgeT > 0 ? 1.25 : 1);
    if (T.features.some((f) => { const x = T.delta(f.s1, this.s); if (f.type !== 'drop' || x < -1 || x > 24) return false; lim = Math.max(lim, DROP.speed + 1.35 * f.h); return true; })) lim = Math.min(lim, 9); // the bigger the drop, the more speed it needs
    return clamp((this.v - lim) / EASE.span, 0, this.help < 1 ? .5 : 1);
  }
  /** The sheer drop just ahead, if this rider is on its bad side and too slow to clear it */
  slowDrop(reach = 16) {
    if (this.state !== 'ride') return null;
    return this.t.features.find((f) => { if (f.type !== 'drop' || this.d * f.safe > this.t.ramp) return false; const x = this.t.delta(f.s1, this.s); return x > -.45 && x < reach && this.v < DROP.speed; }) || null;
  }
  /** Coming up to the canyon without the speed to clear it, and not lined up for the ledge */
  tooSlow(reach = 24) { const T = this.t, f = T.canyon; if (!f || this.state !== 'ride') return null; const x = T.delta(f.s0 + f.up, this.s); return x > 0 && x < reach && Math.sqrt(this.v * this.v + 2 * Math.max(0, x - 6) * 2.4) < CANYON.need && this.d * f.safe < T.width(this.s) - CANYON.ledge ? f : null; }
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
    if (this.state !== 'ride') return; this.flat = 'chain'; this.chains++; this.strain = 0; this.state = 'run'; this.stateT = 0; this.mend = this.still = 0; this.action = null; this.pedalling = false; this.emit('chain');
  }
  drink() {
    if (this.light || this.action || this.state === 'crash') return;
    if (!this.sips) return this.emit('msg', { text: 'bottles are empty' });
    this.action = 'drink'; this.actionT = 0;
  }
  eat() {
    if (this.light || this.action || this.state === 'crash') return;
    if (!this.snacks) return this.emit('msg', { text: 'no snacks left' });
    this.action = 'eat'; this.actionT = 0;
  }
  /** About to come off: feet and elbows fly, and with some luck, fresh arms and not too much speed the rider rides it out. Returns true if they do. One save at a time. */
  fight(why, flip = false, worse = 0) {
    if (this.state !== 'ride' || this.grace > 0) return true;
    const fresh = this.bonked || this.tired ? .3 : .4 + .6 * this.stamina / 100, again = clamp((this.time - (this.savedT ?? -99)) / 9, 0, 1), odds = clamp((.26 + .4 * fresh) * again + .1 * this.help - .012 * Math.max(0, this.v - 8) - worse, 0, .85), roll = Math.sin(this.s * 12.9898 + this.time * 78.233) * 43758.5453;
    if (this.v < 1 || roll - Math.floor(roll) > odds) { this.crash(why, flip); return false; }
    this.savedT = this.time; this.saveT = 1.15; this.saveSide = Math.sign(this.vl || this.steer || this.body?.x || 1); this.saveOver = flip; this.grace = .55; this.balance = 34; this.loose = Math.min(this.loose, .62); this.v *= .84; this.vl *= .45; this.sprinting = false; this.twitch = 1; this.emit('save', { why }); return true;
  }
  crash(why, flip = false) {
    if (this.state !== 'ride' || this.grace > 0) return; this.flip = flip;
    this.state = 'crash'; this.stateT = 0; this.crashes++; this.action = null; this.balance = 0;
    this.fallSide = this.vl || this.steer ? Math.sign(this.vl || this.steer) : 1; this.emit('crash', { why });
  }
  /** Something cut the tyre. The air takes a moment to go: the bike turns soft and vague first, and only when the rim starts to bottom out does the rider know. */
  cut(wheel = 'front') { if (this.state !== 'ride' || this.limp || this.leak || this.finished) return; this.leak = { wheel, t: 0, T: LEAK.least + LEAK.more * this.rng() }; this.emit('cut', { wheel }); }
  /** how flat a tyre is, from 0 to 1 */
  sag(wheel) { return this.limp === wheel ? 1 : this.leak?.wheel === wheel ? smooth(this.leak.t / this.leak.T) * .75 : 0; }
  puncture(wheel = 'front') {
    if (this.state !== 'ride' || this.limp) return; this.leak = null; this.flat = wheel;
    if (this.t.course.kind === 'down') { this.limp = wheel; this.limpT = this.time; this.mend = this.still = 0; this.punctures++; this.action = null; this.unsettle(30); this.emit('puncture', { wheel, on: true }); return; } // no tech zones on a downhill: ride the rim, or stop and plug it
    this.state = 'run'; this.stateT = 0; this.mend = this.still = 0; this.punctures++; this.action = null; this.emit('puncture', { wheel });
  }
  /** how harsh rough ground feels right now: some rear ends stiffen under braking, others when pedalling */
  get rough() { const S = this.setup; return S.rough * (this.limp ? LIMP.rough : 1) * (this.braking ? S.brake : this.pedalling ? S.pedal : 1); }
  /** One key squeezes both brakes in a safe balance. With separate levers each comes on progressively, so a dab is gentle and a long squeeze is all it has. */
  _levers(dt, inp, contact) {
    const pull = (now, on) => (on && contact ? Math.min(1, Math.max(now, .25) + LEVER.pull * dt) : 0); this.levF = inp.brake && contact ? 1 : pull(this.levF, inp.brakeF); this.levR = inp.brake && contact ? 1 : pull(this.levR, inp.brakeR);
  }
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
  /** bunny hop, front wheel first and then the feet scoop the back up: over a root, a rock or a rut, or off a lip for more height. Tired legs barely leave the ground. */
  hop() {
    if (this.state !== 'ride' || this.air || this.airT > .06 || this.v < 1 || this.hopT > 0 || this.finished) return false;
    const k = this.tired || this.bonked || this.stamina < 6 ? .65 : 1; this.vy += HOP * k * Math.sqrt(MASS / this.setup.mass); if (this.ends) { this.ends[0].v += .5 * k; this.ends[1].v -= .4 * k; } if (this.body) this.body.vy += .9 * k; this.stamina = Math.max(0, this.stamina - 6); this.hopT = .55; this.emit('hop', { k }); return true;
  }
  /** The rider on the bike. Their weight is thrown about by braking, hits, slides, slopes and landings, and where it is decides how much each tyre grips and which way they go if it is too much. `before`: speeds at the start of the step. */
  _weight(dt, before, contact, down) {
    const [F, R] = this.ends || [{ n: 1 }, { n: 1 }], { a, b } = this.frame, LONG = a + b, T = this.t, S = this.setup, busy = !!this.action, fresh = (this.tired || this.bonked ? .62 : 1) * (.8 + .2 * this.stamina / 100);
    this.brace += ((this.pedalling ? this.sprinting ? .75 : .6 : 1) * fresh * (busy ? .45 : 1) * (1 - .6 * this.loose) - this.brace) * Math.min(1, 9 * dt); // off the pedals, elbows and knees bent: ready for anything
    const pull = contact ? G * Math.sin(this.pitch) * dt : 0, off = contact ? T.samp(T.camber, this.s) * .02 : 0, set = this.pedalling ? 0 : -.05 - .11 * down * (.4 + .6 * this.low); // gravity takes rider and bike alike, so only what the tyres do is felt; hips go back on a steep descent
    const q = sway(this, dt, { dv: this.v - before.v + pull, dvl: this.vl - before.vl, load: contact ? (F.n * b + R.n * a) / LONG : 0, x0: off, z0: set, arms: fresh * (busy ? .75 : 1) * (1 - .35 * this.loose) });
    if (contact && this.v > 2) { const lop = Math.abs(q.x) - .06; if (lop > 0) { this.yaw += Math.sign(q.x) * lop * 1.1 * dt; this.unsettle(lop * 95 * dt); } } // hanging off one side pulls the bike that way
    // the hold on the bars: hard hits and being stretched to the limit loosen it, a calm second or two brings it back
    const hit = Math.max(0, this.jolt - BODY.jolt) * BODY.tight * (1.5 - .6 * this.brace), far = Math.max(0, Math.abs(q.z - set) - .15) * 5 * dt; this.blow = (this.blow || 0) * (1 - Math.min(1, 7 * dt)) + hit * S.nerve; if (this.grace <= 0 && !this.finished) { this.loose = Math.max(this.loose, Math.min(this.loose + hit * S.nerve, Math.max(BODY.chatter, this.blow * 1.25))); this.loose += far * S.nerve; } /* endless chatter only ever loosens the grip a little: it takes one real blow to tear at it */ if (hit) q.vy += Math.min(2.2, this.jolt * .5);
    this.loose = clamp(this.loose - BODY.regrip * fresh * dt, 0, 1.2); if (this.loose < .25) this.hung = false;
    if (this.loose > .5 && !this.hung) { this.hung = true; this.emit('hang', { k: this.loose }); }
    if (this.loose > .4) { this.twitch = Math.max(this.twitch || 0, this.loose * .8); this.unsettle((this.loose - .4) * 26 * dt); }
    if (this.loose >= 1) { const front = q.z > set + .05; this.fight(front ? 'over the bars' : 'bucked off the bike', front); }
  }
  /** Pumping the waves: UP pressed as the bike comes over a crest pushes it down the far side and gives speed for free; let go on the way up, ready for the next. Holding it is just pedalling. */
  _pump(dt, press) {
    const fresh = press && !this.pressed, w = fresh && this.t.waveAt(this.s); this.pressed = press; this.surgeT = Math.max(0, (this.surgeT || 0) - dt);
    if (!w || this.state !== 'ride' || this.airT > .15 || this.action || this.v < 2) return; const id = w.f.s0 + w.i; if (this.pumped === id) return; this.pumped = id;
    const k = clamp(1.35 * (1 - Math.abs(w.q - PUMP.best) / PUMP.span), 0, 1), top = this.t.course.kind ? PUMP.top : PUMP.slow; if (k <= 0) return;
    this.v += PUMP.gain * k * (this.tired ? .6 : 1) * clamp((top - this.v) / 3, 0, 1); this.stamina = Math.max(0, this.stamina - PUMP.cost * k); this.surgeT = 2.5; if (this.body) this.body.vy = (this.body.vy || 0) - 1.1 * k; this.emit('surge', { k });
  }
  /** Airborne style: hold to throw the back wheel out and lay the bike over, let go to bring it home. It is up to the rider to let go in time. */
  _whip(dt, hold) {
    const on = hold && this.state === 'ride' && this.air; if (this.state !== 'ride') { this.whipA = this.whipV = 0; this.whipped = false; return; }
    if (on && !this.whipped) { const h = Math.max(0, this.y - this.t.ground(this.x, this.z, this.s)), left = (this.vy + Math.sqrt(Math.max(0, this.vy * this.vy + 2 * G * h))) / G; if (left > .28) { this.whipSide = Math.sign(Math.abs(this.steer) > .08 ? this.steer : 0) || (this.rng() < .5 ? -1 : 1); this.whipped = true; this.whipTop = 0; this.emit('whip'); } }
    const pull = this.air ? on ? 11 : 15 : 20; // the bike has weight: it swings out and comes back, it does not snap
    this.whipV = (this.whipV || 0) + (pull * pull * ((on && this.whipped ? this.whipSide : 0) - this.whipA) - 2 * pull * this.whipV || 0) * dt; this.whipA += this.whipV * dt; if (this.whipped) this.whipTop = Math.max(this.whipTop, Math.abs(this.whipA));
    if (!this.whipped && Math.abs(this.whipA) < .002) this.whipA = this.whipV = 0;
  }
  /** Balance is lost to mistakes, each judged on how bad it was: a slide, a grabbed front brake, a crooked or flat landing, a big rock taken square on. Rough ground by itself costs none, however long it goes on: it shakes the bike and slows it down. A downhill bike and an armoured rider shrug off nearly half. */
  unsettle(n) { if (this.grace <= 0) this.balance -= n * (this.action ? 1.7 : 1) * this.setup.nerve; }
  /** Put the rider back on the trail (R key, or straying too far). A tyre that is losing air keeps losing it. */
  reset() {
    if (this.evac) return;
    const p = this.t.at(this.s); this.x = p.x; this.z = p.z; this.yaw = p.th; this.v = this.vl = this.vy = this.w = this.slipF = this.tilt = 0; this.sliding = ''; this.airT = 0; settle(this); this.pitch = Math.atan(clamp(this._slope(Math.sin(p.th), Math.cos(p.th)), -.8, .8));
    this.y = this.gPrev = this.t.ground(p.x, p.z, this.s); this.balance = 100; this.grace = 1.5;
    if (this.state === 'crash') this.state = 'ride'; this.stage = null;
  }
  nearestZone() {
    let ahead = 1e9, back = 1e9;
    for (const z of this.t.zones) { ahead = Math.min(ahead, this.t.wrap(z.s0 + BAY - this.s)); back = Math.min(back, this.t.wrap(this.s - z.s1)); }
    return { ahead, back };
  }

  step(dt, inp, env) {
    if (!this.finished && !this.evac) this.time += dt;
    this.stateT += dt; this.grace -= dt; this.hopT = Math.max(0, (this.hopT || 0) - dt); this.bump *= 1 - 9 * dt; this.rootSlip -= dt; this.strain = Math.max(0, this.strain - CHAIN.fade * dt); this.pushing = this.state === 'ride' && !!inp.pedal && !this.air; this.shove = (this.shove || 0) * (1 - 5 * dt); this.twitch = (this.twitch || 0) * (1 - 4 * dt);
    this._whip(dt, !!inp.whip); this._pump(dt, !!inp.pedal);
    if (this.state !== 'ride') feelG(this, dt, G);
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
    if (!this.light) this.water -= (hard ? .27 + (this.sprinting ? .3 : 0) + clamp((this.hr - 140) / 50, 0, 1) * .12 : .1) * env.heat * env.heat * dt;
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
    const lap = this.t.run && this.laps < 99 ? +(this.dist >= this.t.run) : Math.floor(this.dist / this.t.L);
    if (lap > this.lap && !this.finished && !this.evac) {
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

  /** Down in a rut the walls steer the front wheel. A shallow angle only grinds along the wall and rocks the bike; it takes a firm turn, easiest at low speed, to climb out. */
  _rut(dt, env, off) {
    const T = this.t, m = off ? 0 : T.samp(T.rutM, this.s), k = m > .3 ? T.rutLines(this.s).findIndex((q) => Math.abs(this.d - q) < RUT.lip) : -1;
    if (k < 0) { if (this.rut && m > .3) { this.why = 'caught a rut'; this.unsettle((3 + this.v * 1.7) * (1 + .5 * env.wet)); this.v *= .97; this.emit('rut', { out: true }); } this.rut = null; this.rutT = 0; return; }
    if (!this.rut) { this.rut = { k }; this.emit('rut', {}); }
    const at = T.rutLines(this.s)[k], x = this.d - at, q = Math.sign(x) || 1, p = T.at(this.s), e = angDiff(this.yaw, p.th + Math.atan(T.rutLines(this.s + 1)[k] - at));
    this.yaw -= clamp(e, -.6, .6) * 5 * m * dt; 
    const bend = T.samp(T.k, this.s) * this.v / Math.max(.2, Math.min(this.v / 2.1, 8 / Math.max(this.v, 1))), fight = this.steer * bend > 0 ? Math.sign(this.steer) * Math.max(0, Math.abs(this.steer) - Math.abs(bend) * 1.3) : this.steer; // turning with a rutted corner is what the rut wants
    this.unsettle((Math.abs(fight) * this.v * RUTFIGHT) * (1 + env.wet * .5) * m * dt);
    if (Math.abs(x) < RUT.floor * .8 || q * e > .2 * (1 + .25 * env.wet)) return; // on the floor, or steep enough to climb the wall
    const slide = (Math.max(0, q * (this.v * Math.sin(e) + this.vl)) + .7 * m) * dt; this.x -= Math.cos(p.th) * q * slide; this.z += Math.sin(p.th) * q * slide; if (q * this.vl > 0) this.vl *= 1 - 6 * dt; // back down to the bottom
    if (fight * q > .15) { this.why = 'caught a rut'; this.rutT = (this.rutT || 0) + dt; this.bump = Math.max(this.bump, .12); if (this.rutT > .7 && !this.rutTold) { this.rutTold = true; this.emit('msg', { text: 'stuck in the rut: slow down and turn harder' }); } }
  }

  _ride(dt, inp, env) {
    if (this.leak && (this.leak.t += dt) >= this.leak.T) { this.puncture(this.leak.wheel); if (this.state !== 'ride') return; }
    const before = { v: this.v, vl: this.vl };
    const { a, b } = this.frame, LONG = a + b, onF = b / LONG, onR = a / LONG; // share of the weight on each wheel at rest
    const T = this.t, W = T.width(this.s), off = Math.abs(this.d) > W + .3, contact = !this.air;
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw), slope = clamp(this.ends && contact ? Math.tan(this.pitch) : this._slope(fx, fz), -.7, .7), [front, rear] = this.ends || [{ n: 1, N: G, gv: 0 }, { n: 1, N: G, gv: 0 }];
    const mud = T.samp(T.mudM, this.s) * (off ? 0 : 1) * (.25 + .75 * env.wet), rock = T.samp(T.rockM, this.s);
    const wood = !off && (T.samp(T.bridgeM, this.s) > .5 || T.deck(this.s) > .35); this.surface = off ? 'grass' : mud > .5 ? 'mud' : rock > .5 ? 'rock' : 'trail';
    let mu = (off ? 6.2 : 8.4) * lerp(1, wood ? .5 : rock > .5 ? .62 : T.course.kind === 'four' ? .86 : .72 /* a rolled 4-cross track drains */, env.wet) * (1 - .45 * mud);
    const line = off || wood ? .5 : packed(T, this.s, this.d); mu *= 1 + (TYRE.line * line - TYRE.loose * (1 - line)) * (1 - .6 * env.wet) * (off || wood || rock > .5 ? 0 : 1); // rain binds the loose stones
    if (mud > .2) mu *= 1 + .22 * mud * noise(this.s * .8, this.d * .8 + 40); // mud is patchy: some of it is just grease
    // Each tyre has its own grip, and only as much of it as the weight pressing it down right now: braking loads the front, climbing the rear, bumps and crests take it away.
    const S = this.setup, M = S.mass, limpF = this.limp === 'front', limpR = this.limp === 'rear', sagF = this.sag('front'), sagR = this.sag('rear'), muF = mu * gripOf(S.lead, env.wet, mud) * lerp(1, LIMP.grip, sagF), muR = mu * gripOf(S.drive, env.wet, mud) * lerp(1, LIMP.grip, sagR);
    let capF = muF * Math.pow(front.n, .85), capR = muR * Math.pow(rear.n, .85); const traction = M * Math.max(capR, muR * .2) * .56;

    // --- saddle: a dropper sinks out of the way on descents and rough ground; a fixed one keeps the rider high and forward
    const down = clamp((-slope - POST.from) / POST.span, 0, 1), rush = clamp((this.v - POST.calm) / 4, 0, 1); this.low += ((S.dropper && (this.air || (!this.pedalling && this.v > 3) || down > .15) ? 1 : 0) - this.low) * Math.min(1, 6 * dt);
    this.high = down * rush * (1 - this.low); // 0: in control. 1: perched over the front wheel on a fast descent
    if (this.high > .01) { capF *= 1 - .2 * this.high; this.unsettle(this.high * (POST.nerves + Math.abs(this.steer) * 16 + (this.braking ? 9 : 0)) * dt); }

    if (this.limp) { // the tyre rolls about under the rim: slow it can be nursed along, fast it gets away
      this.still = inp.pedal || this.v > .3 || this.air ? 0 : (this.still || 0) + dt; if (this.still > .35) { this.flat = this.limp; this.state = 'run'; this.stateT = 0; this.v = this.vl = 0; this.pedalling = this.sprinting = false; return; }
      const wild = Math.max(0, this.v - LIMP.calm); if (contact) { this.why = 'flat tyre slid away'; this.unsettle((wild * LIMP.wobble + Math.abs(this.steer) * this.v * (limpF ? 3 : 2)) * dt / this.setup.nerve); if (limpR) this.vl += noise(this.time * 1.7, 53) * (.8 + wild * .5) * dt; }
    }

    // --- pedals and gears
    const dev = GEARS[this.gear], cad = (this.v / dev) * 60;
    this.pedalling = !!inp.pedal && contact; this.braking = !!(inp.brake || inp.brakeF || inp.brakeR) && contact; this._levers(dt, inp, contact);
    this.sprinting = this.pedalling && !!inp.sprint && !this.tired && !this.bonked && this.stamina > 1;
    this.cadence = this.pedalling ? cad : 0; this.easing = this._ease(env, contact);
    let F = 0, useF = 0, useR = 0, tyre = 0; this.spinning = false; this.wheelspin *= 1 - 6 * dt;
    if (this.pedalling) {
      let P = POWER * S.power * (.6 + .4 * this.energy / 100) * (this.tired || this.bonked ? .5 : 1) * (this.sprinting ? 2 * S.sprint : 1) * (this.action ? .6 : 1);
      P = Math.max(P * (1 - .72 * this.parched), POWER * .19);
      F = Math.min((P * pedalShape(cad)) / Math.max(this.v, .025 * dev), 620);
      if (this.v > .8) F *= 1 - (this.sprinting ? .3 : .22) * Math.cos(this.crank * 2); // two pushes per turn, two dead spots
      if (this.gear < 4) F *= 1 + 1.4 * clamp(1 - this.v / 1.8, 0, 1); // standing on the pedals to get moving
      this.spinning = F > traction; useR = Math.min(F / traction, 1) * .6; if (this.spinning) { this.wheelspin = Math.min(5, this.wheelspin + (F / traction - 1) * 30 * dt); useR = .8; } if (this.spinning) F = traction + (F - traction) * (.35 + .5 * clamp(1 - this.v / 1.5, 0, 1)); // rear wheel slips, power is lost
      this.stamina -= (4.7 * Math.pow(clamp(cad / 88, .45, 1.5), 1.4) + // light gear, fast legs: the heart and lungs pay 
        (this.sprinting ? 13 : 0)) * dt;
      this.crank += (Math.min(cad, 150) / 60) * Math.PI * 2 * dt;
      if (this.sprinting) this.unsettle(3 * dt * (off ? 3 : 1));
    }
    F *= 1 - this.easing;
    // wedged against something too steep to ride: a foot down and a shove
    this.stuck = this.pedalling && this.v < .35 ? (this.stuck || 0) + dt : 0; if (this.stuck > 1.2) { this.stuck = .5; this.v = 1.9; this.yaw += clamp(angDiff(T.at(this.s).th, this.yaw), -.3, .3); }
    // --- longitudinal
    this._brakes(dt, env);
    if (contact) {
      const push = F, crr = off ? ROLL.grass : (wood ? ROLL.wood : rock > .5 ? ROLL.rock : ROLL.trail) * S.roll + ROLL.mud * mud + ROLL.wet * env.wet + LIMP.drag * Math.max(sagF, sagR), press = front.N * onF + rear.N * onR, q = smooth((this.v - 1.5) / 1.5), lie = (e) => clamp(e.gv / Math.max(this.v, 1.5), -.7, .7);
      // the ground pushes back at right angles to itself: climbing into a bump costs speed, pressing into its far side gives some back
      F -= lerp(M * G * slope / Math.hypot(1, slope), M * (front.N * onF * lie(front) + rear.N * onR * lie(rear)), q) + crr * M * lerp(G, press, q) * Math.min(this.v, 1);
      tyre = push; this.endo = 0; const held = this.airT > 0 ? 0 : 1; if (this.braking && !inp.brake) { // both tyres off the ground, even by a hair: the brakes only stop the wheels
        const bite = (1 - .65 * this.brakeWet) * (1 - this.fade), f = this.levF * bite, k = this.levR * bite, lock = smooth((this.levR - .7) / .3), b = M * (muF * onF * Math.min(front.n, 1.6) * f * LEVER.frontPower + muR * onR * Math.min(rear.n, 1.6) * k * lerp(1, LEVER.rearPower, lock)) * .75 * held; F -= b; tyre -= b; useF = LEVER.front * f * f; useR = Math.max(useR, lerp(.45, LEVER.rear, lock) * k);
        this.endo = smooth((f - .6) / .4) * clamp((-slope - .03) / .15, 0, 1) * clamp((this.v - 3) / 4, 0, 1) * (1 - .55 * this.levR) * (1 - .3 * this.low); if (this.endo > .05) { this.why = 'too much front brake'; this.unsettle(this.endo * LEVER.pitch * dt); } // grabbing only the front on a steep descent lifts the rear wheel
      } else if (inp.brake) { const bite = (1 - .65 * this.brakeWet) * (1 - this.fade), b = M * (muF * onF * Math.min(front.n, 1.6) + muR * onR * Math.min(rear.n, 1.6)) * .75 * bite * held; F -= b; tyre -= b; useF = .5 * bite; useR = .42 * bite; }
      if (this.easing && !this.braking) { const b = Math.min(this.easing * M * (EASE.brake + G * clamp(-slope, 0, .5)), M * (muF * onF + muR * onR) * .55 * (1 - .4 * this.brakeWet)) * held; F -= b; tyre -= b; useF = Math.max(useF, .22 * this.easing); useR = Math.max(useR, .22 * this.easing); } // light on the levers, so there is grip left to steer
      if (off && this.v > 7) this.unsettle((this.v - 7) * 7 * dt);
    }
    { const spent = contact && (this.braking || this.easing) ? Math.max(0, -tyre) * this.v : 0; this.heat = clamp((this.heat || 0) + (spent * DISC.gain - (this.heat || 0) * DISC.cool * (.3 + this.v / 8)) * dt, 0, 1); this.fade = DISC.weak * smooth((this.heat - DISC.fade) / (1 - DISC.fade)); if (this.fade > .08 && !this.cooked) { this.cooked = true; this.emit('msg', { text: 'brakes are overheating: let them cool' }); } else if (this.heat < .5) this.cooked = false; }
    this.crouch = lerp(this.crouch || 0, this.pedalling || this.braking || !contact ? 0 : smooth((this.v - DRAG.wake) / 5), Math.min(1, 3 * dt)); // coasting fast: chest down, elbows in
    F -= (this.sprinting ? DRAG.sprint : lerp(DRAG.sit, DRAG.tuck, this.crouch)) * (1 - this.draft) * this.v * this.v;
    this.v = Math.max(0, this.v + (F / (M + 2.6)) * dt); // the wheels have to be spun up as well as moved

    // --- steering: full lock always asks for a bit more than dry grip can give
    const want = (inp.left ? 1 : 0) - (inp.right ? 1 : 0), dizzy = this.parched, str = clamp((inp.steer ?? want) * (1 - .3 * dizzy) * (1 - .45 * this.loose) + noise(this.time * 3.1, 31) * .5 * Math.max(0, this.loose - .3) + noise(this.time * 1.1, 77) * .5 * dizzy * clamp(this.v / 3, 0, 1) + noise(this.time * 1.9, 41) * (sagF * .34 + sagR * .16) * clamp(this.v / 5, 0, 1), -1, 1); // dried out: slow hands and a wandering line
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
      const ask = Math.abs(w * this.v); const prop = Math.max(0, support), gone = (cap, k) => prop + (cap - prop) * k; capF = gone(capF, lerp(1, TYRE.slide, smooth((this.slipF - .8) / 1.4))); capR = gone(capR, lerp(1, TYRE.slide, smooth((Math.abs(this.vl) - .9) / 1.8)) * (this.levR > .9 && this.v > 2 ? lerp(1, TYRE.lock, smooth((this.levR - .9) / .1)) : 1)); const over = ask - Math.max(capF, .4); this.slipF = clamp(this.slipF + (over > 0 ? over : -12) * dt, 0, 3); if (over > 0) w *= Math.max(capF, .4) / ask;
      this.yaw += w * dt; const drift = this.vl; this.vl -= w * this.v * dt; this.v = Math.max(0, this.v + Math.min(0, w * drift) * dt); // a slide trades forward speed, it never adds any; the rear tyre now has to bend our momentum round
      if (this.spinning && this.v > 1) { const loose = clamp(1 - capR / 7, 0, 1); this.vl += noise(this.time * 2.3, 11) * 9 * loose * dt; this.unsettle(9 * loose * dt); } // a spinning wheel wanders sideways
      const scrub = (Math.max(capR, .4) + Math.max(0, Math.abs(this.vl) - .9) * 4) * dt; this.vl -= clamp(this.vl, -scrub, scrub); // the further it slides the harder it digs in
      const back = Math.abs(this.vl); if (back > .3) { const step = -Math.sign(this.vl) * Math.min(back - .3, 1.5) * .35 * dt; this.yaw += step; this.vl -= step * this.v; } // the tail steps out
      this.w = w; const slide = Math.max(back, this.slipF); this.sliding = slide < .3 ? '' : this.slipF > back ? 'front' : 'rear';
      if (slide > .35) { this.unsettle((slide - .35) * 34 * (this.light ? DOWN.slide : 1) * clamp(this.v / 8, .3, 1.1) * dt); /* slow slides can be caught with a foot */ this.v = Math.max(0, this.v - Math.min(slide, 2) * 1.2 * dt); }
      this._rut(dt, env, off);
      this.lean = lerp(this.lean, clamp(Math.atan((w * this.v) / G), -.95, .95) - (turn ? turn * Math.atan(bank) * -.15 : 0), Math.min(1, 14 * dt));
      this._obstacles(env); this._cradle(dt);
    } else {
      this.w = 0; this.slipF = 0; this.sliding = ''; this.tilt = this.lean; this.yaw += this.steer * .8 * dt; this.vl -= this.steer * .8 * this.v * dt;
      this.lean = lerp(this.lean, this.steer * .3, Math.min(1, 3 * dt)); this._cradle(dt);
    }
    if (this.state !== 'ride') return;
    // --- integrate; fx/fz use the updated heading
    const sx = Math.sin(this.yaw), sz = Math.cos(this.yaw);
    this.x += (sx * this.v + sz * this.vl) * dt; this.z += (sz * this.v - sx * this.vl) * dt;
    const was = this.d, p = T.project(this.x, this.z, this.s, 5), bob = this.pedalling ? Math.sin(this.crank * 2) * (this.sprinting ? 2.4 : .8) * S.bob : 0;
    const solid = [0, 0], wheel = (at, i) => { const x = this.x + sx * at, z = this.z + sz * at, g = T.ground(x, z, p.s, 3), top = Math.max(g, T.overRocks(x, z, this.yaw, p.s + at), T.overRoots(x, z, this.yaw, p.s + at)); solid[i] = top - g; return top; }, gF = wheel(this.frame.a, 0), gR = wheel(-this.frame.b, 1); // rocks and roots are solid: the tyre rolls over them
    const impact = chassis(this, gF, gR, dt, { travF: S.travF, travR: S.travR, tyre: tyre / M, bob, high: FRAME.high * (1 + .35 * down * (1 - 2 * this.low)), solid, brace: this.brace, shift: this.body?.z || 0 });
    { const [F, R] = this.ends; feelG(this, dt, F.N * onF + R.N * onR + this.jolt * .5 / dt, this.airT > 0 ? 0 : (this.w || 0) * this.v); }
    this._weight(dt, before, contact, down); if (this.state !== 'ride') return;
    if (this.thud > .8 && !impact && this.time - (this.landT ?? -9) > .4) { if (this.thud > 2.2) this.unsettle(Math.min(30, (this.thud - 2.2) * 14 * this.rough)); this.bump = Math.max(this.bump, Math.min(.6, this.thud * .12)); }
    // too slow over a sheer edge: the front wheel falls away and the rider goes with it
    if (this.grace <= 0) { const f = this.slowDrop(.05); if (f && T.delta(p.s, f.s1) > .12) { this.v = Math.max(this.v, 3.9); this.vl = -f.safe * 4.5; this.crash('over the bars', true); return; } }
    if (impact) {
      this.landT = this.time; this.bestAir = Math.max(this.bestAir, this.hang);
      this.emit('land', { impact, air: this.hang }); this.bump = Math.max(this.bump, impact * .12);
      if (this.whipped) { const off = Math.abs(this.whipA); if (off > .3) { this.why = 'landed sideways'; this.unsettle(off * 45); this.vl += this.whipA * 1.2; this.emit('msg', { text: 'landed sideways!' }); } else if (this.whipTop > .6) this.emit('msg', { text: 'whip!' }); this.whipped = false; }
      if (impact > LAND.from) this.unsettle((impact - LAND.from) * LAND.cost * (this.light ? DOWN.land : 1) * (.45 + .55 * this.rough) * (1.25 - .25 * this.low));
      const limit = 9 + 3 * this.help + (S.travF > .21 ? 1.5 : 0); // 200 mm of travel forgives more, and downhill help also soaks up the worst landings
      if (impact > limit) {
        this.fight('landed flat and hard', false, .15 + (impact - limit) * .3); if (this.state !== 'ride') { this.g = this.gPeak = 1 + EVAC.per * impact; this.gMax = Math.max(this.gMax, this.g); this.gT = 6; // no legs left to take it
          if (T.course.kind === 'down' && this.laps < 99 && impact > Math.max(EVAC.from, limit + EVAC.over)) { this.evac = true; this.emit('evac', { g: this.g }); } }
      }
      else if (impact > 4.6 && this.v < 4.2 && !T.inFeature('slab', this.s - 2) && !T.features.some((f) => f.type === 'drop' && p.d * f.safe > T.ramp - .3 && T.delta(p.s, f.s1) > 0 && T.delta(p.s, f.s1) < f.h * 5 + 2)) this.crash('over the bars'); // big drops need speed
    }
    if (T.canyon && !this.evac && T.over(this.s) != null && this.y < T.brink(this.s) - .9) { // below the rim: nothing happens until the floor or the far wall does
      const wall = (1 - T.over(this.s)) * T.canyon.top < CANYON.wall + 1.2; if (wall || !this.air || this.state === 'crash') {
        const hit = Math.max(impact, wall ? this.v : 0, 8); this.grace = 0; this.v = Math.min(this.v, 1.5); this.vl = 0; this.crash('fell into the canyon'); this.g = this.gPeak = 1 + EVAC.per * hit; this.gMax = Math.max(this.gMax, this.g); this.gT = 6; if (this.laps < 99) { this.evac = true; this.emit('evac', { g: this.g }); } return; }
    }
    const over = Math.abs(this.d) - W;
    if (over > .45 && T.samp(T.bridgeM, this.s) > .5) this.crash('off the boardwalk');
    else if (over > 2 && T.samp(T.edgeM, this.s) > .5 && Math.sign(this.d) === T.edge.side) this.crash('over the edge');
    const tree = (over > .2 || T.among(this.s)) && T.treeHit(this.x, this.z);
    if (tree) {
      const nx = this.x - tree.x, nz = this.z - tree.z, n = Math.hypot(nx, nz) || 1; this.x = tree.x + (nx / n) * ((tree.rad ?? .5) + .05); this.z = tree.z + (nz / n) * ((tree.rad ?? .5) + .05);
      this._strike(nx / n, nz / n, 'a ' + (tree.name || 'tree'), SOLID.hard, SOLID.give); if (this.state !== 'ride') return;
    }
    for (const f of T.fences || []) { // course netting: it stretches, slows the bike and throws it back
      const lim = W + SOLID.net; if (T.delta(this.s, f.s0) < 0 || T.delta(f.s1, this.s) < 0 || f.q * this.d < lim || f.q * was > lim + .5 || this.y - T.ground(this.x, this.z, this.s) > 1) continue;
      const th = T.at(this.s).th, cx = Math.cos(th), cz = -Math.sin(th), by = lim - f.q * this.d; this.x += cx * f.q * by; this.z += cz * f.q * by; this.d = f.q * lim; this._strike(-f.q * cx, -f.q * cz, 'the netting', SOLID.tear, SOLID.spring); if (this.state !== 'ride') return;
    }
    if (this.saveT > 0) this.saveT = Math.max(0, this.saveT - dt);
    this.balance = Math.min(100, this.balance + (this.air ? 0 : 19 * S.steady * (this.light ? DOWN.back : 1)) * dt);
    if (this.balance <= 0) { const ahead = this.body && this.body.z > .1 && this.v > 4; this.fight(ahead ? 'over the bars' : this.why || 'lost balance', ahead); } // which way they go depends on where their weight was
  }

  /** Into something that stays put. Only the speed straight at it counts: square on is a crash, a glancing blow turns the bike along it and rocks the rider. nx, nz: the way it pushes back */
  _strike(nx, nz, what, hard, give) {
    const sx = Math.sin(this.yaw), sz = Math.cos(this.yaw), vx = sx * this.v + sz * this.vl, vz = sz * this.v - sx * this.vl, into = -(vx * nx + vz * nz); if (into <= 0) return;
    const tx = nz, tz = -nx, along = vx * tx + vz * tz, slid = Math.sign(along) * Math.max(0, Math.abs(along) - into * SOLID.rub), x = tx * slid + nx * into * give, z = tz * slid + nz * into * give, fell = into > hard;
    if (!fell && Math.abs(slid) > .5) { const e = angDiff(Math.atan2(tx * Math.sign(slid), tz * Math.sign(slid)), this.yaw); this.yaw += clamp(e, -.5, .5) * .6; }
    if (fell) { this.grace = 0; this.crash('hit ' + what); } const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw); this.v = Math.max(0, x * fx + z * fz); this.vl = clamp(x * fz - z * fx, -2, 2); if (fell) return;
    if (into > .4 && this.time - (this.struck ?? -9) > .35) { const k = clamp(into / hard, .15, 1); this.struck = this.time; this.why = 'clipped ' + what; this.shove = Math.sign(this.vl || 1) * k; this.unsettle(6 + 40 * k); this.emit('clip', { k, what }); }
  }

  _obstacles(env) {
    const T = this.t, sx = Math.sin(this.yaw), sz = Math.cos(this.yaw), wx = this.x + sx * .7, wz = this.z + sz * .7; // front wheel
    this.why = this.sliding === 'front' ? 'front wheel washed out' : this.sliding === 'rear' ? 'rear wheel slid out' : 'lost balance';
    for (const r of T.near(T.rockB, this.s)) {
      const dx = r.x - wx, dz = r.z - wz; if (dx * dx + dz * dz > (r.r + .12) ** 2 || this.time - (this.hit.get(r) ?? -9) < 1) continue;
      this.hit.set(r, this.time);
      const side = dx * sz - dz * sx, direct = clamp(1 - Math.abs(side) / (r.r + .12), 0, 1), big = r.r / .5, sev = this.v * big * (.35 + .65 * direct);
      this.why = 'bounced off a rock'; this.emit('rock', { sev }); this.bump = Math.max(this.bump, Math.min(.5, sev * .05)); // the wheel really climbs it: the suspension and the slope do the rest
      if (this.grace <= 0) this.loose += Math.max(0, sev * (1.35 - .5 * this.brace) - 3.6) * .11 * this.setup.nerve; // a hard, square hit tears at the hands
      if (sev > ROCK.from) { this.unsettle((sev - ROCK.from) * ROCK.cost * (1.3 - .5 * this.brace) * this.rough * (1 + env.wet * .35)); } this.vl -= Math.sign(side) * (1 - direct) * big * Math.min(this.v, 6) * .22; // a glancing hit is shed to the side
      if (r.h > .2 && direct > .55 && this.v < 2.6) { this.v *= .15; this.vl -= Math.sign(side || 1) * .7; this.unsettle(9); } // too tall to roll up this slowly: it stops the wheel
      else { this.v *= 1 - .2 * direct * Math.min(big, 1); if (this.body) this.body.vz += this.v * direct * Math.min(1, r.h / .35) * .1; } // the front wheel hangs up for a moment and the body keeps going
      // A sharp edge cuts: even a moderate hit can do it. Tough casings and firm tyres help.
      if (r.sharp && direct > .2 && this.v > 2.2 && this.grace <= 0 && this.rng() < clamp(.22 + (this.v - 2.2) / 9, 0, .85) * FLATS * this.setup.puncture) return this.cut(this.rng() < this.setup.frontShare ? 'front' : 'rear');
      // Square, fast hits on real rocks pinch the tube. Glancing or slow ones never do.
      if (r.r > .28 && direct > .45 && this.v > 4.5 && this.grace <= 0 && this.rng() < clamp((this.v - 3.5) / 9, 0, .8) * direct * big * FLATS * this.setup.puncture) return this.cut(this.rng() < this.setup.frontShare ? 'front' : 'rear');
    }
    for (const r of T.near(T.rootB, this.s)) {
      const c = T.at(r.s), rel = this.d - r.d; if (Math.abs(rel) > r.len / 2) continue;
      const along = (wx - c.x) * Math.sin(c.th) + (wz - c.z) * Math.cos(c.th) - (T.rootAt(r, rel)[0] - r.s);
      if (Math.abs(along) > .16 || this.time - (this.hit.get(r) ?? -9) < 1.5) continue;
      const fat = clamp(T.rootLie(r, (rel + r.len / 2) / r.len, r.len).rad / .062, .2, 1.5); // worn thin on the race line, thick beside it
      this.hit.set(r, this.time); this.bump = Math.max(this.bump, (.1 + this.v * .02) * fat); this.v *= 1 - .016 * fat;
      const commit = Math.abs(this.steer) + (this.braking ? .9 : 0) + (this.sprinting ? .7 : 0); // anything but rolling straight
      const slick = 1 / gripOf(this.setup, 1, 0); // worn-smooth rubber has nothing to bite with
      this.unsettle(fat * slick * env.wet * this.v * (Math.max(0, commit - .3) * CARE + Math.max(0, this.v - 6.5) * .3) * 4.5); /* rolled straight they only rattle; brake, turn, sprint or come in far too fast on wet ones and the tyres let go */ this.emit('root', { wet: env.wet });
      if (env.wet > .35) { this.why = 'slipped on wet roots'; this.vl += -Math.sign(r.ang) * slick * env.wet * this.v * .009 * this.v * (1 + commit * 2) * fat; this.rootSlip = .16; }
    }
    this._rails(env, wx, wz);
  }
  /** The banks of a downhill hold on to a bike: drift up towards the rim and the slope turns it back along the trail, instead of being a ramp into the woods. */
  _cradle(dt) {
    const T = this.t, b = T.samp(T.berm, this.s); if (!T.fast || Math.abs(b) < .12 || this.airT > .45 || T.features.some((f) => ['jump', 'double', 'drop', 'slab'].includes(f.type) && this.s > f.s0 - 2 && this.s < f.s1 + 24)) return; const side = -Math.sign(b), W = T.width(this.s), u = side * this.d / W; if (this.airT > 0 && u > -.6) this.vy -= CRADLE.press * dt; if (u < CRADLE.from || u > 1.7) return; // arms and legs push the tyres down into the bank
    const w = smooth((u - CRADLE.from) / (1 - CRADLE.from)) * Math.min(1, Math.abs(b) * 1.6), e = angDiff(this.yaw, T.at(this.s).th), out = side * e;
    if (out > -.06) this.yaw -= side * Math.min(out + .06, 1) * Math.min(1, CRADLE.hold * w * dt); if (side * this.vl > 0) this.vl *= 1 - Math.min(1, CRADLE.hold * w * dt);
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
      const lie = Math.atan(T.railSlope(o, x)), rel = angDiff(this.yaw, T.at(q.s).th) - lie, flat = clamp(1 - Math.abs(rel) / RAIL.clean, 0, 1);
      const commit = 1 + (this.braking ? .7 : 0) + (this.sprinting ? .35 : 0), slick = clamp(1 / gripOf(this.setup.lead, env.wet, 0), .8, 1.6);
      const k = clamp(Math.sqrt(flat) * smooth((this.v - RAIL.from) / RAIL.span) * (RAIL.dry + RAIL.wet * env.wet) * slick * commit, 0, 1.3);
      this.bump = Math.max(this.bump, .12 + this.v * .02); this.emit('root', { wet: env.wet }); if (k < .04) continue;
      const away = Math.sign(off) || Math.sign(rel) || 1; this.railK = Math.min(1, k); this.railT = .18 + .22 * k; this.slipF = Math.max(this.slipF, 1.6 * k);
      this.yaw -= Math.sign(rel) * Math.min(Math.abs(rel), .16 * k); this.vl += away * k * 1.5; // turned along the root, then spat off its side
      this.why = 'front wheel slid on a root'; this.emit('rail', { k }); this.unsettle(k * (RAIL.cost + RAIL.spill * k)); if (this.state !== 'ride') return;
    }
  }

  _crash(dt) {
    const T = this.t, W = T.width(this.s), go = this.stage === 'run' || this.stage === 'jump'; this.pedalling = this.sprinting = this.braking = false; this.cadence = 0; this.lean *= 1 - 6 * dt; let there = true;
    if (!go) { // the bike slides to a stop on its own
      this.v = Math.max(0, this.v - (this.flip && this.stateT < .5 ? 1.5 : 9) * dt); this.vl *= 1 - 5 * dt; const sx = Math.sin(this.yaw), sz = Math.cos(this.yaw), solid = T.treeHit(this.x + sx * .5, this.z + sz * .5), side = this.flip ? this.vl : 0;
      if (!solid) { this.x += (sx * this.v + sz * side) * dt; this.z += (sz * this.v - sx * side) * dt; } this.pitch = lerp(this.pitch, 0, 4 * dt);
    } else { // pushed at a run towards a spot a little way up the trail, on the safe side if there is a drop
      const lip = T.features.find((f) => { const x = f.type === 'drop' ? T.delta(f.s1, this.s) : -9; return x > -1 && x < 9; }), side = lip ? lip.safe * Math.max(W * .72, T.fast ? 1.95 : 0) : clamp(this.d, -W * .5, W * .5), p = T.at(this.s + 2.6, side), a = Math.atan2(p.x - this.x, p.z - this.z);
      there = Math.abs(this.d) < W * .8 && (!lip || this.d * lip.safe > T.ramp + .1); this.vl = 0; this.v += clamp((there ? JOG.last : JOG.push) - this.v, -6 * dt, 7 * dt); this.yaw += clamp(angDiff(a, this.yaw), -5 * dt, 5 * dt); this.x += Math.sin(a) * this.v * dt; this.z += Math.cos(a) * this.v * dt; this.crank += this.v * 2.6 * dt;
      const tree = T.treeHit(this.x, this.z, .5); if (tree) { const nx = this.x - tree.x, nz = this.z - tree.z, n = Math.hypot(nx, nz) || 1, q = (tree.rad ?? .5) + .02; this.x = tree.x + nx / n * q + nz / n * dt * 2; this.z = tree.z + nz / n * q - nx / n * dt * 2; } // round it, not through it
      this.pitch = lerp(this.pitch, Math.atan(this._slope(Math.sin(this.yaw), Math.cos(this.yaw))), Math.min(1, 8 * dt));
    }
    vertical(this, T.ground(this.x, this.z, this.s), dt);
    if (this.stage === 'run' && this.stageT > 10) { this.reset(); this.emit('remount'); return; } // hopelessly wedged
    if (this.evac) { this.stage = 'tumble'; this.stageT += dt; return; } // staying down until the helicopter comes
    if (recover(this, dt, there)) { this.state = 'ride'; this.stateT = 0; this.balance = 100; this.grace = 1.6; this.vl = 0; this.steer = this.w = this.slipF = this.tilt = 0; this.sliding = ''; this.body = null; this.loose = 0; this.emit('remount'); }
  }
  /** Stand still with a broken bike and the rider sets about fixing it. Slower than a mechanic, but there is no running. Set off again and what is done so far stays done. */
  _mend(dt, inp) {
    this.still = inp.pedal || this.v > .3 ? 0 : (this.still || 0) + dt; const was = this.mending; this.mending = this.still > .35; if (!this.mending) return false;
    const all = mendTime(this), before = this.mend / all; if (!was) this.emit('mend', { wheel: this.flat, left: all - this.mend }); this.mend += dt; const k = this.mend / all; this.v = this.vl = 0; this.sprinting = this.pedalling = this.braking = false; this.cadence = 0; this.steer = 0; this.lean *= 1 - 6 * dt;
    vertical(this, this.t.ground(this.x, this.z, this.s), dt); if (k > .42 && k < .82 && Math.floor(k * all / .62) !== Math.floor(before * all / .62)) this.emit(this.flat === 'chain' ? 'link' : 'pump');
    if (k >= 1) { this.mending = false; this.mend = this.still = 0; this.gear = 3; this.balance = 100; if (this.flat !== 'chain') this.limp = null; this.emit('fixed', { wheel: this.flat, self: true }); this._remount(); }
    return true;
  }
  /** back on with a running jump */
  _remount() { this.state = 'crash'; this.stage = 'jump'; this.stateT = this.stageT = 0; this.flip = false; }
  _run(dt, inp, env) {
    if (this._mend(dt, inp)) return;
    if (this.limp && this.flat !== 'chain' && inp.pedal) { this.mending = false; this._remount(); return; } // enough of that: ride on as it is
    this.cadence = 0; this.pedalling = this.braking = false; this.sprinting = !!inp.sprint && !!inp.pedal && this.stamina > 1 && !this.tired && !this.bonked;
    const slope = this._slope(Math.sin(this.yaw), Math.cos(this.yaw)), max = inp.pedal ? (this.sprinting ? 5.8 : 4.3) * (this.tired || this.bonked ? .7 : 1) * (1 - clamp(slope, -.1, .4)) : 0;
    if (this.sprinting) this.stamina -= 12 * dt; else if (inp.pedal) this.stamina -= 2.5 * dt;
    this.v += clamp(max - this.v, -7 * dt, 5 * dt); if (inp.brake || inp.brakeF || inp.brakeR) this.v = Math.max(0, this.v - 8 * dt);
    const str = inp.steer ?? (inp.left ? 1 : 0) - (inp.right ? 1 : 0); this.steer = lerp(this.steer, str, 8 * dt); this.yaw += this.steer * 2.4 * dt;
    this.vl *= 1 - 8 * dt; this.lean = lerp(this.lean, 0, 6 * dt); this.pitch = lerp(this.pitch, Math.atan(slope), 8 * dt); this.crank += this.v * 1.7 * dt;
    this.x += Math.sin(this.yaw) * this.v * dt; this.z += Math.cos(this.yaw) * this.v * dt;
    const tree = this.t.treeHit(this.x, this.z, .6); if (tree) { const nx = this.x - tree.x, nz = this.z - tree.z, n = Math.hypot(nx, nz) || 1; const q = (tree.rad ?? .6) + .02; this.x = tree.x + nx / n * q; this.z = tree.z + nz / n * q; }
    vertical(this, this.t.ground(this.x, this.z, this.s), dt);
    const zone = this.t.zoneAt(this.s); if (zone && this.s >= zone.s0 + BAY && Math.abs(this.d) < this.t.width(this.s) + 4) { this.state = 'service'; this.mending = false; this.stateT = 0; this.v = 0; this.sprinting = false; this.emit('service'); }
  }
  _service(dt) {
    this.v = 0; this.steer = 0;
    vertical(this, this.t.ground(this.x, this.z, this.s), dt);
    if (this.stateT >= TIMES.service) { this.state = 'ride'; this.stateT = 0; this.gear = 3; this.balance = 100; this.grace = 1; if (this.flat !== 'chain') this.limp = null; this.emit('fixed', { wheel: this.flat }); }
  }
}

/** Two riders in the same space. A hard hit takes both down; a gentle one is a shoulder-to-shoulder scrap. */
// Riding side by side is not a fight: a shove needs somebody pushing in at least this fast (m/s, sideways).
export const CONTACT = { long: 1.4, wide: .78, hard: 3.2, both: 4.3, push: .6 }; // both: from this closing speed the rider who is hit goes down too
const SOLID = { hard: 3.4, give: .18, rub: .35, net: 1.4, tear: 5, spring: .35 }; // trees and netting: the speed straight at them that ends in a crash, how much of it comes back, how much they scrape off
// Wheels: two tyres meet when their axles are this close, and side by side when their middles are this near.
export const WHEEL = { reach: .87, wide: .1, hard: 3.2 };
/** The front wheel of `back` against the rear wheel of `front`. Running into it from behind buzzes the tyres; drifting across it from the side sweeps the front
 *  wheel away. The rider behind always gets the worst of it. Returns what happened: { k: 0..1, first, hard, side } or null. */
export function wheels(back, front, dt, calm = false) {
  const T = back.t, ds = T.delta(front.s, back.s), was = back.nose; back.buzz = Math.max(0, (back.buzz || 0) - dt / 2);
  const gone = () => { if (was?.of === front) back.nose = null; return null; };
  if (ds < .4 || ds > 2.8 || back.state !== 'ride' || front.state !== 'ride' || Math.abs(back.y - front.y - (ds > 1 ? T.surf(back.s, back.d) - T.surf(front.s, front.d) : 0)) > .45) return gone();
  const sx = Math.sin(front.yaw), sz = Math.cos(front.yaw), dx = front.x - sx * front.frame.b - back.x - Math.sin(back.yaw) * back.frame.a, dz = front.z - sz * front.frame.b - back.z - Math.cos(back.yaw) * back.frame.a;
  const lon = dx * sx + dz * sz, lat = dz * sx - dx * sz, prev = was?.of === front ? was : null, on = Math.abs(lon) < WHEEL.reach && Math.abs(lat) < WHEEL.wide; // lat > 0: my wheel is on the left of theirs
  const side = on ? (prev?.on ? prev.side : !!prev && Math.abs(prev.lon) < WHEEL.reach) : false, q = (prev?.on ? prev.q : Math.sign(prev?.lat || lat)) || 1; back.nose = { of: front, lon, lat, on, side, q }; if (!on) return null;
  const first = !prev?.on, closing = Math.max(0, back.v - front.v), drift = prev ? Math.abs(lat - prev.lat) / dt : 0, quiet = calm || back.grace > 0 || front.grace > 0 || back.peace > 0 || front.peace > 0;
  const move = (o, by) => { if (o.unsettle) { const th = T.at(o.s).th; o.x += Math.cos(th) * by; o.z -= Math.sin(th) * by; } else { const W = T.width(o.s) - .15; o.d = clamp(o.d + by, -W, W); } }; // by > 0: to the left
  if (side) { const gap = WHEEL.wide - q * lat; move(back, q * gap * .7); move(front, -q * gap * .3); } // tyres can't pass through each other
  else { if (first) front.v += Math.min(closing, 4) * .15; back.v = Math.min(back.v, Math.max(0, front.v - (WHEEL.reach - lon) * 2.5)); }
  if (quiet || (!first && back.buzz > 0)) return null;
  if (first && !side && closing > WHEEL.hard) { const p = Math.min(closing, 8); back.v = Math.max(0, back.v - p * .55); front.v += p * .3; return { k: 1, first, hard: true, both: closing > CONTACT.both, side, q }; } // the push goes into whoever is in front
  back.buzz = .22; const k = side ? clamp(.35 + Math.min(drift, 3) * .2, .35, .9) : clamp(closing / WHEEL.hard, first ? .12 : .05, 1);
  const hurt = (o, n) => (o.unsettle ? o.unsettle(n) : (o.balance -= n)), kick = (o, by) => { if (o.unsettle) o.vl += by; else o.knock = (o.knock || 0) + by; o.twitch = Math.max(o.twitch || 0, k); };
  hurt(back, side ? 16 + 34 * k : 6 + 44 * k); hurt(front, side ? 5 + 14 * k : 3 + 30 * k); kick(back, q * (side ? .5 + .7 * k : .8 * k)); kick(front, -q * (side ? .25 * k : .7 * k)); back.shove = q * k * .6; front.shove = -q * k * .5;
  return { k, first, hard: false, side, q };
}
/** Player and rival, whichever way round their wheels meet. */
function wheelTouch(me, r, dt) {
  const down = (q) => { r.state = 'crash'; r.stateT = 0; r.fallSide = q; r.balance = 100; r.sprinting = false; r.peace = TIMES.crash + 2.5; };
  for (const mine of [true, false]) {
    const w = mine ? wheels(me, r, dt) : wheels(r, me, dt); if (!w) continue; const q = mine ? w.q : -w.q;
    if (w.hard && !w.both) { // the one behind loses the front wheel; the one in front is shunted and has to hold on
      r.touching = true; if (mine) { me.crash(`tangled with ${r.name}`); me.fallSide = -q; r.balance -= 38; r.twitch = 1; if (r.balance <= 0) down(q); return true; }
      down(q); me.why = `${r.name} ran into your rear wheel`; me.shove = -q; me.vl -= q * .8; me.unsettle(38); me.emit('wheel', { k: 1, first: true, mine, side: w.side, name: r.name }); me.emit('msg', { text: `${r.name} goes down` }); return true;
    }
    if (w.hard) { me.crash(mine ? `tangled with ${r.name}` : `${r.name} ran into your rear wheel`); me.fallSide = -q; down(q); r.touching = true; return true; }
    me.why = mine ? `touched ${r.name}'s rear wheel` : `${r.name} clipped your rear wheel`; me.emit('wheel', { k: w.k, first: w.first, mine, side: w.side, name: r.name });
    if (r.balance <= 0) { down(-q); me.emit('msg', { text: `${r.name} goes down` }); }
  }
  return false;
}
export function contact(me, r, dt) {
  const T = me.t, ds = T.delta(r.s, me.s), dd = r.d - me.d, q = dd >= 0 ? 1 : -1;
  r.clash = Math.max(0, (r.clash ?? 0) - dt); if (wheelTouch(me, r, dt)) return;
  const near = me.state === 'ride' && Math.abs(ds) < CONTACT.long && Math.abs(dd) < CONTACT.wide && Math.abs(r.y - me.y) < .9;
  if (!near) { if (Math.abs(ds) > 2 || Math.abs(dd) > 1) r.touching = false; return; }
  const e = angDiff(me.yaw, T.at(me.s).th), side = me.v * Math.sin(e) + me.vl; // my speed towards the left of the trail
  const along = Math.abs(ds) > .6 ? Math.max(0, Math.sign(ds) * (me.v * Math.cos(e) - r.v)) : 0, across = Math.max(0, q * (side - (r.dv || 0)));
  const hit = Math.hypot(along, across * 1.3), fresh = !r.touching;
  if (hit > CONTACT.hard && !r.touching) { // only the first touch counts as a hit; leaning on each other does not
    if (me.grace > 0) { r.touching = true; return; }
    const down = r.state === 'crash', both = hit > CONTACT.both, mine = both || down || (along > across ? ds > 0 : false), theirs = !down && (both || !mine), push = Math.sign(ds) * Math.min(along, 8); // from behind: whoever ran in falls. From the side: whoever was hit does
    r.touching = true; me.v = Math.max(0, me.v - push * .5); if (!down) { r.v = Math.max(0, r.v + push * .3); r.knock = (r.knock || 0) + q * across * .5; } me.vl -= q * across * .4;
    if (mine) { me.crash(down ? `rode into ${r.name}` : `tangled with ${r.name}`); me.fallSide = -q; } else { me.why = `tangled with ${r.name}`; me.shove = -q; me.unsettle(34); me.emit('shoulder', { k: 1, name: r.name }); }
    if (theirs) { r.state = 'crash'; r.stateT = 0; r.fallSide = q; if (!mine) me.emit('msg', { text: `${r.name} goes down` }); } else if (!down) r.balance -= 34;
    return;
  }
  r.touching = true; if (r.state === 'crash') { if (fresh && me.v > 1.5) { me.bump = Math.max(me.bump, .25); me.v *= .8; me.why = `rode over ${r.name}`; me.unsettle(12 + 5 * me.v); me.emit('shoulder', { k: .5, name: r.name }); } me.v *= 1 - 2 * dt; return; } // over legs, wheels and handlebars
  // shoulders: they spring apart, whoever steers in pushes harder, and each shove rocks both riders
  const W = T.width(r.s), into = clamp(me.steer * q, 0, 1), p = T.at(me.s), give = 1 - Math.abs(dd) / CONTACT.wide;
  r.d = clamp(r.d + q * (1 + 2.2 * into) * (.3 + 2.4 * give) * dt, -W + .15, W - .15);
  const back = (1.5 - .7 * into) * (.3 + 2.4 * give) * dt; me.x -= Math.cos(p.th) * q * back; me.z += Math.sin(p.th) * q * back;
  if (ds > .5 && me.v > r.v) me.v = Math.max(r.v, me.v - 6 * dt);
  const press = Math.max(0, q * side) + Math.max(0, -q * (r.aim || 0)); if (r.clash > 0 || press < CONTACT.push) return;
  r.clash = 1; const k = clamp(.25 + press * .3, .35, 1);
  me.shove = -q * k; r.shove = q * k; me.unsettle(7 + 9 * k); r.balance -= 6 + 20 * into; me.vl -= q * (.2 * k + .35 * across); r.knock = (r.knock || 0) + q * .4 * across; /* what one loses sideways the other gains */ if (Math.abs(ds) < .45 && k > .55) { me.yaw -= q * .045 * k; me.v *= 1 - .04 * k; r.v *= 1 - .04 * k; } /* bar against bar */ me.emit('shoulder', { k, name: r.name });
  if (r.balance <= 0) { r.state = 'crash'; r.stateT = 0; r.fallSide = q; r.balance = 100; me.emit('msg', { text: `${r.name} goes down` }); }
}

/** Rivals among themselves: they lean on each other, trade shoulder bumps, and whoever is worn down goes over. Returns those who fell. */
export function rub(rivals, dt, calm = false) {
  const fell = [], drop = (r, q) => { r.state = 'crash'; r.stateT = 0; r.fallSide = q; r.balance = 100; r.sprinting = false; r.mark = null; r.peace = TIMES.crash + 2.5; fell.push(r); };
  for (const r of rivals) r.peace = Math.max(0, (r.peace || 0) - dt);
  for (let i = 1; i < rivals.length; i++) for (let j = 0; j < i; j++) {
    const a = rivals[i], b = rivals[j], ds = a.t.delta(b.s, a.s), dd = b.d - a.d; { // wheels first: they reach further than elbows
      const back0 = ds > 0 ? a : b, front0 = back0 === a ? b : a, w = wheels(back0, front0, dt, calm);
      if (w) { if (w.hard) { drop(back0, w.q); if (w.both || (front0.balance -= 38) <= 0) drop(front0, -w.q); continue; } if (back0.balance <= 0) drop(back0, w.q); if (front0.balance <= 0) drop(front0, -w.q); }
    } if (Math.abs(ds) > CONTACT.long || Math.abs(dd) > CONTACT.wide || Math.abs(a.y - b.y) > .9) continue;
    const q = dd > 0 || (dd === 0 && i > j) ? 1 : -1, back = ds > 0 ? a : b, front = back === a ? b : a, closing = back.v - front.v;
    if (a.state !== 'ride' || b.state !== 'ride') { const up = a.state === 'ride' ? a : b; if (up.state === 'ride') up.v = Math.max(2.2, up.v - 7 * dt); continue; } // picking a way round someone on the ground
    if (!calm && closing > CONTACT.hard && Math.abs(ds) > .6 && !a.peace && !b.peace) { const p = Math.min(closing, 8); back.v = Math.max(0, back.v - p * .5); front.v += p * .3; drop(back, back === a ? -q : q); if (closing > CONTACT.both || (front.balance -= 34) <= 0) drop(front, back === a ? q : -q); continue; }
    const give = 1 - Math.abs(dd) / CONTACT.wide, push = (2.5 + 9 * give) * dt; a.dv = (a.dv || 0) - q * push; b.dv = (b.dv || 0) + q * push;
    if (Math.abs(dd) < .4 && Math.abs(ds) > .3) back.v = Math.max(1.5, back.v - 3 * dt); // no room side by side: the one behind gives way
    if (calm || a.peace || b.peace || Math.abs(ds) > 1.1 || q * ((a.aim || 0) - (b.aim || 0)) < CONTACT.push) continue;
    a.fight = (a.fight ?? .3) - dt; if (a.fight > 0) continue; a.fight = .5 + a.rng() * .35;
    const k = .45 + .5 * a.rng(), w = a.rng(); a.shove = -q * k; b.shove = q * k; a.scrap = b.scrap = k; a.balance -= 11 + 16 * w; b.balance -= 11 + 16 * (1 - w); a.dv -= q * .35 * k; b.dv += q * .35 * k;
    const loser = a.balance < b.balance ? a : b; if (loser.balance <= 0) { const other = loser === a ? b : a; drop(loser, loser === a ? -q : q); if (other.balance < 12) drop(other, other === a ? -q : q); }
  }
  return fell;
}

/** Inputs that ride the course sensibly. Used by the tests, the menu demo and the cool-down after the finish. */
export function autopilot(r, env, pace = 1) {
  const T = r.t, look = 2.2 + r.v * .55, s = r.s + look;
  const lip = T.features.find((f) => { if (f.type !== 'drop' || r.v > DROP.speed + 1.2) return false; const x = T.delta(f.s1, r.s); return x > -4 && x < 13; }); // slow to a drop: take the roll-down
  const cn = T.canyon, gapIn = cn ? T.delta(cn.s0 + cn.up, r.s) : 99, near = gapIn < 26 && gapIn > -cn?.top - 2; if (near && gapIn > 11) r.ledge = env.wet > .25 || Math.sqrt(r.v * r.v + 2 * (gapIn - 6) * 2.4) < CANYON.need + .3; const ledge = near && r.ledge; // jump it or creep round: made up in time, then stuck to
  const target = T.at(s, ledge ? cn.safe * (T.width(s) - CANYON.ledge / 2 + .05) : lip ? lip.safe * (T.fast ? 1.9 : 1.35) : T.samp(T.rockM, s) > .1 || T.inFeature('rocks', s) || T.inFeature('roots', s) || T.among(s) ? T.line(s) : T.lane(s));
  const e = angDiff(Math.atan2(target.x - r.x, target.z - r.z), r.yaw), lim = Math.min(ledge ? 6 : 99, T.samp(T.vlim, r.s + r.v * .25) * (1 - .2 * env.wet) * pace);
  const cad = (r.v / GEARS[r.gear]) * 60; r._sh = (r._sh ?? 0) - 1;
  if (r._sh <= 0 && !(r.strain > .9)) { if (cad > 98) { r.shift(1); r._sh = 25; } else if (cad < 68) { r.shift(-1); r._sh = 25; } }
  const thirsty = r.water < 62 && r.sips, hungry = r.energy < 60 && r.snacks;
  if ((thirsty || hungry) && r.v < 9 && Math.abs(e) < .1 && !T.inFeature('rocks', r.s) && !T.inFeature('roots', r.s)) thirsty ? r.drink() : r.eat();
  return { steer: clamp(e * (2.2 + r.v * .28), -1, 1), pedal: r.v < lim - .2, brake: r.v > lim + .6, sprint: false };
}

/** A computer rider: follows the course by distance, using the same forces as the player. */
// Arms out at the line: only for the winner, and only with this many seconds in hand over whoever is behind, or nobody there at all. They look over a shoulder first. Second and third react once they are over it.
export const JOY = { gap: 2, before: 14, hold: { look: 1, win: 5.5, angry: 2.8, yes: 1.9 }, yes: .6 };
/** How a rider takes the finish. Sets r.mood ('look', 'win', 'angry' or 'yes') and r.joy (seconds since it began, 0 = hands on the bars). Purely for show: it never changes speed or steering.
 *  Returns the mood in the step it begins. */
export function celebrate(r, field, laps, dt) {
  if (r.t.run) return; // 4-cross and downhill: hands stay on the bars, the celebrating waits for the podium
  const over = (o) => o.finished || o.finishTime != null, done = over(r), left = r.t.goal(laps) - r.dist;
  if (r.joy > 0) { r.joy += dt; if (r.state !== 'ride' || r.joy > JOY.hold[r.mood]) { r.joy = 0; if (r.mood === 'look') r.looked = true; else r.joyDone = true; } return; }
  if (r.joyDone || r.state !== 'ride' || left > JOY.before + Math.max(r.v, 4) * JOY.hold.look || (left < -8 && !r.looked) || (!done && r.sprinting)) return; // still sprinting: wait for the line
  let ahead = 0, chase = Infinity, by = null; for (const o of field) if (o !== r) { if (o.dist > r.dist || (over(o) && !done)) ahead++; else if (r.dist - o.dist < chase) { chase = r.dist - o.dist; by = o; } }
  let mood = null; if (ahead === 0) { if (!r.looked) { mood = 'look'; r.lookSide = by && by.d < r.d ? -1 : 1; } else if (left <= JOY.before && chase / Math.max(r.v, 4) >= JOY.gap) mood = 'win'; }
  else if (!done) return; else if (ahead === 1) mood = 'angry'; else { r.joyDone = true; if (ahead === 2 && (r.rng || Math.random)() < JOY.yes) mood = 'yes'; }
  if (mood) { r.mood = mood; r.joy = dt; r.joyDone = false; } return mood;
}

export class Rival {
  /** Rivals run on the same idea as the player: a reserve that empties, and stamina that can't exceed it. `eager` ones burn it early, patient ones save it for the last lap. */
  _legs(dt, env, laps, time = 99) {
    const T = this.t, left = T.goal(laps) - this.dist, done = this.finishTime != null, last = laps > 1 && left < T.L, zone = T.zoneAt(this.s);
    const key = zone && Math.floor(this.dist / T.L) + ':' + zone.s0; if (key && key !== this.fed) { this.fed = key; this.energy = Math.min(100, this.energy + 16); }
    // the longer sprint belongs to whoever has the most left
    const launch = time < this.punch * (6 + 7 * this.eager); // everyone wants the front before the trail narrows; the eager keep at it longest
    this.sprinting = !done && !this.tired && this.pedalling && (launch || this.dig > 8 && this.stamina > 22 || left < 90 + this.energy * 2.6) && this.stamina > 1;
    const effort = this.effort = done ? .55 : last ? 1.07 : .93 + this.eager * .16 - (this.energy < 30 ? .1 : 0);
    if (this.pedalling) this.energy -= (.31 * effort ** 4 * (this.saving ? .8 : 1) + (this.sprinting ? .5 : 0)) * (env.heat ?? 1) * dt; this.energy = clamp(this.energy, 12, 100); // always enough left for one last dig
    this.stamina = clamp(this.stamina + (this.sprinting ? -5.5 : 3.5 * T.air) * dt, 0, this.energy);
    if (this.stamina <= 1) this.tired = true; else if (this.stamina > Math.min(25, this.energy * .8)) this.tired = false;
    return effort * (.66 + .34 * this.energy / 100) * (this.tired ? .72 : 1) * (this.sprinting ? 1.5 : 1);
  }
  /** A cross-country race is ridden against each other, not the clock: sit in the line and save the legs, then go on a climb in the second half and see who can follow. */
  _tactics(dt, others, laps, time) {
    const T = this.t, goal = T.goal(laps); this.wait = Math.max(0, (this.wait || 0) - dt); this.dig = Math.max(0, (this.dig || 0) - dt); this.pace = this.dig ? 1.1 : 1; this.patient = false;
    if (T.course.kind || T.course.tips || laps > 9 || time < 20 || others.length < 3 || this.finishTime != null) return;
    const done = this.dist / goal; let near = 99, front = null, back = 99, led = 99; for (const o of others) { if (o === this || o.state === 'crash') continue; const g = o.dist - this.dist; if (g > 0 && g < near) { near = g; front = o; } else if (g <= 0 && -g < back) back = -g; if (g > 0) led = Math.min(led, g); }
    const rival = front && front.skill != null;
    if (done < .52) { if (rival && near < 14 && front.skill > this.skill - .1 && !front.tired) { this.patient = true; if (near < 7) this.saving = true; } if (near < 60 && near > 4) this.pace = 1.07; else if (led > 60 && back < 40) this.pace = .95; } /* nobody wants to pull the others round: the front eases, the gaps close */
    if (near > 7 || !this.patient) this.saving = false;
    if (done > .5 && done < .93 && !this.wait && !this.tired && this.energy > 38 && this.state === 'ride') {
      const climb = (T.surf(this.s + 14, 0) - T.surf(this.s, 0)) / 14, gone = front && rival && front.dig > 5 && near < 12;
      if (gone && this.energy > front.energy - 14) { this.dig = 11 + this.energy * .06; this.wait = 30; } /* goes with the attack */
      else if (climb > .05 && (near < 12 || back < 12) && this.rng() < dt * .12 * (this.energy / 60)) { this.dig = 13 + this.energy * .09; this.wait = 42; this.news = 'attacks'; } }
  }
  constructor(track, { s, d, skill, name, color, punch = 0, rng = Math.random }) { // punch: how hard they go for the front at the start, 0 to 1
    this.t = track; this.frame = FRAMES[RIDES[track.course.kind]] || FRAME; this.rng = rng; Object.assign(this, { s: track.wrap(s), dist: s, d, lane: d * .45, home: d * .45, skill, punch, name, color, v: 0, vl: 0, vy: 0, airT: 0, air: false, crank: rng() * 6, state: 'ride', stateT: 0, lean: 0, pitch: 0, steer: 0, bump: 0, balance: 100, fallSide: 1, phase: rng() * 9, pedalling: false, sprinting: false, action: null, finishTime: null, rolled: null, energy: 100, stamina: 100, tired: false, fed: '', eager: rng(), hr: 150, cadence: 0, brakeWet: 0, squeal: 0, surface: 'trail', braking: false, bonked: false, grace: 0, time: 0 });
    const p = track.at(s, d); this.x = p.x; this.z = p.z; this.yaw = p.th; this.y = this.gPrev = track.surf(this.s, d); this.pitch = Math.atan((track.surf(this.s + .5, d) - track.surf(this.s - .5, d)));
  }
  /** Look up the trail: brake in good time for anyone in the way, on the ground or slowing, and hold back while two others are wrestling. */
  _yield(others, dt) {
    if (this.air || this.state !== 'ride') return; const T = this.t; let safe = 99;
    for (const o of others) { if (o === this) continue; const gap = T.delta(o.s, this.s), closing = this.v - o.v; if (gap < .6 || gap > 26 || closing < .4) continue;
      const t = Math.min(1.2, gap / closing), off = Math.abs(o.d + (o.dv || 0) * t * .5 - this.d - (this.dv || 0) * t * .5); if (off > .92) continue;
      const down = o.state === 'crash', room = Math.max(0, gap - (down ? 1.9 : 2.95)); safe = Math.min(safe, Math.sqrt((down ? 2.4 : Math.max(o.v, 1.5)) ** 2 + 2 * 4.2 * room));
    }
    if (this.v > safe) { this.v = Math.max(safe, this.v - 7.5 * dt); this.wary = .3; } else this.wary = Math.max(0, (this.wary || 0) - dt);
  }
  /** Pick a side to pass a slower rider on and stick with it. No room on either side: follow. */
  /** Riding next to someone: leave them elbow room instead of leaning on them. */
  _room(want, others) { for (const o of others) { if (o === this || o === this.mark || o.state !== 'ride' || Math.abs(this.t.delta(o.s, this.s)) > 1.3) continue; const off = this.d - o.d, q = Math.sign(off) || 1; if (Math.abs(off) < 1.3 && q * (want - o.d) < .92) want = o.d + q * .92; }
    for (const o of others) { if (o === this || o.state !== 'ride') continue; const g = Math.abs(this.t.delta(o.s, this.s)); if (g < 1.3 || g > 2.95) continue; const off = this.d - o.d, q = Math.sign(off) || 1; if (Math.abs(off) > .12 && q * (want - o.d) < .36) want = o.d + q * .36; } // wheels overlap: never drift across them
    const W = this.t.width(this.s) - .3; return clamp(want, -W, W); }
  _pass(others, dt) {
    const T = this.t, W = T.width(this.s) - .35; this.lane = this.home; this.markT = (this.markT || 0) - dt; let block = null, near = 99;
    for (const o of others) { if (o === this) continue; const gap = T.delta(o.s, this.s), off = Math.abs(o.d - this.d); if (gap <= 0 || off > 1.05) continue;
      if (gap < Math.min(near, 5 + Math.max(0, this.v - o.v) * 1.7) && o.v < this.v + .3) { near = gap; block = o; }
      const shy = this.balance < 80 ? .5 : 0; if (gap < 2.95 + shy + Math.max(0, this.v - o.v) * .5 && off < .4 && o.v > 1 && this.v > o.v - 1.2) this.v = Math.max(gap < 2.8 + shy ? o.v - (gap < 2.65 ? 1.2 : .5) : o.v, this.v - 9 * dt); // on their wheel, but not touching it
    }
    if (this.mark) { const g = T.delta(this.mark.s, this.s); if (g < -1.6 || g > 7 || (this.markT <= 0 && this.mark !== block)) this.mark = null; }
    if (this.patient && block && block.state === 'ride' && !this.mark && block.v > 1.5) block = null; // happy where they are, on the wheel
    if (block && (!this.mark || (this.mark !== block && this.markT <= 0))) {
      const left = W - block.d, right = W + block.d, off = this.d - block.d, q = left < .95 ? -1 : right < .95 ? 1 : Math.abs(off) > .2 ? Math.sign(off) : left > right ? 1 : -1;
      if (Math.max(left, right) >= .95) { this.mark = block; this.side = q; this.markT = 1.5; }
    }
    if (this.mark) this.lane = this.mark.d + this.side * 1.1;
    this._yield(others, dt);
  }
  step(dt, env, time, laps, others) {
    const T = this.t, v0 = this.v, dv0 = this.dv || 0; this.shove = (this.shove || 0) * (1 - 5 * dt); this.twitch = (this.twitch || 0) * (1 - 4 * dt); this.balance = Math.min(100, this.balance + 9 * dt); this.stateT += dt; this.bump *= 1 - 9 * dt;
    if (this.state === 'crash') { const up = recover(this, dt), go = this.stage === 'run' || this.stage === 'jump'; this.v = go ? Math.min(JOG.last, this.v + 5 * dt) : up ? this.v : Math.max(0, this.v - 8 * dt); if (go) this.crank += this.v * 2.6 * dt; if (up) this.state = 'ride'; }
    else {
      this._tactics(dt, others, laps, time); const slope = (T.surf(this.s + .6, this.d) - T.surf(this.s - .6, this.d)) / 1.2, lim = T.samp(T.vlim, this.s + this.v * .3) * (1 - .2 * env.wet) * (.9 + this.skill * .1) * (this.sprinting ? 1.05 : 1);
      const push = this.v < lim && !this.air; this.pedalling = push && slope > -.12 && !(this.wary > 0);
      const P = POWER * this.skill * this.pace * this._legs(dt, env, laps, time) * (1 + .07 * Math.sin(time * .13 + this.phase)) * (time < 6 ? (this.sprinting ? 1.28 : 1.35) : 1);
      let F = push && !(this.wary > 0) ? Math.min(P / Math.max(this.v, 1), 260) : this.v > lim + .4 && !(this.airT > 0) ? -MASS * 5 : 0;
      if (this.air) F = 0; else F -= MASS * G * clamp(slope, -.6, .6) + .02 * MASS * G + T.samp(T.mudM, this.s) * env.wet * 45;
      this.v = Math.max(.6, this.v + ((F - .27 * (1 - shelter(this, others)) * this.v * this.v) / (MASS + 2.6)) * dt);
      const tricky = T.inFeature('rocks', this.s) || T.inFeature('roots', this.s), key = tricky && tricky.label + Math.floor(this.dist / T.L);
      if (key && key !== this.rolled) { this.rolled = key; if (this.rng() < (.004 + .012 * env.wet) * (1.9 - this.skill) * (this.tired ? 2 : 1) * (this.mark ? 1.5 : 1)) { this.state = 'crash'; this.stateT = 0; this.sprinting = false; this.fallSide = this.rng() < .5 ? -1 : 1; } else if (!T.course.kind && time > 20 && this.rng() < (this.tired ? .14 : this.dig ? .08 : .02) * (1.9 - this.skill)) { this.v *= .62; this.bump = .5; this.news = 'makes a mistake'; } } /* a foot down, a wrong line: a second or two gone */
      if (this.pedalling) this.crank += (this.sprinting ? 12 : this.tired ? 7 : 9.2) * dt;
    }
    this.braking = this.state === 'ride' && !this.air && !this.pedalling && this.v > 2 && this.v > T.samp(T.vlim, this.s + this.v * .3) * (.9 + this.skill * .1); this.cadence = this.pedalling ? (this.sprinting ? 115 : this.tired ? 67 : 88) : 0; this.surface = T.samp(T.rockM, this.s) > .5 ? 'rock' : T.samp(T.mudM, this.s) * env.wet > .5 ? 'mud' : 'trail';
    this._pass(others, dt);
    const W = T.width(this.s); let want = clamp((T.inFeature('rocks', this.s + 3) || T.inFeature('roots', this.s + 3)) && !this.mark ? T.line(this.s) + this.home * .25 : this.lane, -W + .4, W - .4);
    if (T.canyon && (T.over(this.s) != null || T.over(this.s + 14) != null)) want = T.canyon.safe * (W - CANYON.ledge / 2);
    if (T.among(this.s + 3)) { // through the trees: the clean line, a little to one side of it, and never at a trunk
      want = T.line(this.s + 3) + clamp(this.home * .3 + (this.mark ? this.side * .3 : 0), -.45, .45); }
    const free = want; want = this._room(want, others); const lim = want === free ? 1.4 : .6; // making room is unhurried: whoever is leaned on still feels it
    const aim = this.aim = clamp((want - this.d) * 1.6, -lim, lim) * Math.min(1, this.v / 3); this.dv = (this.dv || 0) + clamp((aim - (this.dv || 0)) * 8, -6, 6) * dt; { const k = (this.knock || 0) * Math.min(1, 9 * dt); this.dv += k; this.knock = (this.knock || 0) - k; } // a bike can't change direction in an instant, not even when knocked
    this.d += this.dv * dt; if (Math.abs(this.d) > W - .15) { this.d = clamp(this.d, -W + .15, W - .15); this.dv = 0; } const dd = this.dv;
    this.s = T.wrap(this.s + this.v * dt); this.dist += this.v * dt;
    if (T.run && this.finishTime != null && this.dist > T.run + 20 + Math.abs(this.home) * 6) { this.v = Math.max(0, this.v - 5 * dt); this.pedalling = false; this.cadence = 0; } // nowhere to go at the bottom of the hill
    if (this.finishTime == null && this.dist >= T.goal(laps)) this.finishTime = time;
    const p = T.at(this.s, this.d); this.x = p.x; this.z = p.z; this.yaw = p.th + Math.atan2(dd, Math.max(this.v, 2));
    const wheel = (at) => { const x = this.x + Math.sin(this.yaw) * at, z = this.z + Math.cos(this.yaw) * at; return Math.max(T.surf(this.s + at, this.d), T.overRocks(x, z, this.yaw, this.s + at), T.overRoots(x, z, this.yaw, this.s + at)); }, bits = [this.frame.a, -this.frame.b].map((at) => T.surf(this.s + at, this.d)), tops = [wheel(this.frame.a), wheel(-this.frame.b)], imp = chassis(this, ...tops, dt, { solid: [tops[0] - bits[0], tops[1] - bits[1]], brace: .85 });
    if (this.state === 'ride') sway(this, dt, { dv: this.v - v0 + (this.air ? 0 : G * Math.sin(this.pitch) * dt), dvl: dd - dv0, load: this.air ? 0 : (this.ends[0].n + this.ends[1].n) / 2, z0: this.pedalling ? 0 : -.1 }); else this.body = null; if (imp > 2) this.bump = Math.min(.6, imp * .1);
    this.lean = lerp(this.lean, clamp(Math.atan(this.v * this.v * T.samp(T.k, this.s) / G), -.9, .9), Math.min(1, 6 * dt)); this.steer = this.lean; this.w = this.v * T.samp(T.k, this.s);
  }
}
