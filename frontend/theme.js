/* Light, dark and colours. index.html applies the saved look before the page draws */
const DARK = matchMedia('(prefers-color-scheme: dark)'), root = document.documentElement;
const TONES = [['plain', 'Plain'], ['sand', 'Sand'], ['mist', 'Mist'], ['mint', 'Mint'], ['rose', 'Rose']], ACCENTS = [['blue', 'Blue'], ['purple', 'Purple'], ['pink', 'Pink'], ['orange', 'Orange'], ['green', 'Green'], ['graphite', 'Graphite']];
const look = { mode: 'auto', tone: 'plain', accent: 'blue', ...JSON.parse(localStorage.look || '{}') };
function apply() {
  root.dataset.mode = look.mode === 'auto' ? DARK.matches ? 'dark' : 'light' : look.mode; root.dataset.tone = look.tone; root.dataset.accent = look.accent;
  document.querySelector('meta[name=theme-color]').content = getComputedStyle(root).getPropertyValue('--bar-solid').trim() || '#ffffff';
}
export function initTheme(btn, pop) {
  const row = (k, name, opts, cls) => `<fieldset><legend>${name}</legend><div class="${cls}">${opts.map(([v, l]) => `<label title="${l}"><input type="radio" name="${k}" value="${v}" ${look[k] === v ? 'checked' : ''}><span data-${k}="${v}">${cls === 'seg3' ? l : `<span class="sr">${l}</span>`}</span></label>`).join('')}</div></fieldset>`;
  pop.innerHTML = row('mode', 'Appearance', [['auto', 'Auto'], ['light', 'Light'], ['dark', 'Dark']], 'seg3') + row('tone', 'Background', TONES, 'dots') + row('accent', 'Colour', ACCENTS, 'dots');
  const show = open => { pop.hidden = !open; btn.setAttribute('aria-expanded', open); if (open) pop.querySelector(':checked').focus({ preventScroll: true }); };
  btn.onclick = () => show(pop.hidden);
  pop.onchange = e => {
    look[e.target.name] = e.target.value; localStorage.look = JSON.stringify(look);
    if (e.target.name !== 'mode' || !document.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches) return apply();
    /* light and dark spread out from the button */
    const r = btn.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2, far = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
    root.classList.add('to-theme'); const vt = document.startViewTransition(apply);
    vt.ready.then(() => root.animate({ clipPath: [`circle(0 at ${x}px ${y}px)`, `circle(${far}px at ${x}px ${y}px)`] }, { duration: 520, easing: 'cubic-bezier(.4,0,.2,1)', pseudoElement: '::view-transition-new(root)' })).catch(() => {});
    vt.finished.finally(() => root.classList.remove('to-theme'));
  };
  document.addEventListener('pointerdown', e => { if (!pop.hidden && !e.target.closest('#look,#lookPop')) show(false); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !pop.hidden) { show(false); btn.focus(); } });
  DARK.addEventListener('change', apply); apply();
}
