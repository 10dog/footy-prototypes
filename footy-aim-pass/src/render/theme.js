// Look-and-feel tunables for everything drawn on screen.
export const PITCH = { halfL: 22, halfW: 14, goalHalf: 3, goalH: 2.3, goalDepth: 1.7 };

export const COLORS = {
  turfA: '#4d9a45', turfB: '#418a3c', surround: '#3a7a37', far: '#2f6432',
  line: '#f2efdf', ink: '#15130f', cream: '#fbf6e2',
  red: '#d8262c', redDark: '#a5161f', white: '#f6f2e6',
  blue: '#2450c8', yellow: '#ffd21f',
  keeper0: '#3fbf6a', keeper1: '#f08a1d',
  low: '#fffbe8', high: '#ffd21f', sky: '#ff7a1a',
};

export const KITS = [
  { shirt: COLORS.red, sleeve: COLORS.white, shorts: COLORS.white, sock: COLORS.red, trim: COLORS.white, number: '#ffffff' },
  { shirt: COLORS.blue, sleeve: COLORS.yellow, shorts: COLORS.blue, sock: COLORS.yellow, trim: COLORS.yellow, number: '#ffd21f' },
];
export const KEEPER_KITS = [
  { shirt: COLORS.keeper0, sleeve: COLORS.keeper0, shorts: '#1f2320', sock: COLORS.keeper0, trim: '#1f2320', number: '#15130f' },
  { shirt: COLORS.keeper1, sleeve: COLORS.keeper1, shorts: '#1b1b22', sock: COLORS.keeper1, trim: '#1b1b22', number: '#15130f' },
];

export const CAMERA = {
  fov: 30, tilt: 0.72,             // radians above the ground (angled side view)
  topTilt: 1.46,                   // near top-down tactical view
  yaw: -Math.PI / 2,               // clean side broadcast angle (Reds attack left -> right)
  orbitYaw: 0.55, orbitTilt: 0.25, // how far right-drag may swing
  follow: 0.08, followZoom: 0.98,  // gentle lean towards the ball in play
};

export const VIS = {
  playerScale: 1.14,
  ballR: 0.27,
  headHeight: 1.3,   // above this an outfielder cannot reach the ball
  runGhostAt: 1.5,
};

export const TIMING = { windup: 0.26, goalSlow: 0.3, goalSlowFor: 0.7 };

export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));
export const smooth = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
export const angDiff = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
