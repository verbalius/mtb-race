// A loose body: eight weights joined by sticks and strings, thrown with the speed of the crash and left to the ground.
import * as THREE from 'three';
import { clamp } from './track.js';

const H = 1 / 120, V = (x, y, z) => new THREE.Vector3(x, y, z), NAMES = ['hip', 's0', 's1', 'head', 'h0', 'h1', 'f0', 'f1'], FAT = { hip: .15, s0: .1, s1: .1, head: .14, h0: .05, h1: .05, f0: .07, f1: .07 };
// [a, b, shortest, longest] in rider units: bones where both are the same, otherwise how far a joint can fold or stretch
const LINKS = [['s0', 's1', .33, .33], ['hip', 's0', .5, .5], ['hip', 's1', .5, .5], ['head', 's0', .29, .34], ['head', 's1', .29, .34], ['head', 'hip', .6, .78], ['s0', 'h0', .2, .6], ['s1', 'h1', .2, .6], ['hip', 'f0', .42, .9], ['hip', 'f1', .42, .9], ['f0', 'f1', .16, 1.3], ['f0', 's0', .55, 1.4], ['f1', 's1', .55, 1.4], ['h0', 'head', .16, 1], ['h1', 'head', .16, 1], ['h0', 'h1', .1, 1.4]];

export class Ragdoll {
  /** fig: the rider as last drawn, r: whoever is falling */
  constructor(fig, r, scale) {
    const { p, body } = fig, at = (v) => body.localToWorld(v.clone()), sh = (q) => V(p.chest.x + q * .165, p.chest.y - .035, p.chest.z); this.k = scale; this.left = 0;
    this.now = { hip: at(p.hip), s0: at(sh(1)), s1: at(sh(-1)), head: at(p.head), h0: at(p.h0), h1: at(p.h1), f0: at(p.f0), f1: at(p.f1) }; this.was = {};
    const f = V(Math.sin(r.yaw), 0, Math.cos(r.yaw)), l = V(f.z, 0, -f.x), side = r.fallSide || 1, base = f.clone().multiplyScalar(r.flip ? clamp(r.v, 3, 9) * 1.1 + 3 : clamp(r.v, 1.2, 11) * .95).addScaledVector(l, clamp(r.vl || 0, -3, 3)), spin = l.clone().multiplyScalar(r.flip ? 4.2 : 1.3).addScaledVector(f, r.flip ? .4 * side : -3.4 * side); base.y = r.flip ? 2.3 : 1;
    for (const n of NAMES) { const arm = this.now[n].clone().sub(this.now.hip), v = base.clone().add(spin.clone().cross(arm)).add(V(Math.random() - .5, Math.random() - .5, Math.random() - .5)); this.was[n] = this.now[n].clone().addScaledVector(v, -H); }
  }
  step(dt, r) {
    this.left = Math.min(this.left + dt, H * 12); const T = r.t, a = V(0, 0, 0);
    for (; this.left >= H; this.left -= H) {
      for (const n of NAMES) { const p = this.now[n], w = this.was[n]; a.copy(p).sub(w).multiplyScalar(.9985); w.copy(p); p.add(a); p.y -= 9.81 * H * H; }
      for (let i = 0; i < 6; i++) for (const [n, m, lo, hi] of LINKS) { const p = this.now[n], q = this.now[m]; a.copy(q).sub(p); const d = a.length() || 1e-4, want = clamp(d, lo * this.k, hi * this.k); if (want !== d) { a.multiplyScalar((d - want) / d / 2); p.add(a); q.sub(a); } }
      for (const n of NAMES) {
        const p = this.now[n], w = this.was[n], tree = T.treeHit?.(p.x, p.z, .15); if (tree) { const x = p.x - tree.x, z = p.z - tree.z, d = Math.hypot(x, z) || 1, out = (tree.rad ?? .15) + .02; p.x = tree.x + x / d * out; p.z = tree.z + z / d * out; w.x = p.x; w.z = p.z; }
        const y = T.ground(p.x, p.z, r.s) + FAT[n] * this.k; if (p.y < y) { const fall = p.y - w.y; p.y = y; w.y = y + Math.min(0, fall) * .22; const grip = n === 'hip' || n === 's0' || n === 's1' ? .06 : .035; w.x += (p.x - w.x) * grip; w.z += (p.z - w.z) * grip; } // a small bounce, then it drags along the dirt
      }
    }
  }
  /** writes the body's place and its joints, so the usual rider can be drawn in this shape */
  pose(fig, root) {
    const { now, k } = this, mid = now.s0.clone().add(now.s1).multiplyScalar(.5), y = mid.clone().sub(now.hip).normalize(), x = now.s0.clone().sub(now.s1); x.addScaledVector(y, -x.dot(y)).normalize(); const z = x.clone().cross(y);
    this.turn = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z)); this.hip = now.hip.clone(); setBody(fig.body, root, this.turn, this.hip, 1, k);
    const local = (v) => fig.body.worldToLocal(v.clone()), put = (n, v) => { fig.p[n].copy(v); fig.q[n].copy(v); }; fig.body.updateWorldMatrix(true, false);
    put('hip', V(0, 1, 0)); const c = local(mid); c.x = 0; c.y += .035; put('chest', c); for (const n of ['head', 'h0', 'h1', 'f0', 'f1']) put(n, local(now[n]));
  }
}
/** stands the body so that a hip `high` up its own axis is at `hip` in the world, turned by `turn` */
export function setBody(body, root, turn, hip, high, k) {
  const at = V(0, -high * k, 0).applyQuaternion(turn).add(hip), q = root.getWorldQuaternion(new THREE.Quaternion()).invert(); body.quaternion.copy(q.multiply(turn)); body.position.copy(root.worldToLocal(at)); body.updateWorldMatrix(false, false);
}
