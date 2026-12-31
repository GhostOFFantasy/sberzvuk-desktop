// Pause only the moving decoration behind the page. No DOM scans or per-panel filters.
(() => {
  let timer;
  document.addEventListener('scroll', ({target}) => {
    const body = document.body;
    if (document.hidden || body.classList.contains('win-hidden')) return;
    const scroller = document.getElementById('scroller');
    if (target !== document && target !== scroller &&
        !(target.matches?.('.shelf') && scroller?.contains(target))) return;
    if (!timer) body.classList.add('ui-scrolling');
    clearTimeout(timer);
    timer = setTimeout(() => {
      timer = 0;
      body.classList.remove('ui-scrolling');
    }, 180);
  }, {capture:true, passive:true});
})();
