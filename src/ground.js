import * as THREE from 'three';
import { Swarm } from './swarm.js';
import { clamp, lerp } from './track.js';
import { PAL } from './world.js';
import { AIR } from './surface.js';

// What the tyres throw up: clods and gravel that fly, bounce and lie where they stop; dust that hangs and drifts; spray; and the marks left behind.
/** three tread prints side by side: open knobs, low close knobs, and a smooth band for slicks and skids */
function treads() {
  const cv = document.createElement('canvas'); cv.width = 192; cv.height = 128; const g = cv.getContext('2d'), block = (x, y, w, h, a) => { g.fillStyle = `rgba(255,255,255,${a})`; g.fillRect(x, y, w, h); }, band = (x, a) => { const q = g.createLinearGradient(x, 0, x + 64, 0); q.addColorStop(0, 'rgba(255,255,255,0)'); q.addColorStop(.22, `rgba(255,255,255,${a})`); q.addColorStop(.78, `rgba(255,255,255,${a})`); q.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = q; g.fillRect(x, 0, 64, 128); };
  band(0, .3); for (let i = 0; i < 2; i++) { const y = i * 64; block(14, y + 6, 14, 22, 1); block(36, y + 6, 14, 22, 1); block(23, y + 40, 18, 18, 1); block(3, y + 32, 9, 22, .9); block(52, y + 32, 9, 22, .9); }
  band(64, .4); for (let i = 0; i < 4; i++) { const y = i * 32; block(64 + 20, y + 4, 10, 20, .9); block(64 + 34, y + 18, 10, 14, .9); block(64 + 34, y, 10, 6, .9); block(64 + 7, y + 10, 7, 14, .7); block(64 + 50, y + 10, 7, 14, .7); }
  band(128, .95); const t = new THREE.CanvasTexture(cv); t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; t.colorSpace = THREE.SRGBColorSpace; return t;
}
const rnd = (a = 1) => (Math.random() - .5) * 2 * a, CLODS = 620, DUST = 260, MARKS = 12000, o3 = new THREE.Object3D(), c1 = new THREE.Color(), c2 = new THREE.Color(), WATER = new THREE.Color('#a9c4cc');

export class Ground {
  constructor(scene) {
    this.scene = scene; this.clods = Array.from({ length: CLODS }, () => ({ life: 0 })); this.ci = 0;
    const white = new THREE.Color(1, 1, 1), many = (geo, mat, n) => { const m = new Swarm(geo, mat, n); m.frustumCulled = false; o3.scale.setScalar(0); o3.updateMatrix(); for (let i = 0; i < n; i++) { m.setMatrixAt(i, o3.matrix); m.setColorAt(i, white); } scene.add(m); return m; };
    this.mesh = many(new THREE.IcosahedronGeometry(.018, 1).scale(1.2, .75, 1), new THREE.MeshStandardMaterial({ roughness: .95 }), CLODS); this.mesh.castShadow = true;
    // dust: soft round sprites that swell and fade
    this.dust = Array.from({ length: DUST }, () => ({ life: 0 })); this.di = 0; const g = new THREE.BufferGeometry(); for (const [k, n] of [['position', 3], ['tint', 3], ['look', 2]]) g.setAttribute(k, new THREE.BufferAttribute(new Float32Array(DUST * n), n).setUsage(THREE.DynamicDrawUsage));
    this.cloud = new THREE.Points(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { h: { value: 800 }, sunC: AIR.light, sunD: AIR.sun }, vertexShader: 'attribute vec3 tint; attribute vec2 look; varying vec3 c; varying float a; uniform float h; void main(){ c = tint; a = look.y; vec4 p = modelViewMatrix * vec4(position, 1.); a *= smoothstep(.6, 2.5, -p.z); gl_Position = projectionMatrix * p; gl_PointSize = min(look.x * h * projectionMatrix[1][1] / -p.z, 420.); }', fragmentShader: 'varying vec3 c; varying float a; uniform vec3 sunC, sunD; void main(){ vec2 q = gl_PointCoord - .5; float r = length(q) * 2.; if (r > 1. || a < .004) discard; float puffy = .5 + .5 * sin(q.x * 13. + c.r * 90.) * sin(q.y * 11. + a * 40.); gl_FragColor = vec4(c * (sunC * (.1 + .06 * (sunD.x * q.x - q.y)) + .5), a * .42 * pow(1. - r * r, 1.7) * (.7 + .3 * puffy));\n#include <colorspace_fragment>\n}' })); this.cloud.frustumCulled = false; this.cloud.renderOrder = 5; scene.add(this.cloud);
    // tyre marks: ribbons of quads whose edges join up, in one ring buffer
    const q = this.trail = new THREE.BufferGeometry(), idx = []; for (const [k, n] of [['position', 3], ['uv', 2], ['color', 4]]) q.setAttribute(k, new THREE.BufferAttribute(new Float32Array(MARKS * 4 * n), n).setUsage(THREE.DynamicDrawUsage)); q.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(MARKS * 12).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3)); for (let i = 0; i < MARKS; i++) idx.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 1, i * 4 + 3, i * 4 + 2); q.setIndex(idx);
    this.marks = new THREE.Mesh(q, new THREE.MeshStandardMaterial({ roughness: .9, map: treads(), vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 })); this.marks.frustumCulled = false; this.marks.receiveShadow = true; this.marks.renderOrder = 1; scene.add(this.marks); this.mi = 0;
  }
  clear() { for (const q of [...this.clods, ...this.dust]) q.life = 0; this.trail.attributes.position.array.fill(0); this.trail.attributes.position.addUpdateRange(0, MARKS * 12); this.trail.attributes.position.needsUpdate = true; }
  clod(x, y, z, vx, vy, vz, col, size = 1, life = 2.2, wet = false) { const k = this.ci++ % CLODS; Object.assign(this.clods[k], { x, y, z, vx, vy, vz, size, life, max: life, wet, down: false, still: false, rx: Math.random() * 6, rz: Math.random() * 6, spin: rnd(16), floor: null, look: 0 }); this.mesh.setColorAt(k, col); this.mesh.instanceColor.needsUpdate = true; }
  puff(x, y, z, vx, vy, vz, col, size, a, life) { Object.assign(this.dust[this.di++ % DUST], { x, y, z, vx, vy, vz, r: col.r, g: col.g, b: col.b, size, a, life, max: life }); }
  /** what the ground is made of here: colour of the loose stuff, how loose, how dusty */
  at(T, s, d, wet, out = c1) {
    const W = T.width(s); if (Math.abs(d) > W + .2) { out.copy(PAL.grass[0]).lerp(PAL.dirt2, Math.random() * .7); return { loose: .7, dry: .3 * (1 - wet), wood: false }; }
    const mud = T.samp(T.mudM, s), rock = T.samp(T.rockM, s), hard = T.samp(T.bridgeM, s) > .4 || T.deck(s) > .2 || T.paved.some(([a, b]) => s >= a && s <= b);
    out.copy(PAL.dirt).lerp(PAL.dirt2, Math.random()).lerp(PAL.mud, clamp(mud * .8 + wet * .7, 0, 1)).lerp(PAL.stone, Math.random() < .12 + rock * .5 ? .85 : 0).multiplyScalar(.85 + Math.random() * .25);
    return { loose: hard ? .05 : lerp(1, .45, rock) * (1 + mud), dry: (1 - wet) * (1 - mud) * (hard ? .1 : 1), wood: hard };
  }
  burst(T, r, n, v, wet, col) {
    for (let i = 0; i < n; i++) { const g = this.at(T, r.s, r.d, wet); this.clod(r.x + rnd(.4), r.y + .1, r.z + rnd(.4), rnd(v) + Math.sin(r.yaw) * r.v * .4, 1 + Math.random() * v * 1.1, rnd(v) + Math.cos(r.yaw) * r.v * .4, col || c1, .7 + Math.random() * 1.3, 2.4); if (i % 3 === 0 && g.dry > .3) this.puff(r.x + rnd(.5), r.y + .2, r.z + rnd(.5), rnd(1.2), .5 + Math.random() * .6, rnd(1.2), c2.copy(c1).lerp(PAL.white, .25), .8, .34 * g.dry, 1.5); }
  }
  splash(r) { for (let i = 0; i < 14 + r.v * 3; i++) { const a = r.yaw + (i % 2 ? 1 : -1) * (.5 + Math.random() * .9), q = 1 + Math.random() * (1.2 + r.v * .28); this.clod(r.x + rnd(.25), r.y + .08, r.z + rnd(.25), Math.sin(a) * q + Math.sin(r.yaw) * r.v * .25, 1.2 + Math.random() * (1.2 + r.v * .14), Math.cos(a) * q + Math.cos(r.yaw) * r.v * .25, WATER, .35 + Math.random() * .5, .9, true); } }
  /** One simulation step of what both tyres of a rider kick up. `rich` 0..1 thins it out for riders further away. */
  tyres(T, r, dt, wet, rich = 1) {
    if (r.air || r.state !== 'ride' || r.v < .4 && !(r.wheelspin > .4)) return; const sx = Math.sin(r.yaw), sz = Math.cos(r.yaw), spin = r.wheelspin || 0, side = Math.abs(r.vl || 0), push = r.slipF || 0, v = r.v;
    for (const end of [0, 1]) { // 0 rear, 1 front
      const press = r.ends ? r.ends[end ? 0 : 1].n : 1; if (press < .15) continue; const slip = end ? push * 1.3 + (r.levF ?? +r.braking) * .7 : side + spin + (r.levR ?? +r.braking) * .9, corner = Math.abs(r.w || 0) * v * .09, hit = Math.max(0, press - 1.35);
      const rate = (v * .55 + (v > 6 ? (v - 6) * 1.5 : 0) + slip * 24 + corner * v * 1.6 + hit * v * 9 + (r.sprinting && !end ? 10 : 0)) * rich * dt; if (Math.random() > rate) continue;
      const at = end ? r.frame.a : -r.frame.b, x = r.x + sx * at, z = r.z + sz * at, g = this.at(T, r.s, r.d, wet); if (Math.random() > g.loose) { if (g.wood) continue; }
      const back = end ? .12 : .3, throwUp = clamp(v * .22, .5, 2.4) + spin * .35 + hit, out = (end ? 1 : .5) * rnd(.6 + v * .07), n = 1 + (Math.random() < slip * .5 ? 2 : 0) + (hit > .3 ? 2 : 0);
      const y = r.y + .05 + Math.tan(r.pitch || 0) * at;
      for (let i = 0; i < n; i++) this.clod(x + rnd(.06), y, z + rnd(.06), -sx * (v * back * Math.random() + spin * .9) + sz * (out - (r.vl || 0) * .6 + rnd(.5)) + sx * v * .3, throwUp * (.5 + Math.random() * .8), -sz * (v * back * Math.random() + spin * .9) - sx * (out - (r.vl || 0) * .6 + rnd(.5)) + sz * v * .3, c1, .3 + Math.random() ** 2 * 1.05, 1.6 + Math.random() * 1.6);
      if (g.dry > .15 && Math.random() < .75 + slip * .3) { const dusty = T.course.kind ? 1 : 1.45, big = clamp(.4 + v * .075 + slip * .35, .3, 1.8) * (T.course.kind ? 1 : 1.25); this.puff(x + rnd(.1), y + .08, z + rnd(.1), sx * v * .18 + rnd(.35), .25 + Math.random() * .4, sz * v * .18 + rnd(.35), c2.copy(PAL.dirt).lerp(PAL.white, .32), big, clamp((.14 + v * .024 + slip * .14 + hit * .14) * dusty, 0, .62) * g.dry, (1.1 + Math.random() * .9) * dusty); }
      else if (wet > .4 && Math.random() < .6) this.clod(x, y, z, -sx * v * .1 + rnd(.6), throwUp * 1.1, -sz * v * .1 + rnd(.6), WATER, .2 + Math.random() * .3, .7, true);
    }
  }
  /** Leaves a tread print wherever the tyres roll, growing right up to the contact patch; a skid smears it into a dark band. Call once a frame. */
  mark(T, r, wet) {
    const trod = r.trod || (r.trod = [null, null]), on = r.state === 'ride' && !r.air, sx = Math.sin(r.yaw), sz = Math.cos(r.yaw), { position, uv, color } = this.trail.attributes;
    for (const end of [0, 1]) {
      const at = end ? r.frame.a : -r.frame.b, x = r.x + sx * at, z = r.z + sz * at, load = r.ends ? r.ends[end ? 0 : 1] : { c: 1, n: 1 }, p = T.project(x, z, r.s, 5);
      if (!on || load.c <= 0 || Math.abs(p.d) > T.width(p.s) || T.samp(T.bridgeM, p.s) > .3 || T.deck(p.s) > .1 || Math.max(T.overRocks(x, z, r.yaw, p.s, .05), T.overRoots(x, z, r.yaw, p.s, .05)) > T.surf(p.s, p.d)) { trod[end] = null; continue; }
      const slip = clamp(end ? (r.slipF || 0) + (r.sliding === 'front' ? .4 : 0) : Math.abs(r.vl || 0) * .8 + (r.wheelspin || 0) * .6 + (r.v > 3 ? .45 * (r.levR ?? +r.braking) : 0), 0, 1), kind = r.setup?.[end ? 'front' : 'rear'], dry = 1 - wet;
      let t = trod[end], dx = t ? x - t.x : sx, dz = t ? z - t.z : sz; const L = Math.hypot(dx, dz); if (t && L < .03) continue; if (t && L > 2) t = null; dx /= L || 1; dz /= L || 1;
      const w = .042 + .018 * slip + .008 * wet, skid = slip > .55, col = skid || kind === 'slick' ? 2 : kind === 'semi' || kind === 'dry' ? 1 : 0, side = (q) => { const ex = x + dz * w * q, ez = z - dx * w * q, e = T.project(ex, ez, p.s, 4); return [ex, T.surf(e.s, e.d) + .02, ez]; }, edge = [side(-1), side(1)];
      c1.copy(PAL.dirt2).lerp(PAL.mud, .4 + .45 * wet).multiplyScalar(.62 - .2 * slip); const a = clamp((.42 + .3 * wet + .45 * slip) * clamp(.5 + load.n * .5, .5, 1.3), 0, .92);
      if (!t) { trod[end] = { x, z, edge, a: 0, v: 0, k: this.mi++ % MARKS }; continue; }
      const k = t.k * 4, v = t.v + L / .3, u0 = col / 3 + .004, u1 = (col + 1) / 3 - .004; [[t.edge[0], u0, t.v, t.a], [t.edge[1], u1, t.v, t.a], [edge[0], u0, v, a], [edge[1], u1, v, a]].forEach(([q, uu, vv, al], i) => { position.setXYZ(k + i, ...q); uv.setXY(k + i, uu, vv); color.setXYZW(k + i, c1.r, c1.g, c1.b, al); });
      if (L > .24) trod[end] = { x, z, edge, a, v: v % 1, k: this.mi++ % MARKS }; for (const a of [position, uv, color]) a.addUpdateRange(k * a.itemSize, 4 * a.itemSize); position.needsUpdate = uv.needsUpdate = color.needsUpdate = true;
    }
  }
  step(dt, T, s, height) {
    this.clods.forEach((q, i) => {
      if (q.life <= -1) return; q.life -= dt; if (q.life <= 0) { q.life = -2; o3.scale.setScalar(0); o3.updateMatrix(); this.mesh.setMatrixAt(i, o3.matrix); return; }
      if (!q.down) {
        q.vy -= 9.81 * dt; const drag = 1 - .5 * dt; q.vx *= drag; q.vz *= drag; q.x += q.vx * dt; q.y += q.vy * dt; q.z += q.vz * dt; q.rx += q.spin * dt; q.rz += q.spin * .7 * dt;
        if (q.floor === null || (q.vy < 0 && (q.look -= dt) <= 0)) { q.floor = T.ground(q.x, q.z, s, 12); q.look = .06; }
        if (q.y < q.floor + .02 && q.vy < 0) { q.y = q.floor + .02; if (q.wet) q.life = Math.min(q.life, .06); else if (q.vy < -.9) { q.vy *= -.32; q.vx *= .5; q.vz *= .5; q.spin *= .5; } else { q.down = true; } } // bounce, roll, lie still
      }
      if (q.down) { if (q.still && q.life > .34) return; q.still = true; } // lying where it fell: nothing to work out until it fades
      o3.position.set(q.x, q.y, q.z); o3.rotation.set(q.rx, 0, q.rz, 'XYZ'); o3.scale.setScalar(q.size * Math.min(1, q.life * 3)); o3.updateMatrix(); this.mesh.setMatrixAt(i, o3.matrix);
    }); this.mesh.instanceMatrix.needsUpdate = true;
    const { position, tint, look } = this.cloud.geometry.attributes; this.cloud.material.uniforms.h.value = height / 2;
    this.dust.forEach((q, i) => { q.life -= dt; if (q.life <= 0) { look.setXY(i, 0, 0); return; } const k = 1 - q.life / q.max, slow = 1 - 1.6 * dt; q.vx = q.vx * slow + .25 * dt; q.vz *= slow; q.vy *= slow; q.x += q.vx * dt; q.y += q.vy * dt; q.z += q.vz * dt; position.setXYZ(i, q.x, q.y, q.z); tint.setXYZ(i, q.r, q.g, q.b); look.setXY(i, q.size * (.5 + 2.2 * Math.sqrt(k)), q.a * Math.min(1, k * 9) * (1 - k) ** 1.2); });
    position.needsUpdate = tint.needsUpdate = look.needsUpdate = true;
  }
}
