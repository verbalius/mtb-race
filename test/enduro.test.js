// Enduro: timed stages through the trees, short climbs that do not count, slow riders who move over, and starts together.
import test from 'node:test';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { COURSES, courseOf, kindOf } from '../src/courses.js';
import { allowed, flying, giveWay, HOLD, Holds, SLOW, STAGES, trail, troubleSpot, whereabouts } from '../src/enduro.js';
import { autopilot, contact, DT, Rider, Rival } from '../src/physics.js';
import { bikeFor, makeSetup } from '../src/setup.js';
import { makeRng, Track } from '../src/track.js';
const DRY = { wet: 0, heat: 1 },
  ids = Object.keys(COURSES).filter((id) => kindOf(id) === 'enduro'),
  tracks = new Map(),
  on = (id, n = 5) => {
    if (!tracks.has(id + n)) tracks.set(id + n, new Track(courseOf(id, n)));
    return tracks.get(id + n);
  };
test('there are enduro courses with one to five stages, five unless you choose', () => {
  assert.ok(ids.length >= 3);
  for (const id of ids) {
    assert.equal(COURSES[id].stages.length, STAGES.usual);
    for (let n = 1; n <= 5; n++) assert.equal(courseOf(id, n).stages.length, n);
    for (const n of [0, 6, NaN]) assert.equal(courseOf(id, n), COURSES[id]);
    assert.equal(courseOf(id, 3), courseOf(id, 3)); // drawn once
  }
});
test('every stage begins with a real climb, the first one too, and then falls', () => {
  for (const id of ids)
    for (const n of [1, 2, 5]) {
      const T = on(id, n),
        y = (s) => T.samp(T.py, s);
      T.stages.forEach(([a, b], i) => {
        const fall = (y(a) - y(b)) / (b - a);
        assert.ok(fall > 0.12 && fall < 0.18, `${id} stage ${i + 1} falls ${fall}`);
        const z = i ? T.stages[i - 1][1] : 0;
        let low = Infinity,
          up = 0;
        for (let s = z; s < a; s++) {
          low = Math.min(low, y(s));
          up = Math.max(up, y(s) - low);
        }
        assert.ok(up > 11 && a - z < 300, `${id} climb ${i + 1}: ${up} m up in ${a - z} m`);
      });
    }
});
test('no two stages are alike: each has a name, its own obstacles and steep places', () => {
  for (const id of ids) {
    const T = on(id),
      names = COURSES[id].names,
      all = T.stages.map(([a, b]) =>
        T.features.filter((f) => f.type !== 'berms' && f.s0 > a && f.s0 < b).map((f) => f.label),
      );
    assert.equal(new Set(names).size, 5, id);
    assert.equal(new Set(all.map(String)).size, 5, id);
    all.forEach((l, i) => assert.ok(l.length >= 3, `${id} ${names[i]}: ${l}`));
    let steep = 0;
    for (const [a, b] of T.stages)
      for (let s = a; s < b; s += 2) steep = Math.max(steep, (T.samp(T.py, s) - T.samp(T.py, s + 4)) / 4);
    assert.ok(steep > 0.18, `${id}: steepest ${steep}`);
  }
});
test('one stage runs along a ridge that falls away on both sides', () => {
  const T = on('aletsch'),
    e = T.edge,
    s = (e.s0 + e.s1) / 2,
    y = (d) => {
      const p = T.at(s, d);
      return T.ground(p.x, p.z, s);
    };
  assert.ok(y(9 * e.side) < y(0) - 5 && y(-9 * e.side) < y(0) - 2);
  assert.equal(T.trees.filter((t) => T.distGrid(t.x, t.z) < 4 && Math.abs(T.nearest(t.x, t.z).s - s) < 15).length, 0);
});
test('somebody with the start list sits beside the line of every stage, off the trail', () => {
  for (const id of ids) {
    const T = on(id);
    assert.equal(T.timers.length, 5);
    T.timers.forEach((m, i) => {
      assert.ok(Math.abs(m.s - T.stages[i][0]) < 2);
      assert.ok(Math.abs(m.d) > T.width(m.s) + 0.5);
      assert.ok(!T.trees.some((t) => Math.hypot(t.x - m.x, t.z - m.z) < 1.2), `${id} ${i + 1}: a tree on the chair`);
    });
  }
});
test('an insert lets you ride on with a flat; without one you are off the bike', () => {
  const T = on('bielsko', 1),
    ride = (insert, wheel) => {
      const r = new Rider(T, {
        s: 30,
        laps: 1,
        rng: makeRng(1),
        setup: makeSetup({ ...bikeFor('enduro', {}), insert }),
      });
      r.v = 5;
      r.grace = 0;
      r.puncture(wheel);
      return r;
    };
  assert.equal(ride('none', 'front').state, 'run');
  assert.equal(ride('front', 'rear').state, 'run');
  for (const [insert, wheel] of [
    ['front', 'front'],
    ['rear', 'rear'],
    ['both', 'front'],
  ]) {
    const r = ride(insert, wheel);
    assert.equal(r.state, 'ride');
    assert.equal(r.limp, wheel);
    for (let t = 0; t < 4; t += DT) r.step(DT, autopilot(r, DRY, 0.6), DRY);
    assert.equal(r.state, 'ride');
    assert.ok(r.limp && r.dist > 5, 'still rolling on the flat');
    for (let t = 0; t < 30 && r.limp; t += DT) r.step(DT, { steer: 0, brake: true }, DRY);
    assert.equal(r.limp, null, 'stopping anywhere mends it');
  }
  assert.ok(makeSetup({ insert: 'both' }).kg > makeSetup({}).kg);
});
test('without food and water an enduro ends on empty legs', () => {
  const T = on('bielsko'),
    r = new Rider(T, { s: 0, laps: 1, rng: makeRng(1), setup: makeSetup(bikeFor('enduro', {})) });
  r.bottles = [];
  r.snacks = 0;
  T.items.forEach((i) => (i.takenAt = 1e9));
  let low = 100;
  for (let t = 0; t < 700 && !r.finished; t += DT) {
    r.step(DT, autopilot(r, DRY, 0.9), DRY);
    low = Math.min(low, r.energy, r.water);
  }
  T.items.forEach((i) => (i.takenAt = -99));
  assert.ok(low < 25, `lowest ${low}`);
});
test('the stages are narrow, twisty and lined with trees', () => {
  for (const id of ids) {
    const T = on(id);
    for (const [a, b] of T.stages) {
      let wide = 0,
        turns = 0,
        side = 0;
      for (let s = a + 6; s < b - 6; s++) {
        wide += T.width(s) / (b - a - 12);
        const k = T.samp(T.k, s);
        if (Math.abs(k) > 0.03 && Math.sign(k) !== side) {
          side = Math.sign(k);
          turns++;
        }
      }
      assert.ok(wide < 1.5, `${id} ${wide} wide`);
      assert.ok(turns >= 4, `${id} ${turns} turns`);
      const near = T.trees.filter(
        (t) => T.distGrid(t.x, t.z) < 5 && T.nearest(t.x, t.z).s > a && T.nearest(t.x, t.z).s < b,
      );
      assert.ok(near.length > 20, `${id} ${near.length} trees`);
    }
  }
});
test('the clock runs on the stages and stands still on the climbs', () => {
  const T = on('bielsko', 2),
    r = new Rider(T, { s: 0, laps: 1, rng: makeRng(1), setup: makeSetup(bikeFor('enduro', {})) });
  let own = 0,
    all = 0;
  while (!r.finished && all < 300) {
    if (T.timed(r.dist)) own += DT;
    all += DT;
    r.step(DT, autopilot(r, DRY, 0.92), DRY);
  }
  assert.ok(r.finished);
  assert.ok(Math.abs(r.time - own) < 0.1);
  assert.ok(all - r.time > 20, 'the climb takes time of its own');
  assert.ok(new Track(COURSES.blackrun).timed(100)); // everywhere else it always runs
});
test('it says where you are', () => {
  const T = on('bielsko', 2),
    [, b] = T.stages[0],
    [c] = T.stages[1];
  assert.match(whereabouts(T, 0), /^climb to stage 1 · \d+ m$/);
  assert.equal(whereabouts(T, c - 60), 'climb to stage 2 · 60 m');
  assert.match(whereabouts(T, b + 1), /^climb to stage 2/);
  assert.match(whereabouts(T, c + 1), /^stage 2\/2/);
});
test('you stop at the line of every stage and go on after a count of five', () => {
  const stages = [
      [100, 200],
      [400, 500],
    ],
    h = new Holds(stages),
    r = { dist: 50, v: 5, state: 'ride' },
    run = (sec) => {
      const said = [];
      for (let t = 0; t < sec; t += DT) said.push(h.step(DT, r));
      return said.filter(Boolean);
    };
  assert.ok(!h.stops(r));
  r.dist = 95;
  assert.ok(h.stops(r));
  Object.assign(r, { dist: 98.5, v: 0 });
  assert.deepEqual(run(8), ['hold', 5, 4, 3, 2, 1, 'go']);
  assert.equal(h.late, 0);
  assert.ok(!h.stops(r));
  // the time to be at the next one runs from the end of the stage
  assert.equal(h.due, null);
  Object.assign(r, { dist: 201, v: 5 });
  run(1);
  assert.ok(Math.abs(h.due - allowed(stages, 1) + 1) < 0.1);
  run(allowed(stages, 1) + 6);
  Object.assign(r, { dist: 398.5, v: 0 });
  assert.deepEqual(run(0.5), ['hold']);
  assert.ok(h.late >= 7 && h.late <= 8, `${h.late} s late`);
});
test('a real bike stops on the line of every stage, stands through the countdown and rides on', () => {
  for (const id of ids) {
    const T = on(id),
      h = new Holds(T.stages),
      r = new Rider(T, { s: 0, laps: 1, rng: makeRng(1), setup: makeSetup(bikeFor('enduro', {})) }),
      went = [];
    let late = 0;
    for (let t = 0; t < 800 && !r.finished; t += DT) {
      r.step(DT, h.stops(r) ? h.use(r, autopilot(r, DRY, 0.5).steer) : autopilot(r, DRY, 0.9), DRY);
      const e = h.step(DT, r);
      if (e === 5 || e === 4) assert.ok(r.dab, `${id}: a foot down at ${e}`);
      if (e === 1 || e === 2) assert.ok(!r.dab && r.poise > 0 && r.balance > 50, `${id}: track-stand at ${e}`);
      if (e === 'go') went.push(r.dist);
      if (e === 'hold') late += h.late;
    }
    assert.ok(r.finished, id);
    assert.equal(went.length, 5, `${id}: ${went}`);
    assert.equal(late, 0, `${id}: a steady rider is in time`);
    went.forEach((d, i) => assert.ok(d < T.stages[i][0] + 0.2, `${id} stage ${i + 1}: over the line at ${d}`));
  }
});
test('friends wait for each other below the climb and above it, but not for ever', () => {
  const stages = [
      [40, 100],
      [200, 300],
    ],
    r = { dist: 38.5, v: 0, state: 'ride' },
    to = () => {
      const h = new Holds(stages, true);
      r.dist = 38.5;
      for (let t = 0; t < 8; t += DT) h.step(DT, r, [38]);
      r.dist = 100 + HOLD.foot - 0.5;
      return h;
    },
    h = to(),
    run = (sec, others) => {
      const said = [];
      for (let t = 0; t < sec; t += DT) said.push(h.step(DT, r, others));
      return said.filter(Boolean);
    };
  assert.deepEqual(run(5, [60]), ['hold']);
  assert.deepEqual(run(1, [110]), ['climb']);
  r.dist = 198.5;
  assert.deepEqual(run(5, [150]), ['hold']);
  assert.deepEqual(run(8, [198]), [5, 4, 3, 2, 1, 'go']);
  assert.equal(h.late, 0, 'waiting for a friend never makes you late');
  const lost = to();
  let t = 0;
  while (lost.step(DT, r, [10]) !== 'climb' && t < 100) t += DT;
  assert.ok(Math.abs(t - HOLD.patience) < 1);
});
const meet = (id, stage, shout) => {
  const T = on(id),
    s = troubleSpot(T, stage),
    slow = new Rival(T, { name: 'Slow', s, d: 0, skill: 0.6, rng: () => 0.9 }),
    me = new Rider(T, { s: s - 45, laps: 1, rng: makeRng(1), setup: makeSetup(bikeFor('enduro', {})) });
  slow.waits = true;
  me.v = 6;
  let calls = 0,
    hits = 0,
    side = -9;
  for (let t = 0; t < 25 && me.dist < slow.dist + 6; t += DT) {
    if (shout && giveWay(slow, me, DT, () => 0.9)) calls++;
    if (!shout) slow.limit = SLOW.pace;
    if (shout ? !slow.waits : true) slow.step(DT, DRY, t, 9, [slow]);
    const use = autopilot(me, DRY, 0.85),
      wait = shout && slow.dist - me.dist < 9 && slow.dist > me.dist && Math.abs(slow.d) < T.width(slow.s) - 0.1;
    me.step(DT, wait && me.v > 2.5 ? { ...use, pedal: false, brake: true } : use, DRY); // after a shout you give them a moment
    contact(me, slow, DT);
    side = Math.max(side, Math.abs(slow.d) - T.width(slow.s)); // how far out they got, from the edge of the trail
    for (const e of [...me.events.splice(0)]) if (e.type === 'crash') hits++;
    if (slow.state === 'crash') hits++;
  }
  return { calls, hits, side, past: me.dist > slow.dist };
};
test('a slow rider hears “rider!” and moves over to the edge; riding on without room ends in contact', () => {
  let clean = 0,
    n = 0,
    bumped = 0;
  for (const id of ids)
    for (let stage = 0; stage < 5; stage++) {
      const a = meet(id, stage, true),
        b = meet(id, stage, false);
      n++;
      assert.ok(a.calls >= 1, `${id} ${stage}: nobody shouted`);
      assert.ok(a.side > -0.3, `${id} ${stage}: stayed in the way, ${a.side}`);
      if (a.past && !a.hits) clean++;
      if (b.hits || !b.past) bumped++;
    }
  console.log(`   passes: ${clean} of ${n} clean after a shout, ${bumped} of ${n} in trouble without one`);
  assert.ok(clean >= n * 0.8);
  assert.ok(bumped >= n * 0.5);
});
test('you only catch a slow rider when you are much faster than everyone else', () => {
  assert.ok(!flying(20, 40, 0.5), 'level with the fastest');
  assert.ok(!flying(18.5, 40, 0.5), 'a little ahead');
  assert.ok(flying(17, 40, 0.5));
  assert.ok(!flying(0, 40, 0));
});
test('every stage has a small jump and a tight squeeze between rocks', () => {
  for (const id of ids) {
    const T = on(id);
    T.stages.forEach(([a, b], i) => {
      const own = T.features.filter((f) => f.s0 > a && f.s1 < b),
        squeeze = own.filter((f) => f.type === 'rocks' && f.half);
      assert.ok(
        own.some((f) => f.small),
        `${id} stage ${i + 1}: no small jump`,
      );
      assert.ok(squeeze.length, `${id} stage ${i + 1}: no tight rocks`);
      for (const f of squeeze) {
        assert.ok(T.width((f.s0 + f.s1) / 2) < 1.25, `${id} ${T.width((f.s0 + f.s1) / 2)}`);
        const stones = T.rocks.filter((o) => o.s > f.s0 && o.s < f.s1);
        assert.ok(stones.length > 6, `${id}: ${stones.length} rocks`);
        for (const o of stones) assert.ok(Math.abs(o.d - T.line(o.s)) - o.r > 0.13, `${id}: no way through at ${o.s}`);
      }
    });
  }
});
test('the clock stands in front of the rider, clear of the trail', () => {
  for (const id of ids) {
    const T = on(id);
    T.timers.forEach((t, i) => {
      const line = T.stages[i][0] - HOLD.line,
        p = T.at(line, 0),
        c = t.clock,
        way = Math.atan2(c.x - p.x, c.z - p.z) - p.th,
        off = Math.abs(Math.atan2(Math.sin(way), Math.cos(way)));
      assert.ok(off < 0.6, `${id} stage ${i + 1}: ${off} to the side`);
      assert.ok(Math.abs(c.d) > T.width(c.s) + 0.6);
    });
  }
});
test('there is food on two of the climbs, slow enough to take it', () => {
  for (const id of ids) {
    const T = on(id);
    assert.equal(T.zones.length, 2);
    T.zones.forEach((z, i) => {
      const k = 2 * i + 1;
      assert.ok(z.s0 > T.stages[k - 1][1] + 20 && z.s1 < T.stages[k][0] - 40, `${id} ${z.s0}`);
      assert.ok(T.samp(T.py, z.s1) - T.samp(T.py, z.s0) > 1, `${id}: uphill`);
      const r = new Rider(T, { s: T.stages[k - 1][1] - 40, laps: 1, rng: makeRng(1) });
      r.v = 7;
      let v = 0;
      for (let t = 0; t < 60 && r.s < z.s1; t += DT) {
        r.step(DT, autopilot(r, DRY, 0.9), DRY);
        if (r.s > z.s0) v = Math.max(v, r.v);
      }
      assert.ok(v > 1 && v < 8, `${id}: ${v} m/s past the table`);
    });
  }
});
test('a corner may be cut in an enduro, not on a downhill', () => {
  const cut = (T, s) => {
    const r = new Rider(T, { s, laps: 1, rng: makeRng(1) }),
      msgs = [];
    r._bounds(5);
    r.s += 20;
    r._bounds(-1);
    for (const e of r.events) if (e.type === 'msg') msgs.push(e.text);
    return msgs.length;
  };
  assert.equal(cut(on('finale'), 300), 0);
  assert.equal(cut(new Track(COURSES.blackrun), 300), 1);
});
test('the trail is the same every time', () => {
  const line = [0, 0, 500, 60, 1000, -90, 1600, 40, 2200, 0],
    o = {
      seed: 5,
      lines: [{ line }, { line }, { line }],
      parts: [
        { has: ['roots', 'rocks'] },
        { has: ['jump', 'steps', 'ruts'] },
        { has: ['gully', 'loose'], ridge: true },
      ],
    };
  assert.deepEqual(trail(o, 3), trail(o, 3));
});

test('racing at night: dark in every weather, two lamps, and times of its own', async () => {
  const { WEATHER, nightly } = await import('../src/weather.js'),
    { bestOf } = await import('../src/bests.js'),
    { BEAM, Lamps } = await import('../src/lamps.js'),
    THREE = await import('three');
  for (const [k, w] of Object.entries(WEATHER)) {
    const n = nightly(w);
    assert.ok(n.si < 1.3 && new THREE.Color(n.top).r < 0.02, k);
    assert.equal(n.wet, w.wet, 'as wet as by day');
    assert.equal(n.rain, w.rain);
  }
  const o = { course: 'finale', laps: 's5', descents: 'free', weather: 'sun' };
  assert.notEqual(bestOf(o).key, bestOf({ ...o, dark: true }).key);
  assert.ok(BEAM.bar.wide > BEAM.helmet.wide && BEAM.helmet.reach > BEAM.bar.reach);
  const L = new Lamps(new THREE.Scene());
  assert.equal(L.on, false);
  L.on = true;
  let turned = 0;
  const model = {
    barLamp: (v, way) => (way.applyAxisAngle(new THREE.Vector3(0, 1, 0), turned), v.set(0, 1, 0.5)),
    helmetLamp: (v) => v.set(0, 1.6, 0.3),
    glance: 0.5,
  };
  L.ride({ yaw: 0, steer: 0, pitch: 0 }, model);
  assert.ok(
    Math.abs(L.bar.target.position.x) < 1e-6 && L.bar.target.position.y < 1,
    'the bar lamp points ahead and down',
  );
  L.ride({ yaw: 0, steer: 1, pitch: 0 }, model);
  assert.ok(Math.abs(L.bar.target.position.x) < 1e-6, 'pressing a key does not move the lamp');
  turned = 0.2;
  L.ride({ yaw: 0, steer: 0, pitch: 0 }, model);
  assert.ok(L.bar.target.position.x > 0.15, 'turning the bars does');
  assert.ok(L.bar.position.z > 1.1, 'the light starts beyond the front wheel, which throws no shadow');
  assert.ok(THREE.ShaderChunk.lights_pars_begin.includes('return k * k * k;'), 'soft edges');
  assert.ok(L.helmet.target.position.x > 0.4, 'the helmet lamp goes where the head turns: left');
});

test('automatic gears: a stage starts in 9th and stays there until the legs are up to speed', async () => {
  const { gearsOf, LAUNCH } = await import('../src/physics.js'),
    T = new Track(courseOf('finale', 1)),
    r = new Rider(T, { s: T.stages[0][0] - 1, d: 0, rng: () => 0.5, laps: 1 });
  r.launch();
  assert.equal(r.gear + 1, 9);
  for (let t = 0; t < LAUNCH.keep - 0.1 && (r.v / gearsOf(r)[8]) * 60 < 72; t += DT) {
    r.autoShift(DT, true);
    r.step(DT, { steer: 0, pedal: true, sprint: true }, DRY);
    assert.equal(r.gear + 1, 9);
  }
  assert.ok(r.v > 3, `rolling: ${r.v}`);
  r.launching = 0;
  r.v = 1;
  for (let i = 0; i < 2 / DT; i++) r.autoShift(DT, true);
  assert.ok(r.gear < 5, 'then it shifts as usual');
});

test('floodlights at night: at every feed zone, stage start and stage end, beside the trail and never in a tree', async () => {
  const { floodSpots, FLOOD, Lamps } = await import('../src/lamps.js'),
    THREE = await import('three');
  for (const id of ['finale', 'whistler', 'derby']) {
    const T = new Track(courseOf(id, 5)),
      P = floodSpots(T);
    for (const s of [...T.zones.map((z) => z.s0), ...T.stages.flat()])
      assert.ok(
        P.some((p) => Math.abs(T.delta(p.s, s)) < 7),
        `${id} ${s}`,
      );
    for (const p of P) {
      assert.ok(T.distGrid(p.x, p.z) > T.width(p.s) + 0.8, `${id}: in the way at ${p.s}`);
      assert.ok(p.room > 0.4, `${id}: in a tree at ${p.s}`);
    }
    for (const z of T.zones)
      assert.ok(P.filter((p) => p.tents).every((p) => p.side === -p.tents) && z.side, 'across from the tents');
    const L = new Lamps(new THREE.Scene());
    L.stand(T);
    L.on = true;
    L.near(P[1]);
    assert.ok(Math.abs(L.floods[0].position.x - P[1].x) < 1e-6 && L.floods[0].intensity >= FLOOD.power);
    assert.equal(L.poles.children.length, P.length);
  }
});

test('lights on a bike take nothing away from it', () => {
  const src = readFileSync(new URL('../src/bike.js', import.meta.url), 'utf8'),
    lit = src.slice(src.indexOf('  lit(on) {'), src.indexOf('  barLamp('));
  assert.ok(
    lit.includes('this.tailLight.visible = on') && !/this\.rear\b/.test(lit),
    'the rear wheel is another thing',
  );
});
