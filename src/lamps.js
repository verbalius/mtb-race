// Racing in the dark: one lamp on the handlebar, one on the helmet. The bar lamp is wide and goes where the front wheel points; the helmet lamp is narrow, reaches further and goes where the rider looks.
import * as THREE from 'three';
export const BEAM = {
  bar: { power: 48, wide: 1.05, reach: 60, down: 0.16, ahead: 0.75 },
  helmet: { power: 130, wide: 0.52, reach: 110, down: 0.1, ahead: 0.45 },
};
// a beam that fades away towards its edge instead of ending in a ring
const RING = 'return smoothstep( coneCosine, penumbraCosine, angleCosine );';
THREE.ShaderChunk.lights_pars_begin = THREE.ShaderChunk.lights_pars_begin.replace(
  RING,
  'float k = smoothstep( coneCosine, penumbraCosine, angleCosine ); return k * k * k;',
);
/** floodlights on poles: `high` up, `off` the edge of the trail, and how many of them really shine at a time: the nearest ones */
export const FLOOD = { high: 5, off: 1.9, power: 62, wide: 1.15, reach: 34, shine: 3, seen: 95, fade: 25 };
/** where they stand: at the feed zones, at the start and the end of every stage, and over the last metres */
export function floodSpots(T) {
  const at = [
    4,
    ...T.zones.flatMap((z) => [z.s0 + 2, z.s1 - 1].map((s) => ({ s, tents: z.side }))),
    ...T.stages.flatMap(([a, b]) => [a - 3, b + 3]),
  ];
  return at.map((o) => {
    const { s: s0, tents = 0 } = typeof o === 'number' ? { s: o } : o; // at a feed zone: across the trail from the tents, and shining on them as well
    let best = null;
    for (const by of [0, -1.5, 1.5, -3, 3])
      for (const q of (tents ? [-1] : [1, 1.5, -1.5, -1]).map((k) => (tents ? tents * k : k))) {
        const side = Math.sign(q),
          s = s0 + by,
          p = T.at(s, side * (T.width(s) + FLOOD.off * Math.abs(q))),
          room = Math.min(3, ...T.trees.map((t) => Math.hypot(t.x - p.x, t.z - p.z))),
          free = Math.min(1.5, T.distGrid(p.x, p.z) - T.width(s)), // clear of every bit of trail, also round the next bend
          good = room + free * 2 - Math.abs(by) * 0.1;
        if (!best || good > best.good) best = { ...p, s, side, tents, room, good };
      }
    best.y = T.terrain(best.x, best.z);
    best.aim = T.at(best.s, tents * (T.width(best.s) + 1.5));
    return best;
  });
}
const from = new THREE.Vector3(),
  way = new THREE.Vector3();
export class Lamps {
  constructor(scene) {
    this.scene = scene;
    this.spots = [];
    this.floods = Array.from({ length: FLOOD.shine }, () => {
      const l = new THREE.SpotLight('#ffe2b0', 0, FLOOD.reach, FLOOD.wide, 1, 1);
      l.visible = false;
      scene.add(l, l.target);
      return l;
    });
    for (const [name, b] of Object.entries(BEAM)) {
      const l = (this[name] = new THREE.SpotLight('#eaf1ff', b.power, b.reach, b.wide, 1, 1));
      l.visible = false;
      scene.add(l, l.target);
    }
    // from the bar everything on the trail throws a long shadow; from the helmet shadows fall behind what casts them
    const s = this.bar.shadow;
    this.bar.castShadow = true;
    s.mapSize.set(2048, 2048);
    s.radius = 2.5;
    s.camera.near = 0.35;
    s.bias = -0.002;
    s.normalBias = 0.03;
  }
  /** the poles beside this course; put up again only when it is another one */
  stand(track) {
    if (this.track === track) return;
    this.track = track;
    this._down();
    this.spots = floodSpots(track);
    const dark = new THREE.MeshStandardMaterial({ color: '#2a3034', roughness: 0.7 }),
      bright = new THREE.MeshBasicMaterial({ color: new THREE.Color(7, 6, 4.2), toneMapped: false }),
      pole = new THREE.CylinderGeometry(0.045, 0.06, FLOOD.high + 0.6, 8).translate(0, FLOOD.high / 2 - 0.3, 0),
      box = new THREE.BoxGeometry(0.62, 0.3, 0.12),
      face = new THREE.PlaneGeometry(0.54, 0.23).translate(0, 0, 0.065);
    this.used = [dark, bright, pole, box, face];
    this.poles = new THREE.Group();
    for (const p of this.spots) {
      const g = new THREE.Group(),
        head = new THREE.Group(),
        m = p.aim;
      g.add(new THREE.Mesh(pole, dark), head);
      head.add(new THREE.Mesh(box, dark), new THREE.Mesh(face, bright));
      head.position.y = FLOOD.high;
      g.position.set(p.x, p.y, p.z);
      g.rotation.y = Math.atan2(m.x - p.x, m.z - p.z); // faces the trail
      head.rotation.x = 0.85; // and looks down on it
      this.poles.add(g);
    }
    this.scene.add(this.poles);
  }
  _down() {
    this.poles?.removeFromParent();
    this.used?.forEach((o) => o.dispose());
    this.poles = this.used = null;
  }
  /** Only the few poles nearest to `p` really light the ground, and they come up slowly from far off, so nobody sees one switch over */
  near(p) {
    const list = this.spots.map((q) => [Math.hypot(q.x - p.x, q.z - p.z), q]).sort((a, b) => a[0] - b[0]);
    this.floods.forEach((l, i) => {
      const [far, q] = list[i] || [1e9];
      l.intensity = FLOOD.power * (q?.tents ? 2 : 1) * Math.min(1, Math.max(0, (FLOOD.seen - far) / FLOOD.fade));
      if (!q) return;
      l.position.set(q.x, q.y + FLOOD.high, q.z);
      l.target.position.set(q.aim.x, q.y, q.aim.z);
      l.target.updateMatrixWorld();
    });
  }
  get on() {
    return this.bar.visible;
  }
  set on(v) {
    this.bar.visible = this.helmet.visible = v;
    this.floods.forEach((l) => (l.visible = v));
    if (this.poles) this.poles.visible = v;
  }
  /** `ahead`: the light starts a little in front of the lamp, clear of the rider's own wheel, bars and hands, which would be lit far too brightly and throw a big shadow on the trail.
   *  `yaw` + to the left, `up` how far the beam climbs, both in radians */
  _aim(l, p, yaw, up, ahead) {
    p.x += Math.sin(yaw) * ahead;
    p.z += Math.cos(yaw) * ahead;
    l.position.copy(p);
    l.target.position.set(p.x + Math.sin(yaw) * Math.cos(up), p.y + Math.sin(up), p.z + Math.cos(yaw) * Math.cos(up));
    l.target.updateMatrixWorld();
  }
  /** carried by a rider */
  ride(r, model) {
    // bolted to the bars: it points where they really point, and tips and leans with the bike
    model.barLamp(from, way.set(0, -Math.sin(BEAM.bar.down), Math.cos(BEAM.bar.down)));
    this._aim(this.bar, from, Math.atan2(way.x, way.z), Math.asin(way.y), BEAM.bar.ahead);
    model.helmetLamp(from);
    this._aim(this.helmet, from, r.yaw + (model.glance || 0), r.pitch * 0.75 - BEAM.helmet.down, BEAM.helmet.ahead);
  }
  /** at the prize giving they stand by the camera and light the stage */
  flood(cam, at) {
    [this.bar, this.helmet].forEach((l, i) => {
      from.set(i ? 2.5 : -2.5, 2, 0).applyMatrix4(cam.matrixWorld);
      l.position.copy(from);
      l.target.position.set(at.x, at.y + 1.5, at.z);
      l.target.updateMatrixWorld();
    });
  }
}
