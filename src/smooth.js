// The simulation moves in fixed steps, the screen refreshes whenever it likes. In between, everyone is drawn part of the way from the last step to the next, so fast screens show even motion.
import { lerp, angDiff } from './track.js';
const PLAIN = ['x', 'y', 'z', 's', 'pitch', 'lean', 'steer', 'crank', 'whipA'],
  KEYS = [...PLAIN, 'yaw'],
  FAR = 1; // FAR: metres in one step that can only be a jump to somewhere else
/** Never more than 60 pictures a second: a faster screen only makes the computer hot and loud. Says whether it is time for the next one */
export class Beat {
  constructor(fps = 60) {
    this.gap = 1000 / fps;
    this.due = 0;
  }
  ready(t) {
    if (t < this.due - 1.5) return false; // screens are never exactly on time
    this.due = Math.max(this.due + this.gap, t); // an uneven screen still averages out, and a pause is not caught up on
    return true;
  }
}
export class Smooth {
  constructor() {
    this.was = new WeakMap();
    this.real = [];
  }
  /** before every step: where everyone is now */
  note(riders) {
    for (const r of riders) {
      let w = this.was.get(r);
      if (!w) this.was.set(r, (w = {}));
      for (const k of KEYS) w[k] = r[k];
    }
  }
  /** put everyone `k` (0..1) of the way from the step before to the latest one, until `restore` */
  apply(riders, k) {
    for (const r of riders) {
      const w = this.was.get(r);
      if (!w || Math.hypot(r.x - w.x, r.y - w.y, r.z - w.z) > FAR) continue;
      const real = {};
      for (const q of KEYS) real[q] = r[q];
      this.real.push([r, real]);
      for (const q of PLAIN)
        if (Number.isFinite(w[q]) && Number.isFinite(r[q]) && !(q === 's' && Math.abs(r.s - w.s) > FAR))
          r[q] = lerp(w[q], r[q], k);
      r.yaw = w.yaw + angDiff(r.yaw, w.yaw) * k;
    }
  }
  restore() {
    for (const [r, real] of this.real) Object.assign(r, real);
    this.real.length = 0;
  }
}
