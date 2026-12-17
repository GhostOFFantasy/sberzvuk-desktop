'use strict';
// Решения и импортированные файлы изолированы по профилю. Сетевые адреса не записываются в очередь.
window.Originals = (() => {
  const { norm, synthetic, virtual, sourceNames, roman } = OriginalCatalog;
  const defaults = () => ({enabled:false,auto:true,restore:true,lyrics:true,marks:true,community:true,picks:{},files:{},pinned:{},remembered:{}});
  let opt=defaults(), owner='', index=null, pending=null, generation=0, status='', dbPromise, dialog;
  const failed=new Set(), unavailable=new Map();
  const key = ()=>'nova.originals.v1.'+owner;
  const active = ()=>!!opt.enabled && !window.ZG_MOBILE;
  const same = (a,b)=>String(a)===String(b);
  function init() {
    audits.clear();
    generation++; pending=null; index=null; status=''; failed.clear(); unavailable.clear(); close();
    owner=String(App.profile?.id ?? App.profile?.userId ?? 'guest');
    try { opt={...defaults(), ...JSON.parse(localStorage.getItem(key())||'{}')}; }
    catch { opt=defaults(); }
    if (active() && opt.community) void load();
  }
  function save() {
    try { localStorage.setItem(key(),JSON.stringify(opt)); }
    catch { toast('Не удалось сохранить настройки версий. Проверьте свободное место.',{error:true}); }
  }
  function disconnect() {
    audits.clear();
    generation++; owner=''; pending=null; index=null; opt=defaults(); status=''; failed.clear(); unavailable.clear(); close();
  }
  function load(force=false) {
    if (!active() || !opt.community) return Promise.resolve(null);
    if (pending) return pending;
    const seq=generation;
    status='Загружаем каталог… При первом запуске это может занять минуту.';
    pending=window.zvuk.originals(force).then(async data=>{
      if (seq!==generation || !active() || !opt.community) return null;
      const next=await OriginalCatalog.indexAsync(data);
      if(seq!==generation || !active() || !opt.community)return null;
      if(!next.stats.records)throw Error('Не удалось прочитать каталог');
      index=next;
      const n=next.stats.records;
      if(force){unavailable.clear();failed.clear();}
      status=(data.stale?'Основная база недоступна':data.partial?'Часть данных недоступна':'Каталог обновлён')+
        ' · '+n.toLocaleString('ru-RU')+' '+plural(n,'запись','записи','записей')+' · '+next.stats.reserve.toLocaleString('ru-RU')+' '+plural(next.stats.reserve,'запасная ссылка','запасные ссылки','запасных ссылок')+' · '+new Date(data.saved*1000).toLocaleDateString('ru-RU');
      return index;
    }).catch(e=>{
      if(seq===generation)status=e?.message||'Не удалось подключиться к базе замен. Попробуйте обновить позже.';
      return null;
    }).finally(()=>{
      if(seq!==generation)return;
      pending=null;
      paint();
      if (index && opt.restore && ['release','playlist','liked'].includes(App.route?.view)) App.rerender();
    });
    paint();
    return pending;
  }
  // Для новых строк выполняется только поиск по индексу названий.
  function choice(track) {
    if(!track || !active() || failed.has(String(track.id)))return null;
    const pick=opt.picks[track.id];
    if(pick?.kind==='standard')return null;
    if(pick?.kind==='file' && opt.files[track.id])return {kind:'file',...opt.files[track.id]};
    if(pick?.kind==='zvuk')return pick;
    if(!opt.community || !index)return null;
    const item=pick?.kind==='catalog' ? index.tracks.get(pick.id)
      : (opt.auto || synthetic(track.id)) ? index.match(track) : null;
    if(!item)return null;
    if(!item.files.length)return {kind:'catalog',...item};
    const blocked=unavailable.get(String(track.id));
    const valid=f=>!blocked?.has(f.url);
    const source=item.files.find(f=>f.name===(pick?.provider||track.catalogProvider) && valid(f))||item.files.find(valid);
    return source?{kind:'catalog',...item,provider:source.name,url:source.url}:null;
  }
  function audioChoice(track) {
    const c=choice(track);
    return c && (c.kind!=='catalog'||c.url) ? c : null;
  }
  function database() {
    return dbPromise ||= new Promise((resolve,reject)=>{
      const req=indexedDB.open('nova-original-audio',1);
      req.onupgradeneeded=()=>req.result.createObjectStore('audio');
      req.onsuccess=()=>resolve(req.result);
      req.onerror=()=>reject(req.error);
    }).catch(e=>{dbPromise=null;throw e;});
  }
  async function fileOp(id,mode,file) {
    const k=[owner,String(id)], db=await database();
    return new Promise((resolve,reject)=>{
      const tx=db.transaction('audio',mode==='get'?'readonly':'readwrite');
      const store=tx.objectStore('audio');
      const req=mode==='put'?store.put(file,k):store[mode](k);
      tx.oncomplete=()=>resolve(req.result);
      tx.onabort=()=>reject(tx.error);
    });
  }
  function tryMirror(track,failedUrl) {
    const c=audioChoice(track);
    if(!failedUrl||c?.kind!=='catalog'||c.files.length<2||!c.files.some(f=>f.url===failedUrl))return false;
    const key=String(track.id);
    if(!unavailable.has(key))unavailable.set(key,new Set());
    unavailable.get(key).add(failedUrl);
    const next=audioChoice(track);
    if(!next){unavailable.delete(key);return false;}
    window.Clip?.cancelCalibration();
    toast('Пробуем другой источник · '+sourceNames[next.provider],{ms:2000});
    return true;
  }
  function failedSource(track) {
    window.Clip?.cancelCalibration();
    if(synthetic(track.id))return;
    failed.add(String(track.id));
    toast('Другая версия недоступна. Включаем запись Звука.',{ms:3700});
    paint();
    window.dispatchEvent(new Event('nova:version-lyrics'));
  }
  async function resolve(track,quality) {
    if (synthetic(track.id) && pending && !index) await pending;
    const c=audioChoice(track);
    if(!c)return null;
    if(c.kind==='file') {
      const blob=await fileOp(track.id,'get');
      if(!blob)throw Error('Файл не найден');
      return {url:URL.createObjectURL(blob),quality:'file',original:'file',syncKey:'nova-file-'+c.id,ownUrl:true,label:c.name};
    }
    if(c.kind==='zvuk') {
      const stream=await api('getStream',c.id,quality);
      if(!stream?.url || stream.preview)throw Error('Доступно только превью');
      return {...stream,original:'zvuk',syncKey:String(c.id),label:c.title};
    }
    return {...await api('originalAudio',c.url),syncKey:c.url,label:'Запись сообщества · '+sourceNames[c.provider]};
  }
  // The clip keeps its original library ID, but each recording has its own acoustic reference.
  function syncKey(id) {
    id=String(id);
    if(!active() || !same(id,window.Player?.current?.id))return id;
    if(Player.stream)return Player.stream.syncKey||id;
    const c=audioChoice(Player.current);
    return !c?id:c.kind==='file'?'nova-file-'+c.id:c.kind==='catalog'?c.url:String(c.id);
  }
  async function sampleFile(id,key) {
    const file=await fileOp(id,'get');
    if(!file || syncKey(id)!==key)throw Error('Файл изменился');
    if(file.size>100*1024*1024||opt.files[id]?.duration>900)throw Error('Для больших файлов доступна ручная синхронизация');
    const ctx=new OfflineAudioContext(1,1,24000);
    const sound=await ctx.decodeAudioData(await file.arrayBuffer());
    if(sound.duration>900 || syncKey(id)!==key)throw Error('Не удалось разобрать выбранную запись');
    const mono=new Int16Array(sound.length);
    const left=sound.getChannelData(0),right=sound.numberOfChannels>1?sound.getChannelData(1):left;
    for(let i=0;i<mono.length;i++)mono[i]=Math.max(-32768,Math.min(32767,Math.round((left[i]+right[i])*16384)));
    return mono.buffer;
  }
  function release(stream) {
    if (stream?.ownUrl)URL.revokeObjectURL(stream.url);
  }
  async function lyrics(t) {
    if(!active()||!opt.lyrics)return null;
    const c=choice(t);
    if(c?.kind==='zvuk')return parseLyrics(await api('getLyrics',c.id));
    if (!c?.lrc)return null;
    const text=await api('originalLyrics',c.lrc);
    if(!text)return null;
    return text.length<=512000 && !/^\s*</.test(text) ? parseLyrics({text}) : null;
  }
  function restore(r,tracks) {
    return active() && opt.community && opt.restore && index ? index.restore(r,tracks) : tracks;
  }
  function recover(ids,tracks) {
    if(!active() || !opt.restore || !ids?.length || !Array.isArray(tracks) || ids.length<=tracks.length)return tracks;
    const known = new Map(tracks.map(t=>[String(t.id),t]));
    const order=new Set(ids.map(String));
    if(tracks.some(t=>!order.has(String(t.id))))return tracks;
    const results=[];
    for(const id of ids){
      const t=known.get(String(id));
      if(t)results.push(t);
      else {
        const previous=opt.picks[id]?.track || opt.files[id]?.track || opt.remembered[id];
        if(previous && audioChoice(previous))results.push({...previous,restored:true});
      }
    }
    return results.length>tracks.length ? results : tracks;
  }
  function mark(t) {
    if(!active() || !opt.marks)return '';
    const c=audioChoice(t);
    if(!c)return '';
    const label=synthetic(t.id)||t.restored?'Возвращённый трек':c.kind==='file'?'Свой файл':c.kind==='zvuk'?'Другая версия Звука':'Версия сообщества';
    return '<button type="button" class="ov-mark" data-ov="row" title="'+label+' · Выбрать версию" aria-label="'+label+'. Выбрать версию">'+icon('wave')+'</button>';
  }
  function paint(){
    document.querySelectorAll('[data-ov-setting]').forEach(button=>{
      const on=!!opt[button.dataset.ovSetting];
      button.setAttribute('aria-checked',String(on));button.classList.toggle('on',on);
    });
    const controls=document.getElementById('ovSettings');
    if(controls){
      controls.hidden=!active();
      controls.querySelector('[data-ov-status]').textContent=opt.community?status:'Внешний каталог отключён. Доступны файлы и версии Звука.';
      controls.querySelector('[data-ov="update"]').disabled=!!pending||!opt.community;
      controls.querySelector('[data-ov="catalog"]').disabled=!index || !opt.community;
      controls.querySelector('[data-ov="sources"]').disabled=!index || !opt.community;
    }
    for(const row of document.querySelectorAll('.tr[data-track][data-list]')){
      const track=window.UI?.Lists.get(row.dataset.list)?.tracks[+row.dataset.idx];
      if(!track)continue;
      const node=row.querySelector('.tt .t1');
      node?.querySelector('.ov-mark')?.remove();
      if(node)node.insertAdjacentHTML('beforeend',mark(track));
    }
    if(dialog?.refresh)dialog.refresh();
  }
  function signature(t) {
    const c=audioChoice(t);
    return c ? [c.kind,c.id,c.name,c.url].join(':') : '';
  }
  function swap(before) {
    Player._prefetch.clear();
    const t=Player.current;
    if(!t)return;
    if (before!==signature(t)) {
      window.Clip?.cancelCalibration();
      if(synthetic(t.id) && !audioChoice(t)) {Player.pause();Player._loadToken++;Player._loadingStream=false;Player._clearStream();return;}
      const position=Player._loadingStream||Player._restorePosition ? Player._startAt : Player.audio.currentTime;
      const resume=Player._loadingStream ? Player._wantPlay : Player.playing;
      if(Player.audio.src || Player._loadingStream){
        // _load уже посылает track, повторно запрашивать текст и перевод не нужно.
        void Player._load(Player.index,resume,position);
        return;
      }
    }
    window.dispatchEvent(new Event('nova:version-lyrics'));
  }
  async function setting(k) {
    if(typeof defaults()[k]!=='boolean')return;
    const current=Player.current, before=signature(current);
    opt[k]=!opt[k];save();
    if(['auto','enabled','community'].includes(k)){failed.clear();unavailable.clear();}
    if(!active() || !opt.community){generation++;pending=null;index=null;status='';}
    paint();
    if(active() && opt.community && !index && ['enabled','community'].includes(k)){
      const seq=generation;
      await load();
      if(seq!==generation || Player.current!==current)return;
    }
    if(['enabled','restore','community'].includes(k) && ['liked','release','playlist'].includes(App.route?.view))App.rerender();
    if(['marks','restore'].includes(k))return;
    swap(before);
  }
  const slim=t=>({id:String(t.id),title:t.title,catalogAlbum:t.catalogAlbum,artists:t.artists?.map(({id,title})=>({id,title})),duration:t.duration,
    release:t.release && {id:t.release.id,title:t.release.title,image:t.release.image}});
  function isPinned(id) {
    return !!(active() && opt.community && synthetic(id) && opt.pinned[id]);
  }
  function withPinned(tracks) {
    if(!active() || !opt.community)return tracks;
    const local=Object.values(opt.pinned).reverse();
    if(!local.length)return tracks;
    const existing=new Set(tracks.map(t=>String(t.id)));
    return [...local.filter(t=>synthetic(t.id)&&!existing.has(t.id)),...tracks];
  }
  function pin(id) {
    if(!synthetic(id) || !active() || !opt.community)return toast('Включите каталог оригиналов в настройках.');
    if(opt.pinned[id]){
      delete opt.pinned[id];
      toast('Убрано из «Любимых» на этом компьютере', {key:'like:track:'+id});
    } else {
      const item=index?.tracks.get(String(id).slice(8));
      if(!item?.url)return toast('Запись пока недоступна в каталоге.');
      opt.pinned[id]=slim(virtual(item));
      toast('Добавлено в «Любимые» на этом компьютере', {key:'like:track:'+id});
    }
    save();
  }
  function choose(t,pick) {
    const before=signature(Player.current);
    if(pick)opt.picks[t.id]={...pick,track:slim(t)};
    else delete opt.picks[t.id];
    failed.delete(String(t.id));unavailable.delete(String(t.id));save();close();paint();
    if(same(t.id,Player.current?.id))swap(before);
    else Player._prefetch.delete(t.id);
    toast(pick?.kind==='standard'?'Выбрана запись Звука':pick?'Версия сохранена на этом устройстве':'Выбор версии сброшен', {key:'version:'+t.id});
  }
  async function importAudio(t,file) {
    if(!file || file.size>300*1024*1024 || !/\.(mp3|flac|wav|m4a|ogg|opus|aac)$/i.test(file.name))throw Error('Нужен аудиофайл до 300 МБ');
    const seq=generation, url=URL.createObjectURL(file), a=new Audio();
    let timer;
    try {
      await new Promise((resolve,reject)=>{
        const fail=()=>reject(Error('Не удалось прочитать аудиофайл'));
        timer=setTimeout(fail,10000);
        a.onloadeddata=()=>Number.isFinite(a.duration)&&a.duration>0?resolve():fail();
        a.onerror=fail;a.preload='auto';a.muted=true;a.src=url;
      });
      if(seq!==generation || !active())return;
      const duration=a.duration;
      await fileOp(t.id,'put',file);
      if(seq!==generation)return;
      opt.files[t.id]={name:file.name,id:crypto.randomUUID(),duration,track:slim(t)};
      choose(t,{kind:'file'});
    } finally {
      clearTimeout(timer);a.onerror=a.onloadeddata=null;a.removeAttribute('src');a.load();URL.revokeObjectURL(url);
    }
  }

  function close() {
    if(!dialog)return;
    const {back,trigger}=dialog;
    dialog.stop?.();dialog=null;back.remove();
    if(trigger?.isConnected)trigger.focus({preventScroll:true});
  }
  function open(title,caption='') {
    close();
    const trigger=document.activeElement;
    const back=document.createElement('div');
    back.className='modal-back ov-back';
    back.innerHTML=`<section role="dialog" aria-modal="true" class="ov-dialog" aria-label="${esc(title)}">
      <header><div class="ov-logo">${icon('wave')}</div><div><h2>${esc(title)}</h2><p>${esc(caption)}</p></div>
      <button class="ov-exit" aria-label="Закрыть">${icon('close')}</button></header>
      <div class="ov-body"></div><p class="ov-foot" role="status"></p></section>`;
    const d=dialog={back,trigger,body:back.querySelector('.ov-body'),foot:back.querySelector('.ov-foot')};
    back.querySelector('.ov-exit').onclick=close;
    back.addEventListener('click',e=>{if(e.target===back)close();e.stopPropagation();});
    document.getElementById('modalLayer').append(back);
    d.focus=trapFocus(back,{initial:'.ov-exit',onEscape:close});
    d.focus.focus();
    return d;
  }
  function row(title,desc,img,action,selected=false) {
    const b=document.createElement('button');
    b.className='ov-choice'+(selected?' selected':'');
    b.innerHTML=`<span class="ov-symbol">${icon(img)}</span><span><strong>${esc(title)}</strong><small>${esc(desc)}</small></span>${icon(selected?'check':'chevronRight')}`;
    b.onclick=()=>Promise.resolve().then(action).catch(e=>{if(dialog)dialog.foot.textContent=e?.message||'Не удалось выполнить действие';});
    return b;
  }
  function button(text,fn) {
    const b=document.createElement('button');
    b.className='ov-chip';b.textContent=text;b.onclick=fn;return b;
  }
  function titleBlock(el,text) {
    const h=document.createElement('h3');h.textContent=text;el.append(h);
  }
  function fmt(c) {
    return [...c.artists,c.version,c.album,c.duration?fmtTime(c.duration):''].filter(Boolean).join(' · ');
  }
  function catalogList(parent, entries,track,query,provider) {
    const input=document.createElement('input');
    input.className='ov-input';input.type='search';input.placeholder='Название или исполнитель';
    input.setAttribute('aria-label',input.placeholder);input.value=query;
    const list=document.createElement('div');parent.append(input,list);
    const all=[...entries].filter(c=>c.url);
    function draw(){
      const words=norm(input.value).split(' ');
      const tokens=words.map(w=>[w,roman(w)]);
      const matches=all.filter(c=>tokens.every(([w,k])=>c.text.includes(w)||(k.length>=3&&c.latinText.includes(k))));
      list.replaceChildren();
      titleBlock(list,'Найдено · '+matches.length);
      let cursor=0;
      function next(){
        for(const c of matches.slice(cursor,cursor+40)){
          const info=fmt(c)+(c.alt.length?' · '+c.alt.slice(0,2).join(' / '):'');
          list.append(row(c.title,info,'wave',()=>{
            if(track)choose(track,{kind:'catalog',id:c.id,provider});
            else {close();const t=virtual(c);if(provider)t.catalogProvider=provider;Player.playList([t],0,{kind:'list',title:'Каталог оригиналов'});}
          },track && opt.picks[track.id]?.kind==='catalog' && opt.picks[track.id].id===c.id));
        }
        cursor+=40;
        if(cursor<matches.length){
          const more=button('Показать ещё',()=>{more.remove();next();});list.append(more);
        }
      }
      next();
    }
    input.oninput=draw;draw();
    return input;
  }
  // Keep only timings in RAM. The two decoded buffers belong to the open comparison.
  const audits=new Map();
  function auditTrack(t){
    if(!index || !opt.community || synthetic(t.id))return null;
    const c=choice(t);
    const r=c?.kind==='catalog'?c:index.match(t);
    return r?.url && Math.abs(r.duration-t.duration)<=9 ? r:null;
  }
  const auditKey=(t,r)=>JSON.stringify([t.id,r.id,r.url]);
  const auditSummary=result=>{
    if(!result.ok)return result.reason==='length'?'Слишком разная длительность':'Не удалось надёжно совместить записи';
    if(!result.events.length)return 'Явных изменений не найдено';
    const cuts=result.events.filter(x=>x.kind!=='change').length;
    return 'Вероятных купюр · '+cuts+'   /   Других отличий · '+(result.events.length-cuts);
  };
  function auditDialog(t,r,back=null){
    const d=open('Возможные купюры',t.title+' · '+artistsText(t.artists));
    const key=auditKey(t,r), cached=audits.get(key);
    const ctl=new AbortController();
    const status=document.createElement('p'),rows=document.createElement('div');
    status.className='ov-summary';
    status.textContent=cached?auditSummary(cached):'Сравним полные записи на этом компьютере. Загрузятся две дорожки, до 48 МБ каждая.';
    const run=button(cached?.events.length?'Загрузить для прослушивания':'Найти отличия',scanOne);
    run.dataset.audit='start';
    if(back)d.body.append(button('‹ К результатам',back));
    d.body.append(status,run,rows);
    let ctx=null,source=null,selected=null;
    function stop(){
      if(source){source.onended=null;source.stop();source.disconnect();source=null;}
      if(selected){selected.classList.remove('listening');selected.setAttribute('aria-pressed','false');selected=null;}
    }
    function dispose(){
      stop();
      if(ctx)void ctx.close().catch(()=>{});
      ctx=null;
    }
    d.stop=()=>{ctl.abort();dispose();Player.audio.removeEventListener('play',stop);};
    Player.audio.addEventListener('play',stop);
    async function listen(el,x,event,offset){
      const again=selected===el;
      stop();
      if(again)return;
      if(Player.playing||Player._wantPlay)Player.pause();
      ctx ||=new AudioContext();
      selected=el;
      try{
        await ctx.resume();
        if(d!==dialog||selected!==el)return;
        const lo=Math.max(0,Math.floor((event.start+offset-1.6)*12000));
        const hi=Math.min(x.length,Math.ceil((event.end+offset+1.6)*12000));
        const clip=ctx.createBuffer(1,hi-lo,12000);
        clip.copyToChannel(x.subarray(lo,hi),0);
        const gain=ctx.createGain(),v=Player.muted?0:Player.volume**2;
        const now=ctx.currentTime;
        gain.gain.setValueAtTime(0,now).linearRampToValueAtTime(v,now+.012)
          .setValueAtTime(v,now+clip.duration-.025).linearRampToValueAtTime(0,now+clip.duration);
        source=ctx.createBufferSource();
        source.buffer=clip;
        source.connect(gain);gain.connect(ctx.destination);
        source.onended=()=>{if(selected===el)stop();};
        source.start();
        el.classList.add('listening');el.setAttribute('aria-pressed','true');
      }catch{stop();d.foot.textContent='Не удалось включить фрагмент.';}
    }
    function draw(result){
      rows.replaceChildren();
      const names={mute:'Почти тишина',drop:'Вероятная купюра',change:'Отличается звук'};
      const clock=s=>fmtTime(Math.floor((s+.05)))+','+(Math.round(s*10)%10);
      if(result.ok)titleBlock(rows,'Звук  /  '+sourceNames[result.provider]+' · Сдвиг '+Math.round(result.shift*1000)+' мс');
      for(const event of result.events){
        const line=document.createElement('div');line.className='ov-event';
        line.innerHTML='<div><b>'+clock(event.start)+' – '+clock(event.end)+'</b><small>'+names[event.kind]+'</small></div>';
        if(result.a){
          for(const [name,x,offset] of [['Звук',result.a,0],['Версия',result.b,result.shift]]){
            const b=button(name,()=>listen(b,x,event,offset));
            b.setAttribute('aria-pressed','false');
            b.setAttribute('aria-label',name+' · '+clock(event.start));
            line.append(b);
          }
        }
        rows.append(line);
      }
      if(result.ok&&result.events.length)rows.append(row('Выбрать эту версию',sourceNames[result.provider]+' · Сохранить для трека','wave',
        ()=>choose(t,{kind:'catalog',id:r.id,provider:result.provider})));
    }
    if(cached)draw(cached);
    d.foot.textContent='Метки относятся к записи Звука. Отличия могут быть связаны с монтажом или другим сведением.';
    async function scanOne(){
      run.disabled=true;rows.replaceChildren();dispose();
      try{
        const result=await OriginalAudit.inspect(t,r,ctl.signal,s=>status.textContent=s,true);
        if(d!==dialog)return;
        const {a,b,...meta}=result;
        audits.set(key,meta);
        status.textContent=auditSummary(result);
        draw(result);
        if(result.ok)run.remove();
        if(a)d.foot.textContent='Нажмите «Звук» или «Версия» для сравнения. Плеер встанет на паузу. Разница в звуке не доказывает цензуру.';
      }catch(e){if(d===dialog)status.textContent=e.name==='TimeoutError'?'Время ожидания истекло. Попробуйте позже.':e.message||'Записи недоступны';}
      finally{run.disabled=false;run.textContent='Повторить';}
    }
  }
  function auditMany(items){
    const d=open('Поиск купюр','Сравнение полных записей · '+tracksWord(items.length));
    const ctl=new AbortController();
    d.stop=()=>ctl.abort();
    const status=document.createElement('p');
    status.className='ov-summary';
    const rows=document.createElement('div');
    const again=()=>auditMany(items);
    function refresh(){
      rows.replaceChildren();
      let done=0,changed=0;
      const waiting=[];
      for(const {t,r} of items){
        const result=audits.get(auditKey(t,r));
        if(!result){waiting.push({t,r});continue;}
        done++;if(result.events.length)changed++;
        rows.append(row(t.title,auditSummary(result),'wave',()=>auditDialog(t,r,again)));
      }
      status.textContent='Проверено '+done+' из '+items.length+' · С отличиями '+changed;
      start.hidden=!waiting.length;
      start.textContent=done?'Проверить оставшиеся · '+waiting.length:'Начать проверку';
      return waiting;
    }
    const start=button('',async()=>{
      start.disabled=true;
      const waiting=refresh();
      for(const {t,r} of waiting){
        if(ctl.signal.aborted)return;
        try{
          const result=await OriginalAudit.inspect(t,r,ctl.signal,s=>status.textContent=t.title+' · '+s);
          if(ctl.signal.aborted)return;
          audits.set(auditKey(t,r),result);
        }catch{if(ctl.signal.aborted)return;}
        refresh();
      }
      start.disabled=false;
      d.foot.textContent=start.hidden?'Откройте трек для просмотра меток. Результаты хранятся до выхода из профиля.':'Часть записей недоступна. Можно повторить их проверку позже.';
    });
    start.dataset.audit='batch';
    d.body.append(status,start,rows);refresh();
    d.foot.textContent='Будут загружены обе версии каждого трека, до 48 МБ на запись. Закройте окно, чтобы остановить проверку. Найденные отметки не меняют выбранную версию.';
  }

  function compareAudio(pairs) {
    if(!pairs.length)return;
    const d=open('Сверка по звуку','Сравниваем начало двух записей на этом компьютере');
    const controller=new AbortController();
    const retry=[];
    d.stop=()=>controller.abort();
    const {signal}=controller;
    const summary=document.createElement('p'),list=document.createElement('div');
    summary.className='ov-summary';
    d.body.append(summary,list);
    let cursor=0,hit=0,unknown=0,cache=null,lastId=null;
    const next=button('',async()=>{
      next.disabled=true;
      const end=Math.min(cursor+8,pairs.length);
      d.foot.textContent='Закройте окно, чтобы остановить проверку.';
      while(cursor<end && !signal.aborted){
        const {t,r}=pairs[cursor++];
        summary.textContent='Сравнение '+cursor+' из '+pairs.length+' · '+t.title;
        let result;
        try{
          const attempt=AbortSignal.any([signal,AbortSignal.timeout(22000)]);
          if(lastId!==t.id||!cache){
            cache=await OriginalProbe.reference(t,attempt);
            lastId=t.id;
          }
          result=await OriginalProbe.check(cache,r,attempt);
        }catch{if(signal.aborted)return;unknown++;retry.push({t,r});}
        if(signal.aborted)return;
        if(result?.matched){
          hit++;
          const label=t.title===r.title?t.title:t.title+' → '+r.title;
          const twins=pairs.filter(p=>p.t===t && p.r.key===r.key);
          const variant=twins.length>1?'Вариант '+(twins.findIndex(p=>p.r===r)+1)+' · ':'';
          list.append(row(label,variant+fmt(r)+' · '+sourceNames[result.provider]+' · Выбрать запись','wave',
            ()=>choose(t,{kind:'catalog',id:r.id,provider:result.provider})));
        }
        next.textContent=cursor+' / '+pairs.length;
      }
      if(signal.aborted)return;
      summary.textContent='Проверено '+cursor+' из '+pairs.length+' · Совпадений '+hit+(unknown?' · Недоступно '+unknown:'');
      if(cursor===pairs.length){
        next.remove();cache=null;
        if(retry.length)d.body.append(button('Повторить недоступные · '+retry.length,()=>compareAudio(retry)));
      }
      else {next.textContent='Сравнить ещё · '+Math.min(8,pairs.length-cursor);next.disabled=false;}
      d.foot.textContent=hit?'Нажмите на совпадение, чтобы закрепить замену. Сходство музыки не подтверждает отсутствие цензуры.':unknown===cursor?'Не удалось получить аудио. Можно повторить проверку позже.':'В проверенных парах нет уверенных совпадений. Выбранные версии сохранены без изменений.';
    });
    next.textContent='Сравнить · '+Math.min(8,pairs.length);
    summary.textContent='Пар для проверки · '+pairs.length+'. На одну пару обычно нужно до 2 МБ трафика. Поиск идёт группами до восьми пар.';
    d.body.append(next);
    d.foot.textContent='Возможны совпадения у разных песен с одинаковым вступлением. Только вы решаете, какую версию слушать.';
  }
  function sources(){
    if(!index||!opt.community)return;
    const {records,reserve,aliases,bySource,issues}=index.stats;
    const d=open('Источники оригиналов','В разных каталогах песни могут повторяться');
    d.body.innerHTML='<div class="ov-counts">'+[[records,'Записи'],[reserve,'В запасе'],[aliases,'Другие названия']].map(([n,s])=>'<div><strong>'+n+'</strong><span>'+s+'</span></div>').join('')+'</div>';
    for(const [name,label] of Object.entries(sourceNames)){
      if(name==='aliases')continue;
      const n=bySource[name]||0;
      if(!n&&!issues.includes(name))continue;
      const state=issues.includes(name)?n?'Из кэша':'Недоступен':'Открыть записи';
      const entry=row(label,state+' · '+n,'wave',()=>catalog(null,name));
      entry.disabled=!n;d.body.append(entry);
    }
    d.foot.textContent='Названия сверяются с Яндекс Музыкой и SpotifyLibertyDB. Если запись не загрузится, плеер попробует запасной источник.'+
      (issues.length?' Не обновились '+issues.map(k=>sourceNames[k]).join(', ')+'.':'');
  }
  function catalog(track,provider) {
    if(!index || !opt.community)return;
    const d=open('Каталог оригиналов',track?'Выберите запись для «'+track.title+'»':sourceNames[provider]||'Поиск по всем источникам и другим названиям');
    const rows=provider?[...index.tracks.values()].filter(c=>c.files.some(f=>f.name===provider)):index.tracks.values();
    const input=catalogList(d.body,rows,track,track?.title||'',provider);
    d.foot.textContent=track?'Выбор заменит аудио этого трека на устройстве.':(window.Custom?.s?.design==='agata'?'Включите трек и нажмите на маску Агаты в плеере.':'Включите трек и нажмите на сердце в плеере.')+' Он останется в «Любимых» на этом компьютере.';
    input.focus();input.select();
  }
  function versions(track) {
    if(!track)return;
    const t=track,pick=opt.picks[t.id], file=opt.files[t.id];
    const d=open('Выбрать версию',t.title+' · '+artistsText(t.artists));
    if(!active()){
      d.body.append(row('Открыть настройки','Включите «Оригинальные версии» в разделе «Звук и плеер».','settings',()=>{
        close();App.navigate('settings',{settingsTab:1,focus:'originals'});
      }));return;
    }
    const refresh=()=>{
      d.body.replaceChildren();
      const current=choice(t);
      if (!synthetic(t.id)){
        d.body.append(row('Автоматически',!opt.community?'Каталог сообщества выключен':current?.kind==='catalog' && !pick && current.url?sourceNames[current.provider]+' · '+fmtTime(current.duration):opt.auto?'По названию, исполнителям, версии и длительности':'Автоподбор выключен в настройках','sparkle',()=>choose(t,null),!pick));
        d.body.append(row('Запись Звука',fmtTime(t.duration)+' · Всегда использовать штатную версию','play',()=>choose(t,{kind:'standard'}),pick?.kind==='standard'));
      } else d.body.append(row('Версия из каталога',sourceNames[current?.provider]||'Запись сообщества','wave',()=>choose(t,null),!pick));
      if(opt.community && index && !synthetic(t.id)){
        const options=index.candidates(t).filter(c=>c.url);
        if(pick?.kind==='catalog'&&index.tracks.get(pick.id)?.url&&!options.some(x=>x.id===pick.id))options.unshift(index.tracks.get(pick.id));
        if(options.length)titleBlock(d.body,'Совпадения в базе');
        for(const c of options.slice(0,12)){
          const twins=options.filter(r=>r.key===c.key&&r.artist===c.artist&&Math.abs(r.duration-c.duration)<1);
          const label=twins.length>1?'Вариант '+(twins.indexOf(c)+1):'';
          d.body.append(row(c.title,[label,c.reason,fmt(c),sourceNames[c.files[0]?.name],c.lrc?'Текст':''].filter(Boolean).join(' · '),'wave',()=>choose(t,{kind:'catalog',id:c.id}),pick?.id===c.id&&pick.kind==='catalog'&&!pick.provider));
        }
      }
      if(current?.kind==='catalog'&&current.files.length>1){
        titleBlock(d.body,'Источники этой записи');
        for(const f of current.files){
          const selected=pick?.provider===f.name && pick.id===current.id;
          const hint=unavailable.get(String(t.id))?.has(f.url)?'Повторить загрузку':f.name===current.provider?'Текущий источник':'Запасная запись';
          d.body.append(row(sourceNames[f.name],hint,'wave',()=>choose(t,{kind:'catalog',id:current.id,provider:f.name}),selected));
        }
      }
      if(index && opt.community && !synthetic(t.id)){
        const audit=auditTrack(t);
        if(audit){
          const result=audits.get(auditKey(t,audit));
          const action=row('Проверить на цензуру',result?auditSummary(result):'Сравнить полные записи · Послушать отличия','wave',()=>auditDialog(t,audit));
          action.dataset.audit='single';
          d.body.append(action);
        }
        const pairs=index.forProbe(t).map(r=>({t,r}));
        if(pairs.length)d.body.append(row('Сравнить по звуку','Проверить похожие записи даже с другим названием · '+pairs.length,'search',()=>compareAudio(pairs)));
      }
      titleBlock(d.body,'Выбрать вручную');
      if(file){
        d.body.append(row(file.name,fmtTime(file.duration)+' · На этом устройстве','note',()=>choose(t,{kind:'file'}),pick?.kind==='file'));
        const remove=button('Удалить копию файла',()=>{
          remove.textContent='Подтвердить удаление';
          remove.onclick=async()=>{
            const seq=generation;
            try {await fileOp(t.id,'delete');}catch{return void(d.foot.textContent='Не удалось удалить файл');}
            if(seq!==generation)return;
            const before=signature(Player.current);
            delete opt.files[t.id];if(pick?.kind==='file')delete opt.picks[t.id];
            save();close();paint();if(same(t.id,Player.current?.id))swap(before);
          };
        });
        d.body.append(remove);
      }
      d.body.append(row(file?'Заменить свой файл':'Выбрать свой файл','MP3, FLAC, WAV, M4A, AAC, OGG, Opus · Копия останется на устройстве','note',()=>{
        const input=document.createElement('input');input.type='file';input.accept='.flac,.mp3,.m4a,.wav,.ogg,.opus,.aac';
        input.onchange=async()=>{if(input.files[0]&&d===dialog){
          d.foot.textContent='Проверяем аудио…';
          try{await importAudio(t,input.files[0]);}catch(e){d.foot.textContent=e.message||'Не удалось сохранить файл';}
        }};input.click();
      }));
      if(opt.community&&index)d.body.append(row('Поиск в каталоге оригиналов','Сопоставить запись самостоятельно','search',()=>catalog(t)));
      if(!synthetic(t.id)){
        if(pick?.kind==='zvuk')d.body.append(row(pick.title,'Выбранная версия из Звука','note',()=>choose(t,pick),true));
        d.body.append(row('Другая версия в Звуке','Найти переиздание или альтернативный релиз','search',()=>searchZvuk(t)));
      }
      d.foot.textContent=failed.has(String(t.id))?'Последняя попытка не удалась. Выберите версию повторно.':
        pending?'Загружаем каталог…':'Сохраняются позиция, лайк и место в очереди.';
    };
    d.refresh=refresh;refresh();
  }
  function searchZvuk(t) {
    const d=open('Версии в Звуке','Выберите альтернативную запись для «'+t.title+'»');
    const form=document.createElement('form');form.className='ov-query';
    const input=document.createElement('input');
    input.className='ov-input';input.setAttribute('aria-label','Запрос');input.value=[t.artists?.[0]?.title,t.title].filter(Boolean).join(' ');
    const results=document.createElement('div');form.append(input,button('Найти',null));d.body.append(form,results);
    let token=0;
    form.onsubmit=async e=>{
      e.preventDefault();
      const q=input.value.trim();if(!q)return;
      const seq=++token;results.replaceChildren();d.foot.textContent='Ищем в Звуке…';
      try {
        const found=await api('search',q,30);
        if(seq!==token||d!==dialog)return;
        const entries=(found?.tracks||[]).filter(c=>!same(c.id,t.id));
        for(const c of entries)results.append(row(c.title,[artistsText(c.artists),c.release?.title,fmtTime(c.duration)].filter(Boolean).join(' · '),'play',()=>choose(t,{kind:'zvuk',id:String(c.id),title:c.title})));
        d.foot.textContent=entries.length?'Оригинальность версии проверяйте на слух.':'Других записей не найдено. Попробуйте другой запрос.';
      }catch{if(token===seq)d.foot.textContent='Не удалось выполнить поиск.';}
    };
    form.requestSubmit();input.focus();
  }
  function mine() {
    const d=open('Мои замены','Личные настройки этого профиля');
    const keys=new Set([...Object.keys(opt.picks),...Object.keys(opt.files)]);
    for(const id of keys) {
      const p=opt.picks[id],t=p?.track||opt.files[id]?.track;
      if(!t)continue;
      const label={standard:'Только Звук',file:'Свой файл',catalog:'Версия сообщества',zvuk:'Другой релиз'}[p?.kind]||'Сохранённый файл';
      d.body.append(row(t.title,artistsText(t.artists)+' · '+label,'note',()=>versions(t)));
    }
    const saved=withPinned([]);
    if(saved.length){
      titleBlock(d.body,'В «Любимых» на этом компьютере');
      for(const t of saved)d.body.append(row(t.title,artistsText(t.artists),'play',()=>{
        close();Player.playList(saved,saved.indexOf(t),{kind:'list',title:'Мои оригиналы'});
      }));
    }
    d.foot.textContent=saved.length?(window.Custom?.s?.design==='agata'?'Нажмите на маску Агаты в плеере, чтобы убрать трек из «Любимых».':'Нажмите на сердце в плеере, чтобы убрать трек из «Любимых».'):keys.size?'Нажмите на запись для изменения.':'Выберите «…» у трека, затем «Выбрать версию».';
  }
  async function scan() {
    const d=open('Проверка медиатеки','Любимые треки');
    d.foot.textContent='Проверяем совпадения…';
    try{
      const collection=await App.likedTracks() || await api('getTracks',await App.readCollection('getLikedTrackIds'));
      if(opt.community && !index)await (pending||load());
      if(d!==dialog)return;
      if(opt.community && !index){d.foot.textContent=status;return;}
      const matches=[],review=[],pairs=[],seen=new Set();
      let processed=0;
      for(const t of collection) {
        if(++processed%96===0){
          d.foot.textContent='Проверяем совпадения · '+processed+' из '+collection.length;
          if(globalThis.scheduler?.yield)await scheduler.yield();else await new Promise(resolve=>setTimeout(resolve,0));
          if(d!==dialog)return;
        }
        const auto=opt.community&&index?.match(t);
        const c=audioChoice(t);
        if(c || auto?.url)matches.push([t,c||auto]);
        else if(opt.community && index) {
          const suggestion=index.candidates(t).find(c=>c.url&&c.score>=40);
          if(suggestion)review.push([t,null,suggestion.reason]);
          if(!seen.has(String(t.id))&&!opt.picks[t.id]){
            for(const r of index.forProbe(t))pairs.push({t,r});
            seen.add(String(t.id));
          }
        }
      }
      if(matches.length){
        for(const [t] of matches)opt.remembered[t.id]=slim(t);
        const keys=Object.keys(opt.remembered);
        for(const id of keys.slice(0,Math.max(0,keys.length-1500)))delete opt.remembered[id];
        save();
      }
      d.body.innerHTML=`<div class="ov-counts">${[[collection.length,'Проверено'],[matches.length,'Есть версия'],[review.length,'На выбор']].map(([n,l])=>`<div><strong>${n}</strong><span>${l}</span></div>`).join('')}</div>`;
      pairs.sort((a,b)=>Number(!!b.r.tags.has(norm(b.t.title)))-Number(!!a.r.tags.has(norm(a.t.title)))||
        Number(!!b.r.album&&norm(b.t.release?.title)===norm(b.r.album))-Number(!!a.r.album&&norm(a.t.release?.title)===norm(a.r.album))||
        Math.abs(a.t.duration-a.r.duration)-Math.abs(b.t.duration-b.r.duration));
      const play=matches.filter(([t])=>audioChoice(t)).map(([t])=>t);
      if(play.length)d.body.append(button('Слушать с заменами · '+play.length,()=>{close();Player.playList(play,0,{kind:'list',title:'Оригинальные версии'});}));
      if(pairs.length)d.body.append(button('Сравнить по звуку · '+pairs.length,()=>compareAudio(pairs)));
      const items=matches.map(([t])=>({t,r:auditTrack(t)})).filter(item=>item.r);
      if(items.length){
        const action=button('Проверить на цензуру · '+items.length,()=>auditMany(items));
        action.dataset.audit='all';
        d.body.append(action);
      }
      for(const group of [review,matches]){
        if(!group.length)continue;
        titleBlock(d.body,group===review?'Проверьте вручную':'Найдены версии');
        let cursor=0;
        function add(){
          for(const [t,c,why] of group.slice(cursor,cursor+40)){
            const label=!c?why||'Выбрать':c.kind==='file'?'Свой файл':c.kind==='zvuk'?'Звук':c.lrc?'Аудио и текст':'Аудио';
            d.body.append(row(t.title,artistsText(t.artists)+' · '+label,c?'wave':'search',()=>versions(t)));
          }
          cursor+=40;
          if(cursor<group.length){const more=button('Ещё',()=>{more.remove();add();});d.body.append(more);}
        }
        add();
      }
      d.foot.textContent='Совпадение в базе не означает, что в записи Звука есть цензура.';
    }catch{d.foot.textContent='Не удалось получить любимые треки. Проверьте соединение.';}
  }
  document.addEventListener('click',e=>{
    const target=e.target.closest('[data-ov],[data-ov-setting]');
    if(!target || target.disabled)return;
    e.stopPropagation();
    const k=target.dataset.ovSetting;
    if(k){void setting(k);return;}
    switch(target.dataset.ov){
      case 'row':{
        const r=target.closest('.tr');
        versions(UI.Lists.get(r.dataset.list)?.tracks[+r.dataset.idx]);break;
      }
      case 'catalog':catalog();break;
      case 'sources':sources();break;
      case 'scan':void scan();break;
      case 'mine':mine();break;
      case 'update':void load(true);break;
    }
  },true);
  return {init,disconnect,active,load,versions,importAudio,choice,audioChoice,resolve,release,lyrics,failedSource,tryMirror,restore,recover,mark,paint,synthetic,isPinned,withPinned,pin,syncKey,sampleFile,
    get catalogIndex(){return active()&&opt.community?index:null;},
    get stats(){return index?.stats;},get settings(){return opt;},get status(){return status;}};
})();

