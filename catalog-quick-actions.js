/* Quick list selection from catalog cards. No inline handlers or new database writes. */
(function () {
    'use strict';
    const allowed = new Set(['Смотрю', 'В планах', 'Просмотрено']);
    const motion = {duration:260, easing:'cubic-bezier(0.22, 1, 0.36, 1)'};
    const cards = ':scope > [data-komi-anime-id]';
    window.KomiCatalogMotion = {
        capture(container, grid) {
            if (matchMedia('(prefers-reduced-motion: reduce)').matches || !Element.prototype.animate) return null;
            return {
                pills: new Map([...container.querySelectorAll('[data-komi-filter-pill]')]
                    .map(pill => [pill.dataset.komiFilterPill, pill.getBoundingClientRect()])),
                ids: new Set([...grid.querySelectorAll(cards)].map(card => card.dataset.komiAnimeId))
            };
        },
        play(container, grid, previous) {
            for (const pill of container.querySelectorAll('[data-komi-filter-pill]')) {
                const before = previous.pills.get(pill.dataset.komiFilterPill);
                const after = pill.getBoundingClientRect();
                if (!before || !after.width || !after.height) {
                    pill.animate([{opacity:0},{opacity:1}], motion);
                    continue;
                }
                if (Math.abs(before.left - after.left) < 1 && Math.abs(before.width - after.width) < 1) continue;
                pill.animate([
                    {transform:`translate(${before.left-after.left}px, ${before.top-after.top}px) scale(${before.width/after.width}, ${before.height/after.height})`},
                    {transform:'none'}
                ], motion);
            }
            for (const card of [...(grid?.querySelectorAll(cards) || [])].slice(0,12)) {
                if (previous.ids.has(card.dataset.komiAnimeId)) continue;
                const rect = card.getBoundingClientRect();
                if (rect.top >= innerHeight || rect.bottom <= 0) continue;
                card.animate([{opacity:0,transform:'translateY(10px)'},{opacity:1,transform:'none'}], motion);
            }
        }
    };
    function closeMenus(except) {
        document.querySelectorAll('.komi-card-quick.is-open').forEach(host => {
            if (host === except) return;
            host.classList.remove('is-open');
            host.querySelector('[data-komi-quick-open]')?.setAttribute('aria-expanded', 'false');
        });
    }
    function closeTouchCards(except) {
        document.querySelectorAll('.komi-editorial-card.komi-actions-open').forEach(card => {
            if (card === except) return;
            card.classList.remove('komi-actions-open');
            card.querySelector('[data-komi-card-actions]')?.setAttribute('aria-expanded', 'false');
        });
    }
    document.addEventListener('click', event => {
        const target = event.target.closest?.('[data-komi-card-actions]');
        const card = event.target.closest?.('.komi-editorial-card');
        closeTouchCards(card);
        if (target && card) {
            closeMenus();
            const open = card.classList.toggle('komi-actions-open');
            target.setAttribute('aria-expanded', String(open));
            return;
        }
        const host = event.target.closest?.('.komi-card-quick');
        if (!host) { closeMenus(); return; }
        // Cards already have a delegated click-to-watch handler.
        event.preventDefault();
        event.stopPropagation();
        const open = event.target.closest('[data-komi-quick-open]');
        if (open) {
            const shouldOpen = !host.classList.contains('is-open');
            closeMenus();
            host.classList.toggle('is-open', shouldOpen);
            open.setAttribute('aria-expanded', String(shouldOpen));
            if (shouldOpen) host.querySelector('[data-komi-quick-status]')?.focus({preventScroll:true});
            return;
        }
        const choice = event.target.closest('[data-komi-quick-status]');
        if (!choice) return;
        const animeId = String(host.dataset.komiQuickId || '');
        const status = choice.dataset.komiQuickStatus;
        closeMenus();
        if (!/^[1-9][0-9]{0,14}$/.test(animeId) || !allowed.has(status)) return;
        host.querySelector('[data-komi-quick-open]')?.focus({preventScroll:true});
        if (typeof setAnimeStatus === 'function') void setAnimeStatus(animeId, status);
    }, true);
    document.addEventListener('keydown', event => {
        const host = event.target.closest?.('.komi-card-quick');
        if (!host) {
            const card = event.target.closest?.('.komi-editorial-card.komi-actions-open');
            if (event.key === 'Escape' && card) {
                event.stopPropagation();
                closeTouchCards();
                card.querySelector('[data-komi-card-actions]')?.focus({preventScroll:true});
            }
            return;
        }
        // Prevent the parent card's Enter/Space shortcut from opening the player.
        if (event.key === 'Enter' || event.key === ' ') event.stopPropagation();
        if (event.key === 'Escape') {
            closeMenus();
            event.stopPropagation();
            host.querySelector('[data-komi-quick-open]')?.focus({preventScroll:true});
        }
    }, true);
})();
