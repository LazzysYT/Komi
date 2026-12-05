(function () {
    'use strict';
    const badge = document.getElementById('komiTitleStatus');
    if (!badge || !window.supabase?.createClient) return;
    const fallback = document.getElementById('komiTitleListLink');
    const feedback = document.getElementById('komiTitleStatusFeedback');
    const select = badge.querySelector('select');
    const animeId = Number(badge.dataset.animeId);
    if (!Number.isSafeInteger(animeId) || animeId <= 0) return;

    // Same public client and account storage as the main application.
    const client = window.supabase.createClient('https://xebglnnpoutmdcgukbxf.supabase.co',
        'sb_publishable_SzKz649coUbxHWXjQfdSXQ_GGzzbHrs');
    const tones = new Map([['Смотрю','watching'],['В планах','planned'],
        ['Просмотрено','completed'],['Брошено','dropped'],['Отложено','planned']]);
    let owner = null;
    let savedStatus = '';
    let revision = 0;
    let legacyOption;

    function paint(status) {
        select.value = status;
        badge.dataset.tone = tones.get(status) || '';
    }

    async function load(ownerId) {
        if (owner === ownerId) return;
        const request = ++revision;
        owner = ownerId;
        feedback.textContent = '';
        fallback.hidden = false;
        badge.hidden = true;
        select.disabled = true;
        legacyOption?.remove();
        if (!ownerId) return;
        try {
            const {data,error} = await client.from('komi_anime_lists').select('status')
                .eq('user_id',ownerId).eq('anime_id',animeId).maybeSingle();
            if (request !== revision) return;
            if (error) throw error;
            savedStatus = data?.status || '';
            if (savedStatus && !Array.from(select.options).some(option => option.value === savedStatus)) {
                legacyOption = new Option(savedStatus,savedStatus);
                select.add(legacyOption);
            }
            paint(savedStatus);
            fallback.hidden = true;
            badge.hidden = false;
            select.disabled = false;
        } catch {
            // Leave the existing account/list route available.
        }
    }

    select.addEventListener('change', async () => {
        if (!owner || select.disabled) return;
        const request = revision;
        const status = select.value;
        const list = client.from('komi_anime_lists');
        select.disabled = true;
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
                feedback.textContent = status ? 'Статус сохранён.' : 'Тайтл убран из списка.';
            }
        } catch {
            if (request === revision) {
                paint(savedStatus);
                feedback.textContent = 'Не удалось сохранить статус. Попробуйте ещё раз.';
            }
        } finally {
            if (request === revision) select.disabled = false;
        }
    });

    client.auth.onAuthStateChange((_event,session) => {
        // Auth callbacks run under the session lock. Start database work after it releases.
        setTimeout(() => { void load(session?.user?.id || null); },0);
    });
})();
