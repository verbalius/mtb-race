import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { clamp, lerp, noise, makeRng, smooth } from './track.js';

const C = (h) => new THREE.Color(h);
export const PAL = {
  grass: ['#93a95a', '#a9b45e', '#c6b765', '#7f9a55'].map(C), forest: C('#6d8450'), dirt: C('#c98f5a'), dirt2: C('#b47a49'), mud: C('#8a5f3d'),
  stone: C('#a39d97'), stone2: C('#8d8883'), wood: C('#c9a06a'), wood2: C('#b58a57'), root: C('#6b4630'), white: C('#f6f1e4'), red: C('#dc4a38'),
};
const BASE = Object.fromEntries(Object.entries(PAL).map(([k, v]) => [k, Array.isArray(v) ? v.map((c) => c.clone()) : v.clone()]));
/** Recolour the shared palette for a venue */
function applyTheme(t) { for (const k in BASE) { const v = t[k]; Array.isArray(BASE[k]) ? BASE[k].forEach((c, i) => PAL[k][i].copy(v ? C(v[i]) : c)) : PAL[k].copy(v ? C(v) : BASE[k]); } }
const flat = (o = {}) => new THREE.MeshLambertMaterial({ flatShading: true, vertexColors: true, ...o });
export function paint(geo, color) {
  const g = geo.index ? geo.toNonIndexed() : geo, n = g.attributes.position.count, a = new Float32Array(n * 3), c = C(color);
  for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3)); g.deleteAttribute('uv'); return g;
}
const box = (w, h, d, x, y, z, c) => paint(new THREE.BoxGeometry(w, h, d).translate(x, y, z), c);
class Soup { // coloured triangle soup, flat shaded
  constructor() { this.p = []; this.c = []; }
  tri(a, b, c, col) { this.p.push(...a, ...b, ...c); for (let i = 0; i < 3; i++) this.c.push(col.r, col.g, col.b); }
  mesh(mat) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3)); g.computeVertexNormals(); return new THREE.Mesh(g, mat); }
}
function label(text, { bg = '#f6f1e4', fg = '#20302f', w = 256, h = 96, size = 46 } = {}) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d');
  x.fillStyle = bg; x.fillRect(0, 0, w, h); x.fillStyle = fg; x.textAlign = 'center'; x.textBaseline = 'middle';
  do { x.font = `600 ${size}px "Avenir Next", "Segoe UI", sans-serif`; size -= 2; } while (x.measureText(text).width > w * .88 && size > 10);
  x.fillText(text, w / 2, h / 2 + 2); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}

export class World {
  constructor(scene, track) {
    this.root = scene; this.scene = new THREE.Group(); scene.add(this.scene); this.t = track; this.rng = makeRng(42); this.theme = track.course.theme; applyTheme(this.theme);
    this.fade = { value: new THREE.Vector3(0, 0, -10) };
    this.groundMat = flat(); this.trailMat = flat(); this.propMat = flat(); this.rockMat = flat(); this.treeMat = this._fading(flat()); this.deckFade = { value: new THREE.Vector3() }; this.deckMat = this._fading(flat(), this.deckFade); this.deckMat.side = THREE.DoubleSide; this.fans = { rider: { value: new THREE.Vector3(1e5, 0, 0) }, t: { value: 0 }, mood: { value: new THREE.Vector2() } }; this.gasp = this.wild = { t: -99, k: 0 }; this.fanMat = this._cheering(flat(), false); this.armMat = this._cheering(flat(), true);
    this._terrain(); this._ribbon(); this._trees(); this._rocks(); this._roots(); this._puddles(); this._ruts(); this._bridge(); this._flyover(); this._logs(); this._landmarks(); this._venue(); this._far();
  }
  dispose() { this.scene.removeFromParent(); this.scene.traverse((o) => { o.geometry?.dispose(); if (o.isInstancedMesh) o.dispose(); if (o.material) { o.material.map?.dispose(); o.material.dispose(); } }); }
  /** Spectators near the rider hop, and their arms (which hang from the shoulder) go up and wave */
  _cheering(m, arms) {
    m.onBeforeCompile = (s) => {
      s.uniforms.uRider = this.fans.rider; s.uniforms.uT = this.fans.t; s.uniforms.uMood = this.fans.mood;
      s.vertexShader = s.vertexShader.replace('void main() {', 'uniform vec3 uRider; uniform float uT; uniform vec2 uMood;\nvoid main() {').replace('#include <begin_vertex>', `#include <begin_vertex>
        #ifdef USE_INSTANCING
        vec2 fp = instanceMatrix[3].xz; float seed = fract(sin(dot(fp, vec2(12.98, 78.23))) * 437.5), far = distance(fp, uRider.xz), wild = uMood.y * smoothstep(55., 25., far), gasp = uMood.x * smoothstep(45., 20., far), cheer = max(smoothstep(30., 9., far) * step(.12, seed), wild) * (1. - gasp), beat = uT * (6. + seed * 4.) + seed * 40.;
        ${arms ? `float up = -(.12 + cheer * (2.35 + .45 * sin(beat * 1.6)) + gasp * 2.72), cs = cos(up), sn = sin(up); vec3 q = transformed - vec3(0., 1.34, 0.); transformed = vec3(q.x, q.y * cs - q.z * sn, q.y * sn + q.z * cs) + vec3(0., 1.34, 0.);` : ''}
        transformed.y += max(cheer * step(.45, seed) * .2, wild * (1. - gasp) * .5) * abs(sin(beat));
        #endif`);
    }; m.customProgramCacheKey = () => 'fan' + arms; return m;
  }
  /** 'gasp': hands on heads, everyone still. 'wild': the whole crowd jumping. k is how strongly. */
  react(kind, k = 1) { this[kind] = { t: this.fans.t.value, k }; if (kind === 'wild') this.gasp = { t: -99, k: 0 }; }
  /** How loud the crowd is at a spot: 0 for nobody about, 1 for a packed start straight */
  crowdAt(x, z) { let n = 0; for (const p of this.people) { const d = (p.x - x) ** 2 + (p.z - z) ** 2; if (d < 2500) n += 1 / (1 + d / 90); } return Math.min(1, n / 22); }
  /** Foliage between the camera and the rider dissolves with a screen-door pattern */
  _fading(m, fade = this.fade) {
    m.onBeforeCompile = (s) => {
      s.uniforms.uFade = fade;
      s.vertexShader = s.vertexShader.replace('void main() {', 'varying vec3 vFadeP;\nvoid main() {').replace('#include <project_vertex>', '#include <project_vertex>\nvFadeP = mvPosition.xyz;');
      s.fragmentShader = s.fragmentShader.replace('void main() {', `varying vec3 vFadeP; uniform vec3 uFade;
void main() {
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
      return { s, W, v: all.map(([k, v]) => { const d = k === 'w' ? v * W : Math.sign(v) * (W + Math.abs(v)), p = T.at(s, d), edge = Math.abs(v) === 4 && k === 's'; let y = k === 'w' ? T.surf(s, d, false) : T.heightAt(s, d, p.x, p.z); return { p: [p.x, edge ? y - .25 : y, p.z], d }; }) };
    };
    const col = new THREE.Color(), chunk = 90; let prev = row(0);
    for (let r = 0; r < rows;) {
      const ground = new Soup(), deck = new Soup();
      for (let e = Math.min(rows, r + chunk); r < e; r++) {
        const high = T.deck(prev.s) > .2, next = row(r + 1), s = prev.s, W = prev.W, rock = T.samp(T.rockM, s), mud = T.samp(T.mudM, s), bob = T.inFeature('berms', s)?.bob, drop = T.inFeature('drop', s), jump = T.inFeature('jump', s) || T.inFeature('double', s), zone = T.zoneAt(s);
        for (let c = 0; c < all.length - 1; c++) {
          const a = prev.v[c], b = prev.v[c + 1], u = next.v[c], v = next.v[c + 1], d = (a.d + b.d) / 2, ad = Math.abs(d), tone = noise(s / 5 + 20, d * 1.3), x = (a.p[0] + v.p[0]) / 2, z = (a.p[2] + v.p[2]) / 2;
          if (high && ad >= W) continue; // open sides: the bridge stands on posts
          const soup = high ? deck : ground;
          for (let k = 0; k < 2; k++) {
            if (ad < W) {
              const wood = high || T.samp(T.bridgeM, s) > .4, steps = T.inFeature('steps', s), slab = drop && drop.h > 1.6;
              if (wood || (drop && !slab)) col.copy(Math.floor(s / .5) % 2 ? PAL.wood : PAL.wood2);
              else if (slab || steps) col.copy(PAL.stone).lerp(PAL.stone2, .5 + tone * .5);
              else { col.copy(PAL.dirt).lerp(PAL.dirt2, .35 + tone * .45 + (jump ? .25 : 0)).lerp(PAL.mud, mud * .75).lerp(PAL.stone, rock * (.55 + tone * .3)); if (zone) col.lerp(PAL.white, .12); const lip = jump && s - jump.s0 - jump.up; if (jump && lip > -.55 && lip <= 0) col.lerp(PAL.white, .75); col.multiplyScalar(1 - .3 * Math.abs(T.samp(T.berm, s)) * clamp(-d * Math.sign(T.samp(T.berm, s)) / W, 0, 1)); }
              if (!wood && T.paved.some(([a, b]) => s >= a && s <= b)) col.set('#8b8e90').multiplyScalar(.95 + tone * .04);
              if (bob) { const u = Math.abs(d) / W, bk = T.samp(T.berm, s); if (bk && -d * Math.sign(bk) > W * .25 || u > .8) col.set(Math.floor(s / 3) % 2 ? '#e8edf0' : '#d3dde3'); } // concrete walls, like the sliding track
              if (drop && s > drop.s1 - .55) col.copy(d * drop.safe > .5 ? PAL.grass[1] : PAL.red); // red lip: sheer, green lip: roll-down
              if (ad > W * .8 && !drop && !wood && !steps) col.lerp(PAL.grass[2], .3 * this.rng());
            } else { this.grass(x, z, col); if (ad < W + .5) col.lerp(PAL.dirt2, .25 + this.rng() * .35); else if (ad < W + 1.3 && this.rng() < .3) col.lerp(PAL.dirt, .3); }
            col.multiplyScalar(.96 + this.rng() * .07);
            k ? soup.tri(u.p, v.p, b.p, col) : soup.tri(a.p, u.p, b.p, col);
          }
        }
        prev = next;
      }
      for (const [soup, mat] of [[ground, this.trailMat], [deck, this.deckMat]]) if (soup !== deck || T.flyovers.some((f) => [f.s0, f.s1].some((q) => { const k = T.wrap(q) / step; return k > r - chunk - 2 && k < r + 2; }))) { const m = soup.mesh(mat); m.receiveShadow = true; m.castShadow = true; this.scene.add(m); }
    }
  }
  inst(geo, mat, list, set, { cast = true, receive = false } = {}) {
    // split spatially so off-screen groups are culled
    const groups = new Map(); list.forEach((o) => { const k = Math.floor(o.x / 85) + ',' + Math.floor(o.z / 85); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(o); });
    const o3 = new THREE.Object3D(), col = new THREE.Color();
    for (const g of groups.values()) {
      const m = new THREE.InstancedMesh(geo, mat, g.length); m.castShadow = cast; m.receiveShadow = receive;
      g.forEach((o, i) => { o3.position.set(o.x, o.y ?? 0, o.z); o3.rotation.set(0, 0, 0); o3.scale.set(1, 1, 1); col.set('#ffffff'); set(o, o3, col); o3.updateMatrix(); m.setMatrixAt(i, o3.matrix); m.setColorAt(i, col); });
      m.computeBoundingSphere(); this.scene.add(m);
    }
  }
  _trees() {
    const cone = (r, h, y, c) => paint(new THREE.ConeGeometry(r, h, 6).translate(0, y, 0), c), trunk = (r, h, c) => paint(new THREE.CylinderGeometry(r * .7, r, h, 5).translate(0, h / 2, 0), c);
    const blob = (r, x, y, z, c) => paint(new THREE.IcosahedronGeometry(r, 0).rotateY(x * 3).scale(1, 1.12, 1).translate(x, y, z), c);
    const pine = mergeGeometries([trunk(.24, 1.8, '#6b4a35'), cone(1.75, 2.9, 2.7, '#e2e2e2'), cone(1.35, 2.6, 4.3, '#f0f0f0'), cone(.9, 2.3, 5.9, '#ffffff')]);
    const leaf = mergeGeometries([trunk(.2, 3, '#d9cdb8'), blob(1.5, 0, 4, 0, '#f0f0f0'), blob(1.05, .85, 3.3, .35, '#dcdcdc'), blob(1, -.65, 4.9, -.3, '#ffffff')]);
    const tall = mergeGeometries([trunk(.2, 6.2, '#7a5540'), cone(1.1, 2.3, 5.4, '#e2e2e2'), cone(.88, 2.1, 6.8, '#f0f0f0'), cone(.6, 1.9, 8.1, '#ffffff')]);
    const pineC = ['#2f6152', '#3d7358', '#4d7f55', '#295349'].map(C), leafC = (this.theme.leaves || ['#e39038', '#efb648', '#d65f38', '#a9b14c', '#e7a33e', '#c44b36']).map(C), up = this.t.trees;
    const set = (pal) => (o, m, c) => { m.position.y -= .15; m.rotation.y = o.rot; m.scale.setScalar(o.h); m.scale.y *= .9 + o.tint * .3; c.copy(pal[Math.floor(o.tint * pal.length)]); };
    this.inst(pine, this.treeMat, up.filter((t) => t.kind === 'pine'), set(pineC)); this.inst(tall, this.treeMat, up.filter((t) => t.kind === 'tall'), set(pineC)); this.inst(leaf, this.treeMat, up.filter((t) => t.kind === 'leaf'), set(leafC));
    // undergrowth close to the trail
    const T = this.t, r = this.rng, tufts = [], bush = [];
    for (let i = 0; i < 3400; i++) { const s = r() * T.L, d = (r() < .5 ? -1 : 1) * (T.width(s) + .35 + r() * r() * 13), p = T.at(s, d), q = T.nearest(p.x, p.z); if (Math.abs(q.d) < T.width(q.s) + .25 || T.zoneAt(q.s)) continue; const o = { x: p.x, z: p.z, y: T.ground(p.x, p.z, q.s), k: r(), rot: r() * 6 }; (r() < .1 && Math.abs(q.d) > T.width(q.s) + 1.6 ? bush : tufts).push(o); }
    const blade = mergeGeometries([[0, 0, .3], [.14, .05, -.4], [-.1, .1, .1]].map(([x, z, t]) => paint(new THREE.ConeGeometry(.07, .5, 3).rotateZ(t).translate(x, .22, z), '#ffffff')));
    this.inst(blade, this.propMat, tufts, (o, m, c) => { m.rotation.y = o.rot; m.scale.setScalar(.7 + o.k * .9); c.copy(PAL.grass[Math.floor(o.k * 4)]).multiplyScalar(.95); if (o.k > .93) c.set('#e8663f'); }, { cast: false });
    this.inst(paint(new THREE.IcosahedronGeometry(.6, 0).scale(1, .75, 1).translate(0, .3, 0), '#ffffff'), this.propMat, bush, (o, m, c) => { m.rotation.y = o.rot; m.scale.setScalar(.6 + o.k * .8); c.set(['#5f8048', '#7d9449', '#c98a3b', '#b5573a'][Math.floor(o.k * 4)]); });
  }
  _rocks() {
    const T = this.t, r = this.rng, geo = paint(new THREE.DodecahedronGeometry(1, 0), '#ffffff');
    const tint = (c, k) => c.copy(PAL.stone).lerp(PAL.stone2, k).multiplyScalar(1.05);
    this.inst(geo, this.rockMat, T.rocks.map((o) => ({ ...o, y: T.surf(o.s, clamp(o.d, -T.width(o.s), T.width(o.s))) })), (o, m, c) => { m.rotation.set(o.rot, o.rot * 2, 0); m.scale.set(o.r, o.h, o.r); m.position.y += o.h * .25; tint(c, (o.rot * 3) % 1); }, { receive: true });
    const deco = []; for (let i = 0; i < 420; i++) { const s = r() * T.L, rk = T.samp(T.rockM, s), d = (r() < .5 ? -1 : 1) * (T.width(s) + 1.7 + r() * (rk > .3 ? 5 : 22)), p = T.at(s, d), q = T.nearest(p.x, p.z); if (Math.abs(q.d) < T.width(q.s) + 1.5 || T.zoneAt(q.s) || (rk < .3 && r() < .5)) continue; const o = { x: p.x, z: p.z, y: T.ground(p.x, p.z, q.s), k: r() * (T.nearest(p.x, p.z).s < 60 ? .5 : 1), rot: r() * 6 }; deco.push(o); const size = .3 + o.k * o.k * 1.1; if (size > .5) T.addSolid(o.x, o.z, size + .2, 'boulder'); }
    this.inst(geo, this.rockMat, deco, (o, m, c) => { m.rotation.set(o.rot, o.rot, 0); const q = .3 + o.k * o.k * 1.1; m.scale.set(q, q * .8, q * 1.15); tint(c, o.k); }, { receive: true });
  }
  _roots() {
    const T = this.t, seg = paint(new THREE.CylinderGeometry(1, 1, 1, 5).rotateZ(Math.PI / 2), '#ffffff'), list = [];
    for (const o of T.roots) { const n = 4; for (let i = 0; i < n; i++) { const a = -o.len / 2 + (o.len * i) / n, b = a + o.len / n, pt = (q, k) => { const wob = Math.sin(k * 2.3 + o.s) * .1, s = o.s + Math.tan(o.ang) * q + wob, d = o.d + q, p = T.at(s, d); return new THREE.Vector3(p.x, T.heightAt(s, d, p.x, p.z) + o.r * .35, p.z); }; const A = pt(a, i), B = pt(b, i + 1); list.push({ x: (A.x + B.x) / 2, y: (A.y + B.y) / 2, z: (A.z + B.z) / 2, A, B, r: o.r * (1.25 - Math.abs(i - 1.5) * .25) }); } }
    for (const o of T.rails) { const n = Math.round(o.len / .5), pt = (x) => { const s = o.s + x, d = T.railD(o, x), p = T.at(s, d); return new THREE.Vector3(p.x, T.surf(T.wrap(s), d) + o.r * .5, p.z); };
      for (let i = 0; i < n; i++) { const A = pt(-o.len / 2 + o.len * i / n), B = pt(-o.len / 2 + o.len * (i + 1) / n), t = Math.abs((i + .5) / n * 2 - 1); list.push({ x: (A.x + B.x) / 2, y: (A.y + B.y) / 2, z: (A.z + B.z) / 2, A, B, r: o.r * (1.25 - t * t * .7), pale: true }); } }
    const X = new THREE.Vector3(1, 0, 0), v = new THREE.Vector3(); this.rootMat = flat();
    this.inst(seg, this.rootMat, list, (o, m, c) => { v.copy(o.B).sub(o.A); m.scale.set(v.length() * 1.08, o.r, o.r); m.quaternion.setFromUnitVectors(X, v.normalize()); c.copy(PAL.root).multiplyScalar(.9 + this.rng() * .3); if (o.pale) c.lerp(PAL.wood, .62); }, { receive: true });
  }
  strip(soup, s0, s1, dAt, w, y, col, step = 1) {
    const T = this.t, P = (s, d) => { const p = T.at(s, d); return [p.x, T.surf(s, d, false) + y, p.z]; };
    for (let s = s0; s < s1; s += step) { const e = Math.min(s + step, s1), d0 = dAt(s), d1 = dAt(e), a = P(s, d0 - w), b = P(s, d0 + w), c = P(e, d1 - w), d = P(e, d1 + w); soup.tri(a, c, b, col); soup.tri(c, d, b, col); }
  }
  _ruts() {
    const s = new Soup(), c = PAL.mud.clone().multiplyScalar(.78), e = PAL.dirt.clone().multiplyScalar(1.08);
    for (const f of this.t.features) if (f.type === 'ruts') for (const k of [0, 1]) { this.strip(s, f.s0, f.s1, (q) => this.t.rutLines(q)[k], .25, .025, e); this.strip(s, f.s0, f.s1, (q) => this.t.rutLines(q)[k], .15, .04, c); }
    const m = s.mesh(this.trailMat); m.receiveShadow = true; this.scene.add(m);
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
  _venue() {
    const T = this.t, r = this.rng, add = (geos, s, d, ry = 0, y) => { const p = T.at(s, d), m = new THREE.Mesh(mergeGeometries(geos), this.propMat); m.position.set(p.x, y ?? T.ground(p.x, p.z, s), p.z); m.rotation.y = p.th + ry; m.castShadow = m.receiveShadow = true; this.scene.add(m); return m; };
    const sign = (tex, w, h, parent, x, y, z, ry = 0) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshLambertMaterial({ map: tex, side: THREE.DoubleSide })); m.position.set(x, y, z); m.rotation.y = ry; parent.add(m); return m; };
    // start / finish arch
    const W = T.width(0) + .9, arch = add([box(.45, 4.4, .5, W, 2.2, 0, '#dc4a38'), box(.45, 4.4, .5, -W, 2.2, 0, '#dc4a38'), box(W * 2 + .45, .95, .5, 0, 4.5, 0, '#dc4a38')], 0, 0);
    const at = label('start / finish', { w: 1024, h: 128, bg: '#dc4a38', fg: '#fff8ea', size: 88 }); sign(at, 7, .85, arch, 0, 4.5, -.27, Math.PI); sign(at, 7, .85, arch, 0, 4.5, .27);
    const line = new Soup(); for (let i = 0; i < 12; i++) for (let k = 0; k < 2; k++) { const w = T.width(0) / 12; this.strip(line, k * .35, k * .35 + .35, () => -T.width(0) + w + i * 2 * w, w, .03, (i + k) % 2 ? PAL.white : C('#263230'), .35); } this.scene.add(line.mesh(this.propMat));
    // tents, helpers and signs in the feed zones
    const people = (this.people = []), cloth = ['#dc4a38', '#efb648', '#f6f1e4', '#3c7f8c', '#2f6152', '#e08a3c', '#7a5c8e'];
    const near = (x, z) => { for (let i = -1; i < 2; i++) for (let k = -1; k < 2; k++) for (const o of T.treeB.get((Math.floor(x / 5) + i) + ',' + (Math.floor(z / 5) + k)) || []) if ((o.x - x) ** 2 + (o.z - z) ** 2 < ((o.rad || .45) + .4) ** 2) return true; return false; };
    const lk = T.course.lake, wet = (x, z) => lk && Math.hypot(x - lk.x, z - lk.z) < lk.r * 1.3;
    const crowd = (s, d, face, helper, y) => { const p = T.at(s, d); if (!T.free(p.x, p.z, s, .8)) return; if (y === undefined && !helper && (people.some((o) => (o.x - p.x) ** 2 + (o.z - p.z) ** 2 < .36) || near(p.x, p.z) || wet(p.x, p.z))) return; people.push({ x: p.x, z: p.z, y: y ?? T.ground(p.x, p.z, s), rot: p.th + (face > 0 ? -Math.PI / 2 : Math.PI / 2) + (r() - .5) * .5, k: r(), helper }); };
    for (const z of T.zones) {
      const mid = (z.s0 + z.s1) / 2;
      [-6, 1, 8].forEach((o, i) => add([[-1.4, -1.4], [1.4, -1.4], [-1.4, 1.4], [1.4, 1.4]].map(([x, q]) => box(.1, 2.3, .1, x, 1.15, q, '#f6f1e4')).concat([paint(new THREE.ConeGeometry(2.35, 1.1, 4).rotateY(Math.PI / 4).translate(0, 2.8, 0), ['#dc4a38', '#f6f1e4', '#3c7f8c'][i]), box(2.2, .8, .7, 0, .4, 0, '#c9a06a')]), mid + o, z.side * (T.width(mid) + 5.2)));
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
    for (let i = 0; i < 240; i++) { const q = i % 2 ? 1 : -1, s = -24 + r() * 66; crowd(s, q * (T.width(s) + 1.9 + r() * 3.6), q); }
    for (const f of T.features) if (['rocks', 'jump', 'double', 'drop', 'roots'].includes(f.type) && !f.light) for (let i = 0; i < (f.type === 'roots' ? 10 : 24); i++) { const s = lerp(f.s0, f.s1 + 5, r()), q = T.samp(T.edgeM, s) > .05 ? -T.edge.side : r() < .5 ? 1 : -1; crowd(s, q * (T.width(s) + 2.5 + r() * 3), q); }
    // and little groups who walked out to a spot of their own
    for (let s = 45; s < T.L - 30; s += 13 + r() * 17) { const e = T.samp(T.edgeM, s) > .05, q = e ? -T.edge.side : r() < .5 ? 1 : -1; for (let i = 0, n = 1 + Math.floor(r() * 5); i < n; i++) crowd(s + r() * 3.5, q * (T.width(s) + 2.3 + r() * 1.8), q); }
    const shirt = box(.42, .62, .26, 0, 1.08, 0, '#ffffff'), rest = mergeGeometries([box(.16, .8, .2, -.11, .4, 0, '#4a5560'), box(.16, .8, .2, .11, .4, 0, '#4a5560'), paint(new THREE.IcosahedronGeometry(.17, 0).translate(0, 1.6, 0), '#e8b08c')]);
    const stand = (o, m) => { m.rotation.y = o.rot; m.scale.setScalar(o.helper ? 1 : .92 + o.k * .2); };
    const fans = people.filter((p) => !p.helper), helpers = people.filter((p) => p.helper), dress = (o, m, c) => { stand(o, m); c.set(o.helper ? '#efb648' : cloth[Math.floor(o.k * cloth.length)]); };
    this.inst(rest, this.fanMat, fans, stand); this.inst(shirt, this.fanMat, fans, dress); this.inst(rest, this.propMat, helpers, stand); this.inst(shirt, this.propMat, helpers, dress);
    this.inst(mergeGeometries([box(.11, .36, .13, .27, 1.16, 0, '#ffffff'), box(.11, .36, .13, -.27, 1.16, 0, '#ffffff')]), this.armMat, fans, dress, { cast: false }); this.inst(mergeGeometries([box(.09, .28, .1, .27, .86, 0, '#e8b08c'), box(.09, .28, .1, -.27, .86, 0, '#e8b08c')]), this.armMat, fans, stand, { cast: false });
    const pick = (a, b) => fans.filter((p) => { const u = p.k * 97 % 1; return u >= a && u < b; }); // some brought flags, some brought cowbells
    this.inst(mergeGeometries([box(.03, .95, .03, .27, .3, 0, '#f6f1e4'), box(.03, .36, .56, .27, .02, .3, '#ffffff')]), this.armMat, pick(0, .13), (o, m, c) => { stand(o, m); c.set(cloth[Math.floor(o.k * 53) % cloth.length]); }, { cast: false });
    this.inst(paint(new THREE.CylinderGeometry(.06, .1, .17, 5).translate(.27, .64, 0), '#efb648'), this.armMat, pick(.13, .3), stand, { cast: false });
    this.inst(box(.11, .11, .62, .16, 1.28, .36, '#e8b08c'), this.propMat, helpers, stand);
    // pick-ups
    const bottle = mergeGeometries([paint(new THREE.CylinderGeometry(.13, .13, .36, 7), '#4fb6d8'), paint(new THREE.CylinderGeometry(.06, .09, .12, 6).translate(0, .24, 0), '#f6f1e4')]), snack = mergeGeometries([box(.42, .18, .16, 0, 0, 0, '#f0a92e'), box(.12, .19, .17, -.18, 0, 0, '#dc4a38')]);
    this.items = T.items.map((it) => { const m = new THREE.Mesh(it.kind === 'water' ? bottle : snack, new THREE.MeshLambertMaterial({ flatShading: true, vertexColors: true, emissive: '#554433', emissiveIntensity: .5 })); m.scale.setScalar(1.25); m.position.set(it.x, T.ground(it.x, it.z, it.s) + 1.3, it.z); m.castShadow = true; this.scene.add(m); return { it, m, y: m.position.y }; });
    // course tape: stakes and ribbon on outsides of corners and through the arena
    const stakes = [], tape = [], X = new THREE.Vector3(0, 0, 1), v = new THREE.Vector3(); let last = {};
    for (let s = 0; s < T.L; s += 3) for (const q of [-1, 1]) {
      const k = T.samp(T.k, s), want = (s < 95 || s > T.L - 45 || Math.abs(k) > .045 && Math.sign(k) === -q || (T.samp(T.edgeM, s) > .4 && q === T.edge.side)) && !(T.zoneAt(s) && T.zoneAt(s).side === q);
      const p = T.at(s, q * (T.width(s) + 1.25)); if (!want || T.deck(s) > .15 || !T.free(p.x, p.z, s, .3)) { last[q] = null; continue; }
      const y = T.ground(p.x, p.z, s), c = new THREE.Vector3(p.x, y + .85, p.z); stakes.push({ x: p.x, z: p.z, y });
      if (last[q]) for (let i = 0; i < 4; i++) { const A = last[q].clone().lerp(c, i / 4), B = last[q].clone().lerp(c, (i + 1) / 4); tape.push({ x: (A.x + B.x) / 2, y: (A.y + B.y) / 2, z: (A.z + B.z) / 2, A, B, i }); } last[q] = c;
    }
    this.inst(box(.06, .95, .06, 0, .47, 0, '#ffffff'), this.propMat, stakes, () => {}); this.inst(box(.02, .1, 1, 0, 0, 0, '#ffffff'), this.propMat, tape, (o, m, c) => { v.copy(o.B).sub(o.A); m.scale.z = v.length(); m.quaternion.setFromUnitVectors(X, v.normalize()); c.copy(o.i % 2 ? PAL.red : PAL.white); }, { cast: false });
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
    const hills = [], r = this.rng; for (let i = 0; i < 34; i++) { const a = (i / 34) * 6.283, d = 480 + r() * 160, h = F.h[0] + r() * F.h[1]; hills.push(paint(new THREE.ConeGeometry(F.r[0] + r() * F.r[1], h, 5).rotateY(r() * 6).translate(cx + Math.sin(a) * d, h / 2 - 30 + Math.min(0, low), cz + Math.cos(a) * d), F.c)); }
    this.hillMat = flat({ fog: false }); this.scene.add(new THREE.Mesh(mergeGeometries(hills), this.hillMat));
    const p = new THREE.Mesh(paint(new THREE.CircleGeometry(900, 24).rotateX(-Math.PI / 2).translate(cx, Math.min(-6, low - 1), cz), '#' + PAL.grass[0].clone().multiplyScalar(.93).getHexString()), this.groundMat); this.scene.add(p);
  }
  update(time, race, wet) {
    this.deckFade.value.copy(this.fade.value); if (!race || this.t.deck(race.s) > .02) this.deckFade.value.z = 1e6; // see through a bridge only from underneath
    const mood = (m, hold) => m.k * clamp((time - m.t) / .15, 0, 1) * (1 - smooth((time - m.t - hold) / .7)); this.fans.mood.value.set(mood(this.gasp, 1.5), mood(this.wild, 2.6)); this.fans.t.value = time; if (race) this.fans.rider.value.set(race.x, race.y, race.z); else this.fans.rider.value.set(1e5, 0, 0);
    if (this.cabins) { const { tops, X, Z } = this.cable, n = tops.length - 1; for (const c of this.cabins) { let u = (c.t + time * .006) % 1; if (c.q < 0) u = 1 - u; const f = Math.min(u * n, n - 1e-4), i = Math.floor(f), k = f - i, a = tops[i], b = tops[i + 1]; c.m.position.set(lerp(a[0], b[0], k) + X * c.q, lerp(a[1], b[1], k), lerp(a[2], b[2], k) + Z * c.q); } }
    for (const { it, m, y } of this.items) { m.visible = !race || race.time - it.takenAt > 25; m.rotation.y = time * 1.8; m.position.y = y + Math.sin(time * 3 + it.s) * .06; }
    const g = (m, k, b) => m.color.setRGB(lerp(1, k, wet), lerp(1, k, wet), lerp(1, b, wet));
    g(this.trailMat, .6, .66); g(this.rootMat, .58, .7); g(this.rockMat, .72, .82); g(this.groundMat, .84, .88);
    this.puddleMat.opacity = smooth((wet - .25) / .6) * .75; this.puddles.visible = wet > .25;
  }
}
