// Every gameplay tunable lives here.
export const COLS = 10, ROWS = 7;
export const HALF_X = 5, HALF_Z = 3.5;
export const MOUTH_HALF = 1;            // |z| < 1 is open goal
export const NET_DEPTH = 0.75;

export const MATCH = { rounds: 12, goalsToWin: 3, actions: 3 };

export const PLAYER = {
  steps: 3,
  body: 0.42,                           // radius that stops an opponent's kick
  reach: 0.75,                          // a resting ball this close is under control
  feet: 0.32,                           // where a controlled ball sits from the player's centre
};

export const KEEPER = { depth: 2, rMin: 2, rMax: 4, box: 0.5 };

export const BALL = {
  radius: 0.14,
  passRange: 7,
  shotRange: 7,
  shotOvershoot: 2.4,                   // extra roll behind a shot, so misses rebound into play
  passDecel: 6.5,
  shotDecel: 13,
  bounce: 0.7,                          // speed kept off a wall
  spreadBase: 0.1,                      // spread radius = base + linear * d + square * d^2
  spreadLinear: 0.06,
  spreadSquare: 0.013,
  shotSpread: 2.2,                      // hitting it hard costs accuracy
  curve: 2.6,                           // higher = drift shows later in the roll
  shotCorner: 0.75,                     // |z| aimed at for the two goal corners
  dt: 1 / 120,
};

export const TACKLE = { min: 1.05, max: 1.5, wobble: 0.45 };

// Kick-off shapes from team 0's view, one picked at random each time. Keeper first, kick-off taker last.
export const FORMATION = {
  attack: [
    [[0, 3], [2, 1], [2, 5], [3, 3]],
    [[0, 3], [1, 3], [4, 1], [3, 4]],
    [[0, 3], [1, 3], [4, 5], [3, 2]],
  ],
  defend: [
    [[0, 3], [2, 2], [2, 4], [3, 3]],
    [[0, 3], [2, 2], [2, 4], [4, 1]],
    [[0, 3], [2, 2], [2, 4], [4, 5]],
  ],
};

export const tileX = (c) => c - 4.5;
export const tileZ = (r) => r - 3;
export const toTile = (x, z) => ({
  c: Math.max(0, Math.min(COLS - 1, Math.floor(x + HALF_X))),
  r: Math.max(0, Math.min(ROWS - 1, Math.floor(z + HALF_Z))),
});
