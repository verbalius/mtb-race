// How a frame turns a bump into shock travel, and pedalling into speed instead of bobbing.
import { clamp } from './track.js';

/**
 * lever: leverage ratio at the start and end of the travel. The wheel moves this much further than the shock; a falling ratio makes the end of the travel firmer.
 * air: how far an air spring squeezes its chamber at full travel (0 = coil, a straight line). fork: the same for the fork.
 * down / back: damping as a share of critical, wheel moving up into the travel and coming back out.
 * knee: wheel speed (m/s) from which the damper starts to give way, so that a sharp hit is swallowed and not passed on.
 * squat: how much of the squat under power the chain cancels (1 = the bike neither sinks nor rises). rise: the same for the rear brake, which then also stiffens the rear end.
 * pop: height of a bunny hop next to the cross-country bike.
 */
export const LINKS = {
  // cross-country: pedalling first. A firm platform, and the chain holds the bike up
  hardtail: { lever: [1, 1], air: 0, fork: 0.42, down: 0.5, back: 0.65, knee: 8, squat: 1, rise: 0, pop: 1.03 },
  full: { lever: [2.55, 2.15], air: 0.4, fork: 0.42, down: 0.5, back: 0.65, knee: 8, squat: 1, rise: 1, pop: 1 },
  // 4-cross: pop. Firmer the deeper it goes, and quick to come back
  enduro: { lever: [2.95, 2.2], air: 0.25, fork: 0.5, down: 0.45, back: 0.45, knee: 8, squat: 1, rise: 1, pop: 1.1 },
  // downhill: grip and plushness. A coil that starts moving at once, a long soft middle, slow to come back so it never kicks
  dh: { lever: [3.2, 2.1], air: 0, fork: 0.5, down: 0.45, back: 0.75, knee: 6, squat: 0.78, rise: 0.8, pop: 0.94 },
};
const squeeze = (u, air) => (air ? (Math.pow(1 - air * u, -1.3) - 1) / (1.3 * air) : u);
/** leverage ratio at `x` (0 to 1) of the travel */
export const leverage = ([a, b], x) => a + (b - a) * x;
/** share of the shock's stroke used at `x` of the wheel's travel */
export const stroke = ([a, b], x) => (Math.abs(a - b) < 1e-6 ? x : Math.log(a / leverage([a, b], x)) / Math.log(a / b));
const push = (lever, air, x) => squeeze(stroke(lever, x), air) / leverage(lever, x);
/** Push of the spring at the wheel at `x` of its travel, as a multiple of the weight on it. Exactly 1 at `sag`. */
export const spring = (lever, air, sag, x) => {
  const q = clamp(x, 0, 1);
  return push(lever, air, q) / push(lever, air, sag);
};
/** Stiffness there: change of push for a full travel's worth of movement */
export const rate = (lever, air, sag, x) => {
  const q = clamp(x, 0.02, 0.98);
  return (spring(lever, air, sag, q + 0.02) - spring(lever, air, sag, q - 0.02)) / 0.04;
};
