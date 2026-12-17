/* Quick list selection from catalog cards. No inline handlers or new database writes. */
(function () {
    'use strict';
    const definitions = Object.freeze({
        watching: Object.freeze({label:'Смотрю', icon:'check'}),
        planned: Object.freeze({label:'В планах', icon:'bookmark'}),
        completed: Object.freeze({label:'Просмотрено', icon:'check-check'}),
        paused: Object.freeze({label:'Отложено', icon:'pause'}),
        dropped: Object.freeze({label:'Брошено', icon:'x'})
    });
    const statusKinds = new Map(Object.entries(definitions).flatMap(([kind, info]) => [[kind,kind],[info.label,kind]]));
    const allowed = new Set(Object.values(definitions).map(info => info.label));
    const sprite = '/assets/navigation-icons.svg?v=20261205-card-status';
    function renderStatusToggle(toggle, title, status) {
        const kind = statusKinds.get(status);
        const info = definitions[kind];
        const ns = 'http://www.w3.org/2000/svg';
        const svg = toggle.ownerDocument.createElementNS(ns,'svg');
        svg.setAttribute('viewBox','0 0 24 24');
        svg.setAttribute('aria-hidden','true');
        svg.setAttribute('fill','none');
        svg.setAttribute('stroke','currentColor');
        svg.setAttribute('stroke-width','1.7');
        svg.setAttribute('stroke-linecap','round');
        svg.setAttribute('stroke-linejoin','round');
        if (info) {
            const use = toggle.ownerDocument.createElementNS(ns,'use');
            use.setAttribute('href',sprite+'#'+info.icon);
            svg.append(use);
            toggle.dataset.komiStatusKind = kind;
        } else {
            const path = toggle.ownerDocument.createElementNS(ns,'path');
            path.setAttribute('d','M12 5v14M5 12h14');
            svg.append(path);
            delete toggle.dataset.komiStatusKind;
        }
        const label = info?.label || 'В список';
        toggle.title = label;
        toggle.setAttribute('aria-label',label + ': ' + title + (info ? '. Изменить статус' : ''));
        toggle.replaceChildren(svg);
        return kind;
    }
    if (typeof module !== 'undefined' && module.exports) module.exports = {renderStatusToggle};
    if (typeof window === 'undefined') return;
    window.KomiListStatusVisual = Object.freeze({renderStatusToggle});
    // The standalone title page shares the button's icons and labels but uses
    // its own authenticated list controller, not the storefront handlers.
    if (!document.getElementById('mainContainer')) return;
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
        return card.querySelector(':is(.komi-discovery-copy,.komi-home-release-copy) > strong')?.textContent.trim() || 'Аниме';
    }
    const ownedStatus = id => {
        const user = typeof currentUser === 'undefined' ? null : currentUser;
        const raw = typeof komiViewingStatus === 'function' ? komiViewingStatus(id) :
            user?.authUserId && typeof userAnimeStatuses !== 'undefined' ? userAnimeStatuses[user.username]?.[id] : null;
        return definitions[statusKinds.get(raw)]?.label || '';
    };
    function makeStatusHost(card) {
        const host = document.createElement('div');
        host.className = 'komi-card-quick';
        host.dataset.komiQuickId = card.dataset.komiAnimeId;
        const toggle = button('komi-card-quick-toggle');
        toggle.dataset.komiQuickOpen = '';
        toggle.setAttribute('aria-expanded','false');
        host.append(toggle);
        return host;
    }
    function syncListToggle(toggle, title, selected) {
        renderStatusToggle(toggle,title,selected);
        if (typeof currentUser !== 'undefined' && currentUser?.authUserId) {
            toggle.removeAttribute('aria-haspopup');
            return;
        }
        toggle.setAttribute('aria-haspopup','dialog');
        toggle.title = 'Войти, чтобы добавить в список';
        toggle.setAttribute('aria-label',toggle.title + ': ' + title);
    }
    function syncCardStatus(card) {
        const panel = card?.querySelector('[data-komi-card-panel]');
        const id = card?.dataset.komiAnimeId;
        if (!panel || !/^[1-9][0-9]{0,14}$/.test(id || '')) return;
        const selected = ownedStatus(id);
        const badge = card.querySelector('[data-komi-poster-status]');
        if (card.classList.contains('komi-poster-card') || card.classList.contains('komi-episode-status-card')) {
            const host = badge || makeStatusHost(card);
            const toggle = host.firstElementChild;
            const guest = typeof currentUser === 'undefined' || !currentUser?.authUserId;
            if (host.dataset.komiQuickSelected !== selected || toggle.hasAttribute('aria-haspopup') !== guest) {
                closeMenu(host);
                host.dataset.komiQuickSelected = selected;
                syncListToggle(toggle,cardTitle(card),selected);
            }
            if (!badge) {
                host.dataset.komiPosterStatus = '';
                panel.parentElement.append(host);
                if (card.classList.contains('komi-poster-card') && !card.hasAttribute('data-komi-saved-card')) {
                    const more = button('stream-more');
                    more.dataset.komiCardActions = '';
                    more.setAttribute('aria-expanded','false');
                    more.setAttribute('aria-label','Действия: '+cardTitle(card));
                    more.textContent = '•••';
                    panel.parentElement.append(more);
                }
            }
            return;
        }
        const pinned = card.querySelector(':scope > .komi-card-pinned-status');
        const mounted = pinned || panel.querySelector(':scope > .komi-card-quick');
        if (!selected && !mounted) return;
        const host = mounted || makeStatusHost(card);
        const toggle = host.querySelector('[data-komi-quick-open]');
        const guest = typeof currentUser === 'undefined' || !currentUser?.authUserId;
        if (!toggle || (host.dataset.komiQuickSelected === selected && toggle.hasAttribute('aria-haspopup') === guest)) return;
        const restoreFocus = host.contains(document.activeElement);
        closeMenu(host);
        host.dataset.komiQuickSelected = selected;
        syncListToggle(toggle,cardTitle(card),selected);
        host.classList.toggle('komi-card-pinned-status',Boolean(selected));
        if (selected) card.append(host);
        else {
            panel.append(host);
            if (restoreFocus && !desktop.matches) {
                card.classList.add('komi-actions-open');
                card.querySelector('[data-komi-card-actions]')?.setAttribute('aria-expanded','true');
            }
        }
        if (restoreFocus) toggle.focus({preventScroll:true});
    }
    function refreshStatusCards(root = document.getElementById('mainContainer')) {
        if (root?.matches?.(cardSelector)) refreshCard(root);
        root?.querySelectorAll?.(cardSelector).forEach(refreshCard);
    }
    // Guest cards outside the viewport have no saved status. Keep the SSR
    // link live and populate the sibling controls as the poster approaches.
    const nearby = typeof IntersectionObserver === 'function' && new IntersectionObserver(entries => {
        for (const {target,isIntersecting} of entries) {
            if (!target.isConnected || isIntersecting) nearby.unobserve(target);
            if (target.isConnected && isIntersecting) mountCard(target);
        }
    }, {rootMargin:'280px 160px'});
    function refreshCard(card) {
        if (nearby && !desktop.matches && card.isConnected &&
            (typeof currentUser === 'undefined' || !currentUser?.authUserId) &&
            card.matches('.komi-poster-card:not([data-komi-saved-card]),.komi-episode-status-card') &&
            !card.querySelector('[data-komi-poster-status]') && !card.contains(document.activeElement)) {
            nearby.observe(card);
            return;
        }
        mountCard(card);
    }
    function mountCard(card) {
        syncCardStatus(card);
        const panel = card.querySelector('[data-komi-card-panel]');
        // Touch cards expose their own More button. The hidden playback
        // controls are needed only on opening the panel or focusing the card.
        if (panel?.hasAttribute('data-komi-controls-mounted') ||
            card.contains(document.activeElement)) ensureCardActions(card);
    }
    let refreshPending = false;
    window.KomiCardStatus = {
        refresh: refreshStatusCards,
        createSearchStatus(id, title) {
            if (!/^[1-9][0-9]{0,14}$/.test(String(id))) return null;
            const host = makeStatusHost({dataset:{komiAnimeId:String(id)}});
            host.dataset.komiPosterStatus = '';
            host.dataset.komiSearchQuick = String(title);
            host.dataset.komiQuickSelected = ownedStatus(id);
            syncListToggle(host.firstElementChild,title,host.dataset.komiQuickSelected);
            return host;
        },
        refreshSearch(root) {
            root?.querySelectorAll('[data-komi-search-quick]').forEach(host=>{
                const toggle = host.firstElementChild;
                const selected = ownedStatus(host.dataset.komiQuickId);
                const guest = typeof currentUser === 'undefined' || !currentUser?.authUserId;
                if (host.dataset.komiQuickSelected === selected && toggle.hasAttribute('aria-haspopup') === guest) return;
                closeMenu(host);
                host.dataset.komiQuickSelected = selected;
                syncListToggle(toggle,host.dataset.komiSearchQuick,selected);
            });
        },
        schedule() {
            if (refreshPending) return;
            refreshPending = true;
            const previous = document.activeElement?.closest?.('[data-komi-quick-open]');
            const previousCard = previous?.closest(cardSelector);
            const previousId = previousCard?.dataset.komiAnimeId;
            const previousEpisode = previousCard?.querySelector(':scope > .komi-home-release-card')?.getAttribute('href');
            const previousShelf = previousCard?.closest('.komi-home-shelf')?.id;
            queueMicrotask(() => {
                refreshPending = false;
                refreshStatusCards();
                if (!previousId || previous.isConnected || document.activeElement !== document.body) return;
                const sameCards = [...(document.getElementById('mainContainer')?.querySelectorAll(cardSelector) || [])]
                    .filter(card => card.dataset.komiAnimeId === previousId && card.querySelector('[data-komi-card-panel]') &&
                        card.querySelector(':scope > .komi-home-release-card')?.getAttribute('href') === previousEpisode);
                const next = sameCards.find(card => card.closest('.komi-home-shelf')?.id === previousShelf) || sameCards[0];
                if (!next) return;
                ensureCardActions(next);
                if (!desktop.matches && !next.querySelector('[data-komi-poster-status], :scope > .komi-card-pinned-status')) {
                    next.classList.add('komi-actions-open');
                    next.querySelector('[data-komi-card-actions]')?.setAttribute('aria-expanded','true');
                }
                next.querySelector('[data-komi-quick-open]')?.focus({preventScroll:true});
            });
        }
    };
    // Home shelves often mount after scrolling. Touch only newly added card
    // nodes, not the entire catalog on each insertion or menu operation.
    const cardRoot = document.getElementById('mainContainer');
    if (cardRoot) {
        new MutationObserver(records => {
            for (const record of records) {
                if (record.type === 'attributes' && record.target.matches(cardSelector)) refreshCard(record.target);
                // Release observed targets when filters replace a grid.
                if (nearby) for (const node of record.removedNodes) {
                    if (node.nodeType !== 1 || node.isConnected) continue;
                    nearby.unobserve(node);
                    node.querySelectorAll(cardSelector).forEach(card => nearby.unobserve(card));
                }
                for (const node of record.addedNodes)
                    if (node.nodeType === 1) refreshStatusCards(node);
            }
        }).observe(cardRoot,{childList:true,subtree:true,attributes:true,attributeFilter:['data-komi-card-watch']});
    }
    desktop.addEventListener('change', () => refreshStatusCards(cardRoot));
    refreshStatusCards(cardRoot);
    function ensureCardActions(card) {
        const panel = card?.querySelector('[data-komi-card-panel]');
        const mode = card?.dataset.komiCardWatch || '';
        if (!panel || panel.dataset.komiControlsMounted === mode) return;
        const id = card.dataset.komiAnimeId;
        if (!/^[1-9][0-9]{0,14}$/.test(id)) return;
        const previous = panel.querySelector(':scope > .komi-catalog-watch');
        const restoreFocus = previous && document.activeElement === previous;
        previous?.remove();
        panel.querySelector('.stream-party')?.remove();
        panel.dataset.komiControlsMounted = mode;
        const name = cardTitle(card);
        const modern = card.classList.contains('komi-poster-card');
        if (!modern) syncCardStatus(card);
        if (mode === 'inline' || mode === 'link') {
            const watch = mode === 'link' ? document.createElement('a') : button('komi-catalog-watch');
            watch.className = 'komi-catalog-watch';
            if (mode === 'link') watch.href = card.dataset.streamEpisodeHref || '/anime/' + id + '#player';
            else watch.dataset.komiCardPlay = id;
            watch.setAttribute('aria-label','Смотреть: ' + name);
            const label = document.createElement('span');
            label.textContent = 'Смотреть';
            watch.append(icon('M8 5v14l11-7z',true),label);
            panel.prepend(watch);
            if (modern && !card.hasAttribute('data-komi-saved-card')) {
                const party = button('stream-party');
                party.title = 'Watch Party';
                party.setAttribute('aria-label','Watch Party: '+name);
                party.append(icon('M2 20v-2a5 5 0 0 1 5-5h3a5 5 0 0 1 5 5v2 M12 7a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0 M16 4a3 3 0 0 1 0 6 M17 13q5 1 5 6'));
                party.addEventListener('click',()=>createWatchPartyFromAnime(id));
                panel.append(party);
            }
            if (restoreFocus) watch.focus({preventScroll:true});
        } else if (restoreFocus) {
            card.querySelector('.komi-discovery-card')?.focus({preventScroll:true});
        }
        if (modern) {
            // The full poster/title link already opens details. Keep a single
            // centered playback action; the list toggle remains its sibling.
            return;
        }
        if (card.querySelector('[data-komi-poster-status]')) return;
        if (!card.querySelector(':scope > .komi-card-pinned-status') &&
            !panel.querySelector(':scope > .komi-card-quick')) {
            const host = makeStatusHost(card);
            syncListToggle(host.firstElementChild,name,null);
            panel.append(host);
        }
    }
    function mountStatusMenu(host) {
        if (host.querySelector('.komi-card-quick-menu')) return;
        const menu = document.createElement('div');
        menu.className = 'komi-card-quick-menu';
        menu.setAttribute('role','group');
        menu.setAttribute('aria-label','Выбрать статус');
        const selected = ownedStatus(host.dataset.komiQuickId);
        const compact = host.hasAttribute('data-komi-poster-status');
        const choices = compact ? ['Смотрю','В планах','Просмотрено'] : [...allowed];
        if (compact && selected && !choices.includes(selected)) choices.push(selected);
        if (selected) choices.push('');
        if (compact && typeof menu.showPopover === 'function') menu.setAttribute('popover','manual');
        for (const status of choices) {
            const choice = button('');
            choice.dataset.komiQuickStatus = status;
            choice.textContent = status || 'Убрать из списка';
            if (status) choice.setAttribute('aria-pressed',String(selected === status));
            menu.append(choice);
        }
        host.append(menu);
    }
    function closeMenu(host) {
        const episodeCard = host.closest('.komi-episode-status-card');
        if (episodeCard && !host.hasAttribute('data-komi-poster-status') && host.classList.contains('is-open')) {
            episodeCard.classList.remove('komi-actions-open');
            episodeCard.querySelector('[data-komi-card-actions]')?.setAttribute('aria-expanded','false');
        }
        host.classList.remove('is-open');
        host.querySelector('[data-komi-quick-open]')?.setAttribute('aria-expanded', 'false');
        host.querySelector('.komi-card-quick-menu')?.remove();
    }
    function positionMenu(menu) {
        const rect = menu.parentElement.firstElementChild.getBoundingClientRect();
        const viewport = document.documentElement;
        const width = menu.offsetWidth;
        const height = menu.offsetHeight;
        const left = Math.max(8, Math.min(rect.right - width, viewport.clientWidth - width - 8));
        const below = rect.bottom + 6;
        const top = below + height <= viewport.clientHeight - 8 ? below : Math.max(8, rect.top - height - 6);
        menu.style.left = left + 'px';
        menu.style.top = top + 'px';
    }
    function toggleMenu(host, origin) {
        if (typeof currentUser === 'undefined' || !currentUser?.authUserId) {
            if (typeof openAuthModal === 'function') openAuthModal('login','Войдите, чтобы добавить аниме в свой список.');
            return;
        }
        if (host.classList.contains('is-open')) { closeMenu(host); return; }
        closeMenus(host);
        mountStatusMenu(host);
        host.classList.add('is-open');
        host.komiMenuOrigin = origin;
        host.querySelector('[data-komi-quick-open]')?.setAttribute('aria-expanded','true');
        const episodeCard = host.closest('.komi-episode-status-card');
        if (episodeCard && !desktop.matches && !host.hasAttribute('data-komi-poster-status')) {
            episodeCard.classList.add('komi-actions-open');
            episodeCard.querySelector('[data-komi-card-actions]')?.setAttribute('aria-expanded','true');
        }
        const menu = host.querySelector('.komi-card-quick-menu');
        if (menu.hasAttribute('popover')) {
            menu.showPopover();
            positionMenu(menu);
        }
        (menu.querySelector('[aria-pressed="true"]') || menu.firstElementChild)?.focus({preventScroll:true});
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
    function followOpenMenu() {
        const menu = document.querySelector('[data-komi-poster-status].is-open > [popover]');
        if (menu) positionMenu(menu);
    }
    window.addEventListener('resize',followOpenMenu,{passive:true});
    document.addEventListener('scroll',followOpenMenu,{capture:true,passive:true});
    document.addEventListener('pointerdown',event => {
        if (!event.target.closest?.('.komi-card-quick')) closeMenus();
    });
    document.addEventListener('focusin',event => closeMenus(event.target.closest?.('.komi-card-quick')));
    document.addEventListener('pointerover', event => {
        if (desktop.matches && event.pointerType !== 'touch')
            ensureCardActions(event.target.closest?.(cardSelector));
    });
    document.addEventListener('focusin', event => {
        const card = event.target.closest?.(cardSelector);
        if (!card) return;
        if (!desktop.matches) mountCard(card);
        if (!desktop.matches || event.target.matches?.(':focus-visible')) ensureCardActions(card);
    });
    document.addEventListener('click', event => {
        const target = event.target.closest?.('[data-komi-card-actions]');
        const card = event.target.closest?.(cardSelector);
        closeTouchCards(card);
        if (target && card) {
            event.preventDefault();
            event.stopPropagation();
            ensureCardActions(card);
            if (card.classList.contains('komi-episode-status-card')) {
                const host = card.querySelector(':scope > .komi-card-pinned-status, [data-komi-card-panel] > .komi-card-quick');
                if (host) toggleMenu(host,target);
                return;
            }
            closeMenus();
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
            toggleMenu(host,open);
            return;
        }
        const choice = event.target.closest('[data-komi-quick-status]');
        if (!choice) return;
        const animeId = String(host.dataset.komiQuickId || '');
        const status = choice.dataset.komiQuickStatus;
        closeMenus();
        if (!/^[1-9][0-9]{0,14}$/.test(animeId) || (status ? !allowed.has(status) : !ownedStatus(animeId))) return;
        (host.komiMenuOrigin || host.querySelector('[data-komi-quick-open]'))?.focus({preventScroll:true});
        if (typeof setAnimeStatus === 'function') void setAnimeStatus(animeId, status);
    }, true);
    document.addEventListener('keydown', event => {
        const host = event.target.closest?.('.komi-card-quick');
        if (event.key === 'Escape' && host?.classList.contains('is-open')) {
            // Restore focus before removing the popover so :focus-within
            // keeps the trigger visible even when the pointer has moved.
            const origin = host.komiMenuOrigin || host.querySelector('[data-komi-quick-open]');
            origin?.focus({preventScroll:true});
            closeMenus();
            event.stopPropagation();
            if (origin && document.activeElement !== origin) origin.focus({preventScroll:true});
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
