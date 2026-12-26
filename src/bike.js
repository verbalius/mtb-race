import { mould } from './mould.js';
import * as THREE from 'three';
import { Swarm } from './swarm.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { clamp, lerp, noise, smooth } from './track.js';
import { smoothPaint as paint } from './world.js';
import { cornering, knocked, nosing, TIMES, fallTime, mendTime } from './physics.js';
import { Ragdoll, LooseBike, setBody } from './ragdoll.js';
import { DEFAULT, BUILDS, makeSetup, GEO } from './setup.js';
import { BANNER } from './courses.js';
import { plain, round } from './surface.js';
import { cap as capGeo, face as faceGeo, hairOn, moustache, ponytail } from './people.js';
import { FRAME, gear, hole, link, plate, rotor, sweep, turned, forged, cap } from './parts.js';

const tmp2 = new THREE.Vector3(),
  V = (x, y, z) => new THREE.Vector3(x, y, z),
  UP = V(0, 1, 0),
  tmp = V(0, 0, 0);
const unit = new THREE.BoxGeometry(1, 1, 1),
  rod = new THREE.CylinderGeometry(0.51, 0.51, 1, 16),
  mats = new Map();
const mat = (c) => {
  if (!mats.has(c)) mats.set(c, plain({ kit: true, vertexColors: false, color: c }));
  return mats.get(c);
};
/** as place(), but its +z side is kept turned towards `front`: muscles stay on the side of the bone they belong to */
const PX = new THREE.Vector3(),
  PY = new THREE.Vector3(),
  PZ = new THREE.Vector3(),
  PM = new THREE.Matrix4();
const placeBy = (m, a, b, front) => {
  PY.copy(b).sub(a);
  const l = PY.length() || 0.001;
  m.position.copy(a).addScaledVector(PY, 0.5);
  PY.divideScalar(l);
  PZ.copy(front).addScaledVector(PY, -front.dot(PY)).normalize();
  PX.crossVectors(PY, PZ);
  m.quaternion.setFromRotationMatrix(PM.makeBasis(PX, PY, PZ));
  m.scale.y = l;
};
const place = (m, a, b) => {
  tmp.copy(b).sub(a);
  const l = tmp.length() || 0.001;
  m.position.copy(a).addScaledVector(tmp, 0.5);
  m.quaternion.setFromUnitVectors(UP, tmp.divideScalar(l));
  m.scale.y = l;
};
const tube = (a, b, w, c) => {
  const m = new THREE.Mesh(rod);
  m.scale.set(w, 1, w);
  place(m, a, b);
  m.updateMatrix();
  return paint(rod.clone().applyMatrix4(m.matrix), c);
};
/** two-bone IK: returns the joint between a and c */
const joint = (a, c, l1, l2, pole, out) => {
  const d = clamp(tmp.copy(c).sub(a).length(), 0.05, l1 + l2 - 0.005),
    x = (d * d + l1 * l1 - l2 * l2) / (2 * d),
    h = Math.sqrt(Math.max(0, l1 * l1 - x * x));
  tmp.normalize();
  const dot = pole.dot(tmp);
  out.copy(pole).addScaledVector(tmp, -dot).normalize().multiplyScalar(h).addScaledVector(tmp, x).add(a);
  return out;
};

/** One closed skin around a stack of rings [height, half width, half depth, colour of the band above it]. Neighbouring bands share their edge, so colours meet
 *  in a clean line instead of one solid poking through another. `e` < 1 squares the outline off; the result is one unit long, centred, for place(). */
function loft(rings, L = 1, n = 8, e = 1) {
  n *= 2;
  e = 1 - (1 - e) * 0.75;
  const pos = [],
    col = [],
    c = new THREE.Color(),
    pt = ([y, rx, rz, , oz = 0], j) => {
      const a = ((j + 0.5) / n) * Math.PI * 2,
        u = Math.cos(a),
        w = Math.sin(a);
      return [
        Math.sign(u) * Math.abs(u) ** e * rx,
        y / L - (L === 1 ? 0 : 0.5),
        Math.sign(w) * Math.abs(w) ** e * rz + oz,
      ];
    };
  for (let i = 0; i < rings.length - 1; i++) {
    const A = rings[i],
      B = rings[i + 1];
    c.set(A[3]);
    for (let j = 0; j < n; j++)
      for (const [q, k] of [
        [A, j],
        [B, j],
        [B, j + 1],
        [A, j],
        [B, j + 1],
        [A, j + 1],
      ]) {
        pos.push(...pt(q, k));
        col.push(c.r, c.g, c.b);
      }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return round(g, 0.45);
}
const N = 0,
  ring = (y, w, c, d = w, o = 0) => [y, w, d, c, o];
const blend = (a, b, t) => '#' + new THREE.Color(a).lerp(new THREE.Color(b), t).getHexString();
const LIMB = {
  // real lengths in metres; both ends are domed so joints stay closed however far they bend
  upper: (sleeve, trim, skin) =>
    loft(
      [
        ring(-0.052, N, sleeve),
        ring(-0.036, 0.04, sleeve),
        ring(0, 0.059, sleeve, 0.061),
        ring(0.05, 0.06, sleeve, 0.062),
        ring(0.12, 0.053, sleeve, 0.057, -0.002),
        ring(0.18, 0.05, trim, 0.055, -0.003),
        ring(0.198, 0.05, trim, 0.055, -0.003),
        ring(0.199, 0.041, skin, 0.048, -0.003),
        ring(0.24, 0.038, skin, 0.044, -0.002),
        ring(0.285, 0.036, skin, 0.036),
        ring(0.31, 0.036, skin, 0.034, 0.002),
        ring(0.33, 0.027, skin, 0.027, 0.002),
        ring(0.345, N, skin),
      ],
      0.32,
    ),
  lower: (skin, cuff, glove) =>
    loft(
      [
        ring(-0.038, N, skin),
        ring(-0.033, 0.018, skin),
        ring(-0.02, 0.032, skin),
        ring(0, 0.039, skin, 0.036),
        ring(0.035, 0.043, skin, 0.039, -0.003),
        ring(0.08, 0.042, skin, 0.037, -0.004),
        ring(0.13, 0.036, skin, 0.033, -0.002),
        ring(0.19, 0.031, skin, 0.026),
        ring(0.262, 0.029, cuff, 0.023),
        ring(0.263, 0.032, cuff),
        ring(0.29, 0.033, glove),
        ring(0.32, 0.03, glove),
        ring(0.335, N, glove),
      ],
      0.32,
    ),
  thigh: (short, trim, skin, bare) =>
    loft(
      [
        ring(-0.08, N, short),
        ring(-0.055, 0.06, short),
        ring(0, 0.087, short, 0.092),
        ring(0.08, 0.086, short, 0.092, 0.004),
        ring(0.17, 0.08, short, 0.085, 0.007),
        ring(0.26, 0.07, short, 0.073, 0.006),
        ring(0.325, 0.062, trim, 0.063, 0.004),
        ring(0.345, 0.061, trim, 0.062, 0.003),
        ring(0.346, bare ? 0.055 : 0.061, skin, bare ? 0.056 : 0.062, 0.003),
        ring(0.385, 0.054, skin, 0.05, 0.002),
        ring(0.42, 0.049, skin, 0.047, 0.004),
        ring(0.45, 0.048, skin, 0.047, 0.006),
        ring(0.475, 0.038, skin, 0.038, 0.005),
        ring(0.495, N, skin),
      ],
      0.46,
    ),
  shin: (skin, sock, stripe, bare) =>
    loft(
      [
        ring(-0.052, N, skin),
        ring(-0.045, 0.025, skin),
        ring(-0.027, 0.044, skin),
        ring(0, 0.05, skin, 0.05, 0.004),
        ring(0.03, 0.045, skin, 0.046, 0.002),
        ring(0.07, 0.047, skin, 0.052, -0.008),
        ring(0.12, 0.051, skin, 0.058, -0.014),
        ring(0.165, 0.05, skin, 0.055, -0.014),
        ring(0.21, 0.044, skin, 0.048, -0.01),
        ring(0.245, bare ? 0.039 : 0.046, sock, bare ? 0.042 : 0.047, -0.006),
        ring(0.246, bare ? 0.0412 : 0.046, sock, bare ? 0.0442 : 0.047, -0.006),
        ring(0.27, 0.039, stripe, 0.04, -0.004),
        ring(0.33, 0.039, sock),
        ring(0.4, 0.034, sock),
        ring(0.46, 0.034, sock),
        ring(0.475, N, sock),
      ],
      0.46,
    ),
};
// Gravity kit hangs off the body instead of hugging it.
const LOOSE = {
  upper: (c, trim) =>
    loft(
      [
        ring(-0.052, N, c),
        ring(-0.036, 0.046, c),
        ring(0, 0.065, c),
        ring(0.09, 0.067, c),
        ring(0.19, 0.062, trim),
        ring(0.215, 0.061, c),
        ring(0.27, 0.057, c),
        ring(0.31, 0.053, c),
        ring(0.33, 0.04, c),
        ring(0.345, N, c),
      ],
      0.32,
    ),
  sleeve: (c, trim, glove) =>
    loft(
      [
        ring(-0.038, N, c),
        ring(-0.033, 0.026, c),
        ring(-0.02, 0.045, c),
        ring(0, 0.053, c),
        ring(0.07, 0.051, c),
        ring(0.17, 0.043, c),
        ring(0.24, 0.037, trim),
        ring(0.268, 0.035, trim),
        ring(0.269, 0.032, glove),
        ring(0.32, 0.03, glove),
        ring(0.335, N, glove),
      ],
      0.32,
    ),
  half: (c, trim, skin, glove) =>
    loft(
      [
        ring(-0.038, N, c),
        ring(-0.033, 0.026, c),
        ring(-0.02, 0.045, c),
        ring(0, 0.053, c),
        ring(0.05, 0.054, trim),
        ring(0.066, 0.054, trim),
        ring(0.067, 0.041, skin),
        ring(0.16, 0.036, skin),
        ring(0.262, 0.027, glove),
        ring(0.263, 0.032, glove),
        ring(0.32, 0.03, glove),
        ring(0.335, N, glove),
      ],
      0.32,
    ),
  trouser: (c) =>
    loft(
      [
        ring(-0.08, N, c),
        ring(-0.055, 0.066, c),
        ring(0, 0.095, c),
        ring(0.12, 0.092, c),
        ring(0.26, 0.081, c),
        ring(0.36, 0.074, c),
        ring(0.445, 0.066, c),
        ring(0.475, 0.05, c),
        ring(0.495, N, c),
      ],
      0.46,
    ),
  leg: (c, trim, sock) =>
    loft(
      [
        ring(-0.052, N, c),
        ring(-0.045, 0.036, c),
        ring(-0.027, 0.057, c),
        ring(0, 0.065, trim),
        ring(0.05, 0.064, c),
        ring(0.13, 0.062, c),
        ring(0.2, 0.056, c),
        ring(0.28, 0.048, c),
        ring(0.35, 0.043, trim),
        ring(0.375, 0.042, trim),
        ring(0.376, 0.035, sock),
        ring(0.46, 0.034, sock),
        ring(0.475, N, sock),
      ],
      0.46,
    ),
  baggy: (c, trim, pad) =>
    loft(
      [
        ring(-0.08, N, c),
        ring(-0.055, 0.067, c),
        ring(0, 0.097, c),
        ring(0.12, 0.095, c),
        ring(0.26, 0.087, c),
        ring(0.375, 0.085, trim),
        ring(0.392, 0.085, trim),
        ring(0.393, 0.06, pad),
        ring(0.445, 0.06, pad),
        ring(0.475, 0.046, pad),
        ring(0.495, N, pad),
      ],
      0.46,
    ),
  pad: (pad, skin, sock) =>
    loft(
      [
        ring(-0.052, N, pad),
        ring(-0.045, 0.033, pad),
        ring(-0.027, 0.054, pad),
        ring(0, 0.064, '#3a4347'),
        ring(0.06, 0.06, pad),
        ring(0.105, 0.055, pad),
        ring(0.106, 0.05, skin),
        ring(0.15, 0.053, skin),
        ring(0.2, 0.049, skin),
        ring(0.255, 0.042, sock),
        ring(0.256, 0.0445, sock),
        ring(0.33, 0.039, sock),
        ring(0.4, 0.034, sock),
        ring(0.46, 0.034, sock),
        ring(0.475, N, sock),
      ],
      0.46,
    ),
};
/** A full-face helmet: one shell shaped from rings, with the eye opening left out of the grid so its edges are clean,
 *  a smooth chin bar that juts forward, a few plain vents, a simple upswept peak, and goggles whose strap runs round the outside. */
const FACE = [
  // rings from the neck up: [height at the front, height at the sides and back, half width, reach forward, reach back, how pointed the front is]
  [-0.138, -0.113, 0.1, 0.134, 0.107, 0.018],
  [-0.127, -0.099, 0.116, 0.158, 0.125, 0.028],
  [-0.1, -0.075, 0.126, 0.17, 0.138, 0.034],
  [-0.068, -0.045, 0.131, 0.165, 0.147, 0.032],
  [-0.044, -0.02, 0.132, 0.153, 0.152, 0.024],
  [-0.008, 0.006, 0.134, 0.143, 0.154, 0.004],
  [0.028, 0.03, 0.135, 0.141, 0.155, 0],
  [0.064, 0.054, 0.134, 0.138, 0.154, 0],
  [0.092, 0.082, 0.13, 0.13, 0.149, 0],
  [0.118, 0.11, 0.119, 0.117, 0.137, 0],
  [0.142, 0.136, 0.098, 0.096, 0.114, 0],
  [0.16, 0.156, 0.066, 0.064, 0.078, 0],
  [0.169, 0.168, 0.03, 0.03, 0.036, 0],
  [0.171, 0.171, 0, 0, 0, 0],
];
const faceAt = (a, r, k = 1) => {
  const i = clamp(Math.floor(r), 0, FACE.length - 2),
    t = r - i,
    [yf, ys, w, f, b, pt] = FACE[i].map((v, q) => lerp(v, FACE[i + 1][q], t)),
    c = Math.cos(a),
    front = Math.max(0, c);
  return V(
    Math.sin(a) * w * k,
    0.02 + (lerp(ys, yf, smooth(front)) - 0.02) * k,
    -0.012 + (c > 0 ? c * f + pt * front ** 5 : c * b) * k,
  );
};
function fullFace(shell, accent, dh) {
  const pos = [],
    col = [],
    c = new THREE.Color();
  const tri = (p, q, w, hue) => {
      c.set(hue);
      for (const v of [p, q, w]) {
        pos.push(v.x, v.y, v.z);
        col.push(c.r, c.g, c.b);
      }
    },
    quad = (a, b, d, e, hue) => {
      tri(a, b, d, hue);
      tri(a, d, e, hue);
    };
  const n = 48,
    step = (Math.PI * 2) / n,
    A = (i) => i * step,
    rows = FACE.length - 1,
    turn = (i) => Math.abs(((((i + 0.5) / n) * 360 + 180) % 360) - 180);
  const open = (i, j) => j >= 4 && j < 7 && turn(i) < (j === 4 ? 54 : 63);
  const vent = (i, j) => j === 0 && turn(i) > 40; // neck roll
  const deep = blend(shell, '#0d1113', 0.35),
    BANDS = [
      [-0.128, deep],
      [0.034, shell],
      [0.047, accent],
      [9, shell],
    ],
    rise = (v) => v.y - 0.5 * v.z; // panels that sweep up towards the back
  const panel = (P) => {
    // cut along the exact edge between two colours, so the panels meet in straight lines
    for (const [to, hue] of BANDS) {
      const under = [],
        over = [];
      for (let k = 0; k < P.length; k++) {
        const a = P[k],
          b = P[(k + 1) % P.length],
          x = rise(a) - to,
          y = rise(b) - to;
        if (x <= 0) under.push(a);
        if (x >= 0) over.push(a);
        if (x * y < 0) {
          const m = a.clone().lerp(b, x / (x - y));
          under.push(m);
          over.push(m);
        }
      }
      for (let k = 2; k < under.length; k++) tri(under[0], under[k - 1], under[k], hue);
      if (over.length < 3) return;
      P = over;
    }
  };
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < n; i++) {
      const o = [faceAt(A(i), j), faceAt(A(i + 1), j), faceAt(A(i + 1), j + 1), faceAt(A(i), j + 1)],
        q = [
          [i, j],
          [i + 1, j],
          [i + 1, j + 1],
          [i, j + 1],
        ].map(([u, v]) => faceAt(A(u), v, 0.9));
      if (open(i, j)) continue;
      if (vent(i, j)) quad(...o, black);
      else
        for (const t of j === rows - 1
          ? [[0, 1, 2]]
          : [
              [0, 1, 2],
              [0, 2, 3],
            ])
          panel(t.map((v) => o[v]));
      if (j < 8) quad(q[3], q[2], q[1], q[0], black); // lining
      if (j === 0) quad(o[1], o[0], q[0], q[1], black);
      for (const [u, v, a, b] of [
        [i, j - 1, 0, 1],
        [i + 1, j, 1, 2],
        [i, j + 1, 2, 3],
        [i - 1, j, 3, 0],
      ])
        if (v >= 0 && v < rows && open(u, v)) quad(o[b], o[a], q[a], q[b], black); // rubber edge round the opening
    }
  // goggles: a frame that follows the opening, a curved lens in it, and the strap over the shell
  const G = (a, y, r) => V(Math.sin(a) * 0.116 * r, y, -0.012 + Math.cos(a) * 0.137 * r),
    gn = 10,
    ga = (i) => lerp(-1.13, 1.13, i / gn),
    nose = (a) => 0.026 * Math.exp(-((a / 0.2) ** 2)),
    top = (a) => 0.06 - 0.01 * a * a,
    low = (a) => -0.03 + nose(a) + 0.016 * a * a;
  for (let i = 0; i < gn; i++) {
    const a = ga(i),
      b = ga(i + 1),
      R = [
        [(x) => low(x), 0.98, black],
        [(x) => low(x) + 0.001, 1.045, black],
        [(x) => low(x) + 0.013, 1.05, accent],
        [(x) => low(x) + 0.016, 1.02, 0],
        [(x) => (low(x) + top(x)) / 2 + 0.01, 1.045, 1],
        [(x) => top(x) - 0.014, 1.02, black],
        [(x) => top(x) - 0.004, 1.045, black],
        [top, 0.98, black],
      ];
    for (let j = 0; j < R.length - 1; j++) {
      const [y0, r0, h] = R[j],
        [y1, r1] = R[j + 1];
      quad(
        G(a, y0(a), r0),
        G(b, y0(b), r0),
        G(b, y1(b), r1),
        G(a, y1(a), r1),
        h === 0 ? (dh ? '#2f7f95' : '#c96a2c') : h === 1 ? (dh ? '#79ccd6' : '#f0a657') : h,
      );
    }
  }
  for (let i = 0; i < n; i++)
    if (turn(i) > 57) {
      const S = [
          [5, 1.0],
          [5.05, 1.03],
          [5.5, 1.032],
          [6.35, 1.032],
          [6.8, 1.03],
          [6.85, 1.0],
        ],
        hue = [black, black, '#e9e4d4', black, black];
      for (let j = 0; j < 5; j++)
        quad(
          faceAt(A(i), S[j][0], S[j][1]),
          faceAt(A(i + 1), S[j][0], S[j][1]),
          faceAt(A(i + 1), S[j + 1][0], S[j + 1][1]),
          faceAt(A(i), S[j + 1][0], S[j + 1][1]),
          hue[j],
        );
    }
  // openings cut into the shell: four corners, each [degrees from the front, ring], with a lighter lip along the top edge
  const slot = (P) => {
    for (const sd of [1, -1]) {
      const at = (u, v, k) => {
        const f = (q) => lerp(lerp(P[0][q], P[1][q], u), lerp(P[3][q], P[2][q], u), v);
        return faceAt((sd * f(0) * Math.PI) / 180, f(1), k);
      };
      for (let i = 0; i < 8; i++)
        for (let j = 0; j < 4; j++) {
          const q = [
            at(i / 8, j / 4, 1.016),
            at((i + 1) / 8, j / 4, 1.016),
            at((i + 1) / 8, (j + 1) / 4, 1.016),
            at(i / 8, (j + 1) / 4, 1.016),
          ];
          quad(...(sd > 0 ? q : q.reverse()), '#050607');
        }
      for (let i = 0; i < 8; i++) {
        const q = [
          at(i / 8, 0.96, 1.015),
          at((i + 1) / 8, 0.96, 1.015),
          at((i + 1) / 8, 1.14, 1.027),
          at(i / 8, 1.14, 1.027),
        ];
        quad(...(sd > 0 ? q : q.reverse()), blend(shell, '#ffffff', 0.22));
      }
    }
  };
  slot([
    [0, 1.5],
    [15, 1.5],
    [12, 2.5],
    [0, 2.5],
  ]);
  slot([
    [30, 1.6],
    [56, 1.9],
    [58, 2.6],
    [32, 2.7],
  ]);
  slot([
    [16, 9.6],
    [36, 9.2],
    [38, 10.3],
    [17, 10.8],
  ]);
  slot([
    [148, 7.6],
    [170, 7.6],
    [168, 8.6],
    [146, 8.4],
  ]); // mouth, chin bar, crown, back
  // peak: one plain curved piece, wide at the brow and narrower at its tip
  const len = dh ? 0.165 : 0.135,
    lift = dh ? 0.045 : 0.034,
    U = [-1, -0.7, -0.35, 0, 0.35, 0.7, 1],
    Z = [0, 0.25, 0.5, 0.75, 1],
    P = (u, v, d = 0) => {
      const e = Math.abs(u);
      return V(
        u * lerp(0.128, 0.084, v),
        0.126 + v * lift + 0.008 * Math.sin(v * Math.PI) - e * e * lerp(0.05, 0.03, v) - d,
        0.055 + v * len - e ** 3 * 0.03,
      );
    };
  for (let i = 0; i < 6; i++)
    for (let j = 0; j < 4; j++) {
      const a = [P(U[i], Z[j + 1]), P(U[i + 1], Z[j + 1]), P(U[i + 1], Z[j]), P(U[i], Z[j])],
        b = [P(U[i], Z[j + 1], 0.008), P(U[i + 1], Z[j + 1], 0.008), P(U[i + 1], Z[j], 0.008), P(U[i], Z[j], 0.008)];
      quad(...a, shell);
      quad(b[3], b[2], b[1], b[0], black);
      if (j === 3) quad(b[0], b[1], a[1], a[0], accent);
      if (i === 0) quad(b[3], b[0], a[0], a[3], deep);
      if (i === 5) quad(b[1], b[2], a[2], a[1], deep);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  round(g, 0.8);
  const screws = [-1, 1].map((x) =>
    paint(
      new THREE.CylinderGeometry(0.011, 0.011, 0.008, 6).rotateZ(Math.PI / 2).translate(x * 0.13, 0.082, 0.058),
      black,
    ),
  );
  return [g, ...screws];
}
const torsoGeo = (c, trim, low, fade) => {
  // the fade: seven steps from the shorts' colour at the waist to a light shade at the shoulders
  const at = (y) =>
      fade ? (y < 0.27 ? blend(low, c, smooth(y / 0.27)) : blend(c, trim, 0.3 * smooth((y - 0.27) / 0.26))) : c,
    rows = [
      [-0.045, 0.15, 0.118],
      [-0.02, 0.15, 0.118],
      [0.05, 0.144, 0.11],
      [0.1, 0.136, 0.104],
      [0.15, 0.131, 0.101],
      [0.21, 0.137, 0.106],
      [0.3, 0.15, 0.115, 0.003],
      [0.36, 0.16, 0.12, 0.006],
      [0.42, 0.168, 0.121, 0.008],
      [0.48, 0.166, 0.112, 0.006],
      [0.53, 0.15, 0.097, 0.002],
      [0.572, 0.1, 0.078],
    ];
  return loft(
    [
      ...rows.map(([y, w, d, o]) => ring(y, w, at(y + 0.02), d, o)),
      ring(0.592, 0.064, trim, 0.064),
      ring(0.62, 0.056, trim, 0.056),
      ring(0.621, N, trim),
    ],
    0.6,
    12,
    0.7,
  );
};
const hipsGeo = (c) =>
  loft(
    [
      ring(-0.04, N, c),
      ring(-0.03, 0.07, c, 0.06),
      ring(0.01, 0.125, c, 0.1),
      ring(0.07, 0.132, c, 0.102),
      ring(0.14, 0.118, c, 0.088),
      ring(0.17, 0.08, c, 0.06),
      ring(0.171, N, c),
    ],
    0.193,
    12,
    0.75,
  );
/** An XC helmet: ribs running front to back over a dark liner, with real openings between them, and a tail that
 *  tapers and reaches lower. No visor, like most cross-country racers wear. */
function xcHelmet(shell, accent) {
  const pos = [],
    col = [],
    c = new THREE.Color(),
    A = [-1, -0.86, -0.66, -0.52, -0.29, -0.13, 0.13, 0.29, 0.52, 0.66, 0.86, 1],
    B = [0, 0.1, 0.19, 0.3, 0.42, 0.48, 0.62, 0.72, 0.84, 0.93, 1],
    hub = V(0, 0.02, -0.02);
  const tri = (p, q, w, hue, away) => {
      const n = q.clone().sub(p).cross(w.clone().sub(p)),
        m = p.clone().add(q).add(w).divideScalar(3).sub(away);
      if (n.dot(m) < 0) [q, w] = [w, q];
      c.set(hue);
      for (const v of [p, q, w]) {
        pos.push(v.x, v.y, v.z);
        col.push(c.r, c.g, c.b);
      }
    },
    quad = (a, b, d, e, hue, away) => {
      tri(a, b, d, hue, away);
      tri(a, d, e, hue, away);
    };
  const at = (i, j, k = 1) => {
    const b = B[j] * Math.PI,
      back = smooth((B[j] - 0.45) / 0.5),
      w = Math.sin(b) ** 0.62,
      a = A[i] * (1.5 + back * 0.3);
    return V(
      Math.sin(a) * w * lerp(0.118, 0.11, back) * k,
      0.036 + Math.cos(a) * w * 0.113 * k - back * 0.01 + smooth((B[j] - 0.6) / 0.3) * 0.014 * (1 - Math.abs(A[i])),
      -0.01 + Math.cos(b) * (B[j] < 0.5 ? 0.131 : 0.134) * k,
    );
  };
  const open = (i, j) => {
    const q = Math.abs(i - 5);
    return (
      i >= 0 &&
      i < 11 &&
      ((q === 0 && (j === 2 || j === 3 || j === 6 || j === 7 || j === 8)) ||
        (q === 2 && (j === 2 || j === 3 || j === 5 || j === 6 || j === 7)) ||
        (q === 4 && (j === 3 || j === 4 || j === 6 || j === 7)))
    );
  };
  for (let i = 0; i < 11; i++)
    for (let j = 0; j < 10; j++) {
      const o = [at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)],
        n = [at(i, j, 0.86), at(i + 1, j, 0.86), at(i + 1, j + 1, 0.86), at(i, j + 1, 0.86)],
        mid = o[0].clone().add(o[2]).multiplyScalar(0.5);
      quad(...n, black, hub);
      if (open(i, j)) continue;
      const q = Math.abs(i - 5);
      quad(...o, j > 7 && q < 4 ? accent : shell, hub);
      for (const [u, v, a, b] of [
        [i, j - 1, 0, 1],
        [i + 1, j, 1, 2],
        [i, j + 1, 2, 3],
        [i - 1, j, 3, 0],
      ])
        if (open(u, v) || u < 0 || u > 10) quad(o[a], o[b], n[b], n[a], u < 0 || u > 10 ? black : dark, mid); // thickness of the shell round each opening
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return round(g, 0.7);
}
/** Race number, bar plate and down-tube logo, drawn once per bike onto one small texture */
function decals({ number, name, frame, jersey, title, brand = 'LOAM', fork = '#e8e3d5' }) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 512;
  const g = cv.getContext('2d'),
    F = '"Avenir Next Condensed","Arial Narrow","Avenir Next","Segoe UI",sans-serif',
    light = new THREE.Color(frame).getHSL({}).l > 0.75,
    ink = '#1d2729';
  const text = (t, x, y, px, w, c) => {
    g.font = `800 ${px}px ${F}`;
    g.fillStyle = c;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(t, x, y, w);
  };
  g.fillStyle = '#fffaf0';
  g.fillRect(0, 0, 256, 256);
  g.fillStyle = jersey === '#f6f1e4' ? '#3f5a62' : jersey;
  g.fillRect(0, 0, 256, 46);
  g.fillRect(0, 238, 256, 18);
  text(title, 128, 25, 32, 230, '#fffaf0');
  text(String(number), 128, 142, 186, 236, ink);
  g.fillStyle = ink;
  for (const [x, y] of [
    [12, 58],
    [244, 58],
    [12, 226],
    [244, 226],
  ]) {
    g.beginPath();
    g.arc(x, y, 4, 0, 7);
    g.fill();
  }
  g.fillStyle = '#fffaf0';
  g.fillRect(256, 0, 256, 256);
  g.fillStyle = frame === '#f6f1e4' ? '#3f5a62' : frame;
  g.fillRect(256, 0, 256, 40);
  text(String(number), 384, 128, 176, 236, ink);
  text((name || 'LOAM').toUpperCase(), 384, 230, 42, 236, ink);
  text(brand, 256, 330, 150, 500, light ? ink : '#fffaf0');
  text(
    fork === RED ? 'SOCKS' : fork === SPRINGS.kitty ? 'KITTY' : 'LOAM',
    256,
    464,
    88,
    420,
    new THREE.Color(fork).getHSL({}).l > 0.7 ? ink : '#fffaf0',
  );
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return new THREE.MeshStandardMaterial({ map: t, alphaTest: 0.45, roughness: 0.5 });
}
/** a flat label showing part of that texture: [x, y, w, h] in pixels */
const label = (w, h, [x, y, a, b], n = 1) => {
  const g = new THREE.PlaneGeometry(w, h, n, n),
    u = g.attributes.uv;
  for (let i = 0; i < u.count; i++) u.setXY(i, (x + u.getX(i) * a) / 512, 1 - (y + (1 - u.getY(i)) * b) / 512);
  return g;
};
export const JOB = { arrive: 1.15, off: 1.9, away: 2.6, fitted: 3.5, done: 5.7 }; // wheel-change timeline, seconds
const R = GEO.wheel,
  BB = V(0, R - GEO.drop, -0.08),
  COCKPIT = V(0, 0.88, 0.366),
  BAR = V(0, 1.0, 0.47); // COCKPIT: the point bar and stem are measured from
// These depend on which bike is being drawn. fit() sets them, and every public method of BikeModel calls it first.
let GEOM = BUILDS.race,
  LAY,
  RISE = 0,
  LIFT = 0,
  REAR,
  FRONT,
  SLACK,
  RAKE,
  HEAD,
  AXIS,
  TRAVEL,
  REARTRAVEL,
  BASE,
  ARM,
  fitted = '';
// The steering axis runs through the top of the head tube (stack and reach) at the head angle, and passes behind the front axle by the fork's offset.
const steerAt = (y, fwd = 0) => V(0, y, BB.z + GEOM.reach - SLACK * (y - BB.y - GEOM.stack) + fwd),
  topAt = (y) => steerAt(y + RISE); // topAt: heights around the head tube, which sits higher on a frame with more stack
// The seat tube starts a little ahead of the cranks to clear the wheel; at saddle height the post meets the line of the effective seat angle.
const SEAT0 = 0.05,
  seatAt = (y) => V(0, y, BB.z + SEAT0 - LAY * (y - BB.y));
export const CLIPPED = (kind) => kind !== 'four'; // cross-country and downhill race clipped in, 4-cross on flat pedals
const PIVOT = V(0, 0.43, -0.075); // full suspension: the main frame is sprung; the swingarm and fork lowers follow the ground
function fit(name) {
  if (fitted === name) return;
  fitted = name;
  const b = (GEOM = BUILDS[name]),
    a = (b.head * Math.PI) / 180;
  SLACK = 1 / Math.tan(a);
  RAKE = b.offset / Math.sin(a);
  RISE = b.stack - GEO.stack;
  LIFT = GEO.drop - b.drop;
  LAY = ((1 - BB.y) / Math.tan((b.seat * Math.PI) / 180) + SEAT0) / (1 - BB.y);
  // LIFT: cranks that sit higher over the axles. The frame is drawn at one height and both ends stand that much further out of their travel, so the axles are placed where they swing to the right spot
  const arm = PIVOT.z - BB.z + b.rear,
    low = PIVOT.y - R;
  REAR = V(0, R, PIVOT.z - Math.sqrt(arm * arm + (low + LIFT) ** 2 - low * low));
  FRONT = V(0, R, BB.z + b.front - LIFT * SLACK);
  HEAD = topAt(0.88);
  AXIS = V(0, 1, -SLACK).normalize();
  TRAVEL = b.travF;
  REARTRAVEL = b.travR;
  BASE = FRONT.z - REAR.z;
  ARM = PIVOT.z - REAR.z;
}
fit('race');
const POSES = {
  seated: { hip: V(0, 1.03, -0.24), chest: V(0, 1.385, 0.185), head: V(0, 1.565, 0.365) },
  stand: { hip: V(0, 1.16, -0.04), chest: V(0, 1.53, 0.3), head: V(0, 1.74, 0.42) },
  attack: { hip: V(0, 1.1, -0.28), chest: V(0, 1.355, 0.19), head: V(0, 1.515, 0.385) },
  foot: { hip: V(0, 0.95, 0), chest: V(0, 1.45, 0.1), head: V(0, 1.68, 0.14) },
};
export const RED = '#d62f26'; // fork paint
const HOSE = [
  [0.0085, 0.0085],
  [0.0085, 0.0085],
];
export const SPRINGS = { kitty: '#f07a1e', socks: RED }; // the two suspension makers
const vm = plain({ kit: true }),
  cloth = plain({ folds: 0.28 }),
  head = plain({ gloss: 0.4 }),
  KASHIMA = '#dc9c38',
  dark = '#2b3134',
  black = '#1b2022',
  steel = '#b9c1c4',
  paintwork = plain({ kit: true, gloss: 0.5 });

/** A flat tyre. drop: how far the rim sinks onto it (m), wide: how much it bulges where it is squashed, slack: how much it shrinks all round while the wheel is off the ground */
const FLAT = { drop: 0.04, wide: 0.75, slack: 0.014 };
/** Lets the air out of a tyre: only the rubber gives, never the rim or the spokes. `f`: 0 full, 1 empty; `down`: is it standing on the ground? */
export function deflate(wheel, f, down = true) {
  const u = wheel.userData;
  if (f < 0.01) {
    if (wheel.geometry === u.soft) wheel.geometry = u.full;
    return;
  }
  if (wheel.geometry === u.plain && u.plain !== u.full) return; // too far away to see
  if (!u.soft) {
    u.soft = u.full.clone();
    const p = u.full.attributes.position;
    u.rubber = [];
    for (let i = 0; i < p.count; i++) if (Math.hypot(p.getY(i), p.getZ(i)) > u.rim) u.rubber.push(i);
  }
  const from = u.full.attributes.position,
    to = u.soft.attributes.position,
    cos = Math.cos(wheel.rotation.x),
    sin = Math.sin(wheel.rotation.x),
    floor = R - FLAT.drop * f;
  for (const i of u.rubber) {
    const x = from.getX(i),
      y = from.getY(i),
      z = from.getZ(i);
    if (!down) {
      const q = Math.hypot(y, z),
        k = 1 - (FLAT.slack * f * (q - u.rim)) / (R - u.rim) / q;
      to.setXYZ(i, x * (1 - 0.18 * f), y * k, z * k);
      continue;
    }
    // turned to where it is now: below the floor it is pressed flat, and what is pressed goes out to the sides
    const h = -(y * cos - z * sin),
      l = y * sin + z * cos,
      near = smooth((h - (R - 0.1)) / 0.07) * smooth((Math.hypot(y, z) - u.rim) / 0.02),
      g = -Math.min(h, floor);
    to.setXYZ(i, x * (1 + FLAT.wide * f * near), g * cos + l * sin, l * cos - g * sin);
  }
  to.needsUpdate = true;
  wheel.geometry = u.soft;
}
/** Tyre with a real tread. The outside of the knobs is exactly R, so the wheel stands on the ground rather than in it. */
export function makeWheel(tyre = 'semi') {
  const [w, tall] = {
      slick: [0.033, 0],
      semi: [0.036, 0.005],
      medium: [0.037, 0.007],
      knobby: [0.038, 0.0085],
      dry: [0.04, 0.0055],
      mixed: [0.04, 0.0078],
      mud: [0.037, 0.0125],
    }[tyre],
    tan = tyre === 'slick' || tyre === 'semi',
    lugs = !tan && tyre !== 'dry',
    big = tyre === 'knobby' || tyre === 'mixed',
    spikes = tyre === 'mud',
    C = R - tall - w,
    g = [],
    knob = (x, y, a, sx, sy, sz, tilt = 0) =>
      g.push(paint(new THREE.BoxGeometry(sx, sy, sz).rotateZ(tilt).translate(x, y, 0).rotateX(a), '#15191b'));
  g.push(paint(new THREE.TorusGeometry(C, w, 14, 64).rotateY(Math.PI / 2), tyre === 'slick' ? '#33393c' : '#262c2f'));
  if (tan)
    for (const x of [-1, 1])
      g.push(
        paint(
          new THREE.TorusGeometry(C - 0.006, 0.0135, 8, 64)
            .scale(1, 1, 0.7)
            .rotateY(Math.PI / 2)
            .translate(x * w * 0.78, 0, 0),
          '#c99a62',
        ),
      ); // tan sidewalls
  const n = spikes ? 34 : big ? 44 : lugs ? 48 : 40;
  if (tall)
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2,
        half = a + Math.PI / n,
        mid = R - tall / 2 - 0.002;
      if (lugs) {
        const k = big ? 1 : spikes ? 0.8 : 0.84;
        if (i % 2) knob(0, mid, a, 0.019 * k, tall + 0.008, 0.018 * k);
        else for (const q of [-1, 1]) knob(q * 0.0145 * k, mid - 0.001, a, 0.012 * k, tall + 0.008, 0.02 * k);
      } else for (const q of [-1, 1]) knob(q * 0.0085, mid, i % 2 ? a : half, 0.012, tall + 0.008, 0.03); // low, close-set centre blocks roll fast
      for (const q of [-1, 1])
        knob(
          q * w * 0.8,
          C + w * (big ? 0.65 : lugs ? 0.63 : 0.61),
          half,
          big ? 0.018 : lugs ? 0.016 : 0.015,
          0.016,
          big ? 0.019 : 0.017,
          -q * 0.72,
        ); // shoulder knobs to lean on
    }
  const rim = C - w * 0.72,
    inner = rim - 0.03; // rim: a real section, hooked at the tyre and running to a rounded spine; laced with crossing spokes to two flanges
  {
    const cut = [
        [0.0185, rim + 0.012],
        [0.0195, rim - 0.004],
        [0.0165, rim - 0.018],
        [0.007, inner],
        [-0.007, inner],
        [-0.0165, rim - 0.018],
        [-0.0195, rim - 0.004],
        [-0.0185, rim + 0.012],
      ],
      n = 64,
      pos = [],
      col = [],
      c = new THREE.Color();
    for (let k = 0; k < cut.length - 1; k++) {
      c.set(k === 1 || k === 5 ? '#40484c' : '#2a3033');
      const [A, B] = [cut[k], cut[k + 1]],
        P = ([x, q], i) => {
          const a = (i / n) * Math.PI * 2;
          return [x, Math.cos(a) * q, Math.sin(a) * q];
        };
      for (let i = 0; i < n; i++)
        for (const v of [P(A, i), P(A, i + 1), P(B, i + 1), P(A, i), P(B, i + 1), P(B, i)]) {
          pos.push(...v);
          col.push(c.r, c.g, c.b);
        }
    }
    const q = new THREE.BufferGeometry();
    q.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    q.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.push(round(q, 0.8));
  }
  for (let i = 0; i < 28; i++) {
    const x = i % 2 ? 1 : -1,
      a = (i / 28) * Math.PI * 2,
      lean = (i % 4 < 2 ? 1 : -1) * 1.15,
      p = V(x * 0.03, Math.cos(a + lean) * 0.027, Math.sin(a + lean) * 0.027),
      q = V(x * 0.004, Math.cos(a) * (inner + 0.004), Math.sin(a) * (inner + 0.004));
    g.push(tube(p, q, 0.0042, '#6b757a'));
    g.push(tube(q, q.clone().lerp(p, 0.055), 0.0068, steel));
  }
  g.push(tube(V(0, inner + 0.003, 0), V(0, inner - 0.042, 0), 0.006, black));
  for (const x of [-1, 1])
    for (let i = 0; i < 3; i++)
      g.push(
        paint(
          new THREE.RingGeometry(rim - 0.015, rim - 0.006, 12, 1, i * 2.094, 0.9)
            .rotateY((x * Math.PI) / 2)
            .translate(x * 0.0203, 0, 0),
          '#e9e6dc',
        ),
      ); // rim graphics
  g.push(
    turned([
      [-0.062, 0, steel],
      [-0.062, 0.013, steel],
      [-0.052, 0.02, black],
      [-0.034, 0.022, black],
      [-0.033, 0.032, black],
      [-0.028, 0.032, black],
      [-0.026, 0.018, black],
      [0.026, 0.018, black],
      [0.028, 0.034, black],
      [0.034, 0.034, black],
      [0.036, 0.024, black],
      [0.054, 0.02, steel],
      [0.062, 0.013, steel],
      [0.062, 0, steel],
    ]),
    ...rotor(0.086, 0.038, steel, '#3f494d'),
  );
  const m = new THREE.Mesh(mergeGeometries(g.map((q) => (q.index ? q.toNonIndexed() : q))), vm);
  m.castShadow = true;
  m.userData.full = m.geometry;
  m.userData.rim = rim + 0.012; // from here outwards it is all rubber
  m.userData.plain = mergeGeometries(
    [
      paint(new THREE.TorusGeometry(C, w * 1.06, 6, 22).rotateY(Math.PI / 2), '#2b3134'),
      ...(tan
        ? [paint(new THREE.TorusGeometry(C - 0.008, 0.016, 4, 22).scale(1, 1, 2.4).rotateY(Math.PI / 2), '#c99a62')]
        : []),
      paint(new THREE.TorusGeometry(rim - 0.012, 0.017, 4, 22).rotateY(Math.PI / 2), '#343b3f'),
      ...Array.from({ length: 7 }, (_, i) => {
        const a = (i / 7) * Math.PI * 2;
        return tube(V(0, 0, 0), V(0, Math.cos(a) * inner, Math.sin(a) * inner), 0.006, '#6b757a');
      }),
    ].map((q) => (q.index ? q.toNonIndexed() : q)),
  );
  return m; // the plain one stands in when it is too far off to see a tread
}

const cap0 = (jersey) => blend(jersey, '#1f2a3a', 0.74); // race shorts: a deep shade of the team colour
const AF = new THREE.Vector3();
/** A jointed person. Set the targets in `q`, ease() towards them, then draw(). */
/** extra lean of a rider losing balance: hardly anything at first, then they are really going */
const going = (r) => -(r.tip || 0) * Math.abs(r.tip || 0) * 0.42;
/** How far over things are drawn (radians): the whole rider and bike, and the bike by itself, which goes further. Past this, tyres would be riding on their sidewalls. */
export const OVER = { rider: 0.95, bike: 0.9, falling: 1.05 };
/** the lean that is drawn: true for small ones, easing off towards the limit */
export const leant = (x) => OVER.rider * Math.tanh(x / OVER.rider);
/** how much further the bike itself is pushed down into the turn */
export const pushed = (x) =>
  clamp(x * 0.32, -1, 1) * clamp((OVER.bike - Math.abs(leant(x))) / Math.max(0.01, Math.abs(x) * 0.32), 0, 1);
export class Figure {
  constructor(
    parent,
    {
      jersey,
      helmet,
      short = cap0(jersey),
      shoe = '#f6f1e4',
      cap = false,
      hat = false,
      skin = '#e0a47e',
      kit = 'race',
      who = 0,
      bareheaded = false,
      woman = false,
    },
  ) {
    this.half = woman ? 0.15 : 0.165; // from the middle to a shoulder
    const loose = !cap && kit !== 'race',
      dh = loose && kit === 'dh'; // race: skin-tight. enduro: baggy shorts and knee pads. dh: long sleeves and trousers
    this.body = new THREE.Group();
    this.body.rotation.order = 'YXZ';
    parent.add(this.body);
    const trim =
        '#' +
        new THREE.Color(jersey).lerp(new THREE.Color(jersey === '#f6f1e4' ? '#3f5a62' : '#fff8ea'), 0.8).getHexString(),
      deep = '#' + new THREE.Color(jersey).multiplyScalar(0.62).getHexString(),
      pale = '#' + new THREE.Color(skin).multiplyScalar(0.86).getHexString(),
      glove = cap ? skin : dark,
      bare = !cap;
    const part = (geo) => {
        const m = new THREE.Mesh(geo, cloth);
        m.castShadow = m.receiveShadow = true;
        this.body.add(m);
        return m;
      },
      leg = cap ? short : skin;
    this.torso = part(
      loose ? torsoGeo(jersey, trim, short, false).scale(1.07, 1, 1.1) : torsoGeo(jersey, trim, short, !cap),
    );
    this.hips = part(loose ? hipsGeo(short).scale(1.08, 1, 1.1) : hipsGeo(short));
    if (woman) {
      this.torso.geometry.scale(0.9, 1, 0.94);
      this.hips.geometry.scale(1.05, 1, 1.02);
    }
    this.neck = part(loft([ring(-0.02, 0.054, skin), ring(0.08, 0.05, skin), ring(0.26, 0.049, skin)], 0.24));
    this.arm = [1, -1].map(() =>
      loose
        ? [
            part(LOOSE.upper(jersey, trim)),
            part(dh ? LOOSE.sleeve(jersey, trim, glove) : LOOSE.half(jersey, trim, skin, glove)),
          ]
        : [
            part(LIMB.upper(cap ? jersey : blend(jersey, trim, 0.24), cap ? trim : jersey, skin)),
            part(LIMB.lower(skin, glove, glove)),
          ],
    );
    this.leg = [1, -1].map(() =>
      loose
        ? dh
          ? [part(LOOSE.trouser(short)), part(LOOSE.leg(short, jersey, '#f6f1e4'))]
          : [part(LOOSE.baggy(short, jersey, black)), part(LOOSE.pad(black, skin, '#f6f1e4'))]
        : [
            part(LIMB.thigh(short, short, leg, bare)),
            part(LIMB.shin(leg, cap ? short : '#f6f1e4', cap ? short : '#f6f1e4', bare)),
          ],
    );
    if (woman) for (const pair of [...this.arm, ...this.leg]) for (const m of pair) m.geometry.scale(0.92, 1, 0.92);
    for (const x of cap || loose ? [] : [-0.07, 0, 0.07]) {
      const q = new THREE.Mesh(
        paint(
          loft(
            [
              ring(0.045, 0.03, deep, 0.012),
              ring(0.06, 0.031, deep, 0.018),
              ring(0.14, 0.032, deep, 0.016),
              ring(0.141, N, deep),
            ],
            0.6,
            8,
            0.6,
          ).translate(x, 0, -0.103),
          deep,
        ),
        cloth,
      );
      this.torso.add(q);
    } // back pockets
    this.snacks =
      cap || loose
        ? []
        : [
            ['#f0a02c', 0],
            ['#7fb441', 0.07],
            ['#e4569a', -0.07],
          ].map(([hue, x], i) => {
            // wrapped bars standing in the pockets
            const m = new THREE.Mesh(
              mergeGeometries([
                paint(new THREE.BoxGeometry(0.036, 0.075 / 0.6, 0.013), hue),
                paint(new THREE.BoxGeometry(0.037, 0.008 / 0.6, 0.0138).translate(0, 0.024 / 0.6, 0), '#fff8ea'),
                paint(new THREE.BoxGeometry(0.04, 0.012 / 0.6, 0.006).translate(0, 0.042 / 0.6, 0), steel),
              ]),
              vm,
            );
            m.position.set(x, 0.126 / 0.6 - 0.5, -0.1075);
            m.rotation.z = [0.05, -0.12, 0.1][i];
            m.castShadow = true;
            m.visible = false;
            this.torso.add(m);
            return m;
          });
    this.hand = [1, -1].map((q) =>
      part(
        mergeGeometries(
          [
            loft(
              [
                ring(-0.05, 0.02, glove, 0.012),
                ring(-0.03, 0.037, glove, 0.022),
                ring(0.012, 0.04, glove, 0.024),
                ring(0.03, 0.036, glove, 0.02),
                ring(0.034, N, glove),
              ],
              1,
              8,
              0.7,
            )
              .rotateX(Math.PI / 2 - 0.25)
              .translate(0, 0.006, -0.012),
            ...[-0.0285, -0.0095, 0.0095, 0.0285].map((x, i) => {
              if (!cap && x * q < -0.02) return null; // the first finger is a piece of its own: it works the brake
              const s = [0.9, 1, 0.98, 0.84][q > 0 ? 3 - i : i];
              return sweep(
                [
                  V(x * 0.96, 0.012, 0.012),
                  V(x, 0.008, 0.036 * s + 0.002),
                  V(x, -0.016, 0.049 * s),
                  V(x, -0.036 * s, 0.036),
                  V(x, -0.041 * s, 0.016),
                ],
                [
                  [0.017, 0.019],
                  [0.0185, 0.02],
                  [0.017, 0.0185],
                  [0.0165, 0.0165],
                  [0.012, 0.012],
                ],
                cap ? skin : black,
                { n: 9, m: 10, e: 1 },
              );
            }),
            sweep(
              [
                V(-q * 0.028, 0.002, -0.022),
                V(-q * 0.043, -0.008, 0.004),
                V(-q * 0.034, -0.028, 0.024),
                V(-q * 0.012, -0.038, 0.03),
              ],
              [
                [0.022, 0.024],
                [0.021, 0.022],
                [0.018, 0.018],
                [0.012, 0.012],
              ],
              glove,
              { n: 9, m: 10, e: 1, ref: [0, 1, 0] },
            ),
            ...(cap
              ? []
              : [paint(new THREE.BoxGeometry(0.05, 0.008, 0.035).rotateX(0.25).translate(0, 0.03, -0.012), jersey)]),
          ]
            .filter(Boolean)
            .map((g) => (g.index ? g.toNonIndexed() : g))
            .map((g) => (g.deleteAttribute('uv'), g)),
        ),
      ),
    );
    this.finger = cap
      ? []
      : [1, -1].map((q, i) => {
          const poses = [
              [0.012, 0.012, 0.008, 0.038, -0.016, 0.049, -0.036, 0.036, -0.041, 0.016], // round the grip
              [0.012, 0.012, 0.012, 0.05, -0.004, 0.083, -0.028, 0.092, -0.044, 0.083], // resting on the lever
              [0.012, 0.012, 0.014, 0.042, -0.002, 0.061, -0.028, 0.068, -0.044, 0.058], // pulling it
            ].map((p) => {
              const g = sweep(
                  [0, 2, 4, 6, 8].map((j) => V(-q * 0.0285, p[j], p[j + 1])),
                  [
                    [0.017, 0.019],
                    [0.0185, 0.02],
                    [0.017, 0.0185],
                    [0.0165, 0.0165],
                    [0.012, 0.012],
                  ],
                  black,
                  { n: 9, m: 10, e: 1 },
                ),
                o = g.index ? g.toNonIndexed() : g;
              o.deleteAttribute('uv');
              return o;
            }),
            m = part(poses[0].clone());
          this.hand[i].add(m);
          m.frustumCulled = false;
          return { m, poses, at: '' };
        });
    this.shoe = [1, -1].map(() => {
      // sole, upper that wraps the foot, heel cup, dial
      const up = loft(
          [
            ring(-0.113, N, jersey),
            ring(-0.112, 0.02, jersey, 0.018),
            ring(-0.105, 0.034, jersey, 0.036),
            ring(-0.07, 0.039, shoe, 0.044),
            ring(-0.02, 0.04, shoe, 0.038),
            ring(0.045, 0.045, shoe, 0.03),
            ring(0.095, 0.04, dark, 0.023),
            ring(0.125, 0.024, dark, 0.015),
            ring(0.13, N, dark),
          ],
          1,
          10,
          0.75,
        ).rotateX(Math.PI / 2),
        a = up.attributes.position;
      for (let i = 0; i < a.count; i++) a.setY(i, Math.max(-0.026, a.getY(i) * (a.getY(i) > 0 ? 1.25 : 1)) + 0.008);
      round(up, 0.4);
      return part(
        mergeGeometries([
          up,
          loft(
            [
              ring(-0.119, N, black),
              ring(-0.118, 0.03, black, 0.009),
              ring(-0.05, 0.04, black, 0.009),
              ring(0.05, 0.048, black, 0.009),
              ring(0.115, 0.034, black, 0.009),
              ring(0.135, N, black),
            ],
            1,
            8,
            0.7,
          )
            .rotateX(Math.PI / 2)
            .translate(0, -0.026, 0),
          paint(new THREE.CylinderGeometry(0.012, 0.012, 0.01, 8).toNonIndexed().translate(0, 0.052, 0.005), jersey),
          paint(new THREE.BoxGeometry(0.034, 0.012, 0.046).toNonIndexed().translate(0, -0.04, 0.045), '#59656a'),
        ]),
      ); // the last piece is the cleat
    });
    this.head = new THREE.Group();
    const add = (parts) => {
      const m = new THREE.Mesh(mergeGeometries(parts.map((g) => (g.index ? g.toNonIndexed() : g))), head);
      m.castShadow = m.receiveShadow = true;
      this.head.add(m);
    };
    const face = [...faceGeo(skin, who, { woman }), ...(woman ? [] : [moustache(who, skin)].filter(Boolean))];
    if (woman) {
      this.tail = new THREE.Mesh(ponytail(who, skin), head);
      this.tail.castShadow = true;
      this.tail.position.set(0, loose ? -0.03 : -0.028, loose ? -0.142 : -0.108);
      this.head.add(this.tail);
    }
    if (cap || hat)
      add([
        ...face,
        ...hairOn(who, !bareheaded, skin, woman),
        ...(bareheaded ? [] : capGeo(helmet, new THREE.Color(helmet).getHSL({}).l > 0.7 ? '#dc4a38' : '#fff8ea')),
      ]);
    else if (loose)
      add(
        [...face, ...fullFace(helmet, jersey === helmet ? trim : jersey, dh)].map((g) => {
          const q = g.index ? g.toNonIndexed() : g;
          q.deleteAttribute('uv');
          return q;
        }),
      );
    else {
      // helmet, wraparound glasses, straps
      const h = [
        ...face,
        xcHelmet(helmet, trim === helmet || new THREE.Color(helmet).getHSL({}).l > 0.7 ? jersey : trim),
        paint(
          new THREE.CylinderGeometry(0.013, 0.013, 0.014, 8).rotateX(Math.PI / 2).translate(0, -0.012, -0.118),
          black,
        ),
        paint(
          new THREE.TorusGeometry(0.098, 0.006, 4, 14, Math.PI)
            .rotateX(Math.PI / 2)
            .rotateY(Math.PI)
            .scale(1, 1, 1.15)
            .translate(0, -0.012, 0),
          black,
        ),
      ]; // fit dial on its cradle
      for (let i = -3; i <= 3; i++) {
        const t = i * 0.2;
        h.push(
          paint(
            new THREE.BoxGeometry(0.036, 0.04, 0.008)
              .rotateY(t)
              .translate(Math.sin(t) * 0.105, 0.01, Math.cos(t) * 0.11),
            Math.abs(i) === 3 ? black : '#e08a3a',
          ),
        );
      }
      h.push(paint(new THREE.BoxGeometry(0.13, 0.006, 0.012).translate(0, 0.031, 0.108), black));
      for (const x of [-1, 1]) {
        const J = V(x * 0.086, -0.062, 0.004),
          C = V(x * 0.05, -0.109, 0.032);
        h.push(
          tube(V(x * 0.1, 0.045, 0.05), J, 0.009, black),
          tube(V(x * 0.1, 0.04, -0.07), J, 0.009, black),
          tube(J, C, 0.009, black),
          tube(C, V(0, -0.121, 0.036), 0.009, black),
          paint(new THREE.IcosahedronGeometry(0.008, 0).translate(J.x, J.y, J.z), black),
          tube(V(x * 0.066, 0.016, 0.09), V(x * 0.099, 0.012, 0.002), 0.009, black),
        );
      } // straps from both sides of each ear to the chin, and the arms of the glasses
      h.forEach((g) => g.deleteAttribute('uv'));
      add(h);
    }
    this.body.add(this.head);
    this.j = V(0, 0, 0);
    this.p = {
      hip: V(0, 1, 0),
      chest: V(0, 1.4, 0.1),
      head: V(0, 1.6, 0.2),
      h0: BAR.clone(),
      h1: BAR.clone(),
      f0: V(0.1, 0.05, 0),
      f1: V(-0.1, 0.05, 0),
    };
    this.q = Object.fromEntries(Object.keys(this.p).map((k) => [k, this.p[k].clone()]));
  }
  ease(dt) {
    const e = Math.min(1, dt * 11),
      fast = Math.min(1, dt * 45);
    for (const n in this.p) this.p[n].lerp(this.q[n], n.length === 2 ? fast : e);
  }
  /** The first finger of hand `i`: `on` 0 round the grip to 1 on the brake lever, `k` how far it pulls */
  squeeze(i, on, k) {
    const f = this.finger[i];
    if (!f) return;
    const at = on.toFixed(2) + k.toFixed(2);
    if (f.at === at) return;
    f.at = at;
    for (const n of ['position', 'normal']) {
      const [a, b, c] = f.poses.map((g) => g.attributes[n].array),
        o = f.m.geometry.attributes[n];
      for (let j = 0; j < o.array.length; j++) o.array[j] = a[j] + (b[j] + (c[j] - b[j]) * k - a[j]) * on;
      o.needsUpdate = true;
    }
  }
  carry(n) {
    this.snacks.forEach((m, i) => (m.visible = i < n));
  }
  draw(nod = 0, turn = 0) {
    const { p } = this;
    place(
      this.torso,
      p.hip,
      tmp2
        .copy(p.chest)
        .sub(p.hip)
        .setLength(p.chest.distanceTo(p.hip) + 0.06)
        .add(p.hip),
    );
    place(this.neck, p.chest, p.head);
    place(this.hips, V(0, p.hip.y - 0.08, p.hip.z - 0.03), V(0, p.hip.y + 0.1, p.hip.z + 0.04));
    this.head.position.copy(p.head).lerp(p.chest, 0.13);
    this.head.rotation.set(nod, turn, 0, 'YXZ');
    if (this.tail) {
      const lean = Math.atan2(p.chest.z - p.hip.z, p.chest.y - p.hip.y);
      this.tail.rotation.x = lean + 0.1 + 0.32 * Math.max(0, Math.sin(lean)) - nod;
    } // lies along the back
    [1, -1].forEach((sd, i) => {
      const sh = V(p.chest.x + sd * this.half, p.chest.y - 0.035, p.chest.z),
        hd = p['h' + i].clone(),
        hp = V(sd * 0.085, p.hip.y - 0.01, p.hip.z),
        ft = p['f' + i];
      const reach = hd.distanceTo(sh);
      if (reach > 0.63)
        hd.sub(sh)
          .multiplyScalar(0.63 / reach)
          .add(sh); // arms don't stretch
      joint(sh, hd, 0.32, 0.32, V(sd * 0.8, -0.6, -0.35), this.j);
      AF.copy(this.j).sub(tmp2.copy(sh).add(hd).multiplyScalar(0.5));
      placeBy(this.arm[i][0], sh, this.j, AF);
      if (this.inView) this.j.set(p.chest.x + sd * 0.3, p.chest.y - 0.32, p.chest.z - 0.2); // seen from the helmet, the forearm runs back out of the picture instead of ending at the elbow
      placeBy(this.arm[i][1], this.j, hd, AF);
      this.hand[i].position.copy(hd);
      const an = V(ft.x, ft.y + 0.07, ft.z - 0.112);
      joint(hp, an, 0.46, 0.46, V(sd * 0.12, 0.2, 1), this.j);
      AF.copy(this.j).sub(tmp2.copy(hp).add(an).multiplyScalar(0.5));
      placeBy(this.leg[i][0], hp, this.j, AF);
      placeBy(this.leg[i][1], this.j, an, AF);
      this.shoe[i].position.set(ft.x, ft.y + 0.01, ft.z - 0.045); // the pedal sits under the ball of the foot
    });
  }
}

// Where the shock is held: `mount` on the frame, `eye` on the swingarm (measured from the main pivot), and how long its can is.
const SHOCKS = {
  vpp: { mount: V(0, 0.535, 0.085), eye: V(0, 0.085, -0.02), can: 0.125 }, // low down, running back through a tunnel in the seat tube
};
const UPPER = { top: V(0, 0.715, -0.07), eye: V(0, 0.13, 0.02) },
  LOWER_LINK = [V(0, 0.355, -0.03), V(0, -0.03, -0.03)],
  KINK = V(0, 0.425, 0.08); // VPP: slotted upper link, short lower link by the cranks, and the bend in the down tube
// Both of these have a short black link on the seat tube, with the seatstays bolted to its back end. Axle up -> link turns -> shock squeezed.
// Flex pivot: a yoke straddles the seat tube and pushes the shock up and forward into a bracket under the top tube. The thin stays bend, so there is no pivot by the axle.
const FLEX = {
  pivot: V(0, 0.515, -0.1),
  stay: V(0, 0.54, -0.2),
  eye: V(0, 0.54, -0.172),
  mount: V(0, 0.742, 0.1),
  arm: 0.156,
  foot: V(0, 0.368, 0.02),
};
// Horst: the link reaches round to the front and presses down on a shock standing upright just above the cranks. The down tube dips to make room for it. More travel, longer link.
const HORST = [
  { pivot: V(0, 0.585, -0.112), stay: V(0, 0.622, -0.212), eye: V(0, 0.625, -0.012), mount: V(0, 0.43, 0.028) },
  { pivot: V(0, 0.585, -0.106), stay: V(0, 0.6, -0.262), eye: V(0, 0.643, -0.02), mount: V(0, 0.46, 0.03) },
].map((h) => ({ ...h, low: V(0, -0.05, 0.085), foot: V(0, 0.374, 0.085) }));
class Spring {
  // one end's suspension, in metres of compression
  constructor(max = TRAVEL) {
    this.max = max;
    this.c = Math.min(0.03, max);
    this.v = 0;
  }
  step(dt, target) {
    this.v += ((target - this.c) * 420 - this.v * 19) * dt;
    this.c += this.v * dt;
    if (this.c < 0 || this.c > this.max) {
      this.c = clamp(this.c, 0, this.max);
      if (this.c === this.max && this.v > 0.5) this.bottom = true;
      this.v *= -0.15;
    }
  }
}

/** The path of a chain round toothed wheels: each is [z, y, radius, x, sense], sense 1 or -1 for which way round it runs. Straight runs are exact tangents, so
 *  the loop has no kinks or gaps. Returns points [x, y, z] with the distance along the loop. */
// a wheel is [z, y, radius, x, turning, [radius, x] where the chain leaves it, if it is climbing from one cog to another]
function loop(wheels) {
  const n = wheels.length,
    runs = wheels.map((A, i) => {
      const B = wheels[(i + 1) % n],
        dz = B[0] - A[0],
        dy = B[1] - A[1],
        k = B[4] * B[2] - A[4] * (A[5]?.[0] ?? A[2]),
        q = dz * dz + dy * dy,
        m = Math.sqrt(Math.max(0, q - k * k)),
        u = (dz * m + dy * k) / q,
        v = (dy * m - dz * k) / q,
        at = (W) => Math.atan2(-W[4] * u, W[4] * v);
      return [at(A), at(B)];
    }); // u, v: direction of the straight run
  const pts = [];
  let len = 0;
  const add = (x, y, z) => {
    const l = pts[pts.length - 1];
    if (l) len += Math.hypot(x - l[0], y - l[1], z - l[2]);
    pts.push([x, y, z, len]);
  };
  wheels.forEach((W, i) => {
    const from = runs[(i + n - 1) % n][1],
      to = runs[i][0];
    let turn = ((to - from) * W[4]) % (Math.PI * 2);
    if (turn < 0) turn += Math.PI * 2;
    if (turn > 6) turn = 0;
    const steps = Math.max(1, Math.ceil(turn / 0.16));
    for (let j = 0; j <= steps; j++) {
      const a = from + (W[4] * turn * j) / steps;
      const f = j / steps,
        [q, x] = W[5] ? [lerp(W[2], W[5][0], f), lerp(W[3], W[5][1], f)] : [W[2], W[3]];
      add(x, W[1] + Math.sin(a) * q, W[0] + Math.cos(a) * q);
    }
  });
  add(...pts[0]);
  return { pts, len };
}
const RING = 0.096,
  LINKS_N = 72,
  SIX = (g) => [0.0525 - g * 0.0056, -0.064 - g * 0.0036], // the downhill bike's short cassette
  COG = (g) => [0.092 - g * 0.0056, -0.052 - g * 0.0036]; // chain radius and sideways position on each of the 12 cogs, easiest first
const TOP = V(-0.07, -0.125, 0.035),
  LOWER = V(-0.07, -0.192, 0.06),
  m4 = new THREE.Matrix4(),
  one = V(1, 1, 1),
  qx = new THREE.Quaternion(),
  XAXIS = V(1, 0, 0);

/** a number of their own for every name, so a face goes with a rider */
export const whoIs = (name) => {
  let h = 7;
  for (const c of String(name)) h = (h * 31 + c.charCodeAt(0)) % 9973;
  return h / 997;
};
let halo;
/** the red glow around a tail light, shared by all of them */
const glowing = () => {
  if (halo) return halo;
  const n = 64,
    px = new Uint8Array(n * n * 4);
  for (let i = 0; i < n * n; i++) {
    const r = Math.hypot((i % n) - n / 2 + 0.5, Math.floor(i / n) - n / 2 + 0.5) / (n / 2),
      k = Math.max(0, 1 - r) ** 2.6;
    px.set([255, 40, 24, Math.round(255 * k)], i * 4);
  }
  const map = new THREE.DataTexture(px, n, n);
  map.magFilter = map.minFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  return (halo = new THREE.SpriteMaterial({
    map,
    transparent: true,
    opacity: 0.8,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  }));
};
export class BikeModel {
  constructor(
    scene,
    {
      frame = '#dc4a38',
      jersey = '#efb648',
      helmet = '#f6f1e4',
      fork = '#e8e3d5',
      setup = DEFAULT,
      number = 10,
      name = '',
      skin,
      woman = false,
    } = {},
  ) {
    const build = (this.build = ['enduro', 'dh'].includes(setup.bike) ? setup.bike : 'race'),
      big = build !== 'race',
      dh = build === 'dh';
    fit(build);
    const stanchion = fork === RED ? '#15191b' : KASHIMA; // red forks come with black tubes and a black shock shaft, the rest with gold
    const hard = setup.bike === 'hardtail',
      T = hard ? 0.85 : dh ? 1.2 : big ? 1.1 : 1;
    this.hard = hard;
    const horst = !hard && !['flex', 'vpp'].includes(setup.susp);
    const flex = !hard && setup.susp === 'flex',
      K = (this.linkage = horst ? HORST[big ? 1 : 0] : flex ? FLEX : null);
    const F = FRAME,
      shape = { e: F.e, m: 20 };
    const vpp = !hard && setup.susp === 'vpp',
      foot = vpp ? KINK : K ? K.foot : BB,
      tip = topAt(0.866);
    this.root = new THREE.Group();
    this.root.scale.setScalar(GEO.scale);
    this.bike = new THREE.Group();
    this.sprung = new THREE.Group();
    this.root.add(this.bike);
    this.bike.add(this.sprung);
    scene.add(this.root);
    this.root.rotation.order = this.bike.rotation.order = 'YXZ';
    let flow = [];
    const shell = (path, sizes, cut) => {
        flow.push({ path, sizes, cut });
        return [];
      },
      pipe = (a, b, w, cut) =>
        shell(
          [a, b],
          [
            [w, w],
            [w, w],
          ],
          cut,
        ),
      cast = (part, parent, cell, melt, flat, keep) => {
        const m = new THREE.Mesh(
          mould([part, build, hard ? 'hard' : setup.susp, setup.bike].join(), flow, frame, cell, melt, flat, keep),
          paintwork,
        );
        m.castShadow = m.receiveShadow = true;
        parent.add(m);
        flow = [];
        return m.geometry.userData.field;
      }; // shell: a tube that becomes part of the moulded frame
    const mesh = (parts, parent, mat = vm) => {
        const m = new THREE.Mesh(mergeGeometries(parts.flat().map((g) => (g.index ? g.toNonIndexed() : g))), mat);
        m.castShadow = true;
        parent.add(m);
        return m;
      },
      L = (v) => v.clone().sub(HEAD);
    // main triangle, with the shock hung under the top tube
    const run = tip.clone().sub(foot).normalize(),
      off = V(0, run.z, -run.y),
      dt = (t, q = 0) => foot.clone().lerp(tip, t).addScaledVector(off, -q),
      wide = F.dt.map(([a, b]) => [a * T, b * T]),
      tt0 = seatAt(0.716),
      tt1 = topAt(0.905),
      ttAt = (t, q) =>
        tt0
          .clone()
          .lerp(tt1, t)
          .add(V(0, -q, 0));
    const down = [...(hard ? [dt(0)] : [V(0, BB.y, BB.z), BB.clone().lerp(foot, 0.75)]), dt(0.5), dt(1)],
      bend = new THREE.CatmullRomCurve3(
        down.length > 2 ? down : [down[0], dt(0.25), ...down.slice(1)],
        false,
        'centripetal',
      ),
      belly = (t) => {
        const a = bend.getPoint(t),
          g = bend.getTangent(t);
        return a.add(V(0, -g.z, g.y).multiplyScalar((wide[0][1] * (1 - t) + wide[wide.length - 1][1] * t) / 2 - 0.001));
      }; /* the underside of the down tube, which curves up from the cranks */
    mesh(
      [
        shell(down, wide), // down tube: deep at the head, broad at the cranks
        shell(
          [seatAt(BB.y + 0.01), seatAt(0.5), seatAt(0.75)],
          [
            [0.062 * T, 0.078 * T],
            [0.05 * T, 0.056 * T],
            [0.054 * T, 0.06 * T],
          ],
          true,
        ),
        shell(
          [tt0.clone().add(V(0, 0, -0.006)), ttAt(0.5, 0), tt1],
          F.tt.map(([a, b]) => [a * T, b * T]),
        ), // top tube
        shell(
          [topAt(0.846), topAt(0.875), topAt(0.905), topAt(0.94)],
          [
            [0.078, 0.08],
            [0.07, 0.076],
            [0.068, 0.074],
            [0.072, 0.076],
          ],
          true,
        ),
        tube(topAt(0.838), topAt(0.848), 0.084, black),
        tube(topAt(0.938), topAt(0.948), 0.08, black),
        tube(topAt(0.947), topAt(0.953), 0.062, steel), // hourglass head tube between its bearings
        shell(
          [dt(0.74, -0.02 * T), dt(0.9, -0.05 * T), topAt(0.895).add(V(0, 0, -0.034))],
          [
            [0.05, 0.02],
            [0.056, 0.06],
            [0.06, 0.06],
          ],
        ),
        shell(
          [seatAt(0.62).add(V(0, 0, 0.015)), V(0, 0.722, -0.062), ttAt(0.24, 0.012)],
          [
            [0.04, 0.03],
            [0.042, 0.085],
            [0.044, 0.03],
          ],
        ) /* webs in the corners */,
        turned([
          [-0.05, 0, black],
          [-0.05, 0.036, steel],
          [-0.046, 0.042, frame],
          [-0.03, 0.046, frame],
          [0.03, 0.046, frame],
          [0.046, 0.042, steel],
          [0.05, 0.036, black],
          [0.05, 0, black],
        ]).translate(0, BB.y, BB.z),
        sweep(
          (hard ? [0.05, 0.15, 0.27] : [0.27, 0.4, 0.52]).map(belly),
          [
            [0.05, 0.006],
            [0.062, 0.01],
            [0.05, 0.006],
          ],
          black,
          { e: 0.5 },
        ), // rubber guard under the down tube
        ...[-1, 1].map((q) =>
          sweep(
            [dt(0.88, -0.012).add(V(q * 0.031 * T, 0, 0)), dt(0.93, -0.012).add(V(q * 0.036 * T, 0, 0))],
            [
              [0.012, 0.012],
              [0.016, 0.014],
            ],
            black,
            { m: 4, n: 8 },
          ),
        ), // cable ports
        pipe(V(-0.048, BB.y, BB.z), V(0.048, BB.y, BB.z), 0.088, true),
        ...(hard
          ? []
          : horst
            ? [
                ...[-1, 1].flatMap((q) => [
                  pipe(V(q * 0.04, K.mount.y, K.mount.z), V(q * 0.03, 0.375, K.mount.z + 0.012), 0.026),
                  cap(q, 0.053, K.mount.y, K.mount.z, 0.012),
                ]),
                tube(V(-0.05, K.mount.y, K.mount.z), V(0.05, K.mount.y, K.mount.z), 0.014, steel),
                tube(V(-0.0195, K.mount.y, K.mount.z), V(0.0195, K.mount.y, K.mount.z), 0.042, black),
                pipe(V(0, 0.44, -0.06), V(0, 0.4, -0.085), 0.06),
              ]
            : flex
              ? [
                  ...[-0.05, 0.05].map((x) => pipe(V(x, K.mount.y - 0.006, K.mount.z), V(x * 0.4, 0.82, 0.135), 0.022)),
                  tube(V(-0.063, K.mount.y, K.mount.z), V(0.063, K.mount.y, K.mount.z), 0.02, steel),
                  tube(V(-0.042, 0.715, 0.105), V(-0.02, 0.705, 0.115), 0.034, '#dc3a34'),
                  tube(V(-0.03, 0.7, 0.113), V(-0.075, 0.682, 0.131), 0.013, '#3a7fc0'),
                  pipe(V(0, 0.44, -0.06), V(0, 0.4, -0.085), 0.06),
                ]
              : vpp
                ? [
                    pipe(V(0, 0.43, 0.05), V(0, 0.53, 0.1), 0.05),
                    pipe(V(0, 0.5, 0.16), V(0, 0.53, 0.1), 0.05),
                    tube(V(-0.05, 0.535, 0.085), V(0.05, 0.535, 0.085), 0.03, black), // bump on the down tube that holds the shock
                    pipe(seatAt(0.46).add(V(0, 0, 0.03)), seatAt(0.6).add(V(0, 0, 0.03)), 0.1),
                    pipe(V(0, 0.705, -0.081), V(0, 0.755, -0.09), 0.05),
                    tube(V(-0.048, UPPER.top.y, UPPER.top.z), V(0.048, UPPER.top.y, UPPER.top.z), 0.036, black), // tunnel through the seat tube, lug for the upper link
                    tube(V(0, 0.597, 0.062), V(0, 0.578, -0.05), 0.056, black),
                    tube(V(0, 0.595, 0.05), V(0, 0.54, 0.055), 0.04, black),
                    tube(V(0, 0.5975, 0.065), V(0, 0.599, 0.073), 0.03, '#3a7fc0'),
                  ] // reservoir riding on top
                : []),
      ],
      this.sprung,
      paintwork,
    );
    const front = flow;
    flow = []; // moulded further down, once it is known what has to swing past it
    // seat post and saddle: a dropper slides down inside the seat tube
    const clamped = seatAt(0.92).z,
      on = (z) => clamped + 0.008 + (z + 0.27) * 0.78; // the saddle is centred on the clamp at the top of the post, wherever this frame's seat angle puts it
    this.fixed = setup.post === 'fixed';
    const plainPost = this.fixed || build === 'dh'; // the downhill saddle is bolted down low for good
    if (build === 'dh') this.drop = 1;
    this.post = new THREE.Group();
    this.sprung.add(this.post);
    mesh(
      [
        tube(
          seatAt(0.62),
          seatAt(0.92),
          plainPost ? 0.032 : 0.036,
          this.fixed ? '#c9ced0' : plainPost ? black : KASHIMA,
        ),
        loft(
          [
            [-0.421, N],
            [-0.42, 0.03, 0.012],
            [-0.4, 0.062, 0.017],
            [-0.33, 0.066, 0.017],
            [-0.25, 0.036, 0.017],
            [-0.14, 0.02, 0.014],
            [-0.12, N],
          ].map(([z, w, h]) => ring(on(z), w, black, h)),
          1,
          10,
          0.8,
        )
          .rotateX(Math.PI / 2)
          .translate(0, 0.938, 0),
        ...[-0.02, 0.02].map((x) => tube(V(x, 0.915, on(-0.345)), V(x, 0.915, on(-0.185)), 0.008, steel)),
        tube(V(-0.03, 0.912, clamped), V(0.03, 0.912, clamped), 0.026, black),
        ...(plainPost ? [] : [tube(seatAt(0.893), seatAt(0.92), 0.045, black)]),
      ],
      this.post,
    );
    this.seatBack = on(-0.405); // where the tail light goes
    if (!plainPost) mesh([tube(seatAt(0.738), seatAt(0.764), 0.062, dark)], this.sprung);
    // rear: chainstays, seatstays and rocker link turn together on the main pivot
    this.swing = new THREE.Group();
    this.swing.position.copy(PIVOT);
    this.sprung.add(this.swing);
    const ax = (this.axle = REAR.clone().sub(PIVOT)),
      side = (v, x) => V(x, v.y, v.z);
    let swept = null;
    if (hard)
      (mesh(
        [-0.055, 0.055].flatMap((x) => [
          shell(
            [
              V(x * 0.7, BB.y - PIVOT.y - 0.01, 0.02),
              V(x * 1.04, BB.y - PIVOT.y, -0.045),
              side(ax, x * 1.6).lerp(V(x * 1.1, BB.y - PIVOT.y, -0.1), 0.5),
              side(ax, x * 2),
            ],
            [
              [0.024, 0.04],
              [0.02, 0.034],
              [0.018, 0.026],
              [0.016, 0.03],
            ],
          ),
          shell(
            [
              side(ax, x * 2),
              side(ax, x * 1.7).lerp(V(x * 1.2, 0.235, -0.12), 0.5),
              V(x * 1.2, 0.235, -0.12),
              V(x * 0.4, 0.295, -0.075),
            ],
            [
              [0.015, 0.03],
              [0.015, 0.02],
              [0.016, 0.02],
              [0.018, 0.026],
            ],
          ),
          tube(side(ax, x * 0.5), side(ax, x * 2.2), 0.036, black),
          plate(link([ax.z, ax.y], [ax.z + 0.05, ax.y + 0.035], 0.022, 0.014), x * 2, 0.01, frame),
        ]),
        this.swing,
        paintwork,
      ),
        cast('rear', this.swing, 0.0065, 0.016));
    else {
      const kind = (this.kind = horst ? 'horst' : setup.susp),
        disc = (p, r, c = '#c9ced0', w = 0.19) =>
          paint(new THREE.CylinderGeometry(r, r, w, 8).rotateZ(Math.PI / 2).translate(0, p.y, p.z), c),
        O = V(0, 0, 0),
        knee = ax.clone().add(HORST[0].low),
        OUT = 1.6,
        chainstay = (x, w, end, to = 1.5) => {
          const a = side(O, x * 0.62),
            b = V(x * 0.64, -0.055, -0.06), // tucked in behind the chainring, then out round the tyre
            c = V(x * 1.08, -0.08, -0.19),
            d = side(end, x * to);
          return [
            shell(
              [
                a,
                b,
                c,
                d
                  .clone()
                  .lerp(c, 0.5)
                  .add(V(0, 0.006, 0)),
                d,
              ],
              [
                [0.02, w * 1.5],
                [w * 0.5, w * 1.15],
                [w * 0.55, w * 0.95],
                [w * 0.5, w * 0.8],
                [w * 0.5, w * 0.95],
              ],
            ),
            sweep(
              [b, c, d.clone().lerp(c, 0.4)].map((v) => v.clone().add(V(0, w * 0.5, 0))),
              [
                [w * 0.4, 0.008],
                [w * 0.5, 0.012],
                [w * 0.4, 0.008],
              ],
              black,
              { n: 8 },
            ),
          ];
        },
        parts =
          kind === 'vpp'
            ? []
            : [-1, 1].flatMap((q) => [
                pipe(V(q * 0.0345, 0, 0), V(q * 0.058, 0, 0), 0.066, true),
                cap(q, 0.057, 0, 0, 0.022),
                turned([
                  [0.0315, 0, steel],
                  [0.0315, 0.024, steel],
                  [0.0345, 0.024, steel],
                  [0.0345, 0, steel],
                ]).rotateY(q < 0 ? Math.PI : 0),
              ]); /* the swingarm forks round the hub in the frame, a washer on each side; on VPP it hangs from its two links alone */
      const eyelet = (p, w) => [
          ...[-1, 1].flatMap((q) => pipe(side(p, q * 0.021), side(p, q * w), 0.028, true)),
          turned([
            [-0.0195, 0, black],
            [-0.0195, 0.021, black],
            [-0.017, 0.0235, black],
            [0.017, 0.0235, black],
            [0.0195, 0.021, black],
            [0.0195, 0, black],
          ]).translate(0, p.y, p.z),
          disc(p, 0.007, steel, 0.06),
        ], // the end of the shock, held between two red lugs
        seat = (p, r, from, to) => (x, y, z) => {
          const w = Math.abs(x);
          return Math.max(Math.hypot(y - p.y, z - p.z) - r, from - w, w - to);
        },
        seats =
          kind === 'vpp'
            ? [
                seat(UPPER.eye, 0.042, 0.084, 1),
                seat(UPPER.eye, 0.0255, 0.0485, 0.0645),
                seat(LOWER_LINK[1], 0.026, 0.0615, 1),
                seat(SHOCKS.vpp.eye, 0.026, -1, 0.0215),
              ]
            : [seat(O, 0.046, 0.055, 1)],
        milled = (x, y, z) => {
          let d = 0.2;
          for (const f of seats) d = Math.min(d, f(x, y, z));
          return d;
        }; // flat faces for the bolts, and room for each link to turn
      parts.push(disc(ax, 0.02, black, 0.25));
      for (const x of [-0.07, 0.07]) {
        if (kind === 'flex')
          parts.push(...chainstay(x, 0.038, ax, 1.5)); // one piece from hub to axle, no pivot at the back
        else if (kind === 'horst')
          parts.push(
            ...chainstay(x, 0.04, knee),
            plate(link([knee.z, knee.y], [ax.z, ax.y], 0.019, 0.026), x * 1.55, 0.014, frame, [
              hole(ax.z, ax.y, 0.009),
            ]),
          ); // chainstay, then the little dropout link up to the axle
        else
          parts.push(
            ...chainstay(x, 0.04, ax, OUT),
            shell(
              [side(ax, x * 1.72), V(x * 1.62, 0.0, -0.3), V(x * 1.5, 0.05, -0.2), side(UPPER.eye, x * 1.05)],
              [
                [0.018, 0.034],
                [0.018, 0.026],
                [0.02, 0.034],
                [0.02, 0.048],
              ],
            ),
            shell(
              [V(x * 0.66, -0.02, -0.005), V(x * 0.98, 0.045, 0.0), side(UPPER.eye, x * 1.05)],
              [
                [0.022, 0.05],
                [0.02, 0.036],
                [0.02, 0.048],
              ],
            ),
          ); // one-piece rear triangle: stay, strut and chainstay
      }
      if (kind === 'horst')
        for (const x of [-0.107, 0.107]) parts.push(disc(knee, 0.02, black, 0.036).translate(x, 0, 0)); // one short pivot each side: the wheel runs between them
      if (kind === 'vpp')
        parts.push(
          ...[-1, 1].flatMap((q) => [
            pipe(side(UPPER.eye, q * 0.066), side(UPPER.eye, q * 0.086), 0.05, true),
            cap(q, 0.086, UPPER.eye.y, UPPER.eye.z, 0.0165),
          ]),
          disc(UPPER.eye, 0.014, black, 0.168),
          ...eyelet(SHOCKS.vpp.eye, 0.058),
        );
      mesh(parts, this.swing, paintwork);
      swept = cast('rear', this.swing, 0.0055, 0.012, 0, milled);
      if (K) {
        const q = (v, x) => V(x, v.y - K.pivot.y, v.z - K.pivot.z);
        this.rocker = new THREE.Group();
        this.rocker.position.copy(K.pivot);
        this.sprung.add(this.rocker);
        const S = q(K.stay, 0),
          Y = q(K.eye, 0),
          s2 = [S.z, S.y],
          y2 = [Y.z, Y.y];
        mesh(
          [-1, 1]
            .flatMap((k) => [
              ...forged([0, 0], s2, 0.032, 0.023, k * 0.056, k * 0.078, 0.015, black),
              cap(k, 0.064, 0, 0, 0.023),
              ...(flex
                ? [cap(k, 0.078, Y.y, Y.z, 0.011)]
                : [
                    ...forged([0, 0], y2, 0.03, 0.021, k * 0.056, k * 0.056, 0.013, black),
                    ...forged(s2, y2, 0.012, 0.012, k * 0.076, k * 0.056, 0.01, black, 0.8),
                    cap(k, 0.063, Y.y, Y.z, 0.014),
                  ]),
            ])
            .concat(
              turned([
                [-0.06, 0.024, black],
                [0.06, 0.024, black],
              ]),
              flex ? [] : [tube(V(-0.056, Y.y, Y.z), V(0.056, Y.y, Y.z), 0.02, steel)],
            ),
          this.rocker,
        ); // each arm outside the tyre, joined only at the pivot. Horst: a triangle, open in the middle
        if (flex) {
          this.yoke = new THREE.Group();
          this.sprung.add(this.yoke);
          const N1 = K.arm;
          mesh(
            [
              sweep(
                [
                  V(-0.05, -0.004, 0),
                  V(-0.05, 0.04, 0),
                  V(-0.047, 0.1, 0),
                  V(-0.036, 0.132, 0),
                  V(0, N1 - 0.002, 0),
                  V(0.036, 0.132, 0),
                  V(0.047, 0.1, 0),
                  V(0.05, 0.04, 0),
                  V(0.05, -0.004, 0),
                ],
                [
                  [0.034, 0.012],
                  [0.026, 0.012],
                  [0.024, 0.013],
                  [0.028, 0.018],
                  [0.036, 0.024],
                  [0.028, 0.018],
                  [0.024, 0.013],
                  [0.026, 0.012],
                  [0.034, 0.012],
                ],
                black,
                { ref: [0, 0, 1], e: 0.7, n: 14, m: 40 },
              ),
              ...[-0.05, 0.05].map((x) =>
                turned([
                  [-0.0075, 0, black],
                  [-0.0075, 0.017, black],
                  [0.0075, 0.017, black],
                  [0.0075, 0, black],
                ]).translate(x, 0, 0),
              ),
              tube(V(0, N1 - 0.012, 0), V(0, N1 + 0.008, 0), 0.046, black),
            ],
            this.yoke,
          );
        } // one forged fork that goes round the seat tube and takes the shock in its nose
        this.band = new THREE.Mesh(rod, mat('#dc3a34'));
        this.band.scale.set(0.05, 0.012, 0.05);
        this.sprung.add(this.band);
        const far = ax.clone().add(PIVOT).distanceTo(K.stay),
          slim = flex ? 0.72 : 1;
        this.stays = (flex ? [-0.131, 0.131] : [-0.12, 0.12]).map((x) => {
          const k = Math.sign(x),
            m = mesh(
              [
                sweep(
                  [V(0, -far / 2, 0), V(0, -far * 0.2, 0), V(0, far * 0.2, 0), V(0, far / 2, 0)],
                  [
                    [0.016, 0.04 * slim],
                    [0.016 * slim, 0.022 * slim],
                    [0.017 * slim, 0.024 * slim],
                    [0.018, 0.036],
                  ],
                  frame,
                  { e: F.e, n: 14, m: 24 },
                ),
                turned(
                  [
                    [-0.009, 0, frame],
                    [-0.009, 0.021, frame],
                    [-0.007, 0.023, frame],
                    [0.007, 0.023, frame],
                    [0.009, 0.021, frame],
                    [0.009, 0, frame],
                  ],
                  22,
                ).translate(0, far / 2, 0),
                cap(k, 0.0095, far / 2, 0, 0.017),
              ],
              this.sprung,
              paintwork,
            );
          m.geometry.scale(1, 1 / far, 1);
          return { m, x };
        });
        const A = ax.clone().add(PIVOT);
        this.stayL = [A.distanceTo(K.stay), K.pivot.distanceTo(K.stay)];
        this.stayA = Math.atan2(K.stay.z - K.pivot.z, K.stay.y - K.pivot.y);
      }
      if (kind === 'vpp') {
        // links are one unit long so place() can stand them between their two pivots
        const link2 = (A, B, build) => {
            const eye = B.clone().add(PIVOT),
              l = A.distanceTo(eye),
              m = mesh(build(l), this.sprung);
            m.geometry.scale(1, 1 / l, 1);
            return { m, from: A, to: B };
          },
          knuckle = (y, r, w) =>
            turned([
              [-w, 0, black],
              [-w, r, black],
              [w, r, black],
              [w, 0, black],
            ]).translate(0, y, 0);
        this.links = [
          link2(UPPER.top, UPPER.eye, (l) => [
            ...[-1, 1].flatMap((q) => [
              ...forged([0, -l / 2], [0, l / 2], 0.022, 0.021, q * 0.0565, q * 0.0565, 0.012, black, 0.86),
              cap(q, 0.0625, l / 2, 0, 0.017),
            ]),
            knuckle(l / 2, 0.014, 0.055),
            sweep(
              [
                V(-0.055, l * 0.12, 0.004),
                V(-0.05, l * 0.12, 0.032),
                V(0, l * 0.12, 0.046),
                V(0.05, l * 0.12, 0.032),
                V(0.055, l * 0.12, 0.004),
              ],
              [
                [0.03, 0.012],
                [0.026, 0.012],
                [0.03, 0.014],
                [0.026, 0.012],
                [0.03, 0.012],
              ],
              black,
              { ref: [0, 1, 0], e: 0.7, n: 12, m: 20 },
            ),
          ]), // two arms outside the seat tube, tied together round the front of it
          link2(...LOWER_LINK, (l) => [
            ...forged([0, -l / 2], [0, l / 2], 0.02, 0.02, 0.0675, 0.0675, 0.01, black, 0.86),
            cap(1, 0.0715, -l / 2, 0, 0.015),
            cap(1, 0.0715, l / 2, 0, 0.015),
            ...[-1, 1].map((q) =>
              turned([
                [0.0495, 0, steel],
                [0.0495, 0.011, steel],
                [0.063, 0.011, steel],
                [0.063, 0, steel],
              ]).translate(0, (q * l) / 2, 0),
            ),
          ]),
        ];
      }
      if (!K) this.shock = SHOCKS[kind];
      const low = Math.asin(clamp(-LIFT / ARM, -0.5, 0.5)),
        high = Math.asin(clamp((REARTRAVEL * 0.9 - LIFT) / ARM, -0.5, 0.5)),
        poses = Array.from({ length: 9 }, (_, i) => lerp(low, high, i / 8)),
        girth = (this.girth = K ? (big ? 0.7 : 1) : 0.85),
        fat = big ? 0.0435 * (vpp ? 0.84 : 1) : 0.0405 * girth,
        GAP = 0.0022,
        rods = poses
          .flatMap((a) => {
            const { from, mid, end } = this._shock(a);
            return [
              [from, mid, fat, 0],
              [mid, end, big ? fat : 0.0275, K && !K.arm ? 0.021 : 0.027],
            ];
          })
          .map(([a, b, r, more]) => {
            const d = b.clone().sub(a),
              l = d.length();
            return [a, d.divideScalar(l), l + more, r];
          }),
        turns = poses.map((a) => [Math.cos(a), Math.sin(a)]);
      this.clear = (x, y, z) => {
        let d = 0.2;
        for (const [a, u, l, r] of rods) {
          const X = x - a.x,
            Y = y - a.y,
            Z = z - a.z,
            t = X * u.x + Y * u.y + Z * u.z;
          d = Math.min(d, Math.max(Math.sqrt(Math.max(0, X * X + Y * Y + Z * Z - t * t)) - r, -t, t - l));
        }
        if (y < 0.74 && z < 0.06)
          for (const [c, s] of turns) {
            const Y = y - PIVOT.y,
              Z = z - PIVOT.z;
            d = Math.min(d, swept(x, Y * c + Z * s, Z * c - Y * s));
          }
        return d - GAP;
      }; // the shock and the swingarm all through their travel
    }
    flow = front;
    const body = cast('main', this.sprung, 0.007, 0.014, 0.009, this.clear);
    this.rear = makeWheel(setup.rear);
    this.rearHub = new THREE.Group();
    this.rearHub.position.copy(ax);
    this.rearHub.add(this.rear);
    this.swing.add(this.rearHub);
    this.mech = new THREE.Group();
    this.mech.position.copy(ax);
    this.swing.add(this.mech); // derailleur cage: slides sideways with the chain
    mesh(
      [
        ...[-0.013, 0.011].map((x) =>
          plate(link([TOP.z, TOP.y], [LOWER.z, LOWER.y], 0.0165, 0.0135, 0.55), TOP.x + x, 0.0035, black, [], 0.001),
        ),
        ...[TOP, LOWER].flatMap((q) => [
          gear(0.0165, 12, 0.006, 0, '#59656a', 0.003).translate(q.x, q.y, q.z),
          paint(
            new THREE.CylinderGeometry(0.006, 0.006, 0.02, 8).rotateZ(Math.PI / 2).translate(q.x - 0.004, q.y, q.z),
            steel,
          ),
        ]),
      ],
      this.mech,
    );
    this.mechArm = new THREE.Mesh(
      sweep(
        [V(0, -0.5, 0), V(0, 0, 0.006), V(0, 0.5, 0)],
        [
          [0.034, 0.036],
          [0.026, 0.03],
          [0.036, 0.046],
        ],
        black,
        { e: 0.6, n: 12 },
      ),
      vm,
    );
    this.mechArm.castShadow = true;
    this.swing.add(this.mechArm);
    const caliper = (x, y, z, tip) =>
      [-1, 1]
        .map((q) =>
          sweep(
            [
              V(x + q * 0.0085, y - Math.sin(tip) * 0.03, z - Math.cos(tip) * 0.03),
              V(x + q * 0.0095, y, z),
              V(x + q * 0.0085, y + Math.sin(tip) * 0.03, z + Math.cos(tip) * 0.03),
            ],
            [
              [0.011, 0.018],
              [0.017, 0.036],
              [0.011, 0.018],
            ],
            black,
            { e: 0.7, n: 12, m: 10 },
          ),
        )
        .concat(
          turned(
            [
              [-0.02, 0, steel],
              [-0.02, 0.009, stanchion === KASHIMA ? '#e0702c' : '#c22f2a'],
              [0.02, 0.009, steel],
              [0.02, 0, steel],
            ],
            12,
          ).translate(x, y, z),
        );
    mesh(
      [
        ...caliper(0.044, ax.y + 0.07, ax.z + 0.06, 0.5),
        tube(V(0.05, ax.y + 0.078, ax.z + 0.068), V(0.1, ax.y, ax.z), 0.018, black),
        tube(V(0.06, ax.y, ax.z), V(0.1, ax.y, ax.z), 0.03, black),
      ],
      this.swing,
    );
    this.rear.add(
      new THREE.Mesh(
        mergeGeometries(
          Array.from({ length: dh ? 6 : 12 }, (_, i) => {
            const [q, x] = (dh ? SIX : COG)(i);
            return gear(
              q - 0.002,
              Math.round(10 + ((dh ? 5 : 11) - i) * 3.4),
              0.0022,
              x,
              i > (dh ? 3 : 9) ? '#c9a04a' : i % 2 ? '#8d979b' : '#a9b3b6',
              0.004,
            );
          }),
        ),
        vm,
      ),
    ); // cassette, one cog per gear
    this.can = new THREE.Mesh(
      loft(
        [
          ring(0, 0.02, black),
          ring(0.004, 0.036, black),
          ring(0.05, 0.04, dark),
          ring(0.056, 0.034, dark),
          ring(0.1, 0.034, black),
          ring(0.104, 0.037, black),
          ring(0.118, 0.037, black),
          ring(0.12, N, black),
        ],
        0.12,
        10,
      ),
      vm,
    );
    this.can.castShadow = true;
    this.shaft = new THREE.Mesh(rod, mat(stanchion));
    this.shaft.scale.set(0.042, 1, 0.042);
    this.can.scale.set(this.girth, 1, this.girth);
    this.can.visible = this.shaft.visible = !hard;
    this.sprung.add(this.can, this.shaft);
    if (big) {
      // a coil spring round the shock, one unit long so place() can squeeze it
      const turn = (t) => V(Math.cos(t * 13 * Math.PI) * 0.037, (t - 0.5) * 0.17, Math.sin(t * 13 * Math.PI) * 0.037),
        path = new THREE.CatmullRomCurve3(Array.from({ length: 79 }, (_, i) => turn(i / 78)));
      this.coil = new THREE.Mesh(new THREE.TubeGeometry(path, 110, 0.0062, 5).scale(1, 1 / 0.17, 1), mat(fork));
      this.coil.castShadow = true;
      this.sprung.add(this.coil);
      if (vpp) {
        this.coil.scale.x = this.coil.scale.z = 0.84;
        this.girth = 0.7;
        this.can.scale.set(0.7, 1, 0.7);
      }
    }
    // fork: gold stanchions stay with the frame, the lowers and wheel slide up them
    this.fork = new THREE.Group();
    this.fork.position.copy(HEAD);
    this.sprung.add(this.fork);
    this.lowers = new THREE.Group();
    this.fork.add(this.lowers);
    const leg = (x, y) => {
        const v = steerAt(y > 0.7 ? y + RISE : y, RAKE);
        v.x = x;
        return L(v);
      },
      H = (v) => v.sub(COCKPIT);
    // brake levers: each blade turns on a pin beside its reservoir
    this.lever = [1, -1].map((q) => {
      const m = mesh(
        [
          sweep(
            [
              [0.2, 1.004, 0.4],
              [0.225, 1.003, 0.42],
              [0.27, 0.995, 0.447],
              [0.325, 0.985, 0.452],
              [0.342, 0.984, 0.445],
            ].map(([x, y, z]) => V(q * (x - 0.2), y - 1.004, z - 0.4)),
            [
              [0.014, 0.016],
              [0.008, 0.015],
              [0.007, 0.013],
              [0.008, 0.014],
              [0.009, 0.01],
            ],
            '#c9ced0',
            { ref: [0, 0, 1], n: 10, m: 16 },
          ),
        ],
        this.fork,
      );
      m.position.copy(H(V(q * 0.2, 1.004, 0.4)));
      return m;
    });
    this.squeezed = [0, 0];
    mesh(
      [
        ...[-0.075, 0.075].flatMap((x) => [
          tube(leg(x, dh ? 0.97 : 0.835), leg(x, 0.5), dh ? 0.041 : big ? 0.039 : 0.036, stanchion),
          tube(leg(x, 0.806), leg(x, 0.856), 0.052, black),
          ...(dh ? [tube(leg(x, 0.935), leg(x, 0.972), 0.054, black)] : []),
        ]), // each leg sits in its own socket of the crown
        ...(dh
          ? [
              tube(leg(-0.075, 0.953), leg(0.075, 0.953), 0.036, black),
              tube(leg(0, 0.953), L(topAt(0.95)), 0.05, black),
            ]
          : []),
        sweep(
          [leg(-0.078, 0.834), leg(-0.05, 0.844), leg(0, 0.852), leg(0.05, 0.844), leg(0.078, 0.834)],
          [
            [0.05, 0.05],
            [0.052, 0.034],
            [0.07, 0.04],
            [0.052, 0.034],
            [0.05, 0.05],
          ],
          black,
          { ref: [0, 0, 1], e: 0.7, n: 14, m: 20 },
        ),
        sweep(
          [leg(0, 0.848), L(topAt(0.845))],
          [
            [0.06, 0.06],
            [0.074, 0.074],
          ],
          black,
          { m: 5 },
        ),
        ...[-1, 1].map((q) =>
          turned(
            [
              [-0.012, 0, dark],
              [-0.012, 0.016, dark],
              [0.004, 0.017, q > 0 ? '#3a7fc0' : dark],
              [0.012, 0.012, q > 0 ? '#3a7fc0' : dark],
              [0.012, 0, dark],
            ],
            14,
          )
            .rotateZ(Math.PI / 2)
            .translate(leg(q * 0.075, 0.868).x, leg(q * 0.075, 0.868).y, leg(q * 0.075, 0.868).z),
        ),
        tube(L(topAt(0.84)), L(topAt(0.99)), 0.036, black),
        tube(L(topAt(0.94)), L(topAt(0.955)), 0.05, dark), // crown, steerer, spacer
        tube(L(topAt(0.955)), L(topAt(0.99)), 0.046, black),
        sweep(
          [
            L(topAt(0.972)).add(V(0, 0, -0.012)),
            L(topAt(0.973)).lerp(H(V(0, 1.008, 0.382)), 0.5),
            H(V(0, 1.009, 0.378)),
          ],
          [
            [0.046, 0.04],
            [0.032, 0.032],
            [0.05, 0.046],
          ],
          black,
          { e: 0.6 },
        ),
        turned([
          [-0.027, 0, black],
          [-0.027, 0.021, black],
          [-0.022, 0.025, black],
          [0.022, 0.025, black],
          [0.027, 0.021, black],
          [0.027, 0, black],
        ]).translate(...H(V(0, 1.01, 0.38))),
        sweep(
          [
            [-0.385, 1.01, 0.374],
            [-0.25, 1.011, 0.379],
            [-0.1, 1.0095, 0.382],
            [0, 1.0095, 0.381],
            [0.1, 1.0095, 0.382],
            [0.25, 1.011, 0.379],
            [0.385, 1.01, 0.374],
          ].map((v) => H(V(...v))),
          [
            [0.024, 0.024],
            [0.024, 0.024],
            [0.026, 0.026],
            [0.034, 0.034],
            [0.034, 0.034],
            [0.034, 0.034],
            [0.026, 0.026],
            [0.024, 0.024],
            [0.024, 0.024],
          ],
          (t) => (Math.abs(t - 0.5) > 0.1 && Math.abs(t - 0.5) < 0.16 ? stanchion : dark),
          { ref: [0, 1, 0], n: 12, m: 30 },
        ),
        ...[-1, 1].flatMap(
          (q) => [
            turned(
              [
                [0.262, 0, black],
                [0.262, 0.021, black],
                [0.27, 0.021, frame],
                ...Array.from({ length: 12 }, (_, i) => [0.272 + i * 0.0092, i % 2 ? 0.0168 : 0.0186, frame]),
                [0.383, 0.021, black],
                [0.392, 0.021, black],
                [0.392, 0, black],
              ]
                .map(([x, w, h]) => [q * x, w, h])
                [q > 0 ? 'slice' : 'reverse'](),
              14,
            ).translate(...H(V(0, 1.01, 0.376))), // grip with its collars
            sweep(
              [
                [0.165, 1.004, 0.4],
                [0.2, 1.004, 0.404],
                [0.245, 1.005, 0.4],
              ].map(([x, y, z]) => H(V(q * x, y, z))),
              [
                [0.018, 0.018],
                [0.026, 0.026],
                [0.016, 0.02],
              ],
              '#273338',
              { ref: [0, 0, 1], n: 12 },
            ),
            turned(
              [
                [-0.007, 0.0, black],
                [-0.007, 0.023, black],
                [0.007, 0.023, black],
                [0.007, 0, black],
              ],
              14,
            ).translate(...H(V(q * 0.235, 1.01, 0.379))),
          ], // reservoir, clamp
        ),
        paint(new THREE.BoxGeometry(0.166, 0.166, 0.006).rotateX(-0.25).translate(0, 0.083, 0.102), dark),
        ...[-0.052, 0.052].flatMap((x) => [
          tube(H(V(x, 1.01, 0.375)), H(V(x, 1.004, 0.456)), 0.016, black),
          tube(H(V(x - 0.012, 1.01, 0.38)), H(V(x + 0.012, 1.01, 0.38)), 0.042, black),
        ]),
        sweep(
          [
            H(V(-0.17, 1, 0.402)),
            H(V(-0.11, 0.985, 0.45)),
            H(V(-0.06, 0.92, 0.455)),
            L(dt(0.93, -0.014).add(V(-0.05 * T, 0, 0.012))),
            L(dt(0.885, -0.012).add(V(-0.033 * T, 0, 0))),
          ],
          HOSE,
          black,
          { ref: [0, 0, 1], n: 6, m: 24 },
        ),
      ],
      this.fork,
    ); // the rear brake's hose goes into the port in the frame
    {
      // the front one runs down the outside of the left leg to the caliper. Its lower half rides up with the wheel, so the loop between has to give
      const o = (x, y, z) => leg(x, y).add(V(0, 0, z)),
        top = o(0.118, 0.8, 0.02),
        clip = o(0.113, 0.585, -0.012),
        g = sweep(
          [
            H(V(0.17, 1, 0.402)),
            H(V(0.14, 0.985, 0.45)),
            H(V(0.12, 0.92, 0.462)),
            top,
            o(0.12, 0.69, 0.006),
            clip,
            o(0.1, 0.5, -0.05),
            L(V(0.066, R + 0.135, FRONT.z - 0.078)),
            L(V(0.052, R + 0.1, FRONT.z - 0.062)),
          ],
          HOSE,
          black,
          { ref: [0, 0, 1], n: 6, m: 44 },
        );
      const m = (this.hose = mesh([g], this.fork));
      m.frustumCulled = false;
      const a = m.geometry.attributes.position;
      a.setUsage(THREE.DynamicDrawUsage);
      this.hoseAt = {
        from: a.array.slice(),
        give: Float32Array.from({ length: a.count }, (_, i) => clamp((top.y - a.getY(i)) / (top.y - clip.y), 0, 1)),
        now: 0,
      };
      this.hoseAt.sway = this.hoseAt.give.map((k) => 0.28 * Math.sin(k * Math.PI));
      mesh(
        [tube(clip.clone().add(V(-0.012, -0.008, 0)), clip.clone().add(V(-0.008, 0.01, -0.003)), 0.022, black)],
        this.lowers,
      );
    }
    const D = (this.decal = decals({
        number,
        name,
        frame,
        jersey,
        fork,
        title: BANNER[dh ? 'down' : big ? 'four' : ''] || 'LOAM MTB',
      })),
      sticker = (g, parent) => parent.add(new THREE.Mesh(g, D));
    sticker(label(0.16, 0.16, [256, 0, 256, 256]).rotateX(-0.25).translate(0, 0.084, 0.1065), this.fork);
    {
      const d0 = foot,
        d1 = tip,
        mid = d0.clone().lerp(d1, hard ? 0.7 : 0.62),
        a = -Math.atan2(d1.y - d0.y, d1.z - d0.z);
      for (const q of [-1, 1]) {
        const g = label(0.27, 0.058, [0, 256, 512, 148], 14)
            .rotateY((q * Math.PI) / 2)
            .rotateX(a)
            .translate(0, mid.y, mid.z),
          at = g.attributes.position;
        for (let i = 0; i < at.count; i++) {
          let x = 0.09;
          for (let k = 0; k < 14; k++) x -= body(q * x, at.getY(i), at.getZ(i)) * 0.9;
          at.setX(i, q * (clamp(x, 0.015, 0.09) + 0.0014));
        }
        g.computeVertexNormals();
        sticker(g, this.sprung);
      }
    }
    // bottle on the down tube
    if (!dh) {
      // stands clear of the tube, held by a cage bolted to it; shorter where the shock lies across the frame
      const low = tip.clone().sub(foot).normalize(),
        out = V(0, low.z, -low.y),
        at = (d, off) => foot.clone().addScaledVector(low, d).addScaledVector(out, off),
        rail = 0.0405 * T + 0.006,
        c = rail + 0.046,
        [a, b] = hard ? [0.13, 0.35] : horst ? [0.2, 0.38] : vpp ? [0.2, 0.37] : [0.12, 0.31];
      this.bottle = mesh(
        [
          tube(at(a, c), at(b - 0.045, c), 0.068, '#4fb6d8'),
          tube(at(b - 0.045, c), at(b - 0.03, c), 0.062, '#3a93b3'),
          tube(at(b - 0.03, c), at(b, c), 0.068, '#4fb6d8'),
          tube(at(b, c), at(b + 0.018, c), 0.056, '#fff8ea'),
          tube(at(b + 0.018, c), at(b + 0.034, c), 0.024, '#273338'),
        ],
        this.sprung,
      ); // bottle, grip groove, lid, nozzle
      mesh(
        [
          tube(at(a - 0.008, rail), at(b - 0.03, rail), 0.017, black),
          tube(at(a - 0.01, c), at(a + 0.012, c), 0.077, black),
          tube(at(b - 0.075, c), at(b - 0.063, c), 0.077, black),
          tube(at(a - 0.004, rail), at(a - 0.004, c), 0.02, black),
          ...[0.04, 0.11].map((d) => tube(at(a + d, rail - 0.012), at(a + d, rail + 0.004), 0.022, steel)),
        ],
        this.sprung,
      ); // rail, cup, band, bolts
    }
    const seal = new THREE.Quaternion().setFromUnitVectors(UP, AXIS);
    mesh(
      [
        ...[-0.075, 0.075].map((x) => {
          const c = leg(x, 0.612);
          return paint(
            new THREE.CylinderGeometry(0.024, 0.029, 0.016, 12).applyQuaternion(seal).translate(c.x, c.y, c.z),
            black,
          );
        }),
        ...[-0.075, 0.075].flatMap((x) => {
          const w = big ? 0.062 : 0.055,
            a = leg(x, 0.612),
            b = L(V(x, R - 0.012, FRONT.z));
          return [
            sweep(
              [a, a.clone().lerp(b, 0.3), a.clone().lerp(b, 0.75), b],
              [
                [w * 1.06, w * 1.1],
                [w * 0.92, w * 0.94],
                [w * 0.8, w * 0.86],
                [w * 0.62, w * 0.98],
              ],
              fork,
              { n: 18, m: 16 },
            ),
            turned(
              [
                [-0.017, 0, black],
                [-0.017, 0.02, black],
                [0.017, 0.02, black],
                [0.017, 0, black],
              ],
              14,
            ).translate(...L(V(x * 1.08, R, FRONT.z))),
          ];
        }),
        sweep(
          [
            [-0.076, 0.635, -0.112],
            [-0.073, 0.72, -0.094],
            [-0.05, 0.775, -0.082],
            [0, 0.795, -0.08],
            [0.05, 0.775, -0.082],
            [0.073, 0.72, -0.094],
            [0.076, 0.635, -0.112],
          ].map(([x, y, z]) => L(V(x, y, FRONT.z + z))),
          [
            [0.03, 0.036],
            [0.024, 0.024],
            [0.026, 0.02],
            [0.034, 0.018],
            [0.026, 0.02],
            [0.022, 0.02],
            [0.028, 0.034],
          ],
          fork,
          { ref: [0, 0, 1], e: 0.7, n: 14, m: 28 },
        ), // the arch, one casting with the legs
        tube(L(V(-0.092, R, FRONT.z)), L(V(0.092, R, FRONT.z)), 0.022, black),
        sweep(
          [L(V(0.095, R, FRONT.z)), L(V(0.099, R + 0.02, FRONT.z + 0.02)), L(V(0.097, R + 0.04, FRONT.z + 0.045))],
          [
            [0.01, 0.02],
            [0.008, 0.014],
            [0.008, 0.008],
          ],
          black,
          { n: 8 },
        ),
        ...caliper(0.048, R + 0.078 - HEAD.y, FRONT.z - 0.06 - HEAD.z, 0.45),
        ...(big
          ? Array.from({ length: 7 }, (_, i) => {
              const a = -0.5 + i * 0.3;
              return paint(
                new THREE.BoxGeometry(i === 0 || i === 6 ? 0.06 : 0.088, 0.006, 0.125)
                  .translate(0, R + 0.024, 0)
                  .rotateX(-a),
                black,
              ).translate(0, L(FRONT).y, L(FRONT).z);
            })
          : []),
      ],
      this.lowers,
    ); // big bikes carry a mudguard over the front tyre
    for (const q of [-1, 1]) {
      const a = leg(q * 0.075, 0.6),
        b = L(V(q * 0.075, R, FRONT.z)),
        v = a.clone().sub(b).normalize(),
        g = label(0.15, 0.03, [0, 416, 512, 96])
          .rotateY((q * Math.PI) / 2)
          .rotateX(Math.atan2(v.z, v.y) + (Math.PI / 2) * (q > 0 ? 1 : 1)),
        m = a.lerp(b, 0.5);
      sticker(g.translate(m.x + q * (big ? 0.0275 : 0.0245), m.y, m.z), this.lowers);
    }
    this.hub = new THREE.Group();
    this.hub.position.copy(L(FRONT));
    this.front = makeWheel(setup.front);
    this.hub.add(this.front);
    this.lowers.add(this.hub);
    const chain = new Swarm(unit, plain({ kit: true }), LINKS_N);
    chain.frustumCulled = false;
    chain.castShadow = true;
    for (let i = 0; i < LINKS_N; i++) chain.setColorAt(i, new THREE.Color(i % 2 ? '#a9b2b5' : '#e6ebec'));
    this.sprung.add(chain);
    this.chain = [chain];
    this.cog = this.reach = 4;
    const slot = (a) => {
        const o = [];
        for (let i = 0; i <= 6; i++)
          o.push([Math.cos(a + (i / 6 - 0.5) * 1.15) * 0.076, Math.sin(a + (i / 6 - 0.5) * 1.15) * 0.076]);
        for (let i = 6; i >= 0; i--)
          o.push([Math.cos(a + (i / 6 - 0.5) * 0.8) * 0.04, Math.sin(a + (i / 6 - 0.5) * 0.8) * 0.04]);
        return o.reverse();
      },
      rim = Array.from({ length: 128 }, (_, i) => {
        const a = (i / 128) * Math.PI * 2,
          q = [0.0905, 0.098, 0.098, 0.0905][i % 4];
        return [Math.cos(a) * q, Math.sin(a) * q];
      });
    this.crank = mesh(
      [
        plate(
          rim,
          -0.072,
          0.004,
          '#aab3b6',
          [0, 1, 2, 3].map((i) => slot((i * Math.PI) / 2 + 0.4)),
          0,
        ),
        ...[1, -1].map((q) =>
          sweep(
            [
              V(q * 0.078, -q * 0.012, 0),
              V(q * 0.088, q * 0.04, 0),
              V(q * 0.097, q * 0.11, 0),
              V(q * 0.099, q * 0.183, 0),
            ],
            [
              [0.03, 0.046],
              [0.022, 0.034],
              [0.018, 0.027],
              [0.02, 0.03],
            ],
            (t) => (t > 0.9 ? black : dark),
            { e: 0.65, n: 14, m: 16 },
          ),
        ),
        turned([
          [-0.1, 0, black],
          [-0.1, 0.014, steel],
          [-0.094, 0.021, black],
          [-0.06, 0.021, black],
          [0.06, 0.021, black],
          [0.094, 0.021, steel],
          [0.1, 0.014, black],
          [0.1, 0, black],
        ]),
      ],
      this.sprung,
    );
    this.crank.position.copy(BB);
    // clip-in pedals: they turn on their axles, so they stay flat against the cleats all the way round
    this.pedals = [1, -1].map((q) =>
      mesh(
        [
          tube(V(-q * 0.056, 0, 0), V(q * 0.032, 0, 0), 0.02, steel),
          ...(big
            ? [
                sweep(
                  [V(0, 0, -0.052), V(0, 0, 0), V(0, 0, 0.052)],
                  [
                    [0.08, 0.012],
                    [0.1, 0.016],
                    [0.08, 0.012],
                  ],
                  dark,
                  { e: 0.4, n: 16, m: 8 },
                ),
                ...[-0.036, 0.036].flatMap((x) =>
                  [-0.036, 0, 0.036].flatMap((z) =>
                    [-1, 1].map((k) =>
                      paint(new THREE.CylinderGeometry(0.002, 0.002, 0.006, 5).translate(x, k * 0.0095, z), steel),
                    ),
                  ),
                ),
              ]
            : [
                sweep(
                  [V(0, 0, -0.036), V(0, 0, 0), V(0, 0, 0.036)],
                  [
                    [0.044, 0.01],
                    [0.058, 0.02],
                    [0.044, 0.01],
                  ],
                  dark,
                  { e: 0.6, n: 14 },
                ),
                ...[-1, 1].map((k) =>
                  sweep(
                    [V(-0.022, 0, k * 0.03), V(0, 0, k * 0.038), V(0.022, 0, k * 0.03)],
                    [
                      [0.012, 0.02],
                      [0.014, 0.022],
                      [0.012, 0.02],
                    ],
                    '#8d979b',
                    { ref: [0, 0, 1], n: 8 },
                  ),
                ),
              ]),
        ],
        this.sprung,
      ),
    );
    this.fig = new Figure(this.root, { jersey, helmet, skin, kit: build, who: whoIs(name), woman });
    {
      // the race number is pinned on, so it follows the curve of the back
      const g = label(0.205, 0.205, [0, 0, 256, 256], 12)
          .rotateY(Math.PI)
          .scale(1, 1 / 0.6, 1)
          .translate(0, 0.308 / 0.6 - 0.5, 0),
        a = g.attributes.position,
        back = new THREE.Mesh(this.fig.torso.geometry, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })),
        ray = new THREE.Raycaster();
      for (let i = 0; i < a.count; i++) {
        ray.set(tmp.set(a.getX(i), a.getY(i), -1), tmp2.set(0, 0, 1));
        a.setZ(i, (ray.intersectObject(back)[0]?.point.z ?? -0.11) - 0.0035);
      }
      g.computeVertexNormals();
      sticker(g, this.fig.torso);
    }
    // both start at the mouth and run away from it along +y: nozzle, lid, bottle; and a bar with its wrapper peeled back
    const hold = (parts) => {
        const m = mesh(parts, this.fig.body);
        m.visible = false;
        return m;
      },
      up = (a, b, w, c) => tube(V(0, a, 0), V(0, b, 0), w, c);
    this.pump = new THREE.Mesh(rod, mat(steel));
    this.pump.scale.set(0.044, 1, 0.044);
    this.pump.castShadow = true;
    this.fig.body.add(this.pump);
    this.pump.visible = false;
    this.held = {
      drink: hold([
        up(0, 0.022, 0.022, '#273338'),
        up(0.02, 0.04, 0.054, '#fff8ea'),
        up(0.039, 0.07, 0.068, '#4fb6d8'),
        up(0.07, 0.085, 0.062, '#3a93b3'),
        up(0.085, 0.2, 0.068, '#4fb6d8'),
      ]),
      eat: hold([
        paint(new THREE.BoxGeometry(0.03, 0.045, 0.012).translate(0, 0.02, 0), '#8a5a34'),
        paint(new THREE.BoxGeometry(0.037, 0.06, 0.015).translate(0, 0.07, 0), '#f0a02c'),
        paint(new THREE.BoxGeometry(0.044, 0.012, 0.019).translate(0, 0.042, 0), '#fff8ea'),
      ]),
    };
    this.turn = 0;
    this.roll = 0;
    this.crouch = 0;
    this.spin = 0;
    this.sf = new Spring(TRAVEL);
    this.sr = new Spring(hard ? 0 : REARTRAVEL);
    this.lastBump = 0;
    this.late = [];
    this.hits = [];
    this.work = 0;
    this.bob = makeSetup(setup).bob;
  }

  /** the front brake hose follows the lower legs, bowing out as the fork goes down */
  _hose(F) {
    const h = this.hoseAt;
    if (this.far > 25 || Math.abs(F - h.now) < 0.001) return;
    /* too far off to see it bend */ h.now = F;
    const a = this.hose.geometry.attributes.position,
      p = this.lowers.position;
    for (let i = 0; i < a.count; i++) {
      const k = h.give[i],
        j = i * 3;
      a.array[j] = h.from[j] + F * h.sway[i];
      a.array[j + 1] = h.from[j + 1] + p.y * k;
      a.array[j + 2] = h.from[j + 2] + p.z * k;
    }
    a.needsUpdate = true;
  }
  /** see-through, for riders who can't be touched */
  ghost() {
    const seen = new Map();
    this.root.traverse((o) => {
      if (!o.isMesh) return;
      const thin = (m) => {
        if (!seen.has(m)) {
          const c = m.clone();
          c.alphaHash = true;
          c.opacity = 0.5;
          seen.set(m, c);
        }
        return seen.get(m);
      };
      o.material = Array.isArray(o.material) ? o.material.map(thin) : thin(o.material);
      o.castShadow = false;
    });
  }
  /** Where the shock and what drives it are with the swingarm turned by `a`. Horst: axle up -> seatstay up -> rocker turns -> shock squeezed. */
  _shock(a) {
    const X = V(1, 0, 0),
      K = this.linkage,
      out = { from: (this.shock || K).mount };
    if (K) {
      const axle = (out.axle = this.axle.clone().applyAxisAngle(X, a).add(PIVOT)),
        S = (out.S = joint(axle, K.pivot, ...this.stayL, V(0, 1, -0.2), V(0, 0, 0)));
      out.turn = Math.atan2(S.z - K.pivot.z, S.y - K.pivot.y) - this.stayA;
      out.eye = K.eye.clone().sub(K.pivot).applyAxisAngle(X, out.turn).add(K.pivot);
      if (K.arm) {
        out.line = out.from.clone().sub(out.eye).normalize();
        out.end = out.eye.clone().addScaledVector(out.line, K.arm);
        out.ring = out.end.clone().addScaledVector(out.line, 0.012);
      } else {
        out.from = out.eye;
        out.end = K.mount;
        out.line = out.from.clone().sub(out.end).normalize();
        out.ring = out.end.clone().addScaledVector(out.line, 0.034);
      }
    } // the ring: a rubber band on the shaft that shows how far it went
    else out.end = this.shock.eye.clone().applyAxisAngle(X, a).add(PIVOT);
    const l = out.from.distanceTo(out.end);
    out.mid = out.from.clone().lerp(out.end, Math.min(K ? 0.118 : this.shock.can, l - 0.008) / l);
    return out;
  }
  _suspension(r, dt) {
    const on = r.state === 'ride',
      hit = Math.max(0, r.bump - this.lastBump);
    this.lastBump = r.bump;
    this.hits.length = 0;
    if (on && hit > 0.02) {
      this.sf.v += hit * 5.5;
      this.hits.push({ end: 'front', v: hit * 5.5 });
      this.late.push({ t: Math.min(0.3, 1.4 / Math.max(r.v, 3)), hit });
    } // front wheel first, rear a wheelbase later
    this.late = this.late.filter((h) => {
      if ((h.t -= dt) > 0) return true;
      this.sr.v += h.hit * 5.5;
      this.hits.push({ end: 'rear', v: h.hit * 5.5 });
      return false;
    });
    const chatter =
        on && !r.air ? ({ rock: 0.05, grass: 0.035, mud: 0.012 }[r.surface] || 0.006) * Math.min(1, r.v / 6) : 0,
      nf = noise(r.s * 1.9, 3) * chatter,
      nr = noise(r.s * 1.9 - 2.2, 3) * chatter;
    for (let t = dt; t > 1e-5; t -= 1 / 120) {
      const h = Math.min(t, 1 / 120);
      this.sf.step(h, 0.04 + nf);
      this.sr.step(h, 0.04 + nr);
    } // the small stuff: rocks, roots and chatter
    // the big movements come straight from the physics
    const go = on ? 1 : 0,
      F =
        clamp(((r.susF ?? 0.035) / GEO.scale) * go + this.sf.c - Math.min(0.04, this.sf.max), 0, this.sf.max * 0.8) -
        LIFT,
      B =
        clamp(((r.susR ?? 0.035) / GEO.scale) * go + this.sr.c - Math.min(0.04, this.sr.max), 0, this.sr.max * 0.9) -
        LIFT,
      was = this.at || [F, B],
      vf = dt ? (F - was[0]) / dt : 0,
      vr = dt ? (B - was[1]) / dt : 0;
    this.at = [F, B];
    this.work = on ? (Math.abs(vf) + (this.hard ? 0 : Math.abs(vr))) * 0.7 : 0;
    this.rest = (this.rest || 0) - dt;
    if (on && this.rest <= 0 && Math.max(vf, vr) > 0.7) {
      this.rest = 0.16;
      this.hits.push({ end: vf > vr ? 'front' : 'rear', v: Math.max(vf, vr) });
    }
    if (on && r.thuds !== this.thuds && this.thuds != null) this.hits.push({ end: 'bottom', v: 2 });
    this.thuds = r.thuds;
    this.sag = (B * FRONT.z - F * REAR.z) / BASE;
    this.sprung.position.y = -this.sag;
    this.sprung.rotation.x = (F - B) / BASE;
    this.swing.rotation.x = Math.asin(clamp(B / ARM, -0.5, 0.5));
    this.lowers.position.copy(AXIS).multiplyScalar(F / AXIS.y);
    this._hose(F);
    if (!this.hard) {
      const { from, mid, end, axle, S, turn, eye, line, ring } = this._shock(this.swing.rotation.x);
      if (this.linkage) {
        this.rocker.rotation.x = turn;
        for (const { m, x } of this.stays) place(m, V(x, axle.y, axle.z), V(x * 0.79, S.y, S.z));
        if (this.yoke) {
          this.yoke.position.copy(eye);
          this.yoke.quaternion.setFromUnitVectors(UP, line);
        }
        this.band.position.copy(ring);
        this.band.quaternion.setFromUnitVectors(UP, line);
      }
      place(this.can, from, mid);
      if (this.coil) {
        place(this.coil, from.clone().lerp(end, 0.14), from.clone().lerp(end, 0.87));
      }
      place(this.shaft, mid, end);
    }
    this.post.position.set(0, -0.15, 0.15 * LAY).multiplyScalar(this.drop || 0);
    this._chain(r, dt);
    for (const { m, from, to } of this.links || []) {
      place(
        m,
        to
          .clone()
          .applyAxisAngle(V(1, 0, 0), this.swing.rotation.x)
          .add(PIVOT),
        from,
      );
    }
  }

  update(r, dt) {
    fit(this.build);
    const { root, bike } = this,
      { body, p, q } = this.fig,
      st = r.state,
      on = st === 'ride',
      stage = st === 'crash' ? r.stage || 'tumble' : '',
      k = stage ? clamp((r.stageT || 0) / fallTime(r, stage), 0, 1) : 0,
      raised = stage === 'run' || stage === 'jump' ? 1 : stage === 'fetch' ? smooth((k - 0.5) / 0.5) : 0,
      seat = stage === 'jump' ? smooth(k / 0.8) : 0;
    if (!stage) this.rag = null;
    else if (!this.rag) {
      body.updateWorldMatrix(true, false);
      this.rag = new Ragdoll(this.fig, r, GEO.scale, CLIPPED(r.t.course?.kind));
      this.laid = null;
    }
    // stopped, or nearly: one foot on the ground and the bike leaning a little that way. Rivals and friends have no say in it, so theirs goes by speed
    // Balancing on the spot comes first, feet up and level, the bars turned and the bike rocking under them
    const poised = on && !r.air && r.poise > 0,
      halt = on && !r.air && !poised && (r.dab ?? (r.v < 1.1 && !r.pedalling ? 1 : 0));
    this.poise = lerp(this.poise || 0, poised ? 1 : 0, Math.min(1, dt * 7));
    this.rock = (this.rock || (r.number || r.slot || 0) * 1.7) + dt;
    const rock = this.poise * (Math.sin(this.rock * 2.3) + 0.5 * Math.sin(this.rock * 5.1));
    if (halt) this.dabSide = halt;
    this.dab = lerp(this.dab || 0, halt ? 1 : 0, Math.min(1, dt * 9));
    const nod = on ? nosing(r) : 0; // tipping over the front wheel lifts the rear one, and the other way round
    root.position.set(
      r.x,
      r.y + r.bump * 0.06 * Math.abs(Math.sin(performance.now() * 0.03)) + Math.abs(Math.sin(nod)) * 0.7,
      r.z,
    );
    root.rotation.set(
      -r.pitch - r.bump * 0.04 + nod,
      r.yaw + (r.whipA || 0) * 0.12,
      on
        ? clamp(-leant(r.lean) + going(r), -OVER.falling, OVER.falling) -
            0.13 * this.dab * (this.dabSide || 1) +
            0.035 * rock +
            (r.saveT > 0 ? Math.sin(r.saveT * 15) * 0.2 * smooth(r.saveT) * -(r.saveSide || 1) : 0)
        : 0,
    ); // plus the whip, and how far they are tipping over
    this._suspension(r, dt);
    // wheel change: a stand lifts the front while the mechanic swaps the wheel (see mechanic.js)
    const job = st === 'service' ? r.stateT : -1,
      lift = job < 0 ? 0 : smooth((job - 1.2) / 0.4) * (1 - smooth((job - 5.3) / 0.4)) * 0.2,
      snapped = r.flat === 'chain',
      done = st === 'run' ? (r.mend || 0) / mendTime(r) : 0,
      limp = r.limp === true ? r.flat : r.limp,
      flat =
        (limp && (st !== 'run' || snapped)) ||
        (!snapped && ((st === 'run' && done < 0.82) || (job >= 0 && job < JOB.off)));
    for (const m of this.chain)
      m.visible = !(snapped && ((st === 'run' && done < 0.6) || (job >= 0 && job < JOB.fitted)));
    const back = ((snapped && limp) || r.flat) !== 'front',
      out = !snapped && job >= JOB.off && job < JOB.fitted;
    this.jobHub = back ? this.rearHub : this.hub;
    const upturned = st === 'run' && !snapped,
      empty = upturned ? 1 - smooth((done - 0.42) / 0.4) : 1; // the pump fills it bit by bit
    this.soft = [];
    for (const [h, y, mine, w] of [
      [this.hub, FRONT.y - HEAD.y, !back, this.front],
      [this.rearHub, REAR.y - PIVOT.y, back, this.rear],
    ]) {
      const f = flat && mine ? empty : r.leak && on ? r.sag(h === this.hub ? 'front' : 'rear') : 0;
      h.visible = !(out && mine);
      h.position.y = y - (upturned ? 0 : FLAT.drop * f); // the rim comes down, the wheel itself keeps its shape
      this.soft.push([w, f, !upturned && st !== 'crash']);
    }
    this.over = clamp((this.over || 0) + (r.mending && done < 0.93 ? 1.5 : -1.5) * dt, 0, 1);
    if (r.mending && done > 0.82 && done < 0.92) this.spin += dt * 11; // a test spin
    if (job > JOB.fitted)
      this.spin += dt * 13 * smooth((job - JOB.fitted - 0.5) / 0.3) * (1 - smooth((job - 4.9) / 0.5));
    this.roll += (r.v * dt) / R;
    this.rear.rotation.x = this.roll + (back ? this.spin : 0);
    this.front.rotation.x = this.roll + (back ? 0 : this.spin);
    this.tail = (this.tail || 0) + ((r.wheelspin || 0) * dt) / R;
    this.rear.rotation.x += this.tail;
    for (const [w, f, down] of this.soft) deflate(w, f, down);
    // bars turn as far as the corner needs: a lot at walking pace, a touch at speed, and into the slide when the tail steps out
    const bars = !on
      ? 0
      : clamp(
          (r.v > 0.8 ? Math.atan((1.4 * (r.w || 0)) / r.v) : r.steer * 0.5) * 1.15 +
            (r.sliding === 'rear' ? Math.atan(r.vl / Math.max(r.v, 2)) * 1.2 : 0),
          -0.65,
          0.65,
        ) +
        this.poise * 0.13 +
        rock * 0.07 -
        (on ? (r.whipA || 0) * 0.62 : 0);
    this.turn = lerp(
      this.turn,
      bars + (on ? knocked(r) * 1.1 : 0) + (on ? Math.sin(r.stateT * 34) * 0.32 * (r.twitch || 0) : 0),
      Math.min(1, dt * 14),
    );
    this.fork.quaternion.setFromAxisAngle(AXIS, this.turn);
    // at speed the bike is pushed down into the turn while the rider stays more upright over it
    this.dip = lerp(this.dip || 0, on && !r.air ? pushed(r.lean) * smooth((r.v - 3.5) / 4) : 0, Math.min(1, dt * 9));
    // --- where the bike and body are, relative to each other
    const fall = stage ? smooth(r.stateT / 0.36) * (1 - raised) : 0,
      wheeled = st === 'run' ? 1 : raised * (1 - seat),
      sway = r.sprinting && on ? Math.sin(r.crank) * 0.13 : 0,
      whip = on ? r.whipA || 0 : 0,
      shove = on ? r.shove || 0 : 0,
      tip = sway - this.dip - whip * 0.95 + shove * 0.12;
    bike.rotation.set(
      (back ? lift : -lift) + Math.abs(whip) * 0.1,
      whip * 0.72,
      fall * -1.38 * r.fallSide + tip + wheeled * 0.1,
    );
    bike.position.set(-0.3 * wheeled, lift * (back ? 0.64 : 0.56) + fall * 0.1, 0);
    // a whip turns the bike about the rider's hips, not about its tyres: the wheels swing out to the side and up, the bars stay in the hands
    if (whip) bike.position.add(tmp.set(0, 0.98, 0.02)).sub(tmp2.set(0, 0.98, 0.02).applyEuler(bike.rotation));
    if (this.over > 0) {
      const a = smooth(this.over) * Math.PI;
      bike.rotation.set(0, 0, a);
      bike.position.set(-0.3, 0.36 * Math.sin(a) + (1.03 * (1 - Math.cos(a))) / 2, 0);
    } // turned over to stand on its bars and saddle
    body.rotation.set(fall * 1.45, 0, fall * -0.3 * r.fallSide + shove * 0.24);
    body.position.set(
      fall * 0.75 * r.fallSide + (st === 'run' ? 0.33 : st === 'service' ? 0.55 : 0),
      fall * 0.16 - (on ? this.sag : 0),
      fall * 0.75 + (st !== 'service' ? 0 : back ? 0.3 : -0.16),
    );
    if (st === 'crash' && r.flip) {
      // over the bars: the bike somersaults
      const u = clamp(r.stateT / 0.75, 0, 1),
        a = smooth(u) * Math.PI * 2,
        arc = Math.sin(u * Math.PI),
        lie = smooth((u - 0.6) / 0.4),
        up = 1 - raised;
      bike.rotation.set(a, 0, lie * up * -1.38 * r.fallSide);
      bike.position.set(0, 0.62 * (1 - Math.cos(a)) + arc * 0.2, -Math.sin(a) * 0.3);
    }
    // nobody has hold of it: the bike tumbles by itself until the rider picks it up
    if (stage === 'tumble' && !this.loose) {
      bike.rotation.set(0, 0, 0);
      bike.position.set(0, 0, 0);
      this.loose = new LooseBike(
        bike,
        r,
        GEO.scale,
        { front: FRONT, rear: REAR, bars: BAR, saddle: V(0, 0.9, seatAt(0.92).z), crank: BB },
        R,
      );
    } else if (!stage || raised >= 1) this.loose = null;
    if (this.loose) {
      const L = this.loose;
      if (!raised) {
        L.step(dt, r);
        if (L.knock) this.hits.push({ end: 'bottom', v: Math.min(2, L.knock * 0.5) });
      }
      bike.rotation.set(0, 0, 0.1 * raised);
      bike.position.set(-0.3 * raised, 0, 0);
      L.pose(bike, root, raised);
      this.front.rotation.x = this.rollF = (this.rollF ?? this.roll) + L.roll[0] * dt;
      this.rear.rotation.x = this.rollR = (this.rollR ?? this.roll) + L.roll[1] * dt;
      const flop =
        (r.fallSide || 1) *
        (0.55 + 0.5 * Math.sin(Math.min(L.age, 1.4) * 7) * Math.exp(-L.age * 1.8)) *
        smooth(L.age / 0.3) *
        (1 - raised);
      this.fork.quaternion.setFromAxisAngle(AXIS, (this.turn = flop));
    } else this.rollF = this.rollR = undefined;
    // --- pose
    const rough = r.bump > 0.2 || r.air || r.braking,
      pose = !on
        ? POSES.foot
        : r.sprinting
          ? POSES.stand
          : rough || poised || (!r.pedalling && r.v > 5) || r.pitch < -0.13 || this.build === 'dh'
            ? POSES.attack
            : POSES.seated; // a downhill saddle is too low to pedal from
    q.hip.copy(pose.hip);
    q.chest.copy(pose.chest);
    q.head.copy(pose.head);
    // Out of the saddle the rear wheel drives the bike and the rider is carried along by it: the body rises over the pedals a moment after the push, never ahead of it, and drops onto whichever leg is pushing
    this.up = lerp(this.up || 0, pose === POSES.stand ? 1 : 0, Math.min(1, dt * 3));
    if (pose === POSES.stand) {
      const late = 1 - this.up,
        fast = smooth((r.v - 1.5) / 4),
        side = Math.sin(r.crank),
        push = 0.5 - 0.5 * Math.cos(r.crank * 2);
      q.hip.z -= 0.13 * fast + 0.11 * late;
      q.chest.z -= 0.07 * fast + 0.05 * late;
      q.head.z -= 0.04 * fast + 0.03 * late;
      q.hip.y -= 0.03 * push + 0.05 * late;
      q.chest.y -= 0.02 * push + 0.09 * late;
      q.head.y -= 0.014 * push + 0.11 * late;
      q.hip.x += 0.03 * side;
      q.chest.x += 0.022 * side;
    }
    // saddle down: low and back. Saddle up: perched high and forward on the way down
    this.drop = lerp(
      this.drop || 0,
      this.build === 'dh' ? 1 : this.fixed || !on ? 0 : (r.low ?? (r.pedalling ? 0 : 1)),
      Math.min(1, dt * 8),
    );
    if (pose === POSES.attack) {
      const tk = r.crouch || 0;
      q.chest.y -= tk * 0.1;
      q.chest.z += tk * 0.03;
      q.head.y -= tk * 0.11;
      q.head.z += tk * 0.02;
      q.hip.z -= tk * 0.03;
      const lo = this.fixed ? -1 : this.drop;
      q.hip.y -= lo * 0.07;
      q.hip.z -= lo * 0.03;
      q.chest.y -= lo * 0.045;
      q.head.y -= lo * 0.04;
    }
    this.crouch = lerp(this.crouch, clamp(r.bump * 0.35, 0, 0.25), 0.3);
    q.hip.y -= this.crouch * 0.5;
    q.chest.y -= this.crouch;
    q.head.y -= this.crouch;
    // Coasting: pedals level, left foot forward. The further the bike leans into a turn, the lower the outside foot goes and the higher the inside one comes, clear of the ground. Back on the power, the feet catch up with the cranks.
    this.coast = on && !r.pedalling && (r.v > 2 || poised || halt) ? (this.coast || 0) + dt : 0;
    {
      const was = this.foot ?? r.crank,
        by = this.coast ? 0 : r.crank - (this.cranked ?? r.crank),
        low = smooth((Math.abs(r.lean) - 0.14) / 0.3) * smooth((r.v - 2.5) / 1.5),
        aim = this.coast > 0.12 ? (Math.PI / 2) * (1 - Math.sign(r.lean) * low) : this.coast ? was : r.crank;
      this.foot = !on
        ? r.crank
        : was +
          by +
          Math.atan2(Math.sin(aim - was - by), Math.cos(aim - was - by)) * Math.min(1, dt * (this.coast ? 9 : 14));
      this.cranked = r.crank;
    }
    const c = this.foot;
    this.crank.rotation.x = c + (snapped && job >= 0 ? this.spin * 0.5 : 0);
    q.chest.x = this.dip * -0.25;
    q.hip.x = this.dip * -0.3 - whip * 0.1;
    q.chest.x += whip * 0.05;
    q.head.x += whip * 0.07;
    q.head.x = this.dip * -0.35;
    {
      // a hard climb: chest down to the bars, hips on the nose of the saddle, and the whole upper body heaved over whichever leg is pushing. Steeper, slower and more tired means more of it
      const steep = on && r.pedalling && !r.sprinting && !r.air ? smooth((r.pitch - 0.05) / 0.15) : 0,
        load =
          0.6 +
          0.4 * clamp((80 - (r.cadence || 70)) / 40, 0, 1) +
          (r.tired || r.bonked || (r.stamina ?? 100) < 25 ? 0.3 : 0);
      this.grind = lerp(this.grind || 0, steep * load, Math.min(1, dt * 3));
      const g = this.grind;
      if (g > 0.01) {
        const s = Math.sin(c),
          push = 0.5 - 0.5 * Math.cos(c * 2);
        q.hip.x += 0.035 * s * g;
        q.hip.z += 0.035 * g;
        q.hip.y -= 0.008 * push * g;
        q.chest.x += 0.1 * s * g;
        q.chest.y -= (0.045 + 0.022 * push) * g;
        q.chest.z += 0.045 * g;
        q.head.x += 0.07 * s * g;
        q.head.y -= (0.05 + 0.03 * push) * g;
        q.head.z += (0.04 + 0.018 * push) * g;
      }
    }
    if (on && r.body) {
      // the body has weight of its own: thrown forward by the brakes, sideways by a slide, down into the bike by a landing, and staying level while a rock pushes the bike up under it
      const m = r.body,
        k = 1 / GEO.scale,
        low = r.limbR || 0,
        up = r.limbF || 0,
        flex = (this.flex = lerp(this.flex || 0, Math.max(low, up), Math.min(1, dt * 40))),
        y = m.y * k,
        wide = clamp(m.x, -0.22, 0.22) * k,
        on2 = pose === POSES.seated ? 0.35 : 1;
      q.hip.x += wide;
      q.chest.x += wide * 1.3;
      q.head.x += wide * 1.4;
      q.hip.z += m.z * 0.8 * k * on2;
      q.chest.z += m.z * 0.85 * k;
      q.head.z += m.z * 1.05 * k;
      q.hip.y += Math.min(y * 0.8, 0.05) - low * 0.7 * k;
      q.chest.y += Math.min(y, 0.06) - lerp(low, up, 0.7) * 0.8 * k - Math.max(0, m.z) * 0.25;
      q.head.y += Math.min(y, 0.06) - flex * 0.7 * k - Math.max(0, m.z) * 0.3;
      this.lost = lerp(this.lost || 0, smooth(((r.loose || 0) - 0.4) / 0.45), Math.min(1, dt * 12));
      if (this.lost > 0.01) {
        const w = Math.sin(r.stateT * 19),
          l = this.lost;
        q.hip.y += 0.13 * l;
        q.hip.z -= 0.1 * l;
        q.hip.x += w * 0.05 * l;
        q.chest.y += 0.05 * l;
        q.head.y += 0.04 * l + w * 0.02 * l;
      } // barely hanging on: hips thrown up, only the hands still there
    } else this.lost = 0;
    const held = stage ? [0, 0] : [1, 1];
    root.updateWorldMatrix(true, true); // how firmly each hand has the bar
    if (stage) this._fallen(r, dt, stage, k, raised, held);
    else if (on) {
      this._grip(1, q.h0);
      this._grip(-1, q.h1);
      this._pedal(1, q.f0);
      this._pedal(-1, q.f1);
      if (this.lost > 0.01) {
        const l = this.lost,
          w = Math.sin(r.stateT * 15);
        (r.body.x > 0 ? q.f0 : q.f1).add(tmp.set((r.body.x > 0 ? 1 : -1) * 0.2 * l, (0.1 + w * 0.05) * l, -0.26 * l));
      } // one foot blown off its pedal
      if (this.dab > 0.01) {
        const l = smooth(this.dab),
          sd = this.dabSide || 1;
        (sd > 0 ? q.f0 : q.f1).lerp(tmp.set(sd * 0.34, 0.11 + 0.12 * Math.sin(l * Math.PI), 0.1), l);
        q.hip.x += sd * 0.09 * l;
        q.hip.y -= 0.1 * l;
        q.hip.z += 0.14 * l;
        q.chest.x += sd * 0.03 * l;
      } // off the saddle, a foot on the ground
      if (r.saveT > 0) {
        // fighting for it: a foot stabs at the ground, hips swing out the other way, elbows up
        const t = 1.15 - r.saveT,
          l = smooth(t / 0.1) * smooth(r.saveT / 0.4),
          sd = r.saveSide || 1,
          over = r.saveOver ? 1 : 0;
        (sd > 0 ? q.f0 : q.f1).lerp(
          tmp.set(sd * (0.4 + 0.06 * Math.sin(t * 13)), 0.1 + 0.1 * Math.max(0, Math.sin(t * 13)), 0.16 - t * 0.35),
          l,
        );
        if (over) (sd > 0 ? q.f1 : q.f0).lerp(tmp.set(-sd * 0.3, 0.62, -0.5), l * 0.8);
        q.hip.x -= sd * 0.16 * l;
        q.hip.y += (0.05 + 0.12 * over) * l;
        q.hip.z += (over ? 0.3 * Math.cos(t * 3.2) : -0.06) * l;
        q.chest.x += sd * 0.1 * l * Math.cos(t * 9);
        q.chest.y += 0.05 * l;
        q.head.x += sd * 0.07 * l * Math.cos(t * 9 - 0.6);
        q.head.y += 0.05 * l;
      }
      if (r.action) {
        const a = smooth(r.actionT / 0.25) * (1 - smooth((r.actionT - TIMES[r.action] + 0.25) / 0.25));
        this.sip = a;
        const { mouth, dir } = this._mouth(r);
        q.h1.lerp(mouth.addScaledVector(dir, r.action === 'drink' ? 0.135 : 0.08), a);
        held[1] = 1 - a;
      } else this.sip = 0;
      // the finish. Won with time in hand: sit up, hands off the bars, arms wide
      const look = r.joy > 0 && r.mood === 'look';
      if (look) this.side = r.lookSide || 1;
      this.peek = lerp(this.peek || 0, look ? 1 : 0, Math.min(1, dt * 9));
      if (this.peek > 0.01) {
        const k = smooth(this.peek),
          s = this.side;
        q.chest.x += 0.05 * s * k;
        q.chest.y += 0.05 * k;
        q.head.x += 0.1 * s * k;
        q.head.y += 0.06 * k;
        q.head.z -= 0.07 * k;
      } // first a look back over the shoulder: anyone there?
      this.joy = lerp(this.joy || 0, r.joy > 0 && !look ? 1 : 0, Math.min(1, dt * 7));
      const j = this.joy > 0.01 ? smooth(this.joy) : 0;
      if (r.joy > 0 && !look) this.joyT = r.joy;
      const t = this.joyT || 0;
      if (j && r.mood === 'angry') {
        // so close: a fist on the bars, twice, then a slow shake of a hanging head
        const beat = t < 1.3 ? Math.abs(Math.sin(((t - 0.1) / 0.6) * Math.PI)) : 0,
          off = j * smooth(beat * 2.5),
          shake = Math.sin(t * 9) * 0.05 * smooth((t - 1.1) / 0.3);
        q.hip.lerp(tmp.set(0, 1.0, -0.22), j);
        q.chest.y += 0.07 * j * beat;
        q.head.y -= 0.1 * j * (1 - beat);
        q.head.x += shake * j;
        q.h0.lerp(tmp.set(0.3, 1.36, 0.3), off * beat);
        held[0] *= 1 - off;
      } else if (j && r.mood === 'yes') {
        // yess! one arm, elbow bent, pulled in hard
        const pull = Math.max(0, Math.sin(((t - 0.15) / 0.5) * Math.PI)) * (t < 1.7 ? 1 : 0);
        q.hip.lerp(tmp.set(0, 1.02, -0.23), j);
        q.chest.lerp(tmp.set(-0.02, 1.4 - pull * 0.05, -0.02), j);
        q.head.lerp(tmp.set(-0.02, 1.66 - pull * 0.07, 0.1), j);
        q.h0.lerp(tmp.set(0.36, 1.52 - pull * 0.36, 0.34 - pull * 0.16), j);
        held[0] *= 1 - j;
      } else if (j) {
        const pump = Math.sin(t * 7) * 0.05;
        q.hip.lerp(tmp.set(0, 1.03, -0.24), j);
        q.chest.lerp(tmp.set(0, 1.5, -0.13), j);
        q.head.lerp(tmp.set(0, 1.76, -0.08), j);
        q.h0.lerp(tmp.set(0.76, 1.74 + pump, -0.02), j);
        q.h1.lerp(tmp.set(-0.76, 1.74 + pump, -0.02), j);
        held[0] *= 1 - j;
        held[1] *= 1 - j;
      }
    } else if (st === 'run' && r.mending) this._mending(r, dt, done, back, snapped, held);
    else if (st === 'run') {
      const a = Math.min(1, r.v / 3);
      q.hip.y += Math.abs(Math.sin(c)) * 0.06 * a;
      q.chest.z += 0.12 * a;
      q.head.z += 0.14 * a;
      q.h0.set(0.25, 1.1 + Math.cos(c) * 0.1 * a, 0.25 + Math.sin(c) * 0.25 * a);
      this._grip(1, q.h1);
      held[0] = 0;
      [
        [q.f0, c, 0.1],
        [q.f1, c + Math.PI, -0.1],
      ].forEach(([f, t, x]) => f.set(x, 0.05 + Math.max(0, Math.cos(t)) * 0.28 * a, Math.sin(t) * 0.38 * a));
    } else if (st === 'service') {
      // one hand on the bar, catching breath
      const w = Math.abs(Math.sin(r.stateT * 2.6)) * 0.03;
      q.chest.y -= w;
      q.head.y -= w;
      q.h0.set(0.27, 1.02, 0.16);
      this._grip(1, q.h1);
      held[0] = 0;
      q.f0.set(0.13, 0.05, -0.06);
      q.f1.set(-0.1, 0.05, 0);
    }
    this.fig.ease(dt);
    this.hold = clamp((this.hold ?? 1) + ((stage || r.mending) && !held[0] && !held[1] ? -9 : 5) * dt, 0, 1); // easing alone would trail behind the bars, so a hand that has hold of them goes exactly where they go
    const fork = this.fork
      .getWorldQuaternion(new THREE.Quaternion())
      .premultiply(body.getWorldQuaternion(new THREE.Quaternion()).invert());
    const level = this.fig.body
      .getWorldQuaternion(new THREE.Quaternion())
      .premultiply(this.sprung.getWorldQuaternion(new THREE.Quaternion()).invert());
    this.pedals.forEach((m, i) => {
      const k = i ? -1 : 1;
      m.position
        .set(k * 0.15, k * 0.17, 0)
        .applyAxisAngle(XAXIS, this.crank.rotation.x)
        .add(BB);
      m.quaternion.copy(level);
    });
    ['h0', 'h1'].forEach((n, i) => {
      p[n].lerp(q[n], this.hold);
      this.fig.hand[i].quaternion.identity().slerp(fork, held[i] * this.hold);
      // the front brake is on the left, the rear on the right
      const want = on && !stage ? +((i ? r.levR : r.levF) ?? r.braking ?? 0) : 0,
        k = (this.squeezed[i] = lerp(this.squeezed[i], want, Math.min(1, dt * 16)));
      this.lever[i].rotation.y = (i ? -1 : 1) * 0.24 * k;
      this.fig.squeeze(i, held[i] * this.hold, k);
    });
    if (on) for (const n of ['f0', 'f1']) p[n].lerp(q[n], this.hold);
    for (let n = 0; n < 3; n++)
      ['h0', 'h1'].forEach((h, i) => {
        const pull = held[i] * this.hold;
        if (!pull) return;
        const sd = i ? -1 : 1;
        tmp.set(p.chest.x + sd * this.half, p.chest.y - 0.035, p.chest.z).sub(p[h]);
        const far = tmp.length() - 0.6;
        if (far > 0) {
          tmp.setLength(far * pull);
          p.chest.sub(tmp);
          p.head.sub(tmp);
        }
      }); // out of reach: the shoulders come to the bar, never the hand off it
    this.fig.carry(r.snacks ?? (r.energy > 66 ? 2 : r.energy > 38 ? 1 : 0)); // rivals restock at feed zones too, so theirs follow their energy
    this.glance = lerp(this.glance || 0, on && !stage ? cornering(r) : 0, Math.min(1, dt * 7));
    this.nod = -root.rotation.x * 0.6 - (r.action === 'drink' ? 0.42 : 0.06) * (this.sip || 0);
    this.fig.draw(this.nod, lerp(this.glance, 1.75 * (this.side || 1), on && this.peek > 0.01 ? smooth(this.peek) : 0));
    if (!r.mending) this.pump.visible = false;
    if (this.bottle) this.bottle.visible = r.action !== 'drink' || !on;
    for (const n in this.held) {
      const m = this.held[n];
      if (!(m.visible = on && r.action === n)) continue;
      const { mouth, dir } = this._mouth(r),
        far = n === 'drink' ? 0.135 : 0.08,
        a = this.sip;
      dir.lerp(tmp.set(-0.1, -1, 0.25).normalize(), (1 - a) * 0.9).normalize();
      m.quaternion.setFromUnitVectors(UP, dir);
      m.position
        .copy(p.h1)
        .addScaledVector(dir, -far)
        .lerp(mouth, a * a);
    }
  }
  /** Down on one knee beside the upturned bike: plug and pump the tyre, or join the chain */
  _mending(r, dt, done, back, snapped, held) {
    const { body, q, p } = this.fig,
      t = r.mend,
      down = smooth((this.over - 0.55) / 0.45),
      z = snapped ? REAR.z * 0.45 : (back ? REAR.z : FRONT.z) * 0.94,
      pump = !snapped && done > 0.42 && done < 0.82;
    body.rotation.set(0, (-Math.PI / 2) * down, 0);
    body.position.set(lerp(0.33, 0.3, down), 0, z * down);
    held[0] = held[1] = 0;
    q.hip.lerp(tmp.set(0, 0.56, -0.1), down);
    q.chest.lerp(tmp.set(0, 1.0, 0.12), down);
    q.head.lerp(tmp.set(0, 1.2, 0.24), down);
    q.f0.set(0.13, 0.05, 0.24 * down);
    q.f1.set(-0.13, 0.05 + 0.05 * down, -0.36 * down);
    const a = Math.sin(t * 5.2),
      c = Math.cos(t * 5.2),
      y = snapped ? 0.74 : 0.52;
    q.h0.set(0.12 + a * 0.04, lerp(1, y + c * 0.05, down), 0.3 + 0.2 * down);
    q.h1.set(-0.12 - c * 0.03, lerp(1, y + a * 0.04, down), 0.3 + 0.2 * down);
    if (pump) {
      const s = Math.pow(0.5 + 0.5 * Math.cos((t / 0.62) * Math.PI * 2), 0.8);
      q.h1.set(-0.06, 0.42, 0.5);
      q.h0.set(0.16 + s * 0.13, 0.5 + s * 0.06, 0.47);
      q.chest.y -= (1 - s) * 0.035;
      q.head.y -= (1 - s) * 0.035;
    } else if (done > 0.82) {
      q.h0.set(0.2, 0.6, 0.3);
      q.h1.set(-0.2, 0.6, 0.3);
      q.head.y += 0.03;
    }
    this.pump.visible = pump && down > 0.9;
    if (this.pump.visible) {
      place(this.pump, p.h1, p.h0);
    }
  }
  /** The rider after coming off: loose on the ground, up on their feet, over to the bike, running beside it, and a leap into the saddle */
  _fallen(r, dt, stage, k, raised, held) {
    const { root, rag, fig } = this,
      { body, q } = fig,
      S = GEO.scale,
      turn = root.getWorldQuaternion(new THREE.Quaternion()),
      upright = (yaw) => new THREE.Quaternion().setFromAxisAngle(UP, yaw),
      floor = (v) => r.t.ground(v.x, v.z, r.s);
    const stride = (c, a, run = 0) => {
      const lean = 0.12 + 0.2 * run; // running: leaning into it, longer steps, knees and elbows up
      q.hip.y += Math.abs(Math.sin(c)) * (0.06 + 0.03 * run) * a;
      q.chest.z += lean * a;
      q.head.z += lean * 1.15 * a;
      q.h0.set(0.25, 1.1 + 0.08 * run + Math.cos(c) * 0.1 * a, 0.1 + 0.15 * a + Math.sin(c) * (0.25 + 0.08 * run) * a);
      q.h1.set(-0.25, 1.1 + 0.08 * run - Math.cos(c) * 0.1 * a, 0.1 + 0.15 * a - Math.sin(c) * (0.25 + 0.08 * run) * a);
      [
        [q.f0, c, 0.1],
        [q.f1, c + Math.PI, -0.1],
      ].forEach(([f, t, x]) =>
        f.set(x, 0.05 + Math.max(0, Math.cos(t)) * (0.28 + 0.16 * run) * a, Math.sin(t) * (0.38 + 0.12 * run) * a),
      );
    };
    if (stage === 'tumble') {
      rag.step(
        dt,
        r,
        this.loose && this.loose.points.slice(2, 4).map((o) => o.at),
        rag.clips &&
          this.loose &&
          [1, -1].map((q) => {
            const v = this.crank.localToWorld(V(q * 0.15, q * 0.17, 0));
            v.y += 0.03;
            return v;
          }),
      );
      if (this.loose && rag.tug.lengthSq()) this.loose.vel.addScaledVector(rag.tug, Math.min(0.3, dt * 9));
      for (; rag.popped > 0; rag.popped--) this.hits.push({ end: 'clip', v: 1 });
      if (rag.struck) {
        r.smack = Math.max(r.smack || 0, rag.struck);
        rag.struck = 0;
      }
      rag.pose(fig, root);
      return;
    } // clipped in, bike and rider drag each other along
    if (!rag.hip && (stage === 'rise' || stage === 'fetch')) rag.pose(fig, root);
    const beside = root.localToWorld(V(0.33, 0, 0));
    if (this.loose) {
      const m = this.loose.pos,
        c = root.getWorldPosition(V(0, 0, 0));
      beside.x += (m.x - c.x) * (1 - raised);
      beside.z += (m.z - c.z) * (1 - raised);
    }
    if (rag.hip) this.laid ||= { turn: rag.turn.clone(), hip: rag.hip.clone() };
    const rest = this.laid,
      yaw = rest ? Math.atan2(beside.x - rest.hip.x, beside.z - rest.hip.z) : 0; // no rest when only jumping back on after a repair
    if (stage === 'rise' && rest && !r.remote) {
      const up = root.localToWorld(V(0.33, 0, 0)),
        leg = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
      r.apart = leg(rest.hip, beside) + leg(beside, up);
    } // to where the bike lies, and with it to where it is stood up
    if (stage === 'rise') {
      // roll onto a knee, push up, stand
      const crouch = Math.sin(clamp(k / 0.85, 0, 1) * Math.PI) * 0.75,
        a = smooth(k / 0.7),
        high = lerp(fig.p.hip.y, 0.95 - crouch * 0.4, 0.35),
        hip = rest.hip.clone();
      q.hip.y -= crouch * 0.4;
      q.chest.y -= crouch * 0.55;
      q.chest.z += crouch * 0.3;
      q.head.y -= crouch * 0.5;
      q.head.z += crouch * 0.35;
      q.f0.set(0.14, 0.05, 0.16 * crouch);
      q.f1.set(-0.14, 0.05, -0.22 * crouch);
      q.h0.set(0.24, 0.9 - crouch * 0.3, 0.2 + crouch * 0.2);
      q.h1.set(-0.24, 0.9 - crouch * 0.45, 0.2 + crouch * 0.3);
      hip.y = lerp(rest.hip.y, floor(rest.hip) + high * S, a);
      setBody(body, root, rest.turn.clone().slerp(upright(yaw), a), hip, fig.p.hip.y, S);
      return;
    }
    if (stage === 'fetch') {
      // over to the bike, bend, pull it up
      const a = smooth(k / 0.7),
        at = rest.hip.clone().lerp(beside, a),
        far = Math.hypot(beside.x - rest.hip.x, beside.z - rest.hip.z),
        align = smooth((k - 0.45) / 0.35),
        bend = Math.sin(clamp((k - 0.5) / 0.5, 0, 1) * Math.PI);
      at.y = lerp(floor(at), beside.y, align);
      stride(a * far * 2.4, clamp(far / 1.5, 0.3, 1) * (1 - align), clamp(far - 0.8, 0, 1));
      q.chest.y -= bend * 0.2;
      q.chest.z += bend * 0.2;
      q.head.y -= bend * 0.22;
      q.head.z += bend * 0.28;
      setBody(body, root, upright(yaw).slerp(turn, align), at, 0, S);
      if (raised > 0.3) {
        this._grip(1, q.h1);
        held[1] = 1;
      }
      return;
    }
    const c = r.crank;
    stride(c, Math.min(1, r.v / 2.6), clamp((r.v - 2) / 1.6, 0, 1));
    body.quaternion.identity();
    body.position.set(0.33, 0, 0);
    body.updateWorldMatrix(false, false);
    this._grip(1, q.h1);
    held[1] = 1;
    if (stage === 'jump') {
      // off the left foot, right leg over the back, into the saddle
      const j = smooth(k / 0.8),
        air = Math.sin(clamp(k / 0.8, 0, 1) * Math.PI),
        P = POSES.seated;
      body.position.set(0.33 * (1 - j), air * 0.2 - j * this.sag, 0);
      body.updateWorldMatrix(false, false);
      q.hip.lerp(P.hip, j);
      q.hip.y += air * 0.14;
      q.chest.lerp(P.chest, j);
      q.head.lerp(P.head, j);
      const foot = V(0, 0, 0);
      this._pedal(1, foot);
      q.f0.lerp(foot, smooth((k - 0.25) / 0.5));
      this._pedal(-1, foot);
      q.f1.lerp(foot, smooth((k - 0.4) / 0.4));
      q.f1.y += air * 0.55;
      q.f1.z -= air * 0.5;
      this._grip(1, q.h0);
      if (k > 0.35) {
        held[0] = 1;
        const s = smooth((k - 0.35) / 0.3);
        this._grip(-1, foot);
        q.h1.lerp(foot, s);
      } else {
        q.h0.lerp(V(0.3, 1.2, 0.3), 1 - k / 0.35);
      }
    }
  }
  /** lays the links along the loop, meeting end to end, and moves them on as the cranks turn */
  _chain(r, dt) {
    const gear =
        (r.gear ?? this.build === 'dh') ? clamp(Math.round(r.v * 0.5), 0, 5) : clamp(Math.round(r.v * 0.95), 0, 11),
      cogAt = this.build === 'dh' ? SIX : COG;
    this.reach = lerp(this.reach, gear, Math.min(1, dt * 13));
    this.cog = lerp(this.cog, this.reach, Math.min(1, dt * 6)); // the derailleur swings across first, then the chain climbs over cog by cog
    const [cr, cx] = cogAt(this.reach),
      [or, ox] = cogAt(this.cog),
      turn = this.swing.rotation.x,
      at = (v) => v.clone().add(this.axle).applyAxisAngle(XAXIS, turn).add(PIVOT),
      A = at(V(0, 0, 0)),
      T = at(TOP),
      B = at(LOWER);
    this.mech.position.x = this.axle.x + cx - TOP.x;
    place(
      this.mechArm,
      this.axle.clone().add(V(-0.112, -0.012, -0.016)),
      this.axle
        .clone()
        .add(TOP)
        .add(V(cx - TOP.x - 0.013, 0.006, -0.004)),
    );
    this.chain[0].visible &&= !(this.far > 45);
    if (this.far > 25) return; // links too small to see from here
    const { pts, len } = loop([
        [BB.z, BB.y, RING, -0.072, 1],
        [A.z, A.y, or, ox, 1, [cr, cx]],
        [T.z, T.y, 0.02, cx, -1],
        [B.z, B.y, 0.02, cx, 1],
      ]),
      step = len / LINKS_N,
      chain = this.chain[0];
    let k = 0;
    const phase = (((-(this.foot ?? r.crank ?? 0) * RING) % (2 * step)) + 2 * step) % (2 * step),
      point = (d, out) => {
        d %= len;
        if (d < pts[k][3]) k = 0;
        while (k < pts.length - 2 && pts[k + 1][3] < d) k++;
        const p = pts[k],
          n = pts[k + 1],
          f = (d - p[3]) / Math.max(1e-6, n[3] - p[3]);
        return out.set(p[0] + (n[0] - p[0]) * f, p[1] + (n[1] - p[1]) * f, p[2] + (n[2] - p[2]) * f);
      };
    const a = V(0, 0, 0),
      b = V(0, 0, 0),
      mid = V(0, 0, 0),
      dir = V(0, 0, 0),
      size = V(0, 0, 0);
    point(phase, a);
    for (let i = 0; i < LINKS_N; i++) {
      point(phase + (i + 1) * step, b);
      dir.copy(b).sub(a);
      const l = dir.length() || 0.001;
      qx.setFromUnitVectors(UP, dir.divideScalar(l));
      size.set(i % 2 ? 0.0052 : 0.0074, l + 0.003, i % 2 ? 0.0095 : 0.0115);
      chain.setMatrixAt(i, m4.compose(mid.copy(a).add(b).multiplyScalar(0.5), qx, size));
      a.copy(b);
    }
    chain.instanceMatrix.needsUpdate = true;
  }
  /** where the lips are, seen from the rider's body, and which way a bottle or bar held to them points */
  _mouth(r) {
    const { p } = this.fig,
      turn = (v) => v.applyAxisAngle(XAXIS, this.nod || 0);
    return {
      mouth: turn(V(0, -0.06, this.build === 'race' ? 0.108 : 0.155)).add(tmp.copy(p.head).lerp(p.chest, 0.13)),
      dir: turn(r.action === 'drink' ? V(-0.22, 0.12, 1) : V(-0.3, -0.35, 1)).normalize(),
    };
  }
  /** where the grip (q = 1 left, -1 right) and the pedal are right now, seen from the rider's body */
  _grip(q, out) {
    return this.fig.body.worldToLocal(this.fork.localToWorld(out.set(q * 0.33, 1.028, 0.377).sub(COCKPIT)));
  }
  _pedal(q, out) {
    this.crank.localToWorld(out.set(q * 0.15, q * 0.17, 0));
    this.fig.body.worldToLocal(out);
    out.y += 0.035;
    return out;
  }
  /** hide whatever would block the rider's own view */
  /** `turned`: the head is looking over the shoulder, which is then in the picture */
  firstPerson(on, turned = false) {
    const f = this.fig;
    f.inView = on;
    f.head.visible = f.neck.visible = f.hips.visible = !on;
    f.torso.visible = !on || turned;
    f.arm.forEach((a) => (a[0].visible = !on || turned)); // a camera on the helmet sees hands and forearms, not its own shoulders
    f.leg.forEach((l) => (l[0].visible = !on));
  }
  eye(out) {
    return this.fig.body.localToWorld(
      out.copy(this.fig.p.head).add(tmp.set(0, 0.02, -0.2)),
    ); /* set back so the bars are in frame */
  }
  /** where the head points: `out` becomes the turn of a camera on the helmet. On the bike the neck is bent back to look ahead; standing up it is straight. */
  gaze(out, up) {
    const bent = lerp(0.95, 0.12, up),
      back = tmp.set(0, Math.cos(bent), -Math.sin(bent)),
      ahead = back.clone().set(0, Math.sin(bent), Math.cos(bent)).negate(); // cameras look along minus z
    out.setFromRotationMatrix(new THREE.Matrix4().makeBasis(back.clone().cross(ahead), back.clone(), ahead));
    return out.premultiply(this.fig.body.getWorldQuaternion(new THREE.Quaternion()));
  }
  /** lamps for riding in the dark: a small one over the stem, another on top of the helmet */
  lit(on) {
    if (!on && !this.lamps) return;
    this.lamps ||= [
      [this.lever[0].parent, 0, 0.052, 0.035],
      [this.fig.head, 0, 0.176, 0.05],
    ].map(([to, x, y, z]) => {
      const g = new THREE.Group(),
        box = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.034, 0.058), mat('#1d2326')),
        glass = new THREE.Mesh(
          new THREE.CircleGeometry(0.0145, 16),
          new THREE.MeshBasicMaterial({ color: new THREE.Color(9, 9.6, 10.5), toneMapped: false }),
        );
      glass.position.z = 0.0296;
      box.castShadow = false;
      g.add(box, glass);
      g.position.set(x, y, z);
      to.add(g);
      return g;
    });
    if (!this.tailLight) {
      // and a red one under the back of the saddle, with a glow that can be seen from far off
      this.tailLight = new THREE.Group();
      const red = new THREE.Mesh(
          new THREE.BoxGeometry(0.036, 0.03, 0.012),
          new THREE.MeshBasicMaterial({ color: new THREE.Color(9, 0.35, 0.2), toneMapped: false }),
        ),
        halo = new THREE.Sprite(glowing());
      halo.scale.setScalar(0.42);
      halo.position.z = -0.03;
      this.tailLight.add(red, halo);
      this.tailLight.position.set(0, 0.885, this.seatBack);
      this.post.add(this.tailLight);
    }
    this.tailLight.visible = on;
    this.lamps.forEach((g) => (g.visible = on));
  }
  /** where the bar lamp is; `way`, a direction seen from the lamp, is turned into one in the world */
  barLamp(out, way) {
    way.applyQuaternion(this.lamps[0].getWorldQuaternion(new THREE.Quaternion()));
    return this.lamps[0].localToWorld(out.set(0, 0, 0.05));
  }
  helmetLamp(out) {
    return this.lamps[1].localToWorld(out.set(0, 0, 0.05));
  }
  /** fewer parts, shadows and tread blocks the further away it is (metres; below 0: everything) */
  detail(far) {
    const k = far < 0 ? 0 : far < 24 ? 1 : far < 60 ? 2 : 3;
    if (k === this.level) return;
    this.level = k;
    this.parts ||= (() => {
      const o = [];
      this.root.traverse((m) => {
        if (m.isMesh) {
          const g = m.geometry;
          g.boundingSphere || g.computeBoundingSphere();
          o.push([m, m === this.chain[0] ? 1 : g.boundingSphere.radius, m.castShadow]);
        }
      });
      return o;
    })();
    for (const [m, r, cast] of this.parts) {
      m.layers.mask = r < [0, 0, 0.06, 0.12][k] ? 0 : 1;
      m.castShadow = cast && r >= [0, 0.1, 0.3, 0.42][k];
    }
    for (const w of [this.front, this.rear]) w.geometry = k > 1 ? w.userData.plain : w.userData.full;
  }
  dispose() {
    this.root.traverse((o) => {
      if (!o.isMesh) return;
      const g = o.geometry;
      if (g.userData.field) {
        g.attributes = {};
        g.index = null;
      }
      /* a moulded skin is shared with the next bike of its kind */ g.dispose();
      o.userData.full?.dispose();
      o.userData.soft?.dispose();
      o.userData.plain?.dispose();
    });
    this.root.removeFromParent();
    this.decal.map.dispose();
    this.decal.dispose();
  }
}
