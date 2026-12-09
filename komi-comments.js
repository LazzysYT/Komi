/* Public anime comments backed by Supabase RLS. Never trust client-supplied author names. */
(function () {
    'use strict';
    const cache = new Map();
    const requestVersions = new Map();
    const renderedAuthors = new WeakMap();
    const MAX_TEXT = 1000;
    let activeView = null;
    let profileAuthEpoch = 0;
    let standalone = null;
    const commentClient = () => standalone?.client || (typeof _supabase !== 'undefined' ? _supabase : null);
    const signIn = () => {
        if (standalone) location.assign(standalone.loginUrl);
        else if (typeof openAuthModal === 'function') openAuthModal('login');
    };

    // Public episode identity is the season and episode number, never a source
    // array index: switching voice-over must keep the same discussion.
    function commentScope(animeId, episode = {}) {
        const id = Number(animeId);
        if (!Number.isSafeInteger(id) || id <= 0) return null;
        if (!episode || typeof episode !== 'object' || Array.isArray(episode)) return null;
        const hasSeason = episode.season !== undefined && episode.season !== null;
        const hasEpisode = episode.episodeNumber !== undefined && episode.episodeNumber !== null;
        if (hasSeason !== hasEpisode) return null;
        const season = hasSeason ? Number(episode.season) : null;
        const episodeNumber = hasEpisode ? Number(episode.episodeNumber) : null;
        if (hasSeason && (!Number.isSafeInteger(season) || season < 1 || season > 9999 ||
            !Number.isSafeInteger(episodeNumber) || episodeNumber < 1 || episodeNumber > 99999)) return null;
        return { animeId: id, season, episodeNumber,
            key: id + ':' + (hasSeason ? season + ':' + episodeNumber : 'general') };
    }

    function currentSection(scope) {
        const section = document.getElementById('komiAnimeComments');
        return section?.dataset.scopeKey === scope.key ? section : null;
    }

    function applyScope(query, scope) {
        query = query.eq('anime_id', scope.animeId);
        return scope.episodeNumber === null
            ? query.is('season', null).is('episode_number', null)
            : query.eq('season', scope.season).eq('episode_number', scope.episodeNumber);
    }

    function invalidateScope(scope) {
        cache.delete(scope.key);
        // A read that began before a completed write cannot repopulate the
        // cache, including when the viewer has switched to another thread.
        requestVersions.set(scope.key, (requestVersions.get(scope.key) || 0) + 1);
    }

    function element(tag, className, text) {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (text !== undefined && text !== null) node.textContent = String(text);
        return node;
    }

    // Timecodes are DOM nodes, never HTML; only native media elements can seek.
    function appendTimecodes(target, body) {
        const text = String(body || '');
        const pattern = /\b(?:(\d{1,2}):)?([0-5]?\d):([0-5]\d)\b/g;
        let cursor = 0;
        for (const match of text.matchAll(pattern)) {
            const index = match.index;
            if (index > cursor) target.append(document.createTextNode(text.slice(cursor, index)));
            const seconds = match[1] === undefined
                ? Number(match[2]) * 60 + Number(match[3])
                : Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]);
            const button = element('button', 'komi-comment-timecode', match[0]);
            button.type = 'button';
            button.title = 'Перейти к ' + match[0] + ' во встроенном плеере';
            button.style.cssText = 'border:0;background:transparent;color:inherit;text-decoration:underline;cursor:pointer;font:inherit;padding:0 2px';
            button.addEventListener('click', () => {
                const section = button.closest('#komiAnimeComments');
                if (!section || section.dataset.scopeKey !== section.dataset.playerScopeKey) {
                    statusMessage(section, 'Таймкоды доступны в обсуждении выбранной серии.');
                    return;
                }
                const modal = document.getElementById('watchModal');
                const video = modal?.classList.contains('active') ? modal.querySelector('#watchModalContent video') : null;
                if (!video || !Number.isFinite(video.duration) || seconds >= video.duration) {
                    const status = document.querySelector('#komiAnimeComments .komi-comments-status');
                    if (status) status.textContent = 'Таймкод доступен только во встроенном плеере с открытой серией.';
                    return;
                }
                video.currentTime = seconds;
                video.scrollIntoView({behavior:'smooth',block:'center'});
            });
            target.append(button);
            cursor = index + match[0].length;
        }
        if (cursor < text.length) target.append(document.createTextNode(text.slice(cursor)));
    }

    // Spoilers are plain text by default; reveal only the exact ||...|| range on demand.
    // Never use innerHTML for text supplied by community members.
    function appendSpoilerAware(target, body) {
        const source = String(body || '');
        const spoiler = /\|\|([\s\S]{1,800}?)\|\|/g;
        let cursor = 0;
        for (const match of source.matchAll(spoiler)) {
            if (match.index > cursor) appendTimecodes(target, source.slice(cursor, match.index));
            const button = element('button', 'komi-spoiler', 'Спойлер · показать');
            button.type = 'button';
            button.setAttribute('aria-pressed', 'false');
            button.setAttribute('aria-label', 'Показать скрытый текст');
            button.style.cssText = 'display:inline-block;border:1px solid #888;background:#222;color:#eee;border-radius:7px;cursor:pointer;padding:2px 7px;max-width:100%;overflow-wrap:anywhere;vertical-align:baseline';
            let revealed = false;
            button.addEventListener('click', () => {
                revealed = !revealed;
                button.textContent = revealed ? match[1] : 'Спойлер · показать';
                button.setAttribute('aria-pressed', String(revealed));
                button.setAttribute('aria-label', revealed ? 'Скрыть спойлер' : 'Показать скрытый текст');
                button.style.filter = revealed ? 'none' : 'blur(0)';
                button.style.background = revealed ? '#090909' : '#222';
            });
            target.append(button);
            cursor = match.index + match[0].length;
        }
        if (cursor < source.length) appendTimecodes(target, source.slice(cursor));
    }

    function legacyComments(animeId) {
        const entries = (typeof animeComments !== 'undefined' && animeComments)
            ? animeComments[String(animeId)] : null;
        if (!Array.isArray(entries)) return [];
        return entries.slice(-30).reverse().map((entry, index) => ({
            id: 'legacy-' + index,
            user_id: null,
            author_name: String(entry.username || entry.author || 'Участник Komi'),
            author_avatar: entry.author_avatar,
            body: String(entry.text || entry.comment || '').slice(0, MAX_TEXT),
            created_at: entry.created_at || null
        })).filter(entry => entry.body.trim());
    }

    function formatDate(value) {
        if (!value) return '';
        const date = new Date(value);
        if (!Number.isFinite(date.getTime())) return '';
        return date.toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
    }

    function statusMessage(section, message) {
        const status = section?.querySelector('.komi-comments-status');
        if (status) status.textContent = message;
    }

    const effectTimers=new WeakMap();
    function playReaction(chip){
        if(!chip?.classList?.contains('komi-comment-v17-chip')||!chip.isConnected)return false;
        const intensity=document.documentElement.dataset.komiCosmeticIntensity;
        if(intensity==='off'||window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)return false;
        clearTimeout(effectTimers.get(chip));
        delete chip.dataset.komiFxPlaying;
        void chip.offsetWidth;
        chip.dataset.komiFxPlaying='';
        effectTimers.set(chip,setTimeout(()=>{
            delete chip.dataset.komiFxPlaying;
            effectTimers.delete(chip);
        },740));
        return true;
    }
    function renderAnimatedReactions(card,item,scope,cacheEntry,reactionViewer){
        const id=Number(item.id),r=cacheEntry?.animatedReactions;
        if(!Number.isSafeInteger(id)||id<=0||!item.user_id||!r)return;
        const catalog=window.KomiShopCatalog,own=r.viewer===reactionViewer?r.mine.get(id):null,active=r.viewer===reactionViewer?r.equipped:null;
        const row=element('div','komi-comment-fx-row');
        row.setAttribute('role','group');row.setAttribute('aria-label','Реакции на комментарий');
        for(const p of (catalog?.items||[]).filter(p=>p.type==='commentfx')){
            const n=r.counts.get(id)?.get(p.id)||0,selected=own===p.id,canUse=!!reactionViewer&&(active===p.id||selected);
            if(!n&&!canUse)continue;
            const chip=element(canUse?'button':'span','komi-comment-fx-chip komi-comment-v17-chip komi-fx-'+p.cosmeticClass);
            chip.dataset.komiReactionId=p.id;
            chip.setAttribute('aria-label',p.label+': '+n);
            const glyph=element('i','komi-react-glyph',p.symbol||'✦'),count=element('span','komi-react-count',n);
            glyph.setAttribute('aria-hidden','true');count.setAttribute('aria-hidden','true');
            chip.append(glyph,count);
            if(!canUse)chip.setAttribute('role','img');
            if(canUse){chip.type='button';chip.setAttribute('aria-pressed',String(selected));chip.addEventListener('click',async()=>{
                if(chip.disabled||viewerId()!==reactionViewer)return;
                const section=currentSection(scope),focused=document.activeElement===chip;
                chip.disabled=true;
                try{
                    const {data:{user},error:authError}=await commentClient().auth.getUser();
                    if(authError||user?.id!==reactionViewer||viewerId()!==reactionViewer)throw Error('Повторно войди в аккаунт.');
                    const response=selected?await commentClient().from('komi_comment_animated_reactions').delete().eq('comment_id',id).eq('user_id',reactionViewer):own?await commentClient().from('komi_comment_animated_reactions').update({effect_id:p.id}).eq('comment_id',id).eq('user_id',reactionViewer):await commentClient().from('komi_comment_animated_reactions').insert({comment_id:id,user_id:reactionViewer,effect_id:p.id});
                    if(response.error)throw response.error;
                    if(viewerId()!==reactionViewer)return;
                    await refreshScope(scope,true);
                    if(!section||currentSection(scope)!==section||viewerId()!==reactionViewer)return;
                    const card=[...section.querySelectorAll('[data-komi-comment-id]')].find(x=>x.dataset.komiCommentId===String(id));
                    const next=[...card?.querySelectorAll('[data-komi-reaction-id]')||[]].find(x=>x.dataset.komiReactionId===p.id);
                    if(!selected&&next?.getAttribute('aria-pressed')==='true')playReaction(next);
                    if(focused&&[document.body,chip].includes(document.activeElement)&&next instanceof HTMLButtonElement)next.focus({preventScroll:true});
                }catch(error){
                    if(currentSection(scope)===section&&viewerId()===reactionViewer)statusMessage(section,error?.message||'Реакция недоступна.');
                }finally{if(chip.isConnected)chip.disabled=false;}
            });}
            row.append(chip);
        }
        if(row.childNodes.length)card.append(row);
    }
    const viewerId = () => standalone ? standalone.getOwner() || '' :
        (typeof currentUser !== 'undefined' && currentUser?.authUserId) || '';
    function safeAvatar(raw) {
        if (typeof raw !== 'string' || raw.length > 2048) return '';
        // The standalone anime page mounts this module without the SPA scripts.
        if (typeof komiSafeAvatarUrl === 'function') return komiSafeAvatarUrl(raw);
        try {
            const url = new URL(raw);
            return url.protocol === 'https:' && !url.username && !url.password ? url.href : '';
        } catch { return ''; }
    }
    function avatarVersion(url) {
        if (!url) return 0;
        const stamp = new URL(url).searchParams.get('t');
        return /^\d{13}$/.test(stamp || '') ? Number(stamp) : 0;
    }

    function paintAuthor(identity, item, profile, viewer) {
        // OAuth usernames are routing/account keys, not names for other people to see.
        const author = [profile?.display_name, profile?.username, item.author_name]
            .map(value => typeof value === 'string' ? value.trim() : '')
            .find(value => value && !/^google(?:_[a-f0-9]*)?$/i.test(value))?.slice(0, 60)
            || 'Участник Komi';
        if (identity.label.textContent !== author) {
            identity.label.textContent = author;
            identity.label.title = author;
        }
        const initial = author.trim().replace(/^@/, '').split(/\s+/, 2)
            .map(part => Array.from(part)[0]).join('').toLocaleUpperCase('ru-RU') || 'К';
        if (identity.initial.data !== initial) identity.initial.data = initial;
        // The sidebar cache belongs to the current account, not a public author directory.
        const own = viewer && item.user_id === viewer && typeof komiReadCachedAvatar === 'function'
            ? safeAvatar(komiReadCachedAvatar(viewer)) : '';
        const canonical = safeAvatar(profile?.avatar_url);
        const legacy = safeAvatar(item.author_avatar);
        // The profile form writes the server-confirmed upload to this owner cache.
        // A fresher version must win over the comment thread's older profile snapshot.
        const base = own && (!canonical || avatarVersion(own) > avatarVersion(canonical)) ? own : canonical;
        const animated = prefersReducedMotion?.matches ? '' : safeAvatar(profile?.animated_avatar_url);
        const candidates = [...new Set([animated, base, canonical, legacy].filter(Boolean))];
        const key = candidates.join('\n');
        if (identity.source === key) return;
        identity.source = key;
        const { stamp } = identity;
        stamp.querySelector('img')?.remove();
        const load = index => {
            if (!candidates[index] || identity.source !== key) return;
            const img = element('img');
            img.alt = '';
            img.loading = 'lazy';
            img.decoding = 'async';
            img.referrerPolicy = 'no-referrer';
            img.addEventListener('error', () => {
                if (!stamp.contains(img)) return;
                img.remove();
                load(index + 1);
            }, { once: true });
            img.src = candidates[index];
            stamp.append(img);
        };
        load(0);
    }

    function refreshRenderedAuthors(scope, entry, ownerOnly = '') {
        const section = currentSection(scope);
        const rendered = section && renderedAuthors.get(section);
        const viewer = viewerId();
        if (!rendered || rendered.entry !== entry || entry?.profileViewer !== viewer) return;
        for (const { identity, item } of rendered.authors) {
            if (!ownerOnly || item.user_id === ownerOnly)
                paintAuthor(identity, item, entry.profiles?.get(item.user_id), viewer);
        }
    }

    const prefersReducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    prefersReducedMotion?.addEventListener?.('change', async () => {
        const scope = activeView?.scope;
        const viewer = viewerId();
        const entry = scope && cache.get(scope.key);
        if (!entry?.profiles || entry.profileViewer !== viewer) return;
        refreshRenderedAuthors(scope, entry);
        if (prefersReducedMotion?.matches) return;
        await loadCommentAnimatedAvatars(viewer, entry.profiles);
        if (cache.get(scope.key) === entry) refreshRenderedAuthors(scope, entry);
    });

    async function loadVisibleAuthors(viewer, authorIds) {
        const profiles = new Map();
        if (!viewer || !authorIds.length) return profiles;
        const client = commentClient();
        try {
            const signal = typeof AbortSignal !== 'undefined' ? AbortSignal.timeout?.(2500) : null;
            const read = query => signal && typeof query.abortSignal === 'function' ? query.abortSignal(signal) : query;
            // Only IDs from this thread; the normal profile policy remains the
            // authority for both the display name and whether an avatar can show.
            const response = await read(client.from('komi_profiles')
                .select('user_id,username,display_name,avatar_url').in('user_id', authorIds));
            if (!response.error && viewerId() === viewer) {
                const wanted = new Set(authorIds);
                for (const profile of response.data || []) {
                    if (wanted.has(profile.user_id)) profiles.set(profile.user_id, profile);
                }
            }
        } catch { /* Profile access must never hide the public comments. */ }
        return profiles;
    }

    async function loadCommentAnimatedAvatars(viewer, profiles) {
        if (viewerId() !== viewer || !viewer || prefersReducedMotion?.matches || !profiles.size) return;
        const client = commentClient();
        if (!client?.storage) return;
        try {
            const signal = typeof AbortSignal !== 'undefined' ? AbortSignal.timeout?.(2500) : null;
            const query = client.from('komi_premium_media').select('user_id,avatar_path').in('user_id', [...profiles.keys()]);
            const { data, error } = await (signal && typeof query.abortSignal === 'function' ? query.abortSignal(signal) : query);
            if (error || viewerId() !== viewer || prefersReducedMotion?.matches) return;
            for (const {user_id, avatar_path} of data || []) {
                // The existing Premium view policy verifies entitlement. Do
                // not use media for authors the profile policy withheld.
                const profile = profiles.get(user_id);
                if (!profile || typeof avatar_path !== 'string' ||
                    !/^[0-9a-f-]{36}\/[0-9a-f-]{36}\.gif$/i.test(avatar_path) ||
                    !avatar_path.startsWith(user_id + '/')) continue;
                profile.animated_avatar_url = client.storage.from('avatars').getPublicUrl(avatar_path).data?.publicUrl;
            }
        } catch { /* Use the static avatar or initials if media is unavailable. */ }
    }

    function redraw(scope) {
        const section = currentSection(scope);
        if (!section) return;
        const list = section.querySelector('.komi-comments-list');
        if (!list) return;
        list.replaceChildren();
        const cacheEntry=cache.get(scope.key);
        const authors = [];
        renderedAuthors.set(section, { entry: cacheEntry, authors });
        const records=cacheEntry?.rows||[];
        const activeHighlights=cacheEntry?.highlights||new Map();
        const decorations=cacheEntry?.decorations||new Map();
        const cosmetics=window.KomiShopCatalog?.items||[];
        const all=records.slice().sort((a,b)=>{
            const aActive=activeHighlights.has(Number(a.id)) && Date.parse(activeHighlights.get(Number(a.id)))>Date.now();
            const bActive=activeHighlights.has(Number(b.id)) && Date.parse(activeHighlights.get(Number(b.id)))>Date.now();
            return Number(bActive)-Number(aActive) || Date.parse(b.created_at||0)-Date.parse(a.created_at||0);
        }).concat(scope.episodeNumber === null ? legacyComments(scope.animeId) : []);
        const count = section.querySelector('.komi-comments-count');
        count.hidden = !all.length;
        count.textContent = all.length ? String(all.length) + (records.length >= 50 ? '+' : '') : '';
        if (!all.length) {
            if (cacheEntry) list.append(element('p', 'komi-comments-empty', scope.episodeNumber === null
                ? 'Об аниме пока нет комментариев.'
                : 'К этой серии пока нет комментариев.'));
            return;
        }
        const viewer = viewerId();
        const profiles = cacheEntry?.profileViewer === viewer ? cacheEntry?.profiles : null;
        for (const item of all) {
            const card = element('article', 'komi-comment komi-written-comment');
            if(Number.isSafeInteger(Number(item.id))&&Number(item.id)>0)card.dataset.komiCommentId=String(Number(item.id));
            const authorStyle=decorations.get(String(item.user_id))||{};
            const plate=cosmetics.find(p=>p.type==='plate'&&p.id===authorStyle.plate_id);
            if(plate?.cosmeticClass)card.classList.add('komi-store-'+plate.cosmeticClass);
            const expiry=activeHighlights.get(Number(item.id));
            const promoted=expiry && Date.parse(expiry)>Date.now();
            if(promoted){
                card.classList.add('komi-comment-promoted');
                card.append(element('span','komi-comment-promo-label','Выделено за AniCoin · до '+formatDate(expiry)));
            }
            const head = element('div', 'komi-comment-header komi-written-head');
            const name = element('strong', 'komi-comment-name komi-written-name');
            const label = element('span', 'komi-written-author-label');
            const stamp = element('span', 'komi-written-avatar');
            const initial = document.createTextNode('');
            stamp.setAttribute('aria-hidden', 'true');
            stamp.append(initial);
            name.append(label);
            const identity = { label, stamp, initial, source: '' };
            authors.push({ identity, item });
            paintAuthor(identity, item, profiles?.get(item.user_id), viewer);
            if (item.user_id) name.dataset.komiPremiumId = String(item.user_id);
            const nickStyle=cosmetics.find(p=>p.type==='name'&&p.id===authorStyle.name_id);
            if(nickStyle?.cosmeticClass)name.classList.add('komi-store-'+nickStyle.cosmeticClass);
            const date = element('time', 'komi-comment-date komi-written-time', formatDate(item.created_at));
            if (item.created_at) date.dateTime = item.created_at;
            head.append(stamp,name);
            if(date.textContent) head.append(date);
            if (viewer && String(item.user_id) === viewer) {
                const actions=element('div','komi-written-owner-actions');
                const button = element('button', 'komi-comment-delete', 'Удалить');
                button.type = 'button';
                button.addEventListener('click', () => removeComment(scope, item.id, button));
                actions.append(button);
                if(!promoted && Number.isSafeInteger(Number(item.id)) && Number(item.id)>0){
                    const promote=element('button','komi-comment-highlight-buy','Выделить · 12 ◈');
                    promote.type='button';
                    promote.title='Выделение своего комментария на 24 часа за 12 AniCoin';
                    promote.addEventListener('click',()=>buyHighlight(scope,Number(item.id),promote));
                    actions.append(promote);
                }
                head.append(actions);
            }
            const body = element('p', 'komi-comment-body komi-written-body');
            appendSpoilerAware(body, item.body);
            card.append(head, body);
            renderAnimatedReactions(card,item,scope,cacheEntry,viewer);
            list.append(card);
        }
    }

    function loadError(scope, section) {
        if (!section || currentSection(scope) !== section) return;
        section.removeAttribute('aria-busy');
        statusMessage(section, 'Не удалось загрузить комментарии. ');
        const retry = element('button', 'btn-secondary komi-comments-retry', 'Повторить');
        retry.type = 'button';
        retry.addEventListener('click', () => void refreshScope(scope, true));
        section.querySelector('.komi-comments-status')?.append(retry);
    }

    async function refreshScope(scope, force) {
        const section = currentSection(scope);
        if (!commentClient()) {
            loadError(scope, section);
            return;
        }
        const viewer = viewerId();
        const authEpoch = profileAuthEpoch;
        const existing = cache.get(scope.key);
        if (!force && existing?.profileViewer === viewer && existing.loadedAt && Date.now() - existing.loadedAt < 60000) {
            statusMessage(section, '');
            section?.removeAttribute('aria-busy');
            redraw(scope);
            return;
        }
        const version = (requestVersions.get(scope.key) || 0) + 1;
        requestVersions.set(scope.key, version);
        const isLatest = () => requestVersions.get(scope.key) === version;
        section?.setAttribute('aria-busy', 'true');
        statusMessage(section, 'Загружаем комментарии…');
        try {
            const { data, error } = await applyScope(commentClient().from('komi_comments')
                .select('id,anime_id,season,episode_number,user_id,author_name,body,created_at'), scope)
                .order('created_at', { ascending: false }).order('id', { ascending: false }).limit(50);
            if (!isLatest()) return;
            if (error) throw error;
            // Keep the boundary explicit even when a stale API/cache returns a
            // broader set. General comments are never labelled as episode ones.
            const rows = (Array.isArray(data) ? data : []).filter(row =>
                Number(row.anime_id) === scope.animeId &&
                (scope.episodeNumber === null
                    ? row.season == null && row.episode_number == null
                    : Number(row.season) === scope.season && Number(row.episode_number) === scope.episodeNumber));
            const authorIds = [...new Set(rows.map(row => row.user_id).filter(Boolean))];
            const ids = rows.map(row => Number(row.id)).filter(Number.isSafeInteger);
            const profilesPending = loadVisibleAuthors(viewer, authorIds);
            const highlights = new Map();
            if (ids.length) {
                try {
                    const promotions = await commentClient().from('komi_comment_highlights')
                        .select('comment_id,expires_at').in('comment_id', ids)
                        .gt('expires_at', new Date().toISOString());
                    if (!promotions.error)
                        for (const promo of promotions.data || []) highlights.set(Number(promo.comment_id), promo.expires_at);
                } catch { /* Optional decoration must not hide the discussion. */ }
            }
            if (!isLatest()) return;
            const decorations = new Map();
            if (authorIds.length) {
                try {
                    const publicCosmetics = await commentClient().from('komi_premium_cosmetic_equips')
                        .select('user_id,plate_id,name_id').in('user_id', authorIds);
                    if (!publicCosmetics.error)
                        for (const cosmetic of publicCosmetics.data || []) decorations.set(String(cosmetic.user_id), cosmetic);
                } catch { /* Public cosmetics are not required to read text. */ }
            }
            if (!isLatest()) return;
            let animatedReactions=null;
            try{if(ids.length&&await window.KomiShopCatalog?.checkAnimatedPricing?.(commentClient())){
                const [react,equip]=await Promise.all([
                    commentClient().from('komi_comment_animated_reactions').select('comment_id,user_id,effect_id').in('comment_id',ids).limit(1000),
                    viewer?commentClient().from('komi_premium_cosmetic_equips').select('commentfx_id').eq('user_id',viewer).maybeSingle():Promise.resolve({data:null})]);
                if(!react.error){const counts=new Map(),mine=new Map();for(const r of react.data||[]){const id=Number(r.comment_id);if(!ids.includes(id)||window.KomiShopCatalog.find(r.effect_id)?.type!=='commentfx')continue;if(!counts.has(id))counts.set(id,new Map());const n=counts.get(id);n.set(r.effect_id,(n.get(r.effect_id)||0)+1);if(viewer&&r.user_id===viewer)mine.set(id,r.effect_id);}
                animatedReactions={viewer,counts,mine,equipped:equip.error?null:equip.data?.commentfx_id};}
            }}catch{/* Optional decoration never blocks discussion. */}
            if (!isLatest() || viewerId() !== viewer || authEpoch !== profileAuthEpoch) return;
            const entry = { rows, highlights, decorations, animatedReactions,
                profiles: existing?.profileViewer === viewer ? existing.profiles : null,
                profileViewer: viewer, loadedAt: Date.now() };
            cache.set(scope.key, entry);
            if (currentSection(scope) === section) {
                statusMessage(section, '');
                section?.removeAttribute('aria-busy');
                redraw(scope);
            }
            // Profile identity is optional. Do not hold the discussion or send
            // status for it, and do not replace the list (focus, spoilers, reactions).
            void profilesPending.then(async profiles => {
                if (!isLatest() || viewerId() !== viewer || authEpoch !== profileAuthEpoch || cache.get(scope.key) !== entry) return;
                entry.profiles = profiles;
                refreshRenderedAuthors(scope, entry);
                await loadCommentAnimatedAvatars(viewer, profiles);
                if (!isLatest() || viewerId() !== viewer || authEpoch !== profileAuthEpoch || cache.get(scope.key) !== entry) return;
                refreshRenderedAuthors(scope, entry);
            });
        } catch (error) {
            if (!isLatest()) return;
            console.warn('Komi comments:', error?.message || 'Unavailable');
            loadError(scope, section);
        }
    }

    async function refresh(animeId, force, episode) {
        const scope = episode === undefined && activeView?.scope.animeId === Number(animeId)
            ? activeView.scope : commentScope(animeId, episode);
        if (scope) return refreshScope(scope, force);
    }

    async function buyHighlight(scope,id,button){
        if(!viewerId()||!commentClient())return;
        if(!window.confirm('Выделить этот комментарий на 24 часа за 12 AniCoin? Появится пометка о платном выделении.'))return;
        button.disabled=true;
        const section=currentSection(scope);
        statusMessage(section,'Подтверждаем выделение на сервере…');
        try{
            const {data:{user},error:authError}=await commentClient().auth.getUser();
            if(authError||user?.id!==viewerId())throw Error('Повторно войди в аккаунт.');
            const {error}=await commentClient().rpc('komi_shop_highlight',{p_comment_id:id});
            if(error)throw error;
            await refreshScope(scope,true);
            if(typeof window.komiShopReloadStore==='function')void window.komiShopReloadStore();
            if(currentSection(scope)===section)statusMessage(section,'Комментарий выделен на 24 часа.');
        }catch(error){
            button.disabled=false;
            if(currentSection(scope)===section)statusMessage(section,error?.message||'Выделение не удалось.');
        }
    }

    async function addComment(event, view) {
        event.preventDefault();
        const scope = view.scope;
        const section = currentSection(scope);
        if (!section || activeView !== view) return;
        if (!viewerId() || !commentClient()) {
            signIn();
            statusMessage(section, 'Для комментариев войди через Google или email.');
            return;
        }
        const form = section.querySelector('.komi-comments-form');
        const field = form?.querySelector('textarea');
        const button = form?.querySelector('button[type="submit"]');
        const message = field?.value.trim() || '';
        if (!message || message.length > MAX_TEXT) {
            statusMessage(section, !message ? 'Напиши комментарий перед отправкой.' : 'Комментарий должен быть не длиннее 1000 символов.');
            field?.setAttribute('aria-invalid', 'true');
            field?.focus();
            return;
        }
        field?.removeAttribute('aria-invalid');
        const owner = viewerId();
        const pendingKey = owner + ':' + scope.key;
        if (view.pending.has(pendingKey)) return;
        view.pending.add(pendingKey);
        button.disabled = true;
        statusMessage(section, 'Отправляем комментарий…');
        try {
            const { error } = await commentClient().from('komi_comments')
                .insert({ anime_id: scope.animeId, season: scope.season, episode_number: scope.episodeNumber,
                    user_id: owner, body: message });
            if (error) throw error;
            invalidateScope(scope);
            if (view.drafts.get(scope.key)?.trim() === message) view.drafts.delete(scope.key);
            if (currentSection(scope) === section && activeView === view && viewerId() === owner) {
                if (field?.value.trim() === message) field.value = '';
                await refreshScope(scope, true);
                if (currentSection(scope) === section && activeView === view && viewerId() === owner)
                    statusMessage(section, 'Комментарий опубликован.');
            }
        } catch (error) {
            if (currentSection(scope) !== section || activeView !== view || viewerId() !== owner) return;
            if (error?.code === 'PT429') {
                statusMessage(section, error.message);
                return;
            }
            console.error('Komi comment post:', error);
            statusMessage(section, 'Не удалось отправить комментарий. Попробуй снова.');
        } finally {
            view.pending.delete(pendingKey);
            if (activeView === view) button.disabled = view.pending.has(viewerId() + ':' + view.scope.key);
        }
    }

    async function removeComment(scope, id, button) {
        if (!viewerId() || !commentClient() || !Number.isSafeInteger(Number(id))) return;
        button.disabled = true;
        const section = currentSection(scope);
        const owner = viewerId();
        try {
            const { error } = await applyScope(commentClient().from('komi_comments')
                .delete().eq('id', Number(id)).eq('user_id', owner), scope);
            if (error) throw error;
            invalidateScope(scope);
            await refreshScope(scope, true);
        } catch {
            button.disabled = false;
            if (currentSection(scope) === section) statusMessage(section, 'Не удалось удалить комментарий.');
        }
    }

    function refreshAuth() {
        const section = activeView?.section;
        if (!section?.isConnected) return;
        const viewer = viewerId();
        const changed = activeView.viewer !== undefined && activeView.viewer !== viewer;
        activeView.viewer = viewer;
        const canWrite = Boolean(viewer);
        const form = section.querySelector('.komi-comments-form');
        form.hidden = !canWrite;
        form.inert = !canWrite;
        section.querySelector('.komi-comments-thread-note').hidden = !canWrite;
        section.querySelector('.komi-comments-login').hidden = canWrite;
        if (changed) {
            // Drop the previous session's RLS data, even for inactive threads.
            profileAuthEpoch++;
            for (const entry of cache.values()) {
                entry.profiles = null;
                entry.profileViewer = null;
            }
            if (activeView.scope) {
                redraw(activeView.scope);
                void refreshScope(activeView.scope, true);
            }
        } else if (viewer && activeView.scope) {
            // The profile-save render may leave the open watch discussion mounted.
            refreshRenderedAuthors(activeView.scope, cache.get(activeView.scope.key), viewer);
        }
    }

    function selectThread(view, scope) {
        if (activeView !== view) return;
        const { section } = view;
        const field = section.querySelector('.komi-comments-input');
        if (view.scope && field) view.drafts.set(view.scope.key, field.value);
        view.scope = scope;
        section.dataset.scopeKey = scope.key;
        const episode = scope.episodeNumber !== null;
        const label = section.querySelector('.komi-comments-episode-label');
        label.textContent = episode ? 'Сезон ' + scope.season + ', серия ' + scope.episodeNumber : 'Об аниме';
        label.hidden = !episode;
        const note = section.querySelector('.komi-comments-thread-note');
        note.textContent = 'Выдели текст и нажми «Спойлер», чтобы скрыть его.';
        for (const button of section.querySelectorAll('[data-comment-thread]'))
            button.setAttribute('aria-pressed', String(button.dataset.commentThread === (episode ? 'episode' : 'general')));
        if (field) {
            field.value = view.drafts.get(scope.key) || '';
            field.placeholder = episode ? 'Поделись впечатлениями о серии…' : 'Поделись впечатлениями об аниме…';
            field.removeAttribute('aria-invalid');
        }
        section.querySelector('button[type="submit"]').disabled = view.pending.has(viewerId() + ':' + scope.key);
        statusMessage(section, '');
        redraw(scope);
        void refreshScope(scope, false);
    }

    function mount(animeId, episode = {}, options = null) {
        standalone = options;
        const container = standalone?.container || document.getElementById('watchModalContent');
        const scope = commentScope(animeId, episode);
        if (!container || !scope) return;
        container.querySelector('#komiAnimeComments')?.remove();
        const section = element('section', 'komi-comments');
        section.id = 'komiAnimeComments';
        section.dataset.animeId = String(scope.animeId);
        section.dataset.scopeKey = scope.key;
        section.dataset.playerScopeKey = scope.episodeNumber === null ? '' : scope.key;
        section.setAttribute('aria-labelledby', 'komiCommentsHeading');
        const view = { section, scope: null, drafts: new Map(), pending: new Set() };
        activeView = view;

        const heading = element('div', 'komi-comments-heading');
        heading.append(element('h2', '', 'Комментарии'));
        heading.querySelector('h2').id = 'komiCommentsHeading';
        heading.append(element('span', 'komi-comments-count', '0'));
        heading.append(element('span', 'komi-comments-episode-label'));
        section.append(heading);

        if (scope.episodeNumber !== null) {
            const threads = element('div', 'komi-comments-thread-switch');
            threads.setAttribute('role', 'group');
            threads.setAttribute('aria-label', 'Выбрать обсуждение');
            for (const [key, label, selected] of [
                ['episode', 'Серия ' + scope.episodeNumber, scope],
                ['general', 'Об аниме', commentScope(animeId)]
            ]) {
                const button = element('button', 'btn-secondary', label);
                button.type = 'button';
                button.dataset.commentThread = key;
                button.setAttribute('aria-pressed', 'false');
                button.addEventListener('pointerdown', event => {
                    // Blurring the composer can move the tabs before pointerup
                    // if the shorter page clamps the current scroll position.
                    if (event.isPrimary && event.button === 0 && document.activeElement === input)
                        event.preventDefault();
                });
                button.addEventListener('click', () => {
                    if (document.activeElement === input) button.focus({preventScroll:true});
                    selectThread(view, selected);
                });
                threads.append(button);
            }
            section.append(threads);
        }
        const threadNote = element('p', 'komi-comments-thread-note');
        threadNote.id = 'komiCommentsThreadNote';
        section.append(threadNote);

        const form = element('form', 'komi-comments-form');
        form.noValidate = true;
        const input = element('textarea', 'komi-comments-input');
        input.name = 'body';
        input.maxLength = MAX_TEXT;
        input.rows = 1;
        input.style.resize = 'none';
        input.required = true;
        input.placeholder = 'Поделись впечатлениями… Спойлеры: ||скрытый текст||';
        input.setAttribute('aria-label', 'Текст комментария');
        input.setAttribute('aria-describedby', 'komiCommentsThreadNote komiCommentsStatus');
        input.addEventListener('input', () => {
            input.removeAttribute('aria-invalid');
        });
        const actions = element('div', 'komi-comments-actions');
        const send = element('button', '', 'Отправить');
        send.type = 'submit';
        const spoiler = element('button', 'btn-secondary', 'Спойлер');
        spoiler.type = 'button';
        spoiler.addEventListener('click', () => {
            const start = input.selectionStart;
            const end = input.selectionEnd;
            const text = input.value.slice(start, end);
            if (input.value.length + 4 > input.maxLength) {
                statusMessage(section, 'Для оформления спойлера освободи четыре символа.');
                input.focus();
                return;
            }
            input.setRangeText('||' + text + '||', start, end);
            input.focus();
            input.setSelectionRange(start + 2, end + 2);
            input.dispatchEvent(new Event('input', {bubbles:true}));
        });
        actions.append(spoiler, send);
        form.append(input, actions);
        form.addEventListener('submit', event => void addComment(event, view));
        const login = element('button', 'btn-secondary komi-comments-login', 'Войти, чтобы написать комментарий');
        login.type = 'button';
        login.addEventListener('click', signIn);
        section.append(form, login);
        const status = element('p', 'komi-comments-status');
        status.id = 'komiCommentsStatus';
        status.setAttribute('role', 'status');
        status.setAttribute('aria-live', 'polite');
        section.append(status);
        section.append(element('div', 'komi-comments-list'));
        const stage = container.querySelector('.komi-watch-stage');
        (stage || container).append(section);
        refreshAuth();
        selectThread(view, scope);
        return section;
    }

    window.KomiComments = { mount, refresh, refreshAuth, playReaction };
})();
