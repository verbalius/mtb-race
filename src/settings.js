// Volume, comfort and keys: how the game is shown and played, whatever the race. Opened from the menu or a pause.
import { store } from './store.js';
import { ACTIONS, keys } from './keys.js';
const $ = (id) => document.getElementById(id),
  calm = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
export { calm }; // less movement asked for in the system settings
const USUAL = { all: 1, crowd: 1, voices: 1, shake: !calm, blur: !calm, buzz: true };
/** only what makes sense survives from storage */
export function read(text) {
  const out = { ...USUAL };
  try {
    const s = JSON.parse(text || '{}');
    for (const k in USUAL)
      if (typeof s?.[k] === typeof USUAL[k]) out[k] = typeof s[k] === 'number' ? Math.min(1, Math.max(0, s[k])) : s[k];
  } catch {
    /* the usual */
  }
  return out;
}
export const settings = read(store.get('loam.settings'));
export class Panel {
  /** changed(): volumes or comfort; relabel(): keys have other names now */
  constructor(changed, relabel) {
    this.changed = changed;
    this.relabel = relabel;
    this.waiting = null;
    for (const k of ['all', 'crowd', 'voices']) {
      const e = $('v-' + k);
      e.value = settings[k] * 100;
      e.oninput = () => {
        settings[k] = e.value / 100;
        this.keep();
      };
    }
    for (const k of ['shake', 'blur', 'buzz']) {
      const e = $('c-' + k);
      e.checked = settings[k];
      e.onchange = () => {
        settings[k] = e.checked;
        this.keep();
      };
    }
    $('setclose').onclick = () => this.open(false);
    $('keysusual').onclick = () => {
      keys.usual();
      this.draw();
      relabel();
    };
    addEventListener(
      'keydown',
      (e) => {
        // first in line: a key being chosen must not also ride the bike
        if (!this.on) return;
        if (this.waiting) {
          e.preventDefault();
          e.stopImmediatePropagation();
          if (e.code === 'Escape') this.wait(null);
          else if (keys.bind(this.waiting, e.code)) {
            keys.learn(e);
            this.wait(null);
            relabel();
          } else $('keynote').textContent = 'That key can’t be used. Try another.';
          return;
        }
        if (e.code === 'Escape') {
          e.preventDefault();
          e.stopImmediatePropagation();
          this.open(false);
        } else e.stopImmediatePropagation();
      },
      true,
    );
    this.draw();
  }
  get on() {
    return 'settings' in document.body.dataset;
  }
  open(on) {
    this.wait(null);
    if (on) {
      this.from = document.activeElement;
      document.body.dataset.settings = '';
      this.draw();
      $('setclose').focus();
    } else {
      delete document.body.dataset.settings;
      this.from?.focus?.();
    }
  }
  keep() {
    store.set('loam.settings', JSON.stringify(settings));
    this.changed();
  }
  wait(a) {
    this.waiting = a;
    $('keynote').textContent = a ? `Press a key for “${ACTIONS[a][0]}”, or Esc to leave it.` : '';
    this.draw();
  }
  draw() {
    const at = document.activeElement?.dataset?.action;
    $('keylist').replaceChildren(
      ...Object.entries(ACTIONS).map(([a, [name]]) => {
        const b = document.createElement('button'),
          s = document.createElement('span'),
          k = document.createElement('kbd');
        b.dataset.action = a;
        s.textContent = name;
        k.textContent = this.waiting === a ? '…' : keys.all(a);
        b.append(s, k);
        b.onclick = () => this.wait(a);
        return b;
      }),
    );
    if (at) $('keylist').querySelector(`[data-action=${at}]`)?.focus();
  }
}
