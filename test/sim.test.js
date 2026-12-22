import test from 'node:test';
import assert from 'node:assert/strict';
import { Track, makeRng, clamp } from '../src/track.js';
import { COURSES } from '../src/courses.js';
import { makeSetup, GEO } from '../src/setup.js';
import { LINES } from '../src/lines.js';
import { JOY, mendTime, celebrate, rub, shelter, Rider, Rival, autopilot, contact, DT, TIMES, FRAME } from '../src/physics.js';

const T = new Track(), DRY = { wet: 0, heat: 1 }, WET = { wet: 1, heat: 1 };
const at = (s, v, o = {}) => { const r = new Rider(T, { s, rng: makeRng(1), laps: 1, ...o }); r.v = v; return r; };
const run = (r, sec, inp, env = DRY, stop) => { const log = []; for (let i = 0; i < sec / DT && !(stop && stop(r)); i++) { r.step(DT, typeof inp === 'function' ? inp(r) : inp, env); log.push(...r.events.splice(0)); } return log; };
const has = (log, t) => log.some((e) => e.type === t);
const feat = (t, n = 0) => T.features.filter((f) => f.type === t)[n];

test('careful riding completes a dry lap without falling', () => {
  const r = at(0, 0), log = run(r, 400, (q) => autopilot(q, DRY, .92), DRY, (q) => q.finished);
  console.log('   dry lap', r.time.toFixed(1), 'crashes', r.crashes, 'punct', r.punctures, 'energy', r.energy.toFixed(0), 'air', r.bestAir.toFixed(2), log.filter((e) => e.why).map((e) => e.why));
  assert.ok(r.finished); assert.equal(r.crashes, 0); assert.equal(r.punctures, 0); assert.ok(r.time > 100 && r.time < 260);
  assert.ok(r.energy < 95); assert.ok(r.bestAir > .3);
});
test('careful riding survives the wet', () => {
  const r = at(0, 0); run(r, 400, (q) => autopilot(q, WET, .85), WET, (q) => q.finished);
  console.log('   wet lap', r.time.toFixed(1), 'crashes', r.crashes, 'punct', r.punctures); assert.ok(r.finished); assert.ok(r.crashes <= 1);
});
test('reckless riding crashes', () => {
  const r = at(0, 0, { laps: 2 }); run(r, 600, (q) => ({ ...autopilot(q, DRY, 1), pedal: true, sprint: q.stamina > 40, brake: false }), DRY, (q) => q.finished);
  console.log('   reckless crashes', r.crashes, 'punct', r.punctures); assert.ok(r.crashes + r.punctures >= 2);
});
test('roots: fine dry, a crash when fast and wet, rideable when slow and wet', () => {
  const f = feat('roots', 1), go = (env, v) => { const r = at(f.s0 - 2, v); return run(r, 14, (q) => ({ ...autopilot(q, env, 2), pedal: q.v < v, brake: q.v > v + .5 }), env, (q) => q.s > f.s1); };
  assert.ok(!has(go(DRY, 8), 'crash')); assert.ok(has(go(WET, 9), 'crash')); assert.ok(!has(go(WET, 4), 'crash'));
});
test('big drops: the safe line rolls, the sheer line hurts, and crawling off it ends badly', () => {
  for (const f of T.features.filter((q) => q.type === 'drop')) {
    const go = (side, v) => { const d = side * f.safe * 1.45, r = at(f.s1 - 5, v, { d }); let low = 100; const log = run(r, 8, (q) => { low = Math.min(low, q.balance); const g = T.at(q.s + 2 + q.v * .4, d), e = Math.atan2(Math.sin(Math.atan2(g.x - q.x, g.z - q.z) - q.yaw), Math.cos(Math.atan2(g.x - q.x, g.z - q.z) - q.yaw)); return { steer: Math.max(-1, Math.min(1, e * 3)), pedal: q.v < v, brake: q.v > v + .5 }; }, DRY, (q) => T.delta(q.s, f.s1) > 12 || q.state === 'crash'); return { low, crash: has(log, 'crash') }; };
    const safe = go(1, 6), sheer = go(-1, 6), slow = go(-1, 2.5); assert.ok(!safe.crash && safe.low > 90); assert.ok(!sheer.crash && sheer.low < 75); assert.ok(slow.crash);
  }
});
test('riding off the boardwalk or the exposed ridge is a crash', () => {
  const b = feat('bridge'), e = feat('edge'); const off = (s, side) => { const r = at(s, 6); r.yaw += side * .9; return run(r, 2, {}); };
  assert.match(off(b.s0 + 8, 1).find((q) => q.type === 'crash').why, /boardwalk/); assert.match(off(e.s0 + 12, e.side).find((q) => q.type === 'crash').why, /edge/);
});
test('hitting a big rock squarely at speed punctures; glancing slowly does not', () => {
  const big = T.rocks.filter((k) => k.r > .45 && !T.rocks.some((o) => o.sharp && Math.hypot(o.x - k.x, o.z - k.z) < 3)); let fast = 0, slow = 0;
  big.forEach((k, i) => { for (const v of [10, 3.5]) { const r = at(k.s - 1.6, v, { d: k.d, rng: makeRng(i) }); r.yaw = Math.atan2(k.x - r.x, k.z - r.z); const l = run(r, .5, {}); if (has(l, 'puncture')) v === 10 ? fast++ : slow++; } });
  console.log(`   punctures: fast ${fast}/${big.length}, slow ${slow}`); assert.ok(fast > big.length * .25); assert.equal(slow, 0);
});
test('puncture means running to the tech zone and a timed wheel change', () => {
  const z = T.zones[1], r = at(z.s0 - 30, 6); r.puncture(); let log = run(r, 30, (q) => ({ ...autopilot(q, DRY), pedal: true, brake: false }), DRY, (q) => q.state === 'service');
  assert.equal(r.state, 'service'); log = run(r, TIMES.service - .2, {}); assert.equal(r.state, 'service'); log = run(r, .4, {}); assert.ok(has(log, 'fixed')); assert.equal(r.state, 'ride');
});
test('gears: easy gear climbs, hard gear bogs, easy gear spins out on the flat', () => {
  const c = (g) => { const r = at(T.sAt(4.2), 3); run(r, 8, (q) => { q.gear = g; return { steer: autopilot(q, DRY).steer, pedal: true }; }); return r.v; };
  console.log('   climb v by gear', [0, 2, 4, 6, 8, 11].map((g) => c(g).toFixed(1)).join(' ')); assert.ok(c(3) > c(11) + 1.5);
  const f = (g) => { const r = at(0, 0); r.gear = g; run(r, 7, { pedal: true }); return r.v; }; assert.ok(f(5) > f(0) + 2);
});
test('sprint is faster but drains stamina, stamina recovers, energy only falls', () => {
  const a = at(0, 5), b = at(0, 5); a.gear = b.gear = 8; run(a, 4, { pedal: true }); run(b, 4, { pedal: true, sprint: true }); assert.ok(b.v > a.v + .8); assert.ok(b.stamina < a.stamina - 25); assert.ok(b.energy < a.energy);
  const st = b.stamina, en = b.energy; run(b, 5, {}); assert.ok(b.stamina > st + 10); assert.ok(b.energy <= en); assert.ok(b.stamina <= b.energy);
});
test('water only fills the water level, food only fills the energy reserve', () => {
  const r = at(0, 4); r.energy = 40; r.stamina = 20; r.water = 30; r.pedalling = true; const c = at(0, 4); Object.assign(c, { energy: 40, stamina: 20, water: 30 });
  r.drink(); run(r, 2, {}); run(c, 2, {}); assert.ok(r.water > 55); assert.ok(Math.abs(r.energy - c.energy) < .1 && Math.abs(r.stamina - c.stamina) < .5); assert.equal(r.sips, 2);
  const w = r.water; r.eat(); run(r, 8, {}); assert.ok(r.energy > 60); assert.ok(r.water < w); assert.equal(r.snacks, 0);
});
test('stamina can never exceed the energy reserve and comes back through clever riding', () => {
  const go = (cad, o = {}) => { const r = at(0, 0); r.stamina = 20; for (let i = 0; i < 5 / DT; i++) { Object.assign(r, { pedalling: cad > 0, cadence: cad }, o); r._recover(DT, DRY); } return r.stamina - 20; };
  assert.ok(go(0) > go(85) + 10); assert.ok(go(85) > go(45) + 10); assert.ok(go(85) > go(120) + 10); assert.ok(go(85, { sprinting: true }) <= 0);
  const r = at(0, 0); r.energy = 35; run(r, 1, {}); assert.ok(r.stamina <= 35); run(r, 20, {}); assert.ok(r.stamina <= r.energy && r.stamina > 30);
});
test('hot sun dries the rider out faster, and running dry ruins power and steering', () => {
  const left = (heat) => { const r = at(0, 0); for (let i = 0; i < 60 / DT; i++) { r.pedalling = true; r.cadence = 85; r._recover(DT, { wet: 0, heat }); } return 100 - r.water; }; console.log('   water used in a minute: sun', left(1.2).toFixed(0), 'mild', left(1).toFixed(0), 'rain', left(.9).toFixed(0)); assert.ok(left(1.2) > left(.9) * 1.6);
  const go = (water) => { const r = at(4, 5); r.water = water; r.gear = 7; run(r, 5, (q) => { q.water = water; return { pedal: true, steer: 0 }; }); return r; }; assert.ok(go(100).v > go(0).v + 2);
  const turn = (water) => { const r = at(8, 5); r.water = water; run(r, .35, { steer: 1 }); return r.steer; }; assert.ok(turn(100) > turn(0) + .25);
  const log = run(Object.assign(at(0, 2), { water: 25.1 }), 60, { pedal: false }); assert.equal(log.filter((e) => e.type === 'thirsty').length, 1);
});
test('supplies are collected in the feed zone', () => {
  T.items.forEach((i) => (i.takenAt = -99)); const it = T.items[0], r = at(it.s - 6, 5, { d: it.d - .4 }); r.bottles = [0]; const l = run(r, 1.6, {}); assert.ok(has(l, 'pickup')); assert.ok(r.sips >= 3);
});
test('rivals ride a lap at a sensible pace', () => {
  const o = [.85, 1, 1.15].map((skill, i) => new Rival(T, { s: -3 * i, d: 0, skill, rng: () => .9 })); let t = 0; while (o.some((r) => r.finishTime == null) && t < 400) { t += DT; o.forEach((r) => r.step(DT, DRY, t, 1, o)); }
  console.log('   rival laps', o.map((r) => r.finishTime?.toFixed(1)).join(' ')); assert.ok(o.every((r) => r.finishTime > 90 && r.finishTime < 260)); assert.ok(o[2].finishTime < o[0].finishTime);
});
test('the wheel change happens inside the zone, clear of the hand-ups', () => {
  for (const z of T.zones) { const r = at(z.s0 - 10, 3); r.puncture(); run(r, 20, (q) => ({ ...autopilot(q, DRY), pedal: true, brake: false }), DRY, (q) => q.state === 'service'); assert.equal(r.state, 'service'); assert.ok(r.s > z.s0 + 5 && r.s < z.s1); assert.ok(T.items.every((i) => Math.abs(T.delta(i.s, r.s)) > 1.5)); }
});
test('easy gears cost stamina and heart rate, hard gears cost energy', () => {
  const go = (cad) => { const r = at(0, 0); for (let i = 0; i < 12 / DT; i++) { Object.assign(r, { pedalling: true, cadence: cad, pitch: 0 }); r._recover(DT, DRY); } return r; }, spin = go(118), grind = go(40);
  assert.ok(spin.hr > grind.hr + 25); assert.ok(100 - grind.energy > (100 - spin.energy) * 1.8);
  const ride = (gear) => { const r = at(20, 5); run(r, 5, (q) => { q.gear = gear; q.v = 5; return { pedal: true, steer: 0 }; }); return r.stamina; }; assert.ok(ride(2) < ride(10) - 4);
});
test('staying in the red bonks the rider until the heart rate settles', () => {
  const r = at(0, 0); r.hr = 185; let log = []; for (let i = 0; i < 7 / DT; i++) { r.pedalling = r.sprinting = true; r.cadence = 110; r._recover(DT, DRY); } log = r.events.splice(0); assert.ok(has(log, 'bonk')); assert.ok(r.bonked);
  r.pedalling = r.sprinting = false; for (let i = 0; i < 12 / DT; i++) r._recover(DT, DRY); assert.ok(has(r.events, 'recovered')); assert.ok(!r.bonked);
});
test('an exhausted rider can restart anywhere on the course in the easiest gear', () => {
  for (let s = 2; s < T.L; s += 4) { const r = at(s, 0); r.gear = 0; r.energy = 5; run(r, 6, (q) => ({ steer: autopilot(q, DRY).steer, pedal: true })); assert.ok(Math.abs(r.dist - s) > 3 || r.crashes, `stuck at ${s} m`); }
});
test('bike setup: every choice is a trade-off', () => {
  const S = (o) => makeSetup(o), d = S({}); for (const k of ['roll', 'dry', 'wet', 'mud', 'rough', 'puncture', 'power']) assert.ok(Math.abs(d[k] - 1) < 1e-9); assert.ok(Math.abs(d.mass - 82) < 1e-9);
  const slick = S({ front: 'slick', rear: 'slick' }), knob = S({ front: 'knobby', rear: 'knobby' }); assert.ok(slick.roll < knob.roll && slick.kg < knob.kg && slick.wet < knob.wet * .7 && slick.dry < knob.dry && slick.puncture > knob.puncture);
  const soft = S({ bar: 1.2 }), firm = S({ bar: 2.4 }); assert.ok(soft.roll > firm.roll && soft.dry > firm.dry && soft.puncture > firm.puncture * 3 && soft.rough < firm.rough);
  const coast = (setup) => { const r = at(10, 9, { setup }); run(r, 4, (q) => ({ steer: autopilot(q, DRY).steer })); return r.v; }; assert.ok(coast({ front: 'slick', rear: 'slick' }) > coast({ front: 'knobby', rear: 'knobby' }) + .15);
});
test('even slicks can restart anywhere in the wet', () => {
  for (let s = 2; s < T.L; s += 6) { const r = at(s, 0, { setup: { bike: 'full', front: 'slick', rear: 'slick', bar: 2.4 } }); r.gear = 0; r.energy = 10; run(r, 7, (q) => ({ steer: autopilot(q, WET).steer, pedal: true }), WET); assert.ok(Math.abs(r.dist - s) > 3 || r.crashes, `stuck at ${s} m`); }
});
test('front and rear pressure act on their own wheel', () => {
  const S = makeSetup, softF = S({ barF: 1.2, barR: 2.4 }), softR = S({ barF: 2.4, barR: 1.2 });
  assert.ok(softF.dry > softR.dry); assert.ok(softR.drive.dry > softF.drive.dry); assert.ok(softF.frontShare > .9 && softR.frontShare < .3); assert.ok(softF.roll > .9 && softR.roll > .9);
  const wheels = (setup) => { const n = { front: 0, rear: 0 }; T.rocks.filter((k) => k.r > .42).forEach((k, i) => { const r = at(k.s - 1.6, 10, { d: k.d, rng: makeRng(i + 5), setup }); r.yaw = Math.atan2(k.x - r.x, k.z - r.z); run(r, .5, {}).forEach((e) => { if (e.type === 'puncture') n[e.wheel]++; }); }); return n; };
  const a = wheels({ barF: 1.2, barR: 2.4 }), b = wheels({ barF: 2.4, barR: 1.2 }); console.log('   flats, soft front', a, 'soft rear', b); assert.ok(a.front > a.rear * 4); assert.ok(b.rear > b.front);
});

// every venue has to be rideable, fair and free of dead ends
for (const [id, c] of Object.entries(COURSES)) if (id !== 'loam') {
  const V = new Track(c), on = (s, v, o = {}) => { const r = new Rider(V, { s, rng: makeRng(1), laps: 1, ...o }); r.v = v; return r; };
  test(`${id}: careful laps, dry and wet, and rivals finish`, () => {
    for (const [env, pace, max] of [[DRY, .92, 0], [WET, .85, 1]]) { const r = on(0, 0); run(r, 400, (q) => autopilot(q, env, pace), env, (q) => q.finished); console.log(`   ${id} ${env.wet ? 'wet' : 'dry'} ${r.time.toFixed(0)} s, crashes ${r.crashes}, punctures ${r.punctures}`); assert.ok(r.finished); assert.ok(r.crashes <= max); assert.ok(r.time > 120 && r.time < 320); }
    const o = [.8, 1, 1.15].map((skill, i) => new Rival(V, { s: -3 * i, d: 0, skill, rng: () => .9 })); let t = 0; while (o.some((r) => r.finishTime == null) && t < 400) { t += DT; o.forEach((r) => r.step(DT, DRY, t, 1, o)); } assert.ok(o.every((r) => r.finishTime < 320));
  });
  test(`${id}: loop never crowds itself and features do not overlap the feed zones`, () => {
    for (let i = 0; i < V.N; i += 3) for (let j = i + 45; j < V.N; j += 3) if (i + V.N - j >= 45) if (!V.crossings.some(([a, b]) => Math.abs(V.delta(i, a)) < 26 && Math.abs(V.delta(j, b)) < 26)) assert.ok(Math.hypot(V.px[i] - V.px[j], V.pz[i] - V.pz[j]) > 10.5, `${i} and ${j}`);
    assert.equal(V.flyovers.length, V.crossings.length);
    for (const f of V.flyovers) {
      const h = V.surf(f.over, 0) - V.surf(f.under, 0); assert.ok(h > 3, `only ${h.toFixed(1)} m under the bridge`);
      for (let s = f.s0 - 6; s < f.s1 + 6; s++) assert.ok(Math.abs(V.samp(V.py, s + 1) - V.samp(V.py, s)) < .27, `ramp too steep at ${s}`);
      for (const z of V.zones) assert.ok(V.delta(z.s0, f.s1) > -2 || V.delta(f.s0, z.s1) > -2, 'bridge in a feed zone');
      const p = V.at(f.under); assert.ok(Math.abs(V.ground(p.x, p.z, f.under) - V.surf(f.under, 0)) < .05); assert.ok(V.ground(p.x, p.z, f.over) - V.ground(p.x, p.z, f.under) > 2.5); // same spot, two levels
      const q = new Rider(V, { rng: () => .9 }); q.s = V.wrap(f.over - 3); q.dist = q.s; q.reset(); q.grace = 0; q.v = 6; for (let i = 0; i < 1.2 / DT; i++) { q.step(DT, { pedal: true, steer: 1 }, DRY); if (V.deck(q.s) > .5 && !q.air) assert.ok(q.y > V.surf(q.s, 0) - .6, 'fell off the bridge'); }
    }
    for (const z of V.zones) for (const f of V.features) if (f.type !== 'berms') assert.ok(f.s1 < z.s0 || f.s0 > z.s1, f.label);
    assert.equal(new Set(V.items.map((i) => i.zone)).size, 2);
  });
  test(`${id}: every drop has a safe side and a costly one`, () => {
    for (const f of V.features.filter((q) => q.type === 'drop')) { const go = (side, v) => { const d = side * f.safe * 1.4, r = on(f.s1 - 5, v, { d }); let low = 100; const log = run(r, 8, (q) => { low = Math.min(low, q.balance); const g = V.at(q.s + 2 + q.v * .4, d), e = Math.atan2(Math.sin(Math.atan2(g.x - q.x, g.z - q.z) - q.yaw), Math.cos(Math.atan2(g.x - q.x, g.z - q.z) - q.yaw)); return { steer: Math.max(-1, Math.min(1, e * 3)), pedal: q.v < v, brake: q.v > v + .5 }; }, DRY, (q) => V.delta(q.s, f.s1) > 9 || q.state === 'crash'); return { low, crash: has(log, 'crash') }; };
      const safe = go(1, 6), sheer = go(-1, 6), slow = go(-1, 2.5); const m = `${f.label} ${JSON.stringify([safe, sheer, slow])}`; assert.ok(!safe.crash && safe.low > 85, m); assert.ok(!sheer.crash && sheer.low < safe.low - 8, m); assert.ok(slow.crash, m); for (const v of [1.5, 3.5]) assert.ok(!go(1, v).crash, `${m} ramp at ${v}`); }
  });
  test(`${id}: no dead ends, even tired, on slicks, in the wet`, () => {
    for (let s = 2; s < V.L; s += 5) { const r = on(s, 0, { setup: { bike: 'full', front: 'slick', rear: 'slick', barF: 2.4, barR: 2.4 } }); r.gear = 0; r.energy = 5; run(r, 7, (q) => ({ steer: autopilot(q, WET).steer, pedal: true }), WET); assert.ok(Math.abs(r.dist - s) > 3 || r.crashes, `stuck at ${s} m`); }
  });
  test(`${id}: both tech zones change a wheel`, () => {
    for (const z of V.zones) { const r = on(z.s0 - 12, 3); r.puncture(); run(r, 25, (q) => ({ ...autopilot(q, DRY), pedal: true, brake: false }), DRY, (q) => q.state === 'service'); assert.equal(r.state, 'service'); }
  });
}

test('suspension types trade pedalling against rough ground', () => {
  const S = (susp, bike = 'full') => makeSetup({ susp, bike }), f = S('flex'), h = S('horst'), v = S('vpp');
  assert.ok(f.kg < h.kg && h.kg < v.kg); assert.ok(f.power * f.sprint > h.power * h.sprint && v.power * v.sprint > h.power * h.sprint); assert.ok(v.rough < h.rough && h.rough < f.rough);
  assert.ok(h.brake < v.brake && v.brake < f.brake && v.pedal > h.pedal); assert.equal(S('flex', 'hardtail').kg, S('vpp', 'hardtail').kg);
  const r = at(0, 5, { setup: { susp: 'flex' } }); const calm = r.rough; r.braking = true; assert.ok(r.rough > calm * 1.2);
});
test('every whole psi from 17 to 35 is its own setting', () => {
  const g = []; for (let p = 17; p <= 35; p++) g.push(makeSetup({ barF: p / 14.5038, barR: p / 14.5038 })); for (let i = 1; i < g.length; i++) assert.ok(g[i].roll < g[i - 1].roll && g[i].dry < g[i - 1].dry && g[i].puncture < g[i - 1].puncture);
});
test('puddles soak the brakes: they howl and barely bite, then clear', () => {
  const p = T.puddles.find((q) => Math.abs(T.samp(T.k, q.s)) < .01 && !T.inFeature('mud', q.s)), wet = at(p.s - 2, 8, { d: p.d }), log = run(wet, .5, {}, WET); assert.ok(has(log, 'splash')); assert.ok(wet.brakeWet > .9); assert.ok(!has(run(at(p.s - 2, 8, { d: p.d }), .5, {}, DRY), 'splash'));
  const stop = (w) => { const r = at(20, 9); r.brakeWet = w; let quiet = null, t = 0; while (r.v > .5 && t < 6) { r.step(DT, { brake: true }, WET); t += DT; if (quiet === null && r.squeal < .05) quiet = t; } return { t, quiet, m: r.dist - 20 }; }, a = stop(1), b = stop(0);
  console.log('   braking from 9 m/s: soaked', a.m.toFixed(1), 'm, howls', a.quiet.toFixed(2), 's; clear', b.m.toFixed(1), 'm'); assert.ok(a.m > b.m + 1.5); assert.ok(a.quiet > .4 && a.quiet < 2.5); assert.ok(b.quiet < .1);
});

test('slow corners use the bars, fast corners use the lean', () => {
  const go = (v) => { const r = at(8, v); run(r, .7, { steer: .8 }); return { lean: r.lean * 57.3, bars: Math.atan(1.4 * r.w / r.v) * 57.3 }; }, slow = go(1.8), fast = go(9);
  assert.ok(slow.lean < 12 && slow.bars > 20); assert.ok(fast.lean > 30 && fast.bars < 12);
});
test('in mud each tyre fails at its own end: slick rear spins and slides, slick front pushes wide', () => {
  const f = feat('mud'), go = (setup) => { const n = { spin: 0, front: 0, rear: 0 }; for (let k = 0; k < 6; k++) { const r = at(f.s0 - 6, 5, { setup, d: (k - 3) * .15, rng: makeRng(k) }); run(r, 12, (q) => { if (q.spinning) n.spin++; if (q.sliding) n[q.sliding]++; return { ...autopilot(q, WET), pedal: true, brake: false, steer: autopilot(q, WET).steer + Math.sin(q.time * 3 + k) * .35 }; }, WET, (q) => q.state !== 'ride' || T.delta(q.s, f.s1) > 3); } return n; };
  const base = go({}), rear = go({ rear: 'slick' }), front = go({ front: 'slick' }), grippy = go({ rear: 'knobby' }); console.log('   mud, steps of', 'default', base, 'slick rear', rear, 'slick front', front);
  assert.ok(rear.spin > base.spin * 2 + 50); assert.ok(rear.rear > base.rear); assert.ok(front.front > base.front + 50); assert.ok(grippy.spin <= base.spin);
});

test('venue courses keep the real outline', () => {
  for (const id of Object.keys(LINES)) { const V = new Track(COURSES[id]), P = LINES[id].split(' ').map((p) => p.split(',').map(Number)); assert.ok(COURSES[id].real); for (const [x, z] of P) assert.ok(V.px.some((X, i) => Math.hypot(X - x, V.pz[i] - z) < 1.2), `${id} ${x},${z}`); }
});
test('rivals: a hard hit takes both down, a slow one is a shoulder scrap', () => {
  const meet = (v, rv, ds, dd, o = {}) => { const m = at(20, v), p = T.at(20 + ds, dd), r = new Rival(T, { s: 20 + ds, d: dd, skill: 1, name: 'x', rng: () => .9 }); r.v = rv; Object.assign(m, o); let log = []; for (let i = 0; i < 1.2 / DT; i++) { m.step(DT, { pedal: true, steer: o.steer ?? 0 }, DRY); r.step(DT, DRY, 9, 9, [r]); contact(m, r, DT); log.push(...m.events.splice(0)); } return { m, r, log }; };
  const hard = meet(10, 3, 2.2, 0); assert.ok(has(hard.log, 'crash') && hard.r.state === 'crash'); assert.match(hard.log.find((e) => e.type === 'crash').why, /tangled/);
  const soft = meet(5, 5, .1, .4, { steer: .25 }); assert.ok(!has(soft.log, 'crash') && soft.r.state === 'ride'); assert.ok(has(soft.log, 'shoulder')); assert.ok(Math.abs(soft.r.d - soft.m.d) > .3); // never ride through each other
  const fast = meet(10, 10, .1, .4); assert.ok(!has(fast.log, 'crash')); // same speed side by side is still only shoulders
});
test('wheels: bikes never ride through each other, a light touch wobbles, a harder one drops the rider behind first', () => {
  const go = (v, rv, dd, o = {}) => { const m = at(20, v, { d: 0 }), q = new Rival(T, { s: 20 + (o.ds ?? 2.6), d: dd, skill: 1, name: 'x', rng: () => .9 }); let low = 100, rlow = 100, near = 9; const log = [], me = o.mirror ? q : m; if (o.mirror) { q.s = T.wrap(20 - 2.6); q.dist = q.s; q.d = dd; } m.yaw += o.yaw || 0;
    for (let i = 0; i < (o.sec || .8) / DT; i++) { if (!i || (!q.nose?.on && !m.nose?.on && !log.length)) q.v = rv(i * DT); m.step(DT, { pedal: false }, DRY); if (o.hold) m.v = o.hold; q.home = q.lane = dd; q.step(DT, DRY, 9, 9, [q]); contact(m, q, DT); if (m.state === 'ride' && q.state === 'ride') { low = Math.min(low, m.balance); rlow = Math.min(rlow, q.balance); if (Math.abs(q.d - m.d) < .06) near = Math.min(near, Math.abs(T.delta(q.s, m.s))); } log.push(...m.events.splice(0)); if (m.state === 'crash') break; }
    return { log, low, rlow, near, fell: has(log, 'crash'), r: q.state }; };
  const light = go(5.4, () => 4.6, 0), firm = go(7.2, () => 4.6, 0), hard = go(9.5, () => 4.6, 0), hit = go(4, () => 6.4, 0, { mirror: true, hold: 4 }), clear = go(7, () => 5, .5), sweep = go(5, () => 5, .3, { ds: 1.9, yaw: .12, sec: 1.4 });
  console.log('   wheels', JSON.stringify(Object.fromEntries(Object.entries({ light, firm, hard, hit, clear, sweep }).map(([k, v]) => [k, [v.low | 0, v.rlow | 0, +v.near.toFixed(2), v.fell, v.r, v.log.filter((e) => e.type === 'wheel').length]]))));
  assert.ok(has(light.log, 'wheel') && !light.fell && light.low < 97); assert.ok(firm.low < light.low && firm.low < firm.rlow && firm.rlow < 97); assert.ok(hard.fell && hard.r === 'crash');
  assert.ok(has(hit.log, 'wheel') && hit.low < 97, 'a rival can unsettle me'); assert.ok(!has(clear.log, 'wheel')); assert.ok(sweep.log.some((e) => e.type === 'wheel' && e.side) && sweep.low < sweep.rlow); for (const u of [light, firm, hit]) assert.ok(u.near > 2, `bikes overlap: ${u.near}`);
});
test('ruts: the bike drops in, a nudge does not get it out, a slow firm turn does, and fighting it fast costs balance', () => {
  const f = T.features.filter((q) => q.type === 'ruts').sort((a, b) => (b.s1 - b.s0) - (a.s1 - a.s0))[0], s0 = f.s0 + 2, deep = T.surf(s0, (T.rutLines(s0)[0] + T.rutLines(s0)[1]) / 2, false) - T.surf(s0, T.rutLines(s0)[0]); assert.ok(deep > .12, `depth ${deep}`);
  const go = (v, steer, sec) => { const m = at(s0, v, { d: T.rutLines(s0)[0] }); m.yaw = T.at(s0).th; let out = 0, low = 100; for (let t = 0; t < sec; t += DT) { m.v = v; m.step(DT, { steer }, DRY); if (m.state !== 'ride') return { out, low: 0, fell: true }; low = Math.min(low, m.balance); if (!out && Math.abs(m.d - T.rutLines(m.s)[0]) > .3) out = t; } return { out: +out.toFixed(2), low: Math.round(low), fell: false }; };
  const still = go(6, 0, 1), nudge = go(7, -.3, 1), slow = go(3, -1, 1.6), fast = go(9, -.7, 1.1); console.log('   ruts', deep.toFixed(2) + ' m', JSON.stringify({ still, nudge, slow, fast }));
  assert.ok(!still.out && still.low > 85); assert.ok(!nudge.out && !nudge.fell && nudge.low < still.low); assert.ok(slow.out && !slow.fell && slow.low > 40); assert.ok(!fast.out && fast.low < nudge.low - 8);
});
test('geometry: the bike matches the size S4 / Large race numbers it is built from', () => {
  const near = (a, b, e) => assert.ok(Math.abs(a - b) < e, `${a} vs ${b}`); near((FRAME.a + FRAME.b) / GEO.scale, 1.21, .001); near(makeSetup({}).travF / GEO.scale, .12, 1e-9); near(makeSetup({}).travR / GEO.scale, .12, 1e-9);
  const t = Math.tan(GEO.head * Math.PI / 180), top = GEO.wheel - GEO.drop + GEO.stack, atAxle = GEO.reach + (top - GEO.wheel) / t; near(atAxle + GEO.offset / Math.sin(GEO.head * Math.PI / 180), GEO.front, .003); // stack, reach, head angle and fork offset lead to the same front axle
  near(GEO.wheel / t - GEO.offset / Math.sin(GEO.head * Math.PI / 180), .1171, .002); // trail
});
test('whip: only in the air, straight again before a normal landing, wobbly if caught sideways', () => {
  const r = at(20, 6); r.whip(); assert.ok(!r.whipT); r.y += 1.6; r.vy = 1.5; r.air = true; r.airT = .2; r.whip(); let most = 0; run(r, 1.2, (q) => { most = Math.max(most, Math.abs(q.whipA)); return {}; }); assert.ok(most > .9); assert.ok(Math.abs(r.whipA) < .01); assert.equal(r.state, 'ride');
  const c = at(20, 6); c.y += .8; c.air = true; c.airT = .2; c.whip(); c.whipLen = c.whipT = .7; const log = run(c, .6, {}); assert.ok(log.some((e) => /sideways/.test(e.text || '')));
});
test('a fall leaves the gear alone', () => {
  for (const g of [0, 5, 9]) { const r = at(20, 6); r.gear = g; r.crash('test'); const log = run(r, TIMES.crash + .2, {}); assert.ok(has(log, 'remount')); assert.equal(r.state, 'ride'); assert.equal(r.gear, g); }
});
test('rushed shifting under load uphill can snap the chain; calm, coasting or flat-ground shifting never does', () => {
  let up = 0; for (let s = 0; s < T.L; s += 2) if (T.samp(T.py, s + 12) - T.samp(T.py, s) > T.samp(T.py, up + 12) - T.samp(T.py, up)) up = s;
  const go = (every, pedal, s = up) => { let snaps = 0, warned = 0; for (let k = 0; k < 60; k++) { const r = at(s, 4, { rng: makeRng(k) }); r.gear = 8; let t = 0, n = 0; const log = run(r, 1.4, (q) => { q.v = Math.max(q.v, 3); if ((t += DT) > .15 + n * every) { n++; q.shift(-1); } return { pedal, steer: autopilot(q, DRY).steer }; }, DRY); snaps += has(log, 'chain'); warned += has(log, 'strain'); } return { snaps, warned }; };
  const mash = go(.14, true); console.log('   chains snapped in 60 rushed climbs', mash); assert.ok(mash.snaps > 8 && mash.snaps < 48); assert.ok(mash.warned > 50);
  assert.equal(go(.5, true).snaps, 0); assert.equal(go(.14, false).snaps, 0); let flat = 0; for (let s = 0; s < T.L; s += 2) if (T.samp(T.py, s + 12) < T.samp(T.py, flat + 12) - T.samp(T.py, flat) + T.samp(T.py, s)) flat = s; assert.equal(go(.14, true, flat).snaps, 0);
  const z = T.zones[1], r = at(z.s0 - 20, 5); r.snapChain(); assert.equal(r.state, 'run'); run(r, 25, (q) => ({ ...autopilot(q, DRY), pedal: true, brake: false }), DRY, (q) => q.state === 'service'); const log = run(r, TIMES.service + .1, {}); assert.equal(log.find((e) => e.type === 'fixed').wheel, 'chain'); assert.equal(r.state, 'ride'); assert.equal(r.punctures, 0);
});
test('rivals tire, lift on the last lap and sprint for the line', () => {
  const race = (eager) => { const q = new Rival(T, { s: 0, d: 0, skill: 1, rng: () => .9 }); q.eager = eager; let t = 0, laps = [], early = 0, late = 0, low = 100; while (q.finishTime == null && t < 1500) { t += DT; q.step(DT, DRY, t, 3, []); if (q.dist >= (laps.length + 1) * T.L) laps.push(t); if (q.sprinting) q.dist < 2 * T.L ? early++ : late++; low = Math.min(low, q.energy); assert.ok(q.stamina <= q.energy + 1e-9); } return { laps: laps.map((x, i) => +(x - (laps[i - 1] || 0)).toFixed(1)), early, sprint: +(late * DT).toFixed(1), low: Math.round(low), left: Math.round(q.energy) }; };
  const calm = race(.1), keen = race(1); console.log('   rivals over 3 laps', JSON.stringify({ calm, keen }));
  for (const q of [calm, keen]) { assert.equal(q.early, 0); assert.ok(q.sprint > 3); assert.ok(q.low < 80); } assert.ok(calm.left > keen.left + 5); assert.ok(keen.laps[0] < calm.laps[0]); assert.ok(calm.laps[2] < calm.laps[1]); assert.ok(calm.laps[2] < keen.laps[2]);
});
test('being slow off the start line gets you bumped, not knocked down', () => {
  const me = at(2, 0, { d: 0 }); me.v = 0; me.grace = 6; const q = new Rival(T, { s: -3, d: 0, skill: 1, rng: () => .9 }); let t = 0; while (t < 5) { t += DT; me.step(DT, {}, DRY); q.step(DT, DRY, t, 2, [me]); contact(me, q, DT); assert.notEqual(me.state, 'crash'); assert.notEqual(q.state, 'crash'); }
});
test('automatic gears: a full lap close to the manual autopilot, no strain, and the keys still work', () => {
  const r = at(0, 0, { water: 100 }); let good = 0, all = 0, shifts = 0, t = 0; while (r.dist < T.L && t < 400) { t += DT; const u = autopilot(r, DRY, .9); r.autoShift(DT, u.pedal); r._sh = 99; r.step(DT, u, DRY); for (const e of r.events.splice(0)) { if (e.type === 'shift') shifts++; assert.ok(!['strain', 'chain'].includes(e.type), e.type); } if (r.pedalling && r.v > 2) { all++; if (r.cadence > 62 && r.cadence < 108) good++; } }
  console.log('   auto gears: lap', t.toFixed(1), 'shifts', shifts, 'time in a good gear', (good / all * 100).toFixed(0) + '%'); assert.ok(t < 240); assert.ok(good / all > .85); assert.ok(shifts < 260);
  const q = at(20, 5); q.gear = 3; q.shift(-1); q.autoShift(DT, true); assert.equal(q.gear, 2);
});
test('over the bars: thrown clear of the ramp, then back on the bike below the drop', () => {
  for (const f of T.features.filter((q) => q.type === 'drop')) { const r = at(f.s1 - .6, 3); let rest = null; const log = run(r, TIMES.crash + 1.2, (q) => { if (q.state === 'crash' && q.stateT > 1 && !rest) rest = { d: q.d * f.safe, x: T.delta(q.s, f.s1), high: q.y - T.surf(q.s, -f.safe * T.width(q.s) * .7) }; return {}; }); assert.match(log.find((e) => e.type === 'crash').why, /over the bars/); assert.ok(r.flip && rest.d < -.35 && rest.x > 1.2 && rest.high < .25, JSON.stringify(rest)); assert.ok(has(log, 'remount')); assert.equal(r.crashes, 1); }
});
test('a slide in deep mud never gathers speed of its own', () => {
  for (const V of [T, new Track(COURSES.lenzer)]) for (const f of V.features.filter((q) => q.type === 'mud')) for (const rear of ['semi', 'slick']) { const r = new Rider(V, { rng: makeRng(4), setup: { rear } }); r.s = f.s0 + 2; r.dist = r.s; r.reset(); r.v = 3; r.gear = 1; let worst = 0; for (let i = 0; i < 4 / DT; i++) { r.step(DT, { ...autopilot(r, WET), pedal: true, brake: false }, WET); r.events.length = 0; if (r.state === 'ride') worst = Math.max(worst, Math.abs(r.vl)); } assert.ok(worst < 2.6, `${rear} ${worst.toFixed(1)}`); }
});
test('long roots: a clean crossing is safe, a shallow one slides, and wet, speed and brakes make it worse', () => {
  assert.ok(T.rails.length > 10); const own = T.callouts.filter((q) => q.label === 'long roots').map((q) => q.s), list = T.rails.filter((o) => own.some((s) => T.delta(o.s, s) > -1 && T.delta(o.s, s) < 16));
  const go = (deg, v, env, brake) => { let k = 0, low = 0, falls = 0; for (const o of list) { const sd = o.d >= 0 ? 1 : -1, x = -Math.min(.6, o.len / 3), d = T.railD(o, x) - sd * .22, r = at(T.wrap(o.s + x - .7), v, { d }), c = T.at(r.s), p = T.at(r.s, d); r.x = p.x; r.z = p.z; r.yaw = c.th + sd * deg / 57.3 + Math.atan(o.slope); r.y = r.gPrev = T.ground(p.x, p.z, r.s); r.v = v; let b = 100, m = 0; const log = run(r, .7, (q) => { b = Math.min(b, q.balance); return { pedal: !brake && q.v < v, brake }; }, env); for (const e of log) if (e.type === 'rail') m = Math.max(m, e.k); else if (e.type === 'crash' && /root|front/.test(e.why)) falls++; k += m; low += b; } return { k: +(k / list.length).toFixed(2), low: Math.round(low / list.length), falls }; };
  const clean = go(35, 6, DRY), dry = go(8, 6, DRY), wet = go(8, 6, WET), fast = go(8, 8.5, WET), brake = go(8, 7.5, WET, true), slow = go(8, 2.2, WET);
  console.log('   long roots', JSON.stringify({ clean, dry, wet, fast, brake, slow })); assert.ok(clean.k < .03 && slow.k < .03); assert.ok(dry.k > .12 && dry.falls === 0); assert.ok(wet.k > dry.k * 1.4 && wet.low < dry.low); assert.ok(fast.k > wet.k); assert.ok(fast.falls + brake.falls > 0);
});
test('arms out only for the winner with a clear gap, and never while sprinting or on foot', () => {
  const L = T.L, go = (gap, o = {}) => { const me = { t: T, dist: L - 5, v: 8, state: 'ride', ...o }, front = Array.from({ length: o.ahead || 0 }, () => ({ dist: L + 30 })); const behind = gap ? [{ d: -1, dist: me.dist - gap }] : []; me.d = 0; me.first = celebrate(me, [me, ...front, ...behind], 1, DT); for (let i = 0; i < (JOY.hold.look + .05) / DT; i++) celebrate(me, [me, ...front, ...behind], 1, DT); return me; };
  assert.ok(go(30).joy > 0); assert.ok(!go(8).joy, 'too close'); assert.equal(go(30).mood, 'win'); assert.equal(go(0).mood, 'win', 'all alone'); assert.equal(go(30).first, 'look'); assert.equal(go(30).lookSide, -1); assert.equal(go(8).first, 'look', 'looks even when it is close'); assert.notEqual(go(30, { ahead: 1 }).first, 'look'); assert.ok(!go(30, { ahead: 1 }).joy, 'second waits for the line'); assert.ok(!go(30, { sprinting: true }).joy); assert.ok(go(30, { sprinting: true, finished: true, dist: L + 1 }).joy > 0); assert.ok(!go(30, { state: 'run' }).joy); assert.ok(!go(30, { dist: L - 60 }).joy, 'too early');
  const w = go(30); for (let i = 0; i < 8 / DT; i++) { w.dist += w.v * DT; celebrate(w, [w, { dist: 0 }], 1, DT); } assert.equal(w.joy, 0); // hands back on the bars, once only
});
test('second is angry, third is sometimes delighted, the rest just roll in', () => {
  const L = T.L, go = (ahead, roll) => { const me = { t: T, dist: L + 1, v: 8, state: 'ride', finished: true, rng: () => roll }; const front = Array.from({ length: ahead }, () => ({ dist: L + 20, finished: true })); const mood = celebrate(me, [me, ...front, { dist: L - 9 }], 1, DT); return [mood, me.joy > 0]; };
  assert.deepEqual(go(1, .9), ['angry', true]); assert.deepEqual(go(2, .1), ['yes', true]); assert.deepEqual(go(2, .9), [null, false]); assert.deepEqual(go(3, .1), [null, false]);
});
test('a pack of rivals rides smoothly, even around the player', () => {
  for (const player of [false, true]) {
    const R = [1.1, -2.6, 2.6, 1.1, -1.1, -2.6, 2.6].map((d, i) => new Rival(T, { s: i < 3 ? -3 : -6.2, d, skill: .98 - .04 * i, name: 'r' + i, rng: makeRng(i + 1) })), me = at(2, 0, { d: 0 }), last = new Map(); me.v = 0; me.grace = 6; let worst = 0, inside = 0, turns = [];
    for (let t = 0; t < 60;) { t += DT; if (player) { me.step(DT, autopilot(me, DRY, .8), DRY); me.events.length = 0; } for (const r of R) r.step(DT, DRY, t, 3, player ? [me, ...R] : R); if (player) for (const r of R) contact(me, r, DT); rub(R, DT, t < 6);
      R.forEach((r, i) => { const p = last.get(r); if (p * r.dv < 0 && Math.abs(p - r.dv) > .02) turns.push([t, i]); last.set(r, r.dv); }); turns = turns.filter((q) => q[0] > t - 1); for (let i = 0; i < 7; i++) worst = Math.max(worst, turns.filter((q) => q[1] === i).length);
      for (let i = 0; i < 7; i++) for (let j = 0; j < i; j++) if (R[i].state === 'ride' && R[j].state === 'ride' && Math.abs(T.delta(R[i].s, R[j].s)) < .8 && Math.abs(R[i].d - R[j].d) < .3) inside += DT; }
    console.log('   pack', player ? 'with player' : 'alone', 'reversals/s', worst, 'overlap', inside.toFixed(1)); assert.ok(worst <= 5, `shaking ${worst}/s`); assert.ok(inside < 1.5, `overlap ${inside}`);
  }
});
test('rivals who keep fighting go down, a single bump does not', () => {
  const fight = (sec, n) => { let t = 0; const a = new Rival(T, { s: 20, d: -.3, skill: .9, name: 'a', rng: makeRng(n) }), b = new Rival(T, { s: 20, d: .3, skill: .9, name: 'b', rng: makeRng(n + 50) }); a.v = b.v = 4; while (t < sec) { t += DT; for (const r of [a, b]) { r.v = 4; r.mark = null; r.home = 0; r.step(DT, DRY, 9, 9, [r]); } b.s = a.s; b.dist = a.dist; if (rub([a, b], DT).length) return t; } return 0; };
  const long = Array.from({ length: 12 }, (_, i) => fight(20, i + 1)), short = Array.from({ length: 12 }, (_, i) => fight(1.2, i + 1));
  console.log('   fights end after', long.map((t) => t.toFixed(1)).join(' ')); assert.ok(long.every((t) => t > 1.5 && t < 15)); assert.ok(short.every((t) => t === 0));
});
test('suspension: settles at sag, dives under braking, squats on a climb, and goes light over bumps', () => {
  const r = at(20, 6); run(r, 1.5, (q) => ({ steer: autopilot(q, DRY).steer })); const [f, b] = r.ends; assert.ok(r.susF > .02 && r.susF < .06 && r.susR > .02 && r.susR < .06); assert.ok(Math.abs(f.n - 1) < .25 && Math.abs(b.n - 1) < .25);
  const q = at(20, 9); let dive = 0, light = 9; run(q, .8, () => { dive = Math.max(dive, q.susF - q.susR); light = Math.min(light, q.ends?.[1].n ?? 9); return { brake: true }; }); assert.ok(dive > .03, `dive ${dive}`); assert.ok(light < .85, `rear ${light}`);
  assert.ok(T.chop.length >= 3); const c = T.chop[0], p = at(c.s0 - 3, 7); let lo = 9, hi = 0, move = 0; run(p, 2.2, (u) => { if (u.ends && T.delta(u.s, c.s0) > 1) { lo = Math.min(lo, u.ends[0].n); hi = Math.max(hi, u.ends[0].n); move = Math.max(move, u.susF); } return { steer: autopilot(u, DRY).steer, pedal: u.v < 7 }; }); console.log('   bumps: front wheel load', lo.toFixed(2), 'to', hi.toFixed(2), 'travel', (move * 1000).toFixed(0) + ' mm'); assert.ok(lo < .6 && hi > 1.4 && move > .07);
});
test('rocks are solid: no wheel passes through one, slow hits stall, and there is always a way on', () => {
  const big = T.rocks.filter((k) => k.r > .42); let deep = 0, high = 0, stall = 0;
  for (const v of [1.5, 4, 8]) big.forEach((k, i) => {
    const r = at(k.s - 1.8, v, { d: k.d, rng: makeRng(i) }); r.yaw = Math.atan2(k.x - r.x, k.z - r.z);
    run(r, 2, { pedal: true }, DRY, (q) => { if (q.state !== 'ride') return true; if (q.time < .02) return false; if (v === 1.5 && q.v < .5 && q.time > .2) stall++; for (const o of [FRAME.a, -FRAME.b]) { const x = q.x + Math.sin(q.yaw) * o, z = q.z + Math.cos(q.yaw) * o, need = T.overRocks(x, z, q.yaw, q.s + o), y = q.y + Math.tan(q.pitch) * o; if (need > -1e8) { deep = Math.max(deep, need - y); high = Math.max(high, y - T.ground(x, z, q.s, 3)); } } return false; });
  });
  console.log('   rocks: deepest', (deep * 100).toFixed(1), 'cm, wheel lifted up to', (high * 100).toFixed(0), 'cm'); assert.ok(deep < .04); assert.ok(high > .15); assert.ok(stall > 0);
  for (const k of big) { const r = at(k.s - 1.2, 0, { d: k.d }); r.yaw = Math.atan2(k.x - r.x, k.z - r.z); r.gear = 0; run(r, 12, (q) => ({ steer: autopilot(q, DRY).steer, pedal: true })); assert.ok(T.delta(r.s, k.s) > 1 || r.crashes, `stuck behind the rock at ${k.s}`); }
});
test('roots are solid too: wheels climb them, never sink in, and any root can be ridden over slowly', () => {
  let deep = 0, climb = 0, stuck = 0, falls = 0, n = 0; const why = []; for (const o of [...T.roots, ...T.rails.filter((_, i) => i % 3 === 0)]) for (const v of [1.6, 6]) {
    const [s, d] = T.rootAt(o, 0); if (Math.abs(d) > T.width(s) - .4) continue; const r = at(T.wrap(s - 1.8), v, { d, rng: makeRng(4) }), from = r.dist; n++; r.gear = 1;
    const log = run(r, v < 2 ? 5 : 1, { pedal: true }, DRY, (q) => { if (q.state !== 'ride') return true; if (q.time < .02) return false; for (const e of [FRAME.a, -FRAME.b]) { const x = q.x + Math.sin(q.yaw) * e, z = q.z + Math.cos(q.yaw) * e, top = T.overRoots(x, z, q.yaw, q.s + e); climb = Math.max(climb, top - T.ground(x, z, q.s + e)); } deep = Math.max(deep, q.susF ?? 0); return q.dist - from > 2.9; });
    if (has(log, 'crash')) { if (o.ang != null) { falls++; why.push(log.find((q) => q.type === 'crash').why); } } else if (v < 2 && r.dist - from < 2.6) stuck++; }
  console.log(`   roots: ${n} runs, wheel lifted up to ${(climb * 100).toFixed(1)} cm, fork used up to ${(deep * 100).toFixed(1)} cm, stuck ${stuck}, falls ${falls} ${[...new Set(why)]}`); assert.ok(climb > .04 && climb < .16); assert.ok(deep > .05); assert.equal(stuck, 0); assert.ok(falls <= n * .03);
});
test('root sections: every root starts at a tree, and the race line is worn thin and smoother', () => {
  assert.ok(T.rootTrees.length > 15); for (const o of T.roots) assert.ok(T.rootTrees.some((q) => { const [s, d] = T.rootAt(o, o.foot * o.len / 2); return Math.abs(T.delta(q.s, s)) < .05 && Math.abs(q.d - d) < .05; }));
  for (const q of T.rootTrees) { assert.ok(T.treeHit(q.x, q.z)); assert.ok(Math.abs(q.d) > T.width(q.s) + .8); }
  const f = feat('roots', 1), go = (off, env) => { let low = 100, up = 0; const r = at(f.s0 + 1, 5, { d: T.line(f.s0 + 1) + off }); run(r, 4, (q) => { low = Math.min(low, q.balance); for (const e of [FRAME.a]) { const x = q.x + Math.sin(q.yaw) * e, z = q.z + Math.cos(q.yaw) * e; up = Math.max(up, T.overRoots(x, z, q.yaw, q.s + e) - T.ground(x, z, q.s + e)); } const s = q.s + 3, p = T.at(s, clamp(T.line(s) + off, -T.width(s) + .4, T.width(s) - .4)); return { steer: clamp(Math.atan2(Math.sin(Math.atan2(p.x - q.x, p.z - q.z) - q.yaw), Math.cos(Math.atan2(p.x - q.x, p.z - q.z) - q.yaw)) * 3, -1, 1), pedal: q.v < 5 }; }, env, (q) => q.s > f.s1 - 1 || q.state !== 'ride'); return { low: +low.toFixed(0), up: +(up * 100).toFixed(1) }; };
  const line = go(0, WET), off = T.line(f.s0 + 8) > 0 ? go(-1, WET) : go(1, WET); console.log('   race line', JSON.stringify(line), 'beside it', JSON.stringify(off)); assert.ok(line.low > off.low + 8); assert.ok(line.up < off.up);
});
test('riding side by side is not a fight, leaning in is', () => {
  const go = (steer) => { const m = at(20, 6, { d: -.5 }), p = new Rival(T, { s: 20, d: .3, skill: 1, name: 'x', rng: () => .5 }); let n = 0; for (let i = 0; i < 4 / DT; i++) { const e = Math.atan2(Math.sin(T.at(m.s).th - m.yaw), Math.cos(T.at(m.s).th - m.yaw)); m.step(DT, { pedal: m.v < 6, steer: clamp(e * 3 + steer, -1, 1) }, DRY); p.v = m.v; p.s = m.s; p.step(DT, DRY, 9, 9, [m]); contact(m, p, DT); n += m.events.splice(0).filter((e) => e.type === 'shoulder').length; } return n; };
  const calm = go(0), lean = go(.5); console.log('   shoulder bumps in 4 s: riding along', calm, 'leaning in', lean); assert.equal(calm, 0); assert.ok(lean >= 1 && lean <= 5);
});
test('sharp rocks cut tyres at speed, rarely when creeping, and never stand on the clean line', () => {
  const sharp = T.rocks.filter((k) => k.sharp); assert.ok(sharp.length >= 8); for (const k of sharp) assert.ok(Math.abs(k.d - T.line(k.s)) > k.r + .4);
  const flats = (v, setup) => { let n = 0; for (let j = 0; j < 4; j++) sharp.forEach((k, i) => { const r = at(k.s - 1.4, v, { d: k.d, rng: makeRng(i + j * 50), setup }); r.yaw = Math.atan2(k.x - r.x, k.z - r.z); if (has(run(r, .5, {}), 'puncture')) n++; }); return n / sharp.length / 4; };
  const slow = flats(1.8), mid = flats(5), fast = flats(9), soft = flats(5, { barF: 1.2, barR: 1.2 }), hard = flats(5, { barF: 2.6, barR: 2.6 }); console.log(`   ${sharp.length} sharp rocks, flats: creeping ${slow.toFixed(2)}, 18 km/h ${mid.toFixed(2)}, 32 km/h ${fast.toFixed(2)}, soft ${soft.toFixed(2)}, hard ${hard.toFixed(2)}`); assert.equal(slow, 0); assert.ok(mid > .15 && fast > mid && soft > hard);
});
test('a wheel to follow saves energy, being alone does not', () => {
  const me = at(20, 7), o = { s: 21.5, d: 0, v: 7 }; assert.ok(shelter(me, [o]) > .2); assert.equal(shelter(me, [{ ...o, s: 30 }]), 0); assert.equal(shelter(me, [{ ...o, s: 18 }]), 0); assert.equal(shelter(me, [{ ...o, d: 1.2 }]), 0);
  const go = (draft) => { const r = at(20, 11); run(r, 3, (q) => { q.draft = draft; return { steer: autopilot(q, DRY).steer }; }); return r.v; }; assert.ok(go(.3) > go(0));
});
test('seat post: the dropper weighs more, the fixed one makes fast descents hard', () => {
  const S = makeSetup; assert.ok(S({}).kg > S({ post: 'fixed' }).kg + .4); const V = new Track(COURSES.andorra);
  const go = (post, pace) => { const r = new Rider(V, { s: 0, laps: 1, rng: makeRng(1), setup: { post } }); run(r, 400, (q) => autopilot(q, DRY, pace), DRY, (q) => q.finished); return r.crashes; };
  const a = [.85, 1, 1.15].map((p) => go('dropper', p)), b = [.85, 1, 1.15].map((p) => go('fixed', p)); console.log('   crashes at easy / normal / fast pace: dropper', a.join(), 'fixed', b.join()); assert.equal(a[0] + b[0], 0); assert.ok(b[1] + b[2] > a[1] + a[2] + 1);
});

test('downhill help keeps a rider who never brakes out of trouble, and Shift or a climb switches it off', () => {
  const falls = (help) => { let n = 0; for (let k = 1; k <= 2; k++) { const r = new Rider(T, { s: 0, rng: makeRng(k), laps: 1 }), env = { wet: 0, heat: 1 }; r.help = help; let st = 0;
    for (let i = 0; i < 420 / DT && !r.finished; i++) { if (i % 18 === 0) st = Math.max(-1, Math.min(1, autopilot(r, env, 1).steer * 1.15 + Math.sin(i * .004) * .12)); r.autoShift(DT, true); r.step(DT, { pedal: true, steer: st }, env); r.events.length = 0; } assert.ok(r.finished); n += r.crashes; } return n; };
  const alone = falls(false), helped = falls(true); console.log(`downhill help: ${alone} falls without, ${helped} with`); assert.ok(helped <= 1 && helped < alone);
  let down = 0, up = 0; for (let s = 0; s < T.L; s += 5) { const r = new Rider(T, { s }); r.help = true; r.v = 14; const e = r._ease({ wet: 0 }, true); let climb = true; for (let o = -20; o < 20; o += 2) climb &&= T.samp(T.py, s + o + 2) > T.samp(T.py, s + o); if (climb) up = Math.max(up, e); else down = Math.max(down, e); r.sprinting = true; assert.equal(r._ease({ wet: 0 }, true), 0); }
  assert.equal(up, 0); assert.equal(down, 1);
});

test('downhill help has a middle level', () => {
  const ease = (help, v) => { let n = 0; for (let s = 0; s < T.L; s += 5) { const r = new Rider(T, { s }); r.help = help; r.v = v; n += r._ease({ wet: 0 }, true); } return n; };
  const [off, bit, full] = [0, .5, 1].map((h) => ease(h, 9)); console.log(`help: ${off} / ${bit.toFixed(1)} / ${full.toFixed(1)}`); assert.equal(off, 0); assert.ok(bit > 0 && bit < full * .6);
});

test('separate brakes: the front stops harder, the rear lets go in a turn, and the front alone bites on a steep descent', () => {
  let flat = 0, best = 1; for (let s = 5; s < T.L - 40; s += 2) { let m = 0; for (let o = 0; o < 24; o += 2) m += Math.abs(T.samp(T.py, s + o + 2) - T.samp(T.py, s + o)) + Math.abs(T.samp(T.k, s + o)) * 4; if (T.features.some((f) => f.s1 > s - 3 && f.s0 < s + 28)) m += 9; if (!flat || m < best) { best = m; flat = s; } }
  const stop = (inp) => { const r = at(flat, 9); r.d = 0; let m = 0; for (let i = 0; i < 6 / DT && r.v > .5; i++) { m += r.v * DT; r.step(DT, inp, DRY); } return m; };
  const both = stop({ brake: true }), two = stop({ brakeF: true, brakeR: true }), f = stop({ brakeF: true }), b = stop({ brakeR: true }); console.log(`stopping from 9 m/s: one key ${both.toFixed(1)}, S+X ${two.toFixed(1)}, front ${f.toFixed(1)}, rear ${b.toFixed(1)} m`);
  assert.ok(two < both * 1.25 && two < f && f < b);
  const turn = (inp) => { const r = at(flat, 9); let slide = 0, front = 0; run(r, .9, (q) => { slide = Math.max(slide, Math.abs(q.vl)); front = Math.max(front, q.slipF); return { left: true, ...inp }; }); return { slide, front }; };
  const calm = turn({}), tail = turn({ brakeR: true }), nose = turn({ brakeF: true }); console.log('turning: tail', calm.slide.toFixed(2), '->', tail.slide.toFixed(2), ' front', calm.front.toFixed(2), '->', nose.front.toFixed(2)); assert.ok(tail.slide > calm.slide && nose.front > calm.front);
  const V = new Track(COURSES.lenzer), hills = []; for (let s = 5; s < V.L - 30; s += 2) if (!V.features.some((q) => ['drop', 'jump', 'double', 'steps', 'rocks'].includes(q.type) && q.s1 > s - 3 && q.s0 < s + 16)) hills.push([V.samp(V.py, s) - V.samp(V.py, s + 10), s]); hills.sort((a, b) => b[0] - a[0]);
  const low = (s, inp) => { const r = new Rider(V, { s, rng: makeRng(1) }); r.v = 8; let n = 100, peak = 0; for (let i = 0; i < 1.2 / DT; i++) { r.step(DT, inp, DRY); n = Math.min(n, r.balance); peak = Math.max(peak, r.endo); } return [n, peak]; };
  const all = hills.slice(0, 8).map(([, s]) => [low(s, { brakeF: true }), low(s, { brake: true })]), sum = (f) => all.reduce((a, q) => a + f(q), 0) / all.length, a = sum((q) => q[0][0]), c = sum((q) => q[1][0]), p = Math.max(...all.map((q) => q[0][1])); console.log('steepest', (hills[0][0] * 10).toFixed(0) + '%: balance', a.toFixed(0), 'front only,', c.toFixed(0), 'one key, endo', p.toFixed(2)); assert.ok(p > .2 && a < c - 2);
});

test('after a fall: lie there, get up, fetch the bike, run it back to the trail and jump on', () => {
  for (const d of [0, 6]) { const r = at(20, 6), seen = []; if (d) { const p = T.at(20, d); r.x = p.x; r.z = p.z; r.d = d; } r.crash('test'); let t = 0, back = null; const log = run(r, 12, (q) => { t += DT; if (q.stage && seen.at(-1) !== q.stage) { if (q.stage === 'jump') back = Math.abs(q.d); seen.push(q.stage); } return {}; }, DRY, (q) => q.state === 'ride' && t > 1);
    console.log('   fell', d, 'm off the line: riding again after', t.toFixed(1), 's'); assert.deepEqual(seen, ['tumble', 'rise', 'fetch', 'run', 'jump']); assert.ok(has(log, 'remount') && back < T.width(r.s) && r.v > 1.5); assert.ok(d ? t > TIMES.crash && t < 8 : t <= TIMES.crash); }
  const q = new Rival(T, { s: 30, d: 0, skill: 1, rng: () => .9 }); q.state = 'crash'; q.stateT = 0; let t = 0; while (q.state === 'crash' && t < 9) { q.step(DT, DRY, 20 + t, 2, []); t += DT; } assert.ok(t > 3.5 && t < 5 && !q.stage);
});

test('a puncture or chain can be fixed on the spot, slower than in a tech zone, and the work done counts', () => {
  for (const kind of ['front', 'chain']) { const r = at(20, 6), clock = (inp, stop) => { let t = 0; while (t < 30 && !stop(r)) { r.step(DT, inp, DRY); t += DT; } return t; }; kind === 'chain' ? r.snapChain() : r.puncture(kind);
    clock({ pedal: true }, (q) => q.stateT > 1); assert.ok(!r.mending && r.v > 1, 'runs on'); clock({}, (q) => q.mend > 4); assert.ok(r.mending && r.v === 0); clock({ pedal: true }, (q) => q.v > 2); assert.ok(!r.mending && r.mend > 4 && r.state === 'run');
    r.events.length = 0; const t = clock({}, (q) => q.state === 'ride'); console.log('  ', kind, 'the last part took', t.toFixed(1), 's of', mendTime(r)); assert.ok(has(r.events, 'fixed') && has(r.events, 'remount') && r.v > 1 && r.crashes === 0); assert.ok(t < mendTime(r) && mendTime(r) > TIMES.service * 1.5); }
});

test('nothing is drawn with per-copy colours, which some browsers lose and paint black', async () => {
  const { readdirSync, readFileSync } = await import('node:fs'), dir = new URL('../src/', import.meta.url);
  for (const f of readdirSync(dir).filter((f) => f.endsWith('.js'))) assert.ok(!/new THREE\.InstancedMesh/.test(readFileSync(new URL(f, dir), 'utf8')), f);
  const { Swarm } = await import('../src/swarm.js'), THREE = await import('three'), m = new Swarm(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial(), 3);
  m.setMatrixAt(1, new THREE.Matrix4().makeTranslation(5, 0, 0)); m.setColorAt(1, new THREE.Color(1, .5, 0)); const p = m.geometry.attributes.position, c = m.geometry.attributes.color;
  assert.equal(m.geometry.drawRange.count, Infinity); m.show(2); assert.equal(m.geometry.drawRange.count, 72);
  assert.ok(p.getX(36) > 4 && p.getX(0) === 0 && c.getX(36) === 1 && c.getY(71) === .5 && c.getX(72) === 0);
});

test('sound levels are set as events, because Firefox starts from full volume after a plain .value = 0', async () => {
  const { readFileSync } = await import('node:fs'), src = readFileSync(new URL('../src/audio.js', import.meta.url), 'utf8'); assert.ok(!/gain\.value = (0|this)/.test(src));
});

test('off the line: everyone sprints for the front, then settles, and it costs them', () => {
  const go = (punch, eager = .5) => { const r = new Rival(T, { s: 0, d: 0, skill: 1, punch, rng: () => .5 }); r.eager = eager; let t = 0, on = 0, low = 100; while (t < 20) { t += DT; r.step(DT, DRY, t, 3, []); if (r.sprinting) on += DT; low = Math.min(low, r.stamina); } return { on, low, dist: r.dist, energy: r.energy, still: r.sprinting }; };
  const calm = go(0), keen = go(1), patient = go(1, 0), easy = go(.4); assert.ok(easy.on > 2 && easy.on < keen.on * .6); assert.equal(calm.on, 0); assert.ok(keen.on > 5 && keen.on < 14 && !keen.still); assert.ok(patient.on < keen.on); assert.ok(keen.dist > calm.dist + 8); assert.ok(keen.low < calm.low - 20 && keen.energy < calm.energy);
});
