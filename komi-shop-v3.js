/* Komi shop studio. Catalog, ownership and purchase RPCs retain their existing owners. */
(function(root){
'use strict';
const PAGE_SIZE=24;
// Six 2-column rows are already well beyond the first mobile viewport.
// Shared page URLs keep their existing 24-item increments.
const INITIAL_LIMIT=root.matchMedia?.('(max-width: 767px)')?.matches?12:PAGE_SIZE;
const loadMoreStep=limit=>limit<PAGE_SIZE?PAGE_SIZE-limit:PAGE_SIZE;
const state={owner:null,view:'catalog',category:'all',rarity:'',sort:'default',query:'',affordableOnly:false,hideOwned:false,limit:INITIAL_LIMIT,trial:Object.create(null),sheetOpen:false,filtersOpen:false,earnOpen:false,comparison:'trial',previewMode:'profile',reactionPreview:null,busy:false,status:'',routeRead:false,routeSignature:''};
let latestCtx=null,pendingConfirmation=null,resetPreviewScroll=false,lastTrySelector=null,activePromo=null,dismissedOperation='';
const pendingPromos=new Map();
const catalog=()=>root.KomiShopCatalog?.items||[];
const find=id=>root.KomiShopCatalog?.find(id)||null;
const onSale=p=>!!p&&root.KomiShopCatalog?.isOnSale?.(p.id)===true;
const forSale=()=>catalog().filter(p=>!p.setPiece&&onSale(p));
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const foilTitle=p=>root.KomiShopCatalog?.titleText?.(p)||p?.title||p?.label||'';
const fmt=x=>Number(x||0).toLocaleString('ru-RU');
const icon=(name,size=18)=>root.KomiShopIcons?.solid?.(name,size)||root.KomiShopIcons?.svg(name,size)||'';
const rarityLabels={common:'Обычный',uncommon:'Необычный',rare:'Редкий',epic:'Эпический',legendary:'Легендарный',mythic:'Мифический'};
const rarityOrder={mythic:0,legendary:1,epic:2,rare:3,uncommon:4,common:5};
const seasons=root.KomiShopCatalog?.seasons||[];
const frameOptions={
 rim:{label:'Обод',values:{silk:'Лакированный',porcelain:'Фарфоровый',mechanical:'Механический'}},
 detail:{label:'Декор',values:{none:'Без декора',cranes:'Бумажные журавлики',wings:'Белые крылья',gears:'Шестерёнки'}},
 particles:{label:'Частицы',values:{none:'Без частиц',sparks:'Искры',mist:'Туман',stars:'Звёзды'}}
};
const motionFields={
 intensity:{label:'Интенсивность',values:{full:'Полная',soft:'Мягкая',off:'Без движения'}},
 speed:{label:'Скорость',values:{slow:'Медленно',normal:'Обычно',fast:'Быстро'}},
 particles:{label:'Частицы',values:{on:'Включены',off:'Выключены'}}
};
let season='',frameDesign=null,savedLook='',lookDraft='',toolsOpen=false,appearanceMessage='';
const categories=[['all','Всё'],['frame','Рамки и эффекты аватара'],['banner','Обложки'],['name','Никнеймы'],['title','Титулы'],['overlay','Эффекты'],['shape','Формы аватара'],['plate','Комментарии'],['icon','Значки'],['xp','Полоски уровня'],['mascot','Маскоты'],['showcase','Витрины избранного'],['card','Карточки профиля'],['reaction','Реакции Party'],['aura','Ауры персонажей'],['commentfx','Реакции комментариев']];
const fastCategoryLabels=Object.freeze({all:'Всё',frame:'Рамки',title:'Титулы',name:'Ники',banner:'Обложки',plate:'Комментарии',xp:'Полоски уровня',showcase:'Витрины избранного',commentfx:'Реакции',card:'Карточки профиля'});
const sorts=[['default','Подборка Komi'],['new','Сначала новые'],['price-up','Сначала недорогие'],['price-down','Сначала дорогие'],['rarity','По редкости']];
const categoryName=type=>categories.find(c=>c[0]===type)?.[1]||'Оформление';
const canCheckout=()=>root.KomiShopCatalog?.canCheckout?.()===true;
const previewOnly=()=>root.KomiShopCatalog?.isPreview?.()===true;
const narrow=()=>root.matchMedia?.('(max-width: 980px)')?.matches===true;
const normalized=text=>String(text||'').normalize('NFKC').toLocaleLowerCase('ru-RU').replace(/ё/g,'е');
function focusCurrent(selector){
 let target=document.querySelector?.('#shop '+selector);
 const unavailable=node=>!node||node.disabled||node.hidden||node.closest?.('[hidden]')||(narrow()&&node.closest?.('.sv3-fitting:not(.has-content)'));
 if(unavailable(target))target=document.querySelector?.('#shop '+(narrow()?'.sv3-fitting.has-content [data-v3-sheet]':'.sv3-fitting-head h2'));
 if(unavailable(target))target=document.querySelector?.('#shop [data-v7-search]');
 target?.focus?.({preventScroll:true});
}
function selected(){return Object.values(state.trial).map(find).filter(p=>p&&p.type!=='reaction');}
function priceOf(items,store){const owned=new Set(store?.owned||[]);return items.reduce((sum,p)=>sum+(owned.has(p.id)?0:Number(p.cost)),0);}
function inShop(){return (typeof currentView==='undefined'||currentView==='shop')&&(!root.location?.href||root.location.pathname==='/shop'||String(root.location.hash||'').toLowerCase()==='#shop');}
function route(read=false,replace=false){
 try{
  if(!root.location?.href||!root.history?.replaceState)return;
  const url=new URL(root.location.href);
  state.routeSignature=url.href;
  if(url.pathname!=='/shop'&&url.hash.toLowerCase()!=='#shop')return;
  if(read){
   const q=url.searchParams;
   state.view=q.get('shop_owned')==='1'?'owned':'catalog';
   const category=q.get('shop_category');
   season=seasons.some(([id])=>id===q.get('shop_collection'))?q.get('shop_collection'):'';
   state.category=(!q.has('shop_collection')||season)&&categories.some(x=>x[0]===category)&&
     (state.view==='owned'||['all','frame','plate','xp','showcase','commentfx'].includes(category)||forSale().some(p=>p.type===category))?category:'all';
   const rarity=q.get('shop_rarity');
   state.rarity=Object.hasOwn(rarityLabels,rarity)?rarity:'';
   state.sort=sorts.some(x=>x[0]===q.get('shop_sort'))?q.get('shop_sort'):'default';
   state.query=(q.get('shop_q')||'').slice(0,100);
   state.affordableOnly=q.get('shop_available')==='1';state.hideOwned=q.get('shop_hide_owned')==='1';
   state.limit=q.has('shop_page')?Math.min(240,Math.max(1,Number(q.get('shop_page'))||1))*PAGE_SIZE:INITIAL_LIMIT;
   return;
  }
  const values={shop_owned:state.view==='owned'?'1':'',shop_category:state.category==='all'?'':state.category,shop_rarity:state.rarity,shop_sort:state.sort==='default'?'':state.sort,shop_q:state.query,shop_collection:season,shop_available:state.affordableOnly?'1':'',shop_hide_owned:state.hideOwned?'1':'',shop_page:state.limit>INITIAL_LIMIT?String(Math.ceil(state.limit/PAGE_SIZE)):''};
  for(const [key,value] of Object.entries(values)){if(value)url.searchParams.set(key,value);else url.searchParams.delete(key);}
  if(url.href!==root.location.href){
   const method=!replace&&typeof root.history.pushState==='function'?'pushState':'replaceState';
   root.history[method](root.history.state,'',url.pathname+url.search+url.hash);
  }
  state.routeSignature=url.href;
 }catch{/* A restricted history surface must not prevent browsing. */}
}
function availableCategories(ctx){
 const items=state.view==='owned'?catalog().filter(p=>ctx?.store?.owned?.includes(p.id)):forSale();
 return categories.filter(([id])=>id==='all'||id===state.category||items.some(p=>p.type===id));
}
function browseFilters(fastCategories){
 return [
  !fastCategories.some(([id])=>id===state.category)&&categoryName(state.category),
  seasons.find(([id])=>id===season)?.[1],
  state.sort!=='default'&&sorts.find(([id])=>id===state.sort)?.[1],
  state.hideOwned&&state.view==='catalog'&&'Скрыть купленные'
 ].filter(Boolean);
}
function resetFilters(){season='';state.category='all';state.rarity='';state.sort='default';state.query='';state.affordableOnly=false;state.hideOwned=false;state.limit=INITIAL_LIMIT;}
function currentItems(ctx){
 const owned=new Set(ctx.store?.owned||[]),query=normalized(state.query.trim());
 let items=catalog().filter(p=>(state.category==='all'||p.type===state.category)&&
  (!state.rarity||(p.rarity||'common')===state.rarity)&&
  (state.view==='owned'?owned.has(p.id):onSale(p)&&!p.setPiece)&&(!season||p.collection===season)&&
  (state.view==='owned'||!state.hideOwned||!owned.has(p.id))&&
  (!state.affordableOnly||(!!ctx.owner&&!!ctx.store&&(owned.has(p.id)||Number(p.cost)<=Number(ctx.store.balance))))&&
  (!query||normalized([p.label,p.title,p.description,p.character,p.anime,categoryName(p.type)].join(' ')).includes(query)));
 if(state.sort==='price-up')return items.sort((a,b)=>a.cost-b.cost||a.label.localeCompare(b.label,'ru'));
 if(state.sort==='price-down')return items.sort((a,b)=>b.cost-a.cost||a.label.localeCompare(b.label,'ru'));
 if(state.sort==='rarity')return items.sort((a,b)=>(rarityOrder[a.rarity]??6)-(rarityOrder[b.rarity]??6)||a.cost-b.cost);
 if(state.sort==='new')return items.sort((a,b)=>String(b.introducedAt||'').localeCompare(String(a.introducedAt||'')));
 // Alternate supported slots so the first page shows complete looks, not only frames.
 const ordered=[],groups=categories.slice(1).map(([type])=>items.filter(p=>p.type===type).sort((a,b)=>String(b.introducedAt||'').localeCompare(String(a.introducedAt||''))));
 for(let row=0;groups.some(group=>group.length>row);row++)for(const group of groups)if(group[row])ordered.push(group[row]);
 return ordered;
}
function selectedList(store,busy=false){
 const items=selected(),owned=new Set(store?.owned||[]);
 if(!items.length)return '';
 return '<div class="sv3-selection-list">'+items.map(p=>'<div class="sv3-selection-chip"><span><small>'+esc(categoryName(p.type))+'</small>'+esc(p.label)+'</span><span>'+ (owned.has(p.id)?'Куплено':fmt(p.cost)+' AC')+'</span><button type="button" data-v3-remove="'+esc(p.type)+'" aria-label="Убрать '+esc(p.label)+'"'+(busy?' disabled':'')+'>×</button></div>').join('')+'</div>';
}
const demoFavoriteArt=Object.freeze([
 {title:'Фрирен',poster:'/assets/collection/frieren/frieren.webp'},
 {title:'Стальной алхимик',poster:'/assets/collection/alchemist/edward.webp'},
 {title:'Клинок, рассекающий демонов',poster:'/assets/collection/demon/tanjiro.webp'}
]);
function safePoster(raw){
 if(typeof raw!=='string'||!raw.trim()||raw.length>2048)return '';
 try{
  const url=new URL(raw,root.location?.origin);
  if(url.username||url.password)return '';
  return url.protocol==='https:'||url.origin===root.location?.origin?esc(url.href):'';
 }catch{return '';}
}
function cinemaPosters(favorites=[],cosmeticClass='showcase-personal-cinema'){
 const favoritesList=(Array.isArray(favorites)?favorites:[]).filter(x=>x&&String(x.title||'').trim()).slice(0,3);
 const example=!favoritesList.length, shown=example?demoFavoriteArt:favoritesList;
 return '<span class="komi-display-shelf komi-shop-showcase-demo komi-store-'+esc(cosmeticClass)+'" data-komi-showcase-kind="'+(example?'sample':'favorites')+'">'+
 '<span class="komi-display-shelf-head"><b>Топ избранного</b><small>'+(example?'Пример':shown.length+' / 3')+'</small></span>'+
 '<span class="komi-display-reels">'+shown.map(x=>{
  const poster=safePoster(x.poster),title=String(x.title).slice(0,155);
  return '<span class="komi-display-film komi-cinema-poster" title="'+esc(title)+'">'+(poster?'<img data-komi-display-poster src="'+poster+'" width="72" height="100" loading="lazy" decoding="async" referrerpolicy="no-referrer" alt="">':'')+
  '<b>'+esc(title)+'</b></span>';
 }).join('')+'</span></span>';
}
function xpPanel(product,actual){
 const demo=!Number.isSafeInteger(actual?.level)||actual.level<1||!Number.isSafeInteger(actual.progress)||actual.progress<0||actual.progress>=500;
 const level=demo?8:actual.level, value=demo?330:actual.progress;
 return '<span class="komi-display-xp komi-store-'+esc(product.cosmeticClass)+'" data-komi-xp-kind="'+(demo?'sample':'verified')+'">'+
 '<span class="komi-display-xp-seal" aria-hidden="true"><em>УР.</em><b>'+fmt(level)+'</b></span>'+
 '<span class="komi-display-xp-main"><span class="komi-display-xp-heading"><b>Уровень '+fmt(level)+'</b><small>'+(demo?'Пример':fmt(value)+' / 500 XP')+'</small></span>'+
 '<span class="komi-display-xp-track"><progress aria-label="'+(demo?'Пример оформления XP':'Опыт до следующего уровня')+'" max="500" value="'+value+'">'+value+' из 500 XP</progress>'+
 '<span class="komi-display-checkpoints" aria-hidden="true">'+[125,250,375,500].map(point=>'<i'+(value>=point?' data-reached':'')+'></i>').join('')+'</span></span>'+
 '<small class="komi-display-xp-next">До уровня '+fmt(level+1)+': <b>'+fmt(500-value)+' XP</b></small></span></span>';
}
function safeAvatar(url){
 try{const parsed=new URL(url);return parsed.protocol==='https:'?esc(parsed.href):'';}catch{return '';}
}
function initialAvatar(avatar,name){
 return avatar?'<img src="'+avatar+'" alt="" loading="lazy" data-sv3-user-avatar><span hidden>'+esc((name||'K').charAt(0).toUpperCase())+'</span>':
 '<span aria-hidden="true">'+esc((name||'K').charAt(0).toUpperCase())+'</span>';
}
function frameParticles(frame){
 return frame?.shopWave?'<i class="komi-wave-fx" aria-hidden="true"></i>':'';
}
function normalizeDesign(value){
 if(!value||!Object.entries(frameOptions).every(([key,field])=>Object.hasOwn(field.values,value[key])))return null;
 return Object.fromEntries(Object.keys(frameOptions).map(key=>[key,value[key]]));
}
function localLooks(owner){
 if(!owner)return [];
 try{
  const rows=JSON.parse(root.localStorage?.getItem('komi:shop-looks:'+owner)||'[]');
  return Array.isArray(rows)?rows.filter(row=>typeof row?.id==='string'&&typeof row.label==='string'&&Array.isArray(row.items)).slice(0,8):[];
 }catch{return [];}
}
function writeLooks(owner,looks){
 try{root.localStorage.setItem('komi:shop-looks:'+owner,JSON.stringify(looks));return true;}catch{return false;}
}
function selectFields(fields,values,attribute){
 return Object.entries(fields).map(([key,{label,values:options}])=>
  '<label><span>'+esc(label)+'</span><select '+attribute+'="'+key+'">'+Object.entries(options).map(([id,name])=>
   '<option value="'+id+'"'+(values?.[key]===id?' selected':'')+'>'+esc(name)+'</option>').join('')+'</select></label>').join('');
}
function appearanceTools(ctx){
 const looks=localLooks(ctx.owner),settings=root.KomiShopCatalog?.motion?.();
 const ranges=(root.KomiShopCatalog?.rarityPrices||[]).map(([id,low,high])=>'<li data-rarity="'+id+'">'+esc(rarityLabels[id])+' <strong>'+low+'–'+high+' AC</strong></li>').join('');
 return '<details class="sv-wave-tools"'+(toolsOpen?' open':'')+'><summary>Образы и анимация</summary><div class="sv-wave-tool-grid">'+
 (ctx.waveReady&&ctx.owner&&root.KomiPremiumStore?.frameDesign?.(ctx.owner)?'<section><h3>Текущая рамка</h3><button type="button" data-wave-clear-design'+(ctx.busy||state.busy?' disabled':'')+'>Снять свою рамку</button></section>':'')+
 '<section><h3>Сохранённые образы</h3>'+(ctx.owner?'<label><span>Название образа</span><input type="text" data-wave-look-name maxlength="40" autocomplete="off" value="'+esc(lookDraft)+'" placeholder="Например, Ночной город"></label>'+
 '<button type="button" data-wave-save'+(!selected().length&&!frameDesign||looks.length>=8||ctx.busy||state.busy?' disabled':'')+'>Сохранить текущую примерку</button>'+
 (looks.length?'<label><span>Мои образы на этом устройстве</span><select data-wave-look><option value="">Выбрать образ</option>'+looks.map(row=>'<option value="'+esc(row.id)+'"'+(savedLook===row.id?' selected':'')+'>'+esc(row.label)+'</option>').join('')+'</select></label><div class="sv-wave-actions"><button type="button" data-wave-restore'+(!savedLook||ctx.busy||state.busy?' disabled':'')+'>Примерить образ</button><button type="button" data-wave-delete'+(!savedLook||ctx.busy||state.busy?' disabled':'')+'>Удалить образ</button></div>':'')+
 (looks.length>=8?'<p>Есть восемь образов. Удали один, чтобы сохранить новый.</p>':''):'<button type="button" data-v7-login>Войти, чтобы сохранять образы</button>')+'</section>'+
 '<section><h3>Анимация</h3>'+selectFields(motionFields,settings,'data-wave-motion')+'</section>'+
 '</div><p class="sv-wave-feedback" role="status">'+esc(appearanceMessage)+'</p><details class="sv-wave-rarities"><summary>Редкости и цены</summary><ul>'+ranges+'</ul></details></details>';
}
function fittingStart(){
 state.comparison='trial';state.previewMode='profile';state.sheetOpen=true;state.status='';resetPreviewScroll=true;
}
function revealFitting(){
 if(narrow()){focusCurrent('[data-v3-sheet]');return;}
 const heading=document.querySelector('#shop .sv3-fitting-head h2');
 heading?.focus();heading?.scrollIntoView?.({block:'nearest'});
}
function manageLook(action,section,ctx){
 const looks=localLooks(ctx.owner),row=looks.find(x=>x.id===savedLook);
 if(!ctx.owner||ctx.busy||state.busy)return;
 if(action==='save'){
  if(looks.length>=8||!selected().length&&!frameDesign)return;
  const label=section.querySelector('[data-wave-look-name]')?.value.trim().slice(0,40)||'Образ '+(looks.length+1);
  const id=root.crypto?.randomUUID?.()||Date.now().toString(36);
  if(writeLooks(ctx.owner,[...looks,{id,label,items:selected().map(p=>p.id),design:frameDesign}])){
   savedLook=id;lookDraft='';appearanceMessage='Образ сохранён.';
  }else appearanceMessage='Не удалось сохранить образ в этом браузере.';
 }else if(action==='delete'){
  if(!row)return;
  if(writeLooks(ctx.owner,looks.filter(x=>x.id!==row.id))){savedLook='';appearanceMessage='Образ удалён.';}
  else appearanceMessage='Не удалось удалить образ.';
 }else if(row){
  state.trial=Object.create(null);state.reactionPreview=null;
  const allowed=row.items.map(find).filter(p=>p&&(onSale(p)||ctx.store?.owned?.includes(p.id)));
  for(const p of allowed)state.trial[p.type]=p.id;
  frameDesign=normalizeDesign(row.design);
  fittingStart();
  if(frameDesign)delete state.trial.frame;
  appearanceMessage=allowed.length===row.items.length?'Образ открыт в примерочной.':'Часть предметов больше недоступна.';
  lastTrySelector='[data-wave-restore]';
  if(allowed.length||frameDesign){refresh();revealFitting();}else refresh(lastTrySelector);
  return;
 }
 refresh(action==='save'?'[data-wave-look]':'[data-wave-look-name]');
}
async function equipDesign(ctx,design){
 if(!ctx.owner){if(typeof openAuthModal==='function')openAuthModal('login');return;}
 if(!ctx.waveReady||ctx.busy||state.busy||!inShop()||!root.komiShopSaveFrameDesign)return;
 state.busy=true;state.status='Сохраняем рамку…';refresh();
 try{
  if(await root.komiShopSaveFrameDesign(ctx.owner,design)&&state.owner===ctx.owner){
   if(design)state.status='Своя рамка надета.';
   else{state.status='';appearanceMessage='Своя рамка снята.';}
  }
 }catch(error){
  if(state.owner===ctx.owner){
   const message=error?.message||'Не удалось сохранить рамку.';
   if(design)state.status=message;else appearanceMessage=message;
  }
 }finally{if(state.owner===ctx.owner){
  state.busy=false;
  if(design){refresh();revealFitting();}else refresh('[data-wave-build]');
 }}
}
function visual(product,avatar,name,favorites){
 const cls=esc(product.cosmeticClass||'');
 if(product.type==='commentfx')return commentReaction(product);
 if(product.type==='aura')return '<span class="sv-fx-sample komi-fx-'+cls+'"><b>'+esc(product.symbol||'✧')+'</b><small>'+esc(categoryName(product.type))+'</small></span>';
 if(product.type==='frame')return '<span class="komi-coin-frame komi-store-'+esc(product.frameClass)+'">'+initialAvatar(avatar,name)+frameParticles(product)+'</span>';
 if(product.type==='shape')return '<span class="sv3-shape komi-store-'+cls+'">'+initialAvatar(avatar,name)+'</span>';
 if(product.type==='title')return '<span class="sv3-title-sample" data-komi-title-id="'+esc(product.id)+'">'+esc(foilTitle(product))+'</span>';
 if(product.type==='banner')return '<span class="sv8-banner-context"><span class="store-banner-swatch '+esc(product.bannerClass)+'">KOMI</span><span class="sv8-banner-profile"><span class="sv7-card-avatar">'+initialAvatar(avatar,name)+'</span><span>Твой профиль</span></span></span>';
 if(product.type==='overlay')return '<span class="sv3-overlay-sample komi-preview-cover'+(product.id==='overlay_station_rain'?' sv10-station-rain-sample':'')+'"><span class="sv7-cover-motif" aria-hidden="true"></span><span class="komi-shop-overlay-layer '+cls+'"></span><span class="sv7-cover-title">KOMI ANIME</span></span>';
 if(product.type==='reaction')return '<span class="komi-shop-reaction-swatch">'+(product.reactions||[]).map(x=>'<span role="img" aria-label="'+esc(x.label||x.id||'Реакция')+'">'+(root.KomiShopReactions?.render(x.emoji)||esc(x.label||'Реакция'))+'</span>').join('')+'</span>';
 if(product.type==='showcase')return cinemaPosters(favorites,product.cosmeticClass);
 if(product.type==='icon')return '<span class="sv7-icon-example"><span>Твой ник</span><span class="komi-shop-icon-swatch komi-store-'+cls+'">'+esc(product.symbol||'✧')+'</span></span>';
 if(product.type==='card')return '<span class="komi-shop-mini-swatch sv7-card-example komi-store-'+cls+'"><span class="sv7-card-avatar">'+initialAvatar(avatar,name)+'</span><span><strong>Твой профиль</strong><small>Участник Komi</small></span></span>';
 if(product.type==='name')return '<span class="sv3-name-sample komi-store-'+cls+'">Твой никнейм</span>';
 if(product.type==='plate')return '<span class="sv3-plate-sample komi-store-'+cls+'"><strong>Твой ник</strong><span>Ещё одну серию?</span></span>';
 if(product.type==='mascot')return '<span class="sv3-mascot-sample"><i class="komi-profile-mascot komi-store-'+cls+'"></i></span>';
 if(product.type==='xp')return xpPanel(product);
 return '<span>KOMI</span>';
}
// The same renderer still owns card actions and purchase confirmation.
const animeSets=()=> [...(root.KomiShopCatalog?.waveSets||[]),...(root.KomiShopCatalog?.animatedSets||[])].filter(set=>set.items.every(id=>onSale(find(id))));
function setGallery(ctx,avatar,name){
 if(state.view!=='catalog'||state.category!=='all'||season||state.rarity||state.query.trim()||!state.affordableOnly&&(state.hideOwned||state.sort!=='default'))return '';
 const balance=ctx.store?.balance,owned=new Set(ctx.store?.owned||[]);
 if(state.affordableOnly&&(!ctx.owner||balance==null||!Number.isFinite(Number(balance))))return '';
 const sets=animeSets().map(set=>{
     const products=set.items.map(find);
     return {set,products,cost:priceOf(products,ctx.store),ownedCount:products.filter(p=>owned.has(p.id)).length};
   }).filter(row=>!state.affordableOnly||row.cost<=Number(balance)&&(!state.hideOwned||row.ownedCount<row.products.length));
 if(!sets.length)return '';
 const sectionTitle=state.affordableOnly?'Наборы по твоему балансу':'Аниме-наборы';
 return '<section class="sv-animated-sets" aria-labelledby="svWaveSets"><h2 id="svWaveSets" tabindex="-1">'+sectionTitle+'</h2><div class="sv-animated-set-grid">'+sets.map(({set,products,cost,ownedCount})=>
   '<article class="sv-animated-set '+esc(set.className)+'"><div class="sv-animated-set-art'+(set.shopWave?' komi-wave-synergy':'')+'">'+visual(products[0],avatar,name)+(set.shopWave?'':visual(products[2],avatar,name))+'</div>'+
   '<h3>'+esc(set.label)+'</h3><p>'+esc(set.description||products.map(p=>p.label).join(' · '))+'</p>'+
   '<p class="sv15-set-quote"><strong>'+(ownedCount?cost===0?'Уже в коллекции':'За недостающие: '+fmt(cost)+' AniCoin':'Набор: '+fmt(cost)+' AniCoin')+'</strong>'+
   (ownedCount?'<span>'+ownedCount+' из '+products.length+' уже есть</span>':'')+'</p>'+
   '<button type="button" data-animated-set="'+esc(set.id)+'"'+(ctx.busy||state.busy?' disabled':'')+'>Примерить набор</button></article>').join('')+'</div></section>';
}
const sceneLabels=Object.freeze({
 frame:'Профиль · рамка аватара',banner:'Профиль · обложка',name:'Профиль · стиль ника',
 title:'Профиль · титул',overlay:'Профиль · эффект обложки',shape:'Профиль · форма аватара',
 plate:'Под аниме · комментарий',icon:'Профиль · значок рядом с ником',xp:'Профиль · полоска XP',
 mascot:'Профиль · маскот',showcase:'Профиль · витрина избранного',card:'Профиль · карточка при наведении',
 reaction:'Watch Party · реакции',aura:'Коллекция · открытые герои',commentfx:'Под аниме · реакция'
});
function portrait(avatar,name){
 return '<span class="sv7-card-avatar">'+initialAvatar(avatar,name)+'</span>';
}
function contextStrip(avatar,name,caption){
 return '<span class="sv9-context-strip">'+portrait(avatar,name)+'<span><b>Твой профиль</b><small>'+esc(caption)+'</small></span></span>';
}
const commentExcerpts=Object.freeze({
 'plate-editor-note':'После титров есть ещё одна сцена.',
 'plate-train-window':'Минута тишины сказала больше, чем диалог.',
 'plate-projection-booth':'Этот кадр хочется поставить на паузу.',
 'plate-manga-bubble':'У героя на лице написано: «Опять?»',
 'plate-letter':'Тихий эпизод, который хочется пересмотреть.',
 'plate-isekai':'Квест принят: досмотреть до утра.',
 'plate-edge':'Музыка в финале попала точно в момент.',
 'plate-notebook':'Записал себе: вернуться к этой серии.'
});
function commentReaction(product,interactive=false){
 const element=interactive?'button':'span',cls=esc(product.cosmeticClass||'');
 return '<'+element+' class="komi-comment-fx-chip komi-comment-v17-chip komi-fx-'+cls+'"'+
 (interactive?' type="button" data-v17-replay aria-label="Повторить анимацию: '+esc(product.label)+'"':'')+
 '><i class="komi-react-glyph" aria-hidden="true">'+esc(product.symbol||'✧')+'</i><span class="komi-react-count" aria-hidden="true">1</span></'+element+'>';
}
function commentScene({plate,reaction,avatar,name,nameStyle,compact=false}){
 const tone=plate?.cosmeticClass||'';
 const excerpt=commentExcerpts[tone]||'Вот ради таких финалов и смотришь дальше.';
 return '<div class="komi-written-comment'+(compact?' sv17-comment-tile':'')+(tone?' komi-store-'+esc(tone):'')+'">'+
 '<div class="komi-written-head"><span class="komi-written-avatar" aria-hidden="true">'+initialAvatar(avatar,name)+'</span>'+
 '<strong class="komi-written-name'+(nameStyle?' komi-store-'+esc(nameStyle.cosmeticClass):'')+'">'+esc(name)+'</strong>'+
 '<span class="komi-written-time">Серия 4</span></div>'+
 '<p class="komi-written-body">'+esc(excerpt)+'</p>'+
 (reaction?'<div class="komi-comment-fx-row">'+commentReaction(reaction,!compact)+'</div>':'')+'</div>';
}
function cardArtwork(p,avatar,name,favorites){
 const artwork=visual(p,avatar,name,favorites);
 let content;
 switch(p.type){
  case 'frame':
  case 'shape':
   content='<span class="sv9-headshot">'+artwork+'<span class="sv9-mini-id">Твой аватар</span></span>';break;
  case 'banner':
   content=artwork;break;
  case 'overlay':
   content='<span class="sv9-cover-shot">'+artwork+contextStrip(avatar,name,'Обложка с эффектом')+'</span>';break;
  case 'title':
   content='<span class="sv11-title-stage"><span class="sv14-profile-sign">'+portrait(avatar,name)+'<b>'+esc(name)+'</b></span>'+artwork+'</span>';break;
  case 'name':
   content='<span class="sv9-name-shot">'+portrait(avatar,name)+artwork+'</span>';break;
  case 'icon':
   content='<span class="sv9-name-shot">'+portrait(avatar,name)+artwork+'</span>';break;
  case 'xp':
   content=artwork;break;
  case 'mascot':
   content='<span class="sv9-mascot-shot">'+contextStrip(avatar,name,'Шапка профиля')+artwork+'</span>';break;
  case 'plate':
   content=commentScene({plate:p,avatar,name:name||'Зритель Komi',compact:true});break;
  case 'commentfx':
   content=commentScene({reaction:p,avatar,name:name||'Зритель Komi',compact:true});break;
  case 'showcase':
   content=artwork;break;
  case 'card':
   content='<span class="sv9-hover-shot">'+artwork+'</span>';break;
  case 'reaction':
   content='<span class="sv9-party-shot"><span class="sv9-screen-mark">'+icon('movie',13)+' Watch Party</span>'+artwork+'</span>';break;
  default:content=artwork;
 }
 return '<div class="sv9-plate" data-sv9-kind="'+esc(p.type)+'" aria-hidden="true">'+content+'</div>';
}

function preview(store,avatar,name,favorites,xpProgress){
 const current=type=>find((state.comparison==='trial'?state.trial[type]:null)||store?.[type+'_id'])||null;
 const aura=current('aura'),commentfx=current('commentfx');
 const frame=current('frame'),shape=current('shape'),title=current('title'),
 banner=current('banner'),overlay=current('overlay'),plate=current('plate'),nameStyle=current('name');
 const selectedIcon=current('icon'),xp=current('xp'),mascot=current('mascot'),
 showcase=current('showcase'),cardStyle=current('card');
 const sets=root.KomiShopCatalog?.activeSets?.(Object.fromEntries(
   categories.map(([type])=>[type+'_id',current(type)?.id||null])
 ))||[];
 const wave=sets.find(set=>set.shopWave),design=state.comparison==='trial'&&frameDesign||!frame&&normalizeDesign(root.KomiPremiumStore?.frameDesign?.(state.owner));
 return '<div class="sv7-preview-panel" id="sv7ProfilePreview"'+(state.previewMode==='profile'?'':' hidden')+'><div class="sv3-profile'+(wave?' komi-wave-synergy '+esc(wave.className):'')+'"'+'>'+
 '<div class="sv3-profile-cover '+(banner?'komi-store-'+esc(banner.bannerClass):'')+'">'+
 (overlay?'<span class="komi-shop-overlay-layer '+esc(overlay.cosmeticClass)+'"></span>':'')+
 '<span class="sv3-cover-word">KOMI ANIME</span></div>'+
 '<div class="sv3-profile-details">'+
 '<span class="sv3-profile-avatar '+(frame&&!design?'komi-store-'+esc(frame.frameClass):'')+'">'+
 '<span class="sv3-avatar-cut '+(shape?'komi-store-'+esc(shape.cosmeticClass):'')+'">'+initialAvatar(avatar,name)+'</span>'+
 (design?'<i class="komi-wave-design" data-rim="'+esc(design.rim)+'" data-detail="'+esc(design.detail)+'" data-particles="'+esc(design.particles)+'" aria-hidden="true"></i>':frameParticles(frame))+'</span>'+
 (mascot?'<span class="sv3-profile-mascot komi-profile-mascot komi-store-'+esc(mascot.cosmeticClass)+'"></span>':'')+
 '<div class="sv3-profile-name"><strong class="'+(nameStyle?'komi-store-'+esc(nameStyle.cosmeticClass):'')+'">'+esc(name)+'</strong>'+
 (selectedIcon?' <span class="komi-store-'+esc(selectedIcon.cosmeticClass)+'">'+esc(selectedIcon.symbol||'✧')+'</span>':'')+'</div>'+
 '<div class="sv3-profile-title">'+(title?'<span class="sv3-title-sample" data-komi-title-id="'+esc(title.id)+'">'+esc(foilTitle(title))+'</span>':'Участник сообщества Komi')+'</div>'+
 (xp?'<div class="komi-display-xp-fitting">'+xpPanel(xp,xpProgress)+'</div>':'')+
 (sets.length?'<p class="sv3-set-active">✦ Сет: '+sets.map(x=>esc(x.label)).join(', ')+'</p>':'')+
 ((showcase||cardStyle)?'<div class="sv3-extra-samples">'+(showcase?'<div class="komi-display-showcase-fitting">'+visual(showcase,avatar,name,favorites)+'</div>':'')+
 (cardStyle?'<div><small>Карточка профиля</small>'+visual(cardStyle,avatar,name)+'</div>':'')+'</div>':'')+
 ([aura].some(Boolean)?'<div class="sv-fx-preview-grid">'+[aura].filter(Boolean).map(p=>visual(p,avatar,name)).join('')+'</div>':'')+
 '</div></div></div>'+
 '<div class="sv7-preview-panel" id="sv7CommentPreview"'+(state.previewMode==='comment'?'':' hidden')+'>'+
 '<p class="sv17-comment-context">'+icon('movie',13)+' Комментарий под серией · пример</p>'+
 commentScene({plate,reaction:commentfx,avatar,name,nameStyle})+
 '<p class="sv7-context-note">'+(commentfx?'Нажми на реакцию, чтобы повторить анимацию. Это только примерка.':'Так будут выглядеть твои сообщения под серией.')+'</p></div>';
}

function card(p,ctx,avatar,name){
 const store=ctx.store,owner=ctx.owner,owned=!!store?.owned?.includes(p.id),equipped=owned&&store?.[p.type+'_id']===p.id;
 const reaction=p.type==='reaction',chosen=reaction?state.reactionPreview===p.id:state.trial[p.type]===p.id;
 const affordable=!!store&&Number(store.balance)>=Number(p.cost),diff=Math.max(0,Number(p.cost)-Number(store?.balance||0));
 const operation=reaction?(owned?'owned':'buy'):equipped?'unequip':owned?'equip':'buy_equip';
 const locked=previewOnly()||(!owned&&!!owner&&!!store&&!canCheckout());
 const label=locked?'Только примерка':!owner?'Войти':!store?(ctx.failedFor?'Нет данных':'Загрузка…'):ctx.busy||state.busy?'Подождите…':reaction&&owned?'Куплено':equipped?'Снять':owned?'Надеть':affordable?'Купить · '+fmt(p.cost)+' AC':'Не хватает '+fmt(diff)+' AniCoin';
 const disabled=locked||!!owner&&(!store||ctx.busy||state.busy||reaction&&owned||!owned&&!affordable);
 const action=label+(owner||locked?': ':', чтобы купить: ')+p.label;
 const badge=equipped?'<span class="sv3-owned">Надето</span>':owned?'<span class="sv3-owned">Куплено</span>':'';
 const context=(sceneLabels[p.type]||'Профиль')+(!onSale(p)?' · Архив':'');
 return '<article class="komi-coin-card sv3-item kc-obsidian-card '+(equipped?'is-equipped ':'')+(chosen?'is-trying':'')+'" data-rarity="'+esc(p.rarity||'common')+'" data-item-id="'+esc(p.id)+'" data-item-type="'+esc(p.type)+'">'+
 '<div class="sv3-item-badges"><span class="komi-shop-rarity">'+esc(rarityLabels[p.rarity]||rarityLabels.common)+'</span>'+badge+'</div>'+
 '<div class="komi-coin-sample sv3-item-scene">'+cardArtwork(p,avatar,name,ctx.favorites)+
 '<button type="button" class="sv3-art-try" data-v3-try-art="'+esc(p.id)+'" aria-label="Открыть примерку: '+esc(p.label)+'" aria-pressed="'+String(chosen)+'"'+(state.busy||ctx.busy?' disabled':'')+'></button></div><span class="kc-card-glare" aria-hidden="true"></span>'+
 '<div class="sv3-item-copy"><p class="sv3-unit-price">'+icon('coins',16)+' <strong>'+fmt(p.cost)+'</strong> <span>AniCoin</span></p>'+
 '<h3>'+esc(p.label)+'</h3><p class="sv7-item-kind">'+esc(p.shopWave||p.profileEdition?p.description||context:context)+'</p>'+
 (p.character&&p.anime?'<p class="sv13-title-origin">'+esc(p.character)+' <span>· '+esc(p.anime)+'</span></p>':'')+'</div>'+
 '<div class="komi-coin-actions sv3-item-actions">'+
 '<button type="button" class="sv15-preview-button" data-v3-try="'+esc(p.id)+'" aria-pressed="'+String(chosen)+'" aria-label="Примерить '+esc(p.label)+'"'+(state.busy||ctx.busy?' disabled':'')+'>'+icon(chosen?'check':'eye',14)+'<span>'+(chosen?'В примерке':'Примерить')+'</span></button>'+
 '<button type="button" class="sv3-primary-buy'+(!owned&&!affordable&&store?' is-insufficient':'')+(owned?' is-owned-action':'')+'" data-shop-item-action="'+esc(p.id)+'" data-shop-operation="'+operation+'" aria-label="'+esc(action)+'"'+(disabled?' disabled':'')+'>'+
 (label.startsWith('Купить · ')?'Купить · <span class="sv15-action-price">'+fmt(p.cost)+' AC</span>':esc(label))+'</button></div></article>';
}
function descriptionFor(type){return {frame:'Обрамление твоей аватарки.',banner:'Фон шапки твоего профиля.',name:'Оформление имени в профиле.',title:'Небольшая подпись под именем.',shape:'Новый силуэт твоей аватарки.',overlay:'Атмосфера поверх обложки.',plate:'Оформление твоих комментариев.',icon:'Значок рядом с именем.',xp:'Оформление полоски опыта.',mascot:'Компаньон в твоём профиле.',showcase:'Оформление любимой тройки аниме.',card:'Стиль карточки профиля.',reaction:'Реакции для совместного просмотра.',aura:'Аура для открытых героев коллекции.',commentfx:'Нажимаемая реакция под комментарием.'}[type]||'Предмет для твоего профиля.';}
function titleGallery(busy){
 const picks=['title_gojo_infinity','title_tanjiro_current','title_frieren_bloom'].map(find).filter(onSale);
 if(!picks.length)return '';
 return '<section class="sv12-gallery" aria-label="Три титула для примерки"><div class="sv12-gallery-copy"><p>KOMI / АНИМЕ-ТИТУЛЫ</p><h2>Выбери свой знак</h2><span>Фанатские титулы по мотивам любимых персонажей. Нажми на знак, чтобы увидеть эффект в профиле.</span></div>'+
 '<div class="sv12-gallery-marks">'+picks.map(p=>'<button type="button" data-v3-try="'+esc(p.id)+'" aria-pressed="'+String(state.trial.title===p.id)+'" aria-label="Примерить '+esc(foilTitle(p))+'"'+(busy?' disabled':'')+'>'+visual(p,'','')+'</button>').join('')+'</div></section>';
}
function layout(ctx){
 const owner=ctx.owner||'',store=ctx.store,avatar=safeAvatar(ctx.avatar),name=String(ctx.displayName||(owner?'Пользователь Komi':'Твой ник')).slice(0,54);
 const products=currentItems(ctx),visible=products.slice(0,state.limit),items=selected(),total=priceOf(items,store),balance=store?.balance??ctx.wallet?.balance;
 const balanceText=owner&&balance!=null&&Number.isFinite(Number(balance))?fmt(balance):'—';
 const ownedCount=catalog().filter(p=>store?.owned?.includes(p.id)).length;
 const checkoutLocked=previewOnly()||total>0&&!!owner&&!!store&&!canCheckout();
 const action=checkoutLocked?'Только примерка':state.busy||ctx.busy?'Подтверждаем…':!owner?'Войти, чтобы купить':!store?(ctx.failedFor?'Баланс недоступен':'Загружаем баланс…'):!items.length?'Выбери предметы':total>Number(store.balance)?'Не хватает '+fmt(total-Number(store.balance))+' AniCoin':total===0?'Надеть выбранное':'Купить и надеть';
 const disabled=checkoutLocked||state.busy||ctx.busy||!!owner&&(!store||!items.length||total>Number(store.balance));
 const notice=previewOnly()?'Предпросмотр оформления. Покупки и подарки здесь отключены.':owner&&store&&!canCheckout()?'Каталог обновляется. Примерка доступна; покупки откроются после подтверждения цен.':'';
 const needsLogin=!owner&&(state.view==='owned'||state.affordableOnly);
 const loadingOwned=state.view==='owned'&&!!owner&&!store;
 const empty=needsLogin?(state.view==='owned'?'Войди, чтобы увидеть свои предметы.':'Войди, чтобы подобрать товары по балансу.'):loadingOwned?(ctx.failedFor?'Не удалось загрузить твои предметы.':'Загружаем твои предметы…'):state.view==='owned'&&!ownedCount?'Здесь появятся твои покупки.':'Ничего не найдено';
 const countable=(state.view==='owned'?catalog().filter(p=>store?.owned?.includes(p.id)):forSale()).filter(p=>!season||p.collection===season);
 const counts=Object.fromEntries(categories.map(([id])=>[id,0]));
 const rarityCounts=Object.fromEntries(Object.keys(rarityLabels).map(id=>[id,0]));
 for(const product of countable){
  if(Object.hasOwn(counts,product.type))counts[product.type]++;
  const rarity=product.rarity||'common';
  if((state.category==='all'||product.type===state.category)&&Object.hasOwn(rarityCounts,rarity))rarityCounts[rarity]++;
 }
 counts.all=countable.length;
 const allowedCategories=availableCategories(ctx);
 const options=allowedCategories.map(([id,label])=>'<option value="'+id+'"'+(state.category===id?' selected':'')+'>'+esc(label)+' · '+counts[id]+'</option>').join('');
 const reaction=find(state.reactionPreview);
 const fastCategories=Object.entries(fastCategoryLabels).filter(([id])=>allowedCategories.some(([key])=>key===id));
 const filters=browseFilters(fastCategories);
 const canReset=!!(filters.length||state.query||state.rarity||state.affordableOnly||state.category!=='all');
 const hasContent=!!(items.length||frameDesign||reaction||(state.sheetOpen&&(state.busy||ctx.busy||state.status||ctx.shopStatus||ctx.retryApplyItem)));
 const canApplyDesign=frameDesign&&ctx.waveReady&&!previewOnly();
 const fittingShowsStatus=hasContent&&(!narrow()||state.sheetOpen);
 const shopMessage=state.status||ctx.shopStatus||'';
 const retryApply=ctx.retryApplyItem?'<button type="button" data-shop-item-action="'+esc(ctx.retryApplyItem)+'" data-shop-operation="equip">Применить купленный предмет</button>':'';
 const cardOperationStatus=!fittingShowsStatus&&(shopMessage||retryApply)&&dismissedOperation!==shopMessage?'<div class="sv16-operation"><p role="status" aria-live="polite">'+esc(shopMessage)+'</p>'+retryApply+'<button type="button" class="sv16-dismiss-operation" data-sv16-dismiss-operation aria-label="Закрыть уведомление">×</button></div>':'';

 const gallery=setGallery(ctx,avatar,name);
 const showWaveNav=forSale().some(p=>p.shopWave);
 const showGallery=state.view==='catalog'&&state.category==='title'&&!state.rarity&&!state.query&&!state.affordableOnly&&!state.hideOwned&&state.sort==='default'&&state.limit===INITIAL_LIMIT;
 const sheetSummary=reaction?(items.length?items.length+' выбрано · '+fmt(total)+' AC + реакции':'Реакции · отдельно'):frameDesign&&items.length===0?'Своя рамка':items.length+' выбрано · '+fmt(total)+' AC';
 return '<section id="shop" class="anicoin-shop komi-shop-v3 komi-shop-v4 komi-shop-v5 komi-shop-studio komi-sv16" data-fitting-active="'+String(hasContent)+'" aria-labelledby="anicoin-title">'+
 '<header class="sv3-topbar"><div class="sv3-heading">'+icon('layers',25)+'<h1 id="anicoin-title">Витрина</h1></div>'+
 '<button type="button" class="sv7-shop-tools-link" data-v7-shop-tools aria-controls="sv7ShopTools">'+icon('coins',16)+' Кошелёк</button>'+
 '<div class="sv7-search" role="search" aria-label="Поиск товаров"><svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4 4"/></svg><label class="sv7-sr-only" for="sv7Search">Найти оформление</label><input type="text" inputmode="search" role="searchbox" id="sv7Search" data-v7-search placeholder="'+(state.view==='owned'?'Поиск предметов':'Поиск оформления')+'" maxlength="100" autocomplete="off" value="'+esc(state.query)+'">'+(state.query?'<button type="button" data-v7-clear-search aria-label="Очистить поиск">×</button>':'')+'</div></header>'+
 (notice?'<p class="sv3-price-notice" role="status">'+esc(notice)+'</p>':'')+
 '<div class="sv7-toolbar">'+
 '<div class="sv14-controls"><div class="sv14-categories" role="group" aria-label="Быстрые категории">'+fastCategories.map(([id,label])=>'<button type="button" data-sv14-category="'+id+'" aria-pressed="'+String(state.category===id)+'">'+esc(label)+'<span class="sv7-category-count" aria-hidden="true">'+counts[id]+'</span></button>').join('')+'</div>'+
 '<label class="sv7-filter-field sv16-mobile-category"><span class="sv7-sr-only">Категория товаров</span><span class="sv7-select"><select data-sv16-category>'+options+'</select>'+icon('chevron',14)+'</span></label>'+
 '<details class="sv14-filters"'+(state.filtersOpen?' open':'')+'><summary>'+icon('sliders',15)+' Фильтры'+(filters.length?' <span>'+filters.length+'</span>':'')+'</summary>'+
 '<div class="sv7-filter-row" data-title-gallery-view="'+state.view+'">'+
 '<label class="sv7-filter-field"><span>Категория</span><span class="sv7-select sv7-category-select"><select data-v7-category-select>'+options+'</select>'+icon('chevron',14)+'</span></label>'+
 '<label class="sv7-filter-field"><span>Сортировка</span><span class="sv7-select sv7-sort-select"><select data-v3-sort>'+sorts.map(([id,label])=>'<option value="'+id+'"'+(state.sort===id?' selected':'')+'>'+label+'</option>').join('')+'</select>'+icon('chevron',14)+'</span></label>'+
 '<label class="sv7-filter-field"><span>Редкость</span><span class="sv7-select"><select data-v7-rarity aria-label="Редкость"><option value="">Любая редкость</option>'+Object.entries(rarityLabels).map(([id,label])=>'<option value="'+id+'"'+(state.rarity===id?' selected':'')+'>'+label+'</option>').join('')+'</select>'+icon('chevron',14)+'</span></label>'+
 (showWaveNav||season?'<label class="sv7-filter-field"><span>Коллекция</span><span class="sv7-select"><select data-wave-season aria-label="Коллекция"><option value="">Все коллекции</option>'+seasons.map(([id,label])=>'<option value="'+id+'"'+(season===id?' selected':'')+'>'+esc(label)+'</option>').join('')+'</select>'+icon('chevron',14)+'</span></label>':'')+
 (owner&&store?'<div class="sv7-toggles"><label class="sv3-hide-toggle"><input type="checkbox" data-v7-affordable'+(state.affordableOnly?' checked':'')+'><span>По моему балансу</span></label>'+(state.view==='catalog'?'<label class="sv3-hide-toggle"><input type="checkbox" data-v3-hide-owned'+(state.hideOwned?' checked':'')+'><span>Скрыть купленные</span></label>':'')+'</div>':'')+'</div></details></div>'+
 '<div class="sv7-facet-strip"><div class="sv7-facets" role="group" aria-label="Статус"><button type="button" data-v7-view="catalog" aria-pressed="'+String(state.view==='catalog'&&!state.affordableOnly&&!state.hideOwned)+'">Любой статус</button>'+
 '<button type="button" data-v7-budget aria-pressed="'+String(state.view==='catalog'&&state.affordableOnly)+'"'+(!owner||!store?' disabled':'')+'>По балансу</button>'+
 '<button type="button" data-v7-view="owned" aria-pressed="'+String(state.view==='owned')+'">Мои предметы'+(store?' <span class="sv7-category-count" aria-hidden="true">'+ownedCount+'</span>':'')+'</button></div>'+
 '<div class="sv7-facets" role="group" aria-label="Редкость"><button type="button" data-v7-rarity-chip="" aria-pressed="'+String(!state.rarity)+'">Любая редкость</button>'+
 Object.entries(rarityLabels).filter(([id])=>rarityCounts[id]||id===state.rarity).map(([id,label])=>'<button type="button" data-v7-rarity-chip="'+id+'" aria-pressed="'+String(state.rarity===id)+'">'+label+'<span class="sv7-category-count" aria-hidden="true">'+rarityCounts[id]+'</span></button>').join('')+'</div></div></div>'+
 '<div class="sv3-layout"><div class="sv3-market"><div class="sv3-market-caption'+(canReset?'':' sv7-sr-only')+'"><h2>'+(state.view==='owned'?'Твои предметы':state.query?'Результаты поиска':state.category==='all'?'Предметы':esc(categoryName(state.category)))+'</h2><span role="status" aria-live="polite">'+(state.view==='owned'?(store?products.length+' в коллекции':''):'Товаров: '+products.length)+'</span>'+
 (canReset?'<button type="button" data-v3-reset-filters>Сбросить фильтры</button>':'')+'</div>'+
 (filters.length?'<ul class="sv7-active-filters" aria-label="Выбранные фильтры">'+filters.map(label=>'<li>'+esc(label)+'</li>').join('')+'</ul>':'')+
 '<div class="komi-coin-grid sv3-product-grid">'+(visible.length?visible.map(p=>card(p,ctx,avatar,name)).join(''):'<div class="sv3-no-results"><h3>'+esc(empty)+'</h3>'+
 (loadingOwned?'':needsLogin?'<button type="button" data-v7-login>Войти</button>':state.view==='owned'&&!ownedCount?'<button type="button" data-v7-browse>Открыть каталог</button>':'<p>Измени запрос или сбрось фильтры.</p>')+'</div>')+'</div>'+
 (products.length>visible.length?'<div class="sv7-load-more"><button type="button" data-v7-more>Показать ещё '+Math.min(loadMoreStep(state.limit),products.length-visible.length)+'</button><span>Показано '+visible.length+' из '+products.length+'</span></div>':'')+'</div>'+
 '<aside class="sv3-fitting'+(hasContent?' has-content':'')+(state.sheetOpen&&hasContent?' is-open':'')+'" aria-label="Примерочная"><button type="button" class="sv3-sheet-toggle" aria-controls="sv7FittingBody" aria-expanded="'+String(state.sheetOpen&&hasContent)+'" data-v3-sheet><span>'+icon('palette',20)+' Примерочная <small>'+esc(sheetSummary)+'</small></span><span class="sv3-sheet-chevron">'+icon('chevron',18)+'</span></button>'+
 (!hasContent?'<div class="sv7-fitting-empty"><div class="sv3-fitting-head"><h2 tabindex="-1">Примерочная</h2>'+icon('palette',20)+'</div><p>Нажми «Примерить» на карточке, чтобы увидеть оформление на своём профиле.</p></div>':'')+
 '<div class="sv3-fitting-body" id="sv7FittingBody"><div class="sv7-fitting-header"><div class="sv3-fitting-head"><h2 tabindex="-1">Примерочная</h2><div class="sv14-fit-actions"><button type="button" class="sv3-reset sv14-close" data-sv14-close aria-label="Свернуть примерочную">×</button><button type="button" class="sv3-reset" data-v3-reset aria-label="Сбросить примерку"'+(!items.length&&!frameDesign&&!reaction||state.busy||ctx.busy?' disabled':'')+'>'+icon('reset',16)+'</button></div></div>'+
 '<div class="sv7-preview-tabs" role="group" aria-label="Где посмотреть оформление"><button type="button" data-v7-preview="profile" aria-controls="sv7ProfilePreview" aria-pressed="'+String(state.previewMode==='profile')+'">Профиль</button><button type="button" data-v7-preview="comment" aria-controls="sv7CommentPreview" aria-pressed="'+String(state.previewMode==='comment')+'">Комментарий</button>'+(reaction?'<button type="button" data-v7-preview="reaction" aria-controls="sv7ReactionPreview" aria-pressed="'+String(state.previewMode==='reaction')+'">Реакции</button>':'')+'</div></div>'+
 '<div class="sv7-fitting-scroll" tabindex="0" role="region" aria-label="Предпросмотр и выбранные предметы">'+(items.length&&state.previewMode!=='reaction'?'<div class="sv14-compare" role="group" aria-label="Сравнить оформление"><button type="button" data-sv14-compare="current" aria-pressed="'+String(state.comparison==='current')+'">Сейчас</button><button type="button" data-sv14-compare="trial" aria-pressed="'+String(state.comparison==='trial')+'">С новым оформлением</button></div>':'')+'<p class="sv7-preview-note">Примерка не меняет твой профиль.</p>'+preview(store,avatar,name,ctx.favorites,ctx.xpProgress)+(reaction?'<div class="sv7-preview-panel" id="sv7ReactionPreview"'+(state.previewMode==='reaction'?'':' hidden')+'><div class="sv5-reaction-preview"><strong>Реакции Watch Party</strong><div class="sv8-party-context"><span class="sv8-party-screen">'+icon('movie',25)+'<small>Совместный просмотр</small></span><span class="sv8-party-chat"><strong>'+esc(name)+'</strong><small>Вот это момент!</small></span>'+visual(reaction,avatar,name)+'</div><p class="sv14-item-note">'+esc(reaction.description||descriptionFor(reaction.type))+'</p><small>'+(store?.owned?.includes(reaction.id)?'Набор уже в коллекции.':fmt(reaction.cost)+' AC · Покупаются отдельно на карточке.')+'</small></div></div>':'')+
 (items.length?'<div class="sv3-selection"><strong>В образе <span>'+items.length+'</span></strong>'+selectedList(store,state.busy||ctx.busy)+'<details class="sv14-selection-details"><summary>О выбранных предметах</summary>'+items.map(p=>'<p><strong>'+esc(p.label)+'</strong><br>'+esc(p.description||descriptionFor(p.type))+'</p>').join('')+'</details></div>':'')+'</div><div class="sv7-checkout-footer">'+'<p class="sv3-status"'+(fittingShowsStatus?' role="status" aria-live="polite"':'')+'>'+esc(shopMessage)+'</p>'+(fittingShowsStatus?retryApply:'')+
 (canApplyDesign?'<button type="button" class="sv3-retry" data-wave-equip-design'+(ctx.busy||state.busy?' disabled':'')+'>Надеть свою рамку</button>':'')+
 (items.length?'<div class="sv3-checkout-info"><span>'+(total===0?'Уже в коллекции':'К оплате')+'</span><strong class="sv3-tabular">'+fmt(total)+' <small>AniCoin</small></strong></div>':frameDesign?'':'<p class="sv3-empty-selection">Нажми «Примерить» на понравившемся товаре.</p>')+
 '<button class="sv3-checkout" type="button" data-v3-checkout'+(!items.length?' hidden':'')+(disabled?' disabled':'')+'>'+icon('bag',18)+' '+esc(action)+'</button>'+(items.length?'<p class="sv3-checkout-note">'+(owner&&store&&total<=Number(store.balance)?'Останется '+fmt(Number(store.balance)-total)+' AniCoin · списание после подтверждения':'Списание только после подтверждения.')+'</p>':'')+'</div></div></aside></div>'+
 '<section class="sv7-shop-tools" id="sv7ShopTools" aria-labelledby="sv7ShopToolsTitle"><h2 id="sv7ShopToolsTitle" tabindex="-1">Кошелёк и настройки</h2>'+
 '<div class="sv3-top-actions"><div class="sv3-balance">'+icon('coins',28)+'<span><small>Твой баланс</small><strong class="sv3-tabular"><span data-shop-wallet>'+balanceText+'</span> <span>AniCoin</span></strong></span></div>'+
 '<div class="sv3-wallet-actions"><details class="sv3-earn"'+(state.earnOpen?' open':'')+'><summary>'+icon('chevron',14)+' Как заработать</summary><div class="sv3-earn-pop"><strong>Как получить AniCoin</strong><p>За каждые 20 минут подтверждённого просмотра — 1 AniCoin. Ежедневные задания тоже приносят награды.</p><p>При активации Premium начисляется разовый бонус 500 AniCoin.</p><a href="/premium.html">Возможности Premium</a></div></details><button type="button" class="sv3-promo-entry" data-v3-promo>'+icon('gift',16)+' Ввести код</button></div></div>'+
 (showWaveNav?'<nav class="sv-wave-nav" aria-label="Разделы оформления"><button type="button" data-wave-open-sets>Аниме-наборы</button><button type="button" data-wave-open-tools>Образы и анимация</button></nav>':'')+
 '<div class="sv7-shop-tools-content"><a class="sv3-packs-entry" href="/packs">'+icon('gift',16)+' Паки персонажей</a></div></section>'+
 (showGallery?titleGallery(ctx.busy||state.busy):'')+gallery+(showWaveNav?appearanceTools(ctx):'')+
 (ctx.failedFor?'<button type="button" data-shop-retry class="sv3-retry">Повторить загрузку баланса и покупок</button>':'')+
 '<details class="sv7-extras"><summary>'+icon('gift',18)+' Подарки '+icon('chevron',16)+'</summary><div class="sv3-shop-extras"><div id="komiShopSocialArea" class="komi-shop-social"></div></div></details>'+cardOperationStatus+'</section>';
}
// A native, body-level dialog keeps its input and focus during hydration.
// The draft is never logged, cached or persisted.
function promoCode(text){
 const hex=String(text||'').normalize('NFKC').toUpperCase().replace(/[\s‐‑‒–—−-]/gu,'').replace(/^KOMI(?:AC)?/,'');
 return /^[0-9A-F]{32}$/.test(hex)?'KOMI-AC-'+hex.match(/.{8}/g).join('-'):'';
}
function promoHasOwner(p){
 const signedIn=typeof currentUser!=='undefined'?currentUser?.authUserId||'':'';
 return state.owner===p.owner&&signedIn===p.owner;
}
const promoIsCurrent=p=>inShop()&&promoHasOwner(p);
function dismissPromo(p,restore=true){
 if(!p||activePromo!==p)return;
 activePromo=null;p.observer?.disconnect();p.dialog.close();p.dialog.remove();
 if(restore&&promoIsCurrent(p))focusCurrent('[data-v3-promo]');
}
function paintPromo(p){
 if(activePromo!==p||!p.input)return;
 const waiting=pendingPromos.has(p.owner);
 p.input.readOnly=waiting;p.submit.disabled=waiting;
 p.form.setAttribute('aria-busy',String(waiting));
 p.submit.textContent=waiting?'Проверяем…':'Активировать';
 p.feedback.dataset.kind=p.kind;
 if(p.feedback.textContent!==p.message)p.feedback.textContent=p.message;
 if(p.kind==='invalid')p.input.setAttribute('aria-invalid','true');else p.input.removeAttribute('aria-invalid');
}
function openPromo(owner,host){
 if(activePromo?.owner===owner)return;
 dismissPromo(activePromo,false);
 const p={owner,kind:'',message:'',dialog:null};
 if(!promoIsCurrent(p))return;
 const shell=document.createElement('template');
 shell.innerHTML='<dialog id="sv3PromoDialog" class="sv3-promo-dialog" aria-labelledby="sv3PromoTitle"><div class="sv3-promo-content">'+
  '<div class="sv3-promo-kicker">'+icon('coins',18)+' Бонус AniCoin</div><h2 id="sv3PromoTitle">Активировать код</h2>'+
  (previewOnly()?'<p>В предпросмотре коды не активируются.</p>':!owner?'<p>Войди в аккаунт Komi, чтобы получить AniCoin по коду.</p><button type="button" class="sv3-promo-submit" data-v3-promo-login autofocus>Войти</button>':
   '<p>Введи одноразовый код. Монеты поступят на твой баланс AniCoin.</p>'+
   '<form class="sv3-promo-form"><label for="sv3PromoCode">Код AniCoin</label><input id="sv3PromoCode" type="text" maxlength="80" autocomplete="off" autocorrect="off" autocapitalize="characters" spellcheck="false" aria-describedby="sv3PromoFeedback" autofocus required>'+
   '<button type="submit" class="sv3-promo-submit">Активировать</button></form><p id="sv3PromoFeedback" class="sv3-promo-feedback" role="status" aria-live="polite"></p>')+
  '<p class="sv3-promo-premium">Код на скидку подписки? <a href="/premium.html">Перейти к Premium</a></p>'+
  '<button type="button" class="sv3-promo-close" data-v3-promo-close>Закрыть</button></div></dialog>';
 p.dialog=shell.content.firstElementChild;
 p.form=p.dialog.querySelector('.sv3-promo-form');
 p.input=p.dialog.querySelector('#sv3PromoCode');
 p.submit=p.dialog.querySelector('button[type="submit"]');
 p.feedback=p.dialog.querySelector('#sv3PromoFeedback');
 if(pendingPromos.has(owner))p.message='Проверяем предыдущую активацию.';
 p.dialog.querySelector('[data-v3-promo-close]')?.addEventListener('click',()=>dismissPromo(p));
 p.dialog.querySelector('[data-v3-promo-login]')?.addEventListener('click',()=>{
  if(!promoIsCurrent(p))return;
  dismissPromo(p,false);
  if(typeof openAuthModal==='function')openAuthModal('login');
 });
 p.dialog.addEventListener('cancel',event=>{event.preventDefault();dismissPromo(p);});
 p.dialog.addEventListener('close',()=>dismissPromo(p));
 p.input?.addEventListener('input',()=>{if(p.message&&!pendingPromos.has(owner)){p.kind='';p.message='';paintPromo(p);}});
 p.form?.addEventListener('submit',event=>{event.preventDefault();void redeemPromo(p);});
 document.body.append(p.dialog);activePromo=p;
 try{p.dialog.showModal();}catch{dismissPromo(p);return;}
 if(typeof MutationObserver==='function'&&host){
  p.observer=new MutationObserver(()=>{if(!promoIsCurrent(p)||!host.isConnected||!host.querySelector('#shop.komi-shop-v3'))dismissPromo(p,false);});
  p.observer.observe(host,{childList:true});
 }
 paintPromo(p);
}
async function redeemPromo(p){
 if(activePromo!==p||!p.owner||!promoIsCurrent(p)||previewOnly()||pendingPromos.has(p.owner))return;
 const code=promoCode(p.input.value);
 if(!code){
  p.kind='invalid';p.message='Проверь код: скопируй его целиком и вставь снова.';paintPromo(p);p.input.focus();return;
 }
 pendingPromos.set(p.owner,p);
 p.kind='';p.message='Проверяем код…';paintPromo(p);
 const tell=(kind,message)=>{if(activePromo===p&&promoIsCurrent(p)){p.kind=kind;p.message=message;paintPromo(p);}};
 const sessionCurrent=session=>session?.user?.id===p.owner&&typeof session.access_token==='string'&&session.access_token.length>0;
 try{
  if(typeof _supabase==='undefined'||!_supabase)throw Error('Unavailable');
  const {data:auth,error:authError}=await _supabase.auth.getSession();
  if(activePromo!==p||!promoIsCurrent(p))return;
  const session=auth?.session;
  if(authError||!sessionCurrent(session)){tell('error','Войди в аккаунт заново и повтори.');return;}
  // Pin this request to the captured session, including if auth switches
  // between the session check and the actual fetch.
  const {data,error}=await _supabase.rpc('komi_redeem_anicoin_code',{p_code:code}).setHeader('Authorization','Bearer '+session.access_token);
  if(!promoHasOwner(p))return;
  const after=await _supabase.auth.getSession();
  if(!promoHasOwner(p))return;
  if(after.error||!sessionCurrent(after.data?.session)){tell('error','Войди в аккаунт заново и проверь баланс.');return;}
  if(error)throw error;
  if(data?.status==='redeemed'||data?.status==='already_redeemed'){
   const amount=Number(data.amount),success=data.status==='redeemed';
   const message=success?(Number.isSafeInteger(amount)&&amount>0?'Начислено '+fmt(amount)+' AniCoin.':'Бонус AniCoin начислен.'):'Этот код уже активирован на твоём аккаунте.';
   if(activePromo===p)p.input.value='';
   tell(success?'success':'notice',message);
   const synced=await root.komiShopReloadStore?.(p.owner,after.data.session.access_token);
   if(!synced)tell(success?'success':'notice',message+' Если баланс не обновился, перезагрузи магазин.');
  }else if(data?.status==='unavailable')tell('error','Этот код больше не действует. Проверь, что используешь актуальный код.');
  else if(data?.status==='invalid')tell('invalid','Проверь код: скопируй его целиком и вставь снова.');
  else throw Error('Unknown response');
 }catch{tell('error','Не удалось подтвердить активацию. Проверь соединение и попробуй снова.');}
 finally{
  if(pendingPromos.get(p.owner)===p)pendingPromos.delete(p.owner);
  if(activePromo?.owner===p.owner&&promoIsCurrent(activePromo)){
   const current=activePromo;
   if(current!==p)current.message='Проверка завершена. Проверь баланс или введи код ещё раз.';
   paintPromo(current);
   if(current.kind==='invalid')current.input.focus();
   if(current.kind==='success'&&current.dialog.contains(document.activeElement))current.dialog.querySelector('[data-v3-promo-close]')?.focus();
  }
 }
}
function refresh(selector){
 if(typeof renderAniCoinShop==='function'&&typeof currentView!=='undefined'&&currentView==='shop')renderAniCoinShop(document.getElementById('mainContainer'));
 if(selector)focusCurrent(selector);
}
function filterChanged(selector,replaceRoute=false){state.limit=INITIAL_LIMIT;route(false,replaceRoute);refresh(selector);}
function tryItem(id,trigger){
 if(state.busy||latestCtx?.busy)return;
 const p=find(id);if(!p||(!onSale(p)&&!latestCtx?.store?.owned?.includes(id)))return;
 const fromArtwork=trigger?.hasAttribute?.('data-v3-try-art');
 if(p.type==='frame')frameDesign=null;
 if(p.type==='reaction'){state.reactionPreview=!fromArtwork&&state.reactionPreview===id?null:id;}
 else{state.trial[p.type]=!fromArtwork&&state.trial[p.type]===id?null:id;}
 lastTrySelector=(trigger?.closest?.('.sv12-gallery')?'.sv12-gallery ':'.sv3-item ')+'[data-v3-try="'+id+'"]';state.comparison='trial';
 const chosen=p.type==='reaction'?state.reactionPreview===id:state.trial[p.type]===id;
 state.previewMode=chosen?(p.type==='reaction'?'reaction':['plate','commentfx'].includes(p.type)?'comment':'profile'):(state.reactionPreview?'reaction':(state.trial.plate||state.trial.commentfx)?'comment':'profile');
 state.status='';resetPreviewScroll=true;
 state.sheetOpen=!!(selected().length||state.reactionPreview);
 refresh(narrow()&&state.sheetOpen?'[data-v3-sheet]':lastTrySelector);
 if(chosen&&p.type==='commentfx')root.KomiComments?.playReaction?.(document.querySelector?.('#sv7CommentPreview [data-v17-replay]'));
}
function confirmPurchase(quote){
 if(pendingConfirmation||!quote?.items?.length||!Number.isSafeInteger(quote.total)||quote.total<0||!Number.isSafeInteger(quote.balance)||quote.balance<quote.total||quote.owner!==latestCtx?.owner)return Promise.resolve(false);
 if(!document.createElement||!document.body)return Promise.resolve(false);
 const dialog=document.createElement('dialog');dialog.className='sv7-purchase-dialog';
 dialog.setAttribute('aria-labelledby','sv7PurchaseTitle');dialog.setAttribute('aria-describedby','sv7PurchaseNote');
 const focusBefore=document.activeElement,owned=new Set(latestCtx?.store?.owned||[]);
 const focusSelector=focusBefore?.matches?.('[data-v7-search]')?'[data-v7-search]':'[data-v3-checkout]';
 dialog.innerHTML='<div class="sv7-confirm-heading"><span>'+icon('bag',22)+'</span><h2 id="sv7PurchaseTitle">Подтвердить покупку</h2></div><p id="sv7PurchaseNote">'+(quote.action==='buy'?'Предмет останется в твоей коллекции.':'Предметы останутся в твоей коллекции и будут надеты на профиль.')+'</p><ul class="sv7-confirm-items">'+quote.items.map(p=>'<li><span>'+esc(p.label)+'</span><strong>'+ (owned.has(p.id)?'Куплено':fmt(p.cost)+' AC')+'</strong></li>').join('')+'</ul><div class="sv7-confirm-total"><span>К оплате</span><strong>'+fmt(quote.total)+' AniCoin</strong></div><p class="sv7-confirm-balance">Баланс: '+fmt(quote.balance)+' → '+fmt(quote.balance-quote.total)+' AniCoin</p><div class="sv7-confirm-actions"><button type="button" data-confirm-cancel>Отмена</button><button type="button" data-confirm-accept>Купить за '+fmt(quote.total)+' AniCoin</button></div>';
 return new Promise(resolve=>{
  let settled=false;
  const finish=answer=>{if(settled)return;answer=!!answer&&inShop()&&quote.owner===latestCtx?.owner;settled=true;pendingConfirmation=null;if(dialog.open)dialog.close();dialog.remove();if(focusBefore?.isConnected&&!focusBefore.disabled&&!focusBefore.hidden&&!focusBefore.closest?.('[hidden]'))focusBefore.focus({preventScroll:true});else if(inShop()&&quote.owner===latestCtx?.owner)focusCurrent(focusSelector);resolve(answer);};
  pendingConfirmation={owner:quote.owner,cancel:()=>finish(false)};
  dialog.addEventListener('cancel',event=>{event.preventDefault();finish(false);});
  dialog.addEventListener('close',()=>finish(false));
  dialog.addEventListener('click',event=>{if(event.target.closest('[data-confirm-cancel]'))finish(false);if(event.target.closest('[data-confirm-accept]'))finish(true);});
  document.body.append(dialog);
  try{dialog.showModal();dialog.querySelector('[data-confirm-cancel]').focus();}catch{finish(false);}
 });
}
async function checkout(ctx){
 if(previewOnly()||state.busy||ctx.busy||!inShop())return;
 if(!ctx.owner){if(typeof openAuthModal==='function')openAuthModal('login');return;}
 const items=selected().map(p=>({...p})),total=priceOf(items,ctx.store),owner=ctx.owner;
 if(!items.length||!ctx.store||total>Number(ctx.store.balance)||items.some(p=>!onSale(p)&&!ctx.store.owned?.includes(p.id)))return;
 if(total>0&&!canCheckout()){state.status='Цены ещё не подтверждены. Попробуй чуть позже.';refresh();return;}
 if(!root.komiShopCheckoutCart){state.status='Не удалось подготовить покупку. Обнови страницу и попробуй снова.';refresh();return;}
 state.busy=true;state.status='';refresh();
 try{
  if(total>0&&!await confirmPurchase({items,total,balance:Number(ctx.store.balance),owner,action:'buy_equip'}))return;
  if(state.owner!==owner||latestCtx?.owner!==owner||!inShop())return;
  const current=items.map(p=>find(p.id));
  if(current.some((p,index)=>!p||p.cost!==items[index].cost)||priceOf(current,latestCtx.store)!==total){state.status='Состав или стоимость обновились. Проверь примерку и подтверди покупку ещё раз.';return;}
  if(total>0&&!canCheckout())throw Error('Каталог обновляется. Подтверди покупку после обновления цен.');
  if(!latestCtx.store||total>Number(latestCtx.store.balance))throw Error('Баланс изменился. Проверь доступные AniCoin.');
  state.status='Сохраняем оформление…';refresh();
  const result=await root.komiShopCheckoutCart(items.map(p=>p.id),owner);
  if(state.owner!==owner)return;
  if(result){state.trial=Object.create(null);state.status='Оформление сохранено. '+(Number(result.spent)>0?'Списано '+fmt(result.spent)+' AniCoin.':'Предметы надеты бесплатно.');}
 }catch(error){if(state.owner===owner)state.status=error?.message||'Не удалось подтвердить покупку. Проверь баланс и попробуй снова.';}
 finally{if(state.owner===owner){state.busy=false;refresh('[data-v3-checkout]');}}
}
function mount(section,ctx){
 for(const img of section.querySelectorAll('[data-komi-display-poster]')){
  // Keep the local display mat and title visible when poster delivery fails.
  if(img.complete&&!img.naturalWidth)img.hidden=true;
  else img.addEventListener('error',()=>{img.hidden=true;},{once:true});
 }

 for(const img of section.querySelectorAll('[data-sv3-user-avatar]'))img.addEventListener('error',()=>{img.hidden=true;if(img.nextElementSibling)img.nextElementSibling.hidden=false;},{once:true});
 section.addEventListener('click',async event=>{
  const t=event.target.closest('button');if(!t||t.disabled)return;
  if(t.hasAttribute('data-v7-shop-tools')){
   const heading=section.querySelector('#sv7ShopToolsTitle');heading?.focus({preventScroll:true});heading?.scrollIntoView({block:'start'});return;
  }
  if(t.hasAttribute('data-wave-open-sets')){
   if(!section.querySelector('#svWaveSets')){state.view='catalog';resetFilters();route();refresh();}
   const heading=document.querySelector('#svWaveSets');heading?.focus();heading?.scrollIntoView?.({block:'start'});return;
  }
  if(t.hasAttribute('data-wave-open-tools')){
   const tools=section.querySelector('.sv-wave-tools');if(tools){toolsOpen=true;tools.open=true;tools.querySelector('summary')?.focus();tools.scrollIntoView?.({block:'start'});}return;
  }
  if(t.hasAttribute('data-wave-equip-design')){if(frameDesign)await equipDesign(ctx,frameDesign);return;}
  if(t.hasAttribute('data-wave-clear-design')){await equipDesign(ctx,null);return;}
  if(t.hasAttribute('data-wave-save')){manageLook('save',section,ctx);return;}
  if(t.hasAttribute('data-wave-restore')){manageLook('restore',section,ctx);return;}
  if(t.hasAttribute('data-wave-delete')){manageLook('delete',section,ctx);return;}
  if(t.hasAttribute('data-sv16-dismiss-operation')){
   dismissedOperation=state.status||ctx.shopStatus||'';refresh('[data-v7-search]');return;
  }
  if(t.hasAttribute('data-shop-item-action')){state.status='';dismissedOperation='';return;}
  if((state.busy||ctx.busy)&&['data-v3-try','data-v3-remove','data-v3-reset'].some(attr=>t.hasAttribute(attr)))return;
  if(t.hasAttribute('data-sv14-category')){const id=t.dataset.sv14Category;if(availableCategories(ctx).some(([key])=>key===id)){state.category=id;filterChanged('[data-sv14-category="'+id+'"]');}return;}
  if(t.hasAttribute('data-sv14-compare')){state.comparison=t.dataset.sv14Compare==='current'?'current':'trial';refresh('[data-sv14-compare="'+state.comparison+'"]');return;}
  if(t.hasAttribute('data-v7-view')){
   const view=t.dataset.v7View==='owned'?'owned':'catalog';
   if(state.view!==view)resetFilters();
   else{state.affordableOnly=false;state.hideOwned=false;}
   state.view=view;filterChanged('[data-v7-view="'+view+'"]');return;
  }
  if(t.hasAttribute('data-v7-budget')){state.affordableOnly=state.view!=='catalog'||!state.affordableOnly;state.view='catalog';filterChanged('[data-v7-budget]');return;}
  if(t.hasAttribute('data-v7-rarity-chip')){const id=t.dataset.v7RarityChip;state.rarity=Object.hasOwn(rarityLabels,id)?id:'';filterChanged('[data-v7-rarity-chip="'+state.rarity+'"]');return;}
  if(t.hasAttribute('data-v3-sort')){if(sorts.some(s=>s[0]===t.dataset.v3Sort))state.sort=t.dataset.v3Sort;filterChanged('[data-v3-sort]');return;}
  if(t.hasAttribute('data-animated-set')){if(state.busy||ctx.busy)return;const set=animeSets().find(s=>s.id===t.dataset.animatedSet);if(!set)return;state.trial=Object.create(null);frameDesign=null;for(const id of set.items){const p=find(id);state.trial[p.type]=id;}state.reactionPreview=null;fittingStart();lastTrySelector='[data-animated-set="'+set.id+'"]';refresh(narrow()?'[data-v3-sheet]':lastTrySelector);if(set.shopWave&&!narrow())revealFitting();return;}
  if(t.hasAttribute('data-v3-try')||t.hasAttribute('data-v3-try-art')){tryItem(t.dataset.v3Try||t.dataset.v3TryArt,t);return;}
  if(t.hasAttribute('data-v17-replay')){root.KomiComments?.playReaction?.(t);return;}
  if(t.hasAttribute('data-v7-preview')){const mode=t.dataset.v7Preview;state.previewMode=mode==='reaction'&&state.reactionPreview?'reaction':mode==='comment'?'comment':'profile';resetPreviewScroll=true;refresh('[data-v7-preview="'+state.previewMode+'"]');return;}
  if(t.hasAttribute('data-v3-remove')){delete state.trial[t.dataset.v3Remove];if(!selected().length&&!state.reactionPreview){state.sheetOpen=false;state.status='';}refresh(narrow()&&!selected().length&&!state.reactionPreview?'[data-v7-search]':'[data-v3-reset]');return;}
  if(t.hasAttribute('data-v3-reset')){state.trial=Object.create(null);frameDesign=null;state.reactionPreview=null;state.previewMode='profile';state.sheetOpen=false;state.status='';resetPreviewScroll=true;refresh(lastTrySelector||(narrow()?'[data-v7-search]':'.sv3-fitting-head h2'));return;}
  if(t.hasAttribute('data-v3-reset-filters')||t.hasAttribute('data-v7-browse')){if(t.hasAttribute('data-v7-browse'))state.view='catalog';resetFilters();route();refresh('[data-v7-search]');return;}
  if(t.hasAttribute('data-v7-clear-search')){state.query='';filterChanged('[data-v7-search]');return;}
  if(t.hasAttribute('data-v7-more')){const nextId=currentItems(ctx)[state.limit]?.id;state.limit+=loadMoreStep(state.limit);route();refresh(nextId?'[data-v3-try="'+nextId+'"]':'[data-v7-more]');return;}
  if(t.hasAttribute('data-v3-sheet')||t.hasAttribute('data-sv14-close')){state.sheetOpen=t.hasAttribute('data-v3-sheet')&&!state.sheetOpen;refresh(!state.sheetOpen&&lastTrySelector?lastTrySelector:'[data-v3-sheet]');return;}
  if(t.hasAttribute('data-v7-login')){if(typeof openAuthModal==='function')openAuthModal('login');return;}
  if(t.hasAttribute('data-v3-promo')){openPromo(ctx.owner||'',section.parentElement);return;}
  if(t.hasAttribute('data-v3-checkout'))await checkout(ctx);
 });
 const search=event=>{
  if(event.target.matches?.('[data-wave-look-name]')){lookDraft=event.target.value.slice(0,40);return;}
  if(!event.target.matches?.('[data-v7-search]')||event.isComposing)return;
  state.query=event.target.value.slice(0,100);const caret=event.target.selectionStart;
  filterChanged('[data-v7-search]',true);const input=document.querySelector?.('#sv7Search');try{input?.setSelectionRange(caret,caret);}catch{}
 };
 section.addEventListener('input',search);section.addEventListener('compositionend',search);
 section.addEventListener('change',event=>{
  const t=event.target;
  if(t.matches('[data-wave-motion]')){root.KomiShopCatalog?.setMotion?.(t.dataset.waveMotion,t.value);return;}
  if(t.matches('[data-wave-look]')){savedLook=t.value;refresh('[data-wave-look]');return;}
  const details=section.querySelector?.('.sv14-filters');if(details)state.filtersOpen=!!details.open;
  if(t.matches('[data-v3-sort]')){state.sort=sorts.some(s=>s[0]===t.value)?t.value:'default';filterChanged('[data-v3-sort]');}
  else if(t.matches('[data-v7-category-select],[data-sv16-category]')){state.category=categories.some(c=>c[0]===t.value&&availableCategories(latestCtx).some(([id])=>id===t.value))?t.value:'all';filterChanged(t.matches('[data-sv16-category]')?'[data-sv16-category]':'[data-v7-category-select]');}
  else if(t.matches('[data-v7-rarity]')){state.rarity=Object.hasOwn(rarityLabels,t.value)?t.value:'';filterChanged('[data-v7-rarity]');}
  else if(t.matches('[data-wave-season]')){season=seasons.some(([id])=>id===t.value)?t.value:'';filterChanged('[data-wave-season]');}
  else if(t.matches('[data-v3-hide-owned]')){state.hideOwned=t.checked;filterChanged('[data-v3-hide-owned]');}
  else if(t.matches('[data-v7-affordable]')){state.affordableOnly=t.checked;filterChanged('[data-v7-affordable]');}
 });
 section.querySelector?.('.sv14-filters')?.addEventListener('toggle',event=>{if(section.isConnected)state.filtersOpen=event.currentTarget.open;});
 section.querySelector?.('.sv-wave-tools')?.addEventListener('toggle',event=>{if(section.isConnected)toolsOpen=event.currentTarget.open;});
 section.addEventListener('keydown',event=>{
  if(event.key!=='Escape'||event.defaultPrevented||activePromo)return;
  const disclosure=event.target?.closest?.(':is(.sv14-filters,.sv3-earn)[open]');
  if(disclosure){event.preventDefault();disclosure.open=false;disclosure.querySelector('summary')?.focus();return;}
  if(state.sheetOpen&&narrow()){state.sheetOpen=false;refresh(lastTrySelector||'[data-v3-sheet]');}
 });
}
function hydrateShopEntry(container, markup) {
 const entry=container.querySelector(':scope > #shop.komi-static-shop');
 if(!entry)return null;
 const next=document.createElement('template');
 next.innerHTML=markup;
 const shop=next.content.firstElementChild;
 const header=entry.querySelector('.sv3-topbar'),newHeader=shop.querySelector('.sv3-topbar');
 const heading=header?.querySelector('h1'),newHeading=newHeader?.querySelector('h1');
 if(!heading||!newHeading)return null;
 heading.id=newHeading.id;
 if(heading.textContent!==newHeading.textContent)heading.textContent=newHeading.textContent;
 const icon=newHeading.previousElementSibling;
 if(icon)heading.before(icon);
 for(const child of [...header.children])if(!child.contains(heading))child.remove();
 header.append(...[...newHeader.children].slice(1));
 const notice=entry.querySelector('[data-shop-first-paint-notice]');
 const nextNotice=shop.querySelector(':scope > .sv3-price-notice');
 const keepNotice=notice && nextNotice && notice.textContent===nextNotice.textContent;
 for(const child of [...entry.children])if(child!==header && !(keepNotice&&child===notice))child.remove();
 if(keepNotice)nextNotice.remove();
 entry.append(...[...shop.children].slice(1));
 for(const node of [...container.children])if(node!==entry)node.remove();
 for(const attr of shop.attributes)entry.setAttribute(attr.name,attr.value);
 return entry;
}
function render(container,ctx){
 if(!container)return;latestCtx=ctx;
 // Read native disclosures before replacing the storefront, even before their toggle event.
 const liveFilters=container.querySelector?.('#shop .sv14-filters');
 if(liveFilters&&typeof liveFilters.open==='boolean')state.filtersOpen=liveFilters.open;
 const walletDetails=container.querySelector?.('#shop .sv3-earn');
 if(walletDetails)state.earnOpen=walletDetails.open;
 if(!state.routeRead||(root.location?.href&&root.location.href!==state.routeSignature)){route(true);state.routeRead=true;}
 const owner=ctx.owner||'';
 const previousSearch=container.querySelector?.('#shop [data-v7-search]');
 const railSelectors=['.sv14-categories','.sv7-facet-strip','.sv7-facets[aria-label="Статус"]','.sv7-facets[aria-label="Редкость"]'];
 const railPositions=railSelectors.map(selector=>container.querySelector?.('#shop '+selector)?.scrollLeft||0);
 const searchFocus=state.owner===owner&&previousSearch&&document.activeElement===previousSearch
  ?{start:previousSearch.selectionStart,end:previousSearch.selectionEnd,direction:previousSearch.selectionDirection}:null;
 if(state.owner!==owner){dismissPromo(activePromo,false);if(pendingConfirmation&&pendingConfirmation.owner!==owner)pendingConfirmation.cancel();state.owner=owner;dismissedOperation='';state.comparison='trial';lastTrySelector=null;state.trial=Object.create(null);frameDesign=null;savedLook='';lookDraft='';appearanceMessage='';state.reactionPreview=null;state.previewMode='profile';state.sheetOpen=false;state.earnOpen=false;state.busy=false;state.status='';resetPreviewScroll=true;}
 const previewScroll=resetPreviewScroll?0:container.querySelector?.('.sv7-fitting-scroll')?.scrollTop||0;
 resetPreviewScroll=false;
 const markup=layout(ctx);
 let section=hydrateShopEntry(container,markup);
 if(!section){container.innerHTML=markup;section=container.querySelector('#shop.komi-shop-v3');}
 root.KomiCollectMotion?.paintBalance(section?.querySelector('[data-shop-wallet]'),ctx.store?.balance??ctx.wallet?.balance,ctx.owner,'shop');
 root.KomiCollection?.bindCardTilt?.(container);
 if(section){
  mount(section,ctx);
  if(previewScroll){
   const previewRegion=section.querySelector?.('.sv7-fitting-scroll');
   if(previewRegion)previewRegion.scrollTop=previewScroll;
  }
  railSelectors.forEach((selector,index)=>{
   if(!railPositions[index])return;
   const rail=section.querySelector?.(selector);
   if(rail)rail.scrollLeft=railPositions[index];
  });
 }
 // Session/catalogue hydration can repaint after an input or clear handler has
 // already restored focus. Preserve only the current owner's active search.
 if(searchFocus){
  const input=container.querySelector?.('#shop [data-v7-search]');
  input?.focus?.({preventScroll:true});
  if(Number.isInteger(searchFocus.start)&&Number.isInteger(searchFocus.end))
   try{input?.setSelectionRange?.(searchFocus.start,searchFocus.end,searchFocus.direction);}catch{}
 }
 document.title='Магазин оформления — KomiAnime';
}
function routeChanged(){if(!inShop()){dismissPromo(activePromo,false);pendingConfirmation?.cancel();return;}route(true);refresh();}
root.addEventListener?.('popstate',routeChanged);root.addEventListener?.('hashchange',routeChanged);
root.KomiShopV3={render,priceOf,confirmPurchase,tryItem,selected:()=>selected().map(p=>p.id),reset(){state.trial=Object.create(null);frameDesign=null;state.reactionPreview=null;state.previewMode='profile';state.sheetOpen=false;state.status='';refresh();}};
})(window);
