// The way off the hill after a landing nobody walks away from: a helicopter comes over the trees, lowers a stretcher on its winch, and the rider leaves lying down, strapped in.
import * as THREE from 'three';
import { plain } from './surface.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { clamp, lerp, smooth } from './track.js';
import { paint } from './world.js';
import { GEO } from './setup.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z),
  box = (w, h, d, x, y, z, c) => paint(new THREE.BoxGeometry(w, h, d).translate(x, y, z), c);
const merge = (parts) =>
  mergeGeometries(
    parts.map((g) => {
      const q = g.index ? g.toNonIndexed() : g;
      q.deleteAttribute('uv');
      return q;
    }),
  );
const between = (t, a, b) => smooth(clamp((t - a) / (b - a), 0, 1));
/** what happens when, in seconds after the landing; `high`: metres above the ground it hovers, `rope`: what is left out when the stretcher is up, `sling`: from hook to bed */
export const RESCUE = {
  call: 1.5,
  come: 2,
  over: 5.6,
  down: 4.9,
  hook: 7,
  laid: 7.9,
  lift: 8.4,
  up: 11.2,
  leave: 10.6,
  card: 13.4,
  gone: 18,
  high: 13,
  rope: 1.9,
  sling: 1.25,
};

export class Heli {
  /** r: who has to be fetched, model: how they are drawn */
  constructor(scene, track, r, model) {
    Object.assign(this, { t: 0, r, model, track, cues: new Set() });
    this.root = new THREE.Group();
    scene.add(this.root);
    const mat = (this.mat = plain({ gloss: 0.2 }));
    const add = (parts, to = this.root) => {
        const m = new THREE.Mesh(merge(parts), mat);
        m.castShadow = true;
        m.frustumCulled = false;
        to.add(m);
        return m;
      },
      RED = '#dc4a38',
      CREAM = '#f6f1e4',
      DARK = '#26302f';
    const ball = (r, x, y, z, sx, sy, sz, c) =>
      paint(new THREE.IcosahedronGeometry(r, 1).scale(sx, sy, sz).translate(x, y, z), c);
    add([
      ball(1, 0, 0, 0, 1, 1.02, 1.75, RED),
      ball(0.86, 0, 0.16, 0.72, 1, 0.86, 1.2, '#35525c'),
      box(1.96, 0.3, 1.5, 0, -0.18, -0.45, CREAM), // cabin, windscreen, stripe
      paint(new THREE.CylinderGeometry(0.13, 0.42, 4.2, 7).rotateX(-Math.PI / 2).translate(0, 0.3, -3.3), RED),
      box(0.1, 1.35, 0.75, 0, 0.85, -5.3, CREAM),
      box(1.5, 0.07, 0.4, 0, 0.35, -4.7, CREAM), // boom and fins
      box(0.62, 0.42, 1.4, 0, 1.05, -0.35, CREAM),
      paint(new THREE.CylinderGeometry(0.07, 0.09, 0.5, 6).translate(0, 1.45, -0.3), DARK),
      ...[-1, 1].flatMap((q) => [
        box(0.09, 0.09, 3.3, q * 0.95, -1.5, 0.1, DARK),
        box(0.07, 0.8, 0.07, q * 0.8, -1.12, 0.9, DARK),
        box(0.07, 0.8, 0.07, q * 0.8, -1.12, -0.7, DARK),
        box(0.03, 0.62, 0.2, q * 1.0, 0.1, -0.45, RED),
        box(0.03, 0.2, 0.62, q * 1.0, 0.1, -0.45, RED),
      ]), // skids and a red cross
      box(0.5, 0.12, 0.12, 0.95, 0.72, 0.1, DARK),
    ]);
    this.rotor = add(
      [0, 1, 2, 3].map((i) =>
        paint(new THREE.BoxGeometry(0.24, 0.04, 4.5).translate(0, 0, 2.3).rotateY((i * Math.PI) / 2), DARK),
      ),
    );
    this.rotor.position.set(0, 1.72, -0.3);
    this.tail = add([0, 1].map((i) => paint(new THREE.BoxGeometry(0.04, 1.5, 0.13).rotateX((i * Math.PI) / 2), DARK)));
    this.tail.position.set(0.14, 0.85, -5.3);
    this.rope = new THREE.Mesh(
      paint(new THREE.CylinderGeometry(0.018, 0.018, 1, 4).translate(0, 0.5, 0).toNonIndexed(), DARK),
      mat,
    );
    this.rope.frustumCulled = false;
    this.rope.visible = false;
    scene.add(this.rope);
    // the stretcher: a red shell with a mattress, head blocks, a rail all round and four slings up to the hook; the straps close once the rider is in
    const k = GEO.scale,
      sling = (x, z) => {
        const to = V(-x, RESCUE.sling, -z),
          L = to.length();
        return paint(
          new THREE.CylinderGeometry(0.012, 0.012, L, 4)
            .translate(0, L / 2, 0)
            .applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), to.divideScalar(L)))
            .translate(x, 0, z),
          DARK,
        );
      },
      w = 0.36 * k,
      l = 1.06 * k,
      mid = -0.09 * k;
    this.bed = new THREE.Group();
    this.bed.rotation.order = 'YXZ';
    scene.add(this.bed);
    this.bed.visible = false;
    add(
      [
        box(w * 2, 0.07, l * 2, 0, 0.0, mid, RED),
        box(w * 1.8, 0.06, l * 1.92, 0, 0.06, mid, CREAM),
        ...[-1, 1].flatMap((q) => [
          box(0.05, 0.13, l * 2, q * w, 0.06, mid, RED),
          box(0.09, 0.13, 0.2, q * 0.17 * k, 0.15, 0.68 * k, '#efb648'),
          box(0.05, 0.05, 0.34, q * w, 0.15, mid + 0.5 * k, DARK),
          box(0.05, 0.05, 0.34, q * w, 0.15, mid - 0.5 * k, DARK),
        ]),
        box(w * 2, 0.13, 0.05, 0, 0.06, mid + l, RED),
        box(w * 2, 0.13, 0.05, 0, 0.06, mid - l, RED),
        ...[-1, 1].flatMap((q) => [sling(q * w, mid + l * 0.8), sling(q * w, mid - l * 0.8)]),
        paint(new THREE.TorusGeometry(0.09, 0.028, 4, 8).translate(0, RESCUE.sling + 0.06, 0), '#efb648'),
        box(0.1, 0.12, 0.1, 0, RESCUE.sling + 0.2, 0, DARK),
      ],
      this.bed,
    );
    this.straps = add(
      [
        [0.2, 0.33],
        [-0.12, 0.3],
        [-0.42, 0.25],
        [-0.75, 0.22],
      ].flatMap(([z, h]) => [
        box(w * 1.5, 0.025, 0.08, 0, h * k, z * k, '#efb648'),
        ...[-1, 1].map((q) =>
          paint(
            new THREE.BoxGeometry(0.3 * w + 0.02, 0.025, 0.08)
              .translate(-0.15 * w, 0, 0)
              .rotateZ(-Math.atan2(h * k - 0.1, 0.25 * w))
              .scale(1, 1, 1)
              .translate(w, 0.1, 0)
              .scale(q, 1, 1)
              .translate(0, 0, z * k),
            '#efb648',
          ),
        ),
      ]),
      this.bed,
    );
    this.straps.visible = false;
    this.way = r.yaw + 2.2;
    this.at = V(0, 60, 0);
    this.vel = V(0, 0, 0);
    this.tip = V(0, 0, 0);
    this.lie = new THREE.Quaternion();
    this.root.visible = false;
    this.spot = null;
  }
  cue(name, at) {
    if (this.t < at || this.cues.has(name)) return false;
    this.cues.add(name);
    return true;
  }
  /** where the rider is right now: on the ground, or on the stretcher */
  get body() {
    const n = this.model.rag?.now;
    return n ? n.s0.clone().add(n.s1).multiplyScalar(0.5) : V(this.r.x, this.r.y + 0.3, this.r.z);
  }
  /** level ground next to the rider for the stretcher: which way it points, and the slope it lies on */
  _pad() {
    const T = this.track,
      s = this.r.s,
      b = this.spot,
      th = T.at(s).th,
      g = (x, z) => T.ground(x, z, s);
    let best = null;
    for (const yaw of [th, th + Math.PI / 2])
      for (const q of [-1, 1])
        for (const gap of [0.75, 1.1]) {
          const x = b.x + Math.cos(yaw) * gap * q,
            z = b.z - Math.sin(yaw) * gap * q,
            f = [Math.sin(yaw), Math.cos(yaw)],
            at = (i, j) => g(x + f[0] * i + f[1] * j, z + f[1] * i - f[0] * j),
            y = g(x, z),
            pts = [at(1.1, 0), at(-1.1, 0), at(0, 0.4), at(0, -0.4)],
            pitch = clamp((pts[0] - pts[1]) / 2.2, -0.7, 0.7),
            roll = clamp((pts[2] - pts[3]) / 0.8, -0.5, 0.5);
          const wild =
            Math.abs(pts[0] + pts[1] - 2 * y) +
            Math.abs(pts[2] + pts[3] - 2 * y) +
            Math.abs(y - g(b.x, b.z)) +
            Math.abs(roll) +
            gap * 0.2 +
            [-1, 0, 1].reduce((n, i) => n + (T.treeHit?.(x + f[0] * i, z + f[1] * i, 0.4) ? 3 : 0), 0);
          if (!best || wild < best.wild)
            best = {
              x,
              z,
              y: Math.max(y, (pts[0] + pts[1]) / 2) + (T.over(s) != null ? 0.55 : 0.14),
              yaw,
              pitch: Math.atan(pitch),
              roll: Math.atan(roll),
              wild,
            };
        }
    return best;
  }
  update(dt) {
    if (!dt || this.done) return;
    const t = (this.t += dt),
      H = RESCUE,
      T = this.track,
      was = this.at.clone();
    if (t < H.come) return;
    if (!this.spot) this.spot = this.body;
    else if (t < H.hook) this.spot.lerp(this.body, Math.min(1, dt * 3));
    const { x, z } = this.spot,
      s = this.r.s;
    this.base ??= Math.max(T.ground(x, z, s), this.spot.y - 0.4);
    // in along one line, out along another, nose down when it hurries
    const k = 1 - between(t, H.come, H.over),
      go = Math.max(0, t - H.leave),
      far = go * go * 1.7,
      out = this.way + 1.1,
      sway = 1 - k;
    this.at.set(
      x + Math.sin(this.way) * 75 * k + Math.sin(out) * far + Math.sin(t * 0.9) * 0.35 * sway,
      this.base + H.high + 16 * k + go * go * 0.85 + Math.sin(t * 1.3) * 0.2,
      z + Math.cos(this.way) * 75 * k + Math.cos(out) * far + Math.cos(t * 0.7) * 0.35 * sway,
    );
    const v = this.at.clone().sub(was).divideScalar(dt);
    if (!this.root.visible) v.set(0, 0, 0);
    this.vel.lerp(v, Math.min(1, dt * 3));
    const pace = Math.hypot(this.vel.x, this.vel.z),
      face = lerp(this.way + Math.PI, out, between(t, H.up - 1.4, H.leave + 1.6));
    this.root.visible = true;
    this.root.position.copy(this.at);
    this.root.rotation.set(
      clamp(pace * 0.014, 0, 0.32) -
        0.25 * between(t, H.over - 1.6, H.over - 0.8) * (1 - between(t, H.over - 0.6, H.over + 0.3)),
      face,
      Math.sin(t * 1.1) * 0.03,
      'YXZ',
    );
    this.rotor.rotation.y = t * 31;
    this.tail.rotation.x = t * 47;
    // the winch
    const top = this.root.localToWorld(V(1.1, 0.6, 0.1)),
      pad = t > H.down ? (this.pad ||= this._pad()) : null;
    this.rope.visible = this.bed.visible = !!pad;
    this.straps.visible = t > H.laid - 0.1;
    if (pad) {
      const n = this.model.rag,
        low = pad.y + H.sling,
        y =
          t < H.lift
            ? lerp(top.y - 0.6, low, between(t, H.down, H.hook))
            : lerp(low, top.y - H.rope, between(t, H.lift, H.up)),
        over = t < H.lift ? between(t, H.down, H.hook - 0.3) : 1 - between(t, H.lift, H.up),
        off = 1 - between(t, H.hook - 0.35, H.hook) + between(t, H.lift, H.lift + 0.5); // `off`: how far it is from lying on the ground
      this.tip.set(lerp(top.x, pad.x, over), y, lerp(top.z, pad.z, over));
      const swing = off * (1 - over * 0.4);
      this.lie.setFromEuler(
        new THREE.Euler(
          -pad.pitch * (1 - off) + Math.sin(t * 1.6) * 0.035 * swing - clamp(pace * 0.008, 0, 0.2) * off,
          pad.yaw + (t > H.lift ? (t - H.lift) * 0.12 : 0),
          pad.roll * (1 - off) + Math.sin(t * 1.25) * 0.04 * swing,
          'YXZ',
        ),
      );
      this.bed.quaternion.copy(this.lie);
      this.bed.position.copy(this.tip).add(V(0, -H.sling, 0).applyQuaternion(this.lie));
      if (n && t > H.hook)
        n.lay(
          this.bed.position.clone().add(V(0, 0.07, 0).applyQuaternion(this.lie)),
          this.lie,
          between(t, H.hook, H.laid),
          Math.max(0, t - H.lift - 0.8),
        ); // strapped in, and waving to say they are all right
      const line = top.clone().sub(this.tip),
        L = line.length();
      this.rope.position.copy(this.tip);
      this.rope.scale.y = L;
      this.rope.quaternion.setFromUnitVectors(V(0, 1, 0), line.divideScalar(L));
    }
    if (t > H.gone) {
      this.done = true;
      this.root.visible = this.rope.visible = this.bed.visible = false;
      if (this.model.rag) this.model.root.visible = false;
    }
  }
  /** how loud it is from there, 0 to 1 */
  loud(x, y, z) {
    return this.root.visible ? clamp(1.15 - Math.hypot(this.at.x - x, this.at.y - y, this.at.z - z) / 95, 0, 1) : 0;
  }
  dispose() {
    for (const o of [this.root, this.rope, this.bed]) {
      o.removeFromParent();
      o.traverse((m) => m.geometry?.dispose());
    }
    this.mat.dispose();
  }
}
