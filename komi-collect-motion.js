(function (root) {
    'use strict';
    const reduce = root.matchMedia('(prefers-reduced-motion: reduce)');
    const pointer = root.matchMedia('(hover: hover) and (pointer: fine)');
    const cards = '.kc-card:not(.kc-flipped), .kcs-tile, .sv3-item, .store-item[data-rarity], [data-profile-tilt]';
    const balances = new Map();
    const number = new Intl.NumberFormat('ru-RU');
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

    function buildGlare(card) {
        if (card.classList.contains('komi-tilt-card')) return;
        const foil = document.createElement('span');
        foil.className = 'komi-tilt-foil';
        foil.setAttribute('aria-hidden','true');
        foil.append(document.createElement('i'),document.createElement('b'));
        card.append(foil);
        card.classList.add('komi-tilt-card');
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
        if(event.pointerType!=='mouse'||reduce.matches||!pointer.matches||root.KomiMobileMotion?.limited())return;
        const card=event.target.closest?.(cards);
        const target=card||event.target.closest?.('[data-profile-hero]');
        if(!target){clear();return;}
        if(surface!==target){
            clear();
            bounds=target.getBoundingClientRect();
            if(!bounds.width||!bounds.height)return;
            surface=target;
            if(card)buildGlare(card);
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

    function paintBalance(node,value,owner,slot) {
        if(!node)return;
        const valid=!!owner&&value!=null&&Number.isSafeInteger(Number(value))&&Number(value)>=0;
        const numeric=Number(value);
        const next=valid?number.format(numeric):'—';
        const previous=balances.get(slot);
        if(!valid){
            if(!owner||previous?.owner!==owner)balances.delete(slot);
            node.textContent=next;
            return;
        }
        const sameOwner=previous?.owner===owner;
        const changed=sameOwner&&previous.value!==numeric;
        if(sameOwner&&!changed&&node.querySelector('.komi-coin-roll'))return;
        const now=performance.now();
        const transition=changed&&!reduce.matches ? {from:previous.value,start:now} : sameOwner&&!changed ? previous.transition : null;
        balances.set(slot,{owner,value:numeric,transition});
        const elapsed=transition ? now-transition.start : 460;
        if(elapsed>=460||reduce.matches){
            node.textContent=next;
            return;
        }
        const old=number.format(transition.from).padStart(next.length);
        const roll=document.createElement('span');
        roll.className='komi-coin-roll';
        roll.dataset.flow=numeric>transition.from?'up':'down';
        roll.style.setProperty('--komi-coin-elapsed',(-elapsed)+'ms');
        const label=document.createElement('span');
        label.className='komi-motion-label';
        label.textContent=next;
        const visible=document.createElement('span');
        visible.setAttribute('aria-hidden','true');
        visible.className='komi-coin-roll-visual';
        Array.from(next).forEach((digit,index)=>{
            const oldDigit=old[old.length-next.length+index];
            if(oldDigit===digit||!/\d/.test(digit)){visible.append(digit);return;}
            const digitCell=document.createElement('span');
            digitCell.className='komi-coin-roll-window';
            const before=document.createElement('span');
            before.className='komi-coin-roll-before';
            before.textContent=/\d/.test(oldDigit)?oldDigit:'';
            const after=document.createElement('span');
            after.className='komi-coin-roll-after';
            after.textContent=digit;
            digitCell.append(before,after);
            visible.append(digitCell);
        });
        roll.append(label,visible);
        node.replaceChildren(roll);
        setTimeout(()=>{if(roll.parentElement===node)node.textContent=next;},460-elapsed);
    }

    root.KomiCollectMotion={paintBalance};
})(window);
