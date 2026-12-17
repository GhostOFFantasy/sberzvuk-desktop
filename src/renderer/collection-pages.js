'use strict';
// Коллекция релизов и плейлистов. Состояние хранится в параметрах маршрута.
window.CollectionPages = (()=>{
  const marks = {
    grid:'<rect x="3" y="3" width="7" height="7" rx="1.7"/><rect x="14" y="3" width="7" height="7" rx="1.7"/><rect x="3" y="14" width="7" height="7" rx="1.7"/><rect x="14" y="14" width="7" height="7" rx="1.7"/>',
    rows:'<path d="M8 5h13M8 12h13M8 19h13M3 5h.3M3 12h.3M3 19h.3"/>',
    sort:'<path d="M3 6h12M3 12h8M3 18h4M18 5v15m-4-4 4 4 4-4"/>',
  };
  const ico = name => marks[name] ? `<span class="i" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round">${marks[name]}</svg></span>` : icon(name);
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const calm = () => reduce.matches || document.body.matches('.reduce-motion,.perf-eco');
  const compare = new Intl.Collator('ru',{sensitivity:'base',numeric:true});
  const links = (kind,item) => `data-kind="${kind}" data-id="${esc(item.id)}"`;
  const paint = (item,playlist) => {
    const t = themeFromPalette(palette(item) || palette(item.tracks?.[0]));
    return t ? `--nc-a:${t.c1};--nc-b:${t.c2}` : playlist ? '--nc-a:#5452b1;--nc-b:#1a819e' : '--nc-a:#4160aa;--nc-b:#9556af';
  };
  const word = (item,playlist) => playlist
    ? App.isOwnPlaylist(item) ? 'Мой плейлист' : 'Плейлист'
    : releaseType(item.type?.toLowerCase());
  const duration = seconds => Number(seconds)>0 ? (seconds<60 ? fmtTime(seconds) : fmtTotal(Math.round(seconds/60)*60)) : '';
  const count = item => [item.trackCount==null ? '' : tracksWord(item.trackCount),duration(item.duration)].filter(Boolean).join(' · ');
  function art(item,playlist,size=300) {
    const source = playlist ? null : cover(item,size);
    const small = size===300 ? cover(item,240) : source;
    const variant = small && small!==source && !/[\s,]/.test(small+source)
      ? ` sizes="auto, 240px" srcset="${esc(small)} 240w, ${esc(source)} 300w"` : '';
    const picture = playlist ? playlistArt(item,size) : source
      ? `<img loading="lazy" decoding="async"${variant} src="${esc(source)}" alt="">` : '';
    return picture || `<span class="nc-blank">${icon(playlist?'playlist':'album')}</span>`;
  }
  function waves() {
    return `<svg class="nc-waves" aria-hidden="true" viewBox="0 0 960 240" preserveAspectRatio="none">
      ${Array.from({length:17},(_,i)=>`<path d="M40 ${240+i*6} C300 ${245-i*7} 312 ${64+i*6} 507 ${92+i*8} S766 ${304-i*12} 980 ${-80+i*9}"/>`).join('')}
    </svg>`;
  }
  // Одна обложка, конверт с винилом или стопка композиций из плейлиста.
  function sleeve(item,playlist,detail=false) {
    const picture = art(item,playlist,detail?600:300);
    const layers = playlist ? [0,1].map((n)=>{
      const src = item.mosaic?.[n];
      return `<span class="nc-layer">${src?`<img decoding="async" alt="" src="${esc(img(src,240))}">`:picture}</span>`;
    }).join('') : `<span class="nc-record"><span class="nc-centre">${picture}</span></span>`;
    return `<span class="nc-art${playlist?' nc-stack':''}">${layers}<span class="nc-front">${picture}</span></span>`;
  }
  const menu = (item,kind) => `<button class="nc-btn nc-more" data-act="entity-menu" ${links(kind,item)} aria-haspopup="menu" aria-label="Меню · ${esc(item.title)}" title="Ещё">${icon('more')}</button>`;
  function showcase(item,kind) {
    const playlist = kind==='playlist', attrs=links(kind,item);
    const type = [word(item,playlist),playlist?'':year(item.date)].filter(Boolean).join(' · ');
    const sub = playlist ? esc(count(item)) : artistsLinks(item.artists);
    return `<div class="nc-scene" style="${paint(item,playlist)}">
      ${waves()}
      <div class="nc-copy">
        <div class="nc-type">${icon(playlist?'playlist':'album')}${esc(type)}</div>
        <h2><button class="nc-title" data-act="open" ${attrs} title="${esc(item.title)}">${esc(item.title)}</button></h2>
        <div class="nc-subtitle">${sub}</div>
        <div class="nc-buttons">
          <button class="nc-primary" data-act="play-entity" ${attrs} ${playlist && item.trackCount===0?'disabled':''}>${icon('play')}Слушать</button>
          <button class="nc-btn nc-open" data-act="open" ${attrs}>Открыть${icon('chevronRight')}</button>
          ${menu(item,kind)}
        </div>
      </div>
      <button class="nc-display" aria-label="Открыть ${esc(item.title)}" data-act="open" ${attrs}>${sleeve(item,playlist)}</button>
    </div>`;
  }
  function tile(item,kind) {
    const playlist=kind==='playlist', own=playlist && App.isOwnPlaylist(item);
    const attrs = links(kind,item);
    const title = esc(item.title);
    const by = playlist ? count(item) || item.description || word(item,true) : artistsText(item.artists);
    const tag = playlist ? (own ? 'Мой плейлист' : 'Сохранённый') : [word(item,false),year(item.date)].filter(Boolean).join(' · ');
    return `<article class="card nc-tile" ${attrs} style="${paint(item,playlist)}">
      <button class="nc-go" data-act="open" ${attrs} title="${title} · ${esc(by)}" aria-label="Открыть ${title} · ${esc(by)}">
        <span class="cover">${art(item,playlist)}<span class="nc-eq" aria-hidden="true"><i></i><i></i><i></i></span></span>
        <span class="nc-info"><b>${title}</b><span>${esc(by)}</span></span>
        <span class="nc-tag">${esc(tag)}</span>
      </button>
      <button class="play-orb nc-play" data-act="play-entity" ${attrs} aria-label="Слушать ${title}" title="Слушать" ${playlist && item.trackCount===0?'disabled':''}>${icon('play')}</button>
      ${menu(item,kind)}
    </article>`;
  }
  const search = (id,text) => `<label class="nc-search">${icon('search')}<input id="${id}" type="search" aria-label="${text}" placeholder="${text}" autocomplete="off"></label>`;
  const order = (id,values) => `<label class="nc-sort">${ico('sort')}<select id="${id}" aria-label="Порядок сортировки">${values.map(([id,text])=>`<option value="${id}">${text}</option>`).join('')}</select>${icon('chevronDown')}</label>`;
  const navigation = new WeakMap();
  function shell(playlist,total,filters,sorts) {
    const title=playlist?'Плейлисты':'Альбомы';
    return `<div class="nc nc-library${playlist?' nc-playlists':''}">
      <header class="nc-top"><h1 class="page-title">${title} <span>${total}</span></h1>
        ${total ? search('ncFind',playlist?'Найти плейлист':'Альбом или исполнитель') : ''}
        ${playlist?`<button class="nc-primary" data-act="create-playlist" aria-label="Создать плейлист">${icon('plus')}Создать</button>`:''}
      </header>
      ${total?`<div class="nc-tools">
        <nav aria-label="Фильтр коллекции">${filters.map(([id,title])=>`<button data-group="${id}">${title}</button>`).join('')}<i></i></nav>
        <div class="nc-options">${order('ncOrder',sorts)}
          <div class="nc-layout" role="group" aria-label="Вид коллекции">
            <button data-layout="grid" aria-label="Сетка" title="Сетка">${ico('grid')}</button>
            <button data-layout="rows" aria-label="Список" title="Список">${ico('rows')}</button>
          </div>
        </div>
      </div>
      <section class="nc-feature" aria-label="Обзор коллекции">
        <div class="nc-bill" aria-live="polite"></div>
        <div class="nc-switch">
          <button data-turn="-1" aria-label="Назад по коллекции">${icon('chevronLeft')}</button>
          <span></span>
          <button data-turn="1" aria-label="Вперёд по коллекции">${icon('chevronRight')}</button>
        </div>
      </section>
      <div class="nc-grid"></div>`:''}
      <div class="nc-empty" hidden></div>
      <div class="nc-status" role="status"></div>
    </div>`;
  }
  function empty(root,playlist,mode) {
    const search=mode==='query', filtered=mode==='filter';
    const title = search ? 'Ничего не найдено' : filtered ? 'В этом разделе пока пусто' :
      playlist ? 'Плейлистов пока нет' : 'Альбомов пока нет';
    const text = search ? 'Проверьте название или попробуйте другой запрос.' :
      filtered ? 'Выберите другой раздел или вернитесь ко всей коллекции.' :
      playlist ? 'Создайте свой плейлист или сохраните понравившийся в коллекцию.' :
      'Нажмите на сердце рядом с альбомом, чтобы сохранить его здесь.';
    root.hidden=false;
    root.innerHTML=`${icon(search?'search':playlist?'playlist':'album')}<h2>${title}</h2><p>${text}</p>
      ${search || filtered ? '<button class="nc-btn" data-clear>Сбросить фильтры</button>' :
        `<button class="nc-btn" data-act="nav" data-view="search">${icon('search')}Найти музыку</button>`}`;
  }

  function motion(element,frames,ms,delay=0) {
    if (!element || calm()) return;
    element.animate(frames,{duration:ms,delay,fill:'backwards',easing:'cubic-bezier(.18,.8,.25,1)'});
  }

  // Заголовки разных плейлистов могут совпадать. Пауза относится только к полной очереди.
  function watchPlayer(root,kind,signal) {
    let previous;
    const visibility = new IntersectionObserver(([entry])=>root.classList.toggle('nc-visible',entry.isIntersecting));
    visibility.observe(root.querySelector('.nc-feature') || root);
    signal.addEventListener('abort',()=>visibility.disconnect(),{once:true});
    function update() {
      const current = Player.current && Player.source?.collectionKey;
      const key = current?.startsWith(kind+':') ? current.slice(kind.length+1) : '';
      const state = key ? Player.playing ? 'playing' : 'paused' : '';
      const album = kind === 'release' && !key && Player.current?.release?.id;
      const next = key + '/' + state + '/' + (album || '');
      if (next===previous) return;
      previous=next;
      for (const tile of root.querySelectorAll('.nc-tile.nc-now')) tile.classList.remove('nc-now');
      if (key || album) root.querySelector(`.nc-tile[data-id="${CSS.escape(String(key || album))}"]`)?.classList.add('nc-now');
      const selector = key ? `,[data-act="play-entity"][data-id="${CSS.escape(key)}"]` : '';
      for (const button of root.querySelectorAll('[data-state]'+selector)) {
        const active=key && button.dataset.id===key;
        const label=active ? state==='playing' ? 'Пауза' : 'Продолжить' : 'Слушать';
        const card=button.closest('.nc-tile');
        const title=card?.querySelector('b').textContent;
        if (active) button.dataset.state=state;
        else delete button.dataset.state;
        card?.classList.toggle('nc-active',!!active);
        button.title=label;
        button.setAttribute('aria-label',card ? label+' · '+title : label);
        button.innerHTML=icon(active && state==='playing' ? 'pause' : 'play')+(card?'':label);
      }
      const artId = root.querySelector('.nc-display')?.dataset.id || root.dataset.id;
      root.classList.toggle('nc-spin',!!artId && artId===key && state==='playing');
    }
    for (const event of ['state','queue','track']) Player.events.addEventListener(event,update,{signal});
    root.addEventListener('click',event=>{
      const button=event.target.closest('[data-act="play-entity"]');
      if (button && Player.current && Player.source?.collectionKey===kind+':'+button.dataset.id) {
        event.stopPropagation();
        Player.toggle();
      }
    });
    return () => { previous=null; update(); };
  }
  function bindKeys(root,nav,grid) {
    root.addEventListener('keydown',event=>{
      if (event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return;
      const button = event.target.closest('button');
      if (!button) return;
      const tab = nav.contains(button);
      const tile = button.closest('.nc-tile');
      if (!tile && !tab) return;
      const entries=tab ? nav.querySelectorAll('button') : grid.children;
      const i=Array.prototype.indexOf.call(entries,tile || button);
      const columns=tab ? 1 : getComputedStyle(grid).gridTemplateColumns.split(' ').length;
      const targets={Home:0,End:entries.length-1,ArrowRight:i+1,ArrowLeft:i-1};
      if (!tab) Object.assign(targets,{ArrowUp:i-columns,ArrowDown:i+columns});
      if (!(event.key in targets)) return;
      event.preventDefault();
      event.stopPropagation();
      const entry=entries[Math.min(entries.length-1,Math.max(0,targets[event.key]))];
      if (tab) { entry.focus(); entry.click(); }
      else (entry.querySelector(`[data-act="${button.dataset.act}"]:enabled`) || entry.querySelector('.nc-go')).focus();
    });
  }
  function mount(view,params,kind,items,signal,normalize) {
    const playlist=kind==='playlist';
    const all=items.map(item=>{
      const artist=artistsText(item.artists);
      const type=String(item.type || '').toLowerCase();
      const group=playlist ? (App.isOwnPlaylist(item)?'own':'other')
        : ['ep','single','compilation'].includes(type) ? type : 'album';
      return {item,artist,group,text:normalize([item.title,artist,item.description].join(' '))};
    });
    const filters = [['all','Все'], ...(playlist ? [['own','Мои'],['other','Сохранённые']]
      : [['album','Альбомы'],['single','Синглы'],['ep','EP'],['compilation','Сборники']].filter(([type])=>type==='album'||type==='single'||all.some(r=>r.group===type)))];
    const sorts = [['','В коллекции'],['title','По названию'], ...(playlist ? [['tracks','Больше треков'],['duration','По длительности']]
      : [['artist','По исполнителю'],['date','Сначала новые']])];
    const sorters = {
      title:(a,b)=>compare.compare(a.item.title,b.item.title),
      artist:(a,b)=>compare.compare(a.artist,b.artist),
      tracks:(a,b)=>(b.item.trackCount||0)-(a.item.trackCount||0),
      duration:(a,b)=>(b.item.duration||0)-(a.item.duration||0),
      date:(a,b)=>compare.compare(b.item.date||'',a.item.date||''),
    };
    view.innerHTML=shell(playlist,items.length,filters,sorts);
    const root=view.querySelector('.nc');
    const find=selector=>root.querySelector(selector);
    const blank=find('.nc-empty');
    if (!all.length) return empty(blank,playlist,'none');
    const input=find('#ncFind'), select=find('#ncOrder'), nav=find('nav'), grid=find('.nc-grid');
    const feature=find('.nc-feature'), bill=find('.nc-bill'), controls=find('.nc-switch');
    const marker=nav.querySelector('i');
    input.value=params.query || '';
    select.value=sorts.some(([key])=>key===params.sort) ? params.sort : '';
    if (!filters.some(([key])=>key===params.group)) params.group='all';
    let shown=[],index=0,refresh;
    function align() {
      const active=nav.querySelector('[aria-current]');
      const width=active.offsetWidth, x=active.offsetLeft;
      positionTabMarker(marker, width, x);
    }
    function turn(step) {
      index=(index+step+shown.length)%shown.length;
      const {item}=shown[index];
      params.featureId=String(item.id);
      controls.hidden=shown.length<2;
      controls.querySelector(':scope > span').textContent=(index+1)+' / '+shown.length;
      bill.innerHTML=showcase(item,kind);
      const dir=step || 1;
      motion(find('.nc-copy'),[{opacity:0,translate:`${dir*16}px 0`},{opacity:1,translate:'none'}],340);
      motion(find('.nc-art'),[{opacity:0,transform:`translateX(${dir*40}px) rotate(${dir*9}deg) scale(.91)`},{opacity:1,transform:'none'}],550);
      if (step) refresh();
    }
    // При вводе сохраняем узлы на своих местах и не прерываем загрузку обложек.
    function syncCards(previous) {
      if (previous.length===shown.length && shown.every((row,i)=>row===previous[i])) return;
      if (!grid.childElementCount && shown.every(row=>!row.node)) {
        grid.innerHTML=shown.map(row=>tile(row.item,kind)).join('');
        shown.forEach((row,i)=>{row.node=grid.children[i];});
        return;
      }
      const keep=new Set(shown);
      for (const row of previous) if (!keep.has(row)) row.node.remove();
      let next=grid.firstElementChild;
      const template=document.createElement('template');
      for (const row of shown) {
        if (!row.node) {
          template.innerHTML=tile(row.item,kind);
          row.node=template.content.firstElementChild;
        }
        if (row.node===next) next=next.nextElementSibling;
        else grid.insertBefore(row.node,next);
      }
    }
    const entrances = new WeakMap();
    function render(searching=false) {
      const previous=shown;
      const rows=params.layout==='rows', words=normalize(input.value).split(' ').filter(Boolean);
      shown=all.filter(r=>(params.group==='all' || params.group===r.group) && words.every(w=>r.text.includes(w)));
      if (select.value) shown.sort(sorters[select.value]);
      root.classList.toggle('nc-rows',rows);
      for (const tab of nav.querySelectorAll('button')) {
        if (tab.dataset.group===params.group) tab.setAttribute('aria-current','page');
        else tab.removeAttribute('aria-current');
      }
      for (const b of root.querySelectorAll('[data-layout]')) b.setAttribute('aria-pressed',String((b.dataset.layout==='rows')===rows));
      feature.hidden=rows || !!words.length || !shown.length;
      if (!feature.hidden) {
        const source=Player.source?.collectionKey;
        const id=params.featureId || (source?.startsWith(kind+':') && source.slice(kind.length+1));
        index=Math.max(0,shown.findIndex(row=>String(row.item.id)===id));
        turn(0);
      } else bill.replaceChildren();
      blank.hidden=true;
      if (!shown.length) empty(blank,playlist,words.length ? 'query' : 'filter');
      find('.nc-status').textContent=`Показано ${shown.length} из ${all.length}`;
      find('h1 span').textContent=shown.length===all.length ? all.length : shown.length+' из '+all.length;
      syncCards(previous);
      grid.hidden=!shown.length;
      align();
      refresh?.();
      if (!searching && !calm()) shown.slice(0,12).forEach(({node},i)=>{
        entrances.get(node)?.cancel();
        entrances.set(node,node.animate([{opacity:.25,translate:'0 10px'},{opacity:1,translate:'none'}],
          {id:'nc-tile',duration:260,delay:Math.min(i*23,140),fill:'backwards',easing:'cubic-bezier(.2,.78,.2,1)'}));
      });
    }
    root.addEventListener('click',event=>{
      const b=event.target.closest('button');
      if (!b) return;
      const d=b.dataset;
      if (d.group===params.group || (d.layout && d.layout===(params.layout || 'grid'))) return;
      if (d.act==='open') {
        const tile=b.closest('.nc-tile');
        const from=(tile || bill).querySelector('.cover,.nc-front').getBoundingClientRect();
        navigation.set(App.route,{id:d.id,kind,from,time:performance.now()});
        params.focus=tile ? d.id : 'feature';
      } else if (d.turn) turn(Number(d.turn));
      else if (d.group || d.layout || 'clear' in d) {
        if ('clear' in d) {
          input.value=params.query='';
          params.group='all';
          input.focus();
        }
        if (d.group) params.group=d.group;
        if (d.layout) params.layout=d.layout;
        render();
      }
    });
    input.addEventListener('input',()=>{params.query=input.value;render(true);});
    select.addEventListener('change',()=>{params.sort=select.value;params.featureId=null;render();});
    bindKeys(root,nav,grid);
    render();
    refresh=watchPlayer(root,kind,signal);
    refresh();
    const observer=new ResizeObserver(align);
    observer.observe(nav);
    signal.addEventListener('abort',()=>observer.disconnect(),{once:true});
    if (params.focus) {
      const button=params.focus==='feature' ? find('.nc-title') : find(`.nc-go[data-id="${CSS.escape(params.focus)}"]`);
      button?.focus({preventScroll:true});
      delete params.focus;
    }
  }

  function detail(item,kind,tracks,listId,own,liked,genres=[]) {
    const playlist=kind==='playlist', id=esc(item.id);
    const type=[word(item,playlist),playlist?'':year(item.date)].filter(Boolean).join(' · ');
    const total=tracks.reduce((s,t)=>s+(t.duration || 0),0);
    const stats=[tracksWord(tracks.length),duration(total)].filter(Boolean).join(' · ');
    const desc=playlist ? item.description : genres.join(' · ');
    const edit=own && tracks.length>1 && Array.isArray(item.trackIds);
    const sorts=[['',playlist?'Как в плейлисте':'Как в альбоме'],['title','По названию'],['artist','По исполнителю']];
    if (playlist) sorts.push(['album','По альбому']);
    const disabled=tracks.length?'':'disabled';
    return `<div class="nc nc-detail" data-id="${id}">
      <div class="nc-scene" style="${paint(item,playlist)}">
        ${waves()}${sleeve(item,playlist,true)}
        <div class="nc-copy">
          <div class="nc-type">${icon(playlist?'playlist':'album')}${esc(type)}</div>
          <h1 title="${esc(item.title)}">${esc(item.title)}</h1>
          <div class="nc-subtitle">${playlist?'':artistsLinks(item.artists)}<span>${stats}</span></div>
          ${desc ? `<div class="nc-desc"><p>${esc(desc)}</p><button hidden aria-expanded="false">Ещё</button></div>` : ''}
          <div class="nc-buttons">
            <button class="nc-primary" aria-label="Слушать" data-act="play-list-all" data-list="${listId}" ${disabled}>${icon('play')}Слушать</button>
            <button class="nc-btn" data-act="shuffle-list" data-list="${listId}" title="Перемешать" aria-label="Перемешать" ${disabled}>${icon('shuffle')}</button>
            ${own?'':`<button class="nc-btn like-btn${liked?' liked':''}" data-act="like" data-type="${kind}" data-id="${id}" title="${liked?'Убрать из коллекции':'В коллекцию'}" aria-label="В коллекции" aria-pressed="${liked}">${icon(liked?'heartFill':'heart')}</button>`}
            ${playlist?'':`<button class="nc-btn" data-act="radio" data-type="RELEASE" data-id="${id}" data-title="${esc(item.title)}" title="Радио по альбому" aria-label="Радио по альбому">${icon('radio')}</button>`}
            ${menu(item,kind)}
          </div>
        </div>
      </div>
      ${tracks.length ? `<div class="nc-filter">
        ${search(kind+'Filter',playlist?'Найти в плейлисте':'Найти в альбоме')}
        <span id="ncHits" role="status"></span>
        ${order(kind+'Order',sorts)}
        ${edit?`<button class="nc-btn" id="editPlaylistOrder" title="Открыть весь плейлист в исходном порядке">${ico('rows')}Изменить порядок</button>`:''}
      </div>`:''}
    </div>`;
  }
  function enter(view,kind,signal,invalidate) {
    const root=view.querySelector('.nc-detail');
    const before=App.history.at(-1), origin=navigation.get(before);
    const artwork=root.querySelector('.nc-art');
    if (origin && origin.kind===kind && origin.id===root.dataset.id && performance.now()-origin.time<3000 && !calm()) {
      const now=artwork.getBoundingClientRect(), from=origin.from;
      navigation.delete(before);
      const x=from.left-now.left+(from.width-now.width)/2, y=from.top-now.top+(from.height-now.height)/2;
      motion(artwork,[{transform:`translate(${x}px,${y}px) scale(${from.width/now.width})`,opacity:.5},{transform:'none',opacity:1}],470);
    } else motion(artwork,[{transform:'translateX(-20px) rotate(-5deg)',opacity:0},{transform:'none',opacity:1}],400);
    motion(root.querySelector('.nc-copy'),[{opacity:0,translate:'16px 0'},{opacity:1,translate:'none'}],350,55);
    watchPlayer(root,kind,signal)();
    const text=root.querySelector('.nc-desc p');
    if (text) {
      const button=text.nextElementSibling;
      const sync=()=>{
        button.hidden=!text.classList.contains('expanded') && text.scrollHeight<=text.clientHeight+1;
        invalidate();
      };
      button.addEventListener('click',()=>{
        const open=text.classList.toggle('expanded');
        button.textContent=open ? 'Свернуть' : 'Ещё';
        button.setAttribute('aria-expanded',String(open));
        sync();
      });
      const observer=new ResizeObserver(sync);
      observer.observe(text);
      signal.addEventListener('abort',()=>observer.disconnect(),{once:true});
      sync();
    }
  }

  return {mount,detail,enter,search,order,duration,waves,calm};
})();
