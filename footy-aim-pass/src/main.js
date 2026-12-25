import { createMatch, predictReceiver, predictRun } from './sim/match.js';
import { predictKick } from './sim/ball.js';
import { kickTables, planTurn } from './sim/ai.js';
import { createRng } from './sim/rng.js';
import { BALL, DT, MARK } from './sim/config.js';
import { createStage } from './render/scene.js';
import { createPitch } from './render/pitch.js';
import { createPlayers } from './render/players.js';
import { createBall } from './render/ball.js';
import { createAim } from './render/aim.js';
import { createFx } from './render/fx.js';
import { ribbonFrame } from './render/ribbon.js';
import { CAMERA, COLORS, PITCH, TIMING, clamp, lerp } from './render/theme.js';
import { createPlanner } from './input/planner.js';
import { createControls } from './input/controls.js';
import { createHud } from './ui/hud.js';
import { sound } from './ui/sound.js';

const LEVELS = [{ id: 'easy', name: 'Easy' }, { id: 'normal', name: 'Normal' }, { id: 'hard', name: 'Hard' }];
const canvas = document.getElementById('view');
const stage = createStage(canvas);
const { scene } = stage;

let match, aiRng, aiPlan, aiTimer, stats, level = 'easy';
try { level = localStorage.getItem('footy-aim-level') || level; } catch { /* private mode */ }
let phase = 'plan';            // plan | windup | resolve | over
let speed = 1, time = 0, acc = 0, windT = 0, windKick = null, jabT = 9, jabBall = null, goal = null, overT = 0, party = null, aimed = 0;
let prev = null;

function newMatch(seed = (Math.random() * 1e9) | 0) {
  match = createMatch({ seed });
  aiRng = createRng(seed ^ 0x5f3759df);
  stats = { pass: [0, 0], won: [0, 0] };
  goal = party = null; acc = 0; aimed = 0; jabT = 9;
  snapshot();
}
kickTables();
const snapshot = () => { prev = { ball: { ...match.state.ball }, players: match.state.players.map((p) => ({ x: p.x, z: p.z, heading: p.heading })) }; };
newMatch();

const pitch = createPitch(scene, stage.renderer);
const planner = createPlanner(() => match.state);
const actors = createPlayers(scene, match.state.players);
const ball = createBall(scene, BALL.r);
const aim = createAim(scene, { state: match.state, predictKick, predictRun, predictReceiver, markSnap: MARK.snap });
const fx = createFx(scene);
const canPlan = () => phase === 'plan';
const hud = createHud(document.getElementById('hud'), planner, {
  onPlay: play, onRematch: rematch, onMute: () => sound.toggle(), onView: () => stage.toggleView(), levels: LEVELS, getLevel: () => level, setLevel,
});
const controls = createControls(canvas, stage, planner, { canPlan, onPlay: () => (hud.endShown ? rematch() : play()), onMute: () => hud.clickMute(), onView: () => hud.clickView() });

function setLevel(id) { level = id; aiPlan = null; try { localStorage.setItem('footy-aim-level', id); } catch { /* fine */ } }

// ---------------------------------------------------------------- turn flow
const thinkAi = () => { if (!aiPlan && match.state.phase === 'plan') aiPlan = planTurn(match.state, 1, aiRng, level); return aiPlan; };

function startPlanning() {
  phase = 'plan'; planner.reset(); aiPlan = null; stage.setFocus(null); party = null;
  clearTimeout(aiTimer); aiTimer = setTimeout(thinkAi, 250);      // decided from the frozen state only
}

function play() {
  if (phase !== 'plan') return false;
  const mine = planner.toPlan(), theirs = thinkAi();
  match.setPlan(0, mine); match.setPlan(1, theirs);
  const owner = match.state.ball.ownerId;
  const kick = owner == null ? null : (match.state.players[owner].team === 0 ? mine : theirs)?.kick;
  if (mine.kick) aimed++;
  controls.cancelDrag(); planner.selected = null; aiPlan = null;
  phase = 'windup'; windT = 0;
  windKick = kick ? { id: owner, kick, mine: !!mine.kick } : null;
  jabT = mine.kick ? 0 : 9; jabBall = { ...match.state.ball };
  return true;
}

function rematch() {
  hud.hideEnd(); newMatch(); ball.clearTrail(); startPlanning();
  hud.banner('Kick off', '', 'slim', 1.1); sound.whistle();
}

const RESTART = { kickin: 'Kick-in', corner: 'Corner', goalkick: 'Goal kick' };
let lastRestart = null;
function handle(ev) {
  const s = match.state, b = s.ball, who = ev.playerId != null ? s.players[ev.playerId] : null;
  const at = who || b;
  switch (ev.type) {
    case 'kick':
      sound.kick(ev.power); fx.turf(b.x, b.z, 5 + ev.power * 9, b.vx, b.vz); fx.ring(b.x, b.z, 0.8 + ev.power * 1.2);
      if (ev.power > 0.6) stage.kick(ev.power * 0.35); break;
    case 'control': sound.touch(); break;
    case 'touch': sound.touch(); fx.turf(b.x, b.z, 4); if (ev.heavy) hud.tag('Heavy touch', at); break;
    case 'pass':
      stats.pass[ev.team]++; fx.ring(at.x, at.z, 1.6, ev.team ? '#7f9dff' : COLORS.yellow);
      if (ev.team === 0) hud.tag(ev.streak > 1 ? `${ev.streak} in a row` : 'Good ball', at, 'good'); break;
    case 'intercept': stats.won[ev.team]++; hud.tag(ev.team ? 'Cut out' : 'Won it', at, ev.team ? 'bad' : 'good'); break;
    case 'tackle': stats.won[ev.team]++; fx.turf(at.x, at.z, 14); stage.kick(0.3); hud.tag('Tackle!', at, ev.team ? 'bad' : 'good'); break;
    case 'bounce': if (ev.speed > 2) { fx.turf(ev.x, ev.z, 3); fx.ring(ev.x, ev.z, 0.7, COLORS.cream, 0.35); sound.bounce(ev.speed * 0.015); } break;
    case 'post': sound.post(); stage.kick(0.6); hud.tag('Off the post!', { x: ev.x, y: ev.y, z: ev.z }); break;
    case 'save': sound.cheer(0.1); hud.tag(ev.held === false ? 'Parried!' : 'Saved!', at, ev.team ? 'bad' : 'good'); break;
    case 'out': sound.whistle(); break;
    case 'goal': {
      const side = Math.sign(b.x), scorer = who && !ev.own ? `No. ${who.num}` : ev.own ? 'Own goal' : '';
      goal = { t: 0, side, z: b.z, id: ev.playerId }; party = ev.team;
      pitch.hitNet(side, b.y, b.z, Math.hypot(b.vx, b.vz)); fx.confetti(side * PITCH.halfL, 0, ev.team); stage.kick(0.8);
      hud.banner('GOAL!', scorer, ev.team ? 'blue' : 'red', 1.9); sound.cheer(ev.team ? 0.16 : 0.38); sound.whistle();
      break;
    }
    case 'over': sound.whistle(3); break;
  }
}

function stepResolve(dt) {
  const s = match.state;
  if (goal) goal.t += dt;
  const slow = goal && goal.t < TIMING.goalSlowFor ? TIMING.goalSlow : 1;
  acc += dt * slow * speed;
  while (acc >= DT && (s.phase === 'resolve' || s.phase === 'goal')) {
    acc -= DT; snapshot(); match.step(DT);
    for (const ev of match.drainEvents()) handle(ev);
    if (s.restart && s.restart !== lastRestart) {
      lastRestart = s.restart; party = null;
      if (goal) { goal = null; ball.clearTrail(); }
      if (RESTART[s.restart.kind]) hud.banner(RESTART[s.restart.kind], s.restart.team ? 'Blues' : 'Reds', 'slim', 0.9);
    }
  }
  if (goal) {
    const sc = goal.id != null && goal.t > 1 ? s.players[goal.id] : null;
    stage.setFocus({ x: sc ? sc.x : goal.side * 18, z: sc ? sc.z : goal.z * 0.6, zoom: 0.52, weight: 1, rate: 3.4 });
  } else if (s.restart) stage.setFocus(null);
  else stage.setFocus({ x: s.ball.x, z: s.ball.z, zoom: CAMERA.followZoom, weight: CAMERA.follow });
  if (s.phase === 'plan') { acc = 0; goal = null; snapshot(); startPlanning(); }
  else if (s.phase === 'over') { acc = 0; goal = null; snapshot(); phase = 'over'; overT = 0; party = s.winner ?? -1; stage.setFocus(null); }
}

function hint() {
  const s = match.state, c = planner.carrier, runs = Object.keys(planner.runs).length;
  if (planner.selected != null) return 'Click a spot to run to';
  if (c) {
    if (planner.dribble) return 'Drag from the ball to dribble';
    if (!planner.kick) return runs && aimed > 2 ? '' : 'Drag back from the ball to aim';
    if (aimed < 3 && !planner.loft && !planner.spin) return 'Wheel to lift, A / D to bend';
    return !runs && aimed < 5 ? 'Drag team-mates to send runs' : '';
  }
  if (runs) return '';
  return s.ball.ownerId == null ? 'Drag a player to the ball' : 'Drag players onto blues to mark';
}

// ---------------------------------------------------------------- drawing
function views(a) {
  const live = phase === 'resolve';
  return match.state.players.map((p, i) => {
    const q = prev.players[i];
    let { vx, vz } = p;
    if (live && !vx && !vz && p.action === 'run') { vx = (p.x - q.x) / DT; vz = (p.z - q.z) / DT; }   // walking to a restart
    return { id: p.id, team: p.team, x: lerp(q.x, p.x, a), z: lerp(q.z, p.z, a), vx, vz, heading: p.heading, action: p.action, actionT: p.actionT };
  });
}

function frame(dt) {
  time += dt;
  if (phase === 'windup') {
    windT += (dt * speed) / (windKick ? TIMING.windup : 0.02);
    if (windT >= 1) { snapshot(); match.beginTurn(); phase = 'resolve'; acc = 0; lastRestart = null; for (const ev of match.drainEvents()) handle(ev); }
  } else if (phase === 'resolve') stepResolve(dt);
  else if (phase === 'over' && !hud.endShown && (overT += dt * speed) > 1.5) hud.showEnd(match.state, stats);

  controls.update(dt);
  const planning = phase === 'plan', a = phase === 'resolve' ? clamp(acc / DT, 0, 1) : 1;
  const b = match.state.ball, pb = prev.ball;
  const drawn = { x: lerp(pb.x, b.x, a), y: lerp(pb.y, b.y, a), z: lerp(pb.z, b.z, a), spin: b.spin };
  stage.update(dt, time);
  ribbonFrame(stage.size.w, stage.size.h, time);
  aim.update(dt, time, match.state, planner, planning, controls.handle());
  if (jabT < 1.3) { jabT += dt / TIMING.windup; aim.jab(windKick?.kick, jabBall, jabT); } else if (!planning) aim.cue.visible = false;
  actors.update(dt, views(a), {
    time, ball: drawn, party, frozen: phase !== 'resolve' && phase !== 'over',
    windup: phase === 'windup' && windKick ? { id: windKick.id, t: windT } : null,
    onStep: (p, n) => n && fx.turf(p.x, p.z, n, p.vx, p.vz),
  });
  ball.update(dt, drawn, phase === 'resolve' && b.ownerId == null);
  pitch.update(dt, time); fx.update(dt);
  hud.update(dt, match.state, { planning, info: aim.info, hint: planning ? hint() : '', project: stage.project });
  stage.render();
}

let last = performance.now();
function loop(now) {
  const dt = clamp((now - last) / 1000, 0, 0.1); last = now;
  frame(dt); requestAnimationFrame(loop);
}
startPlanning();
hud.banner('Kick off', 'Reds shoot at the far goal', 'slim', 2.4);
requestAnimationFrame(loop);

// Test hooks: setPlan(team, plan), play(), busy, speed.
window.__game = {
  get match() { return match; }, get busy() { return phase !== 'plan'; }, get phase() { return phase; }, planner, stage, play, rematch,
  get speed() { return speed; }, set speed(v) { speed = v; },
  setPlan(team, plan) {
    if (typeof team === 'object') { plan = team; team = 0; }
    if (team === 1) { aiPlan = plan; return; }
    planner.runs = { ...(plan?.runs || {}) };
    planner.kick = plan?.kick ? { loft: 0, spin: 0, ...plan.kick } : null;
    if (planner.kick) { planner.loft = planner.kick.loft; planner.spin = planner.kick.spin; }
  },
};
