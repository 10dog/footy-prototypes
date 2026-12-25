// Every presentation tunable lives here.
export const COLS = 10, ROWS = 7;
export const HALF_X = COLS / 2, HALF_Z = ROWS / 2;
export const tileX = c => c - (COLS - 1) / 2;
export const tileZ = r => r - (ROWS - 1) / 2;
export const colAt = x => Math.floor(x + HALF_X);
export const rowAt = z => Math.floor(z + HALF_Z);

export const GOAL = { half: 1, depth: 0.85, height: 0.95, post: 0.045 };

export const COLOR = {
  sky: '#0b1a24', ground: '#16323f',
  tileA: '#34717a', tileB: '#3b7d85', grout: '#2a606a', line: '#d8eef0',
  slab: '#17363f', wall: '#2d5a68', strip: '#bfe9f2',
  team: ['#ffb53d', '#b5a8ff'],
  kick: '#e9fbff', contested: '#ff8a2b', tackle: '#ff6f61', no: '#ff6f61',
};

export const KIT = [
  { shirt: '#ffb02e', shorts: '#fff0d4', socks: '#ffb02e', keeper: '#ff6233', base: '#ffb53d' },
  { shirt: '#a698ff', shorts: '#2b2560', socks: '#d9d3ff', keeper: '#4f8dff', base: '#b5a8ff' },
];
export const SKIN = ['#f0c39c', '#8a5a3c', '#d79f74', '#5f3d2b', '#f3cfae', '#a8714b', '#c98e62', '#704a33'];
export const HAIR = ['#2a1c16', '#15110f', '#7a4a22', '#1b1512', '#c9964a', '#221814', '#3a251a', '#120e0d'];

export const CAMERA = {
  fov: 20, azimuth: 21, elevation: 49,      // degrees; azimuth swings from the touchline to the front-left corner
  padX: 18, padTop: 16, padBottom: 18,      // px kept clear around the pitch
  follow: 0.1, followEase: 2.6,             // drift towards the action during playback
};

export const TIME = {                        // seconds
  tile: 0.17, moveMin: 0.3, windup: 0.17, follow: 0.34,
  ballMin: 0.3, ballMax: 1.7,
  tackle: 0.24, control: 0.14, reset: 0.75,
  goalHold: 1.5, aiThink: 0.14, aiShow: 0.24, aiSpeed: 1.2,
};

export const BALL_R = 0.125;
export const CARRY = 0.42;                   // how far in front of the feet a held ball is drawn
