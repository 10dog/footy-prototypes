// Pooled particles: grass puffs, paper confetti, and the ring under whoever has the ball.
import * as THREE from 'three';
import { damp } from './theme.js';

class Pool {
  constructor(scene, geo, mat, max) {
    this.mesh = new THREE.InstancedMesh(geo, mat, max); this.mesh.frustumCulled = false; this.max = max; this.items = []; this.mesh.count = 0;
    this.mesh.setColorAt(0, new THREE.Color(1, 1, 1)); scene.add(this.mesh);
    this.M = new THREE.Matrix4(); this.q = new THREE.Quaternion(); this.e = new THREE.Euler(); this.v = new THREE.Vector3(); this.s = new THREE.Vector3(); this.c = new THREE.Color();
  }
  add(p) { if (this.items.length >= this.max) this.items.shift(); this.items.push({ t: 0, rx: 0, ry: 0, rz: 0, ...p }); }
  update(dt, move) {
    this.items = this.items.filter((p) => (p.t += dt) < p.life);
    this.items.forEach((p, i) => {
      const k = move(p, dt);
      this.q.setFromEuler(this.e.set(p.rx, p.ry, p.rz));
      this.mesh.setMatrixAt(i, this.M.compose(this.v.set(p.x, p.y, p.z), this.q, this.s.setScalar(Math.max(k, 0.0001))));
      this.mesh.setColorAt(i, this.c.set(p.color));
    });
    this.mesh.count = this.items.length; this.mesh.instanceMatrix.needsUpdate = true; this.mesh.instanceColor.needsUpdate = true;
  }
}

const R = Math.random;
export class Fx {
  constructor(scene) {
    this.puffs = new Pool(scene, new THREE.IcosahedronGeometry(0.16, 0), new THREE.MeshStandardMaterial({ flatShading: true, roughness: 1 }), 120);
    this.paper = new Pool(scene, new THREE.PlaneGeometry(0.24, 0.15), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }), 420);
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.62, 0.78, 36), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }));
    this.ring.rotation.x = -Math.PI / 2; this.ring.position.y = 0.035; this.ring.renderOrder = 1; scene.add(this.ring);
    this.time = 0;
  }
  puff(x, z, n = 5, dx = 0, dz = 0, y = 0.1) {
    for (let i = 0; i < n; i++) { const a = R() * 6.28, s = 0.5 + R() * 1.6; this.puffs.add({ x, y, z, vx: Math.cos(a) * s + dx, vy: 1.2 + R() * 1.8, vz: Math.sin(a) * s + dz, life: 0.35 + R() * 0.3, size: 0.45 + R() * 0.6, color: R() < 0.6 ? '#a9d97a' : '#d9c48f', rx: R() * 6, ry: R() * 6 }); }
  }
  confetti(x, z, colors, n = 150, side = 0) {
    for (let i = 0; i < n; i++) { const a = R() * 6.28, s = 1.5 + R() * 6; this.paper.add({ x: x + (R() - 0.5) * 1.5, y: 0.6 + R(), z: z + (R() - 0.5) * 4, vx: Math.cos(a) * s - side * 5, vy: 8 + R() * 8, vz: Math.sin(a) * s, life: 2.4 + R() * 1.6, size: 0.7 + R() * 0.7, color: colors[(R() * colors.length) | 0], rx: R() * 6, ry: R() * 6, rz: R() * 6, w: 4 + R() * 9 }); }
  }
  /** Ease the ring onto the current ball carrier. */
  carrier(x, z, color, on, dt) {
    this.time += dt;
    const m = this.ring.material; m.opacity += ((on ? 0.85 : 0) - m.opacity) * damp(on ? 14 : 9, dt);
    if (!on) return;
    m.color.set(color); this.ring.position.x = x; this.ring.position.z = z; this.ring.scale.setScalar(1 + Math.sin(this.time * 6) * 0.04);
  }
  update(dt) {
    this.puffs.update(dt, (p, d) => { p.vy -= 9 * d; p.x += p.vx * d; p.y = Math.max(0.05, p.y + p.vy * d); p.z += p.vz * d; p.vx *= 1 - 3 * d; p.vz *= 1 - 3 * d; return p.size * (1 - p.t / p.life) ** 0.6; });
    this.paper.update(dt, (p, d) => {
      const drag = Math.exp(-2.1 * d); p.vx *= drag; p.vz *= drag; p.vy = p.vy * drag - 7.5 * d;
      p.x += (p.vx + Math.sin(p.t * p.w) * 0.7) * d; p.y += p.vy * d; p.z += p.vz * d;
      if (p.y < 0.05) { p.y = 0.05; p.vx = p.vz = 0; p.rx = Math.PI / 2; } else { p.rx += p.w * d; p.rz += p.w * 0.6 * d; }
      return p.size * Math.min(1, (p.life - p.t) * 2.5);
    });
  }
}
