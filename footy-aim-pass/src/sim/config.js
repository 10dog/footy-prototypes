// Every gameplay tunable lives here. Units: metres, seconds, radians.
export const DT = 1 / 120;

export const PITCH = { hx: 22, hz: 14 };
export const GOAL = { hw: 3, h: 2.3, post: 0.08, depth: 1.7, boxX: 7.5, boxZ: 6.5 };

export const BALL = {
  r: 0.15,
  g: 9.81,
  airDrag: 0.014, // quadratic, per metre
  rollFriction: 1.9, // constant slowing on turf
  rollDrag: 0.13, // plus a bit that grows with speed
  bounce: 0.56,
  bounceKeep: 0.84, // forward speed kept on a bounce (driven ball)
  chipKeep: 0.55, // ...and for a full chip: backspin checks it up
  settleVy: 1.1,
  swerve: 0.5, // rad/s of path bend at full spin, in the air
  groundSwerve: 0.4, // share of that when rolling
  spinDecay: 0.55,
  frameBounce: 0.6,
};

export const KICK = {
  minSpeed: 4,
  maxSpeed: 26, // along the deck
  chipMaxSpeed: 16.5, // at full loft
  maxAngle: 1.02,
  loftCurve: 1.15,
  selfCooldown: 0.5,
};

export const TURN = { min: 1.5, max: 2.6, count: 24, goalsToWin: 3, settle: 0.1 };

export const MOVE = {
  maxV: 6.7,
  dribbleV: 5.3,
  keeperV: 5.6,
  accel: 8.5,
  brake: 9,
  latSlow: 17, // sideways grip when walking
  latFast: 7.5, // ...and at full tilt
  turnRate: 8,
  body: 0.4,
};

export const TOUCH = {
  height: 1.3,
  keeperHeight: 2.3,
  reach: 0.78,
  body: 0.4,
  clean: 13.5, // closing speed a player can kill dead
  heavy: 21, // above this it just ricochets
  mateDelay: 0.08,
  oppDelay: 0.25,
  mateAssist: 3.4, // how far off his run a team-mate will adjust
  oppAssist: 3,
  stretch: 0.66, // he sets off if he can get this close in time
  looseGrow: 3, // metres/second that both widen once a ball is running loose
};

// Sending a man within `snap` of an opponent means "stick with him", goal-side.
export const MARK = { snap: 1.3, lag: 0.25, goalSide: 1.0, ballSide: 0.5 };

export const TACKLE = { range: 1.05, time: 0.3, grace: 0.3, behind: -0.35, stun: 0.45 };

export const KEEPER = {
  react: 0.22, // quickest he ever sets off for a shot...
  reactSpread: 0.2, // ...and how much slower a poor read can be
  foxed: 0.08, // extra delay reading a full swerver
  spanSpread: 0.3, // metres of reach he may lose at full stretch
  diveAccel: 12,
  diveV: 6.2,
  reach: 0.92,
  catchSpeed: 18.5,
  holdTurns: 2, // safe in his arms this many turns, then he can be robbed
  outMin: 0.7,
  outMax: 3.4,
};

export const PACE = { goal: 1.9, reset: 1.0, out: 0.45, restart: 0.75 };

// AI skill 0..1; names accepted by planTurn.
export const LEVELS = { easy: 0.13, normal: 0.42, hard: 0.85 };
