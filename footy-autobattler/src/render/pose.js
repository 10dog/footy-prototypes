// Pose channels, keyframed action clips and the procedural run cycle. No three import: plain numbers.
import { clamp, lerp, smooth } from './theme.js';

const NAMES = [
  'pitch', 'roll', 'yaw', 'lift', 'plant', 'py', 'pelY',       // whole body. pitch - = lean forward, roll + = to own right
  'spP', 'spY', 'spR', 'hdP', 'hdY',                           // spine, head
  'hLp', 'hLr', 'kL', 'aL', 'hRp', 'hRr', 'kR', 'aR',          // hips (p fwd, r outward), knees, ankles
  'sLp', 'sLr', 'eL', 'sRp', 'sRr', 'eR',                      // shoulders, elbows
];
export const CH = Object.fromEntries(NAMES.map((n, i) => [n, i]));
export const CHANNELS = NAMES.length;
export const LIMB = { thigh: 0.36, shin: 0.36, ankle: 0.09, heel: -0.08, toe: 0.2 };

const MIRROR = NAMES.map((n) => {
  if (n[1] === 'L') return CH[n[0] + 'R' + n.slice(2)];
  if (n[1] === 'R') return CH[n[0] + 'L' + n.slice(2)];
  return CH[n];
});
const FLIPS = new Set([CH.roll, CH.yaw, CH.pelY, CH.spY, CH.spR, CH.hdY]);

/** keys: [[time, {channel: value}], ...]. Each channel eases between the keys that mention it. */
function clip(keys, { fadeIn = 0.06, fadeOut = 0.18, loop = 0, rate = 30 } = {}) {
  const tracks = new Map();
  for (const [t, p] of keys) for (const n in p) {
    if (!(n in CH)) throw new Error('unknown pose channel ' + n);
    if (!tracks.has(CH[n])) tracks.set(CH[n], []);
    tracks.get(CH[n]).push([t, p[n]]);
  }
  return { tracks: [...tracks], legs: tracks.has(CH.hLp), start: keys[0][0], end: keys[keys.length - 1][0], fadeIn, fadeOut, loop, rate };
}

export function applyClip(pose, c, t, mirror = false, weight = 1) {
  if (c.loop) t = c.start + ((((t - c.start) % c.loop) + c.loop) % c.loop);
  else if (t < c.start - c.fadeIn || t > c.end + c.fadeOut) return false;
  const w = weight * (c.loop ? 1 : Math.min(smooth((t - c.start + c.fadeIn) / c.fadeIn), smooth((c.end + c.fadeOut - t) / c.fadeOut)));
  for (const [ch, keys] of c.tracks) {
    let v = keys[0][1];
    if (t >= keys[keys.length - 1][0]) v = keys[keys.length - 1][1];
    else for (let i = 1; i < keys.length; i++) if (t < keys[i][0]) {
      const a = keys[i - 1], b = keys[i];
      v = t <= a[0] ? a[1] : lerp(a[1], b[1], smooth((t - a[0]) / (b[0] - a[0])));
      break;
    }
    const out = mirror ? MIRROR[ch] : ch;
    if (mirror && FLIPS.has(ch)) v = -v;
    pose[out] = lerp(pose[out], v, w);
  }
  return true;
}

// Times on kick clips are relative to ball contact, authored for the right foot.
export const CLIPS = {
  shot: clip([
    [-0.17, { hRp: -0.95, kR: 1.75, aR: -0.6, hLp: 0.35, kL: 0.45, pitch: -0.06, spY: -0.45, pelY: -0.35, sLp: 0.7, sLr: 1.25, eL: 0.4, sRp: -0.9, sRr: 0.55, eR: 0.5, plant: 1, hdP: -0.25 }],
    [-0.02, { hRp: 0.05, kR: 0.7, aR: -0.75, hLp: 0.12, kL: 0.35, pitch: -0.1, spY: 0.1, pelY: 0.05, sLp: 0.2, sLr: 1.35, sRp: -0.3, sRr: 0.7 }],
    [0.08, { hRp: 1.25, kR: 0.08, aR: -0.75, hLp: -0.05, kL: 0.2, pitch: 0.05, spY: 0.5, pelY: 0.4, spP: -0.3, sLp: -0.6, sLr: 0.9, sRp: 0.7, sRr: 0.6, eR: 0.5, lift: 0.02 }],
    [0.2, { hRp: 1.72, kR: 0.12, aR: -0.6, hLp: -0.12, kL: 0.12, pitch: 0.16, spY: 0.6, pelY: 0.55, spP: -0.42, sLp: -0.9, sLr: 0.7, sRp: 1.05, sRr: 0.45, lift: 0.1, hdP: 0.05 }],
    [0.42, { hRp: 0.7, kR: 0.55, aR: 0, hLp: 0.05, kL: 0.35, pitch: -0.08, spY: 0.2, pelY: 0.1, spP: -0.1, sLp: -0.3, sLr: 0.4, sRp: 0.4, sRr: 0.3, lift: 0 }],
  ], { fadeIn: 0.09, fadeOut: 0.2, rate: 48 }),
  pass: clip([
    [-0.13, { hRp: -0.6, kR: 0.95, aR: 0.1, hLp: 0.22, kL: 0.35, pitch: -0.08, spY: -0.2, pelY: -0.25, sLp: 0.4, sLr: 0.75, eL: 0.5, sRp: -0.5, sRr: 0.45, eR: 0.5, plant: 1 }],
    [0.0, { hRp: 0.25, kR: 0.35, aR: 0.1, hLp: 0.05, kL: 0.3, pelY: 0.15, sLp: 0.1, sLr: 0.8, sRp: 0 }],
    [0.11, { hRp: 0.95, kR: 0.12, aR: 0.15, hLp: -0.05, kL: 0.22, pitch: 0, spY: 0.25, pelY: 0.4, sLp: -0.35, sLr: 0.5, sRp: 0.55, sRr: 0.35 }],
    [0.28, { hRp: 0.45, kR: 0.4, aR: 0, hLp: 0.05, kL: 0.3, pitch: -0.06, spY: 0.05, pelY: 0.05 }],
  ], { fadeIn: 0.08, fadeOut: 0.16, rate: 42 }),
  poke: clip([
    [0, { plant: 1, pitch: -0.22, hRp: 0.4, kR: 0.65, hLp: 0.2, kL: 0.55, sLp: 0.4, sLr: 0.7, sRp: -0.4, sRr: 0.6 }],
    [0.1, { plant: 1, pitch: -0.36, hRp: 1.05, kR: 0.14, aR: 0.15, hLp: -0.25, kL: 0.45, spY: 0.28, sLp: -0.3, sLr: 0.95, sRp: 0.5, sRr: 0.7 }],
    [0.26, { plant: 1, pitch: -0.14, hRp: 0.4, kR: 0.5, hLp: 0.1, kL: 0.35, spY: 0.05 }],
  ], { fadeIn: 0.05, fadeOut: 0.14, rate: 36 }),
  chest: clip([
    [0, { pitch: 0.22, spP: 0.28, hdP: -0.15, sLp: -0.35, sLr: 1.05, eL: 0.4, sRp: -0.35, sRr: 1.05, eR: 0.4 }],
    [0.14, { pitch: 0.1, spP: 0.12, hdP: -0.2, sLp: -0.15, sLr: 0.85, sRp: -0.15, sRr: 0.85 }],
    [0.28, { pitch: -0.06, spP: 0, hdP: 0, sLp: 0.1, sLr: 0.4, sRp: 0.1, sRr: 0.4 }],
  ], { fadeIn: 0.05, fadeOut: 0.14, rate: 30 }),
  head: clip([
    [0, { lift: 0.18, pitch: 0.18, spP: 0.22, hdP: 0.35, sLp: 0.4, sLr: 0.95, sRp: 0.4, sRr: 0.95 }],
    [0.12, { lift: 0.24, pitch: -0.22, spP: -0.28, hdP: -0.45, sLp: -0.2, sLr: 0.8, sRp: -0.2, sRr: 0.8 }],
    [0.28, { lift: 0, pitch: -0.06, spP: 0, hdP: 0 }],
  ], { fadeIn: 0.05, fadeOut: 0.14, rate: 32 }),
  slide: clip([
    [0, { plant: 1, pitch: -0.15, hRp: 0.6, kR: 0.8, hLp: 0.3, kL: 1.0, py: 0.7 }],
    [0.12, { plant: 0, py: 0.27, pitch: 0.95, roll: -0.18, hRp: 0.55, hRr: 0.12, kR: 0.05, aR: 0.25, hLp: 1.0, hLr: 0.45, kL: 2.05, aL: -0.4, spP: -0.35, hdP: -0.45, sRp: 0.5, sRr: 1.2, eR: 0.3, sLp: -1.15, sLr: 0.5, eL: 0.1 }],
    [0.55, { plant: 0, py: 0.25, pitch: 1.02, roll: -0.22, hRp: 0.5, kR: 0.12, hLp: 1.05, kL: 2.1, spP: -0.45, sRp: 0.8, sRr: 1.35, sLp: -1.25 }],
    [0.78, { plant: 0.4, py: 0.42, pitch: 0.1, roll: 0, hRp: 1.2, hRr: 0, kR: 1.7, hLp: 0.5, hLr: 0.1, kL: 1.9, spP: -0.3, hdP: 0, sRp: 0.3, sRr: 0.4, sLp: -0.4 }],
  ], { fadeIn: 0.05, fadeOut: 0.22, rate: 26 }),
  stumble: clip([
    [0, { pitch: -0.3, spP: -0.2, sLp: 0.8, sRp: 0.3 }],
    [0.14, { pitch: -0.75, roll: 0.25, spP: -0.4, hdP: 0.35, sLp: 2.1, sLr: 0.9, eL: 0.4, sRp: 1.2, sRr: 1.3, eR: 0.5, hLp: 1.1, kL: 1.0, hRp: -0.1, kR: 1.5, plant: 1 }],
    [0.32, { pitch: -0.95, roll: -0.15, spP: -0.35, sLp: 1.5, sLr: 0.6, sRp: 2.0, sRr: 0.7, hLp: 0.4, kL: 1.7, hRp: 1.35, kR: 1.2 }],
    [0.55, { pitch: -0.4, roll: 0, spP: -0.25, hdP: 0, sLp: 0.5, sLr: 0.8, sRp: 0.6, sRr: 0.8, hLp: 0.8, kL: 1.1, hRp: 0.3, kR: 0.8 }],
  ], { fadeIn: 0.05, fadeOut: 0.25, rate: 24 }),
  // Keeper dive to own right.
  dive: clip([
    [-0.1, { plant: 1, pitch: -0.25, roll: 0.15, hLp: 0.9, kL: 1.5, hRp: 0.8, kR: 1.5, hRr: 0.3, sLp: 0.4, sLr: 0.5, sRp: 0.4, sRr: 0.6 }],
    [0.05, { plant: 0.6, py: 0.72, roll: 0.7, pitch: -0.1, hLp: 0.1, hLr: 0.4, kL: 0.1, hRp: 0.4, kR: 0.8, sLp: 2.3, sLr: 0.2, eL: 0.4, sRp: 2.4, sRr: 0.2, eR: 0.3 }],
    [0.22, { plant: 0, py: 0.82, roll: 1.42, pitch: 0, spR: 0.12, hLp: -0.15, hLr: 0.5, kL: 0.35, hRp: 0.35, hRr: 0, kR: 0.9, sLp: 2.85, sLr: 0.15, eL: 0.1, sRp: 3.05, sRr: 0.05, eR: 0.05, hdP: 0.25 }],
    [0.45, { plant: 0, py: 0.24, roll: 1.62, spR: 0.05, hLp: 0.3, hLr: 0.25, kL: 0.7, hRp: 0.6, kR: 1.1, sLp: 2.6, sRp: 2.9, eL: 0.4, eR: 0.2 }],
    [0.8, { plant: 0, py: 0.22, roll: 1.5, hLp: 0.7, hLr: 0.1, kL: 1.2, hRp: 0.8, kR: 1.4, sLp: 1.7, sRp: 2.1, eL: 0.9, eR: 0.7 }],
    [1.1, { plant: 0.7, py: 0.45, roll: 0.45, pitch: -0.35, spR: 0, hLp: 1.2, kL: 1.7, hRp: 0.5, kR: 1.9, sLp: 0.9, sRp: 0.9, sRr: 0.5, hdP: 0 }],
  ], { fadeIn: 0.06, fadeOut: 0.3, rate: 30 }),
  // Celebrations, looping.
  joyJump: clip([
    [0, { plant: 1, lift: 0, hLp: 0.65, kL: 1.2, hRp: 0.6, kR: 1.2, pitch: -0.2, sLp: 0.2, sLr: 0.5, eL: 1.2, sRp: 0.2, sRr: 0.5, eR: 1.6, hdP: 0 }],
    [0.16, { lift: 0.12, hLp: 0.1, kL: 0.1, hRp: 0.1, kR: 0.1, pitch: 0.02, sRp: 2.4, eR: 0.6 }],
    [0.32, { lift: 0.62, hLp: 0.5, kL: 1.3, hRp: 0.05, kR: 0.7, pitch: 0.12, spP: 0.1, sLp: 0.9, sLr: 1.1, eL: 0.6, sRp: 3.0, sRr: 0.2, eR: 0.15, hdP: 0.25 }],
    [0.5, { lift: 0.05, hLp: 0.2, kL: 0.35, hRp: 0.1, kR: 0.3, pitch: 0, sRp: 2.5, eR: 0.9 }],
    [0.64, { lift: 0, hLp: 0.65, kL: 1.2, hRp: 0.6, kR: 1.2, pitch: -0.2, spP: 0, sLp: 0.2, sLr: 0.5, eL: 1.2, sRp: 0.2, sRr: 0.5, eR: 1.6, hdP: 0 }],
  ], { loop: 0.64, rate: 26 }),
  joyArms: clip([
    [0, { plant: 1, hLp: 0.3, kL: 0.6, hRp: 0.3, kR: 0.6, lift: 0, sLp: 2.7, sLr: 0.45, eL: 0.5, sRp: 2.7, sRr: 0.45, eR: 0.5, roll: -0.08, hdP: 0.2 }],
    [0.2, { lift: 0.26, hLp: 0.05, kL: 0.25, hRp: 0.05, kR: 0.25, sLp: 3.0, eL: 0.05, sRp: 3.0, eR: 0.05, roll: 0 }],
    [0.4, { lift: 0, hLp: 0.3, kL: 0.6, hRp: 0.3, kR: 0.6, sLp: 2.7, eL: 0.5, sRp: 2.7, eR: 0.5, roll: 0.08 }],
    [0.6, { lift: 0.26, hLp: 0.05, kL: 0.25, hRp: 0.05, kR: 0.25, sLp: 3.0, eL: 0.05, sRp: 3.0, eR: 0.05, roll: 0 }],
    [0.8, { lift: 0, hLp: 0.3, kL: 0.6, hRp: 0.3, kR: 0.6, sLp: 2.7, eL: 0.5, sRp: 2.7, eR: 0.5, roll: -0.08 }],
  ], { loop: 0.8, rate: 26 }),
  // Upper body only: legs keep running underneath.
  joyPlane: clip([
    [0, { roll: 0.24, spR: 0.12, sLp: 0.05, sLr: 1.5, eL: 0.05, sRp: 0.05, sRr: 1.5, eR: 0.05, hdP: 0.2, spP: 0.05 }],
    [0.45, { roll: -0.24, spR: -0.12 }],
    [0.9, { roll: 0.24, spR: 0.12, sLp: 0.05, sLr: 1.5, eL: 0.05, sRp: 0.05, sRr: 1.5, eR: 0.05, hdP: 0.2, spP: 0.05 }],
  ], { loop: 0.9, rate: 18 }),
  kneeSlide: clip([
    [0, { plant: 0, py: 0.44, pitch: 0.28, hLp: 0.12, hLr: 0.22, kL: 1.95, aL: -0.7, hRp: 0.12, hRr: 0.22, kR: 1.95, aR: -0.7, spP: 0.22, hdP: 0.3, sLp: 0.35, sLr: 1.85, eL: 0.15, sRp: 0.35, sRr: 1.85, eR: 0.15 }],
    [0.35, { sLr: 2.15, sRr: 2.15, eL: 0.6, eR: 0.6, pitch: 0.2 }],
    [0.7, { plant: 0, py: 0.44, pitch: 0.28, sLr: 1.85, sRr: 1.85, eL: 0.15, eR: 0.15 }],
  ], { loop: 0.7, rate: 16 }),
  gutted: clip([
    [0, { plant: 1, pitch: -0.05, spP: -0.18, hdP: -0.4, sLp: 2.35, sLr: 0.75, eL: 2.3, sRp: 2.35, sRr: 0.75, eR: 2.3, hLp: 0.12, kL: 0.22, hRp: 0.1, kR: 0.2 }],
    [1.2, { spP: -0.26, hdP: -0.5 }],
    [2.4, { plant: 1, pitch: -0.05, spP: -0.18, hdP: -0.4, sLp: 2.35, sLr: 0.75, eL: 2.3, sRp: 2.35, sRr: 0.75, eR: 2.3, hLp: 0.12, kL: 0.22, hRp: 0.1, kR: 0.2 }],
  ], { loop: 2.4, rate: 7 }),
  droop: clip([
    [0, { plant: 1, pitch: -0.5, spP: -0.25, hdP: -0.2, sLp: 0.75, sLr: 0.15, eL: 0.25, sRp: 0.75, sRr: 0.15, eR: 0.25, hLp: 0.75, kL: 0.5, hRp: 0.75, kR: 0.5 }],
    [0.9, { spP: -0.32 }],
    [1.8, { plant: 1, pitch: -0.5, spP: -0.25, hdP: -0.2, sLp: 0.75, sLr: 0.15, eL: 0.25, sRp: 0.75, sRr: 0.15, eR: 0.25, hLp: 0.75, kL: 0.5, hRp: 0.75, kR: 0.5 }],
  ], { loop: 1.8, rate: 7 }),
};

const swingAngle = (v) => clamp(0.22 + 0.088 * v, 0, 0.95);
const runAmount = (v) => clamp((v - 1.5) / 5, 0, 1);
/** Share of a stride each foot spends on the grass. Below half there is a moment of flight. */
const stanceShare = (v) => lerp(0.52, 0.33, runAmount(v));

/** Metres covered by one left+right stride: exactly what keeps the planted foot still. */
export function strideLength(v, scale) {
  return (2 * (LIMB.thigh + LIMB.shin + LIMB.ankle * 0.6) * scale * Math.sin(swingAngle(v))) / stanceShare(v);
}

/** One leg through the stride. pos: +1 fully forward .. -1 fully back, up: 0..1 knee lift, load: 0..1 landing bend, w: time since landing. */
function legCycle(phase, share) {
  let w = phase / (Math.PI * 2) - 0.25; w -= Math.floor(w);
  if (w < share) return { w, pos: 1 - (2 * w) / share, up: 0, load: 1 - w / share };
  const q = (w - share) / (1 - share);
  return { w, pos: -Math.cos(Math.PI * q), up: Math.sin(Math.PI * q) ** 0.75, load: q ** 3 };
}

/** Which feet carry weight right now: [left, right]. */
export function feetDown(phase, v) {
  const share = stanceShare(v);
  return [0, Math.PI].map((p) => { const { w } = legCycle(phase + p, share); return w > 0.03 && w < share - 0.01; });
}

/**
 * Standing / walking / running / side-stepping.
 * phase: stride angle, fwd & side: velocity in the figure's own frame (m/s), t: seconds, tired 0..1, keeper: bool
 */
export function locomotion(pose, phase, fwd, side, t, tired, keeper) {
  const v = Math.hypot(fwd, side), move = smooth(v / 1.1), run = runAmount(v), share = stanceShare(v);
  const f = v > 0.05 ? fwd / v : 1, s = v > 0.05 ? side / v : 0;
  const swing = swingAngle(v) * move, legL = legCycle(phase, share), legR = legCycle(phase + Math.PI, share);
  const breath = Math.sin(t * (2 + tired * 2.5)) * (0.025 + tired * 0.045) * (1 - run);
  const sL = Math.sin(phase);

  const crouch = keeper ? 1 : 0.35, still = 1 - move;
  pose.fill(0);
  pose[CH.plant] = 1; pose[CH.py] = 0.8;
  pose[CH.pitch] = -(0.05 + 0.1 * move + 0.2 * run) * f - still * 0.08 * crouch;
  pose[CH.roll] = s * 0.12 * move;
  // Airborne between one foot leaving and the other landing.
  const air = Math.max(legL.w < 0.5 ? legL.w - share : 0, legR.w < 0.5 ? legR.w - share : 0);
  pose[CH.lift] = air > 0 ? 0.13 * run * Math.sin((Math.PI * air) / (0.5 - share)) : 0;
  pose[CH.pelY] = -0.24 * sL * move * f;
  pose[CH.spY] = (0.24 + 0.3 * run) * sL * move * f;
  pose[CH.spP] = -0.05 - 0.07 * run + breath - tired * 0.08 * (1 - run);
  pose[CH.hdP] = 0.07 + 0.2 * run - tired * 0.1;

  for (const L of [true, false]) {
    const sn = L ? sL : -sL, { pos, up, load } = L ? legL : legR;
    const hip = pos * swing * f + (0.06 + 0.2 * run) * move + still * 0.32 * crouch;
    const knee = still * 0.62 * crouch + move * (0.04 + (0.16 + 0.12 * run) * load + up * (0.8 + 1.1 * run));
    const flat = -0.8 * Math.max(0, -pos * f) ** 2 * (0.4 + 0.6 * run) + up * (0.3 - 0.75 * run) + 0.18 * Math.max(0, pos * f);
    pose[L ? CH.hLp : CH.hRp] = hip;
    pose[L ? CH.kL : CH.kR] = knee;
    pose[L ? CH.aL : CH.aR] = clamp(flat * move - (pose[CH.pitch] + hip - knee), -1, 0.6);
    pose[L ? CH.hLr : CH.hRr] = 0.05 + still * 0.13 * crouch + Math.abs(s) * 0.16 * move + (L ? -1 : 1) * s * pos * swing;
    const arm = -sn * (0.35 + 0.75 * run) * move * f;
    pose[L ? CH.sLp : CH.sRp] = arm + 0.05 + still * (keeper ? 0.6 : 0.12) + breath;
    pose[L ? CH.sLr : CH.sRr] = 0.17 + 0.1 * run + still * (keeper ? 0.5 : 0.08) + Math.abs(s) * 0.25;
    pose[L ? CH.eL : CH.eR] = 0.3 + 1.15 * run + 0.3 * Math.max(0, arm) + still * (keeper ? 0.7 : 0.15);
  }
  pose[CH.spR] = still * Math.sin(t * 0.9) * 0.03;
}

/** Height of the pelvis that puts the lowest foot exactly on the ground. */
export function plantedHeight(pose) {
  let low = 0;
  for (const L of [true, false]) {
    const th = pose[CH.pitch] + pose[L ? CH.hLp : CH.hRp], sh = th - pose[L ? CH.kL : CH.kR];
    const ft = sh + pose[L ? CH.aL : CH.aR], c = Math.cos(pose[L ? CH.hLr : CH.hRr]);
    const ankle = -(LIMB.thigh * Math.cos(th) + LIMB.shin * Math.cos(sh));
    const sole = Math.min(LIMB.heel * Math.sin(ft), LIMB.toe * Math.sin(ft)) - LIMB.ankle * Math.cos(ft);
    low = Math.min(low, (ankle + sole) * c);
  }
  return -low;
}
