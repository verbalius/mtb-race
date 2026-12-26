import * as THREE from 'three';
import { Swarm } from './swarm.js';
import { hewn } from './stone.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { BANNER } from './courses.js';
import { clamp, lerp, noise, makeRng, smooth, RUT, RIBS, PAD, HUT, dangerous } from './track.js';
import { earth, rough, plants, plain, printed, round, AIR, AHEAD } from './surface.js';
import { packed } from './physics.js';
import { TREES, TUFT, FERN, BUSH } from './flora.js';

const C = (h) => new THREE.Color(h);
export const PAL = {
  grass: ['#93a95a', '#a9b45e', '#c6b765', '#7f9a55'].map(C),
  forest: C('#6d8450'),
  dirt: C('#c98f5a'),
  dirt2: C('#b47a49'),
  mud: C('#8a5f3d'),
  stone: C('#a39d97'),
  stone2: C('#8d8883'),
  wood: C('#c9a06a'),
  wood2: C('#b58a57'),
  root: C('#6b4630'),
  white: C('#f6f1e4'),
  red: C('#dc4a38'),
};
const BASE = Object.fromEntries(
  Object.entries(PAL).map(([k, v]) => [k, Array.isArray(v) ? v.map((c) => c.clone()) : v.clone()]),
);
/** Course colours were chosen for a drawing; real grass, soil and stone are darker and quieter */
const REAL = {
  grass: [0.8, 0.56],
  forest: [0.8, 0.5],
  dirt: [0.62, 0.56],
  dirt2: [0.62, 0.54],
  mud: [0.5, 0.56],
  stone: [0.7, 0.72],
  stone2: [0.7, 0.7],
  wood: [0.62, 0.72],
  wood2: [0.62, 0.7],
  root: [0.6, 0.8],
  white: [1, 0.93],
  red: [0.95, 0.92],
};
const natural = (k, c) => {
  const h = c.getHSL({}),
    [a, b] = REAL[k];
  return c.setHSL(h.h, h.s * a, h.l * b);
};
/** Recolour the shared palette for a venue */
function applyTheme(t) {
  for (const k in BASE) {
    const v = t[k];
    Array.isArray(BASE[k])
      ? BASE[k].forEach((c, i) => natural(k, PAL[k][i].copy(v ? C(v[i]) : c)))
      : natural(k, PAL[k].copy(v ? C(v) : BASE[k]));
  }
}
/** one colour for the whole shape, keeping its rounded shading */
export function smoothPaint(geo, color) {
  const g = geo.index ? geo.toNonIndexed() : geo,
    n = g.attributes.position.count,
    a = new Float32Array(n * 3),
    c = C(color);
  for (let i = 0; i < n; i++) {
    a[i * 3] = c.r;
    a[i * 3 + 1] = c.g;
    a[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  g.deleteAttribute('uv');
  return g;
}
/** the same with every face flat. The facets are stored in the shape, so no graphics card has to work them out from neighbouring pixels */
export function paint(geo, color) {
  const g = smoothPaint(geo, color);
  g.computeVertexNormals();
  return g;
}
const box = (w, h, d, x, y, z, c) => paint(new THREE.BoxGeometry(w, h, d).translate(x, y, z), c);
class Soup {
  // coloured triangle soup; `kind` says what each piece is made of: grass, rock, planks, how worn
  constructor() {
    this.p = [];
    this.c = [];
    this.k = [];
  }
  tri(a, b, c, col, kind) {
    this.p.push(...a, ...b, ...c);
    for (let i = 0; i < 3; i++) {
      this.c.push(col.r, col.g, col.b);
      if (kind) this.k.push(...kind);
    }
  }
  geo() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    if (this.k.length) g.setAttribute('kind', new THREE.Float32BufferAttribute(this.k, 4));
    this.p = this.c = this.k = null;
    return g;
  }
  mesh(mat, limit) {
    const g = this.geo();
    if (limit) round(g, limit);
    else g.computeVertexNormals();
    return new THREE.Mesh(g, mat);
  }
}
const GRASS = [1, 0, 0, 0],
  ROCK = [0, 1, 0, 0],
  PLANK = [0, 0, 1, 0];
const BOG = new THREE.Color('#130d09'),
  MOOR = new THREE.Color('#6b4e30'); // last year's heather and dead grass
export function label(text, { bg = '#f6f1e4', fg = '#20302f', w = 256, h = 96, size = 46 } = {}) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const x = c.getContext('2d');
  x.fillStyle = bg;
  x.fillRect(0, 0, w, h);
  x.fillStyle = fg;
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  do {
    x.font = `600 ${size}px "Avenir Next", "Segoe UI", sans-serif`;
    size -= 2;
  } while (x.measureText(text).width > w * 0.88 && size > 10);
  x.fillText(text, w / 2, h / 2 + 2);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** how far round the finish arena the barriers and the people go, from its far end: all but the way in */
const RING = 2.86;
/** the sponsors: name, cloth, lettering, stripe */
export const ADS = [
  ['LOAM MTB', '#2c5f9e', '#fff8ea', '#f0c14a'],
  ['BigMoss', '#f7f5ef', '#d9432e', '#2f62b0'],
  ['val di loam', '#1d3557', '#fff8ea', '#7fc4de'],
  ['vittorina', '#f7f5ef', '#22282b', '#d9432e'],
  ['SHIMMY', '#2a78c2', '#ffffff', '#ffffff'],
  ['KITTY', '#ef7d22', '#22282b', '#22282b'],
  ['SOCKS', '#c22c2c', '#ffffff', '#22282b'],
  ['skodder', '#1f5a46', '#e9f2e4', '#8bd06c'],
];

export class World {
  constructor(scene, track) {
    this.root = scene;
    this.scene = new THREE.Group();
    scene.add(this.scene);
    this.t = track;
    this.rng = makeRng(42);
    this.theme = track.course.theme;
    applyTheme(this.theme);
    this.fade = { value: new THREE.Vector3(0, 0, -10) };
    this.path = { value: Array.from({ length: AHEAD }, () => new THREE.Vector3(0, 0, 1)) };
    this.open = { value: 0 };
    this.patches = [];
    this.small = [];
    this.casts = [];
    this.groundMat = earth({ dirt: PAL.dirt2, turf: PAL.grass[3] });
    this.trailMat = this.groundMat;
    this.propMat = plain();
    this.rockMat = rough('rock', { scale: 0.55, bump: 1.1, moss: 0.85 });
    this.riddenMat = rough('rock', { scale: 0.8, bump: 1.4, moss: 0.12 });
    this.barkMat = rough('bark', { scale: 0.8, bump: 1.2, moss: 0.5, fade: this.fade });
    this.leafMat = plants(this.fade, this.path, this.open);
    this.grassMat = plants();
    this.deckMat = plain({ side: THREE.DoubleSide });
    this.fans = {
      rider: { value: new THREE.Vector3(1e5, 0, 0) },
      t: { value: 0 },
      mood: { value: new THREE.Vector2() },
    };
    this.gasp = this.wild = { t: -99, k: 0 };
    this.fanMat = this._cheering(plain(), false);
    this.armMat = this._cheering(plain(), true);
    this._terrain();
    this._ribbon();
    this._trees();
    this._rocks();
    this._litter();
    this._roots();
    this._puddles();
    this._bridge();
    this._flyover();
    this._logs();
    this._landmarks();
    this._venue();
    this._far();
  }
  dispose() {
    this.scene.removeFromParent();
    this.scene.traverse((o) => {
      o.geometry?.dispose();
      for (const m of [o.material].flat())
        if (m) {
          m.map?.dispose();
          m.dispose();
        }
    });
  }
  /** Spectators near the rider hop, and their arms (which hang from the shoulder) go up and wave */
  _cheering(m, arms) {
    const plainer = m.onBeforeCompile;
    m.onBeforeCompile = (s) => {
      plainer(s);
      s.uniforms.uRider = this.fans.rider;
      s.uniforms.uT = this.fans.t;
      s.uniforms.uMood = this.fans.mood;
      s.vertexShader = s.vertexShader
        .replace(
          'void main() {',
          'attribute vec4 fan; uniform vec3 uRider; uniform float uT; uniform vec2 uMood;\nvoid main() {',
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
        vec2 fp = fan.xz; float seed = fract(sin(dot(fp, vec2(12.98, 78.23))) * 437.5), far = distance(fp, uRider.xz), mad = max(0., uMood.y - 1.), wild = min(uMood.y, 1.) * smoothstep(55. + 45. * mad, 25. + 30. * mad, far), gasp = uMood.x * smoothstep(45., 20., far), cheer = max(smoothstep(30., 9., far) * step(.12, seed), wild) * (1. - gasp), beat = uT * (6. + seed * 4.) + seed * 40. + mad * sin(uT * 9. + seed * 6.);
        ${arms ? `float up = -(.12 + cheer * (2.35 + .45 * sin(beat * 1.6)) + gasp * 2.72), cs = cos(up), sn = sin(up); vec3 q = transformed - fan.xyz, ahead = vec3(sin(fan.w), 0., cos(fan.w)); float z = dot(q, ahead); transformed += ahead * (q.y * sn + z * cs - z); transformed.y += q.y * cs - z * sn - q.y;` : ''}
        transformed.y += max(cheer * step(.45, seed) * .2, wild * (1. - gasp) * (.5 + .45 * mad)) * abs(sin(beat));`,
        );
    };
    m.customProgramCacheKey = () => 'fan' + arms;
    return m;
  }
  /** 'gasp': hands on heads, everyone still. 'wild': the whole crowd jumping. k is how strongly; over 1 they lose their minds: higher, longer and from further along the trail. */
  react(kind, k = 1) {
    const was = this[kind],
      now = this.fans.t.value;
    if (kind === 'wild' && was.k > k && now - was.t < was.k * 2) return; // still going mad about something better
    this[kind] = { t: now, k };
    if (kind === 'wild') this.gasp = { t: -99, k: 0 };
  }
  /** How loud the crowd is at a spot: 0 for nobody about, 1 for a packed start straight */
  crowdAt(x, z) {
    let n = 0;
    for (const p of this.people) {
      const d = (p.x - x) ** 2 + (p.z - z) ** 2;
      if (d < 2500) n += 1 / (1 + d / 90);
    }
    return Math.min(1, n / 22);
  }
  /** what the ears need to know about a spot: where the crowd is, a few of its people, and how closed in by trees it is */
  hear(x, z) {
    const o = (this.heard ||= { faces: [], mid: null, woods: 0.5, x: 1e9, z: 0 });
    if (Math.hypot(x - o.x, z - o.z) < 3) return o;
    o.x = x;
    o.z = z;
    o.faces = [];
    let sx = 0,
      sz = 0,
      sw = 0,
      n = 0;
    for (const p of this.people) {
      const d = (p.x - x) ** 2 + (p.z - z) ** 2;
      if (d > 1600) continue;
      const k = 1 / (1 + d / 90);
      sx += p.x * k;
      sz += p.z * k;
      sw += k;
      if (o.faces.length < 24) o.faces.push(p);
      else if (this.rng() < 0.3) o.faces[Math.floor(this.rng() * 24)] = p;
    }
    o.mid = sw ? { x: sx / sw, z: sz / sw } : null;
    for (const t of this.t.trees) {
      const d = (t.x - x) ** 2 + (t.z - z) ** 2;
      if (d < 900) n += 1 / (1 + d / 200);
    }
    o.woods = Math.min(1, n / 14);
    return o;
  }
  grass(x, z, out) {
    const n = noise(x / 26, z / 26),
      m = noise(x / 7 + 50, z / 7),
      P = PAL.grass;
    out
      .copy(P[0])
      .lerp(n > 0 ? P[2] : P[3], Math.min(1, Math.abs(n) * 1.5))
      .lerp(P[1], 0.3 + m * 0.3);
    out.lerp(PAL.forest, clamp(noise(x / 45 + 3, z / 45 + 7) * 0.9, 0, 0.6)).multiplyScalar(0.97 + this.rng() * 0.06);
    if (this.t.moor != null) out.lerp(MOOR, (0.55 + 0.25 * m) * smooth((this.t.terrain(x, z) - this.t.moor + 3) / 6));
    return out;
  }
  _terrain() {
    const g = this.t.grid,
      B = 34,
      col = new THREE.Color(),
      stone = PAL.stone,
      geos = [];
    for (let bj = 0; bj < g.nz - 1; bj += B)
      for (let bi = 0; bi < g.nx - 1; bi += B) {
        const s = new Soup();
        for (let j = bj; j < Math.min(bj + B, g.nz - 1); j++)
          for (let i = bi; i < Math.min(bi + B, g.nx - 1); i++) {
            const P = (a, b) => [g.x0 + a * g.cell, g.V[b * g.nx + a], g.z0 + b * g.cell],
              a = P(i, j),
              b = P(i + 1, j),
              c = P(i, j + 1),
              d = P(i + 1, j + 1);
            for (const [p, q, r] of [
              [a, c, b],
              [c, d, b],
            ]) {
              this.grass((p[0] + q[0] + r[0]) / 3, (p[2] + q[2] + r[2]) / 3, col);
              const steep = (Math.max(p[1], q[1], r[1]) - Math.min(p[1], q[1], r[1])) / g.cell,
                bare = clamp((steep - 0.75) * 1.6, 0, 1);
              if (bare) col.lerp(stone, bare * 0.8);
              s.tri(p, q, r, col, [1 - bare, bare, 0, 0]);
            }
          }
        geos.push(s.geo());
      }
    round(geos, 0.2, ['color', 'kind']);
    for (const q of geos) {
      const m = new THREE.Mesh(q, this.groundMat);
      m.receiveShadow = true;
      m.renderOrder = 1;
      /* after what stands on it, so ground nobody sees is not worked out */ this.scene.add(m);
    }
  }
  _ribbon() {
    const T = this.t,
      step = 0.5,
      rows = Math.floor(T.L / step),
      cols = [];
    for (let i = -6; i <= 6; i++) cols.push(['w', i / 6]);
    const sh = RIBS.slice(1);
    const all = [...sh.map((v) => ['s', -v]).reverse(), ...cols, ...sh.map((v) => ['s', v])];
    const row = (r) => {
      const s = r === rows ? 0 : r * step,
        W = T.width(s);
      const groove = Math.min(1, T.samp(T.rutM, s) * 4),
        [g1, g2] = T.rutLines(s),
        fit = groove && [
          -W,
          ...[-RUT.lip, -RUT.floor, 0, RUT.floor, RUT.lip].map((q) => g2 + q),
          (g1 + g2) / 2,
          ...[-RUT.lip, -RUT.floor, 0, RUT.floor, RUT.lip].map((q) => g1 + q),
          W,
        ]; // the mesh lines up with the walls of the ruts
      const sl = T.inFeature('slab', s),
        e0 = T.rim(s),
        cut = sl && [
          ...Array.from({ length: 7 }, (_, i) => lerp(-W, e0, i / 6)),
          e0 + 0.12,
          e0 + 0.24,
          e0 + 0.36,
          e0 + 0.75,
          (e0 + 0.75 + W) / 2,
          W,
        ],
        rim = cut && (sl.safe > 0 ? cut : cut.map((q) => -q).reverse()); // and with the side of a boulder
      return {
        s,
        W,
        groove,
        v: all.map(([k, v], c) => {
          const d =
              k === 'w' && rim
                ? rim[c - 4]
                : k === 'w'
                  ? lerp(v * W, fit ? fit[c - 4] : 0, groove)
                  : Math.sign(v) * (W + Math.abs(v)),
            p = T.at(s, d),
            edge = Math.abs(v) === 4 && k === 's';
          let y = k === 'w' ? T.surf(s, d) : T.heightAt(s, d, p.x, p.z);
          if (T.course.kind === 'down' && T.delta(s, 0) > -3.6 && T.delta(s, 0) < HUT.foot && Math.abs(d) < 1.6)
            y -= 0.07; // the ground lies under the ramp's metal grid, and the tyres on top of it
          return { p: [p.x, edge ? y - 0.25 : y, p.z], d };
        }),
      };
    };
    const col = new THREE.Color(),
      chunk = 90,
      strips = [];
    let prev = row(0);
    for (let r = 0; r < rows;) {
      const ground = new Soup(),
        deck = new Soup();
      for (let e = Math.min(rows, r + chunk); r < e; r++) {
        const high = T.deck(prev.s) > 0.2,
          next = row(r + 1),
          s = prev.s,
          skip = T.gone(s),
          W = prev.W,
          rock = T.samp(T.rockM, s),
          mud = T.samp(T.mudM, s),
          bob = T.inFeature('berms', s)?.bob,
          drop = T.inFeature('drop', s),
          jump = T.inFeature('jump', s) || T.inFeature('double', s),
          zone = T.zoneAt(s);
        for (let c = 0; c < all.length - 1; c++) {
          const a = prev.v[c],
            b = prev.v[c + 1],
            u = next.v[c],
            v = next.v[c + 1],
            d = (a.d + b.d) / 2,
            ad = Math.abs(d),
            tone = noise(s / 5 + 20, d * 1.3),
            x = (a.p[0] + v.p[0]) / 2,
            z = (a.p[2] + v.p[2]) / 2;
          if (skip) break;
          if (high && ad >= W) continue; // open sides: the bridge stands on posts
          const soup = high ? deck : ground;
          let kind = GRASS;
          for (let k = 0; k < 2; k++) {
            if (ad < W) {
              const wood = high || T.samp(T.bridgeM, s) > 0.4,
                ledge = T.inFeature('steps', s),
                steps = (ledge && !ledge.loam) || T.inFeature('ledges', s),
                slab = drop && drop.h > 1.6;
              const line = packed(T, s, d),
                lawn = clamp((ad / W - 0.72) * 1.7, 0, 0.42) * (1 - mud) * (1 - rock);
              kind = [lawn, rock * 0.75, 0, line * (1 - mud)];
              if (wood || (drop && !slab)) {
                kind = PLANK;
                col.copy(Math.floor(s / 0.5) % 2 ? PAL.wood : PAL.wood2);
              } else if (slab || steps) ((kind = ROCK), col.copy(PAL.stone).lerp(PAL.stone2, 0.5 + tone * 0.5));
              else {
                col
                  .copy(PAL.dirt)
                  .lerp(PAL.dirt2, 0.35 + tone * 0.45 + (jump ? 0.25 : 0))
                  .lerp(PAL.mud, mud * 0.75)
                  .lerp(PAL.stone, rock * (0.55 + tone * 0.3));
                if (zone) col.lerp(PAL.white, 0.12);
                if (prev.groove) {
                  const near = Math.min(...T.rutLines(s).map((q) => Math.abs(d - q))),
                    m = T.samp(T.rutM, s);
                  if (near < RUT.floor) col.lerp(PAL.mud, 0.85 * m).multiplyScalar(1 - 0.3 * m);
                  else if (near < RUT.lip) col.lerp(PAL.mud, 0.55 * m).multiplyScalar(1 - 0.1 * m);
                }
                const lump = T.chop.find((q) => s > q.s0 && s < q.s1);
                if (lump) col.lerp(PAL.dirt2, 0.5).multiplyScalar(0.78 + (0.36 * T.chopAt(s, d)) / lump.h);
                const lip = jump && s - jump.s0 - jump.up;
                if (jump && lip > -0.55 && lip <= 0) {
                  col.lerp(PAL.white, 0.75);
                  kind = PLANK;
                }
                col.multiplyScalar(
                  1 - 0.3 * Math.abs(T.samp(T.berm, s)) * clamp((-d * Math.sign(T.samp(T.berm, s))) / W, 0, 1),
                );
              }
              if (!wood && T.paved.some(([a, b]) => s >= a && s <= b)) {
                col.set('#6f7274').multiplyScalar(0.95 + tone * 0.04);
                kind = PLANK;
              }
              if (bob) {
                const u = Math.abs(d) / W,
                  bk = T.samp(T.berm, s);
                if ((bk && -d * Math.sign(bk) > W * 0.25) || u > 0.8) {
                  col.set(Math.floor(s / 3) % 2 ? '#c9ced1' : '#b9c1c5');
                  kind = PLANK;
                }
              } // concrete walls, like the sliding track
              const rock2 = T.inFeature('slab', s);
              if (rock2 && d * rock2.safe < T.rim(s) + 0.3 && s > rock2.s0 + 2 + 2.5 * noise(d * 0.9, 3)) {
                kind = ROCK;
                const lay = noise(s * 0.45 + d * 0.3, d * 0.5 + 8),
                  side = d * rock2.safe > T.rim(s);
                col
                  .copy(PAL.stone)
                  .lerp(PAL.stone2, clamp(0.5 + lay * 0.9, 0, 1))
                  .multiplyScalar((side ? 0.78 : 1) * (0.93 + 0.1 * noise(s * 1.7 + k * 3, d * 2.1)));
                if (!side && noise(s * 0.5 + 20, d * 0.8) > 0.42) col.lerp(PAL.grass[1], 0.35);
              } // weathered in bands, with moss in the hollows
              const bog = T.bog(s, d);
              if (bog > 0.05) {
                col.lerp(BOG, (0.86 + 0.1 * tone) * bog);
                kind = [0, 0, 0, 0];
              } // black soup on the way round it
              if (jump && jump.wide) {
                const q = s - jump.s0 - jump.up;
                if (q > -0.6 && q <= 0) {
                  col.copy(PAL.red);
                  kind = PLANK;
                } else if (q > 0 && q < jump.top)
                  ((kind = ROCK),
                    col
                      .copy(PAL.stone)
                      .lerp(PAL.stone2, clamp(0.5 + noise(s * 0.9, d * 1.4) * 0.8, 0, 1))
                      .multiplyScalar(1 - 0.5 * Math.sin((q / jump.top) * Math.PI)));
              } // a red lip, then a dark rocky trench
              if (drop && s > drop.s1 - 0.55)
                ((kind = PLANK), col.copy(d * drop.safe > (T.fast ? 1.2 : 0.5) ? PAL.grass[1] : PAL.red)); // red lip: sheer, green lip: roll-down
            } else {
              this.grass(x, z, col);
              const near = clamp((ad - W) / 1.1, 0, 1),
                cutting = clamp(Math.abs(a.p[1] - b.p[1]) / (Math.abs(a.d - b.d) || 1) - 0.75, 0, 0.9);
              kind = [lerp(0.55, 1, near) * (1 - cutting * 0.8), 0, 0, 0];
            }
            k ? soup.tri(u.p, v.p, b.p, col, kind) : soup.tri(a.p, u.p, b.p, col, kind);
          }
        }
        prev = next;
      }
      for (const soup of [ground, deck])
        if (
          soup.p.length &&
          (soup !== deck ||
            T.flyovers.some((f) =>
              [f.s0, f.s1].some((q) => {
                const k = T.wrap(q) / step;
                return k > r - chunk - 2 && k < r + 2;
              }),
            ))
        )
          strips.push(soup.geo());
    }
    round(strips, 0.55, ['color', 'kind']);
    for (const g of strips) {
      const m = new THREE.Mesh(g, this.trailMat);
      m.receiveShadow = m.castShadow = true;
      m.renderOrder = 1;
      this.scene.add(m);
    }
  }
  /** Many copies of one shape. They become ordinary geometry with the colours in it, like the ground: copies that get their colour separately turned black on some computers. */
  inst(geo, mat, list, set, { cast = true, receive = false, reach = 0 } = {}) {
    // reach: too small to see from further away than this
    const groups = new Map();
    list.forEach((o) => {
      const k = Math.floor(o.x / 85) + ',' + Math.floor(o.z / 85);
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(o);
    }); // split so that groups off screen cost nothing
    for (const g of groups.values()) {
      const m = this._bake([{ geo, list: g, set }], mat, cast, receive);
      this.scene.add(m);
      if (reach) this.small.push({ m, c: m.geometry.boundingSphere, reach });
      if (cast && mat !== this.barkMat)
        this.casts.push({
          m,
          c: m.geometry.boundingSphere,
          reach: mat === this.rockMat || mat === this.riddenMat ? 42 : 60,
        });
    }
  }
  _bake(parts, mat, cast, receive) {
    const o3 = new THREE.Object3D(),
      col = new THREE.Color(),
      moving = mat === this.fanMat || mat === this.armMat,
      nm = new THREE.Matrix3(),
      I0 = parts[0].geo.index,
      leaf = mat === this.leafMat || mat === this.grassMat;
    const all = parts.reduce((a, o) => a + o.list.length * o.geo.attributes.position.count, 0),
      p = new Float32Array(all * 3),
      q = new Int8Array(all * 4),
      c = new Uint16Array(q.length),
      t = leaf && new Uint16Array(all * 2),
      f = moving && new Float32Array(q.length),
      idx = I0 && new Uint32Array(parts.reduce((a, o) => a + o.list.length * o.geo.index.count, 0));
    let j = 0,
      h = 0,
      w2 = 0,
      at = 0,
      ii = 0; // small numbers: a forest is millions of corners
    for (const { geo, list, set } of parts) {
      const { position: P, normal: N, color: K, uv: U, sway: W } = geo.attributes,
        n = P.count,
        I = geo.index;
      for (const o of list) {
        o3.position.set(o.x, o.y ?? 0, o.z);
        o3.rotation.set(0, 0, 0);
        o3.scale.set(1, 1, 1);
        col.set('#ffffff');
        set(o, o3, col);
        o3.updateMatrix();
        const e = o3.matrix.elements,
          a = nm.getNormalMatrix(o3.matrix).elements;
        if (I) {
          for (let i = 0; i < I.count; i++) idx[ii++] = I.array[i] + at;
          at += n;
        }
        for (let i = 0; i < n; i++, j += 3, h += 4) {
          if (f) {
            f[h] = o3.position.x;
            f[h + 1] = o3.position.y + 1.34 * o3.scale.y;
            f[h + 2] = o3.position.z;
            f[h + 3] = o3.rotation.y;
          } // whose shoulders these are, and which way they face
          const x = P.getX(i),
            y = P.getY(i),
            z = P.getZ(i),
            u = N.getX(i),
            v = N.getY(i),
            w = N.getZ(i);
          for (let k = 0; k < 3; k++) p[j + k] = e[k] * x + e[4 + k] * y + e[8 + k] * z + e[12 + k];
          const nx = a[0] * u + a[3] * v + a[6] * w,
            ny = a[1] * u + a[4] * v + a[7] * w,
            nz = a[2] * u + a[5] * v + a[8] * w,
            l = 127 / (Math.hypot(nx, ny, nz) || 1);
          q[h] = Math.round(nx * l);
          q[h + 1] = Math.round(ny * l);
          q[h + 2] = Math.round(nz * l);
          if (leaf) {
            q[h + 3] = Math.min(127, W.getX(i) * o3.scale.y * 127);
            t[w2++] = U.getX(i) * 65535;
            t[w2++] = U.getY(i) * 65535;
          }
          c[h] = Math.min(1, K.getX(i) * col.r) * 65535;
          c[h + 1] = Math.min(1, K.getY(i) * col.g) * 65535;
          c[h + 2] = Math.min(1, K.getZ(i) * col.b) * 65535;
        }
      }
    }
    const b = new THREE.BufferGeometry(),
      four = new THREE.InterleavedBuffer(q, 4);
    b.setAttribute('position', new THREE.BufferAttribute(p, 3));
    b.setAttribute('normal', new THREE.InterleavedBufferAttribute(four, 3, 0, true));
    b.setAttribute('color', new THREE.InterleavedBufferAttribute(new THREE.InterleavedBuffer(c, 4), 3, 0, true));
    if (leaf) {
      b.setAttribute('sway', new THREE.InterleavedBufferAttribute(four, 1, 3, true));
      b.setAttribute('uv', new THREE.BufferAttribute(t, 2, true));
    }
    if (f) b.setAttribute('fan', new THREE.BufferAttribute(f, 4));
    if (idx) b.setIndex(new THREE.BufferAttribute(idx, 1)); // three numbers and a spare
    const m = new THREE.Mesh(b, mat);
    m.castShadow = cast;
    m.receiveShadow = receive;
    b.computeBoundingSphere();
    return m;
  }
  /** Things only worth drawing up close. They are made when the camera comes near and thrown away again behind it; `far` meshes stand in meanwhile. */
  patch(tile, reach, layers, far = [], gone = 1e9) {
    // gone: past this, nothing at all
    const at = new Map(),
      cell = (o) => {
        const i = Math.floor(o.x / tile),
          k = Math.floor(o.z / tile),
          key = i + ',' + k;
        if (!at.has(key))
          at.set(key, { x: (i + 0.5) * tile, z: (k + 0.5) * tile, reach, gone, make: [], far: [], live: null });
        return at.get(key);
      };
    const join = (layers, put) => {
      const by = new Map();
      for (const l of layers)
        for (const o of l.list) {
          const c = cell(o),
            key = l.mat.uuid;
          let m = by.get(c);
          if (!m) by.set(c, (m = new Map()));
          let e = m.get(key);
          if (!e) m.set(key, (e = { mat: l.mat, cast: l.cast, parts: new Map() }));
          let q = e.parts.get(l);
          if (!q) e.parts.set(l, (q = { geo: l.geo, set: l.set, list: [] }));
          q.list.push(o);
        }
      for (const [c, m] of by) for (const e of m.values()) put(c, e);
    };
    join(layers, (c, e) => c.make.push(() => this._bake([...e.parts.values()], e.mat, !!e.cast, true)));
    join(far, (c, e) => {
      const m = this._bake([...e.parts.values()], e.mat, false, false);
      this.scene.add(m);
      c.far.push(m);
    });
    this.patches.push(...at.values());
  }
  /** bring in what is near the camera, a little per frame, so the game never stops to do it */
  stream(x, z, all) {
    for (const o of this.small)
      o.m.visible = Math.hypot(o.c.center.x - x, o.c.center.z - z) < o.c.radius + o.reach * (this.near || 1);
    for (const o of this.casts) o.m.castShadow = Math.hypot(o.c.center.x - x, o.c.center.z - z) < o.c.radius + o.reach; // a stone's shadow is lost in the haze long before the stone is
    let left = all ? 1e9 : 2;
    for (const c of this.patches) c.d = Math.hypot(c.x - x, c.z - z) - c.reach * (this.near || 1);
    const want = this.patches.filter((c) => !c.live && c.d < 0).sort((a, b) => a.d - b.d);
    for (const c of want) {
      if (left-- <= 0) break;
      c.live = c.make.map((f) => {
        const m = f();
        this.scene.add(m);
        return m;
      });
      for (const m of c.far) m.visible = false;
    }
    for (const c of this.patches)
      if (c.gone < 1e9 && !c.live) {
        const on = c.d + c.reach < c.gone;
        for (const m of c.far) m.visible = on;
      }
    for (const c of this.patches)
      if (c.live && c.d > 18) {
        for (const m of c.live) {
          this.scene.remove(m);
          m.geometry.dispose();
        }
        c.live = null;
        for (const m of c.far) m.visible = true;
      }
  }
  _trees() {
    const up = this.t.trees,
      green = ['#4b6b38', '#56743e', '#627a42', '#426137'].map(C),
      autumn = (this.theme.leaves || ['#e39038', '#efb648', '#d65f38', '#a9b14c', '#e7a33e', '#c44b36']).map((h) => {
        const c = C(h),
          q = c.getHSL({});
        return c.setHSL(q.h, q.s * 0.82, q.l * 0.82);
      });
    const stand = (o, m) => {
        m.position.y -= 0.15;
        m.rotation.y = o.rot;
        m.scale.setScalar(o.h * (0.82 + o.tint * 0.3));
      },
      set = (pal) => (o, m, c) => {
        stand(o, m);
        c.copy(pal[Math.floor(o.tint * pal.length)]).multiplyScalar(1.15 + 0.35 * ((o.tint * 17) % 1));
      },
      near = [],
      far = [];
    for (const [kind, q] of Object.entries(TREES)) {
      const list = up.filter((t) => t.kind === kind),
        pal = kind === 'leaf' ? autumn : green;
      q.near.forEach((geo, i) =>
        near.push({
          geo,
          mat: this.leafMat,
          list: list.filter((t) => Math.floor(t.rot * 50) % q.near.length === i),
          set: set(pal),
          cast: true,
        }),
      );
      far.push({ geo: q.far, mat: this.leafMat, list, set: set(pal) });
      this.inst(
        q.stem,
        this.barkMat,
        list,
        (o, m, c) => {
          stand(o, m);
          c.set(q.bark).multiplyScalar(0.75 + 0.4 * ((o.tint * 7) % 1));
        },
        { receive: true },
      );
    }
    this.patch(48, 66, near, far);
    // blue crash pads round the trunks beside a downhill, strapped on and creased
    const pad = new THREE.CylinderGeometry(0.4, 0.44, 2.3, 14, 9).translate(0, 1.15, 0),
      v = pad.attributes.position;
    for (let i = 0; i < v.count; i++) {
      const x = v.getX(i),
        y = v.getY(i),
        z = v.getZ(i),
        a = Math.atan2(z, x),
        strap = Math.min(...[0.45, 1.2, 1.95].map((q) => Math.abs(y - q))),
        k = 1 - 0.1 * Math.max(0, 1 - strap / 0.14) + 0.07 * Math.sin(a * 3 + y * 4) * Math.sin(y * 5 + a);
      v.setXYZ(i, x * k, y, z * k);
    }
    pad.computeVertexNormals();
    this.inst(
      smoothPaint(pad, '#ffffff'),
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42 }),
      up.filter((t) => t.pad),
      (o, m, c) => {
        m.position.y -= 0.1;
        m.rotation.y = o.rot;
        m.scale.set(1, 0.85 + 0.35 * ((o.tint * 23) % 1), 1);
        c.set('#1f3f9e').multiplyScalar(0.85 + 0.35 * ((o.tint * 11) % 1));
      },
      { receive: true },
    );
    // undergrowth: thick beside the trail, thinner further out
    const T = this.t,
      r = this.rng,
      tufts = [],
      bush = [],
      c0 = new THREE.Color(),
      N = Math.round(T.L * 46);
    for (let i = 0; i < N; i++) {
      const s = r() * T.L,
        d = (r() < 0.5 ? -1 : 1) * (T.width(s) + 0.18 + r() ** 1.8 * 15),
        big = r() < 0.012,
        p = T.at(s, d);
      if (
        T.deck(s) > 0.05 ||
        T.samp(T.bridgeM, s) > 0.1 ||
        T.gone(s) ||
        T.gone(s + 1.5) ||
        T.gone(s - 1.5) ||
        T.zoneAt(s) ||
        Math.abs(T.surf(s + 0.5, 0) - T.surf(s - 0.5, 0)) > 0.6
      )
        continue;
      const q = i % 3 && T.distGrid(p.x, p.z) > Math.abs(d) - 0.8 ? { s, d } : T.nearest(p.x, p.z);
      if (Math.abs(q.d) < T.width(q.s) + 0.12 || !T.free(p.x, p.z, q.s, 0.12)) continue;
      (big && Math.abs(q.d) > T.width(q.s) + 1.6 ? bush : tufts).push({
        x: p.x,
        z: p.z,
        y: T.drawn(p.x, p.z, q),
        k: r(),
        rot: r() * 6,
        col: this.grass(p.x, p.z, c0).getHex(),
        close: Math.abs(q.d) - T.width(q.s),
      });
    }
    this.patch(24, 46, [
      {
        geo: TUFT,
        mat: this.grassMat,
        list: tufts,
        set: (o, m, c) => {
          m.rotation.y = o.rot;
          const k = (0.5 + o.k * 0.75) * (o.close < 0.7 ? 0.6 : 1);
          m.scale.set(0.8 + o.k * 0.5, k, 0.8 + o.k * 0.5);
          c.setHex(o.col).multiplyScalar(2 + o.k * 0.8);
          if (o.k > 0.82) c.lerp(PAL.dirt, 0.55).multiplyScalar(1.35);
        },
      },
      {
        geo: BUSH,
        mat: this.grassMat,
        list: bush,
        cast: true,
        set: (o, m, c) => {
          m.rotation.y = o.rot;
          m.scale.setScalar(0.6 + o.k * 0.8);
          c.set(['#5f7a3c', '#6f7f3a', '#8f7436', '#8a4a2e'][Math.floor(o.k * 4)]).multiplyScalar(1.3);
        },
      },
    ]);
  }
  /** Small things close to the trail: ferns, flowers, mushrooms, fallen twigs, and loose stones on the riding line. Only for looks. */
  _litter() {
    const T = this.t,
      r = makeRng(77),
      spots = (n, lo, hi, keep = () => true) => {
        const o = [];
        for (let i = 0; i < n; i++) {
          const s = r() * T.L,
            W = T.width(s),
            d = (r() < 0.5 ? -1 : 1) * (W * lo + hi * r() ** 1.6),
            woods = T.forest.some(([a, b]) => s > a && s < b);
          if (T.samp(T.bridgeM, s) > 0.1 || T.deck(s) > 0.05 || T.zoneAt(s) || !keep(s, woods)) continue;
          const p = T.at(s, d),
            inside = Math.abs(d) < W;
          if (!inside && !T.free(p.x, p.z, s, 0.2)) continue;
          const q = inside || T.distGrid(p.x, p.z) > Math.abs(d) - 0.8 ? { s, d } : T.nearest(p.x, p.z);
          if (!inside && Math.abs(q.d) < T.width(q.s)) continue;
          o.push({ x: p.x, z: p.z, y: inside ? T.surf(s, d) : T.drawn(p.x, p.z, q), k: r(), rot: r() * 6.28 });
        }
        return o;
      };
    const dull = (o, m, c) => {
        m.rotation.set(o.rot, o.rot * 2, 0);
        m.scale.setScalar(0.35 + o.k * o.k * 1.1);
        c.copy(PAL.stone).lerp(o.k > 0.5 ? PAL.dirt2 : PAL.stone2, 0.4);
      },
      stand = (lo, hi) => (o, m) => {
        m.rotation.y = o.rot;
        m.scale.setScalar(lerp(lo, hi, o.k));
      };
    this.inst(
      hewn(71, { sides: 5, fine: 0.5 }).scale(0.05, 0.045, 0.06),
      this.rockMat,
      [...spots(3600, 0, 1.7, (s) => !T.paved.some(([a, b]) => s > a && s < b)), ...spots(1500, 1, 0.9)],
      dull,
      { cast: false, receive: true, reach: 30 },
    );
    this.patch(36, 46, [
      {
        geo: FERN,
        mat: this.grassMat,
        list: spots(1500, 1.25, 7, (s, w) => w || r() < 0.2),
        set: (o, m, c) => {
          m.rotation.y = o.rot;
          m.scale.setScalar(0.6 + o.k * 0.8);
          c.set(o.k > 0.85 ? '#9a8142' : '#5d7d38').multiplyScalar(1.35);
        },
      },
    ]);
    const flower = mergeGeometries([
      box(0.015, 0.3, 0.015, 0, 0.15, 0, '#6f9150'),
      paint(new THREE.ConeGeometry(0.055, 0.05, 5).rotateX(Math.PI).translate(0, 0.32, 0), '#ffffff'),
      box(0.03, 0.03, 0.03, 0, 0.345, 0, '#efb648'),
      box(0.015, 0.2, 0.015, 0.09, 0.1, 0.05, '#6f9150'),
      paint(new THREE.ConeGeometry(0.045, 0.04, 5).rotateX(Math.PI).translate(0.09, 0.22, 0.05), '#ffffff'),
    ]);
    this.inst(
      flower,
      this.propMat,
      spots(900, 1.2, 8, (s, w) => !w),
      (o, m, c) => {
        m.rotation.y = o.rot;
        m.scale.setScalar(0.5 + o.k * 0.5);
        c.set(['#fff8ea', '#f3d35b', '#b99ad6', '#ee8f7c'][Math.floor(o.k * 4)]);
      },
      { cast: false, reach: 34 },
    );
    const shroom = (x, z, h) => [
      paint(new THREE.CylinderGeometry(0.018, 0.026, h, 5).translate(x, h / 2, z), '#f1e8d6'),
      paint(new THREE.ConeGeometry(0.07, 0.06, 7).translate(x, h + 0.015, z), '#c4573c'),
    ];
    this.inst(
      mergeGeometries([...shroom(0, 0, 0.13), ...shroom(0.1, 0.05, 0.09), ...shroom(-0.05, 0.09, 0.07)]),
      this.propMat,
      spots(260, 1.25, 3, (s, w) => w),
      stand(0.5, 1),
      { cast: false, reach: 34 },
    );
    const twig = mergeGeometries([
      paint(new THREE.CylinderGeometry(0.012, 0.022, 0.9, 4).rotateZ(Math.PI / 2), '#7a5b43'),
      paint(
        new THREE.CylinderGeometry(0.007, 0.013, 0.34, 4).rotateZ(1).translate(0.2, 0, 0.1).rotateY(0.5),
        '#7a5b43',
      ),
    ]);
    this.inst(
      twig,
      this.propMat,
      spots(520, 0.9, 3, (s, w) => w || r() < 0.3),
      (o, m) => {
        m.position.y += 0.02;
        m.rotation.y = o.rot;
        m.scale.setScalar(0.5 + o.k * 0.8);
      },
      { cast: false, reach: 34 },
    );
  }
  _rocks() {
    const T = this.t,
      r = this.rng,
      stones = (this.stones = [
        [2, 6],
        [11, 5],
        [23, 7],
        [37, 5],
      ].map(([q, sides]) => hewn(q, { wild: true, sides, fine: 4 }))),
      solid = [
        [3, 6],
        [14, 5],
        [29, 7],
        [41, 4],
        [58, 6],
        [67, 5],
      ].map(([q, sides]) => hewn(q, { sides })); // rocks on the trail keep strictly inside the dome the physics uses
    const tint = (c, k) => c.copy(PAL.stone).lerp(PAL.stone2, k).multiplyScalar(1.05);
    solid.forEach((geo, n) =>
      this.inst(
        geo,
        this.riddenMat,
        T.rocks.filter((o, i) => !o.sharp && i % solid.length === n).map((o) => ({ ...o, y: T.rockY(o) })),
        (o, m, c) => {
          m.rotation.set(0, o.rot * 2, 0);
          m.scale.set(o.r, o.h, o.r);
          tint(c, (o.rot * 3) % 1);
        },
        { receive: true },
      ),
    );
    // sharp ones: split slate, dark with pale broken edges. Every corner lies on the cone the physics uses.
    const shard = (seed) => {
      const S = new Soup(),
        tone = (k) => new THREE.Color('#5f605f').lerp(new THREE.Color('#b4b2ab'), k),
        mud = PAL.dirt2.clone().multiplyScalar(0.7);
      const blade = (cx, cz, q, top, sides, turn, lean) => {
        // a split block: a few flat faces, broken off in steps along the grain, never outside the cone it stands in
        const A = sides * 3,
          H = 9,
          P = (i, j) => {
            const h = j / H,
              a = turn + (i / A) * 6.2832,
              face = ((((i / 3) % 1) - 0.5) / sides) * 6.2832,
              flat = Math.cos(Math.PI / sides) / Math.cos(face),
              bed = Math.floor(h * 5 + Math.cos(a - lean) * 1.3 + noise(Math.floor((i % A) / 3) * 2.1, seed) * 1.2),
              chip =
                1 -
                0.24 * Math.abs(noise(bed * 3.7 + Math.floor((i % A) / 3) * 1.9, seed + 3)) -
                0.07 * Math.abs(noise((i % A) * 2.9, bed + seed)),
              r = q * (1 - h) * flat * chip * (0.72 + 0.28 / (0.4 + h)) ** 0.0;
            return [cx + Math.cos(a) * r, h * top - (j ? 0 : 0.5), cz + Math.sin(a) * r];
          };
        for (let j = 0; j < H; j++)
          for (let i = 0; i < A; i++) {
            const a = P(i, j),
              b = P(i + 1, j),
              c = P(i + 1, j + 1),
              d = P(i, j + 1),
              f = Math.floor(i / 3),
              fresh = noise(f * 4.1 + Math.floor(j / 2) * 2.7, seed + 9) > 0.25,
              col = tone(
                clamp((fresh ? 0.62 : 0.2) + 0.22 * noise(i * 1.7, j * 1.3 + seed) + (0.2 * j) / H, 0, 1),
              ).lerp(mud, clamp(0.75 - j * 0.32, 0, 1));
            S.tri(a, d, b, col);
            if (j < H - 1) S.tri(b, d, c, col);
          }
      };
      blade(0, 0, 0.68, 1, 5, seed, seed);
      blade(0.4, 0.08, 0.46, 0.58, 4, seed + 1, seed);
      blade(-0.22, -0.4, 0.44, 0.52, 4, seed + 2, seed);
      blade(-0.28, 0.32, 0.42, 0.46, 3, seed + 4, seed);
      blade(0.12, 0.5, 0.32, 0.3, 4, seed + 5, seed);
      return S.mesh(this.rockMat, 0.96).geometry;
    };
    [3, 8, 14, 21].map(shard).forEach((geo, n) =>
      this.inst(
        geo,
        this.riddenMat,
        T.rocks.filter((o, i) => o.sharp && i % 4 === n).map((o) => ({ ...o, y: T.rockY(o) })),
        (o, m, c) => {
          m.rotation.set(0, o.rot, 0);
          m.scale.set(o.r, o.h, o.r);
          c.setScalar(1);
        },
        { receive: true },
      ),
    );
    stones.forEach((geo, n) =>
      this.inst(
        geo,
        this.rockMat,
        T.bigs.filter((_, i) => i % stones.length === n),
        (o, m, c) => {
          m.position.y += o.h * 0.25;
          m.rotation.set(0, o.rot, 0);
          m.scale.set(o.r, o.h, o.r);
          tint(c, o.rot % 1);
        },
        { receive: true },
      ),
    ); // standing in the trail or beside a boulder you ride over
    const deco = [];
    for (let i = 0; i < 420; i++) {
      const s = r() * T.L,
        rk = T.samp(T.rockM, s),
        d = (r() < 0.5 ? -1 : 1) * (T.width(s) + 1.7 + r() * (rk > 0.3 ? 5 : 22)),
        p = T.at(s, d),
        q = T.nearest(p.x, p.z);
      if (Math.abs(q.d) < T.width(q.s) + 1.5 || T.zoneAt(q.s) || (rk < 0.3 && r() < 0.5)) continue;
      const o = {
        x: p.x,
        z: p.z,
        y: T.ground(p.x, p.z, q.s),
        k: r() * (T.nearest(p.x, p.z).s < 60 ? 0.5 : 1),
        rot: r() * 6,
      };
      deco.push(o);
      const size = 0.3 + o.k * o.k * 1.1;
      if (size > 0.5) T.addSolid(o.x, o.z, size + 0.2, 'boulder');
    }
    stones.forEach((geo, n) =>
      this.inst(
        geo,
        this.rockMat,
        deco.filter((_, i) => i % stones.length === n),
        (o, m, c) => {
          m.rotation.set((o.rot % 0.4) - 0.2, o.rot, 0);
          const q = 0.3 + o.k * o.k * 1.1;
          m.scale.set(q, q * 0.8, q * 1.15);
          tint(c, o.k);
        },
        { receive: true },
      ),
    );
  }
  /** Each root is one bent, knuckled limb: worn pale on top where tyres polish it, dark at the sides, with side shoots, and its ends diving into the soil. */
  _roots() {
    const T = this.t,
      rnd = makeRng(61),
      soups = new Map(),
      v = new THREE.Vector3(),
      side = new THREE.Vector3(),
      up = new THREE.Vector3(),
      Y = new THREE.Vector3(0, 1, 0),
      col = new THREE.Color(),
      soil = PAL.mud.clone().multiplyScalar(0.72),
      bark = PAL.root.clone().lerp(PAL.dirt2, 0.35).multiplyScalar(0.85),
      worn = PAL.root.clone().lerp(PAL.dirt, 0.72);
    this.rootMat = rough('bark', { scale: 1.6, bump: 0.8 });
    const on = (s, d, lift) => {
      s = T.wrap(s);
      const p = T.at(s, d);
      return new THREE.Vector3(
        p.x,
        (Math.abs(d) <= T.width(s) ? T.surf(s, d) : T.heightAt(s, d, p.x, p.z)) + lift,
        p.z,
      );
    };
    /** sweep a lumpy tube along pts; rad(t) is its thickness at t = 0..1 */
    const limb = (soup, pts, rad, pale, seed, skirt) => {
      const K = 12,
        rings = pts.map((p, i) => {
          v.copy(pts[Math.min(i + 1, pts.length - 1)])
            .sub(pts[Math.max(i - 1, 0)])
            .normalize();
          side.crossVectors(Y, v).normalize();
          up.crossVectors(v, side);
          const R =
            rad(i / (pts.length - 1)) *
            (1 + 0.1 * noise(i * 0.7 + seed, seed) + 0.16 * Math.max(0, noise(i * 0.37 + seed, seed + 3)));
          return {
            R,
            l: [p.x + side.x * R * 2.1, p.y - R * 0.28, p.z + side.z * R * 2.1],
            r: [p.x - side.x * R * 2.1, p.y - R * 0.28, p.z - side.z * R * 2.1],
            c: [p.x, p.y + R * 0.25, p.z],
            v: Array.from({ length: K }, (_, k) => {
              const a = (k / K) * Math.PI * 2 + 0.22,
                q = R * (0.94 + 0.07 * (k % 2 ? 1 : -1) + 0.09 * noise(k * 1.7 + seed, i * 0.6)),
                x = Math.sin(a) * q * (1.1 + 0.14 * noise(i * 0.5, seed + 5)),
                y = Math.cos(a) * q * 0.92;
              return [p.x + side.x * x + up.x * y, p.y + side.y * x + up.y * y, p.z + side.z * x + up.z * y];
            }),
          };
        });
      for (let i = 0; i < rings.length - 1; i++) {
        const A = rings[i],
          B = rings[i + 1],
          ring = 0.9 + 0.2 * noise(i * 1.3, seed + 7);
        if (skirt)
          for (const [a, b, f] of [
            [A.l, B.l, 1],
            [A.r, B.r, 0],
          ]) {
            col.copy(soil).multiplyScalar(ring);
            f
              ? (soup.tri(a, B.c, A.c, col), soup.tri(a, b, B.c, col))
              : (soup.tri(a, A.c, B.c, col), soup.tri(a, B.c, b, col));
          } // soil banked up against it
        for (let k = 0; k < K; k++) {
          const n = (k + 1) % K,
            top = Math.max(0, Math.cos(((k + 0.5) / K) * Math.PI * 2 + 0.22));
          col
            .copy(bark)
            .lerp(worn, top * (pale ? 1 : 0.72))
            .multiplyScalar(ring * (0.9 + rnd() * 0.16) * (0.86 + 0.2 * Math.abs(noise(k * 2.3 + seed, i * 0.35))));
          soup.tri(A.v[k], B.v[k], B.v[n], col);
          soup.tri(A.v[k], B.v[n], A.v[n], col);
        }
      }
    };
    const grow = (o, pale, hairs = 2) => {
      const s0 = o.s,
        r = o.r,
        [a, b] = T.rootRun(o),
        at = (q) => T.rootAt(o, q),
        key = Math.floor(s0 / 26);
      if (!soups.has(key)) soups.set(key, new Soup());
      const soup = soups.get(key),
        n = Math.max(8, Math.round((b - a) / 0.15)),
        seed = rnd() * 90;
      const pts = Array.from({ length: n + 1 }, (_, i) => {
        const t = i / n,
          [s, d] = at(a + (b - a) * t);
        const w = o.path ? 0 : Math.sin(Math.PI * t) * 0.02;
        return on(s + noise(i * 0.42 + seed, 2) * w, d + noise(i * 0.42 + seed, 8) * w, T.rootLie(o, t, b - a).y);
      });
      limb(soup, pts, (t) => T.rootLie(o, t, b - a).rad, pale, seed, hairs > 0);
      for (let m = hairs && hairs + Math.floor(rnd() * 3); m > 0; m--) {
        // fine feeder roots, wandering over the soil and into it
        const q = a + (b - a) * (0.12 + rnd() * 0.76),
          [s, d] = at(q),
          w = 0.007 + rnd() * 0.008,
          len = 0.5 + rnd() * 1.1;
        let g = rnd() * 6.283,
          x = 0,
          y = 0;
        const line = [];
        for (let i = 0; i < 9; i++) {
          line.push(on(s + x, d + y, -w * 0.3 - (i > 6 ? (i - 6) * w : 0)));
          g += (rnd() - 0.5) * 1.1;
          x += (Math.cos(g) * len) / 8;
          y += (Math.sin(g) * len) / 8;
        }
        limb(soup, line, (t) => w * (1.1 - 0.75 * t), false, seed + m * 5, false);
      }
    };
    for (const o of T.offRoots) grow(o, false);
    for (const o of T.roots) grow(o, false);
    for (const o of T.rails) grow(o, !o.branch);
    for (const o of T.shoots) grow(o, false, 0);
    for (const q of soups.values()) {
      const m = q.mesh(this.rootMat, 0.35);
      m.castShadow = m.receiveShadow = true;
      this.scene.add(m);
      m.geometry.computeBoundingSphere();
      const c = m.geometry.boundingSphere;
      this.small.push({ m, c, reach: 95 });
      this.casts.push({ m, c, reach: 42 });
    }
  }
  strip(soup, s0, s1, dAt, w, y, col, step = 1) {
    const T = this.t,
      P = (s, d) => {
        const p = T.at(s, d);
        return [p.x, T.surf(s, d, false) + y, p.z];
      };
    for (let s = s0; s < s1; s += step) {
      const e = Math.min(s + step, s1),
        d0 = dAt(s),
        d1 = dAt(e),
        a = P(s, d0 - w),
        b = P(s, d0 + w),
        c = P(e, d1 - w),
        d = P(e, d1 + w);
      soup.tri(a, c, b, col);
      soup.tri(c, d, b, col);
    }
  }
  _puddles() {
    const T = this.t,
      s = new Soup(),
      w = C('#ffffff');
    this.puddleMat = new THREE.MeshStandardMaterial({
      color: '#7d7a72',
      roughness: 0.05,
      metalness: 0.8,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    for (const { s: S, d: D, r: R, n } of T.puddles) {
      const W = T.width(S);
      const P = (a) => {
          const q = R * (0.8 + 0.16 * Math.sin(a * 3 + n) + 0.1 * Math.sin(a * 5 + n * 2)),
            ss = S + Math.cos(a) * q * 1.4,
            d = clamp(D + Math.sin(a) * q, -W, W),
            p = T.at(ss, d);
          return [p.x, T.surf(ss, d) + 0.03, p.z];
        },
        p = T.at(S, D),
        c = [p.x, T.surf(S, D) + 0.03, p.z];
      for (let i = 0; i < 30; i++) s.tri(c, P((i / 30) * 6.283), P(((i + 1) / 30) * 6.283), w);
    }
    const m = s.mesh(this.puddleMat);
    m.material.side = THREE.DoubleSide;
    this.puddles = m;
    this.scene.add(m);
  }
  /** Posts, beams and railings of the bridges where the course crosses itself */
  _flyover() {
    const T = this.t;
    for (const f of T.flyovers) {
      const g = [],
        bar = (a, b, w, h, c) => {
          const d = new THREE.Vector3().subVectors(b, a),
            m = new THREE.Matrix4().lookAt(b, a, new THREE.Vector3(0, 1, 0));
          m.setPosition((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
          g.push(box(w, h, d.length() + 0.04, 0, 0, 0, c).applyMatrix4(m));
        };
      const P = (s, q, up) => {
          const p = T.at(s, q * (T.width(s) + 0.04));
          return new THREE.Vector3(p.x, T.surf(s, 0) + up, p.z);
        },
        n = Math.max(2, Math.round((f.s1 - f.s0) / 2)),
        st = (f.s1 - f.s0) / n;
      for (let i = 0; i <= n; i++) {
        const s = f.s0 + i * st;
        for (const q of [-1, 1]) {
          const a = P(s, q, 0),
            b = i < n && P(s + st, q, 0),
            y = T.terrain(a.x, a.z),
            near = T.project(a.x, a.z, f.under, 24);
          if (Math.abs(near.d) > T.width(near.s) + 0.35)
            g.push(box(0.2, a.y - y + 0.5, 0.2, a.x, (a.y + y - 0.5) / 2 - 0.1, a.z, '#8d6b4a')); // no post in the lower trail
          if (T.deck(s) > 0.3) g.push(box(0.1, 1.05, 0.1, a.x, a.y + 0.5, a.z, '#f6f1e4'));
          if (b) {
            bar(a.clone().setY(a.y - 0.16), b.clone().setY(b.y - 0.16), 0.14, 0.34, '#7a5540');
            if (T.deck(s) > 0.3 && T.deck(s + st) > 0.3) {
              bar(P(s, q, 1), P(s + st, q, 1), 0.08, 0.1, '#dc4a38');
              bar(P(s, q, 0.55), P(s + st, q, 0.55), 0.05, 0.32, i % 2 ? '#f6f1e4' : '#dc4a38');
            }
          }
        }
        if (T.deck(s) > 0.5) bar(P(s, -1, -0.3), P(s, 1, -0.3), 0.16, 0.2, '#7a5540');
      }
      const m = new THREE.Mesh(mergeGeometries(g), this.deckMat);
      m.castShadow = m.receiveShadow = true;
      this.scene.add(m);
    }
  }
  _bridge() {
    const T = this.t,
      f = T.features.find((q) => q.type === 'bridge'),
      mid = f && (f.s0 + f.s1) / 2,
      p = f && T.at(mid),
      geos = [];
    if (!f) return;
    const y = T.surf(mid, 0); // creek under the boards, and the posts that hold them up
    const w = new THREE.Mesh(
      paint(new THREE.CircleGeometry(1, 14).rotateX(-Math.PI / 2).scale(16, 1, (f.s1 - f.s0) * 0.36), '#5fa3b4'),
      new THREE.MeshStandardMaterial({
        color: '#3c5250',
        roughness: 0.07,
        metalness: 0.6,
        transparent: true,
        opacity: 0.88,
      }),
    );
    w.position.set(p.x, y - 1.35, p.z);
    w.rotation.y = p.th;
    w.receiveShadow = true;
    this.scene.add(w);
    for (let s = f.s0; s <= f.s1; s += 2.4)
      for (const q of [-1, 1]) {
        const a = T.at(s, q * (T.width(s) - 0.05));
        geos.push(box(0.14, 2.2, 0.14, a.x, T.surf(s, 0) - 1.12, a.z, '#8d6b4a'));
      }
    const m = new THREE.Mesh(mergeGeometries(geos), this.propMat);
    m.castShadow = true;
    this.scene.add(m);
  }
  /** fallen trunks and stumps in the woods */
  _logs() {
    const T = this.t,
      r = this.rng,
      logs = [];
    for (const [a, b] of T.forest)
      for (let s = a; s < b; s += 7 + r() * 9) {
        const d = (r() < 0.5 ? -1 : 1) * (T.width(s) + 2.3 + r() * 4),
          q = T.at(s, d),
          n = T.nearest(q.x, q.z);
        if (Math.abs(n.d) < T.width(n.s) + 2) continue;
        logs.push({ x: q.x, z: q.z, y: T.ground(q.x, q.z, n.s) + 0.2, rot: q.th + (r() - 0.5), k: r() });
        T.addSolid(q.x, q.z, 0.55, 'log');
      }
    this.inst(
      mergeGeometries([
        smoothPaint(new THREE.CylinderGeometry(0.24, 0.28, 3, 14).rotateX(Math.PI / 2), '#5e4a3c'),
        paint(new THREE.CylinderGeometry(0.2, 0.2, 3.02, 14).rotateX(Math.PI / 2), '#d9b98a'),
        box(0.1, 0.5, 0.1, 0.1, 0.3, 0.6, '#7a5540'),
      ]),
      this.barkMat,
      logs,
      (o, m) => {
        m.rotation.y = o.rot;
        m.scale.setScalar(0.8 + o.k * 0.5);
      },
    );
  }
  /** enduro: at the start of every stage somebody in an orange vest sits on a folding chair with the start list on their knees. A few metres on, in front of the rider, a clock says how long you have */
  _timers(add) {
    const T = this.t,
      vest = '#ff6a1f',
      skin = '#d9a47c',
      dark = '#26333a',
      tube = (a, b, r0, r1, c) => {
        const from = new THREE.Vector3(...a),
          to = new THREE.Vector3(...b),
          len = from.distanceTo(to),
          g = new THREE.CylinderGeometry(r1, r0, len, 9).translate(0, len / 2, 0);
        g.applyQuaternion(
          new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.sub(from).normalize()),
        );
        return smoothPaint(g.translate(...a), c);
      },
      round = (r, x, y, z, c, sy = 1) =>
        smoothPaint(new THREE.IcosahedronGeometry(r, 2).scale(1, sy, 1).translate(x, y, z), c),
      c = document.createElement('canvas');
    c.width = 256;
    c.height = 128;
    const map = new THREE.CanvasTexture(c);
    map.colorSpace = THREE.SRGBColorSpace;
    const face = new THREE.MeshBasicMaterial({ map, toneMapped: false });
    this.due = { c, map, text: '' };
    for (const t of T.timers) {
      const two = [-1, 1],
        parts = [
          box(0.48, 0.03, 0.44, 0, 0.46, 0, '#2f5d4a'),
          box(0.48, 0.34, 0.03, 0, 0.82, -0.24, '#2f5d4a'),
          ...two.flatMap((q) => [
            tube([q * 0.23, 0, 0.22], [q * 0.23, 0.98, -0.25], 0.014, 0.014, '#8d9599'),
            tube([q * 0.23, 0, -0.22], [q * 0.23, 0.46, 0.2], 0.014, 0.014, '#8d9599'),
            tube([q * 0.09, 0.56, -0.06], [q * 0.12, 0.57, 0.38], 0.085, 0.062, dark),
            tube([q * 0.12, 0.57, 0.38], [q * 0.12, 0.09, 0.44], 0.06, 0.045, dark),
            round(0.063, q * 0.12, 0.57, 0.38, dark),
            box(0.09, 0.08, 0.25, q * 0.12, 0.04, 0.5, '#3a2d25'),
            tube([q * 0.19, 1.04, -0.08], [q * 0.25, 0.78, 0.06], 0.052, 0.045, vest),
            tube([q * 0.25, 0.78, 0.06], [q * 0.1, 0.75, 0.3], 0.04, 0.032, skin),
            round(0.042, q * 0.09, 0.755, 0.31, skin),
          ]),
          tube([0, 0.52, -0.08], [0, 1.09, -0.1], 0.155, 0.18, vest),
          tube([0, 0.8, -0.09], [0, 0.84, -0.09], 0.176, 0.178, '#f4f7d0'),
          round(0.17, 0, 1.06, -0.1, vest, 0.45),
          tube([0, 1.08, -0.09], [0, 1.2, -0.06], 0.05, 0.048, skin),
          round(0.105, 0, 1.28, -0.03, skin, 1.18),
          round(0.112, 0, 1.33, -0.04, '#f6f1e4', 0.75),
          box(0.17, 0.014, 0.13, 0, 1.33, 0.1, '#f6f1e4'),
          // the notebook, open, and a pen
          ...[
            box(0.36, 0.014, 0.25, 0, 0, 0, '#28456b'),
            ...two.map((q) => box(0.165, 0.012, 0.23, q * 0.087, 0.012, 0, '#fbf8ee')),
            ...[-0.07, -0.02, 0.03].map((v) => box(0.12, 0.003, 0.008, 0.087, 0.02, v, '#7d8a92')),
            box(0.01, 0.14, 0.01, -0.1, 0.08, 0.02, '#dc4a38'),
          ].map((g) => g.rotateX(0.35).translate(0, 0.74, 0.36)),
        ],
        turn = Math.PI + t.q * 0.75, // looking down the climb, half turned to the line
        aim = Math.PI + t.clock.q * 0.3; // the clock faces the rider on the line
      add(
        parts.map((g) => g.rotateY(turn)),
        t.s,
        t.d,
      );
      const f = add(
        [
          box(0.07, 1.3, 0.07, -0.42, 0.65, -0.05, '#2b3134'),
          box(0.07, 1.3, 0.07, 0.42, 0.65, -0.05, '#2b3134'),
          box(1.3, 0.7, 0.09, 0, 1.55, 0, '#101516'),
        ].map((g) => g.rotateY(aim)),
        t.clock.s,
        t.clock.d,
      );
      f.add(new THREE.Mesh(new THREE.PlaneGeometry(1.2, 0.6).translate(0, 1.55, 0.05).rotateY(aim), face));
    }
    this.dueClock('', '');
  }
  /** what the clock at the stage starts shows */
  dueClock(text, color) {
    const k = this.due;
    if (!k || k.text === text + color) return;
    k.text = text + color;
    const x = k.c.getContext('2d');
    x.fillStyle = '#101516';
    x.fillRect(0, 0, 256, 128);
    x.fillStyle = color || '#ffb52e';
    x.font = `700 ${text.length > 2 ? 92 : 122}px "Avenir Next", "Segoe UI", sans-serif`;
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    x.fillText(text, 128, 70, 240);
    k.map.needsUpdate = true;
  }
  /** enduro: an arch over the start of every stage and one over its end; the last stage ends under the finish */
  _stageGates(add, sign) {
    const T = this.t,
      put = (s, text, bg) => {
        const w = T.width(s) + 0.55,
          f = add(
            [-1, 1]
              .map((q) => box(0.14, 3.3, 0.14, q * w, 1.65, 0, '#2b3134'))
              .concat(box(w * 2 + 0.14, 0.62, 0.1, 0, 3.15, 0, bg)),
            s,
            0,
          ),
          print = label(text, { w: 1024, h: 160, size: 104, bg, fg: '#fff8ea' });
        for (const q of [-1, 1]) sign(print, Math.min(3.6, w * 1.9), 0.56, f, 0, 3.15, q * 0.06, q < 0 ? Math.PI : 0);
      };
    T.stages.forEach(([a, b], i) => {
      put(a, `stage ${i + 1}`, '#2f7d5a');
      if (i < T.stages.length - 1) put(b, `end of stage ${i + 1}`, '#dc4a38');
    });
  }
  /** The start gate: four lanes that drop flat together when the race begins */
  _gate(add, bars4) {
    const T = this.t,
      W = T.width(0),
      frame = [],
      S = -1.05;
    if (bars4) for (const x of [-2.6, -1.3, 0, 1.3, 2.6]) frame.push(box(0.09, 1.25, 0.09, x, 0.62, 0, '#f6f1e4'));
    if (!bars4)
      return this._wand(
        add([box(3.6, 0.5, 0.14, 0, 3.05, 0, '#17182b'), box(3.6, 0.07, 0.16, 0, 2.8, 0, '#d8ff3e')], S, 0),
        W,
      );
    for (const q of [-1, 1]) frame.push(box(0.3, 3.4, 0.3, q * (W + 0.5), 1.7, 0, '#3c7f8c'));
    frame.push(box(W * 2 + 1.3, 0.7, 0.3, 0, 3.6, 0, '#3c7f8c'));
    const f = add(frame, S, 0),
      m = new THREE.Mesh(
        new THREE.PlaneGeometry(3.6, 0.62),
        printed({ map: label('4-cross', { bg: '#3c7f8c', fg: '#fff8ea' }) }),
      );
    m.position.set(0, 3.6, -0.17);
    m.rotation.y = Math.PI;
    f.add(m);
    const bars = [];
    for (const x of [-1.95, -0.65, 0.65, 1.95]) {
      bars.push(box(1.12, 0.07, 0.05, x, 0.78, 0, '#dc4a38'), box(1.12, 0.07, 0.05, x, 0.1, 0, '#dc4a38'));
      for (let i = -3; i <= 3; i++) bars.push(box(0.05, 0.7, 0.04, x + i * 0.17, 0.44, 0, '#f6f1e4'));
    }
    this.gate = new THREE.Mesh(mergeGeometries(bars), this.propMat);
    this.gate.position.set(0, 0.03, 0.06);
    this.gate.castShadow = true;
    f.add(this.gate);
  }
  /** A downhill start: a narrow printed house on a platform, a metal ramp between padded blocks, the wand across the rider's shins, and a big clock straight down the trail */
  _wand(f, W) {
    const T = this.t,
      arm = box(1.75, 0.05, 0.05, 0.87, 0, 0, '#dc4a38');
    this.wand = new THREE.Mesh(arm, this.propMat);
    this.wand.position.set(-1.5, 0.62, 0);
    f.add(this.wand);
    // the house: two walls to stand between and a printed front on either side of the way out
    const cv = document.createElement('canvas');
    cv.width = 512;
    cv.height = 512;
    const g = cv.getContext('2d');
    g.fillStyle = '#17182b';
    g.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 34; i++) {
      // torn stripes, thicker towards the bottom corner
      const k = i / 34;
      g.fillStyle = ['#d8ff3e', '#ff3f3f', '#d8ff3e', '#efb648'][i % 4];
      g.save();
      g.translate(40 + ((i * 97) % 260) * (1 - k * 0.4), 200 + k * 270);
      g.rotate(-0.7);
      g.fillRect(0, 0, 30 + ((i * 53) % 90), 5 + ((i * 7) % 12));
      g.restore();
    }
    g.fillStyle = '#d8ff3e';
    g.fillRect(28, 128, 456, 10);
    g.fillStyle = '#fff8ea';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = 'italic 800 84px "Avenir Next","Segoe UI",sans-serif';
    g.fillText(this.t.stages.length ? 'LOAM ENDURO' : 'LOAM DH', 256, 72, 440);
    ['KITTY', 'SHIMMY', 'BigMoss', 'SOCKS'].forEach((n, i) => {
      g.fillStyle = ['#f0903a', '#2f6fd0', '#c22f2f', '#2f2f35'][i];
      g.fillRect(322, 178 + i * 66, 150, 46);
      g.fillStyle = '#fff8ea';
      g.font = '800 30px "Avenir Next","Segoe UI",sans-serif';
      g.fillText(n, 397, 202 + i * 66, 130);
    });
    const print = new THREE.CanvasTexture(cv);
    print.colorSpace = THREE.SRGBColorSpace;
    print.anisotropy = 4;
    const cloth = printed({ map: print, roughness: 0.8 }),
      panel = (w, h, x, y, z, ry) => {
        const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), cloth);
        m.position.set(x, y, z);
        m.rotation.y = ry;
        m.castShadow = true;
        f.add(m);
      },
      house = [];
    for (const q of [-1, 1]) {
      panel(2.9, 2.5, q * 1.72, 1.25, -1.5, -q * (Math.PI / 2)); // the walls beside the rider
      panel(2.7, 2.9, q * 3.1, 1.45, 0.02, 0); // the front, seen from the trail
      house.push(box(0.1, 3, 0.1, q * 1.75, 1.5, 0, '#c9ced1'), box(0.1, 2.6, 0.1, q * 1.75, 1.3, -2.95, '#c9ced1'));
      house.push(
        box(2.8, 1.5, 0.12, q * 3.1, -0.72, 0, '#9c6a3f'),
        box(2.7, 2.9, 0.05, q * 3.1, 1.45, -0.03, '#17182b'),
      ); // boards below, plain cloth behind the print
    }
    f.add(new THREE.Mesh(mergeGeometries(house), this.propMat));
    // the grid on the ramp
    const mesh = document.createElement('canvas');
    mesh.width = mesh.height = 64;
    const m2 = mesh.getContext('2d');
    m2.fillStyle = '#6b7176';
    m2.fillRect(0, 0, 64, 64);
    m2.strokeStyle = '#c3cacf';
    m2.lineWidth = 7;
    m2.beginPath();
    for (const [a, b, c, d] of [
      [0, 32, 32, 0],
      [32, 0, 64, 32],
      [64, 32, 32, 64],
      [32, 64, 0, 32],
    ])
      (m2.moveTo(a, b), m2.lineTo(c, d));
    m2.stroke();
    const grid = new THREE.CanvasTexture(mesh);
    grid.wrapS = grid.wrapT = THREE.RepeatWrapping;
    grid.colorSpace = THREE.SRGBColorSpace;
    grid.anisotropy = 8;
    const pos = [],
      uv = [],
      idx = [],
      from = -3.6,
      half = 1.3;
    for (let i = 0; i <= 44; i++) {
      const s = from + (i * (HUT.foot - from)) / 44;
      for (const q of [-1, 1]) {
        const p = T.at(s, q * half);
        pos.push(p.x, T.surf(s, q * half, false) + 0.004, p.z);
        uv.push((q + 1) * half * 5, s * 5);
      }
      if (i) idx.push(i * 2 - 2, i * 2, i * 2 - 1, i * 2 - 1, i * 2, i * 2 + 1);
    }
    const deck = new THREE.BufferGeometry();
    deck.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    deck.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    deck.setIndex(idx);
    deck.computeVertexNormals();
    const plate = new THREE.Mesh(
      deck,
      new THREE.MeshStandardMaterial({ map: grid, metalness: 0.35, roughness: 0.55, side: THREE.DoubleSide }),
    );
    plate.receiveShadow = true;
    this.scene.add(plate);
    // padded blocks down both sides, blue and yellow in turn
    const wedge = (c) => {
      const w = new THREE.Shape([new THREE.Vector2(-0.24, 0), new THREE.Vector2(0.24, 0), new THREE.Vector2(0, 0.46)]);
      return paint(new THREE.ExtrudeGeometry(w, { depth: 1.35, bevelEnabled: false }).translate(0, 0, -0.67), c);
    };
    for (const q of [-1, 1])
      for (let i = 0; i < 5; i++) {
        const s = 0.1 + i * 1.6,
          p = T.at(s, q * 1.62),
          a = T.surf(s - 0.6, q * 1.62, false),
          b = T.surf(s + 0.6, q * 1.62, false),
          m = new THREE.Mesh(wedge((i + (q > 0 ? 1 : 0)) % 2 ? '#1f4fb4' : '#f2c21e'), this.propMat);
        m.position.set(p.x, (a + b) / 2, p.z);
        m.rotation.set(Math.atan2(a - b, 1.2), p.th, 0, 'YXZ');
        m.castShadow = true;
        this.scene.add(m);
      }
    // the clock, beside the foot of the ramp and turned to the rider: the countdown, then their time
    const s = HUT.foot + 3,
      d = -(T.width(s) + 0.7),
      p = T.at(s, d),
      home = T.at(-2),
      c = document.createElement('canvas');
    c.width = 256;
    c.height = 128;
    const map = new THREE.CanvasTexture(c);
    map.colorSpace = THREE.SRGBColorSpace;
    this.clock = {
      c,
      map,
      text: null,
      lamp: new THREE.MeshStandardMaterial({ color: '#15191b', emissive: '#ff2a1a' }),
    };
    this.clock.lamp.emissiveIntensity = 3.2;
    const post = new THREE.Group();
    post.position.set(p.x, T.ground(p.x, p.z, s), p.z);
    post.rotation.y = Math.atan2(home.x - p.x, home.z - p.z);
    const stand = [box(2.9, 1.75, 0.2, 0, 1.85, 0, '#1d2326')];
    for (const q of [-1.2, 1.2]) stand.push(box(0.12, 1.4, 0.12, q, 0.5, 0, '#8d9599'));
    post.add(new THREE.Mesh(mergeGeometries(stand), this.propMat));
    const face = new THREE.Mesh(
      new THREE.PlaneGeometry(2.7, 1.35),
      new THREE.MeshBasicMaterial({ map, toneMapped: false }),
    );
    face.position.set(0, 2, 0.11);
    post.add(face);
    for (const q of [-1, 0, 1]) {
      const lamp = new THREE.Mesh(
        new THREE.CylinderGeometry(0.09, 0.09, 0.06, 16).rotateX(Math.PI / 2),
        this.clock.lamp,
      );
      lamp.position.set(q * 0.4, 1.16, 0.12);
      post.add(lamp);
    }
    this.scene.add(post);
    T.addSolid(p.x, p.z, 0.6, 'start clock');
  }
  /** The finish of a downhill: two towers of screens with whoever is on the hill, tents round the arena, and a big screen at its far end */
  _towers(add, H, W) {
    const T = this.t,
      A = T.arena,
      screen = (w, h) => {
        const c = document.createElement('canvas');
        c.width = w;
        c.height = h;
        const map = new THREE.CanvasTexture(c);
        map.colorSpace = THREE.SRGBColorSpace;
        map.anisotropy = 4;
        return { c, map, mat: new THREE.MeshBasicMaterial({ map, toneMapped: false }) };
      },
      tall = screen(256, 640),
      wide = screen(640, 320),
      show = (s, w, h, f, x, y, z, ry) => {
        const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), s.mat);
        m.position.set(x, y, z);
        m.rotation.y = ry;
        f.add(m);
      };
    this.screens = [tall, wide];
    const parts = [];
    for (const q of [-1, 1]) {
      const x = q * (W + 0.75);
      parts.push(box(2.1, 5.3, 1.7, x, 2.65, 0, '#241d3d'), box(2.2, 0.16, 1.8, x, 5.36, 0, '#dc4a38'));
      const e = T.at(H, x);
      T.addSolid(e.x, e.z, 1.1, 'finish tower');
    }
    const f = add(parts, H, 0);
    for (const q of [-1, 1]) {
      const x = q * (W + 0.75);
      show(tall, 1.9, 4.75, f, x, 2.72, -0.87, Math.PI);
      show(tall, 1.9, 4.75, f, x, 2.72, 0.87, 0);
    }
    const far = A.s + A.r + 7,
      big = add(
        [
          box(9.4, 5, 0.4, 0, 5, 0, '#1d2326'),
          box(0.35, 5, 0.35, -4, 2.5, 0.2, '#8d9599'),
          box(0.35, 5, 0.35, 4, 2.5, 0.2, '#8d9599'),
        ],
        far,
        0,
      );
    show(wide, 9, 4.5, big, 0, 5, -0.22, Math.PI);
    ['#2f4fa3', '#241d3d', '#dc4a38', '#2f4fa3', '#241d3d', '#3c7f8c'].forEach((c, i) => {
      const a = (i < 3 ? 1 : -1) * (0.75 + (i % 3) * 0.55),
        e = A.r + 8.5,
        roof = new THREE.ConeGeometry(2.5, 1.2, 4)
          .toNonIndexed()
          .rotateY(Math.PI / 4)
          .translate(0, 2.9, 0),
        col = new THREE.Color(c),
        n = roof.attributes.position.count,
        rgb = new Float32Array(n * 3);
      for (let k = 0; k < n; k++) col.toArray(rgb, k * 3);
      roof.setAttribute('color', new THREE.BufferAttribute(rgb, 3));
      const like = box(0.08, 2.3, 0.08, 1.6, 1.15, 1.6, '#c9ced1');
      for (const k of Object.keys(roof.attributes)) if (!like.attributes[k]) roof.deleteAttribute(k);
      add(
        [
          roof,
          like,
          box(0.08, 2.3, 0.08, -1.6, 1.15, 1.6, '#c9ced1'),
          box(0.08, 2.3, 0.08, 1.6, 1.15, -1.6, '#c9ced1'),
          box(0.08, 2.3, 0.08, -1.6, 1.15, -1.6, '#c9ced1'),
        ],
        A.s + e * Math.cos(a),
        e * Math.sin(a),
      );
    });
    return f;
  }
  /** who the finish screens show, and a line under the name: a number, then a time */
  bill(name, color, line) {
    const said = [name, color, line].join('|');
    if (!this.screens || this.billed === said) return;
    this.billed = said;
    for (const { c, map } of this.screens) {
      const x = c.getContext('2d'),
        w = c.width,
        h = c.height,
        tall = h > w,
        cx = tall ? w / 2 : w * 0.25,
        k = tall ? w / 256 : h / 420, // the size of the figure
        top = tall ? h * 0.12 : h * 0.13;
      const g = x.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, '#0f4fae');
      g.addColorStop(1, '#0a2c7a');
      x.fillStyle = g;
      x.fillRect(0, 0, w, h);
      // the rider, arms folded: helmet, shoulders, jersey in their colour
      x.save();
      x.translate(cx, top);
      x.scale(k, k);
      x.fillStyle = color;
      x.beginPath();
      x.moveTo(-34, 96);
      x.quadraticCurveTo(-82, 106, -88, 170);
      x.lineTo(-80, 236);
      x.lineTo(-52, 246);
      x.lineTo(-50, 330);
      x.lineTo(50, 330);
      x.lineTo(52, 246);
      x.lineTo(80, 236);
      x.lineTo(88, 170);
      x.quadraticCurveTo(82, 106, 34, 96);
      x.fill();
      x.strokeStyle = 'rgba(0, 0, 0, 0.35)';
      x.lineWidth = 7;
      x.beginPath();
      x.moveTo(-76, 226);
      x.lineTo(40, 190);
      x.moveTo(76, 226);
      x.lineTo(-40, 190);
      x.stroke();
      x.fillStyle = '#f6f1e4';
      x.beginPath();
      x.ellipse(0, 48, 40, 50, 0, 0, Math.PI * 2);
      x.fill();
      x.fillStyle = '#15191b';
      x.fillRect(-32, 34, 64, 26);
      x.fillStyle = color;
      x.fillRect(-46, 4, 92, 15);
      x.restore();
      x.fillStyle = '#fff8ea';
      x.textAlign = 'center';
      x.textBaseline = 'middle';
      const put = (t, y, size, room) => {
        do x.font = `800 ${size}px "Avenir Next", "Segoe UI", sans-serif`;
        while (x.measureText(t).width > room && (size -= 2) > 10);
        x.fillText(t, tall ? cx : w * 0.7, y);
      };
      if (tall) {
        x.fillStyle = 'rgba(8, 30, 84, 0.86)';
        x.fillRect(0, h * 0.62, w, h * 0.38);
        x.fillStyle = '#fff8ea';
      }
      put(name.toUpperCase(), tall ? h * 0.71 : h * 0.4, tall ? 52 : 74, tall ? w * 0.84 : w * 0.5);
      put(line, tall ? h * 0.81 : h * 0.62, tall ? 42 : 58, tall ? w * 0.84 : w * 0.5);
      put(this.t.stages.length ? 'LOAM ENDURO' : 'LOAM DH', tall ? h * 0.91 : h * 0.83, tall ? 24 : 30, w * 0.5);
      const e = x.createLinearGradient(0, 0, w, h);
      e.addColorStop(0, '#d8ff3e');
      e.addColorStop(0.5, '#ff3f6c');
      e.addColorStop(1, '#ff3f6c');
      x.strokeStyle = e;
      x.lineWidth = 16;
      x.strokeRect(8, 8, w - 16, h - 16);
      map.needsUpdate = true;
    }
  }
  /** what the start clock shows (the countdown, then `time`, the rider's own), and the wand that swings away with the rider */
  startClock(g, dt, time) {
    if (!this.wand) return;
    const k = this.clock,
      text = g.away ? time : g.late ? 'GO' : String(Math.max(1, Math.ceil(g.left)));
    k.lamp.emissive.set(g.open ? '#2dff5a' : '#ff2a1a');
    this.wandAt = g.away ? Math.min(1, (this.wandAt || 0) + dt * 5) : 0;
    this.wand.rotation.y = -1.45 * this.wandAt;
    if (text === k.text) return;
    k.text = text;
    const x = k.c.getContext('2d');
    x.fillStyle = '#101516';
    x.fillRect(0, 0, 256, 128);
    x.fillStyle = g.open ? '#5dff86' : '#ffb52e';
    x.font = `700 ${text.length > 2 ? 84 : 124}px "Avenir Next", "Segoe UI", sans-serif`;
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    x.fillText(text, 128, 70, 244);
    k.map.needsUpdate = true;
  }
  /** 0 = up, 1 = down; it falls in a fifth of a second */
  openGate(k, dt) {
    if (this.lights) {
      const [red, green] = this.lamps;
      this.lights.material = k ? green : red;
      red.emissiveIntensity = green.emissiveIntensity = 3.2;
    }
    if (!this.gate) return;
    const a = (this.gateAt = k ? Math.min(1, (this.gateAt || 0) + dt * 5) : 0);
    this.gate.rotation.x = a * a * (Math.PI / 2 + 0.13);
  }
  /** what marks out a cross-country lap: orange mesh slung between thin poles, and behind it the sponsors' banners */
  _netting(net, runs) {
    const T = this.t,
      mesh = (pos, uv, map, mat) => {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
        g.computeVertexNormals();
        const m = new THREE.Mesh(g, printed({ map, roughness: 0.8, ...mat }));
        m.castShadow = m.receiveShadow = true;
        this.scene.add(m);
        return m;
      };
    const paper = (w, h, draw) => {
        const c = document.createElement('canvas');
        c.width = w;
        c.height = h;
        draw(c.getContext('2d'));
        const t = new THREE.CanvasTexture(c);
        t.colorSpace = THREE.SRGBColorSpace;
        t.anisotropy = 8;
        return t;
      },
      quad = (pos, uv, a, b, c, d, u0, u1, v0, v1) => {
        for (const [p, u, v] of [
          [a, u0, v0],
          [b, u1, v0],
          [c, u1, v1],
          [a, u0, v0],
          [c, u1, v1],
          [d, u0, v1],
        ]) {
          pos.push(...p);
          uv.push(u, v);
        }
      };
    const weave = paper(64, 64, (g) => {
      g.fillStyle = '#e2502b';
      g.fillRect(0, 0, 64, 64);
      g.fillStyle = '#f0683c';
      for (let i = 0; i < 4; i++) g.fillRect(0, i * 16, 64, 4);
      for (let i = 0; i < 4; i++) for (let k = 0; k < 4; k++) g.clearRect(i * 16 + 5, k * 16 + 6, 8, 8);
    });
    weave.wrapS = weave.wrapT = THREE.RepeatWrapping;
    const by = new Map();
    for (const [A, B, s] of net) {
      const key = Math.floor(s / 80);
      if (!by.has(key)) by.set(key, [[], []]);
      const [pos, uv] = by.get(key),
        N = 5,
        len = A.distanceTo(B),
        at = (i, top) => {
          const t = i / N,
            sag = Math.sin(t * Math.PI),
            w = noise(s * 0.7 + i * 0.6, A.z * 0.3) * 0.05 * sag;
          return [
            A.x + (B.x - A.x) * t + w,
            A.y - 0.85 + (B.y - A.y) * t + (top ? 0.56 - sag * (0.07 + 0.05 * noise(s, 3)) : 0.16 - sag * 0.03),
            A.z + (B.z - A.z) * t + w * (top ? 1 : -0.6),
          ];
        };
      for (let i = 0; i < N; i++)
        quad(
          pos,
          uv,
          at(i),
          at(i + 1),
          at(i + 1, 1),
          at(i, 1),
          (s + (i / N) * len) * 3,
          (s + ((i + 1) / N) * len) * 3,
          0,
          1.4,
        );
    }
    for (const [pos, uv] of by.values()) mesh(pos, uv, weave, { alphaTest: 0.5 }); // from afar the holes close up by themselves
    const n = ADS.length;
    const sheet = paper(512, 128 * n, (g) =>
      ADS.forEach(([t, bg, fg, line], i) => {
        const y = i * 128;
        g.fillStyle = bg;
        g.fillRect(0, y, 512, 128);
        g.fillStyle = line;
        g.fillRect(0, y + 112, 512, 7);
        g.fillStyle = fg;
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        let q = 84;
        do g.font = `italic 800 ${q}px "Avenir Next","Segoe UI",sans-serif`;
        while (g.measureText(t).width > 440 && (q -= 3));
        g.fillText(t, 256, y + 58);
      }),
    );
    const posts = [],
      pos = [],
      uv = [];
    for (const o of runs) {
      let was = null;
      for (let s = o.s0; s <= o.s1 + 0.01; s += 3) {
        const p = T.at(s, o.q * (T.width(s) + 1.75)),
          y = T.drawn(p.x, p.z, { s, d: o.q * (T.width(s) + 1.75) }),
          c = { x: p.x, y, z: p.z };
        posts.push(c);
        if (was) {
          const v = 1 - ((o.brand % n) + 1) / n,
            e = 0.004,
            bow = noise(s * 1.3, o.brand) * 0.05,
            mid = [(was.x + c.x) / 2 + bow, (was.y + c.y) / 2, (was.z + c.z) / 2 + bow],
            P = (a, h) => [a.x, a.y + h, a.z],
            M = (h) => [mid[0], mid[1] + h, mid[2]];
          const [L, Q] = o.q > 0 ? [was, c] : [c, was];
          quad(pos, uv, P(L, 0.3), M(0.3), M(1.12), P(L, 1.14), 0, 0.5, v + e, v + 1 / n - e);
          quad(pos, uv, M(0.3), P(Q, 0.3), P(Q, 1.14), M(1.12), 0.5, 1, v + e, v + 1 / n - e);
        }
        was = c;
      }
    }
    if (pos.length) mesh(pos, uv, sheet);
    this.inst(box(0.045, 1.2, 0.045, 0, 0.59, 0, '#c9ced1'), this.propMat, posts, () => {});
  }
  _venue() {
    const T = this.t,
      r = this.rng,
      add = (geos, s, d, ry = 0, y) => {
        const p = T.at(s, d),
          m = new THREE.Mesh(mergeGeometries(geos), this.propMat);
        m.position.set(p.x, y ?? T.ground(p.x, p.z, s), p.z);
        m.rotation.y = p.th + ry;
        m.castShadow = m.receiveShadow = true;
        this.scene.add(m);
        return m;
      };
    const sign = (tex, w, h, parent, x, y, z, ry = 0) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), printed({ map: tex }));
      m.position.set(x, y, z);
      m.rotation.y = ry;
      parent.add(m);
      return m;
    };
    const near = (x, z) => {
      for (let i = -1; i < 2; i++)
        for (let k = -1; k < 2; k++)
          for (const o of T.treeB.get(Math.floor(x / 5) + i + ',' + (Math.floor(z / 5) + k)) || [])
            if ((o.x - x) ** 2 + (o.z - z) ** 2 < ((o.rad || 0.45) + 0.4) ** 2) return true;
      return false;
    };
    const lk = T.course.lake,
      wet = (x, z) => lk && Math.hypot(x - lk.x, z - lk.z) < lk.r * 1.3;
    // start / finish arch; a downhill course has a gate at the top and its arch at the bottom
    const H = T.home;
    if (T.stages.length) {
      this._stageGates(add, sign);
      this._timers(add);
    } else if (T.run) this._gate(add, T.course.kind === 'four');
    const W = T.width(H) + 0.9,
      arch = T.arena
        ? this._towers(add, H, W)
        : add(
            [
              box(0.45, 4.4, 0.5, W, 2.2, 0, '#dc4a38'),
              box(0.45, 4.4, 0.5, -W, 2.2, 0, '#dc4a38'),
              box(W * 2 + 0.45, 0.95, 0.5, 0, 4.5, 0, '#dc4a38'),
            ],
            H,
            0,
          );
    const at = label(T.run ? 'finish' : 'start / finish', { w: 1024, h: 128, bg: '#dc4a38', fg: '#fff8ea', size: 88 });
    if (!T.arena) {
      sign(at, 7, 0.85, arch, 0, 4.5, -0.27, Math.PI);
      sign(at, 7, 0.85, arch, 0, 4.5, 0.27);
    }
    if (!T.course.kind) {
      // lights over the start, boards that count down the last metres, and a balloon you can see from across the valley
      const lamp = (c) => new THREE.MeshStandardMaterial({ color: '#15191b', emissive: c, emissiveIntensity: 0 }),
        dots = mergeGeometries(
          [-1, 1].flatMap((q) =>
            [0, 1, 2].map((i) =>
              new THREE.CylinderGeometry(0.13, 0.13, 0.06, 16)
                .rotateX(Math.PI / 2)
                .translate(q * (1.5 + i * 0.36), 3.72, -0.26),
            ),
          ),
        );
      const board = new THREE.Mesh(box(5.4, 0.46, 0.3, 0, 3.72, -0.05, '#1d2326'), this.propMat);
      arch.add(board);
      this.lamps = ['#ff2a1a', '#2dff5a'].map((c) => lamp(c));
      this.lights = new THREE.Mesh(dots, this.lamps[0]);
      arch.add(this.lights);
      for (const m of [25, 50, 75])
        for (const q of [-1, 1]) {
          const at = T.wrap(H - m),
            b = add([box(0.07, 2.5, 0.07, 0, 1.25, 0, '#c9ced1')], at, q * (T.width(at) + 1.5));
          sign(label(m + ' m', { bg: '#f7f5ef', fg: '#1d3557', size: 60 }), 1.25, 0.5, b, 0, 2.35, -0.05, Math.PI);
        }
      const q = T.samp(T.k, T.wrap(H + 12)) > 0 ? -1 : 1,
        puff = (rings, sx = 1) => {
          const g = new THREE.LatheGeometry(
            rings.map(([y, w]) => new THREE.Vector2(Math.max(w, 0.001), y)),
            24,
          ).toNonIndexed();
          g.scale(sx, 1, sx);
          return g;
        };
      const at = T.wrap(H + 13),
        spot = [q, -q].find((e) => {
          const p = T.at(at, e * (T.width(at) + 6.5));
          return T.free(p.x, p.z, at, 2.5) && !near(p.x, p.z) && !wet(p.x, p.z);
        });
      if (spot) {
        const b = add(
          [
            smoothPaint(
              puff([
                [0, 0.5],
                [0.25, 0.62],
                [1.1, 0.8],
                [1.9, 1.35],
                [2.8, 1.72],
                [3.7, 1.6],
                [4.4, 1.05],
                [4.75, 0.01],
              ]),
              '#f3efe6',
            ),
            smoothPaint(
              puff([
                [2.35, 1.6],
                [2.55, 1.69],
                [2.75, 1.735],
              ]),
              '#dc4a38',
            ),
            smoothPaint(
              puff([
                [0, 0.75],
                [0.16, 0.75],
                [0.2, 0.5],
              ]),
              '#2b3134',
            ),
          ],
          at,
          spot * (T.width(at) + 6.5),
        );
        sign(label('loam', { bg: '#f3efe6', fg: '#1d3557', size: 64 }), 1.5, 0.56, b, 0, 3.35, -1.72, Math.PI);
        T.addSolid(b.position.x, b.position.z, 0.8, 'balloon');
      }
    }
    // the last-lap bell hangs from the arch, high enough to ride under
    const b = (g, c, y) => paint(g.translate(0, y, 0), c),
      side = W - 0.75;
    this.bell = new THREE.Group();
    this.bell.position.set(side, 4.05, 0);
    this.bellAt = -99;
    const bm = new THREE.Mesh(
      mergeGeometries([
        b(new THREE.CylinderGeometry(0.03, 0.03, 0.18, 5), '#3a4144', -0.09),
        b(new THREE.CylinderGeometry(0.09, 0.17, 0.14, 10), '#efb648', -0.22),
        b(new THREE.CylinderGeometry(0.17, 0.22, 0.22, 10), '#e3a634', -0.4),
        b(new THREE.CylinderGeometry(0.22, 0.31, 0.1, 10), '#f3c65c', -0.56),
        b(new THREE.IcosahedronGeometry(0.065, 0), '#3a4144', -0.62),
      ]),
      this.propMat,
    );
    bm.castShadow = true;
    this.bell.add(bm);
    this.bell.visible = !T.arena; // nothing to hang it from between the towers
    arch.add(this.bell);
    // crash mats round the trees that stand in the trail, bright enough to see from far up the hill
    const mats = T.trunks.flatMap((o, i) => {
      const y = T.ground(o.x, o.z, o.s),
        hue = i % 2 ? '#efb648' : '#dc4a38';
      return [
        [0.34, 1.3, 0.6, hue],
        [0.35, 0.22, 0.95, '#f6f1e4'],
      ].map(([q, h, up, c]) => paint(new THREE.CylinderGeometry(q, q, h, 8).translate(o.x, y + up, o.z), c));
    });
    if (mats.length) {
      const m = new THREE.Mesh(mergeGeometries(mats), this.propMat);
      m.castShadow = m.receiveShadow = true;
      this.scene.add(m);
    }
    const line = new Soup();
    for (let i = 0; i < 12; i++)
      for (let k = 0; k < 2; k++) {
        const w = T.width(H) / 12;
        this.strip(
          line,
          H + k * 0.35,
          H + k * 0.35 + 0.35,
          () => -T.width(H) + w + i * 2 * w,
          w,
          0.03,
          (i + k) % 2 ? PAL.white : C('#263230'),
          0.35,
        );
      }
    this.scene.add(line.mesh(this.propMat));
    // tents, helpers and signs in the feed zones
    const people = (this.people = []),
      cloth = ['#dc4a38', '#efb648', '#f6f1e4', '#3c7f8c', '#2f6152', '#e08a3c', '#7a5c8e'];
    const crowd = (s, d, face, helper, y, look) => {
      if (!helper && T.over(s) != null) return;
      const p = T.at(s, d);
      if (!helper && !T.free(p.x, p.z, s, 0.8)) return;
      const q = T.distGrid(p.x, p.z) > Math.abs(d) - 0.8 ? { s, d } : T.nearest(p.x, p.z);
      if (!helper && look === undefined && Math.abs(q.d) < T.width(q.s) + 0.7) return;
      /* helpers belong right at the edge: without them the bottles would hang in the air */ if (
        y === undefined &&
        !helper &&
        (people.some((o) => (o.x - p.x) ** 2 + (o.z - p.z) ** 2 < 0.36) || near(p.x, p.z) || wet(p.x, p.z))
      )
        return;
      people.push({
        x: p.x,
        z: p.z,
        y: y ?? T.drawn(p.x, p.z, q),
        rot: (look ?? p.th + (face > 0 ? -Math.PI / 2 : Math.PI / 2)) + (r() - 0.5) * (helper ? 0.2 : 0.5),
        k: r(),
        helper,
      });
    };
    for (const z of T.zones) {
      const mid = (z.s0 + z.s1) / 2;
      [-6, 1, 8].forEach((o, i) =>
        add(
          [
            [-1.4, -1.4],
            [1.4, -1.4],
            [-1.4, 1.4],
            [1.4, 1.4],
          ]
            .map(([x, q]) => box(0.1, 2.3, 0.1, x, 1.15, q, '#f6f1e4'))
            .concat([
              paint(
                new THREE.ConeGeometry(2.35, 1.1, 4).rotateY(Math.PI / 4).translate(0, 2.8, 0),
                ['#dc4a38', '#f6f1e4', '#3c7f8c'][i],
              ),
              box(2.2, 0.06, 0.7, 0, 0.78, 0, '#c9a06a'),
              ...[-1, 1].flatMap((q) => [box(0.06, 0.78, 0.6, q * 1, 0.39, 0, '#a98452')]),
              ...[0, 1, 2, 3].map((k) =>
                box(
                  k % 2 ? 0.06 : 3.36,
                  0.24,
                  k % 2 ? 3.36 : 0.06,
                  [0, 1.65, 0, -1.65][k],
                  2.24,
                  [1.65, 0, -1.65, 0][k],
                  ['#f6f1e4', '#dc4a38', '#f6f1e4'][i],
                ),
              ),
              ...[-0.8, -0.55, -0.3].map((q) =>
                paint(new THREE.CylinderGeometry(0.06, 0.06, 0.24, 6).translate(q, 0.93, 0), '#4fb6d8'),
              ),
              box(0.5, 0.16, 0.34, 0.5, 0.89, 0, '#efb648'),
              box(0.7, 0.44, 0.45, 1.1, 0.22, 1, '#3c7f8c'),
              box(0.72, 0.08, 0.47, 1.1, 0.46, 1, '#f6f1e4'),
            ]),
          mid + o,
          z.side * (T.width(mid) + 5.2),
        ),
      );
      const b = add([box(0.12, 3.2, 0.12, 0, 1.6, 0, '#f6f1e4')], z.s0, z.side * (T.width(z.s0) + 1.2));
      sign(label('feed + tech', { bg: '#3c7f8c', fg: '#fff8ea' }), 2.2, 0.82, b, 0, 3, -0.08, Math.PI);
      for (const it of T.items.filter((i) => i.zone === z)) {
        crowd(it.s, it.d + z.side * 0.85, z.side, true);
        it.by = people[people.length - 1];
      }
      for (let i = 0; i < 44; i++)
        crowd(lerp(z.s0 - 6, z.s1 + 6, r()), -z.side * (T.width(mid) + 1.6 + r() * 3), -z.side);
      const ln = new Soup();
      for (const e of [z.s0, z.s1]) this.strip(ln, e, e + 0.25, () => 0, T.width(e), 0.03, C('#3c7f8c'), 0.25);
      this.scene.add(ln.mesh(this.propMat));
    }
    if (T.course.stands)
      for (const o of [10, 26, 42]) {
        const sd = -T.roomy(26); // the open side // stadium seating facing the start straight
        const D = -sd * (T.width(o) + 6.4),
          p = T.at(o, D),
          y = T.ground(p.x, p.z, o),
          g = [];
        for (let k = 0; k < 5; k++)
          g.push(box(1.25, 0.45 + k * 0.5, 14, -k * 1.2, (0.45 + k * 0.5) / 2, 0, k % 2 ? '#d5d2c8' : '#c3c0b6'));
        g.push(box(0.2, 5.6, 14, -5.6, 2.8, 0, '#3c7f8c'), box(6.6, 0.16, 14, -2.6, 5.6, 0, '#dc4a38'));
        for (const q of [-6.8, 6.8]) g.push(box(0.14, 5.6, 0.14, 0.4, 2.8, q, '#f6f1e4'));
        add(g, o, D, sd > 0 ? 0 : Math.PI, y);
        for (let k = 0; k < 5; k++) {
          for (let i = 0; i < 9; i++)
            if (r() < 0.96) crowd(o - 6 + i * 1.5 + r() * 0.4, D - sd * k * 1.2, -sd, false, y + 0.45 + k * 0.5);
        }
        for (let q = -6; q <= 6; q += 3) {
          const e = T.at(o + q, D);
          T.addSolid(e.x, e.z, 1.7, 'grandstand');
        }
      }
    for (const f of T.features)
      if (f.gates)
        for (let s = f.s0, i = 0; s < f.s1; s += 6, i++) {
          const q = i % 2 ? 1 : -1;
          add(
            [
              box(0.07, 1.7, 0.07, 0, 0.85, 0, '#f6f1e4'),
              box(0.05, 0.6, 0.75, 0, 1.4, 0.38, q > 0 ? '#dc4a38' : '#3b78c4'),
            ],
            s,
            q * (T.width(s) + 0.55),
          );
        }
    for (let i = 0; i < 240; i++) {
      const q = i % 2 ? 1 : -1,
        s = (T.run && i % 3 ? H - 20 : 0) - 24 + r() * (T.run ? 40 : 66);
      crowd(s, q * (T.width(s) + 1.9 + r() * 3.6), q);
    }
    // the finish arena: people packed four deep all the way round, everyone looking in
    if (T.arena)
      for (const [out, full] of [
        [2, 0.95],
        [2.7, 0.9],
        [3.4, 0.75],
        [4.2, 0.5],
      ]) {
        const e = T.arena.r + out;
        for (let a = -RING; a < RING; a += 0.72 / e) {
          if (r() > full) continue;
          const s = T.arena.s + e * Math.cos(a),
            d = e * Math.sin(a) + (r() - 0.5) * 0.2,
            p = T.at(s, d);
          crowd(s, d, 1, false, undefined, Math.atan2(T.arena.x - p.x, T.arena.z - p.z));
        }
      }
    for (const f of T.features)
      if (['rocks', 'jump', 'double', 'drop', 'roots'].includes(f.type) && !f.light)
        for (let i = 0; i < (f.type === 'roots' ? 10 : 24); i++) {
          const s = lerp(f.s0, f.s1 + 5, r()),
            q = T.samp(T.edgeM, s) > 0.05 ? -T.edge.side : r() < 0.5 ? 1 : -1;
          crowd(s, q * (T.width(s) + 2.5 + r() * 3), q);
        }
    const xco = !T.course.kind,
      runs = [];
    if (xco) {
      // long printed banners on the outside of the bends and beside everything worth watching, with people three deep behind them
      for (const q of [-1, 1]) {
        let a = null;
        for (let s = 0; s <= T.L; s += 3) {
          const k = T.samp(T.k, s),
            z = T.zoneAt(s),
            arena = s < 70 || s > T.L - 60,
            show =
              s < T.L - 2 &&
              !(z && z.side === q) &&
              T.samp(T.edgeM, s) < 0.05 &&
              T.over(s) == null &&
              T.deck(s) < 0.15 &&
              !T.gone(s) &&
              T.free(T.at(s, q * (T.width(s) + 1.8)).x, T.at(s, q * (T.width(s) + 1.8)).z, s, 0.5) &&
              (arena ||
                (Math.abs(k) > 0.035 && Math.sign(k) === -q) ||
                T.features.some(
                  (f) =>
                    ['rocks', 'jump', 'double', 'drop', 'steps'].includes(f.type) &&
                    !f.light &&
                    s > f.s0 - 9 &&
                    s < f.s1 + 12 &&
                    q === (Math.floor(f.s0) % 2 ? 1 : -1),
                ));
          if (show) a ??= s;
          else if (a !== null) {
            if (s - a > 8) runs.push({ q, s0: a, s1: s - 3, arena, brand: runs.length });
            a = null;
          }
        }
      }
      T.fences = runs;
      for (const o of runs)
        for (const [out, full] of o.arena
          ? [
              [2.35, 0.62],
              [3, 0.4],
            ]
          : [
              [2.35, 0.86],
              [2.98, 0.6],
              [3.6, 0.3],
            ])
          for (let s = o.s0; s < o.s1; s += 0.64)
            if (r() < full * (0.72 + 0.5 * noise(s / 9 + o.brand * 5, out)))
              crowd(s, o.q * (T.width(s) + out + r() * 0.22), o.q);
    }
    // and little groups who walked out to a spot of their own
    for (let s = 45; s < (T.run || T.L - 30); s += 13 + r() * 17) {
      const e = T.samp(T.edgeM, s) > 0.05,
        q = e ? -T.edge.side : r() < 0.5 ? 1 : -1;
      for (let i = 0, n = 1 + Math.floor(r() * 5); i < n; i++)
        crowd(s + r() * 3.5, q * (T.width(s) + 2.3 + r() * 1.8), q);
    }
    // bodies turned from soft rings instead of boxes; the shoulders and hands stay where the arms swing from
    const body = (rings, c, sq = 1, n = 12) => {
        const g = new THREE.LatheGeometry(
          rings.map(([y, w]) => new THREE.Vector2(Math.max(w, 0.0001), y)),
          n,
        ).toNonIndexed();
        g.scale(1, 1, sq);
        return smoothPaint(g, c);
      },
      ball = (q, x, y, z, c, sx = 1, sy = 1, sz = 1) =>
        smoothPaint(
          new THREE.IcosahedronGeometry(q, q > 0.09 ? 2 : q > 0.03 ? 1 : 0).scale(sx, sy, sz).translate(x, y, z),
          c,
        ),
      shift = (g, x, y, z) => g.translate(x, y, z);
    const leg = (x, c) => [
      shift(
        body(
          [
            [0, 0.052],
            [0.12, 0.055],
            [0.4, 0.07],
            [0.46, 0.072],
            [0.74, 0.092],
            [0.86, 0.1],
            [0.88, 0],
          ],
          c,
          1.05,
          9,
        ),
        x,
        0,
        0,
      ),
      ball(0.062, x, 0.035, 0.055, '#2b3134', 0.85, 0.62, 2),
    ];
    const shirt = mergeGeometries([
        body(
          [
            [0.78, 0.17],
            [0.84, 0.178],
            [1.0, 0.17],
            [1.16, 0.2],
            [1.28, 0.215],
            [1.36, 0.175],
            [1.4, 0.075],
            [1.41, 0],
          ],
          '#ffffff',
          0.62,
          14,
        ),
        ball(0.07, 0.2, 1.32, 0, '#ffffff'),
        ball(0.07, -0.2, 1.32, 0, '#ffffff'),
      ]),
      legs = mergeGeometries([
        ...leg(-0.09, '#ffffff'),
        ...leg(0.09, '#eeeeee'),
        body(
          [
            [0.76, 0],
            [0.77, 0.165],
            [0.9, 0.172],
            [0.91, 0],
          ],
          '#eeeeee',
          0.68,
          14,
        ),
      ]),
      rest = mergeGeometries([
        body(
          [
            [1.36, 0.052],
            [1.48, 0.05],
          ],
          '#eadfd8',
          1,
          9,
        ),
        ball(0.1, 0, 1.612, -0.004, '#ffffff', 0.9, 1.12, 1.03),
        ball(0.074, 0, 1.55, 0.024, '#ffffff', 0.88, 0.92, 0.98),
        ball(0.016, 0, 1.592, 0.106, '#f0cfc0', 0.8, 1.5, 1),
        ball(0.017, 0, 1.545, 0.088, '#b87468', 1.35, 0.4, 0.6),
        ...[-1, 1].flatMap((q) => [
          ball(0.012, q * 0.035, 1.622, 0.089, '#241d1b', 1, 0.8, 0.6),
          ball(0.017, q * 0.035, 1.643, 0.091, '#5a4438', 1.3, 0.28, 0.5),
          ball(0.022, q * 0.092, 1.6, -0.004, '#f0cfc0', 0.5, 1.1, 0.8),
        ]),
      ]),
      SKIN = ['#e8b795', '#dba380', '#c98d68', '#a66f4c', '#7d5138', '#f0c6a8', '#5e3d2c'],
      TROUSERS = ['#434e59', '#2f3640', '#6f6550', '#3c4a63', '#8a8272', '#5a3f38', '#22262b', '#51603f'],
      skinned = (o, m, c) => {
        stand(o, m);
        c.set(SKIN[Math.floor(o.k * 83) % SKIN.length]);
      },
      trousered = (o, m, c) => {
        stand(o, m);
        c.set(TROUSERS[Math.floor(o.k * 59) % TROUSERS.length]);
      };
    const stand = (o, m) => {
      m.rotation.y = o.rot;
      m.scale.setScalar(o.helper ? 1 : 0.92 + o.k * 0.2);
    };
    const fans = people.filter((p) => !p.helper),
      helpers = people.filter((p) => p.helper),
      dress = (o, m, c) => {
        stand(o, m);
        c.set(o.helper ? '#efb648' : cloth[Math.floor(o.k * cloth.length)]);
      };
    const near2 = [],
      show = (geo, mat, list, set) => near2.push({ geo, mat, list, set, cast: set === dress || set === trousered }); // a body and a pair of legs make the whole shadow
    show(rest, this.fanMat, fans, skinned);
    show(legs, this.fanMat, fans, trousered);
    this.inst(legs, this.propMat, helpers, trousered);
    show(shirt, this.fanMat, fans, dress);
    this.inst(rest, this.propMat, helpers, skinned);
    this.inst(shirt, this.propMat, helpers, dress);
    show(
      mergeGeometries(
        [0.25, -0.25].flatMap((x) => [
          shift(
            body(
              [
                [1.0, 0],
                [1.005, 0.046],
                [1.2, 0.054],
                [1.34, 0.062],
                [1.38, 0],
              ],
              '#ffffff',
              1,
              9,
            ),
            x,
            0,
            0,
          ),
        ]),
      ),
      this.armMat,
      fans,
      dress,
    );
    show(
      mergeGeometries(
        [0.25, -0.25].flatMap((x) => [
          shift(
            body(
              [
                [0.78, 0.03],
                [0.84, 0.032],
                [0.98, 0.042],
                [1.06, 0.04],
              ],
              '#ffffff',
              1,
              8,
            ),
            x,
            0,
            0,
          ),
          ball(0.042, x, 0.75, 0, '#ffffff', 0.7, 1.35, 1),
        ]),
      ),
      this.armMat,
      fans,
      skinned,
    );
    const hair = ['#3b2a22', '#6b4630', '#c99a55', '#1f2426', '#8f8a84', '#a9512f']; // hair, or a cap or bobble hat in some other colour, and a few rucksacks
    show(
      mergeGeometries([
        ball(0.115, 0, 1.655, -0.018, '#ffffff', 0.96, 0.98, 1.02),
        ball(0.09, 0, 1.58, -0.05, '#e6e6e6', 1, 1.1, 0.8),
      ]),
      this.fanMat,
      people.filter((p) => !p.helper && (p.k * 41) % 1 < 0.5),
      (o, m, c) => {
        stand(o, m);
        c.set(hair[Math.floor(o.k * 71) % hair.length]);
      },
    );
    const peak = mergeGeometries([
        body(
          [
            [1.655, 0.112],
            [1.7, 0.11],
            [1.74, 0.085],
            [1.76, 0],
          ],
          '#ffffff',
          1.05,
          12,
        ),
        shift(
          body(
            [
              [1.66, 0],
              [1.662, 0.085],
              [1.672, 0.085],
              [1.676, 0],
            ],
            '#dadada',
            1.1,
            12,
          ),
          0,
          0,
          0.1,
        ),
      ]),
      capped = (o, m, c) => {
        stand(o, m);
        c.set(o.helper ? '#3c7f8c' : cloth[Math.floor(o.k * 67) % cloth.length]);
      };
    show(
      peak,
      this.fanMat,
      fans.filter((p) => (p.k * 41) % 1 >= 0.5),
      capped,
    );
    this.inst(peak, this.propMat, helpers, capped);
    show(
      mergeGeometries([
        ball(0.2, 0, 1.12, -0.17, '#ffffff', 0.82, 1.12, 0.55),
        ball(0.12, 0, 1.04, -0.26, '#cfcfcf', 1, 0.7, 0.5),
      ]),
      this.fanMat,
      people.filter((p) => !p.helper && (p.k * 29) % 1 < 0.25),
      (o, m, c) => {
        stand(o, m);
        c.set(cloth[Math.floor(o.k * 37) % cloth.length]);
      },
    );
    const pick = (a, b) =>
      fans.filter((p) => {
        const u = (p.k * 97) % 1;
        return u >= a && u < b;
      }); // some brought flags, some brought cowbells
    show(
      mergeGeometries([
        box(0.03, 0.95, 0.03, 0.27, 0.3, 0, '#f6f1e4'),
        box(0.03, 0.36, 0.56, 0.27, 0.02, 0.3, '#ffffff'),
      ]),
      this.armMat,
      pick(0, 0.13),
      (o, m, c) => {
        stand(o, m);
        c.set(cloth[Math.floor(o.k * 53) % cloth.length]);
      },
    );
    show(
      paint(new THREE.CylinderGeometry(0.06, 0.1, 0.17, 5).translate(0.27, 0.64, 0), '#efb648'),
      this.armMat,
      pick(0.13, 0.3),
      stand,
    );
    {
      // seen from further off: the same people in far fewer pieces
      const far = [],
        plainly = (geo, mat, set, list = fans) => far.push({ geo, mat, list, set }),
        lump = (q, x, y, z, c, sx = 1, sy = 1, sz = 1) =>
          smoothPaint(new THREE.IcosahedronGeometry(q, 0).scale(sx, sy, sz).translate(x, y, z), c);
      plainly(
        body(
          [
            [0.78, 0.17],
            [1.2, 0.21],
            [1.36, 0.17],
            [1.41, 0],
          ],
          '#ffffff',
          0.62,
          6,
        ),
        this.fanMat,
        dress,
      );
      plainly(
        mergeGeometries(
          [-0.09, 0.09].map((x) =>
            shift(
              body(
                [
                  [0, 0.055],
                  [0.88, 0.1],
                ],
                '#f4f4f4',
                1.05,
                4,
              ),
              x,
              0,
              0,
            ),
          ),
        ),
        this.fanMat,
        trousered,
      );
      plainly(lump(0.125, 0, 1.6, 0, '#ffffff', 0.9, 1.15, 1), this.fanMat, skinned);
      plainly(lump(0.13, 0, 1.67, -0.02, '#ffffff', 1, 0.8, 1.02), this.fanMat, (o, m, c) => {
        stand(o, m);
        c.set(
          (o.k * 41) % 1 < 0.5 ? hair[Math.floor(o.k * 71) % hair.length] : cloth[Math.floor(o.k * 67) % cloth.length],
        );
      });
      plainly(
        mergeGeometries(
          [0.25, -0.25].map((x) =>
            shift(
              body(
                [
                  [0.75, 0.036],
                  [1.36, 0.06],
                ],
                '#ffffff',
                1,
                4,
              ),
              x,
              0,
              0,
            ),
          ),
        ),
        this.armMat,
        dress,
      );
      plainly(
        box(0.03, 0.36, 0.56, 0.27, 0.02, 0.3, '#ffffff'),
        this.armMat,
        (o, m, c) => {
          stand(o, m);
          c.set(cloth[Math.floor(o.k * 53) % cloth.length]);
        },
        pick(0, 0.13),
      );
      this.patch(16, 22, near2, far, 130);
    }
    this.inst(
      shift(
        body(
          [
            [0, 0.034],
            [0.3, 0.045],
            [0.55, 0.055],
            [0.58, 0],
          ],
          '#ffffff',
          1,
          8,
        ).rotateX(-Math.PI / 2),
        0.17,
        1.28,
        0.62,
      ),
      this.propMat,
      helpers,
      skinned,
    );
    this.inst(
      mergeGeometries([
        ball(0.045, 0.17, 1.28, 0.63, '#ffffff', 1, 1.1, 1),
        shift(
          body(
            [
              [0.78, 0.03],
              [0.84, 0.032],
              [0.98, 0.042],
              [1.06, 0.04],
            ],
            '#ffffff',
            1,
            8,
          ),
          -0.25,
          0,
          0,
        ),
        ball(0.042, -0.25, 0.75, 0, '#ffffff', 0.7, 1.35, 1),
      ]),
      this.propMat,
      helpers,
      skinned,
    );
    this.inst(
      mergeGeometries([
        shift(
          body(
            [
              [1.0, 0],
              [1.005, 0.046],
              [1.2, 0.054],
              [1.34, 0.062],
              [1.38, 0],
            ],
            '#ffffff',
            1,
            9,
          ),
          -0.25,
          0,
          0,
        ),
        shift(
          body(
            [
              [0, 0],
              [0.005, 0.056],
              [0.2, 0.062],
              [0.3, 0],
            ],
            '#ffffff',
            1,
            9,
          ).rotateX(-Math.PI / 2),
          0.18,
          1.28,
          0.3,
        ),
      ]),
      this.propMat,
      helpers,
      dress,
    );
    // pick-ups
    this._posts(rest, legs, shirt, peak);
    // what the helpers hold out: a drinking bottle, or a bar in its wrapper, gripped at the bottom end
    const bottle = body(
        [
          [-0.05, 0],
          [-0.05, 0.04],
          [0.02, 0.042],
          [0.05, 0.036],
          [0.07, 0.042],
          [0.13, 0.042],
          [0.145, 0.036],
        ],
        '#4fb6d8',
        1,
        14,
      ),
      top = body(
        [
          [0.143, 0.038],
          [0.165, 0.037],
          [0.175, 0.014],
          [0.2, 0.013],
          [0.204, 0],
        ],
        '#f6f1e4',
        1,
        12,
      ),
      water = mergeGeometries([bottle, top]),
      snack = mergeGeometries([
        box(0.055, 0.17, 0.024, 0, 0.06, 0, '#f0a92e'),
        box(0.057, 0.05, 0.026, 0, 0.06, 0, '#dc4a38'),
        box(0.05, 0.018, 0.008, 0, 0.152, 0, '#f6d58a'),
        box(0.05, 0.018, 0.008, 0, -0.032, 0, '#f6d58a'),
      ]);
    const held = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.35,
      emissive: '#554433',
      emissiveIntensity: 0.25,
    });
    this.items = T.items.map((it) => {
      const m = new THREE.Mesh(it.kind === 'water' ? water : snack, held),
        o = it.by,
        c = Math.cos(o.rot),
        k = Math.sin(o.rot);
      m.scale.setScalar(1.25);
      m.position.set(o.x + 0.17 * c + 0.63 * k, o.y + 1.29, o.z - 0.17 * k + 0.63 * c);
      m.rotation.y = o.rot;
      m.castShadow = true;
      this.scene.add(m);
      return { it, m };
    });
    // course tape: stakes and ribbon on outsides of corners and through the arena
    const stakes = [],
      tape = [],
      boards = [],
      net = [],
      woods = (s) =>
        !xco && T.features.some((f) => f.type === 'roots' && s > f.s0 - 4 && s < f.s1 + 6 && f.s1 - f.s0 > 8),
      X = new THREE.Vector3(0, 0, 1),
      v = new THREE.Vector3();
    let last = {};
    for (let s = 0; s < T.L; s += 3)
      for (const q of [-1, 1]) {
        const k = T.samp(T.k, s),
          want =
            !(T.arena && s > T.run + 7 && s < T.arena.s + T.arena.r + 12) && // the arena has a ring of its own
            (xco
              ? noise(s / 34, q * 9) > -0.5
              : T.pegs.length || T.stages.length
                ? s < 14 || Math.abs(s - T.run) < 16 || s > T.L - 45 // poles mark the rest of a downhill, and an enduro is just a path through the woods
                : s < Math.max(95, T.run + 10) ||
                  s > T.L - 45 ||
                  (T.course.kind !== 'down' && Math.abs(k) > 0.045 && Math.sign(k) === -q) ||
                  (T.samp(T.edgeM, s) > 0.4 && q === T.edge.side) ||
                  (woods(s) && q === (Math.floor(s / 40) % 2 ? 1 : -1))) &&
            !(xco && T.gone(s)) &&
            !(T.zoneAt(s) && T.zoneAt(s).side === q);
        const p = T.at(s, q * (T.width(s) + (woods(s) ? 2.5 : 1.25)));
        if (!want || T.over(s) != null || T.deck(s) > 0.15 || !T.free(p.x, p.z, s, 0.3)) {
          last[q] = null;
          continue;
        }
        const y = T.drawn(p.x, p.z),
          c = new THREE.Vector3(p.x, y + 0.85, p.z);
        stakes.push({ x: p.x, z: p.z, y });
        if (xco) {
          if (last[q]) net.push([last[q], c, s]);
          last[q] = c;
          continue;
        }
        if (last[q] && (s < 60 || Math.abs(s - T.run) < 45 || s > T.L - 45 || woods(s))) boards.push([last[q], c]);
        if (last[q] && !T.pegs.length)
          for (let i = 0; i < 4; i++) {
            const A = last[q].clone().lerp(c, i / 4),
              B = last[q].clone().lerp(c, (i + 1) / 4);
            tape.push({ x: (A.x + B.x) / 2, y: (A.y + B.y) / 2, z: (A.z + B.z) / 2, A, B, i });
          }
        last[q] = c;
      }
    if (T.arena) {
      let was = null;
      for (let a = -RING, n = Math.ceil((2 * RING * T.arena.r) / 2.6), i = 0; i <= n; i++) {
        const b = a + (2 * RING * i) / n,
          e = T.arena.r + 0.9,
          p = T.at(T.arena.s + e * Math.cos(b), e * Math.sin(b)),
          y = T.drawn(p.x, p.z),
          c = new THREE.Vector3(p.x, y + 0.85, p.z);
        stakes.push({ x: p.x, z: p.z, y });
        if (was) boards.push([was, c]);
        was = c;
      }
    }
    this.inst(
      xco ? box(0.028, 0.74, 0.028, 0, 0.35, 0, '#2c3033') : box(0.06, 0.95, 0.06, 0, 0.47, 0, '#ffffff'),
      this.propMat,
      stakes,
      () => {},
    );
    if (xco) this._netting(net, runs);
    else
      this.inst(
        box(0.02, 0.1, 1, 0, 0, 0, '#ffffff'),
        this.propMat,
        tape,
        (o, m, c) => {
          v.copy(o.B).sub(o.A);
          m.scale.z = v.length();
          m.quaternion.setFromUnitVectors(X, v.normalize());
          c.copy(o.i % 2 ? PAL.red : PAL.white);
        },
        { cast: false },
      );
    if (!xco) {
      // printed barrier banners hung below the tape, following the ground
      const cv = document.createElement('canvas');
      cv.width = 512;
      cv.height = 128;
      const g = cv.getContext('2d');
      g.fillStyle = '#2c5f9e';
      g.fillRect(0, 0, 512, 128);
      g.fillStyle = '#f0c14a';
      g.fillRect(0, 100, 512, 10);
      g.fillStyle = '#dc4a38';
      g.fillRect(0, 110, 512, 18);
      g.fillStyle = '#fff8ea';
      g.font = 'italic 800 78px "Avenir Next","Segoe UI",sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(BANNER[T.course.kind] || 'LOAM MTB', 256, 54, 470);
      const t = new THREE.CanvasTexture(cv);
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 4;
      const pos = [],
        uv = [];
      for (const [A, B] of boards)
        for (const [P, Q, u, w] of [
          [A, B, 0, 1],
          [B, A, 0, 1],
        ]) {
          const lift = P === A ? 0 : 0.004;
          for (const [e, y, a, b] of [
            [P, -0.79, u, 0],
            [Q, -0.79, w, 0],
            [Q, -0.1, w, 1],
            [P, -0.79, u, 0],
            [Q, -0.1, w, 1],
            [P, -0.1, u, 1],
          ]) {
            pos.push(e.x, e.y + y + lift, e.z);
            uv.push(a, b);
          }
        }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      geo.computeVertexNormals();
      const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: t }));
      m.castShadow = m.receiveShadow = true;
      this.scene.add(m);
    }
    if (T.pegs.length) this._markers();
    // a "!" on both sides, far enough ahead to brake for what is coming
    const warn = label('!', { w: 128, h: 128, size: 118, bg: '#ffd23c', fg: '#20302f' });
    let warned = -99;
    for (const f of T.features.filter(dangerous).sort((a, b) => a.s0 - b.s0)) {
      const s = f.s0 - 22;
      if ((T.run && s < 4) || s - warned < 14) continue; // one warning does for two close together
      warned = s;
      for (const q of [-1, 1]) {
        const d = q * (T.width(s) + 1.3),
          p = T.at(s, d);
        if (near(p.x, p.z) || T.samp(T.bridgeM, s) > 0.1) continue;
        sign(warn, 0.62, 0.62, add([box(0.07, 1.5, 0.07, 0, 0.75, 0, '#8d6b4a')], s, d), 0, 1.55, -0.06, Math.PI);
      }
    }
    // marker boards just ahead of each feature
    for (const f of T.features) {
      if (f.type === 'camber') continue;
      if (f.quiet) continue;
      const s = f.s0 - 5,
        q = f.type === 'edge' ? f.side : T.samp(T.edgeM, s) > 0.05 ? -T.edge.side : T.samp(T.k, s) > 0 ? -1 : 1,
        b = add(
          [box(0.08, 1.5, 0.08, -0.55, 0.75, 0, '#8d6b4a'), box(0.08, 1.5, 0.08, 0.55, 0.75, 0, '#8d6b4a')],
          s,
          q * (T.width(s) + 1.9),
        );
      sign(
        label(f.label.split(':')[0], {
          bg: f.type === 'drop' || f.type === 'edge' ? '#dc4a38' : '#efb648',
          fg: f.type === 'drop' || f.type === 'edge' ? '#fff8ea' : '#20302f',
        }),
        1.5,
        0.56,
        b,
        0,
        1.35,
        -0.06,
        Math.PI,
      );
    }
  }
  /** Downhill: lime poles along both edges, and padded blocks inside the corners, their arrows pointing back at the trail */
  _markers() {
    const T = this.t,
      lime = '#c3e53a',
      tube = (r, h, y, c) => smoothPaint(new THREE.CylinderGeometry(r, r, h, 8).translate(0, y, 0), c);
    const pole = mergeGeometries([
        tube(0.028, 0.14, 0.04, '#23282b'),
        tube(0.046, 0.3, 0.26, lime),
        tube(0.03, 0.12, 0.46, '#5fd04a'),
        tube(0.046, 0.46, 0.74, lime),
      ]),
      groups = new Map();
    for (const p of T.pegs) {
      const k = Math.floor(p.s / 60);
      groups.set(k, [...(groups.get(k) || []), p]);
    }
    this.poles = []; // each keeps its own place in a mesh, so that one can bend without the others
    for (const list of groups.values()) {
      const m = new Swarm(pole, this.propMat, list.length),
        paint = pole.attributes.color.array;
      list.forEach((p, i) => m.geometry.attributes.color.array.set(paint, i * paint.length)); // every pole in its own colours
      m.castShadow = m.receiveShadow = true;
      list.forEach((p, i) => {
        const o = { p, m, i, y: T.drawn(p.x, p.z), seen: p.hit?.n || 0, at: -9 };
        this.poles.push(o);
        this._pole(o, 0);
      });
      m.geometry.computeBoundingSphere();
      m.geometry.boundingSphere.radius += 1; // room to bend
      m.frustumCulled = true;
      this.scene.add(m);
      this.small.push({ m, c: m.geometry.boundingSphere, reach: 110 });
      this.casts.push({ m, c: m.geometry.boundingSphere, reach: 60 });
    }
    const { wide: W, high: H } = PAD,
      face = (way) => {
        const c = document.createElement('canvas');
        c.width = 512;
        c.height = 256;
        const g = c.getContext('2d');
        g.fillStyle = '#23283f';
        g.fillRect(0, 0, 512, 256);
        g.save();
        if (way < 0) {
          g.translate(512, 0);
          g.scale(-1, 1);
        } // drawn pointing right, to the trail beside a left-hander; turned over for the other way
        g.fillStyle = lime;
        g.beginPath();
        for (const [x, y] of [
          [270, 0],
          [380, 0],
          [500, 128],
          [380, 256],
          [150, 256],
          [262, 150],
          [330, 150],
          [330, 128],
        ])
          g.lineTo(x, y);
        g.closePath();
        g.fill();
        g.restore();
        g.fillStyle = '#fff8ea';
        g.font = '800 64px "Avenir Next","Segoe UI",sans-serif';
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillText('LOAM', way < 0 ? 382 : 130, 80, 210);
        const t = new THREE.CanvasTexture(c);
        t.colorSpace = THREE.SRGBColorSpace;
        t.anisotropy = 8;
        return new THREE.MeshStandardMaterial({ map: t, roughness: 0.8 });
      };
    const pad = new THREE.MeshStandardMaterial({ color: '#23283f', roughness: 0.85 }),
      geo = new THREE.BoxGeometry(W, H, 0.42),
      mats = { 1: face(1), '-1': face(-1) };
    for (const a of T.arrows) {
      const m = new THREE.Mesh(geo, [pad, pad, pad, pad, pad, mats[a.way]]); // its back is towards +z, the way the rider is going
      m.position.set(a.x, T.drawn(a.x, a.z) + H / 2 - 0.04, a.z);
      m.rotation.y = a.th;
      m.castShadow = m.receiveShadow = true;
      this.scene.add(m);
    }
  }
  /** stands pole `o` up, leaning by `a` (rad) the way it was hit */
  _pole(o, a) {
    const { p } = o,
      d = (this.pole ||= new THREE.Object3D()),
      h = p.hit || { x: 0, z: 0 };
    d.position.set(p.x, o.y, p.z);
    d.rotation.set(Math.sin(p.s * 7.3) * 0.05 + h.z * a, 0, Math.cos(p.s * 3.1) * 0.05 - h.x * a);
    d.updateMatrix();
    o.m.setMatrixAt(o.i, d.matrix);
    o.m.instanceMatrix.needsUpdate = true;
  }
  /** poles that were hit whip over, then swing to a stop */
  _poles(time) {
    for (const o of this.poles || []) {
      if (o.p.hit && o.seen !== o.p.hit.n) {
        o.seen = o.p.hit.n;
        o.at = time;
      }
      const t = time - o.at;
      if (t < 0 || t > 2.2) {
        if (o.at > 0) this._pole(o, 0);
        o.at = -9;
        continue;
      }
      this._pole(
        o,
        (0.5 + 0.8 * o.p.hit.k) * Math.min(1, t / 0.05) * Math.exp(-2.6 * t) * Math.cos(Math.max(0, t - 0.05) * 15),
      );
    }
  }
  _landmarks() {
    const T = this.t,
      c = T.course,
      put = (geos, x, y, z, ry = 0) => {
        const m = new THREE.Mesh(mergeGeometries(geos), this.propMat);
        m.position.set(x, y, z);
        m.rotation.y = ry;
        m.castShadow = m.receiveShadow = true;
        this.scene.add(m);
        return m;
      };
    if (c.lake) {
      const { x, z, r, y } = c.lake,
        w = new THREE.Mesh(
          paint(new THREE.CircleGeometry(r * 1.4, 28).rotateX(-Math.PI / 2), '#4f97ad'),
          new THREE.MeshStandardMaterial({
            color: '#3c5250',
            roughness: 0.07,
            metalness: 0.6,
            transparent: true,
            opacity: 0.94,
          }),
        );
      w.position.set(x, y, z);
      w.receiveShadow = true;
      this.scene.add(w);
    }
    for (const [x, z, ry, kind] of c.huts || []) {
      const L = kind === 'lodge' ? 15 : 8,
        wall = kind === 'stone' ? '#a49c92' : kind === 'lodge' ? '#8a5f42' : '#a8754c',
        base = kind === 'stone' ? '#8f877e' : '#d9d2c4',
        roof = kind === 'stone' ? '#6b6a6c' : kind === 'lodge' ? '#3d6a58' : '#7a4836',
        D = 6;
      const g = [box(L, 3.4, D, 0, 0.7, 0, base), box(L * 0.98, 1.7, D * 0.98, 0, 3.2, 0, wall)],
        slope = Math.atan2(2.2, D / 2 + 0.7);
      for (const q of [-1, 1])
        g.push(paint(new THREE.BoxGeometry(L + 1.4, 0.22, 4.4).rotateX(q * slope).translate(0, 5.1, q * 1.75), roof));
      for (const q of [-1, 1]) {
        const tri = new THREE.BufferGeometry();
        tri.setAttribute(
          'position',
          new THREE.Float32BufferAttribute(
            [
              q * L * 0.49,
              4,
              -D * 0.49,
              q * L * 0.49,
              4,
              D * 0.49,
              q * L * 0.49,
              6,
              0,
              q * L * 0.49,
              4,
              D * 0.49,
              q * L * 0.49,
              4,
              -D * 0.49,
              q * L * 0.49,
              6,
              0,
            ],
            3,
          ),
        );
        tri.computeVertexNormals();
        g.push(paint(tri, wall));
        for (let i = 0; i < Math.floor(L / 2.2); i++)
          g.push(box(0.9, 1, 0.1, -L / 2 + 1.5 + i * 2.1, 1.5, q * (D / 2 + 0.02), '#2f4a55'));
      }
      put(g, x, T.terrain(x, z), z, ry);
      for (let i = -L / 2; i <= L / 2; i += 2.5)
        T.addSolid(x + Math.cos(ry) * i, z - Math.sin(ry) * i, 3.2, 'building');
    }
    const r = makeRng(5),
      scatter = (n, a, b, ok = () => true) => {
        const g = T.grid,
          o = [];
        for (let i = 0; i < n * 40 && o.length < n; i++) {
          const x = g.x0 + 15 + r() * (g.nx * g.cell - 30),
            z = g.z0 + 15 + r() * (g.nz * g.cell - 30),
            d = T.distGrid(x, z);
          if (d < a || d > b || !ok(x, z) || T.treeHit(x, z, 1.6)) continue;
          o.push({ x, z, y: T.terrain(x, z), k: r(), rot: r() * 6.28 });
        }
        return o;
      };
    if (c.river) {
      const { z, w, y } = c.river,
        s = new Soup(),
        k = C('#6fb0b8'),
        g = T.grid,
        m = (x) => z + Math.sin(x / 45) * 7;
      for (let x = g.x0; x < g.x0 + g.nx * g.cell; x += 6) {
        const a = [x, y, m(x) - w - 3],
          b = [x, y, m(x) + w + 3],
          e = [x + 6, y, m(x + 6) - w - 3],
          f = [x + 6, y, m(x + 6) + w + 3];
        s.tri(a, b, e, k);
        s.tri(b, f, e, k);
      }
      const q = s.mesh(
        new THREE.MeshStandardMaterial({
          color: '#3c5250',
          roughness: 0.07,
          metalness: 0.6,
          transparent: true,
          opacity: 0.9,
          side: THREE.DoubleSide,
        }),
      );
      q.receiveShadow = true;
      this.scene.add(q);
    }
    if (c.boulders) {
      const o = scatter(c.boulders, 6.5, 60);
      for (const b of o) if (b.k > 0.35) T.addSolid(b.x, b.z, 0.55 + b.k * 0.8, 'boulder');
      this.stones.forEach((geo, n) =>
        this.inst(
          geo,
          this.rockMat,
          o.filter((_, i) => i % this.stones.length === n),
          (b, m, q) => {
            m.rotation.set(b.k, b.rot, b.k * 0.5);
            m.scale.setScalar(0.4 + b.k * b.k * 1.5);
            m.scale.y *= 0.8;
            q.copy(PAL.stone).multiplyScalar(0.85 + b.k * 0.25);
          },
        ),
      );
    }
    if (c.orchard) {
      const o = [];
      for (const [x0, z0, w, d] of c.orchard)
        for (let x = x0; x < x0 + w; x += 3.2)
          for (let z = z0; z < z0 + d; z += 5) {
            const n = T.nearest(x, z);
            if (Math.abs(n.d) < T.width(n.s) + 5) continue;
            o.push({ x, z, y: T.terrain(x, z), k: r(), rot: r() * 6 });
            T.addSolid(x, z, 0.4, 'apple tree');
          }
      const ap = (x, y, z) => paint(new THREE.IcosahedronGeometry(0.13, 0).translate(x, y, z), '#d8382c');
      this.inst(
        mergeGeometries([
          ap(0.8, 1.7, 0.5),
          ap(-0.7, 2.1, 0.6),
          ap(0.2, 1.5, -0.9),
          ap(-0.6, 1.6, -0.6),
          ap(0.6, 2.4, -0.4),
        ]),
        this.propMat,
        o,
        (b, m) => {
          m.rotation.y = b.rot;
          m.scale.setScalar(0.9 + b.k * 0.3);
        },
      );
      {
        const { near, stem } = TREES.leaf,
          box = near[0].boundingBox || (near[0].computeBoundingBox(), near[0].boundingBox),
          low = 3.1 / box.max.y,
          grow = (b, m, c) => {
            m.rotation.y = b.rot;
            m.scale.set(low * 1.15, low, low * 1.15).multiplyScalar(0.9 + b.k * 0.3);
            c?.set(['#6f9440', '#7fa24a', '#668a3c'][Math.floor(b.k * 3)]).multiplyScalar(1.3);
          };
        this.inst(near[0], this.leafMat, o, grow, { reach: 200 });
        this.inst(stem, this.barkMat, o, (b, m) => grow(b, m), { reach: 200 });
      }
    }
    if (c.cows) {
      const o = scatter(c.cows, 7, 34);
      for (const b of o) T.addSolid(b.x, b.z, 0.9, 'cow');
      this.inst(
        mergeGeometries([
          box(0.7, 0.75, 1.6, 0, 1.05, 0, '#ffffff'),
          box(0.4, 0.42, 0.55, 0, 1.35, 1.02, '#ffffff'),
          box(0.3, 0.2, 0.14, 0, 1.24, 1.32, '#e9c4b0'),
          box(0.72, 0.4, 0.5, 0, 1.25, -0.35, '#efe8dc'),
          ...[
            [-0.24, 0.6],
            [0.24, 0.6],
            [-0.24, -0.6],
            [0.24, -0.6],
          ].map(([x, z]) => box(0.16, 0.7, 0.16, x, 0.35, z, '#e8e0d4')),
        ]),
        this.propMat,
        o,
        (b, m, q) => {
          m.rotation.y = b.rot;
          m.scale.setScalar(0.95 + b.k * 0.15);
          q.set(b.k < 0.5 ? '#8a6248' : b.k < 0.8 ? '#a58468' : '#efe9de');
        },
      );
    }
    if (c.range) {
      const [x, z] = c.range;
      for (let i = 0; i < 9; i++) {
        const X = x + i * 2.4 - 10,
          q = T.nearest(X, z);
        if (Math.abs(q.d) < T.width(q.s) + 3) continue;
        put(
          [
            box(1.7, 0.7, 0.15, 0, 1, 0, '#f6f1e4'),
            ...[-0.6, -0.3, 0, 0.3, 0.6].map((u) => box(0.16, 0.16, 0.05, u, 1, -0.09, '#263230')),
            box(0.1, 0.7, 0.1, -0.7, 0.35, 0, '#8c9296'),
            box(0.1, 0.7, 0.1, 0.7, 0.35, 0, '#8c9296'),
          ],
          X,
          T.terrain(X, z),
          z,
        );
        T.addSolid(X, z, 0.8, 'shooting target');
      }
    } // biathlon targets
    if (c.lift) {
      // gondola line: pylons where there is room, cabins gliding along the cable
      const [[ax, az], [bx, bz]] = c.lift,
        len = Math.hypot(bx - ax, bz - az),
        yaw = Math.atan2(bx - ax, bz - az),
        n = Math.round(len / 48),
        tops = [];
      for (let i = 0; i <= n; i++) {
        for (const o of [0, 7, -7, 13, -13]) {
          const t = i / n + o / len,
            x = lerp(ax, bx, t),
            z = lerp(az, bz, t),
            q = T.nearest(x, z);
          if (Math.abs(q.d) < T.width(q.s) + 3) continue;
          const y = T.terrain(x, z);
          put(
            [
              paint(new THREE.CylinderGeometry(0.28, 0.45, 15, 6).translate(0, 7.2, 0), '#8c9296'),
              box(5.4, 0.35, 0.5, 0, 14.6, 0, '#6d7478'),
            ],
            x,
            y,
            z,
            yaw,
          );
          T.addSolid(x, z, 0.8, 'lift pylon');
          tops.push([x, y + 14.7, z]);
          break;
        }
      }
      const X = Math.cos(yaw) * 2.4,
        Z = -Math.sin(yaw) * 2.4,
        v = new THREE.Vector3(),
        F = new THREE.Vector3(0, 0, 1);
      for (const q of [-1, 1])
        for (let i = 1; i < tops.length; i++) {
          const a = new THREE.Vector3(tops[i - 1][0] + X * q, tops[i - 1][1], tops[i - 1][2] + Z * q),
            b = new THREE.Vector3(tops[i][0] + X * q, tops[i][1], tops[i][2] + Z * q);
          v.copy(b).sub(a);
          const m = put(
            [box(0.07, 0.07, v.length(), 0, 0, 0, '#3a4144')],
            (a.x + b.x) / 2,
            (a.y + b.y) / 2,
            (a.z + b.z) / 2,
          );
          m.quaternion.setFromUnitVectors(F, v.normalize());
          m.castShadow = false;
        }
      const cabin = [
        box(1.5, 1.5, 2, 0, -2.6, 0, '#dc4a38'),
        box(1.54, 0.6, 2.04, 0, -2.4, 0, '#2f4a55'),
        box(0.08, 1.9, 0.08, 0, -0.95, 0, '#3a4144'),
      ];
      this.cabins = Array.from({ length: 10 }, (_, i) => ({
        m: put(
          cabin.map((g) => g.clone()),
          0,
          0,
          0,
          yaw,
        ),
        q: i % 2 ? 1 : -1,
        t: i / 10,
      }));
      this.cable = { tops, X, Z };
    }
  }
  _far() {
    const g = this.t.grid,
      low = g.H.reduce((a, b) => Math.min(a, b), 0),
      cx = g.x0 + (g.nx * g.cell) / 2,
      cz = g.z0 + (g.nz * g.cell) / 2,
      F = { h: [90, 150], ...this.theme.far },
      hx = (g.nx * g.cell) / 2,
      hz = (g.nz * g.cell) / 2,
      r = makeRng(9),
      seed = r() * 90;
    // the land goes on past the course: valley floor first, then forested hills, then bare ridges, joined to the edge of the terrain so there is no seam
    const A = 220,
      R = 40,
      s = new Soup(),
      col = new THREE.Color(),
      wood = C('#2c3c24'),
      snow = C('#cfd6dc'),
      high = (F.h[0] + F.h[1]) * 1.5,
      tall = F.h[0] > 160,
      edge = (a) => {
        const x = Math.sin(a),
          z = Math.cos(a),
          k = Math.min(hx / Math.abs(x || 1e-6), hz / Math.abs(z || 1e-6));
        return [x, z, k];
      };
    const pt = (i, j) => {
      const a = ((i % A) / A) * 6.28318,
        [x, z, k] = edge(a),
        t = j / R,
        d = k - 1.5 + 1900 * t ** 1.9,
        X = cx + x * d,
        Z = cz + z * d,
        ex = clamp(cx + x * (k - 2), g.x0 + 1, g.x0 + 2 * hx - 4),
        ez = clamp(cz + z * (k - 2), g.z0 + 1, g.z0 + 2 * hz - 4),
        y0 = this.t.terrain(ex, ez),
        rise = smooth((t - 0.16) / 0.7);
      let n = 0,
        amp = 0.5,
        f = 1 / 520;
      for (let o = 0; o < 6; o++, amp *= 0.5, f *= 2.03)
        n += amp * (1 - Math.abs(noise(X * f + seed, Z * f + o * 7)) * 1.5);
      const y = lerp(y0 - 0.4, low + n * high * rise * 1.35 - 8 * (1 - rise), smooth(t / 0.2));
      return [X, y, Z];
    };
    let prev = Array.from({ length: A + 1 }, (_, i) => pt(i, 0));
    for (let j = 1; j <= R; j++) {
      const next = Array.from({ length: A + 1 }, (_, i) => pt(i, j));
      for (let i = 0; i < A; i++) {
        const a = prev[i],
          b = prev[i + 1],
          c = next[i],
          d = next[i + 1];
        for (const [p, q, w] of [
          [a, c, b],
          [c, d, b],
        ]) {
          const y = (p[1] + q[1] + w[1]) / 3 - low,
            up = y / (high * 1.1),
            ux = q[0] - p[0],
            uy = q[1] - p[1],
            uz = q[2] - p[2],
            vx = w[0] - p[0],
            vy = w[1] - p[1],
            vz = w[2] - p[2],
            ny = uz * vx - ux * vz,
            l = Math.hypot(uy * vz - uz * vy, ny, ux * vy - uy * vx) || 1,
            flat2 = Math.abs(ny / l),
            patchy = noise(p[0] / 70, p[2] / 70);
          this.grass(p[0], p[2], col);
          col.lerp(wood, clamp(j / 3 - 0.4 + patchy * 0.5, 0, 0.95));
          const bare = clamp((up - 0.42 + patchy * 0.08) * 5 + (0.75 - flat2) * 1.5 * (up > 0.3 ? 1 : 0), 0, 1);
          col.lerp(PAL.stone2, bare);
          if (tall) col.lerp(snow, clamp((up - 0.66 + patchy * 0.06) * 8, 0, 1) * smooth((flat2 - 0.55) / 0.2));
          s.tri(p, q, w, col, [1 - bare, bare, 0, 0]);
        }
      }
      prev = next;
    }
    const geo = round(s.geo(), 0.1, ['color']);
    this.scene.add(new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 })));
    // and trees standing on the nearest of it, so the forest does not stop at a line
    const o = [];
    for (let i = 0; i < 2600; i++) {
      const a = r() * 6.283,
        [x, z, k] = edge(a),
        t = 0.02 + r() ** 1.5 * 0.42,
        d = k + 1900 * t ** 1.9;
      if (noise((cx + x * d) / 60, (cz + z * d) / 60) < -0.25) continue;
      const i0 = (a / 6.28318) * A,
        u = i0 - Math.floor(i0),
        jt = clamp(((d - k + 1.5) / 1900) ** (1 / 1.9) * R, 0, R - 0.01),
        j0 = Math.floor(jt),
        v = jt - j0,
        p = (q, w) => pt(Math.floor(i0) + q, j0 + w)[1],
        y = Math.min(lerp(p(0, 0), p(1, 0), u), lerp(p(0, 1), p(1, 1), u)) * (1 - v) + v * lerp(p(0, 1), p(1, 1), u);
      o.push({ x: cx + x * d, z: cz + z * d, y: y - 0.6, k: r(), rot: r() * 6 });
    }
    this.inst(
      TREES.pine.far,
      this.leafMat,
      o,
      (q, m, c) => {
        m.rotation.y = q.rot;
        m.scale.setScalar(0.8 + q.k * 0.7);
        c.set('#40582f').multiplyScalar(1.1 + q.k * 0.4);
      },
      { cast: false },
    );
  }
  /** The marshals: orange vest, a whistle in one hand and a yellow flag in the other. Both arms move, so each is its own small thing. */
  _posts(rest, legs, shirt, peak) {
    const T = this.t,
      vest = '#ff6a1f',
      skin = '#d9a47c',
      limb = (len, a, b, c) => smoothPaint(new THREE.CylinderGeometry(a, b, len, 7).translate(0, -len / 2, 0), c);
    this.posts = T.marshals.map((m, i) => ({
      ...m,
      y: T.drawn(m.x, m.z, { s: m.s, d: m.q * (T.width(m.s) + 1.9) }),
      rot: m.th + Math.PI + m.q * 0.45, // looking up the hill, half turned to the trail
      k: (i * 0.37 + 0.2) % 1,
      last: -99,
      near: false,
      wave: 0,
    }));
    if (!this.posts.length) return;
    const put = (c) => (o, m, col) => {
      m.rotation.y = o.rot;
      col?.set(c);
    };
    this.inst(legs, this.propMat, this.posts, put('#26333a'));
    this.inst(rest, this.propMat, this.posts, put(skin));
    this.inst(shirt, this.propMat, this.posts, put(vest));
    this.inst(peak, this.propMat, this.posts, put('#f6f1e4'));
    this.inst(
      mergeGeometries(
        [0.96, 1.12].map((y) =>
          paint(
            new THREE.CylinderGeometry(0.215, 0.212, 0.045, 14, 1, true).scale(1, 1, 0.68).translate(0, y, 0),
            '#f4f7d0',
          ),
        ),
      ),
      this.propMat,
      this.posts,
      put('#ffffff'),
      { cast: false },
    );
    const upper = mergeGeometries([limb(0.31, 0.056, 0.047, vest)]),
      fore = mergeGeometries([
        limb(0.27, 0.042, 0.034, skin),
        smoothPaint(new THREE.IcosahedronGeometry(0.044, 1).translate(0, -0.29, 0), skin),
      ]),
      whistle = mergeGeometries([fore, box(0.022, 0.05, 0.03, 0, -0.35, 0, '#1f2426')]),
      flag = mergeGeometries([
        fore,
        box(0.022, 0.75, 0.022, 0, -0.6, 0, '#f6f1e4'),
        box(0.014, 0.4, 0.5, 0, -0.77, 0.26, '#ffd21f'),
      ]);
    for (const o of this.posts) {
      const g = new THREE.Group();
      g.position.set(o.x, o.y, o.z);
      g.rotation.y = o.rot;
      [o.blow, o.flag] = [whistle, flag].map((end, i) => {
        const a = new THREE.Mesh(upper, this.propMat),
          b = new THREE.Mesh(end, this.propMat);
        a.position.set(i ? -0.24 : 0.24, 1.33, 0);
        b.position.y = -0.3;
        a.castShadow = b.castShadow = true;
        a.add(b);
        g.add(a);
        return { a, b };
      });
      this.scene.add(g);
    }
  }
  /** Moves the marshals for the rider being watched. One long blast warns the crowd that a rider is coming; three short ones and a waved flag mean someone is down. Returns the blasts to be heard. */
  patrol(r) {
    const now = this.fans.t.value,
      heard = [];
    for (const o of this.posts || []) {
      const to = o.s - r.s,
        down = r.state === 'crash' && Math.abs(to) < 60;
      if (now < o.last) o.last = -99; // a new race
      if (down && now - o.last > 2.6) {
        o.last = now;
        o.long = 1.1;
        heard.push({ x: o.x, z: o.z, down: true });
      } else if (!down && to > 0 && to < 32 && !o.near && r.v > 3) {
        o.last = now;
        o.long = 0.75;
        heard.push({ x: o.x, z: o.z });
      }
      o.near = to > 0 && to < 32;
      const blow = clamp(1 - Math.abs(now - o.last - o.long / 2) / (o.long / 2 || 1) + 0.6, 0, 1) || 0;
      o.up = lerp(o.up || 0, blow, 0.25);
      o.wave = lerp(o.wave, down ? 1 : 0, 0.12);
      o.blow.a.rotation.set(-1.05 * o.up, 0, -0.5 * o.up + 0.1 * (1 - o.up));
      o.blow.b.rotation.set(-0.15 - 2.05 * o.up, 0, -0.35 * o.up);
      o.flag.a.rotation.set(-2.7 * o.wave, 0, -0.1 + o.wave * Math.sin(now * 8) * 0.55);
      o.flag.b.rotation.set(-0.1, 0, o.wave * Math.sin(now * 8 - 0.7) * 0.3);
    }
    return heard;
  }
  ring() {
    this.bellAt = this.fans.t.value;
  }
  update(time, race, wet) {
    this._poles(time);
    {
      const u = time - this.bellAt;
      this.bell.rotation.x = u >= 0 && u < 3.2 ? Math.sin((u * Math.PI) / 0.46) * 0.75 * (1 - u / 3.2) : 0;
    }
    const mood = (m, hold) => m.k * clamp((time - m.t) / 0.15, 0, 1) * (1 - smooth((time - m.t - hold) / 0.7));
    this.fans.mood.value.set(mood(this.gasp, 1.5), mood(this.wild, 2.6 * Math.max(1, this.wild.k)));
    this.fans.t.value = time;
    if (race) this.fans.rider.value.set(race.x, race.y, race.z);
    else this.fans.rider.value.set(1e5, 0, 0);
    if (this.cabins) {
      const { tops, X, Z } = this.cable,
        n = tops.length - 1;
      for (const c of this.cabins) {
        let u = (c.t + time * 0.006) % 1;
        if (c.q < 0) u = 1 - u;
        const f = Math.min(u * n, n - 1e-4),
          i = Math.floor(f),
          k = f - i,
          a = tops[i],
          b = tops[i + 1];
        c.m.position.set(lerp(a[0], b[0], k) + X * c.q, lerp(a[1], b[1], k), lerp(a[2], b[2], k) + Z * c.q);
      }
    }
    for (const { it, m } of this.items) m.visible = !race || race.time - it.takenAt > 25;
    AIR.wet.value = wet;
    AIR.time.value = time;
    const ice = smooth((AIR.ice.value - 0.3) / 0.5); // in icy weather the same hollows are sheets of ice
    this.puddleMat.opacity = Math.max(smooth((wet - 0.25) / 0.6) * 0.75, ice * 0.66);
    this.puddleMat.color.set('#7d7a72').lerp(C('#8fb6cf'), ice);
    this.puddleMat.metalness = 0.8 - 0.5 * ice;
    this.puddles.visible = wet > 0.25 || ice > 0;
  }
}
