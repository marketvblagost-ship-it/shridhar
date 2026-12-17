/* One observer for deferred backgrounds, one for movement. No scroll or frame handlers. */
(() => {
  'use strict';
  const paintings = document.querySelectorAll('#happiness,#channel,#memory');
  if (!('IntersectionObserver' in window)) {
    paintings.forEach(el => el.classList.add('painted'));
    return;
  }
  const root = document.documentElement;
  const near = new IntersectionObserver((entries, observer) => {
    for (const {target, isIntersecting} of entries) {
      if (!isIntersecting) continue;
      target.classList.add('painted');
      observer.unobserve(target);
    }
  }, {rootMargin:'500px 0px'});
  paintings.forEach(el => near.observe(el));

  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const paths = document.querySelectorAll('.gardens > div');
  const scenes = document.querySelectorAll('.hero,main .section,#news .report');
  const view = new IntersectionObserver(entries => {
    for (const {target, isIntersecting} of entries) {
      target.classList.toggle('in-view',isIntersecting);
      if (isIntersecting && !target.matches('.vine')) target.classList.add('arrived');
    }
  });

  // Preserve the illustrated repeat. Only the small individual sprays in view can move.
  const borders = 'ResizeObserver' in window && new ResizeObserver(entries => {
    for (const {target,contentRect:{width,height}} of entries) {
      if (!width || !height || reduced.matches) continue;
      const count = Math.ceil(height / (width * 1018/226));
      while (target.childElementCount > count) {
        view.unobserve(target.lastChild);
        target.lastChild.remove();
      }
      while (target.childElementCount < count) {
        const tile = document.createElement('i');
        tile.className = 'vine';
        target.append(tile);
        if (target.childElementCount % 2) view.observe(tile);
      }
    }
  });
  function visibility() {
    root.classList.toggle('at-rest',document.hidden);
  }
  function setup() {
    view.disconnect();
    if (borders) borders.disconnect();
    scenes.forEach(scene => {
      scene.classList.remove('in-view');
      if (!reduced.matches) view.observe(scene);
    });
    paths.forEach(path => {
      if (reduced.matches) path.replaceChildren();
      else if (borders) borders.observe(path);
    });
  }
  document.addEventListener('visibilitychange',visibility);
  reduced.addEventListener('change',setup);
  visibility();
  setup();
})();
