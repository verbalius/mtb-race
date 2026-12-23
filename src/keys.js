// Which key does what. Actions keep the places of their keys (`e.code`), so they work on any keyboard; the names shown are whatever is printed on this one.
import { store } from './store.js';
const WIN = typeof navigator !== 'undefined' && /Win/.test(navigator.platform || '');
/** action: [what it is called, its usual keys]. On Windows, tapping Shift five times brings up Sticky Keys, so E comes first there */
export const ACTIONS = {
  pedal: ['pedal', ['ArrowUp']],
  brake: ['brake', ['ArrowDown']],
  left: ['steer left', ['ArrowLeft']],
  right: ['steer right', ['ArrowRight']],
  sprint: ['sprint', WIN ? ['KeyE', 'ShiftLeft', 'ShiftRight'] : ['ShiftLeft', 'ShiftRight', 'KeyE']],
  hop: ['jump', ['Space']],
  whip: ['whip (hold in the air)', ['KeyW']],
  harder: ['harder gear', ['KeyA']],
  easier: ['easier gear', ['KeyZ']],
  brakeF: ['front brake', ['KeyS']],
  brakeR: ['rear brake', ['KeyX']],
  drink: ['drink', ['KeyD']],
  eat: ['eat', ['KeyC']],
  reset: ['back to trail', ['KeyR']],
  restart: ['restart', ['Backspace']],
  camera: ['camera', ['KeyV']],
  pause: ['pause', ['KeyP']],
  mute: ['mute', ['KeyM']],
  mic: ['microphone', ['KeyT']],
  flat: ['get a flat (practice)', ['KeyF']],
};
/** keys that are held rather than pressed */
export const HELD = ['pedal', 'brake', 'left', 'right', 'sprint', 'whip', 'brakeF', 'brakeR'];
/** messages name keys as they usually are; this says which action is meant */
const TOKENS = {
  '↑': 'pedal',
  '↓': 'brake',
  '←': 'left',
  '→': 'right',
  shift: 'sprint',
  space: 'hop',
  W: 'whip',
  A: 'harder',
  Z: 'easier',
  S: 'brakeF',
  X: 'brakeR',
  D: 'drink',
  C: 'eat',
  R: 'reset',
  V: 'camera',
  P: 'pause',
  M: 'mute',
  T: 'mic',
  F: 'flat',
  backspace: 'restart',
};
const PLAIN = {
  ArrowUp: '↑',
  ArrowDown: '↓',
  ArrowLeft: '←',
  ArrowRight: '→',
  ShiftLeft: 'shift',
  ShiftRight: 'shift',
  Space: 'space',
  Backspace: 'backspace',
  Enter: 'enter',
  Tab: 'tab',
  CapsLock: 'caps',
  Minus: '-',
  Equal: '=',
  BracketLeft: '[',
  BracketRight: ']',
  Semicolon: ';',
  Quote: "'",
  Comma: ',',
  Period: '.',
  Slash: '/',
  Backslash: '\\',
  Backquote: '`',
};
/** the same actions on a gamepad, as printed on most of them */
export const PAD = {
  pedal: 'RT',
  brake: 'LT',
  brakeF: 'LT',
  brakeR: 'LB',
  left: '◀ stick',
  right: 'stick ▶',
  sprint: 'X',
  hop: 'A',
  whip: 'B',
  harder: 'RB',
  easier: 'LB',
  drink: 'Y',
  eat: 'pad ↓',
  reset: 'pad →',
  restart: 'view',
  camera: 'pad ↑',
  pause: 'menu',
};
const NEVER = /^(Escape|Meta|Control|Alt|OS|F\d)/;

export class Keys {
  constructor() {
    this.map = Object.fromEntries(Object.entries(ACTIONS).map(([a, [, k]]) => [a, [...k]]));
    this.printed = new Map();
    this.pad = false;
    this.two = false;
    try {
      for (const [a, k] of Object.entries(JSON.parse(store.get('loam.keys') || '{}')))
        if (ACTIONS[a] && Array.isArray(k) && k.length && k.every((c) => typeof c === 'string' && !NEVER.test(c)))
          this.map[a] = k;
    } catch {
      /* unreadable: the usual keys */
    }
  }
  action(code) {
    for (const a in this.map) if (this.map[a].includes(code)) return a;
    return code === 'Escape' ? 'pause' : null;
  }
  /** Gives an action a new key. Whoever had that key takes the old one, so nothing is left without. False if the key can't be used. */
  bind(action, code) {
    if (NEVER.test(code)) return false;
    const old = this.map[action],
      had = Object.keys(this.map).find((a) => a !== action && this.map[a].includes(code));
    if (had) {
      const rest = this.map[had].filter((c) => c !== code);
      this.map[had] = rest.length ? rest : [old[0]];
    }
    this.map[action] = [code];
    this.save();
    return true;
  }
  usual() {
    this.map = Object.fromEntries(Object.entries(ACTIONS).map(([a, [, k]]) => [a, [...k]]));
    this.save();
  }
  save() {
    const out = {};
    for (const a in this.map) if (this.map[a].join() !== ACTIONS[a][1].join()) out[a] = this.map[a];
    store.set('loam.keys', JSON.stringify(out));
  }
  /** what is printed on a key here. French and German keyboards have other letters in the same places */
  name(code) {
    return PLAIN[code] || this.printed.get(code) || code.replace(/^(Key|Digit)/, '').replace('Numpad', 'num ');
  }
  /** every key press teaches us a letter, for browsers that won't say. True if it was news */
  learn(e) {
    if (!/^Key/.test(e.code) || !/^[a-z]$/i.test(e.key || '')) return false;
    const k = e.key.toUpperCase(),
      was = this.name(e.code);
    this.printed.set(e.code, k);
    return was !== k;
  }
  async ask() {
    try {
      for (const [c, k] of await navigator.keyboard.getLayoutMap())
        if (/^Key/.test(c) && /^\p{L}$/u.test(k)) this.printed.set(c, k.toUpperCase());
      return true;
    } catch {
      return false;
    }
  }
  /** the name of an action's key, or its button while a gamepad is in use */
  label(action) {
    return this.pad && PAD[action] ? PAD[action] : this.name(this.map[action][0]);
  }
  all(action) {
    return [...new Set(this.map[action].map((c) => this.name(c)))].join(' / ');
  }
  /** a key named in a message: '↑' or 'D' */
  token(t) {
    return TOKENS[t] ? this.label(TOKENS[t]) : t;
  }
}
export const keys = new Keys();
