import { GATE, lineup, named, fullName, NAMES } from '../src/remote.js';
import { TIPS, tipsOn, tipAt } from '../src/tips.js';
import * as THREE from 'three';
import { LAID, LooseBike, Ragdoll } from '../src/ragdoll.js';
import real from 'node:test';
import assert from 'node:assert/strict';
import { Track, makeRng, clamp, CANYON } from '../src/track.js';
import { COURSES } from '../src/courses.js';
import { TYRES, RACK, makeSetup, bikeFor, GEO, BUILDS, DEFAULT, takeRig, stowRig, ratings } from '../src/setup.js';
import { LINES } from '../src/lines.js';
import {
  gearsOf,
  fallTime,
  JOG,
  EVAC,
  JOY,
  mendTime,
  celebrate,
  rub,
  shelter,
  Rider,
  Rival,
  autopilot,
  contact,
  DT,
  TIMES,
  FRAME,
} from '../src/physics.js';
// The riding tests take a while, so sim-1 to sim-6.test.js each run every sixth of them, side by side.
const [part, parts] = (process.env.SIM_PART || '0/1').split('/').map(Number);
let nth = 0;
const test = (...a) => {
  if (nth++ % parts === part) real(...a);
};

const T = new Track(),
  DRY = { wet: 0, heat: 1 },
  WET = { wet: 1, heat: 1 };
const at = (s, v, o = {}) => {
  const r = new Rider(T, { s, rng: makeRng(1), laps: 1, ...o });
  r.v = v;
  return r;
};
const run = (r, sec, inp, env = DRY, stop) => {
  const log = [];
  for (let i = 0; i < sec / DT && !(stop && stop(r)); i++) {
    r.step(DT, typeof inp === 'function' ? inp(r) : inp, env);
    log.push(...r.events.splice(0));
  }
  return log;
};
const has = (log, t) => log.some((e) => e.type === t);
const feat = (t, n = 0) => T.features.filter((f) => f.type === t)[n];

test('careful riding completes a dry lap without falling', () => {
  const r = at(0, 0),
    log = run(
      r,
      400,
      (q) => autopilot(q, DRY, 0.92),
      DRY,
      (q) => q.finished,
    );
  console.log(
    '   dry lap',
    r.time.toFixed(1),
    'crashes',
    r.crashes,
    'punct',
    r.punctures,
    'energy',
    r.energy.toFixed(0),
    'air',
    r.bestAir.toFixed(2),
    log.filter((e) => e.why).map((e) => e.why),
  );
  assert.ok(r.finished);
  assert.equal(r.crashes, 0);
  assert.equal(r.punctures, 0);
  assert.ok(r.time > 100 && r.time < 260);
  assert.ok(r.energy < 95);
  assert.ok(r.bestAir > 0.3);
});
test('careful riding survives the wet', () => {
  const r = at(0, 0);
  run(
    r,
    400,
    (q) => autopilot(q, WET, 0.85),
    WET,
    (q) => q.finished,
  );
  console.log('   wet lap', r.time.toFixed(1), 'crashes', r.crashes, 'punct', r.punctures);
  assert.ok(r.finished);
  assert.ok(r.crashes <= 1);
});
test('reckless riding crashes', () => {
  const r = at(0, 0, { laps: 2 });
  run(
    r,
    600,
    (q) => ({ ...autopilot(q, DRY, 1), pedal: true, sprint: q.stamina > 40, brake: false }),
    DRY,
    (q) => q.finished,
  );
  console.log('   reckless crashes', r.crashes, 'punct', r.punctures);
  assert.ok(r.crashes + r.punctures >= 2);
});
test('roots: fine dry, and rideable when slow and wet', () => {
  const f = feat('roots', 1),
    go = (env, v) => {
      const r = at(f.s0 - 2, v);
      return run(
        r,
        14,
        (q) => ({ ...autopilot(q, env, 2), pedal: q.v < v, brake: q.v > v + 0.5 }),
        env,
        (q) => q.s > f.s1,
      );
    };
  assert.ok(!has(go(DRY, 8), 'crash'));
  assert.ok(!has(go(WET, 4), 'crash'));
});
test('big drops: the safe line rolls, the sheer line hurts, and crawling off it ends badly', () => {
  for (const f of T.features.filter((q) => q.type === 'drop')) {
    const go = (side, v) => {
      const d = side * f.safe * 1.45,
        r = at(f.s1 - 5, v, { d });
      let low = 100;
      const log = run(
        r,
        8,
        (q) => {
          low = Math.min(low, q.balance);
          const g = T.at(q.s + 2 + q.v * 0.4, d),
            e = Math.atan2(
              Math.sin(Math.atan2(g.x - q.x, g.z - q.z) - q.yaw),
              Math.cos(Math.atan2(g.x - q.x, g.z - q.z) - q.yaw),
            );
          return { steer: Math.max(-1, Math.min(1, e * 3)), pedal: q.v < v, brake: q.v > v + 0.5 };
        },
        DRY,
        (q) => T.delta(q.s, f.s1) > 12 || q.state === 'crash',
      );
      return { low, crash: has(log, 'crash') };
    };
    const safe = go(1, 6),
      sheer = go(-1, 6),
      slow = go(-1, 2.5);
    assert.ok(!safe.crash && safe.low > 90);
    assert.ok(!sheer.crash && sheer.low < 85);
    assert.ok(slow.crash);
  }
});
test('riding off the boardwalk or the exposed ridge is a crash', () => {
  const b = feat('bridge'),
    e = feat('edge');
  const off = (s, side) => {
    const r = at(s, 6);
    r.yaw += side * 0.9;
    return run(r, 2, {});
  };
  assert.match(off(b.s0 + 8, 1).find((q) => q.type === 'crash').why, /boardwalk/);
  assert.match(off(e.s0 + 12, e.side).find((q) => q.type === 'crash').why, /edge/);
});
test('hitting a big rock squarely at speed punctures; glancing slowly does not', () => {
  const big = T.rocks.filter(
    (k) => k.r > 0.45 && !T.rocks.some((o) => o.sharp && Math.hypot(o.x - k.x, o.z - k.z) < 3),
  );
  let fast = 0,
    slow = 0;
  big.forEach((k, i) => {
    for (const v of [10, 3.5]) {
      const r = at(k.s - 1.6, v, { d: k.d, rng: makeRng(i) });
      r.yaw = Math.atan2(k.x - r.x, k.z - r.z);
      const l = run(r, 0.5, {});
      if (has(l, 'cut')) v === 10 ? fast++ : slow++;
    }
  });
  console.log(`   punctures: fast ${fast}/${big.length}, slow ${slow}`);
  assert.ok(fast > big.length * 0.25);
  assert.equal(slow, 0);
});
test('puncture means running to the tech zone and a timed wheel change', () => {
  const z = T.zones[1],
    r = at(z.s0 - 30, 6);
  r.puncture();
  let log = run(
    r,
    30,
    (q) => ({ ...autopilot(q, DRY), pedal: true, brake: false }),
    DRY,
    (q) => q.state === 'service',
  );
  assert.equal(r.state, 'service');
  log = run(r, TIMES.service - 0.2, {});
  assert.equal(r.state, 'service');
  log = run(r, 0.4, {});
  assert.ok(has(log, 'fixed'));
  assert.equal(r.state, 'ride');
});
test('gears: easy gear climbs, hard gear bogs, easy gear spins out on the flat', () => {
  const c = (g) => {
    const r = at(T.sAt(4.2), 3);
    run(r, 8, (q) => {
      q.gear = g;
      return { steer: autopilot(q, DRY).steer, pedal: true };
    });
    return r.crashes ? 0 : r.v; // too hard a gear: they stall and topple over
  };
  console.log('   climb v by gear', [0, 2, 4, 6, 8, 11].map((g) => c(g).toFixed(1)).join(' '));
  assert.ok(c(3) > c(11) + 1.5);
  const f = (g) => {
    const r = at(0, 0);
    r.gear = g;
    run(r, 7, { pedal: true });
    return r.v;
  };
  assert.ok(f(5) > f(0) + 2);
});
test('sprint is faster but drains stamina, stamina recovers, energy only falls', () => {
  const a = at(0, 5),
    b = at(0, 5);
  a.gear = b.gear = 8;
  run(a, 4, { pedal: true });
  run(b, 4, { pedal: true, sprint: true });
  assert.ok(b.v > a.v + 0.8);
  assert.ok(b.stamina < a.stamina - 25);
  assert.ok(b.energy < a.energy);
  const st = b.stamina,
    en = b.energy;
  run(b, 5, {});
  assert.ok(b.stamina > st + 10);
  assert.ok(b.energy <= en);
  assert.ok(b.stamina <= b.energy);
});
test('water only fills the water level, food only fills the energy reserve', () => {
  const r = at(0, 4);
  r.energy = 40;
  r.stamina = 20;
  r.water = 30;
  r.pedalling = true;
  const c = at(0, 4);
  Object.assign(c, { energy: 40, stamina: 20, water: 30 });
  r.drink();
  run(r, 2, {});
  run(c, 2, {});
  assert.ok(r.water > 55);
  assert.ok(Math.abs(r.energy - c.energy) < 0.1 && Math.abs(r.stamina - c.stamina) < 0.5);
  assert.equal(r.sips, 2);
  const w = r.water;
  r.eat();
  run(r, 8, {});
  assert.ok(r.energy > 60);
  assert.ok(r.water < w);
  assert.equal(r.snacks, 0);
});
test('stamina can never exceed the energy reserve and comes back through clever riding', () => {
  const go = (cad, o = {}) => {
    const r = at(0, 0);
    r.stamina = 20;
    for (let i = 0; i < 5 / DT; i++) {
      Object.assign(r, { pedalling: cad > 0, cadence: cad }, o);
      r._recover(DT, DRY);
    }
    return r.stamina - 20;
  };
  assert.ok(go(0) > go(85) + 10);
  assert.ok(go(85) > go(45) + 10);
  assert.ok(go(85) > go(120) + 10);
  assert.ok(go(85, { sprinting: true }) <= 0);
  const r = at(0, 0);
  r.energy = 35;
  run(r, 1, {});
  assert.ok(r.stamina <= 35);
  run(r, 20, {});
  assert.ok(r.stamina <= r.energy && r.stamina > 30);
});
test('hot sun dries the rider out faster, and running dry ruins power and steering', () => {
  const left = (heat) => {
    const r = at(0, 0);
    for (let i = 0; i < 60 / DT; i++) {
      r.pedalling = true;
      r.cadence = 85;
      r._recover(DT, { wet: 0, heat });
    }
    return 100 - r.water;
  };
  console.log(
    '   water used in a minute: sun',
    left(1.2).toFixed(0),
    'mild',
    left(1).toFixed(0),
    'rain',
    left(0.9).toFixed(0),
  );
  assert.ok(left(1.2) > left(0.9) * 1.6);
  const go = (water) => {
    const r = at(4, 5);
    r.water = water;
    r.gear = 7;
    run(r, 5, (q) => {
      q.water = water;
      return { pedal: true, steer: 0 };
    });
    return r;
  };
  assert.ok(go(100).v > go(0).v + 2);
  const turn = (water) => {
    const r = at(8, 5);
    r.water = water;
    run(r, 0.35, { steer: 1 });
    return r.steer;
  };
  assert.ok(turn(100) > turn(0) + 0.25);
  const log = run(Object.assign(at(0, 2), { water: 25.1 }), 60, { pedal: false });
  assert.equal(log.filter((e) => e.type === 'thirsty').length, 1);
});
test('supplies are collected in the feed zone', () => {
  T.items.forEach((i) => (i.takenAt = -99));
  const it = T.items[0],
    r = at(it.s - 6, 5, { d: it.d - 0.4 });
  r.bottles = [0];
  const l = run(r, 1.6, {});
  assert.ok(has(l, 'pickup'));
  assert.ok(r.sips >= 3);
});
test('rivals ride a lap at a sensible pace', () => {
  const o = [0.85, 1, 1.15].map((skill, i) => new Rival(T, { s: -3 * i, d: 0, skill, rng: () => 0.9 }));
  let t = 0;
  while (o.some((r) => r.finishTime == null) && t < 720) {
    t += DT;
    o.forEach((r) => r.step(DT, DRY, t, 1, o));
  }
  console.log('   rival laps', o.map((r) => r.finishTime?.toFixed(1)).join(' '));
  assert.ok(o.every((r) => r.finishTime > 90 && r.finishTime < 260));
  assert.ok(o[2].finishTime < o[0].finishTime);
});
test('the wheel change happens inside the zone, clear of the hand-ups', () => {
  for (const z of T.zones) {
    const r = at(z.s0 - 10, 3);
    r.puncture();
    run(
      r,
      20,
      (q) => ({ ...autopilot(q, DRY), pedal: true, brake: false }),
      DRY,
      (q) => q.state === 'service',
    );
    assert.equal(r.state, 'service');
    assert.ok(r.s > z.s0 + 5 && r.s < z.s1);
    assert.ok(T.items.every((i) => Math.abs(T.delta(i.s, r.s)) > 1.5));
  }
});
test('easy gears cost stamina and heart rate, hard gears cost energy', () => {
  const go = (cad) => {
      const r = at(0, 0);
      for (let i = 0; i < 12 / DT; i++) {
        Object.assign(r, { pedalling: true, cadence: cad, pitch: 0 });
        r._recover(DT, DRY);
      }
      return r;
    },
    spin = go(118),
    grind = go(40);
  assert.ok(spin.hr > grind.hr + 25);
  assert.ok(100 - grind.energy > (100 - spin.energy) * 1.8);
  const ride = (gear) => {
    const r = at(20, 5);
    run(r, 5, (q) => {
      q.gear = gear;
      q.v = 5;
      return { pedal: true, steer: 0 };
    });
    return r.stamina;
  };
  assert.ok(ride(2) < ride(10) - 4);
});
test('staying in the red bonks the rider until the heart rate settles', () => {
  const r = at(0, 0);
  r.hr = 185;
  let log = [];
  for (let i = 0; i < 7 / DT; i++) {
    r.pedalling = r.sprinting = true;
    r.cadence = 110;
    r._recover(DT, DRY);
  }
  log = r.events.splice(0);
  assert.ok(has(log, 'bonk'));
  assert.ok(r.bonked);
  r.pedalling = r.sprinting = false;
  for (let i = 0; i < 12 / DT; i++) r._recover(DT, DRY);
  assert.ok(has(r.events, 'recovered'));
  assert.ok(!r.bonked);
});
test('an exhausted rider can restart anywhere on the course in the easiest gear', () => {
  for (let s = 2; s < T.L; s += 4) {
    const r = at(s, 0);
    r.gear = 0;
    r.energy = 5;
    run(r, 6, (q) => ({ steer: autopilot(q, DRY).steer, pedal: true }));
    assert.ok(Math.abs(r.dist - s) > 3 || r.crashes, `stuck at ${s} m`);
  }
});
test('bike setup: every choice is a trade-off', () => {
  const S = (o) => makeSetup(o),
    d = S({});
  for (const k of ['roll', 'dry', 'wet', 'mud', 'rough', 'puncture', 'power']) assert.ok(Math.abs(d[k] - 1) < 1e-9);
  assert.ok(Math.abs(d.mass - 82) < 1e-9);
  const slick = S({ front: 'slick', rear: 'slick' }),
    knob = S({ front: 'knobby', rear: 'knobby' });
  assert.ok(
    slick.roll < knob.roll &&
      slick.kg < knob.kg &&
      slick.wet < knob.wet * 0.7 &&
      slick.dry < knob.dry &&
      slick.puncture > knob.puncture,
  );
  const soft = S({ bar: 1.2 }),
    firm = S({ bar: 2.4 });
  assert.ok(
    soft.roll > firm.roll && soft.dry > firm.dry && soft.puncture > firm.puncture * 3 && soft.rough < firm.rough,
  );
  const coast = (setup) => {
    const r = at(10, 9, { setup });
    run(r, 4, (q) => ({ steer: autopilot(q, DRY).steer }));
    return r.v;
  };
  assert.ok(coast({ front: 'slick', rear: 'slick' }) > coast({ front: 'knobby', rear: 'knobby' }) + 0.15);
});
test('even slicks can restart anywhere in the wet', () => {
  for (let s = 2; s < T.L; s += 6) {
    const r = at(s, 0, { setup: { bike: 'full', front: 'slick', rear: 'slick', bar: 2.4 } });
    r.gear = 0;
    r.energy = 10;
    run(
      r,
      14, // they balance on the spot first, and only then push off with a foot
      (q) => ({ steer: autopilot(q, WET).steer, pedal: true }),
      WET,
      (q) => q.dist - s > 3.1 || q.crashes,
    );
    assert.ok(Math.abs(r.dist - s) > 3 || r.crashes, `stuck at ${s} m`);
  }
});
test('front and rear pressure act on their own wheel', () => {
  const S = makeSetup,
    softF = S({ barF: 1.2, barR: 2.4 }),
    softR = S({ barF: 2.4, barR: 1.2 });
  assert.ok(softF.dry > softR.dry);
  assert.ok(softR.drive.dry > softF.drive.dry);
  assert.ok(softF.frontShare > 0.9 && softR.frontShare < 0.3);
  assert.ok(softF.roll > 0.9 && softR.roll > 0.9);
  const wheels = (setup) => {
    const n = { front: 0, rear: 0 };
    T.rocks
      .filter((k) => k.r > 0.42)
      .forEach((k, i) => {
        const r = at(k.s - 1.6, 10, { d: k.d, rng: makeRng(i + 5), setup });
        r.yaw = Math.atan2(k.x - r.x, k.z - r.z);
        run(r, 0.5, {}).forEach((e) => {
          if (e.type === 'cut') n[e.wheel]++;
        });
      });
    return n;
  };
  const a = wheels({ barF: 1.2, barR: 2.4 }),
    b = wheels({ barF: 2.4, barR: 1.2 });
  console.log('   flats, soft front', a, 'soft rear', b);
  assert.ok(a.front > a.rear * 4);
  assert.ok(b.rear > b.front);
});

// every venue has to be rideable, fair and free of dead ends
for (const [id, c] of Object.entries(COURSES))
  if (id !== 'loam') {
    const V = new Track(c),
      on = (s, v, o = {}) => {
        const r = new Rider(V, { s, rng: makeRng(1), laps: 1, ...o });
        r.v = v;
        return r;
      };
    test(`${id}: careful laps, dry and wet, and rivals finish`, () => {
      for (const [env, pace, max] of [
        [DRY, 0.92, 0],
        [WET, 0.85, 1],
      ]) {
        const r = on(0, 0);
        run(
          r,
          c.kind === 'enduro' ? 700 : 400, // with the climbs
          (q) => autopilot(q, env, pace),
          env,
          (q) => q.finished,
        );
        console.log(
          `   ${id} ${env.wet ? 'wet' : 'dry'} ${r.time.toFixed(0)} s, crashes ${r.crashes}, punctures ${r.punctures}`,
        );
        assert.ok(r.finished);
        assert.ok(r.crashes <= max);
        const [lo, hi] =
          c.kind === 'down'
            ? [60, c.real ? 200 : 170]
            : c.kind === 'enduro'
              ? [170, 370]
              : c.finish
                ? [35, 100]
                : c.practice
                  ? [70, 180]
                  : [120, 320];
        assert.ok(r.time > lo && r.time < hi);
      }
      const o = [0.8, 1, 1.15].map((skill, i) => new Rival(V, { s: -3 * i, d: 0, skill, rng: () => 0.9 }));
      let t = 0;
      while (o.some((r) => r.finishTime == null) && t < 720) {
        t += DT;
        o.forEach((r) => r.step(DT, DRY, t, 1, o));
      }
      assert.ok(o.every((r) => r.finishTime < (c.kind === 'enduro' ? 680 : 320)));
    });
    test(`${id}: loop never crowds itself and features do not overlap the feed zones`, () => {
      for (let i = 0; i < V.N; i += 3)
        for (let j = i + 45; j < V.N; j += 3)
          if (i + V.N - j >= 45)
            if (!V.crossings.some(([a, b]) => Math.abs(V.delta(i, a)) < 26 && Math.abs(V.delta(j, b)) < 26))
              assert.ok(Math.hypot(V.px[i] - V.px[j], V.pz[i] - V.pz[j]) > 10.5, `${i} and ${j}`);
      assert.equal(V.flyovers.length, V.crossings.length);
      for (const f of V.flyovers) {
        const h = V.surf(f.over, 0) - V.surf(f.under, 0);
        assert.ok(h > 3, `only ${h.toFixed(1)} m under the bridge`);
        for (let s = f.s0 - 6; s < f.s1 + 6; s++)
          assert.ok(Math.abs(V.samp(V.py, s + 1) - V.samp(V.py, s)) < 0.27, `ramp too steep at ${s}`);
        for (const z of V.zones)
          assert.ok(V.delta(z.s0, f.s1) > -2 || V.delta(f.s0, z.s1) > -2, 'bridge in a feed zone');
        const p = V.at(f.under);
        assert.ok(Math.abs(V.ground(p.x, p.z, f.under) - V.surf(f.under, 0)) < 0.05);
        assert.ok(V.ground(p.x, p.z, f.over) - V.ground(p.x, p.z, f.under) > 2.5); // same spot, two levels
        const q = new Rider(V, { rng: () => 0.9 });
        q.s = V.wrap(f.over - 3);
        q.dist = q.s;
        q.reset();
        q.grace = 0;
        q.v = 6;
        for (let i = 0; i < 1.2 / DT; i++) {
          q.step(DT, { pedal: true, steer: 1 }, DRY);
          if (V.deck(q.s) > 0.5 && !q.air) assert.ok(q.y > V.surf(q.s, 0) - 0.6, 'fell off the bridge');
        }
      }
      for (const z of V.zones)
        for (const f of V.features) if (f.type !== 'berms') assert.ok(f.s1 < z.s0 || f.s0 > z.s1, f.label);
      assert.equal(new Set(V.items.map((i) => i.zone)).size, c.finish && c.kind !== 'enduro' ? 0 : 2);
    });
    test(`${id}: every drop has a safe side and a costly one`, () => {
      for (const f of V.features.filter((q) => q.type === 'drop')) {
        const go = (side, v) => {
          const d = side * f.safe * (V.fast && side > 0 ? 1.95 : 1.4),
            r = on(f.s1 - 5, v, { d });
          let low = 100;
          const log = run(
            r,
            8,
            (q) => {
              low = Math.min(low, q.balance);
              const g = V.at(q.s + 2 + q.v * 0.4, d),
                e = Math.atan2(
                  Math.sin(Math.atan2(g.x - q.x, g.z - q.z) - q.yaw),
                  Math.cos(Math.atan2(g.x - q.x, g.z - q.z) - q.yaw),
                );
              return { steer: Math.max(-1, Math.min(1, e * 3)), pedal: q.v < v, brake: q.v > v + 0.5 };
            },
            DRY,
            (q) => V.delta(q.s, f.s1) > 9 || q.state === 'crash',
          );
          return { low, crash: has(log, 'crash') };
        };
        const safe = go(1, 6),
          sheer = go(-1, 6.5),
          slow = go(-1, 2.5);
        const m = `${f.label} ${JSON.stringify([safe, sheer, slow])}`;
        assert.ok(!safe.crash && safe.low > 85, m);
        assert.ok(!sheer.crash && sheer.low < safe.low - 8, m);
        assert.ok(slow.crash, m);
        for (const v of [1.5, 3.5]) assert.ok(!go(1, v).crash, `${m} ramp at ${v}`);
      }
    });
    test(`${id}: no dead ends, even tired, on slicks, in the wet`, () => {
      for (let s = 2; s < (V.run || V.L); s += 5) {
        const r = on(s, 0, { setup: { bike: 'full', front: 'slick', rear: 'slick', barF: 2.4, barR: 2.4 } });
        r.gear = 0;
        r.energy = 5;
        run(
          r,
          14, // they balance on the spot first, and only then push off with a foot
          (q) => ({ steer: autopilot(q, WET).steer, pedal: true }),
          WET,
          (q) => q.dist - s > 3.1 || q.crashes,
        );
        assert.ok(Math.abs(r.dist - s) > 3 || r.crashes, `stuck at ${s} m`);
      }
    });
    test(`${id}: both tech zones change a wheel`, () => {
      for (const z of V.zones) {
        const r = on(z.s0 - 12, 3);
        r.puncture();
        run(
          r,
          25,
          (q) => ({ ...autopilot(q, DRY), pedal: true, brake: false }),
          DRY,
          (q) => q.state === 'service',
        );
        assert.equal(r.state, 'service');
      }
    });
  }

test('the practice course is short, has every obstacle in the game and a tip for each', () => {
  const V = new Track(COURSES.practice),
    all = new Set(
      Object.values(COURSES)
        .flatMap((c) => c.features.map((f) => f.type))
        .filter((k) => !['glade', 'slab', 'boulders'].includes(k)),
    ); // trees and big boulders in the trail belong to the downhills
  assert.ok(V.L < 900, `${V.L} m`);
  for (const t of all)
    assert.ok(
      V.features.some((f) => f.type === t),
      'no ' + t,
    );
  assert.ok(
    V.features.some((f) => f.light) &&
      V.rocks.some((o) => o.sharp) &&
      V.flyovers.length === 1 &&
      V.rails.length &&
      V.chop.some((c) => c.brake) &&
      V.chop.some((c) => !c.brake),
  );
  const list = tipsOn(V),
    seen = new Set();
  for (let s = 0; s < V.L; s++) {
    const t = tipAt(list, s);
    if (t) seen.add(t.key);
  }
  assert.deepEqual(
    [...seen].sort(),
    Object.keys(TIPS)
      .filter((k) => k !== 'chute')
      .sort(),
  ); // chutes are only cut into downhills
  for (const k of ['drop', 'rocks', 'jump', 'double', 'steps']) {
    const f = list.find((t) => t.key === k);
    assert.equal(tipAt(list, f.s0 - 8).key, k, k + ' is announced too late');
  }
  for (const [k, tip] of Object.entries(TIPS))
    for (const gears of ['auto', 'manual'])
      for (const brakes of ['one', 'two']) {
        const t = tip({ gears, brakes });
        assert.ok(t.length < 190, k);
        if (brakes === 'two') assert.ok(!t.includes('[↓]'), k);
        if (gears === 'auto') assert.ok(!/\[[AZ]\]/.test(t), k);
      }
});
test('4-cross ends at the bottom, for the player and for rivals, and is close racing', () => {
  const V = new Track(COURSES.fourcross);
  assert.ok(V.run > 400 && V.run < 550 && V.py[0] - V.samp(V.py, V.run) > 30 && !V.zones.length);
  for (const f of V.features) assert.ok(f.s1 < V.run);
  assert.equal(V.goal(1), V.run);
  assert.equal(V.goal(999), 999 * V.L);
  assert.equal(T.goal(2), 2 * T.L);
  const r = new Rider(V, { s: GATE[0][0], d: GATE[0][1], laps: 1, rng: makeRng(1) }),
    log = run(
      r,
      120,
      (q) => autopilot(q, DRY, 0.95),
      DRY,
      (q) => q.finished,
    );
  assert.ok(has(log, 'finish') && !has(log, 'lap') && Math.abs(r.dist - V.run) < 1 && r.lapTimes.length === 1);
  let n = 0;
  for (let seed = 1; seed <= 12; seed++) {
    const g = makeRng(seed),
      all = GATE.map(([s, d], i) => new Rival(V, { s, d, skill: 1.12 - i * 0.06, punch: 1, name: 'r' + i, rng: g }));
    let t = 0;
    while (all.some((q) => q.finishTime == null) && t < 150) {
      t += DT;
      all.forEach((q) => q.step(DT, DRY, t, 1, all));
      rub(all, DT, t < 6);
    }
    assert.ok(t < 150);
    const l = all.map((q) => q.finishTime).sort((a, b) => a - b);
    if (seed < 4) console.log('   4-cross finish', l.map((q) => q.toFixed(1)).join(' '));
    if (l[1] - l[0] < 2.5) n++;
  }
  assert.ok(n >= 6, `${n} of 12 were close`);
});
test('suspension types trade pedalling against rough ground', () => {
  const S = (susp, bike = 'full') => makeSetup({ susp, bike }),
    f = S('flex'),
    h = S('horst'),
    v = S('vpp');
  assert.ok(f.kg < h.kg && h.kg < v.kg);
  assert.ok(f.power * f.sprint > h.power * h.sprint && v.power * v.sprint > h.power * h.sprint);
  assert.ok(v.rough < h.rough && h.rough < f.rough);
  assert.ok(h.brake < v.brake && v.brake < f.brake && v.pedal > h.pedal);
  assert.equal(S('flex', 'hardtail').kg, S('vpp', 'hardtail').kg);
  const r = at(0, 5, { setup: { susp: 'flex' } });
  const calm = r.rough;
  r.braking = true;
  assert.ok(r.rough > calm * 1.2);
});
test('every whole psi from 17 to 35 is its own setting', () => {
  const g = [];
  for (let p = 17; p <= 35; p++) g.push(makeSetup({ barF: p / 14.5038, barR: p / 14.5038 }));
  for (let i = 1; i < g.length; i++)
    assert.ok(g[i].roll < g[i - 1].roll && g[i].dry < g[i - 1].dry && g[i].puncture < g[i - 1].puncture);
});
test('puddles soak the brakes: they howl and barely bite, then clear', () => {
  const p = T.puddles.find((q) => Math.abs(T.samp(T.k, q.s)) < 0.01 && !T.inFeature('mud', q.s)),
    wet = at(p.s - 2, 8, { d: p.d }),
    log = run(wet, 0.5, {}, WET);
  assert.ok(has(log, 'splash'));
  assert.ok(wet.brakeWet > 0.9);
  assert.ok(!has(run(at(p.s - 2, 8, { d: p.d }), 0.5, {}, DRY), 'splash'));
  const stop = (w) => {
      const r = at(20, 9);
      r.brakeWet = w;
      let quiet = null,
        t = 0;
      while (r.v > 0.5 && t < 6) {
        r.step(DT, { brake: true }, WET);
        t += DT;
        if (quiet === null && r.squeal < 0.05) quiet = t;
      }
      return { t, quiet, m: r.dist - 20 };
    },
    a = stop(1),
    b = stop(0);
  console.log(
    '   braking from 9 m/s: soaked',
    a.m.toFixed(1),
    'm, howls',
    a.quiet.toFixed(2),
    's; clear',
    b.m.toFixed(1),
    'm',
  );
  assert.ok(a.m > b.m + 1.5);
  assert.ok(a.quiet > 0.4 && a.quiet < 2.5);
  assert.ok(b.quiet < 0.1);
});

test('slow corners use the bars, fast corners use the lean', () => {
  const go = (v) => {
      const r = at(8, v);
      run(r, 0.7, { steer: 0.8 });
      return { lean: r.lean * 57.3, bars: Math.atan((1.4 * r.w) / r.v) * 57.3 };
    },
    slow = go(1.8),
    fast = go(9);
  assert.ok(slow.lean < 12 && slow.bars > 20);
  assert.ok(fast.lean > 30 && fast.bars < 12);
});
test('in mud each tyre fails at its own end: slick rear spins and slides, slick front pushes wide', () => {
  const f = feat('mud'),
    go = (setup) => {
      const n = { spin: 0, front: 0, rear: 0, all: 0 };
      for (let k = 0; k < 12; k++) {
        const r = at(f.s0 - 6, 5, { setup, d: (k - 6) * 0.08, rng: makeRng(k) });
        run(
          r,
          12,
          (q) => {
            n.all++;
            if (q.spinning) n.spin++;
            if (q.sliding) n[q.sliding]++;
            return {
              ...autopilot(q, WET),
              pedal: true,
              brake: false,
              steer: autopilot(q, WET).steer + Math.sin(q.time * 3 + k) * 0.35,
            };
          },
          WET,
          (q) => q.state !== 'ride' || T.delta(q.s, f.s1) > 3,
        );
      }
      for (const x of ['spin', 'front', 'rear']) n[x] = Math.round((n[x] / n.all) * 1000); // for every thousand steps ridden: a fall ends a run early
      return n;
    };
  const base = go({}),
    rear = go({ rear: 'slick' }),
    front = go({ front: 'slick' }),
    grippy = go({ rear: 'knobby' });
  console.log('   mud, steps of', 'default', base, 'slick rear', rear, 'slick front', front);
  assert.ok(rear.spin > base.spin * 2 + 50);
  assert.ok(rear.rear > base.rear);
  assert.ok(front.front > base.front + 50);
  assert.ok(grippy.spin <= base.spin);
});

test('venue courses keep the real outline', () => {
  for (const id of Object.keys(LINES))
    if (COURSES[id].real) {
      const V = new Track(COURSES[id]),
        P = LINES[id].split(' ').map((p) => p.split(',').map(Number));
      assert.ok(COURSES[id].real);
      const off = P.slice(0, Math.floor(COURSES[id].finish || P.length)).map(([x, z]) =>
          V.px.reduce((m, X, i) => Math.min(m, Math.hypot(X - x, V.pz[i] - z)), 99),
        ),
        most = Math.max(...off),
        mean = off.reduce((a, b) => a + b) / off.length;
      assert.ok(V.fast ? most < 9 && mean < 2 : most < 1.2, `${id} ${most} ${mean}`);
    } // downhills have their tightest turns opened up a little
});
test('rivals: a hard hit takes both down, a slow one is a shoulder scrap', () => {
  const meet = (v, rv, ds, dd, o = {}) => {
    const m = at(20, v),
      p = T.at(20 + ds, dd),
      r = new Rival(T, { s: 20 + ds, d: dd, skill: 1, name: 'x', rng: () => 0.9 });
    r.v = rv;
    Object.assign(m, o);
    let log = [];
    for (let i = 0; i < 1.2 / DT; i++) {
      m.step(DT, { pedal: true, steer: o.steer ?? 0 }, DRY);
      r.step(DT, DRY, 9, 9, [r]);
      contact(m, r, DT);
      log.push(...m.events.splice(0));
    }
    return { m, r, log };
  };
  const hard = meet(10, 3, 2.2, 0);
  assert.ok(has(hard.log, 'crash') && hard.r.state === 'crash');
  assert.match(hard.log.find((e) => e.type === 'crash').why, /tangled/);
  const soft = meet(5, 5, 0.1, 0.4, { steer: 0.25 });
  assert.ok(!has(soft.log, 'crash') && soft.r.state === 'ride');
  assert.ok(has(soft.log, 'shoulder'));
  assert.ok(Math.abs(soft.r.d - soft.m.d) > 0.3); // never ride through each other
  const fast = meet(10, 10, 0.1, 0.4);
  assert.ok(!has(fast.log, 'crash')); // same speed side by side is still only shoulders
});
test('collisions: glancing off a tree or the netting is survivable, square on is not, and a shunt only drops the rider behind', () => {
  const hit = (deg, v, fence) => {
    const m = at(20, v, { d: fence ? T.width(20) - 0.5 : 0 }),
      th = T.at(20).th;
    m.yaw = th;
    if (fence) T.fences = [{ q: 1, s0: 10, s1: 60 }];
    else {
      const a = (deg * Math.PI) / 180,
        gap = 1.2,
        p = {
          x: m.x + Math.sin(th) * gap + Math.cos(th) * 0.55 * Math.sin(a),
          z: m.z + Math.cos(th) * gap - Math.sin(th) * 0.55 * Math.sin(a),
        };
      var old = T.treeHit;
      T.treeHit = (x, z) => (Math.hypot(p.x - x, p.z - z) < 0.55 ? { ...p, rad: 0.55 } : null);
      var among = T.among;
      T.among = () => true;
    }
    if (fence) m.yaw += (deg * Math.PI) / 180;
    let low = 100,
      far = 0;
    const log = [];
    for (let t = 0; t < 1.6 && m.state === 'ride'; t += DT) {
      m.step(DT, fence ? {} : { steer: 0 }, DRY);
      low = Math.min(low, m.balance);
      far = Math.max(far, m.d - T.width(m.s));
      log.push(...m.events.splice(0));
    }
    if (fence) T.fences = null;
    else {
      T.treeHit = old;
      T.among = among;
    }
    return { fell: m.state === 'crash', low, far, v: m.v, clip: has(log, 'clip') };
  };
  const square = hit(0, 7),
    brush = hit(72, 7),
    creep = hit(0, 2),
    net = hit(20, 7, true),
    dive = hit(75, 9, true);
  console.log('   collisions', JSON.stringify({ square, brush, creep, net, dive }));
  assert.ok(square.fell);
  assert.ok(!brush.fell && brush.clip && brush.v > 4 && brush.low < 97);
  assert.ok(!creep.fell);
  assert.ok(!net.fell && net.clip && net.far < 1.45);
  assert.ok(dive.fell && dive.far < 1.6);
  const m = at(20, 8, { d: 0 }),
    r = new Rival(T, { s: 22.6, d: 0, skill: 1, name: 'x', rng: () => 0.9 });
  r.v = 4.4;
  let pushed = 0,
    fall = 0;
  for (let t = 0; t < 1.2 && m.state === 'ride'; t += DT) {
    fall += m.hook ? DT : 0;
    m.step(DT, {}, DRY);
    r.home = r.lane = 0;
    if (!m.nose?.on) r.v = 4.2;
    r.step(DT, DRY, 9, 9, [r]);
    contact(m, r, DT);
    pushed = Math.max(pushed, r.v);
  }
  assert.equal(m.state, 'crash');
  assert.ok(fall > 0.2, 'not on the ground the instant they touch');
  assert.equal(r.state, 'ride');
  assert.ok(pushed > 4.4, 'shunted forward');
});
test('after a fall the rider runs back to the bike, further takes longer, and pushes it back to the trail at a run', () => {
  const go = (apart, d) => {
    const r = at(20, 5, { d });
    r.crash('test');
    let t = 0,
      fast = 0;
    while (r.state === 'crash' && t < 20) {
      r.step(DT, {}, DRY);
      if (r.stage === 'rise') r.apart = apart;
      if (r.stage === 'run') fast = Math.max(fast, r.v);
      t += DT;
    }
    assert.equal(r.state, 'ride');
    return { t, fast };
  };
  const near = go(0, 0),
    far = go(4, 0),
    off = go(0, T.width(20) + 4);
  console.log(
    '   up again after',
    near.t.toFixed(1),
    's, thrown 4 m',
    far.t.toFixed(1),
    's, off the trail',
    off.t.toFixed(1),
    's at',
    off.fast.toFixed(1),
    'm/s',
  );
  assert.ok(far.t - near.t > 0.5 && far.t < 6.5);
  assert.ok(off.fast > 3 && off.fast < 5, 'a run, not a sprint');
  for (const m of [1, 3, 6]) assert.ok(m / fallTime({ stage: 'fetch', apart: m }) <= JOG.back);
});
test('wheels: bikes never ride through each other, a light touch wobbles, a harder one drops the rider behind first', () => {
  const go = (v, rv, dd, o = {}) => {
    const m = at(20, v, { d: 0 }),
      q = new Rival(T, { s: 20 + (o.ds ?? 2.6), d: dd, skill: 1, name: 'x', rng: () => 0.9 });
    let low = 100,
      rlow = 100,
      near = 9;
    const log = [],
      me = o.mirror ? q : m;
    if (o.mirror) {
      q.s = T.wrap(20 - 2.6);
      q.dist = q.s;
      q.d = dd;
    }
    m.yaw += o.yaw || 0;
    for (let i = 0; i < (o.sec || 0.8) / DT; i++) {
      if (!i || (!q.nose?.on && !m.nose?.on && !log.length)) q.v = rv(i * DT);
      m.step(DT, { pedal: false }, DRY);
      if (o.hold) m.v = o.hold;
      q.home = q.lane = dd;
      q.step(DT, DRY, 9, 9, [q]);
      contact(m, q, DT);
      if (m.state === 'ride' && q.state === 'ride') {
        low = Math.min(low, m.balance);
        rlow = Math.min(rlow, q.balance);
        if (Math.abs(q.d - m.d) < 0.06) near = Math.min(near, Math.abs(T.delta(q.s, m.s)));
      }
      log.push(...m.events.splice(0));
      if (m.state === 'crash' && m.stateT > 0.4) break; // the other one takes a moment to go over too
    }
    return { log, low, rlow, near, fell: has(log, 'crash'), r: q.state };
  };
  const light = go(5.4, () => 4.6, 0),
    firm = go(7.2, () => 4.6, 0),
    hard = go(9.5, () => 4.6, 0),
    hit = go(4, () => 6.4, 0, { mirror: true, hold: 4 }),
    clear = go(7, () => 5, 0.5),
    sweep = go(5, () => 5, 0.3, { ds: 1.9, yaw: 0.12, sec: 1.4 });
  console.log(
    '   wheels',
    JSON.stringify(
      Object.fromEntries(
        Object.entries({ light, firm, hard, hit, clear, sweep }).map(([k, v]) => [
          k,
          [v.low | 0, v.rlow | 0, +v.near.toFixed(2), v.fell, v.r, v.log.filter((e) => e.type === 'wheel').length],
        ]),
      ),
    ),
  );
  assert.ok(has(light.log, 'wheel') && !light.fell && light.low < 97);
  assert.ok(firm.low < light.low && firm.low < firm.rlow && firm.rlow < 97);
  assert.ok(hard.fell && hard.r === 'crash');
  assert.ok(has(hit.log, 'wheel') && hit.low < 97, 'a rival can unsettle me');
  assert.ok(!has(clear.log, 'wheel'));
  assert.ok(sweep.log.some((e) => e.type === 'wheel' && e.side) && sweep.low < sweep.rlow);
  for (const u of [light, firm, hit]) assert.ok(u.near > 2, `bikes overlap: ${u.near}`);
});
test('ruts: the bike drops in, a nudge does not get it out, a slow firm turn does, and fighting it fast costs balance', () => {
  const f = T.features.filter((q) => q.type === 'ruts').sort((a, b) => b.s1 - b.s0 - (a.s1 - a.s0))[0],
    s0 = f.s0 + 2,
    deep = T.surf(s0, (T.rutLines(s0)[0] + T.rutLines(s0)[1]) / 2, false) - T.surf(s0, T.rutLines(s0)[0]);
  assert.ok(deep > 0.12, `depth ${deep}`);
  const go = (v, steer, sec) => {
    const m = at(s0, v, { d: T.rutLines(s0)[0] });
    m.yaw = T.at(s0).th;
    let out = 0,
      low = 100;
    for (let t = 0; t < sec; t += DT) {
      m.v = v;
      m.step(DT, { steer }, DRY);
      if (m.state !== 'ride') return { out, low: 0, fell: true };
      low = Math.min(low, m.balance);
      if (!out && Math.abs(m.d - T.rutLines(m.s)[0]) > 0.3) out = t;
    }
    return { out: +out.toFixed(2), low: Math.round(low), fell: false };
  };
  const still = go(6, 0, 1),
    nudge = go(7, -0.3, 1),
    slow = go(3, -1, 1.6),
    fast = go(9, -0.7, 1.1);
  console.log('   ruts', deep.toFixed(2) + ' m', JSON.stringify({ still, nudge, slow, fast }));
  assert.ok(!still.out && still.low > 85);
  assert.ok(!nudge.out && !nudge.fell && nudge.low <= still.low);
  assert.ok(slow.out && !slow.fell && slow.low > 40);
  assert.ok(!fast.out && fast.low < nudge.low - 8);
});
test('geometry: the bike matches the size S4 / Large race numbers it is built from', () => {
  const near = (a, b, e) => assert.ok(Math.abs(a - b) < e, `${a} vs ${b}`);
  near((FRAME.a + FRAME.b) / GEO.scale, 1.21, 0.001);
  near(makeSetup({}).travF / GEO.scale, 0.12, 1e-9);
  near(makeSetup({}).travR / GEO.scale, 0.12, 1e-9);
  const t = Math.tan((GEO.head * Math.PI) / 180),
    top = GEO.wheel - GEO.drop + GEO.stack,
    atAxle = GEO.reach + (top - GEO.wheel) / t;
  near(atAxle + GEO.offset / Math.sin((GEO.head * Math.PI) / 180), GEO.front, 0.003); // stack, reach, head angle and fork offset lead to the same front axle
  near(GEO.wheel / t - GEO.offset / Math.sin((GEO.head * Math.PI) / 180), 0.1171, 0.002); // trail
});
test('geometry: the downhill bike has the Demo 11 S4 numbers, drawn and ridden', () => {
  const near = (a, b, e) => assert.ok(Math.abs(a - b) < e, `${a} vs ${b}`),
    b = BUILDS.dh,
    t = Math.tan((b.head * Math.PI) / 180);
  assert.deepEqual(
    [b.head, b.seat, b.reach, b.stack, b.rear, b.drop, b.offset],
    [62.5, 78, 0.475, 0.64, 0.445, 0.02, 0.052],
  );
  near(b.front, 0.857, 0.002);
  near(b.front + b.rear, 1.302, 0.002);
  near((GEO.wheel + 0.005) / t - b.offset / Math.sin((b.head * Math.PI) / 180), 0.137, 0.002); // front centre, wheelbase and trail follow
  const V = new Track(COURSES.timber),
    r = new Rider(V, { setup: { bike: 'dh' } }),
    q = new Rival(V, { s: 0, d: 0, skill: 1 });
  for (const o of [r, q]) near((o.frame.a + o.frame.b) / GEO.scale, 1.302, 0.002);
});
test('glades: wide, steep, with a clear gap between trees that are solid', () => {
  for (const id of ['timber', 'cliffs', 'fortwilliam', 'leogang', 'msa', 'schladming', 'vallnord', 'snowshoe']) {
    const V = new Track(COURSES[id]),
      gl = V.features.filter((f) => f.type === 'glade');
    assert.ok(gl.length, id);
    for (const f of gl) {
      const mid = (f.s0 + f.s1) / 2,
        fall = (V.samp(V.py, f.s0) - V.samp(V.py, f.s1)) / (f.s1 - f.s0),
        n = V.trunks.filter((o) => o.s > f.s0 && o.s < f.s1).length;
      console.log(`   glade ${id} ${Math.round(f.s1 - f.s0)} m, ${Math.round(fall * 100)} %, ${n} trees`);
      assert.ok(V.width(mid) > 3.9 && n >= 4, `${id} ${V.width(mid)} ${n}`);
      assert.ok(fall > (COURSES[id].real ? 0.08 : 0.25), `${id} ${fall}`);
    }
    for (const o of V.trunks) assert.ok(Math.abs(o.d - V.line(o.s)) > 1.2);
    const o = V.trunks.find(
        (q) => V.airy(q.s) === 0 && !V.features.some((f) => f.type === 'steps' && q.s > f.s0 - 9 && q.s < f.s1 + 3),
      ),
      r = new Rider(V, { s: o.s - 4, d: o.d, setup: { bike: 'dh' }, rng: () => 0.5 });
    r.yaw = Math.atan2(o.x - r.x, o.z - r.z);
    r.v = 10; // the pads forgive a slower knock
    let hit = false;
    for (let k = 0; k < 240 && !hit; k++) {
      r.step(DT, {}, { wet: 0, heat: 1, grip: 1, vis: 1 });
      hit = r.events.splice(0).some((e) => e.type === 'crash');
    }
    assert.ok(hit, id + ' rode through a tree');
  }
});
test('corners: braking bumps before the turns, ruts worn into some of them, and following a rut round is safe', () => {
  let bumps = 0,
    ruts = 0;
  for (const [id, c] of Object.entries(COURSES)) {
    const V = new Track(c),
      b = V.chop.filter((q) => q.brake);
    if (c.kind === 'four') {
      assert.ok(!b.length && !V.bendRuts.length);
      continue;
    }
    console.log(`   corners ${id}: ${b.length} braking bumps, ${V.bendRuts.length} rutted`);
    bumps += b.length;
    ruts += V.bendRuts.length;
    for (const q of b) {
      let most = 0;
      for (let s = q.s1; s < q.s1 + 8; s++) most = Math.max(most, Math.abs(V.samp(V.k, s)));
      assert.ok(most > (c.kind === 'down' ? 0.025 : 0.05), id + ' bumps lead to no turn');
    }
    for (const o of V.bendRuts) {
      const r = new Rider(V, {
        s: o.s0 - 6,
        d: V.rutLines(o.s0)[o.q > 0 ? 1 : 0],
        setup: { bike: c.kind === 'down' ? 'dh' : 'full' },
        rng: () => 0.5,
      });
      r.v = 5;
      let low = 100,
        inside = 0;
      for (let k = 0; k < 900 && V.delta(o.s1, r.s) > 0 && r.state === 'ride'; k++) {
        const g = V.at(r.s + 2.5, V.rutLines(r.s + 2.5)[o.q > 0 ? 1 : 0]),
          e = Math.atan2(g.x - r.x, g.z - r.z) - r.yaw;
        r.step(
          DT,
          {
            steer: Math.max(-1, Math.min(1, Math.atan2(Math.sin(e), Math.cos(e)) * 3)),
            pedal: r.v < 5,
            brake: r.v > 5.5,
          },
          { wet: 0, heat: 1, grip: 1, vis: 1 },
        );
        low = Math.min(low, r.balance);
        if (r.rut) inside++;
      }
      assert.ok(r.state === 'ride' && low > 45 && inside > 10, `${id} ${o.s0} ${r.state} ${low} ${inside}`);
    }
  }
  assert.ok(bumps > 38 && ruts > 7, `${bumps} ${ruts}`);
});
test('each kind of racing has its own invented start list, and people keep their names', () => {
  const g = lineup([{ name: 'Ann' }, { name: 'Bo' }]),
    d = named(g, 'down'),
    x = named(d, 'xco');
  assert.deepEqual(
    d.slice(0, 2).map((q) => q.name),
    ['Ann', 'Bo'],
  );
  assert.equal(d[2].name, 'Goldwater');
  assert.equal(fullName('Goldwater'), 'Jaxon Goldwater');
  assert.equal(fullName('Ann'), 'Ann');
  const all = Object.values(NAMES).flat();
  assert.equal(all.length, 32);
  assert.equal(new Set(all.map((n) => n.split(' ')[1])).size, 32);
  assert.equal(new Set(d.map((q) => q.name)).size, 8);
  assert.deepEqual(x, g);
});
test('woods: turns, gaps and loamy steps among the trees, and gaps clear at riding speed', () => {
  for (const id of ['timber', 'cliffs']) {
    const V = new Track(COURSES[id]),
      gl = V.features.filter((f) => f.type === 'glade'),
      inside = (q) => gl.some((g) => q.s0 > g.s0 && q.s0 < g.s1);
    assert.ok(V.features.some((f) => f.gap && inside(f)) && V.features.some((f) => f.loam && inside(f)), id);
    let turns = 0;
    for (const g of gl) for (let s = g.s0; s < g.s1; s += 2) if (Math.abs(V.samp(V.k, s)) > 0.035) turns++;
    assert.ok(turns > 8, `${id} ${turns}`);
  }
  let n = 0;
  for (const [id, c] of Object.entries(COURSES))
    if (c.kind === 'down') {
      const V = new Track(c);
      for (const f of V.features.filter((q) => q.gap && !q.deep)) {
        n++;
        const r = new Rider(V, { s: f.s0 - 6, setup: { bike: 'dh' }, rng: () => 0.5 });
        r.v = 9;
        let first = null;
        for (let k = 0; k < 600 && first == null && r.state === 'ride'; k++) {
          r.step(DT, { ...autopilot(r, DRY, 0.92), brake: false }, { wet: 0, heat: 1, grip: 1, vis: 1 });
          for (const e of r.events.splice(0))
            if (e.type === 'land' && V.delta(r.s, f.s0) > f.up - 1) first = V.delta(r.s, f.s0);
        }
        assert.ok(first > f.up + f.top - 0.6, `${id} ${first} ${f.up + f.top}`);
      }
    }
  assert.ok(n >= 5);
});
test('rocks: arms and legs soak them up, nobody is shot into the air, and too much throws the rider', () => {
  const V = new Track(COURSES.loam),
    rocks = [...new Set([...V.rockB.values()].flat())].filter((o) => o.h > 0.12 && Math.abs(o.d) < 1.5).slice(0, 24);
  const go = (v, inp, o = {}) => {
    const all = { top: 0, falls: 0, hang: 0, fwd: 0, bent: 0 };
    for (const k of rocks) {
      const p = V.nearest(k.x, k.z),
        q = new Rider(V, { s: V.wrap(p.s - 6), d: p.d, rng: () => 0.99 });
      Object.assign(q, o);
      q.yaw = Math.atan2(k.x - q.x, k.z - q.z);
      let hang = 0;
      for (let i = 0; i < 1.8 / DT && q.state === 'ride'; i++) {
        const near = V.delta(k.s, q.s);
        if (near > 1.5) q.v = v;
        q.step(DT, near < 3 ? inp : {}, DRY);
        all.top = Math.max(
          all.top,
          Math.min(
            ...[-0.4, 0, 0.4].map((a) => q.y - V.ground(q.x + Math.sin(q.yaw) * a, q.z + Math.cos(q.yaw) * a, q.s)),
          ),
        );
        if (q.body) all.fwd = Math.max(all.fwd, q.body.z);
        all.bent = Math.max(all.bent, q.limbF, q.limbR);
        for (const e of q.events.splice(0)) if (e.type === 'hang') hang = 1;
      }
      all.hang += hang;
      if (q.state === 'crash') all.falls++;
    }
    return all;
  };
  const slow = go(5, {}),
    ready = go(9, {}),
    fast = go(12, {}),
    tired = go(9, { pedal: true }, { stamina: 1, tired: true }),
    brake = go(9, { brake: true });
  console.log(
    '   rocks:',
    JSON.stringify({ slow, ready, fast, tired, brake }, (k, v) => (typeof v === 'number' ? +v.toFixed(2) : v)),
  );
  assert.ok(Math.max(slow.top, ready.top, fast.top) < 0.45);
  assert.ok(ready.bent > 0.03);
  assert.equal(slow.falls, 0);
  assert.ok(ready.falls < rocks.length / 3);
  assert.ok(fast.falls > ready.falls && tired.falls > ready.falls);
  assert.ok(brake.fwd > ready.fwd);
  assert.ok(fast.hang > 0);
});
test('the rider is thrown forward by the brakes and sits back on a steep descent, and that moves the grip', () => {
  const a = at(20, 8);
  run(a, 0.6, {});
  const b = at(20, 8);
  run(b, 0.6, { brake: true });
  assert.ok(b.body.z > a.body.z + 0.02, `${a.body.z} ${b.body.z}`);
  assert.ok(b.ends[0].n > a.ends[0].n);
});
test('a dropped bike tumbles on its own, stays above ground and near the rider, and comes to rest lying down', () => {
  const shape = {
    front: new THREE.Vector3(0, 0.38, 0.66),
    rear: new THREE.Vector3(0, 0.38, -0.52),
    bars: new THREE.Vector3(0, 1, 0.47),
    saddle: new THREE.Vector3(0, 0.9, -0.3),
    crank: new THREE.Vector3(0, 0.33, -0.08),
  };
  let n = 0,
    up = 0,
    moving = 0;
  for (const id of ['loam', 'timber']) {
    const V = new Track(COURSES[id]);
    for (let s = 40; s < V.L * 0.4; s += V.L / 20)
      for (const flip of [false, true])
        for (const v of [2, 7, 11]) {
          const r = new Rider(V, { s, rng: () => 0.5 }),
            root = new THREE.Group(),
            g = new THREE.Group();
          r.v = v;
          r.crash('x', flip);
          root.scale.setScalar(GEO.scale);
          root.add(g);
          root.position.set(r.x, r.y, r.z);
          root.rotation.order = 'YXZ';
          root.rotation.set(-Math.atan(r._slope(Math.sin(r.yaw), Math.cos(r.yaw))), r.yaw, 0);
          const L = new LooseBike(g, r, GEO.scale, shape, 0.38);
          for (let i = 0; i < 123; i++) {
            r.step(DT, {}, DRY);
            r.step(DT, {}, DRY);
            L.step(1 / 60, r);
            assert.ok(L.pos.y > V.ground(L.pos.x, L.pos.z, r.s) - 0.1, `${id} ${s} underground`);
          }
          n++;
          assert.ok(Math.hypot(L.pos.x - r.x, L.pos.z - r.z) < 2.6);
          if (Math.abs(new THREE.Vector3(1, 0, 0).applyQuaternion(L.turn).y) < 0.6) up++;
          if (L.vel.length() > 0.5) moving++;
        }
  }
  console.log(`   loose bikes: ${n} crashes, ${up} not lying down, ${moving} still sliding`);
  assert.ok(up < n * 0.16 && moving < n * 0.15);
});
test('boulders: tall and steep, rolled slowly or gone round, and the maze has a clear way through solid rock', () => {
  let slabs = 0,
    mazes = 0;
  for (const [id, c] of Object.entries(COURSES))
    if (c.features.some((f) => ['slab', 'boulders'].includes(f.type))) {
      const V = new Track(c);
      assert.equal(c.kind, 'down', id);
      for (const f of V.features.filter((q) => q.type === 'slab')) {
        slabs++;
        let steep = 0;
        for (let s = f.crest; s < f.s1; s += 0.1)
          steep = Math.max(steep, (V.surf(s, -0.5) - V.surf(s + 0.1, -0.5)) / 0.1);
        assert.ok(steep > 0.9, `${id} steep ${steep}`);
        assert.ok(V.surf(f.crest, 0) - V.surf(f.crest, 1.4) > 1.8);
        assert.ok(V.width(f.crest) > 2.6, id);
        for (const [d, v] of [
          [-0.3, 3.5],
          [-0.3, 5.5],
          [-0.3, 7.5],
          [1.8, 6],
        ]) {
          const r = new Rider(V, { s: f.s0 - 6, d });
          r.v = v;
          let most = 0;
          const log = [];
          for (let i = 0; i < 12 / DT && V.delta(r.s, f.s1) < 9; i++) {
            const p = V.at(r.s + 4, d),
              e = Math.atan2(p.x - r.x, p.z - r.z) - r.yaw,
              a = Math.atan2(Math.sin(e), Math.cos(e));
            r.step(DT, { steer: Math.max(-1, Math.min(1, a * 3)), pedal: r.v < v - 0.2, brake: r.v > v + 0.3 }, DRY);
            most = Math.max(most, r.y - V.ground(r.x, r.z, r.s));
            log.push(...r.events.splice(0));
            if (r.state !== 'ride') break;
          }
          console.log(
            `   boulder ${id} side ${d} at ${v}: ${r.state} ${r.why || ''} balance ${Math.round(r.balance)} height ${most.toFixed(2)}`,
          );
          assert.equal(r.state, 'ride', `${id} ${d} ${v}`);
        }
      }
      for (const f of V.features.filter((q) => q.type === 'boulders')) {
        mazes++;
        const o = V.bigs.filter((b) => b.s > f.s0 && b.s < f.s1);
        assert.ok(o.length >= 3, id);
        for (let s = f.s0; s < f.s1; s += 0.25) {
          const p = V.at(s, V.line(s));
          assert.ok(!V.treeHit(p.x, p.z), `${id} blocked at ${s}`);
        }
        const b = o[0],
          r = new Rider(V, { s: b.s - 7, d: b.d });
        r.grace = 0;
        r.v = 8;
        run(r, 1.6, { pedal: true }, DRY, (q) => q.state === 'crash');
        console.log(`   maze ${id} ${o.length} rocks, into one: ${r.state}`);
        assert.equal(r.state, 'crash', id);
      }
    }
  assert.ok(slabs >= 6 && mazes >= 6, `${slabs} ${mazes}`);
});
test('hard line: two huge gaps that need speed, a five metre cliff, and coming up short costs balance, not the run', () => {
  const V = new Track(COURSES.hardline),
    big = V.features.filter((f) => f.wide);
  assert.equal(big.length, 2);
  assert.ok(big[1].deep >= 8 && big[1].wide >= 16);
  assert.ok(V.features.some((f) => f.type === 'drop' && f.h >= 5) && !COURSES.highline);
  for (const f of big.filter((q) => !q.deep))
    for (const [v, clears] of [
      [12, true],
      [7.5, false],
    ]) {
      const r = new Rider(V, { s: f.s0 - 4, d: 0, setup: makeSetup(bikeFor('down', {})) });
      r.v = v;
      let far = 0;
      for (let i = 0; i < 6 / DT && V.delta(r.s, f.s0) < f.up + f.top + 25; i++) {
        const k = autopilot(r, DRY);
        r.step(DT, { steer: k.steer, pedal: r.v < v, brake: false }, DRY);
        for (const e of r.events.splice(0))
          if (e.type === 'land' && e.air > 0.3 && !far && V.delta(r.s, f.s0) > f.up + 1)
            far = V.delta(r.s, f.s0) - f.up;
        if (r.state !== 'ride') break;
      }
      console.log(
        `   ${f.label} at ${v}: lands ${far.toFixed(1)} of ${f.wide} m, ${r.state}, balance ${Math.round(r.balance)}`,
      );
      assert.equal(r.state, 'ride');
      assert.equal(far > f.wide, clears);
    }
});
test('the canyon: flat out clears it, too slow falls in and ends the run, and the ledge on the left crosses at a crawl', () => {
  const V = new Track(COURSES.hardline),
    f = V.canyon,
    setup = () => makeSetup(bikeFor('down', {}));
  const go = (v, d) => {
    const r = new Rider(V, { s: f.s0 - 9, d, setup: setup(), laps: 1 }),
      log = [];
    r.v = v;
    r.vy = -v * 0.36;
    for (let i = 0; i < 30 / DT && !r.evac && V.delta(r.s, f.s0) < f.up + f.top + 45; i++) {
      const p = V.at(r.s + 4, d),
        e = Math.atan2(p.x - r.x, p.z - r.z) - r.yaw;
      r.step(
        DT,
        {
          steer: clamp(Math.atan2(Math.sin(e), Math.cos(e)) * (d ? 4 : 1), -1, 1),
          pedal: r.v < v,
          brake: (d || v < 8) && r.v > v + 0.3,
        },
        DRY,
      );
      log.push(...r.events.splice(0));
    }
    return { r, log };
  };
  for (const v of [10.5, 12, 14, 16, 17.5, 19, 20.5, 21.5]) {
    const { r } = go(v, 0);
    assert.ok(r.state === 'ride' && !r.evac, `clears at ${v}`);
  }
  for (const v of [3, 5, 7]) {
    const { r, log } = go(v, 0);
    console.log(`   canyon at ${v}: ${r.state} ${r.gPeak.toFixed(1)} g`);
    assert.ok(r.evac && log.filter((e) => e.type === 'evac').length === 1, `falls in at ${v}`);
    assert.ok(r.y < V.brink(r.s) - 2 || V.over(r.s) > 0.8);
  }
  for (const v of [3, 5, 7]) {
    const { r } = go(v, f.safe * (V.width(f.s0 + f.up) - CANYON.ledge / 2));
    assert.ok(r.state === 'ride' && !r.evac && V.delta(r.s, f.s0) > f.up + f.top, `ledge at ${v}`);
  }
  for (const t of V.trees)
    assert.ok(
      V.over(V.nearest(t.x, t.z).s) == null || Math.abs(V.nearest(t.x, t.z).d) > 40,
      'no tree stands over the canyon',
    );
  const slow = new Rider(V, { s: f.s0 - 8, d: 0 });
  slow.v = 6;
  assert.equal(slow.tooSlow(), f);
  slow.v = 14;
  assert.equal(slow.tooSlow(), null);
});
test('steep rock gardens on every course but 4-cross, with a clear way down, and narrow parts everywhere', () => {
  for (const [id, c] of Object.entries(COURSES)) {
    const V = new Track(c);
    assert.equal(V.pitch.length > 0, c.kind !== 'four', id);
    assert.ok(
      V.features.some((f) => f.type === 'narrow'),
      id,
    );
    for (const f of V.pitch) {
      for (let s = f.s0 - 14; s < f.s0; s++)
        assert.ok(
          V.samp(V.py, s + 1) <= V.samp(V.py, s) + 0.02 && V.deck(s) < 0.1,
          `${id}: a hump hides the rocks at ${s}`,
        );
      const fall = (V.surf(f.s0, 0) - V.surf(f.s1, 0)) / (f.s1 - f.s0);
      assert.ok(fall > (c.kind === 'down' ? 0.38 : 0.22), `${id} ${fall}`);
      const own = V.rocks.filter((o) => V.delta(o.s, f.s0) >= -0.5 && V.delta(o.s, f.s1) < 1);
      assert.ok(own.length > (c.kind === 'enduro' ? 9 : 15), `${id} ${own.length}`);
      for (const o of own) assert.ok(Math.abs(o.d - V.line(o.s)) - o.r > 0.15, id);
    }
    for (const f of V.features.filter((q) => q.type === 'narrow')) {
      const m = (f.s0 + f.s1) / 2;
      assert.ok(V.width(m) < (f.open || c.kind === 'down' ? 2.05 : 1.05), `${id} ${V.width(m)}`);
      for (let s = f.s0; s < f.s1; s += 0.3)
        for (const d of [0, V.width(s) * 0.9, -V.width(s) * 0.9]) {
          const p = V.at(s, d);
          assert.ok(!V.treeHit(p.x, p.z), `${id} blocked at ${s} ${d}`);
        }
    }
  }
});
test('downhill tyres seldom puncture, and a flat can be ridden: slowly yes, flat out no', () => {
  const V = new Track(COURSES.blackrun),
    setup = makeSetup(bikeFor('down', {})),
    race = makeSetup({});
  console.log('   punctures against a cross-country bike', (setup.puncture / race.puncture).toFixed(2));
  assert.ok(setup.puncture < race.puncture * 0.25);
  const go = (pace, flat, when = 480) => {
    const r = new Rider(V, { s: 2, laps: 1, rng: makeRng(1), setup });
    for (let i = 0; i < 300 / DT && !r.finished; i++) {
      if (flat && i === when) {
        r.puncture(flat);
        assert.equal(r.state, 'ride');
      }
      const a = autopilot(r, DRY, pace);
      if (r.limp && r.v < 1) a.pedal = true;
      r.step(DT, a, DRY);
      r.events.length = 0;
    }
    assert.ok(r.finished);
    return r;
  };
  const good = go(0.9),
    wild = go(0.9, 'front'),
    calm = go(0.5, 'front'),
    falls = [700, 900].reduce((n, when) => n + go(0.9, 'front', when).crashes, wild.crashes); // where exactly they fall is chance
  console.log(
    '   run',
    good.time.toFixed(0),
    's, on a flat: flat out',
    wild.time.toFixed(0),
    's with',
    wild.crashes,
    'falls, gently',
    calm.time.toFixed(0),
    's with',
    calm.crashes,
  );
  assert.ok(falls >= 4 && calm.crashes <= 1 && calm.time > good.time * 1.35 && calm.limp === 'front');
  const r = new Rider(V, { s: 60, laps: 1, rng: makeRng(1), setup });
  r.v = 6;
  r.puncture('rear');
  const until = (inp, ok) => {
    let t = 0;
    while (t < 30 && !ok()) {
      r.step(DT, inp, DRY);
      t += DT;
    }
    return t;
  };
  until({ brake: true }, () => r.mending && r.mend > 3);
  assert.ok(r.mending, 'stopping starts the repair');
  until({ pedal: true }, () => r.state === 'ride');
  assert.equal(r.limp, 'rear');
  assert.ok(r.mend > 3, 'and what is done stays done');
  until({ brake: true }, () => r.limp === null);
  assert.equal(r.limp, null);
  until({ pedal: true }, () => r.state === 'ride');
  assert.equal(r.state, 'ride');
  const x = at(20, 6);
  x.puncture();
  assert.equal(x.state, 'run', 'cross-country still runs');
  assert.ok(!x.limp);
});
test('rough ground alone takes no balance: roots and rocks ridden straight never add up, the same roots ridden carelessly in the wet do', () => {
  const go = (id, type, wet, v, extra) => {
    const V = new Track(COURSES[id]),
      out = [];
    for (const f of V.features.filter((q) => q.type === type)) {
      const r = new Rider(V, {
        s: f.s0 - 2,
        d: V.line(f.s0),
        laps: 9,
        rng: makeRng(3),
        setup: makeSetup(bikeFor(V.course.kind, {})),
      });
      r.v = v;
      let low = 100;
      for (let i = 0; i < 12 / DT && V.delta(f.s1 + 2, r.s) > 0 && r.state === 'ride'; i++) {
        const p = V.at(r.s + 2.5 + v * 0.35, V.line(r.s + 2.5)),
          e = Math.atan2(p.x - r.x, p.z - r.z) - r.yaw;
        r.step(
          DT,
          {
            steer: clamp(Math.atan2(Math.sin(e), Math.cos(e)) * 3, -1, 1),
            pedal: r.v < v,
            brake: r.v > v + 1.5,
            ...(extra ? extra(i * DT) : {}),
          },
          { wet, heat: 1 },
        );
        low = Math.min(low, r.balance);
        r.events.length = 0;
      }
      out.push(r.state === 'ride' ? low : 0);
    }
    return out;
  };
  const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length,
    dry = ['loam', 'nove', 'leogang'].flatMap((id) => ['roots', 'rocks'].flatMap((k) => go(id, k, 0, 6))),
    calm = [6, 7, 8].flatMap((v) => go('nove', 'roots', 1, v)),
    rash = [6, 7, 8].flatMap((v) =>
      go('nove', 'roots', 1, v, (t) => ({ steer: Math.sin(t * 5) > 0 ? 0.8 : -0.8, brakeF: t % 1 > 0.6 })),
    );
  console.log(
    '   lowest balance over dry roots and rocks',
    mean(dry).toFixed(0),
    'worst',
    Math.min(...dry).toFixed(0),
    '| wet roots straight',
    mean(calm).toFixed(0),
    'carelessly',
    mean(rash).toFixed(0),
  );
  assert.ok(dry.length > 8 && mean(dry) > 95 && Math.min(...dry) > 65);
  assert.ok(mean(calm) > mean(rash) + 25);
});
test('four tyres in order: each step from slick to knobby rolls slower, weighs more and grips better in the wet and mud', () => {
  const all = RACK.xco,
    g = all.map((t) => makeSetup({ front: t, rear: t }));
  assert.deepEqual(
    all.map((t) => TYRES[t].label),
    ['slick', 'semi-slick', 'medium', 'knobby'],
  );
  for (let i = 1; i < 4; i++)
    for (const k of ['roll', 'kg', 'dry', 'wet', 'mud']) assert.ok(g[i][k] > g[i - 1][k], all[i] + ' ' + k);
});
test('downhill and 4-cross choose from dry, mixed and mud tyres, each best in its own conditions', () => {
  const g = Object.fromEntries(RACK.gravity.map((t) => [t, makeSetup(bikeFor('down', { front: t, rear: t }))]));
  assert.deepEqual(
    RACK.gravity.map((t) => TYRES[t].label),
    ['dry', 'mixed', 'mud'],
  );
  for (const [k, best, mid, worst] of [
    ['dry', 'dry', 'mixed', 'mud'],
    ['wet', 'mud', 'mixed', 'dry'],
    ['mud', 'mud', 'mixed', 'dry'],
  ])
    assert.ok(g[best][k] > g[mid][k] && g[mid][k] > g[worst][k], k);
  assert.ok(g.dry.roll < g.mixed.roll && g.mixed.roll < g.mud.roll);
  for (const kind of ['down', 'four'])
    for (const t of RACK.xco) assert.ok(RACK.gravity.includes(bikeFor(kind, { front: t }).front));
  assert.equal(bikeFor('down', {}).rear, 'mixed');
});
test('hub and crowd: a click for every tooth, and a crowd with no gaps in it', async () => {
  const { pawls, throng, TEETH } = await import('../src/samples.js'),
    R = 8000,
    c = {
      sampleRate: R,
      createBuffer: (n, length, sampleRate) => {
        const d = Array.from({ length: n }, () => new Float32Array(length));
        return { length, sampleRate, getChannelData: (i) => d[i] };
      },
    };
  const clicks = pawls(c);
  assert.equal(clicks.length, TEETH);
  for (const b of clicks) {
    const x = b.getChannelData(0);
    assert.ok(Math.max(...x) > 0.2 && Math.max(...x) < 1.5);
  }
  const few = c.createBuffer(1, R * 4, R),
    x = few.getChannelData(0);
  for (let i = 0; i < x.length; i++) x[i] = Math.sin(i * 0.5) * 0.5;
  const y = throng(c, few).getChannelData(0);
  let quiet = 9;
  for (let i = 0; i + 1600 < y.length; i += 1600) {
    let e = 0;
    for (let k = 0; k < 1600; k++) e += y[i + k] ** 2;
    quiet = Math.min(quiet, Math.sqrt(e / 1600));
  }
  assert.ok(quiet > 0.03, `quietest moment ${quiet}`);
});
test('a cut tyre goes soft first, and the rider only notices a moment later', () => {
  for (const id of ['loam', 'blackrun'])
    for (const wheel of ['front', 'rear']) {
      const V = new Track(COURSES[id]),
        r = new Rider(V, {
          s: 20,
          d: V.line(20),
          laps: 9,
          rng: makeRng(2),
          setup: makeSetup(bikeFor(V.course.kind, {})),
        }),
        other = wheel === 'front' ? 'rear' : 'front';
      r.v = 5;
      r.cut(wheel);
      r.cut(other);
      assert.equal(r.punctures, 0);
      let was = -1,
        told = 0,
        cuts = 0;
      for (let t = 0; t < 4 && !told; t += DT) {
        r.step(DT, { ...autopilot(r, DRY), brake: false }, DRY);
        for (const e of r.events.splice(0)) {
          if (e.type === 'cut') cuts++;
          if (e.type === 'puncture') {
            told = t;
            assert.equal(e.wheel, wheel);
          }
        }
        if (!told) {
          assert.equal(r.state, 'ride');
          assert.ok(r.sag(wheel) >= was);
          assert.equal(r.sag(other), 0);
          was = r.sag(wheel);
        }
      }
      assert.equal(cuts, 1);
      assert.ok(told > 1 && told < 2.4, `${id} ${told}`);
      assert.ok(was > 0.6);
      assert.equal(r.punctures, 1);
      assert.equal(r.state, V.course.kind ? 'ride' : 'run');
    }
});
test('riders fall clipped in: a slow topple keeps the shoes on the pedals, speed twists them out, over the bars rips them out, flat pedals never hold', () => {
  const go = (v, flip, clipped) => {
    const r = at(20, v),
      p = {
        hip: [0, 1, -0.2],
        chest: [0, 1.4, 0.1],
        head: [0, 1.6, 0.3],
        h0: [0.3, 1.03, 0.4],
        h1: [-0.3, 1.03, 0.4],
        f0: [0.15, 0.36, 0.1],
        f1: [-0.15, 0.36, -0.2],
      },
      body = new THREE.Group();
    for (const k in p) p[k] = new THREE.Vector3(...p[k]);
    body.position.set(r.x, r.y, r.z);
    body.updateMatrixWorld(true);
    r.v = v;
    r.fallSide = 1;
    r.flip = flip;
    const g = new Ragdoll({ p, body }, r, 1, clipped),
      pedals = ['f0', 'f1'].map((n) => g.now[n].clone()),
      free = [null, null];
    let t = 0;
    while (t < 1.45) {
      t += 1 / 60;
      for (const q of pedals) {
        q.x += (Math.sin(r.yaw) * v * Math.exp(-t * 3)) / 60;
        q.z += (Math.cos(r.yaw) * v * Math.exp(-t * 3)) / 60;
      }
      g.step(1 / 60, r, null, clipped && pedals);
      if (g.clips)
        g.clips.forEach((c, i) => {
          if (!c.on) free[i] ??= t;
        });
    }
    return clipped ? free.map((x) => x ?? 9) : g.clips;
  };
  const slow = go(1.5, false, true),
    fast = go(8, false, true),
    over = go(8, true, true);
  console.log(
    '   feet free after: slow',
    slow.map((x) => x.toFixed(2)).join(' and '),
    'fast',
    fast.map((x) => x.toFixed(2)).join(' and '),
    'over the bars',
    over.map((x) => x.toFixed(2)).join(' and '),
  );
  assert.ok(
    Math.max(...slow) > 0.8 &&
      Math.max(...slow) < 1.45 &&
      Math.max(...fast) < 0.6 &&
      Math.max(...over) < 0.25 &&
      Math.min(...fast) > 0.05,
  );
  assert.equal(go(5, false, false), null);
});
test('an injured rider leaves flat on their back: head up front, chest to the sky, no joint pulled out of place', () => {
  const r = at(20, 8),
    p = {
      hip: [0, 1, 0],
      chest: [0, 1.4, 0.3],
      head: [0, 1.65, 0.4],
      h0: [0.3, 1.1, 0.5],
      h1: [-0.3, 1.1, 0.5],
      f0: [0.1, 0.3, 0.1],
      f1: [-0.1, 0.3, -0.1],
    },
    body = new THREE.Group();
  for (const k in p) p[k] = new THREE.Vector3(...p[k]);
  r.crash('test');
  const g = new Ragdoll({ p, body }, r, 1),
    bed = new THREE.Vector3(3, 5, 1),
    turn = new THREE.Quaternion();
  for (const k of [0, 0.3, 0.7, 1]) g.lay(bed, turn, k);
  const n = g.now,
    y = Object.values(n).map((v) => v.y);
  assert.ok(Math.max(...y) - Math.min(...y) < 0.08, 'flat');
  assert.ok(n.head.z > n.s0.z && n.s0.z > n.hip.z && n.hip.z > n.f0.z);
  const up = n.s0.clone().add(n.s1).multiplyScalar(0.5).sub(n.hip).normalize(),
    face = n.s0.clone().sub(n.s1).cross(up);
  assert.ok(face.y > 0.3, 'face up');
  for (const [a, b, lo, hi] of [
    ['s0', 's1', 0.32, 0.34],
    ['hip', 's0', 0.48, 0.52],
    ['head', 's0', 0.28, 0.35],
    ['s0', 'h0', 0.2, 0.6],
    ['hip', 'f0', 0.42, 0.9],
  ]) {
    const d = n[a].distanceTo(n[b]);
    assert.ok(d >= lo && d <= hi, `${a}-${b} ${d}`);
  }
  const was = n.head.clone();
  g.step(1, r);
  assert.ok(n.head.distanceTo(was) < 1e-9 && Object.keys(LAID).length === 8);
});
test('every downhill can be ridden fast: no tight turns, no crawling, and clean at racing speed', () => {
  for (const [id, c] of Object.entries(COURSES))
    if (c.kind === 'down') {
      const V = new Track(c),
        go = (pace) => {
          const r = new Rider(V, { s: 0, laps: 1, rng: makeRng(1), setup: makeSetup(bikeFor('down', {})) });
          let falls = 0,
            slow = 0,
            all = 0;
          r.help = 0;
          for (let t = 0; t < 200 && !r.finished && !r.evac; t += DT) {
            r.step(DT, autopilot(r, DRY, pace), DRY);
            if (r.s > 40) {
              all += r.v * DT;
              if (r.v < 8) slow += r.v * DT;
            }
            for (const e of r.events.splice(0)) if (e.type === 'crash' && !r.limp) falls++; // on a flat front tyre falling is the flat's doing
          }
          return { falls, slow: slow / all, avg: (V.run / r.time) * 3.6, done: r.finished };
        };
      let bend = 0;
      for (let s = 5; s < V.run; s++) bend = Math.max(bend, Math.abs(V.samp(V.k, s)));
      const calm = go(1),
        keen = go(1.1);
      console.log(
        `   ${id}: ${calm.avg.toFixed(0)} km/h average, ${(calm.slow * 100).toFixed(0)}% below 29 km/h, falls ${calm.falls}; 10% faster ${keen.avg.toFixed(0)} km/h, falls ${keen.falls}; tightest turn ${(1 / bend).toFixed(0)} m`,
      );
      assert.ok(calm.done && calm.falls === 0, id);
      assert.ok(calm.avg > 34 && calm.slow < 0.07, `${id} ${calm.avg} ${calm.slow}`);
      assert.ok(keen.falls <= 1, `${id} ${keen.falls}`);
      assert.ok(1 / bend > 5.5, `${id} ${1 / bend}`);
      for (let s = 20; s < V.run - 5; s++)
        if (
          !V.features.some((f) => f.type === 'narrow' && s > f.s0 - 5 && s < f.s1 + 5) &&
          !V.single.some(([a, b]) => s > a - 5 && s < b + 5)
        )
          assert.ok(V.width(s) > 2.4, `${id} ${s}`);
    }
});
test('waves: UP in rhythm gives speed in every mode, holding it or pressing on the way up does not', () => {
  for (const id of [
    'loam',
    'nove',
    'fourcross',
    'stadium',
    'alpine',
    'pines',
    'leogang',
    'fortwilliam',
    'msa',
    'schladming',
    'snowshoe',
  ]) {
    const V = new Track(COURSES[id]),
      f = V.features.find((q) => q.type === 'rollers');
    if (!f) continue;
    const go = (when) => {
      const v = COURSES[id].kind ? 8.5 : 6.5,
        r = new Rider(V, {
          s: f.s0 - 3,
          d: 0,
          laps: 9,
          setup: makeSetup(bikeFor(COURSES[id].kind, {})),
          rng: () => 0.5,
        });
      r.v = v;
      r.gear = gearsOf(r).length - 1;
      const log = run(
        r,
        9,
        (q) => {
          const g = V.at(q.s + 4),
            e = Math.atan2(g.x - q.x, g.z - q.z) - q.yaw,
            w = V.waveAt(q.s);
          return { steer: clamp(Math.atan2(Math.sin(e), Math.cos(e)) * 3, -1, 1), pedal: when(w ? w.q : 0) };
        },
        DRY,
        (q) => V.delta(q.s, f.s1) > 0 || q.state !== 'ride',
      );
      return { v: r.v, n: log.filter((e) => e.type === 'surge').length, ok: r.state === 'ride' };
    };
    const beat = go((q) => q > 0.6 && q < 0.85),
      held = go(() => true),
      off = go((q) => q > 0.1 && q < 0.4),
      none = go(() => false);
    console.log(
      `   waves ${id}: ${f.n} of ${f.wave.toFixed(1)} m, ${f.h.toFixed(2)} high: in rhythm ${beat.v.toFixed(1)} m/s (${beat.n} pumps), held ${held.v.toFixed(1)}, on the way up ${off.v.toFixed(1)}, coasting ${none.v.toFixed(1)}`,
    );
    assert.ok(beat.ok && held.ok, id);
    assert.ok(beat.n >= f.n - 1, `${id} ${beat.n}`);
    assert.ok(beat.v > none.v + 0.3 && beat.v > off.v + 0.2, id);
    assert.equal(off.n, 0);
    assert.ok(held.n <= 1);
    if (COURSES[id].kind) assert.ok(f.wave > 7.5 && f.n >= 2, id);
  }
});
test('the ground has no invisible steps: a spot beside the trail is found again exactly, on every course', () => {
  for (const [id, C] of Object.entries(COURSES)) {
    const V = new Track(C);
    for (const d of [-2, -1, 0, 1, 2])
      for (let s = 6; s < (V.run || V.L) - 6; s += 0.37) {
        if (Math.abs(d) > V.width(s)) continue;
        const p = V.at(s, d),
          g = V.project(p.x, p.z, s, 3);
        assert.ok(
          Math.abs(V.delta(g.s, s)) < 0.02 && Math.abs(g.d - d) < 0.02,
          `${id} at ${s.toFixed(1)}, ${d}: ${V.delta(g.s, s).toFixed(2)}`,
        );
        assert.ok(Math.abs(V.ground(p.x, p.z, s, 3) - V.surf(s, d)) < 0.03, `${id} ${s}`);
      }
  }
});
test('downhill roots lie on straight trail, and drifting wide on a bank does not launch the bike', () => {
  for (const [id, C] of Object.entries(COURSES))
    if (C.kind === 'down') {
      const V = new Track(C);
      for (const f of V.features)
        if (f.type === 'roots')
          for (let s = f.s0; s <= f.s1; s++)
            assert.ok(Math.abs(V.samp(V.k, s)) < 0.035, `${id} roots at ${s.toFixed(0)}`);
      let sky = 0,
        tries = 0;
      for (const f of V.features.filter((q) => q.type === 'berms')) {
        const s = (f.s0 + f.s1) / 2,
          b = V.samp(V.berm, s);
        if (
          Math.abs(b) < 0.6 ||
          V.features.some((q) => q !== f && q.type !== 'glade' && q.s1 > s - 30 && q.s0 < s + 18)
        )
          continue;
        tries++;
        const r = new Rider(V, { s: s - 6, d: 0, laps: 9, setup: makeSetup(bikeFor('down', {})), rng: () => 0.5 }),
          h = (q) => V.surf(s - 6 + q, 0);
        r.v = 11.5;
        r.yaw -= Math.sign(b) * 0.22;
        const k = (h(0.6) - h(-0.6)) / 1.2;
        r.vy = k * r.v;
        r.pitch = Math.atan(k);
        r.yWas = r.y;
        r.vyWas = r.vy;
        r.ends = null; // heading for the rim, hands still
        run(
          r,
          1.6,
          (q) => {
            sky = Math.max(sky, q.y - V.ground(q.x, q.z, q.s));
            const g = V.at(q.s + 6, -Math.sign(b) * 1.4),
              e = Math.atan2(g.x - q.x, g.z - q.z) - q.yaw;
            return { steer: clamp(Math.atan2(Math.sin(e), Math.cos(e)) * 2, -1, 1) };
          },
          DRY,
          (q) => q.state !== 'ride',
        );
        assert.equal(r.state, 'ride', `${id} fell on the bank at ${s.toFixed(0)}: ${r.why}`);
      }
      console.log(`   ${id}: ${tries} banks, highest ${sky.toFixed(2)} m`);
      assert.ok(sky < 0.7, `${id} ${sky}`);
    }
});
test('each discipline keeps its own bike setup, and an old save starts all three', () => {
  const o = { ...DEFAULT, front: 'slick', barF: 2 };
  assert.ok(takeRig(o, 'xco'));
  assert.ok(!takeRig(o, 'xco'));
  o.rear = 'slick';
  takeRig(o, 'down');
  assert.deepEqual([o.front, o.rear], ['dry', 'mixed']);
  o.front = 'mud';
  o.barF = 1.5;
  takeRig(o, 'four');
  assert.deepEqual([o.front, o.rear, o.barF], ['dry', 'mixed', 2]);
  const back = { ...DEFAULT, ...JSON.parse(JSON.stringify(stowRig(o))), rigFor: '' };
  takeRig(back, 'xco');
  assert.deepEqual([back.front, back.rear, back.barF], ['slick', 'slick', 2]);
  takeRig(back, 'down');
  assert.deepEqual([back.front, back.barF], ['mud', 1.5]);
});
test('brakes do nothing with both wheels off the ground', () => {
  for (const key of [{}, { brake: true }, { brakeF: true }, { brakeR: true }]) {
    const r = at(20, 10);
    r.y += 3;
    r.vy = 1;
    r.air = true;
    r.airT = 0.1;
    const v = [];
    run(r, 0.5, (q) => {
      v.push(q.v);
      return key;
    });
    assert.ok(r.air && v[0] - v.at(-1) < 0.25, JSON.stringify(key));
  }
  const r = at(20, 10);
  run(r, 0.6, { brake: true });
  assert.ok(r.v < 8);
});
test('g-forces: 1 standing, about 0 in the air, several on landing, more than 1 in a fast corner; the peak stays up for a moment', () => {
  const still = at(20, 0);
  run(still, 1, {});
  assert.ok(Math.abs(still.g - 1) < 0.1, `${still.g}`);
  const r = at(20, 9);
  r.y += 2.2;
  r.vy = 1;
  r.air = true;
  r.airT = 0.1;
  run(r, 0.45, {});
  assert.ok(r.g < 0.15, `${r.g}`);
  let top = 0;
  run(r, 0.9, (q) => {
    top = Math.max(top, q.g);
    return {};
  });
  console.log('   landing from 2 m:', top.toFixed(1), 'g');
  assert.ok(top > 3 && top < 9 && r.gPeak > top - 0.3);
  run(r, 3, {});
  assert.ok(r.gPeak < 2);
  const c = at(20, 8);
  run(c, 0.7, { left: true, pedal: true });
  assert.ok(c.g > 1.1, `${c.g}`);
});
test('a brutal landing ends a downhill run; a merely bad one, or the same one in a cross-country race, does not', () => {
  const drop = (id, up) => {
    const V = new Track(COURSES[id]),
      s = V.sAt(COURSES[id].features[0].a) - 25,
      r = new Rider(V, { s: Math.max(30, s), d: 0, laps: 1, setup: makeSetup(bikeFor(COURSES[id].kind, {})) }),
      log = [];
    r.grace = 0;
    r.v = 3;
    r.y += up;
    r.air = true;
    r.airT = 0.2;
    for (let i = 0; i < 4 / DT; i++) {
      r.step(DT, {}, DRY);
      log.push(...r.events.splice(0));
    }
    return { r, log };
  };
  const bad = drop('timber', 14),
    sore = drop('timber', 5.9),
    xco = drop('nove', 14);
  console.log('   from 14 m', bad.r.gMax.toFixed(1), 'g, from 6 m', sore.r.gMax.toFixed(1), 'g', sore.r.crashes);
  assert.ok(bad.r.evac && bad.r.state === 'crash' && bad.log.filter((e) => e.type === 'evac').length === 1);
  const t = bad.r.time,
    y = [bad.r.x, bad.r.z];
  bad.r.reset();
  for (let i = 0; i < 10 / DT; i++) bad.r.step(DT, { pedal: true }, DRY);
  assert.ok(
    bad.r.time === t && bad.r.state === 'crash' && !bad.r.finished && Math.hypot(bad.r.x - y[0], bad.r.z - y[1]) < 0.5,
  );
  assert.ok(!sore.r.evac && !xco.r.evac && xco.r.crashes === 1);
  assert.ok(EVAC.from > 11);
});
test('downhill has no food or water, and nobody gets thirsty', () => {
  const r = new Rider(new Track(COURSES.leogang), {}),
    x = at(20, 6);
  r.drink();
  r.eat();
  assert.equal(r.action, null);
  assert.equal(r.sips + r.snacks, 0);
  run(r, 20, { pedal: true, sprint: true }, { ...DRY, heat: 1.4 });
  assert.equal(r.water, 100);
  assert.equal(r.parched, 0);
  assert.ok(x.sips > 0 && x.snacks > 0);
});
test('whip: only in the air, held as long as the key is, straight again after letting go, wobbly if landed sideways', () => {
  const up = () => {
      const r = at(20, 6);
      r.y += 2.6;
      r.vy = 2.5;
      r.air = true;
      r.airT = 0.2;
      return r;
    },
    g = at(20, 6);
  run(g, 0.3, { whip: true });
  assert.ok(Math.abs(g.whipA) < 0.01);
  const r = up(),
    a = [];
  run(r, 0.75, (q) => {
    a.push(Math.abs(q.whipA));
    return { whip: true };
  });
  assert.ok(r.air && a.at(-1) > 0.95, `${a.at(-1)}`);
  for (let i = 1; i < a.length; i++) assert.ok(a[i] >= a[i - 1] - 0.01 && a[i] - a[i - 1] < 0.06); // out smoothly and staying there
  const b = up();
  run(b, 0.5, { whip: true });
  const log = run(b, 1, {});
  assert.ok(
    Math.abs(b.whipA) < 0.02 &&
      b.state === 'ride' &&
      log.some((e) => e.whip > 0) &&
      !log.some((e) => /sideways/.test(e.text || '')),
  );
  const c = up(),
    bad = run(c, 1.3, { whip: true });
  assert.ok(bad.some((e) => /sideways/.test(e.text || '')));
});
test('a fall leaves the gear alone', () => {
  for (const g of [0, 5, 9]) {
    const r = at(20, 6);
    r.gear = g;
    r.crash('test');
    const log = run(r, TIMES.crash + 0.2, {});
    assert.ok(has(log, 'remount'));
    assert.equal(r.state, 'ride');
    assert.equal(r.gear, g);
  }
});
test('rushed shifting under load uphill can snap the chain; calm, coasting or flat-ground shifting never does', () => {
  let up = 0;
  for (let s = 0; s < T.L; s += 2)
    if (T.samp(T.py, s + 12) - T.samp(T.py, s) > T.samp(T.py, up + 12) - T.samp(T.py, up)) up = s;
  const go = (every, pedal, s = up) => {
    let snaps = 0,
      warned = 0;
    for (let k = 0; k < 60; k++) {
      const r = at(s, 4, { rng: makeRng(k) });
      r.gear = 8;
      let t = 0,
        n = 0;
      const log = run(
        r,
        1.4,
        (q) => {
          q.v = Math.max(q.v, 3);
          if ((t += DT) > 0.15 + n * every) {
            n++;
            q.shift(-1);
          }
          return { pedal, steer: autopilot(q, DRY).steer };
        },
        DRY,
      );
      snaps += has(log, 'chain');
      warned += has(log, 'strain');
    }
    return { snaps, warned };
  };
  const mash = go(0.14, true);
  console.log('   chains snapped in 60 rushed climbs', mash);
  assert.ok(mash.snaps > 8 && mash.snaps < 48);
  assert.ok(mash.warned > 50);
  assert.equal(go(0.5, true).snaps, 0);
  assert.equal(go(0.14, false).snaps, 0);
  let flat = 0;
  for (let s = 0; s < T.L; s += 2)
    if (T.samp(T.py, s + 12) < T.samp(T.py, flat + 12) - T.samp(T.py, flat) + T.samp(T.py, s)) flat = s;
  assert.equal(go(0.14, true, flat).snaps, 0);
  const z = T.zones[1],
    r = at(z.s0 - 20, 5);
  r.snapChain();
  assert.equal(r.state, 'run');
  run(
    r,
    25,
    (q) => ({ ...autopilot(q, DRY), pedal: true, brake: false }),
    DRY,
    (q) => q.state === 'service',
  );
  const log = run(r, TIMES.service + 0.1, {});
  assert.equal(log.find((e) => e.type === 'fixed').wheel, 'chain');
  assert.equal(r.state, 'ride');
  assert.equal(r.punctures, 0);
});
test('rivals tire, lift on the last lap and sprint for the line', () => {
  const race = (eager) => {
    const q = new Rival(T, { s: 0, d: 0, skill: 1, rng: () => 0.9 });
    q.eager = eager;
    let t = 0,
      laps = [],
      early = 0,
      late = 0,
      low = 100;
    while (q.finishTime == null && t < 1500) {
      t += DT;
      q.step(DT, DRY, t, 3, []);
      if (q.dist >= (laps.length + 1) * T.L) laps.push(t);
      if (q.sprinting) q.dist < 2 * T.L ? early++ : late++;
      low = Math.min(low, q.energy);
      assert.ok(q.stamina <= q.energy + 1e-9);
    }
    return {
      laps: laps.map((x, i) => +(x - (laps[i - 1] || 0)).toFixed(1)),
      early,
      sprint: +(late * DT).toFixed(1),
      low: Math.round(low),
      left: Math.round(q.energy),
    };
  };
  const calm = race(0.1),
    keen = race(1);
  console.log('   rivals over 3 laps', JSON.stringify({ calm, keen }));
  for (const q of [calm, keen]) {
    assert.equal(q.early, 0);
    assert.ok(q.sprint > 3);
    assert.ok(q.low < 80);
  }
  assert.ok(calm.left > keen.left + 5);
  assert.ok(keen.laps[0] < calm.laps[0]);
  assert.ok(calm.laps[2] < calm.laps[1]);
  assert.ok(calm.laps[2] < keen.laps[2]);
});
test('being slow off the start line gets you bumped, not knocked down', () => {
  const me = at(2, 0, { d: 0 });
  me.v = 0;
  me.grace = 6;
  const q = new Rival(T, { s: -3, d: 0, skill: 1, rng: () => 0.9 });
  let t = 0;
  while (t < 5) {
    t += DT;
    me.step(DT, {}, DRY);
    q.step(DT, DRY, t, 2, [me]);
    contact(me, q, DT);
    assert.notEqual(me.state, 'crash');
    assert.notEqual(q.state, 'crash');
  }
});
test('automatic gears: a full lap close to the manual autopilot, no strain, and the keys still work', () => {
  const r = at(0, 0, { water: 100 });
  let good = 0,
    all = 0,
    shifts = 0,
    t = 0;
  while (r.dist < T.L && t < 400) {
    t += DT;
    const u = autopilot(r, DRY, 0.9);
    r.autoShift(DT, u.pedal);
    r._sh = 99;
    r.step(DT, u, DRY);
    for (const e of r.events.splice(0)) {
      if (e.type === 'shift') shifts++;
      assert.ok(!['strain', 'chain'].includes(e.type), e.type);
    }
    if (r.pedalling && r.v > 2) {
      all++;
      if (r.cadence > 62 && r.cadence < 108) good++;
    }
  }
  console.log(
    '   auto gears: lap',
    t.toFixed(1),
    'shifts',
    shifts,
    'time in a good gear',
    ((good / all) * 100).toFixed(0) + '%',
  );
  assert.ok(t < 240);
  assert.ok(good / all > 0.85);
  assert.ok(shifts < 260);
  const q = at(20, 5);
  q.gear = 3;
  q.shift(-1);
  q.autoShift(DT, true);
  assert.equal(q.gear, 2);
});
test('over the bars: thrown clear of the ramp, then back on the bike below the drop', () => {
  for (const f of T.features.filter((q) => q.type === 'drop')) {
    const r = at(f.s1 - 0.6, 3);
    let rest = null;
    const log = run(r, TIMES.crash + 1.2, (q) => {
      if (q.state === 'crash' && q.stateT > 1 && !rest)
        rest = { d: q.d * f.safe, x: T.delta(q.s, f.s1), high: q.y - T.surf(q.s, -f.safe * T.width(q.s) * 0.7) };
      return {};
    });
    assert.match(log.find((e) => e.type === 'crash').why, /over the bars/);
    assert.ok(r.flip && rest.d < -0.35 && rest.x > 1.2 && rest.high < 0.25, JSON.stringify(rest));
    assert.ok(has(log, 'remount'));
    assert.equal(r.crashes, 1);
  }
});
test('a slide in deep mud never gathers speed of its own', () => {
  for (const V of [T, new Track(COURSES.lenzer)])
    for (const f of V.features.filter((q) => q.type === 'mud'))
      for (const rear of ['semi', 'slick']) {
        const r = new Rider(V, { rng: makeRng(4), setup: { rear } });
        r.s = f.s0 + 2;
        r.dist = r.s;
        r.reset();
        r.v = 3;
        r.gear = 1;
        let worst = 0;
        for (let i = 0; i < 4 / DT; i++) {
          r.step(DT, { ...autopilot(r, WET), pedal: true, brake: false }, WET);
          r.events.length = 0;
          if (r.state === 'ride') worst = Math.max(worst, Math.abs(r.vl));
        }
        assert.ok(worst < 2.6, `${rear} ${worst.toFixed(1)}`);
      }
});
test('long roots: a clean crossing is safe, a shallow one slides, and wet, speed and brakes make it worse', () => {
  assert.ok(T.rails.length > 10);
  const own = T.callouts.filter((q) => q.label === 'long roots').map((q) => q.s),
    list = T.rails.filter((o) => own.some((s) => T.delta(o.s, s) > -1 && T.delta(o.s, s) < 16));
  const go = (deg, v, env, brake) => {
    let k = 0,
      low = 0,
      falls = 0;
    for (const o of list) {
      const sd = o.d >= 0 ? 1 : -1,
        x = -Math.min(0.6, o.len / 3),
        d = T.railD(o, x) - sd * 0.22,
        r = at(T.wrap(o.s + x - 0.7), v, { d }),
        c = T.at(r.s),
        p = T.at(r.s, d);
      r.x = p.x;
      r.z = p.z;
      r.yaw = c.th + (sd * deg) / 57.3 + Math.atan(o.slope);
      r.y = r.gPrev = T.ground(p.x, p.z, r.s);
      r.v = v;
      let b = 100,
        m = 0;
      const log = run(
        r,
        0.7,
        (q) => {
          b = Math.min(b, q.balance);
          return { pedal: !brake && q.v < v, brake };
        },
        env,
      );
      for (const e of log)
        if (e.type === 'rail') m = Math.max(m, e.k);
        else if (['crash', 'save'].includes(e.type) && /root|front/.test(e.why)) falls++; // a lucky save was still about to be a fall
      k += m;
      low += b;
    }
    return { k: +(k / list.length).toFixed(2), low: Math.round(low / list.length), falls };
  };
  const clean = go(35, 6, DRY),
    dry = go(8, 6, DRY),
    wet = go(8, 6, WET),
    fast = go(8, 8.5, WET),
    brake = go(8, 7.5, WET, true),
    slow = go(8, 2.2, WET);
  console.log('   long roots', JSON.stringify({ clean, dry, wet, fast, brake, slow }));
  assert.ok(clean.k < 0.03 && slow.k < 0.03);
  assert.ok(dry.k > 0.12 && dry.falls === 0);
  assert.ok(wet.k > dry.k * 1.4 && wet.low < dry.low);
  assert.ok(fast.k > wet.k);
  assert.ok(fast.falls + brake.falls > 0);
});
test('no jump on a downhill or 4-cross track is too short to land flat out', () => {
  for (const [id, c] of Object.entries(COURSES))
    if (c.finish) {
      const V = new Track(c),
        setup = makeSetup(bikeFor(c.kind, {}));
      for (const f of V.features.filter((q) => q.type === 'jump' || q.type === 'double')) {
        const r = new Rider(V, { s: V.wrap(f.s0 - 70), d: 0, rng: makeRng(1), laps: 9, setup });
        r.v = 9;
        let hit = null;
        for (let t = 0; t < 14 && hit === null; t += DT) {
          const near = V.delta(r.s, f.s0) > -25,
            k = autopilot(r, DRY, 0.92);
          r.step(DT, near ? { ...k, pedal: true, brake: false, sprint: true } : k, DRY);
          const x = V.delta(r.s, f.s0);
          for (const e of r.events.splice(0)) if (e.type === 'land' && x > f.up - 1) hit = [x, e.impact];
          if (x > 45) break;
        }
        assert.ok(
          !hit || hit[1] < (f.deep ? 8.5 : f.wide ? 7.5 : c.kind === 'down' ? 6.6 : 4.6),
          `${id}: ${f.label} at ${f.s0.toFixed(0)} m lands ${hit?.map((v) => v.toFixed(1))}`,
        );
      }
    }
});
test('every run starts downhill, from behind the line where the riders wait', () => {
  for (const [id, c] of Object.entries(COURSES))
    if (c.finish && c.kind !== 'enduro') {
      const V = new Track(c),
        y = (s) => V.samp(V.py, V.wrap(s));
      for (let s = -9; s < 24; s += 1.5) {
        const fall = (y(s) - y(s + 1.5)) / 1.5;
        assert.ok(fall > 0.02 && fall < 0.4, `${id} at ${s} m: ${fall.toFixed(2)}`);
      }
    }
});
test('hands stay on the bars at a downhill or 4-cross finish', () => {
  for (const id of ['fourcross', 'blackrun']) {
    const V = new Track(COURSES[id]);
    for (const ahead of [0, 1, 2]) {
      const me = { t: V, dist: V.run - 5, v: 9, d: 0, state: 'ride', rng: () => 0 },
        front = Array.from({ length: ahead }, () => ({ dist: V.run + 20, finished: true }));
      for (let i = 0; i < 6 / DT; i++) {
        me.dist += me.v * DT;
        me.finished = me.dist > V.run;
        assert.ok(!celebrate(me, [me, ...front], 1, DT));
        assert.ok(!me.joy);
      }
    }
  }
});
test('arms out only for the winner with a clear gap, and never while sprinting or on foot', () => {
  const L = T.L,
    go = (gap, o = {}) => {
      const me = { t: T, dist: L - 5, v: 8, state: 'ride', ...o },
        front = Array.from({ length: o.ahead || 0 }, () => ({ dist: L + 30 }));
      const behind = gap ? [{ d: -1, dist: me.dist - gap }] : [];
      me.d = 0;
      me.first = celebrate(me, [me, ...front, ...behind], 1, DT);
      for (let i = 0; i < (JOY.hold.look + 0.05) / DT; i++) celebrate(me, [me, ...front, ...behind], 1, DT);
      return me;
    };
  assert.ok(go(30).joy > 0);
  assert.ok(!go(8).joy, 'too close');
  assert.equal(go(30).mood, 'win');
  assert.equal(go(0).mood, 'win', 'all alone');
  assert.equal(go(30).first, 'look');
  assert.equal(go(30).lookSide, -1);
  assert.equal(go(8).first, 'look', 'looks even when it is close');
  assert.notEqual(go(30, { ahead: 1 }).first, 'look');
  assert.ok(!go(30, { ahead: 1 }).joy, 'second waits for the line');
  assert.ok(!go(30, { sprinting: true }).joy);
  assert.ok(go(30, { sprinting: true, finished: true, dist: L + 1 }).joy > 0);
  assert.ok(!go(30, { state: 'run' }).joy);
  assert.ok(!go(30, { dist: L - 60 }).joy, 'too early');
  const w = go(30);
  for (let i = 0; i < 8 / DT; i++) {
    w.dist += w.v * DT;
    celebrate(w, [w, { dist: 0 }], 1, DT);
  }
  assert.equal(w.joy, 0); // hands back on the bars, once only
});
test('second is angry, third is sometimes delighted, the rest just roll in', () => {
  const L = T.L,
    go = (ahead, roll) => {
      const me = { t: T, dist: L + 1, v: 8, state: 'ride', finished: true, rng: () => roll };
      const front = Array.from({ length: ahead }, () => ({ dist: L + 20, finished: true }));
      const mood = celebrate(me, [me, ...front, { dist: L - 9 }], 1, DT);
      return [mood, me.joy > 0];
    };
  assert.deepEqual(go(1, 0.9), ['angry', true]);
  assert.deepEqual(go(2, 0.1), ['yes', true]);
  assert.deepEqual(go(2, 0.9), [null, false]);
  assert.deepEqual(go(3, 0.1), [null, false]);
});
test('a pack of rivals rides smoothly, even around the player', () => {
  for (const player of [false, true]) {
    const R = [1.1, -2.6, 2.6, 1.1, -1.1, -2.6, 2.6].map(
        (d, i) => new Rival(T, { s: i < 3 ? -3 : -6.2, d, skill: 0.98 - 0.04 * i, name: 'r' + i, rng: makeRng(i + 1) }),
      ),
      me = at(2, 0, { d: 0 }),
      last = new Map();
    me.v = 0;
    me.grace = 6;
    let worst = 0,
      inside = 0,
      turns = [];
    for (let t = 0; t < 60;) {
      t += DT;
      if (player) {
        me.step(DT, autopilot(me, DRY, 0.8), DRY);
        me.events.length = 0;
      }
      for (const r of R) r.step(DT, DRY, t, 3, player ? [me, ...R] : R);
      if (player) for (const r of R) contact(me, r, DT);
      rub(R, DT, t < 6);
      R.forEach((r, i) => {
        const p = last.get(r);
        if (p * r.dv < 0 && Math.abs(p - r.dv) > 0.02) turns.push([t, i]);
        last.set(r, r.dv);
      });
      turns = turns.filter((q) => q[0] > t - 1);
      for (let i = 0; i < 7; i++) worst = Math.max(worst, turns.filter((q) => q[1] === i).length);
      for (let i = 0; i < 7; i++)
        for (let j = 0; j < i; j++)
          if (
            R[i].state === 'ride' &&
            R[j].state === 'ride' &&
            Math.abs(T.delta(R[i].s, R[j].s)) < 0.8 &&
            Math.abs(R[i].d - R[j].d) < 0.3
          )
            inside += DT;
    }
    console.log('   pack', player ? 'with player' : 'alone', 'reversals/s', worst, 'overlap', inside.toFixed(1));
    assert.ok(worst <= 5, `shaking ${worst}/s`);
    assert.ok(inside < 1.5, `overlap ${inside}`);
  }
});
test('rivals look after themselves: few falls and tangles in a full race, but they still overtake', () => {
  let falls = 0,
    order = null,
    swaps = 0;
  for (const [seed, env] of [
    [1, DRY],
    [2, WET],
    [3, DRY],
    [4, WET],
  ]) {
    const R = [1.1, -1.6, 1.6, 0.4, -1.1, -0.4, 1.6].map(
      (d, i) =>
        new Rival(T, {
          s: i < 3 ? -3 : -6.2,
          d,
          skill: 1.06 - 0.03 * i,
          punch: 0.8,
          name: 'r' + i,
          rng: makeRng(seed * 100 + i),
        }),
    );
    order = null;
    for (let t = 0, n = 0; t < 520 && R.some((r) => r.finishTime == null); t += DT, n++) {
      for (const r of R) {
        const was = r.state;
        r.step(DT, env, t, 2, R);
        if (was !== 'crash' && r.state === 'crash') falls++;
      }
      falls += rub(R, DT, t < 6).length;
      if (n % 240 === 0) {
        const o = [...R]
          .sort((a, b) => b.dist - a.dist)
          .map((r) => r.name)
          .join();
        if (order && o !== order) swaps++;
        order = o;
      }
    }
    assert.ok(R.every((r) => r.finishTime != null));
  }
  console.log('   four races of seven rivals: falls', falls, 'changes of order', swaps);
  assert.ok(falls <= 14, String(falls));
  assert.ok(swaps > 16, String(swaps));
});
test('rivals who keep fighting go down, a single bump does not', () => {
  const fight = (sec, n) => {
    let t = 0;
    const a = new Rival(T, { s: 20, d: -0.3, skill: 0.9, name: 'a', rng: makeRng(n) }),
      b = new Rival(T, { s: 20, d: 0.3, skill: 0.9, name: 'b', rng: makeRng(n + 50) });
    a.v = b.v = 4;
    while (t < sec) {
      t += DT;
      for (const r of [a, b]) {
        r.v = 4;
        r.mark = null;
        r.home = 0;
        r.step(DT, DRY, 9, 9, [r]);
      }
      b.s = a.s;
      b.dist = a.dist;
      if (rub([a, b], DT).length) return t;
    }
    return 0;
  };
  const long = Array.from({ length: 12 }, (_, i) => fight(20, i + 1)),
    short = Array.from({ length: 12 }, (_, i) => fight(1.2, i + 1));
  console.log('   fights end after', long.map((t) => t.toFixed(1)).join(' '));
  assert.ok(long.every((t) => t > 1.5 && t < 15));
  assert.ok(short.every((t) => t === 0));
});
test('suspension: settles at sag, dives under braking, squats on a climb, and goes light over bumps', () => {
  const r = at(20, 6);
  run(r, 1.5, (q) => ({ steer: autopilot(q, DRY).steer }));
  const [f, b] = r.ends;
  assert.ok(r.susF > 0.02 && r.susF < 0.06 && r.susR > 0.02 && r.susR < 0.06);
  assert.ok(Math.abs(f.n - 1) < 0.25 && Math.abs(b.n - 1) < 0.25);
  const q = at(20, 9);
  let dive = 0,
    light = 9;
  run(q, 0.8, () => {
    dive = Math.max(dive, q.susF - q.susR);
    light = Math.min(light, q.ends?.[1].n ?? 9);
    return { brake: true };
  });
  assert.ok(dive > 0.03, `dive ${dive}`);
  assert.ok(light < 0.85, `rear ${light}`);
  assert.ok(T.chop.length >= 3);
  const c = T.chop[0],
    p = at(c.s0 - 3, 7);
  let lo = 9,
    hi = 0,
    move = 0;
  run(p, 2.2, (u) => {
    if (u.ends && T.delta(u.s, c.s0) > 1) {
      lo = Math.min(lo, u.ends[0].n);
      hi = Math.max(hi, u.ends[0].n);
      move = Math.max(move, u.susF);
    }
    return { steer: autopilot(u, DRY).steer, pedal: u.v < 7 };
  });
  console.log(
    '   bumps: front wheel load',
    lo.toFixed(2),
    'to',
    hi.toFixed(2),
    'travel',
    (move * 1000).toFixed(0) + ' mm',
  );
  assert.ok(lo < 0.6 && hi > 1.4 && move > 0.05);
});
test('rocks are solid: no wheel passes through one, slow hits stall, and there is always a way on', () => {
  const big = T.rocks.filter((k) => k.r > 0.42);
  let deep = 0,
    high = 0,
    stall = 0;
  for (const v of [1.5, 4, 8])
    big.forEach((k, i) => {
      const r = at(k.s - 1.8, v, { d: k.d, rng: makeRng(i) });
      r.yaw = Math.atan2(k.x - r.x, k.z - r.z);
      run(r, 2, { pedal: true }, DRY, (q) => {
        if (q.state !== 'ride') return true;
        if (q.time < 0.02) return false;
        if (v === 1.5 && q.v < 0.5 && q.time > 0.2) stall++;
        for (const o of [FRAME.a, -FRAME.b]) {
          const x = q.x + Math.sin(q.yaw) * o,
            z = q.z + Math.cos(q.yaw) * o,
            need = T.overRocks(x, z, q.yaw, q.s + o),
            y = q.y + Math.tan(q.pitch) * o;
          if (need > -1e8) {
            deep = Math.max(deep, need - y);
            high = Math.max(high, y - T.ground(x, z, q.s, 3));
          }
        }
        return false;
      });
    });
  console.log('   rocks: deepest', (deep * 100).toFixed(1), 'cm, wheel lifted up to', (high * 100).toFixed(0), 'cm');
  assert.ok(deep < 0.04);
  assert.ok(high > 0.15);
  assert.ok(stall > 0);
  for (const k of big) {
    const r = at(k.s - 1.2, 0, { d: k.d });
    r.yaw = Math.atan2(k.x - r.x, k.z - r.z);
    r.gear = 0;
    run(r, 12, (q) => ({ steer: autopilot(q, DRY).steer, pedal: true }));
    assert.ok(T.delta(r.s, k.s) > 1 || r.crashes, `stuck behind the rock at ${k.s}`);
  }
});
test('roots are solid too: wheels climb them, never sink in, and any root can be ridden over slowly', () => {
  let deep = 0,
    climb = 0,
    stuck = 0,
    falls = 0,
    n = 0;
  const why = [];
  for (const o of [...T.roots, ...T.rails.filter((_, i) => i % 3 === 0)])
    for (const v of [1.6, 6]) {
      const [s, d] = T.rootAt(o, 0);
      if (Math.abs(d) > T.width(s) - 0.4) continue;
      const r = at(T.wrap(s - 1.8), v, { d, rng: makeRng(4) }),
        from = r.dist;
      n++;
      r.gear = 1;
      const log = run(r, v < 2 ? 5 : 1, { pedal: true }, DRY, (q) => {
        if (q.state !== 'ride') return true;
        if (q.time < 0.02) return false;
        for (const e of [FRAME.a, -FRAME.b]) {
          const x = q.x + Math.sin(q.yaw) * e,
            z = q.z + Math.cos(q.yaw) * e,
            top = T.overRoots(x, z, q.yaw, q.s + e);
          climb = Math.max(climb, top - T.ground(x, z, q.s + e));
        }
        deep = Math.max(deep, q.susF ?? 0);
        return q.dist - from > 2.9;
      });
      if (has(log, 'crash')) {
        if (o.ang != null) {
          falls++;
          why.push(log.find((q) => q.type === 'crash').why);
        }
      } else if (v < 2 && r.dist - from < 2.6) stuck++;
    }
  console.log(
    `   roots: ${n} runs, wheel lifted up to ${(climb * 100).toFixed(1)} cm, fork used up to ${(deep * 100).toFixed(1)} cm, stuck ${stuck}, falls ${falls} ${[...new Set(why)]}`,
  );
  assert.ok(climb > 0.04 && climb < 0.16);
  assert.ok(deep > 0.05);
  assert.equal(stuck, 0);
  assert.ok(falls <= n * 0.03);
});
test('root sections: every root starts at a tree, and the race line is worn thin and smoother', () => {
  assert.ok(T.rootTrees.length > 15);
  for (const o of T.roots)
    assert.ok(
      T.rootTrees.some((q) => {
        const [s, d] = T.rootAt(o, (o.foot * o.len) / 2);
        return Math.abs(T.delta(q.s, s)) < 0.05 && Math.abs(q.d - d) < 0.05;
      }),
    );
  for (const q of T.rootTrees) {
    assert.ok(T.treeHit(q.x, q.z));
    assert.ok(Math.abs(q.d) > T.width(q.s) + 0.8);
  }
  const f = feat('roots', 1),
    go = (off, env) => {
      let low = 100,
        up = 0;
      const r = at(f.s0 + 1, 5, { d: T.line(f.s0 + 1) + off });
      run(
        r,
        4,
        (q) => {
          low = Math.min(low, q.balance);
          for (const e of [FRAME.a]) {
            const x = q.x + Math.sin(q.yaw) * e,
              z = q.z + Math.cos(q.yaw) * e;
            up = Math.max(up, T.overRoots(x, z, q.yaw, q.s + e) - T.ground(x, z, q.s + e));
          }
          const s = q.s + 3,
            p = T.at(s, clamp(T.line(s) + off, -T.width(s) + 0.4, T.width(s) - 0.4));
          return {
            steer: clamp(
              Math.atan2(
                Math.sin(Math.atan2(p.x - q.x, p.z - q.z) - q.yaw),
                Math.cos(Math.atan2(p.x - q.x, p.z - q.z) - q.yaw),
              ) * 3,
              -1,
              1,
            ),
            pedal: q.v < 5,
          };
        },
        env,
        (q) => q.s > f.s1 - 1 || q.state !== 'ride',
      );
      return { low: +low.toFixed(0), up: +(up * 100).toFixed(1) };
    };
  const line = go(0, WET),
    off = T.line(f.s0 + 8) > 0 ? go(-1, WET) : go(1, WET);
  console.log('   race line', JSON.stringify(line), 'beside it', JSON.stringify(off));
  assert.ok(line.low > off.low + 8);
  assert.ok(line.up < off.up);
});
test('riding side by side is not a fight, leaning in is', () => {
  const go = (steer) => {
    const m = at(20, 6, { d: -0.5 }),
      p = new Rival(T, { s: 20, d: 0.3, skill: 1, name: 'x', rng: () => 0.5 });
    let n = 0;
    for (let i = 0; i < 4 / DT; i++) {
      const e = Math.atan2(Math.sin(T.at(m.s).th - m.yaw), Math.cos(T.at(m.s).th - m.yaw));
      m.step(DT, { pedal: m.v < 6, steer: clamp(e * 3 + steer, -1, 1) }, DRY);
      p.v = m.v;
      p.s = m.s;
      p.step(DT, DRY, 9, 9, [m]);
      contact(m, p, DT);
      n += m.events.splice(0).filter((e) => e.type === 'shoulder').length;
    }
    return n;
  };
  const calm = go(0),
    lean = go(0.5);
  console.log('   shoulder bumps in 4 s: riding along', calm, 'leaning in', lean);
  assert.equal(calm, 0);
  assert.ok(lean >= 1 && lean <= 5);
});
test('sharp rocks cut tyres at speed, rarely when creeping, and never stand on the clean line', () => {
  const sharp = T.rocks.filter((k) => k.sharp);
  assert.ok(sharp.length >= 8);
  for (const k of sharp) assert.ok(Math.abs(k.d - T.line(k.s)) > k.r + 0.4);
  const flats = (v, setup) => {
    let n = 0;
    for (let j = 0; j < 4; j++)
      sharp.forEach((k, i) => {
        const r = at(k.s - 1.4, v, { d: k.d, rng: makeRng(i + j * 50), setup });
        r.yaw = Math.atan2(k.x - r.x, k.z - r.z);
        if (has(run(r, 0.5, {}), 'cut')) n++;
      });
    return n / sharp.length / 4;
  };
  const slow = flats(1.8),
    mid = flats(5),
    fast = flats(9),
    soft = flats(5, { barF: 1.2, barR: 1.2 }),
    hard = flats(5, { barF: 2.6, barR: 2.6 });
  console.log(
    `   ${sharp.length} sharp rocks, flats: creeping ${slow.toFixed(2)}, 18 km/h ${mid.toFixed(2)}, 32 km/h ${fast.toFixed(2)}, soft ${soft.toFixed(2)}, hard ${hard.toFixed(2)}`,
  );
  assert.equal(slow, 0);
  assert.ok(mid > 0.15 && fast > mid && soft > hard);
});
test('forks: Socks is the more efficient, Kitty the more plush, on every bike', () => {
  for (const bike of ['hardtail', 'full', 'enduro', 'dh']) {
    const k = makeSetup({ bike, shock: 'kitty' }),
      s = makeSetup({ bike, shock: 'socks' }),
      a = ratings({ bike, shock: 'kitty' }),
      b = ratings({ bike, shock: 'socks' });
    assert.ok(s.power > k.power && s.sprint > k.sprint && s.rough > k.rough, bike);
    assert.ok(b.pedal > a.pedal && a.rough > b.rough, bike + JSON.stringify([a, b]));
  }
  assert.deepEqual(makeSetup({ shock: 'nonsense' }).power, makeSetup({}).power);
});
test('losing balance: a fresh rider often saves it, a tired one seldom, never twice in a row, and never after a brutal landing', () => {
  const go = (stamina, times = 1) => {
    let kept = 0,
      both = 0;
    for (let i = 0; i < 60; i++) {
      const r = at(30 + i * 1.7, 6);
      r.stamina = stamina;
      r.time = i * 0.37;
      r.balance = -9;
      r.step(DT, {}, DRY);
      const ok = r.state === 'ride';
      kept += ok;
      if (ok && times > 1) {
        for (let k = 0; k < 1 / DT; k++) r.step(DT, {}, DRY);
        r.grace = 0;
        r.balance = -9;
        r.step(DT, {}, DRY);
        both += r.state === 'ride';
      }
    }
    return [kept / 60, both / 60];
  };
  const [fresh, twice] = go(100, 2),
    [tired] = go(0);
  console.log(
    '   saves: fresh',
    fresh.toFixed(2),
    'tired',
    tired.toFixed(2),
    'twice within a second',
    twice.toFixed(2),
  );
  assert.ok(fresh > 0.4 && fresh < 0.95 && tired < fresh && twice < 0.15);
  const r = at(30, 6);
  r.fight('landed flat and hard', false, 2);
  assert.equal(r.state, 'crash');
});
test('a wheel to follow saves energy, being alone does not', () => {
  const me = at(20, 7),
    o = { s: 21.5, d: 0, v: 7 };
  assert.ok(shelter(me, [o]) > 0.2);
  assert.equal(shelter(me, [{ ...o, s: 30 }]), 0);
  assert.equal(shelter(me, [{ ...o, s: 18 }]), 0);
  assert.equal(shelter(me, [{ ...o, d: 1.2 }]), 0);
  const go = (draft) => {
    const r = at(20, 11);
    run(r, 3, (q) => {
      q.draft = draft;
      return { steer: autopilot(q, DRY).steer };
    });
    return r.v;
  };
  assert.ok(go(0.3) > go(0));
});
test('seat post: the dropper weighs more, the fixed one makes fast descents hard', () => {
  const S = makeSetup;
  assert.ok(S({}).kg > S({ post: 'fixed' }).kg + 0.4);
  const V = new Track(COURSES.andorra);
  const go = (post, pace) => {
    const r = new Rider(V, { s: 0, laps: 1, rng: makeRng(1), setup: { post } });
    let lost = 0,
      n = 0;
    const falls = run(
      r,
      400,
      (q) => {
        lost += 100 - q.balance;
        n++;
        return autopilot(q, DRY, pace);
      },
      DRY,
      (q) => q.finished,
    ).filter((e) => e.type === 'crash' || e.type === 'save').length;
    return { falls, lost: lost / n };
  };
  const a = [0.85, 1, 1.15].map((p) => go('dropper', p)),
    b = [0.85, 1, 1.15].map((p) => go('fixed', p));
  const say = (l) => l.map((o) => `${o.falls} falls, ${o.lost.toFixed(1)} balance lost`).join(' / ');
  console.log('   easy / normal / fast pace: dropper', say(a), '; fixed', say(b));
  assert.equal(a[0].falls + b[0].falls, 0);
  assert.ok(b[1].lost > a[1].lost * 3 && b[2].lost > a[2].lost * 3 && b[2].falls >= a[2].falls);
});

test('downhill help keeps a rider who never brakes out of trouble, and Shift or a climb switches it off', () => {
  const falls = (help) => {
    let n = 0;
    for (let k = 1; k <= 4; k++) {
      const r = new Rider(T, { s: 0, rng: makeRng(k), laps: 1 }),
        env = { wet: 0, heat: 1 };
      r.help = help;
      let st = 0;
      for (let i = 0; i < 420 / DT && !r.finished; i++) {
        if (i % 18 === 0)
          st = Math.max(-1, Math.min(1, autopilot(r, env, 1).steer * 1.15 + Math.sin(i * 0.004 + k) * 0.12));
        r.autoShift(DT, true);
        r.step(DT, { pedal: true, steer: st }, env);
        r.events.length = 0;
      }
      assert.ok(r.finished);
      n += r.crashes;
    }
    return n;
  };
  const alone = falls(false),
    helped = falls(true);
  console.log(`downhill help: ${alone} falls without, ${helped} with`);
  assert.ok(helped <= 2 && helped < alone / 2);
  let down = 0,
    up = 0;
  for (let s = 0; s < T.L; s += 5) {
    const r = new Rider(T, { s });
    r.help = true;
    r.v = 14;
    const e = r._ease({ wet: 0 }, true);
    let climb = true;
    for (let o = -20; o < 20; o += 2) climb &&= T.samp(T.py, s + o + 2) > T.samp(T.py, s + o);
    if (climb) up = Math.max(up, e);
    else down = Math.max(down, e);
    r.sprinting = r.pressing = true;
    assert.equal(r._ease({ wet: 0 }, true), 0);
  }
  assert.equal(up, 0);
  assert.equal(down, 1);
});

test('downhill help has a middle level', () => {
  const ease = (help, v) => {
    let n = 0;
    for (let s = 0; s < T.L; s += 5) {
      const r = new Rider(T, { s });
      r.help = help;
      r.v = v;
      n += r._ease({ wet: 0 }, true);
    }
    return n;
  };
  const [off, bit, full] = [0, 0.5, 1].map((h) => ease(h, 9));
  console.log(`help: ${off} / ${bit.toFixed(1)} / ${full.toFixed(1)}`);
  assert.equal(off, 0);
  assert.ok(bit > 0 && bit < full * 0.6);
});

test('separate brakes: the front stops harder, the rear lets go in a turn, and the front alone bites on a steep descent', () => {
  let flat = 0,
    best = 1;
  for (let s = 5; s < T.L - 40; s += 2) {
    let m = 0;
    for (let o = 0; o < 24; o += 2)
      m += Math.abs(T.samp(T.py, s + o + 2) - T.samp(T.py, s + o)) + Math.abs(T.samp(T.k, s + o)) * 4;
    if (T.features.some((f) => f.s1 > s - 3 && f.s0 < s + 28)) m += 9;
    if (!flat || m < best) {
      best = m;
      flat = s;
    }
  }
  const stop = (inp) => {
    const r = at(flat, 9);
    r.d = 0;
    let m = 0;
    for (let i = 0; i < 6 / DT && r.v > 0.5; i++) {
      m += r.v * DT;
      r.step(DT, inp, DRY);
    }
    return m;
  };
  const both = stop({ brake: true }),
    two = stop({ brakeF: true, brakeR: true }),
    f = stop({ brakeF: true }),
    b = stop({ brakeR: true });
  console.log(
    `stopping from 9 m/s: one key ${both.toFixed(1)}, S+X ${two.toFixed(1)}, front ${f.toFixed(1)}, rear ${b.toFixed(1)} m`,
  );
  assert.ok(two < both * 1.25 && two < f && f < b);
  const turn = (inp) => {
    const r = at(flat, 9);
    let slide = 0,
      front = 0;
    run(r, 0.9, (q) => {
      slide = Math.max(slide, Math.abs(q.vl));
      front = Math.max(front, q.slipF);
      return { steer: 1, ...inp }; // full lock at once, which the arrow keys no longer give
    });
    return { slide, front };
  };
  const calm = turn({}),
    tail = turn({ brakeR: true }),
    nose = turn({ brakeF: true });
  console.log(
    'turning: tail',
    calm.slide.toFixed(2),
    '->',
    tail.slide.toFixed(2),
    ' front',
    calm.front.toFixed(2),
    '->',
    nose.front.toFixed(2),
  );
  assert.ok(tail.slide > calm.slide && nose.front > calm.front);
  const V = new Track(COURSES.lenzer),
    hills = [];
  for (let s = 5; s < V.L - 30; s += 2)
    if (
      !V.features.some(
        (q) => ['drop', 'jump', 'double', 'steps', 'rocks'].includes(q.type) && q.s1 > s - 3 && q.s0 < s + 16,
      )
    )
      hills.push([V.samp(V.py, s) - V.samp(V.py, s + 10), s]);
  hills.sort((a, b) => b[0] - a[0]);
  const low = (s, inp) => {
    const r = new Rider(V, { s, rng: makeRng(1) });
    r.v = 8;
    let n = 100,
      peak = 0;
    for (let i = 0; i < 1.2 / DT; i++) {
      r.step(DT, inp, DRY);
      n = Math.min(n, r.balance);
      peak = Math.max(peak, r.endo);
    }
    return [n, peak];
  };
  const all = hills.slice(0, 8).map(([, s]) => [low(s, { brakeF: true }), low(s, { brake: true })]),
    sum = (f) => all.reduce((a, q) => a + f(q), 0) / all.length,
    a = sum((q) => q[0][0]),
    c = sum((q) => q[1][0]),
    p = Math.max(...all.map((q) => q[0][1]));
  console.log(
    'steepest',
    (hills[0][0] * 10).toFixed(0) + '%: balance',
    a.toFixed(0),
    'front only,',
    c.toFixed(0),
    'one key, endo',
    p.toFixed(2),
  );
  assert.ok(p > 0.2 && a < c - 2);
});

test('after a fall: lie there, get up, fetch the bike, run it back to the trail and jump on', () => {
  for (const d of [0, 6]) {
    const r = at(20, 6),
      seen = [];
    if (d) {
      const p = T.at(20, d);
      r.x = p.x;
      r.z = p.z;
      r.d = d;
    }
    r.crash('test');
    let t = 0,
      back = null;
    const log = run(
      r,
      12,
      (q) => {
        t += DT;
        if (q.stage && seen.at(-1) !== q.stage) {
          if (q.stage === 'jump') back = Math.abs(q.d);
          seen.push(q.stage);
        }
        return {};
      },
      DRY,
      (q) => q.state === 'ride' && t > 1,
    );
    console.log('   fell', d, 'm off the line: riding again after', t.toFixed(1), 's');
    assert.deepEqual(seen, ['tumble', 'rise', 'fetch', 'run', 'jump']);
    assert.ok(has(log, 'remount') && back < T.width(r.s) && r.v > 1.5);
    assert.ok(d ? t > TIMES.crash && t < 8 : t <= TIMES.crash);
  }
  const q = new Rival(T, { s: 30, d: 0, skill: 1, rng: () => 0.9 });
  q.state = 'crash';
  q.stateT = 0;
  let t = 0;
  while (q.state === 'crash' && t < 9) {
    q.step(DT, DRY, 20 + t, 2, []);
    t += DT;
  }
  assert.ok(t > 3.5 && t < 5 && !q.stage);
});

test('a puncture or chain can be fixed on the spot, slower than in a tech zone, and the work done counts', () => {
  for (const kind of ['front', 'chain']) {
    const r = at(20, 6),
      clock = (inp, stop) => {
        let t = 0;
        while (t < 30 && !stop(r)) {
          r.step(DT, inp, DRY);
          t += DT;
        }
        return t;
      };
    kind === 'chain' ? r.snapChain() : r.puncture(kind);
    clock({ pedal: true }, (q) => q.stateT > 1);
    assert.ok(!r.mending && r.v > 1, 'runs on');
    clock({}, (q) => q.mend > 4);
    assert.ok(r.mending && r.v === 0);
    clock({ pedal: true }, (q) => q.v > 2);
    assert.ok(!r.mending && r.mend > 4 && r.state === 'run');
    r.events.length = 0;
    const t = clock({}, (q) => q.state === 'ride');
    console.log('  ', kind, 'the last part took', t.toFixed(1), 's of', mendTime(r));
    assert.ok(has(r.events, 'fixed') && has(r.events, 'remount') && r.v > 1 && r.crashes === 0);
    assert.ok(t < mendTime(r) && mendTime(r) > TIMES.service * 1.5);
  }
});

test('nothing is drawn with per-copy colours, which some browsers lose and paint black', async () => {
  const { readdirSync, readFileSync } = await import('node:fs'),
    dir = new URL('../src/', import.meta.url);
  for (const f of readdirSync(dir).filter((f) => f.endsWith('.js')))
    assert.ok(!/new THREE\.InstancedMesh/.test(readFileSync(new URL(f, dir), 'utf8')), f);
  const { Swarm } = await import('../src/swarm.js'),
    THREE = await import('three'),
    m = new Swarm(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial(), 3);
  m.setMatrixAt(1, new THREE.Matrix4().makeTranslation(5, 0, 0));
  m.setColorAt(1, new THREE.Color(1, 0.5, 0));
  const p = m.geometry.attributes.position,
    c = m.geometry.attributes.color;
  assert.equal(m.geometry.drawRange.count, Infinity);
  m.show(2);
  assert.equal(m.geometry.drawRange.count, 72);
  assert.ok(p.getX(36) > 4 && p.getX(0) === 0 && c.getX(36) === 1 && c.getY(71) === 0.5 && c.getX(72) === 0);
});

test('every choice in the garage redraws the bike in the lobby', async () => {
  const { readFileSync } = await import('node:fs'),
    read = (f) => readFileSync(new URL('../src/' + f, import.meta.url), 'utf8'),
    html = read('index.html'),
    list = read('main.js').match(/if \(\[([^\]]+)\]\.includes\(k\)\) garage\(true\)/)[1];
  for (const k of ['bike', 'front', 'rear', 'susp', 'shock', 'post']) {
    assert.ok(html.includes(`data-opt="${k}"`), k);
    assert.ok(list.includes(`'${k}'`), k);
  }
});
test('sound levels are set as events, because Firefox starts from full volume after a plain .value = 0', async () => {
  const { readFileSync } = await import('node:fs'),
    src = readFileSync(new URL('../src/audio.js', import.meta.url), 'utf8');
  assert.ok(!/gain\.value = (0(?![.\d])|this)/.test(src));
});

test('off the line: everyone sprints for the front, then settles, and it costs them', () => {
  const go = (punch, eager = 0.5) => {
    const r = new Rival(T, { s: 0, d: 0, skill: 1, punch, rng: () => 0.5 });
    r.eager = eager;
    let t = 0,
      on = 0,
      low = 100;
    while (t < 20) {
      t += DT;
      r.step(DT, DRY, t, 3, []);
      if (r.sprinting) on += DT;
      low = Math.min(low, r.stamina);
    }
    return { on, low, dist: r.dist, energy: r.energy, still: r.sprinting };
  };
  const calm = go(0),
    keen = go(1),
    patient = go(1, 0),
    easy = go(0.4);
  assert.ok(easy.on > 2 && easy.on < keen.on * 0.6);
  assert.equal(calm.on, 0);
  assert.ok(keen.on > 5 && keen.on < 14 && !keen.still);
  assert.ok(patient.on < keen.on);
  assert.ok(keen.dist > calm.dist + 8);
  assert.ok(keen.low < calm.low - 20 && keen.energy < calm.energy);
});

test('space hops the bike off the ground, once at a time, and higher when fresh', () => {
  const T = new Track(COURSES.loam),
    jump = (stamina) => {
      const r = new Rider(T, { rng: makeRng(3), laps: 1 });
      r.v = 6;
      for (let i = 0; i < 30; i++) r.step(DT, { pedal: true }, DRY);
      r.stamina = stamina;
      const before = r.stamina;
      assert.ok(r.hop());
      assert.equal(r.hop(), false);
      let top = 0,
        up = 0;
      for (let i = 0; i < 90; i++) {
        r.step(DT, {}, DRY);
        const h = r.y - T.ground(r.x, r.z, r.s);
        top = Math.max(top, h);
        if (r.air) up += DT;
      }
      assert.equal(r.state, 'ride');
      assert.ok(r.stamina < 100);
      return { top, up, before };
    };
  const fresh = jump(100),
    tired = jump(3);
  console.log(`   hop ${fresh.top.toFixed(2)} m, ${fresh.up.toFixed(2)} s; tired ${tired.top.toFixed(2)} m`);
  assert.ok(fresh.top > 0.18 && fresh.top < 0.4);
  assert.ok(tired.top < fresh.top * 0.7);
});
test('each kind of race has its own bike, more forgiving the steeper it gets', () => {
  const race = makeSetup({}),
    four = makeSetup(bikeFor('four', {})),
    down = makeSetup(bikeFor('down', { bike: 'hardtail', front: 'slick' }));
  assert.equal(four.bike, 'enduro');
  assert.equal(down.bike, 'dh');
  assert.equal(down.front, 'dry');
  assert.equal(bikeFor('xco', { bike: 'hardtail' }).bike, 'hardtail');
  assert.ok(down.travF > four.travF && four.travF > race.travF);
  assert.ok(down.rough < four.rough && four.rough < race.rough);
  assert.ok(down.mass > four.mass && four.mass > race.mass);
  assert.ok(makeSetup(bikeFor('down', {})).puncture < race.puncture * 0.6);
});

test('realism: tucking in is faster than sitting up, and the packed line grips better than loose stones', async () => {
  const { DRAG, packed } = await import('../src/physics.js'),
    T = new Track(COURSES.loam);
  assert.ok(DRAG.tuck < DRAG.sit && DRAG.sit < DRAG.sprint);
  let mid = 0,
    edge = 0,
    n = 0;
  for (let s = 10; s < T.L; s += 7) {
    if (Math.abs(T.samp(T.berm, s)) > 0.05) continue;
    n++;
    mid += packed(T, s, 0);
    edge += packed(T, s, T.width(s) * 0.95);
  }
  assert.ok(n > 20 && mid / n > 0.75 && edge / n < 0.3, `middle ${mid / n}, edge ${edge / n}`);
});
test('realism: dragging the brakes down a long hill cooks them, and they recover', () => {
  const T = new Track(COURSES.fortwilliam),
    E = { heat: 0.7, wet: 0 },
    r = new Rider(T, { s: 5, laps: 1, rng: makeRng(1) });
  let top = 0;
  for (let t = 0; t < 60; t += DT) {
    r.v = 9;
    r.d = 0;
    const p = T.at(r.s, 0);
    r.x = p.x;
    r.z = p.z;
    r.yaw = p.th;
    r.vl = 0;
    r.balance = 100;
    r.grace = 9;
    r.step(DT, { brake: true }, E);
    if (r.state !== 'ride') {
      r.state = 'ride';
      r.evac = false;
    }
    top = Math.max(top, r.fade);
    if (T.L - r.s < 80) break;
  }
  assert.ok(top > 0.08, `faded by ${top}`);
  assert.ok(top <= 0.41);
  const hot = r.heat;
  r.state = 'ride';
  for (let t = 0; t < 6; t += DT) {
    r.v = 9;
    r.balance = 100;
    r.grace = 9;
    r.step(DT, {}, E);
  }
  assert.ok(r.heat < hot, 'cools when released');
});

test('cross-country tactics: together in the first half, attacks only in the second, and a race that ends well apart', () => {
  const V = new Track(COURSES.loam);
  let close = 0,
    attacks = 0,
    early = 0,
    spread = 0,
    falls = 0;
  for (let seed = 1; seed <= 2; seed++) {
    const R = [1.1, -1.6, 1.6, 0.4, -1.1, -0.4, 1.6].map(
        (d, i) =>
          new Rival(V, {
            s: i < 3 ? -3 : -6.2,
            d,
            skill: 1.06 - 0.03 * i,
            punch: 0.8,
            name: 'r' + i,
            rng: makeRng(seed * 100 + i),
          }),
      ),
      lap = R.map(() => null);
    let t = 0;
    while (t < 620 && R.some((r) => r.finishTime == null)) {
      t += DT;
      for (const r of R) {
        const was = r.state;
        r.step(DT, DRY, t, 2, R);
        if (was !== 'crash' && r.state === 'crash') falls++;
        if (r.news === 'attacks') {
          attacks++;
          if (r.dist < V.L) early++;
        }
        r.news = null;
      }
      rub(R, DT, t < 6);
      R.forEach((r, i) => {
        if (lap[i] == null && r.dist > V.L) lap[i] = t;
      });
    }
    const a = [...lap].sort((x, y) => x - y),
      f = R.map((r) => r.finishTime).sort((x, y) => x - y);
    if (a[3] - a[0] < 10) close++;
    spread += f[6] - f[0];
    assert.ok(f[6] < 500);
  }
  assert.equal(close, 2);
  assert.ok(attacks >= 4 && early === 0, `${attacks} attacks, ${early} early`);
  assert.ok(spread / 2 > 18);
  assert.ok(falls <= 3);
});
test('nobody plays tactics in downhill, 4-cross or practice', () => {
  for (const id of ['leogang', 'fourcross', 'practice']) {
    const V = new Track(COURSES[id]),
      R = [0, 0.8, -0.8].map((d, i) => new Rival(V, { s: -i, d, skill: 1, name: 'x' + i, rng: makeRng(i + 1) }));
    for (let t = 0; t < 40; t += DT)
      for (const r of R) {
        r.step(DT, DRY, t, 1, R);
        assert.ok(!r.patient && !r.dig && r.pace === 1);
      }
  }
});

test('plants stand on the ground that is drawn: next to the trail, on its shoulder and where two stretches run side by side', () => {
  for (const id of ['valdisole', 'lenzer']) {
    const V = new Track(COURSES[id]),
      r = makeRng(5);
    let other = 0;
    for (let i = 0; i < 4000; i++) {
      const s = r() * V.L,
        d = (r() < 0.5 ? -1 : 1) * (V.width(s) + 0.2 + r() * 12);
      if (V.deck(s) > 0.05 || V.samp(V.bridgeM, s) > 0.1) continue;
      const p = V.at(s, d),
        n = V.nearest(p.x, p.z),
        y = V.drawn(p.x, p.z, { s, d });
      if (Math.abs(n.d) < Math.abs(d) - 1.5) other++;
      if (V.deck(n.s) > 0.05) continue;
      assert.ok(Math.abs(y - V.drawn(p.x, p.z)) < 0.45, `${id} ${s.toFixed(0)} ${d.toFixed(1)}`);
    }
    assert.ok(other > 5);
  }
});
