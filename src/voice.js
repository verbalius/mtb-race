// Voices of the people in the race. Whoever turns their microphone on calls everyone else directly; listening needs no microphone. Off until asked for.
// Calls are arranged over the race's own lines, and the listener confirms once sound is playing. A call nobody confirms is made again.
import * as peerjs from 'peerjs';
const WHY = {
  NotAllowedError: 'The browser is blocking the microphone. Allow it in the address bar and try again.',
  NotFoundError: 'No microphone found.',
  NotReadableError: 'Another program is using the microphone.',
};
const line = () => new RTCPeerConnection({ iceServers: (peerjs.util ?? peerjs.default.util).defaultConfig.iceServers });
/** A call gets `first` ms to connect, and `lost` ms to come back once it has dropped. `gather`: how long to collect addresses before the first message; later ones follow by themselves */
export const CALL = { first: 30000, lost: 10000, deaf: 30000, gather: 500 };
/** Send every address as soon as it is found. Waiting for all of them can take longer than a call is given, when a relay server doesn't answer. */
const trickle = (pc, line, send) => {
  line.early = [];
  pc.onicecandidate = (e) => {
    if (e.candidate && line.sent) send(e.candidate.toJSON());
  }; // the ones found before the first message are already in it
};
const heard = async (line, c) => {
  if (!line.pc.remoteDescription) return void line.early.push(c);
  await line.pc.addIceCandidate(c).catch(() => {}); // one bad address must not end the call
};
const flush = async (line) => {
  for (const c of line.early.splice(0)) await heard(line, c);
};
/** give the nearest addresses a moment, so the first message is already useful */
const gathered = (pc, ms = CALL.gather) =>
  new Promise((done) => {
    if (pc.iceGatheringState === 'complete') return done();
    const t = setTimeout(done, ms);
    pc.addEventListener('icegatheringstatechange', () => {
      if (pc.iceGatheringState === 'complete') {
        clearTimeout(t);
        done();
      }
    });
  });
export class Voice {
  constructor(changed) {
    this.changed = changed;
    this.out = new Map();
    this.in = new Map();
    this.ids = [];
    this.fails = new Map(); // calls in a row that never got through, by person
    this.mic = null;
    this.on = this.asking = this.silent = this.blocked = false;
    this.error = '';
    this.n = Math.floor(Math.random() * 1e9);
    if (typeof addEventListener === 'function')
      for (const e of ['pointerdown', 'keydown']) addEventListener(e, () => this._wake(), true); // browsers may refuse to play sound until a click or key
  }
  /** from a click, so the browser lets us play sound. `send(id, message)` reaches one person in the race */
  open(send) {
    this.send = send;
    const C = window.AudioContext || window.webkitAudioContext;
    if (C && !this.c) this.c = new C();
    this.c?.resume();
    this.timer = setInterval(() => this.sync(), 2000);
  }
  /** everyone in the race but me */
  sync(ids = this.ids) {
    this.ids = ids;
    for (const id of [...this.out.keys()]) if (!ids.includes(id)) this._hang(id);
    for (const id of [...this.in.keys()]) if (!ids.includes(id)) this._drop(id);
    if (!this.mic || !this.send) return;
    const now = performance.now();
    for (const [id, o] of [...this.out]) {
      const s = o.pc.connectionState;
      if (s === 'connected') {
        o.wellAt = now;
        o.linked = true;
        o.linkedAt ??= now;
        this.fails.delete(id);
      }
      if (
        s === 'failed' ||
        s === 'closed' ||
        now - o.wellAt > (o.linked ? CALL.lost : CALL.first) ||
        (s === 'connected' && !o.ok && now - o.linkedAt > CALL.deaf)
      ) {
        if (!o.linked) this.fails.set(id, (this.fails.get(id) || 0) + 1);
        this._hang(id);
        this.changed();
      }
    }
    for (const id of ids) if (!this.out.has(id)) this._call(id);
  }
  async _call(id) {
    const pc = line(),
      now = performance.now(),
      o = { pc, n: ++this.n, ok: false, born: now, wellAt: now };
    this.out.set(id, o);
    const mine = () => this.out.get(id) === o;
    trickle(pc, o, (c) => mine() && this.send?.(id, { k: 'ice', to: 'in', n: o.n, c }));
    pc.onconnectionstatechange = () => mine() && this.changed();
    try {
      for (const t of this.mic.stream.getAudioTracks()) pc.addTrack(t, this.mic.stream);
      await pc.setLocalDescription(await pc.createOffer());
      await gathered(pc);
      if (mine()) {
        this.send(id, { k: 'offer', n: o.n, sdp: pc.localDescription.sdp });
        o.sent = true;
      }
    } catch {
      if (mine()) this._hang(id);
    }
    this.changed();
  }
  /** a message about a call, from someone in this race */
  async signal(from, m) {
    if (!this.send || !m || !this.ids.includes(from) || !Number.isFinite(m.n)) return;
    const o = this.out.get(from),
      v = this.in.get(from),
      sdp = typeof m.sdp === 'string' && m.sdp.length < 30000 ? m.sdp : null;
    try {
      if (m.k === 'offer' && sdp) await this._answer(from, m.n, sdp);
      else if (m.k === 'answer' && sdp && o?.n === m.n && o.pc.signalingState === 'have-local-offer') {
        await o.pc.setRemoteDescription({ type: 'answer', sdp });
        await flush(o);
      } else if (m.k === 'ice' && typeof m.c?.candidate === 'string' && m.c.candidate.length < 600) {
        const line = m.to === 'in' ? v : o;
        if (line?.n === m.n && line.early.length < 60) await heard(line, m.c);
      } else if (m.k === 'ok' && o?.n === m.n) {
        o.ok = true;
        this.changed();
      } else if (m.k === 'bye' && v?.n === m.n) this._drop(from);
    } catch {
      if (m.k === 'answer') this._hang(from);
      else this._drop(from);
    }
  }
  async _answer(from, n, sdp) {
    this._drop(from);
    const pc = line(),
      v = { pc, n, until: 0 },
      mine = () => this.in.get(from) === v;
    this.in.set(from, v);
    trickle(pc, v, (c) => mine() && this.send?.(from, { k: 'ice', to: 'out', n, c }));
    pc.ontrack = (e) => {
      if (!mine() || v.el) return;
      const stream = e.streams[0] || new MediaStream([e.track]);
      v.el = new Audio();
      v.el.srcObject = stream;
      v.el.autoplay = true;
      v.el.volume = this.volume ?? 1;
      Object.assign(v, this._meter(stream));
      this._play(from, v);
    };
    pc.onconnectionstatechange = () => {
      if (!mine()) return;
      if (pc.connectionState === 'failed') this._drop(from);
      else if (pc.connectionState === 'connected') this._confirm(from, v);
    };
    await pc.setRemoteDescription({ type: 'offer', sdp });
    await flush(v);
    await pc.setLocalDescription(await pc.createAnswer());
    await gathered(pc);
    if (mine()) {
      this.send(from, { k: 'answer', n, sdp: pc.localDescription.sdp });
      v.sent = true;
    }
    this.changed();
  }
  _play(id, v) {
    v.el
      .play()
      .then(
        () => {
          v.playing = true;
          this._confirm(id, v);
        },
        () => {},
      )
      .finally(() => {
        this.blocked = [...this.in.values()].some((q) => q.el && !q.playing);
        this.changed();
      });
  }
  _confirm(id, v) {
    if (v.playing && v.pc.connectionState === 'connected' && this.in.get(id) === v)
      this.send?.(id, { k: 'ok', n: v.n });
  }
  /** how loud friends are, 0 to 1 */
  level(k) {
    this.volume = k;
    for (const v of this.in.values()) if (v.el) v.el.volume = k;
  }
  _wake() {
    if (!this.send) return;
    if (this.c?.state === 'suspended') this.c.resume();
    for (const [id, v] of this.in) if (v.el && !v.playing) this._play(id, v);
  }
  _hang(id) {
    const o = this.out.get(id);
    if (!o) return;
    this.out.delete(id);
    o.pc.close();
    this.send?.(id, { k: 'bye', n: o.n });
  }
  _drop(id) {
    const v = this.in.get(id);
    if (!v) return;
    this.in.delete(id);
    if (v.el) {
      v.el.pause();
      v.el.srcObject = null;
    }
    v.src?.disconnect();
    v.pc.close();
    this.blocked = [...this.in.values()].some((q) => q.el && !q.playing);
    this.changed();
  }
  /** people my microphone hasn't reached yet */
  get waiting() {
    return this.mic ? this.ids.filter((id) => !this.out.get(id)?.ok) : [];
  }
  /** of those: the call is through, but their browser won't play sound until they click or press a key */
  get unheard() {
    return this.waiting.filter((id) => this.out.get(id)?.pc.connectionState === 'connected');
  }
  /** and the ones no call gets through to */
  get stuck() {
    return this.waiting.filter((id) => (this.fails.get(id) || 0) >= 2);
  }
  _meter(stream) {
    if (!this.c) return { until: 0 };
    const src = this.c.createMediaStreamSource(stream),
      an = this.c.createAnalyser();
    an.fftSize = 512;
    src.connect(an);
    return { src, an, buf: new Float32Array(512), until: 0 };
  }
  _talks(v, now) {
    if (!v?.an) return false;
    v.an.getFloatTimeDomainData(v.buf);
    let e = 0;
    for (const x of v.buf) e += x * x;
    if (e > 0) v.aliveAt = now;
    if (Math.sqrt(e / v.buf.length) > 0.012) v.until = now + 350;
    return now < v.until;
  }
  /** who is talking right now: ids, and 'me' */
  talking() {
    const now = performance.now(),
      out = new Set();
    if (this.on && this._talks(this.mic, now)) out.add('me');
    for (const [id, v] of this.in) if (this._talks(v, now)) out.add(id);
    const silent = !!(
      this.on &&
      this.mic?.an &&
      this.c.state === 'running' &&
      now - Math.max(this.mic.aliveAt || 0, this.since) > 4000
    );
    if (silent !== this.silent) {
      this.silent = silent;
      this.changed();
    }
    return out; // not even a hum: the wrong input, or the computer is blocking it
  }
  async toggle() {
    if (this.asking || !this.send) return;
    this.error = '';
    if (this.mic) {
      this.on = !this.on;
      this.since = performance.now();
      this.mic.stream.getAudioTracks().forEach((t) => (t.enabled = this.on));
      return this.changed();
    }
    const send = this.send;
    this.asking = true;
    this.changed();
    try {
      if (!navigator.mediaDevices) throw 0;
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      if (this.send !== send) stream.getTracks().forEach((t) => t.stop());
      else {
        this.mic = { stream, ...this._meter(stream) };
        this.on = true;
        this.since = performance.now();
        this.sync();
        stream.getAudioTracks()[0].onended = () => {
          if (this.mic?.stream === stream) {
            this._hush();
            this.error = 'The microphone was disconnected.';
            this.changed();
          }
        };
      }
    } catch (e) {
      this.error = WHY[e?.name] || 'The microphone didn’t start.';
    }
    this.asking = false;
    this.changed();
  }
  _hush() {
    for (const id of [...this.out.keys()]) this._hang(id);
    this.mic?.stream.getTracks().forEach((t) => t.stop());
    this.mic?.src?.disconnect();
    this.mic = null;
    this.on = this.silent = false;
  }
  close() {
    clearInterval(this.timer);
    this._hush();
    this.send = null;
    for (const id of [...this.in.keys()]) this._drop(id);
    this.ids = [];
    this.fails.clear();
    this.error = '';
  }
}
