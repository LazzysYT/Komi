(function () {
    'use strict';
    const root = document.getElementById('komiTitleStatus');
    const visual = window.KomiListStatusVisual;
    if (!root || !visual || !window.supabase?.createClient) return;
    const fallback = document.getElementById('komiTitleListLink');
    const feedback = document.getElementById('komiTitleStatusFeedback');
    const toggle = root.querySelector('.komi-title-status-button');
    const menu = document.getElementById('komiTitleStatusMenu');
    const animeId = Number(root.dataset.animeId);
    if (!Number.isSafeInteger(animeId) || animeId <= 0) return;

    // Standalone title pages use the same authorized list table as the SPA.
    const client = window.supabase.createClient('https://xebglnnpoutmdcgukbxf.supabase.co',
        'sb_publishable_SzKz649coUbxHWXjQfdSXQ_GGzzbHrs');
    const statuses = ['Смотрю','В планах','Просмотрено','Отложено','Брошено'];
    const title = root.dataset.animeTitle || 'Аниме';
    let owner = null;
    let savedStatus = '';
    let revision = 0;
    let progressRevision = 0;
    let refreshRevision = 0;
    const signalKey = 'komi_list_changed_v1';
    const watch = document.getElementById('komiTitleWatchAction');
    const watchLabel = watch?.textContent;
    let entries = [];
    try { entries = JSON.parse(watch?.dataset.resumeEntries || '[]'); } catch {}
    const comments = document.getElementById('komiTitleComments');
    if (comments) window.KomiComments?.mount(animeId,{},{
        client,
        container:comments,
        getOwner:()=>owner,
        loginUrl:'/?login=1&reason=comment'
    });
    function paintResume(progress) {
        if (!watch || watch.dataset.explicitEpisode === '1') return;
        const target = window.KomiPlayerCore?.resumeTarget(entries, progress);
        if (!target) return;
        const season = entries.some(item=>item.season!==target.season) ? ' · сезон '+target.season : '';
        watch.textContent = progress ? 'Продолжить с '+target.number+' серии'+season : watchLabel;
        // Preserve the implicit player handoff: the SPA revalidates the latest
        // progress rather than treating this display snapshot as an explicit link.
    }
    async function loadResume(ownerId) {
        const request = ++progressRevision;
        paintResume(null);
        if (!ownerId) {
            try {
                const p = JSON.parse(localStorage.getItem('komi_guest_watch_progress_v1') || '{}')[animeId];
                if (p && Number.isFinite(p.updated) && Number.isInteger(p.season) && p.season > 0 &&
                    Number.isInteger(p.index) && p.index >= 0 && Number.isFinite(p.time) && p.time >= 0 &&
                    Number.isFinite(p.duration) && p.duration >= 0) paintResume(p);
            } catch {}
            return;
        }
        try {
            const {data,error} = await client.from('komi_watch_progress')
                .select('season,episode_index,position_seconds,duration_seconds')
                .eq('user_id',ownerId).eq('anime_id',animeId).maybeSingle();
            if (request !== progressRevision || error || !data || !Number.isInteger(data.episode_index)) return;
            paintResume({season:data.season,index:data.episode_index,time:data.position_seconds,duration:data.duration_seconds});
        } catch {}
    }
    async function refreshStatus() {
        if (!owner || root.hidden || toggle.disabled) return;
        const request = revision;
        const refresh = ++refreshRevision;
        const ownerId = owner;
        try {
            const {data,error} = await client.from('komi_anime_lists').select('status')
                .eq('user_id',ownerId).eq('anime_id',animeId).maybeSingle();
            if (error || request !== revision || refresh !== refreshRevision || owner !== ownerId || toggle.disabled) return;
            const next = typeof data?.status === 'string' ? data.status : '';
            if (next !== savedStatus) {
                closeMenu();
                savedStatus = next;
                paint(next);
            }
        } catch {}
    }
    window.addEventListener('storage',event=>{
        if(event.key === signalKey) {
            try { if (Number(JSON.parse(event.newValue)?.animeId) === animeId) void refreshStatus(); } catch {}
        }
        if(event.key === 'komi_guest_watch_progress_v1' && !owner) void loadResume(null);
    });
    window.addEventListener('pageshow',event=>{
        if(event.persisted) { void refreshStatus(); void loadResume(owner); }
    });

    function paint(status) {
        const kind = visual.renderStatusToggle(toggle,title,status);
        const label = document.createElement('span');
        label.textContent = status || 'В список';
        toggle.append(label);
        if (status && !kind) {
            toggle.title = status;
            toggle.setAttribute('aria-label',status + ': ' + title + '. Изменить статус');
        }
    }
    function closeMenu(restore = false) {
        root.classList.remove('is-open');
        menu.hidden = true;
        menu.replaceChildren();
        toggle.setAttribute('aria-expanded','false');
        if (restore && !root.hidden) toggle.focus({preventScroll:true});
    }
    function renderMenu() {
        for (const status of statuses.concat(savedStatus && !statuses.includes(savedStatus) ? [savedStatus] : [], savedStatus ? [''] : [])) {
            const option = document.createElement('button');
            option.type = 'button';
            option.textContent = status || 'Убрать из списка';
            option.setAttribute('aria-label',option.textContent);
            if (status) option.setAttribute('aria-pressed',String(status === savedStatus));
            option.addEventListener('click',()=>void save(status && status === savedStatus ? '' : status));
            menu.append(option);
        }
        root.classList.add('is-open');
        toggle.setAttribute('aria-expanded','true');
        menu.hidden = false;
        (menu.querySelector('[aria-pressed="true"]') || menu.firstElementChild)?.focus({preventScroll:true});
    }
    async function load(ownerId) {
        if (owner === ownerId) return;
        const request = ++revision;
        owner = ownerId;
        window.KomiComments?.refreshAuth();
        savedStatus = '';
        closeMenu();
        feedback.textContent = '';
        fallback.hidden = false;
        root.hidden = true;
        toggle.disabled = true;
        if (!ownerId) return;
        try {
            const {data,error} = await client.from('komi_anime_lists').select('status')
                .eq('user_id',ownerId).eq('anime_id',animeId).maybeSingle();
            if (request !== revision) return;
            if (error) throw error;
            savedStatus = typeof data?.status === 'string' ? data.status : '';
            paint(savedStatus);
            fallback.hidden = true;
            root.hidden = false;
            toggle.disabled = false;
        } catch {
            // Keep the original list/account link when an authenticated read fails.
        }
    }
    async function save(status) {
        if (!owner || toggle.disabled) return;
        const request = ++revision;
        const list = client.from('komi_anime_lists');
        const restoreFocus = root.contains(document.activeElement);
        closeMenu();
        toggle.disabled = true;
        feedback.textContent = '';
        paint(status);
        try {
            const {data,error} = status
                ? await list.upsert({user_id:owner,anime_id:animeId,status},{onConflict:'user_id,anime_id'})
                    .select('anime_id,status').single()
                : await list.delete().eq('user_id',owner).eq('anime_id',animeId).select('anime_id');
            if (error || (status && (Number(data?.anime_id) !== animeId || data.status !== status)))
                throw error || new Error('Status write not confirmed');
            if (request === revision) {
                savedStatus = status;
                try { localStorage.setItem(signalKey,JSON.stringify({animeId,at:Date.now()})); } catch {}
                feedback.textContent = status ? 'Статус сохранён.' : 'Тайтл убран из списка.';
            }
        } catch {
            if (request === revision) {
                paint(savedStatus);
                feedback.textContent = 'Не удалось сохранить статус. Попробуйте ещё раз.';
            }
        } finally {
            if (request === revision) {
                toggle.disabled = false;
                if (restoreFocus && document.activeElement === document.body) toggle.focus({preventScroll:true});
            }
        }
    }
    toggle.addEventListener('click',()=> {
        if (menu.hidden) renderMenu(); else closeMenu(true);
    });
    root.addEventListener('keydown',event=>{
        if (event.key === 'Escape' && !menu.hidden) {event.preventDefault();closeMenu(true);}
    });
    document.addEventListener('pointerdown',event=>{
        if (!root.contains(event.target) && !menu.hidden) closeMenu();
    });
    root.addEventListener('focusout',event=>{
        if (event.relatedTarget && !root.contains(event.relatedTarget)) closeMenu();
    });
    client.auth.onAuthStateChange((_event,session) => {
        // Auth callbacks run under the session lock. Wait for it to release.
        setTimeout(() => { const uid=session?.user?.id || null; void load(uid); void loadResume(uid); },0);
    });
})();
