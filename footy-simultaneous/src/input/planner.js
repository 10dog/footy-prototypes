// Turns mouse, touch and keys into one team's secret plan. Holds that plan only between
// begin() and finish(); finish() wipes every trace (orders, undo, hover, drawings).
import { clampPath, emptyPlan, tackleTime, kickTime } from '../core/match.js';
import { PITCH, PLAN, TURN, clamp } from '../render/viewConfig.js';
import { sampleRun, sampleAt, forecast, passTo } from './forecast.js';

const blank = () => ({ path: [], kick: null, tackle: null, manual: false });
// Pull this far for full power. Near a wall the pull is shorter, so a hard bank is always in reach.
function reach(from, dx, dz) {
  const wx = Math.abs(dx) > 1e-6 ? (PITCH.hx - from.x * Math.sign(dx)) / Math.abs(dx) : 99;
  const wz = Math.abs(dz) > 1e-6 ? (PITCH.hz - from.z * Math.sign(dz)) / Math.abs(dz) : 99;
  return clamp(Math.min(wx, wz), PLAN.aimShort, PLAN.aimMax);
}
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

export class Planner {
  /** paused() is true while something else owns the screen (a replay). */
  constructor(stage, hud, paused = () => false) {
    this.paused = paused;
    this.stage = stage;
    this.hud = hud;
    this.team = -1;
    this.reset();
    const c = stage.renderer.domElement;
    c.addEventListener('pointerdown', (e) => this.down(e));
    addEventListener('pointermove', (e) => this.move(e));
    addEventListener('pointerup', (e) => this.up(e));
    addEventListener('pointercancel', () => this.cancelDrag());
    addEventListener('blur', () => this.cancelDrag());
    c.addEventListener('contextmenu', (e) => e.preventDefault());
    c.addEventListener('wheel', (e) => this.wheel(e), { passive: false });
  }

  get active() { return this.team >= 0; }

  reset() {
    this.team = -1;
    this.state = null;
    this.ids = [];
    this.orders = {};
    this.samples = {};
    this.cast = null;
    this.sel = null;
    this.arm = null; // 'kick' | 'tackle'
    this.drag = null;
    this.armBefore = null;
    this.hover = null;
    this.pointer = null;
    this.history = [];
    this.t = 0;
    this.playing = false;
    this.stage.clearOrders();
    this.stage.renderer.domElement.style.cursor = '';
  }

  begin(state, team) {
    this.reset();
    this.team = team;
    this.state = state;
    this.ids = state.players.filter((p) => p.team === team).map((p) => p.id);
    for (const id of this.ids) this.orders[id] = blank();
    const b = state.ball;
    this.select(this.ids.includes(b.ownerId) ? b.ownerId : [...this.ids].sort((i, j) => dist(state.players[i], b) - dist(state.players[j], b))[0]);
    this.refresh();
  }

  finish() {
    this.disarm(); // an aim that was never clicked does not count
    const plan = emptyPlan(this.state, this.team);
    for (const id of this.ids) {
      const { path, kick, tackle } = this.orders[id];
      plan[id] = { path: path.map((p) => ({ x: p.x, z: p.z })), kick: kick && { ...kick }, tackle: tackle && { ...tackle } };
    }
    this.reset();
    this.hud.planCleared();
    return plan;
  }

  // ------------------------------------------------------------ edits

  snapshot() { return JSON.stringify({ orders: this.orders, sel: this.sel, t: this.t }); }
  remember(s = this.snapshot()) { this.history.push(s); if (this.history.length > 60) this.history.shift(); }

  undo() {
    if (!this.active || this.drag) return;
    this.disarm();
    const s = this.history.pop();
    if (!s) return;
    Object.assign(this, JSON.parse(s));
    this.arm = null;
    this.refresh();
  }

  select(id) {
    if (!this.active) return;
    this.disarm();
    this.sel = id;
    const o = id != null && this.orders[id];
    if (o && (o.kick || o.tackle)) this.t = (o.kick || o.tackle).at;
    this.refresh();
  }

  armAction(kind) {
    if (!this.active || this.sel == null || this.drag) return;
    if (kind === 'tackle' && this.state.ball.ownerId === this.sel) return;
    if (kind === 'kick' && this.state.ball.ownerId !== this.sel && !this.cast?.receives?.[this.sel]) return;
    const was = this.arm;
    this.disarm();
    this.arm = was === kind ? null : kind;
    this.playing = false;
    this.refresh();
    if (this.arm && this.pointer) this.previewArm();
  }

  clear(id = this.sel) {
    if (!this.active || id == null) return;
    this.disarm();
    const o = this.orders[id];
    if (o.path.length || o.kick || o.tackle) { this.remember(); this.orders[id] = blank(); this.t = 0; }
    this.refresh();
  }

  clearAll() {
    if (!this.active || !this.ids.some((i) => this.hasOrder(i))) return;
    this.disarm();
    this.remember();
    for (const id of this.ids) this.orders[id] = blank();
    this.t = 0;
    this.refresh();
  }

  hasOrder(id) { const o = this.orders[id]; return !!(o && (o.path.length > 1 || o.kick || o.tackle)); }

  setTime(id, t) {
    if (!this.active) return;
    this.disarm();
    const o = id != null ? this.orders[id] : null, act = o && (o.kick || o.tackle);
    t = clamp(t, 0, TURN);
    if (act) {
      act.at = o.kick ? kickTime(t) : tackleTime(t);
      o.manual = true;
      if (o.kick) this.reclamp(id);
      if (o.tackle) this.limitTackle(id);
      t = act.at;
      this.sel = id;
    }
    this.t = t;
    this.playing = false;
    this.refresh();
  }

  play() { this.disarm(); if (this.active) { this.playing = true; this.t = 0; } }

  // A release time that suits the run just drawn, until the player sets one himself.
  autoTime(id, kind) {
    const o = this.orders[id];
    if (o.manual) return this.t;
    const end = o.path.length > 1 ? this.samples[id].runEnd : 0;
    if (kind === 'kick') return kickTime(this.state.ball.ownerId === id ? Math.min(end, PLAN.autoReleaseCap) : 0);
    return tackleTime(end ? Math.min(end, PLAN.autoReleaseCap) : 0.1);
  }

  reclamp(id) {
    const o = this.orders[id];
    if (o.path.length) o.path = clampPath(this.state, id, o.raw || o.path, o.kick);
  }

  limitTackle(id) {
    const o = this.orders[id];
    if (!o.tackle) return;
    this.sample(id);
    const p = this.tackleFrom(id, o.tackle.at), d = dist(p, o.tackle);
    // keep the same direction and reach when the run or the timing moves
    if (o.lunge) { o.tackle.x = p.x + o.lunge.x; o.tackle.z = p.z + o.lunge.z; }
    else if (d > PLAN.tackleRange) { const k = PLAN.tackleRange / d; o.tackle.x = p.x + (o.tackle.x - p.x) * k; o.tackle.z = p.z + (o.tackle.z - p.z) * k; }
  }

  tackleFrom(id, at) { return sampleAt(sampleRun(this.state, id, { path: this.orders[id].path }), at); }

  aimKick(id, g) {
    const o = this.orders[id];
    const at = o.kick ? o.kick.at : this.autoTime(id, 'kick');
    const from = this.kickFrom(id, at);
    const mate = this.overMate(id), pass = mate && passTo(from, at, this.samples[mate.id], mate.atEnd);
    if (pass) { // pointing at a man means a pass he can take; it follows him if his run changes
      o.tackle = null; o.lunge = null;
      o.kick = { ...pass, at }; o.to = mate;
      this.reclamp(id);
      this.t = at;
      return;
    }
    o.to = null;
    const dx = g.x - from.x, dz = g.z - from.z, d = Math.hypot(dx, dz);
    if (d < 0.15) return;
    const power = clamp((d - PLAN.aimMin) / (reach(from, dx / d, dz / d) - PLAN.aimMin), PLAN.minPower, 1);
    o.tackle = null; o.lunge = null;
    o.kick = { dx: dx / d, dz: dz / d, power, at };
    this.reclamp(id);
    this.t = at;
  }

  /** The team-mate (or the end of his run) under the pointer. */
  overMate(id) {
    const p = this.pointer, m = this.stage.pxPerMetre;
    let best = null;
    for (const i of this.ids) {
      if (i === id || !p) continue;
      const path = this.orders[i].path, q = path.length > 1 && this.stage.project(path[path.length - 1].x, 0, path[path.length - 1].z);
      const body = this.figure(i, p), end = q ? Math.hypot(q.x - p.x, q.y - p.y) : 1e9, d = Math.min(body, end);
      if (d < Math.max(12, m * 0.45) && (!best || d < best.d)) best = { id: i, atEnd: end <= body, d };
    }
    return best && { id: best.id, atEnd: best.atEnd };
  }

  /** Pixels from a point to a player's figure. */
  figure(id, p) {
    const pl = this.state.players[id], a = this.stage.project(pl.x, 0.1, pl.z), b = this.stage.project(pl.x, 2.2, pl.z);
    const k = clamp(((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / ((b.x - a.x) ** 2 + (b.y - a.y) ** 2 || 1), 0, 1);
    return Math.hypot(a.x + (b.x - a.x) * k - p.x, a.y + (b.y - a.y) * k - p.y);
  }

  /** Passes aimed at a man stay with him when a run or a time changes. */
  keepPasses() {
    for (const id of this.ids) {
      const o = this.orders[id];
      if (!o.kick || !o.to) continue;
      const pass = passTo(this.kickFrom(id, o.kick.at), o.kick.at, this.samples[o.to.id], o.to.atEnd && this.orders[o.to.id].path.length > 1);
      if (pass) Object.assign(o.kick, pass);
    }
  }

  // Where the ball leaves him: the forecast knows if a team-mate's pass reaches him first.
  kickFrom(id, at) {
    const r = this.cast?.receives[id];
    if (this.state.ball.ownerId !== id && r && !r.hard) return sampleAt(this.samples[id], Math.max(at, r.t));
    return sampleAt(this.samples[id], at);
  }

  aimTackle(id, g) {
    const o = this.orders[id];
    const at = o.tackle ? o.tackle.at : this.autoTime(id, 'tackle');
    const p = this.tackleFrom(id, at), d = dist(p, g), k = Math.min(1, PLAN.tackleRange / (d || 1));
    o.kick = null;
    o.lunge = { x: (g.x - p.x) * k, z: (g.z - p.z) * k };
    o.tackle = { x: p.x + o.lunge.x, z: p.z + o.lunge.z, at };
    this.t = at;
  }

  // ------------------------------------------------------------ pointer

  where(e) {
    const r = this.stage.renderer.domElement.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  ground(p) {
    const g = this.stage.ground(p.x, p.y);
    return { x: clamp(g.x, -14, 14), z: clamp(g.z, -9, 9) };
  }

  handle(id) {
    const o = this.orders[id];
    if (!o) return null;
    if (o.kick) { const k = this.cast.kicks[id]; return k.from; }
    if (this.state.ball.ownerId !== id || o.tackle) return null;
    if (o.path.length > 1) return sampleAt(this.samples[id], this.autoTime(id, 'kick'));
    return { x: this.state.ball.x, z: this.state.ball.z };
  }

  knob(id) {
    const k = this.orders[id].kick, f = this.cast.kicks[id].from, to = this.orders[id].to;
    if (to) return sampleAt(this.samples[to.id], to.atEnd ? TURN : 0);
    const d = PLAN.aimMin + k.power * (reach(f, k.dx, k.dz) - PLAN.aimMin);
    return { x: f.x + k.dx * d, z: f.z + k.dz * d };
  }

  pick(p, touch) {
    const s = this.stage, m = s.pxPerMetre, slack = touch ? 12 : 0;
    const px = (g, y = 0) => { const q = s.project(g.x, y, g.z); return Math.hypot(q.x - p.x, q.y - p.y); };
    let best = null;
    const offer = (d, limit, hit) => { if (d <= limit + slack && (!best || d < best.d)) best = { d, ...hit }; };
    const sel = this.sel;
    if (sel != null) {
      const o = this.orders[sel], h = this.handle(sel);
      if (h) offer(px(h) - 3, Math.max(12, m * 0.42), { kind: 'aim', id: sel });
      if (o.kick) offer(px(this.knob(sel)) - 3, Math.max(12, m * 0.4), { kind: 'aim', id: sel });
      if (o.tackle) offer(px(o.tackle) - 3, Math.max(12, m * 0.45), { kind: 'lunge', id: sel });
    }
    const own = this.state.ball.ownerId;
    if (own !== sel && this.ids.includes(own) && !this.hasOrder(own)) offer(px(this.state.ball), Math.max(9, m * 0.3), { kind: 'aim', id: own });
    for (const id of this.ids) {
      const o = this.orders[id];
      if (o.path.length > 1) offer(px(o.path[o.path.length - 1]), Math.max(11, m * 0.4), { kind: 'extend', id });
      offer(this.figure(id, p), Math.max(14, m * 0.5), { kind: 'run', id });
    }
    return best;
  }

  down(e) {
    if (!this.active || this.drag || this.paused()) return;
    const p = this.where(e), g = this.ground(p);
    this.pointer = p;
    this.playing = false;
    if (e.button === 2) {
      if (this.arm) { this.cancelArm(); return; }
      const hit = this.pick(p);
      this.clear(hit ? hit.id : this.sel);
      return;
    }
    if (e.button !== 0) return;
    e.preventDefault();
    const before = this.armBefore || this.snapshot();
    this.armBefore = null;
    if (this.arm) {
      const kind = this.arm === 'kick' ? 'aim' : 'lunge';
      this.arm = null;
      this.drag = { kind, id: this.sel, start: p, before, moved: true, pid: e.pointerId };
      this.applyAim(g);
      return;
    }
    const hit = this.pick(p, e.pointerType === 'touch');
    if (!hit) { this.select(null); return; }
    if (hit.id !== this.sel) this.select(hit.id);
    this.drag = { ...hit, start: p, before, moved: false, pid: e.pointerId, raw: hit.kind === 'extend' ? this.orders[hit.id].path.slice() : [] };
    if (hit.kind === 'run') { const pl = this.state.players[hit.id]; this.drag.grab = g; this.drag.off = { x: g.x - pl.x, z: g.z - pl.z }; }
    this.refresh();
  }

  move(e) {
    if (!this.active || this.paused()) return;
    const p = this.where(e);
    this.pointer = p;
    const d = this.drag;
    if (!d) {
      if (this.arm) this.previewArm();
      else this.setHover(e.target === this.stage.renderer.domElement ? this.pick(p) : null);
      return;
    }
    if (e.pointerId !== d.pid) return;
    if (!d.moved && Math.hypot(p.x - d.start.x, p.y - d.start.y) < 5) return;
    d.moved = true;
    const g = this.ground(p);
    if (d.off) { // he was grabbed by the shirt, not the feet: ease the line onto the pointer
      const k = Math.max(0, 1 - dist(g, d.grab) / 2);
      g.x -= d.off.x * k; g.z -= d.off.z * k;
    }
    if (d.kind === 'aim' || d.kind === 'lunge') this.applyAim(g);
    else this.draw(g);
  }

  draw(g) {
    const d = this.drag, o = this.orders[d.id], raw = d.raw;
    const last = raw[raw.length - 1] || this.state.players[d.id];
    if (dist(last, g) < PLAN.pointGap) return;
    raw.push(g);
    // soften the newest corner so a shaky hand still gives a clean line
    const n = raw.length;
    if (n > 2) { const a = raw[n - 3], b = raw[n - 2]; b.x = b.x * 0.5 + (a.x + g.x) * 0.25; b.z = b.z * 0.5 + (a.z + g.z) * 0.25; }
    o.raw = raw.map((q) => ({ x: q.x, z: q.z }));
    o.path = clampPath(this.state, d.id, o.raw, o.kick);
    this.sample(d.id);
    if (!o.manual) { const act = o.kick || o.tackle; if (act) act.at = this.autoTime(d.id, o.kick ? 'kick' : 'tackle'); }
    this.limitTackle(d.id);
    this.t = o.kick || o.tackle ? (o.kick || o.tackle).at : this.samples[d.id].runEnd;
    this.refresh();
  }

  applyAim(g) {
    const d = this.drag;
    if (d.kind === 'aim') this.aimKick(d.id, g); else this.aimTackle(d.id, g);
    this.refresh();
  }

  // Armed from the chip: the order follows the pointer until a click sets it.
  previewArm() {
    this.armBefore ||= this.snapshot();
    const g = this.ground(this.pointer);
    if (this.arm === 'kick') this.aimKick(this.sel, g); else this.aimTackle(this.sel, g);
    this.refresh();
  }

  /** Drop an aim that is still following the pointer and put the old order back. */
  disarm() {
    if (this.armBefore) { Object.assign(this, JSON.parse(this.armBefore)); this.armBefore = null; }
    this.arm = null;
  }

  cancelArm() { this.disarm(); this.refresh(); }

  up(e) {
    const d = this.drag;
    if (!d || e.pointerId !== d.pid) return;
    this.drag = null;
    if (d.moved) this.remember(d.before);
    this.refresh();
  }

  cancelDrag() {
    if (!this.drag) return;
    const s = this.drag.before;
    this.drag = null;
    Object.assign(this, JSON.parse(s));
    this.refresh();
  }

  wheel(e) {
    e.preventDefault();
    if (!this.active || this.paused() || this.drag || this.sel == null) return;
    const o = this.orders[this.sel], act = o.kick || o.tackle;
    if (!act || this.arm) return;
    const now = performance.now();
    if (now - (this.wheelT || 0) > 600) this.remember();
    this.wheelT = now;
    this.setTime(this.sel, act.at - Math.sign(e.deltaY) * PLAN.wheelStep);
  }

  setHover(hit) {
    this.hover = hit;
    this.stage.renderer.domElement.style.cursor = hit ? 'grab' : '';
  }

  key(e) {
    if (!this.active) return false;
    const k = e.key.toLowerCase();
    if (k >= '1' && k <= '3') this.select(this.ids[+k - 1]);
    else if (k === 'k') this.armAction('kick');
    else if (k === 't') this.armAction('tackle');
    else if (k === 'z') this.undo();
    else if (k === 'x' || k === 'delete' || k === 'backspace') this.clear();
    else if (k === 'p') this.play();
    else if (k === 'escape' && (this.arm || this.drag)) this.drag ? this.cancelDrag() : this.cancelArm();
    else return false;
    return true;
  }

  // ------------------------------------------------------------ drawing

  sample(id) { this.samples[id] = sampleRun(this.state, id, this.orders[id]); }

  refresh() {
    if (!this.active) return;
    for (const id of this.ids) this.sample(id);
    this.keepPasses();
    this.cast = forecast(this.state, this.ids, this.orders, this.samples);
    for (const id of this.ids) {
      const o = this.orders[id], sel = id === this.sel, k = o.kick && this.cast.kicks[id];
      let range = null, tackle = null;
      if (o.tackle) {
        const from = this.tackleFrom(id, o.tackle.at);
        tackle = { from, to: o.tackle };
        if (sel) range = from;
      } else if (sel && this.arm === 'tackle') range = this.tackleFrom(id, this.autoTime(id, 'tackle'));
      this.stage.orders.get(id).show({
        path: o.path, end: o.path[o.path.length - 1], selected: sel, tackle, tackleRange: range,
        kick: k && { ...k, knob: sel ? this.knob(id) : null },
        ballHandle: !o.kick && sel ? this.handle(id) : null, hot: true,
      });
    }
    this.hud.plan(this.view());
  }

  view() {
    const s = this.state, own = s.ball.ownerId, sel = this.sel, o = sel != null ? this.orders[sel] : null;
    const num = (id) => s.players[id].num;
    const rec = this.cast.receives;
    let hint = 'Drag a player to run', alert = false;
    if (this.arm === 'kick') hint = 'Aim, then click';
    else if (this.arm === 'tackle') hint = 'Pick a spot, then click';
    else if (o?.kick) {
      const c = this.cast.kicks[sel], goal = c.pts.find((p) => p.goal), to = this.ids.find((i) => i !== sel && rec[i] && rec[i].t > c.t && Math.hypot(rec[i].x - c.pts[c.pts.length - 1].x, rec[i].z - c.pts[c.pts.length - 1].z) < 0.1);
      const hard = c.linked && this.ids.find((i) => rec[i]?.hard && rec[i].t > c.t);
      if (!c.linked) hint = `First time, if it reaches ${num(sel)}`;
      else if (hard != null && hard !== false) { hint = `Too hard for ${num(hard)} to trap`; alert = true; }
      else if (to != null) hint = `Pass to ${num(to)}`;
      else if (goal && (goal.x > 0) === (this.team === 0)) hint = goal.t <= TURN ? 'On target' : 'On target next turn';
      else if (goal) { hint = 'Heading for your own goal'; alert = true; }
      else hint = 'Slide to time the kick';
    } else if (o?.tackle) hint = 'Slide to time the tackle';
    else if (sel != null && sel === own) hint = o.path.length > 1 ? 'Drag the ring to kick' : 'Drag the ball to kick';
    else if (o?.path.length > 1) hint = 'Add a kick or tackle';
    return {
      team: this.team, aiming: !!(this.arm || this.drag), t: this.t, hint, alert, sel, canUndo: this.history.length > 0, any: this.ids.some((i) => this.hasOrder(i)),
      chip: sel != null && !this.arm && !this.drag ? { avoid: this.landmarks(sel), x: s.players[sel].x, z: s.players[sel].z, kick: !!o.kick, tackle: !!o.tackle, canTackle: own !== sel, canClear: this.hasOrder(sel) } : null,
      lanes: this.ids.map((id) => {
        const q = this.orders[id];
        return { id, num: num(id), sel: id === sel, run: q.path.length > 1 || q.tackle ? this.samples[id].runEnd : 0, kind: q.kick ? 'kick' : q.tackle ? 'tackle' : null, at: (q.kick || q.tackle)?.at ?? 0, receive: rec[id] && !rec[id].hard ? rec[id].t : null };
      }),
    };
  }

  // Things worth clicking that the action buttons must not sit on.
  landmarks(sel) {
    const out = [], add = (p, y = 0) => p && out.push([p.x, y, p.z]);
    for (const id of this.ids) {
      const p = this.state.players[id], o = this.orders[id];
      add(p); add(p, 1.2); add(p, 2.6);
      if (o.path.length > 1) add(o.path[o.path.length - 1]);
      if (id !== sel) continue;
      add(this.handle(id)); add(o.tackle);
      if (o.kick) add(this.knob(id));
    }
    return out;
  }

  /** Per frame: ghosts, pulses, preview playback. */
  tick(dt, now) {
    if (!this.active) return;
    if (this.playing) {
      this.t += dt * 0.8;
      if (this.t >= TURN) { this.t = TURN; this.playing = false; }
      this.hud.time(this.t);
    }
    const s = this.stage, act = this.t > 0.02;
    for (const id of this.ids) {
      s.orders.get(id).update(now);
      const g = s.ghosts.get(id), p = sampleAt(this.samples[id], this.t), me = this.state.players[id];
      const show = act && Math.hypot(p.x - me.x, p.z - me.z) > 0.45;
      if (show) {
        const q = sampleAt(this.samples[id], Math.max(0, this.t - 0.06)), dx = p.x - q.x, dz = p.z - q.z, moving = Math.hypot(dx, dz) > 0.02;
        const o = this.orders[id], down = o.tackle && this.t > o.tackle.at + 0.02;
        g.update({ ...p, vx: moving ? dx / 0.06 : 0, vz: moving ? dz / 0.06 : 0, heading: moving ? Math.atan2(dz, dx) : g.root.visible ? g.heading : me.heading, action: down ? 'tackle' : 'idle' }, dt, dt, { now, snap: !g.root.visible });
      }
      g.root.visible = show;
    }
    const b = act ? this.cast.ball(this.t) : null;
    s.ghostBall.visible = !!b && dist(b, this.state.ball) > 0.3;
    if (b) s.ghostBall.position.set(b.x, 0.2, b.z);
  }
}
