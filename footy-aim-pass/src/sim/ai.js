import { DT, GOAL, KEEPER, LEVELS, MOVE, PITCH, TOUCH } from './config.js';
import { applyKick, createBall, predictKick, stepBall } from './ball.js';
import { attackDir, timeTo } from './movement.js';

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const lapse = (sharp) => 0.75 * (1 - sharp) ** 2;
const sigmoid = (v) => 1 / (1 + Math.exp(-v));

// ------------------------------------------------ kick tables (any direction)
const LOFTS = [0, 0.32, 0.5, 0.68, 0.85];
const SPINS = [-0.8, 0, 0.8];
const POWERS = 21, SAMPLE = 4, MAXT = 2.5;
let tables = null;

/** Built once; call while loading so the first turn doesn't hitch. */
export function kickTables() {
  if (tables) return tables;
  tables = LOFTS.map((loft) => SPINS.map((spin) => Array.from({ length: POWERS }, (_, i) => {
    const b = applyKick(createBall(), { angle: 0, power: i / (POWERS - 1), loft, spin });
    const pts = [];
    let land = null;
    for (let n = 0; n * DT < MAXT; n++) {
      if (n % SAMPLE === 0) pts.push({ x: b.x, y: b.y, z: b.z, t: n * DT, v: Math.hypot(b.vx, b.vz) });
      const hit = stepBall(b, DT, true);
      if (hit === 'bounce' && !land) land = { d: Math.hypot(b.x, b.z), i: Math.floor(n / SAMPLE) };
    }
    return { pts, land };
  })));
  return tables;
}

/** Power whose ball is `d` away at time t (deck) or lands there (loft). */
function solveKick(row, d, t) {
  let prev = null;
  for (let i = 0; i < row.length; i++) {
    const { pts, land } = row[i];
    let at, idx;
    if (t === null) {
      if (!land) continue;
      at = land.d; idx = land.i;
    } else {
      idx = Math.min(pts.length - 1, Math.round(t / (SAMPLE * DT)));
      at = Math.hypot(pts[idx].x, pts[idx].z);
    }
    if (at >= d) {
      if (!prev) return null; // even the softest kick is too much
      const k = (d - prev.at) / (at - prev.at);
      const use = k > 0.5 ? { i, idx } : prev;
      const p = row[use.i].pts[use.idx];
      return { power: (prev.i + k) / (row.length - 1), pts: row[use.i].pts, idx: use.idx, bend: Math.atan2(p.z, p.x), scale: d / Math.hypot(p.x, p.z) };
    }
    prev = { i, idx, at };
  }
  return null;
}

// ----------------------------------------------------------------- valuation
/** Rough chance of scoring soon from here, for a team attacking `s`. */
function threat(x, z, s) {
  const dx = PITCH.hx - s * x, d = Math.hypot(dx, z * 0.9);
  const wide = Math.max(0, Math.abs(z) - 3) / Math.max(2, dx);
  return 0.05 + 0.5 * Math.exp(-((d / 13) ** 2)) * (1 / (1 + wide * 0.6)) + 0.0035 * (s * x + PITCH.hx);
}

/** Smallest head start (s) any opponent has on the ball along a path; negative = cut out. */
function safety(ox, oz, angle, pts, upto, opponents, scale = 1) {
  const c = Math.cos(angle) * scale, s = Math.sin(angle) * scale;
  let worst = 1.5;
  for (let i = 2; i <= upto; i += 2) {
    const q = pts[i];
    if (!q) break;
    if (q.y > TOUCH.height && q.y > 2.4) continue;
    const x = ox + q.x * c - q.z * s, z = oz + q.x * s + q.z * c;
    for (const p of opponents) {
      const handles = p.keeper && Math.abs(x - p.homeX) < GOAL.boxX && Math.abs(z) < GOAL.boxZ;
      if (q.y > (handles ? 2.4 : TOUCH.height + 0.1)) continue;
      const reach = handles ? 0.8 : q.v > TOUCH.clean ? TOUCH.body : 0.65;
      const need = TOUCH.oppDelay + timeTo(p, x, z, reach, p.keeper ? MOVE.keeperV : MOVE.maxV);
      const body = Math.hypot(p.x - x, p.z - z) < reach + 0.1 ? 0 : need;
      if (body - q.t < worst) worst = body - q.t;
    }
  }
  return worst;
}

function openness(x, z, opponents, at) {
  let best = 9;
  for (const p of opponents) if (!p.keeper) best = Math.min(best, TOUCH.oppDelay + timeTo(p, x, z, 0.7) - at);
  return clamp(best, -0.5, 1.2);
}

// ------------------------------------------------------------------- shooting
function shots(state, me, opponents, s, sharp) {
  const b = state.ball, gx = s * PITCH.hx, out = [];
  const range = Math.hypot(gx - b.x, b.z);
  if (range > 21 || s * b.x > PITCH.hx - 0.8) return out;
  const keeper = opponents.find((p) => p.keeper), blockers = opponents.filter((p) => !p.keeper);
  for (const z of [-2.45, -1.6, 0, 1.6, 2.45]) for (const loft of [0, 0.14, 0.24, 0.55]) for (const spin of [-0.9, 0, 0.9]) {
    if (loft > 0.5 && (spin || range < 7)) continue;
    for (const power of loft > 0.5 ? [0.6, 0.75, 0.9] : [0.82, 1]) {
      const kick = { angle: Math.atan2(z - b.z, gx - b.x), power, loft, spin };
      let trace = predictKick(state, kick);
      if (spin) { // one correction pass so the curl finishes on target
        const e = trace.points.find((q) => Math.abs(q.x) >= PITCH.hx - 0.3) || trace.points[trace.points.length - 1];
        kick.angle -= Math.atan2(e.z - b.z, e.x - b.x) - kick.angle;
        trace = predictKick(state, kick);
      }
      if (trace.result !== 'goal') continue;
      let save = 1.5, block = 1.5, lastY = 0;
      for (const q of trace.points) {
        if (Math.abs(q.x) > PITCH.hx) break;
        lastY = q.y;
        if (q.y < 2.4) save = Math.min(save, KEEPER.react + timeTo(keeper, q.x, q.z, KEEPER.reach * 0.9 - Math.max(0, q.y - 1.5) * 0.25, KEEPER.diveV, KEEPER.diveAccel) - q.t);
        if (q.y > TOUCH.height + 0.1) continue;
        for (const p of blockers) {
          const near = Math.hypot(p.x - q.x, p.z - q.z) < TOUCH.body + 0.12;
          block = Math.min(block, near ? -1 : TOUCH.oppDelay + timeTo(p, q.x, q.z, TOUCH.body) - q.t);
        }
      }
      const margin = lastY > 2 || Math.abs(z) > 2.2 ? 0.86 : 0.95; // tight to the frame
      const chance = sigmoid((save - 0.07) / 0.08) * sigmoid((block + 0.08) / 0.07) * margin * clamp(1.25 - range / 40, 0, 1);
      out.push({ type: 'shot', kick, score: chance * 2.2, chance });
    }
  }
  return out;
}

// -------------------------------------------------------------------- passing
function passes(state, me, mates, opponents, s) {
  const b = state.ball, rows = kickTables(), out = [];
  for (const m of mates) {
    const spots = [{ x: m.x + m.vx * 0.3, z: m.z + m.vz * 0.3 }];
    if (!m.keeper) for (let a = 0; a < 12; a++) for (const r of [2.5, 5, 8]) {
      spots.push({ x: m.x + Math.cos((a * Math.PI) / 6) * r, z: m.z + Math.sin((a * Math.PI) / 6) * r });
    }
    for (const L of spots) {
      if (Math.abs(L.x) > PITCH.hx - 1.2 || Math.abs(L.z) > PITCH.hz - 1) continue;
      const d = dist(b, L), aim = Math.atan2(L.z - b.z, L.x - b.x);
      if (d < 3.5 || d > 30) continue;
      const tm = timeTo(m, L.x, L.z, 0.4, m.keeper ? MOVE.keeperV : MOVE.maxV);
      const value = threat(L.x, L.z, s) + 0.008 * s * (L.x - b.x); // look forward first
      const loss = threat(L.x, L.z, -s) * 0.5 + 0.03;
      const consider = (loft, spin, sol, type) => {
        const q = sol.pts[sol.idx];
        const late = Math.max(0, tm - q.t);
        if (late > 0.35 || q.t > 2.3) return;
        const angle = aim - sol.bend;
        const clear = safety(b.x, b.z, angle, sol.pts, sol.idx, opponents, sol.scale);
        const open = openness(L.x, L.z, opponents, q.t);
        const pace = Math.max(0, q.v - 11.5) * 0.12;
        const chance = sigmoid((clear - 0.06) / 0.13) * sigmoid((0.3 - late) / 0.08) * clamp(1 - pace, 0.1, 1) * (loft ? 0.86 : 0.96) * clamp(1.08 - d / 110, 0, 1);
        out.push({
          type, mate: m.id, spot: L, chance,
          kick: { angle, power: sol.power, loft, spin },
          score: chance * (value * 2 + 0.01 + 0.05 * open) - (1 - chance) * loss * 0.8 - (m.keeper ? 0.08 : 0),
        });
      };
      for (const wait of [0.05, 0.35]) {
        const t = Math.max(tm + wait, d / 17);
        if (t > 1.7) continue;
        SPINS.forEach((spin, i) => { const sol = solveKick(rows[0][i], d, t); if (sol) consider(0, spin, sol, 'pass'); });
      }
      if (d > 6) for (let l = 1; l < LOFTS.length; l++) {
        const sol = solveKick(rows[l][1], d - 0.4, null);
        if (sol) consider(LOFTS[l], 0, sol, 'chip');
      }
    }
  }
  return out;
}

function dribbles(me, opponents, s) {
  const out = [];
  for (let a = 0; a < 12; a++) {
    const ang = (a * Math.PI) / 6, x = me.x + Math.cos(ang) * 6, z = me.z + Math.sin(ang) * 6;
    if (Math.abs(x) > PITCH.hx - 1.5 || Math.abs(z) > PITCH.hz - 1) continue;
    let gap = 1.2;
    for (const k of [0.3, 0.6, 1]) {
      const px = me.x + (x - me.x) * k, pz = me.z + (z - me.z) * k, t = timeTo(me, px, pz, 0, MOVE.dribbleV);
      for (const p of opponents) gap = Math.min(gap, timeTo(p, px, pz, 0.9) + 0.1 - t);
    }
    const chance = sigmoid((gap + 0.1) / 0.14) * 0.95;
    const reach = { x: me.x + (x - me.x) * 0.8, z: me.z + (z - me.z) * 0.8 };
    out.push({ type: 'dribble', spot: { x, z }, chance, score: chance * (threat(reach.x, reach.z, s) + 0.06) - (1 - chance) * (threat(reach.x, reach.z, -s) * 0.7 + 0.1) });
  }
  return out;
}

// --------------------------------------------------------- movement off the ball
function supportRun(p, from, taken, opponents, s, rng, hold) {
  let best = null;
  for (let i = 0; i < 22; i++) {
    const a = rng() * Math.PI * 2, r = 2 + rng() * 7;
    const x = clamp(p.x + Math.cos(a) * r, -PITCH.hx + 3, PITCH.hx - 2.5), z = clamp(p.z + Math.sin(a) * r, -PITCH.hz + 1.5, PITCH.hz - 1.5);
    const t = timeTo(p, x, z, 0.4);
    const space = openness(x, z, opponents, Math.min(t, 1.5));
    let score = threat(x, z, s) * (hold ? 0.3 : 1) + space * 0.16;
    const df = Math.hypot(x - from.x, z - from.z);
    score -= Math.max(0, 6 - df) * 0.03 + Math.max(0, df - 17) * 0.02;
    for (const q of taken) score -= Math.max(0, 7 - Math.hypot(x - q.x, z - q.z)) * 0.03;
    if (hold) score -= Math.max(0, s * (x - from.x) + 3) * 0.03; // someone minds the shop
    if (!best || score > best.score) best = { x, z, score };
  }
  return { x: best.x, z: best.z };
}

// -------------------------------------------------------------------- defending
function defend(state, team, rng, sharp, threatBall) {
  const s = attackDir(team), gx = -s * PITCH.hx, runs = {};
  const mine = state.players.filter((p) => p.team === team && !p.keeper);
  const carrier = state.ball.ownerId === null ? null : state.players[state.ball.ownerId];
  const free = [...mine];
  const take = (x, z) => {
    free.sort((a, b) => timeTo(a, x, z) - timeTo(b, x, z));
    return free.shift();
  };
  if (carrier && (!carrier.keeper || state.keeperHold >= KEEPER.holdTurns)) {
    const presser = take(carrier.x, carrier.z);
    const near = dist(presser, carrier) < 4 + sharp * 8;
    // Close him down, or get goal-side if he is too far off to reach.
    runs[presser.id] = carrier.keeper || (near && rng() < 0.3 + sharp * 0.8)
      ? { x: carrier.x, z: carrier.z }
      : { x: carrier.x + (gx - carrier.x) * 0.3, z: carrier.z * 0.7 };
  }
  const men = state.players
    .filter((p) => p.team !== team && !p.keeper && p !== carrier)
    .sort((a, b) => threat(b.x, b.z, -s) - threat(a.x, a.z, -s));
  for (const m of men) {
    if (!free.length) break;
    const x = m.x + m.vx * 0.7, z = m.z + m.vz * 0.7;
    const d = Math.hypot(gx - x, z) || 1;
    const off = 0.7 + (1 - sharp) * 2.2 + rng() * 0.8;
    const lean = Math.hypot(threatBall.x - x, threatBall.z - z) || 1;
    // Goal-side of his man, shaded toward the ball.
    if (rng() < 0.05 + sharp * 1.1) {
      runs[take(x, z).id] = { x: m.x, z: m.z }; // tight: stick with him
      continue;
    }
    const spot = {
      x: x + ((gx - x) / d) * off + ((threatBall.x - x) / lean) * 1.1,
      z: z - (z / d) * off + ((threatBall.z - z) / lean) * 1.1,
    };
    runs[take(spot.x, spot.z).id] = spot;
  }
  for (const p of free) runs[p.id] = { x: threatBall.x + (gx - threatBall.x) * 0.5, z: threatBall.z * 0.4 };
  // Ball-watching: weaker sides switch off now and then.
  for (const p of mine) if (rng() < lapse(sharp)) runs[p.id] = { x: p.x, z: p.z };
  return runs;
}

/**
 * Decide a turn for `team`. level: 0..1 or 'easy' | 'normal' | 'hard'.
 * Reads positions and momentum only: opponents' standing orders are stripped first.
 */
export function planTurn(state, team, rng, level = 'normal') {
  const sharp = typeof level === 'string' ? LEVELS[level] ?? LEVELS.normal : clamp(level, 0, 1);
  const s = attackDir(team), b = state.ball;
  const mates = state.players.filter((p) => p.team === team);
  const opponents = state.players.filter((p) => p.team !== team)
    .map(({ id, team: t, keeper, x, z, vx, vz }) => ({ id, team: t, keeper, x, z, vx, vz, homeX: s * PITCH.hx }));
  const me = b.ownerId === null ? null : state.players[b.ownerId];

  if (!me) return loosePlan(state, team, mates, opponents, rng, sharp);
  if (me.team !== team) return { kick: null, runs: defend(state, team, rng, sharp, b) };

  const others = mates.filter((p) => p !== me);
  const options = [...shots(state, me, opponents, s, sharp), ...passes(state, me, others, opponents, s)];
  if (!me.keeper) options.push(...dribbles(me, opponents, s));
  const wobble = 0.012 + 0.2 * (1 - sharp) ** 2;
  let best = null;
  for (const o of options) {
    o.score += rng.normal() * wobble;
    if (!best || o.score > best.score) best = o;
  }
  const runs = {};
  if (!best) best = { type: 'clear', kick: { angle: Math.atan2(-b.z * 0.3, s * 12), power: 0.85, loft: 0.5, spin: 0 }, spot: null };
  if (best.type === 'dribble') runs[me.id] = best.spot;
  const kick = best.kick ? { ...best.kick } : null;
  if (kick) {
    kick.angle += rng.normal() * (0.008 + (1 - sharp) * (best.type === 'shot' ? 0.13 : 0.1));
    kick.power = clamp(kick.power + rng.normal() * (0.008 + (1 - sharp) * 0.07), 0.05, 1);
  }

  const focus = best.spot || { x: s * 16, z: 0 };
  const taken = [focus];
  if (best.mate !== undefined && !state.players[best.mate].keeper) {
    const m = state.players[best.mate], d = dist(m, best.spot) || 1;
    // Run through the ball, not up to it.
    const on = d > 1 ? 1.2 / d : 0;
    runs[m.id] = { x: best.spot.x + (best.spot.x - m.x) * on, z: best.spot.z + (best.spot.z - m.z) * on };
  }
  const rest = mates.filter((p) => !p.keeper && !runs[p.id]).sort((p, q) => s * (p.x - q.x));
  rest.forEach((p, i) => {
    runs[p.id] = supportRun(p, focus, taken, opponents, s, rng, i === 0 && rest.length > 1 && s * focus.x > -4);
    taken.push(runs[p.id]);
  });
  return { kick, runs, note: best.type, chance: best.chance };
}

function loosePlan(state, team, mates, opponents, rng, sharp) {
  const s = attackDir(team), pts = predictKick(state, null).points;
  const first = (group) => {
    let best = { t: 9, p: null, q: pts[pts.length - 1] };
    for (const p of group) for (const q of pts) {
      if (q.y > TOUCH.height || Math.abs(q.x) > PITCH.hx || Math.abs(q.z) > PITCH.hz) continue;
      const need = timeTo(p, q.x, q.z, 0.5), t = q === pts[pts.length - 1] ? Math.max(need, q.t) : need <= q.t ? q.t : 9;
      if (t < best.t) best = { t, p, q };
    }
    return best;
  };
  const us = first(mates.filter((p) => !p.keeper)), them = first(opponents.filter((p) => !p.keeper));
  const spot = { x: us.q.x, z: us.q.z };
  if (us.t > them.t + 0.1) {
    const runs = defend(state, team, rng, sharp, them.q);
    if (us.p) runs[us.p.id] = spot;
    return { kick: null, runs };
  }
  const runs = {}, taken = [spot];
  if (us.p) runs[us.p.id] = spot;
  for (const p of mates) if (!p.keeper && !runs[p.id]) {
    runs[p.id] = supportRun(p, spot, taken, opponents, s, rng, false);
    taken.push(runs[p.id]);
  }
  return { kick: null, runs };
}
