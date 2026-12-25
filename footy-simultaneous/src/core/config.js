// Every gameplay tunable lives here. Metres, seconds, radians.
export const DT = 1 / 120;

export const FIELD = { halfX: 12, halfZ: 7 };
export const GOAL = { halfWidth: 1.6, depth: 1.1, netBounce: 0.25 };

export const RULES = {
  turnTime: 1.5,
  maxTurns: 16,
  extraTurns: 6, // golden goal
  goalsToWin: 3,
  goalPause: 1.9, // length of the 'goal' phase
};

export const PLAYER = {
  radius: 0.35,
  runSpeed: 4.95,
  ballSpeed: 3.85, // top speed with the ball
  accel: 15,
  brake: 24,
  cornering: 17, // sideways grip: sharp turns cost speed
  runBudget: 6.5, // metres per turn
  ballBudget: 5.2,
  turnRate: 13,
  swingRate: 55, // turning onto a kick
  maxPush: 6, // how fast overlapping bodies separate
  catchUp: 2.5, // extra speed to get back on the path after a bump
  shieldSlow: 0.6, // carrier's speed factor with an opponent on him
  shieldRange: 0.85,
};

export const BALL = {
  radius: 0.18,
  bounce: 0.85,
  rollDrag: 1.2,
  airDrag: 0.55, // per second, proportional to speed
  foot: 0.42, // ball centre ahead of the carrier's centre
};

export const TOUCH = {
  control: 0.62, // reach for a ball slow enough to trap
  body: 0.5, // a fast ball only hits the body
  downBody: 0.3,
  trapOwn: 9.5, // fastest ball trapped from a team-mate's kick
  trapOther: 6.5, // ... from anybody else's
  firstTimeBonus: 2.5, // ready to hit it first time
  deflectBack: 0.4, // speed kept straight back off the body
  deflectOn: 0.8, // speed kept past it: glancing shots squirt on
};

export const KICK = {
  minSpeed: 3.5,
  maxSpeed: 17.5,
  windup: 0.1, // earliest release, also the swing time
  firstTime: 0.07, // receive -> release
  latest: 1.45,
  selfDelay: 0.2, // kicker cannot touch it again before this
};

export const TACKLE = {
  range: 1.8,
  time: 0.25,
  reach: 0.85,
  maxCatch: 14, // faster balls are only deflected
  downNext: 0.4, // time on the floor carried into the next turn
  stumble: 0.5, // the robbed carrier
  safe: 0.25, // winner cannot be robbed straight back
};

// Kick-off spots for the kicking / waiting team, written for a team attacking +x.
export const KICKOFF = {
  kicking: [[-0.42, 0], [-3.2, -3.6], [-6.2, 1.6]],
  waiting: [[-3, 0], [-4.6, -3], [-7, 1.6]],
};
