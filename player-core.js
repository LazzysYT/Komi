/* Shared source parsing and ordered, coalesced persistence. Also used by tests. */
(function (root) {
    'use strict';
    function source(raw) {
        if (typeof raw !== 'string') return {url: '', kind: 'missing'};
        let value = raw.trim();
        const iframe = /^<iframe\b/i.test(value);
        if (iframe) {
            value = value.match(/\bsrc\s*=\s*["']([^"']+)["']/i)?.[1] || '';
            value = value.replace(/&amp;/gi, '&').replace(/&quot;/gi, '"').replace(/&#(?:39|x27);/gi, "'");
        }
        if (value.startsWith('//')) value = 'https:' + value;
        try {
            const url = new URL(value);
            if (url.protocol !== 'https:' || url.username || url.password) throw Error('Invalid source');
            // Public demo clips are not episodes. Refuse even stale cached links.
            if (['commondatastorage.googleapis.com', 'storage.googleapis.com'].includes(url.hostname.toLowerCase()) &&
                url.pathname.startsWith('/gtv-videos-bucket/sample/')) throw Error('Not anime media');
            const kind = /\.(mp4|webm|ogg)$/i.test(url.pathname) ? 'video'
                : /\.m3u8$/i.test(url.pathname) ? 'hls' : 'embed';
            return {url: url.href, kind};
        } catch { return {url: '', kind: 'missing'}; }
    }
    function finite(value) { return Number.isFinite(Number(value)) ? Math.max(0, Number(value)) : 0; }
    function episodeSeason(episode) { return Number(episode?.season) || 1; }
    function episodeNumber(episode) {
        const raw = String(episode?.number ?? '').trim();
        const legacy = String(episode?.title ?? '').trim().match(/^(?:Эпизод|Серия|Episode)\s+(\d{1,6})$/iu)?.[1];
        const value = /^\d{1,6}(?:\.0+)?$/.test(raw) && Number(raw) > 0 ? Number(raw) : Number(legacy);
        return Number.isSafeInteger(value) && value > 0 ? value : null;
    }

    function seasonEpisodes(episodes, season) {
        const records = episodes.map((episode, index) => ({episode, index}))
            .filter(({episode}) => episode && episodeSeason(episode) === season)
            .sort((a, b) => (Number(a.episode.number) || 0) - (Number(b.episode.number) || 0));
        const byNumber = new Map();
        const merged = [];
        records.forEach(({episode, index}, slot) => {
            const number = String(episode.number ?? '').trim();
            const key = /^\d+$/.test(number) ? Number(number) : null;
            let item = key === null ? null : byNumber.get(key);
            if (!item) {
                item = {...episode, originalIdx: index, slots: [], sources: Object.create(null), origins: Object.create(null)};
                merged.push(item);
                if (key !== null) byNumber.set(key, item);
            }
            // A duplicate is an alternate source, not an extra when any row marks it as main.
            if (episode.supplemental !== true) item.supplemental = false;
            item.slots.push(slot);
            for (const field of ['preview', 'thumbnail', 'screenshot', 'duration', 'durationSeconds']) {
                if (!item[field] && episode[field]) item[field] = episode[field];
            }
            const declared = Object.entries(episode.sources || {})
                .map(([name, raw]) => [name, source(raw).url]).filter(([, url]) => url);
            const entries = declared.length ? declared : [['Default', source(episode.url).url]];
            for (const [name, url] of entries) {
                if (!url) continue;
                let label = name;
                let suffix = 2;
                while (item.sources[label] && item.sources[label] !== url) label = name + ' (' + suffix++ + ')';
                if (item.sources[label]) continue;
                item.sources[label] = url;
                item.origins[label] = {index, name: declared.length ? name : 'Основной источник'};
            }
        });
        // A licensed, verified ad-free stream should be the first playback option
        // even when duplicate legacy episode rows were coalesced above.
        for (const item of merged) {
            const ranked = Object.entries(item.sources).sort(([a], [b]) =>
                Number(b.startsWith('Без рекламы · ')) - Number(a.startsWith('Без рекламы · ')));
            const preferred = Object.create(null);
            for (const [label, url] of ranked) preferred[label] = url;
            item.sources = preferred;
        }
        return merged;
    }
    // A legacy provider numbers supplemental uploads after the
    // original series. Keep the pre-existing, source-verified exception in one
    // shared classifier, not in each display surface. The catalog write-time
    // projection is checked against this classifier in catalog-episode-counts-db.test.cjs.
    // Original series count: https://www.tbs.co.jp/tbs-ch/item/a0188/
    const legacySupplemental = new Map([['5114', {season:1, main:64, first:65, last:68, source:'Озвучка STEPonee', name:'STEPonee'}]]);
    function episodePresentation(animeId, season, episodes) {
        const rule = legacySupplemental.get(String(animeId));
        const legacy = episodes.map(episode => {
            if (episode?.supplemental === true || !rule || rule.season !== season) return false;
            const number = episodeNumber(episode);
            const names = Object.keys(episode?.sources || {});
            return number >= rule.first && number <= rule.last && names.length === 1 &&
                names[0] === rule.source && !!source(episode.sources[rule.source]).url;
        });
        const explicit = episodes.map(episode => episode?.supplemental === true);
        const legacyCount = legacy.filter(Boolean).length;
        const verified = legacyCount > 0 && episodes.length - explicit.filter(Boolean).length - legacyCount === rule.main;
        const supplemental = explicit.map((value, index) => value || (verified && legacy[index]));
        const supplementalProviders = legacy.map(value => verified && value ? rule.name : '');
        const extraCount = supplemental.filter(Boolean).length;
        const mainCount = episodes.length - extraCount;
        return {
            supplemental, supplementalProviders, mainCount, extraCount,
            summary: extraCount ? (verified && extraCount === legacyCount
                ? mainCount + ' основные серии · ' + extraCount + ' доп. выпуска ' + rule.name
                : 'Основных серий: ' + mainCount + ' · Дополнительных выпусков: ' + extraCount) : ''
        };
    }
    function validEpisodeCount(value) {
        return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= 2147483647;
    }
    // The ambiguous Yummy CVH route supplies 32 rows for this announced
    // animation without a verified episode mapping. Keep exact-source exclusions
    // separate from release year: a legitimate alternate source may arrive early.
    const quarantinedCvhAnimeId = '60566';
    function isQuarantinedCvhAnime(animeId) { return String(animeId) === quarantinedCvhAnimeId; }
    function playableQuarantinedTitleEpisodes(episodes, animeId) {
        if (!isQuarantinedCvhAnime(animeId)) return episodes;
        return episodes.filter(episode => {
            if (!episode || typeof episode !== 'object' || Array.isArray(episode)) return false;
            const declared = Object.entries(episode.sources || {}).filter(([, raw]) => source(raw).url);
            const sources = declared.length ? Object.fromEntries(declared) : {Default:episode.url};
            const eligible = watchEpisodeSources(sources, {animeId});
            return Object.values(eligible).some(raw => source(raw).url);
        });
    }
    function episodeInventory(data, animeId) {
        if (isQuarantinedCvhAnime(animeId)) {
            if (Array.isArray(data?.episodes) && (data.komiDetailsLoaded || data.episodes.length)) {
                data = {episodes:playableQuarantinedTitleEpisodes(data.episodes,animeId)};
            } else if (data?.komiCvhSourceChecked !== true) {
                // An older public projection/cache cannot distinguish these rows
                // and must not show the known false positive before refresh.
                return {mainCount:0, extraCount:0};
            }
        }
        if (validEpisodeCount(data?.mainEpisodeCount) && validEpisodeCount(data?.extraEpisodeCount))
            return {mainCount:data.mainEpisodeCount, extraCount:data.extraEpisodeCount};
        const episodes = Array.isArray(data?.episodes) ? data.episodes.filter(item =>
            item && typeof item === 'object' && !Array.isArray(item)) : [];
        if (episodes.length) {
            let mainCount = 0, extraCount = 0;
            for (const season of new Set(episodes.map(episodeSeason))) {
                const presentation = episodePresentation(animeId, season, seasonEpisodes(episodes, season));
                mainCount += presentation.mainCount;
                extraCount += presentation.extraCount;
            }
            return {mainCount, extraCount};
        }
        // Existing public card snapshots predate the split. Do not guess which
        // rows were extras; retain the verified aggregate until refresh.
        const raw = data?.episodeCount;
        const count = typeof raw === 'number' || typeof raw === 'string' && /^\d+$/.test(raw.trim()) ? Number(raw) : 0;
        return {mainCount:validEpisodeCount(count) ? count : 0, extraCount:0};
    }
    // Catalog cards get dates from both legacy metadata and bot records.
    // Use the same precedence on the server, from IndexedDB and live.
    function titleReleaseYear(data) {
        for (const value of [data?.year,data?.aired_on,data?.airedOn,data?.releaseYear]) {
            const found = String(value ?? '').match(/(?:^|\D)((?:19|20)\d{2})(?:\D|$)/);
            if (found) return found[1];
        }
        return '';
    }
    function titleTypeLabel(data) {
        const kind = String(data?.type || data?.kind || '').trim().toLowerCase();
        if (['movie','film','фильм'].includes(kind)) return 'Фильм';
        if (kind === 'ova') return 'OVA';
        if (kind === 'ona') return 'ONA';
        if (['special','спецвыпуск'].includes(kind)) return 'Special';
        return 'Сериал';
    }
    // Match the public catalog seed. Detailed player availability stays with
    // the player, while this rank is based on the same summary on every device.
    function catalogListingWatchable(data, animeId) {
        if (data?.syncStatus !== 'synced') return false;
        if (isQuarantinedCvhAnime(animeId) && data.komiCvhSourceChecked !== true) return false;
        if (validEpisodeCount(data.mainEpisodeCount) && validEpisodeCount(data.extraEpisodeCount))
            return data.mainEpisodeCount > 0 || data.extraEpisodeCount > 0;
        return validEpisodeCount(data.episodeCount) && data.episodeCount > 0;
    }
    function catalogListingRating(value) {
        if (typeof value !== 'number' && typeof value !== 'string') return 0;
        const score = String(value).replace(/^ +| +$/g, '');
        return /^[+-]?(?:[0-9]{1,16}(?:[.][0-9]{0,16})?|[.][0-9]{1,16})$/.test(score) ? Number(score) : 0;
    }
    const catalogFirstScreen = Object.freeze({
        limit: 24,
        order: 'catalog_watchable.desc,catalog_year.desc,catalog_rating.desc,shikimori_id.asc'
    });
    function announcedRelease(data,year,now = new Date()) {
        const status = String(data?.status || data?.releaseStatus || data?.animeStatus || '');
        return Number(year)>now.getFullYear() || /announced|not yet aired|not_yet_aired|anons|анонс/i.test(status);
    }
    // A catalogue count is not an episode number (specials and gaps are possible).
    function posterEpisodeLabel(data, id, type = titleTypeLabel(data)) {
        if (type === 'Фильм') return type;
        const counts = episodeInventory(data,id);
        if (isQuarantinedCvhAnime(id) && !counts.mainCount) return announcedRelease(data,titleReleaseYear(data)) ? 'Анонс' : '';
        const positive = value => (typeof value === 'number' || typeof value === 'string') &&
            /^[1-9]\d{0,4}$/.test(String(value)) ? Number(value) : 0;
        const latest = [data?.lastEpisodeNumber,data?.last_episode_number,data?.lastEpisode]
            .map(positive).find(Boolean);
        if (latest) return 'Серия ' + latest;
        const aired = positive(data?.episodesAired ?? data?.episodes_aired);
        const total = positive(data?.totalEpisodes ?? data?.episodes);
        if (aired) return aired <= total ? aired + ' / ' + total : 'Серия ' + aired;
        if (counts.mainCount) return counts.mainCount + ' сер.';
        if (announcedRelease(data,titleReleaseYear(data))) return 'Анонс';
        return type === 'Сериал' ? 'TV' : ['OVA','ONA','Special'].includes(type) ? type : '';
    }
    function episodeCardLabel({mainCount, extraCount}, isMovie = false) {
        return [!isMovie && mainCount ? mainCount + ' сер.' : '', extraCount ? (mainCount && !isMovie ? '+ ' : '') + extraCount + ' доп.' : ''].filter(Boolean).join(' ');
    }
    // The licensed partner bot is the only intended producer of this label.
    // Never infer "ad-free" from an arbitrary direct MP4/HLS link.
    function verifiedAdFree(name, raw) {
        const item = source(raw);
        return typeof name === 'string' && name.startsWith('Без рекламы · ') &&
            ['video', 'hls'].includes(item.kind);
    }
    function playbackAudioLanguage(value) {
        return value === 'RUS' || value === 'UKR' ? value : '';
    }
    function matchesPlaybackTrack(name, language, subtitles = false) {
        if (!language) return false;
        const track = playbackTrack(name);
        return track.language === language && track.subtitles === subtitles;
    }
    function selectPlaybackSource(sources, options = {}) {
        const entries = Object.entries(sources && typeof sources === 'object' ? sources : {})
            .map(([name, raw]) => ({name, ...source(raw)}))
            .filter(item => item.url);
        const approved = entries.filter(item => verifiedAdFree(item.name, item.url));
        const eligible = options.adFreeOnly ? approved : entries;
        let chosen;
        // A conscious source choice wins when the strict filter allows it.
        if (options.requestedSource != null) {
            chosen = eligible.find(item => item.name === options.requestedSource);
        }
        const audioLanguage = playbackAudioLanguage(options.preferredAudioLanguage);
        // Ukrainian subtitles are the first fallback when the viewer chose
        // Ukrainian but this episode has no matching audio in the eligible set.
        // Neither preference can disable strict mode or override a manual choice.
        if (!chosen && audioLanguage) {
            const matchingAudio = eligible.filter(item => matchesPlaybackTrack(item.name, audioLanguage));
            const matching = !matchingAudio.length && audioLanguage === 'UKR'
                ? eligible.filter(item => matchesPlaybackTrack(item.name, audioLanguage, true)) : matchingAudio;
            chosen = matching.find(item => approved.includes(item)) ||
                matching.find(item => ['video','hls'].includes(item.kind)) || matching[0];
        }
        // Otherwise always prefer a licensed ad-free option, even over a
        // previously saved external iframe or non-approved direct file.
        if (!chosen && approved.length) chosen = approved[0];
        if (!chosen && options.preferredSource != null) {
            chosen = eligible.find(item => item.name === options.preferredSource &&
                (['video','hls'].includes(item.kind) ||
                 !eligible.some(other => ['video','hls'].includes(other.kind))));
        }
        // A temporary partner iframe is an ordinary external player: not a
        // certified ad-free direct stream. Prefer it only in normal mode.
        if (!chosen && !options.adFreeOnly && options.partnerPreferred) {
            chosen = eligible.find(item => item.name === options.partnerPreferred &&
                item.kind === 'embed' && (() => {
                    try {
                        const host=new URL(item.url).hostname.toLowerCase();
                        return host === 'anivibe.pro' || host.endsWith('.anivibe.pro');
                    } catch { return false; }
                })());
        }
        if (!chosen) chosen = eligible.find(item => ['video','hls'].includes(item.kind)) || eligible[0];
        return {
            name: chosen?.name || '',
            url: chosen?.url || '',
            availableNames: eligible.map(item => item.name),
            approvedCount: approved.length,
            strictBlocked: Boolean(options.adFreeOnly && !approved.length)
        };
    }
    // Never offer a second label pointing at the same failed media URL.
    // The same strict-mode policy applies to recovery as to initial playback.
    function fallbackPlaybackSource(sources, activeName, options = {}) {
        const active = source(sources?.[activeName]).url;
        const seen = new Set(active ? [active] : []);
        const alternatives = Object.create(null);
        const entries = Object.entries(sources || {}).sort(([a, av], [b, bv]) =>
            Number(verifiedAdFree(b, bv)) - Number(verifiedAdFree(a, av)));
        for (const [name, raw] of entries) {
            const parsed = source(raw);
            if (!parsed.url || name === activeName || seen.has(parsed.url)) continue;
            seen.add(parsed.url);
            alternatives[name] = parsed.url;
        }
        return selectPlaybackSource(alternatives, {
            adFreeOnly: Boolean(options.adFreeOnly), preferredAudioLanguage:options.preferredAudioLanguage
        });
    }
    // This precise embed displayed «Данного сезона не существует» in Kodik.
    // Keep the catalog, dub names and original episode/Party indices untouched;
    // a corrected URL, a neighboring episode or a different title stays eligible.
    function watchEpisodeSources(sources, {animeId, season, number} = {}) {
        const selected = {...sources};
        if (isQuarantinedCvhAnime(animeId)) {
            for (const [name, raw] of Object.entries(selected)) {
                const parsed = source(raw);
                if (!parsed.url) continue;
                const url = new URL(parsed.url);
                if (url.hostname === 'ru.yummyani.me' && url.pathname === '/iframeCVH.html' &&
                    url.searchParams.getAll('anime_id').includes(quarantinedCvhAnimeId)) delete selected[name];
            }
            return selected;
        }
        if (String(animeId) !== '5114' || Number(season) !== 1 || Number(number) !== 2) return selected;
        for (const [name, raw] of Object.entries(selected)) {
            const parsed = source(raw);
            if (!parsed.url) continue;
            const url = new URL(parsed.url);
            if (url.origin === 'https://kodikplayer.com' &&
                url.pathname === '/serial/7884/d5bb968fd3ac83b29b02a5c955166563/720p' &&
                url.searchParams.get('season') === '1' &&
                url.searchParams.get('only_episode') === 'true' &&
                url.searchParams.get('episode') === '2') delete selected[name];
        }
        return selected;
    }
    // These names are presentation only. The checked catalogue key still
    // identifies the precise URL, original episode slot and resume record.
    // Older stored labels can carry the format before a provider/duplicate suffix.
    const legacySubtitleSuffix = /\s*\((?:субтитры|субтитри|subs?|subtitles)\)(?=\s*(?:\((?:Плеер\s+[^()]+|Альтернативная)\))?\s*(?:\(\d+\))?$)/iu;
    function playbackVoiceLabel(name) {
        const label = String(name || '').replace(/^Без рекламы\s*·\s*/iu, '')
            .replace(/\s*\((?:Плеер\s+[^()]+|Альтернативная)\)(?=\s*(?:\(\d+\))?$)/iu, '').trim()
            .replace(/^(?:RUS|UKR)(?:\s+SUB)?\s*·\s*/iu,'')
            .replace(/^Озвучка\s+/iu, '')
            .replace(/^Default$/i, 'Основная дорожка')
            .replace(/^AniVibe\s*·\s*партнёрский$/iu, 'В настройках плеера');
        return playbackTrack(name).language ? label.replace(legacySubtitleSuffix, '').trim() : label;
    }
    function playbackTrack(name) {
        const raw = String(name || '').replace(/^Без рекламы\s*·\s*/iu,'').trim();
        const explicit = raw.match(/^(RUS|UKR)(?:\s+(SUB))?\s*·\s*/iu);
        const human = raw.match(/^(?:Озвучка\s+|Дубляж\s+|Субтитры\s+)?(русск(?:ий|ая|ие)|украинск(?:ий|ая|ие)|українськ(?:ий|а|і))(?=\s|$)/iu);
        const language = explicit ? explicit[1].toUpperCase() : human ? (/^рус/iu.test(human[1]) ? 'RUS' : 'UKR') : '';
        const trackLabel = raw.slice(explicit?.[0]?.length || 0);
        const subtitles = Boolean(explicit?.[2] || (language && legacySubtitleSuffix.test(trackLabel)) ||
            /^(?:субтитры|субтитри|subs?|subtitles)(?=\s|$)/iu.test(trackLabel) ||
            /^(?:русские|украинские|українські)\s+(?:субтитры|субтитри)(?=\s|$)/iu.test(trackLabel));
        return {language,subtitles,prefix:explicit?.[0] || ''};
    }
    function playbackVoiceIdentity(name) {
        const track=playbackTrack(name);
        let label = playbackVoiceLabel(name).replace(/\s+\([2-9][0-9]*\)$/u,'').trim().toLocaleLowerCase('ru-RU');
        // Verified team rebrand (https://t.me/s/robotaholosom/3275).
        // Only match the exact credit on confirmed Ukrainian tracks. This
        // changes preference comparison, never the source key or episode.
        if (track.language === 'UKR' && label === 'робота голосом') label = 'рідний голос';
        return label + (track.language ? '|'+track.language+(track.subtitles?':sub':':voice') : '');
    }
    function playbackLanguageBadge(track) {
        const code = {RUS:'RU', UKR:'UA'}[track.language];
        return code ? code + (track.subtitles ? ' субтитры' : '') : '';
    }
    const ukrainianPlayerHosts=new Map([['moonanime.art','moonanime'],['fenixplay.xyz','fenix'],['ashdi.vip','ashdi'],['tortuga.tw','tortuga']]);
    function playbackGroups(sources, eligibleNames) {
        const groups = new Map();
        for (const name of eligibleNames || []) {
            const {url,kind} = source(sources?.[name]);
            if (!url) continue;
            const host = new URL(url).hostname.replace(/^www\./i,'');
            const explicit = String(name).match(/\s*\(Плеер\s+(CVH|Kodik|AniVibe|Alloha|Aksor|MoonAnime|Fenix|Ashdi|Tortuga)\)/iu)?.[1]?.toLowerCase();
            const known = {cvh:'CVH',kodik:'Kodik',anivibe:'AniVibe',alloha:'Alloha',aksor:'Aksor',moonanime:'MoonAnime',fenix:'Fenix',ashdi:'Ashdi',tortuga:'Tortuga'};
            const key = kind !== 'embed' ? 'komi' : explicit ||
                (/^(?:[^.]+\.)*anivibe\.pro$/i.test(host) ? 'anivibe' :
                 /^(?:[^.]+\.)*kodik(?:player|db|cdn)?\.(?:com|info|cc|biz|net)$/i.test(host) ? 'kodik' :
                 /^(?:[^.]+\.)*cvh[^.]*\./i.test(host) ? 'cvh' :
                 host === 'alloha.yani.tv' ? 'alloha' :
                 ukrainianPlayerHosts.get(host) || 'ext:' + host);
            let group = groups.get(key);
            if (!group) {
                group = {key, label:key === 'komi' ? 'KomiAnime' : known[key] || host, voices:[]};
                groups.set(key,group);
            }
            const track=playbackTrack(name), badge=playbackLanguageBadge(track);
            const voiceLabel = playbackVoiceLabel(name) + (badge ? ' · '+badge : '');
            // Do not give distinct URLs indistinguishable labels within one player.
            const labels = new Set(group.voices.map(voice => voice.label));
            let label = voiceLabel;
            for (let i = 2; labels.has(label); i++) label = voiceLabel + ' (' + i + ')';
            group.voices.push({name,label,language:track.language,subtitles:track.subtitles});
        }
        return [...groups.values()].map(group=>{
            const badges=[...new Set(group.voices.map(playbackLanguageBadge).filter(Boolean))];
            return {...group,displayLabel:group.label+(badges.length ? ' · '+badges.join(' / ') : '')};
        });
    }
    function playbackVoiceChoices(groups) {
        const voices = (groups || []).flatMap(group => group.voices.map(voice => ({
            ...voice, playerKey:group.key, playerLabel:group.label
        })));
        const counts = new Map();
        for (const voice of voices) counts.set(voice.label, (counts.get(voice.label) || 0) + 1);
        return voices.map(voice => ({
            ...voice, label:counts.get(voice.label) > 1 ? voice.label + ' · ' + voice.playerLabel : voice.label
        }));
    }
    function playbackGroupSource(group, voiceName, preferredAudioLanguage) {
        const voices = group?.voices || [];
        return (voices.find(voice => voice.name === voiceName) ||
            (voiceName && voices.find(voice => playbackVoiceIdentity(voice.name) === playbackVoiceIdentity(voiceName))) ||
            voices.find(voice => matchesPlaybackTrack(voice.name, preferredAudioLanguage)) ||
            (preferredAudioLanguage === 'UKR' && voices.find(voice => matchesPlaybackTrack(voice.name, 'UKR', true))) ||
            voices[0])?.name || '';
    }

    function nextEpisodeTranslation(sources, currentSource, adFreeOnly) {
        if (!currentSource) return null;
        const {availableNames} = selectPlaybackSource(sources, {adFreeOnly});
        const identity = playbackVoiceIdentity(currentSource);
        if (availableNames.some(name => playbackVoiceIdentity(name) === identity)) return null;
        const alternatives = availableNames.length ? availableNames : Object.keys(sources);
        if (!alternatives.length) return null;
        const onlySubtitles = alternatives.every(name => playbackTrack(name).subtitles);
        return {from:playbackVoiceLabel(currentSource), onlySubtitles};
    }

    // Resolve persisted season slots against available merged episodes. Explicit
    // episode links bypass this function; a finished final episode stays selected.
    function resumeTarget(entries, progress) {
        const available = Array.isArray(entries) ? entries.filter(item =>
            Number.isSafeInteger(item.season) && item.season > 0 &&
            Number.isSafeInteger(item.number) && item.number > 0 &&
            Array.isArray(item.slots)) : [];
        if (!available.length) return null;
        const first = available[0];
        if (!progress) return first;
        const season = Number(progress.season), slot = Number(progress.index);
        const explicit = Number(progress.episodeNumber);
        const matched = available.findIndex(item => item.season === season &&
            (Number.isSafeInteger(explicit) && explicit > 0
                ? item.number === explicit : Number.isInteger(slot) && item.slots.includes(slot)));
        if (matched < 0) return available.find(item=>item.season===season) || first;
        const time = Number(progress.time), duration = Number(progress.duration);
        const finished = Number.isFinite(time) && Number.isFinite(duration) &&
            duration > 0 && time >= duration * .95;
        return finished ? available[matched+1] || available[matched] : available[matched];
    }

    function createWriter(write, onError = () => {}) {
        const entries = new Map();
        return {
            enqueue(key, value) {
                let entry = entries.get(key);
                if (entry) { entry.next = value; return entry.promise; }
                entry = { next: value };
                entries.set(key, entry);
                entry.promise = Promise.resolve().then(async () => {
                    while (entry.next) {
                        const next = entry.next;
                        entry.next = null;
                        try { await write(next); }
                        catch (error) { onError(error, next); }
                    }
                }).finally(() => entries.delete(key));
                return entry.promise;
            },
            flush() { return Promise.all([...entries.values()].map(entry => entry.promise)); }
        };
    }
    const api = {source, finite, episodeSeason, episodeNumber, seasonEpisodes, episodePresentation, episodeInventory, episodeCardLabel, posterEpisodeLabel, titleReleaseYear, titleTypeLabel, catalogListingWatchable, catalogListingRating, catalogFirstScreen, announcedRelease, isQuarantinedCvhAnime, playableQuarantinedTitleEpisodes, verifiedAdFree, selectPlaybackSource, fallbackPlaybackSource, watchEpisodeSources, playbackAudioLanguage, playbackTrack, playbackVoiceLabel, playbackVoiceIdentity, playbackGroups, playbackVoiceChoices, playbackGroupSource, nextEpisodeTranslation, resumeTarget, createWriter};
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.KomiPlayerCore = api;
})(globalThis);
