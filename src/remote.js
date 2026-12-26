// A rider steered from another browser, and the few numbers that describe one on the wire.
import { clamp, lerp, angDiff } from './track.js';
import { Rival, chassis } from './physics.js';
import { DEFAULT, TYRES, BIKES, SUSP, SHOCKS, POSTS, INSERTS } from './setup.js';

export const RIVALS = [
  ['Schattner', '#4fb6d8', 1, '#d9a07a'],
  ['Ferrandel', '#efb648', 4, '#7a4a33'],
  ['Nagelis', '#7fae5b', 7, '#efc3a4'],
  ['Fluri', '#e2703a', 12, '#d39a72'],
  ['Peverell', '#a07cc0', 18, '#e3b48e'],
  ['Lacombret', '#f6f1e4', 23, '#eebc9c'],
  ['Koranek', '#3f8f86', 36, '#c98f68'],
]; // name, colour, race number, skin
/** which of them are women, by place in the list above. Everybody races together, and they are exactly as strong. */
const WOMEN = [1, 2, 5];
/** The start lists. Every one of these riders is made up: the sound of the sport, but nobody who really races. In the order of the list above, the eighth standing in for you when you only watch. */
export const NAMES = {
  xco: [
    'Nilo Schattner',
    'Paulette Ferrandel',
    'Jolien Nagelis',
    'Matteo Fluri',
    'Tobin Peverell',
    'Lenka Lacombret',
    'Viktor Koranek',
    'Rafa Reyond',
  ],
  down: [
    'Jaxon Goldwater',
    'Vally Hollenz',
    'Tansy Seabrook',
    'Amory Perrault',
    'Gregor Minnick',
    'Rhona Atherley',
    'Lorenz Vernick',
    'Asher Vermont',
  ],
  enduro: [
    'Rory Maddern',
    'Isolde Courvane',
    'Hatty Harndell',
    'Jesper Melmer',
    'Slade Ruddick',
    'Morwen Charrel',
    'Richie Rudkin',
    'Eddy Mastren',
  ],
  four: [
    'Tomik Slavan',
    'Annika Beersma',
    'Jilly Kintrell',
    'Felix Beckholm',
    'Bruno Lopresti',
    'Romy Labanova',
    'Joris Wiegert',
    'Micky Prokosh',
  ],
};
const surname = (n) => n.split(' ').pop(),
  FULL = Object.fromEntries(
    Object.values(NAMES)
      .flat()
      .map((n) => [surname(n), n]),
  ),
  names = (kind) => NAMES[kind] || NAMES.xco;
/** first name and surname, for the television plate and the results; messages on the trail only have room for the surname */
export const fullName = (n) => (Object.hasOwn(FULL, n) ? FULL[n] : n);
export const eighth = (kind) => surname(names(kind)[7]);
/** the start list with the computer riders named for this kind of racing; people keep their own names */
export const named = (grid, kind) => {
  let n = 0;
  return grid.map((g) => (g.human ? g : { ...g, name: surname(names(kind)[n]), skin: RIVALS[n++][3] }));
};
export const COLORS = {
  '#dc4a38': 'red',
  '#e2703a': 'orange',
  '#efb648': 'yellow',
  '#7fae5b': 'green',
  '#3f8f86': 'teal',
  '#4fb6d8': 'blue',
  '#a07cc0': 'purple',
  '#e77fa6': 'pink',
  '#f6f1e4': 'white',
  '#39464b': 'black',
};
export const GRID = [
    [-3, -1.1],
    [-3, 1.1],
    [-3, -2.6],
    [-3, 2.6],
    [-6.2, 1.1],
    [-6.2, -1.1],
    [-6.2, -2.6],
    [-6.2, 2.6],
  ],
  GATE = [
    [-2.4, -0.65],
    [-2.4, 0.65],
    [-2.4, -1.95],
    [-2.4, 1.95],
  ],
  FRIENDS = 4;

/** What another browser says about its rider can be anything: keep only what makes sense. */
export function clean(p) {
  const b = p?.bike || {},
    pick = (v, all, d) => (Object.hasOwn(all, v) ? v : d),
    n = Math.round(+p?.number);
  return {
    name: String(p?.name ?? '')
      .replace(/[^\p{L}\p{N} ._'-]/gu, '')
      .trim()
      .slice(0, 14),
    color: pick(p?.color, COLORS, null),
    woman: p?.woman === true,
    number: n >= 1 && n <= 99 ? n : null,
    bike: {
      ...DEFAULT,
      bike: pick(b.bike, BIKES, DEFAULT.bike),
      susp: pick(b.susp, SUSP, DEFAULT.susp),
      shock: pick(b.shock, SHOCKS, DEFAULT.shock),
      post: b.post === 'fixed' ? 'fixed' : DEFAULT.post,
      front: pick(b.front, TYRES, DEFAULT.front),
      rear: pick(b.rear, TYRES, DEFAULT.rear),
      insert: pick(b.insert, INSERTS, DEFAULT.insert),
      sagF: 0,
      sagR: 0,
    },
  };
}
/** Everyone on the start line. People who chose no colour or number get a free one, and computer riders make way for what people chose. */
export function lineup(people) {
  const used = new Set(people.map((p) => p.color)),
    nums = new Set(people.map((p) => p.number)),
    free = (own) => {
      const c =
        !used.has(own) && own
          ? own
          : Object.keys(COLORS).find((q) => !used.has(q) && !RIVALS.some((r) => r[1] === q)) ||
            Object.keys(COLORS).find((q) => !used.has(q));
      used.add(c);
      return c;
    },
    num = (n) => {
      while (nums.has(n)) n = (n % 99) + 1;
      nums.add(n);
      return n;
    };
  const humans = people.map((p, i) => ({
    ...p,
    human: true,
    name: p.name || (people.length > 1 ? `Rider ${i + 1}` : 'you'),
    color: p.color || free(i ? RIVALS[i - 1][1] : '#dc4a38'),
    number: p.number || num(10 + i),
  }));
  return [
    ...humans,
    ...RIVALS.slice(0, GRID.length - humans.length).map(([name, color, number, skin], i) => ({
      name,
      color: free(color),
      number: num(number),
      skin,
      woman: WOMEN.includes(i),
    })),
  ];
}

const STATES = ['ride', 'crash', 'run', 'service'],
  STAGES = [null, 'tumble', 'rise', 'fetch', 'run', 'jump'],
  FLATS = ['front', 'rear', 'chain'],
  MOODS = [null, 'win', 'angry', 'yes', 'look'],
  ACTIONS = [null, 'drink', 'eat'],
  FLAGS = ['pedalling', 'sprinting', 'braking', 'mending', 'flip', 'tired', 'evac', 'limp'];
const at = (list, v) => Math.max(0, list.indexOf(v ?? null)),
  r3 = (v) => Math.round((+v || 0) * 1000) / 1000,
  SIZE = 25;
export function pack(r, slot) {
  const finish = r.finished ? r.total : r.finishTime;
  return [
    slot,
    r.dist,
    r.d,
    r.v,
    angDiff(r.yaw, r.t.at(r.s).th),
    r.lean,
    r.steer,
    r.gear ?? -1,
    FLAGS.reduce((a, k, i) => a | (r[k] ? 1 << i : 0), 0),
    at(STATES, r.state),
    at(STAGES, r.stage),
    r.stateT,
    r.stageT,
    at(FLATS, r.flat),
    r.mend,
    r.whipA,
    at(MOODS, r.joy > 0 ? r.mood : null),
    r.joy,
    r.fallSide,
    finish ?? -1,
    r.cadence,
    at(ACTIONS, r.action),
    r.actionT,
    r.snacks ?? 0,
    r.low,
  ].map(r3);
}
export function unpack(a) {
  if (!Array.isArray(a) || a.length !== SIZE || !a.every(Number.isFinite)) return null;
  const q = {
    slot: a[0],
    dist: a[1],
    d: clamp(a[2], -30, 30),
    v: clamp(a[3], 0, 30),
    e: a[4],
    lean: clamp(a[5], -1.5, 1.5),
    steer: clamp(a[6], -1.5, 1.5),
    gear: a[7] < 0 ? undefined : clamp(Math.round(a[7]), 0, 11),
    state: STATES[a[9]] || 'ride',
    stage: STAGES[a[10]] || null,
    stateT: a[11],
    stageT: a[12],
    flat: FLATS[a[13]] || 'front',
    mend: a[14],
    whipA: a[15],
    mood: MOODS[a[16]] || null,
    joy: a[17],
    fallSide: a[18] < 0 ? -1 : 1,
    finishTime: a[19] < 0 ? null : a[19],
    cadence: clamp(a[20], 0, 200),
    action: ACTIONS[a[21]] || null,
    actionT: a[22],
    snacks: clamp(Math.round(a[23]), 0, 9),
    low: a[24],
  };
  FLAGS.forEach((k, i) => (q[k] = !!(a[8] & (1 << i))));
  return q;
}

/** Rides where the last message says, carried forward by its speed so nobody jumps about between messages. */
export class Remote extends Rival {
  constructor(track, o) {
    super(track, { ...o, skill: 1 });
    this.remote = true;
    this.human = !!o.human;
    this.net = null;
    this.age = 0;
    this.snacks = 1;
    this.low = this.whipA = this.mend = this.joy = 0;
    this.flat = 'front';
  }
  take(q, lag = 0.05) {
    const fresh = q.stage !== this.stage || q.state !== this.state;
    if (q.joy > 0 && q.mood && !this.joy) this.cue = q.mood;
    for (const k of [
      ...FLAGS,
      'state',
      'flat',
      'mend',
      'mood',
      'joy',
      'fallSide',
      'finishTime',
      'cadence',
      'action',
      'actionT',
      'snacks',
      'gear',
      'low',
    ])
      this[k] = q[k];
    this.stage = q.state === 'crash' ? q.stage || 'tumble' : null;
    if (fresh || q.stateT < this.stateT - 1) {
      this.stateT = q.stateT;
      this.stageT = q.stageT;
    }
    this.net = q;
    this.age = lag;
  }
  step(dt) {
    const T = this.t,
      q = this.net;
    this.shove = (this.shove || 0) * (1 - 5 * dt);
    this.twitch = (this.twitch || 0) * (1 - 4 * dt);
    this.bump *= 1 - 9 * dt;
    this.balance = this.human ? 100 : Math.min(100, this.balance + 9 * dt);
    this.stateT += dt;
    this.stageT += dt;
    if (this.joy > 0) this.joy += dt;
    if (this.mending) this.mend += dt;
    if (this.action) this.actionT += dt;
    this.crank += (this.cadence / 60) * Math.PI * 2 * dt;
    if ((this.state === 'run' && !this.mending) || this.stage === 'run') this.crank += q ? q.v * 2.6 * dt : 0;
    if (!q) return;
    this.age += dt;
    const v = this.age < 0.8 ? q.v : 0,
      off = q.dist + q.v * Math.min(this.age, 0.8) - this.dist,
      near = Math.min(1, 11 * dt);
    this.v = v; // no news for a while: wait there
    if (Math.abs(off) > 10) {
      this.dist += off;
      this.d = q.d;
    } else this.dist += Math.max(-0.5 * v, v + off * 5) * dt * (v || off > 0 ? 1 : 0);
    this.s = T.wrap(this.dist);
    this.dv = this.state === 'ride' ? v * Math.sin(q.e) : 0;
    this.d += (q.d + this.dv * Math.min(this.age, 0.2) - this.d) * near;
    const p = T.at(this.s, this.d);
    this.x = p.x;
    this.z = p.z;
    this.yaw = p.th + (this.e = lerp(this.e ?? q.e, q.e, near));
    this.lean = lerp(this.lean, q.lean, near);
    this.steer = lerp(this.steer, q.steer, near);
    this.whipA = lerp(this.whipA, q.whipA, near);
    this.w = v * T.samp(T.k, this.s);
    const wheel = (at) => {
        const x = this.x + Math.sin(this.yaw) * at,
          z = this.z + Math.cos(this.yaw) * at;
        return Math.max(
          T.ground(x, z, this.s + at),
          T.overRocks(x, z, this.yaw, this.s + at),
          T.overRoots(x, z, this.yaw, this.s + at),
        );
      },
      hit = chassis(this, wheel(this.frame.a), wheel(-this.frame.b), dt);
    if (hit > 2) this.bump = Math.min(0.6, hit * 0.1);
  }
}
