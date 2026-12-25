// The run between matches: a visible track, small decisions, two strikes. Pure and serialisable.
import { createRng } from '../sim/rng.js';
import { FORMATIONS, FORMATION_KEYS } from '../sim/config.js';
import { BOSS, CLUBS, EVENTS, HOME_COLORS, KEY_STATS, STAT_LABEL, clampStat, freshName, makePlayer, rating } from './data.js';

export const RUN_TUNING = {
  maxStrikes: 2,
  squadLevel: 5.3,
  opponentLevel: [0, 3.9, 4.35, 4.8, 5.2, 5.75], // average stat by strength 1..5
};

// Clean linear cup progression: 5 escalating matches with club events between rounds.
const TRACK = [
  [{ match: 1, stage: 'Round 1' }],
  [{ event: 1, stage: 'Club News' }],
  [{ match: 2, stage: 'Round 2' }],
  [{ event: 1, stage: 'Club News' }],
  [{ match: 3, stage: 'Quarter-Final' }],
  [{ event: 1, stage: 'Club News' }],
  [{ match: 4, stage: 'Semi-Final' }],
  [{ event: 1, stage: 'Final Prep' }],
  [{ match: 5, boss: true, stage: 'Cup Final' }],
];
const CORE_ROLES = ['gk', 'def', 'mid'];
const DRAFT_ROLES = ['mid', 'fwd', 'def', 'fwd'];
const SQUAD_ROLES = ['gk', 'def', 'mid', 'mid', 'fwd', 'def', 'fwd'];
const SLOT_ROLES = ['gk', 'def', 'mid', 'mid', 'fwd'];

function buildNodes(rng) {
  const clubs = rng.shuffle(CLUBS);
  const events = rng.shuffle(EVENTS);
  const nodes = [];
  TRACK.forEach((column, col) => column.forEach((cell, i) => {
    const node = { id: `n${col}_${i}`, type: cell.match ? 'match' : 'event', stage: cell.stage, col, row: 0.5, next: [] };
    if (cell.match) {
      const club = cell.boss ? BOSS : clubs.pop();
      node.opponent = makeOpponent(rng, club, cell.match, node.id);
      node.title = club.name;
      if (cell.boss) node.boss = true;
    } else {
      const ev = events.pop() ?? rng.pick(EVENTS);
      node.title = ev.title;
      node.event = { key: ev.key, title: ev.title, text: '', options: [] };
    }
    nodes.push(node);
  }));
  for (let i = 0; i < nodes.length - 1; i++) nodes[i].next = [nodes[i + 1].id];
  return nodes;
}

function makeOpponent(rng, club, strength, prefix) {
  const level = RUN_TUNING.opponentLevel[strength];
  const used = new Set();
  const make = (role, i) => makePlayer(rng, `${prefix}p${i}`, role, level, { usedNames: used });
  const formation = rng.pick(FORMATION_KEYS);
  const all = [...FORMATIONS[formation].slots.map((s) => s.role), 'def', 'fwd'].map(make);
  return { name: club.name, colors: { ...club.colors }, strength, style: club.style, formation, players: all.slice(0, 5), bench: all.slice(5) };
}

function makeDraftChoices(rng, round, usedNames) {
  const role = DRAFT_ROLES[round];
  const baseLevel = RUN_TUNING.squadLevel + (round < 2 ? 0.25 : -0.35);
  return [0, 1, 2].map((i) => makePlayer(rng, `d${round}_${i}`, role, baseLevel + rng.range(-0.2, 0.35), { usedNames }));
}

export function createCampaign(seed = 1, { skipDraft = false } = {}) {
  const rng = createRng(seed);
  const used = new Set();
  const nodes = buildNodes(rng);
  let squad, lineup, bench, draft = null;
  if (skipDraft) {
    squad = SQUAD_ROLES.map((role, i) => makePlayer(rng, `s${i}`, role, RUN_TUNING.squadLevel - (i > 4 ? 0.7 : 0), { usedNames: used }));
    lineup = squad.slice(0, 5).map((p) => p.id);
    bench = squad.slice(5).map((p) => p.id);
  } else {
    squad = CORE_ROLES.map((role, i) => makePlayer(rng, `s${i}`, role, RUN_TUNING.squadLevel, { usedNames: used }));
    lineup = squad.map((p) => p.id);
    bench = [];
    draft = { round: 0, total: DRAFT_ROLES.length, role: DRAFT_ROLES[0], choices: makeDraftChoices(rng, 0, used) };
  }
  const state = {
    seed, squad, lineup, bench, formation: '1-2-1', draft,
    strikes: 0, currentNode: null, pending: draft ? 'draft' : null, visited: [], results: [], reward: null, attempts: 0, signings: 0,
    done: null, log: [], rng: rng.getState(),
  };
  return wrap(state, nodes);
}

export function loadCampaign(json) {
  const data = typeof json === 'string' ? JSON.parse(json) : structuredClone(json);
  return wrap(data.state, data.nodes);
}

function wrap(state, nodes) {
  const rng = createRng(0);
  rng.setState(state.rng);
  const save = () => { state.rng = rng.getState(); };
  const node = (id = state.currentNode) => nodes.find((n) => n.id === id) ?? null;
  const player = (id) => state.squad.find((p) => p.id === id);
  const fitCount = () => state.squad.filter((p) => !p.injured).length;
  const note = (text) => { state.log.push(text); return text; };

  // Who an event is about. Prefers starters so choices matter.
  const casting = {
    any: (role) => {
      const all = state.squad.filter((p) => p.role === role);
      const starting = all.filter((p) => state.lineup.includes(p.id));
      return rng.pick(starting.length ? starting : all.length ? all : state.squad.filter((p) => p.role !== 'gk'));
    },
    fit: () => rng.pick(state.squad.filter((p) => p.role !== 'gk' && !p.injured)),
    pair: () => rng.shuffle(state.squad.filter((p) => p.role !== 'gk' && state.lineup.includes(p.id))).slice(0, 2),
    weakest: () => state.squad.filter((p) => p.role !== 'gk').sort((a, b) => rating(a) - rating(b))[0],
    signing: (edge) => {
      const out = casting.weakest();
      const names = new Set(state.squad.map((p) => p.name));
      return makePlayer(rng, `x${++state.signings}`, out.role, RUN_TUNING.squadLevel + edge + nodes.filter((n) => state.visited.includes(n.id)).length * 0.06, { usedNames: names });
    },
  };

  function applyFx(fx) {
    for (const e of fx) {
      if (e.op === 'heal') state.squad.forEach((p) => { p.injured = false; });
      else if (e.op === 'replace') {
        const at = state.squad.findIndex((p) => p.id === e.id);
        if (at < 0) continue;
        state.squad[at] = e.player;
        for (const list of [state.lineup, state.bench]) {
          const i = list.indexOf(e.id);
          if (i >= 0) list[i] = e.player.id;
        }
      } else {
        const p = player(e.id);
        if (!p) continue;
        if (e.op === 'stat') p[e.stat] = clampStat(p[e.stat] + e.d);
        if (e.op === 'injure' && fitCount() > 5) p.injured = true;
      }
    }
    benchInjured();
  }

  // Injured starters swap with the best fit bench player.
  function benchInjured() {
    state.lineup.forEach((id, slot) => {
      if (!player(id).injured) return;
      const subs = state.bench.filter((b) => !player(b).injured).sort((a, b) => rating(player(b), SLOT_ROLES[slot]) - rating(player(a), SLOT_ROLES[slot]));
      if (!subs.length) return;
      state.bench[state.bench.indexOf(subs[0])] = id;
      state.lineup[slot] = subs[0];
    });
  }

  function makeReward() {
    const starters = rng.shuffle(state.lineup.map(player));
    const options = starters.slice(0, 2).map((p) => {
      const s = rng.pick(KEY_STATS[p.role].slice(0, 2));
      const before = p[s], after = clampStat(before + 1);
      return {
        kind: 'boost', label: p.name, hint: `${STAT_LABEL[s]} ${before} → ${after}`,
        stat: s, before, after, isStarter: true,
        text: `${p.name} improved (${STAT_LABEL[s]} ${after}).`,
        fx: [{ op: 'stat', id: p.id, stat: s, d: 1 }],
      };
    });
    const out = casting.weakest();
    const p = casting.signing(0.7);
    options.push({
      kind: 'sign', label: `Sign ${p.name}`, hint: `Replaces ${out.name}`,
      text: `${p.name} joins the squad.`, player: p, outPlayer: out,
      isStarter: state.lineup.includes(out.id),
      fx: [{ op: 'replace', id: out.id, player: p }],
    });
    return options;
  }

  const api = {
    state, nodes,
    node,
    player,
    pickDraft(i) {
      const d = state.draft;
      if (!d || !d.choices[i]) return false;
      const chosen = d.choices[i];
      state.squad.push(chosen);
      if (state.lineup.length < 5) state.lineup.push(chosen.id);
      else state.bench.push(chosen.id);
      d.round++;
      if (d.round >= d.total) {
        state.draft = null;
        state.pending = null;
      } else {
        const used = new Set(state.squad.map((p) => p.name));
        d.role = DRAFT_ROLES[d.round];
        d.choices = makeDraftChoices(rng, d.round, used);
      }
      save();
      return true;
    },
    setFormation(key) {
      if (!FORMATIONS[key]) return false;
      state.formation = key;
      save();
      return true;
    },
    // Node ids you can walk to right now.
    available() {
      if (state.done || state.pending) return [];
      const here = node();
      if (!here) return nodes.filter((n) => n.col === 0).map((n) => n.id);
      if (here.boss) return [here.id]; // boss not beaten yet: another go
      return here.next.slice();
    },
    enter(id) {
      if (!api.available().includes(id)) return null;
      const n = node(id);
      state.currentNode = id;
      if (!state.visited.includes(id)) state.visited.push(id);
      state.pending = n.type;
      if (n.type === 'event') {
        const ev = EVENTS.find((e) => e.key === n.event.key);
        const cast = ev.cast(casting);
        n.event.text = ev.text(cast);
        n.event.options = structuredClone(ev.options(cast));
      } else {
        state.attempts++;
        // Two players with the same name in one match makes the scorers unreadable.
        const theirs = [...n.opponent.players, ...n.opponent.bench], taken = new Set([...state.squad, ...theirs].map((p) => p.name));
        for (const p of theirs) if (state.squad.some((q) => q.name === p.name)) taken.add(p.name = freshName(rng, taken));
      }
      save();
      return n;
    },
    // Answers the current event, or picks a match reward.
    chooseOption(i) {
      const options = state.pending === 'event' ? node().event.options : state.pending === 'reward' ? state.reward : null;
      const o = options?.[i];
      if (!o) return null;
      const result = o.chance === undefined ? o : rng.chance(o.chance) ? o.good : o.bad;
      applyFx(structuredClone(result.fx));
      if (state.pending === 'event') node().event.chosen = i;
      state.pending = null;
      state.reward = null;
      save();
      return { text: note(result.text) };
    },
    // Five ids, slot order GK, DEF, LM, RM, FWD. Returns false when not allowed.
    setLineup(ids) {
      if (ids.length !== 5 || new Set(ids).size !== 5 || ids.some((id) => !player(id) || player(id).injured)) return false;
      state.lineup = ids.slice();
      state.bench = state.squad.map((p) => p.id).filter((id) => !ids.includes(id));
      return true;
    },
    matchSetup() {
      const n = node();
      if (!n?.opponent) return null;
      const o = n.opponent;
      return structuredClone({
        teams: [
          { name: 'Sunday Five', colors: HOME_COLORS, players: state.lineup.map(player), bench: state.bench.map(player) },
          { name: o.name, colors: o.colors, players: o.players, bench: o.bench },
        ],
        formations: [state.formation || '1-2-1', o.formation || '1-2-1'],
        seed: (state.seed * 7919 + n.col * 104729 + n.row * 1299 + state.attempts * 15485863) >>> 0,
        calls: ['hold', o.style],
        autoCall: [false, true],
      });
    },
    recordResult(score) {
      if (state.pending !== 'match') return null;
      const n = node();
      const [us, them] = score;
      const outcome = us > them ? 'win' : us === them ? 'draw' : 'loss';
      state.results.push({ nodeId: n.id, score: [us, them], outcome });
      state.squad.forEach((p) => { p.injured = false; }); // knocks last one match
      const result = { outcome, text: '' };
      state.pending = null;
      if (outcome === 'win') {
        if (n.boss) {
          state.done = 'won';
          result.text = 'Champions!';
        } else {
          result.text = us - them >= 3 ? `Too good for ${n.title}.` : `You beat ${n.title}.`;
          result.reward = state.reward = makeReward();
          state.pending = 'reward';
        }
      } else {
        state.strikes++;
        const drop = outcome === 'draw' ? 'Only a draw.' : `${n.title} were better.`;
        if (state.strikes >= RUN_TUNING.maxStrikes) {
          state.done = 'lost';
          result.text = `${drop} Season over.`;
        } else result.text = n.boss ? `${drop} One more go.` : `${drop} One life left.`;
      }
      note(`${us}-${them} ${n.title}. ${result.text}`);
      save();
      return result;
    },
    serialise() { save(); return JSON.stringify({ v: 1, state, nodes }); },
  };
  return api;
}
