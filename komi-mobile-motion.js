(function (root) {
  'use strict';
  const small = root.matchMedia('(max-width: 768px)');
  const coarse = root.matchMedia('(pointer: coarse)');
  const reduced = root.matchMedia('(prefers-reduced-motion: reduce)');
  const connection = navigator.connection;
  const mounted = new WeakSet();
  const documentRoot = document.documentElement;
  let scrollIdle, lastMovement;
  const limited = () => reduced.matches || (
    small.matches && coarse.matches && (connection?.saveData ||
      (navigator.deviceMemory > 0 && navigator.deviceMemory <= 4) ||
      (navigator.hardwareConcurrency > 0 && navigator.hardwareConcurrency <= 4))
  );
  function reflectPreference() {
    const value = limited() ? 'limited' : 'full';
    if (documentRoot.dataset.komiMotion !== value) {
      documentRoot.dataset.komiMotion = value;
      root.dispatchEvent(new Event('komi:motion-preference'));
    }
  }
  for (const query of [small,coarse,reduced]) query.addEventListener('change',reflectPreference);
  connection?.addEventListener?.('change',reflectPreference);
  reflectPreference();

  function shieldBackdrop() {
    if (!small.matches || !coarse.matches || limited()) return;
    lastMovement=performance.now();
    if (scrollIdle) return;
    documentRoot.setAttribute('data-komi-moving','');
    function restore() {
      const remaining=170-(performance.now()-lastMovement);
      if(remaining>0) {
        scrollIdle=setTimeout(restore,remaining);
        return;
      }
      scrollIdle=0;
      documentRoot.removeAttribute('data-komi-moving');
    }
    scrollIdle=setTimeout(restore,170);
  }
  root.addEventListener('scroll',shieldBackdrop,{capture:true,passive:true});

  function bindHero(slider,changeSlide) {
    if (mounted.has(slider)) return;
    mounted.add(slider);
    let gesture, neighbor, frame = 0, settle = 0, blockClick = false;

    function move(slide, distance) {
      if (slide) slide.style.transform = 'translate3d('+distance+'px,0,0)';
    }
    function clearNeighbor() {
      neighbor?.style.removeProperty('transform');
      neighbor?.removeAttribute('data-komi-swipe-neighbor');
      neighbor = null;
    }
    function reset() {
      if (frame) cancelAnimationFrame(frame);
      clearTimeout(settle);
      frame = 0;
      settle = 0;
      const front=slider.querySelector('[data-komi-swipe-front]');
      front?.style.removeProperty('transform');
      front?.removeAttribute('data-komi-swipe-front');
      clearNeighbor();
      delete slider.dataset.komiSwipe;
    }

    function draw() {
      frame = 0;
      if (!gesture?.dragged || !slider.isConnected) return;
      const dx = Math.max(-gesture.width*.92,Math.min(gesture.width*.92,gesture.dx));
      const side = dx < 0 ? 1 : -1;
      if (gesture.side!==side) {
        gesture.side=side;
        clearNeighbor();
        if (!limited()) {
          const slides=gesture.slides;
          const next=slides[(slides.indexOf(gesture.front)+side+slides.length)%slides.length];
          const preview=next.querySelector('.komi-hub-hero-art');
          if (preview?.complete && preview.naturalWidth && !preview.hasAttribute('data-komi-hero-deferred-src')) {
            neighbor=next;
            neighbor.dataset.komiSwipeNeighbor=side>0?'next':'previous';
          }
        }
      }
      // Low-power phones move a single layer and retain the drag feedback.
      const distance = limited() ? dx*.4 : dx;
      move(gesture.front,reduced.matches?0:distance);
      move(neighbor,side*gesture.width+distance);
    }

    slider.addEventListener('pointerdown',event=>{
      if (event.isPrimary) blockClick = false;
      if (!small.matches || event.pointerType!=='touch' || !event.isPrimary ||
          event.target.closest('.komi-hub-carousel-controls')) return;
      if(settle)reset();
      const front=event.target.closest('.hero-slide.active');
      const slides=[...slider.querySelectorAll('.hero-slide')];
      if (!front || slides.length<2) return;
      gesture={id:event.pointerId,front,slides,width:slider.clientWidth,x:event.clientX,y:event.clientY,
        dx:0,started:event.timeStamp,dragged:false};
    },{passive:true});

    slider.addEventListener('pointermove',event=>{
      if (!gesture || event.pointerId!==gesture.id) return;
      const dx = event.clientX-gesture.x;
      const dy = event.clientY-gesture.y;
      if (!gesture.dragged) {
        if (Math.abs(dy)>8&&Math.abs(dy)>=Math.abs(dx)) {gesture=null;return;}
        if (Math.abs(dx)<8 || Math.abs(dx)<Math.abs(dy)*1.15) return;
        gesture.dragged=true;
        slider.dataset.komiSwipe='dragging';
        gesture.front.setAttribute('data-komi-swipe-front','');
        shieldBackdrop();
        try { slider.setPointerCapture(event.pointerId); } catch {}
      }
      gesture.dx=dx;
      if (!frame) frame=requestAnimationFrame(draw);
    },{passive:true});

    function finish(event) {
      if (event.type==='lostpointercapture' && event.target!==slider) return;
      const drag=gesture;
      if (!drag || event.pointerId!==drag.id) return;
      gesture=null;
      if (!drag.dragged) return;
      blockClick=true;
      const distance=Math.abs(drag.dx);
      const fast=distance>26&&distance/Math.max(1,event.timeStamp-drag.started)>.42;
      const committed=event.type==='pointerup' && (distance>=Math.min(64,drag.width*.17)||fast);
      if (committed) {
        reset();
        changeSlide(drag.dx<0?1:-1);
      } else if (!reduced.matches) {
        slider.dataset.komiSwipe='settling';
        move(drag.front,0);
        move(neighbor,(neighbor?.dataset.komiSwipeNeighbor==='next'?1:-1)*drag.width);
        settle=setTimeout(reset,240);
      } else reset();
    }
    for(const type of ['pointerup','pointercancel','lostpointercapture'])
      slider.addEventListener(type,finish,{passive:true});
    slider.addEventListener('click',event=>{
      if (!blockClick||event.detail===0) return;
      blockClick=false;
      event.preventDefault();
      event.stopImmediatePropagation();
    },true);
  }
  root.KomiMobileMotion={limited,bindHero};
})(window);
