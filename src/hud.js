import { clamp, lerp } from './track.js';
import { TIPS, HOLD, tipsOn, tipAt, SAVE, tiring } from './tips.js';
import { keys } from './keys.js';
import { calm } from './settings.js';
import { whereabouts } from './enduro.js';
import { mendTime, HEART, gearsOf } from './physics.js';
const PW = 230; // width of the elevation graph beside the map
const $ = (id) => document.getElementById(id);
export const fmt = (t) => (t == null ? '–' : `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`);

/** text with keys in it: [D] is drawn as a keycap */
export function caps(el, text) {
  if (!text.includes('[')) {
    el.textContent = text;
    return;
  }
  el.replaceChildren(
    ...text
      .split(/(\[[^\]]+\])/)
      .filter(Boolean)
      .map((t) => {
        if (t[0] !== '[') return t;
        const k = document.createElement('kbd');
        k.textContent = keys.token(t.slice(1, -1));
        return k;
      }),
  );
}

/** one line of the split board: how far off the best so far, green when ahead, red when behind, and the place */
export const splitRow = ({ off, place, t }) => ({
  kind: off == null ? '' : off < 0 ? 'up' : 'down',
  text: off == null ? fmt(t) : `${off < 0 ? '-' : '+'}${Math.abs(off).toFixed(3)}`,
  place: `(${place})`,
});

export class Hud {
  constructor(track) {
    this.t = track;
    this.msgs = [];
    this.cache = {};
    this.tips = track.course.tips ? tipsOn(track) : [];
    this.obstacles = this.tips.filter((q) => !['start', 'sprint', 'gears', 'feed', 'brakes'].includes(q.key)); // the lessons teach the keys
    this.dangers = this.tips.filter((q) => ['drop', 'steps', 'jump', 'double'].includes(q.key)); // worth interrupting a lesson for
    const N = track.N,
      X = track.px,
      Z = track.pz,
      x0 = Math.min(...X),
      x1 = Math.max(...X),
      z0 = Math.min(...Z),
      z1 = Math.max(...Z),
      dpr = Math.min(devicePixelRatio || 1, 2);
    const setup = (id, w, h) => {
      const c = $(id);
      c.width = w * dpr;
      c.height = h * dpr;
      c.style.width = w + 'px';
      c.style.height = h + 'px';
      const g = c.getContext('2d');
      g.scale(dpr, dpr);
      return g;
    };
    this.map = setup('map', 190, 190);
    this.prof = setup('profile', PW, 64);
    const k = Math.min(170 / (x1 - x0), 150 / (z1 - z0));
    this.pt = (x, z) => [95 + (x - (x0 + x1) / 2) * k, 85 + (z - (z0 + z1) / 2) * k];
    this.path = new Path2D();
    const end = track.run ? Math.round(track.span / track.ds) : N;
    for (let i = 0; i <= end; i += 4) {
      const p = this.pt(X[i % N], Z[i % N]);
      i ? this.path.lineTo(...p) : this.path.moveTo(...p);
    }
    if (!track.run) this.path.closePath();
    // the trail line, coloured by gradient; drawn once and reused
    this.base = document.createElement('canvas');
    this.base.width = 190 * dpr;
    this.base.height = 190 * dpr;
    const b = this.base.getContext('2d');
    b.scale(dpr, dpr);
    b.lineJoin = b.lineCap = 'round';
    b.strokeStyle = 'rgba(20,34,34,.55)';
    b.lineWidth = 8;
    b.stroke(this.path);
    b.lineWidth = 4;
    const flat = [255, 248, 234],
      up = [214, 48, 36],
      mid = [245, 160, 40],
      down = [52, 120, 235],
      mix = (a, c, t) => `rgb(${a.map((v, i) => Math.round(lerp(v, c[i], t)))})`;
    const tint = (g) =>
      g > 0.02
        ? g < 0.08
          ? mix(flat, mid, (g - 0.02) / 0.06)
          : mix(mid, up, clamp((g - 0.08) / 0.08, 0, 1))
        : g < -0.02
          ? mix(flat, down, clamp((-g - 0.02) / 0.1, 0, 1))
          : mix(flat, flat, 0);
    for (let i = 0; i < end; i += 4) {
      const s = i * track.ds,
        g = (track.samp(track.py, s + 8) - track.samp(track.py, s - 4)) / 12;
      b.strokeStyle = tint(g);
      b.beginPath();
      b.moveTo(...this.pt(X[i], Z[i]));
      b.lineTo(...this.pt(X[(i + 4) % N], Z[(i + 4) % N]));
      b.stroke();
    }
    const key = b.createLinearGradient(62, 0, 128, 0);
    [-0.12, -0.06, 0, 0.08, 0.16].forEach((g, i) => key.addColorStop(i / 4, tint(g)));
    b.fillStyle = 'rgba(20,34,34,.55)';
    b.fillRect(60, 176, 70, 9);
    b.fillStyle = key;
    b.fillRect(62, 178, 66, 5);
    b.font = '500 12px "Avenir Next","Segoe UI",sans-serif';
    b.fillStyle = '#fff8ea';
    b.shadowColor = 'rgba(20,34,34,.8)';
    b.shadowBlur = 3;
    b.textBaseline = 'middle';
    b.textAlign = 'right';
    b.fillText('down', 55, 180);
    b.textAlign = 'left';
    b.fillText('up', 135, 180);
    const lo = Math.min(...track.py),
      hi = Math.max(...track.py);
    this.py = (s) => 54 - ((track.samp(track.py, s) - lo) / (hi - lo)) * 38;
    this.area = new Path2D();
    this.area.moveTo(0, 64);
    for (let x = 0; x <= PW; x += 3) this.area.lineTo(x, this.py(Math.min((x / PW) * track.span, track.L - 0.01)));
    this.area.lineTo(PW, 64);
  }
  txt(id, v) {
    if (this.cache[id] !== v) {
      this.cache[id] = v;
      caps($(id), v);
    }
  }
  bar(id, v, warn) {
    const k = Math.round(v * 2) / 2;
    if (this.cache[id] !== k) {
      this.cache[id] = k;
      $(id).style.transform = `scaleX(${k / 100})`;
      $(id).parentElement.classList.toggle('low', k < warn);
    }
  }
  /** the times at the last split: { title, rows: [{ n, name, color, me, gap }] }, or null to take them away. The first five, and always the rider being followed */
  board(b) {
    const e = $('board'),
      key = b ? JSON.stringify(b) : '';
    if (key === this.boarded) return;
    this.boarded = key;
    e.classList.toggle('on', !!b);
    if (!b) return;
    const own = b.rows.findIndex((r) => r.me),
      show = b.rows.filter((r, i) => i < (own > 4 ? 4 : 5) || i === own);
    e.replaceChildren(
      ...[[b.title], ...show].map((r, i) => {
        const d = document.createElement('div');
        if (!i) {
          d.className = 'ttl';
          d.textContent = r[0];
          return d;
        }
        d.className = 'w' + (r.n === 1 ? ' first' : '') + (r.me ? ' me' : '');
        for (const v of [r.n, r.name, r.gap]) {
          const s = document.createElement('span');
          s.textContent = v;
          d.append(s);
        }
        d.style.setProperty('--c', r.color);
        return d;
      }),
    );
  }
  /** a run against the clock as on television: { name, number, t, splits: [{ off, place, t }] }, or null for any other race */
  timed(q) {
    if (this.cache.tv !== !!q) $('tv').hidden = !(this.cache.tv = !!q);
    if (!q) return;
    this.txt('tvclock', fmt(q.t));
    this.txt('tvno', String(q.number ?? ''));
    if (this.cache.tvname !== q.name) {
      this.cache.tvname = q.name;
      const parts = q.name.trim().split(/\s+/),
        b = document.createElement('b');
      b.textContent = parts.pop();
      $('tvname').replaceChildren(...(parts.length ? [parts.join(' ') + ' '] : []), b);
    }
    const key = q.name + q.splits.length;
    if (this.cache.tvsplits === key) return;
    this.cache.tvsplits = key;
    const put = (tag, cls, ...kids) => {
      const e = document.createElement(tag);
      e.className = cls;
      e.append(...kids);
      return e;
    };
    $('tvsplits').replaceChildren(
      ...(q.splits.length ? [put('div', 'ttl', this.t.stages.length ? 'after stage' : 'intermediate')] : []),
      ...q.splits.map((s, i) => {
        const w = splitRow(s);
        return put(
          'div',
          `s ${w.kind}${i === q.splits.length - 1 ? ' new' : ''}`,
          put('i', '', String(i + 1)),
          put('span', '', w.text + ' ', put('small', '', w.place)),
        );
      }),
    );
  }
  /** enduro: how long you still have to get to the next start. `left` in seconds, below zero when late; null hides it */
  due(stage, left) {
    const on = left != null;
    if (this.cache.dueOn !== on) $('due').hidden = !(this.cache.dueOn = on);
    if (!on) return;
    const s = Math.abs(left < 0 ? Math.floor(left) : Math.ceil(left)),
      cls = left < 0 ? 'late' : left < 15 ? 'soon' : '';
    this.txt('duesay', left < 0 ? `late for stage ${stage + 1}` : `start of stage ${stage + 1} in`);
    this.txt('duet', `${left < 0 ? '+' : ''}${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`);
    if (this.cache.duecls !== cls) $('due').className = this.cache.duecls = cls;
  }
  /** a number that has just changed jumps a little, in a colour that says whether that is good */
  _pop(id, color) {
    $(id).animate?.(
      [
        { transform: calm ? 'none' : 'scale(1.35)', color },
        { transform: 'none', color, offset: 0.35 },
        { transform: 'none' },
      ],
      { duration: 1100, easing: 'ease-out' },
    );
  }
  say(text, big = false, t = 2.4) {
    this.msg = { text, big, t };
    const e = $('msg');
    caps(e, text);
    e.className = 'on' + (big ? ' big' : '');
    if (big && !calm)
      e.animate?.(
        [
          { transform: 'scale(1.5)', opacity: 0 },
          { transform: 'none', opacity: 1 },
        ],
        {
          duration: 170,
          easing: 'ease-out',
        },
      );
  }
  /** advice on saving the legs, in every race: one line for a few seconds, and the same one not again for a while */
  _legs(dt, r, auto) {
    if (this.legs?.r !== r || r.time < this.legs.time) this.legs = { r, was: r.stamina, key: '', t: 0, said: {} }; // a new race
    const a = this.legs;
    a.time = r.time;
    a.t += dt;
    if (dt > 0) a.was += (r.stamina - a.was) * Math.min(1, dt * 0.7);
    if (a.key && a.t < 6 && !r.finished) return a.key;
    a.key = '';
    const own = (k) => (auto && (k === 'drink' || k === 'eat') ? '' : k), // they are about to do that by themselves
      key = a.t > 14 || !Object.keys(a.said).length ? own(tiring(r, r.stamina < a.was - 4)) : '';
    if (!key || r.time - (a.said[key] ?? -99) < 50) return '';
    a.said[key] = r.time;
    a.t = 0;
    return (a.key = key);
  }
  /**
   * What to do about the obstacle ahead (`o`: the menu options, or null outside practice), else the next lesson, else about tired legs (`all`: the menu options, always).
   * While there are lessons only the dangerous obstacles interrupt, and only once they are close; the others get their turn when the lessons are over.
   */
  coach(dt, r, o, all = o, tutor = null) {
    this.tipT = (this.tipT || 0) + dt;
    const learning = !!tutor && !tutor.over && !r.finished && !!all,
      idle = r.state === 'service' || r.finished,
      at =
        o && !idle ? tipAt(learning ? this.dangers : tutor ? this.obstacles : this.tips, r.dist < 0 ? 0 : r.s) : null,
      t = at && !(learning && at.s0 - r.s > 24) ? at : null,
      // a tip about an obstacle is given time to be read before a lesson comes back
      wait = learning && !t && this.tipOf === 'obstacle' && this.tipText && this.tipT < HOLD,
      teach = learning && !t && !wait && !idle;
    if (tutor) {
      tutor.shown = teach;
      tutor.step(dt, r);
    }
    if (wait) return;
    const lesson = teach ? tutor.say(all) : '',
      save = all && !t && !lesson ? this._legs(dt, r, all.feed === 'auto') : '',
      text = t ? TIPS[t.key](o) : lesson || (save ? SAVE[save](all) : ''),
      mark = lesson ? tutor.mark : '';
    if (this.cache.mark !== mark) {
      this.cache.mark = mark;
      if (mark) $('tip').dataset.mark = mark;
      else delete $('tip').dataset.mark;
      $('tip').classList.toggle('well', !!lesson && tutor.well > 0);
    }
    if (
      text === this.tipText ||
      (o && !lesson && this.tipOf !== 'lesson' && this.tipText && !r.finished && this.tipT < HOLD)
    )
      return;
    this.tipText = text;
    this.tipOf = t ? 'obstacle' : lesson ? 'lesson' : 'legs';
    this.tipT = 0;
    if (text) caps($('tip'), text);
    $('tip').className = text ? 'on' : '';
  }
  update(dt, r, race, cam) {
    if (this.msg && (this.msg.t -= dt) < 0) {
      $('msg').className = '';
      this.msg = null;
    }
    const { place, field, gap } = race;
    if (this.place && place !== this.place && r.dist > 20) this._pop('pos', place < this.place ? '#9bdc86' : '#ff9a86');
    this.place = place;
    this.txt('pos', String(place));
    this.txt('field', '/' + field);
    this.txt(
      'lapno',
      this.t.stages.length
        ? whereabouts(this.t, r.dist)
        : this.t.run
          ? `${Math.round(Math.max(0, this.t.run - Math.max(0, r.dist)))} m to go`
          : `lap ${Math.min(r.lap + 1, r.laps)}/${r.laps}`,
    );
    this.txt('clock', fmt(r.time));
    this.txt('gap', gap);
    this.txt('weather', race.weather);
    this.bar('energy', r.energy, 0);
    this.bar('stamina', r.stamina, Math.min(22, r.energy * 0.6));
    this.bar('water', r.water, 25);
    if (this.cache.light !== !!r.light) {
      this.cache.light = !!r.light;
      $('sup').hidden = $('waterbox').hidden = !!r.light;
    }
    this.txt('speed', String(Math.round(r.v * 3.6)));
    this.load(r);
    const G = gearsOf(r);
    if ($('cogs').children.length !== G.length) {
      $('cogs').innerHTML = G.map(
        (_, i) => `<i style="height:${Math.round(34 - (i / (G.length - 1)) * 25)}px"></i>`,
      ).join('');
      this.cache.g = null;
    }
    this.txt('gear', String(r.gear + 1));
    if (this.cache.g !== r.gear) {
      this.cache.g = r.gear;
      [...$('cogs').children].forEach((e, i) => e.classList.toggle('on', i === r.gear));
    }
    this.txt('bpm', String(Math.round(r.hr)));
    const zone = r.bonked ? 'bonk' : r.hr >= HEART.red ? 'red' : r.hr >= 160 ? 'high' : '';
    if (this.cache.hr !== zone) {
      this.cache.hr = zone;
      $('heart').className = zone;
    }
    $('hicon').style.animationDuration = (60 / r.hr).toFixed(2) + 's';
    $('redline').style.transform = `scaleX(${(r.bonked ? 1 : r.redT / HEART.limit).toFixed(2)})`;
    const cad = r.cadence,
      hint =
        r.state !== 'ride'
          ? ''
          : r.squeal > 0.15
            ? 'wet brakes'
            : r.sliding && r.v > 1
              ? r.onIce
                ? 'on ice!'
                : r.sliding + ' tyre sliding'
              : r.endo > 0.3
                ? 'easy on the front brake'
                : r.easing > 0.35
                  ? 'braking for you'
                  : !r.pedalling
                    ? ''
                    : r.spinning && r.v > 0.5
                      ? 'rear wheel slipping'
                      : cad < 60
                        ? 'burning legs' + (r.gear ? ' · [Z] easier' : '')
                        : cad > 108
                          ? 'heart racing' + (r.gear < G.length - 1 ? ' · [A] harder' : '')
                          : `${Math.round(cad)} rpm`;
    this.txt('cadence', hint); // gear gauge: where this gear puts the legs at this speed. Middle: comfortable. Left: too easy, spinning out. Right: too hard, grinding.
    const legs = (Math.max(r.v, 1.9) / G[r.gear]) * 60,
      idle = r.v < 0.8 && !r.pedalling, // standing still, no gear is too hard
      want = idle ? 0.5 : clamp(legs > 88 ? 0.5 - (legs - 88) / 80 : 0.5 + (88 - legs) / 96, 0.02, 0.98);
    this.needle = lerp(this.needle ?? 0.5, want, Math.min(1, dt * 9));
    $('needle').style.left = (this.needle * 100).toFixed(1) + '%';
    const live = r.state === 'ride' && !idle;
    if (this.cache.gg !== live) {
      this.cache.gg = live;
      $('gauge').style.opacity = this.cache.gg ? 1 : 0.35;
    }
    $('cadence').classList.toggle(
      'warn',
      r.squeal > 0.15 || r.endo > 0.3 || !!r.sliding || r.spinning || (cad > 0 && (cad < 60 || cad > 108)),
    );
    const sup = r.bottles.join() + '|' + r.snacks;
    if (this.cache.sup !== sup) {
      this.cache.sup = sup;
      $('bottles').innerHTML = r.bottles
        .map((b) => `<span class="bottle"><i style="height:${(b / 3) * 100}%"></i></span>`)
        .join('');
      $('snacks').innerHTML = r.snacks ? '<span class="snack"></span>'.repeat(r.snacks) : '<em>none</em>';
    }
    // balance hugs the rider and only appears when it matters
    const B = $('balance'),
      tip = r.tip || 0,
      show = r.state === 'ride' && Math.abs(tip) > 0.12;
    B.style.opacity = show ? 1 : 0;
    if (show) {
      const v = { x: 0, y: 0 },
        p = race.screen(cam);
      v.x = p.x;
      v.y = p.y;
      B.style.transform = `translate(${v.x}px,${v.y}px)`;
      B.firstElementChild.style.transform = `scaleX(${clamp(-tip, -1, 1)})`; // left is plus on the trail
      B.lastElementChild.style.transform = `translateX(${clamp(-tip, -1, 1) * 52}px)`;
      B.classList.toggle('low', Math.abs(tip) > 0.62);
    }
    const N = $('nose'),
      nose = r.dive || 0,
      dips = r.state === 'ride' && Math.abs(nose) > 0.15;
    N.style.opacity = dips ? 1 : 0;
    if (dips) {
      const p = race.screen(cam);
      N.style.transform = `translate(${p.x}px,${p.y}px)`;
      N.firstElementChild.style.transform = `scaleY(${-nose})`; // up: over the bars
      N.lastElementChild.style.transform = `translateY(${-nose * 37}px)`;
      N.classList.toggle('low', Math.abs(nose) > 0.62);
    }
    // what is coming up
    let c = '',
      d = '',
      cls = '';
    if (r.state === 'run') {
      const z = r.nearestZone();
      c =
        (r.flat === 'chain' ? 'chain snapped' : r.flat + ' puncture') +
        `: let go of [↑] to fix it here (${Math.ceil(mendTime(r) - r.mend)} s)${r.limp && r.flat !== 'chain' ? ', or press it to ride on' : ''}${this.t.zones.length ? ', or run to the tech zone' : ''}`;
      d = !this.t.zones.length ? '' : z.back < z.ahead ? `${Math.round(z.back)} m back` : `${Math.round(z.ahead)} m`;
      cls = 'alert';
      if (r.mending) {
        c =
          (r.flat === 'chain' ? 'joining the chain' : `plugging the ${r.flat} tyre`) +
          (r.limp && r.flat !== 'chain' ? ' · [↑] to ride on it' : ' · [↑] to run instead');
        d = Math.max(0, mendTime(r) - r.mend).toFixed(1) + ' s';
      }
    } else if (r.state === 'service') {
      c = r.flat === 'chain' ? 'fitting a new chain' : `changing ${r.flat} wheel`;
      d = Math.max(0, 6.5 - r.stateT).toFixed(1) + ' s';
      cls = 'alert';
    } else if (r.left) {
      c = 'off course: go back in where you left it, or press [R]';
      d = `${Math.max(0, Math.round(this.t.delta(r.s, r.left.s)))} m back`;
      cls = 'alert';
    } else if (!r.finished) {
      let b = 1e9,
        n;
      for (const q of this.t.callouts) {
        const w = this.t.wrap(q.s - r.s);
        if (w < b) {
          b = w;
          n = q;
        }
      }
      for (const q of this.t.callouts) {
        const w = q.danger && !n?.danger ? this.t.wrap(q.s - r.s) : 1e9;
        if (w < 45) {
          b = w;
          n = q;
        }
      } // danger close behind something harmless is what matters
      if (b < 65) {
        c =
          (n.type !== 'roots'
            ? ''
            : race.ice > 0.5
              ? 'icy '
              : race.snow > 0.5
                ? 'snowy '
                : race.wet > 0.35
                  ? 'wet '
                  : '') + n.label;
        d = Math.round(b) + ' m';
        cls =
          n.type === 'zone'
            ? 'zone'
            : n.danger
              ? 'alert danger'
              : (Math.max(race.wet, race.ice || 0, race.snow || 0) > 0.35 && n.type === 'roots') ||
                  ['drop', 'edge'].includes(n.type)
                ? 'alert'
                : '';
      }
    }
    const f = r.finished || r.evac ? null : r.slowDrop(),
      q = !r.finished && r.tooSlow();
    if (q) {
      c = 'too slow for the canyon: take the ledge on the left';
      d = Math.max(0, Math.round(this.t.delta(q.s0 + q.up, r.s))) + ' m';
      cls = 'alert';
    } else if (f) {
      c = `too slow for the drop: speed up or go ${f.safe > 0 ? 'left' : 'right'}`;
      d = Math.max(0, Math.round(this.t.delta(f.s1, r.s))) + ' m';
      cls = 'alert';
    }
    if (r.limp && r.state === 'ride' && !r.finished && (!c || r.time - r.limpT < 6))
      ((c = r.padded
        ? `${r.limp} tyre is flat, but the insert holds: ride on with care, or stop anywhere to fix it`
        : `${r.limp} tyre is flat: ride on gently, or brake to a stop to fix it`),
        (d = ''),
        (cls = 'alert'));
    if (r.evac) c = d = cls = '';
    this.txt('note', c);
    this.txt('noted', d);
    if (this.cache.cls !== cls + !!c) {
      this.cache.cls = cls + !!c;
      $('callout').className = cls + (r.state === 'run' ? ' long' : '') + (c ? ' on' : '');
    }
    this.draw(r, race);
  }
  /** g-force: the load right now, and the worst of the last couple of seconds. The bar is full at 12 g. */
  load(r) {
    const g = r.g ?? 1,
      top = r.gPeak || 0;
    this.txt('gnow', g.toFixed(1));
    this.txt('gpk', top > 1.8 ? `peak ${top.toFixed(1)}` : '');
    $('gbar').style.transform = `scaleX(${clamp(g / 12, 0, 1).toFixed(3)})`;
    const k = top > 8 ? 'bad' : top > 4 ? 'hard' : '';
    if (this.cache.gk !== k) {
      this.cache.gk = k;
      $('gbox').className = k;
    }
  }
  /** the few things worth reading when nobody is riding */
  watch(dt, r, race, time, laps) {
    if (this.msg && (this.msg.t -= dt) < 0) {
      $('msg').className = '';
      this.msg = null;
    }
    const done = r.finishTime != null;
    this.txt('pos', String(race.place));
    this.txt('field', '/' + race.field);
    this.txt(
      'lapno',
      done
        ? 'finished'
        : this.t.stages.length
          ? whereabouts(this.t, r.dist)
          : this.t.run
            ? `${Math.round(Math.max(0, this.t.run - r.dist))} m to go`
            : `lap ${clamp(Math.floor(r.dist / this.t.L) + 1, 1, laps)}/${laps}`,
    );
    this.txt('clock', fmt(done ? r.finishTime : time));
    this.txt('gap', race.gap);
    this.txt('weather', race.weather);
    this.txt('speed', String(Math.round(r.v * 3.6)));
    this.txt('wname', r.name);
    if (this.cache.wc !== r.color) {
      this.cache.wc = r.color;
      $('wdot').style.background = r.color;
    }
    this.txt(
      'wdoing',
      r.state === 'crash'
        ? 'down'
        : r.state === 'service'
          ? 'with the mechanic'
          : r.state === 'run'
            ? r.mending
              ? r.flat === 'chain'
                ? 'joining the chain'
                : 'fixing a flat'
              : 'running to the tech zone'
            : r.sprinting
              ? 'sprinting'
              : r.tired
                ? 'out of breath'
                : r.pedalling
                  ? 'pedalling'
                  : r.braking
                    ? 'braking'
                    : 'coasting',
    );
    for (const id of ['balance', 'nose']) if ($(id).style.opacity !== '0') $(id).style.opacity = 0;
    if (this.cache.cls !== 'watch') {
      this.cache.cls = 'watch';
      $('callout').className = '';
    }
    this.draw(r, race);
  }
  draw(r, race) {
    if ((this.n = (this.n || 0) + 1) % 3) return;
    const g = this.map,
      T = this.t,
      at = (s) => (s > T.span ? (s > T.L - 20 ? 0 : PW) : (s / T.span) * PW),
      dot = (g, x, y, c, q) => {
        g.beginPath();
        g.arc(x, y, q, 0, 7);
        g.fillStyle = c;
        g.fill();
      };
    g.clearRect(0, 0, 190, 190);
    g.drawImage(this.base, 0, 0, 190, 190);
    for (const z of T.zones) {
      const p = T.at((z.s0 + z.s1) / 2);
      const [x, y] = this.pt(p.x, p.z);
      g.fillStyle = '#1d2c2b';
      g.fillRect(x - 6, y - 6, 12, 12);
      g.fillStyle = '#fff8ea';
      g.fillRect(x - 4, y - 1.4, 8, 2.8);
      g.fillRect(x - 1.4, y - 4, 2.8, 8);
    }
    // where each stage starts, with its number, and a flag where it ends
    T.stages.forEach(([a, b], i) => {
      const e = T.at(b),
        [u, v] = this.pt(e.x, e.z),
        q = T.at(a),
        [x, y] = this.pt(q.x, q.z);
      g.fillStyle = '#1d2c2b';
      g.fillRect(u - 4.5, v - 4.5, 9, 9);
      for (let k = 0; k < 9; k++) {
        g.fillStyle = k % 2 ? '#1d2c2b' : '#fff8ea';
        g.fillRect(u - 3.6 + (k % 3) * 2.4, v - 3.6 + Math.floor(k / 3) * 2.4, 2.4, 2.4);
      }
      dot(g, x, y, '#fff8ea', 7);
      dot(g, x, y, '#2f7d5a', 6);
      g.fillStyle = '#fff8ea';
      g.font = '700 9px "Avenir Next","Segoe UI",sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(i + 1, x, y + 0.5);
    });
    for (const o of race.rivals) dot(g, ...this.pt(o.x, o.z), o.color, 3);
    const m = this.pt(r.x, r.z);
    dot(g, ...m, '#fff8ea', 6);
    dot(g, ...m, r.color || '#dc4a38', 4.2);
    const p = this.prof;
    p.clearRect(0, 0, PW, 64);
    p.fillStyle = 'rgba(255,248,234,.3)';
    p.fill(this.area);
    const x = at(r.s);
    p.save();
    p.beginPath();
    p.rect(0, 0, x, 64);
    p.clip();
    p.fillStyle = 'rgba(255,248,234,.8)';
    p.fill(this.area);
    p.restore();
    for (const z of T.zones) {
      p.fillStyle = '#4fb6d8';
      p.fillRect((z.s0 / T.L) * PW, 58, Math.max(5, ((z.s1 - z.s0) / T.L) * PW), 6);
    }
    for (const [a, b] of T.stages) {
      p.fillStyle = '#5fc48f';
      p.fillRect(at(a), 61, at(b) - at(a), 3); // the part of the hill that counts
    }
    for (const o of race.rivals) dot(p, at(o.s), this.py(o.s) - 3, o.color, 2.5);
    dot(p, x, this.py(r.s) - 4, r.color || '#dc4a38', 5);
  }
}
