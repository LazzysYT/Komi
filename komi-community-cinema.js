(function(root){
'use strict';
const viewer=()=>typeof currentUser==='undefined'?'':currentUser?.authUserId||'';
const api=()=>typeof _supabase==='undefined'?null:_supabase;
const filmType=type=>['movie','фильм'].includes(String(type||'').toLowerCase());
const preview=()=>root.KomiShopCatalog?.isPreview?.()===true;
const el=(tag,cls,text)=>{
 const node=document.createElement(tag);
 if(cls)node.className=cls;
 if(text!=null)node.textContent=text;
 return node;
};
function button(label,fn,cls='kcc-button'){
 const node=el('button',cls,label);node.type='button';node.addEventListener('click',fn);return node;
}
function status(message=''){
 const node=el('p','kcc-status',message);node.setAttribute('role','status');return node;
}
function useStyles(){
 if(document.getElementById('komi-community-cinema-style'))return;
 const link=el('link');link.id='komi-community-cinema-style';link.rel='stylesheet';
 link.href='/komi-community-cinema.css?v=20261129-frame-cinema';document.head.append(link);
}
async function rpc(name,args,{client=api(),owner='',valid=()=>true,write=false}={}){
 if(!client||!valid()||write&&preview())throw Error('Действие временно недоступно.');
 let token='';
 if(owner){
  const {data,error}=await client.auth.getSession();
  if(error||data?.session?.user?.id!==owner||!valid())throw Error('Войди в аккаунт заново.');
  token=data.session.access_token;
 }
 let request=client.rpc(name,args);
 if(token)request=request.setHeader('Authorization','Bearer '+token);
 const {data,error}=await request;
 if(error)throw Error(error.message);
 return data;
}
function safePoster(raw){
 if(!raw)return '';
 try{
  const url=new URL(raw,root.location.origin);
  return !url.username&&!url.password&&url.protocol==='https:'?url.href:'';
 }catch{return '';}
}
function filmRow(film,interactive=true){
 const id=Number(film.id),enabled=interactive&&film.available!==false&&Number.isSafeInteger(id)&&id>0;
 const row=el(enabled?'a':'div','kcc-film-row');
 if(enabled)row.href='/anime/'+id+'?season=1&episode=1#player';
 const media=el('span','kcc-film-poster'),src=safePoster(film.poster);
 if(src){
  const pic=el('img');pic.src=src;pic.alt='';pic.loading='lazy';pic.decoding='async';
  pic.addEventListener('error',()=>pic.remove(),{once:true});media.append(pic);
 }
 const copy=el('span','kcc-film-copy');copy.append(el('strong','',film.title));
 if(film.reason||film.year||film.available===false)
  copy.append(el('small','',film.reason||String(film.year||'Фильм недоступен')));
 row.append(media,copy);
 if(enabled)row.append(el('span','kcc-arrow','↗'));
 return row;
}
function filmList(films){
 const list=el('ol','kcc-film-list');
 for(const film of films||[]){
  const li=el('li');li.append(filmRow(film));list.append(li);
 }
 return list;
}
function programCard(program){
 const card=el('article','kcc-program');
 card.append(el('h3','',program.label),el('p','kcc-byline','Программа от '+program.author),
  el('p','kcc-intro',program.intro),filmList(program.films));
 return card;
}
function shareUrl(id){return new URL('/collection?program='+encodeURIComponent(id),root.location.origin).href;}
async function copyProgram(url,feedback){
 try{await navigator.clipboard.writeText(url);feedback.textContent='Ссылка скопирована.';}
 catch{
  const field=el('input','kcc-field');field.readOnly=true;field.value=url;field.setAttribute('aria-label','Ссылка на программу');
  feedback.replaceChildren(field);field.select();
 }
}
function programEditor(session,program,refresh){
 const form=el('form','kcc-editor');
 const label=el('input','kcc-field');label.name='title';label.maxLength=64;label.minLength=3;label.required=true;label.value=program?.label||'';
 const intro=el('textarea','kcc-field');intro.name='intro';intro.maxLength=280;intro.required=true;intro.rows=3;intro.value=program?.intro||'';
 const labelled=(caption,input)=>{const labelNode=el('label','kcc-label',caption);labelNode.append(input);return labelNode;};
 const query=el('input','kcc-field');query.type='search';query.maxLength=80;query.placeholder='Название фильма';
 const results=el('ul','kcc-picker-results'),picked=el('ol','kcc-film-list kcc-picked'),feedback=status();
 let films=[...(program?.films||[])],found=[],timer=0,epoch=0,busy=false;
 const save=el('button','kcc-button kcc-primary',program?'Сохранить изменения':'Создать ссылку');save.type='submit';
 const canSave=()=>films.length>=2&&films.every(film=>film.available!==false);
 function move(index,step,focus){
  const [film]=films.splice(index,1);films.splice(index+step,0,film);draw();
  picked.children[index+step]?.querySelector('[data-direction="'+focus+'"]')?.focus();
 }
 function draw(){
  picked.replaceChildren();
  for(const [i,film] of films.entries()){
   const entry=el('li');entry.append(filmRow(film,false));
   const controls=el('div','kcc-list-actions');
   const up=button('↑',()=>move(i,-1,'up')),down=button('↓',()=>move(i,1,'down'));
   up.setAttribute('aria-label','Поднять '+film.title);down.setAttribute('aria-label','Опустить '+film.title);
   up.dataset.direction='up';down.dataset.direction='down';
   up.disabled=busy||i===0;down.disabled=busy||i===films.length-1;
   const remove=button('Убрать',()=>{films.splice(i,1);draw();query.focus();});remove.disabled=busy;
   remove.setAttribute('aria-label','Убрать '+film.title);
   controls.append(up,down,remove);entry.append(controls);picked.append(entry);
  }
  results.replaceChildren();
  for(const film of found){
   const entry=el('li'),added=films.some(it=>it.id===film.id);
   const add=button(added?'Добавлено':'Добавить',()=>{films.push(film);draw();query.focus();});
   add.disabled=added||films.length>=6||busy;
   add.setAttribute('aria-label',added?film.title+' добавлен':'Добавить '+film.title);
   entry.append(filmRow(film,false),add);results.append(entry);
  }
  save.disabled=busy||!canSave()||preview();
 }
 query.addEventListener('input',()=>{
  const request=++epoch,term=query.value.trim();
  clearTimeout(timer);found=[];draw();feedback.textContent='';
  if(term.length<2)return;
  feedback.textContent='Ищем фильмы…';
  timer=setTimeout(async()=>{
   try{
    const data=await session.call({p_action:'search',p_query:term});
    if(request!==epoch||!form.isConnected)return;
    found=data||[];draw();feedback.textContent=found.length?'':'Фильмы не найдены.';
   }catch{if(request===epoch&&form.isConnected)feedback.textContent='Не удалось найти фильмы. Попробуй ещё раз.';}
  },240);
 });
 form.addEventListener('submit',async event=>{
  event.preventDefault();
  if(busy||!canSave()||!form.reportValidity())return;
  busy=true;draw();feedback.textContent='Сохраняем маршрут…';
  try{
   const data=await session.call({p_action:'save',p_id:program?.id||null,p_label:label.value,
    p_intro:intro.value,p_films:films.map(film=>Number(film.id))},true);
   if(form.isConnected)refresh(data);
  }catch(error){if(form.isConnected)feedback.textContent=error.message==='Program limit'?'Можно сохранить до 12 маршрутов.':'Не удалось сохранить маршрут. Проверь название, вступление и фильмы.';}
  finally{busy=false;draw();}
 });
 form.append(labelled('Название маршрута',label),labelled('Короткое вступление',intro),
  el('p','kcc-byline','Добавь от двух до шести фильмов в порядке просмотра.'),picked,labelled('Найти фильм',query),
  results,feedback,save);
 if(program)form.append(button('Отмена',()=>refresh()));
 draw();return form;
}
const programCache={owner:'',rows:null,edit:undefined,open:false};
const programPanels=new WeakMap();
function mountCollection(page,previous){
 if(!page?.isConnected||!api()||page.querySelector('[data-kcc-programs]'))return;
 useStyles();
 const owner=viewer(),params=new URL(root.location.href).searchParams,id=params.get('program');
 const routeKey=params.has('program')?'share:'+String(id):'mine';
 if(programCache.owner!==owner)Object.assign(programCache,{owner,rows:null,edit:undefined,open:false});
 const attach=panel=>{
  const tabs=page.querySelector('.kc-tabs');
  if(tabs)tabs.after(panel);else page.prepend(panel);
 };
 const prior=programPanels.get(previous);
 if(prior?.owner===owner&&prior.routeKey===routeKey){attach(previous);return;}
 const panel=el('details','kcc-panel');panel.dataset.kccPrograms='';panel.open=programCache.open||params.has('program');
 const summary=el('summary','','Маршруты от зрителей'),body=el('div','kcc-body'),mine=el('div','kcc-mine');
 panel.append(summary,body);attach(panel);programPanels.set(panel,{owner,routeKey});
 const valid=()=>panel.isConnected&&viewer()===owner;
 const session={call:(args,write=false)=>rpc('komi_viewer_program',args,{owner,valid,write})};
 let loaded=false;
 function draw(focusId){
  mine.replaceChildren();
  if(!owner){
   mine.append(el('p','kcc-byline','Войди, чтобы собрать свою программу.'),button('Войти',()=>{
    if(typeof openAuthModal==='function')openAuthModal('login');
   }));
   return;
  }
  if(programCache.edit!==undefined){
   mine.append(programEditor(session,programCache.edit,program=>{
    if(program)programCache.rows=[program,...(programCache.rows||[]).filter(x=>x.id!==program.id)];
    programCache.edit=undefined;draw(program?.id);
   }));
   mine.querySelector('input[name="title"]')?.focus({preventScroll:true});return;
  }
  if(programCache.rows===null){mine.append(status('Загружаем твои маршруты…'));return;}
  const newProgram=button('Собрать маршрут',()=>{programCache.edit=null;draw();},'kcc-button kcc-primary');
  newProgram.disabled=preview();mine.append(newProgram);
  if(!programCache.rows.length)mine.append(el('p','kcc-byline','Здесь появятся твои программы.'));
  for(const program of programCache.rows){
   const card=programCard(program),actions=el('div','kcc-list-actions'),feedback=status();
   const share=button('Скопировать ссылку',()=>copyProgram(shareUrl(program.id),feedback));
   const edit=button('Редактировать',()=>{programCache.edit=program;draw();});edit.disabled=preview();
   const remove=button('Удалить маршрут',()=>{
    if(actions.querySelector('[data-kcc-confirm]'))return;
    const confirm=button('Удалить и выключить ссылку',async()=>{
     confirm.disabled=true;
     try{
      await session.call({p_action:'remove',p_id:program.id},true);
      if(valid()){programCache.rows=programCache.rows.filter(x=>x.id!==program.id);sharedCards.get(program.id)?.replaceChildren(status('Этот маршрут уже недоступен.'));draw();mine.querySelector('button')?.focus();}
     }catch{if(valid()){confirm.disabled=false;feedback.textContent='Не удалось удалить маршрут.';}}
    });
    confirm.dataset.kccConfirm='';actions.append(confirm);confirm.focus();
   });remove.disabled=preview();
   actions.append(share,edit,remove);card.append(actions,feedback);mine.append(card);
   if(program.id===focusId){share.focus({preventScroll:true});feedback.textContent='Маршрут сохранён.';}
  }
 }
 const sharedCards=new Map();
 async function open(){
  if(loaded||!valid())return;
  loaded=true;
  if(params.has('program')){
   const shared=el('div','kcc-shared');body.append(shared);sharedCards.set(id,shared);
   shared.append(status('Открываем программу…'));
   if(!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id||''))shared.replaceChildren(status('Ссылка на маршрут недействительна.'));
   else void rpc('komi_viewer_program',{p_action:'share',p_id:id},{valid}).then(data=>{
    if(valid())shared.replaceChildren(data?programCard(data):status('Этот маршрут уже недоступен.'));
   }).catch(()=>{if(valid())shared.replaceChildren(status('Не удалось открыть маршрут.'));});
  }
  body.append(el('p','kcc-byline','Собери кинопрограмму и отправь ссылку друзьям. Её смогут открыть все, у кого есть ссылка.'),mine);draw();
  if(owner&&programCache.rows===null){
   try{const data=await session.call({p_action:'mine'});if(valid()){programCache.rows=data||[];draw();}}
   catch{if(valid())mine.replaceChildren(status('Не удалось загрузить маршруты.'),button('Повторить',()=>{loaded=false;body.replaceChildren();void open();}));}
  }
 }
 panel.addEventListener('toggle',()=>{if(!valid())return;programCache.open=panel.open;if(panel.open)void open();});
 if(panel.open)void open();
}

const screenings=new WeakMap();
function refreshFilm(context){
 const view=screenings.get(context);
 if(!view||!view.valid()||view.loaded)return;
 if(view.loading)view.pending=true;else void view.load();
}
function mountFilm(context){
 if(!context?.authId||!filmType(context.filmType)||!context.client||!/^\d+$/.test(context.animeId))return;
 const valid=()=>context.content.isConnected&&context.ownerIsCurrent?.()!==false&&
  context.content.contains(context.wrapper)&&context.content.contains(panel);
 const panel=el('details','kcc-panel kcc-after-film');panel.hidden=true;panel.dataset.kccAfterFilm='';
 const summary=el('summary','','После титров'),body=el('div','kcc-body');panel.append(summary,body);
 context.content.append(panel);
 const view={valid,loaded:false,loading:false,pending:false,load};screenings.set(context,view);
 const call=(action,note=null)=>rpc('komi_after_film',{p_anime:Number(context.animeId),p_action:action,p_note:note},
  {client:context.client,owner:context.authId,valid,write:action!=='read'});
 async function load(){
  view.loading=true;
  try{
   const data=await call('read');
   if(!data||!valid())return;
   view.loaded=true;useStyles();
   const form=el('form','kcc-editor'),field=el('textarea','kcc-field');
   field.maxLength=500;field.rows=3;field.required=true;field.value=data.note||'';
   field.placeholder='Какая сцена осталась с тобой?';
   const label=el('label','kcc-label','Личное впечатление');label.append(field);
   const feedback=status(),actions=el('div','kcc-list-actions');
   const save=el('button','kcc-button kcc-primary','Сохранить впечатление');save.type='submit';
   const remove=button('Удалить заметку',()=>mutate('remove'));
   remove.hidden=!data.note;save.disabled=preview();remove.disabled=preview();
   async function mutate(action){
    save.disabled=true;remove.disabled=true;
    try{
     const result=await call(action,field.value);
     if(!valid())return;
     if(action==='remove')field.value='';
     remove.hidden=!result?.note;
     feedback.textContent=action==='remove'?'Заметка удалена.':'Впечатление сохранено.';
    }catch{if(valid())feedback.textContent='Не удалось изменить заметку. Попробуй ещё раз.';}
    finally{if(valid()){save.disabled=preview();remove.disabled=preview();}}
   }
   form.addEventListener('submit',event=>{event.preventDefault();if(!save.disabled&&field.value.trim())void mutate('save');});
   actions.append(save,remove);form.append(label,el('p','kcc-byline','Эту запись видишь только ты.'),actions,feedback);
   body.append(form,el('h3','','Что посмотреть дальше'),filmList(data.recommendations));
   panel.hidden=false;
  }catch{}
  finally{
   view.loading=false;
   if(view.pending){view.pending=false;refreshFilm(context);}
  }
 }
 refreshFilm(context);
}
root.KomiCommunityCinema=Object.freeze({mountCollection,mountFilm,refreshFilm,useStyles});
})(window);
