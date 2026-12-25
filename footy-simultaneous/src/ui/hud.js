import { TEAMS, TURN, clamp } from '../render/viewConfig.js';

const el = (cls, html = '', tag = 'div') => { const e = document.createElement(tag); e.className = cls; e.innerHTML = html; return e; };
const pct = (t) => `${(t / TURN) * 100}%`;
const ARROW = '<svg viewBox="0 0 40 16" aria-hidden="true"><path d="M1 8h30M25 1.5 33 8l-8 6.5" fill="none" stroke="currentColor" stroke-width="3.4"/></svg>';

export class Hud {
  constructor(root, on) {
    this.root = root;
    this.on = on;
    root.innerHTML = `
      <div class="hud">
        <div class="who"><b></b><span></span></div>
        <div class="score">
          <i class="t0"></i><b class="s0">0</b><span class="turn"></span><b class="s1">0</b><i class="t1"></i>
        </div>
        <div class="tools"><button data-do="mode"></button><button data-do="menu">Menu</button></div>
        <div class="story"></div>
        <div class="left"><button data-do="undo" title="Z">Undo</button><button data-do="clear">Clear all</button><button data-do="replay" title="R">Replay</button></div>
        <div class="dock">
          <div class="line"><button class="play" data-do="play" title="P" aria-label="Preview run"><svg viewBox="0 0 12 12"><path d="M2 1l9 5-9 5z" fill="currentColor"/></svg></button><span class="hint"></span><span class="clock"></span></div>
          <div class="lanes"><div class="track"><i class="tick" style="left:33.33%"></i><i class="tick" style="left:66.66%"></i><i class="head"></i></div></div>
        </div>
        <button class="ready" data-do="ready">Ready<small>Space</small></button>
        <div class="chip"><button data-do="kick">Kick<kbd>K</kbd></button><button data-do="tackle">Tackle<kbd>T</kbd></button><button data-do="wipe" aria-label="Clear player">✕</button></div>
        <div class="floats"></div>
        <div class="shout"><b></b><span></span></div>
      </div>
      <div class="card"></div>`;
    const q = (s) => root.querySelector(s);
    this.hud = q('.hud'); this.who = q('.who'); this.dock = q('.dock'); this.lanesEl = q('.lanes'); this.track = q('.track');
    this.head = q('.head'); this.hint = q('.hint'); this.clock = q('.clock'); this.chip = q('.chip'); this.floats = q('.floats');
    this.shoutEl = q('.shout'); this.card = q('.card'); this.scoreEl = q('.score'); this.storyEl = q('.story');
    this.btn = Object.fromEntries([...root.querySelectorAll('[data-do]')].map((b) => [b.dataset.do, b]));
    this.lanes = [0, 1, 2].map((i) => {
      const l = el('lane', `<em>${i + 1}</em><div class="bar"></div><div class="got"></div><div class="mark"></div>`);
      this.lanesEl.append(l);
      return { root: l, bar: l.querySelector('.bar'), got: l.querySelector('.got'), mark: l.querySelector('.mark') };
    });
    root.addEventListener('click', (e) => {
      const b = e.target.closest('[data-do]');
      if (!b || b.disabled) return;
      b.blur();
      on(b.dataset.do, b.dataset.v);
    });
    root.addEventListener('contextmenu', (e) => e.preventDefault());
    this.lanesEl.addEventListener('pointerdown', (e) => this.scrub(e));
    this.data = null;
    this.anchored = [];
  }

  // Grab a marker, or press anywhere on a player's lane to move his marker there.
  scrub(e) {
    if (!this.data || e.button) return;
    e.preventDefault();
    const r = this.track.getBoundingClientRect(), L = this.lanes.map((l) => l.root.getBoundingClientRect());
    let i = L.findIndex((b) => e.clientY < b.bottom);
    if (i < 0) i = 2;
    const d = this.data.lanes, id = d[i].kind ? d[i].id : d.find((l) => l.sel)?.kind ? this.data.sel : d[i].id;
    const go = (ev) => this.on('time', id, clamp((ev.clientX - r.left) / r.width, 0, 1) * TURN);
    const stop = () => { removeEventListener('pointermove', go); removeEventListener('pointerup', stop); removeEventListener('pointercancel', stop); this.stopScrub = null; };
    this.stopScrub = stop;
    addEventListener('pointermove', go); addEventListener('pointerup', stop); addEventListener('pointercancel', stop);
    this.on('scrubStart');
    go(e);
  }

  /** screen: title | plan | show | over | cover. Drives what is visible. */
  screen(name, team = null) {
    this.root.dataset.screen = name;
    this.root.dataset.team = team ?? '';
    if (name !== 'plan') { this.stopScrub?.(); this.chip.classList.remove('on'); this.chipAt = null; }
  }

  insets() {
    const h = innerHeight, s = this.scoreEl.getBoundingClientRect(), d = this.dock.getBoundingClientRect();
    return { top: s.bottom + 6, bottom: h - Math.min(d.top, this.btn.ready.getBoundingClientRect().top) + 6 };
  }

  score(state, mode, bump = -1) {
    const s = this.root;
    [0, 1].forEach((i) => {
      const b = s.querySelector('.s' + i);
      b.textContent = state.score[i];
      if (bump === i) { b.classList.remove('bump'); void b.offsetWidth; b.classList.add('bump'); }
    });
    s.querySelector('.t0').textContent = mode === 'ai' ? 'You' : 'P1';
    s.querySelector('.t1').textContent = mode === 'ai' ? 'CPU' : 'P2';
    s.querySelector('.turn').textContent = state.golden ? 'Golden goal' : `Turn ${Math.min(state.turn, state.maxTurns)}/${state.maxTurns}`;
    this.btn.mode.textContent = `Computer: ${mode === 'ai' ? 'on' : 'off'}`;
    this.btn.mode.title = mode === 'ai' ? 'Let a second player take over' : 'Let the computer play side 2';
  }

  story(text) { this.storyEl.innerHTML = text ? `<i>Last turn</i>${text}` : ''; }

  /** Which computer level is picked; the buttons live on the title and full-time cards. */
  level(v) { this.lv = v; for (const b of this.card.querySelectorAll('[data-do=level]')) b.setAttribute('aria-pressed', b.dataset.v === v); }

  levels() {
    const L = [['easy', 'Easy'], ['normal', 'Medium'], ['hard', 'Hard']];
    return `<div class="levels"><span>Computer</span>${L.map(([v, t]) => `<button data-do="level" data-v="${v}" aria-pressed="${v === (this.lv || 'easy')}">${t}</button>`).join('')}</div>`;
  }

  setWho(team, mode) {
    const t = TEAMS[team];
    this.who.firstElementChild.textContent = mode === 'ai' ? 'Your plan' : `Player ${team + 1}`;
    this.who.lastElementChild.innerHTML = t.dir > 0 ? `Attack ${ARROW}` : `<em class="flip">${ARROW}</em> Attack`;
  }

  plan(v) {
    this.data = v;
    this.hint.textContent = v.hint;
    this.hint.classList.toggle('alert', v.alert);
    this.btn.undo.disabled = !v.canUndo;
    this.btn.clear.disabled = !v.any;
    this.btn.play.disabled = !v.any;
    v.lanes.forEach((l, i) => {
      const n = this.lanes[i];
      n.root.classList.toggle('sel', l.sel);
      n.bar.style.width = pct(l.run);
      n.mark.className = 'mark ' + (l.kind || '');
      n.mark.style.left = `calc(var(--gut) + (100% - var(--gut)) * ${l.at / TURN})`;
      n.bar.style.width = `calc((100% - var(--gut)) * ${l.run / TURN})`;
      n.got.style.display = l.receive != null ? 'block' : 'none';
      n.got.style.left = `calc(var(--gut) + (100% - var(--gut)) * ${(l.receive || 0) / TURN})`;
    });
    this.time(v.t);
    const c = v.chip;
    this.chipAt = c;
    this.chip.classList.toggle('on', !!c);
    this.root.classList.toggle('aiming', v.aiming);
    if (c) {
      this.btn.kick.classList.toggle('set', c.kick);
      this.btn.tackle.classList.toggle('set', c.tackle);
      this.btn.tackle.style.display = c.canTackle ? '' : 'none';
      this.btn.wipe.style.display = c.canClear ? '' : 'none';
    }
  }

  time(t) { this.head.style.left = pct(t); this.clock.textContent = t.toFixed(2) + 's'; }

  planCleared() {
    this.data = null;
    this.stopScrub?.();
    this.chipAt = null;
    this.chip.classList.remove('on');
    this.root.classList.remove('aiming');
    for (const l of this.lanes) { l.root.classList.remove('sel'); l.bar.style.width = 0; l.mark.className = 'mark'; l.mark.style.left = 0; l.got.style.display = 'none'; }
    this.hint.textContent = '';
    this.hint.classList.remove('alert');
    this.btn.undo.disabled = this.btn.clear.disabled = this.btn.play.disabled = true;
    this.time(0);
  }

  float(text, x, z, cls = '') {
    const e = el('float ' + cls, text);
    this.floats.append(e);
    this.anchored.push({ e, x, z, t: 0 });
  }

  clearFloats() { for (const a of this.anchored) a.e.remove(); this.anchored.length = 0; }

  tick(dt, stage) {
    if (this.chipAt) {
      const c = this.chipAt, w = this.chip.offsetWidth, h = this.chip.offsetHeight, gap = 12;
      const head = stage.project(c.x, 3.3, c.z), foot = stage.project(c.x, 0, c.z), r = stage.pxPerMetre;
      const spots = [[head.x - w / 2, head.y - h], [foot.x - w / 2, foot.y + r * 0.75], [foot.x + r * 1.1, foot.y - r], [foot.x - r * 1.1 - w, foot.y - r]];
      const pts = c.avoid.map((p) => stage.project(...p));
      let best = null;
      spots.forEach(([x, y], i) => {
        const cx = clamp(x, 8, innerWidth - w - 8), cy = clamp(y, stage.insets.top, innerHeight - stage.insets.bottom - h);
        let cost = i + (Math.abs(cx - x) + Math.abs(cy - y)) * 0.1;
        for (const p of pts) if (p.x > cx - gap && p.x < cx + w + gap && p.y > cy - gap && p.y < cy + h + gap) cost += 10;
        if (!best || cost < best.cost) best = { cost, x: cx, y: cy };
      });
      this.chip.style.transform = `translate(${Math.round(best.x)}px,${Math.round(best.y)}px)`;
    }
    for (const a of [...this.anchored]) {
      a.t += dt;
      if (a.t > 1.25) { a.e.remove(); this.anchored.splice(this.anchored.indexOf(a), 1); continue; }
      const p = stage.project(a.x, 2.7 + a.t * 0.5, a.z), w = a.e.offsetWidth / 2 + 6;
      a.e.style.transform = `translate(${clamp(p.x, w, innerWidth - w)}px,${Math.max(stage.insets.top + 10, p.y)}px) translate(-50%,-50%) scale(${Math.min(1, 0.6 + a.t * 4)})`;
      a.e.style.opacity = a.t > 0.95 ? (1.25 - a.t) / 0.3 : 1;
    }
  }

  shout(big, small = '', cls = '') {
    const s = this.shoutEl;
    s.className = 'shout';
    void s.offsetWidth;
    s.firstElementChild.textContent = big;
    s.lastElementChild.textContent = small;
    s.className = 'shout on ' + cls;
  }

  hush() { this.shoutEl.className = 'shout'; }

  // ------------------------------------------------------------ cards

  show(kind, html, team = '') {
    this.card.innerHTML = html;
    this.card.className = 'card on ' + kind;
    this.card.dataset.team = team;
  }

  hideCard() { this.card.className = 'card'; this.card.innerHTML = ''; }

  title() {
    this.show('title', `<h1><span>Footy</span><span>Simultaneous</span></h1><p>Plan in secret. Play at once.</p>
      <div class="row"><button class="big" data-do="start-hotseat">2 Players</button><button class="big alt" data-do="start-ai">v Computer</button></div>${this.levels()}
      <ul><li><b>Drag player</b> Run</li><li><b>Drag ball</b> Kick</li><li><b>T</b> Tackle</li><li><b>Space</b> Ready</li></ul>`);
  }

  handover(team) {
    this.show('handover', `<p>Pass to</p><h1>Player ${team + 1}</h1><div class="way ${team ? 'flip' : ''}">${ARROW}</div><button class="big" data-do="take">Start planning</button>`, team);
  }

  over(state, mode) {
    const w = state.winner, name = w == null ? 'Draw' : mode === 'ai' ? (w ? 'Computer wins' : 'You win') : `Player ${w + 1} wins`;
    this.show('over', `<h1>${name}</h1><div class="final"><b data-team="0">${state.score[0]}</b><i></i><b data-team="1">${state.score[1]}</b></div>
      <div class="row"><button class="big" data-do="rematch">Rematch</button><button class="big alt" data-do="menu">Menu</button></div>${mode === 'ai' ? this.levels() : ''}`, w ?? '');
  }
}
