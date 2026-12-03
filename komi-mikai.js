(function(root){
    'use strict';
    const memo = new Map(), catalogMemo = new Map();
    const address = id=>'/api/mikai?id='+id;
    const integer = n=>Number.isSafeInteger(n) && n>0;
    const node=(tag,text='')=>{const item=document.createElement(tag);item.textContent=text;return item;};
    async function request(url) {
        const r=await fetch(url,{credentials:'same-origin',signal:AbortSignal.timeout(url.includes('&watchEpisode=') ? 10000 : 7000)});
        if(!r.ok){
            if (r.status===503 && url.includes('&watchEpisode=')) {
                const failure=await r.json().catch(()=>null);
                if (failure?.error==='mikai_unavailable' && failure.allowPublicLookup===true)
                    return {publicLookup:true};
            }
            throw Error('Mikai unavailable');
        }
        return r.json();
    }
    function available(id, entries=memo, url=address(id)) {
        const cached=entries.get(id);
        if(cached?.until>Date.now())return cached.promise;
        if(entries.size>=24)entries.delete(entries.keys().next().value);
        const entry={until:Date.now()+120000,promise:null};
        entry.promise=request(url).then(data=>{if(data.partial)entry.until=Date.now()+25000;return data;})
            .catch(error=>{if(entries.get(id)===entry)entries.delete(id);throw error;});
        entries.set(id,entry);
        return entry.promise;
    }
    function episodeNumber(n){return typeof n==='number' && Number.isFinite(n) && n>0 && n<=100000;}
    function external(url) {
        try {
            const parsed = new URL(url);
            if(parsed.origin==='https://mikai.me' && !parsed.username && !parsed.password && /^\/anime\/[1-9]\d*(?:-[a-z0-9-]+)?$/.test(parsed.pathname)) return parsed.href;
        } catch {}
        return '';
    }
    function mount(animeId, preferredEpisode) {
        const id=Number(animeId);
        const host=document.getElementById('komiMikaiSlot');
        if(!host || !integer(id) || host.firstChild)return;
        const stage=document.querySelector('#watchModalContent .komi-watch-stage');
        if(stage)stage.after(host);
        const details=node('details'); details.className='komi-mikai';
        const summary=node('summary','Другие варианты просмотра · Mikai, AniHub, Hikka');
        const body=node('div'); body.className='komi-mikai-body';
        const status=node('p'); status.setAttribute('role','status');
        const backups=node('div'); backups.className='komi-mikai-backups'; backups.hidden=true;
        details.append(summary,body,backups);host.append(details);
        let catalogStarted=false;
        function fetchBackupOnce(){
            if(catalogStarted)return;
            catalogStarted=true;
            void available(id,catalogMemo,'/api/ukrainian-catalog?id='+id).then(data=>{
                if(!host.isConnected)return;
                const links=[];
                for(const item of Array.isArray(data.items)?data.items:[]){
                    let u;
                    try{u=new URL(item.url);}catch{continue;}
                    const hub=item.provider==='AniHub' && u.origin==='https://anihub.in.ua';
                    const hikka=item.provider==='Hikka' && u.origin==='https://hikka.io';
                    if((!hub&&!hikka)||u.username||u.password||!/^\/anime\/[a-z0-9-]+$/.test(u.pathname))continue;
                    const link=node('a',hub?(item.dub?'Украинская озвучка на AniHub ↗':'Карточка на AniHub ↗'):'Карточка на Hikka ↗');
                    link.href=u.href;link.target='_blank';link.rel='noopener noreferrer';link.className='btn-secondary komi-mikai-link';
                    links.push(link);
                }
                if(links.length){backups.replaceChildren(...links);backups.hidden=false;}
                if(data.partial)catalogStarted=false;
            }).catch(()=>{catalogStarted=false;});
        }
        let pending=false, loaded=false, version=0;
        function render(data) {
            body.replaceChildren();
            if(!data.found) {body.append(node('p','На Mikai пока нет этого тайтла.'));return;}
            const href=external(data.url);
            if (href) {
                const link=node('a', data.licensed ? 'Где смотреть легально · Mikai ↗' : 'Открыть на Mikai ↗');
                link.href=href; link.target='_blank'; link.rel='noopener noreferrer';link.className='btn-secondary komi-mikai-link'; body.append(link);
            }
            if(data.licensor)body.append(node('p','Официальный сервис: '+data.licensor));
            if(data.licensed){if(!data.licensor)body.append(node('p','Mikai указывает официальный сервис для этого тайтла.'));return;}
            const releases=Array.isArray(data.releases) ? data.releases : [];
            for(const [kind, heading] of [['voice','Украинская озвучка · UKR'],['sub','Украинские субтитры · UKR SUB']]) {
                const list=releases.filter(r=>r.kind===kind);
                if(!list.length)continue;
                const group=node('section'); group.append(node('h3',heading));
                const teams=node('ul');
                for(const r of list) teams.append(node('li',r.team+' · '+r.count+' сер.'));
                group.append(teams);body.append(group);
            }
            if(!releases.length) {body.append(node('p','Украинские релизы пока не найдены.'));return;}
            const playable=releases.filter(r=>Array.isArray(r.players)&&r.players.some(p=>Array.isArray(p.numbers)&&p.numbers.some(episodeNumber)));
            if(!playable.length) {body.append(node('p','Видео открывается на Mikai.'));return;}
            const controls=node('div'); controls.className='komi-mikai-controls';
            const episode=node('select'), track=node('select'), provider=node('select');
            const providerLabel=node('label','Плеер'), releaseLabel=node('label','Команда и дорожка'), episodeLabel=node('label','Серия на Mikai');
            providerLabel.append(provider);releaseLabel.append(track);episodeLabel.append(episode);
            const playerNames=[...new Set(playable.flatMap(r=>r.players.map(p=>p.provider)))];
            function option(value,label){const op=node('option',label);op.value=String(value);return op;}
            for(const name of playerNames){
                const related=playable.filter(r=>r.players.some(p=>p.provider===name));
                const badges=[...new Set(related.map(r=>r.kind==='sub'?'UKR SUB':'UKR'))];
                provider.append(option(name,name+' · '+badges.join(' / ')));
            }
            const play=node('button','Открыть плеер');play.className='btn-secondary';play.type='button';
            const active=node('div');active.className='komi-mikai-frame-area';
            const hint=node('p');hint.setAttribute('role','status');
            controls.append(providerLabel,releaseLabel,episodeLabel,play);
            body.append(controls,hint,active);
            function stop(){version++;active.replaceChildren();hint.textContent='';play.disabled=false;}
            function setEpisodes(requested=preferredEpisode) {
                stop();
                const row=playable.find(r=>r.id===track.value);
                const numbers=row?.players.find(p=>p.provider===provider.value)?.numbers || [];
                episode.replaceChildren(...numbers.filter(episodeNumber).map(n=>option(n,n)));
                if(numbers.includes(requested))episode.value=String(requested);
            }
            function setTracks(){
                const oldTrack=track.value, oldEpisode=episode.value ? Number(episode.value) : preferredEpisode;
                const rows=playable.filter(r=>r.players.some(p=>p.provider===provider.value));
                track.replaceChildren(...rows.map(r=>option(r.id,r.team+(r.kind==='sub'?' · UKR SUB':' · UKR'))));
                if(rows.some(r=>r.id===oldTrack))track.value=oldTrack;
                setEpisodes(oldEpisode);
            }
            function showFrame(source) {
                if(!details.open || !host.isConnected)return;
                let u;
                try {u=new URL(source.url);} catch {return;}
                if(u.protocol!=='https:'||u.username||u.password||u.port)return;
                const old=active.querySelector('iframe');old?.remove();
                const frame=node('iframe');
                frame.title='Плеер '+source.provider+' · украинский релиз Mikai';
                frame.referrerPolicy='strict-origin-when-cross-origin';
                frame.setAttribute('allow','fullscreen; picture-in-picture');
                frame.allowFullscreen=true;
                frame.setAttribute('sandbox','allow-scripts allow-same-origin allow-presentation');
                frame.src=u.href;active.append(frame);
                const selected=playable.find(r=>r.id===track.value);
                const mode=selected?.kind==='sub'?'Субтитры: UA':'Озвучка: UA';
                hint.textContent=source.provider+' · '+mode+'. Внешний плеер. Возможна реклама. Прогресс здесь не сохраняется.';
            }
            provider.addEventListener('change',setTracks);
            track.addEventListener('change',()=>setEpisodes(Number(episode.value)||preferredEpisode));
            episode.addEventListener('change',stop);
            details.addEventListener('toggle',()=>{if(!details.open)stop();});
            play.addEventListener('click',async()=>{
                const serial=++version;
                play.disabled=true;hint.textContent='Подбираем плеер…';
                try {
                    const qs=new URLSearchParams({release:track.value,episode:episode.value});
                    const out=await request(address(id)+'&'+qs);
                    if(serial!==version || !host.isConnected || !details.open)return;
                    const chosen=Array.isArray(out.sources)?out.sources.find(s=>s.provider===provider.value):null;
                    active.replaceChildren();
                    if(!chosen){hint.textContent='Этот плеер недоступен. Выбери другой или открой серию на Mikai.';return;}
                    showFrame(chosen);
                } catch {if(serial===version && host.isConnected)hint.textContent='Не удалось открыть плеер. Попробуй снова или перейди на Mikai.';}
                finally {if(serial===version && host.isConnected)play.disabled=false;}
            });
            setTracks();
        }
        async function load() {
            if(!details.open || pending || loaded)return;
            pending=true;body.replaceChildren(status);status.textContent='Проверяем украинские релизы…';
            try {const data=await available(id);if(host.isConnected){render(data);loaded=true;}}
            catch {
                if(!host.isConnected)return;
                status.textContent='Mikai временно недоступен.';
                const retry=node('button','Повторить');retry.type='button';retry.className='btn-secondary';
                retry.addEventListener('click',load,{once:true});body.append(retry);
            } finally {pending=false;}
        }
        details.addEventListener('toggle',()=>{if(details.open){void load();fetchBackupOnce();}});
    }
    async function publicAshdiLookup(animeId,episode){
        try {
            const response=await fetch('https://api.mikai.me/public/v1/anime/mal:'+animeId+'/player',{
                method:'GET',credentials:'omit',redirect:'error',signal:AbortSignal.timeout(6000)
            });
            if (!response.ok || !response.body) return [];
            const reader=response.body.getReader(),chunks=[];
            const limit=4*1024*1024;
            let size=0,complete=false;
            try {
                for (;;) {
                    const part=await reader.read();
                    if (part.done) {complete=true;break;}
                    size+=part.value.byteLength;
                    if(size>limit)return [];
                    chunks.push(part.value);
                }
            } finally {
                if(!complete)void reader.cancel().catch(()=>{});
                reader.releaseLock();
            }
            const bytes=new Uint8Array(size);let offset=0;
            for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength;}
            const payload=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
            const anime=payload?.result?.anime, releases=payload?.result?.releases;
            if (payload?.ok!==true || payload.result.licensed!==false || anime?.isAdult===true ||
                anime?.ids?.mal!==animeId || !integer(anime.ids.mikai) || !Array.isArray(releases)) return [];
            const slug=/^[a-z0-9-]{1,180}$/.test(anime.ids.slug||'')?'-'+anime.ids.slug:'';
            return cleanAshdi({
                url:'https://mikai.me/anime/'+anime.ids.mikai+slug,
                tracks:releases.slice(0,80).flatMap(release=>{
                    if(!Array.isArray(release?.episodes)||!Array.isArray(release.teams))return [];
                    const ep=release.episodes.slice(0,2000).find(item=>item?.number===episode);
                    if(!Array.isArray(ep?.sources))return [];
                    const source=ep.sources.slice(0,16).find(s=>s?.provider==='ashdi');
                    const team=release.teams.slice(0,8).map(t=>t?.name).filter(t=>typeof t==='string').join(' + ');
                    return source?[{kind:release.kind,team,url:source.embedUrl}]:[];
                })
            });
        } catch {return [];}
    }
    function cleanAshdi(data) {
        const credit=external(data.url);
        if (!credit || !Array.isArray(data.tracks)) return [];
        return data.tracks.slice(0,80).flatMap(t=>{
            if (!['voice','sub'].includes(t?.kind) || typeof t.team!=='string' || typeof t.url!=='string' || t.url.length>1600) return [];
            const team=t.team.replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/gu,'').trim().slice(0,160);
            if (!team)return [];
            try {
                const url=new URL(t.url);
                if (url.origin!=='https://ashdi.vip' || url.username || url.password ||
                    !/^\/(?:vod|serial)\/[1-9]\d*\/?$/.test(url.pathname)) return [];
                return [{kind:t.kind,team,url:url.href,credit}];
            } catch {return [];}
        });
    }
    async function ashdiTracks(animeId, episode) {
        if (!integer(animeId) || !integer(episode) || episode>100000) return [];
        const data=await available(animeId+':'+episode,watchMemo,address(animeId)+'&watchEpisode='+episode);
        if(!data.publicLookup)return cleanAshdi(data);
        const key=animeId+':'+episode, cached=watchMemo.get(key);
        if (cached?.lookup)return cached.lookup;
        const lookup=publicAshdiLookup(animeId,episode);
        if(cached)cached.lookup=lookup;
        const tracks=await lookup;
        if(!tracks.length && watchMemo.get(key)===cached)watchMemo.delete(key);
        return tracks;
    }
    const watchMemo=new Map();
    root.KomiMikai={mount,ashdiTracks};
})(window);
