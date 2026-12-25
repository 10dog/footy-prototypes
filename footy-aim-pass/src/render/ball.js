import * as THREE from 'three';
import { COLORS, VIS, clamp } from './theme.js';
import { hullMat } from './toon.js';
import { Ribbon } from './ribbon.js';

const R = VIS.ballR;

function panelTexture() {
  const w = 192, h = 96, c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d'), img = g.createImageData(w, h);
  const f = (1 + Math.sqrt(5)) / 2, n = Math.hypot(1, f), ico = [];
  for (const a of [-1, 1]) for (const b of [-f, f]) ico.push([0, a / n, b / n], [a / n, b / n, 0], [b / n, 0, a / n]);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const th = (y / h) * Math.PI, ph = (x / w) * Math.PI * 2;
    const d = [-Math.cos(ph) * Math.sin(th), Math.cos(th), Math.sin(ph) * Math.sin(th)];
    const near = Math.max(...ico.map((q) => q[0] * d[0] + q[1] * d[1] + q[2] * d[2]));
    const v = near > 0.925 ? 26 : 250, i = (y * w + x) * 4;
    img.data[i] = v; img.data[i + 1] = v; img.data[i + 2] = near > 0.925 ? 28 : 240; img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

// The ball: rolling mesh, a blob shadow straight below it, a height stick and a trail.
export function createBall(scene, simRadius = 0.11) {
  const geo = new THREE.SphereGeometry(R, 20, 16);
  const mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ map: panelTexture(), emissive: '#3a3a36' }));
  const hull = new THREE.Mesh(geo, hullMat(0.045)); mesh.add(hull); scene.add(mesh);
  const shadow = new THREE.Mesh(new THREE.CircleGeometry(R * 1.35, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#06140a', transparent: true, opacity: 0.55, depthWrite: false }));
  shadow.renderOrder = 3; scene.add(shadow);
  const stick = new Ribbon({ max: 2, width: 2.5, order: 3 }); scene.add(stick.mesh);
  const trail = new Ribbon({ max: 40, width: 9, order: 4 }); scene.add(trail.mesh);
  const hist = [];
  const low = new THREE.Color(COLORS.low), high = new THREE.Color(COLORS.high), ink = new THREE.Color('#0a1a0c');
  const axis = new THREE.Vector3(), q = new THREE.Quaternion();
  let px = null, pz = 0;

  return {
    mesh,
    lift: R - simRadius,
    clearTrail() { hist.length = 0; trail.hide(); },
    update(dt, b, live) {
      const y = b.y + R - simRadius;
      mesh.position.set(b.x, Math.max(R, y), b.z);
      if (px !== null) {
        const dx = b.x - px, dz = b.z - pz, d = Math.hypot(dx, dz);
        if (d > 1e-4 && d < 2) { axis.set(dz / d, 0, -dx / d); q.setFromAxisAngle(axis, d / R); mesh.quaternion.premultiply(q); }
        if (live && b.spin) { axis.set(0, 1, 0); q.setFromAxisAngle(axis, -b.spin * 14 * dt); mesh.quaternion.premultiply(q); }
      }
      px = b.x; pz = b.z;
      const h = clamp(b.y / 6, 0, 1);
      shadow.position.set(b.x, 0.03, b.z);
      shadow.scale.setScalar(1 + h * 0.9); shadow.material.opacity = 0.62 - h * 0.25;
      if (b.y > 0.7) stick.set([{ x: b.x, y: 0.04, z: b.z }, { x: b.x, y: y - R, z: b.z }], (i, p, d, o) => { o[0] = ink.r; o[1] = ink.g; o[2] = ink.b; o[3] = 0.55; });
      else stick.hide();
      if (live) {
        hist.push({ x: b.x, y: Math.max(R, y), z: b.z });
        while (hist.length > 26) hist.shift();
      } else if (hist.length) hist.splice(0, 2);
      const n = hist.length;
      const fast = n > 3 ? Math.hypot(hist[n - 1].x - hist[n - 4].x, hist[n - 1].z - hist[n - 4].z) : 0;
      if (n > 3 && (fast > 0.2 || !live)) trail.set(hist, (i, p, d, o) => {
        const c = p.y > VIS.headHeight ? high : low; o[0] = c.r; o[1] = c.g; o[2] = c.b; o[3] = 0.5 * (i / n) ** 1.6;
      }); else trail.hide();
    },
  };
}
