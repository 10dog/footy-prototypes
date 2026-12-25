// Renderer, light and the match camera.
import * as THREE from 'three';
import { PALETTE, PITCH, VIEW, damp, lerp, smooth } from './theme.js';

export class Stage {
  constructor(canvas) {
    const r = (this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' }));
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap;
    r.toneMapping = THREE.NoToneMapping;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(PALETTE.sky);
    this.scene.fog = new THREE.Fog(PALETTE.sky, 62, 120);
    this.camera = new THREE.PerspectiveCamera(VIEW.fov, 16 / 9, 1, 220);

    this.scene.add(new THREE.HemisphereLight(PALETTE.skyFill, PALETTE.groundFill, 2.2));
    const sun = (this.sun = new THREE.DirectionalLight(PALETTE.sun, 2.2));
    sun.position.set(-17, 31, 13); sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048); sun.shadow.radius = 3.2; sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.03;
    Object.assign(sun.shadow.camera, { left: -26, right: 26, top: 21, bottom: -21, near: 5, far: 75 });
    this.scene.add(sun, sun.target);

    this.focus = { x: 0, z: 0, zoom: 1 }; this.shakeT = 0; this.closeUp = null; this.closeK = 0; this.time = 0;
    this.base = { dist: 50, aimZ: 0 };
    this.resize();
    addEventListener('resize', () => this.resize());
  }

  resize() {
    const w = innerWidth, h = innerHeight;
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
    this.base = this.fit();
  }

  place(x, z, dist, elev = VIEW.elevation) {
    const e = THREE.MathUtils.degToRad(elev);
    this.camera.position.set(x, Math.sin(e) * dist, z + Math.cos(e) * dist);
    this.camera.lookAt(x, 0, z);
  }

  /** Closest framing that keeps the whole pitch inside the margins. */
  fit() {
    const { halfL, halfW, goalDepth } = PITCH, v = new THREE.Vector3();
    const pts = [[-halfL - 0.4, 0, halfW], [halfL + 0.4, 0, halfW], [-halfL - goalDepth, 0, 0], [halfL + goalDepth, 0, 0], [0, 0, halfW + 0.5], [0, 1, -halfW]];
    let best = null;
    for (let aimZ = -4; aimZ <= 6; aimZ += 0.25) {
      let lo = 15, hi = 160;
      for (let i = 0; i < 18; i++) {
        const d = (lo + hi) / 2; this.place(0, aimZ, d); this.camera.updateMatrixWorld();
        const ok = pts.every(([x, y, z]) => { v.set(x, y, z).project(this.camera); return Math.abs(v.x) < VIEW.marginX && v.y < VIEW.marginTop && v.y > -VIEW.marginBottom && v.z < 1; });
        if (ok) hi = d; else lo = d;
      }
      // Among equally close framings, sit the pitch evenly between the margins.
      this.place(0, aimZ, hi); this.camera.updateMatrixWorld();
      const top = v.set(0, 1, -halfW).project(this.camera).y, low = v.set(0, 0, halfW + 0.5).project(this.camera).y;
      const cost = hi + Math.abs(VIEW.marginTop - top - (low + VIEW.marginBottom)) * 6;
      if (!best || cost < best.cost) best = { dist: hi, aimZ, cost };
    }
    return best;
  }

  shake(a) { this.shakeT = Math.max(this.shakeT, a); }
  /** Push in on a moving point ({x,z}) until cleared. */
  setCloseUp(target) { this.closeUp = target; if (target) this.closeAt = { x: target.x, z: target.z }; }

  /** mode 'match' follows the ball; 'drift' is the slow title-screen move. */
  update(dt, ball, mode = 'match') {
    this.time += dt;
    const f = this.focus, k = damp(VIEW.followRate, dt);
    const drift = mode === 'drift';
    f.x = lerp(f.x, (drift ? Math.sin(this.time * 0.12) * 5 : 0) + ball.x * VIEW.followX, k);
    f.z = lerp(f.z, ball.z * VIEW.followZ, k);
    f.zoom = lerp(f.zoom, drift ? 0.74 : VIEW.followZoom, k);
    this.closeK = lerp(this.closeK, this.closeUp ? 1 : 0, damp(this.closeUp ? 2.6 : 3.2, dt));
    if (this.closeUp) { const c = damp(5, dt); this.closeAt.x = lerp(this.closeAt.x, this.closeUp.x, c); this.closeAt.z = lerp(this.closeAt.z, this.closeUp.z, c); }
    const q = this.closeAt ? smooth(this.closeK) : 0;
    const x = lerp(f.x, this.closeAt?.x * 0.86 || 0, q), z = lerp(f.z + this.base.aimZ, (this.closeAt?.z ?? 0) - 0.6, q);
    this.place(x, z, this.base.dist * lerp(f.zoom, VIEW.goalZoom, q), lerp(VIEW.elevation, 38, q));
    if (this.shakeT > 0.001) {
      const s = this.shakeT * 0.45, t = this.time * 38;
      this.camera.position.x += Math.sin(t) * s; this.camera.position.y += Math.sin(t * 1.31 + 2) * s;
      this.shakeT *= Math.exp(-5.5 * dt);
    }
  }

  /** World point -> CSS pixels. */
  toScreen(x, y, z) {
    const v = new THREE.Vector3(x, y, z).project(this.camera);
    return { x: (v.x * 0.5 + 0.5) * innerWidth, y: (-v.y * 0.5 + 0.5) * innerHeight };
  }
  render() { this.renderer.render(this.scene, this.camera); }
}
