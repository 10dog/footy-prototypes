// Turn resolution. Pure functions on plain objects; no team is ever handled "first":
// all movement is computed from the same snapshot and contests go to the closest man.
import { BALL, DT, FIELD, GOAL, KICK, PLAYER, RULES, TACKLE, TOUCH } from './config.js';

const T = RULES.turnTime;
const EPS = 1e-9;
const MAX_X = FIELD.halfX - PLAYER.radius;
const MAX_Z = FIELD.halfZ - PLAYER.radius;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

export const kickSpeed = (power) => KICK.minSpeed + (KICK.maxSpeed - KICK.minSpeed) * clamp(power, 0, 1);
export const kickPower = (speed) => clamp((speed - KICK.minSpeed) / (KICK.maxSpeed - KICK.minSpeed), 0, 1);
/** Orders fire on a simulation step; this is the exact time a kick set for `at` leaves the foot. */
export const kickTime = (at) => Math.round(clamp(at, KICK.windup, KICK.latest) / DT) * DT;
export const tackleTime = (at) => Math.round(clamp(at, 0, T - TACKLE.time) / DT) * DT;

// ---------------------------------------------------------------- ball

/** Moves a free ball one step. Returns 0, 1 (hit something) or 2 (in the goal). */
export function stepBall(b, dt) {
  const sp = Math.sqrt(b.vx * b.vx + b.vz * b.vz);
  if (sp > 0) {
    const k = Math.max(0, sp - (BALL.rollDrag + BALL.airDrag * sp) * dt) / sp;
    b.vx *= k; b.vz *= k;
    b.x += b.vx * dt; b.z += b.vz * dt;
  }
  return collideBall(b);
}

function collideBall(b) {
  const r = BALL.radius;
  let ax = Math.abs(b.x), az = Math.abs(b.z), hit = 0;
  const sx = b.x < 0 ? -1 : 1, sz = b.z < 0 ? -1 : 1;
  if (ax > FIELD.halfX) { // inside the goal recess
    const side = GOAL.halfWidth - r, back = FIELD.halfX + GOAL.depth - r;
    if (az > side) { b.z = sz * side; if (b.vz * sz > 0) b.vz *= -GOAL.netBounce; }
    if (ax > back) { b.x = sx * back; if (b.vx * sx > 0) { b.vx *= -GOAL.netBounce; b.vz *= 0.5; } }
    return ax > FIELD.halfX + r ? 2 : 0;
  }
  const limZ = FIELD.halfZ - r, limX = FIELD.halfX - r;
  if (az > limZ) {
    b.z = sz * (2 * limZ - az); az = Math.abs(b.z);
    if (b.vz * sz > 0) { b.vz *= -BALL.bounce; b.vx *= BALL.bounce; hit = 1; }
  }
  if (ax > limX) {
    if (az >= GOAL.halfWidth) {
      b.x = sx * (2 * limX - ax);
      if (b.vx * sx > 0) { b.vx *= -BALL.bounce; b.vz *= BALL.bounce; hit = 1; }
    } else { // post
      const nx = b.x - sx * FIELD.halfX, nz = b.z - sz * GOAL.halfWidth;
      const d = Math.sqrt(nx * nx + nz * nz);
      if (d < r && d > EPS) {
        const ux = nx / d, uz = nz / d, vn = b.vx * ux + b.vz * uz;
        b.x += ux * (r - d); b.z += uz * (r - d);
        if (vn < 0) {
          b.vx = (b.vx - 2 * vn * ux) * BALL.bounce;
          b.vz = (b.vz - 2 * vn * uz) * BALL.bounce;
          hit = 1;
        }
      }
    }
  }
  return hit;
}

/** Ball centre at the moment of release for a man standing at x,z kicking along dx,dz. */
export function kickOrigin(x, z, dx, dz) {
  const r = BALL.radius;
  return {
    x: clamp(x + dx * BALL.foot, r - FIELD.halfX, FIELD.halfX - r),
    z: clamp(z + dz * BALL.foot, r - FIELD.halfZ, FIELD.halfZ - r),
  };
}

/** Power that rolls the ball `d` metres in `t` seconds, and its speed on arrival. Outside 0..1 = can't be done. */
export function weighPass(d, t) {
  const c = BALL.rollDrag / BALL.airDrag, e = Math.exp(-BALL.airDrag * t);
  const v = ((d + c * t) * BALL.airDrag) / (1 - e) - c;
  return { power: (v - KICK.minSpeed) / (KICK.maxSpeed - KICK.minSpeed), arrive: (v + c) * e - c };
}

function rollOut(b, t, until) {
  const out = [{ x: b.x, z: b.z, t }];
  for (let i = 1; t < until - EPS; i++) {
    const hit = stepBall(b, DT);
    t += DT;
    if (hit || i % 3 === 0 || t >= until - EPS) {
      const p = { x: b.x, z: b.z, t };
      if (hit === 1) p.bounce = true;
      if (hit === 2) p.goal = true;
      out.push(p);
      if (hit === 2) break;
    }
  }
  return out;
}

/** `from` is the KICKER's position at release (use positionAt); the foot offset is added here. */
export function predictBall(state, from, kick, until = T) {
  const l = Math.hypot(kick.dx, kick.dz) || 1, dx = kick.dx / l, dz = kick.dz / l;
  const v = kickSpeed(kick.power), o = kickOrigin(from.x, from.z, dx, dz);
  return rollOut({ x: o.x, z: o.z, vx: dx * v, vz: dz * v }, kickTime(kick.at ?? 0), until);
}

/** Path of the ball that is already rolling, over the coming turn. */
export function predictLoose(state, until = T) {
  const b = state.ball;
  return rollOut({ x: b.x, z: b.z, vx: b.ownerId == null ? b.vx : 0, vz: b.ownerId == null ? b.vz : 0 }, 0, until);
}

// ---------------------------------------------------------------- running

/** Metres this player can cover this turn. A carrier who releases early runs free afterwards. */
export function runBudget(state, id, kick = null) {
  const p = state.players[id];
  let b = PLAYER.runBudget;
  if (state.ball.ownerId === id) {
    b = PLAYER.ballBudget;
    if (kick) b += (PLAYER.runBudget - PLAYER.ballBudget) * (1 - kickTime(kick.at) / T);
  }
  return Math.max(0, b * (1 - (p.downFor || 0) / T));
}

/** Path trimmed to what he can run. Always starts at his current position. */
export function clampPath(state, id, points, kick = null) {
  const p = state.players[id];
  const out = [{ x: p.x, z: p.z }];
  let left = runBudget(state, id, kick), x = p.x, z = p.z;
  for (const q of points || []) {
    if (!q || !Number.isFinite(q.x) || !Number.isFinite(q.z)) continue;
    const qx = clamp(q.x, -MAX_X, MAX_X), qz = clamp(q.z, -MAX_Z, MAX_Z);
    const d = Math.hypot(qx - x, qz - z);
    if (d < 0.02) continue;
    if (d >= left) {
      if (left > 0.02) out.push({ x: x + ((qx - x) * left) / d, z: z + ((qz - z) * left) / d });
      break;
    }
    out.push({ x: qx, z: qz });
    left -= d; x = qx; z = qz;
  }
  return out;
}

const STEP = 0.2;
/** Resampled, rounded path with a speed limit at each point (slow into corners). */
export function buildTrack(path) {
  const n0 = path.length;
  let len = 0;
  for (let i = 1; i < n0; i++) len += Math.hypot(path[i].x - path[i - 1].x, path[i].z - path[i - 1].z);
  if (len < 0.03) return { n: 1, x: [path[0].x], z: [path[0].z], s: [0], cap: [0], len: 0 };
  const n = Math.max(2, Math.ceil(len / STEP) + 1), gap = len / (n - 1);
  let x = new Array(n), z = new Array(n);
  x[0] = path[0].x; z[0] = path[0].z;
  let seg = 1, base = 0, sl = Math.hypot(path[1].x - path[0].x, path[1].z - path[0].z);
  for (let i = 1; i < n - 1; i++) {
    const want = i * gap;
    while (seg < n0 - 1 && base + sl < want) {
      base += sl; seg++;
      sl = Math.hypot(path[seg].x - path[seg - 1].x, path[seg].z - path[seg - 1].z);
    }
    const k = sl > 0 ? Math.min(1, (want - base) / sl) : 0;
    x[i] = path[seg - 1].x + (path[seg].x - path[seg - 1].x) * k;
    z[i] = path[seg - 1].z + (path[seg].z - path[seg - 1].z) * k;
  }
  x[n - 1] = path[n0 - 1].x; z[n - 1] = path[n0 - 1].z;
  if (n0 > 2) {
    for (let pass = 0; pass < 2; pass++) {
      const a = x.slice(), b = z.slice();
      for (let i = 1; i < n - 1; i++) {
        a[i] = 0.5 * x[i] + 0.25 * (x[i - 1] + x[i + 1]);
        b[i] = 0.5 * z[i] + 0.25 * (z[i - 1] + z[i + 1]);
      }
      x = a; z = b;
    }
  }
  const s = new Array(n), cap = new Array(n);
  s[0] = 0;
  for (let i = 1; i < n; i++) s[i] = s[i - 1] + Math.hypot(x[i] - x[i - 1], z[i] - z[i - 1]);
  cap[0] = cap[n - 1] = 99;
  for (let i = 1; i < n - 1; i++) {
    const ax = x[i] - x[i - 1], az = z[i] - z[i - 1], bx = x[i + 1] - x[i], bz = z[i + 1] - z[i];
    const turn = Math.abs(Math.atan2(ax * bz - az * bx, ax * bx + az * bz));
    cap[i] = turn < 0.01 ? 99 : Math.max(0.9, Math.sqrt((PLAYER.cornering * (s[i + 1] - s[i - 1]) * 0.5) / turn));
  }
  for (let i = n - 2; i >= 0; i--) {
    cap[i] = Math.min(cap[i], Math.sqrt(cap[i + 1] * cap[i + 1] + 2 * PLAYER.brake * (s[i + 1] - s[i])));
  }
  return { n, x, z, s, cap, len: s[n - 1] };
}

const newRun = (order) => ({
  order, track: order.track, i: 0, s: 0, v: 0, qx: 0, qz: 0, offX: 0, offZ: 0,
  kicked: false, readyT: 0, noTouch: 0, safe: 0,
  lunge: null, tackled: false, ease: 1, fx: 1, fz: 0,
});

function startRun(run, p) {
  const tr = run.track;
  run.qx = p.x; run.qz = p.z;
  if (tr.n > 1) {
    const l = tr.s[1] || 1;
    run.v = Math.max(0, (p.vx * (tr.x[1] - tr.x[0]) + p.vz * (tr.z[1] - tr.z[0])) / l);
  }
  run.fx = Math.cos(p.heading); run.fz = Math.sin(p.heading);
}

/** Advances the target point along the track. */
function advance(run, vmax, t, dt) {
  const tr = run.track, rem = tr.len - run.s;
  if (rem <= EPS) { run.v = 0; return; }
  let i = run.i;
  const span = tr.s[i + 1] - tr.s[i], f = span > 0 ? (run.s - tr.s[i]) / span : 0;
  const corner = tr.cap[i] + (tr.cap[i + 1] - tr.cap[i]) * f;
  const stop = Math.max(Math.sqrt(2 * PLAYER.brake * rem), rem / Math.max(dt, T - t));
  const want = Math.min(vmax, corner, stop);
  run.v = run.v < want ? Math.min(want, run.v + PLAYER.accel * dt) : Math.max(want, run.v - PLAYER.brake * 1.5 * dt);
  run.s = Math.min(tr.len, run.s + Math.max(run.v, 0.25) * dt);
  while (i < tr.n - 2 && tr.s[i + 1] < run.s) i++;
  run.i = i;
  const g = tr.s[i + 1] - tr.s[i], k = g > 0 ? Math.min(1, (run.s - tr.s[i]) / g) : 1;
  run.qx = tr.x[i] + (tr.x[i + 1] - tr.x[i]) * k + run.offX;
  run.qz = tr.z[i] + (tr.z[i + 1] - tr.z[i]) * k + run.offZ;
}

function lungeFrom(x, z, order, fx, fz) {
  let dx = order.x - x, dz = order.z - z;
  const d = Math.hypot(dx, dz);
  if (d < 0.05) { dx = fx; dz = fz; } else { dx /= d; dz /= d; }
  const len = d < 0.05 ? 0.4 : Math.min(TACKLE.range, d);
  return { dx, dz, v: len / TACKLE.time, t: 0 };
}

/**
 * Where he will be at time t if nobody touches him. `order` (optional: {kick, tackle}) makes
 * a carrier speed up after his release and adds the lunge.
 */
export function positionAt(state, id, path, t, order = null) {
  const p = state.players[id], kick = order?.kick || null, tackle = kick ? null : order?.tackle || null;
  const run = newRun({ track: buildTrack(clampPath(state, id, path, kick)) });
  startRun(run, p);
  const has = state.ball.ownerId === id, tk = kick ? kickTime(kick.at) : Infinity;
  const tt = tackle && !has ? tackleTime(tackle.at) : Infinity;
  const end = Math.min(t, tt, T), n = Math.floor(end / DT + 1e-6);
  let down = p.downFor || 0, now = 0;
  const go = (dt) => {
    if (down > EPS) { down -= dt; run.v = 0; }
    else advance(run, has && now < tk - EPS ? PLAYER.ballSpeed : PLAYER.runSpeed, now, dt);
    now += dt;
  };
  for (let i = 0; i < n; i++) go(DT);
  if (end - n * DT > 1e-6) go(end - n * DT);
  let x = run.qx, z = run.qz;
  if (t > tt) {
    const l = lungeFrom(x, z, tackle, run.fx, run.fz), d = l.v * Math.min(TACKLE.time, t - tt);
    x = clamp(x + l.dx * d, -MAX_X, MAX_X); z = clamp(z + l.dz * d, -MAX_Z, MAX_Z);
  }
  return { x, z };
}

// ---------------------------------------------------------------- orders

const NO_ORDER = () => ({ path: [], kick: null, tackle: null });

/** Validated, trimmed copy of one player's order, with its track ready to run. */
export function compileOrder(state, id, raw) {
  const o = raw || NO_ORDER();
  let kick = null, tackle = null;
  if (o.kick && Number.isFinite(o.kick.dx) && Number.isFinite(o.kick.dz)) {
    const l = Math.hypot(o.kick.dx, o.kick.dz);
    if (l > EPS) kick = { dx: o.kick.dx / l, dz: o.kick.dz / l, power: clamp(+o.kick.power || 0, 0, 1), at: kickTime(+o.kick.at || 0) };
  }
  if (!kick && o.tackle && Number.isFinite(o.tackle.x) && Number.isFinite(o.tackle.z)) {
    tackle = { x: o.tackle.x, z: o.tackle.z, at: tackleTime(+o.tackle.at || 0) };
  }
  const path = clampPath(state, id, o.path, kick);
  return { path, kick, tackle, track: buildTrack(path) };
}

// ---------------------------------------------------------------- resolution

/** orders: array of compiled orders by player id. emit(event) may be null. */
export function createSim(state, orders, rand, emit = null) {
  const run = orders.map(newRun);
  for (let i = 0; i < run.length; i++) startRun(run[i], state.players[i]);
  const b = state.ball, o = b.ownerId;
  if (o != null) { // pick the ball up exactly where the last turn left it
    run[o].ox = b.x - state.players[o].x; run[o].oz = b.z - state.players[o].z; run[o].ease = 0;
  }
  return {
    state, run, rand, emit, t: 0, goal: null,
    nx: new Float64Array(6), nz: new Float64Array(6), px: new Float64Array(6), pz: new Float64Array(6), down: new Uint8Array(6),
  };
}

const setAction = (p, a) => { if (p.action !== a) { p.action = a; p.actionT = 0; } };
const hasKick = (r) => r.order.kick && !r.kicked;

function face(r, tx, tz, maxTurn, p) {
  const dot = clamp(r.fx * tx + r.fz * tz, -1, 1), cross = r.fx * tz - r.fz * tx;
  let ang = Math.atan2(cross, dot);
  if (dot < -0.9999) ang = Math.PI * (r.fz * p.x - r.fx * p.z < 0 ? -1 : 1); // about-turn via the middle of the pitch
  ang = clamp(ang, -maxTurn, maxTurn);
  const c = Math.cos(ang), s = Math.sin(ang), fx = r.fx * c - r.fz * s;
  r.fz = r.fx * s + r.fz * c; r.fx = fx;
}

/** One step of the turn. Sets sim.goal = {side, team} when the ball is in. */
export function stepSim(sim, dt) {
  const { state, run, nx, nz, px, pz, down } = sim, ps = state.players, b = state.ball;
  const t0 = sim.t, t = t0 + dt;

  // 1. everybody moves off the same snapshot
  for (let i = 0; i < 6; i++) down[i] = ps[i].downFor > EPS ? 1 : 0;
  for (let i = 0; i < 6; i++) {
    const p = ps[i], r = run[i];
    px[i] = nx[i] = p.x; pz[i] = nz[i] = p.z;
    p.actionT += dt;
    if (r.noTouch > 0) r.noTouch -= dt;
    if (r.safe > 0) r.safe -= dt;
    if (p.downFor > EPS) {
      p.downFor = Math.max(0, p.downFor - dt);
      r.v = 0;
      if (p.downFor <= EPS) { p.downFor = 0; setAction(p, 'idle'); }
      continue;
    }
    const has = b.ownerId === i, tk = r.order.tackle;
    if (tk && !r.tackled && !has && t0 >= tk.at - EPS) {
      r.tackled = true;
      r.lunge = lungeFrom(p.x, p.z, tk, r.fx, r.fz);
      r.fx = r.lunge.dx; r.fz = r.lunge.dz;
      setAction(p, 'tackle'); p.actionT = 0;
    }
    if (r.lunge) {
      nx[i] = p.x + r.lunge.dx * r.lunge.v * dt;
      nz[i] = p.z + r.lunge.dz * r.lunge.v * dt;
      r.lunge.t += dt;
      continue;
    }
    let vmax = has ? PLAYER.ballSpeed : PLAYER.runSpeed;
    if (has) {
      for (let j = 0; j < 6; j++) {
        const q = ps[j];
        if (q.team === p.team || down[j]) continue;
        const dx = q.x - p.x, dz = q.z - p.z;
        if (dx * dx + dz * dz < PLAYER.shieldRange * PLAYER.shieldRange) { vmax *= PLAYER.shieldSlow; break; }
      }
    }
    let dx = r.qx - p.x, dz = r.qz - p.z;
    if (dx * dx + dz * dz < 0.25) advance(r, vmax, t0, dt); else r.v = Math.min(r.v, vmax);
    dx = r.qx - p.x; dz = r.qz - p.z;
    const d = Math.sqrt(dx * dx + dz * dz), reach = (Math.max(r.v, vmax * 0.5) + PLAYER.catchUp) * dt;
    if (d <= reach) { nx[i] = r.qx; nz[i] = r.qz; } else { nx[i] = p.x + (dx / d) * reach; nz[i] = p.z + (dz / d) * reach; }
  }

  // 2. bodies push apart equally
  const min = PLAYER.radius * 2;
  for (let i = 0; i < 6; i++) ps[i].x = nx[i], ps[i].z = nz[i];
  for (let i = 0; i < 5; i++) {
    if (ps[i].downFor > 0) continue;
    for (let j = i + 1; j < 6; j++) {
      if (ps[j].downFor > 0) continue;
      const dx = ps[j].x - ps[i].x, dz = ps[j].z - ps[i].z, d2 = dx * dx + dz * dz;
      if (d2 >= min * min || d2 < 1e-12) continue;
      const d = Math.sqrt(d2), k = Math.min((min - d) * 0.5, PLAYER.maxPush * dt) / d;
      nx[i] -= dx * k; nz[i] -= dz * k; nx[j] += dx * k; nz[j] += dz * k;
    }
  }
  for (let i = 0; i < 6; i++) {
    const p = ps[i], r = run[i];
    p.x = clamp(nx[i], -MAX_X, MAX_X); p.z = clamp(nz[i], -MAX_Z, MAX_Z);
    p.vx = (p.x - px[i]) / dt; p.vz = (p.z - pz[i]) / dt;
    if (p.downFor > 0 || r.lunge) continue;
    const sp = Math.sqrt(p.vx * p.vx + p.vz * p.vz), k = r.order.kick;
    const swing = k && !r.kicked && b.ownerId === i && t >= Math.max(k.at, r.readyT) - KICK.windup - EPS;
    if (swing) { face(r, k.dx, k.dz, PLAYER.swingRate * dt, p); setAction(p, 'kick'); }
    else if (sp > 0.6) face(r, p.vx / sp, p.vz / sp, PLAYER.turnRate * dt, p);
    else if (b.ownerId !== i) {
      const dx = b.x - p.x, dz = b.z - p.z, d = Math.sqrt(dx * dx + dz * dz);
      if (d > 0.1) face(r, dx / d, dz / d, PLAYER.turnRate * 0.5 * dt, p);
    }
    if (p.action !== 'kick' || p.actionT > 0.32) setAction(p, sp > 0.4 ? 'run' : 'idle');
  }

  // 3. ball
  sim.t = t;
  if (b.ownerId != null) carry(sim, dt, t);
  else {
    const hit = stepBall(b, dt);
    if (hit === 1 && sim.emit) sim.emit({ type: 'bounce', x: b.x, z: b.z, speed: Math.hypot(b.vx, b.vz) });
    if (hit === 2) { score(sim); return; }
    contest(sim, t);
  }

  // 4. lunges that ran out
  for (let i = 0; i < 6; i++) {
    const r = run[i];
    if (!r.lunge || r.lunge.t < TACKLE.time - EPS) continue;
    endLunge(sim, i, false);
  }
  for (let i = 0; i < 6; i++) ps[i].heading = Math.atan2(run[i].fz, run[i].fx);
}

function endLunge(sim, i, won) {
  const p = sim.state.players[i], r = sim.run[i];
  r.lunge = null; r.v = 0;
  if (won) { // carries on with the rest of his path from here
    r.offX += p.x - r.qx; r.offZ += p.z - r.qz; r.qx = p.x; r.qz = p.z;
    setAction(p, 'run');
  } else {
    p.downFor = Math.max(0, T - sim.t) + TACKLE.downNext;
    p.vx = p.vz = 0;
    setAction(p, 'down');
  }
  if (sim.emit) sim.emit({ type: 'tackle', id: i, team: p.team, won, x: p.x, z: p.z });
}

function take(sim, i) {
  const { state, run } = sim, b = state.ball, p = state.players[i], r = run[i];
  b.ownerId = i; b.lastId = i; b.lastKind = 'control';
  r.readyT = sim.t + KICK.firstTime; r.ease = 0;
  r.ox = b.x - p.x; r.oz = b.z - p.z;
  b.vx = p.vx; b.vz = p.vz;
}

function carry(sim, dt, t) {
  const { state, run } = sim, b = state.ball, i = b.ownerId, p = state.players[i], r = run[i];
  // ball at his feet, eased in after a first touch
  let ox = r.fx * BALL.foot, oz = r.fz * BALL.foot;
  if (r.ease < 1) {
    r.ease = Math.min(1, r.ease + dt / KICK.firstTime);
    ox = r.ox + (ox - r.ox) * r.ease; oz = r.oz + (oz - r.oz) * r.ease;
  }
  const rad = BALL.radius;
  b.x = clamp(p.x + ox, rad - FIELD.halfX, FIELD.halfX - rad);
  b.z = clamp(p.z + oz, rad - FIELD.halfZ, FIELD.halfZ - rad);
  b.vx = p.vx; b.vz = p.vz;

  // robbed? the closest lunging opponent takes it
  if (r.safe <= 0) {
    let best = -1, bd = TACKLE.reach;
    for (let j = 0; j < 6; j++) {
      const q = state.players[j];
      if (!run[j].lunge || q.team === p.team) continue;
      const d = Math.hypot(b.x - q.x, b.z - q.z);
      if (d < bd) { bd = d; best = j; }
    }
    if (best >= 0) {
      take(sim, best);
      run[best].safe = TACKLE.safe;
      endLunge(sim, best, true);
      p.downFor = TACKLE.stumble; p.vx = p.vz = 0; r.v = 0; r.lunge = null;
      setAction(p, 'down');
      return;
    }
  }
  if (hasKick(r) && t >= Math.max(r.order.kick.at, r.readyT) - EPS) {
    const k = r.order.kick, o = kickOrigin(p.x, p.z, k.dx, k.dz), v = kickSpeed(k.power);
    r.kicked = true; r.noTouch = KICK.selfDelay;
    r.fx = k.dx; r.fz = k.dz;
    b.x = o.x; b.z = o.z; b.vx = k.dx * v; b.vz = k.dz * v;
    b.ownerId = null; b.lastId = i; b.lastKind = 'kick'; b.kickId = i;
    if (p.action !== 'kick') setAction(p, 'kick');
    if (sim.emit) sim.emit({ type: 'kick', id: i, team: p.team, x: b.x, z: b.z, dx: k.dx, dz: k.dz, power: k.power, firstTime: r.readyT > KICK.firstTime });
  }
}

function contest(sim, t) {
  const { state, run } = sim, b = state.ball, ps = state.players;
  const sp = Math.sqrt(b.vx * b.vx + b.vz * b.vz);
  const kicker = b.kickId == null ? -1 : ps[b.kickId].team;
  let best = -1, bm = 1, rival = -1, bestTrap = false;
  for (let i = 0; i < 6; i++) {
    const p = ps[i], r = run[i];
    const dx = b.x - p.x, dz = b.z - p.z, d2 = dx * dx + dz * dz;
    if (r.noTouch > 0 || d2 > 1) continue;
    let reach, trap;
    if (p.downFor > 0) { reach = TOUCH.downBody; trap = false; }
    else if (r.lunge) { reach = TACKLE.reach; trap = sp <= TACKLE.maxCatch; }
    else {
      let lim = p.team === kicker ? TOUCH.trapOwn : TOUCH.trapOther;
      if (hasKick(r) && t >= r.order.kick.at - EPS) lim += TOUCH.firstTimeBonus;
      trap = sp <= lim; reach = trap ? TOUCH.control : TOUCH.body;
    }
    if (!trap && b.vx * dx + b.vz * dz >= 0) continue; // already going away from him
    const m = Math.sqrt(d2) / reach;
    if (m >= 1) continue;
    if (best < 0 || m < bm - EPS) { best = i; bm = m; bestTrap = trap; rival = -1; }
    else if (Math.abs(m - bm) <= EPS && ps[best].team !== p.team) rival = i;
  }
  if (best < 0) return;
  if (rival >= 0) { clash(sim, best, rival); return; }
  const p = ps[best], r = run[best];
  if (bestTrap) {
    const wasLunge = !!r.lunge;
    take(sim, best);
    if (wasLunge) endLunge(sim, best, true);
    else if (sim.emit) sim.emit({ type: 'control', id: best, team: p.team, x: b.x, z: b.z, speed: sp });
    return;
  }
  const dx = b.x - p.x, dz = b.z - p.z, d = Math.sqrt(dx * dx + dz * dz) || 1;
  const ux = dx / d, uz = dz / d, vn = b.vx * ux + b.vz * uz;
  const on = TOUCH.deflectOn, back = vn * (on + TOUCH.deflectBack);
  b.vx = b.vx * on - back * ux + p.vx * 0.3;
  b.vz = b.vz * on - back * uz + p.vz * 0.3;
  b.lastId = best; b.lastKind = 'deflect';
  r.noTouch = 0.12;
  if (sim.emit) sim.emit({ type: 'deflect', id: best, team: p.team, x: b.x, z: b.z, speed: sp });
}

/** Dead heat between opponents: the ball squirts out sideways, nobody is favoured. */
function clash(sim, i, j) {
  const { state, run } = sim, b = state.ball, a = state.players[i], c = state.players[j];
  let dx = c.x - a.x, dz = c.z - a.z;
  const d = Math.hypot(dx, dz) || 1, side = sim.rand() < 0.5 ? -1 : 1;
  b.vx = (-dz / d) * 4.5 * side; b.vz = (dx / d) * 4.5 * side;
  b.lastKind = 'deflect'; b.kickId = null;
  run[i].noTouch = run[j].noTouch = 0.25;
  if (sim.emit) sim.emit({ type: 'deflect', id: i, rivalId: j, team: a.team, x: b.x, z: b.z, speed: 4.5, clash: true });
}

function score(sim) {
  const b = sim.state.ball, ps = sim.state.players, team = b.x > 0 ? 0 : 1;
  let scorerId = b.lastId, ownGoal = false;
  if (scorerId != null && ps[scorerId].team !== team) {
    // a defender's touch on a shot still belongs to the shooter
    if (b.lastKind === 'deflect' && b.kickId != null && ps[b.kickId].team === team) scorerId = b.kickId;
    else ownGoal = true;
  }
  sim.goal = { team, scorerId, ownGoal };
}
