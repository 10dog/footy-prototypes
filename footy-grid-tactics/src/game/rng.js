// mulberry32 with its whole state in one integer, so it can live inside the game state.
export function next(holder) {
  let a = (holder.rng = (holder.rng + 0x6d2b79f5) | 0);
  a = Math.imul(a ^ (a >>> 15), a | 1);
  a ^= a + Math.imul(a ^ (a >>> 7), a | 61);
  return ((a ^ (a >>> 14)) >>> 0) / 4294967296;
}
