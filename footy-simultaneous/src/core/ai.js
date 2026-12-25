// Computer player. It imagines a spread of plans for both sides from the visible positions,
// plays them against each other with the real physics, and then picks at random from the
// mixture that is hardest to exploit. It never sees the opponent's submitted plan.
import { BALL, FIELD, KICK, PLAYER, RULES, TACKLE } from './config.js';
import { pick, range } from './rng.js';
import { compileOrder, createSim, kickPower, positionAt, stepBall, stepSim } from './physics.js';

const T = RULES.turnTime;
const LOOK_DT = 1 / 60;
const LEVELS = {
  easy: { ideas: 12, reads: 8, probes: 3, keep: 8, rash: 0.5, dozy: 0.3, timid: 0.45 },
  normal: { ideas: 34, reads: 26, probes: 5, keep: 14, rash: 0.15, dozy: 0.1, timid: 0.15 },
  hard: { ideas: 52, reads: 40, probes: 6, keep: 18, rash: 0, dozy: 0, timid: 0 },
};
// rash: chance of acting on the first idea; dozy: a man away from the ball stands still; timid: a tackle is held back
// What a position is worth at the end of a turn (a goal is 100).
export const WORTH = {
  ball: 20, ground: 7, chance: 42, mateChance: 6, pressed: 5,
  down: 7, goalSide: 2.2,
  loose: 0.75, // share of its value a ball is worth before you have it
  rollingIn: 92, savable: 15, // loose ball on its way into the goal
};
const GOAL_VALUE = 100;

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const hyp = (x, z) => Math.sqrt(x * x + z * z);
const dist = (a, b) => hyp(a.x - b.x, a.z - b.z);
const dirOf = (team) => (team === 0 ? 1 : -1);
const idsOf = (team) => (team === 0 ? [0, 1, 2] : [3, 4, 5]);
const inX = (x) => clamp(x, -FIELD.halfX + 0.4, FIELD.halfX - 0.4);
const inZ = (z) => clamp(z, -FIELD.halfZ + 0.4, FIELD.halfZ - 0.4);

// ------------------------------------------------------------ judging a position

/** How good a shooting position is, 0..1, for `team` from x,z. */
function threat(s, team, x, z) {
  const gx = dirOf(team) * FIELD.halfX, dg = hyp(gx - x, z);
  const face = Math.abs(gx - x) / (dg + 0.3); // tight angles are poor
  let open = 0;
  for (let i = -2; i <= 2; i++) {
    const tz = i * 0.62, lx = gx - x, lz = tz - z, l = hyp(lx, lz) || 1;
    let block = 0;
    for (const p of s.players) {
      if (p.team === team || p.downFor > 0.5) continue;
      const along = ((p.x - x) * lx + (p.z - z) * lz) / l;
      if (along < 0.2 || along > l) continue;
      const off = Math.abs((p.x - x) * lz - (p.z - z) * lx) / l;
      block = Math.max(block, clamp(1.6 - off / (0.6 + along * 0.08), 0, 1));
    }
    open += 1 - block;
  }
  return Math.exp(-Math.max(0, dg - 2) / 5.5) * (0.35 + 0.65 * face) * (0.3 + 0.14 * open);
}

function holding(s, team, x, z, selfId) {
  let v = WORTH.ball + (WORTH.ground * x * dirOf(team)) / FIELD.halfX + WORTH.chance * threat(s, team, x, z);
  let near = 9;
  for (const p of s.players) {
    if (p.downFor > 0.6) continue;
    if (p.team !== team) near = Math.min(near, hyp(p.x - x, p.z - z));
    else if (p.id !== selfId) v += WORTH.mateChance * threat(s, team, p.x, p.z);
  }
  return v - WORTH.pressed * clamp((2.2 - near) / 1.6, 0, 1);
}

/** Value of the position at the end of a turn for team 0 (team 1 is the exact negative). */
function judge(s, goal) {
  if (goal) return goal.team === 0 ? GOAL_VALUE : -GOAL_VALUE;
  let v = 0;
  const b = s.ball;
  for (const p of s.players) {
    const sign = p.team === 0 ? 1 : -1;
    v -= sign * WORTH.down * p.downFor;
    if ((b.x - p.x) * sign > 0.3 && p.downFor < 0.5) v += sign * WORTH.goalSide; // goal side of the ball
  }
  if (b.ownerId != null) {
    const o = s.players[b.ownerId], sign = o.team === 0 ? 1 : -1;
    return v + sign * holding(s, o.team, o.x, o.z, o.id);
  }
  // loose: who gets there first, and is it already on its way in?
  const q = { x: b.x, z: b.z, vx: b.vx, vz: b.vz }, first = [9, 9], at = [null, null];
  let t = 0, goalAt = 0;
  for (let i = 0; i <= 45 && (!at[0] || !at[1]); i++) {
    if (i % 3 === 0) {
      for (const p of s.players) {
        if (at[p.team]) continue;
        if (p.downFor + Math.max(0, dist(p, q) - 0.55) / 4.5 + 0.08 <= t + 0.05) { at[p.team] = { x: q.x, z: q.z }; first[p.team] = t; }
      }
    }
    if (stepBall(q, 1 / 30) === 2) { goalAt = q.x > 0 ? 1 : -1; break; }
    t += 1 / 30;
  }
  if (goalAt) {
    const saver = goalAt > 0 ? 1 : 0; // defending team
    return v + goalAt * (at[saver] ? WORTH.savable : WORTH.rollingIn);
  }
  const p0 = 1 / (1 + Math.exp((first[0] - first[1]) / 0.16));
  const a = at[0] || q, c = at[1] || q;
  return v + p0 * holding(s, 0, a.x, a.z, -1) * WORTH.loose - (1 - p0) * holding(s, 1, c.x, c.z, -1) * WORTH.loose;
}

// ------------------------------------------------------------ imagining

function snapshot(s) {
  return { ball: { ...s.ball }, players: s.players.map((p) => ({ ...p })) };
}

function playOut(base, mine, theirs, rng, trace = null) {
  const s = snapshot(base), orders = new Array(6);
  for (let i = 0; i < 6; i++) orders[i] = mine[i] || theirs[i];
  const sim = createSim(s, orders, rng);
  for (let i = 0; i < 90; i++) {
    stepSim(sim, LOOK_DT);
    if (trace) trace.push({ x: s.ball.x, z: s.ball.z, t: sim.t, owner: s.ball.ownerId });
    if (sim.goal) break;
  }
  return judge(s, sim.goal);
}

function compileTeam(state, team, plan) {
  const out = {};
  for (const id of idsOf(team)) out[id] = compileOrder(state, id, plan[id]);
  return out;
}

// ------------------------------------------------------------ building blocks

const order = (path = [], kick = null, tackle = null) => ({ path, kick, tackle });

/** Launch speed and flight time to arrive over `d` metres at speed `arrive`. */
function weigh(d, arrive, bounceAt = -1) {
  let v = arrive, t = 0;
  const h = 0.25;
  for (let left = d; left > 0; left -= h) {
    if (bounceAt >= 0 && left - h < bounceAt && left >= bounceAt) v /= BALL.bounce;
    v += ((BALL.rollDrag + BALL.airDrag * v) / v) * h;
    t += h / v;
  }
  return { v, t };
}

/** Kick from a to b, straight or off a side wall (wall = 0, -1 or 1). */
function kickTo(a, b, arrive, at, wall = 0) {
  const lim = FIELD.halfZ - BALL.radius, tz = wall ? 2 * wall * lim - b.z : b.z;
  const dx = b.x - a.x, dz = tz - a.z, l = hyp(dx, dz) || 1;
  const toWall = wall ? Math.abs((wall * lim - a.z) / (dz || 1)) * l : -1;
  const w = weigh(Math.max(0.2, l - BALL.foot), arrive, toWall);
  return { kick: { dx: dx / l, dz: dz / l, power: kickPower(w.v), at }, time: w.t, possible: w.v <= KICK.maxSpeed };
}

function shotFrom(p, team, rng, at) {
  const goal = { x: dirOf(team) * (FIELD.halfX + 0.2), z: range(rng, -1.3, 1.3) };
  const wall = rng() < 0.3 ? (rng() < 0.5 ? -1 : 1) : 0;
  const k = kickTo(p, goal, 6, at, wall).kick;
  k.power = rng() < 0.75 ? 1 : range(rng, 0.7, 1);
  return k;
}

const runTime = (d) => d / PLAYER.runSpeed + 0.17;

/** A run to a spot, sometimes starting the wrong way to sell a dummy. */
function runTo(p, x, z, rng, dummy = 0.25) {
  const to = { x: inX(x), z: inZ(z) };
  const d = dist(p, to);
  if (d > 1 && d < 5 && rng() < dummy) {
    const side = rng() < 0.5 ? -1 : 1, k = range(rng, 0.8, 1.6);
    const nx = -(to.z - p.z) / d, nz = (to.x - p.x) / d;
    return [{ x: inX(p.x + nx * side * k), z: inZ(p.z + nz * side * k) }, to];
  }
  return [to];
}

function supportRun(s, p, rng) {
  const dir = dirOf(p.team), roll = rng();
  if (roll < 0.35) return runTo(p, dir * range(rng, 6, 11), range(rng, -4, 4), rng);
  if (roll < 0.75) return runTo(p, p.x + dir * range(rng, -1, 6), p.z + range(rng, -4.5, 4.5), rng);
  return runTo(p, Math.min(dir * s.ball.x, 2) * dir - dir * range(rng, 2, 5), s.ball.z * 0.4 + range(rng, -2, 2), rng);
}

function coverRun(s, p, spot, rng) {
  const gx = -dirOf(p.team) * FIELD.halfX, k = range(rng, 0.15, 0.75);
  const tz = range(rng, -0.9, 0.9);
  return runTo(p, gx + (spot.x - gx) * k + dirOf(p.team) * 0.8, tz + (spot.z - tz) * k, rng, 0);
}

/** What to do with the ball if it lands at his feet: hit it first time, or keep it. */
function ifItComes(s, p, spot, rng, eager = 0.5) {
  if (rng() > eager) return null;
  const at = rng() < 0.7 ? 0.1 : range(rng, 0.1, 1.1), roll = rng();
  if (roll < 0.6) return shotFrom(spot, p.team, rng, at);
  const mates = idsOf(p.team).filter((id) => id !== p.id), m = s.players[pick(rng, mates)];
  const to = { x: inX(m.x + dirOf(p.team) * range(rng, 0, 4)), z: inZ(m.z + range(rng, -2, 2)) };
  return kickTo(spot, to, range(rng, 4, 8), at, rng() < 0.25 ? pick(rng, [-1, 1]) : 0).kick;
}

const endOf = (path, p) => path[path.length - 1] || p;

// ------------------------------------------------------------ ideas

/** One plan for the side on the ball. */
function attackIdea(s, team, rng) {
  const dir = dirOf(team), c = s.players[s.ball.ownerId], plan = {};
  const mates = idsOf(team).filter((id) => id !== c.id).map((id) => s.players[id]);
  for (const m of mates) {
    const path = supportRun(s, m, rng);
    plan[m.id] = order(path, ifItComes(s, m, endOf(path, m), rng));
  }
  const roll = rng();
  const drift = rng() < 0.3 ? [] : runTo(c, c.x + dir * range(rng, -1.5, 5), c.z + range(rng, -4, 4), rng, 0.4);
  const at = rng() < 0.4 ? 0.1 : range(rng, 0.1, 1.25);
  const from = positionAt(s, c.id, drift, at);
  if (roll < 0.32) plan[c.id] = order(drift, shotFrom(from, team, rng, at));
  else if (roll < 0.72) {
    // pass, straight or off the wall; the receiver may shoot or return it first time
    const m = pick(rng, mates), d = range(rng, 0.5, 5.5), a = range(rng, -1.7, 1.7);
    const spot = { x: inX(m.x + dir * Math.cos(a) * d), z: inZ(m.z + Math.sin(a) * d) };
    let k = null;
    const wall = rng() < 0.35 ? (rng() < 0.5 ? -1 : 1) : 0;
    for (const speed of [8.5, 6.5, 4.5, 3]) {
      k = kickTo(from, spot, speed, at, wall);
      if (at + k.time > runTime(dist(m, spot)) - 0.1) break;
    }
    const roll2 = rng(), ret = positionAt(s, c.id, drift, Math.min(T, at + k.time + 0.4));
    let next = null;
    if (roll2 < 0.45) next = shotFrom(spot, team, rng, 0.1);
    else if (roll2 < 0.65) next = kickTo(spot, ret, range(rng, 4, 8), 0.1).kick;
    plan[m.id] = order([spot], next);
    plan[c.id] = order(drift, k.kick);
  } else if (roll < 0.82) {
    // round a man with himself and the wall, or knock and chase
    const spot = { x: inX(c.x + dir * range(rng, 2, 5)), z: inZ(c.z + range(rng, -2, 2)) };
    const k = kickTo(c, spot, range(rng, 2, 6), 0.1, rng() < 0.7 ? (c.z > 0 ? 1 : -1) : 0).kick;
    plan[c.id] = order([spot], k);
  } else plan[c.id] = order(drift);
  return plan;
}

/** Trace of where the ball goes if we do nothing about a guessed plan. */
function readBall(base, guess, idle, rng) {
  const trace = [];
  playOut(base, guess, idle, rng, trace);
  return trace;
}

/** A plan built around a guess of what the ball will do (their pass, their dribble, a loose roll). */
function readIdea(s, team, trace, rng) {
  const plan = {}, end = trace[trace.length - 1], dir = dirOf(team);
  const men = idsOf(team).map((id) => s.players[id]);
  const quickest = (p) => {
    for (const q of trace) if (p.downFor + runTime(Math.max(0, dist(p, q) - 0.5)) <= q.t) return q;
    return null;
  };
  let hunters = rng() < 0.5 ? 1 : rng() < 0.8 ? 2 : 0;
  const ranked = men.map((p) => ({ p, k: dist(p, trace[Math.min(30, trace.length - 1)]) * range(rng, 0.7, 1.3) })).sort((a, b) => a.k - b.k);
  for (const { p } of ranked) {
    const lungeRoll = rng();
    if (hunters > 0) {
      hunters--;
      const options = lungeRoll < 0.6 ? trace.filter((q) => q.t > 0.12 && q.owner !== p.id
        && p.downFor + runTime(Math.max(0, dist(p, q) - TACKLE.range - 0.3)) - 0.17 <= q.t - 0.15) : [];
      if (options.length) {
        const q = pick(rng, options), d = dist(p, q) || 1, short = range(rng, 0.6, 1.7);
        const go = Math.max(0, d - short) / d;
        const path = go > 0.05 ? [{ x: p.x + (q.x - p.x) * go, z: p.z + (q.z - p.z) * go }] : [];
        plan[p.id] = order(path, null, { x: q.x, z: q.z, at: clamp(q.t - range(rng, 0.08, 0.24), 0, T - TACKLE.time) });
        continue;
      }
      const q = (rng() < 0.6 && quickest(p)) || pick(rng, trace);
      plan[p.id] = order(runTo(p, q.x, q.z, rng, 0), ifItComes(s, p, q, rng));
      continue;
    }
    const roll = rng();
    let path;
    if (roll < 0.62) path = coverRun(s, p, end, rng);
    else if (roll < 0.82) { // get tight to one of theirs, goal side
      const o = s.players[pick(rng, idsOf(1 - team))];
      path = runTo(p, o.x - dir * range(rng, 0.5, 2.5), o.z * range(rng, 0.6, 1), rng, 0);
    } else path = supportRun(s, p, rng);
    plan[p.id] = order(path, ifItComes(s, p, endOf(path, p), rng, 0.4));
  }
  return plan;
}

function* ideas(s, team, count, rng, guesses, idle) {
  const out = [];
  const owner = s.ball.ownerId, mine = owner != null && s.players[owner].team === team;
  if (mine) for (let i = 0; i < count; i++) { out.push(compileTeam(s, team, attackIdea(s, team, rng))); yield; }
  else {
    const traces = [];
    for (const g of guesses) { traces.push(readBall(s, g, idle, rng)); yield; }
    for (let i = 0; i < count; i++) { out.push(compileTeam(s, team, readIdea(s, team, pick(rng, traces), rng))); yield; }
  }
  return out;
}

// ------------------------------------------------------------ choosing

/** Average strategy from regret matching: the mixture that is hardest to exploit. */
function mix(pay, n, m, rounds = 500) {
  const ra = new Float64Array(n), rb = new Float64Array(m), sa = new Float64Array(n);
  const a = new Float64Array(n), b = new Float64Array(m), ua = new Float64Array(n), ub = new Float64Array(m);
  const norm = (r, out) => {
    let sum = 0;
    for (let i = 0; i < r.length; i++) sum += out[i] = Math.max(0, r[i]);
    for (let i = 0; i < r.length; i++) out[i] = sum > 0 ? out[i] / sum : 1 / r.length;
  };
  for (let k = 0; k < rounds; k++) {
    norm(ra, a); norm(rb, b);
    ua.fill(0); ub.fill(0);
    let value = 0;
    for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) { const v = pay[i * m + j]; ua[i] += v * b[j]; ub[j] += v * a[i]; }
    for (let i = 0; i < n; i++) value += a[i] * ua[i];
    for (let i = 0; i < n; i++) { ra[i] = Math.max(0, ra[i] + ua[i] - value); sa[i] += a[i] * (k + 1); }
    for (let j = 0; j < m; j++) rb[j] = Math.max(0, rb[j] + value - ub[j]);
  }
  return sa;
}

function draw(weights, rng) {
  let sum = 0;
  for (const w of weights) sum += w;
  let r = rng() * sum;
  for (let i = 0; i < weights.length; i++) { r -= weights[i]; if (r <= 0 && weights[i] > 0) return i; }
  return weights.length - 1;
}

const best = (list, score, keep) => list.map((v, i) => [score[i], v]).sort((a, b) => b[0] - a[0]).slice(0, keep).map((e) => e[1]);

/** Plan for `team`. Only looks at the visible state. */
export function planTurn(state, team, rng, level = 'normal') {
  const work = planSteps(state, team, rng, level);
  for (;;) { const r = work.next(); if (r.done) return r.value; }
}

/** The same as a generator, so a page can spread the thinking over many frames. Returns the plan. */
export function* planSteps(state, team, rng, level = 'normal') {
  const L = LEVELS[level] || LEVELS.normal, other = 1 - team, sign = team === 0 ? 1 : -1;
  const base = snapshot(state);
  const idleMe = compileTeam(base, team, {}), idleThem = compileTeam(base, other, {});
  const owner = base.ball.ownerId, haveIt = owner != null && base.players[owner].team === team;

  // The side on the ball thinks first, the other side reads a sample of those ideas.
  let mine, theirs;
  if (haveIt) {
    mine = yield* ideas(base, team, L.ideas, rng, null, null);
    theirs = yield* ideas(base, other, L.reads, rng, mine.slice(0, 9), idleThem);
  } else {
    theirs = owner == null ? yield* ideas(base, other, L.reads, rng, [idleMe], idleThem) : yield* ideas(base, other, L.reads, rng, null, null);
    mine = yield* ideas(base, team, L.ideas, rng, owner == null ? [idleThem, ...theirs.slice(0, 3)] : theirs.slice(0, 9), idleMe);
  }
  const play = (a, b) => sign * playOut(base, a, b, rng);

  // Rough cut against a few random replies, then a proper table of the survivors.
  const cutA = [], cutB = [], raw = mine;
  for (const a of mine) { let v = 0; for (let i = 0; i < L.probes; i++) v += play(a, pick(rng, theirs)); cutA.push(v); yield; }
  for (const b of theirs) { let v = 0; for (let i = 0; i < L.probes; i++) v -= play(pick(rng, mine), b); cutB.push(v); yield; }
  mine = best(mine, cutA, L.keep); theirs = best(theirs, cutB, L.keep);
  const n = mine.length, m = theirs.length, pay = new Float64Array(n * m);
  for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) { pay[i * m + j] = play(mine[i], theirs[j]); if (j % 4 === 3) yield; }
  const chosen = rng() < L.rash ? pick(rng, raw) : mine[draw(mix(pay, n, m), rng)];

  const plan = {};
  for (const id of idsOf(team)) {
    const o = chosen[id];
    const dozes = id !== owner && rng() < L.dozy, holds = rng() < L.timid;
    plan[id] = { path: dozes ? [] : o.path.map((q) => ({ x: q.x, z: q.z })), kick: o.kick && { ...o.kick }, tackle: o.tackle && !holds && !dozes ? { ...o.tackle } : null };
  }
  return plan;
}
