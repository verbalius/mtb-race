import test from 'node:test';
import assert from 'node:assert/strict';

// A stand-in for the browser's calls: addresses turn up one by one, the last only after `slow` ms, and two ends connect once each knows a good address of the other.
class Line extends EventTarget {
  static slow = 9000;
  constructor() {
    super();
    Object.assign(this, { iceGatheringState: 'new', connectionState: 'new', signalingState: 'stable', known: [] });
    this.id = Line.n = (Line.n || 0) + 1;
  }
  addTrack() {}
  async createOffer() {
    return { type: 'offer', sdp: 'offer' };
  }
  async createAnswer() {
    return { type: 'answer', sdp: 'answer' };
  }
  async setLocalDescription(d) {
    this.localDescription = d;
    if (d.type === 'offer') this.signalingState = 'have-local-offer';
    this.iceGatheringState = 'gathering';
    // the only address that works is found after the first message has gone
    this.t = setTimeout(
      () => this.onicecandidate?.({ candidate: { toJSON: () => ({ candidate: 'good ' + this.id }) } }),
      900,
    );
  }
  async setRemoteDescription(d) {
    this.remoteDescription = d;
    this.signalingState = 'stable';
  }
  async addIceCandidate(c) {
    if (!this.remoteDescription) throw new Error('too early');
    this.known.push(c.candidate);
    setTimeout(() => {
      this.connectionState = 'connected';
      if (this.answerer) this.ontrack?.({ streams: [{}] });
      this.onconnectionstatechange?.();
    }, 50);
  }
  close() {
    clearTimeout(this.t);
    this.connectionState = 'closed';
  }
}
test('voice: a call gets through although one relay server never answers, and says so when it cannot', async () => {
  globalThis.RTCPeerConnection = Line;
  globalThis.Audio = class {
    play() {
      return Promise.resolve();
    }
    pause() {}
  };
  globalThis.window ??= globalThis;
  const { Voice, CALL } = await import('../src/voice.js'),
    a = new Voice(() => {}),
    b = new Voice(() => {}),
    seen = [];
  const answer = b._answer.bind(b);
  b._answer = async (...x) => {
    const p = answer(...x);
    b.in.get('a').pc.answerer = true;
    return p;
  };
  a.ids = ['b'];
  b.ids = ['a'];
  a.send = (to, m) => {
    seen.push(m.k);
    setTimeout(() => b.signal('a', JSON.parse(JSON.stringify(m))), 40);
  };
  b.send = (to, m) => setTimeout(() => a.signal('b', JSON.parse(JSON.stringify(m))), 40);
  a.mic = { stream: { getAudioTracks: () => [{}], getTracks: () => [] } };
  a.sync();
  assert.deepEqual(a.waiting, ['b']);
  await new Promise((r) => setTimeout(r, 2600));
  assert.ok(seen.includes('offer') && seen.includes('ice'), seen.join());
  assert.deepEqual([a.waiting, a.stuck, a.out.get('b').ok], [[], [], true]);
  // nobody there: it keeps trying, and after two calls it says so
  a.send = () => {};
  a.ids = ['c'];
  for (let i = 0; i < 2; i++) {
    a.sync();
    a.out.get('c').wellAt -= CALL.first + 1;
    a.sync();
  }
  assert.deepEqual(a.stuck, ['c']);
  a.close();
  b.close();
});

test('voice messages keep the right names while the introductions service is away', async () => {
  const { readFileSync } = await import('node:fs'),
    src = readFileSync(new URL('../src/online.js', import.meta.url), 'utf8');
  assert.ok(!src.includes('peer.id'), 'PeerJS clears peer.id when its service drops: use room.id');
});
