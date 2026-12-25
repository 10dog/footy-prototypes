// Match flow: secret plans in, one shared resolution out.
import { BALL, DT, KICKOFF, RULES } from './config.js';
import { createRng } from './rng.js';
import { compileOrder, createSim, stepBall, stepSim } from './physics.js';

export { clampPath, positionAt, predictBall, predictLoose, runBudget, kickTime, tackleTime, kickOrigin, kickSpeed, weighPass } from './physics.js';

export const teamIds = (team) => (team === 0 ? [0, 1, 2] : [3, 4, 5]);

export function emptyPlan(state, team) {
  const plan = {};
  for (const id of teamIds(team)) plan[id] = { path: [], kick: null, tackle: null };
  return plan;
}

/** Deep copy of the public state (used for look-ahead and replays). */
export function cloneState(s) {
  return { ...s, score: [s.score[0], s.score[1]], ball: { ...s.ball }, players: s.players.map((p) => ({ ...p })) };
}

function placeKickoff(state, kicking) {
  for (const p of state.players) {
    const dir = p.team === 0 ? 1 : -1;
    const [x, z] = KICKOFF[p.team === kicking ? 'kicking' : 'waiting'][p.num - 1];
    Object.assign(p, { x: x * dir, z: z * dir, vx: 0, vz: 0, heading: dir > 0 ? 0 : Math.PI, action: 'idle', actionT: 0, downFor: 0 });
  }
  const id = kicking * 3, k = state.players[id], dir = kicking === 0 ? 1 : -1;
  Object.assign(state.ball, { x: k.x + dir * BALL.foot, z: k.z, vx: 0, vz: 0, ownerId: id, lastId: id, lastKind: 'control', kickId: null });
  state.kickoffTeam = kicking;
}

function newState(kicking) {
  const state = {
    phase: 'plan', turn: 1, maxTurns: RULES.maxTurns, golden: false, score: [0, 0], turnT: 0, winner: null,
    ball: {}, players: [],
  };
  for (let id = 0; id < 6; id++) state.players.push({ id, team: id < 3 ? 0 : 1, num: (id % 3) + 1 });
  placeKickoff(state, kicking);
  return state;
}

/** createMatch({seed}) for a game; createMatch({seed, state}) starts from any position. */
export function createMatch({ seed = 1, state: from = null, kickoff = null } = {}) {
  const rng = createRng(seed);
  const state = from ? cloneState(from) : newState(kickoff ?? (rng() < 0.5 ? 0 : 1));
  const plans = [null, null];
  let sim = null, events = [], goalT = 0, last = null;
  const emit = (e) => { e.t = sim ? Math.min(RULES.turnTime, sim.t) : RULES.turnTime; events.push(e); };

  function finish(winner) {
    state.phase = 'over'; state.winner = winner;
    emit({ type: 'over', winner, score: [...state.score] });
  }

  function endTurn(goalTeam = null) {
    plans[0] = plans[1] = null;
    emit({ type: 'turnEnd', turn: state.turn });
    sim = null;
    const [a, b] = state.score, lead = a > b ? 0 : b > a ? 1 : null;
    if (Math.max(a, b) >= RULES.goalsToWin) return finish(lead);
    if (state.turn >= state.maxTurns && lead != null) return finish(lead);
    if (state.turn >= state.maxTurns + RULES.extraTurns) return finish(null);
    if (goalTeam != null) placeKickoff(state, 1 - goalTeam);
    state.turn++;
    state.golden = state.turn > state.maxTurns;
    state.phase = 'plan'; state.turnT = 0;
  }

  return {
    state,
    submit(team, plan) {
      if (state.phase !== 'plan') return false;
      plans[team] = {};
      for (const id of teamIds(team)) plans[team][id] = compileOrder(state, id, plan?.[id]);
      return true;
    },
    ready: () => !!(plans[0] && plans[1]),
    begin() {
      if (state.phase !== 'plan' || !plans[0] || !plans[1]) return false;
      const orders = state.players.map((p) => plans[p.team][p.id]);
      last = { state: cloneState(state), orders, rng: rng.save() };
      sim = createSim(state, orders, rng, emit);
      state.phase = 'resolve'; state.turnT = 0;
      return true;
    },
    step(dt = DT) {
      if (state.phase === 'resolve') {
        stepSim(sim, dt);
        state.turnT = Math.min(RULES.turnTime, sim.t);
        if (sim.goal) {
          const g = sim.goal;
          state.score[g.team]++;
          state.phase = 'goal'; goalT = 0;
          for (const p of state.players) {
            p.downFor = 0; p.actionT = 0;
            p.action = p.team === g.team ? 'celebrate' : 'idle';
          }
          emit({ type: 'goal', ...g });
        } else if (sim.t >= RULES.turnTime - 1e-9) endTurn();
      } else if (state.phase === 'goal') {
        goalT += dt;
        stepBall(state.ball, dt);
        for (const p of state.players) { // jog to a halt
          const k = Math.exp(-5 * dt);
          p.actionT += dt; p.vx *= k; p.vz *= k;
          p.x = Math.max(-11.6, Math.min(11.6, p.x + p.vx * dt));
          p.z = Math.max(-6.6, Math.min(6.6, p.z + p.vz * dt));
        }
        if (goalT >= RULES.goalPause) endTurn(sim.goal.team);
      }
    },
    drainEvents() { const e = events; events = []; return e; },
    /** A stand-alone copy of the last turn: {state, step, drainEvents, done()}. The match itself is untouched. */
    replay() {
      if (!last) return null;
      const s = cloneState(last.state), r = createRng(0);
      r.load(last.rng);
      let ev = [];
      const rs = createSim(s, last.orders, r, (e) => { e.t = rs.t; ev.push(e); });
      s.phase = 'resolve'; s.turnT = 0;
      let ended = false, after = 0;
      return {
        state: s,
        step(dt = DT) {
          if (ended) return;
          if (rs.goal) { stepBall(s.ball, dt); after += dt; ended = after > 0.7; return; }
          stepSim(rs, dt); s.turnT = Math.min(RULES.turnTime, rs.t);
          if (rs.goal) ev.push({ type: 'goal', ...rs.goal, t: s.turnT });
          else if (rs.t >= RULES.turnTime - 1e-9) ended = true;
        },
        drainEvents() { const e = ev; ev = []; return e; },
        done: () => ended,
      };
    },
  };
}
