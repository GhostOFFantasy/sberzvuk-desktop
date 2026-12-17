'use strict';
window.Verse=(()=>{
  const {timeline,distribute,indexAt,clamp}=VerseCore;
  const labels={auto:'Авто',words:'По словам',line:'По строкам',off:'Без заливки'};
  const mode=()=>Object.hasOwn(labels,App.settings?.lyrics?.mode)?App.settings.lyrics.mode:window.NpDetails?.hasFill===false?'off':'line';
  const duration=()=>Number.isFinite(Player.audio.duration)&&Player.audio.duration>0?Player.audio.duration:Player.current?.duration||0;
  let task=null,model=null,installing=false,message='',db,revision=0,download=0;
  const invoke=(cmd,args)=>window.__TAURI__.core.invoke(cmd,args);
  const preference=matchMedia('(prefers-reduced-motion: reduce)');
  const active=new Map();
  let studioClock=null,lastTick=-2;
  function studio(fn){
    studioClock=fn;lastTick=-2;
    if(!fn)bind('studio',null);
  }
  function settings(){
    for(const b of document.querySelectorAll('[data-verse-mode]')){
      const on=b.dataset.verseMode===mode();
      b.classList.toggle('on',on);b.setAttribute('aria-pressed',String(on));
    }
    const note=document.querySelector('#verseStatus');
    if(note)note.textContent=message||({off:'Текст без подсветки слов.',line:'Плавное заполнение по времени фразы. Фоновый анализ выключен.',
      auto:'Сначала используем готовые метки или быстрый анализ. Сложные записи уточняем в фоне.',
      words:'Слова синхронизируются на устройстве. Дополнительная проверка вокала может занять несколько минут.'})[mode()];
    const b=document.querySelector('#verseInstall');
    if(b){
      b.disabled=installing||model===true||model===null;b.toggleAttribute('data-ready',model===true);
      b.textContent=installing?(download===100?'Проверка…':'Загрузка · '+download+' %'):model===true?'Установлена':model===null?'Проверка…':'Скачать · 98 МБ';
    }
  }
  async function check(install=false){
    if(installing)return false;
    if(!install&&model!=null)return model;
    installing=install;download=0;
    if(install)message='Скачиваем модель. Анализ вокала выполняется на устройстве.';
    settings();
    let unlisten;
    try{
      if(install&&window.__TAURI__?.event?.listen){
        unlisten=await window.__TAURI__.event.listen('verse:download',e=>{
          if(installing){download=Number(e.payload)||0;settings()}
        }).catch(()=>null);
      }
      model=await invoke('verse_model',{install});
      if(install&&model){installing=false;message='Модель готова к работе.';if(task)begin(task.L,task.update,true)}
    }catch(e){model=false;if(install)message=typeof e==='string'&&e.length<150?e:'Не удалось установить модель. Проверьте подключение и повторите.'}
    finally{unlisten?.();installing=false;settings()}
    return model;
  }
  function change(m){
    if(!Object.hasOwn(labels,m))return;
    App.settings.lyrics={...App.settings.lyrics,mode:m};
    window.zvuk.settings.set({lyrics:App.settings.lyrics});
    window.NpDetails?.setFill(m!=='off');
    message='';settings();
    if(task)begin(task.L,task.update,true);
    else stop();
  }
  function attach(root,signal){
    root.addEventListener('click',e=>{
      const b=e.target.closest('[data-verse-mode],#verseInstall');
      if(!b)return;
      if(b.id==='verseInstall')void check(true);else change(b.dataset.verseMode);
    },{signal});
    void check().then(settings);
  }
  function database(){
    return db||=new Promise((resolve,reject)=>{
      const r=indexedDB.open('nova.verse.v1',1);
      r.onupgradeneeded=()=>r.result.createObjectStore('timings').createIndex('at','at');
      r.onsuccess=()=>{r.result.onversionchange=()=>{r.result.close();db=null};resolve(r.result)};
      r.onblocked=r.onerror=()=>reject(Error('Кэш'));
    }).catch(e=>{db=null;throw e});
  }
  async function cache(key,value){
    const store=(await database()).transaction('timings',value?'readwrite':'readonly').objectStore('timings');
    if(!value)return new Promise((ok,fail)=>{
      const r=store.get(key);r.onsuccess=()=>ok(r.result?.data);r.onerror=fail;
    });
    store.put({data:value,at:Date.now()},key);
    const count=store.count();
    count.onsuccess=()=>{
      let remove=count.result-150;if(remove<=0)return;
      const c=store.index('at').openCursor();
      c.onsuccess=()=>{if(remove-->0&&c.result){c.result.delete();c.result.continue()}};
    };
  }
  // Persist only numeric timing data and provenance. Rejoin using the fingerprinted source.
  function pack(result){
    if(!result)return null;
    return {...result,lines:result.lines.map(l=>l&&({...l,words:l.words.map(w=>[w.t,w.end])}))};
  }
  function unpack(value,base){
    const text=base.synced?base.lines.map(l=>l.text):base.text.split(/\r?\n/);
    if(!value||value.lines.length!==text.length)return null;
    return {...value,lines:value.lines.map((l,i)=>{
      if(!l)return null;
      const parts=VerseCore.split(text[i].trim());
      if(parts.length!==l.words.length||!Number.isFinite(l.t+l.end)||l.end<=l.t)return null;
      return {...l,words:l.words.map(([t,end],k)=>({t,end,text:parts[k]}))};
    })};
  }
  // A track change may leave one job to finish. Explicit cancellation (logout,
  // source or mode change) always drops both, including any pending download.
  let background=null,inference=Promise.resolve();
  function stop(reason){
    if(reason==='track'&&task?.canFinish&&!task.controller.signal.aborted){
      background?.controller.abort();
      background=task;
    }else task?.controller.abort();
    if(reason!=='track'&&reason!=='begin'){
      background?.controller.abort();background=null;
    }
    task=null;message='';reset();settings();
  }
  function status(job,text){
    if(job!==task||App.lyrics!==job.L)return;
    message=text;settings();
  }
  function saving(){
    return navigator.connection?.saveData||document.body.matches('.perf-eco')||App.route?.view==='resonance';
  }
  function publish(job,aligned,partial=false){
    if(job!==task||job.L!==App.lyrics||Player.current?.id!==job.L.trackId)return;
    const L=job.L;
    if(partial&&L.aligned){
      // Don't move the word being sung while a later block is committed.
      const line=L.data.lines?.[indexAt(L.data.lines,Player.audio.currentTime-(L.offset||0))];
      if(line?.id!=null&&L.aligned.lines?.[line.id]){
        aligned={...aligned,lines:aligned.lines.slice()};
        aligned.lines[line.id]=L.aligned.lines[line.id];
      }
    }
    commit(job,aligned);job.update();
  }
  // Serialize native calls even when the previous track is finishing. Workers
  // wait for the reply before sending another block, so there is no backlog.
  function infer(job,data){
    const run=inference.then(()=>{
      job.controller.signal.throwIfAborted();
      if(saving()){
        status(job,'Анализ приостановлен для экономии ресурсов.');
        job.controller.abort();throw Error('Пауза');
      }
      return invoke(data.cmd,new Uint8Array(data.buffer));
    });
    inference=run.catch(()=>{});
    return run;
  }
  function reset(){
    for(const [key] of active)bind(key,null);
    revision++;lastTick=-2;
  }
  function commit(job,aligned){
    if(job!==task||App.lyrics!==job.L)return;
    const L=job.L;
    L.aligned=aligned;
    L.data=timeline(L.base,duration(),aligned,mode());
    L.pulses=aligned?.pulses||[];
    reset();
    if(studioClock)studioClock();
  }
  const sleep=ms=>new Promise(r=>setTimeout(r,ms));
  async function analyze(job){
    const {L,controller:{signal}}=job;
    const base=L.base;
    if(!base||base==='none'||!['auto','words'].includes(mode())||window.ZG_MOBILE)return;
    if((base.lines?.length||0)>2500||(base.text?.length||0)>60000)return;
    if(base.synced&&base.lines.every(l=>!l.text||l.words?.length)){
      message='В записи есть готовая разметка слов.';settings();return;
    }
    for(let i=0;i<50&&(!Player.stream?.url||Player.audio.dataset.trackId!==String(L.trackId));i++){
      await sleep(200);signal.throwIfAborted();
    }
    // Catalogue duration may be truncated to seconds. Prefer the actual media
    // clock for the cache key and the recording check during a cold load.
    for(let i=0;i<20&&Player.audio.dataset.trackId===String(L.trackId)&&
      !(Player.audio.duration>0&&Number.isFinite(Player.audio.duration));i++){
      await sleep(100);signal.throwIfAborted();
    }
    const s=Player.stream,t=Player.current,d=duration();
    if(t?.id!==L.trackId||Player.audio.dataset.trackId!==String(t.id)||!s?.url||s.preview||!d||d>900)return;
    const hasModel=await check();
    signal.throwIfAborted();
    if(!hasModel&&!base.synced){message='Для текста без времени строк нужна модель распознавания.';settings();return}
    const id=await TrackWaveform.fingerprint(t,s);
    const raw=new TextEncoder().encode(JSON.stringify([id,Math.round(d*10),base,hasModel,5]));
    const key=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',raw))).join('.');
    const stored=await cache(key).catch(()=>null);
    const detailed=mode()==='words';
    const hit=unpack(stored,base);
    signal.throwIfAborted();
    if(hit){
      publish(job,hit);
      if(stored.polish)status(job,'Синхронизация загружена из локального кэша. Уточняем вокал.');
      if(!stored.polish&&!stored.through&&(!detailed||stored.detailed!==false||!stored.lines.some(l=>l?.kind==='voice'))){
        status(job,'Синхронизация загружена из локального кэша.');return;
      }
    }
    if(saving()){status(job,'Анализ приостановлен для экономии ресурсов.');return}
    if(background?.key===key&&background.detailed===detailed&&!background.controller.signal.aborted){
      const previous=background;background=null;
      previous.L=L;previous.update=job.update;task=previous;
      if(previous.latest)publish(previous,previous.latest);
      status(previous,'Продолжаем анализ вокала.');return;
    }
    const resume=base.synced&&hit&&(stored.polish||stored.through>0&&stored.through<d&&stored.detailed===detailed)?hit:null;
    Object.assign(job,{key,detailed});
    await sleep(420);signal.throwIfAborted();
    const tokens=hasModel?await fetch('verse-tokens.txt',{signal}).then(r=>r.text()):'';
    signal.throwIfAborted();
    if(saving())return;
    // Let refinement finish after a skip when the new track needs no work.
    // Never alternate two different separation models on the native thread.
    if(background?.polish)background.controller.abort();
    job.canFinish=true;
    job.polish=!!resume?.polish;
    const remember=(result,model,through=0,polish=false)=>{
      job.latest=result;
      if(!hasModel||model)void cache(key,{...pack(result),detailed,through,polish}).catch(()=>{});
    };
    status(job,resume?'Продолжаем анализ вокала.':'Подготовка звука для синхронизации…');
    const response=await runAnalysis(job,{base,tokens,model:hasModel,detailed,resume},t,s,d,remember);
    signal.throwIfAborted();
    if(response.saved)return;
    const a=response.result;
    if(a){
      remember(a,response.model);
      publish(job,a);
      status(job,a.lines.some(l=>l?.kind==='ctc')?'Границы слов уточнены по вокалу.':'Найдены вокальные фразы. Время слов приблизительное.');
    }else status(job,'Не удалось уверенно сопоставить вокал. Сохранена исходная разметка.');
  }
  async function runAnalysis(job,config,t,s,d,remember){
    const {signal}=job.controller;
    let worker,resolve,reject,finished,verified=false,head,held;
    const completion=new Promise((ok,fail)=>{resolve=ok;reject=fail});
    // A worker might report failure before the rest of the stream arrives.
    completion.catch(()=>{});
    const end=(result,error)=>{
      if(finished)return;
      finished=true;worker?.terminate();
      if(error)reject(error);else resolve(result);
    };
    const cancel=()=>end(null,signal.reason);
    signal.addEventListener('abort',cancel,{once:true});
    function send(buf,prefix){
      if(finished)return;
      const left=buf.getChannelData(0),right=buf.numberOfChannels>1?buf.getChannelData(1):null;
      const first=!worker;
      if(first){
        worker=new Worker('verse-worker.js',{type:'module'});
        const current=worker;
        worker.onerror=e=>{if(worker===current)end(null,Error(e.message))};
        worker.onmessage=async({data})=>{
          if(worker!==current||finished||signal.aborted)return;
          if(data.error)return end(null,Error(data.error));
          if(data.done)return end(data);
          if(data.coverage){
            remember(data.coverage,data.model,0,true);
            job.polish=true;
            if(job!==task&&task?.canFinish)return end({saved:true});
            publish(job,data.coverage,true);
            status(job,'Весь текст синхронизирован. Уточняем вокал…');return;
          }
          if(data.partial){
            if(verified)remember(data.partial,data.model,data.through,data.polish);
            else held=data;
            publish(job,data.partial,true);
            return;
          }
          if(data.progress!=null){
            status(job,(job.polish?'Текст готов. Уточнение вокала · ':data.fast?'Анализ голоса · ':'Анализ вокала на устройстве · ')+data.progress+' %');return;
          }
          if(!['resonance_demix','verse_analyze'].includes(data.cmd))return;
          try{
            const buffer=await infer(job,data);
            if(!finished&&worker===current)worker.postMessage({buffer},[buffer]);
          }catch(e){if(!finished&&worker===current)worker.postMessage({error:String(e)})}
        };
      }
      const fields=first?{...config,prefix,duration:prefix?d:buf.duration}:{tail:true};
      worker.postMessage({...fields,left,right},right?[left.buffer,right.buffer]:[left.buffer]);
    }
    function decode(bytes){
      return new OfflineAudioContext(2,1,44100).decodeAudioData(bytes);
    }
    async function read(stream){
      const onHead=(part,total)=>{
        if(config.resume||!config.base.synced||d<30||stream.quality!=='mid'||!(total>part.byteLength))return;
        const fraction=part.byteLength/total;
        // A truncated file is decodable for constant-rate MP3. Other codecs
        // simply wait for the full decode. Persist nothing before validation.
        head=decode(part.slice(0)).then(buf=>{
          if(!finished&&!verified&&buf.duration>12&&Math.abs(buf.duration-d*fraction)<.35)send(buf,true);
        }).catch(()=>{});
      };
      const bytes=await TrackWaveform.sourceBytes(stream.url,signal,()=>{},onHead);
      signal.throwIfAborted();
      const buf=await decode(bytes);
      signal.throwIfAborted();
      if(Math.abs(buf.duration-d)>.45||buf.duration>900||buf.length<22050)throw Error('Другая запись');
      return buf;
    }
    try{
      let buf;
      // Do not touch the player's stream, user imports or alternate editions.
      if(!s.original&&!s.syncKey&&['high','flac'].includes(s.quality)&&!s.url.startsWith('blob:')){
        try{
          const alt=await api('getStream',t.id,'mid');
          signal.throwIfAborted();
          if(alt?.url&&!alt.preview&&alt.quality==='mid')buf=await read(alt);
        }catch{
          signal.throwIfAborted();
          await head;
          if(worker){
            worker.terminate();worker=null;held=null;
            publish(job,config.resume);
          }
        }
      }
      buf??=await read(s);
      verified=true;
      if(held)remember(held.partial,held.model,held.through);
      send(buf,false);
      return await completion;
    }finally{
      finished=true;worker?.terminate();signal.removeEventListener('abort',cancel);
    }
  }
  function begin(L,update,redraw=false){
    stop(redraw?null:'begin');
    if(!L?.data||L.data==='none')return;
    L.base??=L.data;
    const job=task={L,update,controller:new AbortController()};
    commit(job,L.aligned);
    if(redraw)update();
    void analyze(job).catch(e=>{
      if(task!==job||job.controller.signal.aborted)return;
      message=job.polish?'Дополнительное уточнение недоступно. Быстрая разметка сохранена.':'Анализ недоступен. Используется исходная разметка.';settings();
      console.warn('Nova Verse:',e.name||'Audio');
    }).finally(()=>{
      job.canFinish=false;
      if(background===job)background=null;
    });
  }
  const note='<span class="v-rest" aria-label="Инструментальный фрагмент" role="img"><svg viewBox="0 0 42 42" aria-hidden="true"><path d="M13 29V10L34 5v21M13 16l21-5" fill="none" stroke="currentColor" stroke-width="2.7" stroke-linecap="round" stroke-linejoin="round"/><path d="M13 10l21-5v6l-21 5z"/><ellipse cx="8.6" cy="31" rx="6.1" ry="4.3" transform="rotate(-23 8.6 31)"/><ellipse cx="29.5" cy="27.5" rx="6.1" ry="4.3" transform="rotate(-23 29.5 27.5)"/></svg><i></i><i></i><i></i></span>';
  function bind(key,node,line){
    const old=active.get(key);
    if(old&&old.node===node&&old.line===line)return;
    if(old){
      old.node.classList.remove('v-fade','v-live');
      if(old.node.isConnected)old.node.textContent=old.text;
      active.delete(key);
    }
    if(!node||!line||!Number.isFinite(line.end))return;
    const text=node.textContent;
    const v={node,line,text,at:-2,pos:-1};
    if(line.gap){
      node.innerHTML=note;
      v.symbol=node.firstChild;v.symbol.classList.toggle('v-outro',!!line.final);
    }else if(mode()!=='off'&&line.words?.length&&text){
      const same=text.trim()===line.text.trim();
      const seq=same?line.words:distribute(text,line.t,line.end);
      v.words=seq;
      const frag=document.createDocumentFragment();
      v.nodes=seq.map(w=>{
        const el=document.createElement('span');el.className='v-word';
        el.textContent=w.text.trimEnd();frag.append(el);
        const space=w.text.slice(w.text.trimEnd().length);if(space)frag.append(space);
        return el;
      });
      node.replaceChildren(frag);node.classList.add('v-live');
    }
    active.set(key,v);paintOne(v,Player.audio.currentTime-(App.lyrics.offset||0));
  }
  const bassBins=new Uint8Array(12);
  let sampleAt=-1,level=0,floor=0;
  function bass(at){
    const analyser=window.AudioFX?.analyser;
    if(!analyser||!Player.playing)return 0;
    if(Math.abs(sampleAt-at)<.025)return level;
    sampleAt=at;
    analyser.getByteFrequencyData(bassBins);
    let sum=0;for(let i=2;i<10;i++)sum+=bassBins[i];
    const power=sum/2040;
    floor=.9*floor+.1*power;
    level=clamp(.24*power+3.1*(power-floor),0,1);
    return level;
  }
  function paintOne(v,at){
    const {line,node,words,symbol}=v;
    if(symbol){
      const left=line.end-at;
      const dots=left<=1?3:left<=2?2:left<=3?1:0;
      if(dots!==v.dots){v.dots=dots;symbol.dataset.count=dots}
      if(!line.final&&left<.34&&!preference.matches&&!window.NpDetails?.calm?.())symbol.style.opacity=String(clamp(left/.32,.05,1));
      else if(symbol.style.opacity)symbol.style.opacity="";
      if(!preference.matches&&!document.body.matches('.perf-eco,.reduce-motion')&&!window.NpDetails?.calm?.()){
        const p=App.lyrics.pulses||[];
        let a=0,b=p.length;
        while(a<b){const m=(a+b)>>1;if(p[m]<=at)a=m+1;else b=m}
        const elapsed=Math.max(0,at-line.t),dt=at-p[a-1];
        const strength=p.length&&dt<1?Math.exp(-dt*7):.16+.1*Math.cos(elapsed*3.1)+.74*bass(at);
        const angle=Math.sin(elapsed*2.35)*5;
        symbol.firstChild.style.transform='rotate('+angle.toFixed(2)+'deg) scale('+(1+.105*strength).toFixed(3)+')';
      }else symbol.firstChild.style.transform='';
      return;
    }
    const dim=!!line.dim&&at>=line.end;
    if(dim!==v.dim){node.classList.toggle('v-fade',dim);v.dim=dim}
    if(!words)return;
    const k=indexAt(words,at),word=words[k];
    if(k!==v.at){
      for(let j=Math.max(0,Math.min(v.at,k));j<=Math.min(words.length-1,Math.max(v.at,k));j++){
        const s=v.nodes[j];
        s.classList.toggle('v-done',j<k);
        s.classList.toggle('v-now',j===k);
        s.style.removeProperty('--v-p');
      }
      v.at=k;v.pos=-1;
    }
    if(!word)return;
    const fraction=clamp((at-word.t)/(word.end-word.t),0,1);
    const pct=preference.matches||document.body.matches('.perf-eco,.reduce-motion')||document.getElementById('nowPlaying').classList.contains('np-quiet')?1000:Math.round(fraction*1000);
    if(pct!==v.pos){
      const span=v.nodes[k];
      span.style.setProperty('--v-p',(pct/10)+'%');
      span.classList.toggle('v-done',pct===1000);
      span.classList.toggle('v-now',pct!==1000);
      v.pos=pct;
    }
  }
  function paint(time){
    if(document.hidden)return;
    const at=time-(App.lyrics.offset||0);
    if((studioClock||NP.isOpen)&&App.lyrics.data?.synced){
      const k=indexAt(App.lyrics.data.lines,at);
      if(k!==lastTick){
        lastTick=k;
        if(studioClock)studioClock();
        if(NP.isOpen)window.LiquidPlayer?.verseChanged?.();
      }
    }
    if(!active.size)return;
    for(const [key,v] of active){
      if(!v.node.isConnected){active.delete(key);continue}
      if(key==='side'?App.panel!=='lyrics':key!=='studio'&&!NP.isOpen)continue;
      if(key==='np'&&!NP.lyricsOn)continue;
      if(v.last===at)continue;
      v.last=at;paintOne(v,at);
    }
  }
  return {labels,mode,change,attach,begin,stop,bind,paint,settings,studio,get watching(){return !!studioClock},get revision(){return revision},get status(){return message}};
})();
