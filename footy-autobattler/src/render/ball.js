// The ball: rolls and spins with its real motion, and leaves a ribbon when struck with curl.
import * as THREE from 'three';
import { PALETTE, VIEW, clamp, damp, lerp } from './theme.js';
import { contactShadow } from './figure.js';

const TRAIL = 26, R = VIEW.ballRadius;

function ballMesh() {
  const g = new THREE.IcosahedronGeometry(R, 4), p = g.attributes.position, col = new Float32Array(p.count * 3), mid = new THREE.Vector3();
  const f = (1 + Math.sqrt(5)) / 2, seams = [];
  for (const a of [-1, 1]) for (const b of [-f, f]) seams.push([0, a, b], [a, b, 0], [b, 0, a]);
  const dirs = seams.map((s) => new THREE.Vector3(...s).normalize()), white = new THREE.Color('#fffdf6'), dark = new THREE.Color(PALETTE.navy);
  for (let i = 0; i < p.count; i += 3) {
    mid.set(0, 0, 0); for (let j = 0; j < 3; j++) mid.x += p.getX(i + j), mid.y += p.getY(i + j), mid.z += p.getZ(i + j);
    mid.normalize();
    const c = dirs.some((d) => d.dot(mid) > 0.93) ? dark : white;
    for (let j = 0; j < 3; j++) c.toArray(col, (i + j) * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0 }));
  m.castShadow = true;
  return m;
}

export class Ball {
  constructor(scene) {
    this.mesh = ballMesh(); this.shadow = contactShadow(0.95); scene.add(this.mesh, this.shadow);
    this.q = new THREE.Quaternion(); this.axis = new THREE.Vector3();
    this.heat = 0; this.points = []; this.squash = 0; this.spun = 0;
    const g = (this.geo = new THREE.BufferGeometry());
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(TRAIL * 6), 3));
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(TRAIL * 8), 4));
    const idx = []; for (let i = 0; i < TRAIL - 1; i++) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    g.setIndex(idx);
    this.trail = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
    this.trail.frustumCulled = false; this.trail.renderOrder = 2; scene.add(this.trail);
    this.color = new THREE.Color('#fff6d8'); this.a = new THREE.Vector3(); this.b = new THREE.Vector3();
  }

  /** Light the trail: 0..1. */
  strike(heat, color) { this.heat = Math.max(this.heat, heat); if (color) this.color.set(color).lerp(new THREE.Color('#fffbe8'), 0.45); this.squash = 1; }

  update(b, dt, camera, jumped) {
    const v = Math.hypot(b.vx, b.vz);
    this.mesh.position.set(b.x, Math.max(b.y + 0.03, R), b.z);
    if (v > 0.05) this.mesh.quaternion.premultiply(this.q.setFromAxisAngle(this.axis.set(b.vz / v, 0, -b.vx / v), (v * dt) / R * 0.8));
    const spin = b.spin || 0;
    if (spin) this.mesh.quaternion.premultiply(this.q.setFromAxisAngle(this.axis.set(0, 1, 0), clamp(spin * 4, -28, 28) * dt));
    this.squash *= Math.exp(-14 * dt);
    this.mesh.scale.setScalar(1 + this.squash * 0.16);
    const h = clamp(this.mesh.position.y - R, 0, 5);
    this.shadow.position.set(b.x, 0.03, b.z); this.shadow.scale.setScalar(1 + h * 0.28); this.shadow.material.opacity = 0.95 / (1 + h * 0.9);

    if (jumped) { this.points.length = 0; this.heat = 0; }
    this.heat = lerp(this.heat, 0, damp(b.ownerId == null ? 0.75 : 9, dt));
    if (dt > 0) { this.points.unshift(this.mesh.position.clone()); if (this.points.length > TRAIL) this.points.pop(); }
    this.ribbon(camera);
  }

  ribbon(camera) {
    const P = this.geo.attributes.position, K = this.geo.attributes.color, n = this.points.length;
    this.trail.visible = n > 2 && this.heat > 0.04;
    if (!this.trail.visible) return;
    for (let i = 0; i < TRAIL; i++) {
      const j = Math.min(i, n - 1), p = this.points[j], q = this.points[Math.min(j + 1, n - 1)], o = this.points[Math.max(j - 1, 0)], u = 1 - i / (TRAIL - 1);
      this.a.subVectors(o, q); this.b.subVectors(camera.position, p); this.a.cross(this.b);
      const l = this.a.length(); if (l > 1e-5) this.a.multiplyScalar((R * 0.82 * u) / l); else this.a.set(0, 0, 0);
      P.setXYZ(i * 2, p.x + this.a.x, p.y + this.a.y, p.z + this.a.z); P.setXYZ(i * 2 + 1, p.x - this.a.x, p.y - this.a.y, p.z - this.a.z);
      const al = u * u * 0.75 * clamp(this.heat, 0, 1);
      K.setXYZW(i * 2, this.color.r, this.color.g, this.color.b, al); K.setXYZW(i * 2 + 1, this.color.r, this.color.g, this.color.b, al);
    }
    P.needsUpdate = K.needsUpdate = true;
  }
}
