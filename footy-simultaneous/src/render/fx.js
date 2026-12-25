import * as THREE from 'three';
import { PITCH, TEAMS, easeOut } from './viewConfig.js';

const N = 420;
// rings stay on the pitch
const EDGES = [[1, 0, PITCH.hx], [-1, 0, PITCH.hx], [0, 1, PITCH.hz], [0, -1, PITCH.hz]].map(([x, z, d]) => new THREE.Plane(new THREE.Vector3(x, 0, z), d));
const THICK = new THREE.RingGeometry(0.88, 1, 56).rotateX(-Math.PI / 2);
const THIN = new THREE.RingGeometry(0.972, 1, 96).rotateX(-Math.PI / 2);

export class Fx {
  constructor(scene) {
    const g = (this.geo = new THREE.BufferGeometry());
    this.p = new Float32Array(N * 3);
    this.c = new Float32Array(N * 3);
    this.v = new Float32Array(N * 3);
    this.life = new Float32Array(N);
    this.max = new Float32Array(N).fill(1);
    this.col = Array.from({ length: N }, () => new THREE.Color());
    this.p.fill(-99);
    g.setAttribute('position', new THREE.BufferAttribute(this.p, 3));
    g.setAttribute('color', new THREE.BufferAttribute(this.c, 3));
    const pts = new THREE.Points(g, new THREE.PointsMaterial({ size: 0.9, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    pts.frustumCulled = false;
    pts.renderOrder = 8;
    scene.add(pts);
    this.next = 0;
    this.rings = Array.from({ length: 14 }, () => {
      const m = new THREE.Mesh(THICK, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, clippingPlanes: EDGES }));
      m.visible = false;
      m.position.y = 0.04;
      m.renderOrder = 4;
      scene.add(m);
      return { m, t: 1, d: 1, r: 1, a: 1 };
    });
    this.nextRing = 0;
  }

  ring(x, z, color, r = 1.4, d = 0.45, a = 0.8, delay = 0) {
    const k = this.rings[this.nextRing++ % this.rings.length];
    k.m.position.set(x, 0.04, z);
    k.m.geometry = r > 3 ? THIN : THICK;
    k.m.material.color.set(color);
    Object.assign(k, { t: -delay, d, r, a });
  }

  burst(x, y, z, color, n, speed, up, life = 0.5, dir = null) {
    const col = new THREE.Color(color);
    for (let i = 0; i < n; i++) {
      const j = this.next++ % N, a = Math.random() * 6.283, s = speed * (0.3 + Math.random() * 0.7);
      this.p.set([x, y, z], j * 3);
      this.v.set([Math.cos(a) * s + (dir ? dir.x * speed : 0), up * (0.3 + Math.random()), Math.sin(a) * s + (dir ? dir.z * speed : 0)], j * 3);
      this.life[j] = this.max[j] = life * (0.6 + Math.random() * 0.7);
      this.col[j].copy(col).lerp(new THREE.Color(0xffffff), Math.random() * 0.5);
    }
  }

  goal(x, z, team) {
    const c = TEAMS[team].color;
    for (let i = 0; i < 4; i++) this.ring(x, z, i % 2 ? 0xffffff : c, 5 + i * 3.4, 1.1 + i * 0.2, 0.55, i * 0.12);
    const s = Math.sign(x);
    this.burst(x, 0.6, z, c, 130, 5, 7.5, 1.4, { x: -s * 0.7, z: 0 });
    this.burst(x, 0.4, z, 0xffffff, 50, 7, 4, 0.8);
  }

  update(dt) {
    for (let j = 0; j < N; j++) {
      if (this.life[j] <= 0) continue;
      this.life[j] -= dt;
      const i = j * 3;
      if (this.life[j] <= 0) { this.p[i + 1] = -99; continue; }
      this.v[i + 1] -= 13 * dt;
      const drag = Math.exp(-2.2 * dt);
      this.v[i] *= drag; this.v[i + 2] *= drag;
      for (let k = 0; k < 3; k++) this.p[i + k] += this.v[i + k] * dt;
      if (this.p[i + 1] < 0.05) { this.p[i + 1] = 0.05; this.v[i + 1] *= -0.35; }
      const f = Math.min(1, (this.life[j] / this.max[j]) * 1.6), c = this.col[j];
      this.c[i] = c.r * f; this.c[i + 1] = c.g * f; this.c[i + 2] = c.b * f;
    }
    this.geo.attributes.position.needsUpdate = this.geo.attributes.color.needsUpdate = true;
    for (const k of this.rings) {
      k.t += dt;
      const f = k.t / k.d;
      k.m.visible = f >= 0 && f < 1;
      if (!k.m.visible) continue;
      k.m.scale.setScalar(0.2 + k.r * easeOut(f));
      k.m.material.opacity = k.a * (1 - f) ** 1.5;
    }
  }
}
