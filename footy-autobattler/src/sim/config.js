// Every physical tunable of the match lives here. Football decisions are tuned in ai.js (AI_TUNING).

export const PITCH = { halfL: 20, halfW: 12.5, goalHalf: 2.5, goalH: 2.2, goalDepth: 1.7, boxDepth: 6.5 };

export const TIME = {
  dt: 1 / 60,
  half: 38,
  goalPause: 2,
  kickoffMin: 0.8, // everyone is still for at least this long before the ball is played
  kickoffMax: 3.2, // stragglers do not hold the game up longer than this
  shotGrace: 1.6, // a shot in the air when time runs out is allowed to finish
};

// Selectable 5-a-side formations. Slot 0 is always the keeper.
export const FORMATIONS = {
  '1-2-1': {
    key: '1-2-1', name: '1-2-1 Diamond', desc: 'Balanced with width on both flanks',
    slots: [
      { slot: 0, role: 'gk', label: 'GK', x: -18.4, z: 0, uiX: 11, uiY: 50 },
      { slot: 1, role: 'def', label: 'DEF', x: -9.5, z: 0, uiX: 32, uiY: 50 },
      { slot: 2, role: 'mid', label: 'LM', x: -5, z: -6.5, uiX: 56, uiY: 20 },
      { slot: 3, role: 'mid', label: 'RM', x: -5, z: 6.5, uiX: 56, uiY: 80 },
      { slot: 4, role: 'fwd', label: 'FWD', x: -3.6, z: 0, uiX: 81, uiY: 50 },
    ],
    attackHomes: [null, { x: -8.5, z: 0 }, { x: 3.5, z: -7.4 }, { x: 3.5, z: 7.4 }, { x: 11.5, z: 0 }],
    defendHomes: [null, { x: -11.5, z: 0 }, { x: -6.5, z: -5.4 }, { x: -6.5, z: 5.4 }, { x: 4.5, z: 0 }],
    zonal: [0, 0.62, 0.65, 0.65, 0.9],
  },
  '2-1-1': {
    key: '2-1-1', name: '2-1-1 Solid', desc: 'Two at the back, play through the middle',
    slots: [
      { slot: 0, role: 'gk', label: 'GK', x: -18.4, z: 0, uiX: 11, uiY: 50 },
      { slot: 1, role: 'def', label: 'LB', x: -9.8, z: -5.2, uiX: 33, uiY: 27 },
      { slot: 2, role: 'def', label: 'RB', x: -9.8, z: 5.2, uiX: 33, uiY: 73 },
      { slot: 3, role: 'mid', label: 'MID', x: -5.4, z: 0, uiX: 57, uiY: 50 },
      { slot: 4, role: 'fwd', label: 'FWD', x: -3.4, z: 0, uiX: 82, uiY: 50 },
    ],
    attackHomes: [null, { x: -7.5, z: -6.0 }, { x: -7.5, z: 6.0 }, { x: 3.0, z: 0 }, { x: 12.0, z: 0 }],
    defendHomes: [null, { x: -11.5, z: -4.8 }, { x: -11.5, z: 4.8 }, { x: -5.5, z: 0 }, { x: 4.5, z: 0 }],
    zonal: [0, 0.72, 0.72, 0.6, 0.9],
  },
  '1-1-2': {
    key: '1-1-2', name: '1-1-2 Attack', desc: 'Front two pressing high and stretching the box',
    slots: [
      { slot: 0, role: 'gk', label: 'GK', x: -18.4, z: 0, uiX: 11, uiY: 50 },
      { slot: 1, role: 'def', label: 'DEF', x: -10.2, z: 0, uiX: 31, uiY: 50 },
      { slot: 2, role: 'mid', label: 'MID', x: -5.8, z: 0, uiX: 54, uiY: 50 },
      { slot: 3, role: 'fwd', label: 'LF', x: -3.5, z: -5.2, uiX: 80, uiY: 28 },
      { slot: 4, role: 'fwd', label: 'RF', x: -3.5, z: 5.2, uiX: 80, uiY: 72 },
    ],
    attackHomes: [null, { x: -8.5, z: 0 }, { x: 1.5, z: 0 }, { x: 10.5, z: -6.2 }, { x: 10.5, z: 6.2 }],
    defendHomes: [null, { x: -11.8, z: 0 }, { x: -6.5, z: 0 }, { x: 2.5, z: -5.0 }, { x: 2.5, z: 5.0 }],
    zonal: [0, 0.68, 0.6, 0.85, 0.85],
  },
  '2-2': {
    key: '2-2', name: '2-2 Box', desc: 'Two defenders, two forwards — direct and vertical',
    slots: [
      { slot: 0, role: 'gk', label: 'GK', x: -18.4, z: 0, uiX: 11, uiY: 50 },
      { slot: 1, role: 'def', label: 'LB', x: -9.5, z: -5.4, uiX: 35, uiY: 26 },
      { slot: 2, role: 'def', label: 'RB', x: -9.5, z: 5.4, uiX: 35, uiY: 74 },
      { slot: 3, role: 'fwd', label: 'LF', x: -4.0, z: -5.4, uiX: 76, uiY: 26 },
      { slot: 4, role: 'fwd', label: 'RF', x: -4.0, z: 5.4, uiX: 76, uiY: 74 },
    ],
    attackHomes: [null, { x: -6.5, z: -6.4 }, { x: -6.5, z: 6.4 }, { x: 9.5, z: -6.2 }, { x: 9.5, z: 6.2 }],
    defendHomes: [null, { x: -11.2, z: -5.0 }, { x: -11.2, z: 5.0 }, { x: -1.5, z: -5.2 }, { x: -1.5, z: 5.2 }],
    zonal: [0, 0.72, 0.72, 0.78, 0.78],
  },
};
export const FORMATION_KEYS = Object.keys(FORMATIONS);
export const FORMATION = FORMATIONS['1-2-1'].slots;
export const KICKOFF = { sit: 3, takerX: -0.6 }; // sit: the side without the ball starts this much deeper

// Each call suits one opponent plan: pressing robs a stretched side, width opens a deep block, a compact side breaks
// into the space a high line leaves. After the team talk, the side with the right answer plays sharper all over the pitch.
export const MATCHUP = {
  beats: { push: 'wide', wide: 'hold', hold: 'push' },
  speed: 1.06, tackle: 0.13, error: 0.7, // top speed x, tackle chance +, passing and shooting error x
};

export const PLAYER = {
  radius: 0.42,
  topBase: 4.1, topPerPace: 0.36, // m/s
  jog: 0.68, // share of top speed when not sprinting
  carry: 0.88, // share of top speed with the ball at your feet
  backpedal: 0.72,
  accel: 12, brake: 16, // m/s^2
  turn: 8.5, // rad/s cap on body rotation
  turnEase: 9,
  fatigueSprint: 0.0125, fatigueJog: 0.003, // per second
  fatigueSpeed: 0.13, fatigueError: 0.45,
  stumble: 0.6, missedTackle: 0.7, kickTime: 0.36, tackleTime: 0.42,
  windup: 0.1, // boot swings before the ball leaves
};

export const TOUCH = {
  receive: 0.8, intercept: 0.17, interceptPerTackle: 0.08, maxHeight: 1.95,
  footHeight: 0.58, chestHeight: 1.38,
  easySpeed: 9, hardSpeed: 21, // ball speeds at which a touch is certain / very likely to bobble
  ownKickLock: 0.4, retry: 0.35,
  blockChance: 0.6,
};

export const TACKLE = {
  reach: 1.15, resolve: 0.1, cooldown: 1.65,
  base: 0.38, perSkill: 0.12, fromBehind: -0.18, settling: 0.08, cleanWin: 0.65,
};

export const KEEPER = {
  stand: 0.95, dive: 1.45, diveSpeed: 5.4, diveSpeedPerKeep: 0.17, diveTime: 0.8,
  base: 0.04, perKeep: 0.11, speedCost: 0.02, stretchCost: 0.22, // chance to stop a ball within reach
  perFlight: 0.6, // seeing it for longer helps: long shots are easier
  catchBase: 0.18, catchPerKeep: 0.045,
};

export const KICK = {
  passError: [0.13, 0.012], shotError: [0.17, 0.018], // angle error (rad) at skill 1 and skill 10
  heightError: [0.75, 0.25], paceError: 0.05, pressure: 0.45, wrongFoot: 0.6,
  maxPower: 27,
};

// How often a brain is asked again. Longer = calmer, shorter = twitchier.
export const THINK = { carrier: 0.1, keeper: 0.08, other: 0.2, reaction: [0.06, 0.2] };

// Traits are small nudges, not powers.
export const TRAIT_FX = {
  engine: { fatigue: 0.45 },
  rocket: { shotPower: 1.1 },
  curler: { curl: 1.35, shotError: 0.85 },
  winner: { tackle: 0.07 },
  tricky: { dribble: 0.08 },
  vision: { passError: 0.75 },
  poacher: { boxError: 0.7 },
  cat: { reach: 0.18 },
};
