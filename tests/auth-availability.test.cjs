'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const app=fs.readFileSync(require('node:path').join(__dirname,'../app-main.js'),'utf8');
const source=app.slice(app.indexOf('        function komiShowAuthUnavailable()'),app.indexOf('        // Google identities'));
const email=app.slice(app.indexOf('        async function handleLoginSubmit('),app.indexOf('        const komiFavoritePending'));
function setup(status, loginError) {
    const calls=[];
    const nodes={authModal:{classList:{contains:()=>true}},loginUsername:{value:'test@example.invalid'},loginPassword:{value:'synthetic'}};
    function make(){ return {setAttribute(k,v){this[k]=v},replaceChildren(...v){this.children=v}}; }
    const ctx=vm.createContext({AbortSignal, SUPABASE_URL:'https://test.invalid', SUPABASE_ANON_KEY:'public-fixture',
      _supabase:{auth:{signInWithOAuth:async data=>{calls.push(data);return{}},signInWithPassword:async()=>({error:loginError})}},
      document:{getElementById:k=>nodes[k],createElement:make,querySelector:()=>({before:node=>nodes[node.id]=node})},
      window:{location:{origin:'https://komianime.online'},KomiAuthCaptcha:{run:async(form,send)=>({value:await send('')})}},
      komiClearGoogleAudio(){}, komiClearPartyLobbyOAuth(){}, komiPendingPartyLobby:null,
      async fetch(url,opt){assert.equal(url,'https://test.invalid/auth/v1/settings'); assert.equal(opt.credentials,'omit');
        if(status===null) throw new Error('offline probe'); return {status};}, alert(){throw Error('unexpected alert');}
    });
    vm.runInContext(source+email,ctx);
    return {ctx,calls,nodes};
}
test('quota failure stays in the modal and offers the reserve catalog',async()=>{
    const {ctx,calls,nodes}=setup(402);
    await ctx.showGoogleAuthInfo();
    assert.equal(calls.length,0);
    const note=nodes.komiAuthUnavailable;
    assert.equal(note.role,'alert');
    assert.equal(note.children[1].href,'/catalog-reserve/');
});
for(const status of [200,401,null]) test('normal OAuth is preserved with probe result '+status,async()=>{
    const {ctx,calls,nodes}=setup(status);
    await ctx.showGoogleAuthInfo();
    assert.equal(calls.length,1);
    assert.equal(calls[0].provider,'google');
    assert.equal(calls[0].options.redirectTo,'https://komianime.online/');
    assert.equal(nodes.komiAuthUnavailable,undefined);
});
test('the email login shows the same quota message',async()=>{
    const {ctx,nodes}=setup(402,{status:402});
    await ctx.handleLoginSubmit({preventDefault(){}});
    assert.match(nodes.komiAuthUnavailable.children[0],/временно недоступны/);
});
