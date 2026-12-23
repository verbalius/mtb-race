import * as THREE from 'three';

/**
 * Many copies of one small shape that move every frame, as one ordinary mesh.
 * Used like THREE.InstancedMesh, which some browsers draw black: they lose the colours that go with each copy.
 */
export class Swarm extends THREE.Mesh {
  constructor(shape, material, n) {
    const one = shape.index ? shape.toNonIndexed() : shape,
      geo = new THREE.BufferGeometry(),
      size = one.attributes.position.count;
    for (const k of ['position', 'normal', 'color'])
      geo.setAttribute(
        k,
        new THREE.BufferAttribute(new Float32Array(n * size * 3), 3).setUsage(THREE.DynamicDrawUsage),
      );
    material.vertexColors = true;
    super(geo, material);
    this.p = one.attributes.position.array;
    this.q = one.attributes.normal.array;
    this.size = size;
    this.gone = new Uint8Array(n).fill(1);
    this.moved = new Set();
    this.tinted = new Set();
    this.frustumCulled = false;
    // only the copies that changed go to the graphics card
    const mark = (changed, ...names) => ({
      set needsUpdate(v) {
        if (!v || !changed.size) return;
        const runs = [];
        for (const i of [...changed].sort((a, b) => a - b)) {
          const l = runs[runs.length - 1];
          l && i <= l[1] + 4 ? (l[1] = i) : runs.push([i, i]);
        }
        changed.clear();
        for (const k of names) {
          const a = geo.attributes[k],
            first = a.whole;
          if (first || a.updateRanges.length > 60) {
            a.clearUpdateRanges();
            a.whole = true;
          } else for (const [f, t] of runs) a.addUpdateRange(f * size * 3, (t - f + 1) * size * 3);
          a.needsUpdate = true;
        }
      },
    });
    this.instanceMatrix = mark(this.moved, 'position', 'normal');
    this.instanceColor = mark(this.tinted, 'color');
  }
  onBeforeRender() {
    const { position, normal, color } = this.geometry.attributes;
    position.whole = normal.whole = color.whole = false;
  } // it is on the card now
  /** draw only the first `n` copies */
  show(n) {
    this.geometry.setDrawRange(0, n * this.size);
  }
  setMatrixAt(i, m) {
    const e = m.elements,
      { p, q, size } = this,
      P = this.geometry.attributes.position.array,
      N = this.geometry.attributes.normal.array,
      at = i * size * 3,
      none = !e[0] && !e[5] && !e[10] && !e[1] && !e[2];
    if (none) {
      if (!this.gone[i]) {
        P.fill(0, at, at + size * 3);
        this.moved.add(i);
      }
      this.gone[i] = 1;
      return;
    }
    this.gone[i] = 0;
    this.moved.add(i);
    for (let k = 0; k < size * 3; k += 3) {
      const x = p[k],
        y = p[k + 1],
        z = p[k + 2],
        u = q[k],
        v = q[k + 1],
        w = q[k + 2],
        o = at + k;
      P[o] = e[0] * x + e[4] * y + e[8] * z + e[12];
      P[o + 1] = e[1] * x + e[5] * y + e[9] * z + e[13];
      P[o + 2] = e[2] * x + e[6] * y + e[10] * z + e[14];
      const a = e[0] * u + e[4] * v + e[8] * w,
        b = e[1] * u + e[5] * v + e[9] * w,
        c = e[2] * u + e[6] * v + e[10] * w,
        l = 1 / (Math.sqrt(a * a + b * b + c * c) || 1);
      N[o] = a * l;
      N[o + 1] = b * l;
      N[o + 2] = c * l;
    }
  }
  setColorAt(i, c) {
    this.tinted.add(i);
    const C = this.geometry.attributes.color.array;
    for (let k = i * this.size * 3, end = k + this.size * 3; k < end; k += 3) {
      C[k] = c.r;
      C[k + 1] = c.g;
      C[k + 2] = c.b;
    }
  }
}
