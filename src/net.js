// Browser-to-browser connections. The public PeerJS service only introduces the players; the race itself never passes through it.
import { Peer } from 'peerjs';
const PREFIX = 'loam-sim-',
  LETTERS = 'abcdefghjkmnpqrstuvwxyz23456789',
  newCode = () => [...crypto.getRandomValues(new Uint8Array(10))].map((b) => LETTERS[b % LETTERS.length]).join('');
export const validCode = (c) => (/^[a-z0-9]{10}$/.test(c || '') ? c : null);
const WHY = {
  'peer-unavailable': 'That race is no longer open. Ask for a new link.',
  'browser-incompatible': 'This browser can’t connect directly to others.',
  network: 'Couldn’t reach the connecting service. Check your internet and try again.',
  'server-error': 'The connecting service isn’t answering. Try again in a minute.',
  'socket-error': 'Couldn’t reach the connecting service. Try again.',
};

/** One room: the host holds a line to every guest, a guest only to the host. `on` gets open(code), join(id), data(id, message), gone(id), fail(text). */
export class Room {
  constructor(on) {
    this.on = on;
    this.lines = new Map();
    this.heard = new Map();
    this.closed = false;
    this.timer = setInterval(() => this._check(), 1000);
  }
  host(tries = 0) {
    const code = newCode(),
      peer = (this.peer = new Peer(PREFIX + code));
    this.id = PREFIX + code; // kept here: the peer forgets its own name while the introductions service is away
    let open = false;
    peer.on('open', () => {
      if (!open) {
        open = true;
        this.on.open(code);
      }
    });
    peer.on('connection', (c) => this._line(c));
    peer.on('error', (e) => {
      if (e.type === 'unavailable-id' && tries < 3) {
        peer.destroy();
        this.host(tries + 1);
      } else if (!open) this._fail(e.type);
    });
    this._stay(peer);
  }
  join(code) {
    const peer = (this.peer = new Peer());
    peer.on('open', (id) => {
      this.id ??= id;
      if (!this.lines.size) this._line(peer.connect(PREFIX + code, { reliable: true, serialization: 'json' }));
    });
    peer.on('error', (e) => {
      if (!this.lines.size) this._fail(e.type);
    });
    this._stay(peer);
    this.limit = setTimeout(() => {
      if (!this.lines.size)
        this._fail(
          null,
          'Couldn’t connect. One of your networks may block direct connections: try another, such as a phone hotspot.',
        );
    }, 20000);
  }
  _stay(peer) {
    peer.on('disconnected', () =>
      setTimeout(() => {
        if (!this.closed && !peer.destroyed && peer.disconnected) peer.reconnect();
      }, 3000),
    );
  } // the introductions service dropped us; the players stay connected
  _line(c) {
    const lost = () => {
      if (this.lines.get(c.peer) !== c) return;
      this.lines.delete(c.peer);
      if (!this.closed) this.on.gone(c.peer);
    };
    c.on('open', () => {
      if (this.closed) return;
      clearTimeout(this.limit);
      this.lines.set(c.peer, c);
      this.heard.set(c.peer, performance.now());
      this.on.join(c.peer);
    });
    c.on('data', (m) => {
      if (this.closed || this.lines.get(c.peer) !== c || !m || typeof m !== 'object') return;
      this.heard.set(c.peer, performance.now());
      this.on.data(c.peer, m);
    });
    c.on('close', lost);
    c.on('error', lost);
  }
  /** a closed laptop says no goodbye */
  _check() {
    for (const [id, c] of this.lines) {
      this.send(id, { t: 'beat' });
      if (performance.now() - this.heard.get(id) > 15000) {
        this.lines.delete(id);
        c.close();
        this.on.gone(id);
      }
    }
  }
  /** `skippable` messages are dropped rather than queued when the line is slow: a newer one follows */
  send(id, m, skippable = false) {
    const c = this.lines.get(id);
    if (!c?.open || (skippable && c.dataChannel?.bufferedAmount > 16000)) return;
    c.send(m);
  }
  all(m, skippable) {
    for (const id of this.lines.keys()) this.send(id, m, skippable);
  }
  drop(id) {
    const c = this.lines.get(id);
    this.lines.delete(id);
    setTimeout(() => c?.close(), 600);
  }
  _fail(type, text) {
    if (this.closed) return;
    this.close();
    this.on.fail(text || WHY[type] || 'The connection failed. Try again.');
  }
  close() {
    this.closed = true;
    clearInterval(this.timer);
    clearTimeout(this.limit);
    this.peer?.destroy();
  }
}
