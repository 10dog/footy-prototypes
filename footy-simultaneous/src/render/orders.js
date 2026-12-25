import * as THREE from 'three';
import { Ribbon } from './ribbon.js';
import { TEAMS, COLORS, PLAN, TURN } from './viewConfig.js';

const disc = (r0, r1, color, opacity, y, order = 6, seg = 48) => {
  const m = new THREE.Mesh(r0 ? new THREE.RingGeometry(r0, r1, seg).rotateX(-Math.PI / 2) : new THREE.CircleGeometry(r1, seg).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false }));
  m.position.y = y; m.renderOrder = order; m.visible = false;
  return m;
};
const at = (m, p, vis = true) => { m.visible = vis && !!p; if (p) { m.position.x = p.x; m.position.z = p.z; } };

/** Floor drawing for one player's orders. */
export class OrderGfx {
  constructor(scene, team) {
    const col = TEAMS[team].color;
    this.group = new THREE.Group();
    scene.add(this.group);
    this.run = new Ribbon({ width: 0.3, color: col, dash: 0.55, duty: 0.55, base: 0.3, chevron: 0.22, flow: 1.6, y: 0.028, order: 2 });
    this.kick = new Ribbon({ max: 700, width: 0.15, color: COLORS.kick, dash: 0.6, duty: 0.62, base: 0.12, flow: 5, y: 0.036, order: 4 });
    this.lunge = new Ribbon({ max: 8, width: 0.34, color: COLORS.tackle, dash: 0.36, duty: 0.5, base: 0.35, chevron: 0.3, flow: 2.5, y: 0.034, order: 4 });
    this.end = disc(0.2, 0.31, col, 0.95, 0.031);
    this.endDot = disc(0, 0.11, col, 0.95, 0.031);
    this.release = disc(0.26, 0.4, COLORS.kick, 0.95, 0.04, 7);
    this.releaseHot = disc(0, 0.4, COLORS.kick, 0.22, 0.039, 7);
    this.knob = disc(0, 0.24, COLORS.kick, 0.95, 0.042, 7);
    this.stop = disc(0.17, 0.25, COLORS.kick, 0.85, 0.041, 7);
    this.range = disc(PLAN.tackleRange - 0.05, PLAN.tackleRange, COLORS.tackle, 0.65, 0.03, 4, 64);
    this.rangeFill = disc(0, PLAN.tackleRange, COLORS.tackle, 0.07, 0.029, 3, 64);
    this.hit = disc(0.24, 0.42, COLORS.tackle, 1, 0.042, 7, 4);
    this.bounces = Array.from({ length: 5 }, () => disc(0.1, 0.2, COLORS.kick, 0.9, 0.043, 7, 4));
    this.ribbons = [this.run, this.kick, this.lunge];
    this.marks = [this.end, this.endDot, this.release, this.releaseHot, this.knob, this.stop, this.range, this.rangeFill, this.hit, ...this.bounces];
    this.group.add(...this.ribbons.map((r) => r.mesh), ...this.marks);
    this.baseOp = this.marks.map((m) => m.material.opacity);
    this.fade = 1;
  }

  clear() {
    for (const r of this.ribbons) r.hide();
    for (const m of this.marks) m.visible = false;
  }

  /**
   * v = {path, end, kick:{from,pts,linked,knob}|null, tackle:{from,to}|null, tackleRange:{x,z}|null,
   *      ballHandle:{x,z}|null, hot, selected}
   */
  show(v) {
    this.clear();
    if (v.path && v.path.length > 1) { this.run.set(v.path); at(this.end, v.end); at(this.endDot, v.end); }
    if (v.ballHandle) { at(this.release, v.ballHandle); at(this.releaseHot, v.ballHandle, v.hot); }
    if (v.kick) {
      const { from, pts, linked, knob } = v.kick;
      this.kick.set(pts, TURN);
      this.kick.linked = linked ? 1 : 0.5;
      at(this.release, from);
      at(this.knob, knob);
      let b = 0, stop = null;
      for (const q of pts) {
        if (q.t > TURN + 1e-6) break;
        stop = q;
        if (q.bounce && b < this.bounces.length) at(this.bounces[b++], q);
      }
      at(this.stop, stop);
    } else this.kick.linked = 1;
    if (v.tackle) {
      this.lunge.set([v.tackle.from, v.tackle.to]);
      at(this.hit, v.tackle.to);
    }
    if (v.tackleRange) { at(this.range, v.tackleRange); at(this.rangeFill, v.tackleRange); }
    this.selected = !!v.selected;
  }

  /** draw 0..1 grows the lines; fade scales everything. */
  update(time, fade = 1, draw = 1) {
    const sel = this.selected ? 1 : 0.72;
    for (const r of this.ribbons) { r.time = time; r.draw = draw; }
    this.run.opacity = fade * sel;
    this.kick.opacity = fade * sel * (this.kick.linked ?? 1);
    this.lunge.opacity = fade;
    this.marks.forEach((m, i) => { m.material.opacity = this.baseOp[i] * fade * (draw < 1 && m !== this.release ? draw ** 4 : 1); });
    const p = 1 + 0.12 * Math.sin(time * 6);
    this.release.scale.setScalar(this.selected ? p : 1);
  }
}
