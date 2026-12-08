/*
 * The drawer uses the authenticated room list and privacy-filtered online state.
 * Inline Watch Party badges use current presence in rooms the viewer can join.
 */
(function (root) {
    'use strict';
    let requestNumber = 0;
    const drawerUuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

    function friendRoomCards(rooms, idsByName, catalog,limit=12,{requireTitle=false}={}) {
        if (!Array.isArray(rooms) || !(idsByName instanceof Map)) return [];
        const namesById = new Map([...idsByName].map(([name,id])=>[String(id),String(name)]));
        const animeById = new Map((Array.isArray(catalog)?catalog:[]).map(a=>[String(a.id),a]));
        const seen = new Set();
        return rooms.flatMap(room => {
            if (!room || !drawerUuid.test(String(room.id || ''))) return [];
            const name=namesById.get(String(room.host));
            const key=room.id+':'+name;
            if (!name || seen.has(key)) return [];
            seen.add(key);
            const anime=animeById.get(String(room.anime_id));
            const animeTitle=typeof anime?.title==='string'?anime.title.trim():'';
            if(requireTitle&&!animeTitle)return [];
            const numericEpisode=room.episode==null||room.episode===''?NaN:Number(room.episode);
            const episodeLabel=Number.isInteger(numericEpisode)&&numericEpisode>=0&&numericEpisode<9999
                ? ' · Серия '+(numericEpisode+1) : '';
            return [{id:String(room.id),friendName:name,animeTitle:animeTitle||'Watch Party',episodeLabel}];
        }).slice(0,limit);
    }

    let roomRead;
    function readRooms(owner) {
        if(roomRead?.owner===owner)return roomRead.promise;
        const request={owner,promise:Promise.resolve().then(()=>partyCall('list'))};
        roomRead=request;
        request.promise=request.promise.finally(()=>{if(roomRead===request)roomRead=null;});
        return request.promise;
    }

    function clearRooms() {
        const section=document.getElementById('komiFriendRoomsSection');
        const list=document.getElementById('komiFriendRoomsList');
        if (list) list.replaceChildren();
        if (section) section.hidden=true;
    }

    function visibleName(name) {
        if (typeof komiVisibleUsername === 'function')
            return komiVisibleUsername(name,typeof userProfiles==='undefined'?null:userProfiles[name]);
        const label=String(name??'').trim();
        return !label||/^google(?:_[a-f0-9]*)?$/i.test(label)?'Пользователь Komi':label;
    }

    function roomButton(room,owner,inline=false) {
        const join=document.createElement('button');
        join.type='button';
        join.className='komi-friend-room-join';
        join.textContent=inline?'Войти':'Присоединиться';
        join.setAttribute('aria-label',inline?'Войти в Watch Party: '+room.animeTitle:
            'Присоединиться к комнате '+visibleName(room.friendName));
        join.addEventListener('click',event=>{
            event.stopPropagation();
            if(!owner||currentUser?.authUserId!==owner||!join.isConnected)return;
            closeFriendsDrawer();
            joinWatchPartyRoom(room.id);
        });
        return join;
    }

    let drawerRevision=0,presenceOwner=null;
    async function refreshPeople() {
        const revision=++drawerRevision;
        const drawer=document.getElementById('komiFriendsDrawer');
        const owner=typeof currentUser==='undefined'?null:currentUser?.authUserId;
        if(!drawer)return;
        const isOpen=drawer.classList.contains('open');
        if(!isOpen||!owner||presenceOwner!==owner){
            drawer.querySelectorAll('.komi-drawer-live').forEach(badge=>badge.remove());
            drawer.querySelectorAll('.komi-drawer-online').forEach(dot=>{dot.hidden=true;});
            presenceOwner=isOpen?owner:null;
        }
        if(!isOpen||!owner)return;
        // The RPC accepts at most 1,000 candidate UUIDs. Do not fabricate
        // presence for other rows or fall back to public room/catalog data.
        const rows=[...drawer.querySelectorAll('[data-komi-drawer-user]')].filter(row=>drawerUuid.test(row.dataset.komiDrawerUser)).slice(0,1000);
        const ids=new Map(rows.map((row,index)=>[String(index),row.dataset.komiDrawerUser]));
        if(!ids.size)return;
        let online=[],memberships=[];
        try {
            if(typeof _supabase!=='undefined'&&_supabase){
                const query=_supabase.rpc('komi_drawer_presence',{p_candidates:[...new Set(ids.values())]});
                const {data,error}=await (query.abortSignal?.(AbortSignal.timeout(7000))??query);
                if(!error&&Array.isArray(data?.online)&&Array.isArray(data?.rooms)){
                    online=data.online;
                    memberships=data.rooms.filter(room=>room&&drawerUuid.test(room.user_id))
                        .map(room=>({...room,host:room.user_id}));
                }
            }
        } catch {}
        if(revision!==drawerRevision||!drawer.classList.contains('open')||currentUser?.authUserId!==owner)return;
        const active=new Set(online);
        const rooms=friendRoomCards(memberships,ids,typeof animeList==='undefined'?[]:animeList,ids.size,{requireTitle:true});
        const byRow=new Map(rooms.map(room=>[room.friendName,room]));
        rows.forEach((row,index)=>{
            if(!row.isConnected)return;
            const dot=row.querySelector('.komi-drawer-online');
            if(dot)dot.hidden=!active.has(row.dataset.komiDrawerUser);
            const room=byRow.get(String(index));
            const previous=row.querySelector('.komi-drawer-live');
            if(previous&&room?.id===previous.dataset.roomId&&previous.dataset.roomOwner===owner
                &&previous.title===room.animeTitle)return;
            const refocus=previous?.contains(document.activeElement);
            previous?.remove();
            if(refocus)row.querySelector('.komi-friends-identity')?.focus({preventScroll:true});
            if(!room)return;
            const badge=document.createElement('div');
            badge.className='komi-drawer-live';
            badge.dataset.roomId=room.id;
            badge.dataset.roomOwner=owner;
            badge.title=room.animeTitle;
            const mark=document.createElement('span');
            mark.className='komi-drawer-live-label';
            mark.textContent='Watch Party';
            const copy=document.createElement('span');
            copy.className='komi-drawer-live-title';
            copy.textContent=room.animeTitle;
            const details=document.createElement('span');
            details.className='komi-drawer-live-copy';
            details.append(mark,copy);
            const join=roomButton(room,owner,true);
            badge.append(details,join);
            row.append(badge);
        });
    }

    async function refresh() {
        const token=++requestNumber;
        if (typeof document==='undefined') return;
        const drawer=document.getElementById('komiFriendsDrawer');
        const section=document.getElementById('komiFriendRoomsSection');
        const list=document.getElementById('komiFriendRoomsList');
        if (!drawer?.classList.contains('open') || !section || !list) {
            clearRooms();
            return;
        }
        const owner=typeof currentUser!=='undefined'?currentUser?.authUserId:null;
        const friends=typeof protectedFriendList!=='undefined'?protectedFriendList:null;
        if (!owner || friends?.owner!==owner || !(friends.idsByName instanceof Map) ||
            !friends.idsByName.size || typeof partyCall!=='function') {
            clearRooms();
            return;
        }
        section.hidden=false;
        list.replaceChildren();
        const status=document.createElement('p');
        status.className='komi-friend-rooms-muted';
        status.textContent='Проверяем доступные комнаты друзей…';
        list.append(status);
        try {
            // Intentionally use the server-filtered list, not a public room
            // table SELECT. The RPC knows which private invites this user has.
            const rooms=await readRooms(owner);
            if(token!==requestNumber || currentUser?.authUserId!==owner ||
               !drawer.classList.contains('open')) return;
            const cards=friendRoomCards(rooms,protectedFriendList.idsByName,animeList);
            list.replaceChildren();
            if(!cards.length){
                status.textContent='У друзей пока нет комнат, доступных тебе.';
                list.append(status);
                return;
            }
            for(const room of cards){
                const row=document.createElement('div');
                row.className='komi-friend-room-row';
                const dot=document.createElement('span');
                dot.className='komi-friend-room-live';
                dot.setAttribute('aria-label','Активная комната');
                const description=document.createElement('span');
                description.className='komi-friend-room-description';
                const friend=document.createElement('strong');
                friend.textContent=visibleName(room.friendName);
                const anime=document.createElement('small');
                anime.textContent=room.animeTitle+room.episodeLabel;
                description.append(friend,anime);
                const join=roomButton(room,owner);
                row.append(dot,description,join);
                list.append(row);
            }
        } catch (error) {
            if(token!==requestNumber || currentUser?.authUserId!==owner) return;
            list.replaceChildren();
            status.textContent='Не удалось получить доступные комнаты. Повтори попытку.';
            list.append(status);
            console.warn('Комнаты друзей:',error?.message||'network error');
        }
    }

    // Store only a UI preference; never save room data or credentials.
    function installDesktopDock(drawer) {
        const heading=drawer.querySelector('.komi-friends-heading');
        if(!heading || !root.matchMedia) return;
        const wide=root.matchMedia('(min-width:1280px)');
        const key='komi_friends_dock_v1';
        let saved='';
        try { saved=root.localStorage.getItem(key)||''; } catch {}
        const button=document.createElement('button');
        button.type='button';
        button.className='komi-friends-dock-toggle';
        const paint=()=>{
            const docked=drawer.classList.contains('komi-friends-docked');
            button.textContent=docked?'Открепить':'Закрепить';
            button.setAttribute('aria-pressed',String(docked));
            button.setAttribute('aria-label',docked?'Открепить панель друзей':'Закрепить панель друзей');
        };
        const remember=()=>{
            if(!wide.matches) return;
            const docked=drawer.classList.contains('komi-friends-docked');
            try { root.localStorage.setItem(key,docked?(drawer.classList.contains('open')?'open':'closed'):''); } catch {}
        };
        if(saved==='open'||saved==='closed') drawer.classList.add('komi-friends-docked');
        paint();
        heading.insertBefore(button,heading.querySelector('.komi-friends-close'));
        button.addEventListener('click',()=>{
            drawer.classList.toggle('komi-friends-docked');
            paint(); remember();
        });
        let wasOpen=drawer.classList.contains('open');
        new MutationObserver(()=>{
            const isOpen=drawer.classList.contains('open');
            if(isOpen!==wasOpen){wasOpen=isOpen;remember();}
        }).observe(drawer,{attributes:true,attributeFilter:['class']});
        const restore=()=>{
            if(saved!=='open'||!wide.matches||!['/','/index.html','/catalog'].includes(root.location.pathname)||
                root.location.search.includes('party=')||root.location.search.includes('anime=')||
                root.location.hash==='#shop'||typeof openFriendsDrawer!=='function')return;
            const focused=document.activeElement;
            openFriendsDrawer();
            if(focused?.isConnected) focused.focus({preventScroll:true});
        };
        if(document.readyState==='complete')restore();
        else root.addEventListener('load',restore,{once:true});
    }

    function initialize() {
        const drawer=document.getElementById('komiFriendsDrawer');
        document.getElementById('komiFriendRoomsRefresh')?.addEventListener('click',refresh);
        if (!drawer) return;
        installDesktopDock(drawer);
        new MutationObserver(()=>{void refresh();void refreshPeople();}).observe(drawer,{attributes:true,attributeFilter:['class']});
        const people=document.getElementById('komiFriendsDrawerList');
        let peopleTimer;
        if(people)new MutationObserver(()=>{
            clearTimeout(peopleTimer);
            peopleTimer=setTimeout(()=>refreshPeople(),120);
        }).observe(people,{childList:true});
        // Only query while a user is actually viewing the friends panel.
        setInterval(()=>{
            if(!document.hidden && drawer.classList.contains('open')){void refresh();void refreshPeople();}
        },30000);
    }
    if (typeof document!=='undefined') {
        if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',initialize,{once:true});
        else initialize();
    }
    const api={refresh,refreshPeople,friendRoomCards};
    if(typeof module==='object' && module.exports) module.exports=api;
    else root.KomiFriendRooms=api;
})(globalThis);
