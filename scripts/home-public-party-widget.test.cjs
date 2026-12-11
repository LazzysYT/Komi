'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = readFileSync(path.join(__dirname,'../watch-party.js'),'utf8');
const stamp = Date.parse('2026-12-06T12:00:00Z');
const openId = 'f675c9a1-91d0-47dc-b0bf-08819b1a874f';
const privateId = '1675c9a1-91d0-47dc-b0bf-08819b1a874f';
const room = overrides => ({
    id:openId, anime_id:'7', touched_at:new Date(stamp - 1000).toISOString(),
    ...overrides
});

test('the home projection rejects any lobby payload, expanded records, and invalid or stale public rows',() => {
    const context = vm.createContext({
        input:[
            room({id:privateId,private:true}),
            room({private:false}),
            room({host:'profile-uid'}),
            room({messages:['not visible']}),
            room({participants_count:900}),
            room({id:'<svg>'}),
            room({anime_id:'7a'}),
            room({touched_at:new Date(stamp - 120000).toISOString()}),
            room({touched_at:'invalid'}),
            room({touched_at:new Date(stamp + 30000).toISOString()}),
            room()
        ],
        stamp
    });
    vm.runInContext(source,context);
    const projection = vm.runInContext('selectHomePublicPartyRooms(input,stamp)',context);
    assert.deepEqual(JSON.parse(JSON.stringify(projection)),[{id:openId,animeId:'7',touched:stamp-1000}]);
    assert.equal(vm.runInContext('selectHomePublicPartyRooms(null,stamp).length',context),0);
});

function createWidgetFixture() {
    class FakeElement extends EventTarget {
        constructor() {super(); this.hidden = true; this.isConnected = true; this.children = []; this.dataset = {};}
        append(...nodes) {this.children.push(...nodes);}
        replaceChildren(...nodes) {this.children.forEach(node=>node.isConnected=false);this.children=nodes;}
        setAttribute() {}
    }
    const main = new FakeElement();
    const home = new FakeElement();
    let mounted = new FakeElement();
    let hasHome = true;
    const desktop = new EventTarget();
    desktop.matches = true;
    const slide = new FakeElement();
    slide.dataset.komiHeroTitleId = '7';
    slide.getAttribute = name => name === 'aria-label' ? 'Название из каталога' : null;
    main.querySelector = () => hasHome ? home : null;
    home.querySelector = selector => selector.includes('hero-slide') ? slide : mounted;
    home.dataset.komiHomeOwner = '';
    const document = new EventTarget();
    document.readyState = 'interactive';
    document.createElement = () => new FakeElement();
    document.getElementById = id => id === 'mainContainer' ? main : null;
    const window = new EventTarget();
    window.matchMedia = () => desktop;
    const timers = new Map();
    let timerCount = 0, clock = stamp;
    const requests = [];
    const joins = [];
    const observers = [];
    const context = vm.createContext({
        document, window, URLSearchParams, location:{pathname:'/', search:''},
        setTimeout:(fn,delay)=>{timers.set(++timerCount,{fn,delay});return timerCount;},
        clearTimeout:id=>timers.delete(id),
        currentUser:null, currentView:'home', animeList:[{id:7,title:'Название из каталога'}, {id:3,title:'Закрытый тайтл'}],
        MutationObserver:class {
            constructor(callback){this.callback=callback;observers.push(this);}
            observe(node){this.node=node;}
            disconnect(){this.node=null;}
        },
        Date:class extends Date { static now(){return clock;} },
        _supabase:{rpc:async (name,args) => {
            assert.equal(name,'get_homepage_public_watch_party');
            assert.equal(args,undefined);
            return await new Promise(resolve=>requests.push(rooms=>resolve({data:rooms})));
        }}
    });
    vm.runInContext(source + '\njoinWatchPartyRoom = (...args) => onJoin(...args);',context);
    context.onJoin = (...args) => joins.push(args);
    return {
        document,window,home,main,context,timers,joins,
        get mounted(){return mounted;},
        get requests(){return requests;},
        runTimer(delay){
            const match = delay === undefined ? timers.entries().next().value :
                [...timers].find(([,entry])=>entry.delay===delay);
            assert.ok(match, 'expected scheduled timer');
            const [id,{fn}] = match;
            timers.delete(id);
            fn();
        },
        advance(ms){clock += ms;},
        select(id) {
            slide.dataset.komiHeroTitleId = id;
            window.dispatchEvent(new Event('komi:hero-slide-change'));
        },
        mobile(isMobile) {
            desktop.matches = !isMobile;
            desktop.dispatchEvent(new Event('change'));
        },
        auth(uid) {
            context.currentUser = uid ? {authUserId:uid} : null;
            home.dataset.komiHomeOwner = uid || '';
            observers.filter(observer=>observer.node===home).forEach(observer=>observer.callback());
        },
        replaceSlot(){
            mounted.isConnected = false;
            mounted = new FakeElement();
            observers.filter(observer=>observer.node===home).forEach(observer=>observer.callback());
        },
        leave() {
            context.currentView = 'catalog';
            hasHome = false;
            mounted.isConnected = false;
            observers.filter(observer=>observer.node===main).forEach(observer=>observer.callback());
        }
    };
}
const drain = () => new Promise(resolve=>setImmediate(resolve));

test('no first-paint or guest RPC; after auth only a public title and join action are shown',async () => {
    const fixture = createWidgetFixture();
    fixture.auth('account');
    assert.equal(fixture.timers.size,0);
    fixture.auth(null);
    fixture.window.dispatchEvent(new Event('load'));
    assert.equal(fixture.timers.size,0);
    fixture.auth('account');
    assert.equal(fixture.requests.length,0);
    assert.equal([...fixture.timers.values()][0].delay,2500);
    fixture.runTimer();
    fixture.requests[0]([room({id:privateId,anime_id:'3',private:true}),room()]);
    await drain();
    assert.equal(fixture.mounted.hidden,false);
    const [copy,button] = fixture.mounted.children;
    assert.deepEqual(copy.children.map(node=>node.textContent),['Открытая комната Watch Party','Название из каталога']);
    assert.equal(button.textContent,'Войти в комнату');
    button.dispatchEvent(new Event('click'));
    assert.equal(fixture.joins[0][0],openId);
});

test('room follows only the active Hero title and resizing mobile removes it without another request',async () => {
    const fixture = createWidgetFixture();
    fixture.window.dispatchEvent(new Event('load'));
    fixture.mobile(true);
    fixture.auth('account');
    assert.equal(fixture.requests.length,0);
    assert.equal(fixture.timers.size,0);
    fixture.mobile(false);
    fixture.runTimer(2500);
    fixture.requests[0]([room({anime_id:'3'})]);
    await drain();
    assert.equal(fixture.mounted.hidden,true,'do not advertise a different title');
    fixture.select('3');
    assert.equal(fixture.mounted.hidden,false);
    assert.equal(fixture.requests.length,1,'changing slides uses the same authorized response');
    fixture.mobile(true);
    assert.equal(fixture.mounted.hidden,true);
    assert.equal(fixture.timers.size,0);
});

test('a late list response cannot survive an account change, navigation, or publish an invite',async () => {
    const fixture = createWidgetFixture();
    fixture.window.dispatchEvent(new Event('load'));
    fixture.auth('first-account');
    fixture.runTimer();
    fixture.auth('second-account');
    fixture.requests[0]([room()]);
    await drain();
    assert.equal(fixture.mounted.hidden,true);
    fixture.runTimer();
    fixture.requests[1]([room({id:privateId,private:true})]);
    await drain();
    assert.equal(fixture.mounted.hidden,true);
    fixture.runTimer();
    fixture.leave();
    fixture.requests[2]([room()]);
    await drain();
    assert.equal(fixture.mounted.hidden,true);
    assert.equal(fixture.mounted.children.length,0);
    assert.equal(fixture.timers.size,0);
});

test('a same-account home section replacement reuses only the live public projection',async () => {
    const fixture = createWidgetFixture();
    fixture.window.dispatchEvent(new Event('load'));
    fixture.auth('account');
    fixture.runTimer();
    fixture.requests[0]([room()]);
    await drain();
    assert.equal(fixture.mounted.hidden,false);
    fixture.replaceSlot();
    assert.equal(fixture.mounted.hidden,false);
    assert.equal(fixture.requests.length,1);
    fixture.auth(null);
    assert.equal(fixture.mounted.hidden,true);
    assert.equal(fixture.mounted.children.length,0);
});

test('an expired room disappears even when its next authoritative refresh has not returned',async () => {
    const fixture = createWidgetFixture();
    fixture.window.dispatchEvent(new Event('load'));
    fixture.auth('account');
    fixture.runTimer(2500);
    fixture.requests[0]([room()]);
    await drain();
    assert.equal(fixture.mounted.hidden,false);
    fixture.advance(30000);
    fixture.runTimer(30000);
    assert.equal(fixture.requests.length,2);
    fixture.advance(89001);
    fixture.runTimer(119000);
    assert.equal(fixture.mounted.hidden,true);
});
