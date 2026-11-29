/* Social AniCoin shop controls. No client-side grants; all purchases use authenticated RPCs. */
(function(root){
 'use strict';
 const state={owner:'',friends:[],received:[],sent:[],booster:null,loading:false,loaded:false,status:'',store:null};
 const newTrades=()=>({open:false,ready:false,busy:false,rows:[],message:'',draft:{},offered:[],matches:[],suggestionError:false});
 let trades=newTrades(),tradeConfirmation=null;
 const postcardStyles={lantern:'Бумажные фонарики',stars:'Звёздная ночь',film:'Киноплёнка'};
 const $=id=>document.getElementById(id);
 const safeUser=()=>typeof currentUser==='undefined'?'':(currentUser?.authUserId||'');
 const api=()=>typeof _supabase==='undefined'?null:_supabase;
 const catalog=()=>root.KomiShopCatalog?.items||[];
 const item=id=>root.KomiShopCatalog?.find(id);
 const date=s=>{const d=new Date(s);return Number.isFinite(d.getTime())?d.toLocaleString('ru-RU',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}):'—';};
 const create=(tag,className,text)=>{const e=document.createElement(tag);if(className)e.className=className;if(text!==undefined)e.textContent=String(text);return e;};
 const productLabel=id=>item(id)?.label||'Предмет Komi';
 const currentSection=()=>document.querySelector('#mainContainer > #shop.anicoin-shop');
 const currentProps=()=>({userId:safeUser(),products:catalog(),store:typeof aniCoinShopWallet!=='undefined'?aniCoinShopWallet:null});
 function showStatus(text){state.status=text;const el=$('komiShopSocialStatus');if(el)el.textContent=text;}
 async function load(owner){
   if(!owner||!api()||state.loading)return;
   state.loading=true;
   try{
     const [friendResult,gifts,boost]=await Promise.all([
       api().from('komi_friendships').select('user_a,user_b').or('user_a.eq.'+owner+',user_b.eq.'+owner).limit(1000),
       api().rpc('komi_postcard_gifts',{p_action:'read'}),
       api().rpc('komi_shop_booster',{p_action:'read'})
     ]);
     if(safeUser()!==owner)return;
     if(gifts.error)throw gifts.error;
     if(boost.error)throw boost.error;
     state.received=Array.isArray(gifts.data?.received)?gifts.data.received:[];
     state.sent=Array.isArray(gifts.data?.sent)?gifts.data.sent:[];
     state.booster=boost.data||null;
     state.friends=[];
     if(!friendResult.error){
       const friends=[...new Set((friendResult.data||[]).map(f=>f.user_a===owner?f.user_b:f.user_b===owner?f.user_a:null).filter(Boolean))].slice(0,100);
       if(friends.length){
         const profiles=await api().from('komi_profiles').select('user_id,username,display_name').in('user_id',friends);
         if(!profiles.error&&safeUser()===owner)
           state.friends=(profiles.data||[]).map(p=>({id:p.user_id,name:String(p.display_name||p.username||'Участник Komi').slice(0,50)}));
       }
     }
     if(safeUser()===owner&&state.owner===owner)state.loaded=true;
   }catch(error){if(state.owner===owner)state.status=error?.message||'Не удалось загрузить дополнительные возможности магазина.';}
   finally{if(state.owner===owner){state.loading=false;renderArea();renderTrades();refreshGiftButtons();root.KomiCollectionPerks?.refreshFriends?.();}}
 }
 function featured(){
   const list=catalog().filter(p=>root.KomiShopCatalog?.isGiftable?.(p.id)===true);
   const day=Math.floor(Date.now()/86400000);
   const week=Math.floor((day+3)/7);
   return [0,1,2].map((_,i)=>list[(week*7+i*13+5)%list.length]).filter(Boolean);
 }
 function postcardArt(style){
   const art=create('span','kcc-postcard-art');
   art.dataset.postcard=style;art.setAttribute('aria-hidden','true');
   for(let i=0;i<5;i++)art.append(create('i'));
   return art;
 }
 function openPostcard(gift,trigger){
   if(!Object.hasOwn(postcardStyles,gift.postcard)||!currentSection()||!safeUser())return;
   root.KomiCommunityCinema?.useStyles?.();
   const dialog=create('dialog','komi-shop-dialog kcc-postcard-dialog');
   dialog.setAttribute('aria-label','Открытка от '+gift.from);
   const close=()=>dialog.close();
   dialog.addEventListener('close',()=>{dialog.remove();if(trigger.isConnected)trigger.focus();},{once:true});
   const done=create('button','kcc-button','Закрыть открытку');done.type='button';done.addEventListener('click',close);
   const caption=create('div','kcc-postcard-copy');
   caption.append(create('small','',postcardStyles[gift.postcard]),create('h2','','Подарок от '+gift.from),
    create('strong','',productLabel(gift.item)));
   if(gift.note)caption.append(create('p','',gift.note));
   dialog.append(postcardArt(gift.postcard),caption,done);
   currentSection().append(dialog);dialog.showModal();done.focus();
 }
 function renderArea(){
   const section=currentSection();if(!section)return;
   let area=$('komiShopSocialArea');
   if(!area){area=create('section','komi-shop-social');area.id='komiShopSocialArea';
     const grid=section.querySelector('.komi-coin-grid');
     if(grid)grid.before(area);else section.append(area);
   }
   area.replaceChildren();
   if(!section.classList.contains('komi-shop-v3')){
     const title=create('h2','','Подборка недели');
     area.append(title,create('p','komi-shop-muted','Три выбранных оформления. Ассортимент не исчезает после обновления подборки.'));
     const picks=create('div','komi-shop-featured-list');
     for(const product of featured()){
       const button=create('button','komi-shop-featured',product.label+' · '+product.cost+' ◈');
       button.type='button';button.dataset.komiShopFeatured=product.id;picks.append(button);
     }
     area.append(picks);
   }
   const user=safeUser();
   if(state.booster?.active&&Date.parse(state.booster.active_until)>Date.now())area.append(create('p','komi-shop-muted','Ранее купленный бонус XP активен до '+date(state.booster.active_until)+'.'));
   const gifting=create('section','komi-shop-gifts-panel');
   gifting.append(create('h3','','Подарки друзьям'));
   gifting.append(create('p','komi-shop-muted',!user?'Войди в аккаунт, чтобы дарить выбранные товары друзьям.':state.friends.length?'Выбери кнопку подарка на карточке товара. Можно отправить до трёх подарков в сутки.':'Доступно после добавления взаимных друзей. У каждого товара есть кнопка подарка.'));
   if(user){
     const list=create('div','komi-shop-gift-lists');
     const received=create('div','','');
     received.append(create('h4','','Получено'));
     for(const gift of state.received.slice(0,10)){
       const itemRow=create('div','komi-shop-gift-entry');
       itemRow.append(create('strong','',productLabel(gift.item)),create('small','',gift.from+' · '+date(gift.date)));
       if(Object.hasOwn(postcardStyles,gift.postcard)){
         root.KomiCommunityCinema?.useStyles?.();
         const open=create('button','kcc-button','Открыть открытку');open.type='button';
         open.addEventListener('click',()=>openPostcard(gift,open));itemRow.append(open);
       }else if(gift.note)itemRow.append(create('p','',gift.note));
       received.append(itemRow);
     }
     if(!state.received.length)received.append(create('p','komi-shop-muted','Подарков пока нет.'));
     const sent=create('div','','');
     sent.append(create('h4','','Отправлено'));
     for(const gift of state.sent.slice(0,10)){
       sent.append(create('p','komi-shop-muted',productLabel(gift.item)+' → '+gift.to+' · '+date(gift.date)));
     }
     if(!state.sent.length)sent.append(create('p','komi-shop-muted','Подарков пока нет.'));
     list.append(received,sent);gifting.append(list);
   }
   area.append(gifting);
   const status=create('p','komi-shop-social-status',state.status);status.id='komiShopSocialStatus';status.setAttribute('role','status');status.setAttribute('aria-live','polite');area.append(status);
   const previous=$('komiShopGiftDialog');
   if(previous?.open&&previous.dataset.owner===user)return;
   previous?.remove();
   const dialog=create('dialog','komi-shop-dialog komi-shop-gift-dialog');
   dialog.id='komiShopGiftDialog';
   dialog.dataset.owner=user;
   dialog.setAttribute('aria-labelledby','komiShopGiftTitle');
   dialog.setAttribute('aria-describedby','komiShopGiftLabel');
   const form=create('form','komi-shop-dialog-inner');form.method='dialog';form.id='komiShopGiftForm';
   const title=create('h2','','Подарить другу');title.id='komiShopGiftTitle';form.append(title);
   const productName=create('p','');productName.id='komiShopGiftLabel';form.append(productName);
   const friendLabel=create('label','','Получатель');
   const friendSelect=create('select','');friendSelect.id='komiShopGiftRecipient';friendSelect.required=true;friendSelect.name='recipient';
   for(const friend of state.friends){const option=create('option','',friend.name);option.value=friend.id;friendSelect.append(option);}
   friendLabel.append(friendSelect);form.append(friendLabel);
   const postcardLabel=create('label','','Оформление открытки'),postcardSelect=create('select');
   postcardSelect.id='komiShopGiftPostcard';postcardSelect.name='postcard';
   for(const [style,label] of [...Object.entries(postcardStyles),['','Без оформления']]){
     const option=create('option','',label);option.value=style;postcardSelect.append(option);
   }
   postcardLabel.append(postcardSelect);form.append(postcardLabel);
   const illustration=create('div','kcc-postcard-preview');
   const updatePostcard=()=>{
     illustration.replaceChildren();
     if(postcardSelect.value)illustration.append(postcardArt(postcardSelect.value));
   };
   postcardSelect.addEventListener('change',updatePostcard);updatePostcard();form.append(illustration);
   const noteLabel=create('label','','Пожелание (необязательно)');
   const note=create('textarea','');note.id='komiShopGiftMessage';note.maxLength=120;note.rows=3;note.placeholder='Приятного просмотра!';noteLabel.append(note);form.append(noteLabel);
   const controls=create('div','komi-shop-gift-controls');
   const cancel=create('button','','Отмена');cancel.type='button';cancel.dataset.komiShopGiftClose='';
   const confirm=create('button','komi-shop-primary','Отправить подарок');confirm.type='submit';confirm.disabled=!state.friends.length;
   const feedback=create('p','komi-shop-social-status');feedback.dataset.giftFeedback='';feedback.setAttribute('role','status');
   controls.append(cancel,confirm);form.append(feedback,controls);
   dialog.append(form);section.append(dialog);
 }
 function refreshGiftButtons(){
   const section=currentSection();if(!section)return;
   for(const card of section.querySelectorAll('.komi-coin-card')){
     const actions=card.querySelector('.komi-coin-actions');
     const original=actions?.querySelector('[data-shop-item-action]');
     if(!actions||!original||root.KomiShopCatalog?.isGiftable?.(original.dataset.shopItemAction)!==true||actions.querySelector('[data-komi-shop-gift]'))continue;
     const button=create('button','komi-shop-gift-button','');button.type='button';button.innerHTML=root.KomiShopIcons?.solid?.('gift',19)||root.KomiShopIcons?.svg('gift',19)||'✧';
     button.dataset.komiShopGift=original.dataset.shopItemAction;
     button.disabled=root.KomiShopCatalog?.isPreview?.()===true||!!safeUser()&&root.KomiShopCatalog?.canCheckout?.()!==true;
     button.setAttribute('aria-label','Подарить '+productLabel(button.dataset.komiShopGift));
     actions.append(button);
   }
 }
 const tradeStatuses={pending:'Ожидает ответа',accepted:'Обмен завершён',rejected:'Отклонён',cancelled:'Отозван',expired:'Срок истёк'};
 const tradeMessages={send:'Предложение отправлено.',accept:'Обмен завершён.',reject:'Предложение отклонено.',cancel:'Предложение отозвано.'};
 function tradeButton(label,handler){
   const button=create('button','',label);button.type='button';button.disabled=trades.busy;button.addEventListener('click',handler);return button;
 }
 function tradeField(form,name,label,options){
   const field=create('label','',label),select=create('select');select.name=name;
   const placeholder=create('option','','Выбрать');placeholder.value='';select.append(placeholder);
   for(const [key,text] of options){const option=create('option','',text);option.value=key;select.append(option);}
   select.value=options.some(([key])=>key===trades.draft[name])?trades.draft[name]:'';
   select.disabled=trades.busy;
   select.addEventListener('change',()=>{trades.draft[name]=select.value;});
   field.append(select);form.append(field);
 }
 function renderTradeHints(panel,give){
   const hint=create('section','kcc-trade-hints');
   hint.append(create('h3','','Подсказки для обмена'),
    create('p','','Отметь предметы, которые готов отдать, а нужные добавь в вишлист. Здесь появятся друзья со встречным пожеланием.'));
   if(trades.suggestionError)hint.append(create('p','sv-wave-feedback','Не удалось обновить подсказки.'));
   if(give.length){
     const list=create('div','kcc-trade-options');
     for(const product of give){
       const label=create('label'),input=create('input');input.type='checkbox';input.name='trade-offer-'+product.id;
       input.checked=trades.offered.includes(product.id);input.disabled=trades.busy||root.KomiShopCatalog?.isPreview?.()===true;
       input.addEventListener('change',()=>saveTradeOffer(product.id,input.checked));
       label.append(input,document.createTextNode(product.label));list.append(label);
     }
     hint.append(list);
   }else hint.append(create('p','','Здесь можно отметить свои рамки и стили комментариев, доступные для обмена.'));
   for(const match of trades.matches){
     const friend=state.friends.find(entry=>entry.id===match.friend);
     if(!friend||!give.some(p=>p.id===match.offered))continue;
     const row=create('article');
     const suggest=tradeButton('Подставить в предложение',()=>{
       trades.draft={friend:match.friend,offered:match.offered,wanted:match.wanted};renderTrades();
       $('komiShopTradeArea')?.querySelector('form select')?.focus();
     });
     row.append(create('strong','',friend.name),create('span','',productLabel(match.offered)+' ↔ '+productLabel(match.wanted)),suggest);
     hint.append(row);
   }
   if(trades.ready&&!trades.matches.length)hint.append(create('p','','Встречных пожеланий пока нет.'));
   panel.append(hint);
 }
 function renderTrades(){
   const host=$('komiShopTradeArea');if(!host)return;
   const previous=host.querySelector('details'),hadFocus=previous?.contains(document.activeElement);
   const focusName=hadFocus?document.activeElement.name:'';
   const panel=create('details','sv-wave-trade');panel.open=trades.open;
   const summary=create('summary','','Обмен косметики');panel.append(summary);
   host.replaceChildren(panel);
   panel.addEventListener('toggle',()=>{
     if(!panel.isConnected)return;
     const opening=panel.open&&!trades.open;
     trades.open=panel.open;
     if(opening&&!trades.ready&&!trades.busy&&safeUser())void fetchTrades();
   });
   if(!safeUser()){
     panel.append(create('p','','Войди, чтобы предложить обмен другу.'),tradeButton('Войти',()=>{if(typeof openAuthModal==='function')openAuthModal('login');}));
     return;
   }
   const owned=new Set(state.store?.owned||[]);
   const eligible=catalog().filter(p=>p.tradeable);
   const give=eligible.filter(p=>owned.has(p.id)),take=eligible.filter(p=>!owned.has(p.id));
   panel.append(create('p','','Предложи другу один предмет за другой. После согласия предметы поменяют владельцев, а надетые предметы из предложения снимутся.'));
   if(give.length&&take.length&&state.friends.length){
     const form=create('form');form.noValidate=true;
     tradeField(form,'friend','Друг',state.friends.map(f=>[f.id,f.name]));
     tradeField(form,'offered','Предлагаю',give.map(p=>[p.id,p.label]));
     tradeField(form,'wanted','Хочу получить',take.map(p=>[p.id,p.label]));
     const send=create('button','','Предложить обмен');send.type='submit';send.disabled=trades.busy;form.append(send);
     form.addEventListener('submit',event=>{
       event.preventDefault();
       const fields=new FormData(form);
       for(const name of ['friend','offered','wanted'])if(!fields.get(name)){
         const status=panel.querySelector('[role="status"]');status.textContent='Выбери друга и оба предмета.';form.elements.namedItem(name)?.focus();return;
       }
       void tradeAction('send',{p_friend:fields.get('friend'),p_offered:fields.get('offered'),p_wanted:fields.get('wanted')});
     });
     panel.append(form);
   }else panel.append(create('p','',!state.loaded?'Загружаем друзей и инвентарь…':!state.friends.length?'Добавь друга, чтобы предложить обмен.':!state.store?'Дождись загрузки инвентаря.':'Для обмена подойдут новые рамки и стили комментариев из твоей коллекции.'));
   const status=create('p','sv-wave-feedback',trades.message||(!trades.ready&&trades.busy?'Загружаем предложения…':''));
   status.setAttribute('role','status');panel.append(status);
   root.KomiCommunityCinema?.useStyles?.();
   renderTradeHints(panel,give);
   panel.append(tradeButton('Обновить предложения',fetchTrades));
   if(trades.ready){
     panel.append(create('h3','','Предложения'));
     if(!trades.rows.length)panel.append(create('p','','Предложений пока нет.'));
     for(const row of trades.rows){
       const entry=create('article'),friend=state.friends.find(f=>f.id===row.friend)?.name||'Участник Komi';
       entry.append(create('strong','',(row.incoming?'От ':'Для ')+friend),
         create('span','',productLabel(row.offered)+' ↔ '+productLabel(row.wanted)),
         create('small','',tradeStatuses[row.status]||'Закрыт'));
       if(row.status==='pending'){
         const controls=create('div','sv-wave-actions');
         if(row.incoming)controls.append(tradeButton('Принять',()=>confirmTrade(row)),tradeButton('Отклонить',()=>tradeAction('reject',{p_trade:row.id})));
         else controls.append(tradeButton('Отозвать',()=>tradeAction('cancel',{p_trade:row.id})));
         entry.append(controls);
       }
       panel.append(entry);
     }
   }
   if(hadFocus){const field=focusName&&panel.querySelector('[name="'+CSS.escape(focusName)+'"]');(field&&!field.disabled?field:summary).focus({preventScroll:true});}
 }
 async function socialRpc(name,args,owner){
   if(!owner||!api())throw Error('Войди, чтобы обмениваться предметами.');
   const result=await api().auth.getSession();
   const session=result.data?.session;
   if(result.error||session?.user?.id!==owner||safeUser()!==owner||!currentSection())throw Error('Войди заново и открой магазин.');
   return api().rpc(name,args).setHeader('Authorization','Bearer '+session.access_token);
 }
 async function tradeRpc(action,args,owner){
   const {data,error}=await socialRpc('komi_shop_cosmetic_trade',{p_action:action,...args},owner);
   if(error){
     const messages={'Trade inventory changed':'Инвентарь изменился. Отклони предложение или попроси друга создать новое.',
       'Trade closed':'Предложение уже закрыто. Обнови список.','Confirmed friends required':'Обмен доступен между друзьями.',
       'Too many open trades':'У тебя уже десять открытых предложений.','Your inventory has changed':'Инвентарь изменился. Обнови магазин.'};
     throw Error(messages[error.message]||'Не удалось обновить обмен. Проверь предложения и попробуй ещё раз.');
   }
   return data;
 }
 async function loadTradeHints(requestState,owner,args={}){
   try{
     const {data,error}=await socialRpc('komi_trade_suggestions',args,owner);
     if(error)throw error;
     if(trades===requestState&&safeUser()===owner){
       trades.offered=data?.offered||[];trades.matches=data?.matches||[];trades.suggestionError=false;
     }
   }catch{if(trades===requestState)trades.suggestionError=true;}
 }
 async function saveTradeOffer(item,checked){
   const owner=safeUser(),requestState=trades;
   if(!owner||trades.busy||root.KomiShopCatalog?.isPreview?.()===true)return;
   trades.busy=true;renderTrades();
   await loadTradeHints(requestState,owner,{p_item:item,p_offer:checked});
   if(trades===requestState){trades.busy=false;renderTrades();
     $('komiShopTradeArea')?.querySelector('[name="'+CSS.escape('trade-offer-'+item)+'"]')?.focus({preventScroll:true});}
 }
 async function fetchTrades(){
   const owner=safeUser(),requestState=trades;
   if(!owner||trades.busy)return;
   trades.busy=true;renderTrades();
   try{
     const [data]=await Promise.all([tradeRpc('read',{},owner),loadTradeHints(requestState,owner)]);
     if(trades===requestState&&safeUser()===owner){trades.rows=Array.isArray(data)?data:[];trades.ready=true;trades.message='';}
   }catch(error){if(trades===requestState)trades.message=error.message;}
   finally{if(trades===requestState){trades.busy=false;renderTrades();}}
 }
 async function tradeAction(action,args){
   const owner=safeUser(),requestState=trades;
   if(!owner||trades.busy)return;
   trades.busy=true;trades.message='Сохраняем предложение…';renderTrades();
   try{
     await tradeRpc(action,args,owner);
     if(trades!==requestState||safeUser()!==owner)return;
     trades.message=tradeMessages[action];if(action==='send')trades.draft={};
     if(action==='accept'){
       void root.KomiPremiumStore?.refresh?.();
       await root.komiShopReloadStore?.(owner);
       root.KomiCollectionPerks?.refreshHistory?.();
     }
     const [rows]=await Promise.all([tradeRpc('read',{},owner).catch(()=>null),loadTradeHints(requestState,owner)]);
     if(trades===requestState&&Array.isArray(rows)){trades.rows=rows;trades.ready=true;}
   }catch(error){if(trades===requestState)trades.message=error.message;}
   finally{if(trades===requestState){trades.busy=false;renderTrades();}}
 }
 function confirmTrade(row){
   if(tradeConfirmation||trades.busy)return;
   const owner=safeUser(),before=document.activeElement;
   const dialog=create('dialog','sv7-purchase-dialog');
   dialog.setAttribute('aria-label','Подтвердить обмен');
   const description='Ты отдашь «'+productLabel(row.wanted)+'» и получишь «'+productLabel(row.offered)+'».';
   const close=()=>{
     tradeConfirmation=null;dialog.remove();if(before?.isConnected)before.focus({preventScroll:true});
   };
   const cancel=tradeButton('Отмена',close);
   const accept=tradeButton('Обменять предметы',()=>{close();if(owner===safeUser())void tradeAction('accept',{p_trade:row.id});});
   const actions=create('div','sv7-confirm-actions');actions.append(cancel,accept);
   dialog.append(create('h2','','Подтвердить обмен'),create('p','',description),actions);
   dialog.addEventListener('cancel',event=>{event.preventDefault();close();});
   tradeConfirmation=close;document.body.append(dialog);
   try{dialog.showModal();cancel.focus();}catch{close();}
 }
 function mount(container,props){
   if(!container?.querySelector('#shop.anicoin-shop'))return;
   const owner=props?.userId||'';
   if(state.owner!==owner){
     tradeConfirmation?.();trades=newTrades();
     state.owner=owner;state.friends=[];state.received=[];state.sent=[];
     state.booster=null;state.loaded=false;state.loading=false;state.status='';
   }
   state.store=props?.store||null;
   renderArea();renderTrades();refreshGiftButtons();
   if(owner&&!state.loaded&&!state.loading)void load(owner);
 }
 async function update(){
   if(!safeUser())return;
   state.loaded=false;state.status='';
   await load(safeUser());
 }
 function openGift(id,preferredRecipient=''){
   if(!currentSection())return;
   if(!safeUser()){if(typeof openAuthModal==='function')openAuthModal('login');return;}
   if(root.KomiShopCatalog?.canCheckout?.()!==true){showStatus('Подарки временно недоступны: цены ещё не подтверждены.');return;}
   if(!state.loaded){showStatus('Загружаем список друзей…');void update();return;}
   if(!state.friends.length){showStatus('Для подарков нужны подтверждённые друзья.');return;}
   root.KomiCommunityCinema?.useStyles?.();
   const product=item(id);if(!product||root.KomiShopCatalog?.isGiftable?.(product.id)!==true)return;
   const dialog=$('komiShopGiftDialog');
   if(!dialog||dialog.open)return;
   dialog.dataset.item=product.id;
   const recipient=$('komiShopGiftRecipient');
   if(preferredRecipient){
     if(!state.friends.some(friend=>friend.id===preferredRecipient))return;
     recipient.value=preferredRecipient;
   }else recipient.selectedIndex=0;
   $('komiShopGiftLabel').textContent=product.label+' · '+product.cost+' AniCoin. Подарок отправится выбранному другу.';
   $('komiShopGiftMessage').value='';
   dialog.querySelector('[data-gift-feedback]').textContent='';
   dialog.querySelector('[type="submit"]').textContent='Подарить за '+product.cost+' AniCoin';
   dialog.showModal();
   dialog.querySelector('[data-komi-shop-gift-close]')?.focus();
 }
 root.KomiShopSocial={mount,refresh:update,openGift,refreshGiftButtons,
  refreshTradeSuggestions:()=>{if(trades.open)void fetchTrades();},
  friends:()=>state.owner===safeUser()?state.friends.map(friend=>({...friend})):[]};
 for(const event of ['popstate','hashchange'])root.addEventListener?.(event,()=>{
   if(!currentSection())tradeConfirmation?.();
 });
 document.addEventListener('click',async event=>{
   const featuredButton=event.target.closest?.('[data-komi-shop-featured]');
   if(featuredButton&&currentSection()){
     const id=featuredButton.dataset.komiShopFeatured;
     if(!item(id))return;
     document.querySelector('[data-v3-category="all"],[data-shop-category="all"]')?.click();
     const target=document.querySelector('[data-v3-try="'+id+'"],[data-shop-preview="'+id+'"]');
     target?.click();
     document.querySelector('[data-v3-try="'+id+'"],[data-shop-preview="'+id+'"]')?.focus();
     return;
   }
   if(event.target.closest?.('[data-komi-shop-gift-close]')){
     $('komiShopGiftDialog')?.close();return;
   }
   const gift=event.target.closest?.('[data-komi-shop-gift]');
   if(gift&&currentSection()){
     openGift(gift.dataset.komiShopGift);
   }

 });
 document.addEventListener('submit',async event=>{
   if(event.target?.id!=='komiShopGiftForm')return;
   event.preventDefault();
   const dialog=$('komiShopGiftDialog');const product=item(dialog?.dataset.item);
   const owner=safeUser();const recipient=$('komiShopGiftRecipient')?.value;
   const note=$('komiShopGiftMessage')?.value||'';
   const postcard=$('komiShopGiftPostcard')?.value||null;
   if(!owner||!product||root.KomiShopCatalog?.isGiftable?.(product.id)!==true||!recipient||!state.friends.some(friend=>friend.id===recipient)||root.KomiShopCatalog?.canCheckout?.()!==true)return;
   const confirm=event.target.querySelector('[type="submit"]');if(confirm.disabled)return;confirm.disabled=true;
   const feedback=event.target.querySelector('[data-gift-feedback]');
   feedback.textContent='Отправляем подарок…';
   try{
     const auth=await api().auth.getSession();
     const session=auth.data?.session;
     if(auth.error||session?.user?.id!==owner||safeUser()!==owner||!dialog.isConnected||!dialog.open)
       throw Error('Повтори вход в аккаунт.');
     const {data,error}=await api().rpc('komi_postcard_gifts',{
       p_action:'send',p_item:product.id,p_recipient:recipient,p_message:note,p_style:postcard
     }).setHeader('Authorization','Bearer '+session.access_token);
     if(error)throw error;
     if(safeUser()===owner){
       state.received=data?.received||state.received;
       state.sent=data?.sent||state.sent;
       state.loaded=true;
       dialog.close();
       state.status='Подарок отправлен. Получатель увидит его в магазине.';
       const giftsPanel=currentSection()?.querySelector('.sv7-extras');
       if(giftsPanel)giftsPanel.open=true;
       if(typeof root.komiShopReloadStore==='function')void root.komiShopReloadStore();
       root.KomiCollectionPerks?.refreshHistory?.();
       renderArea();refreshGiftButtons();
     }
   }catch(error){
     if(safeUser()!==owner||!dialog.isConnected)return;
     const messages={'Daily gift limit reached (3)':'Сегодня уже отправлено три подарка.',
       'Friend already owns this item':'У друга уже есть этот предмет.','Not enough AniCoin':'Не хватает AniCoin.'};
     feedback.textContent=messages[error?.message]||'Подарок не отправлен. Попробуй ещё раз.';
   }
   finally{confirm.disabled=false;}
 });
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',()=>{
   if(currentSection())mount(document.getElementById('mainContainer'),currentProps());
 },{once:true});
 else if(currentSection())mount(document.getElementById('mainContainer'),currentProps());
})(window);
