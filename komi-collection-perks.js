(function(root){
'use strict';
const revision='20261129-shop-journal-routes';
const pageSize=25;
const date=new Intl.DateTimeFormat('ru-RU',{dateStyle:'medium',timeStyle:'short'});
const kinds={credit:'Начисление',spend:'Списание',purchase:'Покупка',gift_sent:'Подарок отправлен',gift_received:'Подарок получен',trade:'Обмен'};
const sources={watch:'Просмотр',premium_welcome:'Активация Premium',daily_quest:'Ежедневное задание',
 referral_reward:'Приглашение друга',promo_anicoin_code:'Промокод AniCoin',shop_retirement_refund:'Возврат за косметику',
 checkout_bonus:'Бонус за покупку',comment_highlight:'Выделение комментария',quest_xp_booster:'Усилитель опыта',
 viewer:'Значок зрителя',explorer:'Значок исследователя',collector:'Значок коллекционера'};
const retiredCursors={cursor_katana:'Клинок самурая',cursor_sakura:'Лепесток сакуры',cursor_ghoul:'Алый глаз',
 cursor_alchemy:'Круг алхимии',cursor_infinity:'Бесконечность',cursor_frost:'Ледяная игла',cursor_flame:'Пламенный клинок',
 cursor_shadow:'Тень монарха',cursor_kitsune:'Маска кицунэ',cursor_star:'Падающая звезда'};
const viewer=()=>typeof currentUser==='undefined'?'':currentUser?.authUserId||'';
const client=()=>typeof _supabase==='undefined'?null:_supabase;
const catalogue=()=>root.KomiShopCatalog;
const previewOnly=()=>catalogue()?.isPreview?.()===true;
let ready=false,readyRequest=null,checkedAt=0,shop=null,collection=null;
const fresh=owner=>({owner,wishes:new Set(),wishLoaded:false,wishBusy:false,wishError:'',wishOpen:false,target:'',
 friendWishes:[],friendBusy:false,friendError:'',friendEpoch:0,history:[],historyOpen:false,historyBusy:false,
 historyLoaded:false,historyMore:false,historyError:'',routes:[],routesOpen:false,routesLoaded:false,routesBusy:false,
 routesError:'',profileStamps:new Map()});
let state=fresh('');
function account(){
 const owner=viewer();
 if(state.owner!==owner)state=fresh(owner);
 return state;
}
function el(tag,css,text){
 const node=document.createElement(tag);
 if(css)node.className=css;
 if(text!=null)node.textContent=text;
 return node;
}
function button(text,run,css='kp-button'){
 const node=el('button',css,text);node.type='button';node.addEventListener('click',run);return node;
}
function status(text){
 const node=el('p','kp-status',text);node.setAttribute('role','status');return node;
}
function applyStyle(){
 if(document.getElementById('komi-collection-perks-style'))return;
 const link=el('link');link.id='komi-collection-perks-style';link.rel='stylesheet';
 link.href='/komi-collection-perks.css?v=20261129-wishlist-control';document.head.append(link);
}
function login(message){if(typeof openAuthModal==='function')openAuthModal('login',message);}
function checkReady(){
 if(ready)return Promise.resolve(true);
 if(readyRequest)return readyRequest;
 if(!client()||Date.now()-checkedAt<10000)return Promise.resolve(false);
 checkedAt=Date.now();
 readyRequest=Promise.resolve().then(()=>client().rpc('komi_shop_perks_revision')).then(({data,error})=>{
  ready=!error&&data===revision;
  return ready;
 },()=>false).finally(()=>{readyRequest=null;});
 return readyRequest;
}
async function rpc(name,args,s,requiresOwner=true){
 const db=client();if(!db||s!==account())throw Error('Подключение обновилось. Попробуй ещё раз.');
 if(!s.owner){
  if(requiresOwner)throw Error('Войди в аккаунт Komi.');
  const {data,error}=await db.rpc(name,args);if(error)throw error;
  if(!Array.isArray(data))throw Error('Не удалось прочитать данные.');
  return data;
 }
 const {data:auth,error:authError}=await db.auth.getSession();
 const session=auth?.session;
 if(authError||session?.user?.id!==s.owner||s!==account())throw Error('Войди в аккаунт заново.');
 const {data,error}=await db.rpc(name,args).setHeader('Authorization','Bearer '+session.access_token);
 if(error)throw error;
 if(s!==account())throw Error('Аккаунт изменился.');
 if(!Array.isArray(data))throw Error('Не удалось прочитать данные.');
 return data;
}
const sets=()=>[...(catalogue()?.waveSets||[]),...(catalogue()?.animatedSets||[])];
function wish(id){
 if(id.startsWith('set:')){
  const set=sets().find(piece=>'set:'+piece.id===id);
  if(!set)return null;
  return {id,label:set.label,products:set.items.map(key=>catalogue()?.find(key)).filter(Boolean)};
 }
 const product=catalogue()?.find(id);
 return product?.type==='frame'||product?.tradeable===true?{id,label:product.label,products:[product]}:null;
}
function canGift(product){
 return ready&&product?.shopWave===true&&(product.setPiece===true||product.type==='frame'&&product.tradeable===true);
}
function productName(id){
 if(!id)return '';
 if(id.startsWith('pack:')){
  const series=root.KomiCollection?.seriesList?.[id.slice(5)];
  return series?.title?'Пак «'+series.title+'»':'Коллекционный пак';
 }
 return catalogue()?.find(id)?.label||root.KomiExtrasCatalog?.products?.find(p=>p.id===id)?.label||retiredCursors[id]||sources[id]||
  (id.startsWith('cursor_')?'Курсор профиля':id.startsWith('friend_fx_')?'Эффект мини-карточки':'Предмет или операция Komi');
}
function wishControls(s){
 if(!shop?.isConnected||!ready)return;
 const rows=shop.querySelectorAll('.sv3-item[data-item-type="frame"],.sv3-item[data-item-type="plate"],.sv-animated-set');
 for(const row of rows){
  const set=row.querySelector('[data-animated-set]')?.dataset.animatedSet;
  const id=set?'set:'+set:row.dataset.itemId;
  const item=id&&wish(id);
  if(!item||(!set&&!catalogue()?.isOnSale?.(id)&&!s.wishes.has(id)))continue;
  let control=row.querySelector('[data-kp-wish]');
  if(!control){
   control=button('',()=>toggleWish(id,control),'kp-wish');control.dataset.kpWish=id;
   (row.querySelector('.sv3-item-badges')||row).append(control);
  }
  const selected=s.wishes.has(id);
  control.textContent=selected?'♥':'♡';
  control.setAttribute('aria-pressed',String(selected));
  control.setAttribute('aria-label',(selected?'Убрать из вишлиста ':'Добавить в вишлист ')+item.label);
  control.title=selected?'Убрать из вишлиста':'Добавить в вишлист';
  control.disabled=previewOnly()||!!s.owner&&(!s.wishLoaded||s.wishBusy);
 }
}
async function loadWishes(s){
 if(s.wishLoaded||s.wishBusy||!s.owner)return;
 s.wishBusy=true;renderShop(s);
 try{
  s.wishes=new Set(await rpc('komi_shop_wishlist',{p_action:'read'},s));s.wishLoaded=true;s.wishError='';
 }catch{s.wishError='Не удалось загрузить вишлист.';}
 finally{s.wishBusy=false;if(s===account())renderShop(s);}
}
async function toggleWish(id,trigger){
 const s=account();
 if(!s.owner){login('Войди, чтобы сохранить желаемое оформление.');return;}
 if(previewOnly()||s.wishBusy||!s.wishLoaded||!wish(id))return;
 const wanted=!s.wishes.has(id);
 s.wishBusy=true;s.wishError='';renderShop(s);
 try{
  s.wishes=new Set(await rpc('komi_shop_wishlist',{p_action:'save',p_item:id,p_wanted:wanted},s));
  root.KomiShopSocial?.refreshTradeSuggestions?.();
  if(typeof komiStatusFeedback==='function')komiStatusFeedback(wanted?'Добавлено в вишлист.':'Удалено из вишлиста.');
 }catch(e){
  s.wishError=e.message==='Wishlist limit'?'В вишлисте уже 40 желаний. Удали одно, чтобы добавить новое.':'Не удалось изменить вишлист.';
  if(typeof komiStatusFeedback==='function')komiStatusFeedback(s.wishError);
 }finally{
  s.wishBusy=false;
  if(s===account()){
   renderShop(s);
   if(!trigger?.isConnected&&shop?.isConnected)shop.querySelector('[data-kp-wishlist] summary')?.focus({preventScroll:true});
  }
 }
}
async function friendWishlist(s){
 const target=s.target,epoch=++s.friendEpoch;
 s.friendWishes=[];s.friendError='';s.friendBusy=!!target;renderShop(s);
 if(!target)return;
 try{
  const rows=await rpc('komi_shop_wishlist',{p_action:'read',p_target:target},s);
  if(epoch===s.friendEpoch)s.friendWishes=rows;
 }catch{if(epoch===s.friendEpoch)s.friendError='Вишлист доступен подтверждённым друзьям. Проверь список друзей и попробуй снова.';}
 finally{if(s===account()&&epoch===s.friendEpoch){s.friendBusy=false;renderShop(s);}}
}
function drawWishlist(body,s){
 if(!s.owner){body.append(button('Войти',()=>login('Войди, чтобы сохранить вишлист.')));return;}
 body.append(el('p','kp-note','Отмечай любимые рамки, наборы и стили комментариев сердцем. Твой вишлист виден друзьям.'));
 const friends=root.KomiShopSocial?.friends?.()||[];
 const label=el('label','kp-field','Чей вишлист открыть'),select=el('select');
 for(const option of [{id:'',name:'Мой вишлист'},...friends]){
  const node=el('option','',option.name);node.value=option.id;select.append(node);
 }
 select.value=s.target;
 select.addEventListener('change',()=>{s.target=select.value;void friendWishlist(s);});
 label.append(select);body.append(label);
 const error=s.target?s.friendError:s.wishError;
 const busy=s.target?s.friendBusy:s.wishBusy;
 const ids=s.target?s.friendWishes:[...s.wishes];
 if(error)body.append(status(error),button('Повторить',()=>s.target?friendWishlist(s):loadWishes(s)));
 if(busy)body.append(status('Обновляем вишлист…'));
 if(!ids.length&&!busy&&!error)body.append(el('p','kp-note',s.target?'Друг пока не добавил желания.':'Вишлист пока пуст.'));
 const list=el('ul','kp-wish-list');
 for(const key of ids){
  const item=wish(key);if(!item)continue;
  const row=el('li','kp-wish-row');row.append(el('strong','',item.label));
  if(!s.target){
   const remove=button('Убрать',()=>toggleWish(key,remove));remove.disabled=s.wishBusy||previewOnly();
   remove.setAttribute('aria-label','Убрать из вишлиста '+item.label);row.append(remove);
  }else{
   const gifts=item.products.filter(p=>catalogue()?.isGiftable(p.id));
   const actions=el('div','kp-wish-gifts');
   for(const p of gifts){
    const gift=button((item.products.length>1?p.label+' · ':'Подарить · ')+p.cost+' AC',
      ()=>root.KomiShopSocial?.openGift?.(p.id,s.target));
    gift.disabled=previewOnly();actions.append(gift);
   }
   if(!gifts.length)actions.append(el('small','kp-note','Подарок сейчас недоступен.'));
   row.append(actions);
  }
  list.append(row);
 }
 if(list.childElementCount)body.append(list);
}
async function loadHistory(s,more=false){
 if(s.historyBusy||!s.owner)return;
 const before=more?s.history.at(-1)?.id:null;
 if(more&&!before)return;
 const focus=document.activeElement;
 const restore=focus?.closest('[data-kp-history]')&&focus.dataset.kpHistoryAction;
 s.historyBusy=true;s.historyError='';renderShop(s);
 try{
  const rows=await rpc('komi_anicoin_history',{p_before_id:before},s);
  s.history=more?[...s.history,...rows.slice(0,pageSize)]:rows.slice(0,pageSize);
  s.historyMore=rows.length>pageSize;s.historyLoaded=true;
 }catch{s.historyError='Не удалось загрузить историю AniCoin.';}
 finally{
  s.historyBusy=false;
  if(s===account()){
   renderShop(s);
   if(restore&&document.activeElement===document.body){
    const target=shop?.querySelector('[data-kp-history-action="'+restore+'"]')||shop?.querySelector('[data-kp-history] summary');
    target?.focus({preventScroll:true});
   }
  }
 }
}
function timeLabel(when){
 const stamp=new Date(when);return Number.isNaN(stamp.getTime())?'':date.format(stamp);
}
function drawHistory(body,s){
 if(!s.owner){body.append(button('Войти',()=>login('Войди, чтобы посмотреть историю AniCoin.')));return;}
 const controls=el('div','kp-history-tools');controls.append(el('p','kp-note','Операции, которые сохранил сервер.'));
 const reload=button('Обновить',()=>loadHistory(s));reload.disabled=s.historyBusy;reload.dataset.kpHistoryAction='refresh';
 controls.append(reload);body.append(controls);
 if(s.historyBusy)body.append(status('Загружаем операции…'));
 if(s.historyError)body.append(status(s.historyError));
 if(s.historyLoaded&&!s.history.length)body.append(el('p','kp-note','Записей пока нет.'));
 const list=el('ol','kp-history');
 for(const event of s.history){
  const row=el('li','kp-history-row'),meta=el('div','kp-history-meta');
  const main=el('strong','',kinds[event.kind]||'Операция');
  const when=el('time','',timeLabel(event.at));when.dateTime=event.at;
  meta.append(main,when);
  if(event.offer_date)meta.append(el('small','kp-note','Дата предложения'));
  const name=el('span','kp-history-item',event.kind==='trade'?'Отдано: '+productName(event.item)+' · Получено: '+productName(event.other):productName(event.item));
  const amount=Number(event.delta),delta=el('b',amount>0?'kp-positive':'', (amount>0?'+':amount===0?'':'−')+Math.abs(amount).toLocaleString('ru-RU')+' AC');
  row.append(meta,name,delta);list.append(row);
 }
 if(list.childElementCount)body.append(list);
 if(s.historyMore){
  const more=button('Показать ещё',()=>loadHistory(s,true));more.disabled=s.historyBusy;more.dataset.kpHistoryAction='more';body.append(more);
 }
}
function disclosure(key,title,opened,onOpen){
 const node=el('details','kp-panel');node.dataset[key]='';node.open=opened;
 node.append(el('summary','',title),el('div','kp-panel-body'));
 node.addEventListener('toggle',()=>{if(node.isConnected)onOpen(node.open);});
 return node;
}
function renderShop(s){
 if(!shop?.isConnected||s!==account()||!ready)return;
 const wishPanel=shop.querySelector('[data-kp-wishlist] .kp-panel-body');
 const historyPanel=shop.querySelector('[data-kp-history] .kp-panel-body');
 if(wishPanel){
  const selectFocused=document.activeElement?.tagName==='SELECT'&&wishPanel.contains(document.activeElement);
  wishPanel.replaceChildren();drawWishlist(wishPanel,s);
  if(selectFocused)wishPanel.querySelector('select')?.focus({preventScroll:true});
 }
 if(historyPanel){historyPanel.replaceChildren();drawHistory(historyPanel,s);}
 wishControls(s);
}
async function mountShop(container){
 const section=container?.querySelector('#shop.komi-shop-v3');
 if(!section||!await checkReady()||!section.isConnected)return;
 applyStyle();
 shop=section;const s=account();
 if(!section.querySelector('.kp-shop')){
  const panels=el('div','kp-shop');
  panels.append(
   disclosure('kpWishlist','Вишлист',s.wishOpen,open=>{
    const opening=open&&!s.wishOpen;s.wishOpen=open;
    if(opening&&s.target)void friendWishlist(s);
   }),
   disclosure('kpHistory','История AniCoin',s.historyOpen,open=>{
    const opening=open&&!s.historyOpen;s.historyOpen=open;
    if(opening)void loadHistory(s);
   }));
  const tools=section.querySelector('.sv7-shop-tools-content');
  if(tools)tools.append(panels);
  else (section.querySelector('.sv-wave-nav')||section.querySelector('.sv3-topbar'))?.after(panels);
 }
 renderShop(s);void loadWishes(s);
 root.KomiShopSocial?.refreshGiftButtons?.();
}
function stamp(palette){
 const badge=el('span','kp-stamp');badge.dataset.palette=palette==='festival'?'festival':'starlight';
 badge.setAttribute('aria-hidden','true');
 badge.innerHTML=palette==='festival'
  ?'<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M8 17q16 8 32 0M13 23h22M17 19v16m14-16v16M12 36h24M24 9v5m-6-3 2 3m10-3-2 3"/><path d="M10 29h5m18 0h5"/></svg>'
  :'<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M24 7l4 13 13 4-13 4-4 13-4-13-13-4 13-4 4-13Z"/><path d="m12 12 5 5m14 14 5 5m0-24-5 5M17 31l-5 5"/><circle cx="24" cy="24" r="4"/></svg>';
 return badge;
}
function safePoster(raw){
 try{const url=new URL(raw,root.location.origin);return url.protocol==='https:'&&!url.username&&!url.password?url.href:'';}
 catch{return '';}
}
function drawRoutes(s){
 const body=collection?.querySelector('[data-kp-routes] .kp-panel-body');
 if(!body?.isConnected||s!==account())return;
 body.replaceChildren(el('p','kp-note','После фильма отметь его просмотренным в плеере. Ранее отмеченные фильмы тоже засчитываются.'));
 if(s.routesBusy)body.append(status('Обновляем маршруты…'));
 if(s.routesError)body.append(status(s.routesError));
 const refresh=button('Обновить прогресс',()=>loadRoutes(s));refresh.disabled=s.routesBusy;
 refresh.dataset.kpRouteRefresh='';
 body.append(refresh);
 if(!s.owner)body.append(button('Войти',()=>login('Войди, чтобы сохранить прогресс и получить печать.')));
 const grid=el('div','kp-route-grid');
 for(const route of s.routes){
  const item=el('article','kp-route'),head=el('header','kp-route-head'),copy=el('div');
  item.dataset.route=route.id;item.dataset.palette=route.palette==='festival'?'festival':'starlight';
  copy.append(el('h3','',route.label),el('p','kp-note',route.description));
  head.append(stamp(route.palette),copy);item.append(head);
  const complete=route.steps.filter(step=>step.done).length;
  const progress=el('progress');progress.max=route.steps.length;progress.value=complete;
  progress.setAttribute('aria-label','Прогресс маршрута '+route.label);
  const score=el('div','kp-progress');score.append(progress,el('strong','',complete+' из '+route.steps.length));item.append(score);
  const steps=el('ol','kp-route-steps');
  for(const step of route.steps){
   const row=el('li','kp-route-step'),art=el('span','kp-step-poster');
   const src=step.poster?safePoster(step.poster):'';
   if(src){
    const image=el('img');image.src=src;image.alt='';image.loading='lazy';
    image.addEventListener('error',()=>image.remove(),{once:true});art.append(image);
   }
   const content=el('span'),link=el('a','',step.title);
   const id=Number(step.anime_id),season=Number(step.season);
   if(Number.isSafeInteger(id)&&id>0&&Number.isSafeInteger(season)&&season>0)
    link.href='/anime/'+id+(step.available?'?season='+season+'&episode=1#player':'');
   content.append(link,el('small','',step.done?'Просмотрено':step.available?'Смотреть':'Карточка тайтла'));
   row.append(art,content,el('span','kp-step-mark',step.done?'✓':'○'));steps.append(row);
  }
  item.append(steps);
  if(route.earned_at){
   const earned=el('p','kp-route-earned',route.stamp+' получена');earned.tabIndex=-1;item.append(earned);
  }
  else if(s.owner){
   const claim=button('Забрать печать',()=>loadRoutes(s,route.id));
   claim.disabled=previewOnly()||s.routesBusy||complete!==route.steps.length;item.append(claim);
  }
  grid.append(item);
 }
 if(grid.childElementCount)body.append(grid);
}
async function loadRoutes(s,claim=''){
 if(s.routesBusy||claim&&(!s.owner||previewOnly()))return;
 const focus=document.activeElement;
 const restore=focus?.closest('[data-kp-routes] .kp-panel-body')!=null;
 s.routesBusy=true;s.routesError='';drawRoutes(s);
 try{
  s.routes=await rpc('komi_collection_routes',{p_action:claim?'claim':'read',p_route:claim||null},s,false);
  s.routesLoaded=true;
  if(claim){
   s.profileStamps.clear();
   if(typeof komiStatusFeedback==='function')komiStatusFeedback('Печать появилась в твоём профиле.');
  }
 }catch(e){s.routesError=e.message==='Complete each route step first'?'Сначала заверши каждый фильм в маршруте.':'Не удалось обновить маршруты.';}
 finally{
  s.routesBusy=false;
  if(s===account()){
   drawRoutes(s);
   if(restore&&document.activeElement===document.body){
    const item=[...(collection?.querySelectorAll('[data-route]')||[])].find(node=>node.dataset.route===claim);
    (item?.querySelector('.kp-route-earned')||collection?.querySelector('[data-kp-route-refresh]'))?.focus({preventScroll:true});
   }
  }
 }
}
async function mountCollection(page){
 if(!page||!await checkReady()||!page.isConnected)return;
 applyStyle();
 collection=page;const s=account();
 const linked=new URL(root.location.href).searchParams.get('routes')==='1';
 if(!page.querySelector('[data-kp-routes]')){
  const panel=disclosure('kpRoutes','Коллекционные маршруты',s.routesOpen||linked,open=>{
   const opening=open&&!s.routesOpen;s.routesOpen=open;
   if(opening)void loadRoutes(s);
  });
  page.querySelector('.kc-tabs')?.after(panel);
 }
 drawRoutes(s);
 if((s.routesOpen||linked)&&!s.routesLoaded&&!s.routesError)void loadRoutes(s);
}
async function mountProfile(panel,username){
 if(!panel||!username||!await checkReady()||!panel.isConnected)return;
 const s=account();let pending=s.profileStamps.get(username);
 if(!pending){
  pending=rpc('komi_profile_route_stamps',{p_username:username},s,false).catch(()=>[]).finally(()=>{
   if(s.profileStamps.get(username)===pending)s.profileStamps.delete(username);
  });
  s.profileStamps.set(username,pending);
 }
 const rows=await pending;
 if(!panel.isConnected||s!==account()||!rows?.length)return;
 applyStyle();
 panel.replaceChildren(el('h3','','Печати за маршруты'));
 const display=el('ul','kp-profile-stamps');
 for(const row of rows){
  const item=el('li');item.append(stamp(row.palette),el('strong','',row.label));display.append(item);
 }
 panel.append(display);panel.hidden=false;
}
root.KomiCollectionPerks=Object.freeze({mountShop,mountCollection,mountProfile,canGift,
 refreshFriends(){
  const s=account();
  if(s.target&&!root.KomiShopSocial?.friends?.().some(friend=>friend.id===s.target)){
   s.target='';s.friendWishes=[];s.friendBusy=false;s.friendError='';s.friendEpoch++;
  }
  if(s.wishOpen)renderShop(s);
 },
 watchMarkerSaved(owner){
  const s=account();
  if(s.owner!==owner)return;
  s.routesLoaded=false;s.routesError='';
  if(collection?.isConnected&&s.routesOpen)void loadRoutes(s);
 },
 refreshHistory(){const s=account();if(s.historyOpen)void loadHistory(s);}});
})(window);
