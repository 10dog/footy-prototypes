// What one side's own orders lead to if nobody interferes: where each man is at any time,
// and how the ball travels through a chain of passes. Knows nothing of the other plan.
import { positionAt, predictBall, predictLoose, kickTime, tackleTime, weighPass } from '../core/match.js';
import { BALL, TOUCH } from '../core/config.js';
import { TURN, PLAN, clamp } from '../render/viewConfig.js';

const STEPS = 60, DT = TURN / STEPS;

export function sampleRun(state, id, order) {
  const out = [];
  for (let i = 0; i <= STEPS; i++) out.push(positionAt(state, id, order.path, i * DT, order));
  let end = STEPS;
  if (!order.tackle) while (end > 0 && Math.hypot(out[end].x - out[end - 1].x, out[end].z - out[end - 1].z) < 0.004) end--;
  else end = Math.round((tackleTime(order.tackle.at) + PLAN.tackleTime) / DT);
  out.runEnd = Math.min(TURN, end * DT);
  return out;
}

export function sampleAt(samples, t) {
  const f = clamp(t / DT, 0, STEPS), i = Math.min(STEPS - 1, Math.floor(f)), k = f - i;
  const a = samples[i], b = samples[i + 1];
  return { x: a.x + (b.x - a.x) * k, z: a.z + (b.z - a.z) * k };
}

/**
 * The kick that finds a team-mate who runs along `samples`: the soonest one he can trap,
 * or (atEnd) the soonest once he has finished his run.
 */
export function passTo(from, at, samples, atEnd) {
  const first = kickTime(at);
  for (let t = Math.max(first + 0.1, atEnd ? samples.runEnd : 0); t < TURN + 0.9; t += 0.02) {
    const m = sampleAt(samples, t), dx = m.x - from.x, dz = m.z - from.z, d = Math.hypot(dx, dz);
    if (d < 0.9) continue;
    const w = weighPass(d - BALL.foot, t - first);
    if (atEnd && w.power < 0) break; // he is there too soon even for a gentle roll: meet him on the way
    if (w.power >= 0 && w.power <= 1 && w.arrive > 1 && w.arrive < TOUCH.trapOwn - 0.8) return { dx: dx / d, dz: dz / d, power: w.power };
  }
  return atEnd ? passTo(from, at, samples, false) : null;
}

const speedAt = (pts, i) => {
  const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, Math.max(1, i))], dt = b.t - a.t;
  return dt > 0 ? Math.hypot(b.x - a.x, b.z - a.z) / dt : 0;
};

/**
 * -> { kicks: {id:{from,t,pts,linked}}, receives: {id:{x,z,t,hard}}, ball(t) }
 */
export function forecast(state, ids, orders, samples) {
  const kicks = {}, receives = {}, legs = [];
  const release = (id, t) => {
    const from = sampleAt(samples[id], t), k = orders[id].kick;
    return { from, t, pts: predictBall(state, from, { ...k, at: t }, TURN + 0.9) };
  };
  let owner = state.ball.ownerId, t = 0, flight = null, kicker = null;
  if (owner == null) flight = predictLoose(state, TURN);
  else if (!ids.includes(owner)) owner = null;
  for (let hop = 0; hop < 6; hop++) {
    if (owner != null) {
      const k = orders[owner].kick;
      if (!k || kicks[owner]) { legs.push({ t, id: owner }); break; }
      const tk = Math.max(kickTime(k.at), t + (hop ? 0.07 : 0));
      if (tk > 1.46) { legs.push({ t, id: owner }); break; }
      legs.push({ t, id: owner });
      const r = release(owner, tk);
      kicks[owner] = { ...r, linked: true };
      flight = r.pts; kicker = owner; t = tk; owner = null;
    }
    if (!flight) break;
    legs.push({ t, pts: flight });
    let got = null;
    for (let i = 1; i < flight.length && !got; i++) {
      const p = flight[i];
      if (p.t > TURN) break;
      for (const id of ids) {
        if (id === kicker && p.t < t + 0.25) continue;
        const o = orders[id];
        if (o.tackle && p.t > tackleTime(o.tackle.at) + PLAN.tackleTime) continue;
        const me = sampleAt(samples[id], p.t);
        if (Math.hypot(me.x - p.x, me.z - p.z) < PLAN.receiveRadius) { got = { id, i, p }; break; }
      }
    }
    if (!got) break;
    const sp = speedAt(flight, got.i), o = orders[got.id];
    const limit = (kicker == null ? TOUCH.trapOther : TOUCH.trapOwn) + (o.kick && got.p.t >= o.kick.at ? TOUCH.firstTimeBonus : 0);
    receives[got.id] = { x: got.p.x, z: got.p.z, t: got.p.t, hard: sp > limit };
    if (sp > limit) break;
    if (kicker != null) kicks[kicker].pts = flight.slice(0, got.i + 1);
    legs[legs.length - 1].until = got.p.t;
    t = got.p.t; owner = got.id; flight = null;
  }
  // a man told to kick who is not forecast to get the ball: show it from where he would stand
  for (const id of ids) if (orders[id].kick && !kicks[id]) kicks[id] = { ...release(id, kickTime(orders[id].kick.at)), linked: false };

  const ball = (time) => {
    let leg = null;
    for (const l of legs) if (l.t <= time + 1e-6) leg = l;
    if (!leg) return null;
    if (!leg.pts) { const p = sampleAt(samples[leg.id], time), q = sampleAt(samples[leg.id], Math.max(0, time - 0.05)); const dx = p.x - q.x, dz = p.z - q.z, l = Math.hypot(dx, dz); return l > 0.02 ? { x: p.x + (dx / l) * 0.42, z: p.z + (dz / l) * 0.42 } : { x: p.x + (state.players[leg.id].team ? -0.42 : 0.42), z: p.z }; }
    let i = 1;
    while (i < leg.pts.length - 1 && leg.pts[i].t < time) i++;
    const a = leg.pts[i - 1], b = leg.pts[i], k = clamp((time - a.t) / (b.t - a.t || 1), 0, 1);
    return { x: a.x + (b.x - a.x) * k, z: a.z + (b.z - a.z) * k };
  };
  return { kicks, receives, ball };
}
