// Ball with real rolling, plus a soft tapering trail.
import * as THREE from 'three';
import { BALL_R } from './config.js';
import { damp, clamp } from './anim.js';

const TRAIL = 18;
function ballTexture() {
  const cv = document.createElement('canvas'); cv.width = 512; cv.height = 256;
  const g = cv.getContext('2d'); g.fillStyle = '#fbfdff'; g.fillRect(0, 0, 512, 256);
  g.fillStyle = '#1b2c3a';
  // spots at icosahedron corners, stretched to counter the sphere's pole squeeze
  const spots = [[0, 90], [0, -90]];
  for (let i = 0; i < 5; i++) spots.push([i * 72, 26.6], [i * 72 + 36, -26.6]);
  for (const [lon, lat] of spots) {
    const y = (90 - lat) / 180 * 256, rx = Math.min(256, 30 / Math.max(0.09, Math.cos(lat * Math.PI / 180)));
    for (const w of [-512, 0, 512]) { g.beginPath(); g.ellipse(lon / 360 * 512 + w, y, rx, 29, 0, 0, 7); g.fill(); }
  }
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
}

export class Ball {
  constructor(scene) {
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(BALL_R, 32, 20),
      new THREE.MeshStandardMaterial({ map: ballTexture(), roughness: 0.35, emissive: '#ffffff', emissiveIntensity: 0.08 }));
    this.mesh.castShadow = true; scene.add(this.mesh);
    this.x = 0; this.z = 0; this.y = 0; this.lastX = 0; this.lastZ = 0; this.speed = 0;
    this.axis = new THREE.Vector3(); this.q = new THREE.Quaternion();

    this.points = Array.from({ length: TRAIL }, () => [0, 0]);
    const geo = new THREE.BufferGeometry(), idx = [], a = new Float32Array(TRAIL * 2);
    for (let i = 0; i < TRAIL; i++) {
      a[i * 2] = a[i * 2 + 1] = (1 - i / (TRAIL - 1)) ** 1.6;
      if (i) { const k = i * 2; idx.push(k - 2, k - 1, k, k - 1, k + 1, k); }
    }
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(TRAIL * 6), 3));
    geo.setAttribute('fade', new THREE.BufferAttribute(a, 1)); geo.setIndex(idx);
    this.trail = new THREE.Mesh(geo, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { k: { value: 0 } },
      vertexShader: 'attribute float fade; varying float f; void main(){ f=fade; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: 'varying float f; uniform float k; void main(){ gl_FragColor=vec4(.88,.97,1., f*k*.5); }',
    }));
    this.trail.frustumCulled = false; scene.add(this.trail);
  }
  setPos(x, z, snap = false) {
    this.x = x; this.z = z;
    if (snap) { this.lastX = x; this.lastZ = z; this.points.forEach(p => { p[0] = x; p[1] = z; }); }
  }
  update(dt) {
    const dx = this.x - this.lastX, dz = this.z - this.lastZ, d = Math.hypot(dx, dz);
    this.lastX = this.x; this.lastZ = this.z;
    this.speed = d / Math.max(dt, 1e-3);
    if (d > 1e-5) { this.axis.set(dz / d, 0, -dx / d); this.q.setFromAxisAngle(this.axis, d / BALL_R); this.mesh.quaternion.premultiply(this.q); }
    this.mesh.position.set(this.x, BALL_R + 0.005 + this.y, this.z);

    const P = this.points;
    if (d > 0.03) { P.unshift(P.pop()); P[0][0] = this.x; P[0][1] = this.z; } else { P[0][0] = this.x; P[0][1] = this.z; }
    const u = this.trail.material.uniforms.k; u.value = damp(u.value, clamp((this.speed - 2.5) / 5, 0, 1), 10, dt);
    this.trail.visible = u.value > 0.02;
    if (!this.trail.visible) return;
    const pos = this.trail.geometry.attributes.position;
    for (let i = 0; i < TRAIL; i++) {
      const a = P[Math.max(0, i - 1)], b = P[Math.min(TRAIL - 1, i + 1)];
      let nx = a[1] - b[1], nz = b[0] - a[0]; const l = Math.hypot(nx, nz) || 1, w = 0.085 * (1 - i / TRAIL);
      nx *= w / l; nz *= w / l;
      pos.setXYZ(i * 2, P[i][0] + nx, 0.07, P[i][1] + nz); pos.setXYZ(i * 2 + 1, P[i][0] - nx, 0.07, P[i][1] - nz);
    }
    pos.needsUpdate = true;
  }
}
