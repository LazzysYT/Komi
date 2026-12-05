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
    const svgNamespace = 'http://www.w3.org/2000/svg';
    const icon = document.createElementNS(svgNamespace, 'svg');
    icon.setAttribute('class', 'komi-winter-toggle-icon');
    icon.setAttribute('aria-hidden', 'true');
    icon.setAttribute('viewBox', '0 0 24 24');
    icon.setAttribute('width', '17');
    icon.setAttribute('height', '17');
    icon.setAttribute('fill', 'none');
    icon.setAttribute('stroke', 'currentColor');
    icon.setAttribute('stroke-width', '2');
    icon.setAttribute('stroke-linecap', 'round');
    icon.setAttribute('stroke-linejoin', 'round');
    const snowflake = document.createElementNS(svgNamespace, 'use');
    snowflake.setAttribute('href', '/assets/navigation-icons.svg#snowflake');
    icon.append(snowflake);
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
      const limited = reducedMotion.matches || window.KomiMobileMotion?.limited();
      const animating = enabled && !limited;
      toggle.hidden = !!limited;
      toggle.setAttribute('aria-pressed', String(animating));
      snow.hidden = !animating;
      if (!animating) {
        if (snow.childElementCount) snow.replaceChildren();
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
    window.addEventListener('komi:motion-preference',updateSnow);
    document.addEventListener('visibilitychange', () => {
      snow.classList.toggle('komi-winter-paused', document.hidden);
    });
    snow.classList.toggle('komi-winter-paused', document.hidden);
    updateSnow();
  }
})();
