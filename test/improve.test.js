// Keys, gamepad, settings, and rivals whose trouble comes from the trail.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ACTIONS, HELD, Keys, PAD } from '../src/keys.js';
import { both, curve, Pad } from '../src/pad.js';
import { Track, makeRng } from '../src/track.js';
import { COURSES } from '../src/courses.js';
import { DT, mendTime, Rider, Rival, rub } from '../src/physics.js';
const DRY = { wet: 0, heat: 1 },
  WET = { wet: 1, heat: 1 },
  T = new Track(COURSES.loam),
  read = (f) => readFileSync(new URL('../src/' + f, import.meta.url), 'utf8');

test('every action has a key, and no key does two things', () => {
  const k = new Keys(),
    all = Object.values(k.map).flat();
  assert.equal(new Set(all).size, all.length);
  for (const a of HELD) assert.ok(ACTIONS[a], a);
  for (const a of Object.keys(PAD)) assert.ok(ACTIONS[a], a);
  assert.equal(k.action('Backspace'), 'restart');
  assert.equal(k.action('Escape'), 'pause');
  assert.equal(k.action('F5'), null);
});
test('a key given to another action swaps, so nothing is left without one', () => {
  const k = new Keys();
  assert.ok(k.bind('pedal', 'KeyW'));
  assert.equal(k.action('KeyW'), 'pedal');
  assert.equal(k.action('ArrowUp'), 'whip');
  for (const a in k.map) assert.ok(k.map[a].length, a);
  assert.ok(k.bind('hop', 'KeyE'));
  assert.equal(k.action('KeyE'), 'hop');
  assert.equal(k.action('ShiftLeft'), 'sprint', 'sprint keeps its other keys');
  assert.equal(k.bind('hop', 'Escape'), false);
  assert.equal(k.bind('hop', 'MetaLeft'), false);
  k.usual();
  assert.equal(k.action('ArrowUp'), 'pedal');
  assert.equal(k.action('KeyW'), 'whip');
});
test('messages name the key that is printed on this keyboard, or the button', () => {
  const k = new Keys();
  assert.equal(k.token('A'), 'A');
  assert.equal(k.learn({ code: 'KeyA', key: 'q' }), true);
  assert.equal(k.token('A'), 'Q', 'a French keyboard');
  assert.equal(k.learn({ code: 'KeyA', key: 'Q' }), false);
  k.bind('hop', 'KeyJ');
  assert.equal(k.token('space'), 'J');
  k.pad = true;
  assert.equal(k.token('space'), 'A');
  assert.equal(k.token('shift'), 'X');
  assert.equal(k.token('nothing'), 'nothing');
});
test('every key named in a message is one that can be changed', () => {
  const k = new Keys();
  for (const a in k.map) k.map[a] = ['Numpad' + a];
  for (const f of ['hud.js', 'tips.js', 'main.js', 'online.js'])
    for (const [, t] of read(f).matchAll(/\[(↑|↓|←|→|[A-Z]|space|shift|backspace)\]/g))
      assert.notEqual(k.token(t), t, `${t} in ${f}`);
});
const stick = (o = {}) => {
  const b = Array.from({ length: 17 }, () => ({ pressed: false, value: 0 }));
  for (const [i, v] of Object.entries(o.b || {})) b[i] = { pressed: v > 0, value: v };
  return [{ connected: true, mapping: 'standard', axes: [o.x || 0, 0, 0, 0], buttons: b }];
};
test('a gamepad steers and brakes by degrees, and each press counts once', () => {
  assert.equal(curve(0.1), 0);
  assert.equal(curve(1), 1);
  assert.equal(curve(-1), -1);
  assert.ok(curve(0.5) > 0.1 && curve(0.5) < 0.5);
  const did = [],
    menu = [],
    p = new Pad(
      (a) => did.push(a),
      (m) => menu.push(m),
    );
  assert.equal(p.poll(false, true, []), null);
  let o = p.poll(false, true, stick({ x: 1, b: { 6: 0.5, 7: 1, 0: 1, 4: 1 } }));
  assert.equal(o.steer, -1);
  assert.ok(o.brake > 0.4 && o.brake < 0.6);
  assert.equal(o.pedal, true);
  assert.deepEqual(did, ['hop', 'easier']);
  p.poll(false, true, stick({ b: { 0: 1 } }));
  assert.equal(did.length, 2, 'held is not pressed again');
  p.poll(true, true, stick());
  o = p.poll(true, true, stick({ b: { 4: 1, 6: 1 } }));
  assert.equal(o.brakeF, 1);
  assert.equal(o.brakeR, 1);
  assert.equal(o.brake, undefined);
  assert.equal(did.length, 2);
  p.poll(false, false, stick());
  assert.equal(p.poll(false, false, stick({ b: { 13: 1, 9: 1 } })), null);
  assert.deepEqual(menu, ['start', 'next']);
  const keysDown = {
      pedal: true,
      brake: false,
      brakeF: false,
      brakeR: false,
      left: true,
      right: false,
      sprint: false,
      whip: false,
    },
    m = both(keysDown, { pedal: false, steer: -0.5, brake: 0.3, sprint: true });
  assert.equal(m.pedal, true);
  assert.equal(m.sprint, true);
  assert.equal(m.brake, 0.3);
  assert.equal(m.steer, undefined, 'the arrow keys win over a resting thumb');
  assert.equal(both(keysDown, null), keysDown);
});
test('half a trigger brakes less than a key, and a key brakes as it always did', () => {
  const stop = (inp) => {
      const m = new Rider(T);
      m.s = 20;
      m.dist = 20;
      m.reset();
      m.v = 9;
      m.grace = 0;
      for (let i = 0; i < 60; i++) m.step(DT, inp, DRY);
      return m.v;
    },
    none = stop({}),
    half = stop({ brake: 0.4 }),
    full = stop({ brake: true });
  assert.ok(full < half - 0.3 && half < none - 0.3, `${none} ${half} ${full}`);
  assert.equal(stop({ brake: 1 }), full);
  const lever = (inp) => {
    const m = new Rider(T);
    m.s = 20;
    m.dist = 20;
    m.reset();
    m.v = 9;
    for (let i = 0; i < 30; i++) m.step(DT, inp, DRY);
    return m.levR;
  };
  assert.ok(Math.abs(lever({ brakeR: 0.4 }) - 0.4) < 0.01);
  assert.equal(lever({ brakeR: true }), 1);
});
test('settings: nonsense in storage falls back to the usual', async () => {
  const { read: load } = await import('../src/settings.js');
  assert.equal(load('{"all":0.4,"shake":false}').all, 0.4);
  assert.equal(load('{"all":7}').all, 1);
  assert.equal(load('{"all":"loud"}').all, 1);
  assert.equal(load('not json').crowd, 1);
  assert.equal(load('{"shake":false}').shake, false);
  assert.equal(load('null').blur, true);
});
test('a rival with a puncture gets off, keeps out of the way, mends it and rides on', () => {
  for (const what of ['front', 'chain']) {
    const q = new Rival(T, { s: 40, d: 0.2, skill: 1, rng: () => 0.9 });
    for (let t = 0; t < 3; t += DT) q.step(DT, DRY, 5, 9, [q]);
    q._break(what);
    q.walk = false;
    assert.equal(q.state, 'run');
    assert.ok(/puncture|chain/.test(q.news));
    let t = 0;
    while ((q.state !== 'ride' || q.v < 2) && t < 60) {
      t += DT;
      q.step(DT, DRY, 30 + t, 9, [q]);
      if (t > 4 && q.state === 'run') assert.ok(Math.abs(q.d) > 0.5, 'at the side');
    }
    assert.ok(t > mendTime({ flat: what }) && t < mendTime({ flat: what }) + 9, String(t));
    assert.ok(!q.broken);
  }
  const z = T.zones[0],
    q = new Rival(T, { s: T.wrap(z.s0 - 12), d: 0, skill: 1, rng: () => 0.9 });
  q.dist = q.s;
  q.v = 4;
  q._break('rear');
  assert.ok(q.walk, 'the tech zone is closer than a repair');
  let seen = false,
    t = 0;
  while (q.state !== 'ride' && t < 40) {
    t += DT;
    q.step(DT, DRY, 30 + t, 9, [q]);
    seen ||= q.state === 'service';
  }
  assert.ok(seen && t < 20, String(t));
});
test('rivals fall, slip and puncture because of what they ride over, now and then', () => {
  let flats = 0,
    slips = 0,
    falls = 0;
  for (const [seed, env] of [
    [1, DRY],
    [2, WET],
    [3, DRY],
  ]) {
    const R = [1.1, -1.6, 1.6, 0.4, -1.1, -0.4, 1.6].map(
      (d, i) =>
        new Rival(T, {
          s: i < 3 ? -3 : -6.2,
          d,
          skill: 1.12 - 0.04 * i,
          punch: 0.9,
          name: 'r' + i,
          rng: makeRng(seed * 31 + i),
        }),
    );
    for (let t = 0; t < 700 && R.some((r) => r.finishTime == null); t += DT) {
      for (const r of R) {
        const was = r.state;
        r.step(DT, env, t, 2, R);
        if (r.news === 'makes a mistake') slips++;
        if (r.news === 'has a puncture') flats++;
        if (was === 'ride' && r.state === 'crash') falls++;
        r.news = null;
      }
      rub(R, DT, t < 6);
    }
    assert.ok(
      R.every((r) => r.finishTime != null),
      'everyone gets home',
    );
  }
  console.log('   21 rides: punctures', flats, 'mistakes', slips, 'falls', falls);
  assert.ok(slips > 0 && slips < 40);
  assert.ok(flats < 14);
  assert.ok(falls < 14);
});
test('the menu has a level between normal and hard, and it is', () => {
  const m = read('main.js').replace(/\s+/g, ' ').replace(/\{ /g, '{').replace(/ \}/g, '}'),
    pick = (n) =>
      Object.fromEntries(
        [...m.match(new RegExp(n + ' = \\{([^}]*)\\}'))[1].matchAll(/(\w+): (\[[^\]]*\]|[\d.]+)/g)].map(([, k, v]) => [
          k,
          [JSON.parse(v.replace(/(^|[^\d])\./g, '$10.'))].flat(),
        ]),
      );
  assert.ok(
    read('index.html')
      .replace(/\s*(<\/?)\s*/g, '$1')
      .replace(/\s+>/g, '>')
      .includes(
        'data-opt="level"><button value="easy">easy</button><button value="medium">medium</button><button value="hard">hard</button><button value="pro">pro</button>',
      ),
  );
  for (const n of ['SKILL', 'PUNCH', 'SLOW']) {
    const L = pick(n),
      up = n === 'SLOW' ? -1 : 1;
    for (let i = 0; i < L.medium.length; i++) {
      assert.ok(up * L.hard[i] > up * L.medium[i], n);
      assert.ok(up * L.hard[i] < up * L.pro[i], n);
    }
  }
});

test('stamina: advice names the reason it is running out, and says nothing when the legs are fine', async () => {
  const { tiring, SAVE, TIPS } = await import('../src/tips.js'),
    r = {
      state: 'ride',
      stamina: 90,
      energy: 95,
      water: 80,
      bottles: [3],
      snacks: 1,
      cadence: 85,
      pedalling: true,
      sprinting: false,
    },
    say = (p, falling = false) => tiring({ ...r, ...p }, falling);
  assert.equal(say({}), '');
  assert.equal(say({ stamina: 70 }, true), '');
  assert.equal(say({ stamina: 45, sprinting: true }, true), 'sprint');
  assert.equal(say({ stamina: 45, sprinting: true, light: true }, true), 'burst');
  assert.equal(say({ stamina: 25, cadence: 115 }), 'spin');
  assert.equal(say({ stamina: 25, cadence: 50 }), 'grind');
  assert.equal(say({ stamina: 25 }), 'coast');
  assert.equal(say({ stamina: 25, pedalling: false }), '');
  assert.equal(say({ stamina: 40, water: 10 }), 'drink');
  assert.equal(say({ stamina: 40, water: 10, bottles: [0] }), 'dry');
  assert.equal(say({ stamina: 48, energy: 50 }), 'eat');
  assert.equal(say({ stamina: 48, energy: 50, snacks: 0 }), 'hungry');
  assert.equal(say({ stamina: 48, energy: 50, light: true }), '');
  assert.equal(say({ stamina: 5, finished: true }), '');
  for (const gears of ['auto', 'manual'])
    for (const [k, f] of Object.entries(SAVE)) assert.ok(f({ gears, brakes: 'one' }).length < 125, k);
  assert.ok(TIPS.sprint);
});

test('4-cross: the level changes how fast the others are', async () => {
  const { Rival, DT } = await import('../src/physics.js'),
    { Track } = await import('../src/track.js'),
    { COURSES } = await import('../src/courses.js'),
    T = new Track(COURSES.fourcross),
    time = (skill) => {
      const r = new Rival(T, { s: -2, d: 0, skill, punch: 0.75, rng: () => 0.9 });
      let t = 0;
      for (; r.finishTime == null && t < 120; t += DT) r.step(DT, { wet: 0, heat: 0.5, grip: 1, vis: 1 }, t, 1, [r]);
      return r.finishTime;
    },
    [easy, medium, hard, pro] = [0.62, 0.74, 0.85, 1.18].map(time);
  assert.ok(easy > medium + 1 && medium > hard + 1 && hard > pro + 1, `${easy} ${medium} ${hard} ${pro}`);
});
