(() => {
  'use strict';
  if (Date.now() >= Date.parse('2027-01-15T00:00:00+02:00')) return;
  document.documentElement.classList.add('komi-winter');
  document.querySelector('.komi-winter-menu-link')?.removeAttribute('hidden');

  const toggle = document.querySelector('.komi-winter-toggle');
  if (!toggle) return;

  const snow = document.createElement('div');
  snow.className = 'komi-winter-atmosphere komi-winter-snow';
  snow.setAttribute('aria-hidden', 'true');
  document.body.append(snow);

  const preferenceKey = 'komi-winter-snow';
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const compact = matchMedia('(max-width: 767px)');
  let enabled = true;
  try { enabled = localStorage.getItem(preferenceKey) !== 'off'; } catch {}

  function updateSnow() {
    const limited = reducedMotion.matches || window.KomiMobileMotion?.limited();
    const animating = enabled && !limited;
    toggle.hidden = Boolean(limited);
    toggle.setAttribute('aria-pressed', String(animating));
    snow.hidden = !animating;
    if (!animating) {
      snow.replaceChildren();
      return;
    }

    const count = compact.matches ? 6 : 12;
    if (snow.childElementCount === count) return;
    const flakes = document.createDocumentFragment();
    for (let index = 0; index < count; index += 1) {
      const flake = document.createElement('span');
      flake.className = 'komi-winter-flake';
      const edgeDistance = 2 + Math.random() * 19;
      const duration = 10 + Math.random() * 11;
      flake.style.setProperty('--winter-x', `${index % 2 ? 100 - edgeDistance : edgeDistance}%`);
      flake.style.setProperty('--winter-size', `${1.25 + Math.random() * 1.25}px`);
      flake.style.setProperty('--winter-opacity', `${0.15 + Math.random() * 0.1}`);
      flake.style.setProperty('--winter-duration', `${duration}s`);
      flake.style.setProperty('--winter-delay', `${-Math.random() * duration}s`);
      flake.style.setProperty('--winter-drift', `${(Math.random() - 0.5) * 55}px`);
      flakes.append(flake);
    }
    snow.replaceChildren(flakes);
  }

  toggle.addEventListener('click', () => {
    enabled = !enabled;
    try { localStorage.setItem(preferenceKey, enabled ? 'on' : 'off'); } catch {}
    updateSnow();
  });
  reducedMotion.addEventListener('change', updateSnow);
  compact.addEventListener('change', updateSnow);
  window.addEventListener('komi:motion-preference', updateSnow);
  function syncVisibility() {
    snow.classList.toggle('komi-winter-paused', document.hidden);
  }
  document.addEventListener('visibilitychange', syncVisibility);
  syncVisibility();
  updateSnow();
})();
