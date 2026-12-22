import * as THREE from 'three';
import { lerp, clamp } from './track.js';

export const WEATHER = {
  sun:      { label: 'sun',      top: '#6fb4cf', low: '#dcebdc', near: 90, far: 420, sun: '#fff0cf', si: 3.4, hemi: 1.5, ground: '#b8a06c', rain: 0, wet: 0, heat: 1.2, shade: 1, dir: [-.55, .75, .4] },
  dusk:     { label: 'golden hour', top: '#7b8fb5', low: '#f6cfa0', near: 70, far: 340, sun: '#ffb36b', si: 3.6, hemi: 1.2, ground: '#b0785c', rain: 0, wet: 0, heat: 1, shade: 1, dir: [-.8, .38, .35] },
  overcast: { label: 'overcast', top: '#9fb0b5', low: '#d5dcd8', near: 60, far: 320, sun: '#f1f4f2', si: 1.5, hemi: 2.3, ground: '#99957a', rain: 0, wet: .12, heat: .95, shade: .5, dir: [-.4, .9, .3] },
  fog:      { label: 'fog',      top: '#c4ceca', low: '#d6ddd8', near: 9,  far: 62,  sun: '#fff7e6', si: 1.1, hemi: 2.4, ground: '#a3a38f', rain: 0, wet: .4, heat: .9, shade: .35, dir: [-.4, .9, .3] },
  rain:     { label: 'rain',     top: '#74868f', low: '#a9b8ba', near: 28, far: 190, sun: '#dbe7ee', si: 1.1, hemi: 2.0, ground: '#7d8073', rain: .65, wet: .85, heat: .9, shade: .4, dir: [-.4, .9, .3] },
  storm:    { label: 'storm',    top: '#46555f', low: '#7c8c92', near: 18, far: 130, sun: '#c4d6e4', si: .9, hemi: 1.6, ground: '#666c66', rain: 1, wet: 1, heat: .9, shade: .4, dir: [-.4, .9, .3] },
};
const NUM = ['near', 'far', 'si', 'hemi', 'rain', 'heat', 'shade'], COL = ['top', 'low', 'sun', 'ground'];

export class Weather {
  constructor(scene, world) {
    this.scene = scene; this.world = world; this.wet = 0; this.now = {}; this.dir = new THREE.Vector3(); this.flash = 0; this.nextFlash = 6;
    for (const c of COL) this.now[c] = new THREE.Color();
    this.light = new THREE.DirectionalLight('#fff', 3); this.light.castShadow = true; const s = this.light.shadow; s.mapSize.set(2048, 2048); Object.assign(s.camera, { left: -42, right: 42, top: 42, bottom: -42, near: 1, far: 190 }); s.bias = -.0006; s.normalBias = .06;
    this.hemi = new THREE.HemisphereLight('#fff', '#888', 1.5); scene.add(this.light, this.light.target, this.hemi); scene.fog = new THREE.Fog('#fff', 50, 300);
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(1500, 16, 10), new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, fog: false, uniforms: { a: { value: this.now.top }, b: { value: this.now.low } }, vertexShader: 'varying float h; void main(){ h = normalize(position).y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }', fragmentShader: 'varying float h; uniform vec3 a, b; void main(){ gl_FragColor = vec4(mix(b, a, smoothstep(.0,.45,h)),1.);\n#include <colorspace_fragment>\n}' })); this.sky.renderOrder = -1; scene.add(this.sky);
    this.N = 1400; this.drops = Array.from({ length: this.N }, () => [Math.random() * 36 - 18, Math.random() * 20, Math.random() * 36 - 18, .8 + Math.random() * .5]);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.N * 6), 3)); this.rain = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: '#e6f2f6', transparent: true, opacity: .42 })); this.rain.frustumCulled = false; scene.add(this.rain);
    this.set('sun', true);
  }
  /** kind is a key of WEATHER, 'changeable' or 'random' */
  start(kind) {
    const keys = Object.keys(WEATHER); this.changing = kind === 'changeable'; if (kind === 'random') kind = keys[Math.floor(Math.random() * keys.length)];
    if (this.changing) kind = Math.random() < .5 ? 'sun' : 'overcast'; this.changeIn = 50 + Math.random() * 25; this.set(kind, true);
  }
  set(kind, snap) { this.kind = kind; this.target = WEATHER[kind]; if (snap) { this.wet = this.target.wet; this.step(0, 1); } }
  step(dt, k = Math.min(1, dt * .25)) {
    const n = this.now, t = this.target; for (const a of NUM) n[a] = lerp(n[a] ?? t[a], t[a], k); for (const a of COL) n[a].lerp(new THREE.Color(t[a]), k); this.dir.lerp(new THREE.Vector3(...t.dir), k);
    this.wet += clamp(t.wet - this.wet, -dt / 90, dt / 30);
  }
  tick(dt) { // race clock only
    if (!this.changing) return null; this.changeIn -= dt; if (this.changeIn > 0) return null;
    this.changeIn = 45 + Math.random() * 35; const wetNow = this.target.rain > 0, pool = wetNow ? ['sun', 'overcast', 'dusk'] : ['rain', 'storm', 'fog', 'rain']; this.set(pool[Math.floor(Math.random() * pool.length)]); return this.target.label;
  }
  get env() { return { wet: this.wet, heat: this.now.heat }; }
  update(dt, cam, focus) {
    this.step(dt); const n = this.now; let thunder = false;
    if (this.kind === 'storm') { this.nextFlash -= dt; if (this.nextFlash < 0) { this.nextFlash = 6 + Math.random() * 11; this.flash = 1; thunder = true; } } this.flash *= Math.max(0, 1 - 7 * dt);
    this.light.color.copy(n.sun); this.light.intensity = n.si + this.flash * 5; this.light.shadow.intensity = n.shade; this.hemi.color.copy(n.low).lerp(new THREE.Color('#fff'), .4); this.hemi.groundColor.copy(n.ground); this.hemi.intensity = n.hemi + this.flash * 2;
    // snap the shadow camera so shadow edges don't crawl
    const q = .5; this.light.target.position.set(Math.round(focus.x / q) * q, Math.round(focus.y / q) * q, Math.round(focus.z / q) * q); this.light.position.copy(this.light.target.position).addScaledVector(this.dir.clone().normalize(), 95);
    this.scene.fog.color.copy(n.low); this.scene.fog.near = n.near; this.scene.fog.far = n.far; this.sky.position.copy(cam.position); this.world.hillMat.color.copy(n.low).lerp(n.top, .4).multiplyScalar(.62);
    this.rain.visible = n.rain > .03;
    if (this.rain.visible) {
      const a = this.rain.geometry.attributes.position.array, m = Math.floor(this.N * n.rain), wind = n.rain * 3.2, fx = (cam.position.x + focus.x) / 2, fz = (cam.position.z + focus.z) / 2, y0 = focus.y - 3, w = (v, c) => c - 18 + ((((v - c + 18) % 36) + 36) % 36);
      for (let i = 0; i < m; i++) { const d = this.drops[i]; d[1] -= 22 * d[3] * dt; d[0] += wind * dt; if (d[1] < 0) d[1] += 20; const x = w(d[0], fx), z = w(d[2], fz), y = y0 + d[1], j = i * 6; a[j] = x; a[j + 1] = y; a[j + 2] = z; a[j + 3] = x - wind * .03; a[j + 4] = y + .65; a[j + 5] = z; }
      this.rain.geometry.setDrawRange(0, m * 2); this.rain.geometry.attributes.position.needsUpdate = true;
    }
    return thunder;
  }
}
