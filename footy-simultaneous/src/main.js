import { cloneState, createMatch, positionAt, predictLoose } from './core/match.js';
import { planSteps } from './core/ai.js';
import { createRng } from './core/rng.js';
import { DT } from './core/config.js';
import { Stage } from './render/stage.js';
import { Ribbon } from './render/ribbon.js';
import { CAMERA, PACE, TEAMS, clamp, lerp, lerpAngle } from './render/viewConfig.js';
import { Planner } from './input/planner.js';
import { Hud } from './ui/hud.js';

const stage = new Stage(document.getElementById('view'));
const hud = new Hud(document.getElementById('ui'), onUi);
const planner = new Planner(stage, hud, () => phase !== 'plan');
const loose = new Ribbon({ width: 0.12, color: 0xffffff, dash: 0.4, duty: 0.5, base: 0, flow: 1.2, opacity: 0.6, y: 0.026, order: 2 });
stage.scene.add(loose.mesh);

let match, mode = 'hotseat', level = 'easy';
let job = null; // the computer's thinking, spread over the frames while you plan
let story = ''; // the last turn in one line
let rng; // the computer's own; the match keeps a separate one
let phase = 'title', phaseT = 0;
let plans = [null, null, null]; // for drawing both sides at the reveal; [2] is the computer's until it is handed in
let reel = [], cursor = 0; // last turn, one entry per sim step
let frame, from, acc = 0, prev = null, slow = 0, lastKick = null, speed = 1;

// ---------------------------------------------------------------- frames

const shot = (s, ev = null) => ({
  ball: { x: s.ball.x, z: s.ball.z, ownerId: s.ball.ownerId, vx: s.ball.vx, vz: s.ball.vz },
  players: s.players.map((p) => ({ id: p.id, team: p.team, num: p.num, x: p.x, z: p.z, vx: p.vx, vz: p.vz, heading: p.heading, action: p.action })),
  ev,
});
function still(s) { // between turns nobody runs on the spot
  const f = shot(s);
  for (const p of f.players) { p.vx = p.vz = 0; if (p.action !== 'down') p.action = 'idle'; }
  return f;
}
function blend(a, b, k) {
  return {
    ball: { ...b.ball, x: lerp(a.ball.x, b.ball.x, k), z: lerp(a.ball.z, b.ball.z, k) },
    players: b.players.map((p, i) => ({ ...p, x: lerp(a.players[i].x, p.x, k), z: lerp(a.players[i].z, p.z, k), heading: lerpAngle(a.players[i].heading, p.heading, k) })),
  };
}

// ---------------------------------------------------------------- flow

function go(p) { phase = p; phaseT = 0; }

function toTitle() {
  planner.reset(); hud.planCleared(); hud.hush(); hud.clearFloats();
  match = createMatch({ seed: 7 });
  setCast();
  hud.score(match.state, mode);
  hud.screen('title'); hud.title();
  job = null;
  go('title');
}

function setCast() {
  stage.cast(match.state.players);
  frame = still(match.state);
  stage.ball.reset(frame.ball.x, frame.ball.z);
  plans = [null, null, null]; reel = []; loose.hide(); job = null; story = '';
}

function start(m) {
  mode = m;
  const seed = (Date.now() ^ (Math.random() * 1e9)) >>> 0;
  match = createMatch({ seed });
  rng = createRng(seed ^ 0x5bd1e995);
  planner.reset(); hud.planCleared(); hud.hush(); hud.clearFloats(); hud.hideCard();
  setCast();
  beginPlan(0);
}

function beginPlan(team) {
  hud.hideCard();
  go('plan');
  frame = still(match.state);
  stage.ball.reset(frame.ball.x, frame.ball.z);
  hud.score(match.state, mode);
  hud.setWho(team, mode);
  hud.screen('plan', team);
  planner.begin(match.state, team);
  hud.story(story);
  think();
  hud.btn.replay.disabled = reel.length < 2;
  const b = match.state.ball;
  if (b.ownerId == null && Math.hypot(b.vx, b.vz) > 0.4) loose.set(predictLoose(match.state)); else loose.hide();
  if (mode === 'hotseat') hud.shout(`Player ${team + 1}`, team ? '' : 'Player 2, look away', `watch t${team}`);
}

/** The computer starts on its own plan as the turn opens. It only ever sees the visible state. */
function think() {
  job = mode === 'ai' && match.state.phase === 'plan' && !match.ready() ? planSteps(cloneState(match.state), 1, rng, level) : null;
}

function work(ms) {
  if (!job) return;
  const until = performance.now() + ms;
  do {
    const r = job.next();
    if (r.done) { plans[2] = r.value; job = null; return; }
  } while (performance.now() < until);
}

function ready() {
  if (phase !== 'plan') return;
  const team = planner.team;
  submit(team, planner.finish());
}

function submit(team, plan) {
  if (!match || phase === 'title' || match.state.phase !== 'plan') return false;
  if (planner.team === team) planner.finish();
  if (!match.submit(team, plan)) return false;
  plans[team] = plan;
  if (match.ready() || (team === 0 && mode === 'ai')) reveal();
  else if (team === 0) cover();
  return true;
}

function cover() {
  loose.hide(); hud.hush(); hud.clearFloats();
  hud.screen('cover', 1);
  hud.handover(1);
  go('cover');
}

function reveal() {
  if (planner.active) planner.finish();
  hud.hideCard(); loose.hide();
  hud.screen('show');
  hud.shout('Watch', '', 'watch');
  go('watch');
}

/** Both plans, laid on the floor at the same moment. Runs and intentions only, not outcomes. */
function drawPlans() {
  const s = match.state;
  for (const p of s.players) {
    const o = plans[p.team]?.[p.id], g = stage.orders.get(p.id);
    if (!o) { g.clear(); continue; }
    const path = o.path || [], v = { path, end: path[path.length - 1], selected: true };
    if (o.kick) {
      const a = positionAt(s, p.id, path, o.kick.at, o), len = 0.9 + o.kick.power * 2.2;
      v.kick = { from: a, linked: true, pts: [{ ...a, t: 0 }, { x: a.x + o.kick.dx * len, z: a.z + o.kick.dz * len, t: 0.1 }] };
      v.kick.knob = v.kick.pts[1];
    } else if (o.tackle && s.ball.ownerId !== p.id) v.tackle = { from: positionAt(s, p.id, path, o.tackle.at), to: o.tackle };
    g.show(v);
  }
}

function resolve() {
  match.begin();
  story = '';
  reel = [shot(match.state)];
  prev = reel[0]; acc = 0; slow = 0; lastKick = null;
  go('resolve');
}

function finishTurn() {
  stage.clearOrders();
  plans = [null, null, null];
  const s = match.state;
  if (s.phase === 'over') { hud.score(s, mode); go('ending'); return; }
  from = frame;
  const moved = s.players.some((p, i) => Math.hypot(p.x - from.players[i].x, p.z - from.players[i].z) > 0.5);
  hud.score(s, mode);
  go(moved ? 'reset' : 'settle');
}

function showOver() {
  hud.screen('over');
  hud.over(match.state, mode);
  go('over');
}

// ---------------------------------------------------------------- what the turn's events look like

const label = (p) => (mode === 'ai' ? (p.team ? 'CPU' : 'Your') : `P${p.team + 1}`) + ` no. ${p.num}`;

function play(events, live) {
  for (const e of events) {
    const p = e.id != null ? match.state.players[e.id] : null;
    const col = p ? TEAMS[p.team].color : 0xffffff;
    const tag = (t, cls = '') => hud.float(`<span>${t}</span>`, e.x, e.z, cls);
    const float = (t) => { tag(t); hud.anchored.at(-1).e.dataset.team = p.team; };
    if (e.type === 'kick') {
      stage.ball.setTeam(p.team);
      stage.fx.ring(e.x, e.z, 0xffffff, 0.7 + e.power * 1.3, 0.35);
      stage.fx.burst(e.x, 0.15, e.z, 0xffffff, 6 + e.power * 12, 2.5, 1.6, 0.35, { x: e.dx * 0.8, z: e.dz * 0.8 });
      if (e.firstTime) float('First time');
      lastKick = p.team; if (live) story = '';
    } else if (e.type === 'bounce') {
      stage.fx.ring(e.x, e.z, 0xffffff, 0.9, 0.4);
      stage.fx.burst(e.x, 0.3, e.z, 0xffffff, 10, 2.2, 2.2, 0.35);
    } else if (e.type === 'control') {
      stage.fx.ring(e.x, e.z, col, 0.9, 0.35);
      if (lastKick != null && lastKick !== p.team) { float('Cut out'); if (live) story = `${label(p)} cut out the ball`; slow = Math.max(slow, PACE.contactTime * 0.6); }
      lastKick = null;
    } else if (e.type === 'deflect') {
      stage.fx.burst(e.x, 0.4, e.z, col, 12, 3, 2.4, 0.4);
      if (e.clash) tag('50/50', 'plain'); else if (lastKick !== p.team) { float('Blocked'); if (live) story = `${label(p)} blocked it`; }
    } else if (e.type === 'tackle') {
      if (e.won) {
        float('Tackled'); if (live) story = `${label(p)} won a tackle`; slow = PACE.contactTime; stage.shake = 0.75; lastKick = null;
        stage.fx.ring(e.x, e.z, col, 2, 0.5, 1);
        stage.fx.burst(e.x, 0.3, e.z, 0xffb12e, 26, 4.5, 3.4, 0.5);
      } else { tag('Missed', 'plain'); if (live) story ||= `${label(p)} missed a tackle`; stage.fx.burst(e.x, 0.1, e.z, 0x9aa3a8, 9, 1.8, 1, 0.45); }
    } else if (e.type === 'goal') {
      const b = live ? match.state.ball : frame.ball, team = e.team;
      stage.fx.goal(TEAMS[team].dir * 12.2, clamp(b.z, -1.4, 1.4), team);
      stage.shake = 1;
      const num = e.scorerId != null ? match.state.players[e.scorerId].num : null;
      const who = mode === 'ai' ? (team ? 'Computer' : 'You') : `Player ${team + 1}`;
      hud.shout('Goal', e.ownGoal ? 'Own goal' : num ? `${who}, no. ${num}` : who, `goal t${team}`);
      if (live) { hud.score(match.state, mode, team); story = `Goal: ${who}`; }
    }
  }
}

function pace(f) {
  if (slow > 0) return PACE.contact;
  const b = f.ball;
  if (b.ownerId == null && Math.abs(b.x) > 9.6 && Math.abs(b.z) < 2.3 && b.x * b.vx > 0 && Math.abs(b.vx) > 3) return PACE.shotSlow;
  return PACE.resolve;
}

// ---------------------------------------------------------------- replay of the last turn (public knowledge)

function replay() {
  if (phase !== 'plan' || reel.length < 2 || planner.drag) return;
  planner.disarm();
  planner.setHover(null);
  hud.screen('show', planner.team);
  hud.hush(); hud.clearFloats();
  stage.clearOrders(); loose.hide();
  cursor = 0; slow = 0; lastKick = null;
  frame = reel[0];
  stage.ball.reset(frame.ball.x, frame.ball.z);
  hud.shout('Replay', '', 'watch');
  go('replay');
}

function endReplay() {
  hud.hush(); hud.clearFloats();
  const team = planner.team, b = match.state.ball;
  frame = still(match.state);
  stage.ball.reset(frame.ball.x, frame.ball.z);
  hud.screen('plan', team);
  if (b.ownerId == null && Math.hypot(b.vx, b.vz) > 0.4) loose.set(predictLoose(match.state));
  go('plan');
  planner.refresh();
}

// ---------------------------------------------------------------- per frame

function tick(real) {
  const dt = Math.min(real, 0.1) * speed;
  phaseT += dt;
  let sim = 0; // match seconds shown this frame
  const s = match.state;

  if (phase === 'watch') {
    work(10);
    if (plans[2] && !match.ready()) { plans[1] = plans[2]; match.submit(1, plans[1]); }
    if (phaseT > PACE.watch && match.ready()) { drawPlans(); go('reveal'); }
  } else if (phase === 'reveal') {
    if (phaseT > PACE.reveal) resolve();
  } else if (phase === 'resolve') {
    slow = Math.max(0, slow - dt);
    acc += dt * (s.phase === 'goal' ? PACE.goal : pace(frame));
    sim = 0;
    while (acc >= DT && phase === 'resolve') {
      acc -= DT; sim += DT;
      const live = s.phase;
      prev = reel[reel.length - 1];
      match.step(DT);
      const ev = match.drainEvents(), over = s.phase === 'plan' || s.phase === 'over';
      // after a goal the state is already back at kick-off: keep the last picture instead
      const f = over && live === 'goal' ? { ...prev, ev } : shot(s, ev);
      if (live === 'goal' && !over && Math.abs(f.ball.x) < Math.abs(prev.ball.x)) f.ball.x = prev.ball.x; // the net holds it
      reel.push(f);
      play(ev, true);
      if (over) { frame = f; prev = f; finishTurn(); }
    }
    if (phase === 'resolve') frame = blend(prev, reel[reel.length - 1], acc / DT);
  } else if (phase === 'settle') {
    if (phaseT > PACE.settle) beginPlan(0);
  } else if (phase === 'reset') {
    const k = clamp(phaseT / 0.8, 0, 1), e = k * k * (3 - 2 * k), to = still(s);
    const f = blend(from, to, e);
    f.players.forEach((p, i) => {
      const dx = to.players[i].x - from.players[i].x, dz = to.players[i].z - from.players[i].z, d = Math.hypot(dx, dz);
      const v = k < 1 && d > 0.3 ? Math.min(6, d * 1.5) * Math.sin(Math.PI * k) : 0;
      p.vx = d ? (dx / d) * v : 0; p.vz = d ? (dz / d) * v : 0;
      if (k < 0.85 && d > 0.3) p.heading = Math.atan2(dz, dx);
    });
    frame = f; sim = dt;
    if (k >= 1) beginPlan(0);
  } else if (phase === 'replay') {
    slow = Math.max(0, slow - dt);
    const before = Math.floor(cursor);
    cursor += (dt * (slow > 0 ? PACE.contact : PACE.replay)) / DT;
    sim = dt * PACE.replay;
    const end = reel.length - 1, i = Math.min(end, Math.floor(cursor));
    for (let j = before + 1; j <= i; j++) if (reel[j].ev?.length) play(reel[j].ev, false);
    frame = i >= end ? reel[end] : blend(reel[i], reel[i + 1], cursor - i);
    if (cursor > end + 40) endReplay();
  } else if (phase === 'ending') {
    if (phaseT > 0.7) showOver();
  }

  if (phase === 'plan' || phase === 'replay') work(4);

  // figures and ball
  const planning = phase === 'plan' ? planner.team : -1;
  stage.kits.forEach((k, i) => k.update(dt, planning < 0 || planning === i ? 1 : 0.18));
  for (const p of frame.players) {
    const party = (phase === 'over' || phase === 'ending') && s.winner === p.team;
    stage.athletes.get(p.id).update(party ? { ...p, action: 'celebrate' } : p, sim, dt, {
      now: stage.time, tag: p.team === planning ? 1 : 0,
      halo: p.team === planning ? (p.id === planner.sel ? 1 : p.id === planner.hover?.id ? 0.55 : 0) : 0,
    });
  }
  stage.ball.update(frame.ball, phase === 'resolve' || phase === 'replay' ? dt : 0);
  stage.arena.update(stage.time, dt, planning);
  if (loose.mesh.visible) loose.time = stage.time;
  if (phase === 'plan') planner.tick(dt, stage.time);
  else if (phase === 'reveal' || phase === 'resolve') {
    const fade = phase === 'reveal' ? 1 : s.phase === 'goal' ? 0 : lerp(0.75, 0.22, clamp(s.turnT / 1.0, 0, 1));
    for (const o of stage.orders.values()) o.update(stage.time, fade, phase === 'reveal' ? clamp(phaseT / 0.55, 0.01, 1) : 1);
  }

  // camera
  const b = frame.ball, C = CAMERA;
  if (phase === 'resolve' && s.phase === 'goal') stage.look(Math.sign(b.x) * 12 * C.goalFollow, b.z * 0.3, C.goalZoom, 3.2);
  else if (phase === 'resolve') stage.look(b.x * C.resolveFollow, b.z * C.resolveFollow, C.resolveZoom, 3);
  else if (phase === 'replay') stage.look(b.x * C.replayFollow, b.z * C.replayFollow, C.replayZoom, 3.5);
  else if (phase === 'title') stage.look(Math.sin(stage.time * 0.25) * 1.2, 0, 1.12, 1.5);
  else stage.look(0, 0, 1, 7);
  hud.tick(dt, stage);
  stage.render(dt);
}

// ---------------------------------------------------------------- input wiring

function onUi(what, a, b) {
  if (what === 'time') planner.setTime(a, b);
  else if (what === 'scrubStart') { planner.disarm(); planner.remember(); }
  else if (what === 'start-hotseat') start('hotseat');
  else if (what === 'start-ai') start('ai');
  else if (what === 'rematch') start(mode);
  else if (what === 'menu') toTitle();
  else if (what === 'take') { if (phase === 'cover' && phaseT > 0.35) beginPlan(1); }
  else if (what === 'ready') ready();
  else if (what === 'mode') setMode(mode === 'ai' ? 'hotseat' : 'ai');
  else if (what === 'level') { level = a; hud.level(level); }
  else if (what === 'replay') replay();
  else if (phase === 'plan') {
    if (what === 'undo') planner.undo();
    else if (what === 'clear') planner.clearAll();
    else if (what === 'wipe') planner.clear();
    else if (what === 'play') planner.play();
    else if (what === 'kick' || what === 'tackle') planner.armAction(what);
  }
}

function setMode(m) {
  mode = m;
  hud.score(match.state, mode);
  if (m === 'ai' && (phase === 'cover' || ((phase === 'plan' || phase === 'replay') && planner.team === 1))) { // the computer takes over side 2
    planner.finish(); plans[2] = null; think(); reveal();
  } else if (phase === 'plan' || phase === 'replay') {
    plans[2] = null; think();
    hud.setWho(planner.team, mode);
  }
}

addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) {
    if (e.key.toLowerCase() === 'z' && phase === 'plan') { e.preventDefault(); planner.undo(); }
    return;
  }
  const space = e.key === ' ';
  if (space) e.preventDefault();
  if (e.repeat) return; // a held Space must never run through the handover card
  if (phase === 'replay') { endReplay(); return; }
  if (space) {
    if (phase === 'plan') ready();
    else if (phase === 'cover') onUi('take');
    return;
  }
  if (phase !== 'plan') return;
  if (e.key.toLowerCase() === 'r') replay();
  else if (planner.key(e)) e.preventDefault();
});
addEventListener('keyup', (e) => { if (e.key === ' ') e.preventDefault(); });
addEventListener('pointerdown', () => { if (phase === 'replay' && phaseT > 0.2) endReplay(); }, true);

const fit = () => stage.resize(innerWidth, innerHeight, hud.insets());
addEventListener('resize', fit);

toTitle();
fit();
document.fonts?.ready.then(fit);

let last = performance.now();
stage.renderer.setAnimationLoop((now) => { const d = Math.max(0, (now - last) / 1000); last = now; tick(d); });

window.__game = {
  get match() { return match; },
  get mode() { return mode; },
  get level() { return level; },
  get thinking() { return !!job; },
  set mode(m) { setMode(m); },
  get phase() { return phase; },
  get busy() { return !['title', 'plan', 'cover', 'over'].includes(phase); },
  get speed() { return speed; },
  set speed(v) { speed = v; }, // tests only: runs the whole show faster
  submit, ready, start, stage, planner,
};
