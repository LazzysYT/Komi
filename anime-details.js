const animeExtrasCache = new Map();
const animeArtworkFallback = '/anime-artwork.svg';
const komiAniListRelationFields = 'id idMal type format status seasonYear title { native romaji } bannerImage coverImage { large extraLarge }';

function loadKomiAniListTitle(key, byMal = false, recommendations = false) {
    const cacheKey = (byMal ? 'mal:' : 'ani:') + key + (recommendations ? ':recommendations' : '');
    if (!animeExtrasCache.has(cacheKey)) {
        const fields = komiAniListRelationFields;
        const recommended = recommendations ? ' recommendations(page:1,perPage:6,sort:RATING_DESC) { nodes { mediaRecommendation { id idMal type format status seasonYear title { native romaji } coverImage { large } } } }' : '';
        const request = fetch('https://graphql.anilist.co', {
            method:'POST',headers:{'Content-Type':'application/json',Accept:'application/json'},
            body:JSON.stringify({variables:{id:key},query:'query ($id:Int!) { Media('+(byMal?'idMal':'id')+
                ':$id,type:ANIME) { '+fields+' relations { edges { relationType(version:2) node { '+fields+' } } }'+recommended+' } }'}),
            signal:AbortSignal.timeout(9000)
        }).then(async response => {
            if (!response.ok) throw Error('AniList '+response.status);
            const data = await response.json();
            if (!data.data?.Media) throw Error('No media');
            return data.data.Media;
        }).catch(error => { animeExtrasCache.delete(cacheKey); throw error; });
        animeExtrasCache.set(cacheKey,request);
    }
    return animeExtrasCache.get(cacheKey);
}

function mountKomiSeoRelations(id, disclosure) {
    if (!disclosure) return;
    const status = disclosure.querySelector('[role="status"]');
    const list = disclosure.querySelector('ul');
    const relationNames = {PREQUEL:'Приквел', SEQUEL:'Сиквел', SIDE_STORY:'Дополнительная история',
        PARENT:'Основная история', SPIN_OFF:'Спин-офф', SUMMARY:'Пересказ', ALTERNATIVE:'Альтернативная версия', OTHER:'Связанная история'};
    const formats = {OVA:'OVA', ONA:'ONA', MOVIE:'Фильм', SPECIAL:'Спецвыпуск'};
    const releaseStatuses = {FINISHED:'Вышло',RELEASING:'Выходит',NOT_YET_RELEASED:'Анонс',CANCELLED:'Отменено',HIATUS:'Приостановлено'};
    const current = list.querySelector('[data-komi-current-relation]');
    let pending = false, loaded = false;
    // Both panels can reference the same title. Share the pending lookup and
    // its result only for the lifetime of this page, never across visitors.
    const probes = new Map();
    function localTitleExists(path) {
        if (!probes.has(path)) {
            probes.set(path, fetch(path,{method:'HEAD',signal:AbortSignal.timeout(2500)})
                .then(response => response.ok, () => false));
        }
        return probes.get(path);
    }
    const recommendationSection = document.getElementById('komiSeoRecommendations');
    if (recommendationSection) mountKomiSeoRecommendations(id,recommendationSection,localTitleExists);
    async function loadRelations() {
        if (!disclosure.open || pending || loaded) return;
        pending = true;
        status.textContent = 'Ищем связанные части…';
        try {
            const media = await loadKomiAniListTitle(id,true,Boolean(recommendationSection));
            const seen = new Set([media.id]);
            const entries = (media.relations?.edges || []).filter(({relationType,node}) => {
                if (!Object.hasOwn(relationNames,relationType) || node?.type !== 'ANIME' ||
                    !Number.isSafeInteger(node.id) || node.id <= 0 || seen.has(node.id) ||
                    (['SUMMARY','ALTERNATIVE','OTHER'].includes(relationType) && !Object.hasOwn(formats,node.format))) return false;
                seen.add(node.id);
                return true;
            }).sort((a,b)=>(a.node.seasonYear || 9999) - (b.node.seasonYear || 9999) ||
                    (a.relationType === 'SEQUEL') - (b.relationType === 'SEQUEL')).slice(0,10);
            const links = await Promise.all(entries.map(async ({node,relationType}) => {
                const localId = Number(node.idMal);
                let href = 'https://anilist.co/anime/' + node.id;
                if (Number.isSafeInteger(localId) && localId > 0) {
                    const path = '/anime/' + localId;
                    if (await localTitleExists(path)) href = path;
                }
                const item = document.createElement('li');
                item.dataset.komiRelationType = relationType;
                const link = document.createElement('a');
                link.href = href;
                const title = node.title?.romaji || node.title?.native || 'Связанное аниме';
                const art = document.createElement('span');
                art.className = 'komi-title-relation-art';
                art.setAttribute('aria-hidden', 'true');
                art.textContent = 'K';
                const cover = node.coverImage?.large;
                if (typeof cover === 'string' && /^https:\/\/s4\.anilist\.co\//i.test(cover)) {
                    const image = document.createElement('img');
                    image.alt = '';
                    image.loading = 'lazy';
                    image.decoding = 'async';
                    image.referrerPolicy = 'no-referrer';
                    image.addEventListener('error', () => image.remove(), {once:true});
                    image.src = cover;
                    art.append(image);
                }
                const copy = document.createElement('span');
                const detail = document.createElement('small');
                const chip = document.createElement('span');
                chip.className = 'komi-title-relation-chip';
                chip.textContent = [relationNames[relationType], Object.hasOwn(formats,node.format) ? formats[node.format] : ''].filter(Boolean).join(' · ');
                detail.append(chip);
                const metadata = [Number.isInteger(node.seasonYear) ? node.seasonYear : '', releaseStatuses[node.status] || '', href.startsWith('https:') ? 'AniList' : ''].filter(Boolean).join(' · ');
                if (metadata) {
                    const line = document.createElement('span');
                    line.className = 'komi-title-relation-meta';
                    line.textContent = metadata;
                    detail.append(line);
                }
                const name = document.createElement('strong');
                name.textContent = title;
                copy.append(detail,name);
                link.append(art,copy);
                item.append(link);
                return item;
            }));
            const prequels = links.filter(item => item.dataset.komiRelationType === 'PREQUEL');
            const other = links.filter(item => item.dataset.komiRelationType !== 'PREQUEL');
            list.replaceChildren(...prequels, ...(current ? [current] : []), ...other);
            list.hidden = !list.children.length;
            status.textContent = links.length ? '' : 'Других частей пока не найдено.';
            loaded = true;
        } catch {
            status.textContent = 'Связанные части временно недоступны. Закрой и открой раздел, чтобы повторить.';
        } finally { pending = false; }
    }
    disclosure.addEventListener('toggle', loadRelations);
    if (disclosure.open) void loadRelations();
}

/* Standalone title recommendations share the already-requested AniList data.
   Resolve local links only when the panel approaches the viewport. */
function mountKomiSeoRecommendations(id,section,localTitleExists) {
    const grid=section.querySelector('.komi-seo-recommendation-grid');
    const feedback=section.querySelector('[role="status"]');
    if(!grid||!feedback)return;
    const formats={TV:'Сериал',TV_SHORT:'Сериал',MOVIE:'Фильм',OVA:'OVA',ONA:'ONA',SPECIAL:'Спецвыпуск',MUSIC:'Клип'};
    const statuses={FINISHED:'Вышло',RELEASING:'Выходит',NOT_YET_RELEASED:'Анонс'};
    const load=async()=>{
        try {
            const media=await loadKomiAniListTitle(id,true,true);
            const seen=new Set([media.id]);
            const nodes=(media.recommendations?.nodes||[]).map(x=>x?.mediaRecommendation).filter(n=>{
                if(n?.type!=='ANIME'||!Number.isSafeInteger(n.id)||n.id<=0||seen.has(n.id))return false;
                seen.add(n.id);return true;
            }).slice(0,6);
            const cards=await Promise.all(nodes.map(async n=>{
                const local=Number(n.idMal);let href='https://anilist.co/anime/'+n.id;
                if(Number.isSafeInteger(local)&&local>0&&local!==id){
                    const path='/anime/'+local;
                    if(await localTitleExists(path))href=path;
                }
                const link=document.createElement('a');link.className='komi-seo-recommendation';link.href=href;
                const art=document.createElement('span');art.className='komi-seo-recommendation-art';art.setAttribute('aria-hidden','true');art.textContent='K';
                if(typeof n.coverImage?.large==='string'&&/^https:\/\/s4\.anilist\.co\//i.test(n.coverImage.large)){
                    const img=document.createElement('img');img.alt='';img.loading='lazy';img.decoding='async';img.referrerPolicy='no-referrer';img.width=120;img.height=180;
                    img.addEventListener('error',()=>img.remove(),{once:true});img.src=n.coverImage.large;art.append(img);
                }
                const name=document.createElement('strong');name.textContent=n.title?.romaji||n.title?.native||'Аниме';
                const meta=document.createElement('small');
                meta.textContent=[Number.isInteger(n.seasonYear)?n.seasonYear:'',formats[n.format],statuses[n.status],href.startsWith('https:')?'AniList':''].filter(Boolean).join(' · ');
                link.append(art,name,meta);return link;
            }));
            if(!section.isConnected)return;
            grid.replaceChildren(...cards);feedback.textContent=cards.length?'':'Похожие аниме пока не найдены.';
        }catch{if(section.isConnected){grid.replaceChildren();feedback.textContent='Рекомендации временно недоступны.';}}
        finally{grid.removeAttribute('aria-busy');}
    };
    if(typeof IntersectionObserver==='function'){
        const observer=new IntersectionObserver(entries=>{
            if(entries.some(entry=>entry.isIntersecting)){observer.disconnect();void load();}
        },{rootMargin:'180px'});
        observer.observe(section);
    }else void load();
}

function animeArtwork(anime) {
    const original = komiSafeUrl(anime?.banner || anime?.poster) || animeArtworkFallback;
    const cached = typeof komiCachedPosterUrl === 'function' ? komiCachedPosterUrl(original, 1280) : original;
    return escapeFriendHtml(cached);
}

function animeDetailsMarkup(anime) {
    return `
        <div id="komiAnimeBanner" style="height:clamp(90px,20vw,230px);overflow:hidden;border-radius:12px;background:#0d0d0d">
            <img src="${animeArtwork(anime)}" alt="" style="width:100%;height:100%;object-fit:cover;object-position:center 30%"
                 data-komi-onerror="this.onerror=null;this.src='/anime-artwork.svg'">
        </div>
        <div id="komiMikaiSlot"></div>
        <section id="komiAnimeRelations" style="margin:12px 0" aria-live="polite"></section>
    `;
}

async function renderAnimeExtras(anime, seasons = []) {
    const section = document.getElementById('komiAnimeRelations');
    const banner = document.querySelector('#komiAnimeBanner img');
    if (!section) return;
    const stage = document.querySelector('#watchModalContent .komi-watch-stage');
    if (stage) stage.before(section);
    section.hidden = false;
    section.classList.add('komi-order-v2');
    section.style.cssText = '';
    section.removeAttribute('aria-live');
    if (!document.getElementById('komi-order-v2-style')) {
        const style = document.createElement('style');
        style.id = 'komi-order-v2-style';
        style.textContent = `
.komi-order-v2 {
    --kw-line:rgba(255,255,255,.15);
    box-sizing:border-box;min-width:0;grid-column:1/-1;margin:0 0 14px;
    background:var(--watch-panel,#16161a);border:1px solid var(--watch-border,var(--kw-line));
    border-radius:var(--watch-radius,16px);color:#f5f5f5;
}
.komi-order-v2[hidden],.komi-order-v2 [hidden] {display:none!important}
.komi-order-v2 :is(.kw-summary,.kw-extra > summary) {list-style:none;cursor:pointer}
.komi-order-v2 :is(.kw-summary,.kw-extra > summary)::-webkit-details-marker {display:none}
.komi-order-v2 .kw-summary {
    display:flex;align-items:center;gap:12px;min-height:52px;box-sizing:border-box;
    padding:8px 13px;border-radius:var(--watch-radius,16px);
    transition:background .16s ease;
}
.komi-order-v2 .kw-summary-icon {
    display:grid;place-items:center;flex:0 0 32px;min-height:32px;border-radius:10px;
    background:var(--watch-raised,#242429);color:#e5e5e8;
}
.komi-order-v2 .kw-summary-icon svg {width:17px;height:17px}
.komi-order-v2 .kw-heading {font:750 15px/1.25 Manrope,Inter,sans-serif;color:#fff;flex:1;min-width:0}
.komi-order-v2 .kw-count {
    flex:0 0 auto;min-width:2ch;text-align:center;color:#c2c2c9;
    font:700 11px/1.35 Inter,sans-serif;font-variant-numeric:tabular-nums;
}
.komi-order-v2 .kw-chevron {
    flex:0 0 7px;width:7px;height:7px;box-sizing:border-box;
    border-right:1.5px solid;border-bottom:1.5px solid;transform:rotate(45deg);
    margin:0 4px 4px;color:#c2c2c9;
}
.komi-order-v2 details[open] > summary .kw-chevron {transform:rotate(225deg);margin-bottom:0}
.komi-order-v2 :is(.kw-summary,.kw-extra > summary):hover {background:var(--watch-raised,#242429)}
.komi-order-v2 :is(.kw-summary,.kw-extra > summary):active {background:#29292e}
.komi-order-v2 :is(a,button,summary):focus-visible {outline:2px solid var(--watch-current,#fff);outline-offset:-2px}
.komi-order-v2 .kw-content {padding:12px 13px 14px;border-top:1px solid var(--watch-border,var(--kw-line))}
.komi-order-v2 .kw-list {list-style:none;display:grid;gap:6px;margin:0;padding:0;min-width:0}
.komi-order-v2 .kw-item {position:relative;display:grid;min-width:0}
.komi-order-v2 .kw-timeline .kw-item {grid-template-columns:32px minmax(0,1fr);gap:9px;align-items:center}
.komi-order-v2 .kw-timeline .kw-item:not(:only-child)::before {
    content:"";position:absolute;left:15.5px;inset-block:-6px 0;border-left:1px solid var(--kw-line);
}
.komi-order-v2 .kw-timeline .kw-item:first-child::before {inset-block-start:50%}
.komi-order-v2 .kw-timeline .kw-item:last-child::before {inset-block-end:50%}
.komi-order-v2 .kw-order-dot {
    position:relative;display:grid;place-items:center;width:28px;height:28px;justify-self:center;
    box-sizing:border-box;border:1px solid var(--kw-line);border-radius:50%;background:var(--watch-panel,#16161a);
    color:#bdbdc4;font:650 11px/1 Inter,sans-serif;font-variant-numeric:tabular-nums;
}
.komi-order-v2 .kw-item.is-current .kw-order-dot {background:#f5f5f5;color:#16161a;border-color:#f5f5f5}
.komi-order-v2 .kw-card {
    box-sizing:border-box;display:grid;grid-template-columns:82px minmax(0,1fr) auto;
    align-items:center;gap:11px;width:100%;min-width:0;min-height:62px;padding:7px 10px 7px 7px;
    border:1px solid var(--watch-border,var(--kw-line));border-radius:12px;
    background:#1b1b20;color:inherit;font:inherit;text-align:left;text-decoration:none;
    transition:background .16s ease,border-color .16s ease;
}
.komi-order-v2 :is(a,button).kw-card {cursor:pointer}
.komi-order-v2 :is(a,button).kw-card:hover {background:var(--watch-raised,#242429);border-color:#76767d}
.komi-order-v2 :is(a,button).kw-card:active {background:#29292e}
.komi-order-v2 .kw-card[aria-current] {border-color:#9c9ca2;background:var(--watch-raised,#242429)}
.komi-order-v2 .kw-art-frame {
    display:block;width:100%;aspect-ratio:16/9;border-radius:7px;overflow:hidden;
    background:#25252b url('/anime-artwork.svg') center / cover no-repeat;
}
.komi-order-v2 .kw-art {display:block;width:100%;height:100%;object-fit:cover;object-position:center 38%}
.komi-order-v2 .kw-copy {display:grid;gap:3px;min-width:0;overflow-wrap:anywhere}
.komi-order-v2 .kw-eyebrow {color:#c2c2c9;font:650 11px/1.25 Inter,sans-serif}
.komi-order-v2 .kw-name {color:#f5f5f5;font:750 14px/1.26 Manrope,Inter,sans-serif}
.komi-order-v2 .kw-meta {color:#c2c2c9;font:500 11px/1.3 Inter,sans-serif}
.komi-order-v2 .kw-current {
    justify-self:start;padding:2px 6px;border-radius:999px;background:#f5f5f5;color:#16161a;
    font:750 10px/1.3 Inter,sans-serif;
}
.komi-order-v2 .kw-arrow {color:#e5e5e8;font:650 18px/1 Inter,sans-serif}
.komi-order-v2 .kw-status {margin:10px 0 0;color:#bdbdc4;font:500 12px/1.45 Inter,sans-serif}
.komi-order-v2 .kw-status:first-child,.komi-order-v2 .kw-list:empty + .kw-status {margin-top:0}
.komi-order-v2 .kw-subheading {margin:14px 0 7px;color:#c2c2c9;font:650 12px/1.3 Inter,sans-serif}
.komi-order-v2 .kw-extra {margin:10px 0 0}
.komi-order-v2 .kw-extra > summary {
    display:flex;align-items:center;justify-content:space-between;gap:10px;min-height:44px;
    padding:5px 9px;border-radius:9px;color:#e5e5e8;font:650 12px/1.3 Inter,sans-serif;
}
.komi-order-v2 .kw-extra[open] > summary {margin-bottom:6px}
@media(max-width:640px) {
    .komi-order-v2 .kw-summary{gap:8px;padding-inline:9px}
    .komi-order-v2 .kw-summary-icon{flex-basis:28px;min-height:28px}
    .komi-order-v2 .kw-content{padding:8px 8px 11px}
    .komi-order-v2 .kw-timeline .kw-item{grid-template-columns:22px minmax(0,1fr);gap:5px}
    .komi-order-v2 .kw-timeline .kw-item:not(:only-child)::before{left:10.5px}
    .komi-order-v2 .kw-order-dot{width:22px;height:22px;font-size:10px}
    .komi-order-v2 .kw-card{grid-template-columns:54px minmax(0,1fr) auto;gap:7px;padding:7px}
    .komi-order-v2 .kw-name{font-size:13px}
    .komi-order-v2 .kw-arrow{font-size:15px}
}
@media(prefers-reduced-motion:reduce) {
    .komi-order-v2 :is(.kw-summary,.kw-card) {transition:none}
}
`;
        document.head.append(style);
    }
    const make = (tag,text='',cls='') => { const el=document.createElement(tag); el.textContent=text; if(cls)el.className=cls; return el; };
    const panel = make('details','','kw-panel');
    const summary = make('summary','','kw-summary');
    const icon = make('span','','kw-summary-icon');
    icon.setAttribute('aria-hidden','true');
    icon.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M9 5h11m-11 7h11M9 19h11M4 5h.01M4 12h.01M4 19h.01"/></svg>';
    const heading = make('span','Порядок просмотра','kw-heading');
    heading.id='komiOrderHeading';
    const count = make('span','','kw-count');
    count.hidden=true;
    const chevron = make('span','','kw-chevron');
    chevron.setAttribute('aria-hidden','true');
    summary.append(icon,heading,count,chevron);
    const content=make('div','','kw-content');
    content.id='komiOrderContent';
    function createList(label,timeline=false) {
        const list=make(timeline?'ol':'ul','',timeline?'kw-list kw-timeline':'kw-list');
        list.setAttribute('role','list');
        list.setAttribute('aria-label',label);
        return list;
    }
    const row=createList('Основная последовательность',true);
    const status=make('p','','kw-status');status.setAttribute('role','status');
    content.append(row,status);
    panel.append(summary,content);
    section.setAttribute('aria-labelledby',heading.id);
    section.replaceChildren(panel);
    function setCount(total) {
        count.hidden=!total;
        count.textContent=total?'Частей: '+total:'';
    }
    const id = Number(anime.shikimoriId || anime.id);
    const activeSeason = Number(window.komiActiveSeason);
    function add(parent,{label,name='',subtitle='',image='',action=null,href='',current=false,external=false}) {
        const item=make('li','','kw-item');
        if(current)item.classList.add('is-current');
        if(parent.classList.contains('kw-timeline')){
            const marker=make('span',String(parent.children.length+1).padStart(2,'0'),'kw-order-dot');
            marker.setAttribute('aria-hidden','true');
            item.append(marker);
        }
        const el=make(current?'div':href?'a':action?'button':'div','','kw-card');
        if(current)el.setAttribute('aria-current','step');
        if(!current && href) { el.href=href; if(external){el.target='_blank';el.rel='noopener noreferrer';} }
        if(!current && action) {
            if(!href)el.type='button';
            el.addEventListener('click',event=>{
                if(href && (event.button!==0||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey))return;
                if(href)event.preventDefault();
                action();
            });
        }
        const frame=make('span','','kw-art-frame');frame.setAttribute('aria-hidden','true');
        const raw=komiSafeUrl(image);
        if(raw){
            const img=make('img','','kw-art');img.alt='';img.loading='lazy';img.decoding='async';
            const cached=typeof komiCachedPosterUrl==='function'?komiCachedPosterUrl(raw,360):raw;
            img.addEventListener('error',()=>{if(img.getAttribute('src')!==raw){img.src=raw;}else{img.remove();}});
            img.src=cached||raw;frame.append(img);
        }
        const copy=make('span','','kw-copy');
        copy.append(make('span',label,'kw-eyebrow'));
        if(name)copy.append(make('strong',name,'kw-name'));
        if(subtitle)copy.append(make('span',subtitle,'kw-meta'));
        if(current)copy.append(make('span','Выбрана','kw-current'));
        el.append(frame,copy);
        if(!current&&(href||action)) {
            const arrow=make('span',external?'↗':'›','kw-arrow');
            arrow.setAttribute('aria-hidden','true');el.append(arrow);
        }
        item.append(el);
        parent.append(item);
    }
    const localSeasons=seasons.length?seasons:[];
    function localCards(parent) {
        for(const season of localSeasons)add(parent,{label:season+' сезон',name:anime.title,subtitle:season===activeSeason?'':'Перейти к сезону',image:anime.banner||anime.poster,action:()=>openWatchModal(anime.id,season,0),current:season===activeSeason});
    }
    localCards(row);
    setCount(localSeasons.length);
    if (!Number.isSafeInteger(id) || id < 1) { section.hidden=!localSeasons.length; return; }
    status.textContent='Ищем связанные сезоны и фильмы…';
    try {
        const base=await loadKomiAniListTitle(id,true);
        if(!section.isConnected)return;
        const artwork=komiSafeUrl(base.bannerImage)||(!komiSafeUrl(anime.poster)&&komiSafeUrl(base.coverImage?.extraLarge));
        if(artwork&&banner)banner.src=typeof komiCachedPosterUrl==='function'?komiCachedPosterUrl(artwork,1280):artwork;
        const nodes=new Map([[base.id,base]]), links=new Map(), extras=new Map(), visited=new Set(), queue=[base];
        let incomplete=false;
        while(queue.length && visited.size<12 && section.isConnected){
            const item=queue.shift();if(visited.has(item.id))continue;visited.add(item.id);
            let detail;
            try {detail=item.id===base.id?base:await loadKomiAniListTitle(item.id);}catch{incomplete=true;continue;}
            nodes.set(detail.id,detail);
            for(const edge of detail.relations?.edges||[]){
                const n=edge.node;if(n?.type!=='ANIME')continue;
                if(['PREQUEL','SEQUEL'].includes(edge.relationType)){
                    nodes.set(n.id,n);
                    const from=edge.relationType==='PREQUEL'?n.id:detail.id;
                    const to=edge.relationType==='PREQUEL'?detail.id:n.id;
                    if(!links.has(from))links.set(from,new Set());links.get(from).add(to);
                    if(!visited.has(n.id)&&!queue.some(x=>x.id===n.id))queue.push(n);
                } else if(['SIDE_STORY','PARENT','SUMMARY','ALTERNATIVE','SPIN_OFF'].includes(edge.relationType)){
                    extras.set(n.id,{node:n,relation:edge.relationType});
                }
            }
        }
        if(!section.isConnected)return;
        if(queue.length)incomplete=true;
        const indegree=new Map([...nodes.keys()].map(k=>[k,0]));
        for(const targets of links.values())for(const t of targets)indegree.set(t,(indegree.get(t)||0)+1);
        const ordered=[];let ambiguous=false;
        const cmp=(a,b)=>(nodes.get(a).seasonYear||9999)-(nodes.get(b).seasonYear||9999)||a-b;
        const ready=[...indegree.keys()].filter(k=>indegree.get(k)===0).sort(cmp);
        while(ready.length){if(ready.length>1)ambiguous=true;const k=ready.shift();ordered.push(k);for(const t of links.get(k)||[]){indegree.set(t,indegree.get(t)-1);if(indegree.get(t)===0){ready.push(t);ready.sort(cmp);}}}
        if(ordered.length!==nodes.size){ambiguous=true;for(const k of nodes.keys())if(!ordered.includes(k))ordered.push(k);}
        const format={MOVIE:'Фильм',TV:'Сериал',TV_SHORT:'Короткий сериал',OVA:'OVA',ONA:'ONA',SPECIAL:'Спецвыпуск'};
        const seriesFormats=new Set(['TV','TV_SHORT','ONA']);
        const numbered=!ambiguous&&!incomplete;
        let seasonIndex=0;
        function part(parent,n,current=false,relation='',label=''){
            const malId=Number(n.idMal);
            const local=animeList.find(x=>Number(x.shikimoriId||x.id)===malId&&malId>0);
            const name=local?.title||n.title?.romaji||n.title?.native||'Связанное аниме';
            const title=label||format[n.format]||'Дополнительная часть';
            const subtitle=[n.seasonYear,relation,current?'':local?'Смотреть': 'Нет в каталоге · AniList'].filter(Boolean).join(' · ');
            const image=[local?.banner,n.bannerImage,local?.poster,n.coverImage?.extraLarge,n.coverImage?.large].find(x=>komiSafeUrl(x))||'';
            const href=local&&Number.isSafeInteger(malId)&&malId>0?'/anime/'+malId+'#player':!local&&Number.isSafeInteger(n.id)&&n.id>0?'https://anilist.co/anime/'+n.id:'';
            add(parent,{label:title,name,subtitle,image,href,external:!local&&!!href,current,action:local?()=>openWatchModal(local.id):null});
        }
        row.replaceChildren();
        setCount(ordered.length);
        for(const k of ordered){
            const n=nodes.get(k);
            const label=seriesFormats.has(n.format)&&numbered?(++seasonIndex)+' сезон':format[n.format]||'Часть';
            part(row,n,k===base.id,'',label);
        }
        if(localSeasons.length>1){
            const label=make('p','Сезоны текущего аниме','kw-subheading');
            const seasonRow=createList('Сезоны текущего аниме');content.insertBefore(label,status);content.insertBefore(seasonRow,status);localCards(seasonRow);
        }
        const optional=[...extras.values()].filter(x=>!nodes.has(x.node.id));
        if(optional.length){
            const labels={SIDE_STORY:'Доп. история',PARENT:'Основная история',SUMMARY:'Пересказ',ALTERNATIVE:'Альтернативная версия',SPIN_OFF:'Спин-офф'};
            const disclosure=make('details','','kw-extra');
            const extraSummary=make('summary');
            const extraChevron=make('span','','kw-chevron');
            extraChevron.setAttribute('aria-hidden','true');
            extraSummary.append(make('span','Дополнительные части · '+optional.length),extraChevron);
            disclosure.append(extraSummary);
            const extraRow=createList('Дополнительные части');
            disclosure.append(extraRow);content.insertBefore(disclosure,status);
            for(const x of optional.sort((a,b)=>(a.node.seasonYear||9999)-(b.node.seasonYear||9999)))part(extraRow,x.node,false,labels[x.relation]);
        }
        status.textContent=incomplete||ambiguous?'Связи AniList: порядок может быть неполным или неоднозначным.':'По связям AniList. Номера сезонов обозначают порядок сериальных частей; официальное деление может отличаться.';
        if(nodes.size===1&&!optional.length&&localSeasons.length<=1)section.hidden=true;
    }catch{if(section.isConnected){status.textContent='Связанные части временно недоступны.';if(!localSeasons.length)section.hidden=true;}}
}
