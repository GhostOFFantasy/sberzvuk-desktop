'use strict';
// Личная библиотека. Один список для очереди, фильтров и множественного выделения.
window.TrackPages = (() => {
  const {search,order,duration,waves} = CollectionPages;
  const periods = [['','Все'],['1','Сегодня'],['2','Вчера'],['7','7 дней'],['30','30 дней']];
  const sorts = [['','Как в коллекции'],['title','По названию'],['artist','По исполнителю'],['album','По альбому'],['short','Сначала короткие'],['long','Сначала длинные']];
  const artistId = artist => String(artist?.id ?? artist?.title ?? '');
  const albumId = track => String(track.release?.id ?? track.release?.title ?? '');
  const artistCount = tracks => {
    const ids=new Set();
    for (const t of tracks) for (const a of t.artists || []) if (artistId(a)) ids.add(artistId(a));
    return ids.size;
  };
  const dateLabel = new Intl.DateTimeFormat('ru',{day:'numeric',month:'short'});
  const monthLabel = new Intl.DateTimeFormat('ru',{day:'numeric',month:'long'});
  const fullLabel = new Intl.DateTimeFormat('ru',{day:'numeric',month:'long',year:'numeric'});
  const clock = new Intl.DateTimeFormat('ru',{hour:'2-digit',minute:'2-digit'});
  // Календарные дни в часовом поясе пользователя. Переход через полночь не всегда равен 24 часам.
  function dayAt(value,offset=0) {
    if (value==null || value==='') return null;
    const d=new Date(value);
    return Number.isFinite(+d) ? +new Date(d.getFullYear(),d.getMonth(),d.getDate()+offset) : null;
  }
  function dayLabel(day) {
    if (day==null) return 'Дата неизвестна';
    const now=Date.now();
    if (day===dayAt(now)) return 'Сегодня';
    if (day===dayAt(now,-1)) return 'Вчера';
    return (new Date(day).getFullYear()===new Date(now).getFullYear() ? monthLabel : fullLabel).format(day);
  }
  const timeLabel = value => dayAt(value)==null ? '—' : clock.format(new Date(value));
  const listens = n => n+' '+plural(n,'прослушивание','прослушивания','прослушиваний');

  // Кассета рисуется один раз. Обе катушки вращаются только у активной очереди.
  function cassette() {
    const reel = x => `<g transform="translate(${x} 88)">
      <circle r="20" fill="#1e132f" stroke="#f7cdff" stroke-width="1.8"/>
      <g class="nt-reel"><circle r="14" fill="none" stroke="#d593c6" stroke-width="5"/>
      ${Array.from({length:6},(_,i)=>`<path d="M-3 -14H3V-8H-3Z" transform="rotate(${i*60})" fill="#ffe0ee"/>`).join('')}</g></g>`;
    return `<svg class="nt-tape" aria-hidden="true" viewBox="0 0 300 186" fill="none">
      <defs>
        <linearGradient id="ntCase" x1="0" x2=".86" y1=".12" y2=".96">
          <stop stop-color="#ffc3eb"/><stop offset=".16" stop-color="#d65896"/><stop offset=".58" stop-color="#823584"/><stop offset="1" stop-color="#4b389e"/>
        </linearGradient>
        <linearGradient id="ntPaper" x1="0" x2="1" y1="0" y2=".5">
          <stop stop-color="#fff4d9"/><stop offset=".63" stop-color="#ffc4dd"/><stop offset="1" stop-color="#decffb"/>
        </linearGradient>
        <linearGradient id="ntGlass" x1="0" y1=".3" x2="1" y2=".66">
          <stop stop-color="white" stop-opacity=".03"/><stop offset=".36" stop-color="white" stop-opacity=".2"/><stop offset=".37" stop-color="white" stop-opacity="0"/>
          <stop offset=".69" stop-color="white" stop-opacity="0"/><stop offset=".7" stop-color="white" stop-opacity=".08"/><stop offset="1" stop-color="white" stop-opacity="0"/>
        </linearGradient>
        <clipPath id="ntWindow"><rect x="110" y="74" width="80" height="28" rx="5"/></clipPath>
      </defs>
      <rect x="2" y="6" width="296" height="178" rx="15" fill="#311d5c" stroke="#ecabff" stroke-opacity=".58"/>
      <rect x="2" y="2" width="296" height="176" rx="14" fill="url(#ntCase)" stroke="#ffd5fa" stroke-width="2"/>
      <rect x="8" y="8" width="284" height="164" rx="10" stroke="#361035" stroke-opacity=".54"/>
      <rect x="21" y="17" width="258" height="117" rx="9" fill="url(#ntPaper)"/>
      <path d="M21 65H279V114H21Z" fill="#6e2969"/>
      <path d="M21 70H279M21 108H279" stroke="#ff91b7" stroke-width="5"/>
      <path d="M21 80H279M21 99H279" stroke="#ffca95" stroke-width="5"/>
      <rect x="32" y="27" width="28" height="28" rx="6" fill="#d74271"/>
      <path d="M46 50L37.8 41C32 33 42 29 46 36C50 29 60 33 54.2 41Z" fill="#fff0df"/>
      <text x="72" y="45" font-size="15" font-weight="800" letter-spacing="2.2" fill="#462044">ZVUK NOVA</text>
      <path d="M72 51H266M194 37H265" stroke="#642849" stroke-width="1.5"/>
      <rect x="43" y="58" width="214" height="60" rx="30" fill="#331b4e" stroke="#ffe2ed" stroke-width="2"/>
      <rect x="49" y="64" width="202" height="48" rx="24" stroke="#965992"/>
      <g clip-path="url(#ntWindow)"><rect x="110" y="74" width="80" height="28" fill="#e696cd"/>
        <circle cx="74" cy="88" r="64" fill="#301c3f"/><circle cx="226" cy="88" r="58" fill="#301c3f"/>
        <path d="M110 78H190" stroke="#f7dafe" stroke-opacity=".36" stroke-width="5"/></g>
      <rect x="110" y="74" width="80" height="28" rx="5" stroke="#fdbcd8"/>
      ${reel(74)}${reel(226)}
      <path d="M116 106H184" stroke="#fad6ed" stroke-width="3" stroke-dasharray="1 4"/>
      <path d="M45 177L54 144Q55 139 61 139H239Q245 139 246 144L255 177Z" fill="#381b5b" fill-opacity=".45" stroke="#f5b2ef" stroke-opacity=".56"/>
      <path d="M27 142H44M27 148H44M27 154H44M256 142H273M256 148H273M256 154H273" stroke="#391847" stroke-opacity=".65" stroke-width="2"/>
      ${[78,111,189,222].map(x=>`<circle cx="${x}" cy="${x===78||x===222?164:158}" r="6" stroke="#d29ad7" fill="#23153b"/>`).join('')}
      ${[[15,15],[285,15],[15,165],[285,165],[150,151]].map(([x,y])=>`<g transform="translate(${x} ${y})"><circle r="4.1" fill="#2c183e" stroke="#f1bbdd"/><path d="M0 -2.5V2.5M-2.5 0H2.5" stroke="#f4d7ee"/></g>`).join('')}
      <rect x="3" y="3" width="294" height="174" rx="14" fill="url(#ntGlass)"/>
    </svg>`;
  }
  function select(id,label,mark,values) {
    return `<label class="nc-sort nt-choose">${icon(mark)}<select id="${id}" aria-label="${label}">
      ${values.map(([key,text])=>`<option value="${esc(key)}">${esc(text)}</option>`).join('')}
    </select>${icon('chevronDown')}</label>`;
  }
  function choices(tracks,artist) {
    const entries=new Map();
    for (const t of tracks) {
      if (artist) {
        for (const a of t.artists || []) if (artistId(a) && a.title) entries.set(artistId(a),a.title);
      } else if (albumId(t) && t.release.title) entries.set(albumId(t),t.release.title);
    }
    const collator=new Intl.Collator('ru',{sensitivity:'base',numeric:true});
    return [['',artist?'Все исполнители':'Все альбомы'], ...Array.from(entries).sort((a,b)=>collator.compare(a[1],b[1]))];
  }
  function tools(tracks,history) {
    if (history) return `<div class="nc-tools nt-period">
      <nav aria-label="Период истории">${periods.map(([v,label])=>`<button data-range="${v}">${label}</button>`).join('')}<i></i></nav>
      ${select('historyRange','Период истории','clock',periods)}
      <button class="nt-day" hidden></button>
      <button class="nt-unique" id="historyUnique" aria-pressed="false" title="Оставить последнее прослушивание каждого трека"><span></span>Без повторов</button>
    </div>`;
    return `<div class="nc-tools nt-filters">
      ${select('likedArtist','Исполнитель','mic',choices(tracks,true))}
      ${select('likedAlbum','Альбом','album',[])}
      <button data-reset class="nt-reset" title="Сбросить фильтры" aria-label="Сбросить фильтры" hidden>${icon('close')}</button>
      ${order('likedOrder',sorts)}
    </div>`;
  }
  function shell(tracks,history) {
    const kind=history?'history':'liked';
    const title=history?'История прослушиваний':'Любимые треки';
    const scope=tracks.length+' '+plural(tracks.length,'запись','записи','записей');
    const chart=`<section class="nt-chart" aria-label="Прослушивания по дням">
      <div class="nt-axis"><span title="График по последним записям в истории">${tracks.length===100?'Последние ':''}${scope}</span><button data-page-turn="-1" aria-label="Более ранние даты">${icon('chevronLeft')}</button>
      <b></b><button data-page-turn="1" aria-label="Более поздние даты">${icon('chevronRight')}</button></div>
      <div class="nt-bars"></div></section>`;
    return `<div class="nc nt-panel ${history?'nt-history':'nt-liked'}">
      <header class="nc-top"><h1 class="page-title">${title}</h1>${search(kind+'Filter',history?'Найти в истории':'Найти в любимых')}</header>
      <div class="nc-scene">
        ${history?chart:waves()+cassette()}
        <div class="nc-copy">
          <h2 id="${kind}Meta" role="status"></h2>
          <div class="nt-sub"></div>
          <div class="nc-buttons">
            <button class="nc-primary" id="${kind}Play" data-act="play-list-all">${icon('play')}Слушать</button>
            <button class="nc-btn nt-restart" data-act="play-list-all" title="Слушать с начала списка" aria-label="Слушать с начала списка" hidden>${icon('refresh')}</button>
            <button class="nc-btn nt-shuffle" id="${kind}Shuffle" data-act="shuffle-list" aria-label="Перемешать" title="Перемешать">${icon('shuffle')}Перемешать</button>
          </div>
        </div>
      </div>${tools(tracks,history)}
    </div><div id="${history?'historyResults':'likedList'}" class="nt-results"></div>`;
  }

  function timeline(panel,tracks,params,refresh,signal,pager) {
    const nav=panel.querySelector('nav'), range=panel.querySelector('#historyRange');
    const unique=panel.querySelector('#historyUnique'), chip=panel.querySelector('.nt-day');
    const chart=panel.querySelector('.nt-chart'), bars=chart.querySelector('.nt-bars');
    const counts=new Map();
    const pages=[];
    let page=0, oldest;
    function rebuild() {
      counts.clear();
      pages.length=0;
      for (const track of tracks) {
        const day=dayAt(track.playedAt);
        if (day!=null) counts.set(day,(counts.get(day)||0)+1);
      }
      const dates=[...counts.keys()].sort((a,b)=>b-a);
      oldest=dates.at(-1);
      for (const day of dates) {
        if (!pages.length || day<pages.at(-1)[0]) pages.push(Array.from({length:14},(_,i)=>dayAt(day,i-13)));
      }
      chart.hidden=!pages.length;
      chart.querySelector('.nt-axis span').textContent='Загружено: '+tracks.length;
      if (!counts.has(params.day) && !pager?.more) delete params.day;
      if (!periods.some(([p])=>p===params.period)) params.period='';
      page=params.day!=null?Math.max(0,pages.findIndex(days=>days.includes(params.day))):Math.min(page,Math.max(0,pages.length-1));
      draw();
      sync();
    }
    const align=()=>{
      const active=nav.querySelector('[aria-current]'), line=nav.querySelector('i');
      line.hidden=!active;
      if (!active) return;
      const width=active.offsetWidth, x=active.offsetLeft;
      positionTabMarker(line, width, x);
    };
    function sync() {
      const selected=params.day!=null;
      chip.hidden=!selected;
      if (selected) {
        chip.innerHTML=esc(dayLabel(params.day))+icon('close');
        chip.setAttribute('aria-label','Снять фильтр за '+fullLabel.format(params.day));
      }
      range.value=params.period;
      unique.setAttribute('aria-pressed',String(!!params.unique));
      for (const b of nav.querySelectorAll('button')) {
        if (!selected && b.dataset.range===params.period) b.setAttribute('aria-current','page');
        else b.removeAttribute('aria-current');
      }
      for (const b of bars.children) b.setAttribute('aria-pressed',String(+b.dataset.day===params.day));
      align();
    }
    function draw() {
      const days=pages[page];
      if (!days) return;
      chart.querySelector('.nt-axis b').textContent=dateLabel.format(days[0])+' — '+dateLabel.format(days.at(-1));
      chart.querySelector('[data-page-turn="-1"]').disabled=page>=pages.length-1;
      chart.querySelector('[data-page-turn="1"]').disabled=page===0;
      const max=Math.max(...days.map(d=>counts.get(d)||0));
      bars.innerHTML=days.map((day,i)=>{
        const n=counts.get(day)||0;
        const missing = pager?.more && day<oldest;
        const partial = pager?.more && day===oldest;
        const label=fullLabel.format(day)+' · '+(missing?'не загружено':(partial?'не менее ':'')+listens(n));
        return `<button style="--level:${n ? 10+90*n/max : 0}%;--delay:${i*21}ms" data-day="${day}" title="${label}" aria-label="${label}" ${n?'':'disabled'}>
          <span>${missing?'…':partial?n+'+':n||''}</span><i></i><small>${new Date(day).getDate()}</small></button>`;
      }).join('');
    }
    function period(value) {
      params.period=value;
      delete params.day;
      sync();
      refresh();
      if (value) void fetchEarlier(false);
    }
    nav.addEventListener('click',e=>{
      const button=e.target.closest('[data-range]');
      if (button) period(button.dataset.range);
    });
    nav.addEventListener('keydown',e=>{
      if (!['ArrowRight','ArrowLeft','Home','End'].includes(e.key) || e.ctrlKey || e.altKey || e.shiftKey) return;
      e.preventDefault();
      const buttons=Array.from(nav.querySelectorAll('button'));
      const i=buttons.indexOf(e.target)+(e.key==='ArrowLeft'?-1:1);
      const next=e.key==='Home'?buttons[0]:e.key==='End'?buttons.at(-1):buttons[(i+buttons.length)%buttons.length];
      next.focus();
      next.click();
    });
    range.addEventListener('change',()=>period(range.value));
    unique.addEventListener('click',()=>{params.unique=!params.unique;sync();refresh();});
    chip.addEventListener('click',()=>{
      period('');
      (range.offsetWidth?range:nav.querySelector('button')).focus({preventScroll:true});
    });
    chart.addEventListener('click',e=>{
      const button=e.target.closest('button');
      if (!button || button.disabled) return;
      if (button.dataset.pageTurn) {
        page-=Number(button.dataset.pageTurn);
        draw();
        sync();
      } else {
        const day=Number(button.dataset.day);
        if (params.day===day) return period('');
        params.day=day;
        params.period='';
        sync();
        refresh();
        void fetchEarlier(false);
      }
    });
    const scope=document.createElement('div');
    scope.className='nt-scope';
    scope.innerHTML='<span role="status"></span><button type="button" class="nd-link">Загрузить ещё</button>';
    panel.appendChild(scope);
    const more=scope.querySelector('button'), status=scope.querySelector('span');
    const chartToggle=document.createElement('button');
    chartToggle.type='button';
    chartToggle.className='nt-chart-toggle';
    chart.id='historyChart';
    chartToggle.setAttribute('aria-controls',chart.id);
    chartToggle.setAttribute('aria-expanded','false');
    chartToggle.textContent='График';
    chartToggle.addEventListener('click',()=>{
      const shown=panel.classList.toggle('nt-show-chart');
      chartToggle.setAttribute('aria-expanded',String(shown));
      chartToggle.textContent=shown?'Скрыть график':'График';
      refresh();
    });
    scope.insertBefore(chartToggle,more);
    let busy=false, failed=false;
    const needed=()=>{
      const since=params.day ?? (params.period ? dayAt(Date.now(),1-Number(params.period)) : null);
      return !!pager?.more && since!=null && (oldest==null || oldest>=since);
    };
    function report() {
      const days=Array.from(counts.keys());
      chartToggle.hidden=!days.length;
      const range=days.length?dateLabel.format(oldest)+' — '+dateLabel.format(days[0]):'Нет дат';
      const text=failed?'Ошибка загрузки':busy?'Загружаем историю…':needed()?'Период загружен частично':pager?.more?'Загружено':'Доступная история';
      status.textContent=text+' · '+range;
      more.disabled=busy;
      more.hidden=!pager?.more;
      more.textContent=failed?'Повторить':busy?'Загрузка…':'Загрузить ещё';
    }
    async function fetchEarlier(manual) {
      if (busy || !pager?.more || (!manual && !needed())) return;
      busy=true; failed=false;
      report();
      try {
        // Один клик — одна страница. Для периода догружаем до его начала,
        // оставляя ручное продолжение после длинной серии запросов.
        for (let i=0;i<12 && pager.more;i++) {
          await pager.next();
          if (signal.aborted || !panel.isConnected) return;
          const tail=tracks.at(-1);
          oldest=dayAt(tail?.playedAt);
          if (manual || !needed()) break;
        }
      } catch {
        failed=true;
      } finally {
        busy=false;
        if (!signal.aborted && panel.isConnected) {
          rebuild(); refresh(); report();
          if (more.hidden && document.activeElement===more) range.focus();
        }
      }
    }
    more.addEventListener('click',()=>fetchEarlier(true));
    rebuild();
    report();
    const resize=new ResizeObserver(align);
    resize.observe(nav);
    signal.addEventListener('abort',()=>resize.disconnect(),{once:true});
    return {reset(){params.unique=false;period('');},report, load:()=>fetchEarlier(false)};
  }

  function historyMatches(tracks,params) {
    const days=Number(params.period), now=Date.now();
    const from=dayAt(now,1-days), until=dayAt(now,days===2?0:1);
    const seen=new Set();
    return tracks.filter(t=>{
      const d=dayAt(t.playedAt);
      if (params.day!=null && d!==params.day) return false;
      if (days && (d==null || d<from || d>=until)) return false;
      if (params.unique) {
        const id=String(t.id);
        if (seen.has(id)) return false;
        seen.add(id);
      }
      return true;
    });
  }
  function watchPlayer(panel,signal,getKey) {
    const play=panel.querySelector('.nc-primary');
    const observer=new IntersectionObserver(([entry])=>panel.classList.toggle('nt-visible',entry.isIntersecting));
    observer.observe(panel.querySelector('.nc-scene'));
    signal.addEventListener('abort',()=>observer.disconnect(),{once:true});
    const restart=panel.querySelector('.nt-restart');
    const active=()=>Player.current && Player.source?.trackPageKey===getKey();
    function sync() {
      const current=active(), playing=current && Player.playing;
      const label=current ? playing?'Пауза':'Продолжить' : 'Слушать';
      panel.classList.toggle('nt-playing',!!playing);
      restart.hidden=!current;
      if (play.title===label) return;
      play.title=label;
      play.innerHTML=icon(playing?'pause':'play')+label;
    }
    for (const event of ['track','state','queue']) Player.events.addEventListener(event,sync,{signal});
    play.addEventListener('click',event=>{
      if (!active()) return;
      event.stopPropagation();
      Player.toggle();
    });
    return sync;
  }

  // Только первый переход из восстановленной очереди. Последующие открытия
  // из боковой панели не должны навязывать уже сброшенные фильтры.
  function restoreFilters(params,history) {
    const source=Player.source;
    if (!source?.restoreFilters) return;
    let saved;
    try { saved=JSON.parse(source.trackPageKey); } catch {return;}
    if (!Array.isArray(saved) || saved[0] !== (history?'history':'liked')) return;
    source.restoreFilters=false;
    const names=history ? ['historyText','period','day','unique'] : ['filter','artistId','albumId','order'];
    if (names.some(k=>Object.hasOwn(params,k))) return;
    names.forEach((name,i)=>{
      const value=saved[i+1];
      if (value==='' || value==null) return;
      if (name==='day' ? Number.isFinite(value) : name==='unique' ? value===true : typeof value==='string') params[name]=value;
    });
  }

  function mount(view,params,tracks,history,filter,signal,render,pager) {
    restoreFilters(params,history);
    view.innerHTML=shell(tracks,history);
    const panel=view.querySelector('.nt-panel');
    const results=view.querySelector('.nt-results');
    const input=panel.querySelector('input');
    const sizeSearch=new ResizeObserver(([entry])=>{
      input.placeholder=entry.contentRect.width<122?'Фильтр':input.getAttribute('aria-label');
    });
    sizeSearch.observe(input);
    signal.addEventListener('abort',()=>sizeSearch.disconnect(),{once:true});
    const meta=panel.querySelector('h2'), sub=panel.querySelector('.nt-sub');
    const reset=panel.querySelector('.nt-reset');
    const query=history?'historyText':'filter';
    const controls=history ? [] : [['likedArtist','artistId'],['likedAlbum','albumId'],['likedOrder','order']];
    const dates=history && timeline(panel,tracks,params,refresh,signal,pager);
    const state=history?['period','day','unique']:controls.map(([,name])=>name);
    let key;
    const sync=watchPlayer(panel,signal,()=>key);
    function refresh() {
      if (history) dates.report();
      const text=input.value.trim();
      const field=history ? '' : params.order;
      let matched=filter(tracks,text,['short','long'].includes(field) ? '' : field);
      if (history) matched=historyMatches(matched,params);
      else {
        if (params.artistId) matched=matched.filter(t=>t.artists?.some(a=>artistId(a)===params.artistId));
        if (params.albumId) matched=matched.filter(t=>albumId(t)===params.albumId);
        if (field==='short' || field==='long') matched.sort((a,b)=>(field==='short'?1:-1)*((a.duration||0)-(b.duration||0)));
        reset.hidden=!(text || params.artistId || params.albumId || field);
      }
      const n=matched.length;
      key=JSON.stringify([history?'history':'liked',text,...state.map(name=>params[name]||'')]);
      const listId=render(results,matched,key);
      for (const b of panel.querySelectorAll('.nc-buttons button')) {
        b.dataset.list=listId;
        b.disabled=!n;
      }
      if (history) {
        const unique=new Set(matched.map(t=>String(t.id))).size;
        meta.textContent=params.unique ? tracksWord(n) : listens(n);
        const label=unique===1 ? '1 трек' : unique+' '+plural(unique,'разный трек','разных трека','разных треков');
        sub.innerHTML=icon('album')+esc(params.unique ? 'По одному прослушиванию' : label);
      } else {
        const total=matched.reduce((sum,t)=>sum+Number(t.duration||0),0);
        const artists=artistCount(matched);
        meta.textContent=tracksWord(n);
        sub.innerHTML=(total ? icon('clock')+esc(duration(total)) : '')+
          (artists ? icon('mic')+artists+' '+plural(artists,'исполнитель','исполнителя','исполнителей') : '');
      }
      if (!n) {
        sub.textContent='Попробуйте изменить фильтры';
        const empty=results.querySelector('.liked-filter-empty');
        empty.innerHTML=icon('search')+'<span>Ничего не найдено</span><button class="btn" data-clear>Сбросить фильтры</button>';
      }
      sync();
    }
    // При выборе исполнителя в списке альбомов остаются только его релизы.
    function updateAlbums() {
      const albums=panel.querySelector('#likedAlbum');
      const selected=params.artistId ? tracks.filter(t=>t.artists?.some(a=>artistId(a)===params.artistId)) : tracks;
      const values=choices(selected,false);
      albums.innerHTML=values.map(([id,title])=>`<option value="${esc(id)}">${esc(title)}</option>`).join('');
      if (!values.some(([id])=>id===params.albumId)) params.albumId='';
      albums.value=params.albumId;
      albums.title=albums.selectedOptions[0].text;
      albums.parentElement.classList.toggle('nt-picked',!!albums.value);
    }
    function clear() {
      input.value=params[query]='';
      for (const [id,name] of controls) {
        const el=panel.querySelector('#'+id);
        el.value=params[name]='';
        el.parentElement.classList.remove('nt-picked');
        el.title=el.selectedOptions[0].text;
      }
      if (history) dates.reset();
      else { updateAlbums(); refresh(); }
      input.focus();
    }
    input.value=params[query]||'';
    input.addEventListener('input',()=>{params[query]=input.value;refresh();});
    for (const [id,name] of controls) {
      const el=panel.querySelector('#'+id);
      el.value=params[name]||'';
      if (el.selectedIndex<0) el.selectedIndex=0;
      const update=()=>{
        params[name]=el.value;
        if (id==='likedArtist') updateAlbums();
        el.title=el.selectedOptions[0].text;
        el.parentElement.classList.toggle('nt-picked',!!el.value);
      };
      update();
      el.addEventListener('change',()=>{update();refresh();});
    }
    reset?.addEventListener('click',clear);
    results.addEventListener('click',e=>{if (e.target.closest('[data-clear]')) clear();});
    refresh();
    if (history) void dates.load();
  }

  return {mount,dayAt,dayLabel,timeLabel};
})();
