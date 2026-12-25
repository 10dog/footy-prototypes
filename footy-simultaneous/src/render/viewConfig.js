// Every presentation tunable lives here. World numbers mirror DESIGN.md.
export const PITCH = { hx: 12, hz: 7, goalHalf: 1.6, goalDepth: 1.1, goalHeight: 1.3, wallHeight: 0.8 };
export const TURN = 1.5;

export const TEAMS = [
  { name: 'Lime', color: 0xb4ff2b, css: '#b4ff2b', dir: 1 },
  { name: 'Magenta', color: 0xff2f92, css: '#ff2f92', dir: -1 },
];

export const COLORS = {
  void: 0x0a0b0d,
  floor: '#1b1e22',
  chalk: 0xeef1ea,
  kick: 0xffffff,
  tackle: 0xffb12e,
  wall: 0x23272d,
};

export const CAMERA = {
  fov: 26,
  elevation: 53, // degrees above the floor
  sideMargin: 0.965, // share of half-width the pitch may fill
  maxHeightShare: 0.99,
  resolveZoom: 1.07,
  resolveFollow: 0.16,
  goalZoom: 1.42,
  goalFollow: 0.5,
  replayZoom: 1.3,
  replayFollow: 0.42,
};

export const PACE = {
  watch: 0.55, // opaque-free "Watch" beat
  reveal: 0.95, // both plans draw out on the floor
  resolve: 0.66, // match seconds per real second
  contact: 0.24, // slow motion on tackles
  contactTime: 0.34,
  shotSlow: 0.36, // ball about to cross the line
  goal: 0.8,
  replay: 0.45,
  settle: 0.55, // pause on the final picture
};

export const PLAN = {
  aimMin: 0.7, // metres from the release point for zero power
  aimMax: 7.2, // metres for full power
  aimShort: 2.2, // the same when a wall is right there
  minPower: 0.08,
  tackleRange: 1.8,
  tackleTime: 0.25,
  receiveRadius: 0.55,
  pointGap: 0.16,
  autoReleaseCap: 0.9,
  wheelStep: 0.05,
};

export const lerp = (a, b, k) => a + (b - a) * k;
export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
export const damp = (a, b, rate, dt) => lerp(a, b, 1 - Math.exp(-rate * dt));
export const easeOut = (k) => 1 - (1 - k) ** 3;
export function lerpAngle(a, b, k) {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * k;
}
