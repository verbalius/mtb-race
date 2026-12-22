// The tech-zone mechanic: waits by the wheel rack, runs over with a spare, swaps the front wheel, takes the old one back.
import * as THREE from 'three';
import { plain } from './surface.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { angDiff, clamp, lerp, smooth } from './track.js';
import { Figure, makeWheel, JOB } from './bike.js';
import { paint } from './world.js';
import { BAY } from './physics.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z), S = 1.18;
const box = (w, h, d, x, y, z, c) => paint(new THREE.BoxGeometry(w, h, d).translate(x, y, z), c);

export class Mechanic {
  constructor(scene, track, zone) {
    this.t = track; this.zone = zone; const s = zone.s0 + BAY + 1.5, W = track.width(s), at = (d, ds = 0) => { const p = track.at(s + ds, zone.side * d); return V(p.x, track.ground(p.x, p.z, s + ds), p.z); };
    this.home = at(W + 1.9); this.homeYaw = track.at(s).th - zone.side * Math.PI / 2;
    this.root = new THREE.Group(); this.root.scale.setScalar(S); scene.add(this.root); this.fig = new Figure(this.root, { jersey: '#3c7f8c', helmet: '#dc4a38', short: '#39464d', shoe: '#2b3134', cap: true, who: Math.random() * 9 });
    // wheel rack and toolbox behind him
    const rack = new THREE.Group(); rack.position.copy(at(W + 3.1)); rack.rotation.y = this.homeYaw; rack.scale.setScalar(S); scene.add(rack);
    const vm = plain({ gloss: .2 }), bars = new THREE.Mesh(mergeGeometries([box(.07, 1, .07, -.9, .5, 0, '#f6f1e4'), box(.07, 1, .07, .9, .5, 0, '#f6f1e4'), box(1.9, .06, .06, 0, .95, 0, '#f6f1e4'), box(.6, .28, .32, 1.45, .14, .2, '#dc4a38'), box(.3, .05, .06, 1.45, .32, .2, '#2b3134')]), vm); bars.castShadow = true; rack.add(bars);
    for (let i = 0; i < 5; i++) { const w = makeWheel(); w.position.set(-.62 + i * .31, .5, 0); w.rotation.y = .25; rack.add(w); }
    this.stand = new THREE.Mesh(mergeGeometries([box(.09, .42, .09, 0, .21, 0, '#efb648'), box(.46, .05, .1, 0, .03, 0, '#efb648'), box(.1, .05, .46, 0, .03, 0, '#efb648')]), vm); this.stand.castShadow = true; this.stand.scale.setScalar(S); scene.add(this.stand);
    this.fresh = makeWheel(); this.old = makeWheel(); for (const w of [this.fresh, this.old]) { w.scale.setScalar(S); scene.add(w); } this.old.scale.set(S * 1.35, S * .95, S);
    this.pos = this.home.clone(); this.yaw = this.homeYaw; this.walk = 0; this.clock = 0; this.reset();
  }
  reset() { this.pos.copy(this.home); this.yaw = this.homeYaw; this.carryOld = false; this.speed = 0; this.fresh.visible = this.old.visible = this.stand.visible = false; }
  setTyre(kind) { const g = makeWheel(kind).geometry; this.fresh.geometry = this.old.geometry = g; }
  /** a point in the figure's own space, as a world position */
  local(x, y, z) { return this.root.localToWorld(V(x, y, z)); }
  hold(wheel, x, y, z) { wheel.position.copy(this.local(x, y, z)); wheel.rotation.set(0, this.yaw, 0); }
  _go(target, dt, speed) {
    const dx = target.x - this.pos.x, dz = target.z - this.pos.z, d = Math.hypot(dx, dz), m = Math.min(d, speed * dt); this.speed = d > .05 ? speed : 0;
    if (d > .001) { this.pos.x += dx / d * m; this.pos.z += dz / d * m; } if (d > .15) this.yaw += angDiff(Math.atan2(dx, dz), this.yaw) * Math.min(1, dt * 12); return d;
  }

  update(dt, r, bike) {
    const { fig, root, fresh, old } = this, q = fig.q, near = Math.abs(this.t.delta(r.s, this.zone.s0 + BAY)); this.clock += dt;
    const job = r.state === 'service' && near < 40 ? r.stateT : -1; root.visible = Math.hypot(r.x - this.home.x, r.z - this.home.z) < 190;
    let kneel = 0, axle = null; const chain = r.flat === 'chain';
    if (job >= 0) {
      bike.root.updateMatrixWorld(true); axle = chain ? bike.root.localToWorld(V(-.1, .5, -.3)) : bike.jobHub.getWorldPosition(V(0, 0, 0)); const spot = bike.root.localToWorld(V(chain ? -.66 : .62, 0, chain ? -.3 : r.flat === 'rear' ? -.98 : 1.02));
      if (chain && bike.root.worldToLocal(this.pos.clone()).x > -.35) spot.copy(bike.root.localToWorld(V(-.8, 0, 1.5))); // the drivetrain is on the far side: go round the front wheel
      const left = Math.max(.05, JOB.arrive - job), leaving = job > JOB.done;
      if (!leaving) { this._go(spot, dt, job < JOB.arrive ? Math.max(3.5, Math.hypot(spot.x - this.pos.x, spot.z - this.pos.z) / left) : 3.5); if (!this.speed || job > JOB.arrive) this.yaw += angDiff(Math.atan2(axle.x - this.pos.x, axle.z - this.pos.z), this.yaw) * Math.min(1, dt * 10); }
      kneel = smooth((job - JOB.arrive + .1) / .35) * (1 - smooth((job - 5.35) / .35)); this.carryOld = !chain && job > JOB.off;
    } else if (this.carryOld || this.pos.distanceTo(this.home) > .3) { if (this._go(this.home, dt, 3) < .2) { this.carryOld = false; this.speed = 0; } }
    else { this.speed = 0; this.yaw += angDiff(this.homeYaw, this.yaw) * Math.min(1, dt * 5); }

    this.pos.y = this.t.ground(this.pos.x, this.pos.z, this.t.nearest(this.pos.x, this.pos.z).s); root.position.copy(this.pos); root.rotation.y = this.yaw; root.updateMatrixWorld(true);
    // --- body
    const a = clamp(this.speed / 3, 0, 1), c = (this.walk += this.speed * dt * 1.9), sw = Math.sin(c), breathe = Math.sin(this.clock * 2) * .008;
    q.hip.set(0, lerp(.95 + Math.abs(sw) * .05 * a, .5, kneel), lerp(0, -.12, kneel)); q.chest.set(0, lerp(1.45 + breathe, .96, kneel), lerp(.03 + .1 * a, .16, kneel)); q.head.set(0, lerp(1.68 + breathe, 1.13, kneel), lerp(.05 + .12 * a, .27, kneel));
    q.f0.set(.11, .05 + Math.max(0, Math.cos(c)) * .25 * a, lerp(sw * .36 * a, .3, kneel)); q.f1.set(-.11, .05 + Math.max(0, -Math.cos(c)) * .25 * a, lerp(-sw * .36 * a, -.42, kneel));
    q.h0.set(.26, .85, .08 + sw * -.2 * a); q.h1.set(-.26, .85, .08 + sw * .2 * a);
    // --- wheels, and the hands that move them
    const inBody = (w) => fig.body.worldToLocal(w.clone()), grip = (w, sd) => { const b = inBody(w); b.x += sd * .1; b.y += .1; return b; };
    this.stand.visible = job > 1.2 && job < 5.6; if (this.stand.visible) { this.stand.position.copy(bike.root.localToWorld(V(0, 0, -.05))); this.stand.rotation.y = r.yaw; }
    fresh.visible = !chain && job >= 0 && job < JOB.fitted; old.visible = this.carryOld && (job < 0 || job >= JOB.off);
    if (job >= 0) {
      const m = r.flat === 'rear' ? -1 : 1, ready = V(lerp(-.42, -.42 * m, kneel), lerp(.72, .37, kneel), .22 + (m < 0 ? .3 * Math.sin(kneel * Math.PI) : 0)), rest = this.local(.5 * m, .06, .1); // spare on one side, flat wheel laid down on the other, away from the rider
      const wq = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, r.yaw, 0)), flatQ = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, r.yaw, Math.PI / 2, 'YXZ'));
      this.hold(fresh, ready.x, ready.y, ready.z);
      if (job < JOB.arrive) q.h1.set(-.36, .92, .22);
      else if (chain && job < 4.6) { const t = inBody(axle), k = smooth((job - JOB.arrive) / (JOB.fitted - JOB.arrive)) * .5 - .25, w = Math.sin(job * 13) * .03; q.h0.copy(t).add(V(.1 + k, .05 + w, 0)); q.h1.copy(t).add(V(-.1 + k, -.03 - w, 0)); } // threads the new chain through, end to end
      else if (job < JOB.off) { const t = inBody(axle), k = Math.sin(job * 26) * .05; q.h0.copy(t).add(V(.08, k, 0)); q.h1.copy(t).add(V(-.08, -k, 0)); }
      else if (job < JOB.away) { const k = smooth((job - JOB.off) / (JOB.away - JOB.off)); old.position.copy(axle).lerp(rest, k); old.position.y += Math.sin(k * Math.PI) * .25; old.quaternion.copy(wq).slerp(flatQ, k); q.h0.copy(grip(old.position, 1)); q.h1.copy(grip(old.position, -1)); }
      else if (job < JOB.fitted) { const k = smooth((job - JOB.away - .15) / (JOB.fitted - JOB.away - .2)), from = fresh.position.clone(), fq = fresh.quaternion.clone(); fresh.position.copy(from).lerp(axle, k); fresh.position.y -= Math.sin(k * Math.PI) * .06; fresh.quaternion.copy(fq).slerp(wq, k); q.h0.copy(grip(fresh.position, 1)); q.h1.copy(grip(fresh.position, -1)); }
      else if (job < 4.6) { const t = inBody(axle), k = job * 15; q.h1.copy(t).add(V(-.08 + Math.cos(k) * .06, Math.sin(k) * .06, 0)); q.h0.copy(t).add(V(.12, .22, 0)); } // tighten the axle
      else if (job < 5.3) { const t = inBody(axle); q.h0.copy(t).add(V(.1, .34 + Math.sin(job * 14) * .08, -.05)); q.h1.set(-.22, .55, .3); } // spin it to check
      else q.h0.set(.3, 1.95, .2); // off you go
      if (chain) { if (job >= JOB.done) q.h1.set(-.26, .85, .1); } else if (job >= JOB.away && job < JOB.done) { old.position.copy(rest); old.quaternion.copy(flatQ); } else if (job >= JOB.done) { this.hold(old, -.42, .74, .15); q.h1.set(-.36, .95, .15); }
    } else if (old.visible) { this.hold(old, -.42, .74, .15); q.h1.set(-.36, .95, .15); }
    else if (r.state === 'run' && near < 60) { q.h0.set(.38 + Math.sin(this.clock * 9) * .14, 1.98, .15); q.head.y += .01; } // waves a runner in
    else { q.h0.set(.2, 1.02, .16); q.h1.set(-.2, 1.02, .16); }
    fig.ease(dt || 0); fig.draw(kneel * .45);
  }
}
