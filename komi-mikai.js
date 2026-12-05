(function(root) {
    'use strict';
    const memo = new Map();
    const hosts = new Map([['MoonAnime','moonanime.art'],['Fenix','fenixplay.xyz'],['Ashdi','ashdi.vip'],['Tortuga','tortuga.tw']]);

    function safeEpisodeTracks(data) {
        const tracks = Object.create(null);
        const seen = new Set();
        for (const row of Array.isArray(data?.sources) ? data.sources.slice(0,48) : []) {
            if (!['voice','sub'].includes(row?.kind) || !hosts.has(row.provider) ||
                typeof row.team !== 'string' || typeof row.url !== 'string' || row.url.length > 1600) continue;
            const team = row.team.replace(/[<>\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/gu,'').trim().slice(0,70);
            if (!team) continue;
            let url;
            try { url = new URL(row.url); } catch { continue; }
            if (url.protocol !== 'https:' || url.hostname !== hosts.get(row.provider) || url.username || url.password ||
                url.port || url.pathname === '/' || /\.(?:m3u8|mp4|mpd|webm)$/i.test(url.pathname)) continue;
            const base = (row.kind === 'sub' ? 'UKR SUB' : 'UKR') + ' · ' + team + ' (Плеер ' + row.provider + ')';
            const trackKey = base + '\n' + url.href;
            if (seen.has(trackKey)) continue;
            seen.add(trackKey);
            let label = base;
            for (let n = 2; Object.hasOwn(tracks,label); n++) label = base + ' (' + n + ')';
            tracks[label] = url.href;
        }
        return tracks;
    }

    async function episodeSources(id, episode) {
        if (!Number.isSafeInteger(id) || id < 1 || id > 100000000 ||
            !Number.isFinite(episode) || episode <= 0 || episode > 100000 || !/^\d+(?:\.\d{1,6})?$/.test(String(episode))) return {};
        const key = id + ':' + episode;
        const previous = memo.get(key);
        if (previous?.until > Date.now()) return previous.promise;
        if (memo.size >= 30) memo.delete(memo.keys().next().value);
        const entry = {until:Date.now()+120000,promise:null};
        entry.promise = (async () => {
            try {
                const params = new URLSearchParams({id:String(id),episode:String(episode)});
                const response = await fetch('/api/mikai?' + params,{
                    credentials:'same-origin',signal:AbortSignal.timeout(1500)
                });
                if (!response.ok) throw Error('Mikai unavailable');
                return safeEpisodeTracks(await response.json());
            } catch {
                // Unavailable metadata must never stop an existing player.
                // Debounce retries briefly so a recovery click isn't delayed again.
                entry.until = Date.now() + 12000;
                return {};
            }
        })();
        memo.set(key,entry);
        return entry.promise;
    }
    root.KomiMikai = {episodeSources};
})(window);
