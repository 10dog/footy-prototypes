import { BALL, DT, GOAL, KICK, PITCH, TURN } from './config.js';

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

export function createBall(x = 0, z = 0) {
  return { x, y: BALL.r, z, vx: 0, vy: 0, vz: 0, spin: 0, chip: 0, inNet: false, ownerId: null };
}

/** Speed and launch angle for a kick: loft trades pace for height. */
export function kickLaunch({ power = 0, loft = 0 }) {
  const p = clamp(power, 0, 1), l = clamp(loft, 0, 1);
  const top = KICK.maxSpeed + (KICK.chipMaxSpeed - KICK.maxSpeed) * Math.pow(l, 0.75);
  return { speed: KICK.minSpeed + (top - KICK.minSpeed) * p, elevation: KICK.maxAngle * Math.pow(l, KICK.loftCurve) };
}

export function applyKick(ball, kick) {
  const { speed, elevation } = kickLaunch(kick);
  const flat = speed * Math.cos(elevation);
  ball.vx = Math.cos(kick.angle) * flat;
  ball.vz = Math.sin(kick.angle) * flat;
  ball.vy = speed * Math.sin(elevation);
  ball.y = BALL.r;
  ball.spin = clamp(kick.spin || 0, -1, 1);
  ball.chip = clamp(kick.loft || 0, 0, 1);
  ball.inNet = false;
  ball.ownerId = null;
  return ball;
}

/**
 * Advance a free ball. Returns 'bounce', 'post' or null.
 * `open` skips the goal frames (used for direction-free lookup tables).
 */
export function stepBall(b, dt, open = false) {
  let hit = null;
  const grounded = b.y <= BALL.r + 1e-4 && Math.abs(b.vy) < 1e-6;
  let flat = Math.hypot(b.vx, b.vz);

  if (flat > 1e-4) {
    // Magnus: bend the heading, never add speed.
    const bend = b.spin * BALL.swerve * (grounded ? BALL.groundSwerve : 1) * dt;
    if (bend) {
      const c = Math.cos(bend), s = Math.sin(bend);
      const vx = b.vx * c - b.vz * s;
      b.vz = b.vx * s + b.vz * c;
      b.vx = vx;
    }
  }
  b.spin *= Math.exp(-BALL.spinDecay * dt);

  if (grounded) {
    const next = Math.max(0, flat - (BALL.rollFriction + BALL.rollDrag * flat) * dt);
    const k = flat > 1e-6 ? next / flat : 0;
    b.vx *= k;
    b.vz *= k;
  } else {
    const drag = Math.max(0, 1 - BALL.airDrag * Math.hypot(flat, b.vy) * dt);
    b.vx *= drag;
    b.vz *= drag;
    b.vy = b.vy * drag - BALL.g * dt;
  }

  const px = b.x;
  b.x += b.vx * dt;
  b.y += b.vy * dt;
  b.z += b.vz * dt;

  if (b.y < BALL.r) {
    b.y = BALL.r;
    if (b.vy < -BALL.settleVy) {
      hit = 'bounce';
      b.vy *= -BALL.bounce;
      const keep = BALL.bounceKeep + (BALL.chipKeep - BALL.bounceKeep) * b.chip;
      b.vx *= keep;
      b.vz *= keep;
      b.chip *= 0.4;
    } else b.vy = 0;
  }
  if (!open && Math.abs(b.x) > PITCH.hx - 1) hit = goalFrame(b, px) || hit;
  return hit;
}

function goalFrame(b, px) {
  const side = Math.sign(b.x);
  const line = PITCH.hx;
  if (b.inNet) {
    const back = line + GOAL.depth - BALL.r;
    if (Math.abs(b.x) > back) { b.x = side * back; b.vx *= -0.12; b.vz *= 0.5; }
    const w = GOAL.hw - BALL.r;
    if (Math.abs(b.z) > w) { b.z = Math.sign(b.z) * w; b.vz *= -0.15; b.vx *= 0.6; }
    if (b.y > GOAL.h - BALL.r) { b.y = GOAL.h - BALL.r; b.vy = Math.min(0, b.vy); }
    return null;
  }
  let hit = null;
  const rr = BALL.r + GOAL.post;
  if (b.y < GOAL.h + rr) {
    for (const pz of [-GOAL.hw, GOAL.hw]) {
      const dx = b.x - side * line, dz = b.z - pz, d = Math.hypot(dx, dz);
      if (d < rr && d > 1e-6) hit = reflect(b, dx / d, 0, dz / d, rr - d) || hit;
    }
  }
  if (Math.abs(b.z) < GOAL.hw) {
    const dx = b.x - side * line, dy = b.y - GOAL.h, d = Math.hypot(dx, dy);
    if (d < rr && d > 1e-6) hit = reflect(b, dx / d, dy / d, 0, rr - d) || hit;
  }
  // Whole ball over the line, between the posts and under the bar.
  const over = line + BALL.r;
  if (Math.abs(b.x) > over && Math.abs(px) <= over + 0.3 && Math.abs(b.z) < GOAL.hw && b.y < GOAL.h) b.inNet = true;
  return hit;
}

function reflect(b, nx, ny, nz, depth) {
  b.x += nx * depth;
  b.y += ny * depth;
  b.z += nz * depth;
  const vn = b.vx * nx + b.vy * ny + b.vz * nz;
  if (vn >= 0) return null;
  const j = -(1 + BALL.frameBounce) * vn;
  b.vx += nx * j;
  b.vy += ny * j;
  b.vz += nz * j;
  b.spin *= 0.3;
  return 'post';
}

/** 'goal' | 'out' | null for a ball that has just moved. */
export function ballStatus(b) {
  if (b.inNet) return 'goal';
  if (Math.abs(b.x) > PITCH.hx + BALL.r || Math.abs(b.z) > PITCH.hz + BALL.r) return 'out';
  return null;
}

/** Roll a copy of the ball forward untouched. Points include speed `v`. */
export function traceBall(from, { seconds = TURN.max, every = 2, tail = 0 } = {}) {
  const b = { ...from };
  const points = [{ x: b.x, y: b.y, z: b.z, t: 0, v: Math.hypot(b.vx, b.vz) }];
  const steps = Math.round(seconds / DT);
  let landing = null, result = null, post = false, bounces = 0, left = Infinity, flown = from.y > BALL.r + 0.05;
  for (let i = 1; i <= steps; i++) {
    const hit = stepBall(b, DT);
    const t = i * DT;
    if (hit === 'post') post = true;
    if (hit === 'bounce') bounces++;
    if (b.y > BALL.r + 0.05) flown = true;
    if (!landing && flown && b.y <= BALL.r + 1e-4) landing = { x: b.x, z: b.z, t };
    const v = Math.hypot(b.vx, b.vz);
    if (!result && (result = ballStatus(b))) left = result === 'goal' ? Math.max(tail, 14) : tail;
    const done = left-- <= 0 || i === steps || (v < 0.02 && b.y <= BALL.r + 1e-4);
    if (i % every === 0 || done || hit) points.push({ x: b.x, y: b.y, z: b.z, t, v });
    if (done) break;
  }
  const last = points[points.length - 1];
  return { points, landing, end: { x: last.x, z: last.z }, result, post, bounces };
}

/**
 * Preview of a kick from where the ball sits now, on the real integrator.
 * Pass kick = null for the path of a ball that is already moving.
 * Extra fields: result 'goal'|'out'|null (if nobody touches it), post, bounces.
 */
export function predictKick(state, kick) {
  const b = { ...state.ball };
  if (kick) applyKick(b, kick);
  return traceBall(b);
}
