import test from 'node:test';
import assert from 'node:assert/strict';
import { Track } from '../src/track.js';
import { courseOf } from '../src/courses.js';
import { Rider, Rival, DT, autopilot, contact } from '../src/physics.js';
import { Remote, clean, lineup, pack, unpack, COLORS } from '../src/remote.js';
const T = new Track(courseOf('loam')),
  DRY = { wet: 0, heat: 1 },
  wire = (r, slot) => unpack(JSON.parse(JSON.stringify(pack(r, slot))));

test('a friend’s rider is drawn where they really are, smoothly, over a slow and jittery line', () => {
  const me = new Rider(T, { s: -3, d: -1, laps: 2 }),
    far = new Remote(T, { name: 'Ann', color: '#4fb6d8', s: -3, d: -1, human: true });
  let line = [],
    worst = 0,
    sum = 0,
    n = 0,
    jump = 0;
  for (let i = 0; i < 60 / DT; i++) {
    me.step(DT, autopilot(me, DRY, 0.9), DRY);
    if (i % 6 === 0) line.push({ at: i + 8 + Math.floor(Math.random() * 6), q: wire(me, 0) });
    while (line.length && line[0].at <= i) far.take(line.shift().q, 0.09);
    const x = far.x,
      z = far.z;
    far.step(DT);
    if (i > 600) {
      const off = Math.hypot(far.x - me.x, far.z - me.z);
      worst = Math.max(worst, off);
      sum += off;
      n++;
      jump = Math.max(jump, Math.hypot(far.x - x, far.z - z) / DT);
    }
  }
  console.log(
    '   off by',
    (sum / n).toFixed(2),
    'm on average,',
    worst.toFixed(2),
    'm at worst; fastest move',
    jump.toFixed(1),
    'm/s',
  );
  assert.ok(sum / n < 0.35 && worst < 1.8 && jump < 24);
});
test('falls, repairs and finishing cross the line; nonsense does not', () => {
  const me = new Rider(T, { s: 120, d: 0, laps: 2 }),
    far = new Remote(T, { name: 'Ann', color: '#4fb6d8', s: 120, d: 0, human: true });
  me.v = 6;
  me.crash('test');
  me.step(DT, {}, DRY);
  far.take(wire(me, 1));
  assert.equal(far.state, 'crash');
  assert.equal(far.stage, 'tumble');
  me.state = 'ride';
  me.snapChain();
  me.v = 0;
  for (let i = 0; i < 1 / DT; i++) me.step(DT, {}, DRY);
  far.take(wire(me, 1));
  assert.ok(far.state === 'run' && far.mending && far.flat === 'chain' && far.mend > 0.5);
  me.finished = true;
  me.total = 99.5;
  assert.equal(wire(me, 1).finishTime, 99.5);
  for (const bad of [null, [], 'x', pack(me, 1).slice(1), pack(me, 1).map(() => null), pack(me, 1).map(() => '1')])
    assert.equal(unpack(bad), null);
});
test('names, numbers and colours from others are made safe', () => {
  const p = clean({
    name: '<img src=x onerror=alert(1)>',
    color: 'red;}',
    number: 1e9,
    bike: { bike: '__proto__', susp: 'constructor' },
  });
  assert.ok(
    !/[<>=()]/.test(p.name) &&
      p.name.length <= 14 &&
      p.color === null &&
      p.number === null &&
      p.bike.bike !== '__proto__',
  );
  assert.equal(clean({ name: 'Оля', number: '7', color: '#a07cc0' }).name, 'Оля');
  assert.equal(clean(null).name, '');
});
test('everyone on the start line has their own number and colour', () => {
  const g = lineup([
    { name: 'A', color: '#4fb6d8', number: 1 },
    clean({}),
    clean({ number: 36 }),
    clean({ color: '#f6f1e4' }),
  ]);
  assert.equal(g.length, 8);
  assert.equal(g[0].color, '#4fb6d8');
  assert.equal(g[0].number, 1);
  assert.equal(g[2].number, 36);
  assert.equal(new Set(g.map((p) => p.number)).size, 8);
  assert.equal(new Set(g.map((p) => p.color)).size, 8);
  assert.ok(g.every((p) => COLORS[p.color] && p.name));
  assert.equal(lineup([clean({})])[0].name, 'you');
});
test('riding hard into a friend brings us down, and riding beside them does not', () => {
  const far = new Remote(T, { name: 'Ann', color: '#4fb6d8', s: 60, d: 0, human: true }),
    slow = new Rider(T, { s: 60, d: 0 });
  slow.v = 2;
  far.take(wire(slow, 1));
  far.step(DT);
  const me = new Rider(T, { s: 58.9, d: 0 });
  me.v = 11;
  for (let i = 0; i < 60 && me.state === 'ride'; i++) {
    me.step(DT, {}, DRY);
    far.step(DT);
    contact(me, far, DT);
  }
  assert.equal(me.state, 'crash');
  assert.equal(far.state, 'crash');
  const a = new Rider(T, { s: 200, d: 0.8 }),
    b = new Remote(T, { name: 'Ann', color: '#4fb6d8', s: 200, d: -0.8, human: true });
  a.v = 6;
  for (let i = 0; i < 240; i++) {
    if (i % 6 === 0) {
      a.d;
      b.take({ ...wire(a, 1), d: a.d - 1.6 }, 0.05);
    }
    a.step(DT, autopilot(a, DRY, 0.7), DRY);
    b.step(DT);
    contact(a, b, DT);
  }
  assert.equal(a.state, 'ride');
});

test('a friend who was airlifted shows as down on every screen', () => {
  const me = new Rider(T, { s: 20 });
  me.crash('landed flat and hard');
  me.evac = true;
  const q = wire(me, 2);
  assert.equal(q.evac, true);
  assert.equal(q.state, 'crash');
  assert.equal(wire(new Rider(T, { s: 20 }), 1).evac, false);
});
