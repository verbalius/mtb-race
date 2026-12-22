// Recordings nobody made: every buffer is worked out grain by grain when the sound starts.
const N = () => Math.random() * 2 - 1, TAU = Math.PI * 2;
const buffer = (c, T, n, R = c.sampleRate) => { const b = c.createBuffer(n, Math.floor(R * T), R); return [b, Array.from({ length: n }, (_, i) => b.getChannelData(i)), R]; };
/** same loudness for all, so levels can be set in one place */
const level = (x, rms) => { let e = 0; for (const d of x) for (let i = 0; i < d.length; i++) e += d[i] * d[i]; const k = rms / Math.sqrt(e / (x.length * x[0].length) || 1); for (const d of x) for (let i = 0; i < d.length; i++) d[i] = Math.tanh(d[i] * k); };
/** small hits at random moments: each rings for `ms` at a pitch between lo and hi. Many quiet ones, few loud. They wrap round the end, so the loop has no seam. */
const grains = (x, R, perSecond, lo, hi, ms, loud, rough = .5) => { for (let n = perSecond * x.length / R; n > 0; n--) { const at = Math.floor(Math.random() * x.length), len = Math.floor(R * ms / 1000 * (.4 + Math.random() * 1.4)), w = TAU * lo * (hi / lo) ** Math.random() / R, v = loud * Math.random() ** 4, ph = Math.random() * 6; for (let i = 0; i < len; i++) x[(at + i) % x.length] += v * Math.exp(-i / len * 5) * (Math.sin(w * i + ph) * (1 - rough) + N() * rough); } };
/** noise with its highs rolled off, breathing slowly at `beats` whole swells per loop */
const bed = (x, soft, v, beats = 0, deep = .5) => { let a = 0, b = 0; const n = x.length, p = Math.random() * 6, fade = Math.floor(n * .1), head = new Float32Array(fade); for (let i = 0; i < n + fade; i++) { a += (N() - a) * soft; b += (a - b) * soft; const s = b * v * (beats ? 1 - deep / 2 + deep / 2 * Math.sin(TAU * beats * i / n + p) * Math.sin(TAU * (beats * 2 + 1) * i / n) : 1); if (i < fade) head[i] = s; else if (i < n) x[i] += s; else { const k = (i - n) / fade; x[i - n] += s * Math.sqrt(1 - k) + head[i - n] * Math.sqrt(k); } } };

/** what the tyres roll on */
export function tyres(c) {
  const make = (f, rms = .16) => { const [b, x, R] = buffer(c, 3.7, 1); f(x[0], R); level(x, rms); return b; };
  return {
    trail: make((x, R) => { bed(x, .16, 5); grains(x, R, 420, 900, 4200, 4, .8, .7); grains(x, R, 40, 300, 900, 9, 1.1, .4); }), // packed earth with grit on it
    rock: make((x, R) => { bed(x, .3, 2); grains(x, R, 260, 500, 2600, 7, 1, .35); grains(x, R, 26, 180, 520, 22, 1.6, .2); }),
    grass: make((x, R) => { bed(x, .5, 2.4, 13, .9); grains(x, R, 160, 1800, 6500, 6, .35, 1); }),
    mud: make((x, R) => { bed(x, .07, 14, 5, .6); for (let n = 34; n > 0; n--) { const at = Math.floor(Math.random() * x.length), len = Math.floor(R * (.02 + Math.random() * .05)), f = 160 + Math.random() * 260, v = .5 + Math.random(); for (let i = 0; i < len; i++) { const t = i / len; x[(at + i) % x.length] += v * Math.sin(Math.PI * t) * Math.sin(TAU * f * (1 + t * 1.3) * i / R) * .8; } } }), // sucking and popping
    wood: make((x, R) => { bed(x, .05, 16); for (let k = 0; k < 11; k++) { const at = Math.floor(k / 11 * x.length), len = Math.floor(R * .12), f = 118 + Math.random() * 26; for (let i = 0; i < len; i++) x[(at + i) % x.length] += Math.exp(-i / len * 5) * (Math.sin(TAU * f * i / R) + .5 * Math.sin(TAU * f * 2.31 * i / R) + N() * .25) * 1.3; } }), // hollow, a knock for every plank
  };
}
export function rain(c) { const [b, x, R] = buffer(c, 5.3, 2); for (const d of x) { bed(d, .85, .5); grains(d, R, 900, 1800, 7500, 3, .9, .6); grains(d, R, 60, 500, 1500, 10, 1.1, .3); } level(x, .15); return b; }
export function leaves(c) { const [b, x, R] = buffer(c, 9.1, 2); for (const d of x) { bed(d, .6, 1.6, 3, .8); grains(d, R, 240, 2200, 7000, 5, .22, 1); } level(x, .13); return b; }
export function crickets(c) { const [b, x, R] = buffer(c, 6, 2); for (let k = 0; k < 7; k++) { const f = 3900 + Math.random() * 900, beats = Math.round(6 * (1.6 + Math.random() * 1.4)), p = Math.random(), v = .3 + Math.random() * .7, off = Math.random(); for (let n = 0; n < beats; n++) for (let j = 0; j < 4; j++) { const at = Math.floor(((n + off) / beats + j * .0045) * x[0].length), len = Math.floor(R * .018); for (let i = 0; i < len; i++) { const s = v * Math.sin(Math.PI * i / len) ** 2 * Math.sin(TAU * f * i / R); x[0][(at + i) % x[0].length] += s * p; x[1][(at + i) % x[1].length] += s * (1 - p); } } } level(x, .07); return b; }

/** The space around you. Woods: a scatter of early taps off trunks and a short dark tail. Valley: long slaps back from the hillsides. */
export function space(c, valley) {
  const [b, x, R] = buffer(c, valley ? 2.6 : 1.1, 2), slaps = valley ? [.24, .39, .52, .81, 1.15] : [];
  for (const d of x) { let low = 0; for (let i = 0; i < d.length; i++) { const t = i / R, k = valley ? .16 * Math.exp(-t * 2.2) : .42 * Math.exp(-t * 5); low += (N() - low) * k; d[i] = low * (valley ? .5 * Math.exp(-t * 2.4) * Math.min(1, t / .12) : Math.exp(-t * 6.5)); }
    for (let n = valley ? 0 : 46; n > 0; n--) { const t = .006 + Math.random() ** 1.6 * .16; d[Math.floor(t * R)] += (Math.random() < .5 ? -1 : 1) * .7 * Math.exp(-t * 16); }
    for (const s of slaps) { const at = Math.floor((s + Math.random() * .02) * R), len = Math.floor(R * (.03 + s * .07)); let q = 0; for (let i = 0; i < len && at + i < d.length; i++) { q += (N() - q) * .25; d[at + i] += q * Math.exp(-i / len * 4) * .55 * Math.exp(-s * 1.1); } } }
  let e = 0; for (const d of x) for (let i = 0; i < d.length; i++) e += d[i] * d[i]; const k = Math.sqrt(2 / e); for (const d of x) for (let i = 0; i < d.length; i++) d[i] *= k; return b;
}
/** a crack somewhere, then the long roll as the rest of the bolt arrives */
export function thunder(c) {
  const [b, x, R] = buffer(c, 7, 2, 22050), rolls = Array.from({ length: 9 }, () => [Math.random() ** 1.5 * 4, .25 + Math.random() * .9, .4 + Math.random() * .8, Math.random()]);
  x.forEach((d, ear) => { let a = 0, q = 0; for (let i = 0; i < d.length; i++) { const t = i / R, w = N(); a += (w - a) * .035; q += (a - q) * .06; let v = 0; for (const [s, len, loud, side] of rolls) if (t > s) v += loud * Math.min(1, (t - s) / .06) * Math.exp(-(t - s) / len) * (ear ? side + .4 : 1.4 - side); d[i] = q * v * 9 + (w * .4 + a * 3) * .5 * Math.exp(-t / .07) * (t > .01 ? 1 : 0); d[i] *= Math.min(1, (d.length - i) / (R * 1.2)); } });
  level(x, .17); return b;
}

/** teeth in the freehub: clicks per turn of the wheel */
export const TEETH = 36;
/** One sound per tooth. A sprung steel pawl drops off the tooth, strikes the ring, bounces once, and the hub shell rings with it. No two teeth are cut quite alike, so every turn of the wheel has the same faint pattern. */
export function pawls(c) {
  const R = c.sampleRate, len = Math.floor(R * .016); return Array.from({ length: TEETH }, () => {
    const b = c.createBuffer(1, len, R), x = b.getChannelData(0), hard = .75 + Math.random() * .25, bounce = Math.floor(R * (.0019 + Math.random() * .0008)), tones = [[1750, .0032, .3], [3350, .0024, .55], [5200, .0017, .5], [8100, .0011, .32]].map(([f, t, v]) => [f * (.985 + Math.random() * .03) * 2 * Math.PI / R, t * R, v]); let last = 0;
    const strike = (at, v) => { for (let i = 0; at + i < len; i++) { let y = 0; for (const [w, t, k] of tones) y += Math.sin(w * i) * Math.exp(-i / t) * k; const e = Math.random() * 2 - 1; y += (e - last) * .5 * Math.exp(-i / (R * .00035)); last = e; x[at + i] += y * v; } };
    strike(0, hard * .6); strike(bounce, hard * .2); for (let i = 0; i < 60; i++) x[len - 1 - i] *= i / 60; return b; });
}
/** A big crowd out of a small one: `n` stretches of a recording of people, each at its own moment, height and place from left to right, laid over each other as one endless loop. */
export function throng(c, b, { T = 13, n = 80, low = .74, high = 1.16, long = 1.9, level = .16, dull = 0 } = {}) {
  const R = c.sampleRate, L = Math.floor(R * T), src = b.getChannelData(0), out = c.createBuffer(2, L, R), l = out.getChannelData(0), r = out.getChannelData(1);
  for (let k = 0; k < n; k++) {
    const rate = low + Math.random() * (high - low), len = Math.floor(R * (.8 + Math.random() * long)), room = src.length - len * rate - 2; if (room < 1) continue;
    const from = Math.random() * room, at = Math.floor((k + Math.random()) / n * L), side = Math.random(), v = .4 + Math.random() * .6, a = Math.cos(side * Math.PI / 2) * v, z = Math.sin(side * Math.PI / 2) * v;
    for (let i = 0; i < len; i++) { const p = from + i * rate, q = Math.floor(p), y = (src[q] + (src[q + 1] - src[q]) * (p - q)) * Math.sin(Math.PI * i / len) ** 2, t = (at + i) % L; l[t] += y * a; r[t] += y * z; }
  }
  if (dull) { const q = 1 - Math.exp(-2 * Math.PI * dull / R); for (const x of [l, r]) for (let twice = 0; twice < 2; twice++) { let y = x[L - 1]; for (let i = 0; i < L; i++) x[i] = y += (x[i] - y) * q; } } // far off, only the low hum of it carries
  let e = 0; for (let i = 0; i < L; i++) e += l[i] * l[i] + r[i] * r[i]; e = level / (Math.sqrt(e / L / 2) || 1); for (let i = 0; i < L; i++) { l[i] = Math.tanh(l[i] * e); r[i] = Math.tanh(r[i] * e); } return out; // the same loudness every time
}
