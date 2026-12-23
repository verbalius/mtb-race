// What a tyre does on dirt. A tyre only pushes when it slips a little: sideways by an angle, lengthwise by turning faster or slower than the ground goes by.
// Force rises with slip to a peak and falls once the rubber lets go. Braking, driving and cornering all draw on the same grip.
import { clamp, lerp } from './track.js';

/** Per surface: slip angle (radians) and slip ratio where grip peaks, and the share that is left in a full slide. Hard ground peaks early and lets go; soft ground gives way slowly, because the tyre ploughs. */
export const GROUND = {
  dirt: { angle: 0.13, ratio: 0.13, keep: 0.8 },
  loose: { angle: 0.21, ratio: 0.22, keep: 0.88 },
  rock: { angle: 0.1, ratio: 0.11, keep: 0.76 },
  wood: { angle: 0.1, ratio: 0.1, keep: 0.62 },
  mud: { angle: 0.3, ratio: 0.36, keep: 0.9 },
  grass: { angle: 0.22, ratio: 0.22, keep: 0.8 },
};
/** Load: twice the weight on a tyre gives a little less than twice the grip. Relax: metres a tyre rolls before a new slip angle takes full effect. Wheel: mass of one wheel as felt at its rim (kg). Turn: how hard rider and bike are to turn about the vertical (m2) */
export const RUBBER = { load: 0.9, relax: 0.32, wheel: 1.3, turn: 0.3, camber: 0.6 };

export const blend = (a, b, k) => ({
  angle: lerp(a.angle, b.angle, k),
  ratio: lerp(a.ratio, b.ratio, k),
  keep: lerp(a.keep, b.keep, k),
});
/** share of the peak force at `x` times the slip that gives the peak */
export const curve = (x, keep) => {
  const y = (2 * x) / (1 + x * x);
  return x <= 1 ? y : keep + (1 - keep) * y;
};
/** the slip that gives share `y` of the peak, on the safe side of it. Past what there is, the rider keeps turning the bars and the slip runs away */
export const slipFor = (y) => {
  const q = Math.abs(y);
  return Math.sign(y) * (q < 1e-6 ? 0 : q < 1 ? (1 - Math.sqrt(1 - q * q)) / q : 1 + Math.min(4, (q - 1) * 4));
};
/** Force of one tyre from slip along (x) and across (y), both as multiples of peak slip. `cap`: the most it can do. */
export function grip(cap, keep, x, y) {
  const all = Math.hypot(x, y);
  if (all < 1e-9) return [0, 0];
  const f = (cap * curve(all, keep)) / all;
  return [f * x, f * y];
}
/**
 * One wheel for one step. `u`: speed of its rim, `v`: speed of the ground, `push`: force of the chain on it, `brake`: the most the brake can hold (N), `side`: sideways slip.
 * The rim speed is solved for the end of the step, because a light wheel answers far quicker than a step lasts. Returns the new rim speed and the slip.
 */
export function spin(u, v, push, brake, cap, g, side, dt) {
  const m = RUBBER.wheel,
    ref = Math.max(v, 1.2),
    slip = (q) => (q - v) / (ref * g.ratio),
    left = (q) => q - u - (dt / m) * (push - brake - grip(cap, g.keep, slip(q), side)[0]);
  if (brake > 0 && left(0) >= 0) return { u: 0, x: slip(0) }; // locked
  let lo = 0,
    hi = Math.max(u, v) + (dt / m) * Math.max(push, 0) + 0.5;
  if (!brake && push <= 0) return { u: v, x: 0 }; // rolling along
  for (let i = 0; i < 18; i++) {
    const mid = (lo + hi) / 2;
    if (left(mid) > 0) hi = mid;
    else lo = mid;
  }
  const q = (lo + hi) / 2;
  return { u: clamp(q, 0, v + 9), x: slip(q) };
}
