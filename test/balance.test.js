import { test } from 'node:test';
import assert from 'node:assert/strict';
import { COURSES } from '../src/courses.js';
import { Track } from '../src/track.js';
import { Rider, DT } from '../src/physics.js';

const ENV = { wet: 0, heat: 0, grip: 1, vis: 1 },
  xc = Object.values(COURSES).find((c) => !c.kind && !c.tips),
  T = new Track(xc),
  grade = (s, m = 3) => (T.samp(T.py, s + m) - T.samp(T.py, s)) / m;
/** the first place (m) where the next `n` metres all pass */
const place = (ok, n = 14) => {
  for (let s = 40; s < T.L - 60; s++) {
    let good = true;
    for (let q = 0; good && q < n; q++) good = ok(s + q);
    if (good) return s;
  }
  assert.fail('no such place on the course');
};
const plain = (s) =>
    Math.abs(T.samp(T.k, s)) < 0.02 &&
    Math.abs(T.samp(T.berm, s)) < 0.05 &&
    T.samp(T.rockM, s) < 0.1 &&
    !T.features.some((f) => s > f.s0 - 3 && s < f.s1 + 3),
  flat = place((s) => plain(s) && Math.abs(grade(s)) < 0.04),
  steep = place((s) => grade(s) > 0.09, 8);
const at = (s, v) => {
  const r = new Rider(T, { s, rng: () => 0.5 });
  r.v = v;
  return r;
};
const ride = (r, time, inp = {}, each) => {
  for (let t = 0; t < time && r.state === 'ride'; t += DT) {
    r.step(DT, inp, ENV);
    each?.(r);
  }
  return r;
};

test('balance: coasting to a halt puts a foot down, and pedalling takes it up again', () => {
  const r = ride(at(flat, 1.5), 3);
  assert.ok(r.dab, 'no foot down');
  assert.equal(r.v, 0);
  assert.equal(r.crashes, 0);
  ride(r, 2, { pedal: true });
  assert.ok(!r.dab && r.v > 1.5, `still at ${r.v.toFixed(1)} m/s`);
});

test('balance: the bars turn to the side the rider is falling to', () => {
  for (const side of [1, -1]) {
    const r = at(flat, 5);
    ride(r, 0.3, { pedal: true });
    r.unsettle(80, side);
    let most = 0;
    ride(r, 0.35, { pedal: true }, () => (most = Math.max(most, r.steer * side)));
    assert.ok(most > 0.05, `turned ${most.toFixed(3)} for side ${side}`);
  }
});

test('balance: only pedalling, a knock is ridden out and the bike goes on the way it was going', () => {
  const r = at(flat, 5);
  ride(r, 0.3, { pedal: true });
  const yaw = r.yaw;
  r.unsettle(80, 1);
  ride(r, 2, { pedal: true });
  assert.equal(r.crashes, 0);
  assert.ok(r.balance > 90, `balance ${r.balance.toFixed(0)}`);
  assert.ok(Math.abs(r.yaw - yaw) < 0.12, `pointing ${(r.yaw - yaw).toFixed(2)} rad away`);
});

test('balance: knocked too hard, they still fall', () => {
  const r = at(flat, 5);
  ride(r, 0.3, { pedal: true });
  r.savedT = r.time;
  r.unsettle(200, 1);
  ride(r, 0.5, { pedal: true });
  assert.equal(r.crashes, 1);
});

/** no power left in the legs on a climb */
const spent = (r) => {
  r.v = Math.min(r.v, 0.3);
  r.stuck = 0;
};
test('balance: stalling on a climb ends in a fall, unless a foot goes down', () => {
  let why;
  const r = ride(at(steep, 0.3), 8, { pedal: true }, (q) => {
    spent(q);
    why = q.events.find((e) => e.type === 'crash')?.why;
  });
  assert.equal(r.crashes, 1);
  assert.equal(why, 'stalled on the climb');
  const w = ride(at(steep, 0.3), 1.6, { pedal: true }, spent);
  assert.ok(w.balance < 90, 'not even a wobble');
  ride(w, 3);
  assert.ok(w.dab && w.crashes === 0 && w.balance > 95);
  ride(w, 1.5, { pedal: true });
  assert.ok(w.v > 0.8, `cannot set off again: ${w.v.toFixed(2)} m/s`);
});
