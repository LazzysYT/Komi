(function (root) {
    'use strict';
    const sourceName = 'Komi HLS';
    const assetDirectory = '/dist/stream-player/';
    const pending = new Map();
    const requested = new Map();
    const mounts = new WeakMap();
    const episodeFields = 'id,anime_id,shikimori_id,episode_number,master_m3u8_url,op_start,op_end,source_type,episode_voices(id,studio_name,lang,is_default,stream_url,source_type),episode_subtitles(id,label,ass_url,lang)';
    let bundle;

    async function readPages(query) {
        const rows = [];
        for (let offset=0;;offset+=1000) {
            const request = query();
            const {data,error} = await (request.range ? request.range(offset,offset+999) : request);
            if (error) throw error;
            rows.push(...(data || []));
            if (!request.range || !data || data.length<1000) return rows;
        }
    }

    async function read(client, anime) {
        const id = Number(anime?.id);
        if (!client || !Number.isSafeInteger(id) || id < 1) return [];
        const shikimoriId = Number(anime.shikimoriId);
        const exactId = Number.isSafeInteger(shikimoriId) && shikimoriId > 0 ? shikimoriId : id;
        const key = id + ':' + exactId;
        const cached = pending.get(key);
        if (cached && cached.until > Date.now()) return cached.promise;
        if (pending.size >= 40) pending.delete(pending.keys().next().value);
        const entry = {until:Date.now() + 30000};
        entry.promise = (async () => {
            const controller = new AbortController();
            const timeout = setTimeout(() => controller.abort(),2500);
            try {
                const primary = readPages(() => client.from('anime_episodes').select(episodeFields)
                    .or('anime_id.eq.' + id + ',shikimori_id.eq.' + exactId)
                    .not('master_m3u8_url', 'is', null)
                    .order('anime_id').order('episode_number')
                    .abortSignal(controller.signal));
                const links = Promise.resolve().then(() => client.from('stream_season_links')
                    .select('season_number,stream_anime_id').eq('anime_id', id).abortSignal(controller.signal))
                    .catch(() => null);
                const [data, linked] = await Promise.all([primary, links]);
                const seasonById = new Map((linked?.error ? [] : linked?.data || [])
                    .filter(link => Number.isSafeInteger(link.season_number) && Number.isSafeInteger(Number(link.stream_anime_id)))
                    .map(link => [Number(link.stream_anime_id), link.season_number]));
                const otherIds = [...seasonById.keys()].filter(linkId => linkId !== id);
                const extra = otherIds.length ? await readPages(() => client.from('anime_episodes')
                    .select(episodeFields).in('anime_id', otherIds).not('master_m3u8_url', 'is', null)
                    .order('anime_id').order('episode_number').abortSignal(controller.signal)).catch(() => []) : [];
                const rows = new Map();
                for (const row of [...data, ...extra]) {
                    const rowId = Number(row.anime_id);
                    if (Number.isSafeInteger(row.episode_number) && row.episode_number > 0 &&
                        typeof row.master_m3u8_url === 'string' && row.master_m3u8_url.trim() &&
                        (rowId === id || Number(row.shikimori_id) === exactId || seasonById.has(rowId))) {
                        rows.set(row.id, {...row, season_number:seasonById.get(rowId)});
                    }
                }
                return [...rows.values()];
            } catch {
                if (pending.get(key) === entry) pending.delete(key);
                return [];
            } finally {
                clearTimeout(timeout);
            }
        })();
        pending.set(key, entry);
        return entry.promise;
    }

    function catalogEpisodes(episodes, rows, animeId) {
        const seasons = new Set(episodes.filter(Boolean).map(KomiPlayerCore.episodeSeason));
        if (!rows.length) return {episodes, streamFor:() => null};
        const newSeasons = seasons.size === 1 ? rows.filter(row => row.season_number > 1 && !seasons.has(row.season_number)) : [];
        if (seasons.size > 1 || newSeasons.length) {
            const bySeasonEpisode = new Map(rows.filter(row => row.season_number)
                .map(row => [row.season_number + ':' + row.episode_number, row]));
            for (const row of rows) {
                if (Number(row.anime_id) === Number(animeId) && Number(row.shikimori_id) === Number(animeId) && !row.season_number &&
                    !bySeasonEpisode.has('1:' + row.episode_number))
                    bySeasonEpisode.set('1:' + row.episode_number,{...row,season_number:1});
            }
            const present = new Set(episodes.filter(item => item && !item.supplemental).map(item =>
                KomiPlayerCore.episodeSeason(item) + ':' + KomiPlayerCore.episodeNumber(item)));
            const addedEpisodes = [...bySeasonEpisode].filter(([key]) => !present.has(key))
                .map(([,row]) => ({season:row.season_number,number:row.episode_number,sources:{}}));
            return {episodes:[...episodes,...addedEpisodes], streamFor:(episode, season) => episode?.supplemental !== true
                ? bySeasonEpisode.get(season + ':' + KomiPlayerCore.episodeNumber(episode)) || null : null};
        }
        const season = seasons.values().next().value ?? 1;
        const byNumber = new Map();
        for (const row of rows) {
            if (row.season_number && row.season_number !== season) continue;
            if (!byNumber.has(row.episode_number) || Number(row.anime_id) === Number(animeId))
                byNumber.set(row.episode_number, row);
        }
        const present = new Set(episodes.filter(item => item && !item.supplemental).map(KomiPlayerCore.episodeNumber));
        const tail = [...byNumber.keys()].filter(number => !present.has(number)).sort((a,b) => a - b)
            .map(number => ({season, number, sources:{}}));
        return {
            episodes: [...episodes, ...tail],
            streamFor: (episode, activeSeason) => episode?.supplemental !== true && activeSeason === season
                ? byNumber.get(KomiPlayerCore.episodeNumber(episode)) || null : null,
        };
    }

    async function request(client, anime, episode=1) {
        const id = Number(anime?.shikimoriId || anime?.id);
        if (!client || !Number.isSafeInteger(id) || id < 1 || requested.get(id) > Date.now()) return;
        if (requested.size >= 256) requested.delete(requested.keys().next().value);
        requested.set(id, Date.now() + 300000);
        try {
            const result = await client.rpc('request_anime_stream', {p_shikimori_id:id, p_title:String(anime.title || '').slice(0, 240)});
            if (result?.error || !client.functions?.invoke || !Number.isSafeInteger(episode) || episode<1) return false;
            if (!(await client.auth?.getSession?.())?.data?.session) return false;
            const {data} = await client.functions.invoke('resolve-episode?id='+id+'&episode='+episode, {body:{}});
            if (data?.published) {
                pending.delete(Number(anime.id)+':'+id);
                return true;
            }
        } catch {
            // The reserve player remains available if the queue cannot be reached.
        }
    }

    async function markOpened(client, episode) {
        if (!client || episode?.source_type !== 'self_hosted' || !/^[a-f0-9-]{36}$/i.test(episode.id)) return;
        try {
            await client.rpc('mark_self_hosted_stream_open', {p_episode_id:episode.id});
        } catch {
            // Playback remains available when telemetry is offline.
        }
    }

    function showVoices(container, rows) {
        if (!container) return;
        const names = [...new Set(rows.flatMap(row => (row.episode_voices || [])
            .filter(voice => voice.studio_name?.trim()).map(voice => [
                {uk:'UA',ru:'RU',ja:'JP'}[voice.lang], voice.studio_name.trim(),
            ].filter(Boolean).join(' · '))))];
        container.replaceChildren();
        container.hidden = !names.length;
        for (const name of names) {
            const badge = document.createElement('span');
            badge.textContent = name;
            container.append(badge);
        }
    }

    function observeCards(client) {
        if (typeof client?.rpc !== 'function' || typeof IntersectionObserver !== 'function') return;
        const selector = '.komi-poster-card[data-komi-anime-id]';
        const seen = new Set();
        const waiting = new Set();
        let timer;
        function flush() {
            timer = undefined;
            const ids = [...waiting].slice(0,20);
            ids.forEach(id => waiting.delete(id));
            if (ids.length) Promise.resolve(client.rpc('request_rendered_anime_streams',{p_ids:ids})).catch(() => {});
            if (waiting.size) timer = setTimeout(flush,300);
        }
        const cards = new IntersectionObserver(entries => {
            for (const entry of entries) {
                if (!entry.isIntersecting) continue;
                cards.unobserve(entry.target);
                const id = Number(entry.target.dataset.komiAnimeId);
                if (!Number.isSafeInteger(id) || id < 1 || seen.has(id)) continue;
                seen.add(id);
                waiting.add(id);
            }
            if (waiting.size && timer === undefined) timer = setTimeout(flush,300);
        });
        const register = node => {
            if (node.nodeType !== 1) return;
            if (node.matches(selector)) cards.observe(node);
            node.querySelectorAll(selector).forEach(card => cards.observe(card));
        };
        const unregister = node => {
            if (node.nodeType !== 1 || node.isConnected) return;
            if (node.matches(selector)) cards.unobserve(node);
            node.querySelectorAll(selector).forEach(card => cards.unobserve(card));
        };
        register(document.body);
        new MutationObserver(records => records.forEach(record => {
            record.removedNodes.forEach(unregister);
            record.addedNodes.forEach(register);
        })).observe(document.body,{subtree:true,childList:true});
    }

    function load() {
        if (!bundle) {
            const css = document.createElement('link');
            css.rel = 'stylesheet';
            css.href = assetDirectory + 'player.css';
            const styles = new Promise((resolve,reject) => {
                css.onload = resolve;
                css.onerror = reject;
            });
            document.head.append(css);
            bundle = Promise.all([import(assetDirectory + 'player.js'), styles]).then(([module]) => module)
                .catch(error => { css.remove(); bundle = null; throw error; });
        }
        return bundle;
    }

    function unmount(container) {
        if (!container) return;
        mounts.get(container)?.unmount();
        mounts.delete(container);
    }

    function mount(module, container, options) {
        unmount(container);
        const player = module.mount(container, {progressKey:false, autoNext:false, ...options});
        mounts.set(container, player);
        return player;
    }

    root.KomiStreams = {read, request, markOpened, showVoices, observeCards, catalogEpisodes, load, mount, unmount, sourceName};
})(window);
