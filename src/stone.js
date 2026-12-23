// Stones, broken out of a block the way rock breaks: a few flat faces that meet at hard edges, with the corners knocked off.
import * as THREE from 'three';
import { ConvexGeometry } from 'three/examples/jsm/geometries/ConvexGeometry.js';
import { clamp, makeRng, noise } from './track.js';
import { round } from './surface.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
/** the corners of the solid left between planes [normal, distance from the middle] */
function corners(planes) {
  const out = [],
    n = planes.length,
    m = new THREE.Matrix3();
  for (let i = 0; i < n; i++)
    for (let j = i + 1; j < n; j++)
      for (let k = j + 1; k < n; k++) {
        const [a, b, c] = [planes[i], planes[j], planes[k]];
        m.set(a[0].x, a[0].y, a[0].z, b[0].x, b[0].y, b[0].z, c[0].x, c[0].y, c[0].z);
        if (Math.abs(m.determinant()) < 1e-3) continue;
        const p = V(a[1], b[1], c[1]).applyMatrix3(m.invert());
        if (planes.every(([q, d]) => p.dot(q) < d + 1e-5) && !out.some((o) => o.distanceToSquared(p) < 1e-6))
          out.push(p);
      }
  return out;
}
/** One stone, 1 wide each way from its middle and 1 high. Above the soil every corner lies inside the dome the wheels roll over, so nothing sticks out that a tyre would not feel. `wild`: for stones nobody rides over, lopsided and mossy. */
export function hewn(seed, { wild = false, sides = 6, fine = 3 } = {}) {
  const r = makeRng(Math.round(seed * 977) + 5),
    planes = [[V(0, -1, 0), 0.55]],
    turn = r() * 6.28;
  planes.push([V((r() - 0.5) * 0.5, 1, (r() - 0.5) * 0.5).normalize(), 0.86 + r() * 0.06]);
  for (let i = 0; i < sides; i++) {
    const a = turn + ((i + (r() - 0.5) * 0.7) / sides) * 6.283,
      up = r() < 0.6 ? 0.05 + r() * 0.35 : 0.55 + r() * 0.5;
    planes.push([V(Math.cos(a), up, Math.sin(a)).normalize(), (wild ? 0.66 : 0.8) + r() * (wild ? 0.3 : 0.13)]);
  }
  for (let i = 0; i < 2; i++) {
    const a = r() * 6.283;
    planes.push([V(Math.cos(a), 0.9 + r() * 0.8, Math.sin(a)).normalize(), 0.87 + r() * 0.06]);
  }
  const reach = (p) => (p.y > 0 ? p.length() : Math.hypot(p.x, p.z));
  let pts = corners(planes);
  for (let pass = 0; pass < 2; pass++) {
    // knock off every corner that stands out of the dome
    for (const p of pts
      .filter((q) => reach(q) > 1.03)
      .sort((a, b) => reach(b) - reach(a))
      .slice(0, 14)) {
      if (planes.some(([q, d]) => p.dot(q) > d + 0.01)) continue;
      planes.push([V(p.x, Math.max(0, p.y), p.z).normalize(), 0.93 + r() * 0.04]);
    }
    pts = corners(planes);
  }
  for (const p of pts) {
    const q = reach(p);
    if (q > 1) {
      const k = 1 / q;
      p.x *= k;
      p.z *= k;
      if (p.y > 0) p.y *= k;
    }
  }
  let g = new ConvexGeometry(pts);
  const src = g.attributes.position,
    nor = g.attributes.normal,
    pos = [],
    col = [],
    a = V(),
    b = V(),
    c = V(),
    n = V();
  const spot = (u, v) => {
    const p = a
        .clone()
        .multiplyScalar(1 - u - v)
        .addScaledVector(b, u)
        .addScaledVector(c, v),
      dent =
        0.035 * Math.abs(noise(p.x * 4.3 + seed, p.z * 4.3 + p.y * 3.1)) +
        0.018 * Math.abs(noise(p.y * 11 + seed, p.x * 7 - p.z * 7));
    return p.multiplyScalar(1 - dent);
  }; // only ever inwards
  for (let i = 0; i < src.count; i += 3) {
    a.fromBufferAttribute(src, i);
    b.fromBufferAttribute(src, i + 1);
    c.fromBufferAttribute(src, i + 2);
    n.fromBufferAttribute(nor, i);
    const face = 0.86 + 0.3 * noise(n.x * 5 + seed, n.z * 5 + n.y * 7),
      size = Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a)),
      m = clamp(Math.round(size * fine * 1.6), 1, 6);
    const put = (p) => {
      pos.push(p.x, p.y, p.z);
      const bed = 0.06 * Math.sign(noise(p.y * 7 + p.x * 1.6 + seed, seed)),
        foot = clamp(0.4 - p.y * 1.9, 0, 0.55),
        moss = wild ? clamp(noise(p.x * 2.6 + seed, p.z * 2.6) * 1.7 - 0.15, 0, 0.6) * clamp(n.y * 1.6, 0, 1) : 0,
        k = face + bed + 0.1 * noise(p.x * 6, p.z * 6 + seed);
      col.push(
        k * (1 - 0.28 * foot) * (1 - 0.36 * moss),
        k * (1 - 0.42 * foot) * (1 - 0.1 * moss),
        k * (1 - 0.58 * foot) * (1 - 0.55 * moss),
      );
    };
    for (let x = 0; x < m; x++)
      for (let y = 0; y < m - x; y++) {
        put(spot(x / m, y / m));
        put(spot((x + 1) / m, y / m));
        put(spot(x / m, (y + 1) / m));
        if (x + y < m - 1) {
          put(spot((x + 1) / m, y / m));
          put(spot((x + 1) / m, (y + 1) / m));
          put(spot(x / m, (y + 1) / m));
        }
      }
  }
  g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return round(g, 0.9);
}
