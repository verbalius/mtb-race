// A loose body: eight weights joined by sticks and strings, thrown with the speed of the crash and left to the ground.
import * as THREE from 'three';
import { clamp, lerp } from './track.js';

const H = 1 / 120,
  V = (x, y, z) => new THREE.Vector3(x, y, z),
  NAMES = ['hip', 's0', 's1', 'head', 'h0', 'h1', 'f0', 'f1'],
  FAT = { hip: 0.15, s0: 0.1, s1: 0.1, head: 0.14, h0: 0.05, h1: 0.05, f0: 0.07, f1: 0.07 };
// [a, b, shortest, longest] in rider units: bones where both are the same, otherwise how far a joint can fold or stretch
const LINKS = [
  ['s0', 's1', 0.33, 0.33],
  ['hip', 's0', 0.5, 0.5],
  ['hip', 's1', 0.5, 0.5],
  ['head', 's0', 0.3, 0.335],
  ['head', 's1', 0.3, 0.335],
  ['head', 'hip', 0.66, 0.78],
  ['s0', 'h0', 0.24, 0.6],
  ['s1', 'h1', 0.24, 0.6],
  ['hip', 'f0', 0.46, 0.9],
  ['hip', 'f1', 0.46, 0.9],
  ['f0', 'f1', 0.16, 1.3],
  ['f0', 's0', 0.55, 1.4],
  ['f1', 's1', 0.55, 1.4],
  ['h0', 'head', 0.16, 1],
  ['h1', 'head', 0.16, 1],
  ['h0', 'h1', 0.1, 1.4],
];

// Muscles. A falling rider is not a rag: they tense up, tuck in and brace. [a, b, length they pull towards, how strongly]
const MUSCLES = [
  ['head', 'hip', 0.76, 1],
  ['hip', 'f0', 0.7, 0.7],
  ['hip', 'f1', 0.74, 0.7],
  ['s0', 'h0', 0.44, 0.6],
  ['s1', 'h1', 0.44, 0.6],
  ['f0', 'f1', 0.34, 0.5],
  ['h0', 'h1', 0.5, 0.35],
  ['f0', 's0', 1.02, 0.6],
  ['f1', 's1', 1.05, 0.6],
  ['f0', 's1', 1.06, 0.5],
  ['f1', 's0', 1.09, 0.5],
];
/** pull: share of the way there per step at full tension. stiff: share of the swinging between two joints that is stopped per step. Tension fades to `rest` once they have stopped fighting it. */
export const TONE = { pull: 0.035, stiff: 0.09, rest: 0.4, fade: 1.1 };

/** where each joint lies when strapped down on their back, in rider units: x across, y up off the bed, z towards the head */
export const LAID = {
  hip: [0, 0.16, -0.1],
  s0: [-0.165, 0.16, 0.37],
  s1: [0.165, 0.16, 0.37],
  head: [0, 0.19, 0.66],
  h0: [-0.27, 0.15, -0.06],
  h1: [0.27, 0.15, -0.06],
  f0: [-0.1, 0.13, -0.9],
  f1: [0.1, 0.13, -0.9],
};

export class Ragdoll {
  /** fig: the rider as last drawn, r: whoever is falling. clipped: shoes locked to the pedals, as in cross-country and downhill. A slow topple ends on the ground still clipped in, a fast one twists the feet out one after the other, and going over the bars rips them out */
  constructor(fig, r, scale, clipped = false) {
    const { p, body } = fig,
      at = (v) => body.localToWorld(v.clone()),
      sh = (q) => V(p.chest.x + q * 0.165, p.chest.y - 0.035, p.chest.z);
    this.k = scale;
    this.left = 0;
    this.b = V(0, 0, 0);
    this.now = {
      hip: at(p.hip),
      s0: at(sh(1)),
      s1: at(sh(-1)),
      head: at(p.head),
      h0: at(p.h0),
      h1: at(p.h1),
      f0: at(p.f0),
      f1: at(p.f1),
    };
    this.was = {};
    const f = V(Math.sin(r.yaw), 0, Math.cos(r.yaw)),
      l = V(f.z, 0, -f.x),
      side = r.fallSide || 1,
      base = f
        .clone()
        .multiplyScalar(r.flip ? clamp(r.v, 3, 9) * 1.1 + 3 : clamp(r.v, 1.2, 11) * 0.95)
        .addScaledVector(l, clamp(r.vl || 0, -3, 3)),
      slow = clipped && !r.flip ? clamp(1 - (r.v - 2.5) / 4, 0, 1) : 0,
      spin = l
        .clone()
        .multiplyScalar(r.flip ? 4.2 : 1.3)
        .addScaledVector(f, r.flip ? 0.4 * side : -3.4 * side);
    base.addScaledVector(l, side * (r.thrown || 0) * (0.7 + 0.16 * clamp(r.v, 0, 10))); // thrown off to the side they were tipping to
    base.y = r.flip ? 2.3 : 1 - 0.85 * slow;
    spin.multiplyScalar(1 - 0.35 * slow);
    this.tug = V(0, 0, 0);
    this.popped = 0;
    const first = side > 0 ? 1 : 0,
      out = r.flip ? [0.1, 0.17] : [0.28 + 0.85 * slow, 0.5 + 0.8 * slow];
    this.clips = clipped ? [0, 1].map((i) => ({ on: true, until: out[i === first ? 0 : 1] })) : null; // the upper foot gets free first, the one under the bike last
    for (const n of NAMES) {
      const arm = this.now[n].clone().sub(this.now.hip),
        v = base
          .clone()
          .add(spin.clone().cross(arm))
          .add(V(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5));
      this.was[n] = this.now[n].clone().addScaledVector(v, -H);
    }
  }
  /** onto the stretcher: `k` runs from 0, where they fell, to 1, strapped down on the bed at `at` turned by `turn`; `wave`: a time once one arm is up */
  lay(at, turn, k, wave = 0) {
    this.from ||= Object.fromEntries(NAMES.map((n) => [n, this.now[n].clone()]));
    for (const n of NAMES) {
      const v = V(...LAID[n]);
      if (wave && n === 'h0') v.lerp(V(-0.3 + Math.sin(wave * 6) * 0.1, 0.62, 0.42), Math.min(1, wave));
      v.multiplyScalar(this.k).applyQuaternion(turn).add(at);
      this.now[n].copy(this.from[n]).lerp(v, k);
      this.now[n].y += Math.sin(k * Math.PI) * 0.22;
      this.was[n].copy(this.now[n]);
    }
  }
  step(dt, r, grips, pedals) {
    if (this.from) return; // the stretcher has them now
    this.left = Math.min(this.left + dt, H * 12);
    const T = r.t,
      a = V(0, 0, 0);
    this.tug.set(0, 0, 0);
    for (; this.left >= H; this.left -= H) {
      for (const n of NAMES) {
        const p = this.now[n],
          w = this.was[n];
        a.copy(p).sub(w).multiplyScalar(0.9985);
        w.copy(p);
        p.add(a);
        p.y -= 9.81 * H * H;
      }
      const tense = lerp(TONE.rest, 1, Math.exp(-(this.age || 0) * TONE.fade)),
        b = this.b;
      for (const [n, m, len, k] of MUSCLES) {
        const p = this.now[n],
          q = this.now[m];
        a.copy(q).sub(p);
        const d = a.length() || 1e-4;
        a.multiplyScalar((((d - len * this.k) / d) * TONE.pull * k * tense) / 2);
        p.add(a);
        q.sub(a);
        // joints resist being swung about: take out part of the difference in speed between the two ends
        b.copy(q).sub(this.was[m]).sub(p).add(this.was[n]);
        b.multiplyScalar((TONE.stiff * k * tense) / 2);
        this.was[n].sub(b);
        this.was[m].add(b);
      }
      for (let i = 0; i < 6; i++)
        for (const [n, m, lo, hi] of LINKS) {
          const p = this.now[n],
            q = this.now[m];
          a.copy(q).sub(p);
          const d = a.length() || 1e-4,
            want = clamp(d, lo * this.k, hi * this.k);
          if (want !== d) {
            a.multiplyScalar((d - want) / d / 2);
            p.add(a);
            q.sub(a);
          }
        }
      // the hands don't give up the bars until they are torn off them
      this.age = (this.age || 0) + H;
      if (grips && this.age < 1.1)
        for (const [i, n] of [
          [0, 'h0'],
          [1, 'h1'],
        ]) {
          if (this.torn?.[i]) continue;
          a.copy(grips[i]).sub(this.now[n]);
          const far = a.length();
          if (far > (0.42 - 0.24 * this.age) * this.k || this.age > 0.55 + i * 0.3) (this.torn ||= [])[i] = true;
          else this.now[n].addScaledVector(a, 0.35);
        }
      if (pedals && this.clips)
        for (const [i, n] of [
          [0, 'f0'],
          [1, 'f1'],
        ]) {
          const c = this.clips[i];
          if (!c.on) continue;
          a.copy(pedals[i]).sub(this.now[n]);
          const far = a.length();
          if (this.age > c.until || far > 0.3 * this.k) {
            c.on = false;
            this.popped++;
            continue;
          }
          this.now[n].addScaledVector(a, 0.55);
          this.was[n].addScaledVector(a, 0.3);
          this.tug.addScaledVector(a, -1);
        }
      for (const n of NAMES) {
        const p = this.now[n],
          w = this.was[n],
          tree = T.treeHit?.(p.x, p.z, 0.15);
        if (tree) {
          const x = p.x - tree.x,
            z = p.z - tree.z,
            d = Math.hypot(x, z) || 1,
            out = (tree.rad ?? 0.15) + 0.02,
            into = -((p.x - w.x) * x + (p.z - w.z) * z) / d / H;
          this.struck = Math.max(this.struck || 0, into * (n === 'head' || n === 'chest' || n === 'hip' ? 1 : 0.5)); // a hand on the bark hurts less than ribs
          p.x = tree.x + (x / d) * out;
          p.z = tree.z + (z / d) * out;
          w.x = p.x;
          w.z = p.z;
        }
        const y = T.ground(p.x, p.z, r.s) + FAT[n] * this.k;
        if (p.y < y) {
          const fall = p.y - w.y;
          p.y = y;
          w.y = y + Math.min(0, fall) * 0.22;
          const grip = n === 'hip' || n === 's0' || n === 's1' ? 0.06 : 0.035;
          w.x += (p.x - w.x) * grip;
          w.z += (p.z - w.z) * grip;
        } // a small bounce, then it drags along the dirt
      }
    }
  }
  /** writes the body's place and its joints, so the usual rider can be drawn in this shape */
  pose(fig, root) {
    const { now, k } = this,
      mid = now.s0.clone().add(now.s1).multiplyScalar(0.5),
      y = mid.clone().sub(now.hip).normalize(),
      x = now.s0.clone().sub(now.s1);
    x.addScaledVector(y, -x.dot(y)).normalize();
    const z = x.clone().cross(y);
    this.turn = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
    this.hip = now.hip.clone();
    setBody(fig.body, root, this.turn, this.hip, 1, k);
    const local = (v) => fig.body.worldToLocal(v.clone()),
      put = (n, v) => {
        fig.p[n].copy(v);
        fig.q[n].copy(v);
      };
    fig.body.updateWorldMatrix(true, false);
    put('hip', V(0, 1, 0));
    const c = local(mid);
    c.x = 0;
    c.y += 0.035;
    put('chest', c);
    for (const n of ['head', 'h0', 'h1', 'f0', 'f1']) put(n, local(now[n]));
  }
}
/** stands the body so that a hip `high` up its own axis is at `hip` in the world, turned by `turn` */
export function setBody(body, root, turn, hip, high, k) {
  const at = V(0, -high * k, 0)
      .applyQuaternion(turn)
      .add(hip),
    q = root.getWorldQuaternion(new THREE.Quaternion()).invert();
  body.quaternion.copy(q.multiply(turn));
  body.position.copy(root.worldToLocal(at));
  body.updateWorldMatrix(false, false);
}

/** The bike once nobody is holding it: a stiff, spinning body that cartwheels, bounces off its tyres, bars, pedals and saddle, and ends up lying on its side.
 *  shape: { front, rear, bars, saddle, crank } in the bike's own measurements, wheel: tyre radius. It never strays far from where the rider's simulation says the bike is. */
export class LooseBike {
  constructor(bike, r, scale, shape, wheel) {
    const { front, rear, bars, saddle, crank } = shape,
      k = scale;
    this.k = k;
    this.R = wheel * k;
    this.left = 0;
    this.knock = 0;
    this.age = 0;
    this.still = 0;
    this.mass = V(0, 0.52, 0); // where its weight is
    this.points = [
      ['front', front],
      ['rear', rear],
      ['', V(0.38, bars.y, bars.z)],
      ['', V(-0.38, bars.y, bars.z)],
      ['', saddle],
      ['', V(0.19, crank.y, crank.z)],
      ['', V(-0.19, crank.y, crank.z)],
    ].map(([tyre, v]) => ({ tyre, v: v.clone().sub(this.mass).multiplyScalar(k), at: V(0, 0, 0) }));
    this.ease = V(1 / (0.2 * k * k), 1 / (0.17 * k * k), 1 / (0.08 * k * k)); // how easily it turns about each of its own axes: rolling over is easiest
    bike.updateWorldMatrix(true, false);
    this.turn = bike.getWorldQuaternion(new THREE.Quaternion());
    this.pos = bike.localToWorld(this.mass.clone());
    const f = V(Math.sin(r.yaw), 0, Math.cos(r.yaw)),
      l = V(f.z, 0, -f.x),
      side = (this.fall = r.fallSide || 1),
      v = clamp(r.v, 0.8, 11),
      hard = clamp(v / 8, 0.3, 1);
    this.vel = f
      .clone()
      .multiplyScalar(v * (r.flip ? 0.65 : 0.9))
      .addScaledVector(l, clamp(r.vl || 0, -3, 3));
    this.vel.y = r.flip ? 1.4 + 1.4 * hard : 0.4 * hard;
    this.spin = r.flip
      ? l
          .clone()
          .multiplyScalar(3.4 + 3.6 * hard)
          .addScaledVector(f, -1.2 * side)
      : f
          .clone()
          .multiplyScalar(-(1.6 + 1.8 * hard) * side)
          .addScaledVector(l, 0.8 * hard);
    this.spin.y += (Math.random() - 0.5 - 0.5 * side) * 2.6 * hard;
    this.roll = [r.v / wheel, r.v / wheel];
  }
  /** what a push does to the spin */
  _twist(v) {
    const q = this.turn;
    return v.applyQuaternion(q.clone().invert()).multiply(this.ease).applyQuaternion(q);
  }
  step(dt, r) {
    this.left = Math.min(this.left + dt, H * 12);
    this.age += dt;
    this.knock = 0;
    const T = r.t,
      side = V(0, 0, 0),
      up = V(0, 0, 0),
      along = V(0, 0, 0),
      arm = V(0, 0, 0),
      v = V(0, 0, 0),
      push = V(0, 0, 0),
      dq = new THREE.Quaternion();
    for (; this.left >= H; this.left -= H) {
      if (this.still > 0.25) {
        this.left = 0;
        break;
      } // at rest
      const tired = clamp((this.age - 0.5) / 0.5, 0, 1);
      side.set(1, 0, 0).applyQuaternion(this.turn);
      along.set(0, 0, 1).applyQuaternion(this.turn);
      this.vel.y -= 9.81 * H;
      const tx = r.x - this.pos.x,
        tz = r.z - this.pos.z,
        far = Math.hypot(tx, tz);
      if (far > 0.8) {
        const out = -(this.vel.x * tx + this.vel.z * tz) / far,
          q = ((Math.max(0, out) * 6 + (far - 0.8) * 5) * H) / far;
        this.vel.x += tx * q;
        this.vel.z += tz * q;
      } // kept near where the rider will look for it
      if (far > 2.3) {
        this.pos.x += tx * (1 - 2.3 / far);
        this.pos.z += tz * (1 - 2.3 / far);
      } // and never out of reach
      if (Math.abs(side.y) < 0.8) {
        const high = up.set(0, 1, 0).applyQuaternion(this.turn).y,
          to = Math.abs(side.y) > 0.1 ? Math.sign(side.y) : -this.fall;
        this.spin.addScaledVector(along, to * (high < 0 ? -1 : 1) * (2 + (high < 0.2 ? 90 : 34) * tired) * H);
      } // nothing stands up by itself, on its wheels or on its bars: over it goes
      const flat = Math.min(1, Math.abs(side.y)),
        e = 0.3,
        gx = (T.ground(this.pos.x + e, this.pos.z, r.s) - T.ground(this.pos.x - e, this.pos.z, r.s)) / (2 * e),
        gz = (T.ground(this.pos.x, this.pos.z + e, r.s) - T.ground(this.pos.x, this.pos.z - e, r.s)) / (2 * e),
        n = V(-clamp(gx, -0.8, 0.8), 1, -clamp(gz, -0.8, 0.8)).normalize();
      let deep = 0,
        down = false;
      for (const o of this.points) {
        arm.copy(o.v).applyQuaternion(this.turn);
        o.at.copy(this.pos).add(arm);
        const tall = o.tyre ? this.R * Math.sqrt(1 - flat * flat) + 0.06 * flat : 0.03,
          gap = (o.at.y - tall - T.ground(o.at.x, o.at.z, r.s)) * n.y;
        let dir = gap < 0 ? n : null,
          bounce = o.tyre ? 0.38 : 0.15; // a wheel standing up holds its axle high, one lying down hardly at all
        const tree = T.treeHit?.(o.at.x, o.at.z, o.tyre ? 0.28 : 0.08);
        if (tree) dir = V(o.at.x - tree.x, 0, o.at.z - tree.z).normalize();
        if (!dir) continue;
        if (!tree) {
          down = true;
          deep = Math.max(deep, -gap);
          arm.y -= tall;
        }
        v.copy(this.spin).cross(arm).add(this.vel);
        const vn = v.dot(dir);
        if (vn >= 0) continue;
        if (vn < -1.2) this.knock = Math.max(this.knock, -vn);
        if (vn > -0.5) bounce = 0;
        const give = (d) => 1 + this._twist(arm.clone().cross(d)).cross(arm).dot(d),
          hit = (-(1 + bounce) * vn) / give(dir),
          kick = (d, j) => {
            push.copy(d).multiplyScalar(j);
            this.vel.add(push);
            this.spin.add(this._twist(arm.clone().cross(push)));
          };
        kick(dir, hit);
        if (tree) continue;
        v.copy(this.spin).cross(arm).add(this.vel);
        v.addScaledVector(dir, -v.dot(dir));
        if (o.tyre && flat < 0.7) {
          const on = v.dot(along),
            i = o.tyre === 'front' ? 0 : 1;
          this.roll[i] += (on / this.R - this.roll[i]) * 0.15;
          v.addScaledVector(along, -on * (0.95 - 0.7 * tired));
        } // an upright tyre rolls; bars, pedals and saddle dig in
        const slide = v.length();
        if (slide > 1e-3) {
          v.divideScalar(slide);
          kick(v.clone(), -Math.min(slide / give(v), hit * (0.75 + 0.5 * tired) + 0.004));
        }
      }
      if (down) {
        this.pos.y += Math.min(deep * 0.25, 0.03);
        const spent = clamp((this.age - 1.1) / 0.5, 0, 1) * flat;
        this.vel.multiplyScalar(1 - (0.6 + 3 * tired + 14 * spent) * H);
        this.spin.multiplyScalar(1 - (1 + 5 * tired + 8 * spent) * H);
      }
      if (this.spin.length() > 11) this.spin.setLength(11);
      this.pos.addScaledVector(this.vel, H);
      const w = this.spin.length();
      if (w > 1e-5) this.turn.premultiply(dq.setFromAxisAngle(push.copy(this.spin).divideScalar(w), w * H)).normalize();
      this.still = down && this.age > 0.8 && this.vel.length() < 0.25 && w < 0.5 ? this.still + H : 0;
    }
    for (const i of [0, 1]) this.roll[i] *= Math.exp(-(this.still ? 2.5 : 0.7) * dt); // wheels go on spinning in the air
  }
  /** puts the drawn bike where the loose one is; `back` 1 is where the picked-up bike belongs (its place and turn as already set) */
  pose(bike, root, back = 0) {
    const turn = root.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(this.turn),
      at = root.worldToLocal(this.pos.clone().sub(this.mass.clone().multiplyScalar(this.k).applyQuaternion(this.turn)));
    bike.quaternion.copy(turn.slerp(bike.quaternion.clone(), back));
    bike.position.copy(at.lerp(bike.position.clone(), back));
  }
}
