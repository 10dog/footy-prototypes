// Renderer, lights and the fixed corner camera that always fits the whole pitch.
import * as THREE from 'three';
import { CAMERA, COLOR, HALF_X, HALF_Z, GOAL } from './config.js';
import { damp } from './anim.js';

export class Stage {
  constructor(canvas) {
    this.canvas = canvas;
    const r = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    r.toneMapping = THREE.NeutralToneMapping;
    r.toneMappingExposure = 1.05;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(COLOR.sky);
    this.camera = new THREE.PerspectiveCamera(CAMERA.fov, 1, 5, 120);

    this.scene.add(new THREE.HemisphereLight('#a9d6ea', '#1c3f4a', 1.25));
    const key = new THREE.DirectionalLight('#f1f9ff', 2.7);
    key.position.set(5, 11, 4.5);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    Object.assign(key.shadow.camera, { left: -8, right: 8, top: 7, bottom: -7, near: 2, far: 26 });
    key.shadow.radius = 2;
    key.shadow.normalBias = 0.02;
    this.scene.add(key);
    const fill = new THREE.DirectionalLight('#9fd0ff', 1.15);  // from the camera side, so faces stay readable
    fill.position.set(-9, 6, 4);
    this.scene.add(fill);

    this.base = { pos: new THREE.Vector3(), dist: 30 };
    this.focus = new THREE.Vector3(); this.focusGoal = new THREE.Vector3();
    this.zoom = 1; this.zoomGoal = 1; this.shake = 0; this.time = 0;
    const az = CAMERA.azimuth * Math.PI / 180, el = CAMERA.elevation * Math.PI / 180;
    this.dir = new THREE.Vector3(-Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
    this.camera.position.copy(this.dir);
    this.camera.lookAt(0, 0, 0);
    this.camera.updateMatrixWorld();
    this.right = new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld, 0);
    this.up = new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld, 1);

    this.fitPoints = [];
    const p = (x, y, z) => this.fitPoints.push(new THREE.Vector3(x, y, z));
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        p(sx * (HALF_X + 0.15), -0.15, sz * (HALF_Z + 0.15));
        p(sx * (HALF_X + GOAL.depth), 0, sz * GOAL.half);
        p(sx * HALF_X, GOAL.height, sz * GOAL.half);
        p(sx * (HALF_X - 0.5), 1.05, sz * (HALF_Z - 0.5));     // heads on the corner tiles
      }
    }
    this.resize();
    addEventListener('resize', () => this.resize());
  }

  resize() {
    const w = innerWidth, h = innerHeight;
    this.renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.fit(w, h);
  }

  /** Solve camera distance and centring so the pitch fills the area the HUD leaves free. */
  fit(w, h) {
    const cam = this.camera, narrow = w / h < 1.5;
    const top = narrow ? 58 : CAMERA.padTop, bottom = narrow ? 96 : CAMERA.padBottom;
    const L = -1 + 2 * CAMERA.padX / w, R = -L, T = 1 - 2 * top / h, B = -1 + 2 * bottom / h;
    const target = new THREE.Vector3(), v = new THREE.Vector3();
    let dist = 34;
    const tan = Math.tan(CAMERA.fov * Math.PI / 360);
    for (let i = 0; i < 14; i++) {
      cam.position.copy(target).addScaledVector(this.dir, dist);
      cam.updateProjectionMatrix(); cam.updateMatrixWorld();
      let x0 = 9, x1 = -9, y0 = 9, y1 = -9;
      for (const p of this.fitPoints) {
        v.copy(p).project(cam);
        x0 = Math.min(x0, v.x); x1 = Math.max(x1, v.x); y0 = Math.min(y0, v.y); y1 = Math.max(y1, v.y);
      }
      target.addScaledVector(this.right, ((x0 + x1) - (L + R)) / 2 * dist * tan * cam.aspect);
      target.addScaledVector(this.up, ((y0 + y1) - (T + B)) / 2 * dist * tan);
      dist *= Math.max((x1 - x0) / (R - L), (y1 - y0) / (T - B));
    }
    this.base = { pos: target, dist };
    cam.near = Math.max(1, dist - 14); cam.far = dist + 60;
    cam.updateProjectionMatrix();
    this.place();
  }

  /** Lean gently towards a pitch point; call with no args to go home. */
  look(x, z, zoom = 1, amount = CAMERA.follow) {
    if (x === undefined) { this.focusGoal.set(0, 0, 0); this.zoomGoal = 1; return; }
    this.focusGoal.set(x * amount, 0, z * amount); this.zoomGoal = zoom;
  }

  place() {
    const cam = this.camera, s = this.shake;
    cam.position.copy(this.base.pos).add(this.focus).addScaledVector(this.dir, this.base.dist * this.zoom);
    if (s > 0.001) {
      cam.position.addScaledVector(this.right, Math.sin(this.time * 61) * s * 0.12);
      cam.position.addScaledVector(this.up, Math.cos(this.time * 47) * s * 0.12);
    }
    cam.updateMatrixWorld();
  }

  update(dt) {
    this.time += dt;
    const k = CAMERA.followEase;
    this.focus.x = damp(this.focus.x, this.focusGoal.x, k, dt);
    this.focus.z = damp(this.focus.z, this.focusGoal.z, k, dt);
    this.zoom = damp(this.zoom, this.zoomGoal, k, dt);
    this.shake = damp(this.shake, 0, 6, dt);
    this.place();
  }
  render() { this.renderer.render(this.scene, this.camera); }

  /** World point to CSS pixels. */
  toScreen(x, y, z) {
    const v = new THREE.Vector3(x, y, z).project(this.camera);
    return { x: (v.x + 1) / 2 * innerWidth, y: (1 - v.y) / 2 * innerHeight };
  }
}
