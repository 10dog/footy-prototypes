// DOM overlay: score bar, action dock, banners and the end card.
const el = (cls, html = '', tag = 'div') => { const n = document.createElement(tag); n.className = cls; n.innerHTML = html; return n; };

export class Hud {
  constructor(root) {
    this.on = {}; this.hoverTackle = () => {};
    this.bar = el('bar', `<span class="team t0">You</span><b class="score"><i>0</i><s></s><i>0</i></b><span class="team t1">Rivals</span>
      <span class="round"></span><span class="pips" role="img"><i></i><i></i><i></i></span>`);
    this.dockEl = el('dock', `<p class="hint" aria-live="polite"></p><div class="row">
      <div class="modes"><button data-a="move">Move</button><button data-a="kick">Kick</button></div>
      <button class="end" data-a="end">End turn</button></div>`);
    this.tagEl = el('tag', 'Tackle', 'button'); this.tagEl.hidden = true;
    this.bannerEl = el('banner'); this.goalEl = el('goal');
    this.endEl = el('final'); this.endEl.hidden = true;
    this.levelEl = el('level', '<button data-l="easy">Easy</button><button data-l="normal">Normal</button><button data-l="hard">Hard</button>');
    this.levelEl.setAttribute('role', 'group'); this.levelEl.setAttribute('aria-label', 'Rivals’ level');
    root.append(this.bar, this.dockEl, this.tagEl, this.bannerEl, this.goalEl, this.endEl, this.levelEl);
    this.$ = q => root.querySelector(q);
    const titles = { move: 'M', kick: 'K', end: 'Space' };
    this.dockEl.querySelectorAll('button').forEach(b => {
      b.title = titles[b.dataset.a];
      b.addEventListener('click', e => { this.on[b.dataset.a]?.(); if (e.detail) b.blur(); });
    });
    this.tagEl.title = 'T'; this.tagEl.tabIndex = -1;
    this.tagEl.addEventListener('click', () => { this.hoverTackle(false); this.on.tackle?.(); });
    this.tagEl.addEventListener('pointerenter', () => this.hoverTackle(true));
    this.tagEl.addEventListener('pointerleave', () => this.hoverTackle(false));
  }

  /** Rivals' level; takes effect from their next action. */
  level(now, onPick) {
    const all = [...this.levelEl.children], mark = l => all.forEach(b => { b.classList.toggle('on', b.dataset.l === l); b.setAttribute('aria-pressed', b.dataset.l === l); });
    all.forEach(b => b.addEventListener('click', e => { mark(b.dataset.l); onPick(b.dataset.l); if (e.detail) b.blur(); }));
    mark(now);
  }

  score(score, bump = -1) {
    this.bar.querySelectorAll('.score i').forEach((n, i) => { n.textContent = score[i]; n.classList.remove('bump'); if (i === bump) { void n.offsetWidth; n.classList.add('bump'); } });
  }
  status({ round, team, actionsLeft }) {
    this.$('.round').textContent = `Round ${round}/12`;
    const pips = this.$('.pips'); pips.dataset.team = team; pips.setAttribute('aria-label', `${actionsLeft} actions left`);
    [...pips.children].forEach((p, i) => p.classList.toggle('used', i >= actionsLeft));
    this.bar.dataset.team = team;
  }
  /** Show one action spent while it plays out. */
  spend(left) { [...this.$('.pips').children].forEach((p, i) => p.classList.toggle('used', i >= left)); }

  dock({ active, mode, canMove, canKick, nudgeEnd }) {
    this.dockEl.classList.toggle('idle', !active);
    const [m, k, e] = ['move', 'kick', 'end'].map(a => this.$(`[data-a=${a}]`));
    m.disabled = !active || !canMove; k.disabled = !active || !canKick; e.disabled = !active;
    m.classList.toggle('on', !!active && mode === 'move' && canMove); k.classList.toggle('on', !!active && mode === 'kick');
    e.classList.toggle('nudge', !!nudgeEnd);
  }
  hint(text, tone = '') { const h = this.$('.hint'); if (h.textContent !== text) h.textContent = text; h.dataset.tone = tone; }

  tag(at, hot = false) {
    this.tagEl.hidden = !at; if (!at) return;
    this.tagEl.style.transform = `translate(${Math.round(at.x)}px, ${Math.round(at.y)}px) translate(-50%, -100%)`; this.tagEl.classList.toggle('hot', hot);
  }

  banner(text, team) {
    const b = this.bannerEl; b.textContent = text; b.dataset.team = team; b.classList.remove('show'); void b.offsetWidth; b.classList.add('show');
  }
  turn(team, round) {
    this.status({ round, team, actionsLeft: 3 });
    this.banner(team ? 'Rivals’ turn' : round === 12 ? 'Last round' : 'Your turn', team);
    if (team) this.hint('Rivals’ turn');
  }
  goal(team, score, own) {
    this.score(score, team);
    const g = this.goalEl; g.textContent = own ? 'Own goal' : 'Goal'; g.dataset.team = team; g.classList.remove('show'); void g.offsetWidth; g.classList.add('show');
  }
  final(winner, score, again) {
    const title = winner === null ? 'Draw' : winner === 0 ? 'You win' : 'Rivals win';
    this.endEl.innerHTML = `<div class="card" role="dialog" aria-label="Full time"><p>Full time</p><h1 data-team="${winner ?? ''}">${title}</h1>
      <div class="big"><i class="t0">${score[0]}</i><s></s><i class="t1">${score[1]}</i></div><button>Rematch</button></div>`;
    this.endEl.hidden = false;
    const b = this.endEl.querySelector('button'); b.disabled = true;      // a stray Space or click must not skip the result
    setTimeout(() => { b.disabled = false; b.focus({ preventScroll: true }); }, 700);
    b.addEventListener('click', again, { once: true });
    this.dockEl.hidden = true;
  }
  closeFinal() { this.endEl.hidden = true; this.dockEl.hidden = false; }
}
