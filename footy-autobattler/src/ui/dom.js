// Tiny element builder plus the drawn bits (faces, badges, icons).
export function h(tag, props = {}, ...kids) {
  const [name, ...cls] = tag.split('.');
  const el = document.createElement(name || 'div');
  if (cls.length) el.className = cls.join(' ');
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'html') el.innerHTML = v;
    else if (k === 'class') el.className += ' ' + v;
    else if (k === 'style') el.style.cssText += v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat(3).filter((x) => x !== null && x !== undefined && x !== false));
  return el;
}

export const ROLE_SHORT = { gk: 'GK', def: 'DEF', mid: 'MID', fwd: 'FWD' };
export const CALL_TEXT = { push: 'Push Up', hold: 'Hold Shape', wide: 'Play Wide' };
/** What the other lot are doing. */
export const STYLE_TEXT = { push: 'push up', hold: 'sit back', wide: 'play wide' };

const HAIR = {
  bald: () => '',
  buzz: (c) => `<path d="M13 23Q12 9 24 9T35 23Q32 15 24 15T13 23Z" fill="${c}"/>`,
  short: (c) => `<path d="M12 24Q10 7 25 7Q37 8 36 23Q33 17 27 16Q18 17 15 16Q13 19 12 24Z" fill="${c}"/>`,
  curly: (c) => `<g fill="${c}"><circle cx="14" cy="17" r="4.5"/><circle cx="17" cy="11.5" r="4.8"/><circle cx="24" cy="9" r="5"/><circle cx="31" cy="11.5" r="4.8"/><circle cx="34" cy="17" r="4.5"/></g>`,
  mohawk: (c) => `<path d="M20 17L20.500 5Q24 2 28 5L28 17Q24 14 20 17Z" fill="${c}"/>`,
  long: (c) => `<path d="M12 25Q10 8 24 8T36 25Q34 17 26 15Q17 17 14.500 19Z" fill="${c}"/>`,
  ponytail: (c) => `<circle cx="36" cy="14" r="4.500" fill="${c}"/><path d="M12 23Q11 8 24 8T36 23Q32 15 24 15T12 23Z" fill="${c}"/>`,
  bun: (c) => `<circle cx="24" cy="6.500" r="5" fill="${c}"/><path d="M12 23Q11 9 24 9T36 23Q32 15 24 15T12 23Z" fill="${c}"/>`,
};
const BEHIND = {
  afro: (c) => `<circle cx="24" cy="18" r="16.500" fill="${c}"/>`,
  long: (c) => `<path d="M10 21Q10 7 24 7T38 21L38 36L10 36Z" fill="${c}"/>`,
};

/** Head and shoulders in the same colours as the 3D figure. */
export function face(def, shirt = '#ff6b57') {
  const l = def.look ?? {}, skin = l.skin ?? '#d19a6e', hair = l.hair ?? '#2b211d', st = l.hairStyle ?? 'short';
  return `<svg viewBox="0 0 48 48" class="face" aria-hidden="true">${BEHIND[st]?.(hair) ?? ''}
  <path d="M6 50Q6 37 19 36H29Q42 37 42 50Z" fill="${shirt}"/><rect x="20" y="30" width="8" height="9" rx="3.500" fill="${skin}"/>
  <circle cx="12" cy="24" r="2.800" fill="${skin}"/><circle cx="36" cy="24" r="2.800" fill="${skin}"/>
  <rect x="12.500" y="11" width="23" height="24" rx="11" fill="${skin}"/>${st === 'afro' ? `<path d="M13 21Q14 13 24 13T35 21Q30 15 24 15.500T13 21Z" fill="${hair}"/>` : HAIR[st]?.(hair) ?? HAIR.short(hair)}
  <ellipse cx="19.500" cy="24" rx="1.600" ry="2.200" fill="#1f2a44"/><ellipse cx="28.500" cy="24" rx="1.600" ry="2.200" fill="#1f2a44"/>
  <path d="M20.500 29.500Q24 32 27.500 29.500" stroke="#1f2a44" stroke-width="1.500" fill="none" stroke-linecap="round"/></svg>`;
}

/** Club shirt used as a badge. */
export const shirtIcon = (c) => `<svg viewBox="0 0 40 40" aria-hidden="true"><path d="M14 5L4 10L7 19L11 17V35H29V17L33 19L36 10L26 5Q20 10 14 5Z" fill="${c.shirt}" stroke="#1f2a44" stroke-width="2" stroke-linejoin="round"/><path d="M14 5Q20 10 26 5L24.500 4.500Q20 7.500 15.500 4.500Z" fill="${c.trim ?? '#fff'}"/><rect x="11.900" y="29.500" width="16.200" height="3" fill="${c.trim ?? '#fff'}"/></svg>`;

const svg = (d, vb = 24) => `<svg viewBox="0 0 ${vb} ${vb}" aria-hidden="true">${d}</svg>`;
export const ICON = {
  heart: svg('<path d="M12 20.500S3.500 15 3.500 9.200A4.700 4.700 0 0 1 12 6.500A4.700 4.700 0 0 1 20.500 9.200C20.500 15 12 20.500 12 20.500Z"/>'),
  note: svg('<rect x="5" y="3" width="14" height="18" rx="2.500" fill="#fff6e3" stroke="#1f2a44" stroke-width="1.800"/><path d="M8.500 8.500H15.500M8.500 12H15.500M8.500 15.500H12.500" stroke="#1f2a44" stroke-width="1.800" stroke-linecap="round"/>'),
  cup: svg('<path d="M7 4H17V10A5 5 0 0 1 7 10ZM7 5.500H3.500Q3.500 10.500 7.500 11M17 5.500H20.500Q20.500 10.500 16.500 11M12 15V18M8 20H16" fill="#ffcf56" stroke="#1f2a44" stroke-width="1.800" stroke-linecap="round" stroke-linejoin="round"/>'),
  tick: svg('<path d="M5 12.500L10 17.500L19.500 7" fill="none" stroke="currentColor" stroke-width="3.500" stroke-linecap="round" stroke-linejoin="round"/>'),
  pause: svg('<rect x="6" y="5" width="4.200" height="14" rx="1.500"/><rect x="13.800" y="5" width="4.200" height="14" rx="1.500"/>'),
  play: svg('<path d="M8 5.500V18.500L18.500 12Z" stroke-width="2" stroke="currentColor" stroke-linejoin="round"/>'),
  hurt: svg('<rect x="3" y="3" width="18" height="18" rx="6" fill="#d63b32"/><path d="M12 7.500V16.500M7.500 12H16.500" stroke="#fff" stroke-width="3" stroke-linecap="round"/>'),
};

/** Mini pitch showing the shape of a halftime call. */
export function callDiagram(call) {
  const at = { push: [[30, 20], [46, 9], [46, 31], [57, 20]], hold: [[15, 20], [24, 11], [24, 29], [38, 20]], wide: [[20, 20], [40, 5.5], [40, 34.5], [48, 20]] }[call];
  const arrows = { push: 'M50 9H60M57 6L60 9L57 12M50 31H60M57 28L60 31L57 34M34 20H42M39 17L42 20L39 23', hold: 'M32 9V31', wide: 'M44 5.500H55L61 12M61 7.500V12H56.500M44 34.500H55L61 28M61 32.500V28H56.500' }[call];
  return `<svg viewBox="0 0 72 40" class="diagram" aria-hidden="true"><rect width="72" height="40" rx="5" fill="#8fcf63"/><path d="M36 1V39M71 14H66V26H71M1 14H6V26H1" stroke="#fffbea" stroke-width="1.200" fill="none"/><circle cx="36" cy="20" r="5" stroke="#fffbea" stroke-width="1.200" fill="none"/><path d="${arrows}" stroke="#1f2a44" stroke-width="1.700" fill="none" stroke-linecap="round" ${call === 'hold' ? 'stroke-dasharray="2.500 3"' : ''}/><circle cx="5" cy="20" r="2.800" fill="#ffc13d" stroke="#1f2a44"/>${at.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="3" fill="#ff6b57" stroke="#1f2a44"/>`).join('')}</svg>`;
}
