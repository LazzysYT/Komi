const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const path=require('node:path');
const {makeRunner}=require('../komi-auth-captcha.js');
const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8') + '\n' + fs.readFileSync(path.join(__dirname,'../app-main.js'),'utf8');
function slice(a,b){const i=html.indexOf(a),j=html.indexOf(b,i);assert.ok(i>=0&&j>i,a);return html.slice(i,j)}
const helpers=slice('function komiReservedAccountName(', '        function applySavedKomiProfile(');
const register=slice('async function handleRegisterSubmit(', '        const komiFavoritePending = new Set();');
const google=slice("const komiGoogleAudioKey =", '        function komiReservedAccountName(');

function scenario(handle='Admin',{sitekey='',verify=async()=> 'synthetic-token'}={}){
 const messages=[],signups=[],oauth=[],desired=new Map(),fields={
  registerFormContainer:{},regAudioLanguage:{value:''},regUsername:{value:handle},regEmail:{value:'qa-user@example.test'},regPassword:{value:'good-password-123'}
 };
 let closed=0,restored=0;
 const context=vm.createContext({
  document:{getElementById:id=>fields[id]},
  _supabase:{auth:{
   async signUp(payload){signups.push(payload);return {data:{session:null},error:null}},
   async signInWithOAuth(payload){oauth.push(payload);return {error:null}}
  }},
  KomiPlayerCore:require('../player-core'),
  window:{KomiPlayerCore:require('../player-core'),sessionStorage:{
   getItem:key=>desired.get(key),setItem:(key,value)=>desired.set(key,value),removeItem:key=>desired.delete(key)
  },location:{origin:'https://komianime.online',pathname:'/'},KomiAuthCaptcha:makeRunner({keyFor:()=>sitekey,verify,isVisible:form=>form===fields.registerFormContainer,setBusy(){}})},
  alert:message=>messages.push(message),console:{error(){}},
  closeAuthModal(){closed++},async queueKomiSessionRestore(){restored++},
  currentUser:null,Error
 });
 vm.runInContext(helpers+register+google,context);
 const event={preventDefault(){}};
 return {context,messages,signups,oauth,desired,fields,runSignup:()=>{context.__event=event;return vm.runInContext('handleRegisterSubmit(__event)',context)},
  runOAuth:()=>vm.runInContext('showGoogleAuthInfo()',context),state:()=>({closed,restored})};
}
test('reserved email handle is rejected before signup network request',async()=>{
 for(const nickname of ['Admin','MOD','system','owner','google_other','KomiAnime']){
  const x=scenario(nickname);
  await x.runSignup();
  assert.equal(x.signups.length,0,nickname);
  assert.match(x.messages.at(-1),/зарезервирован/);
 }
});
test('normal signup only sends explicit email, password and requested nickname',async()=>{
 const x=scenario('NormalNickname');
 await x.runSignup();
 assert.equal(x.signups.length,1);
 assert.equal(x.signups[0].email,'qa-user@example.test');
 assert.equal(x.signups[0].options.data.username,'NormalNickname');
 assert.equal(Object.hasOwn(x.signups[0].options,'captchaToken'),false);
 assert.equal(x.signups[0].options.emailRedirectTo,'https://komianime.online/');
 assert.equal(x.state().closed,1);
 assert.equal(x.state().restored,0);
});
test('Google button invokes provider OAuth with first-party redirect and no password data',async()=>{
 const x=scenario();
 await x.runOAuth();
 assert.equal(x.oauth.length,1);
 assert.deepEqual(Object.keys(x.oauth[0]),['provider','options']);
 assert.equal(x.oauth[0].provider,'google');
 assert.equal(x.oauth[0].options.redirectTo,'https://komianime.online/');
 assert.equal(JSON.stringify(x.oauth[0]).includes('password'),false);
});

test('new sign-ups reject short passwords without making an API call',async()=>{
 const x=scenario('NormalNickname');
 x.fields.regPassword.value='Short123!';
 await x.runSignup();
 assert.equal(x.signups.length,0);
 assert.match(x.messages.at(-1),/12 символов/);
 const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
 assert.match(html,/id="regPassword"[^>]*minlength="12"/);
 assert.match(html,/id="komiPasswordHint"/);
});


test('Google login from the legacy Vercel hostname returns to the canonical Komi domain',async()=>{
 const x=scenario();
 x.context.window.location.origin='https://komi-six.vercel.app';
 await x.runOAuth();
 assert.equal(x.oauth[0].options.redirectTo,'https://komianime.online/');
});
test('email confirmation from the legacy Vercel hostname returns to the canonical Komi domain',async()=>{
 const x=scenario('NormalNickname');
 x.context.window.location.origin='https://komi-six.vercel.app';
 await x.runSignup();
 assert.equal(x.signups[0].options.emailRedirectTo,'https://komianime.online/');
});
test('legacy Vercel homepage redirects to Komi, without redirecting anime SEO pages',()=>{
 const config=JSON.parse(fs.readFileSync(path.join(__dirname,'../vercel.json'),'utf8'));
 const rule=config.redirects.find(r=>r.source==='/'&&r.has?.some(h=>h.type==='host'&&h.value.includes('komi-six')));
 assert.ok(rule,'old Vercel homepage must have a host-specific canonical redirect');
 assert.equal(rule.destination,'https://komianime.online/');
 assert.equal(rule.permanent,true);
 assert.ok(!config.redirects.some(r=>r.source==='/:path*'&&r.has?.some(h=>String(h.value).includes('komi-six'))),
   'anime detail routes must remain accessible on legacy mirror for SEO testing');
});

test('configured CAPTCHA token is sent to Supabase in the real registration handler',async()=>{
 const x=scenario('NormalNickname',{sitekey:'fixture-key'});
 await x.runSignup();
 assert.equal(x.signups.length,1);
 assert.equal(x.signups[0].options.captchaToken,'synthetic-token');
 assert.equal(x.signups[0].options.data.username,'NormalNickname');
});
test('failed CAPTCHA stops the real signup handler before network request',async()=>{
 const x=scenario('NormalNickname',{sitekey:'fixture-key',verify:async()=>{throw Error('Challenge failed');}});
 await x.runSignup();
 assert.equal(x.signups.length,0);
 assert.equal(x.state().closed,0);
 assert.equal(x.messages.at(-1),'Challenge failed');
});

test('signup sends a validated preference independently of email confirmation; omission remains valid', async()=>{
 for (const [input,expected] of [['UKR','UKR'],['RUS','RUS'],['unknown',undefined],['',undefined]]) {
  const x=scenario('KomiReader');
  x.fields.regAudioLanguage.value=input;
  await x.runSignup();
  assert.equal(x.signups[0].options.data.preferred_audio_language,expected);
  assert.equal(x.state().closed,1);
 }
});

test('Google preference is one-use and never updates an old, different, or already configured account',async()=>{
 for (const mode of ['new','old','mismatch','configured']) {
  const x=scenario('KomiReader');
  x.fields.regAudioLanguage.value='UKR';
  x.fields.tabRegisterBtn={classList:{contains:()=>true}};
  await x.runOAuth();
  const stored=JSON.parse([...x.desired.values()][0]);
  const user={id:'verified',app_metadata:{provider:'google'},
    created_at:new Date(stored.started+(mode==='old'?-24*60*60*1000:0)).toISOString(),
    user_metadata:mode==='configured'?{preferred_audio_language:'RUS'}:{}};
  const saves=[];
  x.context.__account=user;
  x.context._supabase.auth.getUser=async()=>({data:{user:mode==='mismatch'?{...user,id:'other'}:user},error:null});
  x.context._supabase.auth.updateUser=async payload=>{
   saves.push(payload.data.preferred_audio_language);
   return {data:{user:{...user,user_metadata:payload.data}},error:null};
  };
  const result=await vm.runInContext('komiReadSessionAudio(__account)',x.context);
  assert.equal(result,mode==='new'?'UKR':mode==='configured'?'RUS':'');
  assert.deepEqual(saves,mode==='new'?['UKR']:[]);
  assert.equal(x.desired.size,0);
 }
});
