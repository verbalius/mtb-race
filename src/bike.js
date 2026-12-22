import * as THREE from 'three';
import { Swarm } from './swarm.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { clamp, lerp, noise, smooth } from './track.js';
import { smoothPaint as paint } from './world.js';
import { TIMES, FALL, mendTime } from './physics.js';
import { Ragdoll, LooseBike, setBody } from './ragdoll.js';
import { DEFAULT, BUILDS, makeSetup, GEO } from './setup.js';
import { BANNER } from './courses.js';

const tmp2 = new THREE.Vector3(), V = (x, y, z) => new THREE.Vector3(x, y, z), UP = V(0, 1, 0), tmp = V(0, 0, 0);
const unit = new THREE.BoxGeometry(1, 1, 1), rod = new THREE.CylinderGeometry(.54, .54, 1, 8).rotateY(Math.PI / 8), mats = new Map();
const mat = (c) => { if (!mats.has(c)) mats.set(c, new THREE.MeshLambertMaterial({ color: c, flatShading: true })); return mats.get(c); };
const place = (m, a, b) => { tmp.copy(b).sub(a); const l = tmp.length() || .001; m.position.copy(a).addScaledVector(tmp, .5); m.quaternion.setFromUnitVectors(UP, tmp.divideScalar(l)); m.scale.y = l; };
const tube = (a, b, w, c) => { const m = new THREE.Mesh(rod); m.scale.set(w, 1, w); place(m, a, b); m.updateMatrix(); return paint(rod.clone().applyMatrix4(m.matrix), c); };
/** two-bone IK: returns the joint between a and c */
const joint = (a, c, l1, l2, pole, out) => { const d = clamp(tmp.copy(c).sub(a).length(), .05, l1 + l2 - .005), x = (d * d + l1 * l1 - l2 * l2) / (2 * d), h = Math.sqrt(Math.max(0, l1 * l1 - x * x)); tmp.normalize(); const dot = pole.dot(tmp); out.copy(pole).addScaledVector(tmp, -dot).normalize().multiplyScalar(h).addScaledVector(tmp, x).add(a); return out; };

/** One closed skin around a stack of rings [height, half width, half depth, colour of the band above it]. Neighbouring bands share their edge, so colours meet
 *  in a clean line instead of one solid poking through another. `e` < 1 squares the outline off; the result is one unit long, centred, for place(). */
function loft(rings, L = 1, n = 8, e = 1) {
  const pos = [], col = [], c = new THREE.Color(), pt = ([y, rx, rz], j) => { const a = (j + .5) / n * Math.PI * 2, u = Math.cos(a), w = Math.sin(a); return [Math.sign(u) * Math.abs(u) ** e * rx, y / L - (L === 1 ? 0 : .5), Math.sign(w) * Math.abs(w) ** e * rz]; };
  for (let i = 0; i < rings.length - 1; i++) { const A = rings[i], B = rings[i + 1]; c.set(A[3]); for (let j = 0; j < n; j++) for (const [q, k] of [[A, j], [B, j], [B, j + 1], [A, j], [B, j + 1], [A, j + 1]]) { pos.push(...pt(q, k)); col.push(c.r, c.g, c.b); } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.computeVertexNormals(); return g;
}
const N = 0, ring = (y, w, c, d = w) => [y, w, d, c];
const blend = (a, b, t) => '#' + new THREE.Color(a).lerp(new THREE.Color(b), t).getHexString();
const LIMB = { // real lengths in metres; both ends are domed so joints stay closed however far they bend
  upper: (sleeve, trim, skin) => loft([ring(-.052, N, sleeve), ring(-.036, .04, sleeve), ring(0, .057, sleeve), ring(.07, .057, sleeve), ring(.18, .051, trim), ring(.198, .051, trim), ring(.199, .042, skin), ring(.27, .039, skin), ring(.31, .036, skin), ring(.33, .028, skin), ring(.345, N, skin)], .32),
  lower: (skin, cuff, glove) => loft([ring(-.038, N, skin), ring(-.033, .018, skin), ring(-.02, .032, skin), ring(0, .038, skin), ring(.07, .041, skin), ring(.16, .036, skin), ring(.262, .027, cuff), ring(.263, .032, cuff), ring(.29, .033, glove), ring(.32, .03, glove), ring(.335, N, glove)], .32),
  thigh: (short, trim, skin, bare) => loft([ring(-.08, N, short), ring(-.055, .06, short), ring(0, .087, short), ring(.12, .083, short), ring(.26, .069, short), ring(.325, .063, trim), ring(.345, .062, trim), ring(.346, bare ? .053 : .062, skin), ring(.41, .05, skin), ring(.445, .049, skin), ring(.475, .038, skin), ring(.495, N, skin)], .46),
  shin: (skin, sock, stripe, bare) => loft([ring(-.052, N, skin), ring(-.045, .025, skin), ring(-.027, .044, skin), ring(0, .052, skin), ring(.06, .047, skin), ring(.13, .053, skin), ring(.19, .05, skin), ring(.245, bare ? .043 : .047, sock), ring(.246, bare ? .0455 : .047, sock), ring(.27, .044, stripe), ring(.33, .039, sock), ring(.4, .034, sock), ring(.46, .034, sock), ring(.475, N, sock)], .46),
};
// Gravity kit hangs off the body instead of hugging it.
const LOOSE = {
  upper: (c, trim) => loft([ring(-.052, N, c), ring(-.036, .046, c), ring(0, .065, c), ring(.09, .067, c), ring(.19, .062, trim), ring(.215, .061, c), ring(.27, .057, c), ring(.31, .053, c), ring(.33, .04, c), ring(.345, N, c)], .32),
  sleeve: (c, trim, glove) => loft([ring(-.038, N, c), ring(-.033, .026, c), ring(-.02, .045, c), ring(0, .053, c), ring(.07, .051, c), ring(.17, .043, c), ring(.24, .037, trim), ring(.268, .035, trim), ring(.269, .032, glove), ring(.32, .03, glove), ring(.335, N, glove)], .32),
  half: (c, trim, skin, glove) => loft([ring(-.038, N, c), ring(-.033, .026, c), ring(-.02, .045, c), ring(0, .053, c), ring(.05, .054, trim), ring(.066, .054, trim), ring(.067, .041, skin), ring(.16, .036, skin), ring(.262, .027, glove), ring(.263, .032, glove), ring(.32, .03, glove), ring(.335, N, glove)], .32),
  trouser: (c) => loft([ring(-.08, N, c), ring(-.055, .066, c), ring(0, .095, c), ring(.12, .092, c), ring(.26, .081, c), ring(.36, .074, c), ring(.445, .066, c), ring(.475, .05, c), ring(.495, N, c)], .46),
  leg: (c, trim, sock) => loft([ring(-.052, N, c), ring(-.045, .036, c), ring(-.027, .057, c), ring(0, .065, trim), ring(.05, .064, c), ring(.13, .062, c), ring(.2, .056, c), ring(.28, .048, c), ring(.35, .043, trim), ring(.375, .042, trim), ring(.376, .035, sock), ring(.46, .034, sock), ring(.475, N, sock)], .46),
  baggy: (c, trim, pad) => loft([ring(-.08, N, c), ring(-.055, .067, c), ring(0, .097, c), ring(.12, .095, c), ring(.26, .087, c), ring(.375, .085, trim), ring(.392, .085, trim), ring(.393, .06, pad), ring(.445, .06, pad), ring(.475, .046, pad), ring(.495, N, pad)], .46),
  pad: (pad, skin, sock) => loft([ring(-.052, N, pad), ring(-.045, .033, pad), ring(-.027, .054, pad), ring(0, .064, '#3a4347'), ring(.06, .06, pad), ring(.105, .055, pad), ring(.106, .05, skin), ring(.15, .053, skin), ring(.2, .049, skin), ring(.255, .042, sock), ring(.256, .0445, sock), ring(.33, .039, sock), ring(.4, .034, sock), ring(.46, .034, sock), ring(.475, N, sock)], .46),
};
/** A full-face helmet: one shell shaped from rings, with the eye opening left out of the grid so its edges are clean,
 *  a chin bar that comes to a point, a long curved peak, and goggles whose strap runs round the outside. */
const FACE = [ // rings from the neck up: [height at the front, height at the sides and back, half width, reach forward, reach back, how pointed the front is]
  [-.13, -.112, .1, .128, .106, .012], [-.12, -.098, .115, .15, .124, .022], [-.096, -.074, .125, .163, .137, .03], [-.066, -.044, .13, .158, .146, .028], [-.042, -.02, .132, .148, .151, .02],
  [-.008, .006, .134, .143, .154, .004], [.028, .03, .135, .141, .155, 0], [.064, .054, .134, .138, .154, 0], [.092, .082, .13, .13, .149, 0], [.118, .11, .119, .117, .137, 0], [.142, .136, .098, .096, .114, 0], [.16, .156, .066, .064, .078, 0], [.169, .168, .03, .03, .036, 0], [.171, .171, 0, 0, 0, 0],
];
const faceAt = (a, r, k = 1) => { const i = clamp(Math.floor(r), 0, FACE.length - 2), t = r - i, [yf, ys, w, f, b, pt] = FACE[i].map((v, q) => lerp(v, FACE[i + 1][q], t)), c = Math.cos(a), front = Math.max(0, c); return V(Math.sin(a) * w * k, .02 + (lerp(ys, yf, smooth(front)) - .02) * k, -.012 + (c > 0 ? c * f + pt * front ** 5 : c * b) * k); };
function fullFace(shell, accent, dh) {
  const pos = [], col = [], c = new THREE.Color(), hot = new THREE.Color(accent).getHSL({}), pop = hot.s < .2 || hot.h > .45 && hot.h < .75 ? '#efb648' : '#23598f';
  const tri = (p, q, w, hue) => { c.set(hue); for (const v of [p, q, w]) { pos.push(v.x, v.y, v.z); col.push(c.r, c.g, c.b); } }, quad = (a, b, d, e, hue) => { tri(a, b, d, hue); tri(a, d, e, hue); };
  const n = 40, step = Math.PI * 2 / n, A = (i) => i * step, rows = FACE.length - 1, turn = (i) => Math.abs(((i + .5) / n * 360 + 180) % 360 - 180);
  const open = (i, j) => j >= 4 && j < 7 && turn(i) < (j === 4 ? 54 : 63);
  const vent = (i, j) => { const d = turn(i); return j === 0 || (j <= 2 && j >= 1 && (d < 13 || (j === 2 && d > 26 && d < 42))) || (j === 8 && ((d > 18 && d < 32) || (d > 140 && d < 162))); }; // neck roll, mouth, cheeks, brow and back
  const BANDS = [[-.118, pop], [-.098, shell], [-.03, accent], [-.012, shell], [.036, pop], [.052, shell], [.105, accent], [9, shell]], rise = (v) => v.y - .5 * v.z; // panels that sweep up towards the back
  const panel = (P) => { // cut along the exact edge between two colours, so the panels meet in straight lines
    for (const [to, hue] of BANDS) { const under = [], over = []; for (let k = 0; k < P.length; k++) { const a = P[k], b = P[(k + 1) % P.length], x = rise(a) - to, y = rise(b) - to; (x <= 0 ? under : over).push(a); if (x * y < 0) { const m = a.clone().lerp(b, x / (x - y)); under.push(m); over.push(m); } }
      for (let k = 2; k < under.length; k++) tri(under[0], under[k - 1], under[k], hue); if (over.length < 3) return; P = over; } };
  for (let j = 0; j < rows; j++) for (let i = 0; i < n; i++) {
    const o = [faceAt(A(i), j), faceAt(A(i + 1), j), faceAt(A(i + 1), j + 1), faceAt(A(i), j + 1)], q = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]].map(([u, v]) => faceAt(A(u), v, .9));
    if (open(i, j)) continue;
    if (vent(i, j)) quad(...o, black); else for (const t of j === rows - 1 ? [[0, 1, 2]] : [[0, 1, 2], [0, 2, 3]]) panel(t.map((v) => o[v]));
    if (j < 8) quad(q[3], q[2], q[1], q[0], black); // lining
    if (j === 0) quad(o[1], o[0], q[0], q[1], black);
    for (const [u, v, a, b] of [[i, j - 1, 0, 1], [i + 1, j, 1, 2], [i, j + 1, 2, 3], [i - 1, j, 3, 0]]) if (v >= 0 && v < rows && open(u, v)) quad(o[b], o[a], q[a], q[b], black); // rubber edge round the opening
  }
  // goggles: a frame that follows the opening, a curved lens in it, and the strap over the shell
  const G = (a, y, r) => V(Math.sin(a) * .116 * r, y, -.012 + Math.cos(a) * .137 * r), gn = 10, ga = (i) => lerp(-1, 1, i / gn), nose = (a) => .026 * Math.exp(-((a / .2) ** 2)), top = (a) => .06 - .01 * a * a, low = (a) => -.03 + nose(a) + .016 * a * a;
  for (let i = 0; i < gn; i++) { const a = ga(i), b = ga(i + 1), R = [[(x) => low(x), .98, black], [(x) => low(x) + .001, 1.045, black], [(x) => low(x) + .013, 1.05, accent], [(x) => low(x) + .016, 1.02, 0], [(x) => (low(x) + top(x)) / 2 + .01, 1.045, 1], [(x) => top(x) - .014, 1.02, black], [(x) => top(x) - .004, 1.045, black], [top, .98, black]];
    for (let j = 0; j < R.length - 1; j++) { const [y0, r0, h] = R[j], [y1, r1] = R[j + 1]; quad(G(a, y0(a), r0), G(b, y0(b), r0), G(b, y1(b), r1), G(a, y1(a), r1), h === 0 ? (dh ? '#2f7f95' : '#c96a2c') : h === 1 ? (dh ? '#79ccd6' : '#f0a657') : h); } }
  for (let i = 0; i < n; i++) if (turn(i) > 57) { const S = [[5, 1.0], [5.05, 1.03], [5.5, 1.032], [6.35, 1.032], [6.8, 1.03], [6.85, 1.0]], hue = [black, black, '#e9e4d4', black, black]; for (let j = 0; j < 5; j++) quad(faceAt(A(i), S[j][0], S[j][1]), faceAt(A(i + 1), S[j][0], S[j][1]), faceAt(A(i + 1), S[j + 1][0], S[j + 1][1]), faceAt(A(i), S[j + 1][0], S[j + 1][1]), hue[j]); }
  // peak: broad where it meets the brow, sides folded down, a raised spine and a cut-back tip
  const len = dh ? .165 : .125, U = [-1, -.72, -.3, 0, .3, .72, 1], Z = [0, .3, .68, 1], P = (u, v, d = 0) => { const e = Math.abs(u); return V(u * lerp(.121, .092, v), .13 + v * .03 - e * e * lerp(.054, .034, v) + (e < .4 ? .006 : 0) - d, .07 + v * len - e ** 3 * lerp(.02, .038, v)); };
  for (let i = 0; i < 6; i++) for (let j = 0; j < 3; j++) { const a = [P(U[i], Z[j + 1]), P(U[i + 1], Z[j + 1]), P(U[i + 1], Z[j]), P(U[i], Z[j])], b = [P(U[i], Z[j + 1], .008), P(U[i + 1], Z[j + 1], .008), P(U[i + 1], Z[j], .008), P(U[i], Z[j], .008)], e = Math.min(i, 5 - i);
    quad(...a, e === 2 ? (j === 1 ? black : accent) : e === 0 ? (j === 2 ? pop : shell) : j === 2 ? accent : shell); quad(b[3], b[2], b[1], b[0], black); if (j === 2) quad(b[0], b[1], a[1], a[0], black); if (i === 0) quad(b[3], b[0], a[0], a[3], pop); if (i === 5) quad(b[1], b[2], a[2], a[1], pop); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.computeVertexNormals();
  const screws = [-1, 1].map((x) => paint(new THREE.CylinderGeometry(.011, .011, .008, 6).rotateZ(Math.PI / 2).translate(x * .124, .088, .068), black));
  return [g, ...screws];
}
const torsoGeo = (c, trim, low, fade) => { // the fade: seven steps from the shorts' colour at the waist to a light shade at the shoulders
  const at = (y) => (fade ? (y < .27 ? blend(low, c, smooth(y / .27)) : blend(c, trim, .3 * smooth((y - .27) / .26))) : c), rows = [[-.045, .15, .118], [-.02, .15, .118], [.05, .144, .11], [.1, .139, .105], [.15, .135, .102], [.21, .14, .105], [.3, .15, .112], [.36, .158, .114], [.42, .166, .115], [.48, .162, .108], [.53, .152, .098], [.572, .1, .078]];
  return loft([...rows.map(([y, w, d]) => ring(y, w, at(y + .02), d)), ring(.592, .064, trim, .064), ring(.62, .056, trim, .056), ring(.621, N, trim)], .6, 12, .7);
};
const hipsGeo = (c) => loft([ring(-.04, N, c), ring(-.03, .07, c, .06), ring(.01, .125, c, .1), ring(.07, .132, c, .102), ring(.14, .118, c, .088), ring(.17, .08, c, .06), ring(.171, N, c)], .193, 12, .75);
/** An XC helmet: ribs running front to back over a dark liner, with real openings between them, and a tail that
 *  tapers and reaches lower. No visor, like most cross-country racers wear. */
function xcHelmet(shell, accent) {
  const pos = [], col = [], c = new THREE.Color(), A = [-1, -.86, -.66, -.52, -.29, -.13, .13, .29, .52, .66, .86, 1], B = [0, .1, .19, .3, .42, .48, .62, .72, .84, .93, 1], hub = V(0, .02, -.02);
  const tri = (p, q, w, hue, away) => { const n = q.clone().sub(p).cross(w.clone().sub(p)), m = p.clone().add(q).add(w).divideScalar(3).sub(away); if (n.dot(m) < 0) [q, w] = [w, q]; c.set(hue); for (const v of [p, q, w]) { pos.push(v.x, v.y, v.z); col.push(c.r, c.g, c.b); } }, quad = (a, b, d, e, hue, away) => { tri(a, b, d, hue, away); tri(a, d, e, hue, away); };
  const at = (i, j, k = 1) => { const b = B[j] * Math.PI, back = smooth((B[j] - .45) / .5), w = Math.sin(b) ** .62, a = A[i] * (1.5 + back * .3); return V(Math.sin(a) * w * lerp(.118, .11, back) * k, .036 + Math.cos(a) * w * .113 * k - back * .01 + smooth((B[j] - .6) / .3) * .014 * (1 - Math.abs(A[i])), -.01 + Math.cos(b) * (B[j] < .5 ? .131 : .134) * k); };
  const open = (i, j) => { const q = Math.abs(i - 5); return i >= 0 && i < 11 && ((q === 0 && (j === 2 || j === 3 || j === 6 || j === 7 || j === 8)) || (q === 2 && (j === 2 || j === 3 || j === 5 || j === 6 || j === 7)) || (q === 4 && (j === 3 || j === 4 || j === 6 || j === 7))); };
  for (let i = 0; i < 11; i++) for (let j = 0; j < 10; j++) {
    const o = [at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)], n = [at(i, j, .86), at(i + 1, j, .86), at(i + 1, j + 1, .86), at(i, j + 1, .86)], mid = o[0].clone().add(o[2]).multiplyScalar(.5); quad(...n, black, hub);
    if (open(i, j)) continue; const q = Math.abs(i - 5); quad(...o, j > 7 && q < 4 ? accent : shell, hub);
    for (const [u, v, a, b] of [[i, j - 1, 0, 1], [i + 1, j, 1, 2], [i, j + 1, 2, 3], [i - 1, j, 3, 0]]) if (open(u, v) || u < 0 || u > 10) quad(o[a], o[b], n[b], n[a], u < 0 || u > 10 ? black : dark, mid); // thickness of the shell round each opening
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.computeVertexNormals(); return g;
}
/** Race number, bar plate and down-tube logo, drawn once per bike onto one small texture */
function decals({ number, name, frame, jersey, title }) {
  const cv = document.createElement('canvas'); cv.width = cv.height = 512; const g = cv.getContext('2d'), F = '"Avenir Next Condensed","Arial Narrow","Avenir Next","Segoe UI",sans-serif', light = new THREE.Color(frame).getHSL({}).l > .75, ink = '#1d2729';
  const text = (t, x, y, px, w, c) => { g.font = `800 ${px}px ${F}`; g.fillStyle = c; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(t, x, y, w); };
  g.fillStyle = '#fffaf0'; g.fillRect(0, 0, 256, 256); g.fillStyle = jersey === '#f6f1e4' ? '#3f5a62' : jersey; g.fillRect(0, 0, 256, 46); g.fillRect(0, 238, 256, 18); text(title, 128, 25, 32, 230, '#fffaf0'); text(String(number), 128, 142, 186, 236, ink); g.fillStyle = ink; for (const [x, y] of [[12, 58], [244, 58], [12, 226], [244, 226]]) { g.beginPath(); g.arc(x, y, 4, 0, 7); g.fill(); }
  g.fillStyle = '#fffaf0'; g.fillRect(256, 0, 256, 256); g.fillStyle = frame === '#f6f1e4' ? '#3f5a62' : frame; g.fillRect(256, 0, 256, 40); text(String(number), 384, 128, 176, 236, ink); text((name || 'LOAM').toUpperCase(), 384, 230, 42, 236, ink);
  text('LOAM', 256, 330, 150, 500, light ? ink : '#fffaf0');
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return new THREE.MeshLambertMaterial({ map: t, alphaTest: .45 });
}
/** a flat label showing part of that texture: [x, y, w, h] in pixels */
const label = (w, h, [x, y, a, b], n = 1) => { const g = new THREE.PlaneGeometry(w, h, n, n), u = g.attributes.uv; for (let i = 0; i < u.count; i++) u.setXY(i, (x + u.getX(i) * a) / 512, 1 - (y + (1 - u.getY(i)) * b) / 512); return g; };
export const JOB = { arrive: 1.15, off: 1.9, away: 2.6, fitted: 3.5, done: 5.7 }; // wheel-change timeline, seconds
const R = GEO.wheel, BB = V(0, R - GEO.drop, -.08), COCKPIT = V(0, .88, .366), BAR = V(0, 1.0, .47); // COCKPIT: the point bar and stem are measured from
// These depend on which bike is being drawn. fit() sets them, and every public method of BikeModel calls it first.
let GEOM = BUILDS.race, LAY, RISE = 0, LIFT = 0, REAR, FRONT, SLACK, RAKE, HEAD, AXIS, TRAVEL, REARTRAVEL, BASE, ARM, fitted = '';
// The steering axis runs through the top of the head tube (stack and reach) at the head angle, and passes behind the front axle by the fork's offset.
const steerAt = (y, fwd = 0) => V(0, y, BB.z + GEOM.reach - SLACK * (y - BB.y - GEOM.stack) + fwd), topAt = (y) => steerAt(y + RISE); // topAt: heights around the head tube, which sits higher on a frame with more stack
// The seat tube starts a little ahead of the cranks to clear the wheel; at saddle height the post meets the line of the effective seat angle.
const SEAT0 = .05, seatAt = (y) => V(0, y, BB.z + SEAT0 - LAY * (y - BB.y));
const PIVOT = V(0, .43, -.075); // full suspension: the main frame is sprung; the swingarm and fork lowers follow the ground
function fit(name) {
  if (fitted === name) return; fitted = name; const b = GEOM = BUILDS[name], a = b.head * Math.PI / 180;
  SLACK = 1 / Math.tan(a); RAKE = b.offset / Math.sin(a); RISE = b.stack - GEO.stack; LIFT = GEO.drop - b.drop; LAY = ((1 - BB.y) / Math.tan(b.seat * Math.PI / 180) + SEAT0) / (1 - BB.y);
  // LIFT: cranks that sit higher over the axles. The frame is drawn at one height and both ends stand that much further out of their travel, so the axles are placed where they swing to the right spot
  const arm = PIVOT.z - BB.z + b.rear, low = PIVOT.y - R; REAR = V(0, R, PIVOT.z - Math.sqrt(arm * arm + (low + LIFT) ** 2 - low * low)); FRONT = V(0, R, BB.z + b.front - LIFT * SLACK); HEAD = topAt(.88); AXIS = V(0, 1, -SLACK).normalize(); TRAVEL = b.travF; REARTRAVEL = b.travR; BASE = FRONT.z - REAR.z; ARM = PIVOT.z - REAR.z;
}
fit('race');
const POSES = { seated: { hip: V(0, 1.03, -.24), chest: V(0, 1.385, .185), head: V(0, 1.565, .365) }, stand: { hip: V(0, 1.16, -.04), chest: V(0, 1.53, .3), head: V(0, 1.74, .42) }, attack: { hip: V(0, 1.1, -.42), chest: V(0, 1.33, .06), head: V(0, 1.5, .26) }, foot: { hip: V(0, .95, 0), chest: V(0, 1.45, .1), head: V(0, 1.68, .14) } };
export const RED = '#d62f26'; // fork paint
const vm = new THREE.MeshLambertMaterial({ flatShading: true, vertexColors: true }), KASHIMA = '#dc9c38', dark = '#2b3134', black = '#1b2022', steel = '#b9c1c4';

/** Tyre with a real tread. The outside of the knobs is exactly R, so the wheel stands on the ground rather than in it. */
export function makeWheel(tyre = 'semi') {
  const [w, tall] = { slick: [.032, 0], semi: [.037, .007], knobby: [.039, .01] }[tyre], C = R - tall - w, g = [], knob = (x, y, a, sx, sy, sz, tilt = 0) => g.push(paint(new THREE.BoxGeometry(sx, sy, sz).rotateZ(tilt).translate(x, y, 0).rotateX(a), '#15191b'));
  g.push(paint(new THREE.TorusGeometry(C, w, 8, 40).rotateY(Math.PI / 2), tyre === 'slick' ? '#33393c' : '#262c2f'));
  if (tyre === 'slick') for (const x of [-1, 1]) g.push(paint(new THREE.TorusGeometry(C - .006, .013, 4, 32).scale(1, 1, .7).rotateY(Math.PI / 2).translate(x * w * .78, 0, 0), '#c99a62')); // tan sidewalls
  const n = tyre === 'knobby' ? 44 : 40; if (tall) for (let i = 0; i < n; i++) {
    const a = i / n * Math.PI * 2, half = a + Math.PI / n, mid = R - tall / 2 - .002;
    if (tyre === 'knobby') { if (i % 2) knob(0, mid, a, .02, tall + .008, .019); else for (const q of [-1, 1]) knob(q * .015, mid - .001, a, .013, tall + .008, .021); }
    else for (const q of [-1, 1]) knob(q * .0085, mid, i % 2 ? a : half, .012, tall + .008, .03); // low, close-set centre blocks roll fast
    for (const q of [-1, 1]) knob(q * w * .8, C + w * .66, half, tyre === 'knobby' ? .02 : .017, .017, .02, -q * .72); // shoulder knobs to lean on
  }
  const rim = C - w * .72; for (let i = 0; i < 24; i++) { const a = i * Math.PI / 12, x = i % 2 ? .022 : -.022; g.push(paint(new THREE.BoxGeometry(.0055, rim - .02, .0065).translate(0, (rim + .02) / 2, 0).rotateZ(x / rim).translate(x, 0, 0).rotateX(a + (i % 4 < 2 ? .06 : -.06)), '#4a5459')); }
  g.push(paint(new THREE.TorusGeometry(rim - .006, .017, 5, 40).scale(1, 1, 1.05).rotateY(Math.PI / 2), '#3a4347')); g.push(paint(new THREE.BoxGeometry(.006, .05, .006).translate(0, rim - .045, 0), black)); // carbon rim and valve
  for (const x of [-1, 1]) for (let i = 0; i < 3; i++) g.push(paint(new THREE.RingGeometry(rim - .02, rim - .004, 9, 1, i * 2.094, 1.15).rotateY(x * Math.PI / 2).translate(x * .0205, 0, 0), '#e9e6dc')); // rim graphics
  for (const x of [-1, 1]) g.push(paint(new THREE.CylinderGeometry(.034, .034, .008, 12).rotateZ(Math.PI / 2).translate(x * .024, 0, 0), black));
  for (const q of [1, -1]) g.push(paint(new THREE.RingGeometry(.06, .086, 20).rotateY(q * Math.PI / 2).translate(.038 + q * .002, 0, 0), steel)); for (let i = 0; i < 5; i++) g.push(paint(new THREE.BoxGeometry(.004, .05, .01).translate(.038, .04, 0).rotateX(i * 1.2566), '#59656a')); // disc rotor on its spider
  g.push(paint(new THREE.CylinderGeometry(.02, .02, .12, 8).rotateZ(Math.PI / 2), '#59656a'));
  const m = new THREE.Mesh(mergeGeometries(g.map((q) => (q.index ? q.toNonIndexed() : q))), vm); m.castShadow = true; return m;
}

const cap0 = (jersey) => blend(jersey, '#1f2a3a', .74); // race shorts: a deep shade of the team colour
/** A jointed person. Set the targets in `q`, ease() towards them, then draw(). */
export class Figure {
  constructor(parent, { jersey, helmet, short = cap0(jersey), shoe = '#f6f1e4', cap = false, hat = false, skin = '#e0a47e', kit = 'race' }) {
    const loose = !cap && kit !== 'race', dh = loose && kit === 'dh'; // race: skin-tight. enduro: baggy shorts and knee pads. dh: long sleeves and trousers
    this.body = new THREE.Group(); this.body.rotation.order = 'YXZ'; parent.add(this.body);
    const trim = '#' + new THREE.Color(jersey).lerp(new THREE.Color(jersey === '#f6f1e4' ? '#3f5a62' : '#fff8ea'), .8).getHexString(), deep = '#' + new THREE.Color(jersey).multiplyScalar(.62).getHexString(), pale = '#' + new THREE.Color(skin).multiplyScalar(.86).getHexString(), glove = cap ? skin : dark, bare = !cap;
    const part = (geo) => { const m = new THREE.Mesh(geo, vm); m.castShadow = true; this.body.add(m); return m; }, leg = cap ? short : skin;
    this.torso = part(loose ? torsoGeo(jersey, trim, short, false).scale(1.07, 1, 1.1) : torsoGeo(jersey, trim, short, !cap)); this.hips = part(loose ? hipsGeo(short).scale(1.08, 1, 1.1) : hipsGeo(short)); this.neck = part(loft([ring(-.02, .054, skin), ring(.08, .05, skin), ring(.26, .049, skin)], .24));
    this.arm = [1, -1].map(() => loose ? [part(LOOSE.upper(jersey, trim)), part(dh ? LOOSE.sleeve(jersey, trim, glove) : LOOSE.half(jersey, trim, skin, glove))] : [part(LIMB.upper(cap ? jersey : blend(jersey, trim, .24), cap ? trim : jersey, skin)), part(LIMB.lower(skin, glove, glove))]); this.leg = [1, -1].map(() => loose ? (dh ? [part(LOOSE.trouser(short)), part(LOOSE.leg(short, jersey, '#f6f1e4'))] : [part(LOOSE.baggy(short, jersey, black)), part(LOOSE.pad(black, skin, '#f6f1e4'))]) : [part(LIMB.thigh(short, short, leg, bare)), part(LIMB.shin(leg, cap ? short : '#f6f1e4', cap ? short : '#f6f1e4', bare))]);
    for (const x of cap || loose ? [] : [-.07, 0, .07]) { const q = new THREE.Mesh(paint(loft([ring(.045, .03, deep, .012), ring(.06, .031, deep, .018), ring(.14, .032, deep, .016), ring(.141, N, deep)], .6, 8, .6).translate(x, 0, -.103), deep), vm); this.torso.add(q); } // back pockets
    this.snacks = cap || loose ? [] : [['#f0a02c', 0], ['#7fb441', .07], ['#e4569a', -.07]].map(([hue, x], i) => { // wrapped bars standing in the pockets
      const m = new THREE.Mesh(mergeGeometries([paint(new THREE.BoxGeometry(.036, .075 / .6, .013), hue), paint(new THREE.BoxGeometry(.037, .008 / .6, .0138).translate(0, .024 / .6, 0), '#fff8ea'), paint(new THREE.BoxGeometry(.04, .012 / .6, .006).translate(0, .042 / .6, 0), steel)]), vm); m.position.set(x, .126 / .6 - .5, -.1075); m.rotation.z = [.05, -.12, .1][i]; m.castShadow = true; m.visible = false; this.torso.add(m); return m; });
    this.hand = [1, -1].map((q) => part(mergeGeometries([loft([ring(-.05, .02, glove, .012), ring(-.03, .037, glove, .022), ring(.012, .04, glove, .024), ring(.03, .036, glove, .02), ring(.034, N, glove)], 1, 8, .7).rotateX(Math.PI / 2 - .25).translate(0, .006, -.012), ...[-.027, -.009, .009, .027].map((x) => paint(new THREE.BoxGeometry(.0155, .042, .024).rotateX(.35).translate(x, -.018, .03), cap ? skin : black)), paint(new THREE.BoxGeometry(.017, .02, .045).rotateY(q * .5).translate(-q * .04, -.014, .01), glove), ...(cap ? [] : [paint(new THREE.BoxGeometry(.05, .008, .035).rotateX(.25).translate(0, .03, -.012), jersey)])].map((g) => (g.index ? g.toNonIndexed() : g)).map((g) => (g.deleteAttribute('uv'), g)))));
    this.shoe = [1, -1].map(() => { // sole, upper that wraps the foot, heel cup, dial
      const up = loft([ring(-.113, N, jersey), ring(-.112, .02, jersey, .018), ring(-.105, .034, jersey, .036), ring(-.07, .039, shoe, .044), ring(-.02, .04, shoe, .038), ring(.045, .045, shoe, .03), ring(.095, .04, dark, .023), ring(.125, .024, dark, .015), ring(.13, N, dark)], 1, 10, .75).rotateX(Math.PI / 2), a = up.attributes.position; for (let i = 0; i < a.count; i++) a.setY(i, Math.max(-.026, a.getY(i) * (a.getY(i) > 0 ? 1.25 : 1)) + .008); up.computeVertexNormals();
      return part(mergeGeometries([up, loft([ring(-.119, N, black), ring(-.118, .03, black, .009), ring(-.05, .04, black, .009), ring(.05, .048, black, .009), ring(.115, .034, black, .009), ring(.135, N, black)], 1, 8, .7).rotateX(Math.PI / 2).translate(0, -.026, 0), paint(new THREE.CylinderGeometry(.012, .012, .01, 8).toNonIndexed().translate(0, .052, .005), jersey), paint(new THREE.BoxGeometry(.034, .012, .046).toNonIndexed().translate(0, -.04, .045), '#59656a')])); // the last piece is the cleat
    });
    this.head = new THREE.Group(); const add = (parts) => { const m = new THREE.Mesh(mergeGeometries(parts.map((g) => (g.index ? g.toNonIndexed() : g))), vm); m.castShadow = true; this.head.add(m); };
    const face = [paint(new THREE.IcosahedronGeometry(.105, 1).scale(.88, 1.06, 1), skin), paint(new THREE.IcosahedronGeometry(.07, 1).scale(.92, .72, .95).translate(0, -.066, .038), skin), paint(new THREE.ConeGeometry(.018, .045, 5).rotateX(-.25).translate(0, -.012, .112), pale), paint(new THREE.BoxGeometry(.04, .008, .01).translate(0, -.062, .101), '#9c5a48'), ...[-1, 1].map((x) => paint(new THREE.IcosahedronGeometry(.024, 0).scale(.5, 1, .8).translate(x * .094, -.012, -.004), pale))];
    if (cap || hat) add([...face, paint(new THREE.CylinderGeometry(.1, .112, .085, 12).translate(0, .078, -.006), helmet), paint(new THREE.CylinderGeometry(.09, .1, .018, 12).scale(1, 1, 1.25).translate(0, .04, .085), helmet), ...[-1, 1].map((x) => paint(new THREE.BoxGeometry(.02, .016, .006).translate(x * .036, .018, .1), black))]);
    else if (loose) add([...face, ...fullFace(helmet, helmet === '#2b3134' || new THREE.Color(helmet).getHSL({}).l > .7 ? jersey : trim, dh)].map((g) => { const q = g.index ? g.toNonIndexed() : g; q.deleteAttribute('uv'); return q; }));
    else { // helmet, wraparound glasses, straps
      const h = [...face.map((g) => (g.index ? g.toNonIndexed() : g)), xcHelmet(helmet, trim === helmet || new THREE.Color(helmet).getHSL({}).l > .7 ? jersey : trim), paint(new THREE.CylinderGeometry(.013, .013, .014, 8).rotateX(Math.PI / 2).translate(0, -.012, -.118), black), paint(new THREE.TorusGeometry(.098, .006, 4, 14, Math.PI).rotateX(Math.PI / 2).rotateY(Math.PI).scale(1, 1, 1.15).translate(0, -.012, 0), black)]; // fit dial on its cradle
      for (let i = -3; i <= 3; i++) { const t = i * .2; h.push(paint(new THREE.BoxGeometry(.036, .04, .008).rotateY(t).translate(Math.sin(t) * .105, .01, Math.cos(t) * .11), Math.abs(i) === 3 ? black : '#e08a3a')); } h.push(paint(new THREE.BoxGeometry(.13, .006, .012).translate(0, .031, .108), black));
      for (const x of [-1, 1]) { const J = V(x * .086, -.062, .004), C = V(x * .05, -.109, .032); h.push(tube(V(x * .1, .045, .05), J, .009, black), tube(V(x * .1, .04, -.07), J, .009, black), tube(J, C, .009, black), tube(C, V(0, -.121, .036), .009, black), paint(new THREE.IcosahedronGeometry(.008, 0).translate(J.x, J.y, J.z), black), tube(V(x * .066, .016, .09), V(x * .099, .012, .002), .009, black)); } // straps from both sides of each ear to the chin, and the arms of the glasses
      h.forEach((g) => g.deleteAttribute('uv')); add(h);
    }
    this.body.add(this.head); this.j = V(0, 0, 0);
    this.p = { hip: V(0, 1, 0), chest: V(0, 1.4, .1), head: V(0, 1.6, .2), h0: BAR.clone(), h1: BAR.clone(), f0: V(.1, .05, 0), f1: V(-.1, .05, 0) };
    this.q = Object.fromEntries(Object.keys(this.p).map((k) => [k, this.p[k].clone()]));
  }
  ease(dt) { const e = Math.min(1, dt * 11), fast = Math.min(1, dt * 45); for (const n in this.p) this.p[n].lerp(this.q[n], n.length === 2 ? fast : e); }
  carry(n) { this.snacks.forEach((m, i) => (m.visible = i < n)); }
  draw(nod = 0, turn = 0) {
    const { p } = this;
    place(this.torso, p.hip, tmp2.copy(p.chest).sub(p.hip).setLength(p.chest.distanceTo(p.hip) + .06).add(p.hip)); place(this.neck, p.chest, p.head); place(this.hips, V(0, p.hip.y - .08, p.hip.z - .03), V(0, p.hip.y + .1, p.hip.z + .04)); this.head.position.copy(p.head).lerp(p.chest, .13); this.head.rotation.set(nod, turn, 0, 'YXZ');
    [1, -1].forEach((sd, i) => {
      const sh = V(p.chest.x + sd * .165, p.chest.y - .035, p.chest.z), hd = p['h' + i].clone(), hp = V(sd * .085, p.hip.y - .01, p.hip.z), ft = p['f' + i];
      const reach = hd.distanceTo(sh); if (reach > .63) hd.sub(sh).multiplyScalar(.63 / reach).add(sh); // arms don't stretch
      joint(sh, hd, .32, .32, V(sd * .8, -.6, -.35), this.j); place(this.arm[i][0], sh, this.j); place(this.arm[i][1], this.j, hd); this.hand[i].position.copy(hd);
      const an = V(ft.x, ft.y + .07, ft.z - .112); joint(hp, an, .46, .46, V(sd * .12, .2, 1), this.j); place(this.leg[i][0], hp, this.j); place(this.leg[i][1], this.j, an); this.shoe[i].position.set(ft.x, ft.y + .01, ft.z - .045); // the pedal sits under the ball of the foot
    });
  }
}

// Where the shock is held: `mount` on the frame, `eye` on the swingarm (measured from the main pivot), and how long its can is.
const SHOCKS = {
  flex: { mount: V(0, .762, .15), eye: V(0, .225, -.035), can: .17 }, // race bike: tucked up under the top tube, squeezed straight by the flexing seatstays
  vpp: { mount: V(0, .535, .085), eye: V(0, .085, -.02), can: .125 }, // low down, running back through a tunnel in the seat tube
};
const UPPER = { top: V(0, .715, -.07), eye: V(0, .13, .02) }, LOWER_LINK = [V(0, .355, -.03), V(0, -.03, -.03)], KINK = V(0, .425, .08); // VPP: slotted upper link, short lower link by the cranks, and the bend in the down tube
// Horst link as on a current cross-country race bike: a short black link pivots low on the seat tube. The seatstay bolts to its back end, and so does a yoke that
// straddles the seat tube and pushes the shock up and forward into a bracket under the top tube. Axle up -> link swings up -> shock squeezed.
const HORST = { pivot: V(0, .515, -.1), stay: V(0, .54, -.2), yoke: V(0, .54, -.172), mount: V(0, .742, .1), low: V(0, -.05, .085), arm: .15, stroke: .1 };
class Spring { // one end's suspension, in metres of compression
  constructor(max = TRAVEL) { this.max = max; this.c = Math.min(.03, max); this.v = 0; }
  step(dt, target) { this.v += ((target - this.c) * 420 - this.v * 19) * dt; this.c += this.v * dt; if (this.c < 0 || this.c > this.max) { this.c = clamp(this.c, 0, this.max); if (this.c === this.max && this.v > .5) this.bottom = true; this.v *= -.15; } }
}

/** The path of a chain round toothed wheels: each is [z, y, radius, x, sense], sense 1 or -1 for which way round it runs. Straight runs are exact tangents, so
 *  the loop has no kinks or gaps. Returns points [x, y, z] with the distance along the loop. */
// a wheel is [z, y, radius, x, turning, [radius, x] where the chain leaves it, if it is climbing from one cog to another]
function loop(wheels) {
  const n = wheels.length, runs = wheels.map((A, i) => { const B = wheels[(i + 1) % n], dz = B[0] - A[0], dy = B[1] - A[1], k = B[4] * B[2] - A[4] * (A[5]?.[0] ?? A[2]), q = dz * dz + dy * dy, m = Math.sqrt(Math.max(0, q - k * k)), u = (dz * m + dy * k) / q, v = (dy * m - dz * k) / q, at = (W) => Math.atan2(-W[4] * u, W[4] * v); return [at(A), at(B)]; }); // u, v: direction of the straight run
  const pts = []; let len = 0; const add = (x, y, z) => { const l = pts[pts.length - 1]; if (l) len += Math.hypot(x - l[0], y - l[1], z - l[2]); pts.push([x, y, z, len]); };
  wheels.forEach((W, i) => { const from = runs[(i + n - 1) % n][1], to = runs[i][0]; let turn = ((to - from) * W[4]) % (Math.PI * 2); if (turn < 0) turn += Math.PI * 2; if (turn > 6) turn = 0; const steps = Math.max(1, Math.ceil(turn / .16)); for (let j = 0; j <= steps; j++) { const a = from + W[4] * turn * j / steps; const f = j / steps, [q, x] = W[5] ? [lerp(W[2], W[5][0], f), lerp(W[3], W[5][1], f)] : [W[2], W[3]]; add(x, W[1] + Math.sin(a) * q, W[0] + Math.cos(a) * q); } });
  add(...pts[0]); return { pts, len };
}
const RING = .096, LINKS_N = 72, COG = (g) => [.092 - g * .0056, -.052 - g * .0036]; // chain radius and sideways position on each of the 12 cogs, easiest first
const TOP = V(-.07, -.125, .035), LOWER = V(-.07, -.192, .06), m4 = new THREE.Matrix4(), one = V(1, 1, 1), qx = new THREE.Quaternion(), XAXIS = V(1, 0, 0);

export class BikeModel {
  constructor(scene, { frame = '#dc4a38', jersey = '#efb648', helmet = '#f6f1e4', fork = '#e8e3d5', setup = DEFAULT, number = 10, name = '', skin } = {}) {
    const build = this.build = ['enduro', 'dh'].includes(setup.bike) ? setup.bike : 'race', big = build !== 'race', dh = build === 'dh'; fit(build);
    const stanchion = fork === RED ? '#15191b' : KASHIMA; // red forks come with black tubes and a black shock shaft, the rest with gold
    const hard = setup.bike === 'hardtail', T = hard ? .85 : dh ? 1.2 : big ? 1.1 : 1; this.hard = hard; const horst = !hard && !['flex', 'vpp'].includes(setup.susp); this.horst = horst; const vpp = !hard && setup.susp === 'vpp', foot = vpp ? KINK : BB, tip = topAt(.866);
    this.root = new THREE.Group(); this.root.scale.setScalar(GEO.scale); this.bike = new THREE.Group(); this.sprung = new THREE.Group(); this.root.add(this.bike); this.bike.add(this.sprung); scene.add(this.root); this.root.rotation.order = this.bike.rotation.order = 'YXZ';
    const mesh = (parts, parent) => { const m = new THREE.Mesh(mergeGeometries(parts.map((g) => (g.index ? g.toNonIndexed() : g))), vm); m.castShadow = true; parent.add(m); return m; }, L = (v) => v.clone().sub(HEAD);
    // main triangle, with the shock hung under the top tube
    mesh([tube(foot, tip, .075 * T, frame), ...(vpp ? [tube(BB, KINK, .08 * T, frame), paint(new THREE.IcosahedronGeometry(.0425 * T, 1).translate(0, KINK.y, KINK.z), frame)] : []), tube(seatAt(BB.y + .01), seatAt(.745), .055 * T, frame), tube(seatAt(.722), topAt(.905), .05 * T, frame), tube(topAt(.852), topAt(.935), .08, frame), tube(topAt(.846), topAt(.857), .088, black), tube(topAt(.93), topAt(.94), .088, black), tube(seatAt(.67), V(0, .75, -.085), .042 * T, frame), tube(V(-.05, BB.y, BB.z), V(.05, BB.y, BB.z), .088, frame), ...(hard ? [] : horst ? [...[-.03, .03].map((x) => tube(V(x, HORST.mount.y - .012, HORST.mount.z), V(x * .5, .812, .135), .03, frame)), tube(V(-.05, HORST.mount.y, HORST.mount.z), V(.05, HORST.mount.y, HORST.mount.z), .032, black), tube(V(-.042, .715, .105), V(-.02, .705, .115), .034, '#dc3a34'), tube(V(-.03, .7, .113), V(-.075, .682, .131), .013, '#3a7fc0'), tube(V(0, .44, -.06), V(0, .4, -.085), .06, frame)] : vpp ? [tube(V(0, .43, .05), V(0, .53, .1), .05, frame), tube(V(0, .5, .16), V(0, .53, .1), .05, frame), tube(V(-.05, .535, .085), V(.05, .535, .085), .03, black), // bump on the down tube that holds the shock
      tube(seatAt(.46).add(V(0, 0, .03)), seatAt(.6).add(V(0, 0, .03)), .084, frame), tube(V(0, .705, -.081), V(0, .755, -.09), .05, frame), tube(V(-.04, UPPER.top.y, UPPER.top.z), V(.04, UPPER.top.y, UPPER.top.z), .04, black), tube(V(-.043, UPPER.top.y, UPPER.top.z), V(.043, UPPER.top.y, UPPER.top.z), .016, steel), // tunnel through the seat tube, lug for the upper link
      tube(V(0, .597, .062), V(0, .578, -.05), .056, black), tube(V(0, .595, .05), V(0, .54, .055), .04, black), tube(V(0, .5975, .065), V(0, .599, .073), .03, '#3a7fc0')] // reservoir riding on top
      : [tube(V(-.032, .762, .15), V(.032, .762, .15), .028, black), tube(V(0, .765, .152), V(0, .815, .158), .04, frame), tube(V(-.05, .752, .125), V(-.03, .757, .13), .02, '#3a7fc0')])], this.sprung);
    // seat post and saddle: a dropper slides down inside the seat tube
    this.fixed = setup.post === 'fixed'; this.post = new THREE.Group(); this.sprung.add(this.post); mesh([tube(seatAt(.62), seatAt(.92), this.fixed ? .032 : .036, this.fixed ? '#c9ced0' : KASHIMA), loft([ring(-.421, N, black), ring(-.42, .03, black, .012), ring(-.4, .062, black, .017), ring(-.33, .066, black, .017), ring(-.25, .036, black, .017), ring(-.14, .02, black, .014), ring(-.12, N, black)], 1, 10, .8).rotateX(Math.PI / 2).translate(0, .938, 0), ...[-.02, .02].map((x) => tube(V(x, .915, -.35), V(x, .915, -.2), .008, steel)), ...(this.fixed ? [] : [tube(seatAt(.893), seatAt(.92), .045, black)])], this.post);
    if (!this.fixed) mesh([tube(seatAt(.738), seatAt(.764), .062, dark)], this.sprung);
    // rear: chainstays, seatstays and rocker link turn together on the main pivot
    this.swing = new THREE.Group(); this.swing.position.copy(PIVOT); this.sprung.add(this.swing); const ax = REAR.clone().sub(PIVOT), side = (v, x) => V(x, v.y, v.z);
    if (hard) mesh([-.055, .055].flatMap((x) => [tube(V(x * .7, BB.y - PIVOT.y - .01, .02), V(x * 1.04, BB.y - PIVOT.y, -.045), .026, frame), tube(V(x * 1.04, BB.y - PIVOT.y, -.045), side(ax, x * 2), .023, frame), tube(side(ax, x * 2), V(x * 1.2, .235, -.12), .022, frame), tube(V(x * 1.2, .235, -.12), V(x * .4, .295, -.075), .022, frame), tube(side(ax, x * .5), side(ax, x * 2.2), .036, black)]), this.swing);
    else {
      const kind = this.kind = horst ? 'horst' : setup.susp, disc = (p, r, c = '#c9ced0', w = .19) => paint(new THREE.CylinderGeometry(r, r, w, 8).rotateZ(Math.PI / 2).translate(0, p.y, p.z), c), O = V(0, 0, 0), knee = ax.clone().add(HORST.low), OUT = 1.6, chainstay = (x, w, end, to = 1.5) => { const a = side(O, x * .5), b = V(x * 1.02, -.055, -.055), c = V(x * 1.08, -.08, -.19), d = side(end, x * to); return [tube(a, b, w, frame), tube(b, c, w * .74, frame), tube(c, d, w * .85, frame)]; }, parts = [disc(O, .034, frame, .1), disc(O, .014, steel, .108)];
      parts.push(disc(ax, .02, black, .25)); for (const x of [-.07, .07]) {
        if (kind === 'flex') parts.push(...chainstay(x, .038, ax, OUT), tube(side(ax, x * 1.72), V(x * 1.5, lerp(ax.y, .225, .5), lerp(ax.z, -.035, .5)), .021, frame), tube(V(x * 1.5, lerp(ax.y, .225, .5), lerp(ax.z, -.035, .5)), V(x * .6, .225, -.035), .021, frame)); // one piece, thin stays that bend, no pivot at the back
        else if (kind === 'horst') parts.push(...chainstay(x, .04, knee), tube(side(knee, x * 1.5), side(ax, x * OUT), .03, frame)); // chainstay, then the little dropout link up to the axle
        else parts.push(...chainstay(x, .04, ax, OUT), tube(side(ax, x * 1.72), V(x * 1.5, .035, -.23), .034, frame), tube(V(x * 1.5, .035, -.23), side(UPPER.eye, x * .72), .042, frame), tube(V(x * .52, -.01, -.005), side(UPPER.eye, x * .72), .046, frame)); // one-piece rear triangle: stay, strut and chainstay
      }
      if (kind === 'horst') for (const x of [-.107, .107]) parts.push(disc(knee, .02, black, .036).translate(x, 0, 0)); // one short pivot each side: the wheel runs between them
      if (kind === 'flex') parts.push(disc(V(0, .225, -.035), .017, frame, .098), disc(V(0, .225, -.035), .008, steel, .104));
      if (kind === 'vpp') parts.push(disc(UPPER.eye, .026, frame, .142), disc(UPPER.eye, .014, black, .148), disc(SHOCKS.vpp.eye, .014, black, .07)); mesh(parts, this.swing);
      if (horst) {
        const H = HORST, q = (v, x) => V(x, v.y - H.pivot.y, v.z - H.pivot.z); this.rocker = new THREE.Group(); this.rocker.position.copy(H.pivot); this.sprung.add(this.rocker);
        mesh([...[-.05, .05].map((x) => tube(q(H.pivot, x), q(H.stay, x * 1.46), .034, black)), disc(V(0, 0, 0), .03, black, .125), disc(V(0, 0, 0), .013, steel, .132), ...[-.085, .085].flatMap((x) => [disc(q(H.stay, 0), .022, black, .058).translate(x, 0, 0), disc(q(H.stay, 0), .01, steel, .064).translate(x, 0, 0)])], this.rocker); // each arm outside the tyre, joined only at the pivot
        this.yoke = [-.062, .062].map((x) => { const m = new THREE.Mesh(rod, mat(black)); m.scale.set(.026, 1, .026); m.castShadow = true; this.sprung.add(m); return { m, x }; }); this.band = new THREE.Mesh(rod, mat('#dc3a34')); this.band.scale.set(.05, .012, .05); this.sprung.add(this.band);
        this.stays = [-.12, .12].map((x) => { const m = new THREE.Mesh(rod, mat(frame)); m.scale.set(.026, 1, .034); m.castShadow = true; this.sprung.add(m); return { m, x }; }); const A = ax.clone().add(PIVOT); this.stayL = [A.distanceTo(H.stay), H.pivot.distanceTo(H.stay)]; this.stayA = Math.atan2(H.stay.z - H.pivot.z, H.stay.y - H.pivot.y);
      }
      if (kind === 'vpp') { // links are one unit long so place() can stand them between their two pivots
        const arm = [-.024, .024].flatMap((x) => [...[-.0125, .0125].map((z) => paint(new THREE.BoxGeometry(.011, 1, .009).translate(x, 0, z), black)), ...[[.38, .3], [-.42, .2]].map(([y, h]) => paint(new THREE.BoxGeometry(.0112, h, .032).translate(x, y, 0), black))]);
        this.links = [[mesh(arm, this.sprung), UPPER.top, UPPER.eye], [mesh([paint(new THREE.BoxGeometry(.07, 1.3, .04), black)], this.sprung), ...LOWER_LINK]].map(([m, from, to]) => ({ m, from, to }));
      }
      if (!horst) this.shock = SHOCKS[kind];
    }
    this.rear = makeWheel(setup.rear); this.rearHub = new THREE.Group(); this.rearHub.position.copy(ax); this.rearHub.add(this.rear); this.swing.add(this.rearHub); this.mech = new THREE.Group(); this.mech.position.copy(ax); this.swing.add(this.mech); // derailleur cage: slides sideways with the chain
    mesh([tube(TOP.clone().add(V(-.011, .012, -.004)), LOWER.clone().add(V(-.011, -.01, .004)), .017, black), ...[TOP, LOWER].flatMap((q) => [paint(new THREE.CylinderGeometry(.017, .017, .005, 12).rotateZ(Math.PI / 2).translate(q.x, q.y, q.z), '#59656a'), paint(new THREE.CylinderGeometry(.006, .006, .02, 8).rotateZ(Math.PI / 2).translate(q.x - .004, q.y, q.z), steel)])], this.mech); this.mechArm = new THREE.Mesh(rod, mat(black)); this.mechArm.scale.set(.034, 1, .034); this.mechArm.castShadow = true; this.swing.add(this.mechArm); this.axle = ax;
    mesh([paint(new THREE.BoxGeometry(.026, .034, .05).rotateX(-.5).translate(.044, ax.y + .07, ax.z + .06), black), tube(V(.05, ax.y + .078, ax.z + .068), V(.1, ax.y, ax.z), .018, black), tube(V(.06, ax.y, ax.z), V(.1, ax.y, ax.z), .03, black)], this.swing); this.rear.add(new THREE.Mesh(mergeGeometries(Array.from({ length: 12 }, (_, i) => { const [q, x] = COG(i); return paint(new THREE.CylinderGeometry(q - .003, q - .003, .0022, 22).rotateZ(Math.PI / 2).translate(x, 0, 0), i % 2 ? '#4d575b' : '#737e83'); })), vm)); // cassette, one cog per gear
    this.can = new THREE.Mesh(horst ? loft([ring(0, .02, black), ring(.004, .036, black), ring(.05, .04, dark), ring(.056, .034, dark), ring(.1, .034, black), ring(.104, .037, black), ring(.118, .037, black), ring(.12, N, black)], .12, 10) : rod, horst ? vm : mat(dark)); this.can.scale.set(...(horst ? [1, 1, 1] : [.085, 1, .085])); this.can.castShadow = true; this.shaft = new THREE.Mesh(rod, mat(stanchion)); this.shaft.scale.set(.042, 1, .042); if (!horst) this.can.scale.set(...(vpp ? [.07, 1, .07] : [.062, 1, .062])); this.can.visible = this.shaft.visible = !hard; this.sprung.add(this.can, this.shaft);
    if (big) { // a coil spring round the shock, one unit long so place() can squeeze it
      const turn = (t) => V(Math.cos(t * 13 * Math.PI) * .037, (t - .5) * .17, Math.sin(t * 13 * Math.PI) * .037), path = new THREE.CatmullRomCurve3(Array.from({ length: 79 }, (_, i) => turn(i / 78)));
      this.coil = new THREE.Mesh(new THREE.TubeGeometry(path, 110, .0062, 5).scale(1, 1 / .17, 1), mat(fork === RED ? '#e8e3d5' : fork)); this.coil.castShadow = true; this.sprung.add(this.coil); this.can.scale.set(.7, 1, .7);
    }
    // fork: gold stanchions stay with the frame, the lowers and wheel slide up them
    this.fork = new THREE.Group(); this.fork.position.copy(HEAD); this.sprung.add(this.fork); this.lowers = new THREE.Group(); this.fork.add(this.lowers);
    const leg = (x, y) => { const v = steerAt(y > .7 ? y + RISE : y, RAKE); v.x = x; return L(v); }, H = (v) => v.sub(COCKPIT); mesh([...[-.075, .075].flatMap((x) => [tube(leg(x, dh ? .97 : .835), leg(x, .5), dh ? .041 : big ? .039 : .036, stanchion), tube(leg(x, .806), leg(x, .856), .052, black), ...(dh ? [tube(leg(x, .935), leg(x, .972), .054, black)] : [])]), // each leg sits in its own socket of the crown
      ...(dh ? [tube(leg(-.075, .953), leg(.075, .953), .036, black), tube(leg(0, .953), L(topAt(.95)), .05, black)] : []), tube(leg(-.075, .838), leg(.075, .838), .042, black), tube(leg(0, .838), L(topAt(.852)), .06, black), tube(L(topAt(.84)), L(topAt(.99)), .036, black), tube(L(topAt(.94)), L(topAt(.955)), .05, dark), // crown, steerer, spacer
      tube(L(topAt(.955)), L(topAt(.99)), .046, black), tube(L(topAt(.973)), H(V(0, 1.008, .382)), .042, black), tube(H(V(-.028, 1.01, .38)), H(V(.028, 1.01, .38)), .046, black), tube(H(V(-.38, 1.01, .38)), H(V(.38, 1.01, .38)), .03, dark), ...[-1, 1].flatMap((q) => [tube(H(V(q * .27, 1.01, .38)), H(V(q * .385, 1.01, .38)), .036, frame), tube(H(V(q * .19, 1.005, .4)), H(V(q * .33, .985, .465)), .014, '#c9ced0'), tube(H(V(q * .2, 1.005, .395)), H(V(q * .25, 1.005, .4)), .036, '#273338')]), paint(new THREE.BoxGeometry(.166, .166, .006).rotateX(-.25).translate(0, .083, .102), dark), ...[-.052, .052].flatMap((x) => [tube(H(V(x, 1.01, .375)), H(V(x, 1.004, .456)), .016, black), tube(H(V(x - .012, 1.01, .38)), H(V(x + .012, 1.01, .38)), .042, black)]), ...[-1, 1].map((q) => tube(H(V(q * .2, 1.0, .395)), H(V(q * .06, .87, .448)), .009, black)), tube(H(V(.06, .87, .448)), H(V(.092, .795, .455)), .009, black), tube(H(V(-.06, .87, .448)), H(V(-.03, .8, .43)), .009, black)], this.fork);
    const D = this.decal = decals({ number, name, frame, jersey, title: BANNER[dh ? 'down' : big ? 'four' : ''] || 'LOAM XCO' }), sticker = (g, parent) => parent.add(new THREE.Mesh(g, D)); sticker(label(.16, .16, [256, 0, 256, 256]).rotateX(-.25).translate(0, .084, .1065), this.fork);
    { const d0 = foot, d1 = tip, mid = d0.clone().lerp(d1, vpp ? .62 : .7), a = -Math.atan2(d1.y - d0.y, d1.z - d0.z); for (const q of [-1, 1]) sticker(label(.27, .058, [0, 256, 512, 148]).rotateY(q * Math.PI / 2).rotateX(a).translate(q * (.0374 * T + .0012), mid.y, mid.z), this.sprung); }
    // bottle on the down tube
    if (!dh) { // stands clear of the tube, held by a cage bolted to it; shorter where the shock lies across the frame
      const low = tip.clone().sub(foot).normalize(), out = V(0, low.z, -low.y), at = (d, off) => foot.clone().addScaledVector(low, d).addScaledVector(out, off), rail = .0405 * T + .006, c = rail + .046, [a, b] = hard ? [.13, .35] : horst ? [.1, .29] : vpp ? [.2, .37] : [.12, .34];
      this.bottle = mesh([tube(at(a, c), at(b - .045, c), .068, '#4fb6d8'), tube(at(b - .045, c), at(b - .03, c), .062, '#3a93b3'), tube(at(b - .03, c), at(b, c), .068, '#4fb6d8'), tube(at(b, c), at(b + .018, c), .056, '#fff8ea'), tube(at(b + .018, c), at(b + .034, c), .024, '#273338')], this.sprung); // bottle, grip groove, lid, nozzle
      mesh([tube(at(a - .008, rail), at(b - .03, rail), .017, black), tube(at(a - .01, c), at(a + .012, c), .077, black), tube(at(b - .075, c), at(b - .063, c), .077, black), tube(at(a - .004, rail), at(a - .004, c), .02, black), ...[.04, .11].map((d) => tube(at(a + d, rail - .012), at(a + d, rail + .004), .022, steel))], this.sprung); // rail, cup, band, bolts
    }
    const seal = new THREE.Quaternion().setFromUnitVectors(UP, AXIS); mesh([...[-.075, .075].map((x) => { const c = leg(x, .612); return paint(new THREE.CylinderGeometry(.024, .029, .016, 12).applyQuaternion(seal).translate(c.x, c.y, c.z), black); }), ...[-.075, .075].flatMap((x) => [tube(leg(x, .61), L(V(x, R, FRONT.z)), big ? .063 : .056, fork), tube(leg(x, .6), L(V(x, .78, FRONT.z - .08)), .03, fork)]), tube(L(V(-.09, .78, FRONT.z - .08)), L(V(.09, .78, FRONT.z - .08)), .04, fork), tube(L(V(-.09, R, FRONT.z)), L(V(.09, R, FRONT.z)), .026, black), paint(new THREE.BoxGeometry(.028, .055, .034).rotateX(-.45).translate(.048, R + .078 - HEAD.y, FRONT.z - .06 - HEAD.z), black), tube(L(V(.07, R + .1, FRONT.z - .055)), L(V(.092, .6, FRONT.z - .09)), .009, black), tube(L(V(.092, .6, FRONT.z - .09)), L(V(.092, .77, FRONT.z - .08)), .009, black), ...(big ? Array.from({ length: 7 }, (_, i) => { const a = -.5 + i * .3; return paint(new THREE.BoxGeometry(i === 0 || i === 6 ? .06 : .088, .006, .125).translate(0, R + .024, 0).rotateX(-a), black).translate(0, L(FRONT).y, L(FRONT).z); }) : [])], this.lowers); // big bikes carry a mudguard over the front tyre
    this.hub = new THREE.Group(); this.hub.position.copy(L(FRONT)); this.front = makeWheel(setup.front); this.hub.add(this.front); this.lowers.add(this.hub);
    const chain = new Swarm(unit, new THREE.MeshLambertMaterial(), LINKS_N); chain.frustumCulled = false; chain.castShadow = true; for (let i = 0; i < LINKS_N; i++) chain.setColorAt(i, new THREE.Color(i % 2 ? '#a9b2b5' : '#e6ebec')); this.sprung.add(chain); this.chain = [chain]; this.cog = this.reach = 4;
    this.crank = mesh([...Array.from({ length: 32 }, (_, i) => paint(new THREE.BoxGeometry(.003, .012, .007).translate(-.072, .094, 0).rotateX(i * Math.PI / 16), '#c9ced0')), paint(new THREE.CylinderGeometry(.09, .09, .005, 32).rotateZ(Math.PI / 2).translate(-.072, 0, 0), '#8e9698'), tube(V(.097, 0, 0), V(.097, .17, 0), .03, dark), tube(V(-.097, 0, 0), V(-.097, -.17, 0), .03, dark), tube(V(-.1, 0, 0), V(.1, 0, 0), .03, black)], this.sprung); this.crank.position.copy(BB);
    // clip-in pedals: they turn on their axles, so they stay flat against the cleats all the way round
    this.pedals = [1, -1].map((q) => mesh([tube(V(-q * .056, 0, 0), V(q * .032, 0, 0), .02, steel), paint(new THREE.BoxGeometry(.056, .016, .05), dark), paint(new THREE.BoxGeometry(.05, .02, .012).translate(0, 0, .03), '#59656a'), paint(new THREE.BoxGeometry(.05, .02, .012).translate(0, 0, -.03), '#59656a')], this.sprung));
    this.fig = new Figure(this.root, { jersey, helmet, skin, kit: build }); { // the race number is pinned on, so it follows the curve of the back
      const g = label(.205, .205, [0, 0, 256, 256], 12).rotateY(Math.PI).scale(1, 1 / .6, 1).translate(0, .308 / .6 - .5, 0), a = g.attributes.position, back = new THREE.Mesh(this.fig.torso.geometry, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })), ray = new THREE.Raycaster();
      for (let i = 0; i < a.count; i++) { ray.set(tmp.set(a.getX(i), a.getY(i), -1), tmp2.set(0, 0, 1)); a.setZ(i, (ray.intersectObject(back)[0]?.point.z ?? -.11) - .0035); } g.computeVertexNormals(); sticker(g, this.fig.torso);
    }
// both start at the mouth and run away from it along +y: nozzle, lid, bottle; and a bar with its wrapper peeled back
    const hold = (parts) => { const m = mesh(parts, this.fig.body); m.visible = false; return m; }, up = (a, b, w, c) => tube(V(0, a, 0), V(0, b, 0), w, c);
    this.pump = new THREE.Mesh(rod, mat(steel)); this.pump.scale.set(.044, 1, .044); this.pump.castShadow = true; this.fig.body.add(this.pump); this.pump.visible = false;
    this.held = { drink: hold([up(0, .022, .022, '#273338'), up(.02, .04, .054, '#fff8ea'), up(.039, .07, .068, '#4fb6d8'), up(.07, .085, .062, '#3a93b3'), up(.085, .2, .068, '#4fb6d8')]), eat: hold([paint(new THREE.BoxGeometry(.03, .045, .012).translate(0, .02, 0), '#8a5a34'), paint(new THREE.BoxGeometry(.037, .06, .015).translate(0, .07, 0), '#f0a02c'), paint(new THREE.BoxGeometry(.044, .012, .019).translate(0, .042, 0), '#fff8ea')]) };
    this.turn = 0; this.roll = 0; this.crouch = 0; this.spin = 0; this.sf = new Spring(TRAVEL); this.sr = new Spring(hard ? 0 : REARTRAVEL); this.lastBump = 0; this.late = []; this.hits = []; this.work = 0; this.bob = makeSetup(setup).bob;
  }

  /** see-through, for riders who can't be touched */
  ghost() { const seen = new Map(); this.root.traverse((o) => { if (!o.isMesh) return; const thin = (m) => { if (!seen.has(m)) { const c = m.clone(); c.alphaHash = true; c.opacity = .5; seen.set(m, c); } return seen.get(m); }; o.material = Array.isArray(o.material) ? o.material.map(thin) : thin(o.material); o.castShadow = false; }); }
  _suspension(r, dt) {
    const on = r.state === 'ride', hit = Math.max(0, r.bump - this.lastBump); this.lastBump = r.bump; this.hits.length = 0;
    if (on && hit > .02) { this.sf.v += hit * 5.5; this.hits.push({ end: 'front', v: hit * 5.5 }); this.late.push({ t: Math.min(.3, 1.4 / Math.max(r.v, 3)), hit }); } // front wheel first, rear a wheelbase later
    this.late = this.late.filter((h) => { if ((h.t -= dt) > 0) return true; this.sr.v += h.hit * 5.5; this.hits.push({ end: 'rear', v: h.hit * 5.5 }); return false; });
    const chatter = on && !r.air ? ({ rock: .05, grass: .035, mud: .012 }[r.surface] || .006) * Math.min(1, r.v / 6) : 0, nf = noise(r.s * 1.9, 3) * chatter, nr = noise(r.s * 1.9 - 2.2, 3) * chatter;
    for (let t = dt; t > 1e-5; t -= 1 / 120) { const h = Math.min(t, 1 / 120); this.sf.step(h, .04 + nf); this.sr.step(h, .04 + nr); } // the small stuff: rocks, roots and chatter
    // the big movements come straight from the physics
    const go = on ? 1 : 0, F = clamp((r.susF ?? .035) / GEO.scale * go + this.sf.c - Math.min(.04, this.sf.max), 0, this.sf.max * .8) - LIFT, B = clamp((r.susR ?? .035) / GEO.scale * go + this.sr.c - Math.min(.04, this.sr.max), 0, this.sr.max * .9) - LIFT, was = this.at || [F, B], vf = dt ? (F - was[0]) / dt : 0, vr = dt ? (B - was[1]) / dt : 0; this.at = [F, B];
    this.work = on ? (Math.abs(vf) + (this.hard ? 0 : Math.abs(vr))) * .7 : 0; this.rest = (this.rest || 0) - dt; if (on && this.rest <= 0 && Math.max(vf, vr) > .7) { this.rest = .16; this.hits.push({ end: vf > vr ? 'front' : 'rear', v: Math.max(vf, vr) }); }
    if (on && r.thuds !== this.thuds && this.thuds != null) this.hits.push({ end: 'bottom', v: 2 }); this.thuds = r.thuds;
    const axle = this.rearHub.position.clone(); this.sag = (B * FRONT.z - F * REAR.z) / BASE;
    this.sprung.position.y = -this.sag; this.sprung.rotation.x = (F - B) / BASE; this.swing.rotation.x = Math.asin(clamp(B / ARM, -.5, .5)); this.lowers.position.copy(AXIS).multiplyScalar(F / AXIS.y);
    axle.applyAxisAngle(V(1, 0, 0), this.swing.rotation.x).add(PIVOT); let from = this.shock?.mount || HORST.mount, end;
    if (this.horst) { // axle up -> seatstay up -> rocker turns -> shock squeezed
      const S = joint(axle, HORST.pivot, ...this.stayL, V(0, 1, -.2), V(0, 0, 0)), turn = this.rocker.rotation.x = Math.atan2(S.z - HORST.pivot.z, S.y - HORST.pivot.y) - this.stayA;
      for (const { m, x } of this.stays) place(m, V(x, axle.y, axle.z), V(x * .79, S.y, S.z)); from = HORST.mount; const eye = HORST.yoke.clone().sub(HORST.pivot).applyAxisAngle(V(1, 0, 0), turn).add(HORST.pivot), line = from.clone().sub(eye).normalize(); end = eye.clone().addScaledVector(line, HORST.arm);
      for (const { m, x } of this.yoke) place(m, V(x, eye.y, eye.z), V(x * .32, end.y, end.z)); this.band.position.copy(eye).addScaledVector(line, HORST.arm + .012); this.band.quaternion.setFromUnitVectors(UP, line);
    } else end = (this.shock?.eye || V(0, .2, 0)).clone().applyAxisAngle(V(1, 0, 0), this.swing.rotation.x).add(PIVOT);
    const mid = from.clone().lerp(end, Math.min(this.horst ? .118 : this.shock?.can || .1, from.distanceTo(end) - .008) / from.distanceTo(end)); place(this.can, from, mid); if (this.coil) { place(this.coil, from.clone().lerp(end, .14), from.clone().lerp(end, .97)); this.can.scale.set(.7, 1, .7); } place(this.shaft, mid, end); this.post.position.set(0, -.15, .15 * LAY).multiplyScalar(this.drop || 0); this._chain(r, dt);
    for (const { m, from, to } of this.links || []) { place(m, from, V(0, 0, 0).copy(to).applyAxisAngle(V(1, 0, 0), this.swing.rotation.x).add(PIVOT)); }
  }

  update(r, dt) {
    fit(this.build);
    const { root, bike } = this, { body, p, q } = this.fig, st = r.state, on = st === 'ride', stage = st === 'crash' ? r.stage || 'tumble' : '', k = stage ? clamp((r.stageT || 0) / (FALL[stage] + (stage === 'fetch' && r.flip ? .4 : 0)), 0, 1) : 0, raised = stage === 'run' || stage === 'jump' ? 1 : stage === 'fetch' ? smooth((k - .5) / .5) : 0, seat = stage === 'jump' ? smooth(k / .8) : 0;
    if (!stage) this.rag = null; else if (!this.rag) { body.updateWorldMatrix(true, false); this.rag = new Ragdoll(this.fig, r, GEO.scale); this.laid = null; }
    root.position.set(r.x, r.y + r.bump * .06 * Math.abs(Math.sin(performance.now() * .03)), r.z); root.rotation.set(-r.pitch - r.bump * .04, r.yaw + (r.whipA || 0) * .12, on ? -r.lean : 0); // plus the whip
    this._suspension(r, dt);
    // wheel change: a stand lifts the front while the mechanic swaps the wheel (see mechanic.js)
    const job = st === 'service' ? r.stateT : -1, lift = job < 0 ? 0 : smooth((job - 1.2) / .4) * (1 - smooth((job - 5.3) / .4)) * .2, snapped = r.flat === 'chain', done = st === 'run' ? (r.mend || 0) / mendTime(r) : 0, flat = !snapped && ((st === 'run' && done < .5) || (job >= 0 && job < JOB.off)); for (const m of this.chain) m.visible = !(snapped && ((st === 'run' && done < .6) || (job >= 0 && job < JOB.fitted)));
    const back = r.flat !== 'front', out = !snapped && job >= JOB.off && job < JOB.fitted; this.jobHub = back ? this.rearHub : this.hub;
    for (const [h, y, mine] of [[this.hub, FRONT.y - HEAD.y, !back], [this.rearHub, REAR.y - PIVOT.y, back]]) { const f = flat && mine; h.visible = !(out && mine); h.scale.set(f ? 1.35 : 1, f ? .86 : 1, 1); h.position.y = y - (f ? .05 : 0); }
    this.over = clamp((this.over || 0) + (r.mending && done < .93 ? 1.5 : -1.5) * dt, 0, 1); if (r.mending && done > .82 && done < .92) this.spin += dt * 11; // a test spin
    if (job > JOB.fitted) this.spin += dt * 13 * smooth((job - JOB.fitted - .5) / .3) * (1 - smooth((job - 4.9) / .5));
    this.roll += r.v * dt / R; this.rear.rotation.x = this.roll + (back ? this.spin : 0); this.front.rotation.x = this.roll + (back ? 0 : this.spin); this.tail = (this.tail || 0) + (r.wheelspin || 0) * dt / R; this.rear.rotation.x += this.tail;
    // bars turn as far as the corner needs: a lot at walking pace, a touch at speed, and into the slide when the tail steps out
    const bars = !on ? 0 : clamp((r.v > .8 ? Math.atan(1.4 * (r.w || 0) / r.v) : r.steer * .5) * 1.15 + (r.sliding === 'rear' ? Math.atan(r.vl / Math.max(r.v, 2)) * 1.2 : 0), -.65, .65) - (on ? (r.whipA || 0) * .62 : 0); this.turn = lerp(this.turn, bars + (on ? Math.sin(r.stateT * 34) * .32 * (r.twitch || 0) : 0), Math.min(1, dt * 14)); this.fork.quaternion.setFromAxisAngle(AXIS, this.turn);
    // at speed the bike is pushed down into the turn while the rider stays more upright over it
    this.dip = lerp(this.dip || 0, on && !r.air ? r.lean * .32 * smooth((r.v - 3.5) / 4) : 0, Math.min(1, dt * 9));
    // --- where the bike and body are, relative to each other
    const fall = stage ? smooth(r.stateT / .36) * (1 - raised) : 0, wheeled = st === 'run' ? 1 : raised * (1 - seat), sway = r.sprinting && on ? Math.sin(r.crank) * .13 : 0, whip = on ? r.whipA || 0 : 0, shove = on ? r.shove || 0 : 0, tip = sway - this.dip - whip * .95 + shove * .12;
    bike.rotation.set((back ? lift : -lift) + Math.abs(whip) * .1, whip * .72, fall * -1.38 * r.fallSide + tip + wheeled * .1); bike.position.set(-.3 * wheeled, lift * (back ? .64 : .56) + fall * .1, 0);
    // a whip turns the bike about the rider's hips, not about its tyres: the wheels swing out to the side and up, the bars stay in the hands
    if (whip) bike.position.add(tmp.set(0, .98, .02)).sub(tmp2.set(0, .98, .02).applyEuler(bike.rotation));
    if (this.over > 0) { const a = smooth(this.over) * Math.PI; bike.rotation.set(0, 0, a); bike.position.set(-.3, .36 * Math.sin(a) + 1.03 * (1 - Math.cos(a)) / 2, 0); } // turned over to stand on its bars and saddle
    body.rotation.set(fall * 1.45, 0, fall * -.3 * r.fallSide + shove * .24); body.position.set(fall * .75 * r.fallSide + (st === 'run' ? .33 : st === 'service' ? .55 : 0), fall * .16 - (on ? this.sag : 0), fall * .75 + (st !== 'service' ? 0 : back ? .3 : -.16));
    if (st === 'crash' && r.flip) { // over the bars: the bike somersaults
      const u = clamp(r.stateT / .75, 0, 1), a = smooth(u) * Math.PI * 2, arc = Math.sin(u * Math.PI), lie = smooth((u - .6) / .4), up = 1 - raised;
      bike.rotation.set(a, 0, lie * up * -1.38 * r.fallSide); bike.position.set(0, .62 * (1 - Math.cos(a)) + arc * .2, -Math.sin(a) * .3);
    }
    // nobody has hold of it: the bike tumbles by itself until the rider picks it up
    if (stage === 'tumble' && !this.loose) { bike.rotation.set(0, 0, 0); bike.position.set(0, 0, 0); this.loose = new LooseBike(bike, r, GEO.scale, { front: FRONT, rear: REAR, bars: BAR, saddle: V(0, .9, -.3), crank: BB }, R); } else if (!stage || raised >= 1) this.loose = null;
    if (this.loose) {
      const L = this.loose; if (!raised) { L.step(dt, r); if (L.knock) this.hits.push({ end: 'bottom', v: Math.min(2, L.knock * .5) }); } bike.rotation.set(0, 0, .1 * raised); bike.position.set(-.3 * raised, 0, 0); L.pose(bike, root, raised);
      this.front.rotation.x = this.rollF = (this.rollF ?? this.roll) + L.roll[0] * dt; this.rear.rotation.x = this.rollR = (this.rollR ?? this.roll) + L.roll[1] * dt; const flop = (r.fallSide || 1) * (.55 + .5 * Math.sin(Math.min(L.age, 1.4) * 7) * Math.exp(-L.age * 1.8)) * smooth(L.age / .3) * (1 - raised); this.fork.quaternion.setFromAxisAngle(AXIS, this.turn = flop);
    } else this.rollF = this.rollR = undefined;
    // --- pose
    const rough = r.bump > .2 || r.air || r.braking, pose = !on ? POSES.foot : r.sprinting ? POSES.stand : (rough || (!r.pedalling && r.v > 5) || r.pitch < -.13) || this.build === 'dh' ? POSES.attack : POSES.seated; // a downhill saddle is too low to pedal from
    q.hip.copy(pose.hip); q.chest.copy(pose.chest); q.head.copy(pose.head);
    // saddle down: low and back. Saddle up: perched high and forward on the way down
    this.drop = lerp(this.drop || 0, this.fixed || !on ? 0 : this.build === 'dh' ? 1 : r.low ?? (r.pedalling ? 0 : 1), Math.min(1, dt * 8)); if (pose === POSES.attack) { const lo = this.fixed ? -1 : this.drop; q.hip.y -= lo * .07; q.hip.z -= lo * .07; q.chest.y -= lo * .045; q.chest.z -= lo * .03; q.head.y -= lo * .04; q.head.z -= lo * .03; } this.crouch = lerp(this.crouch, clamp(r.bump * .35, 0, .25), .3); q.hip.y -= this.crouch * .5; q.chest.y -= this.crouch; q.head.y -= this.crouch;
    // Coasting: pedals level, left foot forward. The further the bike leans into a turn, the lower the outside foot goes and the higher the inside one comes, clear of the ground. Back on the power, the feet catch up with the cranks.
    this.coast = on && !r.pedalling && r.v > 2 ? (this.coast || 0) + dt : 0; { const was = this.foot ?? r.crank, by = this.coast ? 0 : r.crank - (this.cranked ?? r.crank), low = smooth((Math.abs(r.lean) - .14) / .3) * smooth((r.v - 2.5) / 1.5), aim = this.coast > .12 ? Math.PI / 2 * (1 - Math.sign(r.lean) * low) : this.coast ? was : r.crank;
      this.foot = !on ? r.crank : was + by + Math.atan2(Math.sin(aim - was - by), Math.cos(aim - was - by)) * Math.min(1, dt * (this.coast ? 9 : 14)); this.cranked = r.crank; }
    const c = this.foot; this.crank.rotation.x = c + (snapped && job >= 0 ? this.spin * .5 : 0); q.chest.x = this.dip * -.25; q.hip.x = this.dip * -.3 - whip * .1; q.chest.x += whip * .05; q.head.x += whip * .07; q.head.x = this.dip * -.35;
    if (on && r.body) { // the body has weight of its own: thrown forward by the brakes, sideways by a slide, down into the bike by a landing, and staying level while a rock pushes the bike up under it
      const m = r.body, k = 1 / GEO.scale, low = r.limbR || 0, up = r.limbF || 0, flex = this.flex = lerp(this.flex || 0, Math.max(low, up), Math.min(1, dt * 40)), y = m.y * k, wide = clamp(m.x, -.22, .22) * k, on2 = pose === POSES.seated ? .35 : 1;
      q.hip.x += wide; q.chest.x += wide * 1.3; q.head.x += wide * 1.4; q.hip.z += m.z * .8 * k * on2; q.chest.z += m.z * .85 * k; q.head.z += m.z * 1.05 * k;
      q.hip.y += Math.min(y * .8, .05) - low * .7 * k; q.chest.y += Math.min(y, .06) - lerp(low, up, .7) * .8 * k - Math.max(0, m.z) * .25; q.head.y += Math.min(y, .06) - flex * .7 * k - Math.max(0, m.z) * .3;
      this.lost = lerp(this.lost || 0, smooth(((r.loose || 0) - .4) / .45), Math.min(1, dt * 12)); if (this.lost > .01) { const w = Math.sin(r.stateT * 19), l = this.lost; q.hip.y += .13 * l; q.hip.z -= .1 * l; q.hip.x += w * .05 * l; q.chest.y += .05 * l; q.head.y += .04 * l + w * .02 * l; } // barely hanging on: hips thrown up, only the hands still there
    } else this.lost = 0;
    const held = stage ? [0, 0] : [1, 1]; root.updateWorldMatrix(true, true); // how firmly each hand has the bar
    if (stage) this._fallen(r, dt, stage, k, raised, held);
    else if (on) {
      this._grip(1, q.h0); this._grip(-1, q.h1); this._pedal(1, q.f0); this._pedal(-1, q.f1); if (this.lost > .01) { const l = this.lost, w = Math.sin(r.stateT * 15); (r.body.x > 0 ? q.f0 : q.f1).add(tmp.set((r.body.x > 0 ? 1 : -1) * .2 * l, (.1 + w * .05) * l, -.26 * l)); } // one foot blown off its pedal
      if (r.action) { const a = smooth(r.actionT / .25) * (1 - smooth((r.actionT - TIMES[r.action] + .25) / .25)); this.sip = a; const { mouth, dir } = this._mouth(r); q.h1.lerp(mouth.addScaledVector(dir, r.action === 'drink' ? .135 : .08), a); held[1] = 1 - a; } else this.sip = 0;
      // the finish. Won with time in hand: sit up, hands off the bars, arms wide
      const look = r.joy > 0 && r.mood === 'look'; if (look) this.side = r.lookSide || 1; this.peek = lerp(this.peek || 0, look ? 1 : 0, Math.min(1, dt * 9));
      if (this.peek > .01) { const k = smooth(this.peek), s = this.side; q.chest.x += .05 * s * k; q.chest.y += .05 * k; q.head.x += .1 * s * k; q.head.y += .06 * k; q.head.z -= .07 * k; } // first a look back over the shoulder: anyone there?
      this.joy = lerp(this.joy || 0, r.joy > 0 && !look ? 1 : 0, Math.min(1, dt * 7)); const j = this.joy > .01 ? smooth(this.joy) : 0;
      if (r.joy > 0 && !look) this.joyT = r.joy; const t = this.joyT || 0;
      if (j && r.mood === 'angry') { // so close: a fist on the bars, twice, then a slow shake of a hanging head
        const beat = t < 1.3 ? Math.abs(Math.sin((t - .1) / .6 * Math.PI)) : 0, off = j * smooth(beat * 2.5), shake = Math.sin(t * 9) * .05 * smooth((t - 1.1) / .3);
        q.hip.lerp(tmp.set(0, 1.0, -.22), j); q.chest.y += .07 * j * beat; q.head.y -= .1 * j * (1 - beat); q.head.x += shake * j; q.h0.lerp(tmp.set(.3, 1.36, .3), off * beat); held[0] *= 1 - off;
      } else if (j && r.mood === 'yes') { // yess! one arm, elbow bent, pulled in hard
        const pull = Math.max(0, Math.sin((t - .15) / .5 * Math.PI)) * (t < 1.7 ? 1 : 0); q.hip.lerp(tmp.set(0, 1.02, -.23), j); q.chest.lerp(tmp.set(-.02, 1.4 - pull * .05, -.02), j); q.head.lerp(tmp.set(-.02, 1.66 - pull * .07, .1), j); q.h0.lerp(tmp.set(.36, 1.52 - pull * .36, .34 - pull * .16), j); held[0] *= 1 - j;
      } else if (j) { const pump = Math.sin(t * 7) * .05; q.hip.lerp(tmp.set(0, 1.03, -.24), j); q.chest.lerp(tmp.set(0, 1.5, -.13), j); q.head.lerp(tmp.set(0, 1.76, -.08), j); q.h0.lerp(tmp.set(.76, 1.74 + pump, -.02), j); q.h1.lerp(tmp.set(-.76, 1.74 + pump, -.02), j); held[0] *= 1 - j; held[1] *= 1 - j; }
    } else if (st === 'run' && r.mending) this._mending(r, dt, done, back, snapped, held);
    else if (st === 'run') {
      const a = Math.min(1, r.v / 3); q.hip.y += Math.abs(Math.sin(c)) * .06 * a; q.chest.z += .12 * a; q.head.z += .14 * a; q.h0.set(.25, 1.1 + Math.cos(c) * .1 * a, .25 + Math.sin(c) * .25 * a); this._grip(1, q.h1); held[0] = 0;
      [[q.f0, c, .1], [q.f1, c + Math.PI, -.1]].forEach(([f, t, x]) => f.set(x, .05 + Math.max(0, Math.cos(t)) * .28 * a, Math.sin(t) * .38 * a));
    } else if (st === 'service') { // one hand on the bar, catching breath
      const w = Math.abs(Math.sin(r.stateT * 2.6)) * .03; q.chest.y -= w; q.head.y -= w; q.h0.set(.27, 1.02, .16); this._grip(1, q.h1); held[0] = 0; q.f0.set(.13, .05, -.06); q.f1.set(-.1, .05, 0);
    }
    this.fig.ease(dt); this.hold = clamp((this.hold ?? 1) + ((stage || r.mending) && !held[0] && !held[1] ? -9 : 5) * dt, 0, 1); // easing alone would trail behind the bars, so a hand that has hold of them goes exactly where they go
    const fork = this.fork.getWorldQuaternion(new THREE.Quaternion()).premultiply(body.getWorldQuaternion(new THREE.Quaternion()).invert());
    const level = this.fig.body.getWorldQuaternion(new THREE.Quaternion()).premultiply(this.sprung.getWorldQuaternion(new THREE.Quaternion()).invert()); this.pedals.forEach((m, i) => { const k = i ? -1 : 1; m.position.set(k * .15, k * .17, 0).applyAxisAngle(XAXIS, this.crank.rotation.x).add(BB); m.quaternion.copy(level); });
    ['h0', 'h1'].forEach((n, i) => { p[n].lerp(q[n], this.hold); this.fig.hand[i].quaternion.identity().slerp(fork, held[i] * this.hold); }); if (on) for (const n of ['f0', 'f1']) p[n].lerp(q[n], this.hold);
    for (let n = 0; n < 3; n++) ['h0', 'h1'].forEach((h, i) => { const pull = held[i] * this.hold; if (!pull) return; const sd = i ? -1 : 1; tmp.set(p.chest.x + sd * .165, p.chest.y - .035, p.chest.z).sub(p[h]); const far = tmp.length() - .6; if (far > 0) { tmp.setLength(far * pull); p.chest.sub(tmp); p.head.sub(tmp); } }); // out of reach: the shoulders come to the bar, never the hand off it
    this.fig.carry(r.snacks ?? (r.energy > 66 ? 2 : r.energy > 38 ? 1 : 0)); // rivals restock at feed zones too, so theirs follow their energy
    this.nod = -root.rotation.x * .6 - (r.action === 'drink' ? .42 : .06) * (this.sip || 0); this.fig.draw(this.nod, on && this.peek > .01 ? smooth(this.peek) * 1.75 * this.side : 0);
    if (!r.mending) this.pump.visible = false;
    if (this.bottle) this.bottle.visible = r.action !== 'drink' || !on;
    for (const n in this.held) { const m = this.held[n]; if (!(m.visible = on && r.action === n)) continue; const { mouth, dir } = this._mouth(r), far = n === 'drink' ? .135 : .08, a = this.sip; dir.lerp(tmp.set(-.1, -1, .25).normalize(), (1 - a) * .9).normalize(); m.quaternion.setFromUnitVectors(UP, dir); m.position.copy(p.h1).addScaledVector(dir, -far).lerp(mouth, a * a); }
  }
  /** Down on one knee beside the upturned bike: plug and pump the tyre, or join the chain */
  _mending(r, dt, done, back, snapped, held) {
    const { body, q, p } = this.fig, t = r.mend, down = smooth((this.over - .55) / .45), z = snapped ? REAR.z * .45 : (back ? REAR.z : FRONT.z) * .94, pump = !snapped && done > .42 && done < .82;
    body.rotation.set(0, -Math.PI / 2 * down, 0); body.position.set(lerp(.33, .3, down), 0, z * down); held[0] = held[1] = 0;
    q.hip.lerp(tmp.set(0, .56, -.1), down); q.chest.lerp(tmp.set(0, 1.0, .12), down); q.head.lerp(tmp.set(0, 1.2, .24), down); q.f0.set(.13, .05, .24 * down); q.f1.set(-.13, .05 + .05 * down, -.36 * down);
    const a = Math.sin(t * 5.2), c = Math.cos(t * 5.2), y = snapped ? .74 : .52; q.h0.set(.12 + a * .04, lerp(1, y + c * .05, down), .3 + .2 * down); q.h1.set(-.12 - c * .03, lerp(1, y + a * .04, down), .3 + .2 * down);
    if (pump) { const s = Math.pow(.5 + .5 * Math.cos(t / .62 * Math.PI * 2), .8); q.h1.set(-.06, .42, .5); q.h0.set(.16 + s * .13, .5 + s * .06, .47); q.chest.y -= (1 - s) * .035; q.head.y -= (1 - s) * .035; } else if (done > .82) { q.h0.set(.2, .6, .3); q.h1.set(-.2, .6, .3); q.head.y += .03; }
    this.pump.visible = pump && down > .9; if (this.pump.visible) { place(this.pump, p.h1, p.h0); }
  }
  /** The rider after coming off: loose on the ground, up on their feet, over to the bike, running beside it, and a leap into the saddle */
  _fallen(r, dt, stage, k, raised, held) {
    const { root, rag, fig } = this, { body, q } = fig, S = GEO.scale, turn = root.getWorldQuaternion(new THREE.Quaternion()), upright = (yaw) => new THREE.Quaternion().setFromAxisAngle(UP, yaw), floor = (v) => r.t.ground(v.x, v.z, r.s);
    const stride = (c, a, lean = .12) => { q.hip.y += Math.abs(Math.sin(c)) * .06 * a; q.chest.z += lean * a; q.head.z += lean * 1.15 * a; q.h0.set(.25, 1.1 + Math.cos(c) * .1 * a, .1 + .15 * a + Math.sin(c) * .25 * a); q.h1.set(-.25, 1.1 - Math.cos(c) * .1 * a, .1 + .15 * a - Math.sin(c) * .25 * a); [[q.f0, c, .1], [q.f1, c + Math.PI, -.1]].forEach(([f, t, x]) => f.set(x, .05 + Math.max(0, Math.cos(t)) * .28 * a, Math.sin(t) * .38 * a)); };
    if (stage === 'tumble') { rag.step(dt, r); rag.pose(fig, root); return; }
    if (!rag.hip && (stage === 'rise' || stage === 'fetch')) rag.pose(fig, root);
    const beside = root.localToWorld(V(.33, 0, 0)); if (this.loose) { const m = this.loose.pos, c = root.getWorldPosition(V(0, 0, 0)); beside.x += (m.x - c.x) * (1 - raised); beside.z += (m.z - c.z) * (1 - raised); } if (rag.hip) this.laid ||= { turn: rag.turn.clone(), hip: rag.hip.clone() }; const rest = this.laid, yaw = rest ? Math.atan2(beside.x - rest.hip.x, beside.z - rest.hip.z) : 0; // no rest when only jumping back on after a repair
    if (stage === 'rise') { // roll onto a knee, push up, stand
      const crouch = Math.sin(clamp(k / .85, 0, 1) * Math.PI) * .75, a = smooth(k / .7), high = lerp(fig.p.hip.y, .95 - crouch * .4, .35), hip = rest.hip.clone(); q.hip.y -= crouch * .4; q.chest.y -= crouch * .55; q.chest.z += crouch * .3; q.head.y -= crouch * .5; q.head.z += crouch * .35; q.f0.set(.14, .05, .16 * crouch); q.f1.set(-.14, .05, -.22 * crouch); q.h0.set(.24, .9 - crouch * .3, .2 + crouch * .2); q.h1.set(-.24, .9 - crouch * .45, .2 + crouch * .3);
      hip.y = lerp(rest.hip.y, floor(rest.hip) + high * S, a); setBody(body, root, rest.turn.clone().slerp(upright(yaw), a), hip, fig.p.hip.y, S); return;
    }
    if (stage === 'fetch') { // over to the bike, bend, pull it up
      const a = smooth(k / .7), at = rest.hip.clone().lerp(beside, a), far = Math.hypot(beside.x - rest.hip.x, beside.z - rest.hip.z), align = smooth((k - .45) / .35), bend = Math.sin(clamp((k - .5) / .5, 0, 1) * Math.PI); at.y = lerp(floor(at), beside.y, align); stride(a * far * 2.4, clamp(far / 1.5, .3, 1) * (1 - align)); q.chest.y -= bend * .2; q.chest.z += bend * .2; q.head.y -= bend * .22; q.head.z += bend * .28;
      setBody(body, root, upright(yaw).slerp(turn, align), at, 0, S); if (raised > .3) { this._grip(1, q.h1); held[1] = 1; } return;
    }
    const c = r.crank; stride(c, Math.min(1, r.v / 2.6)); body.quaternion.identity(); body.position.set(.33, 0, 0); body.updateWorldMatrix(false, false); this._grip(1, q.h1); held[1] = 1;
    if (stage === 'jump') { // off the left foot, right leg over the back, into the saddle
      const j = smooth(k / .8), air = Math.sin(clamp(k / .8, 0, 1) * Math.PI), P = POSES.seated; body.position.set(.33 * (1 - j), air * .2 - j * this.sag, 0); body.updateWorldMatrix(false, false); q.hip.lerp(P.hip, j); q.hip.y += air * .14; q.chest.lerp(P.chest, j); q.head.lerp(P.head, j);
      const foot = V(0, 0, 0); this._pedal(1, foot); q.f0.lerp(foot, smooth((k - .25) / .5)); this._pedal(-1, foot); q.f1.lerp(foot, smooth((k - .4) / .4)); q.f1.y += air * .55; q.f1.z -= air * .5; this._grip(1, q.h0); if (k > .35) { held[0] = 1; const s = smooth((k - .35) / .3); this._grip(-1, foot); q.h1.lerp(foot, s); } else { q.h0.lerp(V(.3, 1.2, .3), 1 - k / .35); }
    }
  }
  /** lays the links along the loop, meeting end to end, and moves them on as the cranks turn */
  _chain(r, dt) {
    const gear = r.gear ?? clamp(Math.round(r.v * .95), 0, 11); this.reach = lerp(this.reach, gear, Math.min(1, dt * 13)); this.cog = lerp(this.cog, this.reach, Math.min(1, dt * 6)); // the derailleur swings across first, then the chain climbs over cog by cog
    const [cr, cx] = COG(this.reach), [or, ox] = COG(this.cog), turn = this.swing.rotation.x, at = (v) => v.clone().add(this.axle).applyAxisAngle(XAXIS, turn).add(PIVOT), A = at(V(0, 0, 0)), T = at(TOP), B = at(LOWER);
    this.mech.position.x = this.axle.x + cx - TOP.x; place(this.mechArm, this.axle.clone().add(V(-.112, -.012, -.016)), this.axle.clone().add(TOP).add(V(cx - TOP.x - .013, .006, -.004)));
    const { pts, len } = loop([[BB.z, BB.y, RING, -.072, 1], [A.z, A.y, or, ox, 1, [cr, cx]], [T.z, T.y, .02, cx, -1], [B.z, B.y, .02, cx, 1]]), step = len / LINKS_N, chain = this.chain[0]; let k = 0;
    const phase = (((-(this.foot ?? r.crank ?? 0) * RING) % (2 * step)) + 2 * step) % (2 * step), point = (d, out) => { d %= len; if (d < pts[k][3]) k = 0; while (k < pts.length - 2 && pts[k + 1][3] < d) k++; const p = pts[k], n = pts[k + 1], f = (d - p[3]) / Math.max(1e-6, n[3] - p[3]); return out.set(p[0] + (n[0] - p[0]) * f, p[1] + (n[1] - p[1]) * f, p[2] + (n[2] - p[2]) * f); };
    const a = V(0, 0, 0), b = V(0, 0, 0), mid = V(0, 0, 0), dir = V(0, 0, 0), size = V(0, 0, 0); point(phase, a);
    for (let i = 0; i < LINKS_N; i++) { point(phase + (i + 1) * step, b); dir.copy(b).sub(a); const l = dir.length() || .001; qx.setFromUnitVectors(UP, dir.divideScalar(l)); size.set(i % 2 ? .0052 : .0074, l + .003, i % 2 ? .0095 : .0115); chain.setMatrixAt(i, m4.compose(mid.copy(a).add(b).multiplyScalar(.5), qx, size)); a.copy(b); }
    chain.instanceMatrix.needsUpdate = true;
  }
  /** where the lips are, seen from the rider's body, and which way a bottle or bar held to them points */
  _mouth(r) {
    const { p } = this.fig, turn = (v) => v.applyAxisAngle(XAXIS, this.nod || 0); return { mouth: turn(V(0, -.06, this.build === 'race' ? .108 : .155)).add(tmp.copy(p.head).lerp(p.chest, .13)), dir: turn(r.action === 'drink' ? V(-.22, .12, 1) : V(-.3, -.35, 1)).normalize() };
  }
  /** where the grip (q = 1 left, -1 right) and the pedal are right now, seen from the rider's body */
  _grip(q, out) { return this.fig.body.worldToLocal(this.fork.localToWorld(out.set(q * .33, 1.028, .377).sub(COCKPIT))); }
  _pedal(q, out) { this.crank.localToWorld(out.set(q * .15, q * .17, 0)); this.fig.body.worldToLocal(out); out.y += .035; return out; }
  /** hide whatever would block the rider's own view */
  firstPerson(on) { const f = this.fig; f.head.visible = f.neck.visible = f.torso.visible = f.hips.visible = !on; f.arm.forEach((a) => (a[0].visible = !on)); f.leg.forEach((l) => (l[0].visible = !on)); }
  eye(out) { return this.fig.body.localToWorld(out.copy(this.fig.p.head).add(tmp.set(0, -.08, -.5))); /* set back so the bars are in frame */ }
  dispose() { this.root.removeFromParent(); this.decal.map.dispose(); this.decal.dispose(); }
}
