'use strict';
window.NovaHome = (() => {
  const {unique,order,alternate,daily,dayKey,week,seed,timed} = HomeMixes;
  const id = item => String(item?.id ?? '');
  const motion = () => !document.body.matches('.reduce-motion,.perf-eco,.win-hidden') &&
    !matchMedia('(prefers-reduced-motion: reduce)').matches;
  const pin = '<span class="i"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m15 3 6 6-3 1-4 5-.5 4-8.5-8.5 4-.5 5-4Z"/><path d="M9 15 3 21"/></svg></span>';
  const labels = {recent:'Недавние', pins:'Закреплённые', next:'Дальше'};
  const layout = {week:'Моя неделя', tools:'Быстрые действия', rack:'Моя полка', picks:'Плейлисты для вас',
    releases:'Рекомендуемые релизы',artists:'Любимые исполнители',chart:'Сейчас популярно'};
  const art = ['Микс дня','Ещё раз','Открытия','Из любимых'];
  const artwork = index => {
    const {skin,gallery}=document.body.dataset;
    if(skin==='liquid')return 'assets/themes/crystal-'+index+'.jpg';
    if(skin==='miku'){
      if(gallery==='miku')return 'assets/themes/gallery/'+['1ppld1','e7dp7l','0p9zxj','gpj1pl'][index]+'.jpg';
      if(!index)return 'assets/themes/miku.jpg';
    }
    return 'assets/home/'+index+'.jpg';
  };
  const dateText = d => d.toLocaleDateString('ru-RU',{day:'numeric',month:'long'});
  const trackIds = list => list.map(id);
  const initials = s => Array.from(s||'♪')[0];
  const mini = (name,title,sub,extra='') => `<div class="hh-tool hh-${name}">
    <button class="hh-action" ${extra || 'data-tool="'+name+'"'}>
      <span class="hh-figure" aria-hidden="true">${Array.from({length:6},()=>'<i></i>').join('')}</span>
      <span class="hh-lines"><b>${title}</b><small>${sub}</small></span>
    </button>${name==='wave'?'<button class="hh-flow-link" data-act="nav" data-view="wave" aria-label="Выбрать поток" title="Выбрать поток">'+icon('chevronRight')+'</button>':''}</div>`;
  const nextButton = (dir,title) => `<button data-turn="${dir}" title="${title}" aria-label="${title}">${icon(dir>0?'chevronRight':'chevronLeft')}</button>`;

  function scaffold() {
    return `<main class="hh">
      <header class="hh-head"><h1></h1>
        <button data-tool="extras" title="Музыкальные подборки и сессии" aria-label="Подборки">${icon("sparkle")}<span>Подборки</span></button>
        <button data-tool="layout" title="Настроить главную" aria-label="Настроить главную">${icon('layout')}<span>Настроить</span></button>
      </header>
      <div class="hh-lead">
        <section class="hh-deck" aria-label="Подборки" aria-roledescription="Карусель" tabindex="0">
          <div class="hh-poster" data-color="0">
            <img class="hh-object" draggable="false" alt="" src="${artwork(0)}">
            <div class="hh-etch" aria-hidden="true"></div>
            <div class="hh-description" aria-live="polite">
              <small></small><h2>Микс дня</h2><p></p>
            </div>
            <div class="hh-commands">
              <button data-hero="play" disabled>${icon('play')}Слушать</button>
              <button data-hero="list" aria-label="Показать треки" title="Показать треки" disabled>${icon('queue')}<span></span></button>
            </div>
          </div>
          <div class="hh-pages">${art.map((title,i)=>`<button data-page-no="${i}" aria-label="${title}"><i></i></button>`).join('')}</div>
          <div class="hh-nav">${nextButton(-1,'Предыдущий микс')}${nextButton(1,'Следующий микс')}</div>
        </section>
        <section class="hh-week" data-section="week" aria-label="Последние семь дней">
          <div class="hh-week-top"><h2>Моя неделя</h2><button data-act="nav" data-view="recap" title="Итоги года" aria-label="Итоги года">${icon('recap')}</button></div>
          <div class="hh-metric"></div>
          <div class="hh-bars"></div><div class="hh-best"></div>
        </section>
      </div>
      <section class="hh-tools" data-section="tools" aria-label="Быстрые действия">
        ${mini('wave','Мой поток','<span data-flow-summary></span>','data-act="wave-toggle"')}
        ${mini('timer','По времени','От 5 до 90 мин')}
        ${mini('duet','Дуэт','Два артиста')}
        ${mini('related','Похожие','По треку')}
        ${mini('dice','Наугад','Перемешать')}
      </section>
      <section class="hh-rack" data-section="rack">
        <div class="hh-rack-head"><h2>Моя полка</h2>
          <div class="hh-tabs" role="group" aria-label="На полке">${Object.entries(labels).map(([k,v])=>`<button data-tab-key="${k}">${k==='pins'?pin:''}${v}</button>`).join('')}</div>
          <button data-rack-all>Все ${icon('chevronRight')}</button>
        </div>
        <div class="hh-grid"></div>
      </section>
      ${['picks','releases','artists','chart'].map(k=>`<div class="hh-feed" data-section="${k}"></div>`).join('')}
      <dialog class="hh-dialog" aria-labelledby="hh-d-title"></dialog>
    </main>`;
  }

  // Horizontal pointer movement previews the destination. A vertical gesture belongs to the page.
  function swipe(deck, turn, signal) {
    const poster=deck.querySelector('.hh-poster');
    let drag,under;
    deck.addEventListener('keydown',e=>{
      if(!['ArrowLeft','ArrowRight'].includes(e.key)||e.ctrlKey||e.altKey||e.metaKey)return;
      e.preventDefault();e.stopPropagation();
      turn(e.key==='ArrowRight'?1:-1);
    },{signal});
    deck.addEventListener('pointerdown',e=>{
      if(e.button!==0||!e.isPrimary||e.target.closest('button'))return;
      drag={x:e.clientX,y:e.clientY,id:e.pointerId,t:performance.now()};
      deck.setPointerCapture(e.pointerId);
    },{signal});
    deck.addEventListener('pointermove',e=>{
      if(drag?.id!==e.pointerId)return;
      const dx=e.clientX-drag.x;
      if(!drag.started&&Math.abs(dx)<9)return;
      if(!drag.started&&Math.abs(e.clientY-drag.y)>Math.abs(dx))return finish(e,false);
      drag.started=true;
      if(motion()){
        const next=(Number(poster.dataset.color)+(dx<0?1:art.length-1))%art.length;
        if(!under){
          under=document.createElement('div');
          under.className='hh-poster hh-under';
          under.setAttribute('aria-hidden','true');
          under.innerHTML='<img class="hh-object" draggable="false" alt=""><div class="hh-etch"></div>';
          deck.prepend(under);
        }
        if(under.dataset.color!==String(next)){
          under.dataset.color=next;
          under.firstElementChild.src=artwork(next);
        }
        const travel=Math.min(1,Math.abs(dx)/deck.clientWidth);
        under.style.transform=`scale(${.91+travel*.09})`;
        poster.style.transform=`translateX(${dx*.72}px) rotate(${dx*.009}deg)`;
      }
    },{signal});
    function finish(e,commit) {
      if(drag?.id!==e.pointerId)return;
      const dx=e.clientX-drag.x;
      const moved=drag.started && (Math.abs(dx)>Math.min(96,deck.clientWidth*.15) ||
        (Math.abs(dx)>32 && Math.abs(dx)/(performance.now()-drag.t)>.55));
      const from=poster.style.transform;
      drag=null;
      under?.remove();under=null;
      if(deck.hasPointerCapture(e.pointerId))deck.releasePointerCapture(e.pointerId);
      poster.style.removeProperty('transform');
      if(commit&&moved)turn(dx<0?1:-1);
      else if(from&&motion())poster.animate([{transform:from},{transform:'none'}],{duration:195,easing:'ease-out'});
    }
    deck.addEventListener('pointerup',e=>finish(e,true),{signal});
    for(const ev of ['pointercancel','lostpointercapture'])deck.addEventListener(ev,e=>finish(e,false),{signal});
  }

  async function mount(view,{signal,greeting,loadChart,releaseCard,artistCard,imagesHidden,onVisible}) {
    const owner=String(App.profile?.id||'');
    const alive=()=>!signal.aborted&&view.isConnected&&String(App.profile?.id||'')===owner;
    const key='zg.home.v1.'+owner;
    const today=new Date(),date=dayKey(today),accountDay=owner+'/'+date;
    const persistent=!!owner&&!App.demo;
    let saved={};
    try{if(persistent)saved=JSON.parse(localStorage.getItem(key))||{}}catch{}
    const hidden=new Set(Array.isArray(saved.hidden)?saved.hidden.filter(k=>Object.hasOwn(layout,k)):[]);
    let pinned=Array.isArray(saved.pins)?[...new Set(saved.pins.filter(x=>/^\d{1,24}$/.test(x)))].slice(0,40):[];
    const movable=Object.keys(layout).filter(k=>k!=='week');
    let arrangement=[...new Set([...(Array.isArray(saved.order)?saved.order:[]),...movable])].filter(k=>movable.includes(k));
    function persist(){
      if(!persistent||!alive())return;
      try{localStorage.setItem(key,JSON.stringify({pins:pinned,hidden:[...hidden],order:arrangement}))}
      catch{toast('Не удалось сохранить настройки главной',{error:true})}
    }
    view.innerHTML=scaffold();
    const root=view.querySelector('.hh'),one=s=>root.querySelector(s),all=s=>[...root.querySelectorAll(s)];
    const section=k=>one('[data-section="'+k+'"]');
    const deck=one('.hh-deck'),poster=one('.hh-poster'),dialog=one('dialog');
    const applyLayout=()=>{
      let anchor=one('.hh-lead');
      for(const [i,k] of arrangement.entries()){
        const el=section(k);
        if(anchor.nextElementSibling!==el)anchor.after(el);
        el.style.order=i+3;
        anchor=el;
      }
      for(const [k] of Object.entries(layout))section(k).hidden=hidden.has(k);
      one('.hh-lead').classList.toggle('hh-solo',hidden.has('week'));
    };
    applyLayout();
    const greet=()=>{
      if(dayKey(new Date())!==date&&alive()&&!dialog.open&&!document.hidden){
        App.rerender();
        return;
      }
      const name=App.settings.profileLocal?.name||App.profile?.name;
      one('h1').textContent=greeting()+(name?', '+name:'');
    };
    greet();
    const minute=setInterval(greet,60000);
    signal.addEventListener('abort',()=>{clearInterval(minute);if(dialog.open)dialog.close()},{once:true});
    root.addEventListener('error',e=>{
      if(e.target.matches?.('.hh-thumb img,.hh-person img'))e.target.remove();
    },{capture:true,signal});
    FlowUI.connect(one('.hh-wave'),signal);
    let history=[],liked=[],pins=[],chart=[],rack=[],tab='recent',index=0,weekly=week([],[]);
    let loaded=false,weeklyDirty=true,chartPromise,discoveryPromise,hasHistoryError=false;
    const mixes=art.map((title,i)=>({title,tracks:[],i}));
    const gather=()=>unique([Player.current,...history,...liked,...pins,...chart]);
    const source=()=>Player.source?.homeMix;
    const deckId=()=>accountDay+'/'+index;
    const personal=()=>App.flowProvider()==='zvuk'?'Звук':'Nova';
    function syncPlaying() {
      const flow=one('.hh-wave .hh-action');
      const live=App.isMyWave()&&Player.current&&Player.canPause;
      const title=live?Player.toggleLabel:'Слушать · '+personal();
      if(flow.title!==title){
        flow.title=title;
        flow.setAttribute('aria-label',title+' · Мой поток');
      }
      flow.classList.toggle('hh-on',!!live);
      if(flow.disabled!==!!Player._waitingSource)flow.disabled=!!Player._waitingSource;
      const m=mixes[index],primary=one('[data-hero=play]');
      const playing=source()===deckId()&&Player.current&&Player.canPause;
      const caption=!m.tracks.length&&m.ready?m.emptyAction||icon('refresh')+'Повторить':
        playing?icon('pause')+(Player.waitingForNetwork?'Отменить':'Пауза'):icon('play')+'Слушать';
      if(primary._caption!==caption){
        primary.innerHTML=caption;
        primary._caption=caption;
      }
      if(primary.disabled!==!m.ready)primary.disabled=!m.ready;
      for(const b of all('[data-track-id]')){
        const current=b.dataset.trackId===id(Player.current);
        b.classList.toggle('hh-current',current);
        b.classList.toggle('hh-live',current&&Player.playing);
      }
    }
    function renderMix(dir=0) {
      const m=mixes[index];
      const artists=[...new Set(m.tracks.map(t=>t.artists?.[0]?.title).filter(Boolean))];
      const details=artists.slice(0,3).join(', ')+(artists.length>3?' и другие':'');
      poster.dataset.color=index;
      const img=one('.hh-object');
      if(img.getAttribute('src')!==artwork(index))img.src=artwork(index);
      const desc=one('.hh-description');
      desc.querySelector('small').innerHTML=icon('sparkle')+['Для вас · '+dateText(today),'Из истории','За пределами коллекции','Ваша коллекция'][index];
      desc.querySelector('h2').textContent=m.title;
      desc.querySelector('p').textContent=!m.ready?'Подбираем треки…':details||m.note||'Пока нет музыки';
      desc.querySelector('p').title=desc.querySelector('p').textContent;
      const list=one('[data-hero=list]');
      list.hidden=!m.tracks.length;
      list.disabled=!m.ready;
      list.querySelector('span:not(.i)').textContent=tracksWord(m.tracks.length);
      for(const b of all('[data-page-no]'))b.setAttribute('aria-pressed',String(+b.dataset.pageNo===index));
      if(dir&&motion()) {
        for(const a of poster.getAnimations())a.cancel();
        poster.animate([{opacity:.55,transform:`translateX(${dir*12}%) rotate(${dir*2}deg) scale(.93)`},
          {opacity:1,transform:'none'}],{duration:360,easing:'cubic-bezier(.18,.85,.25,1)'});
      }
      syncPlaying();
    }
    const popular=()=>chartPromise||=loadChart().then(x=>chart=unique(x?.top?.tracks||[])).catch(err=>{chartPromise=null;throw err});
    async function discoveries(){
      const known=new Set([...App.likes.track,...history.map(id)].map(String));
      const base=history.find(t=>/^\d+$/.test(id(t)))||liked[0];
      const other=base?await api('getRelatedTracks',id(base),36).catch(()=>[]):[];
      if(!alive())return [];
      let choices=unique(other||[]).filter(t=>!known.has(id(t)));
      if(choices.length<8){
        const fresh=await popular().catch(error=>{if(!choices.length)throw error;return []});
        choices=unique([...choices,...fresh]).filter(t=>!known.has(id(t)));
      }
      return order(choices,accountDay).slice(0,24);
    }
    function showDiscoveries(){
      if(!loaded||mixes[2].ready||discoveryPromise)return;
      discoveryPromise=discoveries().then(tracks=>{
        Object.assign(mixes[2],{tracks,note:'Новых треков пока нет'});
      }).catch(()=>{mixes[2].note='Не удалось загрузить рекомендации'}).finally(()=>{
        mixes[2].ready=true;discoveryPromise=null;
        if(alive()&&index===2)renderMix();
      });
    }
    function turn(dir) {
      index=(index+dir+art.length)%art.length;
      renderMix(Math.sign(dir));
      if(index===2)showDiscoveries();
    }
    renderMix();
    swipe(deck,turn,signal);
    window.addEventListener('nova:finish',()=>renderMix(),{signal});
    function renderWeek(){
      if(weeklyDirty){
        weekly=week(history,window.Recap?.current?.stats?.events||[]);
        weeklyDirty=false;
      }
      const {days,top}=weekly;
      metric();
      const max=Math.max(1,...days.map(d=>d.tracks.length));
      one('.hh-bars').innerHTML=days.map(({date,tracks},i)=>{
        const title=dateText(date)+' · '+tracksWord(tracks.length);
        return `<button data-day="${i}" ${tracks.length?'':'disabled'} style="--level:${tracks.length/max}" title="${title}" aria-label="${title}">
          <span><i></i></span><small>${date.toLocaleDateString('ru-RU',{weekday:'short'})}</small></button>`;
      }).join('');
      one('.hh-best').innerHTML=top?`<button ${top.id?'data-act="nav" data-view="artist" data-id="'+esc(top.id)+'"':'data-rack-all'}>
        ${thumb(top,'hh-person')}<span class="hh-lines"><small>Артист недели</small><b>${esc(top.title)}</b></span>${icon('chevronRight')}</button>`:
        `<button data-act="nav" data-view="history">${icon('clock')}${!loaded?'Загружаем историю…':hasHistoryError?'Открыть историю':'История прослушиваний'}${icon('chevronRight')}</button>`;
    }
    function metric(day){
      const count=(day||weekly).tracks.length;
      one('.hh-metric').innerHTML=`<b>${count}</b><span>${plural(count,'трек','трека','треков')} ${day?'· '+dateText(day.date):'за 7 дней'}</span>`;
    }
    for(const ev of ['pointerover','focusin','pointerout','focusout'])one('.hh-bars').addEventListener(ev,e=>{
      const b=e.target.closest('[data-day]');
      if(!b||b.contains(e.relatedTarget))return;
      metric(ev.endsWith('out')?null:weekly.days[b.dataset.day]);
    },{signal});
    function thumb(t,cls='hh-thumb'){
      const src=cover(t,120);
      return `<span class="${cls}" style="--h:${seed(id(t))%360}">${esc(initials(t.title))}
        ${src?`<img draggable="false" loading="lazy" decoding="async" alt="" src="${esc(src)}">`:''}</span>`;
    }
    const lists={};
    function rows(group,list){
      lists[group]=list;
      return list.map((t,i)=>{
        const title=esc(t.title),by=esc(artistsText(t.artists||[]));
        const active=pinned.includes(id(t));
        const canPin=persistent&&/^\d{1,24}$/.test(id(t));
        const resume=group==='rack'&&tab==='recent'&&i===0&&id(t)===id(Player.current);
        return `<div class="hh-song" data-group="${group}" data-n="${i}" data-track-id="${esc(t.id)}" ${canPin&&group!=='panel'?'draggable="true"':''}>
          <button data-song="play" title="${title} — ${by}" aria-label="${resume?'Воспроизведение':'Слушать'} · ${title} — ${by}">
            ${thumb(t)}<span class="hh-mini">${icon('play')}${icon('pause')}</span>
            <span class="hh-lines"><b>${title}</b><small>${by}</small></span>
          </button>
          <span class="hh-length">${fmtTime(t.duration)}</span>
          <button data-song="next" title="Слушать следующим" aria-label="Слушать следующим · ${title}">${icon('playNext')}</button>
          ${canPin?`<button data-song="pin" aria-pressed="${active}" title="${active?'Открепить':'Закрепить на главной'}" aria-label="Закрепить · ${title}">${pin}</button>`:''}
        </div>`;
      }).join('');
    }
    function renderRack(){
      rack=tab==='pins'?pins:tab==='next'?Player.queue.slice(Player.index+1,Player.index+81):
        unique([Player.current,...history]);
      for(const b of all('[data-tab-key]'))b.setAttribute('aria-pressed',String(b.dataset.tabKey===tab));
      const empty=tab==='recent'?hasHistoryError?'Не удалось загрузить историю':'Здесь появятся последние треки':
        tab==='next'?'Дальше в очереди пока ничего нет':'Перетащите трек на «Закреплённые» или нажмите на значок булавки';
      const box=one('.hh-grid');
      box.innerHTML=rows('rack',rack.slice(0,6))||
        `<div class="hh-empty">${!loaded?'Загружаем треки…':empty}${hasHistoryError&&tab==='recent'?retry:''}</div>`;
      one('.hh-rack-head [data-rack-all]').hidden=tab==='pins'&&rack.length<=6;
      syncPlaying();
    }
    function changePin(track,onlyAdd=false) {
      if(!persistent||!/^\d{1,24}$/.test(id(track)))return;
      const add=!pinned.includes(id(track));
      if(!add&&onlyAdd)return;
      if(add&&pinned.length>=40)return toast('На полке уже 40 закреплённых треков');
      pinned=add?[id(track),...pinned]:pinned.filter(n=>n!==id(track));
      pins=add?[track,...pins]:pins.filter(t=>id(t)!==id(track));
      persist();
      for(const button of all('[data-song=pin]')){
        if(button.closest('.hh-song').dataset.trackId!==id(track))continue;
        button.setAttribute('aria-pressed',String(add));
        button.title=add?'Открепить':'Закрепить на главной';
        if(add&&motion())button.animate([{transform:'scale(.7)'},{transform:'scale(1.25)'},{transform:'scale(1)'}],{duration:280});
      }
      if(tab==='pins')renderRack();
      if(panel?.pins)result(pins);
      toast(add?'Трек закреплён на главной':'Трек откреплён',{ms:1600});
    }
    let dragging;
    const target=one('[data-tab-key=pins]');
    root.addEventListener('dragstart',e=>{
      const row=e.target.closest('.hh-song[draggable=true]');
      if(!row)return;
      dragging=lists[row.dataset.group][row.dataset.n];
      e.dataTransfer.effectAllowed='copy';
      e.dataTransfer.setData('text/plain',dragging.title);
      target.classList.add('hh-drop');
    },{signal});
    target.addEventListener('dragover',e=>{if(dragging){e.preventDefault();e.dataTransfer.dropEffect='copy'}},{signal});
    const clearDrag=()=>{dragging=null;target.classList.remove('hh-drop')};
    target.addEventListener('drop',e=>{
      if(!dragging)return;
      e.preventDefault();changePin(dragging,true);clearDrag();
    },{signal});
    root.addEventListener('dragend',clearDrag,{signal});

    // All previews share one native dialog. A closed or superseded request cannot repaint it.
    let panel,request=0;
    function open(title,iconName,controls='',type='tracks'){
      request++;
      panel={title,type};
      dialog.innerHTML=`<header>${icon(iconName)}<h2 id="hh-d-title">${esc(title)}</h2>
        <button data-dismiss aria-label="Закрыть">${icon('close')}</button></header>
        <div class="hh-options">${controls}</div>
        <div class="hh-result"></div>`;
      if(!dialog.open)dialog.showModal();
    }
    dialog.addEventListener('keydown',e=>e.stopPropagation(),{signal});
    dialog.addEventListener('close',()=>{if(!dialog.open){request++;panel=null;lists.panel=[];dialog.replaceChildren()}},{signal});
    dialog.addEventListener('click',e=>{
      const r=dialog.getBoundingClientRect();
      if(e.target.closest('[data-dismiss]')||e.target===dialog&&
        (e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom))dialog.close();
    },{signal});
    function result(list,detail='',again=false) {
      const area=one('.hh-result');
      panel.list=list;
      if(!list.length){
        area.innerHTML=`<p role="status">${esc(detail||'Здесь пока нет треков')}</p>`;
        return;
      }
      const duration=list.reduce((s,t)=>s+(Number(t.duration)||0),0);
      area.innerHTML=`<div class="hh-result-head">
        <button class="hh-list-play" data-result="play">${icon('play')}Слушать</button>
        <button data-result="queue" title="Добавить в очередь" aria-label="Добавить в очередь">${icon('addQueue')}</button>
        ${again?`<button data-result="again" title="Другой микс" aria-label="Другой микс">${icon('shuffle')}</button>`:''}
        <small role="status">${tracksWord(list.length)} · ${fmtTime(duration)}</small></div>
        ${detail?`<p class="hh-note">${esc(detail)}</p>`:''}
        <div class="hh-results">${rows('panel',list)}</div>`;
      syncPlaying();
    }
    function preview(title,tracks,i=null,detail=''){
      open(title,'queue');
      panel.mix=i;
      result(tracks,detail);
    }
    function runList(tracks,start,title,mix){
      if(!tracks?.length)return;
      const src={kind:'list',title};
      const ordered=mix==null && (panel?.type==='route'||panel?.type==='duet');
      if(mix!=null)src.homeMix=accountDay+'/'+mix;
      if(dialog.open)dialog.close();
      Player.playList(tracks,start,src,ordered?false:undefined);
    }
    function playHero(){
      const m=mixes[index];
      if(!m.tracks.length){
        if(m.emptyAction)return App.navigate(index===3?'liked':'popular');
        if(index===2){m.ready=false;renderMix();showDiscoveries()}
        else App.rerender();
      }else if(source()===deckId()&&Player.current)Player.toggle();
      else runList(m.tracks,0,m.title,index);
    }
    const startTimer=()=>{
      open('Микс по времени','clock',`<div class="hh-durations">
        ${[15,30,45,60].map(n=>`<button data-minutes="${n}">${n} мин</button>`).join('')}
        <output for="hh-time"></output></div><input id="hh-time" type="range" min="5" max="90" value="30" step="5" aria-label="Длительность в минутах">`,'timer');
      const slider=one('#hh-time');
      function refresh(){
        for(const b of all('[data-minutes]'))b.setAttribute('aria-pressed',String(slider.value===b.dataset.minutes));
        one('.hh-durations output').textContent=slider.value+' мин';
      }
      slider.oninput=refresh;
      slider.onchange=()=>{refresh();build()};
      for(const b of all('[data-minutes]'))b.onclick=()=>{slider.value=b.dataset.minutes;slider.onchange()};
      refresh();build();
    };
    function startDuet(){
      const names=unique(gather().flatMap(t=>t.artists||[])).filter(a=>/^\d+$/.test(id(a))).slice(0,80);
      open('Дуэт','mic',`<div class="hh-duo">${[0,1].map(i=>`<label>
        <span>${i?'Второй':'Первый'} исполнитель</span>
        <input type="search" data-person="${i}" autocomplete="off" placeholder="Найти артиста" value="${esc(names[i]?.title||'')}">
        </label>`).join('')}</div><div class="hh-choose"></div>`,'duet');
      const state=panel;
      state.pair=names.slice(0,2);
      let lookup=0;
      const box=one('.hh-choose');
      all('[data-person]').forEach((input,i)=>{
        function suggest(choices){
          const pool=unique(choices||[]).filter(a=>id(a)!==id(state.pair[1-i])).slice(0,8);
          box.innerHTML=pool.length?pool.map((a,j)=>`<button data-candidate="${j}">${thumb(a,'hh-person')}${esc(a.title)}</button>`).join(''):'<small>Артистов пока нет</small>';
          box.querySelectorAll('button').forEach((b,j)=>b.onclick=()=>{
            lookup++;
            state.pair[i]=pool[j];input.value=pool[j].title;
            box.replaceChildren();build();
          });
        }
        input.onfocus=()=>{input.select();lookup++;suggest(names)};
        input.oninput=()=>{
          const q=input.value.trim(),n=++lookup;
          const valid=()=>alive()&&dialog.open&&panel===state&&n===lookup;
          state.pair[i]=null;build();
          if(!q)return suggest(names);
          box.innerHTML='<small>Ищем…</small>';
          setTimeout(async()=>{
            if(!valid())return;
            try{
              const response=await api('search',q,8);
              if(valid())suggest(response?.artists);
            }catch{if(valid())box.innerHTML='<small>Поиск недоступен. Попробуйте ещё раз.</small>'}
          },320);
        };
      });
      build();
    }
    function startRelated(){
      const options=gather().filter(t=>/^\d+$/.test(id(t))).slice(0,12);
      if(!options.length)return App.navigate('search');
      open('Похожие треки','radio',`<div class="hh-seeds">${options.map((t,i)=>
        `<button data-seed="${i}" title="${esc(t.title+' — '+artistsText(t.artists))}">${thumb(t)}<span>${esc(t.title)}</span></button>`).join('')}</div>`,'related');
      const set=i=>{
        all('[data-seed]').forEach(b=>b.setAttribute('aria-pressed',String(+b.dataset.seed===i)));
        panel.base=options[i];build();
      };
      for(const b of all('[data-seed]'))b.onclick=()=>set(+b.dataset.seed);
      set(0);
    }
    async function build(){
      const serial=++request,state=panel,area=one('.hh-result');
      const valid=()=>alive()&&dialog.open&&state===panel&&serial===request;
      state.list=[];
      area.innerHTML='<p role="status">Собираем подборку…</p>';
      try{
        if(state.type==='related'){
          const t=state.base;
          const data=await api('getRelatedTracks',id(t),24);
          if(!valid())return;
          state.title='Похоже на «'+t.title+'»';
          const tracks=unique(data||[],[id(t)]);
          result(tracks,tracks.length?state.title:'Похожих треков пока нет. Выберите другую песню.');
        }else if(state.type==='duet'){
          const [a,b]=state.pair;
          if(!a||!b||id(a)===id(b))return result([],'Выберите двух разных исполнителей');
          const [x,y]=await Promise.all([a,b].map(a=>api('getArtistTracks',id(a),32)));
          if(!valid())return;
          const left=unique(x||[]),right=unique(y||[]);
          if(!left.length||!right.length)return result([],'У одного из артистов пока нет доступных треков');
          state.title=a.title+' × '+b.title;
          result(alternate(shuffleArr(left),shuffleArr(right)),state.title,true);
        }else {
          let pool=gather();
          if(!pool.length)pool=await popular();
          if(!valid())return;
          const n=+one('#hh-time').value;
          state.title='Микс до '+n+' мин';
          const tracks=timed(pool,n);
          result(tracks,tracks.length?'':'Нет целых треков на это время. Увеличьте интервал.',true);
        }
      }catch{
        if(valid())area.innerHTML='<p role="alert">Не удалось загрузить треки. <button data-result="again">Повторить</button></p>';
      }
    }
    function personalize(){
      open('Настроить главную','layout',`<div class="hh-layout"></div>
        <div class="hx-inline"><button data-all-modules>Показать всё</button>
        <button data-reset-layout>По умолчанию</button></div>`,'layout');
      const list=one('.hh-layout');
      const draw=()=>{
        list.innerHTML=['week',...arrangement].map((k,n)=>`<div>
          <button role="switch" aria-checked="${!hidden.has(k)}" data-module="${k}">${layout[k]}<span></span></button>
          ${!n?'':[[-1,'Выше'],[1,'Ниже']].map(([d,title])=>`<button data-shift="${d}" data-item="${k}" aria-label="${title} · ${layout[k]}" ${n+d<=0||n+d>arrangement.length?'disabled':''}>${icon(d>0?'chevronRight':'chevronLeft')}</button>`).join('')}
        </div>`).join('');
      };
      draw();
      const set=()=>{
        for(const b of all('[data-module]'))b.setAttribute('aria-checked',String(!hidden.has(b.dataset.module)));
        persist();applyLayout();void shelves();nearby();
      };
      list.onclick=e=>{
        const b=e.target.closest('button');
        if(!b||b.disabled)return;
        const {module:k,shift,item}=b.dataset;
        if(k){if(!hidden.delete(k))hidden.add(k)}
        else if(shift){
          const i=arrangement.indexOf(item),j=i+Number(shift);
          [arrangement[i],arrangement[j]]=[arrangement[j],arrangement[i]];
          draw();
          (one(`[data-item="${item}"]:not(:disabled)[data-shift="${shift}"]`)||one(`[data-item="${item}"]:not(:disabled)`))?.focus();
        }
        set();
      };
      one('[data-all-modules]').onclick=()=>{hidden.clear();set()};
      one('[data-reset-layout]').onclick=()=>{hidden.clear();arrangement=movable.slice();draw();set()};
    }
    function playRow(b){
      const el=b.closest('.hh-song'),{group,n}=el.dataset;
      const list=lists[group],t=list[n];
      if(!t)return;
      if(b.dataset.song==='pin')return changePin(t);
      if(b.dataset.song==='next'){
        Player.playNext(t);
        return toast('Следующим · '+t.title,{ms:2100});
      }
      if(group==='rack'){
        if(tab==='next')return Player.playAt(Player.index+1+Number(n));
        if(tab==='recent'&&id(Player.current)===id(t))return Player.toggle();
        return runList(rack,+n,labels[tab]);
      }
      if(group==='panel')return runList(list,+n,panel.title,panel.mix);
      runList(chart,+n,'Сейчас популярно');
    }
    function randomMix(){
      const pool=gather();
      if(!pool.length)return App.navigate('popular');
      const other=pool.filter(t=>id(t)!==id(Player.current));
      runList(shuffleArr(other.length?other:pool).slice(0,30),0,'Наугад');
    }
    const extras=HomeExtras.create({dialog,one,open,result,gather,history:()=>history,alive,owner,persistent,signal});
    const actions={extras,layout:personalize,timer:startTimer,duet:startDuet,related:startRelated,dice:randomMix};
    root.addEventListener('click',e=>{
      const b=e.target.closest('button');
      if(!b||b.disabled||!root.contains(b)||b.dataset.act)return;
      const d=b.dataset;
      if(d.tool)return actions[d.tool]?.();
      if(d.turn)return turn(+d.turn);
      if(d.pageNo!=null)return turn(+d.pageNo-index);
      if(d.hero==='play')return playHero();
      if(d.hero==='list')return preview(mixes[index].title,mixes[index].tracks,index,mixes[index].origin||'');
      if(d.day!=null){
        const {date,tracks}=weekly.days[d.day];
        return preview(dateText(date),tracks);
      }
      if(d.tabKey){tab=d.tabKey;renderRack();return}
      if(d.rackAll!=null){
        if(tab==='pins'){preview(labels.pins,pins);panel.pins=true;return}
        if(tab==='next'){if(App.panel!=='queue')document.getElementById('plQueueBtn').click();return}
        return App.navigate('history');
      }
      if(d.song)return playRow(b);
      if(d.result==='again')return build();
      if(d.result==='play')return runList(panel.list,0,panel.title,panel.mix);
      if(d.result==='queue'){
        const hadQueue=!!Player.queue.length;
        Player.addToQueue(panel.list);
        toast((hadQueue?'Добавлено в очередь · ':'Слушаем · ')+tracksWord(panel.list.length));
        dialog.close();
      }
    },{signal});
    const retry='<button data-act="reload-view">Обновить</button>';
    const onQueue=()=>{if(tab==='next')renderRack();else syncPlaying()};
    for(const ev of ['state','loading','stream'])Player.events.addEventListener(ev,syncPlaying,{signal});
    Player.events.addEventListener('queue',onQueue,{signal});
    Player.events.addEventListener('track',()=>{
      // Следом за track всегда приходит queue, который обновит вкладку «Далее».
      if(tab==='recent')renderRack();
    },{signal});
    // A real play can add a new unique track to today's column without counting pauses.
    Player.events.addEventListener('state',()=>{
      const t=Player.current;
      if(!Player.playing||!loaded||!t||MyFlow.private||weekly.days[6].tracks.some(x=>id(x)===id(t)))return;
      history=[{...t,playedAt:new Date().toISOString()},...history].slice(0,125);
      weeklyDirty=true;renderWeek();
      if(tab==='recent')renderRack();
    },{signal});
    window.addEventListener('zg:flow',syncPlaying,{signal});
    renderWeek();renderRack();

    // Do not request disabled sections. Fetch far shelves only as the viewport approaches them.
    const jobs=new Map();
    function paint(k,fetch,render){
      if(hidden.has(k)||jobs.has(k)||!alive())return jobs.get(k);
      const slot=section(k);
      const job=Promise.resolve().then(fetch).then(data=>{
        if(!alive())return;
        slot.innerHTML=render(data||[])||'';
        App.syncShelfMasks(slot);syncPlaying();
      }).catch(()=>{
        if(alive())slot.innerHTML=`<div class="hh-empty">${layout[k]} · нет данных ${retry}</div>`;
      });
      jobs.set(k,job);
      return job;
    }
    const shelves=async()=>{
      if(!loaded)return;
      await Promise.all([
        paint('picks',()=>api('synthesisPlaylists'),items=>{
          const list=items.filter(p=>p?.trackCount);
          return list.length?UI.shelf('Подобрано для вас',list.map(p=>UI.playlistCard(p)).join(''),{id:'homePicks'}):'';
        }),
        paint('releases',()=>api('recommendations',[1,2]),items=>{
          const list=items.filter(r=>r?.__typename==='Release').slice(0,12);
          return list.length?UI.shelf(layout.releases,list.map(releaseCard).join('')):'';
        })
      ]);
    };
    const near=new Set();
    const nearby=()=>{
      if(!near.size||imagesHidden()||!loaded||!alive())return;
      const ids=[...App.likes.artist].slice(0,12);
      if(ids.length)paint('artists',()=>api('getArtistsShort',ids),items=>{
        const list=items.filter(Boolean);
        return list.length?UI.shelf(layout.artists,list.map(artistCard).join(''),{more:'data-act="nav" data-view="artists"'}):'';
      });
      paint('chart',popular,items=>items.length?
        `<div class="hh-rack-head"><h2>Сейчас популярно</h2><button data-act="nav" data-view="popular">Весь чарт ${icon('chevronRight')}</button></div><div class="hh-grid">${rows('chart',items.slice(0,6))}</div>`:'');
    };
    const observer=new IntersectionObserver(entries=>{
      for(const e of entries)if(e.isIntersecting)near.add(e.target);else near.delete(e.target);
      nearby();
    },{root:document.getElementById('scroller'),rootMargin:'0px 0px 150px'});
    const remove=onVisible(nearby);
    signal.addEventListener('abort',()=>{observer.disconnect();remove()},{once:true});

    const getLiked=async()=>{
      if(!App.collection&&!App.demo)await App.refreshCollection(true);
      if(!alive())return [];
      const ids=[...App.likes.track];
      const first=seed(accountDay)%Math.max(1,ids.length);
      const batch=Array.from({length:Math.min(48,ids.length)},(_,i)=>ids[(first+i)%ids.length]);
      const data=batch.length?await api('getTracks',batch):[];
      return unique(data||[]);
    };
    const historyTask=api('listeningHistory',100).then(items=>{
      if(!alive())return;
      history=Array.isArray(items)?items.filter(t=>t?.id&&t.title):[];
      weeklyDirty=true;renderWeek();renderRack();
    }).catch(()=>{hasHistoryError=true});
    const pinTask=pinned.length?api('getTracks',pinned).then(items=>{
      pins=pinned.map(k=>pins.find(t=>id(t)===k)||items?.find(t=>id(t)===k)).filter(Boolean);
    }).catch(()=>{}):null;
    await Promise.all([historyTask,pinTask,getLiked().then(items=>{liked=items}).catch(()=>{})]);
    if(!alive())return;
    if(!history.length&&!liked.length)await popular().catch(()=>{});
    if(!alive())return;
    const recent=unique(history);
    const pool=recent.length||liked.length?daily(recent,liked,accountDay):order(chart,date).slice(0,24);
    const origin=!recent.length&&!liked.length?'Из чарта Звука':
      recent.length&&liked.length?'Из истории и любимых треков':recent.length?'Из истории':'Из любимых треков';
    Object.assign(mixes[0],{tracks:pool,ready:true,origin,note:'Музыку загрузить не удалось'});
    Object.assign(mixes[1],{tracks:order(weekly.tracks.length?weekly.tracks:recent,accountDay).slice(0,24),
      ready:true,emptyAction:hasHistoryError?'':'К музыке',note:'Здесь появятся недавние треки',origin:'Треки из вашей истории'});
    Object.assign(mixes[3],{tracks:order(liked,accountDay+'favorites').slice(0,24),ready:true,
      emptyAction:App.likes.track.size?'':'К любимым',note:'Здесь появятся любимые треки',origin:'Случайная подборка из любимых'});
    loaded=true;
    renderMix();renderWeek();renderRack();
    if(index===2)showDiscoveries();
    await shelves();
    if(alive())for(const k of ['artists','chart'])observer.observe(section(k));
  }
  return {mount};
})();
