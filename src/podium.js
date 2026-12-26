// The prize giving: the top three hop onto their steps, the winner is handed the trophy, and then the champagne goes everywhere.
import * as THREE from 'three';
import { plain } from './surface.js';
import { Swarm } from './swarm.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { clamp, lerp, smooth } from './track.js';
import { BANNER } from './courses.js';
import { Figure, whoIs } from './bike.js';
import { paint, label, ADS } from './world.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z),
  S = 1.18,
  UP = V(0, 1, 0);
const box = (w, h, d, x, y, z, c) => paint(new THREE.BoxGeometry(w, h, d).translate(x, y, z), c);
const merge = (parts) =>
  mergeGeometries(
    parts.map((g) => {
      const q = g.index ? g.toNonIndexed() : g;
      q.deleteAttribute('uv');
      return q;
    }),
  );
const STEP = [
  { x: 0, h: 1.05, c: '#efb648' },
  { x: -1.62, h: 0.72, c: '#c3cbd0' },
  { x: 1.62, h: 0.5, c: '#c98a55' },
]; // seen from the front: second on the left, third on the right
// what happens when, in seconds
const ROOM = { w: 5.6, h: 4.6 }; // metres that have to be in the picture: three steps and raised arms
export const SHOW = {
  lift: 4.2,
  hop: [1.6, 0.95, 0.3],
  enter: 1.3,
  give: 3,
  taken: 3.5,
  lower: 5,
  set: 5.45,
  bottles: 5.75,
  shake: 6.1,
  pop: 7,
  dry: 10.6,
  card: 11,
};
const between = (t, a, b) => smooth(clamp((t - a) / (b - a), 0, 1)),
  PAST = 4; // metres past the finish arch

/** where hands go on a bike held overhead: this high on it, and this far ahead of its middle */
const LIFT = { y: 0.52, z: 0.04 };

/** where hands go on the cup, for a figure of size 1: the sides of its base, and its two handles this far out and up */
const CUP = { base: 0.135, ear: 0.225, high: 0.445 };

export class Podium {
  /** top: the first three, each { name, color, helmet, skin } */
  constructor(scene, track, top, title, bike) {
    const SPOT = (this.spot = track.home + PAST);
    this.t = bike ? -SHOW.lift : 0;
    this.track = track;
    const p = track.at(SPOT),
      y = track.surf(SPOT, 0);
    this.star = { x: p.x, y, z: p.z, s: SPOT, yaw: p.th };
    this.root = new THREE.Group();
    this.root.position.set(p.x, y, p.z);
    this.root.rotation.y = p.th;
    scene.add(this.root);
    this.root.updateMatrixWorld(true);
    const vm = plain({ gloss: 0.2 }),
      add = (parts, to = this.root) => {
        const m = new THREE.Mesh(merge(parts), vm);
        m.castShadow = m.receiveShadow = true;
        to.add(m);
        return m;
      };
    const board = (tex, w, h, x, y, z) => {
      const m = new THREE.Mesh(
        new THREE.PlaneGeometry(w, h),
        new THREE.MeshBasicMaterial({ map: tex, color: '#dcdcdc' }),
      );
      m.position.set(x, y, z);
      this.root.add(m);
    };
    STEP.forEach((s, i) => {
      add([
        box(1.58, s.h + 0.8, 1.4, s.x, (s.h - 0.8) / 2, 0, '#f6f1e4'),
        box(1.6, 0.07, 1.44, s.x, s.h - 0.02, 0, s.c),
      ]);
      board(
        label(String(i + 1), { w: 256, h: 128, size: 118, bg: '#f6f1e4', fg: '#20302f' }),
        0.25 + s.h * 0.45,
        (0.25 + s.h * 0.45) / 2,
        s.x,
        s.h - 0.06 - (0.25 + s.h * 0.45) / 4,
        0.705,
      );
      if (top[i])
        board(
          label(top[i].name, {
            w: 256,
            h: 64,
            size: 44,
            bg: top[i].color,
            fg: new THREE.Color(top[i].color).getHSL({}).l > 0.62 ? '#20302f' : '#fff8ea',
          }),
          1.3,
          0.2,
          s.x,
          s.h - 0.2 - (0.25 + s.h * 0.45) / 2,
          0.706,
        );
    });
    add([
      box(5.5, 3.1, 0.12, 0, 2.05, -1.15, '#3c74b8'),
      box(5.5, 0.12, 0.16, 0, 0.56, -1.13, '#dc4a38'),
      box(5.5, 0.12, 0.16, 0, 3.6, -1.13, '#efb648'),
      ...[-2.7, 2.7].map((x) => box(0.12, 4.6, 0.16, x, 1.4, -1.16, '#f6f1e4')),
    ]);
    board(label('', { w: 8, h: 8, bg: '#3c74b8' }), 5.3, 2.9, 0, 2.08, -1.086);
    this._wall();
    board(
      label(BANNER[track.course.kind] || 'LOAM MTB', { w: 1024, h: 192, size: 150, bg: '#3c74b8', fg: '#fff8ea' }),
      4.6,
      0.86,
      0,
      3.05,
      -1.08,
    );
    board(label(title, { w: 1024, h: 96, size: 64, bg: '#3c74b8', fg: '#efb648' }), 4.6, 0.43, 0, 2.42, -1.08);
    this.riders = STEP.map((s, i) => {
      if (!top[i]) return null;
      const g = new THREE.Group();
      g.scale.setScalar(S);
      this.root.add(g);
      return {
        g,
        s,
        face: 0,
        fig: new Figure(g, {
          jersey: top[i].color,
          helmet: top[i].helmet || (new THREE.Color(top[i].color).getHSL({}).l > 0.8 ? '#2b3a4a' : top[i].color),
          skin: top[i].skin,
          woman: !!top[i].woman,
          hat: true,
          who: whoIs(top[i].name === 'you' ? '' : top[i].name),
          bareheaded: i === 1 && whoIs(top[i].name) % 1 < 0.7,
          kit: { down: 'dh', four: 'enduro', enduro: 'enduro' }[track.course.kind] || 'race',
        }),
      };
    });
    const guide = new THREE.Group();
    guide.scale.setScalar(S);
    this.root.add(guide);
    this.guide = {
      g: guide,
      fig: new Figure(guide, { jersey: '#2b3a4a', helmet: '#efb648', short: '#39464d', shoe: '#2b3134', cap: true }),
      walk: 0,
    };
    // the cup
    const gold = '#eab93c',
      cup = [
        [0.001, 0.13],
        [0.05, 0.135],
        [0.03, 0.17],
        [0.026, 0.235],
        [0.06, 0.27],
        [0.125, 0.34],
        [0.15, 0.43],
        [0.155, 0.52],
        [0.168, 0.535],
        [0.15, 0.53],
        [0.13, 0.43],
        [0.001, 0.33],
      ].map(([r, h]) => new THREE.Vector2(r, h));
    this.cup = add([
      paint(new THREE.LatheGeometry(cup, 12).toNonIndexed(), gold),
      box(0.2, 0.09, 0.2, 0, 0.045, 0, '#26302f'),
      box(0.16, 0.04, 0.16, 0, 0.11, 0, '#c99a2e'),
      box(0.12, 0.045, 0.004, 0, 0.045, 0.102, '#f3d98a'),
      ...[-1, 1].map((q) =>
        paint(
          new THREE.TorusGeometry(0.075, 0.014, 5, 10, Math.PI)
            .rotateZ((-q * Math.PI) / 2)
            .translate(q * 0.14, 0.42, 0),
          '#c99a2e',
        ),
      ),
    ]);
    this.cup.scale.setScalar(1.25);
    this.bottles = this.riders.map((r) => {
      if (!r) return null;
      const m = add([
        paint(new THREE.CylinderGeometry(0.052, 0.055, 0.22, 9).translate(0, 0.11, 0), '#20543a'),
        paint(new THREE.CylinderGeometry(0.02, 0.052, 0.08, 9).translate(0, 0.26, 0), '#20543a'),
        paint(new THREE.CylinderGeometry(0.021, 0.022, 0.09, 8).translate(0, 0.34, 0), '#e2b23a'),
        paint(new THREE.CylinderGeometry(0.0565, 0.0565, 0.09, 9).translate(0, 0.11, 0), '#fff2d0'),
      ]);
      m.scale.setScalar(1.3);
      return m;
    });
    if (bike) {
      const back = {
        to: bike.parent,
        p: bike.position.clone(),
        q: bike.quaternion.clone(),
        k: bike.scale.clone(),
        seen: bike.visible,
      };
      this.bike = bike;
      bike.visible = true;
      bike.scale.setScalar(bike.userData.scale);
      this.root.add(bike); // the winner's own, handed back afterwards
      this.giveBack = () => {
        back.to?.add(bike);
        bike.position.copy(back.p);
        bike.quaternion.copy(back.q);
        bike.scale.copy(back.k);
        bike.visible = back.seen;
      };
    }
    // foam, corks and paper
    this.max = 1400;
    this.dust = new Swarm(
      new THREE.IcosahedronGeometry(1, 0),
      new THREE.MeshStandardMaterial({ roughness: 0.8 }),
      this.max,
    );
    this.dust.frustumCulled = false;
    this.dust.setColorAt(0, new THREE.Color());
    this.root.add(this.dust);
    this.bits = [];
    this.cues = new Set();
    this.due = 0;
    this.m4 = new THREE.Matrix4();
    this.col = new THREE.Color();
  }
  /** the wall of sponsors behind the steps */
  _wall() {
    const c = document.createElement('canvas'),
      g = c.getContext('2d'),
      nx = 7,
      ny = 6;
    c.width = 1024;
    c.height = 560;
    g.fillStyle = '#22303c';
    g.fillRect(0, 0, 1024, 560);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    for (let y = 0; y < ny; y++)
      for (let x = 0; x < nx; x++) {
        const [t, bg, fg] = ADS[(x * 3 + y * 5) % ADS.length],
          w = 1024 / nx,
          h = 560 / ny;
        g.fillStyle = bg;
        g.fillRect(x * w + 9, y * h + 14, w - 18, h - 28);
        g.fillStyle = fg;
        g.font = 'italic 800 26px "Avenir Next","Segoe UI",sans-serif';
        g.fillText(t, (x + 0.5) * w, (y + 0.5) * h, w - 30);
      }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(5.36, 2.94),
      new THREE.MeshBasicMaterial({ map: t, color: '#dcdcdc' }),
    );
    m.position.set(0, 2.08, -1.084);
    this.root.add(m);
  }
  dispose() {
    this.giveBack?.();
    this.root.removeFromParent();
    this.root.traverse((o) => {
      o.geometry?.dispose();
      o.material?.map?.dispose();
    });
  }
  /** the ground under a point of the scene, in its own space */
  floor(x, z) {
    const p = this.root.localToWorld(V(x, 0, z));
    return this.track.surf(this.spot + z, clamp(x, -3, 3)) - this.root.position.y;
  }
  bit(kind, p, v, size, color, life) {
    if (this.bits.length < this.max) this.bits.push({ kind, p, v, size, color, life, age: 0, spin: Math.random() * 9 });
  }
  /** does this moment's thing once; returns true the first time */
  cue(name, at) {
    if (this.t < at || this.cues.has(name)) return false;
    this.cues.add(name);
    return true;
  }

  update(dt, sound, world) {
    const t = (this.t += dt),
      H = SHOW,
      rnd = (a) => (Math.random() - 0.5) * a,
      spray = between(t, H.pop, H.pop + 0.15) * (1 - between(t, H.dry - 1.2, H.dry)),
      up = between(t, H.taken, H.taken + 0.5) * (1 - between(t, H.lower - 0.1, H.lower + 0.4)),
      got = between(t, H.bottles, H.bottles + 0.35);
    if (this.cue('cheer', H.hop[0] + 0.5)) world.react('wild', 0.8);
    if (this.cue('lift', H.taken + 0.2)) {
      world.react('wild', 1);
      sound.play('trophy');
      for (let i = 0; i < 260; i++)
        this.bit(
          'paper',
          V(rnd(5.4), 3.7 + Math.random() * 0.9, rnd(1.4) - 0.3),
          V(rnd(2.4), 1.5 + Math.random() * 2.5, rnd(2) + 0.9),
          0.05,
          ['#dc4a38', '#efb648', '#4fb6d8', '#fff8ea', '#7fae5b'][i % 5],
          6 + Math.random() * 3,
        );
    }
    if (t < 0) return this._lift(dt, t + H.lift, sound, world);
    if (this.bike?.visible) {
      this.bike.visible = false;
      for (const r of this.riders) if (r) r.fresh = true;
    }
    this.riders.forEach((r, i) => {
      // --- the three on the steps
      if (!r) return;
      const { fig, g, s } = r,
        q = fig.q,
        h = clamp((t - H.hop[i]) / 0.6, 0, 1),
        k = smooth(h),
        beat = t * 6 + i * 2;
      if (h > 0 && h < 1) r.land = 1;
      r.land = h < 1 ? r.land || 0 : Math.max(0, (r.land || 0) - dt * 4);
      const from = 1.5;
      g.position.set(
        s.x,
        lerp(this.floor(s.x, from), s.h + 0.02, k) + Math.sin(h * Math.PI) * 0.5,
        lerp(from, 0.05, k),
      );
      g.rotation.y = Math.PI * (1 - between(t, H.hop[i] + 0.45, H.hop[i] + 0.85)) * (s.x > 0 ? 1 : -1); // jumps up with their back to us, then turns round
      const dip = r.land * (h >= 1 ? 0.14 : 0) + (h > 0 ? 0 : between(t, H.hop[i] - 0.25, H.hop[i]) * 0.16),
        sway = Math.sin(t * 1.7 + i) * 0.012,
        tuck = Math.sin(h * Math.PI) * 0.3;
      q.hip.set(sway, 0.95 - dip, 0);
      q.chest.set(sway * 1.5, 1.44 - dip * 1.2, 0.03 + dip * 0.3);
      q.head.set(sway * 2, 1.68 - dip * 1.3, 0.05 + dip * 0.4);
      q.f0.set(0.13, 0.05 + tuck, 0);
      q.f1.set(-0.13, 0.05 + tuck, 0);
      q.h0.set(0.27, 0.9 + tuck * 1.4, 0.1);
      q.h1.set(-0.27, 0.9 + tuck * 1.4, 0.1);
      let nod = 0;
      if (h >= 1 && t < H.bottles) {
        if (i === 0) {
          if (t < H.give) {
            q.h0.set(0.4 + Math.sin(beat) * 0.1, 1.95, 0.1);
            q.h1.set(-0.4 + Math.sin(beat) * 0.1, 1.95, 0.1);
          }
        } // waves to everyone
        else if (i === 1) {
          if (up > 0.3) {
            const c = Math.abs(Math.sin(t * 5)) * 0.07;
            q.h0.set(0.03 + c, 1.2, 0.32);
            q.h1.set(-0.03 - c, 1.2, 0.32);
          } else {
            q.h0.set(0.25, 1, 0.04);
            q.h1.set(-0.25, 1, 0.04);
          }
          nod = 0.16 - up * 0.1;
        } // still not over it: hands on hips, polite applause
        else {
          const pump = Math.max(0, Math.sin(beat * 1.3));
          q.h0.set(0.34, 1.55 + pump * 0.35, 0.16);
          q.h1.set(-0.34, 1.55 + (1 - pump) * 0.35, 0.16);
          q.chest.y += pump * 0.02;
        } // delighted
      }
      if (i === 0 && t > H.give - 0.4 && t < H.bottles + 0.3) {
        // bends to take the cup by its base, straightens up with it overhead, then sets it down by the handles
        const c = this.cup.position,
          bend = between(t, H.give - 0.4, H.give - 0.05) * (1 - between(t, H.give + 0.05, H.taken)),
          low = between(t, H.lower, H.set) * (1 - between(t, H.set + 0.05, H.bottles + 0.1)),
          stoop = Math.max(bend * 0.55, low);
        q.hip.y -= 0.36 * stoop;
        q.hip.z -= 0.16 * stoop;
        q.chest.y -= 0.52 * stoop;
        q.chest.z += 0.34 * stoop;
        q.chest.x -= 0.2 * low;
        q.head.y -= 0.56 * stoop;
        q.head.z += 0.46 * stoop;
        q.head.x -= 0.22 * low;
        nod = 0.35 * stoop - 0.3 * up * (1 - low);
        if (t > H.give) {
          const hold = V(0, lerp(1.12, 1.9, up), lerp(0.4, 0.12, up) + Math.sin(t * 5) * 0.012 * up)
            .multiplyScalar(S)
            .add(V(s.x, s.h + 0.02, 0.05));
          c.lerpVectors(this.given || (this.given = c.clone()), hold, between(t, H.give, H.taken));
          c.lerp(V(s.x - 0.42, s.h + 0.015, 0.5), between(t, H.lower, H.set));
        }
        const a = between(t, H.give - 0.4, H.give - 0.05) * (1 - between(t, H.set + 0.05, H.set + 0.2)),
          slide = between(t, H.lower, H.lower + 0.3),
          base = V((c.x - s.x) / S, (c.y - g.position.y) / S, (c.z - g.position.z) / S),
          x = lerp(CUP.base, CUP.ear, slide),
          y = lerp(0.05, CUP.high, slide);
        for (const [n, sd] of [
          ['h0', 1],
          ['h1', -1],
        ]) {
          q[n].lerp(tmp.copy(base).add(V(sd * x, y, 0)), a);
          if (a > 0.98) fig.p[n].copy(q[n]);
        } // no lag: the hands stay on it
      }
      // --- champagne
      const b = this.bottles[i],
        stand = V(s.x + 0.5, s.h + 0.015, 0.45);
      if (t < H.bottles) {
        b.position.copy(stand);
        b.quaternion.identity();
      } else {
        const reach = Math.sin(clamp((t - H.bottles + 0.15) / 0.5, 0, 1) * Math.PI) * 0.28,
          shake = between(t, H.shake, H.shake + 0.15) * (1 - between(t, H.pop - 0.1, H.pop)),
          after = between(t, H.dry - 0.6, H.dry + 0.2);
        q.hip.y -= reach;
        q.chest.y -= reach * 1.5;
        q.chest.z += reach * 0.5;
        q.head.y -= reach * 1.6;
        q.head.z += reach * 0.6;
        // the winner goes for one and then the other, and both of them gang up on the winner; each turns to face whoever is getting it
        const foe = this.riders[i ? 0 : Math.floor((t - H.pop + 0.2) / 1.15) % 2 ? 1 : 2] || this.riders[i ? 0 : 1],
          side = Math.sign(foe.s.x - s.x),
          busy = between(t, H.pop - 0.35, H.pop) * (1 - between(t, H.dry - 0.9, H.dry - 0.2));
        r.face = lerp(r.face || 0, side * 1.12 * busy, Math.min(1, dt * 9));
        g.rotation.y = r.face;
        const from = r.mouth || V(s.x, s.h + 1.7, 0.4),
          fly = 0.36,
          want = V(foe.s.x, foe.s.h + S * (1.42 + Math.sin(t * 4.3 + i * 2) * 0.3), 0.1)
            .sub(from)
            .divideScalar(fly)
            .add(V(Math.sin(t * 6 + i) * 0.4, 4.9 * fly, 0.15)),
          jet = want.length(),
          dir = want
            .clone()
            .normalize()
            .lerp(V(0, 1, 0.1), 1 - Math.max(spray, shake * 0.2))
            .normalize();
        const hand = V(0.12, 1.18 + Math.sin(t * 34) * 0.06 * shake + 0.16 * spray, 0.36).lerp(
            V(0.36, 1.78 + Math.sin(beat * 0.5) * 0.04, 0.14),
            after,
          ),
          at = hand.clone().multiplyScalar(S).applyAxisAngle(UP, r.face).add(g.position); // afterwards: cheers
        b.position.lerpVectors(stand, at.addScaledVector(dir, -0.2), got);
        b.quaternion.setFromUnitVectors(UP, tmp.copy(UP).lerp(dir, got).normalize());
        tmp
          .set(0, 0.2, 0)
          .applyQuaternion(b.quaternion)
          .add(b.position)
          .sub(g.position)
          .applyAxisAngle(UP, -r.face)
          .divideScalar(S);
        q.h0.lerp(tmp, between(t, H.bottles - 0.1, H.bottles + 0.12));
        if (after < 0.5) {
          tmp
            .set(0, 0.39, 0)
            .applyQuaternion(b.quaternion)
            .add(b.position)
            .sub(g.position)
            .applyAxisAngle(UP, -r.face)
            .divideScalar(S);
          q.h1.lerp(tmp, got);
        } else q.h1.set(-0.38 + Math.sin(beat) * 0.1, 1.92, 0.1); // thumb over the neck; later a wave
        if (spray > 0.05) {
          const lean = Math.sin(t * 5 + i * 2) * 0.04;
          q.chest.x += lean;
          q.head.x += lean * 1.6;
          nod = -0.12;
        }
        r.wet = Math.max(0, (r.wet || 0) - dt * 2.5);
        if (r.wet) {
          const w = Math.min(1, r.wet);
          q.head.x += Math.sin(t * 17 + i) * 0.035 * w;
          q.head.z -= 0.07 * w;
          q.chest.z -= 0.04 * w;
          nod = 0.3 * w;
        } // ducks away from a faceful
        const mouth = V(0, 0.5, 0).applyQuaternion(b.quaternion).add(b.position);
        r.mouth = mouth;
        if (this.cue('pop' + i, H.pop + i * 0.12)) {
          sound.play('cork', { first: i === 0 });
          this.bit(
            'cork',
            mouth.clone(),
            dir
              .clone()
              .multiplyScalar(7)
              .add(V(0, 1.5, 0)),
            0.035,
            '#d9b483',
            4,
          );
          if (!i) world.react('wild', 1);
        }
        if (spray > 0.05 && this.cues.has('pop' + i)) {
          r.flow = (r.flow || 0) + dt * 170 * spray;
          for (; r.flow > 1; r.flow--) {
            const v = jet * (0.9 + Math.random() * 0.2);
            this.bit(
              'foam',
              mouth.clone(),
              dir
                .clone()
                .multiplyScalar(v)
                .add(V(rnd(0.8), rnd(0.8), rnd(0.8))),
              0.01 + Math.random() * 0.017,
              Math.random() < 0.3 ? '#ffe9b0' : '#fffdf4',
              1.1 + Math.random() * 0.5,
            );
            this.bits[this.bits.length - 1].by = i;
          }
        }
      }
      if (r.fresh) {
        r.fresh = false;
        for (const n in q) fig.p[n].copy(q[n]);
      }
      fig.ease(dt);
      fig.draw(nod);
    });
    {
      // --- the official who brings the cup
      const { g, fig } = this.guide,
        q = fig.q,
        near = between(t, H.enter + 0.9, H.give - 0.3) * (1 - between(t, H.taken, H.taken + 0.4)),
        come = clamp((t - H.enter) / (H.give - H.enter - 0.15), 0, 1),
        go = clamp((t - H.taken - 0.2) / 2, 0, 1),
        x = go ? lerp(-0.1, 4.6, go) : lerp(-4.6, -0.1, come),
        moving = (come > 0 && come < 1) || (go > 0 && go < 1),
        z = 1.45 - 0.3 * near;
      this.guide.walk += moving ? dt * 7.5 : 0;
      const sw = moving ? Math.sin(this.guide.walk) : 0,
        lift = moving ? Math.max(0, Math.cos(this.guide.walk)) : 0,
        turned = between(t, H.give - 0.4, H.give - 0.05) * (1 - between(t, H.taken, H.taken + 0.35));
      g.visible = t > H.enter && go < 1;
      g.position.set(x, this.floor(x, z), z);
      g.rotation.y = (Math.PI / 2) * (1 + turned);
      q.hip.set(0, 0.95, 0);
      q.chest.set(0, 1.45, 0.04);
      q.head.set(0, 1.68, 0.06);
      q.f0.set(0.11, 0.05 + lift * 0.16, sw * 0.33);
      q.f1.set(-0.11, 0.05 + (moving ? Math.max(0, -Math.cos(this.guide.walk)) : 0) * 0.16, -sw * 0.33);
      if (t < H.taken) {
        const raise = between(t, H.give - 0.3, H.give + 0.1);
        const y = lerp(0.76, 1.42, raise);
        if (t < H.give) {
          q.h0.set(CUP.ear, y + CUP.high, 0.36);
          q.h1.set(-CUP.ear, y + CUP.high, 0.36);
        } else {
          q.h0.set(0.26, 1.2, 0.3);
          q.h1.set(-0.26, 1.2, 0.3);
        }
        if (t < H.give) {
          fig.p.h0.copy(q.h0);
          fig.p.h1.copy(q.h1);
          this.cup.position.set(0, y, 0.36).multiplyScalar(S).applyAxisAngle(UP, g.rotation.y).add(g.position);
          this.cup.visible = g.visible;
        }
      } else {
        q.h0.set(0.26, 0.88, 0.08 - sw * 0.2);
        q.h1.set(-0.26, 0.88, 0.08 + sw * 0.2);
      }
      fig.ease(dt);
      fig.draw(0);
    }
    this._bits(dt);
  }
  _bits(dt) {
    let n = 0;
    const quat = new THREE.Quaternion(),
      sc = V(1, 1, 1),
      axis = V(0.5, 0.7, 0.5).normalize();
    this.bits = this.bits.filter((b) => (b.age += dt) < b.life);
    for (const b of this.bits) {
      if (b.kind === 'paper') {
        b.v.x *= 1 - 1.6 * dt;
        b.v.z *= 1 - 1.6 * dt;
        b.v.y = Math.max(-0.85, b.v.y - 5 * dt);
        b.p.x += Math.sin(b.age * 5 + b.spin) * 0.5 * dt;
      } else b.v.y -= 9.8 * dt;
      b.p.addScaledVector(b.v, dt);
      if (b.kind === 'foam' && b.by != null)
        this.riders.forEach((r, i) => {
          if (
            !r ||
            i === b.by ||
            b.by == null ||
            Math.abs(b.p.x - r.s.x) > 0.24 ||
            Math.abs(b.p.z - 0.05) > 0.26 ||
            b.p.y < r.s.h ||
            b.p.y > r.s.h + 1.85 * S
          )
            return;
          b.by = null;
          b.v.set(-b.v.x * 0.22 + (Math.random() - 0.5) * 1.8, Math.random() * 1.6, (Math.random() - 0.3) * 1.8);
          b.life = Math.min(b.life, b.age + 0.55);
          r.wet = Math.min(1.5, (r.wet || 0) + 0.03);
        }); // splashes off whoever it hits
      const step = STEP.find((s) => Math.abs(b.p.x - s.x) < 0.8 && Math.abs(b.p.z) < 0.72),
        floor = step && b.p.y > step.h - 0.3 ? step.h + 0.03 : 0.03;
      if (b.p.y < floor) {
        b.p.y = floor;
        b.v.set(0, 0, 0);
        if (b.kind === 'foam') b.life = Math.min(b.life, b.age + 0.5);
      }
      const fade =
        b.kind === 'foam' ? Math.min(1, (b.life - b.age) * 3) * (1 + b.age * 0.4) : Math.min(1, (b.life - b.age) * 2);
      if (b.kind === 'paper') {
        quat.setFromAxisAngle(axis, b.v.y ? b.age * 7 + b.spin : b.spin);
        sc.set(b.size, b.size * 0.12, b.size * 0.7).multiplyScalar(fade);
      } else {
        quat.identity();
        sc.setScalar(b.size * fade);
      }
      this.dust.setMatrixAt(n, this.m4.compose(b.p, quat, sc));
      this.dust.setColorAt(n++, this.col.set(b.color));
    }
    this.dust.show(n);
    this.dust.instanceMatrix.needsUpdate = true;
    this.dust.instanceColor.needsUpdate = true;
  }
  /** wide for the introductions, close for the cup, back out of range of the champagne; and to one side once the results are up */
  /** first of all, in front of the finish: the winner heaves the bike over their head, turns a little for everyone to see, and shouts */
  _lift(dt, t, sound, world) {
    const F = 3.1,
      up = between(t, 0.35, 1.15),
      pump = Math.max(0, Math.sin((t - 1.3) * 5.2)) * 0.05 * up * between(t, 1.2, 1.5);
    this.guide.g.visible = false;
    this.cup.visible = false;
    this.bottles.forEach((b) => {
      if (b) b.visible = false;
    });
    if (t > 0.7 && !this.cues.has('hoist')) {
      this.cues.add('hoist');
      world.react('wild', 1);
    }
    this.riders.forEach((r, i) => {
      if (!r) return;
      const { fig, g } = r,
        q = fig.q,
        x = i ? (i === 1 ? -2.5 : 2.5) : 0,
        z = i ? F - 0.9 : F,
        clap = Math.abs(Math.sin(t * 5.5 + i)) * 0.1,
        squat = i ? 0 : Math.sin(clamp(t / 1.1, 0, 1) * Math.PI) * 0.2;
      g.position.set(x, this.floor(x, z), z);
      g.rotation.y = i ? (i === 1 ? 0.7 : -0.7) + Math.PI * 0.5 * (i === 1 ? 0.35 : -0.35) : Math.sin(t * 0.8) * 0.16;
      q.hip.set(0, 0.95 - squat, -squat * 0.3);
      q.chest.set(0, 1.44 - squat * 1.3, 0.02 + squat * 0.5);
      q.head.set(0, 1.68 - squat * 1.4, 0.04 + squat * 0.6);
      q.f0.set(0.17, 0.05, 0.03);
      q.f1.set(-0.17, 0.05, -0.03);
      if (i) {
        q.h0.set(0.04 + clap, 1.2, 0.3);
        q.h1.set(-0.04 - clap, 1.2, 0.3);
      } else {
        const y = lerp(0.62, 1.98 + pump, up),
          fz = lerp(0.42, 0.06, up);
        q.h0.set(0.3, y, fz);
        q.h1.set(-0.3, y, fz);
        const k = this.bike.scale.x,
          at = V(0, y * S - LIFT.y * k, fz * S).applyAxisAngle(UP, g.rotation.y);
        this.bike.position
          .copy(g.position)
          .add(at)
          .add(V(-LIFT.z * k, 0, 0).applyAxisAngle(UP, g.rotation.y));
        this.bike.rotation.set(0, g.rotation.y + Math.PI / 2, 0);
      }
      if (t < dt * 1.5 || !i) for (const n in q) fig.p[n].copy(q[n]);
      fig.ease(dt);
      fig.draw(i ? 0 : -0.3 * up);
    });
    this._bits(dt);
    if (t + dt >= SHOW.lift) {
      this.guide.g.visible = true;
      this.cup.visible = true;
      this.bottles.forEach((b) => {
        if (b) b.visible = true;
      });
    }
  }
  /** `free`: the part of the picture the results card leaves open, as { x, y, w, h } in shares of the screen (x, y: its middle), or null while there is no card */
  camera(cam, free) {
    if (this.t < 0) {
      const t = this.t + SHOW.lift,
        wide = Math.max(1, 1.5 / cam.aspect);
      cam.position.copy(this.root.localToWorld(V(-1.5 + t * 0.35, 1.15 + t * 0.05, 3.1 + (5.6 - t * 0.2) * wide)));
      cam.lookAt(this.root.localToWorld(V(0, 1.55, 3.1)));
      cam.updateMatrixWorld();
      return;
    }
    const t = this.t,
      H = SHOW,
      near = between(t, H.enter, H.give + 0.4) * (1 - between(t, H.lower, H.shake)),
      wide = Math.max(1, 1.5 / cam.aspect);
    this.aside = lerp(this.aside || 0, free ? 1 : 0, 0.05);
    if (free) this.free = free;
    const a = this.aside,
      f = this.free || { x: 0.5, y: 0.5, w: 1, h: 1 },
      T = Math.tan((cam.fov * Math.PI) / 360),
      far = Math.max(ROOM.w / (2 * T * cam.aspect * f.w), ROOM.h / (2 * T * f.h)); // far enough back for all three to fit beside the card
    const p = V(
        Math.sin(t * 0.22) * 1.7 - 0.5,
        2.35 + 0.25 * Math.sin(t * 0.3),
        lerp(lerp(9.6, 7.2, near) * wide, Math.max(9.6, far), a),
      ),
      l = V(0, lerp(1.75, 2.05, near), 0);
    cam.position.copy(this.root.localToWorld(p));
    cam.lookAt(this.root.localToWorld(l));
    cam.updateMatrixWorld();
    cam.setViewOffset(cam.aspect, 1, (0.5 - f.x) * a * cam.aspect, (0.5 - f.y) * a, cam.aspect, 1); // three takes the shape of the picture from the first two, and keeps it
  }
}
const tmp = V(0, 0, 0);
