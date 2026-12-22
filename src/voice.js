// Voices of the people in the race. Whoever turns their microphone on calls everyone else directly; listening needs no microphone. Off until asked for.
const WHY = { NotAllowedError: 'The browser is blocking the microphone. Allow it in the address bar and try again.', NotFoundError: 'No microphone found.', NotReadableError: 'Another program is using the microphone.' };
export class Voice {
  constructor(changed) { this.changed = changed; this.out = new Map(); this.in = new Map(); this.ids = []; this.mic = null; this.on = this.asking = false; this.error = ''; }
  /** from a click, so the browser lets us play sound */
  open(room) { this.room = room; const C = window.AudioContext || window.webkitAudioContext; if (C && !this.c) this.c = new C(); this.c?.resume(); room.on.call = (c) => this._heard(c); this.timer = setInterval(() => this.sync(), 3000); }
  /** everyone in the room but me */
  sync(ids = this.ids) {
    this.ids = ids; for (const [id, c] of this.out) if (!ids.includes(id)) { this.out.delete(id); c.close(); } for (const id of [...this.in.keys()]) if (!ids.includes(id)) this._drop(id);
    if (!this.mic || !this.room?.peer || this.room.peer.disconnected) return;
    for (const id of ids) if (!this.out.has(id)) { const c = this.room.peer.call(id, this.mic.stream); if (!c) continue; this.out.set(id, c); const lost = () => { if (this.out.get(id) === c) this.out.delete(id); }; c.on('close', lost); c.on('error', lost); }
  }
  /** only people in the room may be heard; a newcomer's call can beat their name here by a moment */
  _heard(c, tries = 0) {
    if (!this.room) return c.close(); if (!this.ids.includes(c.peer)) { if (tries < 8) setTimeout(() => this._heard(c, tries + 1), 500); else c.close(); return; }
    c.on('stream', (stream) => { const was = this.in.get(c.peer); if (was?.c === c) return; if (was) this._drop(c.peer); const el = new Audio(); el.srcObject = stream; el.autoplay = true; el.play().catch(() => {}); this.in.set(c.peer, { c, el, ...this._meter(stream) }); this.changed(); });
    const lost = () => { if (this.in.get(c.peer)?.c === c) this._drop(c.peer); }; c.on('close', lost); c.on('error', lost); c.answer();
  }
  _drop(id) { const v = this.in.get(id); if (!v) return; this.in.delete(id); v.el.srcObject = null; v.src?.disconnect(); v.c.close(); this.changed(); }
  _meter(stream) { if (!this.c) return { until: 0 }; const src = this.c.createMediaStreamSource(stream), an = this.c.createAnalyser(); an.fftSize = 512; src.connect(an); return { src, an, buf: new Float32Array(512), until: 0 }; }
  _talks(v, now) { if (!v?.an) return false; v.an.getFloatTimeDomainData(v.buf); let e = 0; for (const x of v.buf) e += x * x; if (Math.sqrt(e / v.buf.length) > .012) v.until = now + 350; return now < v.until; }
  /** who is talking right now: ids, and 'me' */
  talking() { const now = performance.now(), out = new Set(); if (this.on && this._talks(this.mic, now)) out.add('me'); for (const [id, v] of this.in) if (this._talks(v, now)) out.add(id); return out; }
  async toggle() {
    if (this.asking || !this.room) return; this.error = '';
    if (this.mic) { this.on = !this.on; this.mic.stream.getAudioTracks().forEach((t) => (t.enabled = this.on)); return this.changed(); }
    const room = this.room; this.asking = true; this.changed();
    try {
      if (!navigator.mediaDevices) throw 0; const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      if (this.room !== room) stream.getTracks().forEach((t) => t.stop()); else { this.mic = { stream, ...this._meter(stream) }; this.on = true; this.sync(); stream.getAudioTracks()[0].onended = () => { if (this.mic?.stream === stream) { this._hush(); this.error = 'The microphone was disconnected.'; this.changed(); } }; }
    } catch (e) { this.error = WHY[e?.name] || 'The microphone didn’t start.'; }
    this.asking = false; this.changed();
  }
  _hush() { this.mic?.stream.getTracks().forEach((t) => t.stop()); this.mic?.src?.disconnect(); this.mic = null; this.on = false; for (const c of this.out.values()) c.close(); this.out.clear(); }
  close() { clearInterval(this.timer); this._hush(); for (const id of [...this.in.keys()]) this._drop(id); this.room = null; this.ids = []; this.error = ''; }
}
