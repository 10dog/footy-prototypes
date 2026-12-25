import * as THREE from 'three';
import { COLORS } from './theme.js';

// Pixel-width polyline with a built-in dark border and optional marching dashes.
const res = { value: new THREE.Vector2(1, 1) };
const time = { value: 0 };
export function ribbonFrame(w, h, t) { res.value.set(w, h); time.value = t; }

const VERT = `
attribute vec3 prev; attribute vec3 next; attribute vec2 side; attribute vec4 tint;
uniform vec2 res; uniform float width;
varying float vS; varying float vD; varying vec4 vC;
void main(){
  mat4 pv = projectionMatrix * modelViewMatrix;
  vec4 c = pv * vec4(position,1.), p = pv * vec4(prev,1.), n = pv * vec4(next,1.);
  vec2 d = (n.xy/n.w - p.xy/p.w) * res;
  float l = length(d); d = l > .001 ? d/l : vec2(1.,0.);
  c.xy += vec2(-d.y, d.x) * side.x * width / res * c.w;
  gl_Position = c; vS = side.x; vD = side.y; vC = tint;
}`;
const FRAG = `
uniform vec3 ink; uniform float border; uniform vec2 dash; uniform float march; uniform float time; uniform float opacity;
varying float vS; varying float vD; varying vec4 vC;
void main(){
  if (dash.x > 0. && mod(vD - time*march, dash.x + dash.y) > dash.x) discard;
  float e = smoothstep(1.-border-.12, 1.-border, abs(vS));
  gl_FragColor = vec4(mix(vC.rgb, ink, border > 0. ? e : 0.), vC.a * opacity);
  #include <colorspace_fragment>
}`;

export class Ribbon {
  constructor({ max = 200, width = 5, border = 0, dash = [0, 0], march = 0, depthTest = true, opacity = 1, order = 5 } = {}) {
    this.max = max;
    const g = new THREE.BufferGeometry();
    const attr = (n, s) => { const a = new THREE.BufferAttribute(new Float32Array(max * 2 * s), s); a.setUsage(THREE.DynamicDrawUsage); g.setAttribute(n, a); return a.array; };
    this.pos = attr('position', 3); this.prev = attr('prev', 3); this.next = attr('next', 3);
    this.side = attr('side', 2); this.tint = attr('tint', 4);
    const idx = [];
    for (let i = 0; i < max - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    g.setIndex(idx);
    this.mat = new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthTest, depthWrite: false, side: THREE.DoubleSide,
      uniforms: { res, time, width: { value: width }, ink: { value: new THREE.Color(COLORS.ink) }, border: { value: border }, dash: { value: new THREE.Vector2(...dash) }, march: { value: march }, opacity: { value: opacity } },
    });
    this.mesh = new THREE.Mesh(g, this.mat);
    this.mesh.frustumCulled = false; this.mesh.renderOrder = order; this.mesh.visible = false;
  }
  // shade(i, point, dist) writes [r,g,b,a] into out
  set(pts, shade) {
    const n = Math.min(pts.length, this.max);
    this.mesh.visible = n > 1;
    if (n < 2) return;
    const out = [1, 1, 1, 1];
    let dist = 0;
    for (let i = 0; i < n; i++) {
      const p = pts[i], a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)];
      if (i) dist += Math.hypot(p.x - a.x, p.y - a.y, p.z - a.z);
      shade(i, p, dist, out);
      for (let s = 0; s < 2; s++) {
        const k = i * 2 + s;
        this.pos.set([p.x, p.y, p.z], k * 3); this.prev.set([a.x, a.y, a.z], k * 3); this.next.set([b.x, b.y, b.z], k * 3);
        this.side.set([s ? 1 : -1, dist], k * 2); this.tint.set(out, k * 4);
      }
    }
    const at = this.mesh.geometry.attributes;
    for (const k in at) at[k].needsUpdate = true;
    this.mesh.geometry.setDrawRange(0, (n - 1) * 6);
  }
  hide() { this.mesh.visible = false; }
}
export const flat = (hex, a = 1) => { const c = new THREE.Color(hex); return (i, p, d, o) => { o[0] = c.r; o[1] = c.g; o[2] = c.b; o[3] = a; }; };
