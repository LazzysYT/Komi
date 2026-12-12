(function (root) {
    'use strict';
    const sourceName = 'Komi HLS';
    const assetDirectory = '/dist/stream-player/';
    const pending = new Map();
    const mounts = new WeakMap();
    let bundle;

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
                const {data, error} = await client.from('anime_episodes')
                    .select('id,anime_id,shikimori_id,episode_number,master_m3u8_url,op_start,op_end,source_type,episode_voices(id,studio_name,lang,is_default),episode_subtitles(id,label,ass_url)')
                    .or('anime_id.eq.' + id + ',shikimori_id.eq.' + exactId)
                    .not('master_m3u8_url', 'is', null)
                    .order('episode_number')
                    .abortSignal(controller.signal);
                if (error) throw error;
                return (data || []).filter(row => Number.isSafeInteger(row.episode_number) && row.episode_number > 0 &&
                    typeof row.master_m3u8_url === 'string' && row.master_m3u8_url.trim() &&
                    (Number(row.anime_id) === id || Number(row.shikimori_id) === exactId));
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
        // Provider episode numbers restart for each release. A combined title
        // lacks a per-season Shikimori mapping, so its existing sources own playback.
        if (!rows.length || seasons.size > 1) return {episodes, streamFor:() => null};
        const season = seasons.values().next().value ?? 1;
        const byNumber = new Map();
        for (const row of rows) {
            if (!byNumber.has(row.episode_number) || Number(row.anime_id) === Number(animeId))
                byNumber.set(row.episode_number, row);
        }
        const lastNumber = episodes.reduce((max, item) => Math.max(max, KomiPlayerCore.episodeNumber(item) || 0), 0);
        const tail = [...byNumber.keys()].filter(number => number > lastNumber).sort((a,b) => a - b)
            .map(number => ({season, number, sources:{}}));
        return {
            episodes: [...episodes, ...tail],
            streamFor: (episode, activeSeason) => episode?.supplemental !== true && activeSeason === season
                ? byNumber.get(KomiPlayerCore.episodeNumber(episode)) || null : null,
        };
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

    root.KomiStreams = {read, catalogEpisodes, load, mount, unmount, sourceName};
})(window);
