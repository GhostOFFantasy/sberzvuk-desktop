'use strict';
window.FlowUI=(()=>{
  const {modes,parse,match,brief}=FlowCore;
  const f=MyFlow;
  const err=e=>toast(e?.message||String(e)||'Не удалось настроить подбор',{error:true});
  const save=p=>f.change(p).catch(error=>{err(error);window.dispatchEvent(new CustomEvent('zg:flow'))});
  const title=t=>artistsText(t.artists)+' · '+t.title;
  const button=(act,ico,label,extra='')=>`<button type="button" class="ft-action" data-ft="${act}" ${extra}>${icon(ico)}<span>${esc(label)}</span></button>`;
  const reason=t=>{
    const row=t?._flow;
    const cues={
      mood:'По тембру и энергии эта песня близка к музыке, которую вы только что слушали.',
      period:'Раньше вы часто слушали этого исполнителя. Поток возвращает его музыку в подборку.',
      arc:'Трек помогает плавно сменить интенсивность музыки в очереди.',
      explore:'Пробуем нового для вашего профиля исполнителя. Если понравится, поток чаще предложит похожие находки.'
    };
    if(cues[row?.cue])return cues[row.cue];
    if(row?.restored&&['radio','related'].includes(row.why))return 'Эта песня осталась среди подходящих рекомендаций с прошлого раза.';
    const seed=row?.title?'«'+row.title+'»':'ваши недавние треки';
    return ({
      sound:'Локальная нейросеть нашла сходство в звучании с треками, которые вам нравятся или выбраны для потока. Подбор учитывает тембр, инструменты и ритм.',
      related:'Звук нашёл эту песню среди похожих на '+seed+'.',
      radio:'Эта песня попала в подборку радио исполнителя '+seed+'.',
      wave:'Звук предложил этот трек в вашем персональном потоке с учётом выбранных фильтров.',
      explore:'Редкая находка из рекомендаций Звука за пределами популярных песен.',
      liked:'Вы уже добавили эту песню в любимые.',
      old:'Песня из вашей истории прослушиваний.',
      fresh:'Релиз последних двух месяцев. Поток пробует новую музыку с учётом ваших предпочтений.',
      catalog:'Этот трек попал в поток из дискографии исполнителя '+seed+'.',
      playlist:'Трек найден в одном из ваших плейлистов.',
      shelf:'Песня из тематической подборки Звука.',
      import:'Эта песня есть в списке, который вы импортировали в профиль потока.',
      artist:'Вы слушали этого исполнителя или добавляли его музыку в коллекцию.',
      session:'Вы недавно слушали или отметили музыку этого исполнителя.'
    })[row?.why]||'Для этой песни нет сохранённой причины. Запустите «Мой поток», чтобы узнать, почему он выбрал следующий трек.';
  };
  function dialog(name,contents){
    document.querySelectorAll('dialog.flow-dialog').forEach(el=>el.close());
    const el=document.createElement('dialog');
    el.className='flow-dialog';el.setAttribute('aria-labelledby','ft-title');
    el.innerHTML=`<header><div><span class="ft-over">${icon('wave')} Мой поток</span><h2 id="ft-title">${esc(name)}</h2></div>
      <button type="button" class="ft-x" aria-label="Закрыть" data-ft="close">${icon('close')}</button></header>
      <div class="ft-body">${contents}</div>`;
    el.addEventListener('keydown',e=>e.stopPropagation());
    el.addEventListener('click',e=>{
      if(e.target.closest('[data-ft="close"]'))el.close();
      else if(e.target===el){
        const r=el.getBoundingClientRect();
        if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)el.close();
      }
    });
    el.addEventListener('close',()=>el.remove(),{once:true});
    document.body.append(el);el.showModal();
    return el;
  }
  function why(t){
    const val=t._flow;
    const types={close:'Близкое звучание',artist:'Новый исполнитель',neighbor:'Смежное направление',rare:'Неожиданный выбор',fresh:'Свежий релиз',return:'Давно не звучало',library:'Знакомая музыка'};
    const el=dialog('Почему этот трек?',`<div class="ft-song"><div>${icon('note')}</div>
      <div><strong>${esc(t.title)}</strong><small>${esc(artistsText(t.artists))}</small></div></div>
      <p class="ft-why">${esc(reason(t))}</p>
      ${val?`<div class="ft-tags"><span>${esc(modes[val.mode]?.[0]||f.mode)}</span><span>${esc(types[val.category]||(val.known?'Знакомое':'Открытие'))}</span>${val.similar!=null?'<span>Учтено звучание</span>':''}</div>`:''}
      <div class="ft-foot">${button('profile','eq','Профиль Nova')}${button('close','check','Понятно','data-primary')}</div>`);
    el.querySelector('[data-ft="profile"]').onclick=()=>profile().catch(err);
  }
  const texts={more:'Будет больше похожей музыки',less:'Будет меньше похожей музыки',later:'Скрыто на сутки',block:'Песня скрыта в Nova',artist:'Исполнитель скрыт в Nova'};
  async function mark(t,k,artist){
    const c=await f.feedback(t,k,artist);
    if(!c)return;
    const undo=!!c.target;
    toast(texts[k],{iconName:'wave',ms:4800,...(undo?{action:'Отменить',onAction:()=>f.refresh('allow',{target:c.target}).catch(err)}:{})});
  }
  function menu(t){
    const feedback=(label,icon,kind,artist)=>({label,icon,onClick:()=>mark(t,kind,artist).catch(err)});
    // The service queue has no local recommendation to rate.
    if(Player.source?.kind==='wave'&&Player.source.provider==='zvuk'){
      return [...(!f.private?[{label:'Похожее в Nova',icon:'wave',onClick:()=>f.startSimilar(t).catch(err)}]:[]),
        {label:'Профиль Nova',icon:'user',onClick:()=>profile().catch(err)}];
    }
    return [
      ...(t._flow?[{label:'Почему этот трек?',icon:'compass',onClick:()=>why(t)}]:[]),
      ...(!f.private?[
        feedback('Больше такого','plus','more'),feedback('Меньше такого','hide','less'),
        {label:'В таком же духе',icon:'wave',onClick:()=>f.startSimilar(t).catch(err)},
        {sep:true},feedback('Не сейчас · на сутки','clock','later'),feedback('Не предлагать трек','close','block'),
        ...(t.artists||[]).filter(a=>a.id).slice(0,4).map(a=>feedback('Не предлагать · '+a.title,'mic','artist',a))
      ]:[]),
      {label:f.private?'Приватное прослушивание':'Профиль Nova',icon:f.private?'lock':'settings',onClick:()=>profile().catch(err)}
    ];
  }
  const selected=()=>App.settings.flowProvider==='zvuk'?'zvuk':'nova';
  const nameOf=provider=>provider==='zvuk'?'Звук':'Nova';
  const sourceName=(s=Player.source)=>nameOf(s?.kind==='wave'?s.provider:selected());
  function selectProvider(provider){
    if(!['nova','zvuk'].includes(provider)||App.settings.flowProvider===provider)return;
    const before=selected();
    App.settings.flowProvider=provider;
    const notify=()=>window.dispatchEvent(new CustomEvent('zg:flow'));
    notify();
    return window.zvuk.settings.set({flowProvider:provider}).then(ok=>{
      if(ok===false)throw Error('Не удалось сохранить выбор потока');
    }).catch(error=>{
      if(selected()===provider){App.settings.flowProvider=before;notify()}
      err(error);
    });
  }
  // Static line art. No timers or extra visualizer while the settings are open.
  function modeArt(id){
    const repeat=(n,draw)=>Array.from({length:n},(_,i)=>draw(i)).join('');
    const glyphs={
      auto:()=>repeat(24,i=>`<ellipse rx="31" ry="15" transform="rotate(${i*7.5})"/>`),
      favorites:()=>repeat(14,i=>`<path d="M0 26C-6 21-34 4-31-13S-9-32 0-18C9-32 28-30 31-13S6 21 0 26Z" transform="translate(0 ${i*.45}) scale(${1-i*.063}) rotate(${i*1.35})"/>`),
      discover:()=>repeat(15,i=>`<path d="M0-34Q4-4 34 0Q4 4 0 34Q-4 4-34 0Q-4-4 0-34Z" transform="rotate(${i*2.35}) scale(${1-i*.04})"/>`),
      past:()=>`<g transform="rotate(-25)">${repeat(12,i=>`<circle r="${5+i*1.84}"/>`)}${repeat(4,i=>`<ellipse rx="${32+i*2.4}" ry="${6+i*1.7}"/>`)}</g>`,
      same:()=>repeat(18,i=>`<path d="M-39 1C-29 1 -28 ${-44+i*2} -18 ${-25+i*1.7}S-9 ${29-i*1.7} 0 ${27-i*2.2}S13 ${-35+i*2} 21 ${-17+i*1.7} Q31 ${5-i*.29} 39 1"/>`),
      surprise:()=>repeat(16,i=>`<path d="M0 0C-41-27 13-48 3-8Q2-4 0 0Z" transform="rotate(${i*22.5})"/>`)
    };
    return `<svg class="fd-symbol" viewBox="-45 -38 90 76" fill="none" stroke="currentColor" stroke-width="1.1" stroke-opacity=".8" aria-hidden="true">${glyphs[id]()}</svg>`;
  }
  function page(){
    const provider=(id,ico,sub)=>`<button type="button" data-provider-choice="${id}" aria-pressed="${selected()===id}">${icon(ico)}
      <span><b>${nameOf(id)} ${icon('check')}</b><small>${sub}</small></span></button>`;
    const modeButton=id=>`<button type="button" data-fd-mode="${id}" aria-pressed="false">
      ${modeArt(id)}${icon('check')}<span>${esc(id==='same'?'По треку':modes[id][0])}</span></button>`;
    const field=(k,title,list)=>`<div class="fd-field" role="group" aria-label="${title}">
      <span>${title}</span><div class="fd-chips">${list.map(({id,label,icon:ico})=>
        `<button type="button" data-filter="${k}" data-val="${esc(id)}" aria-pressed="false">${k==='mood'?icon(ico):''}${esc(label)}</button>`
      ).join('')}</div></div>`;
    return `<section class="fd-page">
      <header class="fd-header"><h1>Мой поток</h1>
        <div class="fd-tools">
          <button type="button" class="fd-tune" data-ft="profile" aria-haspopup="dialog" hidden>${icon('user')}<span>Профиль потока</span></button>
          <button type="button" class="fd-tune" data-ft="configure" aria-controls="fd-settings" aria-expanded="false">${icon('eq')}<span>Настроить</span></button>
        </div>
      </header>
      <div class="fd-switch" role="group" aria-label="Кто подбирает музыку">
        ${provider('nova','sparkle','Учитывает ваш вкус и звучание песен')}
        ${provider('zvuk','wave','Песни и порядок выбирает Звук')}
      </div>
      <div class="nf-stage" data-provider="${selected()}">
        <div class="nf-deck">
          <div class="nf-art nf-scene" aria-hidden="true"><div class="nf-light"></div><div class="nf-light nf-afterglow"></div><canvas></canvas></div>
          <button type="button" class="nf-play" data-act="wave-toggle" aria-describedby="fd-summary">${icon('play')}<span class="fd-caption"></span></button>
          <div id="fd-summary" class="fd-summary" role="status"></div>
        </div>
      </div>
      <section id="fd-settings" hidden aria-labelledby="fd-title">
        <div class="fd-sheet">
          <div class="fd-toolbar">
            <h2 id="fd-title"></h2>
            <button type="button" data-ft="reset-selection">${icon('refresh')}Сбросить</button>
            <button type="button" class="fd-start" data-act="wave-toggle">${icon('play')}<span class="fd-label"></span></button>
          </div>
          <div class="fd-personal">
            <div class="fd-modes" role="group" aria-label="Режим подбора">
              ${['auto','favorites','discover','past','same','surprise'].map(modeButton).join('')}
            </div>
            <p id="fd-hint" role="status"></p>
            <div class="fd-balance">
              <div><label for="ft-balance">Сколько нового</label><output for="ft-balance"></output></div>
              <div class="fd-scale"><input id="ft-balance" type="range" min="0" max="100" step="5" aria-describedby="fd-range-ends"></div>
              <div id="fd-range-ends"><span>Больше знакомого</span><span>Больше нового</span></div>
            </div>
          </div>
          <div class="fd-service">
            ${field('mood','Настроение',UI.MOODS)}
            ${field('genres','Жанры',[{id:'any',label:'Все жанры'},...UI.GENRES.map(([id,label])=>({id,label}))])}
            ${field('lang','Язык',UI.LANGS)}${field('pop','Популярность',UI.POPS)}
          </div>
          <p class="fd-unavailable" hidden></p>
        </div>
      </section>
    </section>`;
  }
  function filterSummary(){
    const text=Object.keys(UI.waveOptions()).length?UI.waveSummary().replace(/^Настроено: /,''):'';
    return text?text[0].toUpperCase()+text.slice(1):'Без фильтров';
  }
  function syncNav(){
    const nav=document.getElementById('flowNavMode');
    if(!nav)return;
    nav.hidden=false;
    nav.textContent=nameOf(selected());
    nav.closest('button').title='Мой поток · '+nav.textContent;
  }
  window.addEventListener('zg:flow',syncNav);
  function connect(root,signal){
    if(!root)return;
    const one=q=>root.querySelector(q),all=q=>root.querySelectorAll(q);
    const stage=one('.fd-page .nf-stage'),sheet=one('#fd-settings'),toggle=one('[data-ft=configure]');
    const range=one('#ft-balance'),play=one('.nf-play'),start=one('.fd-start');
    const flowProfile=one('.fd-tools [data-ft=profile]');
    const scene=stage?FlowScene.mount(stage,signal):null;
    const set=(el,text)=>{if(el&&el.textContent!==text)el.textContent=text};
    const put=(q,text)=>{const el=one(q);if(el){set(el,text);el.title=text}};
    function fill(n){
      range.value=n;
      range.parentElement.style.setProperty('--pos',n+'%');
      range.setAttribute('aria-valuetext','Приоритет новой музыки '+n+'%');
      set(one('.fd-balance output'),n+'%');
    }
    function syncPlayer(){
      if(!stage)return;
      const provider=selected(),own=Player.source?.kind==='wave'&&(Player.source.provider||'nova')===provider;
      const live=own&&Player.playing,waiting=!!Player._waitingSource;
      const other=!own&&Player.source?.kind==='wave'&&Player.playing;
      const name=nameOf(provider);
      const offline=own&&Player.waitingForNetwork;
      const pause=own&&Player.canPause;
      const caption=waiting?'Подбираем музыку…':offline?'Отменить автопродолжение':pause?'Пауза':other?'Перейти на '+name:own&&Player.current?'Продолжить · '+name:'Слушать '+name;
      const glyph=pause?'pause':'play';
      for(const control of [play,start]){
        if(control.dataset.glyph!==glyph){
          control.dataset.glyph=glyph;control.querySelector('.i').innerHTML=ICONS[glyph];
        }
        control.disabled=waiting;
        control.setAttribute('aria-label',offline&&!waiting?Player.toggleLabel:caption);
        control.setAttribute('aria-pressed',String(!!live));
      }
      set(one('.fd-caption'),caption);
      set(one('.fd-label'),offline?'Отменить':waiting?'Подбираем…':pause?'Пауза':own&&Player.current?'Продолжить':'Слушать '+name);
      const n=f.state?.prefs?.novelty??50;
      const hint=n===50?'Знакомое и новое':n<50?'Больше знакомого':'Больше нового';
      const desc=provider==='zvuk'?filterSummary():!f.available?'Персональный подбор недоступен':
        f.private?'Приватный режим':f.state.prefs.mode==='auto'?'Для меня · '+hint:f.mode;
      put('.fd-summary',offline?'Ожидаем подключения к сети':other?'Сейчас играет '+sourceName()+' · '+desc:desc);
      stage.classList.toggle('is-live',!!live);
      stage.dataset.provider=provider;
      scene.update(!!live,provider==='zvuk'?(App.settings.wave?.mood||'any'):'any',provider);
    }
    function draw(){
      const ctx=f.state,ready=f.available,p=ctx?.prefs||{};
      const priv=f.private,enabled=ready&&!priv,nova=selected()==='nova';
      const modeId=p.mode||'auto',w=App.settings.wave||{};
      const brief=nova?'Nova · '+(priv?'Приватный режим':ready?f.mode:'Для меня'):'Звук · '+filterSummary();
      put('[data-flow-summary]',brief);
      put('[data-field="flow-mode"] .ns-label small',brief);
      put('[data-field="flow-audio"] .ns-label small',!ready?'Нужен профиль Звука':priv?'Приостановлено в приватном режиме':f.reduced?'Анализ приостановлен для экономии ресурсов':'Nova сравнивает короткие фрагменты на этом ПК');
      put('[data-field="flow-profile"] .ns-label small',ready?'Импорт, статистика и скрытая музыка':'Нужен профиль Звука');
      all('[data-flow-toggle]').forEach(b=>{
        const k=b.dataset.flowToggle;
        b.disabled=!ready||(priv&&k==='audio');
        b.setAttribute(b.getAttribute('role')==='switch'?'aria-checked':'aria-pressed',String(!!p[k]));
      });
      all('[data-ft=profile]').forEach(b=>b.disabled=!ready);
      if(!stage)return;
      for(const b of all('[data-provider-choice]'))b.setAttribute('aria-pressed',String(b.dataset.providerChoice===selected()));
      const novaHelp=!ready?'Для персонального подбора войдите в аккаунт Звука.':priv?'В приватном режиме Nova не обучается. Изменить это можно в настройках звука и плеера.':
        p.audio?'Учитывает ваш вкус и звучание песен':'Учитывает ваши лайки и пропуски';
      set(one('[data-provider-choice=nova] small'),priv?'Приватное прослушивание':!ready?'Нужен профиль Звука':novaHelp);
      flowProfile.hidden=!nova;
      flowProfile.title=ready?'Статистика, импорт и скрытая музыка':'Войдите в аккаунт Звука, чтобы открыть профиль';
      set(one('#fd-title'),nova?'Режим Nova':'Фильтры Звука');
      one('.fd-personal').hidden=!nova||!enabled;
      one('.fd-service').hidden=nova;
      const notice=one('.fd-unavailable');
      notice.hidden=!nova||enabled;
      if(!notice.hidden)set(notice,novaHelp);
      const anchor=ctx?.pin||Player.current;
      for(const b of all('[data-fd-mode]')){
        const id=b.dataset.fdMode;
        b.setAttribute('aria-pressed',String(id===modeId));
        if(id==='same'){
          b.disabled=!Player.current?.title||!/^\d{1,24}$/.test(String(Player.current.id));
          b.title=b.disabled?'Сначала выберите трек':'Подбор по треку «'+Player.current.title+'»';
        }
      }
      set(one('#fd-hint'),modeId==='same'&&anchor?'По треку «'+anchor.title+'»':modes[modeId]?.[1]||'');
      one('.fd-balance').hidden=modeId==='discover';
      if(!range.matches(':active'))fill(p.novelty??50);
      const genres=Array.isArray(w.genres)?w.genres:[];
      for(const b of all('[data-filter]')){
        const {filter,val}=b.dataset;
        const chosen=filter==='genres'?(val==='any'?!genres.length:genres.includes(val)):(w[filter]||'any')===val;
        b.setAttribute('aria-pressed',String(chosen));
      }
      one('[data-ft=reset-selection]').disabled=nova?(!enabled||modeId==='auto'&&p.novelty===50):!Object.keys(UI.waveOptions(w)).length;
      syncPlayer();
    }
    function configure(open){
      sheet.hidden=!open;stage.hidden=open;
      toggle.setAttribute('aria-expanded',String(open));
      set(toggle.querySelector('span:not(.i)'),open?'К потоку':'Настроить');
      if(!open)toggle.focus({preventScroll:true});
      draw();
    }
    function applyFilters(patch){
      const w={...App.settings.wave,world:'any',...patch};
      Promise.resolve(App.saveWave(w)).catch(err);
    }
    draw();syncNav();
    for(const ev of ['zg:flow','online','offline','zg:performance'])window.addEventListener(ev,draw,{signal});
    if(stage){
      for(const name of ['state','queue','loading','stream'])Player.events.addEventListener(name,syncPlayer,{signal});
      Player.events.addEventListener('track',draw,{signal});
      range.addEventListener('input',()=>fill(Number(range.value)),{signal});
      range.addEventListener('change',()=>save({novelty:Number(range.value)}),{signal});
      root.addEventListener('keydown',e=>{
        if(e.key!=='Escape'||sheet.hidden)return;
        e.preventDefault();e.stopPropagation();
        configure(false);
      },{signal});
    }
    root.addEventListener('click',e=>{
      const b=e.target.closest('button');
      if(!b||b.disabled)return;
      const op=b.dataset.ft,k=b.dataset.flowToggle;
      if(k)return void save({[k]:!f.state.prefs[k]});
      if(op==='profile')return void profile(b===flowProfile?b:null).catch(err);
      if(!stage)return;
      if(b.dataset.providerChoice)selectProvider(b.dataset.providerChoice);
      if(op==='configure')configure(sheet.hidden);
      if(b.dataset.fdMode&&selected()==='nova'&&f.available&&!f.private){
        const repin=b.dataset.fdMode==='same'&&f.state.pin?.id!==Player.current?.id;
        if(b.dataset.fdMode!==f.state.prefs.mode||repin){
          save({mode:b.dataset.fdMode});
          draw();
        }
      }
      if(op==='reset-selection'){
        if(selected()==='nova')save({mode:'auto',novelty:50});
        else applyFilters({mood:'any',lang:'any',pop:'any',genres:[]});
      }
      const {filter,val}=b.dataset;
      if(filter&&selected()==='zvuk'){
        if(filter!=='genres'){
          if(b.getAttribute('aria-pressed')!=='true')applyFilters({[filter]:val});
        }else{
          const genres=new Set(App.settings.wave?.genres||[]);
          if(val==='any'&&!genres.size)return;
          if(val==='any')genres.clear();
          else if(!genres.delete(val))genres.add(val);
          applyFilters({genres:[...genres]});
        }
      }
    },{signal});
  }
  function meter(title,n,max,unit){
    const count=Math.max(0,Math.min(max,Number(n)||0));
    return '<div class="ft-measure"><div><b>'+title+'</b><span>'+count.toLocaleString('ru-RU')+unit+'</span></div>'+
      '<progress aria-label="'+title+'" max="'+max+'" value="'+count+'"></progress></div>';
  }
  function collectionProgress(ctx){
    const c=ctx.coverage||{};
    const total=c.total||Math.min(20000,App.likes?.track?.size||0);
    if(!total||ctx.prefs.private)return '';
    const counts=(label,n)=>meter(label,n,total,' из '+total.toLocaleString('ru-RU'));
    const note=f.reduced?'Фоновое изучение приостановлено для экономии ресурсов.':
      ctx.prefs.audio?'Звучание изучается постепенно, пока играет музыка.':'Анализ звучания выключен.';
    return '<div class="ft-study"><h3>Любимые треки</h3>'+counts('Учтены в профиле',c.scanned)+counts('Изучено звучание',c.sounds)+
      '<p>'+note+'</p></div>';
  }
  function comparison(s){
    if(s.prefs.private)return '';
    const v=s.shadow||{}, n=Number(v.pairs)||0;
    return '<details class="ft-comparison"><summary>Как меняется подбор</summary>'+
      '<p>Плеер сравнивает два порядка одних и тех же песен. Смотрим, как часто дослушанная или сохранённая песня стояла выше пропущенной.</p>'+
      (n?meter('С учётом настроения и открытий',v.currentPct,100,'%')+meter('Базовый порядок',v.referencePct,100,'%')+
      '<p>Сравнено пар · '+n+' &nbsp; · &nbsp; Различий в порядке · '+(v.wins+v.losses)+'</p>'+
      '<p>'+(n<30||v.wins+v.losses<10?'Разных примеров пока мало. ':'')+'Сравнение учитывает только прослушанные песни. На очередь оно не влияет.</p>':
      '<p>Для сравнения включите «Для меня» без фильтров. Результат появится, когда в одной подборке будут обе реакции.</p>')+
      '</details>';
  }
  function status(s){
    const q=s.quality||{}, sources=s.sources||[];
    const names={wave:'Поток Звука',related:'Похожие песни',radio:'Исполнители',archive:'Ваша музыка',explore:'Открытия'};
    const stats=s.metrics||[];
    const sum=k=>stats.reduce((v,r)=>v+(r[k]||0),0);
    const total=sum('total');
    const rate=(v,d=total)=>d?Math.round(v/d*100)+'%':'—';
    return `<section><div class="ft-section"><h3>Последние 30 дней</h3><span>${total} в потоке</span></div>
      <div class="ft-stats">${[['Дослушано',rate(sum('full'))],['Пропуски',rate(sum('skips'))],['Новые находки',s.discoveries||0],['Повторные включения',q.repeatPlays||0]].map(([k,v])=>`<div><strong>${v}</strong><small>${k}</small></div>`).join('')}</div>
      <p>${total?'Пропуском считаем ручной переход в первые 30 секунд. Дослушано — от 90% песни. Находки — новые треки, которые вы отметили или добавили в плейлист.':'Включите поток, чтобы увидеть, как часто вы дослушиваете песни и отмечаете новые находки.'}</p>
      ${total?`<details class="ft-quality"><summary>Как вы слушаете</summary>
        <div class="ft-statline"><b>Пропуск до 5 секунд</b><span>${rate(q.early||0)}</span></div>
        <div class="ft-statline"><b>Повтор по выбору</b><span>${sum('repeat')}</span></div>
        <div class="ft-statline"><b>Исполнители новых песен, дослушанных до конца</b><span>${q.artists||0}</span></div>
        ${q.samples?`<div class="ft-statline"><b>В среднем прослушано</b><span>${q.heard}%</span></div>
          <div class="ft-statline"><b>Дольше всего без переключения</b><span>${Math.floor(Math.round(q.run||0)/60)} мин ${Math.round(q.run||0)%60} с</span></div>
          <p>Длительность измерена для ${q.samples} из ${total} прослушиваний. Перемотка вперёд не увеличивает долю прослушанной песни.</p>`:'<p>Средняя доля прослушивания появится после первых песен с новым алгоритмом.</p>'}
        </details>`:''}
      ${sources.length?`<details class="ft-quality"><summary>Откуда приходит музыка</summary>
        ${sources.map(v=>`<div class="ft-statline"><b>${esc(names[v.source]||'Другие')}</b><span>${v.total} тр. · ${rate(v.full,v.total)} до конца · ${rate(v.skips,v.total)} пропусков</span></div>`).join('')}
        </details>`:''}
      ${comparison(s)}
      ${stats.length?`<details><summary>По режимам</summary>${stats.map(m=>`<div class="ft-statline"><b>${esc(modes[m.mode]?.[0]||'Поток')}</b><span>${m.total} тр. · ${rate(m.full,m.total)} до конца · ${m.new} новых</span></div>`).join('')}</details>`:''}</section>`;
  }
  async function profile(origin=null){
    const ctx=f.state;
    if(!ctx||origin?.hidden||origin?.disabled)return;
    if(origin)origin.disabled=true;
    try{await f.refresh()}
    finally{if(origin)origin.disabled=!f.available}
    if(ctx!==f.state||origin&&(!origin.isConnected||origin.hidden||selected()!=='nova'))return;
    const el=dialog('Профиль Nova','');
    const content=el.querySelector('.ft-body');
    function paint(){
      const p=ctx.prefs;
      content.innerHTML=`<section class="ft-prefs">
        ${p.private?'<p>Приватный режим включён. Nova не записывает реакции и не анализирует звук.</p>':''}
        <div data-flow-study>${collectionProgress(ctx)}</div>
        <div class="ft-row"><div><b>Музыка из других сервисов</b><p>${ctx.imports.length?'Учтено композиций · '+ctx.imports.length:'Загрузите список треков из Яндекс Музыки или другого плеера.'}</p></div>${button('import','upload','Импорт',p.private?'disabled':'')}</div>
        ${ctx.imports.length&&!p.private?button('forget','trash','Убрать импорт из подбора'):''}
        <details><summary>О модели YAMNet</summary><p>На этом ПК Nova сравнивает короткие фрагменты. Расход трафика до 576 КиБ за песню. Сохраняются только признаки звучания. В кэше · ${ctx.sounds||0} треков.</p><p>Модель Google для распознавания звуков. Для Zvuk Nova веса преобразованы в ONNX и сжаты до 8 бит.</p><pre style="font:12px/1.5 monospace;white-space:pre-wrap;overflow-wrap:anywhere;max-height:200px;overflow:auto" data-license></pre></details>
      </section>${status(ctx)}
      <section><div class="ft-section"><h3>Скрыто в Nova</h3><span>${ctx.choices.length}</span></div>
        ${ctx.choices.length?ctx.choices.map((c,i)=>`<div class="ft-row"><div><b>${esc(c.label)}</b><small>${c.kind==='artist'?'Исполнитель':c.kind==='later'?'До '+new Date(c.until*1000).toLocaleString('ru-RU'):'Композиция'}</small></div>
        ${button('allow','plus','Вернуть','data-index="'+i+'"')}</div>`).join(''):'<p>Здесь появятся треки и исполнители, которые вы скрыли через меню ⋯ → «Мой поток».</p>'}
      </section>
      <div class="ft-foot">${button('clear','trash','Сбросить профиль')}${button('close','check','Готово','data-primary')}</div>`;
    }
    paint();
    const updateStudy=()=>{
      if(f.state!==ctx){el.close();return}
      const box=content.querySelector('[data-flow-study]');
      if(box&&el.open)box.innerHTML=collectionProgress(ctx);
    };
    window.addEventListener('zg:flow-coverage',updateStudy);
    el.addEventListener('close',()=>window.removeEventListener('zg:flow-coverage',updateStudy),{once:true});
    el.addEventListener('toggle',async e=>{
      const pre=e.target.querySelector?.('[data-license]');
      if(!pre||!e.target.open||pre.textContent)return;
      try{pre.textContent=await window.__TAURI__.core.invoke('flow_action',{owner:ctx.owner,op:'license',data:{}})}
      catch{pre.textContent='Apache License 2.0 · https://www.apache.org/licenses/LICENSE-2.0'}
    },true);
    el.addEventListener('click',async e=>{
      const b=e.target.closest('[data-ft]'),op=b?.dataset.ft;
      if(!op||op==='close')return;
      if(op==='import'){startImport();return}
      if(op==='clear'||op==='forget'){
        const clear=op==='clear';
        content.innerHTML=`<section><h3>${clear?'Сбросить предпочтения на этом ПК?':'Убрать импортированные песни?'}</h3>
          <p>${clear?'Локальная история подбора, список скрытых треков, импорт и звуковые признаки будут удалены.':'Песни из файла больше не будут служить подсказками для потока.'} Коллекция Звука останется без изменений.</p></section>
          <div class="ft-foot">${button('cancel','close','Отмена')}${button(clear?'erase':'remove-import','trash',clear?'Сбросить':'Убрать','data-primary')}</div>`;
        return;
      }
      b.disabled=true;
      try{
        if(op==='allow')await f.refresh('allow',{target:ctx.choices[Number(b.dataset.index)].target});
        if(op==='erase')await f.refresh('clear');
        if(op==='remove-import')await f.refresh('forget_imports');
        paint();
      }catch(error){err(error);paint()}
    });
  }
  function startImport(){
    const ctx=f.state;
    const d=dialog('Импорт предпочтений',`<p>Выберите выгрузку плейлиста или вставьте список, по одной песне в строке. Из Яндекс Музыки подойдёт экспорт с именами исполнителей и названиями.</p>
      <label class="ft-file">${icon('upload')}<span>Выбрать файл · CSV, TXT, JSON, M3U</span><input type="file" accept=".json,.txt,.csv,.tsv,.m3u,.m3u8"></label>
      <textarea rows="4" placeholder="Три дня дождя — За край" aria-label="Исполнитель и название песни" maxlength="4000000"></textarea>
      <p>До 500 песен за раз. Для поиска отправим названия в Звук. Совпадения останутся в профиле на этом ПК. Лайки и плейлисты не изменятся.</p>
      <div role="status" class="ft-message"></div><div class="ft-review"></div>
      <div class="ft-foot">${button('close','close','Отмена')}${button('find','search','Найти в Звуке','data-primary')}</div>`);
    const file=d.querySelector('input'),area=d.querySelector('textarea'),report=d.querySelector('[role=status]'),review=d.querySelector('.ft-review');
    const go=d.querySelector('[data-ft=find]');
    const matches=new Map();
    const reset=()=>{
      review.replaceChildren();report.textContent='';matches.clear();
      go.dataset.ft='find';go.lastElementChild.textContent='Найти в Звуке';
    };
    area.oninput=reset;
    file.onchange=async()=>{
      reset();
      const f=file.files[0];if(!f)return;
      if(f.size>4000000){report.textContent='Выберите файл меньше 4 МБ';return}
      try{area.value=await f.text();file.parentElement.querySelector('span:last-of-type').textContent=f.name}
      catch{report.textContent='Не удалось прочитать файл'}
    };
    const valid=()=>d.open&&ctx===f.state&&!ctx.prefs.private;
    go.onclick=async()=>{
      if(go.disabled||!valid())return;
      go.disabled=file.disabled=area.disabled=true;
      try{
        if(go.dataset.ft==='apply'){
          const selected=[...review.querySelectorAll('input:checked')].map(i=>matches.get(i.value));
          if(!selected.length){report.textContent='Выберите хотя бы одну песню';return}
          await f.refresh('import',selected);
          d.close();toast('Для подбора добавлено треков · '+selected.length,{iconName:'check'});return;
        }
        let rows;
        try{rows=parse(area.value)}
        catch{report.textContent='Проверьте формат файла. Для JSON нужны название трека и имя исполнителя.';return}
        if(!rows.length){report.textContent='Укажите исполнителей и названия. Ссылок и номеров треков недостаточно.';return}
        if(rows.length>500){report.textContent='В списке больше 500 песен. Разделите его на части.';return}
        let done=0,next=0,errors=0;
        report.textContent='Ищем совпадения…';
        const worker=async()=>{
          while(next<rows.length&&valid()){
            const row=rows[next++];
            try{
              const response=await zvuk.call('search',row.title+' '+row.artist,24);
              if(!valid())return;
              let hit=match(row,response?.tracks||[]);
              if(!hit && valid()){
                await new Promise(r=>setTimeout(r,220));
                if(!valid())return;
                const again=await zvuk.call('search',row.title,24);
                if(!valid())return;
                hit=match(row,again?.tracks||[]);
              }
              if(hit&&!matches.has(String(hit.id))){
                const data={...brief(hit),title:hit.title,artist:hit.artists?.[0]?.title||row.artist};
                matches.set(data.id,data);
                review.insertAdjacentHTML('beforeend',`<label><input type="checkbox" checked value="${esc(data.id)}"><span>${esc(title(hit))}</span></label>`);
              }
            }catch{errors++}
            report.textContent='Проверено '+(++done)+' из '+rows.length+' · найдено '+matches.size;
            await new Promise(r=>setTimeout(r,240));
          }
        };
        await Promise.all([worker(),worker()]);
        if(!valid())return;
        report.textContent='Совпало '+matches.size+' из '+rows.length+(errors?' · ошибки сети '+errors:'')+(matches.size?'. Проверьте выбор.':'. Проверьте названия.');
        if(matches.size){go.dataset.ft='apply';go.lastElementChild.textContent='Добавить в профиль'}
      }catch(error){report.textContent=error.message||String(error)}
      finally{go.disabled=file.disabled=area.disabled=false}
    };
  }
  return {connect,page,menu,profile,why,selectProvider,sourceName};
})();
