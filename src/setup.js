// Bike, tyres and pressure. Everything is relative to the default setup, which rides as "1.0".
import { clamp, lerp } from './track.js';
import { LINKS } from './linkage.js';

/** Frame geometry in metres and degrees: a cross-country race bike in size S4 / Large, the published numbers of the Specialized Epic 8 (low setting).
 *  Both the drawn bike and the physics are built from it. The game's riders and bikes are drawn 1.18 times life size. */
export const GEO = {
  scale: 1.18,
  head: 65.9,
  seat: 75.5,
  reach: 0.475,
  stack: 0.61,
  rear: 0.433,
  front: 0.777,
  drop: 0.042,
  offset: 0.044,
  travel: 0.12,
  wheel: 0.37,
};
/** What each kind of racing rides. Same size of rider and wheels; slacker, longer and with more travel the steeper it gets. */
export const BUILDS = {
  race: { head: GEO.head, rear: GEO.rear, front: GEO.front, travF: GEO.travel, travR: GEO.travel },
  enduro: { head: 64, rear: 0.439, travF: 0.17, travR: 0.155 },
  // size S4 of the Specialized Demo 11, as published: 62.5 degree head angle, 475 reach, 640 stack, 445 chainstay, 78 degree seat angle, 20 bottom bracket drop, 52 fork offset. That leads to 857 front centre and 1302 wheelbase
  dh: {
    head: 62.5,
    seat: 78,
    reach: 0.475,
    stack: 0.64,
    rear: 0.445,
    drop: 0.02,
    offset: 0.052,
    travF: 0.2,
    travR: 0.2,
  },
};
for (const [k, b] of Object.entries(BUILDS)) {
  for (const q of ['seat', 'reach', 'stack', 'drop', 'offset']) b[q] ??= GEO[q];
  if (k !== 'race')
    b.front =
      b.reach + (b.stack - b.drop) / Math.tan((b.head * Math.PI) / 180) + b.offset / Math.sin((b.head * Math.PI) / 180);
} // the front wheel follows from the head angle
export const BIKES = {
  hardtail: {
    label: 'hardtail',
    travF: GEO.travel * GEO.scale,
    travR: 0.06,
    kg: 9.2,
    power: 1.035,
    sprint: 1.04,
    rough: 1.4,
    steady: 0.92,
    note: 'Light and direct. Fastest uphill, beats you up on rocks.',
  },
  full: {
    label: 'full suspension',
    travF: GEO.travel * GEO.scale,
    travR: GEO.travel * GEO.scale,
    kg: 10.8,
    power: 1,
    rough: 1,
    steady: 1,
    note: 'The all-rounder. Calm on rough ground, still climbs well.',
  },
  enduro: {
    label: 'enduro bike',
    travF: BUILDS.enduro.travF * GEO.scale,
    travR: BUILDS.enduro.travR * GEO.scale,
    kg: 13.4,
    power: 0.995,
    sprint: 1.03,
    rough: 0.78,
    steady: 1.13,
    tough: 1.5,
    note: 'Enduro bike: 170 mm fork, coil shock and a slack front end. Lands big jumps softly and still sprints out of a gate.',
  },
  dh: {
    label: 'downhill bike',
    travF: BUILDS.dh.travF * GEO.scale,
    travR: BUILDS.dh.travR * GEO.scale,
    kg: 15,
    power: 0.94,
    sprint: 0.97,
    rough: 0.52,
    steady: 1.25,
    nerve: 0.55,
    tough: 5.5,
    note: 'Downhill bike: 200 mm of travel front and rear, a very slack 62.5° head angle, a double-crown fork, a low saddle and thick double-wall tyres that seldom puncture. Swallows rocks and drops, hates pedalling.',
  },
};
/** the kinds of racing that choose the bike, and take gravity tyres */
const GRAVITY = ['four', 'down', 'enduro'];
/** the bike a kind of racing is ridden on, keeping the rider's pressures, and tyres from the right rack */
export const bikeFor = (kind, o = {}) =>
  GRAVITY.includes(kind)
    ? {
        ...o,
        bike: kind === 'down' ? 'dh' : 'enduro',
        post: kind === 'down' ? 'low' : 'dropper',
        front: tyreFor(kind, o.front),
        rear: tyreFor(kind, o.rear),
      }
    : o;
// How the rear end moves. power / sprint: pedalling efficiency; rough: harshness, times brake or pedal while doing that; bob: how much the rider bounces on it; squat / rise: how much of the squat under power and the lift under braking the frame cancels; prog: how much firmer the end of the travel gets
export const SUSP = {
  flex: {
    label: 'flex pivot',
    kg: -0.35,
    power: 1.012,
    sprint: 1.05,
    rough: 1.16,
    brake: 1.3,
    pedal: 1,
    bob: 0.45,
    squat: 1,
    rise: 0.9,
    prog: 0.7,
    note: 'Single pivot with flexing stays. Light and quick under power, but harsher, and it stiffens when you brake on rough ground.',
  },
  horst: {
    label: 'Horst link',
    kg: 0,
    power: 1,
    sprint: 1,
    rough: 1,
    brake: 1,
    pedal: 1,
    bob: 1,
    squat: 0.85,
    rise: 0.5,
    prog: 1,
    note: 'Four-bar. Stays supple while braking and pedalling, but bobs and wastes some effort in a sprint.',
  },
  vpp: {
    label: 'VPP',
    kg: 0.3,
    power: 1.018,
    sprint: 1.05,
    rough: 0.92,
    brake: 1.08,
    pedal: 1.28,
    bob: 0.3,
    squat: 1.08,
    rise: 0.65,
    prog: 1.15,
    note: 'Two short links. Firm to pedal and smooth when coasting, but it kicks back if you pedal through rocks. Heaviest.',
  },
};
// roll: resistance; dry / wet / mud: grip; tough: puncture protection
export const TYRES = {
  slick: { label: 'slick', kg: 0.52, roll: 0.55, dry: 0.9, wet: 0.66, mud: 0.5, tough: 0.75 },
  semi: { label: 'semi-slick', kg: 0.64, roll: 0.85, dry: 0.98, wet: 0.9, mud: 0.82, tough: 0.95 },
  medium: { label: 'medium', kg: 0.73, roll: 1.02, dry: 1.01, wet: 1.01, mud: 1.04, tough: 1.05 },
  knobby: { label: 'knobby', kg: 0.82, roll: 1.18, dry: 1.04, wet: 1.12, mud: 1.25, tough: 1.15 },
  // gravity tyres, for 4-cross and downhill
  dry: { label: 'dry', kg: 0.7, roll: 0.9, dry: 1.05, wet: 0.9, mud: 0.78, tough: 1 },
  mixed: { label: 'mixed', kg: 0.74, roll: 1.02, dry: 1.02, wet: 1.02, mud: 1.04, tough: 1.06 },
  mud: { label: 'mud', kg: 0.8, roll: 1.2, dry: 0.95, wet: 1.13, mud: 1.32, tough: 1.1 },
};
/** which tyres each kind of racing chooses from, and what a tyre from the other rack is swapped for */
export const RACK = { xco: ['slick', 'semi', 'medium', 'knobby'], gravity: ['dry', 'mixed', 'mud'] },
  rackOf = (kind) => RACK[GRAVITY.includes(kind) ? 'gravity' : 'xco'];
const SWAP = {
  slick: 'dry',
  semi: 'mixed',
  medium: 'mixed',
  knobby: 'mixed',
  dry: 'semi',
  mixed: 'medium',
  mud: 'knobby',
};
export const tyreFor = (kind, tyre, other) =>
  rackOf(kind).includes(tyre)
    ? tyre
    : rackOf(kind).includes(SWAP[tyre])
      ? SWAP[tyre]
      : other || (GRAVITY.includes(kind) ? 'mixed' : 'semi');
export const PSI = 14.5038,
  PRESSURE = { min: 17 / PSI, max: 35 / PSI, base: 25 / PSI }; // set in whole psi
/** Sag: how far the suspension sinks under the rider, as a share of its travel. Less is firmer and quicker, more is softer and grips better but runs out of travel sooner. `usual`: front and rear for each bike. */
export const SAG = {
  min: 0.1,
  max: 0.4,
  usual: { full: [0.15, 0.25], hardtail: [0.15, 0.25], enduro: [0.2, 0.3], dh: [0.2, 0.3] },
};
/** the sag a bike rides with. 0, or anything that is not a number: the usual one for that bike */
export const sagOf = (bike, front, rear) =>
  (SAG.usual[bike] || SAG.usual.full).map((u, i) => {
    const v = +[front, rear][i];
    return v > 0 ? clamp(v, SAG.min, SAG.max) : u;
  });
export const DEFAULT = {
  bike: 'full',
  front: 'knobby',
  rear: 'semi',
  susp: 'horst',
  barF: PRESSURE.base,
  barR: PRESSURE.base,
  post: 'dropper',
  shock: 'kitty',
  sagF: 0,
  sagR: 0,
  insert: 'none',
};
/** Foam inside the tyre: weight, but the rim does not hit the ground and a flat can be ridden */
export const INSERTS = {
  none: { label: 'none', note: 'Lightest. A flat has to be fixed before you ride on.' },
  front: { label: 'front', front: true, note: 'Adds 0.12 kg. Ride on with a flat front tyre, a little less stable.' },
  rear: { label: 'rear', rear: true, note: 'Adds 0.15 kg. Ride on with a flat rear tyre, a little less stable.' },
  both: {
    label: 'both',
    front: true,
    rear: true,
    note: 'Adds 0.27 kg. Ride on with any flat, a little less stable, and fix it when you like.',
  },
};
/** The two makers of forks and shocks: Socks holds up better under power, Kitty swallows more of the trail */
export const SHOCKS = {
  kitty: { label: 'Kitty', note: 'Orange fork, gold tubes.', power: 1, sprint: 1, rough: 1, bob: 1 },
  socks: { label: 'Socks', note: 'Red fork, black tubes.', power: 1.012, sprint: 1.02, rough: 1.08, bob: 0.7 },
};
export const POSTS = {
  dropper: { label: 'dropper', kg: 0, note: 'Saddle drops by itself on descents. Adds 0.55 kg.' },
  low: { label: 'low', kg: -0.55, note: 'Bolted down low for good: nothing to work, nothing to break.' }, // the downhill bike's, never a choice
  fixed: { label: 'fixed', kg: -0.55, note: 'Lighter, but fast descents get very nervous.' },
};
const RIDER = 70;

function raw({ bike, front, rear, susp, barF, barR, post, shock, sagF, sagR, insert }) {
  const sag = sagOf(bike, sagF, sagR),
    usual = sagOf(bike),
    softF = sag[0] - usual[0],
    softR = bike === 'hardtail' ? 0 : sag[1] - usual[1]; // softer or firmer than usual
  const b = BIKES[bike] || BIKES.full,
    k = SHOCKS[shock] || SHOCKS.kitty,
    u = bike === 'hardtail' ? { ...SUSP.horst, bob: 0 } : SUSP[susp] || SUSP.horst,
    f = TYRES[front] || TYRES.knobby,
    r = TYRES[rear] || TYRES.semi,
    foam = INSERTS[insert] || INSERTS.none;
  const over = (bar) => (clamp(+bar || PRESSURE.base, PRESSURE.min, PRESSURE.max) - PRESSURE.base) / 0.6,
    xf = over(barF),
    xr = over(barR),
    pf = 1 - 0.1 * xf,
    pr = 1 - 0.1 * xr;
  const mix = (k) => f[k] * pf * 0.6 + r[k] * pr * 0.4; // the front tyre matters most in corners
  const l = LINKS[bike] || LINKS.full,
    link = {
      ...l,
      lever: [l.lever[0], l.lever[0] - (l.lever[0] - l.lever[1]) * (u.prog || 1)],
      squat: bike === 'hardtail' ? 1 : l.squat * u.squat,
      rise: l.rise * u.rise,
    };
  const flatF = (0.6 * Math.exp(-1.1 * xf)) / f.tough / (b.tough || 1) / (foam.front ? 1.25 : 1),
    flatR = (0.4 * Math.exp(-1.1 * xr)) / r.tough / (b.tough || 1) / (foam.rear ? 1.25 : 1); // and meets the rocks first
  return {
    sag: bike === 'hardtail' ? [sag[0], 0.25] : sag,
    link,
    travF: b.travF,
    travR: b.travR,
    kg:
      b.kg + f.kg + r.kg + u.kg + (POSTS[post] || POSTS.dropper).kg + (foam.front ? 0.12 : 0) + (foam.rear ? 0.15 : 0),
    power: b.power * u.power * k.power * (1 - 0.12 * softR),
    sprint: (b.sprint || 1) * u.sprint * k.sprint,
    brake: u.brake,
    pedal: u.pedal,
    bob: u.bob * k.bob * (1 + 3 * softR),
    steady: b.steady,
    rough: b.rough * u.rough * k.rough * (1 + 0.08 * xf + 0.08 * xr) * (1 - 0.7 * softF - 0.7 * softR),
    roll: f.roll * 0.45 * (1 - 0.2 * xf) + r.roll * 0.55 * (1 - 0.2 * xr),
    dry: mix('dry'),
    wet: mix('wet'),
    mud: mix('mud'),
    drive: { dry: r.dry * pr, wet: r.wet * pr, mud: r.mud * pr }, // the rear tyre puts the power down
    lead: { dry: f.dry * pf, wet: f.wet * pf, mud: f.mud * pf }, // the front tyre holds the line
    puncture: flatF + flatR,
    frontShare: flatF / (flatF + flatR),
  };
}
const BASE = raw(DEFAULT);
export function makeSetup(o = {}) {
  const c = { ...DEFAULT, ...(o.bar ? { barF: o.bar, barR: o.bar } : null), ...o };
  if (!BIKES[c.bike]) c.bike = DEFAULT.bike;
  const s = raw(c),
    out = {
      ...c,
      sag: s.sag,
      link: s.link,
      travF: s.travF,
      travR: s.travR,
      dropper: c.post !== 'fixed',
      kg: s.kg,
      mass: 82 + s.kg - BASE.kg,
      power: s.power,
      sprint: s.sprint,
      brake: s.brake,
      pedal: s.pedal,
      bob: s.bob,
      steady: s.steady,
      nerve: BIKES[c.bike].nerve || 1,
      frontShare: s.frontShare,
      foam: { front: !!INSERTS[c.insert]?.front, rear: !!INSERTS[c.insert]?.rear },
      drive: {},
      lead: {},
    };
  for (const k of ['rough', 'roll', 'dry', 'wet', 'mud', 'puncture']) out[k] = s[k] / BASE[k];
  for (const k of ['dry', 'wet', 'mud']) {
    out.drive[k] = s.drive[k] / BASE.drive[k];
    out.lead[k] = s.lead[k] / BASE.lead[k];
  }
  return out;
}
export const gripOf = (g, wet, mud) => lerp(lerp(g.dry, g.wet, wet), g.mud, mud);
/** 0..100 figures for the menu */
export function ratings(o) {
  const s = makeSetup(o),
    pc = (v, lo, hi) => Math.round(clamp((v - lo) / (hi - lo), 0.04, 1) * 100);
  const climb = (s.power / s.mass) * 82 - s.roll * 0.1; // rolling drag is about a tenth of the effort uphill
  return {
    kg: s.kg,
    pedal: pc(s.power * Math.sqrt(s.sprint), 0.9, 1.08),
    speed: pc(-s.roll, -1.45, -0.4),
    climb: pc(climb, 0.78, 1.02),
    dry: pc(s.dry, 0.72, 1.12),
    wet: pc(s.wet, 0.45, 1.2),
    down: pc(((s.dropper ? 1 : 0.35) * s.steady) / s.rough, 0.1, 1.5),
    rough: pc(-s.rough, -1.7, -0.5),
    puncture: pc(-Math.log(s.puncture), -1.2, 1.4),
  };
}
/** The choices in the bike panel. Each discipline (xco, four, down) keeps its own set, in `o.rigs`. */
export const RIG = Object.keys(DEFAULT),
  rigOf = (o) => Object.fromEntries(RIG.map((k) => [k, o[k]]));
/** Files the current choices under the discipline they were made for */
export const stowRig = (o) => {
  if (o.rigFor) o.rigs[o.rigFor] = rigOf(o);
  return o;
};
/** Brings out the bike for this discipline; true if that changed anything. Settings saved before there were separate bikes become the start of all three. */
export function takeRig(o, kind) {
  if (o.rigFor === kind) return false;
  o.rigs ||= { xco: rigOf(o), four: rigOf(o), down: rigOf(o) };
  stowRig(o);
  o.rigFor = kind;
  Object.assign(o, DEFAULT, o.rigs[kind]);
  if (!BIKES[o.bike]) o.bike = DEFAULT.bike;
  for (const k of ['front', 'rear']) o[k] = tyreFor(kind, o[k], DEFAULT[k]);
  return true;
}
