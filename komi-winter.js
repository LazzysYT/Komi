(() => {
  'use strict';

  const seasonEnds = Date.parse('2027-01-15T00:00:00+02:00');
  const soundSetting = document.getElementById('komiSoundToggle');
  const titleHeader = document.querySelector('[data-komi-winter-header]');
  if ((!soundSetting && !titleHeader) || Date.now() >= seasonEnds) return;

  document.documentElement.classList.add('komi-winter');
  const stylesheet = document.createElement('link');
  stylesheet.rel = 'stylesheet';
  stylesheet.href = '/komi-winter.css?v=20261204-winter-shelf';
  stylesheet.addEventListener('load', mountWinter, { once: true });
  document.head.append(stylesheet);

  function mountWinter() {
    document.querySelector('.komi-winter-menu-link')?.removeAttribute('hidden');
    const atmosphere = document.createElement('div');
    atmosphere.className = 'komi-winter-atmosphere';
    atmosphere.setAttribute('aria-hidden', 'true');

    const snow = document.createElement('div');
    snow.className = 'komi-winter-snow';
    atmosphere.append(snow);
    document.body.append(atmosphere);

    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = soundSetting ? 'komi-tools-row komi-winter-toggle' : 'komi-winter-toggle komi-winter-title-toggle';
    const icon = document.createElement('span');
    icon.className = 'komi-winter-toggle-icon';
    icon.textContent = '❄︎';
    icon.setAttribute('aria-hidden', 'true');
    const label = document.createElement('span');
    label.textContent = 'Снегопад';
    const indicator = document.createElement('span');
    indicator.className = 'komi-tools-switch';
    indicator.setAttribute('aria-hidden', 'true');
    toggle.append(icon, label, indicator);
    if (soundSetting) soundSetting.after(toggle);
    else titleHeader.append(toggle);

    const preferenceKey = 'komi-winter-snow';
    const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
    const compact = matchMedia('(max-width: 767px)');
    let enabled = true;
    try { enabled = localStorage.getItem(preferenceKey) !== 'off'; } catch {}

    function updateSnow() {
      const animating = enabled && !reducedMotion.matches;
      toggle.hidden = reducedMotion.matches;
      toggle.setAttribute('aria-pressed', String(animating));
      snow.hidden = !animating;
      if (!animating) return;

      const count = compact.matches ? 6 : 12;
      if (snow.childElementCount === count) return;
      const flakes = document.createDocumentFragment();
      for (let index = 0; index < count; index += 1) {
        const flake = document.createElement('span');
        flake.className = 'komi-winter-flake';
        const edgeDistance = 2 + Math.random() * 19;
        const duration = 10 + Math.random() * 11;
        flake.style.setProperty('--winter-x', `${index % 2 ? 100 - edgeDistance : edgeDistance}%`);
        flake.style.setProperty('--winter-size', `${1.5 + Math.random() * 2.5}px`);
        flake.style.setProperty('--winter-opacity', `${0.25 + Math.random() * 0.42}`);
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
    document.addEventListener('visibilitychange', () => {
      snow.classList.toggle('komi-winter-paused', document.hidden);
    });
    snow.classList.toggle('komi-winter-paused', document.hidden);
    updateSnow();
  }
})();
