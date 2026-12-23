import * as THREE from 'three';
import { hewn } from './stone.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { BANNER } from './courses.js';
import { clamp, lerp, noise, makeRng, smooth, RUT, RIBS } from './track.js';
import { earth, rough, plants, plain, round, AIR, AHEAD } from './surface.js';
import { packed } from './physics.js';
import { TREES, TUFT, FERN, BUSH } from './flora.js';

const C = (h) => new THREE.Color(h);
export const PAL = {
  grass: ['#93a95a', '#a9b45e', '#c6b765', '#7f9a55'].map(C), forest: C('#6d8450'), dirt: C('#c98f5a'), dirt2: C('#b47a49'), mud: C('#8a5f3d'),
  stone: C('#a39d97'), stone2: C('#8d8883'), wood: C('#c9a06a'), wood2: C('#b58a57'), root: C('#6b4630'), white: C('#f6f1e4'), red: C('#dc4a38'),
};
const BASE = Object.fromEntries(Object.entries(PAL).map(([k, v]) => [k, Array.isArray(v) ? v.map((c) => c.clone()) : v.clone()]));
/** Course colours were chosen for a drawing; real grass, soil and stone are darker and quieter */
const REAL = { grass: [.8, .56], forest: [.8, .5], dirt: [.62, .56], dirt2: [.62, .54], mud: [.5, .56], stone: [.7, .72], stone2: [.7, .7], wood: [.62, .72], wood2: [.62, .7], root: [.6, .8], white: [1, .93], red: [.95, .92] };
const natural = (k, c) => { const h = c.getHSL({}), [a, b] = REAL[k]; return c.setHSL(h.h, h.s * a, h.l * b); };
/** Recolour the shared palette for a venue */
function applyTheme(t) { for (const k in BASE) { const v = t[k]; Array.isArray(BASE[k]) ? BASE[k].forEach((c, i) => natural(k, PAL[k][i].copy(v ? C(v[i]) : c))) : natural(k, PAL[k].copy(v ? C(v) : BASE[k])); } }
/** one colour for the whole shape, keeping its rounded shading */
export function smoothPaint(geo, color) {
  const g = geo.index ? geo.toNonIndexed() : geo, n = g.attributes.position.count, a = new Float32Array(n * 3), c = C(color);
  for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3)); g.deleteAttribute('uv'); return g;
}
/** the same with every face flat. The facets are stored in the shape, so no graphics card has to work them out from neighbouring pixels */
export function paint(geo, color) { const g = smoothPaint(geo, color); g.computeVertexNormals(); return g; }
const box = (w, h, d, x, y, z, c) => paint(new THREE.BoxGeometry(w, h, d).translate(x, y, z), c);
class Soup { // coloured triangle soup; `kind` says what each piece is made of: grass, rock, planks, how worn
  constructor() { this.p = []; this.c = []; this.k = []; }
  tri(a, b, c, col, kind) { this.p.push(...a, ...b, ...c); for (let i = 0; i < 3; i++) { this.c.push(col.r, col.g, col.b); if (kind) this.k.push(...kind); } }
  geo() { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3)); if (this.k.length) g.setAttribute('kind', new THREE.Float32BufferAttribute(this.k, 4)); this.p = this.c = this.k = null; return g; }
  mesh(mat, limit) { const g = this.geo(); if (limit) round(g, limit); else g.computeVertexNormals(); return new THREE.Mesh(g, mat); }
}
const GRASS = [1, 0, 0, 0], ROCK = [0, 1, 0, 0], PLANK = [0, 0, 1, 0];
export function label(text, { bg = '#f6f1e4', fg = '#20302f', w = 256, h = 96, size = 46 } = {}) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d');
  x.fillStyle = bg; x.fillRect(0, 0, w, h); x.fillStyle = fg; x.textAlign = 'center'; x.textBaseline = 'middle';
  do { x.font = `600 ${size}px "Avenir Next", "Segoe UI", sans-serif`; size -= 2; } while (x.measureText(text).width > w * .88 && size > 10);
  x.fillText(text, w / 2, h / 2 + 2); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}

/** the sponsors: name, cloth, lettering, stripe */
export const ADS = [['LOAM XCO', '#2c5f9e', '#fff8ea', '#f0c14a'], ['BigMoss', '#f7f5ef', '#d9432e', '#2f62b0'], ['val di loam', '#1d3557', '#fff8ea', '#7fc4de'], ['vittorina', '#f7f5ef', '#22282b', '#d9432e'], ['SHIMMY', '#2a78c2', '#ffffff', '#ffffff'], ['KITTY', '#ef7d22', '#22282b', '#22282b'], ['SOCKS', '#c22c2c', '#ffffff', '#22282b'], ['skodder', '#1f5a46', '#e9f2e4', '#8bd06c']];

export class World {
  constructor(scene, track) {
    this.root = scene; this.scene = new THREE.Group(); scene.add(this.scene); this.t = track; this.rng = makeRng(42); this.theme = track.course.theme; applyTheme(this.theme);
    this.fade = { value: new THREE.Vector3(0, 0, -10) }; this.path = { value: Array.from({ length: AHEAD }, () => new THREE.Vector3(0, 0, 1)) }; this.open = { value: 0 };
    this.patches = []; this.small = []; this.casts = []; this.groundMat = earth({ dirt: PAL.dirt2, turf: PAL.grass[3] }); this.trailMat = this.groundMat; this.propMat = plain(); this.rockMat = rough('rock', { scale: .55, bump: 1.1, moss: .85 }); this.riddenMat = rough('rock', { scale: .8, bump: 1.4, moss: .12 }); this.barkMat = rough('bark', { scale: .8, bump: 1.2, moss: .5 }); this.leafMat = plants(this.fade, this.path, this.open); this.grassMat = plants();
    this.deckMat = plain({ side: THREE.DoubleSide }); this.fans = { rider: { value: new THREE.Vector3(1e5, 0, 0) }, t: { value: 0 }, mood: { value: new THREE.Vector2() } }; this.gasp = this.wild = { t: -99, k: 0 }; this.fanMat = this._cheering(plain(), false); this.armMat = this._cheering(plain(), true);
    this._terrain(); this._ribbon(); this._trees(); this._rocks(); this._litter(); this._roots(); this._puddles(); this._bridge(); this._flyover(); this._logs(); this._landmarks(); this._venue(); this._far();
  }
  dispose() { this.scene.removeFromParent(); this.scene.traverse((o) => { o.geometry?.dispose(); if (o.material) { o.material.map?.dispose(); o.material.dispose(); } }); }
  /** Spectators near the rider hop, and their arms (which hang from the shoulder) go up and wave */
  _cheering(m, arms) {
    const plainer = m.onBeforeCompile; m.onBeforeCompile = (s) => {
      plainer(s); s.uniforms.uRider = this.fans.rider; s.uniforms.uT = this.fans.t; s.uniforms.uMood = this.fans.mood;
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
  /** what the ears need to know about a spot: where the crowd is, a few of its people, and how closed in by trees it is */
  hear(x, z) {
    const o = (this.heard ||= { faces: [], mid: null, woods: .5, x: 1e9, z: 0 }); if (Math.hypot(x - o.x, z - o.z) < 3) return o; o.x = x; o.z = z; o.faces = []; let sx = 0, sz = 0, sw = 0, n = 0;
    for (const p of this.people) { const d = (p.x - x) ** 2 + (p.z - z) ** 2; if (d > 1600) continue; const k = 1 / (1 + d / 90); sx += p.x * k; sz += p.z * k; sw += k; if (o.faces.length < 24) o.faces.push(p); else if (this.rng() < .3) o.faces[Math.floor(this.rng() * 24)] = p; } o.mid = sw ? { x: sx / sw, z: sz / sw } : null;
    for (const t of this.t.trees) { const d = (t.x - x) ** 2 + (t.z - z) ** 2; if (d < 900) n += 1 / (1 + d / 200); } o.woods = Math.min(1, n / 14); return o;
  }
  grass(x, z, out) {
    const n = noise(x / 26, z / 26), m = noise(x / 7 + 50, z / 7), P = PAL.grass;
    out.copy(P[0]).lerp(n > 0 ? P[2] : P[3], Math.min(1, Math.abs(n) * 1.5)).lerp(P[1], .3 + m * .3);
    return out.lerp(PAL.forest, clamp(noise(x / 45 + 3, z / 45 + 7) * .9, 0, .6)).multiplyScalar(.97 + this.rng() * .06);
  }
  _terrain() {
    const g = this.t.grid, B = 34, col = new THREE.Color(), stone = PAL.stone, geos = [];
    for (let bj = 0; bj < g.nz - 1; bj += B) for (let bi = 0; bi < g.nx - 1; bi += B) {
      const s = new Soup();
      for (let j = bj; j < Math.min(bj + B, g.nz - 1); j++) for (let i = bi; i < Math.min(bi + B, g.nx - 1); i++) {
        const P = (a, b) => [g.x0 + a * g.cell, g.V[b * g.nx + a], g.z0 + b * g.cell], a = P(i, j), b = P(i + 1, j), c = P(i, j + 1), d = P(i + 1, j + 1);
        for (const [p, q, r] of [[a, c, b], [c, d, b]]) {
          this.grass((p[0] + q[0] + r[0]) / 3, (p[2] + q[2] + r[2]) / 3, col);
          const steep = (Math.max(p[1], q[1], r[1]) - Math.min(p[1], q[1], r[1])) / g.cell, bare = clamp((steep - .75) * 1.6, 0, 1); if (bare) col.lerp(stone, bare * .8); s.tri(p, q, r, col, [1 - bare, bare, 0, 0]);
        }
      }
      geos.push(s.geo());
    }
    round(geos, .2, ['color', 'kind']); for (const q of geos) { const m = new THREE.Mesh(q, this.groundMat); m.receiveShadow = true; this.scene.add(m); }
  }
  _ribbon() {
    const T = this.t, step = .5, rows = Math.floor(T.L / step), cols = []; for (let i = -6; i <= 6; i++) cols.push(['w', i / 6]);
    const sh = RIBS.slice(1); const all = [...sh.map((v) => ['s', -v]).reverse(), ...cols, ...sh.map((v) => ['s', v])];
    const row = (r) => {
      const s = r === rows ? 0 : r * step, W = T.width(s);
      const groove = Math.min(1, T.samp(T.rutM, s) * 4), [g1, g2] = T.rutLines(s), fit = groove && [-W, ...[-RUT.lip, -RUT.floor, 0, RUT.floor, RUT.lip].map((q) => g2 + q), (g1 + g2) / 2, ...[-RUT.lip, -RUT.floor, 0, RUT.floor, RUT.lip].map((q) => g1 + q), W]; // the mesh lines up with the walls of the ruts
      const sl = T.inFeature('slab', s), e0 = T.rim(s), cut = sl && [...Array.from({ length: 9 }, (_, i) => lerp(-W, e0, i / 8)), e0 + .12, e0 + .24, e0 + .36, W], rim = cut && (sl.safe > 0 ? cut : cut.map((q) => -q).reverse()); // and with the side of a boulder
      return { s, W, groove, v: all.map(([k, v], c) => { const d = k === 'w' && rim ? rim[c - 4] : k === 'w' ? lerp(v * W, fit ? fit[c - 4] : 0, groove) : Math.sign(v) * (W + Math.abs(v)), p = T.at(s, d), edge = Math.abs(v) === 4 && k === 's'; let y = k === 'w' ? T.surf(s, d) : T.heightAt(s, d, p.x, p.z); return { p: [p.x, edge ? y - .25 : y, p.z], d }; }) };
    };
    const col = new THREE.Color(), chunk = 90, strips = []; let prev = row(0);
    for (let r = 0; r < rows;) {
      const ground = new Soup(), deck = new Soup();
      for (let e = Math.min(rows, r + chunk); r < e; r++) {
        const high = T.deck(prev.s) > .2, next = row(r + 1), s = prev.s, skip = T.gone(s), W = prev.W, rock = T.samp(T.rockM, s), mud = T.samp(T.mudM, s), bob = T.inFeature('berms', s)?.bob, drop = T.inFeature('drop', s), jump = T.inFeature('jump', s) || T.inFeature('double', s), zone = T.zoneAt(s);
        for (let c = 0; c < all.length - 1; c++) {
          const a = prev.v[c], b = prev.v[c + 1], u = next.v[c], v = next.v[c + 1], d = (a.d + b.d) / 2, ad = Math.abs(d), tone = noise(s / 5 + 20, d * 1.3), x = (a.p[0] + v.p[0]) / 2, z = (a.p[2] + v.p[2]) / 2;
          if (skip) break;
          if (high && ad >= W) continue; // open sides: the bridge stands on posts
          const soup = high ? deck : ground; let kind = GRASS;
          for (let k = 0; k < 2; k++) {
            if (ad < W) {
              const wood = high || T.samp(T.bridgeM, s) > .4, ledge = T.inFeature('steps', s), steps = ledge && !ledge.loam, slab = drop && drop.h > 1.6;
              const line = packed(T, s, d), lawn = clamp((ad / W - .72) * 1.7, 0, .42) * (1 - mud) * (1 - rock); kind = [lawn, rock * .75, 0, line * (1 - mud)];
              if (wood || (drop && !slab)) { kind = PLANK; col.copy(Math.floor(s / .5) % 2 ? PAL.wood : PAL.wood2); }
              else if (slab || steps) kind = ROCK, col.copy(PAL.stone).lerp(PAL.stone2, .5 + tone * .5);
              else { col.copy(PAL.dirt).lerp(PAL.dirt2, .35 + tone * .45 + (jump ? .25 : 0)).lerp(PAL.mud, mud * .75).lerp(PAL.stone, rock * (.55 + tone * .3)); if (zone) col.lerp(PAL.white, .12); if (prev.groove) { const near = Math.min(...T.rutLines(s).map((q) => Math.abs(d - q))), m = T.samp(T.rutM, s); if (near < RUT.floor) col.lerp(PAL.mud, .85 * m).multiplyScalar(1 - .3 * m); else if (near < RUT.lip) col.lerp(PAL.mud, .55 * m).multiplyScalar(1 - .1 * m); } const lump = T.chop.find((q) => s > q.s0 && s < q.s1); if (lump) col.lerp(PAL.dirt2, .5).multiplyScalar(.78 + .36 * T.chopAt(s, d) / lump.h); const lip = jump && s - jump.s0 - jump.up; if (jump && lip > -.55 && lip <= 0) { col.lerp(PAL.white, .75); kind = PLANK; } col.multiplyScalar(1 - .3 * Math.abs(T.samp(T.berm, s)) * clamp(-d * Math.sign(T.samp(T.berm, s)) / W, 0, 1)); }
              if (!wood && T.paved.some(([a, b]) => s >= a && s <= b)) { col.set('#6f7274').multiplyScalar(.95 + tone * .04); kind = PLANK; }
              if (bob) { const u = Math.abs(d) / W, bk = T.samp(T.berm, s); if (bk && -d * Math.sign(bk) > W * .25 || u > .8) { col.set(Math.floor(s / 3) % 2 ? '#c9ced1' : '#b9c1c5'); kind = PLANK; } } // concrete walls, like the sliding track
              const rock2 = T.inFeature('slab', s); if (rock2 && d * rock2.safe < T.rim(s) + .3 && s > rock2.s0 + 2 + 2.5 * noise(d * .9, 3)) { kind = ROCK; const lay = noise(s * .45 + d * .3, d * .5 + 8), side = d * rock2.safe > T.rim(s); col.copy(PAL.stone).lerp(PAL.stone2, clamp(.5 + lay * .9, 0, 1)).multiplyScalar((side ? .78 : 1) * (.93 + .1 * noise(s * 1.7 + k * 3, d * 2.1))); if (!side && noise(s * .5 + 20, d * .8) > .42) col.lerp(PAL.grass[1], .35); } // weathered in bands, with moss in the hollows
              if (jump && jump.wide) { const q = s - jump.s0 - jump.up; if (q > -.6 && q <= 0) { col.copy(PAL.red); kind = PLANK; } else if (q > 0 && q < jump.top) kind = ROCK, col.copy(PAL.stone).lerp(PAL.stone2, clamp(.5 + noise(s * .9, d * 1.4) * .8, 0, 1)).multiplyScalar(1 - .5 * Math.sin(q / jump.top * Math.PI)); } // a red lip, then a dark rocky trench
              if (drop && s > drop.s1 - .55) kind = PLANK, col.copy(d * drop.safe > (T.fast ? 1.2 : .5) ? PAL.grass[1] : PAL.red); // red lip: sheer, green lip: roll-down
            } else { this.grass(x, z, col); const near = clamp((ad - W) / 1.1, 0, 1), cutting = clamp(Math.abs(a.p[1] - b.p[1]) / (Math.abs(a.d - b.d) || 1) - .75, 0, .9); kind = [lerp(.55, 1, near) * (1 - cutting * .8), 0, 0, 0]; }
            k ? soup.tri(u.p, v.p, b.p, col, kind) : soup.tri(a.p, u.p, b.p, col, kind);
          }
        }
        prev = next;
      }
      for (const soup of [ground, deck]) if (soup.p.length && (soup !== deck || T.flyovers.some((f) => [f.s0, f.s1].some((q) => { const k = T.wrap(q) / step; return k > r - chunk - 2 && k < r + 2; })))) strips.push(soup.geo());
    }
    round(strips, .55, ['color', 'kind']); for (const g of strips) { const m = new THREE.Mesh(g, this.trailMat); m.receiveShadow = m.castShadow = true; this.scene.add(m); }
  }
  /** Many copies of one shape. They become ordinary geometry with the colours in it, like the ground: copies that get their colour separately turned black on some computers. */
  inst(geo, mat, list, set, { cast = true, receive = false, reach = 0 } = {}) { // reach: too small to see from further away than this
    const groups = new Map(); list.forEach((o) => { const k = Math.floor(o.x / 85) + ',' + Math.floor(o.z / 85); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(o); }); // split so that groups off screen cost nothing
    for (const g of groups.values()) { const m = this._bake([{ geo, list: g, set }], mat, cast, receive); this.scene.add(m); if (reach) this.small.push({ m, c: m.geometry.boundingSphere, reach }); if (cast && mat !== this.barkMat) this.casts.push({ m, c: m.geometry.boundingSphere, reach: mat === this.rockMat || mat === this.riddenMat ? 42 : 60 }); }
  }
  _bake(parts, mat, cast, receive) {
    const o3 = new THREE.Object3D(), col = new THREE.Color(), moving = mat === this.fanMat || mat === this.armMat, nm = new THREE.Matrix3(), I0 = parts[0].geo.index, leaf = mat === this.leafMat || mat === this.grassMat;
    const all = parts.reduce((a, o) => a + o.list.length * o.geo.attributes.position.count, 0), p = new Float32Array(all * 3), q = new Int8Array(all * 4), c = new Uint16Array(q.length), t = leaf && new Uint16Array(all * 2), f = moving && new Float32Array(q.length), idx = I0 && new Uint32Array(parts.reduce((a, o) => a + o.list.length * o.geo.index.count, 0)); let j = 0, h = 0, w2 = 0, at = 0, ii = 0; // small numbers: a forest is millions of corners
    for (const { geo, list, set } of parts) { const { position: P, normal: N, color: K, uv: U, sway: W } = geo.attributes, n = P.count, I = geo.index; for (const o of list) { o3.position.set(o.x, o.y ?? 0, o.z); o3.rotation.set(0, 0, 0); o3.scale.set(1, 1, 1); col.set('#ffffff'); set(o, o3, col); o3.updateMatrix(); const e = o3.matrix.elements, a = nm.getNormalMatrix(o3.matrix).elements;
      if (I) { for (let i = 0; i < I.count; i++) idx[ii++] = I.array[i] + at; at += n; }
      for (let i = 0; i < n; i++, j += 3, h += 4) {
        if (f) { f[h] = o3.position.x; f[h + 1] = o3.position.y + 1.34 * o3.scale.y; f[h + 2] = o3.position.z; f[h + 3] = o3.rotation.y; } // whose shoulders these are, and which way they face
        const x = P.getX(i), y = P.getY(i), z = P.getZ(i), u = N.getX(i), v = N.getY(i), w = N.getZ(i); for (let k = 0; k < 3; k++) p[j + k] = e[k] * x + e[4 + k] * y + e[8 + k] * z + e[12 + k];
        const nx = a[0] * u + a[3] * v + a[6] * w, ny = a[1] * u + a[4] * v + a[7] * w, nz = a[2] * u + a[5] * v + a[8] * w, l = 127 / (Math.hypot(nx, ny, nz) || 1); q[h] = Math.round(nx * l); q[h + 1] = Math.round(ny * l); q[h + 2] = Math.round(nz * l); if (leaf) { q[h + 3] = Math.min(127, W.getX(i) * o3.scale.y * 127); t[w2++] = U.getX(i) * 65535; t[w2++] = U.getY(i) * 65535; }
        c[h] = Math.min(1, K.getX(i) * col.r) * 65535; c[h + 1] = Math.min(1, K.getY(i) * col.g) * 65535; c[h + 2] = Math.min(1, K.getZ(i) * col.b) * 65535;
      } } }
    const b = new THREE.BufferGeometry(), four = new THREE.InterleavedBuffer(q, 4); b.setAttribute('position', new THREE.BufferAttribute(p, 3)); b.setAttribute('normal', new THREE.InterleavedBufferAttribute(four, 3, 0, true)); b.setAttribute('color', new THREE.InterleavedBufferAttribute(new THREE.InterleavedBuffer(c, 4), 3, 0, true)); if (leaf) { b.setAttribute('sway', new THREE.InterleavedBufferAttribute(four, 1, 3, true)); b.setAttribute('uv', new THREE.BufferAttribute(t, 2, true)); } if (f) b.setAttribute('fan', new THREE.BufferAttribute(f, 4)); if (idx) b.setIndex(new THREE.BufferAttribute(idx, 1)); // three numbers and a spare
    const m = new THREE.Mesh(b, mat); m.castShadow = cast; m.receiveShadow = receive; b.computeBoundingSphere(); return m;
  }
  /** Things only worth drawing up close. They are made when the camera comes near and thrown away again behind it; `far` meshes stand in meanwhile. */
  patch(tile, reach, layers, far = [], gone = 1e9) { // gone: past this, nothing at all
    const at = new Map(), cell = (o) => { const i = Math.floor(o.x / tile), k = Math.floor(o.z / tile), key = i + ',' + k; if (!at.has(key)) at.set(key, { x: (i + .5) * tile, z: (k + .5) * tile, reach, gone, make: [], far: [], live: null }); return at.get(key); };
    const join = (layers, put) => { const by = new Map(); for (const l of layers) for (const o of l.list) { const c = cell(o), key = l.mat.uuid; let m = by.get(c); if (!m) by.set(c, (m = new Map())); let e = m.get(key); if (!e) m.set(key, (e = { mat: l.mat, cast: l.cast, parts: new Map() })); let q = e.parts.get(l); if (!q) e.parts.set(l, (q = { geo: l.geo, set: l.set, list: [] })); q.list.push(o); } for (const [c, m] of by) for (const e of m.values()) put(c, e); };
    join(layers, (c, e) => c.make.push(() => this._bake([...e.parts.values()], e.mat, !!e.cast, true)));
    join(far, (c, e) => { const m = this._bake([...e.parts.values()], e.mat, false, false); this.scene.add(m); c.far.push(m); }); this.patches.push(...at.values());
  }
  /** bring in what is near the camera, a little per frame, so the game never stops to do it */
  stream(x, z, all) {
    for (const o of this.small) o.m.visible = Math.hypot(o.c.center.x - x, o.c.center.z - z) < o.c.radius + o.reach * (this.near || 1);
    for (const o of this.casts) o.m.castShadow = Math.hypot(o.c.center.x - x, o.c.center.z - z) < o.c.radius + o.reach; // a stone's shadow is lost in the haze long before the stone is
    let left = all ? 1e9 : 2; for (const c of this.patches) c.d = Math.hypot(c.x - x, c.z - z) - c.reach * (this.near || 1); const want = this.patches.filter((c) => !c.live && c.d < 0).sort((a, b) => a.d - b.d);
    for (const c of want) { if (left-- <= 0) break; c.live = c.make.map((f) => { const m = f(); this.scene.add(m); return m; }); for (const m of c.far) m.visible = false; }
    for (const c of this.patches) if (c.gone < 1e9 && !c.live) { const on = c.d + c.reach < c.gone; for (const m of c.far) m.visible = on; }
    for (const c of this.patches) if (c.live && c.d > 18) { for (const m of c.live) { this.scene.remove(m); m.geometry.dispose(); } c.live = null; for (const m of c.far) m.visible = true; }
  }
  _trees() {
    const up = this.t.trees, green = ['#4b6b38', '#56743e', '#627a42', '#426137'].map(C), autumn = (this.theme.leaves || ['#e39038', '#efb648', '#d65f38', '#a9b14c', '#e7a33e', '#c44b36']).map((h) => { const c = C(h), q = c.getHSL({}); return c.setHSL(q.h, q.s * .82, q.l * .82); });
    const stand = (o, m) => { m.position.y -= .15; m.rotation.y = o.rot; m.scale.setScalar(o.h * (.82 + o.tint * .3)); }, set = (pal) => (o, m, c) => { stand(o, m); c.copy(pal[Math.floor(o.tint * pal.length)]).multiplyScalar(1.15 + .35 * ((o.tint * 17) % 1)); }, near = [], far = [];
    for (const [kind, q] of Object.entries(TREES)) { const list = up.filter((t) => t.kind === kind), pal = kind === 'leaf' ? autumn : green; q.near.forEach((geo, i) => near.push({ geo, mat: this.leafMat, list: list.filter((t) => Math.floor(t.rot * 50) % q.near.length === i), set: set(pal), cast: true })); far.push({ geo: q.far, mat: this.leafMat, list, set: set(pal) }); this.inst(q.stem, this.barkMat, list, (o, m, c) => { stand(o, m); c.set(q.bark).multiplyScalar(.75 + .4 * ((o.tint * 7) % 1)); }, { receive: true }); }
    this.patch(48, 66, near, far);
    // undergrowth: thick beside the trail, thinner further out
    const T = this.t, r = this.rng, tufts = [], bush = [], c0 = new THREE.Color(), N = Math.round(T.L * 46);
    for (let i = 0; i < N; i++) { const s = r() * T.L, d = (r() < .5 ? -1 : 1) * (T.width(s) + .18 + r() ** 1.8 * 15), big = r() < .012, p = T.at(s, d); if (T.deck(s) > .05 || T.samp(T.bridgeM, s) > .1 || T.gone(s) || T.gone(s + 1.5) || T.gone(s - 1.5) || T.zoneAt(s) || Math.abs(T.surf(s + .5, 0) - T.surf(s - .5, 0)) > .6) continue; const q = i % 3 && T.distGrid(p.x, p.z) > Math.abs(d) - .8 ? { s, d } : T.nearest(p.x, p.z); if (Math.abs(q.d) < T.width(q.s) + .12 || !T.free(p.x, p.z, q.s, .12)) continue; (big && Math.abs(q.d) > T.width(q.s) + 1.6 ? bush : tufts).push({ x: p.x, z: p.z, y: T.drawn(p.x, p.z, q), k: r(), rot: r() * 6, col: this.grass(p.x, p.z, c0).getHex(), close: Math.abs(q.d) - T.width(q.s) }); }
    this.patch(24, 46, [{ geo: TUFT, mat: this.grassMat, list: tufts, set: (o, m, c) => { m.rotation.y = o.rot; const k = (.5 + o.k * .75) * (o.close < .7 ? .6 : 1); m.scale.set(.8 + o.k * .5, k, .8 + o.k * .5); c.setHex(o.col).multiplyScalar(2 + o.k * .8); if (o.k > .82) c.lerp(PAL.dirt, .55).multiplyScalar(1.35); } }, { geo: BUSH, mat: this.grassMat, list: bush, cast: true, set: (o, m, c) => { m.rotation.y = o.rot; m.scale.setScalar(.6 + o.k * .8); c.set(['#5f7a3c', '#6f7f3a', '#8f7436', '#8a4a2e'][Math.floor(o.k * 4)]).multiplyScalar(1.3); } }]);
  }
  /** Small things close to the trail: ferns, flowers, mushrooms, fallen twigs, and loose stones on the riding line. Only for looks. */
  _litter() {
    const T = this.t, r = makeRng(77), spots = (n, lo, hi, keep = () => true) => { const o = []; for (let i = 0; i < n; i++) { const s = r() * T.L, W = T.width(s), d = (r() < .5 ? -1 : 1) * (W * lo + hi * r() ** 1.6), woods = T.forest.some(([a, b]) => s > a && s < b); if (T.samp(T.bridgeM, s) > .1 || T.deck(s) > .05 || T.zoneAt(s) || !keep(s, woods)) continue; const p = T.at(s, d), inside = Math.abs(d) < W; if (!inside && !T.free(p.x, p.z, s, .2)) continue; const q = inside || T.distGrid(p.x, p.z) > Math.abs(d) - .8 ? { s, d } : T.nearest(p.x, p.z); if (!inside && Math.abs(q.d) < T.width(q.s)) continue; o.push({ x: p.x, z: p.z, y: inside ? T.surf(s, d) : T.drawn(p.x, p.z, q), k: r(), rot: r() * 6.28 }); } return o; };
    const dull = (o, m, c) => { m.rotation.set(o.rot, o.rot * 2, 0); m.scale.setScalar(.35 + o.k * o.k * 1.1); c.copy(PAL.stone).lerp(o.k > .5 ? PAL.dirt2 : PAL.stone2, .4); }, stand = (lo, hi) => (o, m) => { m.rotation.y = o.rot; m.scale.setScalar(lerp(lo, hi, o.k)); };
    this.inst(hewn(71, { sides: 5, fine: .5 }).scale(.05, .045, .06), this.rockMat, [...spots(3600, 0, 1.7, (s) => !T.paved.some(([a, b]) => s > a && s < b)), ...spots(1500, 1, .9)], dull, { cast: false, receive: true, reach: 30 });
    this.patch(36, 46, [{ geo: FERN, mat: this.grassMat, list: spots(1500, 1.25, 7, (s, w) => w || r() < .2), set: (o, m, c) => { m.rotation.y = o.rot; m.scale.setScalar(.6 + o.k * .8); c.set(o.k > .85 ? '#9a8142' : '#5d7d38').multiplyScalar(1.35); } }]);
    const flower = mergeGeometries([box(.015, .3, .015, 0, .15, 0, '#6f9150'), paint(new THREE.ConeGeometry(.055, .05, 5).rotateX(Math.PI).translate(0, .32, 0), '#ffffff'), box(.03, .03, .03, 0, .345, 0, '#efb648'), box(.015, .2, .015, .09, .1, .05, '#6f9150'), paint(new THREE.ConeGeometry(.045, .04, 5).rotateX(Math.PI).translate(.09, .22, .05), '#ffffff')]);
    this.inst(flower, this.propMat, spots(900, 1.2, 8, (s, w) => !w), (o, m, c) => { m.rotation.y = o.rot; m.scale.setScalar(.5 + o.k * .5); c.set(['#fff8ea', '#f3d35b', '#b99ad6', '#ee8f7c'][Math.floor(o.k * 4)]); }, { cast: false, reach: 34 });
    const shroom = (x, z, h) => [paint(new THREE.CylinderGeometry(.018, .026, h, 5).translate(x, h / 2, z), '#f1e8d6'), paint(new THREE.ConeGeometry(.07, .06, 7).translate(x, h + .015, z), '#c4573c')]; this.inst(mergeGeometries([...shroom(0, 0, .13), ...shroom(.1, .05, .09), ...shroom(-.05, .09, .07)]), this.propMat, spots(260, 1.25, 3, (s, w) => w), stand(.5, 1), { cast: false, reach: 34 });
    const twig = mergeGeometries([paint(new THREE.CylinderGeometry(.012, .022, .9, 4).rotateZ(Math.PI / 2), '#7a5b43'), paint(new THREE.CylinderGeometry(.007, .013, .34, 4).rotateZ(1).translate(.2, 0, .1).rotateY(.5), '#7a5b43')]); this.inst(twig, this.propMat, spots(520, .9, 3, (s, w) => w || r() < .3), (o, m) => { m.position.y += .02; m.rotation.y = o.rot; m.scale.setScalar(.5 + o.k * .8); }, { cast: false, reach: 34 });
  }
  _rocks() {
    const T = this.t, r = this.rng, stones = this.stones = [[2, 6], [11, 5], [23, 7], [37, 5]].map(([q, sides]) => hewn(q, { wild: true, sides, fine: 4 })), solid = [[3, 6], [14, 5], [29, 7], [41, 4], [58, 6], [67, 5]].map(([q, sides]) => hewn(q, { sides })); // rocks on the trail keep strictly inside the dome the physics uses
    const tint = (c, k) => c.copy(PAL.stone).lerp(PAL.stone2, k).multiplyScalar(1.05);
    solid.forEach((geo, n) => this.inst(geo, this.riddenMat, T.rocks.filter((o, i) => !o.sharp && i % solid.length === n).map((o) => ({ ...o, y: T.rockY(o) })), (o, m, c) => { m.rotation.set(0, o.rot * 2, 0); m.scale.set(o.r, o.h, o.r); tint(c, (o.rot * 3) % 1); }, { receive: true }));
    // sharp ones: split slate, dark with pale broken edges. Every corner lies on the cone the physics uses.
    const shard = (seed) => { const S = new Soup(), tone = (k) => new THREE.Color('#5f605f').lerp(new THREE.Color('#b4b2ab'), k), mud = PAL.dirt2.clone().multiplyScalar(.7);
      const blade = (cx, cz, q, top, sides, turn, lean) => { // a split block: a few flat faces, broken off in steps along the grain, never outside the cone it stands in
        const A = sides * 3, H = 9, P = (i, j) => { const h = j / H, a = turn + i / A * 6.2832, face = ((i / 3) % 1 - .5) / sides * 6.2832, flat = Math.cos(Math.PI / sides) / Math.cos(face), bed = Math.floor(h * 5 + Math.cos(a - lean) * 1.3 + noise(Math.floor(i % A / 3) * 2.1, seed) * 1.2), chip = 1 - .24 * Math.abs(noise(bed * 3.7 + Math.floor((i % A) / 3) * 1.9, seed + 3)) - .07 * Math.abs(noise((i % A) * 2.9, bed + seed)), r = q * (1 - h) * flat * chip * (.72 + .28 / (.4 + h)) ** .0; return [cx + Math.cos(a) * r, h * top - (j ? 0 : .5), cz + Math.sin(a) * r]; };
        for (let j = 0; j < H; j++) for (let i = 0; i < A; i++) { const a = P(i, j), b = P(i + 1, j), c = P(i + 1, j + 1), d = P(i, j + 1), f = Math.floor(i / 3), fresh = noise(f * 4.1 + Math.floor(j / 2) * 2.7, seed + 9) > .25, col = tone(clamp((fresh ? .62 : .2) + .22 * noise(i * 1.7, j * 1.3 + seed) + .2 * j / H, 0, 1)).lerp(mud, clamp(.75 - j * .32, 0, 1)); S.tri(a, d, b, col); if (j < H - 1) S.tri(b, d, c, col); } };
      blade(0, 0, .68, 1, 5, seed, seed); blade(.4, .08, .46, .58, 4, seed + 1, seed); blade(-.22, -.4, .44, .52, 4, seed + 2, seed); blade(-.28, .32, .42, .46, 3, seed + 4, seed); blade(.12, .5, .32, .3, 4, seed + 5, seed); return S.mesh(this.rockMat, .96).geometry; };
    [3, 8, 14, 21].map(shard).forEach((geo, n) => this.inst(geo, this.riddenMat, T.rocks.filter((o, i) => o.sharp && i % 4 === n).map((o) => ({ ...o, y: T.rockY(o) })), (o, m, c) => { m.rotation.set(0, o.rot, 0); m.scale.set(o.r, o.h, o.r); c.setScalar(1); }, { receive: true }));
    stones.forEach((geo, n) => this.inst(geo, this.rockMat, T.bigs.filter((_, i) => i % stones.length === n), (o, m, c) => { m.position.y += o.h * .25; m.rotation.set(0, o.rot, 0); m.scale.set(o.r, o.h, o.r); tint(c, o.rot % 1); }, { receive: true })); // standing in the trail or beside a boulder you ride over
    const deco = []; for (let i = 0; i < 420; i++) { const s = r() * T.L, rk = T.samp(T.rockM, s), d = (r() < .5 ? -1 : 1) * (T.width(s) + 1.7 + r() * (rk > .3 ? 5 : 22)), p = T.at(s, d), q = T.nearest(p.x, p.z); if (Math.abs(q.d) < T.width(q.s) + 1.5 || T.zoneAt(q.s) || (rk < .3 && r() < .5)) continue; const o = { x: p.x, z: p.z, y: T.ground(p.x, p.z, q.s), k: r() * (T.nearest(p.x, p.z).s < 60 ? .5 : 1), rot: r() * 6 }; deco.push(o); const size = .3 + o.k * o.k * 1.1; if (size > .5) T.addSolid(o.x, o.z, size + .2, 'boulder'); }
    stones.forEach((geo, n) => this.inst(geo, this.rockMat, deco.filter((_, i) => i % stones.length === n), (o, m, c) => { m.rotation.set((o.rot % .4) - .2, o.rot, 0); const q = .3 + o.k * o.k * 1.1; m.scale.set(q, q * .8, q * 1.15); tint(c, o.k); }, { receive: true }));
  }
  /** Each root is one bent, knuckled limb: worn pale on top where tyres polish it, dark at the sides, with side shoots, and its ends diving into the soil. */
  _roots() {
    const T = this.t, rnd = makeRng(61), soups = new Map(), v = new THREE.Vector3(), side = new THREE.Vector3(), up = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0), col = new THREE.Color(), soil = PAL.mud.clone().multiplyScalar(.72), bark = PAL.root.clone().lerp(PAL.dirt2, .35).multiplyScalar(.85), worn = PAL.root.clone().lerp(PAL.dirt, .72); this.rootMat = rough('bark', { scale: 1.6, bump: .8 });
    const on = (s, d, lift) => { s = T.wrap(s); const p = T.at(s, d); return new THREE.Vector3(p.x, (Math.abs(d) <= T.width(s) ? T.surf(s, d) : T.heightAt(s, d, p.x, p.z)) + lift, p.z); };
    /** sweep a lumpy tube along pts; rad(t) is its thickness at t = 0..1 */
    const limb = (soup, pts, rad, pale, seed, skirt) => {
      const K = 12, rings = pts.map((p, i) => {
        v.copy(pts[Math.min(i + 1, pts.length - 1)]).sub(pts[Math.max(i - 1, 0)]).normalize(); side.crossVectors(Y, v).normalize(); up.crossVectors(v, side); const R = rad(i / (pts.length - 1)) * (1 + .1 * noise(i * .7 + seed, seed) + .16 * Math.max(0, noise(i * .37 + seed, seed + 3)));
        return { R, l: [p.x + side.x * R * 2.1, p.y - R * .28, p.z + side.z * R * 2.1], r: [p.x - side.x * R * 2.1, p.y - R * .28, p.z - side.z * R * 2.1], c: [p.x, p.y + R * .25, p.z], v: Array.from({ length: K }, (_, k) => { const a = k / K * Math.PI * 2 + .22, q = R * (.94 + .07 * (k % 2 ? 1 : -1) + .09 * noise(k * 1.7 + seed, i * .6)), x = Math.sin(a) * q * (1.1 + .14 * noise(i * .5, seed + 5)), y = Math.cos(a) * q * .92; return [p.x + side.x * x + up.x * y, p.y + side.y * x + up.y * y, p.z + side.z * x + up.z * y]; }) };
      });
      for (let i = 0; i < rings.length - 1; i++) { const A = rings[i], B = rings[i + 1], ring = .9 + .2 * noise(i * 1.3, seed + 7);
        if (skirt) for (const [a, b, f] of [[A.l, B.l, 1], [A.r, B.r, 0]]) { col.copy(soil).multiplyScalar(ring); f ? (soup.tri(a, B.c, A.c, col), soup.tri(a, b, B.c, col)) : (soup.tri(a, A.c, B.c, col), soup.tri(a, B.c, b, col)); } // soil banked up against it
        for (let k = 0; k < K; k++) { const n = (k + 1) % K, top = Math.max(0, Math.cos((k + .5) / K * Math.PI * 2 + .22)); col.copy(bark).lerp(worn, top * (pale ? 1 : .72)).multiplyScalar(ring * (.9 + rnd() * .16) * (.86 + .2 * Math.abs(noise(k * 2.3 + seed, i * .35)))); soup.tri(A.v[k], B.v[k], B.v[n], col); soup.tri(A.v[k], B.v[n], A.v[n], col); } }
    };
    const grow = (o, pale, hairs = 2) => {
      const s0 = o.s, r = o.r, [a, b] = T.rootRun(o), at = (q) => T.rootAt(o, q), key = Math.floor(s0 / 26); if (!soups.has(key)) soups.set(key, new Soup()); const soup = soups.get(key), n = Math.max(8, Math.round((b - a) / .15)), seed = rnd() * 90;
      const pts = Array.from({ length: n + 1 }, (_, i) => { const t = i / n, [s, d] = at(a + (b - a) * t); const w = o.path ? 0 : Math.sin(Math.PI * t) * .02; return on(s + noise(i * .42 + seed, 2) * w, d + noise(i * .42 + seed, 8) * w, T.rootLie(o, t, b - a).y); }); limb(soup, pts, (t) => T.rootLie(o, t, b - a).rad, pale, seed, hairs > 0);
      for (let m = hairs && hairs + Math.floor(rnd() * 3); m > 0; m--) { // fine feeder roots, wandering over the soil and into it
        const q = a + (b - a) * (.12 + rnd() * .76), [s, d] = at(q), w = .007 + rnd() * .008, len = .5 + rnd() * 1.1; let g = rnd() * 6.283, x = 0, y = 0; const line = []; for (let i = 0; i < 9; i++) { line.push(on(s + x, d + y, -w * .3 - (i > 6 ? (i - 6) * w : 0))); g += (rnd() - .5) * 1.1; x += Math.cos(g) * len / 8; y += Math.sin(g) * len / 8; } limb(soup, line, (t) => w * (1.1 - .75 * t), false, seed + m * 5, false);
      }
    };
    for (const o of T.offRoots) grow(o, false); for (const o of T.roots) grow(o, false); for (const o of T.rails) grow(o, !o.branch); for (const o of T.shoots) grow(o, false, 0);
    for (const q of soups.values()) { const m = q.mesh(this.rootMat, .35); m.castShadow = m.receiveShadow = true; this.scene.add(m); m.geometry.computeBoundingSphere(); const c = m.geometry.boundingSphere; this.small.push({ m, c, reach: 95 }); this.casts.push({ m, c, reach: 42 }); }
  }
  strip(soup, s0, s1, dAt, w, y, col, step = 1) {
    const T = this.t, P = (s, d) => { const p = T.at(s, d); return [p.x, T.surf(s, d, false) + y, p.z]; };
    for (let s = s0; s < s1; s += step) { const e = Math.min(s + step, s1), d0 = dAt(s), d1 = dAt(e), a = P(s, d0 - w), b = P(s, d0 + w), c = P(e, d1 - w), d = P(e, d1 + w); soup.tri(a, c, b, col); soup.tri(c, d, b, col); }
  }
  _puddles() {
    const T = this.t, s = new Soup(), w = C('#ffffff');
    this.puddleMat = new THREE.MeshStandardMaterial({ color: '#7d7a72', roughness: .05, metalness: .8, transparent: true, opacity: 0, depthWrite: false });
    for (const { s: S, d: D, r: R, n } of T.puddles) {
      const W = T.width(S);
      const P = (a) => { const q = R * (.8 + .16 * Math.sin(a * 3 + n) + .1 * Math.sin(a * 5 + n * 2)), ss = S + Math.cos(a) * q * 1.4, d = clamp(D + Math.sin(a) * q, -W, W), p = T.at(ss, d); return [p.x, T.surf(ss, d) + .03, p.z]; }, p = T.at(S, D), c = [p.x, T.surf(S, D) + .03, p.z];
      for (let i = 0; i < 30; i++) s.tri(c, P((i / 30) * 6.283), P(((i + 1) / 30) * 6.283), w);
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
    const w = new THREE.Mesh(paint(new THREE.CircleGeometry(1, 14).rotateX(-Math.PI / 2).scale(16, 1, (f.s1 - f.s0) * .36), '#5fa3b4'), new THREE.MeshStandardMaterial({ color: '#3c5250', roughness: .07, metalness: .6, transparent: true, opacity: .88 })); w.position.set(p.x, y - 1.35, p.z); w.rotation.y = p.th; w.receiveShadow = true; this.scene.add(w);
    for (let s = f.s0; s <= f.s1; s += 2.4) for (const q of [-1, 1]) { const a = T.at(s, q * (T.width(s) - .05)); geos.push(box(.14, 2.2, .14, a.x, T.surf(s, 0) - 1.12, a.z, '#8d6b4a')); }
    const m = new THREE.Mesh(mergeGeometries(geos), this.propMat); m.castShadow = true; this.scene.add(m);
  }
  /** fallen trunks and stumps in the woods */
  _logs() {
    const T = this.t, r = this.rng, logs = []; for (const [a, b] of T.forest) for (let s = a; s < b; s += 7 + r() * 9) { const d = (r() < .5 ? -1 : 1) * (T.width(s) + 2.3 + r() * 4), q = T.at(s, d), n = T.nearest(q.x, q.z); if (Math.abs(n.d) < T.width(n.s) + 2) continue; logs.push({ x: q.x, z: q.z, y: T.ground(q.x, q.z, n.s) + .2, rot: q.th + (r() - .5), k: r() }); T.addSolid(q.x, q.z, .55, 'log'); }
    this.inst(mergeGeometries([smoothPaint(new THREE.CylinderGeometry(.24, .28, 3, 14).rotateX(Math.PI / 2), '#5e4a3c'), paint(new THREE.CylinderGeometry(.2, .2, 3.02, 14).rotateX(Math.PI / 2), '#d9b98a'), box(.1, .5, .1, .1, .3, .6, '#7a5540')]), this.barkMat, logs, (o, m) => { m.rotation.y = o.rot; m.scale.setScalar(.8 + o.k * .5); });
  }
  /** The start gate: four lanes that drop flat together when the race begins */
  _gate(add, bars4) {
    const T = this.t, W = T.width(0), frame = [], S = -1.05; if (bars4) for (const x of [-2.6, -1.3, 0, 1.3, 2.6]) frame.push(box(.09, 1.25, .09, x, .62, 0, '#f6f1e4')); for (const q of [-1, 1]) frame.push(box(.3, 3.4, .3, q * (W + .5), 1.7, 0, '#3c7f8c')); frame.push(box(W * 2 + 1.3, .7, .3, 0, 3.6, 0, '#3c7f8c'));
    const f = add(frame, S, 0), m = new THREE.Mesh(new THREE.PlaneGeometry(3.6, .62), new THREE.MeshStandardMaterial({ map: label(bars4 ? '4-cross' : 'downhill', { bg: '#3c7f8c', fg: '#fff8ea' }), side: THREE.DoubleSide })); m.position.set(0, 3.6, -.17); m.rotation.y = Math.PI; f.add(m); if (!bars4) return;
    const bars = []; for (const x of [-1.95, -.65, .65, 1.95]) { bars.push(box(1.12, .07, .05, x, .78, 0, '#dc4a38'), box(1.12, .07, .05, x, .1, 0, '#dc4a38')); for (let i = -3; i <= 3; i++) bars.push(box(.05, .7, .04, x + i * .17, .44, 0, '#f6f1e4')); }
    this.gate = new THREE.Mesh(mergeGeometries(bars), this.propMat); this.gate.position.set(0, .03, .06); this.gate.castShadow = true; f.add(this.gate);
  }
  /** 0 = up, 1 = down; it falls in a fifth of a second */
  openGate(k, dt) { if (this.lights) { const [red, green] = this.lamps; this.lights.material = k ? green : red; red.emissiveIntensity = green.emissiveIntensity = 3.2; } if (!this.gate) return; const a = (this.gateAt = k ? Math.min(1, (this.gateAt || 0) + dt * 5) : 0); this.gate.rotation.x = a * a * (Math.PI / 2 + .13); }
  /** what marks out a cross-country lap: orange mesh slung between thin poles, and behind it the sponsors' banners */
  _netting(net, runs) {
    const T = this.t, mesh = (pos, uv, map, mat) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.computeVertexNormals(); const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map, side: THREE.DoubleSide, roughness: .8, ...mat })); m.castShadow = m.receiveShadow = true; this.scene.add(m); return m; };
    const paper = (w, h, draw) => { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d')); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; }, quad = (pos, uv, a, b, c, d, u0, u1, v0, v1) => { for (const [p, u, v] of [[a, u0, v0], [b, u1, v0], [c, u1, v1], [a, u0, v0], [c, u1, v1], [d, u0, v1]]) { pos.push(...p); uv.push(u, v); } };
    const weave = paper(64, 64, (g) => { g.fillStyle = '#e2502b'; g.fillRect(0, 0, 64, 64); g.fillStyle = '#f0683c'; for (let i = 0; i < 4; i++) g.fillRect(0, i * 16, 64, 4); for (let i = 0; i < 4; i++) for (let k = 0; k < 4; k++) g.clearRect(i * 16 + 5, k * 16 + 6, 8, 8); }); weave.wrapS = weave.wrapT = THREE.RepeatWrapping;
    const by = new Map(); for (const [A, B, s] of net) { const key = Math.floor(s / 80); if (!by.has(key)) by.set(key, [[], []]); const [pos, uv] = by.get(key), N = 5, len = A.distanceTo(B), at = (i, top) => { const t = i / N, sag = Math.sin(t * Math.PI), w = noise(s * .7 + i * .6, A.z * .3) * .05 * sag; return [A.x + (B.x - A.x) * t + w, A.y - .85 + (B.y - A.y) * t + (top ? .56 - sag * (.07 + .05 * noise(s, 3)) : .16 - sag * .03), A.z + (B.z - A.z) * t + w * (top ? 1 : -.6)]; };
      for (let i = 0; i < N; i++) quad(pos, uv, at(i), at(i + 1), at(i + 1, 1), at(i, 1), (s + i / N * len) * 3, (s + (i + 1) / N * len) * 3, 0, 1.4); }
    for (const [pos, uv] of by.values()) mesh(pos, uv, weave, { alphaTest: .5 }); // from afar the holes close up by themselves
    const n = ADS.length;
    const sheet = paper(512, 128 * n, (g) => ADS.forEach(([t, bg, fg, line], i) => { const y = i * 128; g.fillStyle = bg; g.fillRect(0, y, 512, 128); g.fillStyle = line; g.fillRect(0, y + 112, 512, 7); g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle'; let q = 84; do g.font = `italic 800 ${q}px "Avenir Next","Segoe UI",sans-serif`; while (g.measureText(t).width > 440 && (q -= 3)); g.fillText(t, 256, y + 58); }));
    const posts = [], pos = [], uv = []; for (const o of runs) { let was = null; for (let s = o.s0; s <= o.s1 + .01; s += 3) { const p = T.at(s, o.q * (T.width(s) + 1.75)), y = T.drawn(p.x, p.z, { s, d: o.q * (T.width(s) + 1.75) }), c = { x: p.x, y, z: p.z }; posts.push(c); if (was) { const v = 1 - ((o.brand % n) + 1) / n, e = .004, bow = noise(s * 1.3, o.brand) * .05, mid = [(was.x + c.x) / 2 + bow, (was.y + c.y) / 2, (was.z + c.z) / 2 + bow], P = (a, h) => [a.x, a.y + h, a.z], M = (h) => [mid[0], mid[1] + h, mid[2]];
      const [L, Q] = o.q > 0 ? [was, c] : [c, was]; quad(pos, uv, P(L, .3), M(.3), M(1.12), P(L, 1.14), 0, .5, v + e, v + 1 / n - e); quad(pos, uv, M(.3), P(Q, .3), P(Q, 1.14), M(1.12), .5, 1, v + e, v + 1 / n - e); } was = c; } }
    if (pos.length) mesh(pos, uv, sheet); this.inst(box(.045, 1.2, .045, 0, .59, 0, '#c9ced1'), this.propMat, posts, () => {});
  }
  _venue() {
    const T = this.t, r = this.rng, add = (geos, s, d, ry = 0, y) => { const p = T.at(s, d), m = new THREE.Mesh(mergeGeometries(geos), this.propMat); m.position.set(p.x, y ?? T.ground(p.x, p.z, s), p.z); m.rotation.y = p.th + ry; m.castShadow = m.receiveShadow = true; this.scene.add(m); return m; };
    const sign = (tex, w, h, parent, x, y, z, ry = 0) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: tex, side: THREE.DoubleSide })); m.position.set(x, y, z); m.rotation.y = ry; parent.add(m); return m; };
    const near = (x, z) => { for (let i = -1; i < 2; i++) for (let k = -1; k < 2; k++) for (const o of T.treeB.get((Math.floor(x / 5) + i) + ',' + (Math.floor(z / 5) + k)) || []) if ((o.x - x) ** 2 + (o.z - z) ** 2 < ((o.rad || .45) + .4) ** 2) return true; return false; };
    const lk = T.course.lake, wet = (x, z) => lk && Math.hypot(x - lk.x, z - lk.z) < lk.r * 1.3;
    // start / finish arch; a downhill course has a gate at the top and its arch at the bottom
    const H = T.home; if (T.run) this._gate(add, T.course.kind === 'four');
    const W = T.width(H) + .9, arch = add([box(.45, 4.4, .5, W, 2.2, 0, '#dc4a38'), box(.45, 4.4, .5, -W, 2.2, 0, '#dc4a38'), box(W * 2 + .45, .95, .5, 0, 4.5, 0, '#dc4a38')], H, 0);
    const at = label(T.run ? 'finish' : 'start / finish', { w: 1024, h: 128, bg: '#dc4a38', fg: '#fff8ea', size: 88 }); sign(at, 7, .85, arch, 0, 4.5, -.27, Math.PI); sign(at, 7, .85, arch, 0, 4.5, .27);
    if (!T.course.kind) { // lights over the start, boards that count down the last metres, and a balloon you can see from across the valley
      const lamp = (c) => new THREE.MeshStandardMaterial({ color: '#15191b', emissive: c, emissiveIntensity: 0 }), dots = mergeGeometries([-1, 1].flatMap((q) => [0, 1, 2].map((i) => new THREE.CylinderGeometry(.13, .13, .06, 16).rotateX(Math.PI / 2).translate(q * (1.5 + i * .36), 3.72, -.26)))); const board = new THREE.Mesh(box(5.4, .46, .3, 0, 3.72, -.05, '#1d2326'), this.propMat); arch.add(board); this.lamps = ['#ff2a1a', '#2dff5a'].map((c) => lamp(c)); this.lights = new THREE.Mesh(dots, this.lamps[0]); arch.add(this.lights);
      for (const m of [25, 50, 75]) for (const q of [-1, 1]) { const at = T.wrap(H - m), b = add([box(.07, 2.5, .07, 0, 1.25, 0, '#c9ced1')], at, q * (T.width(at) + 1.5)); sign(label(m + ' m', { bg: '#f7f5ef', fg: '#1d3557', size: 60 }), 1.25, .5, b, 0, 2.35, -.05, Math.PI); }
      const q = T.samp(T.k, T.wrap(H + 12)) > 0 ? -1 : 1, puff = (rings, sx = 1) => { const g = new THREE.LatheGeometry(rings.map(([y, w]) => new THREE.Vector2(Math.max(w, .001), y)), 24).toNonIndexed(); g.scale(sx, 1, sx); return g; };
      const at = T.wrap(H + 13), spot = [q, -q].find((e) => { const p = T.at(at, e * (T.width(at) + 6.5)); return T.free(p.x, p.z, at, 2.5) && !near(p.x, p.z) && !wet(p.x, p.z); }); if (spot) { const b = add([smoothPaint(puff([[0, .5], [.25, .62], [1.1, .8], [1.9, 1.35], [2.8, 1.72], [3.7, 1.6], [4.4, 1.05], [4.75, .01]]), '#f3efe6'), smoothPaint(puff([[2.35, 1.6], [2.55, 1.69], [2.75, 1.735]]), '#dc4a38'), smoothPaint(puff([[0, .75], [.16, .75], [.2, .5]]), '#2b3134')], at, spot * (T.width(at) + 6.5)); sign(label('loam', { bg: '#f3efe6', fg: '#1d3557', size: 64 }), 1.5, .56, b, 0, 3.35, -1.72, Math.PI); T.addSolid(b.position.x, b.position.z, .8, 'balloon'); }
    }
    // the last-lap bell hangs from the arch, high enough to ride under
    const b = (g, c, y) => paint(g.translate(0, y, 0), c), side = W - .75; this.bell = new THREE.Group(); this.bell.position.set(side, 4.05, 0); this.bellAt = -99;
    const bm = new THREE.Mesh(mergeGeometries([b(new THREE.CylinderGeometry(.03, .03, .18, 5), '#3a4144', -.09), b(new THREE.CylinderGeometry(.09, .17, .14, 10), '#efb648', -.22), b(new THREE.CylinderGeometry(.17, .22, .22, 10), '#e3a634', -.4), b(new THREE.CylinderGeometry(.22, .31, .1, 10), '#f3c65c', -.56), b(new THREE.IcosahedronGeometry(.065, 0), '#3a4144', -.62)]), this.propMat); bm.castShadow = true; this.bell.add(bm); arch.add(this.bell);
    // crash mats round the trees that stand in the trail, bright enough to see from far up the hill
    const mats = T.trunks.flatMap((o, i) => { const y = T.ground(o.x, o.z, o.s), hue = i % 2 ? '#efb648' : '#dc4a38'; return [[.34, 1.3, .6, hue], [.35, .22, .95, '#f6f1e4']].map(([q, h, up, c]) => paint(new THREE.CylinderGeometry(q, q, h, 8).translate(o.x, y + up, o.z), c)); });
    if (mats.length) { const m = new THREE.Mesh(mergeGeometries(mats), this.propMat); m.castShadow = m.receiveShadow = true; this.scene.add(m); }
    const line = new Soup(); for (let i = 0; i < 12; i++) for (let k = 0; k < 2; k++) { const w = T.width(H) / 12; this.strip(line, H + k * .35, H + k * .35 + .35, () => -T.width(H) + w + i * 2 * w, w, .03, (i + k) % 2 ? PAL.white : C('#263230'), .35); } this.scene.add(line.mesh(this.propMat));
    // tents, helpers and signs in the feed zones
    const people = (this.people = []), cloth = ['#dc4a38', '#efb648', '#f6f1e4', '#3c7f8c', '#2f6152', '#e08a3c', '#7a5c8e'];
    const crowd = (s, d, face, helper, y) => { if (!helper && T.over(s) != null) return; const p = T.at(s, d); if (!helper && !T.free(p.x, p.z, s, .8)) return; const q = T.distGrid(p.x, p.z) > Math.abs(d) - .8 ? { s, d } : T.nearest(p.x, p.z); if (!helper && Math.abs(q.d) < T.width(q.s) + .7) return; /* helpers belong right at the edge: without them the bottles would hang in the air */ if (y === undefined && !helper && (people.some((o) => (o.x - p.x) ** 2 + (o.z - p.z) ** 2 < .36) || near(p.x, p.z) || wet(p.x, p.z))) return; people.push({ x: p.x, z: p.z, y: y ?? T.drawn(p.x, p.z, q), rot: p.th + (face > 0 ? -Math.PI / 2 : Math.PI / 2) + (r() - .5) * (helper ? .2 : .5), k: r(), helper }); };
    for (const z of T.zones) {
      const mid = (z.s0 + z.s1) / 2;
      [-6, 1, 8].forEach((o, i) => add([[-1.4, -1.4], [1.4, -1.4], [-1.4, 1.4], [1.4, 1.4]].map(([x, q]) => box(.1, 2.3, .1, x, 1.15, q, '#f6f1e4')).concat([paint(new THREE.ConeGeometry(2.35, 1.1, 4).rotateY(Math.PI / 4).translate(0, 2.8, 0), ['#dc4a38', '#f6f1e4', '#3c7f8c'][i]), box(2.2, .06, .7, 0, .78, 0, '#c9a06a'), ...[-1, 1].flatMap((q) => [box(.06, .78, .6, q * 1, .39, 0, '#a98452')]), ...[0, 1, 2, 3].map((k) => box(k % 2 ? .06 : 3.36, .24, k % 2 ? 3.36 : .06, [0, 1.65, 0, -1.65][k], 2.24, [1.65, 0, -1.65, 0][k], ['#f6f1e4', '#dc4a38', '#f6f1e4'][i])), ...[-.8, -.55, -.3].map((q) => paint(new THREE.CylinderGeometry(.06, .06, .24, 6).translate(q, .93, 0), '#4fb6d8')), box(.5, .16, .34, .5, .89, 0, '#efb648'), box(.7, .44, .45, 1.1, .22, 1, '#3c7f8c'), box(.72, .08, .47, 1.1, .46, 1, '#f6f1e4')]), mid + o, z.side * (T.width(mid) + 5.2)));
      const b = add([box(.12, 3.2, .12, 0, 1.6, 0, '#f6f1e4')], z.s0, z.side * (T.width(z.s0) + 1.2)); sign(label('feed + tech', { bg: '#3c7f8c', fg: '#fff8ea' }), 2.2, .82, b, 0, 3, -.08, Math.PI);
      for (const it of T.items.filter((i) => i.zone === z)) { crowd(it.s, it.d + z.side * .85, z.side, true); it.by = people[people.length - 1]; }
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
    const xco = !T.course.kind, runs = []; if (xco) { // long printed banners on the outside of the bends and beside everything worth watching, with people three deep behind them
      for (const q of [-1, 1]) { let a = null; for (let s = 0; s <= T.L; s += 3) { const k = T.samp(T.k, s), z = T.zoneAt(s), arena = s < 70 || s > T.L - 60, show = s < T.L - 2 && !(z && z.side === q) && T.samp(T.edgeM, s) < .05 && T.over(s) == null && T.deck(s) < .15 && !T.gone(s) && T.free(T.at(s, q * (T.width(s) + 1.8)).x, T.at(s, q * (T.width(s) + 1.8)).z, s, .5)
        && (arena || Math.abs(k) > .035 && Math.sign(k) === -q || T.features.some((f) => ['rocks', 'jump', 'double', 'drop', 'steps'].includes(f.type) && !f.light && s > f.s0 - 9 && s < f.s1 + 12 && q === (Math.floor(f.s0) % 2 ? 1 : -1)));
        if (show) a ??= s; else if (a !== null) { if (s - a > 8) runs.push({ q, s0: a, s1: s - 3, arena, brand: runs.length }); a = null; } } }
      T.fences = runs; for (const o of runs) for (const [out, full] of o.arena ? [[2.35, .62], [3, .4]] : [[2.35, .86], [2.98, .6], [3.6, .3]]) for (let s = o.s0; s < o.s1; s += .64) if (r() < full * (.72 + .5 * noise(s / 9 + o.brand * 5, out))) crowd(s, o.q * (T.width(s) + out + r() * .22), o.q);
    }
    // and little groups who walked out to a spot of their own
    for (let s = 45; s < (T.run || T.L - 30); s += 13 + r() * 17) { const e = T.samp(T.edgeM, s) > .05, q = e ? -T.edge.side : r() < .5 ? 1 : -1; for (let i = 0, n = 1 + Math.floor(r() * 5); i < n; i++) crowd(s + r() * 3.5, q * (T.width(s) + 2.3 + r() * 1.8), q); }
    // bodies turned from soft rings instead of boxes; the shoulders and hands stay where the arms swing from
    const body = (rings, c, sq = 1, n = 12) => { const g = new THREE.LatheGeometry(rings.map(([y, w]) => new THREE.Vector2(Math.max(w, .0001), y)), n).toNonIndexed(); g.scale(1, 1, sq); return smoothPaint(g, c); }, ball = (q, x, y, z, c, sx = 1, sy = 1, sz = 1) => smoothPaint(new THREE.IcosahedronGeometry(q, q > .09 ? 2 : q > .03 ? 1 : 0).scale(sx, sy, sz).translate(x, y, z), c), shift = (g, x, y, z) => g.translate(x, y, z);
    const leg = (x, c) => [shift(body([[0, .052], [.12, .055], [.4, .07], [.46, .072], [.74, .092], [.86, .1], [.88, 0]], c, 1.05, 9), x, 0, 0), ball(.062, x, .035, .055, '#2b3134', .85, .62, 2)];
    const shirt = mergeGeometries([body([[.78, .17], [.84, .178], [1.0, .17], [1.16, .2], [1.28, .215], [1.36, .175], [1.4, .075], [1.41, 0]], '#ffffff', .62, 14), ball(.07, .2, 1.32, 0, '#ffffff'), ball(.07, -.2, 1.32, 0, '#ffffff')]), legs = mergeGeometries([...leg(-.09, '#ffffff'), ...leg(.09, '#eeeeee'), body([[.76, 0], [.77, .165], [.9, .172], [.91, 0]], '#eeeeee', .68, 14)]), rest = mergeGeometries([body([[1.36, .052], [1.48, .05]], '#eadfd8', 1, 9), ball(.1, 0, 1.612, -.004, '#ffffff', .9, 1.12, 1.03), ball(.074, 0, 1.55, .024, '#ffffff', .88, .92, .98), ball(.016, 0, 1.592, .106, '#f0cfc0', .8, 1.5, 1), ball(.017, 0, 1.545, .088, '#b87468', 1.35, .4, .6), ...[-1, 1].flatMap((q) => [ball(.012, q * .035, 1.622, .089, '#241d1b', 1, .8, .6), ball(.017, q * .035, 1.643, .091, '#5a4438', 1.3, .28, .5), ball(.022, q * .092, 1.6, -.004, '#f0cfc0', .5, 1.1, .8)])]), SKIN = ['#e8b795', '#dba380', '#c98d68', '#a66f4c', '#7d5138', '#f0c6a8', '#5e3d2c'], TROUSERS = ['#434e59', '#2f3640', '#6f6550', '#3c4a63', '#8a8272', '#5a3f38', '#22262b', '#51603f'], skinned = (o, m, c) => { stand(o, m); c.set(SKIN[Math.floor(o.k * 83) % SKIN.length]); }, trousered = (o, m, c) => { stand(o, m); c.set(TROUSERS[Math.floor(o.k * 59) % TROUSERS.length]); };
    const stand = (o, m) => { m.rotation.y = o.rot; m.scale.setScalar(o.helper ? 1 : .92 + o.k * .2); };
    const fans = people.filter((p) => !p.helper), helpers = people.filter((p) => p.helper), dress = (o, m, c) => { stand(o, m); c.set(o.helper ? '#efb648' : cloth[Math.floor(o.k * cloth.length)]); };
    const near2 = [], show = (geo, mat, list, set) => near2.push({ geo, mat, list, set, cast: set === dress || set === trousered }); // a body and a pair of legs make the whole shadow
    show(rest, this.fanMat, fans, skinned); show(legs, this.fanMat, fans, trousered); this.inst(legs, this.propMat, helpers, trousered); show(shirt, this.fanMat, fans, dress); this.inst(rest, this.propMat, helpers, skinned); this.inst(shirt, this.propMat, helpers, dress);
    show(mergeGeometries([.25, -.25].flatMap((x) => [shift(body([[1.0, 0], [1.005, .046], [1.2, .054], [1.34, .062], [1.38, 0]], '#ffffff', 1, 9), x, 0, 0)])), this.armMat, fans, dress); show(mergeGeometries([.25, -.25].flatMap((x) => [shift(body([[.78, .03], [.84, .032], [.98, .042], [1.06, .04]], '#ffffff', 1, 8), x, 0, 0), ball(.042, x, .75, 0, '#ffffff', .7, 1.35, 1)])), this.armMat, fans, skinned);
    const hair = ['#3b2a22', '#6b4630', '#c99a55', '#1f2426', '#8f8a84', '#a9512f']; // hair, or a cap or bobble hat in some other colour, and a few rucksacks
    show(mergeGeometries([ball(.115, 0, 1.655, -.018, '#ffffff', .96, .98, 1.02), ball(.09, 0, 1.58, -.05, '#e6e6e6', 1, 1.1, .8)]), this.fanMat, people.filter((p) => !p.helper && p.k * 41 % 1 < .5), (o, m, c) => { stand(o, m); c.set(hair[Math.floor(o.k * 71) % hair.length]); });
    const peak = mergeGeometries([body([[1.655, .112], [1.7, .11], [1.74, .085], [1.76, 0]], '#ffffff', 1.05, 12), shift(body([[1.66, 0], [1.662, .085], [1.672, .085], [1.676, 0]], '#dadada', 1.1, 12), 0, 0, .1)]), capped = (o, m, c) => { stand(o, m); c.set(o.helper ? '#3c7f8c' : cloth[Math.floor(o.k * 67) % cloth.length]); }; show(peak, this.fanMat, fans.filter((p) => p.k * 41 % 1 >= .5), capped); this.inst(peak, this.propMat, helpers, capped);
    show(mergeGeometries([ball(.2, 0, 1.12, -.17, '#ffffff', .82, 1.12, .55), ball(.12, 0, 1.04, -.26, '#cfcfcf', 1, .7, .5)]), this.fanMat, people.filter((p) => !p.helper && p.k * 29 % 1 < .25), (o, m, c) => { stand(o, m); c.set(cloth[Math.floor(o.k * 37) % cloth.length]); });
    const pick = (a, b) => fans.filter((p) => { const u = p.k * 97 % 1; return u >= a && u < b; }); // some brought flags, some brought cowbells
    show(mergeGeometries([box(.03, .95, .03, .27, .3, 0, '#f6f1e4'), box(.03, .36, .56, .27, .02, .3, '#ffffff')]), this.armMat, pick(0, .13), (o, m, c) => { stand(o, m); c.set(cloth[Math.floor(o.k * 53) % cloth.length]); });
    show(paint(new THREE.CylinderGeometry(.06, .1, .17, 5).translate(.27, .64, 0), '#efb648'), this.armMat, pick(.13, .3), stand);
    { // seen from further off: the same people in far fewer pieces
      const far = [], plainly = (geo, mat, set, list = fans) => far.push({ geo, mat, list, set }), lump = (q, x, y, z, c, sx = 1, sy = 1, sz = 1) => smoothPaint(new THREE.IcosahedronGeometry(q, 0).scale(sx, sy, sz).translate(x, y, z), c);
      plainly(body([[.78, .17], [1.2, .21], [1.36, .17], [1.41, 0]], '#ffffff', .62, 6), this.fanMat, dress); plainly(mergeGeometries([-.09, .09].map((x) => shift(body([[0, .055], [.88, .1]], '#f4f4f4', 1.05, 4), x, 0, 0))), this.fanMat, trousered); plainly(lump(.125, 0, 1.6, 0, '#ffffff', .9, 1.15, 1), this.fanMat, skinned);
      plainly(lump(.13, 0, 1.67, -.02, '#ffffff', 1, .8, 1.02), this.fanMat, (o, m, c) => { stand(o, m); c.set(o.k * 41 % 1 < .5 ? hair[Math.floor(o.k * 71) % hair.length] : cloth[Math.floor(o.k * 67) % cloth.length]); }); plainly(mergeGeometries([.25, -.25].map((x) => shift(body([[.75, .036], [1.36, .06]], '#ffffff', 1, 4), x, 0, 0))), this.armMat, dress); plainly(box(.03, .36, .56, .27, .02, .3, '#ffffff'), this.armMat, (o, m, c) => { stand(o, m); c.set(cloth[Math.floor(o.k * 53) % cloth.length]); }, pick(0, .13));
      this.patch(16, 22, near2, far, 130);
    }
    this.inst(shift(body([[0, .034], [.3, .045], [.55, .055], [.58, 0]], '#ffffff', 1, 8).rotateX(-Math.PI / 2), .17, 1.28, .62), this.propMat, helpers, skinned); this.inst(mergeGeometries([ball(.045, .17, 1.28, .63, '#ffffff', 1, 1.1, 1), shift(body([[.78, .03], [.84, .032], [.98, .042], [1.06, .04]], '#ffffff', 1, 8), -.25, 0, 0), ball(.042, -.25, .75, 0, '#ffffff', .7, 1.35, 1)]), this.propMat, helpers, skinned);
    this.inst(mergeGeometries([shift(body([[1.0, 0], [1.005, .046], [1.2, .054], [1.34, .062], [1.38, 0]], '#ffffff', 1, 9), -.25, 0, 0), shift(body([[0, 0], [.005, .056], [.2, .062], [.3, 0]], '#ffffff', 1, 9).rotateX(-Math.PI / 2), .18, 1.28, .3)]), this.propMat, helpers, dress);
    // pick-ups
    // what the helpers hold out: a drinking bottle, or a bar in its wrapper, gripped at the bottom end
    const bottle = body([[-.05, 0], [-.05, .04], [.02, .042], [.05, .036], [.07, .042], [.13, .042], [.145, .036]], '#4fb6d8', 1, 14), top = body([[.143, .038], [.165, .037], [.175, .014], [.2, .013], [.204, 0]], '#f6f1e4', 1, 12), water = mergeGeometries([bottle, top]), snack = mergeGeometries([box(.055, .17, .024, 0, .06, 0, '#f0a92e'), box(.057, .05, .026, 0, .06, 0, '#dc4a38'), box(.05, .018, .008, 0, .152, 0, '#f6d58a'), box(.05, .018, .008, 0, -.032, 0, '#f6d58a')]);
    const held = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .35, emissive: '#554433', emissiveIntensity: .25 });
    this.items = T.items.map((it) => { const m = new THREE.Mesh(it.kind === 'water' ? water : snack, held), o = it.by, c = Math.cos(o.rot), k = Math.sin(o.rot); m.scale.setScalar(1.25); m.position.set(o.x + .17 * c + .63 * k, o.y + 1.29, o.z - .17 * k + .63 * c); m.rotation.y = o.rot; m.castShadow = true; this.scene.add(m); return { it, m }; });
    // course tape: stakes and ribbon on outsides of corners and through the arena
    const stakes = [], tape = [], boards = [], net = [], woods = (s) => !xco && T.features.some((f) => f.type === 'roots' && s > f.s0 - 4 && s < f.s1 + 6 && f.s1 - f.s0 > 8), X = new THREE.Vector3(0, 0, 1), v = new THREE.Vector3(); let last = {};
    for (let s = 0; s < T.L; s += 3) for (const q of [-1, 1]) {
      const k = T.samp(T.k, s), want = (xco ? noise(s / 34, q * 9) > -.5 : s < Math.max(95, T.run + 10) || s > T.L - 45 || Math.abs(k) > .045 && Math.sign(k) === -q || (T.samp(T.edgeM, s) > .4 && q === T.edge.side) || (woods(s) && q === (Math.floor(s / 40) % 2 ? 1 : -1))) && !(xco && T.gone(s)) && !(T.zoneAt(s) && T.zoneAt(s).side === q);
      const p = T.at(s, q * (T.width(s) + (woods(s) ? 2.5 : 1.25))); if (!want || T.over(s) != null || T.deck(s) > .15 || !T.free(p.x, p.z, s, .3)) { last[q] = null; continue; }
      const y = T.drawn(p.x, p.z), c = new THREE.Vector3(p.x, y + .85, p.z); stakes.push({ x: p.x, z: p.z, y });
      if (xco) { if (last[q]) net.push([last[q], c, s]); last[q] = c; continue; }
      if (last[q] && (s < 60 || Math.abs(s - T.run) < 45 || s > T.L - 45 || woods(s))) boards.push([last[q], c]); if (last[q]) for (let i = 0; i < 4; i++) { const A = last[q].clone().lerp(c, i / 4), B = last[q].clone().lerp(c, (i + 1) / 4); tape.push({ x: (A.x + B.x) / 2, y: (A.y + B.y) / 2, z: (A.z + B.z) / 2, A, B, i }); } last[q] = c;
    }
    this.inst(xco ? box(.028, .74, .028, 0, .35, 0, '#2c3033') : box(.06, .95, .06, 0, .47, 0, '#ffffff'), this.propMat, stakes, () => {}); if (xco) this._netting(net, runs); else this.inst(box(.02, .1, 1, 0, 0, 0, '#ffffff'), this.propMat, tape, (o, m, c) => { v.copy(o.B).sub(o.A); m.scale.z = v.length(); m.quaternion.setFromUnitVectors(X, v.normalize()); c.copy(o.i % 2 ? PAL.red : PAL.white); }, { cast: false });
    if (!xco) { // printed barrier banners hung below the tape, following the ground
      const cv = document.createElement('canvas'); cv.width = 512; cv.height = 128; const g = cv.getContext('2d'); g.fillStyle = '#2c5f9e'; g.fillRect(0, 0, 512, 128); g.fillStyle = '#f0c14a'; g.fillRect(0, 100, 512, 10); g.fillStyle = '#dc4a38'; g.fillRect(0, 110, 512, 18); g.fillStyle = '#fff8ea'; g.font = 'italic 800 78px "Avenir Next","Segoe UI",sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(BANNER[T.course.kind] || 'LOAM XCO', 256, 54, 470);
      const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; const pos = [], uv = [];
      for (const [A, B] of boards) for (const [P, Q, u, w] of [[A, B, 0, 1], [B, A, 0, 1]]) { const lift = P === A ? 0 : .004; for (const [e, y, a, b] of [[P, -.79, u, 0], [Q, -.79, w, 0], [Q, -.1, w, 1], [P, -.79, u, 0], [Q, -.1, w, 1], [P, -.1, u, 1]]) { pos.push(e.x, e.y + y + lift, e.z); uv.push(a, b); } }
      const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.computeVertexNormals(); const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: t })); m.castShadow = m.receiveShadow = true; this.scene.add(m);
    }
    // marker boards just ahead of each feature
    for (const f of T.features) { if (f.type === 'camber') continue; if (f.quiet) continue; const s = f.s0 - 5, q = f.type === 'edge' ? f.side : T.samp(T.edgeM, s) > .05 ? -T.edge.side : T.samp(T.k, s) > 0 ? -1 : 1, b = add([box(.08, 1.5, .08, -.55, .75, 0, '#8d6b4a'), box(.08, 1.5, .08, .55, .75, 0, '#8d6b4a')], s, q * (T.width(s) + 1.9)); sign(label(f.label.split(':')[0], { bg: f.type === 'drop' || f.type === 'edge' ? '#dc4a38' : '#efb648', fg: f.type === 'drop' || f.type === 'edge' ? '#fff8ea' : '#20302f' }), 1.5, .56, b, 0, 1.35, -.06, Math.PI); }
  }
  _landmarks() {
    const T = this.t, c = T.course, put = (geos, x, y, z, ry = 0) => { const m = new THREE.Mesh(mergeGeometries(geos), this.propMat); m.position.set(x, y, z); m.rotation.y = ry; m.castShadow = m.receiveShadow = true; this.scene.add(m); return m; };
    if (c.lake) { const { x, z, r, y } = c.lake, w = new THREE.Mesh(paint(new THREE.CircleGeometry(r * 1.4, 28).rotateX(-Math.PI / 2), '#4f97ad'), new THREE.MeshStandardMaterial({ color: '#3c5250', roughness: .07, metalness: .6, transparent: true, opacity: .94 })); w.position.set(x, y, z); w.receiveShadow = true; this.scene.add(w); }
    for (const [x, z, ry, kind] of c.huts || []) {
      const L = kind === 'lodge' ? 15 : 8, wall = kind === 'stone' ? '#a49c92' : kind === 'lodge' ? '#8a5f42' : '#a8754c', base = kind === 'stone' ? '#8f877e' : '#d9d2c4', roof = kind === 'stone' ? '#6b6a6c' : kind === 'lodge' ? '#3d6a58' : '#7a4836', D = 6;
      const g = [box(L, 3.4, D, 0, .7, 0, base), box(L * .98, 1.7, D * .98, 0, 3.2, 0, wall)], slope = Math.atan2(2.2, D / 2 + .7); for (const q of [-1, 1]) g.push(paint(new THREE.BoxGeometry(L + 1.4, .22, 4.4).rotateX(q * slope).translate(0, 5.1, q * 1.75), roof));
      for (const q of [-1, 1]) { const tri = new THREE.BufferGeometry(); tri.setAttribute('position', new THREE.Float32BufferAttribute([q * L * .49, 4, -D * .49, q * L * .49, 4, D * .49, q * L * .49, 6, 0, q * L * .49, 4, D * .49, q * L * .49, 4, -D * .49, q * L * .49, 6, 0], 3)); tri.computeVertexNormals(); g.push(paint(tri, wall)); for (let i = 0; i < Math.floor(L / 2.2); i++) g.push(box(.9, 1, .1, -L / 2 + 1.5 + i * 2.1, 1.5, q * (D / 2 + .02), '#2f4a55')); }
      put(g, x, T.terrain(x, z), z, ry); for (let i = -L / 2; i <= L / 2; i += 2.5) T.addSolid(x + Math.cos(ry) * i, z - Math.sin(ry) * i, 3.2, 'building');
    }
    const r = makeRng(5), scatter = (n, a, b, ok = () => true) => { const g = T.grid, o = []; for (let i = 0; i < n * 40 && o.length < n; i++) { const x = g.x0 + 15 + r() * (g.nx * g.cell - 30), z = g.z0 + 15 + r() * (g.nz * g.cell - 30), d = T.distGrid(x, z); if (d < a || d > b || !ok(x, z) || T.treeHit(x, z, 1.6)) continue; o.push({ x, z, y: T.terrain(x, z), k: r(), rot: r() * 6.28 }); } return o; };
    if (c.river) { const { z, w, y } = c.river, s = new Soup(), k = C('#6fb0b8'), g = T.grid, m = (x) => z + Math.sin(x / 45) * 7; for (let x = g.x0; x < g.x0 + g.nx * g.cell; x += 6) { const a = [x, y, m(x) - w - 3], b = [x, y, m(x) + w + 3], e = [x + 6, y, m(x + 6) - w - 3], f = [x + 6, y, m(x + 6) + w + 3]; s.tri(a, b, e, k); s.tri(b, f, e, k); } const q = s.mesh(new THREE.MeshStandardMaterial({ color: '#3c5250', roughness: .07, metalness: .6, transparent: true, opacity: .9, side: THREE.DoubleSide })); q.receiveShadow = true; this.scene.add(q); }
    if (c.boulders) { const o = scatter(c.boulders, 6.5, 60); for (const b of o) if (b.k > .35) T.addSolid(b.x, b.z, .55 + b.k * .8, 'boulder'); this.stones.forEach((geo, n) => this.inst(geo, this.rockMat, o.filter((_, i) => i % this.stones.length === n), (b, m, q) => { m.rotation.set(b.k, b.rot, b.k * .5); m.scale.setScalar(.4 + b.k * b.k * 1.5); m.scale.y *= .8; q.copy(PAL.stone).multiplyScalar(.85 + b.k * .25); })); }
    if (c.orchard) { const o = []; for (const [x0, z0, w, d] of c.orchard) for (let x = x0; x < x0 + w; x += 3.2) for (let z = z0; z < z0 + d; z += 5) { const n = T.nearest(x, z); if (Math.abs(n.d) < T.width(n.s) + 5) continue; o.push({ x, z, y: T.terrain(x, z), k: r(), rot: r() * 6 }); T.addSolid(x, z, .4, 'apple tree'); } const ap = (x, y, z) => paint(new THREE.IcosahedronGeometry(.13, 0).translate(x, y, z), '#d8382c'); this.inst(mergeGeometries([ap(.8, 1.7, .5), ap(-.7, 2.1, .6), ap(.2, 1.5, -.9), ap(-.6, 1.6, -.6), ap(.6, 2.4, -.4)]), this.propMat, o, (b, m) => { m.rotation.y = b.rot; m.scale.setScalar(.9 + b.k * .3); });
      { const { near, stem } = TREES.leaf, box = near[0].boundingBox || (near[0].computeBoundingBox(), near[0].boundingBox), low = 3.1 / box.max.y, grow = (b, m, c) => { m.rotation.y = b.rot; m.scale.set(low * 1.15, low, low * 1.15).multiplyScalar(.9 + b.k * .3); c?.set(['#6f9440', '#7fa24a', '#668a3c'][Math.floor(b.k * 3)]).multiplyScalar(1.3); }; this.inst(near[0], this.leafMat, o, grow, { reach: 200 }); this.inst(stem, this.barkMat, o, (b, m) => grow(b, m), { reach: 200 }); } }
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
    const g = this.t.grid, low = g.H.reduce((a, b) => Math.min(a, b), 0), cx = g.x0 + g.nx * g.cell / 2, cz = g.z0 + g.nz * g.cell / 2, F = { h: [90, 150], ...this.theme.far }, hx = g.nx * g.cell / 2, hz = g.nz * g.cell / 2, r = makeRng(9), seed = r() * 90;
    // the land goes on past the course: valley floor first, then forested hills, then bare ridges, joined to the edge of the terrain so there is no seam
    const A = 220, R = 40, s = new Soup(), col = new THREE.Color(), wood = C('#2c3c24'), snow = C('#cfd6dc'), high = (F.h[0] + F.h[1]) * 1.5, tall = F.h[0] > 160, edge = (a) => { const x = Math.sin(a), z = Math.cos(a), k = Math.min(hx / Math.abs(x || 1e-6), hz / Math.abs(z || 1e-6)); return [x, z, k]; };
    const pt = (i, j) => { const a = (i % A) / A * 6.28318, [x, z, k] = edge(a), t = j / R, d = k - 1.5 + 1900 * t ** 1.9, X = cx + x * d, Z = cz + z * d, ex = clamp(cx + x * (k - 2), g.x0 + 1, g.x0 + 2 * hx - 4), ez = clamp(cz + z * (k - 2), g.z0 + 1, g.z0 + 2 * hz - 4), y0 = this.t.terrain(ex, ez), rise = smooth((t - .16) / .7); let n = 0, amp = .5, f = 1 / 520; for (let o = 0; o < 6; o++, amp *= .5, f *= 2.03) n += amp * (1 - Math.abs(noise(X * f + seed, Z * f + o * 7)) * 1.5); const y = lerp(y0 - .4, low + n * high * rise * 1.35 - 8 * (1 - rise), smooth(t / .2)); return [X, y, Z]; };
    let prev = Array.from({ length: A + 1 }, (_, i) => pt(i, 0)); for (let j = 1; j <= R; j++) { const next = Array.from({ length: A + 1 }, (_, i) => pt(i, j)); for (let i = 0; i < A; i++) { const a = prev[i], b = prev[i + 1], c = next[i], d = next[i + 1]; for (const [p, q, w] of [[a, c, b], [c, d, b]]) { const y = (p[1] + q[1] + w[1]) / 3 - low, up = y / (high * 1.1), ux = q[0] - p[0], uy = q[1] - p[1], uz = q[2] - p[2], vx = w[0] - p[0], vy = w[1] - p[1], vz = w[2] - p[2], ny = uz * vx - ux * vz, l = Math.hypot(uy * vz - uz * vy, ny, ux * vy - uy * vx) || 1, flat2 = Math.abs(ny / l), patchy = noise(p[0] / 70, p[2] / 70); this.grass(p[0], p[2], col); col.lerp(wood, clamp(j / 3 - .4 + patchy * .5, 0, .95)); const bare = clamp((up - .42 + patchy * .08) * 5 + (.75 - flat2) * 1.5 * (up > .3 ? 1 : 0), 0, 1); col.lerp(PAL.stone2, bare); if (tall) col.lerp(snow, clamp((up - .66 + patchy * .06) * 8, 0, 1) * smooth((flat2 - .55) / .2)); s.tri(p, q, w, col, [1 - bare, bare, 0, 0]); } } prev = next; }
    const geo = round(s.geo(), .1, ['color']); this.scene.add(new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 })));
    // and trees standing on the nearest of it, so the forest does not stop at a line
    const o = []; for (let i = 0; i < 2600; i++) { const a = r() * 6.283, [x, z, k] = edge(a), t = .02 + r() ** 1.5 * .42, d = k + 1900 * t ** 1.9; if (noise((cx + x * d) / 60, (cz + z * d) / 60) < -.25) continue; const i0 = a / 6.28318 * A, u = i0 - Math.floor(i0), jt = clamp(((d - k + 1.5) / 1900) ** (1 / 1.9) * R, 0, R - .01), j0 = Math.floor(jt), v = jt - j0, p = (q, w) => pt(Math.floor(i0) + q, j0 + w)[1], y = Math.min(lerp(p(0, 0), p(1, 0), u), lerp(p(0, 1), p(1, 1), u)) * (1 - v) + v * lerp(p(0, 1), p(1, 1), u); o.push({ x: cx + x * d, z: cz + z * d, y: y - .6, k: r(), rot: r() * 6 }); }
    this.inst(TREES.pine.far, this.leafMat, o, (q, m, c) => { m.rotation.y = q.rot; m.scale.setScalar(.8 + q.k * .7); c.set('#40582f').multiplyScalar(1.1 + q.k * .4); }, { cast: false });
  }
  ring() { this.bellAt = this.fans.t.value; }
  update(time, race, wet) {
    { const u = time - this.bellAt; this.bell.rotation.x = u >= 0 && u < 3.2 ? Math.sin(u * Math.PI / .46) * .75 * (1 - u / 3.2) : 0; }
    const mood = (m, hold) => m.k * clamp((time - m.t) / .15, 0, 1) * (1 - smooth((time - m.t - hold) / .7)); this.fans.mood.value.set(mood(this.gasp, 1.5), mood(this.wild, 2.6)); this.fans.t.value = time; if (race) this.fans.rider.value.set(race.x, race.y, race.z); else this.fans.rider.value.set(1e5, 0, 0);
    if (this.cabins) { const { tops, X, Z } = this.cable, n = tops.length - 1; for (const c of this.cabins) { let u = (c.t + time * .006) % 1; if (c.q < 0) u = 1 - u; const f = Math.min(u * n, n - 1e-4), i = Math.floor(f), k = f - i, a = tops[i], b = tops[i + 1]; c.m.position.set(lerp(a[0], b[0], k) + X * c.q, lerp(a[1], b[1], k), lerp(a[2], b[2], k) + Z * c.q); } }
    for (const { it, m } of this.items) m.visible = !race || race.time - it.takenAt > 25;
    AIR.wet.value = wet; AIR.time.value = time;
    this.puddleMat.opacity = smooth((wet - .25) / .6) * .75; this.puddles.visible = wet > .25;
  }
}
