// The board: tiles, markings, low walls and goals with nets that give.
import * as THREE from 'three';
import { COLS, ROWS, HALF_X, HALF_Z, GOAL, COLOR } from './config.js';
import { damp } from './anim.js';

function pitchTexture(maxAniso) {
  const S = 180, cv = document.createElement('canvas');
  cv.width = COLS * S; cv.height = ROWS * S;
  const g = cv.getContext('2d');
  g.fillStyle = COLOR.grout; g.fillRect(0, 0, cv.width, cv.height);
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
    g.fillStyle = (c + r) % 2 ? COLOR.tileA : COLOR.tileB;
    g.beginPath(); g.roundRect(c * S + 2.5, r * S + 2.5, S - 5, S - 5, 9); g.fill();
  }
  // soft floodlit centre, darker corners
  const lg = g.createRadialGradient(cv.width / 2, cv.height / 2, S, cv.width / 2, cv.height / 2, S * 6);
  lg.addColorStop(0, 'rgba(205,245,250,.10)'); lg.addColorStop(0.55, 'rgba(120,190,205,0)'); lg.addColorStop(1, 'rgba(6,20,32,.26)');
  g.fillStyle = lg; g.fillRect(0, 0, cv.width, cv.height);
  g.strokeStyle = COLOR.line; g.globalAlpha = 0.5; g.lineWidth = 7;
  g.strokeRect(5, 5, cv.width - 10, cv.height - 10);
  g.beginPath(); g.moveTo(5 * S, 0); g.lineTo(5 * S, cv.height); g.stroke();
  g.beginPath(); g.arc(5 * S, 3.5 * S, S, 0, 7); g.stroke();
  for (const x of [0, 8]) g.strokeRect(x * S + (x ? 0 : 5), 2 * S, 2 * S - 5, 3 * S);
  g.globalAlpha = 0.8; g.fillStyle = COLOR.line;
  g.beginPath(); g.arc(5 * S, 3.5 * S, 11, 0, 7); g.fill();
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = maxAniso;
  return t;
}

function groundTexture() {
  const cv = document.createElement('canvas'); cv.width = cv.height = 512;
  const g = cv.getContext('2d'), lg = g.createRadialGradient(256, 256, 40, 256, 256, 256);
  lg.addColorStop(0, COLOR.ground); lg.addColorStop(0.35, '#112a38'); lg.addColorStop(1, COLOR.sky);
  g.fillStyle = lg; g.fillRect(0, 0, 512, 512);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

class Goal {
  constructor(side) {
    this.side = side;                         // -1 left (home's), +1 right (away's)
    this.group = new THREE.Group();
    const near = side < 0, team = near ? 0 : 1;
    const { half, depth, height, post } = GOAL, x0 = side * HALF_X, x1 = side * (HALF_X + depth);
    const white = new THREE.MeshStandardMaterial({ color: '#f4fbff', roughness: 0.35, emissive: '#9fc6d6', emissiveIntensity: 0.25 });
    const bar = (len, x, y, z, axis) => {
      const m = new THREE.Mesh(new THREE.CapsuleGeometry(post, len, 4, 12), white);
      m.position.set(x, y, z); if (axis === 'z') m.rotation.x = Math.PI / 2;
      m.castShadow = true; this.group.add(m);
    };
    bar(height, x0, height / 2, -half); bar(height, x0, height / 2, half); bar(half * 2, x0, height, 0, 'z');

    // net: line lattice over back, roof and sides
    const v = [], seg = (a, b) => v.push(...a, ...b), nz = 12, ny = 6, nx = 4;
    const roof = u => height * (1 - 0.22 * u);  // roof slopes back a little
    const X = u => x0 + (x1 - x0) * u, Z = i => -half + 2 * half * i / nz;
    for (let i = 0; i <= nz; i++) {
      for (let j = 0; j < ny; j++) seg([x1, roof(1) * j / ny, Z(i)], [x1, roof(1) * (j + 1) / ny, Z(i)]);
      seg([x0, height, Z(i)], [x1, roof(1), Z(i)]);
    }
    for (let j = 0; j <= ny; j++) for (let i = 0; i < nz; i++) seg([x1, roof(1) * j / ny, Z(i)], [x1, roof(1) * j / ny, Z(i + 1)]);
    for (let k = 1; k < nx; k++) seg([X(k / nx), roof(k / nx), -half], [X(k / nx), roof(k / nx), half]);
    for (const z of [-half, half]) {
      for (let k = 1; k <= nx; k++) seg([X(k / nx), 0, z], [X(k / nx), roof(k / nx), z]);
      for (let j = 0; j < ny; j++) seg([x0, height * j / ny, z], [x1, roof(1) * j / ny, z]);
    }
    this.rest = new Float32Array(v);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.rest.slice(), 3));
    this.net = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: '#e6f7ff', transparent: true, opacity: near ? 0.26 : 0.4, depthWrite: false }));
    this.group.add(this.net);

    const floor = new THREE.Mesh(new THREE.BoxGeometry(depth + 0.1, 0.3, half * 2 + 0.2), new THREE.MeshStandardMaterial({ color: COLOR.slab, roughness: 0.9 }));
    floor.position.set(side * (HALF_X + depth / 2 + 0.05), -0.155, 0); floor.receiveShadow = true;
    this.group.add(floor);
    const line = new THREE.Mesh(new THREE.PlaneGeometry(0.1, half * 2 - 0.06), new THREE.MeshBasicMaterial({ color: COLOR.team[team] }));
    line.rotation.x = -Math.PI / 2; line.position.set(x0 + side * 0.03, 0.008, 0); this.group.add(line);

    this.glow = new THREE.Mesh(new THREE.PlaneGeometry(half * 2, height),
      new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }));
    this.glow.rotation.y = Math.PI / 2; this.glow.position.set(x0, height / 2, 0);
    this.group.add(this.glow);
    this.glowGoal = 0; this.push = 0; this.vel = 0; this.hitZ = 0;
  }
  hit(z) { this.hitZ = z; this.vel = 9; }
  update(dt) {
    const gm = this.glow.material;
    gm.opacity = damp(gm.opacity, this.glowGoal, 12, dt); this.glow.visible = gm.opacity > 0.01;
    if (Math.abs(this.push) + Math.abs(this.vel) < 0.002) return;
    this.vel += (-130 * this.push - 9 * this.vel) * dt; this.push += this.vel * dt;
    const a = this.net.geometry.attributes.position, p = this.rest, x0 = this.side * HALF_X;
    for (let i = 0; i < p.length; i += 3) {
      const u = Math.abs(p[i] - x0) / GOAL.depth, dz = p[i + 2] - this.hitZ, dy = p[i + 1] - 0.25;
      a.array[i] = p[i] + this.side * this.push * 0.6 * u * Math.exp(-(dz * dz * 2.2 + dy * dy * 3));
    }
    a.needsUpdate = true;
  }
}

export class Pitch {
  constructor(stage) {
    const root = new THREE.Group(); stage.scene.add(root);
    const ground = new THREE.Mesh(new THREE.CircleGeometry(34, 64), new THREE.MeshBasicMaterial({ map: groundTexture(), dithering: true }));
    ground.rotation.x = -Math.PI / 2; ground.position.y = -0.32; root.add(ground);

    const slab = new THREE.Mesh(new THREE.BoxGeometry(COLS + 0.34, 0.3, ROWS + 0.34), new THREE.MeshStandardMaterial({ color: COLOR.slab, roughness: 0.85 }));
    slab.position.y = -0.16; root.add(slab);
    const top = new THREE.Mesh(new THREE.PlaneGeometry(COLS, ROWS),
      new THREE.MeshStandardMaterial({ map: pitchTexture(stage.renderer.capabilities.getMaxAnisotropy()), roughness: 0.82 }));
    top.rotation.x = -Math.PI / 2; top.receiveShadow = true; root.add(top);

    const solid = new THREE.MeshStandardMaterial({ color: COLOR.wall, roughness: 0.6 });
    const glass = new THREE.MeshStandardMaterial({ color: '#8fd3e6', roughness: 0.2, transparent: true, opacity: 0.16, depthWrite: false });
    const strip = new THREE.MeshBasicMaterial({ color: COLOR.strip });
    const softStrip = new THREE.MeshBasicMaterial({ color: COLOR.strip, transparent: true, opacity: 0.55 });
    const wall = (w, d, x, z, near) => {
      const h = near ? 0.24 : 0.4;
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), near ? glass : solid);
      m.position.set(x, h / 2, z); m.receiveShadow = !near; root.add(m);
      const s = new THREE.Mesh(new THREE.BoxGeometry(w, 0.03, d), near ? softStrip : strip);
      s.position.set(x, h + 0.015, z); root.add(s);
    };
    const t = 0.1, side = HALF_Z - GOAL.half - GOAL.post, mid = (HALF_Z + GOAL.half + GOAL.post) / 2;
    wall(COLS + t * 2, t, 0, -HALF_Z - t / 2, false);
    wall(COLS + t * 2, t, 0, HALF_Z + t / 2, true);
    for (const z of [-mid, mid]) { wall(t, side, HALF_X + t / 2, z, false); wall(t, side, -HALF_X - t / 2, z, true); }

    this.goals = [new Goal(-1), new Goal(1)];
    this.goals.forEach(g => root.add(g.group));
  }
  update(dt) { this.goals.forEach(g => g.update(dt)); }
}
