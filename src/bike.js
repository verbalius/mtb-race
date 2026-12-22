import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { clamp, lerp, noise, smooth } from './track.js';
import { paint } from './world.js';
import { TIMES } from './physics.js';
import { DEFAULT, makeSetup } from './setup.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z), UP = V(0, 1, 0), tmp = V(0, 0, 0);
const unit = new THREE.BoxGeometry(1, 1, 1), mats = new Map();
const mat = (c) => { if (!mats.has(c)) mats.set(c, new THREE.MeshLambertMaterial({ color: c, flatShading: true })); return mats.get(c); };
const place = (m, a, b) => { tmp.copy(b).sub(a); const l = tmp.length() || .001; m.position.copy(a).addScaledVector(tmp, .5); m.quaternion.setFromUnitVectors(UP, tmp.divideScalar(l)); m.scale.y = l; };
const tube = (a, b, w, c) => { const m = new THREE.Mesh(unit); m.scale.set(w, 1, w); place(m, a, b); m.updateMatrix(); return paint(unit.clone().applyMatrix4(m.matrix), c); };
/** two-bone IK: returns the joint between a and c */
const joint = (a, c, l1, l2, pole, out) => { const d = clamp(tmp.copy(c).sub(a).length(), .05, l1 + l2 - .005), x = (d * d + l1 * l1 - l2 * l2) / (2 * d), h = Math.sqrt(Math.max(0, l1 * l1 - x * x)); tmp.normalize(); const dot = pole.dot(tmp); out.copy(pole).addScaledVector(tmp, -dot).normalize().multiplyScalar(h).addScaledVector(tmp, x).add(a); return out; };

export const JOB = { arrive: 1.15, off: 1.9, away: 2.6, fitted: 3.5, done: 5.7 }; // wheel-change timeline, seconds
const R = .37, REAR = V(0, R, -.56), FRONT = V(0, R, .64), BB = V(0, .34, -.08), HEAD = V(0, .88, .4), SEAT = V(0, .9, -.27), BAR = V(0, 1.0, .42);
const POSES = { seated: { hip: V(0, 1.03, -.24), chest: V(0, 1.42, .14), head: V(0, 1.62, .3) }, stand: { hip: V(0, 1.16, -.04), chest: V(0, 1.53, .3), head: V(0, 1.74, .42) }, attack: { hip: V(0, 1.1, -.42), chest: V(0, 1.33, .06), head: V(0, 1.5, .26) }, foot: { hip: V(0, .95, 0), chest: V(0, 1.45, .1), head: V(0, 1.68, .14) } };
const vm = new THREE.MeshLambertMaterial({ flatShading: true, vertexColors: true }), dark = '#2b3134';

export function makeWheel(tyre = 'semi') {
  const w = { slick: .034, semi: .044, knobby: .05 }[tyre], g = [paint(new THREE.TorusGeometry(R - w * .8, w, 5, tyre === 'slick' ? 20 : 14).rotateY(Math.PI / 2), tyre === 'slick' ? '#3d4548' : dark)];
  if (tyre === 'slick') g.push(paint(new THREE.TorusGeometry(R - .075, .02, 4, 20).rotateY(Math.PI / 2), '#c99a62')); // tan sidewall
  if (tyre === 'knobby') for (let i = 0; i < 20; i++) for (const x of i % 2 ? [0] : [-.036, .036]) g.push(paint(new THREE.BoxGeometry(.034, .034, .05).translate(x, R - .004, 0).rotateX((i / 20) * Math.PI * 2), '#1b2022'));
  for (let i = 0; i < 4; i++) g.push(paint(new THREE.BoxGeometry(.012, (R - .05) * 2, .014).rotateX((i * Math.PI) / 4), '#c9ced0'));
  g.push(paint(new THREE.CylinderGeometry(.045, .045, .1, 6).rotateZ(Math.PI / 2), '#8e9698'));
  const m = new THREE.Mesh(mergeGeometries(g), vm); m.castShadow = true; return m;
}

/** A jointed person. Set the targets in `q`, ease() towards them, then draw(). */
export class Figure {
  constructor(parent, { jersey, helmet, short = '#273338', shoe = '#f6f1e4', cap = false }) {
    this.body = new THREE.Group(); this.body.rotation.order = 'YXZ'; parent.add(this.body);
    const skin = '#e0a47e', limb = (w, c, d = w) => { const m = new THREE.Mesh(unit, mat(c)); m.scale.set(w, 1, d); m.castShadow = true; this.body.add(m); return m; };
    this.torso = limb(.32, jersey, .21); this.hips = limb(.27, short, .22); this.neck = limb(.1, skin);
    this.arm = [1, -1].map(() => [limb(.095, jersey), limb(.075, skin)]); this.leg = [1, -1].map(() => [limb(.135, short), limb(.095, cap ? short : skin)]);
    this.shoe = [1, -1].map(() => { const m = new THREE.Mesh(new THREE.BoxGeometry(.09, .08, .24), mat(shoe)); this.body.add(m); return m; });
    this.head = new THREE.Group(); const add = (g, c) => { const m = new THREE.Mesh(g, mat(c)); m.castShadow = true; this.head.add(m); };
    add(new THREE.IcosahedronGeometry(.115, 0), skin);
    if (cap) { add(new THREE.CylinderGeometry(.1, .125, .09, 8).translate(0, .09, -.01), helmet); add(new THREE.BoxGeometry(.16, .025, .13).translate(0, .06, .15), helmet); }
    else { add(new THREE.IcosahedronGeometry(.165, 1).scale(.92, .78, 1.2).translate(0, .06, -.02), helmet); add(new THREE.BoxGeometry(.2, .05, .06).translate(0, 0, .11), short); }
    this.body.add(this.head); this.j = V(0, 0, 0);
    this.p = { hip: V(0, 1, 0), chest: V(0, 1.4, .1), head: V(0, 1.6, .2), h0: BAR.clone(), h1: BAR.clone(), f0: V(.1, .05, 0), f1: V(-.1, .05, 0) };
    this.q = Object.fromEntries(Object.keys(this.p).map((k) => [k, this.p[k].clone()]));
  }
  ease(dt) { const e = Math.min(1, dt * 11), fast = Math.min(1, dt * 45); for (const n in this.p) this.p[n].lerp(this.q[n], n.length === 2 ? fast : e); }
  draw(nod = 0) {
    const { p } = this;
    place(this.torso, p.hip, p.chest); place(this.neck, p.chest, p.head); place(this.hips, V(0, p.hip.y - .08, p.hip.z - .03), V(0, p.hip.y + .1, p.hip.z + .04)); this.head.position.copy(p.head); this.head.rotation.x = nod;
    [1, -1].forEach((sd, i) => {
      const sh = V(p.chest.x + sd * .17, p.chest.y - .03, p.chest.z), hd = p['h' + i].clone(), hp = V(sd * .1, p.hip.y, p.hip.z), ft = p['f' + i];
      const reach = hd.distanceTo(sh); if (reach > .63) hd.sub(sh).multiplyScalar(.63 / reach).add(sh); // arms don't stretch
      joint(sh, hd, .32, .32, V(sd * .8, -.6, -.35), this.j); place(this.arm[i][0], sh, this.j); place(this.arm[i][1], this.j, hd);
      const an = V(ft.x, ft.y + .07, ft.z - .04); joint(hp, an, .46, .46, V(sd * .12, .2, 1), this.j); place(this.leg[i][0], hp, this.j); place(this.leg[i][1], this.j, an); this.shoe[i].position.set(ft.x, ft.y + .01, ft.z + .03);
    });
  }
}

// Full suspension: the main frame is sprung; the swingarm and fork lowers follow the ground.
const PIVOT = V(0, .43, -.12), ROCKER = V(0, .28, -.05), SHOCK = V(0, .7, .2), AXIS = V(0, .45, -.22).normalize(), TRAVEL = .15, BASE = .64 + .56;
// links drawn between the frame and the moving rear end: [point on frame, point on swingarm, colour]
const LINKS = { flex: [], horst: [[V(0, .57, -.17), ROCKER, '#c9ced0']], vpp: [[V(0, .59, -.14), ROCKER, '#efb648'], [V(0, .33, -.02), V(0, -.03, -.03), '#efb648']] };
class Spring { // one end's suspension, in metres of compression
  constructor(max = TRAVEL) { this.max = max; this.c = Math.min(.03, max); this.v = 0; }
  step(dt, target) { this.v += ((target - this.c) * 420 - this.v * 19) * dt; this.c += this.v * dt; if (this.c < 0 || this.c > this.max) { this.c = clamp(this.c, 0, this.max); if (this.c === this.max && this.v > .5) this.bottom = true; this.v *= -.15; } }
}

export class BikeModel {
  constructor(scene, { frame = '#dc4a38', jersey = '#efb648', helmet = '#f6f1e4', setup = DEFAULT } = {}) {
    const hard = setup.bike === 'hardtail', long = setup.bike === 'trail', T = hard ? .85 : long ? 1.25 : 1; this.hard = hard;
    this.root = new THREE.Group(); this.root.scale.setScalar(1.18); this.bike = new THREE.Group(); this.sprung = new THREE.Group(); this.root.add(this.bike); this.bike.add(this.sprung); scene.add(this.root); this.root.rotation.order = this.bike.rotation.order = 'YXZ';
    const mesh = (parts, parent) => { const m = new THREE.Mesh(mergeGeometries(parts), vm); m.castShadow = true; parent.add(m); return m; }, L = (v) => v.clone().sub(HEAD);
    // main triangle, with the shock hung under the top tube
    mesh([tube(BB, V(0, .8, .42), .075 * T, frame), tube(BB, V(0, .72, -.235), .055 * T, frame), tube(V(0, .74, -.22), HEAD, .05 * T, frame), tube(V(0, .78, .43), V(0, .92, .385), .085, frame), tube(V(0, .7, -.235), V(0, .92, -.275), .035, dark), paint(new THREE.BoxGeometry(.13, .05, .27).translate(0, .93, -.28), dark), ...(hard ? [] : [tube(SHOCK, V(0, .81, .2), .04, frame)])], this.sprung);
    // rear: chainstays, seatstays and rocker link turn together on the main pivot
    this.swing = new THREE.Group(); this.swing.position.copy(PIVOT); this.sprung.add(this.swing); const ax = REAR.clone().sub(PIVOT), side = (v, x) => V(x, v.y, v.z);
    if (hard) mesh([-.055, .055].flatMap((x) => [tube(V(x, BB.y - PIVOT.y, .04), side(ax, x), .03, frame), tube(side(ax, x), V(x * .6, .3, -.105), .024, frame)]), this.swing);
    else {
      const kind = this.kind = setup.susp in LINKS ? setup.susp : 'horst', disc = (p, r, c = '#c9ced0', w = .19) => paint(new THREE.CylinderGeometry(r, r, w, 8).rotateZ(Math.PI / 2).translate(0, p.y, p.z), c), O = V(0, 0, 0), knee = ax.clone().multiplyScalar(.8), parts = [disc(O, .042)];
      for (const x of [-.07, .07]) {
        if (kind === 'flex') parts.push(tube(V(x, 0, 0), side(ax, x), .038, frame), tube(side(ax, x), side(ROCKER, x), .018, frame)); // one piece, thin stays that bend, no pivot at the back
        else if (kind === 'horst') parts.push(tube(V(x, 0, 0), side(knee, x), .036, frame), tube(side(knee, x), side(ax, x), .046, dark), tube(side(ax, x), side(ROCKER, x), .032, frame)); // pivot just ahead of the axle
        else parts.push(tube(V(x, -.03, -.03), side(ax, x), .042, frame), tube(side(ax, x), side(ROCKER, x), .036, frame), tube(V(x, -.03, -.03), side(ROCKER, x), .045, frame)); // rigid rear triangle floating on two links
      }
      if (kind === 'horst') parts.push(disc(knee, .034, '#efb648', .2)); mesh(parts, this.swing);
      this.links = LINKS[kind].map(([from, to, c]) => { const m = new THREE.Mesh(unit, mat(c)); m.scale.set(.21, 1, .05); m.castShadow = true; this.sprung.add(m); return { m, from, to }; });
    }
    this.rear = makeWheel(setup.rear); this.rearHub = new THREE.Group(); this.rearHub.position.copy(ax); this.rearHub.add(this.rear); this.swing.add(this.rearHub);
    this.can = new THREE.Mesh(unit, mat(dark)); this.can.scale.set(.085, 1, .085); this.can.castShadow = true; this.shaft = new THREE.Mesh(unit, mat('#efb648')); this.shaft.scale.set(.042, 1, .042); if (long) { this.can.scale.set(.1, 1, .1); this.shaft.material = mat('#dc4a38'); this.shaft.scale.set(.085, 1, .085); } this.can.visible = this.shaft.visible = !hard; this.sprung.add(this.can, this.shaft);
    // fork: gold stanchions stay with the frame, the lowers and wheel slide up them
    this.fork = new THREE.Group(); this.fork.position.copy(HEAD); this.sprung.add(this.fork); this.lowers = new THREE.Group(); this.fork.add(this.lowers);
    mesh([...[-.075, .075].map((x) => tube(L(V(x, .8, .43)), L(V(x, .5, .577)), .036, '#efb648')), tube(L(V(-.1, .8, .43)), L(V(.1, .8, .43)), .07, dark), tube(L(V(0, .8, .43)), L(BAR), .045, dark), tube(L(V(-.38, 1.01, .38)), L(V(.38, 1.01, .38)), .035, dark)], this.fork);
    mesh([...[-.075, .075].flatMap((x) => [tube(L(V(x, .61, .523)), L(V(x, R, .64)), .056, '#e8e3d5'), tube(L(V(x, .6, .53)), L(V(x, .78, .56)), .03, '#e8e3d5')]), tube(L(V(-.09, .78, .56)), L(V(.09, .78, .56)), .04, '#e8e3d5')], this.lowers);
    this.hub = new THREE.Group(); this.hub.position.copy(L(FRONT)); this.front = makeWheel(setup.front); this.hub.add(this.front); this.lowers.add(this.hub);
    this.chain = [0, 1].map(() => { const m = new THREE.Mesh(unit, mat('#aeb6b8')); m.scale.set(.022, 1, .03); m.castShadow = true; this.sprung.add(m); return m; }); // top and bottom run, on the right
    this.crank = mesh([paint(new THREE.CylinderGeometry(.09, .09, .02, 9).rotateZ(Math.PI / 2).translate(-.06, 0, 0), '#8e9698'), tube(V(.08, 0, 0), V(.08, .17, 0), .03, dark), tube(V(-.08, 0, 0), V(-.08, -.17, 0), .03, dark), paint(new THREE.BoxGeometry(.1, .025, .09).translate(.14, .17, 0), dark), paint(new THREE.BoxGeometry(.1, .025, .09).translate(-.14, -.17, 0), dark)], this.sprung); this.crank.position.copy(BB);
    this.fig = new Figure(this.root, { jersey, helmet });
    this.held = { drink: new THREE.Mesh(new THREE.CylinderGeometry(.045, .045, .2, 6), mat('#4fb6d8')), eat: new THREE.Mesh(new THREE.BoxGeometry(.05, .15, .04), mat('#f0a92e')) }; Object.values(this.held).forEach((m) => this.fig.body.add(m));
    this.roll = 0; this.crouch = 0; this.spin = 0; this.sf = new Spring(long ? .19 : hard ? .12 : TRAVEL); this.sr = new Spring(hard ? 0 : long ? .19 : TRAVEL); this.lastBump = 0; this.late = []; this.hits = []; this.work = 0; this.bob = makeSetup(setup).bob;
  }

  _suspension(r, dt) {
    const on = r.state === 'ride', hit = Math.max(0, r.bump - this.lastBump); this.lastBump = r.bump; this.hits.length = 0;
    if (on && hit > .02) { this.sf.v += hit * 5.5; this.hits.push({ end: 'front', v: hit * 5.5 }); this.late.push({ t: Math.min(.3, 1.4 / Math.max(r.v, 3)), hit }); } // front wheel first, rear a wheelbase later
    this.late = this.late.filter((h) => { if ((h.t -= dt) > 0) return true; this.sr.v += h.hit * 5.5; this.hits.push({ end: 'rear', v: h.hit * 5.5 }); return false; });
    const load = !on ? .004 : r.air ? 0 : .032 + Math.abs(r.lean) * .045, bob = on && r.pedalling ? Math.sin(r.crank * 2) * (r.sprinting ? .016 : .005) * this.bob : 0, chatter = on && !r.air ? ({ rock: .05, grass: .035, mud: .012 }[r.surface] || .006) * Math.min(1, r.v / 6) : 0, nf = noise(r.s * 1.9, 3) * chatter, nr = noise(r.s * 1.9 - 2.2, 3) * chatter, brake = on && r.braking && !r.air;
    for (let t = dt; t > 1e-5; t -= 1 / 120) { const h = Math.min(t, 1 / 120); this.sf.step(h, load + bob * .5 + nf + (brake ? .045 : 0)); this.sr.step(h, load + bob + nr - (brake ? .015 : 0)); }
    this.work = on ? Math.abs(this.sf.v) + (this.hard ? 0 : Math.abs(this.sr.v)) : 0; for (const q of [this.sf, this.sr]) { if (q.bottom && on) this.hits.push({ end: 'bottom', v: 2 }); q.bottom = false; }
    const F = this.sf.c, B = this.sr.c, axle = this.rearHub.position.clone(); this.sag = (B * .64 + F * .56) / BASE;
    this.sprung.position.y = -this.sag; this.sprung.rotation.x = (F - B) / BASE; this.swing.rotation.x = Math.asin(clamp(B / .44, -.5, .5)); this.lowers.position.copy(AXIS).multiplyScalar(F / AXIS.y);
    const end = ROCKER.clone().applyAxisAngle(V(1, 0, 0), this.swing.rotation.x).add(PIVOT), mid = SHOCK.clone().lerp(end, .19 / SHOCK.distanceTo(end)); place(this.can, SHOCK, mid); place(this.shaft, mid, end);
    axle.applyAxisAngle(V(1, 0, 0), this.swing.rotation.x).add(PIVOT); axle.x = -.098; this.chain.forEach((m, i) => place(m, V(-.098, BB.y + (i ? -.085 : .085), BB.z), V(-.098, axle.y + (i ? -.05 : .05), axle.z)));
    for (const { m, from, to } of this.links || []) { place(m, from, V(0, 0, 0).copy(to).applyAxisAngle(V(1, 0, 0), this.swing.rotation.x).add(PIVOT)); m.scale.y += .05; }
  }

  update(r, dt) {
    const { root, bike } = this, { body, p, q } = this.fig, st = r.state, k = st === 'crash' ? clamp(r.stateT / TIMES.crash, 0, 1) : 0, on = st === 'ride';
    root.position.set(r.x, r.y + r.bump * .06 * Math.abs(Math.sin(performance.now() * .03)), r.z); root.rotation.set(-r.pitch - r.bump * .04, r.yaw + (r.whipA || 0) * .5, on ? -r.lean : 0); // plus the whip
    this._suspension(r, dt);
    // wheel change: a stand lifts the front while the mechanic swaps the wheel (see mechanic.js)
    const job = st === 'service' ? r.stateT : -1, lift = job < 0 ? 0 : smooth((job - 1.2) / .4) * (1 - smooth((job - 5.3) / .4)) * .2, snapped = r.flat === 'chain', flat = !snapped && (st === 'run' || (job >= 0 && job < JOB.off)); for (const m of this.chain) m.visible = !(snapped && (st === 'run' || (job >= 0 && job < JOB.fitted)));
    const back = r.flat !== 'front', out = !snapped && job >= JOB.off && job < JOB.fitted; this.jobHub = back ? this.rearHub : this.hub;
    for (const [h, y, mine] of [[this.hub, FRONT.y - HEAD.y, !back], [this.rearHub, REAR.y - PIVOT.y, back]]) { const f = flat && mine; h.visible = !(out && mine); h.scale.set(f ? 1.35 : 1, f ? .86 : 1, 1); h.position.y = y - (f ? .05 : 0); }
    if (job > JOB.fitted) this.spin += dt * 13 * smooth((job - JOB.fitted - .5) / .3) * (1 - smooth((job - 4.9) / .5));
    this.roll += r.v * dt / R; this.rear.rotation.x = this.roll + (back ? this.spin : 0); this.front.rotation.x = this.roll + (back ? 0 : this.spin); this.tail = (this.tail || 0) + (r.wheelspin || 0) * dt / R; this.rear.rotation.x += this.tail;
    // bars turn as far as the corner needs: a lot at walking pace, a touch at speed, and into the slide when the tail steps out
    const bars = !on ? 0 : clamp((r.v > .8 ? Math.atan(1.4 * (r.w || 0) / r.v) : r.steer * .5) * 1.15 + (r.sliding === 'rear' ? Math.atan(r.vl / Math.max(r.v, 2)) * 1.2 : 0), -.65, .65); this.fork.rotation.y = lerp(this.fork.rotation.y, bars, Math.min(1, dt * 14));
    // at speed the bike is pushed down into the turn while the rider stays more upright over it
    this.dip = lerp(this.dip || 0, on && !r.air ? r.lean * .32 * smooth((r.v - 3.5) / 4) : 0, Math.min(1, dt * 9));
    // --- where the bike and body are, relative to each other
    const fall = st === 'crash' ? smooth(k / .1) * (1 - smooth((k - .66) / .2)) : 0, sway = r.sprinting && on ? Math.sin(r.crank) * .13 : 0, whip = on ? r.whipA || 0 : 0, shove = on ? r.shove || 0 : 0, tip = sway - this.dip + whip * .75 + shove * .12;
    bike.rotation.set(back ? lift : -lift, whip * .45, fall * -1.38 * r.fallSide + tip + (st === 'run' ? .1 : 0)); bike.position.set(st === 'run' ? -.3 : 0, lift * (back ? .64 : .56), 0);
    body.rotation.set(fall * 1.45, 0, fall * -.3 * r.fallSide + shove * .24); body.position.set(fall * .75 * r.fallSide + (st === 'run' ? .33 : st === 'service' ? .55 : 0), fall * .16 - (on ? this.sag : 0), fall * .75 + (st !== 'service' ? 0 : back ? .3 : -.16));
    if (st === 'crash' && r.flip) { // over the bars: the bike somersaults, the rider flies on ahead of it
      const u = clamp(r.stateT / .75, 0, 1), a = smooth(u) * Math.PI * 2, arc = Math.sin(u * Math.PI), lie = smooth((u - .6) / .4), out = smooth(r.stateT / .6) * (1 - smooth((k - .66) / .2)), up = 1 - smooth((k - .66) / .2);
      bike.rotation.set(a, 0, lie * up * -1.38 * r.fallSide); bike.position.set(0, .62 * (1 - Math.cos(a)) + arc * .2, -Math.sin(a) * .3);
      body.rotation.set((u < 1 ? smooth(u / .55) : 1) * 1.5 * up, 0, 0); body.position.set(.2 * out * r.fallSide, arc * .75 + out * .36, out * 1.9);
    }
    // --- pose
    const rough = r.bump > .2 || r.air || r.braking, pose = !on ? POSES.foot : r.sprinting ? POSES.stand : (rough || (!r.pedalling && r.v > 5) || r.pitch < -.13) ? POSES.attack : POSES.seated;
    q.hip.copy(pose.hip); q.chest.copy(pose.chest); q.head.copy(pose.head); this.crouch = lerp(this.crouch, clamp(r.bump * .35, 0, .25), .3); q.hip.y -= this.crouch * .5; q.chest.y -= this.crouch; q.head.y -= this.crouch;
    const s = Math.sin(this.fork.rotation.y) * .38, drop = on && !r.pedalling && Math.abs(r.lean) > .3 && r.v > 4; // coasting through a turn: outside foot down
    this.foot = drop ? (this.foot ?? r.crank) + Math.atan2(Math.sin((r.lean > 0 ? 0 : Math.PI) - (this.foot ?? r.crank)), Math.cos((r.lean > 0 ? 0 : Math.PI) - (this.foot ?? r.crank))) * Math.min(1, dt * 9) : r.crank; const c = this.foot; this.crank.rotation.x = c + (snapped && job >= 0 ? this.spin * .5 : 0); q.chest.x = this.dip * -.25; q.head.x = this.dip * -.35;
    if (on || (st === 'crash' && k > .9)) {
      const grip = (tip - whip * .75) * -.9; q.h0.set(.34 + grip, 1.03, .38 - s); q.h1.set(-.34 + grip, 1.03, .38 + s); q.f0.set(.14, BB.y + Math.cos(c) * .17 + .03, BB.z + Math.sin(c) * .17); q.f1.set(-.14, BB.y - Math.cos(c) * .17 + .03, BB.z - Math.sin(c) * .17);
      if (whip) { for (const v of [q.h0, q.h1, q.f0, q.f1]) v.applyEuler(bike.rotation); } // hands and feet follow the bike through a whip
      if (r.action) { const a = smooth(r.actionT / .25) * (1 - smooth((r.actionT - TIMES[r.action] + .25) / .25)); q.h1.lerp(tmp.copy(q.head).add(V(-.07, -.05, .2)), a); }
      // won with time in hand: sit up, hands off the bars, arms wide
      this.joy = lerp(this.joy || 0, r.joy > 0 ? 1 : 0, Math.min(1, dt * 7)); const j = this.joy > .01 ? smooth(this.joy) : 0;
      if (j) { const pump = Math.sin(r.joy * 7) * .05; q.hip.lerp(tmp.set(0, 1.03, -.24), j); q.chest.lerp(tmp.set(0, 1.5, -.13), j); q.head.lerp(tmp.set(0, 1.76, -.08), j); q.h0.lerp(tmp.set(.76, 1.74 + pump, -.02), j); q.h1.lerp(tmp.set(-.76, 1.74 + pump, -.02), j); }
    } else if (st === 'run') {
      const a = Math.min(1, r.v / 3); q.hip.y += Math.abs(Math.sin(c)) * .06 * a; q.chest.z += .12 * a; q.head.z += .14 * a; q.h0.set(.25, 1.1 + Math.cos(c) * .1 * a, .25 + Math.sin(c) * .25 * a); q.h1.set(-.28, 1.02, .36);
      [[q.f0, c, .1], [q.f1, c + Math.PI, -.1]].forEach(([f, t, x]) => f.set(x, .05 + Math.max(0, Math.cos(t)) * .28 * a, Math.sin(t) * .38 * a));
    } else if (st === 'service') { // one hand on the bar, catching breath
      const w = Math.abs(Math.sin(r.stateT * 2.6)) * .03; q.chest.y -= w; q.head.y -= w; q.h0.set(.27, 1.02, .16); q.h1.set(-.2, 1.04 + lift * (back ? .1 : .4), back ? .08 : .5); q.f0.set(.13, .05, -.06); q.f1.set(-.1, .05, 0);
    } else { q.h0.set(.42, 1.75, .3); q.h1.set(-.4, 1.6, .42); q.f0.set(.18, .05, -.1); q.f1.set(-.16, .1, .12); if (k > .5) { q.h0.set(.3, .95, .2); q.h1.set(-.3, .95, .2); q.f0.set(.1, .05, .1); } }
    this.fig.ease(dt); this.fig.draw(-root.rotation.x * .6 + (r.action === 'drink' ? -.25 : 0));
    for (const n in this.held) { this.held[n].visible = r.action === n; this.held[n].position.copy(p.h1); this.held[n].rotation.x = n === 'drink' ? -1 : 0; }
  }
  /** hide whatever would block the rider's own view */
  firstPerson(on) { const f = this.fig; f.head.visible = f.neck.visible = f.torso.visible = f.hips.visible = !on; f.arm.forEach((a) => (a[0].visible = !on)); f.leg.forEach((l) => (l[0].visible = !on)); }
  eye(out) { return this.fig.body.localToWorld(out.copy(this.fig.p.head).add(tmp.set(0, -.08, -.5))); /* set back so the bars are in frame */ }
  dispose() { this.root.removeFromParent(); }
}
