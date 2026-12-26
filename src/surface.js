import * as THREE from 'three';
import { makeRng } from './track.js';

// Everything the realistic look is made of that isn't a shape: ground, rock and bark surfaces, foliage pictures and the materials that use them.
// All of it is drawn in code, so the game stays one file with nothing to download.

/** shared by every material: how wet the world is, the time for wind, and the direction and colour of the sun */
export const AIR = {
  wet: { value: 0 },
  snow: { value: 0 },
  ice: { value: 0 },
  time: { value: 0 },
  wind: { value: 1 },
  sun: { value: new THREE.Vector3(0, 1, 0) },
  light: { value: new THREE.Color(1, 1, 1) },
};

const SIZE = 512,
  wrap = (v) => v & (SIZE - 1);
/** smooth noise that repeats every `cells` cells, summed over a few octaves, 0..1 */
function fbm(rng, cells, octaves, ridged = false) {
  const out = new Float32Array(SIZE * SIZE);
  let amp = 0.5,
    total = 0;
  for (let o = 0; o < octaves; o++, cells *= 2, amp *= 0.5) {
    const g = Float32Array.from({ length: cells * cells }, () => rng()),
      step = SIZE / cells;
    total += amp;
    for (let y = 0; y < SIZE; y++) {
      const fy = y / step,
        y0 = Math.floor(fy),
        v = fy - y0,
        sv = v * v * (3 - 2 * v),
        r0 = (y0 % cells) * cells,
        r1 = ((y0 + 1) % cells) * cells;
      for (let x = 0; x < SIZE; x++) {
        const fx = x / step,
          x0 = Math.floor(fx),
          u = fx - x0,
          su = u * u * (3 - 2 * u),
          a = x0 % cells,
          b = (x0 + 1) % cells,
          p = g[r0 + a] + (g[r0 + b] - g[r0 + a]) * su,
          q = g[r1 + a] + (g[r1 + b] - g[r1 + a]) * su,
          n = p + (q - p) * sv;
        out[y * SIZE + x] += amp * (ridged ? 1 - Math.abs(n * 2 - 1) : n);
      }
    }
  }
  for (let i = 0; i < out.length; i++) out[i] /= total;
  return out;
}
/** heights and tones into one picture: slope in red and green, height in blue, brightness in alpha */
function pack(h, tone, steep) {
  const d = new Uint8Array(SIZE * SIZE * 4);
  for (let y = 0; y < SIZE; y++)
    for (let x = 0; x < SIZE; x++) {
      const i = y * SIZE + x,
        dx = (h[y * SIZE + wrap(x + 1)] - h[y * SIZE + wrap(x - 1)]) * steep,
        dy = (h[wrap(y + 1) * SIZE + x] - h[wrap(y - 1) * SIZE + x]) * steep,
        l = 1 / Math.sqrt(dx * dx + dy * dy + 1);
      d[i * 4] = 127.5 - dx * l * 127;
      d[i * 4 + 1] = 127.5 - dy * l * 127;
      d[i * 4 + 2] = Math.max(0, Math.min(1, h[i])) * 255;
      d[i * 4 + 3] = Math.max(0, Math.min(1, tone[i])) * 255;
    }
  const t = new THREE.DataTexture(d, SIZE, SIZE, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}
/** press n rounded stones into a height field; each keeps its own shade */
function stones(h, tone, rng, n, lo, hi, high, shade) {
  for (let k = 0; k < n; k++) {
    const r = lo + (hi - lo) * rng() ** 3,
      cx = rng() * SIZE,
      cy = rng() * SIZE,
      turn = rng() * 3.14,
      c = Math.cos(turn),
      s = Math.sin(turn),
      flat = 0.6 + rng() * 0.4,
      top = high * (0.5 + (0.5 * r) / hi),
      t = shade[0] + rng() * (shade[1] - shade[0]),
      corner = 0.1 + rng() * 0.15,
      phase = rng() * 6;
    for (let y = Math.floor(cy - r); y <= cy + r; y++)
      for (let x = Math.floor(cx - r); x <= cx + r; x++) {
        const u = ((x - cx) * c + (y - cy) * s) / r,
          v = ((y - cy) * c - (x - cx) * s) / (r * flat),
          a = Math.atan2(v, u),
          q = Math.hypot(u, v) * (1 + corner * Math.cos(a * 3 + phase));
        if (q >= 1) continue;
        const i = wrap(y) * SIZE + wrap(x),
          e = 0.3 + top * Math.min(1, (1 - q * q) * 1.6);
        if (e > h[i]) {
          h[i] = e;
          tone[i] = t * (0.8 + 0.2 * Math.min(1, (1 - q) * 4));
        }
      }
  }
}
/** lay n thin blades, needles or twigs on top of each other */
function straws(h, tone, rng, n, len, wide, shade) {
  for (let k = 0; k < n; k++) {
    let x = rng() * SIZE,
      y = rng() * SIZE,
      a = rng() * 6.283;
    const L = len * (0.5 + rng()),
      bend = (rng() - 0.5) * 0.05,
      t = shade[0] + rng() * (shade[1] - shade[0]),
      top = 0.35 + (0.6 * k) / n;
    for (let q = 0; q < L; q++, a += bend) {
      x += Math.cos(a);
      y += Math.sin(a);
      const w = wide * Math.sin(Math.min(1, q / L + 0.15) * 3.1);
      for (let o = -w; o <= w; o += 0.7) {
        const i = wrap(Math.round(y + Math.cos(a) * o)) * SIZE + wrap(Math.round(x - Math.sin(a) * o));
        h[i] = top - (Math.abs(o) / (wide + 0.5)) * 0.12;
        tone[i] = t * (0.75 + (0.25 * q) / L);
      }
    }
  }
}
let surfaces = null;
export function textures() {
  if (surfaces) return surfaces;
  const rng = makeRng(404);
  const soil = () => {
    const a = fbm(rng, 8, 6),
      b = fbm(rng, 64, 3),
      h = a.map((v, i) => 0.12 + v * 0.32 + b[i] * 0.14),
      t = a.map((v, i) => 0.3 + v * 0.3 + b[i] * 0.22);
    stones(h, t, rng, 5200, 1, 3.4, 0.14, [0.38, 0.72]);
    stones(h, t, rng, 330, 3, 15, 0.42, [0.42, 0.95]);
    return pack(h, t, 7);
  };
  const turf = () => {
    const a = fbm(rng, 8, 5),
      h = a.map((v) => v * 0.3),
      t = a.map((v) => 0.12 + v * 0.2);
    straws(h, t, rng, 9000, 26, 1.3, [0.28, 0.95]);
    return pack(h, t, 3.4);
  };
  const litter = () => {
    const a = fbm(rng, 8, 6),
      h = a.map((v) => v * 0.34),
      t = a.map((v) => 0.2 + v * 0.3);
    straws(h, t, rng, 11000, 13, 0.6, [0.25, 0.9]);
    straws(h, t, rng, 90, 60, 1.6, [0.3, 0.6]);
    return pack(h, t, 3.4);
  };
  const rock = () => {
    const a = fbm(rng, 4, 7),
      b = fbm(rng, 5, 6, true),
      c = fbm(rng, 32, 4),
      h = a.map((v, i) => v * 0.55 + (b[i] > 0.86 ? -(b[i] - 0.86) * 3 : 0) + c[i] * 0.22 + 0.12),
      t = a.map((v, i) => 0.28 + v * 0.5 + (c[i] - 0.5) * 0.5 - (b[i] > 0.88 ? 0.25 : 0));
    return pack(h, t, 9);
  };
  const bark = () => {
    const a = fbm(rng, 8, 5),
      b = fbm(rng, 32, 4),
      h = new Float32Array(SIZE * SIZE),
      t = new Float32Array(SIZE * SIZE);
    for (let y = 0; y < SIZE; y++)
      for (let x = 0; x < SIZE; x++) {
        const i = y * SIZE + x,
          off = a[y * SIZE + x] * 60,
          u = ((x + off) / SIZE) * 18,
          plate = Math.abs((u % 1) * 2 - 1),
          crack =
            Math.min(1, plate * 2.2) *
            (0.7 + 0.3 * Math.min(1, Math.abs((((y / SIZE) * 7 + Math.floor(u) * 0.37 + a[i]) % 1) * 2 - 1) * 5));
        h[i] = crack * 0.6 + b[i] * 0.35;
        t[i] = 0.22 + crack * 0.4 + b[i] * 0.3;
      }
    return pack(h, t, 5);
  };
  return (surfaces = { soil: soil(), turf: turf(), litter: litter(), rock: rock(), bark: bark() });
}

/** One picture holding every kind of foliage, in shades of grey: each plant brings its own colour. [x, y, w, h] of each in 0..1 */
export const LEAF = {
  spray: [0, 0.5, 0.25, 0.5],
  leaves: [0.25, 0.5, 0.25, 0.5],
  grass: [0, 0, 0.25, 0.5],
  fern: [0.25, 0, 0.25, 0.5],
  spruce: [0.5, 0, 0.25, 1],
  crown: [0.75, 0.5, 0.25, 0.5],
  weeds: [0.75, 0, 0.25, 0.5],
};
let sheet = null;
export function foliage() {
  if (sheet) return sheet;
  const W = 2048,
    H = 1024,
    cv = document.createElement('canvas');
  cv.width = W;
  cv.height = H;
  const g = cv.getContext('2d', { willReadFrequently: true }),
    rng = makeRng(77),
    grey = (v) => `rgb(${v | 0},${v | 0},${v | 0})`;
  g.lineCap = 'round';
  const cell = (name, draw) => {
    const [x, y, w, h] = LEAF[name];
    g.save();
    g.beginPath();
    g.rect(x * W + 2, (1 - y - h) * H + 2, w * W - 4, h * H - 4);
    g.clip();
    g.translate(x * W, (1 - y - h) * H);
    draw(w * W, h * H);
    g.restore();
  };
  const stroke = (x, y, a, l, w, v) => {
    g.strokeStyle = grey(v);
    g.lineWidth = w;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
    g.stroke();
  };
  /** a twig from x, y with needles on both sides */
  const needles = (x, y, a, l, size, v, gap = 3.4) => {
    stroke(x, y, a, l, size * 0.16, 60);
    for (let q = 0; q < l; q += gap) {
      const X = x + Math.cos(a) * q,
        Y = y + Math.sin(a) * q,
        s = size * (1 - (0.55 * q) / l) * (0.8 + rng() * 0.4);
      for (const e of [-1, 1]) stroke(X, Y, a + e * (0.6 + rng() * 0.4), s, 1.6, v * (0.62 + rng() * 0.5));
    }
  };
  cell('spray', (w, h) => {
    // one spruce bough, stem at the bottom, tip at the top
    stroke(w / 2, h, -Math.PI / 2, h * 0.94, 7, 62);
    for (let layer = 0; layer < 2; layer++)
      for (let i = layer; i < 24; i += 3) {
        const t = i / 24,
          y = h * (0.96 - t * 0.9),
          reach =
            w * 0.47 * Math.sin(Math.min(1, 0.25 + (1 - t) * 0.95) * 1.57) * (0.82 + rng() * 0.25) * (1 - t * 0.35);
        for (const e of [-1, 1]) {
          const a = -Math.PI / 2 + e * (1.02 + rng() * 0.2 - t * 0.35);
          needles(w / 2, y + rng() * 8, a, reach, 24, layer ? 225 : 150);
          if (reach > 90)
            needles(
              w / 2 + Math.cos(a) * reach * 0.45,
              y + Math.sin(a) * reach * 0.45,
              a - e * 0.55,
              reach * 0.42,
              19,
              layer ? 230 : 160,
            );
        }
      }
    needles(w / 2, h * 0.2, -Math.PI / 2, h * 0.18, 19, 215);
  });
  const leaf = (x, y, a, s, v) => {
    g.save();
    g.translate(x, y);
    g.rotate(a);
    g.fillStyle = grey(v);
    g.beginPath();
    g.moveTo(-s, 0);
    g.quadraticCurveTo(-s * 0.1, -s * 0.75, s, 0);
    g.quadraticCurveTo(-s * 0.1, s * 0.75, -s, 0);
    g.fill();
    g.strokeStyle = grey(v * 0.72);
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(-s, 0);
    g.lineTo(s, 0);
    g.stroke();
    g.restore();
  };
  cell('leaves', (w, h) => {
    for (let i = 0; i < 9; i++) stroke(w / 2, h * 0.98, -Math.PI / 2 + (i - 4) * 0.2, h * (0.5 + rng() * 0.3), 3.5, 70);
    for (let i = 0; i < 460; i++) {
      const a = rng() * 6.283,
        q = Math.sqrt(rng()),
        x = w / 2 + Math.cos(a) * q * w * 0.44,
        y = h * 0.47 + Math.sin(a) * q * h * 0.43;
      leaf(x, y, rng() * 6.283, 10 + rng() * 11, 95 + ((140 * i) / 460) * (0.7 + rng() * 0.4));
    }
  });
  cell('crown', (w, h) => {
    stroke(w / 2, h, -Math.PI / 2, h * 0.5, 14, 80);
    for (let i = 0; i < 2600; i++) {
      const a = rng() * 6.283,
        q = Math.sqrt(rng()),
        lump = 0.82 + 0.16 * Math.sin(a * 5 + 1) + 0.06 * Math.sin(a * 11),
        x = w / 2 + Math.cos(a) * q * w * 0.47 * lump,
        y = h * 0.44 + Math.sin(a) * q * h * 0.42 * lump;
      leaf(x, y, rng() * 6.283, 4 + rng() * 5, (150 - (y / h) * 95) * (0.6 + rng() * 0.8) + 20);
    }
  });
  const blade = (x, base, l, lean, wide, v) => {
    g.fillStyle = grey(v);
    const tx = x + lean * l,
      ty = base - l,
      mx = x + lean * l * 0.3,
      my = base - l * 0.6;
    g.beginPath();
    g.moveTo(x - wide, base);
    g.quadraticCurveTo(mx - wide, my, tx, ty);
    g.quadraticCurveTo(mx + wide, my, x + wide, base);
    g.fill();
  };
  cell('grass', (w, h) => {
    for (let i = 0; i < 150; i++) {
      const x = w * (0.1 + rng() * 0.8),
        mid = 1 - Math.abs(x / w - 0.5) * 1.2;
      blade(
        x,
        h,
        h * (0.35 + rng() * 0.6) * mid,
        (rng() - 0.5) * 0.75,
        2.6 + rng() * 3,
        80 + ((150 * i) / 150) * (0.75 + rng() * 0.3),
      );
    }
    for (let i = 0; i < 9; i++) {
      const x = w * (0.25 + rng() * 0.5),
        l = h * (0.75 + rng() * 0.2),
        lean = (rng() - 0.5) * 0.3;
      blade(x, h, l, lean, 1.5, 200);
      for (let k = 0; k < 9; k++)
        leaf(x + lean * l * (1 - k * 0.016), h - l + k * 7, 1.57 + (k % 2 ? 0.5 : -0.5), 6, 235);
    }
  });
  cell('fern', (w, h) => {
    for (let f = 0; f < 7; f++) {
      const a0 = -Math.PI / 2 + (f - 3) * 0.36 + (rng() - 0.5) * 0.1,
        l = h * (0.86 - Math.abs(f - 3) * 0.07);
      let x = w / 2,
        y = h,
        a = a0;
      const n = 34;
      for (let i = 0; i < n; i++) {
        const st = l / n,
          nx = x + Math.cos(a) * st,
          ny = y + Math.sin(a) * st;
        stroke(x, y, a, st, 3.4, 90);
        const s = l * 0.21 * Math.sin(Math.min(1, i / n + 0.13) * 3) * (1 - (i / n) * 0.3);
        for (const e of [-1, 1]) {
          const b = a + e * 1.15;
          for (let q = 0; q < 1; q += 0.13)
            leaf(
              x + Math.cos(b) * s * q,
              y + Math.sin(b) * s * q,
              b + e * 0.5,
              6.5 * (1 - q * 0.7),
              120 + (100 * i) / n + rng() * 25,
            );
        }
        x = nx;
        y = ny;
        a += (f - 3) * 0.013;
      }
    }
  });
  cell('weeds', (w, h) => {
    for (let i = 0; i < 26; i++) {
      const x = w * (0.3 + rng() * 0.4),
        a = -Math.PI / 2 + (rng() - 0.5) * 1.5,
        l = h * (0.45 + rng() * 0.45);
      stroke(x, h, a, l, 3, 95);
      for (let q = 0.25; q < 1; q += 0.07)
        for (const e of [-1, 1])
          leaf(
            x + Math.cos(a) * l * q + e * 9,
            h + Math.sin(a) * l * q,
            a + e * 0.9,
            10 + rng() * 9,
            90 + 130 * q * (0.7 + rng() * 0.4),
          );
    }
  });
  cell('spruce', (w, h) => {
    // a whole tree seen from far away
    stroke(w / 2, h, -Math.PI / 2, h * 0.95, 11, 70);
    for (let i = 0; i < 74; i++) {
      const t = i / 74,
        y = h * (0.9 - t * 0.87),
        reach = w * 0.47 * (1 - t) ** 0.82 * (0.78 + rng() * 0.3) + 8;
      for (const e of [-1, 1])
        for (let k = 0; k < 3; k++) {
          const l = reach * (1 - k * 0.28),
            a = e > 0 ? 0.3 - t * 0.5 + (rng() - 0.5) * 0.2 : Math.PI - 0.3 + t * 0.5 + (rng() - 0.5) * 0.2;
          needles(
            w / 2,
            y + k * 5 + rng() * 6,
            a,
            l,
            13 * (1 - t * 0.45),
            (k ? 105 : 175) * (0.75 + rng() * 0.35),
            3.2,
          );
        }
    }
  });
  const px = g.getImageData(0, 0, W, H).data,
    out = new Uint8Array(W * H * 4); // empty pixels keep a leaf colour, so edges don't turn dark at a distance
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4,
        o = ((H - 1 - y) * W + x) * 4,
        a = px[i + 3];
      out[o] = out[o + 1] = out[o + 2] = a > 8 ? px[i] : 118;
      out[o + 3] = a;
    }
  const t = new THREE.DataTexture(out, W, H, THREE.RGBAFormat);
  t.colorSpace = THREE.SRGBColorSpace;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return (sheet = t);
}

const VARY = 'varying vec3 vW; varying vec3 vWN;',
  PLACE = 'vW = (modelMatrix * vec4(transformed, 1.)).xyz; vWN = normalize(mat3(modelMatrix) * objectNormal);';
/** hook our own code into a standard material: `color` runs once its base colour is known, `normal` once the surface direction is, both in world space */
function hook(
  m,
  key,
  { uniforms = {}, vert = '', vertHead = '', head = '', color = '', rough = '', normal = '', end = '' },
) {
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms, {
      uWet: AIR.wet,
      uSnow: AIR.snow,
      uIce: AIR.ice,
      uTime: AIR.time,
      uWind: AIR.wind,
    });
    s.vertexShader = s.vertexShader
      .replace('void main() {', `${VARY} uniform float uTime, uWind; ${vertHead}\nvoid main() {`)
      .replace('#include <project_vertex>', `${vert}\n${PLACE}\n#include <project_vertex>`);
    s.fragmentShader = s.fragmentShader
      .replace('void main() {', `${VARY} uniform float uWet, uSnow, uIce; ${head}\nvoid main() {`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${color}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${rough}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${normal}`)
      .replace('#include <dithering_fragment>', `#include <dithering_fragment>\n${end}`);
  };
  m.customProgramCacheKey = () => key;
  return m;
}
const TRI = `vec4 tri(sampler2D t, vec3 p, vec3 n, float k) { vec3 w = pow(abs(n), vec3(5.)); w /= w.x + w.y + w.z; return texture2D(t, p.zy * k) * w.x + texture2D(t, p.xz * k) * w.y + texture2D(t, p.xy * k) * w.z; }
vec3 triBump(sampler2D t, vec3 p, vec3 n, float k, float s) { vec3 w = pow(abs(n), vec3(5.)); w /= w.x + w.y + w.z; vec2 a = texture2D(t, p.zy * k).rg * 2. - 1., b = texture2D(t, p.xz * k).rg * 2. - 1., c = texture2D(t, p.xy * k).rg * 2. - 1.; return normalize(n + s * (vec3(0., a.y, a.x) * w.x + vec3(b.x, 0., b.y) * w.y + vec3(c.x, c.y, 0.) * w.z)); }`;
const TURN = 'normal = normalize((viewMatrix * vec4(bent, 0.)).xyz);';

/** The ground. Each corner says what it is made of: x grass, y rock, z planks, w how worn by tyres. Grass and soil meet along the bumps of both, not in a straight fade. */
export function earth({ dirt, turf, woods = false }) {
  const T = textures(),
    m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 });
  return hook(m, 'earth' + woods, {
    uniforms: {
      tSoil: { value: T.soil },
      tTurf: { value: T.turf },
      tLitter: { value: T.litter },
      tRock: { value: T.rock },
      uDirt: { value: dirt },
      uTurf: { value: turf },
    },
    vertHead: 'attribute vec4 kind; varying vec4 vKind;',
    vert: 'vKind = kind;',
    head: `varying vec4 vKind; uniform sampler2D tSoil, tTurf, tLitter, tRock; uniform vec3 uDirt, uTurf; ${TRI}
      const mat2 R1 = mat2(.8, .6, -.6, .8);`,
    color: `vec3 gn = normalize(vWN); vec2 gp = vW.xz; float away = smoothstep(12., 60., length(vViewPosition));
      vec4 so = mix(texture2D(tSoil, gp * .42), texture2D(tSoil, R1 * gp * .13), .3 + .3 * away), big = texture2D(tRock, gp * .021), mid = texture2D(tRock, R1 * gp * .09);
      float leafy = smoothstep(.42, .62, texture2D(tRock, gp * .011 + .3).b + (big.b - .5) * .4);
      vec4 tu = mix(mix(texture2D(tTurf, gp * .5), texture2D(tTurf, R1 * gp * .19), .35 + .3 * away), mix(texture2D(tLitter, gp * .62), texture2D(tLitter, R1 * gp * .21), .3), leafy);
      vec4 ro = tri(tRock, vW, gn, .33) * .6 + tri(tRock, vW, gn, 1.1) * .4;
      float w = vKind.x, grassy = smoothstep(.3, .7, w + (tu.b - so.b) * .7 + (mid.b - .5) * .7 * step(.02, w) * step(w, .98)), stony = smoothstep(.35, .65, vKind.y + (ro.b - .5) * .8 * step(.03, vKind.y)), board = step(.5, vKind.z);
      vec3 base = diffuseColor.rgb, soilC = mix(base, uDirt, w * .8), grassC = mix(base, uTurf, (1. - w) * .8);
      soilC *= mix(.45, 1.5, so.a) * mix(.8, 1.2, big.a); soilC = mix(soilC, vec3(dot(soilC, vec3(.36))) * vec3(1.08, 1.03, .96), smoothstep(.5, .72, so.b) * .75); // pebbles are greyer than the soil round them
      float worn = vKind.w * (1. - grassy) * (.55 + .6 * mid.b); soilC = mix(soilC, base * 1.12 * mix(.85, 1.15, so.a), worn * .6);
      grassC *= mix(.3, 1.75, tu.a) * mix(.72, 1.3, mid.a); grassC = mix(grassC, mix(uDirt * vec3(.62, .5, .4), grassC, .3) * mix(.6, 1.6, tu.a), leafy * .75); // needles and dead leaves under the trees
      vec3 rockC = base * mix(.5, 1.45, ro.a) * mix(.8, 1.15, mid.a);
      vec3 plankC = base * mix(.6, 1.3, texture2D(tLitter, vec2(vW.x + vW.z, vW.y) * .25).a);
      diffuseColor.rgb = mix(mix(mix(soilC, grassC, grassy), rockC, stony), plankC, board);
      float low = 1. - mix(mix(so.b, tu.b, grassy), ro.b, stony), wetHere = uWet * mix(1., .55, grassy), film = smoothstep(.5, .78, low + uWet * .22 + (big.b - .5) * .5) * wetHere * (1. - board) * smoothstep(.75, .95, gn.y);
      diffuseColor.rgb *= 1. - .34 * wetHere * (1. - .3 * board);
      float lie = smoothstep(.5, .82, gn.y), tyred = vKind.w * (1. - grassy), snowy = clamp(uSnow * lie * smoothstep(.02, .32, uSnow * 1.05 - .55 * tyred * (.5 + .9 * so.b) - .75 * stony * ro.b - .45 * (1. - uSnow) + (mid.b - .5) * .7 + (big.b - .5) * .5), 0., 1.);
      vec3 frost = vec3(.74, .8, .88) * mix(.86, 1.06, mid.a) * mix(1., .82, tyred);
      diffuseColor.rgb = mix(diffuseColor.rgb, frost, snowy * .94);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.6, .7, .8), uIce * lie * (.2 + .4 * smoothstep(.45, .7, so.b)) * (1. - snowy)); // hoar frost on the high grains
      float glaze = uIce * lie * smoothstep(.5, .72, 1. - so.b + (big.b - .5) * .6) * (1. - snowy);`,
    rough: 'roughnessFactor = mix(mix(mix(.96, .86, stony), mix(.62, .1, film), wetHere), .3, glaze * .7);',
    normal: `vec2 slope = mix(mix(so.rg, tu.rg, grassy), vec2(.5), max(stony, board)) * 2. - 1.; float sharp = mix(1.15 * (1. - .6 * worn), .8, grassy) * (1. - .55 * away) * (1. - .85 * film);
      vec3 bent = normalize(gn + vec3(slope.x, 0., slope.y) * sharp); if (stony > .02) bent = normalize(mix(bent, triBump(tRock, vW, gn, .33, .9), stony)); ${TURN}`,
  });
}
/** rock, bark and roots: the surface is wrapped round the shape from all sides. moss: how much grows on top. fade: trunks between the camera and the rider open up, wide enough to see the trail as well */
export function rough(tex, { scale = 0.5, bump = 1, moss = 0, side = THREE.FrontSide, dull = 0.9, fade = null } = {}) {
  const T = textures(),
    m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: dull, side });
  return hook(m, ['rough', tex, scale, bump, moss, !!fade].join(), {
    uniforms: { tMap: { value: T[tex] }, tMoss: { value: T.turf }, ...(fade ? { uFade: fade } : {}) },
    head: `uniform sampler2D tMap, tMoss; ${fade ? 'uniform vec3 uFade; ' : ''}${TRI}`,
    color: `vec3 rn = normalize(vWN); vec4 rt = tri(tMap, vW, rn, ${scale.toFixed(3)}) * .6 + tri(tMap, vW, rn, ${(scale * 3.1).toFixed(3)}) * .4; diffuseColor.rgb *= mix(.4, 1.6, rt.a);
      ${moss ? `float green = smoothstep(.55, .9, rn.y + (rt.b - .5) * 1.1) * ${moss.toFixed(2)} * smoothstep(.38, .6, texture2D(tMap, vW.xz * .07).b); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.055, .085, .02) * mix(.5, 1.7, texture2D(tMoss, vW.xz * 1.3).a), green);` : ''} diffuseColor.rgb *= 1. - .42 * uWet; diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.76, .82, .9), max(uSnow * smoothstep(.35, .7, rn.y + (rt.b - .5) * .5 - .35 * (1. - uSnow)), uIce * .16));`,
    rough: 'roughnessFactor = mix(roughnessFactor, .32, uWet * .85);',
    normal: `vec3 bent = triBump(tMap, vW, rn, ${scale.toFixed(3)}, ${bump.toFixed(2)}); bent = normalize(bent + (triBump(tMap, vW, rn, ${(scale * 3.1).toFixed(3)}, ${(bump * 0.6).toFixed(2)}) - rn)); ${TURN}`,
    end: fade
      ? `{ vec3 at = (viewMatrix * vec4(vW, 1.)).xyz; if (uFade.z < 0. && at.z > uFade.z + 1.) { float r = length(at.xy / -at.z - uFade.xy / -uFade.z) * -uFade.z, keep = max(smoothstep(2.2, 3.8, r), smoothstep(.76, .95, at.z / uFade.z)); vec2 q = mod(floor(gl_FragCoord.xy), 4.); if (keep <= mod(q.x * 5. + q.y * 9. + floor(q.y * .5) * 2., 16.) / 16. + .03) discard; } }`
      : '',
  });
}
/** the high camera also sees through branches over this many points of the trail ahead of the rider */
export const AHEAD = 6;
/** leaves, needles and grass on cards. `sway` is how far the wind may move a corner. fade: the thing between camera and rider dissolves */
export function plants(fade, path, open) {
  const m = new THREE.MeshStandardMaterial({
    map: foliage(),
    vertexColors: true,
    roughness: 0.82,
    alphaTest: 0.42,
    alphaToCoverage: true,
    side: THREE.DoubleSide,
  });
  return hook(m, 'plants' + !!fade, {
    uniforms: {
      uFade: fade || { value: new THREE.Vector3(0, 0, 1e4) },
      ...(fade ? { uPath: path, uOpen: open } : {}),
      uSun: AIR.sun,
      uLight: AIR.light,
    },
    vertHead: 'attribute float sway; varying vec3 vFadeP;',
    vert: `{ float g = sin(transformed.x * .13 + transformed.z * .09 + uTime * .9) * .5 + .5, f = sin(uTime * 2.7 + transformed.x * 1.7 + transformed.z * 1.3), q = sin(uTime * 5.3 + transformed.z * 3.1 + transformed.y * 2.); transformed += vec3(.8, -.12, .5) * sway * uWind * (g * .55 + f * .3 + q * .12); }\nvFadeP = (modelViewMatrix * vec4(transformed, 1.)).xyz;`,
    head: `varying vec3 vFadeP; uniform vec3 uFade, uSun, uLight;${fade ? ` uniform vec3 uPath[${AHEAD}]; uniform float uOpen;` : ''}`,
    color:
      'diffuseColor.rgb *= 1. - .22 * uWet; diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.72, .79, .87), max(uSnow * .62, uIce * .22)); { vec2 px = vMapUv * vec2(2048., 1024.); float mip = max(0., .5 * log2(max(dot(dFdx(px), dFdx(px)), dot(dFdy(px), dFdy(px))))); diffuseColor.a *= 1. + mip * .16; }', // thin leaves would vanish in the distance
    rough: 'roughnessFactor = mix(.82, .5, uWet);',
    normal: 'normal = normalize(vNormal + .55 * (viewMatrix * vec4(uSun, 0.)).xyz);', // light comes through leaves, so their far side is never flat dark
    end: fade
      ? `if (uOpen > 0.) { float keep = 1.; for (int i = 0; i < ${AHEAD}; i++) { vec3 p = uPath[i]; if (p.z > -1.) continue; float r = length(vFadeP.xy / -vFadeP.z - p.xy / -p.z) * -p.z; keep = min(keep, max(smoothstep(2.4, 4.2, r), smoothstep(.8, .97, vFadeP.z / p.z))); } vec2 q = mod(floor(gl_FragCoord.xy), 4.); if (keep <= mod(q.x * 5. + q.y * 9. + floor(q.y * .5) * 2., 16.) / 16. + .03) discard; }
      float ahead = uFade.z - vFadeP.z; if (ahead < 1.) { float r = length(vFadeP.xy / -vFadeP.z - uFade.xy / -uFade.z) * -uFade.z, keep = max(smoothstep(1.2, 2.6, r), smoothstep(.72, .95, vFadeP.z / uFade.z)) * smoothstep(5.6, 6.4, -vFadeP.z); vec2 q = mod(floor(gl_FragCoord.xy), 4.); if (keep <= mod(q.x * 5. + q.y * 9. + floor(q.y * .5) * 2., 16.) / 16. + .03) discard; }`
      : '',
  });
}
/** Printed cloth and boards seen from both sides: the back is printed too, so its words are not back to front. The print has to fill the picture from edge to edge */
export function printed(o) {
  const m = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, ...o });
  m.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader.replace(
      '#include <map_fragment>',
      'diffuseColor *= texture2D(map, gl_FrontFacing ? vMapUv : vec2(1. - vMapUv.x, vMapUv.y));',
    );
  };
  m.customProgramCacheKey = () => 'printed';
  return m;
}
/** painted wood, plastic, cloth, metal: anything plain. `kit` guesses gloss from the paint: black is rubber or carbon, bare grey is metal, colours are lacquer */
export function plain({ gloss = 0, kit = false, folds = 0, ...o } = {}) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 - gloss, ...o });
  const open = !kit && !folds && !gloss; // things that stand outside and get snowed on, not riders and bikes
  return hook(m, ['plain', kit, folds, !!o.vertexColors, open].join(), {
    uniforms: folds ? { tFold: { value: textures().rock } } : {},
    vertHead: folds ? 'varying vec3 vO, vON;' : '',
    vert: folds ? 'vO = position; vON = normal;' : '',
    head: folds ? `varying vec3 vO, vON; uniform mat3 normalMatrix; uniform sampler2D tFold; ${TRI}` : '',
    color: kit
      ? 'vec3 kc = diffuseColor.rgb; float kHi = max(kc.r, max(kc.g, kc.b)), kLo = min(kc.r, min(kc.g, kc.b)), hue = (kHi - kLo) / max(kHi, .001), bare = (1. - smoothstep(.12, .3, hue)) * smoothstep(.09, .3, kHi) * (1. - smoothstep(.72, .82, kHi)), coal = 1. - smoothstep(.02, .07, kHi);'
      : `diffuseColor.rgb *= 1. - .2 * uWet;${open ? ' diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.76, .82, .9), uSnow * smoothstep(.6, .9, normalize(vWN).y) * .85);' : ''}`,
    rough: kit ? 'roughnessFactor = mix(mix(.3, .3, bare), .62, coal);' : 'roughnessFactor *= 1. - .35 * uWet;',
    normal:
      (kit ? 'metalnessFactor = max(metalnessFactor, bare * .85);' : '') +
      (folds
        ? `{ vec3 fn = normalize(vON); vec3 bend = triBump(tFold, vO * vec3(1., .55, 1.), fn, .9, ${folds.toFixed(2)}) - fn; normal = normalize(normal + normalMatrix * bend); }`
        : ''),
  });
}

/** Shapes made of loose triangles get rounded shading: a corner blends with the neighbours that turn less than `limit`, and stays sharp where the shape really has an edge.
 *  Several shapes given together blend across their seams. `soft` attributes are averaged at each corner too. */
export function round(geos, limit = 0.6, soft = []) {
  geos = [].concat(geos);
  const at = new Map(),
    faces = [];
  let id = 0;
  geos.forEach((g) => {
    const p = g.attributes.position.array;
    for (let i = 0; i < p.length; i += 9) {
      const ax = p[i + 3] - p[i],
        ay = p[i + 4] - p[i + 1],
        az = p[i + 5] - p[i + 2],
        bx = p[i + 6] - p[i],
        by = p[i + 7] - p[i + 1],
        bz = p[i + 8] - p[i + 2],
        x = ay * bz - az * by,
        y = az * bx - ax * bz,
        z = ax * by - ay * bx,
        l = Math.hypot(x, y, z) || 1;
      faces.push(x, y, z, l);
    }
  });
  const key = (p, i) =>
    (Math.round(p[i] * 500) + 1048576) * 4194304 * 1024 +
    (Math.round(p[i + 2] * 500) + 1048576) * 2048 +
    (((Math.round(p[i + 1] * 500) % 2048) + 2048) % 2048);
  const corners = [];
  geos.forEach((g, n) => {
    const p = g.attributes.position.array;
    for (let i = 0; i < p.length; i += 3) {
      const k = key(p, i);
      let list = at.get(k);
      if (!list) at.set(k, (list = []));
      list.push(id++, n, i / 3);
      corners.push(list);
    }
  });
  let c = 0;
  for (const g of geos) {
    const n = g.attributes.position.count,
      out = new Float32Array(n * 3);
    for (let i = 0; i < n; i++, c++) {
      const f = Math.floor(c / 3) * 4,
        nx = faces[f] / faces[f + 3],
        ny = faces[f + 1] / faces[f + 3],
        nz = faces[f + 2] / faces[f + 3],
        list = corners[c];
      let x = 0,
        y = 0,
        z = 0;
      for (let k = 0; k < list.length; k += 3) {
        const e = Math.floor(list[k] / 3) * 4;
        if (nx * faces[e] + ny * faces[e + 1] + nz * faces[e + 2] < limit * faces[e + 3]) continue;
        x += faces[e];
        y += faces[e + 1];
        z += faces[e + 2];
      }
      const l = Math.hypot(x, y, z) || 1;
      out[i * 3] = x / l;
      out[i * 3 + 1] = y / l;
      out[i * 3 + 2] = z / l;
    }
    g.setAttribute('normal', new THREE.BufferAttribute(out, 3));
  }
  for (const name of soft) {
    const size = geos[0].attributes[name].itemSize,
      sum = new Float32Array(size);
    for (const list of at.values()) {
      sum.fill(0);
      let n = 0;
      for (let k = 0; k < list.length; k += 3) {
        const a = geos[list[k + 1]].attributes[name].array,
          i = list[k + 2] * size;
        if (name === 'kind' && a[i + 2] > 0.5) continue;
        n++;
        for (let q = 0; q < size; q++) sum[q] += a[i + q];
      }
      if (!n) continue;
      for (let k = 0; k < list.length; k += 3) {
        const G = geos[list[k + 1]],
          a = G.attributes[name].array,
          i = list[k + 2] * size,
          hard = G.attributes.kind && G.attributes.kind.array[list[k + 2] * 4 + 2] > 0.5;
        if (!hard) for (let q = 0; q < size; q++) a[i + q] = sum[q] / n;
      }
    }
  }
  return geos.length > 1 ? geos : geos[0];
}
