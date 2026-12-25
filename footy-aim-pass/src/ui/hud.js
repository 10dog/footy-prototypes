import { clamp } from '../render/theme.js';

const loftName = (v) => (v < 0.04 ? 'Along ground' : v < 0.25 ? 'Low' : v < 0.5 ? 'Lifted' : v < 0.78 ? 'High' : 'Chip');
const pct = (v) => Math.round(v * 100);

export function createHud(root, planner, { onPlay, onRematch, onMute, onView, levels, getLevel, setLevel }) {
  root.innerHTML = `
    <div class="board">
      <b class="t red">REDS</b><b class="score"><i>0</i><s>-</s><i>0</i></b><b class="t blue">BLUES</b><span class="turn"></span>
    </div>
    <div class="streak"><span>Passes in a row</span><b>0</b><em>Best 0</em></div>
    <div class="shot">
      <div class="mode"><button data-m="0">Kick</button><button data-m="1" title="R, or Shift-drag">Dribble</button></div>
      <svg class="cueball" viewBox="-54 -54 108 108" aria-label="Loft and bend">
        <circle r="50" class="cb-ball"/><path d="M-46 0H46M0 -46V46" class="cb-cross"/><path class="cb-trace"/><circle r="9" class="cb-dot"/>
      </svg>
      <dl>
        <dt>Power</dt><dd data-r="power"></dd><div class="bar"><i></i></div>
        <dt>Loft <kbd>Q</kbd><kbd>E</kbd></dt><dd data-r="loft"></dd>
        <dt>Bend <kbd>A</kbd><kbd>D</kbd></dt><dd data-r="bend"></dd>
      </dl>
    </div>
    <div class="go"><p class="hint"></p><button class="play">Play turn<small>Space</small></button></div>
    <div class="tags"></div>
    <div class="banner"><b></b><span></span></div>
    <div class="opts"><button class="view" title="Switch camera (C)">Side view</button><button class="level" title="Change level"></button><button class="mute" title="Sound (M)">Sound on</button></div>
    <div class="end" hidden><div class="card"><h1></h1><p class="fs"></p><ul></ul><div class="lv"></div><button class="again">Play again</button></div></div>`;
  const $ = (s) => root.querySelector(s);
  const el = {
    scores: root.querySelectorAll('.score i'), turn: $('.turn'), streak: $('.streak'), run: $('.streak b'), best: $('.streak em'),
    shot: $('.shot'), dot: $('.cb-dot'), trace: $('.cb-trace'), ball: $('.cueball'), power: $('[data-r=power]'), loft: $('[data-r=loft]'), bend: $('[data-r=bend]'), bar: $('.bar i'),
    modes: root.querySelectorAll('.mode button'), hint: $('.hint'), play: $('.play'), tags: $('.tags'), banner: $('.banner'), end: $('.end'), mute: $('.mute'), view: $('.view'), level: $('.level'), lv: $('.lv'),
  };
  const press = (b, f) => b.addEventListener('click', () => { b.blur(); f(); });
  press(el.play, onPlay); press($('.again'), onRematch);
  press(el.mute, () => { el.mute.textContent = onMute() ? 'Sound off' : 'Sound on'; });
  press(el.view, () => { el.view.textContent = onView() ? 'Top-down' : 'Side view'; });
  const showLevel = () => {
    el.level.textContent = levels.find((l) => l.id === getLevel())?.name || 'Normal';
    [...el.lv.children].forEach((b, i) => b.classList.toggle('on', levels[i].id === getLevel()));
  };
  const pickLevel = (id) => { setLevel(id); showLevel(); };
  levels.forEach((l) => { const b = document.createElement('button'); b.textContent = l.name; press(b, () => pickLevel(l.id)); el.lv.append(b); });
  press(el.level, () => pickLevel(levels[(levels.findIndex((l) => l.id === getLevel()) + 1) % levels.length].id));
  showLevel();
  el.modes.forEach((b) => press(b, () => { planner.dribble = b.dataset.m === '1'; }));

  // Cue-ball widget: strike lower for loft, left or right for bend.
  const setBall = (e) => {
    const r = el.ball.getBoundingClientRect();
    let x = ((e.clientX - r.left) / r.width - 0.5) * 2.5, y = ((e.clientY - r.top) / r.height - 0.5) * 2.5;
    const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; }
    planner.shape(y < 0.08 ? 0 : y, Math.abs(x) < 0.08 ? 0 : x);
  };
  el.ball.addEventListener('pointerdown', (e) => { el.ball.setPointerCapture(e.pointerId); setBall(e); });
  el.ball.addEventListener('pointermove', (e) => { if (e.buttons & 1) setBall(e); });
  el.ball.addEventListener('dblclick', () => planner.shape(0, 0));

  const text = (n, s) => { if (n.textContent !== s) n.textContent = s; };
  const tags = [];
  const label = (cls) => { const d = document.createElement('div'); d.className = 'tag ' + cls; d.hidden = true; el.tags.append(d); return d; };
  const apexL = label('apex'), powL = label('pow'), endL = label('fate');
  const place = (d, s) => { d.style.transform = `translate(${s.x.toFixed(1)}px,${s.y.toFixed(1)}px) translate(-50%,-100%)`; };
  let bannerT = 0, lastRun = 0;

  return {
    clickMute() { el.mute.click(); },
    clickView() { el.view.click(); },
    tag(str, p, cls = '') { const d = label(cls); d.textContent = str; d.hidden = false; tags.push({ d, p: { ...p }, t: 0 }); if (tags.length > 5) tags.shift().d.remove(); },
    banner(big, small = '', cls = '', hold = 1.4) {
      el.banner.className = 'banner on ' + cls; el.banner.firstChild.textContent = big; el.banner.lastChild.textContent = small; bannerT = hold;
    },
    showEnd(state, stats) {
      const [a, b] = state.score, win = a > b, draw = a === b;
      $('.end h1').textContent = draw ? 'All square' : win ? 'You win' : 'Blues win';
      $('.end .card').className = 'card ' + (draw ? '' : win ? 'win' : 'lose');
      $('.fs').innerHTML = `<b class="red">${a}</b><i>-</i><b class="blue">${b}</b>`;
      $('.end ul').innerHTML = [['Best run of passes', state.bestStreak[0], state.bestStreak[1]], ['Passes completed', stats.pass[0], stats.pass[1]], ['Balls won', stats.won[0], stats.won[1]]]
        .map(([n, x, y]) => `<li><b>${x}</b><span>${n}</span><b>${y}</b></li>`).join('');
      el.end.hidden = false;
    },
    hideEnd() { el.end.hidden = true; },
    get endShown() { return !el.end.hidden; },
    update(dt, state, { planning, info, hint, project }) {
      el.scores.forEach((n, i) => { const s = String(state.score[i]); if (n.textContent !== s) { n.textContent = s; if (s !== '0') { n.classList.remove('pop'); void n.offsetWidth; n.classList.add('pop'); } } });
      text(el.turn, `Turn ${Math.min(state.turn, state.maxTurns)}/${state.maxTurns}`);
      const run = state.passStreak[0];
      text(el.run, String(run)); text(el.best, `Best ${state.bestStreak[0]}`);
      if (run > lastRun) { el.run.classList.remove('pop'); void el.run.offsetWidth; el.run.classList.add('pop'); }
      lastRun = run; el.streak.classList.toggle('hot', run >= 3);
      const mine = planning && !!planner.carrier;
      el.shot.classList.toggle('off', !mine);
      const L = planner.loft, S = planner.spin, k = planner.kick;
      const n = Math.max(1, Math.hypot(L, S)), dx = (S / n) * 39, dy = (L / n) * 39;
      el.dot.setAttribute('cx', dx); el.dot.setAttribute('cy', dy); el.trace.setAttribute('d', `M0 0L${dx} ${dy}`);
      text(el.power, k ? `${pct(k.power)}%` : '-'); el.bar.style.width = k ? `${pct(k.power)}%` : '0';
      text(el.loft, loftName(L)); text(el.bend, Math.abs(S) < 0.03 ? 'Straight' : `${S < 0 ? 'Left' : 'Right'} ${pct(Math.abs(S))}`);
      el.modes.forEach((b, i) => b.classList.toggle('on', (i === 1) === planner.dribble));
      el.play.disabled = !planning; text(el.hint, planning ? hint : '');
      const a = planning && info.apex, w = planning && info.power, z = planning && info.fate;
      apexL.hidden = !a; powL.hidden = !w;
      endL.hidden = !z;
      if (z) { text(endL, z.to ? (z.hot ? `Too hard for No. ${z.to}` : `To No. ${z.to}`) : z.goal ? 'On target' : 'Out of play'); endL.classList.toggle('good', z.goal || (!!z.to && !z.hot)); place(endL, project(z.x, 0.6, z.z)); }
      if (a) { text(apexL, `${a.y.toFixed(1)}m`); const s = project(a.x, a.y + 0.35, a.z); place(apexL, s); }
      if (w) { text(powL, `${pct(w.v)}%`); const s = project(w.x, 0, w.z); place(powL, { x: s.x + 34, y: s.y + 8 }); }
      for (let i = tags.length - 1; i >= 0; i--) {
        const t = tags[i]; t.t += dt;
        if (t.t > 1.25) { t.d.remove(); tags.splice(i, 1); continue; }
        const s = project(t.p.x, (t.p.y || 0) + 2.6, t.p.z), hw = t.d.offsetWidth / 2 + 6;
        place(t.d, { x: clamp(s.x, hw, innerWidth - hw), y: clamp(s.y - 22 * (1 - Math.exp(-4 * t.t)), 40, innerHeight - 6) });
        t.d.style.opacity = clamp((1.25 - t.t) * 4, 0, 1);
      }
      if (bannerT > 0 && (bannerT -= dt) <= 0) el.banner.classList.remove('on');
    },
  };
}
