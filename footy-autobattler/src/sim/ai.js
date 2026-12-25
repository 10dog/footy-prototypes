/* The football brain. Pure: same input, same answer. No physics and no match rules in here.

   decide(me, view, call, rng) -> intent
     me    your player (also inside view.us)
     view  the pitch in your own frame: YOU ALWAYS ATTACK +x (their goal is at x = +20, yours at -20)
       .us .them .all   players {id, slot, role, x,z,vx,vz, heading, speed (top, m/s), pace..keep, trait, fatigue,
                        busy (s on the floor), canTackle, ballT (s on the ball), job, jobT, target, markId, memo}
       .ball {x,y,z,vx,vy,vz}   .owner player|null   .side 'us'|'them'|'loose'   .lastSide   .inHands (keeper holds it)   .kickoff (first touch)
       .path    where a loose ball will roll: [{t,x,y,z,v}] every 0.1 s
       .kick    the last kick {kind, byId, toId, mine, since, live}   .t .sinceKickoff .clock .half .score [us, them]
     call  'push' | 'hold' | 'wide'
   intent = { moveTo:{x,z}, sprint, job, face?:{x,z}, lockFace?, pace?, markId?, memo?,
              kick?:{kind:'pass'|'through'|'shot'|'clear', tx,ty,tz, power, curl, loft?, to?}, tackle?:id, dive?:{z,y} }
   `job`, `target` and `memo` come back next time you are asked. That is how players stick to a decision.

   How it thinks: every option on the ball is priced in the same currency, roughly "chance this leads to a goal".
   Off the ball each player has a job: chase, press, cover, mark, support, run (in behind), giveGo. */
import { PITCH } from './config.js';
import { loftTime, rollPower, rollTime } from './ball.js';

export const AI_TUNING = {
  // Where the shape sits. x/z are home spots per slot; follow = how much it slides with the ball.
  attack: {
    homes: [null, { x: -8.5, z: 0 }, { x: 3.5, z: -7.4 }, { x: 3.5, z: 7.4 }, { x: 11.5, z: 0 }],
    followX: 0.38, followZ: 0.18, leash: 9.5,
  },
  defend: {
    homes: [null, { x: -11.5, z: 0 }, { x: -6.5, z: -5.4 }, { x: -6.5, z: 5.4 }, { x: 4.5, z: 0 }],
    followX: 0.4, followZ: 0.32, zonal: [0, 0.62, 0.65, 0.65, 0.9], // 1 = hold the zone, 0 = stick to your man
  },
  // The three calls. Each gives something and costs something.
  // attackX/defendX push the shape up, pairFrom = second man joins the press beyond this x, risk > 1 = braver passes.
  // zonal > 1 = keep the block and leave wide men, < 1 = follow your man. counter = extra runs when their line is high.
  // lanes = where runs in behind are aimed. cross = extra worth of a ball from the wing into the middle.
  calls: {
    hold: { attackX: -1.6, defendX: -3.5, width: 1, defendWidth: 0.85, pressers: 1, pressFrom: 12, runs: 0.4, risk: 0.8, shootBias: 1, tackle: 0.9, runners: 1, zonal: 1.7, counter: 1.2, lanes: [-7, -3, 3, 7], cross: 0 },
    push: { attackX: 4.5, defendX: 2.5, width: 1, defendWidth: 1.05, pressers: 1, pairFrom: 11, pressFrom: 30, runs: 1.9, risk: 1.1, shootBias: 0.9, tackle: 1.1, runners: 2, zonal: 1, counter: 0, lanes: [-7, -3, 3, 7], cross: 0 },
    wide: { attackX: 1, defendX: 0.5, width: 1.6, defendWidth: 1.55, pressers: 1, pressFrom: 18, runs: 1.1, risk: 1.05, shootBias: 0.95, tackle: 1, runners: 1, zonal: 1, counter: 0, lanes: [-8, -4, 4, 8], cross: 0.03 },
  },
  ball: {
    settle: 0.22, // s before a normal pass, so touches can be seen
    composure: 0.05, composeTime: 0.9, // a pass must beat dribbling by this much at first; fades out
    takeOnFrom: 2, // beyond this x players back themselves against a man
    lookUp: 0.55, holdCost: 0.14, // after lookUp seconds keeping the ball gets less attractive
    lossCost: 0.07, lossCostDeep: 0.16, // price of losing it: anywhere, and extra near your own goal
    keepNext: 0.98, dribbleStep: 3.4, turnCost: 0.02,
    shootMin: 0.09, shotWeight: 1.7, // ignore hopeless looks; how much a shot is preferred to playing on
    farFrom: 11, farCost: 0.09, // speculative shots lose appeal with distance
    runnerBonus: 0.03, giveGoBonus: 0.045, returnPassCost: 0.02, backPassCost: 0.012, keeperPassCost: 0.03,
    arrive: 9, arriveThrough: 5.5, // how fast a pass still rolls when it gets there
    curlFrom: 7, curlMax: 13,
  },
  value: { base: 0.02, up: 0.18, curve: 1.2, shot: 0.7 }, // worth of having the ball at a spot: anywhere + upfield + in range
  support: { open: 0.065, lane: 0.18, worth: 0.8, crowd: 0.11, spacing: 7.8, home: 0.016, travel: 0.004, stay: 0.11, minFromBall: 5.5 },
  run: { settle: 3.5, counterLine: 10, chance: 0.35, time: 1.5, rest: 1.6, depth: 6, giveGoTime: 1.3, giveGoChance: 0.75 },
  press: { stick: 0.3, notGoalSide: 0.45, trustPass: 0.6, trustLoose: 0.2, sideStick: 0.35, jockey: 1.35, coverGap: 4.8, markGap: 1.9, dropOff: 1.8, markStick: 5, keeperDrop: 4, tackleChance: 0.55 },
  keeper: { near: 1.1, far: 3.6, react: 0.24, reactPerKeep: 0.011, rush: 9, holdMin: 0.7, holdMax: 1.7 },
};
const T = AI_TUNING;
const GOAL = { x: PITCH.halfL, z: 0 };
const OWN = { x: -PITCH.halfL, z: 0 };

// ---------- small helpers ----------
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const logistic = (v) => 1 / (1 + Math.exp(-v));
const angleTo = (a, b) => Math.atan2(b.z - a.z, b.x - a.x);
const angleGap = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
const inside = (p, m = 1) => ({ ...p, x: clamp(p.x, -PITCH.halfL + m, PITCH.halfL - m), z: clamp(p.z, -PITCH.halfW + m, PITCH.halfW - m) });
const towards = (a, b, d) => { const l = dist(a, b) || 1; return { x: a.x + ((b.x - a.x) / l) * d, z: a.z + ((b.z - a.z) / l) * d }; };
const outfield = (list) => list.filter((p) => p.role !== 'gk');
const nearest = (list, spot) => list.reduce((m, p) => Math.min(m, dist(p, spot)), 99);

// Just after a kick-off both sides build up before anyone sprints.
const settling = (view) => view.sinceKickoff < T.run.settle;

// Seconds for a player to get to a spot, counting the way they are already moving.
function reachTime(p, spot) {
  const x = p.x + p.vx * 0.25, z = p.z + p.vz * 0.25;
  return p.busy + 0.22 + Math.max(0, Math.hypot(spot.x - x, spot.z - z) - 0.5) / (p.speed * 0.93);
}
// First moment a player can meet a loose ball.
function meetBall(p, path) {
  for (const q of path) if (q.y < 1.1 && reachTime(p, q) <= q.t + 0.05) return q;
  const end = path[path.length - 1];
  return { ...end, t: Math.max(end.t, reachTime(p, end)) };
}

// ---------- what a place on the pitch is worth ----------
// Chance to score from here with a clean look (angle to the posts decides).
export function shotValue(x, z) {
  const dx = Math.max(0.4, GOAL.x - x);
  const open = Math.atan2(PITCH.goalHalf - z, dx) - Math.atan2(-PITCH.goalHalf - z, dx);
  return 1 - Math.exp(-Math.pow(Math.max(0, open) / 0.98, 2));
}
const worth = (x, z) => {
  const up = clamp((x + 20) / 40, 0, 1);
  return T.value.base + T.value.up * Math.pow(up, T.value.curve) + T.value.shot * shotValue(Math.min(x, 17), z);
};
const lossCost = (x) => T.ball.lossCost + T.ball.lossCostDeep * Math.pow(clamp((8 - x) / 28, 0, 1), 1.5);

// Chance a rolling pass gets through: compare the ball with every opponent along the line.
function laneChance(from, to, power, foes) {
  const d = dist(from, to);
  let worst = 9;
  for (const o of foes) {
    for (let k = 1; k <= 6; k++) {
      const s = k / 6, spot = { x: from.x + (to.x - from.x) * s, z: from.z + (to.z - from.z) * s };
      const gap = Math.hypot(spot.x - o.x - o.vx * 0.15, spot.z - o.z - o.vz * 0.15) - 0.55;
      const margin = o.busy + 0.12 + Math.max(0, gap) / (o.speed * 0.8) - rollTime(d * s, power);
      if (margin < worst) worst = margin;
    }
  }
  return logistic(worst * 7 + 0.9);
}

// ---------- on the ball ----------
function passOptions(me, view, plan) {
  const from = view.ball, foes = view.them, out = [];
  const add = (mate, target, kind, loft) => {
    target = inside(target, 0.8);
    const d = dist(from, target);
    if (d < 3 || d > 27) return;
    const power = clamp(rollPower(d, kind === 'through' ? T.ball.arriveThrough : T.ball.arrive), 9, 22);
    const time = loft ? loftTime(loft) : rollTime(d, power);
    const late = reachTime(mate, target) - time; // is he there when the ball is?
    let chance;
    if (loft) {
      const rival = Math.min(...foes.map((o) => reachTime(o, target)));
      chance = 0.86 * logistic((rival - Math.max(time, reachTime(mate, target))) * 5 + 0.3);
    } else chance = laneChance(from, target, power, foes);
    chance *= clamp(1.15 - Math.max(0, late) * 1.1, 0.05, 1) * (0.86 + 0.014 * me.pass) * (1 - Math.max(0, d - 14) * 0.015);
    chance = Math.min(chance, 0.97);
    const space = clamp(nearest(foes, target) / 5, 0, 1);
    let value = worth(target.x, target.z) * (0.62 + 0.45 * space);
    if (mate.job === 'giveGo') value += T.ball.giveGoBonus;
    else if (mate.job === 'run') value += T.ball.runnerBonus;
    if (Math.abs(from.z) > 5.5 && from.x > 4 && target.x > 8 && Math.abs(target.z) < 5) value += plan.cross;
    if (mate.role === 'gk') value -= T.ball.keeperPassCost;
    if (target.x < from.x - 3) value -= T.ball.backPassCost;
    if (view.kick?.mine && view.kick.byId === mate.id && mate.job !== 'giveGo') value -= T.ball.returnPassCost;
    const score = chance * value * T.ball.keepNext - (1 - chance) * lossCost(target.x * 0.5 + from.x * 0.5) / plan.risk;
    out.push({ score, chance, kick: { kind, tx: target.x, ty: 0, tz: target.z, power, curl: 0, loft, to: mate.id, chance } });
  };
  for (const mate of view.us) {
    if (mate.id === me.id || mate.busy > 0.4) continue;
    const t = clamp(dist(from, mate) / 14, 0.15, 1.1);
    const feet = { x: mate.x + mate.vx * t * 0.85, z: mate.z + mate.vz * t * 0.85 };
    add(mate, feet, 'pass');
    if (mate.role === 'gk') continue;
    if (dist(from, mate) > 10) add(mate, feet, 'pass', 2.4);
    const running = mate.job === 'run' || mate.job === 'giveGo';
    for (const ahead of running ? [3.5, 6] : [4]) {
      const lead = { x: mate.x + ahead, z: mate.z * (mate.x + ahead > 9 ? 0.72 : 0.95) };
      add(mate, lead, 'through');
      if (running) add(mate, lead, 'through', 2);
    }
  }
  return out;
}

function shotOption(me, view, plan) {
  const from = view.ball, d = dist(from, GOAL);
  if (d > 17 || from.x > 19.3) return null;
  const keeper = view.them.find((p) => p.role === 'gk');
  const blockers = outfield(view.them).filter((o) => o.x > from.x - 0.3);
  let best = null;
  for (const tz of [-1.95, -1.1, 1.1, 1.95]) {
    const to = { x: GOAL.x, z: tz };
    // Free side of the keeper, measured where he stands.
    const s = clamp((keeper.x - from.x) / Math.max(1, GOAL.x - from.x), 0, 1);
    const past = Math.abs(from.z + (tz - from.z) * s - keeper.z);
    let clear = 1;
    for (const o of blockers) {
      const along = clamp((o.x - from.x) / Math.max(0.5, GOAL.x - from.x), 0, 1);
      const off = Math.abs(from.z + (tz - from.z) * along - o.z);
      clear *= 1 - 0.75 * clamp(1.25 - off, 0, 1) * (dist(o, from) < 0.7 ? 0.6 : 1);
    }
    const chance = shotValue(from.x, from.z) * (0.62 + 0.055 * me.shot) * (0.5 + 0.36 * clamp(past, 0, 2)) * clear;
    if (!best || chance > best.chance) best = { chance, to, keeper };
  }
  const bend = d > T.ball.curlFrom && Math.abs(best.to.z - from.z) > 0.8;
  // Start it outside the post and bend it back in.
  const curl = bend ? -Math.sign(best.to.z) * T.ball.curlMax * (0.45 + 0.055 * me.shot) : 0;
  const close = d < 6;
  const rushed = keeper.x < 15.5 && d > 6; // keeper off his line: chip it
  return {
    chance: best.chance,
    score: best.chance * T.ball.shotWeight * plan.shootBias * clamp(1 - (d - T.ball.farFrom) * T.ball.farCost, 0.3, 1),
    kick: {
      kind: 'shot', tx: GOAL.x + 0.3, tz: best.to.z, ty: rushed ? 1.4 : close ? 0.45 : 0.5 + 0.9 * (Math.abs(best.to.z) > 1.5 ? 1 : 0.4),
      power: (close ? 17 : 18.5) + me.shot * 0.45, curl,
    },
  };
}

// Try running in several directions; the current one gets a small bonus so the dribble stays smooth.
function dribbleOption(me, view) {
  const toGoal = angleTo(me, GOAL), foes = view.them;
  let best = null;
  for (let k = -5; k <= 5; k++) {
    const a = toGoal + k * 0.42;
    const spot = { x: me.x + Math.cos(a) * T.ball.dribbleStep, z: me.z + Math.sin(a) * T.ball.dribbleStep };
    if (Math.abs(spot.z) > PITCH.halfW - 0.9 || Math.abs(spot.x) > PITCH.halfL - 0.9) continue;
    let danger = 9;
    for (const o of foes) {
      const half = { x: (me.x + spot.x) / 2, z: (me.z + spot.z) / 2 };
      const edge = o.busy * 5 + Math.min(dist(o, spot), dist(o, half) + 0.6) - (o.role === 'gk' ? 0.6 : 0);
      danger = Math.min(danger, edge);
    }
    const keep = clamp(logistic((danger - 1.35) * 1.7) + (me.pace - 5) * 0.012, 0.03, 0.97);
    const space = clamp(danger / 5, 0, 1);
    let score = keep * worth(spot.x, spot.z) * (0.62 + 0.45 * space) * T.ball.keepNext - (1 - keep) * lossCost(me.x);
    score -= T.ball.turnCost * angleGap(a, me.heading) * 0.6;
    if (me.job === 'carry' && me.target) score -= T.ball.turnCost * angleGap(a, angleTo(me, me.target));
    if (!best || score > best.score) best = { score, spot: { x: me.x + Math.cos(a) * 5, z: me.z + Math.sin(a) * 5 }, danger, keep };
  }
  return best ?? { score: -0.1, spot: towards(me, { x: 0, z: 0 }, 5), danger: 1, keep: 0.5 };
}

function onBall(me, view, plan) {
  const near = nearest(view.them, me);
  // Kick-off: roll it back to a team mate and start building.
  if (view.kickoff) {
    const back = passOptions(me, view, plan).filter((o) => o.kick.kind === 'pass' && !o.kick.loft && o.kick.tx < me.x - 2 && o.kick.to !== view.us[0].id)
      .sort((a, b) => b.chance - a.chance)[0];
    return { job: 'carry', moveTo: { x: me.x - 0.5, z: me.z }, pace: 0.3, sprint: false, kick: me.ballT > 0.3 ? back?.kick : undefined };
  }
  const dribble = dribbleOption(me, view);
  const waited = Math.max(0, me.ballT - T.ball.lookUp);
  const keepScore = dribble.score - waited * T.ball.holdCost;
  const carry = {
    job: 'carry', moveTo: inside(dribble.spot, 0.9),
    sprint: !settling(view) && (dribble.danger > 2.2 || near < 2.2 || me.x > 6), pace: dribble.danger < 1.5 ? 0.85 : 1,
  };

  const shot = shotOption(me, view, plan);
  const passes = passOptions(me, view, plan);
  const pass = passes.reduce((a, b) => (!a || b.score > a.score ? b : a), null);
  const bestOther = Math.max(keepScore, pass?.score ?? -1);
  if (shot && shot.chance > T.ball.shootMin && shot.score > bestOther) return { ...carry, kick: shot.kick };

  // First-time passes only for a one-two or when somebody is right on top of you.
  const mate = pass && view.us.find((p) => p.id === pass.kick.to);
  const ready = me.ballT > T.ball.settle || near < 1.7 || mate?.job === 'giveGo';
  const hurry = (near < 1.7 && me.x < T.ball.takeOnFrom) || mate?.job === 'giveGo' || mate?.job === 'run';
  const patience = hurry ? 0 : T.ball.composure * clamp(1 - me.ballT / T.ball.composeTime, 0, 1);
  if (pass && ready && pass.score > keepScore + patience) return { ...carry, kick: pass.kick };

  // Nothing on and in trouble near our goal: get rid of it up the line.
  if (me.x < -9 && near < 1.5 && keepScore < -0.06 && (pass?.score ?? -1) < -0.04) {
    const side = me.z >= 0 ? 1 : -1;
    return { ...carry, kick: { kind: 'clear', tx: 8, ty: 0, tz: side * 8, power: 20, curl: 0, loft: 3 } };
  }
  return carry;
}

// ---------- our ball, but not at my feet ----------
function homeSpot(slot, shape, ball, shiftX, width, homes = shape.homes) {
  const h = homes[slot] ?? shape.homes[slot];
  return inside({ x: h.x + shiftX + ball.x * shape.followX, z: h.z * width + ball.z * shape.followZ }, 1.3);
}

function support(me, view, plan, rng, ball = view.ball) {
  const foes = view.them, line = Math.max(...outfield(foes).map((o) => o.x)); // their last defender
  const memo = me.memo, carrier = view.owner;
  const free = carrier && carrier.id !== me.id && carrier.role !== 'gk' && nearest(foes, carrier) > 1.5;

  // One-two: I just passed it, so go past my man and expect it back.
  if (me.job === 'giveGo' && me.jobT < T.run.giveGoTime && view.lastSide === 'us') return runTo(me.target, 'giveGo', memo);
  if (view.kick?.mine && view.kick.byId === me.id && view.kick.since < 0.35 && view.kick.kind === 'pass' && me.role !== 'def' && me.job !== 'giveGo' && me.x > -9
    && me.x < 13 && rng() < T.run.giveGoChance) {
    const man = outfield(foes).filter((o) => o.x > me.x - 0.5).sort((a, b) => dist(a, me) - dist(b, me))[0];
    const side = man ? Math.sign(me.z - man.z) || 1 : Math.sign(-me.z) || 1;
    return runTo(inside({ x: Math.min(me.x + 8, 16.5), z: (man && dist(man, me) < 5 ? man.z + side * 2.6 : me.z * 0.7) }, 1.5), 'giveGo', memo);
  }

  // Run in behind: only when the passer can see it, there is grass behind them, and nobody else is going.
  if (me.job === 'run' && me.jobT < T.run.time && view.lastSide === 'us') return runTo(me.target, 'run', { restUntil: view.t + T.run.rest });
  const going = view.us.filter((p) => p.id !== me.id && (p.job === 'run' || p.job === 'giveGo')).length;
  const high = clamp((T.run.counterLine - line) / T.run.counterLine, 0, 1); // 1 = their line is on halfway
  const eager = settling(view) ? 0 : (me.role === 'fwd' ? 1 : me.role === 'mid' ? 0.6 : 0) * (plan.runs + plan.counter * high);
  if (free && going < plan.runners && view.t > (memo.restUntil ?? 0) && line < 14.5 && me.x > line - 7 && me.x < line + 3 && ball.x < me.x + 4
    && rng() < T.run.chance * eager) {
    const lanes = plan.lanes.map((z) => ({ x: Math.min(line + T.run.depth, 16), z }))
      .map((s) => ({ s, v: Math.min(4, nearest(foes, s)) + shotValue(s.x, s.z) * 3 - Math.abs(s.z - me.z) * 0.22 - Math.abs(s.z - ball.z) * 0.05 }));
    return runTo(lanes.sort((a, b) => b.v - a.v)[0].s, 'run', { restUntil: view.t + T.run.rest });
  }

  // Otherwise find a useful spot around home: open, reachable by a pass, away from mates.
  const post = postFor(me, view);
  const home = homeSpot(post, T.attack, ball, plan.attackX, plan.width, view.formation?.attackHomes);
  const mates = view.us.filter((p) => p.id !== me.id && p.role !== 'gk');
  const price = (spot) => {
    const d = dist(ball, spot);
    let v = T.support.lane * laneChance(ball, spot, clamp(rollPower(d, T.ball.arrive), 9, 22), foes) * (d > 16 ? 0.7 : 1);
    v += T.support.open * clamp(nearest(foes, spot) / 4, 0, 1.25) + T.support.worth * worth(spot.x, spot.z) * 0.5;
    v -= T.support.home * dist(home, spot) + T.support.travel * dist(me, spot);
    if (d < T.support.minFromBall) v -= 0.06 * (T.support.minFromBall - d);
    for (const m of mates) {
      const at = m.id === carrier?.id ? m : m.target ?? m;
      v -= T.support.crowd * clamp((T.support.spacing - dist(at, spot)) / 3, 0, 2);
    }
    return v;
  };
  let best = home, top = price(home);
  for (const dx of [-3.5, 0, 3.5]) for (const dz of [-3.5, 0, 3.5]) {
    if (!dx && !dz) continue;
    const spot = inside({ x: home.x + dx, z: home.z + dz }, 1.3), v = price(spot);
    if (v > top) { top = v; best = spot; }
  }
  // Stay put unless the new spot is clearly better.
  if (me.job === 'support' && me.target && dist(me.target, home) < T.attack.leash && price(me.target) + T.support.stay > top) best = me.target;
  const far = dist(me, best);
  return { job: 'support', moveTo: best, sprint: !settling(view) && (far > 6 || (far > 3 && me.x < best.x)), face: view.ball, memo: { ...memo, post } };
}

// Rotation: when the striker or the defender has the ball somebody fills the gap they left.
function postFor(me, view) {
  const gone = view.owner?.slot;
  if (me.role !== 'mid' || (gone !== 4 && gone !== 1)) return me.slot;
  const mids = view.us.filter((p) => p.role === 'mid');
  if (!mids.length) return me.slot;
  const pull = (p) => (gone === 4 ? p.x : -p.x) + (p.memo.post === gone ? 5 : 0) + p.slot * 0.01;
  const pick = mids.sort((a, b) => pull(b) - pull(a))[0];
  return pick.id === me.id ? gone : me.slot;
}
const runTo = (spot, job, memo) => ({ job, moveTo: spot, sprint: true, memo });

// ---------- their ball ----------
function defend(me, view, plan, rng, ball = view.ball) {
  const D = T.defend, team = outfield(view.us), carrier = view.owner;
  // A keeper with the ball in his hands: nobody can win it, so everyone drops off.
  const drop = view.inHands ? T.press.keeperDrop : 0;
  const home = (slot) => homeSpot(slot, D, ball, plan.defendX - drop, plan.defendWidth, view.formation?.defendHomes);

  // Who presses? The one who gets there first, with a bonus for whoever is already doing it.
  const keeperHasIt = view.inHands || (carrier && carrier.role === 'gk');
  const pressSpot = carrier ? towards({ x: carrier.x + carrier.vx * 0.22, z: carrier.z + carrier.vz * 0.22 }, OWN, T.press.jockey) : ball;
  const canPress = !keeperHasIt && ball.x < plan.pressFrom;
  const order = team.map((p) => ({
    p, cost: reachTime(p, pressSpot) + (p.x > ball.x + 0.5 ? T.press.notGoalSide : 0)
      - (p.job === 'press' ? T.press.stick : p.job === 'cover' ? T.press.stick * 0.8 : 0) + (p.role === 'fwd' && ball.x < -4 ? 0.3 : 0),
  })).sort((a, b) => a.cost - b.cost);
  const rank = order.findIndex((o) => o.p.id === me.id);

  const pressers = plan.pressers + (ball.x > (plan.pairFrom ?? 99) ? 1 : 0); // hunting in pairs, high up only

  if (canPress && carrier && rank < pressers) {
    // The second presser comes from the side to shut the easy way out.
    const side = rank === 1 ? { x: 0, z: (Math.sign(me.z - carrier.z) || 1) * 1.2 } : { x: 0, z: 0 };
    const gap = dist(me, carrier);
    const out = { job: 'press', moveTo: { x: pressSpot.x + side.x, z: pressSpot.z + side.z }, sprint: gap > 2.2, face: ball };
    const heavy = carrier.ballT < 0.3 || carrier.vx * carrier.vx + carrier.vz * carrier.vz < 4;
    const box = dist(carrier, OWN) < 9;
    if (me.canTackle && dist(me, ball) < 1.3 && rng() < T.press.tackleChance * plan.tackle * (heavy ? 1.3 : 1) * (box ? 1.5 : 1)) {
      out.tackle = carrier.id; out.moveTo = { x: ball.x, z: ball.z }; out.sprint = true;
    }
    return out;
  }

  // Cover: behind the presser, on the way to goal.
  const coverRank = canPress && carrier ? pressers : -1;
  if (rank === coverRank) {
    const spot = towards(ball, OWN, Math.min(T.press.coverGap, dist(ball, OWN) * 0.45));
    return glide(me, { job: 'cover', moveTo: inside(spot), sprint: dist(me, spot) > 3.5, face: ball });
  }

  // Everyone else picks up a man, most dangerous first.
  const spare = order.filter((o, i) => (canPress && carrier ? i > coverRank : true)).map((o) => o.p);
  const men = outfield(view.them).filter((o) => o.id !== carrier?.id)
    .map((o) => ({ o, risk: worth(-o.x - o.vx * 0.3, o.z) - dist(o, ball) * 0.002 })).sort((a, b) => b.risk - a.risk);
  let man = null;
  for (const { o } of men) {
    if (!spare.length) break;
    const cost = (p) => dist(p, towards(o, OWN, 1)) - (p.markId === o.id ? T.press.markStick : 0) + dist(home(p.slot), o) * 0.25;
    const pick = spare.reduce((a, b) => (cost(b) < cost(a) ? b : a));
    spare.splice(spare.indexOf(pick), 1);
    if (pick.id === me.id) { man = o; break; }
  }
  const zone = home(me.slot), calm = settling(view) ? 2 : 1; // stay compact until the kick-off has settled
  if (!man) return glide(me, { job: 'mark', moveTo: zone, sprint: dist(me, zone) > 6, face: ball });
  // Goal side, and a step towards the ball. Far from the ball, sag off more.
  const danger = clamp(1 - (man.x + 8) / 18, 0, 1);
  const goalSide = towards({ x: man.x + man.vx * 0.3, z: man.z + man.vz * 0.3 }, OWN, T.press.markGap + (1 - danger) * 1.5);
  const tight = towards(goalSide, ball, 0.9);
  const zonalArr = view.formation?.zonal ?? D.zonal;
  const loose = clamp(zonalArr[me.slot] * plan.zonal * calm * (1.25 - danger), 0, 1);
  const breaking = man.vx < -3.5 && man.x < 6; // he is running at our goal: go with him
  const lead = breaking ? 0.35 : 1;
  const spot = inside({ x: tight.x + (zone.x - tight.x) * loose * lead - (breaking ? T.press.dropOff : 0), z: tight.z + (zone.z - tight.z) * loose * lead });
  return glide(me, { job: 'mark', markId: man.id, moveTo: spot, sprint: breaking || dist(me, spot) > 3 || (danger > 0.6 && dist(me, spot) > 1.5), face: ball });
}

// Ignore tiny changes of mind: keep walking to the old spot while it is still about right.
function glide(me, intent) {
  if (me.job === intent.job && me.target && dist(me.target, intent.moveTo) < 0.45) intent.moveTo = me.target;
  return intent;
}

// ---------- nobody's ball ----------
function looseBall(me, view, plan, rng) {
  const best = (list) => list.map((p) => {
    const q = meetBall(p, view.path);
    const meant = view.kick?.live && view.kick.toId === p.id ? 0.45 : 0;
    return { p, q, cost: q.t + dist(p, q) * 0.02 - meant - (p.job === 'chase' ? 0.25 : 0) };
  }).sort((a, b) => a.cost - b.cost)[0];
  const ours = best(outfield(view.us)), theirs = best(view.them);
  if (ours.p.id === me.id) return { job: 'chase', moveTo: { x: ours.q.x, z: ours.q.z }, sprint: dist(me, ours.q) > 1.2 || theirs.q.t < ours.q.t + 0.5, face: view.ball };
  // Attack or defend while it rolls? Believe in the side that had it, more so while their pass is still alive.
  const trust = view.kick?.live && view.kick.kind !== 'clear' ? T.press.trustPass : T.press.trustLoose;
  const lead = theirs.q.t - ours.q.t + (view.lastSide === 'us' ? trust : -trust);
  const oursLikely = lead > (me.job === 'mark' || me.job === 'cover' || me.job === 'press' ? T.press.sideStick : -T.press.sideStick);
  const next = oursLikely ? ours.q : theirs.q;
  const spot = { ...view.ball, x: next.x, z: next.z };
  return oursLikely ? support(me, view, plan, rng, spot) : defend(me, view, plan, rng, spot);
}

// ---------- keeper ----------
function keeper(me, view, plan) {
  const K = T.keeper, ball = view.ball;
  if (view.owner?.id === me.id) {
    const carry = { job: 'carry', moveTo: { x: Math.min(me.x + (view.inHands ? 0.6 : 0), -14.5), z: me.z * 0.97 }, sprint: false, pace: 0.4, face: { x: 0, z: me.z * 0.5 }, lockFace: true };
    if (me.ballT < K.holdMin && nearest(view.them, me) > (view.inHands ? 0 : 3)) return carry;
    const pass = passOptions(me, view, plan).sort((a, b) => b.score - a.score)[0];
    if (pass && (pass.chance > 0.78 || me.ballT > K.holdMax)) {
      if (pass.chance > 0.45) return { ...carry, kick: pass.kick };
      const up = view.us.find((p) => p.role === 'fwd');
      return { ...carry, kick: { kind: 'pass', tx: up.x, ty: 0, tz: up.z, power: 20, curl: 0, loft: 3.4, to: up.id } };
    }
    return carry;
  }

  // Coming at the goal? Read it (after a human delay), then move or dive.
  if (view.path && ball.vx < -5 && (view.kick?.since ?? 1) > K.react - K.reactPerKeep * me.keep) {
    const at = view.path.find((q) => q.x <= me.x + 0.25);
    const line = view.path.find((q) => q.x <= OWN.x + 0.3);
    if (at && line && Math.abs(line.z) < PITCH.goalHalf + 0.7 && line.y < PITCH.goalH + 0.5) {
      const off = Math.abs(at.z - me.z);
      const go = { job: 'save', moveTo: { x: me.x, z: at.z }, sprint: true, face: ball, lockFace: true };
      if (off > 0.65 && at.t < 0.12 + (off - 0.4) / 5.5) go.dive = { z: at.z, y: at.y };
      return go;
    }
  }
  // Loose in the box and mine to win.
  if (view.path && !(view.kick?.mine && view.kick.live)) {
    const mine = meetBall(me, view.path);
    const them = Math.min(...view.them.map((o) => meetBall(o, view.path).t));
    if (mine.x < -14 && Math.abs(mine.z) < 6 && mine.t < them - (me.job === 'claim' ? 0 : 0.15)) {
      return { job: 'claim', moveTo: { x: mine.x, z: mine.z }, sprint: true, face: ball };
    }
  }
  // One on one: come out and make the goal small.
  const c = view.owner;
  if (c && c.team !== me.team) {
    const alone = !outfield(view.us).some((p) => p.x < c.x - 0.3 && Math.abs(p.z - c.z * 0.6) < 2.5);
    const d = dist(c, OWN);
    if (d < K.rush && alone) {
      const spot = towards(OWN, ball, Math.max(1.6, d - 2.6));
      const out = { job: 'rush', moveTo: spot, sprint: true, face: ball, lockFace: true };
      if (me.canTackle && dist(me, ball) < 1.3) { out.tackle = c.id; out.moveTo = { x: ball.x, z: ball.z }; }
      return out;
    }
  }
  // Set position: on the line from ball to goal, further out when the ball is far away.
  const away = dist(ball, OWN);
  const outBy = K.near + (K.far - K.near) * clamp((away - 7) / 20, 0, 1);
  const spot = towards(OWN, ball, outBy);
  return glide(me, { job: 'keep', moveTo: { x: Math.max(spot.x, -19.2), z: clamp(spot.z, -2.1, 2.1) }, sprint: away < 14, face: ball, lockFace: true });
}

// ---------- entry points ----------
export function decide(me, view, call, rng) {
  const plan = T.calls[call] ?? T.calls.hold;
  if (me.role === 'gk') return keeper(me, view, plan);
  if (view.owner?.id === me.id) return onBall(me, view, plan);
  if (view.side === 'us') return support(me, view, plan, rng);
  if (view.side === 'them') return defend(me, view, plan, rng);
  return looseBall(me, view, plan, rng);
}

// Halftime call for a team nobody is managing.
export function chooseCall([us, them], current, rng) {
  if (us < them) return rng() < 0.75 ? 'push' : 'wide';
  if (us > them) return rng() < 0.7 ? 'hold' : current;
  return current;
}
