// Names, looks, clubs, traits and event text. Pure data plus a player maker.

export const STATS = ['pace', 'pass', 'shot', 'tackle', 'keep'];
export const STAT_LABEL = { pace: 'Pace', pass: 'Passing', shot: 'Shooting', tackle: 'Tackling', keep: 'Keeping' };
export const ROLE_LABEL = { gk: 'Keeper', def: 'Defender', mid: 'Midfielder', fwd: 'Forward' };

export const TRAITS = {
  engine: { label: 'Big engine', text: 'Tires slowly' },
  rocket: { label: 'Rocket', text: 'Hits it harder' },
  curler: { label: 'Curler', text: 'Bends shots' },
  winner: { label: 'Ball winner', text: 'Strong in the tackle' },
  tricky: { label: 'Tricky', text: 'Hard to tackle' },
  vision: { label: 'Vision', text: 'Tidy passer' },
  poacher: { label: 'Poacher', text: 'Deadly up close' },
  cat: { label: 'Long arms', text: 'Extra reach' },
};
const ROLE_TRAITS = {
  gk: ['cat'], def: ['winner', 'engine', 'vision'], mid: ['vision', 'engine', 'tricky', 'curler', 'winner'],
  fwd: ['poacher', 'rocket', 'curler', 'tricky'],
};

export const FIRST_NAMES = [
  'Ari', 'Beck', 'Cass', 'Dario', 'Eli', 'Femi', 'Gus', 'Hugo', 'Idris', 'Jonah', 'Kofi', 'Leo', 'Mika', 'Nico', 'Omar',
  'Pablo', 'Quinn', 'Rafa', 'Sami', 'Theo', 'Uri', 'Vic', 'Wes', 'Yuki', 'Zane', 'Bruno', 'Cole', 'Dev', 'Emre', 'Finn',
  'Goran', 'Hal', 'Ivo', 'Jude', 'Kai', 'Luca', 'Marlo', 'Nate', 'Otis', 'Pim', 'Reza', 'Sol', 'Tariq', 'Viggo', 'Ash', 'Bo',
];
const SKIN = ['#f3cfae', '#e8b48c', '#d19a6e', '#b07a50', '#8a5a3a', '#6a4430'];
const HAIR = ['#2b211d', '#4a3225', '#7a4b2a', '#b5763a', '#e2b75c', '#1e1c22', '#9a3f2b'];
/** A first name nobody in `taken` has. */
export const freshName = (rng, taken) => { const free = FIRST_NAMES.filter((n) => !taken.has(n)); return rng.pick(free.length ? free : FIRST_NAMES); };
export const HAIR_STYLES = ['short', 'buzz', 'curly', 'afro', 'mohawk', 'bun', 'long', 'bald'];

export const HOME_COLORS = { shirt: '#ff6b57', shorts: '#fff3df', trim: '#ffd35c', keeper: '#ffc13d' };

// style = the call they start with. sky/teal/violet family so they never clash with coral.
export const CLUBS = [
  { name: 'Mill Lane', style: 'hold', colors: { shirt: '#5cc0f2', shorts: '#ffffff', trim: '#1f5f9e', keeper: '#b8e05a' } },
  { name: 'Harbour FC', style: 'wide', colors: { shirt: '#22b5a5', shorts: '#0f4f57', trim: '#e9fff7', keeper: '#f59bd0' } },
  { name: 'Old Quarry', style: 'hold', colors: { shirt: '#7b8cf0', shorts: '#2c3577', trim: '#ffffff', keeper: '#b8e05a' } },
  { name: 'Park Rovers', style: 'push', colors: { shirt: '#3f9be0', shorts: '#13355c', trim: '#ffe27a', keeper: '#c9f06b' } },
  { name: 'Station Utd', style: 'push', colors: { shirt: '#8e6fe0', shorts: '#ffffff', trim: '#3c2a78', keeper: '#b8e05a' } },
  { name: 'Seaview', style: 'wide', colors: { shirt: '#e9f6ff', shorts: '#2f86c9', trim: '#2f86c9', keeper: '#c9f06b' } },
  { name: 'Northgate', style: 'hold', colors: { shirt: '#1f7f8c', shorts: '#e8fbf5', trim: '#8ff0d8', keeper: '#f59bd0' } },
  { name: 'Hill Street', style: 'wide', colors: { shirt: '#a9dcf7', shorts: '#26406b', trim: '#26406b', keeper: '#c9f06b' } },
];
export const BOSS = { name: 'City Champions', style: 'push', colors: { shirt: '#26324f', shorts: '#26324f', trim: '#5ce0d8', keeper: '#d7f25e' } };

// Offsets from a team's average level, by role.
const PROFILE = {
  gk: { pace: -1.2, pass: -0.2, shot: -3, tackle: -1.5, keep: 1 },
  def: { pace: 0, pass: 0, shot: -1.6, tackle: 1.5, keep: -3 },
  mid: { pace: 0.4, pass: 1.1, shot: 0, tackle: 0, keep: -3 },
  fwd: { pace: 0.8, pass: -0.2, shot: 1.5, tackle: -1.6, keep: -3 },
};
export const clampStat = (v) => Math.max(1, Math.min(10, Math.round(v)));

export function makePlayer(rng, id, role, level, { usedNames = null, trait } = {}) {
  let name = rng.pick(FIRST_NAMES);
  for (let i = 0; usedNames && usedNames.has(name) && i < 60; i++) name = rng.pick(FIRST_NAMES);
  usedNames?.add(name);
  const p = {
    id, name, role,
    look: { skin: rng.pick(SKIN), hair: rng.pick(HAIR), hairStyle: rng.pick(HAIR_STYLES) },
    injured: false,
  };
  for (const s of STATS) p[s] = clampStat(level + PROFILE[role][s] + rng.range(-0.9, 0.9));
  const t = trait ?? (rng.chance(0.4) ? rng.pick(ROLE_TRAITS[role]) : null);
  if (t) p.trait = t;
  return p;
}

export const KEY_STATS = { gk: ['keep', 'pass'], def: ['tackle', 'pace', 'pass'], mid: ['pass', 'pace', 'shot'], fwd: ['shot', 'pace', 'pass'] };

// One number for cards and tests: average of what matters for the role.
export function rating(p, role = p.role) {
  const w = { gk: { keep: 4, pass: 1 }, def: { tackle: 2, pace: 1.3, pass: 1 }, mid: { pass: 1.6, pace: 1, shot: 1, tackle: 0.8 }, fwd: { shot: 2, pace: 1.4, pass: 0.7 } }[role];
  let sum = 0, tot = 0;
  for (const k in w) { sum += p[k] * w[k]; tot += w[k]; }
  return sum / tot;
}

/* Events. `cast` picks who it is about; `options` return label, hint and effects.
   Effects: {op:'stat',id,stat,d} {op:'injure',id} {op:'heal'} {op:'replace',id,player}
   A gamble is {chance, good:{text,fx}, bad:{text,fx}}. */
const stat = (p, s, d) => ({ op: 'stat', id: p.id, stat: s, d });
export const EVENTS = [
  {
    key: 'knock', title: 'Sore ankle', cast: (c) => ({ p: c.fit() }),
    text: ({ p }) => `${p.name} is limping after training.`,
    options: ({ p }) => [
      { label: 'Rest', hint: 'Misses the next match', text: `${p.name} sits one out.`, fx: [{ op: 'injure', id: p.id }] },
      { label: 'Play on', hint: '-1 Pace', text: `${p.name} straps it up, a step slower.`, fx: [stat(p, 'pace', -1)] },
    ],
  },
  {
    key: 'training', title: 'Free evening', cast: (c) => ({ a: c.any('fwd'), b: c.any('def') }),
    text: () => 'One extra session. What do you work on?',
    options: ({ a, b }) => [
      { label: 'Finishing', hint: `${a.name} +1 Shooting`, text: `${a.name} stays late and keeps hitting corners.`, fx: [stat(a, 'shot', 1)] },
      { label: 'Defending', hint: `${b.name} +1 Tackling`, text: `${b.name} wins everything in the drills.`, fx: [stat(b, 'tackle', 1)] },
      { label: 'Night off', hint: 'Injured players recover', text: 'Everyone comes back fresh.', fx: [{ op: 'heal' }] },
    ],
  },
  {
    key: 'youth', title: 'Youth player', cast: (c) => ({ out: c.weakest(), kid: c.signing(0.4) }),
    text: ({ kid, out }) => `${kid.name}, a young ${ROLE_LABEL[kid.role].toLowerCase()}, wants a chance. ${out.name} would make way.`,
    options: ({ kid, out }) => [
      { label: `Sign ${kid.name}`, hint: `${out.name} leaves`, text: `${kid.name} joins the squad.`, fx: [{ op: 'replace', id: out.id, player: kid }] },
      { label: `Keep ${out.name}`, hint: `${out.name} +1 Passing`, text: `${out.name} repays the faith.`, fx: [stat(out, 'pass', 1)] },
    ],
  },
  {
    key: 'boots', title: 'New boots', cast: (c) => ({ a: c.any('mid'), b: c.any('fwd') }),
    text: () => 'The shop gives you one free pair.',
    options: ({ a, b }) => [
      { label: a.name, hint: '+1 Pace', text: `${a.name} looks sharp.`, fx: [stat(a, 'pace', 1)] },
      { label: b.name, hint: '+1 Pace', text: `${b.name} looks sharp.`, fx: [stat(b, 'pace', 1)] },
    ],
  },
  {
    key: 'friendly', title: 'Friendly offer', cast: (c) => ({ p: c.any('mid'), q: c.fit() }),
    text: () => 'A bigger club wants a midweek kickabout.',
    options: ({ p, q }) => [
      {
        label: 'Play it', hint: `${p.name} +2 Passing, or ${q.name} gets hurt`, chance: 0.6,
        good: { text: `${p.name} learned a lot.`, fx: [stat(p, 'pass', 2)] },
        bad: { text: `${q.name} took a kick and misses the next match.`, fx: [{ op: 'injure', id: q.id }] },
      },
      { label: 'Say no', hint: 'Nothing changes', text: 'A quiet week.', fx: [] },
    ],
  },
  {
    key: 'keeper', title: 'Keeper coach', cast: (c) => ({ g: c.any('gk') }),
    text: ({ g }) => `An old pro offers ${g.name} an hour.`,
    options: ({ g }) => [
      { label: 'Shot stopping', hint: '+1 Keeping', text: `${g.name} is getting down quicker.`, fx: [stat(g, 'keep', 1)] },
      { label: 'Kicking', hint: '+2 Passing', text: `${g.name} can start attacks now.`, fx: [stat(g, 'pass', 2)] },
    ],
  },
  {
    key: 'argument', title: 'Argument', cast: (c) => { const [a, b] = c.pair(); return { a, b }; },
    text: ({ a, b }) => `${a.name} and ${b.name} both want free kicks.`,
    options: ({ a, b }) => [
      { label: `Back ${a.name}`, hint: `${a.name} +1 Shooting, ${b.name} -1 Pace`, text: `${b.name} sulks a little.`, fx: [stat(a, 'shot', 1), stat(b, 'pace', -1)] },
      { label: `Back ${b.name}`, hint: `${b.name} +1 Shooting, ${a.name} -1 Pace`, text: `${a.name} sulks a little.`, fx: [stat(b, 'shot', 1), stat(a, 'pace', -1)] },
    ],
  },
  {
    key: 'gym', title: 'Weights room', cast: (c) => ({ p: c.any('def'), q: c.any('mid') }),
    text: ({ p }) => `${p.name} wants to bulk up.`,
    options: ({ p, q }) => [
      { label: 'Bulk up', hint: '+2 Tackling, -1 Pace', text: `${p.name} is hard to shift now.`, fx: [stat(p, 'tackle', 2), stat(p, 'pace', -1)] },
      { label: 'Sprints instead', hint: `${q.name} +1 Pace`, text: `${q.name} leads the running.`, fx: [stat(q, 'pace', 1)] },
    ],
  },
  {
    key: 'video', title: 'Film night', cast: (c) => ({ p: c.any('fwd'), d: c.any('mid') }),
    text: () => 'You have an hour of old matches to watch.',
    options: ({ p, d }) => [
      { label: 'Watch goals', hint: `${p.name} +1 Shooting`, text: `${p.name} takes notes.`, fx: [stat(p, 'shot', 1)] },
      { label: 'Watch passing', hint: `${d.name} +1 Passing`, text: `${d.name} sees it earlier now.`, fx: [stat(d, 'pass', 1)] },
    ],
  },
];
