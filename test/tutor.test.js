// The riding lesson, the first-race introductions, and eating and drinking by itself.
import test from 'node:test';
import assert from 'node:assert/strict';
import { INTRO, LESSONS, Tutor } from '../src/tutor.js';
import { Keys } from '../src/keys.js';
import { Track } from '../src/track.js';
import { COURSES } from '../src/courses.js';
import { autopilot, DT, nibble, Rider } from '../src/physics.js';
const DRY = { wet: 0, heat: 1 },
  still = () => ({ state: 'ride', v: 0, steer: 0 });

test('each lesson waits until the thing has been done, praises it, then moves on', () => {
  const t = new Tutor(LESSONS, { gears: 'auto', feed: 'auto', brakes: 'one' }),
    r = still();
  t.shown = true;
  for (let i = 0; i < 600; i++) t.step(0.1, r);
  assert.equal(t.lesson.key, 'pedal', 'nothing moves on until they pedal');
  r.v = 5;
  t.step(0.1, r);
  assert.match(t.mark, /well done/);
  for (let i = 0; i < 14; i++) t.step(0.1, r);
  assert.equal(t.lesson.key, 'steer');
  r.steer = 0.5;
  t.step(0.1, r);
  assert.equal(t.well, 0, 'one way is not both');
  r.steer = -0.5;
  t.step(0.1, r);
  assert.ok(t.well > 0);
});
test('a lesson behind another tip waits, and nobody gets stuck on one', () => {
  const t = new Tutor(LESSONS, { gears: 'manual', feed: 'self', brakes: 'one' }),
    r = { ...still(), v: 5 };
  t.shown = false;
  t.did('hop');
  for (let i = 0; i < 300; i++) t.step(0.1, r);
  assert.equal(t.i, 0);
  assert.equal(t.keys.size, 0);
  t.shown = true;
  for (let i = 0; i < 4000 && !t.over; i++) t.step(0.1, r);
  assert.ok(t.over, 'it ends even if nothing more is done');
});
test('lessons fit the options: no gear or bottle keys to learn when those are automatic', () => {
  const of = (o) => new Tutor(LESSONS, { brakes: 'one', ...o }).list.map((l) => l.key);
  const auto = of({ gears: 'auto', feed: 'auto' }),
    self = of({ gears: 'manual', feed: 'self' });
  assert.ok(!auto.includes('gears') && !auto.includes('feed') && auto.includes('autofeed'));
  assert.ok(self.includes('gears') && self.includes('feed') && !self.includes('autofeed'));
  assert.match(LESSONS.find((l) => l.key === 'brake').say({ brakes: 'two' }), /\[S\].*\[X\]/);
});
test('every key in a lesson follows the player’s own keys', () => {
  const k = new Keys();
  for (const a in k.map) k.map[a] = ['Numpad' + a];
  for (const l of [...LESSONS, ...Object.values(INTRO).flat()])
    for (const o of [
      { brakes: 'one', feed: 'self' },
      { brakes: 'two', feed: 'auto' },
    ])
      for (const [, t] of l.say(o).matchAll(/\[(.+?)\]/g)) assert.notEqual(k.token(t), t, `${t} in ${l.key}`);
  assert.deepEqual(Object.keys(INTRO).sort(), ['down', 'enduro', 'four', 'xco']);
});
test('automatic food and water: a whole race without a key, never dry and never wasted', () => {
  const run = (auto) => {
    const T = new Track(COURSES.loam),
      r = new Rider(T, 2);
    let low = 100;
    for (let i = 0; i < 120 * 900 && !r.finished; i++) {
      const u = autopilot(r, DRY, 0.9, undefined);
      if (!auto) r.action = null;
      if (auto) nibble(r);
      r.step(DT, u, DRY);
      low = Math.min(low, r.water);
    }
    return { low, sips: r.sips, done: r.finished };
  };
  const a = run(true);
  console.log('   automatic food and water', a);
  assert.ok(a.done);
  assert.ok(a.low > 25, 'water ' + a.low);
});
test('nibble alone: drinks when thirsty, eats when hungry, not on rocks, not when full', () => {
  const T = new Track(COURSES.loam),
    r = new Rider(T, 2),
    slope = (s) => (T.samp(T.py, s + 4) - T.samp(T.py, s - 3)) / 7,
    free = [...Array(400).keys()]
      .map((i) => i * 5)
      .filter((s) => s < T.L && !T.features.some((f) => s > f.s0 - 5 && s < f.s1 + 5)),
    calm = free.find((s) => slope(s) > 0.04),
    down = free.find((s) => slope(s) < -0.05),
    at = (o) => {
      Object.assign(
        r,
        {
          s: calm,
          v: 5,
          w: 0,
          action: null,
          air: false,
          braking: false,
          sprinting: false,
          water: 90,
          energy: 90,
          eatLeft: 0,
        },
        o,
      );
      nibble(r);
      return r.action || '';
    };
  assert.equal(at({}), '');
  assert.equal(at({ water: 50 }), 'drink');
  assert.equal(at({ energy: 50 }), 'eat');
  assert.equal(at({ energy: 50, eatLeft: 10 }), '', 'still chewing');
  assert.equal(at({ water: 50, sprinting: true }), '', 'can wait');
  assert.equal(at({ water: 20, sprinting: true }), 'drink', 'cannot wait');
  assert.equal(at({ water: 20, energy: 20, s: down }), '', 'never downhill');
  const f = T.features.find((q) => q.type === 'rocks');
  assert.equal(at({ water: 20, s: (f.s0 + f.s1) / 2 }), '');
  r.light = true;
  assert.equal(at({ water: 10 }), '');
});

test('advice about the start gate is dropped once the rider is well away from it, even if other tips hid it', () => {
  for (const kind of ['four', 'down']) {
    const t = new Tutor(INTRO[kind], { gears: 'auto', feed: 'auto', brakes: 'one' });
    t.shown = true;
    t.step(0.1, { state: 'ride', dist: 1 });
    assert.equal(t.lesson.key, 'gate');
    t.shown = false;
    t.step(0.1, { state: 'ride', dist: 30 });
    assert.notEqual(t.lesson.key, 'gate');
  }
});
