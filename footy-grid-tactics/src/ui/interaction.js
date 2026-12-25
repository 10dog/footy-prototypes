// The human's turn: turns pointer and keys into one clear intent, previews it, and commits it on click.
import { legalMoves, canKick, canTackle, previewKick } from '../game/rules.js';
import { tileX, tileZ } from '../render/config.js';

export class Interaction {
  constructor({ canvas, picker, overlay, pitch, figures, stage, hud, getState, isBusy, commit }) {
    Object.assign(this, { canvas, picker, overlay, pitch, figures, stage, hud, getState, isBusy, commit });
    this.selected = null; this.mode = 'move'; this.moves = []; this.pointer = null; this.intent = null; this.armed = ''; this.touch = false; this.lastSpace = 0;
    canvas.addEventListener('pointermove', e => { this.pointer = [e.clientX, e.clientY]; if (e.pointerType !== 'touch') this.hover(); });
    canvas.addEventListener('pointerleave', e => { if (e.pointerType !== 'touch') { this.pointer = null; this.hover(); } });   // a lifted finger leaves its preview up
    canvas.addEventListener('pointerdown', e => { if (e.button === 0) this.click(e); else if (e.button === 2) this.back(); });
    canvas.addEventListener('contextmenu', e => e.preventDefault());
    addEventListener('keydown', e => this.key(e));
    hud.on = { move: () => this.setMode('move'), kick: () => this.setMode('kick'), tackle: () => this.doTackle(), end: () => this.end() };
    hud.hoverTackle = on => { this.tagHot = on; this.hover(); };
  }

  get active() { const s = this.getState(); return !this.isBusy() && !s.over && s.team === 0; }
  player(id) { return this.getState().players[id]; }

  /** Call whenever the state settles. keep: player to stay on if they still have something to do. */
  refresh(keep = null) {
    this.overlay.clear(); this.glow(false);
    if (this.touch) this.pointer = null;                    // no finger is still pointing at the last tap
    if (!this.active) { this.selected = null; this.moves = []; this.intent = null; this.tagHot = false; this.canvas.style.cursor = 'default'; this.hud.hint(''); this.hud.dock({ active: false }); this.hud.tag(null); return; }
    const s = this.getState(), own = s.players.filter(p => p.team === 0);
    this.can = new Map(own.map(p => [p.id, { moves: legalMoves(s, p.id), kick: canKick(s, p.id), tackle: canTackle(s, p.id) }]));
    const useful = id => { const o = this.can.get(id); return o && (o.moves.length > 0 || o.kick || o.tackle !== null); };
    const holder = own.find(p => p.id === s.ball.ownerId);
    const near = () => own.filter(p => !p.keeper && this.can.get(p.id).moves.length)
      .sort((a, b) => this.toBall(a) - this.toBall(b))[0]?.id ?? null;
    this.select(useful(keep) ? keep : holder ? holder.id : near());
  }
  toBall(p) { const b = this.getState().ball; return Math.hypot(tileX(p.c) - b.x, tileZ(p.r) - b.z); }

  select(id, kick = false) {
    this.selected = id; this.mode = kick && id !== null && this.can.get(id).kick ? 'kick' : 'move';
    this.moves = id === null ? [] : this.can.get(id).moves; this.armed = '';
    this.draw(); this.hover();
  }
  setMode(m) { if (this.active && this.selected !== null && (m === 'move' || this.can.get(this.selected).kick)) this.select(this.selected, m === 'kick'); }
  back() { if (this.active) { if (this.mode === 'kick') this.setMode('move'); else this.select(null); } }
  end() { if (this.active) this.commit({ type: 'end' }); }

  /** Best player for the tackle on offer: the selected one if adjacent, otherwise anyone who is. */
  tackler() {
    if (this.selected !== null && this.can.get(this.selected).tackle !== null) return this.selected;
    for (const [id, o] of this.can) if (o.tackle !== null) return id;
    return null;
  }
  doTackle() { const id = this.active ? this.tackler() : null; if (id !== null) this.commit({ type: 'tackle', id }); }

  resolve() {
    if (this.tagHot && this.tackler() !== null) return { kind: 'tackle', id: this.tackler() };
    if (!this.pointer) return null;
    const s = this.getState(), hit = this.picker.at(...this.pointer), { tile, goal, figure } = hit;
    const me = this.selected, holds = me !== null && this.can.get(me).kick;
    const on = tile && s.players.find(p => p.c === tile.c && p.r === tile.r), body = figure && s.players[figure.id];

    if (goal && holds) return this.kickAt(goal);
    if (this.mode === 'kick') {
      // a team-mate's torso means "to them"; above the shoulders you are looking at the tile behind
      const mate = body && body.team === 0 && body.id !== me && figure.h < 0.82 ? body : null;
      const to = mate || tile;
      if (!to || (on && on.id === me && !mate)) return hit.ball || on ? { kind: 'back' } : null;
      return this.kickAt({ c: to.c, r: to.r });
    }
    if (hit.ball && s.players[s.ball.ownerId]?.team === 0) return { kind: 'ball', id: s.ball.ownerId };
    const mv = tile && this.moves.find(m => m.c === tile.c && m.r === tile.r);
    if (mv) return { kind: 'move', move: mv };
    const who = on || body;
    if (!who) return tile ? { kind: 'none', tile } : null;
    if (who.team === 0) return who.id === me ? { kind: holds ? 'ball' : 'self', id: me } : { kind: 'select', id: who.id };
    const t = this.tackler();
    if (t !== null && this.can.get(t).tackle === who.id) return { kind: 'tackle', id: t };
    return tile ? { kind: 'none', tile, foe: who.id === s.ball.ownerId } : null;
  }
  kickAt(target) {
    const preview = previewKick(this.getState(), this.selected, target);
    return preview && { kind: 'kick', target, preview };
  }

  hover() {
    if (!this.active) return;
    const it = this.intent = this.resolve(), O = this.overlay;
    O.setPath(it?.kind === 'move' ? it.move.path : null);
    O.setKick(it?.kind === 'kick' ? it.preview : null);
    this.glow(it?.kind === 'kick' && it.preview.onGoal);
    this.canvas.style.cursor = !it || it.kind === 'none' || it.kind === 'self' ? 'default' : it.kind === 'kick' ? 'crosshair' : 'pointer';
    this.draw(); this.hint();
  }
  glow(on) { this.pitch.goals[1].glowGoal = on ? 0.2 : 0; }

  draw() {
    const O = this.overlay, it = this.intent, me = this.selected, kicking = this.mode === 'kick';
    const key = `${me}|${kicking}|${this.moves.length}`;
    if (key !== this.drawn || !O.tiles.some(t => t.userData.base)) O.setReach(kicking ? null : this.moves);
    this.drawn = key;
    const rings = {};
    for (const [id, o] of this.can) if (kicking || o.moves.length || o.kick) rings[id] = kicking ? 'mate' : 'can';
    if (it?.kind === 'select') rings[it.id] = 'hover';
    if (it?.kind === 'tackle') rings[it.id] = 'hover';
    if (me !== null) rings[me] = 'on';
    O.setRings(rings);
    const holds = me !== null && this.can.get(me).kick;
    O.ballHint = it?.kind === 'ball' ? 2 : holds && !kicking ? 1 : 0;
    const t = kicking ? null : this.tackler(), target = t === null ? null : this.figures[this.can.get(t).tackle];
    O.setTackle(target, it?.kind === 'tackle'); this.hud.tag(target && this.stage.toScreen(target.x, 1.28, target.z), it?.kind === 'tackle');
    const left = [...this.can.values()].some(o => o.moves.length || o.kick || o.tackle !== null);
    this.hud.dock({ active: true, mode: this.mode, canMove: this.moves.length > 0, canKick: holds, nudgeEnd: !left });
  }

  hint() {
    const it = this.intent, me = this.selected, o = me !== null && this.can.get(me);
    let text, tone = '';
    if (it?.kind === 'kick') {
      const p = it.preview, shot = it.target.c > 9;
      if (shot && !p.onGoal) [text, tone] = ['Too far out', 'warn'];
      else if (shot) [text, tone] = p.chance >= 0.75 ? ['Great chance', 'good'] : p.chance >= 0.45 ? ['Decent chance', ''] : ['Slim chance', 'warn'];
      else if (p.risk === 'contested') [text, tone] = [p.chance < 0.4 ? 'Likely to be cut out' : 'Could be cut out', 'warn'];
      else [text, tone] = ['Clear pass', 'good'];
    } else if (it?.kind === 'tackle') text = 'Tackle';
    else if (it?.kind === 'none' && it.foe) text = 'Get next to them to tackle';
    else if (it?.kind === 'move' && it.move.ball) [text, tone] = ['Collect the ball', 'good'];
    else if (it?.kind === 'ball') text = 'Kick';
    else if (me === null) text = 'Pick a player';
    else if (this.mode === 'kick') text = 'Pick a target';
    else if (o.kick) text = o.moves.length ? 'Pick a tile, or click the ball to kick' : 'Click the ball to kick';
    else text = o.moves.length ? 'Pick a tile to run to' : 'Already moved';
    if (this.touch && this.armed && (it?.kind === 'move' || it?.kind === 'kick')) text = (it.kind === 'move' && !it.move.ball ? 'Run here' : text) + ': tap again';
    this.hud.hint(text, tone);
  }

  click(e) {
    if (!this.active) return;
    this.pointer = [e.clientX, e.clientY]; this.touch = e.pointerType === 'touch'; this.hover();
    const it = this.intent;
    // touch has no hover: first tap previews, second tap on the same spot commits
    if (e.pointerType === 'touch' && it && (it.kind === 'move' || it.kind === 'kick')) {
      const key = JSON.stringify(it.kind === 'move' ? [it.move.c, it.move.r] : it.target);
      if (this.armed !== key) { this.armed = key; this.hint(); return; }
    }
    if (!it) { if (this.mode !== 'kick') this.select(null); return; }
    const id = this.selected;
    if (it.kind === 'move') this.commit({ type: 'move', id, c: it.move.c, r: it.move.r });
    else if (it.kind === 'kick') this.commit({ type: 'kick', id, ...it.target });
    else if (it.kind === 'tackle') this.commit({ type: 'tackle', id: it.id });
    else if (it.kind === 'select') this.select(it.id);
    else if (it.kind === 'ball') this.select(it.id, true);
    else if (it.kind === 'back') this.back();
    else if (it.kind === 'none') this.overlay.nope(it.tile.c, it.tile.r);
  }

  key(e) {
    if (e.key === ' ') {                                    // mashing Space through the rivals' turn must not throw yours away
      const now = performance.now(), mashed = now - this.lastSpace < 500; this.lastSpace = now;
      if (mashed) { if (document.activeElement?.tagName !== 'BUTTON') e.preventDefault(); return; }
    }
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || !this.active) return;
    const onButton = document.activeElement?.tagName === 'BUTTON', k = e.key.toLowerCase();
    if (k === ' ') { if (!onButton) { e.preventDefault(); this.end(); } }
    else if (k === 'escape') this.back();
    else if (k === 'k') {
      const h = this.getState().ball.ownerId;
      if (this.mode === 'kick') this.setMode('move'); else if (this.can.get(h)?.kick) this.select(h, true);
    } else if (k === 'm') this.setMode('move');
    else if (k === 't') this.doTackle();
    else if (k === 'tab' && !onButton) {
      e.preventDefault();
      const ids = [...this.can].filter(([, o]) => o.moves.length || o.kick || o.tackle !== null).map(([id]) => id);
      if (ids.length) this.select(ids[(ids.indexOf(this.selected) + (e.shiftKey ? ids.length - 1 : 1) + ids.length) % ids.length]);
    }
  }
}
