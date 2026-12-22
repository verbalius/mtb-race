import * as THREE from 'three';
import { Track, clamp, lerp, angDiff, noise } from './track.js';
import { COURSES, courseOf } from './courses.js';
import { World, PAL } from './world.js';
import { BikeModel } from './bike.js';
import { DEFAULT, BIKES, SUSP, PSI, makeSetup, ratings } from './setup.js';
import { Mechanic } from './mechanic.js';
import { Weather } from './weather.js';
import { Rider, Rival, autopilot, DT, contact, rub, celebrate } from './physics.js';
import { Sound } from './audio.js';
import { store } from './store.js';
import { Hud, fmt } from './hud.js';

const $ = (id) => document.getElementById(id);
const renderer = new THREE.WebGLRenderer({ canvas: $('view'), antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(36, 1, .5, 2200);
const opts = { course: 'loam', weather: 'sun', laps: '2', level: 'normal', gears: 'manual', ...DEFAULT, ...JSON.parse(store.get('loam.opts') || '{}') };
if (opts.bar) { opts.barF = opts.barR = opts.bar; delete opts.bar; } // settings saved before pressure was per tyre
if (!COURSES[opts.course]) opts.course = 'loam';
let track, world, hud, mechanics, weather; const sound = new Sound();
function build() {
  world?.dispose(); track = new Track(courseOf(opts.course)); world = new World(scene, track); hud = new Hud(track); mechanics = track.zones.map((z) => new Mechanic(world.scene, track, z)); if (weather) weather.world = world;
}
build(); weather = new Weather(scene, world);
const resize = () => { renderer.setSize(innerWidth, innerHeight, false); cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix(); }; addEventListener('resize', resize); resize();

// ---- dust, mud and spray
class Puffs {
  constructor(n = 160) { this.n = n; this.i = 0; this.p = Array.from({ length: n }, () => ({ life: 0 })); this.m = new THREE.InstancedMesh(new THREE.TetrahedronGeometry(.13, 0), new THREE.MeshLambertMaterial({ flatShading: true }), n); this.m.frustumCulled = false; this.o = new THREE.Object3D(); const c = new THREE.Color(1, 1, 1); for (let i = 0; i < n; i++) this.m.setColorAt(i, c); scene.add(this.m); }
  add(x, y, z, vx, vy, vz, c, size = 1, life = .7) { const k = this.i++ % this.n; Object.assign(this.p[k], { x, y, z, vx, vy, vz, size, life, max: life, r: Math.random() * 6 }); this.m.setColorAt(k, c); this.m.instanceColor.needsUpdate = true; }
  step(dt) { this.p.forEach((q, i) => { q.life -= dt; if (q.life > 0) { q.vy -= 5 * dt; q.x += q.vx * dt; q.y += q.vy * dt; q.z += q.vz * dt; this.o.position.set(q.x, q.y, q.z); this.o.rotation.set(q.r, q.r + q.life * 5, 0); this.o.scale.setScalar(q.size * Math.min(1, (q.life / q.max) * 1.8)); } else this.o.scale.setScalar(0); this.o.updateMatrix(); this.m.setMatrixAt(i, this.o.matrix); }); this.m.instanceMatrix.needsUpdate = true; }
}
const puffs = new Puffs(), rnd = (a = 1) => (Math.random() - .5) * 2 * a;
const dust = () => { const c = new THREE.Color(); const s = me.surface; return s === 'grass' ? c.copy(PAL.grass[0]) : s === 'rock' ? c.copy(PAL.stone) : c.copy(PAL.dirt).lerp(PAL.mud, weather.wet); };
const burst = (n, v, c) => { for (let i = 0; i < n; i++) puffs.add(me.x + rnd(.4), me.y + .1, me.z + rnd(.4), rnd(v), 1 + Math.random() * v, rnd(v), c || dust(), .8 + Math.random(), .9); };

// ---- race state
const NAMES = [['Vidal', '#4fb6d8'], ['Okoro', '#efb648'], ['Lindqvist', '#7fae5b'], ['Marchetti', '#e2703a'], ['Tanaka', '#a07cc0'], ['Novak', '#f6f1e4'], ['Brandt', '#3f8f86']];
const SKILL = { easy: [.62, .84], normal: [.74, .98], hard: [.95, 1.18] };
let me, model, rivals = [], models = [], mode = 'menu', count = 0, camMode = +(store.get('loam.cam') || 0) % 4, auto = false, acc = 0, clock = 0, finishT = 0;
const inp = { pedal: false, brake: false, left: false, right: false, sprint: false };

function setup(menu) {
  model?.dispose(); models.forEach((m) => m.dispose()); track.items.forEach((i) => { i.takenAt = -99; i.missAt = -9; });
  me = new Rider(track, { s: -3, d: -1.1, laps: menu ? 999 : +opts.laps, setup: opts }); model = new BikeModel(scene, { frame: '#dc4a38', jersey: '#dc4a38', helmet: '#f6f1e4', setup: opts }); mechanics.forEach((m) => m.setTyre(opts.front));
  const [a, b] = SKILL[opts.level]; const slot = [1.1, -2.6, 2.6, 1.1, -1.1, -2.6, 2.6];
  rivals = NAMES.map(([name, color], i) => new Rival(track, { name, color, s: i < 3 ? -3 : -6.2, d: slot[i], skill: lerp(b, a, i / 6) }));
  models = rivals.map((r) => new BikeModel(scene, { frame: r.color, jersey: r.color, helmet: '#2b3134' })); mechanics.forEach((m) => m.reset()); me.gear = 4; me.grace = 6; view.yaw = me.yaw; hud.cache = {};
}
const order = () => [me, ...rivals].sort((a, b) => (a === me ? me.finished ? me.total : 1e9 : a.finishTime ?? 1e9) - (b === me ? me.finished ? me.total : 1e9 : b.finishTime ?? 1e9) || b.dist - a.dist);
const proj = new THREE.Vector3(), race = { get rivals() { return rivals; }, screen() { if (pov) return { x: innerWidth / 2, y: innerHeight * .6 }; proj.set(me.x, me.y + 2.7, me.z).project(cam); return { x: (proj.x * .5 + .5) * innerWidth, y: (-proj.y * .5 + .5) * innerHeight }; } };

function menu() { mode = 'menu'; courseCard(); auto = false; document.body.dataset.mode = 'menu'; setup(true); weather.start(opts.weather === 'changeable' || opts.weather === 'random' ? 'sun' : opts.weather); }
function start() { sound.start(); store.set('loam.opts', JSON.stringify(opts)); setup(false); weather.start(opts.weather); mode = 'count'; count = 3.6; document.body.dataset.mode = 'race'; hud.say('ready', true, 1); for (const k in inp) inp[k] = false; }
function pause(on = mode === 'race') { if (on && mode === 'race') { mode = 'pause'; document.body.dataset.mode = 'pause'; } else if (!on && mode === 'pause') { mode = 'race'; document.body.dataset.mode = 'race'; } }
const bestKey = () => `loam.best3.${opts.course === 'loam' ? '' : opts.course + '.'}${opts.laps}`;
function finish() {
  mode = 'done'; finishT = 0; me.total = me.time; const place = order().indexOf(me) + 1, key = bestKey(), old = +store.get(key) || Infinity, pb = me.total < old; if (pb) store.set(key, me.total);
  const L = +opts.laps * track.L, est = (r) => r.finishTime ?? me.total + (L - r.dist) / Math.max(3, r.dist / me.total); const rows = [{ name: 'you', t: me.total, me: true, color: '#dc4a38' }, ...rivals.map((r) => ({ name: r.name, t: est(r), color: r.color }))].sort((a, b) => a.t - b.t);
  const nth = ['1st', '2nd', '3rd'][place - 1] || place + 'th'; hud.say(nth, true, 2.5);
  $('rtitle').textContent = nth + ' place'; $('rtime').textContent = fmt(me.total) + (pb ? ' · personal best' : ` · best ${fmt(old)}`); $('rows').innerHTML = rows.map((r, i) => `<tr class="${r.me ? 'me' : ''}"><td>${i + 1}</td><td><i style="background:${r.color}"></i>${r.name}</td><td>${i ? '+' + (r.t - rows[0].t).toFixed(1) : fmt(r.t)}</td></tr>`).join('');
  $('stats').textContent = `fastest lap ${fmt(Math.min(...me.lapTimes))} · ${me.crashes} ${me.crashes === 1 ? 'crash' : 'crashes'} · ${me.punctures} ${me.punctures === 1 ? 'puncture' : 'punctures'}${me.chains ? ` · ${me.chains} snapped ${me.chains === 1 ? 'chain' : 'chains'}` : ''} · longest air ${me.bestAir.toFixed(1)} s`;
}

// ---- input
const KEYS = { ArrowUp: 'pedal', ArrowDown: 'brake', Space: 'brake', ArrowLeft: 'left', ArrowRight: 'right', ShiftLeft: 'sprint', ShiftRight: 'sprint' };
addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return; const racing = mode === 'race' || mode === 'count';
  if (KEYS[e.code]) { if (racing) { inp[KEYS[e.code]] = true; e.preventDefault(); } return; } if (e.repeat) return;
  if (racing) { if (e.code === 'KeyA') me.shift(1); if (e.code === 'KeyZ') me.shift(-1); if (e.code === 'KeyD' && mode === 'race') me.drink(); if (e.code === 'KeyW' && mode === 'race') me.whip(); if (e.code === 'KeyC' && mode === 'race') me.eat(); if (e.code === 'KeyR' && mode === 'race' && me.state === 'ride') { me.reset(); hud.say('back on the trail'); } if (e.code === 'KeyV') { camMode = (camMode + 1) % 4; store.set('loam.cam', camMode); hud.say(['chase camera', 'high camera', 'close camera', "rider's view"][camMode], false, 1.2); } }
  if (e.code === 'KeyM') hud.say(sound.mute() ? 'sound off' : 'sound on'); if (e.code === 'Escape' || e.code === 'KeyP') pause(mode === 'race');
});
addEventListener('keyup', (e) => { if (KEYS[e.code]) inp[KEYS[e.code]] = false; });
addEventListener('blur', () => { for (const k in inp) inp[k] = false; pause(true); });
$('courses').innerHTML = Object.entries(COURSES).map(([id, c]) => `<button value="${id}">${c.label}</button>`).join('');
document.querySelectorAll('[data-opt]').forEach((g) => { const k = g.dataset.opt, sync = () => g.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', b.value === String(opts[k]))); g.addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; if (k === 'course') { if (b.value !== opts.course) { opts.course = b.value; sync(); swapCourse(); } return; } opts[k] = b.value; sync(); if (k === 'laps') courseCard(); if (['bike', 'front', 'rear', 'susp'].includes(k)) garage(true); if (k === 'weather') weather.start(b.value === 'changeable' || b.value === 'random' ? 'sun' : b.value); }); sync(); });
// course picker
function courseCard() {
  const c = track.course, best = +store.get(bestKey()), step = 8, X = track.px, Z = track.pz, x0 = Math.min(...X), x1 = Math.max(...X), z0 = Math.min(...Z), z1 = Math.max(...Z); let d = ''; for (let i = 0; i < track.N; i += step) d += `${i ? 'L' : 'M'}${X[i].toFixed(0)} ${Z[i].toFixed(0)}`;
  $('cplace').textContent = c.place; $('cnote').textContent = c.note; $('cstats').textContent = `${(track.L / 1000).toFixed(1)} km lap · ${Math.round(track.climb)} m climbing${best ? ` · best ${fmt(best)}` : ''}`;
  $('cmap').setAttribute('viewBox', `${x0 - 14} ${z0 - 14} ${x1 - x0 + 28} ${z1 - z0 + 28}`); $('cmap').innerHTML = `<path d="${d}Z"/><circle cx="${X[0]}" cy="${Z[0]}" r="11"/>`;
}
function swapCourse() { const l = $('loading'); l.hidden = false; setTimeout(() => { build(); menu(); garage(false); l.hidden = true; }, 40); } // let the message paint first
// bike setup panel
function garage(rebuild) {
  for (const k of ['barF', 'barR']) { const psi = clamp(Math.round((+opts[k] || DEFAULT[k]) * PSI), 17, 35), txt = `${psi} psi / ${(psi / PSI).toFixed(2)} bar`; opts[k] = psi / PSI; $(k).value = psi; $(k + 'v').textContent = txt; $(k).setAttribute('aria-valuetext', txt); }
  if (!SUSP[opts.susp]) opts.susp = DEFAULT.susp; $('suspbox').hidden = opts.bike === 'hardtail'; $('suspnote').textContent = SUSP[opts.susp].note;
  const s = ratings(opts); $('bikenote').textContent = BIKES[opts.bike]?.note || ''; $('kg').textContent = s.kg.toFixed(1) + ' kg';
  for (const k of ['pedal', 'speed', 'climb', 'dry', 'wet', 'rough', 'puncture']) $('s-' + k).style.transform = `scaleX(${s[k] / 100})`;
  me.setup = makeSetup(opts); if (rebuild) { model.dispose(); model = new BikeModel(scene, { frame: '#dc4a38', jersey: '#dc4a38', helmet: '#f6f1e4', setup: opts }); mechanics.forEach((m) => m.setTyre(opts.front)); }
}
for (const k of ['barF', 'barR']) $(k).oninput = (e) => { opts[k] = +e.target.value / PSI; garage(false); };
$('go').onclick = start; $('resume').onclick = () => pause(false); $('restart').onclick = $('again').onclick = start; $('quit').onclick = $('tomenu').onclick = menu;

// ---- events from the simulation
const SAY = { thirsty: ['thirsty: press D to drink', false], parched: ['dehydrated! drink something', false], tired: ['out of breath, ease off', false], bonk: ['bonked! let your heart rate settle', false], recovered: ['heart rate back under control', false], service: ['mechanic is on it', false], fixed: ['wheel changed, go!', false] };
function handle(e) {
  sound.play(e.type, e); if (e.type === 'service') me.flat === 'chain' ? sound.chainFix() : sound.wheelChange(); if (SAY[e.type]) hud.say(...SAY[e.type]);
  if (e.type === 'fixed' && e.wheel === 'chain') hud.say('new chain, go!'); if (e.type === 'strain') hud.say('chain is crunching: ease off to shift'); if (e.type === 'chain') { hud.say('chain snapped!', true, 2.4); view.shake = .6; burst(5, 2, PAL.stone); }
  if (['crash', 'puncture', 'chain'].includes(e.type) || e.text === 'landed sideways!') world.react('gasp', e.type === 'crash' ? 1 : .8); else if (e.type === 'remount' || e.type === 'lap') world.react('wild', .6); else if (e.type === 'finish' || e.type === 'whip') world.react('wild', 1);
  if (e.type === 'rail' && e.k > .3) { hud.say('front wheel caught a root'); view.shake = Math.max(view.shake, .3 * e.k); }
  if (e.type === 'pass') { world.react('wild', e.sprint ? 1 : .35); if (e.sprint) hud.say(`flew past ${e.name}!`); }
  if (e.type === 'msg') hud.say(e.text); else if (e.type === 'crash') { hud.say(e.why, true, 2.2); burst(22, 3); view.shake = 1; } else if (e.type === 'puncture') { hud.say(e.wheel + ' puncture!', true); mechanics.forEach((m) => m.setTyre(opts[e.wheel])); view.shake = .5; burst(8, 2); } else if (e.type === 'rock') { view.shake = Math.max(view.shake, clamp(e.sev * .05, 0, .5)); burst(3, 1.5, PAL.stone); }
  else if (e.type === 'shoulder') view.shake = Math.max(view.shake, .18 * e.k); else if (e.type === 'splash') { const c = new THREE.Color('#a9c4cc'); for (let i = 0; i < 6 + e.v * 1.5; i++) puffs.add(me.x + rnd(.4), me.y + .1, me.z + rnd(.4), rnd(1.6) + Math.sin(me.yaw) * e.v * .3, 1.2 + Math.random() * 2, rnd(1.6) + Math.cos(me.yaw) * e.v * .3, c, .5 + Math.random() * .6, .6); } else if (e.type === 'land') { burst(Math.round(e.impact * 2), 1.8); view.shake = Math.max(view.shake, clamp(e.impact * .06, 0, .5)); if (e.air > .45) hud.say(`${e.air.toFixed(1)} s air`); } else if (e.type === 'pickup') hud.say(e.kind === 'water' ? 'fresh bottle' : 'snack in the pocket'); else if (e.type === 'lap') hud.say(`${e.lap === me.laps - 1 ? 'last lap' : 'lap ' + (e.lap + 1)} · ${fmt(e.time)}`, true); else if (e.type === 'finish') finish();
}

function sim() {
  const env = weather.env, racing = mode === 'race' || mode === 'done';
  if (mode === 'count') { const b = Math.ceil(count); count -= DT; const n = Math.ceil(count); if (n !== b && n > 0 && n <= 3) { hud.say(String(n), true, .9); sound.play('beep'); } if (count <= 0) { hud.say('go', true, 1); sound.play('go'); mode = 'race'; } return; }
  if (mode === 'pause') return;
  const use = mode === 'menu' || mode === 'done' || auto ? autopilot(me, env, mode === 'done' ? .6 : .9) : inp; if (use === inp && opts.gears === 'auto') me.autoShift(DT, inp.pedal); me.step(DT, use, env);
  const field = [me, ...rivals]; for (const r of rivals) r.step(DT, env, me.finished ? (finishT += DT / rivals.length, me.time + finishT) : me.time, mode === 'menu' ? 999 : me.laps, field);
  if (racing) for (const r of field) celebrate(r, field, me.laps, DT);
  // shoulder contact
  if (mode === 'race' && !me.finished && !me.kicked && me.laps * track.L - me.dist < 220) { me.kicked = true; hud.say('sprint for the line!', true); }
  if (racing) { for (const r of rivals) contact(me, r, DT); for (const r of rub(rivals, DT, me.time < 6)) if (mode === 'race' && Math.abs(r.dist - me.dist) < 35) hud.say(`${r.name} goes down`); }
  if (mode === 'race') { // passing someone: a sprint past brings the house down
    me.burst = me.sprinting ? 1.5 : (me.burst || 0) - DT;
    for (const r of rivals) { const g = me.dist - r.dist; r.passT = (r.passT ?? 0) - DT; if (g < -.4) r.led = true; else if (g > .6 && r.led) { r.led = false; if (me.time > 6 && r.passT <= 0 && me.state === 'ride' && r.state === 'ride' && !me.finished) { r.passT = 6; handle({ type: 'pass', name: r.name, sprint: me.burst > 0 }); } } }
  }
  if (racing) { const w = weather.tick(DT); if (w) hud.say('weather: ' + w); }
  const ev = me.events.splice(0); if (mode !== 'menu') ev.forEach(handle);
  if (!me.air && me.state === 'ride' && (me.v > 4 || me.wheelspin > .4) && Math.random() < DT * (me.wheelspin * 22 + me.v * (me.surface === 'mud' ? 3 : 1.1) + Math.abs(me.vl) * 26 + (me.braking ? 16 : 0))) { const sx = Math.sin(me.yaw), sz = Math.cos(me.yaw); puffs.add(me.x - sx * .7, me.y + .08, me.z - sz * .7, -sx * (1.2 + me.wheelspin * .7) + rnd(.6), .8 + Math.random() * 1.4 + me.wheelspin * .25, -sz * (1.2 + me.wheelspin * .7) + rnd(.6), dust(), .5 + Math.random() * .8, .6); }
}

// ---- camera: high and long-lensed, looking down on the rider
const VIEWS = [{ back: 12.5, up: 8.6, ahead: 4.2 }, { back: 17, up: 19, ahead: 5 }, { back: 7, up: 3.4, ahead: 4.5 }], BAYVIEW = { back: 6.6, up: 2.7, ahead: 0 }, OVERVIEW = { back: 4.6, up: 7.6, ahead: 1.6 }, view = { yaw: 0, shake: 0, pos: null, look: new THREE.Vector3(), c: { ...VIEWS[0] } }, want = new THREE.Vector3(), lk = new THREE.Vector3();
let pov = false; const eye = new THREE.Vector3(), eyeOff = new THREE.Vector3(), lens = (fov, near) => { if (cam.fov !== fov) { cam.fov = fov; cam.near = near; cam.updateProjectionMatrix(); } };
/** Through the rider's eyes. Falls back to an outside view for crashes and wheel changes. */
function riderView(dt, fresh) {
  model.root.updateMatrixWorld(true); model.eye(eye); eye.x -= me.x; eye.y -= me.y; eye.z -= me.z; // steady the head, not the ride
  if (fresh) eyeOff.copy(eye); else eyeOff.lerp(eye, Math.min(1, dt * 14)); cam.position.set(me.x, me.y, me.z).add(eyeOff);
  const look = fresh ? me.yaw : view.yaw + angDiff(me.yaw + me.steer * .16, view.yaw) * Math.min(1, dt * 11); view.yaw = look; view.pitch = lerp(fresh ? me.pitch * .75 : view.pitch, me.pitch * .75, Math.min(1, dt * 7)); view.roll = lerp(fresh ? 0 : view.roll, me.lean * .5, Math.min(1, dt * 8));
  view.shake *= Math.max(0, 1 - 6 * dt); const q = view.shake * .05 + me.bump * .012;
  cam.rotation.set(view.pitch - .26 + noise(clock * 22, 3) * q, look + Math.PI, view.roll + noise(clock * 19, 7) * q, 'YXZ'); cam.updateMatrixWorld(); view.pos = null; world.fade.value.set(0, 0, 1e4); // no foliage cut-outs from inside the scene
}
function camera(dt) {
  const was = pov; pov = camMode === 3 && mode !== 'menu' && mode !== 'done' && (me.state === 'ride' || me.state === 'run'); model.firstPerson(pov); lens(pov ? 70 : 36, pov ? .12 : .5);
  if (pov) return riderView(dt, !was);
  if (mode === 'menu') { const a = clock * .09; want.set(me.x + Math.sin(a) * 11, me.y + 4.6, me.z + Math.cos(a) * 11); lk.set(me.x, me.y + 1, me.z); view.pos = null; view.yaw = me.yaw; }
  else {
    const fix = me.state === 'service' && me.stateT < 5.6; for (const k in view.c) view.c[k] = lerp(view.c[k], (fix ? BAYVIEW : me.state === 'crash' && me.flip && camMode !== 1 ? OVERVIEW : VIEWS[camMode % 3])[k], Math.min(1, dt * 4)); const ahead = track.at(me.s + 5 + me.v * .7), aim = Math.atan2(ahead.x - me.x, ahead.z - me.z), dir = fix ? me.yaw + (me.flat === 'chain' ? .95 : me.flat === 'rear' ? .62 : Math.PI - .62) : me.state === 'run' ? me.yaw : me.yaw + clamp(angDiff(aim, me.yaw), -1, 1) * .35;
    view.yaw += angDiff(dir, view.yaw) * Math.min(1, dt * 2.6); const s = Math.sin(view.yaw), c = Math.cos(view.yaw), z = 1 + me.v * .014; want.set(me.x - s * view.c.back * z, me.y + view.c.up * z, me.z - c * view.c.back * z); lk.set(me.x + s * view.c.ahead, me.y + .6, me.z + c * view.c.ahead); if (fix) { const o = me.flat === 'chain' ? -.2 : me.flat === 'rear' ? -.55 : .7; lk.set(me.x + Math.sin(me.yaw) * o, me.y + .85, me.z + Math.cos(me.yaw) * o); }
  }
  if (!view.pos) { view.pos = want.clone(); view.look.copy(lk); view.tilt = 0; } view.pos.x = want.x; view.pos.z = want.z; view.pos.y = lerp(view.pos.y, want.y, Math.min(1, dt * 7)); view.look.lerp(lk, Math.min(1, dt * (me.state === 'service' || me.grace > 0 ? 5 : 14)));
  view.pos.y = Math.max(view.pos.y, track.terrain(view.pos.x, view.pos.z) + 1.5); cam.position.copy(view.pos); view.shake *= Math.max(0, 1 - 6 * dt); const q = view.shake * .35; cam.position.x += noise(clock * 24, 1) * q; cam.position.y += noise(clock * 24, 9) * q; cam.lookAt(view.look); view.tilt = lerp(view.tilt || 0, mode === 'race' && me.state === 'ride' ? me.lean * .09 * clamp(me.v / 8, 0, 1) : 0, Math.min(1, dt * 5)); cam.rotateZ(-view.tilt); cam.updateMatrixWorld();
  world.fade.value.set(me.x, me.y + .9, me.z).applyMatrix4(cam.matrixWorldInverse);
}

function frame(dt) {
  dt = Math.min(dt, .1); clock += dt; acc += dt; while (acc >= DT) { sim(); acc -= DT; }
  if (mode === 'done' && document.body.dataset.mode !== 'done' && finishT > 2.2) document.body.dataset.mode = 'done';
  const still = mode === 'pause' ? 0 : dt; model.update(me, still); camera(dt); mechanics.forEach((m) => m.update(still, me, model)); rivals.forEach((r, i) => { const m = models[i]; m.root.visible = Math.hypot(r.x - cam.position.x, r.z - cam.position.z) < 170; if (m.root.visible) m.update(r, still); });
  puffs.step(still); if (weather.update(still, cam, me) && mode !== 'menu') sound.play('thunder'); world.update(clock, mode === 'menu' ? null : me, weather.wet);
  if (mode !== 'menu') {
    const o = order(), i = o.indexOf(me), n = i ? o[i - 1] : o[1], g = Math.abs(n.dist - me.dist); race.place = i + 1; race.field = o.length; race.wet = weather.wet; race.weather = weather.target.label + (weather.wet > .35 ? ' · wet' : ''); race.gap = `${i ? n.name + ' ahead' : n.name + ' behind'} ${Math.round(g)} m`; hud.update(still, me, race, cam);
  }
  sound.update(me, weather.now, world.crowdAt(me.x, me.z), mode === 'race' || mode === 'done', model); renderer.render(scene, cam);
}
let last = performance.now(); const loop = (t) => { requestAnimationFrame(loop); const dt = (t - last) / 1000; last = t; if (!debug.hold) frame(Math.max(0, dt)); };
// handy from the console: __loam.auto(true), __loam.jump(500)
const debug = (window.__loam = { hold: false, frame, start, inp, weather, renderer, get me() { return me; }, get track() { return track; }, sound, get model() { return model; }, get rivals() { return rivals; }, get mode() { return mode; }, auto: (v) => (auto = v), jump(s) { me.s = track.wrap(s); me.dist = Math.floor(me.dist / track.L) * track.L + me.s; me.reset(); view.yaw = me.yaw; view.pos = null; }, skip(sec) { for (let i = 0; i < sec / DT; i++) sim(); frame(1 / 60); } });
menu(); garage(false); $('loading').hidden = true; requestAnimationFrame(loop);
