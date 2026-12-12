(() => {
  const panel = document.getElementById('jelly-panel');
  if (!panel) return;
  const mascot = panel.querySelector('.reef-mascot');
  const crab = mascot.querySelector('img');
  const packs = Array.from(panel.querySelectorAll('.reef-pack'));
  const status = panel.querySelector('.reef-status');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const active = new Set();
  const calm = () => reduced.matches || document.documentElement.dataset.motion === 'reduced';
  let selected;

  const catalog = panel.querySelector('#reef-packs');
  panel.querySelector('.reef-jump').addEventListener('click', event => {
    if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    if (location.hash !== '#reef-packs') history.pushState(history.state, '', '#reef-packs');
    catalog.focus({preventScroll:true});
    catalog.scrollIntoView({block:'start', behavior:calm() ? 'instant' : 'smooth'});
  });

  function stopEffects() {
    for (const effect of active) effect.cancel();
  }
  function play(el, frames, options, transient = false) {
    const effect = el.animate(frames, options);
    active.add(effect);
    const finish = () => {
      active.delete(effect);
      if (transient) el.remove();
    };
    effect.oncancel = effect.onfinish = finish;
  }
  function particle(parent, className) {
    const dot = document.createElement('i');
    dot.className = className;
    dot.setAttribute('aria-hidden', 'true');
    parent.append(dot);
    return dot;
  }
  function ripple(parent) {
    play(particle(parent, 'reef-ring'), [
      {transform:'translate(-50%,0) scale(.25)', opacity:0},
      {opacity:.85, offset:.19},
      {transform:'translate(-50%,0) scale(3.2)', opacity:0}
    ], {duration:810, easing:'ease-out'}, true);
  }
  // The pearls emerge from the claw, trace a heart and then drift apart.
  function greet() {
    if (calm()) return;
    stopEffects();
    play(crab, [
      {transform:'scale(1)'}, {transform:'scale(1.13,.83) rotate(-6deg)', offset:.15},
      {transform:'translateY(-21%) rotate(9deg) scale(.94,1.08)',offset:.42},
      {transform:'scale(1.05,.94) rotate(-3deg)',offset:.77}, {transform:'scale(1)'}
    ], {duration:760,easing:'ease-in-out'});
    const unit = Math.min(3.1, mascot.clientWidth / 64);
    for (let i=0;i<24;i++) {
      const t = i*Math.PI/12;
      const x = 16*Math.sin(t)**3*unit;
      const y = -(13*Math.cos(t)-5*Math.cos(2*t)-2*Math.cos(3*t)-Math.cos(4*t))*unit;
      const lift = mascot.clientHeight*.65;
      const translate = (dx,dy,scale) => 'translate('+dx+'px,'+dy+'px) scale('+scale+')';
      play(particle(mascot,'reef-burst'), [
        {transform:translate(-mascot.clientWidth*.25,0,.2),opacity:0},
        {opacity:.96,offset:.12},
        {transform:translate(x,y-lift,.8),offset:.5},
        {transform:translate(x,y-lift-3,.8),offset:.74},
        {transform:translate(x*1.22,y-lift-22,.22),opacity:0}
      ], {duration:1250,delay:i*8,easing:'ease-out',fill:'backwards'},true);
    }
    ripple(mascot);
  }

  function describe() {
    if (!selected) return;
    const ru = document.documentElement.lang.startsWith('ru');
    const name = selected.querySelector('.reef-caption [lang="'+(ru?'ru':'en')+'"]').textContent;
    const amount = selected.querySelector('strong').textContent;
    const price = selected.querySelector('.reef-price').textContent;
    status.textContent = ru ? 'В раковине «'+name+'» — '+amount+' жемчужин за '+price+'.' :
      name+' holds '+amount+' pearls for '+price+'.';
  }

  mascot.addEventListener('click', greet);
  for (const pack of packs) {
    pack.addEventListener('click', () => {
      selected = pack;
      for (const other of packs) other.setAttribute('aria-pressed',String(other===selected));
      describe();
      if (calm()) return;
      stopEffects();
      const art = pack.querySelector('.reef-still');
      const count = 6+Number(pack.dataset.shell)*3;
      play(art.querySelector('img'), [
        {transform:'scale(1)'},{transform:'scale(1.07,.95) rotate(-2deg)',offset:.18},
        {transform:'scale(1.13) rotate(2deg)',offset:.56},{transform:'scale(1)'}
      ], {duration:680,easing:'ease-in-out'});
      ripple(art);
      for (let i=0;i<count;i++) {
        const angle=i*2*Math.PI/count;
        const x=Math.cos(angle)*art.clientWidth*.31;
        const y=Math.sin(angle)*art.clientHeight*.18;
        play(particle(art,'reef-burst'),[
          {opacity:0,transform:'scale(.3)'},
          {opacity:1,offset:.15},
          {transform:'translate('+x+'px,'+(y-art.clientHeight*.29)+'px) scale(1.1)',offset:.52},
          {transform:'translate('+x*1.23+'px,'+(y+art.clientHeight*.21)+'px) scale(.55)',opacity:0}
        ],{duration:760,delay:(i%4)*25,easing:'ease-out',fill:'backwards'},true);
      }
    });
  }
  let onScreen = false;
  function refresh() {
    const paused = document.hidden || !onScreen || panel.hidden;
    panel.toggleAttribute('data-still',paused);
    if (paused || calm()) stopEffects();
  }
  new IntersectionObserver(([entry]) => {onScreen=entry.isIntersecting;refresh()}).observe(panel);
  document.addEventListener('visibilitychange',refresh);
  reduced.addEventListener('change',refresh);
  new MutationObserver(() => {describe();refresh()}).observe(document.documentElement,
    {attributes:true,attributeFilter:['lang','data-motion','data-app']});
})();
