// Moulded carbon: one unbroken skin drawn over a set of tubes, so that wherever they meet they flow into each other instead of showing a joint.
import * as THREE from 'three';
import { clamp } from './track.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z),
  kept = new Map();
/** a tube as short straight pieces: path through `path`, [width, height] from `sizes`; `cut`: flat ends instead of round ones */
function pieces({ path, sizes, cut }) {
  const n = path.length > 2 ? 9 : Math.max(1, (sizes.length - 1) * 2),
    curve = path.length > 2 ? new THREE.CatmullRomCurve3(path, false, 'centripetal') : new THREE.LineCurve3(...path),
    out = [];
  const size = (t) => {
    const q = t * (sizes.length - 1),
      k = Math.min(sizes.length - 2, Math.floor(q)),
      f = (q - k) * (q - k) * (3 - 2 * (q - k));
    return [0, 1].map((i) => (sizes[k][i] + (sizes[k + 1][i] - sizes[k][i]) * f) / 2);
  };
  for (let i = 0; i < n; i++) {
    const a = curve.getPoint(i / n),
      b = curve.getPoint((i + 1) / n),
      T = b.clone().sub(a),
      L = T.length();
    T.divideScalar(L);
    const s = Math.abs(T.x) > 0.95 ? V(0, 0, 1) : V(1, 0, 0);
    s.addScaledVector(T, -s.dot(T)).normalize();
    const u = T.clone().cross(s),
      A = size(i / n),
      B = size((i + 1) / n),
      m = a.clone().lerp(b, 0.5);
    out.push([
      a.x,
      a.y,
      a.z,
      T.x,
      T.y,
      T.z,
      L,
      s.x,
      s.y,
      s.z,
      u.x,
      u.y,
      u.z,
      A[0],
      A[1],
      B[0],
      B[1],
      m.x,
      m.y,
      m.z,
      L / 2 + Math.max(...A, ...B),
      cut && i === 0 ? 1 : 0,
      cut && i === n - 1 ? 1 : 0,
    ]);
  }
  return out;
}
/** how far x, y, z is from one piece, negative inside: a rounded box in section, flat sides and soft edges */
function far(q, x, y, z) {
  const X = x - q[0],
    Y = y - q[1],
    Z = z - q[2],
    l = X * q[3] + Y * q[4] + Z * q[5],
    t = clamp(l / q[6], 0, 1),
    w = q[13] + (q[15] - q[13]) * t,
    h = q[14] + (q[16] - q[14]) * t,
    s = X * q[7] + Y * q[8] + Z * q[9],
    u = X * q[10] + Y * q[11] + Z * q[12],
    over = l < 0 ? -l : l > q[6] ? l - q[6] : 0,
    cut = over && (l < 0 ? q[21] : q[22]),
    r = Math.min(w, h);
  const d = box(Math.abs(s) / w, Math.abs(u) / h, cut ? 0 : over / r, w, h, r);
  return cut ? Math.max(d, over) : d;
}
function box(a, b, c, w, h, r) {
  const k = Math.cbrt(a * a * a + b * b * b + c * c * c) || 1e-6;
  return ((k - 1) * k * k) / (Math.hypot((a * a) / w, (b * b) / h, (c * c) / r) || 1e-6);
}
const soft = (a, b, melt) => {
  const h = Math.max(melt - Math.abs(a - b), 0) / melt;
  return Math.min(a, b) - (h * h * melt) / 4;
};
/** The front triangle lies in one plane, so its side view is drawn first, on a fine grid: how deep inside the outline, how wide and how tall the tube there is. Smoothing that drawing fills the corners and takes out every crease, and a joint can grow a web but never a lump. `blur` in metres. */
function sheet(parts, blur) {
  const step = 0.004,
    pad = 0.06,
    all = parts.flat(),
    y0 = Math.min(...all.map((q) => q[18] - q[20])) - pad,
    z0 = Math.min(...all.map((q) => q[19] - q[20])) - pad,
    ny = Math.ceil((Math.max(...all.map((q) => q[18] + q[20])) + pad - y0) / step),
    nz = Math.ceil((Math.max(...all.map((q) => q[19] + q[20])) + pad - z0) / step),
    maps = [0, 1, 2].map(() => new Float32Array(ny * nz));
  for (let i = 0; i < ny; i++)
    for (let j = 0; j < nz; j++) {
      const y = y0 + i * step,
        z = z0 + j * step;
      let near = 9,
        W = 0,
        H = 0,
        sum = 0;
      for (const p of parts) {
        let best = 9,
          bw = 0,
          bh = 1;
        for (const q of p) {
          const Y = y - q[1],
            Z = z - q[2],
            l = Y * q[4] + Z * q[5],
            t = clamp(l / q[6], 0, 1),
            h = q[14] + (q[16] - q[14]) * t,
            u = Math.abs(Y * q[11] + Z * q[12]),
            over = l < 0 ? -l : l > q[6] ? l - q[6] : 0,
            d = over && (l < 0 ? q[21] : q[22]) ? Math.max(u - h, over) : Math.hypot(u, over) - h;
          if (d < best) {
            best = d;
            bw = q[13] + (q[15] - q[13]) * t;
            bh = h;
          }
        }
        near = Math.min(near, best);
        const k = Math.exp(-5 * Math.min(8, 1 + best / bh) + bw * 200);
        W += bw * k;
        H += bh * k;
        sum += k; // the widest tube there decides, so a small lug never pulls the side in
      }
      maps[0][i * nz + j] = near;
      maps[1][i * nz + j] = W / sum;
      maps[2][i * nz + j] = H / sum;
    }
  const smooth = (m, by) => {
    const r = Math.ceil((by * 2.5) / step),
      g = Array.from({ length: r + 1 }, (_, i) => Math.exp(-(((i * step) / by) ** 2) / 2)),
      all = g[0] + 2 * g.slice(1).reduce((a, b) => a + b, 0);
    let a = m;
    for (const across of [true, false]) {
      const o = new Float32Array(a.length);
      for (let i = 0; i < ny; i++)
        for (let j = 0; j < nz; j++) {
          let v = 0;
          for (let k = -r; k <= r; k++)
            v += g[Math.abs(k)] * (across ? a[i * nz + clamp(j + k, 0, nz - 1)] : a[clamp(i + k, 0, ny - 1) * nz + j]);
          o[i * nz + j] = v / all;
        }
      a = o;
    }
    return a;
  };
  const [D, W, H] = [smooth(maps[0], blur), smooth(maps[1], blur * 1.6), smooth(maps[2], blur * 1.6)],
    at = [0, 0, 0];
  return (x, y, z) => {
    const a = clamp((y - y0) / step, 1, ny - 2),
      b = clamp((z - z0) / step, 1, nz - 2),
      i = Math.round(a),
      j = Math.round(b),
      f = a - i,
      g = b - j,
      p = [(0.5 - f) ** 2 / 2, 0.75 - f * f, (0.5 + f) ** 2 / 2],
      q = [(0.5 - g) ** 2 / 2, 0.75 - g * g, (0.5 + g) ** 2 / 2];
    at[0] = at[1] = at[2] = 0;
    for (let k = 0; k < 3; k++)
      for (let l = 0; l < 3; l++) {
        const c = clamp(i + k - 1, 0, ny - 1) * nz + clamp(j + l - 1, 0, nz - 1),
          v = p[k] * q[l];
        at[0] += D[c] * v;
        at[1] += W[c] * v;
        at[2] += H[c] * v;
      }
    return box(Math.abs(x) / at[1], Math.max(0, 1 + at[0] / at[2]), 0, at[1], at[2], 1);
  };
}
/** The skin over `tubes`. `cell`: how fine, `melt`: how wide the joints flow out (m), `flat`: how softly the side view of the tubes in the middle plane is smoothed. `keep`: (x, y, z) => distance to what must stay clear, such as the path of a moving part; it is cut out with a clean edge. The same frame is only worked out once. */
export function mould(key, tubes, hue, cell = 0.009, melt = 0.014, flat = 0, keep = null) {
  let g = kept.get(key);
  if (!g) {
    const parts = tubes.map(pieces),
      lo = V(9, 9, 9),
      hi = V(-9, -9, -9);
    for (const q of parts.flat()) {
      const m = V(q[17], q[18], q[19]);
      lo.min(m.clone().subScalar(q[20]));
      hi.max(m.addScalar(q[20]));
    }
    lo.subScalar(cell * 2 + melt / 3);
    hi.addScalar(cell * 2 + melt / 3);
    const level = (p) => flat && p.every((q) => Math.abs(q[0]) < 1e-6 && Math.abs(q[3]) < 1e-6),
      plane = parts.filter(level),
      rest = parts.filter((p) => !level(p)),
      front = plane.length ? sheet(plane, flat) : null;
    const field = (x, y, z) => {
      let d = front ? Math.min(0.2, front(x, y, z)) : 0.2;
      for (const p of rest) {
        let e = 0.2;
        for (const q of p) {
          const X = x - q[17],
            Y = y - q[18],
            Z = z - q[19],
            R = q[20] + melt + 0.01;
          if (X * X + Y * Y + Z * Z <= R * R) e = Math.min(e, far(q, x, y, z));
        }
        if (e < 0.2) d = soft(d, e, melt);
      }
      return keep && d < 0.012 ? -soft(-d, keep(x, y, z), 0.0025) : d;
    };
    const N = [0, 1, 2].map((i) => Math.ceil((hi.getComponent(i) - lo.getComponent(i)) / cell) + 1),
      [nx, ny, nz] = N,
      at = (i, j, k) => (i * ny + j) * nz + k,
      F = new Float32Array(nx * ny * nz),
      id = new Int32Array(nx * ny * nz).fill(-1),
      pos = [],
      nor = [],
      tri = [];
    for (let I = 0; I < nx; I += 4)
      for (let J = 0; J < ny; J += 4)
        for (let K = 0; K < nz; K += 4) {
          // four by four by four at a time: where the middle is well away from any skin, so is the rest
          const far = field(lo.x + (I + 1.5) * cell, lo.y + (J + 1.5) * cell, lo.z + (K + 1.5) * cell),
            clear = Math.abs(far) > cell * 2.6 * 2.2;
          for (let i = I; i < Math.min(nx, I + 4); i++)
            for (let j = J; j < Math.min(ny, J + 4); j++)
              for (let k = K; k < Math.min(nz, K + 4); k++)
                F[at(i, j, k)] = clear ? far : field(lo.x + i * cell, lo.y + j * cell, lo.z + k * cell);
        }
    const E = [];
    for (let a = 0; a < 8; a++) for (const b of [1, 2, 4]) if (!(a & b)) E.push([a, a | b]);
    const C = (n) => [n & 1, (n >> 1) & 1, (n >> 2) & 1];
    for (let i = 0; i < nx - 1; i++)
      for (let j = 0; j < ny - 1; j++)
        for (let k = 0; k < nz - 1; k++) {
          // one corner of the skin in every cell it passes through
          let x = 0,
            y = 0,
            z = 0,
            n = 0;
          for (const [a, b] of E) {
            const A = C(a),
              B = C(b),
              f = F[at(i + A[0], j + A[1], k + A[2])],
              h = F[at(i + B[0], j + B[1], k + B[2])];
            if (f < 0 === h < 0) continue;
            const t = f / (f - h);
            x += A[0] + (B[0] - A[0]) * t;
            y += A[1] + (B[1] - A[1]) * t;
            z += A[2] + (B[2] - A[2]) * t;
            n++;
          }
          if (!n) continue;
          let p = [lo.x + (i + x / n) * cell, lo.y + (j + y / n) * cell, lo.z + (k + z / n) * cell],
            G;
          const e = 0.0015;
          for (let pass = 0; pass < 2; pass++) {
            const d = field(...p);
            G = [
              field(p[0] + e, p[1], p[2]) - field(p[0] - e, p[1], p[2]),
              field(p[0], p[1] + e, p[2]) - field(p[0], p[1] - e, p[2]),
              field(p[0], p[1], p[2] + e) - field(p[0], p[1], p[2] - e),
            ];
            const l = Math.hypot(...G) || 1;
            G = G.map((v) => v / l);
            if (!pass) p = p.map((v, q) => v - G[q] * clamp(d, -cell / 2, cell / 2));
          }
          id[at(i, j, k)] = pos.length / 3;
          pos.push(...p);
          nor.push(...G);
        }
    const quad = (a, b, c, d, turn) => {
      if (Math.min(a, b, c, d) < 0) return;
      turn ? tri.push(a, c, b, a, d, c) : tri.push(a, b, c, a, c, d);
    };
    for (let i = 1; i < nx - 1; i++)
      for (let j = 1; j < ny - 1; j++)
        for (let k = 1; k < nz - 1; k++) {
          const f = F[at(i, j, k)] < 0;
          if (f !== F[at(i + 1, j, k)] < 0)
            quad(id[at(i, j - 1, k - 1)], id[at(i, j, k - 1)], id[at(i, j, k)], id[at(i, j - 1, k)], !f);
          if (f !== F[at(i, j + 1, k)] < 0)
            quad(id[at(i - 1, j, k - 1)], id[at(i - 1, j, k)], id[at(i, j, k)], id[at(i, j, k - 1)], !f);
          if (f !== F[at(i, j, k + 1)] < 0)
            quad(id[at(i - 1, j - 1, k)], id[at(i, j - 1, k)], id[at(i, j, k)], id[at(i - 1, j, k)], !f);
        }
    g = {
      position: new THREE.Float32BufferAttribute(pos, 3),
      normal: new THREE.Float32BufferAttribute(nor, 3),
      index: new THREE.Uint32BufferAttribute(tri, 1),
      field,
    };
    kept.set(key, g);
  }
  const out = new THREE.BufferGeometry(),
    c = new THREE.Color(hue),
    n = g.position.count,
    col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    col[i * 3] = c.r;
    col[i * 3 + 1] = c.g;
    col[i * 3 + 2] = c.b;
  }
  out.setAttribute('position', g.position);
  out.setAttribute('normal', g.normal);
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  out.setIndex(g.index);
  out.userData.field = g.field;
  return out;
}
