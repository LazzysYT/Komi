/* Premium badge appearance: public read, owner-only write, entitlement checked by RLS. */
(function(window){
'use strict';
const themes=[
['Платина','#ffffff','#2b2b2b'],['Уголь','#ffffff','#161616'],['Пепел','#afafaf','#1a1a1a'],
['Ночь','#ffffff','#1d1d1d'],['Грифель','#aeaeae','#222222'],['Сталь','#cfcfcf','#292929'],
['Титан','#c0c0c0','#2a2a2a'],['Камень','#bfbfbf','#282828'],['Серебро','#d5d5d5','#2e2e2e'],
['Сланец','#ffffff','#252525'],['Жемчуг','#ffffff','#2d2d2d'],['Белый','#f7f7f7','#222222'],
['Графит','#b9b9b9','#202127'],['Туман','#ffffff','#212121'],
['Сумерки','#aeaeae','#222222'],['Лунный свет','#dadada','#2b2b2b'],
['Металлик','#ffffff','#3b3b3b'],['Лёд','#dadada','#363636'],
['Дым','#b8b8b8','#27252e'],['Космос','#b6b6b6','#191919']
];
let client=null,owner='',styles=new Map(),busy=false;
const gradient={
13:'linear-gradient(120deg,#252525,#2f2f2f)',14:'linear-gradient(120deg,#282828,#383838)',
15:'linear-gradient(120deg,#3e3e3e,#313131)',16:'linear-gradient(90deg,#484848,#767676,#686868,#434343)',
17:'linear-gradient(120deg,#4c4c4c,#2d2d2d)',18:'linear-gradient(120deg,#303038,#15151b)',
19:'linear-gradient(120deg,#191919,#202020,#303030)'
};
function css(){
 if(document.getElementById('komi-premium-themes-css'))return;
 const style=document.createElement('style');style.id='komi-premium-themes-css';
 style.textContent='.komi-premium-badge[data-premium-theme]{color:var(--premium-fg)!important;border:1px solid var(--premium-fg)!important;background:var(--premium-bg)!important;box-shadow:0 0 12px color-mix(in srgb,var(--premium-fg),transparent 72%)!important}.komi-theme-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:10px;margin-top:16px}.komi-theme-choice{padding:13px 8px;border-radius:14px;border:1px solid #444;background:#121212;color:#eee;cursor:pointer;text-align:center}.komi-theme-choice[aria-pressed=true]{outline:2px solid #fff;outline-offset:2px}.komi-theme-choice span{display:block;margin:0 auto 8px;border-radius:30px;padding:6px 8px;font-weight:800;font-size:11px;border:1px solid var(--premium-fg);color:var(--premium-fg);background:var(--premium-bg)}.komi-theme-choice small{font-size:11px}.komi-theme-settings{margin:24px 0;padding:20px;border:1px solid #353535;border-radius:20px;background:#111}.komi-theme-settings h2{margin:0 0 8px;font-size:20px}.komi-theme-settings p{color:#bdbdbd;font-size:13px}';
 document.head.append(style);
}
function decorate(badge,id){
 const n=styles.get(String(id||''))??0;
 const theme=themes[n]||themes[0];
 badge.dataset.premiumTheme=String(n);
 badge.style.setProperty('--premium-fg',theme[1]);
 badge.style.setProperty('--premium-bg',gradient[n]||theme[2]);
}
function apply(){
 document.querySelectorAll('.komi-premium-badge').forEach(badge=>{
  const host=badge.closest('[data-komi-premium-id],[data-komi-premium-username]');
  let id=host?.getAttribute('data-komi-premium-id');
  if(!id&&host?.hasAttribute('data-komi-premium-username')){
   id=window.KomiPremium?.idForUsername?.(host.getAttribute('data-komi-premium-username'));
  }
  if(id)decorate(badge,id);
 });
}
async function refresh(){
 if(!client)return;
 const {data,error}=await client.from('komi_premium_badge_styles').select('user_id,style');
 if(error){console.warn('Premium badge styles unavailable',error.message);return;}
 styles=new Map((data||[]).map(x=>[String(x.user_id),Number(x.style)]));
 apply();
}
function mount(container,id,active){
 if(!container||!active||!id)return;
 const page=container.querySelector('#premium');
 if(!page||page.querySelector('.komi-theme-settings'))return;
 const section=document.createElement('section');
 section.className='komi-theme-settings';
 section.innerHTML='<h2>Оформление значка Premium</h2><p>Выбери один из 20 вариантов. Изменение видно всем пользователям.</p><div class="komi-theme-grid"></div><p role="status" aria-live="polite" data-premium-theme-status></p>';
 const grid=section.querySelector('.komi-theme-grid');
 themes.forEach((theme,n)=>{
  const button=document.createElement('button');button.type='button';
  button.className='komi-theme-choice';button.dataset.style=String(n);
  button.setAttribute('aria-pressed',String((styles.get(id)??0)===n));
  button.style.setProperty('--premium-fg',theme[1]);
  button.style.setProperty('--premium-bg',gradient[n]||theme[2]);
  const badge=document.createElement('span');badge.textContent='✦ PREMIUM';
  const label=document.createElement('small');label.textContent=(n+1)+'. '+theme[0];
  button.append(badge,label);grid.append(button);
 });
 section.addEventListener('click',async event=>{
  const button=event.target.closest('button[data-style]');
  if(!button||busy||!client)return;
  const style=Number(button.dataset.style),status=section.querySelector('[data-premium-theme-status]');
  if(!Number.isInteger(style)||style<0||style>=themes.length)return;
  busy=true;status.textContent='Сохраняем…';
  try{
   const {data:{user},error:authError}=await client.auth.getUser();
   if(authError||user?.id!==id)throw Error('Войди в свой аккаунт.');
   const {error}=await client.from('komi_premium_badge_styles').upsert({user_id:id,style},{onConflict:'user_id'});
   if(error)throw error;
   styles.set(id,style);apply();
   grid.querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',String(Number(b.dataset.style)===style)));
   status.textContent='Оформление сохранено.';
  }catch(e){status.textContent=e?.message||'Не удалось сохранить оформление.';}
  finally{busy=false;}
 });
 page.append(section);
}
function setClient(value){
 client=value||null;styles=new Map();
 if(client)refresh();
}
css();
const observer=new MutationObserver(()=>apply());
function start(){observer.observe(document.body,{childList:true,subtree:true});apply();}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start,{once:true});else start();
window.KomiPremiumThemes={setClient,refresh,mount,apply};
})(window);
