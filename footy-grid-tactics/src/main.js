import { createGame, apply, previewKick } from './game/rules.js';
import { chooseAction, LEVELS } from './game/ai.js';
import { TIME, COLOR } from './render/config.js';
import { Clock } from './render/anim.js';
import { Stage } from './render/stage.js';
import { Pitch } from './render/pitch.js';
import { Figure } from './render/figure.js';
import { Ball } from './render/ball.js';
import { Fx } from './render/fx.js';
import { Overlay } from './render/overlay.js';
import { Playback } from './render/playback.js';
import { Hud } from './ui/hud.js';
import { Picker } from './ui/picking.js';
import { Interaction } from './ui/interaction.js';

const newSeed = () => (Math.random() * 2 ** 31) | 0;
const canvas = document.getElementById('view');
const clock = new Clock(), stage = new Stage(canvas), pitch = new Pitch(stage);
const overlay = new Overlay(stage.scene), ball = new Ball(stage.scene), fx = new Fx(stage.scene);
const hud = new Hud(document.getElementById('ui'));

let state = createGame({ seed: newSeed() }), busy = false, level = 'easy';
try { const saved = localStorage.getItem('fgt-level'); if (LEVELS[saved]) level = saved; } catch { /* storage blocked */ }
hud.level(level, l => { level = l; try { localStorage.setItem('fgt-level', l); } catch { /* storage blocked */ } });
const figures = state.players.map(p => { const f = new Figure(p); stage.scene.add(f.group); overlay.addRing(f); return f; });
const playback = new Playback({ clock, stage, pitch, figures, ball, fx, hud });
const input = new Interaction({
  canvas, overlay, pitch, figures, stage, hud, picker: new Picker(stage, figures, ball),
  getState: () => state, isBusy: () => busy, commit: a => act(a),
});

/** Play one action through the rules and animate it. False if the rules refused it. */
async function perform(action) {
  const res = apply(state, action);
  if (res.error || !res.events.length) return false;
  overlay.clear(); hud.tag(null);
  if (action.type !== 'end') hud.spend(state.actionsLeft - 1);
  state = res.state;
  await playback.play(res.events, state);
  hud.score(state.score); if (!state.over) hud.status(state);
  return true;
}

/** Let the player see what the rival is about to do. */
async function showIntent(a) {
  if (a.type === 'end') return;
  overlay.setRings({ [a.id]: 'hover' });
  if (a.type === 'kick') overlay.setKick(previewKick(state, a.id, a), COLOR.team[1]);
  if (a.type === 'tackle') overlay.setTackle(figures[state.ball.ownerId], true);
  await clock.wait(TIME.aiShow);
}

async function rivalTurn() {
  for (let n = 0; state.team === 1 && !state.over; n++) {
    clock.speed = TIME.aiSpeed;
    await clock.wait(TIME.aiThink);
    const a = n < 8 ? chooseAction(state, level) : { type: 'end' };
    await showIntent(a);
    if (!await perform(a)) await perform({ type: 'end' });
  }
  clock.speed = 1;
}

/** One human action plus everything that follows until it is their call again. */
async function act(action) {
  if (busy || state.over || state.team !== 0) return false;
  busy = true; input.refresh();
  const turn = state.round;
  const ok = await perform(action);
  if (state.team === 1) await rivalTurn();
  busy = false;
  if (state.over) { input.refresh(); hud.final(state.over.winner, state.score, start); }
  else input.refresh(action.type === 'kick' || state.round !== turn ? null : action.id ?? null);
  return ok;
}

function start() {
  clock.speed = 1; state = createGame({ seed: newSeed() }); busy = false;
  hud.closeFinal(); overlay.clear(); playback.snap(state); hud.score(state.score); hud.status(state);
  stage.zoom = 1.12; hud.banner('Your turn', 0); input.refresh();
}

let last = performance.now();
renderLoop();
function renderLoop(now = performance.now()) {
  requestAnimationFrame(renderLoop);
  const dt = Math.min(0.05, Math.max(0, (now - last) / 1000)); last = now;
  clock.update(dt);
  for (const f of figures) f.update(dt);
  ball.update(dt); pitch.update(dt); fx.update(dt); stage.update(dt); overlay.update(dt, ball);
  stage.render();
}

window.__game = {
  get state() { return state; },
  get busy() { return busy; },
  act,
  get intent() { return input.intent; },
  get selected() { return input.selected; },
  setFast: on => clock.setFast(!!on),
  /** Tile or goal centre to CSS pixels, for tests that use the real mouse. */
  screen: (c, r, y = 0) => stage.toScreen(c === 10 ? 5 : c - 4.5, y, r - 3),
  start,
  get level() { return level; },
  view: () => ({ ball: [ball.x, ball.z], players: figures.map(f => [f.x, f.z]) }),
  figures,
};
start();
