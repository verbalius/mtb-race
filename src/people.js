// Heads: a skull with brow, nose, cheeks, lips and jaw worked into one surface, hair that follows it, and a proper cap.
import * as THREE from 'three';
import { clamp, lerp, noise, smooth } from './track.js';
import { round } from './surface.js';

/** hair that goes with the skin: dark on dark */
const hairOf = (skin, who) => { const l = new THREE.Color(skin).getHSL({}).l, i = Math.floor(Math.abs(who) * 7.3) % HAIR.length; return l < .22 ? ['#17181a', '#2a1d18'][i % 2] : HAIR[i]; };
export const HAIR = ['#2a1d18', '#4a3022', '#8a6236', '#c79a5a', '#17181a', '#8f3f22', '#77736e'];
// [height, half width, half depth, how far forward its middle is]
const SKULL = [[-.125, .0, .0, .046], [-.121, .026, .028, .047], [-.108, .043, .049, .043], [-.088, .057, .064, .033], [-.062, .068, .077, .021], [-.032, .0755, .088, .009], [0, .0815, .095, .002], [.024, .085, .1, .0], [.05, .087, .1015, -.004], [.077, .08, .093, -.007], [.098, .062, .073, -.009], [.111, .034, .04, -.01], [.115, 0, 0, -.01]];
const bump = (x, w) => Math.exp(-(x * x) / (w * w));
/** a point on the skull at height y, `a` round from the face */
function at(y, a) {
  let i = 0; while (i < SKULL.length - 2 && SKULL[i + 1][0] < y) i++; const A = SKULL[i], B = SKULL[i + 1], t = clamp((y - A[0]) / (B[0] - A[0]), 0, 1), q = i === 0 || i >= SKULL.length - 3 ? Math.sqrt(i === 0 ? t : 1 - (1 - t)) : t, w = lerp(A[1], B[1], i === 0 ? q : t), d = lerp(A[2], B[2], i === 0 ? q : t), z = lerp(A[3], B[3], t);
  return new THREE.Vector3(Math.sin(a) * w, y, z + Math.cos(a) * d);
}
const mesh = (rows, cols, P, hue, k = .35) => {
  const pos = [], col = [], g = new THREE.BufferGeometry(), v = Array.from({ length: rows + 1 }, (_, j) => Array.from({ length: cols + 1 }, (_, i) => P(i / cols, j / rows))), c = new THREE.Color();
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) for (const [a, b] of [[i, j], [i + 1, j], [i + 1, j + 1], [i, j], [i + 1, j + 1], [i, j + 1]]) { const p = v[b][a]; pos.push(p.x, p.y, p.z); hue(p, a / cols, b / rows, c); col.push(c.r, c.g, c.b); }
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); return round(g, k);
};
const ball = (r, x, y, z, hue, sx = 1, sy = 1, sz = 1) => mesh(8, 12, (u, v) => { const a = u * Math.PI * 2, b = (v - .5) * Math.PI; return new THREE.Vector3(x + Math.sin(a) * Math.cos(b) * r * sx, y + Math.sin(b) * r * sy, z + Math.cos(a) * Math.cos(b) * r * sz); }, (p, u, v, c) => c.set(hue));

/** who: any number, so the same person always has the same face */
export function face(skin, who = 0, { hair = hairOf(skin, who) } = {}) {
  const S = new THREE.Color(skin), H = new THREE.Color(hair), blood = S.clone().lerp(new THREE.Color('#b5402f'), .3), lip = S.clone().lerp(new THREE.Color('#8f3a35'), .5), shade = S.clone().multiplyScalar(.6), r = (n) => { const x = Math.sin(who * 91.7 + n * 37.1) * 4375.85; return x - Math.floor(x); }, beard = r(1) < .45 ? .1 + r(2) * .28 : 0, nose = .9 + r(3) * .3, jaw = .94 + r(4) * .12, eyes = ['#3f5f78', '#4d3424', '#59673f', '#2f2620'][Math.floor(r(5) * 4)];
  const cols = 64, rows = 52, P = (u, v) => {
    const a = (u - .5) * Math.PI * 2, b = (v - .5) * Math.PI, y = -.005 + .12 * Math.sin(b) * (1 - .12 * Math.cos(b) ** 6), p = at(y, a), f = Math.max(0, Math.cos(a)), x = p.x; if (y < -.03) p.x *= lerp(1, jaw, smooth((-.03 - y) / .05)); if (f <= 0) return p;
    const down = clamp((.022 - y) / .05, 0, 1), tip = smooth((y + .037) / .012) * smooth((.03 - y) / .03);
    p.z += f * (nose * .0245 * tip * lerp(.35, 1, down) * bump(x, .0095 + .006 * down) + .004 * bump(Math.abs(x) - .013, .006) * bump(y + .026, .008) // bridge, tip, nostrils
      - .0125 * bump(Math.abs(x) - .033, .017) * bump(y - .007, .0125) + .0055 * bump(Math.abs(x) - .03, .025) * bump(y - .026, .008) // eye sockets under the brow
      + .005 * bump(Math.abs(x) - .046, .018) * bump(y + .018, .016) - .004 * bump(Math.abs(x) - .05, .014) * bump(y + .055, .02) // cheekbones, hollow cheeks
      + .0065 * bump(x, .024) * (bump(y + .0535, .0055) + 1.1 * bump(y + .0655, .006)) - .0035 * bump(x, .024) * bump(y + .0592, .0028) - .003 * bump(y + .079, .007) * bump(x, .03) + .0055 * bump(x, .024) * bump(y + .098, .013)); // lips, the crease below them, chin
    return p;
  };
  const tint = (p, u, v, c) => {
    const a = (u - .5) * Math.PI * 2, f = Math.max(0, Math.cos(a)), x = Math.abs(p.x), y = p.y; c.copy(S).multiplyScalar(1 + .05 * noise(p.x * 60, y * 60 + who));
    if (f > .1) { c.lerp(blood, .5 * bump(x - .045, .02) * bump(y + .022, .02) + .45 * bump(x, .014) * bump(y + .022, .014)); c.lerp(shade, .5 * bump(x - .033, .016) * bump(y - .002, .011)); c.lerp(lip, clamp(1.25 * smooth((.026 - x) / .008) * bump(y + .0595, .0072), 0, .75)); c.lerp(H, .85 * smooth((x - .011) / .005) * smooth((.052 - x) / .008) * bump(y - .0235 - (x - .03) * .06 + bump(x - .034, .012) * -.002, .0048)); }
    if (beard && y < -.03 && true) c.lerp(H, beard * (f > .3 ? 1 - .95 * smooth((.03 - x) / .008) * bump(y + .06, .0105) : 1) * (.45 + .55 * smooth((-.034 - y) / .03)) * smooth((-.026 - y) / .02) * smooth((Math.cos(a) + .25) / .3));
  };
  const parts = [mesh(rows, cols, P, tint, .2)];
  for (const q of [-1, 1]) {
    parts.push(ball(.0118, q * .0325, .0065, .0755, '#efeae2'), ball(.0062, q * .0325, .0062, .0828, eyes, 1, 1, .75), ball(.0032, q * .0325, .0062, .0868, '#101010', 1, 1, .5), ball(.0132, q * .0325, .0092, .0742, shade.clone().lerp(S, .55), 1.05, .92, .98)); // eyeball, iris, pupil and the lid over it
    parts.push(mesh(8, 14, (u, v) => { const a = u * Math.PI * 2, b = v * Math.PI, s = Math.sin(b), rim = 1 + .16 * Math.cos(a * 2); return new THREE.Vector3(q * (.0815 + Math.cos(b) * .0045 + .012 * s * Math.max(0, -Math.sin(a + .5)) * .8), -.004 + Math.cos(a) * .027 * s * rim, -.004 + Math.sin(a) * .0155 * s); }, (p, u, v, c) => c.copy(S).lerp(blood, .35 + .3 * bump(v - .5, .2)), .2)); // ears
  }
  return parts;
}
/** a shell over the skull above a line that runs from `front` over the brow to `back` at the nape */
const shell = (front, back, out, hue, cols = 48, rows = 16, k = .3) => mesh(rows, cols, (u, v) => {
  const a = (u - .5) * Math.PI * 2, line = typeof front === 'function' ? front(a) : lerp(back, front, smooth((Math.cos(a) + 1) / 2)), y = line + (.1149 - line) * Math.sin(v * Math.PI / 2), p = at(y, a), o = out(a, v, p), c = new THREE.Vector3(p.x, (y - .02) * .9, p.z + .004); return c.lengthSq() ? p.addScaledVector(c.normalize(), o) : p;
}, hue, k);
export function hairOn(who = 0, under = false, skin = '#e0a47e') { // `under`: what shows below a cap
  const H = new THREE.Color(hairOf(skin, who)), long = (who * 13.7) % 1 > .62, line = (a) => { const c = Math.cos(a), s = Math.abs(Math.sin(a)); return c > .35 ? lerp(.03, .068, smooth((c - .35) / .3)) : c > -.2 ? lerp(.012, -.022 + .034 * bump(s - 1, .0001), .6) : lerp(-.045, long ? -.12 : -.062, smooth((-c - .2) / .6)); }; // over the ears, down the neck
  const strand = (a, v) => noise(a * 9 + who * 5, v * 2.2), g = shell(line, 0, (a, v, p) => (under ? .0045 : .008 + .013 * smooth(v * 1.8) * (long ? 1.25 : 1)) * (.8 + .35 * strand(a, v)) * smooth(v * 9 + .35), (p, u, v, c) => c.copy(H).multiplyScalar(.75 + .5 * Math.abs(strand((u - .5) * 14, v * 2))), 72, 18, .5);
  return [g];
}
/** a six-panel cap with a curved peak */
export function cap(hue, trim = '#fff8ea', back = false) {
  const C = new THREE.Color(hue), D = C.clone().multiplyScalar(.6), T = new THREE.Color(trim), flip = back ? Math.PI : 0;
  const crown = shell((a) => lerp(.006, .043, smooth((Math.cos(a) + 1) / 2)), 0, (a, v) => .006 + .0105 * smooth(v * 2.2) * (.7 + .5 * Math.cos(a)) + .0016 * Math.abs(Math.cos((a + flip) * 3)), (p, u, v, c) => { const a = (u - .5) * 6; c.copy(Math.abs(a - Math.round(a)) < .045 && v > .12 ? D : v < .1 ? D : C); if (Math.hypot(p.x * 1.0, (p.y - .083) * 1.15) < .02 && p.z > 0) c.copy(T); }, 96, 34, .35);
  const peak = [1, -1].map((q) => mesh(8, 26, (u, v) => { const s = (u - .5) * 2, a = s * 1.12, e = Math.sqrt(1 - Math.min(.999, Math.abs(s)) ** 2.6), p = at(.041, a), out = .074 * e * v; const x = p.x * 1.085, z = p.z * 1.09 + out; return new THREE.Vector3(x, .0445 - .021 * s * s - .012 * v * v * e + q * .0022, z); }, (p, u, v, c) => c.copy(q > 0 ? C : D).multiplyScalar(Math.abs(v - .82) < .03 ? .75 : 1), .3)); const under = peak[1], a = under.attributes, n = a.position.count; for (const k of Object.keys(a)) { const d = a[k], b = d.array; for (let i = 0; i < n; i += 3) for (let j = 0; j < 3; j++) { const t = b[i * 3 + 3 + j]; b[i * 3 + 3 + j] = b[i * 3 + 6 + j]; b[i * 3 + 6 + j] = t; } if (k === 'normal') for (let i = 0; i < b.length; i++) b[i] *= -1; }
  return [crown, ...peak, ball(.006, 0, .1375, -.004, '#' + D.getHexString(), 1, .6, 1)];
}
