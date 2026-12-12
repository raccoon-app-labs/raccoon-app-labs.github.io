(() => {
  const page = document.querySelector('.pearl-shop');
  if (!page) return;

  // New copy follows the shared language picker and its English fallback.
  function translate() {
    const english = document.documentElement.lang.split('-')[0] !== 'ru';
    for (const element of page.querySelectorAll('[data-en], [data-en-label]')) {
      const label = element.hasAttribute('data-en-label');
      const original = label ? element.getAttribute('aria-label') : element.textContent;
      element.dataset.ru ??= original;
      const value = english ? (label ? element.dataset.enLabel : element.dataset.en) : element.dataset.ru;
      if (label) element.setAttribute('aria-label', value);
      else if (element.textContent !== value) element.textContent = value;
    }
  }
  translate();
  new MutationObserver(translate).observe(document.documentElement, { attributes:true, attributeFilter:['lang'] });

  const crab = page.querySelector('.tide-crab');
  const stage = crab.parentElement;
  let bouncing = false;
  crab.addEventListener('click', () => {
    if (bouncing) return;
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.dataset.motion === 'reduced';
    bouncing = true;
    const squash = crab.animate(reduced ? [{opacity:.72},{opacity:1}] : [
      {transform:'scale(1)'},{transform:'scale(1.12,.84)',offset:.2},
      {transform:'translateY(-16px) rotate(-6deg) scale(.96,1.05)',offset:.54},{transform:'none'}
    ], {duration:reduced ? 150 : 600,easing:'ease-in-out'});
    squash.onfinish = () => { bouncing = false; };
    if (reduced) return;
    for (const drift of [-1,0,1]) {
      const pearl = document.createElement('i');
      pearl.className = 'tossed-pearl';
      pearl.setAttribute('aria-hidden','true');
      stage.append(pearl);
      const splash = pearl.animate([
        {transform:'translate(0,0) scale(.5)',opacity:0},
        {transform:'translate(' + 30*drift + 'px,-65px)',opacity:1,offset:.34},
        {transform:'translate(' + 80*drift + 'px,-100px)',opacity:1,offset:.58},
        {transform:'translate(' + 115*drift + 'px,16px) scale(.65)',opacity:0}
      ], {duration:780 + 80*Math.abs(drift),easing:'ease-out'});
      splash.onfinish = () => pearl.remove();
    }
  });
})();
