// The downhill start gate: ten seconds, go from five, and the clock starts at the line.
import test from 'node:test';
import assert from 'node:assert/strict';
import { LINE, START, StartGate } from '../src/gate.js';
import { Track } from '../src/track.js';
import { COURSES } from '../src/courses.js';
import { DT, Rider } from '../src/physics.js';
const DRY = { wet: 0, heat: 1 };
/** a rider who waits until `at` seconds are left (or this long after the countdown), then sprints */
const leave = (at) => {
  const T = new Track(COURSES.fortwilliam),
    r = new Rider(T, { s: 0, laps: 1 }),
    g = new StartGate(),
    said = [];
  r.s = T.wrap(-2);
  r.dist = -2;
  r.d = 0;
  r.reset();
  r.dist = -2;
  r.inGate = true;
  let t = 0,
    crossed = null;
  for (; t < 30 && r.dist < 10; t += DT) {
    const e = g.step(DT, r.dist);
    if (e) said.push(e);
    if (e === 'away') {
      r.inGate = false;
      crossed = t;
      assert.equal(r.time, 0, 'the clock stood still until the line');
    }
    if (g.open && START.from - t <= at) r.step(DT, { steer: 0, pedal: true, sprint: true }, DRY);
    else assert.equal(r.dist, -2);
  }
  return { said, crossed, r, t };
};
test('it counts ten to one, then go', () => {
  const g = new StartGate(),
    said = [];
  for (let i = 0; i < 120 * 14; i++) {
    const e = g.step(DT, -2);
    if (e) said.push(e);
  }
  assert.deepEqual(said, [10, 9, 8, 7, 6, 5, 4, 3, 2, 1, 'go']);
  assert.equal(g.step(DT, LINE), 'away', 'a late rider still starts their own clock');
});
test('nobody gets out before five', () => {
  const g = new StartGate();
  for (let t = 0; t < 4.9; t += DT) assert.notEqual(g.step(DT, 0), 'away');
});
test('going early or late makes no difference to the time ridden', () => {
  const early = leave(5),
    late = leave(-3);
  assert.ok(early.crossed > 5 && early.crossed < 7, 'early ' + early.crossed);
  assert.ok(late.crossed > 13, 'late ' + late.crossed);
  assert.ok(Math.abs(early.r.time - late.r.time) < 0.1, `${early.r.time} ${late.r.time}`);
  assert.ok(early.r.time < early.t - 5);
});
test('the voice: ten seconds, then five to one, by a woman where the browser has one', async () => {
  const { Caller, line, pick } = await import('../src/caller.js');
  assert.deepEqual([10, 9, 6, 5, 1].map(line), ['ten seconds', '', '', 'five', 'one']);
  const v = (name, lang = 'en-US', localService = true) => ({ name, lang, localService });
  assert.equal(pick([v('Alex'), v('Daniel', 'en-GB'), v('Samantha'), v('Milena', 'ru-RU')]).name, 'Samantha');
  assert.equal(pick([v('Microsoft David'), v('Microsoft Zira')]).name, 'Microsoft Zira');
  assert.equal(
    pick([v('Google UK English Male', 'en-GB', false), v('Google UK English Female', 'en-GB', false)]).name,
    'Google UK English Female',
  );
  assert.equal(pick([v('Milena', 'ru-RU')]), null);
  assert.equal(new Caller(undefined).say('five', 1), false, 'no voice: a beep instead');
});
test('the ramp: a platform to stand on, then steeply down and level with the trail again', () => {
  for (const id in COURSES) {
    if (COURSES[id].kind !== 'down') continue;
    const T = new Track(COURSES[id]),
      y = (s) => T.samp(T.py, T.wrap(s));
    assert.ok(Math.abs(y(-2.5) - y(-1)) < 0.3, id + ': nearly level to wait on');
    assert.ok(y(-1) - y(7) > 1.2, id + ': the ramp');
  }
});
test('berms are packed smooth, while the trail between them stays rough', () => {
  for (const id of ['fortwilliam', 'blackrun', 'leogang']) {
    const T = new Track(COURSES[id]),
      left = { bank: 0, flat: 0 },
      all = { bank: 0, flat: 0 },
      pack = T.packedBank;
    for (let s = 40; s < T.run - 60; s += 0.5) {
      const b = Math.abs(T.samp(T.berm, s)),
        k = b > 0.4 ? 'bank' : b < 0.02 ? 'flat' : null;
      if (!k) continue;
      left[k] += T.roughAt(s, 0) + T.chopAt(s, 0);
      T.packedBank = () => 1;
      all[k] += T.roughAt(s, 0) + T.chopAt(s, 0);
      T.packedBank = pack;
    }
    assert.ok(all.bank > 0 && left.bank < all.bank * 0.5, `${id}: berms keep ${(left.bank / all.bank).toFixed(2)}`);
    assert.ok(left.flat > all.flat * 0.99, `${id}: the rest is as rough as before`);
  }
});
test('berm help: a bike left alone follows the bend, and lets go when steered out of it', () => {
  const T = new Track(COURSES.leogang);
  let best = 0;
  for (let s = 60; s < T.run - 80; s += 0.5)
    if (Math.abs(T.samp(T.berm, s)) > Math.abs(T.samp(T.berm, best)) + 0.01) best = s;
  const side = -Math.sign(T.samp(T.berm, best)), // the high side
    go = (carve, steer) => {
      const r = new Rider(T, { s: best - 4, d: side * 0.4, laps: 1 });
      r.carve = carve;
      r.v = 8;
      const y = r.yaw;
      for (let t = 0; t < 0.6; t += DT) r.step(DT, { steer }, DRY);
      return -side * (r.yaw - y); // how far it turned into the bend
    };
  assert.ok(go(true, 0) > go(false, 0) * 2 && go(true, 0) > 0.08, `${go(true, 0)} ${go(false, 0)}`);
  assert.ok(Math.abs(go(true, side) - go(false, side)) < 0.12, 'steering out is up to the rider');
});
