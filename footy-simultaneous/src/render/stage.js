import * as THREE from 'three';
import { PITCH, CAMERA, COLORS, TEAMS, damp, clamp } from './viewConfig.js';
import { Arena } from './arena.js';
import { Athlete, Kit } from './athlete.js';
import { Ball } from './ball.js';
import { Fx } from './fx.js';
import { OrderGfx } from './orders.js';

const v3 = new THREE.Vector3();

export class Stage {
  constructor(canvas) {
    const r = (this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' }));
    r.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
    r.localClippingEnabled = true;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(COLORS.void);
    this.scene.fog = new THREE.Fog(COLORS.void, 60, 130);
    this.camera = new THREE.PerspectiveCamera(CAMERA.fov, 16 / 9, 1, 400);
    this.lights();
    this.arena = new Arena(this.scene, r.capabilities.getMaxAnisotropy());
    this.kits = [new Kit(0), new Kit(1)];
    this.fx = new Fx(this.scene);
    this.ball = new Ball(this.scene);
    this.athletes = new Map();
    this.ghosts = new Map();
    this.orders = new Map();
    this.time = 0;
    this.shake = 0;
    this.rig = { x: 0, z: 0, zoom: 1 };
    this.want = { x: 0, z: 0, zoom: 1, rate: 4 };
    this.insets = { top: 50, bottom: 80 };
    this.calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  lights() {
    this.scene.add(new THREE.HemisphereLight(0xdfe8ff, 0x23262c, 1.25));
    const key = new THREE.DirectionalLight(0xffffff, 2.5);
    key.position.set(-5, 20, 9);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    Object.assign(key.shadow.camera, { left: -15, right: 15, top: 11, bottom: -11, near: 4, far: 40 });
    key.shadow.bias = -0.0006;
    key.shadow.normalBias = 0.03;
    this.scene.add(key);
    TEAMS.forEach((t, i) => {
      const p = new THREE.PointLight(t.color, 26, 13, 1.7);
      p.position.set((i ? 1 : -1) * 12.4, 2.2, 0);
      this.scene.add(p);
    });
  }

  /** (Re)build figures for a match's players. */
  cast(players) {
    for (const a of this.athletes.values()) this.scene.remove(a.root);
    for (const g of this.ghosts.values()) this.scene.remove(g.root);
    for (const o of this.orders.values()) this.scene.remove(o.group);
    this.athletes.clear(); this.ghosts.clear(); this.orders.clear();
    for (const p of players) {
      this.athletes.set(p.id, new Athlete(this.scene, p, this.kits[p.team]));
      const mat = new THREE.MeshBasicMaterial({ color: TEAMS[p.team].color, transparent: true, opacity: 0.3, depthWrite: true });
      const g = new Athlete(this.scene, p, this.kits[p.team], mat);
      g.root.visible = false;
      this.ghosts.set(p.id, g);
      this.orders.set(p.id, new OrderGfx(this.scene, p.team));
    }
    this.ghostBall ||= (() => {
      const m = new THREE.Mesh(new THREE.SphereGeometry(0.2, 18, 12), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.6 }));
      m.position.y = 0.2; m.visible = false; m.renderOrder = 6;
      this.scene.add(m);
      return m;
    })();
  }

  clearOrders() {
    for (const o of this.orders.values()) o.clear();
    for (const g of this.ghosts.values()) g.root.visible = false;
    if (this.ghostBall) this.ghostBall.visible = false;
  }

  resize(w, h, insets) {
    this.w = w; this.h = h;
    if (insets) this.insets = insets;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.fit();
  }

  place(dist, tx = 0, tz = 0) {
    const e = (CAMERA.elevation * Math.PI) / 180;
    this.camera.position.set(tx, Math.sin(e) * dist, tz + Math.cos(e) * dist);
    this.camera.lookAt(tx, 0, tz);
    this.camera.updateMatrixWorld(true);
  }

  // Closest distance at which the whole pitch and both goals sit between the HUD bars.
  fit() {
    const { hx, hz, goalHalf, goalDepth, goalHeight, wallHeight } = PITCH;
    const pts = [];
    for (const s of [-1, 1]) {
      pts.push([s * (hx + 0.25), 0, hz + 0.25], [s * (hx + 0.25), wallHeight, -hz - 0.25], [s * (hx + goalDepth), 0, goalHalf], [s * (hx + goalDepth), goalHeight, -goalHalf]);
    }
    const top = 1 - (2 * this.insets.top) / this.h, bot = -1 + (2 * this.insets.bottom) / this.h;
    const room = (top - bot) * CAMERA.maxHeightShare;
    const box = (d) => {
      this.camera.zoom = 1;
      this.camera.updateProjectionMatrix();
      this.place(d);
      let x = 0, y0 = 9, y1 = -9;
      for (const p of pts) { v3.set(...p).project(this.camera); x = Math.max(x, Math.abs(v3.x)); y0 = Math.min(y0, v3.y); y1 = Math.max(y1, v3.y); }
      return { x, y0, y1 };
    };
    let lo = 12, hi = 160;
    for (let i = 0; i < 26; i++) {
      const m = (lo + hi) / 2, b = box(m);
      if (b.x <= CAMERA.sideMargin && b.y1 - b.y0 <= room) hi = m; else lo = m;
    }
    this.dist = hi;
    const b = box(hi);
    this.shift = (top + bot) / 2 - (b.y0 + b.y1) / 2;
    this.scene.fog.near = hi + 12; this.scene.fog.far = hi + 60;
    this.aim(0);
  }

  /** Ease the camera towards this.want. */
  aim(dt) {
    const r = this.rig, w = this.want;
    for (const k of ['x', 'z', 'zoom']) r[k] = dt ? damp(r[k], w[k], w.rate, dt) : r[k];
    if (Math.abs(r.zoom - w.zoom) < 1e-4 && Math.abs(r.x - w.x) < 1e-3 && Math.abs(r.z - w.z) < 1e-3) Object.assign(r, { x: w.x, z: w.z, zoom: w.zoom });
    this.shake = Math.max(0, this.shake - dt * 2.4);
    const s = this.calm ? 0 : this.shake ** 2 * 0.35;
    this.camera.zoom = r.zoom;
    this.camera.updateProjectionMatrix();
    const e = this.camera.projectionMatrix.elements;
    e[9] -= this.shift; // slide the picture between the HUD bars without changing perspective
    this.camera.projectionMatrixInverse.copy(this.camera.projectionMatrix).invert();
    this.place(this.dist, r.x + Math.sin(this.time * 61) * s, r.z + Math.cos(this.time * 53) * s);
  }

  look(x, z, zoom, rate = 4) {
    Object.assign(this.want, { x: clamp(x, -9, 9), z: clamp(z, -5, 5), zoom, rate });
  }

  get still() { return this.rig.zoom === this.want.zoom && this.rig.x === this.want.x && this.rig.z === this.want.z; }

  project(x, y, z) {
    v3.set(x, y, z).project(this.camera);
    return { x: ((v3.x + 1) / 2) * this.w, y: ((1 - v3.y) / 2) * this.h };
  }

  ground(px, py, y = 0) {
    v3.set((px / this.w) * 2 - 1, 1 - (py / this.h) * 2, 0.5).unproject(this.camera);
    const c = this.camera.position, k = (y - c.y) / (v3.y - c.y);
    return { x: c.x + (v3.x - c.x) * k, z: c.z + (v3.z - c.z) * k };
  }

  get pxPerMetre() { const a = this.project(0, 0, 0), b = this.project(1, 0, 0); return b.x - a.x; }

  render(dt) {
    this.time += dt;
    this.fx.update(dt);
    this.aim(dt);
    this.renderer.render(this.scene, this.camera);
  }
}
