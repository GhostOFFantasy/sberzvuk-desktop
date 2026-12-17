'use strict';
// Общие элементы поиска, чарта и каталога.
window.DiscoveryPages = (()=>{
  const { search, waves, duration, calm } = CollectionPages;
  const labels = {all:'Все', tracks:'Треки', artists:'Исполнители', releases:'Альбомы', playlists:'Плейлисты'};
  const label = {track:'Трек',artist:'Исполнитель',playlist:'Плейлист',release:'Альбом'};
  const safe = x => String(x ?? '');
  function tabs(groups, title) {
    return `<div class="nc nd-tabs"><nav aria-label="${title}">
      ${groups.map(([k,name,total])=>`<button data-pane="${k}">${name}${total ? `<small>${total}</small>` : ''}</button>`).join('')}
      <i></i></nav></div>`;
  }

  // Полки остаются на месте при смене вкладки. Не загружаем картинки и данные второй раз.
  function navigation(root,params,signal,activate) {
    const nav=root.querySelector('.nd-tabs nav');
    const buttons=Array.from(nav.querySelectorAll('button'));
    const marker=nav.querySelector('i');
    const align=(reveal=false)=>{
      const b=buttons.find(el=>el.hasAttribute('aria-current'));
      if (!b || !nav.isConnected) return;
      const width=b.offsetWidth, x=b.offsetLeft, left=nav.scrollLeft, visible=nav.clientWidth;
      positionTabMarker(marker, width, x);
      if (!reveal) return;
      if (x+width>left+visible) nav.scrollLeft=x+width-visible+8;
      else if (x<left) nav.scrollLeft=x;
    };
    function show(key,initial=false) {
      const active=buttons.find(b=>b.dataset.pane===key) || buttons[0];
      const pane=active.dataset.pane;
      if (!initial && pane===params.pane) return;
      App.clearSelection?.(root);
      params.pane=root.dataset.pane=pane;
      for (const b of buttons) {
        if (b===active) b.setAttribute('aria-current','page');
        else b.removeAttribute('aria-current');
      }
      activate(pane,initial);
      align(true);
      if (!initial) App.syncShelfMasks(root);
    }
    nav.addEventListener('click',e=>{
      const b=e.target.closest('[data-pane]');
      if (b && nav.contains(b)) show(b.dataset.pane);
    });
    nav.addEventListener('keydown',e=>{
      if (e.ctrlKey || e.altKey || e.metaKey || e.shiftKey || !buttons.includes(e.target)) return;
      const index=buttons.indexOf(e.target);
      const to={Home:0,End:buttons.length-1,ArrowLeft:index-1,ArrowRight:index+1}[e.key];
      if (to==null) return;
      e.preventDefault();
      const target=buttons[(to+buttons.length)%buttons.length];
      target.focus({preventScroll:true});
      target.click();
    });
    const observer=new ResizeObserver(()=>align(true));
    observer.observe(nav);
    const cleanup=()=>observer.disconnect();
    signal.addEventListener('abort',cleanup,{once:true});
    show(params.pane,true);
    return {show,dispose(){cleanup();signal.removeEventListener('abort',cleanup);}};
  }
  function animate(el) {
    if (!el || calm()) return;
    el.animate([{opacity:.36,translate:'0 9px'},{opacity:1,translate:'none'}],
      {duration:300,easing:'cubic-bezier(.2,.76,.23,1)'});
  }
  function groups(root,key) {
    const best=root.id==='searchResults' ? root.querySelector('.nd-best') : null;
    for (const g of root.querySelectorAll('[data-section]')) {
      g.hidden=key!=='all' && g.dataset.section!==key;
      g.classList.toggle('nd-expanded',key!=='all');
      // В обзоре обложка лучшего результата уже есть наверху, на вкладке нужен весь список.
      if (best) {
        const cards=g.querySelectorAll('.card');
        let visible=0;
        for (const card of cards) {
          card.hidden=key==='all' && best.dataset.kind===card.dataset.kind && best.dataset.id===card.dataset.id;
          if (!card.hidden) visible++;
        }
        if (!visible) g.hidden=true;
      }
    }
  }
  function section(key,html) {
    return `<div data-section="${key}">${html}</div>`;
  }
  function picture(item,kind,size) {
    if (kind==='playlist') {
      const mosaic=playlistArt(item,size);
      if (mosaic) return mosaic;
    }
    const src=cover(item,size);
    return src ? `<img decoding="async" src="${esc(src)}" alt="" draggable="false">` :
      `<span class="nd-blank">${icon(kind==='artist'?'mic':kind==='playlist'?'playlist':'album')}</span>`;
  }
  function playButtons(listId) {
    return `<div class="nc-buttons">
      <button class="nc-primary" data-act="play-list-all" data-list="${listId}">${icon('play')}Слушать</button>
      <button class="nd-shuffle" data-act="shuffle-list" data-list="${listId}" title="Перемешать" aria-label="Перемешать">${icon('shuffle')}<span>Вперемешку</span></button>
    </div>`;
  }
  function popularHero(top,tracks,listId) {
    const date=top.updated && new Date(top.updated);
    const stamp=date && Number.isFinite(+date) ? date.toLocaleDateString('ru-RU',{day:'numeric',month:'long',...(date.getFullYear()!==new Date().getFullYear()?{year:'numeric'}:{})}) : '';
    const total=duration(tracks.reduce((sum,t)=>sum+Number(t.duration||0),0));
    const podium=tracks.slice(0,3).map((t,i)=>{
      const title=esc([t.title,artistsText(t.artists)].filter(Boolean).join(' · '));
      return `<div class="tp-card nd-rank" role="button" tabindex="0" data-act="play-row" data-list="${listId}" data-idx="${i}"
        title="${title}" aria-label="Слушать: ${title}, место ${i+1}">
        ${picture(t,'track',300)}<strong>${i+1}</strong><span class="nd-spin">${icon('play')}</span>
      </div>`;
    }).join('');
    return `<div class="nc nd-feature">
      <div class="nc-scene">
        ${waves()}
        <div class="nc-copy">
          <div class="nc-type">${icon('fire')}Чарт Zvuk${stamp?' · Обновлён '+esc(stamp):''}</div>
          <h2>Топ 100</h2>
          <div class="nd-details">${[tracksWord(tracks.length),total].filter(Boolean).join(' · ')}</div>
          <div class="nd-actions">${playButtons(listId)}
            ${top.id!=null?`<button class="nc-btn" data-act="open" data-kind="playlist" data-id="${esc(top.id)}" title="Открыть исходный плейлист" aria-label="Открыть исходный плейлист">${icon('playlist')}</button>`:''}
          </div>
        </div>
        <div class="nd-podium" aria-label="Тройка лидеров">${podium}</div>
      </div>
    </div>`;
  }
  function popular(view,params,data,tracks,list,sections,signal,normalize,filterChart) {
    const available=sections.filter(s=>s.html);
    if (!tracks.length && !available.length) {
      view.innerHTML=`<h1 class="page-title">Популярное</h1><div class="empty">${icon('album')}Чарты пока недоступны<button class="btn" data-act="reload-view">Повторить</button></div>`;
      return;
    }
    const names=[['all','Обзор'],...available.map(s=>[s.key,s.name])];
    view.innerHTML=`<div class="nd nd-popular">
      <div class="nc nd-head"><header class="nc-top"><h1 class="page-title">Популярное</h1>
        ${search('ndFind','Фильтр чарта')}</header></div>
      ${tabs(names,'Разделы популярного')}
      <div class="nd-content">
        ${tracks.length?`<div class="nd-overview">
          ${popularHero(data.top,tracks,list.listId)}
          <section class="section nd-chart">
            <div class="section-head"><h2>Треки чарта</h2>
              ${tracks.length>list.shown?`<button class="nd-link" data-act="top-toggle" aria-controls="topList" aria-expanded="${!!params.expanded}">${params.expanded?'Свернуть':'Показать все '+tracks.length}</button>`:''}
            </div>
            <div id="topList" class="${params.expanded?'':'collapsed'}">${list.html}</div>
          </section>
        </div>`:''}
        <div class="nd-matches" hidden></div>
        ${available.map(s=>section(s.key,s.html)).join('')}
        <div class="nd-empty" role="status" hidden>${icon('search')}В этом разделе совпадений нет<button class="btn" data-reset>Сбросить фильтр</button></div>
      </div>
    </div>`;
    const root=view.querySelector('.nd');
    const input=root.querySelector('#ndFind');
    const overview=root.querySelector('.nd-overview');
    const hits=root.querySelector('.nd-matches');
    const empty=root.querySelector('.nd-empty');
    const feature=root.querySelector('.nd-feature');
    const cards=new WeakMap();
    const fields={all:'Фильтр чарта',charts:'Фильтр плейлистов',artists:'Фильтр исполнителей',releases:'Фильтр релизов',editorial:'Фильтр подборок'};
    function refresh(shelvesOnly=false) {
      if (!shelvesOnly) App.clearSelection?.(root);
      const key=params.pane;
      const words=normalize(input.value).split(' ').filter(Boolean);
      const active=words.length>0;
      const matches=text=>words.every(w=>text.includes(w));
      groups(root,key);
      let found=0;
      if (overview) overview.hidden=key!=='all' || active;
      hits.hidden=true;
      if (!shelvesOnly) filterChart(hits,key==='all' && active ? matches : null);
      if (key==='all' && active) {
        found=hits.querySelector('[data-list-root]')?1:0;
        hits.hidden=!found;
      }
      for (const g of root.querySelectorAll('[data-section]')) {
        if (key==='all' && active) g.hidden=true;
        if (g.hidden) continue;
        if (g.querySelector('.skel, [data-act="reload-view"]')) {
          // Пока раздел загружается, фильтр не должен показывать «Ничего не найдено».
          found++;
          continue;
        }
        for (const block of g.querySelectorAll('.section')) {
          let count=0;
          for (const card of block.querySelectorAll('.card')) {
            if (active && !cards.has(card)) cards.set(card,normalize([card.querySelector('.ct')?.textContent,card.querySelector('.cs')?.textContent].join(' ')));
            card.hidden=active && !matches(cards.get(card));
            if (!card.hidden) count++;
          }
          block.hidden=!count;
          found+=count;
        }
      }
      empty.hidden=!active || found>0;
      if (active && key==='all' && found) UI.virtualize(hits);
      if (overview && !overview.hidden) UI.virtualize(overview);
    }
    input.value=params.filter||'';
    navigation(root,params,signal,(key,initial)=>{
      if (!initial) input.value=params.filter='';
      input.closest('label').hidden=key==='all' && !tracks.length;
      input.placeholder=fields[key] || 'Фильтр раздела';
      input.setAttribute('aria-label',input.placeholder);
      refresh();
      if (!initial) animate(root.querySelector('.nd-content'));
    });
    input.addEventListener('input',()=>{params.filter=input.value;refresh();});
    root.querySelector('[data-reset]').addEventListener('click',()=>{input.value=params.filter='';refresh();input.focus();});
    const shelvesReady=()=>refresh(true);
    if (!feature) return shelvesReady;
    const play=feature.querySelector('.nc-primary');
    const active=()=>Player.current && Player.source?.chartId===list.chartId;
    const update=()=>{
      const isActive=active();
      const playing=isActive && Player.playing;
      const title=isActive ? playing?'Пауза':'Продолжить':'Слушать';
      if (play.title!==title) {
        play.title=title;
        play.innerHTML=icon(playing?'pause':'play')+title;
      }
      for (const card of feature.querySelectorAll('.nd-rank')) {
        card.classList.toggle('is-playing',!!playing && String(tracks[card.dataset.idx].id)===String(Player.current.id));
      }
    };
    play.addEventListener('click',e=>{
      if (!active()) return;
      e.stopPropagation();
      Player.toggle();
    });
    for (const event of ['state','track','queue']) Player.events.addEventListener(event,update,{signal});
    update();
    return shelvesReady;
  }

  function headphones() {
    const cup=(reverse)=>`<g transform="${reverse?'translate(310 0) scale(-1 1)':''}">
      <path d="M52 124L50 160Q54 172 67 173" stroke="#a4dfff" stroke-width="11"/>
      <path d="M52 124L50 160Q54 172 67 173" stroke="#416094" stroke-width="5"/>
      <g transform="rotate(-18 78 164)">
        <rect x="43" y="133" width="54" height="79" rx="27" fill="url(#ndChrome)" stroke="#9bd7fd" stroke-width="2"/>
        <rect x="55" y="128" width="46" height="89" rx="20" fill="url(#ndShell)" stroke="#543b94" stroke-width="3"/>
        <rect x="64" y="128" width="34" height="89" rx="14" fill="#24234e" stroke="#c0aefa" stroke-width="3"/>
        <rect x="73" y="128" width="37" height="89" rx="17" fill="url(#ndPad)" stroke="#7c99d8"/>
        <path d="M83 135C94 140 96 196 86 208" stroke="#fff" stroke-opacity=".26" stroke-width="2" stroke-linecap="round"/>
      </g></g>`;
    return `<div class="nd-audio" aria-hidden="true">
      <div class="nd-meter">${Array.from({length:54},(_,i)=>`<i style="--h:${7+Math.abs(Math.sin(i*.43)*Math.cos(i*.21))*76}%;--d:${-(i%17)*.26}s"></i>`).join('')}</div>
      <svg viewBox="0 0 310 244" fill="none"><defs>
        <linearGradient id="ndChrome" x1=".08" y1=".1" x2=".9" y2=".85">
          <stop stop-color="#e3faff"/><stop offset=".16" stop-color="#80e1ff"/><stop offset=".42" stop-color="#5b73c2"/><stop offset=".66" stop-color="#b1bbf4"/><stop offset=".87" stop-color="#ffcefa"/><stop offset="1" stop-color="#956bcd"/>
        </linearGradient>
        <linearGradient id="ndShell" x1=".1" y1="0" x2=".26" y2="1">
          <stop stop-color="#d7f1ff"/><stop offset=".21" stop-color="#8996ec"/><stop offset=".5" stop-color="#5979c2"/><stop offset=".78" stop-color="#ae72ba"/><stop offset="1" stop-color="#432969"/>
        </linearGradient>
        <linearGradient id="ndPad" x1="0" y1=".12" x2="1" y2=".58">
          <stop stop-color="#6478b4"/><stop offset=".28" stop-color="#343c78"/><stop offset=".72" stop-color="#171c3d"/><stop offset="1" stop-color="#080f2d"/>
        </linearGradient>
      </defs>
      <path d="M52 143C30 -8 280 -8 258 143" stroke="#171835" stroke-width="24"/>
      <path d="M52 138C30 -13 280 -13 258 138" stroke="url(#ndChrome)" stroke-width="21"/>
      <path d="M46 125C42 -14 268 -14 264 125" stroke="#ecfcff" stroke-opacity=".72" stroke-width="2.8"/>
      <path d="M79 75Q155 2 231 75" stroke="#222852" stroke-width="14" stroke-linecap="round"/>
      ${cup(false)}${cup(true)}</svg>
    </div>`;
  }
  function recentItems(recent) {
    if (!recent.length) return '';
    return `<div class="section-head"><h2>Недавние запросы</h2><button class="nd-link" data-act="clear-searches">Очистить</button></div>
      <div class="nd-chips">${recent.map(q=>`<span>
        <button data-act="search" data-q="${esc(q)}" title="${esc(q)}">${icon('clock')}<b>${esc(q)}</b></button>
        <button data-act="forget-search" data-forget="${esc(q)}" title="Убрать из истории" aria-label="Убрать из истории ${esc(q)}">${icon('close')}</button>
      </span>`).join('')}</div>`;
  }
  function idle(view,signal) {
    const root=view.querySelector('#searchIdle');
    if (!root.children.length) {
      root.innerHTML=`<div class="nc nd-open"><div class="nc-scene">
        ${headphones()}
        <div class="nc-copy"><h1>Поиск</h1>
          <div class="nd-details">Треки, исполнители, альбомы и плейлисты</div>
          <div class="nc-buttons">
            <button class="nc-primary" data-write>${icon('search')}Найти музыку<kbd>Ctrl K</kbd></button>
            <button class="nd-shuffle" data-act="nav" data-view="popular">${icon('fire')}Популярное</button>
          </div>
        </div>
      </div></div>
      <section class="nd-recents"></section><div id="searchWaves"></div>`;
      const observer=new IntersectionObserver(([entry])=>root.classList.toggle('nd-visible',entry.isIntersecting));
      observer.observe(root.querySelector('.nd-open'));
      signal.addEventListener('abort',()=>observer.disconnect(),{once:true});
      root.querySelector('[data-write]').addEventListener('click',()=>{
        const input=document.getElementById('searchInput');
        input.focus();
        input.select();
      });
    }
    root.querySelector('.nd-recents').innerHTML=recentItems(App.recentSearches());
  }
  function waveCards(items) {
    return `<div class="section-head"><h2>Волны редакции</h2></div>
      <div class="nd-waves">${items.map((w,i)=>`<button class="nd-wave" data-act="play-entity" data-kind="wave" data-id="${esc(w.id)}" style="--n:${i}" title="${esc(w.title)} · ${esc(w.description)}">
        <span class="nd-image">${w.image?.src?`<img alt="" decoding="async" loading="lazy" src="${esc(img(w.image.src,360))}">`:icon('radio')}
          <span>${icon('play')}</span></span>
        <b>${esc(w.title)}</b><small>${esc(w.description || 'Волна')}</small>
      </button>`).join('')}</div>`;
  }
  function bestMatch(data,q) {
    const norm=s=>safe(s).toLowerCase().replace(/ё/g,'е').replace(/[^\p{L}\p{N}]+/gu,'');
    const query=norm(q);
    const pools=[['artist',data.artists],['track',data.tracks],['release',data.releases],['playlist',data.playlists]];
    if (query) {
      // Учитываем порядок сервиса: одноимённый артист ниже по списку может
      // оказаться менее уместным, чем первый результат по началу имени.
      const first=data.artists[0];
      if (first) {
        const name=norm(first.title);
        if (name===query || (query.length>3 && name.startsWith(query))) return {kind:'artist',item:first};
      }
      for (const [kind,items] of pools) {
        const item=items.find(x=>norm(x.title)===query);
        if (item) return {kind,item};
      }
    }
    for (const kind of ['track','release','artist','playlist']) {
      const item=data[kind+'s'][0];
      if (item) return {kind,item};
    }
    return null;
  }
  function featured({kind,item},listId,index) {
    const artist=kind==='artist', track=kind==='track';
    const activeArtist=artist && Player.playing && Player.current?.artists?.some(a=>String(a.id)===String(item.id));
    const title=esc(item.title);
    const attrs=`data-kind="${kind}" data-id="${esc(item.id)}"`;
    const start=track?`data-act="play-row" data-list="${listId}" data-idx="${index}"`:`data-act="play-entity" ${attrs}`;
    const type=kind==='release'?releaseType(item.type?.toLowerCase()):label[kind];
    const sub=track || kind==='release'?artistsLinks(item.artists):kind==='playlist' ? esc(duration(item.duration)):'';
    const tone=themeFromPalette(palette(item))?.c1 || '#5360b6';
    return `<article class="nd-best${artist?' card ax-card':''}${activeArtist?' ax-playing':''}" ${attrs} style="--nd-tone:${tone}">
      <div class="nd-photo">${picture(item,kind,artist?640:360)}</div>
      <div class="top-card nd-target${artist?' ax-open':''}" role="button" tabindex="0" ${track?start:`data-act="open" ${attrs}`} aria-label="${track?'Слушать':'Открыть'} ${title}" title="${title}"></div>
      <div class="nd-kicker">${icon('sparkle')}Лучший результат</div>
      <div class="nd-caption">
        <div><h2 title="${title}">${title}</h2><div class="nd-sub">${esc(type)}${sub?' · '+sub:''}</div></div>
        <button class="nd-play" ${start} aria-label="Слушать ${title}" title="Слушать">${icon('play')}</button>
      </div>
      ${artist?`<button class="nd-menu ax-more" data-act="artist-menu" ${attrs} data-title="${title}" aria-label="Меню исполнителя" aria-haspopup="menu" title="Ещё">${icon('more')}</button>`:''}
    </article>`;
  }
  function results(box,r,best,topIndex,tl,params,signal,expand) {
    const names=[['all','Все']];
    for (const k of ['tracks','artists','releases','playlists']) if (r[k].length) names.push([k,labels[k],r[k].length + (r[k].length >= params.searchLimit ? '+' : '')]);
    box.innerHTML=`${tabs(names,'Тип результата')}
      <div class="nd-content">
        <div class="nd-lead${tl?'':' nd-single'}">
          ${featured(best,tl?.listId,topIndex)}
          ${tl?`<section class="nd-tracks">
            <div class="section-head"><h2>Треки</h2>
              ${r.tracks.length>5?`<button class="nd-link" data-act="expand-tracks" aria-controls="searchTracks">К трекам ${icon('chevronRight')}</button>`:''}
              <div class="nc nd-play-all">${playButtons(tl.listId)}</div>
            </div>
            <div id="searchTracks">${tl.html}</div></section>`:''}
        </div><div class="search-shelves"></div>
      </div>`;
    const lead=box.querySelector('.nd-lead');
    const section=lead.querySelector('.nd-tracks');
    const feature=lead.querySelector('.nd-best');
    const nav=navigation(box,params,signal,(key,initial)=>{
      lead.hidden=!['all','tracks'].includes(key);
      feature.hidden=key!=='all';
      if (section) {
        const full=key==='tracks';
        section.classList.toggle('nd-full',full);
        if (full || !initial) expand(section,full);
      }
      groups(box,key);
      if (!initial) animate(box.querySelector('.nd-content'));
    });
    return nav;
  }
  return {section,popular,idle,recentItems,waveCards,bestMatch,results,groups};
})();
