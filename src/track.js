import { COURSES } from './courses.js';
// The course: pure maths, no rendering. Everything is addressed by
//   s = distance along the centreline (m), d = offset to the LEFT of it (m).
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (t) => {
  t = clamp(t, 0, 1);
  return t * t * (3 - 2 * t);
};
export const angDiff = (a, b) => {
  let d = (a - b) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
};
export function makeRng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const hash = (x, z) => {
  let h = Math.imul(x, 374761393) + Math.imul(z, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
export function noise(x, z) {
  const xi = Math.floor(x),
    zi = Math.floor(z),
    u = smooth(x - xi),
    v = smooth(z - zi);
  return lerp(lerp(hash(xi, zi), hash(xi + 1, zi), u), lerp(hash(xi, zi + 1), hash(xi + 1, zi + 1), u), v) * 2 - 1;
}

/** how much of the stone has an edge that cuts: small rocks in a rock garden, the shards standing between them, and loose stones */
const SHARP = { among: 0.12, shards: 0.35, loose: 0.08 };
const SHOULDER = 4; // width of the blend from trail edge to natural terrain
const FLY = { rise: 2.7, dip: 0.8, grade: 0.17 }; // bridges: deck height, how far the other trail sinks, steepest ramp
const CELL = 2.5; // terrain grid size
const HSCALE = 1.15;

/** A worn groove: how deep it is, half the width of its floor, and how far from the middle its walls reach the surface. */
// The race line through root sections: half its width, and how much of a root is left on it.
export const RACE = { half: 0.26, worn: 0.34 };
/** Downhills are built to be ridden fast. radius: tightest turn wanted, shift: how far a turn may be moved for it (hairpins stay hairpins and get a bank instead), width: least room to each side, back: how far the woods stand off, clear: space round the clean line past rocks and trunks */
export const FLOW = { radius: 17, shift: 6, round: 30, width: 2.45, back: 2.4, rock: 0.75, trunk: 1.95 };
export const CANYON = { ledge: 1.5, wall: 1.3, need: 13.2 }; // width of the ledge, how much ground each wall takes, and the speed at the lip that reaches the far side
const GAP = 0.45; // the far side of a gap is this much of the near side's height, so rolling speed carries over it
const ROLL = { top: 1.8, foot: 2.2 }; // a boulder's face: rounded over the top, straight down at 45 degrees more than the trail, rounded out at the foot
const roll = (x, face) =>
  x < ROLL.top
    ? (x * x) / 2 / ROLL.top
    : x < face - ROLL.foot
      ? x - ROLL.top / 2
      : face - (ROLL.top + ROLL.foot) / 2 - Math.max(0, face - x) ** 2 / 2 / ROLL.foot;
/** the start house of a downhill: how high its platform stands, where the ramp ends, and how far back it reaches (m) */
export const HUT = { high: 1.02, foot: 8, back: 18 };
/** the finish arena of a downhill: how far past the line its middle is, and its radius (m) */
export const ARENA = { ahead: 23, r: 16 };
/** Downhill trails are raw. deep: how high the lumps stand (m), line: how much of that is left on the worn line, wild: how much rougher it is down a chute, torn: the same for the stretches where hundreds of braking wheels have dug the ground to pieces. xc: how much of all this the descents of a cross-country lap get */
export const ROUGH = { deep: 0.185, line: 0.58, bank: 0.75, wild: 1.5, torn: 1.9, xc: 0.55, enduro: 0.95 };
/** Chutes: the hill falls away under you. drop: extra metres lost, long: over how many, least: not worth it below this, out: metres of run-out, which never tilts uphill, most: how many to a course, ledge: the step halfway down, which launches whoever comes too fast */
export const CHUTE = {
  down: { drop: 7, least: 3.6, long: 17, out: 32, most: 5, ledge: 0.55, apart: 85 },
  xc: { drop: 4.2, least: 1.8, long: 9, out: 32, most: 3, ledge: 0.25, apart: 110 },
  enduro: { drop: 3.2, least: 1.1, long: 7, out: 17, most: 10, ledge: 0.22, apart: 70, bend: 0.07 },
};
const AIR = ['slab', 'drop', 'jump', 'double', 'steps', 'rollers']; // whatever leaves the bike in the air needs clear ground after it
export const RUT = { deep: 0.16, floor: 0.1, lip: 0.3 };
/** how far out from the edge of the trail the ribs of its shoulder run */
/** the blocks inside the corners of a downhill: how wide, how high, and how far off the edge of the trail (m) */
export const PAD = { wide: 1.9, high: 0.95, gap: 0.4 };
export const RIBS = [0, 0.5, 1.3, 2.4, 4];

/** what can really hurt: these get a "!" on the trail and on the screen. Kept to the worst, or nobody would look */
export const dangerous = (f) =>
  ['chute', 'edge', 'boulders', 'slab'].includes(f.type) ||
  (f.type === 'drop' && f.h >= 1.8) ||
  /\b(steep|chute|wall|gap|canyon)\b/.test(f.label || '');
export class Track {
  constructor(course = COURSES.loam, seed = 7) {
    this.course = course;
    this.air = course.air ?? 1;
    this.rng = makeRng(seed);
    this._centreline();
    this._features();
    this._rough();
    this._terrain();
    this._obstacles();
    this._puddles();
    this._marshals();
    this._markers();
    this._trees();
    this._padding();
    this.arrows = this.arrows.filter((a) => !this.treeHit(a.x, a.z, 1.2)); // never one inside a boulder or a trunk
    for (const a of this.arrows)
      for (const e of [-1, 0, 1]) {
        const p = this.at(a.s, a.d + e * (PAD.wide / 2 - 0.3));
        this.addSolid(p.x, p.z, 0.32, 'padded block');
      }
    this._limits();
  }

  _centreline() {
    const CP = this.course.cp,
      n = CP.length,
      M = 40,
      pts = [],
      cum = [0];
    const cr = (a, b, c, d, t) =>
      0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);
    for (let i = 0; i < n; i++)
      for (let j = 0; j < M; j++) {
        const p = [0, 1, 2].map((k) =>
          cr(CP[(i + n - 1) % n][k], CP[i][k], CP[(i + 1) % n][k], CP[(i + 2) % n][k], j / M),
        );
        pts.push(p);
      }
    if (this.course.kind === 'down') this._flow(pts);
    pts.push(pts[0]);
    for (let i = 1; i < pts.length; i++)
      cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    const L = (this.L = cum[cum.length - 1]);
    this.sAt = (u) => {
      const f = u * M,
        i = Math.min(Math.floor(f), pts.length - 2);
      return lerp(cum[i], cum[i + 1], f - i);
    };
    const N = (this.N = Math.round(L));
    this.ds = L / N;
    this.px = new Float64Array(N);
    this.pz = new Float64Array(N);
    let y = new Float64Array(N);
    for (let i = 0, k = 0; i < N; i++) {
      const s = i * this.ds;
      while (cum[k + 1] < s) k++;
      const t = (s - cum[k]) / (cum[k + 1] - cum[k]);
      this.px[i] = lerp(pts[k][0], pts[k + 1][0], t);
      this.pz[i] = lerp(pts[k][1], pts[k + 1][1], t);
      y[i] =
        lerp(pts[k][2], pts[k + 1][2], t) *
        (this.course.real || this.course.fine ? 1 : HSCALE) *
        (this.course.steep || 1);
    }
    this.py = this.blur(y, 7);
    if (this.course.finish) {
      // a start ramp that already runs downhill where the riders wait, instead of the hidden way back up; it eases into that further behind
      const RAMP = 14,
        EASE = 120,
        G = 0.09,
        k6 = Math.round(6 / this.ds),
        y6 = this.py[k6],
        hill = this.py.slice();
      for (let k = k6 - 1; k > -(RAMP + EASE) / this.ds; k--) {
        const s = k * this.ds,
          i = (k + N) % N;
        this.py[i] = lerp(y6 + G * (6 - Math.max(s, -RAMP)), hill[i], smooth((-RAMP - s) / EASE));
      }
      // downhill riders start from a platform, down a steep ramp
      if (this.course.kind === 'down')
        for (let k = Math.ceil(-HUT.back / this.ds); k * this.ds < HUT.foot; k++) {
          const s = k * this.ds;
          this.py[(k + N) % N] += HUT.high * (s < 0 ? smooth((s + HUT.back) / 3) : 1 - smooth(s / HUT.foot));
        }
    }
    this.climb = 0;
    for (let i = 0; i < N; i++) this.climb += Math.max(0, this.py[(i + 1) % N] - this.py[i]);
    this.th = new Float64Array(N);
    const k = new Float64Array(N);
    const w = (i) => (i + N) % N;
    for (let i = 0; i < N; i++)
      this.th[i] = Math.atan2(this.px[w(i + 1)] - this.px[w(i - 1)], this.pz[w(i + 1)] - this.pz[w(i - 1)]);
    for (let i = 0; i < N; i++) k[i] = angDiff(this.th[w(i + 1)], this.th[w(i - 1)]) / (2 * this.ds);
    this.k = this.blur(k, 3);
    this._flyovers();
  }

  /** Opens up every turn tighter than FLOW.radius, so a downhill can be ridden fast: the points in and around it are pulled towards the middle of their neighbours until it is wide enough. */
  _flow(pts) {
    const n = pts.length,
      step = Math.max(1, Math.round(1.2 / (Math.hypot(pts[40][0] - pts[0][0], pts[40][1] - pts[0][1]) / 40))),
      m = Math.floor(n / step),
      p = Array.from({ length: m }, (_, i) => pts[Math.round((i * n) / m)].slice(0, 2)),
      w = (i) => (i + m) % m;
    const most = FLOW.shift * (this.course.real ? 1 : 2.2),
      home = p.map((q) => [q[0], q[1]]);
    for (let k = 0; k < 900; k++) {
      const pull = new Float64Array(m);
      let any = false;
      for (let i = 0; i < m; i++) {
        const a = p[w(i - 3)],
          b = p[i],
          c = p[w(i + 3)],
          ux = b[0] - a[0],
          uz = b[1] - a[1],
          vx = c[0] - b[0],
          vz = c[1] - b[1],
          bend =
            Math.abs(Math.atan2(ux * vz - uz * vx, ux * vx + uz * vz)) /
            ((Math.hypot(ux, uz) + Math.hypot(vx, vz)) / 2);
        if (bend > 1 / FLOW.radius) {
          any = true;
          for (let q = -9; q <= 9; q++) {
            const j = w(i + q);
            pull[j] = Math.max(pull[j], 1 - Math.abs(q) / 10);
          }
        }
      }
      if (!any) break;
      const old = p.map((q) => [q[0], q[1]]);
      for (let i = 0; i < m; i++)
        if (pull[i]) {
          for (const x of [0, 1]) p[i][x] += pull[i] * 0.5 * ((old[w(i - 3)][x] + old[w(i + 3)][x]) / 2 - old[i][x]);
          const dx = p[i][0] - home[i][0],
            dz = p[i][1] - home[i][1],
            far = Math.hypot(dx, dz);
          if (far > most) {
            p[i][0] = home[i][0] + (dx * most) / far;
            p[i][1] = home[i][1] + (dz * most) / far;
          }
        }
    }
    for (let k = 0; k < FLOW.round; k++) {
      const old = p.map((q) => [q[0], q[1]]);
      for (let i = 0; i < m; i++) {
        const far = Math.min(1, Math.hypot(old[i][0] - home[i][0], old[i][1] - home[i][1]) / 2);
        for (const x of [0, 1]) p[i][x] += far * 0.5 * ((old[w(i - 2)][x] + old[w(i + 2)][x]) / 2 - old[i][x]);
      }
    } // the few that ran into that limit are rounded off
    for (let i = 0; i < n; i++) {
      const f = (i * m) / n,
        a = Math.floor(f);
      for (const x of [0, 1]) pts[i][x] = lerp(p[a][x], p[w(a + 1)][x], f - a);
    }
  }

  /** Where the course crosses itself one pass goes over a wooden bridge and the other dips under it. `lift` is how far the deck stands above the ground. */
  _flyovers() {
    const N = this.N,
      w = (i) => (i + 2 * N) % N;
    this.crossings = [];
    this.flyovers = [];
    this.lift = new Float64Array(N);
    for (let i = 0; i < N; i += 2)
      for (let j = i + 40; j < N; j += 2)
        if (
          N - j + i > 40 &&
          Math.hypot(this.px[i] - this.px[j], this.pz[i] - this.pz[j]) < 1.6 &&
          !this.crossings.some(([a]) => Math.abs(a - i * this.ds) < 20)
        )
          this.crossings.push([i * this.ds, j * this.ds]);
    this.crossings.forEach((pair, n) => {
      const top = (this.course.over || [])[n] ?? 0,
        over = pair[top],
        under = pair[1 - top],
        o = Math.round(over / this.ds),
        u = Math.round(under / this.ds),
        flat = 5,
        y0 = this.py[w(o)] + FLY.rise;
      for (let q = -18; q <= 18; q++) this.py[w(u + q)] -= (FLY.dip * (1 + Math.cos((q / 18) * Math.PI))) / 2;
      const add = new Float64Array(N);
      for (let q = -34; q <= 34; q++)
        add[w(o + q)] = Math.max(0, y0 - Math.max(0, Math.abs(q) - flat) * FLY.grade - this.py[w(o + q)]);
      // only the stretch joined to the crossing
      for (const sd of [-1, 1]) {
        let gone = false;
        for (let q = 0; q <= 34; q++) {
          const k = w(o + sd * q);
          if (gone) add[k] = 0;
          else if (!add[k]) gone = true;
        }
      }
      const soft = this.blur(add, 3);
      for (let k = 0; k < N; k++) {
        this.lift[k] += soft[k];
        this.py[k] += soft[k];
      }
      let s0 = 0,
        s1 = 0;
      while (this.lift[w(o - s0 - 1)] > 0.2) s0++;
      while (this.lift[w(o + s1 + 1)] > 0.2) s1++;
      this.flyovers.push({ over, under, s0: over - s0 * this.ds, s1: over + s1 * this.ds });
    });
  }
  /** height of the bridge deck above the ground at s; 0 nearly everywhere */
  deck(s) {
    return this.samp(this.lift, s);
  }

  blur(a, r) {
    const N = a.length,
      o = new Float64Array(N);
    for (let i = 0; i < N; i++) {
      let t = 0,
        w = 0;
      for (let j = -r; j <= r; j++) {
        const q = r + 1 - Math.abs(j);
        t += a[(i + j + N) % N] * q;
        w += q;
      }
      o[i] = t / w;
    }
    return o;
  }
  wrap(s) {
    s %= this.L;
    return s < 0 ? s + this.L : s;
  }
  delta(a, b) {
    let d = (a - b) % this.L;
    if (d > this.L / 2) d -= this.L;
    if (d < -this.L / 2) d += this.L;
    return d;
  }
  samp(arr, s) {
    const f = this.wrap(s) / this.ds,
      i = Math.floor(f) % this.N;
    return lerp(arr[i], arr[(i + 1) % this.N], f - Math.floor(f));
  }
  /** centreline position + heading at s, shifted d to the left */
  at(s, d = 0) {
    const f = this.wrap(s) / this.ds,
      i = Math.floor(f) % this.N,
      j = (i + 1) % this.N,
      t = f - Math.floor(f);
    const th = this.th[i] + angDiff(this.th[j], this.th[i]) * t;
    return {
      x: lerp(this.px[i], this.px[j], t) + Math.cos(th) * d,
      z: lerp(this.pz[i], this.pz[j], t) - Math.sin(th) * d,
      th,
    };
  }
  project(x, z, hint, win = 12) {
    const N = this.N,
      c = Math.round(this.wrap(hint) / this.ds);
    let bi = 0,
      bd = 1e18;
    for (let j = -win; j <= win; j++) {
      const i = (c + j + 2 * N) % N,
        dx = x - this.px[i],
        dz = z - this.pz[i],
        q = dx * dx + dz * dz;
      if (q < bd) {
        bd = q;
        bi = i;
      }
    }
    const th = this.th[bi],
      dx = x - this.px[bi],
      dz = z - this.pz[bi];
    const a = clamp(dx * Math.sin(th) + dz * Math.cos(th), -this.ds, this.ds);
    let s = this.wrap(bi * this.ds + a),
      p = this.at(s),
      d = (x - p.x) * Math.cos(p.th) - (z - p.z) * Math.sin(p.th);
    if (Math.abs(d) < 9)
      for (let n = 0; n < 3; n++) {
        // the exact spot: in a bend the first guess is some 20 cm out, and on a steep trail that is a step in the ground
        const e = (x - p.x) * Math.sin(p.th) + (z - p.z) * Math.cos(p.th);
        if (Math.abs(e) < 0.002) break;
        s = this.wrap(s + clamp(e / clamp(1 - this.samp(this.k, s) * d, 0.35, 2), -1, 1));
        p = this.at(s);
        d = (x - p.x) * Math.cos(p.th) - (z - p.z) * Math.sin(p.th);
      }
    return { s, d };
  }
  nearest(x, z) {
    let bi = 0,
      bd = 1e18;
    for (let i = 0; i < this.N; i += 4) {
      const dx = x - this.px[i],
        dz = z - this.pz[i],
        q = dx * dx + dz * dz;
      if (q < bd) {
        bd = q;
        bi = i;
      }
    }
    return this.project(x, z, bi * this.ds, 5);
  }

  /** is this spot clear of every other pass of the trail? s says which pass it belongs to */
  free(x, z, s, room = 0.5) {
    const q = this.nearest(x, z);
    return Math.abs(this.delta(q.s, s)) < 25 || Math.abs(q.d) > this.width(q.s) + room;
  }
  /** the wave at s: { f, i: which one, q: how far along it, 0.5 is the crest }, or null */
  waveAt(s) {
    const f = this.inFeature('rollers', s);
    if (!f) return null;
    const x = (this.wrap(s) - f.s0) / f.wave;
    return { f, i: Math.min(f.n - 1, Math.floor(x)), q: x % 1 };
  }
  /** which side of the trail has more room before the next pass */
  roomy(s) {
    const gap = (sd) => {
      let b = 60;
      for (let r = 6; r < 60; r += 3) {
        const p = this.at(s, sd * r),
          q = this.nearest(p.x, p.z);
        if (Math.abs(this.delta(q.s, s)) > 25) {
          b = r;
          break;
        }
      }
      return b;
    };
    return gap(1) >= gap(-1) ? 1 : -1;
  }

  _features() {
    const S = this.sAt,
      N = this.N;
    const C = this.course,
      range = ([a, b]) => [S(a), S(b)];
    this.run = C.finish ? S(C.finish) : 0;
    this.span = this.run ? this.run + 12 : this.L;
    /** enduro: the timed stages, [from, to] in metres. Empty for every other course: there the clock always runs */
    this.stages = (C.stages || []).map(range);
    this.home = this.run; // home: where the finish line is
    this.features = C.features.map(({ a, b, ...o }) => ({ ...o, s0: S(a), s1: S(b) }));
    if (C.kind === 'down') this._straightRoots();
    // Jumps are shaped here, to suit the ground: a long take-off that does not kick, and a landing that fills the room before the next obstacle, so arriving flat out still puts the wheels down on a slope. It may run into the start of a berm, which is only a bank.
    for (const f of this.features)
      if (f.type === 'jump' || f.type === 'double') {
        const next = Math.min(
            ...this.features
              .map((o) =>
                o === f || ['camber', 'edge', 'glade', 'narrow'].includes(o.type)
                  ? 1e3
                  : this.delta(o.s0, f.s0) + (o.type === 'berms' ? 8 : 0),
              )
              .filter((d) => d > 0),
          ),
          fall = (this.samp(this.py, f.s0 - 40) - this.samp(this.py, f.s0)) / 40,
          fast = clamp((fall - 0.16) / 0.05, 0, 1);
        f.up = f.small ? 5.5 : 8.5 + 0.5 * fast + (f.wide ? 2 : 0);
        f.top = f.small ? 2.2 : f.wide || (f.gap ? 3.6 : f.type === 'double' ? 3.9 + 0.5 * fast : 3.5 + 1.8 * fast);
        f.down = clamp(
          next - 2 - f.up - f.top,
          f.small ? 5.5 : 9,
          f.small ? 9 : f.deep ? 73 : f.wide ? 52 : f.gap || this.course.kind === 'down' ? 27 : 20,
        );
        f.s1 = f.s0 + f.up + f.top + f.down;
      }
    if (C.kind === 'down')
      for (const f of this.features) if (f.type === 'drop') f.s0 = Math.min(f.s0, f.s1 - f.h * 4.8); // a big drop needs a long lead-in, or it would throw the bike up
    for (const f of this.features)
      if (f.type === 'slab') {
        f.crest = f.s1;
        f.s0 = f.crest - f.h * 4.6;
        f.face = f.h + (ROLL.top + ROLL.foot) / 2;
        f.s1 = f.crest + f.face;
      } // a boulder in the trail: up its long back, then down its steep face
    for (const f of this.features)
      if (f.type === 'rollers') {
        // waves. Where the riding is fast they are long and low, so there is time to pump each one and the wheels stay down
        if (C.kind === 'four') {
          const near = (q) => this.features.filter((o) => o !== f && o.type !== 'narrow' && q(o));
          f.s0 = Math.max(f.s0 - 14, ...near((o) => o.s0 < f.s0).map((o) => o.s1 + (o.type === 'berms' ? 0 : 2)));
          f.s1 = Math.min(f.s1 + 14, ...near((o) => o.s0 > f.s1).map((o) => o.s0 - (o.type === 'berms' ? 0 : 2)));
        }
        f.n = C.kind ? Math.max(2, Math.round((f.s1 - f.s0) / 9.6)) : 5;
        f.wave = (f.s1 - f.s0) / f.n;
        f.h = C.kind ? Math.min(0.5, f.wave ** 2 * (C.kind === 'four' ? 0.0043 : 0.0036)) : 0.42;
      }
    if (C.kind !== 'four' && !C.practice) this._chutes(CHUTE[C.kind || 'xc']);
    this.pitch = this.features.filter((f) => f.steep);
    for (const f of this.pitch) {
      // cut down into the hill, never built up on it, so the way through can be seen from above; the trail makes the height up again in a long easy run-out
      const n = f.s1 - f.s0,
        out = (f.out = f.steep * 9);
      for (let i = 0; i < N; i++) {
        const x = this.delta(i * this.ds, f.s0),
          q = x / n;
        if (x > 0 && x < n + out)
          this.py[i] -= f.steep * (q < 1 ? q - Math.sin(q * Math.PI * 2) * 0.09 : 1 - smooth((x - n) / out));
      }
    }
    this.canyon = this.features.find((f) => f.deep); // the one real canyon a course can have
    this.bumps = this.features.filter((f) =>
      ['jump', 'double', 'drop', 'rollers', 'steps', 'slab', 'ledges'].includes(f.type),
    );
    const mask = (list, r) => {
      const a = new Float64Array(N);
      for (let i = 0; i < N; i++) {
        const s = i * this.ds;
        for (const f of list) if (s >= f.s0 && s <= f.s1) a[i] = 1;
      }
      return this.blur(a, r);
    };
    const of = (t) => this.features.filter((f) => f.type === t);
    this.rutM = mask(of('ruts'), 3);
    this.mudM = mask(of('mud'), 3);
    this.rockM = mask(
      of('rocks').filter((f) => !f.light),
      3,
    );
    this.ramp = C.kind === 'down' ? 1.55 : 0.68; // how far to its safe side the roll-down of a drop begins
    const bm = mask(of('berms'), 4),
      bk = new Float64Array(N);
    const fast = (this.fast = C.kind === 'down');
    if (fast)
      for (let i = 0; i < N; i++)
        if (
          Math.abs(this.k[i]) > 0.018 &&
          i * this.ds < this.run &&
          !this.features.some(
            (f) =>
              ['drop', 'jump', 'double', 'slab', 'rocks', 'boulders', 'narrow', 'steps', 'rollers'].includes(f.type) &&
              i * this.ds > f.s0 - 4 &&
              i * this.ds < f.s1 + 4,
          )
        )
          bm[i] = Math.max(
            bm[i],
            this.features.some((f) => f.type === 'glade' && i * this.ds > f.s0 - 4 && i * this.ds < f.s1 + 4) ? 0.5 : 1,
          ); // every open turn has a bank to lean on
    for (let i = 0; i < N; i++) bk[i] = bm[i] * clamp(this.k[i] / (fast ? 0.034 : 0.055), -1, 1);
    this.berm = this.blur(bk, 4);
    this.bridgeM = mask(of('bridge'), 1);
    this.camber = mask(of('camber'), 5);
    of('camber').forEach((f) => {
      for (let i = 0; i < N; i++) this.camber[i] *= f.tilt;
    });
    this.edgeM = mask(of('edge'), 9);
    this.edge = of('edge')[0];
    // a downhill rider still landing from steps or a chute needs more room
    const landing = (f) =>
      this.features.some((o) => ['steps', 'chute'].includes(o.type) && f.s0 > o.s0 && f.s0 < o.s1 + 24);
    const W = new Float64Array(N);
    const wide = C.wide.map(([a, b, w]) => [S(a), S(b), w]);
    for (let i = 0; i < N; i++) {
      const s = i * this.ds;
      W[i] = 1.9;
      for (const [a, b, w] of wide) if (s >= a && s <= b) W[i] = w;
      if (fast && s < this.run) W[i] = Math.max(W[i], FLOW.width);
      for (const f of this.features) {
        const room = { slab: 3.2, boulders: 4.4, ...(fast && { drop: 2.7, jump: 2.7, double: 2.7 }) }[f.type];
        if (room && s > f.s0 - 7 && s < f.s1 + 9) W[i] = Math.max(W[i], room);
      }
      for (const f of this.features)
        if ((f.type === 'narrow' || f.half) && s > f.s0 && s < f.s1)
          W[i] = Math.min(W[i], f.half + (fast ? (landing(f) ? 0.9 : 0.4) : 0));
    }
    // singletrack: between the features the trail closes in to a ribbon for a while, then opens again so others can pass
    this.single = [];
    if (C.kind !== 'four') {
      const q = makeRng(101),
        end = (this.run || this.L) - 45,
        busy = (a, b) =>
          this.features.some(
            (f) =>
              !['camber', 'berms', 'edge', ...(fast ? [] : ['glade'])].includes(f.type) &&
              f.s0 < b + 5 &&
              f.s1 > a - (fast && ['drop', 'jump', 'double', 'slab'].includes(f.type) ? 20 : 4), // room to land before it closes in
          ) || C.zones.some(([x, y]) => S(x) < b + 12 && S(y) > a - 12);
      for (let s = 90; s < end;) {
        const a = s;
        let b = a;
        while (b < end && b - a < 58 && !busy(a, b + 2)) b += 2;
        if (b - a >= (fast ? 12 : 15)) {
          if (fast) b = Math.min(b, a + 20 + q() * 25); // a downhill pinches and opens again: pick your line early
          this.single.push([a, b, fast ? 1.2 + q() * 0.3 : 0.92 + q() * 0.25]);
          s = b + (fast ? 18 + q() * 25 : 45 + q() * 45);
        } else s += 4;
      }
      for (const [a, b, w] of this.single)
        for (let i = Math.ceil(a / this.ds); i * this.ds < b; i++) {
          const s = i * this.ds,
            k = smooth(Math.min(1, (s - a) / 7)) * smooth(Math.min(1, (b - s) / 7));
          W[i] = lerp(W[i], Math.min(W[i], w), k);
        }
    }
    this.W = this.blur(W, 4);
    // a downhill and an enduro end in a round, paved arena: the trail simply opens out into a circle, so the ground, the riders and the barriers all follow
    this.arena = null;
    if (fast || C.kind === 'enduro') {
      const s = this.run + ARENA.ahead;
      this.arena = { ...this.at(s), s, r: ARENA.r };
      for (let i = 0; i < N; i++) {
        const o = Math.abs(i * this.ds - s);
        if (o < ARENA.r) this.W[i] = Math.max(this.W[i], Math.sqrt(ARENA.r ** 2 - o * o));
      }
    }
    this.forest = C.forest.map(range); // singletrack squeezed between trees
    this.paved = (C.paved || []).map(range);
    if (this.arena) this.paved.push([this.run + 6, this.arena.s + ARENA.r + 1]);
    // Feed + tech zones. `side` is the sign of d on which helpers stand.
    this.zones = C.zones.map(([a, b], i) => ({
      name: `feed & tech ${i + 1}`,
      s0: S(a),
      s1: S(b),
      side: this.course.real ? this.roomy((S(a) + S(b)) / 2) : 1,
    }));
    this.items = [];
    for (const z of this.zones)
      ['water', 'snack', 'water', 'snack'].forEach((kind, i) => {
        const s = z.s0 + ((z.s1 - z.s0) * (i + 0.5)) / 4,
          d = z.side * (this.width(s) - 0.15);
        this.items.push({ kind, s, d, zone: z, takenAt: -99, ...this.at(s, d) });
      });
    this.callouts = [
      ...this.features
        .filter((f) => f.type !== 'camber')
        .map((f) => ({ s: f.s0, label: f.label, type: f.type, danger: dangerous(f) })),
      ...this.zones.map((z) => ({ s: z.s0, label: 'feed & tech zone', type: 'zone' })),
      ...this.flyovers.flatMap((f) => [
        { s: this.wrap(f.s0), label: 'bridge', type: 'flyover' },
        { s: this.wrap(f.under - 3), label: 'under the bridge', type: 'flyover' },
      ]),
    ].sort((a, b) => a.s - b.s);
  }
  /** is the clock running this far into the race? Always, except between the stages of an enduro */
  timed(dist) {
    return !this.stages.length || this.stages.some(([a, b]) => dist >= a && dist < b);
  }
  /** which stage this far into the race belongs to: the one being ridden, or the next one. Counted from 0 */
  stageAt(dist) {
    const i = this.stages.findIndex(([, b]) => dist < b);
    return i < 0 ? this.stages.length - 1 : i;
  }
  width(s) {
    return this.samp(this.W, s);
  }
  inFeature(type, s) {
    s = this.wrap(s);
    return this.features.find((f) => f.type === type && s >= f.s0 && s <= f.s1);
  }
  zoneAt(s) {
    s = this.wrap(s);
    return this.zones.find((z) => s >= z.s0 && s <= z.s1);
  }

  /** how long the built-up landing of a drop can be before the next obstacle */
  /** Downhill, roots in a turn cannot be ridden at speed: each root section moves to the nearest straight, clear bit of trail, shorter if need be, or goes. */
  _straightRoots() {
    const FLY = ['jump', 'double', 'drop', 'slab', 'chasm'],
      end = (this.run || this.L) - 30;
    for (const f of this.features.filter((o) => o.type === 'roots')) {
      f.dice = [f.s0, f.s1];
      const long = f.s1 - f.s0;
      let best = null;
      const ok = (a, b, lim) => {
        if (a < 20 || b > end) return false;
        for (let s = a - 9; s <= b + 4; s++) if (Math.abs(this.samp(this.k, s)) > lim) return false;
        return (
          !this.features.some(
            (o) =>
              o !== f &&
              !['camber', 'edge'].includes(o.type) &&
              o.s1 + (FLY.includes(o.type) ? 28 : 6) > a &&
              o.s0 - (FLY.includes(o.type) ? 12 : 4) < b,
          ) && !this.zones?.some((z) => z.s1 + 4 > a && z.s0 - 4 < b)
        );
      };
      for (const [len, lim, far] of [
        [long, 0.02, 60],
        [12, 0.02, 90],
        [9, 0.024, 140],
        [8, 0.03, 200],
      ]) {
        if (len > long) continue;
        for (let x = 0; x <= far && !best; x++)
          for (const q of [x, -x]) if (!best && ok(f.s0 + q, f.s0 + q + len, lim)) best = [f.s0 + q, f.s0 + q + len];
        if (best) break;
      }
      if (best) [f.s0, f.s1] = best;
      else f.gone = true;
    }
    this.lostRoots = this.features.filter((f) => f.gone);
    this.features = this.features.filter((f) => !f.gone);
  }
  /** Really steep pieces, cut into the straightest open stretches of a downhill or of the descents on a lap, spread along the way */
  _chutes({ drop: deepest, least, long, out, most, ledge, apart, bend = 0.06 }) {
    const end = this.run || this.L,
      room = long + out,
      kept = [
        ...this.course.zones.map(([a, b]) => [this.sAt(a), this.sAt(b)]),
        ...this.flyovers.flatMap((f) => [
          [f.s0 - 12, f.s1 + 12],
          [f.under - 25, f.under + 25],
        ]),
      ], // tech zones and bridges stay as they are
      list = [];
    const timed = this.course.stages?.map(([a, b]) => [this.sAt(a) + 14, this.sAt(b) - room - 4]);
    for (let s = 70; s < end - room - 45; s += 2) {
      const e = s + long;
      if (timed && !timed.some(([a, b]) => s > a && s < b)) continue; // an enduro has them on its stages only
      if (kept.some(([a, b]) => a < s + room && b > s - 4)) continue;
      if (
        this.features.some((f) => {
          if (['camber', 'edge', 'berms', 'glade'].includes(f.type)) return false;
          const soft = ['roots', 'ruts', 'mud', 'narrow'].includes(f.type) || f.light;
          return f.s1 > s - (AIR.includes(f.type) ? 9 : 4) && f.s0 < (soft ? e + 9 : s + room);
        })
      )
        continue;
      let turn = 0;
      for (let q = s - 8; q < e + 12; q += 1.5) turn = Math.max(turn, Math.abs(this.samp(this.k, q)));
      const drop = Math.min(deepest, (this.samp(this.py, e) - this.samp(this.py, e + out) - 0.03 * out) / 1.2);
      if (turn < bend && drop > least)
        list.push([(this.samp(this.py, s) - this.samp(this.py, e)) / long - turn * 3 + drop * 0.05, s, drop]);
    }
    list.sort((a, b) => b[0] - a[0]);
    const got = [];
    for (const [, s, drop] of list)
      if (got.length < most && got.every((q) => Math.abs(q[0] - s) > apart)) got.push([s, drop]);
    this.chutes = got
      .sort((a, b) => a[0] - b[0])
      .map(([s, drop]) => ({ type: 'chute', label: 'steep chute', s0: s, s1: s + long, drop, ledge }));
    const easy = (u) => u + Math.sin(u * Math.PI * 2) * -0.03; // nearly even, eased at both ends
    for (const f of this.chutes)
      for (let i = 0; i < this.N; i++) {
        const x = i * this.ds - f.s0;
        if (x > 0 && x < room)
          this.py[i] -= f.drop * (x < long ? smooth(x / long) * 0.45 + (x / long) * 0.55 : 1 - easy((x - long) / out));
      }
    this.features.push(...this.chutes);
  }
  /** Lumps, holes and washed-out patches all along a downhill, and calmer ground where wheels leave it or come back to it. The worn line is the smoother one. */
  _rough() {
    this.lumps = null;
    const xc = (!this.course.kind || this.course.kind === 'enduro') && !this.course.practice;
    if (this.course.kind !== 'down' && !xc) return;
    const end = this.run || this.L,
      a = new Float64Array(this.N);
    for (let i = 0; i < this.N; i++) {
      const s = i * this.ds;
      if (
        s < 14 ||
        s > end - 14 ||
        (xc && (s < 60 || s > end - 60 || this.zoneAt(s))) ||
        this.paved.some(([p, q]) => s > p - 3 && s < q + 3) ||
        this.deck(s) > 0.01
      )
        continue;
      a[i] = clamp(0.62 + 0.55 * noise(s * 0.05, 71), 0.25, 1);
      a[i] = lerp(a[i], ROUGH.torn, smooth((noise(s * 0.028, 133) - 0.12) / 0.16));
      for (const f of this.features) {
        if (f.type === 'chute' && s > f.s0 && s < f.s1 + 16) a[i] = ROUGH.wild;
        else if (AIR.includes(f.type) && s > f.s0 - 5 && s < f.s1 + 2) {
          const land = f.up && s > f.s0 + f.up + f.top + 5;
          a[i] = Math.min(a[i], land ? 0.4 : 0);
        } else if (f.type === 'drop' && s > f.s0 - 5 && s < f.s1 + 12) a[i] = Math.min(a[i], 0.25);
      }
      if (xc) {
        // only where it goes down: climbs and flat ground are ridden smooth
        const fall = (this.samp(this.py, s - 5) - this.samp(this.py, s + 5)) / 10;
        a[i] *= (this.course.kind ? ROUGH.enduro : ROUGH.xc) * smooth((fall - 0.05) / 0.07);
      }
    }
    this.lumps = this.blur(a, 3);
  }
  /** how much of the rough ground is left on a berm: every wheel packs the same bank, so it rides smooth */
  packedBank(s) {
    return this.berm ? 1 - ROUGH.bank * smooth((Math.abs(this.samp(this.berm, s)) - 0.05) / 0.35) : 1;
  }
  roughAt(s, d) {
    const m = this.lumps ? this.samp(this.lumps, s) : 0;
    if (m < 0.01) return 0;
    let step = 0;
    for (const f of this.chutes || []) {
      const x = (s - f.s0) / (f.s1 - f.s0);
      if (x > 0 && x < 1) step = f.ledge * (x < 0.5 ? smooth(x / 0.5) : 1 - smooth((x - 0.5) / 0.09));
    }
    const n = 0.5 + 0.5 * (0.55 * noise(s * 0.72, d * 0.95 + 11) + 0.45 * noise(s * 0.31 + 7, d * 0.5 + 40)),
      worn = lerp(ROUGH.line, 1, smooth((Math.abs(d - this.line(s)) - 0.25) / 0.8));
    return step + ROUGH.deep * m * n * worn * this.packedBank(s);
  }
  _runout(f) {
    if (!f.long) return this.fast ? 14 : 9;
    const next = Math.min(
      ...this.features
        .map((o) => (o === f || ['glade', 'berms', 'camber', 'edge'].includes(o.type) ? 1e3 : this.delta(o.s0, f.s1)))
        .filter((d) => d > 0),
    );
    return clamp(next - 3, 15, 27);
  }
  /** where a boulder's open side ends, which is never a straight line, and how its back is rounded and lumpy (1 is its full height) */
  rim(s) {
    return 0.42 + 0.3 * noise(s * 0.55, 31);
  }
  /** the way round a boulder: a wet hollow everybody has churned to soup. Safe, but it costs far more time than rolling the rock */
  bog(s, d) {
    if (!this.fast) return 0;
    const f = this.features.find((q) => q.type === 'slab' && s > q.s0 - 3 && s < q.s1 + 3);
    return f
      ? smooth((d * f.safe - this.rim(s) - 0.4) / 0.3) * smooth((s - f.s0 + 3) / 2) * smooth((f.s1 + 3 - s) / 2)
      : 0;
  }
  hump(s, d) {
    return 1 - 0.035 * Math.max(0, -d - 0.4) ** 2 - 0.05 * Math.max(0, noise(s * 0.7 + 9, d * 1.1 + 4));
  }
  /** Man-made shapes added on top of the smooth profile */
  extra(s, d = 0) {
    s = this.wrap(s);
    let h = 0;
    for (const f of this.bumps) {
      const x = s - f.s0;
      if (x < 0 || x > 100) continue;
      if (f.type === 'drop') {
        // one side is a sheer drop, the other a roll-down ramp
        const u = f.s1 - f.s0;
        if (x < u) h += f.h * smooth(x / u);
        else {
          const safe = this.fast ? smooth((d * f.safe - 0.9) / 0.8) : smooth((d * f.safe - 0.5) / 0.35),
            sheer = x < u + 0.45 ? 1 - (x - u) / 0.45 : 0;
          h += f.h * lerp(sheer, 1 - smooth((x - u) / (f.h * 4.5)), safe);
          f.bank ??=
            f.h < 2 ? 0 : clamp((0.17 - (this.samp(this.py, f.s1 + 1) - this.samp(this.py, f.s1 + 8)) / 7) * 6.5, 0, 1);
          if (f.long == null) {
            f.long = f.h > 2.4 && this.course.kind === 'down' ? 1 : 0;
            if (f.long) f.bank = Math.max(f.bank, (f.h - 1.7) * 0.62 + 0.25);
          } // a big one on flat ground gets a built-up landing that slopes away, as on a real course
          if (f.bank)
            h += f.bank * (1 - safe) * (1 - sheer) * (1 - smooth((x - u - 0.6) / (f.run ??= this._runout(f))));
        }
      } else if (f.type === 'slab') {
        if (s < f.s1)
          h +=
            (s < f.crest ? f.h * smooth(x / (f.crest - f.s0)) : f.h - roll(s - f.crest, f.face)) *
            (1 - smooth((d * f.safe - this.rim(s)) / 0.35)) *
            this.hump(s, d * f.safe); // it fills most of the trail; there is flat ground past its safe side
      } else if (f.type === 'steps') {
        if (s < f.s1) {
          const n = Math.round((f.s1 - f.s0) / (f.loam ? 4.6 : 2.6)),
            q = ((x / (f.s1 - f.s0)) * n) % 1,
            lip = f.loam ? 0.78 : 0.86;
          h +=
            f.h *
            (q < lip
              ? f.loam
                ? smooth(q / lip)
                : q / lip
              : f.loam
                ? 1 - smooth((q - lip) / (1 - lip))
                : (1 - q) / 0.14);
        }
      } else if (f.type === 'ledges') {
        // on a climb: up onto each one, then easier ground to the next
        if (s < f.s1) {
          const n = Math.max(1, Math.round((f.s1 - f.s0) / 4.2)),
            q = ((x / (f.s1 - f.s0)) * n) % 1;
          h += f.h * (q < 0.14 ? smooth(q / 0.14) : 1 - (q - 0.14) / 0.86);
        }
      } else if (f.type === 'rollers') {
        if (s < f.s1) h += (f.h * (1 - Math.cos((x / f.wave) * Math.PI * 2))) / 2;
      } else if (x < f.up) h += f.h * Math.pow(x / f.up, 1.6);
      else if (f.deep) h += this.chasm(f, x, d);
      else if (x < f.up + f.top)
        h += f.wide
          ? f.h * (lerp(1, 0.32, (x - f.up) / f.top) - f.gap * Math.sin(Math.pow((x - f.up) / f.top, 0.55) * Math.PI))
          : f.gap
            ? f.h * (lerp(1, GAP, (x - f.up) / f.top) - f.gap * Math.sin(((x - f.up) / f.top) * Math.PI))
            : f.type === 'double'
              ? f.h * (1 - 0.28 * Math.sin(((x - f.up) / f.top) * Math.PI))
              : f.h;
      else if (f.wide) {
        const q = x - f.up - f.top,
          low = -0.7 * f.h;
        if (q < f.down)
          h += q < 27 ? lerp(f.h * 0.32, low, smooth(q / 27)) : low * (1 - smooth((q - 27) / (f.down - 27)));
      } // a huge gap has its landing dug into the hill, so a steep slope meets the bike
      else if (x < f.up + f.top + f.down) h += f.h * (f.gap ? GAP : 1) * (1 - smooth((x - f.up - f.top) / f.down));
    }
    return h + this.chopAt(s, d) + this.roughAt(s, d);
  }
  /** Past the lip of a canyon: x metres into the feature. Sheer walls, a floor far below, the ledge along the safe side, and a landing dug deep into the slope beyond. */
  chasm(f, x, d) {
    const u = x - f.up,
      far = -0.8,
      low = -5.5,
      dig = 56,
      len = f.down - dig;
    if (u >= f.top) {
      const q = u - f.top;
      return q >= f.down
        ? 0
        : q < dig
          ? lerp(far, low, (smooth((q + 6) / (dig + 6)) - 0.036) / 0.964)
          : low * (1 - smooth((q - dig) / len));
    }
    const rim = lerp(f.h, far, smooth(u / f.top)),
      ledge = smooth((d * f.safe - (this.width(f.s0 + x) - CANYON.ledge)) / 0.3);
    return rim - f.deep * smooth(u / CANYON.wall) * smooth((f.top - u) / CANYON.wall) * (1 - ledge);
  }
  /** How deep a landing is dug into the hill at s, so the hillside around it can be cut back to match */
  dug(s) {
    let m = 0;
    for (const f of this.bumps)
      if (f.wide) {
        const x = this.delta(s, f.s0) - f.up - f.top;
        if (x > -1 && x < f.down) m = Math.max(m, -this.extra(this.wrap(s), 0));
      }
    return m;
  }
  /** How far across the canyon s is: 0 to 1 between the rims, or null anywhere else */
  over(s) {
    const f = this.canyon;
    if (!f) return null;
    const u = (this.delta(this.wrap(s), f.s0) - f.up) / f.top;
    return u > 0 && u < 1 ? u : null;
  }
  /** the height of the rim-to-rim line there: below it, you are in the canyon */
  brink(s) {
    const f = this.canyon;
    return this.samp(this.py, s) + lerp(f.h, -0.8, smooth(this.over(s)));
  }
  /** Worn ground: ripples dug by braking before the tight turns, and lumpy natural bumps. `side` is the smoother line. */
  chopAt(s, d = 0) {
    for (const c of this.chop || []) {
      if (s < c.s0 || s > c.s1) continue;
      const x = s - c.s0,
        ends = smooth(x / 1.6) * smooth((c.s1 - s) / 1.6),
        easy = 1 - 0.7 * smooth(((d * c.side) / this.width(s) - 0.05) / 0.5);
      const w = c.brake
        ? Math.pow(0.5 - 0.5 * Math.cos((x / 1.9) * Math.PI * 2), 1.4)
        : 0.5 + 0.3 * Math.sin(x * 2.3 + d * 0.5) + 0.2 * Math.sin(x * 3.7 + 1.3 - d * 0.9);
      return c.h * w * ends * easy * this.packedBank(s);
    }
    return 0;
  }
  _chop() {
    if (this.course.kind === 'four') {
      this.chop = [];
      return;
    } // a built track, kept smooth
    const L = this.L,
      picks = [];
    const bend = (a, b) => {
      let m = 0;
      for (let s = a; s <= b; s += 1.5) m = Math.max(m, Math.abs(this.samp(this.k, s)));
      return m;
    };
    const clear = (a, b, brake) =>
      a > 40 &&
      b < (this.run || L) - 25 &&
      !this.features.some(
        (f) =>
          f.type !== 'camber' &&
          !(brake && f.type === 'berms') &&
          (f.type === 'berms'
            ? f.s1 + 2 > a && f.s0 < b
            : f.s1 + (f.down || 0) + (!brake || AIR.includes(f.type) ? 14 : 3) > a && f.s0 < b + 5),
      ) &&
      !this.zones.some((z) => z.s1 > a - 5 && z.s0 < b + 5) &&
      !this.paved.some(([p, q]) => q > a && p < b) &&
      !this.rails.some((o) => o.s > a - 5 && o.s < b + 5) &&
      this.deck(a) < 0.02 &&
      this.deck(b) < 0.02 &&
      this.deck((a + b) / 2) < 0.02;
    const far = (s, m) => picks.every((q) => Math.abs(this.delta(q.s0, s)) > m),
      flat = (a, b) => {
        for (let s = a; s <= b; s += 1.5)
          if (Math.abs(this.samp(this.berm, s)) > (this.fast ? 0.85 : 0.5)) return false;
        return true;
      };
    for (const brake of [true, false]) {
      const list = [];
      for (let s = 42; s < L - 40; s += brake ? 1 : 2) {
        const e = s + (brake ? 10 : 15);
        if (!clear(s, e, brake) || bend(s, e) > 0.075 || (brake && !flat(s, e))) continue;
        const fall = this.samp(this.py, s) - this.samp(this.py, e);
        const turn = bend(e, e + 7);
        if (brake && turn < (this.course.kind === 'down' ? 0.03 : 0.055)) continue; // gentler turns count downhill, where they are taken twice as fast
        list.push([brake ? turn + fall * 0.02 : fall * 0.1 + noise(s * 0.3, 5), s, e]);
      }
      const most = brake
        ? this.course.tips
          ? 1
          : Math.max(3, Math.round((this.run || L) / (this.fast ? 85 : 110)))
        : this.fast
          ? 5
          : 3; // riders brake before nearly every tight turn, so that is where the ground gets chewed up
      list.sort((a, b) => b[0] - a[0]);
      let n = 0;
      for (const [v, s, e] of list) {
        if (n >= most) break;
        if (!far(s, brake ? 38 : L / 11)) continue;
        n++;
        picks.push({
          s0: s,
          s1: e,
          brake,
          h: (brake ? 0.085 : 0.15) * (this.fast ? 0.8 : 1),
          side: brake ? Math.sign(this.samp(this.k, e + 4)) || 1 : n % 2 ? 1 : -1,
        });
      }
    }
    this.chop = picks;
    for (const c of picks) this.callouts.push({ s: c.s0, label: c.brake ? 'braking bumps' : 'bumps', type: 'bumps' });
    this.callouts.sort((a, b) => a.s - b.s);
  }
  /** Some of the turns have ruts worn right round them. They have their own dice, so nothing else on a course moves. */
  _bendRuts() {
    this.bendRuts = [];
    if (this.course.kind === 'four') return;
    const r = makeRng(61),
      sharp = this.course.kind === 'down' ? 0.026 : 0.045,
      end = (this.run || this.L) - 25,
      K = (s) => this.samp(this.k, s);
    for (let s = 45; s < end; s++) {
      if (Math.abs(K(s)) < sharp) continue;
      const q = Math.sign(K(s)),
        a = s;
      while (s < end && K(s) * q > sharp * 0.75) s++;
      const b = s,
        luck = r();
      if (b - a < 7 || b - a > 45 || luck > 0.6 || this.bendRuts.some((o) => a - o.s1 < 45)) continue;
      let ok = true;
      for (let x = a - 3; x < b + 3; x += 2)
        if (
          this.width(x) < 1.5 ||
          this.width(x) > 3 ||
          this.deck(x) > 0.02 ||
          this.samp(this.bridgeM, x) > 0.05 ||
          this.samp(this.edgeM, x) > 0.05
        )
          ok = false;
      if (
        !ok ||
        this.features.some(
          (f) =>
            !['camber', 'berms'].includes(f.type) &&
            f.s1 + (f.down || 0) + (AIR.includes(f.type) ? 14 : 3) > a &&
            f.s0 < b + 5,
        ) ||
        this.zones.some((z) => z.s1 > a - 5 && z.s0 < b + 5) ||
        this.paved.some(([p, e]) => e > a && p < b) ||
        this.rails.some((o) => o.s > a - 5 && o.s < b + 5)
      )
        continue;
      this.bendRuts.push({ s0: a, s1: b, q });
      this.callouts.push({ s: a, label: 'rutted corner', type: 'ruts' });
    }
    for (const o of this.bendRuts)
      for (let i = Math.floor(o.s0 / this.ds); i <= o.s1 / this.ds; i++)
        this.rutM[i] = Math.max(
          this.rutM[i],
          0.8 * smooth((i * this.ds - o.s0) / 3) * smooth((o.s1 - i * this.ds) / 3),
        );
    this.callouts.sort((a, b) => a.s - b.s);
  }
  rutLines(s) {
    const k = Math.min(1, this.width(s) / 1.7);
    return [k * (0.62 + 0.2 * Math.sin(s * 0.11)), k * (-0.66 + 0.2 * Math.sin(s * 0.09 + 2))];
  }
  surf(s, d, ruts = true) {
    let h = this.samp(this.py, s) + this.extra(s, d) + this.samp(this.camber, s) * d;
    const b = this.samp(this.berm, s);
    if (b)
      h +=
        (this.fast ? 1.6 : 1.45) *
        Math.abs(b) *
        Math.pow(clamp((-d * Math.sign(b)) / this.width(s), 0, 1), this.fast ? 1.5 : 1.7);
    if (ruts) {
      const m = this.samp(this.rutM, s);
      if (m > 0.05)
        for (const r of this.rutLines(s)) {
          const q = Math.abs(d - r);
          if (q < RUT.lip) h -= m * RUT.deep * Math.min(1, (RUT.lip - q) / (RUT.lip - RUT.floor));
        }
    }
    return h;
  }
  heightAt(s, d, x, z) {
    const W = this.width(s),
      ad = Math.abs(d);
    if (ad <= W) return this.surf(s, d);
    const t = this.terrain(x, z);
    if (ad >= W + SHOULDER) return t;
    if (this.deck(s) > 0.2) return lerp(this.surf(s, Math.sign(d) * W), t, smooth((ad - W) / 0.35));
    return Math.max(
      lerp(this.surf(s, Math.sign(d) * W), t, smooth((ad - W) / (this.samp(this.bridgeM, s) > 0.4 ? 0.7 : SHOULDER))),
      ad > W + 1.2 ? t + 0.03 : -1e9,
    );
  }
  ground(x, z, hint, win = 12) {
    const p = this.project(x, z, hint, win);
    return this.heightAt(p.s, p.d, x, z);
  }

  _terrain() {
    const X = this.course.cp.map((p) => p[0]),
      Z = this.course.cp.map((p) => p[1]),
      x0 = Math.min(...X) - 126,
      x1 = Math.max(...X) + 128,
      z0 = Math.min(...Z) - 124,
      z1 = Math.max(...Z) + 128,
      lake = this.course.lake,
      river = this.course.river,
      rise = this.course.land?.rise,
      nx = Math.round((x1 - x0) / CELL) + 1,
      nz = Math.round((z1 - z0) / CELL) + 1;
    const H = new Float32Array(nx * nz),
      D = new Float32Array(nx * nz),
      V = new Float32Array(nx * nz);
    const step = 4,
      M = Math.floor(this.N / step),
      floor = river ? river.y + 0.7 : Math.min(...this.py) - 7;
    // the hillside the course lies on, carried on past the trail so the valley and the mountain are on the right sides
    let gx = 0,
      gz = 0;
    const lie = (x, z) => clamp(gx * (x - this.px[0]) + gz * (z - this.pz[0]), -60, 80);
    if (rise) {
      const n = this.N,
        mean = (a) => a.reduce((t, v) => t + v, 0) / n,
        mx = mean(this.px),
        mz = mean(this.pz),
        mh = mean(this.py);
      let xx = 0,
        zz = 0,
        xz = 0,
        xh = 0,
        zh = 0;
      for (let i = 0; i < n; i++) {
        const a = this.px[i] - mx,
          b = this.pz[i] - mz,
          e = this.py[i] - mh;
        xx += a * a;
        zz += b * b;
        xz += a * b;
        xh += a * e;
        zh += b * e;
      }
      const D2 = xx * zz - xz * xz;
      gx = ((xh * zz - zh * xz) / D2) * rise;
      gz = ((zh * xx - xh * xz) / D2) * rise;
    }
    const gy = this.py.map((y, i) => y - this.lift[i]),
      own = gy.map((y, i) => y - lie(this.px[i], this.pz[i])); // height above that hillside
    for (let j = 0; j < nz; j++)
      for (let i = 0; i < nx; i++) {
        const x = x0 + i * CELL,
          z = z0 + j * CELL;
        let sw = 0,
          sh = 0,
          bd = 1e18,
          bi = 0,
          gd = 1e18,
          gi = 0;
        for (let q = 0; q < M; q++) {
          const a = q * step,
            dx = x - this.px[a],
            dz = z - this.pz[a],
            r = dx * dx + dz * dz + 1;
          const w = 1 / (r * Math.sqrt(r));
          sw += w;
          sh += w * own[a];
          if (r < bd) {
            bd = r;
            bi = a;
          }
          if (r < gd && this.lift[a] < 0.2) {
            gd = r;
            gi = a;
          }
        }
        if (this.lift[bi] >= 0.2 && Math.sqrt(gd) < 9) {
          bd = gd;
          bi = gi;
        } // under a bridge the ground belongs to the lower trail
        const p = this.project(x, z, bi * this.ds, 4),
          dist = Math.max(Math.abs(p.d), Math.sqrt(bd) - 4 > 12 ? Math.sqrt(bd) : 0),
          W = this.width(p.s);
        let h = sh / sw + lie(x, z);
        const far = smooth((dist - 6) / 40);
        h +=
          far * (noise(x / 38, z / 38) * 5 + noise(x / 14 + 9, z / 14) * 1.6) +
          smooth((dist - 45) / 120) * (10 + noise(x / 60, z / 60 + 5) * 14);
        const up = this.deck(p.s),
          base = this.samp(this.py, p.s) - up;
        h = lerp(base, h, smooth((dist - W - 1) / (rise ? 4.5 : 11)));
        if (rise && dist > 8) {
          h = Math.max(h, floor + noise(x / 20, z / 20) * 0.5);
        }
        if (river)
          h = lerp(
            Math.min(h, river.y - 1.4),
            h,
            smooth((Math.abs(z - river.z - Math.sin(x / 45) * 7) - river.w * 0.7) / 6),
          );
        const em = this.samp(this.edgeM, p.s);
        if (em > 0.02) {
          const E = this.edge,
            g = p.d * E.side > 0 ? E : E.other; // a ridge falls away on its other side as well, though less
          if (g)
            h -= em * g.depth * smooth((dist - W - 1.2) / 7) * (1 - smooth((dist - (g.from ?? 45)) / (g.over ?? 50)));
        }
        const bm = this.samp(this.bridgeM, p.s);
        if (bm > 0.02) h -= bm * 1.9 * (1 - smooth((dist - 9) / 9));
        const dug = this.dug(p.s);
        if (dug > 0.05) h -= dug * (1 - smooth((dist - W - 2) / 10));
        const cn = this.over(p.s);
        if (cn != null) h -= this.canyon.deep * smooth(cn * 5) * smooth((1 - cn) * 5) * (1 - smooth((dist - 24) / 16)); // the canyon runs on through the hill on both sides
        if (lake)
          h = lerp(Math.min(h, lake.y - 1.6), h, smooth((Math.hypot(x - lake.x, z - lake.z) / lake.r - 0.9) / 0.55));
        const id = j * nx + i;
        H[id] = h;
        D[id] = dist;
        V[id] = dist < W + 1.2 && up < 0.2 && !this.gone(p.s) ? Math.min(h, this.samp(this.py, p.s)) - 0.9 : h;
      }
    this.grid = { x0, z0, nx, nz, cell: CELL, H, D, V };
  }
  /** the height of the ground as it is drawn beside the trail: straight between the ribs of its shoulder, then open hillside. Plants and people stand on this */
  drawn(x, z, hint) {
    let p = hint;
    if (!p || this.distGrid(x, z) < Math.abs(p.d) - 0.8)
      p = this.nearest(x, z); /* another stretch of trail is closer */
    const low = this.terrain(x, z, this.grid.V),
      W = this.width(p.s),
      e = Math.abs(p.d) - W;
    if (e <= 0 || e >= 4 || this.gone(p.s) || this.deck(p.s) > 0.2)
      return e <= 0 && !this.gone(p.s) ? this.surf(p.s, p.d) : low;
    const i = RIBS.findIndex((q) => e < q) - 1,
      q = Math.sign(p.d),
      y = (r) => {
        const d = q * (W + r),
          a = this.at(p.s, d);
        return (r ? this.heightAt(p.s, d, a.x, a.z) : this.surf(p.s, d)) - (r === 4 ? 0.25 : 0);
      };
    return Math.max(low, lerp(y(RIBS[i]), y(RIBS[i + 1]), (e - RIBS[i]) / (RIBS[i + 1] - RIBS[i])));
  }
  terrain(x, z, H = this.grid.H) {
    const g = this.grid,
      fx = clamp((x - g.x0) / CELL, 0, g.nx - 1.001),
      fz = clamp((z - g.z0) / CELL, 0, g.nz - 1.001),
      i = Math.floor(fx),
      j = Math.floor(fz),
      u = fx - i,
      v = fz - j;
    const a = H[j * g.nx + i],
      b = H[j * g.nx + i + 1],
      c = H[(j + 1) * g.nx + i],
      d = H[(j + 1) * g.nx + i + 1];
    return u + v < 1 ? a + (b - a) * u + (c - a) * v : d + (c - d) * (1 - u) + (b - d) * (1 - v); // same diagonal as the mesh
  }
  distGrid(x, z) {
    const g = this.grid;
    return g.D[
      clamp(Math.round((z - g.z0) / CELL), 0, g.nz - 1) * g.nx + clamp(Math.round((x - g.x0) / CELL), 0, g.nx - 1)
    ];
  }

  /** Roots that snake along the trail instead of across it: thick in the root sections, plus a few patches of their own. */
  _longRoots() {
    const r = makeRng(23);
    this.rails = [];
    const patches = this.features.filter((f) => f.type === 'roots').map((f) => [f.s0, f.s1]),
      L = this.L;
    const calm = (a, b) => {
      for (let s = a; s <= b; s += 2)
        if (
          Math.abs(this.samp(this.k, s)) > (this.fast ? 0.024 : 0.07) ||
          this.deck(s) > 0.02 ||
          Math.abs(this.samp(this.berm, s)) > 0.1 ||
          this.samp(this.edgeM, s) > 0.05 ||
          this.stages.some(([a]) => s > a - 24 && s < a + 6) // where everyone brakes for the start of a stage
        )
          return false;
      return (
        !this.features.some((f) => f.type !== 'camber' && f.s1 > a - 18 && f.s0 < b + 9) &&
        !this.zones.some((z) => z.s1 > a - 5 && z.s0 < b + 5) &&
        !this.paved.some(([p, q]) => q > a && p < b)
      );
    };
    if (this.course.kind !== 'four')
      for (const woods of [true, false])
        for (let s = 70, n = 0; s < (this.run || L) - 60 && patches.filter((p) => p.own).length < 3; s += 6) {
          const e = s + 13,
            inWoods = this.forest.some(([a, b]) => s > a && e < b);
          if (inWoods !== woods || !calm(s, e) || patches.some((p) => p.own && Math.abs(this.delta(p[0], s)) < L / 6))
            continue;
          patches.push(Object.assign([s, e], { own: true }));
          this.callouts.push({ s, label: 'long roots', type: 'roots' });
        }
    this.callouts.sort((a, b) => a.s - b.s);
    for (const { 0: a, 1: b, own } of patches)
      for (let s = a + 1; s < b - 1; s += own ? 3.6 + r() * 2.6 : 4.5 + r() * 4) {
        const len = 3.2 + r() * 3,
          mid = Math.min(s + len / 2, b),
          W = this.width(mid),
          sd = r() < 0.5 ? -1 : 1,
          d = own ? sd * (0.15 + r() * (W - 0.6)) : sd * (0.72 + r() * Math.max(0, W - 1.05)),
          slope = own ? -sd * (0.02 + r() * 0.15) : sd * r() * 0.06; // among the crossways roots the middle stays clear
        const o = { s: mid, len, d, slope, wob: 0.06 + r() * 0.06, ph: r() * 6, r: 0.055 + r() * 0.03 };
        if (!own) {
          let clash = false;
          for (let x = -len / 2; x <= len / 2; x += 0.2)
            if (Math.abs(this.railD(o, x) - this.line(mid + x)) < 0.5) clash = true;
          if (clash) continue;
        } // the race line stays clear
        this.rails.push(o);
      }
  }
  /** where a long root lies across the trail, x metres from its middle */
  railD(o, x) {
    if (o.path) return this._along(o, x, 1)[1];
    return o.d + o.slope * x + o.wob * Math.sin(x * 1.7 + o.ph);
  }
  /** how steeply it runs across the trail there */
  railSlope(o, x) {
    return o.path
      ? (this.railD(o, x + 0.12) - this.railD(o, x - 0.12)) / 0.24
      : o.slope + o.wob * 1.7 * Math.cos(x * 1.7 + o.ph);
  }
  /** a branch is a row of points [metres along the trail from o.s, d, thickness, height]; look one up by distance along the trail (`by` 1) or by 0..1 along the branch (`by` 0) */
  _along(o, x, by) {
    const p = o.path,
      n = p.length - 1;
    let i, f;
    if (by) {
      const q = p[n][0] > p[0][0] ? 1 : -1;
      i = 0;
      while (i < n - 1 && (p[i + 1][0] - x) * q < 0) i++;
      f = clamp((x - p[i][0]) / (p[i + 1][0] - p[i][0] || 1), 0, 1);
    } else {
      const q = clamp(x, 0, 1) * n;
      i = Math.min(n - 1, Math.floor(q));
      f = q - i;
    }
    return p[i].map((v, k) => lerp(v, p[i + 1][k], f));
  }
  /** The shape of a root, shared by the drawing and the wheels: where it runs [s, d], and at t = 0..1 how thick it is and how high its middle lies. */
  rootRun(o) {
    return [-o.len / 2, o.len / 2];
  }
  rootAt(o, q) {
    if (o.path) {
      const p = this._along(o, q / o.len + 0.5, 0);
      return [o.s + p[0], p[1]];
    }
    return o.ang == null
      ? [o.s + q, this.railD(o, q)]
      : [
          o.s +
            Math.tan(o.ang) * q +
            (Math.sin(q * 2.3 + o.s) * 0.13 + Math.sin(q * 5.1 + o.s * 1.7) * 0.05) *
              Math.min(1, (o.len / 2 - o.foot * q) * 1.4),
          o.d + q,
        ];
  }
  rootLie(o, t, len) {
    if (o.path) {
      const p = this._along(o, t, 0),
        k = this.worn(o.s + p[0], p[1]);
      return { rad: p[2] * k, y: p[3] * k };
    }
    if (o.foot) {
      // from a tree: u = 0 at the trunk, 1 at the tip
      const u = o.foot > 0 ? 1 - t : t,
        e = (1 - u) * len,
        sink = e < 0.45 ? 1 - e / 0.45 : 0,
        [s, d] = this.rootAt(o, (t - 0.5) * len),
        up = Math.max(0, 1 - (u * len) / 0.8),
        rad =
          o.r *
          (1.12 - 0.68 * u + 0.3 * up * up) *
          (1 + 0.13 * noise(u * len * 2.3 + o.s, 7)) *
          (1 - 0.5 * sink) *
          this.worn(s, d),
        under = Math.max(0, noise(u * len * 0.85 + o.s * 3.1, 19) - 0.25) * (1 - up); // here and there it dips into the soil and comes up again
      return { rad, y: rad * (0.05 - 1.5 * under) - o.r * 1.75 * sink * sink + up * up * 0.12 };
    }
    const e = Math.min(t, 1 - t) * len,
      sink = e < 0.45 ? 1 - e / 0.45 : 0;
    return {
      rad: o.r * (0.95 - 0.38 * Math.abs(t * 2 - 0.7) ** 1.5) * (1 - 0.5 * sink),
      y: o.r * (0.05 - 1.75 * sink * sink),
    };
  }
  /** The race line through the roots: a strip where many wheels have worn them down to a third of their size. */
  worn(s, d) {
    return lerp(RACE.worn, 1, smooth((Math.abs(d - this.line(s)) - RACE.half) / 0.35));
  }
  /** Root sections: every root starts at the foot of a tree beside the trail, thick at the trunk and thinner towards its tip. `off` roots run away from the trail. */
  _rootGardens() {
    const r = makeRng(83);
    this.rootTrees = [];
    this.offRoots = [];
    for (const f of this.features)
      if (f.type === 'roots')
        for (
          let s = f.s0 + 0.5, sd = r() < 0.5 ? -1 : 1;
          s < f.s1;
          s += (1.7 + r() * 1.3) * (this.fast ? 1.45 : 1), sd = r() < 0.75 ? -sd : sd
        ) {
          const q = [sd, -sd].find((q) => this._treeSpot(s, q, 1));
          if (!q) continue;
          const W = this.width(s),
            d = q * (W + (this.fast ? 1.7 : 0.95) + r() * 0.5),
            thick = 0.085 + r() * 0.035;
          this.rootTrees.push({ s, d, h: 0.85 + r() * 0.5, k: r() });
          const grow = (list, to, ang, fat) =>
            list.push({
              s: s + (Math.tan(ang) * (to - d)) / 2,
              d: (d + to) / 2,
              len: Math.abs(to - d),
              ang,
              r: thick * fat,
              foot: Math.sign(d - to),
            });
          for (let n = 0, m = 2 + Math.floor(r() * 2); n < m; n++)
            grow(this.roots, -q * W * (r() * 1.35 - 0.35), (n - (m - 1) / 2) * 0.5 + (r() - 0.5) * 0.35, 1 - 0.15 * n);
          for (let n = 0; n < 3; n++)
            grow(this.offRoots, d + q * (0.7 + r() * 0.9), (n - 1) * 0.85 + (r() - 0.5) * 0.4, 0.9);
          for (const e of [-1, 1])
            if (r() < 0.7) grow(this.offRoots, d - q * (0.45 + r() * 0.2), e * (1 + r() * 0.15), 0.85); // along the edge of the trail
        }
  }
  /** A branch off root `o` at t: it leaves at an angle, bends, tapers and dives into the soil. `along`: it swings round to run with the trail, where a front wheel can catch on it. */
  _branch(r, o, t, len, fat, along) {
    const [a, b] = this.rootRun(o),
      q = a + (b - a) * t,
      [s0, d0] = this.rootAt(o, q),
      [s1, d1] = this.rootAt(o, q + 0.1 * (o.foot ? -o.foot : 1)),
      run = Math.atan2(d1 - d0, s1 - s0),
      root = this.rootLie(o, t, b - a),
      w = root.rad * fat,
      n = Math.max(6, Math.round(len / 0.16)),
      path = [];
    const e = along ? (Math.cos(run) >= 0 ? 1 : -1) * (Math.abs(Math.cos(run)) < 0.35 && r() < 0.5 ? -1 : 1) : 0,
      turn = (r() < 0.5 ? -1 : 1) * (0.5 + r() * 0.55),
      ph = r() * 9,
      sway = 0.22 + r() * 0.2,
      drift = (r() - 0.5) * 0.16;
    let x = 0,
      d = d0,
      g = along ? Math.atan2(Math.sin(run) * 0.8, e * 0.75) : run + turn;
    for (let i = 0; i <= n; i++) {
      const u = i / n,
        end = Math.max(0, (u - 0.72) / 0.28),
        rad = w * (1.05 - 0.7 * u) * (1 + 0.14 * noise(i * 0.6 + ph, 3)),
        under = Math.max(0, noise(i * 0.35 + ph, 11) - 0.3);
      path.push([x, d, rad, i ? rad * (-0.12 - 1.1 * under) - w * 1.5 * end * end : root.y]);
      if (along) {
        const aim = e > 0 ? 0 : Math.PI,
          bend = Math.atan2(Math.sin(aim - g), Math.cos(aim - g));
        g += bend * 0.42;
        const l = g + sway * Math.sin(i * 0.55 + ph) + drift,
          c = Math.cos(l) * e;
        x += (e * Math.max(0.45, c) * len) / n;
        d += (Math.sin(l) * len) / n;
      } else {
        g += noise(i * 0.5 + ph, 5) * 0.55 - turn * 0.05;
        x += (Math.cos(g) * len) / n;
        d += (Math.sin(g) * len) / n;
      }
    }
    return { s: s0, d: d0, r: w, path, len };
  }
  /** Side roots of every root. Some run with the trail: slippery rails in the wet, always clear of the race line. The rest are short and only bumpy. */
  _branches() {
    const r = makeRng(131),
      T = this;
    this.shoots = [];
    const swings = [];
    for (const o of this.roots)
      for (let n = r() < 0.75 ? 1 : 2; n > 0; n--)
        for (let tries = 0; tries < 5; tries++) {
          const u = 0.25 + r() * 0.5,
            b = this._branch(r, o, o.foot > 0 ? 1 - u : u, 1.5 + r() * 2.3, 0.62 + r() * 0.2, true),
            W = this.width(o.s),
            mid = b.path[b.path.length >> 1][0];
          if (
            b.path.some(
              ([x, d], i) => Math.abs(d) > W - 0.1 || (i > 2 && Math.abs(d - T.line(b.s + x)) < (T.fast ? 0.7 : 0.52)),
            ) ||
            swings.some((q) => Math.abs(q.s - b.s - mid) < 1.6 && Math.abs(q.d - b.path[b.path.length >> 1][1]) < 0.3)
          )
            continue;
          b.s = b.s + mid;
          b.d = b.path[b.path.length >> 1][1];
          for (const p of b.path) p[0] -= mid;
          b.len = Math.abs(b.path[b.path.length - 1][0] - b.path[0][0]);
          b.branch = true;
          swings.push(b);
          break;
        }
    for (const o of [...this.roots, ...this.offRoots, ...this.rails])
      for (let n = 1 + Math.floor(r() * 2.6); n > 0; n--) {
        const u = 0.18 + r() * 0.64,
          b = this._branch(r, o, o.foot > 0 ? 1 - u : u, 0.35 + r() * 0.8, 0.4 + r() * 0.25, false);
        if (b.r > 0.012) this.shoots.push(b);
      }
    for (const o of swings)
      if (r() < 0.7) {
        const b = this._branch(r, o, 0.3 + r() * 0.4, 0.3 + r() * 0.6, 0.6, false);
        if (b.r > 0.01) this.shoots.push(b);
      }
    this.rails.push(...swings);
  }
  /** The part of a downhill loop nobody rides: no trail is drawn there. */
  gone(s) {
    return !!this.run && s > (this.arena ? this.arena.s + this.arena.r + 1 : this.run + 75) && s < this.L - 25;
  }
  /** How far a race goes: so many laps, or to the bottom of a downhill course. 999 laps means riding round and round behind the menu. */
  goal(laps) {
    return this.run && laps < 99 ? this.run : laps * this.L;
  }
  /** Is there room for a trunk beside the trail here? */
  _treeSpot(s, q, out) {
    if (
      this.deck(s) > 0.02 ||
      this.zones.some((z) => s > z.s0 - 6 && s < z.s1 + 4) ||
      (this.samp(this.edgeM, s) > 0.05 && (this.edge.other || q === this.edge.side)) ||
      this.samp(this.bridgeM, s) > 0.05 ||
      this.features.some(
        (f) => ['drop', 'jump', 'double', 'slab', 'boulders'].includes(f.type) && s > f.s0 - 5 && s < f.s1 + 12,
      )
    )
      return false;
    const p = this.at(s, q * (this.width(s) + out + 0.2)),
      n = this.nearest(p.x, p.z);
    return Math.abs(n.d) > this.width(n.s) + 0.8 && this.free(p.x, p.z, s, 1);
  }
  _rootBeads() {
    // every root as a row of round beads for the tyres to roll over
    this.beads = new Map();
    for (const o of [...this.roots, ...this.rails, ...this.offRoots, ...this.shoots]) {
      const [a, b] = this.rootRun(o),
        n = Math.ceil((b - a) / (o.path ? 0.06 : 0.09));
      for (let i = 0; i <= n; i++) {
        const [s0, d] = this.rootAt(o, a + ((b - a) * i) / n),
          s = this.wrap(s0),
          p = this.at(s, d),
          { rad, y } = this.rootLie(o, i / n, b - a);
        if (y + rad < 0.01) continue;
        const k = Math.floor(s / 2);
        if (!this.beads.has(k)) this.beads.set(k, []);
        this.beads.get(k).push({
          x: p.x,
          z: p.z,
          r: rad,
          y: (Math.abs(d) <= this.width(s) ? this.surf(s, d) : this.heightAt(s, d, p.x, p.z)) + y,
        });
      }
    }
  }
  /** Same as overRocks, for roots. */
  overRoots(x, z, yaw, s, R = 0.437) {
    if (!this.beads) this._rootBeads();
    let top = -1e9;
    const sx = Math.sin(yaw),
      sz = Math.cos(yaw),
      k = Math.floor(this.wrap(s) / 2),
      n = Math.floor(this.L / 2);
    for (let b = k - 1; b <= k + 1; b++)
      for (const o of this.beads.get(b < 0 ? b + n : b > n ? b - n - 1 : b) || []) {
        const dx = o.x - x,
          dz = o.z - z,
          u = dx * sx + dz * sz,
          lat = Math.max(0, Math.abs(dx * sz - dz * sx) - 0.05);
        if (lat >= o.r) continue;
        const q = R + Math.sqrt(o.r * o.r - lat * lat);
        if (Math.abs(u) < q) top = Math.max(top, o.y + Math.sqrt(q * q - u * u) - R);
      }
    return top;
  }
  /** a line that keeps the wheels off the long roots */
  dodge(s) {
    const near = [];
    for (const o of this.rails) {
      const x = this.delta(s, o.s);
      if (Math.abs(x) < o.len / 2 + 1) near.push(this.railD(o, x));
    }
    if (!near.length) return 0;
    const lim = this.width(s) - 0.35;
    let best = 0,
      low = 1e9;
    for (let d = -lim; d <= lim; d += 0.15) {
      let c = Math.abs(d) * 0.12;
      for (const q of near) c += Math.max(0, 0.55 - Math.abs(d - q));
      if (c < low) {
        low = c;
        best = d;
      }
    }
    return best;
  }

  /** where a good rider aims on open trail: up on the bank in the turns of a downhill, otherwise off the long roots */
  lane(s) {
    const b = this.fast ? this.samp(this.berm, s) : 0;
    return Math.abs(b) > 0.15 ? -b * this.width(s) * 0.28 : this.dodge(s);
  }
  /** The clean line through a rock garden (also what rivals aim for). */
  line(s) {
    const g = this.among(s);
    if (g) {
      const x = this.delta(this.wrap(s), g.s0);
      return (
        (g.half ? 0.2 : 1.7) *
        (1 - this.airy(s)) *
        (1 - this.tight(s)) *
        Math.sin(x * 0.1) *
        smooth(x / 10) *
        smooth((g.s1 - g.s0 - x) / 10)
      );
    }
    return this.fast ? this.width(s) * 0.26 * Math.sin(s * 0.1 + 1) : this.width(s) * 0.42 * Math.sin(s * 0.15 + 1);
  }
  /** 0 to 1: how close s is to a gap or a jump among the trees. The clean line runs straight down the middle there, and the trunks stand further back. */
  airy(s) {
    let m = 0;
    for (const f of this.features)
      if (f.type === 'double' || f.type === 'jump') {
        const x = this.delta(s, f.s0);
        if (x > -14 && x < f.s1 - f.s0 + 12) m = Math.max(m, smooth((x + 14) / 9) * smooth((f.s1 - f.s0 + 12 - x) / 9));
      }
    return m;
  }
  /** 0 to 1: how much the trail turns around here. In the turns between trees the clean line keeps to the middle and the gap is wider, as nobody weaves through a corner. */
  tight(s) {
    let m = 0;
    for (let x = -12; x <= 12; x += 4) m += Math.abs(this.samp(this.k, this.wrap(s + x))) / 7;
    return smooth((m - 0.02) / 0.025);
  }
  /** the glade or boulder maze at s: things stand in the trail there, and one clean line winds between them */
  among(s) {
    return this.inFeature('glade', s) || this.inFeature('boulders', s);
  }
  /** Glades: a wide, steep piece of trail with trees standing in it. A gap runs through them on the clean line; everything else is up to the rider. */
  _glades() {
    const r = makeRng(29),
      q8 = makeRng(47);
    this.trunks = [];
    this.bigs = [];
    for (const f of this.features)
      if (f.type === 'boulders') {
        let q = 1;
        for (let s = f.s0 + 3; s < f.s1 - 1; s += 5.6 + q8() * 1.4, q = -q) {
          // big rocks left and right in turn, as tall as the rider
          const big = 0.85 + q8() * 0.5,
            gap = this.width(s) + 0.4 - this.line(s) * q,
            d = this.line(s) + q * (big + 1.7 + q8() * Math.max(0, gap - big - 1.7));
          this.bigs.push({ s, d, r: big, h: big * (1.15 + q8() * 0.5), rot: q8() * 6.28 });
        }
      } else if (f.type === 'slab')
        for (const [x, big] of [
          [-0.5, 1.25],
          [-3.4, 1.5],
          [-6.6, 1.05],
        ]) {
          const s = f.crest + x;
          this.bigs.push({
            s,
            d: -f.safe * (this.width(s) + big * 0.8),
            r: big,
            h: big * 1.5 + f.h * 0.25,
            rot: q8() * 6.28,
          });
        } // the rest of the outcrop it belongs to
    const e = makeRng(53);
    for (const f of this.features)
      if (f.type === 'narrow' && !f.open) {
        const woods = this.forest.some(([a, b]) => f.s0 > a && f.s1 < b);
        let q = e() < 0.5 ? 1 : -1;
        for (let s = f.s0 + 1.5; s < f.s1 - 0.5; s += 2.6 + e() * 1.2, q = -q) {
          // gateposts nobody put there
          const tree = woods && e() < 0.7,
            big = 0.42 + e() * 0.2,
            d = q * (this.width(s) + 0.6 + (tree ? 0.42 : big + 0.25) + (this.fast ? 0.7 : 0) + e() * 0.3); // at downhill speed a gate needs some air
          if (tree) this.trunks.push({ s, d, h: 0.95 + e() * 0.4, k: e(), rad: 0.42 });
          else this.bigs.push({ s, d, r: big, h: big * (1.2 + e() * 0.5), rot: e() * 6.28 });
        }
      }
    for (const f of this.features)
      if (f.type === 'glade')
        for (let s = f.s0 + 8; s < f.s1 - 5; s += 8.5 + r() * 3)
          for (const q of r() < 0.5 ? [1, -1] : [-1, 1])
            for (let n = 0; n < 12; n++) {
              const at = s + r() * 3,
                lim = this.width(at) - 0.7,
                d = q * r() * lim;
              if (
                Math.abs(d - this.line(at)) < FLOW.trunk + Math.max(1.6 * this.airy(at), 1.1 * this.tight(at)) ||
                this.trunks.some((o) => Math.abs(o.s - at) < 5 && Math.abs(o.d - d) < 2.3)
              )
                continue;
              this.trunks.push({ s: at, d, h: 0.95 + r() * 0.45, k: r(), rad: 0.42 });
              break;
            }
  }

  _obstacles() {
    const r = this.rng;
    this.rocks = [];
    this.roots = [];
    for (const f of this.features) {
      if (f.type === 'rocks' && !f.steep)
        for (let s = f.s0; s < f.s1; s += f.light ? 1.9 : 0.8)
          for (let q = 0; q < (f.light ? 1 : 3); q++) {
            const W = this.width(s),
              d = (r() * 2 - 1) * W * 1.1,
              big = !f.light && r() < 0.5,
              R = big ? 0.3 + r() * 0.3 : 0.13 + r() * 0.13;
            const ss = s + r() * 0.8,
              gap = Math.abs(d - this.line(ss)) - R;
            if (gap < (this.fast ? (big ? FLOW.rock : 0.4) : big ? 0.42 : 0.15)) continue;
            const o = { s: ss, d, r: R, h: R * (0.3 + r() * 0.3), rot: r() * 6, ...this.at(ss, d) };
            if (!big && o.rot % 1 < SHARP.among && gap > (this.fast ? FLOW.rock : 0.42)) {
              o.sharp = true;
              o.h = R * (0.7 + (o.rot % 0.3));
            }
            this.rocks.push(o);
          }
      if (f.type === 'roots')
        for (let [s, e] = f.dice || [f.s0, f.s1]; s < e; s += 1.1 + r() * 1.5) (r(), r(), r(), r()); // roots have their own dice now; this keeps every rock where it has always been
    }
    // sharp shards standing among the rounded rocks, always clear of the clean line (own dice, so nothing else on the course moves)
    const q = makeRng(77);
    for (const f of this.features)
      if (f.type === 'rocks' && !f.light && !f.steep)
        for (let s = f.s0 + 1; s < f.s1; s += 1.1 + q() * 0.9) {
          const W = this.width(s),
            R = 0.17 + q() * 0.1,
            d = (q() * 2 - 1) * (W - 0.15),
            h = R * (0.75 + q() * 0.3),
            rot = q() * 6,
            p = this.at(s, d);
          if (
            Math.abs(d - this.line(s)) < R + (this.fast ? FLOW.rock : 0.42) ||
            this.rocks.some((o) => Math.hypot(o.x - p.x, o.z - p.z) < (o.r + R) * 0.8) ||
            rot % 1 > SHARP.shards
          )
            continue;
          this.rocks.push({ s, d, r: R, h, rot, sharp: true, ...p });
        }
    const g = makeRng(91);
    for (const f of this.pitch)
      for (let s = f.s0; s < f.s1; s += 0.75)
        for (let i = 0; i < 4; i++) {
          // the steep ones: bigger blocks, packed closer, with one way down between them
          const W = this.width(s),
            d = (g() * 2 - 1) * W * 1.1,
            big = g() < 0.6,
            R = big ? 0.34 + g() * 0.32 : 0.14 + g() * 0.14,
            h = R * (0.38 + g() * 0.3),
            ss = s + g() * 0.75,
            rot = g() * 6,
            sharp = !big && g() < SHARP.loose;
          if (Math.abs(d - this.line(ss)) - R < (this.fast ? FLOW.rock : big || sharp ? 0.42 : 0.2)) continue;
          const p = this.at(ss, d);
          if (this.rocks.some((o) => Math.hypot(o.x - p.x, o.z - p.z) < (o.r + R) * 0.7)) continue;
          this.rocks.push({ s: ss, d, r: R, h, rot, ...(sharp ? { sharp } : {}), ...p });
        }
    this._glades();
    this._rootGardens();
    this._longRoots();
    this._branches();
    this._chop();
    this._bendRuts();
    if (this.fast) {
      // stones washed loose all the way down, rounded ones, most of them beside the worn line (own dice)
      const g = makeRng(123);
      for (let s = 24; s < this.run - 20; s += (this.inFeature('chute', s) ? 0.8 : 2.1) / (this.course.stones || 1.5)) {
        const W = this.width(s),
          d = (g() * 2 - 1) * W,
          R = 0.09 + g() ** 2 * 0.15 * (this.course.stones ? 1.6 : 1.35),
          h = R * (0.35 + g() * 0.25),
          rot = g() * 6,
          p = this.at(s, d);
        if (
          this.samp(this.lumps, s) < 0.2 ||
          Math.abs(d - this.lane(s)) - R < 0.35 ||
          Math.abs(d - this.line(s)) - R < 0.35 ||
          this.pitch.some((f) => s > f.s0 - 1 && s < f.s1 + 1) ||
          this.features.some((f) => AIR.includes(f.type) && s > f.s1 - 3 && s < f.s1 + 12) || // landings are raked clear
          this.rocks.some((o) => Math.hypot(o.x - p.x, o.z - p.z) < o.r + R)
        )
          continue;
        this.rocks.push({ s, d, r: R, h, rot, ...p });
      }
    }
    this.rockB = new Map();
    this.rootB = new Map();
    const put = (m, o) => {
      const k = Math.floor(o.s / 4);
      if (!m.has(k)) m.set(k, []);
      m.get(k).push(o);
    };
    this.rocks.forEach((o) => put(this.rockB, o));
    this.roots.forEach((o) => put(this.rootB, o));
  }
  /** Height of the ground a rock sits on; its top is o.h above that. The drawing uses the same dome, so what you see is what the wheel meets. */
  rockY(o) {
    return o.y0 ?? (o.y0 = this.surf(o.s, clamp(o.d, -this.width(o.s), this.width(o.s))));
  }
  /** How high a round tyre standing at x, z has to be so that no part of it is inside a rock. Also reports which rock (`hitRock`). */
  overRocks(x, z, yaw, s, R = 0.437) {
    let top = -1e9;
    this.hitRock = null;
    const sx = Math.sin(yaw),
      sz = Math.cos(yaw),
      k = Math.floor(this.wrap(s) / 4);
    for (let b = k - 1; b <= k + 1; b++)
      for (const o of this.rockB.get(b) || []) {
        const dx = o.x - x,
          dz = o.z - z;
        if (dx * dx + dz * dz > (o.r + R) ** 2) continue;
        const ahead = dx * sx + dz * sz,
          lat = Math.max(0, Math.abs(dx * sz - dz * sx) - 0.05);
        if (lat >= o.r) continue;
        const k = o.sharp ? 1 - lat / o.r : Math.sqrt(1 - (lat / o.r) ** 2),
          half = o.r * k,
          peak = o.h * k,
          a = Math.max(-R, ahead - half),
          e = Math.min(R, ahead + half),
          base = this.rockY(o);
        if (a >= e) continue;
        for (let i = 0; i <= 13; i++) {
          const u = i > 12 ? clamp(ahead, a, e) : a + ((e - a) * i) / 12,
            off = Math.abs(u - ahead) / half,
            y =
              base +
              peak * (o.sharp ? Math.max(0, 1 - off) : Math.sqrt(Math.max(0, 1 - off * off))) +
              Math.sqrt(Math.max(0, R * R - u * u)) -
              R;
          if (y > top) {
            top = y;
            this.hitRock = o;
          }
        }
      }
    return top;
  }
  /** Hollows that fill when it is wet. Shared by the picture and the physics. */
  _puddles() {
    const r = makeRng(99),
      mud = this.features.filter((q) => q.type === 'mud');
    this.puddles = [];
    this.puddleB = new Map();
    for (let n = 0; n < 90; n++) {
      const f = mud[n % (mud.length || 1)],
        s = f && n < 34 ? lerp(f.s0, f.s1, r()) : r() * this.L,
        W = this.width(s),
        d = (r() * 2 - 1) * (W - 0.6),
        R = 0.35 + r() * 0.6;
      if (
        this.extra(s) > 0.05 ||
        this.extra(s + 1) > 0.05 ||
        Math.abs(this.samp(this.berm, s)) > 0.1 ||
        this.samp(this.bridgeM, s) > 0.1 ||
        this.deck(s) > 0.05
      )
        continue;
      const o = { s, d, r: R, n },
        k = Math.floor(s / 4);
      this.puddles.push(o);
      if (!this.puddleB.has(k)) this.puddleB.set(k, []);
      this.puddleB.get(k).push(o);
    }
  }
  /** is this spot one of the hollows that are a sheet of ice in icy weather? */
  frozen(s, d) {
    return this.near(this.puddleB, s).some((p) => Math.hypot(this.delta(p.s, s) / 1.4, p.d - d) < p.r * 0.95);
  }
  near(map, s) {
    const k = Math.floor(s / 4);
    return [...(map.get(k - 1) || []), ...(map.get(k) || []), ...(map.get(k + 1) || [])];
  }

  /** Downhill only: a marshal before everything that can bring a rider down, and never a long stretch without one. They stand just outside the poles. */
  _marshals() {
    this.marshals = [];
    // enduro: somebody with the start list sits beside the line of every stage
    this.timers = this.stages.map(([a]) => {
      const s = a - 0.8, // in front of the arch, where the rider stops
        spot = (q) => ({ s, q, d: q * (this.width(s) + 0.95), ...this.at(s, q * (this.width(s) + 0.95)) }),
        full = (q) => this.trunks.some((o) => Math.abs(o.s - s) < 3 && o.d * q > 0);
      const t = spot(full(1) ? -1 : 1),
        c = a + 6, // the clock stands further on, on whichever side the rider looks
        from = this.at(a - 1.2, 0),
        aside = (q) => {
          const p = this.at(c, q * (this.width(c) + 0.75)),
            w = Math.atan2(p.x - from.x, p.z - from.z) - from.th;
          return Math.abs(Math.atan2(Math.sin(w), Math.cos(w)));
        },
        q = aside(1) < aside(-1) ? 1 : -1;
      t.clock = { s: c, q, d: q * (this.width(c) + 0.75), ...this.at(c, q * (this.width(c) + 0.75)) };
      return t;
    });
    if (this.course.kind !== 'down') return;
    const post = (s) => {
      if (s < 25 || s > this.run - 25 || this.marshals.some((m) => Math.abs(m.s - s) < 50)) return;
      const k = this.samp(this.k, s + 6),
        first = Math.abs(k) > 0.01 ? -Math.sign(k) : Math.floor(s) % 2 ? 1 : -1; // outside of the bend, where you see furthest
      for (const q of [first, -first]) {
        const p = this.at(s, q * (this.width(s) + 1.9));
        if (this.samp(this.edgeM, s) > 0.05 && q === this.edge.side) continue;
        if (this.distGrid(p.x, p.z) < this.width(s) + 1.2) continue; // another part of the trail runs there
        if ([...this.rootTrees, ...this.trunks, ...this.bigs].some((o) => Math.abs(o.s - s) < 2.5 && o.d * q > 0))
          continue;
        this.marshals.push({ s, q, x: p.x, z: p.z, th: p.th });
        return;
      }
    };
    const risky = this.features.filter(
      (f) => !f.light && ['chute', 'jump', 'double', 'drop', 'rocks', 'steps'].includes(f.type),
    );
    for (const f of [...risky].sort((a, b) => (b.type === 'chute') - (a.type === 'chute'))) {
      const had = this.marshals.length;
      for (const by of [5, 12, 20, -24]) if (this.marshals.length === had) post(f.s0 - by);
    }
    for (let s = 40; s < this.run; s += 20) if (!this.marshals.some((m) => Math.abs(m.s - s) < 90)) post(s);
    this.marshals.sort((a, b) => a.s - b.s);
  }
  /** Downhill only: `pegs`, flexible lime poles down both edges, closer together in the turns, and `arrows`, padded blocks on the inside of every real corner (`way`: 1 left, -1 right), so that nobody cuts it. */
  _markers() {
    this.pegs = [];
    this.pegB = new Map(); // by stretches of 4 m
    this.arrows = [];
    if (this.course.kind !== 'down') return;
    const clear = (s, d, r) => {
      const p = this.at(s, d);
      return this.over(s) == null &&
        this.deck(s) < 0.15 &&
        this.distGrid(p.x, p.z) > this.width(s) + r &&
        this.free(p.x, p.z, s, 0.3)
        ? p
        : null;
    };
    for (const q of [-1, 1])
      for (let s = 14; s < this.run - 4;) {
        const bend = Math.abs(this.samp(this.k, s)) > 0.03,
          p = clear(s, q * (this.width(s) + 0.4), 0.2);
        if (p) {
          const peg = { s, q, x: p.x, z: p.z, hit: null },
            k = Math.floor(s / 4);
          this.pegs.push(peg);
          this.pegB.set(k, [...(this.pegB.get(k) || []), peg]);
        }
        s += bend ? 4 : 8;
      }
    for (let s = 20; s < this.run - 20; s++) {
      const way = Math.sign(this.samp(this.k, s));
      let end = s;
      while (end < this.run - 12 && this.samp(this.k, end) * way > 0.04) end++;
      if (end - s < 7) {
        s = Math.max(s, end);
        continue;
      }
      // at the tightest point, where cutting in would pay; a long corner is closed off more than once
      let tight = s;
      for (let a = s; a < end; a++) if (Math.abs(this.samp(this.k, a)) > Math.abs(this.samp(this.k, tight))) tight = a;
      for (const a of end - s > 26 ? [s + (end - s) * 0.25, s + (end - s) * 0.7] : [tight])
        for (const by of [0, 2, -2, 4]) {
          const d = way * (this.width(a + by) + PAD.gap + PAD.wide / 2),
            p = clear(a + by, d, PAD.wide / 2);
          if (!p || this.marshals.some((m) => Math.hypot(m.x - p.x, m.z - p.z) < 2.2)) continue;
          this.arrows.push({ s: a + by, d, way, x: p.x, z: p.z, th: this.at(a + by).th });
          break;
        }
      s = end;
    }
  }
  /** Where people stand to watch: along a downhill's last straight and beside the jumps, drops and rocks. No tree grows there, or its branches would hide them. */
  watched(s, d) {
    if (this.arena && Math.abs(s - this.arena.s) < ARENA.r + 12) {
      const p = this.at(s, d);
      if (Math.hypot(p.x - this.arena.x, p.z - this.arena.z) < ARENA.r + 7) return true;
    }
    if (this.arrows.some((m) => s > m.s - 9 && s < m.s + 2 && d * m.d > 0 && Math.abs(d) < Math.abs(m.d) + 1.6))
      return true;
    if (this.marshals.some((m) => s > m.s - 7 && s < m.s + 3 && d * m.q > 0 && Math.abs(d) < this.width(s) + 5))
      return true;
    if (Math.abs(d) > this.width(s) + 7.5) return false;
    if (this.run && s > this.run - 50 && s < this.run + 8) return true;
    if (this.forest.some(([a, b]) => s > a && s < b)) return false;
    return this.features.some(
      (f) => !f.light && ['rocks', 'jump', 'double', 'drop'].includes(f.type) && s > f.s0 - 2 && s < f.s1 + 7,
    );
  }
  _trees() {
    const r = this.rng,
      g = this.grid;
    this.trees = [];
    this.treeB = new Map();
    this.moor = this.course.moor == null ? null : this.samp(this.py, this.sAt(this.course.moor)); // the tree line, as a height
    const clear = [
      ...this.zones.map((z) => ({ ...this.at((z.s0 + z.s1) / 2), r: 24 })),
      { ...this.at(0), r: 34 },
      ...(this.arena ? [{ ...this.arena, r: ARENA.r + 11 }] : []), // room for the people, the tents and the big screen
      ...(this.course.huts || []).map(([x, z]) => ({ x, z, r: 10 })),
      ...(this.course.lake ? [{ ...this.course.lake, r: this.course.lake.r * 1.25 }] : []),
      ...this.timers.flatMap((t) => [
        { ...t, r: 3 },
        { ...t.clock, r: 4 },
        { ...this.at(t.s + 3.4, t.d * 0.6), r: 3 }, // nothing between the rider and the clock
      ]),
    ];
    const mix = { max: 3000, base: 0.28, pine: 0.56, ...this.course.theme.trees },
      fixed = clear.slice(this.zones.length + 1),
      open = (x, z) => fixed.every((c) => Math.hypot(x - c.x, z - c.z) > c.r);
    const taken = new Set(),
      add = (x, z, kind, h, y) => {
        const t = { x, z, kind, h, rot: r() * 6.28, tint: r(), y };
        if (this.moor != null && y > this.moor) return;
        if (this.course.kind === 'down' && this.distGrid(x, z) < 5) return; // room to run wide and get away with it: only the glades have trees in reach
        if (this.rootTrees.some((q) => Math.hypot(q.x - x, q.z - z) < 1.6)) return;
        this.trees.push(t);
        const k = Math.floor(x / 5) + ',' + Math.floor(z / 5);
        if (!this.treeB.has(k)) this.treeB.set(k, []);
        this.treeB.get(k).push(t);
      };
    for (const o of [...this.rootTrees, ...this.trunks]) {
      const p = this.at(o.s, o.d);
      Object.assign(o, { x: p.x, z: p.z });
      const t = {
          x: p.x,
          z: p.z,
          kind: 'tall',
          h: o.h,
          rot: (o.k * 40) % 6.28,
          tint: (o.k * 7) % 1,
          rad: o.rad,
          y: this.ground(p.x, p.z, o.s),
        },
        k = Math.floor(p.x / 5) + ',' + Math.floor(p.z / 5);
      this.trees.push(t);
      if (!this.treeB.has(k)) this.treeB.set(k, []);
      this.treeB.get(k).push(t);
    }
    for (const o of this.bigs) {
      const p = this.at(o.s, o.d);
      Object.assign(o, { x: p.x, z: p.z, y: this.ground(p.x, p.z, o.s) });
      this.addSolid(o.x, o.z, o.r + 0.25, 'boulder');
    }
    if (this.canyon) {
      const f = this.canyon,
        W = this.width(f.s0 + f.up);
      for (const x of [0.45, f.top - 0.45])
        for (let d = -W - 3; d < W - CANYON.ledge; d += 0.8) {
          const p = this.at(f.s0 + f.up + x, d);
          this.addSolid(p.x, p.z, 0.95, 'canyon wall');
        }
    } // so whoever falls in stays in
    // trees right beside the trail: dense along the singletrack, scattered elsewhere
    for (let s = 45; s < this.L - 40; s += 0.8)
      for (const sd of [-1, 1]) {
        const deep = this.forest.some(([a, b]) => s > a && s < b),
          busy = this.features.some(
            (f) =>
              (!deep &&
                ['jump', 'double', 'drop', 'bridge', 'rocks'].includes(f.type) &&
                s > f.s0 - 6 &&
                s < f.s1 + 12) ||
              Math.abs(s - f.s0 + 5) < 2.2,
          );
        if (
          busy ||
          this.zones.some((z) => s > z.s0 - 12 && s < z.s1 + 6) ||
          r() > (deep ? 0.62 : 0.1) ||
          (this.samp(this.edgeM, s) > 0.3 && (this.edge.other || sd === this.edge.side))
        )
          continue;
        if (this.deck(s) > 0.1 || (this.canyon && this.over(s + 3) != null) || this.over(s - 3) != null) continue;
        const W = this.width(s),
          out = (this.fast && !deep ? 2.2 : this.fast ? FLOW.back : 0.75) + r() * r() * (deep ? 6 : 9),
          p = this.at(s, sd * (W + out)),
          q = this.nearest(p.x, p.z);
        if (this.bigs.some((o) => Math.hypot(o.x - p.x, o.z - p.z) < o.r + 0.6)) continue;
        if (Math.abs(q.d) < this.width(q.s) + 0.7 || !open(p.x, p.z) || this.watched(q.s, q.d)) continue;
        const cell = Math.round(p.x / 1.3) + ';' + Math.round(p.z / 1.3);
        if (taken.has(cell)) continue;
        taken.add(cell);
        add(p.x, p.z, out < 2.6 ? 'tall' : r() < 0.6 ? 'pine' : 'tall', 0.75 + r() * 0.6, this.ground(p.x, p.z, q.s));
      }
    for (let n = 0; n < (this.course.real || this.course.fine ? 40000 : 14000) && this.trees.length < mix.max; n++) {
      const x = g.x0 + 20 + r() * (g.nx * CELL - 40),
        z = g.z0 + 20 + r() * (g.nz * CELL - 40);
      const dg = this.distGrid(x, z);
      if (dg < 2.5 || ((this.course.real || this.course.fine) && dg > 70 && r() > 0.3)) continue;
      const forest =
        noise(x / 45 + 3, z / 45 + 7) +
        (dg > 60 ? 0.35 : 0) +
        (z < -60 && !this.course.real && !this.course.fine ? 0.3 : 0);
      if ((mix.where && r() > mix.where(x, z)) || (this.course.river && Math.abs(z - this.course.river.z) < 24))
        continue;
      if (r() > mix.base + forest * (mix.base < 0.2 ? 0.5 : 0.9)) continue;
      if (dg < (this.canyon ? 44 : 14)) {
        const p = this.nearest(x, z);
        if (this.over(p.s) != null) continue;
        if (Math.abs(p.d) < this.width(p.s) + 2.4 || this.watched(p.s, p.d)) continue;
        if (this.edge?.other && this.samp(this.edgeM, p.s) > 0.05) continue; // nothing grows on a ridge
      }
      if (clear.some((c) => Math.hypot(x - c.x, z - c.z) < c.r)) continue;
      const cell = Math.round(x / 2.6) + ',' + Math.round(z / 2.6);
      if (taken.has(cell)) continue;
      taken.add(cell);
      const kind = r() < mix.pine + noise(x / 30, z / 30) * 0.45 ? 'pine' : 'leaf';
      add(x, z, kind, 0.75 + r() * 0.7, this.terrain(x, z));
    }
  }
  addSolid(x, z, rad, name) {
    const k = Math.floor(x / 5) + ',' + Math.floor(z / 5);
    if (!this.treeB.has(k)) this.treeB.set(k, []);
    this.treeB.get(k).push({ x, z, rad, name });
  }
  /** Races wrap every trunk a rider could reach in thick crash pads */
  _padding() {
    if (this.course.kind !== 'down') return;
    for (const t of this.trees) {
      if (t.kind !== 'tall' || this.distGrid(t.x, t.z) > 9) continue;
      const q = this.nearest(t.x, t.z);
      if (Math.abs(q.d) < this.width(q.s) + 3.6) Object.assign(t, { pad: true, name: 'padded tree' });
    }
  }
  treeHit(x, z, rad = 0.5) {
    const i = Math.floor(x / 5),
      j = Math.floor(z / 5);
    for (let a = -1; a <= 1; a++)
      for (let b = -1; b <= 1; b++)
        for (const t of this.treeB.get(i + a + ',' + (j + b)) || [])
          if (Math.hypot(t.x - x, t.z - z) < (t.rad ?? rad)) return t;
    return null;
  }

  /** Sensible dry speed at every metre: corners, obstacles, then braking distance. */
  _limits() {
    const N = this.N,
      v = new Float64Array(N);
    for (let i = 0; i < N; i++) {
      const s = i * this.ds,
        fall = clamp((this.py[(i - 3 + N) % N] - this.py[(i + 3) % N]) / (6 * this.ds), 0, 0.6); // steep ground: the brakes stay on through the turn, and that grip is not there for turning
      v[i] = Math.min(
        this.inFeature('glade', s) ? 11 + this.airy(s) : this.inFeature('boulders', s) ? 9.5 : this.fast ? 18 : 15,
        Math.sqrt(
          (6.6 * (1 - 0.4 * fall) * (1 - 0.42 * smooth((Math.abs(this.k[i]) - 0.07) / 0.08)) +
            (this.fast ? 3.4 : this.course.real ? 3 : 6) * Math.abs(this.berm[i])) /
            Math.max(Math.abs(this.k[i]), 0.01),
        ),
      );
      const cap = {
        rocks: 6.2,
        roots: 7.5,
        ruts: 8,
        drop: 8.5,
        steps: 5.8,
        camber: 6.5,
        bridge: 7.5,
        mud: 9,
        jump: 10,
        double: 10.5,
        rollers: this.course.kind ? 11.5 : 7.5,
        slab: 6,
        narrow: this.course.kind ? 9 : 7,
        chute: 6.4,
        ...(this.fast
          ? {
              rocks: 10,
              roots: 10,
              ruts: 10.5,
              drop: 10,
              steps: 9,
              mud: 11,
              jump: 12.5,
              double: 12.5,
              slab: 8,
              narrow: 9.8,
              chute: 8.5,
            }
          : {}),
      };
      for (const c of this.chop)
        if (s > c.s0 - 1 && s < c.s1) v[i] = Math.min(v[i], this.fast ? 12 : c.brake ? 8.5 : 8);
      for (const f of this.features)
        if (cap[f.type] && !f.loam && s > f.s0 - 2 && s < f.s1)
          v[i] = Math.min(v[i], f.deep ? 15 : f.wide ? 12.5 : f.steep ? (this.fast ? 9 : 5.8) : cap[f.type]);
    }
    for (let n = 0; n < 2; n++)
      for (let i = N - 1; i >= 0; i--) {
        const down = clamp((this.py[i] - this.py[(i + 1) % N]) / this.ds, -0.3, 0.6),
          stop = clamp(3.8 - 7 * down, 1, 4.5); // the steeper it falls, the less the brakes can do about it
        v[i] = Math.min(v[i], Math.sqrt(v[(i + 1) % N] ** 2 + 2 * stop * this.ds));
      }
    this.vlim = v;
  }
}
