// Full screens and panels. Each function returns an element; behaviour comes in as callbacks.
import { h, face, shirtIcon, callDiagram, ICON, ROLE_SHORT, CALL_TEXT, STYLE_TEXT } from './dom.js';
import { FORMATIONS, FORMATION_KEYS } from '../sim/config.js';
import { ROLE_LABEL, STAT_LABEL, STATS, TRAITS, HOME_COLORS } from '../run/data.js';

const HOME = HOME_COLORS.shirt, KEEP = HOME_COLORS.keeper;
const shirtFor = (p) => (p.role === 'gk' ? KEEP : HOME);
const button = (label, onclick, cls = '') => h('button.btn', { onclick, class: cls }, label);
const lives = (left) => h('div.lives', { 'aria-label': `${left} lives left` }, [0, 1].map((i) => h('span.heart', { class: i < left ? '' : 'gone', html: ICON.heart })));
const strength = (n) => h('div.pips', { 'aria-label': `Strength ${n} of 5` }, [1, 2, 3, 4, 5].map((i) => h('i', { class: i <= n ? 'on' : '' })));

export function playerCard(p) {
  const keys = p.role === 'gk' ? ['keep', 'pass', 'pace'] : STATS.filter((s) => s !== 'keep');
  return h('div.pcard', {}, h('div.phead', {}, h('div.pface', { html: face(p, shirtFor(p)) }), h('div', {}, h('b', {}, p.name), h('span', {}, ROLE_LABEL[p.role]), p.injured ? h('span.bad', {}, 'Injured') : null)),
    keys.map((s) => h('div.stat', {}, h('span', {}, STAT_LABEL[s]), h('div.meter', {}, h('i', { style: `width:${p[s] * 10}%` })), h('b', {}, p[s]))),
    p.trait && TRAITS[p.trait] ? h('div.trait', {}, h('b', {}, TRAITS[p.trait].label), ' ', TRAITS[p.trait].text) : null);
}

export function titleScreen({ canContinue, onNew, onContinue }) {
  return h('section.screen.title', {}, h('div.titlebox', {},
    h('h1', {}, h('span', {}, 'Sunday'), h('span', {}, 'Five')),
    h('p', {}, 'Pick your five. Win the cup.'),
    h('div.row', {}, canContinue ? button('Continue', onContinue, 'main') : null, button('New run', onNew, canContinue ? '' : 'main'))));
}

export function draftScreen(run, { onPick, onQuit }) {
  const d = run.state.draft;
  const pickLabel = d.round < 2 ? `Starter #${run.state.lineup.length + 1}` : `Bench #${run.state.bench.length + 1}`;
  const cards = d.choices.map((p, i) => h('button.draftpick', { onclick: () => onPick(i) },
    playerCard(p),
    h('span.pickcta', {}, `Draft ${p.name}`)));
  const squad = run.state.squad.map((p, i) => h('div.chip', {},
    h('span.cface', { html: face(p, shirtFor(p)) }),
    h('span', {}, h('b', {}, p.name), h('small', {}, `${ROLE_SHORT[p.role]} · ${i < 5 ? 'XI' : 'Bench'}`))));
  return h('section.screen.draft', {},
    h('header', {}, h('button.wordmark', { onclick: onQuit }, 'Sunday Five'), h('div.lifebox', {}, `Draft ${d.round + 1} / ${d.total}`)),
    h('div.draftbody', {},
      h('div.drafthead', {}, h('h2', {}, `Pick your ${ROLE_LABEL[d.role]}`), h('p', {}, `Adding ${pickLabel} to your 7-man cup squad.`)),
      h('div.draftgrid', {}, cards)),
    h('footer', {}, h('span.cap', {}, 'Your squad'), squad));
}

export function mapScreen(run, { onEnter, onQuit }) {
  const { state, nodes } = run, open = new Set(run.available()), last = Math.max(...nodes.map((n) => n.col));
  const pos = (n) => ({ x: 6.5 + (n.col / last) * 87, y: 50 + (n.col % 2 === 0 ? -4 : 4) });
  const visited = new Set(state.visited), order = state.visited;
  let paths = '';
  for (const n of nodes) for (const id of n.next) {
    const a = pos(n), m = nodes.find((x) => x.id === id), b = pos(m), i = order.indexOf(n.id), mid = (a.x + b.x) / 2;
    const cls = i >= 0 && order[i + 1] === id ? 'walked' : n.id === state.currentNode && open.has(id) ? 'next' : '';
    paths += `<path class="${cls}" d="M${a.x} ${a.y}C${mid} ${a.y} ${mid} ${b.y} ${b.x} ${b.y}"/>`;
  }
  const track = h('div.track', {}, h('div.paths', { html: `<svg viewBox="0 0 100 100" preserveAspectRatio="none">${paths}</svg>` }));
  for (const n of nodes) {
    const p = pos(n), can = open.has(n.id), res = state.results.filter((r) => r.nodeId === n.id).pop(), done = visited.has(n.id) && !can;
    track.append(h('button.node', {
      class: [n.type, n.boss ? 'boss' : '', can ? 'open' : '', done ? 'done' : '', res ? res.outcome : ''].join(' '), style: `left:${p.x}%;top:${p.y}%`, disabled: !can, onclick: () => onEnter(n.id),
      'data-id': n.id, 'aria-label': n.title,
    }, h('span.disc', { html: n.boss ? ICON.cup : n.type === 'match' ? shirtIcon(n.opponent.colors) : ICON.note }, done && !res ? h('span.flag', { html: ICON.tick }) : null, res ? h('span.flag', {}, res.score.join('-')) : null),
    h('span.label', {}, n.stage ? h('small.stage', {}, n.stage) : null, h('b', {}, n.title), n.type === 'match' ? strength(n.opponent.strength) : null)));
  }
  const detail = h('div.detail');
  const chips = state.squad.map((p) => h('button.chip', {
    onclick: (e) => {
      const was = e.currentTarget.classList.contains('sel');
      chips.forEach((c) => c.classList.remove('sel')); detail.replaceChildren();
      if (!was) { e.currentTarget.classList.add('sel'); detail.append(playerCard(p)); const r = e.currentTarget.getBoundingClientRect(); detail.style.left = `clamp(9rem, ${r.left + r.width / 2}px, calc(100vw - 9rem))`; }
    },
  }, h('span.cface', { html: face(p, shirtFor(p)) }), h('span', {}, h('b', {}, p.name), h('small', {}, ROLE_SHORT[p.role])), p.injured ? h('span.hurt', { html: ICON.hurt, 'aria-label': 'Injured' }) : null));
  return h('section.screen.map', {},
    h('header', {}, h('button.wordmark', { onclick: onQuit, 'aria-label': 'Back to title' }, 'Sunday Five'), h('div.lifebox', {}, h('span', {}, 'Lives'), lives(2 - state.strikes))),
    h('div.trackwrap', { onclick: () => { detail.replaceChildren(); chips.forEach((c) => c.classList.remove('sel')); } }, track), h('footer', {}, chips), detail);
}

export function eventCard(node, { onChoose, onDone }) {
  const body = h('div.opts');
  const card = h('div.panel.event', {}, h('h2', {}, node.event.title), h('p', {}, node.event.text), body);
  node.event.options.forEach((o, i) => body.append(h('button.opt', { onclick: () => { const r = onChoose(i); card.querySelector('p').textContent = r.text; body.replaceChildren(button('Continue', onDone, 'main')); } }, h('b', {}, o.label), h('span', {}, o.hint ?? ''))));
  return h('div.veil', {}, card);
}

export function lineupScreen(run, { onPlay, onChange }) {
  const o = run.node().opponent, pitch = h('div.minipitch'), bench = h('div.benchrow'), side = h('div.sideinfo'), msg = h('div.msg'), formBar = h('div.formbar');
  let sel = null, shown = run.state.lineup[4];
  const pick = (id) => {
    shown = id; msg.textContent = '';
    if (sel === null) sel = id;
    else if (sel === id) sel = null;
    else {
      const line = run.state.lineup.slice(), a = line.indexOf(sel), b = line.indexOf(id);
      if (a >= 0) line[a] = id; if (b >= 0) line[b] = sel;
      if (a >= 0 || b >= 0) {
        if (run.setLineup(line)) onChange?.(); else { msg.textContent = `${run.player(run.player(sel).injured ? sel : id).name} is injured.`; }
        sel = null;
      } else sel = id;
    }
    draw();
  };
  const token = (id, slot) => {
    const p = run.player(id), off = slot && slot.role !== p.role;
    return h('button.token', { class: `${sel === id ? 'sel' : ''} ${sel && sel !== id ? 'swap' : ''} ${p.injured ? 'out' : ''}`, style: slot ? `left:${slot.uiX}%;top:${slot.uiY}%` : '', onclick: () => pick(id), 'data-id': id },
      h('span.tface', { html: face(p, slot?.role === 'gk' || (!slot && p.role === 'gk') ? KEEP : HOME) }), h('span.tname', {}, p.name), h('span.trole', { class: off ? 'off' : '' }, slot ? `${slot.label} · ${ROLE_SHORT[p.role]}` : ROLE_SHORT[p.role]), p.injured ? h('span.hurt', { html: ICON.hurt }) : null);
  };
  const draw = () => {
    const f = FORMATIONS[run.state.formation || '1-2-1'];
    formBar.replaceChildren(
      h('span.cap', {}, 'Formation'),
      ...FORMATION_KEYS.map((k) => h('button.fbtn', { class: k === f.key ? 'sel' : '', onclick: () => { run.setFormation(k); onChange?.(); draw(); } }, k)),
      h('span.fdesc', {}, f.desc),
    );
    pitch.replaceChildren(h('div.lines', { html: '<svg viewBox="0 0 160 100" preserveAspectRatio="none"><path d="M80 0V100M0 26Q26 26 26 50T0 74M160 26Q134 26 134 50T160 74"/><ellipse cx="80" cy="50" rx="13" ry="13"/></svg>' }), ...run.state.lineup.map((id, i) => token(id, f.slots[i])));
    bench.replaceChildren(h('span.benchlabel', {}, sel ? 'Click a player to swap' : 'Bench (click two to swap)'), ...run.state.bench.map((id) => token(id)), msg);
    side.replaceChildren(playerCard(run.player(shown) ?? run.player(run.state.lineup[4])));
  };
  draw();
  return h('section.screen.lineup', {}, h('div.lgrid', {},
    h('div.left', {}, formBar, pitch, bench),
    h('div.right', {}, h('div.versus', {}, h('div.vshirt', { html: shirtIcon(o.colors) }), h('div', {}, h('b', {}, o.name), strength(o.strength), h('span', {}, `${o.formation || '1-2-1'} · Likes to ${STYLE_TEXT[o.style]}`))), side, button('Kick off', onPlay, 'main'))));
}

const CALLS = [
  ['push', 'Goals at both ends', 'Good when they play wide'],
  ['hold', 'Fewer goals, break fast', 'Good when they push up'],
  ['wide', 'Stretch them out', 'Good when they sit back'],
];
const pct = (a, b) => (a + b ? Math.round((a / (a + b)) * 100) : 50);
function statLines(st) {
  const pos = pct(st.possession?.[0] ?? 0, st.possession?.[1] ?? 0);
  const rows = [['Shots', st.shots[0], st.shots[1]], ['On target', st.onTarget[0], st.onTarget[1]], ['Possession', `${pos}%`, `${100 - pos}%`], ['Tackles won', st.tackles[0], st.tackles[1]]];
  return h('div.stats', {}, rows.map(([n, a, b]) => h('div', {}, h('b', {}, a ?? 0), h('span', {}, n), h('b', {}, b ?? 0))));
}
const scoreline = (s, teams) => h('div.scoreline', {}, h('span', { html: shirtIcon(teams[0].colors) }), h('b', {}, `${s.score[0]} - ${s.score[1]}`), h('span', { html: shirtIcon(teams[1].colors) }));

/** onGo({call, sub: null|{offId, benchIndex}}) */
export function halftimePanel(match, setup, current, { onGo }) {
  let call = current, off = null, on = null, inspect = null;
  const calls = h('div.calls'), subs = h('div.subs'), subInfo = h('div.subinfo'), bench = setup.teams[0].bench;
  const five = match.state.players.filter((p) => p.team === 0);
  const summary = (p) => {
    const keys = p.role === 'gk' ? ['keep', 'pass', 'pace'] : ['pace', 'pass', 'shot', 'tackle'];
    const stats = keys.map((k) => `${STAT_LABEL[k].slice(0, 3)} ${p[k]}`).join(' · ');
    const tr = p.trait && TRAITS[p.trait] ? ` · ${TRAITS[p.trait].label}` : '';
    return `${p.name} (${ROLE_LABEL[p.role]}) — ${stats}${tr}`;
  };
  const draw = () => {
    calls.replaceChildren(...CALLS.map(([k, hint, when]) => h('button.opt.callopt', { class: k === call ? 'sel' : '', 'data-call': k, onclick: () => { call = k; draw(); } }, h('span', { html: callDiagram(k) }), h('b', {}, CALL_TEXT[k]), h('span', {}, hint), h('span.when', {}, when))));
    const chip = (p, sel, tired, onclick, dis, d) => h('button.sub', { class: sel ? 'sel' : '', disabled: dis, onclick, ...d }, h('span.cface', { html: face(p, shirtFor(p)) }), h('b', {}, p.name), h('small', {}, ROLE_SHORT[p.role]), tired === null ? null : h('span.legs', { 'aria-label': 'Energy' }, h('i', { style: `width:${Math.round((1 - tired) * 100)}%;background:${tired > 0.55 ? '#e8503f' : tired > 0.3 ? '#f0a92e' : '#4fa84a'}` })));
    const ready = off !== null && on !== null;
    subs.replaceChildren(h('div.subgroup', {}, h('span.cap', {}, 'Take off'), h('div.row', {}, five.map((p) => chip(p.def, off === p.id, p.fatigue, () => { off = off === p.id ? null : p.id; inspect = p.def; draw(); }, false, { 'data-off': p.id })))),
      h('div.subgroup', {}, h('span.cap', {}, 'Bring on'), h('div.row', {}, bench.map((p, i) => chip(p, on === i, null, () => { on = on === i ? null : i; inspect = p; draw(); }, p.injured, { 'data-on': i })))));
    subInfo.textContent = inspect ? summary(inspect) : 'Optional: pick a starter to take off and a bench player to bring on.';
    go.textContent = ready ? `Sub in ${bench[on].name}` : 'Second half';
  };
  const go = button('Second half', () => onGo({ call, sub: off !== null && on !== null ? { offId: off, benchIndex: on } : null }), 'main');
  draw();
  return h('div.veil.low', {}, h('div.panel.half', {}, h('div.halfhead', {}, h('h2', {}, 'Half time'), scoreline(match.state, setup.teams), statLines(match.state.stats)), h('div.oppcall', {}, h('span', { html: shirtIcon(setup.teams[1].colors) }), h('b', {}, setup.teams[1].name), h('span', {}, `will ${STYLE_TEXT[match.state.calls[1]]} after the break`)), calls, subInfo, h('div.halffoot', {}, subs, go)));
}

export function resultPanel({ state, setup, result, scorers, run, onReward, onDone }) {
  const word = { win: 'You win', draw: 'Draw', loss: 'You lose' }[result.outcome];
  const foot = h('div.rewards');
  const finish = (text) => foot.replaceChildren(text ? h('p', {}, text) : '', button('Continue', onDone, 'main'));
  if (result.reward) {
    foot.append(h('span.cap', {}, 'Pick one reward'), h('div.opts3', {}, result.reward.map((r, i) => {
      const p = r.player ?? run.state.squad.find((x) => x.id === r.fx?.[0]?.id);
      const keys = p ? (p.role === 'gk' ? ['keep', 'pass', 'pace'] : ['pace', 'pass', 'shot', 'tackle']) : [];
      const line = p ? keys.map((k) => `${STAT_LABEL[k].slice(0, 3)} ${p[k]}`).join(' · ') : '';
      const badge = r.kind === 'sign' ? `New ${ROLE_SHORT[p.role]}` : `${ROLE_SHORT[p.role]} · ${r.isStarter ? 'Starter' : 'Bench'}`;
      return h('button.opt.rewopt', { onclick: () => finish(onReward(i).text) },
        p ? h('span.cface', { html: face(p, shirtFor(p)) }) : null,
        h('span.rbadge', {}, badge),
        h('b', {}, r.label),
        h('span.rhint', {}, r.hint ?? ''),
        line ? h('small.rstats', {}, line) : null);
    })));
  } else finish('');
  const goals = (t) => h('div.scorers', {}, scorers.filter((g) => g.team === t).map((g) => h('span', {}, g.name)));
  return h('div.veil.low', {}, h('div.panel.result', { class: result.outcome }, h('h2', {}, word), scoreline(state, setup.teams), h('div.goalsby', {}, goals(0), goals(1)), h('p', {}, result.text), state.stats ? statLines(state.stats) : null, foot));
}

/** Reward left unpicked in a saved run. */
export function rewardCard(run, { onReward, onDone }) {
  const panel = resultPanel({ state: { score: run.state.results.at(-1).score }, setup: { teams: [{ colors: HOME_COLORS }, { colors: run.node().opponent.colors }] }, result: { outcome: 'win', text: '', reward: run.state.reward }, scorers: [], run, onReward, onDone });
  panel.classList.remove('low');
  return panel;
}

export function endScreen(run, { onNew, onTitle }) {
  const won = run.state.done === 'won', r = run.state.results, n = (o) => r.filter((x) => x.outcome === o).length;
  return h('div.veil.low', {}, h('div.panel.end', { class: won ? 'win' : 'loss' }, won ? h('div.cup', { html: ICON.cup }) : null, h('h2', {}, won ? 'Champions' : 'Season over'),
    h('p', {}, `${n('win')} won, ${n('draw')} drawn, ${n('loss')} lost`), h('div.faces', {}, run.state.squad.map((p) => h('span.cface', { html: face(p, shirtFor(p)) }))), h('div.row', {}, button('New run', onNew, 'main'), button('Title', onTitle))));
}

export function pausePanel({ onResume, onQuit }) {
  return h('div.veil', {}, h('div.panel.pause', {}, h('h2', {}, 'Paused'), button('Resume', onResume, 'main'), button('Leave match', onQuit)));
}
