import * as THREE from 'three';
import { Track, clamp, lerp, smooth, angDiff, noise } from './track.js';
import { COURSES, MODES, courseOf, kindOf } from './courses.js';
import { World, PAL } from './world.js';
import { RED, SPRINGS, BikeModel } from './bike.js';
import {
  DEFAULT,
  sagOf,
  bikeFor,
  BIKES,
  SHOCKS,
  SUSP,
  POSTS,
  PSI,
  makeSetup,
  ratings,
  takeRig,
  stowRig,
  rigOf,
  rackOf,
  INSERTS,
} from './setup.js';
import { Ground } from './ground.js';
import { Mechanic } from './mechanic.js';
import { Podium, SHOW } from './podium.js';
import { Heli, RESCUE } from './heli.js';
import { Weather, WEATHER } from './weather.js';
import { Lamps } from './lamps.js';
import { Remote, COLORS, GRID, GATE, lineup, named, eighth, fullName } from './remote.js';
import { Online } from './online.js';
import {
  firstGear,
  hook,
  Rider,
  Rival,
  autopilot,
  DT,
  contact,
  rub,
  celebrate,
  backward,
  shelter,
  nosing,
  nibble,
} from './physics.js';
import { Sound } from './audio.js';
import { Lens } from './lens.js';
import { store } from './store.js';
import { bestOf } from './bests.js';
import { INTRO, LESSONS, Tutor } from './tutor.js';
import { flying, giveWay, HOLD, Holds, SLOW as SLOWER, troubleSpot } from './enduro.js';
import { LINE, START, StartGate } from './gate.js';
import { Caller, line } from './caller.js';
import { Smooth, Beat } from './smooth.js';
import { HELD, keys } from './keys.js';
import { Pad, both } from './pad.js';
import { Panel, settings } from './settings.js';
import { Hud, fmt } from './hud.js';

const $ = (id) => document.getElementById(id);
const renderer = new THREE.WebGLRenderer({ canvas: $('view'), antialias: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
const scene = new THREE.Scene(),
  cam = new THREE.PerspectiveCamera(50, 1, 0.12, 3200),
  lens3 = new Lens(renderer);
/** one finished picture */
/** the riders who stay sharp when the picture blurs with speed: whoever you watch and the nearest others */
const sharp = () => {
  const w = who(),
    near = rivals
      .filter((r) => r !== w)
      .map((r) => [Math.hypot(r.x - w.x, r.z - w.z), r])
      .filter((q) => q[0] < 60)
      .sort((a, b) => a[0] - b[0])
      .slice(0, 3)
      .map((q) => q[1]);
  return [w, ...near];
};
const draw = () => {
  ground.cloud.material.uniforms.who.value.copy(world.fade.value); // the world is built anew for every course
  lens3.helmet(pov);
  const now = performance.now();
  weather.soak(renderer, now);
  world.near = lens3.lite ? 0.6 : lens3.scale < 0.62 ? 0.75 : 1;
  world.stream(cam.position.x, cam.position.z, fresh);
  fresh = false;
  if (!debug.hold) lens3.pace(now);
  lens3.render(
    scene,
    cam,
    weather.view,
    now / 1000,
    mode === 'menu' || !opts || stage || !settings.blur ? null : sharp(),
  );
};
let fresh = true;
const newHere = !store.get('loam.opts');
if (newHere && store.get('loam.met') == null) store.set('loam.met', ''); // nothing introduced yet, on later visits either
if (store.get('loam.more') == null) store.set('loam.more', newHere ? '0' : '1'); // the first time, the menu starts with the few choices that matter
const opts = {
  course: 'loam',
  weather: 'sun',
  laps: '2',
  stages: '5',
  time: 'day',
  level: 'medium',
  gears: 'auto',
  descents: 'free',
  brakes: 'one',
  feed: newHere ? 'auto' : 'self',
  ...DEFAULT,
  ...JSON.parse(store.get('loam.opts') || '{}'),
};
if (!store.get('loam.free')) {
  store.set('loam.free', '1');
  if (opts.descents === 'bit') opts.descents = 'free';
} // a bit of braking help used to be the default; now riders brake for themselves until they ask
if (!store.get('loam.levels')) {
  store.set('loam.levels', '1');
  opts.level = { normal: 'medium', tough: 'hard', hard: 'pro' }[opts.level] || opts.level;
} // the levels used to be called easy, normal, tough and hard
if (!['easy', 'medium', 'hard', 'pro'].includes(opts.level)) opts.level = 'medium';
if (!BIKES[opts.bike]) opts.bike = DEFAULT.bike; // a saved bike that no longer exists
if (opts.bar) {
  opts.barF = opts.barR = opts.bar;
  delete opts.bar;
} // settings saved before pressure was per tyre
if (!COURSES[opts.course]) opts.course = 'loam';
const syncs = [],
  rig = () => {
    const swapped = takeRig(opts, kindOf(opts.course));
    if (swapped) syncs.forEach((f) => f());
    return swapped;
  };
opts.rigFor = '';
rig(); // a bike of its own for each discipline
const typed = () => ({
  name: opts.name,
  color: opts.color,
  number: opts.number,
  woman: !!opts.woman,
  bike: rigOf(opts),
});
let track, world, hud, mechanics, weather;
const sound = new Sound();
sound.women = (i) => !!(i ? rivals[i - 1] : me)?.woman; // whose voice is a woman's: 0 is the player
let built = null,
  builtStages = 0;
/** the menu asks for another course than the one standing there, or for more or fewer stages of it */
const stale = () => built !== opts.course || (track.stages.length > 0 && builtStages !== +opts.stages);
function build() {
  world?.dispose();
  built = opts.course;
  rig();
  track = new Track(courseOf(opts.course, +opts.stages));
  builtStages = track.stages.length;
  world = new World(scene, track);
  hud = new Hud(track);
  mechanics = track.zones.map((z) => new Mechanic(world.scene, track, z));
  if (weather) weather.world = world;
  fresh = true;
}
build();
weather = new Weather(scene, world);
/** enduro can be raced after dark, with a lamp on the bar and one on the helmet */
const dark = () => opts.time === 'night' && kindOf(built) === 'enduro',
  lamps = new Lamps(scene);
function lampsOn() {
  const on = dark();
  weather.dark(on);
  if (!on && !lamps.on) return;
  if (on) lamps.stand(track);
  lamps.on = on;
  [model, ...models, ...traffic.map((q) => q.m)].forEach((q) => q?.lit(on));
  if (on) lamps.near(stage ? cam.position : who());
  if (on && !stage) lamps.ride(who(), whoModel());
}
lens3.onlite = (lite) => {
  lamps.bar.castShadow = !lite;
  const s = weather.light.shadow,
    n = lite ? 1536 : 4096;
  if (s.mapSize.x === n) return;
  s.mapSize.set(n, n);
  s.map?.dispose();
  s.map = null;
};
const resize = () => {
  if (!innerWidth || !innerHeight) return; // a hidden window has no size
  renderer.setSize(innerWidth, innerHeight, false);
  lens3.size(innerWidth, innerHeight, renderer.getPixelRatio());
  cam.aspect = innerWidth / innerHeight;
  cam.updateProjectionMatrix();
};
addEventListener('resize', resize);
resize();

// ---- dirt, dust and spray
const ground = new Ground(scene),
  burst = (n, v, c, r = who()) => ground.burst(track, r, n, v, weather.wet, c);

// ---- race state
// the levels: how good the slowest and the fastest rival are. On medium a clean ride ends mid-field and a really good one wins
const SKILL = { easy: [0.62, 0.84], medium: [0.74, 0.95], hard: [0.85, 1.08], pro: [0.95, 1.18] },
  PUNCH = { easy: 0.4, medium: 0.75, hard: 0.9, pro: 1 };
let watching = false,
  focus = 0; // spectating: which rival is followed
const ORANGE = '#f07a1e',
  FORKS = [ORANGE, RED, '#e8e3d5', ORANGE, '#2b3134', RED, '#e8e3d5']; // fork leg colours down the field
// after the race: the prize giving on the start straight. While it is on, everything that follows a rider follows the podium instead.
let stage = null,
  star = null,
  top3 = [];
const endStage = () => {
  cam.clearViewOffset();
  stage?.dispose();
  stage = star = null;
  grounded();
};
/** helicopters in the air, one for each rider who has to be fetched */
const lifts = new Map(),
  DNF = 9999,
  grounded = () => {
    for (const h of lifts.values()) h.dispose();
    lifts.clear();
  };
/** the practice course is ridden alone, unless friends are in or it is only being watched */
const solo = () => !!track.course.practice && !watching && !net?.on;
/** a downhill race has four riders and no laps */
const laps = () => (track.run ? 1 : +opts.laps),
  slots = () => (track.course.kind === 'four' ? GATE : GRID);
/** watching a downhill: one rider on the hill at a time, slowest first, like the real thing. `heat`: whose turn it is, their clock, and the pause before they go */
const alone = () => ['down', 'enduro'].includes(track.course.kind),
  staged = () => track.stages.length > 0;
const turns = () => alone() && watching && !net?.on;
let heat = null;
/** downhill is ridden alone against the clock: the others have already set their times. With friends everyone goes together */
const trial = () => alone() && !watching && !net?.on;
let clocks = [],
  split = 0;
/** downhill with friends: everyone is on the hill together and can be seen, but rides right through the others */
const ghosts = () => alone() && !!net?.on;
/** where the time is compared: at three points of a downhill, or at the end of every stage but the last */
const marks = () =>
  staged() ? track.stages.slice(0, -1).map(([, b]) => b) : [0.25, 0.5, 0.75].map((q) => q * track.run);
/** enduro: slow riders to catch on the stages. { r, m, stage } */
let traffic = [],
  fastest = [], // the best time of the others on each stage
  holds = null;
const SLOW = { easy: [1.1, 1.3], medium: [1.035, 1.18], hard: [0.975, 1.11], pro: [0.94, 1.06] };
/** one clean run by a computer rider, timed at the splits, then stretched to suit each of the seven */
function rideClocks(field) {
  const r = new Rival(track, { s: -2, d: 0, skill: 1, punch: 1, rng: () => 0.9 }),
    at = [];
  const at_ = marks();
  let t = 0;
  for (let n = 0; r.finishTime == null && n < 900 / DT; n++) {
    if (r.dist >= LINE && track.timed(r.dist)) t += DT; // their clock starts at the wand too
    r.step(DT, weather.env, t, 1, [r]);
    if (r.dist > at_[at.length]) at.push(t);
  }
  const [a, b] = SLOW[opts.level].map((q) => (dark() ? q * 1.03 : q)); // everyone is a little slower in the dark
  return field.map((g, i) => {
    let k = 0;
    const f = lerp(a, b, clamp(i + Math.random() * 3 - 1, 0, field.length - 1) / (field.length - 1)),
      slip = Math.random() < 0.12 ? Math.floor(Math.random() * (at.length + 1)) : 9,
      leg = [...at, r.finishTime].map(
        (q, n, l) => (k += (q - (l[n - 1] || 0)) * f * (0.985 + Math.random() * 0.03) + (n === slip ? 6 : 0)),
      );
    return { name: g.name, color: g.color, skin: g.skin, woman: g.woman, splits: leg.slice(0, -1), t: leg.at(-1) };
  });
}
const who = () => star || (watching ? rivals[focus] : me),
  whoModel = () => (watching ? models[focus] : model);
let me,
  model,
  rivals = [],
  models = [],
  mode = 'menu',
  count = 0,
  playerCam = +(store.get('loam.cam') || 0) % 4,
  auto = false,
  acc = 0,
  clock = 0,
  finishT = 0;
const inp = {
  mine: true,
  pedal: false,
  brake: false,
  brakeF: false,
  brakeR: false,
  left: false,
  right: false,
  sprint: false,
  whip: false,
};

// who starts where: the player alone, or everyone in an online race, then computer riders
let grid = lineup([typed()]),
  my = 0,
  net = null;
const helmetFor = (c) => (c === '#f6f1e4' ? '#2b3134' : '#f6f1e4');
const myModel = () =>
  new BikeModel(scene, {
    frame: grid[my].color,
    jersey: grid[my].color,
    helmet: helmetFor(grid[my].color),
    fork: SPRINGS[opts.shock] || ORANGE,
    setup: bikeFor(kindOf(built), opts),
    number: grid[my].number,
    name: opts.name || '',
    woman: !!grid[my].woman,
  });
/** friends' names float above them */
const tagOf = new Map(),
  tags = () => {
    tagOf.clear();
    $('tags').replaceChildren();
    for (const r of rivals)
      if (r.human && net?.on) {
        const e = document.createElement('span');
        e.textContent = r.name;
        e.style.borderColor = r.color;
        $('tags').append(e);
        tagOf.set(r, e);
      }
  };
function tagging() {
  for (const [r, e] of tagOf) {
    e.classList.toggle('talk', net.talk.has(net.slotId[r.slot]));
    proj.set(r.x, r.y + 2.35, r.z);
    const far = proj.distanceTo(cam.position);
    lens3.bend(proj.project(cam), cam.aspect);
    const on = far < 110 && proj.z < 1 && Math.abs(proj.x) < 1.1 && Math.abs(proj.y) < 1;
    e.style.opacity = on ? clamp(1.6 - far / 80, 0.35, 1) : 0;
    if (on)
      e.style.transform = `translate(${((proj.x * 0.5 + 0.5) * innerWidth).toFixed(1)}px,${((-proj.y * 0.5 + 0.5) * innerHeight).toFixed(1)}px) translate(-50%,-100%)`;
  }
}
function setup(menu) {
  grid = named(grid, kindOf(built));
  endStage();
  model?.dispose();
  models.forEach((m) => m.dispose());
  traffic.forEach((q) => q.m.dispose());
  traffic = [];
  track.items.forEach((i) => {
    i.takenAt = -99;
    i.missAt = -9;
  });
  me = new Rider(track, {
    s: slots()[my][0],
    d: slots()[my][1],
    laps: menu ? 999 : laps(),
    setup: bikeFor(kindOf(built), opts),
  });
  Object.assign(me, { slot: my, name: grid[my].name, color: grid[my].color, woman: !!grid[my].woman });
  model = myModel();
  mechanics.forEach((m) => m.setTyre(opts.front));
  split = 0;
  clocks = !menu && trial() ? rideClocks(grid.filter((g, i) => i !== my)) : [];
  if (trial()) {
    me.s = track.wrap(-2);
    me.dist = -2;
    me.d = 0;
    me.reset();
    me.dist = -2;
  }
  let bots = 0;
  const [a, b] = SKILL[opts.level];
  const others =
    solo() || trial()
      ? []
      : grid
          .slice(0, slots().length)
          .map((g, i) => ({ g, i }))
          .filter(({ i }) => i !== my);
  rivals = others.map(({ g, i }) => {
    const at = { name: g.name, color: g.color, s: turns() ? -2 : slots()[i][0], d: turns() ? 0 : slots()[i][1] };
    return Object.assign(
      net?.on && !menu && (g.human || !net.host_)
        ? new Remote(track, { ...at, human: g.human })
        : new Rival(track, {
            ...at,
            skill: lerp(b, a, bots++ / (track.course.kind === 'four' ? 2 : 6)),
            punch: menu ? 0 : PUNCH[opts.level],
          }),
      { slot: i, human: !!g.human, skin: g.skin, woman: !!g.woman },
    );
  });
  models = others.map(
    ({ g }, i) =>
      new BikeModel(scene, {
        frame: g.color,
        jersey: g.color,
        helmet: g.human ? helmetFor(g.color) : g.color === '#39464b' ? '#e8e3d5' : '#2b3134',
        fork: g.human ? SPRINGS[g.bike?.shock] || ORANGE : FORKS[i % FORKS.length],
        name: g.name,
        number: g.number,
        skin: g.skin,
        woman: !!g.woman,
        setup: bikeFor(kindOf(built), g.bike || DEFAULT),
      }),
  );
  if (ghosts() && !menu) models.forEach((m) => m.ghost());
  tags();
  holds = staged() && !menu && !watching ? new Holds(track.stages, !!net?.on) : null;
  if (holds) slowRiders();
  me.wentAt = null;
  acc = 0;
  mechanics.forEach((m) => m.reset());
  me.gear = firstGear(me) + 1;
  me.grace = 6;
  me.help = helping();
  me.carve = true; // the bike helps whoever plays to ride the berms
  ground.clear();
  if (watching) {
    // the player's place in the field goes to an eighth rider
    rivals.push(
      new Rival(track, {
        name: opts.name || eighth(kindOf(built)),
        color: grid[0].color,
        s: turns() ? -2 : slots()[0][0],
        d: turns() ? 0 : slots()[0][1],
        skill: lerp(b, a, Math.random()),
        punch: PUNCH[opts.level],
      }),
    );
    models.push(
      new BikeModel(scene, {
        frame: grid[0].color,
        jersey: grid[0].color,
        helmet: helmetFor(grid[0].color),
        fork: ORANGE,
        name: opts.name || eighth(kindOf(built)),
        number: grid[0].number,
        woman: !!grid[0].woman,
        setup: bikeFor(kindOf(built), DEFAULT),
      }),
    );
    model.root.visible = false;
    focus = 0;
    me.laps = laps();
  }
  heat = turns()
    ? { n: 0, t: 0, wait: 0, list: rivals.map((_, i) => i).sort((a, b) => rivals[a].skill - rivals[b].skill) }
    : null;
  if (heat) {
    focus = heat.list[0];
    rivals.forEach((r) => (r.skill += (Math.random() - 0.5) * 0.16));
  } // not every run goes to form, so the last rider down does not always win
  if (heat) document.body.dataset.runs = '';
  else delete document.body.dataset.runs;
  view.yaw = who().yaw;
  hud.cache = {};
  hud.tipText = '';
  $('tip').className = '';
}
/** Two of the field may have a bad day: they limp along a stage at less than half speed. You only catch one when you are much faster than everybody else; otherwise they are never seen and nothing happened to them */
function slowRiders() {
  const list = grid.filter((g) => !g.human).slice(-Math.min(2, track.stages.length)),
    all = clocks.length ? clocks : rideClocks(list);
  fastest = track.stages.map((_, k) => Math.min(...all.map((c) => (c.splits[k] ?? c.t) - (c.splits[k - 1] || 0))));
  traffic = list.map((g, i) => {
    const r = new Rival(track, { name: g.name, color: g.color, s: 0, d: 0, skill: 0.6 }),
      m = new BikeModel(scene, {
        frame: g.color,
        jersey: g.color,
        helmet: '#2b3134',
        fork: FORKS[i],
        name: g.name,
        number: g.number,
        skin: g.skin,
        woman: !!g.woman,
        setup: bikeFor(kindOf(built), DEFAULT),
      }),
      c = clocks.find((q) => q.name === g.name);
    const q = { r, m, c, stage: i };
    trouble(q);
    return q;
  });
}
/** puts a slow rider at the side of the trail in their stage, waiting to get going again */
function trouble(q) {
  const { r } = q,
    s = troubleSpot(track, q.stage),
    d = (q.stage % 2 ? 1 : -1) * (track.width(s) - 0.4),
    p = track.at(s, d);
  Object.assign(r, { s, dist: s, d, home: 0, lane: 0, v: 0, dv: 0, vy: 0, x: p.x, z: p.z, yaw: p.th, state: 'ride' });
  q.on = false; // not there until you have earned it
  q.asked = false;
  Object.assign(r, { waits: true, asked: false, give: 0, hearT: 0, shoutT: 0, balance: 100, hook: null, stage: null });
  r.y = r.gPrev = track.surf(s, d);
  r.pitch = Math.atan(track.surf(s + 0.5, d) - track.surf(s - 0.5, d));
}
function pushOn(env) {
  for (const q of traffic) {
    const r = q.r;
    if (me.dist > r.dist + 45 && q.stage + traffic.length < track.stages.length) {
      q.stage += traffic.length;
      trouble(q);
    }
    if (!q.asked && r.dist - me.dist < SLOWER.wake + 12 && r.dist > me.dist) {
      q.asked = true;
      const [a, b] = track.stages[q.stage];
      q.on = me.wentAt != null && flying(me.time - me.wentAt, fastest[q.stage], (me.dist - a) / (b - a));
      if (q.on && q.c) {
        q.c.t += fastest[q.stage];
        for (let k = q.stage; k < q.c.splits.length; k++) q.c.splits[k] += fastest[q.stage];
      }
    }
    if (!q.on) continue;
    if (mode === 'race' && giveWay(r, me, DT)) {
      hud.say('“rider!”', false, 1.2);
      caller.shout('rider!', sound.muted ? 0 : settings.all, me.woman);
    }
    if (r.waits || r.dist > track.run + 30) continue;
    const was = r.dist - me.dist;
    r.step(DT, env, 99, 999, [r]);
    if (mode === 'race') contact(me, r, DT);
    if (was > 0 && r.dist < me.dist && me.state === 'ride' && r.state === 'ride')
      handle({ type: 'pass', name: r.name, sprint: me.sprinting });
    if (r.cue) {
      feel(r, r.cue, me);
      r.cue = null;
    }
  }
}
/** stopped at the line of a stage, or waiting for friends */
function holding() {
  const p = holds.at,
    e = holds.step(
      DT,
      me,
      rivals.filter((r) => r.human && r.remote && r.finishTime == null && !r.evac).map((r) => r.dist),
    );
  if (!e) return;
  if (e === 'hold') {
    const name = track.course.names?.[p.stage];
    if (p.top && holds.late) {
      me.time += holds.late;
      me.lateBy = (me.lateBy || 0) + holds.late;
      hud.say(`${holds.late} s late: added to your time`, true, 3);
    } else if (net?.on && track.stages.length)
      hud.say(p.top ? 'waiting for everyone at the start' : 'waiting for everyone: you climb together', false, 6);
    else if (p.top) hud.say(`stage ${p.stage + 1}${name ? `: ${name}` : ''}`, true, 2);
  } else if (e === 'climb') hud.say('everyone is here: up to the next stage', false, 3);
  else if (e === 'go') {
    me.wentAt = me.time;
    if (opts.gears === 'auto') me.launch();
    hud.say('go', true, 1);
    sound.play('go');
  } else {
    hud.say(String(e), true, 0.9);
    if (!sound.count(e) && e <= 5) sound.play('beep');
  }
}
/** the clock in front of the rider at the start of a stage, and the same one on your screen */
function showDue() {
  const p = holds?.at,
    on = mode === 'race' && !!p && p.top && !me.finished && !me.evac;
  hud.due(p?.stage, on && !holds.held ? holds.due : null);
  if (!staged()) return;
  const left = on ? (holds.held ? holds.left : holds.due) : (heat?.hold ?? null);
  if (me.wentAt != null && me.time - me.wentAt < 1.5 && !holds?.held) world.dueClock('go', '#5dff86');
  else if (left == null) world.dueClock(on && holds.held ? 'wait' : '--:--', '#ffb52e');
  else if (on && !holds.held) {
    const s = Math.ceil(Math.abs(left));
    world.dueClock(
      `${left < 0 ? '+' : ''}${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`,
      left < 0 ? '#ff5a46' : '#ffb52e',
    );
  } else world.dueClock(String(Math.max(1, Math.min(HOLD.count, Math.ceil(left)))), '#5dff86');
}
const order = () =>
  watching
    ? [...rivals].sort((a, b) => (a.finishTime ?? 1e9) - (b.finishTime ?? 1e9) || b.dist - a.dist)
    : [me, ...rivals].sort(
        (a, b) =>
          (a === me ? (me.finished ? me.total : 1e9) : (a.finishTime ?? 1e9)) -
            (b === me ? (me.finished ? me.total : 1e9) : (b.finishTime ?? 1e9)) || b.dist - a.dist,
      );
const proj = new THREE.Vector3(),
  race = {
    get rivals() {
      return heat ? [] : rivals;
    },
    screen() {
      if (pov) return { x: innerWidth / 2, y: innerHeight * 0.6 };
      proj.set(me.x, me.y + 2.35, me.z).project(cam);
      return { x: (proj.x * 0.5 + 0.5) * innerWidth, y: (-proj.y * 0.5 + 0.5) * innerHeight };
    },
  };

const save = () =>
  store.set('loam.opts', JSON.stringify({ ...stowRig(opts), ...(net?.role === 'guest' ? net.own : {}) })); // the host's course choice is not mine to keep
function menu() {
  mode = 'menu';
  watching = false;
  ended = false;
  grid = lineup([typed()]);
  my = 0;
  delete document.body.dataset.watch;
  courseCard();
  auto = false;
  document.body.dataset.mode = 'menu';
  setup(true);
  weather.start(opts.weather === 'changeable' || opts.weather === 'random' ? 'sun' : opts.weather);
}
function start(watch = false, online = null, quick = false) {
  grounded();
  document.activeElement?.blur?.();
  if (watch !== true) {
    store.set('loam.rode', '1');
    $('new').hidden = true;
  }
  if (!online) {
    grid = lineup([typed()]);
    my = 0;
  }
  ended = false;
  tableT = 0;
  watching = watch === true;
  if (watching) document.body.dataset.watch = '';
  else delete document.body.dataset.watch;
  sound.start();
  sound.hush();
  save();
  setup(false);
  weather.start(online?.sky || opts.weather);
  mode = online ? 'wait' : 'count';
  count = quick ? 2.4 : 3.6;
  startGate = trial() && !staged() ? new StartGate(quick ? START.open + 1 : START.from) : null; // starting again: no need to wait the whole ten seconds
  me.inGate = !!startGate;
  raceT = falls = 0;
  rung = new Set();
  tv = null;
  document.body.dataset.mode = 'race';
  // the practice lap teaches the keys; the first race of each kind says what is new in it
  tutor = null;
  const kind = kindOf(built);
  if (!watching && solo()) tutor = new Tutor(LESSONS, opts);
  else if (!watching && !met.has(kind)) {
    tutor = new Tutor(INTRO[kind], opts);
    met.add(kind);
    store.set('loam.met', [...met].join());
  }
  hud.say(online ? 'waiting for everyone' : 'ready', true, online ? 20 : 1);
  for (const k of HELD) inp[k] = false;
}
/** the race or its countdown is running; a pause goes back to whichever it was */
const live = () => mode === 'race' || mode === 'count';
const helping = () => ({ help: 1, bit: 0.5 })[opts.descents] || 0;
/** Falling a lot: three times in 75 seconds. Asked once, while they lie there, and never again after a no */
const caller = new Caller();
let startGate = null; // the downhill start, while it is a race against the clock
let tutor = null; // the lessons of this race, if there are any
const met = new Set((store.get('loam.met') ?? (newHere ? '' : 'xco,four,down')).split(',').filter(Boolean)); // kinds of race already introduced
let tumbles = [],
  offerAt = 0,
  offered = false;
function tumbled() {
  if (watching || auto || offered || opts.descents !== 'free') return;
  tumbles = [...tumbles.filter((t) => clock - t < 75), clock];
  if (tumbles.length >= 3) offerAt = clock + 1.6;
}
function offer() {
  offerAt = 0;
  if (mode !== 'race' || me.evac || me.finished || opts.descents !== 'free') return;
  offered = true;
  if (net?.on) return hud.say('falling a lot? the menu has help with braking', false, 4); // nobody can stop a race with friends in it
  pause(true);
  document.body.dataset.mode = 'offer';
}
function answer(how) {
  if (how) {
    opts.descents = how;
    me.help = helping();
    save();
    syncs.forEach((f) => f());
    courseCard();
  }
  pause(false);
  if (how) hud.say('braking help is on: change it in the menu', false, 3);
}
$('offer').onclick = (e) => {
  const b = e.target.closest('button');
  if (b) answer(b.value);
};
let pausedIn = 'race';
function pause(on = live()) {
  if (net?.on) {
    if (mode === 'race' || mode === 'count' || mode === 'wait')
      document.body.dataset.mode = on && document.body.dataset.mode === 'race' ? 'pause' : 'race';
    return;
  } // nobody can stop a race with friends in it
  if (on && live()) {
    pausedIn = mode;
    mode = 'pause';
    document.body.dataset.mode = 'pause';
  } else if (!on && mode === 'pause') {
    mode = pausedIn;
    document.body.dataset.mode = 'race';
  }
}
const bests = () =>
  bestOf(
    { ...opts, dark: dark(), laps: staged() ? `s${track.stages.length}` : laps() },
    mode === 'menu' ? null : weather.kind,
  );
/** the end of a watched race: everyone home, or half a minute after the winner */
function results() {
  $('next').hidden = true;
  mode = 'done';
  finishT = 9;
  const L = track.goal(laps()),
    T = raceT,
    rows = order().map((r) => ({
      r,
      name: r.name,
      color: r.color,
      t: r.finishTime ?? T + (L - r.dist) / Math.max(3, r.dist / T),
    }));
  top3 = rows.slice(0, 3).map((q) => q.r);
  $('rtitle').textContent = rows[0].name + ' wins';
  $('rtime').textContent = fmt(rows[0].t);
  $('rows').innerHTML = table(rows);
  $('stats').textContent =
    `${track.course.label}, ${staged() ? `${track.stages.length} ${track.stages.length === 1 ? 'stage' : 'stages'}` : track.run ? 'one run' : `${opts.laps} ${opts.laps === '1' ? 'lap' : 'laps'}`}. ${falls} ${falls === 1 ? 'fall' : 'falls'}.`;
  $('again').textContent = 'watch again';
}
const safe = (t) => String(t).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`),
  table = (rows) =>
    rows
      .map(
        (r, i) =>
          `<tr class="${r.me ? 'me' : ''}"><td>${i + 1}</td><td><i style="background:${r.color}"></i>${safe(r.name)}</td><td>${r.t >= DNF ? 'airlifted' : r.out ? 'still racing' : i ? '+' + (r.t - rows[0].t).toFixed(1) : fmt(r.t)}</td></tr>`,
      )
      .join('');
/** everyone with a time: their own if they are home, a guess from their pace if not */
let ended = false,
  tableT = 0;
function standings(final) {
  const L = track.goal(laps()),
    T = me.finished ? me.total + finishT : me.time + (me.evac ? finishT : 0);
  return [me, ...rivals, ...clocks]
    .map((r) => {
      const t = r === me ? (me.finished ? me.total : null) : r.splits ? r.t : r.finishTime,
        home = t != null,
        down = r.evac && !home;
      return {
        r,
        me: r === me,
        name: r === me ? opts.name || (net?.on ? r.name : 'you') : r.human || r.remote ? r.name : fullName(r.name),
        color: r.color,
        t: down ? DNF : home ? t : Math.max(T, T + (L - r.dist) / Math.max(3, r.dist / T)),
        out: !home && !final,
      };
    })
    .sort((a, b) => a.t - b.t);
}
const nth = (n) => ['1st', '2nd', '3rd'][n - 1] || n + 'th';
/** the table while friends are still out on the course */
function waiting() {
  const rows = standings(false),
    i = rows.findIndex((r) => r.me);
  $('rtitle').textContent = me.evac ? 'airlifted' : nth(i + 1) + ' place';
  $('rows').innerHTML = table(rows);
  $('again').disabled = !ended;
}
/** the host has called the end: the same result for everybody */
function closeRace(list) {
  if (mode === 'menu') return;
  const all = [me, ...rivals],
    rows = list
      .map(([slot, t]) => {
        const r = all.find((o) => o.slot === slot);
        return r && { r, me: r === me, name: r === me ? opts.name || r.name : r.name, color: r.color, t };
      })
      .filter(Boolean)
      .sort((a, b) => a.t - b.t);
  if (rows.length < 3) return;
  if (!me.finished && !me.evac) {
    hud.say('race over', true, 2.5);
    $('rtime').textContent = 'did not finish in time';
    $('stats').textContent = '';
    $('again').textContent = 'back to lobby';
    mode = 'done';
    finishT = 0;
  }
  ended = true;
  top3 = rows.slice(0, 3).map((q) => q.r);
  $('rtitle').textContent = me.evac ? 'airlifted' : nth(rows.findIndex((r) => r.me) + 1) + ' place';
  $('rows').innerHTML = table(rows);
  $('again').disabled = false;
}
function finish() {
  $('next').hidden = !solo();
  $('again').textContent = net?.on ? 'back to lobby' : solo() ? 'ride again' : 'race again';
  $('again').disabled = !!net?.on;
  tableT = 0;
  mode = 'done';
  finishT = 0;
  me.total = me.time;
  const place = clocks.length ? 1 + clocks.filter((c) => c.t < me.total).length : order().indexOf(me) + 1,
    { key, label } = bests(),
    old = +store.get(key) || Infinity,
    pb = me.total < old;
  if (pb) store.set(key, me.total);
  const rows = standings(!net?.on);
  top3 = rows.slice(0, 3).map((q) => q.r);
  hud.say(solo() ? 'practice done' : nth(place), true, 2.5);
  $('rtitle').textContent = solo() ? 'practice done' : nth(place) + ' place';
  $('rtime').textContent = fmt(me.total) + (pb ? ' · personal best' : ` · best ${fmt(old)}`) + ` (${label})`;
  $('rows').innerHTML = table(rows);
  $('stats').textContent = [
    stageTimes(),
    me.lapTimes.length > 1 ? `fastest lap ${fmt(Math.min(...me.lapTimes))}` : '',
    ...tally(me),
  ]
    .filter(Boolean)
    .join(' · ');
}

/** an enduro, stage by stage */
function stageTimes() {
  if (track.stages.length < 2) return '';
  const at = [0, ...(me.board || []).map((b) => b.t), me.total];
  return `stages ${at
    .slice(1)
    .map((t, i) => (t - at[i]).toFixed(1))
    .join(' / ')} s`;
}
/** how the ride went, leaving out what did not happen */
function tally(r) {
  const n = (k, one, many) => (k ? [`${k} ${k === 1 ? one : many}`] : []);
  return [
    ...(r.crashes ? n(r.crashes, 'crash', 'crashes') : ['no crashes']),
    ...n(r.punctures, 'puncture', 'punctures'),
    ...n(r.chains, 'snapped chain', 'snapped chains'),
    ...(r.lateBy ? [`${r.lateBy} s of penalties for being late`] : []),
    ...(r.bestAir >= 0.3 ? [`longest air ${r.bestAir.toFixed(1)} s`] : []),
  ];
}
/** a landing nobody rides away from: the run is over, and the helicopter does the rest */
function evacuated(e) {
  $('next').hidden = true;
  $('again').textContent = net?.on ? 'back to lobby' : 'ride again';
  $('again').disabled = !!net?.on;
  tableT = 0;
  mode = 'done';
  finishT = 0;
  $('rtitle').textContent = 'airlifted';
  $('rtime').textContent = `${e.g.toFixed(1)} g landing`;
  $('rows').innerHTML = table(standings(!net?.on));
  $('stats').textContent =
    `${Math.round(clamp(track.run - me.dist, 0, track.run))} m from the finish · ${fmt(me.time)} on the clock · ${tally(me).join(' · ')}`;
}
/** sends a helicopter to whoever needs one, and flies the ones already out */
function rescue(dt) {
  if (!ghosts() && !me.evac && !lifts.size) return sound.chopper(0);
  let loud = 0;
  for (const r of [me, ...rivals]) {
    if (!r.evac || lifts.has(r)) continue;
    const m = r === me ? model : models[rivals.indexOf(r)];
    if (m) lifts.set(r, new Heli(scene, track, r, m));
  }
  for (const [r, h] of lifts) {
    h.update(dt);
    loud = Math.max(loud, h.loud(cam.position.x, cam.position.y, cam.position.z));
    if (r === me && h.cue('call', RESCUE.call)) hud.say('the helicopter is on its way', false, 3);
    if (r === me && h.cue('bye', RESCUE.lift + 0.6)) {
      hud.say('off to get checked over', false, 3);
      world.react('wild', 0.8);
    }
    if (dt && h.t > RESCUE.over - 0.8 && h.t < RESCUE.leave + 0.8 && Math.random() < dt * 40)
      ground.burst(
        track,
        {
          ...r,
          x: h.spot.x + (Math.random() - 0.5) * 5,
          y: h.base,
          z: h.spot.z + (Math.random() - 0.5) * 5,
          v: 0,
          yaw: 0,
          s: r.s,
          d: r.d,
        },
        2,
        3.4,
        weather.wet,
      );
  } // the downwash
  sound.chopper(dt ? loud : 0);
}

// ---- input
const follow = (n) => {
  const o = order(),
    i = o.indexOf(rivals[focus]);
  focus = rivals.indexOf(o[(i + n + o.length) % o.length]);
  view.pos = null;
  tv = null;
};
function brakeKeys() {
  const two = opts.brakes === 'two';
  keys.two = two;
  $('kbrake').textContent = two ? `${keys.label('brakeF')} / ${keys.label('brakeR')}` : keys.label('brake');
  $('kbraket').textContent = two ? 'front / rear brake' : 'brake';
}
/** write the names of the keys wherever they are shown: they differ between keyboards, can be changed, and turn into buttons on a gamepad */
function relabel() {
  document.querySelectorAll('[data-key]').forEach(
    (e) =>
      (e.textContent = e.dataset.key
        .split(' ')
        .map((a) => (a[0] === '+' ? keys.all(a.slice(1)) : keys.label(a)))
        .join(' ')),
  );
  brakeKeys();
  hud.cache = {};
  hud.tipText = '';
}
/** straight back to the start line. On your own at once; in a race with others you are asked to press twice */
let askedAt = -9;
function restart() {
  if (net?.on || !(live() || mode === 'done' || mode === 'pause')) return;
  if (mode === 'race' && !watching && !trial() && !solo() && clock - askedAt > 2.5) {
    askedAt = clock;
    return hud.say('[backspace] again to restart', false, 2.5);
  }
  askedAt = -9;
  start(watching, null, true);
}
/** a key or button that is pressed, not held */
function act(a) {
  if (a === 'restart') return restart();
  if (a === 'mic') return net.on && net.voice.toggle();
  if (a === 'mute') return hud.say(sound.mute() ? 'sound off' : 'sound on');
  if (a === 'pause') return pause(live());
  if (!live()) return;
  if (watching) {
    if (a === 'camera') {
      watchCam = (watchCam + 1) % WATCH.length;
      view.pos = null;
      tv = null;
      hud.say(WATCH[watchCam][0], false, 1.2);
    } else if (a === 'harder' || a === 'easier') {
      if (!heat) follow(a === 'harder' ? 1 : -1);
      else if (a === 'harder') skipRun();
    }
    return;
  }
  tutor?.did(a);
  if (a === 'harder') me.shift(1);
  else if (a === 'easier') me.shift(-1);
  else if (a === 'camera') {
    playerCam = (playerCam + 1) % 4;
    store.set('loam.cam', playerCam);
    hud.say(['chase camera', 'high camera', 'close camera', "rider's view"][playerCam], false, 1.2);
  } else if (mode !== 'race') return;
  else if (a === 'drink') me.drink();
  else if (a === 'eat') me.eat();
  else if (a === 'hop') me.hop();
  else if (a === 'flat' && solo()) me.cut(me.punctures % 2 ? 'rear' : 'front');
  else if (a === 'reset' && me.state === 'ride') {
    me.reset();
    hud.say('back on the trail');
  }
}
/** a gamepad while nobody is riding */
function padMenu(what) {
  if (document.body.dataset.mode === 'podium') {
    if (what === 'ok' || what === 'start') document.body.dataset.mode = 'done';
    return;
  }
  const set = panel.on,
    shown = document.body.dataset.mode,
    box = set
      ? '#settings'
      : { welcome: '#welcome', menu: '#menu, #garage', pause: '#pause', offer: '#offer', done: '#done' }[shown],
    main = { welcome: 'wlearn', menu: 'go', pause: 'resume', offer: 'helpme', done: 'again' }[shown];
  if (!box) return;
  if (what === 'back')
    return set
      ? panel.open(false)
      : shown === 'pause' || shown === 'offer'
        ? pause(false)
        : shown === 'done'
          ? $('tomenu').click()
          : 0;
  const all = [...document.querySelectorAll(box)]
      .flatMap((b) => [...b.querySelectorAll('button:not(:disabled), input[type=checkbox]')])
      .filter((b) => b.offsetParent),
    i = all.indexOf(document.activeElement);
  if (what === 'start' && !set) $(main).click();
  else if (what === 'ok') (i >= 0 ? all[i] : set ? $('setclose') : $(main)).click();
  else if (all.length) {
    const n = i < 0 ? Math.max(0, all.indexOf($(main))) : (i + (what === 'next' ? 1 : -1) + all.length) % all.length;
    all[n].focus();
    all[n].scrollIntoView({ block: 'nearest' });
  }
}
const pad = new Pad(act, padMenu);
let held = null;
/** which of the two is in use decides what the messages call the buttons */
function using(gamepad) {
  if (keys.pad === gamepad) return;
  keys.pad = gamepad;
  relabel();
}
function gamepad() {
  held = pad.poll(opts.brakes === 'two', live());
  if (pad.live) {
    delete document.body.dataset.touch;
    if (held?.used || pad.down.some(Boolean)) using(true);
  }
}
addEventListener('keydown', (e) => {
  if (e.target.matches?.('input:not([type=range]):not([type=checkbox])')) return; // typing a name
  if (stage && document.body.dataset.mode === 'podium' && ['Enter', 'Space', 'Escape'].includes(e.code)) {
    document.body.dataset.mode = 'done';
    e.preventDefault();
    return;
  } // straight to the results
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (document.body.dataset.mode === 'offer' && !e.repeat && (e.code === 'KeyY' || e.code === 'KeyN'))
    return answer(e.code === 'KeyY' ? 'bit' : '');
  const racing = live(),
    a = keys.action(e.code);
  if (keys.learn(e)) relabel();
  using(false);
  if (watching && racing && (e.code.startsWith('Arrow') || e.code === 'Space')) {
    e.preventDefault();
    if (e.code === 'ArrowRight' && !(heat && e.repeat)) act('harder');
    else if (e.code === 'ArrowLeft') act('easier');
    return;
  }
  if (!a) return;
  if (racing || (a === 'restart' && mode !== 'menu')) e.preventDefault();
  if (HELD.includes(a)) {
    if (racing && !watching && (opts.brakes === 'two' || (a !== 'brakeF' && a !== 'brakeR'))) inp[a] = true;
    return;
  }
  if (!e.repeat) act(a);
});
addEventListener('keyup', (e) => {
  const a = keys.action(e.code);
  if (a in inp) inp[a] = false;
});
addEventListener('blur', () => {
  for (const k of HELD) inp[k] = false;
  pause(true);
});
$('courses').innerHTML = Object.entries(COURSES)
  .map(([id, c]) => `<button value="${id}">${c.label}</button>`)
  .join('');
document.querySelectorAll('[data-opt]').forEach((g) => {
  const k = g.dataset.opt,
    sync = () =>
      g.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', b.value === String(opts[k])));
  g.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b || (net?.role === 'guest' && ['course', 'weather', 'laps', 'stages', 'time', 'level'].includes(k))) return;
    queueMicrotask(() => net?.changed());
    if (k === 'course') {
      if (b.value !== opts.course) {
        opts.course = b.value;
        rig();
        sync();
        swapCourse();
      }
      return;
    }
    opts[k] = b.value;
    sync();
    if (k === 'stages' && stale()) swapCourse();
    if (['laps', 'weather', 'time', 'descents'].includes(k)) courseCard();
    if (k === 'brakes') brakeKeys();
    if (['bike', 'front', 'rear', 'susp', 'shock', 'post', 'insert'].includes(k)) garage(true);
    if (k === 'weather') weather.start(b.value === 'changeable' || b.value === 'random' ? 'sun' : b.value);
  });
  sync();
  syncs.push(sync);
});
// modes: each remembers the course you last picked in it
const lastOf = { xco: 'loam', enduro: 'finale', four: 'fourcross', down: 'blackrun' };
$('modes').innerHTML = Object.entries(MODES)
  .map(([k, v]) => `<button value="${k}">${v}</button>`)
  .join('');
$('modes').onclick = (e) => {
  const b = e.target.closest('button');
  if (b && b.value !== kindOf(opts.course)) $('courses').querySelector(`[value=${lastOf[b.value]}]`).click();
};
// everything beyond the course is folded away until asked for, with a line saying what is chosen
const NAMES = (k) => document.querySelector(`[data-opt=${k}] [value="${opts[k]}"]`)?.textContent || '';
function folds() {
  const open = (k) => (store.get(k) ?? store.get('loam.more')) === '1',
    more = open('loam.more'),
    tune = open('loam.tune'),
    kind = kindOf(opts.course),
    night = opts.time === 'night' && kind === 'enduro';
  document.querySelector('[data-opt=weather] [value=dusk]').hidden = night; // there is no golden hour after dark
  if (night && opts.weather === 'dusk') {
    opts.weather = 'sun';
    syncs.forEach((f) => f());
  }
  $('more').hidden = !more;
  $('tune').hidden = !tune;
  for (const [b, t, on] of [
    ['moreb', 'race', more],
    ['tuneb', 'bike', tune],
  ]) {
    $(b).setAttribute('aria-expanded', on);
    $(b).firstElementChild.textContent = `${on ? 'fewer' : 'more'} ${t} options`;
  }
  $('moresum').textContent = more
    ? ''
    : [NAMES('weather'), NAMES('gears').replace(/ \(.*/, '') + ' gears', 'downhills: ' + NAMES('descents')].join(' · ');
  $('tunesum').textContent = tune
    ? ''
    : [
        kind === 'xco' ? NAMES('bike') : { four: 'enduro bike', enduro: 'enduro bike', down: 'downhill bike' }[kind],
        NAMES('front') + ' and ' + NAMES('rear') + ' tyres',
      ].join(' · ');
}
for (const [b, box, key] of [
  ['moreb', 'more', 'loam.more'],
  ['tuneb', 'tune', 'loam.tune'],
])
  $(b).onclick = () => {
    store.set('loam.tune', $('tune').hidden ? '0' : '1'); // each keeps its own state
    store.set(key, $(box).hidden ? '1' : '0');
    folds();
    if (!$(box).hidden) $(b).scrollIntoView({ block: 'start', behavior: settings.shake ? 'smooth' : 'auto' }); // what has just opened comes into view
  };
$('new').hidden = !newHere && !!(store.get('loam.rode') || store.get('loam.opts'));
/** straight into a race on this course */
function rideOn(course) {
  opts.course = course;
  syncs.forEach((f) => f());
  if (built !== course) {
    rig();
    build();
    menu();
    garage(false);
  }
  start();
}
$('learn').onclick = $('wlearn').onclick = () => rideOn('practice');
$('wskip').onclick = () => {
  store.set('loam.rode', '1');
  document.body.dataset.mode = 'menu';
  $('go').focus();
};
$('relearn').onclick = () => {
  if (net.on) return hud.say('leave your friends’ race first', false, 3);
  panel.open(false);
  rideOn('practice');
};
$('next').onclick = (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  rideOn(b.value);
};
// course picker
function courseCard() {
  const c = track.course,
    mine = bests(),
    best = mine.key && +store.get(mine.key),
    before = +store.get(mine.old),
    step = 8,
    X = track.px,
    Z = track.pz,
    x0 = Math.min(...X),
    x1 = Math.max(...X),
    z0 = Math.min(...Z),
    z1 = Math.max(...Z);
  let d = '';
  for (let i = 0; i < Math.min(track.N, track.span / track.ds); i += step)
    d += `${i ? 'L' : 'M'}${X[i].toFixed(0)} ${Z[i].toFixed(0)}`;
  folds();
  $('lapbox').hidden = !!track.run;
  $('stagebox').hidden = $('timebox').hidden = !staged();
  const kind = kindOf(built);
  document.querySelectorAll('.feed').forEach((e) => (e.hidden = kind === 'down'));
  lastOf[kind] = built;
  $('modes')
    .querySelectorAll('button')
    .forEach((b) => b.setAttribute('aria-pressed', b.value === kind));
  $('courses')
    .querySelectorAll('button')
    .forEach((b) => (b.hidden = kindOf(b.value) !== kind));
  $('go').dataset.text = c.practice ? 'start practice' : kind === 'down' ? 'start run' : 'start race';
  if (!net?.on) $('go').textContent = $('go').dataset.text;
  $('cplace').textContent = c.place;
  $('cnote').textContent = c.note;
  $('cstats').textContent =
    `${staged() ? stageLine() : track.run ? `${Math.round(track.run / 10) * 10} m long · ${Math.round(track.py[0] - track.samp(track.py, track.run))} m down` : `${(track.L / 1000).toFixed(1)} km lap · ${Math.round(track.climb)} m climbing`}${best ? ` · best ${fmt(best)} (${mine.label})` : before ? ` · earlier best ${fmt(before)}` : ''}`;
  $('cmap').setAttribute('viewBox', `${x0 - 14} ${z0 - 14} ${x1 - x0 + 28} ${z1 - z0 + 28}`);
  const big = Math.max(1, Math.max(x1 - x0, z1 - z0) / 330);
  $('cmap').innerHTML =
    `<path d="${d}${track.run ? '' : 'Z'}" style="stroke-width:${(6 * big).toFixed(1)}"/><circle cx="${X[0]}" cy="${Z[0]}" r="${(11 * big).toFixed(1)}"/>`;
}
/** what the menu says about an enduro */
function stageLine() {
  const n = track.stages.length,
    m = track.stages.reduce((t, [a, b]) => t + b - a, 0);
  let up = 0;
  for (let s = 1; s < track.run; s++) up += Math.max(0, track.samp(track.py, s) - track.samp(track.py, s - 1));
  return `${n} ${n === 1 ? 'stage' : 'stages'}, ${Math.round(m / 10) * 10} m against the clock${` · ${Math.round(up / 5) * 5} m to climb`}`;
}
function swapCourse() {
  const l = $('loading');
  l.hidden = false;
  setTimeout(() => {
    l.hidden = true;
    if (!stale() || mode !== 'menu') return;
    build();
    menu();
    garage(false);
  }, 40);
} // let the message paint first
// bike setup panel
function garage(rebuild) {
  for (const k of ['barF', 'barR']) {
    const psi = clamp(Math.round((+opts[k] || DEFAULT[k]) * PSI), 17, 35),
      txt = `${psi} psi / ${(psi / PSI).toFixed(2)} bar`;
    opts[k] = psi / PSI;
    $(k).value = psi;
    $(k + 'v').textContent = txt;
    $(k).setAttribute('aria-valuetext', txt);
  }
  if (!SUSP[opts.susp]) opts.susp = DEFAULT.susp;
  if (!SHOCKS[opts.shock]) opts.shock = DEFAULT.shock;
  $('shocknote').textContent = SHOCKS[opts.shock].note;
  $('suspnote').textContent = SUSP[opts.susp].note;
  if (!POSTS[opts.post]) opts.post = DEFAULT.post;
  $('postnote').textContent = POSTS[opts.post].note;
  if (!INSERTS[opts.insert]) opts.insert = DEFAULT.insert;
  $('insertnote').textContent = INSERTS[opts.insert].note;
  const kind = kindOf(opts.course),
    ride = bikeFor(kind, opts),
    big = kind !== 'xco';
  $('bikebox').hidden = $('postbox').hidden = big;
  $('suspbox').hidden = !big && opts.bike === 'hardtail';
  document
    .querySelectorAll('[data-opt=front] button, [data-opt=rear] button')
    .forEach((b) => (b.hidden = !rackOf(kind).includes(b.value))); // the race decides the bike
  const usual = sagOf(ride.bike);
  sagOf(ride.bike, opts.sagF, opts.sagR).forEach((v, i) => {
    const k = i ? 'sagR' : 'sagF',
      pc = Math.round(v * 100),
      txt = `${pc}%${Math.abs(v - usual[i]) < 0.005 ? ' (usual)' : ''}`;
    $(k).value = pc;
    $(k + 'v').textContent = txt;
    $(k).setAttribute('aria-valuetext', txt);
  });
  $('sagRbox').hidden = ride.bike === 'hardtail';
  const s = ratings(ride);
  $('bikenote').textContent = BIKES[ride.bike]?.note || '';
  $('kg').textContent = s.kg.toFixed(1) + ' kg';
  for (const k of ['pedal', 'speed', 'climb', 'down', 'dry', 'wet', 'rough', 'puncture'])
    $('s-' + k).style.transform = `scaleX(${s[k] / 100})`;
  $('rigfor').textContent = { xco: 'XCO', four: '4-cross', down: 'downhill' }[kind];
  save();
  me.setup = makeSetup(ride);
  if (rebuild) {
    model.dispose();
    model = myModel();
    mechanics.forEach((m) => m.setTyre(opts.front));
  }
}
for (const k of ['barF', 'barR'])
  $(k).oninput = (e) => {
    opts[k] = +e.target.value / PSI;
    garage(false);
  };
for (const k of ['sagF', 'sagR'])
  $(k).oninput = (e) => {
    opts[k] = +e.target.value / 100;
    garage(false);
  };
$('go').onclick = () => (net.on ? net.begin() : start());
$('watch').onclick = () => start(true);
$('resume').onclick = () => pause(false);
$('restart').onclick = () => start(watching, null, true);
$('pset').onclick = $('mset').onclick = () => panel.open(true);
$('again').onclick = () => (net.on ? net.again() : start(watching));
$('quit').onclick = $('tomenu').onclick = () => (net.on ? net.leave() : menu());

// ---- events from the simulation
const SAY = {
  thirsty: ['thirsty: press [D] to drink', false],
  parched: ['dehydrated! [D] to drink', false],
  tired: ['out of breath: let go of [↑] and coast', false],
  bonk: ['bonked! let your heart rate settle', false],
  recovered: ['heart rate back under control', false],
  service: ['mechanic is on it', false],
  fixed: ['wheel changed, go!', false],
};
function handle(e) {
  if (settings.buzz && !e.theirs) {
    const k =
      { crash: 1, puncture: 0.7, chain: 0.7, save: 0.6, hang: 0.5, wheel: 0.5, shoulder: 0.4, clip: 0.5 }[e.type] ??
      (e.type === 'land' ? e.impact / 9 : e.type === 'rock' ? e.sev / 9 : 0);
    pad.buzz(k, e.type === 'crash' ? 380 : 110);
  }
  sound.play(e.type, e);
  if (e.type === 'surge') hud.say(e.k > 0.75 ? 'perfect pump' : 'pump', e.k > 0.75, 0.6);
  if (e.type === 'service') me.flat === 'chain' ? sound.chainFix() : sound.wheelChange();
  if (SAY[e.type] && !(opts.feed === 'auto' && e.type === 'thirsty' && me.sips)) hud.say(...SAY[e.type]);
  if (e.type === 'fixed' && e.wheel === 'chain') hud.say(e.self ? 'chain joined, go!' : 'new chain, go!');
  else if (e.type === 'fixed' && e.self) hud.say('it holds air, go!');
  if (e.type === 'strain') hud.say('chain is crunching: let go of [↑] to shift');
  if (e.type === 'chain') {
    hud.say('chain snapped!', true, 2.4);
    view.shake = 0.6;
    burst(5, 2, PAL.stone);
  }
  if (['crash', 'puncture', 'chain'].includes(e.type) || e.text === 'landed sideways!')
    world.react('gasp', e.type === 'crash' ? 1 : 0.8);
  else if (e.type === 'remount' || e.type === 'lap') world.react('wild', 0.6);
  else if (e.whip) world.react('wild', 1.2 + 0.7 * e.whip);
  else if (e.type === 'finish' || e.type === 'whip') world.react('wild', 1);
  if (e.type === 'peg') {
    sound.pole(e.k);
    view.shake = Math.max(view.shake, 0.35 * e.k);
  }
  if (e.type === 'rail' && e.k > 0.3) {
    hud.say('front wheel caught a root');
    view.shake = Math.max(view.shake, 0.3 * e.k);
  }
  if (e.type === 'save') {
    hud.say('saved it!', true, 1.4);
    view.shake = Math.max(view.shake, 0.7);
    sound.scrap(1, 0);
    sound.play('skidsave');
    world.react('gasp', 0.7);
  }
  if (e.type === 'hang') {
    hud.say('hanging on!', true, 1.1);
    view.shake = Math.max(view.shake, 0.45);
    sound.scrap(0.7, 0);
    world.react('gasp', 0.5);
  }
  if (e.type === 'pass') {
    world.react('wild', e.sprint ? 1 : 0.35);
    if (e.sprint) hud.say(`flew past ${e.name}!`);
  }
  if (e.type === 'msg') hud.say(e.text);
  else if (e.type === 'crash') {
    hud.say(e.why, true, 2.2);
    tumbled();
    burst(22, 3);
    view.shake = 1;
  } else if (e.type === 'puncture') {
    hud.say(e.wheel + ' puncture!', true);
    mechanics.forEach((m) => m.setTyre(opts[e.wheel]));
    view.shake = 0.5;
    burst(8, 2);
  } else if (e.type === 'rock') {
    view.shake = Math.max(view.shake, clamp(e.sev * 0.05, 0, 0.5));
    burst(3, 1.5, PAL.stone);
  } else if (e.type === 'wheel') {
    view.shake = Math.max(view.shake, 0.1 + 0.3 * e.k);
    if (e.first && e.k > 0.2) hud.say(e.mine ? `touched ${e.name}'s wheel` : `${e.name} clipped your wheel`);
  } else if (e.type === 'shoulder') {
    view.shake = Math.max(view.shake, 0.18 * e.k);
    sound.scrap(e.k, 0);
    sound.scrap(e.k * 0.85, 1 + rivals.findIndex((r) => r.name === e.name), 0.14);
  } else if (e.type === 'clip') {
    view.shake = Math.max(view.shake, 0.12 + 0.3 * e.k);
    sound.scrap(e.k, 0);
    if (e.k > 0.25) hud.say(`clipped ${e.what}`);
  } else if (e.type === 'splash') ground.splash(me);
  else if (e.type === 'land') {
    burst(Math.round(e.impact * 4), 1.4 + e.impact * 0.2);
    view.shake = Math.max(view.shake, clamp(e.impact * 0.06, 0, 0.5));
    if (e.air > 0.45) hud.say(`${e.air.toFixed(1)} s air`);
  } else if (e.type === 'pickup') hud.say(e.kind === 'water' ? 'fresh bottle' : 'snack in the pocket');
  else if (e.type === 'lap')
    hud.say(`${e.lap === me.laps - 1 ? 'last lap' : 'lap ' + (e.lap + 1)} · ${fmt(e.time)}`, true);
  else if (e.type === 'finish') finish();
  else if (e.type === 'evac') {
    evacuated(e);
    hud.say(`${e.g.toFixed(1)} g!`, true, 2);
    world.react('gasp', 1);
  }
}

/** second and third let you hear what they think of it, if you are close enough */
function feel(r, mood, near) {
  if (mood && mood !== 'win' && mood !== 'look')
    sound.play(mood, { k: clamp(1.1 - Math.hypot(r.x - near.x, r.z - near.z) / 40, 0, 1) });
}

/** the bell at the line: for whoever starts the last lap first, and again for the rider you are with */
let rung = new Set();
function lastLap(field, laps) {
  if (laps < 2) return;
  const with_ = who();
  for (const r of field) {
    if (rung.has(r) || r.dist < (laps - 1) * track.L) continue;
    const first = !rung.size;
    rung.add(r);
    if (!first && r !== with_) continue;
    const p = track.at(0, 0);
    world.ring();
    sound.play('bell', { k: r === with_ ? 1 : clamp(1 - Math.hypot(with_.x - p.x, with_.z - p.z) / 130, 0, 1) });
  }
}
/** riders shoving each other, and anyone who goes down, as heard from where you are */
function scraps() {
  const w = who();
  [me, ...rivals].forEach((r, i) => {
    if (watching && r === me) return;
    const near = r === w ? 1 : clamp(1.05 - Math.hypot(r.x - w.x, r.z - w.z) / 28, 0, 1),
      down = r.state === 'crash';
    const say = (f) => (r === w ? f() : near > 0.05 && sound.from(r, f)),
      hurt = down && r.smack > 1 ? clamp(r.smack / 9, 0, 1) : 0; // into a tree, at this many m/s
    if (hurt && clock > (r.hurtT || 0)) {
      say(() => sound.ouch(hurt, i));
      r.hurtT = clock + 1.4;
      r.smack = 0;
    } else if (down && !r.yelled) {
      say(() => sound.yell(1, i));
      r.hurtT = clock + 0.4; // one voice, one cry at a time
    } else if (r.hurtT - clock > 0.4 || !down) r.smack = 0;
    r.yelled = down;
    if (r.scrap) r === w ? sound.scrap(r.scrap, i) : near > 0.05 && sound.from(r, () => sound.scrap(r.scrap, i, 0.16));
    r.scrap = 0;
  });
}
// ---- timing: when everyone passed each point, so gaps can be given in seconds like on television
let clockT = 0,
  board = null;
const passed = new WeakMap(),
  GRAIN = 5;
function timing(field) {
  clockT += DT;
  for (const r of field) {
    let a = passed.get(r);
    if (!a) passed.set(r, (a = []));
    const i = Math.floor(r.dist / GRAIN);
    if (i >= 0 && a[i] == null) {
      for (let k = a.length; k < i; k++) a[k] ??= clockT;
      a[i] = clockT;
    }
  }
  if (track.run || solo() || trial() || field.length < 3 || mode !== 'race') return;
  const f = who(),
    half = track.L / 2,
    n = Math.max(...field.map((r) => Math.floor(r.dist / half)));
  if (n > 0 && n !== board?.n && n < laps() * 2) board = { n, till: clockT + 9 };
  if (board && Math.floor(f.dist / half) === board.n && !board.mine) {
    board.mine = true;
    board.till = Math.max(board.till, clockT + 6);
  }
  if (board && clockT > (board.drawn || 0) + 0.3) {
    board.drawn = clockT;
    const i = Math.ceil((board.n * half) / GRAIN),
      rows = field.filter((r) => passed.get(r)[i] != null).sort((a, b) => passed.get(a)[i] - passed.get(b)[i]),
      t0 = rows.length ? passed.get(rows[0])[i] : 0;
    hud.board(
      clockT < board.till && rows.length
        ? {
            title:
              board.n % 2
                ? `split ${(board.n + 1) / 2} · ${((board.n * half) / 1000).toFixed(1)} km`
                : `lap ${board.n / 2} · ${((board.n * half) / 1000).toFixed(1)} km`,
            rows: rows.map((r, k) => ({
              n: k + 1,
              name: r === me && !watching ? opts.name || 'you' : r.name,
              color: r.color,
              me: r === f,
              gap: k ? '+' + (passed.get(r)[i] - t0).toFixed(1) : 'leader',
            })),
          }
        : null,
    );
  }
}
/** how many seconds b is behind a */
const apart = (a, b) => {
  const p = passed.get(a),
    k = b.dist / GRAIN,
    i = Math.floor(k);
  if (a.finishTime != null && b.finishTime != null) return b.finishTime - a.finishTime;
  if (!p || i < 0 || p[i] == null) return Math.abs(a.dist - b.dist) / Math.max(4, b.v);
  const e = p[i + 1] ?? clockT;
  return Math.max(0, clockT - (p[i] + (e - p[i]) * (k - i)));
};
const gapTo = (n, f, ahead) =>
  `${n.name} ${ahead ? 'ahead' : 'behind'} ${(ahead ? apart(n, f) : apart(f, n)).toFixed(1)} s`;
let newsT = 0;
function news(f) {
  for (const r of rivals) {
    const w = r.news;
    if (!w) continue;
    r.news = null;
    if (mode !== 'race' || clockT < newsT || r.finishTime != null || Math.abs(r.dist - f.dist) > 70) continue;
    newsT = clockT + 7;
    hud.say(`${r.name} ${w}`, w === 'attacks');
    if (w === 'attacks') world.react('wild', 0.7);
  }
}
/** the downhill start: the countdown goes on while the rider may already be rolling */
function atGate() {
  const e = startGate.step(DT, me.dist);
  if (e === 'away') {
    me.inGate = false;
    hud.say('go', true, 1);
    sound.play('go');
  } else if (e === 'go') {
    hud.say('go when you are ready', false, 4);
    if (!sound.count(0)) sound.play('beep');
  } else if (e) {
    hud.say(String(e), true, 1.1);
    if (!sound.count(e) && !caller.say(line(e), sound.muted ? 0 : settings.all) && e <= START.open) sound.play('beep');
  }
  const use = both(inp, held);
  if (startGate.open && mode === 'count' && (use.pedal || use.sprint || auto)) mode = 'race'; // a foot stays on the ground until they push off
}
/** everybody's clock stops on their own climbs, not on mine */
const ownClock = (r) => {
  r.ride = (r.ride || 0) + (r.finishTime == null && track.timed(r.dist) ? DT : 0);
  r.after ||= []; // their time after each stage
  if (r.dist > marks()[r.after.length]) r.after.push(r.ride);
  return r.ride;
};
function sim() {
  const env = weather.env,
    racing = mode === 'race' || mode === 'done';
  if (startGate && live() && !startGate.away) atGate();
  if (mode === 'count') {
    if (startGate) return;
    const b = Math.ceil(count);
    count -= DT;
    const n = Math.ceil(count);
    // cross-country: foot up on three, and everyone balances on the spot until the off
    if (!track.course.kind || staged())
      for (const r of [me, ...rivals]) r.poise = count > 0 && n <= 3 ? 3 - count + DT : 0;
    if (n !== b && n > 0 && n <= 3) {
      hud.say(String(n), true, 0.9);
      sound.play('beep');
    }
    if (count <= 0) {
      hud.say('go', true, 1);
      sound.play('go');
      mode = 'race';
    }
    return;
  }
  if (mode === 'pause' || mode === 'wait' || stage) return;
  if (watching && mode !== 'menu') return simWatch(env);
  if (mode === 'menu' && track.run && me.dist > track.run + 25) return setup(true); // back to the top for the riders behind the menu
  const stop = mode === 'done' && track.run && me.dist > track.run + 20 + my * 3,
    wait = mode === 'race' && holds?.stops(me),
    use = stop
      ? { steer: 0, brake: true }
      : wait
        ? holds.use(me, autopilot(me, env, 0.5).steer)
        : mode === 'menu' || mode === 'done' || auto
          ? autopilot(me, env, mode === 'done' ? 0.6 : 0.9)
          : both(inp, held);
  me.draft = ghosts() ? 0 : shelter(me, rivals);
  if (use.mine && opts.gears === 'auto') me.autoShift(DT, use.pedal);
  if (use.mine && opts.feed === 'auto') nibble(me);
  me.step(DT, use, env);
  if (holds && mode === 'race') holding();
  if (mode === 'race' || mode === 'done') pushOn(env);
  const field = [me, ...rivals];
  for (const r of rivals)
    r.step(
      DT,
      env,
      staged() ? ownClock(r) : me.finished || me.evac ? ((finishT += DT / rivals.length), me.time + finishT) : me.time,
      mode === 'menu' ? 999 : me.laps,
      ghosts() ? [r] : field,
    );
  for (const r of rivals)
    if (r.cue) {
      feel(r, r.cue, me);
      r.cue = null;
    }
  if ((staged() || !rivals.length) && (me.finished || me.evac)) finishT += DT;
  if (racing) for (const r of field) if (!r.remote) feel(r, celebrate(r, field, me.laps, DT), me);
  if (mode === 'race') lastLap(field, me.laps);
  if (racing) {
    timing(field);
    news(me);
  }
  if (staged() && mode === 'race' && !clocks.length && me.dist > marks()[split]) {
    (me.board ||= []).push({ t: me.time });
    split++;
    hud.say(`stage ${split} done`, true, 2);
  }
  if (clocks.length && mode === 'race') {
    if (me.dist > marks()[split]) {
      const best = Math.min(...clocks.map((c) => c.splits[split])),
        off = me.time - best;
      race.place = 1 + clocks.filter((c) => c.splits[split] < me.time).length;
      race.off = off;
      me.splitAt = me.time;
      (me.board ||= []).push({ off, place: race.place, t: me.time });
      split++;
      if (staged()) hud.say(`stage ${split} done · ${nth(race.place)}`, true, 2.4);
      world.react('wild', off < 0 ? 1 : 0.4);
    }
  }
  // shoulder contact
  if (
    mode === 'race' &&
    !me.finished &&
    !me.kicked &&
    !solo() &&
    track.goal(me.laps) - me.dist < (track.run ? 90 : 220)
  ) {
    me.kicked = true;
    hud.say('sprint for the line!', true);
  }
  if (racing && !ghosts()) {
    for (const r of rivals) {
      const up = r.state !== 'crash';
      contact(me, r, DT);
      if (r.remote && up && r.state === 'crash') {
        net.struck(r.slot, r.fallSide);
        r.state = r.net?.state || 'ride';
        r.balance = 100;
        r.peace = 1.5;
      }
    }
    for (const r of rub(net?.on ? rivals.filter((r) => !r.remote) : rivals, DT, me.time < 6))
      if (mode === 'race' && Math.abs(r.dist - me.dist) < 35) hud.say(`${r.name} goes down`);
  }
  scraps();
  if (mode === 'race') {
    // passing someone: a sprint past brings the house down
    me.burst = me.sprinting ? 1.5 : (me.burst || 0) - DT;
    for (const r of rivals) {
      const g = me.dist - r.dist;
      r.passT = (r.passT ?? 0) - DT;
      if (g < -0.4) r.led = true;
      else if (g > 0.6 && r.led) {
        r.led = false;
        if (me.time > 6 && r.passT <= 0 && me.state === 'ride' && r.state === 'ride' && !me.finished) {
          r.passT = 6;
          handle({ type: 'pass', name: r.name, sprint: me.burst > 0 });
        }
      }
    }
  }
  if (racing) {
    const w = weather.tick(DT);
    if (w) hud.say('weather: ' + w);
  }
  const ev = me.events.splice(0);
  if (mode !== 'menu') ev.forEach(handle);
  for (const r of field) {
    const far = Math.hypot(r.x - me.x, r.z - me.z);
    if (far < 45) ground.tyres(track, r, DT, weather.wet, r === me ? 1 : 0.5 * (1 - far / 45));
  }
}

/** the same race with nobody at the controls */
let raceT = 0,
  falls = 0,
  tv = null,
  watchCam = 0;
function simWatch(env) {
  if (heat) return simRun(env);
  raceT += DT;
  const L = laps(),
    tell = (r, t, big) => hud.say(t, big);
  for (const r of rivals) {
    const down = r.state === 'crash',
      done = r.finishTime != null,
      lap = Math.floor(r.dist / track.L);
    r.step(DT, env, raceT, L, rivals);
    r.time = raceT;
    if (r.finishTime != null && !done) {
      const n = rivals.filter((q) => q.finishTime != null).length;
      if (n === 1) {
        tell(r, `${r.name} wins!`, true);
        world.react('wild', 1);
        sound.play('finish', {});
      } else if (n <= 3) {
        tell(r, `${r.name} takes ${n === 2 ? '2nd' : '3rd'}`);
        world.react('wild', 0.7);
      }
    }
    if (r.state === 'crash' && !down) fell(r);
    if (r === rivals[focus] && r.finishTime == null && Math.floor(r.dist / track.L) > lap && lap >= 0) {
      tell(r, lap + 2 === L ? 'last lap' : `lap ${lap + 2}`);
      world.react('wild', 0.5);
    }
  }
  timing(rivals);
  news(who());
  if (mode === 'race') lastLap(rivals, L);
  for (const r of rivals) feel(r, celebrate(r, rivals, L, DT), who());
  for (const r of rub(rivals, DT, raceT < 6)) fell(r);
  scraps();
  if (mode === 'race') {
    const w = weather.tick(DT);
    if (w) hud.say('weather: ' + w);
    const first = Math.min(...rivals.map((r) => r.finishTime ?? 1e9));
    if (rivals.every((r) => r.finishTime != null && raceT - r.finishTime > 3) || raceT - first > 30) results();
  }
  const f = who();
  for (const r of rivals) {
    const far = Math.hypot(r.x - f.x, r.z - f.z);
    if (far < 45) ground.tyres(track, r, DT, weather.wet, r === f ? 1 : 0.5 * (1 - far / 45));
  }
}
/** one step of the run that is being watched */
function runStep(env, quiet = false) {
  const r = rivals[focus],
    down = r.state === 'crash';
  if (staged()) {
    // they stop at the line of every stage too, and are counted down
    const line = track.stages[r.stagesOn || 0]?.[0] - HOLD.line,
      to = line - r.dist;
    r.limit = to > 0 && to < 30 ? Math.max(0.5, Math.sqrt(2 * 2.2 * Math.max(0, to - 0.2))) : undefined;
    if (heat.hold > 0) {
      const was = Math.ceil(heat.hold),
        n = Math.ceil((heat.hold -= DT));
      if (n < was && n <= HOLD.count && !quiet) {
        hud.say(n > 0 ? String(n) : 'go', true, 0.9);
        if (n < 1) sound.play('go');
        else if (!sound.count(n) && n <= 5) sound.play('beep');
      }
      r.dab = heat.hold > HOLD.stand ? 1 : 0;
      r.poise = heat.hold <= HOLD.stand && heat.hold > 0 ? HOLD.stand - heat.hold + DT : 0;
      if (heat.hold > 0) return '';
      heat.hold = null;
      r.dab = undefined;
    } else if (to < 0.3) {
      r.stagesOn = (r.stagesOn || 0) + 1;
      r.v = 0;
      heat.hold = HOLD.count + HOLD.read;
      return '';
    }
  }
  if (track.timed(r.dist)) heat.t += DT;
  r.step(DT, env, heat.t, 1, [r]);
  r.time = heat.t;
  r.splits ||= [];
  if (r.dist > marks()[r.splits.length]) {
    r.splits.push(heat.t);
    return 'split';
  }
  return r.state === 'crash' && !down ? 'fall' : '';
}
/** what the television clock says about a rider */
const plate = (r, t) => {
  const mine = r === me && !watching,
    g = mine ? grid[my] : grid.find((q) => q.name === r.name);
  return {
    name: mine ? opts.name || r.name : fullName(r.name),
    number: g?.number,
    t,
    splits: r.board || [],
  };
};
const homes = () => rivals.filter((q) => q.finishTime != null).sort((a, b) => a.finishTime - b.finishTime),
  signed = (n) => `${n < 0 ? '−' : '+'}${Math.abs(n).toFixed(1)}`;
function simRun(env) {
  if (mode !== 'race' && mode !== 'done') return;
  raceT += DT;
  const r = rivals[focus];
  if (heat.wait > 0) {
    if ((heat.wait -= DT) <= 0) {
      hud.say('go', true, 0.8);
      sound.play('beep');
    }
  } else {
    const was = r.finishTime,
      what = runStep(env);
    if (what === 'fall') fell(r);
    if (what === 'split') {
      const n = r.splits.length - 1,
        rest = rivals.filter((q) => q !== r && q.finishTime != null && q.splits).map((q) => q.splits[n]);
      (r.board ||= []).push({
        off: rest.length ? heat.t - Math.min(...rest) : null,
        place: 1 + rest.filter((t) => t < heat.t).length,
        t: heat.t,
      });
      if (rest.length) {
        heat.off = heat.t - Math.min(...rest);
        heat.place = 1 + rest.filter((t) => t < heat.t).length;
        world.react('wild', heat.off < 0 ? 1 : 0.4);
      }
    }
    if (was == null && r.finishTime != null) {
      arrived(r);
      heat.home = 4.5;
    }
    if (r.finishTime != null && mode === 'race' && (heat.home -= DT) <= 0) {
      nextRun();
      return;
    }
  }
  if (mode === 'race') {
    const w = weather.tick(DT);
    if (w) hud.say('weather: ' + w);
  }
  feel(r, null, r);
  scraps();
  ground.tyres(track, r, DT, weather.wet, 1);
}
function arrived(r) {
  const h = homes(),
    i = h.indexOf(r);
  heat.place = i + 1;
  heat.off = h.length > 1 ? r.finishTime - h[i ? 0 : 1].finishTime : null;
  hud.say(
    i
      ? `${fmt(r.finishTime)}, ${nth(i + 1)}`
      : h.length > 1
        ? `${r.name} takes the lead!`
        : `${r.name}: ${fmt(r.finishTime)}`,
    !i,
    3,
  );
  world.react('wild', i ? 0.5 : 1);
  sound.play('finish', {});
}
function nextRun() {
  if (++heat.n >= heat.list.length) return results();
  focus = heat.list[heat.n];
  Object.assign(heat, { t: 0, wait: 2.6, off: null, place: 0, hold: null });
  view.pos = null;
  tv = null;
  view.yaw = rivals[focus].yaw;
  hud.say(
    `${rivals[focus].name}, ${heat.n === heat.list.length - 1 ? 'the last rider' : `rider ${heat.n + 1} of ${heat.list.length}`}`,
    true,
    2.2,
  );
}
/** on to the next rider: this one finishes the run out of sight, so the time still counts */
function skipRun() {
  if (mode !== 'race') return;
  const r = rivals[focus];
  heat.wait = 0;
  for (let n = 0; r.finishTime == null && n < 900 / DT; n++) runStep(weather.env, true);
  r.finishTime ??= heat.t;
  r.events?.splice(0);
  nextRun();
}
/** once the leaders are home and have had their moment at the line */
const liftable = (r) => {
  const m = r === me ? model : models[rivals.indexOf(r)];
  if (!m || r.evac) return null;
  m.detail(-1);
  m.bike.userData.scale = m.root.scale.x;
  return m.bike;
};
function ceremony() {
  const look = (r) => ({
    name: r === me && !net?.on ? opts.name || 'you' : r.name,
    color: r.color,
    skin: r.skin,
    woman: r.woman,
    helmet: undefined,
  });
  const f = who();
  stage = new Podium(world.scene, track, top3.map(look), track.course.label, liftable(top3[0]));
  star = Object.assign(Object.create(f), stage.star, {
    v: 0,
    vl: 0,
    state: 'podium',
    hr: 90,
    stamina: 100,
    braking: false,
    pedalling: false,
    sprinting: false,
    wheelspin: 0,
    bump: 0,
    joy: 0,
  });
  tagOf.clear();
  $('tags').replaceChildren();
  model.root.visible = false;
  for (const m of [...models, ...traffic.map((q) => q.m)]) m.root.visible = false;
  model.firstPerson(false);
  pov = false;
  view.pos = null;
  ground.clear();
  $('hud').style.transition = '';
  document.body.dataset.mode = 'podium';
}
function fell(r) {
  if (r.fellT > raceT - 1) return;
  r.fellT = raceT;
  falls++;
  const f = who();
  if (r === f || Math.hypot(r.x - f.x, r.z - f.z) < 40) {
    hud.say(`${r.name} goes down`, r === f);
    burst(18, 2.6, undefined, r);
    sound.play('crash', r === f ? {} : { at: r });
    world.react('gasp', 1);
    if (r === f) view.shake = 0.7;
  }
}

// ---- camera: high and long-lensed, looking down on the rider
const VIEWS = [
    { back: 5.6, up: 3.15, ahead: 9 },
    { back: 13, up: 9, ahead: 7 },
    { back: 3.9, up: 2.3, ahead: 9 },
  ], // high enough to look over the rider's head at the trail, which leaves them in the lower part of the picture
  BAYVIEW = { back: 4.4, up: 1.9, ahead: 0 },
  OVERVIEW = { back: 4.6, up: 4.2, ahead: 1.6 },
  view = { yaw: 0, shake: 0, pos: null, look: new THREE.Vector3(), c: { ...VIEWS[0] } },
  want = new THREE.Vector3(),
  lk = new THREE.Vector3();
let pov = false;
const eye = new THREE.Vector3(),
  eyeOff = new THREE.Vector3(),
  gaze = new THREE.Quaternion(),
  lens = (fov, near) => {
    if (cam.fov !== fov) {
      cam.fov = fov;
      cam.near = near;
      cam.updateProjectionMatrix();
    }
  };
// the views in watch mode; 4 is a row of cameras standing beside the trail
const WATCH = [
    ['trackside cameras', 4],
    ['chase camera', 0],
    ['high camera', 1],
    ['close camera', 2],
    ["rider's view", 3],
  ],
  tvLook = new THREE.Vector3();
/** spectators standing at this spot, or between it and the trail where the riders come into view */
/** how much of the trail near s a camera at p, y cannot see for the ground in between: banks, crests, the hillside */
function hillside(p, y, s) {
  let n = 0;
  for (const at of [-15, -10, -5, 0, 5]) {
    const q = track.at(s + at),
      top = track.surf(s + at, 0) + 0.8;
    for (let t = 0.12; t < 0.9; t += 0.13)
      if (track.ground(lerp(p.x, q.x, t), lerp(p.z, q.z, t), s + at * t) > lerp(y, top, t) - 0.1) {
        n++;
        break;
      }
  }
  return n * 1.6;
}
function blocked(p, s) {
  let n = 0;
  for (const at of [-9, -4, 0, 5]) {
    const q = track.at(s + at),
      dx = q.x - p.x,
      dz = q.z - p.z,
      L = Math.hypot(dx, dz);
    for (const o of world.people) {
      const a = ((o.x - p.x) * dx + (o.z - p.z) * dz) / L,
        side = Math.abs((o.x - p.x) * dz - (o.z - p.z) * dx) / L;
      if (a > -1.2 && a < L && side < 0.55 + (a < 3 ? 0.5 : 0)) n += a < 3 ? 3 : 0.8;
    }
  }
  return n;
}
function trackside(f, dt) {
  pov = false;
  for (const m of models) m.firstPerson(false);
  view.pos = null;
  view.yaw = f.yaw;
  const gone = tv ? track.delta(f.s, tv.s) : 99;
  if (gone > 13 || gone < -48) {
    // stand somewhere ahead with a clear view
    let best = null;
    for (let k = 0; k < 28; k++) {
      const s = track.wrap(f.s + (gone === 99 ? 9 : 18) + (k % 14) * 1.3),
        sd = (k + (tv?.n || 0)) % 2 ? 1 : -1,
        out = track.width(s) + 2.6 + (k % 3) * 1.3,
        p = track.at(s, sd * out),
        near = track.nearest(p.x, p.z),
        y = Math.max(track.terrain(p.x, p.z), track.ground(p.x, p.z, s)),
        over = y - track.surf(s, 0),
        eye = Math.max(y + (track.fast ? 2.3 : 1.5), track.surf(s, 0) + 1.1);
      const bad =
        hillside(p, eye, s) +
        (track.treeHit(p.x, p.z, 1.5) ? 5 : 0) +
        blocked(p, s) +
        (track.zoneAt(s) ? 4 : 0) +
        (Math.abs(track.delta(near.s, s)) > 25 ? 6 : 0) +
        Math.max(0, Math.abs(over) - 2) * 2 +
        (track.deck(s) > 0.1 ? 4 : 0) +
        k * 0.05;
      if (!best || bad < best.bad) best = { bad, s, x: p.x, y: eye, z: p.z };
    }
    tv = { ...best, n: (tv?.n || 0) + 1, cut: true };
  }
  const d = Math.hypot(tv.x - f.x, tv.y - f.y, tv.z - f.z),
    fov = clamp(2 * Math.atan(2.7 / d) * 57.3, 13, 62);
  if (tv.cut) {
    tvLook.set(f.x, f.y + 0.9, f.z);
    tv.fov = fov;
    tv.cut = false;
  } else tvLook.lerp(lk.set(f.x + Math.sin(f.yaw) * 0.4, f.y + 0.9, f.z + Math.cos(f.yaw) * 0.4), Math.min(1, dt * 13));
  tv.fov = lerp(tv.fov, fov, Math.min(1, dt * 4));
  lens(tv.fov, 0.3);
  view.shake *= Math.max(0, 1 - 6 * dt);
  cam.position.set(tv.x + noise(clock * 0.7, 2) * 0.04, tv.y + noise(clock * 0.8, 5) * 0.04, tv.z);
  cam.lookAt(tvLook);
  cam.updateMatrixWorld();
  world.fade.value.set(f.x, f.y + 0.9, f.z).applyMatrix4(cam.matrixWorldInverse);
}
/** Through the rider's eyes. Falls back to an outside view for crashes and wheel changes. */
/** Falling, with the camera still on the helmet: it goes where the head goes and tumbles with it, only smoothed the way an action camera steadies its picture */
function tumbleView(f, dt, fresh) {
  const up = f.stage === 'run' || f.stage === 'jump' ? 1 : f.stage === 'rise' || f.stage === 'fetch' ? 0.8 : 0,
    head = (view.head ||= new THREE.Quaternion());
  view.up = lerp(view.fell ? view.up : up, up, Math.min(1, dt * 3));
  whoModel().gaze(gaze, view.up);
  if (!view.fell) head.copy(fresh ? gaze : cam.quaternion);
  view.fell = 1;
  head.slerp(gaze, 1 - Math.exp(-dt * 9));
  eye.y = Math.max(eye.y, track.ground(eye.x, eye.z, f.s) + 0.16);
  if (fresh) cam.position.copy(eye);
  else cam.position.lerp(eye, 1 - Math.exp(-dt * 22));
  cam.quaternion.copy(head);
  cam.updateMatrixWorld();
  eyeOff.copy(cam.position).sub(f);
  view.yaw = f.yaw;
  view.pitch = f.pitch * 0.75;
  view.roll = 0;
  view.shake *= Math.max(0, 1 - 6 * dt);
  view.pos = null;
  world.fade.value.set(0, 0, 1e4);
}
function riderView(dt, fresh) {
  const f = who();
  lens3.going = f.v;
  whoModel().root.updateMatrixWorld(true);
  whoModel().eye(eye);
  if (f.state === 'crash') return tumbleView(f, dt, fresh);
  if (view.fell > 0) view.fell = Math.max(0, view.fell - dt * 2.5);
  eye.x -= f.x;
  eye.y -= f.y;
  eye.z -= f.z; // steady the head, not the ride
  if (fresh) eyeOff.copy(eye);
  else eyeOff.lerp(eye, Math.min(1, dt * 11));
  cam.position.set(f.x, f.y, f.z).add(eyeOff);
  // like a stabilised action camera: the horizon hardly tips and the head follows a little late, so the bars swing and lean underneath
  const look = fresh ? f.yaw : view.yaw + angDiff(f.yaw + f.steer * 0.16, view.yaw) * Math.min(1, dt * 8);
  view.yaw = look;
  view.pitch = lerp(fresh ? f.pitch * 0.75 : view.pitch, f.pitch * 0.75, Math.min(1, dt * 7));
  view.roll = lerp(fresh ? 0 : view.roll, f.lean * 0.26, Math.min(1, dt * 6));
  view.shake *= Math.max(0, 1 - 6 * dt);
  // ground that is torn up shakes the camera in bursts, more the faster it is ridden
  const torn = f.air || !settings.shake ? 0 : clamp(track.roughAt(f.s, f.d) * 7, 0, 1) * clamp(f.v / 11, 0, 1.2);
  view.buzz = lerp(view.buzz || 0, torn * (0.35 + 0.65 * smooth(noise(clock * 0.7, 41) + 0.5)), Math.min(1, dt * 7));
  cam.position.y += noise(clock * 17, 23) * view.buzz * 0.022;
  const q = settings.shake ? view.shake * 0.05 + f.bump * 0.012 + view.buzz * 0.02 : 0,
    back = backward(f), // leading near the line: a look over the shoulder for whoever is behind
    way = Math.cos(back);
  cam.rotation.set(
    (view.pitch - nosing(f) * 0.7) * way - lerp(0.1, 0.4, (way + 1) / 2) + noise(clock * 22, 3) * q,
    look + back + (whoModel().glance || 0) * 0.32 * (1 - Math.min(1, Math.abs(back))) + Math.PI, // a camera on the helmet turns with the head, into the corner
    view.roll * way + noise(clock * 19, 7) * q,
    'YXZ',
  );
  if (view.fell > 0) cam.quaternion.slerp(view.head, smooth(view.fell)); // back in the saddle: the head comes up again
  cam.updateMatrixWorld();
  view.pos = null;
  world.fade.value.set(0, 0, 1e4); // no foliage cut-outs from inside the scene
}
/** from up the trail, wide enough for the rider and the helicopter */
function liftView(h, dt) {
  pov = false;
  model.firstPerson(false);
  const b = h.body,
    w = smooth((h.t - RESCUE.come) / 3),
    p = track.at(me.s - 15);
  lens(lerp(cam.fov, 50, Math.min(1, dt * 2)), 0.3);
  want.set(p.x, track.surf(me.s - 15, 0) + 4.6, p.z);
  want.y = Math.max(want.y, track.terrain(want.x, want.z) + 1.8);
  view.pos ||= want.clone();
  view.pos.lerp(want, Math.min(1, dt * 1.6));
  view.pos.y = Math.max(view.pos.y, track.terrain(view.pos.x, view.pos.z) + 0.8);
  const up = lerp(b.y + 0.4, lerp(b.y, Math.min(h.at.y, h.base + 34), 0.56), w);
  lk.set(lerp(b.x, h.at.x, h.t > RESCUE.leave ? 0.5 : 0), up, lerp(b.z, h.at.z, h.t > RESCUE.leave ? 0.5 : 0));
  view.look.lerp(lk, Math.min(1, dt * 3));
  view.shake *= Math.max(0, 1 - 6 * dt);
  cam.position.copy(view.pos);
  cam.lookAt(view.look);
  cam.updateMatrixWorld();
  world.fade.value.set(b.x, b.y, b.z).applyMatrix4(cam.matrixWorldInverse);
}
/** the high camera looks down through the trees: open them up over the next stretch of trail */
function clearing(f) {
  world.open.value = 1;
  world.path.value.forEach((p, i) => {
    const q = track.at(f.s + 1 + i * 3.6);
    p.set(q.x, track.surf(f.s + 1 + i * 3.6, 0) + 0.3, q.z).applyMatrix4(cam.matrixWorldInverse);
  });
}
function camera(dt) {
  world.open.value = 0;
  if (!settings.shake) view.shake = 0;
  const f = who(),
    camMode = watching ? WATCH[watchCam][1] : playerCam;
  if (camMode === 4 && mode !== 'menu') return trackside(f, dt);
  const h = !watching && lifts.get(me);
  if (h?.root.visible) return liftView(h, dt);
  const was = pov;
  pov =
    camMode === 3 &&
    mode !== 'menu' &&
    mode !== 'done' &&
    (f.state === 'ride' || f.state === 'crash' || (f.state === 'run' && !f.mending)); // through a crash as well: the camera is on the helmet
  whoModel().firstPerson(pov, pov && Math.abs(backward(f)) > 0.45);
  lens(pov ? lens3.wide(cam.aspect) : camMode === 1 ? 42 : 54, pov ? 0.08 : 0.15);
  if (pov) return riderView(dt, !was);
  if (mode === 'menu') {
    const a = clock * 0.09;
    want.set(f.x + Math.sin(a) * 11, f.y + 4.6, f.z + Math.cos(a) * 11);
    lk.set(f.x, f.y + 1, f.z);
    view.pos = null;
    view.yaw = f.yaw;
  } else {
    const fix = f.mending || (f.state === 'service' && f.stateT < 5.6);
    for (const k in view.c)
      view.c[k] = lerp(
        view.c[k],
        (fix ? BAYVIEW : f.state === 'crash' && f.flip && camMode !== 1 ? OVERVIEW : VIEWS[camMode % 3])[k],
        Math.min(1, dt * 4),
      );
    const ahead = track.at(f.s + 5 + f.v * 0.7),
      aim = Math.atan2(ahead.x - f.x, ahead.z - f.z),
      dir = fix
        ? f.yaw + (f.flat === 'chain' ? 0.95 : f.flat === 'rear' ? 0.62 : Math.PI - 0.62)
        : f.state === 'run'
          ? f.yaw
          : f.yaw + clamp(angDiff(aim, f.yaw), -1, 1) * 0.35;
    view.yaw += angDiff(dir, view.yaw) * Math.min(1, dt * 2.6);
    const s = Math.sin(view.yaw),
      c = Math.cos(view.yaw),
      z = 1 + f.v * 0.014;
    // Downhill the ground behind the rider is higher and the trail ahead drops away: the camera climbs with the slope and looks down it, or all you see is their back.
    const g =
      fix || (track.run && f.s < 5)
        ? 0
        : clamp((track.samp(track.py, f.s - 3) - track.samp(track.py, f.s + 12)) / 15, -0.15, 0.75);
    view.fall = lerp(view.pos ? view.fall || 0 : g, g, Math.min(1, dt * 2.2));
    want.set(f.x - s * view.c.back * z, f.y + (view.c.up + view.fall * view.c.back) * z, f.z - c * view.c.back * z);
    lk.set(f.x + s * view.c.ahead, f.y + 0.95 - view.fall * view.c.ahead * 0.62, f.z + c * view.c.ahead);
    if (fix) {
      const o = f.flat === 'chain' ? -0.2 : f.flat === 'rear' ? -0.55 : 0.7;
      lk.set(f.x + Math.sin(f.yaw) * o, f.y + 0.85, f.z + Math.cos(f.yaw) * o);
    }
  }
  if (!view.pos) {
    view.pos = want.clone();
    view.look.copy(lk);
    view.tilt = 0;
  }
  view.pos.x = want.x;
  view.pos.z = want.z;
  view.pos.y = lerp(view.pos.y, want.y, Math.min(1, dt * 7));
  view.look.lerp(lk, Math.min(1, dt * (f.state === 'service' || f.grace > 0 ? 5 : 14)));
  view.pos.y = Math.max(view.pos.y, track.terrain(view.pos.x, view.pos.z) + 0.8);
  cam.position.copy(view.pos);
  view.shake *= Math.max(0, 1 - 6 * dt);
  const q = view.shake * 0.35;
  cam.position.x += noise(clock * 24, 1) * q;
  cam.position.y += noise(clock * 24, 9) * q;
  cam.lookAt(view.look);
  view.tilt = lerp(
    view.tilt || 0,
    mode === 'race' && f.state === 'ride' ? f.lean * 0.09 * clamp(f.v / 8, 0, 1) : 0,
    Math.min(1, dt * 5),
  );
  cam.rotateZ(-view.tilt);
  cam.updateMatrixWorld();
  if (camMode === 1 && mode !== 'menu') clearing(f);
  world.fade.value.set(f.x, f.y + 0.9, f.z).applyMatrix4(cam.matrixWorldInverse);
}

/** the weather and the place as they sound: the ears are the camera */
const airs = () => Object.assign(weather.now, { wet: weather.wet }),
  scape = { ear: { x: 0, y: 0, z: 0, rx: 1, rz: 0 } };
function around(r) {
  const e = cam.matrixWorld.elements,
    l = Math.hypot(e[0], e[2]) || 1,
    o = scape.ear;
  o.x = e[12];
  o.y = e[13];
  o.z = e[14];
  o.rx = e[0] / l;
  o.rz = e[2] / l;
  const h = world.hear(r.x, r.z);
  scape.faces = h.faces;
  scape.mid = h.mid;
  scape.woods = h.woods;
  scape.kind = weather.kind;
  scape.wood = track.samp(track.bridgeM, r.s) > 0.5 || track.deck(r.s) > 0.35;
  scape.others = heat ? null : watching ? rivals : [me, ...rivals];
  return scape;
}
/** the part of the screen the results card leaves free: left of it, or above it on a narrow one */
function beside() {
  const c = document.querySelector('#done .card').getBoundingClientRect(),
    W = innerWidth,
    H = innerHeight,
    l = c.left / W,
    t = c.top / H;
  return l * W * 1.2 > t * H
    ? { x: l / 2, y: 0.5, w: Math.max(0.2, l), h: 1 }
    : { x: 0.5, y: Math.max(0.1, t / 2), w: 1, h: Math.max(0.2, t) };
}
/** a frame of the prize giving */
function prizes(dt) {
  stage.update(dt, sound, world);
  lens(36, 0.3);
  stage.camera(cam, document.body.dataset.mode === 'done' ? beside() : null);
  world.open.value = 0;
  world.fade.value.set(0, 0, 1e4);
  mechanics.forEach((m) => m.update(dt, star, model));
  ground.step(dt, track, star.s, renderer.domElement.height);
  if (lamps.on) lamps.flood(cam, star);
  weather.update(dt, cam, star);
  world.update(clock, star, weather.wet);
  sound.update(star, airs(), world.crowdAt(star.x, star.z), true, null, around(star));
  draw();
}
const smoothly = new Smooth();
function frame(dt) {
  dt = Math.min(dt, 0.1);
  gamepad();
  clock += dt;
  if (offerAt && clock > offerAt) offer();
  acc += dt;
  while (acc >= DT) {
    smoothly.note([me, ...rivals, ...traffic.map((q) => q.r)]);
    sim();
    acc -= DT;
  }
  net?.tick(performance.now());
  if (mode === 'done' && !stage && me.evac && !(net?.on && ended && lifts.get(me)?.done)) {
    if (finishT > RESCUE.card) {
      document.body.dataset.mode = 'done';
      if (net?.on && (tableT -= dt) < 0) {
        tableT = 0.5;
        waiting();
      }
    }
  } else if (mode === 'done' && !stage && solo()) {
    if (finishT > 3.6) document.body.dataset.mode = 'done';
  } else if (mode === 'done' && !stage && finishT > 3.6 && (!net?.on || ended)) ceremony();
  else if (net?.on && mode === 'done' && !stage && !ended && finishT > 3.6 && (tableT -= dt) < 0) {
    tableT = 0.5;
    document.body.dataset.mode = 'done';
    waiting();
  }
  if (stage && stage.t > SHOW.card) document.body.dataset.mode = 'done';
  if (track.arena) {
    const r = (stage && top3[0]) || who(), // at the prize-giving it is the winner
      t = r === me && !watching ? (me.finished ? me.total : null) : r.finishTime;
    const near = mode === 'race' && r.dist > track.run - 130; // the clock runs on the screens for the last stretch
    world.bill(
      r.name || 'you',
      r.color,
      t != null && mode !== 'menu'
        ? fmt(t)
        : near
          ? fmt(watching ? r.time || 0 : me.time)
          : `no. ${r.number ?? grid[r.slot]?.number ?? 1}`,
    );
  }
  showDue();
  if (startGate) world.startClock(startGate, dt, me.s < 60 ? fmt(me.time) : world.clock?.text || '');
  else world.openGate(mode === 'count' || mode === 'wait' || (mode === 'pause' && pausedIn === 'count') ? 0 : 1, dt);
  if (stage) return prizes(dt);
  smoothly.apply([me, ...rivals, ...traffic.map((q) => q.r)], acc / DT);
  const still = mode === 'pause' ? 0 : dt;
  if (!watching) {
    model.update(me, still);
    if (still) ground.mark(track, me, weather.wet);
  }
  if (still && !stage) for (const r of heat ? [rivals[focus]] : rivals) ground.mark(track, r, weather.wet);
  if (watching) whoModel().root.visible = true;
  rescue(still);
  camera(dt);
  mechanics.forEach((m) => {
    const i =
      me.state === 'service' ? -1 : rivals.findIndex((r) => r.state === 'service' && track.zoneAt(r.s) === m.zone);
    m.update(still, i < 0 ? me : rivals[i], i < 0 ? model : models[i]);
  });
  rivals.forEach((r, i) => {
    const m = models[i];
    if (watching) m.firstPerson(pov && i === focus);
    m.far = Math.hypot(r.x - cam.position.x, r.z - cam.position.z);
    m.root.visible = (!heat || i === focus) && m.far < 170;
    if (m.root.visible) {
      m.detail(watching && i === focus ? -1 : m.far);
      m.update(r, still);
    }
  });
  for (const { r, m, on } of traffic) {
    m.far = Math.hypot(r.x - cam.position.x, r.z - cam.position.z);
    m.root.visible = on && m.far < 170;
    if (!m.root.visible) continue;
    m.detail(m.far);
    m.update(r, still);
  }
  ground.step(still, track, who().s, renderer.domElement.height);
  lampsOn();
  if (weather.update(still, cam, who()) && (mode === 'race' || mode === 'done')) sound.play('thunder');
  world.update(clock, mode === 'menu' ? null : who(), weather.wet);
  if (watching) {
    const o = order(),
      f = who(),
      i = o.indexOf(f),
      n = i ? o[i - 1] : o[1];
    race.place = i + 1;
    race.field = o.length;
    race.wet = weather.wet;
    race.ice = weather.now.ice;
    race.snow = weather.now.snow;
    race.weather = weather.target.label + (weather.wet > 0.35 ? ' · wet' : '');
    race.gap = gapTo(n, f, i);
    if (heat) {
      race.place = heat.place || heat.n + 1;
      race.field = heat.list.length;
      race.gap =
        heat.off == null
          ? homes().filter((q) => q !== f).length
            ? `best ${fmt(homes().find((q) => q !== f).finishTime)}`
            : 'first on the hill'
          : `${signed(heat.off)} s on the best`;
    }
    hud.watch(still, f, race, heat ? heat.t : raceT, laps());
    hud.timed(heat ? plate(f, f.finishTime ?? heat.t) : null);
  } else if (mode !== 'menu') {
    const o = order(),
      i = o.indexOf(me),
      n = i ? o[i - 1] : o[1],
      g = n ? Math.abs(n.dist - me.dist) : 0;
    race.place = i + 1;
    race.field = o.length;
    race.wet = weather.wet;
    race.ice = weather.now.ice;
    race.snow = weather.now.snow;
    race.weather = weather.target.label + (weather.wet > 0.35 ? ' · wet' : '');
    if (clocks.length) {
      race.place = me.finished
        ? 1 + clocks.filter((c) => c.t < me.total).length
        : split
          ? 1 + clocks.filter((c) => c.splits[split - 1] < me.splitAt).length
          : '–';
      race.field = 8;
    }
    if (clocks.length && me.finished) race.off = me.total - Math.min(...clocks.map((c) => c.t));
    race.gap = clocks.length
      ? split
        ? `${race.off < 0 ? '−' : '+'}${Math.abs(race.off).toFixed(1)} s on the best`
        : 'against the clock'
      : n
        ? gapTo(n, me, i)
        : 'practice';
    if (staged() && net?.on) {
      // by the clock, stage by stage: who is further down the hill says nothing here
      const mine = me.finished ? me.total : me.board?.at(-1)?.t,
        theirs = rivals.map((r) => (me.finished ? r.finishTime : r.after?.[split - 1])).filter((q) => q != null);
      race.place = mine == null ? '–' : 1 + theirs.filter((q) => q < mine).length;
      const off = mine - Math.min(...theirs);
      race.gap = mine == null || !theirs.length ? 'against the clock' : `${signed(off)} s on the best`;
    }
    hud.update(still, me, race, cam);
    hud.timed(clocks.length ? plate(me, me.finished ? me.total : me.time) : null);
    hud.coach(still, me, solo() ? opts : null, watching ? null : opts, tutor);
  }
  const ear = who();
  sound.pov = pov;
  sound.update(
    ear,
    airs(),
    world.crowdAt(ear.x, ear.z),
    ['race', 'done', 'count', 'wait'].includes(mode),
    whoModel(),
    around(ear),
  );
  if (mode === 'race') for (const w of world.patrol(ear)) sound.marshal(w);
  draw();
  if (tagOf.size) tagging();
  smoothly.restore();
}
let last = performance.now();
const beat = new Beat();
const loop = (t) => {
  requestAnimationFrame(loop);
  if (!beat.ready(t)) return;
  const dt = (t - last) / 1000;
  last = Math.max(last, t);
  if (!debug.hold) frame(Math.max(0, dt));
};
// handy from the console: __loam.auto(true), __loam.jump(500)
const debug = (window.__loam = {
  hold: false,
  lens: lens3,
  get world() {
    return world;
  },
  get net() {
    return net;
  },
  get count() {
    return count;
  },
  cam,
  scene,
  setup,
  who,
  get watching() {
    return watching;
  },
  follow,
  set watchCam(v) {
    watchCam = v;
    tv = null;
    view.pos = null;
  },
  frame,
  start,
  inp,
  get weather() {
    return weather;
  },
  renderer,
  get me() {
    return me;
  },
  get track() {
    return track;
  },
  sound,
  get model() {
    return model;
  },
  get rivals() {
    return rivals;
  },
  get mode() {
    return mode;
  },
  get stage() {
    return stage;
  },
  auto: (v) => (auto = v),
  jump(s) {
    me.s = track.wrap(s);
    me.dist = Math.floor(me.dist / track.L) * track.L + me.s;
    me.reset();
    view.yaw = me.yaw;
    view.pos = null;
  },
  skip(sec) {
    for (let i = 0; i < sec / DT; i++) sim();
    frame(1 / 60);
  },
});
// ---- the rider you are, and racing with friends
$('swatches').innerHTML = Object.entries(COLORS)
  .map(([c, n]) => `<button value="${c}" style="--c:${c}" aria-label="${n}" title="${n}"></button>`)
  .join('');
const riderBox = () => {
  $('rname').value = opts.name || '';
  $('rnum').value = opts.number || '';
  $('rnum').placeholder = grid[my].number;
  for (const b of $('build').children) b.setAttribute('aria-pressed', (b.value === 'woman') === !!opts.woman);
  $('swatches')
    .querySelectorAll('button')
    .forEach((b) => b.setAttribute('aria-pressed', b.value === grid[my].color));
};
const rider = () => {
  grid = lineup([typed()]);
  my = 0;
  save();
  garage(true);
  riderBox();
  net.changed();
};
$('rname').onchange = (e) => {
  opts.name = e.target.value
    .replace(/[^\p{L}\p{N} ._'-]/gu, '')
    .trim()
    .slice(0, 14);
  rider();
};
$('rnum').onchange = (e) => {
  const n = Math.round(+e.target.value);
  opts.number = n >= 1 && n <= 99 ? n : null;
  rider();
};
$('build').onclick = (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  opts.woman = b.value === 'woman';
  rider();
};
$('swatches').onclick = (e) => {
  const b = e.target.closest('button');
  if (b) {
    opts.color = b.value;
    rider();
  }
};
net = new Online({
  opts,
  look: typed,
  kind: () => weather.kind,
  say: (t) => hud.say(t),
  soften: (k) => sound.soften(k),
  field: () => ({ me, rivals }),
  menu,
  rows: () => standings(true).map((q) => [q.r.slot, Math.round(q.t * 1000) / 1000]),
  end: closeRace,
  allowed: {
    course: (v) => Object.hasOwn(COURSES, v),
    weather: (v) => Object.hasOwn(WEATHER, v) || v === 'changeable' || v === 'random',
    laps: (v) => ['1', '2', '3', '5'].includes(v),
    stages: (v) => ['1', '2', '3', '4', '5'].includes(v),
    time: (v) => v === 'day' || v === 'night',
    level: (v) => Object.hasOwn(SKILL, v),
    sky: (v) => (Object.hasOwn(WEATHER, v) ? v : null),
  },
  shared(s, now) {
    Object.assign(opts, s);
    if (rig()) queueMicrotask(() => net.changed());
    syncs.forEach((f) => f());
    if (stale()) {
      if (now) build();
      else if (mode === 'menu') swapCourse();
    } else if (mode === 'menu') {
      courseCard();
      weather.start(WEATHER[opts.weather] ? opts.weather : 'sun');
    }
  },
  start(lines, you, sky) {
    endStage();
    grid = lines;
    my = you;
    start(false, { sky });
    return weather.kind;
  },
  go(late) {
    mode = 'count';
    count = 3.6 - late;
    document.body.dataset.mode = 'race';
    hud.say('ready', true, 1);
  },
  sky(kind) {
    weather.set(kind);
    hud.say('weather: ' + weather.target.label);
  },
  hit(slot, side, by) {
    if (ghosts()) return;
    const from = [me, ...rivals].find((r) => r.slot === by)?.name || 'a rider';
    if (slot === me.slot) {
      if (mode === 'race' && me.state === 'ride') {
        hook(me, -side || 1, 1.2, true, `tangled with ${from}`);
      }
      return;
    }
    const r = rivals.find((o) => o.slot === slot);
    if (r && !r.remote && r.state === 'ride') hook(r, -side || 1, 1.2, true);
  },
  /** a friend has gone: the computer rides on for them */
  alone(slot) {
    const i = rivals.findIndex((r) => r.slot === slot),
      r = rivals[i];
    if (!r) return;
    tagOf.get(r)?.remove();
    tagOf.delete(r);
    rivals[i] = Object.assign(
      new Rival(track, { name: r.name, color: r.color, s: r.dist, d: clamp(r.d, -1, 1), skill: 0.8 }),
      { slot, skin: r.skin, woman: r.woman, finishTime: r.finishTime, v: r.v },
    );
  },
});
// browsers stop drawing a page that is hidden or covered by another window, but friends still need its riders to move: a worker keeps the clock going
try {
  const w = new Worker(URL.createObjectURL(new Blob(['setInterval(() => postMessage(0), 40)'])));
  w.onmessage = () => {
    const t = performance.now();
    if (net.on && !debug.hold && t - last > 130) {
      last += Math.max(0, t - last - 1000);
      while (t - last > 1) {
        const dt = Math.min(100, t - last);
        last += dt;
        frame(dt / 1000);
      }
    }
  };
} catch {
  /* the race then waits while the page is hidden */
}
// phones and tablets without a keyboard: say so, and offer what does work
const heard = () => {
    sound.levels(settings.all, settings.crowd);
    net.voice.level(settings.voices);
  },
  panel = new Panel(heard, relabel);
heard();
relabel();
{
  const c = lens3.card();
  $('card3d').textContent = c.soft
    ? 'Your browser is drawing this without the graphics card, which is slow. Turn on “hardware acceleration” in its settings and restart it.'
    : `Drawn by your graphics card: ${c.name}`;
  $('slow').hidden = !c.soft;
  if (c.soft) lens3.modest();
}
keys.ask().then((ok) => ok && relabel());
if (navigator.maxTouchPoints > 0 && !matchMedia('(any-pointer: fine)').matches) document.body.dataset.touch = '';
$('typed').onclick = () => delete document.body.dataset.touch;
$('towatch').onclick = () => start(true);
addEventListener('keydown', () => delete document.body.dataset.touch);
$('view').addEventListener('click', () => {
  if ('touch' in document.body.dataset) pause(true);
}); // no Esc key either: a tap pauses
menu();
garage(false);
if (newHere && !store.get('loam.rode') && !net.invited && !('touch' in document.body.dataset)) {
  document.body.dataset.mode = 'welcome'; // the very first visit
  $('wlearn').focus();
}
riderBox();
$('loading').hidden = true;
requestAnimationFrame(loop);
