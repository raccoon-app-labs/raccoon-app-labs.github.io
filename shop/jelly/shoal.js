(() => {
  const panel = document.querySelector('#jelly-panel');
  if (!panel) return;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const quiet = () => document.hidden || panel.hidden || reduced.matches ||
    document.documentElement.dataset.motion === 'reduced';
  const headingSelector = '.reef-stage h1, .reef-catalog h2, .reef-caption';
  const letterAnimations = new Map();
  let lastLetter;

  // Preserve the words for screen readers and line breaking. Only the decorative
  // copy separates into letters, and only after a pointer visits that heading.
  function prepare(heading) {
    if (heading.hasAttribute('data-wave-ready')) return;
    heading.setAttribute('data-wave-ready','');
    const walker = document.createTreeWalker(heading,NodeFilter.SHOW_TEXT);
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    for (const node of nodes) {
      const fragment = document.createDocumentFragment();
      const spoken = document.createElement('span');
      spoken.setAttribute('role','img');
      spoken.setAttribute('aria-label',node.data);
      fragment.append(spoken);
      const art = document.createElement('span');
      art.setAttribute('aria-hidden','true');
      for (const word of node.data.split(/(\s+)/u)) {
        if (!word.trim()) { art.append(word); continue; }
        const wrapper = document.createElement('span');
        wrapper.className = 'reef-wave-word';
        for (const character of word) {
          const glyph = document.createElement('span');
          glyph.className = 'reef-wave-letter';
          glyph.textContent = character;
          wrapper.append(glyph);
        }
        art.append(wrapper);
      }
      spoken.append(art);
      node.replaceWith(fragment);
    }
  }
  function wave(heading,x,y) {
    prepare(heading);
    const hit = document.elementFromPoint(x,y)?.closest('.reef-wave-letter');
    if (!hit || hit===lastLetter) return;
    lastLetter=hit;
    const glyphs = Array.from(hit.closest('.reef-wave-word').children);
    const center=glyphs.indexOf(hit);
    for (const [i,glyph] of glyphs.entries()) {
      if(letterAnimations.has(glyph)) continue;
      const distance=Math.abs(i-center);
      const lift=.22/(1+.18*distance);
      const foam=heading.closest('.reef-stage')?'#b9fff0':'#28696c';
      const animation=glyph.animate([
        {transform:'none'},
        {transform:'translateY(-'+lift+'em) rotate('+((i-center)*1.8)+'deg) scale(.96,1.08)',color:foam,offset:.36},
        {transform:'translateY(.045em) scale(1.05,.96)',offset:.74},
        {transform:'none'}
      ],{duration:570,delay:distance*42,easing:'ease-in-out'});
      letterAnimations.set(glyph,animation);
      animation.onfinish=animation.oncancel=()=>{if(letterAnimations.get(glyph)===animation)letterAnimations.delete(glyph)};
    }
  }

  const canvas=document.createElement('canvas');
  canvas.className='reef-shoal';
  canvas.setAttribute('aria-hidden','true');
  panel.append(canvas);
  const ctx=canvas.getContext('2d');
  const shoal=[];
  let x=0,y=0, frame=0, previous=0, touched=0, headingAngle=0;
  let rings=[], lastRing=0;
  function fit() {
    const ratio=Math.min(devicePixelRatio || 1,1.5);
    canvas.width=Math.round(canvas.clientWidth*ratio);
    canvas.height=Math.round(canvas.clientHeight*ratio);
    ctx.setTransform(ratio,0,0,ratio,0,0);
  }
  function clear() {
    cancelAnimationFrame(frame);frame=0;
    shoal.length=0;rings=[];lastLetter=null;
    if(ctx)ctx.clearRect(0,0,canvas.width,canvas.height);
    for(const animation of letterAnimations.values())animation.cancel();
    letterAnimations.clear();
  }
  function fish(f,i,time,fade) {
    ctx.save();ctx.translate(f.x,f.y);ctx.rotate(f.angle);
    const size=[1,.72,.82,.62,.68][i];
    ctx.scale(size,size);
    const flick=Math.sin(time*.015+i*2.7)*3.2;
    ctx.globalAlpha=fade*.88;
    ctx.fillStyle=i%2?'#ffce98':'#9af2e4';
    ctx.strokeStyle='#236574';ctx.lineWidth=.9;
    ctx.beginPath();ctx.moveTo(-5,0);
    ctx.quadraticCurveTo(-11,-1+flick,-15,-5+flick);
    ctx.quadraticCurveTo(-13,flick,-15,5+flick);
    ctx.closePath();ctx.fill();ctx.stroke();
    ctx.beginPath();ctx.moveTo(9,0);
    ctx.bezierCurveTo(5,-5,-1,-5,-7,0);
    ctx.bezierCurveTo(-1,5,5,4,9,0);ctx.fill();ctx.stroke();
    ctx.fillStyle='#fffbdf';ctx.fillRect(-1,-2,5,1.4);
    ctx.fillStyle='#25485b';ctx.beginPath();ctx.arc(5,-.5,1,0,2*Math.PI);ctx.fill();
    ctx.restore();
  }
  function draw(now) {
    if(quiet() || now-touched>1450){clear();return}
    const dt=Math.min(48,Math.max(1,now-previous));previous=now;
    const fade=Math.min(1,(1450-now+touched)/540);
    ctx.clearRect(0,0,canvas.width,canvas.height);
    rings=rings.filter(r=>now-r.time<700);
    for(const r of rings){
      const t=(now-r.time)/700;
      ctx.strokeStyle='rgba(159,242,231,'+(.55*(1-t))+')';
      ctx.beginPath();ctx.ellipse(r.x,r.y,5+t*29,3+t*12,-.2,0,2*Math.PI);ctx.stroke();
    }
    const cos=Math.cos(headingAngle),sin=Math.sin(headingAngle);
    for(const [i,f] of shoal.entries()){
      const trail=27+i*13,side=(i%2?1:-1)*(8+i*2)+Math.sin(now*.004+i)*5;
      const dx=x-trail*cos-side*sin-f.x,dy=y-trail*sin+side*cos-f.y;
      const step=1-Math.exp(-dt/(72+i*25));
      f.x+=dx*step;f.y+=dy*step;
      if(Math.hypot(dx,dy)>2){
        const angle=Math.atan2(dy,dx)-f.angle;
        f.angle+=Math.atan2(Math.sin(angle),Math.cos(angle))*(1-Math.exp(-dt/95));
      }
      fish(f,i,now,fade);
    }
    frame=requestAnimationFrame(draw);
  }
  panel.addEventListener('pointermove',event=>{
    if(event.pointerType==='touch'||quiet())return;
    const title=event.target.closest(headingSelector);
    if(title)wave(title,event.clientX,event.clientY);else lastLetter=null;
    if(!ctx)return;
    const rect=panel.getBoundingClientRect(),nx=event.clientX-rect.left,ny=event.clientY-rect.top;
    const now=performance.now(),dx=nx-x,dy=ny-y;
    if(!frame){
      fit();previous=now;headingAngle=0;
      for(let i=0;i<5;i++)shoal.push({x:nx-80-i*10,y:ny+18+i*4,angle:0});
    }else if(Math.hypot(dx,dy)>2)headingAngle=Math.atan2(dy,dx);
    x=nx;y=ny;touched=now;
    if(now-lastRing>200){rings.push({x,y,time:now});lastRing=now}
    if(!frame)frame=requestAnimationFrame(draw);
  },{passive:true});
  panel.addEventListener('pointerleave',()=>{lastLetter=null;touched=Math.min(touched,performance.now()-930)});
  window.addEventListener('resize',clear);
  document.addEventListener('visibilitychange',clear);
  reduced.addEventListener('change',clear);
  window.addEventListener('raccoon:appchange',clear);
})();
