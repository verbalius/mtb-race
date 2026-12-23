import * as THREE from 'three';
import { makeRng, lerp } from './track.js';
import { LEAF } from './surface.js';

// Trees, bushes, ferns and grass, built from flat cards that carry a picture of a branch or a tuft.

/** Collects cards into one indexed shape */
class Cards {
  constructor() {
    this.p = [];
    this.n = [];
    this.c = [];
    this.uv = [];
    this.s = [];
    this.i = [];
  }
  /** corners a b (near the stem) and c d (far end); `out` is the way the leaves face; tones and sway for the near and far edges */
  quad(cell, a, b, c, d, out, tone = [1, 1], sway = [0, 1], flip = false) {
    const [u, v, w, h] = LEAF[cell],
      k = this.p.length / 3,
      e = 0.004,
      u0 = flip ? u + w - e : u + e,
      u1 = flip ? u + e : u + w - e;
    [
      [a, u0, v + e, 0],
      [b, u1, v + e, 0],
      [c, u1, v + h - e, 1],
      [d, u0, v + h - e, 1],
    ].forEach(([q, x, y, far]) => {
      this.p.push(...q);
      const N = typeof out === 'function' ? out(q) : out;
      this.n.push(...N);
      this.c.push(tone[far], tone[far], tone[far]);
      this.uv.push(x, y);
      this.s.push(sway[far]);
    });
    this.i.push(k, k + 1, k + 2, k, k + 2, k + 3);
  }
  /** an upright card standing on the ground */
  stand(cell, x, z, turn, w, h, y = 0, lean = 0, tone = [0.5, 1], sway = 0.1, out = [0, 1, 0]) {
    const cx = (Math.cos(turn) * w) / 2,
      sz = (Math.sin(turn) * w) / 2,
      lx = -Math.sin(turn) * lean,
      lz = Math.cos(turn) * lean;
    this.quad(
      cell,
      [x - cx, y, z - sz],
      [x + cx, y, z + sz],
      [x + cx + lx, y + h, z + sz + lz],
      [x - cx + lx, y + h, z - sz + lz],
      out,
      tone,
      [0, sway],
    );
  }
  geo() {
    const g = new THREE.BufferGeometry();
    for (const [k, a, n] of [
      ['position', this.p, 3],
      ['normal', this.n, 3],
      ['color', this.c, 3],
      ['uv', this.uv, 2],
      ['sway', this.s, 1],
    ])
      g.setAttribute(k, new THREE.Float32BufferAttribute(a, n));
    g.setIndex(this.i);
    return g;
  }
}
const norm = (x, y, z) => {
  const l = Math.hypot(x, y, z) || 1;
  return [x / l, y / l, z / l];
};
/** a tapering, slightly crooked stem with a flare where it enters the ground */
function stem(r, h, { bend = 0.12, seed = 1, sides = 8, top = 0.12, limbs = [] } = {}) {
  const p = [],
    n = [],
    idx = [],
    rng = makeRng(seed),
    run = (pts, rad, m) => {
      const base = p.length / 3;
      pts.forEach((q, j) => {
        const a = pts[Math.max(0, j - 1)],
          b = pts[Math.min(pts.length - 1, j + 1)],
          d = norm(b[0] - a[0], b[1] - a[1], b[2] - a[2]),
          s = Math.abs(d[1]) > 0.9 ? norm(d[1], -d[0], 0) : norm(-d[2], 0, d[0]),
          t = [d[1] * s[2] - d[2] * s[1], d[2] * s[0] - d[0] * s[2], d[0] * s[1] - d[1] * s[0]];
        for (let i = 0; i <= m; i++) {
          const u = (i / m) * 6.2832,
            c = Math.cos(u),
            e = Math.sin(u),
            N = [s[0] * c + t[0] * e, s[1] * c + t[1] * e, s[2] * c + t[2] * e],
            R = rad(j / (pts.length - 1), u);
          p.push(q[0] + N[0] * R, q[1] + N[1] * R, q[2] + N[2] * R);
          n.push(...N);
          if (j && i) {
            const k = base + j * (m + 1) + i;
            idx.push(k, k - m - 2, k - 1, k, k - m - 1, k - m - 2);
          }
        }
      });
    };
  const at = (t) => [Math.sin(t * 3 + seed) * bend * t, h * t, Math.cos(t * 2.3 + seed) * bend * t],
    T = [0, 0.025, 0.07, 0.3, 0.65, 1];
  run(
    T.map((t) => {
      const q = at(t);
      if (!t) q[1] = -0.25;
      return q;
    }),
    (_, u) => r,
    sides,
  );
  for (let j = 0; j < T.length; j++)
    for (let i = 0; i <= sides; i++) {
      const k = (j * (sides + 1) + i) * 3,
        c = at(T[j]),
        f =
          lerp(1, top, T[j]) *
          (1 + (j < 2 ? (0.55 + 0.3 * Math.sin((i / sides) * 6.283 * 3 + seed)) * (j ? 0.55 : 1) : 0));
      p[k] = c[0] + (p[k] - c[0]) * f;
      p[k + 2] = c[2] + (p[k + 2] - c[2]) * f;
    }
  for (const [y, a, l, w, rise] of limbs) {
    const q = at(y / h);
    run(
      [0, 0.5, 1].map((t) => [
        q[0] + Math.sin(a) * l * t,
        y + rise * l * t * (1.1 - 0.1 * t),
        q[2] + Math.cos(a) * l * t,
      ]),
      (t) => w * (1 - t * 0.75),
      4,
    );
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(p.length).fill(1), 3));
  g.setIndex(idx);
  void rng;
  return g;
}
/** needle tree: whorls of drooping boughs, shorter and steeper towards the top. low..high is where the boughs are */
function conifer(seed, low, high, wide, rows, per) {
  const C = new Cards(),
    r = makeRng(seed);
  for (let j = 0; j < rows; j++) {
    const t = j / (rows - 1),
      y = lerp(low, high - 0.5, t ** 0.92),
      len = wide * (1 - t) ** 0.75 * (0.82 + r() * 0.3) + 0.32,
      n = Math.max(3, Math.round(per * (1 - t * 0.45))),
      off = r() * 6;
    for (let i = 0; i < n; i++) {
      const a = off + (i / n) * 6.283 + (r() - 0.5) * 0.5,
        l = len * (0.8 + r() * 0.35),
        droop = lerp(-0.42, 0.5, t) + (r() - 0.5) * 0.25,
        roll = (r() - 0.5) * 1.1,
        w = l * 0.36 + 0.16,
        dx = Math.sin(a),
        dz = Math.cos(a),
        sx = Math.cos(a) * Math.cos(roll) * w,
        sy = Math.sin(roll) * w,
        sz = -Math.sin(a) * Math.cos(roll) * w,
        ex = dx * l,
        ey = y + droop * l,
        ez = dz * l,
        dark = 0.62 + 0.2 * t;
      C.quad(
        'spray',
        [-sx, y - sy, -sz],
        [sx, y + sy, sz],
        [ex + sx, ey + sy, ez + sz],
        [ex - sx, ey - sy, ez - sz],
        (q) => norm(q[0] + dx * 0.5, 1.1 + (q[1] - y) * 0.3, q[2] + dz * 0.5),
        [dark, 0.92 + 0.2 * r()],
        [0.02, 0.07 + 0.05 * t],
      );
    }
  }
  for (const a of [0.4, 1.97]) C.stand('spray', 0, 0, a, 0.62, 1.5, high - 1.35, 0, [0.85, 1.15], 0.12, norm(0, 1, 0));
  return C.geo();
}
/** broadleaf: clumps of leaves round a few limbs */
function broadleaf(seed, cy, rx, ry, n) {
  const C = new Cards(),
    r = makeRng(seed);
  for (let i = 0; i < n; i++) {
    const a = r() * 6.283,
      u = r() * 2 - 1,
      q = 0.45 + 0.55 * r() ** 0.5,
      s = Math.sqrt(1 - u * u),
      lump = 0.85 + 0.2 * Math.sin(a * 3 + seed),
      x = Math.sin(a) * s * rx * q * lump,
      y = cy + u * ry * q,
      z = Math.cos(a) * s * rx * q * lump,
      w = 0.85 + r() * 0.5,
      t = r() * 6.283,
      tip = (r() - 0.5) * 1.3,
      X = [Math.cos(t) * w, tip * 0.4 * w, Math.sin(t) * w],
      Y = [-Math.sin(t) * tip * w, w, Math.cos(t) * tip * w],
      lit = lerp(0.5, 1.1, (u * q + 1) / 2) * (0.6 + 0.4 * q);
    C.quad(
      'leaves',
      [x - X[0] - Y[0], y - X[1] - Y[1], z - X[2] - Y[2]],
      [x + X[0] - Y[0], y + X[1] - Y[1], z + X[2] - Y[2]],
      [x + X[0] + Y[0], y + X[1] + Y[1], z + X[2] + Y[2]],
      [x - X[0] + Y[0], y - X[1] + Y[1], z - X[2] + Y[2]],
      (p) => norm(p[0] / rx, (p[1] - cy) / ry + 0.35, p[2] / rx),
      [lit * 0.85, lit],
      [0.05, 0.09],
      r() < 0.5,
    );
  }
  return C.geo();
}
/** the same trees far away: two crossed pictures */
const distant = (cell, w, y0, y1) => {
  const C = new Cards();
  for (const a of [0, 1.5708]) C.stand(cell, 0, 0, a, w, y1 - y0, y0, 0, [0.62, 1], 0.1, (q) => norm(q[0], 1.2, q[2]));
  return C.geo();
};

export const TREES = {
  pine: {
    near: [21, 22, 23].map((s) => conifer(s, 1.7, 14.6, 2.7, 17, 7)),
    far: distant('spruce', 5, 0.3, 14.8),
    stem: stem(0.24, 13.8, { seed: 2 }),
    bark: '#6a5444',
  },
  tall: {
    near: [31, 32].map((s) => conifer(s, 7.4, 18.6, 1.95, 13, 6)),
    far: distant('spruce', 3.7, 6.3, 18.8),
    stem: stem(0.21, 17.8, {
      seed: 5,
      bend: 0.3,
      limbs: [
        [3.1, 0.4, 0.7, 0.022, -0.1],
        [4.4, 2.6, 0.9, 0.025, -0.15],
        [5.6, 4.6, 0.8, 0.022, 0],
        [6.4, 1.4, 1.1, 0.026, -0.1],
      ],
    }),
    bark: '#7c5a44',
  },
  leaf: {
    near: [41, 42, 43].map((s) => broadleaf(s, 7.1, 2.7, 3.6, 78)),
    far: distant('crown', 6.2, 2.7, 11),
    stem: stem(0.2, 9.4, {
      seed: 9,
      bend: 0.5,
      limbs: [
        [3.2, 0.4, 2.1, 0.06, 0.9],
        [3.9, 2.7, 2.2, 0.06, 1],
        [4.7, 4.6, 1.9, 0.05, 1.1],
        [5.6, 1.5, 1.7, 0.045, 1.1],
        [6.5, 3.6, 1.4, 0.035, 1.2],
      ],
    }),
    bark: '#b8afa2',
  },
};
export const TUFT = (() => {
  const C = new Cards();
  for (const [a, x, z] of [
    [0, 0, 0],
    [1.1, 0.08, 0.05],
    [2.2, -0.07, 0.06],
  ])
    C.stand('grass', x, z, a, 0.72, 0.42, -0.03, 0.06, [0.62, 1.2], 0.1);
  return C.geo();
})();
export const FERN = (() => {
  const C = new Cards();
  for (let i = 0; i < 4; i++)
    C.stand('fern', 0, 0, i * 0.785 + 0.2, 1.15, 0.72, -0.04, i % 2 ? 0.22 : -0.22, [0.4, 1.05], 0.08);
  return C.geo();
})();
export const BUSH = (() => {
  const C = new Cards();
  for (let i = 0; i < 4; i++)
    C.stand('weeds', 0, 0, i * 0.785, 1.3, 0.95, -0.05, i % 2 ? 0.15 : -0.15, [0.38, 1.05], 0.08);
  return C.geo();
})();
