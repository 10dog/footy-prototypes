// Small promise-based tween clock. `fast` finishes every tween at once (used by tests).
export const ease = {
  linear: t => t,
  out: t => 1 - (1 - t) ** 3,
  in: t => t * t,
  inOut: t => t * t * (3 - 2 * t),
  back: t => 1 + 2.2 * (t - 1) ** 3 + 1.2 * (t - 1) ** 2,
};
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const damp = (a, b, rate, dt) => lerp(a, b, 1 - Math.exp(-rate * dt));
export function dampAngle(a, b, rate, dt) {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2; else if (d < -Math.PI) d += Math.PI * 2;
  return a + d * (1 - Math.exp(-rate * dt));
}
/** Smooth keyframes: [[t, value], ...] */
export function keys(t, k) {
  if (t <= k[0][0]) return k[0][1];
  for (let i = 1; i < k.length; i++) if (t <= k[i][0]) {
    return lerp(k[i - 1][1], k[i][1], ease.inOut((t - k[i - 1][0]) / (k[i][0] - k[i - 1][0])));
  }
  return k[k.length - 1][1];
}

export class Clock {
  constructor() { this.items = new Set(); this.fast = false; this.speed = 1; }
  tween(dur, fn, curve = ease.inOut) {
    if (this.fast || dur <= 0) { fn(1); return Promise.resolve(); }
    return new Promise(done => this.items.add({ t: 0, dur, fn, curve, done }));
  }
  wait(dur) { return this.tween(dur, () => {}); }
  setFast(on) {
    this.fast = on;
    if (on) for (const it of [...this.items]) { this.items.delete(it); it.fn(1); it.done(); }
  }
  update(dt) {
    for (const it of [...this.items]) {
      it.t += dt * this.speed;
      const k = Math.min(1, it.t / it.dur);
      it.fn(it.curve(k));
      if (k >= 1) { this.items.delete(it); it.done(); }
    }
  }
}
