import * as THREE from 'three';
import { Ribbon } from './ribbon.js';
import { TEAMS } from './viewConfig.js';

const R = 0.23; // drawn a touch larger than the sim ball so it reads

function skin() {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#fbfcf8'; g.fillRect(0, 0, 256, 128);
  g.fillStyle = '#1b1f24';
  for (let r = 0; r < 4; r++) for (let i = 0; i < 6; i++) {
    const x = i * 42.7 + (r % 2) * 21, y = 16 + r * 32;
    g.beginPath();
    for (let k = 0; k < 5; k++) g.lineTo(x + Math.cos(k * 1.2566 - 1.57) * 10, y + Math.sin(k * 1.2566 - 1.57) * 9);
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class Ball {
  constructor(scene) {
    this.group = new THREE.Group();
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(R, 24, 18), new THREE.MeshStandardMaterial({ map: skin(), roughness: 0.4, emissive: 0xffffff, emissiveIntensity: 0.16 }));
    this.mesh.castShadow = true;
    this.mesh.position.y = R;
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.31, 0.37, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.55, depthWrite: false }));
    this.ring.position.y = 0.025;
    this.ring.renderOrder = 4;
    this.group.add(this.mesh, this.ring);
    scene.add(this.group);
    this.trail = new Ribbon({ max: 90, width: 0.3, color: 0xffffff, base: 1, opacity: 0.6, order: 4, trail: true });
    scene.add(this.trail.mesh);
    this.pts = [];
    this.axis = new THREE.Vector3();
    this.x = this.z = 0;
  }

  setTeam(team) { this.trail.mat.uniforms.uColor.value.set(team == null ? 0xffffff : TEAMS[team].color); }

  reset(x, z) { this.pts.length = 0; this.trail.hide(); this.x = x; this.z = z; }

  update(b, dt) {
    const dx = b.x - this.x, dz = b.z - this.z, d = Math.hypot(dx, dz);
    this.x = b.x; this.z = b.z;
    this.group.position.set(b.x, 0, b.z);
    if (d > 1e-5) this.mesh.rotateOnWorldAxis(this.axis.set(dz / d, 0, -dx / d), d / R);
    if (d > 2) this.pts.length = 0;
    if (dt > 0) {
      if (d > 0.01) this.pts.push({ x: b.x, z: b.z });
      const keep = b.ownerId == null ? 34 : 0;
      while (this.pts.length > keep) { this.pts.shift(); if (this.pts.length <= keep + 40) break; }
      this.trail.set(this.pts);
    }
  }
}
