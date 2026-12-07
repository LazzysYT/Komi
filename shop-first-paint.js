/* Keep /shop readable before deferred scripts, auth or catalog requests. */
(function(root){
    'use strict';
    const isShopAnchor=()=>location.pathname==='/'&&location.hash.toLowerCase()==='#shop';
    const isShop=()=>location.pathname==='/shop'||location.hash.toLowerCase()==='#shop';
    const waitLimit=8000;
    let deferredDone=false, timer=0, pendingStyle=null;
    function container(){return document.getElementById('mainContainer');}
    function rendered(main){return !!main?.querySelector(':scope > #shop:not(.komi-static-shop)');}
    function unavailable(main){
        if(!main||!isShop())return;
        const shell=main.querySelector(':scope > .komi-static-shop');
        if(shell){
            for(const el of shell.querySelectorAll('.sv7-static-loading,.komi-shop-entry-grid'))el.hidden=true;
            const status=shell.querySelector('.komi-shop-entry-error');
            if(status)status.hidden=false;
            return;
        }
        // The initial shell may already have been replaced by another route.
        main.innerHTML='<section id="shop" class="komi-static-shop komi-shop-v3 komi-shop-v5 komi-shop-studio" aria-labelledby="komi-static-shop-title"><div class="sv3-heading"><h1 id="komi-static-shop-title">Витрина</h1></div><div class="komi-shop-entry-error"><p role="alert">Не удалось загрузить товары.</p><button type="button" data-komi-shop-retry>Повторить</button></div></section>';
    }
    function shopStyleReady(){
        const link=document.querySelector('link[data-komi-deferred-style="shop"]');
        if(!link)return true; // An embedded shop may already load its own CSS.
        if(link.sheet){
            if(link.media!=='all')link.media='all';
            return true;
        }
        if(pendingStyle?.link===link)return false;
        pendingStyle?.stop();
        // Keep the reserved, styled entry shell. Hydrating against the generic
        // grid before the dedicated CSS loads shifts the visible shop.
        const stop=()=>{
            clearTimeout(deadline);
            link.removeEventListener('load',loaded);
            link.removeEventListener('error',failed);
            if(pendingStyle?.link===link)pendingStyle=null;
        };
        const loaded=()=>{stop();render();};
        const failed=()=>{stop();const main=container();if(!rendered(main))unavailable(main);};
        const deadline=setTimeout(failed,waitLimit);
        pendingStyle={link,stop};
        link.addEventListener('load',loaded,{once:true});
        link.addEventListener('error',failed,{once:true});
        // A route-specific shell can defer even the URL; the app has already
        // requested it when switching from the catalog.
        return false;
    }
    function render(main=container()){
        if(!main||!isShop()||!deferredDone)return;
        clearTimeout(timer);
        if(!shopStyleReady())return;
        try{
            if(typeof root.renderAniCoinShop!=='function'||typeof root.KomiShopV3?.render!=='function'||!Array.isArray(root.KomiShopCatalog?.items)||!root.KomiShopCatalog.items.length){
                unavailable(main);return;
            }
            root.renderAniCoinShop(main);
            if(!rendered(main))unavailable(main);
        }catch(err){
            console.error('Ошибка загрузки магазина:',err);
            unavailable(main);
        }
    }
    function syncAnchor(){
        document.documentElement.dataset.komiShopAnchor=String(isShopAnchor());
    }
    function sync(){
        document.documentElement.dataset.komiShopRoute=isShop()?'true':'false';
        document.documentElement.dataset.komiShopPreview=String(Boolean(location.hostname && location.hostname!=='komianime.online'));
        syncAnchor();
        clearTimeout(timer);
        if(!deferredDone&&isShop())timer=setTimeout(()=>{
            const main=container();
            if(!rendered(main))unavailable(main);
        },waitLimit);
    }
    root.KomiShopEntry={render};
    sync();
    if(isShop()) {
        const applyEntryLayout=()=>{
            const shell=container()?.querySelector(':scope > #shop.komi-static-shop');
            if(!shell)return false;
            shell.classList.add('anicoin-shop','komi-shop-v4','komi-sv16');
            return true;
        };
        if(!applyEntryLayout()) {
            const entryObserver=new MutationObserver(()=>{if(applyEntryLayout())entryObserver.disconnect();});
            entryObserver.observe(document.documentElement,{childList:true,subtree:true});
            document.addEventListener('DOMContentLoaded',()=>entryObserver.disconnect(),{once:true});
        }
    }
    // The app also switches routes with pushState, which does not emit hashchange.
    new MutationObserver(syncAnchor).observe(document.documentElement,{attributes:true,attributeFilter:['data-komi-shop-route']});
    root.addEventListener('hashchange',sync);
    root.addEventListener('popstate',sync);
    document.addEventListener('DOMContentLoaded',()=>{
        deferredDone=true;
        clearTimeout(timer);
        const main=container();
        if(isShop()&&!rendered(main))render(main);
    },{once:true});
    document.addEventListener('click',event=>{
        if(isShop()&&event.target.closest?.('.komi-static-shop [data-komi-shop-retry]'))location.reload();
    });
})(window);
