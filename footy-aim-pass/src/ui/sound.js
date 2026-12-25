// A handful of synthesised sounds. Starts on the first user gesture; M mutes.
let ctx = null, muted = false, noiseBuf = null;
function ready() {
  if (muted) return false;
  if (!ctx) {
    if (!navigator.userActivation?.hasBeenActive) return false;
    ctx = new AudioContext();
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  return true;
}
function env(v, dur, attack = 0.004) {
  const g = ctx.createGain(), t = ctx.currentTime;
  g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(v, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  g.connect(ctx.destination); return g;
}
function tone(type, f0, f1, dur, v) {
  const o = ctx.createOscillator(), t = ctx.currentTime; o.type = type;
  o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
  o.connect(env(v, dur)); o.start(); o.stop(t + dur);
}
function hiss(freq, dur, v, attack, q = 0.8) {
  const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(); s.buffer = noiseBuf; s.loop = true;
  f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q; s.connect(f); f.connect(env(v, dur, attack)); s.start(); s.stop(ctx.currentTime + dur);
}
export const sound = {
  toggle() { muted = !muted; return muted; },
  kick(p = 0.5) { if (ready()) { tone('sine', 170, 48, 0.16, 0.25 + p * 0.35); hiss(900, 0.05, 0.12 + p * 0.15); } },
  touch() { if (ready()) tone('sine', 140, 70, 0.08, 0.16); },
  bounce(v = 0.3) { if (ready()) tone('sine', 120, 55, 0.1, Math.min(0.25, v)); },
  post() { if (ready()) { tone('triangle', 880, 820, 0.5, 0.3); tone('sine', 1310, 1290, 0.35, 0.12); } },
  whistle(n = 1) { if (ready()) for (let i = 0; i < n; i++) setTimeout(() => { tone('square', 2350, 2280, 0.2, 0.05); hiss(2400, 0.2, 0.09, 0.01, 6); }, i * 260); },
  cheer(v = 0.3) { if (ready()) { hiss(700, 1.9, v, 0.18, 0.5); hiss(1300, 1.4, v * 0.6, 0.3, 0.7); } },
};
