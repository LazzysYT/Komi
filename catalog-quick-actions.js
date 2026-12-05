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
    const cardSelector = '.komi-editorial-card[data-komi-anime-id]';
    document.documentElement.classList.add('komi-quick-actions-ready');
    const desktop = matchMedia('(hover: hover) and (pointer: fine)');
    function button(className) {
        const node = document.createElement('button');
        node.type = 'button';
        node.className = className;
        return node;
    }
    function icon(pathData, fill) {
        const ns = 'http://www.w3.org/2000/svg';
        const svg = document.createElementNS(ns, 'svg');
        svg.setAttribute('viewBox','0 0 24 24');
        svg.setAttribute('aria-hidden','true');
        svg.setAttribute('fill', fill ? 'currentColor' : 'none');
        const path = document.createElementNS(ns,'path');
        path.setAttribute('d',pathData);
        if (!fill) {
            path.setAttribute('stroke','currentColor');
            path.setAttribute('stroke-width','1.6');
            path.setAttribute('stroke-linecap','round');
        }
        svg.append(path);
        return svg;
    }
    function cardTitle(card) {
        return card.querySelector('.komi-discovery-copy > strong')?.textContent.trim() || 'Аниме';
    }
    function ensureCardActions(card) {
        const panel = card?.querySelector('[data-komi-card-panel]');
        if (!panel || panel.firstElementChild) return;
        const id = card.dataset.komiAnimeId;
        if (!/^[1-9][0-9]{0,14}$/.test(id)) return;
        const name = cardTitle(card);
        const mode = card.dataset.komiCardWatch;
        if (mode === 'inline' || mode === 'link') {
            const watch = mode === 'link' ? document.createElement('a') : button('komi-catalog-watch');
            watch.className = 'komi-catalog-watch';
            if (mode === 'link') watch.href = '/anime/' + id + '#player';
            else watch.dataset.komiCardPlay = id;
            watch.setAttribute('aria-label','Смотреть: ' + name);
            const label = document.createElement('span');
            label.textContent = 'Смотреть';
            watch.append(icon('M8 5v14l11-7z',true),label);
            panel.append(watch);
        }
        const host = document.createElement('div');
        host.className = 'komi-card-quick';
        host.dataset.komiQuickId = id;
        host.dataset.komiQuickSelected = card.dataset.komiCardSelected || '';
        const toggle = button('komi-card-quick-toggle');
        toggle.dataset.komiQuickOpen = '';
        toggle.setAttribute('aria-expanded','false');
        toggle.setAttribute('aria-label','В список: ' + name);
        toggle.append(icon('M12 5v14M5 12h14',false));
        host.append(toggle);
        panel.append(host);
    }
    function mountStatusMenu(host) {
        if (host.querySelector('.komi-card-quick-menu')) return;
        const menu = document.createElement('div');
        menu.className = 'komi-card-quick-menu';
        menu.setAttribute('role','group');
        menu.setAttribute('aria-label','Выбрать статус');
        for (const status of allowed) {
            const choice = button('');
            choice.dataset.komiQuickStatus = status;
            choice.textContent = status;
            const user = typeof currentUser === 'undefined' ? null : currentUser;
            const selected = user?.authUserId && typeof userAnimeStatuses !== 'undefined'
                ? userAnimeStatuses[user.username]?.[host.dataset.komiQuickId] : host.dataset.komiQuickSelected;
            choice.setAttribute('aria-pressed',String(selected === status));
            menu.append(choice);
        }
        host.append(menu);
    }
    function closeMenu(host) {
        host.classList.remove('is-open');
        host.querySelector('[data-komi-quick-open]')?.setAttribute('aria-expanded', 'false');
        host.querySelector('.komi-card-quick-menu')?.remove();
    }
    function closeMenus(except) {
        document.querySelectorAll('.komi-card-quick.is-open').forEach(host => {
            if (host !== except) closeMenu(host);
        });
    }
    function closeTouchCards(except) {
        document.querySelectorAll('.komi-editorial-card.komi-actions-open').forEach(card => {
            if (card === except) return;
            card.classList.remove('komi-actions-open');
            card.querySelector('[data-komi-card-actions]')?.setAttribute('aria-expanded', 'false');
        });
    }
    document.addEventListener('pointerover', event => {
        if (desktop.matches && event.pointerType !== 'touch')
            ensureCardActions(event.target.closest?.(cardSelector));
    });
    document.addEventListener('focusin', event => {
        if (desktop.matches && event.target.matches?.(':focus-visible'))
            ensureCardActions(event.target.closest?.(cardSelector));
    });
    document.addEventListener('click', event => {
        const target = event.target.closest?.('[data-komi-card-actions]');
        const card = event.target.closest?.(cardSelector);
        closeTouchCards(card);
        if (target && card) {
            closeMenus();
            ensureCardActions(card);
            const open = card.classList.toggle('komi-actions-open');
            target.setAttribute('aria-expanded', String(open));
            return;
        }
        const play = event.target.closest?.('[data-komi-card-play]');
        if (play && card && play.dataset.komiCardPlay === card.dataset.komiAnimeId) {
            closeMenus();
            if (typeof playSound === 'function') playSound();
            if (typeof openWatchModal === 'function') void openWatchModal(card.dataset.komiAnimeId);
            return;
        }
        const host = event.target.closest?.('.komi-card-quick');
        if (!host) { closeMenus(); return; }
        event.preventDefault();
        event.stopPropagation();
        const open = event.target.closest('[data-komi-quick-open]');
        if (open) {
            if (host.classList.contains('is-open')) closeMenu(host);
            else {
                closeMenus(host);
                mountStatusMenu(host);
                host.classList.add('is-open');
                open.setAttribute('aria-expanded','true');
                host.querySelector('[data-komi-quick-status]')?.focus({preventScroll:true});
            }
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
        if (event.key === 'Escape' && host?.classList.contains('is-open')) {
            closeMenus();
            event.stopPropagation();
            host.querySelector('[data-komi-quick-open]')?.focus({preventScroll:true});
            return;
        }
        if (event.key === 'Escape') {
            const card = event.target.closest?.('.komi-editorial-card.komi-actions-open');
            if (!card) return;
            closeMenus();
            closeTouchCards();
            event.stopPropagation();
            card.querySelector('[data-komi-card-actions]')?.focus({preventScroll:true});
        } else if (host && (event.key === 'Enter' || event.key === ' ')) event.stopPropagation();
    }, true);
})();
