// Turns rule events into motion. Each handler resolves when the next event may start.
import * as THREE from 'three';
import { TIME, CARRY, GOAL, HALF_X, COLOR, tileX, tileZ } from './config.js';
import { ease, clamp, lerp } from './anim.js';

export class Playback {
  constructor({ clock, stage, pitch, figures, ball, fx, hud }) { Object.assign(this, { clock, stage, pitch, figures, ball, fx, hud }); }

  snap(state) {
    for (const p of state.players) {
      const f = this.figures[p.id]; f.setPos(tileX(p.c), tileZ(p.r), true);
      Object.assign(f, { kickT: 0, tackleT: 0, stagger: 0, dive: 0, cheer: 0, slump: 0, trap: 0, locked: false });
    }
    const b = this.restSpot(state); this.ball.setPos(b.x, b.z, true); this.ball.y = 0;
    this.faceBall();
    for (const f of this.figures) f.heading = f.wantHeading;
  }

  /** Where the ball is drawn for a settled state (held balls sit just clear of the feet). */
  restSpot(state) {
    const { x, z, ownerId } = state.ball;
    return ownerId === null ? { x, z } : this.atFeet(this.figures[ownerId], x, z);
  }
  atFeet(f, x, z) {
    let dx = x - f.x, dz = z - f.z; const l = Math.hypot(dx, dz);
    if (l < 0.02) { dx = Math.sin(f.heading); dz = Math.cos(f.heading); } else { dx /= l; dz /= l; }
    return { x: f.x + dx * CARRY, z: f.z + dz * CARRY };
  }
  faceBall(except) { for (const f of this.figures) if (f !== except) f.face(this.ball.x, this.ball.z); }

  async play(events, state) {
    for (let i = 0; i < events.length; i++) {
      const e = events[i];
      if (this[e.type]) await this[e.type](e, events[i + 1], state);
    }
    this.stage.look();
  }

  async move(e) {
    const f = this.figures[e.id], b = this.ball, n = e.path.length - 1;
    const curve = new THREE.CatmullRomCurve3(e.path.map(p => new THREE.Vector3(tileX(p.c), 0, tileZ(p.r))), false, 'centripetal');
    const from = { x: b.x, z: b.z }, start = e.carrying ? 0 : e.pickup > 0 ? e.pickup - 0.75 : Infinity, p = new THREE.Vector3(), q = new THREE.Vector3();
    const len = curve.getLength(), last = e.path[n], prev = e.path[n - 1], ex = last.c - prev.c, ez = last.r - prev.r, el = Math.hypot(ex, ez);
    if (len > 2) this.stage.look(tileX(last.c), tileZ(last.r));
    curve.getTangentAt(0, q); f.wantHeading = Math.atan2(q.x, q.z);
    await this.clock.wait(0.07);
    await this.clock.tween(Math.max(TIME.moveMin, len * TIME.tile + 0.12), u => {
      curve.getPointAt(u, p); curve.getTangentAt(u, q);
      if (u > 0.92) q.set(ex / el, 0, ez / el);
      f.setPos(p.x, p.z); f.wantHeading = Math.atan2(q.x, q.z);
      const on = clamp((u * n - start) / 0.6, 0, 1);
      if (on > 0) {
        const push = CARRY + 0.1 * Math.abs(Math.sin(u * len * 2.6)) * Math.sin(Math.PI * Math.min(1, u));
        const hx = Math.sin(f.heading), hz = Math.cos(f.heading), k = ease.inOut(on), end = clamp((u - 0.85) / 0.15, 0, 1);
        const tx = f.x + lerp(hx, ex / el, end) * push, tz = f.z + lerp(hz, ez / el, end) * push;
        b.setPos(lerp(from.x, tx, k), lerp(from.z, tz, k));
      }
      this.faceBall(f);
    }, t => { const a = 0.22; return t < a ? t * t / (2 * a) / (1 - a) : t > 1 - a ? 1 - (1 - t) ** 2 / (2 * a) / (1 - a) : (t - a / 2) / (1 - a); });
    if (start === Infinity) f.face(b.x, b.z);
  }

  /** Roll the ball along a timed path; onTime(remaining seconds) lets others react before it arrives. */
  async roll(path, onTime = () => {}) {
    const b = this.ball, t0 = path[0].t, T = Math.max(1e-3, path[path.length - 1].t - t0), dur = clamp(T, TIME.ballMin, TIME.ballMax);
    const off = { x: b.x - path[0].x, z: b.z - path[0].z }; let i = 1, pdx = 0, pdz = 0;
    await this.clock.tween(dur, u => {
      const t = t0 + u * T;
      while (i < path.length - 1 && path[i].t < t) {
        const a = path[i - 1], c = path[i], l = Math.hypot(c.x - a.x, c.z - a.z) || 1, dx = (c.x - a.x) / l, dz = (c.z - a.z) / l;
        if ((pdx || pdz) && dx * pdx + dz * pdz < 0.75) { this.fx.ring(a.x, a.z, COLOR.strip, 0.4); }
        pdx = dx; pdz = dz; i++;
      }
      const a = path[i - 1], c = path[i] || a, k = clamp((t - a.t) / Math.max(1e-5, c.t - a.t), 0, 1), o = Math.max(0, 1 - u * 6);
      b.setPos(lerp(a.x, c.x, k) + off.x * o, lerp(a.z, c.z, k) + off.z * o);
      onTime((1 - u) * dur); this.faceBall();
    }, ease.linear);
  }

  async kick(e, next) {
    const f = this.figures[e.id], end = e.end, C = this.clock;
    const aim = e.path[Math.min(e.path.length - 1, 4)];
    f.wantHeading = Math.atan2(aim.x - f.x, aim.z - f.z);
    this.stage.look(end.x, end.z, e.shot ? 0.95 : 1);
    await C.tween(TIME.windup, u => { f.kickT = u * 0.52; }, ease.out);
    this.fx.ring(this.ball.x, this.ball.z, '#ffffff', 0.35);
    C.tween(TIME.follow, u => { f.kickT = 0.52 + u * 0.48; if (u >= 1) f.kickT = 0; }, ease.linear);
    // the keeper commits as the ball arrives, whether or not they get there
    const keeper = next?.type === 'save' ? this.figures[next.id] : next?.type === 'goal' ? this.figures.find(g => g.keeper && g.team !== next.team) : null;
    const T = e.path[e.path.length - 1].t, crossed = e.path.find(p => Math.abs(p.x) > HALF_X)?.t ?? T;
    let dived = false;
    await this.roll(e.path, left => {
      if (!keeper || dived || left > T - crossed + 0.2 || Math.hypot(end.x - keeper.x, end.z - keeper.z) > 3) return;
      dived = true; this.dive(keeper, end);
    });
  }

  async dive(k, at) {
    const h = k.team ? -Math.PI / 2 : Math.PI / 2, side = (at.x - k.x) * Math.cos(h) - (at.z - k.z) * Math.sin(h);
    if (Math.abs(side) < 0.14) return this.pulse(k, 'trap', 0.4);
    k.locked = true; k.wantHeading = h; k.diveSide = Math.sign(side); const amount = clamp(Math.abs(side) * 1.9, 0.45, 1);
    await this.clock.tween(0.2, u => { k.dive = u * amount; }, ease.out);
    await this.clock.wait(0.35);
    await this.clock.tween(0.35, u => { k.dive = amount * (1 - u); });
    k.locked = false; this.faceBall();
  }
  pulse(f, key, dur) { return this.clock.tween(dur, u => { f[key] = u >= 1 ? 0 : Math.sin(Math.PI * u); }, ease.linear); }

  async tackle(e) {
    const f = this.figures[e.id], t = this.figures[e.targetId], C = this.clock, hx = f.x, hz = f.z;
    f.face(t.x, t.z); this.stage.look(t.x, t.z, 0.97);
    const lunge = 0.36 / Math.hypot(t.x - hx, t.z - hz);
    await C.tween(TIME.tackle, u => { f.tackleT = u * 0.55; f.setPos(lerp(hx, t.x, lunge * u), lerp(hz, t.z, lunge * u)); }, ease.in);
    this.stage.shake = 0.35; this.fx.spray(this.ball.x, this.ball.z, '#dffbff', 9); this.fx.ring(this.ball.x, this.ball.z, COLOR.tackle, 0.6);
    this.pulse(t, 'stagger', 0.55);
    C.tween(0.42, u => { f.tackleT = u >= 1 ? 0 : 0.55 + u * 0.45; f.setPos(lerp(hx, t.x, lunge * (1 - u)), lerp(hz, t.z, lunge * (1 - u))); });
    await this.roll(e.path);
    await C.wait(0.12);
  }

  async block(e) {
    const f = this.figures[e.id]; this.stage.shake = 0.18;
    this.fx.ring(this.ball.x, this.ball.z, COLOR.team[f.team], 0.65); this.pulse(f, 'trap', 0.3);
  }
  async save(e) {
    const f = this.figures[e.id]; this.stage.shake = 0.3;
    this.fx.ring(this.ball.x, this.ball.z, '#ffffff', 0.9); this.fx.spray(this.ball.x, this.ball.z, COLOR.team[f.team], 10);
    this.hud.banner('Saved', f.team); await this.clock.wait(0.3);
  }

  async control(e) {
    const f = this.figures[e.id], b = this.ball, from = { x: b.x, z: b.z }, to = this.atFeet(f, e.x ?? b.x, e.z ?? b.z);
    f.face(to.x, to.z);
    if (Math.hypot(to.x - from.x, to.z - from.z) > 0.03) {
      this.pulse(f, 'trap', 0.25);
      await this.clock.tween(TIME.control, u => b.setPos(lerp(from.x, to.x, u), lerp(from.z, to.z, u)), ease.out);
    }
  }

  async goal(e, _next, state) {
    const b = this.ball, side = Math.sign(b.x), sx = b.x, net = side * (HALF_X + GOAL.depth - 0.16), C = this.clock;
    C.speed = 1;                                 // the goal moment always gets its full time
    this.stage.look(side * HALF_X, 0, 0.84, 0.42); this.stage.shake = 0.5;
    const sz = b.z, ez = clamp(sz, -GOAL.half + 0.2, GOAL.half - 0.2);
    await C.tween(0.12, u => b.setPos(lerp(sx, net, u), lerp(sz, ez, u)), ease.out);
    this.pitch.goals[side > 0 ? 1 : 0].hit(b.z);
    this.fx.confetti(side * (HALF_X - 0.3), 0, e.team);
    this.hud.goal(e.team, state.score, this.figures[e.scorerId]?.team !== e.team);
    C.tween(0.4, u => b.setPos(lerp(net, net - side * 0.28, u), ez));
    const mood = v => this.figures.forEach(f => { if (f.team === e.team) f.cheer = v; else f.slump = v; });
    await C.tween(0.3, mood);
    await C.wait(TIME.goalHold);
    await C.tween(0.25, u => mood(1 - u));
  }

  async reset(_e, _n, state) {
    this.stage.look();
    const from = this.figures.map(f => [f.x, f.z]), b0 = [this.ball.x, this.ball.z];
    const to = state.players.map(p => [tileX(p.c), tileZ(p.r)]), owner = this.figures[state.ball.ownerId];
    const [ox, oz] = owner ? to[owner.id] : [0, 0], dx = state.ball.x - ox, dz = state.ball.z - oz, l = Math.hypot(dx, dz) || 1, k = owner ? CARRY / l : 1;
    this.figures.forEach((f, i) => { if (Math.hypot(to[i][0] - f.x, to[i][1] - f.z) > 0.3) f.face(...to[i]); });
    await this.clock.tween(TIME.reset, u => {
      this.figures.forEach((f, i) => f.setPos(lerp(from[i][0], to[i][0], u), lerp(from[i][1], to[i][1], u)));
      this.ball.setPos(lerp(b0[0], ox + dx * k, u), lerp(b0[1], oz + dz * k, u)); this.ball.y = Math.sin(Math.PI * u) * 0.9;
    });
    this.ball.y = 0; this.faceBall();
  }

  async turn(e) { this.hud.turn(e.team, e.round); await this.clock.wait(0.12); }
  async over(e) {
    this.stage.look();
    if (e.winner !== null) this.clock.tween(0.35, u => this.figures.forEach(f => { f[f.team === e.winner ? 'cheer' : 'slump'] = u; }));
    await this.clock.wait(0.7);
  }
}
