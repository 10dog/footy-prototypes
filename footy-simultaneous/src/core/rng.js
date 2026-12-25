// Small seeded generator (mulberry32). State is readable so a turn can be replayed.
export function createRng(seed = 1) {
  let s = seed >>> 0;
  const rng = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  rng.save = () => s;
  rng.load = (v) => { s = v >>> 0; };
  return rng;
}
export const pick = (rng, list) => list[Math.floor(rng() * list.length)];
export const range = (rng, a, b) => a + (b - a) * rng();
