/* KomiAnime mobile bottom sheets. Existing player, list and filtering handlers remain authoritative. */
(function (root) {
    'use strict';
    if (typeof document === 'undefined') return;
    const mobile = root.matchMedia('(max-width: 767px)');
    const mobileCatalog = root.matchMedia('(max-width: 768px)');
    let opened = null;
    let pendingHomeFilter = false;

    function button(label, className) {
        const element = document.createElement('button');
        element.type = 'button';
        element.textContent = label;
        if (className) element.className = className;
        return element;
    }
    function createLayer() {
        let layer = document.getElementById('komiMobileSheet');
        if (layer) return layer;
        layer = document.createElement('div');
        layer.id = 'komiMobileSheet';
        layer.className = 'komi-mobile-sheet-layer';
        layer.hidden = true;
        const backdrop = button('', 'komi-mobile-sheet-backdrop');
        backdrop.setAttribute('aria-label','Закрыть шторку');
        backdrop.addEventListener('click', () => close());
        const panel = document.createElement('section');
        panel.className = 'komi-mobile-sheet-panel';
        panel.setAttribute('role','dialog');
        panel.setAttribute('aria-modal','true');
        panel.setAttribute('aria-labelledby','komiMobileSheetTitle');
        const grab = document.createElement('div');
        grab.className = 'komi-mobile-sheet-grab';
        grab.setAttribute('aria-hidden','true');
        const bar = document.createElement('div');
        bar.className = 'komi-mobile-sheet-header';
        const title = document.createElement('h2');
        title.id = 'komiMobileSheetTitle';
        const closeButton = button('×', 'komi-mobile-sheet-close');
        closeButton.setAttribute('aria-label','Закрыть');
        closeButton.addEventListener('click', () => close());
        bar.append(title,closeButton);
        const body = document.createElement('div');
        body.className = 'komi-mobile-sheet-body';
        const footer = document.createElement('div');
        footer.className = 'komi-mobile-sheet-footer';
        panel.append(grab,bar,body,footer);
        layer.append(backdrop,panel);
        // Restrict swipe-dismiss to the grab/header, not the scrollable episode list.
        let touchStart = null;
        for (const target of [grab,bar]) {
            target.addEventListener('touchstart', event => {
                if (event.touches.length !== 1) { touchStart = null; return; }
                touchStart = {x:event.touches[0].clientX,y:event.touches[0].clientY};
            }, {passive:true});
            target.addEventListener('touchend', event => {
                if (!touchStart || event.changedTouches.length !== 1) return;
                const dy = event.changedTouches[0].clientY - touchStart.y;
                const dx = event.changedTouches[0].clientX - touchStart.x;
                touchStart = null;
                if (dy > 70 && Math.abs(dx) < 65) close();
            }, {passive:true});
            target.addEventListener('touchcancel', () => {touchStart=null;}, {passive:true});
        }
        return layer;
    }
    function close(restoreFocus = true) {
        if (!opened) return;
        const state = opened;
        opened = null;
        if (state.moved?.node && state.moved.placeholder?.parentNode) {
            state.moved.placeholder.replaceWith(state.moved.node);
        } else state.moved?.placeholder?.remove();
        state.layer.hidden = true;
        state.layer.classList.remove('is-open');
        state.layer.querySelector('.komi-mobile-sheet-body').replaceChildren();
        state.layer.querySelector('.komi-mobile-sheet-footer').replaceChildren();
        if (state.bodyOverflow === null) document.body.style.removeProperty('overflow');
        else document.body.style.overflow = state.bodyOverflow;
        for (const [element, wasInert] of state.inertElements || []) element.inert = wasInert;
        if (restoreFocus && state.origin?.isConnected && !state.origin.disabled) {
            state.origin.focus({preventScroll:true});
        }
    }
    function focusable(panel) {
        return [...panel.querySelectorAll('button:not(:disabled),input:not(:disabled),select:not(:disabled),a[href],[tabindex]:not([tabindex="-1"])')]
            .filter(element => !element.hidden && element.getClientRects().length);
    }
    function open(kind, label, origin, scope) {
        if (!(scope === 'catalog' ? mobileCatalog : mobile).matches) return null;
        close(false);
        const layer = createLayer();
        const parent = scope === 'watch' ? document.getElementById('watchModal') : document.body;
        if (!parent || (scope === 'watch' && !parent.classList.contains('active'))) return null;
        parent.append(layer);
        layer.querySelector('#komiMobileSheetTitle').textContent = label;
        const state = {kind,scope,origin,layer,bodyOverflow:document.body.style.overflow || null,moved:null,inertElements:[]};
        layer.dataset.komiSheet = kind;
        for (const sibling of parent.children) {
            if (sibling === layer || !('inert' in sibling)) continue;
            state.inertElements.push([sibling, sibling.inert]);
            sibling.inert = true;
        }
        opened = state;
        layer.hidden = false;
        layer.classList.add('is-open');
        document.body.style.overflow = 'hidden';
        return {
            state,
            body:layer.querySelector('.komi-mobile-sheet-body'),
            footer:layer.querySelector('.komi-mobile-sheet-footer'),
            focus() {
                requestAnimationFrame(() => {
                    if (opened === state) {
                        const first = focusable(layer.querySelector('.komi-mobile-sheet-panel'))[0];
                        (first || layer.querySelector('.komi-mobile-sheet-close'))?.focus({preventScroll:true});
                    }
                });
            }
        };
    }

    function watchReady() {
        return mobile.matches && document.getElementById('watchModal')?.classList.contains('active');
    }
    async function leaveFullscreen() {
        if (!document.fullscreenElement || typeof document.exitFullscreen !== 'function') return;
        try { await document.exitFullscreen(); } catch {}
    }
    async function openSource(origin, player = false) {
        if (!watchReady()) return;
        const select = document.getElementById(player ? 'komiWatchPlayerSelect' : 'komiWatchSourceSelect');
        if (!select) return;
        await leaveFullscreen();
        if (!watchReady() || !select.isConnected) return;
        const view = open('source', player ? 'Плеер' : 'Озвучка и субтитры', origin, 'watch');
        if (!view) return;
        const list = document.createElement('div');
        list.className = 'komi-mobile-sheet-options';
        function renderOptions(options) {
            list.replaceChildren();
            for (const option of options) {
                const item = button(option.textContent, 'komi-mobile-sheet-option');
                item.setAttribute('aria-pressed', String(option.value === select.value));
                item.addEventListener('click', () => {
                    const changed = option.value !== select.value;
                    close(true);
                    if (changed && select.isConnected) {
                        select.value = option.value;
                        select.dispatchEvent(new Event('change',{bubbles:true}));
                    }
                });
                list.append(item);
            }
            if (!list.children.length) {
                const empty = document.createElement('p');
                empty.textContent = player ? 'Плееры для этой серии пока недоступны.' : 'Перевод для этой серии пока недоступен.';
                list.append(empty);
            }
        }
        if (!player && globalThis.KomiPlayerUX?.createTrackTabs)
            view.body.append(globalThis.KomiPlayerUX.createTrackTabs(select,renderOptions));
        else renderOptions(Array.from(select.options).filter(option => !option.disabled));
        view.body.append(list);
        const originalAdFree = document.getElementById('komiAdFreeOnlyToggle');
        if (player && originalAdFree && !originalAdFree.hidden) {
            const strict = button(originalAdFree.textContent.trim(), 'komi-mobile-sheet-strict');
            strict.setAttribute('aria-pressed', String(originalAdFree.getAttribute('aria-pressed') === 'true'));
            strict.addEventListener('click', () => {
                close(false);
                if (originalAdFree.isConnected) originalAdFree.click();
            });
            view.footer.append(strict);
        }
        view.focus();
    }
    async function openEpisodes(origin) {
        if (!watchReady()) return;
        const sidebar = document.querySelector('#watchModalContent .komi-watch-sidebar');
        if (!sidebar) return;
        await leaveFullscreen();
        if (!watchReady() || !sidebar.isConnected) return;
        const view = open('episodes', 'Список серий', origin, 'watch');
        if (!view) return;
        const placeholder = document.createComment('Komi mobile episodes restore point');
        sidebar.before(placeholder);
        view.state.moved = {node:sidebar,placeholder};
        view.body.append(sidebar);
        const activeEpisode = sidebar.querySelector('.komi-episode-number.active');
        requestAnimationFrame(() => {
            if (opened !== view.state) return;
            activeEpisode?.scrollIntoView({block:'nearest',behavior:'instant'});
        });
        view.focus();
    }

    function filterInput(id, label) {
        const source = document.getElementById(id);
        if (!source) return null;
        const row = document.createElement('label');
        row.className = 'komi-mobile-sheet-field';
        const caption = document.createElement('span');
        caption.textContent = label;
        const select = document.createElement(source.localName);
        select.className = 'komi-mobile-sheet-select';
        select.setAttribute('aria-label',label);
        if (source.options) {
            for (const option of source.options) {
                const copy=new Option(option.textContent,option.value);
                copy.disabled=option.disabled;select.add(copy);
            }
        } else {
            for (const attr of ['type','min','max','inputmode','placeholder'])
                select.setAttribute(attr,source.getAttribute(attr));
        }
        select.value = source.value;
        select.disabled=source.disabled;
        row.append(caption,select);
        const description=document.getElementById(source.getAttribute('aria-describedby'));
        if(description?.textContent){
            const note=document.createElement('small');
            note.id='komiMobileSheet'+id+'Note';note.textContent=description.textContent;
            select.setAttribute('aria-describedby',note.id);row.append(note);
        }
        return {row,select};
    }
    function openFilters(origin) {
        if (!mobileCatalog.matches || !document.getElementById('komiCatalogGrid')) return false;
        const fieldSpec = [
            ['genre','komiCatalogGenre','Жанр'],
            ['year','komiCatalogYear','Год'],
            ['type','komiCatalogType','Тип'],
            ['yearFrom','komiCatalogYearFrom','Год от'],
            ['yearTo','komiCatalogYearTo','Год до'],
            ['status','komiCatalogReleaseStatus','Статус выхода'],
            ['age','komiCatalogAgeRating','Возрастной рейтинг'],
            ['sort','komiCatalogSort','Сортировка']
        ];
        const fields = Object.create(null);
        for (const [key,id,label] of fieldSpec) {
            const field = filterInput(id,label);
            if (!field) return false;
            fields[key] = field;
        }
        const categoryField=filterInput('komiCatalogCategory','Доступность');
        const audioField=filterInput('komiCatalogAudio','Язык озвучки');
        const view = open('filters', 'Фильтры каталога', origin, 'catalog');
        if (!view) return false;
        const form = document.createElement('form');
        form.className = 'komi-mobile-sheet-filters';
        for (const [key] of fieldSpec) form.append(fields[key].row);
        if(categoryField)form.append(categoryField.row);
        if(audioField)form.append(audioField.row);
        const switchSource = document.getElementById('komiHideWatched');
        const switchRow = switchSource?.parentElement.cloneNode(true);
        const hide = switchRow?.querySelector('input');
        if (hide) {
            switchRow.className = 'komi-mobile-sheet-hide';
            switchRow.removeAttribute('for');
            hide.removeAttribute('id');
            hide.removeAttribute('data-komi-onchange');
            hide.checked = switchSource.checked;
            form.append(switchRow);
        }
        fields.year.select.addEventListener('change', () => {
            if (fields.year.select.value !== 'Все') fields.yearFrom.select.value = fields.yearTo.select.value = '';
        });
        for (const key of ['yearFrom','yearTo']) fields[key].select.addEventListener('change', () => {
            if (fields[key].select.value) fields.year.select.value = 'Все';
        });
        let resetAll = false;
        const reset = button('Сбросить все', 'komi-mobile-sheet-reset');
        reset.addEventListener('click', () => {
            resetAll = true;
            for (const {select} of Object.values(fields)) {
                if (select.options) select.selectedIndex = 0;
                else select.value = '';
            }
            if (hide) hide.checked=false;
            if(categoryField)categoryField.select.value='all';
            if(audioField)audioField.select.value='';
        });
        const apply = button('Применить', 'komi-mobile-sheet-apply');
        apply.type='submit';
        form.addEventListener('submit', event => {
            event.preventDefault();
            const snapshot = {
                ...Object.fromEntries(Object.entries(fields).map(([key,{select}]) => [key,select.value])),
                resetAll,hide:hide?.checked,category:categoryField?.select.value,audio:audioField?.select.value
            };
            const applied = typeof root.komiApplyMobileFilters === 'function' &&
                root.komiApplyMobileFilters(snapshot);
            if (applied) {
                close(false);
                document.getElementById('komiCatalogMobileFilters')?.focus({preventScroll:true});
            }
        });
        view.body.append(form);
        view.footer.append(reset,apply);
        // Submit is associated with the form even though actions sit in the fixed footer.
        apply.addEventListener('click', () => form.requestSubmit());
        apply.type='button';
        view.focus();
        return true;
    }

    function tryPendingFilters() {
        if (pendingHomeFilter && openFilters(document.querySelector('.komi-mobile-filter-trigger'))) {
            pendingHomeFilter = false;
        }
    }
    document.addEventListener('click', event => {
        if (!mobileCatalog.matches) return;
        const trigger = event.target.closest?.('.komi-mobile-filter-trigger');
        if (trigger) { event.preventDefault(); openFilters(trigger); return; }
        const quick = event.target.closest?.('#komiHomeQuickFilters > .section-see-all');
        if (quick && typeof root.navigate === 'function') {
            event.preventDefault();
            event.stopImmediatePropagation();
            pendingHomeFilter = true;
            root.navigate('catalog');
            tryPendingFilters();
            return;
        }
        if (!mobile.matches) return;
        const sourceTrigger = event.target.closest?.('#watchModal #komiWatchSourceSelect');
        if (sourceTrigger && watchReady()) {
            event.preventDefault();
            event.stopImmediatePropagation();
            void openSource(sourceTrigger);
            return;
        }
        const episodeTrigger = event.target.closest?.('#watchModal :is(.komi-v4-drawer,.komi-episodes-toggle)');
        if (episodeTrigger && watchReady()) {
            event.preventDefault();
            event.stopImmediatePropagation();
            void openEpisodes(episodeTrigger);
        }
    }, true);
    document.addEventListener('keydown', event => {
        if (!opened) return;
        if (event.key === 'Escape') {
            event.preventDefault();
            event.stopImmediatePropagation();
            close();
            return;
        }
        if (event.key !== 'Tab') return;
        const items = focusable(opened.layer.querySelector('.komi-mobile-sheet-panel'));
        if (!items.length) return;
        const first = items[0], last = items[items.length - 1];
        if (event.shiftKey && (document.activeElement === first || !opened.layer.contains(document.activeElement))) {
            event.preventDefault(); last.focus();
        } else if (!event.shiftKey && (document.activeElement === last || !opened.layer.contains(document.activeElement))) {
            event.preventDefault(); first.focus();
        }
    }, true);
    mobile.addEventListener?.('change', () => {
        if (!mobile.matches && opened?.scope === 'watch') close(false);
    });
    mobileCatalog.addEventListener?.('change', () => {
        if (!mobileCatalog.matches) {
            pendingHomeFilter = false;
            if (opened?.scope === 'catalog') close(false);
        }
    });
    root.addEventListener('pagehide', () => close(false));

    // The dock is part of the base player HTML, independent of enhancement
    // mount order. Delegated handlers survive episode changes.
    document.addEventListener('click', event => {
        const trigger=event.target.closest?.('#watchModal :is(.komi-mobile-watch-player,.komi-mobile-watch-source,.komi-mobile-watch-episodes)');
        if (!trigger || !watchReady()) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        if (trigger.classList.contains('komi-mobile-watch-player')) void openSource(trigger, true);
        else if (trigger.classList.contains('komi-mobile-watch-source')) void openSource(trigger);
        else void openEpisodes(trigger);
    },true);
    const main = document.getElementById('mainContainer');
    if (main) new MutationObserver(tryPendingFilters).observe(main,{childList:true});
    function ensureWatchDock() {
        const content=document.getElementById('watchModalContent');
        const sidebar=content?.querySelector('.komi-watch-sidebar');
        const stage=content?.querySelector('.komi-watch-stage');
        const host=stage || content?.querySelector('.komi-player-heading') || content?.querySelector('.komi-watch-controls');
        if (!host || !sidebar || !mobile.matches) return;
        let dock=content.querySelector('.komi-mobile-watch-actions');
        if (!dock) {
            dock=document.createElement('div');
            dock.className='komi-mobile-watch-actions';
            dock.append(button('Серии','komi-mobile-watch-episodes'));
            if (content.querySelector('#komiWatchPlayerSelect'))
                dock.append(button('Плеер','komi-mobile-watch-player'));
            if (content.querySelector('#komiWatchSourceSelect'))
                dock.append(button('Озвучка','komi-mobile-watch-source'));
            for(const item of dock.children) {
                item.setAttribute('aria-haspopup','dialog');
                item.setAttribute('aria-controls','komiMobileSheet');
            }
        }
        if(dock.parentElement!==host) {
            const wrapper=stage?.querySelector('.player-wrapper');
            if (wrapper && wrapper.parentElement === stage) wrapper.after(dock);
            else host.prepend(dock);
        }
        dock.hidden=false;
    }
    const watchContent=document.getElementById('watchModalContent');
    if(watchContent) new MutationObserver(ensureWatchDock).observe(watchContent,{childList:true,subtree:true});
    mobile.addEventListener?.('change',ensureWatchDock);
    root.KomiMobileSheets = {openFilters,openSource,openEpisodes,close,ensureWatchDock};
    document.documentElement.classList.add('komi-mobile-sheets-ready');
})(globalThis);
