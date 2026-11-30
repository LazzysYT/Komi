(function(root){
    'use strict';
    const memo = new Map();
    const address = id=>'/api/mikai?id='+id;
    const integer = n=>Number.isSafeInteger(n) && n>0;
    const node=(tag,text='')=>{const item=document.createElement(tag);item.textContent=text;return item;};
    async function request(url) {
        const r=await fetch(url,{credentials:'same-origin',signal:AbortSignal.timeout(7000)});
        if(!r.ok)throw Error('Mikai unavailable');
        return r.json();
    }
    function available(id) {
        const cached=memo.get(id);
        if(cached?.until>Date.now())return cached.promise;
        if(memo.size>=24)memo.delete(memo.keys().next().value);
        const entry={until:Date.now()+120000,promise:null};
        entry.promise=request(address(id)).catch(error=>{if(memo.get(id)===entry)memo.delete(id);throw error;});
        memo.set(id,entry);
        return entry.promise;
    }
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
        if(stage)stage.before(host);
        const details=node('details'); details.className='komi-mikai';
        const summary=node('summary','Украинская озвучка и субтитры · Mikai');
        const body=node('div'); body.className='komi-mikai-body';
        const status=node('p'); status.setAttribute('role','status');
        details.append(summary,body);host.append(details);
        let pending=false, loaded=false, version=0;
        function render(data) {
            body.replaceChildren();
            if(!data.found) {body.append(node('p','На Mikai пока нет этого тайтла.'));return;}
            const href=external(data.url);
            if (href) {
                const link=node('a', data.licensed ? 'Где смотреть легально · Mikai ↗' : 'Открыть на Mikai ↗');
                link.href=href; link.target='_blank'; link.rel='noopener noreferrer';link.className='btn-secondary komi-mikai-link'; body.append(link);
            }
            if(data.licensed){body.append(node('p',data.licensor ? 'Официальный сервис: '+data.licensor : 'Mikai указывает официальный сервис для этого тайтла.'));return;}
            const releases=Array.isArray(data.releases) ? data.releases : [];
            for(const [kind, heading] of [['voice','Украинская озвучка'],['sub','Украинские субтитры']]) {
                const list=releases.filter(r=>r.kind===kind);
                if(!list.length)continue;
                const group=node('section'); group.append(node('h3',heading));
                const teams=node('ul');
                for(const r of list) teams.append(node('li',r.team+' · '+r.count+' сер.'));
                group.append(teams);body.append(group);
            }
            if(!releases.length) {body.append(node('p','Украинские релизы пока не найдены.'));return;}
            const playable=releases.filter(r=>Array.isArray(r.numbers)&&r.numbers.some(integer));
            if(!playable.length) {body.append(node('p','Видео открывается на Mikai.'));return;}
            const controls=node('div'); controls.className='komi-mikai-controls';
            const episode=node('select'), track=node('select');
            const releaseLabel=node('label','Команда и дорожка'), episodeLabel=node('label','Серия на Mikai');
            releaseLabel.append(track);episodeLabel.append(episode);
            for(const row of playable) {
                const option=node('option',row.team+(row.kind==='sub' ? ' · субтитры' : ' · озвучка'));
                option.value=row.id;track.append(option);
            }
            const play=node('button','Открыть плеер');play.className='btn-secondary';play.type='button';
            const active=node('div');active.className='komi-mikai-frame-area';
            const hint=node('p');hint.setAttribute('role','status');
            controls.append(releaseLabel,episodeLabel,play);
            body.append(controls,hint,active);
            function stop(){version++;active.replaceChildren();hint.textContent='';play.disabled=false;}
            function setEpisodes() {
                stop();
                const row=playable.find(r=>r.id===track.value);
                episode.replaceChildren(...row.numbers.filter(integer).map(n=>{const op=node('option',String(n));op.value=String(n);return op;}));
                if(row.numbers.includes(preferredEpisode))episode.value=String(preferredEpisode);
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
                hint.textContent='Внешний плеер. Возможна реклама. Прогресс этой серии здесь не сохраняется.';
            }
            track.addEventListener('change',setEpisodes);
            episode.addEventListener('change',stop);
            details.addEventListener('toggle',()=>{if(!details.open)stop();});
            play.addEventListener('click',async()=>{
                const serial=++version;
                play.disabled=true;hint.textContent='Подбираем плеер…';
                try {
                    const qs=new URLSearchParams({release:track.value,episode:episode.value});
                    const out=await request(address(id)+'&'+qs);
                    if(serial!==version || !host.isConnected || !details.open)return;
                    const choices=Array.isArray(out.sources)?out.sources:[];
                    active.replaceChildren();
                    if(!choices.length){hint.textContent='Плеер недоступен. Открой серию на Mikai.';return;}
                    if(choices.length>1) {
                        const picker=node('select');picker.setAttribute('aria-label','Плеер украинского релиза');
                        for(const [i,s] of choices.entries()){const op=node('option',s.provider);op.value=String(i);picker.append(op);}
                        active.append(picker);
                        picker.addEventListener('change',()=>showFrame(choices[Number(picker.value)]));
                    }
                    showFrame(choices[0]);
                } catch {if(serial===version && host.isConnected)hint.textContent='Не удалось открыть плеер. Попробуй снова или перейди на Mikai.';}
                finally {if(serial===version && host.isConnected)play.disabled=false;}
            });
            setEpisodes();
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
        details.addEventListener('toggle',load);
    }
    root.KomiMikai={mount};
})(window);
