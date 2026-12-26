// The finish of a downhill: a round, level place to stop in, clear of trees, the same on every course.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ARENA, Track } from '../src/track.js';
import { COURSES } from '../src/courses.js';
import { DT, Rider } from '../src/physics.js';
const DRY = { wet: 0, heat: 1 };
test('every downhill and enduro ends in a round arena, and no other course has one', () => {
  for (const id in COURSES) {
    const T = new Track(COURSES[id]);
    if (!['down', 'enduro'].includes(COURSES[id].kind)) {
      assert.equal(T.arena, null, id);
      continue;
    }
    const { s, r, x, z } = T.arena;
    assert.ok(Math.abs(T.width(s) - ARENA.r) < 0.1, id);
    assert.ok(T.width(T.run) < 5, id + ': the line itself stays narrow');
    assert.ok(s - r > T.run + 5, id);
    for (let a = 0; a < 6.28; a += 0.2) {
      const p = T.at(s + 0.96 * r * Math.cos(a), 0.96 * r * Math.sin(a));
      assert.ok(Math.abs(Math.hypot(p.x - x, p.z - z) - 0.96 * r) < 0.8, `${id}: round`);
    }
    // nothing of the course itself comes near it
    for (let q = 0; q < T.run - 40; q += 3) {
      const p = T.at(q);
      assert.ok(Math.hypot(p.x - x, p.z - z) > r + 8, `${id}: trail at ${q}`);
    }
  }
});
test('a rider can cross the line at full speed and stop inside', () => {
  for (const id of ['fortwilliam', 'hardline', 'blackrun']) {
    const T = new Track(COURSES[id]),
      r = new Rider(T, { s: T.run - 6, laps: 1 });
    r.dist = T.run - 6;
    r.v = 14;
    for (let t = 0; t < 12 && (t < 1 || r.v > 0.2); t += DT) r.step(DT, { steer: 0, brake: r.dist > T.run + 3 }, DRY);
    assert.ok(r.finished, id);
    assert.notEqual(r.state, 'crash', id);
    assert.ok(r.s < T.arena.s + T.arena.r - 1, `${id}: stopped at ${(r.s - T.run).toFixed(1)}`);
  }
});
