// Ball motion: aiming, drift and the roll itself. The preview, the real kick and the AI share this code.
import { HALF_X, HALF_Z, MOUTH_HALF, NET_DEPTH, PLAYER, KEEPER, BALL, COLS, tileX, tileZ } from './config.js';

export const WALL_X = HALF_X - BALL.radius;
export const WALL_Z = HALF_Z - BALL.radius;

export const spreadAt = (dist, shot = false) => (BALL.spreadBase + (BALL.spreadLinear + BALL.spreadSquare * dist) * dist) * (shot ? BALL.shotSpread : 1);

/** Turn a target tile (or goal-mouth tile, c -1 / COLS) into a line, a length and a spread. */
export function aimKick(from, c, r) {
  const shot = c < 0 || c >= COLS;
  const tx = shot ? Math.sign(c) * WALL_X : tileX(c);
  const tz = shot ? Math.sign(tileZ(r)) * BALL.shotCorner : tileZ(r);
  let dx = tx - from.x, dz = tz - from.z;
  const gap = Math.hypot(dx, dz) || 1e-6;
  dx /= gap; dz /= gap;
  const range = shot ? BALL.shotRange : BALL.passRange;
  const dist = Math.min(gap, range);
  const reaches = gap <= range;
  return {
    shot, reaches, dist, dx, dz,
    x: from.x + dx * dist, z: from.z + dz * dist,
    radius: spreadAt(dist, shot),
    len: shot && reaches ? dist + BALL.shotOvershoot : dist,
    decel: shot ? BALL.shotDecel : BALL.passDecel,
  };
}

/** Two uniform numbers -> a drift inside the spread disc, a little denser toward the middle. */
export function driftFrom(u1, u2, radius) {
  const d = radius * Math.pow(u1, 0.6), a = u2 * Math.PI * 2;
  return { along: d * Math.cos(a), side: d * Math.sin(a) };
}

/** Evenly spread stand-ins for the random drift (unit radius). */
export function driftFan(n) {
  const out = [];
  for (let i = 0; i < n; i++) out.push(driftFrom((i + 0.5) / n, (i * 0.6180339887) % 1, 1));
  return out;
}

export const kickRoll = (from, aim, drift) => ({
  x: from.x, z: from.z, dx: aim.dx, dz: aim.dz, decel: aim.decel,
  len: aim.shot && aim.reaches ? aim.len : Math.max(0.3, aim.len + drift.along),
  bendAt: aim.shot && aim.reaches ? aim.dist : Math.max(0.3, aim.len + drift.along),
  side: drift.side,
});

function touches(p, x, z) {
  const dx = Math.abs(x - tileX(p.c)), dz = Math.abs(z - tileZ(p.r));
  return p.keeper ? dx <= KEEPER.box && dz <= KEEPER.box : dx * dx + dz * dz <= PLAYER.body * PLAYER.body;
}

/**
 * Roll the ball until it stops, is stopped, or goes in.
 * stoppers: players who take the ball on contact. record: also return a timed path.
 * -> {x, z, stoppedBy, goalSide: 0|-1|1, bounces, path}
 */
export function roll(k, stoppers, record = false, dt = BALL.dt) {
  let { x, z, dx, dz } = k;
  let px = -dz, pz = dx;                                   // sideways axis, reflected along with the heading
  let v = Math.sqrt(2 * k.decel * k.len), s = 0, off = 0, t = 0, bounces = 0, tick = 0;
  let stoppedBy = null, goalSide = 0;
  const path = record ? [{ x, z, t: 0 }] : null;
  const endSlope = (k.side * BALL.curve) / k.bendAt;

  for (let moving = true; moving && stoppedBy === null && !goalSide;) {
    let ds, step = dt;
    if (v <= k.decel * dt) { step = v / k.decel; ds = (v * step) / 2; v = 0; moving = false; }
    else { ds = v * dt - (k.decel * dt * dt) / 2; v -= k.decel * dt; }
    s += ds; t += step;
    const nextOff = s < k.bendAt ? k.side * Math.pow(s / k.bendAt, BALL.curve) : k.side + (s - k.bendAt) * endSlope;
    const dOff = nextOff - off; off = nextOff;
    const wasX = x;
    x += dx * ds + px * dOff;
    z += dz * ds + pz * dOff;

    let hit = false;
    if (Math.abs(x) > WALL_X) {
      const side = Math.sign(x);
      if (Math.abs(wasX) <= WALL_X && Math.abs(z) >= MOUTH_HALF) {
        x = side * 2 * WALL_X - x; dx = -dx; px = -px; hit = true;
      } else if (Math.abs(z) >= MOUTH_HALF) {              // already between the posts: glance off the inside
        z = Math.sign(z) * (2 * MOUTH_HALF - 1e-4) - z; dz = -dz; pz = -pz; hit = true;
      }
      if (Math.abs(x) > HALF_X) goalSide = side;
    }
    if (Math.abs(z) > WALL_Z) { z = Math.sign(z) * 2 * WALL_Z - z; dz = -dz; pz = -pz; hit = true; }
    if (hit) { bounces++; v *= BALL.bounce; }

    if (!goalSide) for (const p of stoppers) if (touches(p, x, z)) { stoppedBy = p.id; break; }
    if (record && (++tick % 3 === 0 || hit || !moving || stoppedBy !== null || goalSide)) path.push({ x, z, t });
  }

  if (goalSide && record) {                                // run on into the net
    const vx = Math.max(3, Math.abs(dx * v)), depth = NET_DEPTH - BALL.radius, T = (2 * depth) / vx, x0 = x, z0 = z;
    const drift = Math.max(-1, Math.min(1, (dz * v * T) / 2));
    for (let i = 1; i <= 8; i++) {
      const u = i / 8, e = 1 - (1 - u) * (1 - u);
      const lim = MOUTH_HALF - BALL.radius;
      path.push({ x: x0 + goalSide * depth * e, z: z0 + (Math.max(-lim, Math.min(lim, z0 + drift)) - z0) * e, t: t + T * u });
    }
  }
  return { x, z, stoppedBy, goalSide, bounces, path };
}
