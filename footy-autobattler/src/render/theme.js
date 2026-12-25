// Shared look: colours, camera and animation tunables for everything drawn.
export const PALETTE = {
  sky: 0xffeccb, sun: 0xffedc4, skyFill: 0xfff3e4, groundFill: 0xd3dcae,
  grassA: '#8fcf63', grassB: '#7dc255', grassOut: '#a9dc7c', line: '#fffbea',
  board: '#fff3d9', boardCoral: '#ff6f5b', boardTeal: '#35bdc0', boardButter: '#ffcf56', boardNavy: '#27375a',
  post: '#ffffff', net: '#ffffff', trunk: '#b0764a', leafA: '#6fb653', leafB: '#86c95e', leafC: '#f2b84b',
  boot: '#2a2f45', glove: '#ffd44f', navy: '#1f2a44',
};

export const PITCH = { halfL: 20, halfW: 12.5, goalHalf: 2.5, goalH: 2.2, goalDepth: 1.7, boardH: 0.62, boardGap: 0.25 };

export const VIEW = {
  lead: 10,              // sim steps computed ahead of what is drawn (gives kicks a wind-up)
  fov: 30, elevation: 52, // degrees
  marginX: 0.985, marginTop: 0.8, marginBottom: 0.97, // how much of the screen the pitch may use
  followX: 0.15, followZ: 0.16, followZoom: 0.93, followRate: 1.7,
  goalZoom: 0.56, goalTime: 2.6, goalSlow: 0.42, goalSlowTime: 1.0,
  figureScale: 1.04, ballRadius: 0.23,
};

export const DEFAULT_KITS = [
  { shirt: '#ff6b57', shorts: '#fff3dc', socks: '#ff6b57', trim: '#fff3dc' },
  { shirt: '#3fa9d8', shorts: '#1f3f66', socks: '#3fa9d8', trim: '#ffffff' },
];

/** Accepts whatever colour shape a team carries and returns a full kit. */
export function kitOf(colors, team = 0) {
  const base = DEFAULT_KITS[team];
  const css = (v) => (typeof v === 'number' ? '#' + v.toString(16).padStart(6, '0') : v);
  if (!colors) return base;
  if (typeof colors !== 'object') return { ...base, shirt: css(colors), socks: css(colors) };
  const c = Array.isArray(colors) ? { shirt: colors[0], shorts: colors[1] } : colors;
  const shirt = css(c.shirt ?? c.primary ?? c.main ?? base.shirt);
  return {
    shirt, shorts: css(c.shorts ?? c.secondary ?? base.shorts),
    socks: css(c.socks ?? shirt), trim: css(c.trim ?? c.accent ?? c.shorts ?? c.secondary ?? base.trim),
  };
}

export function keeperKitOf(colors, team) {
  const base = KEEPER_KITS[team];
  return colors?.keeper ? { ...base, shirt: colors.keeper, socks: colors.keeper } : base;
}
export const KEEPER_KITS = [
  { shirt: '#ffc93f', shorts: '#27375a', socks: '#ffc93f', trim: '#27375a' },
  { shirt: '#9b7fd4', shorts: '#2c2850', socks: '#9b7fd4', trim: '#ffffff' },
];

export const HAIR_STYLES = ['short', 'buzz', 'bald', 'curly', 'afro', 'long', 'ponytail', 'mohawk', 'bun'];
export function lookOf(def) {
  const l = def?.look ?? {};
  const style = HAIR_STYLES.includes(l.hairStyle) ? l.hairStyle : 'short';
  return { skin: l.skin ?? '#d9a07a', hair: l.hair ?? '#3a2a22', hairStyle: style };
}

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
export const damp = (rate, dt) => 1 - Math.exp(-rate * dt);
export const wrapAngle = (a) => { a = (a + Math.PI) % (Math.PI * 2); return a < 0 ? a + Math.PI : a - Math.PI; };
