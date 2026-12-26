import * as THREE from 'three';
import { clamp, lerp } from './track.js';

// From the bare scene to the finished picture: the world is drawn with its real range of brightness, then shade in the corners, haze, glow and sun rays are added,
// and the result is exposed like a photograph. It watches how fast frames come and lowers the inner resolution before the game starts to stutter.

const TRI = new THREE.BufferGeometry();
TRI.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
const NONE = new THREE.DataTexture(new Uint8Array(4), 1, 1);
NONE.needsUpdate = true; // black
/** An action camera on the helmet, after the DJI Osmo Action 6: 155 degrees from corner to corner of its nearly square sensor, which leaves about 144 in a wide picture. Straight lines bow outwards the further they are from the middle. */
export const ACTION = { across: 144 };
const pass = (fragmentShader, uniforms, extra = {}) =>
  new THREE.ShaderMaterial({
    vertexShader: 'varying vec2 u; void main(){ u = position.xy * .5 + .5; gl_Position = vec4(position.xy, 0., 1.); }',
    fragmentShader: 'varying vec2 u;\n' + fragmentShader,
    uniforms,
    depthTest: false,
    depthWrite: false,
    ...extra,
  });
// a depth always goes with the exact spot it was measured at: half a pixel out, and flat ground gets dark stripes across it
const DEPTH =
  'uniform sampler2D tDepth; uniform mat4 iProj; vec2 texel(vec2 q) { vec2 z = vec2(textureSize(tDepth, 0)); return (min(floor(q * z), z - 1.) + .5) / z; } vec3 seen(vec2 k) { vec2 q = texel(k); vec4 p = iProj * vec4(vec3(q, texture2D(tDepth, q).x) * 2. - 1., 1.); return p.xyz / p.w; }';

export class Lens {
  constructor(renderer) {
    this.r = renderer;
    renderer.toneMapping = THREE.NoToneMapping;
    this.scale = 1;
    this.slow = 0;
    this.calm = 0;
    this.last = 0;
    this.patience = 8000;
    this.ceiling = 1;
    this.auto = true;
    this.exposure = 1;
    const gl = renderer.getContext();
    this.half = !!gl.getExtension('EXT_color_buffer_float') || !!gl.getExtension('EXT_color_buffer_half_float');
    const target = (o = {}) =>
      new THREE.WebGLRenderTarget(4, 4, {
        type: this.half ? THREE.HalfFloatType : THREE.UnsignedByteType,
        depthBuffer: false,
        ...o,
      });
    this.scene = target({ depthBuffer: true, samples: 4 });
    this.scene.depthTexture = new THREE.DepthTexture(4, 4, THREE.UnsignedIntType);
    this.shade = [0, 1].map(() => target({ type: THREE.UnsignedByteType }));
    this.glow = Array.from({ length: 5 }, () => target());
    this.rise = Array.from({ length: 4 }, () => target());
    this.ray = target();
    this.screen = new THREE.Mesh(TRI);
    this.screen.frustumCulled = false;
    this.stage = new THREE.Scene();
    this.stage.add(this.screen);
    this.eye = new THREE.Camera();
    const v = (value) => ({ value }),
      depth = { tDepth: v(this.scene.depthTexture), iProj: v(new THREE.Matrix4()) };
    this.depth = depth;
    this.ao = pass(
      `${DEPTH} uniform mat4 proj; uniform vec2 px;
      void main(){ vec2 m = texel(u + px * .25); float d = texture2D(tDepth, m).x; if (d >= 1.) { gl_FragColor = vec4(1.); return; } vec3 p = seen(m);
        vec3 r = seen(m + vec2(px.x, 0.)) - p, l = p - seen(m - vec2(px.x, 0.)), t = seen(m + vec2(0., px.y)) - p, b = p - seen(m - vec2(0., px.y)); vec3 n = normalize(cross(abs(r.z) < abs(l.z) ? r : l, abs(t.z) < abs(b.z) ? t : b));
        float turn = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))) * 6.283, sum = 0., reach = .75, w = reach * proj[1][1] / -p.z * .5;
        w = min(w, .16); if (w < px.y * 1.5) { gl_FragColor = vec4(1.); return; }
        for (int i = 0; i < 12; i++) { float q = (float(i) + .5) / 12., a = float(i) * 2.39996 + turn; vec3 o = seen(m + vec2(cos(a) * proj[0][0] / proj[1][1], sin(a)) * w * q) - p; float dd = dot(o, o); sum += max(0., dot(o, n) - .02 - .004 * -p.z) / (dd + .02) * smoothstep(reach * reach * 1.6, 0., dd); }
        gl_FragColor = vec4(vec3(clamp(1. - sum * .2, 0., 1.)), 1.); }`,
      { ...depth, proj: v(new THREE.Matrix4()), px: v(new THREE.Vector2()) },
    );
    this.soft = pass(
      `uniform sampler2D tMap; uniform vec2 px; ${DEPTH} void main(){ float z = seen(u).z, s = 0., n = 0.; for (int y = -2; y < 2; y++) for (int x = -2; x < 2; x++) { vec2 q = u + (vec2(x, y) + .5) * px; float w = max(.001, 1. - abs(seen(q).z - z) * 3.5 / max(1., -z * .15)); s += texture2D(tMap, q).x * w; n += w; } gl_FragColor = vec4(vec3(s / n), 1.); }`,
      { tMap: v(null), px: v(new THREE.Vector2()), ...depth },
    );
    this.down = pass(
      `uniform sampler2D tMap; uniform vec2 px; uniform float cut; void main(){ vec3 c = vec3(0.); for (int y = 0; y < 2; y++) for (int x = 0; x < 2; x++) { vec3 s = min(texture2D(tMap, u + (vec2(x, y) * 2. - 1.) * px).rgb, vec3(24.)); c += s / (1. + (cut > 0. ? dot(s, vec3(.3)) : 0.)); } c *= .25; if (cut > 0.) { float l = dot(c, vec3(.3, .6, .1)); c /= max(.05, 1. - min(.95, l)); l = max(c.r, max(c.g, c.b)); c *= max(0., l - cut) / max(l, .001); } gl_FragColor = vec4(c, 1.); }`,
      { tMap: v(null), px: v(new THREE.Vector2()), cut: v(0) },
    );
    this.up = pass(
      `uniform sampler2D tMap, tAdd; uniform vec2 px; void main(){ vec3 c = texture2D(tMap, u).rgb * .25; for (int i = 0; i < 4; i++) { vec2 o = i < 2 ? vec2(float(i) * 2. - 1., 0.) : vec2(0., float(i) * 2. - 5.); c += texture2D(tMap, u + o * px).rgb * .125 + texture2D(tMap, u + (o + o.yx * (o.x + o.y)) * px).rgb * .0625; } gl_FragColor = vec4(texture2D(tAdd, u).rgb + c, 1.); }`,
      { tMap: v(null), tAdd: v(null), px: v(new THREE.Vector2()) },
    );
    this.rays = pass(
      `uniform sampler2D tMap, tDepth; uniform vec3 at; void main(){ vec3 c = vec3(0.); vec2 to = (at.xy - u) * .8; float j = fract(52.98 * fract(dot(gl_FragCoord.xy, vec2(.0671, .00583)))), f = 1.; for (int i = 0; i < 22; i++) { vec2 q = u + to * (float(i) + j) / 22.; if (q.x > 0. && q.x < 1. && q.y > 0. && q.y < 1.) c += min(texture2D(tMap, q).rgb, vec3(6.)) * step(1., texture2D(tDepth, q).x) * exp(-length((q - at.xy) * vec2(1.6, 1.)) * 4.5) * f; f *= .95; } gl_FragColor = vec4(c / 22. * at.z, 1.); }`,
      { tMap: v(null), tDepth: depth.tDepth, at: v(new THREE.Vector3()) },
    );
    this.flat = target({ type: THREE.UnsignedByteType });
    this.warp = pass(
      `uniform sampler2D tMap; uniform vec2 px; uniform float half_, aspect, fast;
      vec2 from(vec2 q) { vec2 p = (q * 2. - 1.) * vec2(aspect, 1.) / length(vec2(aspect, 1.)); float r = max(length(p), 1e-5); return p / r * tan(2. * atan(r * tan(half_ * .5))) / tan(half_) * length(vec2(aspect, 1.)) / vec2(aspect, 1.) * .5 + .5; }
      void main(){ vec2 q = from(u), o = u - .5, d = from(u - o * .1) - q; vec3 c = texture2D(tMap, q).rgb, n = (texture2D(tMap, q + vec2(px.x, 0.)).rgb + texture2D(tMap, q - vec2(px.x, 0.)).rgb + texture2D(tMap, q + vec2(0., px.y)).rgb + texture2D(tMap, q - vec2(0., px.y)).rgb) * .25; float r = length(o), edge = smoothstep(.2, .7, r);
        c = c + (c - n) * .45 * (1. - r);
        if (edge > 0.) { float j = fract(52.98 * fract(dot(gl_FragCoord.xy, vec2(.0671, .00583)))); vec3 s = vec3(0.); for (int i = 0; i < 6; i++) { vec2 k = q + d * ((float(i) + j) / 6. * .55 * fast * edge); s += vec3(texture2D(tMap, k - d * .055 * edge).r, texture2D(tMap, k).g, texture2D(tMap, k + d * .055 * edge).b); } c = mix(c, s / 6., smoothstep(0., .3, edge)); } // towards the rim the glass smears outwards, more the faster it goes, and splits the colours a little
        c = clamp(c, 0., 1.); c = mix(c, c * c * (3. - 2. * c), .2); gl_FragColor = vec4(c * (1. - r * r * .55), 1.); }`, // the middle is stretched most, so it is sharpened most
      {
        tMap: v(this.flat.texture),
        px: v(new THREE.Vector2()),
        half_: v((ACTION.across * Math.PI) / 360),
        aspect: v(1),
        fast: v(0),
      },
    );
    this.final = pass(
      `uniform sampler2D tMap, tAO, tGlow, tRay; ${DEPTH} uniform mat4 world; uniform vec3 haze, sunC, sunD; uniform vec4 air; uniform vec2 px; uniform float expose, bright, grain, plain, shutter, rush; uniform mat4 was; uniform vec4 keep[4];
      vec3 film(vec3 c) { c = mat3(.59719, .076, .0284, .35458, .90834, .13383, .04823, .01566, .83777) * c; vec3 a = c * (c + .0245786) - .000090537, b = c * (.983729 * c + .432951) + .238081; return clamp(mat3(1.60475, -.10208, -.00327, -.53108, 1.10813, -.07276, -.07367, -.00605, 1.07602) * (a / b), 0., 1.); }
      void main(){ vec3 c = texture2D(tMap, u).rgb; float d = texture2D(tDepth, u).x;
        if (shutter > 0.) { vec3 p = seen(u); vec4 W = world * vec4(p, 1.), q = was * W; vec2 m = (u - (q.xy / q.w * .5 + .5)) * shutter; float side = rush * smoothstep(.12, .46, length((u - .5) * vec2(1., .85))); m *= 1. + 1.2 * side; float l = length(m), sharp = 1.; for (int i = 0; i < 4; i++) sharp *= smoothstep(keep[i].w, keep[i].w * 1.35, length(W.xyz - keep[i].xyz)); m *= sharp * min(1., (.03 + .05 * side) / max(l, 1e-5)); // the ground rushes past; the riders you are looking at stay sharp
          if (q.w > 0. && dot(m, m) > px.x * px.x * 2.) { float n = 1., far = length(p) * .8, j = fract(52.98 * fract(dot(gl_FragCoord.xy, vec2(.0671, .00583)))) - .5; float N = rush > 0. ? 15. : 10.; for (int i = 0; i < 16; i++) { if (float(i) > N) break; vec2 s = clamp(u + m * ((float(i) + j) / N - .5), px, 1. - px); if (length(seen(s)) < far) continue; c += texture2D(tMap, s).rgb; n += 1.; } c /= n; } }
        vec3 near = (texture2D(tMap, u + vec2(px.x, 0.)).rgb + texture2D(tMap, u - vec2(px.x, 0.)).rgb + texture2D(tMap, u + vec2(0., px.y)).rgb + texture2D(tMap, u - vec2(0., px.y)).rgb) * .25; c = max(c + (c - near) * .35 / (1. + dot(near, vec3(1.))), 0.); // a touch of sharpness
        if (d < 1.) { vec3 p = seen(u), dir = normalize(mat3(world) * p); float far = length(p), y = (world * vec4(p, 1.)).y;
          c *= mix(vec3(1.), pow(vec3(texture2D(tAO, u).x), vec3(1., 1.05, 1.1)), exp(-far * .012));
          float thick = pow(max(0., far - air.x) / air.y, air.z) * exp(-max(0., y - air.w) * .006), f = 1. - exp(-thick), s = max(0., dot(dir, sunD));
          c = mix(c, haze + sunC * (pow(s, 6.) * .3 + pow(s, 48.) * .4), f); }
        c += texture2D(tGlow, u).rgb * .055 + texture2D(tRay, u).rgb;
        vec2 e = u - .5; c *= 1. - dot(e, e) * .42; c = film(c * expose * 1.5); float g = dot(c, vec3(.299, .587, .114)); c = mix(vec3(g), c, 1.06);
        c = mix(c * 12.92, 1.055 * pow(c, vec3(1. / 2.4)) - .055, step(.0031308, c)); c += (fract(sin(dot(gl_FragCoord.xy + grain, vec2(12.9898, 78.233))) * 43758.5) - .5) * .012; gl_FragColor = vec4(c * bright, 1.); }`,
      {
        tMap: v(this.scene.texture),
        tAO: v(this.shade[1].texture),
        tGlow: v(this.rise[0].texture),
        tRay: v(this.ray.texture),
        ...depth,
        world: v(new THREE.Matrix4()),
        was: v(new THREE.Matrix4()),
        shutter: v(0),
        rush: v(0), // the helmet camera: the trees at the sides streak past, the trail ahead stays readable
        keep: v(Array.from({ length: 4 }, () => new THREE.Vector4(0, -999, 0, 1))),
        haze: v(new THREE.Color()),
        sunC: v(new THREE.Color()),
        sunD: v(new THREE.Vector3(0, 1, 0)),
        air: v(new THREE.Vector4(20, 900, 1, 0)),
        px: v(new THREE.Vector2()),
        expose: v(1),
        bright: v(1),
        grain: v(0),
        plain: v(0),
      },
    );
  }
  /** How wide the camera has to see (degrees, top to bottom) for the bent picture to reach into the corners */
  wide(aspect) {
    return (2 * Math.atan(Math.tan((ACTION.across * Math.PI) / 360) / Math.hypot(1, aspect)) * 180) / Math.PI;
  }
  /** Where something at x, y (-1 to 1) of the straight picture ends up in the bent one. */
  bend(v, aspect) {
    if (!this.action || v.z > 1) return v;
    const half = (ACTION.across * Math.PI) / 360,
      long = Math.hypot(aspect, 1),
      r = Math.hypot(v.x * aspect, v.y) / long || 1e-6,
      k = Math.tan(Math.atan(r * Math.tan(half)) / 2) / Math.tan(half / 2) / r;
    v.x *= k;
    v.y *= k;
    return v;
  }
  /** What draws the picture: { name, soft }. `soft`: no graphics card at all, the processor does it, because the browser's hardware acceleration is off or missing */
  card() {
    const gl = this.r.getContext(),
      e = gl.getExtension('WEBGL_debug_renderer_info'),
      name = String(gl.getParameter(e ? e.UNMASKED_RENDERER_WEBGL : gl.RENDERER) || '');
    return {
      name:
        name
          .replace(/^ANGLE \((.*)\)$/, '$1')
          .split(',')
          .map((q) => q.trim())
          .find((q, i) => i && q)
          ?.replace(/^ANGLE Metal Renderer: | Direct3D.*$| \(0x.*$/g, '') || name,
      soft: /swiftshader|llvmpipe|softpipe|software|basic render/i.test(name),
    };
  }
  /** no graphics card: begin with few pixels rather than stutter down to them */
  modest() {
    this.scale = this.ceiling = 0.5;
    this._light();
    this._fit();
  }
  /** the action camera on or off */
  helmet(on) {
    if (!!this.action === on) return;
    this.action = on;
    this._fit();
  }
  size(w, h, ratio) {
    this.w = w;
    this.h = h;
    this.ratio = ratio;
    this._fit();
  }
  _fit() {
    const k = Math.min(this.ratio, 1.4) * this.scale * (this.action && !this.lite ? 1.3 : 1), // the bent picture magnifies the middle
      W = Math.max(64, Math.round(this.w * k)),
      H = Math.max(64, Math.round(this.h * k));
    if (this.scene.width === W && this.scene.height === H) return;
    this.scene.setSize(W, H);
    this.scene.depthTexture.image.width = W;
    this.scene.depthTexture.image.height = H;
    const at = (t, q) => t.setSize(Math.max(2, W >> q), Math.max(2, H >> q));
    this.flat.setSize(W, H);
    this.shade.forEach((t) => at(t, 1));
    this.glow.forEach((t, i) => at(t, i + 1));
    this.rise.forEach((t, i) => at(t, i + 1));
    at(this.ray, 2);
  }
  /** a weak graphics card also gives up edge smoothing and the finest shadows */
  _light() {
    this.lite = true;
    this.scene.samples = 0;
    this.scene.dispose();
    this.onlite?.(true);
  }
  /** keep the game fluent: fewer pixels when frames come late, more again after a calm while */
  pace(now) {
    const dt = now - this.last;
    this.last = now;
    if (!this.auto || dt > 250 || dt <= 0) return;
    this.avg = lerp(this.avg ?? dt, dt, 0.05);
    if (this.avg > 21) {
      this.calm = 0;
      if ((this.slow += dt) > 900 && this.scale > 0.45) {
        this.scale = Math.max(0.45, this.scale * 0.86);
        this.ceiling = Math.min(this.ceiling, this.scale * 1.09);
        if (this.tried) {
          this.tried = false;
          this.patience = Math.min(120000, this.patience * 2);
        }
        this.slow = 0;
        this.avg = 17;
        this._fit();
      } else if (this.slow > 2500 && !this.lite) this._light();
    } else {
      this.slow = Math.max(0, this.slow - dt);
      if (this.avg < 18 && this.scale < this.ceiling && (this.calm += dt) > 5000) {
        this.scale = Math.min(this.ceiling, this.scale * 1.08);
        this.calm = 0;
        this._fit();
      } else if (
        this.avg < 18 &&
        this.scale >= this.ceiling &&
        (this.scale < 1 || this.lite) &&
        (this.calm += dt) > this.patience
      ) {
        // the busy moment may be over: try a little more, less often each time it fails
        this.calm = 0;
        this.tried = true;
        if (this.ceiling < 1) this.ceiling = Math.min(1, this.ceiling * 1.12);
        else {
          this.lite = false;
          this.scene.samples = 4;
          this.scene.dispose();
          this.onlite?.(false);
        }
      }
    }
  }
  _draw(mat, to) {
    this.screen.material = mat;
    this.r.setRenderTarget(to);
    this.r.render(this.stage, this.eye);
  }
  /** sky: { haze, sun, dir, clear, reach, bend, base, expose } from the weather */
  render(scene, cam, sky, now = 0, keep = null) {
    const R = this.r,
      F = this.final.uniforms,
      D = this.depth,
      clear = R.autoClear;
    R.info.autoReset = false;
    R.info.reset();
    R.setRenderTarget(this.scene);
    R.render(scene, cam);
    R.shadowMap.autoUpdate = false;
    D.iProj.value.copy(cam.projectionMatrixInverse);
    const w = this.scene.width,
      h = this.scene.height;
    this.ao.uniforms.proj.value.copy(cam.projectionMatrix);
    this.ao.uniforms.px.value.set(1 / w, 1 / h);
    this._draw(this.ao, this.shade[0]);
    this.soft.uniforms.tMap.value = this.shade[0].texture;
    this.soft.uniforms.px.value.set(2 / w, 2 / h);
    this._draw(this.soft, this.shade[1]);
    let from = this.scene;
    this.glow.forEach((t, i) => {
      const q = this.down.uniforms;
      q.tMap.value = from.texture;
      q.px.value.set(0.5 / from.width, 0.5 / from.height);
      q.cut.value = i ? 0 : 1.1 / sky.expose;
      this._draw(this.down, t);
      from = t;
    });
    from = this.glow[4];
    for (let i = 3; i >= 0; i--) {
      const q = this.up.uniforms;
      q.tMap.value = from.texture;
      q.tAdd.value = this.glow[i].texture;
      q.px.value.set(1 / from.width, 1 / from.height);
      this._draw(this.up, this.rise[i]);
      from = this.rise[i];
    }
    const s = this.spot || (this.spot = new THREE.Vector3());
    s.copy(sky.dir).transformDirection(cam.matrixWorldInverse);
    const front = -s.z;
    s.multiplyScalar(100).applyMatrix4(cam.projectionMatrix);
    const out = Math.max(Math.abs(s.x), Math.abs(s.y));
    const beam = front > 0.05 ? clamp(1.9 - out, 0, 1) * sky.clear * 0.55 : 0;
    if (beam > 0) {
      this.rays.uniforms.tMap.value = this.scene.texture;
      this.rays.uniforms.at.value.set(s.x * 0.5 + 0.5, s.y * 0.5 + 0.5, beam);
      this._draw(this.rays, this.ray);
    }
    F.tRay.value = beam > 0 ? this.ray.texture : NONE; // the sun is out of the picture most of the time, and its rays are the dearest effect of all
    {
      // how far the view moved since the last picture; a cut to another camera is not movement
      const past = (this.past ||= { pos: new THREE.Vector3(1e9), vp: new THREE.Matrix4(), t: 0 }),
        dt = clamp(now - past.t, 0.004, 0.1),
        e = cam.matrixWorld.elements,
        moved = Math.hypot(e[12] - past.pos.x, e[13] - past.pos.y, e[14] - past.pos.z),
        ok = keep && !this.lite && moved < 60 * dt && now > past.t;
      F.shutter.value = ok ? 0.55 * Math.min(1.5, 0.0167 / dt) : 0;
      const go = clamp(((this.going || 0) - 2) / 10, 0, 1); // how fast the rider goes: 0 at a walk, 1 from 43 km/h
      F.rush.value = this.action ? 0.35 + go : 0;
      this.warp.uniforms.fast.value = ok ? go : 0;
      F.was.value.copy(past.vp);
      past.vp.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
      past.pos.set(e[12], e[13], e[14]);
      past.t = now;
      for (let i = 0; i < 4; i++) {
        const r = keep?.[i],
          q = F.keep.value[i];
        r ? q.set(r.x, r.y + 0.9, r.z, 1.35) : q.set(0, -9999, 0, 1);
      }
    }
    F.world.value.copy(cam.matrixWorld);
    F.haze.value.copy(sky.haze);
    F.sunC.value.copy(sky.sun);
    F.sunD.value.copy(sky.dir);
    F.air.value.set(sky.from, sky.reach, sky.bend, sky.base);
    F.px.value.set(1 / w, 1 / h);
    F.expose.value = sky.expose * this.exposure;
    F.grain.value = ((now * 60) | 0) % 61;
    if (this.action) {
      this._draw(this.final, this.flat);
      this.warp.uniforms.px.value.set(1 / w, 1 / h);
      this.warp.uniforms.aspect.value = cam.aspect;
      this._draw(this.warp, null);
    } else this._draw(this.final, null);
    R.shadowMap.autoUpdate = true;
    R.autoClear = clear;
  }
}
