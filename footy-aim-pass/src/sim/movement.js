import { DT, GOAL, KEEPER, MOVE, PITCH, TOUCH, TURN } from './config.js';

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
export const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));
export const attackDir = (team) => (team === 0 ? 1 : -1);

/**
 * One tick of weighty running toward (tx,tz).
 * arriveT: get there at that moment without braking (meeting a ball).
 * accel/maxV override the outfield defaults; face = point to look at when slow.
 */
export function steer(p, tx, tz, dt, { maxV = MOVE.maxV, accel = MOVE.accel, arriveT = null, face = null } = {}) {
  const dx = tx - p.x, dz = tz - p.z, d = Math.hypot(dx, dz);
  const s = Math.hypot(p.vx, p.vz);
  let want = 0;
  if (d > 0.08) {
    want = arriveT === null ? Math.min(maxV, Math.sqrt(2 * MOVE.brake * 0.7 * d)) : Math.min(maxV, (d / Math.max(arriveT, 0.04)) * 1.08);
    // Sharp changes of direction cost pace: he has to plant and go.
    if (s > 1) want *= Math.max(0.2, 0.55 + 0.45 * ((p.vx * dx + p.vz * dz) / (s * d)));
  }
  const k = d > 1e-6 ? want / d : 0;
  let ax = dx * k - p.vx, az = dz * k - p.vz;
  if (s > 0.35) {
    const ux = p.vx / s, uz = p.vz / s, f = Math.min(1, s / MOVE.maxV);
    const along = ax * ux + az * uz;
    const lx = ax - along * ux, lz = az - along * uz, lat = Math.hypot(lx, lz);
    const grip = (MOVE.latSlow + (MOVE.latFast - MOVE.latSlow) * f) * (accel / MOVE.accel) * dt;
    const al = clamp(along, -MOVE.brake * dt, accel * (1 - 0.5 * f) * dt);
    const lk = lat > grip ? grip / lat : 1;
    ax = ux * al + lx * lk;
    az = uz * al + lz * lk;
  } else {
    const m = Math.hypot(ax, az), lim = accel * dt;
    if (m > lim) { ax *= lim / m; az *= lim / m; }
  }
  p.vx += ax;
  p.vz += az;
  p.x = clamp(p.x + p.vx * dt, -PITCH.hx - 1, PITCH.hx + 1);
  p.z = clamp(p.z + p.vz * dt, -PITCH.hz - 0.8, PITCH.hz + 0.8);

  const speed = Math.hypot(p.vx, p.vz);
  let look = null;
  if (speed > 0.7) look = Math.atan2(p.vz, p.vx);
  else if (face) look = Math.atan2(face.z - p.z, face.x - p.x);
  if (look !== null) {
    const turn = MOVE.turnRate * dt;
    p.heading = wrapAngle(p.heading + clamp(wrapAngle(look - p.heading), -turn, turn));
  }
  return d;
}

/** Quick estimate of how long he needs to get within `reach` of a point, momentum included. */
export function timeTo(p, x, z, reach = 0, maxV = MOVE.maxV, accel = MOVE.accel) {
  const dx = x - p.x, dz = z - p.z, full = Math.hypot(dx, dz);
  let d = full - reach;
  if (d <= 0) return 0;
  const ux = dx / full, uz = dz / full;
  let v = p.vx * ux + p.vz * uz;
  let t = (Math.abs(p.vx * uz - p.vz * ux) / 11) * 0.5;
  if (v < 0) {
    t += -v / MOVE.brake;
    d += (v * v) / (2 * MOVE.brake);
    v = 0;
  }
  const a = accel * 0.74;
  v = Math.min(v, maxV);
  const dAcc = (maxV * maxV - v * v) / (2 * a);
  if (d < dAcc) return t + (Math.sqrt(v * v + 2 * a * d) - v) / a;
  return t + (maxV - v) / a + (d - dAcc) / maxV;
}

/** Where a keeper stands when nobody has told him otherwise. */
export function keeperSpot(team, ball) {
  const gx = -attackDir(team) * PITCH.hx;
  const dx = ball.x - gx, dz = ball.z, d = Math.hypot(dx, dz) || 1;
  const out = clamp(d * 0.13, KEEPER.outMin, KEEPER.outMax);
  return { x: gx + (dx / d) * out, z: clamp((dz / d) * out, -GOAL.hw + 0.5, GOAL.hw - 0.5) };
}

/**
 * Where a player will be after the standard 1.5s if he follows `target`.
 * target null = his standing order. opts.withBall caps him at dribbling pace
 * (default: he has the ball). Returns {x,z,points:[{x,z,t}],arriveT}.
 */
export function predictRun(state, playerId, target, opts = {}) {
  const src = state.players.find((q) => q.id === playerId);
  const p = { ...src };
  const withBall = opts.withBall ?? state.ball.ownerId === playerId;
  const maxV = src.keeper ? MOVE.keeperV : withBall ? MOVE.dribbleV : MOVE.maxV;
  const goal = target || src.run || (src.keeper ? keeperSpot(src.team, state.ball) : null);
  const points = [{ x: p.x, z: p.z, t: 0 }];
  let arriveT = null;
  const steps = Math.round((opts.seconds ?? TURN.min) / DT);
  for (let i = 1; i <= steps; i++) {
    const d = goal ? steer(p, goal.x, goal.z, DT, { maxV }) : coast(p, DT);
    if (goal && arriveT === null && d < 0.35) arriveT = i * DT;
    if (i % 6 === 0 || i === steps) points.push({ x: p.x, z: p.z, t: i * DT });
  }
  return { x: p.x, z: p.z, points, arriveT };
}

/**
 * Which team-mate a kick is heading for, opponents ignored: the preview's best guess.
 * points from predictKick, runs = this turn's orders. Returns {id,num,x,z,hot} or null; hot = too fast to kill.
 */
export function predictReceiver(state, points, runs = {}) {
  const kicker = state.players.find((q) => q.id === state.ball.ownerId);
  if (!kicker) return null;
  let best = null;
  for (const p of state.players) {
    if (p.team !== kicker.team || p === kicker) continue;
    const r = runs[p.id] || p.run || p, dx = r.x - p.x, dz = r.z - p.z, len2 = dx * dx + dz * dz;
    for (const q of points) {
      if (q.t < 0.1 || q.y > TOUCH.height - 0.15 || Math.abs(q.x) > PITCH.hx || Math.abs(q.z) > PITCH.hz) continue;
      const k = len2 > 0 ? clamp(((q.x - p.x) * dx + (q.z - p.z) * dz) / len2, 0, 1) : 0;
      const off = Math.hypot(q.x - p.x - dx * k, q.z - p.z - dz * k);
      const hot = q.v > TOUCH.clean;
      if (off > (hot ? TOUCH.body : TOUCH.mateAssist - 0.4)) continue;
      if (timeTo(p, q.x, q.z, hot ? 0.3 : TOUCH.stretch, p.keeper ? MOVE.keeperV : MOVE.maxV) > q.t) continue;
      const cost = q.t * 0.8 + off * 0.3 + (hot ? 1 : 0);
      if (!best || cost < best.cost) best = { id: p.id, num: p.num, x: q.x, z: q.z, hot, cost };
    }
  }
  return best;
}

/** No orders: ease to a stop over a couple of strides. */
export function coast(p, dt, face = null) {
  const s = Math.hypot(p.vx, p.vz);
  return steer(p, p.x + p.vx * s * 0.04, p.z + p.vz * s * 0.04, dt, { face });
}
