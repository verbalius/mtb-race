// Heads: a skull with brow, nose, cheeks, lips and jaw worked into one surface, hair that follows it, and a proper cap.
import * as THREE from 'three';
import { clamp, lerp, noise, smooth } from './track.js';
import { round } from './surface.js';

/** hair that goes with the skin: dark on dark */
const hairOf = (skin, who) => {
  const l = new THREE.Color(skin).getHSL({}).l,
    i = Math.floor(Math.abs(who) * 7.3) % HAIR.length;
  return l < 0.22 ? ['#17181a', '#2a1d18'][i % 2] : HAIR[i];
};
export const HAIR = ['#2a1d18', '#4a3022', '#8a6236', '#c79a5a', '#17181a', '#8f3f22', '#77736e'];
// [height, half width, half depth, how far forward its middle is]
const SKULL = [
  [-0.125, 0.0, 0.0, 0.046],
  [-0.121, 0.026, 0.028, 0.047],
  [-0.108, 0.043, 0.049, 0.043],
  [-0.088, 0.057, 0.064, 0.033],
  [-0.062, 0.068, 0.077, 0.021],
  [-0.032, 0.0755, 0.088, 0.009],
  [0, 0.0815, 0.095, 0.002],
  [0.024, 0.085, 0.1, 0.0],
  [0.05, 0.087, 0.1015, -0.004],
  [0.077, 0.08, 0.093, -0.007],
  [0.098, 0.062, 0.073, -0.009],
  [0.111, 0.034, 0.04, -0.01],
  [0.115, 0, 0, -0.01],
];
const bump = (x, w) => Math.exp(-(x * x) / (w * w));
/** a point on the skull at height y, `a` round from the face */
function at(y, a) {
  let i = 0;
  while (i < SKULL.length - 2 && SKULL[i + 1][0] < y) i++;
  const A = SKULL[i],
    B = SKULL[i + 1],
    t = clamp((y - A[0]) / (B[0] - A[0]), 0, 1),
    q = i === 0 || i >= SKULL.length - 3 ? Math.sqrt(i === 0 ? t : 1 - (1 - t)) : t,
    w = lerp(A[1], B[1], i === 0 ? q : t),
    d = lerp(A[2], B[2], i === 0 ? q : t),
    z = lerp(A[3], B[3], t);
  return new THREE.Vector3(Math.sin(a) * w, y, z + Math.cos(a) * d);
}
const mesh = (rows, cols, P, hue, k = 0.35) => {
  const pos = [],
    col = [],
    g = new THREE.BufferGeometry(),
    v = Array.from({ length: rows + 1 }, (_, j) => Array.from({ length: cols + 1 }, (_, i) => P(i / cols, j / rows))),
    c = new THREE.Color();
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < cols; i++)
      for (const [a, b] of [
        [i, j],
        [i + 1, j],
        [i + 1, j + 1],
        [i, j],
        [i + 1, j + 1],
        [i, j + 1],
      ]) {
        const p = v[b][a];
        pos.push(p.x, p.y, p.z);
        hue(p, a / cols, b / rows, c);
        col.push(c.r, c.g, c.b);
      }
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return round(g, k);
};
const ball = (r, x, y, z, hue, sx = 1, sy = 1, sz = 1) =>
  mesh(
    8,
    12,
    (u, v) => {
      const a = u * Math.PI * 2,
        b = (v - 0.5) * Math.PI;
      return new THREE.Vector3(
        x + Math.sin(a) * Math.cos(b) * r * sx,
        y + Math.sin(b) * r * sy,
        z + Math.cos(a) * Math.cos(b) * r * sz,
      );
    },
    (p, u, v, c) => c.set(hue),
  );

/** who: any number, so the same person always has the same face */
export function face(skin, who = 0, { hair = hairOf(skin, who), woman = false } = {}) {
  const S = new THREE.Color(skin),
    H = new THREE.Color(hair),
    blood = S.clone().lerp(new THREE.Color('#b5402f'), 0.3),
    lip = S.clone().lerp(new THREE.Color('#8f3a35'), 0.5),
    shade = S.clone().multiplyScalar(0.6),
    r = (n) => {
      const x = Math.sin(who * 91.7 + n * 37.1) * 4375.85;
      return x - Math.floor(x);
    },
    beard = !woman && r(1) < 0.45 ? 0.1 + r(2) * 0.28 : 0,
    nose = (0.9 + r(3) * 0.3) * (woman ? 0.82 : 1),
    jaw = 0.94 + r(4) * 0.12 - (woman ? 0.09 : 0),
    eyes = ['#3f5f78', '#4d3424', '#59673f', '#2f2620'][Math.floor(r(5) * 4)];
  const cols = 64,
    rows = 52,
    P = (u, v) => {
      const a = (u - 0.5) * Math.PI * 2,
        b = (v - 0.5) * Math.PI,
        y = -0.005 + 0.12 * Math.sin(b) * (1 - 0.12 * Math.cos(b) ** 6),
        p = at(y, a),
        f = Math.max(0, Math.cos(a)),
        x = p.x;
      if (y < -0.03) p.x *= lerp(1, jaw, smooth((-0.03 - y) / 0.05));
      if (f <= 0) return p;
      const down = clamp((0.022 - y) / 0.05, 0, 1),
        tip = smooth((y + 0.037) / 0.012) * smooth((0.03 - y) / 0.03);
      p.z +=
        f *
        (nose * 0.0245 * tip * lerp(0.35, 1, down) * bump(x, 0.0095 + 0.006 * down) +
          0.004 * bump(Math.abs(x) - 0.013, 0.006) * bump(y + 0.026, 0.008) - // bridge, tip, nostrils
          0.0125 * bump(Math.abs(x) - 0.033, 0.017) * bump(y - 0.007, 0.0125) +
          0.0055 * bump(Math.abs(x) - 0.03, 0.025) * bump(y - 0.026, 0.008) + // eye sockets under the brow
          0.005 * bump(Math.abs(x) - 0.046, 0.018) * bump(y + 0.018, 0.016) -
          0.004 * bump(Math.abs(x) - 0.05, 0.014) * bump(y + 0.055, 0.02) + // cheekbones, hollow cheeks
          0.0065 * bump(x, 0.024) * (bump(y + 0.0535, 0.0055) + 1.1 * bump(y + 0.0655, 0.006)) -
          0.0035 * bump(x, 0.024) * bump(y + 0.0592, 0.0028) -
          0.003 * bump(y + 0.079, 0.007) * bump(x, 0.03) +
          0.0055 * bump(x, 0.024) * bump(y + 0.098, 0.013)); // lips, the crease below them, chin
      return p;
    };
  const tint = (p, u, v, c) => {
    const a = (u - 0.5) * Math.PI * 2,
      f = Math.max(0, Math.cos(a)),
      x = Math.abs(p.x),
      y = p.y;
    c.copy(S).multiplyScalar(1 + 0.05 * noise(p.x * 60, y * 60 + who));
    if (f > 0.1) {
      c.lerp(
        blood,
        0.5 * bump(x - 0.045, 0.02) * bump(y + 0.022, 0.02) + 0.45 * bump(x, 0.014) * bump(y + 0.022, 0.014),
      );
      c.lerp(shade, 0.5 * bump(x - 0.033, 0.016) * bump(y - 0.002, 0.011));
      c.lerp(lip, clamp(1.25 * smooth((0.026 - x) / 0.008) * bump(y + 0.0595, 0.0072), 0, 0.75));
      c.lerp(
        H,
        0.85 *
          smooth((x - 0.011) / 0.005) *
          smooth((0.052 - x) / 0.008) *
          bump(y - 0.0235 - (x - 0.03) * 0.06 + bump(x - 0.034, 0.012) * -0.002, 0.0048),
      );
    }
    if (beard && y < -0.03 && true)
      c.lerp(
        H,
        beard *
          (f > 0.3 ? 1 - 0.95 * smooth((0.03 - x) / 0.008) * bump(y + 0.06, 0.0105) : 1) *
          (0.45 + 0.55 * smooth((-0.034 - y) / 0.03)) *
          smooth((-0.026 - y) / 0.02) *
          smooth((Math.cos(a) + 0.25) / 0.3),
      );
  };
  const parts = [mesh(rows, cols, P, tint, 0.2)];
  for (const q of [-1, 1]) {
    parts.push(
      ball(0.0118, q * 0.0325, 0.0065, 0.0755, '#efeae2'),
      ball(0.0062, q * 0.0325, 0.0062, 0.0828, eyes, 1, 1, 0.75),
      ball(0.0032, q * 0.0325, 0.0062, 0.0868, '#101010', 1, 1, 0.5),
      ball(0.0132, q * 0.0325, 0.0092, 0.0742, shade.clone().lerp(S, 0.55), 1.05, 0.92, 0.98),
    ); // eyeball, iris, pupil and the lid over it
    parts.push(
      mesh(
        8,
        14,
        (u, v) => {
          const a = u * Math.PI * 2,
            b = v * Math.PI,
            s = Math.sin(b),
            rim = 1 + 0.16 * Math.cos(a * 2);
          return new THREE.Vector3(
            q * (0.0815 + Math.cos(b) * 0.0045 + 0.012 * s * Math.max(0, -Math.sin(a + 0.5)) * 0.8),
            -0.004 + Math.cos(a) * 0.027 * s * rim,
            -0.004 + Math.sin(a) * 0.0155 * s,
          );
        },
        (p, u, v, c) => c.copy(S).lerp(blood, 0.35 + 0.3 * bump(v - 0.5, 0.2)),
        0.2,
      ),
    ); // ears
  }
  return parts;
}
/** a shell over the skull above a line that runs from `front` over the brow to `back` at the nape */
const shell = (front, back, out, hue, cols = 48, rows = 16, k = 0.3) =>
  mesh(
    rows,
    cols,
    (u, v) => {
      const a = (u - 0.5) * Math.PI * 2,
        line = typeof front === 'function' ? front(a) : lerp(back, front, smooth((Math.cos(a) + 1) / 2)),
        y = line + (0.1149 - line) * Math.sin((v * Math.PI) / 2),
        p = at(y, a),
        o = out(a, v, p),
        c = new THREE.Vector3(p.x, (y - 0.02) * 0.9, p.z + 0.004);
      return c.lengthSq() ? p.addScaledVector(c.normalize(), o) : p;
    },
    hue,
    k,
  );
/** a ponytail: tied at the origin and hanging straight down from it, so it can be turned to lie along the back */
export function ponytail(who = 0, skin = '#e0a47e') {
  const H = new THREE.Color(hairOf(skin, who)),
    long = 0.19 + ((who * 7.3) % 1) * 0.08;
  return mesh(
    14,
    12,
    (u, v) => {
      const a = u * Math.PI * 2,
        w = v < 0.12 ? lerp(0.01, 0.014, v / 0.12) : 0.026 * Math.sin(Math.PI * (0.22 + 0.74 * v)) + 0.002; // tied, full, then to a point
      return new THREE.Vector3(Math.cos(a) * w, -long * v, -Math.sin(a) * w * 0.8 - 0.012 * Math.sin(v * Math.PI));
    },
    (p, u, v, c) => (v < 0.1 ? c.set('#20262a') : c.copy(H).multiplyScalar(0.8 + 0.35 * noise(u * 14 + who, v * 2))),
    0.4,
  );
}
/** about two men in five wear one: trimmed, drooping past the mouth, or waxed up at the ends. Null for the rest */
export function moustache(who = 0, skin = '#e0a47e') {
  const r = (n) => {
    const x = Math.sin(who * 57.3 + n * 21.7) * 2718.28;
    return x - Math.floor(x);
  };
  if (r(1) > 0.4) return null;
  const H = new THREE.Color(hairOf(skin, who)).multiplyScalar(0.85),
    style = Math.floor(r(2) * 3),
    wide = [0.026, 0.031, 0.036][style],
    end = [-0.004, -0.022, 0.009][style];
  return mesh(
    26,
    10,
    (u, v) => {
      const a = u * Math.PI * 2,
        s = v * 2 - 1,
        q = Math.abs(s),
        x = s * wide,
        thick = 0.0062 * Math.sqrt(Math.max(0, 1 - q ** 3)) * (0.75 + 0.25 * smooth(q / 0.25)), // parted under the nose
        y = -0.0465 - 0.003 * q + end * smooth((q - 0.45) / 0.55),
        p = at(y, Math.asin(clamp(x / 0.085, -1, 1)));
      return new THREE.Vector3(x, y + Math.sin(a) * thick, p.z + 0.0055 + Math.cos(a) * thick * 0.75);
    },
    (p, u, v, c) => c.copy(H).multiplyScalar(0.8 + 0.4 * noise(p.x * 900 + who, p.y * 160)),
    0.3,
  );
}
export function hairOn(who = 0, under = false, skin = '#e0a47e', tied = false) {
  // `under`: what shows below a cap
  const H = new THREE.Color(hairOf(skin, who)),
    long = !tied && (who * 13.7) % 1 > 0.62, // tied: pulled back into a ponytail
    line = (a) => {
      const c = Math.cos(a),
        s = Math.abs(Math.sin(a));
      return c > 0.35
        ? lerp(0.03, 0.068, smooth((c - 0.35) / 0.3))
        : c > -0.2
          ? lerp(0.012, -0.022 + 0.034 * bump(s - 1, 0.0001), 0.6)
          : lerp(-0.045, long ? -0.12 : -0.062, smooth((-c - 0.2) / 0.6));
    }; // over the ears, down the neck
  const strand = (a, v) => noise(a * 9 + who * 5, v * 2.2),
    g = shell(
      line,
      0,
      (a, v, p) =>
        (under ? 0.0045 : 0.008 + 0.013 * smooth(v * 1.8) * (long ? 1.25 : 1)) *
        (0.8 + 0.35 * strand(a, v)) *
        smooth(v * 9 + 0.35),
      (p, u, v, c) => c.copy(H).multiplyScalar(0.75 + 0.5 * Math.abs(strand((u - 0.5) * 14, v * 2))),
      72,
      18,
      0.5,
    );
  return [g];
}
/** a six-panel cap with a curved peak */
export function cap(hue, trim = '#fff8ea', back = false) {
  const C = new THREE.Color(hue),
    D = C.clone().multiplyScalar(0.6),
    T = new THREE.Color(trim),
    flip = back ? Math.PI : 0;
  const crown = shell(
    (a) => lerp(0.006, 0.043, smooth((Math.cos(a) + 1) / 2)),
    0,
    (a, v) =>
      0.006 + 0.0105 * smooth(v * 2.2) * (0.7 + 0.5 * Math.cos(a)) + 0.0016 * Math.abs(Math.cos((a + flip) * 3)),
    (p, u, v, c) => {
      const a = (u - 0.5) * 6;
      c.copy(Math.abs(a - Math.round(a)) < 0.045 && v > 0.12 ? D : v < 0.1 ? D : C);
      if (Math.hypot(p.x * 1.0, (p.y - 0.083) * 1.15) < 0.02 && p.z > 0) c.copy(T);
    },
    96,
    34,
    0.35,
  );
  const peak = [1, -1].map((q) =>
    mesh(
      8,
      26,
      (u, v) => {
        const s = (u - 0.5) * 2,
          a = s * 1.12,
          e = Math.sqrt(1 - Math.min(0.999, Math.abs(s)) ** 2.6),
          p = at(0.041, a),
          out = 0.074 * e * v;
        const x = p.x * 1.085,
          z = p.z * 1.09 + out;
        return new THREE.Vector3(x, 0.0445 - 0.021 * s * s - 0.012 * v * v * e + q * 0.0022, z);
      },
      (p, u, v, c) => c.copy(q > 0 ? C : D).multiplyScalar(Math.abs(v - 0.82) < 0.03 ? 0.75 : 1),
      0.3,
    ),
  );
  const under = peak[1],
    a = under.attributes,
    n = a.position.count;
  for (const k of Object.keys(a)) {
    const d = a[k],
      b = d.array;
    for (let i = 0; i < n; i += 3)
      for (let j = 0; j < 3; j++) {
        const t = b[i * 3 + 3 + j];
        b[i * 3 + 3 + j] = b[i * 3 + 6 + j];
        b[i * 3 + 6 + j] = t;
      }
    if (k === 'normal') for (let i = 0; i < b.length; i++) b[i] *= -1;
  }
  return [crown, ...peak, ball(0.006, 0, 0.1375, -0.004, '#' + D.getHexString(), 1, 0.6, 1)];
}
