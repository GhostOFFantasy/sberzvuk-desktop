'use strict';
window.FlowUI=(()=>{
  const {modes,parse,match,brief}=FlowCore;
  const f=MyFlow;
  const err=e=>toast(e?.message||String(e)||'Не удалось настроить подбор',{error:true});
  const save=p=>f.change(p).catch(err);
  const title=t=>artistsText(t.artists)+' · '+t.title;
  const button=(act,ico,label,extra='')=>`<button type="button" class="ft-action" data-ft="${act}" ${extra}>${icon(ico)}<span>${esc(label)}</span></button>`;
  const reason=t=>{
    const row=t?._flow;
    const seed=row?.title?'«'+row.title+'»':'ваши недавние треки';
    return ({
      sound:'Локальная нейросеть нашла сходство в звучании с треками, которые вам нравятся или выбраны для потока. Подбор учитывает тембр, инструменты и ритм.',
      related:'Звук нашёл эту песню среди похожих на '+seed+'.',
      radio:'Эта песня попала в подборку радио исполнителя '+seed+'.',
      wave:'Звук предложил этот трек в вашем персональном потоке с учётом выбранных фильтров.',
      explore:'Редкая находка из рекомендаций Звука за пределами популярных песен.',
      liked:'Вы уже добавили эту песню в любимые.',
      old:'Песня из вашей истории прослушиваний.',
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
    const el=dialog('Почему этот трек?',`<div class="ft-song"><div>${icon('note')}</div>
      <div><strong>${esc(t.title)}</strong><small>${esc(artistsText(t.artists))}</small></div></div>
      <p class="ft-why">${esc(reason(t))}</p>
      ${val?`<div class="ft-tags"><span>${esc(modes[val.mode]?.[0]||f.mode)}</span><span>${val.known?'Знакомое':'Открытие'}</span>${val.similar!=null?'<span>Учтено звучание</span>':''}</div>`:''}
      <div class="ft-foot">${button('profile','eq','Профиль потока')}${button('close','check','Понятно','data-primary')}</div>`);
    el.querySelector('[data-ft="profile"]').onclick=()=>profile().catch(err);
  }
  const texts={more:'Будет больше похожей музыки',less:'Будет меньше похожей музыки',later:'Скрыто на сутки',block:'Песня скрыта в потоке',artist:'Исполнитель скрыт в потоке'};
  async function mark(t,k,artist){
    await f.feedback(t,k,artist);
    const c=f.state?.choices?.[0];
    const undo=['artist','later','block'].includes(k)&&c;
    toast(texts[k],{iconName:'wave',ms:4800,...(undo?{action:'Отменить',onAction:()=>f.refresh('allow',{target:c.target}).catch(err)}:{})});
  }
  function menu(t){
    const feedback=(label,icon,kind,artist)=>({label,icon,onClick:()=>mark(t,kind,artist).catch(err)});
    return [
      ...(t._flow?[{label:'Почему этот трек?',icon:'compass',onClick:()=>why(t)}]:[]),
      ...(!f.private?[
        feedback('Больше такого','plus','more'),feedback('Меньше такого','hide','less'),
        {label:'В таком же духе',icon:'wave',onClick:()=>f.startSimilar(t).catch(err)},
        {sep:true},feedback('Не сейчас · на сутки','clock','later'),feedback('Не предлагать трек','close','block'),
        ...(t.artists||[]).filter(a=>a.id).slice(0,4).map(a=>feedback('Не предлагать · '+a.title,'mic','artist',a))
      ]:[]),
      {label:f.private?'Приватное прослушивание':'Профиль потока',icon:f.private?'lock':'settings',onClick:()=>profile().catch(err)}
    ];
  }
  const quick=['auto','discover','favorites'];
  function shortcuts(){
    return `<div class="nh-moods ft-shortcuts" role="group" aria-label="Режим потока">
      ${quick.map(k=>`<button type="button" data-mode="${k}" title="${esc(modes[k][1])}">${icon(modes[k][2])}${modes[k][0]}</button>`).join('')}
      <button type="button" data-ft="modes" aria-haspopup="menu" aria-label="Все режимы подбора">Ещё ${icon('chevronDown')}</button>
      <button type="button" data-ft="resume" hidden>${icon('lock')}Вернуть подбор</button>
    </div>`;
  }
  function playing(){
    return `<div class="ft-now" hidden>
      ${button('why','compass','Почему этот трек?')}
      ${button('more','plus','Больше такого')}
      ${button('less','minus','Меньше такого')}
    </div>`;
  }
  function editor(){
    const group=(key,name,list)=>`<div class="ft-group"><h3>${name}</h3><div role="group" aria-label="${name}">
      ${list.map(o=>`<button type="button" data-act="wave-set" data-key="${key}" data-val="${o.id}">${icon(o.icon)}${o.label}</button>`).join('')}</div></div>`;
    return `<section class="ft-editor" aria-label="Подбор музыки">
      ${playing()}
      <div class="ft-head"><h2 tabindex="-1">Режим подбора</h2>
        <button class="ft-top-link" type="button" data-ft="profile">${icon('user')}Профиль потока</button>
        <button class="ft-top-link" type="button" data-flow-toggle="audio" aria-label="Сходство по звучанию">${icon('wave')}<span></span></button>
        <button class="ft-privacy" type="button" data-flow-toggle="private">${icon('lock')}Приватный режим<i></i></button>
      </div>
      <div class="ft-info" role="status" hidden></div>
      <div class="ft-grid" role="group" aria-label="Режим подбора">
        ${Object.entries(modes).map(([k,[name,text,ico]])=>`<button type="button" data-mode="${k}">
          <span class="ft-emblem">${icon(ico)}</span>
          <span><b>${name}</b><small>${text}</small></span><span class="ft-tick">${icon('check')}</span></button>`).join('')}
      </div>
      <div class="ft-mix">
        <div><label for="ft-balance">Баланс музыки</label><small id="ft-note"></small></div>
        <div class="ft-control"><span>Знакомое</span><input id="ft-balance" type="range" min="0" max="100" step="5" aria-describedby="ft-note" aria-label="Приоритет новой музыки"><span>Новое</span>
          <output for="ft-balance"></output></div>
        <button type="button" data-ft="balance" title="Вернуть баланс к 50%" aria-label="Вернуть баланс к 50%">${icon('repeat')}</button>
      </div>
      <details class="ft-filters">
        <summary>${icon('eq')}<b>Фильтры</b><span></span>${icon('chevronDown')}</summary>
        ${group('mood','Настроение',UI.MOODS)}${group('lang','Язык',UI.LANGS)}${group('pop','Популярность',UI.POPS)}
        <div class="ft-group"><h3>Жанры</h3><div role="group" aria-label="Жанры">
          <button type="button" data-act="wave-genre" data-val="__clear">Все</button>
          ${UI.GENRES.map(([id,name])=>`<button type="button" data-act="wave-genre" data-val="${id}">${name}</button>`).join('')}
        </div></div>
        <button type="button" data-ft="unfilter">Сбросить фильтры</button>
        <p>С фильтрами поток подбирает музыку из выдачи Звука. Сбросьте их, чтобы добавить песни из истории, коллекции и радио исполнителей.</p>
      </details>
    </section>`;
  }
  const describeFilters=()=>Object.keys(UI.waveOptions()).length?UI.waveSummary().replace(/^Настроено: /,''):'';
  function syncNav(){
    const nav=document.getElementById('flowNavMode');
    if(!nav)return;
    nav.hidden=!f.available;
    nav.textContent=f.private?'Приватно':f.state?.prefs.mode==='same'?'Похожие':f.mode;
    nav.closest('button').title='Мой поток · '+f.mode;
  }
  window.addEventListener('zg:flow',syncNav);
  function connect(root,signal){
    if(!root)return;
    const one=q=>root.querySelector(q);
    const all=q=>root.querySelectorAll(q);
    const range=one('#ft-balance');
    const now=one('.ft-now');
    let last=null;
    function fill(n){
      range.value=n;
      range.style.setProperty('--pct',n+'%');
      range.setAttribute('aria-valuetext','Приоритет новой музыки '+n+'%');
      one('.ft-control output').value=n+'%';
    }
    const put=(sel,value)=>{
      const el=one(sel);
      if(el&&el.textContent!==value)el.title=el.textContent=value;
    };
    function syncSong(){
      if(!now)return;
      const t=Player.source?.kind==='wave'?Player.current:null;
      now.hidden=!t||!f.available||f.private;
      last=t;
      for(const b of now.querySelectorAll('[data-ft]')){
        b.hidden=!f.available||(b.dataset.ft==='why'?!t?._flow:f.private);
        b.title=b.textContent.trim();b.setAttribute('aria-label',b.title);
      }
    }
    function draw(){
      const ctx=f.state,ready=f.available,p=ctx?.prefs||{};
      const priv=f.private,enabled=ready&&!priv;
      const mode=p.mode||'auto',fixed=mode==='discover';
      const n=fixed?100:p.novelty??50;
      const filters=describeFilters();
      const brief=[f.mode,enabled&&!fixed?'Новизна '+n+'%':'',filters].filter(Boolean).join('  ·  ');
      put('[data-flow-summary]',brief);
      put('[data-field="flow-mode"] .ns-label small',brief);
      const paused=priv||f.reduced;
      const sound=!p.audio?'Отключено':paused?'Анализ приостановлен':'Включено';
      put('[data-flow-toggle=audio] span:not(.i)',!p.audio?'Анализ выключен':paused?'Анализ на паузе':'По звучанию');
      put('[data-field="flow-audio"] .ns-label small',!ready?'Нужен профиль Звука':priv?'Приостановлено в приватном режиме':f.reduced?'Анализ приостановлен в режиме экономии или без сети':'Нейросеть сравнивает короткие фрагменты на этом ПК');
      put('[data-field="flow-profile"] .ns-label small',ready?'Импорт, статистика и скрытая музыка':'Нужен профиль Звука');
      all('[data-flow-toggle]').forEach(b=>{
        const k=b.dataset.flowToggle;
        b.disabled=!ready||(priv&&k==='audio');
        b.setAttribute(b.getAttribute('role')==='switch'?'aria-checked':'aria-pressed',String(!!p[k]));
        b.title=k==='audio'?'Сходство по звучанию · '+sound:'Приостановить обучение и анализ на этом ПК';
      });
      all('[data-ft=profile]').forEach(b=>b.disabled=!ready);
      const home=one('.ft-shortcuts');
      if(home){
        home.hidden=!ready;
        one('[data-ft=resume]').hidden=!priv;
        const more=one('[data-ft=modes]');
        more.hidden=priv;
        more.setAttribute('aria-pressed',String(!quick.includes(mode)));
      }
      all('[data-mode]').forEach(b=>{
        if(home)b.hidden=priv;
        b.disabled=!enabled;
        b.setAttribute('aria-pressed',String(enabled&&mode===b.dataset.mode));
      });
      if(range){
        const anchor=ctx?.pin||(mode==='same'?Player.current:null);
        put('[data-mode=same] small',enabled&&mode==='same'&&anchor?'По треку «'+anchor.title+'»':modes.same[1]);
        const el=one('.ft-info');
        el.hidden=enabled;
        el.textContent=priv?'Приватный режим не сохраняет ваши действия в профиле потока. Звук ведёт историю отдельно.':
          'Персональные режимы доступны после подключения профиля Звука. Пока можно выбрать фильтры.';
        one('.ft-grid').hidden=one('.ft-mix').hidden=!enabled;
        if(document.activeElement!==range||!range.matches(':active'))fill(n);
        range.disabled=fixed||!enabled;
        one('[data-ft=balance]').disabled=fixed||n===50;
        put('#ft-note',fixed?'В «Открытиях» звучат только новые треки':'Влияет на следующие треки. Доля может меняться.');
        put('.ft-filters summary span:not(.i)',filters?filters[0].toUpperCase()+filters.slice(1):'Настроение, язык, популярность и жанры');
        one('[data-ft=unfilter]').disabled=!filters;
        const w=App.settings.wave||{};
        all('[data-act=wave-set]').forEach(b=>b.setAttribute('aria-pressed',String((w[b.dataset.key]||'any')===b.dataset.val)));
        all('[data-act=wave-genre]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.val==='__clear'?!w.genres?.length:!!w.genres?.includes(b.dataset.val))));
      }
      syncSong();
    }
    draw();syncNav();
    window.addEventListener('zg:flow',draw,{signal});
    for(const name of ['offline','online','zg:performance'])window.addEventListener(name,draw,{signal});
    if(now)Player.events.addEventListener('track',draw,{signal});
    root.addEventListener('click',e=>{
      const b=e.target.closest('button');
      if(!b||b.disabled)return;
      const op=b.dataset.ft,k=b.dataset.flowToggle;
      if(k)return void save({[k]:!f.state.prefs[k]});
      if(b.dataset.mode)return void save({mode:b.dataset.mode});
      if(op==='profile')profile().catch(err);
      if(op==='unfilter')App.saveWave({mood:'any',lang:'any',pop:'any',genres:[]});
      if(op==='editor'){
        const h=one('.ft-head h2');
        h.focus({preventScroll:true});h.scrollIntoView({block:'start',behavior:document.body.matches('.reduce-motion,.perf-eco')?'instant':'smooth'});
      }
      if(op==='balance')save({novelty:50});
      if(op==='resume')save({private:false});
      if(op==='modes'){
        e.stopPropagation();
        const box=b.getBoundingClientRect();
        openMenu(box.left,box.bottom+7,Object.entries(modes).map(([id,[label,,ico]])=>({
          label,icon:id===f.state.prefs.mode?'check':ico,onClick:()=>save({mode:id})
        })),{trigger:b});
      }
      if(op==='why'&&last)why(last);
      if((op==='more'||op==='less')&&last)mark(last,op).catch(err);
    },{signal});
    range?.addEventListener('input',()=>fill(Number(range.value)),{signal});
    range?.addEventListener('change',()=>save({novelty:Number(range.value)}),{signal});
  }
  function status(s){
    const stats=s.metrics||[];
    const sum=k=>stats.reduce((v,r)=>v+(r[k]||0),0);
    const total=sum('total');
    const rate=(v,d=total)=>d?Math.round(v/d*100)+'%':'—';
    return `<section><div class="ft-section"><h3>Последние 30 дней</h3><span>${total} в потоке</span></div>
      <div class="ft-stats">${[['Дослушано',rate(sum('full'))],['Пропуски',rate(sum('skips'))],['Новые находки',s.discoveries||0],['Повторы',sum('repeat')]].map(([k,v])=>`<div><strong>${v}</strong><small>${k}</small></div>`).join('')}</div>
      <p>${total?'Пропуском считаем ручной переход в первые 30 секунд. Дослушано — от 90% песни. Находки — новые треки, которые вы отметили или добавили в плейлист.':'Включите поток, чтобы увидеть, как часто вы дослушиваете песни и отмечаете новые находки.'}</p>
      ${stats.length?`<details><summary>По режимам</summary>${stats.map(m=>`<div class="ft-statline"><b>${esc(modes[m.mode]?.[0]||'Поток')}</b><span>${m.total} тр. · ${rate(m.full,m.total)} до конца · ${m.new} новых</span></div>`).join('')}</details>`:''}</section>`;
  }
  async function profile(){
    await f.refresh();
    const ctx=f.state;
    const el=dialog('Профиль потока','');
    const content=el.querySelector('.ft-body');
    function paint(){
      const p=ctx.prefs;
      content.innerHTML=`<section class="ft-prefs">
        <label><div><b>Приватное прослушивание</b><p>Плеер не обучает подбор и не анализирует звук. История и лайки в самом Звуке управляются сервисом.</p></div><input type="checkbox" role="switch" data-option="private" ${p.private?'checked':''}></label>
        <label><div><b>Сходство по звучанию</b><p>Нейросеть на этом ПК сравнивает короткие фрагменты. До 576 КБ за песню в потоке. Сохраняются только признаки. ${f.reduced?'Сейчас анализ приостановлен.':''}</p>
        <small>В кэше · ${ctx.sounds||0} треков</small></div><input type="checkbox" role="switch" data-option="audio" ${p.audio?'checked':''} ${p.private?'disabled':''}></label>
        <div class="ft-row"><div><b>Музыка из других сервисов</b><p>${ctx.imports.length?'Учтено композиций · '+ctx.imports.length:'Загрузите список треков из Яндекс Музыки или другого плеера.'}</p></div>${button('import','upload','Импорт',p.private?'disabled':'')}</div>
        ${ctx.imports.length&&!p.private?button('forget','trash','Убрать импорт из подбора'):''}
        <details><summary>О модели YAMNet</summary><p>Модель Google для распознавания звуков. Для Zvuk Nova веса преобразованы в ONNX и сжаты до 8 бит.</p><pre style="font:12px/1.5 monospace;white-space:pre-wrap;overflow-wrap:anywhere;max-height:200px;overflow:auto" data-license></pre></details>
      </section>${status(ctx)}
      <section><div class="ft-section"><h3>Скрыто в потоке</h3><span>${ctx.choices.length}</span></div>
        ${ctx.choices.length?ctx.choices.map((c,i)=>`<div class="ft-row"><div><b>${esc(c.label)}</b><small>${c.kind==='artist'?'Исполнитель':c.kind==='later'?'До '+new Date(c.until*1000).toLocaleString('ru-RU'):'Композиция'}</small></div>
        ${button('allow','plus','Вернуть','data-index="'+i+'"')}</div>`).join(''):'<p>Здесь появятся треки и исполнители, которые вы скрыли через меню ⋯ → «Мой поток».</p>'}
      </section>
      <div class="ft-foot">${button('clear','trash','Сбросить профиль')}${button('close','check','Готово','data-primary')}</div>`;
    }
    paint();
    el.addEventListener('toggle',async e=>{
      const pre=e.target.querySelector?.('[data-license]');
      if(!pre||!e.target.open||pre.textContent)return;
      try{pre.textContent=await window.__TAURI__.core.invoke('flow_action',{owner:ctx.owner,op:'license',data:{}})}
      catch{pre.textContent='Apache License 2.0 · https://www.apache.org/licenses/LICENSE-2.0'}
    },true);
    el.addEventListener('change',async e=>{
      const k=e.target.dataset.option;
      if(!k)return;
      e.target.disabled=true;
      try{await f.change({[k]:e.target.checked})}catch(error){err(error)}
      if(el.open)paint();
    });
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
  return {connect,editor,shortcuts,menu,profile,why};
})();
