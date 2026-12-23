import * as THREE from 'three';
import { Track, clamp, lerp, smooth, angDiff, noise } from './track.js';
import { COURSES, MODES, courseOf, kindOf } from './courses.js';
import { World, PAL } from './world.js';
import { RED, SPRINGS, BikeModel } from './bike.js';
import { DEFAULT, bikeFor, BIKES, SHOCKS, SUSP, POSTS, PSI, makeSetup, ratings, takeRig, stowRig, rigOf, rackOf } from './setup.js';
import { Ground } from './ground.js';
import { Mechanic } from './mechanic.js';
import { Podium, SHOW } from './podium.js';
import { Heli, RESCUE } from './heli.js';
import { Weather, WEATHER } from './weather.js';
import { Remote, COLORS, GRID, GATE, lineup, named, EIGHTH } from './remote.js';
import { Online } from './online.js';
import { Rider, Rival, autopilot, DT, contact, rub, celebrate, shelter } from './physics.js';
import { Sound } from './audio.js';
import { Lens } from './lens.js';
import { store } from './store.js';
import { bestOf } from './bests.js';
import { Smooth } from './smooth.js';
import { Hud, fmt } from './hud.js';

const $ = (id) => document.getElementById(id);
const renderer = new THREE.WebGLRenderer({ canvas: $('view'), antialias: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(50, 1, .12, 3200), lens3 = new Lens(renderer);
/** one finished picture */
/** the riders who stay sharp when the picture blurs with speed: whoever you watch and the nearest others */
const sharp = () => { const w = who(), near = rivals.filter((r) => r !== w).map((r) => [Math.hypot(r.x - w.x, r.z - w.z), r]).filter((q) => q[0] < 60).sort((a, b) => a[0] - b[0]).slice(0, 3).map((q) => q[1]); return [w, ...near]; };
const draw = () => { const now = performance.now(); weather.soak(renderer, now); world.near = lens3.lite ? .6 : lens3.scale < .62 ? .75 : 1; world.stream(cam.position.x, cam.position.z, fresh); fresh = false; if (!debug.hold) lens3.pace(now); lens3.render(scene, cam, weather.view, now / 1000, mode === 'menu' || !opts || stage ? null : sharp()); }; let fresh = true;
const opts = { course: 'loam', weather: 'sun', laps: '2', level: 'normal', gears: 'auto', descents: 'bit', brakes: 'one', ...DEFAULT, ...JSON.parse(store.get('loam.opts') || '{}') }; if (!BIKES[opts.bike]) opts.bike = DEFAULT.bike; // a saved bike that no longer exists
if (opts.bar) { opts.barF = opts.barR = opts.bar; delete opts.bar; } // settings saved before pressure was per tyre
if (!COURSES[opts.course]) opts.course = 'loam';
const syncs = [], rig = () => { const swapped = takeRig(opts, kindOf(opts.course)); if (swapped) syncs.forEach((f) => f()); return swapped; }; opts.rigFor = ''; rig(); // a bike of its own for each discipline
const typed = () => ({ name: opts.name, color: opts.color, number: opts.number, bike: rigOf(opts) });
let track, world, hud, mechanics, weather; const sound = new Sound();
let built = null;
function build() {
  world?.dispose(); built = opts.course; rig(); track = new Track(courseOf(opts.course)); world = new World(scene, track); hud = new Hud(track); mechanics = track.zones.map((z) => new Mechanic(world.scene, track, z)); if (weather) weather.world = world; fresh = true;
}
build(); weather = new Weather(scene, world); lens3.onlite = () => { const s = weather.light.shadow; s.mapSize.set(1536, 1536); s.map?.dispose(); s.map = null; };
const resize = () => { renderer.setSize(innerWidth, innerHeight, false); lens3.size(innerWidth, innerHeight, renderer.getPixelRatio()); cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix(); }; addEventListener('resize', resize); resize();

// ---- dirt, dust and spray
const ground = new Ground(scene), burst = (n, v, c, r = who()) => ground.burst(track, r, n, v, weather.wet, c);

// ---- race state
const SKILL = { easy: [.62, .84], normal: [.74, .98], hard: [.95, 1.18] }, PUNCH = { easy: .4, normal: .75, hard: 1 };
let watching = false, focus = 0; // spectating: which rival is followed
const ORANGE = '#f07a1e', FORKS = [ORANGE, RED, '#e8e3d5', ORANGE, '#2b3134', RED, '#e8e3d5']; // fork leg colours down the field
// after the race: the prize giving on the start straight. While it is on, everything that follows a rider follows the podium instead.
let stage = null, star = null, top3 = []; const endStage = () => { cam.clearViewOffset(); stage?.dispose(); stage = star = null; grounded(); };
/** helicopters in the air, one for each rider who has to be fetched */
const lifts = new Map(), DNF = 9999, grounded = () => { for (const h of lifts.values()) h.dispose(); lifts.clear(); };
/** the practice course is ridden alone, unless friends are in or it is only being watched */
const solo = () => !!track.course.practice && !watching && !net?.on;
/** a downhill race has four riders and no laps */
const laps = () => (track.run ? 1 : +opts.laps), slots = () => (track.course.kind === 'four' ? GATE : GRID);
/** watching a downhill: one rider on the hill at a time, slowest first, like the real thing. `heat`: whose turn it is, their clock, and the pause before they go */
const turns = () => track.course.kind === 'down' && watching && !net?.on; let heat = null;
/** downhill is ridden alone against the clock: the others have already set their times. With friends everyone goes together */
const trial = () => track.course.kind === 'down' && !watching && !net?.on; let clocks = [], split = 0;
/** downhill with friends: everyone is on the hill together and can be seen, but rides right through the others */
const ghosts = () => track.course.kind === 'down' && !!net?.on;
const SPLITS = [.25, .5, .75], SLOW = { easy: [1.1, 1.3], normal: [1.01, 1.16], hard: [.94, 1.06] };
/** one clean run by a computer rider, timed at the splits, then stretched to suit each of the seven */
function rideClocks(field) {
  const r = new Rival(track, { s: -2, d: 0, skill: 1, punch: 1, rng: () => .9 }), at = []; let t = 0; while (r.finishTime == null && t < 400) { t += DT; r.step(DT, weather.env, t, 1, [r]); if (at.length < 3 && r.dist > SPLITS[at.length] * track.run) at.push(t); }
  const [a, b] = SLOW[opts.level]; return field.map((g, i) => { let k = 0; const f = lerp(a, b, clamp(i + Math.random() * 3 - 1, 0, field.length - 1) / (field.length - 1)), slip = Math.random() < .12 ? Math.floor(Math.random() * 4) : 9, leg = [...at, r.finishTime].map((q, n, l) => (k += (q - (l[n - 1] || 0)) * f * (.985 + Math.random() * .03) + (n === slip ? 6 : 0))); return { name: g.name, color: g.color, skin: g.skin, splits: leg.slice(0, 3), t: leg[3] }; });
}
const who = () => star || (watching ? rivals[focus] : me), whoModel = () => (watching ? models[focus] : model);
let me, model, rivals = [], models = [], mode = 'menu', count = 0, playerCam = +(store.get('loam.cam') || 0) % 4, auto = false, acc = 0, clock = 0, finishT = 0;
const inp = { pedal: false, brake: false, brakeF: false, brakeR: false, left: false, right: false, sprint: false, whip: false };

// who starts where: the player alone, or everyone in an online race, then computer riders
let grid = lineup([typed()]), my = 0, net = null; const helmetFor = (c) => (c === '#f6f1e4' ? '#2b3134' : '#f6f1e4');
const myModel = () => new BikeModel(scene, { frame: grid[my].color, jersey: grid[my].color, helmet: helmetFor(grid[my].color), fork: SPRINGS[opts.shock] || ORANGE, setup: bikeFor(kindOf(built), opts), number: grid[my].number, name: opts.name || '' });
/** friends' names float above them */
const tagOf = new Map(), tags = () => { tagOf.clear(); $('tags').replaceChildren(); for (const r of rivals) if (r.human && net?.on) { const e = document.createElement('span'); e.textContent = r.name; e.style.borderColor = r.color; $('tags').append(e); tagOf.set(r, e); } };
function tagging() { for (const [r, e] of tagOf) { e.classList.toggle('talk', net.talk.has(net.slotId[r.slot])); proj.set(r.x, r.y + 2.35, r.z); const far = proj.distanceTo(cam.position); proj.project(cam); const on = far < 110 && proj.z < 1 && Math.abs(proj.x) < 1.1 && Math.abs(proj.y) < 1; e.style.opacity = on ? clamp(1.6 - far / 80, .35, 1) : 0; if (on) e.style.transform = `translate(${((proj.x * .5 + .5) * innerWidth).toFixed(1)}px,${((-proj.y * .5 + .5) * innerHeight).toFixed(1)}px) translate(-50%,-100%)`; } }
function setup(menu) {
  grid = named(grid, kindOf(built));
  endStage();
  model?.dispose(); models.forEach((m) => m.dispose()); track.items.forEach((i) => { i.takenAt = -99; i.missAt = -9; });
  me = new Rider(track, { s: slots()[my][0], d: slots()[my][1], laps: menu ? 999 : laps(), setup: bikeFor(kindOf(built), opts) }); Object.assign(me, { slot: my, name: grid[my].name, color: grid[my].color }); model = myModel(); mechanics.forEach((m) => m.setTyre(opts.front));
  split = 0; clocks = !menu && trial() ? rideClocks(grid.filter((g, i) => i !== my)) : []; if (trial()) { me.s = track.wrap(-2); me.dist = -2; me.d = 0; me.reset(); me.dist = -2; }
  let bots = 0; const [a, b] = SKILL[opts.level]; 
  const others = solo() || trial() ? [] : grid.slice(0, slots().length).map((g, i) => ({ g, i })).filter(({ i }) => i !== my); rivals = others.map(({ g, i }) => { const at = { name: g.name, color: g.color, s: turns() ? -2 : slots()[i][0], d: turns() ? 0 : slots()[i][1] }; return Object.assign(net?.on && !menu && (g.human || !net.host_) ? new Remote(track, { ...at, human: g.human }) : new Rival(track, { ...at, skill: lerp(b, a, bots++ / (track.course.kind === 'four' ? 2 : 6)), punch: menu ? 0 : PUNCH[opts.level] }), { slot: i, human: !!g.human, skin: g.skin }); });
  models = others.map(({ g }, i) => new BikeModel(scene, { frame: g.color, jersey: g.color, helmet: g.human ? helmetFor(g.color) : g.color === '#39464b' ? '#e8e3d5' : '#2b3134', fork: g.human ? SPRINGS[g.bike?.shock] || ORANGE : FORKS[i % FORKS.length], name: g.name, number: g.number, skin: g.skin, setup: bikeFor(kindOf(built), g.bike || DEFAULT) })); if (ghosts() && !menu) models.forEach((m) => m.ghost()); tags(); acc = 0; mechanics.forEach((m) => m.reset()); me.gear = 4; me.grace = 6; me.help = { help: 1, bit: .5 }[opts.descents] || 0; ground.clear(); if (watching) { // the player's place in the field goes to an eighth rider
    rivals.push(new Rival(track, { name: opts.name || EIGHTH[kindOf(built)] || 'Reyes', color: grid[0].color, s: turns() ? -2 : slots()[0][0], d: turns() ? 0 : slots()[0][1], skill: lerp(b, a, Math.random()), punch: PUNCH[opts.level] })); models.push(new BikeModel(scene, { frame: grid[0].color, jersey: grid[0].color, helmet: helmetFor(grid[0].color), fork: ORANGE, name: opts.name || EIGHTH[kindOf(built)] || 'Reyes', number: grid[0].number, setup: bikeFor(kindOf(built), DEFAULT) })); model.root.visible = false; focus = 0; me.laps = laps();
  }
  heat = turns() ? { n: 0, t: 0, wait: 0, list: rivals.map((_, i) => i).sort((a, b) => rivals[a].skill - rivals[b].skill) } : null; if (heat) { focus = heat.list[0]; rivals.forEach((r) => (r.skill += (Math.random() - .5) * .16)); } // not every run goes to form, so the last rider down does not always win
   if (heat) document.body.dataset.runs = ''; else delete document.body.dataset.runs;
  view.yaw = who().yaw; hud.cache = {}; hud.tipText = ''; $('tip').className = '';
}
const order = () => watching ? [...rivals].sort((a, b) => (a.finishTime ?? 1e9) - (b.finishTime ?? 1e9) || b.dist - a.dist) : [me, ...rivals].sort((a, b) => (a === me ? me.finished ? me.total : 1e9 : a.finishTime ?? 1e9) - (b === me ? me.finished ? me.total : 1e9 : b.finishTime ?? 1e9) || b.dist - a.dist);
const proj = new THREE.Vector3(), race = { get rivals() { return heat ? [] : rivals; }, screen() { if (pov) return { x: innerWidth / 2, y: innerHeight * .6 }; proj.set(me.x, me.y + 2.7, me.z).project(cam); return { x: (proj.x * .5 + .5) * innerWidth, y: (-proj.y * .5 + .5) * innerHeight }; } };

const save = () => store.set('loam.opts', JSON.stringify({ ...stowRig(opts), ...(net?.role === 'guest' ? net.own : {}) })); // the host's course choice is not mine to keep
function menu() { mode = 'menu'; watching = false; ended = false; grid = lineup([typed()]); my = 0; delete document.body.dataset.watch; courseCard(); auto = false; document.body.dataset.mode = 'menu'; setup(true); weather.start(opts.weather === 'changeable' || opts.weather === 'random' ? 'sun' : opts.weather); }
function start(watch = false, online = null) {
  grounded(); document.activeElement?.blur?.(); if (!online) { grid = lineup([typed()]); my = 0; } ended = false; tableT = 0; watching = watch === true; if (watching) document.body.dataset.watch = ''; else delete document.body.dataset.watch; sound.start(); sound.hush(); save(); setup(false); weather.start(online?.sky || opts.weather); mode = online ? 'wait' : 'count'; count = 3.6; raceT = falls = 0; rung = new Set(); tv = null; document.body.dataset.mode = 'race'; hud.say(online ? 'waiting for everyone' : 'ready', true, online ? 20 : 1); for (const k in inp) inp[k] = false; }
/** the race or its countdown is running; a pause goes back to whichever it was */
const live = () => mode === 'race' || mode === 'count'; let pausedIn = 'race';
function pause(on = live()) { if (net?.on) { if (mode === 'race' || mode === 'count' || mode === 'wait') document.body.dataset.mode = on && document.body.dataset.mode === 'race' ? 'pause' : 'race'; return; } // nobody can stop a race with friends in it
  if (on && live()) { pausedIn = mode; mode = 'pause'; document.body.dataset.mode = 'pause'; } else if (!on && mode === 'pause') { mode = pausedIn; document.body.dataset.mode = 'race'; } }
const bests = () => bestOf({ ...opts, laps: laps() }, mode === 'menu' ? null : weather.kind);
/** the end of a watched race: everyone home, or half a minute after the winner */
function results() {
  mode = 'done'; finishT = 9; const L = track.goal(laps()), T = raceT, rows = order().map((r) => ({ r, name: r.name, color: r.color, t: r.finishTime ?? T + (L - r.dist) / Math.max(3, r.dist / T) })); top3 = rows.slice(0, 3).map((q) => q.r);
  $('rtitle').textContent = rows[0].name + ' wins'; $('rtime').textContent = fmt(rows[0].t); $('rows').innerHTML = table(rows); $('stats').textContent = `${track.course.label}, ${track.run ? 'one run' : `${opts.laps} ${opts.laps === '1' ? 'lap' : 'laps'}`}. ${falls} ${falls === 1 ? 'fall' : 'falls'}.`; $('again').textContent = 'watch again';
}
const safe = (t) => String(t).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`), table = (rows) => rows.map((r, i) => `<tr class="${r.me ? 'me' : ''}"><td>${i + 1}</td><td><i style="background:${r.color}"></i>${safe(r.name)}</td><td>${r.t >= DNF ? 'airlifted' : r.out ? 'still racing' : i ? '+' + (r.t - rows[0].t).toFixed(1) : fmt(r.t)}</td></tr>`).join('');
/** everyone with a time: their own if they are home, a guess from their pace if not */
let ended = false, tableT = 0;
function standings(final) {
  const L = track.goal(laps()), T = me.finished ? me.total + finishT : me.time + (me.evac ? finishT : 0); return [me, ...rivals, ...clocks].map((r) => { const t = r === me ? (me.finished ? me.total : null) : r.splits ? r.t : r.finishTime, home = t != null, down = r.evac && !home; return { r, me: r === me, name: r === me ? opts.name || (net?.on ? r.name : 'you') : r.name, color: r.color, t: down ? DNF : home ? t : Math.max(T, T + (L - r.dist) / Math.max(3, r.dist / T)), out: !home && !final }; }).sort((a, b) => a.t - b.t);
}
const nth = (n) => ['1st', '2nd', '3rd'][n - 1] || n + 'th';
/** the table while friends are still out on the course */
function waiting() { const rows = standings(false), i = rows.findIndex((r) => r.me); $('rtitle').textContent = me.evac ? 'airlifted' : nth(i + 1) + ' place'; $('rows').innerHTML = table(rows); $('again').disabled = !ended; }
/** the host has called the end: the same result for everybody */
function closeRace(list) {
  if (mode === 'menu') return; const all = [me, ...rivals], rows = list.map(([slot, t]) => { const r = all.find((o) => o.slot === slot); return r && { r, me: r === me, name: r === me ? opts.name || r.name : r.name, color: r.color, t }; }).filter(Boolean).sort((a, b) => a.t - b.t); if (rows.length < 3) return;
  if (!me.finished && !me.evac) { hud.say('race over', true, 2.5); $('rtime').textContent = 'did not finish in time'; $('stats').textContent = ''; $('again').textContent = 'back to lobby'; mode = 'done'; finishT = 0; } ended = true; top3 = rows.slice(0, 3).map((q) => q.r); $('rtitle').textContent = me.evac ? 'airlifted' : nth(rows.findIndex((r) => r.me) + 1) + ' place'; $('rows').innerHTML = table(rows); $('again').disabled = false;
}
function finish() {
  $('again').textContent = net?.on ? 'back to lobby' : solo() ? 'ride again' : 'race again'; $('again').disabled = !!net?.on; tableT = 0;
  mode = 'done'; finishT = 0; me.total = me.time; const place = clocks.length ? 1 + clocks.filter((c) => c.t < me.total).length : order().indexOf(me) + 1, { key, label } = bests(), old = +store.get(key) || Infinity, pb = me.total < old; if (pb) store.set(key, me.total);
  const rows = standings(!net?.on); top3 = rows.slice(0, 3).map((q) => q.r);
  hud.say(solo() ? 'practice done' : nth(place), true, 2.5);
  $('rtitle').textContent = solo() ? 'practice done' : nth(place) + ' place'; $('rtime').textContent = fmt(me.total) + (pb ? ' · personal best' : ` · best ${fmt(old)}`) + ` (${label})`; $('rows').innerHTML = table(rows);
  $('stats').textContent = `${track.run ? '' : `fastest lap ${fmt(Math.min(...me.lapTimes))} · `}${me.crashes} ${me.crashes === 1 ? 'crash' : 'crashes'} · ${me.punctures} ${me.punctures === 1 ? 'puncture' : 'punctures'}${me.chains ? ` · ${me.chains} snapped ${me.chains === 1 ? 'chain' : 'chains'}` : ''} · longest air ${me.bestAir.toFixed(1)} s`;
}

/** a landing nobody rides away from: the run is over, and the helicopter does the rest */
function evacuated(e) {
  $('again').textContent = net?.on ? 'back to lobby' : 'ride again'; $('again').disabled = !!net?.on; tableT = 0; mode = 'done'; finishT = 0;
  $('rtitle').textContent = 'airlifted'; $('rtime').textContent = `${e.g.toFixed(1)} g landing`; $('rows').innerHTML = table(standings(!net?.on));
  $('stats').textContent = `${Math.round(clamp(track.run - me.dist, 0, track.run))} m from the finish · ${fmt(me.time)} on the clock · ${me.crashes} ${me.crashes === 1 ? 'crash' : 'crashes'} · longest air ${me.bestAir.toFixed(1)} s`;
}
/** sends a helicopter to whoever needs one, and flies the ones already out */
function rescue(dt) {
  if (!ghosts() && !me.evac && !lifts.size) return sound.chopper(0); let loud = 0;
  for (const r of [me, ...rivals]) { if (!r.evac || lifts.has(r)) continue; const m = r === me ? model : models[rivals.indexOf(r)]; if (m) lifts.set(r, new Heli(scene, track, r, m)); }
  for (const [r, h] of lifts) { h.update(dt); loud = Math.max(loud, h.loud(cam.position.x, cam.position.y, cam.position.z)); if (r === me && h.cue('call', RESCUE.call)) hud.say('the helicopter is on its way', false, 3); if (r === me && h.cue('bye', RESCUE.lift + .6)) { hud.say('off to get checked over', false, 3); world.react('wild', .8); }
    if (dt && h.t > RESCUE.over - .8 && h.t < RESCUE.leave + .8 && Math.random() < dt * 40) ground.burst(track, { ...r, x: h.spot.x + (Math.random() - .5) * 5, y: h.base, z: h.spot.z + (Math.random() - .5) * 5, v: 0, yaw: 0, s: r.s, d: r.d }, 2, 3.4, weather.wet); } // the downwash
  sound.chopper(dt ? loud : 0);
}

// ---- input
const follow = (n) => { const o = order(), i = o.indexOf(rivals[focus]); focus = rivals.indexOf(o[(i + n + o.length) % o.length]); view.pos = null; tv = null; };
const KEYS = { ArrowUp: 'pedal', ArrowDown: 'brake', ArrowLeft: 'left', ArrowRight: 'right', ShiftLeft: 'sprint', ShiftRight: 'sprint', KeyW: 'whip' }, LEVERS = { KeyS: 'brakeF', KeyX: 'brakeR' }, held = (code) => KEYS[code] || (opts.brakes === 'two' ? LEVERS[code] : undefined);
function brakeKeys() { const two = opts.brakes === 'two'; $('kbrake').textContent = two ? 'S / X' : '↓'; $('kbraket').textContent = two ? 'front / rear brake' : 'brake'; }
addEventListener('keydown', (e) => {
  if (e.target.matches?.('input:not([type=range])')) return; // typing a name
  if (stage && document.body.dataset.mode === 'podium' && ['Enter', 'Space', 'Escape'].includes(e.code)) { document.body.dataset.mode = 'done'; e.preventDefault(); return; } // straight to the results
  if (e.metaKey || e.ctrlKey || e.altKey) return; const racing = mode === 'race' || mode === 'count';
  if (watching && racing) {
    if (heat && (e.code === 'ArrowLeft' || e.code === 'ArrowRight')) { if (e.code === 'ArrowRight' && !e.repeat) skipRun(); } else if (e.code === 'ArrowLeft') follow(-1); else if (e.code === 'ArrowRight') follow(1); else if (e.code === 'KeyV' && !e.repeat) { watchCam = (watchCam + 1) % WATCH.length; view.pos = null; tv = null; hud.say(WATCH[watchCam][0], false, 1.2); }
    if (e.code.startsWith('Arrow') || e.code === 'Space') { e.preventDefault(); return; }
  } else if (held(e.code)) { if (racing) { inp[held(e.code)] = true; e.preventDefault(); } return; } if (e.code === 'Space' && racing) e.preventDefault(); if (e.repeat) return;
  if (racing && !watching) { if (e.code === 'KeyA') me.shift(1); if (e.code === 'KeyZ') me.shift(-1); if (e.code === 'KeyD' && mode === 'race') me.drink(); if (e.code === 'Space' && mode === 'race') me.hop(); if (e.code === 'KeyF' && mode === 'race' && solo()) me.cut(me.punctures % 2 ? 'rear' : 'front'); if (e.code === 'KeyC' && mode === 'race') me.eat(); if (e.code === 'KeyR' && mode === 'race' && me.state === 'ride') { me.reset(); hud.say('back on the trail'); } if (e.code === 'KeyV') { playerCam = (playerCam + 1) % 4; store.set('loam.cam', playerCam); hud.say(['chase camera', 'high camera', 'close camera', "rider's view"][playerCam], false, 1.2); } }
  if (e.code === 'KeyT' && net.on) net.voice.toggle(); if (e.code === 'KeyM') hud.say(sound.mute() ? 'sound off' : 'sound on'); if (e.code === 'Escape' || e.code === 'KeyP') pause(live());
});
addEventListener('keyup', (e) => { if (held(e.code)) inp[held(e.code)] = false; });
addEventListener('blur', () => { for (const k in inp) inp[k] = false; pause(true); });
$('courses').innerHTML = Object.entries(COURSES).map(([id, c]) => `<button value="${id}">${c.label}</button>`).join('');
document.querySelectorAll('[data-opt]').forEach((g) => { const k = g.dataset.opt, sync = () => g.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', b.value === String(opts[k]))); g.addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b || (net?.role === 'guest' && ['course', 'weather', 'laps', 'level'].includes(k))) return; queueMicrotask(() => net?.changed()); if (k === 'course') { if (b.value !== opts.course) { opts.course = b.value; rig(); sync(); swapCourse(); } return; } opts[k] = b.value; sync(); if (['laps', 'weather', 'descents'].includes(k)) courseCard(); if (k === 'brakes') brakeKeys(); if (['bike', 'front', 'rear', 'susp', 'shock', 'post'].includes(k)) garage(true); if (k === 'weather') weather.start(b.value === 'changeable' || b.value === 'random' ? 'sun' : b.value); }); sync(); syncs.push(sync); });
brakeKeys();
// modes: each remembers the course you last picked in it
const lastOf = { xco: 'loam', four: 'fourcross', down: 'blackrun' }; $('modes').innerHTML = Object.entries(MODES).map(([k, v]) => `<button value="${k}">${v}</button>`).join(''); $('modes').onclick = (e) => { const b = e.target.closest('button'); if (b && b.value !== kindOf(opts.course)) $('courses').querySelector(`[value=${lastOf[b.value]}]`).click(); };
// course picker
function courseCard() {
  const c = track.course, mine = bests(), best = mine.key && +store.get(mine.key), before = +store.get(mine.old), step = 8, X = track.px, Z = track.pz, x0 = Math.min(...X), x1 = Math.max(...X), z0 = Math.min(...Z), z1 = Math.max(...Z); let d = ''; for (let i = 0; i < Math.min(track.N, track.span / track.ds); i += step) d += `${i ? 'L' : 'M'}${X[i].toFixed(0)} ${Z[i].toFixed(0)}`;
  $('lapbox').hidden = !!track.run; const kind = kindOf(built); document.querySelectorAll('.feed').forEach((e) => (e.hidden = kind === 'down')); lastOf[kind] = built; $('modes').querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', b.value === kind)); $('courses').querySelectorAll('button').forEach((b) => (b.hidden = kindOf(b.value) !== kind));
  $('go').dataset.text = c.practice ? 'start practice' : kind === 'down' ? 'start run' : 'start race'; if (!net?.on) $('go').textContent = $('go').dataset.text; $('cplace').textContent = c.place; $('cnote').textContent = c.note; $('cstats').textContent = `${track.run ? `${Math.round(track.run / 10) * 10} m long · ${Math.round(track.py[0] - track.samp(track.py, track.run))} m down` : `${(track.L / 1000).toFixed(1)} km lap · ${Math.round(track.climb)} m climbing`}${best ? ` · best ${fmt(best)} (${mine.label})` : before ? ` · earlier best ${fmt(before)}` : ''}`;
  $('cmap').setAttribute('viewBox', `${x0 - 14} ${z0 - 14} ${x1 - x0 + 28} ${z1 - z0 + 28}`); const big = Math.max(1, Math.max(x1 - x0, z1 - z0) / 330); $('cmap').innerHTML = `<path d="${d}${track.run ? '' : 'Z'}" style="stroke-width:${(6 * big).toFixed(1)}"/><circle cx="${X[0]}" cy="${Z[0]}" r="${(11 * big).toFixed(1)}"/>`;
}
function swapCourse() { const l = $('loading'); l.hidden = false; setTimeout(() => { l.hidden = true; if (built === opts.course || mode !== 'menu') return; build(); menu(); garage(false); }, 40); } // let the message paint first
// bike setup panel
function garage(rebuild) {
  for (const k of ['barF', 'barR']) { const psi = clamp(Math.round((+opts[k] || DEFAULT[k]) * PSI), 17, 35), txt = `${psi} psi / ${(psi / PSI).toFixed(2)} bar`; opts[k] = psi / PSI; $(k).value = psi; $(k + 'v').textContent = txt; $(k).setAttribute('aria-valuetext', txt); }
  if (!SUSP[opts.susp]) opts.susp = DEFAULT.susp; if (!SHOCKS[opts.shock]) opts.shock = DEFAULT.shock; $('shocknote').textContent = SHOCKS[opts.shock].note; $('suspnote').textContent = SUSP[opts.susp].note; if (!POSTS[opts.post]) opts.post = DEFAULT.post; $('postnote').textContent = POSTS[opts.post].note;
  const kind = kindOf(opts.course), ride = bikeFor(kind, opts), big = kind !== 'xco'; $('bikebox').hidden = $('postbox').hidden = big; $('suspbox').hidden = !big && opts.bike === 'hardtail'; document.querySelectorAll('[data-opt=front] button, [data-opt=rear] button').forEach((b) => (b.hidden = !rackOf(kind).includes(b.value))); // the race decides the bike
  const s = ratings(ride); $('bikenote').textContent = BIKES[ride.bike]?.note || ''; $('kg').textContent = s.kg.toFixed(1) + ' kg';
  for (const k of ['pedal', 'speed', 'climb', 'down', 'dry', 'wet', 'rough', 'puncture']) $('s-' + k).style.transform = `scaleX(${s[k] / 100})`;
  $('rigfor').textContent = { xco: 'XCO', four: '4-cross', down: 'downhill' }[kind]; save();
  me.setup = makeSetup(ride); if (rebuild) { model.dispose(); model = myModel(); mechanics.forEach((m) => m.setTyre(opts.front)); }
}
for (const k of ['barF', 'barR']) $(k).oninput = (e) => { opts[k] = +e.target.value / PSI; garage(false); };
$('go').onclick = () => (net.on ? net.begin() : start()); $('watch').onclick = () => start(true); $('resume').onclick = () => pause(false); $('restart').onclick = () => start(watching); $('again').onclick = () => (net.on ? net.again() : start(watching)); $('quit').onclick = $('tomenu').onclick = () => (net.on ? net.leave() : menu());

// ---- events from the simulation
const SAY = { thirsty: ['thirsty: press [D] to drink', false], parched: ['dehydrated! [D] to drink', false], tired: ['out of breath, ease off', false], bonk: ['bonked! let your heart rate settle', false], recovered: ['heart rate back under control', false], service: ['mechanic is on it', false], fixed: ['wheel changed, go!', false] };
function handle(e) {
  sound.play(e.type, e); if (e.type === 'surge') hud.say(e.k > .75 ? 'perfect pump' : 'pump', e.k > .75, .6); if (e.type === 'service') me.flat === 'chain' ? sound.chainFix() : sound.wheelChange(); if (SAY[e.type]) hud.say(...SAY[e.type]);
  if (e.type === 'fixed' && e.wheel === 'chain') hud.say(e.self ? 'chain joined, go!' : 'new chain, go!'); else if (e.type === 'fixed' && e.self) hud.say('it holds air, go!'); if (e.type === 'strain') hud.say('chain is crunching: let go of [↑] to shift'); if (e.type === 'chain') { hud.say('chain snapped!', true, 2.4); view.shake = .6; burst(5, 2, PAL.stone); }
  if (['crash', 'puncture', 'chain'].includes(e.type) || e.text === 'landed sideways!') world.react('gasp', e.type === 'crash' ? 1 : .8); else if (e.type === 'remount' || e.type === 'lap') world.react('wild', .6); else if (e.type === 'finish' || e.type === 'whip') world.react('wild', 1);
  if (e.type === 'rail' && e.k > .3) { hud.say('front wheel caught a root'); view.shake = Math.max(view.shake, .3 * e.k); }
  if (e.type === 'save') { hud.say('saved it!', true, 1.4); view.shake = Math.max(view.shake, .7); sound.scrap(1, 0); sound.play('skidsave'); world.react('gasp', .7); }
  if (e.type === 'hang') { hud.say('hanging on!', true, 1.1); view.shake = Math.max(view.shake, .45); sound.scrap(.7, 0); world.react('gasp', .5); }
  if (e.type === 'pass') { world.react('wild', e.sprint ? 1 : .35); if (e.sprint) hud.say(`flew past ${e.name}!`); }
  if (e.type === 'msg') hud.say(e.text); else if (e.type === 'crash') { hud.say(e.why, true, 2.2); burst(22, 3); view.shake = 1; } else if (e.type === 'puncture') { hud.say(e.wheel + ' puncture!', true); mechanics.forEach((m) => m.setTyre(opts[e.wheel])); view.shake = .5; burst(8, 2); } else if (e.type === 'rock') { view.shake = Math.max(view.shake, clamp(e.sev * .05, 0, .5)); burst(3, 1.5, PAL.stone); }
  else if (e.type === 'wheel') { view.shake = Math.max(view.shake, .1 + .3 * e.k); if (e.first && e.k > .2) hud.say(e.mine ? `touched ${e.name}'s wheel` : `${e.name} clipped your wheel`); } else if (e.type === 'shoulder') { view.shake = Math.max(view.shake, .18 * e.k); sound.scrap(e.k, 0); sound.scrap(e.k * .85, 1 + rivals.findIndex((r) => r.name === e.name), .14); } else if (e.type === 'clip') { view.shake = Math.max(view.shake, .12 + .3 * e.k); sound.scrap(e.k, 0); if (e.k > .25) hud.say(`clipped ${e.what}`); } else if (e.type === 'splash') ground.splash(me); else if (e.type === 'land') { burst(Math.round(e.impact * 4), 1.4 + e.impact * .2); view.shake = Math.max(view.shake, clamp(e.impact * .06, 0, .5)); if (e.air > .45) hud.say(`${e.air.toFixed(1)} s air`); } else if (e.type === 'pickup') hud.say(e.kind === 'water' ? 'fresh bottle' : 'snack in the pocket'); else if (e.type === 'lap') hud.say(`${e.lap === me.laps - 1 ? 'last lap' : 'lap ' + (e.lap + 1)} · ${fmt(e.time)}`, true); else if (e.type === 'finish') finish(); else if (e.type === 'evac') { evacuated(e); hud.say(`${e.g.toFixed(1)} g!`, true, 2); world.react('gasp', 1); }
}

/** second and third let you hear what they think of it, if you are close enough */
function feel(r, mood, near) { if (mood && mood !== 'win' && mood !== 'look') sound.play(mood, { k: clamp(1.1 - Math.hypot(r.x - near.x, r.z - near.z) / 40, 0, 1) }); }

/** the bell at the line: for whoever starts the last lap first, and again for the rider you are with */
let rung = new Set();
function lastLap(field, laps) {
  if (laps < 2) return; const with_ = who();
  for (const r of field) { if (rung.has(r) || r.dist < (laps - 1) * track.L) continue; const first = !rung.size; rung.add(r); if (!first && r !== with_) continue; const p = track.at(0, 0); world.ring(); sound.play('bell', { k: r === with_ ? 1 : clamp(1 - Math.hypot(with_.x - p.x, with_.z - p.z) / 130, 0, 1) }); }
}
/** riders shoving each other, and anyone who goes down, as heard from where you are */
function scraps() { const w = who(); [me, ...rivals].forEach((r, i) => { if (watching && r === me) return; const near = r === w ? 1 : clamp(1.05 - Math.hypot(r.x - w.x, r.z - w.z) / 28, 0, 1), down = r.state === 'crash'; if (down && !r.yelled) r === w ? sound.yell(1, i) : sound.from(r, () => sound.yell(1, i)); r.yelled = down; if (r.scrap) r === w ? sound.scrap(r.scrap, i) : near > .05 && sound.from(r, () => sound.scrap(r.scrap, i, .16)); r.scrap = 0; }); }
// ---- timing: when everyone passed each point, so gaps can be given in seconds like on television
let clockT = 0, board = null; const passed = new WeakMap(), GRAIN = 5;
function timing(field) {
  clockT += DT; for (const r of field) { let a = passed.get(r); if (!a) passed.set(r, (a = [])); const i = Math.floor(r.dist / GRAIN); if (i >= 0 && a[i] == null) { for (let k = a.length; k < i; k++) a[k] ??= clockT; a[i] = clockT; } }
  if (track.run || solo() || trial() || field.length < 3 || mode !== 'race') return;
  const f = who(), half = track.L / 2, n = Math.max(...field.map((r) => Math.floor(r.dist / half))); if (n > 0 && n !== board?.n && n < laps() * 2) board = { n, till: clockT + 9 }; if (board && Math.floor(f.dist / half) === board.n && !board.mine) { board.mine = true; board.till = Math.max(board.till, clockT + 6); }
  if (board && clockT > (board.drawn || 0) + .3) { board.drawn = clockT; const i = Math.ceil(board.n * half / GRAIN), rows = field.filter((r) => passed.get(r)[i] != null).sort((a, b) => passed.get(a)[i] - passed.get(b)[i]), t0 = rows.length ? passed.get(rows[0])[i] : 0; hud.board(clockT < board.till && rows.length ? { title: board.n % 2 ? `split ${(board.n + 1) / 2} · ${(board.n * half / 1000).toFixed(1)} km` : `lap ${board.n / 2} · ${(board.n * half / 1000).toFixed(1)} km`, rows: rows.map((r, k) => ({ n: k + 1, name: r === me && !watching ? opts.name || 'you' : r.name, color: r.color, me: r === f, gap: k ? '+' + (passed.get(r)[i] - t0).toFixed(1) : 'leader' })) } : null); }
}
/** how many seconds b is behind a */
const apart = (a, b) => { const p = passed.get(a), k = b.dist / GRAIN, i = Math.floor(k); if (a.finishTime != null && b.finishTime != null) return b.finishTime - a.finishTime; if (!p || i < 0 || p[i] == null) return Math.abs(a.dist - b.dist) / Math.max(4, b.v); const e = p[i + 1] ?? clockT; return Math.max(0, clockT - (p[i] + (e - p[i]) * (k - i))); };
const gapTo = (n, f, ahead) => `${n.name} ${ahead ? 'ahead' : 'behind'} ${(ahead ? apart(n, f) : apart(f, n)).toFixed(1)} s`;
let newsT = 0; function news(f) { for (const r of rivals) { const w = r.news; if (!w) continue; r.news = null; if (mode !== 'race' || clockT < newsT || r.finishTime != null || Math.abs(r.dist - f.dist) > 70) continue; newsT = clockT + 7; hud.say(`${r.name} ${w}`, w === 'attacks'); if (w === 'attacks') world.react('wild', .7); } }
function sim() {
  const env = weather.env, racing = mode === 'race' || mode === 'done';
  if (mode === 'count') { const b = Math.ceil(count); count -= DT; const n = Math.ceil(count); if (n !== b && n > 0 && n <= 3) { hud.say(String(n), true, .9); sound.play('beep'); } if (count <= 0) { hud.say('go', true, 1); sound.play('go'); mode = 'race'; } return; }
  if (mode === 'pause' || mode === 'wait' || stage) return;
  if (watching && mode !== 'menu') return simWatch(env);
  if (mode === 'menu' && track.run && me.dist > track.run + 25) return setup(true); // back to the top for the riders behind the menu
  const stop = mode === 'done' && track.run && me.dist > track.run + 20 + my * 3, use = stop ? { steer: 0, brake: true } : mode === 'menu' || mode === 'done' || auto ? autopilot(me, env, mode === 'done' ? .6 : .9) : inp; me.draft = ghosts() ? 0 : shelter(me, rivals); if (use === inp && opts.gears === 'auto') me.autoShift(DT, inp.pedal); me.step(DT, use, env);
  const field = [me, ...rivals]; for (const r of rivals) r.step(DT, env, me.finished || me.evac ? (finishT += DT / rivals.length, me.time + finishT) : me.time, mode === 'menu' ? 999 : me.laps, ghosts() ? [r] : field); for (const r of rivals) if (r.cue) { feel(r, r.cue, me); r.cue = null; }
  if (!rivals.length && (me.finished || me.evac)) finishT += DT;
  if (racing) for (const r of field) if (!r.remote) feel(r, celebrate(r, field, me.laps, DT), me);
  if (mode === 'race') lastLap(field, me.laps); if (racing) { timing(field); news(me); }
  if (clocks.length && mode === 'race') { if (split < 3 && me.dist > SPLITS[split] * track.run) { const best = Math.min(...clocks.map((c) => c.splits[split])), off = me.time - best; race.place = 1 + clocks.filter((c) => c.splits[split] < me.time).length; race.off = off; me.splitAt = me.time; hud.say(`split ${++split}: ${off < 0 ? '−' : '+'}${Math.abs(off).toFixed(1)} s, ${nth(race.place)}`, false, 3); world.react('wild', off < 0 ? 1 : .4); } }
  // shoulder contact
  if (mode === 'race' && !me.finished && !me.kicked && !solo() && track.goal(me.laps) - me.dist < (track.run ? 90 : 220)) { me.kicked = true; hud.say('sprint for the line!', true); }
  if (racing && !ghosts()) { for (const r of rivals) { const up = r.state !== 'crash'; contact(me, r, DT); if (r.remote && up && r.state === 'crash') { net.struck(r.slot, r.fallSide); r.state = r.net?.state || 'ride'; r.balance = 100; r.peace = 1.5; } } for (const r of rub(net?.on ? rivals.filter((r) => !r.remote) : rivals, DT, me.time < 6)) if (mode === 'race' && Math.abs(r.dist - me.dist) < 35) hud.say(`${r.name} goes down`); }
  scraps();
  if (mode === 'race') { // passing someone: a sprint past brings the house down
    me.burst = me.sprinting ? 1.5 : (me.burst || 0) - DT;
    for (const r of rivals) { const g = me.dist - r.dist; r.passT = (r.passT ?? 0) - DT; if (g < -.4) r.led = true; else if (g > .6 && r.led) { r.led = false; if (me.time > 6 && r.passT <= 0 && me.state === 'ride' && r.state === 'ride' && !me.finished) { r.passT = 6; handle({ type: 'pass', name: r.name, sprint: me.burst > 0 }); } } }
  }
  if (racing) { const w = weather.tick(DT); if (w) hud.say('weather: ' + w); }
  const ev = me.events.splice(0); if (mode !== 'menu') ev.forEach(handle);
  for (const r of field) { const far = Math.hypot(r.x - me.x, r.z - me.z); if (far < 45) ground.tyres(track, r, DT, weather.wet, r === me ? 1 : .5 * (1 - far / 45)); }
}

/** the same race with nobody at the controls */
let raceT = 0, falls = 0, tv = null, watchCam = 0;
function simWatch(env) {
  if (heat) return simRun(env);
  raceT += DT; const L = laps(), tell = (r, t, big) => hud.say(t, big);
  for (const r of rivals) { const down = r.state === 'crash', done = r.finishTime != null, lap = Math.floor(r.dist / track.L); r.step(DT, env, raceT, L, rivals); r.time = raceT; if (r.finishTime != null && !done) { const n = rivals.filter((q) => q.finishTime != null).length; if (n === 1) { tell(r, `${r.name} wins!`, true); world.react('wild', 1); sound.play('finish', {}); } else if (n <= 3) { tell(r, `${r.name} takes ${n === 2 ? '2nd' : '3rd'}`); world.react('wild', .7); } }
    if (r.state === 'crash' && !down) fell(r); if (r === rivals[focus] && r.finishTime == null && Math.floor(r.dist / track.L) > lap && lap >= 0) { tell(r, lap + 2 === L ? 'last lap' : `lap ${lap + 2}`); world.react('wild', .5); } }
  timing(rivals); news(who()); if (mode === 'race') lastLap(rivals, L); for (const r of rivals) feel(r, celebrate(r, rivals, L, DT), who()); for (const r of rub(rivals, DT, raceT < 6)) fell(r); scraps();
  if (mode === 'race') { const w = weather.tick(DT); if (w) hud.say('weather: ' + w); const first = Math.min(...rivals.map((r) => r.finishTime ?? 1e9)); if (rivals.every((r) => r.finishTime != null && raceT - r.finishTime > 3) || raceT - first > 30) results(); }
  const f = who(); for (const r of rivals) { const far = Math.hypot(r.x - f.x, r.z - f.z); if (far < 45) ground.tyres(track, r, DT, weather.wet, r === f ? 1 : .5 * (1 - far / 45)); }
}
/** one step of the run that is being watched */
function runStep(env) {
  const r = rivals[focus], down = r.state === 'crash'; heat.t += DT; r.step(DT, env, heat.t, 1, [r]); r.time = heat.t; r.splits ||= [];
  if (r.splits.length < 3 && r.dist > SPLITS[r.splits.length] * track.run) { r.splits.push(heat.t); return 'split'; } return r.state === 'crash' && !down ? 'fall' : '';
}
const homes = () => rivals.filter((q) => q.finishTime != null).sort((a, b) => a.finishTime - b.finishTime), signed = (n) => `${n < 0 ? '−' : '+'}${Math.abs(n).toFixed(1)}`;
function simRun(env) {
  if (mode !== 'race' && mode !== 'done') return; raceT += DT; const r = rivals[focus];
  if (heat.wait > 0) { if ((heat.wait -= DT) <= 0) { hud.say('go', true, .8); sound.play('beep'); } }
  else {
    const was = r.finishTime, what = runStep(env); if (what === 'fall') fell(r);
    if (what === 'split') { const n = r.splits.length - 1, rest = rivals.filter((q) => q !== r && q.finishTime != null && q.splits).map((q) => q.splits[n]); if (rest.length) { heat.off = heat.t - Math.min(...rest); heat.place = 1 + rest.filter((t) => t < heat.t).length; hud.say(`split ${n + 1}: ${signed(heat.off)} s, ${nth(heat.place)}`, heat.off < 0, 2.5); world.react('wild', heat.off < 0 ? 1 : .4); } }
    if (was == null && r.finishTime != null) { arrived(r); heat.home = 4.5; }
    if (r.finishTime != null && mode === 'race' && (heat.home -= DT) <= 0) { nextRun(); return; }
  }
  if (mode === 'race') { const w = weather.tick(DT); if (w) hud.say('weather: ' + w); }
  feel(r, null, r); scraps(); ground.tyres(track, r, DT, weather.wet, 1);
}
function arrived(r) { const h = homes(), i = h.indexOf(r); heat.place = i + 1; heat.off = h.length > 1 ? r.finishTime - h[i ? 0 : 1].finishTime : null; hud.say(i ? `${fmt(r.finishTime)}, ${nth(i + 1)}` : h.length > 1 ? `${r.name} takes the lead!` : `${r.name}: ${fmt(r.finishTime)}`, !i, 3); world.react('wild', i ? .5 : 1); sound.play('finish', {}); }
function nextRun() {
  if (++heat.n >= heat.list.length) return results(); focus = heat.list[heat.n]; Object.assign(heat, { t: 0, wait: 2.6, off: null, place: 0 }); view.pos = null; tv = null; view.yaw = rivals[focus].yaw;
  hud.say(`${rivals[focus].name}, ${heat.n === heat.list.length - 1 ? 'the last rider' : `rider ${heat.n + 1} of ${heat.list.length}`}`, true, 2.2);
}
/** on to the next rider: this one finishes the run out of sight, so the time still counts */
function skipRun() { if (mode !== 'race') return; const r = rivals[focus]; heat.wait = 0; while (r.finishTime == null && heat.t < 400) runStep(weather.env); r.finishTime ??= heat.t; r.events?.splice(0); nextRun(); }
/** once the leaders are home and have had their moment at the line */
const liftable = (r) => { const m = r === me ? model : models[rivals.indexOf(r)]; if (!m || r.evac) return null; m.detail(-1); m.bike.userData.scale = m.root.scale.x; return m.bike; };
function ceremony() {
  const look = (r) => ({ name: r === me && !net?.on ? opts.name || 'you' : r.name, color: r.color, skin: r.skin, helmet: undefined });
  const f = who(); stage = new Podium(world.scene, track, top3.map(look), track.course.label, liftable(top3[0])); star = Object.assign(Object.create(f), stage.star, { v: 0, vl: 0, state: 'podium', hr: 90, stamina: 100, braking: false, pedalling: false, sprinting: false, wheelspin: 0, bump: 0, joy: 0 });
  tagOf.clear(); $('tags').replaceChildren(); model.root.visible = false; models.forEach((m) => (m.root.visible = false)); model.firstPerson(false); pov = false; view.pos = null; ground.clear(); $('hud').style.transition = ''; document.body.dataset.mode = 'podium';
}
function fell(r) { if (r.fellT > raceT - 1) return; r.fellT = raceT; falls++; const f = who(); if (r === f || Math.hypot(r.x - f.x, r.z - f.z) < 40) { hud.say(`${r.name} goes down`, r === f); burst(18, 2.6, undefined, r); sound.play('crash', r === f ? {} : { at: r }); world.react('gasp', 1); if (r === f) view.shake = .7; } }

// ---- camera: high and long-lensed, looking down on the rider
const VIEWS = [{ back: 5.4, up: 2.45, ahead: 5 }, { back: 13, up: 9, ahead: 5 }, { back: 3.3, up: 1.45, ahead: 5 }], BAYVIEW = { back: 4.4, up: 1.9, ahead: 0 }, OVERVIEW = { back: 4.6, up: 4.2, ahead: 1.6 }, view = { yaw: 0, shake: 0, pos: null, look: new THREE.Vector3(), c: { ...VIEWS[0] } }, want = new THREE.Vector3(), lk = new THREE.Vector3();
let pov = false; const eye = new THREE.Vector3(), eyeOff = new THREE.Vector3(), lens = (fov, near) => { if (cam.fov !== fov) { cam.fov = fov; cam.near = near; cam.updateProjectionMatrix(); } };
// the views in watch mode; 4 is a row of cameras standing beside the trail
const WATCH = [['trackside cameras', 4], ['chase camera', 0], ['high camera', 1], ['close camera', 2], ["rider's view", 3]], tvLook = new THREE.Vector3();
/** spectators standing at this spot, or between it and the trail where the riders come into view */
/** how much of the trail near s a camera at p, y cannot see for the ground in between: banks, crests, the hillside */
function hillside(p, y, s) { let n = 0; for (const at of [-15, -10, -5, 0, 5]) { const q = track.at(s + at), top = track.surf(s + at, 0) + .8; for (let t = .12; t < .9; t += .13) if (track.ground(lerp(p.x, q.x, t), lerp(p.z, q.z, t), s + at * t) > lerp(y, top, t) - .1) { n++; break; } } return n * 1.6; }
function blocked(p, s) { let n = 0; for (const at of [-9, -4, 0, 5]) { const q = track.at(s + at), dx = q.x - p.x, dz = q.z - p.z, L = Math.hypot(dx, dz); for (const o of world.people) { const a = ((o.x - p.x) * dx + (o.z - p.z) * dz) / L, side = Math.abs((o.x - p.x) * dz - (o.z - p.z) * dx) / L; if (a > -1.2 && a < L && side < .55 + (a < 3 ? .5 : 0)) n += a < 3 ? 3 : .8; } } return n; }
function trackside(f, dt) {
  pov = false; for (const m of models) m.firstPerson(false); view.pos = null; view.yaw = f.yaw; const gone = tv ? track.delta(f.s, tv.s) : 99;
  if (gone > 13 || gone < -48) { // stand somewhere ahead with a clear view
    let best = null; for (let k = 0; k < 28; k++) { const s = track.wrap(f.s + (gone === 99 ? 9 : 18) + (k % 14) * 1.3), sd = (k + (tv?.n || 0)) % 2 ? 1 : -1, out = track.width(s) + 2.6 + (k % 3) * 1.3, p = track.at(s, sd * out), near = track.nearest(p.x, p.z), y = Math.max(track.terrain(p.x, p.z), track.ground(p.x, p.z, s)), over = y - track.surf(s, 0), eye = Math.max(y + (track.fast ? 2.3 : 1.5), track.surf(s, 0) + 1.1); const bad = hillside(p, eye, s) + (track.treeHit(p.x, p.z, 1.5) ? 5 : 0) + blocked(p, s) + (track.zoneAt(s) ? 4 : 0) + (Math.abs(track.delta(near.s, s)) > 25 ? 6 : 0) + Math.max(0, Math.abs(over) - 2) * 2 + (track.deck(s) > .1 ? 4 : 0) + k * .05; if (!best || bad < best.bad) best = { bad, s, x: p.x, y: eye, z: p.z }; }
    tv = { ...best, n: (tv?.n || 0) + 1, cut: true };
  }
  const d = Math.hypot(tv.x - f.x, tv.y - f.y, tv.z - f.z), fov = clamp(2 * Math.atan(2.7 / d) * 57.3, 13, 62); if (tv.cut) { tvLook.set(f.x, f.y + .9, f.z); tv.fov = fov; tv.cut = false; } else tvLook.lerp(lk.set(f.x + Math.sin(f.yaw) * .4, f.y + .9, f.z + Math.cos(f.yaw) * .4), Math.min(1, dt * 13)); tv.fov = lerp(tv.fov, fov, Math.min(1, dt * 4));
  lens(tv.fov, .3); view.shake *= Math.max(0, 1 - 6 * dt); cam.position.set(tv.x + noise(clock * .7, 2) * .04, tv.y + noise(clock * .8, 5) * .04, tv.z); cam.lookAt(tvLook); cam.updateMatrixWorld(); world.fade.value.set(f.x, f.y + .9, f.z).applyMatrix4(cam.matrixWorldInverse);
}
/** Through the rider's eyes. Falls back to an outside view for crashes and wheel changes. */
function riderView(dt, fresh) {
  const f = who();
  whoModel().root.updateMatrixWorld(true); whoModel().eye(eye); eye.x -= f.x; eye.y -= f.y; eye.z -= f.z; // steady the head, not the ride
  if (fresh) eyeOff.copy(eye); else eyeOff.lerp(eye, Math.min(1, dt * 14)); cam.position.set(f.x, f.y, f.z).add(eyeOff);
  const look = fresh ? f.yaw : view.yaw + angDiff(f.yaw + f.steer * .16, view.yaw) * Math.min(1, dt * 11); view.yaw = look; view.pitch = lerp(fresh ? f.pitch * .75 : view.pitch, f.pitch * .75, Math.min(1, dt * 7)); view.roll = lerp(fresh ? 0 : view.roll, f.lean * .5, Math.min(1, dt * 8));
  view.shake *= Math.max(0, 1 - 6 * dt); const q = view.shake * .05 + f.bump * .012;
  cam.rotation.set(view.pitch - .26 + noise(clock * 22, 3) * q, look + Math.PI, view.roll + noise(clock * 19, 7) * q, 'YXZ'); cam.updateMatrixWorld(); view.pos = null; world.fade.value.set(0, 0, 1e4); // no foliage cut-outs from inside the scene
}
/** from up the trail, wide enough for the rider and the helicopter */
function liftView(h, dt) {
  pov = false; model.firstPerson(false); const b = h.body, w = smooth((h.t - RESCUE.come) / 3), p = track.at(me.s - 15); lens(lerp(cam.fov, 50, Math.min(1, dt * 2)), .3);
  want.set(p.x, track.surf(me.s - 15, 0) + 4.6, p.z); want.y = Math.max(want.y, track.terrain(want.x, want.z) + 1.8); view.pos ||= want.clone(); view.pos.lerp(want, Math.min(1, dt * 1.6)); view.pos.y = Math.max(view.pos.y, track.terrain(view.pos.x, view.pos.z) + .8);
  const up = lerp(b.y + .4, lerp(b.y, Math.min(h.at.y, h.base + 34), .56), w); lk.set(lerp(b.x, h.at.x, h.t > RESCUE.leave ? .5 : 0), up, lerp(b.z, h.at.z, h.t > RESCUE.leave ? .5 : 0)); view.look.lerp(lk, Math.min(1, dt * 3)); view.shake *= Math.max(0, 1 - 6 * dt);
  cam.position.copy(view.pos); cam.lookAt(view.look); cam.updateMatrixWorld(); world.fade.value.set(b.x, b.y, b.z).applyMatrix4(cam.matrixWorldInverse);
}
/** the high camera looks down through the trees: open them up over the next stretch of trail */
function clearing(f) { world.open.value = 1; world.path.value.forEach((p, i) => { const q = track.at(f.s + 1 + i * 3.6); p.set(q.x, track.surf(f.s + 1 + i * 3.6, 0) + .3, q.z).applyMatrix4(cam.matrixWorldInverse); }); }
function camera(dt) {
  world.open.value = 0;
  const f = who(), camMode = watching ? WATCH[watchCam][1] : playerCam;
  if (camMode === 4 && mode !== 'menu') return trackside(f, dt);
  const h = !watching && lifts.get(me); if (h?.root.visible) return liftView(h, dt);
  const was = pov; pov = camMode === 3 && mode !== 'menu' && mode !== 'done' && (f.state === 'ride' || (f.state === 'run' && !f.mending)); whoModel().firstPerson(pov); lens(pov ? 78 : camMode === 1 ? 42 : 54, pov ? .08 : .15);
  if (pov) return riderView(dt, !was);
  if (mode === 'menu') { const a = clock * .09; want.set(f.x + Math.sin(a) * 11, f.y + 4.6, f.z + Math.cos(a) * 11); lk.set(f.x, f.y + 1, f.z); view.pos = null; view.yaw = f.yaw; }
  else {
    const fix = f.mending || (f.state === 'service' && f.stateT < 5.6); for (const k in view.c) view.c[k] = lerp(view.c[k], (fix ? BAYVIEW : f.state === 'crash' && f.flip && camMode !== 1 ? OVERVIEW : VIEWS[camMode % 3])[k], Math.min(1, dt * 4)); const ahead = track.at(f.s + 5 + f.v * .7), aim = Math.atan2(ahead.x - f.x, ahead.z - f.z), dir = fix ? f.yaw + (f.flat === 'chain' ? .95 : f.flat === 'rear' ? .62 : Math.PI - .62) : f.state === 'run' ? f.yaw : f.yaw + clamp(angDiff(aim, f.yaw), -1, 1) * .35;
    view.yaw += angDiff(dir, view.yaw) * Math.min(1, dt * 2.6); const s = Math.sin(view.yaw), c = Math.cos(view.yaw), z = 1 + f.v * .014; want.set(f.x - s * view.c.back * z, f.y + view.c.up * z, f.z - c * view.c.back * z); lk.set(f.x + s * view.c.ahead, f.y + .95, f.z + c * view.c.ahead); if (fix) { const o = f.flat === 'chain' ? -.2 : f.flat === 'rear' ? -.55 : .7; lk.set(f.x + Math.sin(f.yaw) * o, f.y + .85, f.z + Math.cos(f.yaw) * o); }
  }
  if (!view.pos) { view.pos = want.clone(); view.look.copy(lk); view.tilt = 0; } view.pos.x = want.x; view.pos.z = want.z; view.pos.y = lerp(view.pos.y, want.y, Math.min(1, dt * 7)); view.look.lerp(lk, Math.min(1, dt * (f.state === 'service' || f.grace > 0 ? 5 : 14)));
  view.pos.y = Math.max(view.pos.y, track.terrain(view.pos.x, view.pos.z) + .8); cam.position.copy(view.pos); view.shake *= Math.max(0, 1 - 6 * dt); const q = view.shake * .35; cam.position.x += noise(clock * 24, 1) * q; cam.position.y += noise(clock * 24, 9) * q; cam.lookAt(view.look); view.tilt = lerp(view.tilt || 0, mode === 'race' && f.state === 'ride' ? f.lean * .09 * clamp(f.v / 8, 0, 1) : 0, Math.min(1, dt * 5)); cam.rotateZ(-view.tilt); cam.updateMatrixWorld(); if (camMode === 1 && mode !== 'menu') clearing(f);
  world.fade.value.set(f.x, f.y + .9, f.z).applyMatrix4(cam.matrixWorldInverse);
}

/** the weather and the place as they sound: the ears are the camera */
const airs = () => Object.assign(weather.now, { wet: weather.wet }), scape = { ear: { x: 0, y: 0, z: 0, rx: 1, rz: 0 } };
function around(r) { const e = cam.matrixWorld.elements, l = Math.hypot(e[0], e[2]) || 1, o = scape.ear; o.x = e[12]; o.y = e[13]; o.z = e[14]; o.rx = e[0] / l; o.rz = e[2] / l; const h = world.hear(r.x, r.z); scape.faces = h.faces; scape.mid = h.mid; scape.woods = h.woods; scape.kind = weather.kind; scape.wood = track.samp(track.bridgeM, r.s) > .5 || track.deck(r.s) > .35; scape.others = heat ? null : watching ? rivals : [me, ...rivals]; return scape; }
/** the part of the screen the results card leaves free: left of it, or above it on a narrow one */
function beside() { const c = document.querySelector('#done .card').getBoundingClientRect(), W = innerWidth, H = innerHeight, l = c.left / W, t = c.top / H; return l * W * 1.2 > t * H ? { x: l / 2, y: .5, w: Math.max(.2, l), h: 1 } : { x: .5, y: Math.max(.1, t / 2), w: 1, h: Math.max(.2, t) }; }
/** a frame of the prize giving */
function prizes(dt) {
  stage.update(dt, sound, world); lens(36, .3); stage.camera(cam, document.body.dataset.mode === 'done' ? beside() : null); world.open.value = 0; world.fade.value.set(0, 0, 1e4);
  mechanics.forEach((m) => m.update(dt, star, model)); ground.step(dt, track, star.s, renderer.domElement.height); weather.update(dt, cam, star); world.update(clock, star, weather.wet);
  sound.update(star, airs(), world.crowdAt(star.x, star.z), true, null, around(star)); draw();
}
const smoothly = new Smooth();
function frame(dt) {
  dt = Math.min(dt, .1); clock += dt; acc += dt; while (acc >= DT) { smoothly.note([me, ...rivals]); sim(); acc -= DT; }
  net?.tick(performance.now()); if (mode === 'done' && !stage && me.evac && !(net?.on && ended && lifts.get(me)?.done)) { if (finishT > RESCUE.card) { document.body.dataset.mode = 'done'; if (net?.on && (tableT -= dt) < 0) { tableT = .5; waiting(); } } } else if (mode === 'done' && !stage && solo()) { if (finishT > 3.6) document.body.dataset.mode = 'done'; } else if (mode === 'done' && !stage && finishT > 3.6 && (!net?.on || ended)) ceremony(); else if (net?.on && mode === 'done' && !stage && !ended && finishT > 3.6 && (tableT -= dt) < 0) { tableT = .5; document.body.dataset.mode = 'done'; waiting(); }
  if (stage && stage.t > SHOW.card) document.body.dataset.mode = 'done';
  world.openGate(mode === 'count' || mode === 'wait' || (mode === 'pause' && pausedIn === 'count') ? 0 : 1, dt);
  if (stage) return prizes(dt);
  smoothly.apply([me, ...rivals], acc / DT);
  const still = mode === 'pause' ? 0 : dt; if (!watching) { model.update(me, still); if (still) ground.mark(track, me, weather.wet); } if (still && !stage) for (const r of heat ? [rivals[focus]] : rivals) ground.mark(track, r, weather.wet); if (watching) whoModel().root.visible = true; rescue(still); camera(dt); mechanics.forEach((m) => { const i = me.state === 'service' ? -1 : rivals.findIndex((r) => r.remote && r.state === 'service' && track.zoneAt(r.s) === m.zone); m.update(still, i < 0 ? me : rivals[i], i < 0 ? model : models[i]); }); rivals.forEach((r, i) => { const m = models[i]; if (watching) m.firstPerson(pov && i === focus); m.far = Math.hypot(r.x - cam.position.x, r.z - cam.position.z); m.root.visible = (!heat || i === focus) && m.far < 170; if (m.root.visible) { m.detail(watching && i === focus ? -1 : m.far); m.update(r, still); } });
  ground.step(still, track, who().s, renderer.domElement.height); if (weather.update(still, cam, who()) && (mode === 'race' || mode === 'done')) sound.play('thunder'); world.update(clock, mode === 'menu' ? null : who(), weather.wet);
  if (watching) { const o = order(), f = who(), i = o.indexOf(f), n = i ? o[i - 1] : o[1]; race.place = i + 1; race.field = o.length; race.wet = weather.wet; race.weather = weather.target.label + (weather.wet > .35 ? ' · wet' : ''); race.gap = gapTo(n, f, i); if (heat) { race.place = heat.place || heat.n + 1; race.field = heat.list.length; race.gap = heat.off == null ? (homes().filter((q) => q !== f).length ? `best ${fmt(homes().find((q) => q !== f).finishTime)}` : 'first on the hill') : `${signed(heat.off)} s on the best`; } hud.watch(still, f, race, heat ? heat.t : raceT, laps()); }
  else if (mode !== 'menu') {
    const o = order(), i = o.indexOf(me), n = i ? o[i - 1] : o[1], g = n ? Math.abs(n.dist - me.dist) : 0; race.place = i + 1; race.field = o.length; race.wet = weather.wet; race.weather = weather.target.label + (weather.wet > .35 ? ' · wet' : ''); if (clocks.length) { race.place = me.finished ? 1 + clocks.filter((c) => c.t < me.total).length : split ? 1 + clocks.filter((c) => c.splits[split - 1] < me.splitAt).length : '–'; race.field = 8; } if (clocks.length && me.finished) race.off = me.total - Math.min(...clocks.map((c) => c.t)); race.gap = clocks.length ? (split ? `${race.off < 0 ? '−' : '+'}${Math.abs(race.off).toFixed(1)} s on the best` : 'against the clock') : n ? gapTo(n, me, i) : 'practice'; hud.update(still, me, race, cam); hud.coach(still, me, solo() ? opts : null);
  }
  const ear = who(); sound.update(ear, airs(), world.crowdAt(ear.x, ear.z), mode === 'race' || mode === 'done', whoModel(), around(ear)); draw(); if (tagOf.size) tagging(); smoothly.restore();
}
let last = performance.now(); const loop = (t) => { requestAnimationFrame(loop); const dt = (t - last) / 1000; last = Math.max(last, t); if (!debug.hold) frame(Math.max(0, dt)); };
// handy from the console: __loam.auto(true), __loam.jump(500)
const debug = (window.__loam = { hold: false, lens: lens3, get world() { return world; }, get net() { return net; }, get count() { return count; }, cam, scene, setup, who, get watching() { return watching; }, follow, set watchCam(v) { watchCam = v; tv = null; view.pos = null; }, frame, start, inp, get weather() { return weather; }, renderer, get me() { return me; }, get track() { return track; }, sound, get model() { return model; }, get rivals() { return rivals; }, get mode() { return mode; }, get stage() { return stage; }, auto: (v) => (auto = v), jump(s) { me.s = track.wrap(s); me.dist = Math.floor(me.dist / track.L) * track.L + me.s; me.reset(); view.yaw = me.yaw; view.pos = null; }, skip(sec) { for (let i = 0; i < sec / DT; i++) sim(); frame(1 / 60); } });
// ---- the rider you are, and racing with friends
$('swatches').innerHTML = Object.entries(COLORS).map(([c, n]) => `<button value="${c}" style="--c:${c}" aria-label="${n}" title="${n}"></button>`).join('');
const riderBox = () => { $('rname').value = opts.name || ''; $('rnum').value = opts.number || ''; $('rnum').placeholder = grid[my].number; $('swatches').querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', b.value === grid[my].color)); };
const rider = () => { grid = lineup([typed()]); my = 0; save(); garage(true); riderBox(); net.changed(); };
$('rname').onchange = (e) => { opts.name = e.target.value.replace(/[^\p{L}\p{N} ._'-]/gu, '').trim().slice(0, 14); rider(); }; $('rnum').onchange = (e) => { const n = Math.round(+e.target.value); opts.number = n >= 1 && n <= 99 ? n : null; rider(); }; $('swatches').onclick = (e) => { const b = e.target.closest('button'); if (b) { opts.color = b.value; rider(); } };
net = new Online({
  opts, look: typed, kind: () => weather.kind, say: (t) => hud.say(t), soften: (k) => sound.soften(k), field: () => ({ me, rivals }), menu, rows: () => standings(true).map((q) => [q.r.slot, Math.round(q.t * 1000) / 1000]), end: closeRace,
  allowed: { course: (v) => Object.hasOwn(COURSES, v), weather: (v) => Object.hasOwn(WEATHER, v) || v === 'changeable' || v === 'random', laps: (v) => ['1', '2', '3', '5'].includes(v), level: (v) => Object.hasOwn(SKILL, v), sky: (v) => (Object.hasOwn(WEATHER, v) ? v : null) },
  shared(s, now) { Object.assign(opts, s); if (rig()) queueMicrotask(() => net.changed()); syncs.forEach((f) => f()); if (built !== opts.course) { if (now) build(); else if (mode === 'menu') swapCourse(); } else if (mode === 'menu') { courseCard(); weather.start(WEATHER[opts.weather] ? opts.weather : 'sun'); } },
  start(lines, you, sky) { endStage(); grid = lines; my = you; start(false, { sky }); return weather.kind; },
  go(late) { mode = 'count'; count = 3.6 - late; document.body.dataset.mode = 'race'; hud.say('ready', true, 1); },
  sky(kind) { weather.set(kind); hud.say('weather: ' + weather.target.label); },
  hit(slot, side, by) { if (ghosts()) return; const from = [me, ...rivals].find((r) => r.slot === by)?.name || 'a rider'; if (slot === me.slot) { if (mode === 'race' && me.state === 'ride') { me.crash(`tangled with ${from}`); if (me.state === 'crash') me.fallSide = side; } return; } const r = rivals.find((o) => o.slot === slot); if (r && !r.remote && r.state === 'ride') Object.assign(r, { state: 'crash', stateT: 0, fallSide: side, balance: 100, sprinting: false, peace: 7 }); },
  /** a friend has gone: the computer rides on for them */
  alone(slot) { const i = rivals.findIndex((r) => r.slot === slot), r = rivals[i]; if (!r) return; tagOf.get(r)?.remove(); tagOf.delete(r); rivals[i] = Object.assign(new Rival(track, { name: r.name, color: r.color, s: r.dist, d: clamp(r.d, -1, 1), skill: .8 }), { slot, skin: r.skin, finishTime: r.finishTime, v: r.v }); },
});
// browsers stop drawing a page that is hidden or covered by another window, but friends still need its riders to move: a worker keeps the clock going
try { const w = new Worker(URL.createObjectURL(new Blob(['setInterval(() => postMessage(0), 40)']))); w.onmessage = () => { const t = performance.now(); if (net.on && !debug.hold && t - last > 130) { last += Math.max(0, t - last - 1000); while (t - last > 1) { const dt = Math.min(100, t - last); last += dt; frame(dt / 1000); } } }; } catch { /* the race then waits while the page is hidden */ }
// phones and tablets without a keyboard: say so, and offer what does work
if (navigator.maxTouchPoints > 0 && !matchMedia('(any-pointer: fine)').matches) document.body.dataset.touch = '';
$('typed').onclick = () => delete document.body.dataset.touch; $('towatch').onclick = () => start(true); addEventListener('keydown', () => delete document.body.dataset.touch); $('view').addEventListener('click', () => { if ('touch' in document.body.dataset) pause(true); }); // no Esc key either: a tap pauses
menu(); garage(false); riderBox(); $('loading').hidden = true; requestAnimationFrame(loop);
