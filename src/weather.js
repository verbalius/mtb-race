import * as THREE from 'three';
import { lerp, clamp } from './track.js';
import { AIR, textures } from './surface.js';

// si: strength of the sun; glow: how bright the sky is; cloud: how much of it is covered; from/reach/bend: where haze starts, how far you can see, how sharply it closes in; expose: the camera's exposure
export const WEATHER = {
  sun: {
    label: 'clear',
    top: '#2d62a8',
    low: '#b9d2e6',
    sun: '#fff1d8',
    si: 9,
    glow: 1.45,
    cloud: 0.38,
    from: 25,
    reach: 1500,
    bend: 1.1,
    expose: 0.62,
    ground: '#5d5a3c',
    rain: 0,
    wet: 0,
    heat: 1.2,
    shade: 1,
    wind: 0.8,
    dir: [-0.55, 0.75, 0.4],
  },
  dusk: {
    label: 'golden hour',
    top: '#4a679c',
    low: '#ecc6a0',
    sun: '#ffb87a',
    si: 7.5,
    glow: 1.15,
    cloud: 0.5,
    from: 15,
    reach: 750,
    bend: 1,
    expose: 0.68,
    ground: '#5f4d38',
    rain: 0,
    wet: 0,
    heat: 1,
    shade: 1,
    wind: 0.5,
    dir: [-0.8, 0.36, 0.35],
  },
  overcast: {
    label: 'overcast',
    top: '#8c989f',
    low: '#b9c2c6',
    sun: '#f4f6f6',
    si: 1.3,
    glow: 1.25,
    cloud: 0.95,
    from: 15,
    reach: 800,
    bend: 1.1,
    expose: 0.8,
    ground: '#5c5c44',
    rain: 0,
    wet: 0.12,
    heat: 0.95,
    shade: 0.7,
    wind: 1,
    dir: [-0.4, 0.9, 0.3],
  },
  fog: {
    label: 'fog',
    top: '#b3bab9',
    low: '#b7bfbe',
    sun: '#fff7e6',
    si: 1,
    glow: 1.15,
    cloud: 1,
    from: 2,
    reach: 44,
    bend: 1.25,
    expose: 0.85,
    ground: '#62644f',
    rain: 0,
    wet: 0.4,
    heat: 0.9,
    shade: 0.5,
    wind: 0.25,
    dir: [-0.4, 0.9, 0.3],
  },
  rain: {
    label: 'rain',
    top: '#5d6a73',
    low: '#8a979d',
    sun: '#dbe7ee',
    si: 0.6,
    glow: 1.6,
    cloud: 1,
    from: 8,
    reach: 230,
    bend: 1.1,
    expose: 1.25,
    ground: '#5a5b4c',
    rain: 0.65,
    wet: 0.85,
    heat: 0.9,
    shade: 0.5,
    wind: 1.6,
    dir: [-0.4, 0.9, 0.3],
  },
  storm: {
    label: 'storm',
    top: '#39444e',
    low: '#646f77',
    sun: '#c4d6e4',
    si: 0.4,
    glow: 1.7,
    cloud: 1,
    from: 5,
    reach: 140,
    bend: 1.1,
    expose: 1.6,
    ground: '#50534a',
    rain: 1,
    wet: 1,
    heat: 0.9,
    shade: 0.5,
    wind: 2.6,
    dir: [-0.4, 0.9, 0.3],
  },
};
// `snow`: how white the world is, `ice`: how frozen, `flakes`: how much is falling
Object.assign(WEATHER, {
  snow: {
    label: 'snow',
    top: '#97a4b0',
    low: '#c3ccd4',
    sun: '#eef3fa',
    si: 1,
    glow: 1.05,
    cloud: 1,
    from: 8,
    reach: 210,
    bend: 1.1,
    expose: 1,
    ground: '#aab3bb',
    rain: 0,
    wet: 0,
    snow: 1,
    ice: 0,
    flakes: 1,
    heat: 0.75,
    shade: 0.5,
    wind: 0.9,
    dir: [-0.4, 0.9, 0.3],
  },
  ice: {
    label: 'icy',
    top: '#5583b8',
    low: '#cfdce8',
    sun: '#ffeedd',
    si: 6,
    glow: 1.25,
    cloud: 0.3,
    from: 20,
    reach: 1000,
    bend: 1.1,
    expose: 0.6,
    ground: '#7f868a',
    rain: 0,
    wet: 0,
    snow: 0.22,
    ice: 1,
    flakes: 0,
    heat: 0.7,
    shade: 1,
    wind: 0.4,
    dir: [-0.7, 0.42, 0.4],
  },
});
/** the same weather after dark: a little moonlight, and black between the trees */
export const nightly = (t) => ({
  ...t,
  label: ['clear', 'golden hour'].includes(t.label) ? 'clear night' : t.label + ', night',
  top: '#0b1228',
  low: '#25324c',
  sun: '#a9bfe8',
  ground: '#15191f',
  si: 1.15 * (1 - t.cloud * 0.6),
  glow: 1.5,
  expose: 1,
  from: Math.min(t.from, 12),
  reach: Math.min(t.reach, 260),
  heat: Math.min(t.heat, 0.85),
  shade: 0.8,
  dir: [-0.5, 0.62, 0.42],
});
const NUM = [
    'snow',
    'ice',
    'flakes',
    'from',
    'reach',
    'bend',
    'expose',
    'glow',
    'cloud',
    'wind',
    'si',
    'rain',
    'heat',
    'shade',
  ],
  COL = ['top', 'low', 'sun', 'ground'];
const SKY = `varying vec3 v; uniform vec3 top, low, sun, ground, dir; uniform float glow, cloud, time, si, disc, night; uniform sampler2D noise;
void main(){ vec3 d = normalize(v); float h = d.y, s = max(0., dot(d, dir)); vec3 c = mix(low, top, pow(clamp(h * 1.15, 0., 1.), .48)) * glow; c += sun * (pow(s, 5.) * .05 + pow(s, 60.) * .22) * si * .16 * (1. - cloud * .75);
  if (night > .5 && h > 0.) { vec3 g = d * 210., i = floor(g); float r = fract(sin(dot(i, vec3(12.99, 78.23, 37.72))) * 43758.5); c += vec3(.8, .88, 1.) * step(.9965, r) * smoothstep(.45, .1, length(fract(g) - .5)) * (.25 + 1.2 * fract(r * 971.)) * smoothstep(0., .25, h) * (1. - cloud); } // stars
  if (h > .015) { vec2 q = d.xz / (h + .16) * .055 + time * vec2(.0009, .0004); float n = texture2D(noise, q).b * .56 + texture2D(noise, q * 2.7 + .3 - time * .0004).b * .28 + texture2D(noise, q * 7.1).b * .16, cover = mix(.62, .22, cloud), k = smoothstep(cover, cover + .2, n);
    float deep = smoothstep(cover + .05, cover + .42, n), lit = texture2D(noise, q + dir.xz * .012).b * .6 + texture2D(noise, q * 2.7 + .3 + dir.xz * .02).b * .4; vec3 w = mix(low * 1.15 + sun * si * .1 * (1. - cloud * .8), low * mix(.62, .5, cloud), clamp(deep * .7 + (lit - cover) * .9, 0., 1.)) * glow; w += sun * pow(s, 9.) * si * .05 * (1. - deep) * (1. - cloud * .7); c = mix(c, w, k * smoothstep(.015, .2, h) * mix(.94, .8, cloud)); }
  c += sun * si * disc * smoothstep(.99945, .9997, s) * 9. * (1. - cloud); if (h < 0.) c = mix(low * glow, ground * (glow * .5 + si * max(dir.y, 0.) * .16), smoothstep(0., .12, -h)); gl_FragColor = vec4(c, 1.); }`;

export class Weather {
  constructor(scene, world) {
    this.scene = scene;
    this.world = world;
    this.wet = 0;
    this.now = {};
    this.dir = new THREE.Vector3();
    this.flash = 0;
    this.nextFlash = 6;
    for (const c of COL) this.now[c] = new THREE.Color();
    this.light = new THREE.DirectionalLight('#fff', 3);
    this.light.castShadow = true;
    const s = this.light.shadow;
    s.mapSize.set(4096, 4096);
    Object.assign(s.camera, { left: -62, right: 62, top: 62, bottom: -62, near: 1, far: 260 });
    s.bias = -0.0004;
    s.normalBias = 0.05;
    s.radius = 1.6;
    scene.add(this.light, this.light.target);
    const v = (value) => ({ value }),
      n = this.now;
    const mat = (disc) =>
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
        uniforms: {
          top: v(n.top),
          low: v(n.low),
          sun: v(n.sun),
          ground: v(n.ground),
          dir: v(AIR.sun.value),
          glow: v(1),
          cloud: v(0),
          time: AIR.time,
          si: v(1),
          night: v(0),
          disc: v(disc),
          noise: v(textures().rock),
        },
        vertexShader:
          'varying vec3 v; void main(){ v = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); gl_Position.z = gl_Position.w; }',
        fragmentShader: SKY,
      });
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(1500, 32, 20), mat(1));
    this.sky.renderOrder = 2;
    /* last of the solid things: only where nothing hides it */ this.sky.frustumCulled = false;
    scene.add(this.sky);
    // everything out of the sun is lit by a small blurred copy of this same sky, which also gives metal and wet ground something to reflect
    this.dome = new THREE.Scene();
    const small = new THREE.Mesh(new THREE.SphereGeometry(50, 32, 20), mat(0));
    small.frustumCulled = false;
    this.dome.add(small);
    this.small = small;
    this.stale = 0;
    this.view = {
      haze: new THREE.Color(),
      sun: new THREE.Color(),
      dir: AIR.sun.value,
      clear: 1,
      expose: 1,
      from: 20,
      reach: 900,
      bend: 1,
      base: 0,
    };
    this.N = 1400;
    this.drops = Array.from({ length: this.N }, () => [
      Math.random() * 36 - 18,
      Math.random() * 20,
      Math.random() * 36 - 18,
      0.8 + Math.random() * 0.5,
    ]);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.N * 6), 3));
    this.rain = new THREE.LineSegments(
      g,
      new THREE.LineBasicMaterial({ color: '#e6f2f6', transparent: true, opacity: 0.2 }),
    );
    this.rain.frustumCulled = false;
    scene.add(this.rain);
    // snowflakes: soft dots that drift down and never fall straight
    const cv = document.createElement('canvas');
    cv.width = cv.height = 32;
    const q = cv.getContext('2d'),
      blur = q.createRadialGradient(16, 16, 1, 16, 16, 15);
    blur.addColorStop(0, 'rgba(255,255,255,1)');
    blur.addColorStop(0.45, 'rgba(255,255,255,.8)');
    blur.addColorStop(1, 'rgba(255,255,255,0)');
    q.fillStyle = blur;
    q.fillRect(0, 0, 32, 32);
    const fg = new THREE.BufferGeometry();
    fg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.N * 3), 3));
    this.flakes = new THREE.Points(
      fg,
      new THREE.PointsMaterial({
        map: new THREE.CanvasTexture(cv),
        size: 0.055,
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
      }),
    );
    this.flakes.frustumCulled = false;
    this.flakes.visible = false;
    scene.add(this.flakes);
    this.set('sun', true);
  }
  /** kind is a key of WEATHER, 'changeable' or 'random' */
  start(kind) {
    const keys = Object.keys(WEATHER);
    this.changing = kind === 'changeable';
    if (kind === 'random') kind = keys[Math.floor(Math.random() * keys.length)];
    if (this.changing) kind = Math.random() < 0.5 ? 'sun' : 'overcast';
    this.changeIn = 50 + Math.random() * 25;
    this.set(kind, true);
  }
  /** turn day into night or back, at once */
  dark(on) {
    if (!!this.night === on) return;
    this.night = on;
    this.set(this.kind, true);
  }
  set(kind, snap) {
    this.kind = kind;
    this.target = this.night ? nightly(WEATHER[kind]) : WEATHER[kind];
    if (snap) {
      this.wet = this.target.wet;
      this.step(0, 1);
    }
  }
  step(dt, k = Math.min(1, dt * 0.25)) {
    const n = this.now,
      t = this.target;
    for (const a of NUM) n[a] = lerp(n[a] ?? t[a] ?? 0, t[a] ?? 0, k);
    for (const a of COL) n[a].lerp(new THREE.Color(t[a]), k);
    this.dir.lerp(new THREE.Vector3(...t.dir), k);
    this.wet += clamp(t.wet - this.wet, -dt / 90, dt / 30);
  }
  /** refresh the blurred sky that lights the shade: at once after a change of course or weather, now and then while it is changing */
  soak(renderer, now) {
    const n = this.now,
      sum = n.glow * 7 + n.cloud * 5 + n.si + n.top.r * 9 + n.low.b * 9 + this.dir.y * 3;
    if (this.seen !== undefined && (Math.abs(sum - this.seen) < 0.02 || now - this.stale < 700)) return;
    this.seen = sum;
    this.stale = now;
    this.pm ||= new THREE.PMREMGenerator(renderer);
    const old = this.scene.userData.sky;
    this.scene.userData.sky = this.pm.fromScene(this.dome, 0.03, 1, 100);
    this.scene.environment = this.scene.userData.sky.texture;
    old?.dispose();
  }
  tick(dt) {
    // race clock only
    if (!this.changing) return null;
    this.changeIn -= dt;
    if (this.changeIn > 0) return null;
    this.changeIn = 45 + Math.random() * 35;
    const wetNow = this.target.rain > 0,
      pool = wetNow ? ['sun', 'overcast', 'dusk'] : ['rain', 'storm', 'fog', 'rain'];
    this.set(pool[Math.floor(Math.random() * pool.length)]);
    return this.target.label;
  }
  get env() {
    return { wet: this.wet, heat: this.now.heat, snow: this.now.snow, ice: this.now.ice };
  }
  update(dt, cam, focus) {
    this.step(dt);
    const n = this.now;
    let thunder = false;
    if (this.kind === 'storm') {
      this.nextFlash -= dt;
      if (this.nextFlash < 0) {
        this.nextFlash = 6 + Math.random() * 11;
        this.flash = 1;
        thunder = true;
      }
    }
    this.flash *= Math.max(0, 1 - 7 * dt);
    AIR.sun.value.copy(this.dir).normalize();
    AIR.wind.value = n.wind;
    AIR.snow.value = n.snow;
    AIR.ice.value = n.ice;
    AIR.light.value.copy(n.sun).multiplyScalar(n.si);
    const flash = 1 + this.flash * 3;
    this.light.color.copy(n.sun);
    this.light.intensity = n.si + this.flash * 5;
    this.light.shadow.intensity = n.shade;
    for (const m of [this.sky.material, this.small.material]) {
      const u = m.uniforms;
      u.glow.value = n.glow * flash;
      u.cloud.value = n.cloud;
      u.si.value = n.si;
      u.night.value = this.night ? 1 : 0;
    }
    this.scene.environmentIntensity = flash * 1.1;
    const V = this.view;
    V.haze.copy(n.low).multiplyScalar(n.glow * 0.92);
    V.sun.copy(n.sun).multiplyScalar(n.si * 0.1 * (1 - n.cloud * 0.8));
    V.clear = 1 - n.cloud * 0.9;
    for (const k of ['expose', 'from', 'reach', 'bend']) V[k] = n[k];
    V.base = focus.y;
    // snap the shadow camera so shadow edges don't crawl
    const q = 0.5;
    {
      const e = cam.matrixWorld.elements,
        l = Math.hypot(e[8], e[10]) || 1,
        X = focus.x - (e[8] / l) * 30,
        Z = focus.z - (e[10] / l) * 30;
      this.light.target.position.set(Math.round(X / q) * q, Math.round(focus.y / q) * q, Math.round(Z / q) * q);
    }
    this.light.position.copy(this.light.target.position).addScaledVector(AIR.sun.value, 130); // most of the shadows go where the camera looks
    this.sky.position.copy(cam.position);
    this.rain.visible = n.rain > 0.03;
    if (this.rain.visible) {
      const a = this.rain.geometry.attributes.position.array,
        m = Math.floor(this.N * n.rain),
        wind = n.rain * 3.2,
        fx = (cam.position.x + focus.x) / 2,
        fz = (cam.position.z + focus.z) / 2,
        y0 = focus.y - 3,
        w = (v, c) => c - 18 + ((((v - c + 18) % 36) + 36) % 36);
      for (let i = 0; i < m; i++) {
        const d = this.drops[i];
        d[1] -= 22 * d[3] * dt;
        d[0] += wind * dt;
        if (d[1] < 0) d[1] += 20;
        const x = w(d[0], fx),
          z = w(d[2], fz),
          y = y0 + d[1],
          j = i * 6;
        a[j] = x;
        a[j + 1] = y;
        a[j + 2] = z;
        a[j + 3] = x - wind * 0.03;
        a[j + 4] = y + 0.65;
        a[j + 5] = z;
      }
      this.rain.geometry.setDrawRange(0, m * 2);
      this.rain.geometry.attributes.position.needsUpdate = true;
    }
    this.flakes.visible = n.flakes > 0.03;
    if (this.flakes.visible) {
      const a = this.flakes.geometry.attributes.position.array,
        m = Math.floor(this.N * n.flakes),
        fx = (cam.position.x + focus.x) / 2,
        fz = (cam.position.z + focus.z) / 2,
        w = (v, c) => c - 18 + ((((v - c + 18) % 36) + 36) % 36);
      this.drift = (this.drift || 0) + dt;
      for (let i = 0; i < m; i++) {
        const d = this.drops[i];
        d[1] -= 1.5 * d[3] * dt;
        d[0] += n.wind * 0.9 * dt;
        if (d[1] < 0) d[1] += 20;
        const turn = this.drift * d[3] * 1.3 + i;
        a[i * 3] = w(d[0] + Math.sin(turn) * 0.35, fx);
        a[i * 3 + 1] = focus.y - 3 + d[1];
        a[i * 3 + 2] = w(d[2] + Math.cos(turn * 0.8) * 0.35, fz);
      }
      this.flakes.geometry.setDrawRange(0, m);
      this.flakes.geometry.attributes.position.needsUpdate = true;
    }
    return thunder;
  }
}
