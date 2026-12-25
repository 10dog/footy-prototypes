// Short-lived sparks, ground rings and goal confetti.
import * as THREE from 'three';
import { COLOR } from './config.js';

const MAX = 220;
export class Fx {
  constructor(scene) {
    this.bits = [];
    this.mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.09, 0.055), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }), MAX);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.mesh.frustumCulled = false;
    this.mesh.setColorAt(0, new THREE.Color('#fff')); this.mesh.count = 0; scene.add(this.mesh);
    this.rings = Array.from({ length: 6 }, () => {
      const m = new THREE.Mesh(new THREE.RingGeometry(0.86, 1, 48), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }));
      m.rotation.x = -Math.PI / 2; m.visible = false; m.userData.t = 1; scene.add(m); return m;
    });
    this.o = new THREE.Object3D(); this.c = new THREE.Color();
  }
  ring(x, z, color = '#e9fbff', size = 0.6) {
    const m = this.rings.reduce((a, b) => (b.userData.t > a.userData.t ? b : a));
    m.userData = { t: 0, size }; m.material.color.set(color); m.position.set(x, 0.03, z); m.visible = true;
  }
  spray(x, z, color, n = 8, power = 1.6) {
    for (let i = 0; i < n; i++) this.add(x, 0.1, z, color, power, 1.2, 0.35 + Math.random() * 0.2, 0.55);
  }
  confetti(x, z, team) {
    const cols = [COLOR.team[team], '#ffffff', COLOR.team[team], '#7fe3ea'];
    for (let i = 0; i < 130; i++) this.add(x, 0.5 + Math.random() * 0.5, z + (Math.random() - 0.5) * 2, cols[i % 4], 2.9, 3.6, 1.6 + Math.random() * 1.1, 1);
  }
  add(x, y, z, color, spread, lift, life, size) {
    if (this.bits.length >= MAX) return;
    const a = Math.random() * 6.283, s = Math.sqrt(Math.random()) * spread;
    this.bits.push({ x, y, z, vx: Math.cos(a) * s, vz: Math.sin(a) * s, vy: lift * (0.45 + Math.random() * 0.75), life, t: 0, size, color, rx: Math.random() * 6, ry: Math.random() * 6, w: 4 + Math.random() * 8 });
  }
  update(dt) {
    for (const m of this.rings) if (m.visible) {
      const t = m.userData.t += dt / 0.45, k = 1 - (1 - Math.min(1, t)) ** 3;
      m.scale.setScalar(0.12 + m.userData.size * k); m.material.opacity = 0.75 * (1 - Math.min(1, t)); m.visible = t < 1;
    }
    this.bits = this.bits.filter(b => (b.t += dt) < b.life);
    this.bits.forEach((b, i) => {
      b.vy -= 5.2 * dt; const drag = Math.exp(-1.5 * dt); b.vx *= drag; b.vz *= drag; if (b.vy < -1.1) b.vy = -1.1;
      b.x += b.vx * dt; b.z += b.vz * dt; b.y = Math.max(0.02, b.y + b.vy * dt);
      if (b.y > 0.03) { b.rx += b.w * dt; b.ry += b.w * 0.7 * dt; }
      this.o.position.set(b.x, b.y, b.z); this.o.rotation.set(b.y > 0.03 ? b.rx : -Math.PI / 2, b.ry, 0);
      this.o.scale.setScalar(b.size * Math.min(1, (b.life - b.t) * 4)); this.o.updateMatrix();
      this.mesh.setMatrixAt(i, this.o.matrix); this.mesh.setColorAt(i, this.c.set(b.color));
    });
    this.mesh.count = this.bits.length; this.mesh.instanceMatrix.needsUpdate = true; this.mesh.instanceColor.needsUpdate = true;
  }
}
