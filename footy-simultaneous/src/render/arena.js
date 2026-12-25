import * as THREE from 'three';
import { PITCH, TEAMS, COLORS } from './viewConfig.js';

const { hx, hz, goalHalf, goalDepth, goalHeight, wallHeight } = PITCH;

function floorTexture(aniso) {
  const S = 84; // pixels per metre
  const c = document.createElement('canvas');
  c.width = hx * 2 * S; c.height = hz * 2 * S;
  const g = c.getContext('2d');
  g.fillStyle = COLORS.floor;
  g.fillRect(0, 0, c.width, c.height);
  for (let i = 0; i < 12; i += 2) { g.fillStyle = 'rgba(255,255,255,.014)'; g.fillRect(i * 2 * S, 0, 2 * S, c.height); }
  // each end is washed with the colour of the team defending it
  TEAMS.forEach((t, i) => {
    const x = i ? c.width : 0;
    const w = g.createRadialGradient(x, c.height / 2, 0, x, c.height / 2, 7 * S);
    w.addColorStop(0, t.css + '30'); w.addColorStop(1, t.css + '00');
    g.fillStyle = w; g.fillRect(0, 0, c.width, c.height);
  });
  // chalk goes on its own layer so it can be roughed up
  const l = document.createElement('canvas');
  l.width = c.width; l.height = c.height;
  const k = l.getContext('2d');
  k.strokeStyle = k.fillStyle = '#eef1ea';
  k.lineWidth = 0.075 * S;
  const X = (x) => (x + hx) * S, Z = (z) => (z + hz) * S;
  k.strokeRect(X(-hx) + 4, Z(-hz) + 4, c.width - 8, c.height - 8);
  k.beginPath(); k.moveTo(X(0), 0); k.lineTo(X(0), c.height); k.stroke();
  k.beginPath(); k.arc(X(0), Z(0), 2 * S, 0, 7); k.stroke();
  k.beginPath(); k.arc(X(0), Z(0), 0.13 * S, 0, 7); k.fill();
  for (const s of [-1, 1]) {
    k.beginPath(); k.arc(X(s * hx), Z(0), 3.1 * S, 0, 7); k.stroke();
  }
  k.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 26000; i++) {
    k.fillStyle = `rgba(0,0,0,${0.15 + Math.random() * 0.45})`;
    const r = 0.6 + Math.random() * 1.8;
    k.fillRect(Math.random() * c.width, Math.random() * c.height, r, r);
  }
  g.globalAlpha = 0.8;
  g.drawImage(l, 0, 0);
  g.globalAlpha = 1;
  for (let i = 0; i < 24000; i++) {
    g.fillStyle = Math.random() < 0.5 ? 'rgba(255,255,255,.035)' : 'rgba(0,0,0,.09)';
    g.fillRect(Math.random() * c.width, Math.random() * c.height, 2, 2);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = aniso;
  return t;
}

function glowTexture() {
  const c = document.createElement('canvas');
  c.width = 4; c.height = 64;
  const g = c.getContext('2d');
  const w = g.createLinearGradient(0, 0, 0, 64);
  w.addColorStop(0, 'rgba(255,255,255,0)'); w.addColorStop(0.5, 'rgba(255,255,255,1)'); w.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = w; g.fillRect(0, 0, 4, 64);
  return new THREE.CanvasTexture(c);
}

export class Arena {
  constructor(scene, aniso) {
    this.group = new THREE.Group();
    scene.add(this.group);
    this.glowTex = glowTexture();
    this.lane = [];
    this.goalMats = [];
    const add = (geo, mat, x, y, z, shadow = true) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.receiveShadow = shadow;
      this.group.add(m);
      return m;
    };
    const flat = (w, d) => new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2);
    add(flat(120, 90), new THREE.MeshBasicMaterial({ color: COLORS.void }), 0, -0.06, 0, false);
    add(flat(hx * 2, hz * 2), new THREE.MeshStandardMaterial({ map: floorTexture(aniso), roughness: 0.82, metalness: 0.05 }), 0, 0, 0);

    const wall = new THREE.MeshStandardMaterial({ color: COLORS.wall, roughness: 0.6, metalness: 0.2 });
    const th = 0.22;
    add(new THREE.BoxGeometry(hx * 2 + th * 2, wallHeight, th), wall, 0, wallHeight / 2, -hz - th / 2);
    add(new THREE.BoxGeometry(hx * 2 + th * 2, 0.14, th), wall, 0, 0.07, hz + th / 2);
    const sideLen = hz - goalHalf;
    for (const s of [-1, 1]) for (const q of [-1, 1])
      add(new THREE.BoxGeometry(th, wallHeight, sideLen), wall, s * (hx + th / 2), wallHeight / 2, q * (goalHalf + sideLen / 2));

    // edge strips: lime end to magenta end
    for (let i = 0; i < 2; i++) {
      const col = TEAMS[i].color, s = i ? 1 : -1;
      const strip = new THREE.MeshBasicMaterial({ color: col });
      this.edge(add, strip, hx + th, 0.05, 0.05, (s * (hx + th)) / 2, wallHeight + 0.02, -hz - 0.03, col);
      this.edge(add, strip, hx + th, 0.05, 0.05, (s * (hx + th)) / 2, 0.16, hz + 0.05, col);
      for (const q of [-1, 1]) add(new THREE.BoxGeometry(0.05, 0.05, sideLen), strip, s * (hx + 0.03), wallHeight + 0.02, q * (goalHalf + sideLen / 2), false);
      this.goal(add, s, TEAMS[i]);
      this.lanes(i);
    }
  }

  edge(add, mat, w, h, d, x, y, z, col) {
    add(new THREE.BoxGeometry(w, h, d), mat, x, y, z, false);
    const glow = new THREE.Mesh(new THREE.PlaneGeometry(w, 0.7), new THREE.MeshBasicMaterial({ map: this.glowTex, color: col, transparent: true, opacity: 0.2, blending: THREE.AdditiveBlending, depthWrite: false }));
    glow.position.set(x, y, z + 0.04);
    glow.rotation.x = -0.9;
    this.group.add(glow);
  }

  goal(add, s, team) {
    const x0 = s * hx, x1 = s * (hx + goalDepth), xm = (x0 + x1) / 2;
    const frame = new THREE.MeshBasicMaterial({ color: team.color });
    this.goalMats.push(frame);
    add(new THREE.PlaneGeometry(goalDepth, goalHalf * 2).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x15181b, emissive: team.color, emissiveIntensity: 0.12, roughness: 0.9 }), xm, 0.001, 0);
    const post = new THREE.CylinderGeometry(0.065, 0.065, goalHeight, 10);
    for (const q of [-1, 1]) add(post, frame, x0, goalHeight / 2, q * goalHalf, false);
    add(new THREE.CylinderGeometry(0.065, 0.065, goalHalf * 2 + 0.13, 10).rotateX(Math.PI / 2), frame, x0, goalHeight, 0, false);
    const pts = [], seg = (...a) => pts.push(...a), step = 0.27, back = goalHeight * 0.72;
    const top = (k) => goalHeight + (back - goalHeight) * k;
    const nz = Math.round((goalHalf * 2) / step), ny = 4, nx = 4;
    for (let i = 0; i <= nz; i++) { const z = -goalHalf + (i / nz) * goalHalf * 2; seg(x1, 0, z, x1, back, z, x1, back, z, x0, goalHeight, z); }
    for (let i = 0; i <= ny; i++) { const y = (i / ny) * back; seg(x1, y, -goalHalf, x1, y, goalHalf); for (const q of [-1, 1]) seg(x0, y, q * goalHalf, x1, y, q * goalHalf); }
    for (let i = 0; i <= nx; i++) { const k = i / nx, x = x0 + (x1 - x0) * k; seg(x, top(k), -goalHalf, x, top(k), goalHalf); for (const q of [-1, 1]) seg(x, 0, q * goalHalf, x, top(k), q * goalHalf); }
    const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    this.group.add(new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0xdfe5e8, transparent: true, opacity: 0.26 })));
  }

  // big floor arrows running at the goal the planning team attacks
  lanes(team) {
    const dir = TEAMS[team].dir, arrows = [];
    const sh = new THREE.Shape();
    const w = 0.95, t = 0.42;
    sh.moveTo(0, -w); sh.lineTo(t, -w); sh.lineTo(t + 0.75, 0); sh.lineTo(t, w); sh.lineTo(0, w); sh.lineTo(0.75, 0); sh.closePath();
    const geo = new THREE.ShapeGeometry(sh).rotateX(-Math.PI / 2);
    for (let i = 0; i < 4; i++) {
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: TEAMS[team].color, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }));
      m.position.set(dir * (6.9 + i * 1.15), 0.012, 0);
      m.scale.x = dir;
      m.renderOrder = 1;
      this.group.add(m);
      arrows.push(m);
    }
    this.lane.push({ arrows, k: 0 });
  }

  /** team planning (0/1) or -1 for none */
  update(t, dt, planning) {
    this.lane.forEach((l, i) => {
      l.k += ((planning === i ? 1 : 0) - l.k) * Math.min(1, dt * 9);
      l.arrows.forEach((a, j) => { a.material.opacity = l.k * (0.1 + 0.34 * Math.max(0, Math.sin(t * 3.4 - j * 0.85)) ** 2); });
    });
  }
}
