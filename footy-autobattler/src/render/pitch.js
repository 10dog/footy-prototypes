// The ground: striped grass, lines, boards, goals with live nets, trees and a few people watching.
import * as THREE from 'three';
import { PALETTE as C, PITCH } from './theme.js';

const { halfL, halfW, goalHalf, goalH, goalDepth, boardH, boardGap } = PITCH;
const std = (color, extra) => new THREE.MeshStandardMaterial({ color, roughness: 0.9, metalness: 0, ...extra });
const seeded = (s) => () => ((s = (s * 16807) % 2147483647) / 2147483647);

function grassTexture(aniso) {
  const px = 48, W = (halfL * 2 + 2) * px, H = (halfW * 2 + 2) * px, c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d'), X = (x) => (x + halfL + 1) * px, Z = (z) => (z + halfW + 1) * px;
  const n = 10, w = (halfL * 2) / n;
  g.fillStyle = C.grassB; g.fillRect(0, 0, W, H);
  for (let i = 0; i < n; i++) { g.fillStyle = i % 2 ? C.grassA : C.grassB; g.fillRect(i === 0 ? 0 : X(-halfL + i * w), 0, (i === n - 1 ? 2 * w : w) * px + 1, H); }
  const rnd = seeded(77);
  for (let i = 0; i < 5200; i++) {
    g.fillStyle = rnd() > 0.5 ? 'rgba(255,250,190,.10)' : 'rgba(40,100,40,.08)';
    g.fillRect(rnd() * W, rnd() * H, 2 + rnd() * 3, 5 + rnd() * 9);
  }
  g.strokeStyle = C.line; g.lineWidth = 0.12 * px; g.globalAlpha = 0.93; g.lineJoin = 'round';
  g.strokeRect(X(-halfL), Z(-halfW), halfL * 2 * px, halfW * 2 * px);
  g.beginPath(); g.moveTo(X(0), Z(-halfW)); g.lineTo(X(0), Z(halfW)); g.stroke();
  g.beginPath(); g.arc(X(0), Z(0), 3 * px, 0, 7); g.stroke();
  g.fillStyle = C.line; g.beginPath(); g.arc(X(0), Z(0), 0.2 * px, 0, 7); g.fill();
  for (const s of [-1, 1]) {
    g.beginPath(); g.arc(X(s * halfL), Z(0), 6 * px, s < 0 ? -Math.PI / 2 : Math.PI / 2, s < 0 ? Math.PI / 2 : Math.PI * 1.5); g.stroke();
    g.beginPath(); g.arc(X(s * (halfL - 6)), Z(0), 0.16 * px, 0, 7); g.fill();
    for (const t of [-1, 1]) { g.beginPath(); g.arc(X(s * halfL), Z(t * halfW), 0.8 * px, 0, 7); g.save(); g.clip(); g.stroke(); g.restore(); }
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = aniso;
  return t;
}

function netTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d'); g.strokeStyle = '#fff'; g.lineWidth = 7; g.strokeRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4;
  return t;
}

class Goal {
  constructor(side, tex) {
    this.side = side; this.group = new THREE.Group(); this.hits = [];
    const post = std(C.post, { roughness: 0.45 }), r = 0.085;
    const bar = (a, b, rad = r) => {
      const d = new THREE.Vector3().subVectors(b, a), m = new THREE.Mesh(new THREE.CylinderGeometry(rad, rad, d.length() + rad, 10), post);
      m.position.addVectors(a, b).multiplyScalar(0.5); m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
      m.castShadow = true; this.group.add(m);
    };
    const V = (d, y, z) => new THREE.Vector3(side * (halfL + d), y, z), G = goalHalf + r, top = 0.75, back = goalDepth;
    bar(V(0, 0, -G), V(0, goalH + r, -G)); bar(V(0, 0, G), V(0, goalH + r, G)); bar(V(0, goalH + r, -G), V(0, goalH + r, G));
    for (const z of [-G, G]) { bar(V(0, goalH, z), V(top, goalH - 0.05, z), 0.035); bar(V(top, goalH - 0.05, z), V(back, 0, z), 0.035); bar(V(back, 0, z), V(0, 0.03, z), 0.035); }
    bar(V(back, 0, -G), V(back, 0, G), 0.035);

    // Four net panels merged in one deformable surface.
    const pos = [], uv = [], idx = [], cell = 0.27;
    const panel = (a, b, cc, d, nu, nv) => { // a-b along u, a-d along v
      const o = pos.length / 3, lu = a.distanceTo(b), lv = a.distanceTo(d), p = new THREE.Vector3(), q = new THREE.Vector3();
      for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
        p.lerpVectors(a, b, i / nu); q.lerpVectors(d, cc, i / nu); p.lerp(q, j / nv);
        pos.push(p.x, p.y, p.z); uv.push((lu * i) / nu / cell, (lv * j) / nv / cell);
      }
      for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const k = o + j * (nu + 1) + i; idx.push(k, k + 1, k + nu + 1, k + 1, k + nu + 2, k + nu + 1); }
    };
    panel(V(top, goalH - 0.05, -G), V(top, goalH - 0.05, G), V(back, 0, G), V(back, 0, -G), 20, 10);
    panel(V(0, goalH, -G), V(0, goalH, G), V(top, goalH - 0.05, G), V(top, goalH - 0.05, -G), 20, 3);
    for (const z of [-G, G]) panel(V(0, goalH, z), V(top, goalH - 0.05, z), V(back, 0, z), V(0, 0, z), 6, 8);
    const g = (this.geo = new THREE.BufferGeometry());
    this.rest = new Float32Array(pos);
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
    const net = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0.8, side: THREE.DoubleSide, depthWrite: false, color: C.net }));
    net.renderOrder = 3; net.frustumCulled = false; this.group.add(net);
  }

  /** Ball strikes the net: a bulge that springs back and ripples outward. */
  hit(x, y, z, power) { this.hits.push({ x, y, z, power, t: 0 }); }

  update(dt) {
    if (!this.hits.length) return;
    const a = this.geo.attributes.position, p = a.array, r = this.rest;
    p.set(r);
    for (const h of this.hits) {
      h.t += dt;
      const env = Math.exp(-3.1 * h.t), rise = Math.min(1, h.t / 0.07);
      for (let i = 0; i < p.length; i += 3) {
        const d = Math.hypot(r[i] - h.x, r[i + 1] - h.y, r[i + 2] - h.z), depth = Math.min(1, Math.abs(r[i] - this.side * halfL) / 0.6);
        const w = h.power * env * rise * depth * (Math.exp(-d * d * 0.7) * Math.cos(h.t * 9) + 0.22 * Math.exp(-d * 0.6) * Math.sin(h.t * 17 - d * 4));
        p[i] += this.side * w * 0.95; p[i + 1] += w * 0.16; p[i + 2] += Math.sign(r[i + 2] - h.z) * w * 0.05;
      }
    }
    this.hits = this.hits.filter((h) => h.t < 1.8);
    if (!this.hits.length) p.set(r);
    a.needsUpdate = true;
  }
}

function boards(group) {
  const geo = new THREE.BoxGeometry(1, 1, 1), items = [], cols = [C.board, C.boardCoral, C.board, C.boardTeal, C.board, C.boardButter];
  const x0 = halfL + boardGap, z0 = halfW + boardGap, th = 0.16;
  const n = 14, w = (x0 * 2 + th * 2) / n;
  for (const s of [-1, 1]) for (let i = 0; i < n; i++) items.push([-x0 - th + (i + 0.5) * w, s * (z0 + th / 2), w - 0.05, th, cols[(i + (s > 0 ? 3 : 0)) % cols.length]]);
  const gap = goalHalf + 0.3, m = 4, l = (z0 - gap) / m;
  for (const s of [-1, 1]) for (const q of [-1, 1]) for (let i = 0; i < m; i++) items.push([s * (x0 + th / 2), q * (gap + (i + 0.5) * l), th, l - 0.05, cols[(i * 2 + (q > 0 ? 1 : 0)) % cols.length]]);
  const mesh = new THREE.InstancedMesh(geo, std('#ffffff', { roughness: 0.75 }), items.length), M = new THREE.Matrix4(), col = new THREE.Color();
  items.forEach(([x, z, sx, sz, c], i) => { mesh.setMatrixAt(i, M.makeScale(sx, boardH, sz).setPosition(x, boardH / 2, z)); mesh.setColorAt(i, col.set(c)); });
  mesh.castShadow = mesh.receiveShadow = true; group.add(mesh);
}

function trees(group) {
  const rnd = seeded(4242), spots = [];
  for (let i = 0; i < 17; i++) spots.push([-44 + i * 5.5 + rnd() * 2.6, -halfW - 9 - rnd() * 8, 1 + rnd() * 0.75]);
  for (const s of [-1, 1]) for (let i = 0; i < 4; i++) spots.push([s * (halfL + 10 + rnd() * 7), -9 + i * 8 + rnd() * 3, 0.85 + rnd() * 0.5]);
  const trunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.2, 0.3, 1.8, 6), std(C.trunk), spots.length);
  const leaf = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), std('#ffffff', { flatShading: true }), spots.length * 3);
  const M = new THREE.Matrix4(), col = new THREE.Color(), q = new THREE.Quaternion(), pos = new THREE.Vector3(), sc = new THREE.Vector3();
  spots.forEach(([x, z, s], i) => {
    trunk.setMatrixAt(i, M.makeScale(s, s, s).setPosition(x, 0.9 * s, z));
    const tone = rnd() < 0.14 ? C.leafC : rnd() < 0.5 ? C.leafA : C.leafB;
    [[0, 2.7, 0, 1.45], [0.85, 2.15, 0.3, 0.95], [-0.75, 2.05, 0.25, 1.0]].forEach(([dx, y, dz, r], j) => {
      q.setFromEuler(new THREE.Euler(rnd() * 3, rnd() * 3, 0));
      leaf.setMatrixAt(i * 3 + j, M.compose(pos.set(x + dx * s, y * s, z + dz * s), q, sc.set(r * s, r * s * 0.92, r * s)));
      leaf.setColorAt(i * 3 + j, col.set(tone).multiplyScalar(0.96 + rnd() * 0.1));
    });
  });
  trunk.castShadow = leaf.castShadow = true; group.add(trunk, leaf);
}

/** Touchline clutter on the near side: a bench, a kit bag and spare balls. All low, so nothing hides play. */
function touchline(group) {
  const z = halfW + 2.1, box = (w, h, d, c, x, y, zz, ry = 0) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), std(c)); m.position.set(x, y, zz); m.rotation.y = ry; m.castShadow = m.receiveShadow = true; group.add(m); };
  for (const [x, c] of [[-6.5, C.boardCoral], [6.5, C.boardTeal]]) {
    box(4.2, 0.12, 0.55, C.board, x, 0.5, z); for (const s of [-1.7, 1.7]) box(0.14, 0.46, 0.45, C.trunk, x + s, 0.23, z);
    box(0.95, 0.42, 0.5, c, x - 2.9, 0.21, z + 0.1, 0.3); box(0.5, 0.1, 0.4, c, x + 0.9, 0.61, z, 0.2);
  }
  const ball = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.23, 2), std("#fffdf6"), 5), M = new THREE.Matrix4();
  [[-0.6, 0.23, 0.1], [-0.1, 0.23, -0.1], [0.42, 0.23, 0.12], [-0.33, 0.6, 0.02], [1.3, 0.23, 0.5]].forEach(([x, y, d], i) => ball.setMatrixAt(i, M.makeTranslation(x, y, z + d)));
  ball.castShadow = true; group.add(ball);
}

/** One loose row of locals behind the far board; they hop when a goal goes in. */
class Locals {
  constructor(group) {
    const rnd = seeded(991); this.people = [];
    const shirts = ['#ff6f5b', '#ffcf56', '#36b5b0', '#fff3d9', '#4d6fb0', '#ff9d7d', '#f7f0dc'], skins = ['#f0c3a0', '#c98d63', '#8a5a3c', '#e0aa80', '#5f3d2a'];
    for (let x = -halfL + 1; x < halfL; x += 1.1 + rnd() * 2.1) this.people.push({ x, z: -halfW - 1.5 - rnd() * 1.3, s: 0.92 + rnd() * 0.28, p: rnd() * 6, shirt: shirts[(rnd() * 7) | 0], skin: skins[(rnd() * 5) | 0], home: rnd() < 0.7 });
    const n = this.people.length;
    this.body = new THREE.InstancedMesh(new THREE.CapsuleGeometry(0.27, 0.72, 3, 8), std('#ffffff', { flatShading: true }), n);
    this.head = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.24, 1), std('#ffffff', { flatShading: true }), n);
    this.arms = new THREE.InstancedMesh(new THREE.CapsuleGeometry(0.075, 0.5, 2, 6), std('#ffffff', { flatShading: true }), n * 2);
    const c = new THREE.Color();
    this.people.forEach((p, i) => { this.body.setColorAt(i, c.set(p.shirt)); this.arms.setColorAt(i * 2, c); this.arms.setColorAt(i * 2 + 1, c); this.head.setColorAt(i, c.set(p.skin)); });
    this.body.castShadow = this.head.castShadow = true;
    for (const m of [this.body, this.head, this.arms]) { m.frustumCulled = false; group.add(m); }
    this.joy = 0; this.t = 0; this.homeGoal = true;
    this.M = new THREE.Matrix4(); this.q = new THREE.Quaternion(); this.e = new THREE.Euler(); this.v = new THREE.Vector3(); this.s = new THREE.Vector3();
    this.update(0);
  }
  cheer(home) { this.joy = 1; this.homeGoal = home; }
  update(dt) {
    this.t += dt; this.joy = Math.max(0, this.joy - dt / 3.2);
    this.people.forEach((p, i) => {
      const j = p.home === this.homeGoal ? Math.min(1, this.joy * 2.2) : 0, hop = Math.abs(Math.sin(this.t * 7.5 + p.p)) * 0.5 * j, sway = Math.sin(this.t * 1.3 + p.p) * 0.05;
      this.q.setFromEuler(this.e.set(0, 0, sway)); this.s.setScalar(p.s);
      this.body.setMatrixAt(i, this.M.compose(this.v.set(p.x, 0.66 * p.s + hop, p.z), this.q, this.s));
      this.head.setMatrixAt(i, this.M.compose(this.v.set(p.x - sway * 1.2, 1.5 * p.s + hop, p.z), this.q, this.s));
      for (const s of [-1, 1]) {
        const a = s * (0.25 + j * (2.5 + Math.sin(this.t * 12 + p.p) * 0.25));
        this.q.setFromEuler(this.e.set(0, 0, a));
        this.arms.setMatrixAt(i * 2 + (s > 0 ? 1 : 0), this.M.compose(this.v.set(p.x + s * 0.28 * p.s + Math.sin(a) * 0.25, 1.05 * p.s + hop - Math.cos(a) * 0.25, p.z), this.q, this.s));
      }
    });
    this.body.instanceMatrix.needsUpdate = this.head.instanceMatrix.needsUpdate = this.arms.instanceMatrix.needsUpdate = true;
  }
}

export class Pitch {
  constructor(scene, aniso = 8) {
    const g = (this.group = new THREE.Group()); scene.add(g);
    const land = new THREE.Mesh(new THREE.CircleGeometry(130, 40), std(C.grassOut)); land.rotation.x = -Math.PI / 2; land.position.y = -0.03; land.receiveShadow = true; g.add(land);
    const grass = new THREE.Mesh(new THREE.PlaneGeometry(halfL * 2 + 2, halfW * 2 + 2), std('#ffffff', { map: grassTexture(aniso), roughness: 1 }));
    grass.rotation.x = -Math.PI / 2; grass.receiveShadow = true; g.add(grass);
    boards(g); trees(g); touchline(g);
    const tex = netTexture(); this.goals = [new Goal(-1, tex), new Goal(1, tex)]; g.add(this.goals[0].group, this.goals[1].group);
    this.locals = new Locals(g);
  }
  update(dt) { for (const x of this.goals) x.update(dt); this.locals.update(dt); }
}
