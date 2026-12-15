let partyRoom;
let partyTimer;
let partyVisibilityListener = null;
let partyConnectionCleanup = null;
let partyViewportCleanup = null;
let partyGeneration = 0;
let partyWrites = Promise.resolve();
let partyHeartbeat = 0;

async function partyCall(action, roomId = null, args = {}) {
    const { data, error } = await _supabase.rpc('komi_party', { action, room_id: roomId, args });
    if (error) throw error;
    return data;
}

function partyOptions(anime, streamRows = []) {
    const catalog = Array.isArray(anime?.episodes) ? anime.episodes : [];
    const streamCatalog = streamRows.length ? window.KomiStreams.catalogEpisodes(catalog,streamRows,anime.id) : null;
    const options = (streamCatalog?.episodes || catalog).flatMap((episode, index) => {
        if (!episode) return [];
        const season = KomiPlayerCore.episodeSeason(episode);
        const number = KomiPlayerCore.episodeNumber(episode) || index + 1;
        const streamEpisode = streamCatalog?.streamFor(episode, season);
        // Some catalog rows still have a plain episode.url rather than sources.
        const named = episode?.sources && typeof episode.sources === 'object' && !Array.isArray(episode.sources)
            ? Object.entries(episode.sources) : [];
        const entries = named.length ? named : [['Основной источник', episode?.url]];
        const existing = entries.flatMap(([source, rawUrl]) => {
            const {kind, url} = KomiPlayerCore.source(rawUrl);
            if (!url) return [];
            // Legacy imports contain a fake "Kodik (Ожидает ссылки)" source
            // pointing to a public demo movie, not an episode of this anime.
            // Never show a stand-in as synchronized playable content.
            if (/ожидает\s*ссылк|заглушк|placeholder/iu.test(String(source)) ||
                /^https:\/\/(?:commondatastorage|storage)\.googleapis\.com\/gtv-videos-bucket\/sample\//i.test(url)) return [];
            const synchronized = kind === 'video' || kind === 'hls';
            return [{
                episode: index, season: Number(episode.season) || 1, number: Number(episode.number) || index + 1, source, url, synchronized,
                kind: synchronized ? 'video' : 'iframe',
                label: `Сезон ${Number(episode.season) || 1} · Серия ${Number(episode.number) || index + 1} · ${source} · ${synchronized ? 'Полная синхронизация' : 'Без общей паузы'}`
            }];
        });
        if (streamEpisode) {
            const source = window.KomiStreams.sourceName;
            existing.unshift({episode:index, season, number, source, url:streamEpisode.master_m3u8_url, streamEpisode,
                synchronized:true, kind:'video', label:`Сезон ${season} · Серия ${number} · ${source} · Полная синхронизация`});
        }
        return existing;
    });
    // Prefer controllable HTML5/HLS playback in each episode, but keep all
    // existing iframe sources available instead of silently removing series.
    return options.sort((a, b) => a.episode - b.episode || Number(b.synchronized) - Number(a.synchronized));
}

function partySignedIn() {
    if (currentUser?.authUserId && _supabase) return true;
    openAuthModal('login', 'Войди в аккаунт Komi, чтобы смотреть аниме вместе и присоединяться к комнатам.');
    return false;
}

// Scoped to one room: Safari may shrink and pan only the visual viewport.
function useVisualViewportHeight(modal, field, messages) {
    const viewport = window.visualViewport;
    const mobile = window.matchMedia('(max-width: 767px)');
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    const layout = modal.querySelector('.komi-party-room-layout');
    const height = () => Math.floor(viewport?.height || window.innerHeight);
    let restingHeight = height(), lastWidth = window.innerWidth;
    let frame = 0, chatFrame = 0, keyboard = false, roomTop = 0;
    const priorPageScroll = window.scrollY;
    let resetPageScroll = false;
    const clear = () => {
        modal.style.removeProperty('--wp-vh');
        modal.style.removeProperty('--wp-top');
        delete modal.dataset.wpKeyboard;
    };
    function update() {
        frame = 0;
        if (!mobile.matches || (viewport?.scale || 1) > 1.01) {
            clear();
            keyboard = false;
            restingHeight = height();
            return;
        }
        const visible = height();
        const top = Math.max(0, viewport?.offsetTop || 0);
        const focused = document.activeElement === field;
        if (Math.abs(window.innerWidth - lastWidth) > 32) restingHeight = visible;
        lastWidth = window.innerWidth;
        // A residual Safari offset is not evidence that the keyboard is still open.
        const occluded = restingHeight - visible > 65 || window.innerHeight - visible > 65;
        const nextKeyboard = (focused || keyboard) && occluded;
        if (!focused && !nextKeyboard) restingHeight = visible;
        const opening = nextKeyboard && !keyboard;
        const closing = !nextKeyboard && keyboard;
        const followChat = opening && messages.scrollHeight - messages.scrollTop - messages.clientHeight < 36;
        if (opening) roomTop = layout.scrollTop;
        modal.style.setProperty('--wp-vh', visible + 'px');
        modal.style.setProperty('--wp-top', top + 'px');
        modal.toggleAttribute('data-wp-keyboard', nextKeyboard);
        keyboard = nextKeyboard;

        if (focused && (nextKeyboard || top > 12) && window.scrollY > 0) {
            resetPageScroll = true;
            window.scrollTo({left: 0, top: 0, behavior: 'instant'});
        }
        if (nextKeyboard) {
            layout.scrollTop = 0;
        } else if (closing) {
            layout.scrollTop = roomTop;
            cancelAnimationFrame(chatFrame);
        }
        if (followChat) {
            cancelAnimationFrame(chatFrame);
            chatFrame = requestAnimationFrame(() => {
                messages.scrollTo({top: messages.scrollHeight, behavior: reduced.matches ? 'instant' : 'smooth'});
            });
        }
    }
    const schedule = () => { if (!frame) frame = requestAnimationFrame(update); };
    const bind = active => {
        const method = active ? 'addEventListener' : 'removeEventListener';
        viewport?.[method]('resize', schedule, {passive:true});
        viewport?.[method]('scroll', schedule, {passive:true});
        window[method]('resize', schedule, {passive:true});
        window[method]('scroll', schedule, {passive:true});
        field[method]('focus', schedule);
        field[method]('blur', schedule);
    };
    const onBreakpoint = () => { bind(mobile.matches); schedule(); };
    if (mobile.matches) { bind(true); update(); }
    mobile.addEventListener('change', onBreakpoint);
    return () => {
        cancelAnimationFrame(frame);
        cancelAnimationFrame(chatFrame);
        mobile.removeEventListener('change', onBreakpoint);
        bind(false);
        clear();
        if (resetPageScroll && priorPageScroll > 0 && window.scrollY === 0) {
            window.scrollTo({left: 0, top: priorPageScroll, behavior: 'instant'});
        }
    };
}

function partyPanel(html, isRoom = false) {
    partyViewportCleanup?.();
    partyViewportCleanup = null;
    const modal = document.getElementById('watchPartyModal');
    modal.classList.toggle('komi-party-room-active', isRoom);
    modal.classList.remove('komi-party-fullscreen');
    const content = document.getElementById('watchPartyModalContent');
    content.innerHTML = html;
    content.setAttribute('aria-labelledby', isRoom ? 'partyRoomTitle' : 'partyLobbyTitle');
    modal.classList.add('active');
}

function toggleKomiPartyFullscreen() {
    const modal = document.getElementById('watchPartyModal');
    if (!modal?.classList.contains('komi-party-room-active')) return;
    const expanded = modal.classList.toggle('komi-party-fullscreen');
    const button = modal.querySelector('.komi-party-fullscreen-btn');
    if (button) {
        button.setAttribute('aria-pressed', String(expanded));
        button.setAttribute('aria-label', expanded ? 'Вернуться к окну с закруглёнными краями' : 'Развернуть просмотр на весь экран');
        const text = button.querySelector('span');
        if (text) text.textContent = expanded ? 'Обычное окно' : 'На весь экран';
    }
}

async function openWatchPartyHub(titleId = '') {
    if (!partySignedIn()) return;
    if (partyRoom) await leaveWatchPartyRoom();
    ++partyGeneration;
    const lobbyOwner = currentUser.authUserId;
    partyPanel(
        '<div class="komi-party-lobby"><header class="komi-party-lobby-head">'+
        '<div><h2 id="partyLobbyTitle">Watch Party</h2>'+
        '<p>Создайте комнату или присоединитесь к друзьям.</p></div>'+
        '<button type="button" class="modal-close" data-komi-onclick="leaveWatchPartyRoom()" aria-label="Закрыть">×</button></header>'+
        '<div class="komi-party-lobby-grid"><form id="partyCreateForm" class="komi-party-lobby-card">'+
        '<h3>Создать комнату</h3><label for="partyAnimeSearch">Найти аниме</label>'+
        '<input id="partyAnimeSearch" type="search" placeholder="Введите название" autocomplete="off">'+
        '<label for="partyAnimePick">Аниме для просмотра</label><select id="partyAnimePick" name="anime" required></select>'+
        '<small id="partyAnimeResultStatus" role="status"></small>'+
        '<label for="partyRoomName">Название комнаты</label><input id="partyRoomName" name="room" maxlength="100" placeholder="Совместный просмотр">'+
        '<label class="komi-party-lobby-private"><input type="checkbox" name="private">'+
        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg><span>Только по приглашению</span></label>'+
        '<details><summary>Как работает синхронизация</summary><p>Во встроенном плеере общие пауза и перемотка. Во внешнем плеере общие только серия и источник.</p></details>'+
        '<button type="submit" class="btn-glow" disabled>Создать комнату</button></form>'+
        '<section class="komi-party-lobby-card" aria-label="Доступные комнаты"><div class="komi-party-lobby-listhead">'+
        '<h3>Доступные комнаты</h3><button type="button" class="btn-secondary" id="partyRefreshRooms">Обновить</button></div>'+
        '<p id="partyRoomListStatus" role="status"></p><div id="partyRoomList"></div></section></div></div>'
    );
    const createForm = document.getElementById('partyCreateForm');
    const search = document.getElementById('partyAnimeSearch');
    const animeSelect = createForm.elements.anime;
    const resultStatus = document.getElementById('partyAnimeResultStatus');
    const submitButton = createForm.querySelector('button[type="submit"]');
    const list = document.getElementById('partyRoomList');
    const listStatus = document.getElementById('partyRoomListStatus');
    const refreshButton = document.getElementById('partyRefreshRooms');
    const normalize = value => String(value || '').trim().toLocaleLowerCase('ru').replace(/ё/g,'е');
    const available = animeList.filter(anime => (anime.episodeCount || anime.episodes?.length || 0) > 0);
    const requestedTitle = /^[1-9][0-9]{0,11}$/.test(titleId) ? String(titleId) : '';
    let creating = false, refreshing = false, pickerTouched = false;
    function updateAnimeChoices(preferred = animeSelect.value, autoSelect = true) {
        const term = normalize(search.value);
        const matching = available.filter(item => normalize(item.title).includes(term));
        const selected = matching.find(item=>String(item.id) === preferred);
        const shown = selected ? [selected,...matching.filter(item=>item !== selected)].slice(0,150) : matching.slice(0,150);
        const choices = shown.map(item => new Option(item.title || 'Аниме',String(item.id)));
        const placeholder = new Option(choices.length ? 'Выберите аниме' : 'Ничего не найдено','');
        placeholder.disabled = true;
        animeSelect.replaceChildren(placeholder,...choices);
        animeSelect.value = selected ? preferred : (autoSelect && choices.length === 1 ? choices[0].value : '');
        animeSelect.disabled = creating || !choices.length;
        submitButton.disabled = creating || !animeSelect.value;
        resultStatus.textContent = !choices.length ? 'Попробуйте другое название.' :
            matching.length > choices.length ? 'Показаны первые 150. Уточните название для поиска.' : '';
    }
    search.addEventListener('input', () => {
        pickerTouched = true;
        updateAnimeChoices();
    });
    animeSelect.addEventListener('change', () => {
        pickerTouched = true;
        submitButton.disabled = creating || !animeSelect.value;
    });
    // A Details deep link must not silently select a different title, even if
    // exactly one unrelated title is available in the first catalog batch.
    updateAnimeChoices(requestedTitle, !requestedTitle);
    if (requestedTitle && !animeSelect.value && typeof ensureKomiAnimeDetails === 'function') {
        const candidate = {id:requestedTitle,shikimoriId:Number(requestedTitle)};
        const isCurrentPicker = () => createForm.isConnected &&
            currentUser?.authUserId === lobbyOwner && !pickerTouched;
        const unavailable = () => {
            if (isCurrentPicker()) resultStatus.textContent = 'Аниме по ссылке недоступно. Выберите другое название.';
        };
        resultStatus.textContent = 'Загружаем аниме по ссылке…';
        void ensureKomiAnimeDetails(candidate).then(() => {
            if (!isCurrentPicker()) return;
            if (!candidate.episodes?.length) {
                unavailable();
                return;
            }
            if (!available.some(item => String(item.id) === requestedTitle)) available.unshift(candidate);
            if (!animeList.some(item => String(item.id) === requestedTitle)) animeList.push(candidate);
            updateAnimeChoices(requestedTitle, false);
        }).catch(unavailable);
    }

    async function refreshRooms() {
        if (refreshing) return;
        refreshing = true;
        refreshButton.disabled = true;
        list.setAttribute('aria-busy','true');
        listStatus.textContent = 'Загружаем комнаты…';
        try {
            const rooms = await partyCall('list');
            if (!list.isConnected || currentUser?.authUserId !== lobbyOwner) return;
            if (!Array.isArray(rooms)) throw Error('Некорректный список комнат');
            const titleById = new Map(animeList.map(item=>[String(item.id),item.title]));
            list.replaceChildren();
            listStatus.textContent = rooms.length ? '' : 'Сейчас нет доступных комнат. Создайте свою и пригласите друзей.';
            for (const room of rooms) {
                if (!room?.id) continue;
                const row = document.createElement('button');
                row.type = 'button';
                row.className = 'komi-party-lobby-room';
                const text = document.createElement('span');
                const name = document.createElement('strong');
                name.textContent = room.name || 'Совместный просмотр';
                const anime = document.createElement('small');
                anime.textContent = titleById.get(String(room.anime_id)) || 'Комната просмотра';
                if (room.private === true || room.is_private === true) {
                    const lock = createPartyLock();
                    name.prepend(lock, ' ');
                }
                const live = document.createElement('span');
                live.className = 'komi-party-live';
                live.textContent = 'В эфире';
                text.append(live,name,anime);
                const action = document.createElement('span');
                action.className = 'komi-party-lobby-join';
                action.textContent='Присоединиться';
                row.append(text,action);
                row.addEventListener('click',async()=>{
                    if(list.querySelector('[aria-busy="true"]'))return;
                    row.setAttribute('aria-busy','true');
                    try {await joinWatchPartyRoom(room.id,()=>{listStatus.textContent='Не удалось войти. Возможно, комната закрылась. Обновите список.';});}
                    finally {row.removeAttribute('aria-busy');}
                });
                list.append(row);
            }
        } catch {
            if (list.isConnected) listStatus.textContent = 'Не удалось обновить комнаты. Попробуйте ещё раз.';
        } finally {
            refreshing = false;
            list.removeAttribute('aria-busy');
            refreshButton.disabled = false;
        }
    }
    refreshButton.addEventListener('click',refreshRooms);
    void refreshRooms();
    createForm.onsubmit = async event => {
        event.preventDefault();
        if (creating || !animeSelect.value) return;
        const form = new FormData(createForm);
        creating = true;
        search.disabled = animeSelect.disabled = submitButton.disabled = true;
        submitButton.textContent = 'Создаём…';
        try { await createWatchPartyFromAnime(form.get('anime'), form.get('room'), form.has('private')); }
        finally {
            creating = false;
            if (createForm.isConnected) {
                search.disabled = false;
                submitButton.textContent='Создать комнату';
                updateAnimeChoices();
            }
        }
    };
}

function createPartyLock() {
    const ns = 'http://www.w3.org/2000/svg';
    const lock = document.createElementNS(ns,'svg');
    const path = document.createElementNS(ns,'path');
    lock.setAttribute('viewBox','0 0 24 24');
    lock.setAttribute('aria-label','Приватная комната');
    lock.setAttribute('role','img');
    lock.setAttribute('fill','none');
    lock.setAttribute('stroke','currentColor');
    lock.setAttribute('stroke-width','1.6');
    path.setAttribute('d','M8 10V7a4 4 0 0 1 8 0v3m-9 0h10a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2Z');
    lock.append(path);
    return lock;
}

async function createWatchPartyFromAnime(animeId, name = '', privateRoom = false, episodeIndex = null, source = '', startPosition = 0) {
    if (!partySignedIn()) return;
    const generation = ++partyGeneration;
    const selectedAnime = animeList.find(anime => String(anime.id) === String(animeId));
    if (!selectedAnime) { alert('Выберите аниме из списка.'); return; }
    try { await ensureKomiAnimeDetails(selectedAnime); }
    catch (error) { alert('Не удалось загрузить серии: ' + error.message); return; }
    if (generation !== partyGeneration) return;
    const streamRows = window.KomiStreams ? await window.KomiStreams.read(_supabase,selectedAnime) : [];
    if (generation !== partyGeneration) return;
    const options = partyOptions(selectedAnime,streamRows);
    const episodeOptions = episodeIndex === null ? options : options.filter(item => item.episode === episodeIndex);
    const initial = episodeOptions.find(item => item.source === source) ||
        (source !== window.KomiStreams?.sourceName ? episodeOptions[0] : null);
    if (!initial) {
        alert('У этого аниме пока нет доступных источников для совместного просмотра.');
        return;
    }
    try {
        const room = await partyCall('create', null, {
            name: name.trim() || 'Совместный просмотр', animeId: String(animeId),
            private: privateRoom, episode: initial.episode, source: initial.source
        });
        // Transfer the exact paused position only when both viewers can control MP4/HLS.
        // Existing room-state RPC already enforces host ownership; no schema or RLS changes.
        const seconds = Number(startPosition);
        if (generation === partyGeneration && initial.synchronized && Number.isFinite(seconds) && seconds > 0) {
            const position = Math.max(0, Math.min(86400, seconds));
            try {
                await partyCall('state', room.id, {
                    episode: initial.episode, source: initial.source,
                    position, playing: false
                });
                room.position = position;
                room.playing = false;
                room.updated_at = new Date().toISOString();
            } catch (error) {
                // Never report that the seek was synchronized if the backend refused it.
                console.warn('Не удалось перенести момент просмотра в комнату:', error.message);
                alert('Комната создана, но позицию перенести не удалось. Просмотр начнётся с начала серии.');
            }
        }
        if (generation === partyGeneration) await enterParty(room);
        else await partyCall('close', room.id);
    } catch (error) { alert('Не удалось создать комнату: ' + error.message); }
}

async function joinWatchPartyRoom(id, reportError = null) {
    if (!partySignedIn()) return;
    const generation = ++partyGeneration;
    try {
        const room = await partyCall('read', id);
        if (generation === partyGeneration) await enterParty(room);
    } catch (error) {
        if (generation !== partyGeneration) return;
        if (reportError) reportError();
        else alert('Не удалось войти в комнату: ' + error.message);
    }
}

function resumeKomiPartyInvite(hasAccount) {
    const url = new URL(location.href);
    const storageKey = 'komi-pending-party-invite';
    let id = url.searchParams.get('party');
    try { id ||= sessionStorage.getItem(storageKey); } catch {}
    if (!/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(id || '')) return;
    if (!hasAccount) {
        try { sessionStorage.setItem(storageKey,id); } catch {}
        if (!document.getElementById('authModal')?.classList.contains('active')) partySignedIn();
        return;
    }
    try { sessionStorage.removeItem(storageKey); } catch {}
    url.searchParams.delete('party');
    history.replaceState(history.state,'',url.pathname+url.search+url.hash);
    void joinWatchPartyRoom(id, () => {
        komiStatusFeedback('Комната недоступна. Для частной комнаты нужно приглашение по нику.');
    });
}

async function partyQueueCall(roomId, action, options={}) {
    const {data,error}=await _supabase.rpc('komi_party_queue',{
        p_room_id:roomId,p_action:action,
        p_episode:options.episode??null,p_source:options.source??null,
        p_entry_id:options.entryId??null
    });
    if(error)throw error;
    return data;
}
async function partyPresenceCall(roomId, action='touch') {
    const {data,error}=await _supabase.rpc('komi_party_presence',{p_room_id:roomId,p_action:action});
    if(error)throw error;
    return Array.isArray(data)?data:[];
}

async function enterParty(room) {
    const generation = partyGeneration;
    const owner = currentUser?.authUserId;
    const isActive = () => partyGeneration === generation && partyRoom?.id === room.id && currentUser?.authUserId === owner;
    partyConnectionCleanup?.();
    clearTimeout(partyTimer);
    if (partyVisibilityListener) {
        document.removeEventListener('visibilitychange', partyVisibilityListener);
        partyVisibilityListener = null;
    }
    partyRoom = room;
    partyHeartbeat = 0;
    closeWatchModal();
    const host = room.host === currentUser.authUserId;
    const findTitle = () => animeList.find(item => String(item.id) === String(room.anime_id));
    if (!findTitle() && typeof komiCatalogLoadPending !== 'undefined' && komiCatalogLoadPending)
        await komiCatalogLoadPending.catch(() => {});
    if (!isActive()) return;
    const anime = findTitle();
    if (anime) {
        try { await ensureKomiAnimeDetails(anime); }
        catch (error) {
            // A stale details request must not close a newer room.
            if (!isActive()) return;
            await leaveWatchPartyRoom();
            alert('Не удалось загрузить серии для комнаты: ' + error.message);
            return;
        }
    }
    if (!isActive()) return;
    const streamRowsRequest = window.KomiStreams?.read(_supabase,anime);
    let initialMembers=[];
    try { initialMembers=await partyPresenceCall(room.id); }
    catch(error){
        if(!isActive())return;
        await leaveWatchPartyRoom();
        alert('Не удалось присоединиться: '+error.message);
        return;
    }
    if (!isActive()) return;
    const streamRows = await streamRowsRequest || [];
    if (!isActive()) return;
    const options = partyOptions(anime,streamRows);

    partyPanel(`
        <div class="komi-party-shell">
            <div class="komi-party-room-header" role="group" aria-label="Информация о комнате">
                <div class="komi-party-room-identity">
                    <div class="komi-party-kicker"><span id="partySyncBadge" class="komi-party-live" data-live="false" role="status">ОЖИДАНИЕ</span><span class="komi-party-role">${host ? 'ВЕДУЩИЙ' : 'ЗРИТЕЛЬ'}</span></div>
                    <h2 id="partyRoomTitle">${escapeFriendHtml(room.name)}</h2>
                    <p>${escapeFriendHtml(anime?.title || 'Аниме')} · совместный просмотр</p>
                    <details id="partyParticipants" aria-label="Участники Watch Party">
                        <summary><span class="komi-party-avatar-stack" aria-hidden="true"></span><span class="komi-party-count">Участники</span></summary>
                        <ul class="komi-party-member-list" aria-label="Участники комнаты"></ul>
                    </details>
                </div>
                <div class="komi-party-head-actions">
                    <button id="partyCopyInvite" type="button" class="komi-party-copy-invite" ${room.private ? 'aria-describedby="partyPrivateInviteNote"' : ''}>Пригласить</button>
                    <button class="komi-party-fullscreen-btn" type="button" data-komi-onclick="toggleKomiPartyFullscreen()" aria-pressed="false" aria-label="Развернуть просмотр на весь экран" title="На весь экран"><span>На весь экран</span></button>
                    <button class="modal-close" type="button" data-komi-onclick="leaveWatchPartyRoom()" aria-label="Закрыть комнату"></button>
                </div>
                <div id="partyInviteToast" class="komi-party-toast" role="status" aria-live="polite"></div>
                <input id="partyInviteLink" class="komi-party-manual-link" type="url" aria-label="Ссылка на комнату" readonly hidden>
                ${room.private ? '<p id="partyPrivateInviteNote">В частную комнату по ссылке могут войти участники, приглашённые по нику.</p>' : ''}
            </div>
            <div class="komi-party-room-layout">
                <section class="komi-party-screen-panel" aria-label="Видеоплеер совместного просмотра">
                    <div class="komi-party-video-frame" id="partyPlayerFrame"><div class="komi-party-reactions-overlay" id="partyReactionsOverlay" aria-hidden="true"></div><div id="komiPartyStream" hidden></div><video id="partyVideoElement" style="width:100%;height:100%" playsinline preload="metadata" ${host ? 'controls' : ''}></video><iframe id="partyEmbedElement" title="Внешний видеоплеер" aria-describedby="partySyncMode" sandbox="allow-scripts allow-same-origin allow-forms allow-presentation" allow="autoplay;fullscreen;picture-in-picture" allowfullscreen referrerpolicy="strict-origin-when-cross-origin" style="width:100%;height:100%;border:0;display:none"></iframe></div>
                    <p id="partyStatus" role="status"></p>
                    <p id="partySyncMode" class="komi-party-sync-notice" role="status" aria-live="polite"></p>
                    <div class="komi-party-source-panel">
                        ${host ? '<div class="komi-party-source-grid"><label for="partyEpisode">Серия<select id="partyEpisode"></select></label><label for="partyDubbing">Озвучка и источник<select id="partyDubbing"></select></label></div>' : '<button id="partyUnlock" class="btn-secondary" hidden>Разрешить воспроизведение</button>'}
                    </div>
                    <section class="komi-party-queue-panel" aria-label="Очередь Watch Party" style="padding:10px;border:1px solid #ffffff33;border-radius:12px;margin:12px 0">
                        <h3>Очередь серий</h3>
                        ${host ? '<button type="button" id="partyQueueAdd" class="btn-secondary">+ Добавить выбранную серию</button> <button type="button" id="partyQueueNext" class="btn-secondary" disabled>Следующая из очереди</button>' : ''}
                        <div id="partyQueueList" role="list" aria-live="polite"></div>
                    </section>
                </section>
                <section class="komi-party-social-panel" aria-label="Чат и реакции Watch Party">
                    <div class="komi-party-panel-heading"><h3>Чат комнаты</h3></div>
                    <div class="komi-party-chat-stream">
                        <div id="partyChatBox" class="party-chat-box" role="log" tabindex="0" aria-label="Сообщения в комнате"></div>
                        <button type="button" id="partyChatLatest" class="btn-secondary" hidden>К новым сообщениям ↓</button>
                    </div>
                    <form id="partyChat">
                        <textarea name="message" rows="2" maxlength="300" required placeholder="Написать сообщение…" aria-label="Новое сообщение"></textarea>
                        <button class="btn-secondary" type="submit" disabled>Отправить</button>
                    </form>
                    <div class="komi-party-chat-tools">
                        <div>
                            <p id="partyChatStatus" role="status"></p>
                            <div id="partyChatRecovery" hidden>
                                <span id="partyChatRecoveryNote" role="status"></span>
                                <button type="button" id="partyChatRestore" class="btn-secondary" aria-describedby="partyChatRecoveryNote">Вернуть неотправленный текст</button>
                            </div>
                        </div>
                        <small id="partyChatLength" aria-label="Число символов">0 / 300</small>
                    </div>
                    <div>
                        <p class="komi-party-reaction-title">Быстрые реакции</p>
                        <div id="partyReactions"></div>
                        <div id="partyPaidReactions" aria-label="Приобретённые наборы реакций"></div>
                    </div>
                    ${host ? `<div class="komi-party-invites">
                        <h4>Пригласить друга</h4>
                        <p>Выбери друга из Komi или введи его ник. Приглашённый увидит комнату в разделе Watch Party.</p>
                        <div id="partyFriendsList" class="komi-party-friends-list" role="group" aria-label="Друзья для приглашения">Загружаем друзей…</div>
                        <form id="partyInvite"><input name="username" required maxlength="48" placeholder="Ник пользователя Komi" aria-label="Ник пользователя"><button class="btn-secondary">Пригласить</button></form>
                    </div>` : ''}
                </section>
            </div>
        </div>
    `, true);
    const fallbackVideo = document.getElementById('partyVideoElement');
    const streamSurface = document.getElementById('komiPartyStream');
    let video = fallbackVideo;
    let streamPlayer = null;
    const roomTime = () => streamPlayer?.getCurrentTime() ?? video.currentTime;
    const pauseRoomVideo = () => streamPlayer ? streamPlayer.pause({silent:true}) : video.pause();
    const seekRoomVideo = (time) => {
        if (streamPlayer) streamPlayer.seekTo(time,{silent:true});
        else video.currentTime = time;
    };
    async function playRoomVideo() {
        if (streamPlayer) return (await streamPlayer.play({silent:true})) === true;
        try { await video.play(); return true; }
        catch { return false; }
    }
    function clearRoomStream() {
        window.KomiStreams?.unmount(streamSurface);
        streamSurface.hidden = true;
        streamPlayer = null;
        video = fallbackVideo;
    }
    const embed = document.getElementById('partyEmbedElement');
    const playerFrame = document.getElementById('partyPlayerFrame');
    const status = document.getElementById('partyStatus');
    const syncMode = document.getElementById('partySyncMode');
    const syncBadge = document.getElementById('partySyncBadge');
    function paintSync(mode) {
        const text = {
            full:'LIVE SYNC', limited:'ВНЕШНИЙ ПЛЕЕР', missing:'ОЖИДАНИЕ',
            loading:'ЗАГРУЗКА', failed:'ВИДЕО НЕДОСТУПНО', offline:'НЕТ СВЯЗИ'
        }[mode];
        if (syncBadge.textContent !== text) syncBadge.textContent = text;
        syncBadge.dataset.live = String(mode === 'full');
    }
    const inviteButton = document.getElementById('partyCopyInvite');
    const fullscreen = document.querySelector('#watchPartyModal .komi-party-fullscreen-btn');
    const closeRoom = document.querySelector('#watchPartyModal .komi-party-room-header .modal-close');
    if (window.KomiPlayerUX?.playerIcon) {
        inviteButton.prepend(KomiPlayerUX.playerIcon('M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7.1-7.1l-1.7 1.7m2.3 5.9a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7.1 7.1l1.7-1.7'));
        fullscreen.prepend(KomiPlayerUX.playerIcon('M8 3H5a2 2 0 0 0-2 2v3m13-5h3a2 2 0 0 1 2 2v3m0 8v3a2 2 0 0 1-2 2h-3m-8 0H5a2 2 0 0 1-2-2v-3'));
        closeRoom.append(KomiPlayerUX.playerIcon('m18 6-12 12M6 6l12 12'));
    }
    const inviteToast = document.getElementById('partyInviteToast');
    const manualLink = document.getElementById('partyInviteLink');
    let toastTimer;
    function toast(text) {
        clearTimeout(toastTimer);
        inviteToast.textContent = text;
        toastTimer = setTimeout(() => { inviteToast.textContent = ''; },3000);
    }
    inviteButton.addEventListener('click', async () => {
        const url = new URL('/',location.origin);
        url.searchParams.set('party',room.id);
        try {
            await navigator.clipboard.writeText(url.href);
            if (!isActive()) return;
            manualLink.hidden = true;
            toast('Ссылка скопирована!');
        } catch {
            if (!isActive()) return;
            manualLink.value = url.href;
            manualLink.hidden = false;
            manualLink.focus({preventScroll:true});
            manualLink.select();
            toast('Скопируйте ссылку из поля.');
        }
    });
    const unlock = document.getElementById('partyUnlock');
    const select = document.getElementById('partyEpisode');
    const dubbing = document.getElementById('partyDubbing');
    const selectedOption = () => {
        const value = dubbing?.value;
        return value ? options[Number(value)] : null;
    };
    function setRoomControls(option) {
        if (!select || !dubbing || !option) return;
        select.value = String(option.episode);
        if (dubbing.dataset.episode !== select.value) {
            dubbing.replaceChildren(...options.flatMap((item,index) =>
                item.episode === option.episode ? [new Option(item.source + (item.synchronized ? '' : ' · внешний плеер'),String(index))] : []));
            dubbing.dataset.episode = select.value;
        }
        dubbing.value=String(options.indexOf(option));
    }
    const chatBox = document.getElementById('partyChatBox');
    const chatForm = document.getElementById('partyChat');
    const chatField = chatForm.elements.message;
    partyViewportCleanup = useVisualViewportHeight(document.getElementById('watchPartyModal'), chatField, chatBox);
    const chatButton = chatForm.querySelector('button[type="submit"]');
    const chatStatus = document.getElementById('partyChatStatus');
    const chatLength = document.getElementById('partyChatLength');
    const chatRecovery = document.getElementById('partyChatRecovery');
    const chatRecoveryNote = document.getElementById('partyChatRecoveryNote');
    const chatRestore = document.getElementById('partyChatRestore');
    const chatLatest = document.getElementById('partyChatLatest');
    const memberList=document.getElementById('partyParticipants');
    const avatarStack=memberList.querySelector('.komi-party-avatar-stack');
    const memberCount=memberList.querySelector('.komi-party-count');
    const memberNames=memberList.querySelector('.komi-party-member-list');
    const queueList=document.getElementById('partyQueueList');
    let lastQueueRefresh=0,lastPresenceRefresh=performance.now(),presencePending=false;
    let membersSignature = '';
    const memberAvatars = new Map();
    const hasAvatar = member => komiSafeAvatarUrl(member.avatarUrl || member.avatar_url || memberAvatars.get(member.username));
    async function loadMemberAvatars(members) {
        const names = [...new Set(members.filter(member => typeof member.username === 'string' &&
            !hasAvatar(member) && !memberAvatars.has(member.username)).map(member => member.username))];
        if (!names.length) return;
        for (const name of names) memberAvatars.set(name,null);
        try {
            const {data,error} = await _supabase.from('komi_profiles').select('username,avatar_url').in('username',names);
            if (!error && isActive())
                for (const profile of data || []) memberAvatars.set(profile.username,profile.avatar_url);
        } catch { /* Initials remain visible when a profile is unavailable. */ }
        if (!isActive()) return;
        for (const avatar of memberList.querySelectorAll('[data-username]'))
            showMemberAvatar(avatar,komiSafeAvatarUrl(memberAvatars.get(avatar.dataset.username)));
    }
    function showMemberAvatar(avatar, url) {
        if (!url || avatar.querySelector('img')) return;
        const image = document.createElement('img');
        image.alt = '';
        image.referrerPolicy = 'no-referrer';
        image.addEventListener('error', () => image.remove(), {once:true});
        image.src = url;
        avatar.append(image);
    }
    function showMembers(members){
        if(!isActive()||!memberList)return;
        const count=members.length;
        const cap=Number(room.max_participants)||0;
        const roster=[...members].sort((a,b)=>Number(Boolean(b.host))-Number(Boolean(a.host))).slice(0,20);
        const signature = JSON.stringify([count,cap,roster]);
        if (signature === membersSignature) return;
        membersSignature = signature;
        avatarStack.replaceChildren();
        memberNames.replaceChildren();
        memberCount.textContent='Участники: '+count+(cap?' / '+cap:'');
        const stack=roster.slice(0,5);
        for (const [index,member] of roster.entries()) {
            const name=komiVisibleUsername(member.username || 'Участник',{displayName:member.displayName || member.display_name});
            const label=document.createElement('li');
            const memberName=document.createElement('span');
            memberName.textContent=name;
            const role=document.createElement('small');
            role.className='komi-party-member-role';
            role.dataset.host=String(Boolean(member.host));
            role.textContent=member.host?'ведущий':'зритель';
            label.append(memberName,role);
            memberNames.append(label);
            if (index>=stack.length) continue;
            const avatar=document.createElement('span');
            avatar.className='komi-party-member-avatar';
            avatar.title=name+' · '+role.textContent;
            if (member.username) avatar.dataset.username=member.username;
            avatar.textContent=Array.from(name)[0]?.toUpperCase() || 'K';
            showMemberAvatar(avatar,hasAvatar(member));
            avatarStack.append(avatar);
        }
        if (count>stack.length) {
            const overflow=document.createElement('span');
            overflow.className='komi-party-member-avatar komi-party-stack-overflow';
            overflow.textContent='+'+(count-stack.length);
            avatarStack.append(overflow);
        }
        if (!count) {
            const empty=document.createElement('li');
            empty.textContent='Список участников пока пуст.';
            memberNames.append(empty);
        }
        void loadMemberAvatars(stack);
    }
    showMembers(initialMembers);
    async function refreshQueue(){
        if(!isActive())return;
        const data=await partyQueueCall(room.id,'read');
        if(!isActive()||!queueList)return;
        queueList.replaceChildren();
        const items=Array.isArray(data?.items)?data.items:[];
        const nextButton = document.getElementById('partyQueueNext');
        if(nextButton) nextButton.disabled = !items.length;
        if(!items.length){const empty=document.createElement('small');empty.textContent='Очередь пуста';queueList.append(empty);}
        for(const item of items.slice(0,30)){
            const row=document.createElement('div');
            row.setAttribute('role','listitem');
            row.style.cssText='display:flex;align-items:center;gap:8px;margin-top:6px';
            const label=document.createElement('span');
            const queued = options.find(option=>option.episode===Number(item.episode)&&option.source===item.source);
            const episodeLabel = queued ? 'Сезон '+queued.season+' · Серия '+queued.number : 'Серия '+(Number(item.episode)+1);
            label.textContent=episodeLabel+' · '+String(item.source||'').slice(0,120);
            row.append(label);
            if(host){
                const remove=document.createElement('button');
                remove.type='button';remove.className='btn-secondary';remove.textContent='× Убрать';
                remove.addEventListener('click',async()=>{
                    try{await partyQueueCall(room.id,'remove',{entryId:Number(item.id)});await refreshQueue();}
                    catch(error){status.textContent='Очередь: '+error.message;}
                });
                row.append(remove);
            }
            queueList.append(row);
        }
        lastQueueRefresh=performance.now();
    }
    if(host){
        document.getElementById('partyQueueAdd')?.addEventListener('click',async()=>{
            const selected=selectedOption();
            if(!selected)return;
            try{await partyQueueCall(room.id,'add',{episode:selected.episode,source:selected.source});await refreshQueue();}
            catch(error){status.textContent='Очередь: '+error.message;}
        });
        document.getElementById('partyQueueNext')?.addEventListener('click',async()=>{
            try{
                await partyQueueCall(room.id,'next');
                const state=await partyCall('read',room.id);
                if(isActive()){partyRoom=state;applyState(state);await refreshQueue();}
            }catch(error){status.textContent='Очередь: '+error.message;}
        });
    }
    void refreshQueue().catch(error=>{if(isActive())status.textContent='Очередь: '+error.message;});
    let lastMessages = '';
    let renderedChat = [];
    let chatRevision = 0;
    let chatWrites = 0;
    let chatWritesOverlap = false;
    let chatSending = false;
    let chatEditRevision = 0;
    let chatComposing = false;
    const failedDrafts = [];
    const nearChatEnd = () => chatBox.scrollHeight-chatBox.scrollTop-chatBox.clientHeight<36;
    chatLatest.addEventListener('click',()=>{
        chatBox.scrollTop=chatBox.scrollHeight;
        chatLatest.hidden=true;
        chatBox.focus({preventScroll:true});
    });
    chatBox.addEventListener('scroll',()=>{if(nearChatEnd())chatLatest.hidden=true;});
    const seenReactionEvents=new Set((Array.isArray(room.messages)?room.messages:[]).filter(m=>m?.kind==='reaction').map(m=>m.event_id).filter(Boolean));
    const reactionsOverlay=document.getElementById('partyReactionsOverlay');
    const quickReactions = new Map([['🔥','Класс'],['😂','Смешно'],['😱','Удивительно'],['❤️','Нравится'],['😭','До слёз']]);
    let renderedFirstChat = false;
    function animateReaction(message){
        if(!isActive()||!reactionsOverlay||document.hidden)return;
        if(reactionsOverlay.children.length>=10)reactionsOverlay.firstElementChild.remove();
        const token=document.createElement('span');
        token.className='komi-party-reaction-float';
        token.textContent=String(message.text||'✨').split(/\s/u,1)[0];
        token.style.setProperty('--party-reaction-offset',Math.round(Math.random()*50)+'px');
        token.addEventListener('animationend',()=>token.remove(),{once:true});
        reactionsOverlay.append(token);
        setTimeout(()=>token.remove(),1800);
    }
    function showMessages(messages = []) {
        messages = Array.isArray(messages) ? messages : [];
        const serialized = JSON.stringify(messages);
        if (serialized === lastMessages) return;
        lastMessages = serialized;
        for(const message of messages){
            if(message?.kind!=='reaction'||!message.event_id||seenReactionEvents.has(message.event_id))continue;
            seenReactionEvents.add(message.event_id);
            animateReaction(message);
        }
        if(seenReactionEvents.size>150){
            const recent=messages.filter(m=>m?.kind==='reaction').map(m=>m.event_id).filter(Boolean);
            seenReactionEvents.clear();for(const id of recent)seenReactionEvents.add(id);
        }
        const chat = messages.filter(message=>message && typeof message.text==='string').slice(-50);
        const keys = chat.map(message=>JSON.stringify([message.author,message.text,message.kind,message.event_id]));
        let retained = Math.min(renderedChat.length,keys.length);
        while(retained && !renderedChat.slice(-retained).every((key,i)=>key===keys[i])) retained--;
        const atBottom=nearChatEnd();
        const previousTop=chatBox.scrollTop;
        const oldNodes=Array.from(chatBox.querySelectorAll('.komi-party-chat-message'));
        const anchor=oldNodes.findIndex(node=>node.getBoundingClientRect().bottom>chatBox.getBoundingClientRect().top);
        const anchorTop=anchor>=0 ? oldNodes[anchor].getBoundingClientRect().top-chatBox.getBoundingClientRect().top : 0;
        const dropped=renderedChat.length-retained;
        // In the usual append case, keep old message nodes for reading position and screen readers.
        if (!renderedChat.length) chatBox.replaceChildren();
        else if (dropped) oldNodes.slice(0,dropped).forEach(node=>node.remove());
        for(let i=retained;i<chat.length;i++){
            const message=chat[i];
            const author=String(message.author || 'Участник');
            if(renderedFirstChat && message.kind !== 'reaction' && quickReactions.has(message.text) &&
                author !== currentUser?.username) animateReaction(message);
            const line=document.createElement('div');
            line.className='komi-party-chat-message';
            if(message.kind==='reaction')line.classList.add('komi-party-chat-reaction');
            const name=document.createElement('strong');
            name.textContent=komiVisibleUsername(author,userProfiles[author]);
            const body=document.createElement('p');
            body.textContent=message.text;
            line.append(name,body);
            chatBox.append(line);
        }
        if (!chat.length) {
            const empty=document.createElement('p');
            empty.className='komi-party-chat-empty';
            empty.textContent='Пока тихо. Напишите первое сообщение.';
            chatBox.replaceChildren(empty);
        }
        if(atBottom)chatBox.scrollTop=chatBox.scrollHeight;
        else if(anchor>=dropped && oldNodes[anchor]?.isConnected) {
            chatBox.scrollTop += oldNodes[anchor].getBoundingClientRect().top-chatBox.getBoundingClientRect().top-anchorTop;
        } else chatBox.scrollTop=previousTop;
        if(!atBottom && keys.length>retained)chatLatest.hidden=false;
        renderedChat=keys;
        renderedFirstChat=true;
    }
    function updateChatComposer(){
        chatLength.textContent=chatField.value.length+' / '+chatField.maxLength;
        chatButton.disabled=chatSending || chatComposing || !chatField.value.trim();
        chatButton.textContent=chatSending?'Отправляем…':'Отправить';
        chatRecovery.hidden=!failedDrafts.length;
        chatRestore.disabled=chatSending || chatComposing || !!chatField.value;
        const recoveryNote = !failedDrafts.length ? '' : (failedDrafts.length===1
            ? 'Неотправленный текст сохранён.' : 'Сохранено неотправленных: '+failedDrafts.length+'.')
            +(chatField.value ? ' Его можно вернуть, когда поле будет пустым.' : '');
        if(chatRecoveryNote.textContent!==recoveryNote)chatRecoveryNote.textContent=recoveryNote;
    }
    chatField.addEventListener('input',()=>{
        chatEditRevision++;
        updateChatComposer();
    });
    // Some engines report Enter with isComposing=false during an active IME edit.
    chatField.addEventListener('compositionstart',()=>{
        chatComposing=true;
        chatEditRevision++;
        updateChatComposer();
    });
    chatField.addEventListener('compositionend',()=>{
        chatComposing=false;
        chatEditRevision++;
        updateChatComposer();
    });
    chatField.addEventListener('blur',()=>{
        if(!chatComposing)return;
        chatComposing=false;
        updateChatComposer();
    });
    // Keep the textarea focused while still letting the native click submit.
    // Keyboard activation of the button is unaffected.
    const keepChatFocus = event => {
        if (event.button === 0 && document.activeElement === chatField) event.preventDefault();
    };
    chatButton.addEventListener('pointerdown',keepChatFocus);
    chatButton.addEventListener('mousedown',keepChatFocus);
    chatRestore.addEventListener('pointerdown',keepChatFocus);
    chatRestore.addEventListener('mousedown',keepChatFocus);
    chatRestore.addEventListener('click',()=>{
        if(!failedDrafts.length || chatSending || chatComposing || chatField.value)return;
        chatField.value=failedDrafts.shift();
        chatEditRevision++;
        chatStatus.textContent='';
        if(document.activeElement!==chatField)chatField.focus({preventScroll:true});
        updateChatComposer();
    });
    chatField.addEventListener('keydown',event=>{
        if(event.key!=='Enter'||event.shiftKey||chatComposing||event.isComposing||event.keyCode===229)return;
        event.preventDefault();
        if(!chatSending && chatField.value.trim())chatForm.requestSubmit();
    });
    function beginChatWrite(){
        // Polls started before this write cannot confirm the chat, even if it times out.
        chatRevision++;
        if(chatWrites++===0)chatWritesOverlap=false;
        else chatWritesOverlap=true;
    }
    function confirmChatWrite(updated){
        if(!Array.isArray(updated?.messages))throw Error('Missing chat confirmation');
        // Overlapping RPCs can return snapshots in a different order than they committed.
        // Keep the existing chat and let the first post-batch poll reconcile it.
        if(!chatWritesOverlap)showMessages(updated.messages);
    }
    function endChatWrite(){chatWrites--;}
    async function postMessage(message) {
        if(!isActive())return false;
        beginChatWrite();
        try {
            const updated=await partyCall('chat',room.id,{message});
            if(!isActive())return false;
            confirmChatWrite(updated);
            return true;
        } catch {
            if(isActive())chatStatus.textContent='Не удалось отправить. Попробуйте ещё раз.';
            return false;
        } finally {endChatWrite();}
    }
    chatForm.onsubmit=async event=>{
        event.preventDefault();
        const draft=chatField.value;
        const message=draft.trim();
        if(!message||chatSending||chatComposing)return;
        if(navigator.onLine===false){
            chatStatus.textContent='Нет связи. Черновик сохранён.';
            return;
        }
        const editAtSubmit = chatEditRevision;
        chatSending=true;
        chatStatus.textContent='';
        chatField.value='';
        // Do this during the user gesture: a later async callback cannot reopen
        // the virtual keyboard reliably and must not steal focus.
        if(document.activeElement!==chatField)chatField.focus({preventScroll:true});
        updateChatComposer();
        try{
            const sent=await postMessage(message);
            if(!sent && isActive()) {
                if(!chatComposing && chatEditRevision===editAtSubmit && !chatField.value) chatField.value=draft;
                else {
                    failedDrafts.push(draft);
                    chatStatus.textContent='';
                }
            }
        }finally{
            chatSending=false;
            if(isActive())updateChatComposer();
        }
    };
    updateChatComposer();
    for (const [reaction,label] of quickReactions) {
        const button = document.createElement('button');
        button.className = 'party-react-btn';
        button.textContent = reaction;
        button.setAttribute('aria-label',label);
        button.title = label;
        button.type='button';
        button.onclick=async()=>{
            if(button.disabled)return;
            button.disabled=true;
            chatStatus.textContent='';
            animateReaction({text:reaction});
            try{await postMessage(reaction);}finally{button.disabled=false;}
        };
        document.getElementById('partyReactions').append(button);
    }
    const paidContainer=document.getElementById('partyPaidReactions');
    async function loadPaidReactions(){
        if(!paidContainer||!_supabase)return;
        const uid=currentUser?.authUserId;
        const {data,error}=await _supabase.rpc('komi_premium_store',{p_action:'read',p_item:null});
        if(error||!isActive()||currentUser?.authUserId!==uid)return;
        const owned=new Set(data?.owned||[]);
        const packs=(window.KomiShopCatalog?.items||[]).filter(item=>item.type==='reaction'&&(owned.has(item.id)||window.KomiShopCatalog?.isOnSale?.(item.id)));
        paidContainer.replaceChildren();
        const heading=document.createElement('p');
        heading.className='komi-party-reaction-title';
        heading.textContent='Наборы реакций AniCoin';
        paidContainer.append(heading);
        for(const pack of packs){
            const row=document.createElement('div');row.className='komi-party-paid-pack';
            const text=document.createElement('small');
            text.textContent=pack.label+(owned.has(pack.id)?' · куплено':' · в магазине AniCoin');
            row.append(text);
            for(const reaction of pack.reactions){
                const button=document.createElement('button');
                button.type='button';button.className='party-react-btn komi-party-paid-reaction';
                button.textContent=reaction.emoji+' '+reaction.label;
                button.disabled=!owned.has(pack.id);
                button.title=owned.has(pack.id)?'Отправить реакцию всем участникам':'Сначала приобрети набор в магазине AniCoin';
                button.addEventListener('click',async()=>{
                    if(!isActive()||button.disabled)return;
                    button.disabled=true;
                    beginChatWrite();
                    try{
                        const response=await _supabase.rpc('komi_shop_reaction',{p_room:room.id,p_reaction:reaction.id});
                        if(response.error)throw response.error;
                        if(isActive())confirmChatWrite(response.data);
                    }catch(error){if(isActive())status.textContent='Реакция: '+(error?.message||'Недоступна');}
                    finally{endChatWrite();if(isActive())button.disabled=false;}
                });
                row.append(button);
            }
            paidContainer.append(row);
        }
    }
    void loadPaidReactions();
    showMessages(room.messages || []);
    let loadedOption;
    let sampleAt = performance.now();
    let sampling = false;
    let switchingSource = false;
    let latestState = room;
    let mediaReady = false;
    let mediaFailed = false;
    let roomOnline = navigator.onLine!==false;

    function refreshSyncBadge() {
        if (!isActive()) return;
        const mode = !roomOnline ? 'offline'
            : !loadedOption ? 'missing'
            : !loadedOption.synchronized ? 'limited'
            : mediaFailed ? 'failed'
            : mediaReady ? 'full' : 'loading';
        paintSync(mode);
        const notice = {
            full:'Полная синхронизация: воспроизведение, пауза, перемотка и серия (MP4/HLS).',
            limited:'Ограниченная синхронизация: только серия и озвучка. Запуск, пауза и перемотка внешнего плеера не синхронизируются.',
            missing:'Источник недоступен: синхронизация этой серии невозможна.',
            loading:'Готовим встроенный плеер. Синхронизация начнётся после загрузки видео.',
            failed:'Не удалось загрузить встроенное видео. Ведущий может выбрать другой источник.',
            offline:'Нет связи с комнатой. Синхронизация временно приостановлена.'
        }[mode];
        if (syncMode.textContent !== notice) syncMode.textContent = notice;
    }

    function markMediaError(option) {
        if (!isActive() || !option || loadedOption !== option || !option.synchronized) return;
        mediaReady = false;
        mediaFailed = true;
        switchingSource = false;
        refreshSyncBadge();
    }

    function applyState(state) {
        latestState = state;
        const option = options.find(item => item.episode === state.episode && item.source === state.source);
        playerFrame.classList.toggle('komi-external-playback-frame', option?.kind === 'iframe');
        if (!option) {
            status.textContent = 'Этот источник отсутствует в вашем каталоге.';
            loadedOption = null;
            mediaReady = mediaFailed = false;
            clearRoomStream();
            disposeKomiMedia(fallbackVideo);
            embed.removeAttribute('src');
            syncMode.dataset.mode = 'missing';
            refreshSyncBadge();
            return;
        }
        syncMode.dataset.mode = option.synchronized ? 'full' : 'limited';
        if (loadedOption !== option) {
            switchingSource = true;
            loadedOption = option;
            mediaReady = mediaFailed = false;
            const external = option.kind === 'iframe';
            clearRoomStream();
            disposeKomiMedia(fallbackVideo);
            fallbackVideo.style.display = external || option.streamEpisode ? 'none' : 'block';
            embed.style.display = external ? 'block' : 'none';
            if (external) {
                embed.src = option.url;
            } else {
                embed.removeAttribute('src');
                if (option.streamEpisode) {
                    const streams = window.KomiStreams;
                    void streams.load().then(module => {
                        if (!isActive() || loadedOption !== option) return;
                        if (!module.hasSource(option.streamEpisode)) throw Error('Invalid stream source');
                        streamSurface.hidden = false;
                        streamPlayer = streams.mount(module,streamSurface,{
                            episode:option.streamEpisode, title:'Видеоплеер Watch Party',
                            locked:!host, lockSpeed:true, restoreSeparateVoice:false,
                            onPlay:publishRoomVideo, onPause:publishRoomVideo, onSeek:publishRoomVideo,
                            onVideo(target) { video = target; bindRoomVideo(target,true); },
                            onError:() => markMediaError(option)
                        });
                    }).catch(() => {
                        if (!isActive() || loadedOption !== option) return;
                        clearRoomStream();
                        fallbackVideo.style.display = 'block';
                        attachKomiMedia(fallbackVideo, option.url, () => markMediaError(option));
                    });
                } else attachKomiMedia(fallbackVideo, option.url, () => markMediaError(option));
            }
            if (external) switchingSource = false;
        }
        refreshSyncBadge();
        if (option.kind === 'iframe') {
            if (unlock) unlock.hidden = true;
            setRoomControls(option);
            return;
        }
        setRoomControls(option);
        if (host || !mediaReady || video.readyState < 1) return;
        const elapsed = state.playing ? Math.max(0, Date.parse(state.server_now) - Date.parse(state.changed_at) + performance.now() - sampleAt) / 1000 : 0;
        const desired = Math.min(video.duration || Infinity, Number(state.position) + elapsed);
        // Ignore network jitter during playback; correct only meaningful drift.
        // Paused rooms use a slightly tighter bound for repeatable seeks.
        if (Number.isFinite(desired) && Math.abs(roomTime() - desired) > (state.playing ? 1.75 : 0.5))
            seekRoomVideo(desired);
        if (!state.playing) {
            pauseRoomVideo();
            unlock.hidden = true;
        } else if (video.paused) {
            void playRoomVideo().then(played => {
                if (isActive() && loadedOption === option) unlock.hidden = played;
            });
        }
    }

    const writer = KomiPlayerCore.createWriter(async ({option, position, playing, sampledAt}) => {
            if (!isActive()) return;
            const elapsed = playing ? (performance.now() - sampledAt) / 1000 : 0;
            await partyCall('state', room.id, { episode: option.episode, source: option.source, position: position + elapsed, playing });
            if (!isActive()) return;
            roomOnline = true;
            refreshSyncBadge();
            status.textContent = '';
        }, error => {
            if (!isActive()) return;
            roomOnline = false;
            refreshSyncBadge();
            status.textContent = 'Синхронизация: ' + error.message;
        });
    function publish(option, position, playing) {
        partyWrites = writer.enqueue(room.id, {option, position, playing, sampledAt: performance.now()});
    }

    async function poll() {
        if (!isActive() || sampling) return;
        sampling = true;
        try {
            if(navigator.onLine===false) return;
            const heartbeat = host && (!partyHeartbeat || performance.now() - partyHeartbeat > 15000);
            if (heartbeat && loadedOption?.kind === 'video' && !switchingSource && video.readyState >= 1) {
                publish(loadedOption, roomTime(), !video.paused && !video.ended && video.readyState >= 3);
                await partyWrites;
            }
            const requestAt = performance.now();
            const messageRevisionAtRead = chatRevision;
            const mayApplyMessages = chatWrites === 0;
            const state = await partyCall(heartbeat ? 'heartbeat' : 'read', room.id);
            if (!isActive() || navigator.onLine===false) return;
            roomOnline = true;
            status.textContent = '';
            if(chatStatus.textContent==='Нет связи. Черновик сохранён.')chatStatus.textContent='';
            if(mayApplyMessages && chatWrites===0 && messageRevisionAtRead===chatRevision && Array.isArray(state.messages))showMessages(state.messages);
            if (host) refreshSyncBadge();
            if (!host) {
                partyRoom = state;
                sampleAt = (requestAt + performance.now()) / 2;
                applyState(state);
            }
            if (heartbeat) partyHeartbeat = performance.now();
            if (!presencePending && performance.now()-lastPresenceRefresh>12000) {
                lastPresenceRefresh=performance.now();
                presencePending=true;
                // Member avatars are optional; a slow or failed refresh must not interrupt playback.
                void partyPresenceCall(room.id).then(members=>{
                    if(isActive())showMembers(members);
                }).catch(error=>{
                    if(isActive())console.warn('Komi Party presence:',error?.message||String(error));
                }).finally(()=>{presencePending=false;});
            }
            if (performance.now()-lastQueueRefresh>12000) {
                try{await refreshQueue();}catch(error){
                    if(isActive())console.warn('Komi Party queue:',error?.message||String(error));
                }
            }
        } catch (error) {
            if (!isActive()) return;
            roomOnline = false;
            refreshSyncBadge();
            status.textContent = 'Связь с комнатой: ' + error.message;
            if (!host && loadedOption?.kind !== 'iframe') pauseRoomVideo();
        } finally {
            sampling = false;
            if (isActive()) partyTimer = setTimeout(poll, host ? 3000 : 900);
        }
    }

    function onMediaReady() {
        if (!isActive() || loadedOption?.kind !== 'video' || video.readyState < 1) return false;
        mediaReady = true;
        mediaFailed = false;
        switchingSource = false;
        refreshSyncBadge();
        return true;
    }
    function publishRoomVideo(event) {
        if (!host || !isActive() || switchingSource || loadedOption?.kind !== 'video' || video.readyState < 1) return;
        publish(loadedOption,roomTime(),!video.paused && !video.ended && event !== 'waiting' && video.readyState >= 3);
    }
    function bindRoomVideo(target, custom = false) {
        target.onerror = () => { if (target === video) markMediaError(loadedOption); };
        target.onloadedmetadata = () => {
            if (target !== video || !onMediaReady()) return;
            if (!host) { applyState(latestState); return; }
            const initialPosition = Math.min(Number(latestState.position) || 0, video.duration || Infinity);
            if (initialPosition > 0) seekRoomVideo(initialPosition);
            publish(loadedOption,initialPosition,false);
        };
        if (host) {
            const events = custom ? ['playing','waiting','ended'] : ['playing','pause','seeked','waiting','ended'];
            for (const event of events) target.addEventListener(event, () => {
                if (target === video) publishRoomVideo(event);
            });
        }
    }
    bindRoomVideo(fallbackVideo);
    if (host) {
        const episodes = new Map();
        for (const option of options) if (!episodes.has(option.episode)) episodes.set(option.episode,option);
        select.replaceChildren(...Array.from(episodes.values(), option =>
            new Option('Сезон '+option.season+' · Серия '+option.number,String(option.episode))));
        const chooseOption = option => {
            if (!option || option === loadedOption) return;
            applyState({episode: option.episode, source: option.source, playing: false, position: 0});
            publish(option, 0, false);
        };
        select.onchange = () => {
            const next = options.filter(option=>option.episode === Number(select.value));
            chooseOption(next.find(option=>option.source===loadedOption?.source)||next[0]);
        };
        dubbing.onchange = () => chooseOption(selectedOption());
        const friendList = document.getElementById('partyFriendsList');
        if (friendList && currentUser?.authUserId) {
            // Only confirmed Supabase friendships; legacy local friend names are not trusted.
            (async () => {
                const owner = currentUser.authUserId;
                try {
                    const {data:links,error:linkError} = await _supabase.from('komi_friendships')
                        .select('user_a,user_b');
                    if (linkError) throw linkError;
                    const ids = [...new Set((links || [])
                        .filter(link => link.user_a === owner || link.user_b === owner)
                        .map(link => link.user_a === owner ? link.user_b : link.user_a))];
                    const response = ids.length
                        ? await _supabase.from('komi_profiles').select('user_id,username,display_name,avatar_url').in('user_id',ids)
                        : {data:[],error:null};
                    if (response.error) throw response.error;
                    if (!isActive() || owner !== currentUser?.authUserId || !friendList.isConnected) return;
                    friendList.replaceChildren();
                    if (!response.data?.length) {
                        friendList.textContent = 'Пока нет подтверждённых друзей. Можно пригласить по нику ниже.';
                    }
                    for (const profile of response.data || []) {
                        if (!profile.username) continue;
                        const displayName = komiVisibleUsername(profile.username,{displayName:profile.display_name});
                        const row = document.createElement('div');
                        row.className = 'komi-party-friend-row';
                        const avatar = document.createElement('span');
                        avatar.className = 'komi-party-friend-avatar';
                        if (profile.avatar_url && /^https:\/\//i.test(profile.avatar_url)) {
                            const image = document.createElement('img');
                            image.alt = '';
                            image.loading = 'lazy';
                            image.src = profile.avatar_url;
                            avatar.append(image);
                        } else avatar.textContent = (Array.from(displayName)[0] || 'K').toUpperCase();
                        const identity = document.createElement('div');
                        identity.className = 'komi-party-friend-identity';
                        const name = document.createElement('strong');
                        name.textContent = displayName;
                        identity.append(name);
                        if (profile.username !== displayName && komiVisibleUsername(profile.username) === profile.username) {
                            const username = document.createElement('small');
                            username.textContent = '@' + profile.username;
                            identity.append(username);
                        }
                        const button = document.createElement('button');
                        button.type = 'button';
                        button.className = 'komi-party-friend-invite';
                        button.textContent = 'Пригласить';
                        button.addEventListener('click', async () => {
                            if (!isActive() || button.disabled) return;
                            button.disabled = true;
                            try {
                                await partyCall('invite', room.id, {username:profile.username});
                                if (!isActive()) return;
                                button.textContent = 'Приглашён';
                                status.textContent = 'Приглашение для ' + displayName + ' создано.';
                            } catch (error) {
                                button.disabled = false;
                                status.textContent = 'Приглашение: ' + error.message;
                            }
                        });
                        row.append(avatar,identity,button);
                        friendList.append(row);
                    }
                } catch (error) {
                    if (isActive() && friendList.isConnected) friendList.textContent = 'Не удалось загрузить друзей: ' + error.message;
                }
            })();
        }
        const invite = document.getElementById('partyInvite');
        if (invite) invite.onsubmit = async event => {
            event.preventDefault();
            try {
                await partyCall('invite', room.id, { username: invite.elements.username.value.trim() });
                status.textContent = 'Приглашение отправлено. Друг увидит комнату в разделе Watch Party.';
                invite.reset();
            } catch (error) { status.textContent = error.message; }
        };
    } else {
        unlock.onclick = () => { if (isActive()) applyState(partyRoom); };
    }
    applyState(room);
    // Background tabs are throttled by browsers: refetch the authoritative room
    // immediately when the viewer returns, instead of waiting for the next timer.
    partyVisibilityListener = () => {
        if (document.hidden || !isActive() || sampling) return;
        clearTimeout(partyTimer);
        void poll();
    };
    document.addEventListener('visibilitychange', partyVisibilityListener);
    const reconnect = () => {
        if (!isActive() || sampling) return;
        clearTimeout(partyTimer);
        void poll();
    };
    const markOffline = () => {
        if (!isActive()) return;
        roomOnline = false;
        refreshSyncBadge();
        if (!host && loadedOption?.kind !== 'iframe') pauseRoomVideo();
    };
    window.addEventListener('online', reconnect);
    window.addEventListener('offline', markOffline);
    partyConnectionCleanup = () => {
        clearRoomStream();
        window.removeEventListener('online', reconnect);
        window.removeEventListener('offline', markOffline);
        partyConnectionCleanup = null;
    };
    poll();
}

function leaveWatchPartyRoom() {
    ++partyGeneration;
    partyConnectionCleanup?.();
    partyViewportCleanup?.();
    partyViewportCleanup = null;
    clearTimeout(partyTimer);
    if (partyVisibilityListener) {
        document.removeEventListener('visibilitychange', partyVisibilityListener);
        partyVisibilityListener = null;
    }
    const room = partyRoom;
    if(room?.id && _supabase) void partyPresenceCall(room.id,'leave').catch(()=>{});
    const embed = document.getElementById('partyEmbedElement');
    if (embed) embed.removeAttribute('src');
    partyRoom = null;
    disposeKomiMedia(document.getElementById('partyVideoElement'));
    document.getElementById('watchPartyModalContent').replaceChildren();
    document.getElementById('watchPartyModal').classList.remove('active', 'komi-party-room-active', 'komi-party-fullscreen');
    return room?.host === currentUser?.authUserId && room
        ? partyCall('close', room.id).catch(error => console.warn('Закрытие комнаты:', error.message))
        : Promise.resolve();
}

function closeWatchPartyModal() { return leaveWatchPartyRoom(); }

// Only the dedicated public-room RPC is valid here. Fail closed if its
// response doesn't match the minimal projection (e.g. a swapped lobby list).
function selectHomePublicPartyRooms(rooms, now = Date.now()) {
    if (!Array.isArray(rooms)) return [];
    const isUuid = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;
    return rooms.flatMap(room => {
        if (!room || typeof room !== 'object' || Object.keys(room).length !== 3 ||
            typeof room.id !== 'string' || !isUuid.test(room.id) ||
            typeof room.anime_id !== 'string' || !/^\d{1,12}$/.test(room.anime_id)) return [];
        const touched = typeof room.touched_at === 'string' ? Date.parse(room.touched_at) : NaN;
        if (!Number.isFinite(touched) || touched <= now - 120000 || touched > now + 15000) return [];
        return [{id:room.id, animeId:String(room.anime_id), touched}];
    }).sort((a,b)=>b.touched-a.touched);
}

function initHomePublicPartyWidget() {
    const main = document.getElementById('mainContainer');
    if (!main) return;
    const desktop = window.matchMedia?.('(min-width: 1024px)');
    const refreshDelay = 30000;
    let home = null, mounted = null, owner = null, rows = [], rendered = null;
    let pending = null, timer = null, expiryTimer = null, inactive = false;
    const lifecycle = new MutationObserver(syncHome);
    lifecycle.observe(main, {childList:true});
    const homeChanges = new MutationObserver(syncHome);

    function getOwner() {
        if (inactive || document.hidden || desktop?.matches === false || currentView !== 'home' || !_supabase ||
            !['/','/index.html'].includes(location.pathname)) return '';
        const query = new URLSearchParams(location.search);
        if (query.has('anime') || query.has('party')) return '';
        const uid = currentUser?.authUserId;
        return uid && uid === home?.dataset.komiHomeOwner ? uid : '';
    }

    function armExpiry(room) {
        clearTimeout(expiryTimer);
        expiryTimer = room ? setTimeout(() => {
            expiryTimer = null;
            updateCard();
        },Math.max(0,room.touched + 120000 - Date.now())) : null;
    }

    function setRoom(room, title) {
        if (!mounted) return;
        if (rendered?.id === room?.id && rendered?.title === title) {
            if (room && rendered.touched !== room.touched) {
                rendered.touched = room.touched;
                armExpiry(room);
            }
            return;
        }
        rendered = room ? {id:room.id,title,touched:room.touched} : null;
        armExpiry(room);
        mounted.hidden = !rendered;
        if (!rendered) {
            mounted.replaceChildren();
            return;
        }
        const copy = document.createElement('span');
        copy.className = 'komi-home-public-party-copy';
        const label = document.createElement('strong');
        label.textContent = 'Открытая комната Watch Party';
        const anime = document.createElement('span');
        anime.textContent = title;
        copy.append(label,anime);
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'komi-home-public-party-join';
        button.textContent = 'Войти в комнату';
        button.setAttribute('aria-label','Войти в открытую комнату: ' + title);
        const cardOwner = owner;
        button.addEventListener('click', async () => {
            if (button.disabled || !button.isConnected || getOwner() !== cardOwner ||
                rendered?.id !== room.id || rendered.touched <= Date.now() - 120000) {
                syncHome();
                return;
            }
            button.disabled = true;
            try {
                await joinWatchPartyRoom(room.id, () => {
                    if (getOwner() !== cardOwner) return;
                    rows = rows.filter(row => row.id !== room.id);
                    // Do not advertise a closed room until the next authoritative list.
                    updateCard();
                    komiStatusFeedback('Открытая комната больше недоступна.');
                });
            } finally { button.disabled = false; }
        });
        mounted.replaceChildren(copy,button);
    }

    function updateCard() {
        const now = Date.now();
        const slide = home?.querySelector('#heroSlider .hero-slide.active[data-komi-hero-title-id]');
        const activeId = slide?.dataset.komiHeroTitleId;
        const title = slide?.getAttribute('aria-label')?.trim();
        const room = activeId && title ? rows.find(row => row.animeId === activeId && row.touched > now - 120000) : null;
        setRoom(room, room ? title : undefined);
    }

    function schedule(delay) {
        if (timer !== null || pending || !owner || !mounted) return;
        timer = setTimeout(() => {
            timer = null;
            void refresh();
        },delay);
    }

    async function refresh() {
        if (!owner || !mounted || getOwner() !== owner || pending) return;
        const request = {owner};
        pending = request;
        try {
            const {data, error} = await _supabase.rpc('get_homepage_public_watch_party');
            if (error) throw error;
            if (pending !== request || getOwner() !== request.owner) return;
            rows = selectHomePublicPartyRooms(data);
            updateCard();
        } catch {
            if (pending === request && getOwner() === request.owner) {
                rows = [];
                updateCard();
            }
        } finally {
            if (pending === request) {
                pending = null;
                schedule(refreshDelay);
            }
        }
    }

    function syncHome() {
        const nextHome = main.querySelector(':scope > .komi-home-discovery');
        if (nextHome !== home) {
            homeChanges.disconnect();
            home = nextHome;
            if (home) homeChanges.observe(home,{childList:true,attributes:true,attributeFilter:['data-komi-home-owner']});
        }
        const nextOwner = getOwner();
        const nextMount = home?.querySelector('#heroSlider #komiHomePublicParty') || null;
        if (nextOwner !== owner || nextMount !== mounted) {
            setRoom(null);
            clearTimeout(timer);
            timer = null;
            if (nextOwner !== owner) {
                pending = null;
                rows = [];
            }
            owner = nextOwner;
            mounted = nextMount;
            rendered = null;
        }
        if (!owner || !mounted) return;
        if (rows.length) updateCard();
        // Never compete with the first paint: initialize only after window.load
        // and give the hero/catalog request a head start. Guests make no request.
        schedule(2500);
    }

    function suspend() {
        inactive = true;
        syncHome();
    }
    window.addEventListener('pagehide',suspend);
    window.addEventListener('pageshow',() => {
        inactive = false;
        syncHome();
    });
    window.addEventListener('popstate',syncHome);
    window.addEventListener('hashchange',syncHome);
    window.addEventListener('komi:hero-slide-change',syncHome);
    desktop?.addEventListener?.('change',syncHome);
    document.addEventListener('visibilitychange',syncHome);
    syncHome();
}
if (typeof document !== 'undefined') {
    if (document.readyState === 'complete') initHomePublicPartyWidget();
    else window.addEventListener('load',initHomePublicPartyWidget,{once:true});
}
