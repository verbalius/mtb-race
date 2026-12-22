// Real recordings, trimmed and packed into the page. Sources are listed in sounds/README.md. Until they are unpacked, the sounds worked out in code play instead.
import birds from './sounds/birds.mp3'; import body from './sounds/body.mp3'; import cheer from './sounds/cheer.mp3'; import cowbell from './sounds/cowbell.mp3';
import horn from './sounds/horn.mp3'; import howl from './sounds/howl.mp3'; import metal from './sounds/metal.mp3'; import rain from './sounds/rain.mp3'; import shot from './sounds/shot.mp3'; import thunder from './sounds/thunder.mp3'; import tyres from './sounds/tyres.mp3';
const FILES = { birds, body, cheer, cowbell, horn, howl, metal, rain, shot, thunder, tyres };
/** what plays round and round, and how many seconds its end melts into its beginning */
const LOOPS = { birds: 1.5, howl: .12, rain: 1, tyres: .6 };
/** when the bell is struck, in seconds */
export const STRIKES = [0, .38, 1.21, 1.72, 2.36, 3.77, 4.42, 5.24, 5.97, 6.76];

const mono = (c, x, R) => { const b = c.createBuffer(1, x.length, R); b.getChannelData(0).set(x); return b; };
/** drop the silence that packing adds at the front, so a shot is heard the moment it is fired */
function tight(c, b) { const x = b.getChannelData(0); let i = 0; while (i < x.length - 1 && Math.abs(x[i]) < .02) i++; return mono(c, x.subarray(Math.max(0, i - 40)), b.sampleRate); }
function seamless(c, b, melt) {
  const x = b.getChannelData(0), R = b.sampleRate, edge = Math.floor(.06 * R), n = Math.floor(melt * R), L = x.length - 2 * edge - n, y = new Float32Array(L); y.set(x.subarray(edge, edge + L));
  for (let i = 0; i < n; i++) { const k = i / n; y[i] = x[edge + i] * Math.sqrt(k) + x[edge + L + i] * Math.sqrt(1 - k); } return mono(c, y, R);
}
/** all of them, or as many as this browser can unpack */
export async function recordings(c) {
  const out = {}; await Promise.all(Object.entries(FILES).map(async ([k, bytes]) => { try { const b = await c.decodeAudioData(bytes.slice().buffer); out[k] = LOOPS[k] ? seamless(c, b, LOOPS[k]) : tight(c, b); } catch { /* the made-up one stays */ } })); return out;
}
