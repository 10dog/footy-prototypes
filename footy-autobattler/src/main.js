// App shell: which screen is up, the run in progress, and the frame loop.
import { createMatch } from './sim/match.js';
import { createCampaign, loadCampaign } from './run/campaign.js';
import { Stage } from './render/stage.js';
import { Pitch } from './render/pitch.js';
import { MatchView } from './render/matchview.js';
import { Hud } from './ui/hud.js';
import { h } from './ui/dom.js';
import * as S from './ui/screens.js';

const SAVE = 'sunday-five-run';
const store = {
  get: () => { try { return localStorage.getItem(SAVE); } catch { return null; } },
  set: (v) => { try { v ? localStorage.setItem(SAVE, v) : localStorage.removeItem(SAVE); } catch { /* private mode */ } },
};

const ui = document.getElementById('ui');
const stage = new Stage(document.getElementById('stage'));
const pitch = new Pitch(stage.scene, Math.min(8, stage.renderer.capabilities.getMaxAnisotropy()));
const view = new MatchView(stage, pitch);

const app = { screen: 'title', campaign: null, match: null, setup: null, speed: 1, paused: false, call: 'hold', scorers: [], timer: null };
const hud = new Hud(document.getElementById('hud'), { onPause: () => togglePause(), onSpeed: () => (app.speed = app.speed === 1 ? 2 : 1) });

// ---------- screen plumbing ----------
const IN_3D = new Set(['title', 'match', 'halftime', 'result', 'end']);
function show(name, ...els) {
  app.screen = name; app.paused = false;
  ui.replaceChildren(...els.filter(Boolean));
  hud.show(name === 'match' || name === 'halftime');
}
/** Cover the screen, swap underneath, uncover. */
function wipe(fn) {
  if (document.querySelector('.wipe')) return;
  if (app.speed > 2) return fn();
  const w = h('div.wipe'); document.body.append(w);
  setTimeout(fn, 360); setTimeout(() => w.remove(), 740);
}
/** Runs fn after s seconds of match-speed time, unless the screen changed. */
function after(s, fn) { app.timer = { left: s, fn, screen: app.screen }; }
const save = () => store.set(app.campaign && !app.campaign.state.done ? app.campaign.serialise() : null);

// ---------- title ----------
function toTitle() {
  app.campaign = null; startDemo();
  show('title', S.titleScreen({
    canContinue: !!store.get(),
    onNew: () => wipe(() => { app.campaign = createCampaign((Math.random() * 2 ** 31) | 0); save(); toDraft(); }),
    onContinue: () => wipe(() => { try { app.campaign = loadCampaign(store.get()); resume(); } catch { store.set(null); toTitle(); } }),
  }));
}
function startDemo() {
  const demo = createCampaign((Math.random() * 1e6) | 0, { skipDraft: true }); demo.enter(demo.available()[0]);
  beginMatch(demo.matchSetup());
}
function resume() {
  const p = app.campaign.state.pending;
  if (p === 'draft') toDraft(); else if (p === 'match') toLineup(); else if (p === 'event') { toMap(); openEvent(); } else if (p === 'reward') { toMap(); ui.append(S.rewardCard(app.campaign, rewardHandlers())); } else toMap();
}
function toDraft() {
  save(); view.clear(); app.match = null;
  if (!app.campaign.state.draft) { toMap(); return; }
  show('draft', S.draftScreen(app.campaign, {
    onPick: (i) => { app.campaign.pickDraft(i); save(); if (app.campaign.state.draft) toDraft(); else wipe(toMap); },
    onQuit: () => wipe(toTitle),
  }));
}
const rewardHandlers = () => ({ onReward: (i) => { const r = app.campaign.chooseOption(i); save(); return r; }, onDone: () => toMap() });

// ---------- map ----------
function toMap() {
  save(); view.clear(); app.match = null;
  show('map', S.mapScreen(app.campaign, { onEnter: enterNode, onQuit: () => wipe(toTitle) }));
  const now = ui.querySelector('.node.open'), wrap = ui.querySelector('.trackwrap');
  if (now) wrap.scrollLeft = now.offsetLeft - wrap.clientWidth / 2;
}
function enterNode(id) {
  const n = app.campaign.enter(id); if (!n) return;
  save();
  if (n.type === 'event') openEvent(); else wipe(toLineup);
}
function openEvent() {
  app.screen = 'event';
  ui.append(S.eventCard(app.campaign.node(), { onChoose: (i) => { const r = app.campaign.chooseOption(i); save(); return r; }, onDone: toMap }));
}
function toLineup() { view.clear(); show('lineup', S.lineupScreen(app.campaign, { onChange: save, onPlay: () => wipe(startMatch) })); }

// ---------- match ----------
function beginMatch(setup) {
  app.setup = setup; app.match = createMatch(setup); app.call = setup.calls[0]; app.scorers = []; app.timer = null;
  view.clear(); view.load(app.match, setup); hud.teams(setup.teams);
}
function startMatch() { save(); beginMatch(app.campaign.matchSetup()); show('match'); }

const nameOf = (id, s) => s.pl.find((p) => p.id === id)?.def?.name ?? '';
view.onEvent = (e, s) => {
  if (app.screen === 'title') { if (e.type === 'halftime') { view.halt(); after(1, () => { app.match.startSecondHalf(); view.resync(); }); } if (e.type === 'fulltime') after(2.5, startDemo); return; }
  if (app.screen !== 'match') return;
  const club = app.setup.teams[e.team]?.name;
  if (e.type === 'goal') {
    const name = nameOf(e.playerId, s), text = e.own ? `${name}, own goal` : name;
    app.scorers.push({ team: e.team, name: e.own ? `${name} (og)` : name });
    hud.goal({ ours: e.team === 0, title: e.team === 0 ? 'GOAL' : `${club} score`, name: text, from: e.assistId ? nameOf(e.assistId, s) : '', color: app.setup.teams[e.team].colors.shirt });
  } else if (e.type === 'kickoff') hud.clearBanner();
  else if (e.type === 'save') hud.say(`${nameOf(e.playerId, s)} saves`);
  else if (e.type === 'post') hud.say('Off the woodwork');
  else if (e.type === 'halftime') { view.halt(); after(0.9, halftime); } else if (e.type === 'fulltime') { hud.clearBanner(); hud.say('Full time'); after(2.2, fulltime); }
};

function halftime() {
  hud.clearBanner(); hud.quiet();
  show('halftime', S.halftimePanel(app.match, app.setup, app.call, { onGo: ({ call, sub }) => {
    if (sub) app.match.substitute(0, sub.offId, sub.benchIndex);
    app.call = call; app.match.setCall(0, call);
    wipe(() => { app.match.startSecondHalf(); view.resync(); show('match'); });
  } }));
}
function fulltime() {
  hud.quiet();
  const run = app.campaign, result = run.recordResult(app.match.state.score); save();
  const party = () => { if (run.state.done !== 'won') return; pitch.locals.cheer(true); for (const x of [-9, -3, 3, 9]) view.fx.confetti(x, 2, ['#ff6b57', '#ffcf56', '#fff6df', '#36b5b0'], 100); };
  const next = () => (run.state.done ? (party(), show('end', S.endScreen(run, { onNew: () => wipe(() => { app.campaign = createCampaign((Math.random() * 2 ** 31) | 0); toDraft(); }), onTitle: () => wipe(toTitle) }))) : wipe(toMap));
  show('result', S.resultPanel({ state: app.match.state, setup: app.setup, result, scorers: app.scorers, run, ...rewardHandlers(), onDone: next }));
}
function togglePause() {
  if (app.screen !== 'match') return;
  app.paused = !app.paused;
  ui.replaceChildren(...(app.paused ? [S.pausePanel({ onResume: togglePause, onQuit: () => wipe(toTitle) })] : []));
}

addEventListener('keydown', (e) => {
  if (e.repeat) return;
  if (e.code === 'Space' && app.screen === 'match') { e.preventDefault(); togglePause(); }
  if (app.screen === 'match' && (e.key === '1' || e.key === '2')) app.speed = +e.key;
});

// ---------- frame loop ----------
let last = performance.now();
function frame(t) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.25, (t - last) / 1000); last = t;
  if (!IN_3D.has(app.screen) || !app.match) return;
  const speed = app.paused ? 0 : app.screen === 'title' ? 1 : app.speed, s = view.update(dt, speed);
  if (app.timer && !app.paused) { const x = app.timer; if (x.screen !== app.screen) app.timer = null; else if ((x.left -= dt * speed) <= 0) { app.timer = null; x.fn(); } }
  stage.update(app.paused ? 0 : dt * Math.max(1, speed * 0.75), view.ballNow, app.screen === 'title' ? 'drift' : 'match');
  if (app.screen === 'match' && s) {
    hud.update(s, app.call, app.speed, app.paused);
    const o = view.owner;
    hud.follow(o?.name, o && o.team === 0 && s.phase === 'play' ? stage.toScreen(o.x, 2.75, o.z) : null);
  } else hud.follow('', null);
  stage.render();
}

window.__game = {
  get match() { return app.match; }, get campaign() { return app.campaign; }, get screen() { return app.screen; },
  get speed() { return app.speed; }, set speed(v) { app.speed = v; }, view, stage,
};
toTitle();
requestAnimationFrame(frame);
