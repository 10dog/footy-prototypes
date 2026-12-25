// What is under the pointer. The ground tile is the truth; figures are only a second opinion, so heads never steal a tile.
import * as THREE from 'three';
import { COLS, ROWS, HALF_X, GOAL, colAt, rowAt } from '../render/config.js';

export class Picker {
  constructor(stage, figures, ball) { Object.assign(this, { stage, figures, ball }); this.ray = new THREE.Raycaster(); this.v = new THREE.Vector2(); }

  /** -> {tile:{c,r}|null, goal:{c,r}|null, figure:{id,h}|null, ball:bool} ; h = height on the figure that was hit */
  at(px, py) {
    this.v.set(px / innerWidth * 2 - 1, 1 - py / innerHeight * 2);
    this.ray.setFromCamera(this.v, this.stage.camera);
    const { origin: o, direction: d } = this.ray.ray, ground = y => { const t = (y - o.y) / d.y; return { x: o.x + d.x * t, z: o.z + d.z * t }; };
    const g = ground(0), c = colAt(g.x), r = rowAt(g.z);
    const out = { tile: c >= 0 && r >= 0 && c < COLS && r < ROWS ? { c, r } : null, goal: null, figure: null, ball: false };

    // far goal: the ray passes through the open mouth, or lands on the goal floor
    const t = (HALF_X - o.x) / d.x, y = o.y + d.y * t, z = o.z + d.z * t;
    const mouth = t > 0 && y >= 0 && y < GOAL.height + 0.08 && Math.abs(z) < GOAL.half + 0.08;
    const floor = g.x > HALF_X && g.x < HALF_X + GOAL.depth + 0.15 && Math.abs(g.z) < GOAL.half + 0.1;
    if (mouth || floor) {
      const gz = mouth ? z : g.z;
      out.goal = { c: COLS, r: gz < -0.34 ? 2 : gz > 0.34 ? 4 : 3 }; out.tile = null;
    }

    const b = ground(0.12); out.ball = Math.hypot(b.x - this.ball.x, b.z - this.ball.z) < 0.2;

    let best = Infinity;
    for (const f of this.figures) {
      // closest approach of the ray to the figure's upright axis
      const ox = o.x - f.x, oz = o.z - f.z, a = d.x * d.x + d.z * d.z, s = -(ox * d.x + oz * d.z) / a, h = o.y + d.y * s;
      const miss = Math.hypot(ox + d.x * s, oz + d.z * s);
      if (miss < (h > 0.85 ? 0.13 : 0.21) && h > 0 && h < 1.1 && s < best) { best = s; out.figure = { id: f.id, h }; }
    }
    return out;
  }
}
