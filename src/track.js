import { COURSES } from './courses.js';
// The course: pure maths, no rendering. Everything is addressed by
//   s = distance along the centreline (m), d = offset to the LEFT of it (m).
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
export const angDiff = (a, b) => { let d = (a - b) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return d; };
export function makeRng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const hash = (x, z) => { let h = Math.imul(x, 374761393) + Math.imul(z, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
export function noise(x, z) {
  const xi = Math.floor(x), zi = Math.floor(z), u = smooth(x - xi), v = smooth(z - zi);
  return lerp(lerp(hash(xi, zi), hash(xi + 1, zi), u), lerp(hash(xi, zi + 1), hash(xi + 1, zi + 1), u), v) * 2 - 1;
}

const SHOULDER = 4;      // width of the blend from trail edge to natural terrain
const FLY = { rise: 2.7, dip: .8, grade: .17 }; // bridges: deck height, how far the other trail sinks, steepest ramp
const CELL = 2.5;        // terrain grid size
const HSCALE = 1.15;

/** A worn groove: how deep it is, half the width of its floor, and how far from the middle its walls reach the surface. */
// The race line through root sections: half its width, and how much of a root is left on it.
export const RACE = { half: .26, worn: .34 };
export const RUT = { deep: .16, floor: .1, lip: .3 };
export class Track {
  constructor(course = COURSES.loam, seed = 7) {
    this.course = course; this.air = course.air ?? 1;
    this.rng = makeRng(seed);
    this._centreline();
    this._features();
    this._terrain();
    this._obstacles();
    this._puddles();
    this._trees();
    this._limits();
  }

  _centreline() {
    const CP = this.course.cp, n = CP.length, M = 40, pts = [], cum = [0];
    const cr = (a, b, c, d, t) => .5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);
    for (let i = 0; i < n; i++) for (let j = 0; j < M; j++) {
      const p = [0, 1, 2].map((k) => cr(CP[(i + n - 1) % n][k], CP[i][k], CP[(i + 1) % n][k], CP[(i + 2) % n][k], j / M));
      pts.push(p);
    }
    pts.push(pts[0]);
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    const L = (this.L = cum[cum.length - 1]);
    this.sAt = (u) => { const f = u * M, i = Math.min(Math.floor(f), pts.length - 2); return lerp(cum[i], cum[i + 1], f - i); };
    const N = (this.N = Math.round(L)); this.ds = L / N;
    this.px = new Float64Array(N); this.pz = new Float64Array(N); let y = new Float64Array(N);
    for (let i = 0, k = 0; i < N; i++) {
      const s = i * this.ds; while (cum[k + 1] < s) k++;
      const t = (s - cum[k]) / (cum[k + 1] - cum[k]);
      this.px[i] = lerp(pts[k][0], pts[k + 1][0], t); this.pz[i] = lerp(pts[k][1], pts[k + 1][1], t);
      y[i] = lerp(pts[k][2], pts[k + 1][2], t) * (this.course.real ? 1 : HSCALE);
    }
    this.py = this.blur(y, 7); this.climb = 0; for (let i = 0; i < N; i++) this.climb += Math.max(0, this.py[(i + 1) % N] - this.py[i]);
    this.th = new Float64Array(N); const k = new Float64Array(N);
    const w = (i) => (i + N) % N;
    for (let i = 0; i < N; i++) this.th[i] = Math.atan2(this.px[w(i + 1)] - this.px[w(i - 1)], this.pz[w(i + 1)] - this.pz[w(i - 1)]);
    for (let i = 0; i < N; i++) k[i] = angDiff(this.th[w(i + 1)], this.th[w(i - 1)]) / (2 * this.ds);
    this.k = this.blur(k, 3);
    this._flyovers();
  }

  /** Where the course crosses itself one pass goes over a wooden bridge and the other dips under it. `lift` is how far the deck stands above the ground. */
  _flyovers() {
    const N = this.N, w = (i) => (i + 2 * N) % N; this.crossings = []; this.flyovers = []; this.lift = new Float64Array(N);
    for (let i = 0; i < N; i += 2) for (let j = i + 40; j < N; j += 2) if (N - j + i > 40 && Math.hypot(this.px[i] - this.px[j], this.pz[i] - this.pz[j]) < 1.6 && !this.crossings.some(([a]) => Math.abs(a - i * this.ds) < 20)) this.crossings.push([i * this.ds, j * this.ds]);
    this.crossings.forEach((pair, n) => {
      const top = (this.course.over || [])[n] ?? 0, over = pair[top], under = pair[1 - top], o = Math.round(over / this.ds), u = Math.round(under / this.ds), flat = 5, y0 = this.py[w(o)] + FLY.rise;
      for (let q = -18; q <= 18; q++) this.py[w(u + q)] -= FLY.dip * (1 + Math.cos(q / 18 * Math.PI)) / 2;
      const add = new Float64Array(N); for (let q = -34; q <= 34; q++) add[w(o + q)] = Math.max(0, y0 - Math.max(0, Math.abs(q) - flat) * FLY.grade - this.py[w(o + q)]);
      // only the stretch joined to the crossing
      for (const sd of [-1, 1]) { let gone = false; for (let q = 0; q <= 34; q++) { const k = w(o + sd * q); if (gone) add[k] = 0; else if (!add[k]) gone = true; } }
      const soft = this.blur(add, 3); for (let k = 0; k < N; k++) { this.lift[k] += soft[k]; this.py[k] += soft[k]; }
      let s0 = 0, s1 = 0; while (this.lift[w(o - s0 - 1)] > .2) s0++; while (this.lift[w(o + s1 + 1)] > .2) s1++;
      this.flyovers.push({ over, under, s0: over - s0 * this.ds, s1: over + s1 * this.ds });
    });
  }
  /** height of the bridge deck above the ground at s; 0 nearly everywhere */
  deck(s) { return this.samp(this.lift, s); }

  blur(a, r) {
    const N = a.length, o = new Float64Array(N);
    for (let i = 0; i < N; i++) { let t = 0, w = 0; for (let j = -r; j <= r; j++) { const q = r + 1 - Math.abs(j); t += a[(i + j + N) % N] * q; w += q; } o[i] = t / w; }
    return o;
  }
  wrap(s) { s %= this.L; return s < 0 ? s + this.L : s; }
  delta(a, b) { let d = (a - b) % this.L; if (d > this.L / 2) d -= this.L; if (d < -this.L / 2) d += this.L; return d; }
  samp(arr, s) { const f = this.wrap(s) / this.ds, i = Math.floor(f) % this.N; return lerp(arr[i], arr[(i + 1) % this.N], f - Math.floor(f)); }
  /** centreline position + heading at s, shifted d to the left */
  at(s, d = 0) {
    const f = this.wrap(s) / this.ds, i = Math.floor(f) % this.N, j = (i + 1) % this.N, t = f - Math.floor(f);
    const th = this.th[i] + angDiff(this.th[j], this.th[i]) * t;
    return { x: lerp(this.px[i], this.px[j], t) + Math.cos(th) * d, z: lerp(this.pz[i], this.pz[j], t) - Math.sin(th) * d, th };
  }
  project(x, z, hint, win = 12) {
    const N = this.N, c = Math.round(this.wrap(hint) / this.ds); let bi = 0, bd = 1e18;
    for (let j = -win; j <= win; j++) { const i = (c + j + 2 * N) % N, dx = x - this.px[i], dz = z - this.pz[i], q = dx * dx + dz * dz; if (q < bd) { bd = q; bi = i; } }
    const th = this.th[bi], dx = x - this.px[bi], dz = z - this.pz[bi];
    const a = clamp(dx * Math.sin(th) + dz * Math.cos(th), -this.ds, this.ds), s = this.wrap(bi * this.ds + a);
    const p = this.at(s);
    return { s, d: (x - p.x) * Math.cos(p.th) - (z - p.z) * Math.sin(p.th) };
  }
  nearest(x, z) {
    let bi = 0, bd = 1e18;
    for (let i = 0; i < this.N; i += 4) { const dx = x - this.px[i], dz = z - this.pz[i], q = dx * dx + dz * dz; if (q < bd) { bd = q; bi = i; } }
    return this.project(x, z, bi * this.ds, 5);
  }

  /** is this spot clear of every other pass of the trail? s says which pass it belongs to */
  free(x, z, s, room = .5) { const q = this.nearest(x, z); return Math.abs(this.delta(q.s, s)) < 25 || Math.abs(q.d) > this.width(q.s) + room; }
  /** which side of the trail has more room before the next pass */
  roomy(s) { const gap = (sd) => { let b = 60; for (let r = 6; r < 60; r += 3) { const p = this.at(s, sd * r), q = this.nearest(p.x, p.z); if (Math.abs(this.delta(q.s, s)) > 25) { b = r; break; } } return b; }; return gap(1) >= gap(-1) ? 1 : -1; }

  _features() {
    const S = this.sAt, N = this.N;
    const C = this.course, range = ([a, b]) => [S(a), S(b)];
    this.features = C.features.map(({ a, b, ...o }) => ({ ...o, s0: S(a), s1: S(b) }));
    this.bumps = this.features.filter((f) => ['jump', 'double', 'drop', 'rollers', 'steps'].includes(f.type));
    const mask = (list, r) => { const a = new Float64Array(N); for (let i = 0; i < N; i++) { const s = i * this.ds; for (const f of list) if (s >= f.s0 && s <= f.s1) a[i] = 1; } return this.blur(a, r); };
    const of = (t) => this.features.filter((f) => f.type === t);
    this.rutM = mask(of('ruts'), 3); this.mudM = mask(of('mud'), 3); this.rockM = mask(of('rocks').filter((f) => !f.light), 3);
    const bm = mask(of('berms'), 4), bk = new Float64Array(N);
    for (let i = 0; i < N; i++) bk[i] = bm[i] * clamp(this.k[i] / .055, -1, 1);
    this.berm = this.blur(bk, 4);
    this.bridgeM = mask(of('bridge'), 1); this.camber = mask(of('camber'), 5); of('camber').forEach((f) => { for (let i = 0; i < N; i++) this.camber[i] *= f.tilt; });
    this.edgeM = mask(of('edge'), 9); this.edge = of('edge')[0];
    const W = new Float64Array(N);
    const wide = C.wide.map(([a, b, w]) => [S(a), S(b), w]);
    for (let i = 0; i < N; i++) { const s = i * this.ds; W[i] = 1.9; for (const [a, b, w] of wide) if (s >= a && s <= b) W[i] = w; }
    this.W = this.blur(W, 4);
    this.forest = C.forest.map(range); // singletrack squeezed between trees
    this.paved = (C.paved || []).map(range);
    // Feed + tech zones. `side` is the sign of d on which helpers stand.
    this.zones = C.zones.map(([a, b], i) => ({ name: `feed & tech ${i + 1}`, s0: S(a), s1: S(b), side: this.course.real ? this.roomy((S(a) + S(b)) / 2) : 1 }));
    this.items = [];
    for (const z of this.zones) ['water', 'snack', 'water', 'snack'].forEach((kind, i) => {
      const s = z.s0 + (z.s1 - z.s0) * (i + .5) / 4, d = z.side * (this.width(s) - .15);
      this.items.push({ kind, s, d, zone: z, takenAt: -99, ...this.at(s, d) });
    });
    this.callouts = [...this.features.filter((f) => f.type !== 'camber').map((f) => ({ s: f.s0, label: f.label, type: f.type })), ...this.zones.map((z) => ({ s: z.s0, label: 'feed & tech zone', type: 'zone' })), ...this.flyovers.flatMap((f) => [{ s: this.wrap(f.s0), label: 'bridge', type: 'flyover' }, { s: this.wrap(f.under - 3), label: 'under the bridge', type: 'flyover' }])].sort((a, b) => a.s - b.s);
  }
  width(s) { return this.samp(this.W, s); }
  inFeature(type, s) { s = this.wrap(s); return this.features.find((f) => f.type === type && s >= f.s0 && s <= f.s1); }
  zoneAt(s) { s = this.wrap(s); return this.zones.find((z) => s >= z.s0 && s <= z.s1); }

  /** Man-made shapes added on top of the smooth profile */
  extra(s, d = 0) {
    s = this.wrap(s); let h = 0;
    for (const f of this.bumps) {
      const x = s - f.s0; if (x < 0 || x > 60) continue;
      if (f.type === 'drop') { // one side is a sheer drop, the other a roll-down ramp
        const u = f.s1 - f.s0; if (x < u) h += f.h * smooth(x / u);
        else { const safe = smooth((d * f.safe - .5) / .35), sheer = x < u + .45 ? 1 - (x - u) / .45 : 0; h += f.h * lerp(sheer, 1 - smooth((x - u) / (f.h * 4.5)), safe);
          f.bank ??= f.h < 2 ? 0 : clamp((.17 - (this.samp(this.py, f.s1 + 1) - this.samp(this.py, f.s1 + 8)) / 7) * 6.5, 0, 1); // a big one on flat ground gets a built-up landing that slopes away, as on a real course
          if (f.bank) h += f.bank * (1 - safe) * (1 - sheer) * (1 - smooth((x - u - .6) / 9)); }
      } else if (f.type === 'steps') { if (s < f.s1) { const n = Math.round((f.s1 - f.s0) / 2.6), q = (x / (f.s1 - f.s0)) * n % 1; h += f.h * (q < .86 ? q / .86 : (1 - q) / .14); } }
      else if (f.type === 'rollers') { if (s < f.s1) h += .42 * (1 - Math.cos(x / (f.s1 - f.s0) * Math.PI * 2 * 5)) / 2; }
      else if (x < f.up) h += f.h * Math.pow(x / f.up, 1.6);
      else if (x < f.up + f.top) h += f.type === 'double' ? f.h * (1 - .4 * Math.sin((x - f.up) / f.top * Math.PI)) : f.h;
      else if (x < f.up + f.top + f.down) h += f.h * (1 - smooth((x - f.up - f.top) / f.down));
    }
    return h + this.chopAt(s, d);
  }
  /** Worn ground: ripples dug by braking before the tight turns, and lumpy natural bumps. `side` is the smoother line. */
  chopAt(s, d = 0) {
    for (const c of this.chop || []) {
      if (s < c.s0 || s > c.s1) continue;
      const x = s - c.s0, ends = smooth(x / 1.6) * smooth((c.s1 - s) / 1.6), easy = 1 - .7 * smooth((d * c.side / this.width(s) - .05) / .5);
      const w = c.brake ? Math.pow(.5 - .5 * Math.cos(x / 1.9 * Math.PI * 2), 1.4) : .5 + .3 * Math.sin(x * 2.3 + d * .5) + .2 * Math.sin(x * 3.7 + 1.3 - d * .9);
      return c.h * w * ends * easy;
    }
    return 0;
  }
  _chop() {
    const L = this.L, picks = []; const bend = (a, b) => { let m = 0; for (let s = a; s <= b; s += 1.5) m = Math.max(m, Math.abs(this.samp(this.k, s))); return m; };
    const clear = (a, b) => a > 40 && b < L - 25 && !this.features.some((f) => f.type !== 'camber' && (f.type === 'berms' ? f.s1 + 2 > a && f.s0 < b : f.s1 + (f.down || 0) + 14 > a && f.s0 < b + 5)) && !this.zones.some((z) => z.s1 > a - 5 && z.s0 < b + 5) && !this.paved.some(([p, q]) => q > a && p < b) && !this.rails.some((o) => o.s > a - 5 && o.s < b + 5) && this.deck(a) < .02 && this.deck(b) < .02 && this.deck((a + b) / 2) < .02;
    const far = (s) => picks.every((q) => Math.abs(this.delta(q.s0, s)) > L / 11);
    for (const brake of [true, false]) {
      const list = []; for (let s = 42; s < L - 40; s += 2) { const e = s + (brake ? 11 : 15); if (!clear(s, e) || bend(s, e) > .075) continue; const fall = this.samp(this.py, s) - this.samp(this.py, e); list.push([brake ? bend(e, e + 9) + fall * .02 : fall * .1 + noise(s * .3, 5), s, e]); }
      list.sort((a, b) => b[0] - a[0]); let n = 0; for (const [v, s, e] of list) { if (n >= 3 || (brake && v < .08)) break; if (!far(s)) continue; n++; picks.push({ s0: s, s1: e, brake, h: brake ? .085 : .15, side: brake ? Math.sign(this.samp(this.k, e + 4)) || 1 : n % 2 ? 1 : -1 }); }
    }
    this.chop = picks; for (const c of picks) this.callouts.push({ s: c.s0, label: c.brake ? 'braking bumps' : 'bumps', type: 'bumps' }); this.callouts.sort((a, b) => a.s - b.s);
  }
  rutLines(s) { const k = Math.min(1, this.width(s) / 1.7); return [k * (.62 + .2 * Math.sin(s * .11)), k * (-.66 + .2 * Math.sin(s * .09 + 2))]; }
  surf(s, d, ruts = true) {
    let h = this.samp(this.py, s) + this.extra(s, d) + this.samp(this.camber, s) * d;
    const b = this.samp(this.berm, s);
    if (b) h += 1.45 * Math.abs(b) * Math.pow(clamp(-d * Math.sign(b) / this.width(s), 0, 1), 1.7);
    if (ruts) { const m = this.samp(this.rutM, s); if (m > .05) for (const r of this.rutLines(s)) { const q = Math.abs(d - r); if (q < RUT.lip) h -= m * RUT.deep * Math.min(1, (RUT.lip - q) / (RUT.lip - RUT.floor)); } }
    return h;
  }
  heightAt(s, d, x, z) {
    const W = this.width(s), ad = Math.abs(d);
    if (ad <= W) return this.surf(s, d);
    const t = this.terrain(x, z);
    if (ad >= W + SHOULDER) return t; if (this.deck(s) > .2) return lerp(this.surf(s, Math.sign(d) * W), t, smooth((ad - W) / .35));
    return Math.max(lerp(this.surf(s, Math.sign(d) * W), t, smooth((ad - W) / (this.samp(this.bridgeM, s) > .4 ? .7 : SHOULDER))), ad > W + 1.2 ? t + .03 : -1e9);
  }
  ground(x, z, hint, win = 12) { const p = this.project(x, z, hint, win); return this.heightAt(p.s, p.d, x, z); }

  _terrain() {
    const X = this.course.cp.map((p) => p[0]), Z = this.course.cp.map((p) => p[1]), x0 = Math.min(...X) - 126, x1 = Math.max(...X) + 128, z0 = Math.min(...Z) - 124, z1 = Math.max(...Z) + 128, lake = this.course.lake, river = this.course.river, rise = this.course.land?.rise, nx = Math.round((x1 - x0) / CELL) + 1, nz = Math.round((z1 - z0) / CELL) + 1;
    const H = new Float32Array(nx * nz), D = new Float32Array(nx * nz), V = new Float32Array(nx * nz);
    const step = 4, M = Math.floor(this.N / step), floor = river ? river.y + .7 : Math.min(...this.py) - 7;
    // the hillside the course lies on, carried on past the trail so the valley and the mountain are on the right sides
    let gx = 0, gz = 0; const lie = (x, z) => clamp(gx * (x - this.px[0]) + gz * (z - this.pz[0]), -60, 80); if (rise) { const n = this.N, mean = (a) => a.reduce((t, v) => t + v, 0) / n, mx = mean(this.px), mz = mean(this.pz), mh = mean(this.py); let xx = 0, zz = 0, xz = 0, xh = 0, zh = 0; for (let i = 0; i < n; i++) { const a = this.px[i] - mx, b = this.pz[i] - mz, e = this.py[i] - mh; xx += a * a; zz += b * b; xz += a * b; xh += a * e; zh += b * e; } const D2 = xx * zz - xz * xz; gx = (xh * zz - zh * xz) / D2 * rise; gz = (zh * xx - xh * xz) / D2 * rise; }
    const gy = this.py.map((y, i) => y - this.lift[i]), own = gy.map((y, i) => y - lie(this.px[i], this.pz[i])); // height above that hillside
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const x = x0 + i * CELL, z = z0 + j * CELL; let sw = 0, sh = 0, bd = 1e18, bi = 0, gd = 1e18, gi = 0;
      for (let q = 0; q < M; q++) { const a = q * step, dx = x - this.px[a], dz = z - this.pz[a], r = dx * dx + dz * dz + 1; const w = 1 / (r * Math.sqrt(r)); sw += w; sh += w * own[a]; if (r < bd) { bd = r; bi = a; } if (r < gd && this.lift[a] < .2) { gd = r; gi = a; } }
      if (this.lift[bi] >= .2 && Math.sqrt(gd) < 9) { bd = gd; bi = gi; } // under a bridge the ground belongs to the lower trail
      const p = this.project(x, z, bi * this.ds, 4), dist = Math.max(Math.abs(p.d), Math.sqrt(bd) - 4 > 12 ? Math.sqrt(bd) : 0), W = this.width(p.s);
      let h = sh / sw + lie(x, z); const far = smooth((dist - 6) / 40);
      h += far * (noise(x / 38, z / 38) * 5 + noise(x / 14 + 9, z / 14) * 1.6) + smooth((dist - 45) / 120) * (10 + noise(x / 60, z / 60 + 5) * 14);
      const up = this.deck(p.s), base = this.samp(this.py, p.s) - up; h = lerp(base, h, smooth((dist - W - 1) / (rise ? 4.5 : 11)));
      if (rise && dist > 8) { h = Math.max(h, floor + noise(x / 20, z / 20) * .5); }
      if (river) h = lerp(Math.min(h, river.y - 1.4), h, smooth((Math.abs(z - river.z - Math.sin(x / 45) * 7) - river.w * .7) / 6));
      const em = this.samp(this.edgeM, p.s); if (em > .02 && p.d * this.edge.side > 0) h -= em * this.edge.depth * smooth((dist - W - 1.2) / 7) * (1 - smooth((dist - 45) / 50));
      const bm = this.samp(this.bridgeM, p.s); if (bm > .02) h -= bm * 1.9 * (1 - smooth((dist - 9) / 9));
      if (lake) h = lerp(Math.min(h, lake.y - 1.6), h, smooth((Math.hypot(x - lake.x, z - lake.z) / lake.r - .9) / .55));
      const id = j * nx + i; H[id] = h; D[id] = dist; V[id] = dist < W + 1.2 && up < .2 ? Math.min(h, this.samp(this.py, p.s)) - .9 : h;
    }
    this.grid = { x0, z0, nx, nz, cell: CELL, H, D, V };
  }
  terrain(x, z) {
    const g = this.grid, fx = clamp((x - g.x0) / CELL, 0, g.nx - 1.001), fz = clamp((z - g.z0) / CELL, 0, g.nz - 1.001), i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j;
    const a = g.H[j * g.nx + i], b = g.H[j * g.nx + i + 1], c = g.H[(j + 1) * g.nx + i], d = g.H[(j + 1) * g.nx + i + 1];
    return u + v < 1 ? a + (b - a) * u + (c - a) * v : d + (c - d) * (1 - u) + (b - d) * (1 - v); // same diagonal as the mesh
  }
  distGrid(x, z) { const g = this.grid; return g.D[clamp(Math.round((z - g.z0) / CELL), 0, g.nz - 1) * g.nx + clamp(Math.round((x - g.x0) / CELL), 0, g.nx - 1)]; }

  /** Roots that snake along the trail instead of across it: thick in the root sections, plus a few patches of their own. */
  _longRoots() {
    const r = makeRng(23); this.rails = []; const patches = this.features.filter((f) => f.type === 'roots').map((f) => [f.s0, f.s1]), L = this.L;
    const calm = (a, b) => { for (let s = a; s <= b; s += 2) if (Math.abs(this.samp(this.k, s)) > .07 || this.deck(s) > .02 || Math.abs(this.samp(this.berm, s)) > .1 || this.samp(this.edgeM, s) > .05) return false; return !this.features.some((f) => f.type !== 'camber' && f.s1 > a - 18 && f.s0 < b + 9) && !this.zones.some((z) => z.s1 > a - 5 && z.s0 < b + 5) && !this.paved.some(([p, q]) => q > a && p < b); };
    for (const woods of [true, false]) for (let s = 70, n = 0; s < L - 60 && patches.filter((p) => p.own).length < 3; s += 6) { const e = s + 13, inWoods = this.forest.some(([a, b]) => s > a && e < b); if (inWoods !== woods || !calm(s, e) || patches.some((p) => p.own && Math.abs(this.delta(p[0], s)) < L / 6)) continue; patches.push(Object.assign([s, e], { own: true })); this.callouts.push({ s, label: 'long roots', type: 'roots' }); }
    this.callouts.sort((a, b) => a.s - b.s);
    for (const { 0: a, 1: b, own } of patches) for (let s = a + 1; s < b - 1; s += own ? 3.6 + r() * 2.6 : 4.5 + r() * 4) {
      const len = 3.2 + r() * 3, mid = Math.min(s + len / 2, b), W = this.width(mid), sd = r() < .5 ? -1 : 1, d = own ? sd * (.15 + r() * (W - .6)) : sd * (.72 + r() * Math.max(0, W - 1.05)), slope = own ? -sd * (.02 + r() * .15) : sd * r() * .06; // among the crossways roots the middle stays clear
      const o = { s: mid, len, d, slope, wob: .06 + r() * .06, ph: r() * 6, r: .055 + r() * .03 };
      if (!own) { let clash = false; for (let x = -len / 2; x <= len / 2; x += .2) if (Math.abs(this.railD(o, x) - this.line(mid + x)) < .5) clash = true; if (clash) continue; } // the race line stays clear
      this.rails.push(o);
    }
  }
  /** where a long root lies across the trail, x metres from its middle */
  railD(o, x) { return o.d + o.slope * x + o.wob * Math.sin(x * 1.7 + o.ph); }
  /** The shape of a root, shared by the drawing and the wheels: where it runs [s, d], and at t = 0..1 how thick it is and how high its middle lies. */
  rootRun(o) { return [-o.len / 2, o.len / 2]; }
  rootAt(o, q) { return o.ang == null ? [o.s + q, this.railD(o, q)] : [o.s + Math.tan(o.ang) * q + Math.sin(q * 2.6 + o.s) * .1 * Math.min(1, (o.len / 2 - o.foot * q) * 2), o.d + q]; }
  rootLie(o, t, len) {
    if (o.foot) { // from a tree: u = 0 at the trunk, 1 at the tip
      const u = o.foot > 0 ? 1 - t : t, e = (1 - u) * len, sink = e < .45 ? 1 - e / .45 : 0, [s, d] = this.rootAt(o, (t - .5) * len), rad = o.r * (1.15 - .62 * u) * (1 - .5 * sink) * this.worn(s, d), up = Math.max(0, 1 - u * len / .8);
      return { rad, y: rad * .05 - o.r * 1.75 * sink * sink + up * up * .12 };
    }
    const e = Math.min(t, 1 - t) * len, sink = e < .45 ? 1 - e / .45 : 0; return { rad: o.r * (.95 - .38 * Math.abs(t * 2 - .7) ** 1.5) * (1 - .5 * sink), y: o.r * (.05 - 1.75 * sink * sink) };
  }
  /** The race line through the roots: a strip where many wheels have worn them down to a third of their size. */
  worn(s, d) { return lerp(RACE.worn, 1, smooth((Math.abs(d - this.line(s)) - RACE.half) / .35)); }
  /** Root sections: every root starts at the foot of a tree beside the trail, thick at the trunk and thinner towards its tip. `off` roots run away from the trail. */
  _rootGardens() {
    const r = makeRng(83); this.rootTrees = []; this.offRoots = [];
    for (const f of this.features) if (f.type === 'roots') for (let s = f.s0 + .5, sd = r() < .5 ? -1 : 1; s < f.s1; s += 1.7 + r() * 1.3, sd = r() < .75 ? -sd : sd) {
      const q = [sd, -sd].find((q) => this._treeSpot(s, q, 1)); if (!q) continue; const W = this.width(s), d = q * (W + .95 + r() * .5), thick = .085 + r() * .035; this.rootTrees.push({ s, d, h: .85 + r() * .5, k: r() });
      const grow = (list, to, ang, fat) => list.push({ s: s + Math.tan(ang) * (to - d) / 2, d: (d + to) / 2, len: Math.abs(to - d), ang, r: thick * fat, foot: Math.sign(d - to) });
      for (let n = 0, m = 2 + Math.floor(r() * 2); n < m; n++) grow(this.roots, -q * W * (r() * 1.35 - .35), (n - (m - 1) / 2) * .5 + (r() - .5) * .35, 1 - .15 * n);
      for (let n = 0; n < 3; n++) grow(this.offRoots, d + q * (.7 + r() * .9), (n - 1) * .85 + (r() - .5) * .4, .9);
      for (const e of [-1, 1]) if (r() < .7) grow(this.offRoots, d - q * (.45 + r() * .2), e * (1 + r() * .15), .85); // along the edge of the trail
    }
  }
  /** Is there room for a trunk beside the trail here? */
  _treeSpot(s, q, out) {
    if (this.deck(s) > .02 || this.zones.some((z) => s > z.s0 - 6 && s < z.s1 + 4) || (this.samp(this.edgeM, s) > .05 && q === this.edge.side) || this.samp(this.bridgeM, s) > .05 || this.features.some((f) => ['drop', 'jump', 'double'].includes(f.type) && s > f.s0 - 5 && s < f.s1 + 12)) return false;
    const p = this.at(s, q * (this.width(s) + out + .2)), n = this.nearest(p.x, p.z); return Math.abs(n.d) > this.width(n.s) + .8 && this.free(p.x, p.z, s, 1);
  }
  _rootBeads() { // every root as a row of round beads for the tyres to roll over
    this.beads = new Map(); for (const o of [...this.roots, ...this.rails, ...this.offRoots]) { const [a, b] = this.rootRun(o), n = Math.ceil((b - a) / .09); for (let i = 0; i <= n; i++) {
      const [s0, d] = this.rootAt(o, a + (b - a) * i / n), s = this.wrap(s0), p = this.at(s, d), { rad, y } = this.rootLie(o, i / n, b - a); if (y + rad < .01) continue;
      const k = Math.floor(s / 2); if (!this.beads.has(k)) this.beads.set(k, []); this.beads.get(k).push({ x: p.x, z: p.z, r: rad, y: (Math.abs(d) <= this.width(s) ? this.surf(s, d) : this.heightAt(s, d, p.x, p.z)) + y }); } }
  }
  /** Same as overRocks, for roots. */
  overRoots(x, z, yaw, s, R = .437) {
    if (!this.beads) this._rootBeads(); let top = -1e9; const sx = Math.sin(yaw), sz = Math.cos(yaw), k = Math.floor(this.wrap(s) / 2), n = Math.floor(this.L / 2);
    for (let b = k - 1; b <= k + 1; b++) for (const o of this.beads.get(b < 0 ? b + n : b > n ? b - n - 1 : b) || []) {
      const dx = o.x - x, dz = o.z - z, u = dx * sx + dz * sz, lat = Math.max(0, Math.abs(dx * sz - dz * sx) - .05); if (lat >= o.r) continue;
      const q = R + Math.sqrt(o.r * o.r - lat * lat); if (Math.abs(u) < q) top = Math.max(top, o.y + Math.sqrt(q * q - u * u) - R);
    }
    return top;
  }
  /** a line that keeps the wheels off the long roots */
  dodge(s) {
    const near = []; for (const o of this.rails) { const x = this.delta(s, o.s); if (Math.abs(x) < o.len / 2 + 1) near.push(this.railD(o, x)); } if (!near.length) return 0;
    const lim = this.width(s) - .35; let best = 0, low = 1e9; for (let d = -lim; d <= lim; d += .15) { let c = Math.abs(d) * .12; for (const q of near) c += Math.max(0, .55 - Math.abs(d - q)); if (c < low) { low = c; best = d; } } return best;
  }

  /** The clean line through a rock garden (also what rivals aim for). */
  line(s) { return this.width(s) * .42 * Math.sin(s * .15 + 1); }

  _obstacles() {
    const r = this.rng; this.rocks = []; this.roots = [];
    for (const f of this.features) {
      if (f.type === 'rocks') for (let s = f.s0; s < f.s1; s += f.light ? 1.9 : .8) for (let q = 0; q < (f.light ? 1 : 3); q++) {
        const W = this.width(s), d = (r() * 2 - 1) * W * 1.1, big = !f.light && r() < .5, R = big ? .3 + r() * .3 : .13 + r() * .13;
        const ss = s + r() * .8, gap = Math.abs(d - this.line(ss)) - R; if (gap < (big ? .42 : .15)) continue;
        this.rocks.push({ s: ss, d, r: R, h: R * (.3 + r() * .3), rot: r() * 6, ...this.at(ss, d) });
      }
      if (f.type === 'roots') for (let s = f.s0; s < f.s1; s += 1.1 + r() * 1.5) r(), r(), r(), r(); // roots have their own dice now; this keeps every rock where it has always been
    }
    // sharp shards standing among the rounded rocks, always clear of the clean line (own dice, so nothing else on the course moves)
    const q = makeRng(77); for (const f of this.features) if (f.type === 'rocks' && !f.light) for (let s = f.s0 + 1; s < f.s1; s += 1.1 + q() * .9) {
      const W = this.width(s), R = .17 + q() * .1, d = (q() * 2 - 1) * (W - .15), h = R * (.75 + q() * .3), rot = q() * 6, p = this.at(s, d);
      if (Math.abs(d - this.line(s)) < R + .42 || this.rocks.some((o) => Math.hypot(o.x - p.x, o.z - p.z) < (o.r + R) * .8)) continue; this.rocks.push({ s, d, r: R, h, rot, sharp: true, ...p });
    }
    this._rootGardens(); this._longRoots(); this._chop();
    this.rockB = new Map(); this.rootB = new Map();
    const put = (m, o) => { const k = Math.floor(o.s / 4); if (!m.has(k)) m.set(k, []); m.get(k).push(o); };
    this.rocks.forEach((o) => put(this.rockB, o)); this.roots.forEach((o) => put(this.rootB, o));
  }
  /** Height of the ground a rock sits on; its top is o.h above that. The drawing uses the same dome, so what you see is what the wheel meets. */
  rockY(o) { return o.y0 ?? (o.y0 = this.surf(o.s, clamp(o.d, -this.width(o.s), this.width(o.s)))); }
  /** How high a round tyre standing at x, z has to be so that no part of it is inside a rock. Also reports which rock (`hitRock`). */
  overRocks(x, z, yaw, s, R = .437) {
    let top = -1e9; this.hitRock = null; const sx = Math.sin(yaw), sz = Math.cos(yaw), k = Math.floor(this.wrap(s) / 4);
    for (let b = k - 1; b <= k + 1; b++) for (const o of this.rockB.get(b) || []) {
      const dx = o.x - x, dz = o.z - z; if (dx * dx + dz * dz > (o.r + R) ** 2) continue;
      const ahead = dx * sx + dz * sz, lat = Math.max(0, Math.abs(dx * sz - dz * sx) - .05); if (lat >= o.r) continue;
      const k = o.sharp ? 1 - lat / o.r : Math.sqrt(1 - (lat / o.r) ** 2), half = o.r * k, peak = o.h * k, a = Math.max(-R, ahead - half), e = Math.min(R, ahead + half), base = this.rockY(o); if (a >= e) continue;
      for (let i = 0; i <= 13; i++) { const u = i > 12 ? clamp(ahead, a, e) : a + (e - a) * i / 12, off = Math.abs(u - ahead) / half, y = base + peak * (o.sharp ? Math.max(0, 1 - off) : Math.sqrt(Math.max(0, 1 - off * off))) + Math.sqrt(Math.max(0, R * R - u * u)) - R; if (y > top) { top = y; this.hitRock = o; } }
    }
    return top;
  }
  /** Hollows that fill when it is wet. Shared by the picture and the physics. */
  _puddles() {
    const r = makeRng(99), mud = this.features.filter((q) => q.type === 'mud'); this.puddles = []; this.puddleB = new Map();
    for (let n = 0; n < 90; n++) {
      const f = mud[n % (mud.length || 1)], s = f && n < 34 ? lerp(f.s0, f.s1, r()) : r() * this.L, W = this.width(s), d = (r() * 2 - 1) * (W - .6), R = .35 + r() * .6;
      if (this.extra(s) > .05 || this.extra(s + 1) > .05 || Math.abs(this.samp(this.berm, s)) > .1 || this.samp(this.bridgeM, s) > .1 || this.deck(s) > .05) continue;
      const o = { s, d, r: R, n }, k = Math.floor(s / 4); this.puddles.push(o); if (!this.puddleB.has(k)) this.puddleB.set(k, []); this.puddleB.get(k).push(o);
    }
  }
  near(map, s) { const k = Math.floor(s / 4); return [...(map.get(k - 1) || []), ...(map.get(k) || []), ...(map.get(k + 1) || [])]; }

  _trees() {
    const r = this.rng, g = this.grid; this.trees = []; this.treeB = new Map();
    const clear = [...this.zones.map((z) => ({ ...this.at((z.s0 + z.s1) / 2), r: 24 })), { ...this.at(0), r: 34 }, ...(this.course.huts || []).map(([x, z]) => ({ x, z, r: 10 })), ...(this.course.lake ? [{ ...this.course.lake, r: this.course.lake.r * 1.25 }] : [])];
    const mix = { max: 3000, base: .28, pine: .56, ...this.course.theme.trees }, fixed = clear.slice(3), open = (x, z) => fixed.every((c) => Math.hypot(x - c.x, z - c.z) > c.r);
    const taken = new Set(), add = (x, z, kind, h, y) => { const t = { x, z, kind, h, rot: r() * 6.28, tint: r(), y }; if (this.rootTrees.some((q) => Math.hypot(q.x - x, q.z - z) < 1.6)) return; this.trees.push(t); const k = Math.floor(x / 5) + ',' + Math.floor(z / 5); if (!this.treeB.has(k)) this.treeB.set(k, []); this.treeB.get(k).push(t); };
    for (const o of this.rootTrees) { const p = this.at(o.s, o.d); Object.assign(o, { x: p.x, z: p.z }); const t = { x: p.x, z: p.z, kind: 'tall', h: o.h, rot: o.k * 40 % 6.28, tint: o.k * 7 % 1, y: this.ground(p.x, p.z, o.s) }, k = Math.floor(p.x / 5) + ',' + Math.floor(p.z / 5); this.trees.push(t); if (!this.treeB.has(k)) this.treeB.set(k, []); this.treeB.get(k).push(t); }
    // trees right beside the trail: dense along the singletrack, scattered elsewhere
    for (let s = 45; s < this.L - 40; s += .8) for (const sd of [-1, 1]) {
      const deep = this.forest.some(([a, b]) => s > a && s < b), busy = this.features.some((f) => (!deep && ['jump', 'double', 'drop', 'bridge', 'rocks'].includes(f.type) && s > f.s0 - 6 && s < f.s1 + 12) || Math.abs(s - f.s0 + 5) < 2.2);
      if (busy || this.zones.some((z) => s > z.s0 - 12 && s < z.s1 + 6) || r() > (deep ? .62 : .1) || (this.samp(this.edgeM, s) > .3 && sd === this.edge.side)) continue;
      if (this.deck(s) > .1) continue; const W = this.width(s), out = .75 + r() * r() * (deep ? 6 : 9), p = this.at(s, sd * (W + out)), q = this.nearest(p.x, p.z); if (Math.abs(q.d) < this.width(q.s) + .7 || !open(p.x, p.z)) continue;
      const cell = Math.round(p.x / 1.3) + ';' + Math.round(p.z / 1.3); if (taken.has(cell)) continue; taken.add(cell);
      add(p.x, p.z, out < 2.6 ? 'tall' : r() < .6 ? 'pine' : 'tall', .75 + r() * .6, this.ground(p.x, p.z, q.s));
    }
    for (let n = 0; n < (this.course.real ? 40000 : 14000) && this.trees.length < mix.max; n++) {
      const x = g.x0 + 20 + r() * (g.nx * CELL - 40), z = g.z0 + 20 + r() * (g.nz * CELL - 40);
      const dg = this.distGrid(x, z); if (dg < 2.5 || (this.course.real && dg > 70 && r() > .3)) continue;
      const forest = noise(x / 45 + 3, z / 45 + 7) + (dg > 60 ? .35 : 0) + (z < -60 && !this.course.real ? .3 : 0); if ((mix.where && r() > mix.where(x, z)) || (this.course.river && Math.abs(z - this.course.river.z) < 24)) continue; if (r() > mix.base + forest * (mix.base < .2 ? .5 : .9)) continue;
      if (dg < 14) { const p = this.nearest(x, z); if (Math.abs(p.d) < this.width(p.s) + 2.4) continue; }
      if (clear.some((c) => Math.hypot(x - c.x, z - c.z) < c.r)) continue;
      const cell = Math.round(x / 2.6) + ',' + Math.round(z / 2.6); if (taken.has(cell)) continue; taken.add(cell);
      const kind = r() < mix.pine + noise(x / 30, z / 30) * .45 ? 'pine' : 'leaf';
      add(x, z, kind, .75 + r() * .7, this.terrain(x, z));
    }
  }
  addSolid(x, z, rad, name) { const k = Math.floor(x / 5) + ',' + Math.floor(z / 5); if (!this.treeB.has(k)) this.treeB.set(k, []); this.treeB.get(k).push({ x, z, rad, name }); }
  treeHit(x, z, rad = .5) {
    const i = Math.floor(x / 5), j = Math.floor(z / 5);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const t of this.treeB.get(i + a + ',' + (j + b)) || []) if (Math.hypot(t.x - x, t.z - z) < (t.rad ?? rad)) return t;
    return null;
  }

  /** Sensible dry speed at every metre: corners, obstacles, then braking distance. */
  _limits() {
    const N = this.N, v = new Float64Array(N);
    for (let i = 0; i < N; i++) {
      const s = i * this.ds; v[i] = Math.min(15, Math.sqrt((6.6 * (1 - .42 * smooth((Math.abs(this.k[i]) - .07) / .08)) + (this.course.real ? 3 : 6) * Math.abs(this.berm[i])) / Math.max(Math.abs(this.k[i]), .01)));
      const cap = { rocks: 6.2, roots: 7.5, ruts: 8, drop: 8.5, steps: 7, camber: 6.5, bridge: 7.5, mud: 9, jump: 10, double: 10.5, rollers: 7.5 };
      for (const c of this.chop) if (s > c.s0 - 1 && s < c.s1) v[i] = Math.min(v[i], c.brake ? 8.5 : 8);
      for (const f of this.features) if (cap[f.type] && s > f.s0 - 2 && s < f.s1) v[i] = Math.min(v[i], cap[f.type]);
    }
    for (let n = 0; n < 2; n++) for (let i = N - 1; i >= 0; i--) v[i] = Math.min(v[i], Math.sqrt(v[(i + 1) % N] ** 2 + 2 * 3.4 * this.ds));
    this.vlim = v;
  }
}
