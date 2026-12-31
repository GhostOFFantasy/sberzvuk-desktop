'use strict';
// A single account-bound controller. All audio and ranking run off the UI thread.
window.MyFlow=(()=>{
  const {brief,key,unique,modes}=FlowCore;
  const defaults={mode:'auto',novelty:50,audio:true,private:false};
  const day=86400000;
  const sid=()=>crypto.randomUUID?.()||String(Math.random());
  const id=t=>String(t?.id||'');
  const valid=t=>t?.title && /^\d{1,24}$/.test(id(t));
  const later=ms=>new Promise(r=>setTimeout(r,ms));
  const notify=()=>window.dispatchEvent(new CustomEvent('zg:flow'));
  const early=(p,ms,otherwise=[])=>Promise.race([p.catch(()=>otherwise),later(ms).then(()=>otherwise)]);
  const choose=a=>a[Math.floor(Math.random()*a.length)];
  const isZvuk=src=>src?.kind==='wave'&&src.provider==='zvuk';
  // The selected tab is only a preference for the next start. An active or
  // pending queue keeps its own provider until the player replaces it.
  function novaBackground(ctx){
    const src=Player._waitingSource&&ctx?.starting||Player.source;
    return src?.kind==='wave'?!isZvuk(src):App.settings?.flowProvider!=='zvuk';
  }
  let active=null, bound=false, listen=null;
  function account(){
    return !App.demo && !App.profile?.offline && App.profile?.id ? String(App.profile.id) : '';
  }
  function current(ctx){return active===ctx&&ctx?.owner===account()}
  function simple(ctx,op,data={}){
    if(!current(ctx)||!ctx.owner)return Promise.reject(Error('Войдите в аккаунт Звука'));
    return window.__TAURI__.core.invoke('flow_action',{owner:ctx.owner,op,data}).then(value=>{
      if(!current(ctx))throw Error('Профиль изменился');
      return value;
    });
  }
  const maxBank=320;
  function detach(l){
    if(!l?.tap)return;
    try{l.tap.src.disconnect(l.tap.node)}catch{}
    l.tap=null;
  }
  // An unconnected analyser branch before EQ. Never record PCM or tap the output device.
  function observe(l,pos,dur){
    const c=active,fx=window.AudioFX;
    if(!fx?.src||!fx.ctx||!enabled(c)||!c.prefs.audio||l.ignore||(!l.wave&&!App.likes.track.has(id(l.track)))||
       !Number.isFinite(dur)||dur<35||quiet()||c.batteryLow||Player.stream?.preview||Player.stream?.original||
       Player.audio.paused||Player.audio.seeking||Player.waitingForNetwork||!Player.playing){
      detach(l);return;
    }
    const segment=pos<12?0:Math.abs(pos-dur*.56)<6?1:pos>dur-17&&pos<dur-1?2:-1;
    if(segment<0||l.sections.has(segment)){detach(l);return}
    try{
      if(l.tap?.part!==segment){
        detach(l);
        const node=fx.ctx.createAnalyser();
        node.fftSize=4096;node.smoothingTimeConstant=0;
        l.tap={part:segment,node,src:fx.src,buf:new Float32Array(node.frequencyBinCount),frames:[],at:pos};
        fx.src.connect(node);
        return;
      }
      const tap=l.tap;
      if(pos-tap.at<.21)return;
      tap.at=pos;
      tap.node.getFloatFrequencyData(tap.buf);
      const frame=new Array(17).fill(0);
      for(let i=3;i<tap.buf.length;i++){
        const hz=i*fx.ctx.sampleRate/4096;
        if(hz>7800)break;
        const db=tap.buf[i];if(!Number.isFinite(db)||db< -85)continue;
        const p=10**(Math.min(0,db)*.1);
        frame[hz<150?0:hz<550?1:hz<2500?2:3]+=p;
        if(hz>95&&hz<1500&&db>=tap.buf[i-1]&&db>=tap.buf[i+1]){
          const note=Math.round(69+12*Math.log2(hz/440));
          frame[4+note%12]+=Math.sqrt(p);
        }
      }
      const power=frame[0]+frame[1]+frame[2]+frame[3];if(power<1e-7)return;
      frame[16]=Math.max(0,Math.min(1,(Math.log10(power)+5)/5));
      for(let i=0;i<4;i++)frame[i]/=power;
      tap.frames.push(frame.map(x=>Math.round(x*10000)/10000));
      if(tap.frames.length<16)return;
      l.sections.add(segment);detach(l);
      const generation=c.generation;
      enqueue(c,()=>enabled(c)&&c.prefs.audio&&c.generation===generation?
        simple(c,'section',{id:id(l.track),part:segment,frames:tap.frames}):null)
        .then(()=>{if(current(c)&&c.generation===generation&&listen===l)requestMix(c,450)}).catch(()=>{});
    }catch{detach(l)}
  }
  function reset(){
    detach(listen);active?.power?.abort();
    if(active){stopBackground(active);active.generation++}
    active=null;listen=null;notify();
    document.querySelectorAll('dialog.flow-dialog').forEach(el=>el.close());
  }
  function init(){
    reset();
    const ctx=active={
      owner:account(),session:sid(),prefs:{...defaults},choices:[],imports:[],metrics:[],sounds:0,
      seeds:[],library:new Map(),streak:0,round:0,perf:{},tracks:new Map(),status:new Map(),artists:new Map(),familiar:new Set(),
      generation:0,version:0,tasks:Promise.resolve(),seenAudio:new Set(),failed:new Map(),
      preferred:[],memory:[],ready:false,lastPlay:null,coverage:{scanned:0,total:0,sounds:0},
      triedArtists:new Set(),adjacent:new Map(),audioRetry:new Map()
    };
    ctx.start=ctx.owner?simple(ctx,'init').then(s=>{
      Object.assign(ctx,s,{prefs:{...defaults,...s.prefs},ready:true});
      notify();
    }).catch(()=>{ctx.ready=false;notify()}):Promise.resolve();
    ctx.power=typeof AbortController==='function'?new AbortController():null;
    navigator.getBattery?.().then(b=>{
      if(!current(ctx)||!ctx.power)return;
      const update=()=>{
        const low=ctx.batteryLow;
        ctx.batteryLow=!b.charging&&b.level<=.35;
        if(ctx.batteryLow){detach(listen);clearTimeout(ctx.scanTimer);ctx.scanTimer=null}
        else if(low)resumeStudy(ctx);
      };
      update();
      for(const ev of ['chargingchange','levelchange'])b.addEventListener(ev,update,{signal:ctx.power.signal});
    }).catch(()=>{});
    if(ctx.power)window.addEventListener('online',()=>resumeStudy(ctx),{signal:ctx.power.signal});
    if(!bound){bind();bound=true}
    return ctx.start;
  }
  function remember(ctx,tracks){
    for(const t of tracks||[])if(valid(t))ctx.tracks.set(id(t),t);
    while(ctx.tracks.size>1800)ctx.tracks.delete(ctx.tracks.keys().next().value);
  }
  function catalog(ctx,method,...args){
    if(!current(ctx))return Promise.reject(Error('Другой профиль'));
    return window.zvuk.call(method,...args).then(value=>{
      if(!current(ctx))throw Error('Другой профиль');
      return value;
    });
  }
  function muted(ctx,t){
    if(!ctx.choices.length)return false;
    const row=brief(t);
    return ctx.choices.some(c=>(!c.until||c.until>Date.now()/1000)&&
      (c.kind==='artist'?row.artists.some(a=>'a:'+a===c.target):c.id===row.id||c.target==='k:'+row.key));
  }
  function quiet(){
    return App.settings?.performanceMode==='eco'||navigator.connection?.saveData||
      /(^|-)2g$/.test(navigator.connection?.effectiveType||'')||App.profile?.offline||!navigator.onLine;
  }
  function novelty(ctx){
    const p=ctx.prefs;
    if(p.private)return 50;
    if(p.mode==='discover')return 100;
    return p.novelty;
  }
  function stopBackground(ctx){
    for(const k of ['growTimer','audioTimer','mixTimer','prefetch','scanTimer','planTimer','libraryTimer']){
      clearTimeout(ctx[k]);ctx[k]=null;
    }
    ctx.study=null;ctx.lastPlay=null;ctx.prior=null;ctx.adjacent.clear();ctx.triedArtists.clear();
    ctx.coverage={scanned:0,total:0,sounds:0};
  }
  function buffered(a){
    if(!a||a.seeking||a.readyState<3)return false;
    if(!a.buffered?.length)return true;
    for(let i=0;i<a.buffered.length;i++){
      if(a.buffered.start(i)<=a.currentTime&&a.buffered.end(i)-a.currentTime>=4)return true;
    }
    return false;
  }
  function spare(ctx){
    return enabled(ctx)&&!quiet()&&!ctx.batteryLow&&!Player.waitingForNetwork&&!Player._waitingSource&&
      !Player._loadingStream&&(!Player.playing||buffered(Player.audio))&&
      App.route?.view!=='resonance'&&!document.body.matches('.recap-film-open');
  }
  // Keep the entire account index compact. Full track objects live only in
  // bounded pools, and the next launch needs just the missing IDs.
  function owns(ctx,s){
    return !!s&&enabled(ctx)&&novaBackground(ctx)&&ctx.study===s&&s.likes===App.likes.track&&s.size===s.likes.size;
  }
  function progressStudy(ctx,s){
    if(!owns(ctx,s))return;
    ctx.coverage={scanned:s.scanned.size,total:s.ids.length,sounds:s.sounds.size};
    window.dispatchEvent(new CustomEvent('zg:flow-coverage',{detail:ctx.coverage}));
  }
  function learnedSound(ctx,trackId){
    ctx.seenAudio.add(trackId);
    const s=ctx.study;
    if(owns(ctx,s)&&s.members.has(trackId)&&s.likes.has(trackId)&&!s.sounds.has(trackId)){
      s.sounds.add(trackId);progressStudy(ctx,s);
    }
  }
  function indexRows(s,rows){
    for(const row of rows){
      if(!s.members.has(row.id)||!s.likes.has(row.id)||s.scanned.has(row.id))continue;
      s.scanned.add(row.id);
      if(row.key)s.songs.add(row.key);
      if(row.sound)s.sounds.add(row.id);
      for(const a of new Set(row.artists||[]))s.counts.set(a,(s.counts.get(a)||0)+1);
    }
  }
  async function studyTracks(ctx,s,list){
    if(!owns(ctx,s))return;
    const gen=ctx.generation;
    await s.ready;
    const rows=[];
    const validNow=()=>owns(ctx,s)&&gen===ctx.generation&&rows.every(row=>s.likes.has(row.id));
    if(!validNow())return;
    for(const t of list){
      if(!valid(t)||!s.members.has(id(t))||!s.likes.has(id(t))||s.scanned.has(id(t)))continue;
      rows.push({...brief(t),album:String(t.release?.id||'')});
    }
    if(!rows.length)return;
    // Saving precedes marking a batch complete so a failed write is retried
    // on the next launch, even if the UI is closed immediately afterwards.
    const saved=await enqueue(ctx,()=>validNow()?simple(ctx,'collection_add',rows):false);
    if(!saved||!validNow())return;
    indexRows(s,rows);progressStudy(ctx,s);
  }
  function scanLater(ctx,s,delay){
    if(!owns(ctx,s)||!s.loaded||s.busy||ctx.scanTimer!=null||s.cursor>=s.pending.length||
       s.scanned.size===s.ids.length||quiet()||ctx.batteryLow||s.failures>=3)return;
    ctx.scanTimer=setTimeout(async()=>{
      ctx.scanTimer=null;
      if(!owns(ctx,s))return;
      // Re-arm through playing/warm when a slow stream needs the connection.
      if(!spare(ctx)||ctx.analyzing||ctx.growing){
        if(++s.defers<=3)scanLater(ctx,s,15000);
        return;
      }
      s.defers=0;
      const gen=ctx.generation,ids=[];
      let end=s.cursor;
      while(end<s.pending.length&&ids.length<80){
        const k=s.pending[end++];if(!s.scanned.has(k))ids.push(k);
      }
      if(!ids.length){s.cursor=end;return}
      s.busy=true;
      const applicable=()=>owns(ctx,s)&&gen===ctx.generation&&!quiet()&&!ctx.batteryLow;
      try{
        const list=await catalog(ctx,'getTracks',ids);
        if(!applicable())return;
        if(!Array.isArray(list))throw Error('Пустой ответ каталога');
        const asked=new Set(ids);
        const got=list.filter(t=>valid(t)&&asked.has(id(t))&&s.likes.has(id(t)));
        await studyTracks(ctx,s,got);
        if(!applicable())return;
        s.cursor=end;s.failures=0;
        // A missing catalogue item must not hold up the rest of the library.
        // Unavailable/omitted IDs remain pending for the next launch.
        const available=unique(got).filter(t=>t.availability!==false&&!muted(ctx,t));
        remember(ctx,available);
        const artists=new Set();
        const variety=available.filter(t=>{
          const a=t.artists?.[0]?.id;
          if(!a||artists.has(a))return false;
          artists.add(a);return true;
        });
        ctx.preferred=unique([...ctx.preferred.slice(0,40),...variety,...ctx.preferred.slice(40)]).slice(0,240);
      }catch{if(applicable())s.failures++}
      finally{
        s.busy=false;
        scanLater(ctx,s,s.failures?30000*s.failures:11000);
      }
    },delay);
  }
  function resumeStudy(ctx){
    if(!enabled(ctx)||!novaBackground(ctx)||quiet()||ctx.batteryLow)return;
    const likes=App.likes.track;
    if(owns(ctx,ctx.study)){
      ctx.study.defers=0;scanLater(ctx,ctx.study,7600);
      return ctx.study;
    }
    clearTimeout(ctx.scanTimer);ctx.scanTimer=null;
    const ids=[];
    for(const v of likes){if(/^\d{1,24}$/.test(v))ids.push(String(v));if(ids.length>=20000)break}
    const s=ctx.study={likes,size:likes.size,ids,members:new Set(ids),scanned:new Set(),songs:new Set(),
      sounds:new Set(),counts:new Map(),pending:[],cursor:0,defers:0,failures:0};
    progressStudy(ctx,s);
    if(!ids.length&&!App.collection)return s;
    const gen=ctx.generation;
    s.ready=enqueue(ctx,()=>owns(ctx,s)&&gen===ctx.generation?simple(ctx,'collection',{ids}):null)
      .then(result=>{
        if(!owns(ctx,s))return;
        if(gen!==ctx.generation){ctx.study=null;resumeStudy(ctx);return}
        indexRows(s,result?.rows||[]);
        for(const k of result?.soundIds||[])if(s.members.has(k))s.sounds.add(k);
        for(const k of s.sounds)ctx.seenAudio.add(k);
        for(const k of ids)if(ctx.seenAudio.has(k))s.sounds.add(k);
        // Mix recent favourites with older ones from across the list. A short
        // session should not index only the last few releases of one artist.
        const missing=ids.filter(k=>!s.scanned.has(k)),width=Math.ceil(missing.length/8);
        for(let i=0;i<width;i++)for(let j=i;j<missing.length;j+=width)s.pending.push(missing[j]);
        s.loaded=true;progressStudy(ctx,s);scanLater(ctx,s,7600);
      }).catch(()=>{if(owns(ctx,s))ctx.study=null});
    return s;
  }
  function warm(){
    const ctx=active;
    if(!ctx?.owner||!current(ctx)||!novaBackground(ctx))return;
    if(ctx.warming){resumeStudy(ctx);return ctx.warming}
    const task=ctx.warming=(async()=>{
      await ctx.start;
      if(!enabled(ctx)||!novaBackground(ctx)||quiet()||ctx.batteryLow){if(ctx.warming===task)ctx.warming=null;return}
      const s=resumeStudy(ctx);
      const liked=Array.from(App.likes.track);
      ctx.preferred=[];ctx.memory=[];ctx.artists.clear();
      const old=ctx.imports.map(v=>v.id);
      if(old.length>20)old.push(...old.splice(0,Math.floor(Math.random()*old.length)));
      const seeds=ctx.seeds.map(v=>v.id);
      const offset=liked.length?Math.floor(Math.random()*liked.length):0;
      const ids=[...new Set([...seeds.slice(0,12),...old.slice(0,20),...liked.slice(0,12),...liked.slice(offset),...liked])].slice(0,70);
      const restored=new Map();
      const spare=(ctx.catalogue||[]).filter(v=>!ids.includes(v.id)&&!App.likes.track.has(v.id));
      const begin=spare.length?Math.floor(Math.random()*spare.length):0;
      for(const row of [...spare.slice(begin),...spare.slice(0,begin)].slice(0,24)){
        restored.set(row.id,row);ids.push(row.id);
      }
      const take=(list,history)=>{
        if(!current(ctx)||ctx.warming!==task||ctx.prefs.private||!novaBackground(ctx)||(!history&&!owns(ctx,s)))return;
        if(!history)studyTracks(ctx,s,list).catch(()=>{});
        remember(ctx,list);
        for(const t of unique(list)){
          const k=key(t);
          if(!history&&restored.has(id(t))){
            const row=restored.get(id(t));
            if(!muted(ctx,t))ctx.library.set(id(t),{...t,_flow:{source:row.source,route:row.route,restored:true}});
            continue;
          }
          ctx.familiar.add(k);
          if(history){
            const at=Date.parse(t.playedAt);
            if(at>0)ctx.status.set(k,Math.max(at,ctx.status.get(k)||0));
            ctx.memory.push(t);
          }else ctx.preferred.push(t);
          for(const art of t.artists||[]){
            const a=String(art.id);
            ctx.artists.set(a,Math.min(1,(ctx.artists.get(a)||0)+(history?0.12:0.23)));
          }
        }
      };
      await Promise.allSettled([
        api('listeningHistory',100).then(v=>take(v,true)),
        ids.length&&catalog(ctx,'getTracks',ids).then(v=>take(v,false))
      ]);
    })().catch(()=>{});
    return ctx.warming;
  }
  function anchorFor(ctx,opts){
    if(ctx.prefs.private)return null;
    const t=ctx.prefs.mode==='same'?ctx.pin||Player.current:ctx.positive;
    if(valid(t)&&!muted(ctx,t)&&!ctx.failed.has(id(t)))return t;
    const pool=unique([...ctx.seeds.map(v=>ctx.tracks.get(v.id)),...ctx.preferred,...ctx.memory]).filter(t=>!muted(ctx,t)&&!ctx.failed.has(id(t)));
    return choose(Math.random()<0.65?pool.slice(0,15):pool);
  }
  function describe(ctx,t){
    const k=key(t);
    const at=ctx.status.get(k);
    const age=at?Math.max(0,(Date.now()-at)/day):null;
    const liked=App.likes.track.has(id(t));
    const study=owns(ctx,ctx.study)?ctx.study:null;
    const affinity=Math.max(0,...(t.artists||[]).map(a=>{
      const artist=String(a.id),n=study?.counts.get(artist)||0;
      return App.likes.artist.has(artist)?1:Math.max(ctx.artists.get(artist)||0,n/(n+3));
    }));
    const imported=ctx.imports.some(row=>row.id===id(t)||row.key===k);
    const released=Date.parse(t.release?.date);
    return {...brief(t),age,liked,affinity,imported,album:String(t.release?.id||''),route:t._flow?.route||'',
      fresh:released<=Date.now()&&released>Date.now()-day*60,known:liked||imported||ctx.familiar.has(k)||!!study?.songs.has(k),
      src:t._flow?.source||'wave',seed:t._flow?.seed||''};
  }
  function label(list,source,seed){
    return unique(list).map(t=>({...t,_flow:{source,seed:id(seed),title:seed?.title||''}}));
  }
  function enabled(ctx){return ctx?.ready && current(ctx)&&!ctx.prefs.private}
  function timing(ctx,metric,start){
    if(!enabled(ctx))return;
    const queue=ctx.perf[metric]??=[];
    queue.push(Math.round((performance.now()-start)*100)/100);
    if(queue.length>80)queue.shift();
  }
  async function rank(ctx,candidates,recent,limit,anchor,mode=ctx.prefs.mode,opts={}){
    const start=performance.now();
    const tracks=unique(candidates).filter(t=>!muted(ctx,t)).slice(0,360);
    const known=new Map(tracks.map(t=>[id(t),t]));
    const modeId=ctx.prefs.private?'auto':mode;
    if(!tracks.length)return [];
    const rows=tracks.filter(t=>modeId!=='same'||!anchor||key(t)!==key(anchor)).map(t=>describe(ctx,t));
    const options={rows,mode:modeId,novelty:novelty(ctx),session:ctx.session,limit,
      offset:recent.length,filtered:!!filters(opts),
      audio:ctx.prefs.audio,current:id(Player.current),anchor:id(anchor),recent:recent.slice(-200).filter(valid).map(t=>({...brief(t),src:t._flow?.source||'',known:t._flow?.known??true}))};
    let order;
    try{order=await simple(ctx,'rank',options)}
    catch(e){
      if(!current(ctx))return [];
      const past=new Set(recent.filter(valid).map(key));
      for(const row of rows)if((row.age!=null&&row.age<.25)||
        (ctx.failed.has(row.id)&&Date.now()-ctx.failed.get(row.id)<day))past.add(row.key);
      order=rows.filter(t=>!past.has(t.key)&&(modeId!=='discover'||!t.known)).slice(0,limit)
        .map(t=>({...t,why:t.src,source:t.src}));
    }
    timing(ctx,'rank',start);
    return order.map(meta=>{
      const t=known.get(meta.id);
      if(!t)return null;
      if(meta.cached&&enabled(ctx))learnedSound(ctx,meta.id);
      // Copy only source metadata from an old queue entry. Never reuse labels,
      // comparison data or a cue from a previous ranking after a fallback.
      const {seed,title,route}=t._flow||{};
      return {...t,_flow:{seed,title,route,...meta,mode:modeId,session:options.session}};
    }).filter(Boolean);
  }
  const filters=(opts={})=>opts.genres?.length||opts.instrumental||opts.language||opts.energy!=null||opts.fun!=null||opts.popularity!=null;
  // Keep the service order, including alternative editions of one recording.
  // Only repeated IDs are discarded. Do not copy any Nova decision metadata.
  async function zvukBatch(ctx,opts){
    const rows=await catalog(ctx,'personalWave',10,opts);
    const seen=new Set(),out=[];
    for(const item of rows||[]){
      if(!valid(item)||seen.has(id(item)))continue;
      seen.add(id(item));
      const {_flow,...t}=item;
      out.push(t);
    }
    return out;
  }
  function zvukSource(ctx,opts){
    const src={kind:'wave',provider:'zvuk',title:'Поток Звука',params:{opts,provider:'zvuk'},revision:0};
    src.fetchMore=async()=>{
      if(!ctx||!current(ctx))return [];
      const starting=Player._waitingSource&&Player.source!==src,seq=Player._sourceSeq;
      if(starting)ctx.starting=src;
      try{
        do{
          const rev=src.revision;
          let songs;
          try{songs=await zvukBatch(ctx,src.params.opts)}
          catch(e){
            if(!current(ctx)||seq!==Player._sourceSeq)return [];
            if(rev===src.revision)throw e;
          }
          if(!current(ctx)||seq!==Player._sourceSeq)return [];
          if(rev===src.revision)return songs;
          // A live queue is refilled by filtersChanged itself. Only retry
          // a pending start; returning the old list here would mix filters.
        }while(starting&&Player._waitingSource&&ctx.starting===src);
        return [];
      }finally{if(ctx.starting===src)ctx.starting=null}
    };
    return src;
  }
  function buildSource(opts={},initialAnchor=null,provider=App.settings?.flowProvider){
    const ctx=active;
    if(provider==='zvuk')return zvukSource(ctx,opts);
    if(provider!=null)opts={};
    const source={kind:'wave',provider:'nova',title:'Мой поток',params:{opts,provider:'nova'},bank:[],round:0,anchor:ctx?.pin||initialAnchor};
    // A filter can change while the initial request is in flight.
    const fetchBatch=async()=>{
      const start=performance.now();
      const opts=source.params.opts;
      if(!ctx||!current(ctx))return [];
      const generation=ctx.generation,seq=Player._sourceSeq;
      const relevant=()=>current(ctx)&&generation===ctx.generation&&seq===Player._sourceSeq&&!source.cancelled;
      await ctx.start;
      if(!relevant())return [];
      if(!ctx.ready){
        const batch=await catalog(ctx,'personalWave',10,opts);
        return relevant()?batch:[];
      }
      const first=Player.source!==source;
      const mode=ctx.prefs.private?'auto':ctx.prefs.mode;
      const waitWarm=warm();
      const broad=!filters(opts)&&enabled(ctx)&&!quiet()&&!ctx.batteryLow;
      const plan=source.plan;source.plan=null;
      const w=broad&&plan?.generation===generation&&plan.expires>Date.now()&&plan.opts===opts&&plan.streak===ctx.streak?
        plan.result:catalog(ctx,'personalWave',24,opts).then(v=>label(v,'wave'));
      w.catch(()=>{});
      if(broad||mode==='discover')await early(waitWarm,mode==='discover'?1800:first?180:450);
      if(!relevant())return [];
      if(broad&&!source.round&&mode!=='same'&&!source.bank.length){
        source.bank=Array.from(ctx.library.values()).reverse().slice(0,100);
      }
      if(!source.anchor||mode!=='same')source.anchor=anchorFor(ctx,opts);
      if(mode==='same'&&source.anchor)ctx.pin=source.anchor;
      if(broad&&!source.extra)extras(ctx,source);
      const recent=first?[]:Player.queue;
      // An independent catalogue result can start the queue if the main service is slow.
      let incoming=await early(w,broad?1150:4800);
      if(!relevant())return [];
      if(!incoming.length&&broad&&source.bank.length<12)incoming=await early(w,3650);
      if(!relevant())return [];
      if(!source.anchor&&broad){
        source.anchor=anchorFor(ctx,opts);
        if(source.anchor){
          if(mode==='same')ctx.pin=source.anchor;
          extras(ctx,source,true);
        }
      }
      if(broad){
        if(!incoming.length)await early(source.extra||Promise.resolve(),1500);
        else if(['same','past','favorites'].includes(mode))await early(source.extra||Promise.resolve(),430);
      }
      const pick=()=>relevant()?rank(ctx,[...incoming,...source.bank],recent,10,source.anchor,mode,opts):[];
      let result=await pick();
      if(result.length<3&&relevant()){
        const more=await early(catalog(ctx,'personalWave',26,{...opts,...(mode==='discover'&&opts.popularity==null?{popularity:0}:{})}),3500);
        incoming.push(...label(more,'wave'));
        result=await pick();
      }
      if(!relevant())return [];
      const out=new Set(result.map(key));
      source.bank=unique([...source.bank,...incoming]).filter(t=>!out.has(key(t))).slice(0,maxBank);
      remember(ctx,result);
      if(first)timing(ctx,'initial',start);
      source.round++;
      if(broad)scheduleGrowth(ctx,source);
      return result;
    };
    source.fetchMore=async()=>{
      if(!ctx||!current(ctx))return [];
      const starting=Player._waitingSource&&Player.source!==source;
      const seq=Player._sourceSeq;
      if(starting)ctx.starting=source;
      try{
        let value,revision;
        do{
          revision=ctx.generation;
          value=await fetchBatch();
        }while(current(ctx)&&revision!==ctx.generation&&!source.cancelled&&seq===Player._sourceSeq&&
          (source===Player.source||(starting&&Player._waitingSource&&ctx.starting===source)));
        return value;
      }finally{
        if(ctx.starting===source)ctx.starting=null;
      }
    };
    return source;
  }
  function extras(ctx,src,seedOnly=false){
    if(!enabled(ctx)||quiet()||ctx.batteryLow||(!seedOnly&&src.extra)||filters(src.params.opts))return src.extra;
    src.expanded=Date.now();
    const gen=ctx.generation,seq=Player._sourceSeq;
    const relevant=()=>enabled(ctx)&&gen===ctx.generation&&!src.cancelled&&seq===Player._sourceSeq;
    const mode=ctx.prefs.mode;
    const anchor=src.anchor;
    const artist=anchor?.artists?.[0];
    const add=(list,type,reason)=>{
      if(!relevant())return;
      const next=label(list,type,reason).filter(t=>id(t)!==id(anchor)&&!muted(ctx,t));
      const ids=new Set(next.map(id));
      src.bank=unique([...next,...src.bank.filter(t=>!ids.has(id(t)))]).slice(0,maxBank);
      remember(ctx,next);
      if(Player.source===src)requestMix(ctx,180);
    };
    const pool=unique([...ctx.memory,...ctx.preferred]).filter(t=>
      ctx.seeds.some(v=>v.id===id(t))||App.likes.track.has(id(t))||ctx.imports.some(v=>v.id===id(t))||ctx.status.has(key(t)));
    const shuffled=pool.map(t=>[t,Math.random()]).sort((a,b)=>a[1]-b[1]).map(p=>p[0]);
    if(mode!=='discover')add(shuffled.slice(0,36),'archive');
    const jobs=seedOnly&&src.extra?[src.extra]:[];
    if(anchor)jobs.push(catalog(ctx,'getRelatedTracks',id(anchor),22).then(v=>add(v,'related',anchor)));
    if(artist?.id)jobs.push(catalog(ctx,'radio','ARTIST',String(artist.id),0,18)
      .then(v=>add(v.tracks||[],'radio',artist)));
    if(!seedOnly&&mode!=='favorites'&&mode!=='past'){
      jobs.push(catalog(ctx,'personalWave',16,{...src.params.opts,popularity:0}).then(v=>add(v,'explore')));
    }
    if(!seedOnly&&(mode==='past'||(!ctx.deep&&mode==='auto'))){
      const offset=mode==='past'?400+100*Math.floor(Math.random()*5):200;
      jobs.push(catalog(ctx,'listeningHistory',100,offset).then(v=>{
        if(!relevant())return;
        ctx.deep=true;
        const tracks=unique(v?.items||[]);
        for(const t of tracks){
          const k=key(t),dt=Date.parse(t.playedAt);
          ctx.familiar.add(k);
          if(dt>0)ctx.status.set(k,Math.max(dt,ctx.status.get(k)||0));
        }
        ctx.memory=unique([...ctx.memory,...tracks]).slice(0,430);
        add(tracks.filter(t=>Date.now()-Date.parse(t.playedAt)>21*day).slice(0,36),'archive');
      }));
    }
    const task=Promise.allSettled(jobs).finally(()=>{if(src.extra===task)src.extra=null});
    src.extra=task;
    return task;
  }
  // Prepare metadata only, never a stream or the final order. Actual ranking is
  // deferred until refill so the last two reactions and manual edits still count.
  function planRefill(ctx,src){
    clearTimeout(ctx.planTimer);
    if(src?.kind!=='wave'||!src.bank||!enabled(ctx)||filters(src.params.opts))return;
    const gen=ctx.generation,opts=src.params.opts;
    const relevant=()=>gen===ctx.generation&&Player.source===src&&!src.cancelled&&!src.edited&&
      !src.updating&&!Player.canUndoQueue&&!Player._fetching&&Player.playing&&spare(ctx)&&
      Player.queue.length-Player.index===4;
    if(Player.queue.length-Player.index!==4)return;
    ctx.planTimer=setTimeout(()=>{
      if(!relevant()||ctx.growing||ctx.study?.busy||ctx.analyzing||src.plan?.expires>Date.now())return;
      const plan=src.plan={generation:gen,opts,streak:ctx.streak,expires:Date.now()+5*60000};
      plan.result=catalog(ctx,'personalWave',24,opts).then(v=>label(v,'wave')).catch(()=>{
        if(src.plan===plan)src.plan=null;
        return [];
      });
    },10500);
  }
  const firstArtist=t=>String(t?.artists?.[0]?.id||'');
  function seedTrack(ctx,anchor){
    const picks=new Map();
    for(const t of [...ctx.preferred,...ctx.memory]){
      const artist=firstArtist(t);
      if(!artist||artist===firstArtist(anchor)||picks.has(artist)||ctx.failed.has(id(t))||muted(ctx,t))continue;
      if(!App.likes.track.has(id(t))&&!ctx.seeds.some(r=>r.id===id(t))&&!ctx.status.has(key(t))&&!ctx.imports.some(r=>r.id===id(t)))continue;
      picks.set(artist,t);
    }
    const pool=Array.from(picks.values());
    const fresh=pool.filter(t=>!ctx.triedArtists.has(firstArtist(t)));
    if(!fresh.length)ctx.triedArtists.clear();
    const track=choose(fresh.length?fresh:pool);
    if(track)ctx.triedArtists.add(firstArtist(track));
    return track;
  }
  function adjacentArtist(ctx,artists){
    const fresh=[];
    for(const a of artists||[]){
      const k=id(a);
      if(!k||App.likes.artist.has(k)||ctx.artists.has(k)||ctx.study?.counts.has(k)||
        ctx.triedArtists.has(k)||ctx.choices.some(c=>c.target==='a:'+k))continue;
      fresh.push(a);ctx.adjacent.set(k,a);
    }
    while(ctx.adjacent.size>60)ctx.adjacent.delete(ctx.adjacent.keys().next().value);
    const pick=choose(fresh);
    if(pick){ctx.adjacent.delete(id(pick));ctx.triedArtists.add(id(pick))}
    return pick;
  }
  // A single low-priority lane. Two catalogue requests per expansion, no fan-out
  // on play, no background fetches in private mode, low power or manual filters.
  function scheduleGrowth(ctx,src){
    const generation=ctx.generation;
    const valid=()=>generation===ctx.generation&&!src.cancelled&&Player.source===src&&
      !filters(src.params.opts)&&Player.playing&&spare(ctx)&&!src.edited&&!Player.canUndoQueue;
    clearTimeout(ctx.growTimer);
    ctx.growTimer=setTimeout(async()=>{
      if(!valid()||ctx.growing||ctx.study?.busy||Date.now()-(ctx.grew||0)<30000)return;
      ctx.grew=Date.now();ctx.growing=true;
      const anchor=src.anchor;
      const persist=[];
      const record=(tracks,source,seed,route)=>{
        if(!valid())return;
        const clean=label(Array.isArray(tracks)?tracks:[],source,seed)
          .filter(t=>!muted(ctx,t)&&t.availability!==false&&id(t)!==id(seed)).slice(0,30);
        for(const t of clean){
          t._flow.route=route;
          persist.push({id:id(t),source,route});
          ctx.library.delete(id(t));ctx.library.set(id(t),t);
        }
        while(ctx.library.size>400)ctx.library.delete(ctx.library.keys().next().value);
        remember(ctx,clean);
        src.bank=unique([...clean,...src.bank]).slice(0,maxBank);
        if(clean.length)requestMix(ctx,280);
      };
      const q=async(method,...a)=>{if(!valid())return null;return catalog(ctx,method,...a).catch(()=>null)};
      try{
        const mode=ctx.prefs.mode;
        const cycle=mode==='same'?['release']:mode==='discover'||mode==='surprise'?
          ['adjacent','other','newcomer','shelf','release']:['other','adjacent','release','playlist','newcomer','shelf'];
        const phase=cycle[ctx.round++%cycle.length];
        const other=mode==='same'||phase==='playlist'||phase==='shelf'?null:seedTrack(ctx,anchor);
        if(phase==='other'&&other){
          record(await q('getRelatedTracks',id(other),26),'related',other,'related');
          const radio=await q('radio','ARTIST',firstArtist(other),0,24);
          record(radio?.tracks,'radio',other.artists[0],'radio');
        }else if(phase==='playlist'){
          const playlists=App.playlists||[];
          const target=choose(playlists)||{id:choose(Array.from(App.likes.playlist||[]))};
          if(target.id){
            const list=await q('getPlaylist',String(target.id),50);
            record(list?.tracks,'archive',null,'playlist');
          }else{
            const shelves=await q('popularShelves');
            const pl=choose(shelves?.editorial||[]);
            if(pl?.id)record((await q('getPlaylist',String(pl.id),45))?.tracks,'explore',null,'shelf');
          }
        }else if(phase==='shelf'){
          const shelves=await q('popularShelves');
          const pl=choose(shelves?.editorial||[]);
          if(pl?.id)record((await q('getPlaylist',String(pl.id),45))?.tracks,'explore',null,'shelf');
        }else{
          const neighbour=phase==='newcomer'?adjacentArtist(ctx,Array.from(ctx.adjacent.values())):null;
          const seed=neighbour||(other||anchor)?.artists?.[0];
          if(!seed?.id)return;
          const artist=await q('getArtist',id(seed));
          if(!valid()||!artist)return;
          const source=neighbour?'explore':'radio';
          record(artist.popularTracks,source,seed,'artist');
          const now=Date.now();
          const releases=(artist.releases||[]).filter(r=>r?.id&&Date.parse(r.date)<=now)
            .sort((a,b)=>Date.parse(b.date)-Date.parse(a.date));
          const fresh=releases.filter(r=>Date.parse(r.date)>now-60*day);
          const target=phase==='adjacent'?adjacentArtist(ctx,artist.relatedArtists):null;
          if(target){
            const tracks=await q('getArtistTracks',id(target),30);
            record(tracks,'related',target,'artist');
          }else if(releases.length){
            const release=choose(fresh.slice(0,4))||releases[0];
            const batch=await q('getRelease',String(release.id));
            const songs=batch?.tracks?.map(t=>({...t,release:{...release,...t.release}}));
            record(songs,source,seed,'artist');
          }
        }
      }catch{}finally{
        ctx.growing=false;
        if(valid()&&persist.length)enqueue(ctx,()=>valid()?simple(ctx,'candidates',persist):null).catch(()=>{});
      }
    },2100);
  }
  function requestMix(ctx,delay=125){
    if(!current(ctx)||!ctx.ready||Player.source?.kind!=='wave'||isZvuk(Player.source))return;
    clearTimeout(ctx.mixTimer);
    ctx.mixTimer=setTimeout(()=>mix(ctx).catch(()=>{}),delay);
  }
  // Сохраняем ссылку на очередь для проверок после await. Ручной блок
  // может содержать целую медиатеку и не помещаться в аргументы splice.
  function replaceTail(queue,from,tracks){
    for(let i=0;i<tracks.length;i++)queue[from+i]=tracks[i];
    queue.length=from+tracks.length;
  }
  async function mix(ctx,force=false,fresh=false){
    const src=Player.source;
    if(!current(ctx)||src?.kind!=='wave'||!src.bank||Player._waitingSource||(!force&&src.updating)||
       (!force&&(src.edited||Player.canUndoQueue)))return;
    const token=++ctx.version,queue=Player.queue,idx=Player.index,copy=queue.slice(idx);
    if(idx<0||!copy.length)return;
    const keepNext= !force && !ctx.streak && Player.playing &&
      Player.audio.duration>0 && Player.audio.duration-Player.audio.currentTime<5;
    const pinned=t=>Player._planned.has(t)||!t._flow||(keepNext&&t===copy[1]&&!muted(ctx,t));
    const upcoming=copy.slice(1);
    const fixed=upcoming.filter(pinned);
    const candidates=fresh?unique(src.bank):unique([...upcoming.filter(t=>!pinned(t)),...src.bank]);
    if(!candidates.length)return;
    const history=queue.slice(0,idx+1).concat(fixed);
    // Leave the refill threshold intact so the playlist gets new batches from Zvuk.
    const count=Math.max(force?9:0,upcoming.length-fixed.length);
    if(!count)return;
    const anchor=src.anchor||(!ctx.failed.has(id(Player.current))?Player.current:null);
    const chosen=await rank(ctx,candidates,history,count,anchor,ctx.prefs.mode,src.params.opts);
    if(!current(ctx)||token!==ctx.version||src!==Player.source||queue!==Player.queue||
        Player.index!==idx||copy.length!==queue.length-idx||copy.some((v,i)=>queue[i+idx]!==v)||
        (!force&&(src.edited||Player.canUndoQueue)))return;
    const next=chosen.slice();
    const tail=upcoming.flatMap(t=>pinned(t)?[t]:next.length?[next.shift()]:[]).concat(next);
    if(!chosen.length&&force){toast("Нет подходящих треков. Попробуйте другой режим или фильтры.");return}
    if(!tail.length&&!force)return;
    const selected=new Set(tail.map(key));
    src.bank=unique([...src.bank,...candidates]).filter(t=>!selected.has(key(t))).slice(0,maxBank);
    if(tail.length===upcoming.length&&tail.every((v,i)=>v.id===upcoming[i].id)){
      tail.forEach((v,i)=>{if(v._flow)upcoming[i]._flow=v._flow});
      return;
    }
    replaceTail(queue,idx+1,tail);
    Player.emit('queue');
    if(Player.playing&&tail[0]&&id(upcoming[0])!==id(tail[0])){
      clearTimeout(ctx.prefetch);
      const gen=ctx.generation;
      ctx.prefetch=setTimeout(()=>{
        if(current(ctx)&&ctx.generation===gen&&Player.source===src&&Player.playing&&
           Player.queue[Player.index+1]===tail[0])Player._prefetchNext();
      },950);
    }
  }
  function queueAudio(ctx,ms){
    clearTimeout(ctx.audioTimer);
    if(!enabled(ctx)||!ctx.prefs.audio||quiet()||ctx.batteryLow||Player.source?.kind!=='wave'||isZvuk(Player.source))return;
    ctx.audioTimer=setTimeout(()=>audioWork(ctx).catch(()=>{}),ms);
  }
  function audioCandidates(ctx,src,t){
    const already=ctx.seenAudio,now=Date.now();
    const useful=x=>valid(x)&&!already.has(id(x))&&x.duration>=15&&x.duration<=900&&
      x.availability!==false&&!muted(ctx,x)&&!(ctx.audioRetry.get(id(x))>now);
    const next=Player.queue.slice(Player.index+1,Player.index+7).filter(x=>x._flow&&!Player._planned.has(x));
    const first=unique([src.anchor||t,next[0],t]).find(useful);
    if(first)return first;
    // Reserve a spare slot in the existing budget for a favourite or promising
    // unseen candidate. Otherwise tracks below the queue cut never get compared.
    const queued=new Set(Player.queue.slice(-200).map(id));
    const earlier=ctx.probes||0;
    if(earlier%3===2&&ctx.prefs.mode!=='discover'&&!filters(src.params?.opts)){
      const liked=ctx.preferred.find(x=>App.likes.track.has(id(x))&&!queued.has(id(x))&&useful(x));
      if(liked){ctx.probes=earlier+1;return liked}
    }
    let best=null,high=-1;
    for(const x of src.bank){
      if(queued.has(id(x))||ctx.failed.has(id(x))||!useful(x))continue;
      const row=describe(ctx,x);
      if(row.known&&ctx.prefs.mode==='discover')continue;
      const match=row.src==='related'||row.route==='artist';
      const score=(row.fresh?2:0)+(row.known?0:1)+(match?1.5:0)+row.affinity;
      if(score>high){high=score;best=x}
    }
    if(best)ctx.probes=earlier+1;
    return best||next.find(useful);
  }
  async function audioWork(ctx){
    const src=Player.source, t=Player.current, gen=ctx.generation;
    if(!enabled(ctx)||!ctx.prefs.audio||quiet()||ctx.batteryLow||!valid(t)||!Player.playing||Player.waitingForNetwork||
       src?.kind!=='wave'||!src.bank||App.route?.view==='resonance'||document.body.matches('.recap-film-open')||
       Player.stream?.preview||Player.stream?.original||ctx.analyzing)return;
    const a=Player.audio;
    if(Player._loadingStream||!buffered(a)||a.currentTime<4.5||ctx.study?.busy||ctx.growing){
      if(a.duration-a.currentTime>9)queueAudio(ctx,5000);
      return;
    }
    if(!listen||listen.ignore||listen.track!==t||listen.jobs>=4||src.edited||Player.canUndoQueue)return;
    const x=audioCandidates(ctx,src,t);
    if(!x)return;
    ctx.analyzing=true;
    listen.jobs++;
    try{
      const meta=await simple(ctx,'audio',{id:id(x),duration:Math.round(x.duration)});
      if(gen!==ctx.generation||!enabled(ctx))return;
      learnedSound(ctx,id(x));ctx.audioRetry.delete(id(x));
      if(!meta.cached)ctx.sounds=Math.min(ctx.sounds+1,4000);
      if(x!==src.anchor&&t===Player.current&&src===Player.source)requestMix(ctx,170);
    }catch{
      if(enabled(ctx)&&gen===ctx.generation){
        ctx.audioRetry.set(id(x),Date.now()+10*60000);
        if(ctx.audioRetry.size>100)ctx.audioRetry.delete(ctx.audioRetry.keys().next().value);
      }
    }finally{
      ctx.analyzing=false;
      if(current(ctx)&&Player.playing&&t===Player.current&&gen===ctx.generation&&listen?.jobs<4)queueAudio(ctx,3200);
    }
  }
  function enqueue(ctx,fn){
    const action=ctx.tasks.then(()=>{
      if(!current(ctx))throw Error('Профиль изменился');
      return fn();
    });
    ctx.tasks=action.catch(()=>{});
    return action;
  }
  async function signal(t,kind,options={}){
    const ctx=active;
    if(!enabled(ctx)||!valid(t))return;
    const s=Player.source;
    if(isZvuk(s)&&!options.outcome)return;
    const ongoing=listen?.owner===ctx&&!listen.ignore&&listen.started&&id(listen.track)===id(t)?listen:null;
    const wave=options.wave??(s?.kind==='wave'&&!!ongoing?.wave);
    const meta=wave?(options.decision||ongoing?.decision):null;
    const data={...brief(t),album:String(t.release?.id||''),kind,session:ctx.session,wave,novel:options.novel??(meta?.known===false),
      mode:options.mode||meta?.mode||ctx.prefs.mode,artist:options.artist,label:options.label,
      liked:options.liked??App.likes.track.has(id(t))};
    const gen=ctx.generation;
    data.origin=meta?.source||"";
    if(options.outcome)Object.assign(data,options.outcome);
    if(listen?.track&&id(listen.track)===id(t)){
      if(['like','playlist','more'].includes(kind))listen.saved=true;
      if(kind==='unlike')listen.saved=false;
    }
    if(meta?.learn)data.learn=meta.learn;
    if(meta?.cue)data.cue=meta.cue;
    if(meta?.shadow)data.shadow=meta.shadow;
    const positive=['more','like','playlist','search','full','repeat'].includes(kind);
    const negative=['less','skip','early','block','artist','later','unlike'].includes(kind);
    if(data.comeback&&!negative)ctx.failed.delete(id(t));
    if(positive){
      ctx.positive=t;ctx.failed.delete(id(t));
      ctx.familiar.add(key(t));
      const prev=ctx.seeds.filter(v=>v.id!==id(t));
      ctx.seeds=[{id:id(t),value:5},...prev].slice(0,70);
      remember(ctx,[t]);
    }
    if(negative){
      ctx.failed.set(id(t),Date.now());
      if(ctx.failed.size>180)ctx.failed.delete(ctx.failed.keys().next().value);
      if(id(ctx.positive)===id(t))ctx.positive=null;
    }
    const change=await enqueue(ctx,()=>enabled(ctx)&&ctx.session===data.session?simple(ctx,'signal',data):null);
    if(!current(ctx)||ctx.generation!==gen)return;
    if(change?.choices)Object.assign(ctx,change,{prefs:{...defaults,...change.prefs}});
    if(s?.kind==='wave'&&s===Player.source&&s.bank){
      if(positive&&ctx.prefs.mode!=='same'&&kind!=='playlist')s.anchor=t;
      if(ctx.streak>=3&&options.wave&&ctx.prefs.mode==='auto'&&negative){
        s.anchor=anchorFor(ctx,s.params.opts);
        if(ctx.streak>=5&&Date.now()-(ctx.lastReset||0)>45000){
          ctx.lastReset=Date.now();
          if(!s.edited&&!Player.canUndoQueue&&!s.updating){
            s.bank=s.bank.filter(u=>!u.artists?.some(a=>t.artists?.some(b=>a.id===b.id)));
            if(!filters(s.params.opts))extras(ctx,s);
            const epoch=ctx.generation;
            catalog(ctx,'personalWave',28,s.params.opts).then(list=>{
              if(!enabled(ctx)||ctx.generation!==epoch||s!==Player.source||s.edited||Player.canUndoQueue||ctx.streak<5)return;
              s.bank=unique([...label(list,'wave'),...s.bank]).slice(0,maxBank);
              if(s.bank.length>=9)return mix(ctx,true,true)
            }).catch(()=>{});
          }
        }
      }
      if(negative&&id(s.anchor)===id(t)){
        if(ctx.prefs.mode==='same')ctx.pin=null;
        s.anchor=anchorFor(ctx,s.params.opts);
      }
      if(kind==='more'||kind==='like'||kind==='less'||kind==='early'||kind==='artist'||kind==='block'){
        if(!s.extra&&Date.now()-(s.expanded||0)>8000){
          s.expanded=Date.now();
          extras(ctx,s);
        }
      }
      requestMix(ctx,50);
    }
    return change;
  }
  function react(t,kind,opts){signal(t,kind,opts).catch(()=>{})}
  function picked(t,search=true){
    if(!enabled(active)||!valid(t))return;
    active.chosen=id(t);active.search=search?id(t):null;
  }
  function actionById(trackId,kind){
    const ctx=active;
    if(!enabled(ctx)||isZvuk(Player.source))return;
    if(kind==='like'||kind==='unlike'){
      clearTimeout(ctx.libraryTimer);
      ctx.libraryTimer=setTimeout(()=>{
        if(!enabled(ctx)||!ctx.warming)return;
        ctx.study=null;resumeStudy(ctx);
      },800);
    }
    const t=id(Player.current)===String(trackId)?Player.current:ctx.tracks.get(String(trackId));
    if(t)react(t,kind);
    else if(/^\d+$/.test(trackId)&&!quiet()){
      const session=ctx.session;
      catalog(ctx,'getTracks',[String(trackId)]).then(rows=>{
        if(enabled(ctx)&&ctx.session===session&&rows[0])react(rows[0],kind);
      }).catch(()=>{});
    }
  }
  function playlist(ids){
    const ctx=active;
    if(!enabled(ctx)||isZvuk(Player.source))return;
    const batch=[...new Set(ids.map(String))].filter(k=>/^\d+$/.test(k)).slice(0,60);
    const missing=[];
    for(const k of batch){
      const t=id(Player.current)===k?Player.current:ctx.tracks.get(k);
      if(t)react(t,'playlist');else missing.push(k);
    }
    const session=ctx.session;
    if(missing.length&&!quiet())catalog(ctx,'getTracks',missing).then(list=>{
      if(enabled(ctx)&&ctx.session===session)for(const t of list)react(t,'playlist')
    }).catch(()=>{});
  }
  function progress(){
    const a=Player.audio,l=listen;
    if(!l||l.track!==Player.current)return;
    const wall=performance.now(),delta=a.currentTime-l.pos;
    if(!a.seeking&&delta>0&&delta<Math.min(15,(wall-l.at)/1000*1.35+0.25)){
      l.heard+=delta;
      if(l.returnAt!=null&&a.currentTime>=l.returnAt+4){l.returns=Math.min(3,l.returns+1);l.returnAt=null}
      if(l.jumpAt!=null&&a.currentTime>=l.jumpAt+4){l.jumped=true;l.jumpAt=null}
      const tail=l.spans.at(-1);
      if(tail&&Math.abs(tail[1]-l.pos)<.1)tail[1]=a.currentTime;
      else if(l.spans.length<256)l.spans.push([l.pos,a.currentTime]);
    }
    l.pos=a.currentTime;l.at=wall;
    observe(l,l.pos,Number(l.track.duration)||a.duration);
  }
  function end(user=false){
    progress();
    const l=listen;
    listen=null;detach(l);
    if(!l||l.ignore||!l.started||l.heard<.18||!enabled(active)||active!==l.owner)return;
    const length=Number(l.track.duration)||Player.audio.duration;
    let covered=0,edge=0;
    for(const [from,to] of l.spans.sort((a,b)=>a[0]-b[0])){
      covered+=Math.max(0,to-Math.max(edge,from));edge=Math.max(edge,to);
    }
    const ratio=length>0?Math.min(1,covered/length):0;
    const comeback=l.comeback&&l.heard>=4;
    const kind=ratio>=.9?'full':user&&l.heard<5?'early':user&&l.heard<30?'skip':
      l.heard>=15||comeback||l.returns||l.jumped?'listen':null;
    if(kind){
      active.status.set(key(l.track),Date.now());
      active.familiar.add(key(l.track));
      l.outcome={heard:Math.round(l.heard*10)/10,ratio,manual:user,returns:l.returns,comeback,jumped:!!l.jumped,
        selected:!!l.search||l.selected,search:!!l.search,explicitRepeat:l.explicitRepeat,saved:!!l.saved};
      const skipped=kind==='skip'||kind==='early';
      if(l.wave){
        active.streak=skipped?(active.streak||0)+1:0;
        if(active.streak>=3&&active.prefs.mode!=='same')active.positive=null;
      }
      react(l.track,kind,l);
    }
  }
  function begin(t){
    if(!active?.owner||!valid(t))return;
    const ctx=active, src=Player.source;
    detach(listen);
    if(isZvuk(src)){
      // The service queue has no Nova listening record, even on a favourite
      // with metadata restored from an older saved queue.
      listen=null;
      if(ctx.native!==src){
        ctx.native=src;ctx.generation++;ctx.version++;
        stopBackground(ctx);ctx.warming=null;ctx.streak=0;
        ctx.chosen=null;ctx.search=null;ctx.repeatId=null;
      }
      return;
    }
    ctx.native=null;
    const comeback=!!ctx.lastPlay&&ctx.prior?.track===t&&ctx.lastPlay.source===src&&ctx.prior.source===src&&
      Player.index===ctx.lastPlay.index-1&&performance.now()-ctx.lastPlay.at<30000;
    const explicitRepeat=ctx.repeatId===id(t)||comeback;
    const selected=ctx.search===id(t)||!!Player._planned?.has(t)||Player._flowPlanned===t||
      ctx.chosen===id(t)||explicitRepeat;
    const wave=src?.kind==='wave'&&!!t._flow&&!selected&&(!t._flow.session||t._flow.session===ctx.session);
    listen={track:t,owner:ctx,wave,spans:[],returns:0,sections:new Set(),
        selected,comeback,explicitRepeat,liked:App.likes.track.has(id(t)),
        decision:wave?{...t._flow}:null,
        mode:ctx.prefs.mode,novel:wave&&t._flow?.known===false,started:false,
        ignore:ctx.prefs.private,search:ctx.search===id(t),heard:0,at:performance.now(),pos:0,jobs:0};
    ctx.search=null;ctx.chosen=null;ctx.repeatId=null;
    if(!ctx.prefs.private)remember(ctx,[t]);
    clearTimeout(ctx.audioTimer);
    if(src?.kind==='wave'&&src.bank){
      src.edited=false;
      requestMix(ctx,250);
      if(enabled(ctx)&&!filters(src.params.opts)&&!quiet()&&!ctx.batteryLow)scheduleGrowth(ctx,src);
    }
  }
  function playing(){
    const t=Player.current,ctx=active;
    if(!ctx||!valid(t))return;
    if(isZvuk(Player.source)||!listen||listen.track!==t)begin(t);
    if(!listen)return;
    if(!listen.started&&enabled(ctx)&&!listen.ignore){
      ctx.prior=ctx.lastPlay;
      ctx.lastPlay={track:t,index:Player.index,source:Player.source,at:performance.now()};
      if(ctx.warming)resumeStudy(ctx);
      planRefill(ctx,Player.source);
    }
    listen.started=true;listen.at=performance.now();listen.pos=Player.audio.currentTime;
    if(listen.jobs<4&&Player.source?.kind==='wave')queueAudio(ctx,5200);
  }
  function bind(){
    Player.on('track',t=>{end(false);begin(t)});
    Player.on('queue',info=>{if(info?.undoable&&Player.source?.kind==='wave')Player.source.edited=true});
    Player.on('ended',()=>{if(active&&!isZvuk(Player.source)&&Player.repeat==='one')active.repeatId=id(Player.current);end(false)});
    Player.audio.addEventListener('playing',playing);
    Player.audio.addEventListener('timeupdate',progress);
    Player.audio.addEventListener('seeking',()=>{if(listen&&listen.beforeSeek==null)listen.beforeSeek=listen.pos});
    Player.audio.addEventListener('seeked',()=>{if(listen){
      detach(listen);
      const to=Player.audio.currentTime;
      const delta=to-(listen.beforeSeek??listen.pos);
      const intentional=listen.started&&listen.heard>=.18&&!Player.waitingForNetwork&&!Player._loadingStream;
      listen.returnAt=intentional&&delta<=-5?to:null;
      listen.jumpAt=intentional&&delta>=7?to:null;listen.beforeSeek=null;
      listen.pos=to;listen.at=performance.now();
    }});
    Player.audio.addEventListener('pause',()=>{progress();detach(listen)});
    window.addEventListener('pagehide',()=>end(false));
  }
  function skip(){
    if(Player.audio.error||Player._loadingStream||Player.waitingForNetwork)return;
    end(true);
  }
  async function change(patch,seed=null){
    const ctx=active;
    if(!ctx?.ready)return;
    const before=ctx.prefs,oldPin=ctx.pin;
    if(patch.mode==='same'){
      ctx.pin=seed||(valid(Player.current)?Player.current:anchorFor(ctx));
      if(!ctx.pin)throw Error('Сначала выберите трек для потока');
    }else if(patch.mode)ctx.pin=null;
    const next={...before,...patch};
    ctx.prefs=next;
    ctx.version++;ctx.generation++;
    if(next.private||before.private!==next.private){
      if(listen){listen.ignore=true;detach(listen)}
      stopBackground(ctx);
      ctx.library.clear();ctx.perf={};ctx.streak=0;ctx.chosen=null;ctx.repeatId=null;
      ctx.session=sid();ctx.search=null;ctx.pin=null;ctx.positive=null;
      clearTimeout(ctx.audioTimer);
    }
    try{await enqueue(ctx,()=>simple(ctx,'config',next))}
    catch(error){if(current(ctx)&&ctx.prefs===next){ctx.prefs=before;ctx.pin=oldPin;notify()}throw error}
    if(!current(ctx)||ctx.prefs!==next)return;
    if(!next.private && (before.private||!ctx.warming)){ctx.warming=null;warm()}
    notify();
    if(seed||isZvuk(ctx.starting))return;
    if(ctx.starting){
      ctx.starting.bank=[];ctx.starting.extra=null;
      ctx.starting.anchor=next.private?null:anchorFor(ctx);
    }
    if(Object.keys(patch).length===1&&'audio' in patch&&!Player.source?.updating){
      if(next.audio)queueAudio(ctx,5200);
      else {clearTimeout(ctx.audioTimer);detach(listen)}
      requestMix(ctx);
      return;
    }
    await updateQueue(ctx,before.private!==next.private);
  }
  function filtersChanged(opts){
    const ctx=active;
    const src=Player._waitingSource?ctx?.starting:Player.source;
    if(!ctx||!current(ctx)||src?.kind!=='wave')return;
    if(isZvuk(src)){
      src.params.opts=opts;
      const revision=++src.revision;
      if(src===Player.source){
        const job=updateZvuk(ctx,src);
        src.filterTask=job.catch(()=>{}).finally(()=>{
          if(src.revision===revision)delete src.filterTask;
        });
        return job;
      }
      return;
    }
    if(App.settings?.flowProvider!=null||!src.bank)return;
    src.params.opts=opts;
    ctx.version++;ctx.generation++;
    src.bank=[];src.extra=null;
    if(src===Player.source)return updateQueue(ctx,true);
  }
  async function updateZvuk(ctx,src){
    const revision=src.revision,seq=Player._sourceSeq;
    const relevant=()=>current(ctx)&&Player.source===src&&src.revision===revision&&seq===Player._sourceSeq;
    try{
      const songs=await zvukBatch(ctx,src.params.opts);
      if(!relevant())return;
      // Read the live queue after the network round trip. Keep every manual
      // entry in place, including edits made while this request was pending.
      const from=Player.index+1,tail=Player.queue.slice(from);
      const pinned=t=>Player._planned.has(t);
      const seen=new Set(Player.queue.slice(Math.max(0,from-200),from).concat(tail.filter(pinned)).map(id));
      const remaining=songs.filter(t=>!seen.has(id(t)));
      if(!remaining.length){toast('Нет новых рекомендаций. Попробуйте ослабить фильтры.');return}
      const next=tail.flatMap(t=>pinned(t)?[t]:remaining.length?[remaining.shift()]:[]).concat(remaining);
      replaceTail(Player.queue,from,next);
      Player.emit('queue');
    }catch(error){if(relevant())throw error}
  }
  async function updateQueue(ctx,fresh){
    const src=Player.source;
    if(src?.kind!=='wave'||!src.bank||!current(ctx))return;
    const generation=ctx.generation;
    const valid=()=>src===Player.source&&current(ctx)&&generation===ctx.generation;
    src.anchor=ctx.prefs.private?null:anchorFor(ctx);
    src.bank=[];src.extra=null;
    // Rapidly changing another control must not put unfiltered tracks back.
    fresh=!!(fresh||src.updating?.fresh);
    const job=src.updating={fresh};
    try{
      if(!ctx.prefs.private&&ctx.ready)extras(ctx,src);
      const batch=await early(catalog(ctx,'personalWave',24,src.params.opts),4100);
      if(!valid())return;
      src.bank=unique([...src.bank,...label(batch,'wave')]);
      if(!src.bank.length&&src.extra)await early(src.extra,900);
      if(!valid())return;
      if(!src.bank.length){
        toast('Нет новых рекомендаций. Попробуйте ослабить фильтры.');
        return;
      }
      // Explicit changes only replace recommendations. Keep manually planned
      // entries in place, including the ones added during a catalogue request.
      if(!ctx.ready){
        const fixed=Player.queue.slice(Player.index+1).filter(t=>Player.isPlanned(t));
        const songs=Player._dedupe(batch,Player.queue.slice(0,Player.index+1).concat(fixed));
        if(songs.length){
          replaceTail(Player.queue,Player.index+1,fixed.concat(songs));
          Player.emit('queue');
        }
        return;
      }
      await mix(ctx,true,fresh);
      if(valid()&&Player.queue.length-Player.index<=3)Player._ensureBuffer();
      if(valid())queueAudio(ctx,5200);
    }finally{
      if(src.updating===job)delete src.updating;
    }
  }
  async function refresh(op='state',data={}){
    const ctx=active;
    const s=await enqueue(ctx,()=>simple(ctx,op,data));
    if(!current(ctx))return;
    Object.assign(ctx,s,{prefs:{...defaults,...s.prefs}});
    if(['import','forget_imports','clear'].includes(op)){
      ctx.generation++;ctx.version++;
      stopBackground(ctx);ctx.audioRetry.clear();
      ctx.preferred=[];ctx.memory=[];ctx.artists.clear();ctx.familiar.clear();ctx.status.clear();ctx.tracks.clear();
      ctx.library.clear();ctx.perf={};ctx.streak=0;ctx.failed.clear();ctx.seenAudio.clear();ctx.deep=false;ctx.positive=null;ctx.warming=null;
      if(op==='clear'){if(listen){listen.ignore=true;detach(listen)}ctx.session=sid();ctx.chosen=null;ctx.pin=null;ctx.search=null;ctx.repeatId=null}
      await warm();
      if(Player.source?.kind==='wave'&&Player.source.bank){
        const s=Player.source;s.bank=[];s.anchor=anchorFor(ctx);
        s.extra=null;extras(ctx,s);requestMix(ctx);
      }
    }
    notify();
  }
  async function feedback(t,kind,artist){
    const ctx=active;
    if(!enabled(ctx))throw Error('Выключите приватное прослушивание');
    const before=Player.current;
    const blocking=['block','artist','later'].includes(kind);
    if(isZvuk(Player.source))throw Error('Для оценки рекомендаций включите Nova');
    const change=await signal(t,kind,{artist:artist&&String(artist.id),label:artist?.title||artistsText(t.artists)+' · '+t.title});
    if(!current(ctx)||!change)return false;
    if(blocking){
      const src=Player.source;
      if(src?.kind==='wave'&&!isZvuk(src)){
        const first=Player.index+1;
        const tail=Player.queue.slice(first).filter(item=>!item._flow||Player._planned.has(item)||!muted(ctx,item));
        if(tail.length!==Player.queue.length-first){
          replaceTail(Player.queue,first,tail);
          Player.emit('queue');
        }
        if(before===Player.current&&muted(ctx,before)){
          if(listen){listen.ignore=true;detach(listen)}
          if(Player.playing)Player.next(false);
        }
      }
      notify();
      return change.choices?.find(c=>c.kind===kind&&String(c.id)===id(t)&&
        (!artist||c.target==='a:'+artist.id))||false;
    }
    return true;
  }
  async function startSimilar(t){
    if(!enabled(active)||!valid(t))return;
    const ctx=active,seq=Player._sourceSeq;
    if(App.settings?.flowProvider==='zvuk')await window.FlowUI?.selectProvider?.('nova');
    const relevant=()=>enabled(ctx)&&seq===Player._sourceSeq&&App.settings?.flowProvider!=='zvuk';
    if(!relevant())return;
    await change({mode:'same'},t);
    if(relevant()&&ctx.pin===t)await Player.startEndless(buildSource({},t,'nova'));
  }
  return {startSimilar,filtersChanged,init,reset,warm,buildSource,react,actionById,playlist,feedback,picked,skip,change,refresh,
    get state(){return active}, get available(){return !!active?.ready},
    get private(){return !!active?.prefs.private},get reduced(){return quiet()||!!active?.batteryLow},
    get mode(){return !active?.ready?'Поток Звука':active.prefs.private?'Приватный режим':modes[active.prefs.mode]?.[0]||modes.auto[0]},
    preview:(tracks,anchor,mode='auto')=>rank(active,tracks,[],15,anchor,mode),
    remember:list=>{if(active)remember(active,list)}
  };
})();
