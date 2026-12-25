import * as THREE from 'three';
import { COLORS } from './theme.js';

// Small pooled effects: turf clods, confetti and ground rings.
const MAX = 260;
export function createFx(scene) {
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 0.25), new THREE.MeshBasicMaterial(), MAX);
  mesh.frustumCulled = false; scene.add(mesh);
  const bits = Array.from({ length: MAX }, () => ({ life: 0 }));
  const m = new THREE.Object3D(), col = new THREE.Color();
  let head = 0;
  for (let i = 0; i < MAX; i++) { mesh.setColorAt(i, col.set('#fff')); m.scale.setScalar(0); m.updateMatrix(); mesh.setMatrixAt(i, m.matrix); }

  const rings = Array.from({ length: 8 }, () => {
    const r = new THREE.Mesh(new THREE.RingGeometry(0.82, 1, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false }));
    r.visible = false; r.renderOrder = 3; r.position.y = 0.035; scene.add(r); return { r, t: 1, size: 1, dur: 0.5 };
  });
  let rh = 0;
  const rnd = (a) => (Math.random() - 0.5) * 2 * a;

  function emit(o, color) {
    const i = head; head = (head + 1) % MAX;
    Object.assign(bits[i], { rx: Math.random() * 6, ry: Math.random() * 6, sp: rnd(9), drag: 0.6, g: 11, age: 0 }, o);
    mesh.setColorAt(i, col.set(color)); mesh.instanceColor.needsUpdate = true;
  }
  return {
    turf(x, z, n, vx = 0, vz = 0) {
      for (let i = 0; i < n; i++) emit({ x, y: 0.08, z, vx: vx * 0.25 + rnd(1.6), vy: 1.4 + Math.random() * 2.4, vz: vz * 0.25 + rnd(1.6), life: 0.55, s: 0.05 + Math.random() * 0.07 }, Math.random() < 0.6 ? '#2f6b2d' : '#7a6338');
    },
    confetti(x, z, team) {
      const cs = team === 0 ? [COLORS.red, COLORS.white, '#ffd9d4'] : [COLORS.blue, COLORS.yellow, '#dfe8ff'];
      for (let i = 0; i < 120; i++) emit({ x: x + rnd(1.5), y: 0.5 + Math.random() * 2, z: z + rnd(4.5), vx: -Math.sign(x) * (2 + Math.random() * 7), vy: 5 + Math.random() * 8, vz: rnd(5), life: 2.6 + Math.random(), s: 0.13 + Math.random() * 0.1, drag: 1.5, g: 5 }, cs[i % 3]);
    },
    ring(x, z, size = 1.2, color = COLORS.cream, dur = 0.5) {
      const q = rings[rh]; rh = (rh + 1) % rings.length;
      q.t = 0; q.size = size; q.dur = dur; q.r.position.x = x; q.r.position.z = z; q.r.material.color.set(color); q.r.visible = true;
    },
    update(dt) {
      for (let i = 0; i < MAX; i++) {
        const b = bits[i]; if (b.life <= 0) continue;
        b.age += dt;
        if (b.age >= b.life) { b.life = 0; m.scale.setScalar(0); m.updateMatrix(); mesh.setMatrixAt(i, m.matrix); continue; }
        const f = Math.exp(-b.drag * dt);
        b.vx *= f; b.vz *= f; b.vy = b.vy * f - b.g * dt;
        b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
        if (b.y < 0.05) { b.y = 0.05; b.vx = b.vz = b.vy = 0; b.sp *= 0.8; }
        b.rx += b.sp * dt; b.ry += b.sp * 0.7 * dt;
        m.position.set(b.x, b.y, b.z); m.rotation.set(b.rx, b.ry, 0); m.scale.setScalar(b.s * Math.min(1, (b.life - b.age) * 4)); m.updateMatrix(); mesh.setMatrixAt(i, m.matrix);
      }
      mesh.instanceMatrix.needsUpdate = true;
      for (const q of rings) {
        if (!q.r.visible) continue;
        q.t += dt / q.dur;
        if (q.t >= 1) { q.r.visible = false; continue; }
        const e = 1 - (1 - q.t) ** 3; q.r.scale.setScalar(q.size * (0.3 + 0.7 * e)); q.r.material.opacity = (1 - q.t) * 0.9;
      }
    },
  };
}
