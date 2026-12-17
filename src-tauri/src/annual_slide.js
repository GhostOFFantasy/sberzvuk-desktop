// Read the explicitly labelled music slides of the official 2026 presentation.
// Do not inspect other categories, storage, network responses or sign-in forms.
(() => {
  if (location.origin !== 'https://digital.sber.ru' ||
      !/^\/promo\/itogi_goda(?:\/(?:report\/?)?)?$/.test(location.pathname)) return null;
  const card = document.querySelector('[data-slider-card]');
  if (!card) return null;
  const id = card.getAttribute('data-slider-card');
  if (!['311','313','315','317','320'].includes(id)) return {end:true};
  const get = (el, part) => (el.querySelector('[data-slider-'+part+']')?.textContent || '')
    .replace(/\s+/g,' ').trim().slice(0,280);
  const fields={};
  if(id!=='313'){
    for(const fact of card.querySelectorAll('[data-slider-fact]')) {
      const value=get(fact,'value'), desc=get(fact,'text').toLowerCase();
      if(!value) continue;
      const minutes=()=>{const m=value.match(/^(\d[\d ]*)\s*минут/iu);return m?Number(m[1].replace(/\s/g,'')):0;};
      if(id==='311' && desc.includes('слушали музыку') && desc.includes('2026') && minutes())fields.minutes=minutes();
      if(id==='311' && desc.includes('любимый жанр'))fields.genre=value;
      if(id==='315' && desc.includes('любимый трек')){fields.hit=value;fields.by=get(fact,'lead');}
      if(id==='315' && desc.includes('звучал') && desc.includes('2026') && minutes())fields.hitMinutes=minutes();
      if(id==='317' && desc.includes('популярный исполнитель') && desc.includes('2026'))fields.artist=value;
      if(id==='320' && desc.includes('первый трек')){fields.first=value;fields.firstBy=get(fact,'lead');}
    }
    if(!Object.keys(fields).length)return null;
  }
  if(id==='320')return {id,fields,end:true};
  // Only the presentation's next-slide control, and only on a music slide.
  const next=document.querySelector('button[data-slider-next]:not([disabled])');
  const sent=card.getAttribute('data-nova-advanced');
  const elapsed=Date.now()-Number(card.getAttribute('data-nova-time') || 0);
  if(next && (sent!==id || elapsed>2300)){
    card.setAttribute('data-nova-advanced',id);
    card.setAttribute('data-nova-time',String(Date.now()));
    next.click();
  }
  return {id,fields};
})()
