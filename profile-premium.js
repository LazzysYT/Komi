/* KomiAnime profile release: safe presentation-only adapter.
 * Imported design ideas from the supplied 2026-11-18 archive; current backend wins.
 * Never writes profile data, grants purchases, or fabricates metrics.
 */
(function (root) {
  'use strict';
  var statusNames=['Смотрю','В планах','Просмотрено','Отложено','Брошено'];
  var gray=['#f0f0f0','#bdbdbd','#909090','#656565','#404040'];
  var escapeText=value=>String(value==null?'':value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  var number=value=>Math.max(0,Number.isFinite(Number(value))?Number(value):0);
  var format=value=>number(value).toLocaleString('ru-RU',{maximumFractionDigits:1});
  var blank=value=>'<p class="profile-empty">'+escapeText(value)+'</p>';
  var header=(name,meta)=>'<div class="profile-widget-heading"><h3>'+escapeText(name)+'</h3>'+(meta||'')+'</div>';
  var safeUrl=value=>{
    try {
      if(typeof value!=='string'||!value.trim())return '';
      var u=new URL(value,location.origin);
      return u.protocol==='https:'||u.origin===location.origin&&u.protocol==='http:'?u.href:'';
    }catch{return ''}
  };
  var appearances=new Map(),metricOverrides=new Map();
  var lastProfile=null,rootObserver=null,previousTab='overview';
  var prefersLessMotion=()=>Boolean(root.matchMedia&&root.matchMedia('(prefers-reduced-motion: reduce)').matches);
  function guest(){
    return '<section id="profile" class="komi-profile-studio komi-profile-guest" aria-labelledby="komi-profile-guest-title">'+
      '<div class="komi-profile-guest-emblem" aria-hidden="true">K</div><span class="komi-profile-guest-label">ЛИЧНЫЙ ПРОФИЛЬ</span>'+
      '<h1 id="komi-profile-guest-title">Твой уголок в KomiAnime</h1>'+
      '<p>Войди, чтобы открыть свои списки, историю просмотра, друзей и достижения.</p>'+
      '<div class="komi-profile-guest-actions"><button type="button" data-profile-guest-login>Войти в профиль</button>'+
      '<a href="/catalog">Открыть каталог</a></div></section>';
  }
  function navigation(active,friendCount,listCount=0,awardCount=0,canSeeActivity=false,isMe=false){
    var pages=[
      ['overview','Обзор',null],
      ['anime','Списки',listCount],
      ...(isMe?[['history','История',null]]:[]),
      ['friends','Друзья',friendCount],
      ['achievements','Достижения',awardCount],
      ...(canSeeActivity?[['activity','Активность',null]]:[]),
      ['comments','Стена',null]
    ];
    var renderButton=([id,name,count])=>
      '<button type="button" class="komi-profile-tab'+(id===active?' active':'')+'" data-profile-tab="'+id+'" aria-pressed="'+(id===active)+'" aria-controls="komiProfilePanel">'+
      '<span>'+name+'</span>'+(count===null?'':'<small class="profile-tab-counter">'+format(count)+'</small>')+'</button>';
    return '<nav class="profile-navigation-shell" aria-label="Разделы профиля"><h3 class="profile-navigation-title">Разделы профиля</h3>'+
      '<div class="komi-profile-tabs profile-premium-tabs" data-profile-active="'+escapeText(active)+'">'+pages.map(renderButton).join('')+'</div></nav>';
  }
  function viewingTime(seconds){
    if(!Number.isSafeInteger(seconds)||seconds<0)return null;
    if(seconds===0)return '0 мин';
    if(seconds<60)return seconds+' сек';
    var mins=Math.floor(seconds/60),h=Math.floor(mins/60),m=mins%60;
    return h?format(h)+' ч'+(m?' '+m+' мин':''):m===1?'1 минута':m+' мин';
  }
  function summary(ctx){
    var xp=Math.min(499,number(ctx.xp)),level=Math.max(1,number(ctx.level)),multiplier=Math.max(1,number(ctx.multiplier));
    var initial=ctx.canReadMetrics?'Загрузка…':'Недоступно';
    var reason=ctx.canReadMetrics?'Загружаем подтверждённую статистику':'Нет доступной статистики для этого профиля';
    if(ctx.preview)return '<section class="profile-widget profile-preview-summary" aria-label="Статистика профиля">Личная статистика доступна только владельцу.</section>';
    var total=statusNames.reduce((sum,key)=>sum+number(ctx.listCounts?.[key]),0);
    var listMeters=['Смотрю','Просмотрено','В планах'].map((name,index)=>{
      var count=number(ctx.listCounts?.[name]);
      var share=total ? count/total : 0;
      var meter=total
        ? 'role="meter" aria-label="'+name+' · доля от всех тайтлов в списках" aria-valuemin="0" aria-valuemax="'+total+'" aria-valuenow="'+count+'" aria-valuetext="'+format(count)+' из '+format(total)+'"'
        : 'aria-hidden="true"';
      return '<div class="profile-summary-item profile-list-meter" data-profile-meter="'+index+'">'+
        '<strong'+(ctx.listCounts?'':' class="is-missing"')+'>'+(ctx.listCounts?format(count):'—')+'</strong><span>'+name+'</span>'+
        '<span class="profile-insight-track" '+meter+'><i style="--profile-insight:'+share+'"></i></span></div>';
    }).join('');
    return '<section class="profile-summary komi-profile-insights" aria-label="Статистика профиля">'+
      '<div class="komi-level-progress profile-xp-capsule" aria-label="Уровень '+level+', '+xp+' из 500 XP, множитель '+multiplier+'x">'+
      '<span class="profile-xp-level">Уровень <strong>'+format(level)+'</strong></span>'+
      '<span class="profile-xp-bar"><span>'+format(xp)+' / 500 XP</span><span class="profile-xp-progress-track" style="--komi-xp-percent:'+(xp/5).toFixed(2)+'%"><progress max="500" value="'+xp+'">'+xp+' из 500</progress><span class="komi-display-checkpoints" aria-hidden="true">'+[125,250,375,500].map(point=>'<i'+(xp>=point?' data-reached':'')+'></i>').join('')+'</span></span><small class="profile-xp-remaining">До уровня '+format(level+1)+': '+format(500-xp)+' XP</small></span>'+
      '<span class="profile-xp-multiplier'+(multiplier>1?' is-premium':'')+'">×'+format(multiplier)+'</span></div>'+
      listMeters+'<div class="profile-summary-item profile-list-meter" data-profile-meter="3"><strong class="is-missing" data-profile-field="hours" aria-live="polite" title="'+reason+'">'+initial+'</strong><span>Время просмотра</span>'+
      '<span class="profile-insight-track" data-profile-time-bar aria-hidden="true"><i></i></span>'+
      (ctx.canReadMetrics?'<small class="profile-time-note" data-profile-watch-pending role="status" hidden>Ожидает синхронизации</small><button type="button" class="profile-stat-retry" data-profile-stat-retry hidden>Повторить</button>':'')+'</div>'+
      '<div class="profile-summary-item profile-watch-episodes"><strong class="is-missing" data-profile-field="episodes" aria-live="polite" title="'+reason+'">'+initial+'</strong><span>Серий посмотрено</span></div>'+
      (ctx.walletTile||'')+'<button class="profile-summary-item profile-friend-count" type="button" data-profile-jump="friends"><strong data-profile-friends-total>'+
      (ctx.friendCount==null?'—':format(ctx.friendCount))+'</strong><span>Друзей</span></button></section>';
  }
  // Read only the authenticated owner's server-marked episodes and active time.
  // The AniCoin ledger is not a reconstruction of playback before it existed.
  var viewingStats={owner:null,at:0,loading:false,episodes:null,seconds:null,failed:false,pending:false};
  function profileStatsOwner(profile){
    if(!profile||profile.dataset.profileOwner!=='true'||profile.dataset.profilePreview==='true'||typeof currentUser==='undefined')return null;
    return currentUser?.username===profile.dataset.profileUser?currentUser.authUserId||null:null;
  }
  function paintViewingStats(profile,state){
    if(!state.owner||profileStatsOwner(profile)!==state.owner)return;
    var values={episodes:state.episodes,hours:state.seconds};
    for(var key of Object.keys(values)){
      var el=profile.querySelector('[data-profile-field="'+key+'"]'),value=values[key];
      if(!el)continue;
      var known=Number.isSafeInteger(value)&&value>=0;
      el.classList.toggle('is-missing',!known);
      el.removeAttribute('data-profile-count');
      el.textContent=known?(key==='hours'?viewingTime(value):format(value)):state.loading?'Загрузка…':'Недоступно';
      el.title=known?(key==='hours'?'Точное время встроенного плеера плюс ранее учтённое время AniCoin. Внешний плеер может не передавать точное время.':'Количество серий, отмеченных просмотренными на сервере.')+(state.failed?' Последние подтверждённые данные.':''):state.loading?'Загрузка статистики':'Не удалось получить проверенные данные';
    }
    var retry=profile.querySelector('[data-profile-stat-retry]');
    if(retry)retry.hidden=state.loading||!(state.failed||state.pending);
    var pending=profile.querySelector('[data-profile-watch-pending]');
    if(pending)pending.hidden=!state.pending;
    var track=profile.querySelector('[data-profile-time-bar]');
    if(track && Number.isSafeInteger(state.seconds)){
      var target=Math.max(36000,Math.ceil(state.seconds/36000)*36000);
      track.title='Прогресс к '+(target/3600)+' ч';
      track.firstElementChild.style.setProperty('--profile-insight',state.seconds/target);
    }
  }
  async function readViewingStats(profile,force=false){
    var uid=profileStatsOwner(profile);
    if(!uid||typeof _supabase==='undefined'||!_supabase)return;
    if(viewingStats.owner!==uid)viewingStats={owner:uid,at:0,loading:false,episodes:null,seconds:null,failed:false,pending:false};
    var state=viewingStats;
    if(state.loading||(!force&&state.at&&Date.now()-state.at<45000)){paintViewingStats(profile,state);return;}
    state.loading=true;state.failed=false;paintViewingStats(profile,state);
    var abort=new AbortController(),timer;
    try{
      await root.KomiWatchStats?.flush?.(uid);
      if(viewingStats!==state||currentUser?.authUserId!==uid)return;
      timer=setTimeout(()=>abort.abort(),8000);
      var [count,time]=await Promise.allSettled([
        _supabase.from('komi_watched_episodes').select('anime_id',{count:'exact',head:true}).eq('user_id',uid).abortSignal(abort.signal),
        _supabase.rpc('komi_read_profile_watch_seconds',{p_owner:uid}).abortSignal(abort.signal)
      ]);
      if(viewingStats!==state||currentUser?.authUserId!==uid)return;
      var episodeValue=count.status==='fulfilled'&&!count.value.error?count.value.count:null;
      var rawTime=time.status==='fulfilled'&&!time.value.error?time.value.data:null;
      var seconds=rawTime==null?null:Number(rawTime);
      var valid=value=>Number.isSafeInteger(value)&&value>=0;
      if(valid(episodeValue))state.episodes=episodeValue;
      if(valid(seconds))state.seconds=seconds;
      state.pending=root.KomiWatchStats?.hasPending?.(uid)===true;
      state.failed=!valid(episodeValue)||!valid(seconds);
    }catch(error){state.failed=true;}
    finally{
      clearTimeout(timer);state.loading=false;state.at=Date.now();
      if(viewingStats===state)paintViewingStats(document.getElementById('profile'),state);
    }
  }
  for(const event of ['komi:watch-stats-saved','komi:watch-completed'])
    root.addEventListener?.(event,({detail})=>{
      if(viewingStats.owner===detail)viewingStats.at=0;
      if(typeof currentView!=='undefined'&&currentView!=='profile')return;
      const opening=document.getElementById('profile');
      if(profileStatsOwner(opening)===detail)void readViewingStats(opening,true);
    });
  function achievementWidget(username,isMe,full=false){
    var info=typeof komiAchievements==='function'?komiAchievements(username):{xp:0,achievements:[],badges:[]};
    // Backward-compatible preview for public profiles with older achievement data.
    var definitions=Array.isArray(info.achievements)?info.achievements:[
      ['first-watch','Просмотр','Первый просмотр',info.watched,1],
      ['watch-ten','Просмотр','10 аниме',info.watched,10],
      ['watch-50','Просмотр','Знаток аниме',info.watched,50],
      ['friend-one','Сообщество','Первый друг',info.friends,1],
      ['watching-five','Просмотр','Марафон',info.watching,5]
    ].map(([id,category,label,value,target])=>({
      id,category,label,value:Math.min(target,number(value)),target,earned:number(value)>=target
    }));
    var earned=definitions.filter(item=>item.earned).length;
    var unlocked=definitions.filter(item=>item.earned);
    var next=definitions.filter(item=>!item.earned&&number(item.target)>0)
      .sort((a,b)=>number(b.value)/number(b.target)-number(a.value)/number(a.target))[0];
    var chosen=full?definitions:unlocked.slice(-2).concat(next?[next]:unlocked.slice(-3,-2));
    var renderTiles=items=>'<div class="profile-achievements"'+(isMe?' data-komi-quests':'')+'>'+items.map(item=>{
      var progress=Math.min(number(item.target),number(item.value));
      var unlocked=Boolean(item.earned);
      return '<div class="profile-achievement'+(unlocked?' is-earned':' is-locked')+'" tabindex="0" data-profile-tilt title="'+escapeText(item.label)+': '+progress+'/'+item.target+'">'+
        '<span class="profile-achievement-icon" aria-hidden="true">'+(unlocked?'✦':'◇')+'</span>'+
        '<span class="profile-achievement-progress">'+progress+'/'+item.target+'</span>'+
        '<small>'+escapeText(item.label)+'</small></div>';
    }).join('')+'</div>';
    var tiles=full?['Просмотр','Коллекция','Сообщество','Опыт'].map(category=>{
      var items=chosen.filter(item=>item.category===category);
      return items.length?'<div class="profile-achievement-group"><h4 style="font-size:12px;font-weight:800;color:#E2E2E2;margin:17px 0 9px">'+escapeText(category)+'</h4>'+renderTiles(items)+'</div>':'';
    }).join(''):renderTiles(chosen);
    return '<section class="profile-widget profile-achievement-widget'+(full?' profile-achievements-full':'')+'">'+
      header(full?'Все достижения':'Витрина достижений','<span class="profile-caption">'+earned+' / '+definitions.length+'</span>')+
      '<p class="profile-caption" style="margin:0 0 12px">Открыто '+earned+' из '+definitions.length+' достижений</p>'+
      tiles+
      (!definitions.length?'<p class="profile-achievements-empty">Загружаем достижения…</p>':'')+
      (!full?'<button type="button" class="profile-shop-link" data-profile-jump="achievements">Все достижения ('+definitions.length+')</button>':'')+
      (isMe&&full?'<button type="button" class="profile-shop-link" data-komi-onclick="openAniCoinShop()">Открыть магазин AniCoin</button>':'')+'</section>';
  }
  function watchHistory(ctx){
    if(!ctx.isMe||ctx.resumeReady===false)return [];
    var prefix=ctx.username+'_';
    var store=typeof komiEpisodeProgress==='object'&&komiEpisodeProgress?komiEpisodeProgress:{};
    return Object.entries(store).filter(([key,p])=>key.startsWith(prefix)&&p&&typeof p==='object')
      .map(([key,p])=>({id:key.slice(prefix.length),item:p,anime:ctx.profileAnimeById.get(key.slice(prefix.length))}))
      .filter(x=>/^[0-9]{1,15}$/.test(x.id)&&Number.isSafeInteger(Number(x.item.index))&&Number(x.item.index)>=0&&Number.isSafeInteger(Number(x.item.season))&&Number(x.item.season)>0)
      .sort((a,b)=>number(b.item.updated)-number(a.item.updated));
  }
  function posterUrl(value){
    var url=safeUrl(value);
    if(!url)return '';
    if(url.startsWith(location.origin+'/api/poster?'))return url;
    return '/api/poster?src='+encodeURIComponent(url);
  }
  function watchCards(ctx,limit,unfinishedOnly=false){
    // Share the exact completed-episode boundary with the home shelf.
    var items=watchHistory(ctx);
    if(unfinishedOnly)items=items.filter(({item})=>root.KomiHomeDiscovery?.unfinished?.(item)===true);
    return items.slice(0,limit).map(({id,item,anime})=>{
      var secs=number(item.time),duration=number(item.duration);
      var ratio=duration?Math.min(1,secs/duration):0;
      var stamp=Math.floor(secs/60)+':'+String(Math.floor(secs%60)).padStart(2,'0');
      var poster=posterUrl(anime&&anime.poster);
      var title=escapeText(anime&&anime.title||'Аниме #'+id);
      var season=Math.max(1,number(item.season));
      var grouped=root.KomiPlayerCore?.seasonEpisodes?.(Array.isArray(anime?.episodes)?anime.episodes:[],season)||[];
      var episode=number(grouped.find(entry=>entry.slots.includes(Number(item.index)))?.number)||number(item.index)+1;
      var completed=duration>0&&secs>=duration-5;
      var action=completed?'Снова':secs>0?'Продолжить':'Смотреть';
      var timestamp=completed?'Серия просмотрена':secs>0?'Продолжить с '+stamp:'Смотреть с начала';
      return '<a class="profile-watch-card" href="/anime/'+encodeURIComponent(id)+'?season='+season+'&amp;episode='+episode+'#player" data-profile-resume="'+escapeText(id)+'" aria-label="'+action+' '+title+', серия '+episode+'">'+
        '<span class="profile-watch-image">'+(poster?'<img src="'+escapeText(poster)+'" alt="" loading="lazy" decoding="async" data-komi-onerror="komiCardPosterFallback(this)">':'<span class="profile-watch-fallback" aria-hidden="true">K</span>')+'</span>'+
        '<span class="profile-watch-info"><strong>'+title+'</strong><small>Сезон '+season+' · Серия '+episode+'</small>'+
        (secs>0&&duration>0?'<span class="profile-watch-progress"><i style="--profile-watch-progress:'+ratio+'"></i></span>':'')+
        '<small class="profile-watch-timestamp">'+timestamp+'</small></span>'+
        '<span class="profile-watch-action" aria-hidden="true">'+action+'</span></a>';
    }).join('');
  }
  function friendAvatarMarkup(name,profile,label) {
    var avatar=typeof komiSafeAvatarUrl==='function'?komiSafeAvatarUrl(profile.avatar):safeUrl(profile.avatar);
    var id=profile.publicAvatarUserId||'';
    return '<span class="profile-friend-avatar" style="position:relative;overflow:hidden" aria-hidden="true">'+escapeText(label.slice(0,1))+
      '<img'+(avatar?' src="'+escapeText(avatar)+'"':'')+
      ' data-komi-friend-avatar="'+escapeText(id?'':name)+'" data-komi-friend-avatar-id="'+escapeText(id)+'"'+' alt="" loading="lazy" decoding="async"'+
      ' style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover;border-radius:inherit'+(avatar?'':';visibility:hidden')+'"></span>';
  }
  function friendRows(names) {
    return names.slice(0,3).map((name,i)=>{
      var p=userProfiles[name]||{};
      var label=typeof komiVisibleUsername==='function'
        ? komiVisibleUsername(name,p,false) : String(p.displayName||name);
      return '<button type="button" data-kpe-friend data-komi-onclick="openProfile(window.komiProfileFriendNames['+i+'])">'+
        friendAvatarMarkup(name,p,label)+'<span><strong>'+escapeText(label)+'</strong><small>Открыть профиль</small></span></button>';
    }).join('');
  }
  function fullFriendRows(names) {
    return names.map((name,i)=>{
      var profile=userProfiles[name]||{};
      var label=typeof komiVisibleUsername==='function'
        ? komiVisibleUsername(name,profile,false) : String(profile.displayName||name);
      return '<button type="button" class="komi-profile-friend" data-kpe-friend style="display:inline-flex;align-items:center;gap:10px;min-width:185px;max-width:100%;text-align:left;margin:4px" data-komi-onclick="openProfile(window.komiProfileFriendNames['+i+'])">'+
        friendAvatarMarkup(name,profile,label)+'<span style="min-width:0"><strong style="display:block;overflow-wrap:anywhere">'+escapeText(label)+'</strong>'+
        '<small style="display:block;color:#999;font-size:10px">Открыть профиль</small></span></button>';
    }).join('');
  }
  function genreCounts(ids, animeById){
    var totals=new Map();
    for(var id of new Set(Array.from(ids||[],String))){
      var item=animeById?.get(id);
      var raw=Array.isArray(item?.genres)?item.genres:[item?.genre];
      var used=new Set();
      for(var genre of raw){
        var name=typeof genre==='string'?genre.trim():String(genre?.russian||genre?.name||'').trim();
        var key=name.toLocaleLowerCase('ru-RU');
        if(!name||name.length>60||used.has(key))continue;
        used.add(key);
        var entry=totals.get(key)||{name,count:0};
        entry.count++;
        totals.set(key,entry);
      }
    }
    return [...totals.values()].sort((a,b)=>b.count-a.count||a.name.localeCompare(b.name,'ru')).slice(0,5)
      .map(item=>[item.name,item.count]);
  }
  function overviewGenres(topGenres,isMe){
    var peak=number(topGenres?.[0]?.[1])||1;
    return (Array.isArray(topGenres)?topGenres:[]).map(([name,count])=>
      '<button class="profile-genre" type="button" data-profile-genre="'+escapeText(name)+'">'+
      '<span class="profile-overview-genre-name">'+escapeText(name)+'</span><strong>'+format(count)+'</strong>'+
      '<i aria-hidden="true" style="--profile-genre-meter:'+Math.min(100,100*number(count)/peak).toFixed(1)+'%"></i></button>'
    ).join('')||blank(isMe?'Появятся после первых просмотренных серий.':'Пока нет данных о просмотренных жанрах.');
  }
  function paintOverviewGenres(node,topGenres,isMe){
    if(!node||node.contains(document.activeElement))return;
    var markup=overviewGenres(topGenres,isMe);
    if(node.komiGenreMarkup===markup)return;
    node.komiGenreMarkup=markup;
    node.innerHTML=markup;
  }
  function overviewActivity(ctx){
    if(!ctx.isMe||!ctx.canSeeProfileActivity)return '';
    var owner=escapeText(ctx.activityOwner||'');
    return '<section class="profile-widget profile-activity-shortcut" data-profile-week-owner="'+owner+'">'+header('Недавняя активность')+
      '<dl class="profile-overview-metrics"><div><dt>Серий отмечено с понедельника <small>UTC</small></dt><dd data-profile-week-episodes>—</dd></div>'+
      '<div><dt>Дней подряд с отметкой</dt><dd data-profile-week-streak>—</dd></div></dl>'+
      '<p class="profile-overview-activity-state" data-profile-week-status aria-live="polite"></p><button class="profile-text-button" type="button" data-profile-week-retry hidden>Повторить</button>'+
      '</section>';
  }
  function overviewRewards(ctx){
    if(!ctx.isMe||!ctx.canSeeProfileActivity)return '';
    return '<section class="profile-widget profile-rewards-widget">'+header('Задания на сегодня')+
      '<button type="button" class="profile-shop-link" data-profile-jump="activity">Задания и награды</button></section>';
  }
  function favoriteShowcase(ctx){
    var favoriteIds=Object.keys(userFavorites[ctx.username]||{});
    var premiumShowcase=window.KomiPremium?.isActiveName?.(ctx.username)===true;
    var favoriteLimit=premiumShowcase?6:5;
    var favoriteAnime=favoriteIds.map(id=>ctx.profileAnimeById.get(String(id))).filter(Boolean).slice(0,favoriteLimit);
    if(!favoriteAnime.length&&!ctx.isMe)return '';
    var favoriteTiles=favoriteAnime.map(anime=>{
      var poster=posterUrl(anime.poster),id=escapeText(anime.id),uk=root.KomiLocale?.media(anime).title;
      return '<a href="/anime/'+encodeURIComponent(anime.id)+'" data-profile-anime="'+id+'" title="'+escapeText(anime.title)+'" aria-label="Открыть '+escapeText(anime.title)+'">'+
        (poster?'<img loading="lazy" src="'+escapeText(poster)+'" alt="">':'<div class="profile-favorite-missing">K</div>')+
        '<strong'+(uk?' data-komi-uk="'+escapeText(uk)+'"':'')+'>'+escapeText(anime.title)+'</strong></a>';
    }).join('');
    if(ctx.isMe)for(let i=favoriteAnime.length;i<favoriteLimit;i++)
      favoriteTiles+='<button type="button" class="profile-empty-slot" data-profile-add-favorite aria-label="Выбрать любимое аниме">+</button>';
    var add=ctx.isMe&&favoriteAnime.length<favoriteLimit
      ? '<button type="button" class="profile-text-button" data-profile-add-favorite>Добавить аниме</button>':'';
    var all=favoriteIds.length
      ? '<button type="button" class="profile-text-button" data-profile-list="Любимые">Все любимые · '+favoriteIds.length+'</button>':'';
    return '<section class="profile-widget profile-favorites-widget"'+(premiumShowcase?' data-premium-slots="6"':'')+'>'+
      header('Любимые аниме',all)+
      (favoriteTiles?'<div class="profile-favorites">'+favoriteTiles+'</div>':'')+add+'</section>';
  }
  function content(ctx){
    if(ctx.preview){
      if(ctx.section==='achievements')return '<section class="profile-widget">'+header('Достижения')+blank('Личные достижения недоступны в публичном просмотре.')+'</section>';
      if(ctx.section==='overview')return '';
      return '';
    }
    var fullCounts=statusNames.reduce((total,key)=>total+number(ctx.statsCounts[key]),0);
    var history=watchHistory(ctx);
    var historyFailure=ctx.isMe&&ctx.resumeFailed?'<div class="profile-history-error" role="status">'+
      blank(ctx.resumeReady===false?'Не удалось загрузить историю просмотра.':'Не удалось обновить историю. Сохранённые записи остаются доступны.')+
      '<button type="button" class="profile-text-button" data-profile-history-retry>Повторить</button></div>':'';
    if(ctx.section==='history')return '<section class="profile-widget profile-history-full profile-enter">'+
      header('История просмотра','<span class="profile-caption">Последние эпизоды</span>')+
      (ctx.isMe?historyFailure+'<div class="profile-watch-grid">'+(watchCards(ctx,30)||(ctx.resumeFailed?'':blank(ctx.resumeReady===false?'Загружаем историю просмотра…':'Здесь появятся последние серии и сохранённые таймкоды после просмотра.')))+'</div>'+
       (history.length>30?'<p class="profile-caption">Показаны 30 последних тайтлов.</p>':''):blank('История просмотра доступна только владельцу профиля.'))+'</section>';
    if(ctx.section==='achievements')return '<div class="profile-enter">'+achievementWidget(ctx.username,ctx.isMe,true)+'</div>';
    if(ctx.section!=='overview')return '';

    var statusColors=['#F1F1F1','#D0D0D0','#A8A8A8','#7F7F7F','#535353'];
    var segmentNames=statusNames.map((name,i)=>[name,number(ctx.statsCounts[name]),statusColors[i]]);
    var distribution=segmentNames.filter(([,count])=>count>0).map(([name,count,color])=>
      '<span class="profile-distribution-part" style="--profile-segment:'+color+';flex:'+count+'"></span>'
    ).join('');
    var legend=segmentNames.map(([name,count,color])=>
      '<button type="button" class="profile-list-shortcut" data-profile-list="'+name+'" aria-label="'+name+': '+count+' — открыть список">'+
      '<i class="profile-list-marker" style="--profile-segment:'+color+'" aria-hidden="true"></i>'+
      '<span>'+name+'</span><strong>'+format(count)+'</strong><small>'+(fullCounts?Math.round(count/fullCounts*100)+'%':'—')+'</small></button>'
    ).join('');
    var stats='<section class="profile-widget profile-stats-widget">'+header(ctx.isMe?'Статистика списков':'Списки аниме',
      '<button type="button" class="profile-text-button" data-profile-jump="anime">Все списки · '+format(fullCounts)+'</button>')+
      '<div class="profile-distribution" aria-hidden="true">'+
      (fullCounts?distribution:'<span class="profile-distribution-empty"></span>')+'</div>'+
      '<div class="profile-list-shortcuts">'+legend+'</div></section>';
    var resumeCards=ctx.isMe&&ctx.canSeeProfileActivity?watchCards(ctx,2,true):'';
    var watching=resumeCards?'<section class="profile-widget profile-continue-widget">'+header('Недавнее',
      '<button type="button" class="profile-text-button" data-profile-jump="history">Вся история</button>')+
      '<div class="profile-watch-grid">'+resumeCards+'</div></section>':'';
    var friends='<section class="profile-widget profile-friends-widget">'+header('Друзья',ctx.isMe?'<span class="profile-caption">'+ctx.myFriends.length+'</span>':'')+
      '<div class="profile-friends-mini">'+(friendRows(ctx.myFriends)||blank(ctx.isMe?'Список друзей пока пуст.':'Список друзей этого пользователя недоступен.'))+'</div>'+
      '<button type="button" class="profile-shop-link" data-profile-jump="friends">Все друзья</button>'+
      (ctx.isMe?'<button type="button" class="profile-shop-link" data-profile-rooms>Заявки и совместный просмотр</button>':'')+'</section>';
    var genres='<section class="profile-widget profile-genres-widget">'+header('Любимые жанры')+
      '<p class="profile-overview-genre-hint">'+(ctx.isMe?'По просмотренным тайтлам и недавним отметкам.':'По тайтлам со статусом «Просмотрено».')+'</p>'+
      '<div class="profile-genres profile-overview-genres" data-profile-overview-genres>'+overviewGenres(ctx.topGenres,ctx.isMe)+'</div></section>';
    return '<div class="profile-bento profile-overview-bento profile-enter">'+
      '<div class="profile-bento-main">'+watching+'<div class="profile-overview-library">'+stats+genres+'</div></div>'+
      '<aside class="profile-bento-side">'+overviewActivity(ctx)+friends+overviewRewards(ctx)+'</aside>'+
      '</div>';
  }
  function syncWallet(){
    var profile=document.getElementById('profile');
    if(!profile)return;
    var me=typeof currentUser!=='undefined'?currentUser:null;
    var balance=(me&&me.authUserId&&profile.dataset.profileUser===me.username&&
      typeof aniCoinOwner!=='undefined'&&aniCoinOwner===me.authUserId&&typeof aniCoinWallet!=='undefined')?aniCoinWallet&&aniCoinWallet.balance:null;
    var item=profile.querySelector('[data-profile-balance]');
    if(item)item.textContent=balance==null?'—':format(balance);
  }
  function appearance(username,opts){
    if(!opts||typeof opts!=='object')return;
    appearances.set(username,opts);
    var profile=document.getElementById('profile');
    if(!profile||profile.dataset.profileUser!==username)return;
    var cover=profile.querySelector('[data-profile-cover]');
    if(cover&&Object.hasOwn(opts,'banner')){
      cover.replaceChildren();
      var url=safeUrl(opts.banner);
      if(url){var el=document.createElement(opts.video?'video':'img');el.src=url;if(opts.video){el.muted=true;el.loop=true;el.playsInline=true;el.autoplay=!prefersLessMotion()}else el.alt='';cover.append(el)}
    }
    var frame=profile.querySelector('[data-profile-frame]');
    if(frame)frame.dataset.frame=['red','neon','none','white'].includes(opts.frame)?opts.frame:'none';
    var bio=profile.querySelector('[data-profile-field="bio"]');
    if(bio&&opts.bio!==undefined){bio.textContent=String(opts.bio).slice(0,240);bio.hidden=!bio.textContent.trim();}
    var presence=profile.querySelector('[data-profile-presence]');
    if(presence&&opts.status!==undefined){presence.textContent=String(opts.status).slice(0,100);presence.hidden=!presence.textContent.trim();}
  }
  function metrics(username,data){
    if(!data||typeof data!=='object')return;
    metricOverrides.set(username,data);
    var profile=document.getElementById('profile');
    if(!profile||profile.dataset.profileUser!==username||profile.dataset.profilePreview==='true')return;
    for(var key of ['episodes','hours','meanScore']){
      var element=profile.querySelector('[data-profile-field="'+key+'"]'),value=data[key];
      if(!element)continue;
      if(value==null||!Number.isFinite(Number(value))||Number(value)<0){element.textContent='—';element.classList.add('is-missing');element.removeAttribute('data-profile-count');continue;}
      element.classList.remove('is-missing');
      element.removeAttribute('title');
      element.textContent=format(value);
      element.dataset.profileCount=String(value);
    }
  }
  function refreshFriends(names) {
    var profile=document.getElementById('profile');
    if(!profile||!Array.isArray(names)||typeof currentUser==='undefined'||
       profile.dataset.profileUser!==currentUser?.username||profile.dataset.profilePreview==='true')return;
    root.komiProfileFriendNames=names.slice();
    var widget=profile.querySelector('.profile-friends-widget');
    if(widget){
      var caption=widget.querySelector('.profile-caption');
      if(caption)caption.textContent=String(names.length);
      var list=widget.querySelector('.profile-friends-mini');
      if(list)list.innerHTML=friendRows(names)||blank('Список друзей пока пуст.');
    }
    var fullList=profile.querySelector('.komi-profile-friend-list');
    if(fullList)fullList.innerHTML=fullFriendRows(names)||'<p>Пока нет друзей.</p>';
    var fullHeading=profile.querySelector('.komi-profile-friends-section > h3');
    if(fullHeading)fullHeading.textContent='Друзья ('+names.length+')';
    var badge=profile.querySelector('[data-profile-friends-count]');
    if(badge)badge.textContent='◉ Друзей: '+names.length;
    var total=profile.querySelector('[data-profile-friends-total]');
    if(total)total.textContent=format(names.length);
    var tabCount=profile.querySelector('[data-profile-tab="friends"] .profile-tab-counter');
    if(tabCount)tabCount.textContent=format(names.length);
    void root.KomiProfileExtras?.decorateFriends(profile);
  }
  function mount(){
    var profile=document.getElementById('profile');
    if(!profile){lastProfile=null;return}
    if(profile===lastProfile)return;
    lastProfile=profile;
    var title=profile.querySelector('h1,h2');
    if(title)document.title=title.textContent+' · KomiAnime';
    if(appearances.has(profile.dataset.profileUser))appearance(profile.dataset.profileUser,appearances.get(profile.dataset.profileUser));
    if(metricOverrides.has(profile.dataset.profileUser))metrics(profile.dataset.profileUser,metricOverrides.get(profile.dataset.profileUser));
    syncWallet();
    if(profileStatsOwner(profile))void readViewingStats(profile);
    var nav=profile.querySelector('.profile-premium-tabs');
    if(nav&&root.requestAnimationFrame){
      var current=nav.querySelector('.komi-profile-tab.active');
      var from=nav.querySelector('[data-profile-tab="'+previousTab+'"]')||current;
      if(current){
        nav.style.setProperty('--profile-pill-left',from.offsetLeft+'px');
        nav.style.setProperty('--profile-pill-width',from.offsetWidth+'px');
        nav.classList.add('profile-tabs-ready');
        if(from!==current){
          root.requestAnimationFrame(()=>root.requestAnimationFrame(()=>{
            if(!nav.isConnected)return;
            nav.style.setProperty('--profile-pill-left',current.offsetLeft+'px');
            nav.style.setProperty('--profile-pill-width',current.offsetWidth+'px');
          }));
        }else{
          nav.style.setProperty('--profile-pill-left',current.offsetLeft+'px');
          nav.style.setProperty('--profile-pill-width',current.offsetWidth+'px');
        }
        previousTab=current.dataset.profileTab;
      }
    }
    var targets=profile.querySelectorAll('[data-profile-count]');
    if(root.IntersectionObserver&&!prefersLessMotion()){
      var obs=new IntersectionObserver(entries=>{
        for(var entry of entries)if(entry.isIntersecting){
          var el=entry.target;obs.unobserve(el);
          var count=number(el.dataset.profileCount),start=performance.now();
          function tick(now){if(!el.isConnected)return;var t=Math.min(1,(now-start)/600);el.textContent=format(Math.round(count*(1-(1-t)**3)*10)/10);if(t<1)requestAnimationFrame(tick)}
          requestAnimationFrame(tick);
        }
      },{threshold:.1});
      targets.forEach(el=>obs.observe(el));
    }
  }
  document.addEventListener('DOMContentLoaded',()=>{
    var container=document.getElementById('mainContainer')||document.body;
    if(root.MutationObserver){
      rootObserver=new MutationObserver(()=>{if(root.requestAnimationFrame)requestAnimationFrame(mount);else mount()});
      rootObserver.observe(container,{childList:true,subtree:false});
    }
    mount();
  });
  document.addEventListener('click',event=>{
    var button=event.target&&event.target.closest&&event.target.closest('#profile button,#profile a');
    if(!button)return;
    if(button.matches('[data-profile-guest-login]')){openAuthModal('login');return;}
    if(button.matches('[data-profile-history-retry]')){void retryKomiProfileHistory();return;}
    if(button.matches('[data-profile-stat-retry]')){void readViewingStats(button.closest('#profile'),true);return;}
    if(button.matches('[data-profile-preview-toggle]')){void toggleKomiProfilePreview();return;}
    if(button.matches('[data-profile-search-clear]')){
      var search=document.querySelector('#profile input[data-komi-oninput="updateProfileCollectionSearch(this)"]');
      if(search){search.value='';updateProfileCollectionSearch(search);}
      return;
    }
    const requestedList=button.dataset.profileList;
    const nextSection=button.dataset.profileTab||button.dataset.profileJump||(requestedList?'anime':'');
    if(nextSection){
      const tabs=[...button.closest('#profile').querySelectorAll('[data-profile-tab]')];
      if(!tabs.some(tab=>tab.dataset.profileTab===nextSection))return;
      if(requestedList){
        if(!statusNames.includes(requestedList)&&requestedList!=='Любимые')return;
        profileActiveTab=requestedList;
        profileCollectionSearchQuery='';
      }else if(nextSection===profilePageSection)return;
      profilePageSection=nextSection;
      render();
      const selected=[...document.querySelectorAll('#profile [data-profile-tab]')].find(tab=>tab.dataset.profileTab===nextSection);
      const more=selected?.closest?.('.profile-more');
      const focusTarget=more?.querySelector('summary')||selected;
      focusTarget?.focus({preventScroll:true});
      if(!more&&focusTarget?.scrollIntoView)focusTarget.scrollIntoView({block:'nearest',inline:'nearest',behavior:'instant'});
      return;
    }
    if(button.matches('[data-profile-edit], [data-profile-settings]')){
      var box=document.querySelector('#profile .profile-settings-box');
      if(box){var visible=box.classList.toggle('is-open');button.closest('#profile').querySelectorAll('[data-profile-edit], [data-profile-settings]').forEach(control=>control.setAttribute('aria-expanded',String(visible)));if(visible)box.querySelector('#newDisplayName')?.focus()}
    }
    if(button.matches('[data-profile-share]')){
      Promise.resolve(komiCopyProfileLink()).then(ok=>{
        if(!ok||!button.isConnected)return;
        button.classList.add('is-copied');
        button.setAttribute('aria-label','Ссылка скопирована');
        window.setTimeout(()=>{if(button.isConnected){button.classList.remove('is-copied');button.setAttribute('aria-label','Поделиться ссылкой');}},1700);
      });
    }
    if(button.matches('[data-profile-party]')){
      window.komiWatchTogetherProfileTarget=button.dataset.profileParty;
      if(typeof openWatchPartyHub==='function')openWatchPartyHub();
    }
    if(button.matches('[data-profile-rooms]'))openFriendsDrawer();
    if(button.matches('[data-profile-add-favorite]'))navigate('catalog');
    if(button.matches('[data-profile-resume]')&&!event.ctrlKey&&!event.metaKey&&!event.shiftKey&&!event.altKey){
      event.preventDefault();resumeKomiAnime(button.dataset.profileResume);
    }
    if(button.matches('[data-profile-anime]')&&!event.ctrlKey&&!event.metaKey&&!event.shiftKey&&!event.altKey){
      event.preventDefault();openWatchModal(button.dataset.profileAnime);
    }
    if(button.matches('[data-profile-genre]')){
      catalogFilterGenre=button.dataset.profileGenre;
      navigate('catalog');
    }
  });
  document.addEventListener('click',event=>{
    var more=document.querySelector('#profile .profile-more[open]');
    if(more&&!more.contains(event.target))more.open=false;
  });
  document.addEventListener('keydown',event=>{
    if(event.key==='Escape'){
      var more=event.target?.closest?.('.profile-more[open]');
      if(more){event.preventDefault();more.open=false;more.querySelector('summary')?.focus();return;}
    }
    var button=event.target?.closest?.('[data-profile-tab]');if(!button)return;
    var tabs=Array.from(button.parentElement.querySelectorAll('[data-profile-tab]')),idx=tabs.indexOf(button);
    var next=(event.key==='ArrowRight'||event.key==='ArrowDown')?tabs[(idx+1)%tabs.length]:(event.key==='ArrowLeft'||event.key==='ArrowUp')?tabs[(idx+tabs.length-1)%tabs.length]:event.key==='Home'?tabs[0]:event.key==='End'?tabs[tabs.length-1]:null;
    if(next){event.preventDefault();next.focus();next.scrollIntoView?.({block:'nearest',inline:'nearest'})}
  });
  root.KomiProfileUI={guest,navigation,summary,content,favoriteShowcase,appearance,metrics,syncWallet,refreshFriends,genreCounts,paintOverviewGenres,viewingTime};
  root.KomiProfileUI.fullFriendRows=fullFriendRows;
})(window);
