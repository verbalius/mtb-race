// Gamepads: the stick steers and the triggers brake and pedal, all by degrees. Any controller the browser knows as "standard" works.
import { clamp } from './track.js';
const DEAD = 0.14,
  B = {
    0: 'hop',
    3: 'drink',
    5: 'harder',
    8: 'restart',
    9: 'pause',
    12: 'camera',
    13: 'eat',
    14: 'easier',
    15: 'reset',
  };
/** a stick at rest is never quite at zero; past that, small moves stay small */
export const curve = (x) => {
  const k = clamp((Math.abs(x) - DEAD) / (0.96 - DEAD), 0, 1);
  return Math.sign(x) * (k * 0.45 + k * k * 0.55);
};
export class Pad {
  /** press(action) for each button as it goes down; menu(what) while nobody is riding: 'ok', 'start', 'back', 'next', 'last' */
  constructor(press, menu) {
    this.press = press;
    this.menu = menu;
    this.down = [];
    this.live = false;
  }
  /** What is held right now, or null without a gamepad. `two`: separate brakes. `riding`: buttons ride the bike instead of working the menu */
  poll(two, riding, list = navigator.getGamepads?.() || []) {
    const p = [...list].find((g) => g?.connected && g.mapping === 'standard');
    if (!p) {
      this.live = false;
      this.down = [];
      this.p = null;
      return null;
    }
    this.p = p;
    const v = (i) => {
        const b = p.buttons[i];
        return b ? Math.max(b.value || 0, b.pressed ? 0.01 : 0) : 0;
      },
      on = p.buttons.map((b) => b.pressed),
      fresh = on.map((q, i) => q && !this.down[i]);
    this.down = on;
    const steer = -curve(p.axes[0] || 0),
      gas = v(7),
      stop = v(6),
      used = on.some(Boolean) || Math.abs(steer) > 0.2;
    if (used) this.live = true;
    fresh.forEach((f, i) => {
      if (!f) return;
      if (!riding && i !== 8) {
        const m = { 0: 'ok', 9: 'start', 1: 'back', 12: 'last', 13: 'next', 14: 'last', 15: 'next' }[i];
        if (m) this.menu(m);
        return;
      }
      const a = i === 4 ? (two ? null : 'easier') : B[i];
      if (a) this.press(a);
    });
    if (!riding) return null;
    const out = { used, pedal: gas > 0.25, sprint: !!on[2], whip: !!on[1] };
    if (steer) out.steer = steer;
    if (stop > 0.06) out[two ? 'brakeF' : 'brake'] = Math.min(1, stop * 1.05);
    if (two && on[4]) out.brakeR = 1;
    return out;
  }
  /** a knock in the hands, 0 to 1 */
  buzz(k, ms = 120) {
    if (this.live && k > 0.08)
      this.p?.vibrationActuator
        ?.playEffect?.('dual-rumble', {
          duration: ms,
          strongMagnitude: Math.min(1, k),
          weakMagnitude: Math.min(1, k * 0.7),
        })
        ?.catch?.(() => {});
  }
}
/** keyboard and gamepad together: whichever asks for more */
export function both(a, b) {
  if (!b) return a;
  const o = { ...a };
  for (const k of ['pedal', 'sprint', 'whip']) o[k] = a[k] || b[k];
  for (const k of ['brake', 'brakeF', 'brakeR']) o[k] = a[k] || b[k] || false;
  if (b.steer !== undefined && !a.left && !a.right) o.steer = b.steer;
  return o;
}
