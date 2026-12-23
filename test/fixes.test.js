import test from 'node:test';
import assert from 'node:assert/strict';
import { Track, angDiff } from '../src/track.js';
import { COURSES } from '../src/courses.js';
import { Rider, DT } from '../src/physics.js';
import { clean } from '../src/remote.js';
import { bestOf } from '../src/bests.js';
import { Smooth } from '../src/smooth.js';

test('back to the trail does not mend a tyre that is losing air', () => {
  for (const id of ['loam', 'blackrun']) { const r = new Rider(new Track(COURSES[id]), { s: 60, d: 0, rng: () => .5 }); r.v = 5; r.cut('front'); for (let i = 0; i < .4 / DT; i++) r.step(DT, { pedal: true }, { wet: 0, heat: 1 }); r.reset(); for (let i = 0; i < 3 / DT; i++) r.step(DT, { pedal: true }, { wet: 0, heat: 1 }); assert.equal(r.punctures, 1, id); }
});
test('friends see the fork you chose, and nothing made up', () => {
  assert.equal(clean({ bike: { shock: 'socks' } }).bike.shock, 'socks'); assert.equal(clean({ bike: { shock: '__proto__' } }).bike.shock, 'kitty');
});
test('best times: apart for each kind of help and weather, old ones still found', () => {
  const o = { course: 'blackrun', laps: 1, descents: 'free', weather: 'sun' }, key = (p, sky) => bestOf({ ...o, ...p }, sky).key;
  assert.equal(new Set([key({}), key({ weather: 'rain' }), key({ weather: 'changeable' }), key({ descents: 'help' }), key({ descents: 'bit' })]).size, 5);
  assert.equal(key({}), key({ weather: 'dusk' })); assert.equal(key({ weather: 'rain' }), key({ weather: 'storm' }));
  assert.equal(key({ weather: 'random' }), null); assert.equal(key({ weather: 'random' }, 'storm'), key({ weather: 'storm' })); assert.equal(key({ weather: 'changeable' }, 'sun'), key({ weather: 'changeable' }));
  assert.equal(bestOf(o).old, 'loam.best3.blackrun.1'); assert.equal(bestOf({ ...o, course: 'loam', laps: 2 }).old, 'loam.best3.2');
});
test('drawing between steps: even motion at 144 Hz, and the simulation is left as it was', () => {
  const r = { x: 0, y: 0, z: 0, s: 0, yaw: 3.1, pitch: 0, lean: 0, steer: 0, crank: 0, whipA: 0 }, S = new Smooth(), moves = []; let acc = 0, last = null;
  for (let f = 0; f < 600; f++) { acc += 1 / 144; while (acc >= DT) { S.note([r]); r.x += 10 * DT; r.yaw = angDiff(r.yaw + .5 * DT, 0); acc -= DT; } const x = r.x, yaw = r.yaw; S.apply([r], acc / DT); if (last != null && f > 2) moves.push(r.x - last); last = r.x; assert.ok(Math.abs(angDiff(r.yaw, yaw)) < .01); S.restore(); assert.equal(r.x, x); assert.equal(r.yaw, yaw); }
  assert.ok(Math.max(...moves) - Math.min(...moves) < 1e-6);
  S.note([r]); r.x += 50; S.apply([r], .5); const far = r.x; S.restore(); assert.equal(r.x, far); // put somewhere else: no gliding there
});
