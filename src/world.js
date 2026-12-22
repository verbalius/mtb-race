import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { BANNER } from './courses.js';
import { clamp, lerp, noise, makeRng, smooth, RUT } from './track.js';

const C = (h) => new THREE.Color(h);
export const PAL = {
  grass: ['#93a95a', '#a9b45e', '#c6b765', '#7f9a55'].map(C), forest: C('#6d8450'), dirt: C('#c98f5a'), dirt2: C('#b47a49'), mud: C('#8a5f3d'),
  stone: C('#a39d97'), stone2: C('#8d8883'), wood: C('#c9a06a'), wood2: C('#b58a57'), root: C('#6b4630'), white: C('#f6f1e4'), red: C('#dc4a38'),
};
const BASE = Object.fromEntries(Object.entries(PAL).map(([k, v]) => [k, Array.isArray(v) ? v.map((c) => c.clone()) : v.clone()]));
/** Recolour the shared palette for a venue */
function applyTheme(t) { for (const k in BASE) { const v = t[k]; Array.isArray(BASE[k]) ? BASE[k].forEach((c, i) => PAL[k][i].copy(v ? C(v[i]) : c)) : PAL[k].copy(v ? C(v) : BASE[k]); } }
/** scenery: shading comes from the shape itself, and the shaded side never falls to black */
const FLOOR = '#include <opaque_fragment>', lit = (s) => { s.fragmentShader = s.fragmentShader.replace(FLOOR, 'outgoingLight = max(outgoingLight, diffuseColor.rgb * .55);\n' + FLOOR); };
const solid = () => { const m = new THREE.MeshLambertMaterial({ vertexColors: true }); m.onBeforeCompile = lit; return m; };
const flat = (o = {}) => new THREE.MeshLambertMaterial({ flatShading: true, vertexColors: true, ...o });
/** one colour for the whole shape, keeping its rounded shading */
export function smoothPaint(geo, color) {
  const g = geo.index ? geo.toNonIndexed() : geo, n = g.attributes.position.count, a = new Float32Array(n * 3), c = C(color);
  for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3)); g.deleteAttribute('uv'); return g;
}
/** the same with every face flat. The facets are stored in the shape, so no graphics card has to work them out from neighbouring pixels */
export function paint(geo, color) { const g = smoothPaint(geo, color); g.computeVertexNormals(); return g; }
const box = (w, h, d, x, y, z, c) => paint(new THREE.BoxGeometry(w, h, d).translate(x, y, z), c);
class Soup { // coloured triangle soup, flat shaded
  constructor() { this.p = []; this.c = []; }
  tri(a, b, c, col) { this.p.push(...a, ...b, ...c); for (let i = 0; i < 3; i++) this.c.push(col.r, col.g, col.b); }
  mesh(mat) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3)); g.computeVertexNormals(); return new THREE.Mesh(g, mat); }
}
export function label(text, { bg = '#f6f1e4', fg = '#20302f', w = 256, h = 96, size = 46 } = {}) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d');
  x.fillStyle = bg; x.fillRect(0, 0, w, h); x.fillStyle = fg; x.textAlign = 'center'; x.textBaseline = 'middle';
  do { x.font = `600 ${size}px "Avenir Next", "Segoe UI", sans-serif`; size -= 2; } while (x.measureText(text).width > w * .88 && size > 10);
  x.fillText(text, w / 2, h / 2 + 2); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}

export class World {
  constructor(scene, track) {
    this.root = scene; this.scene = new THREE.Group(); scene.add(this.scene); this.t = track; this.rng = makeRng(42); this.theme = track.course.theme; applyTheme(this.theme);
    this.fade = { value: new THREE.Vector3(0, 0, -10) };
    this.groundMat = flat(); this.trailMat = flat(); this.propMat = solid(); this.rockMat = solid(); this.treeMat = this._fading(solid()); this.deckFade = { value: new THREE.Vector3() }; this.deckMat = this._fading(solid(), this.deckFade); this.deckMat.side = THREE.DoubleSide; this.fans = { rider: { value: new THREE.Vector3(1e5, 0, 0) }, t: { value: 0 }, mood: { value: new THREE.Vector2() } }; this.gasp = this.wild = { t: -99, k: 0 }; this.fanMat = this._cheering(flat(), false); this.armMat = this._cheering(flat(), true);
    this._terrain(); this._ribbon(); this._trees(); this._rocks(); this._litter(); this._roots(); this._puddles(); this._bridge(); this._flyover(); this._logs(); this._landmarks(); this._venue(); this._far();
  }
  dispose() { this.scene.removeFromParent(); this.scene.traverse((o) => { o.geometry?.dispose(); if (o.material) { o.material.map?.dispose(); o.material.dispose(); } }); }
  /** Spectators near the rider hop, and their arms (which hang from the shoulder) go up and wave */
  _cheering(m, arms) {
    m.onBeforeCompile = (s) => {
      s.uniforms.uRider = this.fans.rider; s.uniforms.uT = this.fans.t; s.uniforms.uMood = this.fans.mood;
      s.vertexShader = s.vertexShader.replace('void main() {', 'attribute vec4 fan; uniform vec3 uRider; uniform float uT; uniform vec2 uMood;\nvoid main() {').replace('#include <begin_vertex>', `#include <begin_vertex>
        vec2 fp = fan.xz; float seed = fract(sin(dot(fp, vec2(12.98, 78.23))) * 437.5), far = distance(fp, uRider.xz), wild = uMood.y * smoothstep(55., 25., far), gasp = uMood.x * smoothstep(45., 20., far), cheer = max(smoothstep(30., 9., far) * step(.12, seed), wild) * (1. - gasp), beat = uT * (6. + seed * 4.) + seed * 40.;
        ${arms ? `float up = -(.12 + cheer * (2.35 + .45 * sin(beat * 1.6)) + gasp * 2.72), cs = cos(up), sn = sin(up); vec3 q = transformed - fan.xyz, ahead = vec3(sin(fan.w), 0., cos(fan.w)); float z = dot(q, ahead); transformed += ahead * (q.y * sn + z * cs - z); transformed.y += q.y * cs - z * sn - q.y;` : ''}
        transformed.y += max(cheer * step(.45, seed) * .2, wild * (1. - gasp) * .5) * abs(sin(beat));`);
    }; m.customProgramCacheKey = () => 'fan' + arms; return m;
  }
  /** 'gasp': hands on heads, everyone still. 'wild': the whole crowd jumping. k is how strongly. */
  react(kind, k = 1) { this[kind] = { t: this.fans.t.value, k }; if (kind === 'wild') this.gasp = { t: -99, k: 0 }; }
  /** How loud the crowd is at a spot: 0 for nobody about, 1 for a packed start straight */
  crowdAt(x, z) { let n = 0; for (const p of this.people) { const d = (p.x - x) ** 2 + (p.z - z) ** 2; if (d < 2500) n += 1 / (1 + d / 90); } return Math.min(1, n / 22); }
  /** Foliage between the camera and the rider dissolves with a screen-door pattern */
  _fading(m, fade = this.fade) {
    m.onBeforeCompile = (s) => {
      lit(s); s.uniforms.uFade = fade;
      s.vertexShader = s.vertexShader.replace('void main() {', 'varying vec3 vFadeP;\nvoid main() {').replace('#include <project_vertex>', '#include <project_vertex>\nvFadeP = mvPosition.xyz;');
      s.fragmentShader = s.fragmentShader.replace('void main() {', 'varying vec3 vFadeP; uniform vec3 uFade;\nvoid main() {').replace('#include <dithering_fragment>', `#include <dithering_fragment>
  float ahead = uFade.z - vFadeP.z; // negative: nearer to the camera than the rider
  if (ahead < 1.5) {
    float r = length(vFadeP.xy / -vFadeP.z - uFade.xy / -uFade.z) * -uFade.z;
    float keep = smoothstep(3.4, 7.5, r) * smoothstep(.62, .85, vFadeP.z / uFade.z); // and nothing right in front of the lens
    vec2 q = mod(floor(gl_FragCoord.xy), 4.0);
    float d = mod(q.x * 5.0 + q.y * 9.0 + floor(q.y * .5) * 2.0, 16.0) / 16.0;
    if (keep <= d + .03) discard;
  }`);
    };
    return m;
  }
  grass(x, z, out) {
    const n = noise(x / 26, z / 26), m = noise(x / 7 + 50, z / 7), P = PAL.grass;
    out.copy(P[0]).lerp(n > 0 ? P[2] : P[3], Math.min(1, Math.abs(n) * 1.5)).lerp(P[1], .3 + m * .3);
    return out.lerp(PAL.forest, clamp(noise(x / 45 + 3, z / 45 + 7) * .9, 0, .6)).multiplyScalar(.97 + this.rng() * .07);
  }
  _terrain() {
    const g = this.t.grid, B = 34, col = new THREE.Color(), stone = PAL.stone;
    for (let bj = 0; bj < g.nz - 1; bj += B) for (let bi = 0; bi < g.nx - 1; bi += B) {
      const s = new Soup();
      for (let j = bj; j < Math.min(bj + B, g.nz - 1); j++) for (let i = bi; i < Math.min(bi + B, g.nx - 1); i++) {
        const P = (a, b) => [g.x0 + a * g.cell, g.V[b * g.nx + a], g.z0 + b * g.cell], a = P(i, j), b = P(i + 1, j), c = P(i, j + 1), d = P(i + 1, j + 1);
        for (const [p, q, r] of [[a, c, b], [c, d, b]]) {
          this.grass((p[0] + q[0] + r[0]) / 3, (p[2] + q[2] + r[2]) / 3, col);
          const steep = (Math.max(p[1], q[1], r[1]) - Math.min(p[1], q[1], r[1])) / g.cell; if (steep > .8) col.lerp(stone, clamp((steep - .8) * 2, 0, .8)); s.tri(p, q, r, col);
        }
      }
      const m = s.mesh(this.groundMat); m.receiveShadow = true; this.scene.add(m);
    }
  }
  _ribbon() {
    const T = this.t, step = .5, rows = Math.floor(T.L / step), cols = []; for (let i = -6; i <= 6; i++) cols.push(['w', i / 6]);
    const sh = [.5, 1.3, 2.4, 4]; const all = [...sh.map((v) => ['s', -v]).reverse(), ...cols, ...sh.map((v) => ['s', v])];
    const row = (r) => {
      const s = r === rows ? 0 : r * step, W = T.width(s);
      const groove = Math.min(1, T.samp(T.rutM, s) * 4), [g1, g2] = T.rutLines(s), fit = groove && [-W, ...[-RUT.lip, -RUT.floor, 0, RUT.floor, RUT.lip].map((q) => g2 + q), (g1 + g2) / 2, ...[-RUT.lip, -RUT.floor, 0, RUT.floor, RUT.lip].map((q) => g1 + q), W]; // the mesh lines up with the walls of the ruts
      const sl = T.inFeature('slab', s), e0 = T.rim(s), cut = sl && [...Array.from({ length: 9 }, (_, i) => lerp(-W, e0, i / 8)), e0 + .12, e0 + .24, e0 + .36, W], rim = cut && (sl.safe > 0 ? cut : cut.map((q) => -q).reverse()); // and with the side of a boulder
      return { s, W, groove, v: all.map(([k, v], c) => { const d = k === 'w' && rim ? rim[c - 4] : k === 'w' ? lerp(v * W, fit ? fit[c - 4] : 0, groove) : Math.sign(v) * (W + Math.abs(v)), p = T.at(s, d), edge = Math.abs(v) === 4 && k === 's'; let y = k === 'w' ? T.surf(s, d) : T.heightAt(s, d, p.x, p.z); return { p: [p.x, edge ? y - .25 : y, p.z], d }; }) };
    };
    const col = new THREE.Color(), chunk = 90; let prev = row(0);
    for (let r = 0; r < rows;) {
      const ground = new Soup(), deck = new Soup();
      for (let e = Math.min(rows, r + chunk); r < e; r++) {
        const high = T.deck(prev.s) > .2, next = row(r + 1), s = prev.s, skip = T.gone(s), W = prev.W, rock = T.samp(T.rockM, s), mud = T.samp(T.mudM, s), bob = T.inFeature('berms', s)?.bob, drop = T.inFeature('drop', s), jump = T.inFeature('jump', s) || T.inFeature('double', s), zone = T.zoneAt(s);
        for (let c = 0; c < all.length - 1; c++) {
          const a = prev.v[c], b = prev.v[c + 1], u = next.v[c], v = next.v[c + 1], d = (a.d + b.d) / 2, ad = Math.abs(d), tone = noise(s / 5 + 20, d * 1.3), x = (a.p[0] + v.p[0]) / 2, z = (a.p[2] + v.p[2]) / 2;
          if (skip) break;
          if (high && ad >= W) continue; // open sides: the bridge stands on posts
          const soup = high ? deck : ground;
          for (let k = 0; k < 2; k++) {
            if (ad < W) {
              const wood = high || T.samp(T.bridgeM, s) > .4, ledge = T.inFeature('steps', s), steps = ledge && !ledge.loam, slab = drop && drop.h > 1.6;
              if (wood || (drop && !slab)) col.copy(Math.floor(s / .5) % 2 ? PAL.wood : PAL.wood2);
              else if (slab || steps) col.copy(PAL.stone).lerp(PAL.stone2, .5 + tone * .5);
              else { col.copy(PAL.dirt).lerp(PAL.dirt2, .35 + tone * .45 + (jump ? .25 : 0)).lerp(PAL.mud, mud * .75).lerp(PAL.stone, rock * (.55 + tone * .3)); if (zone) col.lerp(PAL.white, .12); if (prev.groove) { const near = Math.min(...T.rutLines(s).map((q) => Math.abs(d - q))), m = T.samp(T.rutM, s); if (near < RUT.floor) col.lerp(PAL.mud, .85 * m).multiplyScalar(1 - .3 * m); else if (near < RUT.lip) col.lerp(PAL.mud, .55 * m).multiplyScalar(1 - .1 * m); } const lump = T.chop.find((q) => s > q.s0 && s < q.s1); if (lump) col.lerp(PAL.dirt2, .5).multiplyScalar(.78 + .36 * T.chopAt(s, d) / lump.h); const lip = jump && s - jump.s0 - jump.up; if (jump && lip > -.55 && lip <= 0) col.lerp(PAL.white, .75); col.multiplyScalar(1 - .3 * Math.abs(T.samp(T.berm, s)) * clamp(-d * Math.sign(T.samp(T.berm, s)) / W, 0, 1)); }
              if (!wood && T.paved.some(([a, b]) => s >= a && s <= b)) col.set('#8b8e90').multiplyScalar(.95 + tone * .04);
              if (bob) { const u = Math.abs(d) / W, bk = T.samp(T.berm, s); if (bk && -d * Math.sign(bk) > W * .25 || u > .8) col.set(Math.floor(s / 3) % 2 ? '#e8edf0' : '#d3dde3'); } // concrete walls, like the sliding track
              const rock2 = T.inFeature('slab', s); if (rock2 && d * rock2.safe < T.rim(s) + .3 && s > rock2.s0 + 2 + 2.5 * noise(d * .9, 3)) { const lay = noise(s * .45 + d * .3, d * .5 + 8), side = d * rock2.safe > T.rim(s); col.copy(PAL.stone).lerp(PAL.stone2, clamp(.5 + lay * .9, 0, 1)).multiplyScalar((side ? .78 : 1) * (.93 + .1 * noise(s * 1.7 + k * 3, d * 2.1))); if (!side && noise(s * .5 + 20, d * .8) > .42) col.lerp(PAL.grass[1], .35); } // weathered in bands, with moss in the hollows
              if (jump && jump.wide) { const q = s - jump.s0 - jump.up; if (q > -.6 && q <= 0) col.copy(PAL.red); else if (q > 0 && q < jump.top) col.copy(PAL.stone).lerp(PAL.stone2, clamp(.5 + noise(s * .9, d * 1.4) * .8, 0, 1)).multiplyScalar(1 - .5 * Math.sin(q / jump.top * Math.PI)); } // a red lip, then a dark rocky trench
              if (drop && s > drop.s1 - .55) col.copy(d * drop.safe > (T.fast ? 1.2 : .5) ? PAL.grass[1] : PAL.red); // red lip: sheer, green lip: roll-down
              if (ad > W * .8 && !drop && !wood && !steps) col.lerp(PAL.grass[2], .3 * this.rng());
            } else { this.grass(x, z, col); if (ad < W + .5) col.lerp(PAL.dirt2, .25 + this.rng() * .35); else if (ad < W + 1.3 && this.rng() < .3) col.lerp(PAL.dirt, .3); }
            col.multiplyScalar(.96 + this.rng() * .07);
            k ? soup.tri(u.p, v.p, b.p, col) : soup.tri(a.p, u.p, b.p, col);
          }
        }
        prev = next;
      }
      for (const [soup, mat] of [[ground, this.trailMat], [deck, this.deckMat]]) if (!soup.p.length) continue; else if (soup !== deck || T.flyovers.some((f) => [f.s0, f.s1].some((q) => { const k = T.wrap(q) / step; return k > r - chunk - 2 && k < r + 2; }))) { const m = soup.mesh(mat); m.receiveShadow = true; m.castShadow = true; this.scene.add(m); }
    }
  }
  /** Many copies of one shape. They become ordinary geometry with the colours in it, like the ground: copies that get their colour separately turned black on some computers. Only spectators, who move, stay as copies. */
  inst(geo, mat, list, set, { cast = true, receive = false } = {}) {
    // split spatially so off-screen groups are culled
    const groups = new Map(); list.forEach((o) => { const k = Math.floor(o.x / 85) + ',' + Math.floor(o.z / 85); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(o); });
    const o3 = new THREE.Object3D(), col = new THREE.Color(), moving = mat === this.fanMat || mat === this.armMat, nm = new THREE.Matrix3(), { position: P, normal: N, color: K } = geo.attributes, n = P.count;
    for (const g of groups.values()) {
      const place = (o) => { o3.position.set(o.x, o.y ?? 0, o.z); o3.rotation.set(0, 0, 0); o3.scale.set(1, 1, 1); col.set('#ffffff'); set(o, o3, col); o3.updateMatrix(); }; let m;
      {
        const p = new Float32Array(g.length * n * 3), q = new Int8Array(g.length * n * 4), c = new Uint16Array(q.length), f = moving && new Float32Array(q.length); let j = 0, h = 0; // small numbers: a forest is millions of corners
        for (const o of g) { place(o); const e = o3.matrix.elements, a = nm.getNormalMatrix(o3.matrix).elements;
          for (let i = 0; i < n; i++, j += 3, h += 4) {
            if (f) { f[h] = o3.position.x; f[h + 1] = o3.position.y + 1.34 * o3.scale.y; f[h + 2] = o3.position.z; f[h + 3] = o3.rotation.y; } // whose shoulders these are, and which way they face
            const x = P.getX(i), y = P.getY(i), z = P.getZ(i), u = N.getX(i), v = N.getY(i), w = N.getZ(i); for (let k = 0; k < 3; k++) p[j + k] = e[k] * x + e[4 + k] * y + e[8 + k] * z + e[12 + k];
            const nx = a[0] * u + a[3] * v + a[6] * w, ny = a[1] * u + a[4] * v + a[7] * w, nz = a[2] * u + a[5] * v + a[8] * w, l = 127 / (Math.hypot(nx, ny, nz) || 1); q[h] = Math.round(nx * l); q[h + 1] = Math.round(ny * l); q[h + 2] = Math.round(nz * l);
            c[h] = Math.min(1, K.getX(i) * col.r) * 65535; c[h + 1] = Math.min(1, K.getY(i) * col.g) * 65535; c[h + 2] = Math.min(1, K.getZ(i) * col.b) * 65535;
          } }
        const b = new THREE.BufferGeometry(); b.setAttribute('position', new THREE.BufferAttribute(p, 3)); for (const [name, a] of [['normal', q], ['color', c]]) b.setAttribute(name, new THREE.InterleavedBufferAttribute(new THREE.InterleavedBuffer(a, 4), 3, 0, true)); if (f) b.setAttribute('fan', new THREE.BufferAttribute(f, 4)); m = new THREE.Mesh(b, mat); // three numbers and a spare
      }
      m.castShadow = cast; m.receiveShadow = receive; m.geometry.computeBoundingSphere(); this.scene.add(m);
    }
  }
  _trees() {
    const trunk = (r, h, c) => paint(new THREE.CylinderGeometry(r * .62, r, h, 6).translate(0, h / 2, 0), c), rt = makeRng(5);
    /** a skirt of drooping branches: a star-shaped cone whose points hang lower and catch the light */
    const skirt = (r, h, y, n, tone) => { const p = [], c = [], top = [0, y + h / 2, 0], ring = Array.from({ length: n * 2 }, (_, i) => { const a = i / (n * 2) * Math.PI * 2 + y, tip = i % 2, q = r * (tip ? .92 + rt() * .2 : .6 + rt() * .08); return [Math.sin(a) * q, y - h / 2 + (tip ? -.12 * h - rt() * .1 : .1 * h), Math.cos(a) * q]; }); ring.forEach((a, i) => { const b = ring[(i + 1) % ring.length], t = tone * (i % 2 ? .93 : 1.04) * (.96 + rt() * .08); p.push(...top, ...a, ...b, ...b, ...a, 0, y - h * .22, 0); for (let k = 0; k < 6; k++) { const q = Math.min(1, t * (k > 2 ? .6 : k ? 1.05 : .9)); c.push(q, q, q); } }); const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3)); g.computeVertexNormals(); return g; };
    const blob = (r, x, y, z, tone) => { const g = new THREE.IcosahedronGeometry(r, 1), a = g.attributes.position; for (let i = 0; i < a.count; i++) { const k = 1 + .15 * noise(a.getX(i) * 2.1 / r + x * 5, a.getZ(i) * 2.1 / r + a.getY(i) * 1.7 / r); a.setXYZ(i, a.getX(i) * k + x, a.getY(i) * k * 1.06 + y, a.getZ(i) * k + z); } g.computeVertexNormals(); const q = paint(g, '#ffffff'), c = q.attributes.color; for (let i = 0; i < c.count; i += 3) { const h = (a.getY(i) + a.getY(i + 1) + a.getY(i + 2)) / 3 - y, t = Math.min(1, tone * (.86 + .16 * h / r + rt() * .09)); for (let k = 0; k < 3; k++) c.setXYZ(i + k, t, t, t); } return q; };
    const limb = (a, b, w, c) => { const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]), g = new THREE.CylinderGeometry(w * .5, w, d.length(), 4); g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize())); return paint(g.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2), c); };
    const flare = (r, c) => [0, 2.1, 4.2].map((a) => limb([Math.sin(a) * r * 1.9, -.05, Math.cos(a) * r * 1.9], [Math.sin(a) * r * .4, .55, Math.cos(a) * r * .4], r * .45, c));
    const pineT = mergeGeometries([trunk(.24, 2, '#6b4a35'), ...flare(.24, '#5f4230')]), pine = mergeGeometries([skirt(1.8, 1.9, 2.1, 6, .84), skirt(1.55, 1.8, 3.2, 6, .9), skirt(1.25, 1.7, 4.3, 5, .95), skirt(.92, 1.6, 5.4, 5, 1), skirt(.55, 1.5, 6.5, 4, 1)]);
    const leafT = mergeGeometries([trunk(.2, 3.1, '#d9cdb8'), ...flare(.2, '#c9bca6'), limb([0, 2, 0], [.85, 3.2, .35], .08, '#cfc2ac'), limb([0, 2.3, 0], [-.7, 3.5, -.4], .08, '#cfc2ac'), box(.24, .07, .06, 0, 1.1, .17, '#6d6458'), box(.2, .06, .06, .05, 1.9, -.15, '#6d6458')]), leaf = mergeGeometries([blob(1.4, 0, 4.1, 0, .96), blob(1, .95, 3.4, .4, .88), blob(.95, -.85, 3.7, -.35, .9), blob(.95, -.45, 5.1, .1, 1)]);
    const tallT = mergeGeometries([trunk(.2, 6.4, '#7a5540'), ...flare(.2, '#6b4a38'), ...[[2.4, .4], [3.1, 2.6], [3.7, 4.6]].map(([y, a]) => limb([0, y, 0], [Math.sin(a) * .62, y + .1, Math.cos(a) * .62], .035, '#5f4636'))]), tall = mergeGeometries([skirt(1.2, 1.7, 4.9, 6, .86), skirt(1, 1.6, 5.9, 5, .92), skirt(.78, 1.5, 6.9, 5, .97), skirt(.5, 1.5, 7.9, 4, 1)]);
    const pineC = ['#2f6152', '#3d7358', '#4d7f55', '#295349'].map(C), leafC = (this.theme.leaves || ['#e39038', '#efb648', '#d65f38', '#a9b14c', '#e7a33e', '#c44b36']).map(C), up = this.t.trees;
    const set = (pal) => (o, m, c) => { m.position.y -= .15; m.rotation.y = o.rot; m.scale.setScalar(o.h); m.scale.y *= .9 + o.tint * .3; c.copy(pal[Math.floor(o.tint * pal.length)]); };
    this.inst(pine, this.treeMat, up.filter((t) => t.kind === 'pine'), set(pineC)); this.inst(tall, this.treeMat, up.filter((t) => t.kind === 'tall'), set(pineC)); this.inst(leaf, this.treeMat, up.filter((t) => t.kind === 'leaf'), set(leafC));
    const wood = (o, m, c) => { set(pineC)(o, m, c); c.setScalar(.86 + o.tint * .2); }; for (const [g, kind] of [[pineT, 'pine'], [tallT, 'tall'], [leafT, 'leaf']]) this.inst(g, this.treeMat, up.filter((t) => t.kind === kind), wood);
    // undergrowth close to the trail
    const T = this.t, r = this.rng, tufts = [], bush = [];
    for (let i = 0; i < 3400; i++) { const s = r() * T.L, d = (r() < .5 ? -1 : 1) * (T.width(s) + .35 + r() * r() * 13), p = T.at(s, d), q = T.nearest(p.x, p.z); if (Math.abs(q.d) < T.width(q.s) + .25 || T.zoneAt(q.s)) continue; const o = { x: p.x, z: p.z, y: T.ground(p.x, p.z, q.s), k: r(), rot: r() * 6 }; (r() < .1 && Math.abs(q.d) > T.width(q.s) + 1.6 ? bush : tufts).push(o); }
    const blade = mergeGeometries([[0, 0, .3, .5], [.14, .05, -.42, .42], [-.1, .1, .12, .56], [.05, -.12, -.15, .46], [-.15, -.06, .5, .38], [.02, .15, -.6, .34]].map(([x, z, t, h], i) => paint(new THREE.ConeGeometry(.045, h, 3).rotateZ(t).rotateY(i).translate(x, h * .42, z), i % 2 ? '#ffffff' : '#dcdcdc')));
    this.inst(blade, this.propMat, tufts, (o, m, c) => { m.rotation.y = o.rot; m.scale.setScalar(.7 + o.k * .9); c.copy(PAL.grass[Math.floor(o.k * 4)]).multiplyScalar(.95); if (o.k > .93) c.set('#e8663f'); }, { cast: false });
    this.inst(mergeGeometries([blob(.5, 0, .32, 0, 1), blob(.34, .42, .22, .15, .92), blob(.3, -.32, .2, -.28, .88)]), this.propMat, bush, (o, m, c) => { m.rotation.y = o.rot; m.scale.setScalar(.6 + o.k * .8); c.set(['#5f8048', '#7d9449', '#c98a3b', '#b5573a'][Math.floor(o.k * 4)]); });
  }
  /** Small things close to the trail: ferns, flowers, mushrooms, fallen twigs, and loose stones on the riding line. Only for looks. */
  _litter() {
    const T = this.t, r = makeRng(77), spots = (n, lo, hi, keep = () => true) => { const o = []; for (let i = 0; i < n; i++) { const s = r() * T.L, W = T.width(s), d = (r() < .5 ? -1 : 1) * (W * lo + hi * r() ** 1.6), woods = T.forest.some(([a, b]) => s > a && s < b); if (T.samp(T.bridgeM, s) > .1 || T.deck(s) > .05 || T.zoneAt(s) || !keep(s, woods)) continue; const p = T.at(s, d), inside = Math.abs(d) < W; if (!inside && !T.free(p.x, p.z, s, .2)) continue; o.push({ x: p.x, z: p.z, y: inside ? T.surf(s, d) : T.ground(p.x, p.z, s), k: r(), rot: r() * 6.28 }); } return o; };
    const dull = (o, m, c) => { m.rotation.set(o.rot, o.rot * 2, 0); m.scale.setScalar(.35 + o.k * o.k * 1.1); c.copy(PAL.stone).lerp(o.k > .5 ? PAL.dirt2 : PAL.stone2, .4); }, stand = (lo, hi) => (o, m) => { m.rotation.y = o.rot; m.scale.setScalar(lerp(lo, hi, o.k)); };
    this.inst(paint(new THREE.TetrahedronGeometry(.05, 0).scale(1, .7, 1.2), '#ffffff'), this.rockMat, [...spots(2600, 0, 1.7, (s) => !T.paved.some(([a, b]) => s > a && s < b)), ...spots(1500, 1, .9)], dull, { cast: false, receive: true });
    const frond = Array.from({ length: 7 }, (_, i) => paint(new THREE.ConeGeometry(.075, .62, 3).scale(1, 1, .3).translate(0, .31, 0).rotateX(.95 + (i % 2) * .22).rotateY(i * .9), i % 2 ? '#5f8a48' : '#74a052')); this.inst(mergeGeometries(frond), this.propMat, spots(900, 1.25, 5, (s, w) => w || r() < .25), stand(.7, 1.5), { cast: false });
    const flower = mergeGeometries([box(.015, .3, .015, 0, .15, 0, '#6f9150'), paint(new THREE.ConeGeometry(.055, .05, 5).rotateX(Math.PI).translate(0, .32, 0), '#ffffff'), box(.03, .03, .03, 0, .345, 0, '#efb648'), box(.015, .2, .015, .09, .1, .05, '#6f9150'), paint(new THREE.ConeGeometry(.045, .04, 5).rotateX(Math.PI).translate(.09, .22, .05), '#ffffff')]);
    this.inst(flower, this.propMat, spots(900, 1.2, 8, (s, w) => !w), (o, m, c) => { m.rotation.y = o.rot; m.scale.setScalar(.8 + o.k * .7); c.set(['#fff8ea', '#f3d35b', '#b99ad6', '#ee8f7c'][Math.floor(o.k * 4)]); }, { cast: false });
    const shroom = (x, z, h) => [paint(new THREE.CylinderGeometry(.018, .026, h, 5).translate(x, h / 2, z), '#f1e8d6'), paint(new THREE.ConeGeometry(.07, .06, 7).translate(x, h + .015, z), '#c4573c')]; this.inst(mergeGeometries([...shroom(0, 0, .13), ...shroom(.1, .05, .09), ...shroom(-.05, .09, .07)]), this.propMat, spots(260, 1.25, 3, (s, w) => w), stand(.8, 1.5), { cast: false });
    const twig = mergeGeometries([paint(new THREE.CylinderGeometry(.012, .022, .9, 4).rotateZ(Math.PI / 2), '#7a5b43'), paint(new THREE.CylinderGeometry(.007, .013, .34, 4).rotateZ(1).translate(.2, 0, .1).rotateY(.5), '#7a5b43')]); this.inst(twig, this.propMat, spots(520, .9, 3, (s, w) => w || r() < .3), (o, m) => { m.position.y += .02; m.rotation.y = o.rot; m.scale.setScalar(.5 + o.k * .8); }, { cast: false });
  }
  _rocks() {
    const T = this.t, r = this.rng, stoneGeo = (seed, trail) => { // chipped boulder: a rounded block with a few flat faces knocked off and lichen on top
      const g = new THREE.IcosahedronGeometry(1, trail ? 2 : 1), a = g.attributes.position, cuts = Array.from({ length: 5 }, (_, i) => new THREE.Vector3(noise(i * 3.1, seed), noise(i * 2.3 + 9, seed) + .15, noise(i * 4.7 + 5, seed)).normalize()), v = new THREE.Vector3();
      for (let i = 0; i < a.count; i++) { v.fromBufferAttribute(a, i); v.multiplyScalar(trail ? .965 + .035 * noise(v.x * 1.7 + seed, v.z * 1.7 + v.y * 1.3) : 1 + .16 * noise(v.x * 1.7 + seed, v.z * 1.7 + v.y * 1.3)); for (const n of cuts) { const over = v.dot(n) - (trail ? .93 : .8); if (over > 0) v.addScaledVector(n, -over); } a.setXYZ(i, v.x, trail && v.y < 0 ? v.y * 3 : v.y, v.z); }
      const q = paint(g, '#ffffff'), c = q.attributes.color, p = q.attributes.position; for (let i = 0; i < c.count; i += 3) { const h = Math.max(-1, (p.getY(i) + p.getY(i + 1) + p.getY(i + 2)) / 3), t = clamp(.86 + h * .14 + noise(i, seed) * .06, 0, 1), moss = h > .5 && noise(i * .7, seed + 3) > .25; for (let k = 0; k < 3; k++) c.setXYZ(i + k, t * (moss ? .8 : 1), t * (moss ? .9 : 1), t * (moss ? .62 : 1)); } q.computeVertexNormals(); return q;
    }, stones = [2, 11, 23].map((q) => stoneGeo(q)), solid = [2, 11, 23].map((q) => stoneGeo(q, true)); // rocks on the trail keep strictly inside the dome the physics uses
    const tint = (c, k) => c.copy(PAL.stone).lerp(PAL.stone2, k).multiplyScalar(1.05);
    solid.forEach((geo, n) => this.inst(geo, this.rockMat, T.rocks.filter((o, i) => !o.sharp && i % 3 === n).map((o) => ({ ...o, y: T.rockY(o) })), (o, m, c) => { m.rotation.set(0, o.rot * 2, 0); m.scale.set(o.r, o.h, o.r); tint(c, (o.rot * 3) % 1); }, { receive: true }));
    // sharp ones: split slate, dark with pale broken edges. Every corner lies on the cone the physics uses.
    const shard = (seed) => { const S = new Soup(), at = (a, q, y) => [Math.cos(a) * q, y, Math.sin(a) * q], tone = (k) => new THREE.Color('#4b515e').lerp(new THREE.Color('#c3c8cf'), k);
      const spike = (cx, cz, q, top, n, turn) => { for (let i = 0; i < n; i++) { const a = turn + i / n * 6.283, b = turn + (i + 1) / n * 6.283, w = (j) => 1 - .22 * Math.abs(noise((j % n) * 2.3, seed)), A = at(a, q * w(i), -.5), B = at(b, q * w(i + 1), -.5), ma = at(a, q * w(i) * .62, top * .3), mb = at(b, q * w(i + 1) * .62, top * .3), sh = (v) => [v[0] + cx, v[1], v[2] + cz], tip = [cx, top, cz], k = .12 + .3 * Math.abs(noise(i * 3.7, seed + 5)); S.tri(sh(A), sh(ma), sh(B), tone(k * .5)); S.tri(sh(B), sh(ma), sh(mb), tone(k * .6)); S.tri(sh(ma), tip, sh(mb), tone(i % 3 ? k : .85)); } };
      spike(0, 0, .64, 1, 5, seed); spike(.44, .08, .48, .52, 4, seed + 1); spike(-.22, -.4, .46, .5, 4, seed + 2); spike(-.26, .34, .42, .42, 4, seed + 4); return S.mesh(this.rockMat).geometry; };
    [3, 8].map(shard).forEach((geo, n) => this.inst(geo, this.rockMat, T.rocks.filter((o, i) => o.sharp && i % 2 === n).map((o) => ({ ...o, y: T.rockY(o) })), (o, m, c) => { m.rotation.set(0, o.rot, 0); m.scale.set(o.r, o.h, o.r); c.setScalar(1); }, { receive: true }));
    stones.forEach((geo, n) => this.inst(geo, this.rockMat, T.bigs.filter((_, i) => i % 3 === n), (o, m, c) => { m.position.y += o.h * .25; m.rotation.set(0, o.rot, 0); m.scale.set(o.r, o.h, o.r); tint(c, o.rot % 1); }, { receive: true })); // standing in the trail or beside a boulder you ride over
    const deco = []; for (let i = 0; i < 420; i++) { const s = r() * T.L, rk = T.samp(T.rockM, s), d = (r() < .5 ? -1 : 1) * (T.width(s) + 1.7 + r() * (rk > .3 ? 5 : 22)), p = T.at(s, d), q = T.nearest(p.x, p.z); if (Math.abs(q.d) < T.width(q.s) + 1.5 || T.zoneAt(q.s) || (rk < .3 && r() < .5)) continue; const o = { x: p.x, z: p.z, y: T.ground(p.x, p.z, q.s), k: r() * (T.nearest(p.x, p.z).s < 60 ? .5 : 1), rot: r() * 6 }; deco.push(o); const size = .3 + o.k * o.k * 1.1; if (size > .5) T.addSolid(o.x, o.z, size + .2, 'boulder'); }
    stones.forEach((geo, n) => this.inst(geo, this.rockMat, deco.filter((_, i) => i % 3 === n), (o, m, c) => { m.rotation.set((o.rot % .4) - .2, o.rot, 0); const q = .3 + o.k * o.k * 1.1; m.scale.set(q, q * .8, q * 1.15); tint(c, o.k); }, { receive: true }));
  }
  /** Each root is one bent, knuckled limb: worn pale on top where tyres polish it, dark at the sides, with side shoots, and its ends diving into the soil. */
  _roots() {
    const T = this.t, rnd = makeRng(61), soups = new Map(), v = new THREE.Vector3(), side = new THREE.Vector3(), up = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0), col = new THREE.Color(), soil = PAL.mud.clone().multiplyScalar(.72), bark = PAL.root.clone().lerp(PAL.dirt2, .35).multiplyScalar(.85), worn = PAL.root.clone().lerp(PAL.dirt, .72); this.rootMat = flat();
    const on = (s, d, lift) => { s = T.wrap(s); const p = T.at(s, d); return new THREE.Vector3(p.x, (Math.abs(d) <= T.width(s) ? T.surf(s, d) : T.heightAt(s, d, p.x, p.z)) + lift, p.z); };
    /** sweep a lumpy tube along pts; rad(t) is its thickness at t = 0..1 */
    const limb = (soup, pts, rad, pale, seed, skirt) => {
      const K = 7, rings = pts.map((p, i) => {
        v.copy(pts[Math.min(i + 1, pts.length - 1)]).sub(pts[Math.max(i - 1, 0)]).normalize(); side.crossVectors(Y, v).normalize(); up.crossVectors(v, side); const R = rad(i / (pts.length - 1)) * (1 + .1 * noise(i * .9 + seed, seed));
        return { R, l: [p.x + side.x * R * 2.1, p.y - R * .28, p.z + side.z * R * 2.1], r: [p.x - side.x * R * 2.1, p.y - R * .28, p.z - side.z * R * 2.1], c: [p.x, p.y + R * .25, p.z], v: Array.from({ length: K }, (_, k) => { const a = k / K * Math.PI * 2 + .22, q = R * (.95 + .1 * noise(k * 1.7 + seed, i * .8)), x = Math.sin(a) * q * 1.12, y = Math.cos(a) * q * .92; return [p.x + side.x * x + up.x * y, p.y + side.y * x + up.y * y, p.z + side.z * x + up.z * y]; }) };
      });
      for (let i = 0; i < rings.length - 1; i++) { const A = rings[i], B = rings[i + 1], ring = .9 + .2 * noise(i * 1.3, seed + 7);
        if (skirt) for (const [a, b, f] of [[A.l, B.l, 1], [A.r, B.r, 0]]) { col.copy(soil).multiplyScalar(ring); f ? (soup.tri(a, B.c, A.c, col), soup.tri(a, b, B.c, col)) : (soup.tri(a, A.c, B.c, col), soup.tri(a, B.c, b, col)); } // soil banked up against it
        for (let k = 0; k < K; k++) { const n = (k + 1) % K, top = Math.max(0, Math.cos((k + .5) / K * Math.PI * 2 + .22)); col.copy(bark).lerp(worn, top * (pale ? 1 : .72)).multiplyScalar(ring * (.92 + rnd() * .16)); soup.tri(A.v[k], B.v[k], B.v[n], col); soup.tri(A.v[k], B.v[n], A.v[n], col); } }
    };
    const grow = (o, pale) => {
      const s0 = o.s, r = o.r, [a, b] = T.rootRun(o), at = (q) => T.rootAt(o, q), key = Math.floor(s0 / 60); if (!soups.has(key)) soups.set(key, new Soup()); const soup = soups.get(key), n = Math.max(6, Math.round((b - a) / .22)), seed = rnd() * 90;
      const pts = Array.from({ length: n + 1 }, (_, i) => { const t = i / n, [s, d] = at(a + (b - a) * t); return on(s, d, T.rootLie(o, t, b - a).y); }); limb(soup, pts, (t) => T.rootLie(o, t, b - a).rad, pale, seed, true);
      for (let m = 1 + Math.floor(rnd() * 2.6); m > 0; m--) { // side shoots
        const q = a + (b - a) * (.18 + rnd() * .64), [s, d] = at(q), [s2, d2] = at(q + .1), dir = Math.atan2(d2 - d, s2 - s) + (rnd() < .5 ? -1 : 1) * (.55 + rnd() * .5), len = .35 + rnd() * .65, bend = (rnd() - .5) * 1.6, w = T.rootLie(o, (q - a) / (b - a), b - a).rad * (.45 + rnd() * .22); if (w < .016) continue;
        limb(soup, Array.from({ length: 6 }, (_, i) => { const t = i / 5, g = dir + bend * t; return on(s + Math.cos(g) * len * t, d + Math.sin(g) * len * t, -w * .35 - w * 1.1 * t * t); }), (t) => w * (1.15 - .8 * t), pale, seed + m * 9, false);
      }
    };
    for (const o of T.offRoots) grow(o, false); for (const o of T.roots) grow(o, false); for (const o of T.rails) grow(o, true);
    for (const q of soups.values()) { const m = q.mesh(this.rootMat); m.castShadow = m.receiveShadow = true; this.scene.add(m); }
  }
  strip(soup, s0, s1, dAt, w, y, col, step = 1) {
    const T = this.t, P = (s, d) => { const p = T.at(s, d); return [p.x, T.surf(s, d, false) + y, p.z]; };
    for (let s = s0; s < s1; s += step) { const e = Math.min(s + step, s1), d0 = dAt(s), d1 = dAt(e), a = P(s, d0 - w), b = P(s, d0 + w), c = P(e, d1 - w), d = P(e, d1 + w); soup.tri(a, c, b, col); soup.tri(c, d, b, col); }
  }
  _puddles() {
    const T = this.t, s = new Soup(), w = C('#ffffff');
    this.puddleMat = new THREE.MeshPhongMaterial({ color: '#8fa9b0', specular: '#ffffff', shininess: 60, transparent: true, opacity: 0, flatShading: true, depthWrite: false });
    for (const { s: S, d: D, r: R, n } of T.puddles) {
      const W = T.width(S);
      const P = (a) => { const q = R * (.8 + .3 * Math.sin(a * 3 + n)), ss = S + Math.cos(a) * q * 1.4, d = clamp(D + Math.sin(a) * q, -W, W), p = T.at(ss, d); return [p.x, T.surf(ss, d) + .03, p.z]; }, p = T.at(S, D), c = [p.x, T.surf(S, D) + .03, p.z];
      for (let i = 0; i < 8; i++) s.tri(c, P((i / 8) * 6.283), P(((i + 1) / 8) * 6.283), w);
    }
    const m = s.mesh(this.puddleMat); m.material.side = THREE.DoubleSide; this.puddles = m; this.scene.add(m);
  }
  /** Posts, beams and railings of the bridges where the course crosses itself */
  _flyover() {
    const T = this.t; for (const f of T.flyovers) {
      const g = [], bar = (a, b, w, h, c) => { const d = new THREE.Vector3().subVectors(b, a), m = new THREE.Matrix4().lookAt(b, a, new THREE.Vector3(0, 1, 0)); m.setPosition((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2); g.push(box(w, h, d.length() + .04, 0, 0, 0, c).applyMatrix4(m)); };
      const P = (s, q, up) => { const p = T.at(s, q * (T.width(s) + .04)); return new THREE.Vector3(p.x, T.surf(s, 0) + up, p.z); }, n = Math.max(2, Math.round((f.s1 - f.s0) / 2)), st = (f.s1 - f.s0) / n;
      for (let i = 0; i <= n; i++) { const s = f.s0 + i * st;
        for (const q of [-1, 1]) {
          const a = P(s, q, 0), b = i < n && P(s + st, q, 0), y = T.terrain(a.x, a.z), near = T.project(a.x, a.z, f.under, 24);
          if (Math.abs(near.d) > T.width(near.s) + .35) g.push(box(.2, a.y - y + .5, .2, a.x, (a.y + y - .5) / 2 - .1, a.z, '#8d6b4a')); // no post in the lower trail
          if (T.deck(s) > .3) g.push(box(.1, 1.05, .1, a.x, a.y + .5, a.z, '#f6f1e4'));
          if (b) { bar(a.clone().setY(a.y - .16), b.clone().setY(b.y - .16), .14, .34, '#7a5540'); if (T.deck(s) > .3 && T.deck(s + st) > .3) { bar(P(s, q, 1), P(s + st, q, 1), .08, .1, '#dc4a38'); bar(P(s, q, .55), P(s + st, q, .55), .05, .32, i % 2 ? '#f6f1e4' : '#dc4a38'); } }
        }
        if (T.deck(s) > .5) bar(P(s, -1, -.3), P(s, 1, -.3), .16, .2, '#7a5540');
      }
      const m = new THREE.Mesh(mergeGeometries(g), this.deckMat); m.castShadow = m.receiveShadow = true; this.scene.add(m);
    }
  }
  _bridge() {
    const T = this.t, f = T.features.find((q) => q.type === 'bridge'), mid = f && (f.s0 + f.s1) / 2, p = f && T.at(mid), geos = []; if (!f) return;
    const y = T.surf(mid, 0); // creek under the boards, and the posts that hold them up
    const w = new THREE.Mesh(paint(new THREE.CircleGeometry(1, 14).rotateX(-Math.PI / 2).scale(16, 1, (f.s1 - f.s0) * .36), '#5fa3b4'), new THREE.MeshPhongMaterial({ vertexColors: true, flatShading: true, shininess: 70, transparent: true, opacity: .85 })); w.position.set(p.x, y - 1.35, p.z); w.rotation.y = p.th; w.receiveShadow = true; this.scene.add(w);
    for (let s = f.s0; s <= f.s1; s += 2.4) for (const q of [-1, 1]) { const a = T.at(s, q * (T.width(s) - .05)); geos.push(box(.14, 2.2, .14, a.x, T.surf(s, 0) - 1.12, a.z, '#8d6b4a')); }
    const m = new THREE.Mesh(mergeGeometries(geos), this.propMat); m.castShadow = true; this.scene.add(m);
  }
  /** fallen trunks and stumps in the woods */
  _logs() {
    const T = this.t, r = this.rng, logs = []; for (const [a, b] of T.forest) for (let s = a; s < b; s += 7 + r() * 9) { const d = (r() < .5 ? -1 : 1) * (T.width(s) + 2.3 + r() * 4), q = T.at(s, d), n = T.nearest(q.x, q.z); if (Math.abs(n.d) < T.width(n.s) + 2) continue; logs.push({ x: q.x, z: q.z, y: T.ground(q.x, q.z, n.s) + .2, rot: q.th + (r() - .5), k: r() }); T.addSolid(q.x, q.z, .55, 'log'); }
    this.inst(mergeGeometries([paint(new THREE.CylinderGeometry(.24, .28, 3, 6).rotateX(Math.PI / 2), '#7a5540'), paint(new THREE.CylinderGeometry(.2, .2, 3.02, 6).rotateX(Math.PI / 2), '#d9b98a'), box(.1, .5, .1, .1, .3, .6, '#7a5540')]), this.propMat, logs, (o, m) => { m.rotation.y = o.rot; m.scale.setScalar(.8 + o.k * .5); });
  }
  /** The start gate: four lanes that drop flat together when the race begins */
  _gate(add, bars4) {
    const T = this.t, W = T.width(0), frame = [], S = -1.05; if (bars4) for (const x of [-2.6, -1.3, 0, 1.3, 2.6]) frame.push(box(.09, 1.25, .09, x, .62, 0, '#f6f1e4')); for (const q of [-1, 1]) frame.push(box(.3, 3.4, .3, q * (W + .5), 1.7, 0, '#3c7f8c')); frame.push(box(W * 2 + 1.3, .7, .3, 0, 3.6, 0, '#3c7f8c'));
    const f = add(frame, S, 0), m = new THREE.Mesh(new THREE.PlaneGeometry(3.6, .62), new THREE.MeshLambertMaterial({ map: label(bars4 ? '4-cross' : 'downhill', { bg: '#3c7f8c', fg: '#fff8ea' }), side: THREE.DoubleSide })); m.position.set(0, 3.6, -.17); m.rotation.y = Math.PI; f.add(m); if (!bars4) return;
    const bars = []; for (const x of [-1.95, -.65, .65, 1.95]) { bars.push(box(1.12, .07, .05, x, .78, 0, '#dc4a38'), box(1.12, .07, .05, x, .1, 0, '#dc4a38')); for (let i = -3; i <= 3; i++) bars.push(box(.05, .7, .04, x + i * .17, .44, 0, '#f6f1e4')); }
    this.gate = new THREE.Mesh(mergeGeometries(bars), this.propMat); this.gate.position.set(0, .03, .06); this.gate.castShadow = true; f.add(this.gate);
  }
  /** 0 = up, 1 = down; it falls in a fifth of a second */
  openGate(k, dt) { if (!this.gate) return; const a = (this.gateAt = k ? Math.min(1, (this.gateAt || 0) + dt * 5) : 0); this.gate.rotation.x = a * a * (Math.PI / 2 + .13); }
  _venue() {
    const T = this.t, r = this.rng, add = (geos, s, d, ry = 0, y) => { const p = T.at(s, d), m = new THREE.Mesh(mergeGeometries(geos), this.propMat); m.position.set(p.x, y ?? T.ground(p.x, p.z, s), p.z); m.rotation.y = p.th + ry; m.castShadow = m.receiveShadow = true; this.scene.add(m); return m; };
    const sign = (tex, w, h, parent, x, y, z, ry = 0) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshLambertMaterial({ map: tex, side: THREE.DoubleSide })); m.position.set(x, y, z); m.rotation.y = ry; parent.add(m); return m; };
    // start / finish arch; a downhill course has a gate at the top and its arch at the bottom
    const H = T.home; if (T.run) this._gate(add, T.course.kind === 'four');
    const W = T.width(H) + .9, arch = add([box(.45, 4.4, .5, W, 2.2, 0, '#dc4a38'), box(.45, 4.4, .5, -W, 2.2, 0, '#dc4a38'), box(W * 2 + .45, .95, .5, 0, 4.5, 0, '#dc4a38')], H, 0);
    const at = label(T.run ? 'finish' : 'start / finish', { w: 1024, h: 128, bg: '#dc4a38', fg: '#fff8ea', size: 88 }); sign(at, 7, .85, arch, 0, 4.5, -.27, Math.PI); sign(at, 7, .85, arch, 0, 4.5, .27);
    // the last-lap bell hangs from the arch, high enough to ride under
    const b = (g, c, y) => paint(g.translate(0, y, 0), c), side = W - .75; this.bell = new THREE.Group(); this.bell.position.set(side, 4.05, 0); this.bellAt = -99;
    const bm = new THREE.Mesh(mergeGeometries([b(new THREE.CylinderGeometry(.03, .03, .18, 5), '#3a4144', -.09), b(new THREE.CylinderGeometry(.09, .17, .14, 10), '#efb648', -.22), b(new THREE.CylinderGeometry(.17, .22, .22, 10), '#e3a634', -.4), b(new THREE.CylinderGeometry(.22, .31, .1, 10), '#f3c65c', -.56), b(new THREE.IcosahedronGeometry(.065, 0), '#3a4144', -.62)]), this.propMat); bm.castShadow = true; this.bell.add(bm); arch.add(this.bell);
    // crash mats round the trees that stand in the trail, bright enough to see from far up the hill
    const mats = T.trunks.flatMap((o, i) => { const y = T.ground(o.x, o.z, o.s), hue = i % 2 ? '#efb648' : '#dc4a38'; return [[.34, 1.3, .6, hue], [.35, .22, .95, '#f6f1e4']].map(([q, h, up, c]) => paint(new THREE.CylinderGeometry(q, q, h, 8).translate(o.x, y + up, o.z), c)); });
    if (mats.length) { const m = new THREE.Mesh(mergeGeometries(mats), this.propMat); m.castShadow = m.receiveShadow = true; this.scene.add(m); }
    const line = new Soup(); for (let i = 0; i < 12; i++) for (let k = 0; k < 2; k++) { const w = T.width(H) / 12; this.strip(line, H + k * .35, H + k * .35 + .35, () => -T.width(H) + w + i * 2 * w, w, .03, (i + k) % 2 ? PAL.white : C('#263230'), .35); } this.scene.add(line.mesh(this.propMat));
    // tents, helpers and signs in the feed zones
    const people = (this.people = []), cloth = ['#dc4a38', '#efb648', '#f6f1e4', '#3c7f8c', '#2f6152', '#e08a3c', '#7a5c8e'];
    const near = (x, z) => { for (let i = -1; i < 2; i++) for (let k = -1; k < 2; k++) for (const o of T.treeB.get((Math.floor(x / 5) + i) + ',' + (Math.floor(z / 5) + k)) || []) if ((o.x - x) ** 2 + (o.z - z) ** 2 < ((o.rad || .45) + .4) ** 2) return true; return false; };
    const lk = T.course.lake, wet = (x, z) => lk && Math.hypot(x - lk.x, z - lk.z) < lk.r * 1.3;
    const crowd = (s, d, face, helper, y) => { if (T.over(s) != null) return; const p = T.at(s, d); if (!T.free(p.x, p.z, s, .8)) return; if (y === undefined && !helper && (people.some((o) => (o.x - p.x) ** 2 + (o.z - p.z) ** 2 < .36) || near(p.x, p.z) || wet(p.x, p.z))) return; people.push({ x: p.x, z: p.z, y: y ?? T.ground(p.x, p.z, s), rot: p.th + (face > 0 ? -Math.PI / 2 : Math.PI / 2) + (r() - .5) * .5, k: r(), helper }); };
    for (const z of T.zones) {
      const mid = (z.s0 + z.s1) / 2;
      [-6, 1, 8].forEach((o, i) => add([[-1.4, -1.4], [1.4, -1.4], [-1.4, 1.4], [1.4, 1.4]].map(([x, q]) => box(.1, 2.3, .1, x, 1.15, q, '#f6f1e4')).concat([paint(new THREE.ConeGeometry(2.35, 1.1, 4).rotateY(Math.PI / 4).translate(0, 2.8, 0), ['#dc4a38', '#f6f1e4', '#3c7f8c'][i]), box(2.2, .06, .7, 0, .78, 0, '#c9a06a'), ...[-1, 1].flatMap((q) => [box(.06, .78, .6, q * 1, .39, 0, '#a98452')]), ...[0, 1, 2, 3].map((k) => box(k % 2 ? .06 : 3.36, .24, k % 2 ? 3.36 : .06, [0, 1.65, 0, -1.65][k], 2.24, [1.65, 0, -1.65, 0][k], ['#f6f1e4', '#dc4a38', '#f6f1e4'][i])), ...[-.8, -.55, -.3].map((q) => paint(new THREE.CylinderGeometry(.06, .06, .24, 6).translate(q, .93, 0), '#4fb6d8')), box(.5, .16, .34, .5, .89, 0, '#efb648'), box(.7, .44, .45, 1.1, .22, 1, '#3c7f8c'), box(.72, .08, .47, 1.1, .46, 1, '#f6f1e4')]), mid + o, z.side * (T.width(mid) + 5.2)));
      const b = add([box(.12, 3.2, .12, 0, 1.6, 0, '#f6f1e4')], z.s0, z.side * (T.width(z.s0) + 1.2)); sign(label('feed + tech', { bg: '#3c7f8c', fg: '#fff8ea' }), 2.2, .82, b, 0, 3, -.08, Math.PI);
      for (const it of T.items.filter((i) => i.zone === z)) crowd(it.s, it.d + z.side * .75, z.side, true);
      for (let i = 0; i < 44; i++) crowd(lerp(z.s0 - 6, z.s1 + 6, r()), -z.side * (T.width(mid) + 1.6 + r() * 3), -z.side);
      const ln = new Soup(); for (const e of [z.s0, z.s1]) this.strip(ln, e, e + .25, () => 0, T.width(e), .03, C('#3c7f8c'), .25); this.scene.add(ln.mesh(this.propMat));
    }
    if (T.course.stands) for (const o of [10, 26, 42]) { const sd = -T.roomy(26); // the open side // stadium seating facing the start straight
      const D = -sd * (T.width(o) + 6.4), p = T.at(o, D), y = T.ground(p.x, p.z, o), g = []; for (let k = 0; k < 5; k++) g.push(box(1.25, .45 + k * .5, 14, -k * 1.2, (.45 + k * .5) / 2, 0, k % 2 ? '#d5d2c8' : '#c3c0b6')); g.push(box(.2, 5.6, 14, -5.6, 2.8, 0, '#3c7f8c'), box(6.6, .16, 14, -2.6, 5.6, 0, '#dc4a38')); for (const q of [-6.8, 6.8]) g.push(box(.14, 5.6, .14, .4, 2.8, q, '#f6f1e4'));
      add(g, o, D, sd > 0 ? 0 : Math.PI, y); for (let k = 0; k < 5; k++) { for (let i = 0; i < 9; i++) if (r() < .96) crowd(o - 6 + i * 1.5 + r() * .4, D - sd * k * 1.2, -sd, false, y + .45 + k * .5); } for (let q = -6; q <= 6; q += 3) { const e = T.at(o + q, D); T.addSolid(e.x, e.z, 1.7, 'grandstand'); }
    }
    for (const f of T.features) if (f.gates) for (let s = f.s0, i = 0; s < f.s1; s += 6, i++) { const q = i % 2 ? 1 : -1; add([box(.07, 1.7, .07, 0, .85, 0, '#f6f1e4'), box(.05, .6, .75, 0, 1.4, .38, q > 0 ? '#dc4a38' : '#3b78c4')], s, q * (T.width(s) + .55)); }
    for (let i = 0; i < 240; i++) { const q = i % 2 ? 1 : -1, s = (T.run && i % 3 ? H - 20 : 0) - 24 + r() * (T.run ? 40 : 66); crowd(s, q * (T.width(s) + 1.9 + r() * 3.6), q); }
    for (const f of T.features) if (['rocks', 'jump', 'double', 'drop', 'roots'].includes(f.type) && !f.light) for (let i = 0; i < (f.type === 'roots' ? 10 : 24); i++) { const s = lerp(f.s0, f.s1 + 5, r()), q = T.samp(T.edgeM, s) > .05 ? -T.edge.side : r() < .5 ? 1 : -1; crowd(s, q * (T.width(s) + 2.5 + r() * 3), q); }
    // and little groups who walked out to a spot of their own
    for (let s = 45; s < (T.run || T.L - 30); s += 13 + r() * 17) { const e = T.samp(T.edgeM, s) > .05, q = e ? -T.edge.side : r() < .5 ? 1 : -1; for (let i = 0, n = 1 + Math.floor(r() * 5); i < n; i++) crowd(s + r() * 3.5, q * (T.width(s) + 2.3 + r() * 1.8), q); }
    const shirt = mergeGeometries([paint(new THREE.CylinderGeometry(.24, .19, .6, 8).rotateY(Math.PI / 8).scale(1, 1, .66).translate(0, 1.08, 0), '#ffffff'), box(.3, .09, .3, 0, 1.12, 0, '#d4d4d4'), box(.5, .12, .19, 0, 1.31, 0, '#ffffff')]), rest = mergeGeometries([box(.145, .8, .19, -.115, .4, 0, '#56626d'), box(.145, .8, .19, .115, .4, 0, '#4a5560'), paint(new THREE.IcosahedronGeometry(.15, 1).scale(.92, 1.08, .98).translate(0, 1.6, 0), '#e8b08c'), box(.1, .1, .1, 0, 1.43, 0, '#dba27d'), box(.15, .09, .3, -.115, .045, .04, '#2b3134'), box(.15, .09, .3, .115, .045, .04, '#2b3134'), box(.4, .07, .25, 0, .8, 0, '#39464d'), box(.05, .03, .02, -.06, 1.62, .142, '#273338'), box(.05, .03, .02, .06, 1.62, .142, '#273338')]);
    const stand = (o, m) => { m.rotation.y = o.rot; m.scale.setScalar(o.helper ? 1 : .92 + o.k * .2); };
    const fans = people.filter((p) => !p.helper), helpers = people.filter((p) => p.helper), dress = (o, m, c) => { stand(o, m); c.set(o.helper ? '#efb648' : cloth[Math.floor(o.k * cloth.length)]); };
    this.inst(rest, this.fanMat, fans, stand); this.inst(shirt, this.fanMat, fans, dress); this.inst(rest, this.propMat, helpers, stand); this.inst(shirt, this.propMat, helpers, dress);
    this.inst(mergeGeometries([box(.11, .36, .13, .27, 1.16, 0, '#ffffff'), box(.11, .36, .13, -.27, 1.16, 0, '#ffffff')]), this.armMat, fans, dress, { cast: false }); this.inst(mergeGeometries([box(.09, .28, .1, .27, .86, 0, '#e8b08c'), box(.09, .28, .1, -.27, .86, 0, '#e8b08c')]), this.armMat, fans, stand, { cast: false });
    const hair = ['#3b2a22', '#6b4630', '#c99a55', '#1f2426', '#8f8a84', '#a9512f']; // hair, or a cap or bobble hat in some other colour, and a few rucksacks
    this.inst(mergeGeometries([paint(new THREE.IcosahedronGeometry(.165, 1).scale(.98, .8, 1.02).translate(0, 1.67, -.03), '#ffffff'), box(.24, .16, .08, 0, 1.56, -.12, '#e6e6e6')]), this.fanMat, people.filter((p) => !p.helper && p.k * 41 % 1 < .5), (o, m, c) => { stand(o, m); c.set(hair[Math.floor(o.k * 71) % hair.length]); }, { cast: false });
    this.inst(mergeGeometries([paint(new THREE.CylinderGeometry(.12, .16, .13, 8).translate(0, 1.73, 0), '#ffffff'), box(.2, .02, .16, 0, 1.685, .17, '#dadada')]), this.fanMat, people.filter((p) => p.helper || p.k * 41 % 1 >= .5), (o, m, c) => { stand(o, m); c.set(o.helper ? '#3c7f8c' : cloth[Math.floor(o.k * 67) % cloth.length]); }, { cast: false });
    this.inst(mergeGeometries([box(.32, .42, .16, 0, 1.1, -.22, '#ffffff'), box(.24, .15, .06, 0, 1.02, -.32, '#cfcfcf')]), this.fanMat, people.filter((p) => !p.helper && p.k * 29 % 1 < .25), (o, m, c) => { stand(o, m); c.set(cloth[Math.floor(o.k * 37) % cloth.length]); }, { cast: false });
    const pick = (a, b) => fans.filter((p) => { const u = p.k * 97 % 1; return u >= a && u < b; }); // some brought flags, some brought cowbells
    this.inst(mergeGeometries([box(.03, .95, .03, .27, .3, 0, '#f6f1e4'), box(.03, .36, .56, .27, .02, .3, '#ffffff')]), this.armMat, pick(0, .13), (o, m, c) => { stand(o, m); c.set(cloth[Math.floor(o.k * 53) % cloth.length]); }, { cast: false });
    this.inst(paint(new THREE.CylinderGeometry(.06, .1, .17, 5).translate(.27, .64, 0), '#efb648'), this.armMat, pick(.13, .3), stand, { cast: false });
    this.inst(box(.11, .11, .62, .16, 1.28, .36, '#e8b08c'), this.propMat, helpers, stand);
    // pick-ups
    const bottle = mergeGeometries([paint(new THREE.CylinderGeometry(.13, .13, .36, 7), '#4fb6d8'), paint(new THREE.CylinderGeometry(.06, .09, .12, 6).translate(0, .24, 0), '#f6f1e4')]), snack = mergeGeometries([box(.42, .18, .16, 0, 0, 0, '#f0a92e'), box(.12, .19, .17, -.18, 0, 0, '#dc4a38')]);
    this.items = T.items.map((it) => { const m = new THREE.Mesh(it.kind === 'water' ? bottle : snack, new THREE.MeshLambertMaterial({ flatShading: true, vertexColors: true, emissive: '#554433', emissiveIntensity: .5 })); m.scale.setScalar(1.25); m.position.set(it.x, T.ground(it.x, it.z, it.s) + 1.3, it.z); m.castShadow = true; this.scene.add(m); return { it, m, y: m.position.y }; });
    // course tape: stakes and ribbon on outsides of corners and through the arena
    const stakes = [], tape = [], boards = [], woods = (s) => T.features.some((f) => f.type === 'roots' && s > f.s0 - 4 && s < f.s1 + 6 && f.s1 - f.s0 > 8), X = new THREE.Vector3(0, 0, 1), v = new THREE.Vector3(); let last = {};
    for (let s = 0; s < T.L; s += 3) for (const q of [-1, 1]) {
      const k = T.samp(T.k, s), want = (s < Math.max(95, T.run + 10) || s > T.L - 45 || Math.abs(k) > .045 && Math.sign(k) === -q || (T.samp(T.edgeM, s) > .4 && q === T.edge.side) || (woods(s) && q === (Math.floor(s / 40) % 2 ? 1 : -1))) && !(T.zoneAt(s) && T.zoneAt(s).side === q);
      const p = T.at(s, q * (T.width(s) + (woods(s) ? 2.5 : 1.25))); if (!want || T.over(s) != null || T.deck(s) > .15 || !T.free(p.x, p.z, s, .3)) { last[q] = null; continue; }
      const y = T.ground(p.x, p.z, s), c = new THREE.Vector3(p.x, y + .85, p.z); stakes.push({ x: p.x, z: p.z, y });
      if (last[q] && (s < 60 || Math.abs(s - T.run) < 45 || s > T.L - 45 || woods(s))) boards.push([last[q], c]); if (last[q]) for (let i = 0; i < 4; i++) { const A = last[q].clone().lerp(c, i / 4), B = last[q].clone().lerp(c, (i + 1) / 4); tape.push({ x: (A.x + B.x) / 2, y: (A.y + B.y) / 2, z: (A.z + B.z) / 2, A, B, i }); } last[q] = c;
    }
    this.inst(box(.06, .95, .06, 0, .47, 0, '#ffffff'), this.propMat, stakes, () => {}); this.inst(box(.02, .1, 1, 0, 0, 0, '#ffffff'), this.propMat, tape, (o, m, c) => { v.copy(o.B).sub(o.A); m.scale.z = v.length(); m.quaternion.setFromUnitVectors(X, v.normalize()); c.copy(o.i % 2 ? PAL.red : PAL.white); }, { cast: false });
    { // printed barrier banners hung below the tape, following the ground
      const cv = document.createElement('canvas'); cv.width = 512; cv.height = 128; const g = cv.getContext('2d'); g.fillStyle = '#2c5f9e'; g.fillRect(0, 0, 512, 128); g.fillStyle = '#f0c14a'; g.fillRect(0, 100, 512, 10); g.fillStyle = '#dc4a38'; g.fillRect(0, 110, 512, 18); g.fillStyle = '#fff8ea'; g.font = 'italic 800 78px "Avenir Next","Segoe UI",sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(BANNER[T.course.kind] || 'LOAM XCO', 256, 54, 470);
      const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; const pos = [], uv = [];
      for (const [A, B] of boards) for (const [P, Q, u, w] of [[A, B, 0, 1], [B, A, 0, 1]]) { const lift = P === A ? 0 : .004; for (const [e, y, a, b] of [[P, -.79, u, 0], [Q, -.79, w, 0], [Q, -.1, w, 1], [P, -.79, u, 0], [Q, -.1, w, 1], [P, -.1, u, 1]]) { pos.push(e.x, e.y + y + lift, e.z); uv.push(a, b); } }
      const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.computeVertexNormals(); const m = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ map: t })); m.castShadow = m.receiveShadow = true; this.scene.add(m);
    }
    // marker boards just ahead of each feature
    for (const f of T.features) { if (f.type === 'camber') continue; if (f.quiet) continue; const s = f.s0 - 5, q = f.type === 'edge' ? f.side : T.samp(T.edgeM, s) > .05 ? -T.edge.side : T.samp(T.k, s) > 0 ? -1 : 1, b = add([box(.08, 1.5, .08, -.55, .75, 0, '#8d6b4a'), box(.08, 1.5, .08, .55, .75, 0, '#8d6b4a')], s, q * (T.width(s) + 1.9)); sign(label(f.label.split(':')[0], { bg: f.type === 'drop' || f.type === 'edge' ? '#dc4a38' : '#efb648', fg: f.type === 'drop' || f.type === 'edge' ? '#fff8ea' : '#20302f' }), 1.5, .56, b, 0, 1.35, -.06, Math.PI); }
  }
  _landmarks() {
    const T = this.t, c = T.course, put = (geos, x, y, z, ry = 0) => { const m = new THREE.Mesh(mergeGeometries(geos), this.propMat); m.position.set(x, y, z); m.rotation.y = ry; m.castShadow = m.receiveShadow = true; this.scene.add(m); return m; };
    if (c.lake) { const { x, z, r, y } = c.lake, w = new THREE.Mesh(paint(new THREE.CircleGeometry(r * 1.4, 28).rotateX(-Math.PI / 2), '#4f97ad'), new THREE.MeshPhongMaterial({ vertexColors: true, flatShading: true, shininess: 80, transparent: true, opacity: .9 })); w.position.set(x, y, z); w.receiveShadow = true; this.scene.add(w); }
    for (const [x, z, ry, kind] of c.huts || []) {
      const L = kind === 'lodge' ? 15 : 8, wall = kind === 'stone' ? '#a49c92' : kind === 'lodge' ? '#8a5f42' : '#a8754c', base = kind === 'stone' ? '#8f877e' : '#d9d2c4', roof = kind === 'stone' ? '#6b6a6c' : kind === 'lodge' ? '#3d6a58' : '#7a4836', D = 6;
      const g = [box(L, 3.4, D, 0, .7, 0, base), box(L * .98, 1.7, D * .98, 0, 3.2, 0, wall)], slope = Math.atan2(2.2, D / 2 + .7); for (const q of [-1, 1]) g.push(paint(new THREE.BoxGeometry(L + 1.4, .22, 4.4).rotateX(q * slope).translate(0, 5.1, q * 1.75), roof));
      for (const q of [-1, 1]) { const tri = new THREE.BufferGeometry(); tri.setAttribute('position', new THREE.Float32BufferAttribute([q * L * .49, 4, -D * .49, q * L * .49, 4, D * .49, q * L * .49, 6, 0, q * L * .49, 4, D * .49, q * L * .49, 4, -D * .49, q * L * .49, 6, 0], 3)); tri.computeVertexNormals(); g.push(paint(tri, wall)); for (let i = 0; i < Math.floor(L / 2.2); i++) g.push(box(.9, 1, .1, -L / 2 + 1.5 + i * 2.1, 1.5, q * (D / 2 + .02), '#2f4a55')); }
      put(g, x, T.terrain(x, z), z, ry); for (let i = -L / 2; i <= L / 2; i += 2.5) T.addSolid(x + Math.cos(ry) * i, z - Math.sin(ry) * i, 3.2, 'building');
    }
    const r = makeRng(5), scatter = (n, a, b, ok = () => true) => { const g = T.grid, o = []; for (let i = 0; i < n * 40 && o.length < n; i++) { const x = g.x0 + 15 + r() * (g.nx * g.cell - 30), z = g.z0 + 15 + r() * (g.nz * g.cell - 30), d = T.distGrid(x, z); if (d < a || d > b || !ok(x, z) || T.treeHit(x, z, 1.6)) continue; o.push({ x, z, y: T.terrain(x, z), k: r(), rot: r() * 6.28 }); } return o; };
    if (c.river) { const { z, w, y } = c.river, s = new Soup(), k = C('#6fb0b8'), g = T.grid, m = (x) => z + Math.sin(x / 45) * 7; for (let x = g.x0; x < g.x0 + g.nx * g.cell; x += 6) { const a = [x, y, m(x) - w - 3], b = [x, y, m(x) + w + 3], e = [x + 6, y, m(x + 6) - w - 3], f = [x + 6, y, m(x + 6) + w + 3]; s.tri(a, b, e, k); s.tri(b, f, e, k); } const q = s.mesh(new THREE.MeshPhongMaterial({ vertexColors: true, flatShading: true, shininess: 80, side: THREE.DoubleSide })); q.receiveShadow = true; this.scene.add(q); }
    if (c.boulders) { const o = scatter(c.boulders, 6.5, 60); for (const b of o) if (b.k > .35) T.addSolid(b.x, b.z, .55 + b.k * .8, 'boulder'); this.inst(paint(new THREE.IcosahedronGeometry(1, 0).scale(1, .72, 1.15), '#ffffff'), this.propMat, o, (b, m, q) => { m.rotation.set(b.k, b.rot, b.k * .5); m.scale.setScalar(.4 + b.k * b.k * 1.5); q.copy(PAL.stone).multiplyScalar(.85 + b.k * .25); }); }
    if (c.orchard) { const o = []; for (const [x0, z0, w, d] of c.orchard) for (let x = x0; x < x0 + w; x += 3.2) for (let z = z0; z < z0 + d; z += 5) { const n = T.nearest(x, z); if (Math.abs(n.d) < T.width(n.s) + 5) continue; o.push({ x, z, y: T.terrain(x, z), k: r(), rot: r() * 6 }); T.addSolid(x, z, .4, 'apple tree'); } const ap = (x, y, z) => paint(new THREE.IcosahedronGeometry(.13, 0).translate(x, y, z), '#d8382c'); this.inst(mergeGeometries([paint(new THREE.CylinderGeometry(.08, .12, 1.3, 5).translate(0, .65, 0), '#6b4a35'), paint(new THREE.IcosahedronGeometry(1.05, 0).scale(1, 1.05, 1).translate(0, 1.9, 0), '#7da046'), ap(.8, 1.7, .5), ap(-.7, 2.1, .6), ap(.2, 1.5, -.9), ap(-.6, 1.6, -.6), ap(.6, 2.4, -.4)]), this.propMat, o, (b, m) => { m.rotation.y = b.rot; m.scale.setScalar(.9 + b.k * .3); }); }
    if (c.cows) { const o = scatter(c.cows, 7, 34); for (const b of o) T.addSolid(b.x, b.z, .9, 'cow'); this.inst(mergeGeometries([box(.7, .75, 1.6, 0, 1.05, 0, '#ffffff'), box(.4, .42, .55, 0, 1.35, 1.02, '#ffffff'), box(.3, .2, .14, 0, 1.24, 1.32, '#e9c4b0'), box(.72, .4, .5, 0, 1.25, -.35, '#efe8dc'), ...[[-.24, .6], [.24, .6], [-.24, -.6], [.24, -.6]].map(([x, z]) => box(.16, .7, .16, x, .35, z, '#e8e0d4'))]), this.propMat, o, (b, m, q) => { m.rotation.y = b.rot; m.scale.setScalar(.95 + b.k * .15); q.set(b.k < .5 ? '#8a6248' : b.k < .8 ? '#a58468' : '#efe9de'); }); }
    if (c.range) { const [x, z] = c.range; for (let i = 0; i < 9; i++) { const X = x + i * 2.4 - 10, q = T.nearest(X, z); if (Math.abs(q.d) < T.width(q.s) + 3) continue; put([box(1.7, .7, .15, 0, 1, 0, '#f6f1e4'), ...[-.6, -.3, 0, .3, .6].map((u) => box(.16, .16, .05, u, 1, -.09, '#263230')), box(.1, .7, .1, -.7, .35, 0, '#8c9296'), box(.1, .7, .1, .7, .35, 0, '#8c9296')], X, T.terrain(X, z), z); T.addSolid(X, z, .8, 'shooting target'); } } // biathlon targets
    if (c.lift) { // gondola line: pylons where there is room, cabins gliding along the cable
      const [[ax, az], [bx, bz]] = c.lift, len = Math.hypot(bx - ax, bz - az), yaw = Math.atan2(bx - ax, bz - az), n = Math.round(len / 48), tops = [];
      for (let i = 0; i <= n; i++) { for (const o of [0, 7, -7, 13, -13]) { const t = i / n + o / len, x = lerp(ax, bx, t), z = lerp(az, bz, t), q = T.nearest(x, z); if (Math.abs(q.d) < T.width(q.s) + 3) continue; const y = T.terrain(x, z); put([paint(new THREE.CylinderGeometry(.28, .45, 15, 6).translate(0, 7.2, 0), '#8c9296'), box(5.4, .35, .5, 0, 14.6, 0, '#6d7478')], x, y, z, yaw); T.addSolid(x, z, .8, 'lift pylon'); tops.push([x, y + 14.7, z]); break; } }
      const X = Math.cos(yaw) * 2.4, Z = -Math.sin(yaw) * 2.4, v = new THREE.Vector3(), F = new THREE.Vector3(0, 0, 1); for (const q of [-1, 1]) for (let i = 1; i < tops.length; i++) { const a = new THREE.Vector3(tops[i - 1][0] + X * q, tops[i - 1][1], tops[i - 1][2] + Z * q), b = new THREE.Vector3(tops[i][0] + X * q, tops[i][1], tops[i][2] + Z * q); v.copy(b).sub(a); const m = put([box(.07, .07, v.length(), 0, 0, 0, '#3a4144')], (a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2); m.quaternion.setFromUnitVectors(F, v.normalize()); m.castShadow = false; }
      const cabin = [box(1.5, 1.5, 2, 0, -2.6, 0, '#dc4a38'), box(1.54, .6, 2.04, 0, -2.4, 0, '#2f4a55'), box(.08, 1.9, .08, 0, -.95, 0, '#3a4144')];
      this.cabins = Array.from({ length: 10 }, (_, i) => ({ m: put(cabin.map((g) => g.clone()), 0, 0, 0, yaw), q: i % 2 ? 1 : -1, t: i / 10 })); this.cable = { tops, X, Z };
    }
  }
  _far() {
    const g = this.t.grid, low = g.H.reduce((a, b) => Math.min(a, b), 0), cx = g.x0 + g.nx * g.cell / 2, cz = g.z0 + g.nz * g.cell / 2, F = { h: [90, 150], r: [90, 90], c: '#ffffff', ...this.theme.far };
    const RX = Math.max(480, g.nx * g.cell / 2 + 110), RZ = Math.max(480, g.nz * g.cell / 2 + 110), n = Math.round(34 * (RX + RZ) / 960); // long courses push the mountains out, or their far end would run into one
    const hills = [], r = this.rng; for (let i = 0; i < n; i++) { const a = (i / n) * 6.283, d = r() * 160, h = F.h[0] + r() * F.h[1]; hills.push(paint(new THREE.ConeGeometry(F.r[0] + r() * F.r[1], h, 5).rotateY(r() * 6).translate(cx + Math.sin(a) * (RX + d), h / 2 - 30 + Math.min(0, low), cz + Math.cos(a) * (RZ + d)), F.c)); }
    this.hillMat = flat({ fog: false }); this.scene.add(new THREE.Mesh(mergeGeometries(hills), this.hillMat));
    const p = new THREE.Mesh(paint(new THREE.CircleGeometry(Math.max(RX, RZ) + 420, 24).rotateX(-Math.PI / 2).translate(cx, Math.min(-6, low - 1), cz), '#' + PAL.grass[0].clone().multiplyScalar(.93).getHexString()), this.groundMat); this.scene.add(p);
  }
  ring() { this.bellAt = this.fans.t.value; }
  update(time, race, wet) {
    { const u = time - this.bellAt; this.bell.rotation.x = u >= 0 && u < 3.2 ? Math.sin(u * Math.PI / .46) * .75 * (1 - u / 3.2) : 0; }
    this.deckFade.value.copy(this.fade.value); if (!race || this.t.deck(race.s) > .02) this.deckFade.value.z = 1e6; // see through a bridge only from underneath
    const mood = (m, hold) => m.k * clamp((time - m.t) / .15, 0, 1) * (1 - smooth((time - m.t - hold) / .7)); this.fans.mood.value.set(mood(this.gasp, 1.5), mood(this.wild, 2.6)); this.fans.t.value = time; if (race) this.fans.rider.value.set(race.x, race.y, race.z); else this.fans.rider.value.set(1e5, 0, 0);
    if (this.cabins) { const { tops, X, Z } = this.cable, n = tops.length - 1; for (const c of this.cabins) { let u = (c.t + time * .006) % 1; if (c.q < 0) u = 1 - u; const f = Math.min(u * n, n - 1e-4), i = Math.floor(f), k = f - i, a = tops[i], b = tops[i + 1]; c.m.position.set(lerp(a[0], b[0], k) + X * c.q, lerp(a[1], b[1], k), lerp(a[2], b[2], k) + Z * c.q); } }
    for (const { it, m, y } of this.items) { m.visible = !race || race.time - it.takenAt > 25; m.rotation.y = time * 1.8; m.position.y = y + Math.sin(time * 3 + it.s) * .06; }
    const g = (m, k, b) => m.color.setRGB(lerp(1, k, wet), lerp(1, k, wet), lerp(1, b, wet));
    g(this.trailMat, .6, .66); g(this.rootMat, .58, .7); g(this.rockMat, .72, .82); g(this.groundMat, .84, .88);
    this.puddleMat.opacity = smooth((wet - .25) / .6) * .75; this.puddles.visible = wet > .25;
  }
}
