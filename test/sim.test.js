import test from 'node:test';
import assert from 'node:assert/strict';
import { Track, makeRng } from '../src/track.js';
import { COURSES } from '../src/courses.js';
import { makeSetup } from '../src/setup.js';
import { LINES } from '../src/lines.js';
import { celebrate, rub, Rider, Rival, autopilot, contact, DT, TIMES } from '../src/physics.js';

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
  const big = T.rocks.filter((k) => k.r > .45); let fast = 0, slow = 0;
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
test('even slicks on a trail bike can restart anywhere in the wet', () => {
  for (let s = 2; s < T.L; s += 6) { const r = at(s, 0, { setup: { bike: 'trail', front: 'slick', rear: 'slick', bar: 2.4 } }); r.gear = 0; r.energy = 10; run(r, 7, (q) => ({ steer: autopilot(q, WET).steer, pedal: true }), WET); assert.ok(Math.abs(r.dist - s) > 3 || r.crashes, `stuck at ${s} m`); }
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
    for (let s = 2; s < V.L; s += 5) { const r = on(s, 0, { setup: { bike: 'trail', front: 'slick', rear: 'slick', barF: 2.4, barR: 2.4 } }); r.gear = 0; r.energy = 5; run(r, 7, (q) => ({ steer: autopilot(q, WET).steer, pedal: true }), WET); assert.ok(Math.abs(r.dist - s) > 3 || r.crashes, `stuck at ${s} m`); }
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
test('arms out only on the podium with a clear gap, and never while sprinting or on foot', () => {
  const L = T.L, go = (gap, o = {}) => { const me = { t: T, dist: L - 5, v: 8, state: 'ride', ...o }, front = Array.from({ length: o.ahead || 0 }, () => ({ dist: L + 30 })); celebrate(me, [me, ...front, ...(gap ? [{ dist: me.dist - gap }] : [])], 1, DT); return me; };
  assert.ok(go(30).joy > 0); assert.ok(!go(8).joy, 'too close'); assert.ok(!go(30, { ahead: 3 }).joy, 'off the podium'); assert.ok(!go(0, { ahead: 2 }).joy, 'nobody behind'); assert.ok(!go(30, { sprinting: true }).joy); assert.ok(go(30, { sprinting: true, finished: true, dist: L + 1 }).joy > 0); assert.ok(!go(30, { state: 'run' }).joy); assert.ok(!go(30, { dist: L - 60 }).joy, 'too early');
  const w = go(30); for (let i = 0; i < 8 / DT; i++) { w.dist += w.v * DT; celebrate(w, [w, { dist: 0 }], 1, DT); } assert.equal(w.joy, 0); // hands back on the bars, once only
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
