/* Keep the seasonal collection discoverable without seasonal UI effects. */
(() => {
  'use strict';
  if (Date.now() >= Date.parse('2027-01-15T00:00:00+02:00')) return;
  document.documentElement.classList.add('komi-winter');
  document.querySelector('.komi-winter-menu-link')?.removeAttribute('hidden');
})();
