import { clamp, PITCH } from '../render/theme.js';

// The human's editable plan for the coming turn. Plain data plus a few safe edits.
export function createPlanner(getState) {
  const p = {
    kick: null, runs: {}, loft: 0, spin: 0, dribble: false, selected: null, hover: null,
    get state() { return getState(); },
    player(id) { return getState().players.find((q) => q.id === id); },
    get carrier() {
      const s = getState(), o = s.ball.ownerId;
      const q = o == null ? null : p.player(o);
      return q && q.team === 0 ? q : null;
    },
    aim(angle, power) { p.kick = { angle, power: clamp(power, 0.02, 1), loft: p.loft, spin: p.spin }; },
    nudge({ loft = 0, spin = 0, angle = 0, power = 0 }) {
      p.shape(p.loft + loft, p.spin + spin);
      if (p.kick) { p.kick.angle += angle; p.kick.power = clamp(p.kick.power + power, 0.02, 1); }
    },
    shape(loft, spin) {
      p.loft = clamp(loft, 0, 1); p.spin = clamp(spin, -1, 1);
      if (p.kick) { p.kick.loft = p.loft; p.kick.spin = p.spin; }
    },
    run(id, x, z) {
      p.runs[id] = { x: clamp(x, -PITCH.halfL + 0.5, PITCH.halfL - 0.5), z: clamp(z, -PITCH.halfW + 0.5, PITCH.halfW - 0.5) };
    },
    stop(id) { const q = p.player(id); if (q.run) p.runs[id] = { x: q.x, z: q.z }; else delete p.runs[id]; },
    clearKick() { p.kick = null; },
    reset() { p.kick = null; p.runs = {}; p.loft = p.spin = 0; p.dribble = false; p.selected = p.hover = null; },
    toPlan() { return { kick: p.carrier && p.kick ? { ...p.kick } : null, runs: JSON.parse(JSON.stringify(p.runs)) }; },
  };
  return p;
}
