'use strict';
// A playlist is a selection, never an ordered list of listening counts.
(() => {
  const YEAR = 2026;
  const fields = {
    minutes:'Минут за год', genre:'Любимый жанр',
    hit:'Любимый трек', hitMinutes:'Минут с этим треком',
    by:'Исполнители любимого трека', artist:'Любимый исполнитель',
    first:'Первый трек', firstBy:'Кто исполняет первый трек'
  };
  const numeric = k => k === 'minutes' || k === 'hitMinutes';
  const fmt = n => Number(n).toLocaleString('ru-RU');
  const norm = s => String(s || '').normalize('NFKC').toLowerCase().replace(/ё/g,'е').replace(/[^\p{L}\d]/gu,'');
  const minutes = s => Number(s.replace(/\s/g,''));
  const attempted = new Set();

  function ordered(playlist, year) {
    if (year !== YEAR || String(playlist?.id) !== '10' ||
        !/(?:^|\D)2026(?:\D|$)/.test(playlist.title) || !/итоги/i.test(playlist.title) || !Array.isArray(playlist.tracks)) return [];
    const tracks = playlist.tracks.filter(t => t?.id && t.title);
    if (!Array.isArray(playlist.trackIds) || !playlist.trackIds.length) return tracks;
    const index = new Map(tracks.map(t=>[String(t.id),t]));
    return playlist.trackIds.map(id=>index.get(String(id))).filter(Boolean);
  }
  function candidates(ctx) {
    return [...new Map([...(ctx.tracks || []), ...ctx.stats.topTracks.map(v=>v.track)].map(t=>[String(t.id),t])).values()];
  }
  function findSong(rows, title, by) {
    const name=norm(title), author=norm(by);
    if (!name || !author) return null;
    const same=rows.filter(t=>norm(t.title)===name && (t.artists || []).some(a=>{
      const artist=norm(a.title);
      return artist && (artist===author || author===norm(artistsText(t.artists)) || by.split(/[,;&]/).some(n=>norm(n)===artist));
    }));
    return same.length === 1 ? same[0] : null;
  }
  function agrees(data, tracks) {
    return data?.source==='sber' && data.minutes>0 && data.artist && data.hit &&
      !!findSong(tracks,data.hit,data.by) &&
      tracks.some(t=>t.artists?.some(a=>norm(a.title)===norm(data.artist)));
  }
  // Prefer repeated OCR results. Never infer personal minutes from track length.
  function recognize(images, tracks) {
    const out={};
    const pick=(lines, pattern)=>{
      for (let i=1;i<lines.length;i++) if(pattern.test(lines[i])) {
        const word=lines[i-1].trim();
        if (word && word.length<=150 && !/^\d+[\/:]/.test(word)) return word;
      }
    };
    for(const variants of images) {
      const blocks=variants.map(lines=>lines.join(' '));
      const text=blocks.join('\n');
      if(/\b20\d\d\s*год/iu.test(text) && !/2026\s*год/iu.test(text))continue;
      if(/слушали музыку|звучал он|звучал в 2026/i.test(text)) {
        const total=/слушали музыку/i.test(text);
        if(total && !/2026/.test(text)) continue;
        const values=blocks.map(t=>t.match(/(?:^|\s)(\d[\d\s]{0,9})\s*минут/i)?.[1]).filter(Boolean).map(minutes);
        const value=values.find(n=>n>0 && n<=527040 && values.filter(m=>m===n).length>=2);
        if(value)out[total?'minutes':'hitMinutes']=value;
      } else if(/любимый жанр/i.test(text)) {
        out.genre=variants.map(v=>pick(v,/любимый жанр/i)).find(Boolean);
      } else if(/популярный исполнитель/i.test(text)) {
        const matched=variants.map(v=>pick(v,/популярный исполнитель/i)).filter(Boolean);
        const names=tracks.flatMap(t=>(t.artists||[]).map(a=>a.title));
        out.artist=names.find(n=>matched.some(t=>norm(t)===norm(n))) || matched[0];
      } else if(/любимый трек|первый трек/i.test(text)) {
        const first=/первый трек/i.test(text);
        const texts=blocks.map(norm);
        const lines=new Set(variants.flat().map(norm));
        const matched=tracks.filter(t=>{
          const name=norm(t.title);
          return name && (lines.has(name) || (name.length>=7 && texts.some(text=>text.includes(name))));
        }).filter(t=>norm(t.title).length>=7 || t.artists?.some(a=>lines.has(norm(a.title))))
          .sort((a,b)=>b.title.length-a.title.length);
        const t=matched[0];
        if(t) {
          out[first?'first':'hit']=t.title;
          out[first?'firstBy':'by']=artistsText(t.artists);
        } else {
          out[first?'first':'hit']=variants.map(v=>pick(v,/любимый трек|первый трек/i)).find(Boolean);
        }
      }
    }
    return Object.fromEntries(Object.entries(out).filter(([,v])=>v));
  }

  function picture(t) {
    const src=t && cover(t,160);
    return `<span class="yr-art" aria-hidden="true">${icon('note')}${src?`<img loading="lazy" decoding="async" alt="" src="${esc(src)}">`:''}</span>`;
  }
  function highlights(ctx) {
    const f=ctx.saved;
    if(!f)return '';
    const data=candidates(ctx);
    const item=(tag,title,sub,kind,by)=>{
      if(!title)return '';
      const match=kind && findSong(data,title,by);
      const song=match && !ctx.stats.events.some(e=>e.hasAlternateIds && String(e.track.id)===String(match.id)) && match;
      const inner=`${song?picture(song):''}<span><small>${tag}</small><strong>${esc(title)}</strong>${sub?`<span>${esc(sub)}</span>`:''}</span>`;
      return song?`<button class="y26-item" data-fact-song="${kind}" aria-label="Слушать ${esc(title)}">${inner}${icon('play')}</button>`:`<div class="y26-item">${inner}</div>`;
    };
    const time=f.minutes?`<div class="y26-time"><small>Музыка за год</small><strong>${fmt(f.minutes)} <span>мин</span></strong>
      <span>${Math.floor(f.minutes/60)} ч ${f.minutes%60} мин</span></div>`:'';
    return `<div class="y26-facts">
      <div class="y26-header"><b>${icon('sparkle')}${f.source==='sber'?'Итоги Сбера':'Мои итоги'} · ${YEAR}</b>
      <button data-annual-edit>${icon('edit')}Изменить</button></div>
      <div class="y26-grid">${time}
        ${item('Любимый трек'+(f.hitMinutes?' · '+fmt(f.hitMinutes)+' мин':''),f.hit,f.by,'hit',f.by)}
        ${item('Исполнитель',f.artist,'')}
        ${item('Первый трек',f.first,f.firstBy,'first',f.firstBy)}
        ${item('Любимый жанр',f.genre,'')}
      </div></div>`;
  }
  const live=ctx=>ctx.root.isConnected && ctx.profile===App.profile && !ctx.disposed;
  function paint(ctx) {
    if(!live(ctx))return;
    const el=ctx.root.querySelector('.y26');
    const n=ctx.tracks.length;
    const pl=n?`<div class="y26-pick">
      <button class="y26-mix" data-show-yearlist title="Открыть подборку Звука">
        <span class="y26-stack">${ctx.tracks.slice(0,3).reverse().map(picture).join('')}</span>
        <span><strong>Ваши итоги ${YEAR}</strong><small>Плейлист Звука · ${fmt(n)} ${plural(n,'трек','трека','треков')}</small></span>
        ${icon('chevronRight')}</button>
      <button class="yr-btn compact" data-year-play="0">${icon('play')}Слушать подборку</button>
    </div>`:'';
    el.innerHTML=highlights(ctx)+`<div class="y26-bar">${pl}${ctx.account && !ctx.saved?`<button class="yr-btn compact" data-annual-edit>${icon('sparkle')}Дополнить итоги</button>`:''}</div>`+
      (ctx.busy?'<p role="status">Проверяем музыкальные итоги Сбера…</p>':'');
    el.hidden=!(pl || ctx.account);
  }
  async function save(ctx,data) {
    if(!live(ctx))return;
    await window.zvuk.recap.highlights(ctx.account.owner,data);
    if(!live(ctx))return;
    ctx.saved=data;
    ctx.account.suppressed=!data;
    paint(ctx);
  }
  async function sync(ctx,manual) {
    if(!live(ctx) || ctx.busy || !ctx.account.existing || App.settings.recapEnabled===false)return;
    const {owner}=ctx.account;
    if(!manual && (ctx.account.suppressed || ctx.saved || !ctx.account.linked || attempted.has(owner) || !ctx.tracks.length))return;
    attempted.add(owner);
    ctx.busy=true;
    paint(ctx);
    try {
      const data=await window.zvuk.recap.fromSber(owner,manual);
      if(!live(ctx) || !data || App.settings.recapEnabled===false)return;
      if(manual)return data;
      if(!ctx.saved && !ctx.dialog && !ctx.account.suppressed && agrees(data,ctx.tracks)) await save(ctx,data);
    } finally {ctx.busy=false;paint(ctx);}
  }

  function edit(ctx) {
    if(ctx.dialog || !ctx.account)return;
    const dialog=ctx.dialog=document.createElement('dialog');
    const syncable=ctx.account.existing && App.settings.recapEnabled!==false;
    dialog.className='yr y26-dialog';
    dialog.setAttribute('aria-labelledby','yearHighlights');
    dialog.innerHTML=`<form>
      <header class="y26-header"><h2 id="yearHighlights">Итоги ${YEAR} в Звуке</h2>
      <button type="button" class="yr-round" data-cancel aria-label="Закрыть">${icon('close')}</button></header>
      <p>Дополните историю Nova музыкальными карточками Сбера. Данные сохранятся только в этом профиле на компьютере.</p>
      <div class="y26-actions">
        ${syncable?`<button type="button" class="yr-btn compact" data-fetch>${icon('refresh')}Получить из Сбера</button>`:''}
        ${ctx.account.windows?`<button type="button" class="yr-btn compact" data-images>${icon('image')}Выбрать снимки</button>`:''}
      </div>
      <p role="status">${syncable?'Повторный вход не потребуется. ':''}${ctx.account.windows?'Можно выбрать до восьми PNG или JPEG. Снимки обрабатываются на ПК.':'Можно заполнить только нужные поля.'}</p>
      <div class="y26-inputs">${Object.entries(fields).map(([key,title])=>`<label>${title}<input autocomplete="off" name="${key}" ${numeric(key)?'inputmode="numeric" maxlength="10"':'maxlength="280"'}></label>`).join('')}</div>
      <footer class="y26-actions">${ctx.saved?'<button type="button" data-clear>Убрать дополнения</button>':''}
        <button type="button" class="yr-btn compact" data-cancel>Отмена</button>
        <button type="submit" class="yr-btn primary">Сохранить</button></footer>
    </form>`;
    document.body.append(dialog);
    const form=dialog.querySelector('form'), status=form.querySelector('[role=status]');
    const set=(data,replace=false)=>{for(const k of Object.keys(fields)) if(data?.[k] || replace)form.elements.namedItem(k).value=data?.[k] || '';};
    set(ctx.saved);
    let source=ctx.saved?.source || 'cards', busy=false;
    const busyOn=flag=>{
      busy=flag;
      for(const b of form.querySelectorAll('button:not([data-cancel]),input'))b.disabled=flag;
    };
    dialog.addEventListener('close',()=>{dialog.remove();ctx.dialog=null;},{once:true});
    dialog.addEventListener('input',()=>{source='cards';});
    dialog.addEventListener('keydown',e=>e.stopPropagation());
    form.addEventListener('click',async e=>{
      const b=e.target.closest('button');
      if(!b || b.type==='submit')return;
      if(b.hasAttribute('data-cancel'))return dialog.close();
      if(busy)return;
      if(b.hasAttribute('data-clear')){
        if(!b.dataset.again){b.dataset.again='true'; b.textContent='Подтвердить удаление';status.textContent='Очистятся только дополнительные поля этого года. История сохранится.';return;}
        busyOn(true);
        try {attempted.add(ctx.account.owner);await save(ctx,null);dialog.close();}
        catch{status.textContent='Не удалось удалить дополнения.';}
        finally{busyOn(false);}
        return;
      }
      busyOn(true);
      try {
        if(b.hasAttribute('data-images')){
          status.textContent='Читаем снимки на этом компьютере…';
          const images=await window.zvuk.recap.cards(ctx.account.owner);
          if(!images){status.textContent='Выбор отменён.';return;}
          const result=recognize(images,candidates(ctx));
          set(result);source='cards';
          status.textContent=Object.keys(result).length?'Проверьте распознанные значения. Пропущенные поля можно дописать.':'Не удалось прочитать музыкальные карточки. Попробуйте снимок целиком или заполните поля вручную.';
        }else if(b.hasAttribute('data-fetch')){
          status.textContent='Проверяем, доступны ли ваши карточки Сбера…';
          const result=await sync(ctx,true);
          if(!result){status.textContent='Карточки Сбера сейчас недоступны. Выберите снимки или заполните поля вручную.';return;}
          set(result,true);source='sber';
          status.textContent='Проверьте, что это ваши итоги, и сохраните их.';
        }
      }catch{status.textContent='Дополнения недоступны. Можно заполнить поля вручную.';}
      finally{busyOn(false);}
    });
    form.onsubmit=async e=>{
      e.preventDefault();
      if(busy || !live(ctx))return;
      const f={source};
      for(const [key,title] of Object.entries(fields)){
        const field=form.elements.namedItem(key), v=field.value.trim();
        if(!v)continue;
        if(numeric(key) && (!/^[\d\s]+$/.test(v) || minutes(v)<1 || minutes(v)>527040)){
          status.textContent='Укажите целое число минут в поле «'+title+'».';field.focus();return;
        }
        f[key]=numeric(key)?minutes(v):v;
      }
      if(Object.keys(f).length<2){status.textContent='Заполните хотя бы одно поле.';return;}
      if(f.hitMinutes && !f.hit){status.textContent='Укажите название любимой песни.';return;}
      if(f.hitMinutes>f.minutes){status.textContent='Время с одним треком превышает общее.';return;}
      if((f.by && !f.hit) || (f.firstBy && !f.first)){status.textContent='Укажите название песни рядом с её исполнителем.';return;}
      busyOn(true);
      try{await save(ctx,f);dialog.close();}
      catch{status.textContent='Проверьте данные и повторите сохранение.';}
      finally{busyOn(false);}
    };
    dialog.showModal();
  }
  function show(ctx) {
    let list=ctx.root.querySelector('.y26-list');
    if(list){list.remove();return;}
    list=document.createElement('section');
    list.className='y26-list';
    ctx.root.querySelector('.y26').after(list);
    const draw=limit=>{
      list.innerHTML=`<div class="yr-rowhead"><h3>В порядке плейлиста Звука</h3>
        <button class="yr-round" aria-label="Свернуть подборку" data-show-yearlist>${icon('close')}</button></div>
        <div class="yr-list">${ctx.tracks.slice(0,limit).map((t,i)=>`<button class="yr-row" data-year-play="${i}">
        <b class="yr-no">${i+1}</b>${picture(t)}<span class="yr-name"><strong>${esc(t.title)}</strong><small>${esc(artistsText(t.artists))}</small></span>${icon('play')}</button>`).join('')}</div>
        ${limit<ctx.tracks.length?`<button class="yr-btn yr-more">Показать ещё ${icon('chevronDown')}</button>`:''}`;
      const more=list.querySelector('.yr-more');
      if(more)more.onclick=()=>{draw(limit+20);list.querySelector(`[data-year-play="${limit}"]`)?.focus({preventScroll:true});};
    };
    draw(10);
    list.querySelector('[data-year-play]')?.focus({preventScroll:true});
    list.scrollIntoView({block:'start'});
  }
  let current=null;
  function dispose() {
    if(!current)return;
    current.disposed=true;
    current.dialog?.close();
    current=null;
  }
  function mount(root,base) {
    if(base.year!==YEAR || !App.profile || App.demo || !window.zvuk.recap.annual)return;
    const ctx=current={root,profile:App.profile,tracks:[],stats:base.stats};
    root.addEventListener('click',e=>{
      const b=e.target.closest('button');
      if(!b || !live(ctx))return;
      const d=b.dataset;
      if('annualEdit' in d)edit(ctx);
      if('showYearlist' in d)show(ctx);
      if('yearPlay' in d && ctx.tracks[Number(d.yearPlay)])Player.playList(ctx.tracks,Number(d.yearPlay),{kind:'playlist',id:'10',title:'Ваши итоги '+YEAR});
      if(d.factSong){
        const k=d.factSong;
        const t=findSong(candidates(ctx),ctx.saved[k],ctx.saved[k==='hit'?'by':'firstBy']);
        if(t)Player.playList([t],0,{kind:'recap',title:'Итоги '+YEAR});
      }
    });
    const details=window.zvuk.recap.annual().then(account=>{
      if(!live(ctx) || !account)return;
      ctx.account=account;
      ctx.saved=account.saved;
      paint(ctx);
    });
    const playlist=ctx.profile.offline ? null : window.zvuk.call('getPlaylist','10').then(p=>{
      if(!live(ctx))return;
      ctx.tracks=ordered(p,base.year);
      paint(ctx);
    });
    Promise.allSettled([details,playlist]).then(()=>{
      if(live(ctx) && ctx.account && !ctx.dialog)sync(ctx,false).catch(()=>{});
    });
  }
  window.RecapAnnual={mount,dispose,_test:{ordered,findSong,recognize,agrees}};
})();
