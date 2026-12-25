// Pure rules. State is plain JSON; apply() never mutates its input.
import { COLS, ROWS, MATCH, PLAYER, KEEPER, TACKLE, FORMATION, tileX, tileZ } from './config.js';
import { aimKick, driftFrom, driftFan, kickRoll, roll, WALL_X, WALL_Z } from './ball.js';
import { next } from './rng.js';

const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
const FAN = driftFan(48);
const NO_DRIFT = { along: 0, side: 0 };

// ---------- state ----------
export function createGame({ seed = 1 } = {}) {
  const state = {
    round: 1, team: 0, actionsLeft: MATCH.actions, score: [0, 0], over: null,
    players: [], ball: { x: 0, z: 0, ownerId: null }, seed: seed | 0, rng: seed | 0,
  };
  for (let team = 0; team < 2; team++)
    for (let i = 0; i < 4; i++) state.players.push({ id: team * 4 + i, team, keeper: i === 0, c: 0, r: 0, moved: false });
  kickOff(state, 0);
  return state;
}

export const cloneState = (s) => ({
  ...s, score: [s.score[0], s.score[1]], over: s.over && { ...s.over },
  players: s.players.map((p) => ({ id: p.id, team: p.team, keeper: p.keeper, c: p.c, r: p.r, moved: p.moved })),
  ball: { x: s.ball.x, z: s.ball.z, ownerId: s.ball.ownerId },
});

export const getPlayer = (s, id) => s.players[id];
export const attackDir = (team) => (team === 0 ? 1 : -1);
export const goalCol = (team) => (team === 0 ? COLS : -1);     // column of the goal this team shoots at

function kickOff(s, withBall) {
  const pick = (list) => list[Math.floor(next(s) * list.length)];
  const attack = pick(FORMATION.attack), defend = pick(FORMATION.defend);
  for (const p of s.players) {
    const [c, r] = (p.team === withBall ? attack : defend)[p.id % 4];
    p.c = p.team === 0 ? c : COLS - 1 - c; p.r = r; p.moved = false;
  }
  const taker = s.players[withBall * 4 + 3];
  s.ball = { x: tileX(taker.c) + attackDir(withBall) * PLAYER.feet, z: tileZ(taker.r), ownerId: taker.id };
}

const active = (s, id) => {
  const p = s.players[id];
  return p && !s.over && s.actionsLeft > 0 && p.team === s.team ? p : null;
};

// ---------- moving ----------
const inKeeperZone = (team, c, r) =>
  r >= KEEPER.rMin && r <= KEEPER.rMax && (team === 0 ? c < KEEPER.depth : c >= COLS - KEEPER.depth);

const inReach = (b, c, r) => {
  const dx = b.x - tileX(c), dz = b.z - tileZ(r);
  return dx * dx + dz * dz <= PLAYER.reach * PLAYER.reach;
};

/** Everywhere a player could run, ignoring whose turn it is. Routes that collect a loose ball are preferred. */
export function reachable(s, p, steps = PLAYER.steps) {
  const taken = new Uint8Array(COLS * ROWS);
  for (const q of s.players) if (q !== p) taken[q.r * COLS + q.c] = 1;
  const loose = s.ball.ownerId === null;
  const start = { c: p.c, r: p.r, n: 0, prev: null, ball: false };
  const seen = new Uint8Array(COLS * ROWS * 2);
  seen[p.r * COLS + p.c] = 1;
  const queue = [start], best = new Map();
  for (let i = 0; i < queue.length; i++) {
    const at = queue[i];
    if (at.n === steps) continue;
    for (const [dc, dr] of DIRS) {
      const c = at.c + dc, r = at.r + dr;
      if (c < 0 || r < 0 || c >= COLS || r >= ROWS || taken[r * COLS + c]) continue;
      if (p.keeper && !inKeeperZone(p.team, c, r)) continue;
      if (dc && dr && (taken[at.r * COLS + c] || taken[r * COLS + at.c])) continue;
      const ball = at.ball || (loose && inReach(s.ball, c, r));
      const k = r * COLS + c + (ball ? COLS * ROWS : 0);
      if (seen[k]) continue;
      seen[k] = 1;
      const node = { c, r, n: at.n + 1, prev: at, ball };
      queue.push(node);
      if (c === p.c && r === p.r) continue;
      const cell = r * COLS + c, old = best.get(cell);
      if (!old || (ball && !old.ball)) best.set(cell, node);
    }
  }
  return [...best.values()];
}

const pathOf = (node) => {
  const path = [];
  for (let n = node; n; n = n.prev) path.unshift({ c: n.c, r: n.r });
  return path;
};

/** [{c, r, path, ball}] path starts at the player's own tile; ball: this run collects a loose ball. */
export function legalMoves(s, id) {
  const p = active(s, id);
  if (!p || p.moved) return [];
  return reachable(s, p).map((n) => ({ c: n.c, r: n.r, path: pathOf(n), ball: n.ball }));
}

/** Mutates s. Returns the step index at which a loose ball was collected, or -1. */
export function runTo(s, p, node) {
  let pickup = -1;
  if (node.ball) { for (let n = node; n && n.ball; n = n.prev) pickup = n.n; s.ball.ownerId = p.id; }
  const from = node.prev;
  p.moved = true; p.c = node.c; p.r = node.r;
  if (s.ball.ownerId === p.id) {
    const dc = node.c - from.c, dr = node.r - from.r, l = Math.hypot(dc, dr) || 1;
    s.ball.x = tileX(p.c) + (dc / l) * PLAYER.feet; s.ball.z = tileZ(p.r) + (dr / l) * PLAYER.feet;
  }
  return pickup;
}

// ---------- ball ----------
const opponentsOf = (s, team) => s.players.filter((p) => p.team !== team);

function control(s, p) {
  const cx = tileX(p.c), cz = tileZ(p.r), dx = s.ball.x - cx, dz = s.ball.z - cz;
  const k = Math.min(1, PLAYER.feet / (Math.hypot(dx, dz) || 1));
  s.ball = { x: cx + dx * k, z: cz + dz * k, ownerId: p.id };
}

/** Nearest player in reach of a resting ball; a dead tie goes to the team in turn. */
function claimant(s) {
  let best = null, bestD = PLAYER.reach;
  for (const p of s.players) {
    const d = Math.hypot(s.ball.x - tileX(p.c), s.ball.z - tileZ(p.r));
    if (d > PLAYER.reach) continue;
    if (!best || d < bestD - 1e-9 || (d < bestD + 1e-9 && p.team === s.team && best.team !== s.team)) { best = p; bestD = d; }
  }
  return best;
}

/** Mutates s.ball to where a finished roll leaves it. Returns the player now on the ball, or null. */
export function settle(s, res) {
  s.ball = { x: res.x, z: res.z, ownerId: null };
  if (res.goalSide) return null;
  const p = res.stoppedBy !== null ? s.players[res.stoppedBy] : claimant(s);
  if (p) control(s, p);
  return p;
}

/** Who stops this kick on contact: opponents always, a team-mate only on the target tile. */
export function kickStoppers(s, p, c, r) {
  const list = opponentsOf(s, p.team);
  const mate = s.players.find((q) => q.team === p.team && q !== p && q.c === c && q.r === r);
  if (mate) list.push(mate);
  return list;
}

function validTarget(p, c, r) {
  if (!Number.isInteger(c) || !Number.isInteger(r)) return false;
  if (c === goalCol(p.team)) return r >= 2 && r <= 4;
  return c >= 0 && c < COLS && r >= 0 && r < ROWS && !(c === p.c && r === p.r);
}

export const canKick = (s, id) => !!active(s, id) && s.ball.ownerId === id;

/**
 * What a kick would do, without touching the RNG. An untouched ball always settles inside the disc.
 * Extra: chance = share of outcomes that score (at goal) or don't go to an opponent (pass); stop = where the first blocker meets it.
 */
export function previewKick(s, id, { c, r }) {
  const p = s.players[id];
  if (!canKick(s, id) || !validTarget(p, c, r)) return null;
  const aim = aimKick(s.ball, c, r), stoppers = kickStoppers(s, p, c, r);
  const straight = roll(kickRoll(s.ball, aim, NO_DRIFT), [], true);
  const met = roll(kickRoll(s.ball, aim, NO_DRIFT), stoppers);
  const isOpp = (q) => q !== null && s.players[q].team !== p.team;
  let good = 0;
  const lost = new Map();
  for (const d of FAN) {
    const res = roll(kickRoll(s.ball, aim, { along: d.along * aim.radius, side: d.side * aim.radius }), stoppers);
    const probe = { players: s.players, ball: null, team: s.team };
    const got = settle(probe, res);
    if (got && got.team !== p.team) lost.set(got.id, (lost.get(got.id) || 0) + 1);
    else if (!aim.shot || res.goalSide) good++;
  }
  let blockerId = isOpp(met.stoppedBy) ? met.stoppedBy : null;
  if (blockerId === null) for (const [q, n] of lost) if (blockerId === null || n > lost.get(blockerId)) blockerId = q;
  // at goal the drawn line ends at the goal line, where the disc sits
  let path = straight.path;
  if (aim.shot && aim.reaches) path = path.filter((q) => Math.abs(q.x) <= WALL_X).concat({ x: aim.x, z: aim.z });
  return {
    x: aim.x, z: aim.z, radius: aim.radius, path: path.map((q) => ({ x: q.x, z: q.z })),
    risk: blockerId === null ? 'clear' : 'contested', blockerId,
    onGoal: aim.shot && aim.reaches, chance: good / FAN.length,
    stop: isOpp(met.stoppedBy) ? { x: met.x, z: met.z } : null,
  };
}

// ---------- tackling ----------
export function canTackle(s, id) {
  const p = active(s, id), o = s.ball.ownerId === null ? null : s.players[s.ball.ownerId];
  if (!p || !o || o.team === p.team) return null;
  if (Math.max(Math.abs(p.c - o.c), Math.abs(p.r - o.r)) !== 1) return null;
  return o.id;
}

/** Ball is poked past the carrier, turning along the wall when there is no room behind. u: 3 uniform numbers. */
export function tackleRoll(s, p, o, [u1, u2, u3]) {
  const ox = tileX(o.c), oz = tileZ(o.r);
  const away = Math.atan2(o.r - p.r, o.c - p.c) + (u1 - 0.5) * 2 * TACKLE.wobble;
  const d = TACKLE.min + (TACKLE.max - TACKLE.min) * u2, turn = u3 < 0.5 ? 1 : -1;
  let ex = ox, ez = oz;
  for (let i = 0; i <= 18; i++) {
    const a = away + turn * (i % 2 ? 1 : -1) * Math.ceil(i / 2) * (Math.PI / 12);
    ex = ox + Math.cos(a) * d; ez = oz + Math.sin(a) * d;
    if (Math.abs(ex) <= WALL_X - 0.02 && Math.abs(ez) <= WALL_Z - 0.02) break;
  }
  const dx = ex - s.ball.x, dz = ez - s.ball.z, len = Math.hypot(dx, dz);
  return { x: s.ball.x, z: s.ball.z, dx: dx / len, dz: dz / len, len, bendAt: len, side: 0, decel: 5 };
}
export const tackleStoppers = (s, p, o) => s.players.filter((q) => q.team !== p.team && q !== o);

// ---------- turn flow ----------
function endTurn(s, events) {
  if (s.team === 1 && s.round >= MATCH.rounds) return finish(s, events);
  if (s.team === 1) s.round++;
  s.team = 1 - s.team; s.actionsLeft = MATCH.actions;
  for (const p of s.players) p.moved = false;
  events.push({ type: 'turn', team: s.team, round: s.round });
}

function finish(s, events) {
  const [a, b] = s.score;
  s.over = { winner: a === b ? null : a > b ? 0 : 1 };
  s.actionsLeft = 0;
  events.push({ type: 'over', winner: s.over.winner });
}

function goal(s, team, scorerId, events) {
  s.score[team]++;
  events.push({ type: 'goal', team, scorerId });
  if (s.score[team] >= MATCH.goalsToWin || (s.team === 1 && s.round >= MATCH.rounds)) return finish(s, events);
  kickOff(s, 1 - team);
  events.push({ type: 'reset' });
  endTurn(s, events);
}

const refuse = (state, why) => ({ state, events: [], error: why });

/** -> {state, events}. An illegal action returns the same state, no events and an `error`. */
export function apply(state, action) {
  if (state.over) return refuse(state, 'match over');
  const s = cloneState(state), events = [];
  if (action.type === 'end') { endTurn(s, events); return { state: s, events }; }
  const p = active(s, action.id);
  if (!p) return refuse(state, 'not your player');

  if (action.type === 'move') {
    const node = p.moved ? null : reachable(s, p).find((n) => n.c === action.c && n.r === action.r);
    if (!node) return refuse(state, 'cannot move there');
    const carrying = s.ball.ownerId === p.id, pickup = runTo(s, p, node);
    events.push({ type: 'move', id: p.id, path: pathOf(node), carrying, pickup });
    if (pickup >= 0) events.push({ type: 'control', id: p.id, x: s.ball.x, z: s.ball.z });
  } else if (action.type === 'kick') {
    if (!canKick(s, p.id) || !validTarget(p, action.c, action.r)) return refuse(state, 'cannot kick there');
    const aim = aimKick(s.ball, action.c, action.r);
    const res = roll(kickRoll(s.ball, aim, driftFrom(next(s), next(s), aim.radius)), kickStoppers(s, p, action.c, action.r), true);
    finishRoll(s, res, { type: 'kick', id: p.id, shot: aim.shot, path: res.path }, p, events);
  } else if (action.type === 'tackle') {
    const target = canTackle(s, p.id);
    if (target === null) return refuse(state, 'nobody to tackle');
    const o = s.players[target];
    const res = roll(tackleRoll(s, p, o, [next(s), next(s), next(s)]), tackleStoppers(s, p, o), true);
    finishRoll(s, res, { type: 'tackle', id: p.id, targetId: target, path: res.path }, p, events);
  } else return refuse(state, 'unknown action');

  if (events.some((e) => e.type === 'goal')) return { state: s, events };
  if (--s.actionsLeft === 0) endTurn(s, events);
  return { state: s, events };
}

function finishRoll(s, res, event, by, events) {
  const last = res.path[res.path.length - 1];
  event.end = { x: last.x, z: last.z };
  events.push(event);
  const got = settle(s, res);
  if (res.goalSide) return goal(s, res.goalSide > 0 ? 0 : 1, by.id, events);
  if (res.stoppedBy !== null && got.team !== by.team) events.push({ type: got.keeper ? 'save' : 'block', id: got.id });
  if (got) events.push({ type: 'control', id: got.id, x: s.ball.x, z: s.ball.z });
}
