// Turn planner: a small beam search over this turn's actions, scored in "expected goals".
// Kicks and tackles are judged on a fixed spread of possible outcomes; the match RNG is never read.
import { COLS, PLAYER, KEEPER, BALL, tileX, tileZ } from './config.js';
import { aimKick, driftFan, kickRoll, roll, spreadAt, WALL_X } from './ball.js';
import {
  reachable, runTo, settle, cloneState, canTackle, tackleRoll, tackleStoppers, kickStoppers, goalCol, attackDir,
} from './rules.js';

export const AI = {
  width: { 3: 8, 2: 5, 1: 4 },        // moves explored with n actions left
  passes: 4,
  budget: 700,                        // positions judged before it settles for what it has
  outcomes: 10,                       // stand-in drifts per kick
  fear: 1,                            // weight of the opponent's best next turn
  depth: 3,                           // actions it plans ahead
  hope: 0.32,                         // weight of our own turn after that
  keeperHold: 0.3,                    // dislike of parking the ball with the keeper
  ownCorner: 0.06,                    // dislike, per tile, of holding the ball on our own back line
  progress: 0.014,                    // value of each tile the ball is upfield
  goal: 1.6,                          // >1 makes it take on shots
  noise: 0.03,                        // small taste differences between matches
  minShot: 0.35,                      // won't shoot below this chance of scoring
};

/** Same rules and same sight for all three: easier rivals look at fewer options, less far, and choose less exactly. */
export const LEVELS = {
  easy: { width: { 3: 3, 2: 2, 1: 2 }, passes: 2, budget: 40, depth: 1, fear: 0.4, noise: 0.7, minShot: 0.65 },
  normal: { width: { 3: 5, 2: 5, 1: 5 }, passes: 3, budget: 80, depth: 1, fear: 0.8, noise: 0.35, minShot: 0.45 },
  hard: {},
};
let K = AI;                           // settings for the choice being made
let spare = 0;                        // actions left beyond the ones it is planning

const FAN = driftFan(AI.outcomes);
// a shot only drifts sideways, so even slices of that are a far truer sample
const SHOTS = driftFan(120).map((d) => d.side).sort((a, b) => a - b).filter((_, i) => i % 10 === 5).map((side) => ({ along: 0, side }));
const SIDES = driftFan(9).map((d) => d.side).sort((a, b) => a - b);
const POKES = [[0.2, 0.3, 0.2], [0.8, 0.7, 0.2], [0.5, 0.2, 0.8], [0.35, 0.9, 0.8]];
const DT = 1 / 50;
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

// ---------- quick geometry ----------
/**
 * Share of drifts, limited to sideways units lo..hi, that travel along a line untouched by the other side.
 * Each defender rules out one band of drifts, narrowing with how late the roll bends.
 */
const bandLo = new Float64Array(4), bandHi = new Float64Array(4);
function laneOpen(s, x, z, dx, dz, dist, radius, team, past, lo = -2, hi = 2) {
  let n = 0;
  for (const q of s.players) {
    if (q.team === team) continue;
    const ox = tileX(q.c) - x, oz = tileZ(q.r) - z, a = ox * dx + oz * dz;
    if (a <= 0 || a > dist + past) continue;
    const b = oz * dx - ox * dz, half = q.keeper ? KEEPER.box * (Math.abs(dx) + Math.abs(dz)) : PLAYER.body;
    if (Math.abs(b) > half + radius * 1.25) continue;
    const bend = radius * Math.pow(Math.min(1.1, a / dist), BALL.curve) + 1e-6;
    bandLo[n] = (b - half) / bend; bandHi[n++] = (b + half) / bend;
  }
  let open = 0;
  for (const u of SIDES) {
    if (u < lo || u > hi) continue;
    let ok = true;
    for (let i = 0; i < n; i++) if (u > bandLo[i] && u < bandHi[i]) { ok = false; break; }
    if (ok) open++;
  }
  return open / SIDES.length;
}

/** Best chance of scoring with a shot from here. Results under `beat` may come back as 0. */
export function shotChance(s, x, z, team, beat = 0) {
  const gx = attackDir(team) * WALL_X;
  if (Math.abs(gx - x) > BALL.shotRange) return 0;
  let best = 0;
  for (let i = -1; i <= 1; i++) {
    const aimZ = i * BALL.shotCorner;
    let dx = gx - x, dz = aimZ - z;
    const dist = Math.hypot(dx, dz);
    if (dist > BALL.shotRange || dist < 1e-3) continue;
    dx /= dist; dz /= dist;
    const flip = dx < 0 ? -1 : 1, k = Math.max(0.15, Math.abs(dx)) / spreadAt(dist, true);
    let lo = (-0.98 - aimZ) * k, hi = (0.98 - aimZ) * k;
    if (flip < 0) { const w = lo; lo = -hi; hi = -w; }     // sideways axis points the other way
    let inside = 0;
    for (const u of SIDES) if (u >= lo && u <= hi) inside++;
    if (inside / SIDES.length <= Math.max(best, beat)) continue;
    best = Math.max(best, laneOpen(s, x, z, dx, dz, dist, spreadAt(dist, true), team, 0.1, lo, hi));
  }
  return best;
}

function passChance(s, x, z, tx, tz, team) {
  const dx = tx - x, dz = tz - z, d = Math.hypot(dx, dz);
  if (d > BALL.passRange) return 0;
  return d < 0.5 ? 1 : laneOpen(s, x, z, dx / d, dz / d, d, spreadAt(d), team, 0.3) * (d > 5 ? 0.85 : 0.97);
}

// ---------- what a side could do with a full turn ----------
const tilesOf = (s, p) => {
  const out = reachable(s, p);
  out.push({ c: p.c, r: p.r, n: 0, ball: false });
  return out;
};

/** Rough chance that `team` scores in the turn it is about to start. */
function turnThreat(s, team) {
  const b = s.ball, owner = b.ownerId === null ? null : s.players[b.ownerId];
  const dir = attackDir(team);
  const bestFrom = (tiles) => {
    let m = 0;
    for (const t of tiles) {
      if ((tileX(t.c) * dir) < -1.5) continue;
      m = Math.max(m, shotChance(s, tileX(t.c), tileZ(t.r), team, m));
    }
    return m;
  };
  if (owner && owner.team === team) {
    let best = bestFrom(tilesOf(s, owner)), bx = tileX(owner.c), bz = tileZ(owner.r);
    for (const q of s.players) {
      if (q.team !== team || q === owner || q.keeper || best > 0.9) continue;
      const pass = passChance(s, bx, bz, tileX(q.c), tileZ(q.r), team);
      if (pass * 0.9 > best) best = Math.max(best, pass * 0.95 * bestFrom(tilesOf(s, q)));
    }
    return best;
  }
  if (owner) {                                             // must win it first
    let near = false, wide = false;
    for (const q of s.players) {
      if (q.team !== team) continue;
      const d = Math.max(Math.abs(q.c - owner.c), Math.abs(q.r - owner.r));
      if (d <= 1) near = true; else if (d <= 4) wide = true;
    }
    return shotChance(s, b.x, b.z, team) * (near ? 0.45 : wide ? 0.12 : 0) + 0.01;
  }
  let best = 0;
  for (const q of s.players) {
    if (q.team !== team) continue;
    if (!reachable(s, q).some((t) => t.ball)) continue;
    best = Math.max(best, 0.03 + 0.95 * shotChance(s, b.x, b.z, team));
  }
  return best;
}

/** Odds that the side in possession still has it after the other side's turn. */
function keepOdds(s, owner) {
  let odds = 0.95;
  for (const q of s.players) {
    if (q.team === owner.team) continue;
    const d = Math.max(Math.abs(q.c - owner.c), Math.abs(q.r - owner.r));
    if (q.keeper && d > 2) continue;
    if (d <= 1) odds *= 0.55; else if (d <= 4) odds *= 0.62; else if (d === 5) odds *= 0.95;
  }
  return Math.max(0.2, odds);
}

// ---------- scoring positions ----------
/** Shape and territory, small numbers that break ties the way a coach would. */
function shape(s, me) {
  const b = s.ball, owner = b.ownerId === null ? null : s.players[b.ownerId];
  let v = 0;
  for (let team = 0; team < 2; team++) {
    const dir = attackDir(team), sign = team === me ? 1 : -1, mine = owner && owner.team === team;
    const goalX = -dir * HALF, bx = b.x, bz = b.z;
    let t = 0;
    const out = [];
    for (const p of s.players) {
      if (p.team !== team) continue;
      const x = tileX(p.c), z = tileZ(p.r);
      if (p.keeper) {                                      // on the line from ball to goal, near the goal line
        const ideal = Math.max(-1, Math.min(1, (bz * 1.1) / Math.max(1, Math.abs(bx - goalX)) * 1.2));
        t -= 0.02 * Math.abs(z - ideal) + 0.012 * Math.abs(x - goalX);
        continue;
      }
      out.push(p);
      if (mine) {
        if (p === owner) continue;
        const ahead = (x - bx) * dir, d = Math.hypot(x - bx, z - bz);
        t += 0.018 * clamp01((ahead + 2) / 5) + (d > 1.5 && d < 5.5 ? 0.012 : 0);
        t += 0.03 * passChance(s, bx, bz, x, z, team);
      } else {
        const back = (bx - x) * dir;                       // goal side of the ball?
        t += back < 0.5 ? -0.02 * Math.min(3, 1 - back) : 0.02 - 0.008 * Math.max(0, back - 1.5);
      }
    }
    for (let i = 0; i < out.length; i++) for (let j = i + 1; j < out.length; j++) {
      const d = Math.max(Math.abs(out[i].c - out[j].c), Math.abs(out[i].r - out[j].r));
      if (d < 2) t -= mine ? 0.025 : 0.01;
    }
    if (mine) t += 0.05 + K.progress * (bx * dir + HALF) - (owner.keeper ? K.keeperHold : K.ownCorner * Math.max(0, 3 - (bx * dir + HALF)));
    else {
      let near = 9;
      for (const p of out) near = Math.min(near, Math.hypot(tileX(p.c) - bx, tileZ(p.r) - bz));
      t -= 0.012 * near;
    }
    v += sign * t;
  }
  return v;
}
const HALF = COLS / 2;

/** Value for `me` with the opponent about to move. */
function endValue(s, me) {
  const foe = 1 - me, owner = s.ball.ownerId === null ? null : s.players[s.ball.ownerId];
  let v = shape(s, me) - K.fear * turnThreat(s, foe);
  if (owner && owner.team === me) v += K.hope * keepOdds(s, owner) * (0.08 + turnThreat(s, me));
  return v;
}

/** Pull of an unfinished turn for the levels that plan fewer actions than they have left: get to the ball, get a shot on. */
function momentum(s, me) {
  const b = s.ball, owner = b.ownerId === null ? null : s.players[b.ownerId];
  if (owner && owner.team === me) return 0.4 * shotChance(s, b.x, b.z, me);
  if (!owner) return s.players.some((p) => p.team === me && !p.moved && reachable(s, p).some((t) => t.ball)) ? 0.15 : 0;
  let near = 9;
  for (const p of s.players) if (p.team === me && !p.keeper) near = Math.min(near, Math.max(Math.abs(p.c - owner.c), Math.abs(p.r - owner.r)));
  return near === 1 ? 0.2 : -0.03 * near;
}

/** Fast ordering guess used to pick which moves are worth exploring. */
function guess(s, me, left) {
  const b = s.ball, owner = b.ownerId === null ? null : s.players[b.ownerId];
  let v = shape(s, me);
  if (owner && owner.team === me) v += (left > 0 ? 0.8 : 0.25) * shotChance(s, b.x, b.z, me);
  else if (owner) {
    v -= 0.6 * shotChance(s, b.x, b.z, 1 - me);
    if (left > 0) for (const q of s.players) if (q.team === me && Math.max(Math.abs(q.c - owner.c), Math.abs(q.r - owner.r)) === 1) { v += 0.12; break; }
  } else v -= 0.4 * shotChance(s, b.x, b.z, 1 - me);
  return v;
}

// ---------- search ----------
const keyOf = (s, left) => {
  let k = '' + left;
  for (const p of s.players) k += String.fromCharCode(48 + p.r * COLS + p.c + (p.moved ? 100 : 0));
  return k + (s.ball.ownerId ?? '-') + ((s.ball.x * 20) | 0) + ',' + ((s.ball.z * 20) | 0);
};

/** Group stand-in results that end the same way, so each group is searched once. */
function outcomes(s, me, rolls) {
  const groups = new Map();
  for (const run of rolls) {
    const t = cloneState(s), res = run(t);
    let k, v = null;
    if (res.goalSide) { v = res.goalSide === attackDir(me) ? K.goal : -K.goal; k = 'g' + v; }
    else {
      const got = settle(t, res);
      k = got ? 'p' + got.id : 'l' + Math.round(t.ball.x / 1.2) + ',' + Math.round(t.ball.z / 1.2);
    }
    const g = groups.get(k);
    if (g) g.n++; else groups.set(k, { n: 1, v, s: t });
  }
  return [...groups.values()].map((g) => ({ ...g, w: g.n / rolls.length }));
}

function kickOutcomes(s, p, me, c, r) {
  const aim = aimKick(s.ball, c, r), stop = kickStoppers(s, p, c, r);
  return outcomes(s, me, (aim.shot ? SHOTS : FAN).map((d) => () =>
    roll(kickRoll(s.ball, aim, { along: d.along * aim.radius, side: d.side * aim.radius }), stop, false, DT)));
}

function options(s, me, left) {
  const list = [], owner = s.ball.ownerId === null ? null : s.players[s.ball.ownerId];
  const runs = [];
  for (const p of s.players) {
    if (p.team !== me) continue;
    if (!p.moved) for (const n of reachable(s, p)) {
      const t = cloneState(s);
      runTo(t, t.players[p.id], n);
      runs.push({ action: { type: 'move', id: p.id, c: n.c, r: n.r }, s: t, rank: guess(t, me, left - 1 + spare) });
    }
    if (owner && owner.team !== me && canTackle(s, p.id) !== null)
      list.push({ action: { type: 'tackle', id: p.id }, out: outcomes(s, me, POKES.map((u) => () =>
        roll(tackleRoll(s, p, owner, u), tackleStoppers(s, p, owner), false, DT))) });
  }
  runs.sort((a, b) => b.rank - a.rank);
  // keep variety: no single player fills the shortlist
  const count = {}, width = K.width[left];
  let kept = 0;
  for (const m of runs) {
    if (kept >= width) break;
    const n = (count[m.action.id] = (count[m.action.id] || 0) + 1);
    if (n > Math.ceil(width / 2)) continue;
    list.push(m); kept++;
  }
  if (owner && owner.team === me) {
    const { x, z } = s.ball;
    if (shotChance(s, x, z, me) > 0.04) for (let r = 2; r <= 4; r++) {
      const out = kickOutcomes(s, owner, me, goalCol(me), r);
      if (out.some((g) => g.v > 0 && g.w >= K.minShot)) list.push({ action: { type: 'kick', id: owner.id, c: goalCol(me), r }, out });
    }
    const spots = [], dir = attackDir(me);
    for (const q of s.players) {
      if (q.team !== me || q === owner) continue;
      for (const [dc, dr] of [[0, 0], [dir, 0], [dir, 1], [dir, -1], [2 * dir, 0]]) {
        const c = q.c + dc, r = q.r + dr;
        if (c < 0 || c >= COLS || r < 0 || r > 6 || (c === owner.c && r === owner.r)) continue;
        const ok = passChance(s, x, z, tileX(c), tileZ(r), me);
        if (ok < 0.35) continue;
        const lead = Math.abs(dc) + Math.abs(dr);
        if (lead && (q.moved || q.keeper || left < 2)) continue;
        spots.push({ c, r, rank: ok * (0.3 + 0.03 * (tileX(c) * dir + HALF) + 0.5 * shotChance(s, tileX(c), tileZ(r), me)) - 0.02 * lead });
      }
    }
    spots.sort((a, b) => b.rank - a.rank);
    for (const t of spots.slice(0, K.passes))
      list.push({ action: { type: 'kick', id: owner.id, c: t.c, r: t.r }, out: kickOutcomes(s, owner, me, t.c, t.r) });
  }
  return list.sort((a, b) => (a.out ? 0 : 1) - (b.out ? 0 : 1));   // ball actions first, in case the budget runs out
}

function search(s, me, left, memo, root) {
  const key = keyOf(s, left), hit = memo.get(key);
  if (hit !== undefined && !root) return hit;
  let best = endValue(s, me) + (spare > 0 && left === 0 ? momentum(s, me) : 0), action = { type: 'end' };
  if (left > 0 && (root || memo.size < K.budget)) for (const o of options(s, me, left)) {
    let v = 0;
    if (o.out) for (const g of o.out) v += g.w * (g.v !== null ? g.v : search(g.s, me, left - 1, memo));
    else v = search(o.s, me, left - 1, memo);
    if (root) v += K.noise * taste(s, o.action);
    if (v > best + 1e-6) { best = v; action = o.action; }
  }
  memo.set(key, best);
  return root ? action : best;
}

/** Per-match quirk, independent of the ball RNG. */
function taste(s, a) {
  let h = Math.imul((s.seed | 0) + 77, 2654435761) ^ Math.imul(s.round * 64 + a.id * 7 + (a.c ?? 0) * 131 + (a.r ?? 0) * 977, 1597334677);
  h ^= h >>> 15; h = Math.imul(h, 2246822519); h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
}

/** level: 'easy' | 'normal' | 'hard' (default) */
export function chooseAction(state, level = 'hard') {
  if (state.over) return { type: 'end' };
  K = { ...AI, ...LEVELS[level] };
  const depth = Math.min(state.actionsLeft, K.depth);
  spare = state.actionsLeft - depth;
  return search(state, state.team, depth, new Map(), true);
}
