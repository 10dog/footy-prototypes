import { clamp } from '../render/theme.js';

const MAX_PULL = 7.5, DEAD = 0.7, CLICK_PX = 6, GRAB = 1.35;

// Mouse and keyboard. Left button plans, right button swings the camera, wheel sets loft.
export function createControls(canvas, stage, planner, { canPlan, onPlay, onMute, onView }) {
  const keys = new Set();
  let drag = null;       // {kind:'kick'|'run'|'place'|'orbit', ...}
  const mouse = { x: 0, y: 0, over: false };

  // Longest pull that still fits on screen in this direction, so full power is always reachable.
  function reach(angle) {
    const b = planner.state.ball, dx = -Math.cos(angle), dz = -Math.sin(angle);
    let best = 2;
    for (let r = 2; r <= MAX_PULL; r += 0.25) {
      const s = stage.project(b.x + dx * r, 0, b.z + dz * r);
      if (s.x < 12 || s.y < 12 || s.x > stage.size.w - 12 || s.y > stage.size.h - 12) break;
      best = r;
    }
    return best;
  }
  function handle() {
    const k = planner.kick; if (!k) return null;
    const b = planner.state.ball, r = DEAD + (reach(k.angle) - DEAD) * k.power;
    return { x: b.x - Math.cos(k.angle) * r, z: b.z - Math.sin(k.angle) * r };
  }

  function pick(px, py) {
    const feet = stage.ground(px, py), chest = stage.ground(px, py, 1.1), h = handle();
    if (!feet) return null;
    if (h && Math.hypot(feet.x - h.x, feet.z - h.z) < 0.95) return { knob: true };
    let best = null, bd = GRAB;
    for (const p of planner.state.players) {
      if (p.team !== 0) continue;
      const d = Math.min(Math.hypot(feet.x - p.x, feet.z - p.z), Math.hypot(chest.x - p.x, chest.z - p.z));
      if (d < bd) { bd = d; best = { id: p.id }; }
    }
    const c = planner.carrier, b = planner.state.ball;
    if (c && Math.hypot(feet.x - b.x, feet.z - b.z) < Math.min(bd, 1.1)) best = { id: c.id };
    return best;
  }

  function pullTo(px, py) {
    const g = stage.ground(px, py); if (!g) return;
    const b = planner.state.ball, vx = b.x - g.x, vz = b.z - g.z, d = Math.hypot(vx, vz);
    if (d < DEAD) { planner.clearKick(); return; }
    const a = Math.atan2(vz, vx);
    planner.aim(a, clamp((d - DEAD) / (reach(a) - DEAD), 0, 1));
  }
  const runTo = (id, px, py) => { const g = stage.ground(px, py); if (g) planner.run(id, g.x, g.z); };

  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture?.(e.pointerId);
    if (e.button === 2) { drag = drag || { kind: 'orbit', x: e.clientX, y: e.clientY, moved: 0 }; return; }
    if (e.button !== 0 || !canPlan()) return;
    const hit = pick(e.clientX, e.clientY), c = planner.carrier;
    const at = { x: e.clientX, y: e.clientY, moved: 0 };
    if (hit?.knob) drag = { ...at, kind: 'kick', live: true };
    else if (hit) {
      const ball = c && c.id === hit.id && !e.shiftKey && !planner.dribble;
      drag = { ...at, kind: ball ? 'kick' : 'run', id: hit.id };
    } else if (planner.selected != null) { drag = { ...at, kind: 'place', id: planner.selected, live: true }; runTo(planner.selected, e.clientX, e.clientY); }
    else drag = null;
  });

  canvas.addEventListener('pointermove', (e) => {
    mouse.x = e.clientX; mouse.y = e.clientY; mouse.over = true;
    if (!drag) return;
    drag.moved = Math.max(drag.moved, Math.hypot(e.clientX - drag.x, e.clientY - drag.y));
    if (drag.kind === 'orbit') {
      if (drag.moved > CLICK_PX) stage.addOrbit(e.movementX * 0.0022, e.movementY * 0.0016);
      return;
    }
    if (!canPlan()) { drag = null; return; }
    if (drag.moved > CLICK_PX) drag.live = true;
    if (!drag.live) return;
    if (drag.kind === 'kick') { planner.selected = null; pullTo(e.clientX, e.clientY); }
    else { if (drag.kind === 'run') planner.selected = drag.id; runTo(drag.id, e.clientX, e.clientY); }
  });

  function release(e) {
    const d = drag;
    if (!d) return;
    if ((d.kind === 'orbit') !== (e.button === 2)) return;
    drag = null;
    if (d.kind === 'orbit') {
      if (d.moved <= CLICK_PX && canPlan()) cancel(pick(e.clientX, e.clientY));
      return;
    }
    if (!canPlan()) return;
    if (!d.live) planner.selected = planner.selected === d.id ? null : d.id;   // plain click selects
    else planner.selected = null;
  }
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', () => { drag = null; });
  canvas.addEventListener('pointerleave', () => { mouse.over = false; });
  addEventListener('contextmenu', (e) => e.preventDefault());

  // Right click / Esc: drop whatever is under the cursor, else the selection, else the kick.
  function cancel(hit) {
    const c = planner.carrier;
    if (hit?.id != null && c?.id !== hit.id) { planner.stop(hit.id); planner.selected = null; }
    else if (planner.selected != null) planner.selected = null;
    else if (planner.kick) planner.clearKick();
    else if (hit?.id != null) planner.stop(hit.id);
  }

  addEventListener('wheel', (e) => {
    e.preventDefault();
    if (!canPlan()) return;
    const px = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY;
    planner.nudge({ loft: clamp(-px / 100, -1, 1) * 0.05 });
  }, { passive: false });

  addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.code === 'Space') { e.preventDefault(); if (!e.repeat) onPlay(); return; }
    if (e.code.startsWith('Arrow')) e.preventDefault();
    if (e.code === 'KeyM' && !e.repeat) onMute();
    if (e.code === 'KeyC' && !e.repeat) onView?.();
    if (!canPlan()) return;
    if (e.code === 'Escape') { drag = null; cancel(null); }
    if (e.code === 'KeyR' && !e.repeat) planner.dribble = !planner.dribble;
    keys.add(e.code);
  });
  addEventListener('keyup', (e) => keys.delete(e.code));
  addEventListener('blur', () => { keys.clear(); drag = null; });

  return {
    handle,
    cancelDrag() { if (drag?.kind !== 'orbit') drag = null; },
    get dragging() { return !!drag && drag.kind !== 'orbit'; },
    update(dt) {
      if (!canPlan()) { canvas.style.cursor = 'default'; planner.hover = null; return; }
      const ax = (a, b) => (keys.has(a) ? 1 : 0) - (keys.has(b) ? 1 : 0);
      const loft = ax('KeyE', 'KeyQ'), spin = ax('KeyD', 'KeyA'), turn = ax('ArrowRight', 'ArrowLeft'), pow = ax('ArrowUp', 'ArrowDown');
      if (loft || spin || turn || pow) planner.nudge({ loft: loft * dt * 0.7, spin: spin * dt * 1.2, angle: turn * dt * 0.35, power: pow * dt * 0.35 });
      const hit = !drag && mouse.over ? pick(mouse.x, mouse.y) : null;
      planner.hover = hit?.id ?? null;
      canvas.style.cursor = drag ? (drag.kind === 'orbit' ? 'move' : 'grabbing') : hit ? 'grab' : planner.selected != null ? 'crosshair' : 'default';
    },
  };
}
