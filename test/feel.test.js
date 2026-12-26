// The riding model: tyres, suspension, gears, balance, crossed wheels, rough downhills, and what the rider looks like coming off.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { Track, makeRng } from '../src/track.js';
import { COURSES } from '../src/courses.js';
import { Rider, DT, GEARS, DH_GEARS, gearsOf, wheels, knocked, autopilot, backward, JOY } from '../src/physics.js';
import { makeSetup, bikeFor, sagOf } from '../src/setup.js';
import { GROUND, grip, curve, spin } from '../src/rubber.js';
import { LINKS, leverage, spring } from '../src/linkage.js';
import { ACTION, Lens } from '../src/lens.js';
import { lineup, clean } from '../src/remote.js';

const DRY = { wet: 0, heat: 1, grip: 1, vis: 1 },
  loam = new Track(COURSES.loam),
  DOWN = Object.entries(COURSES).filter(([, c]) => c.kind === 'down');
const at = (T, s, v, more = {}) => {
  const r = new Rider(T, { s, d: 0, laps: 9, rng: makeRng(1), setup: makeSetup(bikeFor(T.course.kind, {})), ...more });
  r.v = v;
  r.grace = 0;
  return r;
};

test('sag: the usual numbers for each bike, and the sliders override them', () => {
  assert.deepEqual(sagOf('full', 0, 0), sagOf('hardtail', 0, 0));
  for (const [bike, f, r] of [
    ['full', 0.15, 0.25],
    ['enduro', 0.2, 0.3],
    ['dh', 0.2, 0.3],
  ]) {
    const s = Object.values(sagOf(bike, 0, 0));
    assert.ok(Math.abs(s[0] - f) < 1e-9 && Math.abs(s[1] - r) < 1e-9, bike + s);
  }
  const s = Object.values(sagOf('dh', 0.35, 0.12));
  assert.ok(Math.abs(s[0] - 0.35) < 1e-9 && Math.abs(s[1] - 0.12) < 1e-9);
});
test('leverage curves: every bike gets firmer deeper in its travel', () => {
  for (const [id, l] of Object.entries(LINKS))
    if (id !== 'hardtail') assert.ok(leverage(l.lever, 0) > leverage(l.lever, 1) + 0.3, id);
  assert.ok(LINKS.enduro.pop > LINKS.dh.pop, '4-cross bikes pop, downhill bikes stick');
});
test('gears: six on the downhill bike, twelve on the others, and shifting stops at the last one', () => {
  const V = new Track(COURSES.blackrun),
    r = at(V, 60, 8);
  assert.equal(gearsOf(r), DH_GEARS);
  assert.equal(DH_GEARS.length, 6);
  assert.equal(gearsOf(at(loam, 20, 6)), GEARS);
  for (let i = 0; i < 20; i++) r.shift(1);
  assert.equal(r.gear, 5);
  for (let i = 0; i < 20; i++) r.shift(-1);
  assert.equal(r.gear, 0);
});
test('balance has a side: a push tips the rider that way, both ways, and that is how they fall', () => {
  for (const side of [1, -1]) {
    const r = at(loam, 20, 6);
    r.unsettle(45, side);
    for (let i = 0; i < 12; i++) r.step(DT, {}, DRY);
    assert.ok(r.tip * side > 0.2, `${side} ${r.tip}`);
    r.unsettle(20, side);
    r.crash('test');
    assert.equal(r.fallSide, side);
  }
  const r = at(loam, 20, 6);
  r.unsettle(30, 1);
  for (let i = 0; i < 5 / DT && r.balance < 99.5; i++) r.step(DT, { steer: 0 }, DRY);
  assert.ok(Math.abs(r.tip) < 0.1, 'level again once settled');
});
test('chutes: really steep, on every downhill, rolled out at a sensible speed, and too fast costs a lot', () => {
  for (const [id, c] of DOWN) {
    const V = new Track(c);
    assert.ok(V.chutes.length >= 1, id);
    for (const f of V.chutes) {
      const grade = (V.samp(V.py, f.s0 + 2) - V.samp(V.py, f.s1 - 1)) / (f.s1 - f.s0 - 3);
      assert.ok(grade > 0.58, `${id} ${grade}`);
      for (let s = f.s1; s < f.s1 + 32; s++)
        assert.ok(V.samp(V.py, s + 1) <= V.samp(V.py, s) + 0.03, `${id}: uphill at ${s}`);
      const go = (v) => {
        const r = at(V, f.s0 - 6, v, { d: V.lane(f.s0 - 6) });
        r.gear = 5;
        let low = 100;
        for (let t = 0; t < 6 && r.s < f.s1 + 30; t += DT) {
          r.step(DT, autopilot(r, DRY, Math.max(1, v / 9)), DRY);
          low = r.state === 'ride' ? Math.min(low, r.balance) : 0;
          if (!low) break;
        }
        return low;
      };
      const calm = go(8),
        wild = go(14);
      assert.ok(calm > 60 && wild < calm - 12, `${id} ${f.s0}: ${calm.toFixed(0)} against ${wild.toFixed(0)}`);
    }
  }
});
test('downhill ground is lumpy, the worn line less so, and take-offs stay smooth', () => {
  for (const [id, c] of DOWN) {
    const V = new Track(c);
    let line = 0,
      off = 0,
      n = 0;
    for (let s = 30; s < V.run - 30; s += 0.5) {
      const l = V.line(s);
      line += V.roughAt(s, l);
      off += V.roughAt(s, l > 0 ? l - 1.6 : l + 1.6);
      n++;
    }
    assert.ok(off / n > 0.025 && line < off * 0.8, `${id} ${line / n} ${off / n}`);
    for (const f of V.features.filter((q) => q.up)) assert.ok(V.roughAt(f.s0 + f.up - 1, 0) < 0.03, id);
  }
  assert.equal(loam.roughAt(100, 0), 0);
});
test('tyres: grip peaks at a little slip, falls in a full slide, and braking uses up cornering', () => {
  for (const [id, g] of Object.entries(GROUND)) {
    assert.ok(Math.abs(curve(1, g.keep) - 1) < 1e-9 && curve(0.4, g.keep) < 0.8 && curve(6, g.keep) < 0.95, id);
    const [, alone] = grip(1000, g.keep, 0, 1),
      [bx, both] = grip(1000, g.keep, 1, 1);
    assert.ok(both < alone * 0.8 && Math.hypot(bx, both) <= 1000.001, id);
  }
  let u = 8;
  for (let i = 0; i < 60; i++) u = spin(u, 8, 0, 2000, 500, GROUND.dirt, 0, DT).u;
  assert.equal(u, 0, 'too much brake locks the wheel');
  u = 8;
  for (let i = 0; i < 60; i++) u = spin(u, 8, 0, 300, 500, GROUND.dirt, 0, DT).u;
  assert.ok(u > 7, 'a measured pull does not');
});
test('springs hold the rider exactly at the chosen sag', () => {
  for (const [id, l] of Object.entries(LINKS))
    for (const sag of [0.15, 0.25, 0.3]) {
      assert.ok(Math.abs(spring(l.lever, l.air, sag, sag) - 1) < 1e-9, id);
      assert.ok(spring(l.lever, l.air, sag, 0.9) > 1.8, id);
    }
});
test('crossed wheels: the bars turn and balance drains first, the fall comes only if it goes on', () => {
  const back = at(loam, 22, 6),
    front = at(loam, 22 + 1.75, 5.6, { d: 0.05 });
  let turned = 0,
    first = null,
    fell = null,
    low = 100;
  for (let i = 0; i < 2 / DT && !fell; i++) {
    wheels(back, front, DT);
    if (first === null && back.balance < 99) first = i * DT;
    turned = Math.max(turned, Math.abs(knocked(back)));
    low = Math.min(low, back.balance);
    if (back.state === 'crash') fell = i * DT;
    back.step(DT, { pedal: true }, DRY);
    front.step(DT, {}, DRY);
  }
  assert.ok(first !== null && turned > 0.05 && low < 90, `${first} ${turned} ${low}`);
  assert.ok(fell === null || fell - first > 0.15, `fell after ${fell - first}`);
});
test('POV: as wide as the action camera it copies, and name tags follow the curve', () => {
  assert.ok(ACTION.across >= 130 && ACTION.across <= 155);
  const bend = (x, y) => Lens.prototype.bend.call({ action: true }, new THREE.Vector3(x, y, 0), 1.6);
  assert.ok(bend(0, 0).length() < 1e-6);
  assert.ok(Math.abs(bend(1, 1).x - 1) < 1e-6, 'corners stay in the corners');
  assert.ok(bend(0.4, 0).x > 0.4, 'the middle is magnified, the edges squeezed');
});
test('no tree stands among the people at a downhill finish', () => {
  for (const [id, c] of DOWN) {
    const V = new Track(c);
    const fixed = new Set([...V.rootTrees, ...V.trunks].map((o) => o.x + ',' + o.z));
    for (const t of V.trees) {
      if (fixed.has(t.x + ',' + t.z)) continue;
      const q = V.nearest(t.x, t.z);
      assert.ok(!V.watched(q.s, q.d), `${id} ${q.s.toFixed(0)}`);
    }
  }
});
test('marshals: on downhills only, beside the trail, at every chute, whistling once as you come and three times when you are down', async () => {
  assert.equal(loam.marshals.length, 0);
  for (const [id, c] of DOWN) {
    const V = new Track(c);
    assert.ok(V.marshals.length >= 6, id);
    for (const m of V.marshals) assert.ok(V.distGrid(m.x, m.z) > V.width(m.s) + 0.5, `${id}: in the way at ${m.s}`);
    for (const f of V.chutes)
      assert.ok(
        V.marshals.some((m) => Math.abs(m.s - f.s0) < 60),
        `${id}: nobody at ${f.s0}`,
      );
  }
  const { World } = await import('../src/world.js');
  const arm = () => ({ a: new THREE.Object3D(), b: new THREE.Object3D() }),
    w = { fans: { t: { value: 5 } }, posts: [{ s: 100, x: 0, z: 0, last: -99, wave: 0, blow: arm(), flag: arm() }] },
    see = (s, state, secs) => {
      let n = [];
      for (let t = 0; t < secs; t += 1 / 60) {
        w.fans.t.value += 1 / 60;
        n.push(...World.prototype.patrol.call(w, { s, state, v: 8 }));
      }
      return n;
    };
  assert.equal(see(20, 'ride', 1).length, 0);
  assert.deepEqual(
    see(70, 'ride', 3).map((q) => !!q.down),
    [false],
  );
  const down = see(80, 'crash', 4);
  assert.ok(down.length === 2 && down.every((q) => q.down));
  assert.ok(w.posts[0].wave > 0.9);
});
test('hot brakes: holding them on heats them more than short hard pulls, they bite less and tire the rider', () => {
  const V = new Track(COURSES.fortwilliam),
    ride = (brake) => {
      const r = at(V, 60, 9);
      for (let t = 0; t < 24; t += DT) {
        const p = V.at(60 + ((t * 9) % 200), 0);
        Object.assign(r, {
          x: p.x,
          z: p.z,
          s: p.s ?? 60 + ((t * 9) % 200),
          d: 0,
          yaw: p.th,
          v: 9,
          vl: 0,
          balance: 100,
          grace: 9,
        });
        r.step(DT, { brake: brake(t) }, { ...DRY });
        if (r.state !== 'ride') r.state = 'ride';
      }
      return r;
    },
    held = ride(() => 0.4), // the same pull in all: a little all the time, or everything for 40 % of it
    pulls = ride((t) => (t % 2 < 0.8 ? 1 : 0));
  assert.ok(held.heat > pulls.heat, `${held.heat} ${pulls.heat}`);
  const stop = (heat) => {
    const r = at(V, V.run - 30, 12);
    Object.assign(r, { heat, stamina: 80 });
    r.step(DT, {}, DRY);
    for (let t = 0; t < 1; t += DT) r.step(DT, { brake: true }, DRY);
    return r;
  };
  const cold = stop(0),
    hot = stop(1);
  assert.ok(hot.v > cold.v + 0.8, `${hot.v} ${cold.v}`);
  assert.ok(hot.stamina < cold.stamina - 5 && hot.energy < cold.energy, `${hot.stamina} ${cold.stamina}`);
});
test('wet roots go by angle: met squarely they are a bump, at a shallow angle the tyre slides along them, and it can be ridden out', () => {
  const V = new Track(COURSES.loam),
    go = (deg, v = 7) => {
      let low = 0,
        n = 0,
        slid = 0,
        out = 0;
      for (const r of V.roots.filter((q) => q.len > 1.6))
        for (const sg of [1, -1]) {
          const a = V.rootAt(r, -0.1),
            b = V.rootAt(r, 0.1),
            e = Math.atan(Math.tan(Math.atan2(b[1] - a[1], b[0] - a[0]) - (sg * deg) / 57.3));
          if (Math.abs(e) > 1) continue;
          const s = V.wrap(r.s - 1.1 * Math.cos(e)),
            d = r.d - 1.1 * Math.sin(e);
          if (Math.abs(d) > V.width(s)) continue;
          const o = at(V, s, v, { d });
          o.yaw = V.at(s).th + e;
          let m = 100,
            k = 0;
          for (let t = 0; t < 0.6 && o.state === 'ride'; t += DT) {
            o.step(DT, {}, { ...DRY, wet: 1 });
            m = Math.min(m, o.balance);
            for (const ev of o.events.splice(0)) if (ev.type === 'rail') k = Math.max(k, ev.k);
          }
          n++;
          low += o.state === 'ride' ? m : 0;
          slid += k;
          if (k > 0.3 && o.state === 'ride') out++;
        }
      return { low: low / n, slid: slid / n, out };
    },
    square = go(80),
    flat = go(20);
  assert.ok(flat.slid > square.slid * 1.6, JSON.stringify({ square, flat }));
  assert.ok(square.low > flat.low + 5, JSON.stringify({ square, flat }));
  assert.ok(flat.out > 5);
});
test('front to back: the front brake on a steep slope pitches the rider forward, the rear one does not, and either end throws them off', () => {
  const V = new Track(COURSES.fortwilliam),
    top = (lever) => {
      let hi = 0;
      for (let s = 60; s < 900; s += 37) {
        if (Math.abs(V.samp(V.k, s)) > 0.02 || V.surf(s + 4, 0) - V.surf(s - 4, 0) > -1.2) continue;
        const r = at(V, s, 9);
        for (let t = 0; t < 1.2 && r.state === 'ride'; t += DT) {
          r.step(DT, lever, DRY);
          hi += Math.max(0, r.dive) * DT;
        }
      }
      return hi;
    };
  const front = top({ brakeF: 1 }),
    rear = top({ brakeR: 1 });
  assert.ok(front > rear * 1.4, `${front} ${rear}`);
  for (const [n, why, flip] of [
    [2, 'over the bars', true],
    [-2, 'looped out backwards', false],
  ]) {
    let s = 200; // somewhere plain, with the wheels on the ground
    while (V.features.some((f) => f.s1 > s - 20 && f.s0 < s + 12)) s++;
    const r = at(V, s, 7);
    r.savedT = r.time; // no lucky save
    r.rng = () => 0.99;
    let fell = null;
    for (let i = 0; i < 40 && !fell; i++) {
      r.grace = 0;
      r.savedT = r.time;
      r.pitchOver(n, 'test');
      r.step(DT, {}, DRY);
      fell = r.events.splice(0).find((e) => e.type === 'crash');
    }
    assert.equal(fell?.why, why);
    assert.equal(!!r.flip, flip);
  }
});
test('downhill: pedalling is always out of the saddle; elsewhere it takes the sprint key', () => {
  for (const [id, all] of [
    ['leogang', true],
    ['loam', false],
  ]) {
    const V = new Track(COURSES[id]),
      r = at(V, 12, 4);
    for (let i = 0; i < 20; i++) r.step(DT, { pedal: true }, DRY);
    assert.equal(r.sprinting, all, id);
    r.step(DT, {}, DRY);
    assert.equal(r.sprinting, false, id);
  }
});
test('wet brakes sing again two or three seconds after they were last used in the rain, never in the dry', () => {
  const V = new Track(COURSES.leogang),
    after = (wait, wet) => {
      const r = at(V, 12, 7);
      r.t = V;
      for (let t = 0; t < wait; t += DT) {
        Object.assign(r, { v: 7, balance: 100, grace: 9, state: 'ride' });
        r._brakes(DT, { wet });
      }
      r.braking = true;
      r._brakes(DT, { wet });
      return r.squeal;
    };
  assert.ok(after(0.1, 1) < 0.15 && after(2.2, 1) > 0.7, `${after(0.1, 1)} ${after(2.2, 1)}`);
  assert.equal(after(5, 0), 0);
});
test('Fort William starts on open moor, and downhills wrap every trunk in reach', () => {
  const F = new Track(COURSES.fortwilliam);
  assert.ok(F.trees.length > 1000 && F.trees.every((t) => t.y <= F.moor));
  for (const id of ['fortwilliam', 'msa', 'leogang']) {
    const V = new Track(COURSES[id]),
      pads = V.trees.filter((t) => t.pad);
    assert.ok(pads.length > 50, `${id} ${pads.length}`);
    const o = V.trunks.find((q) => V.airy(q.s) === 0 && V.treeHit(q.x, q.z)?.pad),
      ride = (v) => {
        const r = new Rider(V, { s: o.s - 2, d: o.d, setup: { bike: 'dh' }, rng: () => 0.5 });
        r.yaw = Math.atan2(o.x - r.x, o.z - r.z);
        r.v = v;
        for (let k = 0; k < 90 && r.state === 'ride'; k++) r.step(DT, {}, DRY);
        return r.state;
      };
    assert.equal(ride(6), 'ride', `${id}: a pad forgives a knock`);
    assert.equal(ride(10), 'crash', `${id}: but not a full-speed hit`);
  }
});
test('Fort William is the rockiest of the downhills', () => {
  const n = (id) => {
    const V = new Track(COURSES[id]);
    return V.rocks.length / V.run;
  };
  const fw = n('fortwilliam');
  for (const id of ['leogang', 'vallnord', 'snowshoe', 'msa'])
    assert.ok(fw > n(id) * 1.2, `${id} ${n(id)} against ${fw}`);
});
test('downhills are marked out: poles down both edges off the riding line, and a solid block on the inside of the corners', () => {
  for (const [id, c] of Object.entries(COURSES)) {
    const V = new Track(c);
    if (c.kind !== 'down') {
      assert.equal(V.pegs.length + V.arrows.length, 0, id);
      continue;
    }
    assert.ok(V.pegs.filter((p) => p.q > 0).length > 40 && V.pegs.filter((p) => p.q < 0).length > 40, id);
    for (const o of [...V.pegs, ...V.arrows])
      assert.ok(V.distGrid(o.x, o.z) > V.width(o.s) + 0.15, `${id} ${o.s} stands in the trail`);
    assert.ok(V.arrows.length > 0, id);
    for (const a of V.arrows)
      assert.ok(a.d * a.way > 0 && V.treeHit(a.x, a.z)?.name === 'padded block', `${id} ${a.s}`);
  }
});
test('downhill course limits: a rider who leaves the course carries on from where they left it', () => {
  const V = new Track(COURSES.leogang),
    s = V.arrows[0].s + 40,
    put = (r, at_, d) => {
      const p = V.at(at_, d);
      Object.assign(r, {
        x: p.x,
        z: p.z,
        yaw: p.th,
        v: 5,
        vl: 0,
        vy: 0,
        y: V.ground(p.x, p.z, at_),
        state: 'ride',
        balance: 100,
        dive: 0,
        grace: 9,
      });
    },
    W = V.width(s),
    go = (back) => {
      const r = at(V, s, 5, { d: 0 });
      put(r, s, W + 1.2);
      for (let i = 0; i < 4; i++) r.step(DT, {}, DRY);
      assert.ok(r.left, 'noticed');
      const gone = r.left.s;
      put(r, s + back, 0);
      for (let i = 0; i < 4; i++) r.step(DT, {}, DRY);
      return { r, gone };
    };
  const cut = go(14);
  assert.ok(cut.r.s < cut.gone + 0.5 && cut.r.s > cut.gone - 3 && !cut.r.left, `${cut.r.s} ${cut.gone}`);
  assert.ok(cut.r.dist < s + 3);
  const fair = go(1);
  assert.ok(!fair.r.left && fair.r.s > s, 'came back where they left: rides on');
  const X = new Track(COURSES.loam),
    x = at(X, 200, 5),
    p = X.at(200, X.width(200) + 1.2);
  Object.assign(x, { x: p.x, z: p.z });
  for (let i = 0; i < 4; i++) x.step(DT, {}, DRY);
  assert.ok(!x.left, 'cross-country has no such rule');
});
test('marker poles bend and bounce the rider back towards the trail, without a fall', () => {
  const V = new Track(COURSES.leogang);
  let hits = 0;
  for (const peg of V.pegs.filter((p, i) => i % 9 === 0 && !V.treeHit(p.x, p.z, 1))) {
    const r = at(V, peg.s - 0.4, 8, { d: peg.q * (V.width(peg.s) + 0.2) });
    Object.assign(r, { grace: 0, y: V.ground(r.x, r.z, r.s) });
    peg.hit = null;
    for (let i = 0; i < 20 && !peg.hit; i++) r.step(DT, {}, DRY);
    if (!peg.hit) continue;
    hits++;
    assert.ok(r.events.some((e) => e.type === 'peg') && r.state === 'ride' && r.v > 6);
    assert.ok(r.vl * peg.q < 0, 'pushed back in');
  }
  assert.ok(hits > 10, `${hits}`);
});
test('women and men start together, with the same numbers behind them', () => {
  const grid = lineup([{ name: 'Ana', woman: true }]);
  assert.equal(grid[0].woman, true);
  const bots = grid.slice(1);
  assert.ok(bots.some((g) => g.woman) && bots.some((g) => !g.woman));
  assert.equal(clean({ woman: true }).woman, true);
  assert.equal(clean({ woman: 'x' }).woman, false);
});
test('a course can be cleared away, padded blocks and all, so that the next one can be built', () => {
  const src = readFileSync(new URL('../src/world.js', import.meta.url), 'utf8');
  assert.ok(/for \(const m of \[o\.material\]\.flat\(\)\)/.test(src), 'some things have a material for every side');
});
test('downhill: the saddle is low from start to finish, with no dropper on the bike', () => {
  const V = new Track(COURSES.leogang),
    r = at(V, 12, 6);
  assert.equal(r.setup.post, 'low');
  for (let i = 0; i < 200; i++) {
    r.step(DT, { pedal: i % 90 < 60 }, DRY);
    assert.ok(r.low > 0.99, `${r.low}`);
  }
  assert.equal(bikeFor('four', {}).post, 'dropper');
});

test('podium: moving the picture aside for the results card keeps its shape', async () => {
  const { Podium } = await import('../src/podium.js');
  const THREE = await import('three');
  const cam = new THREE.PerspectiveCamera(50, 1.9, 0.1, 100);
  for (const free of [null, { x: 0.7, y: 0.5, w: 0.5, h: 1 }])
    for (let i = 0; i < 80; i++) Podium.prototype.camera.call({ t: 9, root: new THREE.Group() }, cam, free);
  assert.ok(Math.abs(cam.aspect - 1.9) < 1e-9, `shape became ${cam.aspect}`);
  const e = cam.projectionMatrix.elements;
  assert.ok(Math.abs(e[5] / e[0] - 1.9) < 1e-6, 'a circle no longer looks round');
});

test('fallen riders run back to the bike', async () => {
  const { JOG } = await import('../src/physics.js');
  assert.ok(Math.min(JOG.back, JOG.push, JOG.last) > 3, 'faster than anyone walks');
});

test('some men wear a moustache, not all', async () => {
  const { moustache } = await import('../src/people.js');
  const n = Array.from({ length: 200 }, (_, i) => !!moustache(i * 0.37)).filter(Boolean).length;
  assert.ok(n > 40 && n < 120, `${n} of 200`);
});

test('danger signs: every chute and big drop is marked, and most of the trail is not', async () => {
  const { Track } = await import('../src/track.js');
  const { COURSES } = await import('../src/courses.js');
  for (const id of ['leogang', 'hardline', 'loam']) {
    const T = new Track(COURSES[id]),
      bad = T.callouts.filter((c) => c.danger);
    for (const f of T.features)
      if (f.type === 'chute' || (f.type === 'drop' && f.h >= 1.8))
        assert.ok(
          bad.some((c) => c.s === f.s0),
          `${id}: ${f.label} at ${f.s0 | 0} m has no warning`,
        );
    assert.ok(bad.length < T.callouts.length * 0.7, `${id}: ${bad.length} of ${T.callouts.length}`);
  }
});

test('downhills: riding much too fast costs falls, not a helicopter, and Mont-Sainte-Anne forgives a brisk pace', async () => {
  const { Track, makeRng } = await import('../src/track.js');
  const { COURSES } = await import('../src/courses.js');
  const { Rider, DT, autopilot } = await import('../src/physics.js');
  const { makeSetup, bikeFor } = await import('../src/setup.js');
  const V = new Track(COURSES.msa),
    D = { wet: 0, heat: 1, grip: 1, vis: 1 };
  for (const [pace, most] of [
    [1.2, 1],
    [1.7, 7],
  ]) {
    let falls = 0; // the average of four runs: one more or less is luck
    for (let k = 1; k <= 4; k++) {
      const r = new Rider(V, { s: 0, laps: 1, rng: makeRng(k), setup: makeSetup(bikeFor('down', {})) });
      for (let t = 0; t < 220 && !r.finished && !r.evac; t += DT) r.step(DT, autopilot(r, D, pace), D);
      assert.ok(r.finished && !r.evac, `pace ${pace}: airlifted at ${r.s | 0} m`);
      falls += r.crashes / 4;
    }
    assert.ok(falls <= most, `pace ${pace}: ${falls} falls`);
  }
});

test('boulders: the way round is safe but costs far more time than riding over', async () => {
  const { Track, makeRng } = await import('../src/track.js');
  const { COURSES } = await import('../src/courses.js');
  const { Rider, DT } = await import('../src/physics.js');
  const { makeSetup, bikeFor } = await import('../src/setup.js');
  for (const id of ['fortwilliam', 'msa', 'hardline']) {
    const V = new Track(COURSES[id]),
      f = V.features.find((q) => q.type === 'slab'),
      ride = (d) => {
        const r = new Rider(V, { s: f.s0 - 10, d, rng: makeRng(1), setup: makeSetup(bikeFor('down', {})) });
        r.v = 9;
        let t = 0;
        for (; t < 25 && r.s < f.s1 + 8; t += DT) {
          const p = V.at(r.s + 4, d),
            e = Math.atan2(p.x - r.x, p.z - r.z) - r.yaw,
            a = Math.atan2(Math.sin(e), Math.cos(e));
          r.step(
            DT,
            { steer: Math.max(-1, Math.min(1, a * 3)), sprint: r.v < 9, pedal: r.v < 9, brake: r.v > 10 },
            { wet: 0, heat: 1, grip: 1, vis: 1 },
          );
        }
        return { t, falls: r.crashes };
      },
      over = ride(-0.3),
      round = ride(1.7);
    assert.equal(over.falls + round.falls, 0, id);
    assert.ok(
      round.t > over.t * 1.5 && round.t < 20,
      `${id}: over ${over.t.toFixed(1)} s, round ${round.t.toFixed(1)} s`,
    );
  }
});
test('looking back near the line: the head goes most of the way round, to the side the chaser is on, and is forward again by the end', () => {
  const at = (joy, lookSide = 1, mood = 'look') => backward({ joy, lookSide, mood, state: 'ride' });
  assert.ok(at(0.5) > 2.5 && at(0.5, -1) < -2.5);
  assert.ok(Math.abs(at(0.01)) < 0.05 && Math.abs(at(JOY.hold.look - 0.01)) < 0.05);
  assert.equal(at(0), 0);
  assert.equal(at(0.5, 1, 'win'), 0);
});
test('the front brake held on really steep ground goes over the bars, on gentle ground it does not, and both brakes together never do', () => {
  const V = new Track(COURSES.timber),
    spots = (lo, hi) => {
      const out = [];
      for (let s = 60; s < V.run - 40; s += 7) {
        const g = (V.samp(V.py, s) - V.samp(V.py, s + 8)) / 8;
        if (
          g >= lo &&
          g < hi &&
          !V.features.some((f) => s > f.s0 - 3 && s < f.s1 + 3 && !['chute', 'berms', 'glade'].includes(f.type))
        )
          out.push(s);
      }
      return out.slice(0, 12);
    },
    tipped = (list, lever) => {
      let far = 0;
      for (const s of list) {
        const r = at(V, s, 7);
        let top = 0;
        for (let t = 0; t < 2.5 && r.state === 'ride'; t += DT) {
          r.step(DT, { steer: autopilot(r, DRY).steer, ...lever }, DRY);
          top = Math.max(top, r.dive);
        }
        far += top / list.length;
      }
      return far;
    };
  const steep = spots(0.4, 0.9),
    easy = spots(0, 0.15);
  assert.ok(tipped(steep, { brakeF: 1 }) > 0.65);
  assert.ok(tipped(easy, { brakeF: 1 }) < 0.3);
  assert.ok(tipped(steep, { brake: true }) < 0.2);
});
test('the drive comes from the rear wheel: it turns faster than the front one, spins when it runs out of grip, and pedalling in the air adds nothing', () => {
  const V = new Track(COURSES.loam);
  let s = 40;
  while (V.features.some((f) => f.s1 > s - 6 && f.s0 < s + 25)) s++;
  const ride = (env, inp) => {
    const r = at(V, s, 3);
    let ahead = 0,
      n = 0,
      spin = 0;
    for (let t = 0; t < 1.5 && r.state === 'ride'; t += DT) {
      r.step(DT, inp, env);
      if (r.air) continue;
      n++;
      ahead += r.rimR - r.rimF;
      spin = Math.max(spin, r.wheelspin);
    }
    return { v: r.v, ahead: ahead / n, spin };
  };
  const hard = { pedal: true, sprint: true },
    dry = ride(DRY, hard),
    ice = ride({ ...DRY, ice: 1 }, { ...hard, steer: 0 });
  assert.ok(dry.ahead > 0.01 && dry.v > ride(DRY, {}).v + 1, JSON.stringify(dry));
  assert.ok(ice.spin > dry.spin && ice.v <= dry.v + 0.05, JSON.stringify([dry, ice]));
  const jump = (inp) => {
    const r = at(V, s, 8);
    r.y += 3;
    r.air = true;
    r.airT = 0.2;
    for (let i = 0; i < 40; i++) r.step(DT, inp, DRY);
    return [r.air, r.v];
  };
  const [up, fast] = jump(hard);
  assert.ok(up && Math.abs(fast - jump({})[1]) < 1e-6);
});

test('snow and ice: less grip than dry ground, a frozen puddle has least of all, and mud freezes hard', () => {
  const V = new Track(COURSES.loam),
    stop = (env, s, d = 0) => {
      const r = at(V, s, 7);
      r.d = d;
      const from = r.dist;
      for (let t = 0; t < 6 && r.v > 1 && r.state === 'ride'; t += DT) r.step(DT, { brakeR: 0.9, brakeF: 0.35 }, env);
      return r.dist - from;
    };
  let s = 40;
  while (V.features.some((f) => f.s1 > s - 6 && f.s0 < s + 25)) s++;
  const dry = stop(DRY, s),
    snow = stop({ ...DRY, snow: 1 }, s),
    ice = stop({ ...DRY, ice: 1 }, s);
  assert.ok(snow > dry * 1.04 && ice > snow * 1.04, JSON.stringify([dry, snow, ice]));
  assert.ok(V.puddles.length > 10 && V.puddles.every((p) => V.frozen(p.s, p.d)));
  const mud = V.features.find((f) => f.type === 'mud');
  if (mud) {
    const on = (env) => {
      const r = at(V, (mud.s0 + mud.s1) / 2, 5);
      for (let t = 0; t < 0.4; t += DT) r.step(DT, {}, env);
      return r.v;
    };
    assert.ok(on({ ...DRY, ice: 1 }) > on({ ...DRY, wet: 1 }));
  }
});

test('a flat tyre: only the rubber gives, the rim and spokes keep their shape', async () => {
  const { makeWheel, deflate } = await import('../src/bike.js');
  const w = makeWheel('mixed'),
    u = w.userData;
  for (const down of [true, false]) {
    w.rotation.x = 1.3;
    deflate(w, 1, down);
    const a = u.full.attributes.position,
      b = w.geometry.attributes.position;
    let moved = 0,
      low = 0,
      wide = 0;
    for (let i = 0; i < a.count; i++) {
      const r = Math.hypot(a.getY(i), a.getZ(i)),
        by = Math.hypot(a.getX(i) - b.getX(i), a.getY(i) - b.getY(i), a.getZ(i) - b.getZ(i));
      if (r <= u.rim) assert.ok(by < 1e-6, 'the rim stays round');
      else if (by > 1e-4) moved++;
      low = Math.min(low, b.getY(i) * Math.cos(1.3) - b.getZ(i) * Math.sin(1.3));
      if (r > u.rim) wide = Math.max(wide, Math.abs(b.getX(i)) / Math.max(1e-3, Math.abs(a.getX(i))));
    }
    assert.ok(moved > 200);
    if (down) assert.ok(low > -u.rim - 0.03 && wide > 1.4, `${low} ${wide}`);
  }
  deflate(w, 0);
  assert.equal(w.geometry, u.full);
});

test('nothing in the game overwrites a function of the picture', () => {
  const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  for (const [, name] of main.matchAll(/lens3\.(\w+) = /g))
    assert.ok(typeof Lens.prototype[name] !== 'function', `lens3.${name} is a function`);
});

test('riders look along the trail and into the corner, in every discipline', async () => {
  const { cornering, LOOK } = await import('../src/physics.js'),
    { COURSES } = await import('../src/courses.js');
  for (const id of ['loam', 'finale', 'blackrun', 'fourcross']) {
    const V = new Track(COURSES[id]),
      end = V.run || V.L;
    let left = 0,
      right = 0;
    for (let s = 30; s < end - 30; s += 3) {
      const p = V.at(s),
        r = { t: V, s, d: 0, x: p.x, z: p.z, yaw: p.th, v: 9, state: 'ride' },
        g = cornering(r),
        k = V.samp(V.k, s + 5);
      assert.ok(Math.abs(g) <= LOOK.most);
      assert.equal(cornering({ ...r, state: 'crash' }) + 0, 0);
      const steady = [2, 4, 6, 8, 10].every((a) => V.samp(V.k, s + a) * k > 0 && Math.abs(V.samp(V.k, s + a)) > 0.04);
      if (!steady) continue;
      const q = V.at(s + 12),
        way = Math.sign(Math.sin(q.th - p.th));
      assert.equal(Math.sign(g), way, `${id} ${s}`);
      if (g > 0) left++;
      else right++;
    }
    assert.ok(left + right > 2, id);
  }
});

test('arrow keys ease the bars over: a tap is a small correction, and there is no overshoot', async () => {
  const { Rider } = await import('../src/physics.js'),
    V = new Track((await import('../src/courses.js')).COURSES.loam),
    r = new Rider(V, { s: 20, d: 0, rng: () => 0.5 }),
    keys = (sec, want) => {
      let at;
      for (let i = 0; i < Math.round(sec / DT); i++) at = r._keys(want, DT);
      return at;
    };
  const tap = keys(0.08, 1);
  assert.ok(tap > 0.05 && tap < 0.35, `tap ${tap}`);
  assert.ok(Math.abs(keys(0.8, 0)) < 0.01);
  assert.ok(keys(0.2, 1) < 0.8, 'not at once');
  assert.ok(keys(0.4, 1) > 0.9, 'but soon');
  assert.ok(keys(0.35, -1) < -0.7, 'quick from side to side');
  for (let i = 0; i < 1 / DT; i++) assert.ok(r._keys(0, DT) < 0.03, 'does not swing past the middle');
});
