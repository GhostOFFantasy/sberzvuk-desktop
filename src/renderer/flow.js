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
  function reset(){
    if(active){clearTimeout(active.audioTimer);clearTimeout(active.mixTimer);clearTimeout(active.prefetch);active.generation++}
    active=null;listen=null;notify();
    document.querySelectorAll('dialog.flow-dialog').forEach(el=>el.close());
  }
  function init(){
    reset();
    const ctx=active={
      owner:account(),session:sid(),prefs:{...defaults},choices:[],imports:[],metrics:[],sounds:0,
      seeds:[],tracks:new Map(),status:new Map(),artists:new Map(),familiar:new Set(),
      generation:0,version:0,tasks:Promise.resolve(),seenAudio:new Set(),failed:new Map(),
      preferred:[],memory:[],ready:false,lastPlay:null
    };
    ctx.start=ctx.owner?simple(ctx,'init').then(s=>{
      Object.assign(ctx,s,{prefs:{...defaults,...s.prefs},ready:true});
      notify();
    }).catch(()=>{ctx.ready=false;notify()}):Promise.resolve();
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
  function warm(){
    const ctx=active;
    if(!ctx?.owner||!current(ctx))return;
    if(ctx.warming)return ctx.warming;
    const task=ctx.warming=(async()=>{
      await ctx.start;
      if(!current(ctx)||!ctx.ready||ctx.prefs.private||quiet())return;
      const liked=Array.from(App.likes.track);
      ctx.preferred=[];ctx.memory=[];ctx.artists.clear();
      const old=ctx.imports.map(v=>v.id);
      if(old.length>20)old.push(...old.splice(0,Math.floor(Math.random()*old.length)));
      const seeds=ctx.seeds.map(v=>v.id);
      const offset=liked.length?Math.floor(Math.random()*liked.length):0;
      const ids=[...new Set([...seeds.slice(0,12),...old.slice(0,20),...liked.slice(0,12),...liked.slice(offset),...liked])].slice(0,70);
      const take=(list,history)=>{
        if(!current(ctx)||ctx.warming!==task||ctx.prefs.private)return;
        remember(ctx,list);
        for(const t of unique(list)){
          const k=key(t);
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
    const affinity=Math.max(0,...(t.artists||[]).map(a=>App.likes.artist.has(String(a.id))?1:ctx.artists.get(String(a.id))||0));
    const imported=ctx.imports.some(row=>row.id===id(t)||row.key===k);
    return {...brief(t),age,liked,affinity,imported,known:liked||imported||ctx.familiar.has(k),
      src:t._flow?.source||'wave',seed:t._flow?.seed||''};
  }
  function label(list,source,seed){
    return unique(list).map(t=>({...t,_flow:{source,seed:id(seed),title:seed?.title||''}}));
  }
  function enabled(ctx){return ctx?.ready && current(ctx)&&!ctx.prefs.private}
  async function rank(ctx,candidates,recent,limit,anchor,mode=ctx.prefs.mode){
    const tracks=unique(candidates).filter(t=>!muted(ctx,t)).slice(0,220);
    const known=new Map(tracks.map(t=>[id(t),t]));
    const modeId=ctx.prefs.private?'auto':mode;
    if(!tracks.length)return [];
    const rows=tracks.filter(t=>modeId!=='same'||!anchor||key(t)!==key(anchor)).map(t=>describe(ctx,t));
    const options={rows,mode:modeId,novelty:novelty(ctx),session:ctx.session,limit,
      audio:ctx.prefs.audio,anchor:id(anchor),recent:recent.slice(-200).filter(valid).map(t=>({...brief(t),src:t._flow?.source||'',known:t._flow?.known??true}))};
    let order;
    try{order=await simple(ctx,'rank',options)}
    catch(e){
      if(!current(ctx))return [];
      const past=new Set(recent.filter(valid).map(key));
      order=rows.filter(t=>!past.has(t.key)&&(modeId!=='discover'||!t.known)).slice(0,limit)
        .map(t=>({...t,why:t.src,source:t.src}));
    }
    return order.map(meta=>{
      const t=known.get(meta.id);
      if(!t)return null;
      if(meta.cached)ctx.seenAudio.add(meta.id);
      return {...t,_flow:{...t._flow,...meta,mode:modeId}};
    }).filter(Boolean);
  }
  const filters=opts=>opts.genres?.length||opts.instrumental||opts.language||opts.energy!=null||opts.fun!=null||opts.popularity!=null;
  function buildSource(opts={},initialAnchor=null){
    const ctx=active;
    const source={kind:'wave',title:'Мой поток',params:{opts},bank:[],round:0,anchor:ctx?.pin||initialAnchor};
    // A filter can change while the initial request is in flight.
    const fetchBatch=async()=>{
      const opts=source.params.opts;
      if(!ctx||!current(ctx))return [];
      await ctx.start;
      if(!ctx.ready)return catalog(ctx,'personalWave',10,opts);
      const first=Player.source!==source;
      const generation=ctx.generation;
      const mode=ctx.prefs.private?'auto':ctx.prefs.mode;
      const waitWarm=warm();
      const broad=!filters(opts)&&enabled(ctx)&&!quiet();
      const w=catalog(ctx,'personalWave',24,opts).then(v=>label(v,'wave'));
      w.catch(()=>{});
      if(broad||mode==='discover')await early(waitWarm,mode==='discover'?1800:first?330:800);
      if(!current(ctx)||generation!==ctx.generation)return [];
      if(!source.anchor||mode!=='same')source.anchor=anchorFor(ctx,opts);
      if(mode==='same'&&source.anchor)ctx.pin=source.anchor;
      if(broad&&!source.extra)extras(ctx,source);
      const recent=first?[]:Player.queue;
      // An independent catalogue result can start the queue if the main service is slow.
      let incoming=await early(w,broad?1150:4800);
      if(!incoming.length&&broad&&source.bank.length<12)incoming=await early(w,3650);
      if(!source.anchor&&broad&&current(ctx)&&generation===ctx.generation){
        source.anchor=anchorFor(ctx,opts);
        if(source.anchor){
          if(mode==='same')ctx.pin=source.anchor;
          extras(ctx,source,true);
        }
      }
      if(!current(ctx)||generation!==ctx.generation)return [];
      if(broad){
        if(!incoming.length)await early(source.extra||Promise.resolve(),1500);
        else if(['same','past','favorites'].includes(mode))await early(source.extra||Promise.resolve(),430);
      }
      const pick=()=>rank(ctx,[...incoming,...source.bank],recent,10,source.anchor);
      let result=await pick();
      if(result.length<3 && current(ctx)){
        const more=await early(catalog(ctx,'personalWave',26,{...opts,...(mode==='discover'&&opts.popularity==null?{popularity:0}:{})}),3500);
        incoming.push(...label(more,'wave'));
        result=await pick();
      }
      if(!current(ctx)||generation!==ctx.generation)return [];
      const out=new Set(result.map(key));
      source.bank=unique([...source.bank,...incoming]).filter(t=>!out.has(key(t))).slice(0,125);
      remember(ctx,result);
      source.round++;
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
        }while(current(ctx)&&revision!==ctx.generation&&!source.cancelled&&
          (source===Player.source||(starting&&Player._waitingSource&&seq===Player._sourceSeq)));
        return value;
      }finally{
        if(ctx.starting===source)ctx.starting=null;
      }
    };
    return source;
  }
  function extras(ctx,src,seedOnly=false){
    if(!enabled(ctx)||quiet()||(!seedOnly&&src.extra)||filters(src.params.opts))return src.extra;
    src.expanded=Date.now();
    const gen=ctx.generation;
    const mode=ctx.prefs.mode;
    const anchor=src.anchor;
    const artist=anchor?.artists?.[0];
    const add=(list,type,reason)=>{
      if(!enabled(ctx)||gen!==ctx.generation||src.cancelled)return;
      const next=label(list,type,reason).filter(t=>id(t)!==id(anchor)&&!muted(ctx,t));
      const ids=new Set(next.map(id));
      src.bank=unique([...next,...src.bank.filter(t=>!ids.has(id(t)))]).slice(0,140);
      remember(ctx,next);
      if(Player.source===src)requestMix(ctx,180);
    };
    const pool=unique([...ctx.memory,...ctx.preferred]).filter(t=>
      App.likes.track.has(id(t))||ctx.imports.some(v=>v.id===id(t))||ctx.status.has(key(t)));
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
        if(!enabled(ctx)||gen!==ctx.generation)return;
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
  function requestMix(ctx,delay=125){
    if(!current(ctx)||!ctx.ready||Player.source?.kind!=='wave')return;
    clearTimeout(ctx.mixTimer);
    ctx.mixTimer=setTimeout(()=>mix(ctx).catch(()=>{}),delay);
  }
  async function mix(ctx,force=false,fresh=false){
    const src=Player.source;
    if(!current(ctx)||src?.kind!=='wave'||!src.bank||Player._waitingSource||(!force&&src.updating)||
       (!force&&(src.edited||Player.canUndoQueue)))return;
    const token=++ctx.version,queue=Player.queue,idx=Player.index,copy=queue.slice(idx);
    if(idx<0||!copy.length)return;
    const pinned=t=>Player._planned.has(t)||!t._flow;
    const upcoming=copy.slice(1);
    const fixed=upcoming.filter(pinned);
    const candidates=fresh?unique(src.bank):unique([...upcoming.filter(t=>!pinned(t)),...src.bank]);
    if(!candidates.length)return;
    const history=queue.slice(0,idx+1).concat(fixed);
    // Leave the refill threshold intact so the playlist gets new batches from Zvuk.
    const count=Math.max(force?9:0,upcoming.length-fixed.length);
    if(!count)return;
    const anchor=src.anchor||(!ctx.failed.has(id(Player.current))?Player.current:null);
    const chosen=await rank(ctx,candidates,history,count,anchor);
    if(!current(ctx)||token!==ctx.version||src!==Player.source||queue!==Player.queue||
        Player.index!==idx||copy.length!==queue.length-idx||copy.some((v,i)=>queue[i+idx]!==v)||
        (!force&&(src.edited||Player.canUndoQueue)))return;
    const next=chosen.slice();
    const tail=upcoming.flatMap(t=>pinned(t)?[t]:next.length?[next.shift()]:[]).concat(next);
    if(!chosen.length&&force){toast("Нет подходящих треков. Попробуйте другой режим или фильтры.");return}
    if(!tail.length&&!force)return;
    const selected=new Set(tail.map(key));
    src.bank=unique([...src.bank,...candidates]).filter(t=>!selected.has(key(t))).slice(0,140);
    if(tail.length===upcoming.length&&tail.every((v,i)=>v.id===upcoming[i].id)){
      tail.forEach((v,i)=>{if(v._flow)upcoming[i]._flow=v._flow});
      return;
    }
    queue.splice(idx+1,upcoming.length,...tail);
    Player.emit('queue');
    if(Player.playing&&tail[0]&&id(upcoming[0])!==id(tail[0])){
      clearTimeout(ctx.prefetch);
      ctx.prefetch=setTimeout(()=>{if(current(ctx)&&Player.source===src&&Player.playing)Player._prefetchNext()},950);
    }
  }
  function queueAudio(ctx,ms){
    clearTimeout(ctx.audioTimer);
    if(!enabled(ctx)||!ctx.prefs.audio||quiet()||Player.source?.kind!=='wave')return;
    ctx.audioTimer=setTimeout(()=>audioWork(ctx).catch(()=>{}),ms);
  }
  async function audioWork(ctx){
    const src=Player.source, t=Player.current, gen=ctx.generation;
    if(!enabled(ctx)||!ctx.prefs.audio||quiet()||!valid(t)||!Player.playing||Player.waitingForNetwork||
       src?.kind!=='wave'||!src.bank||App.route?.view==='resonance'||document.body.matches('.recap-film-open')||
       Player.stream?.preview||Player.stream?.original||ctx.analyzing)return;
    const a=Player.audio;
    if(Player._loadingStream||a.readyState<3||a.seeking||a.currentTime<4.5||
        (a.buffered.length&&a.buffered.end(a.buffered.length-1)-a.currentTime<4)){
      if(a.duration-a.currentTime>9)queueAudio(ctx,5000);
      return;
    }
    if(!listen||listen.track!==t||listen.jobs>=4)return;
    // The first two successful jobs must already form a usable comparison pair.
    const next=Player.queue.slice(Player.index+1,Player.index+7).filter(x=>x._flow&&!Player._planned.has(x));
    const todo=unique([src.anchor||t,next[0],t,...next.slice(1),...src.bank.slice(0,6)])
      .filter(x=>!ctx.seenAudio.has(id(x))&&x.duration>=15&&x.duration<=900&&!muted(ctx,x));
    if(!todo.length)return;
    const x=todo[0];
    ctx.analyzing=true;
    listen.jobs++;
    try{
      const meta=await simple(ctx,'audio',{id:id(x),duration:Math.round(x.duration)});
      if(gen!==ctx.generation||!enabled(ctx))return;
      ctx.seenAudio.add(id(x));
      if(!meta.cached)ctx.sounds=Math.min(ctx.sounds+1,4000);
      if(x!==src.anchor&&t===Player.current&&src===Player.source)requestMix(ctx,170);
    }catch{
      if(current(ctx)&&gen===ctx.generation)ctx.seenAudio.add(id(x));
    }finally{
      ctx.analyzing=false;
      if(current(ctx)&&Player.playing&&gen===ctx.generation&&listen?.jobs<4)queueAudio(ctx,3200);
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
    const wave=options.wave??(s?.kind==='wave'&&id(Player.current)===id(t));
    const data={...brief(t),kind,session:ctx.session,wave,novel:options.novel??(t._flow?.known===false),
      mode:options.mode||t._flow?.mode||ctx.prefs.mode,artist:options.artist,label:options.label};
    const gen=ctx.generation;
    data.origin=t._flow?.source||"";
    const positive=['more','like','playlist','search','full','repeat'].includes(kind);
    const negative=['less','skip','early','block','artist','later','unlike'].includes(kind);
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
    const change=await enqueue(ctx,()=>simple(ctx,'signal',data));
    if(!current(ctx)||ctx.generation!==gen)return;
    if(change?.choices)Object.assign(ctx,change,{prefs:{...defaults,...change.prefs}});
    if(s?.kind==='wave'&&s===Player.source&&s.bank){
      if(positive&&ctx.prefs.mode!=='same'&&kind!=='playlist')s.anchor=t;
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
  function picked(t){
    if(!enabled(active)||!valid(t))return;
    active.search=id(t);
  }
  function actionById(trackId,kind){
    const ctx=active;
    if(!enabled(ctx))return;
    const t=id(Player.current)===String(trackId)?Player.current:ctx.tracks.get(String(trackId));
    if(t)react(t,kind);
    else if(/^\d+$/.test(trackId)&&!quiet()){
      catalog(ctx,'getTracks',[String(trackId)]).then(rows=>{
        if(current(ctx)&&rows[0])react(rows[0],kind);
      }).catch(()=>{});
    }
  }
  function playlist(ids){
    const ctx=active;
    if(!enabled(ctx))return;
    const batch=[...new Set(ids.map(String))].filter(k=>/^\d+$/.test(k)).slice(0,60);
    const missing=[];
    for(const k of batch){
      const t=id(Player.current)===k?Player.current:ctx.tracks.get(k);
      if(t)react(t,'playlist');else missing.push(k);
    }
    if(missing.length&&!quiet())catalog(ctx,'getTracks',missing).then(list=>{
      if(current(ctx))for(const t of list)react(t,'playlist')
    }).catch(()=>{});
  }
  function progress(){
    const a=Player.audio,l=listen;
    if(!l||l.track!==Player.current)return;
    const wall=performance.now(),delta=a.currentTime-l.pos;
    if(!a.seeking&&delta>0&&delta<Math.min(3,(wall-l.at)/1000*1.35+0.25))l.heard+=delta;
    l.pos=a.currentTime;l.at=wall;
    if(l.search&&!l.chosen&&l.heard>=10){l.chosen=true;react(l.track,'search',{wave:false})}
  }
  function end(user=false){
    progress();
    const l=listen;
    listen=null;
    if(!l||l.ignore||!l.started||l.heard<0.18||!enabled(active))return;
    const length=Number(l.track.duration)||Player.audio.duration;
    const kind=length>0&&l.heard/length>=0.9?'full':
      user&&l.heard<5?'early':user&&l.heard<30?'skip':l.heard>=15?'listen':null;
    if(kind){
      active.status.set(key(l.track),Date.now());
      active.familiar.add(key(l.track));
      react(l.track,kind,l);
    }
  }
  function begin(t){
    if(!active?.owner||!valid(t))return;
    const ctx=active, src=Player.source;
    listen={track:t,wave:src?.kind==='wave',mode:ctx.prefs.mode,novel:t._flow?.known===false,started:false,
        ignore:ctx.prefs.private,search:ctx.search===id(t),heard:0,at:performance.now(),pos:0,jobs:0};
    ctx.search=null;
    if(!ctx.prefs.private)remember(ctx,[t]);
    clearTimeout(ctx.audioTimer);
    if(src?.kind==='wave'&&src.bank){
      src.edited=false;
      requestMix(ctx,250);
    }
  }
  function playing(){
    const t=Player.current,ctx=active;
    if(!ctx||!valid(t))return;
    if(!listen||listen.track!==t)begin(t);
    if(!listen)return;
    listen.started=true;listen.at=performance.now();listen.pos=Player.audio.currentTime;
    if(listen.jobs<4&&Player.source?.kind==='wave')queueAudio(ctx,5200);
  }
  function bind(){
    Player.on('track',t=>{end(false);begin(t)});
    Player.on('queue',info=>{if(info?.undoable&&Player.source?.kind==='wave')Player.source.edited=true});
    Player.on('ended',()=>end(false));
    Player.audio.addEventListener('playing',playing);
    Player.audio.addEventListener('timeupdate',progress);
    Player.audio.addEventListener('seeked',()=>{if(listen){listen.pos=Player.audio.currentTime;listen.at=performance.now()}});
    Player.audio.addEventListener('pause',progress);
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
      if(listen)listen.ignore=true;
      ctx.session=sid();ctx.search=null;ctx.pin=null;ctx.positive=null;
      clearTimeout(ctx.audioTimer);
    }
    try{await enqueue(ctx,()=>simple(ctx,'config',next))}
    catch(error){if(current(ctx)&&ctx.prefs===next){ctx.prefs=before;ctx.pin=oldPin;notify()}throw error}
    if(!current(ctx)||ctx.prefs!==next)return;
    if(!next.private && (before.private||!ctx.warming)){ctx.warming=null;warm()}
    notify();
    if(seed)return;
    if(ctx.starting){
      ctx.starting.bank=[];ctx.starting.extra=null;
      ctx.starting.anchor=next.private?null:anchorFor(ctx);
    }
    if(Object.keys(patch).length===1&&'audio' in patch&&!Player.source?.updating){
      if(next.audio)queueAudio(ctx,5200);
      else clearTimeout(ctx.audioTimer);
      requestMix(ctx);
      return;
    }
    await updateQueue(ctx,before.private!==next.private);
  }
  function filtersChanged(opts){
    const ctx=active;
    const src=Player._waitingSource?ctx?.starting:Player.source;
    if(!ctx||src?.kind!=='wave'||!src.bank)return;
    src.params.opts=opts;
    ctx.version++;ctx.generation++;
    src.bank=[];src.extra=null;
    if(src===Player.source)return updateQueue(ctx,true);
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
          Player.queue.splice(Player.index+1,Infinity,...fixed,...songs);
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
      ctx.preferred=[];ctx.memory=[];ctx.artists.clear();ctx.familiar.clear();ctx.status.clear();ctx.tracks.clear();
      ctx.failed.clear();ctx.seenAudio.clear();ctx.deep=false;ctx.positive=null;ctx.warming=null;
      if(op==='clear'&&listen)listen.ignore=true;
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
    await signal(t,kind,{artist:artist&&String(artist.id),label:artist?.title||artistsText(t.artists)+' · '+t.title});
    if(!current(ctx))return;
    if(blocking){
      const src=Player.source;
      if(src?.kind==='wave'){
        const first=Player.index+1;
        const tail=Player.queue.slice(first).filter(item=>!item._flow||Player._planned.has(item)||!muted(ctx,item));
        if(tail.length!==Player.queue.length-first){
          Player.queue.splice(first,Player.queue.length,...tail);
          Player.emit('queue');
        }
        if(before===Player.current&&muted(ctx,before)){
          if(listen)listen.ignore=true;
          if(Player.playing)Player.next(false);
        }
      }
      notify();
    }
  }
  async function startSimilar(t){
    if(!enabled(active)||!valid(t))return;
    const ctx=active;
    await change({mode:'same'},t);
    if(current(ctx))await Player.startEndless(buildSource(UI.waveOptions(),t));
  }
  return {startSimilar,filtersChanged,init,reset,warm,buildSource,react,actionById,playlist,feedback,picked,skip,change,refresh,
    get state(){return active}, get available(){return !!active?.ready},
    get private(){return !!active?.prefs.private},get reduced(){return quiet()},
    get mode(){return !active?.ready?'Поток Звука':active.prefs.private?'Приватный режим':modes[active.prefs.mode]?.[0]||modes.auto[0]},
    preview:(tracks,anchor,mode='auto')=>rank(active,tracks,[],15,anchor,mode),
    remember:list=>{if(active)remember(active,list)}
  };
})();
