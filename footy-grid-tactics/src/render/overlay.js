// Everything drawn on the ground to help the player choose: reach tint, run path, one kick target, tackle marker, base rings.
import * as THREE from 'three';
import { COLS, ROWS, COLOR, tileX, tileZ } from './config.js';
import { damp, lerp } from './anim.js';

const flat = (geo, color, y, opacity = 1, order = 1) => {
  const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false }));
  m.position.y = y; m.renderOrder = order; return m;
};
const lay = g => g.rotateX(-Math.PI / 2);
function roundedSquare(size, r, hole = 0) {
  const path = (P, s, q) => {
    const a = s / 2;
    P.moveTo(-a + q, -a); P.lineTo(a - q, -a); P.quadraticCurveTo(a, -a, a, -a + q); P.lineTo(a, a - q); P.quadraticCurveTo(a, a, a - q, a);
    P.lineTo(-a + q, a); P.quadraticCurveTo(-a, a, -a, a - q); P.lineTo(-a, -a + q); P.quadraticCurveTo(-a, -a, -a + q, -a);
    return P;
  };
  const s = path(new THREE.Shape(), size, r);
  if (hole) s.holes.push(path(new THREE.Path(), size - hole * 2, Math.max(0.02, r - hole)));
  return lay(new THREE.ShapeGeometry(s, 6));
}
const DOTS = 90, REACH = '#b9fbf0';

export class Overlay {
  constructor(scene) {
    const root = this.root = new THREE.Group(); scene.add(root);
    // reach tint: one quad per tile
    const tg = roundedSquare(0.93, 0.07);
    this.tiles = Array.from({ length: COLS * ROWS }, (_, i) => {
      const m = flat(tg, REACH, 0.006); m.position.x = tileX(i % COLS); m.position.z = tileZ(Math.floor(i / COLS));
      m.material.opacity = 0; m.visible = false; m.userData = { base: 0, extra: 0, delay: 0 }; root.add(m); return m;
    });
    // run path: ribbon, joints, ghost base on the destination
    this.path = new THREE.Group(); root.add(this.path);
    const amber = COLOR.team[0], seg = lay(new THREE.PlaneGeometry(1, 0.06)), dot = lay(new THREE.CircleGeometry(0.03, 16)), spot = lay(new THREE.CircleGeometry(0.042, 16));
    this.segs = [0, 1, 2].map(() => { const m = flat(seg, amber, 0.014, 1, 3); this.path.add(m); return m; });
    this.joints = [0, 1].map(() => { const m = flat(dot, amber, 0.0145, 1, 3); this.path.add(m); return m; });
    this.frame = flat(roundedSquare(0.95, 0.09, 0.045), amber, 0.013, 1, 3); this.path.add(this.frame);
    this.ghost = flat(lay(new THREE.CircleGeometry(0.25, 40)), amber, 0.016, 0.85, 4); this.path.add(this.ghost);
    this.path.visible = false;

    // kick target
    this.disc = new THREE.Mesh(lay(new THREE.PlaneGeometry(2, 2)), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { color: { value: new THREE.Color(COLOR.kick) }, a: { value: 0 }, r: { value: 0.4 }, pulse: { value: 0 } },
      vertexShader: 'varying vec2 p; void main(){ p=position.xz; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: `varying vec2 p; uniform vec3 color; uniform float a, r, pulse;
        void main(){ float d=length(p), w=.035/r, e=fwidth(d);
          float rim=smoothstep(1.,1.-e,d)*smoothstep(1.-w-e,1.-w,d);
          float fill=(1.-smoothstep(.2,1.,d))*.34+.14;
          float core=1.-smoothstep(.05/r,.05/r+e,d);
          gl_FragColor=vec4(color, a*step(d,1.)*max(max(rim*.95,fill+pulse*.06),core));
          #include <colorspace_fragment>
        }`,
    }));
    this.disc.position.y = 0.02; this.disc.renderOrder = 5; root.add(this.disc);
    this.dots = new THREE.InstancedMesh(spot, new THREE.MeshBasicMaterial({ color: COLOR.kick, transparent: true, opacity: 0.9, depthWrite: false }), DOTS);
    this.dots.position.y = 0.018; this.dots.renderOrder = 4; this.dots.frustumCulled = false; this.dots.count = 0; root.add(this.dots);
    this.blocker = flat(lay(new THREE.RingGeometry(0.35, 0.42, 48)), COLOR.contested, 0.017, 1, 4); this.blocker.visible = false; root.add(this.blocker);
    this.kick = null; this.kickColor = new THREE.Color(COLOR.kick); this.discTo = { x: 0, z: 0, r: 0.4 };

    // tackle marker: four turning arcs round the carrier
    this.tackle = new THREE.Group(); this.tackle.visible = false; root.add(this.tackle);
    for (let i = 0; i < 4; i++) this.tackle.add(flat(lay(new THREE.RingGeometry(0.42, 0.5, 16, 1, i * Math.PI / 2, 0.95)), COLOR.tackle, 0.02, 1, 5));
    this.tackleHot = false;

    this.no = flat(roundedSquare(0.93, 0.07), COLOR.no, 0.012, 0, 2); root.add(this.no);
    this.ballRing = flat(lay(new THREE.RingGeometry(0.17, 0.205, 40)), '#ffffff', 0.05, 0, 6); root.add(this.ballRing);
    this.ballHint = 0;                          // 0 off, 1 pulse (click me), 2 hot
    this.rings = new Map(); this.time = 0; this.m4 = new THREE.Matrix4();
  }

  addRing(fig) {
    const m = flat(lay(new THREE.RingGeometry(0.305, 0.35, 48)), COLOR.team[fig.team], 0.015, 0, 3);
    this.root.add(m); this.rings.set(fig.id, { m, fig, mode: 'off', scale: 1 });
  }
  /** modes: {id: 'can' | 'hover' | 'on' | 'mate'} ; missing = off */
  setRings(modes) { for (const [id, r] of this.rings) r.mode = modes[id] || 'off'; }

  setReach(moves) {
    for (const t of this.tiles) t.userData.base = 0;
    for (const mv of moves || []) {
      const u = this.tiles[mv.r * COLS + mv.c].userData;
      u.base = 0.2; u.delay = this.time + (mv.path.length - 2) * 0.045;
    }
  }
  setPath(path) {
    for (const t of this.tiles) t.userData.extra = 0;
    this.path.visible = !!path; if (!path) return;
    const pts = path.map(p => [tileX(p.c), tileZ(p.r)]), end = pts[pts.length - 1];
    path.slice(1).forEach(p => { this.tiles[p.r * COLS + p.c].userData.extra = 0.2; });
    this.segs.forEach((s, i) => {
      s.visible = i < pts.length - 1; if (!s.visible) return;
      let [x0, z0] = pts[i]; const [x1, z1] = pts[i + 1], len = Math.hypot(x1 - x0, z1 - z0), dx = (x1 - x0) / len, dz = (z1 - z0) / len;
      let L = len; if (i === 0) { x0 += dx * 0.36; z0 += dz * 0.36; L -= 0.36; }
      if (i === pts.length - 2) L -= 0.25;
      s.position.x = x0 + dx * L / 2; s.position.z = z0 + dz * L / 2; s.scale.x = L; s.rotation.y = Math.atan2(-dz, dx);
    });
    this.joints.forEach((j, i) => { j.visible = i < pts.length - 2; if (j.visible) { j.position.x = pts[i + 1][0]; j.position.z = pts[i + 1][1]; } });
    for (const o of [this.frame, this.ghost]) { o.position.x = end[0]; o.position.z = end[1]; }
  }

  /** preview from the rules; color overrides the clear/contested colour (used for the rival's intent) */
  setKick(preview, color) {
    const fresh = !this.kick; this.kick = preview;
    this.blocker.visible = false;
    if (!preview) return;
    const contested = preview.risk === 'contested';
    this.kickColor.set(color || (contested ? COLOR.contested : COLOR.kick));
    this.discTo = { x: preview.x, z: preview.z, r: Math.max(0.16, preview.radius) };
    if (fresh) { this.disc.position.x = preview.x; this.disc.position.z = preview.z; this.disc.scale.setScalar(this.discTo.r * 0.5); this.disc.material.uniforms.color.value.copy(this.kickColor); }
    if (contested && !color && this.rings.has(preview.blockerId)) {
      const f = this.rings.get(preview.blockerId).fig; this.blocker.position.x = f.x; this.blocker.position.z = f.z; this.blocker.visible = true;
    }
  }
  setTackle(at, hot = false) { this.tackle.visible = !!at; this.tackleHot = hot; if (at) this.tackle.position.set(at.x, 0, at.z); }
  nope(c, r) { this.no.position.x = tileX(c); this.no.position.z = tileZ(r); this.no.material.opacity = 0.42; }
  clear() { this.setReach(null); this.setPath(null); this.setKick(null); this.setTackle(null); this.setRings({}); this.ballHint = 0; }

  drawDots() {
    const k = this.kick, path = k.path, gap = 0.21;
    let n = 0, run = 0, next = 0.3 + (this.time * 0.45) % gap, stopped = false;
    for (let i = 1; i < path.length && n < DOTS; i++) {
      const a = path[i - 1], b = path[i], len = Math.hypot(b.x - a.x, b.z - a.z);
      while (next <= run + len && n < DOTS) {
        const t = (next - run) / len, x = lerp(a.x, b.x, t), z = lerp(a.z, b.z, t); next += gap;
        if (k.stop && Math.hypot(x - k.stop.x, z - k.stop.z) < gap) stopped = true;
        if (Math.hypot(x - k.x, z - k.z) < this.discTo.r + 0.05) continue;
        const s = stopped ? 0.55 : 1; this.m4.makeScale(s, 1, s).setPosition(x, 0, z); this.dots.setMatrixAt(n++, this.m4);
      }
      run += len;
    }
    this.dots.count = n; this.dots.instanceMatrix.needsUpdate = true;
    this.dots.material.color.copy(this.disc.material.uniforms.color.value);
  }

  update(dt, ball) {
    this.time += dt; const T = this.time, pulse = Math.sin(T * 4.5) * 0.5 + 0.5;
    for (const m of this.tiles) {
      const u = m.userData, want = (T >= u.delay ? u.base : 0) + (u.base ? u.extra : 0), mat = m.material;
      mat.opacity = damp(mat.opacity, want, 18, dt); m.visible = mat.opacity > 0.006;
      m.scale.setScalar(0.86 + 0.14 * Math.min(1, mat.opacity / 0.19));
    }
    if (this.path.visible) this.ghost.material.opacity = 0.5 + 0.25 * pulse;

    const U = this.disc.material.uniforms;
    U.a.value = damp(U.a.value, this.kick ? 1 : 0, this.kick ? 20 : 26, dt); this.disc.visible = U.a.value > 0.01;
    U.pulse.value = pulse;
    if (this.kick) {
      const d = this.disc, to = this.discTo;
      d.position.x = damp(d.position.x, to.x, 24, dt); d.position.z = damp(d.position.z, to.z, 24, dt);
      d.scale.setScalar(damp(d.scale.x, to.r, 20, dt)); U.color.value.lerp(this.kickColor, 1 - Math.exp(-22 * dt));
      this.drawDots();
    } else this.dots.count = 0;
    U.r.value = this.disc.scale.x;

    if (this.tackle.visible) { this.tackle.rotation.y = T * 1.3; this.tackle.scale.setScalar(this.tackleHot ? 1.14 : 1 + pulse * 0.06); }
    this.no.material.opacity = damp(this.no.material.opacity, 0, 6, dt); this.no.visible = this.no.material.opacity > 0.01;
    this.ballRing.position.x = ball.x; this.ballRing.position.z = ball.z;
    this.ballRing.material.opacity = damp(this.ballRing.material.opacity, this.ballHint === 2 ? 1 : this.ballHint ? 0.35 + 0.5 * pulse : 0, 14, dt);
    this.ballRing.visible = this.ballRing.material.opacity > 0.01;
    this.ballRing.scale.setScalar(this.ballHint === 2 ? 1.25 : 1 + pulse * 0.12);

    for (const r of this.rings.values()) {
      const op = { off: 0, can: 0.5, hover: 1, on: 1, mate: 0.9 }[r.mode];
      r.m.material.opacity = damp(r.m.material.opacity, op, 16, dt); r.m.visible = r.m.material.opacity > 0.01;
      r.scale = damp(r.scale, r.mode === 'on' ? 1.2 + pulse * 0.05 : r.mode === 'hover' ? 1.2 : 1, 16, dt);
      r.m.scale.setScalar(r.scale); r.m.position.x = r.fig.x; r.m.position.z = r.fig.z;
      r.m.material.color.set(r.mode === 'on' ? '#ffffff' : COLOR.team[r.fig.team]);
    }
  }
}
