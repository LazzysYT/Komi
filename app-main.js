        const SUPABASE_URL = 'https://xebglnnpoutmdcgukbxf.supabase.co';
        const SUPABASE_ANON_KEY = 'sb_publishable_SzKz649coUbxHWXjQfdSXQ_GGzzbHrs'; 
        let _supabase = null;
        try {
            if (window.supabase) {
                _supabase = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
                    auth: {
                        // Keep the default storage key so existing sessions are not discarded.
                        persistSession: true,
                        autoRefreshToken: true,
                        detectSessionInUrl: true
                    }
                });
            }
        } catch(e) {}
        window.KomiStreams?.observeCards(_supabase);

        let komiPremiumClientBound = false;
        function komiBindPremiumClient() {
            if (komiPremiumClientBound || typeof _supabase?.auth?.onAuthStateChange !== 'function' ||
                typeof _supabase?.from !== 'function') return;
            komiPremiumClientBound = true;
            window.KomiPremium?.setClient(_supabase);
            window.KomiPremiumMedia?.setClient(_supabase);
        }
        const komiDirectHomeEntry = location.pathname==='/' && !location.search &&
            (!location.hash || location.hash.toLowerCase()==='#home');
        const komiDeferPremiumEntry = komiDirectHomeEntry || ['/catalog','/shop'].includes(location.pathname) ||
            ['#catalog','#shop'].includes(location.hash.toLowerCase());
        if (!komiDeferPremiumEntry) komiBindPremiumClient();
        window.KomiProfileExtras?.configure({client:_supabase,getViewer:()=>currentUser?.authUserId,onWallet:async(uid)=>{if(currentUser?.authUserId!==uid)return;try{await window.komiShopReloadStore?.();}catch{}}});
        const availableGenresList = ['Экшен', 'Романтика', 'Фэнтези', 'Киберпанк', 'Комедия', 'Приключения', 'Драма', 'Мистика', 'Меха', 'Спорт', 'Детектив', 'Повседневность', 'Исекай', 'Ужасы', 'Психологическое'];
        let audioCtx = null; // Create only after a user gesture; audio support is optional.
        
        function playSound() {
            try {
                if (!audioCtx) {
                    const AudioCtor = window.AudioContext || window.webkitAudioContext;
                    if (!AudioCtor) return;
                    audioCtx = new AudioCtor();
                }
                if (audioCtx.state === 'suspended') {
                    const resumed = audioCtx.resume();
                    if (resumed && typeof resumed.catch === 'function') resumed.catch(() => {});
                }
                const osc = audioCtx.createOscillator();
                const gain = audioCtx.createGain();
                osc.type = 'triangle';
                osc.frequency.setValueAtTime(680, audioCtx.currentTime);
                osc.frequency.exponentialRampToValueAtTime(340, audioCtx.currentTime + 0.05);
                gain.gain.setValueAtTime(0.04, audioCtx.currentTime);
                gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.05);
                osc.connect(gain);
                gain.connect(audioCtx.destination);
                osc.start();
                osc.stop(audioCtx.currentTime + 0.05);
            } catch(e) {}
        }

        let defaultAnime = [
            {
                id: 'anime_1',
                title: 'Форма Голоса',
                poster: 'https://cdn.myanimelist.net/images/anime/1122/96435.jpg',
                shikiRating: '9.0',
                screenshots: [
                    'https://cdn.myanimelist.net/images/anime/1122/96435l.jpg',
                    'https://cdn.myanimelist.net/images/anime/1567/104953.jpg',
                    'https://cdn.myanimelist.net/images/anime/1255/104954.jpg',
                    'https://cdn.myanimelist.net/images/anime/1865/104955.jpg'
                ],
                trailer: 'https://www.youtube.com/embed/9272MmqsjgY',
                genres: ['Романтика', 'Драма'],
                year: '2016',
                type: 'Фильм',
                desc: 'Молодой человек Сёя Исида раскаявается в том, что в школе издевался над глухой одноклассницей Сёко.',
                episodes: [],
                ratings: {}
            },
            {
                id: 'anime_2',
                title: 'Аой Асито',
                poster: 'https://cdn.myanimelist.net/images/anime/1480/121730.jpg',
                shikiRating: '8.2',
                screenshots: [
                    'https://cdn.myanimelist.net/images/anime/1480/121730l.jpg',
                    'https://cdn.myanimelist.net/images/anime/1204/121731.jpg',
                    'https://cdn.myanimelist.net/images/anime/1377/121732.jpg',
                    'https://cdn.myanimelist.net/images/anime/1480/121730.jpg'
                ],
                trailer: 'https://www.youtube.com/embed/JtqIas3bYhg',
                genres: ['Спорт', 'Комедия'],
                year: '2022',
                type: 'Сериал',
                desc: 'История одаренного футбольного юноши, стремящегося к вершинам профессионального спорта.',
                episodes: [],
                ratings: {}
            },
            {
                id: 'anime_3',
                title: 'Счастливая Звезда',
                poster: 'https://s.anixmirai.com/posters/z9skcF06hnw5RGUGYeBwHKpA7JDJos.jpg',
                shikiRating: '7.8',
                screenshots: [
                    'https://cdn.myanimelist.net/images/anime/13/35715l.jpg',
                    'https://cdn.myanimelist.net/images/anime/12/35717l.jpg',
                    'https://cdn.myanimelist.net/images/anime/11/35719l.jpg',
                    'https://cdn.myanimelist.net/images/anime/13/35715.jpg'
                ],
                trailer: 'https://www.youtube.com/embed/9272MmqsjgY',
                genres: ['Комедия'],
                year: '2007',
                type: 'Сериал',
                desc: 'Повседневная жизнь японских школьниц, их увлечения аниме, видеоиграми и учебой.',
                episodes: [],
                ratings: {}
            }
        ];

        let animeList = defaultAnime;
        function safeParse(raw, fallback) { try { const v=JSON.parse(raw); return v == null ? fallback : v; } catch { return fallback; } }
        let userAnimeStatuses = {};
        let userCustomFolders = {};
        let profileWalls = safeParse(localStorage.getItem('komi_profile_walls'), {}); 
        let currentUser = null;
        // Remember only the publicly displayed avatar URL, keyed to the verified
        // Supabase user ID. Never show a previous account's cached picture.
        let komiSessionResolved = false;
        const komiSidebarAvatarCachePrefix = 'komi.sidebar.avatar.v1:';
        function komiSafeAvatarUrl(raw) {
            try {
                if (typeof raw !== 'string' || raw.length > 2048) return '';
                const url = new URL(raw);
                return url.protocol === 'https:' && !url.username && !url.password ? url.href : '';
            } catch { return ''; }
        }
        function komiVersionUploadedAvatar(raw, uploadedAt = Date.now()) {
            const safe = komiSafeAvatarUrl(raw);
            if (!safe) throw new Error('Хранилище не вернуло корректный URL аватара.');
            const url = new URL(safe);
            url.searchParams.set('t', String(uploadedAt));
            return url.href;
        }
        function komiReadCachedAvatar(userId) {
            if (!/^[a-f0-9-]{36}$/i.test(String(userId || ''))) return '';
            try { return komiSafeAvatarUrl(localStorage.getItem(komiSidebarAvatarCachePrefix + userId)); }
            catch { return ''; }
        }
        function komiCacheVerifiedAvatar(userId, raw) {
            if (!/^[a-f0-9-]{36}$/i.test(String(userId || ''))) return;
            const url = komiSafeAvatarUrl(raw);
            try {
                if (url) localStorage.setItem(komiSidebarAvatarCachePrefix + userId, url);
                else localStorage.removeItem(komiSidebarAvatarCachePrefix + userId);
            } catch {}
        }
        let userProfiles = { 
            'Admin': { avatar: 'https://api.dicebear.com/7.x/bottts/svg?seed=Admin', status: 'Администратор ★', regDate: '05 ноября 2026 года' }
        };
        let userFavorites = {};
        let userWatchHistory = {};
        let komiEpisodeProgress = {};
        // Owner-scoped resume UI state. Public catalog previews intentionally
        // omit private watch history; account cache is read after verified auth.
        let komiResumeReadyUid = null;
        let komiResumeLoadError = null;
        let komiResumePreview = [];
        function komiStoreReadyResume() {
            const uid = currentUser?.authUserId;
            if (!uid || !komiHomeCatalogReady || komiResumeReadyUid !== uid) return;
            const entries = window.KomiHomeDiscovery?.recentProgress({
                currentUser, progress:komiEpisodeProgress, resumeReady:true
            }, animeList) || [];
            window.KomiResumeCache?.write(uid, entries);
            komiResumePreview = entries;
        }
        let searchHistory = safeParse(localStorage.getItem('komi_search_history'), ['Экшен', 'Романтика']);
        let siteStats = safeParse(localStorage.getItem('komi_stats'), { visits: 1420, views: 8900 });

        function komiRouteView() {
            const path = location.pathname;
            const hash = location.hash.toLowerCase();
            if (path === '/packs' || ((path === '/' || path === '/index.html') && hash === '#packs')) return 'collection';
            for (const view of ['catalog','mine','shop','partners','profile','collection','schedule']) {
                if (path === '/' + view || ((path === '/' || path === '/index.html') && hash === '#' + view)) return view;
            }
            if (hash === '#premium' && path === '/') return 'premium';
            return 'home';
        }
        function komiIsCatalogRoute() { return komiRouteView() === 'catalog'; }
        let currentView = komiRouteView();
        const komiSharedProfileQuery = new URLSearchParams(location.search).get('profile');
        let profileTargetUser = currentView === 'profile' && /^[A-Za-z0-9_.-]{1,80}$/.test(komiSharedProfileQuery || '') ? komiSharedProfileQuery : null;
        // An unsigned visitor sees an inert sign-in prompt, never account data.
        let profileActiveTab = 'Просмотрено';
        const komiLibraryTabs = ['Смотрю', 'В планах', 'Просмотрено', 'Брошено', 'Любимое', 'Отложено'];
        let komiLibraryTab = komiLibraryTabs[0];
        let komiLibraryQuery = '', komiLibraryQueryOwner = null;
        function komiFilterLibrary() {
            const section = document.getElementById('komiLibraryLists');
            if (!section) return;
            const query = komiNormalizeCatalogSearch(komiLibraryQuery);
            const cards = [...section.querySelectorAll('[data-library-search]')];
            let visible = 0;
            for (const card of cards) {
                card.hidden = Boolean(query && !card.dataset.librarySearch.includes(query));
                if (!card.hidden) visible++;
            }
            const empty = section.querySelector('[data-library-empty-search]');
            if (empty) empty.hidden = !cards.length || visible > 0;
        }
        document.addEventListener('input', event => {
            if (event.target.id !== 'komiLibrarySearch') return;
            komiLibraryQuery = event.target.value.slice(0,120);
            komiFilterLibrary();
        });

        function komiLibraryEpisodeProgressData(anime, status) {
            const {mainCount, extraCount} = KomiPlayerCore.episodeInventory(anime,anime.id);
            const total = mainCount + extraCount;
            if (!total || !currentUser?.authUserId) return null;
            const key = 'komi_library_episode_count_v1:' + currentUser.authUserId + ':' + anime.id;
            const cached = window.KomiPlayerUX?.readWatched(currentUser.authUserId,String(anime.id))?.length || 0;
            const automatic = status === 'Просмотрено' ? total : cached;
            let saved = null;
            try { saved = localStorage.getItem(key); } catch {}
            const count = Math.max(0,Math.min(total,saved !== null && /^\d+$/.test(saved) ? Number(saved) : automatic));
            return {key,count,total};
        }
        function komiLibraryEpisodeProgress(info) {
            if (!info) return '';
            const {key,count,total} = info;
            return '<div class="komi-library-progress" data-library-progress="' + escapeFriendHtml(key) + '">' +
                '<div><output>Серия ' + count + ' из ' + total + '</output><progress aria-label="Просмотрено серий" value="' + count + '" max="' + total + '"></progress><small class="komi-library-local">Ручной счётчик на этом устройстве</small></div>' +
                '<button type="button" data-library-step="-1" aria-label="Уменьшить число просмотренных серий"' + (count === 0 ? ' disabled' : '') + '>−</button>' +
                '<button type="button" data-library-step="1" aria-label="Увеличить число просмотренных серий"' + (count === total ? ' disabled' : '') + '>+1 серия</button></div>';
        }

        document.addEventListener('click',event => {
            const tab = event.target.closest?.('#komiLibraryLists [data-library-tab]');
            if (tab && komiLibraryTabs.includes(tab.dataset.libraryTab)) {
                komiLibraryTab = tab.dataset.libraryTab;
                render();
                document.querySelector('#komiLibraryLists [aria-pressed="true"]')?.focus({preventScroll:true});
                return;
            }
            const step = event.target.closest?.('[data-library-step]');
            if (!step || !currentUser?.authUserId) return;
            const row = step.closest('[data-library-progress]');
            const progress = row?.querySelector('progress');
            const key = row?.dataset.libraryProgress;
            if (!progress || !key?.startsWith('komi_library_episode_count_v1:' + currentUser.authUserId + ':')) return;
            const delta = Number(step.dataset.libraryStep);
            if (delta !== -1 && delta !== 1) return;
            const count = Math.max(0,Math.min(progress.max,progress.value + delta));
            try { localStorage.setItem(key,String(count)); }
            catch { komiStatusFeedback('Не удалось сохранить прогресс на этом устройстве.'); return; }
            progress.value = count;
            row.querySelector('output').value = 'Серия ' + count + ' из ' + progress.max;
            row.closest('.komi-catalog-card')?.querySelector('.komi-library-cover-progress')?.style.setProperty('--komi-library-percent',(count / progress.max * 100)+'%');
            const decrease = row.querySelector('[data-library-step="-1"]');
            const increase = row.querySelector('[data-library-step="1"]');
            decrease.disabled = count === 0;
            increase.disabled = count === progress.max;
            if (step.disabled) (step === decrease ? increase : decrease).focus({preventScroll:true});
        });
        let profilePageSection = 'overview';
        let profileCollectionSearchQuery = '';
        let catalogFilterGenre = 'Все';
        let catalogFilterYear = 'Все';
        let catalogFilterType = 'Все';
        let catalogDubLanguage = '';
        let catalogSort = 'popular';
        let catalogSearchQuery = '';
        let catalogViewMode = 'cards';
        let komiCatalogQueryEditing = false;
        document.addEventListener('focusout', event => {
            if (event.target.id === 'komiCatalogSearchInput') komiCatalogQueryEditing = false;
        });
        let currentSlideIndex = 0;
        let slideInterval = null;
        let komiWatchSourceIntent = null;
        let komiActiveWatchTitle = null;
        let globalAllOnlineUsersList = [];
        const myUniqueKey = 'user_' + Math.random().toString(36).substring(2, 9);
        

        function saveData() {
            localStorage.setItem('komi_search_history', JSON.stringify(searchHistory));
            localStorage.setItem('komi_stats', JSON.stringify(siteStats));
            localStorage.setItem('komi_profile_walls', JSON.stringify(profileWalls));
        }


let catalogRefreshSince = new Date().toISOString();
let catalogRefreshInProgress = false;
let catalogInitialLoadComplete = false;
let catalogInitialLoadFailed = false;
let komiCatalogSearchReady = false;
// A page of 48 IDs is not a representative home catalog. Never paint its
// temporary hero: keep SEO first paint or the last complete public preview.
let komiHomeCatalogReady = false;
let komiCatalogDubsLive = false;
// Versioned public catalog; cache only derived lists, never private account state.
let komiCatalogRevision = 0;
let komiHomePreviewCatalog = null;
let komiHomeHasSavedPreview = false;
let komiLastHomeMarkup = null;
// Scroll state is sampled from scroll notifications, not on every homepage
// refresh: reading scrollY during render can force a synchronous layout.
let komiHomeScrollY = 0;
const updateKomiHomeScroll = () => { komiHomeScrollY = window.scrollY; };
window.addEventListener('scroll', updateKomiHomeScroll, {passive:true});
window.addEventListener('pageshow', event => { if (event.persisted) updateKomiHomeScroll(); });
let komiStartupHomeCommitted = false;
const komiHeroReadyImages = new Set();
const komiHeroPendingImages = new Set();
// Keep the complete static/cached homepage visible until its next hero image
// can render. A bounded timeout prevents a stalled poster endpoint hanging UI.
function komiHomeHeroMayPaint(markup, container) {
    if (komiStartupHomeCommitted) return true;
    const match = markup.match(/<img class="komi-hub-hero-art" src="([^"]+)"/);
    if (!match) return true;
    const src = match[1].replace(/&amp;/g, '&');
    const firstImage = window.KomiHeroDaily?.firstImage;
    if (firstImage?.ready && firstImage.src === src) return true;
    if (komiHeroReadyImages.has(src)) return true;
    if (!komiHeroPendingImages.has(src)) {
        komiHeroPendingImages.add(src);
        const image = new Image();
        image.decoding = 'async';
        image.referrerPolicy = 'no-referrer';
        let complete = false;
        const finish = () => {
            if (complete) return;
            complete = true;
            clearTimeout(deadline);
            komiHeroPendingImages.delete(src);
            komiHeroReadyImages.add(src);
            if (currentView === 'home') render();
        };
        const deadline = setTimeout(finish, window.KomiHeroDaily ? 3200 : 1400);
        image.onload = () => {
            // Decode in the browser cache before replacing the SEO first paint.
            Promise.resolve(typeof image.decode === 'function' ? image.decode() : null)
                .catch(() => {}).then(finish);
        };
        image.onerror = finish;
        image.src = src;
    }
    return false;
}
// Preserve the original SSR homepage if someone navigates away and back
// while the full catalog is still loading.
const komiSeoFirstPaintMarkup = (() => {
    if (!/^\/(?:index\.html)?$/.test(location.pathname)) return '';
    const main = document.getElementById('mainContainer');
    // An already-adopted storefront is live DOM, not the SEO fallback.
    // Avoid serializing it at startup only to discard the result later.
    return main?.querySelector('.komi-seo-card') ? main.innerHTML : '';
})();
let komiSeoDeepLinkOpened = false;
let komiSeoLookupId = '';
let komiSeoTitleLookup = null;
let komiDirectWatchTitle = null;
let komiWatchEntryReady = document.readyState === 'complete';
if (!komiWatchEntryReady) document.addEventListener('DOMContentLoaded', () => {
    komiWatchEntryReady = true;
    komiMaybeOpenSeoAnime();
}, {once:true});
function komiPositiveRouteNumber(value) {
    return /^[1-9][0-9]{0,5}$/.test(String(value || '')) ? Number(value) : null;
}
function komiMaybeOpenSeoAnime() {
    if (komiSeoDeepLinkOpened) return;
    // Support existing shared /?anime= links while normalizing to a single permalink.
    const params = new URLSearchParams(location.search);
    const legacyId = params.get('anime');
    const watchEntryId = document.querySelector('meta[name="komi-watch-entry-id"]')?.content;
    const directId = location.pathname === '/anime/' + watchEntryId && params.get('autoplay') === '1' ? watchEntryId : null;
    const season = komiPositiveRouteNumber(params.get('season'));
    const episode = komiPositiveRouteNumber(params.get('episode'));
    let pendingId = '';
    try { pendingId = sessionStorage.getItem('komi_watch_deeplink_v1') || ''; } catch {}
    const requested = directId || legacyId || pendingId;
    if (!requested || !/^[1-9][0-9]{0,11}$/.test(requested)) return;
    if (directId && !animeList.some(anime => String(anime.id) === directId)) {
        const seed = document.getElementById('komiWatchEntryData');
        if (seed) {
            try {
                const entry = JSON.parse(seed.textContent);
                if (entry.id === directId && entry.data && typeof entry.data === 'object' && !Array.isArray(entry.data)) {
                    const episodes = Array.isArray(entry.data.episodes) ? entry.data.episodes : [];
                    komiDirectWatchTitle = {...entry.data,id:directId,shikimoriId:Number(directId),episodes,episodeCount:episodes.length,
                        komiCardUpdatedAt:entry.updatedAt,komiDetailsLoadedAt:entry.updatedAt,komiDetailsLoaded:true};
                    animeList.push(komiDirectWatchTitle);
                }
            } catch { /* The ordinary title lookup also handles a missing seed. */ }
            seed.remove();
        }
    }
    if (!animeList.some(anime => String(anime.id) === requested)) {
        // A direct link must not wait for pagination through the whole catalogue.
        if (_supabase && komiSeoLookupId !== requested) {
            komiSeoLookupId = requested;
            const candidate = {id:requested,shikimoriId:Number(requested),komiCardUpdatedAt:null};
            komiSeoTitleLookup = ensureKomiAnimeDetails(candidate).then(() => {
                const stillRequested = directId ? location.pathname==='/anime/'+directId &&
                    new URLSearchParams(location.search).get('autoplay')==='1' :
                    new URLSearchParams(location.search).get('anime') === requested;
                if (komiSeoDeepLinkOpened || !stillRequested) return;
                const existing = animeList.find(anime => String(anime.id) === requested);
                if (!existing) animeList.push(candidate);
                komiMaybeOpenSeoAnime();
            }).catch(() => {}); // The normal catalogue path can still recover.
        }
        return;
    }
    // A cached title can arrive before the deferred player and details scripts.
    if (!komiWatchEntryReady) return;
    if (params.get('list') === '1') {
        komiSeoDeepLinkOpened = true;
        void openKomiTitleList(requested);
        return;
    }
    komiSeoDeepLinkOpened = true;
    try { sessionStorage.removeItem('komi_watch_deeplink_v1'); } catch {}
    // SEO detail, incoming legacy links and the active player share this URL.
    const query = new URLSearchParams();
    if (episode) {
        if (season) query.set('season',String(season));
        query.set('episode',String(episode));
    }
    // The URL must continue to request the seeded player on reload, not the SEO page.
    if (directId) query.set('autoplay','1');
    history.replaceState(null, '', '/anime/' + requested + (query.size ? '?' + query.toString() : '') + '#player');
    if (episode) void openWatchModal(requested, season, 0, null, episode);
    else void (async () => {
        const accountReady = window.komiWaitForPlaybackAccount?.();
        if (accountReady) await accountReady;
        await komiSessionRestoreQueue.catch(()=>{});
        if (location.pathname !== '/anime/' + requested || location.hash !== '#player') return;
        if (currentUser?.authUserId) await resumeKomiAnime(requested);
        else await openWatchModal(requested);
    })().catch(error=>komiStatusFeedback('Не удалось открыть просмотр. '+error.message));
}

let komiCatalogLoadPending = null;
let komiStartCatalogAfterShop = null;
let komiStartCatalogFromGuestProfile = null;
let komiStartCatalogFromHomeFeed = null;
let komiHomeFeed = null;
let komiHomeFeedMode = false;
async function loadKomiHomeFeed(signal) {
    const response = await fetch('/api/home-feed?year='+new Date().getFullYear(),{signal,credentials:'same-origin'});
    if (!response.ok) throw new Error('Home feed unavailable');
    const data = await response.json();
    if (data?.version!==1 || !Number.isFinite(data.issuedAt) ||
        !Array.isArray(data.rows) || data.rows.length<5 || data.rows.length>158 ||
        !Array.isArray(data.railIds) || !data.railIds.length || data.railIds.length>28 ||
        !Array.isArray(data.calendarIds) || data.calendarIds.length>125) throw new Error('Invalid home feed');
    const rows=data.rows.map(a=>window.KomiHomeSnapshot?.safeCard(a)).filter(Boolean);
    const ids=new Set(rows.map(a=>a.id));
    if (ids.size!==data.rows.length || [...data.railIds,...data.calendarIds].some(id=>!ids.has(id)))
        throw new Error('Incomplete home feed');
    const days=new Set(data.calendarIds);
    return {rows,calendar:rows.filter(a=>days.has(a.id))};
}
function loadDataFromCloud() {
    if (komiCatalogLoadPending) return komiCatalogLoadPending;
    const retrying = catalogInitialLoadFailed && !komiCatalogSearchReady;
    komiCatalogLoadPending = komiLoadCatalogPages().finally(() => { komiCatalogLoadPending = null; });
    if (retrying) {
        render();
        komiRefreshOpenTitleSearch();
    }
    return komiCatalogLoadPending;
}
// Keep catalog normalization cooperative on low-powered devices. The public
// home preview remains interactive while complete catalog data arrives.
function komiCatalogYield() {
    if (typeof window.scheduler?.yield === 'function') return window.scheduler.yield();
    return new Promise(resolve => setTimeout(resolve, 0));
}
function komiNormalizeCatalogCard(row) {
    const anime = row?.data;
    if (!anime || typeof anime !== 'object' || Array.isArray(anime)) return null;
    return {
        ...anime,
        id: String(row.shikimori_id),
        shikimoriId: Number(row.shikimori_id),
        title: anime.title || anime.originalTitle || 'Без названия',
        poster: anime.poster || '',
        shikiRating: anime.shikiRating || 0,
        genres: Array.isArray(anime.genres) ? anime.genres : [],
        episodeCount: Math.max(0, Number(anime.episodeCount) || 0),
        totalEpisodes: anime.totalEpisodes ?? (Array.isArray(anime.episodes) ? undefined : anime.episodes),
        komiCardUpdatedAt: row.updated_at,
        episodes: []
    };
}
async function komiNormalizeCatalogRows(rows, catalog) {
    let batch = 0;
    for (const row of rows) {
        if (++batch % 96 === 0) await komiCatalogYield();
        const card = komiNormalizeCatalogCard(row);
        if (card) catalog.push(card);
    }
}
let komiCatalogFirstCards = null;
let komiStartCatalogFromSeed = null;
let komiCatalogMorePending = false;
let komiCatalogFirstRequest = false;
async function komiLoadCatalogFirstScreen() {
    if (!_supabase || komiHomeCatalogReady || komiCatalogFirstRequest || komiCatalogFirstCards) return;
    komiCatalogFirstRequest = true;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4000);
    try {
        const {limit, order} = KomiPlayerCore.catalogFirstScreen;
        let request = _supabase.from('komi_catalog_first_screen').select('shikimori_id,data');
        for (const term of order.split(',')) {
            const [column, direction] = term.split('.');
            request = request.order(column, {ascending: direction === 'asc'});
        }
        const {data, error} = await request.limit(limit).abortSignal(controller.signal);
        if (error || !Array.isArray(data) || !data.length || komiHomeCatalogReady) return;
        const cards = [];
        await komiNormalizeCatalogRows(data, cards);
        if (komiHomeCatalogReady || !cards.length) return;
        komiCatalogFirstCards = cards;
        if (currentView === 'catalog' && komiCatalogIsDefaultBrowse()) render();
    } catch {
        // The complete catalog loader remains authoritative and can finish
        // even if this optional request is unavailable or times out.
    } finally {
        clearTimeout(timer);
        komiCatalogFirstRequest = false;
    }
}
async function komiFetchCatalogPage(lastId, pageSize) {
    const controller = new AbortController();
    let requestTimer;
    try {
        const request = _supabase
            .from('komi_catalog_cards').select('shikimori_id,data,updated_at')
            .gt('shikimori_id', lastId)
            .order('shikimori_id', { ascending: true })
            .limit(pageSize).abortSignal(controller.signal);
        return await Promise.race([
            request,
            new Promise((_, reject) => {
                requestTimer = setTimeout(() => {
                    reject(new Error('Превышено время ожидания каталога'));
                    controller.abort();
                }, 12000);
            })
        ]);
    } finally {
        clearTimeout(requestTimer);
    }
}
async function komiLoadCatalogPages() {
    catalogInitialLoadFailed = false;
    // Public-only IndexedDB snapshot may paint the complete catalog immediately
    // while current Supabase data is fetched and verified in the background.
    if (window.KomiPublicCatalogCache) {
        void window.KomiPublicCatalogCache.read().then(cached => {
            if (!cached?.length || komiHomeCatalogReady) return;
            animeList = cached;
            ++komiCatalogRevision;
            catalogInitialLoadComplete = true;
            komiCatalogSearchReady = true;
            komiHomeCatalogReady = true;
            komiHomePreviewCatalog = null;
            komiStoreReadyResume();
            komiMaybeOpenSeoAnime();
            render();
            komiRefreshOpenTitleSearch();
        }).catch(() => {});
    }
    try {
        if (!_supabase) throw new Error('Supabase не подключён');

        const catalog = [];
        let lastId = 0;
        let retries = 0;
        while (true) {
            const pageSize = catalog.length ? 1000 : 48;
            let result;
            try {
                result = await komiFetchCatalogPage(lastId, pageSize);
            } catch (error) {
                // A timeout or transport error has no HTTP status.
                result = {error, status: 0};
            }
            if (result.error) {
                const status = Number(result.status || 0);
                const transient = status === 0 || status === 408 || status === 429 || status >= 500;
                if (!transient || retries >= 3) throw result.error;
                // Share the old 2/4/8s retry budget across the entire scan.
                // Keep the accepted rows and fetch the same cursor again.
                await new Promise(resolve => setTimeout(resolve, 2000 * 2 ** retries++));
                continue;
            }
            const rows = result.data;
            if (!Array.isArray(rows)) throw new Error('Некорректный ответ каталога');
            if (rows.length === 0) break;
            const nextId = Number(rows[rows.length - 1].shikimori_id);
            if (!Number.isSafeInteger(nextId) || nextId <= lastId)
                throw new Error('Некорректная пагинация каталога');
            await komiNormalizeCatalogRows(rows, catalog);
            lastId = nextId;
            // Allow catalog/search to use the first batch, but never rebuild the
            // home carousel from 48 low-ID records: the final selection differs.
            if (catalog.length) {
                // Never replace a complete cached view with the first 48 records.
                if (!komiHomeCatalogReady &&
                    (!komiHomePreviewCatalog || currentView !== 'home'))
                    animeList = catalog.slice();
                if (typeof komiMaybeOpenSeoAnime === 'function') komiMaybeOpenSeoAnime();
                if (!catalogInitialLoadComplete) {
                    catalogInitialLoadComplete = true;
                    if (currentView !== 'home') render();
                    komiRefreshOpenTitleSearch();
                }
            }
            // PostgREST may cap rows below our request; continue by last ID until empty.
            await komiCatalogYield();
        }
        // Keep already loaded title details only if the public card version still matches.
        const existing = new Map(animeList.filter(item => item.komiDetailsLoaded && item.komiCardUpdatedAt && item.komiDetailsLoadedAt === item.komiCardUpdatedAt).map(item => [String(item.id), item]));
        animeList = catalog.map(item => {
            const old = existing.get(String(item.id));
            return old && old.komiDetailsLoadedAt === item.komiCardUpdatedAt
                ? {...old,komiVerifiedDubMask:item.komiVerifiedDubMask} : item;
        });
        ++komiCatalogRevision;
        catalogInitialLoadComplete = true;
        komiCatalogSearchReady = true;
        komiHomeCatalogReady = true;
        komiCatalogDubsLive = true;
        komiCatalogFirstCards = null;
        komiHomePreviewCatalog = null;
        // First render must not wait for selection, serialization or storage.
        const cacheRevision = komiCatalogRevision;
        // Both the complete cache and the small storefront sample use the
        // same public records. Rank the sample in the cache worker as well.
        const saveSnapshot = items => {
            if (cacheRevision !== komiCatalogRevision) return;
            if (Array.isArray(items)) window.KomiHomeSnapshot?.persist(items);
            else {
                const fallback = () => {
                    if (cacheRevision === komiCatalogRevision)
                        window.KomiHomeSnapshot?.write(catalog, komiAnimeYear, komiCatalogType);
                };
                if (typeof window.requestIdleCallback === 'function') window.requestIdleCallback(fallback,{timeout:8000});
                else setTimeout(fallback,1500);
            }
        };
        void komiCatalogYield().then(() => window.KomiPublicCatalogCache?.write
            ? window.KomiPublicCatalogCache.write(catalog,saveSnapshot) : saveSnapshot()).catch(()=>{});
        komiStoreReadyResume();
        console.log(`Komi Anime Hub: загружено ${animeList.length} аниме из anime_catalog`);
    } catch (err) {
        console.error('Ошибка загрузки каталога:', err);
        catalogInitialLoadFailed = true;
        // Preserve displayed records. A manual retry can start a fresh scan.
        if (!komiHomePreviewCatalog && catalogInitialLoadComplete)
            komiHomeCatalogReady = true;
    }
    render();
    komiRefreshOpenTitleSearch();
    updateNotificationsUI();
}

        async function saveAnimeToCloud() {
            // Retired: never overwrite the preserved 16 MB legacy catalog.
            throw new Error('Редактирование каталога доступно только через защищённую форму и anime_catalog.');
        }

        const komiPresenceSession = crypto.randomUUID();
        let presenceRequestInFlight = false;
        let presenceRequestEpoch = 0;
        function showOnlinePresence(count) {
            const label = document.getElementById('onlineCountText');
            if (!label) return;
            const counter = label.closest('.online-counter');
            const drawerCount = document.getElementById('komiFriendsOnline');
            const valid = Number.isSafeInteger(count) && count >= 1;
            const text = valid ? 'Аккаунтов онлайн: ' + count : '';
            label.textContent = text;
            const number = document.getElementById('onlineCountValue');
            if (number) number.textContent = valid ? count.toLocaleString('ru-RU') : '';
            if (counter) counter.title = text;
            if (counter) counter.hidden = !valid;
            if (drawerCount) {
                drawerCount.textContent = text;
                drawerCount.hidden = !valid;
            }
        }
        async function updateOnlinePresence() {
            if (!_supabase || !navigator.onLine) {
                showOnlinePresence(null);
                return;
            }
            if (document.hidden || presenceRequestInFlight) return;
            presenceRequestInFlight = true;
            const epoch = ++presenceRequestEpoch;
            const requestController = new AbortController();
            const requestTimeout = setTimeout(() => {
                requestController.abort();
                if (epoch === presenceRequestEpoch) {
                    presenceRequestInFlight = false;
                    showOnlinePresence(null);
                }
            }, 4000);
            try {
                const {data: count,error} = await _supabase.rpc('komi_site_presence', {
                    p_session:komiPresenceSession
                }).abortSignal(requestController.signal);
                if (error) throw error;
                if (requestController.signal.aborted || epoch !== presenceRequestEpoch) return;
                const online = Number(count);
                if (!Number.isSafeInteger(online) || online < 0) throw Error('Неверное число онлайн');
                globalAllOnlineUsersList = [];
                showOnlinePresence(online);
            } catch(error) {
                if (epoch === presenceRequestEpoch) showOnlinePresence(null);
            } finally {
                clearTimeout(requestTimeout);
                if (epoch === presenceRequestEpoch) presenceRequestInFlight = false;
            }
        }

        setInterval(updateOnlinePresence, 8000);
        document.addEventListener('visibilitychange', updateOnlinePresence);
        window.addEventListener('online', updateOnlinePresence);
        window.addEventListener('offline', () => showOnlinePresence(null));
        updateOnlinePresence();


        // Community drawer: keep directory reads and actions scoped to the active account.
        let komiFriendsTab = 'all';
        let komiFriendsDrawerOpener = null;
        const komiFriendRequestsInFlight = new Set();
        function escapeFriendHtml(value) {
            return String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
        }
        function toggleFriendsDrawer() {
            const drawer = document.getElementById('komiFriendsDrawer');
            if (!drawer) return;
            if (drawer.classList.contains('open')) closeFriendsDrawer();
            else openFriendsDrawer();
        }
        function openFriendsDrawer() {
            const drawer = document.getElementById('komiFriendsDrawer');
            if (!drawer) return;
            komiBindPremiumClient();
            if (!drawer.classList.contains('open')) komiFriendsDrawerOpener = document.activeElement;
            drawer.removeAttribute('inert');
            drawer.removeAttribute('aria-hidden');
            drawer.classList.add('open');
            document.getElementById('komiFriendsBackdrop').classList.add('open');
            for (const trigger of document.querySelectorAll('#sideFriendsBtn, #komiTopFriends'))
                trigger.setAttribute('aria-expanded', 'true');
            renderFriendsDrawer();
            void loadKomiCommunityProfiles();
            if (currentUser?.authUserId) document.getElementById('komiFriendsSearch')?.focus();
            else drawer.querySelector('[data-komi-rank]')?.focus();
        }
        function closeFriendsDrawer() {
            const drawer = document.getElementById('komiFriendsDrawer');
            if (drawer?.contains(document.activeElement)) {
                komiFriendsDrawerOpener?.focus({preventScroll:true});
            }
            komiFriendsDrawerOpener = null;
            drawer?.classList.remove('open');
            drawer?.setAttribute('inert', '');
            drawer?.setAttribute('aria-hidden', 'true');
            document.getElementById('komiFriendsBackdrop')?.classList.remove('open');
            for (const trigger of document.querySelectorAll('#sideFriendsBtn, #komiTopFriends'))
                trigger.setAttribute('aria-expanded', 'false');
        }
        function setFriendsDrawerTab(tab) {
            komiFriendsTab = tab === 'friends' ? 'friends' : 'all';
            renderFriendsDrawer();
        }
        function openCommunityProfile(name) {
            closeFriendsDrawer();
            openProfile(name);
        }
        async function requestCommunityFriend(name) {
            const uid = currentUser?.authUserId;
            if (!uid || !komiCommunityVerifiedNames.has(name) ||
                (protectedFriendSent.owner === uid && protectedFriendSent.names.has(name))) return;
            const key = uid + ':' + name;
            if (komiFriendRequestsInFlight.has(key)) return;
            komiFriendRequestsInFlight.add(key);
            renderFriendsDrawer();
            try {
                await sendFriendRequest(name);
            } finally {
                komiFriendRequestsInFlight.delete(key);
                if (currentUser?.authUserId === uid) renderFriendsDrawer();
            }
        }
        let komiCommunityVerifiedNames = new Set();
        let komiCommunityState = { owner:null, status:'idle', request:null };
        function resetKomiCommunityProfiles(owner = null) {
            komiCommunityState.request?.controller.abort();
            komiCommunityState = { owner, status:'idle', request:null };
            komiCommunityVerifiedNames = new Set();
        }
        async function loadKomiCommunityProfiles() {
            const uid = currentUser?.authUserId || null;
            if (komiCommunityState.owner !== uid) resetKomiCommunityProfiles(uid);
            if (!uid) { renderFriendsDrawer(); return; }
            if (komiCommunityState.request) return komiCommunityState.request.promise;
            if (!_supabase || !navigator.onLine) {
                komiCommunityState.status = 'error';
                renderFriendsDrawer();
                return;
            }
            const request = { controller:new AbortController(), promise:null };
            komiCommunityState.request = request;
            komiCommunityState.status = 'loading';
            renderFriendsDrawer();
            request.promise = (async () => {
                let timeout, onAbort;
                try {
                    // A bounded read always leaves a usable retry state, even
                    // when a connection stalls or the SDK has pending retries.
                    const cancelled = new Promise((_, reject) => {
                        onAbort = () => reject(new Error('Community request cancelled'));
                        request.controller.signal.addEventListener('abort', onAbort, {once:true});
                        timeout = setTimeout(() => request.controller.abort(), 8000);
                    });
                    const { data, error } = await Promise.race([
                        _supabase.from('komi_profiles').select('user_id,username,display_name,avatar_url,bio')
                            .limit(1000).abortSignal(request.controller.signal),
                        cancelled
                    ]);
                    if (error) throw error;
                    if (request.controller.signal.aborted || komiCommunityState.request !== request ||
                        currentUser?.authUserId !== uid) return;
                    komiCommunityVerifiedNames = new Set();
                    for (const profile of data || []) {
                        if (!profile.username) continue;
                        komiCommunityVerifiedNames.add(profile.username);
                        if (!userProfiles[profile.username]) userProfiles[profile.username] = {};
                        userProfiles[profile.username].publicAvatarUserId = profile.user_id;
                        userProfiles[profile.username].avatar = komiSafeAvatarUrl(profile.avatar_url);
                        userProfiles[profile.username].displayName = profile.display_name?.trim() || profile.username;
                        userProfiles[profile.username].communityStatus = typeof profile.bio === 'string' ? profile.bio.trim() : '';
                    }
                    komiCommunityState.status = 'ready';
                } catch {
                    if (komiCommunityState.request === request && currentUser?.authUserId === uid)
                        komiCommunityState.status = 'error';
                } finally {
                    clearTimeout(timeout);
                    if (onAbort) request.controller.signal.removeEventListener('abort', onAbort);
                    if (komiCommunityState.request === request) {
                        komiCommunityState.request = null;
                        renderFriendsDrawer();
                    }
                }
            })();
            return request.promise;
        }
        function renderFriendsDrawer() {
            const list = document.getElementById('komiFriendsDrawerList');
            if (!list) return;
            // Keep keyboard users in the drawer when retry/results replace
            // the focused list control; this search field survives the render.
            if (list.contains(document.activeElement))
                document.getElementById('komiFriendsSearch')?.focus({preventScroll:true});
            const uid = currentUser?.authUserId || null;
            if (komiCommunityState.owner !== uid) resetKomiCommunityProfiles(uid);
            list.setAttribute('aria-busy', String(!!uid && komiCommunityState.status === 'loading'));
            if (!uid) {
                window.komiFriendNames = [];
                if (!list.querySelector('.stream-ranking')) {
                    list.innerHTML = window.KomiPublicLeaderboard.guest();
                }
                if (document.getElementById('komiFriendsDrawer')?.classList.contains('open'))
                    window.KomiPublicLeaderboard.mount(list.firstElementChild);
                return;
            }
            for (const [id, tab] of [['komiFriendsAllTab','all'], ['komiFriendsMyTab','friends']]) {
                const selected = komiFriendsTab === tab;
                const button = document.getElementById(id);
                button?.classList.toggle('active', selected);
                button?.setAttribute('aria-pressed', String(selected));
            }
            const query = (document.getElementById('komiFriendsSearch')?.value || '').trim().toLocaleLowerCase();
            const me = currentUser?.username;
            const friends = me ? friendsFor(me) : [];
            const pendingNames = protectedFriendSent.owner === currentUser?.authUserId
                ? protectedFriendSent.names : new Set();
            const names = komiFriendsTab === 'friends' ? friends : [...komiCommunityVerifiedNames];
            const unique = [...new Set(names)].filter(n => n && n !== me && (
                n.toLocaleLowerCase().includes(query) || (userProfiles[n]?.displayName || '').toLocaleLowerCase().includes(query)
            )).sort((a,b)=>(userProfiles[a]?.displayName || a).localeCompare(userProfiles[b]?.displayName || b,'ru'));
            window.komiFriendNames = unique;
            if (!unique.length && komiFriendsTab === 'all' && komiCommunityState.status !== 'ready') {
                const loading = komiCommunityState.status === 'loading';
                const failed = komiCommunityState.status === 'error';
                list.innerHTML = '<div class="komi-friends-empty"><strong>' +
                    (loading ? 'Загружаем участников…' : failed ? 'Не удалось загрузить участников' : 'Участники сообщества') +
                    '</strong><p>' + (loading ? 'Подождите несколько секунд.' : failed ?
                        'Проверьте соединение и попробуйте ещё раз.' : 'Откройте список, чтобы найти друзей.') + '</p>' +
                    (loading ? '' : '<button type="button" class="btn-secondary" data-komi-click="friends-retry">' +
                        (failed ? 'Попробовать снова' : 'Показать участников') + '</button>') + '</div>';
                return;
            }
            if (!unique.length) {
                list.innerHTML = '<div class="komi-friends-empty"><span></span><strong>'+(query ? 'Никого не найдено' : komiFriendsTab === 'friends' ? 'Пока нет друзей' : 'Пользователей пока нет')+'</strong><p>'+(query ? 'Попробуй другой ник.' : 'Пользователи появятся здесь после создания профиля.')+'</p></div>';
                return;
            }
            const refreshNotice = komiFriendsTab === 'all' && komiCommunityState.status === 'error'
                ? '<div class="komi-friends-empty" role="status"><p>Не удалось обновить список. Показаны ранее загруженные участники.</p><button type="button" class="btn-secondary" data-komi-click="friends-retry">Попробовать снова</button></div>' : '';
            list.innerHTML = refreshNotice+'<div class="komi-friends-count">Найдено: '+unique.length+'</div>'+unique.map((name,index)=>{
                const profile = userProfiles[name] || {};
                const safeName = escapeFriendHtml(komiVisibleUsername(name, profile, false));
                const avatar = escapeFriendHtml(profile.avatar || '/icon.svg');
                const isFriend = friends.includes(name);
                const isPending = pendingNames.has(name);
                const canRequest = Boolean(currentUser?.authUserId && komiCommunityVerifiedNames.has(name) && name !== me);
                const sending = komiFriendRequestsInFlight.has(uid + ':' + name);
                const status = profile.communityStatus;
                const relation = isFriend ? '✓ В друзьях' : isPending ? 'Заявка отправлена' :
                    sending ? 'Отправляем заявку…' : canRequest ? 'Участник Komi' : 'Старый профиль · без привязки';
                const action = isFriend || isPending || sending
                    ? '<span class="komi-friends-action komi-friends-indicator" aria-hidden="true"><span>' + (isFriend ? '✓' : '…') + '</span></span>'
                    : canRequest ? '<button type="button" class="komi-friends-action komi-friends-add" data-komi-onclick="requestCommunityFriend(window.komiFriendNames[' + index + '])" aria-label="Добавить в друзья: ' + safeName + '"><span aria-hidden="true">+</span></button>' : '';
                const profileId = profile.publicAvatarUserId || '';
                return '<div class="komi-friends-person" data-komi-drawer-user="' + escapeFriendHtml(profileId) + '"><button type="button" class="komi-friends-identity"' + (isFriend ? ' data-kpe-friend' : '') +
                    ' data-komi-onclick="openCommunityProfile(window.komiFriendNames[' + index + '])"><span class="komi-drawer-avatar"><img src="' + avatar + '" alt="" loading="lazy" data-komi-friend-avatar="' +
                    escapeFriendHtml(profile.publicAvatarUserId ? '' : name) + '" data-komi-friend-avatar-id="' + escapeFriendHtml(profile.publicAvatarUserId || '') +
                    '" data-komi-friend-avatar-placeholder><span class="komi-drawer-online" role="img" aria-label="Сейчас онлайн" hidden></span></span><span class="komi-friends-copy"><strong data-komi-premium-username="' + escapeFriendHtml(name) + '">' + safeName +
                    '</strong><small>' + relation + '</small>' + (status ? '<span class="komi-friends-status-badge">' + escapeFriendHtml(status) + '</span>' : '') +
                    '</span></button>' + action + '</div>';
            }).join('');
            window.komiFriendNames = unique;
            void window.KomiProfileExtras?.decorateFriends(list);
        }
        document.addEventListener('keydown', e => { if (e.key === 'Escape') closeFriendsDrawer(); });

        function handleFriendSearchInput(inputVal) {
            const listEl = document.getElementById('dynamicFriendSearchResults');
            if (!listEl) return;
            const query = String(inputVal || '').trim().toLocaleLowerCase();

            if (!query) {
                window.komiSidebarSearchNames = [];
                listEl.innerHTML = '';
                listEl.style.display = 'none';
                return;
            }

            const myFriends = currentUser ? friendsFor(currentUser.username) : [];
            const combinedPool = [...new Set([...Object.keys(userProfiles), ...myFriends])];
            const foundResults = combinedPool.filter(name =>
                name.toLocaleLowerCase().includes(query) && name !== currentUser?.username
            );
            window.komiSidebarSearchNames = foundResults;
            listEl.style.display = 'flex';

            if (!foundResults.length) {
                listEl.innerHTML = '<div style="font-size:10px;color:var(--text-muted);padding:4px;text-align:center;">Никого не найдено</div>';
                return;
            }

            listEl.innerHTML = foundResults.map((name,index) => {
                const profile = userProfiles[name] || {};
                const safeName = escapeFriendHtml(name);
                const safeAvatar = escapeFriendHtml(profile.avatar || '/icon.svg');
                const friend = myFriends.includes(name);
                return `
                    <div class="sidebar-friend-item" style="justify-content:space-between;margin-bottom:4px;">
                        <button type="button" class="komi-friends-identity"
                            data-komi-onclick="playSound();openProfile(window.komiSidebarSearchNames[${index}])">
                            <img src="${safeAvatar}" class="sidebar-friend-avatar" alt="" loading="lazy"
                                data-komi-friend-avatar="${escapeFriendHtml(profile.publicAvatarUserId?'':name)}" data-komi-friend-avatar-id="${escapeFriendHtml(profile.publicAvatarUserId||'')}" data-komi-friend-avatar-placeholder>
                            <span>${safeName}</span>
                        </button>
                        ${friend ? '<span style="font-size:9px;color:var(--success);">В друзьях</span>' :
                            `<button type="button" class="btn-glow" style="padding:2px 6px;font-size:9px;"
                                data-komi-onclick="playSound();sendFriendRequest(window.komiSidebarSearchNames[${index}])">+ Добавить</button>`}
                    </div>`;
            }).join('');
        }

        function renderSidebarFriendsList() {
            const friendsContainer = document.getElementById('sidebarFriendsListContainer');
            if (!friendsContainer) return;

            if (!currentUser) {
                window.komiSidebarFriendNames = [];
                friendsContainer.innerHTML = '<span style="color:var(--text-muted);font-size:11px;padding:4px;">Войдите, чтобы искать друзей</span>';
                return;
            }

            const myFriends = friendsFor(currentUser.username);
            window.komiSidebarFriendNames = myFriends.slice();
            let friendsHtml = `
                <div style="margin-bottom:8px;display:flex;flex-direction:column;gap:4px;">
                    <input type="text" id="friendSearchInputBox" class="form-control"
                        placeholder="Найти по нику..." data-komi-oninput="handleFriendSearchInput(this.value)"
                        style="font-size:10px;padding:6px 8px;">
                    <div id="dynamicFriendSearchResults"
                        style="display:none;flex-direction:column;max-height:120px;overflow-y:auto;"></div>
                </div>`;

            if (myFriends.length) {
                friendsHtml += myFriends.map((name,index) => {
                    const profile = userProfiles[name] || {};
                    const safeName = escapeFriendHtml(typeof komiVisibleUsername === 'function' ? komiVisibleUsername(name, profile, false) : (profile.displayName || name));
                    const safeAvatar = escapeFriendHtml(profile.avatar || '/icon.svg');
                    return `
                        <button type="button" class="sidebar-friend-item" data-kpe-friend
                            data-komi-onclick="playSound();openProfile(window.komiSidebarFriendNames[${index}])">
                            <img src="${safeAvatar}" class="sidebar-friend-avatar" alt="" loading="lazy"
                                data-komi-friend-avatar="${escapeFriendHtml(profile.publicAvatarUserId?'':name)}" data-komi-friend-avatar-id="${escapeFriendHtml(profile.publicAvatarUserId||'')}" data-komi-friend-avatar-placeholder>
                            <span style="flex:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${safeName}</span>
                            <span style="width:6px;height:6px;border-radius:50%;background:var(--success);"></span>
                        </button>`;
                }).join('');
            } else {
                friendsHtml += '<span style="color:var(--text-muted);font-size:11px;padding:4px;">Список друзей пуст. Введите ник выше для поиска.</span>';
            }
            friendsContainer.innerHTML = friendsHtml;
            void window.KomiProfileExtras?.decorateFriends(friendsContainer);
        }

        let accountNotifications = { owner: null, rows: [], count: 0 };
        let notificationRequest = 0;
        const markingNotifications = new Set();

        async function loadAccountNotifications() {
            const uid = currentUser?.authUserId;
            if (!uid || !_supabase) return;
            const request = ++notificationRequest;
            const { data, count, error } = await _supabase.from('komi_notifications')
                .select('id,message,created_at', { count: 'exact' })
                .eq('recipient_id', uid).is('read_at', null)
                .order('id', { ascending: false }).limit(50);
            if (currentUser?.authUserId !== uid || notificationRequest !== request) return;
            if (error) throw error;
            accountNotifications = { owner: uid, rows: data, count: count ?? data.length };
            updateNotificationsUI();
        }

        let notificationDisclosureEvents = null;

        function setNotificationsOpen(open, restoreFocus = false) {
            const dropdown = document.getElementById('notifDropdown');
            if (!dropdown) return;
            const trigger = document.getElementById('komiHeaderNotifications');
            notificationDisclosureEvents?.abort();
            notificationDisclosureEvents = null;
            dropdown.hidden = !open;
            dropdown.classList.toggle('active', open);
            trigger?.setAttribute('aria-expanded', String(open));
            if (!open) {
                if (restoreFocus && !trigger?.hidden) trigger?.focus({ preventScroll: true });
                return;
            }

            dropdown.style.removeProperty('display');
            notificationDisclosureEvents = new AbortController();
            const { signal } = notificationDisclosureEvents;
            document.addEventListener('pointerdown', event => {
                if (!dropdown.contains(event.target) &&
                    !event.target.closest?.('[data-komi-click="notifications"]')) setNotificationsOpen(false);
            }, { capture: true, signal });
            document.addEventListener('keydown', event => {
                if (event.key !== 'Escape') return;
                const ownsFocus = dropdown.contains(document.activeElement) || document.activeElement === trigger;
                if (ownsFocus) {
                    event.preventDefault();
                    event.stopPropagation();
                }
                setNotificationsOpen(false, ownsFocus);
            }, { capture: true, signal });
        }

        function toggleNotifications() {
            const dropdown = document.getElementById('notifDropdown');
            if (!dropdown) return;
            if (!currentUser?.authUserId) {
                setNotificationsOpen(false);
                openAuthModal('login');
                return;
            }
            const expanded = dropdown.hidden;
            setNotificationsOpen(expanded);
            if (!expanded) return;
            loadProtectedFriends().catch(error => console.warn('Список друзей:', error.message));
            loadAccountNotifications().catch(() => komiStatusFeedback('Не удалось загрузить уведомления. Откройте список ещё раз.'));
        }

        async function markNotificationsRead() {
            const uid = currentUser?.authUserId;
            if (!uid || !_supabase || markingNotifications.has(uid)) return;
            markingNotifications.add(uid);
            updateNotificationsUI();
            try {
                const { error } = await _supabase.from('komi_notifications')
                    .update({ read_at: new Date().toISOString() })
                    .eq('recipient_id', uid).is('read_at', null);
                if (error) throw error;
                if (currentUser?.authUserId === uid) await loadAccountNotifications();
            } catch {
                if (currentUser?.authUserId === uid) komiStatusFeedback('Не удалось обновить уведомления. Попробуйте ещё раз.');
            } finally {
                markingNotifications.delete(uid);
                updateNotificationsUI();
            }
        }

        // Informational digest only: no fabricated unread count, no server notification writes.
        // The user's own saved lists are owner-scoped; never use another person's library.
        function komiRecentEpisodeDigest(statuses, catalog, now = Date.now()) {
            const items = [], seen = new Set();
            for (const anime of catalog || []) {
                const id = String(anime?.id || '');
                if (!/^[1-9][0-9]{0,11}$/.test(id) || seen.has(id)) continue;
                if (!['Смотрю', 'В планах'].includes(statuses?.[id])) continue;
                const count = Number(anime.episodeCount);
                const updated = Date.parse(anime.lastEpisodeAddedAt || '');
                if (!Number.isInteger(count) || count < 1 || !Number.isFinite(updated) ||
                    updated > now || updated < now - 14 * 86400000) continue;
                const title = String(anime.title || '').trim().slice(0, 120);
                if (!title) continue;
                seen.add(id);
                items.push({ id, title, episodeCount: count, updated });
            }
            return items.sort((a, b) => b.updated - a.updated).slice(0, 5);
        }

        function updateNotificationsUI() {
            const uid = currentUser?.authUserId;
            const ownsNotifications = accountNotifications.owner === uid;
            const notifs = ownsNotifications ? accountNotifications.rows : [];
            const requests = protectedFriendRequests.filter(row => row.owner === uid);
            const unreadCount = (ownsNotifications ? accountNotifications.count : 0) + requests.length;
            const topBadge = document.getElementById('komiTopNotifBadge');
            if (topBadge) topBadge.hidden = !uid || !unreadCount;
            document.getElementById('komiHeaderNotifications')?.setAttribute(
                'aria-label', unreadCount ? 'Уведомления: ' + unreadCount + ' непрочитанных' : 'Уведомления'
            );
            document.getElementById('markNotificationsReadBtn').disabled = !notifs.length || markingNotifications.has(uid);

            const requestMarkup = requests.map(row =>
                '<div class="notif-item">' + escapeFriendHtml(row.name) + ' хочет добавить вас в друзья. ' +
                '<button class="btn-glow" data-komi-onclick="respondProtectedFriendRequest(' + Number(row.id) + ', true)">Принять</button> ' +
                '<button class="btn-danger" data-komi-onclick="respondProtectedFriendRequest(' + Number(row.id) + ', false)">Отклонить</button></div>'
            ).join('');
            const noticeMarkup = notifs.map(row =>
                '<div class="notif-item">' + escapeFriendHtml(row.message) +
                '<br><time datetime="' + escapeFriendHtml(row.created_at) + '">' +
                escapeFriendHtml(new Date(row.created_at).toLocaleString('ru-RU')) + '</time></div>'
            ).join('');
            // Not part of the unread bell counter: these are catalog updates, not
            // user-directed unread messages. Only use this verified owner's lists.
            const digest = uid && currentUser?.username
                ? komiRecentEpisodeDigest(userAnimeStatuses[currentUser.username] || {}, animeList)
                : [];
            const digestMarkup = digest.length
                ? '<div class="notif-item"><strong>Недавно обновлены серии из моего списка</strong></div>' +
                  digest.map(entry =>
                    '<div class="notif-item"><a href="/anime/' + entry.id + '">' +
                    escapeFriendHtml(entry.title) + '</a><br>' +
                    'Серий в каталоге: ' + entry.episodeCount +
                    ' · ' + escapeFriendHtml(new Date(entry.updated).toLocaleDateString('ru-RU')) + '</div>'
                  ).join('')
                : '';

            document.getElementById('notifListContainer').innerHTML = requestMarkup + noticeMarkup + digestMarkup ||
                '<div class="notif-item">Нет новых уведомлений</div>';
        }


        function komiCatalogType(anime) {
            return KomiPlayerCore.titleTypeLabel(anime);
        }
        let catalogCollection = 'all';
        let catalogCategory = 'all'; // all | ongoing | series | movies | top100
        const komiCollections = {all:'Все аниме', recent:'Свежие серии', short:'На один вечер', evening12:'На один вечер (до 12 сер.)', movies:'Фильмы', best:'Высокая оценка'};
        const komiCatalogSorts = {popular:'Сначала доступные',updated:'Новые серии',rating:'По рейтингу',year:'Сначала новые',alphabet:'По алфавиту'};
        const komiCatalogCategories = {all:'Всё',watchable:'Можно смотреть',announced:'Анонсы',ongoing:'Онгоинги',series:'Сериалы',movies:'Фильмы',top100:'Топ 100'};
        const komiReleaseStatuses = {'':'Любой статус',ongoing:'Выходит',released:'Завершён',announced:'Анонс'};
        const komiAgeRatings = {'':'Любой рейтинг',g:'G',pg:'PG',pg13:'PG-13',r:'R (17+)',rplus:'R+ (17+)',rx:'Rx (18+)',
            '0':'0+','6':'6+','12':'12+','16':'16+','18':'18+'};
        let catalogYearFrom = '', catalogYearTo = '', catalogReleaseStatus = '', catalogAgeRating = '';
        const komiCatalogYearValue = value => /^(?:19|20)\d{2}$/.test(value || '') ? String(value) : '';
        function komiCatalogYearRange(from, to) {
            const start = komiCatalogYearValue(from), end = komiCatalogYearValue(to);
            return start && end && start > end ? [end,start] : [start,end];
        }
        function komiCatalogReleaseStatus(anime) {
            const status = String(anime.releaseStatus || anime.status || anime.animeStatus || '').trim();
            if (KomiPlayerCore.announcedRelease({status},komiAnimeYear(anime))) return 'announced';
            if (/^(released|finished(?:[ _-]airing)?|completed|заверш[её]н|вышел)$/i.test(status)) return 'released';
            if (Date.parse(anime.nextEpisodeAt)>Date.now() || /ongoing|releasing|currently[ _-]airing|онгоинг|выходит|выпускается/i.test(status)) return 'ongoing';
            return '';
        }
        function komiCatalogAgeRating(anime) {
            const explicit = [anime.ageRating,anime.age_rating,anime.contentRating]
                .find(value => value != null && String(value).trim());
            const value = String(explicit ?? anime.rating ?? '').trim().toLowerCase();
            const age = value.match(explicit == null ? /^(0|6|12|16|18)\+$/ : /^(0|6|12|16|18)\+?$/);
            if (age) return age[1];
            const code = value.match(/^(r\+|pg[ _-]?13|r_plus|rplus|rx|pg|r|g)(?=$|\s|:)/)?.[1];
            return code === 'r+' ? 'rplus' : code?.replace(/[ _-]/g,'') || '';
        }
        function komiResetCatalogExtraFilters() {
            catalogYearFrom = catalogYearTo = catalogReleaseStatus = catalogAgeRating = '';
        }
        // Catalog state belongs to the URL; only the return position belongs to this tab.
        const komiCatalogStorageKey = 'komi.catalog.position.v1';
        let komiHideWatched = false;
        let komiCatalogRestorePending = komiIsCatalogRoute();
        let komiCatalogScrollTimer = 0;
        let komiCatalogClickedAnchor = '';
        let komiCatalogRestoreInFlight = false;
        const komiDubLabels=Object.freeze({ru:'Русская озвучка',uk:'Українська озвучка'});
        const komiDubMasks=Object.freeze({ru:1,uk:2});
        const komiDubChoice=value=>value==='ru'||value==='uk'?value:'';
        let komiDubCoverageCache=null;
        function komiCatalogDubCoverage() {
            if(!komiCatalogDubsLive||!komiHomeCatalogReady||catalogInitialLoadFailed)return {ready:false,complete:false,known:false,available:0};
            if(komiDubCoverageCache?.source===animeList&&komiDubCoverageCache.revision===komiCatalogRevision)
                return komiDubCoverageCache.result;
            let indexed=0,maskUnion=0;
            for(const title of animeList){
                const mask=title.komiVerifiedDubMask;
                if(!Number.isInteger(mask)||mask<0||mask>3)continue;
                ++indexed;maskUnion|=mask;
            }
            const complete=indexed>0&&indexed===animeList.length;
            const result={ready:true,complete,known:indexed>0,available:complete?maskUnion:0};
            komiDubCoverageCache={source:animeList,revision:komiCatalogRevision,result};
            return result;
        }
        function komiCatalogDubStatus(coverage=komiCatalogDubCoverage()) {
            if(!coverage.ready)return catalogInitialLoadFailed?'Не удалось проверить озвучку: каталог загружен не полностью.':'Проверяем озвучку после загрузки каталога…';
            if(coverage.known&&!coverage.complete)return 'Проверены ещё не все тайтлы. Фильтр пока недоступен.';
            if(!coverage.known||!coverage.available)return 'Подтверждённых данных об озвучке пока нет.';
            return 'Показываем тайтлы, где подтверждена озвучка хотя бы одной основной серии. Субтитры не учитываются.';
        }
        function komiReadCatalogUrl() {
            const query = new URLSearchParams(location.search);
            const genre = window.KomiGenreMoods?.canonicalName(query.get('genre')) ?? query.get('genre');
            const year = query.get('year');
            const type = query.get('type');
            const sort = query.get('sort');
            const collection = query.get('collection');
            const category = query.get('category');
            catalogDubLanguage = komiDubChoice(query.get('audio'));
            catalogFilterGenre = genre && availableGenresList.includes(genre) ? genre : 'Все';
            catalogFilterYear = year && /^(?:19|20)[0-9]{2}$/.test(year) ? year : 'Все';
            [catalogYearFrom,catalogYearTo] = catalogFilterYear === 'Все' ? komiCatalogYearRange(query.get('yearFrom'),query.get('yearTo')) : ['',''];
            catalogReleaseStatus = Object.hasOwn(komiReleaseStatuses,query.get('status')) ? query.get('status') : '';
            catalogAgeRating = Object.hasOwn(komiAgeRatings,query.get('age')) ? query.get('age') : '';
            catalogFilterType = ['Сериал','Фильм','OVA','ONA','Special'].includes(type) ? type : 'Все';
            catalogSort = ['popular','updated','rating','year','alphabet'].includes(sort) ? sort : 'popular';
            catalogCollection = Object.hasOwn(komiCollections, collection) ? collection : 'all';
            catalogCategory = ['all','watchable','announced','ongoing','series','movies','top100'].includes(category) ? category : 'all';
            catalogSearchQuery = String(query.get('q') || '').slice(0,120);
            catalogViewMode = query.get('view') === 'compact' ? 'compact' : 'cards';
            komiCatalogQueryEditing = false;
            komiHideWatched = query.get('hide') === '1';
        }
        function komiCatalogRoute() {
            const query = new URLSearchParams();
            if (catalogFilterGenre !== 'Все') query.set('genre', catalogFilterGenre);
            if (catalogFilterYear !== 'Все') query.set('year', catalogFilterYear);
            if (catalogYearFrom) query.set('yearFrom', catalogYearFrom);
            if (catalogYearTo) query.set('yearTo', catalogYearTo);
            if (catalogReleaseStatus) query.set('status', catalogReleaseStatus);
            if (catalogAgeRating) query.set('age', catalogAgeRating);
            if (catalogFilterType !== 'Все') query.set('type', catalogFilterType);
            if (catalogDubLanguage) query.set('audio',catalogDubLanguage);
            if (catalogSort !== 'popular') query.set('sort', catalogSort);
            if (catalogCollection !== 'all') query.set('collection', catalogCollection);
            if (catalogCategory !== 'all') query.set('category', catalogCategory);
            if (catalogSearchQuery.trim()) query.set('q', catalogSearchQuery.trim());
            if (komiHideWatched) query.set('hide', '1');
            if (catalogViewMode === 'compact') query.set('view','compact');
            return '/catalog' + (query.size ? '?' + query.toString() : '');
        }
        function komiSyncCatalogUrl(push = false) {
            if (currentView !== 'catalog') return;
            const route = komiCatalogRoute();
            if (location.pathname + location.search + location.hash !== route)
                history[push?'pushState':'replaceState'](history.state,'',route);
            window.KomiPageMeta?.sync('catalog');
        }
        function komiCatalogSavedPosition() {
            try {
                const value = JSON.parse(sessionStorage.getItem(komiCatalogStorageKey) || '{}');
                return value && value.url === location.search ? value : null;
            } catch { return null; }
        }
        function komiStoreCatalogPosition(anchorId = '') {
            if (currentView !== 'catalog' || !komiIsCatalogRoute() || !catalogInitialLoadComplete ||
                komiCatalogRestorePending || komiCatalogRestoreInFlight ||
                document.getElementById('watchModal')?.classList.contains('active')) return;
            const explicit = typeof anchorId==='string' && /^[1-9][0-9]{0,14}$/.test(anchorId);
            if (!explicit && (!komiHomeCatalogReady || catalogInitialLoadFailed || komiCatalogClickedAnchor)) return;
            const card=explicit?document.querySelector('#komiCatalogGrid [data-komi-anime-id="'+anchorId+'"]'):null;
            if(explicit)komiCatalogClickedAnchor=anchorId;
            try {
                sessionStorage.setItem(komiCatalogStorageKey, JSON.stringify({
                    url: location.search, y: Math.round(window.scrollY),visibleCount: catalogVisibleCount,
                    anchor:card?anchorId:'',offset:card?Math.round(card.getBoundingClientRect().top):0
                }));
            } catch {}
        }
        document.addEventListener('click', event=>{
            const card=event.target.closest?.('#komiCatalogGrid .komi-catalog-card');
            if(!card||event.defaultPrevented||event.button!==0||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;
            if(event.target.closest('a.komi-discovery-card'))komiStoreCatalogPosition(card.dataset.komiAnimeId);
        },true);
        window.addEventListener('pageshow',event=>{
            if(!event.persisted||!komiIsCatalogRoute())return;
            komiCatalogClickedAnchor='';
            komiCatalogRestorePending=true;
            komiRestoreCatalogPosition();
        });
        function komiCatalogPageSize() {
            return window.matchMedia?.('(max-width: 767px)').matches ? 24 : 48;
        }
        function komiCatalogStateChanged(push = true) {
            komiCatalogQueryEditing = false;
            komiCatalogClickedAnchor='';
            catalogVisibleCount = komiCatalogPageSize();
            komiCatalogRestorePending = false;
            komiSyncCatalogUrl(push);
            render();
        }
        function komiToggleHiddenWatched(checked) {
            komiHideWatched = Boolean(checked);
            komiCatalogStateChanged();
        }
        function komiApplyMobileFilters(values) {
            // Apply one consistent snapshot instead of re-rendering after each select.
            if (currentView !== 'catalog' || !values || typeof values !== 'object') return false;
            const genre = window.KomiGenreMoods.canonicalName(values.genre || 'Все');
            const year = String(values.year || 'Все');
            const type = String(values.type || 'Все');
            const sort = String(values.sort || 'popular');
            const audio = values.audio === undefined ? catalogDubLanguage : komiDubChoice(values.audio);
            const audioChanged = audio !== catalogDubLanguage;
            if(values.audio!==undefined&&values.audio!==audio)return false;
            if(audio&&audio!==catalogDubLanguage&&!(komiCatalogDubCoverage().available&komiDubMasks[audio]))return false;
            if (genre !== 'Все' && !availableGenresList.includes(genre)) return false;
            if (year !== 'Все' && (!/^(?:19|20)[0-9]{2}$/.test(year) ||
                !animeList.some(anime => komiAnimeYear(anime) === year))) return false;
            if (!['Все','Сериал','Фильм','OVA','ONA','Special'].includes(type)) return false;
            if (!['popular','updated','rating','year','alphabet'].includes(sort)) return false;
            const status = values.status ?? catalogReleaseStatus;
            const age = values.age ?? catalogAgeRating;
            if (!Object.hasOwn(komiReleaseStatuses,status) || !Object.hasOwn(komiAgeRatings,age)) return false;
            catalogFilterGenre = genre;
            catalogFilterYear = year;
            [catalogYearFrom,catalogYearTo] = year === 'Все' ? komiCatalogYearRange(values.yearFrom ?? catalogYearFrom,values.yearTo ?? catalogYearTo) : ['',''];
            catalogReleaseStatus = status;
            catalogAgeRating = age;
            catalogFilterType = type;
            catalogSort = sort;
            catalogDubLanguage = audio;
            if (currentUser?.authUserId) komiHideWatched = values.hide === true;
            if (Object.hasOwn(komiCatalogCategories,values.category)) catalogCategory=values.category;
            if (values.resetAll === true) {
                catalogCollection = 'all';
                catalogSearchQuery = '';
            }
            komiCatalogStateChanged(true);
            return true;
        }
        function komiRestoreCatalogPosition() {
            if (!komiCatalogRestorePending || komiCatalogRestoreInFlight || !komiHomeCatalogReady || catalogInitialLoadFailed) return;
            const saved=komiCatalogSavedPosition();
            if(!saved||!Number.isFinite(saved.y)){komiCatalogRestorePending=false;return;}
            komiCatalogRestoreInFlight=true;
            requestAnimationFrame(()=>requestAnimationFrame(()=>{
                if(currentView==='catalog'&&komiIsCatalogRoute()&&location.search===saved.url&&komiCatalogRestorePending){
                    const anchor=/^[1-9][0-9]{0,14}$/.test(saved.anchor||'')?
                        document.querySelector('#komiCatalogGrid [data-komi-anime-id="'+saved.anchor+'"]'):null;
                    const y=anchor&&Number.isFinite(saved.offset)?window.scrollY+anchor.getBoundingClientRect().top-saved.offset:saved.y;
                    window.scrollTo({top:Math.max(0,y),behavior:'instant'});
                    komiCatalogRestorePending=false;
                    komiCatalogClickedAnchor='';
                }
                komiCatalogRestoreInFlight=false;
            }));
        }
        window.addEventListener('scroll', () => {
            if (currentView !== 'catalog') return;
            clearTimeout(komiCatalogScrollTimer);
            komiCatalogScrollTimer = setTimeout(komiStoreCatalogPosition, 160);
        }, {passive:true});
        window.addEventListener('pagehide', komiStoreCatalogPosition);
        function komiInCollection(anime, collection) {
            const episodes = Number(anime.episodeCount) || (Array.isArray(anime.episodes) ? anime.episodes.length : 0);
            if (collection === 'recent') return Number.isFinite(Date.parse(anime.lastEpisodeAddedAt));
            if (collection === 'short') return komiCatalogType(anime) === 'Сериал' && episodes > 0 && episodes <= 13 && Number(anime.shikiRating) >= 7;
            if (collection === 'evening12') return komiCatalogType(anime) !== 'Фильм' && episodes > 0 && episodes <= 12;
            if (collection === 'movies') return komiCatalogType(anime) === 'Фильм';
            if (collection === 'best') return Number(anime.shikiRating) >= 8;
            return true;
        }
        let homeSelection = 'recent';
        function openKomiCollection(collection, trigger) {
            if (trigger?.closest('#komiHomeFilters') && Object.hasOwn(komiCollections, collection)) {
                homeSelection = collection;
                render();
                return;
            }
            catalogDubLanguage='';
            catalogFilterGenre='Все'; catalogFilterYear='Все'; catalogFilterType='Все';
            catalogSearchQuery=''; catalogVisibleCount=komiCatalogPageSize();
            catalogCollection=Object.hasOwn(komiCollections, collection) ? collection : 'all';
            catalogCategory='all';
            catalogSort=collection === 'recent' ? 'updated' : 'rating';
            navigate('catalog');
        }
        function komiCollectionButtons() {
            return Object.entries(komiCollections).map(([key,label]) =>
                '<button type="button" class="komi-catalog-chip" aria-pressed="'+(currentView==='catalog' && catalogCollection===key)+'" data-komi-onclick="openKomiCollection(\''+key+'\')">'+label+'</button>').join('');
        }
        document.addEventListener('click', event => {
            const chip = event.target.closest?.('[data-komi-chip-genre]');
            if (chip) {
                const genre = chip.dataset.komiChipGenre;
                komiChooseCatalogGenre(catalogFilterGenre === genre ? 'Все' : genre);
                return;
            }
            const button = event.target.closest('[data-komi-genre]');
            const selectedGenre = button && window.KomiGenreMoods?.canonicalName(button.dataset.komiGenre);
            if (!selectedGenre || !availableGenresList.includes(selectedGenre)) return;
            if(currentView!=='catalog')catalogDubLanguage='';
            catalogCollection='all'; catalogFilterYear='Все'; catalogFilterType='Все'; catalogCategory='all';
            catalogSearchQuery=''; catalogVisibleCount=komiCatalogPageSize(); catalogFilterGenre=selectedGenre;
            navigate('catalog');
        });
        let komiCatalogFocusPending = false;
        function komiOpenFullCatalogFilters() {
            // Preserve focus across navigation, late paints, and the click's default action.
            komiCatalogFocusPending = true;
            navigate('catalog');
            const focusSearch = () => {
                if (currentView !== 'catalog') return;
                const field = document.getElementById('komiCatalogSearchInput');
                if (field) {
                    field.focus({preventScroll:false});
                    komiCatalogFocusPending = false;
                }
            };
            if (!document.getElementById('komiCatalogSearchInput'))
                document.getElementById('mainContainer')?.scrollIntoView({block:'start'});
            focusSearch();
            requestAnimationFrame(focusSearch);
            setTimeout(focusSearch, 100);
        }
        function komiHomeQuickFiltersMarkup() {
            const years = [...new Set(animeList.map(komiAnimeYear).filter(Boolean))]
                .sort((a,b) => Number(b)-Number(a));
            return '<section id="komiHomeQuickFilters" class="komi-feature-section" aria-labelledby="komiHomeQuickFiltersTitle">' +
                window.KomiGenreMoods.render({animeList, genre:'Все', availableGenres:availableGenresList, artwork:animeArtwork, deferImages:true}) +
                '<div class="komi-catalog-head-row"><div class="komi-catalog-heading">' +
                  '<h2 id="komiHomeQuickFiltersTitle">Каталог аниме</h2><span class="komi-catalog-number">' +
                    animeList.length + ' тайтлов</span></div>' +
                  window.KomiGenreMoods.toolbar({years, year:'Все', sort:'popular', scope:'home'}) + '</div>' +
                '<div class="komi-catalog-category-pills komi-home-quick-categories" role="group" aria-label="Категории каталога">' +
                [['all','Всё'],['watchable','Можно смотреть'],['announced','Анонсы'],['ongoing','Онгоинги'],['series','Сериалы'],['movies','Фильмы'],['top100','Топ 100']].map(([key,label]) =>
                    '<button type="button" data-komi-home-category="'+key+'" aria-pressed="'+(key==='all')+'">'+label+'</button>').join('') +
                '</div></section>';
        }
        let komiShowAdvancedFilters = false;
        function komiSmoothToCatalog(targetId = 'catalog') {
            requestAnimationFrame(() => document.getElementById(targetId)?.scrollIntoView({
                behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
                block: 'start'
            }));
        }
        function komiApplyMoodGenre(genre) {
            if(currentView!=='catalog')catalogDubLanguage='';
            const value = globalThis.window?.KomiGenreMoods?.canonicalName?.(genre || 'Все') ?? String(genre || 'Все');
            if (value !== 'Все' && !availableGenresList.includes(value)) return;
            if (value !== 'Все') {
                catalogCollection = 'all'; catalogCategory = 'all';
                catalogFilterType = 'Все'; catalogFilterYear = 'Все';
                catalogSearchQuery = '';
            }
            catalogFilterGenre = value;
            catalogVisibleCount = komiCatalogPageSize();
            komiCatalogRestorePending = false;
            if (currentView === 'catalog') komiCatalogStateChanged();
            else navigate('catalog');
            komiSmoothToCatalog();
        }
        document.addEventListener('click', event => {
            const homeReset = event.target.closest?.('[data-komi-home-genre-reset]');
            if (homeReset && currentView === 'home') {
                catalogFilterGenre = 'Все';
                const menu = homeReset.closest('.komi-home-genre-menu');
                if (menu) {
                    menu.open = false;
                    menu.querySelector('summary')?.focus({preventScroll:true});
                }
                window.KomiHomeDiscovery?.syncGenreSelection?.(document.getElementById('mainContainer'),catalogFilterGenre);
                return;
            }
            const mood = event.target.closest?.('[data-komi-mood-genre]');
            if (mood) {
                if (mood.tagName === 'A') {
                    if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
                    event.preventDefault();
                }
                const genreMenu = mood.closest('details.komi-moods-all');
                if (genreMenu) genreMenu.open = false;
                komiApplyMoodGenre(mood.dataset.komiMoodGenre); return;
            }
            const quickSort = event.target.closest?.('[data-komi-quick-sort]');
            const quickYear = event.target.closest?.('[data-komi-quick-year]');
            if (quickSort || quickYear) {
                const sort = quickSort?.dataset.komiQuickSort;
                const year = quickYear?.dataset.komiQuickYear;
                if (sort && !['popular','updated','rating','year','alphabet'].includes(sort)) return;
                if (year && year !== 'Все' && !/^\d{4}$/.test(year)) return;
                // Deliberate selection closes its menu; unrelated refreshes
                // preserve menu state and keyboard focus.
                const chosenMenu = (quickSort || quickYear).closest('details');
                if (chosenMenu) chosenMenu.open = false;
                if (sort) catalogSort = sort;
                if (year) {
                    catalogFilterYear = year;
                    catalogYearFrom = catalogYearTo = '';
                }
                if (currentView === 'catalog') komiCatalogStateChanged();
                else navigate('catalog');
                komiSmoothToCatalog();
                return;
            }
            const clear = event.target.closest?.('#catalog [data-komi-clear-filter]');
            if (clear) {
                event.stopImmediatePropagation();
                komiClearCatalogFilter(clear.dataset.komiClearFilter);
                (document.querySelector('#catalog .komi-journey-active-filters:not([hidden]) button') ||
                    document.getElementById('komiCatalogSearchInput'))?.focus({preventScroll:true});
                return;
            }
            const expand = event.target.closest?.('[data-komi-more-filters]');
            if (expand) {
                if (currentView !== 'catalog') {
                    komiShowAdvancedFilters = true;
                    navigate('catalog');
                } else {
                    komiShowAdvancedFilters = !komiShowAdvancedFilters;
                    const panel = document.getElementById('komiCatalogAdvanced');
                    if (panel) panel.hidden = !komiShowAdvancedFilters;
                    expand.setAttribute('aria-expanded', String(komiShowAdvancedFilters));
                }
                return;
            }
        });
        document.addEventListener('change', event => {
            const field = event.target.closest?.('[data-komi-advanced-filter]');
            if (!field || currentView !== 'catalog') return;
            const key = field.dataset.komiAdvancedFilter;
            const value = field.value;
            if (key === 'genre') { komiChooseCatalogGenre(value); return; }
            if (key === 'year') { setKomiCatalogYear(value); return; }
            if (key === 'sort') { komiChooseCatalogSort(value); return; }
            if (key === 'category') { komiChooseCatalogCategory(value); return; }
            if (key === 'audio') { komiChooseCatalogDub(value); return; }
            if (key === 'yearFrom' || key === 'yearTo') {
                if (!field.reportValidity()) return;
                [catalogYearFrom,catalogYearTo] = komiCatalogYearRange(
                    key === 'yearFrom' ? value : catalogYearFrom,key === 'yearTo' ? value : catalogYearTo);
                if (catalogYearFrom || catalogYearTo) catalogFilterYear = 'Все';
                komiCatalogStateChanged();
                return;
            }
            if (key === 'status' && Object.hasOwn(komiReleaseStatuses,value)) {
                catalogReleaseStatus = value;
                komiCatalogStateChanged();
                return;
            }
            if (key === 'age' && Object.hasOwn(komiAgeRatings,value)) {
                catalogAgeRating = value;
                komiCatalogStateChanged();
                return;
            }
            if (key === 'type' && ['Все','Сериал','Фильм','OVA','ONA','Special'].includes(value)) {
                catalogFilterType = value;
                komiCatalogStateChanged();
            }
        });
        document.addEventListener('click', event => {
            const button=event.target.closest?.('#komiHomeQuickFilters [data-komi-home-category]');
            if(!button)return;
            const value=button.dataset.komiHomeCategory;
            if(!['all','watchable','announced','ongoing','series','movies','top100'].includes(value))return;
            catalogCategory=value;
            catalogCollection='all';
            catalogDubLanguage='';
            catalogFilterType='Все';
            catalogFilterGenre='Все';
            catalogFilterYear='Все';
            komiResetCatalogExtraFilters();
            catalogSort=value==='top100'?'rating':'popular';
            catalogSearchQuery='';
            catalogVisibleCount=komiCatalogPageSize();
            navigate('catalog');
        });
        document.addEventListener('change', event => {
            const select = event.target.closest?.('#komiHomeQuickFilters select[data-komi-home-filter]');
            if (!select || !select.value) return;
            const kind = select.dataset.komiHomeFilter;
            const value = select.value;
            if (kind === 'genre' && !availableGenresList.includes(value)) return;
            if (kind === 'year' && (!/^(?:19|20)\d{2}$/.test(value) ||
                !animeList.some(anime => komiAnimeYear(anime) === value))) return;
            if (kind === 'type' && !['Сериал','Фильм','OVA','ONA','Special'].includes(value)) return;
            if (kind === 'sort' && !['popular','updated','rating','year','alphabet'].includes(value)) return;
            if (!['genre','year','type','sort'].includes(kind)) return;
            catalogCollection = 'all';
            catalogCategory = 'all';
            catalogDubLanguage = '';
            catalogFilterGenre = 'Все';
            catalogFilterYear = 'Все';
            komiResetCatalogExtraFilters();
            catalogFilterType = 'Все';
            catalogSort = 'popular';
            catalogSearchQuery = '';
            catalogVisibleCount = komiCatalogPageSize();
            if (kind === 'genre') catalogFilterGenre = value;
            else if (kind === 'year') catalogFilterYear = value;
            else if (kind === 'type') catalogFilterType = value;
            else catalogSort = value;
            navigate('catalog');
        });

        function komiFindEpisode(value) {
            const query = value.trim();
            const buttons = document.querySelectorAll('#watchModal .komi-episode-number-grid button');
            let count = 0;
            for (const button of buttons) {
                button.hidden = !!query && !button.dataset.episodeNumber.includes(query);
                if (!button.hidden) count++;
            }
            document.getElementById('komiClearEpisodeSearch').hidden = !value;
            document.getElementById('komiEpisodeSearchStatus').textContent = count ? '' : 'Серия не найдена. Измените номер.';
        }
        // Match the adjacent keyboard layout without rewriting what the user typed.
        function komiSearchVariants(value) {
            const query = String(value || '').trim().toLocaleLowerCase('ru-RU');
            if (query.length < 3) return [query];
            const en = "qwertyuiop[]asdfghjkl;'zxcvbnm,./";
            const ru = 'йцукенгшщзхъфывапролджэячсмитьбю.';
            const from = /[a-z]/.test(query) && !/[а-яё]/.test(query) ? en
                : /[а-яё]/.test(query) && !/[a-z]/.test(query) ? ru : '';
            if (!from) return [query];
            const to = from === en ? ru : en;
            const mapped = Array.from(query, char => {
                const index = from.indexOf(char);
                return index < 0 ? char : to[index];
            }).join('');
            return mapped !== query ? [query, mapped] : [query];
        }
        // Cache normalized metadata per catalog revision. Rank exact and prefix
        // matches ahead of words/genres when the default catalogue sort is used.
        function komiNormalizeCatalogSearch(value) {
            return String(value || '').normalize('NFKC').toLowerCase()
                .normalize('NFD').replace(/(\p{Script=Latin})\p{M}+/gu,'$1').normalize('NFC')
                .replace(/ё/g,'е').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
        }
        // Explicit localized aliases supplement only titles that already exist.
        const komiTitleAliasGroups = [
            ['атака титанов','атака титанів','attack on titan','shingeki no kyojin','aot','snk'],
            ['наруто','naruto'],['наруто ураганные хроники','наруто шіппуден','naruto shippuden'],
            ['ван пис','ван піс','one piece','ванпис'],
            ['магическая битва','магічна битва','jujutsu kaisen','джуджуцу кайсен','jjk'],
            ['клинок рассекающий демонов','клинок що знищує демонів','demon slayer','kimetsu no yaiba'],
            ['тетрадь смерти','зошит смерті','death note','deathnote'],
            ['стальной алхимик братство','сталевий алхімік братерство','fullmetal alchemist brotherhood','fmab'],
            ['стальной алхимик','сталевий алхімік','fullmetal alchemist'],
            ['черный клевер','чорна конюшина','black clover'],
            ['провожающая в последний путь фрирен','фрирен','фрірен','frieren','frieren beyond journeys end','sousou no frieren','葬送のフリーレン','フリーレン'],
            ['человек бензопила','людина бензопила','chainsaw man'],
            ['моя геройская академия','моя геройська академія','my hero academia','boku no hero academia','mha'],
            ['поднятие уровня в одиночку','підняття рівня наодинці','solo leveling','ore dake level up'],
            ['блич','бліч','bleach'],['ре зеро','ре зеро жизнь с нуля','re zero','re zero starting life in another world'],
            ['семья шпиона','сім я шпигуна','spy x family','spy family'],
            ['коми не может общаться','комі не може спілкуватися','komi cant communicate','komi san wa comyushou desu']
        ].map(group=>group.map(komiNormalizeCatalogSearch));
        const komiCyrillicLatin={а:'a',б:'b',в:'v',г:'g',ґ:'g',д:'d',е:'e',є:'ye',ж:'zh',з:'z',и:'i',і:'i',ї:'yi',й:'y',к:'k',л:'l',м:'m',н:'n',о:'o',п:'p',р:'r',с:'s',т:'t',у:'u',ф:'f',х:'kh',ц:'ts',ч:'ch',ш:'sh',щ:'shch',ъ:'',ы:'y',ь:'',э:'e',ю:'yu',я:'ya'};
        function komiRomanizeCatalogTitle(value) {
            return Array.from(value,char=>komiCyrillicLatin[char]??char).join('');
        }
        function komiCatalogTitleNames(anime) {
            const values=[anime.title,anime.originalTitle,anime.english,anime.japanese,
                anime.russian,anime.englishTitle,anime.japaneseTitle,anime.romaji,anime.titleEnglish,
                anime.titleJapanese,anime.titleRomaji,anime.titleRussian,anime.titleUkrainian,
                ...(Array.isArray(anime.synonyms)?anime.synonyms:[]),
                ...(Array.isArray(anime.altTitles)?anime.altTitles:[]),
                ...(Array.isArray(anime.alternativeTitles)?anime.alternativeTitles:[])];
            const names=[...new Set(values.filter(v=>typeof v==='string').map(komiNormalizeCatalogSearch).filter(Boolean))];
            const expanded=new Set(names);
            for(const name of names){
                let best=null;
                for(const group of komiTitleAliasGroups)for(const alias of group)
                    if((name===alias||name.startsWith(alias+' '))&&(!best||alias.length>best.alias.length))best={group,alias};
                if(best)for(const alias of best.group)expanded.add(alias+name.slice(best.alias.length));
            }
            return [...expanded];
        }
        let komiCatalogSearchIndex = null;
        function komiGetCatalogSearchIndex() {
            if (komiCatalogSearchIndex?.source === animeList &&
                komiCatalogSearchIndex.revision === komiCatalogRevision &&
                komiCatalogSearchIndex.length === animeList.length) return komiCatalogSearchIndex.items;
            const items = new Map();
            for (const anime of animeList) {
                if (!anime || typeof anime !== 'object') continue;
                const names=komiCatalogTitleNames(anime);
                const latinNames=[...new Set(names.filter(name=>/[а-яёіїєґ]/u.test(name))
                    .map(komiRomanizeCatalogTitle).filter(name=>!names.includes(name)))];
                const genres = (Array.isArray(anime.genres) ? anime.genres : [anime.genre])
                    .flatMap(g=>g && typeof g === 'object' ? [g.name,g.russian,g.title] : [g])
                    .map(komiNormalizeCatalogSearch).filter(Boolean);
                items.set(anime,{names,latinNames,genres,primary:komiNormalizeCatalogSearch(anime.title)});
            }
            komiCatalogSearchIndex = {source:animeList,revision:komiCatalogRevision,length:animeList.length,items};
            return items;
        }
        function komiCatalogDirectTitleScore(name,query,tokens) {
            if(name===query)return 100;
            if(name.startsWith(query+' '))return 90;
            if(name.startsWith(query))return 80;
            if(name.includes(query))return 65;
            if(tokens.length>1&&tokens.every(token=>name.includes(token)))return 50;
            return 0;
        }
        // Bounded insertion/deletion/substitution/adjacent transposition.
        function komiCatalogEditDistance(left,right,limit) {
            if(left===right)return 0;
            if(Math.abs(left.length-right.length)>limit)return limit+1;
            const n=right.length;
            let older=new Int16Array(n+1),prev=new Int16Array(n+1),curr=new Int16Array(n+1);
            for(let j=0;j<=n;j++)prev[j]=j;
            for(let i=1;i<=left.length;i++){
                curr.fill(limit+1);curr[0]=i;
                let best=curr[0];
                for(let j=Math.max(1,i-limit);j<=Math.min(n,i+limit);j++){
                    curr[j]=Math.min(prev[j]+1,curr[j-1]+1,prev[j-1]+(left[i-1]===right[j-1]?0:1));
                    if(i>1&&j>1&&left[i-1]===right[j-2]&&left[i-2]===right[j-1])curr[j]=Math.min(curr[j],older[j-2]+1);
                    best=Math.min(best,curr[j]);
                }
                if(best>limit)return limit+1;
                [older,prev,curr]=[prev,curr,older];
            }
            return prev[n];
        }
        function komiCatalogFuzzyScore(entry,queries) {
            let score=0;
            if(!entry)return score;
            for(const query of queries){
                if(query.length<4||query.length>80||(query.match(/\p{L}/gu)||[]).length<4)continue;
                const limit=query.length>=8?2:1, parts=query.split(' '), digits=(query.match(/\d+/g)||[]).join('|');
                const cyrillic=/[а-яёіїєґ]/u.test(query);
                const names=cyrillic?entry.names:[...entry.names,...(entry.latinNames||[])];
                for(const name of names){
                    if(cyrillic!==/[а-яёіїєґ]/u.test(name))continue;
                    const words=name.split(' ');
                    const candidates=parts.length===1?[name,...words]:[name,words.slice(0,parts.length).join(' ')];
                    for(const candidate of candidates){
                        if(Math.abs(candidate.length-query.length)>limit||(candidate.match(/\d+/g)||[]).join('|')!==digits)continue;
                        const distance=komiCatalogEditDistance(query,candidate,limit);
                        if(distance<=limit)score=Math.max(score,48-distance*4-(candidate===name?0:3));
                    }
                }
            }
            return score;
        }
        function komiCatalogSearchScore(entry, queries, allowFuzzy=true) {
            if (!entry) return 0;
            let score = 0;
            for (const query of queries) {
                if (entry.primary === query) return 101;
                const tokens = query.split(' ');
                for (const name of entry.names)score=Math.max(score,komiCatalogDirectTitleScore(name,query,tokens));
                for (const name of entry.latinNames||[]) {
                    const direct=komiCatalogDirectTitleScore(name,query,tokens);
                    if(direct)score=Math.max(score,direct-2);
                }
                if (entry.genres.some(genre=>genre.includes(query))) score = Math.max(score,20);
            }
            return allowFuzzy&&score<50?Math.max(score,komiCatalogFuzzyScore(entry,queries)):score;
        }
        function komiCatalogSearchTerms(value) {
            return [...new Set(komiSearchVariants(String(value||'').slice(0,120)).map(komiNormalizeCatalogSearch).filter(Boolean))];
        }
        let komiCatalogScoreCache=null;
        function komiCatalogSearchScores(queries){
            const index=komiGetCatalogSearchIndex(),key=queries.join('\u0000');
            if(komiCatalogScoreCache?.index===index&&komiCatalogScoreCache.key===key)return komiCatalogScoreCache.scores;
            const scores=new Map();
            let strong=0,exact=false;
            for(const [anime,entry] of index){
                const score=komiCatalogSearchScore(entry,queries,false);
                if(score)scores.set(anime,score);
                if(score>=50)strong++;
                if(score>=98)exact=true;
            }
            // Limit approximate matches and skip fuzzy work for common or exact queries.
            if(!exact&&strong<12&&queries.some(q=>q.length>=4&&q.length<=80)){
                const fuzzy=[];
                for(const [anime,entry] of index){
                    if((scores.get(anime)||0)>=50)continue;
                    const score=komiCatalogFuzzyScore(entry,queries);
                    if(score)fuzzy.push({anime,score});
                }
                fuzzy.sort((a,b)=>b.score-a.score||(Number(b.anime.shikiRating)||0)-(Number(a.anime.shikiRating)||0));
                for(const {anime,score} of fuzzy.slice(0,80))scores.set(anime,Math.max(scores.get(anime)||0,score));
            }
            komiCatalogScoreCache={index,key,scores};
            return scores;
        }
        // Returning to an unchanged, unfiltered catalog should never re-sort
        // thousands of titles. Private watched-status filters bypass this cache.
        let komiDefaultCatalogCache = null;
        // Derive expensive sort keys only once per item, not O(n log n)
        // times inside comparisons. Stable ties keep the existing card order.
        function komiSortCatalogByYear(items, newestId = false, preferWatchable = false) {
            return items.map(anime => ({
                anime, year: Number(komiAnimeYear(anime)) || 0,
                rating: preferWatchable ? KomiPlayerCore.catalogListingRating(anime.shikiRating) : Number(anime.shikiRating) || 0,
                watchable: Number(preferWatchable && KomiPlayerCore.catalogListingWatchable(anime, anime.id || anime.shikimoriId)),
                id: Number(anime.shikimoriId || anime.id) || 0
            })).sort((a,b) => b.watchable-a.watchable || b.year-a.year ||
                (newestId ? b.id-a.id : b.rating-a.rating || (preferWatchable ? a.id-b.id : 0)))
                .map(item=>item.anime);
        }
        function komiCatalogPlayable(anime) {
            if (KomiPlayerCore.isQuarantinedCvhAnime(anime.id || anime.shikimoriId)) {
                const {mainCount,extraCount}=KomiPlayerCore.episodeInventory(anime,anime.id || anime.shikimoriId);
                return mainCount + extraCount > 0;
            }
            if (anime.komiDetailsLoaded && Array.isArray(anime.episodes) && typeof KomiPlayerCore !== 'undefined') {
                const seasons=[...new Set(anime.episodes.map(KomiPlayerCore.episodeSeason))];
                return seasons.some(season=>KomiPlayerCore.seasonEpisodes(anime.episodes,season).some(ep=>
                    Object.keys(KomiPlayerCore.watchEpisodeSources(ep.sources,{animeId:anime.id,season,number:KomiPlayerCore.episodeNumber(ep)})).length>0));
            }
            return anime.syncStatus==='synced' && Number(anime.episodeCount)>0;
        }
        function komiCatalogAnnounced(anime) {
            return !komiCatalogPlayable(anime) && KomiPlayerCore.announcedRelease(anime,komiAnimeYear(anime));
        }
        function komiCatalogIsDefaultBrowse() {
            return catalogCollection === 'all' && catalogCategory === 'all' &&
                catalogFilterGenre === 'Все' && catalogFilterYear === 'Все' &&
                !catalogYearFrom && !catalogYearTo && !catalogReleaseStatus && !catalogAgeRating &&
                catalogFilterType === 'Все' && catalogSort === 'popular' &&
                !catalogSearchQuery.trim() && !komiHideWatched && !catalogDubLanguage;
        }
        function komiCatalogFiltered() {
            if (komiCatalogFirstCards && !komiCatalogDubsLive && komiCatalogIsDefaultBrowse())
                return komiCatalogFirstCards;
            // The first page is by ID and useful for title lookup, not for a
            // complete ranked grid. Do not paint it during pagination.
            if (!komiHomeCatalogReady && !catalogInitialLoadFailed) return [];
            if(catalogDubLanguage&&!(komiCatalogDubCoverage().available&komiDubMasks[catalogDubLanguage]))return [];
            if (komiCatalogIsDefaultBrowse()) {
                if (komiDefaultCatalogCache?.source === animeList &&
                    komiDefaultCatalogCache?.revision === komiCatalogRevision &&
                    komiDefaultCatalogCache?.length === animeList.length)
                    return komiDefaultCatalogCache.sorted;
                const sorted = komiSortCatalogByYear(animeList, false, true);
                komiDefaultCatalogCache = {
                    source: animeList, revision: komiCatalogRevision,
                    length: animeList.length, sorted
                };
                return sorted;
            }
            const queries=komiCatalogSearchTerms(catalogSearchQuery);
            const searchScores=queries.length ? komiCatalogSearchScores(queries) : null;
            const top100 = catalogCategory === 'top100' ? new Set([...animeList].filter(a=>Number(a.shikiRating)>0)
                .sort((a,b)=>Number(b.shikiRating)-Number(a.shikiRating)||Number(b.shikimoriId||b.id)-Number(a.shikimoriId||a.id))
                .slice(0,100).map(a=>String(a.id))) : null;
            const filtered=animeList.filter(a=>{
                if (!komiInCollection(a,catalogCollection)) return false;
                if(catalogDubLanguage&&((KomiPlayerCore.isQuarantinedCvhAnime(a.id) && !komiCatalogPlayable(a)) || !(Number.isInteger(a.komiVerifiedDubMask)&&a.komiVerifiedDubMask>=0&&
                    a.komiVerifiedDubMask<=3&&(a.komiVerifiedDubMask&komiDubMasks[catalogDubLanguage]))))return false;
                if (catalogCategory==='watchable'&&!komiCatalogPlayable(a)) return false;
                if (catalogCategory==='announced'&&!komiCatalogAnnounced(a)) return false;
                if (catalogCategory === 'series' && komiCatalogType(a)!=='Сериал') return false;
                if (catalogCategory === 'movies' && komiCatalogType(a)!=='Фильм') return false;
                if (catalogCategory === 'ongoing' && !(Date.parse(a.nextEpisodeAt)>Date.now() || /ongoing|releasing|онгоинг|выходит|выпускается/i.test(String(a.status || a.releaseStatus || a.animeStatus || '')))) return false;
                if (top100 && !top100.has(String(a.id))) return false;
                if (komiHideWatched && currentUser?.authUserId &&
                    ['Просмотрено','Брошено'].includes(userAnimeStatuses[currentUser.username]?.[String(a.id)])) return false;
                if(catalogFilterGenre!=='Все'&&!window.KomiGenreMoods.matches(a,catalogFilterGenre))return false;
                if(catalogFilterYear!=='Все'&&komiAnimeYear(a)!==String(catalogFilterYear))return false;
                if (catalogYearFrom || catalogYearTo) {
                    const year = komiAnimeYear(a);
                    if (!year || (catalogYearFrom && year < catalogYearFrom) || (catalogYearTo && year > catalogYearTo)) return false;
                }
                if (catalogReleaseStatus && komiCatalogReleaseStatus(a) !== catalogReleaseStatus) return false;
                if (catalogAgeRating && komiCatalogAgeRating(a) !== catalogAgeRating) return false;
                if(catalogFilterType!=='Все'&&komiCatalogType(a)!==catalogFilterType)return false;
                if(queries.length){
                    if(!searchScores.has(a))return false;
                }
                return true;
            });
            if(catalogSort==='popular'){
                const ordered=komiSortCatalogByYear(filtered, false, true);
                return queries.length ? ordered.sort((a,b)=>searchScores.get(b)-searchScores.get(a)) : ordered;
            }
            else if(catalogSort==='updated')return filtered.map(anime=>({anime,date:Date.parse(anime.lastEpisodeAddedAt)||0}))
                .sort((a,b)=>b.date-a.date).map(item=>item.anime);
            else if(catalogSort==='rating')filtered.sort((a,b)=>(Number(b.shikiRating)||0)-(Number(a.shikiRating)||0));
            else if(catalogSort==='alphabet')filtered.sort((a,b)=>String(a.title||'').localeCompare(String(b.title||''),'ru'));
            else if(catalogSort==='year')return komiSortCatalogByYear(filtered,true);
            return filtered;
        }
        function komiCatalogChipsMarkup() {
            return ['Все', ...Array.from({length:3},(_,i)=>String(new Date().getFullYear()-i))].map(y=>'<button type="button" class="komi-catalog-chip'+(catalogFilterYear===y?' active':'')+'" data-komi-onclick="setKomiCatalogYear(\''+y+'\')">'+(y==='Все'?'Все годы':y)+'</button>').join('');
        }
        function setKomiCatalogYear(year) {
            catalogFilterYear=komiCatalogYearValue(year) || 'Все';
            catalogYearFrom = catalogYearTo = '';
            komiCatalogStateChanged();
        }
        function komiChooseCatalogGenre(genre) {
            const value = window.KomiGenreMoods.canonicalName(genre || 'Все');
            if (value !== 'Все' && !availableGenresList.includes(value)) return;
            catalogFilterGenre = value;
            komiCatalogStateChanged();
        }
        const komiCatalogPresets = [
            ['all','Все'],['ongoing2026','Онгоинги 2026'],['best','Высокий рейтинг 8+'],
            ['movies','Фильмы'],['evening12','На один вечер (до 12 сер.)']
        ];
        function komiCatalogPresetActive(key) {
            if (key === 'all') return komiCatalogIsDefaultBrowse();
            if (key === 'ongoing2026') return catalogCategory === 'ongoing' && catalogFilterYear === '2026';
            if (key === 'movies') return catalogFilterType === 'Фильм' || catalogCategory === 'movies';
            return catalogCollection === key;
        }
        function komiApplyCatalogPreset(key) {
            if (!komiCatalogPresets.some(([id])=>id===key)) return;
            catalogCollection='all';catalogCategory='all';
            catalogFilterGenre='Все';catalogFilterYear='Все';catalogFilterType='Все';
            komiResetCatalogExtraFilters();
            catalogDubLanguage='';catalogSort='popular';catalogSearchQuery='';komiHideWatched=false;
            if (key === 'ongoing2026') { catalogCategory='ongoing';catalogFilterYear='2026'; }
            if (key === 'best') { catalogCollection='best';catalogSort='rating'; }
            if (key === 'movies') catalogFilterType='Фильм';
            if (key === 'evening12') catalogCollection='evening12';
            komiCatalogStateChanged(true);
            document.querySelector('#catalog [data-komi-preset="'+key+'"]')?.focus({preventScroll:true});
        }
        function komiPaintCatalogView() {
            const grid = document.getElementById('komiCatalogGrid');
            if (grid) grid.dataset.komiView = catalogViewMode;
            for (const button of document.querySelectorAll('#mainContainer [data-komi-catalog-view]'))
                button.setAttribute('aria-pressed',String(button.dataset.komiCatalogView === catalogViewMode));
        }
        document.addEventListener('click', event => {
            if (currentView !== 'catalog') return;
            const preset = event.target.closest?.('#catalog [data-komi-preset]');
            if (preset) { komiApplyCatalogPreset(preset.dataset.komiPreset);return; }
            const view = event.target.closest?.('#mainContainer [data-komi-catalog-view]');
            if (!view || !['cards','compact'].includes(view.dataset.komiCatalogView)) return;
            catalogViewMode = view.dataset.komiCatalogView;
            komiCatalogQueryEditing = false;
            komiSyncCatalogUrl(true);
            komiPaintCatalogView();
        });
        function komiChooseCatalogCategory(category) {
            const next=String(category || 'all');
            const collection = ['recent','short'].includes(next);
            if (!collection && !['all','watchable','announced','ongoing','series','movies','top100'].includes(next)) return;
            catalogCategory = collection ? 'all' : next;
            catalogCollection = collection ? next : 'all';
            if(next==='top100')catalogSort='rating';
            if(next==='recent')catalogSort='updated';
            komiCatalogStateChanged();
        }
        function komiChooseCatalogSort(sort) {
            const value = String(sort || 'popular');
            if (!['popular','updated','rating','year','alphabet'].includes(value)) return;
            catalogSort = value;
            komiCatalogStateChanged();
        }
        function komiChooseCatalogDub(value) {
            const language=komiDubChoice(value);
            if(value!==language||language===catalogDubLanguage)return;
            if(language&&!(komiCatalogDubCoverage().available&komiDubMasks[language]))return;
            catalogDubLanguage=language;
            komiCatalogStateChanged(true);
            if(komiShowAdvancedFilters)document.getElementById('komiCatalogAudio')?.focus({preventScroll:true});
        }
        function komiResetCatalogFilters() {
            catalogCollection='all';catalogCategory='all';
            catalogFilterGenre='Все';catalogFilterYear='Все';catalogFilterType='Все';
            komiResetCatalogExtraFilters();
            catalogDubLanguage='';catalogSort='popular';catalogSearchQuery='';komiHideWatched=false;
            komiCatalogStateChanged(true);
        }
        function komiClearCatalogFilter(key) {
            switch (key) {
                case 'genre': catalogFilterGenre = 'Все'; break;
                case 'year': catalogFilterYear = 'Все'; catalogYearFrom = catalogYearTo = ''; break;
                case 'status': catalogReleaseStatus = ''; break;
                case 'age': catalogAgeRating = ''; break;
                case 'type': catalogFilterType = 'Все'; break;
                case 'sort': catalogSort = 'popular'; break;
                case 'audio': catalogDubLanguage = ''; break;
                case 'category': catalogCategory = 'all'; break;
                case 'collection': catalogCollection = 'all'; break;
                case 'hide': komiHideWatched = false; break;
                default: return;
            }
            komiCatalogStateChanged(true);
        }
        function komiActiveCatalogFilters() {
            const range = catalogYearFrom && catalogYearTo ? catalogYearFrom + '–' + catalogYearTo :
                catalogYearFrom ? 'От ' + catalogYearFrom : catalogYearTo ? 'До ' + catalogYearTo : '';
            return [
                ['genre',catalogFilterGenre !== 'Все' && catalogFilterGenre],
                ['type',catalogFilterType !== 'Все' && catalogFilterType],
                ['year',catalogFilterYear !== 'Все' ? catalogFilterYear : range],
                ['status',catalogReleaseStatus && komiReleaseStatuses[catalogReleaseStatus]],
                ['age',catalogAgeRating && komiAgeRatings[catalogAgeRating]],
                ['sort',catalogSort !== 'popular' && komiCatalogSorts[catalogSort]],
                ['category',catalogCategory !== 'all' && komiCatalogCategories[catalogCategory]],
                ['collection',catalogCollection !== 'all' && komiCollections[catalogCollection]],
                ['audio',komiDubLabels[catalogDubLanguage]],
                ['hide',komiHideWatched && currentUser?.authUserId && 'Скрыты просмотренные и брошенные']
            ].filter(([,label]) => label);
        }
        function komiCatalogOptions(options, selected) {
            return Object.entries(options).map(([value,label]) =>
                '<option value="' + value + '"' + (value === selected ? ' selected' : '') + '>' + label + '</option>').join('');
        }
        function komiCatalogSearchProgress() {
            if (komiCatalogSearchReady) return '';
            return catalogInitialLoadFailed ? 'Не удалось загрузить весь каталог' : 'Ищем по всему каталогу…';
        }
        function komiCatalogCountText(count) {
            if(catalogInitialLoadFailed)return 'Каталог загружен не полностью';
            if(!komiHomeCatalogReady) return komiCatalogFirstCards && komiCatalogIsDefaultBrowse()
                ? 'Первая страница · ' + komiCatalogFirstCards.length : 'Загружаем каталог…';
            if(catalogDubLanguage&&!komiCatalogDubCoverage().ready)return 'Проверяем озвучку…';
            if(catalogDubLanguage&&!(komiCatalogDubCoverage().available&komiDubMasks[catalogDubLanguage]))return 'Озвучка пока не подтверждена';
            return 'Найдено: '+count.toLocaleString('ru-RU');
        }
        function komiCatalogSkeletonCards() {
            return '<div class="komi-catalog-skeleton-card" aria-hidden="true"></div>'.repeat(8);
        }
        function komiCatalogGridIsPending() {
            return !komiHomeCatalogReady && !catalogInitialLoadFailed &&
                !(komiCatalogFirstCards && komiCatalogIsDefaultBrowse());
        }
        function komiPrioritizeCatalogLead(grid) {
            const lead=grid?.querySelector('.komi-catalog-card .komi-discovery-poster img');
            // Select the mounted/reused image, not a soon-to-be-discarded
            // eager image inside the hydration template.
            if (!lead || (lead.dataset.komiPosterSrc || lead.getAttribute('src'))==='/anime-artwork.svg') return;
            if (lead.getAttribute('fetchpriority')!=='high') lead.setAttribute('fetchpriority','high');
            if (lead.loading!=='eager') lead.loading='eager';
        }
        function komiCatalogEmptyMarkup() {
            if(komiCatalogGridIsPending())return komiCatalogSkeletonCards();
            if(catalogInitialLoadFailed)return '<div class="komi-catalog-empty" role="status"><strong>Каталог загружен не полностью</strong><button class="komi-catalog-clear" data-komi-onclick="loadDataFromCloud()">Повторить загрузку</button></div>';
            if(catalogDubLanguage&&!komiCatalogDubCoverage().ready)return '<div class="komi-catalog-empty" role="status">Проверяем озвучку…</div>';
            if(catalogDubLanguage&&!komiCatalogDubCoverage().complete)return '<div class="komi-catalog-empty"><strong>Проверка озвучки пока недоступна</strong><p>'+komiCatalogDubStatus()+'</p><button type="button" class="komi-catalog-clear" data-komi-onclick="komiChooseCatalogDub(\'\')">Убрать фильтр озвучки</button></div>';
            if(catalogDubLanguage)return '<div class="komi-catalog-empty"><strong>Нет совпадений с подтверждённой озвучкой</strong><p>'+((komiCatalogDubCoverage().available&komiDubMasks[catalogDubLanguage])?'Измени другие фильтры или убери выбор озвучки.':'Для выбранного языка пока нет подтверждения. Это не значит, что озвучки нет.')+'</p><button type="button" class="komi-catalog-clear" data-komi-onclick="komiChooseCatalogDub(\'\')">Убрать фильтр озвучки</button></div>';
            return '<div class="komi-catalog-empty"><strong>Ничего не найдено</strong><p>Измени запрос или сбрось фильтры.</p><button class="komi-catalog-clear" data-komi-onclick="komiResetCatalogFilters()">Сбросить фильтры</button></div>';
        }
        function komiWarmNextCatalogPosters(more, filtered) {
            if (!window.komiWarmCatalogNext) return;
            const limit = window.matchMedia?.('(max-width: 767px)').matches ? 4 : 6;
            const candidates = komiHomeCatalogReady && !catalogInitialLoadFailed
                ? filtered.slice(catalogVisibleCount,catalogVisibleCount+limit).map(anime=>({
                    id:anime.id, source:komiCardPosterSource(anime.poster || anime.banner,true)
                })) : [];
            window.komiWarmCatalogNext(more,candidates);
        }
        function komiRefreshCatalogGrid(appendFrom = null) {
            if(currentView!=='catalog')return;
            const filtered=komiCatalogFiltered();
            const grid=document.getElementById('komiCatalogGrid');
            const count=document.getElementById('komiCatalogCount');
            const more=document.getElementById('komiCatalogMore');
            if(grid) {
                grid.removeAttribute('data-komi-ordered-catalog');
                if (komiCatalogGridIsPending()) grid.setAttribute('aria-busy','true');
                else grid.removeAttribute('aria-busy');
                const canAppend = Number.isInteger(appendFrom) && appendFrom >= 0 &&
                    filtered.length > appendFrom &&
                    grid.querySelectorAll(':scope > .komi-catalog-card').length === Math.min(appendFrom,filtered.length);
                if(canAppend) {
                    grid.insertAdjacentHTML('beforeend',
                        filtered.slice(appendFrom,catalogVisibleCount).map(renderKomiCatalogCard).join(''));
                } else {
                    const next = document.createElement('template');
                    next.innerHTML='<div>'+(filtered.length
                        ?filtered.slice(0,catalogVisibleCount).map(renderKomiCatalogCard).join('')
                        :komiCatalogEmptyMarkup())+'</div>';
                    const incoming = document.adoptNode(next.content.firstElementChild);
                    window.komiRetainCatalogPosters?.(grid, incoming);
                    grid.replaceChildren(...incoming.childNodes);
                    komiPrioritizeCatalogLead(grid);
                }
                window.komiObserveCatalogPosters?.(grid);
            }
            if(count)count.textContent=komiCatalogCountText(filtered.length);
            const clear = document.getElementById('komiCatalogClearSearch');
            if (clear) clear.hidden = !catalogSearchQuery;
            const searchStatus = document.getElementById('komiCatalogSearchStatus');
            if (searchStatus) searchStatus.textContent = catalogSearchQuery ? komiCatalogSearchProgress() : '';
            if(more){
                more.style.display=komiHomeCatalogReady&&!catalogInitialLoadFailed&&filtered.length>catalogVisibleCount?'flex':'none';
                more.innerHTML=filtered.length>catalogVisibleCount?'<button class="btn-glow" data-komi-onclick="showMoreCatalog()">Показать ещё · '+Math.min(catalogVisibleCount,filtered.length)+' из '+filtered.length+'</button>':'';
            }
            komiWarmNextCatalogPosters(more,filtered);
        }
        function komiUpdateCatalogQuery(value){
            komiCatalogClickedAnchor='';
            catalogSearchQuery=String(value||'').slice(0,120);
            catalogVisibleCount=komiCatalogPageSize();
            komiCatalogRestorePending=false;
            komiSyncCatalogUrl(!komiCatalogQueryEditing);
            komiCatalogQueryEditing = true;
            komiRefreshCatalogGrid();
            for (const preset of document.querySelectorAll('#catalog [data-komi-preset]'))
                preset.setAttribute('aria-pressed',String(komiCatalogPresetActive(preset.dataset.komiPreset)));
        }
        let catalogVisibleCount = komiCatalogPageSize();
        if (currentView === 'catalog') {
            komiReadCatalogUrl();
            const saved = komiCatalogSavedPosition();
            if (saved && Number.isFinite(saved.visibleCount))
                catalogVisibleCount = Math.max(komiCatalogPageSize(), Math.min(window.matchMedia?.('(max-width: 767px)').matches ? 240 : 2400, Math.ceil(saved.visibleCount / komiCatalogPageSize()) * komiCatalogPageSize()));
        }
        function showMoreCatalog() {
            if (!komiHomeCatalogReady) {
                if (komiCatalogMorePending) return;
                komiCatalogMorePending = true;
                void loadDataFromCloud().then(() => {
                    komiCatalogMorePending = false;
                    if (currentView === 'catalog' && komiHomeCatalogReady && !catalogInitialLoadFailed) showMoreCatalog();
                });
                return;
            }
            const previouslyRendered = catalogVisibleCount;
            catalogVisibleCount += komiCatalogPageSize();
            // Append only newly revealed cards; retaining existing poster DOM avoids
            // re-decoding images and restarting CSS animations after every click.
            komiRefreshCatalogGrid(previouslyRendered);
            komiStoreCatalogPosition();
        }

        function navigate(view) {
            if (document.getElementById('watchModal')?.classList.contains('active')) closeWatchModal(true);
            const openingCatalog = view === 'catalog' && currentView !== 'catalog';
            // Explicit navigation must not wait for hero image decoding (up to 1.4s).
            if (view === 'home' && currentView !== 'home') komiStartupHomeCommitted = true;
            if (currentView === 'catalog') {
                komiStoreCatalogPosition();
                if (view !== 'catalog') window.komiWarmCatalogNext?.(null,[]);
            }
            if (slideInterval) clearInterval(slideInterval);
            if(view!=='profile')globalThis.komiProfilePreviewOwner=null;
            currentView = view;
            if (view === 'catalog' && komiCatalogIsDefaultBrowse() &&
                !document.querySelector('#mainContainer [data-komi-ordered-catalog]')) void komiLoadCatalogFirstScreen();
            const route = ['shop','partners','collection','schedule'].includes(view) ? '/' + view : ['premium','mine'].includes(view) ? '/#' + view : '/';
            const target = view === 'catalog' ? komiCatalogRoute() : route;
            if (location.pathname + location.search + location.hash !== target)
                history.pushState(null, '', target);
            document.documentElement.dataset.komiShopRoute = String(view === 'shop');
            render(); // render() already refreshes the header.
            if (openingCatalog) window.scrollTo({top:0,behavior:'instant'});
        }

        function komiPublicProfileRoute(handle) {
            return '/profile?profile=' + encodeURIComponent(handle);
        }

        function openProfile(username) {
            globalThis.komiProfilePreviewOwner=null;
            const handle = String(username || currentUser?.username || '').trim();
            if (!handle) { openAuthModal('login'); return; }
            if (document.getElementById?.('watchModal')?.classList.contains('active')) closeWatchModal(true);
            // A different person's profile starts at its overview, without the
            // previous account's collection query or private folder selection.
            if (handle !== (profileTargetUser || currentUser?.username)) {
                profilePageSection = 'overview';
                profileActiveTab = 'Просмотрено';
                profileCollectionSearchQuery = '';
            }
            if (currentView === 'catalog') komiStoreCatalogPosition();
            if (slideInterval) clearInterval(slideInterval);
            currentView = 'profile';
            document.documentElement.dataset.komiShopRoute = 'false';
            const isOwn = currentUser?.username === handle;
            const route = isOwn ? '/profile' : komiPublicProfileRoute(handle);
            if (location.pathname + location.search + location.hash !== route) history.pushState(null, '', route);
            profileTargetUser = handle;
            render(); // header updates inside render()
        }

        async function komiCopyProfileLink() {
            const handle = String(window.komiViewedProfileName || '').trim();
            if (!/^[A-Za-z0-9_.-]{1,80}$/.test(handle)) {
                komiStatusFeedback('Не удалось подготовить ссылку на профиль.');
                return;
            }
            const link = new URL(komiPublicProfileRoute(handle), location.origin);
            try {
                if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable');
                await navigator.clipboard.writeText(link.href);
                komiStatusFeedback('Ссылка на профиль скопирована.');
                return true;
            } catch (error) {
                const fallback = document.createElement('textarea');
                fallback.value = link.href;
                fallback.setAttribute('readonly', '');
                fallback.style.position = 'fixed';
                fallback.style.top = '-9999px';
                document.body.appendChild(fallback);
                fallback.select();
                const copied = typeof document.execCommand === 'function' && document.execCommand('copy');
                fallback.remove();
                komiStatusFeedback(copied ? 'Ссылка на профиль скопирована.' : 'Не удалось скопировать ссылку. Проверьте разрешения браузера.');
                return Boolean(copied);
            }
        }

        // The database username is an ownership key, not a public-facing nickname.
        // Prefer the saved, user-editable profile display name without changing identity.
        function komiVisibleUsername(username, profile, isOwnProfile = false) {
            const handle = String(username ?? '').trim();
            const nickname = String(profile?.displayName ?? '').trim();
            const isTechnicalId = value => /^google(?:_[a-f0-9]*)?$/i.test(value);
            if (nickname && !isTechnicalId(nickname)) return nickname.slice(0, 40);
            if (handle && !isTechnicalId(handle)) return handle;
            return isOwnProfile ? 'Мой профиль' : 'Пользователь Komi';
        }
        function komiSetSidebarAvatarFallback(sidebarAvatarIcon) {
            if (sidebarAvatarIcon.querySelector('svg') && !sidebarAvatarIcon.querySelector('img')) return;
            const icon = document.createElementNS('http://www.w3.org/2000/svg','svg');
            icon.setAttribute('viewBox','0 0 24 24');
            icon.setAttribute('width','22');
            icon.setAttribute('height','22');
            icon.setAttribute('fill','currentColor');
            icon.setAttribute('aria-hidden','true');
            const path = document.createElementNS('http://www.w3.org/2000/svg','path');
            path.setAttribute('d','M12 12.1a4.7 4.7 0 1 0 0-9.4 4.7 4.7 0 0 0 0 9.4ZM3 21.1a9 9 0 0 1 18 0 .9.9 0 0 1-.9.9H3.9a.9.9 0 0 1-.9-.9Z');
            icon.append(path);
            sidebarAvatarIcon.replaceChildren(icon);
        }
        function komiResolveAccountAvatar() {
            const profileAvatar = userProfiles[currentUser?.username]?.avatar ||
                (!currentUser?.authUserId && currentUser?.username && localStorage.getItem('komi_avatar_' + currentUser.username));
            return komiSafeAvatarUrl(profileAvatar) ||
                (currentUser?.authUserId ? komiReadCachedAvatar(currentUser.authUserId) : '');
        }
        const komiTopAvatarState = new WeakMap();
        function komiSyncTopAvatar(button, owner, baseAvatar) {
            // Studio GIFs live in komi_premium_media, not in komi_profiles.avatar_url.
            const premiumAvatar = owner ? window.KomiPremium?.getAvatarUrlForId?.(owner) || '' : '';
            const previous = komiTopAvatarState.get(button);
            if (previous?.owner === owner && previous.baseAvatar === baseAvatar &&
                previous.premiumAvatar === premiumAvatar) return;
            const state = {owner, baseAvatar, premiumAvatar};
            komiTopAvatarState.set(button, state);
            const shown = button.querySelector('.komi-journey-account-avatar');
            const clear = () => {
                button.querySelector('.komi-journey-account-avatar')?.remove();
                button.removeAttribute('data-komi-avatar-ready');
            };
            // An expired entitlement or reduced-motion change must stop the
            // old animation immediately, even while the static image loads.
            if (!owner || previous?.owner !== owner || (!premiumAvatar && !baseAvatar) ||
                (shown?.dataset.komiAvatarSrc === previous?.premiumAvatar && previous?.premiumAvatar &&
                 !premiumAvatar)) clear();
            if (!owner) return;
            const isCurrent = () => komiTopAvatarState.get(button) === state && currentUser?.authUserId === owner;
            const load = (src, fallback) => {
                if (!src) return clear();
                if (button.querySelector('.komi-journey-account-avatar')?.dataset.komiAvatarSrc === src) return;
                const image = new Image();
                image.className = 'komi-journey-account-avatar';
                image.alt = '';
                image.referrerPolicy = 'no-referrer';
                image.dataset.komiAvatarSrc = src;
                image.onload = () => {
                    if (!isCurrent()) return;
                    button.querySelector('.komi-journey-account-avatar')?.remove();
                    button.append(image);
                    button.setAttribute('data-komi-avatar-ready', '');
                };
                image.onerror = () => {
                    if (isCurrent()) load(fallback, '');
                };
                image.src = src;
            };
            load(premiumAvatar || baseAvatar, premiumAvatar !== baseAvatar ? baseAvatar : '');
        }
        function komiRefreshTopProfileAvatar() {
            const button = document.getElementById('komiJourneyAccount');
            const owner = currentUser?.authUserId || '';
            if (button) komiSyncTopAvatar(button, owner, owner ? komiResolveAccountAvatar() : '');
        }
        window.addEventListener('komi:premium-refreshed', komiRefreshTopProfileAvatar);
        function renderHeaderUser() {
            window.KomiComments?.refreshAuth?.();
            const area = document.getElementById('userHeaderArea');
            const authenticated = Boolean(currentUser?.authUserId);
            const avatar = currentUser ? komiResolveAccountAvatar() : '';
            const headerAccount = document.getElementById('komiJourneyAccount');
            if (headerAccount) {
                komiSyncTopAvatar(headerAccount, currentUser?.authUserId || '', authenticated ? avatar : '');
                document.querySelector('#komiProfileMenuLink > span').textContent = authenticated ? 'Открыть профиль' : 'Войти';
            }
            const friendsMyTab = document.getElementById('komiFriendsMyTab');
            if (friendsMyTab) {
                friendsMyTab.hidden = !authenticated;
                if (authenticated) friendsMyTab.style.removeProperty('display');
                else friendsMyTab.style.setProperty('display', 'none', 'important');
            }
            const headerNotifications = document.getElementById('komiHeaderNotifications');
            if (headerNotifications) {
                headerNotifications.hidden = !authenticated;
                headerNotifications.setAttribute('aria-expanded',
                    String(authenticated && document.getElementById('notifDropdown')?.classList.contains('active')));
            }
            if (!authenticated) {
                if (!document.getElementById('notifDropdown')?.hidden) setNotificationsOpen(false);
                if (komiFriendsTab === 'friends') {
                    komiFriendsTab = 'all';
                }
            }
            if (document.getElementById('komiFriendsDrawer')?.classList.contains('open')) renderFriendsDrawer();
            const sidebarAvatarIcon = document.getElementById('sidebarAvatarIcon');
            window.komiSyncHeaderAniCoin?.();
            if (sidebarAvatarIcon) {
                const owner = currentUser?.authUserId || (currentUser?.username ? 'legacy:' + currentUser.username : '');
                // Preserve the SSR icon until Supabase has resolved the session.
                // Never reuse an image from a different account after sign-out/switch.
                if (!owner) {
                    if (komiSessionResolved || sidebarAvatarIcon.dataset.komiAvatarOwner) {
                        komiSetSidebarAvatarFallback(sidebarAvatarIcon);
                        delete sidebarAvatarIcon.dataset.komiAvatarOwner;
                        delete sidebarAvatarIcon.dataset.komiPendingAvatar;
                    }
                } else {
                    if (sidebarAvatarIcon.dataset.komiAvatarOwner !== owner) {
                        sidebarAvatarIcon.replaceChildren();
                        komiSetSidebarAvatarFallback(sidebarAvatarIcon);
                        sidebarAvatarIcon.dataset.komiAvatarOwner = owner;
                        delete sidebarAvatarIcon.dataset.komiPendingAvatar;
                    }
                    const existing = sidebarAvatarIcon.querySelector('img');
                    if (avatar && existing?.dataset.komiAvatarSrc !== avatar &&
                        sidebarAvatarIcon.dataset.komiPendingAvatar !== avatar) {
                        sidebarAvatarIcon.dataset.komiPendingAvatar = avatar;
                        const image = new Image();
                        image.alt = 'Аватар профиля';
                        image.dataset.komiAvatarSrc = avatar;
                        image.onload = () => {
                            // Keep the old, already decoded avatar visible until the
                            // replacement finishes loading. Ignore stale async results.
                            if (sidebarAvatarIcon.dataset.komiAvatarOwner !== owner ||
                                (currentUser?.authUserId || (currentUser?.username ? 'legacy:' + currentUser.username : '')) !== owner ||
                                sidebarAvatarIcon.dataset.komiPendingAvatar !== avatar) return;
                            sidebarAvatarIcon.replaceChildren(image);
                            delete sidebarAvatarIcon.dataset.komiPendingAvatar;
                        };
                        image.onerror = () => {
                            if (sidebarAvatarIcon.dataset.komiPendingAvatar === avatar)
                                delete sidebarAvatarIcon.dataset.komiPendingAvatar;
                        };
                        image.src = avatar;
                    }
                }
            }
            // No admin controls are shipped in guest HTML. Add them only after
            // the server has verified this Supabase account via komi_is_admin.
            const isAdmin = Boolean(currentUser?.authUserId && komiAdminVerified);
            document.body.classList.toggle('komi-authenticated', Boolean(currentUser?.authUserId));
            for (const [id, action, title] of [
                ['adminPanelBtn', 'admin-panel', 'Админка'],
                ['addAnimeBtn', 'anime-add', '+ Добавить']
            ]) {
                let button = document.getElementById(id);
                if (isAdmin) {
                    if (!button) {
                        button = document.createElement('button');
                        button.type = 'button';
                        button.id = id;
                        button.className = 'komi-tools-row';
                        button.dataset.komiClick = action;
                        button.innerHTML = action === 'admin-panel'
                            ? '<svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round"><path d="M12 3l8 3v6q0 6-8 9-8-3-8-9V6z M9 12l2 2 4-4"/></svg>'
                            : '<svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>';
                        button.append(title.replace(/^\+ /,''));
                        document.getElementById('accountExit').before(button);
                    }
                    button.hidden = false;
                } else {
                    button?.remove();
                }
            }
            if (!isAdmin) {
                document.getElementById('adminModal')?.remove();
                document.getElementById('addModal')?.remove();
            }

            if (currentUser) {
                const username = String(currentUser.username || '');
                const p = userProfiles[username] || {};
                const visibleName = komiVisibleUsername(username, p, true);
                const avatar = String(p.avatar || '');
                const headerKey = [currentUser.authUserId || '', username, visibleName, avatar].join('|');
                // Do not replace an existing avatar/button on unrelated renders.
                if (area.dataset.komiHeaderKey === headerKey && area.querySelector('.user-pill')) {
                    updateNotificationsUI();
                    return;
                }
                const pill = document.createElement('div');
                pill.className = 'user-pill';
                pill.addEventListener('click', () => { playSound(); openProfile(username); });
                const img = document.createElement('img');
                img.className = 'user-avatar-small';
                img.alt = 'Аватар пользователя';
                img.src = /^https:\/\//i.test(avatar)
                    ? avatar : 'https://api.dicebear.com/7.x/bottts/svg?seed=' + encodeURIComponent(username);
                img.onerror = () => { img.onerror = null; img.src = 'https://api.dicebear.com/7.x/bottts/svg?seed=fallback'; };
                const name = document.createElement('span');
                name.className = 'komi-header-username';
                name.textContent = visibleName;
                name.title = visibleName;
                const logout = document.createElement('button');
                logout.type = 'button';
                logout.textContent = 'Выйти';
                logout.title = 'Выйти';
                logout.setAttribute('aria-label', 'Выйти из аккаунта');
                logout.className = 'komi-tools-row';
                document.getElementById('accountExit').replaceChildren(logout);
                logout.addEventListener('click', event => { event.stopPropagation(); logoutUser(); });
                const badge = document.createElement('small');
                badge.className = 'komi-account-badge';
                badge.textContent = isAdmin ? 'Админ' : p.title || 'Komi';
                pill.append(img, name, badge);
                area.replaceChildren(pill);
                area.dataset.komiHeaderKey = headerKey;
                updateNotificationsUI();
            } else {
                if (area.dataset.komiHeaderKey !== 'guest') {
                    area.replaceChildren();
                    document.getElementById('accountExit').replaceChildren();
                    area.dataset.komiHeaderKey = 'guest';
                }
            }
        }

        function clearKomiAccountData(user) {
            window.KomiWatchStats?.reset?.(user?.authUserId);
            if (!user?.authUserId) return;
            window.komiResetHeaderAniCoin?.();
            // Never retain the previous owner's watch cards after signing out
            // or switching authenticated accounts.
            window.KomiResumeCache?.clear(user.authUserId);
            komiResumeReadyUid = null;
            komiResumeLoadError = null;
            komiResumePreview = [];
            notificationRequest++;
            accountNotifications = { owner: null, rows: [], count: 0 };
            setNotificationsOpen(false);
            delete userAnimeStatuses[user.username];
            delete userFavorites[user.username];
            delete userCustomFolders[user.username];
            ++komiFolderLoadEpoch;
            if (komiSavedCardsOwner === user.authUserId) {
                komiSavedAnimeCards.clear();
                komiSavedCardsOwner = null;
            }
            for (const data of [komiEpisodeProgress, userWatchHistory]) {
                for (const key of Object.keys(data)) if (key.startsWith(user.username + '_')) delete data[key];
            }
        }

        let komiSignOutInProgress = false;
        async function logoutUser(scope = 'local') {
            const signingOut = currentUser;
            if (!signingOut?.authUserId || !_supabase || komiSignOutInProgress) return;
            komiSignOutInProgress = true;
            try {
                await leaveWatchPartyRoom();
                if (currentUser?.authUserId !== signingOut.authUserId) return;
                closeWatchModal();
                await Promise.all([komiProgressWriter.flush(), globalThis.KomiWatchStats?.flush?.(signingOut.authUserId)]);
                if (currentUser?.authUserId !== signingOut.authUserId) return;

                const { data, error: sessionError } = await _supabase.auth.getSession();
                if (sessionError) throw sessionError;
                if (currentUser?.authUserId !== signingOut.authUserId) return;
                if (data.session) {
                    if (data.session.user.id !== signingOut.authUserId) return;
                    const { error } = await _supabase.auth.signOut({ scope });
                    if (error) throw error;
                }
                if (currentUser && currentUser.authUserId !== signingOut.authUserId) return;
                clearKomiAccountData(signingOut);
                avatarDraft = null;
                currentUser = null;
                saveData();
                updateNotificationsUI();
                navigate('home');
                if (!data.session && scope === 'global') {
                    komiStatusFeedback('Сеанс истёк. Войдите снова, чтобы завершить сеансы на всех устройствах.');
                }
            } catch {
                if (!currentUser || currentUser.authUserId === signingOut.authUserId) {
                    komiStatusFeedback(scope === 'global'
                        ? 'Не удалось завершить все сеансы. Попробуйте ещё раз.'
                        : 'Не удалось подтвердить выход на сервере. Попробуйте ещё раз.');
                }
            } finally {
                komiSignOutInProgress = false;
            }
        }

        function komiCatalogLoadingMarkup() {
            return '<section id="catalog" class="komi-static-catalog" aria-label="Каталог аниме">' +
                '<div class="section-header"><h1 class="section-title">Каталог аниме</h1></div>' +
                '<div class="komi-catalog-card-grid" aria-busy="true" aria-label="Загрузка каталога">' +
                komiCatalogSkeletonCards() +
                '</div><p class="komi-catalog-skeleton-label" role="status">' +
                (currentView === 'catalog' && catalogSearchQuery.trim() ? 'Ищем по всему каталогу…' : 'Загружаем каталог аниме…') + '</p></section>';
        }

        // Hiding an entry is local to this account and this playback timestamp.
        const resumeDismissals = new Map();
        function resumeDismissed() {
            const key = 'komi_resume_hidden_v1:' + (currentUser?.authUserId || 'guest');
            if (!resumeDismissals.has(key)) {
                let saved;
                try { saved = JSON.parse(localStorage.getItem(key)); } catch {}
                resumeDismissals.set(key, saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {});
            }
            return {key, entries:resumeDismissals.get(key)};
        }
        document.addEventListener('click', event => {
            const button = event.target.closest?.('.komi-home-storefront [data-dismiss-resume]');
            if (!button || currentView !== 'home') return;
            const {key,entries} = resumeDismissed();
            const id = button.dataset.dismissResume;
            if (!/^[1-9]\d{0,14}$/.test(id)) return;
            entries[id] = Number(button.dataset.progressTime);
            const recent = Object.entries(entries).sort((a,b)=>b[1]-a[1]).slice(0,80);
            try { localStorage.setItem(key, JSON.stringify(Object.fromEntries(recent))); } catch {}
            render();
            document.querySelector('.stream-dismiss, #home-recent-rail a')?.focus({preventScroll:true});
        });
        function komiHomeResumeContext() {
            return {currentUser,progress:komiEpisodeProgress, dismissed:resumeDismissed().entries,
                guestProgress:komiSessionResolved || !_supabase ? komiGuestProgress : null,
                resumeReady:Boolean(currentUser?.authUserId &&
                    komiHomeCatalogReady && komiResumeReadyUid === currentUser.authUserId),
                resumePreview:komiResumePreview};
        }
        function render() {
            // Cancel obsolete winter art before deferred route CSS/modules
            // can leave the previous shelf mounted for another frame.
            window.KomiHomeDiscovery?.setWinterRouteActive?.(currentView === 'home');
            if (currentView === 'home') {
                const watchEntryId = document.querySelector('meta[name="komi-watch-entry-id"]')?.content;
                // The direct player has its own surface and metadata. Do not lay
                // out a hidden homepage/skeleton on startup or session restore.
                if (watchEntryId && location.pathname === '/anime/' + watchEntryId) return;
            }
            if (currentView !== 'home' || currentUser?.authUserId) komiStartCatalogFromHomeFeed?.();
            if (currentView !== 'shop' || currentUser?.authUserId) komiStartCatalogAfterShop?.();
            if (currentView !== 'shop') window.komiRestoreShopDeferredStyles?.();
            if (currentView !== 'profile' || profileTargetUser || currentUser?.authUserId) komiStartCatalogFromGuestProfile?.();
            if (currentUser?.authUserId || (!['catalog','shop'].includes(currentView) &&
                !(currentView==='home' && komiDirectHomeEntry))) komiBindPremiumClient();
            if (currentView !== 'catalog') {
                komiStartCatalogFromSeed?.();
                window.komiActivateCatalogExtensions?.();
            }
            window.komiActivateRouteStyles?.(currentView);
            const requestedView = currentView;
            if (requestedView !== 'home') window.komiActivateHomeBaseStyles?.();
            if (window.komiWaitForCatalogModules?.(requestedView, () => {
                if (currentView === requestedView) render();
            })) return;
            const container = document.getElementById('mainContainer');
            const home = currentView === 'home' && container?.querySelector(':scope > .komi-home-discovery');
            const homeAwaitingFreshShelf = home && !home.querySelector(
                ':scope > .komi-home-updated:not([data-komi-fresh-placeholder])'
            );
            const initialHomeScrollY = homeAwaitingFreshShelf ? komiHomeScrollY : undefined;
            window.KomiCardStatus?.schedule();
            komiRefreshSearchListStatuses();
            window.KomiPageMeta?.sync(currentView);
            window.KomiMobileNav?.syncSelectedTabs();
            renderHeaderUser();
            if (!container) return;
            if (currentView !== 'catalog') komiCatalogFocusPending = false;

            if (currentView === 'home') {
                // Before Supabase resolves the account, preserve the SEO first
                // paint. Do not briefly render an anonymous home that is then
                // replaced with the user's authenticated watch history.
                if (_supabase && !komiSessionResolved && !komiHomePreviewCatalog && !komiHomeCatalogReady) {
                    if (container.querySelector('[data-komi-ssr-catalog]'))
                        container.innerHTML = komiCatalogLoadingMarkup();
                    if (!container.querySelector('.komi-seo-card') &&
                        komiSeoFirstPaintMarkup.includes('komi-seo-card'))
                        container.innerHTML = komiSeoFirstPaintMarkup;
                    return;
                }
                if (!komiHomeCatalogReady && !komiHomePreviewCatalog) {
                    // Keep crawlable, real card links visible until the live catalog is ready.
                    if (container.querySelector('.komi-seo-card') &&
                        !container.querySelector('[data-komi-ssr-catalog]')) return;
                    if (komiSeoFirstPaintMarkup.includes('komi-seo-card')) {
                        container.innerHTML = komiSeoFirstPaintMarkup;
                        return;
                    }
                    clearInterval(slideInterval);
                    container.innerHTML = catalogInitialLoadFailed
                        ? '<section class="komi-catalog-empty" role="status"><strong>Не удалось загрузить каталог</strong><button class="komi-catalog-clear" data-komi-onclick="loadDataFromCloud(); render()">Повторить загрузку</button></section>'
                        : komiCatalogLoadingMarkup();
                    return;
                }
                // New home layout only consumes existing DB-loaded data and handlers.
                // The server and the browser share this editorial home layout.
                if (window.KomiHomeDiscovery) {
                    const previousHero = container.querySelector('.komi-home-hero');
                    const previousOwner = previousHero?.dataset.komiOwner || '';
                    const heroOwner = currentUser?.authUserId || '';
                    // Compare render inputs, not the live DOM: artwork and descriptions
                    // are enriched asynchronously, and carousel selection is local state.
                    const heroSignature = hero => JSON.stringify([...hero.querySelectorAll('.hero-slide')].map(slide => [
                        slide.dataset.komiAnimeId, slide.dataset.komiPromo || '', slide.dataset.komiHeroSaved,
                        slide.dataset.komiHeroBanner || '', slide.dataset.komiHeroVideo || '',
                        slide.dataset.komiHeroStill || '',
                        slide.querySelector('.komi-hub-hero-art')?.dataset.posterDirect || '',
                        slide.querySelector('.komi-hub-title-text')?.textContent || '',
                        slide.querySelector('.hero-meta')?.textContent || '',
                        slide.querySelector('.komi-hub-genres')?.textContent || '',
                        slide.querySelector('.komi-hub-play')?.getAttribute('href') || '',
                        slide.querySelector('.komi-hub-info')?.getAttribute('href') || '',
                        slide.querySelector('.stream-plan')?.getAttribute('aria-label') || ''
                    ]));
                    const homeAnimeList = komiHomeCatalogReady ? animeList : komiHomePreviewCatalog;
                    const resumeContext = komiHomeResumeContext();
                    resumeContext.resumeItems = window.KomiHomeDiscovery.recentProgress?.(resumeContext, homeAnimeList);
                    const homeMarkup = window.KomiHomeDiscovery.render({
                        animeList:homeAnimeList,
                        guest:!currentUser?.authUserId,
                        catalogRevision: komiCatalogRevision,
                        freezePublic:true,
                        publicReady:komiHomeHasSavedPreview || komiHomeCatalogReady || catalogInitialLoadFailed,
                        recentReady:komiHomeCatalogReady || Boolean(komiHomeFeed),
                        scheduleReady:komiHomeCatalogReady || Boolean(komiHomeFeed),
                        scheduleAnimeList:!komiHomeCatalogReady ? komiHomeFeed?.calendar : null,
                        catalogFailed:catalogInitialLoadFailed,
                        ...resumeContext,
                        statuses: currentUser?.authUserId ? (userAnimeStatuses[currentUser.username] || {}) : {},
                        currentSlideIndex, renderCard, year:komiAnimeYear, playable:komiCatalogPlayable,
                        type:komiCatalogType, artwork:animeArtwork,
                        posterSource:anime => window.komiHomePosterSource?.(anime) || komiCardPosterSource(anime.poster || anime.banner),
                        describe:cleanAnimeDescriptionText,
                        genres:() => window.KomiGenreMoods.pills(),
                        quickCollections:Object.entries(komiCollections),
                        selection:homeSelection,
                        matchesSelection:komiInCollection,
                        selectedDay:container.querySelector('#komiHomeUpcoming')?.dataset.selectedDay,
                        schedule:komiExternalCalendar,
                        scheduleLoading:komiCalendarLoading,
                        scheduleError:komiCalendarError
                    });
                    // Repeated session/folder/notification refreshes must not destroy
                    // loaded images, carousel focus or the user's scroll position.
                    if (komiLastHomeMarkup === homeMarkup && home) {
                        // An account with no saved state may have exactly the same
                        // markup as the guest. Hand off the widget owner without
                        // replacing the already decoded public Hero artwork.
                        if (home.dataset.komiHomeOwner !== heroOwner) {
                            home.dataset.komiHomeOwner = heroOwner;
                            if (previousHero) previousHero.dataset.komiOwner = heroOwner;
                        }
                        return;
                    }
                    if (!komiHomeHeroMayPaint(homeMarkup, container)) return;
                    komiStartupHomeCommitted = true;
                    komiLastHomeMarkup = homeMarkup;
                    const template = document.createElement('template');
                    template.innerHTML = homeMarkup;
                    const preparedHome = template.content.firstElementChild;
                    const renderedHero = preparedHome?.querySelector(':scope > .komi-home-hero');
                    const signature = renderedHero ? heroSignature(renderedHero) : '';
                    const beforeFresh = window.KomiHomeDiscovery.beforeFreshShelf?.(container, homeMarkup, initialHomeScrollY);
                    const bootHeroWasPending = Boolean(container.querySelector(':scope > [data-komi-boot-preview]'));
                    const adoptedBootHero = previousHero?.komiHomeHeroRender?.signature !== signature &&
                        window.KomiHomeDiscovery.adoptBootHero?.(container, renderedHero, heroOwner);
                    if (adoptedBootHero && previousHero)
                        previousHero.komiHomeHeroRender = {signature};
                    const previousRender = previousHero?.komiHomeHeroRender;
                    const retainHero = Boolean(window.KomiHomeDiscovery.patch && previousRender &&
                        (adoptedBootHero || previousOwner === heroOwner) && signature && previousRender.signature === signature);
                    // Pass the inert tree through instead of parsing the page twice.
                    // Reuse the live Hero, including its decoded image and enriched text.
                    if (window.KomiHomeDiscovery.patch)
                        window.KomiHomeDiscovery.patch(container, homeMarkup, heroOwner, {
                            retainPublic:true, beforeFresh, preparedHome,
                            retainedHero:retainHero ? previousHero : null
                        });
                    else container.innerHTML = homeMarkup;
                    const nextHero = container.querySelector('.komi-home-hero');
                    if (nextHero) {
                        nextHero.dataset.komiOwner = heroOwner;
                        nextHero.komiHomeHeroRender = retainHero && nextHero === previousHero
                            ? previousRender : {signature};
                    }
                    window.KomiHomeDiscovery.afterRender(container, komiLoadHomeReleaseStill);
                    window.KomiHomeDiscovery.syncHeroResume?.(container, resumeContext.resumeItems?.[0]);
                    window.KomiHomeDiscovery.syncSelection?.(container, homeSelection);
                    window.KomiHomeDiscovery.syncGenreSelection?.(container,catalogFilterGenre);
                    window.KomiHomeHoverPreview?.setItems(komiHomeCatalogReady ? animeList : komiHomePreviewCatalog);
                    if (!nextHero || nextHero !== previousHero || (adoptedBootHero && bootHeroWasPending)) startHeroAutoSlide();
                    return;
                }
                // Keep the same public first paint if the enhanced home script fails.
                // Do not fall back to the retired slider and card templates.
                if (!container.querySelector('.komi-home-hero, [data-komi-boot-preview]'))
                    container.innerHTML = '<section class="komi-catalog-empty"><h1>KomiAnime</h1><p>Главная не загрузилась.</p><a href="/catalog">Открыть каталог</a></section>';
                return;
            } else if (currentView === 'catalog') {
                if (slideInterval) clearInterval(slideInterval);
                const defaultBrowse = komiCatalogIsDefaultBrowse();
                const orderedSeed = container.querySelector('[data-komi-ordered-catalog]');
                const hasFirstPage = defaultBrowse && (komiCatalogFirstCards || orderedSeed);
                const seedMore = Boolean(hasFirstPage && !komiHomeCatalogReady && !catalogInitialLoadFailed);
                if (!catalogInitialLoadComplete && !hasFirstPage) {
                    // Keep usable server-rendered links until the same public
                    // catalog has loaded. Filtered routes need their own state.
                    if (!catalogInitialLoadFailed && !location.search &&
                        container.querySelector('[data-komi-ssr-catalog]')) return;
                    container.innerHTML = catalogInitialLoadFailed
                      ? '<section id="catalog" class="komi-catalog-empty" role="status"><h1>Не удалось загрузить каталог</h1><button class="komi-catalog-clear" data-komi-onclick="loadDataFromCloud()">Повторить загрузку</button></section>'
                      : komiCatalogLoadingMarkup();
                    return;
                }
                const genres = ['Все', ...availableGenresList];
                const catalogReady=komiHomeCatalogReady&&!catalogInitialLoadFailed;
                const dubCoverage=komiCatalogDubCoverage();
                const years = ['Все', ...[...new Set((catalogReady?animeList.map(a=>komiAnimeYear(a)):[]).concat(catalogFilterYear==='Все'?[]:[catalogFilterYear]).filter(Boolean))].sort((a,b)=>Number(b)-Number(a))];
                const types = ['Все', 'Сериал', 'Фильм', 'OVA', 'ONA', 'Special'];

                const filtered = komiCatalogFiltered();
                if(catalogReady&&komiCatalogRestorePending){
                    const saved=komiCatalogSavedPosition();
                    const index=saved?.anchor?filtered.findIndex(item=>String(item.id)===saved.anchor):-1;
                    if(index>=0)catalogVisibleCount=Math.max(catalogVisibleCount,Math.ceil((index+1)/komiCatalogPageSize())*komiCatalogPageSize());
                }
                const categories = Object.entries(komiCatalogCategories);
                const quickCategories = [['recent',komiCollections.recent],['short','До 13 сер. · 7+'],
                    ...categories.filter(([key]) => !['all','movies'].includes(key) && ['ongoing','announced',catalogCategory].includes(key))];
                const selectedQuickCategory = ['recent','short'].includes(catalogCollection) ? catalogCollection : catalogCategory;
                const quickGenres = ['Экшен','Романтика','Фэнтези','Комедия'].filter(genre => availableGenresList.includes(genre));
                const activeFilters = komiActiveCatalogFilters();
                const filterCount = activeFilters.length;
                const activeControl = document.activeElement?.closest('#catalog :is(button,select,input)');
                const activeControlId = activeControl?.id;
                const activeCategory = activeControl?.dataset.komiCategory;
                const activeGenre = activeControl?.dataset.komiChipGenre;
                const previousChips = container.querySelector('.komi-catalog-quick-chips');
                // The empty SSR rail cannot have been scrolled. Avoid flushing
                // layout just to read zero while its real controls are built.
                const chipsScroll = previousChips?.hasChildNodes() ? previousChips.scrollLeft : 0;
                const searchPreviouslyFocused = document.activeElement?.id === 'komiCatalogSearchInput';
                const previousSearchCaret = searchPreviouslyFocused
                    ? document.activeElement.selectionStart : null;

                // A returning visitor may load an older IndexedDB snapshot
                // first. Keep the ranked server cards until the live scan wins.
                const keepOrderedSeed = orderedSeed && !komiCatalogDubsLive && defaultBrowse;
                const oldGrid = container.querySelector('.komi-catalog-card-grid');
                const filterKey = JSON.stringify([catalogCollection,catalogCategory,catalogFilterGenre,catalogFilterYear,
                    catalogYearFrom,catalogYearTo,catalogReleaseStatus,catalogAgeRating,
                    catalogFilterType,catalogDubLanguage,catalogSort,komiHideWatched]);
                const previousFilter = oldGrid?.dataset.komiFilterKey;
                const transition = previousFilter && previousFilter !== filterKey
                    ? window.KomiCatalogMotion?.capture(container, oldGrid) : null;
                const activeCard = document.activeElement;
                const focusedCardId = oldGrid?.contains(activeCard) && activeCard.matches('a.komi-discovery-card')
                    ? activeCard.closest('[data-komi-anime-id]')?.dataset.komiAnimeId : null;
                const catalogMarkup = `
                    <section class="komi-hub-catalog-toolbar komi-catalog-v6" id="catalog" aria-labelledby="komiFullCatalogTitle">
                        <div class="komi-journey-catalog-title"><h1 id="komiFullCatalogTitle">Каталог аниме</h1>
                          <div class="komi-catalog-title-controls"><button type="button" class="komi-journey-random" data-komi-click="random" aria-label="Выбери за меня" title="Выбери за меня"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h3c5 0 7 12 12 12h3m-4-4 4 4-4 4M3 18h3c2 0 4-2 5-5m3-5c1-1 2-2 4-2h3m-4-4 4 4-4 4"/></svg><span>Выбери за меня</span></button>
                          <div class="komi-catalog-view-switch" role="group" aria-label="Вид каталога">
                            <button type="button" data-komi-catalog-view="cards" title="Карточки" aria-label="Карточки" aria-pressed="${catalogViewMode==='cards'}"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></svg><span>Карточки</span></button>
                            <button type="button" data-komi-catalog-view="compact" title="Компактный список" aria-label="Компактный список" aria-pressed="${catalogViewMode==='compact'}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h2m4 0h10M4 12h2m4 0h10M4 18h2m4 0h10"/></svg><span>Компактный список</span></button>
                          </div></div></div>
                        <div class="komi-catalog-search">
                          <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"></circle><path d="m16 16 5 5"></path></svg>
                          <input id="komiCatalogSearchInput" type="search" value="${escapeFriendHtml(catalogSearchQuery)}" placeholder="Название аниме" aria-label="Поиск аниме" aria-describedby="komiCatalogSearchStatus" data-komi-oninput="komiUpdateCatalogQuery(this.value)" autocomplete="off" spellcheck="false" maxlength="120">
                          <button type="button" id="komiCatalogClearSearch" class="komi-catalog-search-clear" aria-label="Очистить поиск" ${catalogSearchQuery?'':'hidden'}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"></path></svg></button>
                        </div>
                        <div class="komi-a11y-text" id="komiCatalogSearchStatus" role="status">${catalogSearchQuery ? komiCatalogSearchProgress() : ''}</div>
                        <button type="button" id="komiCatalogMobileFilters" class="komi-mobile-filter-trigger" aria-haspopup="dialog" aria-controls="komiMobileSheet" ${catalogReady||hasFirstPage?'':'disabled'}>Фильтры <span class="komi-catalog-filter-count">${filterCount}</span></button>
                        <div class="komi-journey-active-filters" ${filterCount ? '' : 'hidden'}>
                          ${activeFilters.map(([key,label]) => '<button type="button" data-komi-clear-filter="'+key+'"'+(key==='genre'?' data-komi-click="remove-genre"':'')+' aria-label="Снять фильтр: '+escapeFriendHtml(label)+'">'+escapeFriendHtml(label)+' <span aria-hidden="true">×</span></button>').join('')}
                          <button type="button" id="komiCatalogResetFilters" class="komi-catalog-clear" data-komi-onclick="komiResetCatalogFilters()">Сбросить фильтры</button>
                        </div>
                        <div class="komi-catalog-quick-chips" role="group" aria-label="Быстрые фильтры">
                            ${komiCatalogPresets.map(([key,label])=>`<button type="button" data-komi-preset="${key}" aria-pressed="${komiCatalogPresetActive(key)}">${label}</button>`).join('')}
                            ${quickCategories.map(([key,label]) => `<button type="button" data-komi-category="${key}" data-komi-onclick="komiChooseCatalogCategory(this.dataset.komiCategory)" aria-pressed="${selectedQuickCategory === key}">${selectedQuickCategory === key ? '<span class="komi-filter-pill" data-komi-filter-pill="category" aria-hidden="true"></span>' : ''}${label}</button>`).join('')}
                            ${quickGenres.map(genre => `<button type="button" data-komi-chip-genre="${escapeFriendHtml(genre)}" aria-pressed="${catalogFilterGenre === genre}">${catalogFilterGenre === genre ? '<span class="komi-filter-pill" data-komi-filter-pill="genre" aria-hidden="true"></span>' : ''}${escapeFriendHtml(genre)}</button>`).join('')}
                        </div>
                        <div class="komi-catalog-basic" role="group" aria-label="Фильтры каталога">
                            <div class="form-group"><label for="komiCatalogGenre">Жанр</label>
                              <select id="komiCatalogGenre" class="form-control" data-komi-advanced-filter="genre">
                                ${genres.map(g => `<option value="${escapeFriendHtml(g)}" ${catalogFilterGenre===g?'selected':''}>${g === 'Все' ? 'Все жанры' : escapeFriendHtml(g)}</option>`).join('')}
                              </select></div>
                            <div class="form-group"><label for="komiCatalogYear">Год</label>
                              <select id="komiCatalogYear" class="form-control" data-komi-advanced-filter="year" ${catalogReady?'':'disabled'}>
                                ${years.map(y => `<option value="${y}" ${catalogFilterYear===y?'selected':''}>${y === 'Все' ? 'Все годы' : y}</option>`).join('')}
                              </select></div>
                            <div class="form-group"><label for="komiCatalogSort">Сортировка</label>
                              <select id="komiCatalogSort" class="form-control" data-komi-advanced-filter="sort">
                                ${komiCatalogOptions(komiCatalogSorts,catalogSort)}
                              </select></div>
                            <button type="button" id="komiCatalogMoreFilters" data-komi-more-filters aria-controls="komiCatalogAdvanced" aria-expanded="${komiShowAdvancedFilters}"><svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round"><path d="M3 5h18l-7 8v6l-4 2v-8z"/></svg>Все фильтры <span>${filterCount}</span></button>
                        </div>
                        <div class="komi-catalog-advanced" id="komiCatalogAdvanced" ${komiShowAdvancedFilters?'':'hidden'}>
                          <div class="catalog-filters-box" role="group" aria-label="Дополнительные фильтры">
                            <div class="form-group"><label for="komiCatalogType">Тип</label>
                              <select id="komiCatalogType" class="form-control" data-komi-advanced-filter="type">
                                ${types.map(t => `<option value="${t}" ${catalogFilterType===t?'selected':''}>${t === 'Все' ? 'Любой тип' : t}</option>`).join('')}
                              </select></div>
                            <fieldset class="form-group komi-catalog-range"><legend>Диапазон лет</legend><div>
                              <input id="komiCatalogYearFrom" class="form-control" type="number" min="1900" max="2099" inputmode="numeric" aria-label="Год от" placeholder="От" value="${catalogYearFrom}" data-komi-advanced-filter="yearFrom">
                              <input id="komiCatalogYearTo" class="form-control" type="number" min="1900" max="2099" inputmode="numeric" aria-label="Год до" placeholder="До" value="${catalogYearTo}" data-komi-advanced-filter="yearTo">
                            </div></fieldset>
                            <div class="form-group"><label for="komiCatalogReleaseStatus">Статус выхода</label>
                              <select id="komiCatalogReleaseStatus" class="form-control" data-komi-advanced-filter="status">${komiCatalogOptions(komiReleaseStatuses,catalogReleaseStatus)}</select></div>
                            <div class="form-group"><label for="komiCatalogAgeRating">Возрастной рейтинг</label>
                              <select id="komiCatalogAgeRating" class="form-control" data-komi-advanced-filter="age">${komiCatalogOptions(komiAgeRatings,catalogAgeRating)}</select></div>
                            <div class="form-group"><label for="komiCatalogAudio">Язык озвучки</label>
                              <select id="komiCatalogAudio" class="form-control" data-komi-advanced-filter="audio" aria-describedby="komiCatalogAudioHelp" ${dubCoverage.ready&&(dubCoverage.available||catalogDubLanguage)?'':'disabled'}>
                                <option value="">Любая озвучка</option>
                                ${Object.entries(komiDubLabels).map(([key,label])=>'<option value="'+key+'"'+(key===catalogDubLanguage?' selected':'')+(dubCoverage.available&komiDubMasks[key]?'':' disabled')+'>'+label+(dubCoverage.ready&&!(dubCoverage.available&komiDubMasks[key])?' · не подтверждена':'')+'</option>').join('')}
                              </select><small id="komiCatalogAudioHelp">${komiCatalogDubStatus(dubCoverage)}</small></div>
                            <div class="form-group"><label for="komiCatalogCategory">Доступность</label><select id="komiCatalogCategory" class="form-control" data-komi-advanced-filter="category">${categories.map(([key,label])=>'<option value="'+key+'"'+(catalogCategory===key?' selected':'')+'>'+label+'</option>').join('')}</select></div>
                          </div>
                          ${currentUser?.authUserId ? `<label class="komi-catalog-hide-switch" for="komiHideWatched"><input id="komiHideWatched" type="checkbox" ${komiHideWatched?'checked':''} data-komi-onchange="komiToggleHiddenWatched(this.checked)"><span>Скрыть просмотренное и брошенное</span></label>` : ''}
                        </div>
                    </section>
                    <div class="komi-catalog-status"><span class="komi-catalog-count" id="komiCatalogCount" role="status">${komiCatalogCountText(filtered.length)}</span>
                      ${hasFirstPage && catalogInitialLoadFailed ? '<button type="button" class="komi-catalog-clear" data-komi-onclick="loadDataFromCloud()">Повторить загрузку</button>' : ''}</div>
                    <div class="komi-catalog-card-grid" id="komiCatalogGrid"${komiCatalogGridIsPending()?' aria-busy="true"':''}>
                      ${keepOrderedSeed ? '' : filtered.length === 0 ? komiCatalogEmptyMarkup() : filtered.slice(0, catalogVisibleCount).map(renderKomiCatalogCard).join('')}
                    </div>
                    <div id="komiCatalogMore" style="display:${seedMore || !keepOrderedSeed && catalogReady && filtered.length > catalogVisibleCount ? 'flex' : 'none'};justify-content:center;margin:24px 0;">
                      ${seedMore ? '<button class="btn-glow" data-komi-onclick="showMoreCatalog()">Показать ещё</button>' : filtered.length > catalogVisibleCount ? `<button class="btn-glow" data-komi-onclick="showMoreCatalog()">Показать ещё · ${Math.min(catalogVisibleCount, filtered.length)} из ${filtered.length}</button>` : ''}
                    </div>
                `;
                if (keepOrderedSeed) {
                    // Only update the chrome while the scan is still partial.
                    // The SSR rows are already in final sort order.
                    const next = document.createElement('template');
                    next.innerHTML = catalogMarkup;
                    orderedSeed.id = 'komiCatalogGrid';
                    if (komiCatalogGridIsPending()) orderedSeed.setAttribute('aria-busy','true');
                    else orderedSeed.removeAttribute('aria-busy');
                    const nextNodes = [...next.content.childNodes];
                    const divider = nextNodes.indexOf(next.content.querySelector('#komiCatalogGrid'));
                    for (const child of [...container.childNodes]) if (child!==orderedSeed) child.remove();
                    // Leave the live grid in place: moving it into template
                    // content resets the image's decoded state in Chromium.
                    orderedSeed.before(...nextNodes.slice(0,divider));
                    orderedSeed.after(...nextNodes.slice(divider+1));
                } else if (oldGrid?.querySelector('[data-komi-anime-id] img')) {
                    const next = document.createElement('template');
                    next.innerHTML = catalogMarkup;
                    const incoming = document.adoptNode(next.content);
                    const incomingGrid = incoming.querySelector('#komiCatalogGrid');
                    if (orderedSeed && defaultBrowse && window.komiHydrateOrderedCatalog?.(orderedSeed, incomingGrid)) {
                        const nodes = [...incoming.childNodes];
                        const divider = nodes.indexOf(incomingGrid);
                        for (const child of [...container.childNodes]) if (child!==orderedSeed) child.remove();
                        orderedSeed.before(...nodes.slice(0,divider));
                        orderedSeed.after(...nodes.slice(divider+1));
                    } else {
                        window.komiRetainCatalogPosters?.(oldGrid, incomingGrid);
                        container.replaceChildren(incoming);
                    }
                } else {
                    container.innerHTML = catalogMarkup;
                }
                if (focusedCardId && document.activeElement === document.body)
                    [...container.querySelectorAll('#komiCatalogGrid [data-komi-anime-id]')]
                        .find(card => card.dataset.komiAnimeId === focusedCardId)
                        ?.querySelector('a.komi-discovery-card')?.focus({preventScroll:true});
                komiPrioritizeCatalogLead(container.querySelector('#komiCatalogGrid'));
                window.komiObserveCatalogPosters?.(container);
                komiWarmNextCatalogPosters(document.getElementById('komiCatalogMore'),filtered);
                // Keep controls and the scrollable shortcut row stable through rerenders.
                const chips = container.querySelector('.komi-catalog-quick-chips');
                if (chips && chipsScroll) chips.scrollLeft = chipsScroll;
                const nextGrid = container.querySelector('#komiCatalogGrid');
                if (nextGrid) nextGrid.dataset.komiFilterKey = filterKey;
                komiPaintCatalogView();
                if (transition) window.KomiCatalogMotion.play(container, nextGrid, transition);
                if (!searchPreviouslyFocused && !komiCatalogFocusPending) {
                    const nextControl = activeControlId ? document.getElementById(activeControlId) :
                        [...(chips?.children || [])].find(button =>
                            activeCategory ? button.dataset.komiCategory === activeCategory :
                            activeGenre && button.dataset.komiChipGenre === activeGenre);
                    if (nextControl?.getClientRects().length) nextControl.focus({preventScroll:true});
                    else if (activeGenre || activeCategory)
                        chips?.querySelector('[aria-pressed="true"]')?.focus({preventScroll:true});
                }
                const catalogField = document.getElementById('komiCatalogSearchInput');
                const clearCatalogSearch = () => {
                    if (!catalogField) return;
                    catalogField.value = '';
                    komiUpdateCatalogQuery('');
                    catalogField.focus({preventScroll:true});
                };
                document.getElementById('komiCatalogClearSearch')?.addEventListener('click',clearCatalogSearch);
                catalogField?.addEventListener('keydown',event=>{
                    if (event.key === 'Escape' && catalogField.value && !event.isComposing) {
                        event.preventDefault(); clearCatalogSearch();
                    }
                });
                if (komiCatalogFocusPending || searchPreviouslyFocused) {
                    const nextSearch = document.getElementById('komiCatalogSearchInput');
                    if (nextSearch) {
                        nextSearch.focus({preventScroll: !komiCatalogFocusPending});
                        if (Number.isInteger(previousSearchCaret))
                            nextSearch.setSelectionRange(previousSearchCaret, previousSearchCaret);
                        komiCatalogFocusPending = false;
                    }
                }
                komiRestoreCatalogPosition();
            } else if (currentView === 'schedule') {
                renderKomiScheduleView();
                if (!komiCalendarLoading && !komiCalendarLastFetch) void loadKomiEpisodeSchedule();
            } else if (currentView === 'partners') {
                container.innerHTML = `
                    <section class="komi-partners-page" aria-labelledby="komiPartnersTitle">
                        <div class="komi-partners-hero">
                            <span class="komi-partners-eyebrow">KomiAnime</span>
                            <h1 id="komiPartnersTitle">Партнёры Komi Anime</h1>
                            <p>Здесь собраны авторы, с которыми мы сотрудничаем.</p>
                        </div>
                        <div class="komi-partners-grid">
                            <article class="komi-partners-panel">
                                <span class="komi-partners-symbol" aria-hidden="true">◇</span>
                                <h2>Наши партнёры</h2>
                                <p>Наши партнёры в TikTok.</p>
                                <ul class="komi-partner-list">
                                    <li>
                                        <a class="komi-partner-card" href="https://www.tiktok.com/@vidciten" target="_blank" rel="noopener noreferrer" aria-label="TikTok-партнёр vidci10, @vidciten — открыть профиль в новой вкладке">
                                            <span class="komi-partner-card-top"><span class="komi-partner-platform">TikTok</span><span class="komi-partner-status">Партнёр</span></span>
                                            <span class="komi-partner-card-body">
                                                <img class="komi-partner-avatar-photo" src="/assets/partners/vidci10-verified.jpg" alt="Аватар vidci10 — серый кот" width="76" height="76" loading="lazy" decoding="async">
                                                <span class="komi-partner-card-name"><strong>vidci10</strong><small>@vidciten</small></span>
                                            </span>
                                            <span class="komi-partner-card-cta">Открыть TikTok <span aria-hidden="true">↗</span></span>
                                        </a>
                                    </li>
                                    <li>
                                        <a class="komi-partner-card" href="https://www.tiktok.com/@kirill_sumy11" target="_blank" rel="noopener noreferrer" aria-label="TikTok-партнёр Kirill_Sumy11, @kirill_sumy11 — открыть профиль в новой вкладке">
                                            <span class="komi-partner-card-top"><span class="komi-partner-platform">TikTok</span><span class="komi-partner-status">Партнёр</span></span>
                                            <span class="komi-partner-card-body">
                                                <img class="komi-partner-avatar-photo" src="/assets/partners/kirill-sumy11.webp" alt="Аватар Kirill_Sumy11" width="76" height="76" loading="lazy" decoding="async">
                                                <span class="komi-partner-card-name"><strong>Kirill_Sumy11</strong><small>@kirill_sumy11</small></span>
                                            </span>
                                            <span class="komi-partner-card-cta">Открыть TikTok <span aria-hidden="true">↗</span></span>
                                        </a>
                                    </li>
                                </ul>
                            </article>
                            <article class="komi-partners-panel">
                                <span class="komi-partners-symbol" aria-hidden="true"><svg class="komi-ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><use href="/assets/navigation-icons.svg#sparkles"/></svg></span>
                                <h2>Сотрудничество</h2>
                                <p>Хочешь предложить сотрудничество? Напиши нам в Telegram.</p>
                                <div class="komi-partners-actions">
                                    <a href="https://t.me/+X9yUQPEBldo2MzNi" target="_blank" rel="noopener noreferrer">Наш Telegram</a>
                                    <a href="https://www.tiktok.com/@komi_animeofficial" target="_blank" rel="noopener noreferrer">Наш TikTok</a>
                                </div>
                            </article>
                        </div>
                    </section>`;
            } else if (currentView === 'mine') {
                const signed = Boolean(currentUser?.authUserId);
                const owner = signed ? currentUser.authUserId : null;
                if (owner !== komiLibraryQueryOwner) { komiLibraryQueryOwner = owner; komiLibraryQuery = ''; }
                const saved = signed ? komiDisplayedAnimeStatuses(currentUser) : {};
                const favorites = signed ? userFavorites[currentUser.username] || {} : {};
                const counts = Object.fromEntries(komiLibraryTabs.map(tab=>[tab,0]));
                for (const status of Object.values(saved)) if (Object.hasOwn(counts,status)) counts[status]++;
                counts['Любимое'] = Object.keys(favorites).length;
                const cards = animeList.filter(anime => komiLibraryTab === 'Любимое' ? favorites[anime.id] : saved[anime.id] === komiLibraryTab);
                const tabs = signed ? '<div class="komi-library-tabs" role="group" aria-label="Статусы просмотра">' +
                    komiLibraryTabs.map(tab=>'<button type="button" data-library-tab="'+tab+'" aria-pressed="'+(tab===komiLibraryTab)+'">'+tab+' <span>'+counts[tab]+'</span></button>').join('')+'</div>' : '';
                container.innerHTML = '<section class="komi-journey-library"><h1>Мои списки</h1>' +
                    '<section id="komiLibraryLists">' + tabs + (signed ? '<label class="komi-library-search"><span>Поиск по списку</span><input id="komiLibrarySearch" type="search" maxlength="120" placeholder="Название аниме" value="'+escapeFriendHtml(komiLibraryQuery)+'"></label><p data-library-empty-search role="status" hidden>По запросу ничего не найдено.</p>' : '') + (cards.length
                        ? '<div class="komi-catalog-card-grid">' + cards.map(anime=>renderCard(anime,{libraryStatus:saved[anime.id] || ''})).join('') + '</div>'
                        : signed && counts[komiLibraryTab] ? '<p>Загружаем сохранённые тайтлы…</p>'
                        : '<div class="library-empty"><svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round"><path d="M6 3h12v18l-6-4-6 4z"/></svg><p>' +
                          (signed ? 'В этом списке пока нет тайтлов. Добавьте аниме из каталога.' : 'Войдите, чтобы сохранять аниме в свой список.') +
                          '</p><a href="/catalog" data-komi-route="catalog">Перейти в каталог</a>') +
                    (signed ? '<button type="button" class="btn-secondary" data-komi-click="open-my-lists">Открыть списки профиля</button>' : '') +
                    (!cards.length && !(signed && counts[komiLibraryTab]) ? '</div>' : '') +
                    '</section>' +
                    (window.KomiHomeDiscovery?.renderResume({currentUser,animeList,progress:komiEpisodeProgress,dismissed:resumeDismissed().entries,
                        guestProgress:komiSessionResolved || !_supabase ? komiGuestProgress : null,
                        resumeReady:signed && komiResumeReadyUid === currentUser.authUserId,
                        resumePreview:komiResumePreview,artwork:animeArtwork}, true) ||
                      '<section><h2>История просмотра</h2><p>Здесь появятся серии, которые вы начали смотреть.</p></section>') +
                    '</section>';
                komiFilterLibrary();
            } else if (currentView === 'shop') {
                if (window.KomiShopEntry) window.KomiShopEntry.render(container);
                else if (typeof renderAniCoinShop === 'function') renderAniCoinShop(container);
            } else if (currentView === 'collection') {
                if (window.KomiCollection?.render) window.KomiCollection.render(container);
                else container.innerHTML = '<section class="kc-page"><h1>Коллекции и паки</h1><p>Не удалось загрузить раздел.</p></section>';
            } else if (currentView === 'premium') {
                if (window.KomiPremium?.renderPage) window.KomiPremium.renderPage(container);
                else container.innerHTML = '<section class="komi-premium-page"><h1>Komi Premium</h1><p>Загрузка раздела Premium…</p></section>';
            } else if (currentView === 'profile') {
                if (slideInterval) clearInterval(slideInterval);
                renderProfileView(container);
            }
        }

        // Fetch only public hero metadata on demand; never download episodes for the carousel.
        window.komiFetchHeroMetadata = async function(id) {
            if (!_supabase || !/^[1-9][0-9]{0,11}$/.test(String(id))) return null;
            const controller = new AbortController();
            const timeout = setTimeout(() => controller.abort(), 4500);
            try {
                const {data,error} = await _supabase.from('anime_catalog')
                    .select('description:data->>desc,still:data->screenshots->>0,banner:data->>banner_url,video:data->>banner_video_url')
                    .eq('shikimori_id',Number(id)).abortSignal(controller.signal).maybeSingle();
                if(error || !data) return null;
                return {description:window.KomiDescription?.hero(id, data.description, {live:true}) || '',still:data.still,banner:data.banner,video:data.video};
            } catch { return null; }
            finally { clearTimeout(timeout); }
        };

        const komiHeroTransitions = new WeakMap();
        function heroTransitionState(slider) {
            if (!komiHeroTransitions.has(slider)) komiHeroTransitions.set(slider, {token:0,pending:null,failed:new Set()});
            return komiHeroTransitions.get(slider);
        }
        function heroNextIndex(items, from, failed) {
            for (let i=1;i<items.length;i++) {
                const index = (from + i) % items.length;
                if (!failed.has(items[index])) return index;
            }
            return -1;
        }
        async function requestHeroSlide(slider, index, manual) {
            const slide = slider.querySelectorAll('.hero-slide')[index];
            if (!slide) return;
            const state = heroTransitionState(slider);
            const token = ++state.token;
            state.pending = index;
            const ready = index === currentSlideIndex || !window.KomiHeroDaily || await window.KomiHeroDaily.prepare(slide);
            if (state.token !== token || !slider.isConnected || document.getElementById('heroSlider') !== slider) return;
            state.pending = null;
            if (!ready) {
                state.failed.add(slide);
                if (manual) startHeroAutoSlide();
                return;
            }
            state.failed.delete(slide);
            if (index !== currentSlideIndex) slide.classList.add('komi-hero-enter');
            currentSlideIndex = index;
            updateHeroSlideView();
            if (manual) window.KomiHeroArt?.selectedSlide?.();
            startHeroAutoSlide();
        }

        function startHeroAutoSlide() {
            if (slideInterval) clearInterval(slideInterval);
            slideInterval = null;
            const slider = document.getElementById('heroSlider');
            window.KomiHeroArt?.syncVideos?.();
            if (!slider) return;
            const slides = [...slider.querySelectorAll('.hero-slide')];
            if (slides.length < 2) return;
            window.KomiMobileMotion?.bindHero(slider,changeSlide);
            const state = heroTransitionState(slider);
            state.progress?.cancel();
            if (window.KomiMobileMotion?.limited()) return;
            const image = slider.querySelector('.hero-slide.active .komi-hub-hero-art');
            let elapsed = 0, last = performance.now(), warmed = null;
            const duration = 7000;
            const meter = slider.querySelector('.hero-dot.active .komi-hero-meter');
            const progress = state.progress = meter?.animate?.(
                [{transform:'scaleX(0)'},{transform:'scaleX(1)'}], {duration,fill:'both'});
            if (progress) {
                progress.pause();
                progress.currentTime = 0;
            }
            function tick() {
                const now = performance.now();
                const delta = Math.min(250, Math.max(0, now - last));
                last = now;
                if (!slider.isConnected) {
                    progress?.cancel();
                    clearInterval(slideInterval);
                    slideInterval = null;
                    window.KomiHeroArt?.syncVideos?.();
                    return;
                }
                const paused = window.KomiHeroArt?.isPaused
                    ? window.KomiHeroArt.isPaused(slider,false)
                    : document.hidden || slider.matches(':hover, :focus-within') ||
                      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
                const connection = navigator.connection;
                // The meter uses the browser's animation clock and pauses under the same conditions as autoplay.
                if (paused || document.readyState !== 'complete' || (!komiHomeCatalogReady && !komiHomeFeed) ||
                    connection?.saveData || /(^|-)2g$/.test(connection?.effectiveType || '') ||
                    (image && !image.complete) || state.pending !== null || slider.dataset?.komiSwipe) {
                    if (progress?.playState === 'running') progress.pause();
                    return;
                }
                const next = heroNextIndex(slides,currentSlideIndex,state.failed);
                if (next < 0) {
                    if (progress?.playState === 'running') progress.pause();
                    return;
                }
                if (progress?.playState === 'paused') progress.play();
                elapsed = progress ? (Number(progress.currentTime) || 0) : elapsed + delta;
                if (elapsed >= 1000 && warmed !== next && window.KomiHeroDaily?.imageIsReal(image)) {
                    warmed = next;
                    void window.KomiHeroDaily.prepare(slides[next]);
                }
                if (elapsed >= duration) {
                    elapsed = 0;
                    void requestHeroSlide(slider,next,false);
                }
            }
            slideInterval = setInterval(tick, 100);
            tick();
        }

        function changeSlide(direction) {
            const slider = document.getElementById('heroSlider');
            const maxSlides = slider ? slider.querySelectorAll('.hero-slide').length : 0;
            if (!maxSlides) return;
            const from = heroTransitionState(slider).pending ?? currentSlideIndex;
            void requestHeroSlide(slider,(from + direction + maxSlides) % maxSlides,true);
        }

        function setSlide(index) {
            const slider = document.getElementById('heroSlider');
            const maxSlides = slider ? slider.querySelectorAll('.hero-slide').length : 0;
            if (!maxSlides || !Number.isInteger(index) || index < 0 || index >= maxSlides) return;
            void requestHeroSlide(slider,index,true);
        }

        function updateHeroSlideView() {
            const slider = document.getElementById('heroSlider');
            if (!slider) return;
            const slides = slider.querySelectorAll('.hero-slide');
            const dots = slider.querySelectorAll('.hero-dot');
            if (!slides.length) return;
            currentSlideIndex = ((currentSlideIndex % slides.length) + slides.length) % slides.length;
            slides.forEach((slide, idx) => {
                const active = idx === currentSlideIndex;
                // Keep both sides of a real transition eligible for layout;
                // untouched inactive slides need no initial layout on mobile.
                if (active || slide.classList.contains('active')) slide.dataset.komiHeroVisited = '';
                slide.classList.toggle('active', active);
                if (!active) slide.classList.remove('komi-hero-enter');
                slide.setAttribute('aria-hidden', String(!active));
                slide.inert = !active;
                const artwork = slide.querySelector('img.komi-hub-hero-art');
                if (active && artwork) {
                    artwork.loading = 'eager';
                    artwork.setAttribute('fetchpriority','high');
                    const source = artwork.dataset.komiHeroDeferredSrc;
                    delete artwork.dataset.komiHeroDeferredSrc;
                    if (source && artwork.getAttribute('src') !== source) artwork.src = source;
                } else if (artwork?.getAttribute('fetchpriority') === 'high') {
                    artwork.removeAttribute('fetchpriority');
                    artwork.loading = 'lazy';
                }
            });
            // HD artwork for mobile is needed only when its slide becomes visible.
            window.KomiHeroArt?.scan?.();
            dots.forEach((dot, idx) => {
                const active = idx === currentSlideIndex;
                dot.classList.toggle('active', active);
                dot.setAttribute('aria-pressed', String(active));
            });
            const counter = slider.querySelector('[data-komi-hero-counter]');
            if (counter) counter.textContent = String(currentSlideIndex + 1).padStart(2,'0') + ' / ' + String(slides.length).padStart(2,'0');
            window.dispatchEvent(new Event('komi:hero-slide-change'));
        }
        window.addEventListener('komi:motion-preference',startHeroAutoSlide);

        function updateProfileCollectionSearch(input) {
            profileCollectionSearchQuery = input.value;
            const start = input.selectionStart, end = input.selectionEnd;
            render();
            const restored = document.querySelector('input[data-komi-oninput="updateProfileCollectionSearch(this)"]');
            if (restored) {
                restored.focus({ preventScroll: true });
                try { restored.setSelectionRange(start, end); } catch (_) {}
            }
        }
        // Optional activity is stored by verified Supabase UID, never by editable nickname.
        // This state only caches server responses; no dates or rewards are user-authored.
        const komiDailyActivityState = { owner: null, data: null, inflight: null, claiming: false, error: '' };
        const komiProfileOverviewWatch = {owner:null, value:null, inflight:null, updated:0, error:false};
        function komiProfileWeekStart(now = new Date()) {
            const date = new Date(now);
            date.setUTCHours(0,0,0,0);
            date.setUTCDate(date.getUTCDate() - (date.getUTCDay()+6)%7);
            return date.toISOString();
        }
        function komiProfileOverviewGenres(userStatuses, animeById, recentIds = []) {
            const completed = Object.entries(userStatuses).filter(([,status])=>status==='Просмотрено').map(([id])=>id);
            return KomiProfileUI.genreCounts([...completed,...recentIds],animeById);
        }
        function komiProfileOverviewPaint(uid, animeById) {
            const state=komiProfileOverviewWatch;
            const panel=document.querySelector('[data-profile-week-owner]');
            if (!uid || currentUser?.authUserId!==uid || state.owner!==uid || panel?.dataset.profileWeekOwner!==uid) return;
            const count=panel.querySelector('[data-profile-week-episodes]');
            const note=panel.querySelector('[data-profile-week-status]');
            const retry=panel.querySelector('[data-profile-week-retry]');
            if(retry)retry.hidden=!state.error||Boolean(state.inflight);
            const value=state.value?.week===komiProfileWeekStart()?state.value:null;
            if(count) count.textContent=Number.isSafeInteger(value?.count)?String(value.count):'—';
            if(note) note.textContent=state.error?'Не удалось обновить просмотр.':
                state.inflight&&!value?'Загружаем просмотр…':'';
            const genreList=document.querySelector('#profile [data-profile-overview-genres]');
            KomiProfileUI.paintOverviewGenres(genreList,komiProfileOverviewGenres(userAnimeStatuses[currentUser.username]||{},animeById,value?.ids||[]),true);
        }
        async function komiProfileOverviewRead(uid, animeById, force=false) {
            if (!uid || !_supabase || currentUser?.authUserId!==uid ||
                document.querySelector('[data-profile-week-owner]')?.dataset.profileWeekOwner!==uid) return;
            const state=komiProfileOverviewWatch;
            const week=komiProfileWeekStart();
            if(state.owner!==uid){state.owner=uid;state.value=null;state.inflight=null;state.updated=0;state.error=false;}
            if(!force && state.value?.week===week && Date.now()-state.updated<60000){komiProfileOverviewPaint(uid,animeById);return;}
            if(state.inflight){komiProfileOverviewPaint(uid,animeById);return state.inflight;}
            const controller=new AbortController();
            const timeout=setTimeout(()=>controller.abort(),6500);
            const now=new Date().toISOString();
            let task;
            task=(async()=>{
              try {
                const [weekly,recent]=await Promise.allSettled([
                    _supabase.from('komi_watched_episodes').select('anime_id',{count:'exact',head:true})
                        .eq('user_id',uid).gte('watched_at',week).lte('watched_at',now).abortSignal(controller.signal),
                    _supabase.from('komi_watched_episodes').select('anime_id')
                        .eq('user_id',uid).lte('watched_at',now).order('watched_at',{ascending:false}).limit(200).abortSignal(controller.signal)
                ]);
                if(state.owner!==uid||currentUser?.authUserId!==uid||state.inflight!==task)return;
                const weeklyOk=weekly.status==='fulfilled'&&!weekly.value.error&&Number.isSafeInteger(weekly.value.count)&&weekly.value.count>=0;
                const recentOk=recent.status==='fulfilled'&&!recent.value.error&&Array.isArray(recent.value.data);
                const previous=state.value?.week===week?state.value:null;
                state.value={week,count:weeklyOk?weekly.value.count:previous?.count??null,
                    ids:recentOk?[...new Set(recent.value.data.map(row=>String(row?.anime_id||'')).filter(id=>/^[1-9][0-9]{0,14}$/.test(id)))]:previous?.ids||[]};
                state.error=!weeklyOk||!recentOk; state.updated=Date.now();
              } catch(error) {
                if(state.owner===uid&&currentUser?.authUserId===uid)state.error=true;
              } finally {
                clearTimeout(timeout);
                if(state.inflight===task){
                    state.inflight=null;
                    komiProfileOverviewPaint(uid,animeById);
                }
              }
            })();
            state.inflight=task;
            komiProfileOverviewPaint(uid,animeById);
            return task;
        }
        // Quest XP always comes from the authenticated server ledger, never from client counts.
        const komiQuestRewardState = { owner:null, data:null, request:0, busy:false, error:'' };
        function komiQuestRewardPaint() {
            const owner = currentUser?.authUserId;
            const panel = document.querySelector('[data-komi-quest-rewards]');
            if (!owner || panel?.dataset.komiQuestRewards !== owner ||
                komiQuestRewardState.owner !== owner) return;
            const data = komiQuestRewardState.data;
            const claims = new Set((Array.isArray(data?.claims) ? data.claims : [])
                .filter(item => item.day === data.server_day).map(item => item.id));
            const available = data?.available || {};
            const messages = {
                checkin:'Ежедневная отметка', watch:'20 минут настоящего просмотра',
                comment:'Комментарий (не менее 10 символов)'
            };
            for (const button of panel.querySelectorAll('[data-quest-reward-id]')) {
                const id = button.dataset.questRewardId;
                const claimed = claims.has(id);
                const ready = Boolean(available[id]);
                const row = button.closest('[data-quest-reward-row]');
                button.disabled = komiQuestRewardState.busy || !data || claimed || !ready;
                button.textContent = claimed ? 'Получено ✓' : ready ? 'Забрать' : data ? 'В процессе' : 'Проверяем…';
                button.setAttribute('aria-label', claimed ? 'Награда получена' : ready ? 'Забрать награду' : 'Задание ещё не выполнено');
                if (row) {
                    row.dataset.questState = claimed ? 'claimed' : ready ? 'ready' : data ? 'pending' : 'loading';
                    const label = row.querySelector('.profile-daily-task-title');
                    if (label) label.textContent = messages[id] || id;
                    const fill = row.querySelector('[data-quest-progress-fill]');
                    if (fill) fill.style.width = claimed || ready ? '100%' : '0%';
                    const hint = row.querySelector('[data-quest-progress-label]');
                    if (hint) hint.textContent = claimed ? 'Выполнено' : ready ? 'Цель достигнута' : data ? 'Ожидает выполнения' : 'Проверка…';
                }
            }
            const badge = panel.querySelector('[data-quest-xp-badge]');
            if (badge) {
                const multiplier = Number(data?.premium_xp_multiplier);
                badge.textContent = 'Серверный XP · ' +
                    (data && Number.isFinite(multiplier) && multiplier > 0
                        ? multiplier.toLocaleString('ru-RU') + '×' : '…');
            }
            const output = panel.querySelector('[data-quest-reward-status]');
            if (output) output.textContent = komiQuestRewardState.error ||
                (komiQuestRewardState.busy ? 'Проверяем награды…' : data
                    ? 'Получено за задания: ' + data.quest_xp_total + ' XP · по данным сервера'
                    : 'Проверка заданий недоступна');
        }
        async function komiDailyQuestRewardRead(action='read',quest=null) {
            const owner = currentUser?.authUserId;
            if (!owner || !_supabase) return;
            if (komiQuestRewardState.busy) return;
            if (komiQuestRewardState.owner !== owner) {
                komiQuestRewardState.owner=owner;
                komiQuestRewardState.data=null;
            }
            const request=++komiQuestRewardState.request;
            komiQuestRewardState.busy=true;komiQuestRewardState.error='';
            komiQuestRewardPaint();
            try {
                const {data,error} = await _supabase.rpc('komi_daily_quests',
                    {p_action:action,p_quest:quest});
                if(error) throw error;
                if (!data || !Number.isSafeInteger(data.quest_xp_total) ||
                    data.quest_xp_total<0 || !Array.isArray(data.claims) ||
                    !/^\d{4}-\d{2}-\d{2}$/.test(String(data.server_day||'')))
                    throw new Error('Invalid quest server response');
                if(currentUser?.authUserId!==owner || komiQuestRewardState.request!==request)return;
                const previous=komiQuestRewardState.data?.quest_xp_total ?? -1;
                komiQuestRewardState.data=data;
                if(action==='claim' && data.awarded_now && typeof aniCoinRequest==='function')
                    void aniCoinRequest('read',{},owner).catch(()=>{});
                if(previous!==data.quest_xp_total && currentView==='profile' &&
                    (profileTargetUser||currentUser.username)===currentUser.username) {
                    const container=document.getElementById('mainContainer');
                    if(container) renderProfileView(container);
                }
            } catch(error) {
                if(currentUser?.authUserId===owner && komiQuestRewardState.request===request) {
                    komiQuestRewardState.error='Не удалось проверить награду. Повторите позже.';
                    console.warn('Komi daily quests:',error?.message||String(error));
                }
            } finally {
                if(komiQuestRewardState.request===request) {
                    komiQuestRewardState.busy=false;komiQuestRewardPaint();
                }
            }
        }
        function komiDailyActivityPaint() {
            const uid = currentUser?.authUserId;
            const panel = document.querySelector('[data-komi-daily-activity]') || document.querySelector('[data-profile-week-owner]');
            if (!uid || !panel || (panel.getAttribute('data-komi-daily-activity') || panel.dataset?.profileWeekOwner) !== uid) return;
            const state = komiDailyActivityState;
            if (state.owner !== uid) return;
            const value = state.data;
            const today = new Date().toISOString().slice(0, 10);
            const fresh = value?.server_day === today;
            const overviewStreak=panel.querySelector('[data-profile-week-streak]');
            if(overviewStreak) overviewStreak.textContent=fresh?String(value.streak_days):'—';
            const streak = panel.querySelector('[data-komi-daily-streak]');
            const total = panel.querySelector('[data-komi-daily-total]');
            const status = panel.querySelector('[data-komi-daily-status]');
            const action = panel.querySelector('[data-komi-click="daily-checkin"]');
            const refresh = panel.querySelector('[data-komi-daily-refresh]');
            if (streak) streak.textContent = value ? String(Math.max(0, Number(value.streak_days) || 0)) : '0';
            if (total) total.textContent = value ? String(Math.max(0, Number(value.total_days) || 0)) : '0';
            if (status) status.textContent = state.error ||
                (state.claiming ? 'Сохраняем отметку…' :
                    !fresh ? 'Загружаем активность…' :
                    value.checked_today ? 'Сегодня отмечено · время UTC' :
                    'Можно отметить сегодняшний день · время UTC');
            if (refresh) refresh.disabled = state.claiming || Boolean(state.inflight);
            if (action) {
                action.disabled = state.claiming || Boolean(state.inflight) || !fresh || Boolean(value?.checked_today);
                action.textContent = state.claiming ? 'Отмечаем…' :
                    fresh && value?.checked_today ? 'Отмечено ✓' : 'Отметить день';
            }
            // The RPC provides a confirmed consecutive streak, not a full history.
            // Only days inside that verified streak are highlighted.
            const currentUTC = new Date(today + 'T00:00:00Z');
            const weekPosition = (currentUTC.getUTCDay() + 6) % 7;
            const streakDays = fresh ? Math.max(0, Number(value.streak_days) || 0) : 0;
            const lastCheckedOffset = fresh ? (value.checked_today ? 0 : -1) : -8;
            for (const day of panel.querySelectorAll?.('[data-komi-weekday]') || []) {
                const weekday = Number(day.dataset.komiWeekday);
                if (!Number.isInteger(weekday) || weekday < 0 || weekday > 6) continue;
                const offset = weekday - weekPosition;
                const checked = offset <= lastCheckedOffset && offset > lastCheckedOffset - streakDays;
                const isToday = offset === 0;
                day.dataset.state = checked ? 'checked' : isToday ? 'today' : offset > 0 ? 'future' : 'neutral';
                const circle = day.querySelector('.profile-week-circle');
                if (circle) circle.textContent = checked ? '✓' : isToday ? '•' : '·';
                day.setAttribute('aria-label', checked ? 'Отмечено в текущем стрике' :
                    isToday ? 'Сегодня, отметки пока нет' : 'Отметка за этот день не подтверждена');
            }
        }
        async function komiDailyActivityRead(force = false) {
            const uid = currentUser?.authUserId;
            if (!uid || !_supabase || (!document.querySelector('[data-komi-daily-activity]') && !document.querySelector('[data-profile-week-owner]'))) return;
            const state = komiDailyActivityState;
            if (state.owner !== uid) {
                state.owner = uid; state.data = null; state.inflight = null;
                state.claiming = false; state.error = '';
            }
            const today = new Date().toISOString().slice(0, 10);
            if (!force && state.data?.server_day === today) { komiDailyActivityPaint(); return; }
            if (state.inflight) { komiDailyActivityPaint(); return state.inflight; }
            let task;
            task = (async () => {
                try {
                    const { data, error } = await _supabase.rpc('komi_daily_activity', { p_action: 'read' });
                    if (error) throw error;
                    if (!data || typeof data.checked_today !== 'boolean' ||
                        !Number.isInteger(data.streak_days) || !Number.isInteger(data.total_days) ||
                        !/^\d{4}-\d{2}-\d{2}$/.test(String(data.server_day || '')))
                        throw new Error('Invalid activity response');
                    if (state.owner !== uid || currentUser?.authUserId !== uid) return;
                    state.data = data; state.error = '';
                } catch (error) {
                    if (state.owner === uid && currentUser?.authUserId === uid) {
                        state.error = 'Активность недоступна. Можно повторить.';
                        console.warn('Komi daily activity read:', error);
                    }
                } finally {
                    if (state.inflight === task) state.inflight = null;
                    komiDailyActivityPaint();
                }
            })();
            state.inflight = task;
            komiDailyActivityPaint();
            return task;
        }
        async function komiDailyActivityCheckin() {
            const uid = currentUser?.authUserId;
            const state = komiDailyActivityState;
            if (!uid || !_supabase || state.owner !== uid || state.claiming || state.inflight) return;
            const today = new Date().toISOString().slice(0, 10);
            if (!state.data || state.data.server_day !== today) return komiDailyActivityRead(true);
            if (state.data.checked_today) return;
            state.claiming = true;
            komiDailyActivityPaint();
            try {
                const { data, error } = await _supabase.rpc('komi_daily_activity', { p_action: 'checkin' });
                if (error) throw error;
                if (!data || typeof data.checked_today !== 'boolean' || !data.checked_today ||
                    !Number.isInteger(data.total_days) || !Number.isInteger(data.streak_days))
                    throw new Error('Invalid activity confirmation');
                if (state.owner !== uid || currentUser?.authUserId !== uid) return;
                state.data = data; state.error = '';
            } catch (error) {
                if (state.owner === uid && currentUser?.authUserId === uid) {
                    state.error = 'Не удалось отметить день. Попробуй ещё раз.';
                    console.warn('Komi daily activity check-in:', error);
                }
            } finally {
                if (state.owner === uid) state.claiming = false;
                komiDailyActivityPaint();
            }
        }

        // Free, voluntary goals derived from saved account data; no client-granted XP or coins.
        function komiProfileQuests(statuses, favorites) {
            const values = Object.values(statuses || {});
            const listed = values.filter(value => ['Просмотрено','В планах','Смотрю','Отложено','Брошено'].includes(value)).length;
            const watched = values.filter(value => value === 'Просмотрено').length;
            const favCount = Object.keys(favorites || {}).length;
            return [
                { label: 'Первое аниме в списке', value: Math.min(listed, 1), target: 1 },
                { label: 'Коллекция из 5 аниме', value: Math.min(listed, 5), target: 5 },
                { label: 'Первый просмотр', value: Math.min(watched, 1), target: 1 },
                { label: 'Первое избранное', value: Math.min(favCount, 1), target: 1 }
            ];
        }

        function safeProfileText(value) { return String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
        const komiPrivacyState = {owner:null,data:null,busy:false,error:'',request:0};
        function komiPrivacyPaint() {
            const uid=currentUser?.authUserId;
            const panel=document.querySelector('[data-komi-privacy-panel]');
            if(!uid || panel?.dataset.komiPrivacyPanel!==uid ||
                komiPrivacyState.owner!==uid) return;
            for(const button of panel.querySelectorAll('[data-privacy-switch]')) {
                const field=button.dataset.privacySwitch;
                const enabled=Boolean(komiPrivacyState.data?.[field]);
                button.disabled=komiPrivacyState.busy || !komiPrivacyState.data;
                button.setAttribute('aria-pressed',String(enabled));
                button.textContent=enabled?'Включено ✓':'Выключено';
            }
            const status=panel.querySelector('[data-privacy-status]');
            if(status)status.textContent=komiPrivacyState.error ||
                (komiPrivacyState.busy?'Сохраняем настройки…':
                    komiPrivacyState.data?'Настройки сохраняются на сервере для вашего аккаунта.':'Загружаем настройки…');
        }
        async function komiPrivacyRequest(field=null) {
            const uid=currentUser?.authUserId;
            if(!uid || !_supabase || komiPrivacyState.busy)return;
            if(komiPrivacyState.owner!==uid) {
                komiPrivacyState.owner=uid;komiPrivacyState.data=null;
            }
            const request=++komiPrivacyState.request;
            const value=field ? !Boolean(komiPrivacyState.data?.[field]):null;
            komiPrivacyState.busy=true;komiPrivacyState.error='';
            komiPrivacyPaint();
            try {
                const {data,error}=await _supabase.rpc('komi_privacy', {
                    p_action:field?'update':'read',
                    p_invisible:field==='invisible'?value:null,
                    p_hide_profile:field==='hide_profile'?value:null
                });
                if(error)throw error;
                if(!data || typeof data.invisible!=='boolean' ||
                    typeof data.hide_profile!=='boolean')throw Error('Invalid privacy response');
                if(currentUser?.authUserId!==uid || komiPrivacyState.request!==request)return;
                komiPrivacyState.data=data;
                if(field==='invisible')void updateOnlinePresence();
            }catch(error){
                if(currentUser?.authUserId===uid && komiPrivacyState.request===request){
                    komiPrivacyState.error='Не удалось сохранить настройки приватности.';
                    console.warn('Komi privacy:',error?.message||String(error));
                }
            }finally{
                if(komiPrivacyState.request===request){
                    komiPrivacyState.busy=false;komiPrivacyPaint();
                }
            }
        }

        // Server-certified XP controls the signed-in owner's level. Account changes
        // invalidate the cache; public profiles retain their legacy display calculation.
        const komiServerXpState={owner:null,data:null,inflight:null,at:0};
        async function komiVerifiedXpRead(force=false) {
            const owner=currentUser?.authUserId;
            if(!owner||!_supabase)return;
            if(komiServerXpState.owner!==owner){
                komiServerXpState.owner=owner;komiServerXpState.data=null;
                komiServerXpState.inflight=null;komiServerXpState.at=0;
            }
            if(komiServerXpState.inflight)return komiServerXpState.inflight;
            if(!force&&Date.now()-komiServerXpState.at<15000)return;
            const task=(async()=>{
                try{
                    const {data,error}=await _supabase.rpc('komi_verified_xp');
                    if(error)throw error;
                    if(!data||!Number.isSafeInteger(data.xp)||data.xp<0||
                        !Number.isSafeInteger(data.level)||data.level<1)
                        throw Error('Invalid verified XP');
                    if(currentUser?.authUserId!==owner)return;
                    const previous=komiServerXpState.data?.xp;
                    komiServerXpState.data=data;komiServerXpState.at=Date.now();
                    if(previous!==data.xp&&currentView==='profile'&&
                       (profileTargetUser||currentUser?.username)===currentUser.username){
                        const root=document.getElementById('mainContainer');
                        if(root)renderProfileView(root);
                    }
                }catch(error){
                    if(currentUser?.authUserId===owner){
                        console.warn('Verified XP:',error?.message||String(error));
                        komiServerXpState.at=Date.now()-10000;
                    }
                }finally{if(komiServerXpState.inflight===task)komiServerXpState.inflight=null;}
            })();
            komiServerXpState.inflight=task;
            return task;
        }

        let komiProfileAnimeIndexCache = {source:null,revision:-1,index:null};
        function komiProfileAnimeIndex() {
            if (komiProfileAnimeIndexCache.source !== animeList ||
                komiProfileAnimeIndexCache.revision !== komiCatalogRevision ||
                !komiProfileAnimeIndexCache.index) {
                komiProfileAnimeIndexCache = {
                    source:animeList,revision:komiCatalogRevision,
                    index:new Map(animeList.map(anime=>[String(anime.id),anime]))
                };
            }
            return komiProfileAnimeIndexCache.index;
        }
        globalThis.komiProfilePreviewOwner=null;
        async function toggleKomiProfilePreview(){
            const uid=currentUser?.authUserId;
            if(!uid||currentView!=='profile'||(profileTargetUser||currentUser.username)!==currentUser.username)return;
            if(globalThis.komiProfilePreviewOwner===uid){globalThis.komiProfilePreviewOwner=null;}
            else {
                if(komiPrivacyState.owner!==uid||!komiPrivacyState.data)await komiPrivacyRequest();
                if(currentUser?.authUserId!==uid||currentView!=='profile'||(profileTargetUser||currentUser.username)!==currentUser.username)return;
                if(komiPrivacyState.owner!==uid||!komiPrivacyState.data){komiStatusFeedback('Не удалось проверить приватность профиля.');return;}
                globalThis.komiProfilePreviewOwner=uid;
            }
            profilePageSection='overview';profileActiveTab='Просмотрено';profileCollectionSearchQuery='';
            render();
            document.querySelector('[data-profile-preview-toggle]')?.focus({preventScroll:true});
        }
        function renderProfileView(container) {
            if (!profileTargetUser && !currentUser) {
                const firstPaint = container.querySelector(':scope > #komiProfileFirstPaint');
                if (firstPaint && document.documentElement.dataset.komiProfileEntry === 'loading' &&
                    _supabase && !komiSessionResolved) return;
                if (firstPaint) {
                    for (const child of [...container.children]) if (child !== firstPaint) child.remove();
                    firstPaint.id = 'profile';
                    firstPaint.querySelector('[data-profile-guest-login]').disabled = false;
                } else if (!container.querySelector(':scope > #profile.komi-profile-guest')) {
                    container.innerHTML = KomiProfileUI.guest();
                }
                return;
            }
            const username = profileTargetUser || currentUser.username;
            const p = userProfiles[username] || {avatar:`https://api.dicebear.com/7.x/bottts/svg?seed=${username}`};
            // Recover existing avatars saved before cloud storage was introduced.
            if (currentUser && !currentUser.authUserId && username === currentUser.username) {
                const previousAvatar = localStorage.getItem('komi_avatar_' + username);
                if (previousAvatar && (!p.avatar || p.avatar.includes('dicebear.com'))) p.avatar = previousAvatar;
            }

            const ownsProfile = Boolean(currentUser && currentUser.username === username);
            const isPreview = Boolean(ownsProfile && currentUser.authUserId && globalThis.komiProfilePreviewOwner===currentUser.authUserId);
            const isMe = ownsProfile && !isPreview;
            const myFriends = isPreview ? [] : friendsFor(username);
            if(isPreview && komiPrivacyState.owner===currentUser.authUserId && komiPrivacyState.data?.hide_profile){
                container.innerHTML='<section id="profile" class="komi-profile-studio komi-profile-guest"><h2>Профиль скрыт</h2><p>В настройках включена приватность профиля.</p><button type="button" class="btn-secondary" data-profile-preview-toggle>Выйти из предпросмотра</button></section>';return;
            }
            const canSeeProfileActivity = Boolean(isMe && currentUser?.authUserId);
            if (profilePageSection === 'activity' && !canSeeProfileActivity || profilePageSection === 'history' && !isMe) profilePageSection = 'overview';
            const amIFriend = currentUser && friendsFor(currentUser.username).includes(username);

            const userStatuses = isPreview ? {} : isMe ? komiDisplayedAnimeStatuses(currentUser) : (userAnimeStatuses[username] || {});
            const profileFavorites = isPreview ? {} : (userFavorites[username] || {});
            // Rendering a saved collection should not repeatedly scan all 7k+ cards.
            // Reuse the public index. Never add private saved-card data to it.
            const sharedAnimeIndex = komiProfileAnimeIndex();
            const profileAnimeById = isMe && currentUser?.authUserId === komiSavedCardsOwner
                ? new Map(sharedAnimeIndex) : sharedAnimeIndex;
            // The full catalog is loaded in pages. User-owned cards can be resolved
            // directly while their catalog page has not arrived yet.
            if (isMe && currentUser?.authUserId === komiSavedCardsOwner) {
                for (const [id,anime] of komiSavedAnimeCards) {
                    if (!profileAnimeById.has(id)) profileAnimeById.set(id,anime);
                }
            }
            const statsCounts = { 'Просмотрено': 0, 'В планах': 0, 'Смотрю': 0, 'Отложено': 0, 'Брошено': 0, 'Любимые': 0 };
            
            const customFolders = isMe ? (userCustomFolders[username] || {}) : {};
            const customFolderNames = Object.keys(customFolders);

            const listForTab = [];
            Object.entries(userStatuses).forEach(([aId, st]) => {
                if (statsCounts[st] !== undefined) statsCounts[st]++;
                if (st === profileActiveTab) {
                    const anObj = profileAnimeById.get(String(aId));
                    if (anObj) listForTab.push(anObj);
                }
            });

            if (profileActiveTab === 'Любимые') {
                const favs = profileFavorites;
                Object.keys(favs).forEach(aId => {
                    const anObj = profileAnimeById.get(String(aId));
                    if (anObj && !listForTab.some(x => String(x.id) === String(aId))) listForTab.push(anObj);
                });
                statsCounts['Любимые'] = listForTab.length;
            } else if (customFolderNames.includes(profileActiveTab)) {
                const folderAnimeIds = customFolders[profileActiveTab] || [];
                folderAnimeIds.forEach(aId => {
                    const anObj = profileAnimeById.get(String(aId));
                    if (anObj) listForTab.push(anObj);
                });
            }

            // Public profiles derive genres only from completed public lists.
            // Private markers can enrich only the signed-in owner's overview.
            const overviewWatch = canSeeProfileActivity && komiProfileOverviewWatch.owner===currentUser.authUserId &&
                komiProfileOverviewWatch.value?.week===komiProfileWeekStart() ? komiProfileOverviewWatch.value : null;
            const topGenres = profilePageSection==='overview'
                ? komiProfileOverviewGenres(userStatuses,profileAnimeById,overviewWatch?.ids||[]) : [];
            // Compare only locally available, real watched records for an accepted friend.
            // Missing/private collections never produce a fabricated compatibility score.
            let tasteCompatibility = '';
            if (!isMe && !isPreview && amIFriend && currentUser?.username) {
                const watched = name => new Set(Object.entries(userAnimeStatuses[name] || {})
                    .filter(([,status]) => status === 'Просмотрено')
                    .map(([id]) => String(id)));
                const mine = watched(currentUser.username);
                const theirs = watched(username);
                if (mine.size >= 3 && theirs.size >= 3) {
                    const shared = [...mine].filter(id => theirs.has(id)).length;
                    const union = new Set([...mine,...theirs]).size;
                    const percent = union ? Math.round(100 * shared / union) : 0;
                    tasteCompatibility = '<span class="profile-badge-item" title="Доля общих просмотренных аниме среди всех уникальных просмотренных вами обоими">♡ Совместимость: ' +
                        percent + '% · общих: ' + shared + '</span>';
                }
            }
            const watchedCount = statsCounts['Просмотрено'] || 0;
            const profileExperience = isPreview ? {level:1,xp:0,badges:[]} : komiAchievements(username);
            const calculatedLevel = profileExperience.level;

            const favoritesCount = Object.keys(profileFavorites).length;
            const komiTopActualFavorites=Object.keys(profileFavorites).map(id=>profileAnimeById.get(String(id))).filter(Boolean).slice(0,3);
            const favoriteShowcase = profilePageSection==='overview' && !isPreview
                ? KomiProfileUI.favoriteShowcase({username,isMe,profileAnimeById}) : '';
            // Only real saved entries are shown: no fictional showcase data.
            const showcasePremium = window.KomiPremium?.isActiveName?.(username) === true;
            const xpProgress = Math.max(0, profileExperience.xp % 500);
            const confirmedMultiplier = isMe && komiQuestRewardState.owner === currentUser?.authUserId
                ? Number(komiQuestRewardState.data?.premium_xp_multiplier) : NaN;
            const xpMultiplier = Number.isFinite(confirmedMultiplier) && confirmedMultiplier >= 1
                ? confirmedMultiplier : (showcasePremium ? 1.5 : 1);
            const profileSavedCount = profileActiveTab === 'Любимые' ? favoritesCount
                : customFolderNames.includes(profileActiveTab)
                    ? (customFolders[profileActiveTab] || []).length
                    : (statsCounts[profileActiveTab] || 0);
            const missingProfileCards = Math.max(0, profileSavedCount - listForTab.length);
            const wallMessages = profileWalls[username] || [];
            const profileQuests = isMe && currentUser?.authUserId ? komiProfileQuests(userStatuses, userFavorites[username] || {}) : [];

            const collectionQuery = profileCollectionSearchQuery && komiNormalizeCatalogSearch(profileCollectionSearchQuery);
            const searchedList = collectionQuery
                ? listForTab.filter(anime => komiCatalogTitleNames(anime).some(name => name.includes(collectionQuery)))
                : listForTab;
            const publicHandle = komiVisibleUsername(username, {}) === username ? username : '';
            const walletTile = isMe && currentUser?.authUserId
                ? '<button type="button" class="profile-summary-item profile-wallet-chip" data-komi-onclick="openAniCoinShop()"><strong data-profile-balance>—</strong><span>AniCoin</span></button>' : '';

            window.komiWallProfileName=username;
            window.komiViewedProfileName=username;
            window.komiProfileFriendNames=myFriends.slice();
            window.komiProfileFolderNames=customFolderNames.slice();
            window.komiWallAuthorByIndex=(profileWalls[username]||[]).map(m=>m.author);
            container.innerHTML = `
                <section id="profile" class="profile-container komi-profile-v2 komi-profile-premium-mono komi-profile-studio" data-profile-user="${safeProfileText(username)}" data-profile-owner="${ownsProfile}" data-profile-preview="${isPreview}" aria-label="Профиль пользователя">
                    ${isPreview ? '<div class="profile-preview-notice" role="status">Предпросмотр внешнего вида · личная статистика и коллекция скрыты</div>' : ''}
                    <div class="profile-header-card" data-profile-hero>
                        <div class="profile-cover" data-profile-cover aria-hidden="true">${komiSafeUrl(p.banner || p.cover || p.coverUrl) ? `<img src="${safeProfileText(komiSafeUrl(p.banner || p.cover || p.coverUrl))}" alt="" loading="lazy">` : ''}</div>
                        <span class="profile-cover-wash" aria-hidden="true"></span>
                        <div class="profile-avatar-frame" data-profile-frame="${['red','neon','white'].includes(p.frame) ? safeProfileText(p.frame) : 'none'}">
                            <span class="profile-avatar-inner"><img src="${safeProfileText(komiSafeUrl(p.avatar) || 'https://api.dicebear.com/7.x/bottts/svg?seed=fallback')}" class="profile-avatar-box" alt="Аватар профиля" data-komi-onerror="this.onerror=null;this.src='https://api.dicebear.com/7.x/bottts/svg?seed=fallback'"></span>
                            <span class="profile-avatar-effects" aria-hidden="true"></span>
                            <span class="komi-profile-avatar-halo" aria-hidden="true"></span>
                            ${isMe ? '<span class="profile-presence is-online" title="Вы сейчас онлайн" aria-label="Сейчас онлайн"></span>' : ''}
                        </div>
                        <div class="profile-info-grid">
                            <div class="profile-name-row" data-komi-premium-username="${safeProfileText(username)}">
                                <h2 data-profile-field="display-name">${safeProfileText(komiVisibleUsername(username, p, isMe))}</h2>
                                ${p.title ? `<span class="profile-title-badge" title="Титул пользователя">${safeProfileText(p.title)}</span>` : ''}
                                ${isMe && typeof aniCoinBadge === 'function' && aniCoinBadge() ? `<span class="profile-title-badge profile-title-earned" data-anicoin-badge>${escapeFriendHtml(aniCoinBadge())}</span>` : ''}
                            </div>
                        </div>
                        <div class="profile-hero-tools">
                            ${isMe ? '<button type="button" class="profile-glass profile-glass-edit" data-profile-edit data-profile-settings aria-expanded="false" aria-controls="profile-settings"><svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m15 5 4 4M4 20l4-1L20 7a2.8 2.8 0 0 0-4-4L4 15z"/></svg>Редактировать</button><a class="profile-glass" href="/premium.html"><svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m12 3 2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5z"/></svg>Оформление</a>' : ''}
                            ${ownsProfile && currentUser?.authUserId ? `<button type="button" class="profile-glass" data-profile-preview-toggle title="${isPreview?'Выйти из предпросмотра':'Как видят другие'}" aria-label="${isPreview?'Выйти из предпросмотра':'Как видят другие'}"><svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round"><path d="M2 12Q12 -3 22 12Q12 27 2 12Z M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0"/></svg></button>` : ''}
                            ${isMe ? '<button type="button" class="profile-glass profile-glass-share" data-profile-share title="Поделиться" aria-label="Поделиться ссылкой"><span class="profile-share-default"><svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round"><path d="M12 15V3m-5 5 5-5 5 5M5 12v9h14v-9"/></svg></span><span class="profile-share-copied" aria-hidden="true"><svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round"><path d="M4 12l5 5L20 6"/></svg></span></button>' : ''}
                        </div>
                        <div class="profile-identity-details">
                            <p class="profile-bio" data-profile-field="bio" ${p.bio ? '' : 'hidden'}>${safeProfileText(p.bio || '')}</p>
                            <div class="profile-badges-row">
                                <span class="profile-badge-item" data-profile-presence ${p.status?'':'hidden'}>${safeProfileText(p.status)}</span>
                                ${tasteCompatibility}
                                ${p.regDate?`<span class="profile-badge-item profile-reg-date">С нами с ${escapeFriendHtml(p.regDate)}</span>`:''}
                                ${publicHandle ? '<span class="profile-badge-item profile-public-tag">@'+safeProfileText(publicHandle)+'</span>' : ''}
                            </div>
                            <div class="komi-profile-music" data-komi-profile-music-capsule hidden role="group" aria-label="Музыкальная тема профиля">
                                <button type="button" class="komi-profile-music-btn" data-komi-profile-music aria-label="Воспроизвести музыкальную тему" aria-pressed="false"><span data-komi-profile-music-icon aria-hidden="true"><svg class="komi-ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><use href="/assets/navigation-icons.svg#play"/></svg></span></button>
                                <span class="komi-profile-music-copy"><span class="komi-profile-music-label">Музыкальная тема профиля</span><span class="komi-profile-music-title" data-komi-profile-music-title></span></span>
                                <span class="komi-profile-music-equalizer" aria-hidden="true"><i></i><i></i><i></i><i></i></span>
                            </div>
                            <div class="komi-profile-actions profile-hero-actions">
                                ${!isMe && !isPreview && currentUser ? `
                                    ${amIFriend
                                      ? `<button type="button" class="profile-hero-action profile-hero-action-muted" data-komi-onclick="playSound(); removeFriend(window.komiViewedProfileName)">✓ В друзьях · Удалить</button>`
                                      : `<button type="button" class="profile-hero-action profile-hero-action-primary" data-komi-onclick="playSound(); sendFriendRequest(window.komiViewedProfileName)">+ Добавить в друзья</button>`}
                                    <button type="button" class="profile-hero-action profile-hero-action-muted" data-profile-party="${safeProfileText(username)}"><svg class="komi-ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><use href="/assets/navigation-icons.svg#play"/></svg> Смотреть вместе</button>
                                ` : ''}
                            </div>

                        </div>
                    </div>
                    ${KomiProfileUI.summary({level:calculatedLevel,xp:xpProgress,multiplier:xpMultiplier,friendCount:isMe?myFriends.length:null,canReadMetrics:canSeeProfileActivity,preview:isPreview,
                        listCounts:isMe || Object.hasOwn(userAnimeStatuses,username) ? statsCounts : null,walletTile})}
                    ${KomiProfileUI.navigation(profilePageSection, isMe?myFriends.length:null, isPreview?null:Object.keys(userStatuses).length, isPreview?null:profileExperience.badges.length, canSeeProfileActivity, isMe)}
                    ${isMe ? `
                            <div class="profile-settings-box" id="profile-settings">
                                <section class="komi-premium-profile-media" data-komi-premium-editor data-komi-premium-username="${safeProfileText(username)}" hidden aria-label="Анимация профиля">
                                    <p class="komi-premium-eyebrow">✦ PREMIUM · Оформление профиля</p>
                                    <p>Анимированные GIF-изображения видны другим пользователям, пока подписка активна.</p>
                                    <div class="komi-premium-media-inputs">
                                        <label>Анимированная аватарка (GIF, до 6 МБ)
                                          <input type="file" accept="image/gif,.gif" data-komi-premium-upload="avatar">
                                        </label>
                                        <label>Анимированный фон профиля (GIF, до 8 МБ)
                                          <input type="file" accept="image/gif,.gif" data-komi-premium-upload="background">
                                        </label>
                                    </div>
                                    <p data-komi-premium-upload-status role="status" aria-live="polite"></p>
                                </section>
                                <h4> Настройки профиля</h4>
                                ${currentUser?.authUserId ? `
                                <section data-komi-privacy-panel="${safeProfileText(currentUser.authUserId)}"
                                    aria-label="Приватность аккаунта" style="margin:12px 0;padding:12px;border:1px solid #ffffff24;border-radius:12px">
                                  <h5>Приватность</h5>
                                  <p>Невидимка исключает аккаунт из счётчика онлайн. Закрытый профиль скрывает его данные от других аккаунтов. Уже опубликованные комментарии остаются видимыми.</p>
                                  <div style="display:flex;gap:8px;align-items:center;justify-content:space-between;margin:8px 0">
                                    <span>Режим невидимки</span>
                                    <button type="button" class="btn-secondary" data-privacy-switch="invisible" disabled>Загружаем…</button>
                                  </div>
                                  <div style="display:flex;gap:8px;align-items:center;justify-content:space-between;margin:8px 0">
                                    <span>Скрыть профиль от других аккаунтов</span>
                                    <button type="button" class="btn-secondary" data-privacy-switch="hide_profile" disabled>Загружаем…</button>
                                  </div>
                                  <small data-privacy-status role="status" aria-live="polite"></small>
                                </section>
                                <form class="komi-account-audio" data-komi-account-audio aria-busy="false">
                                    <label for="komiProfileAudioLanguage">Язык озвучки по умолчанию</label>
                                    <div class="komi-account-audio-controls">
                                        <select class="form-control" id="komiProfileAudioLanguage" aria-describedby="komiProfileAudioHint">
                                            <option value="">Без предпочтения</option>
                                            <option value="RUS"${currentUser.audioLanguage === 'RUS' ? ' selected' : ''}>Русская</option>
                                            <option value="UKR" lang="uk"${currentUser.audioLanguage === 'UKR' ? ' selected' : ''}>Українська</option>
                                        </select>
                                        <button type="submit" class="btn-secondary">Сохранить язык</button>
                                    </div>
                                    <small id="komiProfileAudioHint">Если такой озвучки нет, включим доступную.</small>
                                    <small data-komi-account-audio-status role="status" aria-live="polite"></small>
                                </form>` : ''}
                                <label for="newDisplayName" style="font-size:11px; color:var(--text-muted);">Никнейм (отображаемое имя)</label>
                                <input type="text" id="newDisplayName" maxlength="40" class="form-control" placeholder="Твой никнейм" value="${safeProfileText(p.displayName || '')}">
                                <div style="display:flex; gap:6px; flex-wrap:wrap; align-items:center;">
                                    <div style="flex:2; min-width:160px;">
                                        <label for="avatarFileInput" style="font-size:10px; color:var(--text-muted); margin-bottom:2px; display:block;">Фото с устройства</label>
                                        <input type="file" id="avatarFileInput" accept="image/*" class="form-control" style="padding: 4px; font-size:10px;" data-komi-onchange="handleAvatarFileUpload(event)">
                                    </div>
                                    <div style="flex:2; min-width:130px;">
                                        <label for="newStatusText" style="font-size:10px; color:var(--text-muted); margin-bottom:2px; display:block;">Текст статуса</label>
                                        <input type="text" id="newStatusText" class="form-control" placeholder="Твой статус..." maxlength="100" value="${safeProfileText(p.status)}">
                                    </div>
                                    <button class="btn-glow" style="padding: 7px 14px; align-self:flex-end;" data-komi-onclick="playSound(); updateUserProfile(this)">Сохранить</button>
                                </div>
                                <section class="kpe-editor" data-kpe-editor aria-label="Мини-карточка и курсор"></section>
                                <div class="profile-settings-session-actions">
                                    <button type="button" class="btn-secondary profile-settings-logout" data-komi-onclick="logoutUser('local')">Выйти из аккаунта</button>
                                    <button type="button" class="btn-secondary" data-komi-onclick="logoutUser('global')">Выйти на всех устройствах</button>
                                </div>
                            </div>
                            ` : ''}

                    <div class="profile-section-layout">
                    <div id="komiProfilePanel" class="komi-profile-panel">
                    ${profilePageSection==='overview' && !isPreview ? `
                        <div class="profile-showcases">
                            <section class="komi-shop-favorite-showcase" data-komi-shop-showcase hidden aria-label="Топ избранного">
                                <h3>Топ избранного</h3>
                                <div class="komi-shop-favorite-list">
                                ${komiTopActualFavorites.map(anime=>`<a data-komi-shop-favorite href="/anime/${encodeURIComponent(String(anime.id))}" title="${safeProfileText(anime.title)}">
                                  <img data-komi-poster src="${safeProfileText(komiSafeUrl(anime.poster)||'/anime-artwork.svg')}" alt="" loading="lazy" decoding="async"><span>${safeProfileText(anime.title)}</span></a>`).join('')}
                                </div>
                            </section>
                            ${komiTopActualFavorites.length ? favoriteShowcase : ''}
                            ${currentUser?.authUserId ? '<section class="kcs-showcase" data-kcs-profile hidden aria-label="Витрина персонажей"></section>' : ''}
                            ${komiTopActualFavorites.length ? '' : favoriteShowcase}
                        </div>
                    ` : ''}
                    ${!isPreview && currentUser?.authUserId && ['overview','achievements'].includes(profilePageSection) ? '<section class="kpe-panel" data-kpe-medals hidden aria-label="Коллекционные медали"></section>' : ''}
                    ${!isPreview && currentUser?.authUserId && ['overview','achievements'].includes(profilePageSection) ? '<section class="kp-profile-panel" data-kp-profile hidden aria-label="Печати за маршруты"></section>' : ''}
                    ${['overview','history','achievements'].includes(profilePageSection) ? KomiProfileUI.content({username,isMe,preview:isPreview,statsCounts,profileAnimeById,topGenres,myFriends,section:profilePageSection,canSeeProfileActivity,activityOwner:canSeeProfileActivity?currentUser.authUserId:'',resumeReady:!currentUser?.authUserId||komiResumeReadyUid===currentUser.authUserId,resumeFailed:Boolean(isMe&&currentUser?.authUserId&&komiResumeLoadError?.owner===currentUser.authUserId&&komiResumeLoadError.username===username)}) : ''}
                    ${profilePageSection==='overview' && isMe && currentUser?.authUserId ? '<section class="kcs-wallpaper" data-kcs-wallpaper-panel hidden aria-label="Фон за полный альбом"></section>' : ''}
                    ${canSeeProfileActivity && profilePageSection === 'activity' ? `
                    <section class="profile-activity-card" data-komi-daily-activity="${safeProfileText(currentUser.authUserId)}" aria-label="Ежедневная активность">
                        <div class="profile-activity-heading">
                            <div class="profile-activity-heading-main">
                                <span class="profile-activity-eyebrow">Ежедневная активность</span>
                                <h3><strong data-komi-daily-streak>0</strong> дней подряд</h3>
                            </div>
                            <div class="profile-activity-tools">
                                <span class="profile-activity-total">Всего: <strong data-komi-daily-total>0</strong></span>
                                <button type="button" class="profile-refresh-icon" data-komi-daily-refresh aria-label="Обновить ежедневную активность" title="Обновить активность">↻</button>
                            </div>
                        </div>
                        <div class="profile-week-tracker" role="group" aria-label="Отметки за неделю по UTC">
                            ${['Пн','Вт','Ср','Чт','Пт','Сб','Вс'].map((day,index)=>`
                                <span class="profile-week-day" data-komi-weekday="${index}" data-state="pending">
                                    <span class="profile-week-circle" aria-hidden="true">·</span>
                                    <span class="profile-week-label">${day}</span>
                                </span>`).join('')}
                        </div>
                        <div class="profile-activity-footer">
                            <span data-komi-daily-status role="status" aria-live="polite">Загружаем активность…</span>
                            <button type="button" class="profile-checkin-button" data-komi-click="daily-checkin" disabled>Отметить день</button>
                        </div>
                    </section>` : ''}
                    ${canSeeProfileActivity && profilePageSection === 'activity' ? `
                    <section class="profile-daily-quests" data-komi-quest-rewards="${safeProfileText(currentUser.authUserId)}" aria-label="Ежедневные задания с серверными наградами">
                        <div class="profile-daily-heading"><h3>Ежедневные задания</h3><span class="profile-server-xp-badge" data-quest-xp-badge>Серверный XP · …</span></div>
                        <div class="profile-daily-grid">
                            ${[['checkin','Ежедневная отметка','20 XP + 1 AniCoin'],
                                ['watch','20 минут просмотра','30 XP + 1 AniCoin'],
                                ['comment','Комментарий от 10 символов','10 XP']].map(([id,label,reward])=>`
                                <div class="profile-daily-task" data-quest-reward-row data-quest-state="loading">
                                    <strong class="profile-daily-task-title">${label}</strong>
                                    <small class="profile-daily-reward">${reward}</small>
                                    <span class="profile-daily-progress" aria-hidden="true"><i data-quest-progress-fill></i></span>
                                    <div class="profile-daily-task-footer">
                                        <span class="profile-daily-task-hint" data-quest-progress-label>Проверка…</span>
                                        <button type="button" class="profile-quest-status-pill" data-quest-reward-id="${id}" disabled>Проверяем…</button>
                                    </div>
                                </div>`).join('')}
                        </div>
                        <p class="profile-daily-message" data-quest-reward-status role="status" aria-live="polite">Проверяем награды…</p>
                    </section>` : ''}
                    ${isPreview && profilePageSection==='anime' ? '<section class="profile-widget"><h3>Списки аниме</h3><p>Личные списки доступны только владельцу профиля.</p></section>' : ''}
                    <div class="komi-profile-anime-section" ${isPreview?'inert hidden':''} style="display:${!isPreview && profilePageSection === 'anime' ? 'block' : 'none'}">
                    <div class="profile-stats-grid" role="group" aria-label="Статусы коллекции">
                        <button type="button" class="profile-stat-card ${profileActiveTab === 'Просмотрено' ? 'active' : ''}" aria-pressed="${profileActiveTab === 'Просмотрено'}" data-komi-onclick="playSound(); profileActiveTab='Просмотрено'; profilePageSection='anime'; render()">
                            <div class="stat-num">${statsCounts['Просмотрено']}</div>
                            <div class="stat-label">Просмотрено</div>
                        </button>
                        <button type="button" class="profile-stat-card ${profileActiveTab === 'В планах' ? 'active' : ''}" aria-pressed="${profileActiveTab === 'В планах'}" data-komi-onclick="playSound(); profileActiveTab='В планах'; profilePageSection='anime'; render()">
                            <div class="stat-num">${statsCounts['В планах']}</div>
                            <div class="stat-label">В планах</div>
                        </button>
                        <button type="button" class="profile-stat-card ${profileActiveTab === 'Смотрю' ? 'active' : ''}" aria-pressed="${profileActiveTab === 'Смотрю'}" data-komi-onclick="playSound(); profileActiveTab='Смотрю'; profilePageSection='anime'; render()">
                            <div class="stat-num">${statsCounts['Смотрю']}</div>
                            <div class="stat-label">Смотрю</div>
                        </button>
                        <button type="button" class="profile-stat-card ${profileActiveTab === 'Отложено' ? 'active' : ''}" aria-pressed="${profileActiveTab === 'Отложено'}" data-komi-onclick="playSound(); profileActiveTab='Отложено'; profilePageSection='anime'; render()">
                            <div class="stat-num">${statsCounts['Отложено']}</div>
                            <div class="stat-label">Отложено</div>
                        </button>
                        <button type="button" class="profile-stat-card ${profileActiveTab === 'Брошено' ? 'active' : ''}" aria-pressed="${profileActiveTab === 'Брошено'}" data-komi-onclick="playSound(); profileActiveTab='Брошено'; profilePageSection='anime'; render()">
                            <div class="stat-num">${statsCounts['Брошено']}</div>
                            <div class="stat-label">Брошено</div>
                        </button>
                        <button type="button" class="profile-stat-card ${profileActiveTab === 'Любимые' ? 'active' : ''}" aria-pressed="${profileActiveTab === 'Любимые'}" data-komi-onclick="playSound(); profileActiveTab='Любимые'; profilePageSection='anime'; render()">
                            <div class="stat-num">${favoritesCount}</div>
                            <div class="stat-label">Любимое</div>
                        </button>
                    </div>


                    ${customFolderNames.length > 0 || isMe ? `
                        <div style="display:flex; gap:5px; align-items:center; flex-wrap:wrap; background:var(--bg-card); padding:10px 14px; border-radius:12px; border:1px solid var(--border);">
                            <span style="font-size:11px; font-weight:700; color:var(--text-muted);">Папки:</span>
                            ${customFolderNames.map((fname,i) => `
                                <button class="season-tab-btn ${profileActiveTab === fname ? 'active' : ''}" data-komi-onclick="playSound(); profileActiveTab=window.komiProfileFolderNames[${i}]; render()"> ${safeProfileText(fname)} (${customFolders[fname].length})</button>
                                ${isMe && currentUser?.authUserId ? `<button type="button" class="btn-danger" style="padding:4px 7px;border-radius:8px" aria-label="Удалить папку ${safeProfileText(fname)}" title="Удалить папку" data-komi-onclick="deleteCustomFolder(window.komiProfileFolderNames[${i}])">×</button>` : ''}
                            `).join('')}
                            ${isMe && currentUser?.authUserId && komiFolderImportableCount(username)
                                ? `<button class="btn-secondary" type="button" data-komi-onclick="importLocalCustomFolders()">Импорт локальных папок</button>` : ''}
                            ${isMe ? `
                                <div style="display:flex; gap:5px; margin-left:auto; align-items:center;">
                                    <input type="text" id="newFolderNameInput" class="form-control" placeholder="Новая папка..." style="max-width:140px; padding:5px 8px; font-size:11px;">
                                    <button class="btn-secondary" style="padding:5px 8px; font-size:11px;" data-komi-onclick="playSound(); createCustomFolder()">+ Папка</button>
                                </div>
                            ` : ''}
                        </div>
                    ` : ''}

                    <div class="profile-layout-grid">
                        <div class="profile-main-content">
                            <div class="profile-collection-heading" style="display:flex; justify-content:space-between; align-items:center; margin-bottom:14px; flex-wrap:wrap; gap:8px;">
                                <h3 style="font-size:15px; font-weight:800;">Коллекция: <span style="color:var(--primary);">${safeProfileText(profileActiveTab)}</span></h3>
                                ${isMe ? '<div class="profile-collection-tools" data-profile-tools></div>' : ''}
                                <div class="profile-collection-search" style="position:relative; width: 240px;max-width:100%">
                                    <input type="text" class="form-control" aria-label="Поиск в коллекции" placeholder="Поиск в коллекции..." value="${safeProfileText(profileCollectionSearchQuery)}" data-komi-oninput="updateProfileCollectionSearch(this)" style="padding:10px 44px 10px 12px;font-size:14px;min-height:44px">
                                    ${profileCollectionSearchQuery ? '<button type="button" class="profile-search-clear" data-profile-search-clear aria-label="Очистить поиск в коллекции"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg></button>' : ''}
                                </div>
                            </div>

                            ${missingProfileCards > 0 ? `
                                <p class="komi-profile-notice" role="status" style="font-size:12px;color:var(--text-muted);margin-bottom:12px;">
                                    ${missingProfileCards} сохранённых аниме ещё загружаются или отсутствуют в каталоге. Статусы не удалены.
                                </p>
                            ` : ''}
                            ${profilePageSection !== 'anime' ? '' : searchedList.length === 0 ? `
                                <div class="empty-state">
                                    <div style="font-size:26px; margin-bottom:6px;"></div>
                                    <h3 style="font-size:13px; margin-bottom:3px;">${profileCollectionSearchQuery ? 'По запросу ничего не найдено' : profileSavedCount ? 'Ожидаем карточки каталога' : 'В этой категории пока пусто'}</h3>
                                    <p style="font-size:11px; color:var(--text-muted);">${profileSavedCount ? 'Сохранённые записи останутся в аккаунте.' : 'Добавляйте аниме из каталога или при просмотре.'}</p>
                                </div>
                            ` : `
                                <div class="komi-catalog-card-grid" data-komi-profile-card-grid>
                                    ${searchedList.map(anime=>renderCard(anime,{
                                        profileStatus:isMe && currentUser?.authUserId ? userStatuses[anime.id] || '' : null
                                    })).join('')}
                                </div>
                            `}
                        </div>

                        <div class="profile-sidebar-menu">
                            <h3 style="font-size:12px; font-weight:700; margin-bottom:4px;"> Статистика</h3>
                            <button type="button" class="profile-menu-item" data-komi-onclick="playSound(); profileActiveTab='Просмотрено'; render()"><span>Просмотрено</span> <b>${statsCounts['Просмотрено']}</b></button>
                            <button type="button" class="profile-menu-item" data-komi-onclick="playSound(); profileActiveTab='Любимые'; render()"><span>♡ Любимое</span> <b>${favoritesCount}</b></button>
                            <div class="profile-menu-item"><span> Друзья</span> <b>${myFriends.length}</b></div>
                        </div>
                    </div>

                    </div>
                    <div class="komi-profile-friends-section" style="display:${profilePageSection === 'friends' ? 'block' : 'none'}"><h3>Друзья${isMe ? ' ('+myFriends.length+')' : ''}</h3><div class="komi-profile-friend-list">${myFriends.length ? KomiProfileUI.fullFriendRows(myFriends) : isMe ? '<p>Пока нет друзей.</p>' : '<p>Список друзей этого пользователя недоступен.</p>'}</div>${isMe ? '<button type="button" class="profile-shop-link" data-profile-rooms>Найти друзей и посмотреть заявки</button>' : ''}</div>
                    <div class="komi-profile-comments-section" style="display:${profilePageSection === 'comments' ? 'block' : 'none'}">
                    <div class="profile-wall-section">
                        <h3 style="font-size:14px; font-weight:800; margin-bottom:10px;"> Стена сообщений</h3>
                        <div ${isPreview?'inert hidden':''} style="display:${isPreview?'none':'flex'}; gap:6px; margin-bottom:14px;">
                            <input type="text" id="wallMessageInput" class="form-control" placeholder="Написать на стену..." data-komi-onkeydown="if(event.key==='Enter') postToProfileWall(window.komiWallProfileName)">
                            <button class="btn-glow" style="padding: 7px 16px;" data-komi-onclick="playSound(); postToProfileWall(window.komiWallProfileName)">Отпр.</button>
                        </div>
                        <div style="display:flex; flex-direction:column; gap:6px;">
                            ${wallMessages.length === 0 ? `
                                <div style="color:var(--text-muted); font-size:11px; text-align:center; padding:16px; background:var(--bg-input); border-radius:8px; border:1px dashed var(--border);">
                                    На стене пока нет сообщений. Будьте первыми!
                                </div>
                            ` : wallMessages.map((m, mIdx) => {
                                const senderAvatar = (userProfiles[m.author] || {}).avatar || `https://api.dicebear.com/7.x/bottts/svg?seed=${m.author}`;
                                const canDelete = !isPreview && currentUser && (currentUser.username === username || currentUser.username === m.author || false);
                                return `
                                    <div class="wall-message-item">
                                        <div class="wall-message-author" data-komi-onclick="playSound(); openProfile(window.komiWallAuthorByIndex[${mIdx}])">
                                            <img src="${safeProfileText(komiSafeUrl(senderAvatar) || 'https://api.dicebear.com/7.x/bottts/svg?seed=fallback')}" data-komi-onerror="this.src='https://api.dicebear.com/7.x/bottts/svg?seed=fallback'">
                                            <span>${escapeFriendHtml(userProfiles[m.author]?.displayName || m.author)}</span>
                                            <span style="font-size:10px; color:var(--text-muted); margin-left:auto; font-weight:normal;">${escapeFriendHtml(m.time)}</span>
                                            ${canDelete ? `<button class="btn-danger" style="padding:2px 5px; font-size:10px; margin-left:4px;" data-komi-onclick="playSound(); deleteWallMessage(window.komiWallProfileName, ${mIdx})">Удалить</button>` : ''}
                                        </div>
                                        <div class="wall-message-text">${escapeFriendHtml(m.text)}</div>
                                    </div>
                                `;
                            }).join('')}
                        </div>
                    </div>
                    </div>
                    </div>
                    </div>
                </section>
            `;
            if(currentUser?.authUserId)void window.KomiProfileExtras?.mountProfile(container.querySelector('#profile'),{viewer:currentUser.authUserId,username,isMe,preview:isPreview,full:profilePageSection==='achievements',avatar:komiSafeUrl(p.avatar),name:komiVisibleUsername(username,p,isMe)});
            if(currentUser?.authUserId)void window.KomiCollectionPerks?.mountProfile(container.querySelector('[data-kp-profile]'),username);
            if(currentUser?.authUserId && window.KomiCollectorShowcase && typeof _supabase!=='undefined' && _supabase){
                const cover=container.querySelector('[data-profile-cover]');
                const opts={client:_supabase,viewer:currentUser.authUserId,getViewer:()=>currentUser?.authUserId,username,isMe};
                window.KomiCollectorShowcase?.mount(container.querySelector('[data-kcs-profile]'),opts);
                window.KomiCollectorShowcase?.mountWallpaper(container.querySelector('[data-kcs-wallpaper-panel]')||cover,cover,opts);
            }
            if (isMe && currentUser?.authUserId) {
                const owner = currentUser.authUserId;
                container.querySelector('[data-komi-profile-card-grid]')?.addEventListener('change', event => {
                    const choice = event.target.closest('select[data-profile-list-status]');
                    if (!choice || currentUser?.authUserId !== owner) return;
                    const id = choice.closest('[data-komi-anime-id]')?.dataset.komiAnimeId;
                    if (!id || pendingAnimeStatuses.has(owner + ':' + id)) return;
                    void setAnimeStatus(id, choice.value || null);
                    container.querySelector('.profile-stat-card[aria-pressed="true"]')?.focus({preventScroll:true});
                });
                container.querySelector('[data-komi-account-audio]')?.addEventListener('submit', event => {
                    event.preventDefault();
                    void komiSaveAccountAudio(event.currentTarget, owner);
                });
            }
            if (canSeeProfileActivity) {
                void komiDailyActivityRead();
                if(profilePageSection==='overview') {
                    const overviewOwner=currentUser.authUserId;
                    container.querySelector('[data-profile-week-retry]')?.addEventListener('click',()=>
                        void komiProfileOverviewRead(overviewOwner,profileAnimeById,true));
                    void komiProfileOverviewRead(overviewOwner,profileAnimeById);
                }
                void komiVerifiedXpRead();
                const privacyPanel=container.querySelector('[data-komi-privacy-panel]');
                privacyPanel?.addEventListener('click',event=>{
                    const button=event.target.closest('[data-privacy-switch]');
                    if(!button || button.disabled || !privacyPanel.contains(button))return;
                    if(!['invisible','hide_profile'].includes(button.dataset.privacySwitch))return;
                    void komiPrivacyRequest(button.dataset.privacySwitch);
                });
                if(komiPrivacyState.owner===currentUser.authUserId && komiPrivacyState.data)
                    komiPrivacyPaint();
                else void komiPrivacyRequest();
                const activityPanel=container.querySelector('[data-komi-daily-activity]');
                activityPanel?.addEventListener('click', event => {
                    const button = event.target.closest('[data-komi-daily-refresh]');
                    if (!button || button.disabled || !activityPanel.contains(button)) return;
                    void komiDailyActivityRead(true);
                });
                const questPanel=container.querySelector('[data-komi-quest-rewards]');
                questPanel?.addEventListener('click',event=>{
                    const button=event.target.closest('[data-quest-reward-id]');
                    if(!button || button.disabled || !questPanel.contains(button))return;
                    void komiDailyQuestRewardRead('claim',button.dataset.questRewardId);
                });
                if(komiQuestRewardState.owner===currentUser.authUserId &&
                    komiQuestRewardState.data) komiQuestRewardPaint();
                else void komiDailyQuestRewardRead();
            }
        }

        let avatarDraft = null;
        let profileSavePending = false;

        function handleAvatarFileUpload(event) {
            const file = event.target.files[0];
            const owner = currentUser?.authUserId || currentUser?.username;
            avatarDraft = null;
            if (!file || !owner) return;
            if (!file.type.startsWith('image/')) {
                komiStatusFeedback('Выберите изображение.');
                return;
            }
            const image = new Promise((resolve, reject) => {
                const reader = new FileReader();
                reader.onerror = () => reject(new Error('Не удалось прочитать файл.'));
                reader.onload = () => {
                    const preview = new Image();
                    preview.onerror = () => reject(new Error('Не удалось открыть изображение.'));
                    preview.onload = () => {
                        try {
                            const canvas = document.createElement('canvas');
                            const scale = Math.min(1, 320 / Math.max(preview.width, preview.height));
                            canvas.width = Math.max(1, Math.round(preview.width * scale));
                            canvas.height = Math.max(1, Math.round(preview.height * scale));
                            canvas.getContext('2d').drawImage(preview, 0, 0, canvas.width, canvas.height);
                            canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('Не удалось подготовить изображение.')), 'image/jpeg', .78);
                        } catch (error) { reject(error); }
                    };
                    preview.src = reader.result;
                };
                reader.readAsDataURL(file);
            });
            const draft = avatarDraft = { owner, image };
            image.then(() => {
                if (avatarDraft === draft) komiStatusFeedback('Фото выбрано. Нажмите «Сохранить».');
            }, error => {
                if (avatarDraft !== draft) return;
                avatarDraft = null;
                komiStatusFeedback(error.message);
            });
        }

        async function uploadAvatarToStorage(blob, owner) {
            const filename = owner + '/' + crypto.randomUUID() + '.jpg';
            const storage = _supabase.storage.from('avatars');
            const { error } = await storage.upload(filename, blob, {
                contentType: 'image/jpeg', upsert: false, cacheControl: '3600'
            });
            if (error) throw new Error('Не удалось загрузить аватар. ' + error.message);
            return komiVersionUploadedAvatar(storage.getPublicUrl(filename).data?.publicUrl);
        }

        async function updateUserProfile(button) {
            if (!currentUser || profileSavePending) return;
            const { username, authUserId } = currentUser;
            if (!authUserId || !_supabase) {
                komiStatusFeedback('Войдите в аккаунт Komi через Google или email для сохранения профиля.');
                return;
            }
            const displayName = document.getElementById('newDisplayName')?.value.trim() || '';
            const status = (document.getElementById('newStatusText')?.value || '').trim().slice(0, 100);
            if (displayName && displayName.length < 2) {
                komiStatusFeedback('Имя должно содержать хотя бы 2 символа.');
                return;
            }
            const draft = avatarDraft?.owner === authUserId ? avatarDraft : null;
            profileSavePending = true;
            if (button) button.disabled = true;
            try {
                const fields = { display_name: displayName.slice(0, 40), bio: status };
                if (draft) {
                    const blob = await draft.image;
                    if (currentUser?.authUserId !== authUserId) return;
                    draft.url ||= await uploadAvatarToStorage(blob, authUserId);
                    fields.avatar_url = draft.url;
                }
                if (currentUser?.authUserId !== authUserId) return;
                const columns = 'display_name,avatar_url,bio,created_at';
                const profiles = _supabase.from('komi_profiles');
                let { data: saved, error } = await profiles.update(fields)
                    .eq('user_id', authUserId).select(columns).maybeSingle();
                if (error) throw error;
                if (!saved && currentUser?.authUserId === authUserId) {
                    ({ data: saved, error } = await _supabase.from('komi_profiles')
                        .insert({ user_id: authUserId, username: komiSafeAccountUsername(username, authUserId), ...fields }).select(columns).single());
                    if (error) throw error;
                }
                if (!saved || currentUser?.authUserId !== authUserId) return;
                applySavedKomiProfile(username, saved);
                if (avatarDraft === draft) avatarDraft = null;
                saveData();
                render();
                komiStatusFeedback('Профиль сохранён.');
            } catch (error) {
                if (currentUser?.authUserId === authUserId) komiStatusFeedback('Не удалось сохранить профиль. ' + error.message);
            } finally {
                profileSavePending = false;
                if (button) button.disabled = false;
            }
        }

        const pendingFolderWrites = new Set();
        let komiFolderLoadEpoch = 0;
        function komiFolderNameAllowed(name) {
            const normalized = String(name ?? '');
            const reserved = new Set(['__proto__','constructor','prototype','Просмотрено','В планах',
                'Смотрю','Отложено','Брошено','Любимые']);
            return normalized.length>=1 && normalized.length<=40 &&
                normalized===normalized.trim() && !/[\x00-\x1F\x7F]/.test(normalized) &&
                !reserved.has(normalized);
        }
        function komiLegacyFolderSnapshot(username) {
            const legacy = safeParse(localStorage.getItem('komi_custom_folders'),{});
            return legacy && typeof legacy==='object' &&
                Object.prototype.hasOwnProperty.call(legacy,username) &&
                legacy[username] && typeof legacy[username]==='object'
                ? legacy[username] : null;
        }
        function komiFolderImportableCount(username) {
            const archived = komiLegacyFolderSnapshot(username);
            if (!archived) return 0;
            return Object.keys(archived).filter(name=>komiFolderNameAllowed(name)).length;
        }
        async function createCustomFolder() {
            if (!currentUser?.authUserId || !_supabase) { openAuthModal('login'); return; }
            const {username,authUserId:owner} = currentUser;
            const name = String(document.getElementById('newFolderNameInput')?.value||'').trim();
            if (!komiFolderNameAllowed(name)) {
                komiStatusFeedback('Название папки: от 1 до 40 символов, без служебных названий.');
                return;
            }
            if (Object.prototype.hasOwnProperty.call(userCustomFolders[username]||{},name)) {
                komiStatusFeedback('Такая папка уже существует.');return;
            }
            const key=owner+':folder:'+name;
            if(pendingFolderWrites.has(key))return;
            pendingFolderWrites.add(key);
            try{
                const {data,error}=await _supabase.from('komi_custom_folders')
                    .insert({user_id:owner,name}).select('name').single();
                if(error)throw error;
                if(!data||data.name!==name)throw new Error('Сервер не подтвердил папку.');
                if(currentUser?.authUserId!==owner)return;
                userCustomFolders[username] ||= Object.create(null);
                ++komiFolderLoadEpoch;
                userCustomFolders[username][name]=[];
                saveData();render();komiStatusFeedback('Папка создана.');
            }catch(error){
                if(currentUser?.authUserId===owner)
                    komiStatusFeedback('Не удалось создать папку: '+error.message);
            }finally{pendingFolderWrites.delete(key)}
        }
        async function deleteCustomFolder(folderName) {
            if(!currentUser?.authUserId||!_supabase){openAuthModal('login');return}
            const {username,authUserId:owner}=currentUser;
            if(!komiFolderNameAllowed(folderName)||
                !Object.prototype.hasOwnProperty.call(userCustomFolders[username]||{},folderName))return;
            if(!confirm('Удалить папку «'+folderName+'» и её записи? Сами аниме не удаляются.'))return;
            const key=owner+':folder:'+folderName;
            if(pendingFolderWrites.has(key))return;
            pendingFolderWrites.add(key);
            try{
                const {data,error}=await _supabase.from('komi_custom_folders').delete()
                    .eq('user_id',owner).eq('name',folderName).select('name');
                if(error)throw error;
                if(!Array.isArray(data)||!data.some(x=>x.name===folderName))
                    throw new Error('Сервер не подтвердил удаление.');
                if(currentUser?.authUserId!==owner)return;
                ++komiFolderLoadEpoch;
                delete userCustomFolders[username][folderName];
                if(profileActiveTab===folderName)profileActiveTab='Просмотрено';
                saveData();render();komiStatusFeedback('Папка удалена.');
            }catch(error){
                if(currentUser?.authUserId===owner)
                    komiStatusFeedback('Не удалось удалить папку: '+error.message);
            }finally{pendingFolderWrites.delete(key)}
        }
        // The legacy browser archive is not identity proof. Import only after
        // the authenticated owner explicitly opts in to copying these local files.
        async function importLocalCustomFolders() {
            if(!currentUser?.authUserId||!_supabase){openAuthModal('login');return}
            const {username,authUserId:owner}=currentUser;
            const archive=komiLegacyFolderSnapshot(username);
            if(!archive){komiStatusFeedback('Локальных папок не найдено.');return}
            if(!confirm('Перенести локальные папки из этого браузера в текущий аккаунт? Проверьте, что эти папки ваши. Сохранённые в облаке записи не будут заменены.'))return;
            const key=owner+':import-local-folders';
            if(pendingFolderWrites.has(key))return;
            pendingFolderWrites.add(key);
            try{
                const folderNames=Object.keys(archive).filter(komiFolderNameAllowed);
                if(folderNames.length>80) throw new Error('Слишком много локальных папок для одного переноса (максимум 80).');
                const folderRows=folderNames.map(name=>({user_id:owner,name}));
                const itemRows=[];
                for(const name of folderNames) {
                    const seen=new Set();
                    for(const raw of Array.isArray(archive[name])?archive[name]:[]){
                        const id=Number(raw);
                        if(!Number.isSafeInteger(id)||id<=0||seen.has(id))continue;
                        seen.add(id);itemRows.push({user_id:owner,folder_name:name,anime_id:id});
                    }
                }
                if(folderRows.length){
                    const {error}=await _supabase.from('komi_custom_folders').upsert(folderRows,{
                        onConflict:'user_id,name',ignoreDuplicates:true
                    });
                    if(error)throw error;
                }
                for(let i=0;i<itemRows.length;i+=100){
                    const {error}=await _supabase.from('komi_folder_items')
                        .upsert(itemRows.slice(i,i+100),{
                            onConflict:'user_id,folder_name,anime_id',ignoreDuplicates:true
                        });
                    if(error)throw error;
                }
                if(currentUser?.authUserId!==owner)return;
                await komiLoadCloudFolders(owner,username);
                komiStatusFeedback('Локальные папки перенесены. Исходная копия сохранена.');
                render();
            }catch(error){
                if(currentUser?.authUserId===owner)
                    komiStatusFeedback('Перенос не завершён: '+error.message);
            }finally{pendingFolderWrites.delete(key)}
        }

        async function postToProfileWall(profileOwner) {
            if (!currentUser) { openAuthModal('login'); return; }
            const input = document.getElementById('wallMessageInput');
            const text = input ? input.value.trim() : '';
            if (!text) return;

            if (!profileWalls[profileOwner]) profileWalls[profileOwner] = [];
            profileWalls[profileOwner].unshift({
                author: currentUser.username,
                text,
                time: new Date().toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'})
            });

            saveData();
            input.value = '';
            render();
        }

        async function deleteWallMessage(profileOwner, msgIndex) {
            if (!confirm('Удалить это сообщение?')) return;
            if (profileWalls[profileOwner]) {
                profileWalls[profileOwner].splice(msgIndex, 1);
                saveData();
                render();
            }
        }

        function cleanAnimeDescriptionText(value) {
            return window.KomiDescription?.clean(value) || '';
        }
        function cleanAnimeDescription(value) {
            return escapeFriendHtml(cleanAnimeDescriptionText(value));
        }
        // Shikimori's legacy REST image API exposes original and preview sizes.
        // Prefer the smaller size in cards without rewriting saved anime metadata.
        function komiCardPosterSource(raw, catalog = false) {
            const original = komiSafeUrl(raw) || '/anime-artwork.svg';
            const usePreview = /^https:\/\/shikimori\.(?:one|io)\/system\/animes\/original\/[0-9]+\.jpg(?:\?[0-9]+)?$/i.test(original);
            const preferred = usePreview ? original.replace('/system/animes/original/', '/system/animes/preview/') : original;
            const format = catalog && typeof komiCatalogPosterUrl === 'function' ? komiCatalogPosterUrl :
                typeof komiCachedPosterUrl === 'function' ? komiCachedPosterUrl : null;
            const proxied = format ? format(preferred) : preferred;
            return {preferred:proxied, original:usePreview ? original : '', direct:proxied !== preferred ? preferred : ''};
        }
        // Shared, URL-sanitized artwork resolver for the home hero and player.
        // The live site previously referenced animeArtwork without defining it.
        function animeArtwork(anime) {
            // Full-size backgrounds must not use the small /preview/ card image.
            // Compact catalog cards retain their existing bandwidth-saving previews.
            let source = komiSafeUrl(anime?.banner || anime?.poster) || '/anime-artwork.svg';
            // Never stretch the tiny Shikimori preview into the fullscreen hero.
            // Keep preview handling for compact catalog cards in komiCardPosterSource.
            if (/^https:\/\/shikimori\.(?:io|one)\/system\/animes\/preview\/[1-9]\d*\.jpe?g(?:\?\d+)?$/i.test(source)) {
                source = source.replace('/system/animes/preview/', '/system/animes/original/');
            }
            const compact = currentView === 'home' || window.matchMedia?.('(max-width: 767px)').matches;
            return typeof komiCachedPosterUrl === 'function' ? komiCachedPosterUrl(source, compact ? 768 : 1280) : source;
        }
        function komiCardPosterFallback(img) {
            if (!img) return;
            const direct = String(img.dataset?.posterDirect || '');
            if (direct && !img.dataset.posterTriedDirect && /^https:\/\//i.test(direct)) {
                img.dataset.posterTriedDirect = '1';
                img.src = direct;
                return;
            }
            const source = String(img.dataset?.posterOriginal || '');
            if (source && !img.dataset.posterTriedOriginal && /^https:\/\//i.test(source)) {
                img.dataset.posterTriedOriginal = '1';
                img.src = source;
                return;
            }
            // Eager/recommendation cards retry the same bounded HTTPS chain
            // as observed home and catalog posters.
            let alternatives = [];
            try { alternatives = JSON.parse(img.dataset.posterAlternates || '[]'); } catch (_) {}
            if (Array.isArray(alternatives)) {
                let index = Number(img.dataset.posterAlternateIndex || 0);
                while (index < Math.min(5, alternatives.length)) {
                    const candidate = window.komiNormalizeHomePosterUrl?.(alternatives[index++]);
                    img.dataset.posterAlternateIndex = String(index);
                    if (candidate && candidate !== img.src) { img.src = candidate; return; }
                }
            }
            img.onerror = null;
            if (!String(img.src).endsWith('/anime-artwork.svg')) img.src = '/anime-artwork.svg';
        }
        function renderKomiCatalogCard(anime) {
            return renderCard(anime, {variant:'catalog'});
        }
        function renderCard(anime, {variant='catalog', deferArtwork=true, profileStatus=null, libraryStatus=null} = {}) {
            const id=String(anime.id);
            if (!/^[1-9][0-9]{0,14}$/.test(id)) return '';
            const year=komiAnimeYear(anime);
            const type=komiCatalogType(anime);
            const score=Number(anime.shikiRating);
            const rating=Number.isFinite(score) && score>0 && score<=10 ? score.toFixed(1) : '';
            const name=escapeFriendHtml(anime.title||anime.originalTitle||'Без названия');
            const ukTitle=globalThis.KomiLocale?.media(anime).title;
            const inCatalog=variant==='catalog';
            // The legacy eager year grid also uses 'discovery' without the home poster observer.
            const onHome=variant==='discovery' && deferArtwork;
            const watchRelated=variant==='watch-related';
            const homePoster=onHome && typeof window !== 'undefined' && typeof window.komiHomePosterSource === 'function';
            const source=homePoster ? window.komiHomePosterSource(anime) :
                typeof window !== 'undefined' && typeof window.komiCatalogCardPosterSource === 'function'
                    ? window.komiCatalogCardPosterSource(anime,inCatalog)
                    : komiCardPosterSource(anime.poster || anime.banner,inCatalog);
            const episodeText=KomiPlayerCore.posterEpisodeLabel(anime,id,type);
            const facts=[year,type];
            if (inCatalog && !KomiPlayerCore.catalogListingWatchable(anime,id) && KomiPlayerCore.announcedRelease(anime,year)) facts.push('Анонс');
            else if (type !== 'Фильм') {
                const countLabel=KomiPlayerCore.episodeCardLabel(KomiPlayerCore.episodeInventory(anime,id));
                if (countLabel) facts.push(countLabel);
            }
            const libraryProgress=libraryStatus !== null ? komiLibraryEpisodeProgressData(anime,libraryStatus) : null;
            const metadata=[...new Set(facts.map(value=>String(value ?? '').trim()).filter(Boolean))]
                .map(escapeFriendHtml).join(' · ');
            const imageAttrs=inCatalog ? (source.preferred==='/anime-artwork.svg' ? 'src' : 'data-komi-poster-src') +
                '="' + escapeFriendHtml(source.preferred) + '" data-komi-catalog-poster' :
                (watchRelated || !deferArtwork) ? 'src="' + escapeFriendHtml(source.preferred) + '"' :
                'src="/anime-artwork.svg" data-komi-lazy-src="' + escapeFriendHtml(source.preferred) + '"';
            const link='<a class="komi-discovery-card" href="/anime/' + id + '" aria-label="' +
                [name, metadata, rating ? 'Оценка ' + rating : ''].filter(Boolean).join(' · ') + '">' +
                '<span class="komi-discovery-poster"><img ' + imageAttrs +
                ' width="240" height="360" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer"' +
                (source.direct ? ' data-poster-direct="' + escapeFriendHtml(source.direct) + '"' : '') +
                (source.original ? ' data-poster-original="' + escapeFriendHtml(source.original) + '"' : '') +
                (homePoster ? ' data-komi-home-poster' : '') +
                (source.preferred === '/anime-artwork.svg' ? ' data-komi-poster-state="fallback"' : '') +
                (source.alternates?.length ? ' data-poster-alternates="' + escapeFriendHtml(JSON.stringify(source.alternates)) + '"' : '') +
                (inCatalog || homePoster ? '>' : ' data-komi-onerror="komiCardPosterFallback(this)">') +
                '<span class="komi-missing-cover" aria-hidden="true"' + (ukTitle?' data-komi-uk="'+escapeFriendHtml(ukTitle)+'"':'') + '>' + name + '</span>' +
                (rating ? '<span class="komi-discovery-rating" aria-hidden="true">★ ' + rating + '</span>' : '') +
                (episodeText ? '<span class="stream-episodes">' + escapeFriendHtml(episodeText) + '</span>' : '') +
                (libraryProgress ? '<span class="komi-library-cover-progress" aria-hidden="true" style="--komi-library-percent:'+(libraryProgress.count/libraryProgress.total*100)+'%"></span>' : '') +
                '</span><span class="komi-discovery-copy"><strong' + (ukTitle?' data-komi-uk="'+escapeFriendHtml(ukTitle)+'"':'') + '>' + name + '</strong> <small>' + metadata + '</small>' +
                (rating ? '<span class="komi-a11y-text">Оценка ' + rating + '</span>' : '') + '</span></a>';
            if (watchRelated) return link;
            const savingStatus = profileStatus !== null && pendingAnimeStatuses.has(currentUser?.authUserId + ':' + id);
            const statusControl = profileStatus === null ? '' :
                '<label class="profile-card-status"><span class="komi-a11y-text">Статус: '+name+'</span><select data-profile-list-status'+
                (savingStatus?' disabled aria-busy="true"':'')+'>' +
                ['', 'Смотрю', 'В планах', 'Просмотрено', 'Отложено', 'Брошено'].map(status =>
                    '<option value="'+status+'"'+(profileStatus===status?' selected':'')+'>'+(status||'Без статуса')+'</option>'
                ).join('')+'</select></label>';
            const savedCard = profileStatus !== null || libraryStatus !== null;
            const quarantined = KomiPlayerCore.isQuarantinedCvhAnime(id);
            const watchable = savedCard
                ? ((!quarantined && !KomiPlayerCore.announcedRelease(anime,year)) || komiCatalogPlayable(anime))
                : (anime.komiDetailsLoaded || quarantined ? komiCatalogPlayable(anime)
                    : KomiPlayerCore.catalogListingWatchable(anime,id));
            const savedPlay = watchable && savedCard ?
                '<button class="komi-saved-card-play" type="button" data-komi-card-play="' + id + '" aria-label="Смотреть: ' + name + '">' +
                '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path fill="currentColor" d="M8 5v14l11-7z"/></svg>Смотреть</button>' : '';
            return '<article class="komi-catalog-card komi-motion-card komi-editorial-card komi-poster-card" data-komi-anime-id="' + id +
                '"' + (onHome ? ' data-komi-home-card' : '') + (savedCard ? ' data-komi-saved-card' : '') +
                (watchable ? ' data-komi-card-watch="inline"' : '') +
                (libraryStatus !== null ? ' data-library-search="'+escapeFriendHtml(komiNormalizeCatalogSearch([anime.title,anime.originalTitle,anime.englishTitle,anime.english].filter(Boolean).join(' ')))+'"' : '') +
                '><div class="komi-poster-card-body">' + link +
                '<div class="komi-poster-actions"><div class="komi-poster-overlay" data-komi-card-panel></div></div></div>'+savedPlay+statusControl+
                (libraryStatus !== null ? komiLibraryEpisodeProgress(libraryProgress) : '')+'</article>';
        }

        let komiRouletteRun = 0;
        let komiRoulettePool = [];
        let komiRouletteCatalogKey = '';
        let komiRouletteLastId = null;
        const komiRoulettePosterCache = new Map();

        // "Случайное аниме" means something the visitor can actually watch.
        // Anime without episode sources remains available in the full catalog.
        function komiRandomPlayableAnime(items) {
            const unique = new Map();
            for (const item of items || []) {
                if (!item || item.id == null) continue;
                if (KomiPlayerCore.isQuarantinedCvhAnime(item.id) && !komiCatalogPlayable(item)) continue;
                const cardCount = Number(item.episodeCount) || 0;
                const realSources = Array.isArray(item.episodes) &&
                    item.episodes.some(ep => ep && (Object.values(ep.sources || {}).some(Boolean) || ep.url));
                if (cardCount > 0 || realSources) unique.set(String(item.id), item);
            }
            return [...unique.values()];
        }

        function komiPreloadRoulettePoster(url, maxWait = 1600) {
            const safe = typeof url === 'string' && /^https:\/\//i.test(url.trim()) ? url.trim() : '';
            if (!safe) return Promise.resolve('');
            if (komiRoulettePosterCache.has(safe)) return komiRoulettePosterCache.get(safe);
            const pending = new Promise(resolve => {
                const image = new Image();
                let settled = false;
                const finish = result => {
                    if (settled) return;
                    settled = true;
                    clearTimeout(timeout);
                    image.onload = image.onerror = null;
                    resolve(result);
                };
                const timeout = setTimeout(() => finish(''), maxWait);
                image.onload = () => finish(safe);
                image.onerror = () => finish('');
                image.src = typeof komiCachedPosterUrl === 'function' ? komiCachedPosterUrl(safe) : safe;
            });
            komiRoulettePosterCache.set(safe, pending);
            if (komiRoulettePosterCache.size > 80) {
                komiRoulettePosterCache.delete(komiRoulettePosterCache.keys().next().value);
            }
            return pending;
        }

        async function komiResolveRoulettePoster(item) {
            const primary = await komiPreloadRoulettePoster(item?.poster, 1600);
            if (primary) return primary;
            const banner = await komiPreloadRoulettePoster(item?.banner, 900);
            if (banner) return banner;
            // Use the anime's verified MAL/Shikimori ID, never a fuzzy title match.
            const id = Number(item?.shikimoriId || item?.id);
            if (!Number.isSafeInteger(id) || id < 1) return '';
            const controller = new AbortController();
            const timeout = setTimeout(() => controller.abort(), 3000);
            try {
                const response = await fetch('https://graphql.anilist.co', {
                    method: 'POST',
                    headers: {'Content-Type': 'application/json', Accept: 'application/json'},
                    body: JSON.stringify({
                        query: 'query ($id: Int) { Media(idMal: $id, type: ANIME) { coverImage { extraLarge large medium } } }',
                        variables: {id}
                    }),
                    signal: controller.signal
                });
                if (!response.ok) return '';
                const json = await response.json();
                const cover = json?.data?.Media?.coverImage;
                const candidate = cover?.extraLarge || cover?.large || cover?.medium;
                return await komiPreloadRoulettePoster(candidate, 1800);
            } catch {
                return '';
            } finally {
                clearTimeout(timeout);
            }
        }

        function closeKomiRoulette() {
            ++komiRouletteRun;
            document.getElementById('randomRouletteModal')?.classList.remove('active');
            document.getElementById('rouletteContainer')?.classList.remove('is-loading');
        }

        function randomAnimeWithAnimation() {
            const feedWaiting = komiHomeFeedMode && !komiCatalogSearchReady;
            komiStartCatalogFromHomeFeed?.();
            const mood = document.getElementById('komiRouletteMood')?.value || 'all';
            const allPlayable = feedWaiting ? [] : komiRandomPlayableAnime(animeList);
            const genres = {fantasy:['фэнтези','fantasy'],comedy:['комедия','comedy'],romance:['романтика','romance'],action:['экшен','боевик','action']};
            const items = allPlayable.filter(item => {
                if (mood === 'all') return true;
                if (mood === 'short') return Number(item.episodeCount) > 0 && Number(item.episodeCount) <= 12;
                if (mood === 'top') return Number(item.shikiRating || item.score || item.rating || 0) >= 8.5;
                const values = [item.genres, item.genre].flat(Infinity).filter(Boolean).map(g => String(g?.name || g).toLowerCase());
                return (genres[mood] || []).some(genre => values.some(value => value.includes(genre)));
            });
            const modal = document.getElementById('randomRouletteModal');
            const imgEl = document.getElementById('rouletteImage');
            const titleEl = document.getElementById('rouletteTitle');
            if (!modal || !imgEl || !titleEl) return;
            const run = ++komiRouletteRun;
            const retry = document.getElementById('rouletteRetry');
            if (retry) retry.hidden = Boolean(items.length);
            if (!items.length) {
                titleEl.textContent = catalogInitialLoadComplete && !feedWaiting
                    ? (allPlayable.length ? 'По этому фильтру пока нет подходящих аниме. Выбери другой.' : 'Пока нет аниме с доступными сериями')
                    : 'Каталог загружается. Повтори попытку через несколько секунд.';
                imgEl.src = '/anime-artwork.svg';
                imgEl.alt = 'Нет подходящего аниме';
                imgEl.style.opacity = '1';
                document.getElementById('rouletteContainer')?.classList.remove('is-loading');
                if (catalogInitialLoadFailed && (!catalogInitialLoadComplete || feedWaiting)) {
                    titleEl.textContent = 'Не удалось загрузить каталог. Попробуй снова.';
                }
                if (!catalogInitialLoadComplete && !komiCatalogLoadPending)
                    void loadDataFromCloud();
                modal.classList.add('active');
                return;
            }
            playSound();
            modal.classList.add('active');
            const container = document.getElementById('rouletteContainer');
            const byId = new Map(items.map(item => [String(item.id), item]));
            const key = items.map(item => String(item.id)).join('|');
            if (!komiRoulettePool.length || key !== komiRouletteCatalogKey) {
                komiRoulettePool = [...byId.keys()];
                for (let i = komiRoulettePool.length - 1; i > 0; i--) {
                    const j = Math.floor(Math.random() * (i + 1));
                    [komiRoulettePool[i], komiRoulettePool[j]] =
                        [komiRoulettePool[j], komiRoulettePool[i]];
                }
                komiRouletteCatalogKey = key;
            }
            let finalId = komiRoulettePool.pop();
            if (items.length > 1 && finalId === String(komiRouletteLastId)) {
                const alternative = komiRoulettePool.pop();
                if (alternative) {
                    komiRoulettePool.unshift(finalId);
                    finalId = alternative;
                }
            }
            const finalItem = byId.get(finalId) || items[0];
            komiRouletteLastId = String(finalItem.id);
            let imageToken = 0;
            const finalPoster = komiResolveRoulettePoster(finalItem);

            function showSpinTitle(item) {
                titleEl.textContent = item.title || item.originalTitle || 'Аниме';
                imgEl.alt = 'Постер: ' + titleEl.textContent;
                imgEl.style.opacity = '0';
                container?.classList.add('is-loading');
                const token = ++imageToken;
                komiPreloadRoulettePoster(item.poster, 850).then(url => {
                    if (!url || token !== imageToken || run !== komiRouletteRun ||
                        !modal.classList.contains('active')) return;
                    imgEl.src = url;
                    imgEl.style.opacity = '1';
                    container?.classList.remove('is-loading');
                });
            }

            let step = 0;
            let previousId = finalId;
            function spinStep() {
                if (run !== komiRouletteRun || !modal.classList.contains('active')) return;
                if (step < 7) {
                    let option = items[Math.floor(Math.random() * items.length)];
                    if (items.length > 1 && String(option.id) === String(previousId))
                        option = items.find(item => String(item.id) !== String(previousId)) || option;
                    previousId = String(option.id);
                    showSpinTitle(option);
                    step++;
                    setTimeout(spinStep, 100 + step * 35);
                    return;
                }
                showSpinTitle(finalItem);
                const token = imageToken;
                // Give the final picture time to load. An unsuccessful provider
                // shows a monochrome fallback, never the poster of another anime.
                Promise.all([
                    Promise.race([
                        finalPoster,
                        new Promise(resolve => setTimeout(() => resolve(''), 3600))
                    ]),
                    new Promise(resolve => setTimeout(resolve, 1000))
                ]).then(([poster]) => {
                    if (run !== komiRouletteRun || token !== imageToken ||
                        !modal.classList.contains('active')) return;
                    imgEl.src = poster || '/anime-artwork.svg';
                    imgEl.style.opacity = '1';
                    container?.classList.remove('is-loading');
                    if (poster && poster !== finalItem.poster) {
                        finalItem.poster = poster;
                    }
                    setTimeout(() => {
                        if (run !== komiRouletteRun || !modal.classList.contains('active')) return;
                        modal.classList.remove('active');
                        openWatchModal(String(finalItem.id));
                    }, 600);
                });
            }
            spinStep();
        }

        let protectedFriendRequests = [];
        let protectedFriendList = { owner: null, idsByName: new Map() };
        let protectedFriendSent = { owner: null, names: new Set() };

        function friendsFor(username) {
            if (username !== currentUser?.username || protectedFriendList.owner !== currentUser?.authUserId) return [];
            return [...protectedFriendList.idsByName.keys()];
        }
        async function loadProtectedFriends() {
            const uid = currentUser?.authUserId;
            if (!uid || !_supabase) return;
            const [requests, friendships, outgoing] = await Promise.all([
                _supabase.from('komi_friend_requests').select('id,sender_id').eq('receiver_id', uid).eq('status', 'pending'),
                _supabase.from('komi_friendships').select('user_a,user_b'),
                _supabase.from('komi_friend_requests').select('receiver_id').eq('sender_id', uid).eq('status', 'pending')
            ]);
            if (requests.error || friendships.error || outgoing.error) throw requests.error || friendships.error || outgoing.error;
            const friendIds = friendships.data.map(row => row.user_a === uid ? row.user_b : row.user_a);
            const ids = [...new Set([...friendIds, ...requests.data.map(row => row.sender_id), ...outgoing.data.map(row => row.receiver_id)])];
            const profiles = ids.length
                ? await _supabase.from('komi_profiles').select('user_id,username,display_name,avatar_url').in('user_id', ids)
                : { data: [] };
            if (profiles.error) throw profiles.error;
            if (currentUser?.authUserId !== uid) return;
            const profileRows = profiles.data || [];
            const names = new Map(profileRows.filter(row => row.username).map(row => [row.user_id, row.username]));
            // Google usernames are internal ownership keys, not display labels.
            for (const row of profileRows) {
                if (!row.username) continue;
                const profile = userProfiles[row.username] || (userProfiles[row.username] = {});
                const displayName = typeof row.display_name === 'string' ? row.display_name.trim() : '';
                profile.displayName = displayName.slice(0, 40);
                profile.publicAvatarUserId = row.user_id;
                profile.avatar = komiSafeAvatarUrl(row.avatar_url);
            }
            protectedFriendList = {
                owner: uid,
                idsByName: new Map(friendIds.filter(id => names.has(id)).map(id => [names.get(id), id]))
            };
            protectedFriendSent = {
                owner: uid,
                names: new Set(outgoing.data.map(row => names.get(row.receiver_id)).filter(Boolean))
            };
            protectedFriendRequests = requests.data.map(row => ({
                owner: uid, id: row.id, name: names.get(row.sender_id) || 'Пользователь'
            }));
            updateNotificationsUI();
            renderFriendsDrawer();
            // Update only the friend widget; avoid resetting profile forms and scroll.
            window.KomiProfileUI?.refreshFriends?.(friendsFor(currentUser.username));
            window.KomiFriendRooms?.refresh();
        }

        async function respondProtectedFriendRequest(id, accept) {
            try {
                const { error } = await _supabase.rpc('komi_respond_friend_request', {
                    p_request_id: id, p_accept: accept
                });
                if (error) throw error;
                await loadProtectedFriends();
            } catch (error) {
                alert('Не удалось обработать заявку: ' + error.message);
            }
        }

        async function sendFriendRequest(targetUsername) {
            const sender = currentUser?.authUserId;
            if (!sender) { openAuthModal('login'); return; }
            if (currentUser.username === targetUsername) return;
            try {
                const { data: target, error: lookupError } = await _supabase.from('komi_profiles')
                    .select('user_id').eq('username', targetUsername).maybeSingle();
                if (lookupError) throw lookupError;
                if (!target) throw new Error('Профиль пользователя недоступен.');
                if (currentUser?.authUserId !== sender) return;
                if (target.user_id === sender || friendsFor(currentUser.username).includes(targetUsername)) return;
                const { error } = await _supabase.from('komi_friend_requests')
                    .insert({ sender_id: sender, receiver_id: target.user_id });
                if (error) throw error;
                if (currentUser?.authUserId === sender) {
                    if (protectedFriendSent.owner !== sender) protectedFriendSent = {owner:sender,names:new Set()};
                    protectedFriendSent.names.add(targetUsername);
                    renderFriendsDrawer();
                }
                await loadProtectedFriends().catch(e => console.warn('Обновление заявок:', e.message));
                if (currentUser?.authUserId === sender) alert('Заявка отправлена.');
            } catch (error) {
                if (currentUser?.authUserId === sender) alert('Не удалось отправить заявку: ' + error.message);
            }
        }

        async function removeFriend(friendUsername) {
            const uid = currentUser?.authUserId;
            const friendId = uid && protectedFriendList.owner === uid && protectedFriendList.idsByName.get(friendUsername);
            if (!friendId || !confirm("Удалить " + friendUsername + " из друзей?")) return;
            try {
                const { error } = await _supabase.rpc("komi_remove_friend", { p_friend_id: friendId });
                if (error) throw error;
                if (currentUser?.authUserId !== uid) return;
                await loadProtectedFriends();
                if (currentUser?.authUserId === uid) openProfile(friendUsername);
            } catch (error) {
                if (currentUser?.authUserId === uid) alert("Не удалось удалить друга: " + error.message);
            }
        }

        function closeSearchDropdown() {
            const dd = document.getElementById('searchDropdown');
            if (dd) dd.classList.remove('active');
        }
        const komiSearchField = document.getElementById('searchInput');
        const komiSearchClear = document.getElementById('komiSearchClear');
        const komiSearchClose = document.getElementById('komiSearchClose');
        function syncKomiSearchActions() {
            if (komiSearchClear) komiSearchClear.hidden = !komiSearchField?.value;
        }
        komiSearchClear?.addEventListener('click', () => {
            komiSearchField.value = '';
            komiSearchField.dispatchEvent(new Event('input', {bubbles:true}));
            komiSearchField.focus();
            showSearchDropdown();
        });
        komiSearchField?.addEventListener('input', syncKomiSearchActions);
        syncKomiSearchActions();
        document.addEventListener('pointerdown', function(e) {
            if (!e.target.closest('.search-container')) closeSearchDropdown();
        });
        document.addEventListener('keydown', function(e) {
            if (e.key === 'Escape' && !e.defaultPrevented) { closeSearchDropdown(); document.getElementById('searchInput')?.blur(); }
        });

        // Build search suggestions with DOM nodes, never interpolated HTML or
        // inline JavaScript from catalog metadata.
        function komiPaintSearchListStatus(button) {
            const details = button.querySelector('.komi-search-item-details');
            const status = komiViewingStatus(button.dataset.komiSearchAnimeId);
            let badge = details?.querySelector('.komi-search-item-status');
            if (!status) { badge?.remove(); return; }
            if (!details) return;
            if (!badge) {
                badge = document.createElement('small');
                badge.className = 'komi-search-item-status';
                details.append(badge);
            }
            badge.textContent = status;
        }
        function komiRefreshSearchListStatuses() {
            const dropdown = document.querySelector('#searchDropdown.active');
            dropdown?.querySelectorAll('[data-komi-search-anime-id]').forEach(komiPaintSearchListStatus);
            window.KomiCardStatus?.refreshSearch?.(dropdown);
        }
        function komiSearchSuggestion(anime, compact = false) {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'search-dropdown-item';
            button.dataset.komiSearchAnimeId = String(anime.id);
            button.addEventListener('click', () => selectAnimeFromSearch(String(anime.id)));

            const art = document.createElement('span');
            art.className = 'komi-search-poster';
            const poster = document.createElement('img');
            poster.width = compact ? 28 : 38;
            poster.height = compact ? 42 : 57;
            poster.alt = '';
            poster.loading = 'lazy';
            poster.decoding = 'async';
            const fallback = '/anime-artwork.svg';
            poster.addEventListener('error', () => { poster.src = fallback; }, {once:true});
            poster.addEventListener('load', () => { art.dataset.komiCoverReady = ''; }, {once:true});
            poster.src = komiSafeUrl(anime.poster) || komiSafeUrl(anime.banner) || fallback;
            if (compact) art.classList.add('komi-search-poster-compact');
            art.append(poster);
            const details = document.createElement('span');
            details.className = 'komi-search-item-details';
            const name = document.createElement('b');
            name.textContent = String(anime.title || 'Без названия');
            details.append(name);
            const subtitle = document.createElement('small');
            subtitle.className = 'komi-search-card-meta';
            const type = komiCatalogType(anime);
            const inventory = KomiPlayerCore.episodeInventory(anime,anime.id);
            const episodes = KomiPlayerCore.episodeCardLabel(inventory,type==='Фильм') || komiSearchSeasonLabel(anime);
            subtitle.textContent = [komiAnimeYear(anime),type,episodes].filter(Boolean).join(' · ');
            details.append(subtitle);
            const score = Number(anime.shikiRating);
            if (komiCatalogAnnounced(anime) || (Number.isFinite(score) && score > 0 && score <= 10)) {
                const rating = document.createElement('span');
                rating.className = 'komi-search-card-rating';
                rating.textContent = komiCatalogAnnounced(anime) ? 'Анонс' : '★ ' + score.toFixed(1);
                art.append(rating);
            }
            button.append(art,details);
            komiPaintSearchListStatus(button);
            const playable = komiCatalogPlayable(anime);
            const result = playable ? window.KomiHybridSearch?.titleResultRow(button,anime,id=>{
                window.KomiHybridSearch?.closeHeaderSearch?.(false);
                closeSearchDropdown();
                void openWatchModal(id);
            }) || button : button;
            const quick = window.KomiCardStatus?.createSearchStatus?.(String(anime.id),name.textContent);
            if (!quick) return result;
            const row = result === button ? document.createElement('div') : result;
            row.classList.add('komi-search-catalog-row');
            if (result === button) row.append(button);
            row.append(quick);
            return row;
        }

        let komiHeaderYearCache={},komiHeaderYearRevision=-1;
        function komiHeaderSearchYears(){
            if(komiHeaderYearCache.source!==animeList || komiHeaderYearRevision!==komiCatalogRevision){
                const years=[...new Set(animeList.filter(Boolean).map(komiAnimeYear).filter(value=>/^\d{4}$/.test(String(value))).map(String))];
                komiHeaderYearCache={source:animeList,years};
                komiHeaderYearRevision=komiCatalogRevision;
            }
            return komiHeaderYearCache.years;
        }
        function komiHeaderYearMatch(anime) {
            const year=window.KomiHybridSearch?.year;
            return anime && (!year || String(komiAnimeYear(anime))===year);
        }
        function komiRenderHeaderTitles(dropdown,elements){
            if(window.KomiHybridSearch?.renderTitleResults)
                window.KomiHybridSearch.renderTitleResults(dropdown,komiHeaderSearchYears(),elements);
            else dropdown.replaceChildren(...elements);
        }
        function showSearchDropdown() {
            const dd = document.getElementById('searchDropdown');
            if (!dd) return;
            const query = document.getElementById('searchInput')?.value.trim() || '';
            if (window.KomiHybridSearch?.isUsers(query)) {
                komiBindPremiumClient();
                window.KomiHybridSearch.showUsers({
                    dropdown:dd, query, client:_supabase, user:currentUser,
                    onProfile:openProfile
                });
                return;
            }
            if (query) { handleInstantSearch(query); return; }
            const heading = document.createElement('div');
            heading.textContent = 'Популярное';
            heading.style.cssText = 'padding:5px 10px;font-size:10px;color:var(--text-muted)';
            const items=[];
            for(const anime of animeList){
                if(komiHeaderYearMatch(anime))items.push(komiSearchSuggestion(anime,true));
                if(items.length===5)break;
            }
            if(!items.length){
                const empty=document.createElement('div');
                empty.className='komi-search-results-head';
                empty.setAttribute('role','status');
                empty.textContent='Пока нет тайтлов для этого года.';
                items.push(empty);
            }
            komiRenderHeaderTitles(dd,[heading,...items]);
            dd.classList.add('active');
        }
        function komiSearchSeasonLabel(anime) {
            const title = String(anime.title || '');
            const type = komiCatalogType(anime);
            if (['Special','Спецвыпуск','OVA'].includes(type)) return 'Спецвыпуск';
            const season = title.match(/(?:\bseason\s*|(?:^|\s)сезон\s*)(\d{1,2})(?:\b|$)|(?:\s)(\d{1,2})(?:-?й)?(?:\s+сезон)?(?:\s*[:.]|$)/iu);
            if (season && (type === 'Сериал' || /season|сезон/iu.test(season[0]))) return 'Сезон ' + (season[1] || season[2]);
            const sequel = new RegExp('^' + title.replace(/[.*+?^$${}()|[\]\\]/g,'\\$&') + ' (?:[2-9]|[1-9][0-9])(?:\\s*[:.]|$)','iu');
            const related = type === 'Сериал' && animeList.some(other => sequel.test(String(other.title || '')) && komiCatalogType(other) === 'Сериал');
            return type === 'Сериал' && related ? 'Сезон 1' : '';
        }
        function komiPrimaryTitleMatch(anime, queries) {
            const type = komiCatalogType(anime);
            const title = komiNormalizeCatalogSearch(anime.title || '');
            if (type !== 'Сериал' || /(?:\s\d{1,2}|\sсезон\s\d{1,2})(?:\s|$)/u.test(title)) return false;
            return queries.some(query => title === query || title.endsWith(' ' + query));
        }

        // The dialog updates its own suggestions until the visitor asks for the catalog.
        function submitKomiHeaderSearch() {
            const raw = document.getElementById('searchInput')?.value.trim().slice(0,120) || '';
            const year=window.KomiHybridSearch?.year || 'Все';
            if ((!raw && year==='Все') || window.KomiHybridSearch?.isUsers(raw)) return;
            catalogSearchQuery = raw;
            catalogVisibleCount = komiCatalogPageSize();
            catalogFilterGenre = 'Все';
            catalogFilterYear = year;
            komiResetCatalogExtraFilters();
            catalogFilterType = 'Все';
            catalogDubLanguage = '';
            catalogCollection = 'all';
            catalogCategory = 'all';
            komiCatalogRestorePending = false;
            window.KomiHybridSearch?.closeHeaderSearch?.(false);
            closeSearchDropdown();
            if (currentView !== 'catalog') {
                navigate('catalog');
            } else komiCatalogStateChanged();
        }
        function handleKomiHeaderSearchKeys(event) {
            if (event.defaultPrevented || event.isComposing || event.altKey || event.ctrlKey || event.metaKey) return;
            const input = document.getElementById('searchInput');
            const dropdown = document.getElementById('searchDropdown');
            const inInput = event.target === input;
            const inActions = event.target === komiSearchClear || event.target === komiSearchClose;
            if (!input || !dropdown || (!inInput && !inActions && !dropdown.contains(event.target))) return;
            const expanded = dropdown.classList.contains('active');
            if (event.key === 'Enter' && inInput) {
                const first = expanded && dropdown.querySelector('button:is(.search-dropdown-item,.komi-search-user-result):not([disabled])');
                event.preventDefault();
                if (first) first.click();
                else if (!window.KomiHybridSearch?.isUsers(input.value)) submitKomiHeaderSearch();
                return;
            }
            if (!expanded) return;
            if (event.key === 'Escape') {
                event.preventDefault();
                input.focus({preventScroll:true});
                closeSearchDropdown();
                return;
            }
            if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
            const results = [...dropdown.querySelectorAll('button:is(.search-dropdown-item,.komi-search-user-result):not([disabled])')];
            if (!results.length) return;
            const here = results.indexOf(event.target);
            if (!inInput && here < 0) return;
            const next = event.key === 'ArrowDown' ? (here + 1) % results.length
                : here < 0 ? results.length - 1 : here - 1;
            event.preventDefault();
            const target=next<0?input:results[next];
            target.focus({preventScroll:true});
            if(next>=0){
                const item=target.getBoundingClientRect(),panel=dropdown.getBoundingClientRect();
                const tabs=dropdown.querySelector('.komi-search-mode-tabs');
                const top=Math.max(panel.top,tabs?.getBoundingClientRect().bottom||panel.top)+4;
                if(item.top<top)dropdown.scrollTop-=top-item.top;
                else if(item.bottom>panel.bottom-4)dropdown.scrollTop+=item.bottom-panel.bottom+4;
            }
        }
        document.querySelector('#searchInput')?.closest('.search-container')?.addEventListener('keydown',handleKomiHeaderSearchKeys);

        function komiRefreshOpenTitleSearch() {
            const dropdown = document.getElementById('searchDropdown');
            const input = document.getElementById('searchInput');
            const query = input?.value.trim();
            if (!dropdown?.classList.contains('active') || window.KomiHybridSearch?.isUsers(query)) return;
            const focused = document.activeElement;
            const resultId = dropdown.contains(focused) && focused?.dataset.komiSearchAnimeId;
            const viewAll = dropdown.contains(focused) && focused?.classList.contains('komi-search-view-all');
            const scrollTop = dropdown.scrollTop;
            if (query) handleInstantSearch(query,true);
            else showSearchDropdown();
            if (!resultId && !viewAll) return;
            const next = resultId ? [...dropdown.querySelectorAll('[data-komi-search-anime-id]')]
                .find(result => result.dataset.komiSearchAnimeId === resultId) : dropdown.querySelector('.komi-search-view-all');
            if (next) {
                dropdown.scrollTop = scrollTop;
                next.focus({preventScroll:true});
                next.scrollIntoView({block:'nearest',behavior:'instant'});
            } else input?.focus({preventScroll:true});
        }

        function handleInstantSearch(q, preservePartialResults = false) {
            const dd = document.getElementById('searchDropdown');
            if (!dd) return;
            const input = String(q || '');
            if (window.KomiHybridSearch?.isUsers(input)) {
                komiBindPremiumClient();
                window.KomiHybridSearch.showUsers({
                    dropdown:dd, query:input, client:_supabase, user:currentUser,
                    onProfile:openProfile
                });
                return;
            }
            const queries = komiCatalogSearchTerms(input);
            if (!queries.length) {
                dd.replaceChildren();
                dd.classList.remove('active');
                return;
            }
            if (!preservePartialResults) komiStartCatalogFromHomeFeed?.();
            const scores = komiCatalogSearchScores(queries);
            const ranked = [...scores.entries()].filter(([anime])=>komiHeaderYearMatch(anime)).map(([anime, score]) => [anime, score +
                (score >= 50 && komiPrimaryTitleMatch(anime, queries) ? 30 : 0)])
                .sort((a,b)=>b[1]-a[1]||(Number(b[0].shikiRating)||0)-(Number(a[0].shikiRating)||0));
            const matches = ranked.map(([anime])=>anime);
            const results = matches.slice(0,24);
            // A low-ID batch can briefly replace the ranked first screen while
            // the full index is loading. Keep the visible suggestions usable.
            if (preservePartialResults && !results.length && !komiCatalogSearchReady && !catalogInitialLoadFailed &&
                dd.querySelector('[data-komi-search-anime-id]')) return;
            const progress = komiCatalogSearchProgress();
            const elements=results.map(a=>komiSearchSuggestion(a));
            if (ranked[0]?.[1]>=40 && ranked[0][1]<50) {
                const hint=document.createElement('div');
                hint.className='komi-search-correction';
                hint.textContent='Возможно, вы имели в виду:';
                hint.style.cssText='padding:8px 10px;color:var(--text-muted,#a7a7a7);font-size:12px';
                elements.unshift(hint);
            }
            if (progress || !results.length) {
                const status = document.createElement('div');
                status.setAttribute('role', 'status');
                status.textContent = progress || 'По запросу «' + input.trim() + '» ничего не найдено. Проверьте название.';
                status.style.cssText = 'padding:16px;color:#a7a7a7;font-size:12px;text-align:center';
                elements.unshift(status);
            }
            if (komiCatalogSearchReady || results.length || catalogInitialLoadFailed) {
                const retry = catalogInitialLoadFailed && !komiCatalogSearchReady;
                const action = document.createElement('button');
                action.type = 'button';
                action.className = 'komi-search-view-all';
                action.textContent = retry ? 'Повторить загрузку' : komiCatalogSearchReady ? 'Все результаты · ' + matches.length : 'Открыть каталог';
                action.addEventListener('click', retry ? () => void loadDataFromCloud() : submitKomiHeaderSearch);
                elements.push(action);
            }
            komiRenderHeaderTitles(dd,elements);
            dd.classList.add('active');
            dd.scrollTop=0;
        }

        function selectAnimeFromSearch(id) {
            window.KomiHybridSearch?.closeHeaderSearch?.(false);
            closeSearchDropdown();
            if (/^[1-9][0-9]{0,11}$/.test(id)) location.assign('/anime/' + id);
        }

        let komiApiSearchController;
        async function searchAnimeFromAPI() {
            komiApiSearchController?.abort();
            const controller = komiApiSearchController = new AbortController();
            const query = document.getElementById('apiSearchTitle').value.trim();
            const results = document.getElementById('apiSearchResultsList');
            results.style.display = 'block';
            results.textContent = query ? 'Поиск в базе Shikimori…' : 'Введите название аниме.';
            if (!query) return;
            const timer = setTimeout(() => controller.abort(), 15000);
            try {
                const target = 'https://shikimori.me/api/animes?search='+encodeURIComponent(query)+'&limit=6';
                const response = await fetch('https://api.allorigins.win/raw?url='+encodeURIComponent(target), {signal:controller.signal});
                if (!response.ok) throw Error('HTTP '+response.status);
                const rows = await response.json();
                if (!Array.isArray(rows)) throw Error('Некорректный ответ каталога');
                if (komiApiSearchController !== controller || !results.isConnected || document.getElementById('apiSearchTitle').value.trim() !== query) return;
                results.replaceChildren();
                if (!rows.length) results.textContent = 'Ничего не найдено.';
                for (const anime of rows) {
                    const button = document.createElement('button');
                    button.type = 'button'; button.className = 'search-dropdown-item';
                    button.textContent = (anime.russian || anime.name || 'Без названия')+' · '+(anime.aired_on?.slice(0,4) || 'Год не указан');
                    button.onclick = () => {
                        const poster = anime.image?.original ? new URL(anime.image.original,'https://shikimori.me').href : '';
                        fillFormWithAnimeData({id:anime.id, title:anime.russian || anime.name, poster, score:anime.score || 0,
                            year:anime.aired_on?.slice(0,4) || '', type:anime.kind === 'movie' ? 'Фильм' : 'Сериал',
                            synopsis:anime.description || '', genres:[], images:poster ? [poster] : []});
                    };
                    results.append(button);
                }
            } catch (error) {
                if (komiApiSearchController === controller && results.isConnected)
                    results.textContent = 'Не удалось выполнить поиск. Проверьте соединение и повторите.';
            } finally { clearTimeout(timer); }
        }

        async function importTopSeasonalAnime() {
            const resultsContainer = document.getElementById('apiSearchResultsList');
            resultsContainer.innerHTML = '<div style="padding: 5px; font-size: 11px; color: var(--text-muted);">Импорт из топа Shikimori...</div>';
            resultsContainer.style.display = 'block';

            try {
                const targetUrl = `https://shikimori.me/api/animes?order=popularity&limit=40`;
                const proxyUrl = `https://api.allorigins.win/raw?url=${encodeURIComponent(targetUrl)}`;

                const res = await fetch(proxyUrl);
                if (!res.ok) throw new Error('Ошибка');

                const data = await res.json();
                if (data && data.length > 0) {
                    const randomAnime = data[Math.floor(Math.random() * data.length)];
                    const posterUrl = randomAnime.image?.original ? `https://shikimori.me${randomAnime.image.original}` : 'https://cdn.myanimelist.net/images/anime/1122/96435.jpg';
                    fillFormWithAnimeData({
                        id:randomAnime.id,
                        title: randomAnime.russian || randomAnime.name,
                        poster: posterUrl,
                        score: randomAnime.score || '8.8',
                        year: randomAnime.aired_on ? randomAnime.aired_on.split('-')[0] : '2026',
                        type: randomAnime.kind === 'movie' ? 'Фильм' : 'Сериал',
                        synopsis: randomAnime.description || 'Популярное аниме.',
                        genres: [],
                        images: [posterUrl]
                    });
                }
            } catch(e) {
                resultsContainer.innerHTML = `<div style="padding: 5px; font-size: 11px; color: #eaeaea;">Ошибка загрузки.</div>`;
            }
        }

        function fillFormWithAnimeData(animeData) {
            const idInput = document.getElementById('animeShikimoriId');
            if (idInput && animeData.id && !idInput.readOnly) idInput.value = animeData.id;
            document.getElementById('animeTitle').value = animeData.title || '';
            document.getElementById('animePoster').value = animeData.poster || '';
            document.getElementById('animeShikiRating').value = animeData.score || '8.5';
            document.getElementById('animeScreenshots').value = animeData.images.join(', ');
            document.getElementById('animeYear').value = animeData.year || '2026';
            document.getElementById('animeType').value = animeData.type || 'Сериал';
            document.getElementById('animeDesc').value = animeData.synopsis || '';
            document.getElementById('apiSearchResultsList').style.display = 'none';
        }

        let komiAdminVerified = false;
        async function requireServerAdmin(silent = false, membershipOnly = false) {
            const uid = currentUser?.authUserId;
            if (!_supabase || !uid) {
                komiAdminVerified = false;
                renderHeaderUser();
                if (!silent) alert('Войдите в подтверждённый аккаунт Supabase.');
                return false;
            }
            try {
                const {data, error} = await _supabase.rpc('komi_is_admin');
                const verified = !error && data === true && currentUser?.authUserId === uid;
                komiAdminVerified = verified;
                renderHeaderUser();
                if (!verified && !silent) alert('Нет прав администратора. Права выдаёт только владелец Supabase.');
                if (!verified || membershipOnly) return verified;
                // Membership discovery alone is not authorization to open privileged UI.
                // The database independently enforces AAL2 for every privileged operation.
                const assurance = await _supabase.auth.mfa.getAuthenticatorAssuranceLevel();
                if (currentUser?.authUserId !== uid) return false;
                if (assurance.error || assurance.data?.currentLevel !== 'aal2') {
                    if (!silent) location.assign('/admin-security.html');
                    return false;
                }
                return true;
            } catch (error) {
                komiAdminVerified = false;
                renderHeaderUser();
                if (!silent) alert('Проверка администратора недоступна.');
                console.warn('Komi admin role check:',error.message);
                return false;
            }
        }
        let komiAdminUiLoader = null;
        async function komiEnsureAdminUI() {
            if (!komiAdminVerified || !currentUser?.authUserId) return false;
            const verifiedUid = currentUser.authUserId;
            if (typeof window.komiMountAdminUI !== 'function') {
                if (!komiAdminUiLoader) {
                    komiAdminUiLoader = new Promise((resolve, reject) => {
                        const script = document.createElement('script');
                        script.src = '/komi-admin-ui.js?v=20261128-one-use-codes';
                        script.async = true;
                        script.onload = resolve;
                        script.onerror = () => reject(new Error('Admin UI could not load'));
                        document.head.appendChild(script);
                    });
                }
                try {
                    await komiAdminUiLoader;
                } catch (error) {
                    komiAdminUiLoader = null;
                    console.warn('Komi admin UI load:', error.message);
                    alert('Не удалось открыть редактор. Повторите попытку.');
                    return false;
                }
            }
            // Account switching or logout while loading must revoke access.
            if (!komiAdminVerified || currentUser?.authUserId !== verifiedUid ||
                typeof window.komiMountAdminUI !== 'function') return false;
            return window.komiMountAdminUI();
        }

        async function openAdminPanel() {
            if (!(await requireServerAdmin()) || !(await komiEnsureAdminUI())) return;
            const modal = document.getElementById('adminModal');
            const content = document.getElementById('adminModalContent');
            content.replaceChildren();
            const heading = document.createElement('h2');
            heading.textContent = 'Панель администратора';
            heading.style.cssText = 'margin:0 0 14px;font-size:22px';
            const close = document.createElement('button');
            close.type='button';close.className='modal-close';close.textContent='×';
            close.setAttribute('aria-label','Закрыть админ-панель');
            close.onclick=()=>modal.classList.remove('active');
            const actions = document.createElement('div');
            actions.style.cssText='display:flex;flex-wrap:wrap;gap:10px;margin-bottom:15px';
            const add = document.createElement('button');
            add.className='btn-glow';add.textContent='+ Добавить аниме';
            add.onclick=()=>{modal.classList.remove('active');openAddModal();};
            const backup = document.createElement('button');
            backup.className='btn-secondary';backup.textContent='Скачать список JSON';
            backup.onclick=()=>exportBackup();
            const referrals = document.createElement('button');
            referrals.className='btn-secondary';referrals.textContent='Промокоды и рефералы';
            referrals.onclick=()=>window.komiMountReferralAdmin?.(content,_supabase,openAdminPanel);
            const premium = document.createElement('button');
            premium.className='btn-secondary';premium.textContent='✦ Выдать Premium';
            premium.onclick=()=>window.komiMountPremiumAdmin?.(content,_supabase,openAdminPanel);
            const security = document.createElement('a');
            security.className='btn-secondary';security.textContent='Безопасность (2FA)';
            security.href='/admin-security.html';security.target='_blank';security.rel='noopener noreferrer';
            actions.append(add,backup,referrals,premium,security);
            const input = document.createElement('input');
            input.type='search';input.className='form-control';
            input.placeholder='Поиск по названию или Shikimori ID';
            input.setAttribute('aria-label','Поиск аниме для редактирования');
            input.style.cssText='margin:0 0 12px;width:100%';
            const list = document.createElement('div');
            list.id='komiAdminResults';
            list.style.cssText='max-height:55vh;overflow:auto;display:grid;gap:8px';
            input.addEventListener('input',()=>komiRenderAdminResults(input.value));
            content.append(close,heading,actions,input,list);
            modal.classList.add('active');
            komiRenderAdminResults('');
            input.focus();
        }
        function komiRenderAdminResults(term) {
            const list = document.getElementById('komiAdminResults');
            if (!list) return;
            const search = String(term || '').trim().toLowerCase();
            const matches = animeList.filter(a =>
                !search || String(a.id).includes(search) ||
                String(a.title || '').toLocaleLowerCase('ru').includes(search)).slice(0,80);
            list.replaceChildren();
            for (const item of matches) {
                const row=document.createElement('div');
                row.style.cssText='display:flex;gap:12px;align-items:center;justify-content:space-between;padding:9px 12px;border:1px solid #333;border-radius:12px';
                const label=document.createElement('span');
                label.textContent=String(item.title||'Аниме')+' · #'+String(item.id);
                const button=document.createElement('button');
                button.type='button';button.className='btn-secondary';button.textContent='Редактировать';
                button.addEventListener('click',()=>{
                    document.getElementById('adminModal')?.classList.remove('active');
                    openAddModal(String(item.id));
                });
                row.append(label,button);
                list.append(row);
            }
            if (!matches.length) list.textContent='Аниме не найдено.';
        }
        function exportBackup() {
            if (!komiAdminVerified || !currentUser?.authUserId) return;
            const blob = new Blob([JSON.stringify(animeList)],{type:'application/json'});
            const url=URL.createObjectURL(blob);
            const a=document.createElement('a');
            a.href=url;a.download='komi_anime_cards_backup.json';a.click();
            setTimeout(()=>URL.revokeObjectURL(url),2000);
        }
        async function deleteAnime() {
            alert('Удаление отключено для сохранности архива. Редактирование доступно через защищённую панель.');
        }

        function renderGenresCheckboxes(selectedGenres = []) {
            const container = document.getElementById('genresCheckboxList');
            const selected = selectedGenres.map(window.KomiGenreMoods.canonicalName);
            container.innerHTML = availableGenresList.map(g => `
                <label style="display:flex; align-items:center; gap:5px; font-size:11px; cursor:pointer;">
                    <input type="checkbox" class="genre-checkbox" value="${g}" ${selected.includes(g) ? 'checked' : ''}> ${g}
                </label>
            `).join('');
        }

        function komiAnimeFormError(message, field = null) {
            const form = document.getElementById('animeForm');
            if (!form) return;
            let error = form.querySelector('[data-komi-anime-form-error]');
            if (!error) {
                error = document.createElement('p');
                error.id = 'komiAnimeFormError';
                error.dataset.komiAnimeFormError = '';
                error.setAttribute('role', 'alert');
                form.prepend(error);
            }
            error.textContent = message;
            error.hidden = false;
            if (field) {
                field.setAttribute('aria-invalid', 'true');
                field.setAttribute('aria-describedby', error.id);
                field.focus();
            }
        }

        function komiResetAnimeFormErrors(form) {
            const error = form.querySelector('[data-komi-anime-form-error]');
            if (error) { error.textContent = ''; error.hidden = true; }
            form.querySelectorAll('[aria-describedby="komiAnimeFormError"]').forEach(field => {
                field.removeAttribute('aria-invalid');
                field.removeAttribute('aria-describedby');
            });
        }

        async function openAddModal(editId = null) {
            if (!(await requireServerAdmin()) || !(await komiEnsureAdminUI())) return;
            const modal=document.getElementById('addModal');
            if (!modal) return;
            const form=document.getElementById('animeForm');
            form.reset();
            komiResetAnimeFormErrors(form);
            const animeId=document.getElementById('animeShikimoriId');
            animeId.readOnly=false;
            document.getElementById('editAnimeId').value='';
            document.getElementById('episodesList').replaceChildren();
            renderGenresCheckboxes();
            if (editId) {
                const numeric=Number(editId);
                if (!Number.isSafeInteger(numeric)||numeric<1) return;
                const {data:row,error}=await _supabase.from('anime_catalog')
                    .select('shikimori_id,data').eq('shikimori_id',numeric).maybeSingle();
                if (error || !row || !(await requireServerAdmin(true))) {
                    alert('Не удалось получить данные аниме для правки.');
                    return;
                }
                const a=row.data || {};
                document.getElementById('editAnimeId').value=String(row.shikimori_id);
                animeId.value=String(row.shikimori_id);
                animeId.readOnly=true;
                document.getElementById('animeTitle').value=a.title||'';
                document.getElementById('animePoster').value=a.poster||'';
                document.getElementById('animeHeroBanner').value=a.banner_url||a.bannerUrl||'';
                document.getElementById('animeHeroVideo').value=a.banner_video_url||a.bannerVideoUrl||a.bannerVideo||'';
                document.getElementById('animeShikiRating').value=a.shikiRating||'';
                document.getElementById('animeScreenshots').value=(a.screenshots||[]).join(', ');
                document.getElementById('animeTrailer').value=a.trailer||'';
                document.getElementById('animeYear').value=a.year||'';
                document.getElementById('animeType').value=a.type||'';
                document.getElementById('animeDesc').value=a.desc||'';
                renderGenresCheckboxes(a.genres||[a.genre].filter(Boolean));
                if (Array.isArray(a.episodes)) {
                    for (const ep of a.episodes) {
                        const sources=ep.sources || (ep.url?{'Default':ep.url}:{});
                        for (const [source,url] of Object.entries(sources)) {
                            addEpisodeField();
                            const group=document.getElementById('episodesList').lastElementChild;
                            group.querySelector('.ep-season').value=String(ep.season||1);
                            group.querySelector('.ep-title').value=String(ep.title||'Эпизод');
                            group.querySelector('.ep-source-name').value=String(source);
                            group.querySelector('.ep-url').value=String(url||'');
                        }
                    }
                }
            }
            modal.classList.add('active');
        }

        function closeAddModal() { komiApiSearchController?.abort(); document.getElementById('addModal')?.classList.remove('active'); }
        
        function addEpisodeField() {
            const div = document.createElement('div');
            div.style.cssText = "display:flex; gap:5px; margin-top:5px; align-items:center; flex-wrap:wrap; background:var(--bg-input); padding:6px; border-radius:6px;";
            div.innerHTML = `
                <input type="number" class="form-control ep-season" value="1" min="1" style="width:50px;">
                <input type="text" class="form-control ep-title" value="Эпизод" style="flex:1; min-width:70px;">
                <input type="text" class="form-control ep-source-name" value="Kodik" style="width:80px;">
                <input type="text" class="form-control ep-url" placeholder="iframe код или mp4..." style="flex:2; min-width:140px;" required>
            `;
            document.getElementById('episodesList').appendChild(div);
        }

        async function saveAnimeForm(event) {
            event.preventDefault();
            if (!(await requireServerAdmin())) return;
            const uid=currentUser?.authUserId;
            const form=document.getElementById('animeForm');
            if (!form || form.dataset.komiSaving === 'true') return;
            komiResetAnimeFormErrors(form);
            const invalid = form.querySelector(':invalid');
            if (invalid) {
                komiAnimeFormError('Проверьте обязательное поле и формат введённого значения.', invalid);
                return;
            }
            const editId=String(document.getElementById('editAnimeId').value||'');
            const rawId=String(document.getElementById('animeShikimoriId').value||'');
            if (!/^[1-9][0-9]{0,11}$/.test(rawId)) {
                komiAnimeFormError('Укажите действительный числовой Shikimori ID.', document.getElementById('animeShikimoriId'));
                return;
            }
            const id=Number(rawId);
            if (!Number.isSafeInteger(id)||id<1 || (editId && editId!==rawId)) return;
            const title=document.getElementById('animeTitle').value.trim().slice(0,200);
            const poster=document.getElementById('animePoster').value.trim().slice(0,2000);
            if (!title || !poster.startsWith('https://')) {
                komiAnimeFormError('Введите название и безопасную HTTPS-ссылку на постер.', document.getElementById(!title ? 'animeTitle' : 'animePoster'));
                return;
            }
            const bannerUrl = String(document.getElementById('animeHeroBanner')?.value||'').trim();
            const videoUrl = String(document.getElementById('animeHeroVideo')?.value||'').trim();
            const validMedia = (raw, video=false) => {
                if(!raw) return true;
                if(raw.length>2000) return false;
                try {
                    const url = new URL(raw);
                    return url.protocol==='https:'&&!url.username&&!url.password&&!url.port&&(!video||/\.(mp4|webm)$/i.test(url.pathname));
                } catch { return false; }
            };
            if(!validMedia(bannerUrl)||!validMedia(videoUrl,true)) {
                komiAnimeFormError('Баннер должен быть HTTPS-ссылкой, видео — прямой HTTPS-ссылкой на MP4 или WebM.', document.getElementById(!validMedia(bannerUrl) ? 'animeHeroBanner' : 'animeHeroVideo'));
                return;
            }
            const episodesByKey=new Map();
            for(const group of document.querySelectorAll('#episodesList > div')) {
                const season=Number(group.querySelector('.ep-season')?.value);
                const epTitle=String(group.querySelector('.ep-title')?.value||'').trim().slice(0,200);
                const source=String(group.querySelector('.ep-source-name')?.value||'Плеер 1').trim().slice(0,90);
                const url=String(group.querySelector('.ep-url')?.value||'').trim();
                if(!url)continue;
                if(!Number.isInteger(season)||season<1||season>100||!epTitle||url.length>4096) {
                    komiAnimeFormError('Проверьте номер сезона, название и адрес серии.', group.querySelector('.ep-season'));
                    return;
                }
                const key=season+'_'+epTitle;
                if(!episodesByKey.has(key))episodesByKey.set(key,{season,title:epTitle,sources:{}});
                episodesByKey.get(key).sources[source]=url;
            }
            const episodes=[...episodesByKey.values()];
            const submit = form.querySelector('[type="submit"]');
            form.dataset.komiSaving = 'true';
            form.setAttribute('aria-busy', 'true');
            if (submit) submit.disabled = true;
            try {
            const {data:old,error:readError}=await _supabase.from('anime_catalog')
                .select('data').eq('shikimori_id',id).maybeSingle();
            if (readError || (editId && !old) || (!editId && old)) {
                komiAnimeFormError(readError ? 'Не удалось прочитать тайтл. Повторите сохранение.' : (editId?'Аниме больше не найдено.':'Такое аниме уже существует. Откройте редактирование.'));
                return;
            }
            if (uid!==currentUser?.authUserId || !(await requireServerAdmin(true))) return;
            const previous=old?.data||{};
            const genreValues=[...document.querySelectorAll('#genresCheckboxList .genre-checkbox:checked')].map(x=>x.value);
            const screenshots=document.getElementById('animeScreenshots').value.split(',').map(x=>x.trim()).filter(x=>x.startsWith('https://')).slice(0,20);
            const rating=Number(document.getElementById('animeShikiRating').value);
            const data={...previous,id:String(id),shikimoriId:id,title,poster,
                banner_url:bannerUrl,banner_video_url:videoUrl,
                shikiRating:Number.isFinite(rating)&&rating>=0&&rating<=10?rating:0,
                year:document.getElementById('animeYear').value.trim().slice(0,10),
                type:document.getElementById('animeType').value.trim().slice(0,32)||'Сериал',
                desc:document.getElementById('animeDesc').value.slice(0,20000),
                trailer:document.getElementById('animeTrailer').value.trim().slice(0,2000),
                screenshots,genres:genreValues,genre:genreValues[0]||''};
            // Keep original episodes whenever the editor has no episode sources.
            if (episodes.length) data.episodes=episodes;
            const now=new Date().toISOString();
            let result;
            if (editId) result=await _supabase.from('anime_catalog')
                .update({data,updated_at:now}).eq('shikimori_id',id).select('shikimori_id').single();
            else result=await _supabase.from('anime_catalog')
                .insert({shikimori_id:id,data,updated_at:now}).select('shikimori_id').single();
            if (result.error || !result.data || Number(result.data.shikimori_id)!==id) {
                komiAnimeFormError('Не удалось сохранить аниме. Введённые данные сохранены в форме — повторите попытку.');
                return;
            }
            if (uid!==currentUser?.authUserId) return;
            const episodeCount=Array.isArray(data.episodes)?data.episodes.length:Number(data.episodeCount)||0;
            const {mainCount, extraCount}=KomiPlayerCore.episodeInventory({episodes:data.episodes, episodeCount},id);
            // The admin write does not return the public view's computed dub flags.
            const card={...data,episodeCount,mainEpisodeCount:mainCount,extraEpisodeCount:extraCount,komiVerifiedDubMask:null,episodes:[]};
            window.KomiHeroArt?.invalidateMetadata?.(String(id));
            const index=animeList.findIndex(item=>String(item.id)===rawId);
            if(index>=0)animeList[index]=card;
            else animeList.push(card);
            ++komiCatalogRevision;
            closeAddModal();
            render();
            komiStatusFeedback('Аниме сохранено.');
            } catch {
                if (uid === currentUser?.authUserId) komiAnimeFormError('Связь с каталогом прервалась. Проверьте подключение и повторите сохранение.');
            } finally {
                delete form.dataset.komiSaving;
                form.removeAttribute('aria-busy');
                if (submit) submit.disabled = false;
            }
        }

        let komiSessionAudioSettled;
        const komiSessionAudioReady = new Promise(resolve => { komiSessionAudioSettled = resolve; });
        window.komiSignalPlaybackAccountReady = komiSessionAudioSettled;
        window.komiWaitForPlaybackAccount = () => {
            if (!_supabase || komiSessionResolved) return null;
            return new Promise(resolve => {
                const timer = setTimeout(resolve, 1000);
                komiSessionAudioReady.then(() => { clearTimeout(timer); resolve(); });
            });
        };
        const komiGoogleAudioKey = 'komi_google_signup_audio_v1';
        function komiRegisterAudioLanguage() {
            return window.KomiPlayerCore?.playbackAudioLanguage(document.getElementById('regAudioLanguage')?.value) || '';
        }
        function komiClearGoogleAudio() {
            try { window.sessionStorage?.removeItem(komiGoogleAudioKey); } catch {}
        }
        async function komiReadSessionAudio(authUser) {
            const saved = KomiPlayerCore.playbackAudioLanguage(authUser.user_metadata?.preferred_audio_language);
            let pending;
            try { pending = JSON.parse(window.sessionStorage.getItem(komiGoogleAudioKey) || 'null'); } catch {}
            if (!pending || authUser.app_metadata?.provider !== 'google') return saved;
            // One-time, same-tab intent from Google registration. It must never
            // overwrite an established account or run on an old restored session.
            komiClearGoogleAudio();
            const now = Date.now(), created = Date.parse(authUser.created_at);
            const choice = KomiPlayerCore.playbackAudioLanguage(pending.choice);
            if (saved || !choice || !(pending.started <= created && created <= now &&
                now - pending.started <= 10 * 60 * 1000)) return saved;
            try {
                const { data, error } = await _supabase.auth.getUser();
                if (error || data?.user?.id !== authUser.id) return saved;
                const verified = KomiPlayerCore.playbackAudioLanguage(data.user.user_metadata?.preferred_audio_language);
                if (verified) return verified;
                const result = await _supabase.auth.updateUser({data:{preferred_audio_language:choice}});
                if (result.error || result.data?.user?.id !== authUser.id) throw result.error || Error('Account changed');
                return KomiPlayerCore.playbackAudioLanguage(result.data.user.user_metadata?.preferred_audio_language);
            } catch {
                komiStatusFeedback('Язык озвучки не сохранился. Его можно выбрать в настройках профиля.');
                return saved;
            }
        }
        const komiAudioSaves = new Set();
        async function komiSaveAccountAudio(form, owner) {
            if (!_supabase || !owner || owner !== currentUser?.authUserId || komiAudioSaves.has(owner)) return;
            const field = form.querySelector('select');
            const button = form.querySelector('button');
            const status = form.querySelector('[data-komi-account-audio-status]');
            const choice = KomiPlayerCore.playbackAudioLanguage(field.value);
            if ((currentUser.audioLanguage || '') === choice) {
                status.textContent = 'Язык озвучки уже сохранён.';
                return;
            }
            komiAudioSaves.add(owner);
            field.disabled = button.disabled = true;
            form.setAttribute('aria-busy','true');
            status.textContent = 'Сохраняем…';
            try {
                const {data:{session},error:sessionError} = await _supabase.auth.getSession();
                if (sessionError || session?.user?.id !== owner || currentUser?.authUserId !== owner)
                    throw sessionError || Error('Account changed');
                const {data,error} = await _supabase.auth.updateUser({data:{preferred_audio_language:choice || null}});
                if (error || data?.user?.id !== owner) throw error || Error('Account changed');
                if (currentUser?.authUserId !== owner) return;
                currentUser.audioLanguage = KomiPlayerCore.playbackAudioLanguage(data.user.user_metadata?.preferred_audio_language);
                status.textContent = 'Язык озвучки сохранён.';
                if (!form.isConnected) komiStatusFeedback(status.textContent);
            } catch {
                if (currentUser?.authUserId === owner) {
                    status.textContent = 'Не удалось сохранить язык. Попробуйте ещё раз.';
                    if (!form.isConnected) komiStatusFeedback(status.textContent);
                }
            } finally {
                komiAudioSaves.delete(owner);
                field.disabled = button.disabled = false;
                form.setAttribute('aria-busy','false');
            }
        }
        const komiPartyLobbyOAuthKey = 'komi-pending-party-lobby';
        let komiPendingPartyLobby = null;
        function komiClearPartyLobbyOAuth() {
            try { sessionStorage.removeItem(komiPartyLobbyOAuthKey); } catch {}
        }
        function komiRouteWatchPartyLobby(hasAccount) {
            if (location.pathname !== '/') return;
            const q = new URLSearchParams(location.search);
            const fromLink = q.get('watch-party') === '1';
            if (fromLink) {
                const title = q.get('title') || '';
                komiPendingPartyLobby = !title || /^[1-9][0-9]{0,9}$/.test(title) ? {title, at:Date.now()} : null;
                komiClearPartyLobbyOAuth();
                q.delete('watch-party');
                q.delete('title');
                history.replaceState(history.state,'','/'+(q.size?'?'+q.toString():'')+location.hash);
            }
            // Existing room invitations take precedence over the create-lobby link.
            let invite = q.get('party');
            try { invite ||= sessionStorage.getItem('komi-pending-party-invite'); } catch {}
            if (/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(invite || '')) {
                komiPendingPartyLobby = null;
                komiClearPartyLobbyOAuth();
                return;
            }
            if (!hasAccount) {
                if (fromLink && komiPendingPartyLobby) openAuthModal('login','Войди в аккаунт Komi, чтобы смотреть аниме вместе и присоединяться к комнатам.');
                return;
            }
            let intent = komiPendingPartyLobby;
            if (!intent && !fromLink) {
                try { intent = JSON.parse(sessionStorage.getItem(komiPartyLobbyOAuthKey)); } catch {}
            }
            if (!intent) return;
            const launch = () => {
                if (typeof window.openWatchPartyHub !== 'function') return;
                komiPendingPartyLobby = null;
                komiClearPartyLobbyOAuth();
                if (Number.isFinite(intent.at) && intent.at <= Date.now() && Date.now() - intent.at < 15 * 60 * 1000 &&
                    (intent.title === '' || /^[1-9][0-9]{0,9}$/.test(String(intent.title)))) {
                    void window.openWatchPartyHub(intent.title);
                }
            };
            if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded',launch,{once:true});
            else launch();
        }
        window.komiRouteWatchPartyLobby = komiRouteWatchPartyLobby;

        function komiShowAuthUnavailable() {
            const button = document.querySelector('#authModal [data-komi-click="auth-google"]');
            if (!button) return;
            let note = document.getElementById('komiAuthUnavailable');
            if (!note) {
                note = document.createElement('p');
                note.id = 'komiAuthUnavailable';
                note.className = 'komi-auth-hint';
                note.setAttribute('role', 'alert');
                button.before(note);
            }
            const link = document.createElement('a');
            link.href = '/catalog-reserve/';
            link.textContent = 'Открыть резервный каталог';
            note.hidden = false;
            note.replaceChildren('Вход и регистрация временно недоступны. Сбрасывать пароль не нужно. ', link);
        }

        function komiAuthQuotaError(error) {
            return Number(error?.status) === 402 || error?.code === 'exceed_egress_quota' ||
                /\bexceed(?:ed)?_egress_quota\b/i.test(String(error?.message || ''));
        }

        let komiGoogleAuthChecking = false;
        async function showGoogleAuthInfo() {
            if (!_supabase) { alert('Supabase недоступен. Попробуй позже.'); return; }
            if (komiGoogleAuthChecking) return;
            komiGoogleAuthChecking = true;
            const modal = document.getElementById('authModal');
            let unavailable = false;
            try {
                // OAuth follows a navigation before a quota error can be
                // surfaced locally. Probe on click only, without a session.
                const response = await fetch(SUPABASE_URL + '/auth/v1/settings', {
                    headers: { apikey: SUPABASE_ANON_KEY },
                    credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(2500)
                });
                unavailable = response.status === 402;
            } catch {
                // An inconclusive probe must not disable the existing login.
            } finally {
                komiGoogleAuthChecking = false;
            }
            if (modal && !modal.classList.contains('active')) return;
            if (unavailable) { komiShowAuthUnavailable(); return; }
            const note = document.getElementById('komiAuthUnavailable');
            if (note) note.hidden = true;
            komiClearGoogleAudio();
            const host = window.location?.origin;
            const registering = document.getElementById('tabRegisterBtn')?.classList?.contains('active');
            const choice = registering ? komiRegisterAudioLanguage() : '';
            // The approved OAuth callback uses the canonical production origin.
            if (choice && host === 'https://komianime.online') {
                try { window.sessionStorage.setItem(komiGoogleAudioKey, JSON.stringify({choice,started:Date.now()})); } catch {}
            }
            if (komiPendingPartyLobby && host === 'https://komianime.online') {
                try { sessionStorage.setItem(komiPartyLobbyOAuthKey, JSON.stringify(komiPendingPartyLobby)); } catch {}
            }
            try {
                const { error } = await _supabase.auth.signInWithOAuth({
                    provider: 'google',
                    options: { redirectTo: 'https://komianime.online/' }
                });
                if (error) throw error;
            } catch (error) {
                komiClearGoogleAudio();
                komiClearPartyLobbyOAuth();
                if (komiAuthQuotaError(error)) { komiShowAuthUnavailable(); return; }
                console.error('Google OAuth:', error);
                alert('Не удалось открыть Google: ' + (error.message || 'проверь настройки Google OAuth в Supabase'));
            }
        }

        // Google identities are namespaced by verified Supabase user ID, never by
        // an editable display name, email, or a privileged local username.
        function komiReservedAccountName(value) {
            const name = String(value || '').trim().toLowerCase();
            return /^(admin|administrator|moderator|mod|staff|support|system|owner|komianime|komi_anime)$/.test(name)
                || name.startsWith('google_');
        }
        function googleProfileName(authUser) {
            const requested = String(authUser.user_metadata?.username || '').trim();
            if (authUser.app_metadata?.provider !== 'google'
                && /^[A-Za-z0-9_]{3,24}$/.test(requested)
                && !komiReservedAccountName(requested)) return requested;
            return 'google_' + String(authUser.id || '').replace(/[^a-fA-F0-9]/g, '');
        }
        function komiSafeAccountUsername(username, authUserId) {
            const value = String(username || '').trim();
            // Reserved labels and Google-ID namespaces may only belong to their server owner.
            if (/^[A-Za-z0-9_]{3,48}$/.test(value) && !komiReservedAccountName(value)) return value;
            return 'google_' + String(authUserId || '').replace(/[^a-fA-F0-9]/g, '').slice(0, 32);
        }
        function applySavedKomiProfile(username, profile) {
            const hasAvatar = Object.prototype.hasOwnProperty.call(profile, 'avatar_url');
            if (currentUser?.authUserId && currentUser.username === username && hasAvatar)
                komiCacheVerifiedAvatar(currentUser.authUserId, profile.avatar_url);
            userProfiles[username] = {
                ...userProfiles[username],
                displayName: profile.display_name || '',
                avatar: hasAvatar ? komiSafeAvatarUrl(profile.avatar_url) : userProfiles[username]?.avatar || '',
                status: profile.bio ?? 'Новичок',
                regDate: profile.created_at ? new Date(profile.created_at).toLocaleDateString('ru-RU') : ''
            };
        }
        let komiSessionRetryCount = 0;
        async function restoreGoogleSession() {
            if (!_supabase) return;
            try {
                const { data: { session }, error } = await _supabase.auth.getSession();
                if (error) throw error;
                if (!session?.user) {
                    const signedOutShop = !currentUser && currentView === 'shop' &&
                        Boolean(document.querySelector('#shop.komi-shop-v3:not(.komi-static-shop)'));
                    // Resolving guest → guest changes the account chrome only.
                    // Replacing an already interactive catalog would rebuild the
                    // filters and lose their DOM state for no content change.
                    const unchangedGuestCatalog = !currentUser && currentView === 'catalog' &&
                        !document.body.classList.contains('komi-authenticated') &&
                        document.querySelector('#mainContainer #catalog #komiCatalogSearchInput');
                    // The mounted guest storefront only needs a new content render
                    // if session resolution reveals saved guest watch history.
                    const unchangedGuestHome = !currentUser && currentView === 'home' &&
                        komiStartupHomeCommitted && !Object.keys(komiGuestProgress || {}).length;
                    komiSessionResolved = true;
                    window.komiSignalPlaybackAccountReady?.();
                    if (currentUser?.authUserId) {
                        clearKomiAccountData(currentUser);
                        currentUser = null;
                        updateNotificationsUI();
                        closeWatchModal();
                        await leaveWatchPartyRoom();
                        saveData();
                    }
                    // Drop the previously authenticated target before painting the own-profile route.
                    if (komiRouteView() === 'profile' && !new URLSearchParams(location.search).has('profile'))
                        profileTargetUser = null;
                    if (signedOutShop || unchangedGuestCatalog || unchangedGuestHome) renderHeaderUser();
                    else render();
                    window.resumeKomiPartyInvite?.(false);
                    return;
                }
                const username = googleProfileName(session.user);
                const previousVerified = currentUser?.authUserId ? {...currentUser} : null;
                if (previousVerified && (previousVerified.authUserId !== session.user.id ||
                    previousVerified.username !== username)) {
                    // Auth changes can arrive without an explicit sign-out. Never leave
                    // the preceding owner's private lists or folders in memory/localStorage.
                    closeWatchModal();
                    await leaveWatchPartyRoom().catch(error =>
                        console.warn('Закрытие прежней комнаты:',error.message));
                    clearKomiAccountData(previousVerified);
                    protectedFriendRequests = [];
                    protectedFriendList = {owner:null,idsByName:new Map()};
                    protectedFriendSent = {owner:null,names:new Set()};
                    komiAdminVerified = false;
                    currentUser = null;
                }
                // Verified Supabase sessions take precedence; legacy browser data is retained.
                const audioLanguage = await komiReadSessionAudio(session.user);
                currentUser = { username, authProvider: session.user.app_metadata?.provider || 'email',
                    authUserId: session.user.id, audioLanguage };
                komiBindPremiumClient();
                komiSessionResolved = true;
                window.komiSignalPlaybackAccountReady?.();
                komiResumeReadyUid = null;
                komiResumeLoadError = null;
                komiResumePreview = window.KomiResumeCache?.read(session.user.id) || [];
                updateNotificationsUI();
                // Show the account immediately from the same UID's verified avatar cache.
                // Do not render the Google placeholder before reading its saved profile.
                requireServerAdmin(true, true).catch(e => console.warn('Admin role restore:',e.message));
                // Discard unverified local copies before loading this user's server-owned records.
                userAnimeStatuses[username] = {};
                userFavorites[username] = {};
                for (const key of Object.keys(komiEpisodeProgress)) if (key.startsWith(username + '_')) delete komiEpisodeProgress[key];
                if (!userProfiles[username]) {
                    const meta = session.user.user_metadata || {};
                    userProfiles[username] = {
                        avatar: komiReadCachedAvatar(session.user.id) ||
                            komiSafeAvatarUrl(meta.avatar_url) ||
                            'https://api.dicebear.com/7.x/bottts/svg?seed=' + encodeURIComponent(username),
                        status: 'Новичок ★',
                        regDate: new Date().toLocaleDateString('ru-RU')
                    };
                    // Google profile data must not be written to legacy shared JSON.
                } else {
                    const cached = komiReadCachedAvatar(session.user.id);
                    if (cached) userProfiles[username].avatar = cached;
                }
                renderHeaderUser();
                if (typeof aniCoinRequest === 'function') aniCoinRequest('read').catch(() => {});
                // Display the prior complete owned history immediately after UID
                // verification; profile and database queries can continue in parallel.
                if (currentView === 'home') render();
                try {
                    const { data: savedProfile, error: profileError } = await _supabase.from('komi_profiles').select('display_name,avatar_url,bio,created_at').eq('user_id', session.user.id).maybeSingle();
                    if (profileError) console.warn('Profile load:', profileError.message);
                    else if (savedProfile) {
                        if (currentUser?.authUserId === session.user.id) {
                            applySavedKomiProfile(username, savedProfile);
                            renderHeaderUser();
                        }
                    } else {
                        const firstDisplayName = String(
                            session.user.user_metadata?.user_name ||
                            session.user.user_metadata?.preferred_username ||
                            session.user.user_metadata?.username ||
                            session.user.user_metadata?.full_name ||
                            'Пользователь Komi'
                        ).trim().slice(0, 40);
                        const { error: createError } = await _supabase.from('komi_profiles').insert({
                            user_id: session.user.id, username: komiSafeAccountUsername(username, session.user.id),
                            display_name: firstDisplayName,
                            avatar_url: userProfiles[username]?.avatar || null,
                            bio: userProfiles[username]?.status || 'Новичок ★'
                        });
                        if (createError) console.warn('Profile create:', createError.message);
                        else if (currentUser?.authUserId === session.user.id && userProfiles[username]) {
                            // Display the newly created nickname immediately, without a reload.
                            userProfiles[username].displayName = firstDisplayName;
                        }
                    }
                } catch (profileError) { console.warn('Profile sync:', profileError); }
                await loadAuthenticatedAnimeData();
                loadProtectedFriends().catch(error => console.warn('Список друзей:', error.message));
                loadAccountNotifications().catch(error => console.warn('Уведомления:', error.message));
                if (komiRouteView() === 'profile' && !new URLSearchParams(location.search).get('profile')) { currentView = 'profile'; profileTargetUser = username; }
                saveData(); closeAuthModal(true); render();
                window.komiRouteWatchPartyLobby?.(true);
                window.resumeKomiPartyInvite?.(true);
            } catch (error) {
                console.error('Google session:', error);
                // A transient auth/network error must not require a manual login.
                // Retry once; the 'online' listener handles longer disconnections.
                if (komiSessionRetryCount < 1 && navigator.onLine !== false) {
                    komiSessionRetryCount++;
                    setTimeout(() => queueKomiSessionRestore(), 2500);
                }
            }
        }
        // Keep async profile loads in order when OAuth and initial-session events overlap.
        let komiSessionRestoreQueue = Promise.resolve();
        function queueKomiSessionRestore() {
            komiSessionRestoreQueue = komiSessionRestoreQueue
                .catch(error => console.warn('Previous session restore:', error))
                .then(() => restoreGoogleSession());
            return komiSessionRestoreQueue;
        }
        if (_supabase) {
            _supabase.auth.onAuthStateChange((event, session) => {
                if (event === 'SIGNED_OUT') komiClearGoogleAudio();
                if (event === 'INITIAL_SESSION' || event === 'SIGNED_IN' || event === 'SIGNED_OUT') {
                    window.KomiCollection?.authChanged(session?.user?.id || '');
                    // The startup restore below already handles an empty initial session.
                    if (event === 'INITIAL_SESSION' && !session?.user) return;
                    // Never call Supabase APIs synchronously inside an auth callback.
                    setTimeout(() => queueKomiSessionRestore(), 0);
                }
            });
        }

        function openAuthModal(mode = 'login', reason = '') {
            window.komiActivateHomeBaseStyles?.();
            const intro = document.getElementById('komiAuthIntroText');
            if (intro) intro.textContent = reason || 'Войди, чтобы сохранять историю просмотра и списки.';
            switchAuthTab(mode);
            document.getElementById('authModal').classList.add('active');
        }

        function closeAuthModal(resumingSession = false) {
            if (resumingSession !== true) {
                komiPendingPartyLobby = null;
                komiClearPartyLobbyOAuth();
            }
            window.KomiAuthCaptcha?.cancel();
            document.getElementById('authModal').classList.remove('active');
        }

        function switchAuthTab(mode) {
            window.KomiAuthCaptcha?.cancel();
            const loginBtn = document.getElementById('tabLoginBtn');
            const regBtn = document.getElementById('tabRegisterBtn');
            const loginForm = document.getElementById('loginFormContainer');
            const regForm = document.getElementById('registerFormContainer');
            const registerAudio = document.getElementById('komiRegisterAudio');
            if (registerAudio) registerAudio.hidden = mode === 'login';
            // The main stylesheet can still be loading when the dialog opens.
            // Keep the inactive heading and switch link out of the a11y tree.
            const visibleMode = mode === 'login' ? 'login' : 'register';
            for (const node of document.querySelectorAll('#authModal [data-komi-auth-mode]')) {
                node.hidden = node.dataset.komiAuthMode !== visibleMode;
            }

            if (mode === 'login') {
                loginBtn.classList.add('active');
                regBtn.classList.remove('active');
                loginForm.style.display = 'block';
                regForm.style.display = 'none';
            } else {
                regBtn.classList.add('active');
                loginBtn.classList.remove('active');
                regForm.style.display = 'block';
                loginForm.style.display = 'none';
            }
        }

        async function handleLoginSubmit(e) {
            e.preventDefault();
            const email = document.getElementById("loginUsername").value.trim();
            const password = document.getElementById("loginPassword").value;
            if (!email.includes("@") || !password) return;
            if (!_supabase) { alert("Сервис входа недоступен"); return; }
            let attempt;
            try {
                const form=document.getElementById('loginFormContainer');
                if (!window.KomiAuthCaptcha) throw Error('Модуль входа не загрузился. Обновите страницу.');
                attempt=await window.KomiAuthCaptcha.run(form, captchaToken =>
                    _supabase.auth.signInWithPassword({ email, password, options: captchaToken ? {captchaToken} : {} }));
            } catch(error) { alert(error?.message || 'Не удалось выполнить вход.'); return; }
            if (attempt.skipped) return;
            const { error } = attempt.value;
            if (komiAuthQuotaError(error)) { komiShowAuthUnavailable(); return; }
            if (error) { alert("Не удалось войти: " + error.message); return; }
            await queueKomiSessionRestore();
        }

        async function handleRegisterSubmit(e) {
            e.preventDefault();
            const username = document.getElementById('regUsername').value.trim();
            const email = document.getElementById('regEmail').value.trim();
            const passwordInput = document.getElementById('regPassword').value;
            const audioLanguage = komiRegisterAudioLanguage();
            if (!username || !email || !passwordInput) return;
            if (!_supabase) { alert('Сервис регистрации недоступен'); return; }
            if (!/^[A-Za-z0-9_]{3,24}$/.test(username)) { alert('Никнейм: 3–24 символа, латиница, цифры и _'); return; }
            if (komiReservedAccountName(username)) { alert('Этот никнейм зарезервирован. Выбери другой.'); return; }
            if (passwordInput.length < 12) { alert('Используйте уникальный пароль минимум из 12 символов.'); return; }
            komiClearGoogleAudio();
            let attempt;
            try {
                const form=document.getElementById('registerFormContainer');
                if (!window.KomiAuthCaptcha) throw Error('Модуль регистрации не загрузился. Обновите страницу.');
                attempt=await window.KomiAuthCaptcha.run(form, captchaToken =>
                    _supabase.auth.signUp({
                        email, password: passwordInput,
                        options: { data: { username, ...(audioLanguage ? {preferred_audio_language:audioLanguage} : {}) }, emailRedirectTo: 'https://komianime.online/', ...(captchaToken ? {captchaToken} : {}) }
                    }));
            } catch(error) { alert(error?.message || 'Не удалось выполнить регистрацию.'); return; }
            if (attempt.skipped) return;
            const { data: signupData, error: signupError } = attempt.value;
            if (komiAuthQuotaError(signupError)) { komiShowAuthUnavailable(); return; }
            if (signupError) { alert('Не удалось зарегистрироваться: ' + signupError.message); return; }
            if (!signupData.session) {
                closeAuthModal();
                alert('Проверь почту и подтверди регистрацию. Старые данные Komi останутся на месте.');
                return;
            }
            await queueKomiSessionRestore();
            alert('Аккаунт Komi Anime создан. Старый аккаунт Komi не удалён.');
            return;
        }

        const komiFavoritePending = new Set();
        const komiCollectionMutations = { statuses:new Map(), favorites:new Map() };
        const komiSavedAnimeCards = new Map();
        let komiSavedCardsOwner = null;
        let komiCollectionLoadEpoch = 0;
        function komiRecordCollectionMutation(kind, uid, animeId, value) {
            komiCollectionMutations[kind].set(uid + ':' + String(animeId), {value,at:Date.now()});
        }
        function komiMergeCollectionMutations(kind, uid, loadStarted, rows) {
            const result = Object.assign(Object.create(null), rows);
            const prefix = uid + ':';
            for (const [key, change] of komiCollectionMutations[kind]) {
                if (!key.startsWith(prefix)) continue;
                const animeId = key.slice(prefix.length);
                if (change.at < loadStarted) {
                    komiCollectionMutations[kind].delete(key);
                } else if (change.value == null) {
                    delete result[animeId];
                } else {
                    result[animeId] = change.value;
                }
            }
            return result;
        }
        async function toggleFavorite(id, category) {
            if (!currentUser) { openAuthModal('login'); return; }
            const user = currentUser;
            const key = (user.authUserId || user.username) + ':' + id;
            if (komiFavoritePending.has(key)) return;
            const next = userFavorites[user.username]?.[id] === category ? null : category;
            const favoriteButtons = [...document.querySelectorAll('#watchModalContent .komi-compact-favorite')];
            const paintFavorite = enabled => favoriteButtons.forEach(button => {
                button.textContent = enabled ? 'В избранном' : 'В избранное';
                button.setAttribute('aria-pressed', String(Boolean(enabled)));
            });
            paintFavorite(Boolean(next));
            komiFavoritePending.add(key);
            try {
                if (!user.authUserId || !_supabase)
                    throw new Error('Войдите через подтверждённый аккаунт Komi.');
                await persistAuthenticatedFavorite(id, next);
                if (currentUser?.authUserId !== user.authUserId ||
                    currentUser?.username !== user.username) return;
                komiRecordCollectionMutation('favorites',user.authUserId,id,next);
                userFavorites[user.username] ||= {};
                if (next) userFavorites[user.username][id] = next;
                else delete userFavorites[user.username][id];
                saveData();
                if (next) komiHydrateSavedAnimeCards(user.authUserId)
                    .catch(error=>console.warn('Карточки избранного:',error.message));
                komiStatusFeedback(next ? 'Добавлено в избранное' : 'Удалено из избранного');
                // Do not remount the player after a favorite toggle: it resets playback.
            } catch (error) {
                paintFavorite(!next);
                komiStatusFeedback('Не удалось сохранить избранное. '+error.message);
            }
            finally { komiFavoritePending.delete(key); }
        }

        async function persistAuthenticatedFavorite(animeId, category) {
            const id = Number(animeId);
            if (!_supabase || !currentUser?.authUserId)
                throw new Error('Нет подтверждённого входа в аккаунт.');
            if (!/^\d+$/.test(String(animeId)) || !Number.isSafeInteger(id) || id <= 0)
                throw new Error('Некорректный ID аниме.');
            const uid = currentUser.authUserId;
            const query = _supabase.from('komi_favorites');
            const result = category
                ? await query.upsert({user_id:uid, anime_id:id, category}, {onConflict:'user_id,anime_id'})
                    .select('anime_id,category').single()
                : await query.delete().eq('user_id',uid).eq('anime_id',id).select('anime_id');
            if (result.error) throw result.error;
            if (category && (!result.data || Number(result.data.anime_id) !== id || result.data.category !== category))
                throw new Error('Сервер не подтвердил сохранение избранного.');
            return true;
        }

        async function addToCustomFolder(id,folderName) {
            if(!currentUser?.authUserId||!_supabase){openAuthModal('login');return}
            const {username,authUserId:owner}=currentUser;
            const animeId=Number(id);
            if(!Number.isSafeInteger(animeId)||animeId<=0||!komiFolderNameAllowed(folderName)||
               !Object.prototype.hasOwnProperty.call(userCustomFolders[username]||{},folderName)){
                komiStatusFeedback('Некорректная папка или ID аниме.');return;
            }
            const key=owner+':'+folderName+':'+animeId;
            if(pendingFolderWrites.has(key))return;
            pendingFolderWrites.add(key);
            const before=userCustomFolders[username][folderName];
            const exists=before.some(x=>String(x)===String(animeId));
            try{
                const query=_supabase.from('komi_folder_items');
                if(exists){
                    const {error}=await query.delete().eq('user_id',owner)
                        .eq('folder_name',folderName).eq('anime_id',animeId);
                    if(error)throw error;
                }else{
                    const {data,error}=await query.insert({
                        user_id:owner,folder_name:folderName,anime_id:animeId
                    }).select('anime_id').single();
                    if(error)throw error;
                    if(!data||Number(data.anime_id)!==animeId)
                        throw new Error('Сервер не подтвердил добавление.');
                }
                if(currentUser?.authUserId!==owner)return;
                ++komiFolderLoadEpoch;
                userCustomFolders[username][folderName]=exists
                    ?before.filter(x=>String(x)!==String(animeId))
                    :[...before,String(animeId)];
                saveData();openWatchModal(String(animeId));
                komiStatusFeedback(exists?'Удалено из папки.':'Добавлено в папку.');
            }catch(error){
                if(currentUser?.authUserId===owner)
                    komiStatusFeedback('Не удалось изменить папку: '+error.message);
            }finally{pendingFolderWrites.delete(key)}
        }

        // Supabase-owned data is loaded from RLS-protected tables, never imported from shared legacy blobs.
        // Read every account-owned row, not just the first Supabase API page.
        // An error on a later page must not replace the existing saved collection.
        async function komiLoadAllOwnedRows(table, columns, uid) {
            const allowed = {
                komi_anime_lists:'anime_id,status',
                komi_favorites:'anime_id,category',
                komi_watch_progress:'anime_id,season,episode_index,position_seconds,duration_seconds,updated_at'
            };
            if (!Object.prototype.hasOwnProperty.call(allowed,table) || allowed[table] !== columns)
                return {data:[],error:new Error('Некорректный запрос личной коллекции.')};
            const all = [];
            const pageSize = 500;
            for (let offset = 0; ; offset += pageSize) {
                if (!_supabase || currentUser?.authUserId !== uid)
                    return {data:[],error:new Error('Аккаунт изменился.')};
                const {data,error} = await _supabase.from(table).select(columns)
                    .eq('user_id',uid).order('anime_id',{ascending:true})
                    .range(offset,offset+pageSize-1);
                if (error) return {data:[],error};
                all.push(...(data||[]));
                if (!data || data.length < pageSize) break;
            }
            return {data:all,error:null};
        }

        // Fetch metadata for only saved items whose catalog pages have not arrived.
        // Never fetch private lists here; they are already loaded via owner-only RLS.
        async function komiHydrateSavedAnimeCards(uid) {
            if (!_supabase || !uid || currentUser?.authUserId !== uid) return;
            if (komiSavedCardsOwner !== uid) {
                komiSavedAnimeCards.clear();
                komiSavedCardsOwner = uid;
            }
            const username = currentUser.username;
            const needed = new Set([
                ...Object.keys(userAnimeStatuses[username] || {}),
                ...Object.keys(userFavorites[username] || {})
            ]);
            const alreadyLoaded = new Set(animeList.map(item => String(item.id)));
            const missing = [...needed].filter(id => /^\d+$/.test(id) &&
                Number.isSafeInteger(Number(id)) && Number(id) > 0 &&
                !alreadyLoaded.has(id) && !komiSavedAnimeCards.has(id)).slice(0,300);
            if (!missing.length) return;
            for (let i=0; i<missing.length; i+=75) {
                if (currentUser?.authUserId !== uid || currentUser?.username !== username) return;
                const ids = missing.slice(i,i+75).map(Number);
                const {data,error} = await _supabase.from('komi_catalog_cards')
                    .select('shikimori_id,data,updated_at').in('shikimori_id',ids);
                if (error) throw error;
                if (currentUser?.authUserId !== uid || currentUser?.username !== username) return;
                for (const row of data || []) {
                    const raw = row.data;
                    const id = String(row.shikimori_id);
                    if (!raw || typeof raw !== 'object' || !needed.has(id)) continue;
                    komiSavedAnimeCards.set(id,{
                        ...raw, id, shikimoriId:Number(row.shikimori_id),
                        title:raw.title || raw.originalTitle || 'Без названия',
                        poster:raw.poster || '',
                        shikiRating:raw.shikiRating || 0,
                        genres:Array.isArray(raw.genres) ? raw.genres : [],
                        episodeCount:Math.max(0, Number(raw.episodeCount) || 0),
                        komiCardUpdatedAt:row.updated_at, episodes:[]
                    });
                }
                render();
            }
        }

        async function komiLoadCloudFolders(uid,username) {
            if(!uid||currentUser?.authUserId!==uid||!_supabase)return;
            const epoch = ++komiFolderLoadEpoch;
            async function allRows(table,fields,ordered) {
                const result=[];
                for(let offset=0;;offset+=500){
                    if(currentUser?.authUserId!==uid)return {data:[],error:new Error('Аккаунт изменился.')};
                    let query=_supabase.from(table).select(fields).eq('user_id',uid);
                    for(const column of ordered)query=query.order(column,{ascending:true});
                    const {data,error}=await query.range(offset,offset+499);
                    if(error)return {data:[],error};
                    result.push(...(data||[]));
                    if(!data||data.length<500)break;
                }
                return {data:result,error:null};
            }
            const [folders,items]=await Promise.all([
                allRows('komi_custom_folders','name',['name']),
                allRows('komi_folder_items','folder_name,anime_id',['folder_name','anime_id'])
            ]);
            if(currentUser?.authUserId!==uid||currentUser?.username!==username||
               epoch!==komiFolderLoadEpoch)return;
            if(folders.error||items.error){
                console.warn('Не удалось загрузить папки:',folders.error?.message||items.error?.message);
                return;
            }
            const loaded=Object.create(null);
            for(const row of folders.data)if(komiFolderNameAllowed(row.name))loaded[row.name]=[];
            for(const row of items.data)if(Object.prototype.hasOwnProperty.call(loaded,row.folder_name))
                loaded[row.folder_name].push(String(row.anime_id));
            userCustomFolders[username]=loaded;
            render();
        }

        async function loadAuthenticatedAnimeData() {
            if (!_supabase || !currentUser?.authUserId) return;
            const uid = currentUser.authUserId;
            const username = currentUser.username;
            const loadStarted = Date.now();
            const loadEpoch = ++komiCollectionLoadEpoch;
            komiResumeLoadError = null;
            const [lists, progress, favorites] = await Promise.all([
                komiLoadAllOwnedRows('komi_anime_lists','anime_id,status',uid),
                komiLoadAllOwnedRows('komi_watch_progress','anime_id,season,episode_index,position_seconds,duration_seconds,updated_at',uid),
                komiLoadAllOwnedRows('komi_favorites','anime_id,category',uid)
            ].map(request => request.catch(error => ({data:[],error}))));
            if (currentUser?.authUserId !== uid || currentUser?.username !== username ||
                loadEpoch !== komiCollectionLoadEpoch) return;
            if (lists.error) console.warn('Не удалось загрузить личные списки:', lists.error.message);
            else {
                const serverStatuses = Object.create(null);
                for (const item of lists.data || []) serverStatuses[item.anime_id] = item.status;
                userAnimeStatuses[username] =
                    komiMergeCollectionMutations('statuses',uid,loadStarted,serverStatuses);
            }
            if (favorites.error) console.warn('Не удалось загрузить избранное:', favorites.error.message);
            else {
                const serverFavorites = Object.create(null);
                for (const item of favorites.data || []) serverFavorites[item.anime_id] = item.category;
                userFavorites[username] =
                    komiMergeCollectionMutations('favorites',uid,loadStarted,serverFavorites);
            }
            if (progress.error) {
                komiResumeLoadError = {owner:uid,username};
                console.warn('Не удалось загрузить прогресс:', progress.error.message);
            }
            else {
                komiResumeLoadError = null;
                const newerProgress = Object.fromEntries(Object.entries(komiEpisodeProgress).filter(([key,value]) =>
                    key.startsWith(username + '_') && value.updated >= loadStarted));
                for (const key of Object.keys(komiEpisodeProgress)) {
                    if (key.startsWith(username + '_')) delete komiEpisodeProgress[key];
                }
                for (const key of Object.keys(userWatchHistory)) {
                    if (key.startsWith(username + '_')) delete userWatchHistory[key];
                }
                for (const item of progress.data || []) {
                    userWatchHistory[username + '_' + item.anime_id] = Number(item.position_seconds) || 0;
                    komiEpisodeProgress[username + '_' + item.anime_id] = {
                        season: item.season, index: item.episode_index,
                        time: item.position_seconds, duration: item.duration_seconds,
                        updated: Date.parse(item.updated_at) || Date.now()
                    };
                }
                for (const [key,value] of Object.entries(newerProgress)) {
                    komiEpisodeProgress[key] = value;
                    userWatchHistory[key] = value.time;
                }
                komiResumeReadyUid = uid;
                komiStoreReadyResume();
            }
            render();
            komiHydrateSavedAnimeCards(uid)
                .catch(error=>console.warn('Дополнительные карточки профиля:',error.message));
            komiLoadCloudFolders(uid,username)
                .catch(error=>console.warn('Облачные папки:',error.message));
        }
        async function retryKomiProfileHistory() {
            const uid = currentUser?.authUserId;
            const username = currentUser?.username;
            if (!_supabase || !uid || komiResumeLoadError?.owner !== uid ||
                komiResumeLoadError.username !== username) return;
            const sameOwner = () => currentUser?.authUserId === uid && currentUser?.username === username;
            // Clearing the error consumes the retry action before any await, so
            // repeated clicks join no extra load and ready history stays visible.
            komiResumeLoadError = null;
            render();
            komiSessionRestoreQueue = komiSessionRestoreQueue.catch(() => {}).then(async () => {
                if (!sameOwner()) return;
                await loadAuthenticatedAnimeData();
                if (!sameOwner()) return;
            });
            await komiSessionRestoreQueue;
            if (!sameOwner()) return;
            return komiResumeReadyUid === uid && komiResumeLoadError?.owner !== uid;
        }
        async function persistAuthenticatedStatus(animeId, status) {
            const id = Number(animeId);
            if (!_supabase || !currentUser?.authUserId)
                throw new Error('Нет подтверждённого входа в аккаунт.');
            if (!/^\d+$/.test(String(animeId)) || !Number.isSafeInteger(id) || id <= 0)
                throw new Error('Некорректный ID аниме.');
            const uid = currentUser.authUserId;
            const query = _supabase.from('komi_anime_lists');
            const result = status
                ? await query.upsert({user_id:uid, anime_id:id, status}, {onConflict:'user_id,anime_id'})
                    .select('anime_id,status').single()
                : await query.delete().eq('user_id',uid).eq('anime_id',id).select('anime_id');
            if (result.error) throw result.error;
            if (status && (!result.data || Number(result.data.anime_id) !== id || result.data.status !== status))
                throw new Error('Сервер не подтвердил сохранение статуса.');
            return true;
        }
        const komiProgressWriter = KomiPlayerCore.createWriter(async ({uid, animeId, progress}) => {
            if (currentUser?.authUserId !== uid) return;
            const {error} = await _supabase.from('komi_watch_progress').upsert({
                user_id:uid, anime_id:Number(animeId), season:progress.season, episode_index:progress.index,
                position_seconds:Math.floor(progress.time), duration_seconds:Math.floor(progress.duration),
                updated_at:new Date(progress.updated).toISOString()
            }, {onConflict:'user_id,anime_id'});
            if (error) throw error;
        }, (error, item) => {
            if (currentUser?.authUserId === item.uid) komiStatusFeedback('Не удалось сохранить прогресс. Проверьте соединение; следующая запись повторит попытку.');
            console.warn('Сохранение прогресса:', error.message);
        });
        async function persistAuthenticatedProgress(animeId, progress) {
            if (!_supabase || !currentUser?.authUserId || !/^\d+$/.test(String(animeId))) return;
            const uid = currentUser.authUserId;
            return komiProgressWriter.enqueue(uid + ':' + animeId, {uid, animeId, progress:{...progress}});
        }

        const pendingAnimeStatuses = new Map();
        function komiViewingStatus(animeId) {
            if (!currentUser?.authUserId) return '';
            const key = currentUser.authUserId + ':' + animeId;
            return pendingAnimeStatuses.has(key) ? pendingAnimeStatuses.get(key) :
                userAnimeStatuses[currentUser.username]?.[animeId] || '';
        }
        function komiRefreshListStatusSurfaces() {
            window.KomiCardStatus?.schedule();
            komiRefreshSearchListStatuses();
        }
        function komiDisplayedAnimeStatuses(user) {
            const saved = userAnimeStatuses[user.username] || {};
            if (!user.authUserId || !pendingAnimeStatuses.size) return saved;
            const display = {...saved};
            const prefix = user.authUserId + ':';
            for (const [key,value] of pendingAnimeStatuses) {
                if (!key.startsWith(prefix)) continue;
                const id = key.slice(prefix.length);
                if (value) display[id] = value;
                else delete display[id];
            }
            return display;
        }
        function komiStatusFeedback(message) {
            let notice = document.getElementById('komiStatusFeedback');
            if (!notice) {
                notice = document.createElement('div');
                notice.id = 'komiStatusFeedback';
                notice.setAttribute('role', 'status');
                document.body.append(notice);
            }
            notice.textContent = message;
            clearTimeout(komiStatusFeedback.timer);
            komiStatusFeedback.timer = setTimeout(() => notice.remove(), 3200);
        }
        function toggleHeroAnimeList(animeId) {
            if (!currentUser?.authUserId) { openAuthModal('login'); return; }
            const id = String(animeId);
            const current = komiViewingStatus(id);
            if (current && current !== 'В планах') {
                komiStatusFeedback('Уже в списке «' + current + '»');
                return;
            }
            void setAnimeStatus(id, 'В планах');
        }
        async function openKomiTitleList(id) {
            const accountReady = window.komiWaitForPlaybackAccount?.();
            if (accountReady) await accountReady;
            const anime = animeList.find(item => String(item.id) === id);
            if (!anime || !/^[1-9][0-9]{0,11}$/.test(id)) return;
            const dialog = document.createElement('dialog');
            dialog.className = 'komi-journey-list-dialog';
            dialog.setAttribute('aria-labelledby','komiTitleListHeading');
            dialog.innerHTML = '<h2 id="komiTitleListHeading">' + escapeFriendHtml(anime.title) + '</h2>' +
                '<div class="komi-journey-list-actions" aria-label="Список аниме"></div>' +
                '<a class="btn-secondary" href="/anime/' + id + '">К карточке аниме</a>';
            const actions = dialog.querySelector('.komi-journey-list-actions');
            const labels = ['В планах','Смотрю','Просмотрено','Отложено','Брошено'];
            function paint() {
                const selected = currentUser?.authUserId && userAnimeStatuses[currentUser.username]?.[id];
                actions.replaceChildren();
                if (!currentUser?.authUserId) {
                    const signIn = document.createElement('button');
                    signIn.type = 'button';
                    signIn.className = 'btn-secondary';
                    signIn.textContent = 'Войти';
                    signIn.addEventListener('click', () => {
                        dialog.close();
                        openAuthModal('login');
                    });
                    actions.append(signIn);
                    return;
                }
                for (const label of labels) {
                    const choice = document.createElement('button');
                    choice.type = 'button';
                    choice.className = 'btn-secondary';
                    choice.textContent = label;
                    choice.setAttribute('aria-pressed',String(label === selected));
                    choice.addEventListener('click', async () => {
                        for (const button of actions.querySelectorAll('button')) button.disabled = true;
                        await setAnimeStatus(id,label);
                        if (!dialog.open) return;
                        paint();
                        [...actions.querySelectorAll('button')].find(button => button.textContent === label)?.focus();
                    });
                    actions.append(choice);
                }
            }
            paint();
            document.body.append(dialog);
            dialog.addEventListener('close',() => dialog.remove(),{once:true});
            dialog.showModal();
        }
        async function setAnimeStatus(animeId, status) {
            if (!currentUser?.authUserId) { openAuthModal('login','Войдите, чтобы добавить аниме в свой список.'); return; }
            const user = currentUser;
            const requestKey = (user.authUserId || user.username) + ':' + animeId;
            if (pendingAnimeStatuses.has(requestKey)) return;
            const previous = userAnimeStatuses[user.username]?.[animeId];
            const next = previous === status ? null : status;
            pendingAnimeStatuses.set(requestKey,next);
            komiRefreshListStatusSurfaces();
            // Optimistic paint keeps the existing Supabase mutation as source of truth.
            const statusButtons = String(window.komiActiveAnimeId) === String(animeId)
                ? [...document.querySelectorAll('#watchModalContent [data-watch-status]')] : [];
            const paintWatchStatus = value => statusButtons.forEach(button => {
                const selected = button.dataset.watchStatus === value;
                button.classList.toggle('active',selected);
                button.setAttribute('aria-pressed', String(selected));
            });
            const repaintLists = () => {
                if (currentUser?.authUserId !== user.authUserId || currentUser?.username !== user.username) return;
                if (currentView === 'profile' && (profileTargetUser || user.username) === user.username) render();
                if (currentView === 'mine') {
                    const focused = document.activeElement;
                    const restore = focused?.closest?.('#komiLibraryLists');
                    render();
                    if (restore && !focused.isConnected) document.querySelector('#komiLibraryLists [aria-pressed="true"]')?.focus({preventScroll:true});
                }
            };
            paintWatchStatus(next);
            try {
                repaintLists();
                await persistAuthenticatedStatus(animeId, next);
                if (currentUser?.authUserId !== user.authUserId ||
                    currentUser?.username !== user.username) return;
                if (!userAnimeStatuses[user.username]) userAnimeStatuses[user.username] = {};
                komiRecordCollectionMutation('statuses',user.authUserId,animeId,next);
                try { localStorage.setItem('komi_list_changed_v1',JSON.stringify({animeId:Number(animeId),at:Date.now()})); } catch {}
                if (next) userAnimeStatuses[user.username][animeId] = next;
                else delete userAnimeStatuses[user.username][animeId];
                pendingAnimeStatuses.delete(requestKey);
                saveData();
                render();
                if (next) komiHydrateSavedAnimeCards(user.authUserId)
                    .catch(error=>console.warn('Карточки списка:',error.message));
                komiStatusFeedback(next ? 'Добавлено в «' + next + '»' : 'Убрано из списка');
                if (String(window.komiActiveAnimeId) === String(animeId)) {
                    for (const button of document.querySelectorAll('#watchModalContent [data-watch-status]')) {
                        const selected = button.dataset.watchStatus === next;
                        button.classList.toggle('active', selected);
                        button.setAttribute('aria-pressed', String(selected));
                    }
                }
            } catch (error) {
                pendingAnimeStatuses.delete(requestKey);
                repaintLists();
                if (currentUser?.authUserId === user.authUserId) {
                    paintWatchStatus(previous);
                    komiStatusFeedback('Не удалось сохранить статус. ' + error.message);
                }
            } finally {
                pendingAnimeStatuses.delete(requestKey);
                komiRefreshListStatusSurfaces();
            }
        }

        // Cross-document signals carry no account or list data. Re-read the
        // current owner's row under RLS; never trust status content from storage.
        const komiListSignalRequests = new Map();
        window.addEventListener('storage',event=>{
            if(event.key!=='komi_list_changed_v1' || !_supabase || !currentUser?.authUserId) return;
            let id;
            try { id=Number(JSON.parse(event.newValue)?.animeId); } catch { return; }
            if(!Number.isSafeInteger(id)||id<=0)return;
            const owner=currentUser.authUserId, username=currentUser.username;
            const key=owner+':'+id, token=Symbol();
            if(pendingAnimeStatuses.has(key))return;
            const started=Date.now();
            komiListSignalRequests.set(key,token);
            void (async()=>{
                try {
                    const {data,error}=await _supabase.from('komi_anime_lists').select('status')
                        .eq('user_id',owner).eq('anime_id',id).maybeSingle();
                    if(error||currentUser?.authUserId!==owner||currentUser?.username!==username||
                        komiListSignalRequests.get(key)!==token||pendingAnimeStatuses.has(key)||
                        (komiCollectionMutations.statuses.get(key)?.at||0)>=started)return;
                    const next=typeof data?.status==='string'?data.status:null;
                    if(!userAnimeStatuses[username])userAnimeStatuses[username]={};
                    komiRecordCollectionMutation('statuses',owner,id,next);
                    if(next)userAnimeStatuses[username][id]=next;
                    else delete userAnimeStatuses[username][id];
                    saveData();
                    render();
                    if(String(window.komiActiveAnimeId)===String(id)){
                        for(const button of document.querySelectorAll('#watchModalContent [data-watch-status]')){
                            const selected=button.dataset.watchStatus===next;
                            button.classList.toggle('active',selected);
                            button.setAttribute('aria-pressed',String(selected));
                        }
                    }
                    if(next)void komiHydrateSavedAnimeCards(owner).catch(()=>{});
                } catch {} finally {
                    if(komiListSignalRequests.get(key)===token)komiListSignalRequests.delete(key);
                }
            })();
        });

        function komiProgressKey(animeId) { return currentUser ? currentUser.username + '_' + animeId : ''; }
        const komiGuestProgressKey = 'komi_guest_watch_progress_v1';
        const komiGuestProgress = Object.create(null);
        try {
            const saved = safeParse(localStorage.getItem(komiGuestProgressKey), {});
            for (const [id, value] of Object.entries(saved || {})) {
                if (/^[1-9][0-9]{0,11}$/.test(id) && value && Number.isFinite(value.updated) &&
                    Number.isInteger(value.season) && value.season > 0 &&
                    Number.isInteger(value.index) && value.index >= 0 &&
                    Number.isFinite(value.time) && value.time >= 0 && Number.isFinite(value.duration) && value.duration >= 0)
                    komiGuestProgress[id] = value;
            }
        } catch {}
        function getKomiProgress(animeId) {
            return (currentUser ? komiEpisodeProgress[komiProgressKey(animeId)] : komiGuestProgress[String(animeId)]) || null;
        }
        function komiFindWatchTitle(animeId) {
            const id = String(animeId);
            const owner = currentUser?.authUserId;
            // Profile lists can show titled cards before their catalog page arrives.
            // The early card cache is usable only for its verified account.
            if (komiDirectWatchTitle?.id === id) return komiDirectWatchTitle;
            return animeList.find(anime => String(anime.id) === id) ||
                (owner && komiSavedCardsOwner === owner ? komiSavedAnimeCards.get(id) : null);
        }
        async function resumeKomiAnime(animeId) {
            const id = String(animeId);
            const uid = currentUser?.authUserId;
            const preferred = globalThis.KomiSourcePrefs?.titleChoice?.(id,uid) || '';
            if (!uid) return preferred ? openWatchModal(id,null,0,preferred) : openWatchModal(id);
            const username = currentUser.username;
            const sameOwner = () => currentUser?.authUserId === uid && currentUser?.username === username;
            try {
                if (komiResumeReadyUid !== uid) {
                    // Cached cards can appear before the account's server progress.
                    // Join the existing restore queue; only retry a missing load
                    // after it settles, without copying an older preview snapshot.
                    komiSessionRestoreQueue = komiSessionRestoreQueue.catch(() => {}).then(async () => {
                        if (sameOwner() && komiResumeReadyUid !== uid) await loadAuthenticatedAnimeData();
                    });
                    await komiSessionRestoreQueue;
                }
                if (!sameOwner()) return;
                if (komiResumeReadyUid !== uid) {
                    komiStatusFeedback('Не удалось восстановить просмотр. Проверьте соединение и попробуйте снова.');
                    return;
                }
                // An owner snapshot may also refer to a later public catalog page.
                // Reuse that in-flight load instead of opening a missing title.
                if (!komiFindWatchTitle(id) && komiCatalogLoadPending)
                    await komiCatalogLoadPending;
                if (!sameOwner()) return;
                if (komiResumeReadyUid !== uid) {
                    komiStatusFeedback('Не удалось восстановить просмотр. Проверьте соединение и попробуйте снова.');
                    return;
                }
                if (!komiFindWatchTitle(id)) {
                    komiStatusFeedback('Не удалось загрузить аниме. Попробуйте продолжить просмотр ещё раз.');
                    return;
                }
            } catch {
                if (sameOwner()) komiStatusFeedback('Не удалось восстановить просмотр. Проверьте соединение и попробуйте снова.');
                return;
            }
            return preferred ? openWatchModal(id,null,0,preferred) : openWatchModal(id);
        }
        function saveKomiEpisode(animeId, season, index, time=0, duration=0, episodeNumber=0) {
            if (!currentUser) {
                if (!/^[1-9][0-9]{0,11}$/.test(String(animeId)) || !episodeNumber ||
                    (Math.floor(time) < 1 && (duration > 0 || komiGuestProgress[animeId]?.time > 0 &&
                        komiGuestProgress[animeId].season === season && komiGuestProgress[animeId].index === index))) return;
                const previous = komiGuestProgress[animeId];
                const card = previous?.title && previous?.poster ? previous : komiFindWatchTitle(animeId);
                komiGuestProgress[animeId] = {season,index,time,duration,episodeNumber,updated:Date.now(),
                    title:card?.title || previous?.title,poster:card?.poster || previous?.poster};
                const stale = Object.entries(komiGuestProgress).sort((a,b)=>b[1].updated-a[1].updated).slice(40);
                for (const [id] of stale) delete komiGuestProgress[id];
                try { localStorage.setItem(komiGuestProgressKey,JSON.stringify(komiGuestProgress)); } catch {}
                return;
            }
            const key = komiProgressKey(animeId);
            komiEpisodeProgress[key] = {season:Math.max(1,Math.floor(KomiPlayerCore.finite(season))),index:Math.floor(KomiPlayerCore.finite(index)),time:KomiPlayerCore.finite(time),duration:KomiPlayerCore.finite(duration),updated:Date.now()};
            userWatchHistory[key] = komiEpisodeProgress[key].time;
            saveData();
            komiStoreReadyResume();
            if (currentUser?.authUserId) persistAuthenticatedProgress(animeId, komiEpisodeProgress[key]);
        }
        function komiPlayerKind(url) {
            return KomiPlayerCore.source(url).kind;
        }
        function komiSafeUrl(url) {
            try { const u = new URL(url); return u.protocol === 'https:' ? u.href.replace(/"/g,'%22') : ''; } catch { return ''; }
        }
        function komiPlayerHtml(url, restrictedEmbed = false) {
            const source = KomiPlayerCore.source(url);
            if (!source.url) return '<div class="komi-player-notice" role="status">Для этой серии пока нет доступного плеера.</div>';
            if (source.kind === 'video' || source.kind === 'hls') return '<div class="player-box"><video id="animeVideoPlayer" aria-label="Видеоплеер аниме" controls preload="metadata" playsinline></video></div>';
            const originPermission = new URL(source.url).origin === location.origin ? '' : ' allow-same-origin';
            return '<div class="player-box"><iframe title="Внешний видеоплеер" src="' +
                escapeFriendHtml(source.url) + '" sandbox="allow-scripts' + (restrictedEmbed ? '' : ' allow-forms') + ' allow-presentation' + originPermission +
                '" allow="autoplay; fullscreen; picture-in-picture" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe></div>';
        }
        function showKomiPlayerError(video) {
            if (video !== document.getElementById('animeVideoPlayer')) return;
            video.komiMediaFailed = true;
            revealKomiPlayerRecovery('Не удалось загрузить серию', true);
        }
        function revealKomiPlayerRecovery(message, loadError = false) {
            const recovery = document.getElementById('komiPlayerRecovery');
            const status = document.getElementById('komiPlayerStatus');
            if (!recovery || !status) return;
            recovery.hidden = false;
            recovery.toggleAttribute('data-load-error', loadError);
            status.textContent = message;
            document.getElementById('komiPlayerHelp')?.setAttribute('aria-expanded', 'true');
        }
        function restoreKomiVideo(video) {
            const p = getKomiProgress(video.dataset.animeId || window.komiActiveAnimeId);
            if (p && p.season === Number(video.dataset.season) && p.index === Number(video.dataset.episode) && p.time > 0 && (!video.duration || p.time < video.duration-5)) {
                try { video.currentTime = p.time; } catch(e) {}
            }
        }
        function playNextEp(animeId, season, index) {
            const anime = komiFindWatchTitle(animeId);
            if (!anime) return;
            const eps = KomiPlayerCore.seasonEpisodes(anime.episodes, Number(season));
            if (index+1<eps.length) openWatchModal(String(animeId),season,index+1);
        }
        function komiAchievements(username) {
            // Milestones reflect saved account data only. No client-side XP or coin grants.
            const statuses = Object.values(userAnimeStatuses[username] || {});
            const watched = statuses.filter(v => v === 'Просмотрено').length;
            const watching = statuses.filter(v => v === 'Смотрю').length;
            const planned = statuses.filter(v => v === 'В планах').length;
            const listed = statuses.filter(v => ['Просмотрено','Смотрю','В планах','Отложено','Брошено'].includes(v)).length;
            const favorites = Object.keys(userFavorites[username] || {}).length;
            const friends = friendsFor(username).length;
            const premiumXp = window.KomiPremium?.xpForUsername(username) || 0;
            const questXp = currentUser?.username === username &&
                komiQuestRewardState.owner === currentUser?.authUserId
                ? Number(komiQuestRewardState.data?.quest_xp_total) || 0 : 0;
            const verified = currentUser?.username===username &&
                komiServerXpState.owner===currentUser?.authUserId
                ? komiServerXpState.data : null;
            const xp=verified?.xp ?? (watched*100+watching*20+friends*15+premiumXp+questXp);
            const raw = [
                ['first-watch','Просмотр','Первый просмотр',watched,1],
                ['watch-three','Просмотр','3 аниме',watched,3],
                ['watch-five','Просмотр','5 аниме',watched,5],
                ['watch-ten','Просмотр','10 аниме',watched,10],
                ['watch-25','Просмотр','25 аниме',watched,25],
                ['watch-50','Просмотр','Знаток аниме',watched,50],
                ['watch-100','Просмотр','100 аниме',watched,100],
                ['watch-250','Просмотр','Легенда 250',watched,250],
                ['watching-one','Просмотр','Начал смотреть',watching,1],
                ['watching-three','Просмотр','3 в процессе',watching,3],
                ['watching-five','Просмотр','Марафон',watching,5],
                ['watching-ten','Просмотр','10 в процессе',watching,10],
                ['plan-one','Коллекция','Первый план',planned,1],
                ['plan-five','Коллекция','5 в планах',planned,5],
                ['plan-ten','Коллекция','10 в планах',planned,10],
                ['plan-25','Коллекция','25 в планах',planned,25],
                ['favorite-one','Коллекция','Первое любимое',favorites,1],
                ['favorite-three','Коллекция','3 любимых',favorites,3],
                ['favorite-five','Коллекция','5 любимых',favorites,5],
                ['favorite-ten','Коллекция','10 любимых',favorites,10],
                ['favorite-25','Коллекция','25 любимых',favorites,25],
                ['list-one','Коллекция','Первое в списке',listed,1],
                ['list-five','Коллекция','Коллекция 5',listed,5],
                ['list-ten','Коллекция','Коллекция 10',listed,10],
                ['list-25','Коллекция','Коллекция 25',listed,25],
                ['list-50','Коллекция','Коллекция 50',listed,50],
                ['list-100','Коллекция','Коллекция 100',listed,100],
                ['friend-one','Сообщество','Первый друг',friends,1],
                ['friend-three','Сообщество','3 друга',friends,3],
                ['friend-five','Сообщество','Команда из 5',friends,5],
                ['friend-ten','Сообщество','10 друзей',friends,10],
                ['friend-20','Сообщество','20 друзей',friends,20],
                ['xp-500','Опыт','500 XP',xp,500],
                ['xp-1500','Опыт','1500 XP',xp,1500],
                ['xp-5000','Опыт','5000 XP',xp,5000]
            ];
            const achievements = raw.map(([id,category,label,value,target]) => ({
                id, category, label, value: Math.min(target, Math.max(0, Number(value) || 0)),
                target, earned: Number(value) >= target
            }));
            return {watched, watching, planned, favorites, listed, friends, xp, premiumXp,
                level: Math.floor(xp/500)+1, achievements,
                badges: achievements.filter(item => item.earned).map(item => item.label)};
        }
        function komiRecommendations() {
            if (!currentUser) return [];
            const statuses=userAnimeStatuses[currentUser.username]||{};
            const favs=userFavorites[currentUser.username]||{};
            const tastes={};
            animeList.forEach(a=>{if(statuses[a.id]||favs[a.id]) (a.genres||[]).forEach(g=>{tastes[g]=(tastes[g]||0)+1;});});
            // Only seven results are shown. Keep the best seven in stable score
            // order rather than allocating and sorting thousands of objects.
            const best = [];
            for (const anime of animeList) {
                if (statuses[anime.id] || favs[anime.id]) continue;
                const score = (anime.genres||[]).reduce((n,g)=>n+(tastes[g]||0),0)*10+
                    (Number(anime.shikiRating)||0);
                if (best.length === 7 && score <= best[6].score) continue;
                let position = best.findIndex(item => score > item.score);
                if (position === -1) position = best.length;
                best.splice(position,0,{anime,score});
                if (best.length > 7) best.pop();
            }
            return best.map(item=>item.anime);
        }

        function komiRecentMarkup(username, limit=6) {
            if (!username || username !== currentUser?.username) return '';
            const prefix=username+'_';
            const items=Object.entries(komiEpisodeProgress).filter(([key,p])=>key.startsWith(prefix)&&p&&p.updated).sort((a,b)=>b[1].updated-a[1].updated).slice(0,limit).map(([key,p])=>({anime:animeList.find(a=>String(a.id)===key.slice(prefix.length)),p})).filter(x=>x.anime);
            if (!items.length) return '<div class="komi-recent-empty">Здесь появятся аниме, которые ты недавно открывал для просмотра.</div>';
            return '<div class="komi-recent-grid">'+items.map(({anime,p})=>'<button class="komi-recent-card" data-komi-onclick="resumeKomiAnime(\''+anime.id+'\')"><img loading="lazy" src="'+escapeFriendHtml(anime.poster||'')+'" alt=""><span class="komi-recent-info"><strong>'+escapeFriendHtml(anime.title)+'</strong><small>Сезон '+p.season+' · Серия '+(p.index+1)+'</small><em>Продолжить →</em></span></button>').join('')+'</div>';
        }

        function komiAnimeYear(anime) {
            return KomiPlayerCore.titleReleaseYear(anime);
        }

        function showKomiYear(year) {
            catalogFilterYear = String(year);
            catalogVisibleCount = komiCatalogPageSize();
            navigate('catalog');
        }

        function komiYearSections() {
            const years = ['2026', '2025', '2024'];
            const groups = new Map(years.map(year=>[year,{count:0,items:[]}]));
            for (const anime of animeList) {
                const group=groups.get(komiAnimeYear(anime));
                if (!group) continue;
                group.count++;
                if (group.items.length<7) group.items.push(anime);
            }
            return years.map(year => {
                const {items,count}=groups.get(year);
                if (!items.length) return '';
                return '<section class="komi-feature-section"><div class="section-header"><h2 class="section-title"> Аниме ' + year + '</h2><button class="section-see-all" data-komi-onclick="showKomiYear(\'' + year + '\')">Все аниме ' + year + ' · ' + count + '</button></div><div class="anime-grid">' + items.map(a => renderCard(a, {variant:'discovery',deferArtwork:false})).join('') + '</div></section>';
            }).join('');
        }


        const komiExternalCalendar = new Map();
        let komiCalendarLoading = false;
        let komiCalendarError = '';
        let komiCalendarLastFetch = 0;

        function renderKomiScheduleView() {
            window.KomiHomeReleases?.mountSchedule(document.getElementById('mainContainer'), {
                animeList, schedule:komiExternalCalendar, scheduleLoading:komiCalendarLoading,
                scheduleReady:Boolean(komiCalendarLastFetch && !komiCalendarError), scheduleFailed:Boolean(komiCalendarError),
                catalogReady:komiHomeCatalogReady, catalogFailed:catalogInitialLoadFailed,
                posterSource:anime => komiCardPosterSource(anime.poster || anime.banner),
                refresh:() => {
                    if (catalogInitialLoadFailed) void loadDataFromCloud();
                    void loadKomiEpisodeSchedule(true);
                }
            });
        }

        function renderKomiHomeSchedule(selectedDay) {
            const storefront = document.querySelector('.komi-home-storefront');
            if (!storefront || !window.KomiHomeReleases) return;
            window.KomiHomeReleases.updateUpcoming(storefront, {
                animeList:!komiHomeCatalogReady && komiHomeFeed ? komiHomeFeed.calendar : animeList,
                artwork:animeArtwork, schedule:komiExternalCalendar,
                posterSource:anime => komiCardPosterSource(anime.poster || anime.banner),
                scheduleLoading:komiCalendarLoading, scheduleError:komiCalendarError, selectedDay
            });
            window.KomiHomeDiscovery?.observeViewport(storefront);
        }

        document.addEventListener('click', event => {
            const day = event.target.closest?.('#komiHomeUpcoming button[data-home-schedule-day]');
            if (currentView === 'home' && day?.getAttribute('aria-pressed') === 'false')
                renderKomiHomeSchedule(day.dataset.homeScheduleDay);
        });

        // Fetch public broadcast dates directly as a fallback for delayed GitHub Actions.
        // No secrets or private user information are sent to AniList.
        async function loadKomiEpisodeSchedule(force = false) {
            if (force && komiHomeFeedMode && !komiHomeCatalogReady) {
                komiStartCatalogFromHomeFeed?.();
                if (komiCatalogLoadPending) await komiCatalogLoadPending;
                if (!komiHomeCatalogReady) {
                    komiCalendarError='Каталог временно недоступен.';
                    renderKomiHomeSchedule();
                    return;
                }
            }
            const now = Date.now();
            if (komiCalendarLoading || (!animeList.length && currentView !== 'schedule')) return;
            if (!force && now - komiCalendarLastFetch < 25 * 60 * 1000) return;
            komiCalendarLoading = true;
            komiCalendarError = '';
            if (currentView === 'schedule') renderKomiScheduleView();
            const refreshButton = document.querySelector('#komiHomeUpcoming .komi-home-all');
            if (refreshButton) {
                refreshButton.disabled = true;
                refreshButton.setAttribute('aria-busy','true');
            }
            // Store public airing dates independently of catalog loading progress.
            const query = 'query ($page:Int,$from:Int,$to:Int) { Page(page:$page,perPage:50) { pageInfo { hasNextPage } airingSchedules(airingAt_greater:$from,airingAt_lesser:$to,sort:TIME) { airingAt episode media { idMal isAdult } } } }';
            try {
                const discovered = new Map();
                const start = Math.floor(now / 1000) - 60;
                const end = start + 14 * 86400;
                for (let page = 1; page <= 12; page++) {
                    const response = await fetch('https://graphql.anilist.co', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
                        body: JSON.stringify({ query, variables: { page, from: start, to: end } }),
                        signal: AbortSignal.timeout(15000)
                    });
                    if (!response.ok) throw new Error('AniList HTTP ' + response.status);
                    const body = await response.json();
                    if (body.errors?.length) throw new Error(body.errors[0].message || 'Ошибка API');
                    const pageData = body.data?.Page;
                    if (!pageData) throw new Error('Нет ответа расписания');
                    for (const item of pageData.airingSchedules || []) {
                        const id = Number(item.media?.idMal);
                        const time = Number(item.airingAt) * 1000;
                        if (!Number.isSafeInteger(id) || id <= 0 || item.media?.isAdult || time <= now) continue;
                        if (!discovered.has(id) || discovered.get(id).at > time) {
                            discovered.set(id, { at: time, episode: Number(item.episode) || null });
                        }
                    }
                    if (!pageData.pageInfo?.hasNextPage) break;
                    await new Promise(resolve => setTimeout(resolve, 500));
                }
                // Preserve known dates if there was a temporary upstream issue.
                komiExternalCalendar.clear();
                for (const [id, value] of discovered) komiExternalCalendar.set(id, value);
                komiCalendarLastFetch = Date.now();
            } catch (error) {
                komiCalendarError = error.message || 'Неизвестная ошибка';
                // Retry later but do not hammer a rate-limited API on every render.
                komiCalendarLastFetch = Date.now() - 20 * 60 * 1000;
                console.warn('Komi AniList calendar:', komiCalendarError);
            } finally {
                komiCalendarLoading = false;
                if (currentView === 'schedule') renderKomiScheduleView();
                if (currentView === 'home') renderKomiHomeSchedule();
            }
        }

        function toggleKomiWatchFullscreen() {
            const modal=document.getElementById('watchModal');
            const surface=modal?.querySelector('.player-wrapper');
            if (!surface) return;
            if (document.fullscreenElement === surface) {
                document.exitFullscreen?.().catch(() => {});
            } else if (surface.requestFullscreen && document.fullscreenEnabled) {
                surface.requestFullscreen().catch(() => modal.classList.toggle('komi-watch-fullscreen'));
            } else modal.classList.toggle('komi-watch-fullscreen');
        }
        function komiExitWatch() {
            const id = komiActiveWatchTitle?.id;
            closeWatchModal(true);
            if (id) location.assign('/anime/' + encodeURIComponent(id));
        }
        function closeWatchModal(keepWatchRoute = false, keepSurface = false) {
            const wasWatching = document.getElementById('watchModal')?.classList.contains('active');
            if (!keepSurface) {
                komiWatchSourceIntent = null;
                komiUnverifiedSourceConsent = null;
                komiActiveWatchTitle = null;
            }
            if (keepWatchRoute !== true && /^\/anime\/[1-9][0-9]{0,11}$/.test(location.pathname) && location.hash === '#player') {
                history.replaceState(null, '', '/');
            }
            window.KomiMobileSheets?.close?.(false);
            window.KomiPlayerUX?.cancelPendingNext?.();
            window.KomiPlayerUX?.disposeCinema?.();
            ++komiDetailOpenToken;
            if (document.fullscreenElement?.closest?.('#watchModal')) document.exitFullscreen?.().catch(() => {});
            document.getElementById('watchModal')?.classList.remove('komi-watch-fullscreen');
            const videoEl = document.getElementById('animeVideoPlayer');
            if (videoEl) {
                saveProgress(videoEl.dataset.animeId, videoEl, true);
                videoEl.komiRestored = false;
                if (videoEl.dataset.komiStream === 'true') videoEl.komiWatchStatsDispose?.();
                else disposeKomiMedia(videoEl);
            }
            window.KomiStreams?.unmount(document.getElementById('komiNativeStream'));
            if (!keepSurface) {
                const watch = document.getElementById('watchModal');
                watch.classList.remove('active');
                const main = document.getElementById('mainContainer');
                main?.removeAttribute('hidden');
                const skip = document.querySelector('.komi-skip-link');
                if (skip) skip.href = '#mainContainer';
            }
            document.getElementById('watchModalContent').replaceChildren();
            if (!keepSurface) {
                window.KomiPageMeta?.sync(currentView);
                if (wasWatching && ['home','mine'].includes(currentView)) render();
            }
        }

        // Explicit playback mode lasts only for this open episode.
        let komiUnverifiedSourceConsent = null;
        function komiAdFreeOnly(animeId, season, index, hasApproved) {
            const episode = [String(animeId), season, index].join(':');
            if (komiUnverifiedSourceConsent?.episode === episode)
                return komiUnverifiedSourceConsent.adFreeOnly;
            komiUnverifiedSourceConsent = null;
            return hasApproved;
        }
        function setKomiAdFreeOnly(animeId, season, index, enabled) {
            komiUnverifiedSourceConsent = {
                episode: [String(animeId), season, index].join(':'), adFreeOnly: enabled
            };
        }
        // Every supported anime can request a *fresh* signed AniVibe iframe on
        // demand. Never store temporary partner URLs in Supabase or localStorage.
        // Guest iframe advertising and Russian audio vary by provider/episode:
        // do not certify this embed as "Без рекламы" without partner evidence.
        const KOMI_ANIVIBE_LABEL = 'AniVibe · партнёрский';
        let komiAniVibeFeatureCache = {until:0,promise:null};
        async function komiAniVibeEnabled() {
            const now=Date.now();
            if (komiAniVibeFeatureCache.promise && komiAniVibeFeatureCache.until>now)
                return komiAniVibeFeatureCache.promise;
            komiAniVibeFeatureCache={
                until:now+60000,
                promise:fetch('/api/anivibe?enabled=1',{
                    credentials:'same-origin',cache:'no-store',
                    signal:AbortSignal.timeout(2500)
                }).then(async r=>r.ok && (await r.json()).embedEnabled===true).catch(()=>false)
            };
            return komiAniVibeFeatureCache.promise;
        }
        async function komiAniVibeEpisodeSource(shikimoriId, episodeNumber) {
            if(!Number.isSafeInteger(shikimoriId) || shikimoriId<=0 ||
               !Number.isSafeInteger(episodeNumber) || episodeNumber<=0 || episodeNumber>1000)
                return '';
            if(!await komiAniVibeEnabled()) return '';
            try {
                const check=await fetch('/api/anivibe?availability='+shikimoriId,{
                    credentials:'same-origin',cache:'no-store',
                    signal:AbortSignal.timeout(4500)
                });
                if(!check.ok) return '';
                const metadata=await check.json();
                if(metadata.available!==true || metadata.embedEnabled!==true) return '';
                // Only ask for one short-lived token when the viewer opens a
                // real episode. The backend checks the origin and token limits.
                const signed=await fetch('/api/anivibe',{
                    method:'POST',credentials:'same-origin',cache:'no-store',
                    headers:{'Content-Type':'application/json'},
                    body:JSON.stringify({shikimoriId,episode:episodeNumber}),
                    signal:AbortSignal.timeout(7500)
                });
                if(!signed.ok) return '';
                const body=await signed.json();
                const source=KomiPlayerCore.source(body.url);
                if(source.kind!=='embed') return '';
                const host=new URL(source.url).hostname.toLowerCase();
                return host==='anivibe.pro' || host.endsWith('.anivibe.pro')
                    ? source.url : '';
            } catch { return ''; }
        }
        function changePlayerSource(animeId, season, epIdx, sourceName, options = null) {
            // Persist only an explicit selection, never silently learned fallbacks.
            const accountId = currentUser?.authUserId;
            if (window.KomiSourcePrefs?.recordChoice) window.KomiSourcePrefs.recordChoice(animeId, sourceName, accountId);
            else if (!accountId) try { localStorage.setItem('komi_source_' + animeId, sourceName); } catch {}
            return openWatchModal(animeId, season, epIdx, sourceName, null, options);
        }

        // Cache only active title details; card payloads never include playback URLs.
        const komiDetailsPending = new Map();
        async function komiLoadHomeReleaseStill(card) {
            if (!_supabase || document.hidden) return '';
            const id = card.dataset.komiAnimeId;
            const anime = animeList.find(item => String(item.id) === id) ||
                komiHomePreviewCatalog?.find(item => String(item.id) === id);
            if (!anime) return '';
            const direct = !card.dataset.komiResumeSeason && Array.isArray(anime.episodes)
                ? window.KomiHomeReleases.selectRecent([anime])[0] : null;
            const details = direct?.still ? anime : await ensureKomiAnimeDetails({...anime});
            if (card.dataset.komiResumeSeason) {
                const episode = window.KomiHomeDiscovery.resumeEpisode(details, {
                    season:card.dataset.komiResumeSeason,
                    index:card.dataset.komiResumeIndex,
                    episodeNumber:card.dataset.komiResumeNumber
                });
                return window.KomiHomeReleases.episodeStill(episode);
            }
            const episodeLink = card.parentElement?.querySelector('.komi-release-watch');
            if (!episodeLink) return '';
            const route = new URL(episodeLink.href);
            const [entry] = window.KomiHomeReleases.selectRecent([details]);
            if (entry && entry.number === Number(route.searchParams.get('episode')) &&
                (!route.searchParams.has('season') || entry.season === Number(route.searchParams.get('season'))))
                return entry.still;
            return '';
        }
        let komiPrefetchTimer = 0;
        let komiPrefetchBusy = false;
        let komiPrefetchTimes = [];
        function komiScheduleDetailPrefetch(event) {
            if (!_supabase || !komiHomeCatalogReady || document.hidden || komiPrefetchBusy ||
                (event.type === 'pointerover' && event.pointerType === 'touch') ||
                navigator.connection?.saveData || /(^|-)2g$/.test(navigator.connection?.effectiveType || '')) return;
            const card = event.target.closest?.('[data-komi-anime-id]');
            if (!card || card.contains(event.relatedTarget)) return;
            const id = card.dataset.komiAnimeId;
            if (!/^[1-9][0-9]{0,11}$/.test(id || '')) return;
            clearTimeout(komiPrefetchTimer);
            komiPrefetchTimer = setTimeout(async () => {
                if (document.hidden || !card.isConnected || komiPrefetchBusy ||
                    document.getElementById('watchModal')?.classList.contains('active')) return;
                if (!card.matches(':hover') && !card.contains(document.activeElement)) return;
                const anime = animeList.find(item => String(item.id) === id);
                if (!anime || (anime.komiDetailsLoaded && anime.komiDetailsLoadedAt === anime.komiCardUpdatedAt)) return;
                komiPrefetchTimes = komiPrefetchTimes.filter(time => Date.now() - time < 60000);
                if (komiPrefetchTimes.length >= 6) return;
                komiPrefetchTimes.push(Date.now());
                komiPrefetchBusy = true;
                try { await ensureKomiAnimeDetails(anime); } catch {} finally { komiPrefetchBusy = false; }
            }, 250);
        }
        document.addEventListener('pointerover', komiScheduleDetailPrefetch, {passive:true});
        document.addEventListener('focusin', komiScheduleDetailPrefetch);
        let komiDetailOpenToken = 0;
        async function ensureKomiAnimeDetails(anime) {
            const id = String(anime.shikimoriId || anime.id);
            if (anime.komiDetailsLoaded && anime.komiDetailsLoadedAt === anime.komiCardUpdatedAt) return anime;
            const pendingKey = id + ':' + String(anime.komiCardUpdatedAt || '');
            if (komiDetailsPending.has(pendingKey)) {
                const loaded = await komiDetailsPending.get(pendingKey);
                if (loaded !== anime) Object.assign(anime, loaded, {komiCardUpdatedAt:anime.komiCardUpdatedAt,komiVerifiedDubMask:anime.komiVerifiedDubMask});
                return anime;
            }
            const version = anime.komiCardUpdatedAt;
            const request = (async () => {
                const { data: row, error } = await _supabase.from('anime_catalog')
                    .select('data').eq('shikimori_id', Number(id)).single();
                if (error) throw error;
                if (!row?.data || typeof row.data !== 'object') throw new Error('Данные аниме отсутствуют');
                Object.assign(anime, row.data, {
                    id, shikimoriId: Number(id),
                    komiVerifiedDubMask:anime.komiVerifiedDubMask,
                    episodes: Array.isArray(row.data.episodes) ? row.data.episodes : [],
                    episodeCount: Array.isArray(row.data.episodes) ? row.data.episodes.length : 0,
                    komiDetailsLoaded: true,
                    komiDetailsLoadedAt: version
                });
                return anime;
            })().finally(() => komiDetailsPending.delete(pendingKey));
            komiDetailsPending.set(pendingKey, request);
            return request;
        }

        function komiWatchEpisodePresentation(animeId, season, episodes) {
            return KomiPlayerCore.episodePresentation(animeId, season, episodes);
        }

        // A detail action opens the existing anime details accordion; the card itself
        // still opens the episode normally, including on touch screens.
        document.addEventListener('click', event => {
          const detail = event.target.closest?.('[data-komi-card-detail]');
          if (!detail) return;
          event.preventDefault();
          event.stopPropagation();
          const id = detail.closest('.anime-card')?.dataset.komiAnimeId;
          if (!/^[1-9][0-9]{0,14}$/.test(String(id || '')) || typeof openWatchModal !== 'function') return;
          Promise.resolve(openWatchModal(id)).then(() => {
            const pane = document.querySelector('#watchModal .komi-clean-extras');
            if (!pane) return;
            pane.open = true;
            pane.scrollIntoView({block:'start',behavior:window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth'});
          }).catch(error => console.warn('Komi details:',error));
        }, true);

        let komiWatchEntryRequest = 0;
        async function openWatchModal(id, selectedSeason = null, selectedEpIdx = 0, requestedSource = null, requestedEpisodeNumber = null, watchOptions = null) {
            window.komiActivateHomeBaseStyles?.();
            komiBindPremiumClient();
            window.komiActivateCatalogExtensions?.();
            window.komiActivateRouteStyles?.('watch');
            const initialWatchRoute = location.href;
            const entryRequest = ++komiWatchEntryRequest;
            const stylesReady = window.komiWaitForDirectWatchCss?.();
            const modulesReady = window.komiWaitForHomeWatchModules?.();
            if (stylesReady || modulesReady) {
                await Promise.all([stylesReady,modulesReady]);
                if (location.href !== initialWatchRoute || entryRequest !== komiWatchEntryRequest) return;
            }
            // Cold episode links can arrive before the signed-in account is restored.
            const accountReady = window.komiWaitForPlaybackAccount?.();
            if (accountReady) await accountReady;
            // Keep watch-specific CSS out of the first paint critical path.
            const watchStyle=document.querySelector('link[data-komi-deferred-style="watch"]');
            if (watchStyle) watchStyle.media='all';
            siteStats.views++;
            saveData();
            
            // Background catalogue pages can temporarily replace the title that
            // opened this viewer. Keep its episode order stable until closing.
            const anime = String(komiActiveWatchTitle?.id) === String(id) ? komiActiveWatchTitle :
                komiFindWatchTitle(id);
            if (!anime) return;
            komiActiveWatchTitle = anime;
            if (komiDirectWatchTitle === anime) komiDirectWatchTitle = null;
            // Carry the visible source across episode/season navigation. A remembered
            // preference alone ranks below direct streams, so it cannot preserve an
            // explicit iframe voice choice. This does not persist automatic fallbacks.
            const continuingWatch = String(window.komiActiveAnimeId) === String(id) &&
                document.getElementById('watchModal')?.classList.contains('active');
            const directColdEntry = !continuingWatch &&
                document.documentElement?.classList.contains('komi-watch-entry') &&
                document.querySelector('meta[name="komi-watch-entry-id"]')?.content === String(anime.id);
            // Read this before building the player. Scrolling to the same
            // position after mounting would force layout of the entire surface.
            const resetEntryScroll = !directColdEntry || window.scrollY > 0;
            const audioLanguage = KomiPlayerCore.playbackAudioLanguage(currentUser?.audioLanguage);
            const accountId = currentUser?.authUserId;
            const titleVoice = accountId
                ? window.KomiSourcePrefs?.titleChoice?.(id, accountId) || '' : '';
            const continuingIntent = continuingWatch && komiWatchSourceIntent?.animeId === String(id)
                ? komiWatchSourceIntent : null;
            const continuingSource = continuingWatch
                ? continuingIntent?.name || (!audioLanguage && document.getElementById('komiWatchSourceSelect')?.value) || null : null;
            const sourceRequest = requestedSource ?? (continuingSource === 'Недоступно' ? null : continuingSource);
            const preferredPlayerKey = watchOptions?.playerKey || (requestedSource === null ? continuingIntent?.playerKey : '');
            const intendedVoice = watchOptions?.voiceIntent ?? (sourceRequest || titleVoice);
            const previousControl = document.activeElement;
            const returnWatchFocus = previousControl?.closest('#watchModal') &&
                (previousControl.matches('.komi-watch-navbtn.primary') ? '.komi-episode-navigation .komi-watch-navbtn.primary' :
                previousControl.matches('.komi-watch-navbtn') ? '.komi-episode-navigation .komi-watch-navbtn:not(.primary)' :
                previousControl.matches('#komiWatchPlayerSelect') ? '#komiWatchPlayerSelect' :
                previousControl.matches('#komiWatchSourceSelect') ? '#komiWatchSourceSelect' :
                previousControl.matches('.komi-mobile-watch-player') ? '.komi-mobile-watch-player' :
                previousControl.matches('.komi-mobile-watch-source') ? '.komi-mobile-watch-source' :
                previousControl.matches('.season-tab-btn') ? '.season-tabs .season-tab-btn.active' :
                previousControl.matches('#komiAllowUnverifiedSource, #komiFallbackExternal, #komiAdFreeOnlyToggle') ? '.komi-player-heading h1' :
                previousControl.matches('.komi-episode-number') ? (previousControl.closest('#komiMobileSheet')
                    ? '.komi-mobile-watch-episodes' : '.komi-episode-number[aria-current="true"]') : null);
            closeWatchModal(true, true);
            const requestToken = komiDetailOpenToken;
            const watchBack = '<a class="komi-watch-title-back" href="/anime/' + encodeURIComponent(anime.id) +
                '" aria-label="К карточке аниме"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><use href="/assets/navigation-icons.svg#chevron-left"/></svg><span>К аниме</span></a>';
            const showWatchPending = (body, message) => {
                body.innerHTML = '<div class="komi-cinema-pending">' + watchBack + '<div class="komi-cinema-pending-screen"><p role="status">' +
                    escapeFriendHtml(message) + '</p></div></div>';
            };
            const presentWatch = () => {
                const watch = document.getElementById('watchModal');
                const opening = !watch.classList.contains('active');
                watch.classList.add('active');
                watch.tabIndex = -1;
                document.getElementById('mainContainer')?.setAttribute('hidden', '');
                const skip = document.querySelector('.komi-skip-link');
                if (skip) skip.href = '#watchModal';
                document.documentElement?.classList.remove('komi-watch-entry');
                document.getElementById('komiWatchEntry')?.setAttribute('aria-hidden','true');
                if (opening && resetEntryScroll) window.scrollTo?.({top:0,behavior:'instant'});
            };
            if (!anime.komiDetailsLoaded || anime.komiDetailsLoadedAt !== anime.komiCardUpdatedAt) {
                const modal = document.getElementById('watchModal');
                const body = document.getElementById('watchModalContent');
                showWatchPending(body, 'Загружаем описание и серии…');
                presentWatch();
                try {
                    await ensureKomiAnimeDetails(anime);
                } catch (error) {
                    if (requestToken === komiDetailOpenToken && modal.classList.contains('active'))
                        body.innerHTML = '<section class="komi-cinema-pending">' + watchBack + '<p role="alert">Не удалось загрузить серии. Попробуйте открыть аниме снова.</p></section>';
                    return;
                }
                if (requestToken !== komiDetailOpenToken || !modal.classList.contains('active')) return;
            }
            const catalogWatchEpisodes = KomiPlayerCore.playableQuarantinedTitleEpisodes(
                Array.isArray(anime.episodes) ? anime.episodes : [],anime.id);
            const streams = window.KomiStreams;
            let streamRows = streams ? await streams.read(_supabase, anime) : [];
            if (requestToken !== komiDetailOpenToken) return;
            if (streams && !streamRows.length && !watchOptions?.skipStream) {
                const number = Number(requestedEpisodeNumber) || KomiPlayerCore.episodeNumber(catalogWatchEpisodes[selectedEpIdx] || {}) || 1;
                const updated = await Promise.race([
                    streams.request(_supabase, anime, number),
                    new Promise(resolve => setTimeout(() => resolve(false), 1800))
                ]);
                if (updated) streamRows = await streams.read(_supabase, anime);
            }
            if (requestToken !== komiDetailOpenToken) return;
            const {episodes:watchEpisodes, streamFor} = streams
                ? streams.catalogEpisodes(catalogWatchEpisodes, streamRows, anime.id)
                : {episodes:catalogWatchEpisodes, streamFor:() => null};
            if (!watchEpisodes.length) {
                const notice = komiCatalogAnnounced(anime) ? 'Анонс. Серий для просмотра пока нет.' :
                    'Серии для «'+escapeFriendHtml(anime.title)+'» пока не добавлены. Бот проверит источники при следующей синхронизации.';
                presentWatch();
                document.getElementById('watchModalContent').innerHTML = '<section class="komi-cinema-pending">' + watchBack +
                    '<h1>'+escapeFriendHtml(anime.title || 'Аниме')+'</h1><p class="komi-player-notice" role="status">'+notice+'</p></section>'+animeDetailsMarkup(anime);
                renderAnimeExtras(anime);
                window.KomiComments?.mount(anime.id);
                return;
            }

            const seasonNumbers = [...new Set(watchEpisodes.map(KomiPlayerCore.episodeSeason))].sort((a,b) => a - b);
            const progressForResume = selectedSeason === null ? getKomiProgress(anime.id) : null;
            const resumeChoice = selectedSeason === null && requestedEpisodeNumber === null
                ? KomiPlayerCore.resumeTarget(seasonNumbers.flatMap(season =>
                    KomiPlayerCore.seasonEpisodes(watchEpisodes,season).map(ep=>{
                        const number=KomiPlayerCore.episodeNumber(ep);
                        return {season,number,slots:ep.slots,
                            playable:!!streamFor(ep, season) || Object.keys(KomiPlayerCore.watchEpisodeSources(ep.sources,{animeId:anime.id,season,number})).length>0};
                    }).filter(ep=>ep.playable)),progressForResume) : null;
            let seasonWanted = resumeChoice?.season ?? (selectedSeason === null ? Number(progressForResume?.season) : Number(selectedSeason));
            const playableLinkedEpisode = (ep, season) => KomiPlayerCore.episodeNumber(ep) === requestedEpisodeNumber &&
                (!!streamFor(ep, season) || Object.keys(KomiPlayerCore.watchEpisodeSources(ep.sources, {animeId:anime.id,season,number:requestedEpisodeNumber})).length);
            if (requestedEpisodeNumber !== null) {
                const linked = seasonNumbers.filter(season => (selectedSeason === null || season === Number(selectedSeason)) &&
                    KomiPlayerCore.seasonEpisodes(watchEpisodes,season).some(ep=>playableLinkedEpisode(ep,season)));
                if (linked.length !== 1) {
                    const body = document.getElementById('watchModalContent');
                    const options = linked.map(season => '<button type="button" class="btn-secondary" id="komiEpisodeLinkSeason'+
                        season+'">Сезон '+season+'</button>').join(' ');
                    body.innerHTML = '<section class="komi-episode-link-status" aria-labelledby="komiEpisodeLinkTitle">' + watchBack +
                        '<h1 id="komiEpisodeLinkTitle">' + escapeFriendHtml(anime.title) + '</h1><h2>Серия '+requestedEpisodeNumber+'</h2><p role="status">'+
                        (linked.length ? 'Этот номер есть в нескольких сезонах. Выбери нужный сезон.' : 'По этой ссылке не нашлось доступного источника. Открой список серий, чтобы выбрать другую.')+
                        '</p><div>'+ (options || '<button type="button" class="btn-secondary" id="komiOpenEpisodeList">Открыть список серий</button>')+'</div></section>';
                    for (const season of linked) document.getElementById('komiEpisodeLinkSeason'+season)
                        ?.addEventListener('click',()=>openWatchModal(String(anime.id),season,0,null,requestedEpisodeNumber));
                    document.getElementById('komiOpenEpisodeList')?.addEventListener('click',()=>{
                        const season=seasonNumbers.includes(Number(selectedSeason))?Number(selectedSeason):seasonNumbers[0];
                        void openWatchModal(String(anime.id),season,0,null,null).then(()=>{
                            if(window.matchMedia?.('(max-width: 767px)').matches){
                                const button=document.querySelector('#watchModal .komi-mobile-watch-episodes');
                                if(button)window.KomiMobileSheets?.openEpisodes(button);
                            }else document.querySelector('#watchModal .komi-watch-sidebar')?.scrollIntoView({block:'nearest'});
                        }).catch(()=>{const node=document.getElementById('watchModalContent');if(node){const status=document.createElement('p');status.setAttribute('role','alert');status.textContent='Не удалось открыть список серий. Обновите страницу.';node.prepend(status);}});
                    },{once:true});
                    presentWatch();
                    return;
                }
                seasonWanted=linked[0];
            }
            const defaultStreamSeason = selectedSeason === null && selectedEpIdx === 0 && !progressForResume && requestedSource === null && requestedEpisodeNumber === null
                ? seasonNumbers.find(season => KomiPlayerCore.seasonEpisodes(watchEpisodes, season).some(ep => streamFor(ep, season)))
                : undefined;
            const activeSeason = seasonNumbers.includes(seasonWanted) ? seasonWanted : defaultStreamSeason ?? seasonNumbers[0];
            const currentSeasonEpisodes = KomiPlayerCore.seasonEpisodes(watchEpisodes, activeSeason);
            const targetIndex = requestedEpisodeNumber !== null
                ? currentSeasonEpisodes.findIndex(episode=>playableLinkedEpisode(episode,activeSeason))
                : resumeChoice ? currentSeasonEpisodes.findIndex(ep=>KomiPlayerCore.episodeNumber(ep)===resumeChoice.number)
                : progressForResume?.season === activeSeason
                    ? currentSeasonEpisodes.findIndex(episode => episode.slots.includes(Number(progressForResume.index)))
                    : defaultStreamSeason !== undefined
                        ? currentSeasonEpisodes.findIndex(ep => streamFor(ep, activeSeason)) : Number(selectedEpIdx);
            const activeIndex = Number.isInteger(targetIndex) && targetIndex >= 0 && targetIndex < currentSeasonEpisodes.length ? targetIndex : 0;
            const currentEp = currentSeasonEpisodes[activeIndex];
            if (!currentEp) return;
            const displayNumber = KomiPlayerCore.episodeNumber(currentEp) || activeIndex + 1;
            const sources = KomiPlayerCore.watchEpisodeSources(currentEp.sources, {
                animeId: anime.id, season: activeSeason, number: displayNumber
            });
            const removedUnavailableSource = Object.keys(sources).length < Object.keys(currentEp.sources).length;
            // Revalidate explicit consent after resolving the current episode.
            if (watchOptions?.allowExternalEpisode === displayNumber && Number(selectedSeason) === activeSeason)
                setKomiAdFreeOnly(anime.id, activeSeason, activeIndex, false);
            const hasApproved = Object.entries(sources).some(([name, url]) => KomiPlayerCore.verifiedAdFree(name, url));
            const adFreeOnly = komiAdFreeOnly(anime.id, activeSeason, activeIndex, hasApproved);
            const episodeStream = streamFor(currentEp, activeSeason);
            const streamCandidate = !watchOptions?.skipStream && (requestedSource === null || requestedSource === streams?.sourceName)
                ? episodeStream : null;
            let streamEpisode = null;
            let streamModule;
            if (streamCandidate) {
                try {
                    streamModule = await streams.load();
                    if (streamModule.hasSource(streamCandidate)) streamEpisode = streamCandidate;
                } catch { /* Preserve the installed player when the HLS bundle is unavailable. */ }
                if (requestToken !== komiDetailOpenToken) return;
            }
            // Mikai numbers belong to one MAL title, not a multi-season Komi
            // aggregation. Only load an exact, already approved embed when
            // there is no season ambiguity. The client bounds the wait.
            const mikaiId = Number(anime.malId || anime.mal_id || anime.shikimoriId);
            const exactEpisodeNumber = KomiPlayerCore.episodeNumber(currentEp);
            let mikaiTracks = {};
            if (!streamEpisode && document.querySelector('meta[name=komi-mikai-unified]')?.content === '1' &&
                !adFreeOnly && mikaiId && exactEpisodeNumber && currentEp.supplemental !== true &&
                seasonNumbers.length === 1 && window.KomiMikai?.episodeSources) {
                const watchEntryRoute = location.href;
                mikaiTracks = await window.KomiMikai.episodeSources(mikaiId, exactEpisodeNumber);
                if (requestToken !== komiDetailOpenToken || location.href !== watchEntryRoute) return;
                const knownUrls = new Set(Object.values(sources));
                for (const [name, url] of Object.entries(mikaiTracks)) {
                    if (Object.hasOwn(sources,name) || knownUrls.has(url)) continue;
                    sources[name] = url;
                    knownUrls.add(url);
                }
            }
            let preferredSource = sourceRequest;
            if (preferredSource === null) {
                preferredSource = window.KomiSourcePrefs?.preferredFor(anime.id, Object.keys(sources), accountId)?.name || null;
                if (!preferredSource && !audioLanguage) {
                    try { preferredSource = localStorage.getItem('komi_source_' + anime.id); } catch {}
                }
            }
            // A known ordinary source can open immediately. Only ask for a
            // signed partner iframe when needed or when it was selected.
            const needsPartnerFallback = !Object.keys(sources).length;
            const tryPartner = !streamEpisode && !adFreeOnly && (
                needsPartnerFallback || sourceRequest === KOMI_ANIVIBE_LABEL || preferredPlayerKey === 'anivibe' ||
                (sourceRequest === null && preferredSource === KOMI_ANIVIBE_LABEL)
            );
            if (tryPartner) {
                const pending=document.getElementById('watchModalContent');
                showWatchPending(pending, 'Подбираем плеер для серии…');
                presentWatch();
                const signedUrl=await komiAniVibeEpisodeSource(
                    Number(anime.shikimoriId || anime.id),
                    displayNumber
                );
                if(requestToken!==komiDetailOpenToken ||
                   !document.getElementById('watchModal').classList.contains('active')) return;
                if(signedUrl) sources[KOMI_ANIVIBE_LABEL]=signedUrl;
            }
            // A time-limited partner source may have become available above.
            // Honor an explicitly remembered studio when it exists in this episode.
            const availablePreference = sourceRequest === null
                ? window.KomiSourcePrefs?.preferredFor(anime.id, Object.keys(sources), accountId)?.name || null
                : null;
            const effectivePreference = availablePreference || preferredSource;
            const eligiblePlayback = KomiPlayerCore.selectPlaybackSource(sources, {adFreeOnly});
            const playbackGroups = KomiPlayerCore.playbackGroups(sources, eligiblePlayback.availableNames);
            const episodeVoices = KomiPlayerCore.playbackVoiceChoices(playbackGroups);
            const trackCounts = {audio:0, subtitles:0};
            for (const episode of currentSeasonEpisodes) {
                const episodeSources = episode === currentEp ? sources : KomiPlayerCore.watchEpisodeSources(episode.sources, {
                    animeId:anime.id, season:activeSeason, number:KomiPlayerCore.episodeNumber(episode)
                });
                const available = Object.entries(episodeSources).filter(([name,url]) => !adFreeOnly || KomiPlayerCore.verifiedAdFree(name,url));
                const modes = new Set(available.map(([name]) => KomiPlayerCore.playbackTrack(name).subtitles ? 'subtitles' : 'audio'));
                for (const mode of modes) trackCounts[mode]++;
            }
            const preferredPlayer = playbackGroups.find(group => group.key === preferredPlayerKey);
            // A gated offer may remember the selected player, but strict mode
            // still prevents its URL from reaching the player until consent.
            const preferredExternal = eligiblePlayback.strictBlocked && preferredPlayerKey
                ? KomiPlayerCore.playbackGroups(sources, Object.keys(sources)).find(group => group.key === preferredPlayerKey) : null;
            const requestedPlayer = preferredPlayer || preferredExternal;
            const groupSource = KomiPlayerCore.playbackGroupSource(requestedPlayer, intendedVoice, audioLanguage);
            const sameVoiceOnPlayer = intendedVoice && requestedPlayer?.voices.find(voice =>
                KomiPlayerCore.playbackVoiceIdentity(voice.name) === KomiPlayerCore.playbackVoiceIdentity(intendedVoice));
            const matchingVoice = window.KomiSourcePrefs?.match?.(intendedVoice, eligiblePlayback.availableNames) ||
                window.KomiSourcePrefs?.match?.(intendedVoice, Object.keys(sources));
            const matchedSourceRequest = watchOptions?.playerKey
                ? groupSource || matchingVoice || sourceRequest
                : sameVoiceOnPlayer?.name || matchingVoice || groupSource || sourceRequest;
            const sourcePlan = KomiPlayerCore.selectPlaybackSource(sources, {
                // A remembered studio is a preference, not a new explicit click.
                // Keep a usable direct stream ahead of a previously saved iframe.
                requestedSource: matchedSourceRequest,
                preferredSource: effectivePreference,
                preferredAudioLanguage: audioLanguage,
                adFreeOnly,
                partnerPreferred: sources[KOMI_ANIVIBE_LABEL] ? KOMI_ANIVIBE_LABEL : null
            });

            const activeUrl = streamEpisode ? streamEpisode.master_m3u8_url : sourcePlan.url;
            const selectedSource = streamEpisode ? streams.sourceName : sourcePlan.name;
            const activePlayer = playbackGroups.find(group => group.voices.some(voice => voice.name === selectedSource));
            const activeTrack = activePlayer?.voices.find(voice => voice.name === selectedSource);
            const activeTrackLanguage = activeTrack?.language === 'RUS' ? 'RU' : activeTrack?.language === 'UKR' ? 'UA' : '';
            const activeTrackMode = activeTrack?.subtitles ? 'Субтитры' : 'Озвучка';
            const trackName = KomiPlayerCore.playbackVoiceLabel(selectedSource).replace(/^субтитр[ыи](?:\s+|$)/iu,'');
            const activeSourceLabel = streamEpisode ? streams.sourceName : activeTrack
                ? [activePlayer.label, [activeTrackMode,trackName].filter(Boolean).join(' '), activeTrackLanguage].filter(Boolean).join(' · ')
                : '';
            const sourceIntent = streamEpisode ? '' : intendedVoice || (audioLanguage ? '' : selectedSource);
            komiWatchSourceIntent = sourceIntent || preferredPlayerKey ? {animeId:String(id), name:sourceIntent, playerKey:preferredPlayerKey} : null;
            const partySourceAvailable = !Object.hasOwn(mikaiTracks,selectedSource) || Object.hasOwn(currentEp.origins,selectedSource);
            const sourceOrigin = currentEp.origins[selectedSource] || {index:currentEp.originalIdx, name:selectedSource};
            const alternateSource = KomiPlayerCore.fallbackPlaybackSource(sources, selectedSource, {adFreeOnly, preferredAudioLanguage:audioLanguage}).name;
            // The consent gate must remember an explicit voice/subtitle choice,
            // but it may not open that stream until consent for this episode.
            const unverifiedFallback = adFreeOnly && !alternateSource
                ? (sourcePlan.strictBlocked
                    ? KomiPlayerCore.selectPlaybackSource(sources, {
                        requestedSource: matchedSourceRequest, preferredSource: effectivePreference, preferredAudioLanguage: audioLanguage
                    }).name
                    : KomiPlayerCore.fallbackPlaybackSource(sources, selectedSource, {preferredAudioLanguage:audioLanguage}).name)
                : '';
            const isExternalPlayer = !streamEpisode && komiPlayerKind(activeUrl) === 'embed';
            if (streamRows.length && !episodeStream) void streams?.request(_supabase, anime, displayNumber);
            const sourceOffer = sourcePlan.strictBlocked ? KomiPlayerCore.selectPlaybackSource(sources, {
                requestedSource:matchedSourceRequest, preferredSource:effectivePreference, preferredAudioLanguage:audioLanguage
            }) : null;
            const reserveSource = sourcePlan.url ? sourcePlan : sourceOffer;
            const reserveLabel = reserveSource?.url ? KomiPlayerCore.playbackGroups(
                {[reserveSource.name]:reserveSource.url}, [reserveSource.name])[0]?.label || 'Резервный плеер' : '';
            const mayOfferPartner = !streamEpisode && sourcePlan.strictBlocked && needsPartnerFallback && await komiAniVibeEnabled();
            if (requestToken !== komiDetailOpenToken) return;
            const offeredName = sourceOffer?.name || (mayOfferPartner ? KOMI_ANIVIBE_LABEL : '');
            const offerIsExternal = mayOfferPartner || komiPlayerKind(sourceOffer?.url) === 'embed';
            window.komiActiveAnimeId=String(anime.id);
            window.komiActiveSeason=Number(activeSeason);
            window.komiActiveEpisode=activeIndex;
            const previousProgress = getKomiProgress(anime.id);
            const resuming = previousProgress?.season === activeSeason && currentEp.slots.includes(previousProgress.index);
            const progressIndex = resuming ? previousProgress.index : currentEp.slots[0];
            // Selecting a blocked ad-supported source is not a watch event.
            if (activeUrl) saveKomiEpisode(String(anime.id),activeSeason,progressIndex,resuming ? previousProgress.time : 0,resuming ? previousProgress.duration : 0);
            const playerHtml = streamEpisode ? '<div id="komiNativeStream"></div>' : activeUrl ? komiPlayerHtml(activeUrl, !partySourceAvailable) :
                '<div class="komi-adfree-empty komi-cinema-source-gate" role="region" aria-labelledby="komiSourceGateTitle">' +
                (offeredName ? '<strong id="komiSourceGateTitle">' + (offerIsExternal ? 'Есть внешний плеер' : 'Есть другой источник') + '</strong>' +
                    '<p id="komiExternalSourceWarning">Возможна реклама</p><button id="komiAllowUnverifiedSource" type="button" aria-describedby="komiExternalSourceWarning">' +
                    (offerIsExternal ? 'Открыть внешний плеер' : 'Открыть источник') + '</button>' :
                    '<strong id="komiSourceGateTitle">Не удалось загрузить серию</strong><p>Можно выбрать другую серию.</p>' + (!adFreeOnly ? '<button type="button" id="komiRetryUnavailableSource" class="btn-secondary">Повторить</button>' : '')) + '</div>';
            const hasPrevious = activeIndex > 0;
            const hasNext = activeIndex + 1 < currentSeasonEpisodes.length;
            const nextNumber = hasNext ? KomiPlayerCore.episodeNumber(currentSeasonEpisodes[activeIndex + 1]) : null;
            const nextLabel = hasNext && !streamEpisode ? (() => {
                const episode = currentSeasonEpisodes[activeIndex+1];
                const nextSources = KomiPlayerCore.watchEpisodeSources(episode.sources, {
                    animeId:anime.id, season:activeSeason, number:KomiPlayerCore.episodeNumber(episode)
                });
                const nextStrict = Object.entries(nextSources).some(([name, url]) => KomiPlayerCore.verifiedAdFree(name, url));
                const change = KomiPlayerCore.nextEpisodeTranslation(nextSources, selectedSource, nextStrict);
                // An exact episode-only Mikai track is not proof about the
                // next episode; do not announce it missing without a lookup.
                if (!change || !partySourceAvailable) return '';
                return change.onlySubtitles ? 'Следующая серия доступна только с субтитрами.' :
                    'В следующей серии нет перевода «' + change.from + '». Будет доступен другой вариант.';
            })() : '';
            const episodePresentation = komiWatchEpisodePresentation(anime.id, activeSeason, currentSeasonEpisodes);
            const currentEpisodeLabel = episodePresentation.supplemental[activeIndex]
                ? 'Дополнительный выпуск ' + displayNumber + (episodePresentation.supplementalProviders[activeIndex] ? ' · ' + episodePresentation.supplementalProviders[activeIndex] : '')
                : 'Серия ' + displayNumber + ' из ' + episodePresentation.mainCount;
            if (/^\/anime\/[1-9][0-9]{0,11}$/.test(location.pathname) && location.hash === '#player') {
                const query = new URLSearchParams({season:String(activeSeason),episode:String(displayNumber)});
                if (new URLSearchParams(location.search).get('autoplay') === '1') query.set('autoplay','1');
                history.replaceState(null,'','/anime/' + anime.id + '?' + query.toString() + '#player');
                window.KomiPageMeta?.syncWatch({
                    id:anime.id, title:anime.title, description:cleanAnimeDescriptionText(anime.desc),
                    poster:animeArtwork({poster:anime.poster}), season:activeSeason, episode:displayNumber
                });
            }

            const userHistoryKey = currentUser ? `${currentUser.username}_${anime.id}` : null;
            const savedTime = userHistoryKey ? (userWatchHistory[userHistoryKey] || 0) : 0;
            const userFavCategory = currentUser ? ((userFavorites[currentUser.username] || {})[anime.id] || '') : '';
            const shikiRating = anime.shikiRating || '—';
            const myCurrentStatus = currentUser && userAnimeStatuses[currentUser.username] ? (userAnimeStatuses[currentUser.username][anime.id] || '') : '';
            
            const customFolders = currentUser ? (userCustomFolders[currentUser.username] || {}) : {};
            const screenshots = (anime.screenshots && anime.screenshots.length > 0) ? anime.screenshots : [anime.poster, anime.poster, anime.poster, anime.poster];
            const related = [];
            const commonGenres = new Set(Array.isArray(anime.genres) ? anime.genres : []);
            if (commonGenres.size) for (const title of animeList) {
                if (String(title.id) !== String(anime.id) && title.poster &&
                    Array.isArray(title.genres) && title.genres.some(genre => commonGenres.has(genre)))
                    related.push(title);
                if (related.length === 6) break;
            }

            const watchLocale=globalThis.KomiLocale?.media(anime);
            const alternateText=value=>value?' data-komi-uk="'+escapeFriendHtml(value)+'"':'';
            document.getElementById('watchModalContent').innerHTML = `
                <button class="komi-watch-expand" data-komi-onclick="toggleKomiWatchFullscreen()" title="Полный экран">⛶ <span>На весь экран</span></button>
                <div class="watch-cinema-layout">
                    <div class="crunchy-hero-section">
                        <img src="${animeArtwork({poster:anime.poster})}" class="crunchy-hero-poster" alt="" data-komi-onerror="this.onerror=null;this.src='/anime-artwork.svg'">
                        <div class="crunchy-hero-info">
                            <h2>Об аниме</h2>
                            <p class="komi-watch-description" tabindex="0"${alternateText(watchLocale?.description)}>${cleanAnimeDescription(anime.desc)}</p>
                            <div class="komi-watch-meta">
                                ${shikiRating === '—' ? '' : '<span class="komi-title-rating">★ ' + escapeFriendHtml(shikiRating) + '</span>'}
                                <span style="background:var(--bg-input); padding:2px 6px; border-radius:5px; font-size:10px; border:1px solid var(--border);">${escapeFriendHtml((Array.isArray(anime.genres) ? anime.genres : []).join(', '))}</span>
                                <span style="background:var(--bg-input); padding:2px 6px; border-radius:5px; font-size:10px; border:1px solid var(--border);">${escapeFriendHtml(anime.year || '—')}</span>
                                <button class="btn-secondary" style="padding:3px 8px; font-size:10px;" data-komi-onclick="playSound(); toggleFavorite('${anime.id}', 'Любимые')"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><use href="/assets/navigation-icons.svg#bookmark"/></svg> ${userFavCategory ? 'В избранном' : 'В избранное'}</button>
                                ${partySourceAvailable ? '<button type="button" class="btn-glow-secondary" id="komiWatchDetailsParty" style="padding:3px 8px; font-size:10px;"> Party</button>' : ''}
                            </div>
                        </div>
                    </div>

                    <div class="komi-watch-stage">
                        <div class="komi-watch-main">
                            <div class="player-wrapper">${playerHtml}</div>
                            ${nextLabel || isExternalPlayer ? '<div class="komi-watch-playback-notes">' +
                                (nextLabel ? '<p id="komiNextTranslation" class="komi-watch-next-translation">'+escapeFriendHtml(nextLabel)+'</p>' : '') +
                                (isExternalPlayer ? '<p class="komi-watch-provider-access">Внешний плеер · возможна реклама</p>' : '') +
                                '</div>' : ''}
                            <div class="komi-player-heading">
                                <div>${watchBack}<h1 tabindex="-1"${alternateText(watchLocale?.title)}>${escapeFriendHtml(anime.title)}</h1>
                                    <p>${'Сезон ' + activeSeason + ' · '}${currentEpisodeLabel}<span class="komi-current-duration"></span></p>
                                    ${activeSourceLabel ? '<p id="komiCurrentWatchSource" class="komi-current-watch-source">' + escapeFriendHtml(activeSourceLabel) + '</p>' : ''}
                                    <div id="komiStreamVoices" class="komi-stream-voices" role="group" aria-label="Студии озвучки" hidden></div>
                                </div>
                                <div class="komi-episode-navigation" role="group" aria-label="Навигация по сериям">
                                    <button type="button" class="komi-watch-navbtn" id="komiPrevEpisode" aria-label="Предыдущая серия" ${hasPrevious?'':'disabled'}>Предыдущая</button>
                                    <button type="button" class="komi-watch-navbtn primary" id="komiNextEpisode" aria-label="Следующая серия" ${nextNumber?'aria-description="Серия '+nextNumber+'"':''} ${nextLabel?'aria-describedby="komiNextTranslation"':''} ${hasNext?'':'disabled'}>Следующая серия</button>
                                </div>
                            </div>
                            <div class="komi-watch-controls">
                                <div class="komi-mobile-watch-actions komi-player-support" role="group" aria-label="Управление плеером">
                                    <button type="button" class="komi-mobile-watch-episodes" aria-haspopup="dialog" aria-controls="komiMobileSheet">Серии</button>
                                    ${activePlayer ? '<button type="button" class="komi-mobile-watch-player" aria-haspopup="dialog" aria-controls="komiMobileSheet">Плеер</button><button type="button" class="komi-mobile-watch-source" aria-haspopup="dialog" aria-controls="komiMobileSheet">Перевод</button>' : ''}
                                    ${activeUrl ? '<button type="button" id="komiPlayerHelp" class="komi-player-help" aria-controls="komiPlayerRecovery" aria-expanded="false"><span aria-hidden="true">?</span> Видео не работает?</button>' : ''}
                                </div>
                                ${episodeStream && reserveLabel ? '<label class="komi-watch-source-field">Источники <select id="komiReservePlayer"><option value="hls" '+(streamEpisode?'selected':'')+'>Komi HLS</option><option value="fallback" '+(!streamEpisode?'selected':'')+'>'+escapeFriendHtml(reserveLabel)+'</option></select></label>' : ''}
                                ${activePlayer ? `<div class="komi-watch-source" data-watch-split-sources role="group" aria-label="Плеер и перевод">
                                    <div class="komi-watch-source-field">
                                        <label for="komiWatchPlayerSelect">Плеер</label>
                                        <select id="komiWatchPlayerSelect" ${playbackGroups.length < 2 ? 'disabled' : ''}>
                                            ${playbackGroups.map(group => '<option value="' + escapeFriendHtml(group.key) + '" ' + (group === activePlayer ? 'selected' : '') + '>' + escapeFriendHtml(group.displayLabel) + '</option>').join('')}
                                        </select>
                                    </div>
                                    <div class="komi-watch-source-field">
                                        <label for="komiWatchSourceSelect">Озвучка</label>
                                        <select id="komiWatchSourceSelect" data-audio-count="${trackCounts.audio}" data-subtitles-count="${trackCounts.subtitles}" ${episodeVoices.length < 2 ? 'disabled' : ''}>
                                            ${[[false,'Озвучка'],[true,'Субтитры']].map(([subtitles,label]) => {
                                                const voices=episodeVoices.filter(voice=>voice.subtitles===subtitles);
                                                return voices.length ? '<optgroup label="'+label+'">'+voices.map(voice => '<option value="' +
                                                    escapeFriendHtml(voice.name) + '" ' + (voice.name === selectedSource ? 'selected' : '') +
                                                    '>' + escapeFriendHtml(voice.label) + '</option>').join('')+'</optgroup>' : '';
                                            }).join('')}
                                        </select>
                                    </div>
                                </div>` : ''}
                                ${activeUrl && !adFreeOnly ? `<div class="komi-adfree-option">
                                    <button type="button" id="komiAdFreeOnlyToggle" class="komi-adfree-toggle" aria-pressed="false" title="В строгом режиме включаются только одобренные прямые источники">
                                        Только проверенные источники
                                    </button>
                                    ${KomiPlayerCore.verifiedAdFree(selectedSource, activeUrl) ? '' : '<span class="komi-adfree-caption">' + (isExternalPlayer ? 'Внешний плеер · ' : '') + 'возможна реклама</span>'}
                                </div>` : ''}
                            </div>
                            ${activeUrl ? `
                                <div id="komiPlayerRecovery" class="komi-player-notice" hidden>
                                    <p id="komiPlayerStatus" role="status"></p>
                                    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px">
                                        <button id="komiRetryPlayer" type="button" class="btn-secondary">Повторить</button>
                                        ${streamEpisode && sourcePlan.url ? '<button id="komiOpenCatalogPlayer" type="button" class="btn-secondary">Открыть другой плеер</button>' : ''}
                                        ${activePlayer && (episodeVoices.length > 1 || alternateSource) ? '<button id="komiAlternatePlayer" type="button" class="btn-secondary">Сменить озвучку</button>' : ''}
                                        ${unverifiedFallback ? '<button id="komiFallbackExternal" type="button" class="btn-secondary">' + (komiPlayerKind(sources[unverifiedFallback]) === 'embed' ? 'Открыть внешний плеер' : 'Открыть другой источник') + ' · возможна реклама</button>' : ''}
                                    </div>
                                    <details class="komi-player-report" id="komiPlayerReport">
                                        <summary>Сообщить о проблеме</summary>
                                        <label for="komiPlayerReportText">Дополните сообщение перед отправкой</label>
                                        <textarea id="komiPlayerReportText" rows="5" maxlength="2000"></textarea>
                                        <div class="komi-player-report-actions">
                                            <button id="komiCopyPlayerReport" type="button" class="btn-secondary">Скопировать сообщение</button>
                                            <a class="btn-secondary" href="https://t.me/+X9yUQPEBldo2MzNi" target="_blank" rel="noopener noreferrer">Открыть Telegram</a>
                                        </div>
                                        <p class="komi-player-report-status" role="status"></p>
                                    </details>
                                </div>
                            ` : ''}
                        </div>
                        <aside class="komi-watch-sidebar" aria-label="Список серий">
                            <div class="komi-watch-side-heading">
                                <h3>Серии <span>${episodePresentation.mainCount}</span>${episodePresentation.extraCount ? '<small class="komi-cinema-extra-count" aria-label="Дополнительных выпусков: '+episodePresentation.extraCount+'">+'+episodePresentation.extraCount+'</small>' : ''}</h3>
                                <div class="komi-episode-search">
                                    <input id="komiEpisodeSearch" type="search" inputmode="numeric" aria-label="Найти серию по номеру" class="form-control" placeholder="Найти серию" data-komi-oninput="komiFindEpisode(this.value)">
                                    <button id="komiClearEpisodeSearch" type="button" aria-label="Очистить поиск серии" hidden>×</button>
                                </div>
                            </div>
                            ${seasonNumbers.length > 1 ? '<div class="season-tabs" aria-label="Выбор сезона">' + seasonNumbers.map(n => '<button type="button" class="season-tab-btn ' + (n===activeSeason?'active':'') + '" data-komi-onclick="openWatchModal(\'' + anime.id + '\',' + n + ',0)">Сезон ' + n + '</button>').join('') + '</div>' : ''}
                            <p id="komiEpisodeSearchStatus" role="status"></p>
                            <div class="komi-episode-number-grid" role="group" aria-label="Выбрать серию">
                                ${currentSeasonEpisodes.map((ep,i) => '<button type="button" class="komi-episode-number ' + (i===activeIndex?'active':'') + '" data-episode-number="'+(KomiPlayerCore.episodeNumber(ep)||i+1)+'" aria-label="Серия '+(KomiPlayerCore.episodeNumber(ep)||i+1)+'" aria-current="'+(i===activeIndex?'true':'false')+'" data-komi-onclick="openWatchModal(\''+anime.id+'\','+activeSeason+','+i+')">'+(KomiPlayerCore.episodeNumber(ep)||i+1)+'</button>').join('')}
                            </div>
                        </aside>
                    </div>
                    <div style="display:flex; gap:5px; align-items:center; flex-wrap:wrap; background:var(--bg-input); padding:6px 10px; border-radius:8px;">
                        <span style="font-size:11px; color:var(--text-muted);">Статус:</span>
                        ${['Просмотрено', 'В планах', 'Смотрю', 'Отложено', 'Брошено'].map(st => `
                            <button class="season-tab-btn ${myCurrentStatus === st ? 'active' : ''}" data-watch-status="${st}" aria-pressed="${myCurrentStatus === st}" data-komi-onclick="playSound(); setAnimeStatus('${anime.id}', '${st}')">${st}</button>
                        `).join('')}
                    </div>

                    ${Object.keys(customFolders).length > 0 ? `
                        <div style="display:flex; gap:5px; align-items:center; flex-wrap:wrap; background:var(--bg-input); padding:6px 10px; border-radius:8px;">
                            <span style="font-size:11px; color:var(--text-muted);">Папки:</span>
                            ${Object.keys(customFolders).map(fname => {
                                const inFolder = (customFolders[fname] || []).includes(anime.id);
                                return `<button type="button" class="season-tab-btn ${inFolder ? 'active' : ''}" data-komi-folder="${escapeFriendHtml(fname)}"> ${escapeFriendHtml(fname)} ${inFolder ? '✓' : ''}</button>`;
                            }).join('')}
                        </div>
                    ` : ''}

                    ${animeDetailsMarkup(anime)}
                    ${related.length ? '<section class="komi-journey-related" aria-label="Похожее"><h2>Похожее</h2><div>' +
                        related.map(title => renderCard(title,{variant:'watch-related'})).join('') + '</div></section>' : ''}
                </div>
            `;
            const entryHeading = document.getElementById('komiWatchEntryTitle');
            streams?.showVoices(document.getElementById('komiStreamVoices'), streamRows);
            document.getElementById('komiReservePlayer')?.addEventListener('change', event => {
                const source = event.target.value === 'hls' ? streams.sourceName : reserveSource.name;
                void openWatchModal(String(anime.id), activeSeason, activeIndex, source);
            });
            if (entryHeading) {
                const playerHeading = document.querySelector('#watchModalContent .komi-player-heading h1');
                const entryBlock = entryHeading.closest('.komi-watch-entry-heading');
                if (entryBlock && playerHeading?.textContent === entryHeading.textContent) {
                    // Adopt the visible heading group instead of rebuilding
                    // its title and back link from the loading screen.
                    entryBlock.querySelector('.komi-watch-entry-meta')?.remove();
                    for (const detail of [...playerHeading.parentElement.children]) {
                        if (detail !== playerHeading && !detail.matches('.komi-watch-title-back')) entryBlock.append(detail);
                    }
                    entryHeading.removeAttribute('id');
                    entryBlock.classList.remove('komi-watch-entry-heading');
                    playerHeading.parentElement.replaceWith(entryBlock);
                }
            }
            presentWatch();
            document.getElementById('komiWatchPlayerSelect')?.addEventListener('change', event => {
                const group = playbackGroups.find(item => item.key === event.target.value);
                if (!group || group === activePlayer) return;
                const voice = sourceIntent || (audioLanguage ? '' : selectedSource);
                const choice = KomiPlayerCore.playbackGroupSource(group, voice, audioLanguage);
                if (choice) return openWatchModal(anime.id, activeSeason, activeIndex, choice, null,
                    {playerKey:group.key, voiceIntent:voice});
            });
            document.getElementById('komiWatchSourceSelect')?.addEventListener('change', event => {
                const selected = event.target.value;
                const voice = episodeVoices.find(voice => voice.name === selected);
                if (selected !== selectedSource && voice)
                    return changePlayerSource(anime.id, activeSeason, activeIndex, selected, {playerKey:voice.playerKey});
            });
            document.getElementById('komiClearEpisodeSearch').addEventListener('click', () => {
                const search = document.getElementById('komiEpisodeSearch');
                search.value = '';
                komiFindEpisode('');
                search.focus();
            });
            document.getElementById('komiAdFreeOnlyToggle')?.addEventListener('click', () => {
                if (adFreeOnly) return;
                setKomiAdFreeOnly(anime.id, activeSeason, activeIndex, true);
                openWatchModal(anime.id, activeSeason, activeIndex);
            });
            const switchEpisode=(index,playNative=false)=>{
                if(index<0||index>=currentSeasonEpisodes.length)return;
                const token=komiDetailOpenToken;
                void openWatchModal(String(anime.id),activeSeason,index,null,null,{playNative}).catch(()=>{
                    if(komiDetailOpenToken!==token&&komiDetailOpenToken!==token+1)return;
                    const body=document.getElementById('watchModalContent'),status=document.createElement('p');
                    status.setAttribute('role','alert');status.textContent='Не удалось переключить серию. Попробуйте снова или обновите страницу.';
                    body?.prepend(status);
                });
            };
            document.getElementById('komiPrevEpisode')?.addEventListener('click',()=>switchEpisode(activeIndex-1));
            document.getElementById('komiNextEpisode')?.addEventListener('click',()=>switchEpisode(activeIndex+1));
            const acceptExternalSource = (sourceName) => {
                const token = komiDetailOpenToken;
                const gateButton = document.getElementById('komiAllowUnverifiedSource');
                if (gateButton) { gateButton.disabled = true; gateButton.textContent = 'Подбираем источник…'; }
                void openWatchModal(anime.id, activeSeason, activeIndex,
                    sourceName || KOMI_ANIVIBE_LABEL, null, {
                        allowExternalEpisode:displayNumber,playNative:['video','hls'].includes(komiPlayerKind(sources[sourceName])),
                        playerKey:preferredPlayerKey,voiceIntent:sourceIntent
                    })
                    .catch(error => {
                        const modal = document.getElementById('watchModal');
                        if (!modal?.classList.contains('active') || (komiDetailOpenToken !== token && komiDetailOpenToken !== token+1)) return;
                        console.warn('Не удалось открыть источник:', error?.message || 'unknown');
                        const body = document.getElementById('watchModalContent');
                        body.innerHTML = '<div class="komi-cinema-pending">' + watchBack + '<div class="komi-player-notice" role="alert"><p>Не удалось открыть источник. Попробуйте ещё раз.</p><button type="button" id="komiExternalRetry" class="btn-secondary">Повторить</button><small>Источник может показать рекламу.</small></div></div>';
                        body.querySelector('#komiExternalRetry')?.addEventListener('click',()=>acceptExternalSource(sourceName),{once:true});
                    });
            };
            document.getElementById('komiAllowUnverifiedSource')?.addEventListener('click', () => acceptExternalSource(offeredName || unverifiedFallback), {once:true});
            document.getElementById('komiRetryUnavailableSource')?.addEventListener('click', () =>
                acceptExternalSource(unverifiedFallback || sourceRequest), {once:true});
            document.getElementById('komiRetryPlayer')?.addEventListener('click', () =>
                openWatchModal(anime.id, activeSeason, activeIndex, selectedSource));
            document.getElementById('komiOpenCatalogPlayer')?.addEventListener('click', () =>
                openWatchModal(anime.id, activeSeason, activeIndex, sourcePlan.name, null, {skipStream:true}));
            document.getElementById('komiAlternatePlayer')?.addEventListener('click', event => {
                const select = document.getElementById('komiWatchSourceSelect');
                if (!select || activePlayer?.voices.length < 2) {
                    if (alternateSource) changePlayerSource(anime.id, activeSeason, activeIndex, alternateSource);
                    return;
                }
                if (window.matchMedia('(max-width:767px)').matches && window.KomiMobileSheets)
                    return window.KomiMobileSheets.openSource(event.currentTarget);
                const recovery = document.getElementById('komiPlayerRecovery');
                if (recovery) recovery.hidden = true;
                document.getElementById('komiPlayerHelp')?.setAttribute('aria-expanded','false');
                const picker = document.querySelector('#watchModalContent .komi-filtered-track') || select;
                if (picker.disabled) {
                    document.querySelector('#watchModalContent .komi-track-tab[aria-pressed="true"]')?.focus();
                    return;
                }
                picker.focus();
                try { picker.showPicker?.(); } catch {}
            });
            document.getElementById('komiFallbackExternal')?.addEventListener('click', () => acceptExternalSource(unverifiedFallback), {once:true});
            const reportInput = document.getElementById('komiPlayerReportText');
            if (reportInput) {
                const episodePath = '/anime/' + encodeURIComponent(anime.id) + '?season=' + activeSeason + '&episode=' + displayNumber + '#player';
                reportInput.value = [
                    'Аниме — ' + (anime.title || anime.originalTitle || 'Без названия'),
                    'Сезон ' + activeSeason + ', серия ' + displayNumber,
                    'Источник — ' + selectedSource,
                    'https://komianime.online' + episodePath,
                    '', 'Что случилось?'
                ].join('\n');
                const reportStatus = document.querySelector('#komiPlayerReport [role="status"]');
                reportInput.addEventListener('input', () => { reportStatus.textContent = ''; });
                document.getElementById('komiCopyPlayerReport').addEventListener('click', async () => {
                    try {
                        await navigator.clipboard.writeText(reportInput.value);
                        reportStatus.textContent = 'Сообщение скопировано. Вставьте его в Telegram.';
                    } catch {
                        reportInput.focus();
                        reportInput.select();
                        reportStatus.textContent = 'Скопируйте выделенный текст вручную.';
                    }
                });
            }
            document.getElementById('komiPlayerHelp')?.addEventListener('click', () => {
                const recovery = document.getElementById('komiPlayerRecovery');
                const help = document.getElementById('komiPlayerHelp');
                if (!recovery || !help) return;
                if (!recovery.hidden) {
                    recovery.hidden = true;
                    help.setAttribute('aria-expanded', 'false');
                    return;
                }
                revealKomiPlayerRecovery(isExternalPlayer
                    ? 'Если видео не запускается, повторите загрузку или смените плеер либо озвучку. Во внешнем плеере возможна реклама.'
                    : 'Повторите загрузку видео или выберите другой доступный источник.');
                document.querySelector('#watchModalContent .komi-deck-more')?.removeAttribute('open');
                document.getElementById('komiRetryPlayer')?.focus({preventScroll:true});
                document.getElementById('komiPlayerRecovery')?.scrollIntoView({block:'nearest'});
            });
            const externalFrame = document.querySelector('#watchModalContent .player-wrapper iframe');
            if (externalFrame) {
                const reportFrameError = () => {
                    if (externalFrame.isConnected) revealKomiPlayerRecovery('Не удалось загрузить серию', true);
                };
                const frameTimer = setTimeout(reportFrameError,12000);
                externalFrame.addEventListener('load', () => {
                    clearTimeout(frameTimer);
                    if (externalFrame.isConnected && !currentUser)
                        saveKomiEpisode(String(anime.id),activeSeason,progressIndex,0,0,displayNumber);
                }, {once:true});
                externalFrame.addEventListener('error', () => { clearTimeout(frameTimer); reportFrameError(); }, {once:true});
            }
            document.getElementById('komiWatchDetailsParty')?.addEventListener('click', () => {
                playSound();
                createWatchPartyFromAnime(anime.id, '', false, sourceOrigin.index, sourceOrigin.name,
                    streamEpisode ? document.getElementById('animeVideoPlayer')?.currentTime : 0);
            });
            if (streamEpisode) {
                const surface = document.getElementById('komiNativeStream');
                const playback = streams.mount(streamModule, surface, {
                    episode:streamEpisode, videoId:'animeVideoPlayer', title:anime.title,
                    episodeTitle:currentEp.title && !/^(?:Эпизод|Серия|Episode)\s+\d+$/iu.test(currentEp.title.trim()) ? currentEp.title : '',
                    preferredLanguage:audioLanguage,
                    autoPlay:watchOptions?.playNative === true,
                    onVideo(video) {
                        video.dataset.komiStream = 'true';
                        video.addEventListener('playing', () => void streams.markOpened(_supabase,streamEpisode), {once:true});
                        bindKomiWatchTracking(video, String(anime.id), activeSeason, progressIndex, currentEp.slots[0], displayNumber);
                    },
                    onNext:hasNext ? ({autoplay}) => switchEpisode(activeIndex + 1,autoplay) : undefined,
                    onError:() => queueMicrotask(() => {
                        if (requestToken === komiDetailOpenToken)
                            void openWatchModal(anime.id,activeSeason,activeIndex,null,null,{skipStream:true});
                    })
                });
                if (!await playback.ready || requestToken !== komiDetailOpenToken) return;
            } else bindKomiPlayer(String(anime.id), activeSeason, activeIndex, activeUrl, progressIndex, watchOptions?.playNative === true, currentEp.slots[0],displayNumber);
            const watchedOwner = currentUser?.authUserId || null;
            const watchedLocalOwner = watchedOwner || currentUser?.username || '';
            const watchContext = window.KomiPlayerUX?.mount({
                animeId:String(anime.id),
                customControls:!!streamEpisode,
                filmType:anime.type,
                userId:watchedLocalOwner,
                authId:watchedOwner,
                client:watchedOwner ? _supabase : null,
                ownerIsCurrent:() => (currentUser?.authUserId || currentUser?.username || '') === watchedLocalOwner,
                season:activeSeason,
                index:activeIndex,
                hasNext,
                displayNumber,
                savedEpisodeProgress: resuming ? {time:previousProgress.time,duration:previousProgress.duration} : null,
                episodeSummary: episodePresentation.summary,
                // Use the same Shikimori-to-MAL cross-reference as AniList artwork.
                episodeArtworkId: Number(anime.shikimoriId || 0),
                watchStill: Array.isArray(anime.screenshots) ? anime.screenshots[0] : '',
                watchTitleStills: Array.isArray(anime.screenshots) ? anime.screenshots : [],
                watchBanner: anime.banner || '',
                originalIndex: sourceOrigin.index,
                originalSource: sourceOrigin.name,
                partySourceAvailable,
                episodeSlots: currentSeasonEpisodes.map(episode => episode.slots),
                episodeMeta:currentSeasonEpisodes.map((ep,index)=>({
                    number: KomiPlayerCore.episodeNumber(ep),
                    supplementalLabel: episodePresentation.supplemental[index] ? 'Дополнительный выпуск' + (episodePresentation.supplementalProviders[index] ? ' · ' + episodePresentation.supplementalProviders[index] : '') : '',
                    preview:ep?.preview || ep?.thumbnail || ep?.screenshot || '',
                    duration:ep?.duration ?? ep?.durationSeconds ?? null,
                    // Trusted catalog metadata only; player validates each time range against media duration.
                    introStart:(index === activeIndex ? streamEpisode?.op_start : null) ?? ep?.introStart ?? ep?.opStart ?? ep?.opening?.start ?? null,
                    introEnd:(index === activeIndex ? streamEpisode?.op_end : null) ?? ep?.introEnd ?? ep?.opEnd ?? ep?.opening?.end ?? null,
                    outroStart:ep?.outroStart ?? ep?.edStart ?? ep?.ending?.start ?? null,
                    outroEnd:ep?.outroEnd ?? ep?.edEnd ?? ep?.ending?.end ?? null
                }))
            });
            if (sourceRequest && selectedSource && selectedSource !== matchedSourceRequest && watchContext?.note) {
                watchContext.note.textContent = 'Источник «' + sourceRequest + '» для этой серии недоступен. Выбран «' + selectedSource + '».';
            } else if (preferredPlayer && intendedVoice && watchContext?.note &&
                KomiPlayerCore.playbackVoiceIdentity(selectedSource) !== KomiPlayerCore.playbackVoiceIdentity(intendedVoice)) {
                watchContext.note.textContent = 'На этом плеере нет дорожки «' + KomiPlayerCore.playbackVoiceLabel(intendedVoice) +
                    '». Выбрана «' + KomiPlayerCore.playbackVoiceLabel(selectedSource) + '».';
            }
            for (const button of document.querySelectorAll('#watchModalContent [data-komi-folder]'))
                button.onclick = () => addToCustomFolder(anime.id, button.dataset.komiFolder);
            renderAnimeExtras(anime, seasonNumbers);
            window.KomiComments?.mount(anime.id, {season:activeSeason, episodeNumber:displayNumber});
            window.KomiMobileSheets?.ensureWatchDock?.();
            const watchEntryFocus = returnWatchFocus || (!continuingWatch ? '.komi-player-heading h1' : '');
            if (watchEntryFocus && document.activeElement === document.body) {
                const focusWatchEntry = () => {
                    if (requestToken !== komiDetailOpenToken || document.activeElement !== document.body) return;
                    const control = document.querySelector('#watchModalContent ' + watchEntryFocus);
                    if (control?.getClientRects().length && !control.disabled && !control.closest('[hidden]'))
                        control.focus({preventScroll:true});
                };
                // The player and source start immediately. Wait for one normal
                // layout before inspecting focusability on a cold direct entry;
                // episode changes still restore the previous control immediately.
                if (directColdEntry && typeof window.requestAnimationFrame === 'function')
                    window.requestAnimationFrame(() => window.requestAnimationFrame(focusWatchEntry));
                else focusWatchEntry();
            }
            void komiMountFollowButton(anime);
        }

        document.getElementById('watchModal')?.addEventListener('click', event => {
            if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey ||
                !event.target.closest('.komi-watch-title-back')) return;
            event.preventDefault();
            komiExitWatch();
        });

        // Follows are stored per verified account in Supabase. Notifications are emitted
        // only by the server when an episode is actually added to the catalog.
        async function komiMountFollowButton(anime) {
            const content = document.getElementById('watchModalContent');
            const animeId = Number(anime?.shikimoriId || anime?.id);
            if (!content || !Number.isSafeInteger(animeId) || animeId <= 0) return;
            const host = document.createElement('div');
            host.className = 'komi-episode-follow-control';
            const button = document.createElement('button');
            button.type = 'button'; button.className = 'btn-secondary';
            host.append(button);
            const sidebarHeading = content.querySelector('.komi-watch-stage .komi-watch-sidebar .komi-watch-side-heading');
            if (sidebarHeading) sidebarHeading.append(host);
            else {
                host.style.cssText = 'padding:8px 0;display:flex;gap:8px;align-items:center';
                const heading = content.querySelector('h2,h3');
                if (heading) heading.insertAdjacentElement('afterend',host);
                else content.prepend(host);
            }
            // The button's text is also its accessible name, including loading and error states.
            const owner = currentUser?.authUserId;
            if (!owner || !_supabase) {
                button.textContent = '🔔 Войти для уведомлений о сериях';
                button.addEventListener('click',()=>openAuthModal('login'));
                return;
            }
            let following = false, busy = true;
            function valid() {
                return host.isConnected && currentUser?.authUserId === owner &&
                    document.getElementById('watchModalContent')?.contains(host);
            }
            function paint() {
                button.disabled = busy;
                button.textContent = busy ? 'Проверяем подписку…' :
                    following ? '🔔 Уведомления включены · выключить' :
                    '🔕 Уведомлять о новых сериях';
                button.setAttribute('aria-pressed',String(following));
            }
            paint();
            try {
                const {data,error} = await _supabase.from('komi_episode_follows')
                    .select('anime_id').eq('user_id',owner).eq('anime_id',animeId).maybeSingle();
                if (!valid()) return;
                if (error) throw error;
                following = !!data; busy = false; paint();
            } catch (error) {
                if (!valid()) return;
                busy = false; button.disabled = true;
                button.textContent = 'Не удалось загрузить подписку';
                console.warn('Komi episode follow:',error?.message || String(error));
                return;
            }
            button.addEventListener('click',async()=>{
                if (!valid() || busy) return;
                busy = true; paint();
                const desired = !following;
                try {
                    const request = desired
                        ? _supabase.from('komi_episode_follows').insert({user_id:owner,anime_id:animeId})
                        : _supabase.from('komi_episode_follows').delete()
                            .eq('user_id',owner).eq('anime_id',animeId);
                    const {error} = await request;
                    if (error) throw error;
                    if (!valid()) return;
                    following = desired;
                } catch (error) {
                    if (valid()) komiStatusFeedback('Подписка не сохранена. Попробуйте ещё раз.');
                    console.warn('Komi episode follow:',error?.message || String(error));
                } finally {if (valid()) {busy=false;paint();}}
            });
        }

        function saveProgress(animeId, video, force = false) {
            if (!video.komiRestored || !video.isConnected ||
                video.komiMediaFailed || video.error ||
                video.dataset.owner !== (currentUser?.authUserId || currentUser?.username || '')) return;
            const now = Date.now();
            if (!force && now - (video.komiLastSave || 0) < 10000) return;
            const saved = getKomiProgress(animeId);
            const duration = video.duration, time = video.currentTime;
            if (!Number.isFinite(duration) || duration <= 0 || !Number.isFinite(time)) return;
            const sameEpisode = saved?.season === Number(video.dataset.season) && saved.index === Number(video.dataset.episode);
            // A broken/short replacement must not erase the resume point saved by the previous source.
            if (sameEpisode && saved.time > 0 &&
                ((!time && !video.played?.length) || (saved.time >= duration && duration < saved.duration * 0.5))) return;
            video.komiLastSave = now;
            saveKomiEpisode(animeId,Number(video.dataset.season),Number(video.dataset.episode),video.currentTime,video.duration,Number(video.dataset.episodeNumber));
        }


        async function refreshKomiCatalogUpdates() {
            if (!_supabase || document.hidden || navigator.onLine === false || !catalogInitialLoadComplete || komiCatalogLoadPending || catalogRefreshInProgress) return;
            catalogRefreshInProgress = true;
            const until = new Date().toISOString();
            try {
                const rows = [];
                const pageSize = 100;
                let lastUpdatedId = 0;
                while (true) {
                    const controller = new AbortController();
                    let timer;
                    let result;
                    try {
                        const request = _supabase.from('komi_catalog_cards')
                            .select('shikimori_id,data,updated_at')
                            .gte('updated_at', catalogRefreshSince)
                            .lt('updated_at', until)
                            .gt('shikimori_id', lastUpdatedId)
                            .order('shikimori_id', { ascending: true })
                            .limit(pageSize).abortSignal(controller.signal);
                        result = await Promise.race([
                            request,
                            new Promise((_, reject) => {
                                timer = setTimeout(() => {
                                    reject(new Error('Превышено время обновления каталога'));
                                    controller.abort();
                                }, 12000);
                            })
                        ]);
                    } finally { clearTimeout(timer); }
                    const { data, error } = result;
                    if (error) throw error;
                    if (!data?.length) break;
                    rows.push(...data);
                    const nextId = Number(data[data.length - 1].shikimori_id);
                    if (!Number.isSafeInteger(nextId) || nextId <= lastUpdatedId)
                        throw new Error('Некорректная пагинация обновлений');
                    lastUpdatedId = nextId;
                    if (data.length < pageSize) break;
                }
                // Most polls have no changes. Do not rebuild an index of the
                // entire catalog just to confirm an empty incremental response.
                if (!rows.length) {
                    catalogRefreshSince = until;
                    return;
                }
                let changed = false;
                const indexById = new Map(animeList.map((item, index) => [String(item.id), index]));
                for (const row of rows || []) {
                    const data = row.data;
                    if (!data || typeof data !== 'object') continue;
                    const id = String(row.shikimori_id);
                    const normalized = {
                        ...data, id, shikimoriId: Number(row.shikimori_id),
                        title: data.title || data.originalTitle || 'Без названия',
                        genres: Array.isArray(data.genres) ? data.genres : [],
                        episodeCount: Math.max(0, Number(data.episodeCount) || 0),
                        komiCardUpdatedAt: row.updated_at,
                        episodes: []
                    };
                    const index = indexById.get(id);
                    if (index === undefined) {
                        indexById.set(id, animeList.length);
                        animeList.push(normalized);
                        changed = true;
                    } else {
                        const previous = animeList[index];
                        if (previous.komiDetailsLoaded && previous.komiDetailsLoadedAt === normalized.komiCardUpdatedAt) {
                            normalized.episodes = previous.episodes;
                            normalized.desc = previous.desc;
                            normalized.screenshots = previous.screenshots;
                            normalized.komiDetailsLoaded = true;
                            normalized.komiDetailsLoadedAt = previous.komiDetailsLoadedAt;
                        }
                        if (JSON.stringify(previous) === JSON.stringify(normalized)) continue;
                        animeList[index] = normalized;
                        changed = true;
                    }
                }
                if (changed) {
                    ++komiCatalogRevision;
                    void window.KomiPublicCatalogCache?.write(animeList);
                }
                if (changed && (currentView === 'home' || currentView === 'catalog') &&
                    !document.getElementById('watchModal')?.classList.contains('active')) render();
            } catch (error) {
                console.warn('Обновление каталога:', error.message);
                return;
            } finally {
                catalogRefreshInProgress = false;
            }
            catalogRefreshSince = until;
        }
        setInterval(refreshKomiCatalogUpdates, 120000);
        document.addEventListener('visibilitychange', () => {
            if (!document.hidden && Date.now() - Date.parse(catalogRefreshSince) >= 120000)
                void refreshKomiCatalogUpdates();
        });

        function applyKomiHashRoute() {
            const view = komiRouteView();
            const watchPath = /^\/anime\/([1-9][0-9]{0,11})$/.exec(location.pathname);
            if (watchPath && location.hash === '#player') {
                const query = new URLSearchParams(location.search);
                const season = komiPositiveRouteNumber(query.get('season'));
                const episode = komiPositiveRouteNumber(query.get('episode'));
                if (animeList.some(item => String(item.id) === watchPath[1])) void openWatchModal(watchPath[1], episode ? season : null, 0, null, episode);
                return;
            }
            if (document.getElementById('watchModal')?.classList.contains('active')) closeWatchModal(true);
            document.documentElement.dataset.komiShopRoute = String(view === 'shop');
            if (view === 'shop') {
                if (currentView !== 'shop') {
                    currentView='shop'; render();
                    if (typeof openAniCoinShop === 'function') void openAniCoinShop(true);
                }
            } else if (view === 'catalog') {
                komiReadCatalogUrl();
                komiCatalogRestorePending = true;
                const saved = komiCatalogSavedPosition();
                if (saved && Number.isFinite(saved.visibleCount)) catalogVisibleCount = Math.max(komiCatalogPageSize(), Math.min(window.matchMedia?.('(max-width: 767px)').matches ? 240 : 2400, Math.ceil(saved.visibleCount / komiCatalogPageSize()) * komiCatalogPageSize()));
                currentView='catalog'; render();
            } else if (view === 'schedule') {
                if (currentView !== 'schedule') { currentView='schedule'; render(); }
            } else if (view === 'collection') {
                currentView='collection'; render();
            } else if (view === 'mine') {
                currentView='mine'; render();
            } else if (view === 'partners') {
                if (currentView !== 'partners') { currentView='partners'; render(); }
            } else if (view === 'profile') {
                const sharedName = new URLSearchParams(location.search).get('profile');
                if (/^[A-Za-z0-9_.-]{1,80}$/.test(sharedName || '')) {
                    if (currentView !== 'profile' || profileTargetUser !== sharedName) {
                        profileTargetUser = sharedName;
                        currentView = 'profile';
                        render();
                    }
                } else {
                    const ownName = currentUser?.username || null;
                    if (currentView !== 'profile' || profileTargetUser !== ownName) {
                        profileTargetUser = ownName;
                        currentView = 'profile';
                        render();
                    }
                }
            } else if (view === 'home' && ['shop','catalog','mine','profile','partners','collection','schedule'].includes(currentView)) {
                komiStartupHomeCommitted = true;
                currentView='home';
                render();
            }
        }
        let komiLastHistoryRoute = '';
        function komiHistoryChanged() {
            const route = location.pathname + location.search + location.hash;
            if (komiLastHistoryRoute === route) return;
            komiLastHistoryRoute = route;
            queueMicrotask(() => { komiLastHistoryRoute = ''; });
            applyKomiHashRoute();
        }
        window.addEventListener('hashchange', komiHistoryChanged);
        window.addEventListener('popstate', komiHistoryChanged);

        // Return visits paint the last complete PUBLIC home selection immediately.
        // Never read user progress/avatars from this cache; Supabase auth restores those.
        if (currentView === 'home' && !new URLSearchParams(location.search).has('anime') &&
            !document.querySelector('meta[name="komi-watch-entry-id"]')?.content) {
            const cached = window.KomiHomeSnapshot?.read();
            komiHomeHasSavedPreview = Array.isArray(cached) && cached.length >= 5;
            const preview = komiHomeHasSavedPreview ? cached : window.KomiHomeSeed;
            if (Array.isArray(preview) && preview.length >= 5) {
                komiHomePreviewCatalog = preview;
                animeList = preview;
                // Give today's image the same first-paint gate on both cold and cached visits.
                komiStartupHomeCommitted = !window.KomiHeroDaily;
            }
        }
        const catalogBootRecords = document.getElementById('komiCatalogBootRecords');
        if (catalogBootRecords && currentView === 'catalog' && komiCatalogIsDefaultBrowse()) {
            try {
                const rows = JSON.parse(catalogBootRecords.textContent);
                const first = rows.slice(0,KomiPlayerCore.catalogFirstScreen.limit).map(komiNormalizeCatalogCard).filter(Boolean);
                if (first.length) animeList = komiCatalogFirstCards = first;
            } catch { /* The ordinary catalog scan can recover an unavailable seed. */ }
        }
        komiMaybeOpenSeoAnime();
        render();
        // Public preview is interactive immediately; give the visible hero a
        // short head start before downloading the full catalog. User input,
        // catalog routes and deep links bypass the wait.
        const initialCatalogPromise = new Promise(resolve => {
            let started=false, timer=0, abortCompact=null;
            const events=['pointerdown','keydown','focusin','popstate','hashchange'];
            const image=document.querySelector('.komi-home-discovery .hero-slide.active .komi-hub-hero-art');
            const dailyImage=window.KomiHeroDaily?.firstImage;
            const start=()=>{
                if(started)return;
                started=true;
                komiStartCatalogFromHomeFeed=null;
                clearTimeout(timer);
                abortCompact?.();
                for(const event of events) window.removeEventListener(event,start,true);
                image?.removeEventListener('load',start);
                image?.removeEventListener('error',start);
                resolve(loadDataFromCloud());
            };
            const canonicalWatchEntry = document.querySelector('meta[name="komi-watch-entry-id"]')?.content;
            if (document.querySelector('meta[name="komi-bounded-home-feed"]')?.content === '1' && currentView==='home' && location.pathname==='/' && !location.search && !canonicalWatchEntry &&
                !currentUser && !Object.keys(komiGuestProgress || {}).length) {
                // Public-home shelf rows are not a complete search index.
                // Catalog, title search, roulette and sign-in still use the full catalogue.
                komiHomeFeedMode=true;
                komiStartCatalogFromHomeFeed=start;
                const controller=new AbortController();
                // Allow useful edge responses to arrive without starting a
                // competing full scan. An explicit intent or failure still
                // falls back immediately; only a hung response gets this limit.
                abortCompact=()=>controller.abort();
                timer=setTimeout(start,3500);
                void loadKomiHomeFeed(controller.signal).then(feed=>{
                    if (started || currentView!=='home' || currentUser) return;
                    clearTimeout(timer);
                    komiHomeFeed=feed;
                    komiHomePreviewCatalog=feed.rows;
                    animeList=feed.rows;
                    komiHomeHasSavedPreview=true;
                    document.documentElement.dataset.komiBoundedHome='ready';
                    render();
                }).catch(start);
                return;
            }
            if (canonicalWatchEntry) {
                for (const event of events) if (event !== 'focusin')
                    window.addEventListener(event,start,{capture:true,once:true,passive:true});
                const hasTitle = () => animeList.some(anime => String(anime.id) === canonicalWatchEntry && anime.komiDetailsLoaded);
                // Large titles use a single targeted read. Only fall back to
                // the whole catalogue if the read supplies no playable details.
                if (!hasTitle()) {
                    timer = setTimeout(() => { if (!hasTitle()) start(); },4000);
                    if (komiSeoTitleLookup) void komiSeoTitleLookup.then(() => {
                        if (hasTitle()) clearTimeout(timer);
                        else start();
                    },start);
                }
                return;
            }
            if (komiSeoTitleLookup && new URLSearchParams(location.search).has('anime')) {
                for (const event of events) window.addEventListener(event,start,{capture:true,once:true,passive:true});
                void komiSeoTitleLookup.then(start,start);
                timer=setTimeout(start,4000);
                return;
            }
            if (currentView==='shop') {
                const onShopCatalogIntent = event => {
                    if (event.target.closest?.('#searchInput,[data-komi-click="random"]')) resume();
                };
                const resume = () => {
                    komiStartCatalogAfterShop = null;
                    document.removeEventListener('focusin',onShopCatalogIntent,true);
                    document.removeEventListener('click',onShopCatalogIntent,true);
                    start();
                };
                komiStartCatalogAfterShop = resume;
                document.addEventListener('focusin',onShopCatalogIntent,true);
                document.addEventListener('click',onShopCatalogIntent,true);
                return;
            }
            if (currentView === 'catalog' && komiCatalogFirstCards && komiCatalogIsDefaultBrowse()) {
                const resume = () => {
                    komiStartCatalogFromSeed = null;
                    for (const event of events) window.removeEventListener(event,resume,true);
                    if (komiHomeCatalogReady) resolve();
                    else start();
                };
                komiStartCatalogFromSeed = resume;
                for (const event of events) window.addEventListener(event,resume,{capture:true,once:true,passive:true});
                return;
            }
            if (currentView==='profile' && !profileTargetUser && !currentUser?.authUserId) {
                const onSearchIntent = event => {
                    if (event.target.closest?.('#searchInput,[data-komi-click="random"]')) resume();
                };
                const resume = () => {
                    komiStartCatalogFromGuestProfile = null;
                    document.removeEventListener('focusin',onSearchIntent,true);
                    document.removeEventListener('click',onSearchIntent,true);
                    start();
                };
                komiStartCatalogFromGuestProfile = resume;
                document.addEventListener('focusin',onSearchIntent,true);
                document.addEventListener('click',onSearchIntent,true);
                return;
            }
            if(currentView!=='home'||!komiHomePreviewCatalog||
                new URLSearchParams(location.search).has('anime')||new URLSearchParams(location.search).has('party')||komiRouteView()!=='home') {
                start();return;
            }
            for(const event of events) window.addEventListener(event,start,{capture:true,once:true,passive:true});
            // The daily image exists before the hero DOM is mounted. Waiting on
            // that same decode prevents a missing DOM image starting the full
            // catalogue scan while the first frame is still downloading.
            if(dailyImage?.promise && !dailyImage.ready) dailyImage.promise.then(start,start);
            else if(!image || image.complete) {start();return;}
            else {
                image.addEventListener('load',start,{once:true});
                image.addEventListener('error',start,{once:true});
            }
            timer=setTimeout(start,1800);
        });
        // Let the public catalog load first on mobile: its first paint should
        // not compete with twelve AniList requests for broadcast dates.
        // Delay non-critical calendar work on all screen sizes.
        {
            void initialCatalogPromise.finally(() => {
                if (document.hidden || !['home','schedule'].includes(currentView)) return;
                const loadWhenVisible = () => {
                    if (!document.hidden && ['home','schedule'].includes(currentView)) void loadKomiEpisodeSchedule();
                };
                if (typeof window.requestIdleCallback === 'function')
                    window.requestIdleCallback(loadWhenVisible, {timeout:10000});
                else setTimeout(loadWhenVisible, 3500);
            });
            document.addEventListener('visibilitychange', () => {
                if (!document.hidden && !komiCalendarLastFetch && !komiCalendarLoading &&
                    (komiHomeCatalogReady || catalogInitialLoadFailed))
                    void loadKomiEpisodeSchedule();
            });
        }
        setInterval(() => { if (!document.hidden) loadKomiEpisodeSchedule(); }, 30 * 60 * 1000);
        queueKomiSessionRestore().finally(() => {
            if (komiRouteView() === 'profile') {
                applyKomiHashRoute();
                const boot = document.getElementById('komiProfileFirstPaintLoading');
                if (boot && !currentUser && !komiSessionResolved) {
                    document.documentElement.dataset.komiProfileEntry = 'guest';
                    render();
                }
            }
            komiRouteWatchPartyLobby(Boolean(currentUser?.authUserId));
            const q=new URLSearchParams(location.search);
            const panelActions = new Map([
                ['notifications','#komiHeaderNotifications'],
                ['settings','#komiQuickAccess [data-komi-click="profile-settings"]'],
                ['random','#komiQuickAccess [data-komi-click="random"]']
            ]);
            const panel = q.get('panel');
            if (location.pathname === '/' && panelActions.has(panel)) {
                q.delete('panel');
                history.replaceState(history.state,'','/'+(q.size?'?'+q.toString():'')+location.hash);
                const launch = () => {
                    if (panel === 'notifications' && !currentUser?.authUserId) return openAuthModal('login');
                    document.querySelector(panelActions.get(panel))?.click();
                };
                if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded',launch,{once:true});
                else launch();
            }
            if(location.pathname==='/'&&q.get('login')==='1'){
                const reason=q.get('reason');
                q.delete('login');
                if(reason==='comment')q.delete('reason');
                history.replaceState(history.state,'','/'+(q.size?'?'+q.toString():'')+location.hash);
                if(!currentUser?.authUserId)openAuthModal('login',reason==='comment'?'Войдите, чтобы оставить комментарий.':'Войди, чтобы проверить статус Premium.');
            }
        });
        // Restore the stored session when returning from browser back/forward cache.
        window.addEventListener('pageshow', event => {
            if (event.persisted) queueKomiSessionRestore();
        });
        window.addEventListener('online', () => { if (_supabase) queueKomiSessionRestore(); });
