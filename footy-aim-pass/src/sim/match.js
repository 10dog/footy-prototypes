import { BALL, DT, GOAL, KEEPER, KICK, MARK, MOVE, PACE, PITCH, TACKLE, TOUCH, TURN } from './config.js';
import { applyKick, ballStatus, createBall, stepBall, traceBall } from './ball.js';
import { attackDir, coast, keeperSpot, predictReceiver, predictRun, steer, timeTo } from './movement.js';
import { createRng } from './rng.js';

export { predictReceiver, predictRun };

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const smooth = (t) => t * t * (3 - 2 * t);

// Attack toward +x; mirrored for team 1. [keeper, then three outfielders]
const KICKING = [[-20.6, 0], [-0.5, 0], [-4.5, -7.5], [-4.5, 7.5]];
const WAITING = [[-20.6, 0], [-5, -4.5], [-5, 4.5], [-10, 0]];

export const ownBox = (p, x = p.x, z = p.z) =>
  Math.abs(-attackDir(p.team) * PITCH.hx - x) < GOAL.boxX && Math.abs(z) < GOAL.boxZ;

export function createMatch({ seed = 1 } = {}) {
  const rng = createRng(seed);
  let events = [];
  let plans = [null, null];
  let acc = 0;

  // Resolution scratch, deliberately kept off `state` so no AI can peek.
  let flight = null; // the last kick, until somebody controls it
  let path = null, pathAt = 0, pathDelay = [0, 0];
  let chasers = [null, null], thinkIn = 0;
  let contest = {}, controlledAt = -9;
  let lastTouch = 0, clock = 0;
  let reset = null; // players being walked to restart spots
  let outAt = null;

  const players = [];
  for (let i = 0; i < 8; i++) {
    const team = i < 4 ? 0 : 1;
    players.push({
      id: i, team, keeper: i % 4 === 0, num: i % 4 === 0 ? 1 : [0, 9, 7, 11][i % 4],
      x: 0, z: 0, vx: 0, vz: 0, heading: 0, run: null, action: 'idle', actionT: 0,
      mark: null, arrived: false, auto: false, beaten: false, touchCd: 0, stun: 0, stride: 0, react: KEEPER.react, span: KEEPER.reach,
    });
  }
  const state = {
    phase: 'plan', turn: 1, maxTurns: TURN.count, score: [0, 0], possession: 0,
    passStreak: [0, 0], bestStreak: [0, 0], turnT: 0, winner: null,
    restart: null, // {kind:'kickoff'|'kickin'|'corner'|'goalkick', team} while/after a restart
    scorerId: null, keeperHold: 0, ball: createBall(), players,
  };

  const emit = (type, data = {}) => events.push({ type, t: state.turnT, ...data });
  const act = (p, action) => { if (p.action !== action) { p.action = action; p.actionT = 0; } };
  const owner = () => (state.ball.ownerId === null ? null : players[state.ball.ownerId]);

  function kickoffSpots(team) {
    const spots = {};
    for (const p of players) {
      const s = attackDir(p.team);
      const [x, z] = (p.team === team ? KICKING : WAITING)[p.id % 4];
      spots[p.id] = { x: x * s, z: z * s, heading: s > 0 ? 0 : Math.PI };
    }
    return { spots, ball: { x: 0, z: 0 }, taker: team * 4 + 1 };
  }

  function placeNow({ spots, ball, taker }) {
    for (const p of players) Object.assign(p, spots[p.id], { vx: 0, vz: 0, run: null });
    Object.assign(state.ball, createBall(ball.x, ball.z));
    giveBall(players[taker], true);
  }

  function giveBall(p, quiet = false) {
    const b = state.ball;
    b.ownerId = p.id;
    b.vy = b.spin = b.chip = 0;
    state.possession = p.team;
    lastTouch = p.team;
    flight = path = null;
    chasers = [null, null];
    contest = {};
    controlledAt = clock;
    p.stun = 0;
    if (!quiet) act(p, 'control');
  }

  function setPath(delays) {
    path = traceBall(state.ball, { seconds: 3.6, every: 4 });
    pathAt = clock;
    pathDelay = delays;
    chasers = [null, null];
    thinkIn = 0;
    const last = path.points[path.points.length - 1];
    path.onTarget = path.result === 'goal' ? Math.sign(last.x) : 0;
    // How well the keeper reads this one. Placement beats him more often than luck does.
    const k = players[path.onTarget > 0 ? 4 : 0];
    k.react = KEEPER.react;
    k.span = KEEPER.reach;
    if (path.onTarget) {
      k.react += rng() * KEEPER.reactSpread + Math.abs(state.ball.spin) * KEEPER.foxed;
      k.span -= rng() * KEEPER.spanSpread;
    }
  }

  // ---------------------------------------------------------------- planning
  function setPlan(team, plan) { plans[team] = plan || null; }

  function beginTurn() {
    if (state.phase !== 'plan') return false;
    state.phase = 'resolve';
    state.turnT = 0;
    state.restart = null;
    thinkIn = 0;
    const carrier = owner();
    for (const p of players) {
      p.arrived = p.beaten = p.auto = false;
      p.mark = null;
      const target = plans[p.team]?.runs?.[p.id];
      if (target) p.run = { x: clamp(target.x, -PITCH.hx, PITCH.hx), z: clamp(target.z, -PITCH.hz, PITCH.hz) };
      // Sent onto an opponent: stay with that man rather than run to a spot.
      if (target && !p.keeper && carrier?.team !== p.team) p.mark = manAt(p.team, p.run);
    }
    const kick = carrier && plans[carrier.team]?.kick;
    if (kick) doKick(carrier, kick);
    else if (!carrier) setPath([0, 0]);
    plans = [null, null];
    return true;
  }

  function manAt(team, at) {
    let best = null, near = MARK.snap;
    for (const o of players) {
      const d = dist(o, at);
      if (o.team !== team && (!o.keeper || state.keeperHold >= KEEPER.holdTurns) && d < near) { near = d; best = o.id; }
    }
    return best;
  }

  function doKick(p, kick) {
    applyKick(state.ball, kick);
    state.possession = null;
    p.touchCd = KICK.selfCooldown;
    p.action = 'kick';
    p.actionT = 0;
    lastTouch = p.team;
    contest = {};
    setPath([TOUCH.mateDelay, TOUCH.oppDelay]);
    if (p.team === 1) pathDelay.reverse();
    const shot = path.onTarget === attackDir(p.team) || aimsAtGoal(p.team);
    const kind = shot ? 'shot' : kick.loft > 0.3 ? 'chip' : 'pass';
    flight = { team: p.team, kicker: p.id, kind };
    emit('kick', { team: p.team, playerId: p.id, kind, power: kick.power, loft: kick.loft, spin: kick.spin });
  }

  function aimsAtGoal(team) {
    const end = path.points[path.points.length - 1], start = path.points[0];
    const gx = attackDir(team) * PITCH.hx;
    return path.result === 'out' && Math.abs(end.x - gx) < 0.5 && Math.abs(end.z) < GOAL.hw + 1.5 && Math.abs(start.x - gx) < 24;
  }

  // -------------------------------------------------------- reading the flight
  // Distance from a point to the line of his run: how far he'd have to break it.
  function offRun(p, x, z) {
    if (p.mark !== null) return Math.hypot(x - p.x, z - p.z);
    const r = p.run && !p.arrived ? p.run : p;
    const dx = r.x - p.x, dz = r.z - p.z, len2 = dx * dx + dz * dz;
    const k = len2 > 0 ? clamp(((x - p.x) * dx + (z - p.z) * dz) / len2, 0, 1) : 0;
    return Math.hypot(x - p.x - dx * k, z - p.z - dz * k);
  }

  function findIntercept(p, limit, mate) {
    const now = clock - pathAt;
    const top = p.keeper ? MOVE.keeperV : MOVE.maxV;
    const high = p.keeper && ownBox(p) ? KEEPER.reach + 1 : TOUCH.height - 0.15;
    const pts = path.points;
    let best = null;
    for (let i = 0; i < pts.length; i++) {
      const q = pts[i], left = q.t - now, last = i === pts.length - 1;
      if (left <= 0 && !last) continue;
      if (q.y > high || Math.abs(q.x) > PITCH.hx || Math.abs(q.z) > PITCH.hz) continue;
      const need = timeTo(p, q.x, q.z, TOUCH.stretch, top);
      const resting = last && q.v < 0.5;
      if (need > left && !resting) continue;
      const off = offRun(p, q.x, q.z);
      if (off > limit) continue;
      const wait = Math.max(left, need), hot = Math.max(0, q.v - TOUCH.clean + 2) * 0.12;
      // Defenders want it now. A team-mate would rather take it in his stride,
      // unless hanging about lets somebody nip in.
      const cost = mate && flight ? wait * 0.8 + off * 0.3 + hot + (beaten(p, q, wait) ? 1 : 0) : wait + off * 0.14 + hot;
      if (!best || cost < best.cost) best = { x: q.x, z: q.z, at: pathAt + q.t, cost, resting };
    }
    return best;
  }

  function beaten(p, q, wait) {
    const lag = Math.max(0, TOUCH.oppDelay - (clock - pathAt));
    return players.some((o) => o.team !== p.team && timeTo(o, q.x, q.z, TOUCH.stretch) + lag < wait + 0.1);
  }

  function think() {
    const since = clock - pathAt;
    for (const team of [0, 1]) {
      if (since < pathDelay[team]) continue;
      const mate = !flight || flight.team === team;
      const limit = (mate ? TOUCH.mateAssist : TOUCH.oppAssist) + TOUCH.looseGrow * Math.max(0, since - (flight ? 0.9 : 0));
      let best = null;
      for (const p of players) {
        if (p.team !== team || p.stun > 0 || p.touchCd > 0.25) continue;
        if (p.keeper && path.onTarget === -attackDir(team)) continue; // he's saving, not collecting
        const hit = findIntercept(p, p.keeper ? Math.min(limit, 4) : limit, mate);
        if (!hit) continue;
        if (chasers[team]?.id === p.id) hit.cost -= 0.15;
        if (!best || hit.cost < best.cost) best = { id: p.id, ...hit };
      }
      chasers[team] = best;
    }
  }

  // ------------------------------------------------------------------ running
  function movePlayer(p, dt) {
    p.touchCd = Math.max(0, p.touchCd - dt);
    p.actionT += dt;
    const b = state.ball, carrier = owner();
    if (p.stun > 0) {
      p.stun -= dt;
      steer(p, p.x, p.z, dt, { accel: MOVE.accel * 0.6 });
      return;
    }
    const chase = chasers[p.team];
    let running = true;
    if (p.keeper && b.ownerId === null && tryDive(p, dt)) return;
    if (chase && chase.id === p.id && b.ownerId === null) {
      const left = chase.at - clock;
      steer(p, chase.x, chase.z, dt, {
        maxV: p.keeper ? MOVE.keeperV : MOVE.maxV,
        arriveT: chase.resting && left < 0.3 ? null : Math.max(left, 0.05), face: b,
      });
    } else if (p.mark !== null && carrier?.team !== p.team && (state.turnT > MARK.lag || p.mark === carrier?.id)) {
      const man = players[p.mark];
      if (man === carrier) {
        const lead = clamp(dist(p, man) / 12, 0, 0.4);
        steer(p, b.x + man.vx * lead, b.z + man.vz * lead, dt, { face: b });
      } else {
        const gx = -attackDir(p.team) * PITCH.hx;
        const g = Math.hypot(gx - man.x, man.z) || 1, k = dist(b, man) || 1;
        steer(p, man.x + ((gx - man.x) / g) * MARK.goalSide + ((b.x - man.x) / k) * MARK.ballSide,
          man.z - (man.z / g) * MARK.goalSide + ((b.z - man.z) / k) * MARK.ballSide, dt, { face: b });
      }
    } else if (p.run && !p.arrived) {
      const maxV = p.keeper ? MOVE.keeperV : b.ownerId === p.id ? MOVE.dribbleV : MOVE.maxV;
      if (steer(p, p.run.x, p.run.z, dt, { maxV, face: b }) < 0.35) p.arrived = true;
    } else if (p.keeper && !p.run) {
      const s = b.ownerId === p.id ? p : keeperSpot(p.team, b);
      steer(p, s.x, s.z, dt, { maxV: MOVE.keeperV, face: b });
    } else if (carrier && carrier.team !== p.team && !p.keeper && dist(p, carrier) < 2.4 && !p.run) {
      steer(p, b.x, b.z, dt, { maxV: MOVE.maxV * 0.75, face: b }); // jockey: nobody just watches him go by
    } else {
      coast(p, dt, b);
      running = false;
    }
    const speed = Math.hypot(p.vx, p.vz);
    p.stride += speed * dt;
    const held = { kick: 0.35, control: 0.25, tackle: 0.4, dive: 0.7, celebrate: 9 }[p.action] || 0;
    if (p.actionT >= held) act(p, running && speed > 0.5 ? 'run' : speed > 0.8 ? 'run' : 'idle');
  }

  function tryDive(p, dt) {
    if (!path || path.onTarget !== -attackDir(p.team)) return false;
    const now = clock - pathAt;
    if (now < p.react) return false;
    let best = null;
    for (const q of path.points) {
      const left = q.t - now;
      if (left < 0 || Math.abs(q.x) > PITCH.hx || q.y > TOUCH.keeperHeight + 0.3) continue;
      if (Math.abs(q.x - p.x) > 4) continue;
      const need = timeTo(p, q.x, q.z, KEEPER.reach * 0.6, KEEPER.diveV, KEEPER.diveAccel);
      const late = Math.max(0, need - left) * 3 + dist(p, q) * 0.12;
      if (!best || late < best.late) best = { x: q.x, z: q.z, left, late };
    }
    if (!best) return false;
    steer(p, best.x, best.z, dt, { maxV: KEEPER.diveV, accel: KEEPER.diveAccel, arriveT: Math.max(0.04, best.left * 0.8), face: state.ball });
    if (best.left < 0.45 && dist(p, best) > 0.7) {
      if (p.action !== 'dive') { act(p, 'dive'); p.diveSide = Math.sign(best.z - p.z) || 1; }
    } else if (p.action !== 'dive') act(p, 'run');
    return true;
  }

  function separate() {
    for (let i = 0; i < 8; i++) for (let j = i + 1; j < 8; j++) {
      const a = players[i], b = players[j];
      const dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz) || 0.01, min = MOVE.body * 2;
      if (d >= min) continue;
      const nx = dx / d, nz = dz / d, push = (min - d) * 0.25;
      a.x -= nx * push; a.z -= nz * push; b.x += nx * push; b.z += nz * push;
      const closing = (a.vx - b.vx) * nx + (a.vz - b.vz) * nz;
      if (closing > 0) {
        const k = closing * 0.3;
        a.vx -= nx * k; a.vz -= nz * k; b.vx += nx * k; b.vz += nz * k;
      }
    }
  }

  // ------------------------------------------------------------------ touches
  function carryBall(p, dt) {
    const b = state.ball, s = Math.hypot(p.vx, p.vz);
    // Little pushes in front as he strides; rests at his toe when still.
    const ahead = 0.5 + Math.min(1, s / 5) * (0.16 + 0.14 * Math.sin(p.stride * 2.4));
    const k = Math.min(1, dt * 16);
    b.x += p.vx * dt; b.z += p.vz * dt;
    b.x += (p.x + Math.cos(p.heading) * ahead - b.x) * k;
    b.z += (p.z + Math.sin(p.heading) * ahead - b.z) * k;
    b.y += (BALL.r - b.y) * k;
    // A man in possession keeps it in play, however he is running.
    b.x = clamp(b.x, -PITCH.hx + 0.2, PITCH.hx - 0.2);
    b.z = clamp(b.z, -PITCH.hz + 0.2, PITCH.hz - 0.2);
    p.x = clamp(p.x, -PITCH.hx, PITCH.hx);
    p.z = clamp(p.z, -PITCH.hz, PITCH.hz);
    b.vx = p.vx; b.vz = p.vz; b.vy = 0;
  }

  function touches() {
    const b = state.ball;
    const near = players
      .map((p) => ({ p, d: Math.hypot(p.x - b.x, p.z - b.z) }))
      .filter((n) => n.d < 1.3 && n.p.touchCd <= 0 && n.p.stun <= 0)
      .sort((m, n) => m.d - n.d);
    for (const { p, d } of near) {
      const handles = p.keeper && ownBox(p, b.x, b.z);
      if (b.y - BALL.r > (handles ? TOUCH.keeperHeight : TOUCH.height)) continue;
      const rel = Math.hypot(b.vx - p.vx, b.vz - p.vz) + Math.abs(b.vy) * 0.2;
      if (handles) {
        const reacted = clock - pathAt >= (p.team === flight?.team ? 0 : p.react);
        // Harder to get a full hand to something quick or up in the corner.
        const reach = reacted ? p.span - clamp((rel - 14) / 60, 0, 0.2) - Math.max(0, b.y - 1.5) * 0.25 : TOUCH.body;
        if (d < reach) return keeperTouch(p, rel);
        continue;
      }
      const reacted = clock - pathAt >= pathDelay[p.team];
      const mine = chasers[p.team]?.id === p.id;
      // Letting it run across him to take it further on.
      const dummy = mine && flight?.team === p.team && chasers[p.team].at - clock > 0.35;
      const wants = (mine && !dummy) || (reacted && flight && flight.team !== p.team) || !flight;
      const body = d < TOUCH.body;
      if (!body && !(d < TOUCH.reach && wants && reacted && rel < TOUCH.clean)) continue;
      return rel < TOUCH.clean ? control(p) : rel < TOUCH.heavy ? heavyTouch(p) : ricochet(p, d);
    }
  }

  function control(p, saved = false) {
    const f = flight, from = f?.team;
    const other = 1 - p.team;
    if (f && f.team === p.team && f.kicker !== p.id) {
      state.passStreak[p.team]++;
      state.bestStreak[p.team] = Math.max(state.bestStreak[p.team], state.passStreak[p.team]);
      emit('pass', { team: p.team, playerId: p.id, fromId: f.kicker, kind: f.kind, streak: state.passStreak[p.team] });
      p.assist = f.kicker;
    } else p.assist = null;
    state.passStreak[other] = 0;
    giveBall(p);
    emit('control', { team: p.team, playerId: p.id });
    if (saved) emit('save', { team: p.team, playerId: p.id, held: true });
    else if (f && from !== p.team) emit('intercept', { team: p.team, playerId: p.id, kind: f.kind });
  }

  function keeperTouch(p, rel) {
    const b = state.ball, shot = path?.onTarget === -attackDir(p.team);
    if (rel < KEEPER.catchSpeed) return control(p, shot);
    const s = attackDir(p.team), v = Math.hypot(b.vx, b.vz);
    const side = Math.sign(b.z - p.z) || (rng() < 0.5 ? -1 : 1);
    b.vx = s * v * rng.range(0.14, 0.28);
    b.vz = side * v * rng.range(0.28, 0.42);
    b.vy = rng.range(1.5, 3.2);
    deflected(p, 0.4);
    if (shot) emit('save', { team: p.team, playerId: p.id, held: false });
  }

  function heavyTouch(p) {
    const b = state.ball;
    const a = rng.range(-0.35, 0.35), k = 0.3;
    const vx = b.vx * Math.cos(a) - b.vz * Math.sin(a), vz = b.vx * Math.sin(a) + b.vz * Math.cos(a);
    b.vx = vx * k + p.vx * 0.45;
    b.vz = vz * k + p.vz * 0.45;
    b.vy = Math.min(1.5, Math.abs(b.vy) * 0.3);
    act(p, 'control');
    deflected(p, 0.18);
    emit('touch', { team: p.team, playerId: p.id, heavy: true });
  }

  function ricochet(p, d) {
    const b = state.ball;
    const nx = d > 1e-3 ? (b.x - p.x) / d : -Math.sign(b.vx || 1), nz = d > 1e-3 ? (b.z - p.z) / d : 0;
    const vn = Math.min(0, b.vx * nx + b.vz * nz);
    b.vx = (b.vx - 1.7 * vn * nx) * 0.42;
    b.vz = (b.vz - 1.7 * vn * nz) * 0.42;
    b.vy = Math.abs(b.vy) * 0.3 + rng.range(0.4, 2.2);
    deflected(p, 0.3);
    emit('touch', { team: p.team, playerId: p.id, heavy: false });
  }

  function deflected(p, cooldown) {
    state.ball.spin *= 0.25;
    state.ball.chip = 0;
    p.touchCd = cooldown;
    lastTouch = p.team;
    setPath([0.12, 0.12]);
  }

  function contests(dt) {
    const o = owner(), b = state.ball;
    if (o.keeper && ownBox(o) && state.keeperHold < KEEPER.holdTurns) return;
    if (clock - controlledAt < TACKLE.grace) return;
    for (const p of players) {
      if (p.team === o.team || p.stun > 0 || p.beaten) continue;
      const dx = p.x - o.x, dz = p.z - o.z, d = Math.hypot(dx, dz) || 0.01;
      const facing = (Math.cos(o.heading) * dx + Math.sin(o.heading) * dz) / d;
      const on = Math.hypot(p.x - b.x, p.z - b.z) < TACKLE.range && facing > TACKLE.behind;
      contest[p.id] = clamp((contest[p.id] || 0) + (on ? dt : -dt * 1.5), 0, 1);
      if (contest[p.id] < TACKLE.time) continue;
      emit('tackle', { team: p.team, playerId: p.id, onId: o.id });
      state.passStreak[o.team] = 0;
      giveBall(p);
      act(p, 'tackle');
      p.assist = null;
      o.stun = TACKLE.stun;
      o.beaten = true; // no instant win-back: he gets another go next turn
      // Nick it and step away from him.
      const away = Math.hypot(p.x - o.x, p.z - o.z) || 1;
      p.run = { x: clamp(p.x + ((p.x - o.x) / away) * 2.5, -20, 20), z: clamp(p.z + ((p.z - o.z) / away) * 2.5, -12.5, 12.5) };
      p.arrived = false;
      p.mark = null;
      p.auto = true;
      emit('control', { team: p.team, playerId: p.id });
      return;
    }
  }

  // ------------------------------------------------------- goals and restarts
  function goalScored() {
    const team = state.ball.x > 0 ? 0 : 1;
    state.score[team]++;
    const kicker = flight ? players[flight.kicker] : null;
    const own = kicker ? kicker.team !== team : lastTouch !== team;
    state.scorerId = kicker && !own ? kicker.id : null;
    const assistId = !own && kicker && kicker.assist != null ? kicker.assist : null;
    emit('goal', { team, playerId: state.scorerId, assistId, own, score: [...state.score] });
    state.passStreak[0] = state.passStreak[1] = 0;
    state.possession = null;
    state.phase = 'goal';
    state.goalT = 0;
    chasers = [null, null];
    path = null;
    for (const p of players) {
      p.run = null;
      p.mark = null;
      if (p.team === team) act(p, 'celebrate');
    }
  }

  function goalStep(dt) {
    const b = state.ball;
    state.goalT += dt;
    if (reset) return walkReset(dt);
    stepBall(b, dt);
    const scorer = state.scorerId === null ? null : players[state.scorerId];
    for (const p of players) {
      p.actionT += dt;
      p.stride += Math.hypot(p.vx, p.vz) * dt;
      if (scorer && p.team === scorer.team && !p.keeper) {
        // Wheel away to the corner, mates pile after him.
        const s = attackDir(p.team), zs = Math.sign(scorer.z) || 1;
        const t = p === scorer ? { x: s * 17, z: zs * 11 } : { x: scorer.x - s * 1.4, z: scorer.z + (p.id % 2 ? 1.2 : -1.2) };
        steer(p, t.x, t.z, dt, { maxV: 5.5 });
      } else coast(p, dt);
    }
    separate();
    if (state.goalT < PACE.goal) return;
    if (Math.max(...state.score) >= TURN.goalsToWin || state.turn >= state.maxTurns) return finish();
    const team = b.x > 0 ? 1 : 0;
    startReset({ ...kickoffSpots(team), kind: 'kickoff', team }, PACE.reset);
  }

  function restartFromOut() {
    const b = state.ball, team = 1 - lastTouch;
    const endLine = Math.abs(b.x) > PITCH.hx + BALL.r * 0.5 && Math.abs(b.x) - PITCH.hx > Math.abs(b.z) - PITCH.hz;
    const sx = Math.sign(b.x) || 1, sz = Math.sign(b.z) || 1;
    let kind = 'kickin', spot = { x: clamp(b.x, -20.5, 20.5), z: sz * (PITCH.hz - 0.3) }, gap = 3;
    if (endLine) {
      if (sx === attackDir(team)) { kind = 'corner'; spot = { x: sx * (PITCH.hx - 0.6), z: sz * (PITCH.hz - 0.6) }; }
      else { kind = 'goalkick'; spot = { x: sx * (PITCH.hx - 3), z: 0 }; gap = 7; }
    }
    const mates = players.filter((p) => p.team === team && p.keeper === (kind === 'goalkick'));
    const taker = mates.sort((m, n) => dist(m, spot) - dist(n, spot))[0];
    const inward = kind === 'goalkick' ? { x: -sx, z: 0 } : kind === 'corner' ? { x: -sx * 0.3, z: -sz * 0.95 } : { x: 0, z: -sz };
    const spots = {};
    for (const p of players) {
      const to = { x: clamp(p.x, -21.5, 21.5), z: clamp(p.z, -13.5, 13.5), heading: Math.atan2(spot.z - p.z, spot.x - p.x) };
      if (p === taker) {
        to.x = spot.x - inward.x * 0.5;
        to.z = spot.z - inward.z * 0.5;
        to.heading = Math.atan2(inward.z, inward.x);
      } else if (p.team !== team && dist(to, spot) < gap) {
        // Straight back from the ball, but never off the pitch.
        let dx = to.x - spot.x, dz = to.z - spot.z;
        if (dx * inward.x + dz * inward.z < 0.5) { dx = inward.x; dz = inward.z; }
        const d = Math.hypot(dx, dz);
        to.x = clamp(spot.x + (dx / d) * gap, -21.5, 21.5);
        to.z = clamp(spot.z + (dz / d) * gap, -13.5, 13.5);
      }
      if (p.keeper && p !== taker) Object.assign(to, keeperSpot(p.team, spot));
      spots[p.id] = to;
    }
    startReset({ spots, ball: spot, taker: taker.id, kind, team }, PACE.restart);
  }

  function startReset(r, dur) {
    reset = { ...r, t: 0, dur, from: players.map((p) => ({ x: p.x, z: p.z })), ballFrom: { x: state.ball.x, y: state.ball.y, z: state.ball.z } };
    state.restart = { kind: r.kind, team: r.team };
    outAt = null;
  }

  // Everyone jogs to his restart spot; nothing on the pitch ever teleports.
  function walkReset(dt) {
    reset.t += dt;
    const k = smooth(Math.min(1, reset.t / reset.dur)), b = state.ball;
    for (const p of players) {
      const a = reset.from[p.id], c = reset.spots[p.id];
      const x = a.x + (c.x - a.x) * k, z = a.z + (c.z - a.z) * k;
      const moved = Math.hypot(x - p.x, z - p.z);
      p.stride += moved;
      p.actionT += dt;
      const going = Math.hypot(c.x - a.x, c.z - a.z) > 0.3 && k < 0.97;
      act(p, going ? 'run' : 'idle');
      p.heading = going ? Math.atan2(c.z - a.z, c.x - a.x) : c.heading;
      p.x = x; p.z = z; p.vx = p.vz = 0;
    }
    b.x = reset.ballFrom.x + (reset.ball.x - reset.ballFrom.x) * k;
    b.z = reset.ballFrom.z + (reset.ball.z - reset.ballFrom.z) * k;
    b.y = Math.max(BALL.r, reset.ballFrom.y * (1 - k));
    b.vx = b.vy = b.vz = 0;
    if (reset.t < reset.dur) return;
    const r = reset;
    reset = null;
    b.inNet = false;
    for (const p of players) {
      p.run = null;
      p.stun = p.touchCd = 0;
      p.assist = null;
    }
    giveBall(players[r.taker], true);
    endTurn();
  }

  // --------------------------------------------------------------------- turn
  function resolveStep(dt) {
    const b = state.ball;
    state.turnT += dt;
    if (reset) return walkReset(dt);
    if (b.ownerId === null) {
      const hit = stepBall(b, dt);
      if (hit) emit(hit, { x: b.x, y: b.y, z: b.z, speed: Math.hypot(b.vx, b.vz) });
      const status = outAt === null ? ballStatus(b) : null;
      if (status === 'goal') return goalScored();
      if (status === 'out') {
        outAt = state.turnT;
        chasers = [null, null];
        path = flight = null;
        state.passStreak[0] = state.passStreak[1] = 0;
        state.possession = null;
        emit('out', { team: 1 - lastTouch, x: b.x, z: b.z });
      }
      if (outAt === null && (thinkIn -= dt) <= 0) { think(); thinkIn = 0.05; }
    }
    for (const p of players) movePlayer(p, dt);
    separate();
    if (outAt !== null) {
      if (state.turnT - outAt >= PACE.out) restartFromOut();
      return;
    }
    const o = owner();
    if (o) { carryBall(o, dt); contests(dt); } else touches();

    if (state.turnT < TURN.min) return;
    if (owner() ? clock - controlledAt >= TURN.settle : state.turnT >= TURN.max || !flight || Math.hypot(b.vx, b.vz) + b.y < 0.6) endTurn();
  }

  function endTurn() {
    for (const p of players) if (p.arrived || p.auto || p.mark !== null) p.run = null;
    state.keeperHold = owner()?.keeper ? state.keeperHold + 1 : 0;
    emit('turnEnd', { turn: state.turn, possession: state.possession });
    if (state.turn >= state.maxTurns) return finish();
    state.turn++;
    state.phase = 'plan';
  }

  function finish() {
    const [a, c] = state.score;
    state.phase = 'over';
    state.winner = a === c ? null : a > c ? 0 : 1;
    for (const p of players) if (p.team === state.winner) act(p, 'celebrate');
    emit('over', { winner: state.winner, score: [a, c] });
  }

  function step(dt = DT) {
    acc += dt;
    while (acc >= DT - 1e-9) {
      acc -= DT;
      if (state.phase !== 'resolve' && state.phase !== 'goal') { acc = 0; break; }
      clock += DT;
      state.phase === 'goal' ? goalStep(DT) : resolveStep(DT);
    }
  }

  function drainEvents() {
    const out = events;
    events = [];
    return out;
  }

  placeNow(kickoffSpots(0));
  state.restart = { kind: 'kickoff', team: 0 };
  /** Call after editing positions by hand (scenarios, tests). ownerId null = loose ball. */
  function sync() {
    flight = path = null;
    contest = {};
    state.possession = owner()?.team ?? null;
  }
  return { state, setPlan, beginTurn, step, drainEvents, sync };
}
