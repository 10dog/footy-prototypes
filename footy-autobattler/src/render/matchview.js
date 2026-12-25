// Draws a running match: buffers sim steps, interpolates them, and turns events into animation and spectacle.
import { Ball } from './ball.js';
import { Figure } from './figure.js';
import { Fx } from './fx.js';
import { PITCH, VIEW, clamp, kitOf, keeperKitOf, lerp, lookOf, wrapAngle } from './theme.js';

const STEP = 1 / 60, WINDUP = 6;
const hash = (s) => [...String(s)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);

export class MatchView {
  constructor(stage, pitch) {
    this.stage = stage; this.pitch = pitch;
    this.ball = new Ball(stage.scene); this.fx = new Fx(stage.scene);
    this.figures = []; this.queue = []; this.match = null; this.onEvent = null;
    this.ballNow = { x: 0, y: 0.2, z: 0, vx: 0, vy: 0, vz: 0, spin: 0, ownerId: null };
  }

  /** setup = the createMatch argument, used for kits. */
  load(match, setup) {
    this.match = match;
    this.kits = setup.teams.map((t, i) => ({ out: kitOf(t.colors, i), gk: keeperKitOf(t.colors, i) }));
    this.numbers = new Map();
    setup.teams.forEach((t) => [...t.players, ...(t.bench ?? [])].forEach((p, i) => this.numbers.set(p.id, i + 1)));
    this.goal = null; this.goalFlash = 0; this.stage.setCloseUp(null);
    this.resync();
  }

  /** Drop buffered steps and start again from the sim's current state (new half, substitution). */
  resync() {
    this.queue = []; this.stepNo = 0; this.acc = 0;
    this.pushed = 0; this.goal = null; this.stage.setCloseUp(null);
    this.queue.push(this.snap([])); this.rebuild(this.queue[0]);
    while (this.queue.length < VIEW.lead + 2) this.pull();
  }

  clear() { this.figures.forEach((f) => f.fig.dispose()); this.figures = []; this.match = null; this.queue = []; this.stage.setCloseUp(null); }

  rebuild(s) {
    s.pl.forEach((p, i) => {
      const old = this.figures[i];
      if (old?.id === p.id && old.kit === this.kits[p.team]) { old.clip = null; old.kick = null; return; }
      old?.fig.dispose();
      const gk = p.role === 'gk', fig = new Figure({ look: lookOf(p.def), kit: gk ? this.kits[p.team].gk : this.kits[p.team].out, number: this.numbers.get(p.id) ?? i + 1, keeper: gk, seed: hash(p.id) % 97 });
      this.stage.scene.add(fig.root);
      this.figures[i] = { fig, id: p.id, kit: this.kits[p.team], team: p.team, h: hash(p.id), kick: null, clip: null, ax: 0, az: 0 };
    });
  }

  snap(events) {
    const s = this.match.state, b = s.ball;
    return {
      n: this.pushed++, phase: s.phase, half: s.half, clock: s.clock, score: [s.score[0], s.score[1]], events,
      ball: { x: b.x, y: b.y, z: b.z, vx: b.vx, vy: b.vy, vz: b.vz, spin: b.spin, ownerId: b.ownerId },
      pl: s.players.map((p) => ({ id: p.id, team: p.team, role: p.role, def: p.def, x: p.x, z: p.z, vx: p.vx, vz: p.vz, h: p.heading, act: p.action, at: p.actionT, tired: p.fatigue })),
    };
  }

  /** Run one sim step into the buffer and schedule the animations it implies. */
  pull() {
    const last = this.queue[this.queue.length - 1];
    this.match.step(STEP);
    const s = this.snap(this.match.drainEvents());
    this.queue.push(s);
    s.pl.forEach((p, i) => {
      const f = this.figures[i], was = last.pl[i], fresh = p.act !== was.act || p.at < was.at;
      if (!f || f.id !== p.id) return;
      if (fresh && p.act === 'kick') f.kick = { n: s.n + WINDUP - Math.round(p.at / STEP), name: 'pass', left: this.leftFoot(p, s.ball) };
      if (fresh && p.act === 'tackle') f.clip = { name: 'slide', n: s.n, missed: false, left: (f.h & 1) === 1 };
      if (fresh && p.act === 'poke') f.clip = { name: 'poke', n: s.n, left: (f.h & 1) === 1 };
      if (fresh && p.act === 'chest') f.clip = { name: 'chest', n: s.n, left: false };
      if (fresh && p.act === 'head') f.clip = { name: 'head', n: s.n, left: false };
      if (fresh && p.act === 'stumble') { if (f.clip?.name === 'slide' && s.n - f.clip.n < 60) f.clip.missed = true; else f.clip = { name: 'stumble', n: s.n, left: (s.n & 1) === 1 }; }
      if (fresh && p.act === 'dive') f.clip = { name: 'dive', n: s.n, side: null };
      if (f.clip?.name === 'dive' && f.clip.side === null && s.n - f.clip.n >= 3) f.clip.side = -p.vx * Math.sin(p.h) + p.vz * Math.cos(p.h);
    });
    for (const e of s.events) if (e.type === 'pass' || e.type === 'shot') {
      const i = s.pl.findIndex((p) => p.id === e.playerId); if (i < 0) continue;
      const v = Math.hypot(s.ball.vx, s.ball.vz);
      this.figures[i].kick = { n: s.n, name: e.type === 'shot' || v > 17 ? 'shot' : 'pass', left: this.leftFoot(s.pl[i], last.ball), real: true };
    }
  }
  leftFoot(p, b) { return -(b.x - p.x) * Math.sin(p.h) + (b.z - p.z) * Math.cos(p.h) < -0.03; }

  get now() { return this.queue[1] ?? this.queue[0]; }

  /** dt: real seconds, speed: 0 when paused. Returns the snapshot on screen. */
  update(dt, speed) {
    if (!this.match) return null;
    const slow = speed > 0 && speed <= 2 && this.goalFlash > 0 ? VIEW.goalSlow : 1;
    this.goalFlash = Math.max(0, this.goalFlash - (speed ? dt : 0));
    const step = Math.min(dt, 0.25) * speed * slow;
    this.acc += step;
    for (let i = 0; this.acc >= STEP && i < 130; i++) {
      this.acc -= STEP; this.queue.shift(); this.pull();
      for (const e of this.now.events) this.react(e, this.now);
      if (this.stop) { this.stop = false; this.acc = 0; break; }
    }
    if (this.acc > STEP) this.acc = STEP;
    this.draw(this.acc / STEP, step);
    return this.now;
  }
  /** Called from an event handler: finish this frame here instead of running on. */
  halt() { this.stop = true; }

  react(e, s) {
    const b = s.ball, team = e.team ?? 0, kit = this.kits[team].out;
    const at = { x: e.x ?? b.x, z: e.z ?? b.z };
    if (e.type === 'shot' || e.type === 'pass') {
      const v = Math.hypot(b.vx, b.vz), curl = Math.abs(b.spin);
      this.ball.strike(e.type === 'shot' ? clamp(0.55 + curl * 0.12, 0, 1) : curl > 1.2 ? 0.6 : v > 17 ? 0.3 : 0.08, kit.shirt);
      if (e.type === 'shot' || v > 15) this.fx.puff(at.x, at.z, 6, -b.vx * 0.06, -b.vz * 0.06);
      if (e.type === 'shot') this.stage.shake(0.1);
    } else if (e.type === 'tackle') { this.fx.puff(at.x, at.z, 9); } else if (e.type === 'save') { this.fx.puff(at.x, at.z, 6, 0, 0, 0.6); this.stage.shake(0.22); } else if (e.type === 'post') { this.stage.shake(0.35); } else if (e.type === 'goal') {
      const side = b.x > 0 ? 1 : -1, i = s.pl.findIndex((p) => p.id === (e.scorer ?? e.playerId));
      this.goal = { t: 0, side, team, netHit: false, speed: Math.hypot(b.vx, b.vz), scorer: i, kit, target: { x: side * PITCH.halfL, z: b.z } };
      this.goalFlash = VIEW.goalSlowTime;
      this.stage.setCloseUp(this.goal.target); this.pitch.locals.cheer(team === 0);
    }
    this.onEvent?.(e, s);
  }

  runGoal(dt, s) {
    const g = this.goal, b = this.ballNow;
    if (!g) return;
    g.t += dt;
    const deep = b.x * g.side > PITCH.halfL + PITCH.goalDepth * lerp(0.95, 0.5, clamp(b.y / PITCH.goalH, 0, 1)) - 0.25;
    if (!g.netHit && (deep || g.t > 0.35)) {
      g.netHit = true;
      this.pitch.goals[g.side > 0 ? 1 : 0].hit(b.x, b.y, b.z, clamp(g.speed / 17, 0.45, 1.25));
      this.stage.shake(clamp(g.speed / 22, 0.35, 0.8));
      const cols = [g.kit.shirt, g.kit.shirt, g.kit.trim, '#fff6df', '#ffcf56'];
      this.fx.confetti(g.side * (PITCH.halfL + 0.8), -3.6, cols, g.team === 0 ? 130 : 45, g.side); this.fx.confetti(g.side * (PITCH.halfL + 0.8), 3.6, cols, g.team === 0 ? 130 : 45, g.side);
    }
    const f = this.figures[g.scorer]?.fig.root.position;
    if (g.t > 0.4 && f && this.figures[g.scorer].team === g.team) { g.target.x = lerp(f.x, g.side * PITCH.halfL, 0.4); g.target.z = f.z * 0.45; } // scorer and goal both in the picture else { g.target.x = g.side * (PITCH.halfL - 1.5); g.target.z = b.z * 0.6; }
    if (s.phase !== 'goal' || this.queue[this.queue.length - 1].phase === 'kickoff') { this.goal = null; this.stage.setCloseUp(null); }
  }

  clipsFor(f, p, t, s) {
    const out = [], v = Math.hypot(p.vx, p.vz), party = s.phase === 'goal' ? this.goal?.team : s.phase === 'fulltime' && s.score[0] !== s.score[1] ? (s.score[0] > s.score[1] ? 0 : 1) : null;
    if (party !== null && party !== undefined) {
      f.mood = Math.min(1, (f.mood ?? 0) + 0.05);
      const base = f.h % 10 / 7;
      if (p.team === party) {
        const scorer = this.goal && this.figures[this.goal.scorer] === f;
        const name = v > 2.2 ? 'joyPlane' : scorer ? (f.h % 3 ? 'kneeSlide' : 'joyArms') : ['joyJump', 'joyArms', 'joyJump'][f.h % 3];
        out.push({ name, t: t / 60 + base, weight: f.mood });
      } else if (v < 1.6) out.push({ name: f.h % 2 ? 'gutted' : 'droop', t: t / 60 + base, weight: f.mood });
      if (!f.clip && !f.kick) return out;
    } else f.mood = 0;
    if (f.clip) {
      const u = (t - f.clip.n) / 60, c = f.clip;
      if (u > 1.6) f.clip = null;
      else if (c.name === 'slide') out.push({ name: 'slide', t: c.missed ? (u < 0.3 ? u : 0.3 + (u - 0.3) * 0.55) : u < 0.2 ? u : 0.2 + (u - 0.2) * 2, mirror: c.left });
      else if (c.name === 'dive') out.push({ name: 'dive', t: u < 0.5 ? u : 0.5 + (u - 0.5) * 1.7, mirror: (c.side ?? 1) < 0, weight: Math.abs(c.side ?? 0) > 0.8 ? 1 : 0.5 });
      else out.push({ name: c.name, t: u, mirror: c.left });
    }
    if (f.kick) {
      const u = (t - f.kick.n) / 60;
      if (u > 0.7) f.kick = null; else out.push({ name: f.kick.name, t: u, mirror: f.kick.left });
    }
    return out;
  }

  draw(k, dt) {
    const a = this.queue[0], b = this.queue[1], t = lerp(a.n, b.n, k), nb = this.ballNow;
    const jumped = Math.hypot(b.ball.x - a.ball.x, b.ball.z - a.ball.z) > 1.4;
    for (const n of ['x', 'y', 'z', 'vx', 'vy', 'vz', 'spin']) nb[n] = jumped ? b.ball[n] : lerp(a.ball[n], b.ball[n], k);
    nb.ownerId = b.ball.ownerId;
    let owner = null;
    const far = this.queue[Math.min(6, this.queue.length - 1)];
    b.pl.forEach((p, i) => {
      const q = a.pl[i], f = this.figures[i];
      if (!f || q.id !== p.id) return;
      const snap = Math.hypot(p.x - q.x, p.z - q.z) > 1.2, w = snap ? 1 : k, z = far.pl[i];
      const span = (far.n - b.n) / 60 || 1;
      const m = {
        x: lerp(q.x, p.x, w), z: lerp(q.z, p.z, w), heading: q.h + wrapAngle(p.h - q.h) * w,
        vx: lerp(q.vx, p.vx, w), vz: lerp(q.vz, p.vz, w), ax: (z.vx - p.vx) / span, az: (z.vz - p.vz) / span,
        tired: p.tired, lookX: nb.x, lookZ: nb.z, clips: null,
      };
      m.clips = this.clipsFor(f, p, t, b);
      f.fig.update(m, dt);
      if (p.id === nb.ownerId) { owner = { x: m.x, z: m.z, team: p.team, name: p.def?.name ?? '' }; }
    });
    this.runGoal(dt, b);
    this.owner = owner;
    this.fx.carrier(owner?.x ?? 0, owner?.z ?? 0, owner ? this.kits[owner.team].out.shirt : '#fff', !!owner && b.phase === 'play', dt);
    this.ball.update(nb, dt, this.stage.camera, jumped);
    this.fx.update(dt); this.pitch.update(dt);
  }
}
