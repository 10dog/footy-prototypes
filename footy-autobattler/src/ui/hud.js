// Everything drawn over the match itself: scoreboard, controls, short messages and the goal banner.
import { h, ICON, CALL_TEXT } from './dom.js';

export class Hud {
  constructor(root, { onPause, onSpeed }) {
    this.root = root; this.last = {};
    this.nameL = h('span.team'); this.nameR = h('span.team.right'); this.dotL = h('i.kit'); this.dotR = h('i.kit');
    this.sL = h('b'); this.sR = h('b'); this.clock = h('span.clock'); this.half = h('span.half');
    this.call = h('div.call'); this.toast = h('div.toast', { role: 'status' }); this.tag = h('div.tag'); this.banner = h('div.goal');
    this.pause = h('button.round', { 'aria-label': 'Pause', onclick: onPause, html: ICON.pause });
    this.speed = h('button.round.speed', { 'aria-label': 'Speed', onclick: onSpeed }, '1x');
    root.append(this.tag,
      h('div.bar', {}, this.call,
        h('div.board', {}, h('div.side', {}, this.dotL, this.nameL), h('div.score', {}, this.sL, h('i', {}, '-'), this.sR), h('div.side.r', {}, this.nameR, this.dotR), h('div.time', {}, this.half, this.clock)),
        h('div.controls', {}, this.pause, this.speed)),
      this.toast, this.banner);
  }
  show(on) { this.root.classList.toggle('on', on); if (!on) this.clearBanner(); }
  teams(teams) {
    this.nameL.textContent = teams[0].name; this.nameR.textContent = teams[1].name;
    this.dotL.style.background = teams[0].colors.shirt; this.dotR.style.background = teams[1].colors.shirt;
    this.last = {}; this.toast.className = 'toast'; this.clearBanner();
  }
  set(key, el, v) { if (this.last[key] !== v) { this.last[key] = v; el.textContent = v; return true; } }
  update(s, call, speed, paused) {
    const bump = (el) => { el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump'); };
    const first = this.last.l === undefined;
    if (this.set('l', this.sL, s.score[0]) && !first) bump(this.sL);
    if (this.set('r', this.sR, s.score[1]) && !first) bump(this.sR);
    const c = Math.max(0, Math.ceil(s.clock));
    this.set('c', this.clock, `0:${String(c).padStart(2, '0')}`);
    this.clock.classList.toggle('late', c <= 8 && s.phase === 'play');
    this.set('h', this.half, s.half === 1 ? '1st half' : '2nd half');
    this.set('call', this.call, CALL_TEXT[call]);
    this.set('sp', this.speed, `${speed}x`);
    if (this.last.p !== paused) { this.last.p = paused; this.pause.innerHTML = paused ? ICON.play : ICON.pause; this.pause.setAttribute('aria-label', paused ? 'Resume' : 'Pause'); }
  }
  /** Follow the player on the ball with a name tag. pos: css pixels or null. */
  follow(name, pos) {
    this.tag.classList.toggle('on', !!pos);
    if (!pos) return;
    this.set('tag', this.tag, name);
    this.tag.style.transform = `translate(${pos.x.toFixed(1)}px,${pos.y.toFixed(1)}px) translate(-50%,-100%)`;
  }
  say(text) {
    clearTimeout(this.sayT); this.toast.textContent = text; this.toast.className = 'toast'; void this.toast.offsetWidth; this.toast.className = 'toast on';
    this.sayT = setTimeout(() => (this.toast.className = 'toast'), 1500);
  }
  quiet() { clearTimeout(this.sayT); this.toast.className = 'toast'; }
  goal({ ours, title, name, from, color }) {
    this.toast.className = 'toast';
    this.banner.replaceChildren(h('div.word', { 'aria-label': title }, [...title].map((c, i) => h('span', { style: `animation-delay:${i * 45}ms` }, c === ' ' ? '\u00a0' : c))), h('div.who', { style: `--kit:${color}` }, h('i.kit', { style: `background:${color}` }), name, from ? h('small', {}, `from ${from}`) : ''));
    this.banner.className = `goal on ${ours ? 'ours' : 'theirs'}`;
  }
  clearBanner() { if (this.banner.className !== 'goal') this.banner.className = 'goal'; }
}
