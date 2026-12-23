// The workshop: smooth tubes that change shape along their length, machined plates and toothed wheels.
import * as THREE from 'three';
import { clamp, lerp, smooth } from './track.js';
import { smoothPaint as paint } from './world.js';
import { round } from './surface.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z),
  flat = (g) => {
    const q = g.index ? g.toNonIndexed() : g;
    q.deleteAttribute('uv');
    return q;
  };
/** A tube along `path` whose section goes through `sizes` [width, height] and is squarer the smaller `e` is. `hue`: a colour, or (t, side, up) => colour. `ref`: the direction its width is measured in. */
export function sweep(path, sizes, hue, { e = 0.85, n = 16, m = 14, ref = [1, 0, 0] } = {}) {
  const curve =
      path.length > 2 ? new THREE.CatmullRomCurve3(path, false, 'centripetal') : new THREE.LineCurve3(...path),
    X = V(...ref),
    pos = [],
    col = [],
    c = new THREE.Color(),
    rings = [];
  for (let i = 0; i <= m; i++) {
    const t = i / m,
      p = curve.getPoint(t),
      T = curve.getTangent(t),
      side = X.clone().addScaledVector(T, -X.dot(T)).normalize(),
      up = T.clone().cross(side),
      q = t * (sizes.length - 1),
      k = Math.min(sizes.length - 2, Math.floor(q)),
      f = smooth(q - k),
      w = lerp(sizes[k][0], sizes[k + 1][0], f) / 2,
      h = lerp(sizes[k][1], sizes[k + 1][1], f) / 2;
    rings.push(
      Array.from({ length: n }, (_, j) => {
        const a = ((j + 0.5) / n) * Math.PI * 2,
          u = Math.cos(a),
          v = Math.sin(a);
        return p
          .clone()
          .addScaledVector(side, Math.sign(u) * Math.abs(u) ** e * w)
          .addScaledVector(up, Math.sign(v) * Math.abs(v) ** e * h);
      }),
    );
  }
  const tri = (a, b, d) => {
    for (const v of [a, b, d]) {
      pos.push(v.x, v.y, v.z);
      col.push(c.r, c.g, c.b);
    }
  };
  for (let i = 0; i < m; i++)
    for (let j = 0; j < n; j++) {
      const a = ((j + 1) / n) * Math.PI * 2;
      c.set(typeof hue === 'function' ? hue((i + 0.5) / m, Math.cos(a), Math.sin(a)) : hue);
      const k = (j + 1) % n,
        A = rings[i],
        B = rings[i + 1];
      tri(A[j], A[k], B[k]);
      tri(A[j], B[k], B[j]);
    }
  for (const [r, s] of [
    [rings[0], 1],
    [rings[m], 0],
  ]) {
    const mid = r.reduce((q, v) => q.add(v), V(0, 0, 0)).divideScalar(n);
    for (let j = 0; j < n; j++) s ? tri(mid, r[(j + 1) % n], r[j]) : tri(mid, r[j], r[(j + 1) % n]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return round(g, 0.55);
}
/** A plate cut from sheet with its edges eased: outline and holes as [z, y] points, standing at x. */
export function plate(outline, x, thick, hue, holes = [], ease = 0.0025) {
  const s = new THREE.Shape(outline.map(([z, y]) => new THREE.Vector2(z, y)));
  for (const h of holes) s.holes.push(new THREE.Path(h.map(([z, y]) => new THREE.Vector2(z, y))));
  const d = Math.max(0.0005, thick - ease * 2);
  return round(
    paint(
      flat(
        new THREE.ExtrudeGeometry(s, {
          depth: d,
          bevelEnabled: ease > 0,
          bevelSize: ease * 0.8,
          bevelThickness: ease,
          bevelSegments: 1,
          curveSegments: 6,
        })
          .translate(0, 0, -d / 2)
          .rotateY(-Math.PI / 2)
          .translate(x, 0, 0),
      ),
      hue,
    ),
    0.8,
  );
}
const ringOf = (z, y, r, n = 14, a0 = 0, a1 = Math.PI * 2) =>
  Array.from({ length: n }, (_, i) => {
    const a = a0 + ((a1 - a0) * i) / (a1 - a0 > 6.2 ? n : n - 1);
    return [z + Math.cos(a) * r, y + Math.sin(a) * r];
  });
/** the outline of a link: round bosses at both ends, drawn in between them */
export function link(a, b, ra, rb, waist = 0.75) {
  const d = Math.atan2(b[1] - a[1], b[0] - a[0]),
    H = Math.PI / 2,
    side = (q) => {
      const r = Math.min(ra, rb) * waist;
      return [(a[0] + b[0]) / 2 + Math.cos(d + q * H) * r, (a[1] + b[1]) / 2 + Math.sin(d + q * H) * r];
    };
  return [
    ...ringOf(...a, ra, 9, d + H * 0.85, d + Math.PI * 2 - H * 0.85),
    side(-1),
    ...ringOf(...b, rb, 9, d - H * 0.85, d + H * 0.85),
    side(1),
  ];
}
export const hole = (z, y, r) => ringOf(z, y, r, 10).reverse();
/** A link machined from solid: thick rim and bosses, a pocket milled out of both sides. `a`, `b` are its pivots as [z, y]; it stands at `xa` by the first and `xb` by the second. */
export function forged(a, b, ra, rb, xa, xb, thick, hue, waist = 0.82) {
  const dz = b[0] - a[0],
    dy = b[1] - a[1],
    l = Math.hypot(dz, dy),
    r = Math.min(ra, rb) * waist * 0.56,
    at = (d) => [a[0] + (dz * d) / l, a[1] + (dy * d) / l],
    p0 = ra * 1.02 + r,
    p1 = l - rb * 1.02 - r,
    body = link(a, b, ra, rb, waist);
  const parts =
    p1 - p0 > r
      ? [
          plate(body, 0, thick, hue, [link(at(p0), at(p1), r, r, 1).reverse()], 0.0018),
          plate(link(a, b, ra * 0.9, rb * 0.9, waist * 0.9), 0, thick * 0.42, hue, [], 0),
        ]
      : [plate(body, 0, thick, hue, [], 0.0018)];
  return parts.map((g) => {
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const t = clamp(((p.getZ(i) - a[0]) * dz + (p.getY(i) - a[1]) * dy) / (l * l), 0, 1);
      p.setX(i, p.getX(i) + lerp(xa, xb, t));
    }
    return round(g, 0.8);
  });
}
/** the end of a pivot: a bearing cover and the bolt in it with its key hole, facing out to side `q` */
export const cap = (q, x, y, z, r, hue = '#23282b', bolt = '#c9ced0') => {
  const g = turned(
    [
      [-0.004, r, hue],
      [0.0025, r, hue],
      [0.0042, r * 0.86, hue],
      [0.0042, r * 0.66, bolt],
      [0.0062, r * 0.6, bolt],
      [0.0062, r * 0.3, '#101315'],
      [0.0025, r * 0.26, '#101315'],
      [0.0025, 0, '#101315'],
    ],
    20,
  );
  if (q < 0) g.rotateY(Math.PI);
  return g.translate(q * x, y, z);
};
/** a toothed wheel lying across x */
export function gear(r, teeth, thick, x, hue, tall = 0.0045) {
  const g = new THREE.CylinderGeometry(r, r, thick, teeth * 2, 1).rotateZ(Math.PI / 2),
    a = g.attributes.position;
  for (let i = 0; i < a.count; i++) {
    const y = a.getY(i),
      z = a.getZ(i),
      q = Math.hypot(y, z);
    if (q < r * 0.5) continue;
    const k = Math.round((Math.atan2(z, y) / Math.PI) * teeth) & 1 ? 1 - tall / r : 1 + (tall / r) * 0.45;
    a.setY(i, y * k);
    a.setZ(i, z * k);
  }
  g.translate(x, 0, 0);
  return paint(flat(g), hue);
}
/** something turned on a lathe about the x axis: [x, radius, colour] from left to right */
export function turned(list, n = 18) {
  const pos = [],
    col = [],
    c = new THREE.Color(),
    P = ([x, r], j) => {
      const a = (j / n) * Math.PI * 2;
      return [x, Math.cos(a) * r, Math.sin(a) * r];
    };
  for (let i = 0; i < list.length - 1; i++) {
    c.set(list[i][2]);
    for (let j = 0; j < n; j++)
      for (const [q, k] of [
        [list[i], j],
        [list[i + 1], j],
        [list[i + 1], j + 1],
        [list[i], j],
        [list[i + 1], j + 1],
        [list[i], j + 1],
      ].reverse()) {
        pos.push(...P(q, k));
        col.push(c.r, c.g, c.b);
      }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return round(g, 0.6);
}
/** brake disc: a wavy ring full of holes on curved arms */
export function rotor(r, x, hue, dark) {
  const n = 72,
    wave = (i) => r + 0.0022 * Math.cos((i / n) * Math.PI * 24),
    out = [],
    inn = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    out.push([Math.cos(a) * wave(i), Math.sin(a) * wave(i)]);
    inn.push([Math.cos(a) * (wave(i) - 0.019), Math.sin(a) * (wave(i) - 0.019)]);
  }
  const holes = [inn.reverse()],
    parts = [plate(out, x, 0.003, hue, holes, 0)];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2,
      p = (q, b) => V(x, Math.sin(a + b) * q, Math.cos(a + b) * q);
    parts.push(
      sweep(
        [p(0.02, 0), p(r * 0.5, 0.22), p(r - 0.016, 0.5)],
        [
          [0.004, 0.012],
          [0.004, 0.007],
          [0.003, 0.009],
        ],
        dark,
        { n: 6, m: 5 },
      ),
    );
  }
  return parts;
}
/** The frame's own lines: straight tubes that swell a little where they are joined, one colour, the same whichever suspension it carries */
export const FRAME = {
  e: 0.85,
  dt: [
    [0.08, 0.078],
    [0.075, 0.075],
    [0.074, 0.075],
    [0.072, 0.09],
  ],
  tt: [
    [0.05, 0.05],
    [0.047, 0.044],
    [0.05, 0.052],
  ],
};
