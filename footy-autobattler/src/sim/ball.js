// Ball flight, bounce and roll, plus the maths to aim it. No match rules in here.
import { PITCH } from './config.js';

export const BALL = {
  r: 0.2, gravity: 11, roll: 2.6, rollDrag: 0.22, airDrag: 0.06,
  bounce: 0.52, bounceGrip: 0.82, wall: 0.62, highWall: 0.3,
  curl: 0.021, spinDecay: 0.35, // sideways accel = spin * speed * curl
};

export function createBall() {
  return { x: 0, y: BALL.r, z: 0, vx: 0, vy: 0, vz: 0, spin: 0, ownerId: null };
}

// Advances a free ball. Returns null or { type:'goal', side } / { type:'post' } / { type:'wall', end }.
export function stepBall(b, dt) {
  const { halfL, halfW, goalHalf, goalH } = PITCH;
  const grounded = b.y <= BALL.r + 0.02 && Math.abs(b.vy) < 0.6;
  const speed = Math.hypot(b.vx, b.vz);

  if (speed > 0.01) {
    const side = b.spin * BALL.curl * speed * dt;
    const nx = -b.vz / speed, nz = b.vx / speed;
    b.vx += nx * side; b.vz += nz * side;
    const loss = grounded ? BALL.roll + BALL.rollDrag * speed : BALL.airDrag * speed;
    const k = Math.max(0, 1 - (loss * dt) / speed);
    b.vx *= k; b.vz *= k;
  }
  b.spin *= Math.exp(-BALL.spinDecay * dt * (grounded ? 3 : 1));

  if (grounded) { b.y = BALL.r; b.vy = 0; } else b.vy -= BALL.gravity * dt;
  b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
  if (b.y < BALL.r) {
    b.y = BALL.r;
    if (b.vy < 0) {
      const hard = b.vy < -1.1;
      b.vy = hard ? -b.vy * BALL.bounce : 0;
      if (hard) { b.vx *= BALL.bounceGrip; b.vz *= BALL.bounceGrip; }
    }
  }

  const damp = b.y > 1.1 ? BALL.highWall : BALL.wall;
  let hit = null;
  if (Math.abs(b.z) > halfW - BALL.r) {
    b.z = Math.sign(b.z) * (halfW - BALL.r);
    b.vz *= -damp; b.spin *= 0.3;
    hit = { type: 'wall', end: false };
  }
  if (Math.abs(b.x) > halfL - BALL.r && b.x * b.vx > 0) {
    if (b.y > goalH) b.vy = Math.min(b.vy, 1.5); // skied shots drop off the netting instead of leaving the picture
    const side = Math.sign(b.x);
    const inFrame = Math.abs(b.z) < goalHalf && b.y < goalH;
    const nearPost = Math.abs(Math.abs(b.z) - goalHalf) < BALL.r * 0.5 && b.y < goalH + 0.1;
    const nearBar = Math.abs(b.y - goalH) < BALL.r * 0.5 && Math.abs(b.z) < goalHalf;
    if (nearPost || nearBar) {
      b.x = side * (halfL - BALL.r);
      b.vx *= -0.55;
      if (nearPost) b.vz += Math.sign(b.z) * (Math.abs(b.z) > goalHalf ? 2 : -2);
      if (nearBar) b.vy = b.y > goalH ? 2 : -1.5;
      return { type: 'post' };
    }
    if (inFrame) { if (Math.abs(b.x) > halfL) return { type: 'goal', side }; } else {
      b.x = side * (halfL - BALL.r);
      b.vx *= -damp; b.spin *= 0.3;
      hit = { type: 'wall', end: true };
    }
  }
  return hit;
}

// After a goal: settle into the net without leaving it.
export function stepBallInNet(b, dt, side) {
  const { halfL, goalHalf, goalDepth, goalH } = PITCH;
  b.vy -= BALL.gravity * dt;
  b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
  const back = halfL + goalDepth - BALL.r;
  if (b.x * side > back) { b.x = side * back; b.vx *= -0.12; b.vz *= 0.4; }
  if (b.x * side < halfL + BALL.r) { b.x = side * (halfL + BALL.r); b.vx = 0; }
  if (Math.abs(b.z) > goalHalf - BALL.r) { b.z = Math.sign(b.z) * (goalHalf - BALL.r); b.vz *= -0.15; }
  if (b.y > goalH - BALL.r) { b.y = goalH - BALL.r; b.vy = Math.min(0, b.vy); }
  if (b.y < BALL.r) { b.y = BALL.r; b.vy = b.vy < -1 ? -b.vy * 0.35 : 0; }
  const k = Math.exp(-1.8 * dt);
  b.vx *= k; b.vz *= k; b.spin *= k;
}

// Where a free ball will be: [{t,x,y,z,v}] every `every` seconds.
export function predictBall(ball, seconds = 2.6, every = 0.1) {
  const b = { ...ball };
  const out = [{ t: 0, x: b.x, y: b.y, z: b.z, v: Math.hypot(b.vx, b.vz) }];
  const sub = every / 4;
  for (let t = every; t <= seconds + 1e-6; t += every) {
    for (let i = 0; i < 4; i++) {
      if (stepBall(b, sub)?.type === 'goal') return out.concat({ t, x: b.x, y: b.y, z: b.z, v: 0, goal: true });
    }
    out.push({ t, x: b.x, y: b.y, z: b.z, v: Math.hypot(b.vx, b.vz) });
  }
  return out;
}

// --- aiming helpers (used by brains and by the kick itself) ---

// Launch speed for a rolling ball to cover `dist` and still move at `arrive`.
export function rollPower(dist, arrive) {
  let v = arrive;
  const step = dist / 8;
  for (let i = 0; i < 8; i++) v = Math.sqrt(v * v + 2 * (BALL.roll + BALL.rollDrag * v) * step);
  return v;
}
// Seconds for a rolling ball launched at `v0` to cover `dist` (Infinity when it stops short).
export function rollTime(dist, v0) {
  let t = 0, v = v0;
  const step = dist / 8;
  for (let i = 0; i < 8; i++) {
    const next = v * v - 2 * (BALL.roll + BALL.rollDrag * v) * step;
    if (next <= 0.04) return Infinity;
    const vn = Math.sqrt(next);
    t += (2 * step) / (v + vn);
    v = vn;
  }
  return t;
}
export const loftTime = (apex) => 2 * Math.sqrt((2 * apex) / BALL.gravity);

// Initial velocity for a kick intent { tx,ty,tz,power,curl,loft }.
export function launch(from, kick) {
  const dx = kick.tx - from.x, dz = kick.tz - from.z;
  const dist = Math.max(0.5, Math.hypot(dx, dz));
  let angle = Math.atan2(dz, dx), flat = kick.power, vy = 0, time;
  if (kick.loft) {
    vy = Math.sqrt(2 * BALL.gravity * kick.loft);
    time = loftTime(kick.loft);
    flat = (dist / time) * (1 + BALL.airDrag * time * 0.5);
  } else if ((kick.ty ?? 0) > 0.3) {
    time = (dist / flat) * (1 + (BALL.airDrag * dist) / flat / 2);
    vy = (kick.ty - from.y + 0.5 * BALL.gravity * time * time) / time;
  } else time = Math.min(3, rollTime(dist, flat));
  const spin = kick.curl ?? 0;
  if (spin) {
    const bend = 0.5 * spin * BALL.curl * flat * time * time;
    angle -= Math.atan2(bend, dist);
  }
  return { vx: Math.cos(angle) * flat, vy, vz: Math.sin(angle) * flat, spin };
}
