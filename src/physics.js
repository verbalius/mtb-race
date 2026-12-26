// Rider simulation. No rendering, no DOM: the tests drive it directly.
import { clamp, lerp, smooth, noise, angDiff, RUT, CANYON } from './track.js';
import { GROUND, RUBBER, blend, grip, slipFor, spin } from './rubber.js';
import { LINKS, rate, spring } from './linkage.js';
import { makeSetup, gripOf, GEO, BUILDS } from './setup.js';

export const DT = 1 / 120;
const G = 9.81,
  MASS = 82,
  POWER = 600,
  HOP = 2.35; // HOP: m/s off the ground, a good racer's bunny hop: about 28 cm, less on a long heavy bike
const STOCK = makeSetup({}); // the tyres everyone else rides on
const COGS = [52, 45, 39, 34, 30, 26, 23, 20, 17, 14, 12, 10];
export const GEARS = COGS.map((c) => (32 / c) * 2.3 * 1.15); // metres per crank turn
/** The downhill bike carries six close-spaced gears on a bigger chainring: nothing for climbing, and less to rattle. */
export const DH_GEARS = [26, 22, 19, 16, 13, 11].map((c) => (34 / c) * 2.3 * 1.15);
export const gearsOf = (r) => (r.setup?.bike === 'dh' ? DH_GEARS : GEARS);
/** the start of an enduro stage in automatic gears: which gear, and for how long at most (s) it is kept */
export const LAUNCH = { gear: 9, keep: 5 };
/** a gear to set off in */
export const firstGear = (r) => (gearsOf(r).length > 6 ? 3 : 0);
const DOWN = { slide: 0.5, land: 0.6, back: 1.4, legs: 1.5, trunk: 2.5, bog: 9, pad: 1.5 }; // downhill racers slide and land hard all day: how much less that shakes them than a cross-country rider, how much quicker they are settled again, how much harder (m/s) a landing or a trunk has to be to end in a fall (`pad`: that much more through a crash pad); and how hard (m/s²) the bog beside a boulder holds the wheels
/** Raw ground eats speed: above `free` m/s every hole takes some back (`eat`). Before a chute it is churned up by everyone's brakes for `run` metres, and starts to bite at `soft`. Not near a gap that needs the speed */
export const CHURN = { free: 13, eat: 0.11, soft: 11, run: 45 };
const FLATS = 0.6; // how easily rocks cut a tyre, over and above what the tyre and its pressure do
export const BAY = 6; // the mechanic works this far into a zone, clear of the bottle hand-ups
// Heart: spinning fast, sprinting and climbing push it up. Hold it in the red too long and the rider bonks.
export const HEART = { red: 174, max: 194, limit: 6, clear: 145 };
/** What riding costs. `pedal`, `sprint`: stamina a second, at a brisk cadence and on top of it when sprinting; `back`: how fast it returns; `burn`, `dig`: the same two for the energy reserve */
export const LEGS = { pedal: 3.6, sprint: 8.5, back: 6, burn: 0.18, dig: 0.48 };
// Water only goes down, faster when working and in the heat. Below `dry` the rider weakens; at zero there is almost nothing left.
export const WATER = { sip: 34, dry: 25 };
// Shifts under load on a climb add up and fade by `fade` a second: three quick ones are noisy, more are a gamble.
export const CHAIN = { grade: 0.06, fade: 2, warn: 1.5, limit: 2.2 };
// Drops: how far to the safe side the roll-down starts, and the least speed (m/s) that clears the sheer edge.
// Downhill help: from this gradient, at this share of a sensible racing speed, fully on this far (m/s) above it, slowing by this much (m/s2).
export const EASE = { grade: 0.035, pace: 0.96, span: 1.2, brake: 4.6 };
// Brakes: how fast a lever comes on (per second) and what a fully squeezed one can hold (m/s2). That is set by the brake, not the ground: more than a wet or lightly loaded tyre can take, and then the wheel locks. `safe`: with one key for both, how much of the grip the rider dares to use.
export const LEVER = { pull: 3.2, front: 6.6, rear: 4.2, pitch: 60, safe: 0.8 };
/** Tyres: grip rises to a peak and drops once the rubber is really sliding (`slide` of it is left). The worn line is packed hard, the edges are covered in loose stones. */
/** a flat or heavy landing: how hard it has to be (m/s into the ground) before it takes balance, and what each step beyond that takes. RUTFIGHT: steering against the wall of a rut */
export const LAND = { from: 3, cost: 13 },
  RUTFIGHT = 12,
  CARE = 1.5; // CARE: price of braking, turning or sprinting on wet roots
export const ROCK = { from: 4.6, cost: 8 }; // how hard a rock has to be hit before it counts as a mistake, and what each step beyond that takes
export const TYRE = { line: 0.05, loose: 0.07 };
/** Air: `sit` pedalling upright, `tuck` coasting fast with the elbows in, `sprint` out of the saddle. Rolling: what each surface takes, as a share of the weight on it. */
export const DRAG = { sit: 0.27, tuck: 0.215, sprint: 0.3, wake: 7 },
  ROLL = { trail: 0.02, rock: 0.026, wood: 0.012, mud: 0.07, grass: 0.085, wet: 0.004 };
/** Brakes turn speed into heat. Discs shed it in the wind; cooked ones (`fade` onwards) bite less until they cool, and the harder squeeze they need tires the rider (`arms`, stamina a second). Held on without a break the pads get no air: up to `drag` more heat, from `held` seconds on. */
export const DISC = { fade: 0.6, weak: 0.4, gain: 1.85e-5, cool: 0.035, drag: 0.6, held: 1.2, arms: 15 };
/** how well packed the ground is here: 1 on the worn line, 0 out in the loose */
export const packed = (T, s, d) =>
  Math.max(
    Math.exp(-(((d - 0.5 * noise(s / 17, 3)) / (0.5 * T.width(s))) ** 2)),
    smooth(Math.abs(T.samp(T.berm, s)) * 4),
  ); // a berm is beaten hard all the way up
export const DROP = { ramp: 0.68, speed: 4.3 };
/** Any root: `dry` and `wet` are how squarely (sine of the angle between tyre and root) it has to be met to roll over it. Flatter than that the front tyre slides along the bark, `time` seconds at most, shoved sideways (`push`, m/s²) and turned (`turn`, rad/s), and it costs balance (`cost` a second) until it comes off the root. `square`: what the slick bark takes from a careless rider even then. */
export const BARK = { dry: 0.42, wet: 0.8, full: 0.3, time: 0.42, push: 7, turn: 0.9, cost: 150, square: 0.9 };
// Long roots: crossing at more than `clean` radians is safe; below that the slide grows with speed, water and braking.
export const RAIL = { clean: 0.38, from: 2.2, span: 5.5, dry: 0.4, wet: 0.45, cost: 66, spill: 50 };
// Saddle height on descents: steeper than `from` the rider needs to get low; above `calm` m/s being perched up there gets frightening.
export const POST = { from: 0.05, span: 0.13, calm: 5.5, nerves: 40 };
// Getting going again after a fall: lie there, get up, fetch the bike, run it back to the trail, jump on.
export const FALL = { tumble: 1.5, rise: 0.7, fetch: 0.6, run: 0.7, jump: 0.75 },
  JOG = { back: 4, push: 4.2, last: 3.2 }; // JOG, m/s: running to the bike, running it back to the trail, and the last steps before jumping on
/** how long this part of getting up takes. `apart`: how far the rider was thrown from the bike, which is run */
export const fallTime = (r, stage = r.stage) =>
  FALL[stage] +
  (stage === 'fetch' ? Math.max(r.flip ? 0.4 : 0, Math.min(r.apart || 0, 6) / (0.7 * JOG.back) - FALL.fetch) : 0);
/** moves a fallen rider on to the next part; `there` says the bike is back where it can be ridden. True once they are riding again. */
function recover(r, dt, there = true) {
  if (!r.stage) {
    r.stage = 'tumble';
    r.stageT = 0;
    r.apart = 0;
  }
  r.stageT += dt;
  const need = fallTime(r);
  if (r.stageT < need || (r.stage === 'run' && !there)) return false;
  const all = Object.keys(FALL),
    i = all.indexOf(r.stage);
  if (i === all.length - 1) {
    r.stage = null;
    return true;
  }
  r.stage = all[i + 1];
  r.stageT = 0;
  return false;
}
// Riding on a flat, downhill only: how much grip the flat wheel keeps, how hard it drags, how much worse bumps feel, and the speed (m/s) above which the rim squirms
/** seconds between the cut and the rider noticing */
export const LEAK = { least: 1.2, more: 1 };
export const LIMP = { grip: 0.55, drag: 0.085, rough: 1.5, calm: 4.5, wobble: 4.6 };
/** An enduro is over sooner than the day in the hills it stands for: food and water go this many times faster */
export const FUEL = 1.2;
/** With an insert in the tyre there is something left to ride on: the same flat, but this much of the trouble. Then the rim is not on the ground, so speed only gets away above `calm` */
export const INSERT = { grip: 0.8, drag: 0.5, rough: 1.2, calm: 7.5, wobble: 0.45, fast: 0.85 };
export const mendTime = (r) => (r.flat === 'chain' ? 12 : 14); // seconds to fix it yourself at the side of the trail; a tech zone needs TIMES.service
export const TIMES = { crash: 4.3, service: 6.5, drink: 1.1, eat: 1.7 };

const pedalShape = (c) => (c < 75 ? Math.max(c / 75, 0.02) : c < 105 ? 1 : clamp(1 - (c - 105) / 28, 0, 1));

/** What the rider feels, in g: 1 standing still, 0 in the air, more in a hard corner, a compression or a landing. `up` and `side` in m/s². A body gives a little, so it is spread over a moment; the worst of it stays on show. */
/** Downhill only: landing harder than this (m/s) and crashing means a helicopter instead of getting up. `per`: g for each m/s of a landing that ends on the ground. */
export const EVAC = { from: 16, over: 0.5, per: 0.9 };
export const FELT = { give: 0.09, hold: 2.2, hard: 3.5 };
export function feelG(o, dt, up, side = 0) {
  const now = Math.hypot(up, side) / G;
  o.g = (o.g ?? 1) + (now - (o.g ?? 1)) * (1 - Math.exp(-dt / FELT.give));
  o.gT = (o.gT || 0) - dt;
  if (o.g > (o.gPeak || 0) || o.gT < 0) {
    o.gPeak = o.g;
    o.gT = o.g > 1.8 ? FELT.hold : 0;
  }
  o.gMax = Math.max(o.gMax || 0, o.g);
  return o.g;
}
/** Vertical motion shared by the player and rivals. Returns landing impact (m/s) or 0. */
function vertical(o, g, dt) {
  o.vy -= G * dt;
  o.y += o.vy * dt;
  let impact = 0;
  if (o.y <= g) {
    const gv = clamp((g - o.gPrev) / dt, -8, 8);
    if (o.airT > 0.1) impact = Math.max(0, gv - o.vy);
    o.y = g;
    o.vy = gv;
    o.airT = 0;
  } else o.airT += dt;
  o.gPrev = g;
  o.air = o.y - g > 0.1;
  settle(o);
  return impact;
}

// ---- the sprung bike
// Rider and frame sit on two springs, one over each wheel. `a` and `b` are how far the wheels are ahead of and behind the centre of mass, `high` its
// height over the wheelbase, which decides how much weight moves forward under braking and back when climbing.
const COM = 0.08; // how far the centre of mass sits ahead of the cranks
const spots = (b) => ({ a: (b.front - COM) * GEO.scale, b: (b.rear + COM) * GEO.scale, high: 0.72 }); // high: height of rider and bike together, crouched, over the wheelbase
export const FRAME = spots(BUILDS.race),
  FRAMES = { race: FRAME, enduro: spots(BUILDS.enduro), dh: spots(BUILDS.dh) },
  RIDES = { four: 'enduro', enduro: 'enduro', down: 'dh' }; // RIDES: what everyone else rides in each kind of racing
// The rider is not bolted on. Arms and legs are a second, longer suspension: over a rock or a root the bike comes up underneath while the body stays level, for as long as there is reach left.
// `reach`: how far the bike can come up towards the rider (m). `carry`: the push (in g) that gets through to the body meanwhile, braced and unbraced. `kept`: how much of the wheel's upward speed is passed on once arms and legs are fully bent.
export const LIMBS = { reach: 0.24, carry: [1.55, 2.6], kept: [0.3, 0.65], lasts: 0.07 };
// The rider's weight on the bike: how quickly they pull themselves back to the middle (1/s), how far they can be moved (m), and what costs them their hold.
/** best: where on a wave to press (0.5 is the crest, 1 the bottom), span: how far off still counts, gain: m/s from a perfect one, top and slow: speeds where it stops helping */
export const PUMP = { best: 0.64, span: 0.27, gain: 0.75, cost: 1.2, top: 16, slow: 11 };
/** from: how far out on a bank (0 the middle, 1 the rim) it starts to turn the bike back, hold: how firmly (1/s), press: how hard the rider keeps the wheels on it (m/s2) */
/** Help on a berm for whoever plays: `turn` is the share of the bend the bike carves by itself, `line` how firmly it settles (1/s) on the good line, `at` of the way up the bank */
export const CARVE = { turn: 0.55, line: 1.6, at: 0.35 };
export const CRADLE = { from: 0.15, hold: 16, press: 16 };
/** Snow and ice: `snow`, `ice` are how much grip each takes away on top of being as slippery as wet ground, `sheet` what is left on a frozen puddle, `drag` how much fresh snow holds the wheels back, `plan` how much earlier computer riders brake */
export const FROST = { snow: 0.12, ice: 0.2, sheet: 0.3, drag: 0.014, plan: 0.3 };
/** how slippery the world is, from 0 dry to 1 soaked: rain, snow or ice, whichever is worst */
export const slippery = (env) => Math.max(env.wet || 0, (env.snow || 0) * 0.65, (env.ice || 0) * 0.85);
export const BODY = {
  chatter: 0.34,
  pull: 8.5,
  damp: 0.62,
  reach: { x: 0.26, z: 0.34, y: 0.24 },
  jolt: 1.6,
  tight: 0.15,
  regrip: 0.75,
  share: 0.8,
};
/** Moves the rider's weight. The bike speeds up, slows down or is knocked sideways underneath them and the body carries on; arms and legs pull it back. `dv`, `dvl`: change of forward and sideways speed that the rider feels, `load`: how hard the ground pushes, 1 at rest. */
export function sway(o, dt, { dv = 0, dvl = 0, load = 1, x0 = 0, z0 = 0, arms = 1 }) {
  const b = o.body || (o.body = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 }),
    w = BODY.pull * arms,
    c = 2 * BODY.damp * w,
    R = BODY.reach;
  b.vz -= clamp(dv, -3, 1);
  b.vx -= clamp(dvl, -1.5, 1.5) * 0.7;
  b.vx += (-w * w * (b.x - x0) - c * b.vx) * dt;
  b.vz += (-w * w * (b.z - z0) - c * b.vz) * dt;
  b.vy += ((1 - Math.min(load, 4)) * G * 0.45 - 90 * b.y - 14 * b.vy) * dt;
  for (const k of ['x', 'y', 'z']) {
    b[k] += b['v' + k] * dt;
    if (Math.abs(b[k]) > R[k]) {
      b[k] = Math.sign(b[k]) * R[k];
      b['v' + k] = 0;
    }
  }
  return b;
}
/** Which way a rider is going over: `lop` gathers what pushed them left (+) and right (-), `tip` is how far over they are, from -1 to 1. At either end they fall. */
const tipped = (o, n, side) => {
  o.lop = clamp((o.lop || 0) + side * n, -60, 60);
};
const leaning = (o) => {
  const x = Math.abs(o.lean || 0) > 0.12 ? o.lean : o.lop || o.body?.x || o.steer || Math.sin((o.s || 0) * 2.3);
  return Math.sign(x) || 1;
};
function tipping(o, dt) {
  const off = clamp(1 - o.balance / 100, 0, 1);
  o.lop = off < 0.02 ? 0 : (o.lop || 0) * (1 - 0.4 * dt);
  o.tip = (o.tip || 0) + ((Math.sign(o.lop) || 1) * off - (o.tip || 0)) * Math.min(1, 14 * dt);
}
/** Keeping a bike upright. Tipping over, the rider steers to the side they are falling to, which brings the wheels back under them: `turn` how much for how far over, `most` the limit, `save` the balance a second that wins back, `home` how firmly they then return to the line they were on. `lap`, `back`: how much less a knock costs a cross-country rider and how much quicker they settle. Below `slow` (m/s) with the pedals still, they hold the brakes (`drag`, m/s²) and balance on the spot, which takes `stand` a second and more the longer it goes on. Grinding to a halt on a climb steeper than `climb` for `wait` seconds takes `drain`. Only with `foot` balance left does a foot go down, and it stays for `rest` seconds at least, until the wheels are rolling at `roll` m/s again. On a climb steeper than `cliff` there is nothing to stand on: they fall. */
/** enduro has climbs and tight woods: riders keep their balance there as they do in cross-country */
const steep = (t) => !!t.course.kind && t.course.kind !== 'enduro';
export const UPRIGHT = {
  turn: 0.55,
  most: 0.3,
  save: 12,
  home: 1.6,
  lap: 0.72,
  back: 1.35,
  slow: 1.1,
  drag: 1.6,
  stand: 18,
  climb: 0.05,
  wait: 0.7,
  drain: 34,
  foot: 28,
  rest: 0.5,
  roll: 0.4,
  cliff: 0.2,
};
/** From the legs to the ground: feet turn the cranks, the chain turns the cassette, the rear wheel pushes. `quick`: how fast the legs spin the cranks up to catch the freehub (rad/s²), which gives nothing until it bites; `press`: seconds to put full weight on a pedal from a standstill, less when rolling; `most`: the top speed of the legs (rad/s); `heave`: how much harder a rider standing on the pedals pushes to get moving; `lump`: how uneven a slow, heavy turn of the cranks is; `level`: how fast resting feet come level (1/s). */
export const DRIVE = { quick: 70, press: 0.22, most: 15.7, heave: 1.4, lump: 0.42, level: 9 };
/** Balance front to back, `dive` from -1 (looped out) to 1 (over the bars). `back`: how fast it comes level by itself (1/s), `off`: extra once the brakes are let go. `brake`: the front brake with the rear wheel off the ground, a second; `rock`: a square hit, for every m/s above `from`; `land`, `tail`: coming down nose first or tail first; `flat`: hard, on the brakes; `loop`: hauling on the pedals with the front wheel light; `chute`: each m/s too many down one; `tip`: how much front braking and slope together (in g) the bike stands before it starts to go over. */
export const NOSE = {
  back: 0.2,
  off: 0.3,
  brake: 2.8,
  tip: 0.6,
  rock: 0.05,
  from: 2.2,
  land: 0.5,
  dip: 0.07,
  flat: 0.07,
  tail: 0.14,
  rear: 0.35,
  loop: 1.1,
  chute: 0.13,
};
/** how far the bike is drawn tipping over its front (+) or rear (-) wheel, radians */
export const nosing = (o) => 0.5 * (o.dive || 0) * Math.abs(o.dive || 0);
/** Speed (m/s) a chute can be entered at without being thrown about, how much more is fine per metre down it, `lap` the same for a cross-country bike, and the balance each m/s too many costs per second. on: metres of broken ground at the foot, where those who flew over it come down */
export const WILD = { from: 10, lap: 7.2, gain: 0.32, cost: 44, on: 18 };
/** Crossed wheels. The other tyre knocks the front wheel aside and the bars go with it, while rider and bike carry straight on and topple over the other way. It takes a moment, and steering hard under the fall can still save it. */
export const HOOK = { last: 0.55, drain: 128, save: 0.45, turn: 0.55 };
export function hook(o, q, k, hard, why, front = false) {
  if (o.hook && o.hook.k >= k) return;
  if (o.remote) {
    if (hard) Object.assign(o, { state: 'crash', stateT: 0, fallSide: -q });
    return;
  } // ridden on another computer, which is told and plays it out there
  o.hook = { q, k, hard, t: 0, front, why };
  o.twitch = Math.max(o.twitch || 0, 0.5 * Math.min(k, 1));
  if (why) o.why = why;
}
/** One step of that. `steer`: what the rider is doing about it. Returns how much balance it takes. */
function hooked(o, dt, steer) {
  const h = o.hook;
  if (!h) return 0;
  h.t += dt;
  if (h.t >= HOOK.last) {
    o.hook = null;
    return 0;
  }
  return ((HOOK.drain * h.k * dt) / HOOK.last) * (1 - HOOK.save * clamp(-h.q * steer, 0, 1));
}
/** how far the bars are knocked round just now: up fast, back more slowly */
export const knocked = (o) =>
  o.hook && !o.hook.front
    ? o.hook.q * Math.min(o.hook.k, 1) * HOOK.turn * Math.min(1, o.hook.t / 0.07) * (1 - (o.hook.t / HOOK.last) ** 3)
    : 0;
/** Forget the suspension state: the next step starts settled at the rider's current height and pitch */
const settle = (o) => {
  o.ends = null;
};
/** a damper cannot push harder than this (m/s2) */
const DAMP = 26;
const PLAIN = LINKS.full;
/** how quickly the arrow keys turn the bars (1/s): pressed, let go, and changing from one side to the other */
export const KEYS = { on: 11, back: 15, across: 15 };
/** counter-steering: turn taken off for each m/s the rear tyre slides out */
const CATCH = 1.3;
/** seconds over which the rider feels how much the tyres hold */
const FEEL = 0.3;
export function chassis(
  o,
  gF,
  gR,
  dt,
  {
    travF = GEO.travel * GEO.scale,
    travR = GEO.travel * GEO.scale,
    tyre = 0,
    bob = 0,
    high = FRAME.high,
    solid = null,
    sag = [0.15, 0.25],
    link = PLAIN,
    chain = 0,
    brace = 0,
    shift = 0,
  } = {},
) {
  const frame = o.frame || FRAME,
    LONG = frame.a + frame.b,
    onF = frame.b / LONG,
    onR = frame.a / LONG; // share of the weight on each wheel at rest
  const lean = Math.min(1.7, 1 / Math.max(0.5, Math.cos(o.lean || 0))),
    tan = Math.tan(clamp(o.pitch || 0, -1, 1));
  if (!o.ends) {
    const e = (d, tr, g, sag) => ({
      h: o.y + tan * d - (o.y - 0.05 < (gF + gR) / 2 ? tr * sag : 0),
      v: o.vy || 0,
      g,
      c: 0,
      n: 1,
      N: G,
      up: 0,
    });
    o.ends = [e(frame.a, travF, gF, sag[0]), e(-frame.b, travR, gR, sag[1])];
  } else {
    const dy = o.y - o.yWas,
      dv = o.vy - o.vyWas;
    if (dy || dv)
      for (const e of o.ends) {
        e.h += dy;
        e.v += dv;
      }
  } // something else moved the rider
  const steep = Math.min(
    -8,
    clamp((gF - gR) / LONG, -0.95, 0) * Math.max(0, o.v) * 1.1,
  ); /* how fast the ground can fall away under a wheel: 8 m/s is plenty for bumps, but down a steep slope at speed it is more */
  const [F, R] = o.ends,
    held = (chain * (chain > 0 ? link.squat : link.rise) * high) / onR; // what the frame carries itself, past the spring: chain pull holds the rear up, the rear brake holds it down
  o.calm = (o.calm || 0) - dt;
  let impact = 0,
    hang = o.airT,
    thud = 0,
    touch = false;
  o.jolt = 0;
  const lean2 = (shift * BODY.share * G) / LONG; // the rider's weight over one wheel or the other
  // in the air, or with the front wheel hanging over an edge, the rider keeps the bike pointing where it is going
  const loose = F.c <= 0 && R.c <= 0 ? 1 : F.c <= 0 ? 0.45 : 0,
    spin = (F.v - R.v) / LONG,
    aim = loose
      ? clamp(
          (32 * (Math.atan2(o.vy, Math.max(o.v, 3)) * 0.8 - Math.atan2(F.h - R.h, LONG)) - 9 * spin) * loose,
          -30,
          30,
        )
      : 0;
  for (const [e, g, trav, arm, move, bit, sink, lever, air, frameN] of [
    [F, gF, travF, frame.a, (tyre * high) / onF - lean2 / onF, solid ? solid[0] : 0, sag[0], [1, 1], link.fork, 0],
    [
      R,
      gR,
      travR,
      -frame.b,
      bob - (tyre * high) / onR + lean2 / onR + held,
      solid ? solid[1] : 0,
      sag[1],
      link.lever,
      link.air,
      held,
    ],
  ]) {
    e.soft = bit > 0.01 ? LIMBS.lasts : (e.soft || 0) - dt;
    const soft = e.soft > 0,
      flat = g - bit,
      fv = clamp((flat - (e.flat ?? flat)) / dt, -8, 8);
    e.flat = flat; // on a rock or a root: something short that arms and legs can swallow
    const gv = clamp((g - e.g) / dt, steep, 8),
      k = (G * rate(lever, air, sink, sink)) / trav,
      rel = gv - e.v;
    e.gv = gv;
    e.g = g;
    let N = 0;
    if (g > e.h) {
      touch = true;
      if (e.up > 0.1 && rel > 0) {
        impact = Math.max(impact, soft ? Math.max(0, fv - e.v) : rel);
        hang = Math.max(hang, e.up);
      }
      e.up = 0;
      N = Math.max(
        0,
        G * spring(lever, air, sink, (g - e.h) / trav) +
          clamp(
            (2 * (rel > 0 ? link.down : link.back) * Math.sqrt(k) * rel) / (1 + Math.max(rel, 0) / link.knee),
            -DAMP,
            DAMP,
          ),
      );
      if (soft) N = Math.min(N, G * lerp(LIMBS.carry[1], LIMBS.carry[0], brace));
    } else e.up += dt;
    e.v += (N - G - (N > 0 ? G * (lean - 1) - move : 0) + aim * arm) * dt;
    e.h += e.v * dt;
    const all = trav + (soft ? LIMBS.reach * (0.5 + 0.5 * brace) : 0);
    if (soft && g - e.h > all) {
      const hit = Math.max(0, gv - e.v);
      e.h = g - all;
      e.v += hit * lerp(LIMBS.kept[1], LIMBS.kept[0], brace);
      o.jolt = Math.max(o.jolt, hit);
    } // no reach left: now it hurts
    else if (!soft && g - e.h > trav) {
      const hit = Math.max(0, gv - e.v);
      e.h = g - trav;
      e.v += hit;
      N += hit / dt;
      thud = Math.max(thud, hit);
    } // bottomed out
    e.c = Math.min(trav, Math.max(0, g - e.h));
    e.l = Math.max(0, g - e.h - trav);
    e.N = N;
    e.n += (Math.min(Math.max(0, N && N + frameN) / (G * lean), 2.6) - e.n) * Math.min(1, 22 * dt);
  }
  const wF = Math.max(gF, F.h),
    wR = Math.max(gR, R.h),
    at = frame.b / LONG,
    mid = gR + (gF - gR) * at;
  o.y = wR + (wF - wR) * at;
  o.vy = touch && F.c > 0 && R.c > 0 ? R.gv + (F.gv - R.gv) * at : R.v + (F.v - R.v) * at;
  o.pitch = Math.atan2(wF - wR, LONG);
  o.gPrev = mid;
  o.airT = touch ? 0 : o.airT + dt;
  o.air = !touch && o.y - mid > 0.06;
  o.yWas = o.y;
  o.vyWas = o.vy;
  o.thud = thud;
  if (thud > 0.8) o.thuds = (o.thuds || 0) + 1;
  o.susF = F.c;
  o.susR = R.c;
  o.limbF = F.l;
  o.limbR = R.l;
  if (!impact || o.calm > 0) return 0; // the second wheel coming down belongs to the same landing
  o.calm = 0.3;
  o.hang = hang;
  return impact;
}
/** How much of the wind the rider ahead takes: up to 30 % right on their wheel, nothing past 6 m */
export function shelter(r, others) {
  let best = 0;
  for (const o of others) {
    if (o === r) continue;
    const gap = r.t.delta(o.s, r.s);
    if (gap < 0.8 || gap > 6 || Math.abs(o.d - r.d) > 0.8 || o.v < 2) continue;
    best = Math.max(best, 0.3 * (1 - (gap - 0.8) / 5.2));
  }
  return best;
}

export class Rider {
  constructor(track, { s = 0, d = 0, laps = 3, rng = Math.random, setup } = {}) {
    this.setup = makeSetup(setup);
    this.t = track;
    this.frame = FRAMES[this.setup.bike] || FRAME;
    this.low = this.setup?.post === 'low' ? 1 : 0;
    this.rng = rng;
    this.laps = laps;
    const p = track.at(s, d);
    Object.assign(this, {
      x: p.x,
      z: p.z,
      yaw: p.th,
      s: track.wrap(s),
      d,
      dist: s,
      v: 0,
      vl: 0,
      vy: 0,
      airT: 0,
      air: false,
      steer: 0,
      keyed: { at: 0, v: 0 },
      gear: 4,
      cadence: 0,
      crank: Math.PI / 2, // pedals level
      pedalling: false,
      sprinting: false,
      braking: false,
      stamina: 100,
      energy: 100,
      water: 100,
      parched: 0,
      balance: 100,
      tired: false,
      flat: 'front',
      hr: 96,
      redT: 0,
      bonked: false,
      bottles: [3],
      snacks: 1,
      eatLeft: 0,
      state: 'ride',
      stateT: 0,
      action: null,
      actionT: 0,
      grace: 0,
      fallSide: 1,
      lean: 0,
      pitch: 0,
      bump: 0,
      crashes: 0,
      punctures: 0,
      limp: null,
      lap: 0,
      time: 0,
      lapStart: 0,
      lapTimes: [],
      finished: false,
      bestAir: 0,
      events: [],
      hit: new Map(),
      rootSlip: 0,
      film: 0,
      surface: 'trail',
      brakeWet: 0,
      squeal: 0,
      heat: 0,
      fade: 0,
      saveT: 0,
      cooked: false,
      crouch: 0,
      w: 0,
      slipF: 0,
      sliding: '',
      wheelspin: 0,
      draft: 0,
      help: 0,
      easing: 0,
      levF: 0,
      levR: 0,
      endo: 0,
      dive: 0,
      susF: 0.03,
      susR: 0.03,
      thud: 0,
      whipA: 0,
      whipV: 0,
      shove: 0,
      strain: 0,
      pushing: false,
      chains: 0,
      body: null,
      brace: 0.6,
      loose: 0,
      jolt: 0,
      limbF: 0,
      limbR: 0,
    });
    this.y = this.gPrev = track.ground(p.x, p.z, this.s);
    this.light = track.course.kind === 'down';
    if (this.light) {
      this.bottles = [];
      this.snacks = 0;
    } // a downhill run is over in two minutes: nobody carries food or water
  }
  emit(type, data = {}) {
    this.events.push({ type, ...data });
  }
  get sips() {
    return this.bottles.reduce((a, b) => a + b, 0);
  }

  /** Automatic gears at the start of an enduro stage: a big gear for the way down (LAUNCH.gear, counted from 1), kept until the legs are turning, so that the first pedal strokes are not lost to shifting */
  launch() {
    this.gear = Math.min(LAUNCH.gear, gearsOf(this).length) - 1;
    this.launching = LAUNCH.keep;
  }
  /** Automatic gears: keeps the legs near a comfortable cadence and never strains the chain. A press of A or Z takes over for a few seconds. */
  autoShift(dt, pushing) {
    this.autoWait = (this.autoWait ?? 0) - dt;
    if (this.state !== 'ride' || this.air || this.autoWait > 0) return;
    const G = gearsOf(this),
      cad = (g) => (this.v / G[g]) * 60,
      g = this.gear,
      top = this.sprinting ? 106 : 95;
    if (this.launching > 0) {
      this.launching = cad(g) > 73 ? 0 : this.launching - dt;
      return;
    }
    const n = cad(g) > top && g < G.length - 1 && cad(g + 1) > 72 ? 1 : cad(g) < 73 && g > 0 ? -1 : 0;
    if (n) {
      this.gear += n;
      this.autoWait = pushing ? 0.26 : 0.14;
      this.emit('shift');
    }
  }
  /** Downhill help: how firmly (0..1) to hold the bike back so it reaches whatever is ahead at a speed that can be ridden. Sprinting switches it off; so do climbs, flat ground and the air. `help` 1 brakes for the rider, .5 only takes the edge off. */
  _ease(env, contact) {
    if (!this.help || !contact || (this.sprinting && this.pressing)) return 0;
    const T = this.t,
      y = (o) => T.samp(T.py, this.s + o);
    if (Math.min(y(8) - y(0), y(0) - y(-8), y(-6) - y(-14)) / 8 > -EASE.grade) return 0; // going down, or only just off the slope
    let lim =
      Math.min(T.samp(T.vlim, this.s + this.v * 0.2), T.samp(T.vlim, this.s + this.v * 0.5)) *
      (1 - 0.2 * slippery(env)) *
      (1 - 0.12 * (this.high || 0)) *
      (this.limp ? (this.padded ? INSERT.fast : 0.7) : 1) *
      (this.help < 1 ? 1.12 : EASE.pace) *
      (this.surgeT > 0 ? 1.25 : 1);
    if (
      T.features.some((f) => {
        const x = T.delta(f.s1, this.s);
        if (f.type !== 'drop' || x < -1 || x > 24) return false;
        lim = Math.max(lim, DROP.speed + 1.35 * f.h);
        return true;
      })
    )
      lim = Math.min(lim, 9); // the bigger the drop, the more speed it needs
    return clamp((this.v - lim) / EASE.span, 0, this.help < 1 ? 0.5 : 1);
  }
  /** The sheer drop just ahead, if this rider is on its bad side and too slow to clear it */
  slowDrop(reach = 16) {
    if (this.state !== 'ride') return null;
    return (
      this.t.features.find((f) => {
        if (f.type !== 'drop' || this.d * f.safe > this.t.ramp) return false;
        const x = this.t.delta(f.s1, this.s);
        return x > -0.45 && x < reach && this.v < DROP.speed;
      }) || null
    );
  }
  /** Coming up to the canyon without the speed to clear it, and not lined up for the ledge */
  tooSlow(reach = 24) {
    const T = this.t,
      f = T.canyon;
    if (!f || this.state !== 'ride') return null;
    const x = T.delta(f.s0 + f.up, this.s);
    return x > 0 &&
      x < reach &&
      Math.sqrt(this.v * this.v + 2 * Math.max(0, x - 6) * 2.4) < CANYON.need &&
      this.d * f.safe < T.width(this.s) - CANYON.ledge
      ? f
      : null;
  }
  shift(n) {
    this.autoWait = 4;
    if (this.state !== 'ride') return;
    const g = clamp(this.gear + n, 0, gearsOf(this).length - 1);
    if (g !== this.gear) {
      this.gear = g;
      this.emit('shift');
      this._strain();
    }
  }
  /** Rushing through the gears uphill with the power still on: the chain crunches, and sometimes lets go. Easing off the pedals while shifting is always safe. */
  _strain() {
    if (!this.pushing || this.pitch < CHAIN.grade || this.v < 0.5 || this.grace > 0) return;
    const was = this.strain;
    this.strain += 1;
    const over = this.strain - CHAIN.limit;
    if (over > 0 && this.rng() < clamp((over + 0.3) * 0.045 * (this.sprinting ? 1.6 : 1), 0, 0.25))
      return this.snapChain();
    if (this.strain > CHAIN.warn && was <= CHAIN.warn) this.emit('strain');
  }
  snapChain() {
    if (this.state !== 'ride') return;
    this.flat = 'chain';
    this.chains++;
    this.strain = 0;
    this.state = 'run';
    this.stateT = 0;
    this.mend = this.still = 0;
    this.action = null;
    this.pedalling = false;
    this.emit('chain');
  }
  drink() {
    if (this.light || this.action || this.state === 'crash') return;
    if (!this.sips) return this.emit('msg', { text: 'bottles are empty' });
    this.action = 'drink';
    this.actionT = 0;
  }
  eat() {
    if (this.light || this.action || this.state === 'crash') return;
    if (!this.snacks) return this.emit('msg', { text: 'no snacks left' });
    this.action = 'eat';
    this.actionT = 0;
  }
  /** About to come off: feet and elbows fly, and with some luck, fresh arms and not too much speed the rider rides it out. Returns true if they do. One save at a time. */
  fight(why, flip = false, worse = 0) {
    if (this.state !== 'ride' || this.grace > 0) return true;
    const fresh = this.bonked || this.tired ? 0.3 : 0.4 + (0.6 * this.stamina) / 100,
      again = clamp((this.time - (this.savedT ?? -99)) / 9, 0, 1),
      odds = clamp((0.26 + 0.4 * fresh) * again + 0.1 * this.help - 0.012 * Math.max(0, this.v - 8) - worse, 0, 0.85),
      roll = Math.sin(this.s * 12.9898 + this.time * 78.233) * 43758.5453;
    if (this.v < 1 || roll - Math.floor(roll) > odds) {
      this.crash(why, flip);
      return false;
    }
    this.savedT = this.time;
    this.saveT = 1.15;
    this.hook = null;
    this.saveSide = Math.sign(this.lop || this.vl || this.steer || this.body?.x || 1);
    this.saveOver = flip;
    this.grace = 0.55;
    this.balance = 34;
    this.dive = (this.dive || 0) * 0.4;
    this.loose = Math.min(this.loose, 0.62);
    this.v *= 0.84;
    this.vl *= 0.45;
    this.sprinting = false;
    this.twitch = 1;
    this.emit('save', { why });
    return true;
  }
  crash(why, flip = false) {
    if (this.state !== 'ride' || this.grace > 0) return;
    this.flip = flip;
    this.state = 'crash';
    this.stateT = 0;
    this.crashes++;
    this.action = null;
    this.balance = 0;
    this.fallSide = Math.sign(this.lop || leaning(this)); // over the side they were already tipping to
    this.thrown = this.hook ? 1 : clamp(Math.abs(this.vl) / 4, 0, 1);
    this.hook = null;
    this.emit('crash', { why });
  }
  /** Something cut the tyre. The air takes a moment to go: the bike turns soft and vague first, and only when the rim starts to bottom out does the rider know. */
  cut(wheel = 'front') {
    if (this.state !== 'ride' || this.limp || this.leak || this.finished) return;
    this.leak = { wheel, t: 0, T: LEAK.least + LEAK.more * this.rng() };
    this.emit('cut', { wheel });
  }
  /** how flat a tyre is, from 0 to 1 */
  sag(wheel) {
    return this.limp === wheel ? 1 : this.leak?.wheel === wheel ? smooth(this.leak.t / this.leak.T) * 0.75 : 0;
  }
  puncture(wheel = 'front') {
    if (this.state !== 'ride' || this.limp) return;
    this.leak = null;
    this.flat = wheel;
    if (this.t.course.kind === 'down' || this.setup.foam?.[wheel]) {
      this.limp = wheel;
      this.limpT = this.time;
      this.mend = this.still = 0;
      this.punctures++;
      this.action = null;
      this.unsettle(30);
      this.emit('puncture', { wheel, on: true });
      return;
    } // no tech zones on a downhill: ride the rim, or stop and plug it. With an insert you can do that anywhere
    this.state = 'run';
    this.stateT = 0;
    this.mend = this.still = 0;
    this.punctures++;
    this.action = null;
    this.emit('puncture', { wheel });
  }
  /** is there an insert in the tyre that is flat? */
  get padded() {
    return !!this.setup.foam?.[this.limp || this.leak?.wheel];
  }
  /** how harsh rough ground feels right now: some rear ends stiffen under braking, others when pedalling */
  get rough() {
    const S = this.setup;
    return (
      S.rough *
      (this.limp ? (this.padded ? INSERT.rough : LIMP.rough) : 1) *
      (this.braking ? S.brake : this.pedalling ? S.pedal : 1)
    );
  }
  /** One key squeezes both brakes in a safe balance. With separate levers each comes on progressively, so a dab is gentle and a long squeeze is all it has. */
  _levers(dt, inp, contact) {
    const pull = (now, on) => (on && contact ? Math.min(+on, Math.max(now, 0.25) + LEVER.pull * dt) : 0);
    /* a trigger says how far, a key means all the way */ this.levF =
      inp.brake && contact ? 1 : pull(this.levF, inp.brakeF);
    this.levR = inp.brake && contact ? 1 : pull(this.levR, inp.brakeR);
  }
  /** Water on the rotors: puddles soak them, braking boils it off. Until then they howl and barely bite. */
  _brakes(dt, env) {
    const film = env.wet > 0.25 ? env.wet * 0.3 : 0; // spray in the rain never lets them get quite dry
    if (this.braking && this.v > 0.3) this.brakeWet = Math.max(0, this.brakeWet - (0.45 + this.v * 0.07) * dt);
    else this.brakeWet += clamp(film - this.brakeWet, -0.04 * dt, 0.12 * dt);
    // a thin film is enough to make them sing, though not to weaken them: in the rain it is back a couple of seconds after the brakes were last used
    const damp = env.wet > 0.25 ? Math.min(1, env.wet * 1.15) : 0;
    this.film = clamp(
      (this.film || 0) + (this.braking && this.v > 0.3 ? -0.55 : this.film < damp ? 0.5 : -0.1) * dt,
      0,
      Math.max(damp, this.film || 0),
    );
    this.squeal = this.braking && this.v > 0.8 ? clamp(Math.max(this.brakeWet * 1.6, this.film * 0.9), 0, 1) : 0;
    if (env.wet > 0.25 && !this.air && this.v > 1)
      for (const p of this.t.near(this.t.puddleB, this.s)) {
        if (
          Math.abs(this.t.delta(p.s, this.s)) > p.r * 1.2 ||
          Math.abs(p.d - this.d) > p.r * 0.95 ||
          this.time - (this.hit.get(p) ?? -9) < 1.5
        )
          continue;
        this.hit.set(p, this.time);
        this.brakeWet = 1;
        this.v *= 0.985;
        this.emit('splash', { v: this.v });
      }
  }
  /** bunny hop, front wheel first and then the feet scoop the back up: over a root, a rock or a rut, or off a lip for more height. Tired legs barely leave the ground. */
  hop() {
    if (this.state !== 'ride' || this.air || this.airT > 0.06 || this.v < 1 || this.hopT > 0 || this.finished)
      return false;
    const k = this.tired || this.bonked || this.stamina < 6 ? 0.65 : 1;
    this.vy += HOP * this.setup.link.pop * k * Math.sqrt(MASS / this.setup.mass);
    if (this.ends) {
      this.ends[0].v += 0.5 * k;
      this.ends[1].v -= 0.4 * k;
    }
    if (this.body) this.body.vy += 0.9 * k;
    this.stamina = Math.max(0, this.stamina - 6);
    this.hopT = 0.55;
    this.emit('hop', { k });
    return true;
  }
  /** The rider on the bike. Their weight is thrown about by braking, hits, slides, slopes and landings, and where it is decides how much each tyre grips and which way they go if it is too much. `before`: speeds at the start of the step. */
  _weight(dt, before, contact, down) {
    const [F, R] = this.ends || [{ n: 1 }, { n: 1 }],
      { a, b } = this.frame,
      LONG = a + b,
      T = this.t,
      S = this.setup,
      busy = !!this.action,
      fresh = (this.tired || this.bonked ? 0.62 : 1) * (0.8 + (0.2 * this.stamina) / 100);
    this.brace +=
      ((this.pedalling ? (this.sprinting ? 0.75 : 0.6) : 1) * fresh * (busy ? 0.45 : 1) * (1 - 0.6 * this.loose) -
        this.brace) *
      Math.min(1, 9 * dt); // off the pedals, elbows and knees bent: ready for anything
    const pull = contact ? G * Math.sin(this.pitch) * dt : 0,
      off = contact ? T.samp(T.camber, this.s) * 0.02 : 0,
      set = this.pedalling ? 0 : -0.05 - 0.11 * down * (0.4 + 0.6 * this.low); // gravity takes rider and bike alike, so only what the tyres do is felt; hips go back on a steep descent
    const q = sway(this, dt, {
      dv: this.v - before.v + pull,
      dvl: this.vl - before.vl,
      load: contact ? (F.n * b + R.n * a) / LONG : 0,
      x0: off,
      z0: set,
      arms: fresh * (busy ? 0.75 : 1) * (1 - 0.35 * this.loose),
    });
    if (contact && this.v > 2) {
      const lop = Math.abs(q.x) - 0.06;
      if (lop > 0) {
        this.yaw += Math.sign(q.x) * lop * 1.1 * dt;
        this.unsettle(lop * 95 * dt);
      }
    } // hanging off one side pulls the bike that way
    // the hold on the bars: hard hits and being stretched to the limit loosen it, a calm second or two brings it back
    const hit = Math.max(0, this.jolt - BODY.jolt) * BODY.tight * (1.5 - 0.6 * this.brace),
      far = Math.max(0, Math.abs(q.z - set) - 0.15) * 5 * dt;
    this.blow = (this.blow || 0) * (1 - Math.min(1, 7 * dt)) + hit * S.nerve;
    if (this.grace <= 0 && !this.finished) {
      this.loose = Math.max(this.loose, Math.min(this.loose + hit * S.nerve, Math.max(BODY.chatter, this.blow * 1.25)));
      this.loose += far * S.nerve;
    }
    /* endless chatter only ever loosens the grip a little: it takes one real blow to tear at it */ if (hit)
      q.vy += Math.min(2.2, this.jolt * 0.5);
    this.loose = clamp(this.loose - BODY.regrip * fresh * dt, 0, 1.2);
    if (this.loose < 0.25) this.hung = false;
    if (this.loose > 0.5 && !this.hung) {
      this.hung = true;
      this.emit('hang', { k: this.loose });
    }
    if (this.loose > 0.4) {
      this.twitch = Math.max(this.twitch || 0, this.loose * 0.8);
      this.unsettle((this.loose - 0.4) * 26 * dt);
    }
    if (this.loose >= 1) {
      const front = q.z > set + 0.05;
      this.fight(front ? 'over the bars' : 'bucked off the bike', front);
    }
  }
  /** Pumping the waves: UP pressed as the bike comes over a crest pushes it down the far side and gives speed for free; let go on the way up, ready for the next. Holding it is just pedalling. */
  _pump(dt, press) {
    const fresh = press && !this.pressed,
      w = fresh && this.t.waveAt(this.s);
    this.pressed = press;
    this.surgeT = Math.max(0, (this.surgeT || 0) - dt);
    if (!w || this.state !== 'ride' || this.airT > 0.15 || this.action || this.v < 2) return;
    const id = w.f.s0 + w.i;
    if (this.pumped === id) return;
    this.pumped = id;
    const k = clamp(1.35 * (1 - Math.abs(w.q - PUMP.best) / PUMP.span), 0, 1),
      top = this.t.course.kind ? PUMP.top : PUMP.slow;
    if (k <= 0) return;
    this.v += PUMP.gain * k * (this.tired ? 0.6 : 1) * clamp((top - this.v) / 3, 0, 1);
    this.stamina = Math.max(0, this.stamina - PUMP.cost * k);
    this.surgeT = 2.5;
    if (this.body) this.body.vy = (this.body.vy || 0) - 1.1 * k;
    this.emit('surge', { k });
  }
  /** Airborne style: hold to throw the back wheel out and lay the bike over, let go to bring it home. It is up to the rider to let go in time. */
  _whip(dt, hold) {
    const on = hold && this.state === 'ride' && this.air;
    if (this.state !== 'ride') {
      this.whipA = this.whipV = 0;
      this.whipped = false;
      return;
    }
    if (on && !this.whipped) {
      const h = Math.max(0, this.y - this.t.ground(this.x, this.z, this.s)),
        left = (this.vy + Math.sqrt(Math.max(0, this.vy * this.vy + 2 * G * h))) / G;
      if (left > 0.28) {
        this.whipSide = Math.sign(Math.abs(this.steer) > 0.08 ? this.steer : 0) || (this.rng() < 0.5 ? -1 : 1);
        this.whipped = true;
        this.whipTop = 0;
        this.emit('whip');
      }
    }
    const pull = this.air ? (on ? 11 : 15) : 20; // the bike has weight: it swings out and comes back, it does not snap
    this.whipV =
      (this.whipV || 0) +
      (pull * pull * ((on && this.whipped ? this.whipSide : 0) - this.whipA) - 2 * pull * this.whipV || 0) * dt;
    this.whipA += this.whipV * dt;
    if (this.whipped) this.whipTop = Math.max(this.whipTop, Math.abs(this.whipA));
    if (!this.whipped && Math.abs(this.whipA) < 0.002) this.whipA = this.whipV = 0;
  }
  /** Balance is lost to mistakes, each judged on how bad it was: a slide, a grabbed front brake, a crooked or flat landing, a big rock taken square on. Rough ground by itself costs none, however long it goes on: it shakes the bike and slows it down. A downhill bike and an armoured rider shrug off nearly half. */
  /** how much speed the raw ground of a downhill takes at this pace, m/s² */
  _churn() {
    const T = this.t;
    if (T.course.kind !== 'down' || this.v < CHURN.soft) return 0;
    const near = (f, m) => this.s < f.s1 + 2 && f.s0 - this.s < m;
    if (T.features.some((f) => f.type === 'double' && f.h > 1.5 && near(f, 70))) return 0;
    if (T.chutes?.some((f) => this.s > f.s0 && this.s < f.s1 + 2)) return 0; // in the chute itself nothing holds you back
    const from = T.chutes?.some((f) => near(f, CHURN.run)) ? CHURN.soft : CHURN.free;
    return this.v > from ? CHURN.eat * (this.v - from) ** 2 + 0.25 * (this.v - from) : 0;
  }
  /** Down a chute too fast the wheels skip from hole to hole and the bike bucks from side to side. Gravity adds speed all the way down, so what counts is how fast you went in. */
  _chute(dt) {
    const f = this.t.chutes.find((q) => this.s > q.s0 && this.s < q.s1 + WILD.on);
    if (!f) return;
    const over = this.v - (this.t.fast ? WILD.from : WILD.lap) - WILD.gain * Math.min(this.s - f.s0, f.s1 - f.s0);
    if (over <= 0) return;
    this.bump = Math.max(this.bump, Math.min(0.5, over * 0.1));
    this.unsettle(over * WILD.cost * dt, Math.sin(this.s * 0.9 + f.s0) > 0 ? 1 : -1);
    this.pitchOver(over * NOSE.chute * (this.braking ? 1.5 : 1) * dt, 'too fast down the chute');
    this.why = 'too fast down the chute';
  }
  /** Takes balance. `side`: which way it tips them, 1 left or -1 right; by itself, the way they are already leaning. */
  unsettle(n, side = 0) {
    if (this.grace > 0) return;
    const by =
      n *
      (this.action ? 1.7 : 1) *
      this.setup.nerve *
      (steep(this.t) || this.hook ? 1 : UPRIGHT.lap) *
      (this.dab ? 0.3 : 1);
    this.balance -= by;
    tipped(this, by, side || leaning(this));
  }
  /** Nearly stopped, the rider balances on the spot, feet up, for as long as they can. A foot goes down only at the last moment, and comes up once the wheels are rolling again. The same when a climb brings them to a halt. */
  _foot(dt, inp, contact) {
    const T = this.t,
      climb = (T.samp(T.py, this.s + 2) - T.samp(T.py, this.s - 1)) / 3,
      hold = () => {
        if (climb > -0.1) this.v = Math.max(0, this.v - UPRIGHT.drag * dt);
      };
    if (inp.rest === 'foot' && !this.dab && contact && !this.hook && this.v < UPRIGHT.roll) {
      this.dab = Math.sign(this.lop || 1);
      this.dabT = 0;
    } // told to wait: a foot down straight away
    if (inp.rest === 'stand' && this.dabT > UPRIGHT.rest) this.dab = 0; // both feet up, ready to go
    if (this.dab) {
      this.dabT += dt;
      this.balance = Math.min(100, this.balance + 90 * dt);
      this.poise = this.stallT = 0;
      this.stalled = false;
      const rolling = inp.pedal && this.v > UPRIGHT.roll && this.dabT > UPRIGHT.rest;
      if (!contact || rolling || this.v > UPRIGHT.slow * 1.5) this.dab = 0;
      else if (!inp.pedal) hold();
      return;
    }
    const slow = contact && !this.hook && this.v < UPRIGHT.slow;
    this.poise = slow && !inp.pedal ? (this.poise || 0) + dt : 0;
    const grinding =
      slow &&
      this.pedalling &&
      climb > UPRIGHT.climb &&
      this.grace <= 0 &&
      !T.inFeature('rocks', this.s) &&
      !T.inFeature('roots', this.s); // wedged on a rock is another matter: a shove gets them over
    this.stallT = grinding ? (this.stallT || 0) + dt : 0;
    this.stalled = this.stallT > UPRIGHT.wait;
    let by = 0;
    if (this.poise) {
      hold();
      by =
        inp.rest === 'stand'
          ? this.balance > 70
            ? UPRIGHT.stand * 0.3 * dt
            : 0
          : UPRIGHT.stand * (0.6 + this.poise * 0.5) * dt;
    } else if (this.stalled) {
      if (this.stallT - dt <= UPRIGHT.wait) this.emit('msg', { text: 'stalling: shift to an easier gear' });
      by = UPRIGHT.drain * (1.3 - this.v / UPRIGHT.slow) * dt;
    }
    if (!by) return;
    this.balance -= by;
    const t = this.poise || this.stallT;
    tipped(this, by * 3, this.balance > 45 ? Math.sign(Math.sin(t * 5)) : Math.sign(this.lop || 1)); // rocking from side to side, then over
    if (this.balance < UPRIGHT.foot && (this.poise || climb < UPRIGHT.cliff)) {
      this.dab = Math.sign(this.lop || 1);
      this.dabT = this.poise = this.stallT = 0;
      this.stalled = false;
    }
  }
  /** The legs, the freehub and the chain. Returns what reaches the rear wheel, in newtons: nothing until the cranks have caught up with it, and then only as much as the leg going down gives. `rim`: how fast the wheel turns, `dev`: metres for one turn of the cranks, `P`: watts */
  _drive(dt, rim, dev, P) {
    const turn = (Math.PI * 2) / dev,
      want = Math.min(rim * turn, DRIVE.most);
    this.legs = Math.min(want, (this.legs ?? want) + DRIVE.quick * dt);
    this.crank += this.legs * dt;
    const caught = this.legs >= rim * turn - 1e-6;
    if (caught) this.press = Math.min(1, (this.press || 0) + dt / (DRIVE.press * (1 - 0.6 * smooth(this.v / 4))));
    if (!caught) return 0;
    const slow = clamp(1 - this.v / 1.8, 0, 1),
      lump = lerp(this.sprinting ? 0.3 : 0.22, DRIVE.lump, slow);
    let F = Math.min((P * pedalShape((rim / dev) * 60)) / Math.max(rim, 0.025 * dev), 620);
    if (this.gear <= firstGear(this)) F *= 1 + DRIVE.heave * slow; // standing on the pedals to get moving
    return F * this.press * (1 - lump * Math.cos(this.crank * 2)); // two pushes per turn, two dead spots
  }
  /** An arrow key is only up or down. The hands behind it are not: they ease the bars over, further the longer the key is held, and ease them back. A short tap is a small correction. */
  _keys(want, dt) {
    const q = this.keyed,
      quick = !want ? KEYS.back : want * q.at < -0.05 ? KEYS.across : KEYS.on;
    q.v += ((want - q.at) * quick * quick - 2 * quick * q.v) * dt;
    q.at = clamp(q.at + q.v * dt, -1, 1);
    if (!want && Math.abs(q.at) < 0.002 && Math.abs(q.v) < 0.02) q.at = q.v = 0;
    return q.at;
  }
  /** The balancing act, which nobody has to think about: steer into the fall, then back to the line they were riding. Returns how far the bars are turned for it. Steering the other way yourself undoes it. */
  _upright(dt, asked, contact) {
    const tip = this.tip || 0,
      T = this.t,
      hands = Math.abs(asked);
    if (hands > 0.05 || this.dab || Math.abs(T.samp(T.berm, this.s)) > 0.12) this.line = null;
    else if (this.line == null || (Math.abs(tip) < 0.06 && Math.abs(angDiff(this.line, this.yaw)) < 0.02))
      this.line = this.yaw;
    if (!contact || this.hook || this.sliding || this.dab) return 0;
    const k = smooth((this.v - 0.8) / 2) * (1 - Math.max(this.sag('front'), this.sag('rear'))), // the wheels have to be rolling for it to work, on tyres with air in them
      against = clamp(-asked * Math.sign(tip), 0, 1);
    if (Math.abs(tip) > 0.12) this.balance += UPRIGHT.save * Math.min(1, Math.abs(tip) * 2) * k * (1 - against) * dt;
    const into = clamp(tip * UPRIGHT.turn, -UPRIGHT.most, UPRIGHT.most) * (1 - 0.6 * hands),
      home =
        this.line == null || Math.abs(tip) > 0.3 ? 0 : clamp(angDiff(this.line, this.yaw) * UPRIGHT.home, -0.25, 0.25);
    return ((into + home) * k) / (1 + this.v / 9);
  }
  /** Whoever leaves a downhill course has to come back onto it where they left it. Cut in further down, and they are sent back there. In an enduro you may cut a corner if you can ride it. */
  _bounds(over) {
    const T = this.t;
    if (T.course.kind !== 'down' || this.finished || this.s < 12 || this.s > T.run - 4) return;
    const out = over > LIMIT.free;
    if (!this.left) {
      if (out) this.left = { s: this.s };
      return;
    }
    const on = T.delta(this.s, this.left.s);
    if (!out && on < LIMIT.near) this.left = null;
    else if (!out || Math.abs(on) > LIMIT.far) {
      this.reset();
      this.emit('msg', { text: 'you left the course here: carry on from the same place' });
    }
  }
  /** Into one of the poles along a downhill: it bends over and springs back, and knocks the bike towards the trail */
  _pegs() {
    const T = this.t;
    if (!T.pegs?.length || this.time - (this.pegged ?? -9) < 0.25) return;
    const peg = touching(this);
    if (!peg) return;
    const k = clamp(this.v / 14, 0.15, 1),
      inward = -peg.q * Math.cos(angDiff(this.yaw, T.at(this.s).th));
    this.pegged = this.time;
    bend(this, peg, k);
    this.v *= 1 - PEG.slow * k;
    this.vl = clamp(this.vl + inward * PEG.push * k, -3, 3);
    this.yaw += inward * PEG.turn * k;
    this.why = 'clipped a marker pole';
    this.unsettle(PEG.cost * k, inward);
    this.emit('peg', { k });
  }
  /** Pitches the rider forward (+) or back (-), as a share of the whole way over */
  pitchOver(n, why) {
    if (this.grace > 0) return;
    this.dive = clamp((this.dive || 0) + n * this.setup.nerve, -1, 1);
    if (Math.abs(this.dive) > 0.35) this.noseWhy = why;
  }
  _dive(dt, front, contact) {
    if (contact && this.pedalling && this.v < 6 && front.n < 0.3)
      this.pitchOver(
        -NOSE.loop * smooth((0.3 - front.n) / 0.3) * (this.sprinting ? 1.4 : 1) * dt,
        'front wheel came up',
      );
    if (Math.abs(this.dive) < 0.995) {
      const calm = (NOSE.back + (this.braking ? 0 : NOSE.off)) * this.setup.steady * dt;
      this.dive = Math.sign(this.dive) * Math.max(0, Math.abs(this.dive) - (contact ? calm : 0));
      return;
    }
    const over = this.dive > 0;
    this.why = this.noseWhy;
    this.fight(over ? 'over the bars' : 'looped out backwards', over);
    this.dive *= 0.45;
  }
  /** Put the rider back on the trail (R key, or straying too far). A tyre that is losing air keeps losing it. */
  reset() {
    if (this.evac) return;
    if (this.left) {
      // off the course: they carry on from where they left it, wherever they got to
      const back = this.t.delta(this.s, this.left.s - 1);
      this.dist -= back;
      this.s = this.t.wrap(this.s - back);
      this.left = null;
    }
    const p = this.t.at(this.s);
    this.x = p.x;
    this.z = p.z;
    this.yaw = p.th;
    this.v = this.vl = this.vy = this.w = this.slipF = this.slipR = this.sideF = this.tilt = 0;
    this.rimF = this.rimR = 0;
    this.sliding = '';
    this.airT = 0;
    settle(this);
    this.pitch = Math.atan(clamp(this._slope(Math.sin(p.th), Math.cos(p.th)), -0.8, 0.8));
    this.y = this.gPrev = this.t.ground(p.x, p.z, this.s);
    this.balance = 100;
    this.lop = this.tip = this.dive = 0;
    this.line = null;
    this.hook = null;
    this.grace = 1.5;
    if (this.state === 'crash') this.state = 'ride';
    this.stage = null;
  }
  nearestZone() {
    let ahead = 1e9,
      back = 1e9;
    for (const z of this.t.zones) {
      ahead = Math.min(ahead, this.t.wrap(z.s0 + BAY - this.s));
      back = Math.min(back, this.t.wrap(this.s - z.s1));
    }
    return { ahead, back };
  }

  step(dt, inp, env) {
    if (!this.finished && !this.evac && !this.inGate && this.t.timed(this.dist)) this.time += dt; // inGate: still in the start gate, the clock is not running yet. Nor does it between the stages of an enduro
    this.stateT += dt;
    this.grace -= dt;
    this.hopT = Math.max(0, (this.hopT || 0) - dt);
    this.bump *= 1 - 9 * dt;
    this.rootSlip -= dt;
    this.strain = Math.max(0, this.strain - CHAIN.fade * dt);
    this.pushing = this.state === 'ride' && !!inp.pedal && !this.air;
    this.shove = (this.shove || 0) * (1 - 5 * dt);
    this.twitch = (this.twitch || 0) * (1 - 4 * dt);
    this._whip(dt, !!inp.whip);
    this._pump(dt, !!inp.pedal);
    if (this.state !== 'ride') feelG(this, dt, G);
    this[
      this.state === 'service'
        ? '_service'
        : this.state === 'run'
          ? '_run'
          : this.state === 'crash'
            ? '_crash'
            : '_ride'
    ](dt, inp, env);
    this._recover(dt, env);
    this._progress(env);
  }

  _recover(dt, env) {
    const E = this.energy / 100,
      hard = this.pedalling || (this.state === 'run' && this.v > 1);
    const legs = this.pedalling ? 1 + clamp((78 - this.cadence) / 78, 0, 1) * 3 : 1; // heavy gear, slow legs: the energy reserve pays
    this._heart(dt, env);
    // stamina comes back through clever riding: coasting, or spinning a gear that suits the legs; not by grinding, sprinting or drinking
    const c = this.cadence,
      smart =
        this.state === 'service'
          ? 1.5
          : this.state === 'crash'
            ? 1
            : this.sprinting
              ? 0
              : !hard
                ? 1.7
                : this.state === 'run'
                  ? 0.5
                  : c >= 68 && c <= 100
                    ? 0.92
                    : 0.4;
    this.stamina += LEGS.back * smart * (this.hr >= HEART.red ? 0.5 : 1) * this.t.air * (1 - 0.8 * this.parched) * dt;
    const far = this.t.course.kind === 'enduro' ? FUEL : 1; // a long day in the hills
    if (!this.light)
      this.water -=
        far *
        (hard ? 0.27 + (this.sprinting ? 0.3 : 0) + clamp((this.hr - 140) / 50, 0, 1) * 0.12 : 0.1) *
        env.heat *
        env.heat *
        dt;
    if (hard) this.energy -= far * (LEGS.burn * legs + (this.sprinting ? LEGS.dig : 0)) * env.heat * dt;
    if (this.eatLeft > 0) {
      const e = Math.min(this.eatLeft, 5 * dt);
      this.eatLeft -= e;
      this.energy += e;
    }
    if (this.action) {
      this.actionT += dt;
      if (this.actionT >= TIMES[this.action]) {
        if (this.action === 'drink') {
          const i = this.bottles.findIndex((b) => b > 0);
          this.bottles[i]--;
          this.water += WATER.sip;
          this.emit('drank');
        } else {
          this.snacks--;
          this.eatLeft += 24;
          this.emit('ate');
        }
        this.action = null;
      }
    }
    this.energy = clamp(this.energy, 0, 100);
    this.stamina = clamp(this.stamina, 0, this.energy); // never fresher than the reserve allows
    this.water = clamp(this.water, 0, 100);
    const was = this.parched;
    this.parched = clamp(1 - this.water / WATER.dry, 0, 1);
    if (this.parched > 0 && !was) this.emit('thirsty');
    if (this.parched >= 1 && was < 1) this.emit('parched');
    if (this.stamina <= 0 && !this.tired) {
      this.tired = true;
      this.emit('tired');
    }
    if (this.stamina > Math.min(22, this.energy * 0.6)) this.tired = false;
  }

  _heart(dt, env) {
    let want = 96;
    if (this.state === 'run') want = this.v > 1 ? (this.sprinting ? 184 : 156) : 110;
    else if (this.pedalling)
      want =
        96 +
        (this.bonked ? 24 : 52) * clamp(this.cadence / 85, 0.5, 1) +
        clamp((this.cadence - 96) / 30, 0, 1) * 38 +
        (this.sprinting ? 42 : 0) +
        clamp(Math.sin(this.pitch) * 130, -10, 20);
    want = Math.min(HEART.max + 4, want + (env.heat - 1) * 15);
    this.hr += ((want - this.hr) * dt) / (want > this.hr ? 7 : 10);
    this.hr = Math.min(this.hr, HEART.max);
    this.redT = clamp(this.redT + (this.hr >= HEART.red ? dt : -dt * 0.7), 0, HEART.limit);
    if (!this.bonked && this.redT >= HEART.limit) {
      this.bonked = true;
      this.emit('bonk');
    }
    if (this.bonked && this.hr < HEART.clear) {
      this.bonked = false;
      this.redT = 0;
      this.emit('recovered');
    }
  }

  _progress() {
    const p = this.t.project(this.x, this.z, this.s),
      ds = this.t.delta(p.s, this.s);
    this.s = p.s;
    this.d = p.d;
    this.dist += ds;
    if (this.t.deck(p.s) > 0.35) {
      // bridge railings
      const lim = this.t.width(p.s) - 0.3,
        over = Math.abs(p.d) - lim;
      if (over > 0) {
        const c = this.t.at(p.s),
          q = Math.sign(p.d),
          out = q * (this.v * Math.sin(angDiff(this.yaw, c.th)) + this.vl);
        this.x -= Math.cos(c.th) * q * over;
        this.z += Math.sin(c.th) * q * over;
        this.d = q * lim;
        this.vl = 0;
        this.yaw += angDiff(c.th, this.yaw) * 0.12;
        if (out > 0.6 && this.state === 'ride') {
          this.v *= 1 - Math.min(0.25, out * 0.05);
          this.unsettle(Math.min(24, out * 6));
          if (out > 1.2) this.emit('rock', { sev: Math.min(4, out) });
        }
      }
    }
    const lap = this.t.run && this.laps < 99 ? +(this.dist >= this.t.run) : Math.floor(this.dist / this.t.L);
    if (lap > this.lap && !this.finished && !this.evac) {
      this.lap = lap;
      const lt = this.time - this.lapStart;
      this.lapTimes.push(lt);
      this.lapStart = this.time;
      if (lap >= this.laps) {
        this.finished = true;
        this.emit('finish');
      } else this.emit('lap', { time: lt, lap });
    }
    let lost = Math.abs(p.d) > 20;
    if (!lost && Math.abs(p.d) > 6) {
      const q = this.t.nearest(this.x, this.z);
      lost = Math.abs(this.t.delta(q.s, p.s)) > 30 && Math.abs(q.d) < this.t.width(q.s) * 0.8;
    } // wandered onto another part of the lap
    if (lost && this.state !== 'crash') {
      this.reset();
      this.emit('msg', { text: 'back to the course' });
    }
    if (this.state === 'ride' || this.state === 'run')
      for (const it of this.t.items) {
        if (Math.abs(this.t.delta(it.s, this.s)) > 1.2 || this.time - it.takenAt < 25 || Math.abs(it.d - this.d) > 1.35)
          continue;
        if (this.v > 9.5) {
          if (this.time - (it.missAt ?? -9) > 2) {
            it.missAt = this.time;
            this.emit('msg', { text: 'too fast to grab it' });
          }
          continue;
        }
        if (it.kind === 'water') {
          const i = this.bottles.findIndex((b) => b < 3);
          if (this.bottles.length < 2) this.bottles.push(3);
          else if (i >= 0) this.bottles[i] = 3;
          else continue;
        } else {
          if (this.snacks >= 3) continue;
          this.snacks++;
        }
        it.takenAt = this.time;
        this.emit('pickup', { kind: it.kind });
      }
  }

  _slope(fx, fz) {
    const e = 0.45,
      a = this.t.ground(this.x + fx * e, this.z + fz * e, this.s, 3),
      b = this.t.ground(this.x - fx * e, this.z - fz * e, this.s, 3);
    return (a - b) / (2 * e);
  }

  /** Down in a rut the walls steer the front wheel. A shallow angle only grinds along the wall and rocks the bike; it takes a firm turn, easiest at low speed, to climb out. */
  _rut(dt, env, off) {
    const T = this.t,
      m = off ? 0 : T.samp(T.rutM, this.s),
      k = m > 0.3 ? T.rutLines(this.s).findIndex((q) => Math.abs(this.d - q) < RUT.lip) : -1;
    if (k < 0) {
      if (this.rut && m > 0.3) {
        this.why = 'caught a rut';
        this.unsettle((3 + this.v * 1.7) * (1 + 0.5 * slippery(env)));
        this.v *= 0.97;
        this.emit('rut', { out: true });
      }
      this.rut = null;
      this.rutT = 0;
      return;
    }
    if (!this.rut) {
      this.rut = { k };
      this.emit('rut', {});
    }
    const at = T.rutLines(this.s)[k],
      x = this.d - at,
      q = Math.sign(x) || 1,
      p = T.at(this.s),
      e = angDiff(this.yaw, p.th + Math.atan(T.rutLines(this.s + 1)[k] - at));
    this.yaw -= clamp(e, -0.6, 0.6) * 5 * m * dt;
    const bend = (T.samp(T.k, this.s) * this.v) / Math.max(0.2, Math.min(this.v / 2.1, 8 / Math.max(this.v, 1))),
      fight =
        this.steer * bend > 0
          ? Math.sign(this.steer) * Math.max(0, Math.abs(this.steer) - Math.abs(bend) * 1.3)
          : this.steer; // turning with a rutted corner is what the rut wants
    this.unsettle(Math.abs(fight) * this.v * RUTFIGHT * (1 + slippery(env) * 0.5) * m * dt);
    if (Math.abs(x) < RUT.floor * 0.8 || q * e > 0.2 * (1 + 0.25 * slippery(env))) return; // on the floor, or steep enough to climb the wall
    const slide = (Math.max(0, q * (this.v * Math.sin(e) + this.vl)) + 0.7 * m) * dt;
    this.x -= Math.cos(p.th) * q * slide;
    this.z += Math.sin(p.th) * q * slide;
    if (q * this.vl > 0) this.vl *= 1 - 6 * dt; // back down to the bottom
    if (fight * q > 0.15) {
      this.why = 'caught a rut';
      this.rutT = (this.rutT || 0) + dt;
      this.bump = Math.max(this.bump, 0.12);
      if (this.rutT > 0.7 && !this.rutTold) {
        this.rutTold = true;
        this.emit('msg', { text: 'stuck in the rut: slow down and turn harder' });
      }
    }
  }

  _ride(dt, inp, env) {
    if (this.leak && (this.leak.t += dt) >= this.leak.T) {
      this.puncture(this.leak.wheel);
      if (this.state !== 'ride') return;
    }
    const before = { v: this.v, vl: this.vl };
    const { a, b } = this.frame,
      LONG = a + b,
      onF = b / LONG,
      onR = a / LONG; // share of the weight on each wheel at rest
    const T = this.t,
      W = T.width(this.s),
      off = Math.abs(this.d) > W + 0.3,
      contact = !this.air;
    const fx = Math.sin(this.yaw),
      fz = Math.cos(this.yaw),
      slope = clamp(this.ends && contact ? Math.tan(this.pitch) : this._slope(fx, fz), -0.7, 0.7),
      [front, rear] = this.ends || [
        { n: 1, N: G, gv: 0 },
        { n: 1, N: G, gv: 0 },
      ];
    const mud =
        T.samp(T.mudM, this.s) *
        (off ? 0 : 1) *
        (0.25 + 0.75 * env.wet) *
        (1 - 0.8 * Math.max(env.snow || 0, env.ice || 0)),
      rock = T.samp(T.rockM, this.s);
    const wood = !off && (T.samp(T.bridgeM, this.s) > 0.5 || T.deck(this.s) > 0.35);
    this.surface = off ? 'grass' : mud > 0.5 || T.bog(this.s, this.d) > 0.5 ? 'mud' : rock > 0.5 ? 'rock' : 'trail';
    let mu =
      (off ? 6.2 : 8.4) *
      lerp(
        1,
        wood ? 0.5 : rock > 0.5 ? 0.62 : T.course.kind === 'four' ? 0.86 : 0.72 /* a rolled 4-cross track drains */,
        slippery(env),
      ) *
      (1 - 0.45 * mud);
    const line = off || wood ? 0.5 : packed(T, this.s, this.d);
    mu *=
      1 +
      (TYRE.line * line - TYRE.loose * (1 - line)) * (1 - 0.6 * slippery(env)) * (off || wood || rock > 0.5 ? 0 : 1); // rain binds the loose stones
    mu *= (1 - FROST.snow * (env.snow || 0)) * (1 - FROST.ice * (env.ice || 0));
    this.onIce = env.ice > 0.5 && T.frozen(this.s, this.d);
    if (this.onIce) mu *= FROST.sheet;
    if (mud > 0.2) mu *= 1 + 0.22 * mud * noise(this.s * 0.8, this.d * 0.8 + 40); // mud is patchy: some of it is just grease
    // Each tyre has its own grip, and only as much of it as the weight pressing it down right now: braking loads the front, climbing the rear, bumps and crests take it away.
    const S = this.setup,
      M = S.mass,
      limpF = this.limp === 'front',
      limpR = this.limp === 'rear',
      sagF = this.sag('front'),
      sagR = this.sag('rear'),
      muF = mu * gripOf(S.lead, slippery(env), mud) * lerp(1, S.foam?.front ? INSERT.grip : LIMP.grip, sagF),
      muR = mu * gripOf(S.drive, slippery(env), mud) * lerp(1, S.foam?.rear ? INSERT.grip : LIMP.grip, sagR);
    // the most each tyre can push, as acceleration of the whole bike
    let capF = muF * onF * Math.pow(Math.max(front.n, 0), RUBBER.load),
      capR = muR * onR * Math.pow(Math.max(rear.n, 0), RUBBER.load);
    const soil = off
      ? GROUND.grass
      : wood
        ? GROUND.wood
        : rock > 0.5
          ? GROUND.rock
          : blend(blend(GROUND.loose, GROUND.dirt, line), GROUND.mud, clamp(mud * 1.2, 0, 1));

    // --- saddle: a downhill one is always low. A dropper sinks out of the way on descents and rough ground; a fixed one keeps the rider high and forward
    const down = clamp((-slope - POST.from) / POST.span, 0, 1),
      rush = clamp((this.v - POST.calm) / 4, 0, 1);
    this.low +=
      ((S.post === 'low' || (S.dropper && (this.air || (!this.pedalling && this.v > 3) || down > 0.15)) ? 1 : 0) -
        this.low) *
      Math.min(1, 6 * dt);
    // on a steep descent the rider gets low and hangs off the back, as far as the saddle lets them: that is what makes braking there possible at all
    this.tall = this.frame.high * (1 + 0.35 * down * (1 - 2 * this.low));
    this.high = down * rush * (1 - this.low); // 0: in control. 1: perched over the front wheel on a fast descent
    if (this.high > 0.01) {
      capF *= 1 - 0.2 * this.high;
      this.unsettle(this.high * (POST.nerves + Math.abs(this.steer) * 16 + (this.braking ? 9 : 0)) * dt);
    }

    if (this.limp) {
      // the tyre rolls about under the rim: slow it can be nursed along, fast it gets away
      this.still = inp.pedal || this.v > 0.3 || this.air ? 0 : (this.still || 0) + dt;
      if (this.still > 0.35) {
        this.flat = this.limp;
        this.state = 'run';
        this.stateT = 0;
        this.v = this.vl = 0;
        this.pedalling = this.sprinting = false;
        return;
      }
      const soft = this.padded ? INSERT.wobble : 1,
        wild = Math.max(0, this.v - (this.padded ? INSERT.calm : LIMP.calm));
      if (contact) {
        this.why = 'flat tyre slid away';
        this.unsettle(
          ((wild * LIMP.wobble + Math.abs(this.steer) * this.v * (limpF ? 3 : 2)) * soft * dt) / this.setup.nerve,
        );
        if (limpR) this.vl += noise(this.time * 1.7, 53) * (0.8 + wild * 0.5) * soft * dt;
      }
    }

    // --- pedals and gears
    const dev = gearsOf(this)[this.gear],
      cad = (this.v / dev) * 60;
    this.pedalling = !!inp.pedal && contact;
    this.braking = !!(inp.brake || inp.brakeF || inp.brakeR) && contact;
    this._levers(dt, inp, contact);
    // nobody sits down to pedal a downhill: there it is out of the saddle, in short bursts, or not at all
    this.pressing = !!inp.sprint;
    this.sprinting =
      this.pedalling &&
      (this.pressing || this.t.course.kind === 'down') &&
      !this.tired &&
      !this.bonked &&
      this.stamina > 1;
    this.cadence = this.pedalling ? cad : 0;
    this.easing = this._ease(env, contact);
    let F = 0,
      push = 0, // of the chain on the rear wheel
      holdF = 0, // and of the brakes on both
      holdR = 0,
      tyre = 0;
    const rim = contact ? Math.max(this.v, this.rimR ?? this.v) : this.v; // a spinning wheel spins the legs up with it
    if (this.pedalling) {
      let P =
        POWER *
        S.power *
        (0.6 + (0.4 * this.energy) / 100) *
        (this.tired || this.bonked ? 0.5 : 1) *
        (this.sprinting ? 2 * S.sprint : 1) *
        (this.action ? 0.6 : 1);
      P = Math.max(P * (1 - 0.72 * this.parched), POWER * 0.19);
      F = this._drive(dt, rim, dev, P);
      this.stamina -=
        (LEGS.pedal * Math.pow(clamp(cad / 88, 0.45, 1.5), 1.4) + // light gear, fast legs: the heart and lungs pay
          (this.sprinting ? LEGS.sprint : 0)) *
        dt;
      if (this.sprinting) this.unsettle(3 * dt * (off ? 3 : 1));
    } else {
      // the freehub ticks over: the cranks stop, and the feet come level
      this.legs = Math.max(0, (this.legs || 0) - DRIVE.quick * dt);
      this.press = Math.max(0, (this.press || 0) - dt / DRIVE.press);
      this.crank +=
        (Math.atan2(-Math.sin(2 * this.crank), -Math.cos(2 * this.crank)) / -2) * Math.min(1, DRIVE.level * dt);
    }
    push = (F * (1 - this.easing)) / M;
    F = 0;
    // wedged against something too steep to ride: a foot down and a shove
    this._foot(dt, inp, contact);
    this.stuck = this.pedalling && this.v < 0.35 && !this.stalled ? (this.stuck || 0) + dt : 0;
    if (this.stuck > (this.dab ? 0.6 : 1.2)) {
      // a foot is on the ground by now, and shoves
      this.stuck = 0.5;
      this.v = 1.9;
      this.yaw += clamp(angDiff(T.at(this.s).th, this.yaw), -0.3, 0.3);
    }
    // --- longitudinal
    this._brakes(dt, env);
    if (contact) {
      const crr = off
          ? ROLL.grass
          : (wood ? ROLL.wood : rock > 0.5 ? ROLL.rock : ROLL.trail) * S.roll +
            ROLL.mud * mud +
            ROLL.wet * env.wet +
            FROST.drag * (env.snow || 0) +
            LIMP.drag * (this.padded ? INSERT.drag : 1) * Math.max(sagF, sagR),
        press = front.N * onF + rear.N * onR,
        q = smooth((this.v - 1.5) / 1.5),
        lie = (e) => clamp(e.gv / Math.max(this.v, 1.5), -0.7, 0.7);
      // the ground pushes back at right angles to itself: climbing into a bump costs speed, pressing into its far side gives some back
      F -=
        (this._churn() + (off ? 0 : T.bog(this.s, this.d)) * DOWN.bog * smooth((this.v - 2.6) / 2)) * M +
        lerp((M * G * slope) / Math.hypot(1, slope), M * (front.N * onF * lie(front) + rear.N * onR * lie(rear)), q) +
        crr * M * lerp(G, press, q) * Math.min(this.v, 1);
      this.endo = 0;
      const held = this.airT > 0 ? 0 : 1;
      if (this.braking && !inp.brake) {
        // Each lever is a force at the rim, whatever the ground can take. Both tyres off the ground, even by a hair: the brakes only stop the wheels
        const bite = (1 - 0.65 * this.brakeWet) * (1 - this.fade);
        holdF = LEVER.front * this.levF * bite * held;
        holdR = LEVER.rear * this.levR * bite * held;
        // it tips once the front brake and the slope together outweigh the rider hanging off the back; a slack downhill bike stands a little more
        const down = Math.max(0, T.samp(T.py, this.s - 0.5) - T.samp(T.py, this.s + 2.5)) / 3,
          tip =
            Math.min(LEVER.front * this.levF * bite, Math.max(0, this.feltF ?? capF)) / G +
            down / Math.hypot(1, down) -
            NOSE.tip -
            (S.travF > 0.21 ? 0.04 : 0);
        this.endo = Math.max(
          smooth((0.42 - rear.n) / 0.32) * smooth((this.levF * bite - 0.35) / 0.4) * clamp((this.v - 2.5) / 3, 0, 1),
          smooth(tip / 0.25) * clamp((this.v - 1.2) / 2, 0, 1),
        );
        if (this.endo > 0.05) {
          this.why = 'too much front brake';
          this.pitchOver(this.endo * NOSE.brake * dt, 'too much front brake');
        } // the rear wheel comes up: all the weight is on the front one
      } else if (inp.brake || this.easing) {
        // one key: the rider feels for the grip, leaves enough of it to steer with, and never lets the rear wheel lift
        const bite = (1 - 0.65 * this.brakeWet) * (1 - this.fade) * (inp.brake ? Math.min(1, +inp.brake) : 1),
          want = inp.brake ? 99 : this.easing * (EASE.brake + G * clamp(-slope, 0, 0.5)),
          free = (cap, side) => cap * LEVER.safe * Math.sqrt(Math.max(0.06, 1 - Math.min(1, side * side))),
          f = free(capF, this.leftF || 0),
          k = free(capR, this.leftR || 0),
          back = clamp(-(this.body?.z || 0) * BODY.share, 0, 0.2) / (this.frame.a + this.frame.b),
          most = Math.max(2.5, ((onR + back + slope * this.tall) * G * 0.92) / this.tall), // more than this and the rear wheel comes up
          part = Math.min(1, want / Math.max(f + k, 0.1), most / Math.max(f + k, 0.1));
        holdF = f * part * bite * held;
        holdR = k * part * bite * held;
      }
      if (off && this.v > 7) this.unsettle((this.v - 7) * 7 * dt);
    }
    {
      const spent =
        contact && (this.braking || this.easing)
          ? M * (holdF * (this.rimF ?? this.v) + holdR * (this.rimR ?? this.v))
          : 0; // a locked wheel heats the ground, not the disc
      this.held = clamp((this.held || 0) + (spent ? dt : -2.5 * dt), 0, DISC.held + 2.5);
      const stale = 1 + DISC.drag * smooth((this.held - DISC.held) / 2.5);
      this.heat = clamp(
        (this.heat || 0) +
          (spent * DISC.gain * stale -
            (this.heat || 0) * DISC.cool * (0.3 + this.v / 8) * (1 + smooth(((this.heat || 0) - 0.7) / 0.3))) *
            dt,
        0,
        1,
      );
      this.fade = DISC.weak * smooth((this.heat - DISC.fade) / (1 - DISC.fade));
      if (spent && this.fade) {
        const squeeze = (this.fade / DISC.weak) * dt;
        this.stamina = Math.max(0, this.stamina - DISC.arms * squeeze);
        this.energy = Math.max(0, this.energy - squeeze); // tired arms do not come back in a few seconds
      }
      if (this.fade > 0.08 && !this.cooked) {
        this.cooked = true;
        this.emit('msg', { text: 'brakes are overheating: let them cool' });
      } else if (this.heat < 0.5) this.cooked = false;
    }
    this.crouch = lerp(
      this.crouch || 0,
      this.pedalling || this.braking || !contact ? 0 : smooth((this.v - DRAG.wake) / 5),
      Math.min(1, 3 * dt),
    ); // coasting fast: chest down, elbows in
    F -= (this.sprinting ? DRAG.sprint : lerp(DRAG.sit, DRAG.tuck, this.crouch)) * (1 - this.draft) * this.v * this.v;

    // --- steering: full lock always asks for a bit more than dry grip can give
    let str;
    const want = (inp.left ? 1 : 0) - (inp.right ? 1 : 0),
      dizzy = this.parched;
    str = clamp(
      (inp.steer ?? this._keys(want, dt)) * (1 - 0.3 * dizzy) * (1 - 0.45 * this.loose) +
        noise(this.time * 3.1, 31) * 0.5 * Math.max(0, this.loose - 0.3) +
        noise(this.time * 1.1, 77) * 0.5 * dizzy * clamp(this.v / 3, 0, 1) +
        noise(this.time * 1.9, 41) * (sagF * 0.34 + sagR * 0.16) * clamp(this.v / 5, 0, 1),
      -1,
      1,
    ); // dried out: slow hands and a wandering line
    this.asked = str;
    str = clamp(str + this._upright(dt, str, contact), -1, 1);
    if (this.hook && !this.hook.front) {
      const off = knocked(this);
      this.yaw += off * 0.9 * dt; // the front is pushed off its line
      str = clamp(str * 0.35 + off, -1, 1);
    }
    this.steer += clamp(str - this.steer, -1, 1) * Math.min(1, (this.action ? 4 : 10) * (1 - 0.6 * dizzy) * dt);
    if (contact) {
      const turn = Math.sign(this.steer),
        lx = fz,
        lz = -fx,
        e = 0.35;
      const bank = turn
        ? (T.ground(this.x - lx * e * turn, this.z - lz * e * turn, this.s, 3) -
            T.ground(this.x + lx * e * turn, this.z + lz * e * turn, this.s, 3)) /
          (2 * e)
        : 0;
      this.vl -= T.samp(T.camber, this.s) * (off ? 0 : 1) * G * dt; // off-camber: gravity drags the tyres downhill
      const support = clamp(bank * G * 1.15, -2.5, 8);
      const a = 9.3 + Math.max(0, support),
        prop = Math.max(0, support);
      const slip = this.rootSlip > 0 ? 0.62 : 1;
      this.railT = Math.max(0, (this.railT || 0) - dt);
      capF *= slip * (this.railT ? 1 - 0.8 * this.railK : 1);
      capR *= slip;
      // Slow: the bars steer the bike directly. Fast: it has to be leaned first, and the lean makes the turn.
      const bars = this.steer * Math.min(this.v / 2.1, a / Math.max(this.v, 1)),
        tip = Math.atan((bars * this.v) / G);
      this.tilt = (this.tilt ?? 0) + (tip - (this.tilt ?? 0)) * Math.min(1, (13 - Math.min(this.v, 12) * 0.4) * dt);
      let w = lerp(bars, (Math.tan(this.tilt) * G) / Math.max(this.v, 1), smooth((this.v - 2.5) / 4));
      const out = this.vl - this.frame.b * this.w; // the rear tyre stepping out: the rider steers into it
      w += CATCH * Math.sign(out) * Math.max(0, Math.abs(out) - soil.angle * Math.max(this.v, 2.5));
      // --- the tyres. Sideways the rider turns the bars until the front tyre pushes as hard as the turn needs; the rear one follows, and pushes because it is dragged along at an angle.
      // The hands go by the grip felt over the last moment, not by each bump: a wheel that goes light for an instant keeps its angle and simply pushes less.
      const feel = 1 - Math.exp(-dt / FEEL);
      const known = (was, cap, n) => (was ?? cap) + (cap - (was ?? cap)) * feel * clamp(n * 1.6 - 0.3, 0, 1); // a wheel in the air teaches nothing about the ground
      this.feltF = known(this.feltF, capF, front.n);
      this.feltR = known(this.feltR, capR, rear.n);
      const { a: ahead, b: behind } = this.frame,
        v = this.v,
        ref = Math.max(v, 2.5),
        aid = prop * (v > 2 ? 1 : 0), // a bank carries this much of the turn by itself
        share = clamp(1 - aid / Math.max(Math.abs(w * v), 0.01), 0, 1),
        needs = onF * w * v * share,
        extra = ((w - this.w) * RUBBER.turn * 14) / LONG,
        room = Math.max(0.92 * this.feltF, Math.abs(needs)),
        needF = clamp(needs + extra, -room, room), // turning in never takes more than there is; only asking for too tight a turn does
        lean = Math.tan(this.tilt) * G * share,
        tipped = (cap) => RUBBER.camber * slipFor(clamp(lean / Math.max(cap, 0.05), -0.9, 0.9)); // a leaning tyre pushes inwards by itself
      const aim = clamp(
        slipFor(needF / Math.max(this.feltF * Math.sqrt(1 - Math.min(0.9, this.usedF || 0)), 0.05)),
        -3,
        3,
      );
      this.sideF = (this.sideF || 0) + (aim - (this.sideF || 0)) * (1 - Math.exp((-ref * dt) / RUBBER.relax));
      const drag = (this.vl - behind * this.w) / ref / soil.angle,
        sideR = clamp(tipped(this.feltR / onR) - drag, -6, 6);
      const one = spin(this.rimF ?? v, v, 0, holdF * M, capF * M, soil, this.sideF, dt),
        two = spin(this.rimR ?? v, v, push * M, holdR * M, capR * M, soil, sideR, dt);
      this.rimF = one.u;
      this.rimR = two.u;
      const [fx1, fy1] = grip(capF, soil.keep, one.x, this.sideF),
        [fx2, fy2] = grip(capR, soil.keep, two.x, sideR);
      this.leftF = capF > 0.05 ? fy1 / capF : 0;
      this.usedF = capF > 0.05 ? (fx1 / capF) ** 2 : 0; // braking takes grip that is then missing for the turn
      this.leftR = capR > 0.05 ? fy2 / capR : 0;
      tyre = (fx1 + fx2) * M;
      this.pushR = fx2;
      const cornering = Math.abs(fy1 * Math.sin(clamp(this.sideF * soil.angle, -0.5, 0.5))), // the front tyre points into the turn, so part of its push holds the bike back
        bankPush = w * v * (1 - share),
        side = fy1 + fy2 + bankPush;
      this.v = Math.max(0, v + (F / M + fx1 + fx2 - cornering + this.w * this.vl) * dt);
      this.vl += (side - this.w * v) * dt;
      this.across = (this.across || 0) + (side - (this.across || 0)) * Math.min(1, 14 * dt);
      this.w += ((ahead * fy1 - behind * fy2 + (w - this.w) * (1 - share) * 8 * RUBBER.turn) / RUBBER.turn) * dt;
      this.yaw += this.w * dt;
      // past the peak of the curve a tyre is sliding, and this is how fast
      const past = (x, y) =>
        (Math.max(0, Math.hypot(x, y) - 1) * soil.angle * v * Math.abs(y)) / Math.max(Math.hypot(x, y), 1) +
        (Math.abs(y) > 0.35 && Math.abs(x) > 1.5 ? 0.35 * Math.min(v, 4) : 0);
      this.slipF = clamp(Math.max(past(one.x, this.sideF), (this.slipF || 0) - 12 * dt), 0, 3);
      this.slipR = clamp(past(two.x, sideR), 0, 5);
      this.lockF = holdF > 0 && one.u < v * 0.3 && v > 1;
      this.lockR = holdR > 0 && two.u < v * 0.3 && v > 1;
      this.spinning = push > 0 && two.x > 1;
      this.wheelspin = push > 0 ? clamp(two.u - v, 0, 5) : 0;
      if (this.lockF) {
        this.why = 'front wheel locked';
        this.unsettle((30 + 45 * Math.abs(this.steer)) * clamp(v / 6, 0.3, 1.3) * dt);
      } // a wheel that does not turn does not balance or steer
      const back = this.slipR;
      const slide = Math.max(back, this.slipF);
      this.sliding = slide < 0.3 ? '' : this.slipF > back ? 'front' : 'rear';
      if (slide > 0.35)
        this.unsettle((slide - 0.35) * 34 * (this.light ? DOWN.slide : 1) * clamp(v / 8, 0.3, 1.1) * dt); // slow slides can be caught with a foot
      this._slide(dt);
      if (this.state !== 'ride') return;
      this._rut(dt, env, off);
      this.lean = lerp(
        this.lean,
        clamp(Math.atan(this.across / G), -0.95, 0.95) - (turn ? turn * Math.atan(bank) * -0.15 : 0),
        Math.min(1, 14 * dt),
      );
      this._obstacles(env);
      this._carve(dt);
      this._cradle(dt);
    } else {
      this.v = Math.max(0, this.v + (F / M) * dt);
      this.across = this.pushR = 0;
      this.w = this.slipF = this.slipR = this.sideF = this.leftF = this.leftR = this.wheelspin = 0;
      this.spinning = this.lockF = this.lockR = false;
      this.rimF = this.rimR = this.v;
      this.sliding = '';
      this.tilt = this.lean;
      // Nothing in the air changes where the bike goes, only where it points: a little with the bars, and back in line for the landing
      const off = Math.atan2(this.vl, Math.max(this.v, 3)),
        turned = (this.steer * 0.8 * clamp(1 + (off * Math.sign(this.steer)) / 0.2, 0, 1) + off * 2.5) * dt;
      this.yaw += turned;
      this.vl -= turned * this.v;
      this.lean = lerp(this.lean, this.steer * 0.55, Math.min(1, 4 * dt)); // laying the bike over in the air, ready for the turn after the landing
      this._cradle(dt);
    }
    if (this.state !== 'ride') return;
    // --- integrate; fx/fz use the updated heading
    const sx = Math.sin(this.yaw),
      sz = Math.cos(this.yaw);
    this.x += (sx * this.v + sz * this.vl) * dt;
    this.z += (sz * this.v - sx * this.vl) * dt;
    const was = this.d,
      p = T.project(this.x, this.z, this.s, 5),
      bob = this.pedalling ? Math.sin(this.crank * 2) * (this.sprinting ? 2.4 : 0.8) * S.bob : 0;
    const solid = [0, 0],
      wheel = (at, i) => {
        const x = this.x + sx * at,
          z = this.z + sz * at,
          g = T.ground(x, z, p.s, 3),
          top = Math.max(g, T.overRocks(x, z, this.yaw, p.s + at), T.overRoots(x, z, this.yaw, p.s + at));
        solid[i] = top - g;
        return top;
      },
      gF = wheel(this.frame.a, 0),
      gR = wheel(-this.frame.b, 1); // rocks and roots are solid: the tyre rolls over them
    const impact = chassis(this, gF, gR, dt, {
      travF: S.travF,
      travR: S.travR,
      sag: S.sag,
      link: S.link,
      chain: contact ? this.pushR || 0 : 0,
      tyre: tyre / M,
      bob,
      high: this.tall,
      solid,
      brace: this.brace,
      shift: this.body?.z || 0,
    });
    {
      const [F, R] = this.ends;
      feelG(this, dt, F.N * onF + R.N * onR + (this.jolt * 0.5) / dt, this.airT > 0 ? 0 : (this.w || 0) * this.v);
    }
    this._weight(dt, before, contact, down);
    if (this.state !== 'ride') return;
    if (this.thud > 0.8 && !impact && this.time - (this.landT ?? -9) > 0.4) {
      if (this.thud > 2.2) this.unsettle(Math.min(30, (this.thud - 2.2) * 14 * this.rough));
      this.bump = Math.max(this.bump, Math.min(0.6, this.thud * 0.12));
    }
    // too slow over a sheer edge: the front wheel falls away and the rider goes with it
    if (this.grace <= 0) {
      const f = this.slowDrop(0.05);
      if (f && T.delta(p.s, f.s1) > 0.12) {
        this.v = Math.max(this.v, 3.9);
        this.vl = -f.safe * 4.5;
        this.crash('over the bars', true);
        return;
      }
    }
    if (impact) {
      this.landT = this.time;
      this.bestAir = Math.max(this.bestAir, this.hang);
      this.emit('land', { impact, air: this.hang });
      this.bump = Math.max(this.bump, impact * 0.12);
      if (this.whipped) {
        const off = Math.abs(this.whipA);
        if (off > 0.3) {
          this.why = 'landed sideways';
          this.unsettle(off * 45);
          this.vl += this.whipA * 1.2;
          this.emit('msg', { text: 'landed sideways!' });
        } else if (this.whipTop > 0.6)
          this.emit('msg', { text: this.whipTop > 0.85 ? 'huge whip!' : 'whip!', whip: clamp(this.whipTop, 0, 1.2) }); // brought back straight: that is what the crowd came for
        this.whipped = false;
      }
      {
        // which wheel comes down first
        const dip = Math.atan(slope) - this.pitch;
        if (dip > NOSE.dip) this.pitchOver((dip - NOSE.dip) * impact * NOSE.land, 'landed on the front wheel');
        else if (impact > LAND.from && this.braking)
          this.pitchOver((impact - LAND.from) * NOSE.flat, 'landed on the brakes');
        else if (-dip > NOSE.rear) this.pitchOver((dip + NOSE.rear) * impact * NOSE.tail, 'landed on the rear wheel');
      }
      if (impact > LAND.from)
        this.unsettle(
          (impact - LAND.from) *
            LAND.cost *
            (this.light ? DOWN.land : 1) *
            (0.45 + 0.55 * this.rough) *
            (1.25 - 0.25 * this.low),
        );
      const limit = 9 + 3 * this.help + (T.course.kind === 'down' ? DOWN.legs : 0) + (S.travF > 0.21 ? 1.5 : 0); // 200 mm of travel forgives more, and downhill help also soaks up the worst landings
      if (impact > limit) {
        this.fight('landed flat and hard', false, 0.15 + (impact - limit) * 0.3);
        if (this.state !== 'ride') {
          this.g = this.gPeak = 1 + EVAC.per * impact;
          this.gMax = Math.max(this.gMax, this.g);
          this.gT = 6; // no legs left to take it
          if (T.course.kind === 'down' && this.laps < 99 && impact > Math.max(EVAC.from, limit + EVAC.over)) {
            this.evac = true;
            this.emit('evac', { g: this.g });
          }
        }
      } else if (
        impact > 4.6 &&
        this.v < 4.2 &&
        !T.inFeature('slab', this.s - 2) &&
        !T.features.some(
          (f) =>
            f.type === 'drop' &&
            p.d * f.safe > T.ramp - 0.3 &&
            T.delta(p.s, f.s1) > 0 &&
            T.delta(p.s, f.s1) < f.h * 5 + 2,
        )
      )
        this.crash('over the bars'); // big drops need speed
    }
    if (T.canyon && !this.evac && T.over(this.s) != null && this.y < T.brink(this.s) - 0.9) {
      // below the rim: nothing happens until the floor or the far wall does
      const wall = (1 - T.over(this.s)) * T.canyon.top < CANYON.wall + 1.2;
      if (wall || !this.air || this.state === 'crash') {
        const hit = Math.max(impact, wall ? this.v : 0, 8);
        this.grace = 0;
        this.v = Math.min(this.v, 1.5);
        this.vl = 0;
        this.crash('fell into the canyon');
        this.g = this.gPeak = 1 + EVAC.per * hit;
        this.gMax = Math.max(this.gMax, this.g);
        this.gT = 6;
        if (this.laps < 99) {
          this.evac = true;
          this.emit('evac', { g: this.g });
        }
        return;
      }
    }
    const over = Math.abs(this.d) - W;
    this._pegs();
    this._bounds(over);
    if (over > 0.45 && T.samp(T.bridgeM, this.s) > 0.5) this.crash('off the boardwalk');
    else if (over > 2 && T.samp(T.edgeM, this.s) > 0.5 && Math.sign(this.d) === T.edge.side)
      this.crash('over the edge');
    const tree = (over > 0.2 || T.among(this.s)) && T.treeHit(this.x, this.z);
    if (tree) {
      const nx = this.x - tree.x,
        nz = this.z - tree.z,
        n = Math.hypot(nx, nz) || 1;
      this.x = tree.x + (nx / n) * ((tree.rad ?? 0.5) + 0.05);
      this.z = tree.z + (nz / n) * ((tree.rad ?? 0.5) + 0.05);
      this._strike(
        nx / n,
        nz / n,
        'a ' + (tree.name || 'tree'),
        tree.name === 'padded block'
          ? SOLID.pad
          : SOLID.hard + (T.course.kind === 'down' ? DOWN.trunk : 0) + (tree.pad ? DOWN.pad : 0),
        SOLID.give,
      );
      if (this.state !== 'ride') return;
    }
    for (const f of T.fences || []) {
      // course netting: it stretches, slows the bike and throws it back
      const lim = W + SOLID.net;
      if (
        T.delta(this.s, f.s0) < 0 ||
        T.delta(f.s1, this.s) < 0 ||
        f.q * this.d < lim ||
        f.q * was > lim + 0.5 ||
        this.y - T.ground(this.x, this.z, this.s) > 1
      )
        continue;
      const th = T.at(this.s).th,
        cx = Math.cos(th),
        cz = -Math.sin(th),
        by = lim - f.q * this.d;
      this.x += cx * f.q * by;
      this.z += cz * f.q * by;
      this.d = f.q * lim;
      this._strike(-f.q * cx, -f.q * cz, 'the netting', SOLID.tear, SOLID.spring);
      if (this.state !== 'ride') return;
    }
    if (this.saveT > 0) this.saveT = Math.max(0, this.saveT - dt);
    {
      const n = hooked(this, dt, this.asked || 0);
      if (n) {
        const why = this.hook.why || this.why;
        this.unsettle(n, -this.hook.q);
        this.why = why;
      }
      if (this.t.chutes) {
        // flying down one saves nothing: it is all paid on landing
        this.owed = Math.min(0.8, (this.owed || 0) + dt);
        if (contact) {
          this._chute(this.owed);
          this.owed = 0;
        }
      }
      tipping(this, dt);
      this._dive(dt, front, contact);
      if (this.state !== 'ride') return;
    }
    this.balance = Math.min(
      100,
      this.balance +
        (this.hook || this.air || this.stalled || this.poise
          ? 0
          : 19 * S.steady * (this.light ? DOWN.back : steep(T) ? 1 : UPRIGHT.back)) *
          dt,
    );
    if (this.balance <= 0) {
      const ahead = this.body && this.body.z > 0.1 && this.v > 4;
      this.fight(
        ahead && !this.hook
          ? 'over the bars'
          : this.hook?.why || (this.stalled ? 'stalled on the climb' : this.why) || 'lost balance',
        ahead && !this.hook,
        this.hook?.hard ? 1 : 0,
      );
    } // which way they go depends on where their weight was
  }

  /** Into something that stays put. Only the speed straight at it counts: square on is a crash, a glancing blow turns the bike along it and rocks the rider. nx, nz: the way it pushes back */
  _strike(nx, nz, what, hard, give) {
    const sx = Math.sin(this.yaw),
      sz = Math.cos(this.yaw),
      vx = sx * this.v + sz * this.vl,
      vz = sz * this.v - sx * this.vl,
      into = -(vx * nx + vz * nz);
    if (into <= 0) return;
    const tx = nz,
      tz = -nx,
      along = vx * tx + vz * tz,
      slid = Math.sign(along) * Math.max(0, Math.abs(along) - into * SOLID.rub),
      x = tx * slid + nx * into * give,
      z = tz * slid + nz * into * give,
      fell = into > hard;
    if (!fell && Math.abs(slid) > 0.5) {
      const e = angDiff(Math.atan2(tx * Math.sign(slid), tz * Math.sign(slid)), this.yaw);
      this.yaw += clamp(e, -0.5, 0.5) * 0.6;
    }
    if (fell) {
      this.grace = 0;
      this.smack = into; // how much it hurts
      this.crash('hit ' + what);
    }
    const fx = Math.sin(this.yaw),
      fz = Math.cos(this.yaw);
    this.v = Math.max(0, x * fx + z * fz);
    this.vl = clamp(x * fz - z * fx, -2, 2);
    if (fell) return;
    if (into > 0.4 && this.time - (this.struck ?? -9) > 0.35) {
      const k = clamp(into / hard, 0.15, 1);
      this.struck = this.time;
      this.why = 'clipped ' + what;
      this.shove = Math.sign(this.vl || 1) * k;
      this.unsettle(6 + 40 * k);
      this.emit('clip', { k, what });
    }
  }

  _obstacles(env) {
    const T = this.t,
      sx = Math.sin(this.yaw),
      sz = Math.cos(this.yaw),
      wx = this.x + sx * 0.7,
      wz = this.z + sz * 0.7; // front wheel
    this.why =
      this.sliding === 'front'
        ? 'front wheel washed out'
        : this.sliding === 'rear'
          ? 'rear wheel slid out'
          : 'lost balance';
    for (const r of T.near(T.rockB, this.s)) {
      const dx = r.x - wx,
        dz = r.z - wz;
      if (dx * dx + dz * dz > (r.r + 0.12) ** 2 || this.time - (this.hit.get(r) ?? -9) < 1) continue;
      this.hit.set(r, this.time);
      const side = dx * sz - dz * sx,
        direct = clamp(1 - Math.abs(side) / (r.r + 0.12), 0, 1),
        big = r.r / 0.5,
        sev = this.v * big * (0.35 + 0.65 * direct);
      this.why = 'bounced off a rock';
      this.emit('rock', { sev });
      this.bump = Math.max(this.bump, Math.min(0.5, sev * 0.05)); // the wheel really climbs it: the suspension and the slope do the rest
      if (this.grace <= 0) this.loose += Math.max(0, sev * (1.35 - 0.5 * this.brace) - 3.6) * 0.11 * this.setup.nerve; // a hard, square hit tears at the hands
      if (sev > NOSE.from)
        this.pitchOver(
          (sev - NOSE.from) * NOSE.rock * direct * this.rough * (this.braking ? 1.4 : 1),
          'front wheel stopped by a rock',
        );
      if (sev > ROCK.from) {
        const n = (sev - ROCK.from) * ROCK.cost * (1.3 - 0.5 * this.brace) * this.rough * (1 + slippery(env) * 0.35);
        this.unsettle(n * (1 - 0.3 * direct));
      }
      this.vl -= Math.sign(side) * (1 - direct) * big * Math.min(this.v, 6) * 0.22; // a glancing hit is shed to the side
      if (r.h > 0.2 && direct > 0.55 && this.v < 2.6) {
        this.v *= 0.15;
        this.vl -= Math.sign(side || 1) * 0.7;
        this.unsettle(9);
      } // too tall to roll up this slowly: it stops the wheel
      else {
        this.v *= 1 - 0.2 * direct * Math.min(big, 1);
        if (this.body) this.body.vz += this.v * direct * Math.min(1, r.h / 0.35) * 0.1;
      } // the front wheel hangs up for a moment and the body keeps going
      // A sharp edge cuts: even a moderate hit can do it. Tough casings and firm tyres help.
      if (
        r.sharp &&
        direct > 0.2 &&
        this.v > 2.2 &&
        this.grace <= 0 &&
        this.rng() < clamp(0.22 + (this.v - 2.2) / 9, 0, 0.85) * FLATS * this.setup.puncture
      )
        return this.cut(this.rng() < this.setup.frontShare ? 'front' : 'rear');
      // Square, fast hits on real rocks pinch the tube. Glancing or slow ones never do.
      if (
        r.r > 0.28 &&
        direct > 0.45 &&
        this.v > 4.5 &&
        this.grace <= 0 &&
        this.rng() < clamp((this.v - 3.5) / 9, 0, 0.8) * direct * big * FLATS * this.setup.puncture
      )
        return this.cut(this.rng() < this.setup.frontShare ? 'front' : 'rear');
    }
    for (const r of T.near(T.rootB, this.s)) {
      const c = T.at(r.s),
        rel = this.d - r.d;
      if (Math.abs(rel) > r.len / 2) continue;
      const along = (wx - c.x) * Math.sin(c.th) + (wz - c.z) * Math.cos(c.th) - (T.rootAt(r, rel)[0] - r.s);
      if (Math.abs(along) > 0.16 || this.time - (this.hit.get(r) ?? -9) < 1.5) continue;
      const fat = clamp(T.rootLie(r, (rel + r.len / 2) / r.len, r.len).rad / 0.062, 0.2, 1.5); // worn thin on the race line, thick beside it
      this.hit.set(r, this.time);
      this.bump = Math.max(this.bump, (0.1 + this.v * 0.02) * fat);
      this.v *= 1 - 0.016 * fat;
      const commit = Math.abs(this.steer) + (this.braking ? 0.9 : 0) + (this.sprinting ? 0.7 : 0), // anything but rolling straight
        slick = 1 / gripOf(this.setup, 1, 0); // worn-smooth rubber has nothing to bite with
      this.emit('root', { wet: env.wet });
      // which way the root lies here against the way the tyre is going
      const p = T.rootAt(r, clamp(rel - 0.1, -r.len / 2, r.len / 2)),
        q = T.rootAt(r, clamp(rel + 0.1, -r.len / 2, r.len / 2)),
        long = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1,
        e = angDiff(this.yaw, c.th) + Math.atan2(this.vl, Math.max(this.v, 1)),
        ts = (q[0] - p[0]) / long,
        td = (q[1] - p[1]) / long,
        cross = Math.cos(e) * td - Math.sin(e) * ts,
        square = Math.abs(cross),
        clean = lerp(BARK.dry, BARK.wet, slippery(env)),
        flat = smooth((clean - square) / (clean - BARK.full)),
        away = Math.sign(cross * (Math.cos(e) * ts + Math.sin(e) * td)) || 1, // the side the root leads to
        k = clamp(
          flat *
            smooth((this.v - 2) / 6) *
            (0.12 + 0.88 * slippery(env)) *
            slick *
            (1 + commit * 0.5) *
            Math.min(fat, 1.2),
          0,
          1.3,
        );
      if (k > 0.04)
        this._slither(
          k,
          away,
          env.ice > 0.5 ? 'slipped on icy roots' : env.snow > 0.5 ? 'slipped on snowy roots' : 'slipped on wet roots',
        );
      else if (slippery(env) > 0.35 && commit > 0.3) {
        // met squarely it is only a bump, unless they are braking or turning hard on it
        this.why =
          env.ice > 0.5 ? 'slipped on icy roots' : env.snow > 0.5 ? 'slipped on snowy roots' : 'slipped on wet roots';
        this.rootSlip = 0.1;
        this.unsettle((commit - 0.3) * BARK.square * slick * slippery(env) * this.v * fat);
      }
    }
    this._rails(env, wx, wz);
  }
  /** Help for whoever plays: how much of it there is right here, from 0 to 1. On a berm, both wheels down, and not while they steer out of the bend, which means they want something else. */
  _carving() {
    const b = this.carve ? this.t.samp(this.t.berm, this.s) : 0;
    if (Math.abs(b) < 0.12 || this.airT > 0.1 || this.steer * -Math.sign(b) > 0.25) return 0;
    return smooth((Math.abs(b) - 0.12) / 0.4) * smooth((this.v - 3) / 3);
  }
  /** The bike carves part of the bend by itself and settles on the good line, a third of the way up the bank */
  _carve(dt) {
    const k = this._carving(),
      T = this.t;
    if (!k) return;
    const side = -Math.sign(T.samp(T.berm, this.s)),
      goal = T.at(this.s).th + clamp((side * CARVE.at * T.width(this.s) - this.d) * 0.09, -0.25, 0.25);
    this.yaw -= side * Math.abs(T.samp(T.k, this.s)) * this.v * CARVE.turn * k * dt;
    this.yaw -= clamp(angDiff(this.yaw, goal), -0.35, 0.35) * CARVE.line * k * dt;
  }
  /** The banks of a downhill hold on to a bike: drift up towards the rim and the slope turns it back along the trail, instead of being a ramp into the woods. */
  _cradle(dt) {
    const T = this.t,
      b = T.samp(T.berm, this.s);
    if (
      !T.fast ||
      Math.abs(b) < 0.12 ||
      this.airT > 0.45 ||
      T.features.some(
        (f) => ['jump', 'double', 'drop', 'slab'].includes(f.type) && this.s > f.s0 - 2 && this.s < f.s1 + 24,
      )
    )
      return;
    const side = -Math.sign(b),
      W = T.width(this.s),
      u = (side * this.d) / W;
    if (this.airT > 0 && u > -0.6) this.vy -= CRADLE.press * dt;
    if (u < CRADLE.from || u > 1.7) return; // arms and legs push the tyres down into the bank
    const w = smooth((u - CRADLE.from) / (1 - CRADLE.from)) * Math.min(1, Math.abs(b) * 1.6),
      e = angDiff(this.yaw, T.at(this.s).th),
      out = side * e;
    if (out > -0.06) this.yaw -= side * Math.min(out + 0.06, 1) * Math.min(1, CRADLE.hold * w * dt);
    if (side * this.vl > 0) this.vl *= 1 - Math.min(1, CRADLE.hold * w * dt);
  }
  /** Roots along the trail. Cross one at a good angle and the wheel climbs over. Drift onto it nearly parallel and the tyre rides the bark: it is dragged along the root and slides off. */
  _rails(env, wx, wz) {
    const T = this.t;
    let q = null;
    for (const o of T.rails) {
      if (Math.abs(T.delta(o.s, this.s)) > o.len / 2 + 1.5) continue;
      q ||= T.project(wx, wz, this.s, 5);
      const x = T.delta(q.s, o.s);
      if (Math.abs(x) > o.len / 2) continue;
      const off = q.d - T.railD(o, x),
        was = o === this.railO ? this.railOff : off;
      this.railO = o;
      this.railOff = off;
      if ((Math.abs(off) > o.r + 0.03 && off * was > 0) || this.time - (this.hit.get(o) ?? -9) < 0.8) continue;
      this.hit.set(o, this.time);
      const lie = Math.atan(T.railSlope(o, x)),
        rel = angDiff(this.yaw, T.at(q.s).th) - lie,
        flat = clamp(1 - Math.abs(rel) / RAIL.clean, 0, 1);
      const commit = 1 + (this.braking ? 0.7 : 0) + (this.sprinting ? 0.35 : 0),
        slick = clamp(1 / gripOf(this.setup.lead, slippery(env), 0), 0.8, 1.6);
      const k = clamp(
        Math.sqrt(flat) *
          smooth((this.v - RAIL.from) / RAIL.span) *
          (RAIL.dry + RAIL.wet * slippery(env)) *
          slick *
          commit,
        0,
        1.3,
      );
      this.bump = Math.max(this.bump, 0.12 + this.v * 0.02);
      this.emit('root', { wet: env.wet });
      if (k < 0.04) continue;
      const away = Math.sign(off) || Math.sign(rel) || 1;
      this._slither(k, away, 'front wheel slid on a root', RAIL.cost + RAIL.spill * k); // turned along the root, then spat off its side
    }
  }
  /** The front tyre starts to slide along a root. A worse slide takes over from a lesser one; they do not add up. */
  _slither(k, away, why, cost = BARK.cost * BARK.time * 0.75) {
    this.emit('rail', { k });
    if (this.railT > 0 && this.railK >= k) return;
    const left = BARK.time * (0.4 + 0.6 * Math.min(1, k));
    Object.assign(this, {
      railK: Math.min(1, k),
      railT: left,
      railSide: away,
      railWhy: why,
      railCost: (k * cost) / left,
    });
  }
  /** Sliding along it: every moment costs balance, more with the brakes on. Off the root with some left, the tyre grips again and they ride on. */
  _slide(dt) {
    if (!(this.railT > 0)) return;
    const k = this.railK,
      side = this.railSide;
    this.slipF = Math.max(this.slipF, 1.6 * k);
    this.yaw += side * k * BARK.turn * dt;
    this.vl += side * k * BARK.push * dt;
    this.why = this.railWhy;
    this.unsettle(this.railCost * (this.braking ? 1.25 : 1) * dt, -side); // the wheel goes one way, the rider the other
  }

  _crash(dt) {
    const T = this.t,
      W = T.width(this.s),
      go = this.stage === 'run' || this.stage === 'jump';
    this.pedalling = this.sprinting = this.braking = false;
    this.cadence = 0;
    this.lean *= 1 - 6 * dt;
    let there = true;
    if (!go) {
      // the bike slides to a stop on its own
      this.v = Math.max(0, this.v - (this.flip && this.stateT < 0.5 ? 1.5 : 9) * dt);
      this.vl *= 1 - 5 * dt;
      const sx = Math.sin(this.yaw),
        sz = Math.cos(this.yaw),
        solid = T.treeHit(this.x + sx * 0.5, this.z + sz * 0.5),
        side = this.flip ? this.vl : 0;
      if (!solid) {
        this.x += (sx * this.v + sz * side) * dt;
        this.z += (sz * this.v - sx * side) * dt;
      }
      this.pitch = lerp(this.pitch, 0, 4 * dt);
    } else {
      // pushed at a run towards a spot a little way up the trail, on the safe side if there is a drop
      const lip = T.features.find((f) => {
          const x = f.type === 'drop' ? T.delta(f.s1, this.s) : -9;
          return x > -1 && x < 9;
        }),
        side = lip ? lip.safe * Math.max(W * 0.72, T.fast ? 1.95 : 0) : clamp(this.d, -W * 0.5, W * 0.5),
        p = T.at(this.s + 2.6, side),
        a = Math.atan2(p.x - this.x, p.z - this.z);
      there = Math.abs(this.d) < W * 0.8 && (!lip || this.d * lip.safe > T.ramp + 0.1);
      this.vl = 0;
      this.v += clamp((there ? JOG.last : JOG.push) - this.v, -6 * dt, 7 * dt);
      this.yaw += clamp(angDiff(a, this.yaw), -5 * dt, 5 * dt);
      this.x += Math.sin(a) * this.v * dt;
      this.z += Math.cos(a) * this.v * dt;
      this.crank += this.v * 2.6 * dt;
      const tree = T.treeHit(this.x, this.z, 0.5);
      if (tree) {
        const nx = this.x - tree.x,
          nz = this.z - tree.z,
          n = Math.hypot(nx, nz) || 1,
          q = (tree.rad ?? 0.5) + 0.02;
        this.x = tree.x + (nx / n) * q + (nz / n) * dt * 2;
        this.z = tree.z + (nz / n) * q - (nx / n) * dt * 2;
      } // round it, not through it
      this.pitch = lerp(
        this.pitch,
        Math.atan(this._slope(Math.sin(this.yaw), Math.cos(this.yaw))),
        Math.min(1, 8 * dt),
      );
    }
    vertical(this, T.ground(this.x, this.z, this.s), dt);
    if (this.stage === 'run' && this.stageT > 10) {
      this.reset();
      this.emit('remount');
      return;
    } // hopelessly wedged
    if (this.evac) {
      this.stage = 'tumble';
      this.stageT += dt;
      return;
    } // staying down until the helicopter comes
    if (recover(this, dt, there)) {
      this.state = 'ride';
      this.stateT = 0;
      this.balance = 100;
      this.dab = this.stallT = this.poise = this.legs = this.press = 0;
      this.stalled = false;
      this.line = null;
      this.grace = 1.6;
      this.vl = 0;
      this.steer = this.w = this.slipF = this.tilt = this.keyed.at = this.keyed.v = 0;
      this.sliding = '';
      this.body = null;
      this.loose = 0;
      this.emit('remount');
    }
  }
  /** Stand still with a broken bike and the rider sets about fixing it. Slower than a mechanic, but there is no running. Set off again and what is done so far stays done. */
  _mend(dt, inp) {
    this.still = inp.pedal || this.v > 0.3 ? 0 : (this.still || 0) + dt;
    const was = this.mending;
    this.mending = this.still > 0.35;
    if (!this.mending) return false;
    const all = mendTime(this),
      before = this.mend / all;
    if (!was) this.emit('mend', { wheel: this.flat, left: all - this.mend });
    this.mend += dt;
    const k = this.mend / all;
    this.v = this.vl = 0;
    this.sprinting = this.pedalling = this.braking = false;
    this.cadence = 0;
    this.steer = 0;
    this.lean *= 1 - 6 * dt;
    vertical(this, this.t.ground(this.x, this.z, this.s), dt);
    if (k > 0.42 && k < 0.82 && Math.floor((k * all) / 0.62) !== Math.floor((before * all) / 0.62))
      this.emit(this.flat === 'chain' ? 'link' : 'pump');
    if (k >= 1) {
      this.mending = false;
      this.mend = this.still = 0;
      this.gear = firstGear(this);
      this.balance = 100;
      if (this.flat !== 'chain') this.limp = null;
      this.emit('fixed', { wheel: this.flat, self: true });
      this._remount();
    }
    return true;
  }
  /** back on with a running jump */
  _remount() {
    this.state = 'crash';
    this.stage = 'jump';
    this.stateT = this.stageT = 0;
    this.flip = false;
  }
  _run(dt, inp, env) {
    if (this._mend(dt, inp)) return;
    if (this.limp && this.flat !== 'chain' && inp.pedal) {
      this.mending = false;
      this._remount();
      return;
    } // enough of that: ride on as it is
    this.cadence = 0;
    this.pedalling = this.braking = false;
    this.sprinting = !!inp.sprint && !!inp.pedal && this.stamina > 1 && !this.tired && !this.bonked;
    const slope = this._slope(Math.sin(this.yaw), Math.cos(this.yaw)),
      max = inp.pedal
        ? (this.sprinting ? 5.8 : 4.3) * (this.tired || this.bonked ? 0.7 : 1) * (1 - clamp(slope, -0.1, 0.4))
        : 0;
    if (this.sprinting) this.stamina -= 12 * dt;
    else if (inp.pedal) this.stamina -= 2.5 * dt;
    this.v += clamp(max - this.v, -7 * dt, 5 * dt);
    if (inp.brake || inp.brakeF || inp.brakeR) this.v = Math.max(0, this.v - 8 * dt);
    const str = inp.steer ?? (inp.left ? 1 : 0) - (inp.right ? 1 : 0);
    this.steer = lerp(this.steer, str, 8 * dt);
    this.yaw += this.steer * 2.4 * dt;
    this.vl *= 1 - 8 * dt;
    this.lean = lerp(this.lean, 0, 6 * dt);
    this.pitch = lerp(this.pitch, Math.atan(slope), 8 * dt);
    this.crank += this.v * 1.7 * dt;
    this.x += Math.sin(this.yaw) * this.v * dt;
    this.z += Math.cos(this.yaw) * this.v * dt;
    const tree = this.t.treeHit(this.x, this.z, 0.6);
    if (tree) {
      const nx = this.x - tree.x,
        nz = this.z - tree.z,
        n = Math.hypot(nx, nz) || 1;
      const q = (tree.rad ?? 0.6) + 0.02;
      this.x = tree.x + (nx / n) * q;
      this.z = tree.z + (nz / n) * q;
    }
    vertical(this, this.t.ground(this.x, this.z, this.s), dt);
    const zone = this.t.zoneAt(this.s);
    if (zone && this.s >= zone.s0 + BAY && Math.abs(this.d) < this.t.width(this.s) + 4) {
      this.state = 'service';
      this.mending = false;
      this.stateT = 0;
      this.v = 0;
      this.sprinting = false;
      this.emit('service');
    }
  }
  _service(dt) {
    this.v = 0;
    this.steer = 0;
    vertical(this, this.t.ground(this.x, this.z, this.s), dt);
    if (this.stateT >= TIMES.service) {
      this.state = 'ride';
      this.stateT = 0;
      this.gear = firstGear(this);
      this.balance = 100;
      this.grace = 1;
      if (this.flat !== 'chain') this.limp = null;
      this.emit('fixed', { wheel: this.flat });
    }
  }
}

/** Two riders in the same space. A hard hit takes both down; a gentle one is a shoulder-to-shoulder scrap. */
// Riding side by side is not a fight: a shove needs somebody pushing in at least this fast (m/s, sideways).
export const CONTACT = { long: 1.4, wide: 0.78, hard: 3.2, both: 4.3, push: 0.6 }; // both: from this closing speed the rider who is hit goes down too
/** Downhill course limits: how far (m) past the edge still counts as on it, how close to the place they left it a rider has to come back, and how far they get off it before they are taken back */
export const LIMIT = { free: 0.75, near: 4, far: 25 };
/** Marker poles: how near (m) the bars reach one, the sideways push (m/s) and turn (rad) back to the trail at full speed, the share of speed and the balance it costs */
export const PEG = { reach: 0.42, push: 1.5, turn: 0.1, slow: 0.06, cost: 16 };
/** the pole this rider's bars or front wheel are up against */
const touching = (r) => {
  if (r.y - r.t.ground(r.x, r.z, r.s) > 0.7) return null; // over the top of it
  const x = r.x + Math.sin(r.yaw) * 0.5,
    z = r.z + Math.cos(r.yaw) * 0.5;
  return r.t.near(r.t.pegB, r.s).find((p) => Math.hypot(p.x - x, p.z - z) < PEG.reach);
};
/** `hit` is what draws it: pushed over the way the rider was going, `n` counts the hits */
const bend = (r, peg, k) => {
  peg.hit = { x: Math.sin(r.yaw), z: Math.cos(r.yaw), k, n: (peg.hit?.n || 0) + 1 };
};
const SOLID = { hard: 3.4, pad: 6, give: 0.18, rub: 0.35, net: 1.4, tear: 5, spring: 0.35 }; // trees and netting: the speed straight at them that ends in a crash, how much of it comes back, how much they scrape off
// Wheels: two tyres meet when their axles are this close, and side by side when their middles are this near.
export const WHEEL = { reach: 0.87, wide: 0.1, hard: 3.2 };
/** The front wheel of `back` against the rear wheel of `front`. Running into it from behind buzzes the tyres; drifting across it from the side sweeps the front
 *  wheel away. The rider behind always gets the worst of it. Returns what happened: { k: 0..1, first, hard, side } or null. */
export function wheels(back, front, dt, calm = false) {
  const T = back.t,
    ds = T.delta(front.s, back.s),
    was = back.nose;
  back.buzz = Math.max(0, (back.buzz || 0) - dt / 2);
  const gone = () => {
    if (was?.of === front) back.nose = null;
    return null;
  };
  if (
    ds < 0.4 ||
    ds > 2.8 ||
    back.state !== 'ride' ||
    front.state !== 'ride' ||
    Math.abs(back.y - front.y - (ds > 1 ? T.surf(back.s, back.d) - T.surf(front.s, front.d) : 0)) > 0.45
  )
    return gone();
  const sx = Math.sin(front.yaw),
    sz = Math.cos(front.yaw),
    dx = front.x - sx * front.frame.b - back.x - Math.sin(back.yaw) * back.frame.a,
    dz = front.z - sz * front.frame.b - back.z - Math.cos(back.yaw) * back.frame.a;
  const lon = dx * sx + dz * sz,
    lat = dz * sx - dx * sz,
    prev = was?.of === front ? was : null,
    on = Math.abs(lon) < WHEEL.reach && Math.abs(lat) < WHEEL.wide; // lat > 0: my wheel is on the left of theirs
  const side = on ? (prev?.on ? prev.side : !!prev && Math.abs(prev.lon) < WHEEL.reach) : false,
    q = (prev?.on ? prev.q : Math.sign(prev?.lat || lat)) || 1;
  back.nose = { of: front, lon, lat, on, side, q };
  if (!on) return null;
  const first = !prev?.on,
    closing = Math.max(0, back.v - front.v),
    drift = prev ? Math.abs(lat - prev.lat) / dt : 0,
    quiet = calm || back.grace > 0 || front.grace > 0 || back.peace > 0 || front.peace > 0;
  const move = (o, by) => {
    if (o.unsettle) {
      const th = T.at(o.s).th;
      o.x += Math.cos(th) * by;
      o.z -= Math.sin(th) * by;
    } else {
      const W = T.width(o.s) - 0.15;
      o.d = clamp(o.d + by, -W, W);
    }
  }; // by > 0: to the left
  if (side) {
    const gap = WHEEL.wide - q * lat;
    move(back, q * gap * 0.7);
    move(front, -q * gap * 0.3);
  } // tyres can't pass through each other
  else {
    if (first) front.v += Math.min(closing, 4) * 0.15;
    back.v = Math.min(back.v, Math.max(0, front.v - (WHEEL.reach - lon) * 2.5));
  }
  if (quiet || (!first && back.buzz > 0)) return null;
  if (first && !side && closing > WHEEL.hard) {
    const p = Math.min(closing, 8);
    back.v = Math.max(0, back.v - p * 0.55);
    front.v += p * 0.3;
    back.buzz = front.buzz = HOOK.last;
    return { k: clamp(closing / WHEEL.hard, 1, 1.5), first, hard: true, both: closing > CONTACT.both, side, q };
  } // the push goes into whoever is in front
  back.buzz = 0.22;
  const k = side
    ? clamp(0.35 + Math.min(drift, 3) * 0.2, 0.35, 0.9)
    : clamp(closing / WHEEL.hard, first ? 0.12 : 0.05, 1);
  const hurt = (o, n, s) => {
      if (o.unsettle) return o.unsettle(n, s);
      o.balance -= n;
      tipped(o, n, s);
    },
    kick = (o, by) => {
      if (o.unsettle) o.vl += by;
      else o.knock = (o.knock || 0) + by;
      o.twitch = Math.max(o.twitch || 0, k);
    };
  hurt(back, side ? 16 + 34 * k : 6 + 44 * k, -q);
  hurt(front, side ? 5 + 14 * k : 3 + 30 * k, q);
  hook(back, q, 0.12 + 0.2 * k, false); // the bars twitch round, and what that takes comes on top
  kick(back, q * (side ? 0.5 + 0.7 * k : 0.8 * k));
  kick(front, -q * (side ? 0.25 * k : 0.7 * k));
  back.shove = q * k * 0.6;
  front.shove = -q * k * 0.5;
  return { k, first, hard: false, side, q };
}
/** Player and rival, whichever way round their wheels meet. */
function wheelTouch(me, r, dt) {
  const down = (q) => {
    r.state = 'crash';
    r.stateT = 0;
    r.fallSide = q;
    r.balance = 100;
    r.sprinting = false;
    r.peace = TIMES.crash + 2.5;
  };
  for (const mine of [true, false]) {
    const w = mine ? wheels(me, r, dt) : wheels(r, me, dt);
    if (!w) continue;
    const q = mine ? w.q : -w.q;
    if (w.hard) {
      // Nobody is on the ground yet: the front wheel of the one behind is knocked round and they start to go. The one in front is shunted and has to hold on.
      const said = mine ? `tangled with ${r.name}` : `${r.name} ran into your rear wheel`,
        [back, front] = mine ? [me, r] : [r, me];
      r.touching = true;
      hook(back, w.q, clamp(w.k, 1, 1.5), true, said);
      if (w.both) hook(front, -w.q, 1, true, said, true);
      else if (mine) {
        r.balance -= 38;
        tipped(r, 38, w.q);
        r.twitch = 1;
      } else {
        me.why = said;
        me.shove = -q;
        me.vl -= q * 0.8;
        me.unsettle(38, w.q);
      }
      me.emit('wheel', { k: 1, first: true, mine, side: w.side, name: r.name });
      return true;
    }
    me.why = mine ? `touched ${r.name}'s rear wheel` : `${r.name} clipped your rear wheel`;
    me.emit('wheel', { k: w.k, first: w.first, mine, side: w.side, name: r.name });
    if (r.balance <= 0) {
      down(Math.sign(r.lop) || -q);
      me.emit('msg', { text: `${r.name} goes down` });
    }
  }
  return false;
}
export function contact(me, r, dt) {
  const T = me.t,
    ds = T.delta(r.s, me.s),
    dd = r.d - me.d,
    q = dd >= 0 ? 1 : -1;
  r.clash = Math.max(0, (r.clash ?? 0) - dt);
  if (wheelTouch(me, r, dt)) return;
  const near =
    me.state === 'ride' && Math.abs(ds) < CONTACT.long && Math.abs(dd) < CONTACT.wide && Math.abs(r.y - me.y) < 0.9;
  if (!near) {
    if (Math.abs(ds) > 2 || Math.abs(dd) > 1) r.touching = false;
    return;
  }
  const e = angDiff(me.yaw, T.at(me.s).th),
    side = me.v * Math.sin(e) + me.vl; // my speed towards the left of the trail
  const along = Math.abs(ds) > 0.6 ? Math.max(0, Math.sign(ds) * (me.v * Math.cos(e) - r.v)) : 0,
    across = Math.max(0, q * (side - (r.dv || 0)));
  const hit = Math.hypot(along, across * 1.3),
    fresh = !r.touching;
  if (hit > CONTACT.hard && !r.touching) {
    // only the first touch counts as a hit; leaning on each other does not
    if (me.grace > 0) {
      r.touching = true;
      return;
    }
    const down = r.state === 'crash',
      both = hit > CONTACT.both,
      mine = both || down || (along > across ? ds > 0 : false),
      theirs = !down && (both || !mine),
      push = Math.sign(ds) * Math.min(along, 8); // from behind: whoever ran in falls. From the side: whoever was hit does
    r.touching = true;
    me.v = Math.max(0, me.v - push * 0.5);
    if (!down) {
      r.v = Math.max(0, r.v + push * 0.3);
      r.knock = (r.knock || 0) + q * across * 0.5;
    }
    me.vl -= q * across * 0.4;
    if (mine) {
      if (down) {
        me.crash(`rode into ${r.name}`);
        me.fallSide = -q;
      } else hook(me, q, clamp(hit / CONTACT.hard, 1, 1.5), true, `tangled with ${r.name}`);
    } else {
      me.why = `tangled with ${r.name}`;
      me.shove = -q;
      me.unsettle(34, -q);
      me.emit('shoulder', { k: 1, name: r.name });
    }
    if (theirs) {
      hook(r, -q, clamp(hit / CONTACT.hard, 1, 1.5), true);
    } else if (!down) {
      r.balance -= 34;
      tipped(r, 34, q);
    }
    return;
  }
  r.touching = true;
  if (r.state === 'crash') {
    if (fresh && me.v > 1.5) {
      me.bump = Math.max(me.bump, 0.25);
      me.v *= 0.8;
      me.why = `rode over ${r.name}`;
      me.unsettle(12 + 5 * me.v);
      me.emit('shoulder', { k: 0.5, name: r.name });
    }
    me.v *= 1 - 2 * dt;
    return;
  } // over legs, wheels and handlebars
  // shoulders: they spring apart, whoever steers in pushes harder, and each shove rocks both riders
  const W = T.width(r.s),
    into = clamp(me.steer * q, 0, 1),
    p = T.at(me.s),
    give = 1 - Math.abs(dd) / CONTACT.wide;
  r.d = clamp(r.d + q * (1 + 2.2 * into) * (0.3 + 2.4 * give) * dt, -W + 0.15, W - 0.15);
  const back = (1.5 - 0.7 * into) * (0.3 + 2.4 * give) * dt;
  me.x -= Math.cos(p.th) * q * back;
  me.z += Math.sin(p.th) * q * back;
  if (ds > 0.5 && me.v > r.v) me.v = Math.max(r.v, me.v - 6 * dt);
  const press = Math.max(0, q * side) + Math.max(0, -q * (r.aim || 0));
  if (r.clash > 0 || press < CONTACT.push) return;
  r.clash = 1;
  const k = clamp(0.25 + press * 0.3, 0.35, 1);
  me.shove = -q * k;
  r.shove = q * k;
  me.unsettle(7 + 9 * k, -q);
  r.balance -= 6 + 20 * into;
  tipped(r, 6 + 20 * into, q);
  me.vl -= q * (0.2 * k + 0.35 * across);
  r.knock = (r.knock || 0) + q * 0.4 * across;
  /* what one loses sideways the other gains */ if (Math.abs(ds) < 0.45 && k > 0.55) {
    me.yaw -= q * 0.045 * k;
    me.v *= 1 - 0.04 * k;
    r.v *= 1 - 0.04 * k;
  }
  /* bar against bar */ me.emit('shoulder', { k, name: r.name });
  if (r.balance <= 0) {
    r.state = 'crash';
    r.stateT = 0;
    r.fallSide = q;
    r.balance = 100;
    me.emit('msg', { text: `${r.name} goes down` });
  }
}

/** Rivals among themselves: they lean on each other, trade shoulder bumps, and whoever is worn down goes over. Returns those who fell. */
export function rub(rivals, dt, calm = false) {
  const fell = [],
    drop = (r, q) => {
      r.state = 'crash';
      r.stateT = 0;
      r.fallSide = q;
      r.balance = 100;
      r.sprinting = false;
      r.mark = null;
      r.peace = TIMES.crash + 2.5;
      fell.push(r);
    };
  for (const r of rivals) {
    r.peace = Math.max(0, (r.peace || 0) - dt);
    if (r.toppled) {
      r.toppled = false;
      r.mark = null;
      r.peace = TIMES.crash + 2.5;
      fell.push(r);
    } // went over by themselves since last time, wheels crossed a moment ago
  }
  for (let i = 1; i < rivals.length; i++)
    for (let j = 0; j < i; j++) {
      const a = rivals[i],
        b = rivals[j],
        ds = a.t.delta(b.s, a.s),
        dd = b.d - a.d;
      {
        // wheels first: they reach further than elbows
        const back0 = ds > 0 ? a : b,
          front0 = back0 === a ? b : a,
          w = wheels(back0, front0, dt, calm);
        if (w) {
          if (w.hard) {
            hook(back0, w.q, w.k, true);
            if (w.both) hook(front0, -w.q, 1, true, '', true);
            else if ((front0.balance -= 38) <= 0) drop(front0, w.q);
            else tipped(front0, 38, w.q);
            continue;
          }
          if (back0.balance <= 0) drop(back0, -w.q);
          if (front0.balance <= 0) drop(front0, w.q);
        }
      }
      if (Math.abs(ds) > CONTACT.long || Math.abs(dd) > CONTACT.wide || Math.abs(a.y - b.y) > 0.9) continue;
      const q = dd > 0 || (dd === 0 && i > j) ? 1 : -1,
        back = ds > 0 ? a : b,
        front = back === a ? b : a,
        closing = back.v - front.v;
      if (a.state !== 'ride' || b.state !== 'ride') {
        const up = a.state === 'ride' ? a : b;
        if (up.state === 'ride') up.v = Math.max(2.2, up.v - 7 * dt);
        continue;
      } // picking a way round someone on the ground
      if (!calm && closing > CONTACT.hard && Math.abs(ds) > 0.6 && !a.peace && !b.peace) {
        const p = Math.min(closing, 8);
        back.v = Math.max(0, back.v - p * 0.5);
        front.v += p * 0.3;
        const to = back === a ? q : -q;
        if (back.hook) continue;
        hook(back, to, clamp(closing / CONTACT.hard, 1, 1.5), true);
        if (closing > CONTACT.both) hook(front, -to, 1, true, '', true);
        else if ((front.balance -= 34) <= 0) drop(front, to);
        continue;
      }
      const give = 1 - Math.abs(dd) / CONTACT.wide,
        push = (2.5 + 9 * give) * dt;
      a.dv = (a.dv || 0) - q * push;
      b.dv = (b.dv || 0) + q * push;
      if (Math.abs(dd) < 0.4 && Math.abs(ds) > 0.3) back.v = Math.max(1.5, back.v - 3 * dt); // no room side by side: the one behind gives way
      if (calm || a.peace || b.peace || Math.abs(ds) > 1.1 || q * ((a.aim || 0) - (b.aim || 0)) < CONTACT.push)
        continue;
      a.fight = (a.fight ?? 0.3) - dt;
      if (a.fight > 0) continue;
      a.fight = 0.5 + a.rng() * 0.35;
      const k = 0.45 + 0.5 * a.rng(),
        w = a.rng();
      a.shove = -q * k;
      b.shove = q * k;
      a.scrap = b.scrap = k;
      a.balance -= 11 + 16 * w;
      b.balance -= 11 + 16 * (1 - w);
      a.dv -= q * 0.35 * k;
      b.dv += q * 0.35 * k;
      const loser = a.balance < b.balance ? a : b;
      if (loser.balance <= 0) {
        const other = loser === a ? b : a;
        drop(loser, loser === a ? -q : q);
        if (other.balance < 12) drop(other, other === a ? -q : q);
      }
    }
  return fell;
}

/** How fast to be going here to still get down to every speed limit ahead when it is wet. On a steep slope wet tyres hardly slow a bike at all, so that has to be done before it. */
function wetPlan(r, wet) {
  if (wet < 0.1) return 99;
  const T = r.t;
  let most = 99,
    gain = 0;
  for (let d = 4; d <= 48; d += 4) {
    const down = clamp((T.samp(T.py, r.s + d - 4) - T.samp(T.py, r.s + d)) / 4, -0.3, 0.6);
    gain += 2 * 4 * clamp(3.6 - 1.7 * wet - 7 * down, 0.2, 4);
    most = Math.min(most, Math.sqrt(T.samp(T.vlim, r.s + d) ** 2 + gain * 1.5));
  }
  return most;
}
/** Is this a place to eat and drink? In an enduro on the way to a stage, never on one; elsewhere uphill, or on the flat if it really has to be. Never downhill. */
export function fuelling(r, urgent = false) {
  const T = r.t;
  if (T.stages.length) return r.s < T.run && T.stages.every(([a, b]) => r.s < a - 9 || r.s > b);
  return (T.samp(T.py, r.s + 4) - T.samp(T.py, r.s - 3)) / 7 > (urgent ? -0.015 : 0.02);
}
/** Eats and drinks when it helps and the riding allows: before running low, on a climb or between two stages, on a calm piece of trail, and never so early that some is wasted. Really dry or empty, it doesn't wait for a slow moment. */
export function nibble(r) {
  if (r.light || r.action || r.state !== 'ride' || r.air || r.finished) return;
  const T = r.t,
    top = T.stages.length ? 12 : 0, // the next chance is a whole stage away
    thirsty = r.water < 62 + top && r.sips,
    hungry = r.energy < 68 + top && r.snacks && !(r.eatLeft > 0);
  if (!thirsty && !hungry) return;
  const urgent = (thirsty && r.water < 32) || (hungry && r.energy < 35),
    busy = r.braking || r.sprinting || Math.abs(r.w || 0) > 0.35 || r.v > 9;
  if (
    !fuelling(r, urgent) ||
    ['rocks', 'roots', 'drop', 'steps', 'jump', 'double', 'chute'].some((k) => T.inFeature(k, r.s)) ||
    (busy && !urgent)
  )
    return;
  thirsty && (r.water < 32 || !hungry || r.water < r.energy) ? r.drink() : r.eat();
}
/** Inputs that ride the course sensibly. Used by the tests, the menu demo and the cool-down after the finish. */
export function autopilot(r, env, pace = 1) {
  const T = r.t,
    look = (2.2 + r.v * 0.55) * clamp(T.width(r.s) / 1.8, 0.72, 1), // on a narrow trail looking far ahead cuts the corners
    s = r.s + look;
  const lip = T.features.find((f) => {
    if (f.type !== 'drop' || r.v > DROP.speed + 1.2) return false;
    const x = T.delta(f.s1, r.s);
    return x > -4 && x < 13;
  }); // slow to a drop: take the roll-down
  const cn = T.canyon,
    gapIn = cn ? T.delta(cn.s0 + cn.up, r.s) : 99,
    near = gapIn < 26 && gapIn > -cn?.top - 2;
  if (near && gapIn > 11)
    r.ledge = slippery(env) > 0.25 || Math.sqrt(r.v * r.v + 2 * (gapIn - 6) * 2.4) < CANYON.need + 0.3;
  const ledge = near && r.ledge; // jump it or creep round: made up in time, then stuck to
  const target = T.at(
    s,
    ledge
      ? cn.safe * (T.width(s) - CANYON.ledge / 2 + 0.05)
      : lip
        ? lip.safe * (T.fast ? 1.9 : 1.35)
        : T.samp(T.rockM, s) > 0.1 || T.inFeature('rocks', s) || T.inFeature('roots', s) || T.among(s)
          ? T.line(s)
          : T.lane(s),
  );
  const e = angDiff(Math.atan2(target.x - r.x, target.z - r.z), r.yaw),
    lim =
      Math.min(
        ledge ? 6 : 99,
        T.samp(T.vlim, r.s + r.v * 0.25),
        wetPlan(r, slippery(env) + FROST.plan * Math.max(env.snow || 0, env.ice || 0)),
      ) *
      (1 - 0.2 * slippery(env)) *
      (Math.abs(r.d) > T.width(r.s) && r.v > 5 ? 0.72 : 1) * // off the trail: slow down first, then steer back
      pace;
  const cad = (r.v / gearsOf(r)[r.gear]) * 60;
  r._sh = (r._sh ?? 0) - 1;
  if (r._sh <= 0 && !(r.strain > 0.9)) {
    if (cad > 98) {
      r.shift(1);
      r._sh = 25;
    } else if (cad < 68) {
      r.shift(-1);
      r._sh = 25;
    }
  }
  const thirsty = r.water < 62 && r.sips,
    hungry = r.energy < 60 && r.snacks;
  if (
    (thirsty || hungry) &&
    (!T.stages.length || fuelling(r)) &&
    r.v < 9 &&
    Math.abs(e) < 0.1 &&
    !T.inFeature('rocks', r.s) &&
    !T.inFeature('roots', r.s)
  )
    thirsty ? r.drink() : r.eat();
  // on slippery ground turning the bars further only makes the front tyre plough: ask for what it can hold
  const most = r.v > 4 && r.feltF ? clamp((1.02 * r.feltF * (r.frame.a + r.frame.b)) / r.frame.b / 9.3, 0.45, 1) : 1;
  return {
    steer: clamp(e * (2.2 + r.v * 0.28), -most, most),
    pedal: r.v < lim - 0.2,
    brake: r.v > lim + 0.6,
    sprint: false,
  };
}

/** A computer rider: follows the course by distance, using the same forces as the player. */
// Arms out at the line: only for the winner, and only with this many seconds in hand over whoever is behind, or nobody there at all. They look over a shoulder first. Second and third react once they are over it.
export const JOY = { gap: 2, before: 14, hold: { look: 1, win: 5.5, angry: 2.8, yes: 1.9 }, yes: 0.6 };
/** where a rider looks: along the trail and into the next corner, not straight over the front wheel. How far the head is turned from the way the bike points (radians, + to the left); further ahead the faster they go */
export const LOOK = { least: 5, far: 17, most: 0.95 };
export function cornering(r) {
  if (r.state !== 'ride' || !r.t?.at) return 0;
  const p = r.t.at(r.s + clamp(3.5 + r.v * 0.95, LOOK.least, LOOK.far), (r.d || 0) * 0.4);
  return clamp(angDiff(Math.atan2(p.x - r.x, p.z - r.z), r.yaw), -LOOK.most, LOOK.most) * clamp(r.v / 2.5, 0, 1);
}
/** The look back over the shoulder as the rider sees it: how far round the head is (radians, + to the left). Round quickly, a moment to see who is there, and forward again */
export const backward = (r) =>
  r.joy > 0 && r.mood === 'look' && r.state === 'ride'
    ? (r.lookSide || 1) * 2.7 * smooth(r.joy / 0.32) * (1 - smooth((r.joy - JOY.hold.look + 0.32) / 0.32))
    : 0;
/** How a rider takes the finish. Sets r.mood ('look', 'win', 'angry' or 'yes') and r.joy (seconds since it began, 0 = hands on the bars). Purely for show: it never changes speed or steering.
 *  Returns the mood in the step it begins. */
export function celebrate(r, field, laps, dt) {
  if (r.t.run) return; // 4-cross and downhill: hands stay on the bars, the celebrating waits for the podium
  const over = (o) => o.finished || o.finishTime != null,
    done = over(r),
    left = r.t.goal(laps) - r.dist;
  if (r.joy > 0) {
    r.joy += dt;
    if (r.state !== 'ride' || r.joy > JOY.hold[r.mood]) {
      r.joy = 0;
      if (r.mood === 'look') r.looked = true;
      else r.joyDone = true;
    }
    return;
  }
  if (
    r.joyDone ||
    r.state !== 'ride' ||
    left > JOY.before + Math.max(r.v, 4) * JOY.hold.look ||
    (left < -8 && !r.looked) ||
    (!done && r.sprinting)
  )
    return; // still sprinting: wait for the line
  let ahead = 0,
    chase = Infinity,
    by = null;
  for (const o of field)
    if (o !== r) {
      if (o.dist > r.dist || (over(o) && !done)) ahead++;
      else if (r.dist - o.dist < chase) {
        chase = r.dist - o.dist;
        by = o;
      }
    }
  let mood = null;
  if (ahead === 0) {
    if (!r.looked) {
      mood = 'look';
      r.lookSide = by && by.d < r.d ? -1 : 1;
    } else if (left <= JOY.before && chase / Math.max(r.v, 4) >= JOY.gap) mood = 'win';
  } else if (!done) return;
  else if (ahead === 1) mood = 'angry';
  else {
    r.joyDone = true;
    if (ahead === 2 && (r.rng || Math.random)() < JOY.yes) mood = 'yes';
  }
  if (mood) {
    r.mood = mood;
    r.joy = dt;
    r.joyDone = false;
  }
  return mood;
}

/** how close to the limit of a corner a rival rides. A 4-cross race is over in under a minute and hardly pedalled, so there it is what tells a good rider from a slow one */
export const nerve = (T, skill) =>
  T.course.kind === 'four' ? 1 + (skill - 1) * (skill < 1 ? 0.6 : 0.25) : 0.9 + skill * 0.1;
/** How far (m) a computer rider strays from the clean line in rocks and roots: even at their best, and more when tired, attacking, on wet ground or simply not that good. What they then ride into is up to the trail. */
export const STRAY = { best: 0.06, tired: 0.22, dig: 0.1, wet: 0.05, skill: 0.35 };
/** They know these trails: how much of a rock's or wet root's worst they fail to soak up, and how often a sharp edge still finds the tyre */
const CRAFT = { from: 2.6, root: 0.3, cut: 0.13 };
const JOGS = 4; // m/s with a broken bike in hand
export class Rival {
  /** What the wheels meet, by the same rules as for the player: rocks shake a rider off, sharp ones cut tyres, wet roots slide. Cross-country only. */
  _hits(env) {
    const T = this.t,
      sx = Math.sin(this.yaw),
      sz = Math.cos(this.yaw),
      wx = this.x + sx * 0.7,
      wz = this.z + sz * 0.7,
      met = (this.met ||= new Map()),
      new_ = (o, gap) => {
        if (this.time_ - (met.get(o) ?? -99) < gap) return false;
        met.set(o, this.time_);
        return true;
      };
    let shock = 0;
    for (const r of T.near(T.rockB, this.s)) {
      const dx = r.x - wx,
        dz = r.z - wz;
      if (dx * dx + dz * dz > (r.r + 0.12) ** 2 || !new_(r, 1)) continue;
      const side = dx * sz - dz * sx,
        direct = clamp(1 - Math.abs(side) / (r.r + 0.12), 0, 1),
        big = r.r / 0.5,
        sev = this.v * big * (0.35 + 0.65 * direct);
      shock += Math.max(0, sev - CRAFT.from) * ROCK.cost * 0.9 * (1 + slippery(env) * 0.35);
      this.bump = Math.max(this.bump, Math.min(0.5, sev * 0.05));
      this.v *= 1 - 0.08 * direct * Math.min(big, 1);
      const cut =
        r.sharp && direct > 0.2 && this.v > 2.2
          ? clamp(0.22 + (this.v - 2.2) / 9, 0, 0.85)
          : r.r > 0.28 && direct > 0.45 && this.v > 4.5
            ? clamp((this.v - 3.5) / 9, 0, 0.8) * direct * big
            : 0;
      if (cut && this.rng() < cut * FLATS * STOCK.puncture * CRAFT.cut)
        return this._break(this.rng() < STOCK.frontShare ? 'front' : 'rear');
    }
    if (slippery(env) > 0.1)
      for (const r of T.near(T.rootB, this.s))
        if (Math.abs(this.d - r.d) < r.len / 2 && Math.abs(T.delta(r.s, this.s)) < 0.3 && new_(r, 1.5))
          shock +=
            slippery(env) *
            this.v *
            (Math.max(0, Math.abs(this.dv || 0) + (this.sprinting ? 0.7 : 0) - 0.3) * CARE +
              Math.max(0, this.v - 6.5) * 0.3) *
            4.5 *
            CRAFT.root *
            lerp(0.4, 1.8, smooth((BARK.wet - Math.cos(r.ang)) / (BARK.wet - BARK.full))); // they ride straight on: a root lying across is easy, one at an angle is not
    if (!shock) return;
    this.balance -= shock * (this.tired ? 1.5 : 1) * (steep(this.t) ? 1 : UPRIGHT.lap);
    this.twitch = Math.max(this.twitch || 0, clamp(shock / 30, 0, 1));
    if (this.balance <= 0) {
      this.state = 'crash';
      this.stateT = 0;
      this.sprinting = false;
      this.balance = 100;
      this.fallSide = this.rng() < 0.5 ? -1 : 1;
    } else if (shock > 9 && this.balance < 72 && !(this.time_ - this.slipT < 6)) {
      this.slipT = this.time_;
      this.v *= 0.62;
      this.bump = 0.5;
      this.news = 'makes a mistake';
    } // a foot down: a second or two gone
  }
  /** a flat or a snapped chain: off the bike, and either on foot to the tech zone or fixing it here, whichever is quicker */
  _break(what) {
    if (this.broken || this.finishTime != null) return;
    this.broken = this.flat = what;
    this.state = 'run';
    this.stateT = this.mend = 0;
    this.sprinting = this.pedalling = false;
    this.mark = null;
    this.news = what === 'chain' ? 'snaps a chain' : 'has a puncture';
    const D = Math.min(1e9, ...this.t.zones.map((z) => this.t.wrap(z.s0 + BAY - this.s)));
    this.walk = D / JOGS + TIMES.service < mendTime(this) + D / 6;
  }
  _afoot(dt) {
    const T = this.t,
      back = () => {
        this.broken = null;
        this.mending = false;
        this.mend = 0;
        this.balance = 100;
      };
    this.pedalling = this.sprinting = this.air = false;
    this.cadence = 0;
    this.stamina = Math.min(this.energy, this.stamina + 2 * dt);
    if (this.state === 'service') {
      this.v = 0;
      if (this.stateT >= TIMES.service) {
        back();
        this.state = 'ride';
        this.stateT = 0;
      }
      return;
    }
    const zone = T.zoneAt(this.s);
    if (zone && this.s >= zone.s0 + BAY) {
      this.state = 'service';
      this.stateT = 0;
      this.mending = false;
      this.v = 0;
      return;
    }
    this.v = Math.max(0, this.v + clamp((this.walk ? JOGS : 0) - this.v, -7 * dt, 5 * dt));
    this.crank += this.v * 1.7 * dt;
    this.mending = !this.walk && this.v < 0.1;
    if (this.mending && (this.mend += dt) >= mendTime(this)) {
      back();
      this.state = 'crash';
      this.stage = 'jump';
      this.stateT = this.stageT = 0;
      this.flip = false;
    } // back on with a running jump
  }
  /** Rivals run on the same idea as the player: a reserve that empties, and stamina that can't exceed it. `eager` ones burn it early, patient ones save it for the last lap. */
  _legs(dt, env, laps, time = 99) {
    const T = this.t,
      left = T.goal(laps) - this.dist,
      done = this.finishTime != null,
      last = laps > 1 && left < T.L,
      zone = T.zoneAt(this.s);
    const key = zone && Math.floor(this.dist / T.L) + ':' + zone.s0;
    if (key && key !== this.fed) {
      this.fed = key;
      this.energy = Math.min(100, this.energy + 16);
    }
    // the longer sprint belongs to whoever has the most left
    const launch = time < this.punch * (6 + 7 * this.eager); // everyone wants the front before the trail narrows; the eager keep at it longest
    this.sprinting =
      !done &&
      !this.tired &&
      this.pedalling &&
      (launch || (this.dig > 8 && this.stamina > 22) || left < 90 + this.energy * 2.6) &&
      this.stamina > 1;
    const effort = (this.effort = done ? 0.55 : last ? 1.07 : 0.93 + this.eager * 0.16 - (this.energy < 30 ? 0.1 : 0));
    if (this.pedalling)
      this.energy -= (0.31 * effort ** 4 * (this.saving ? 0.8 : 1) + (this.sprinting ? 0.5 : 0)) * (env.heat ?? 1) * dt;
    this.energy = clamp(this.energy, 12, 100); // always enough left for one last dig
    this.stamina = clamp(this.stamina + (this.sprinting ? -5.5 : 3.5 * T.air) * dt, 0, this.energy);
    if (this.stamina <= 1) this.tired = true;
    else if (this.stamina > Math.min(25, this.energy * 0.8)) this.tired = false;
    return effort * (0.66 + (0.34 * this.energy) / 100) * (this.tired ? 0.72 : 1) * (this.sprinting ? 1.5 : 1);
  }
  /** A cross-country race is ridden against each other, not the clock: sit in the line and save the legs, then go on a climb in the second half and see who can follow. */
  _tactics(dt, others, laps, time) {
    const T = this.t,
      goal = T.goal(laps);
    this.wait = Math.max(0, (this.wait || 0) - dt);
    this.dig = Math.max(0, (this.dig || 0) - dt);
    this.pace = this.dig ? 1.1 : 1;
    this.patient = false;
    if (T.course.kind || T.course.tips || laps > 9 || time < 20 || others.length < 3 || this.finishTime != null) return;
    const done = this.dist / goal;
    let near = 99,
      front = null,
      back = 99,
      led = 99;
    for (const o of others) {
      if (o === this || o.state === 'crash' || o.broken) continue;
      const g = o.dist - this.dist;
      if (g > 0 && g < near) {
        near = g;
        front = o;
      } else if (g <= 0 && -g < back) back = -g;
      if (g > 0) led = Math.min(led, g);
    }
    const rival = front && front.skill != null;
    if (done < 0.52) {
      if (rival && near < 14 && front.skill > this.skill - 0.1 && !front.tired) {
        this.patient = true;
        if (near < 7) this.saving = true;
      }
      if (near < 60 && near > 4) this.pace = 1.07;
      else if (led > 60 && back < 40) this.pace = 0.95;
    } /* nobody wants to pull the others round: the front eases, the gaps close */
    if (near > 7 || !this.patient) this.saving = false;
    if (done > 0.5 && done < 0.93 && !this.wait && !this.tired && this.energy > 38 && this.state === 'ride') {
      const climb = (T.surf(this.s + 14, 0) - T.surf(this.s, 0)) / 14,
        gone = front && rival && front.dig > 5 && near < 12;
      if (gone && this.energy > front.energy - 14) {
        this.dig = 11 + this.energy * 0.06;
        this.wait = 30;
      } /* goes with the attack */
      else if (climb > 0.05 && (near < 12 || back < 12) && this.rng() < dt * 0.12 * (this.energy / 60)) {
        this.dig = 13 + this.energy * 0.09;
        this.wait = 42;
        this.news = 'attacks';
        if (this.rng() < 0.04) this._break('chain');
      }
    } /* all that force on a climb now and then is too much for a chain */
  }
  constructor(track, { s, d, skill, name, color, punch = 0, rng = Math.random }) {
    // punch: how hard they go for the front at the start, 0 to 1
    this.t = track;
    this.frame = FRAMES[RIDES[track.course.kind]] || FRAME;
    this.rng = rng;
    Object.assign(this, {
      s: track.wrap(s),
      dist: s,
      d,
      lane: d * 0.45,
      home: d * 0.45,
      skill,
      punch,
      name,
      color,
      v: 0,
      vl: 0,
      vy: 0,
      airT: 0,
      air: false,
      crank: rng() * 6,
      state: 'ride',
      stateT: 0,
      lean: 0,
      pitch: 0,
      steer: 0,
      bump: 0,
      balance: 100,
      fallSide: 1,
      phase: rng() * 9,
      pedalling: false,
      sprinting: false,
      action: null,
      finishTime: null,
      rolled: null,
      energy: 100,
      stamina: 100,
      tired: false,
      fed: '',
      eager: rng(),
      hr: 150,
      cadence: 0,
      brakeWet: 0,
      squeal: 0,
      surface: 'trail',
      braking: false,
      bonked: false,
      grace: 0,
      time: 0,
    });
    const p = track.at(s, d);
    this.x = p.x;
    this.z = p.z;
    this.yaw = p.th;
    this.y = this.gPrev = track.surf(this.s, d);
    this.pitch = Math.atan(track.surf(this.s + 0.5, d) - track.surf(this.s - 0.5, d));
  }
  /** Look up the trail: brake in good time for anyone in the way, on the ground or slowing, and hold back while two others are wrestling. */
  _yield(others, dt) {
    if (this.air || this.state !== 'ride') return;
    const T = this.t;
    let safe = 99;
    for (const o of others) {
      if (o === this) continue;
      const gap = T.delta(o.s, this.s),
        closing = this.v - o.v;
      if (gap < 0.6 || gap > 26 || closing < 0.4) continue;
      const t = Math.min(1.2, gap / closing),
        off = Math.abs(o.d + (o.dv || 0) * t * 0.5 - this.d - (this.dv || 0) * t * 0.5);
      if (off > 0.92) continue;
      const down = o.state === 'crash',
        room = Math.max(0, gap - (down ? 1.9 : 2.95));
      safe = Math.min(safe, Math.sqrt((down ? 2.4 : Math.max(o.v, 1.5)) ** 2 + 2 * 4.2 * room));
    }
    if (this.v > safe) {
      this.v = Math.max(safe, this.v - 7.5 * dt);
      this.wary = 0.3;
    } else this.wary = Math.max(0, (this.wary || 0) - dt);
  }
  /** Pick a side to pass a slower rider on and stick with it. No room on either side: follow. */
  /** Riding next to someone: leave them elbow room instead of leaning on them. */
  _room(want, others) {
    for (const o of others) {
      if (o === this || o === this.mark || o.state !== 'ride' || Math.abs(this.t.delta(o.s, this.s)) > 1.3) continue;
      const off = this.d - o.d,
        q = Math.sign(off) || 1;
      if (Math.abs(off) < 1.3 && q * (want - o.d) < 0.92) want = o.d + q * 0.92;
    }
    for (const o of others) {
      if (o === this || o.state !== 'ride') continue;
      const g = Math.abs(this.t.delta(o.s, this.s));
      if (g < 1.3 || g > 2.95) continue;
      const off = this.d - o.d,
        q = Math.sign(off) || 1;
      if (Math.abs(off) > 0.12 && q * (want - o.d) < 0.36) want = o.d + q * 0.36;
    } // wheels overlap: never drift across them
    const W = this.t.width(this.s) - 0.3;
    return clamp(want, -W, W);
  }
  _pass(others, dt) {
    const T = this.t,
      W = T.width(this.s) - 0.35;
    this.lane = this.home;
    this.markT = (this.markT || 0) - dt;
    let block = null,
      near = 99;
    for (const o of others) {
      if (o === this) continue;
      const gap = T.delta(o.s, this.s),
        off = Math.abs(o.d - this.d);
      if (gap <= 0 || off > 1.05) continue;
      if (gap < Math.min(near, 5 + Math.max(0, this.v - o.v) * 1.7) && o.v < this.v + 0.3) {
        near = gap;
        block = o;
      }
      const shy = this.balance < 80 ? 0.5 : 0;
      if (gap < 2.95 + shy + Math.max(0, this.v - o.v) * 0.5 && off < 0.4 && o.v > 1 && this.v > o.v - 1.2)
        this.v = Math.max(gap < 2.8 + shy ? o.v - (gap < 2.65 ? 1.2 : 0.5) : o.v, this.v - 9 * dt); // on their wheel, but not touching it
    }
    if (this.mark) {
      const g = T.delta(this.mark.s, this.s);
      if (g < -1.6 || g > 7 || (this.markT <= 0 && this.mark !== block)) this.mark = null;
    }
    if (this.patient && block && block.state === 'ride' && !this.mark && block.v > 1.5) block = null; // happy where they are, on the wheel
    if (block && (!this.mark || (this.mark !== block && this.markT <= 0))) {
      const left = W - block.d,
        right = W + block.d,
        off = this.d - block.d,
        q = left < 0.95 ? -1 : right < 0.95 ? 1 : Math.abs(off) > 0.2 ? Math.sign(off) : left > right ? 1 : -1;
      if (Math.max(left, right) >= 0.95) {
        this.mark = block;
        this.side = q;
        this.markT = 1.5;
      }
    }
    if (this.mark) this.lane = this.mark.d + this.side * 1.1;
    this._yield(others, dt);
  }
  step(dt, env, time, laps, others) {
    const T = this.t,
      v0 = this.v,
      dv0 = this.dv || 0,
      rough = !T.course.kind && !T.course.tips;
    this.time_ = time;
    if (this.broken && this.state === 'ride') this.state = 'run';
    this.shove = (this.shove || 0) * (1 - 5 * dt);
    this.twitch = (this.twitch || 0) * (1 - 4 * dt);
    if (this.state === 'ride') {
      const n = hooked(this, dt, 0.35); // they try to save it too
      if (n) {
        this.balance -= n;
        tipped(this, n, -this.hook.q);
        this.dv = (this.dv || 0) + knocked(this) * 3 * dt;
        if (this.balance <= 0) {
          Object.assign(this, { state: 'crash', stateT: 0, balance: 100, sprinting: false, toppled: true, thrown: 1 });
          this.fallSide = -this.hook.q;
          this.hook = null;
        }
      }
    } else this.hook = null;
    tipping(this, dt);
    this.balance = Math.min(100, this.balance + (this.hook ? 0 : 9 * (steep(T) ? 1 : UPRIGHT.back)) * dt);
    this.stateT += dt;
    this.bump *= 1 - 9 * dt;
    if (this.state === 'crash') {
      const up = recover(this, dt),
        go = this.stage === 'run' || this.stage === 'jump';
      this.v = go ? Math.min(JOG.last, this.v + 5 * dt) : up ? this.v : Math.max(0, this.v - 8 * dt);
      if (go) this.crank += this.v * 2.6 * dt;
      if (up) this.state = 'ride';
    } else if (this.state === 'run' || this.state === 'service') this._afoot(dt);
    else {
      this._tactics(dt, others, laps, time);
      const slope = (T.surf(this.s + 0.6, this.d) - T.surf(this.s - 0.6, this.d)) / 1.2,
        sane =
          T.samp(T.vlim, this.s + this.v * 0.3) *
          (1 - 0.2 * slippery(env)) *
          nerve(T, this.skill) *
          (this.sprinting ? 1.05 : 1),
        lim = Math.min(this.limit ?? 99, sane);
      const push = this.v < lim && !this.air;
      this.pedalling = push && slope > -0.12 && !(this.wary > 0);
      const P =
        POWER *
        this.skill *
        this.pace *
        this._legs(dt, env, laps, time) *
        (1 + 0.07 * Math.sin(time * 0.13 + this.phase)) *
        (time < 6 ? (this.sprinting ? 1.28 : 1.35) : 1);
      let F =
        push && !(this.wary > 0)
          ? Math.min(P / Math.max(this.v, 1), 260)
          : this.v > lim + 0.4 && !(this.airT > 0)
            ? -MASS * 5
            : 0;
      if (this.air) F = 0;
      else F -= MASS * G * clamp(slope, -0.6, 0.6) + 0.02 * MASS * G + T.samp(T.mudM, this.s) * env.wet * 45;
      this.v = Math.max(0.6, this.v + ((F - 0.27 * (1 - shelter(this, others)) * this.v * this.v) / (MASS + 2.6)) * dt);
      const tricky = T.inFeature('rocks', this.s) || T.inFeature('roots', this.s),
        key = tricky && tricky.label + Math.floor(this.dist / T.L);
      if (rough) {
        if (time > 20) this._hits(env);
      } else if (key && key !== this.rolled) {
        this.rolled = key;
        if (
          this.rng() <
          (0.004 + 0.012 * slippery(env)) * (1.9 - this.skill) * (this.tired ? 2 : 1) * (this.mark ? 1.5 : 1)
        ) {
          this.state = 'crash';
          this.stateT = 0;
          this.sprinting = false;
          this.fallSide = this.rng() < 0.5 ? -1 : 1;
        }
      }
      // their legs turn no faster than the wheel lets them in the easiest gear
      if (this.pedalling)
        this.crank += Math.min(this.sprinting ? 12 : this.tired ? 7 : 9.2, (this.v / GEARS[0]) * Math.PI * 2) * dt;
    }
    this.braking =
      this.state === 'ride' &&
      !this.air &&
      !this.pedalling &&
      this.v > 2 &&
      this.v > T.samp(T.vlim, this.s + this.v * 0.3) * nerve(T, this.skill);
    this.cadence = this.pedalling ? (this.sprinting ? 115 : this.tired ? 67 : 88) : 0;
    this.surface = T.samp(T.rockM, this.s) > 0.5 ? 'rock' : T.samp(T.mudM, this.s) * env.wet > 0.5 ? 'mud' : 'trail';
    this._pass(others, dt);
    const W = T.width(this.s);
    let want = clamp(
      (T.inFeature('rocks', this.s + 3) || T.inFeature('roots', this.s + 3)) && !this.mark
        ? T.line(this.s) + this.home * 0.25
        : this.lane,
      -W + 0.4,
      W - 0.4,
    );
    if (T.canyon && (T.over(this.s) != null || T.over(this.s + 14) != null))
      want = T.canyon.safe * (W - CANYON.ledge / 2);
    if (T.among(this.s + 3)) {
      // through the trees: the clean line, a little to one side of it, and never at a trunk
      want = T.line(this.s + 3) + clamp(this.home * 0.3 + (this.mark ? this.side * 0.3 : 0), -0.45, 0.45);
    }
    if (rough && time > 20 && (T.inFeature('rocks', this.s + 2) || T.inFeature('roots', this.s + 2)))
      want +=
        noise(time * 0.45 + this.phase * 9, 19) *
        (STRAY.best +
          (this.tired ? STRAY.tired : 0) +
          (this.dig ? STRAY.dig : 0) +
          STRAY.wet * slippery(env) +
          STRAY.skill * Math.max(0, 1.05 - this.skill));
    if (this.broken) want = (this.d < 0 ? -1 : 1) * (W - 0.45); // out of the way
    const verge = this.give ? 0.35 : -0.15; // someone has shouted: over onto the very edge
    if (this.give) want = this.give * (W + verge);
    const free = want;
    if (!this.give) want = this._room(want, others);
    const lim = want === free ? 1.4 : 0.6; // making room is unhurried: whoever is leaned on still feels it
    const aim = (this.aim = clamp((want - this.d) * 1.6, -lim, lim) * Math.min(1, this.v / 3));
    this.dv = (this.dv || 0) + clamp((aim - (this.dv || 0)) * 8, -6, 6) * dt;
    {
      const k = (this.knock || 0) * Math.min(1, 9 * dt);
      this.dv += k;
      this.knock = (this.knock || 0) - k;
    } // a bike can't change direction in an instant, not even when knocked
    this.d += this.dv * dt;
    const out = Math.max(W + verge, Math.min(W + 0.35, Math.abs(this.d) - dt)); // and back in without a jump
    if (Math.abs(this.d) > out) {
      this.d = clamp(this.d, -out, out);
      this.dv = 0;
    }
    const dd = this.dv;
    this.s = T.wrap(this.s + this.v * dt);
    this.dist += this.v * dt;
    if (T.run && this.finishTime != null && this.dist > T.run + 20 + Math.abs(this.home) * 6) {
      this.v = Math.max(0, this.v - 5 * dt);
      this.pedalling = false;
      this.cadence = 0;
    } // nowhere to go at the bottom of the hill
    if (this.finishTime == null && this.dist >= T.goal(laps)) this.finishTime = time;
    const p = T.at(this.s, this.d);
    this.x = p.x;
    this.z = p.z;
    this.yaw = p.th + Math.atan2(dd, Math.max(this.v, 2));
    const wheel = (at) => {
        const x = this.x + Math.sin(this.yaw) * at,
          z = this.z + Math.cos(this.yaw) * at;
        return Math.max(
          T.surf(this.s + at, this.d),
          T.overRocks(x, z, this.yaw, this.s + at),
          T.overRoots(x, z, this.yaw, this.s + at),
        );
      },
      bits = [this.frame.a, -this.frame.b].map((at) => T.surf(this.s + at, this.d)),
      tops = [wheel(this.frame.a), wheel(-this.frame.b)],
      imp = chassis(this, ...tops, dt, { solid: [tops[0] - bits[0], tops[1] - bits[1]], brace: 0.85 });
    if (this.state === 'ride')
      sway(this, dt, {
        dv: this.v - v0 + (this.air ? 0 : G * Math.sin(this.pitch) * dt),
        dvl: dd - dv0,
        load: this.air ? 0 : (this.ends[0].n + this.ends[1].n) / 2,
        z0: this.pedalling ? 0 : -0.1,
      });
    else this.body = null;
    if (imp > 2) this.bump = Math.min(0.6, imp * 0.1);
    this.lean = lerp(
      this.lean,
      clamp(Math.atan((this.v * this.v * T.samp(T.k, this.s)) / G), -0.9, 0.9),
      Math.min(1, 6 * dt),
    );
    this.steer = this.lean;
    this.w = this.v * T.samp(T.k, this.s);
  }
}
