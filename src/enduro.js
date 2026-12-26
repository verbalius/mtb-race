// Enduro: timed stages of narrow, twisty singletrack through the trees, joined by short technical climbs that do not count. The trails are drawn here, for one to five stages, always the same for the same course.
const rng = (a) => () => {
  a = (a + 0x6d2b79f5) | 0;
  let t = Math.imul(a ^ (a >>> 15), 1 | a);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
export const STAGES = { least: 1, most: 5, usual: 5 };
/** The lie of the land. fall: how steep the stages are, climb: how steep the climbs, up: metres of climbing before a stage, or thereabouts, line: how far before the real trail begins a stage starts, rest: how far before the turn below it is over, lead, out: straight metres before and after the real trail, last: after the last one, gap: how far apart two stretches of trail stay, ridge: the same around one with nothing on either side, step: metres between control points */
const LAND = {
  fall: 0.158,
  climb: 0.175,
  up: 112,
  line: 12,
  rest: 27,
  lead: 26,
  out: 38,
  last: 30,
  gap: 23,
  ridge: 40,
  step: 5,
};
/** What a stage can be made of: metres long, and what it is. `flat out`: things that throw you in the air need straight trail */
const PIECES = {
  roots: [[9, 15], 'roots', 'roots'],
  rocks: [[9, 15], 'rocks', 'rock garden'],
  gully: [[7.5, 9.5], 'rocks', 'steep rock garden', { steep: 1.6 }],
  loose: [[7, 11], 'rocks', 'loose rocks', { light: true }],
  tight: [[10, 16], 'narrow', 'between the trees', { half: 0.9 }],
  slot: [[10, 16], 'narrow', 'the slot', { half: 0.85 }],
  steps: [[7, 10], 'steps', 'rock steps', { h: 0.34 }],
  drop: [[3.9, 3.9], 'drop', 'drop: left is safer', { h: 1, safe: 1 }],
  camber: [[11, 16], 'camber', 'off-camber', { tilt: -0.14 }],
  ruts: [[9, 14], 'ruts', 'ruts'],
  mud: [[6, 9], 'mud', 'mud'],
  rollers: [[14, 18], 'rollers', 'rollers'],
  jump: [[2, 2], 'jump', 'jump', { h: 0.9 }],
  double: [[2, 2], 'double', 'double', { h: 0.9 }],
  hop: [[2, 2], 'jump', 'small jump', { h: 0.45, small: true }],
  pinch: [[8, 13], 'rocks', 'tight rocks', { half: 1.05 }],
};
const AIRY = { drop: 21, jump: 24, double: 26, steps: 6, hop: 13 }; // straight metres needed from there on, landing included
const ALWAYS = ['hop', 'pinch']; // every stage has these, whatever else it is made of
const rooty = (a, b) => ['roots', a, b, 'roots'],
  ledge = (a, b) => ['ledges', a, b, 'rock ledges', { h: 0.17 }],
  stony = (a, b) => ['rocks', a, b, 'loose rocks', { light: true }];
/** the climbs in between, as shares of the row */
const CLIMBS = [
  [ledge(0.2, 0.38), rooty(0.5, 0.62), ledge(0.72, 0.86)],
  [rooty(0.16, 0.28), ledge(0.38, 0.58), stony(0.7, 0.8)],
  [stony(0.16, 0.27), ledge(0.38, 0.54), rooty(0.64, 0.74), ledge(0.8, 0.9)],
  [ledge(0.18, 0.32), rooty(0.42, 0.54), ledge(0.64, 0.84)],
];
/** the same line with a point every metre */
const even = (p, m = 1) => {
  const out = [p[0]];
  let need = m;
  for (let i = 1; i < p.length; i++) {
    const [a, b] = [p[i - 1], p[i]],
      d = Math.hypot(b[0] - a[0], b[1] - a[1]);
    let u = need;
    for (; u <= d; u += m) out.push([a[0] + ((b[0] - a[0]) * u) / d, a[1] + ((b[1] - a[1]) * u) / d]);
    need = u - d;
  }
  return out;
};
/** the joints between the straight ends and the real trail made round: the first `a` and the last `b` metres most, the rest hardly */
const jointed = (p, a, b) => {
  for (let k = 0; k < 4; k++)
    p = p.map((q, i) => {
      const n = Math.min(i, p.length - 1 - i, i < a || i > p.length - b ? 6 : k ? 0 : 2);
      let x = 0,
        z = 0;
      for (let j = i - n; j <= i + n; j++) {
        x += p[j][0];
        z += p[j][1];
      }
      return [x / (2 * n + 1), z / (2 * n + 1)];
    });
  return p;
};
/** corners cut off a line, `n` times over; its ends stay */
const rounded = (p, n) => {
  for (let k = 0; k < n; k++)
    p = [
      p[0],
      ...p.slice(1).flatMap((b, i) => {
        const a = p[i];
        return [
          [a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25],
          [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75],
        ];
      }),
      p[p.length - 1],
    ];
  return p;
};
/** The course data for this many stages. Each of `parts` is a stage: its name, what it has, and `ridge` for one with nothing on either side; `lines` has the way a real trail winds for each. Every stage begins at the top of a climb, the first one too. */
export function trail({ seed, parts, lines, ...o }, n) {
  const r = rng(seed),
    G = LAND,
    pts = [], // a point every metre: x, z, slope
    fed = (k) => k % 2 === 1, // there is food on the climbs to the second and the fourth stage: nobody rushes past it there
    at = []; // where each climb and each stage begins and ends, as an index into pts: climb, stage, climb, stage...
  /** how steep each metre of a stage is: steep pitches, flat bits and now and then a short kick up, none of them alike */
  const pitches = (len, bend) => {
    const g = [];
    let last = 1;
    while (g.length < len) {
      const pick = [0.25, 0.7, 1, 1.35, 1.7, 1.9, -0.25].filter(
        (v) => Math.abs(v - last) > 0.3 && (v > 0 || last < 1.2),
      );
      last = pick[Math.floor(r() * pick.length)];
      for (let m = (last < 0 ? 7 : 13) + r() * (last < 0 ? 5 : 20); m > 0; m--) g.push(last);
    }
    const soft = Array.from({ length: len }, (_, i) => {
        let sum = 0;
        for (let q = -8; q <= 8; q++) sum += g[Math.min(len - 1, Math.max(0, i + q))];
        return (sum / 17) * (1 - 0.35 * Math.min(1, bend(i))); // tight turns are easier ground
      }),
      mean = soft.reduce((a, b) => a + b, 0) / len;
    return soft.map((v) => Math.max(-0.05, Math.min(0.27, (v / mean) * G.fall)));
  };
  let x = 0,
    z = 0,
    dir = 1;
  for (let k = 0; k < n; k++) {
    const L = lines[k].line,
      ridge = parts[k].ridge,
      last = k === n - 1,
      real = [];
    for (let i = 0; i < L.length; i += 2) real.push([L[i] / 10, L[i + 1] / 10]);
    const end = real[real.length - 1],
      shape = (side) => [
        [-G.lead, 0],
        [-G.lead / 2, 0],
        ...real.map(([a, b]) => [a, b * side]),
        [end[0] + 14, end[1] * side],
        [end[0] + (last ? G.last : G.out), end[1] * side],
      ],
      gap = ridge || parts[k - 1]?.ridge ? G.ridge : G.gap;
    // the climb: round the bend below the last stage and up to the next; the first one simply goes up
    let best = null;
    if (!k)
      best = {
        x: G.up,
        z: 0,
        side: r() < 0.5 ? -1 : 1,
        up: [
          [0, 0],
          [G.up, 0],
        ],
      };
    for (let down = 34; !best && down < 400; down += 3)
      for (const side of r() < 0.5 ? [1, -1] : [-1, 1]) {
        const over = Math.max(26, G.up - down),
          sx = x + dir * over,
          sz = z + down,
          up = [
            [x, z],
            [x - dir * 17, z],
            [x - dir * 17, sz],
            [sx, sz],
          ],
          mine = even(
            shape(side).map(([a, b]) => [sx + dir * (a + G.lead), sz + b]),
            4,
          ),
          road = even(up, 4).slice(8),
          old = pts.slice(0, -48),
          near = (p, m) => old.some((q, i) => i % 4 === 0 && Math.hypot(p[0] - q[0], p[1] - q[1]) < m);
        if (last)
          for (let q = 0; q < 14; q += 4) mine.push([mine[mine.length - 1][0] + dir * 4, mine[mine.length - 1][1]]);
        const [fx, fz] = mine[mine.length - 1];
        if (mine.some((p) => near(p, gap)) || road.some((p) => near(p, 18)) || (last && near([fx + dir * 14, fz], 44)))
          continue;
        best = { x: sx, z: sz, side, up };
        break;
      }
    // up it goes, never quite straight
    const road = even(rounded(best.up, 5)),
      len = road.length,
      uneven = r() * 6,
      a = pts.length;
    road.forEach(([px, pz], i) => {
      const b = road[Math.min(len - 1, i + 1)],
        c = road[Math.max(0, i - 1)],
        d = Math.hypot(b[0] - c[0], b[1] - c[1]) || 1,
        ends = Math.min(1, i / 20, (len - 1 - i) / 20),
        ease = ends * ends * (3 - 2 * ends),
        w = 2.6 * ease * Math.sin(i * 0.15 + uneven);
      pts.push([
        px - ((b[1] - c[1]) / d) * w,
        pz + ((b[0] - c[0]) / d) * w,
        k && i < 14 ? 0.03 : G.climb * (0.25 + 0.75 * ease) * (1.02 + 0.42 * Math.sin(i * 0.13 + uneven)), // ramps and breathers
      ]);
    });
    at.push([a, pts.length]);
    const line = even(
        jointed(
          even(shape(best.side).map(([p, q]) => [best.x + dir * (p + G.lead), best.z + q])),
          G.lead + 16,
          G.out + 30,
        ),
      ).slice(1),
      way = (i) => {
        const p = line[Math.min(line.length - 2, Math.max(0, i))],
          q = line[Math.min(line.length - 1, Math.max(1, i + 1))];
        return Math.atan2(q[1] - p[1], q[0] - p[0]);
      },
      falls = pitches(line.length, (i) => Math.abs(Math.sin(way(i + 5) - way(i - 5))) * 1.2),
      over = last ? 1e9 : line.length - G.rest,
      b = pts.length;
    line.forEach(([px, pz], i) => {
      const ease = Math.min(1, i / 14),
        slow = i < over ? 1 : Math.max(-0.12, 1 - (i - over) / 14); // past the line it soon levels out, so that everyone slows down
      pts.push([px, pz, -(falls[i] * ease + 0.05 * (1 - ease)) * slow]);
    });
    at.push([b, pts.length]);
    [x, z] = line[line.length - 1];
    dir = -dir;
  }
  dir = -dir;
  // past the finish, then out of sight up the edge of the wood and back to the start
  const end = pts.length,
    [ex, ez] = pts[end - 1],
    xs = pts.map((p) => p[0]),
    top = Math.min(...pts.map((p) => p[1])),
    far = dir > 0 ? Math.max(...xs) + 78 : Math.min(...xs) - 78,
    bend = [
      [ex, ez],
      [far - dir * 22, ez],
      [far, ez - 22],
    ];
  if (dir > 0) bend.push([far, top - 20], [far - 24, top - 46], [-54, top - 46], [-78, top - 23], [-54, 0]);
  else bend.push([far, 24], [far + 24, 0]);
  bend.push([pts[0][0] - 1, 0]);
  const back = rounded(bend, 4);
  // heights: down the slopes to the finish, then evenly back up
  let y = 0,
    s = 0;
  const S = [0],
    Y = [0];
  for (let i = 1; i < end; i++) {
    const d = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    S.push((s += d));
    Y.push((y += d * pts[i][2]));
  }
  const all = pts.map((p, i) => [p[0], p[1], Y[i]]),
    run = s;
  let left = 0;
  for (let i = 1; i < back.length; i++) left += Math.hypot(back[i][0] - back[i - 1][0], back[i][1] - back[i - 1][1]);
  for (let i = 1, q = 0; i < back.length; i++) {
    const d = Math.hypot(back[i][0] - back[i - 1][0], back[i][1] - back[i - 1][1]);
    q += d;
    S.push((s += d));
    const t = Math.min(1, Math.max(0, (q - 75) / (left - 75 - 40)));
    all.push([...back[i], y * (1 - t * t * (3 - 2 * t))]);
  }
  const count = Math.round(s / G.step),
    cp = [];
  for (let i = 0, k = 0; i < count; i++) {
    const w = (i / count) * s;
    while (S[k + 1] < w) k++;
    const t = (w - S[k]) / (S[k + 1] - S[k] || 1);
    cp.push([0, 1, 2].map((j) => all[k][j] + (all[k + 1][j] - all[k][j]) * t));
  }
  for (const p of cp) p[2] -= y; // the finish lies at zero
  const idx = (m) => (m / s) * count,
    row = ([a, b], u) => idx(S[a] + (S[Math.min(b, end - 1)] - S[a]) * u),
    features = [],
    wide = [[0, count, 1.6]],
    zones = [];
  /** how much the trail turns over the next `m` metres, in all */
  const turning = (p, m) => {
    const way = (q) => Math.atan2(pts[q + 2][1] - pts[q][1], pts[q + 2][0] - pts[q][0]);
    let turn = 0;
    for (let q = p; q < p + m && q + 5 < end; q += 2) turn += Math.abs(Math.sin(way(q + 2) - way(q)));
    return turn;
  };
  const stages = at
    .filter((_, i) => i % 2)
    .map(([a, b], k) => [idx(S[a + G.line]), k === n - 1 ? idx(run - 4) : idx(S[b - G.rest])]);
  let before = '',
    eased = 0; // where the ground has levelled out again after a steep rock garden
  const flown = new Set();
  for (let k = 0; k < n; k++) {
    const part = parts[k],
      hill = at[2 * k],
      [a, b] = at[2 * k + 1];
    for (const [type, u, v, label, more] of CLIMBS[(k + (seed % 4)) % 4])
      if (u > 0.46 || !fed(k)) features.push({ type, a: row(hill, u), b: row(hill, v), label, ...more });
    if (k) {
      features.push({ type: 'berms', a: idx(S[a > 0 ? hill[0] - 6 : 0]), b: idx(S[hill[0] + 24]), label: 'berm' });
      wide.push([idx(S[hill[0] - 9]), idx(S[hill[0] + 28]), 1.7]);
    }
    wide.push([...stages[k], 1.18]);
    const first = a + 27,
      stop = b - (k < n - 1 ? G.rest + 8 : 34),
      cut = part.ridge ? a + Math.round((b - a) * 0.52) : 0, // the ridge is the first half of its stage
      taken = [];
    if (part.ridge)
      features.push({
        type: 'edge',
        a: idx(S[first - 4]),
        b: idx(S[cut]),
        label: 'the ridge',
        side: k % 2 ? 1 : -1,
        depth: 9,
        from: 14,
        over: 13,
        other: { depth: 4, from: 7, over: 7 },
      });
    // most of the real corners are banked; the rest are flat, and anything may lie in them
    for (let q = first; q < stop - 12; q++) {
      if (q < cut || turning(q, 12) < 0.62) continue;
      let e = q + 12;
      while (e < stop && turning(e - 4, 8) > 0.3 && e - q < 34) e += 2;
      if (r() < 0.62) {
        features.push({ type: 'berms', a: idx(S[q]), b: idx(S[e]), label: 'berm' });
        wide.push([idx(S[q] - 3), idx(S[e] + 3), 1.45]);
        taken.push([q - 2, e + 2]);
      }
      q = e + 4;
    }
    // room for one steep chute, where the trail is straightest
    let calm = 9,
      spot = 0;
    for (let q = Math.max(first + 40, cut); q < stop - 40; q += 3)
      if (!taken.some(([u, v]) => u < q + 32 && v > q) && turning(q, 32) < calm) {
        calm = turning(q, 32);
        spot = q;
      }
    if (spot) taken.push([spot, spot + 32]);
    // one thing after another, with a few metres to breathe in between
    const has = [...part.has, ...ALWAYS],
      room = (q, m) => q + m < stop && !taken.some(([u, v]) => u < q + m && v > q);
    for (let q = first; q < stop - 6;) {
      const inside = taken.find(([u, v]) => q >= u && q < v);
      if (inside) {
        q = inside[1];
        continue;
      }
      const down = Y[q - 16] - Y[q],
        fits = has.filter(
          (p) =>
            p !== before &&
            !(p === 'drop' && ['steps', 'gully'].includes(before)) && // no lip while the bike is still settling
            !(p === 'gully' && (q < eased || down < 1.4 || Y[q] - Y[q + 9] < 1 || Y[q - 6] <= Y[q])) && // never hidden by a hump, nor by the one before it
            !((AIRY[p] || p === 'rollers') && taken.some(([u, v]) => q > v - 4 && q < v + 9 && u < q)) && // straighten up after a bend first
            !(AIRY[p] > 7 && q < cut) && // nobody jumps off a ridge
            room(q, Math.max(PIECES[p][0][1], AIRY[p] || 0)) &&
            (p !== 'rollers' || turning(q - 7, 24) < 0.9) &&
            (!AIRY[p] || turning(q - 7, AIRY[p] + 7) < (p === 'hop' ? 1 : p === 'steps' ? 0.85 : 0.6)),
        ),
        rare = fits.find((p) => (AIRY[p] > 9 || p === 'pinch') && !flown.has(part.name + p)), // straight ground is scarce: use it
        p = rare || fits[Math.floor(r() * fits.length)];
      if (!p) {
        q += 2;
        continue;
      }
      const [[lo, hi], type, label, more] = PIECES[p],
        long = lo + (hi - lo) * r();
      features.push({ type, a: idx(S[q]), b: idx(S[q] + long), label, ...more });
      if (AIRY[p] > 13) wide.push([idx(S[q] + 4), idx(S[q] + AIRY[p] + 4), 1.6]); // room to land
      before = p;
      if (p === 'gully') eased = q + long + 30;
      if (rare) flown.add(part.name + p);
      q += Math.ceil(Math.max(long, AIRY[p] || 0) + 4 + r() * 6);
    }
    const [from, to] = stages[k];
    wide.push([from - idx(16), from + idx(5), 2.5], [to - idx(5), to + idx(12), 2.3]);
    if (fed(k)) {
      zones.push([row(hill, 0.3), row(hill, 0.3) + idx(15)]);
      wide.push([row(hill, 0.3) - idx(8), row(hill, 0.3) + idx(21), 2.7]);
    }
  }
  // a drop is wide enough for its easy way down beside the lip
  for (const f of features) if (f.type === 'drop') wide.push([f.a - idx(9), f.b + idx(9), 2.1]);
  wide.push([0, idx(8), 3], [idx(run - 12), idx(run + 40), 3.2]);
  const ridges = features.filter((f) => f.type === 'edge');
  return {
    ...o,
    kind: 'enduro',
    fine: true,
    cp,
    finish: stages[n - 1][1],
    stages,
    features,
    wide,
    zones,
    names: parts.slice(0, n).map((p) => p.name),
    forest: ridges.length
      ? [
          [idx(14), ridges[0].a],
          [ridges[0].b, idx(run - 30)],
        ]
      : [[idx(14), idx(run - 30)]], // nothing grows on a ridge
  };
}
/** Stage starts. A marshal sits at the line of every stage with the start list: the rider stops there, and goes on after five, four, three, two, one: a foot on the ground at first, and from `stand` on balancing with both feet up, ready to go. `read`: seconds to read the name of the stage before that. There is a time to be there, `due`; come later and every second is added to your time, up to `most`. Friends also wait for each other at the bottom, so that everyone climbs together, and once more at the top, so that everyone starts together; waiting never makes you late. */
export const HOLD = {
  stop: 2.6,
  near: 14,
  patience: 45,
  count: 5,
  stand: 3,
  read: 1.5,
  line: 1.2,
  foot: 16,
  pace: 3.9,
  spare: 14,
  most: 60,
};
/** the seconds you have to get from the end of one stage to the start of the next */
export const allowed = (stages, i) =>
  Math.ceil(((stages[i][0] - (i ? stages[i - 1][1] : 0)) / HOLD.pace + HOLD.spare) / 5) * 5;
export class Holds {
  constructor(stages, together = false) {
    this.stages = stages;
    this.list = stages.flatMap(([a], i) => [
      ...(together && i ? [{ s: stages[i - 1][1] + HOLD.foot, top: false, stage: i }] : []),
      { s: a - HOLD.line, top: true, stage: i },
    ]);
    this.i = 0;
    this.held = false;
    this.t = 0;
    this.left = null;
    this.due = allowed(stages, 0);
    this.late = 0;
  }
  get at() {
    return this.list[this.i] || null;
  }
  /** time to brake for the line? */
  stops(r) {
    const p = this.at;
    return !!p && (this.held || r.dist > p.s - 0.7 - (r.v * r.v) / (2 * HOLD.stop));
  }
  /** the keys for that: brake, creep the last bit up to the line, then stand still on it */
  use(r, steer) {
    const creep = !this.held && r.dist < this.at.s - 1.4;
    return {
      steer,
      pedal: creep && r.v < 1,
      brake: !creep || r.v > 1.4,
      rest: this.held && this.left != null && this.left <= HOLD.stand ? 'stand' : 'foot',
    };
  }
  /** One step on. `others`: how far the friends still racing have come. Says what happened: 'hold' (stopped; `late` has the seconds too many), a number to show, 'go' (the stage is open), 'climb' (everyone is down), or null */
  step(dt, r, others = []) {
    const p = this.at;
    if (!p) return null;
    if (this.due == null && p.top && r.dist > this.stages[p.stage - 1][1]) this.due = allowed(this.stages, p.stage);
    if (this.due != null && !this.held) this.due -= dt;
    if (r.dist > p.s + 4) return this._on(null); // slid past it
    if (!this.held) {
      if (r.dist < p.s - 4 || r.v > 0.5 || r.state !== 'ride') return null;
      this.held = true;
      this.t = 0;
      this.left = null;
      this.late = p.top ? Math.min(HOLD.most, Math.ceil(Math.max(0, -this.due))) : 0;
      return 'hold';
    }
    this.t += dt;
    if (this.left == null) {
      if (this.t < HOLD.patience && others.some((d) => d < p.s - HOLD.near)) return null;
      if (!p.top) return this._on('climb');
      this.left = HOLD.count + HOLD.read;
    }
    const was = Math.ceil(this.left);
    this.left -= dt;
    const n = Math.ceil(this.left);
    if (n <= 0) return this._on('go');
    return n !== was && n <= HOLD.count ? n : null;
  }
  _on(what) {
    this.i++;
    this.held = false;
    this.left = this.due = null;
    return what;
  }
}
/** where a rider is in the race, in a few words */
export function whereabouts(t, dist) {
  const n = t.stages.length,
    i = t.stageAt(dist),
    [a, b] = t.stages[i];
  return dist < a
    ? `climb to stage ${i + 1} · ${Math.max(0, Math.round(a - dist))} m`
    : `stage ${i + 1}/${n} · ${Math.max(0, Math.round(b - Math.max(a, dist)))} m`;
}
/** Riders in trouble: a slow one now and then, with room to get by once they have heard you. heard: metres from which a shout carries, again: seconds between shouts, deaf: how often one is not heard, wake: how near you are when they set off again, ahead: you only ever catch one when your own stage time so far is under this share of the fastest rider's; they take more than twice as long as that rider */
export const SLOW = { pace: 3.4, aside: 1.9, heard: 15, again: 1.7, deaf: 0.3, wake: 48, ahead: 0.9 };
/** a clear spot well into this stage */
export function troubleSpot(t, stage) {
  const [a, b] = t.stages[stage],
    len = b - a,
    free = (s) =>
      t.width(s) > 1 &&
      !t.features.some((f) => f.type !== 'camber' && f.s1 + (f.down || 0) > s - 3 && f.s0 < s + 16) &&
      Math.abs(t.samp(t.k, s)) < 0.06;
  for (let q = 0; q < len * 0.3; q += 2)
    for (const s of [a + len * 0.55 + q, a + len * 0.55 - q]) if (free(s)) return s;
  return a + len * 0.55;
}
/** Are you flying? `mine`: your time on this stage so far, `fastest`: the best of the others for the whole of it, `along`: how much of it is behind you, from 0 to 1 */
export const flying = (mine, fastest, along) => along > 0 && mine > 0 && mine < fastest * along * SLOW.ahead;
/** Looks after one slow rider for a step: when they set off, hear a shout and move over. True when the rider behind shouts */
export function giveWay(slow, me, dt, rng = Math.random) {
  const gap = slow.dist - me.dist;
  slow.waits = slow.waits && gap > SLOW.wake;
  slow.shoutT = Math.max(0, (slow.shoutT || 0) - dt);
  if (slow.hearT > 0 && (slow.hearT -= dt) <= 0) slow.give = slow.turnTo;
  slow.limit = slow.give ? SLOW.aside : SLOW.pace;
  if (gap < -3) slow.give = slow.hearT = 0;
  if (gap < 2 || gap > SLOW.heard || slow.give || slow.shoutT || me.state !== 'ride' || me.v < 1.5) return false;
  slow.shoutT = SLOW.again;
  if (!(slow.hearT > 0) && (slow.asked || rng() > SLOW.deaf)) {
    slow.hearT = 0.35 + rng() * 0.4;
    slow.turnTo = me.d > slow.d ? -1 : 1; // to the side you are not on
  }
  slow.asked = true; // nobody misses a second shout
  return true;
}
