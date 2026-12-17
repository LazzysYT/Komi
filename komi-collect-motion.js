(function (root) {
    'use strict';
    const reduce = root.matchMedia('(prefers-reduced-motion: reduce)');
    const pointer = root.matchMedia('(hover: hover) and (pointer: fine)');
    const balances = new Map();
    const walletMotion = new WeakMap();
    let number;
    let surface, bounds, frame, x, y;

    function clear() {
        if (frame) cancelAnimationFrame(frame);
        frame = 0;
        if (!surface) return;
        surface.classList.remove('is-komi-tilt-active');
        for (const prop of ['--komi-tilt-x','--komi-tilt-y','--komi-glare-x','--komi-glare-y'])
            surface.style.removeProperty(prop);
        surface = null;
    }

    function paintPointer() {
        frame = 0;
        if (!surface?.isConnected) return clear();
        const clamp = value=>Math.max(-.5,Math.min(.5,value-.5));
        const dx = clamp((x-bounds.left)/bounds.width);
        const dy = clamp((y-bounds.top)/bounds.height);
        surface.style.setProperty('--komi-tilt-x',(-dy*16)+'deg');
        surface.style.setProperty('--komi-tilt-y',(dx*18)+'deg');
        surface.style.setProperty('--komi-glare-x',(dx*50)+'%');
        surface.style.setProperty('--komi-glare-y',(dy*50)+'%');
    }

    document.addEventListener('pointermove',event=>{
        if(event.pointerType!=='mouse'||reduce.matches||!pointer.matches||root.KomiMobileMotion?.limited()){clear();return;}
        const target=event.target.closest?.('[data-profile-hero]');
        if(!target){clear();return;}
        if(surface!==target){
            clear();
            bounds=target.getBoundingClientRect();
            if(!bounds.width||!bounds.height)return;
            surface=target;
            target.classList.add('is-komi-tilt-active');
        }
        x=event.clientX;y=event.clientY;
        if(!frame)frame=requestAnimationFrame(paintPointer);
    },{passive:true});
    document.addEventListener('pointerout',event=>{
        if(surface?.contains(event.target)&&!surface.contains(event.relatedTarget))clear();
    },{passive:true});
    root.addEventListener('scroll',clear,{capture:true,passive:true});
    root.addEventListener('resize',clear,{passive:true});
    reduce.addEventListener('change',clear);
    root.addEventListener('komi:motion-preference',clear);

    // Only the final number enters the accessibility tree; animation never
    // inserts old digits or rewrites the node once the animation finishes.
    function paintBalance(node,value,owner,slot) {
        if(!node)return;
        const numeric=Number(value);
        const valid=!!owner&&value!=null&&Number.isSafeInteger(numeric)&&numeric>=0;
        const next=valid?(number ??= new Intl.NumberFormat('ru-RU')).format(numeric):'—';
        const previous=balances.get(slot);
        const priorAnimation=walletMotion.get(node);
        const canAnimate=!reduce.matches&&!root.KomiMobileMotion?.limited();
        if(!valid){
            priorAnimation?.cancel();
            walletMotion.delete(node);
            balances.delete(slot);
            if(node.textContent!==next)node.textContent=next;
            return;
        }
        const sameOwner=previous?.owner===owner;
        const changed=sameOwner&&previous.value!==numeric;
        const now=performance.now(),duration=280;
        const transition=canAnimate&&(changed?{from:previous.value,start:now}:sameOwner?previous.transition:null);
        balances.set(slot,{owner,value:numeric,transition});
        if(node.textContent!==next)node.textContent=next;
        if(!canAnimate||!transition||now-transition.start>=duration||!node.animate||node.hidden||node.closest('[hidden]')){
            priorAnimation?.cancel();
            walletMotion.delete(node);
            return;
        }
        if(!changed&&priorAnimation)return;
        priorAnimation?.cancel();
        const animation=node.animate([
            {opacity:.64,transform:'translateY('+(numeric>transition.from?3:-3)+'px)'},
            {opacity:1,transform:'translateY(0)'}
        ],{duration,easing:'cubic-bezier(.22,1,.36,1)'});
        animation.currentTime=now-transition.start;
        walletMotion.set(node,animation);
        animation.onfinish=()=>{if(walletMotion.get(node)===animation)walletMotion.delete(node);};
    }

    root.KomiCollectMotion={paintBalance};
})(window);
