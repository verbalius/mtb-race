// Racing with friends: the lobby, the shared start, what goes over the wire and the shared finish. The host's browser rides the computer riders and calls the start and the end.
import { Room, validCode } from './net.js';
import { caps } from './hud.js';
import { Voice } from './voice.js';
import { FRIENDS, Remote, clean, lineup, pack, unpack } from './remote.js';
const $ = (id) => document.getElementById(id),
  SHARED = ['course', 'weather', 'laps', 'stages', 'time', 'level'],
  SITE = 'https://verbalius.github.io/mtb-race/';

export class Online {
  /** game: { opts, allowed, look, shared, start, go, end, menu, say, hit, sky, field, done } */
  constructor(game) {
    this.game = game;
    this.voice = new Voice(() => this.draw());
    this.slotId = [];
    this.talk = new Set();
    this.role = null;
    this.phase = 'lobby';
    this.players = [];
    this.ping = new Map();
    this.sentT = 0;
    this.invited = validCode(new URLSearchParams(location.hash.slice(1)).get('race'));
    $('friends').onclick = () => (this.role ? 0 : this.host());
    $('join').onclick = () => this.join();
    $('leave').onclick = () => this.leave();
    $('copy').onclick = () => this.copy();
    $('mic').onclick = () => this.voice.toggle();
    this.draw();
    addEventListener('pagehide', () => this.room?.close());
  }
  get on() {
    return !!this.role;
  }
  get racing() {
    return this.on && this.phase === 'race';
  }
  get host_() {
    return this.role === 'host';
  }
  _open(role) {
    this.role = role;
    this.own = Object.fromEntries(SHARED.map((k) => [k, this.game.opts[k]]));
    this.error = '';
    this.phase = 'lobby';
    this.players = [];
    this.code = this.list = this.last = null;
    this.joined = this.away = false;
  }
  host() {
    this._open('host');
    this.players = [{ id: 'host', ...clean(this.game.look()) }];
    this.room = new Room({
      open: (code) => {
        this.code = code;
        this._lobby();
      },
      join: () => {},
      data: (id, m) => this._asHost(id, m),
      gone: (id) => this._gone(id),
      fail: (t) => this.stop(t),
    });
    this.room.host();
    this.voice.open((to, m) => this._voiceTo(to, m));
    this.draw();
  }
  join() {
    this._open('guest');
    this.code = this.invited;
    this.room = new Room({
      open: () => {},
      join: (id) => {
        this.hostId = id;
        this.room.send(id, { t: 'hi', me: this.game.look() });
      },
      data: (id, m) => this._asGuest(m),
      gone: () => this.stop('The host has left, so the race is over.'),
      fail: (t) => this.stop(t),
    });
    this.room.join(this.invited);
    this.voice.open((to, m) => this._voiceTo(to, m));
    this.draw();
  }
  /** guests reach each other through the host */
  _voiceTo(to, m) {
    if (this.host_) this.room?.send(to, { t: 'rtc', from: this.room.id, m });
    else this.room?.send(this.hostId, { t: 'rtc', to, m });
  }
  leave() {
    this.stop('');
    this.invited = null;
    history.replaceState(null, '', location.pathname + location.search);
    this.draw();
  }
  /** back to racing alone, with your own course choice */
  stop(text) {
    if (!this.role) return;
    const guest = this.role === 'guest';
    this.voice.close();
    this.talk = new Set();
    this.game.soften(1);
    this.room.close();
    this.role = this.room = null;
    this.phase = 'lobby';
    this.error = text;
    this.joined = false;
    this.list = null;
    this.game.menu();
    if (guest) this.game.shared(this.own);
    this.draw();
  }

  // ---- the host's side
  _asHost(id, m) {
    const p = this.players.find((q) => q.id === id);
    if (m.t === 'hi' && !p) {
      const no =
        this.phase !== 'lobby'
          ? 'They are racing right now. Try again when they finish.'
          : this.players.length >= FRIENDS
            ? 'That race is full.'
            : null;
      if (no) {
        this.room.send(id, { t: 'no', why: no });
        return this.room.drop(id);
      }
      this.players.push({ id, ...clean(m.me) });
      this._lobby();
    } else if (!p) return;
    else if (m.t === 'me') {
      Object.assign(p, clean(m.me));
      this._lobby();
    } else if (m.t === 'rtc') {
      if (m.to === this.room.id) this.voice.signal(id, m.m);
      else if (m.to !== id && this.players.some((q) => q.id === m.to))
        this.room.send(m.to, { t: 'rtc', from: id, m: m.m });
    } else if (m.t === 'ready') {
      p.ready = true;
      this._allReady();
    } else if (m.t === 'pong') this.ping.set(id, Math.min(1, (performance.now() - m.k) / 1000 || 0));
    else if (m.t === 's' && this.phase !== 'lobby') {
      const q = unpack(m.r?.[0]);
      if (q) this._put({ ...q, slot: p.slot }, this._lag(id));
    } else if (m.t === 'hit') {
      const to = this.players.find((q) => q.slot === m.to);
      if (to && to !== p && to.id !== 'host') this.room.send(to.id, { ...this._hit(m), by: p.slot });
      else if (to !== p) this.game.hit(this._hit(m).to, this._hit(m).q, p.slot);
    }
  }
  _hit(m) {
    return { t: 'hit', to: Math.round(+m.to) || 0, q: m.q < 0 ? -1 : 1, by: Math.round(+m.by) || 0 };
  }
  _lag(id) {
    return (this.ping.get(id) || 0.06) / 2 + 0.02;
  }
  _lobby() {
    const list = lineup(this.players)
        .slice(0, this.players.length)
        .map(({ name, color, number }) => ({ name, color, number })),
      shared = Object.fromEntries(SHARED.map((k) => [k, this.game.opts[k]]));
    this.list = list;
    const ids = (this.ids = this.players.map((p) => (p.id === 'host' ? this.room.id : p.id)));
    this.voice.sync(ids.slice(1));
    this.players.forEach((p, i) => {
      if (i) this.room.send(p.id, { t: 'lobby', you: i, list, ids, shared, racing: this.phase !== 'lobby' });
    });
    this.draw();
  }
  begin() {
    if (!this.host_ || this.phase !== 'lobby' || this.players.length < 2) return;
    this.phase = 'load';
    const grid = lineup(this.players).map(({ name, color, number, skin, bike, human, woman }) => ({
      name,
      color,
      number,
      skin,
      bike,
      human,
      woman,
    }));
    this.players.forEach((p, i) => {
      p.slot = i;
      p.ready = !i;
      p.done = false;
    });
    const ids = (this.slotId = this.players.map((p, i) => (i ? p.id : this.room.id)));
    this.firstHome = null;
    this.homeT = 0;
    const shared = Object.fromEntries(SHARED.map((k) => [k, this.game.opts[k]])),
      sky = this.game.start(grid, 0, null);
    this.kind = sky;
    this.players.forEach((p, i) => {
      if (i) this.room.send(p.id, { t: 'load', grid, ids, you: i, shared, sky });
    });
    this.late = setTimeout(() => this._allReady(true), 15000);
    this.draw();
  }
  _allReady(force) {
    if (this.phase !== 'load' || (!force && !this.players.every((p) => p.ready))) return;
    clearTimeout(this.late);
    this.phase = 'race';
    for (const p of this.players)
      if (p.id !== 'host') this.room.send(p.id, { t: 'go', late: (this.ping.get(p.id) || 0) / 2 });
    this.game.go(0);
  }
  _gone(id) {
    const p = this.players.find((q) => q.id === id);
    if (!p) return;
    const name = (this.list?.[this.players.indexOf(p)] || p).name;
    this.players = this.players.filter((q) => q !== p);
    if (this.phase === 'race' || this.phase === 'load') {
      this.game.say(`${name || 'a friend'} has left`);
      this.game.alone(p.slot);
      this._allReady();
    }
    this._lobby();
  }

  // ---- a guest's side
  _asGuest(m) {
    const names = (l) =>
      l.slice(0, 8).map((p) => ({
        ...p,
        ...(({ name, color, number, bike, woman }) => ({
          name,
          woman,
          color: color || '#dc4a38',
          number: number || 1,
          bike: p.human ? bike : undefined,
        }))(clean(p)),
        skin: /^#[0-9a-f]{6}$/.test(p.skin) ? p.skin : undefined,
      }));
    const peers = (l) => (Array.isArray(l) ? l.slice(0, FRIENDS).map(String) : []);
    if (m.t === 'no') {
      this.stop(String(m.why).slice(0, 90));
    } else if (m.t === 'rtc') this.voice.signal(String(m.from), m.m);
    else if (m.t === 'ping') {
      this.room.send(this.hostId, { t: 'pong', k: m.k });
      this.lag = Math.min(0.5, +m.lag || 0.05);
    } else if (m.t === 'lobby' && Array.isArray(m.list)) {
      this.list = names(m.list);
      this.you = +m.you;
      this.ids = peers(m.ids);
      this.voice.sync(this.ids.filter((id) => id !== this.room.id));
      this.away = !!m.racing;
      this.last = this._allowed(m.shared);
      if (this.phase === 'lobby') this.game.shared(this.last);
      this.joined = true;
      this.draw();
    } else if (m.t === 'load' && Array.isArray(m.grid) && m.grid.length === 8) {
      this.phase = 'load';
      this.slotId = peers(m.ids);
      this.you = Math.min(7, Math.max(0, +m.you || 0));
      this.game.shared(this._allowed(m.shared), true);
      this.game.start(names(m.grid), this.you, this.game.allowed.sky(m.sky));
      this.room.send(this.hostId, { t: 'ready' });
      this.draw();
    } else if (m.t === 'go' && this.phase === 'load') {
      this.phase = 'race';
      this.game.go(Math.min(1, Math.max(0, +m.late || 0)));
    } else if (m.t === 's' && Array.isArray(m.r)) {
      if (this.phase !== 'lobby')
        for (const a of m.r) {
          const q = unpack(a);
          if (q) this._put(q, (this.lag || 0.05) + 0.02);
        }
    } else if (m.t === 'hit') this.game.hit(this.you, this._hit(m).q, this._hit(m).by);
    else if (m.t === 'sky') {
      const k = this.game.allowed.sky(m.kind);
      if (k) this.game.sky(k);
    } else if (m.t === 'end' && this.phase === 'race' && Array.isArray(m.rows)) {
      const rows = m.rows.filter((r) => Array.isArray(r) && r[0] >= 0 && r[0] < 8 && Number.isFinite(r[1]));
      if (rows.length) this._end(rows);
    }
  }
  _allowed(s) {
    const out = {};
    for (const k of SHARED) if (this.game.allowed[k](String(s?.[k]))) out[k] = String(s[k]);
    return out;
  }

  // ---- both
  _put(q, lag) {
    this.game
      .field()
      .rivals.find((r) => r.slot === q.slot && r instanceof Remote)
      ?.take(q, lag);
  }
  /** settings or rider changed in the menu */
  changed() {
    if (this.host_) {
      Object.assign(this.players[0], clean(this.game.look()));
      this._lobby();
    } else if (this.role) this.room.send(this.hostId, { t: 'me', me: this.game.look() });
  }
  /** I ran into a rider who lives in another browser: let them know they went down */
  struck(slot, q) {
    const m = { t: 'hit', to: slot, q, by: this.game.field().me.slot };
    if (this.host_) {
      const p = this.players.find((o) => o.slot === slot);
      if (p) this.room.send(p.id, m);
    } else this.room.send(this.hostId, m);
  }
  tick(now) {
    if (!this.role) return;
    this._voices();
    if (this.host_ && now - (this.pingT || 0) > 1000) {
      this.pingT = now;
      for (const p of this.players)
        if (p.id !== 'host') this.room.send(p.id, { t: 'ping', k: now, lag: this._lag(p.id) });
    }
    if (this.phase !== 'race' || now - this.sentT < 48) return;
    this.sentT = now;
    const { me, rivals } = this.game.field();
    if (!this.host_) return this.room.send(this.hostId, { t: 's', r: [pack(me, me.slot)] }, true);
    const all = [me, ...rivals].map((r) => pack(r, r.slot));
    for (const p of this.players)
      if (p.id !== 'host') this.room.send(p.id, { t: 's', r: all.filter((a) => a[0] !== p.slot) }, true);
    const kind = this.game.kind();
    if (kind !== this.kind) {
      this.kind = kind;
      this.room.all({ t: 'sky', kind });
    }
    // everyone home, or long enough after the first of us
    const people = [me, ...rivals.filter((r) => r.human && r.remote)],
      home = people.filter((r) => r.finished || r.finishTime != null || r.evac);
    if (home.some((r) => !r.evac) && !this.firstHome) this.firstHome = now;
    if (home.length === people.length) this.homeT ||= now;
    else this.homeT = 0;
    if ((this.homeT && now - this.homeT > 4000) || (this.firstHome && now - this.firstHome > 120000)) {
      const rows = this.game.rows();
      this.room.all({ t: 'end', rows });
      this._end(rows);
    }
  }
  /** who is talking: on their name in the lobby and on the trail, and the game quietens for friends */
  _voices() {
    const talk = (this.talk = this.voice.talking()),
      v = this.voice,
      mine = this.host_ ? 0 : this.you;
    if (this.phase === 'lobby')
      [...$('people').children].forEach((li, i) =>
        li.classList.toggle('talk', talk.has(i === mine ? 'me' : this.ids?.[i])),
      );
    const others = [...talk].filter((t) => t !== 'me'),
      soft = others.length ? 0.45 : 1;
    if (soft !== this.softness) this.game.soften((this.softness = soft));
    const names = others
        .map((id) => this.game.field().rivals.find((r) => r.slot === this.slotId.indexOf(id))?.name)
        .filter(Boolean),
      text = `[T] ${v.asking ? 'starting mic' : v.error ? 'mic not available' : v.blocked ? 'press any key to hear friends' : v.silent ? 'mic is silent' : v.on ? (v.waiting.length ? 'mic connecting' : 'mic on') : 'mic off'}${names.length ? ' · ' + names.join(', ') + ' talking' : ''}`;
    if (this.said !== text) {
      this.said = text;
      caps($('voice'), text);
    }
    $('voice').classList.toggle('live', talk.has('me'));
  }
  _micNote(v) {
    const name = (id) => this.list?.[this.ids?.indexOf(id)]?.name || 'a friend',
      all = (l) => new Intl.ListFormat('en').format(l.map(name)),
      late = v.waiting,
      reached = v.ids.filter((id) => !late.includes(id));
    if (v.blocked) return 'Click anywhere to hear your friends.';
    if (!v.on) return v.mic ? 'You are muted.' : 'You can hear friends without turning yours on.';
    if (v.silent) return 'Your microphone is on but silent. Check which one the browser and computer are using.';
    if (v.stuck.length)
      return `Your voice can’t get through to ${all(v.stuck)}. Still trying, but one of your networks may block it: a phone hotspot often helps.`;
    if (v.unheard.length) return `Connected. ${all(v.unheard)} may need to click the game once to hear you.`;
    if (late.length) return `Connecting your voice to ${all(late)}…`;
    return reached.length
      ? `${all(reached)} can hear you. Headphones prevent echo.`
      : 'Your microphone is on. Friends will hear you when they join.';
  }
  _end(rows) {
    this.phase = 'end';
    this.game.end(rows);
  }
  /** from the results back to the lobby */
  again() {
    this.phase = 'lobby';
    this.game.menu();
    if (this.host_) this._lobby();
    else if (this.last) this.game.shared(this.last);
    this.draw();
  }

  // ---- the lobby in the menu
  get link() {
    return (location.protocol === 'file:' ? SITE : location.origin + location.pathname) + '#race=' + this.code;
  }
  async copy() {
    const b = $('copy');
    try {
      await navigator.clipboard.writeText(this.link);
      b.textContent = 'copied';
    } catch {
      $('link').select();
      b.textContent = 'press ⌘C or Ctrl+C';
    }
    setTimeout(() => (b.textContent = 'copy link'), 1800);
  }
  draw() {
    const on = this.on,
      guest = this.role === 'guest',
      ready = guest ? this.joined && this.list : this.code,
      n = this.players.length,
      invited = this.invited && !on;
    $('lobby').hidden = !on && !this.invited && !this.error;
    document.body.toggleAttribute('data-guest', guest);
    document.body.toggleAttribute('data-online', on);
    $('friends').hidden = on || !!this.invited;
    $('watch').hidden = on || !!this.invited;
    $('join').hidden = !invited;
    $('leave').hidden = !on && !this.invited;
    $('leave').textContent = on ? 'leave' : 'race alone';
    $('go').hidden = invited;
    $('go').parentElement.hidden = invited;
    $('talkbox').hidden = !on || !ready;
    {
      const v = this.voice;
      $('mic').textContent = v.asking
        ? 'waiting for permission'
        : v.on
          ? 'mute microphone'
          : v.mic
            ? 'unmute microphone'
            : 'turn on microphone';
      $('mic').setAttribute('aria-pressed', v.on);
      $('micnote').textContent = v.error || this._micNote(v);
      $('voice').hidden = !on;
    }
    $('invite').hidden = !(this.host_ && this.code);
    if (this.host_ && this.code) $('link').value = this.link;
    $('quit').textContent = on ? 'leave the race' : 'quit to menu';
    $('tomenu').textContent = on ? 'leave' : 'menu';
    $('ptitle').textContent = on ? 'still racing' : 'paused';
    $('go').disabled = on && (guest || n < 2);
    $('go').textContent = !on
      ? $('go').dataset.text || 'start race'
      : guest
        ? 'waiting for the host'
        : n < 2
          ? 'waiting for friends'
          : `start with ${n} riders`;
    $('lstate').textContent =
      this.error ||
      (invited
        ? 'A friend has invited you to race. Pick your rider and bike, then join.'
        : !on
          ? ''
          : !ready
            ? guest
              ? 'Joining…'
              : 'Opening a race…'
            : guest
              ? this.away
                ? 'The others are still racing.'
                : 'You’re in. The host picks the course and starts the race.'
              : `Send this link to up to ${FRIENDS - 1} friends and keep this page open.`);
    $('lstate').classList.toggle('bad', !!this.error);
    $('people').replaceChildren(
      ...(ready && this.list ? this.list : []).map((p, i) => {
        const li = document.createElement('li'),
          dot = document.createElement('i'),
          b = document.createElement('b');
        dot.style.background = p.color;
        b.textContent = p.number;
        li.append(dot, b, p.name + (i === (guest ? this.you : 0) && p.name !== 'you' ? ' (you)' : ''));
        return li;
      }),
    );
  }
}
