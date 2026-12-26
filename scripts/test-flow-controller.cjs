// Run with node --test scripts/test-flow-controller.cjs. No credential or network access.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const FlowCore=require('../src/renderer/flow-core.js');
const code=fs.readFileSync(require.resolve('../src/renderer/flow.js'),'utf8');
const track=i=>({id:String(i),title:'Title '+i,artists:[{id:String(i),title:'Artist '+i}],duration:200});
const list=Array.from({length:25},(_,i)=>track(i+2));
function controller(){
  const calls=[],events=[],timers=new Map();
  let tick=0;
  const listeners=new Map();
  const player={source:null,current:null,queue:[],index:-1,audio:new EventTarget(),_planned:new WeakSet(),
    on(name,cb){listeners.set(name,cb)},emit(name,payload){listeners.get(name)?.(payload)}};
  const app={profile:{id:'17'},settings:{},likes:{track:new Set(['1']),artist:new Set()}};
  const globals={
    FlowCore,performance,App:app,Player:player,artistsText:artists=>artists.map(a=>a.title).join(', '),AbortController,crypto:{randomUUID:()=>String(++tick)},
    navigator:{onLine:true},CustomEvent,document:{querySelectorAll:()=>[],body:{matches:()=>false}},
    api:async()=>[],setTimeout:(fn,delay)=>{timers.set(++tick,{fn,delay});return tick},
    clearTimeout:key=>timers.delete(key),window:new EventTarget()
  };
  globals.window.zvuk={call:async(method,...args)=>{
    calls.push([method,...args]);
    if(method==='getTracks')return [track(1)];
    if(method==='listeningHistory')return {items:[]};
    if(method==='radio')return {tracks:[]};
    return list;
  }};
  globals.window.__TAURI__={core:{invoke:async(_,q)=>{
    events.push(q);
    if(q.op==='rank')return q.data.rows.slice(0,q.data.limit).map(t=>({id:t.id,why:'wave',source:t.src}));
    if(q.op==='audio')return {cached:false};
    return {};
  }}};
  vm.runInNewContext(code,globals);
  const flow=globals.window.MyFlow;
  const run=async delay=>{
    const timer=Array.from(timers).find(([,e])=>e.delay===delay);
    assert.ok(timer,'timer '+delay);
    timers.delete(timer[0]);await timer[1].fn();
  };
  return {flow,app,player,calls,events,globals,run,timers};
}
test('manual filters are preserved, including zero popularity',async()=>{
  const {flow,calls}=controller();
  await flow.init();await flow.warm();calls.length=0;
  assert.equal((await flow.buildSource({popularity:0}).fetchMore()).length,10);
  assert.deepEqual(calls.map(c=>c[0]),['personalWave']);
  assert.equal(calls[0][2].popularity,0);
});
test('cold start compares the anchor to a candidate first and limits work per song',async()=>{
  const {flow,player,events,run}=controller();
  await flow.init();await flow.warm();
  const src=flow.buildSource({});
  const songs=await src.fetchMore();await src.extra;
  Object.assign(player,{source:src,queue:songs,index:0,current:songs[0],playing:true});
  Object.assign(player.audio,{currentTime:7,duration:200,readyState:4,buffered:{length:0}});
  player.audio.dispatchEvent(new Event('playing'));
  await run(5200);
  for(let i=0;i<3;i++)await run(3200);
  const jobs=events.filter(e=>e.op==='audio').map(e=>e.data.id);
  assert.deepEqual(jobs.slice(0,2),[src.anchor.id,songs[1].id]);
  assert.equal(jobs.length,4);assert.equal(new Set(jobs).size,4);
  assert.equal(flow.state.sounds,4);
});
test('private mode and account switch prevent late writes',async()=>{
  const {flow,app,events,globals}=controller();
  await flow.init();await flow.change({private:true});
  await assert.rejects(flow.feedback(track(1),'more'));
  assert.ok(!events.some(e=>e.op==='signal'));
  await flow.change({private:false});
  await flow.warm();
  let resolve;
  globals.window.zvuk.call=()=>new Promise(r=>{resolve=r});
  flow.actionById('922','like');
  app.profile.id='23';await flow.init();
  resolve([track(922)]);await new Promise(r=>setImmediate(r));
  assert.equal(flow.state.owner,'23');
  assert.equal(flow.state.tracks.size,0);
  assert.ok(!events.some(e=>e.op==='signal'));
});

test('filters change only the tail, even when the previous network response arrives last',async()=>{
  const {flow,player,globals}=controller();
  await flow.init();
  const src=flow.buildSource({language:'foreign'});
  const songs=await src.fetchMore(),keep=songs[0],planned=track(88);
  songs.splice(1,0,planned);
  player._planned.add(planned);
  let queued=0;
  Object.assign(player,{source:src,queue:songs,index:0,current:keep,canUndoQueue:true,
    emit:name=>{if(name==='queue')queued++}});
  let resolve;
  globals.window.zvuk.call=async(method,n,opts)=>{
    assert.equal(method,'personalWave');
    if(opts.language==='russian')return new Promise(r=>{resolve=r});
    return Array.from({length:12},(_,i)=>track(i+100));
  };
  const slow=flow.filtersChanged({language:'russian'});
  await flow.filtersChanged({popularity:0});
  resolve([track(79)]);await slow;
  assert.equal(queued,1);
  assert.equal(src.params.opts.popularity,0);
  assert.equal(player.current,keep);
  assert.equal(player.queue[1],planned);
  assert.ok(player.queue.length>6&&player.queue.slice(2).every(t=>Number(t.id)>=100));
  assert.ok(src.bank.every(t=>Number(t.id)>=100));
});
test('filters changed before first audio discard the first response without cancelling playback',async()=>{
  const {flow,player,globals}=controller();
  await flow.init();
  const src=flow.buildSource({language:'russian'});
  let resolve;
  globals.window.zvuk.call=async(method,n,opts)=>{
    if(opts.language==='russian')return new Promise(r=>{resolve=r});
    return Array.from({length:15},(_,i)=>track(300+i));
  };
  player._waitingSource=true;
  const starting=src.fetchMore();
  await new Promise(r=>setImmediate(r));
  await flow.filtersChanged({language:'foreign'});
  resolve(list);
  const result=await starting;
  assert.equal(result.length,10);
  assert.ok(result.every(t=>Number(t.id)>=300));
  assert.equal(flow.state.starting,null);
});
test('private listening suspends a discovery preference and restores it on exit',async()=>{
  const {flow,events}=controller();
  await flow.init();await flow.change({mode:'discover',novelty:35});
  await flow.change({private:true});
  await flow.preview(list);
  const request=events.filter(v=>v.op==='rank').at(-1).data;
  assert.equal(request.novelty,50);
  assert.equal(request.mode,'auto');
  assert.equal(flow.mode,'Приватный режим');
  await flow.change({private:false});
  assert.equal(flow.mode,'Открытия');
  assert.equal(flow.state.prefs.novelty,35);
});

function simulate(sim,t,source){
  let wall=0;
  sim.globals.performance={now:()=>wall};
  const {player}=sim;
  Object.assign(player,{source,current:t,queue:[t],index:0,playing:true});
  const audio=player.audio;
  Object.assign(audio,{currentTime:0,duration:200,readyState:4});
  const send=k=>audio.dispatchEvent(new Event(k));
  send('playing');
  return {
    tick(n,step=1){for(let i=0;i<n/step;i++){wall+=1000*step;audio.currentTime+=step;send('timeupdate')}},
    seek(t){send('seeking');audio.currentTime=t;send('seeked')},
    async finish(){sim.flow.skip();await new Promise(r=>setImmediate(r));return sim.events.filter(v=>v.op==='signal').map(v=>v.data)}
  }
}
test('search makes a single decision after actual listening, not at ten seconds',async()=>{
  for(const [seconds,kind] of [[4,'early'],[12,'skip'],[29,'skip'],[35,'listen'],[180,'full']]){
    const sim=controller(),song=track(5);
    await sim.flow.init();
    sim.flow.picked(song);
    const clock=simulate(sim,song,{kind:'search'});
    clock.tick(seconds);
    const signals=await clock.finish();
    assert.equal(signals.length,1);
    assert.equal(signals[0].kind,kind);
    assert.equal(signals[0].selected,true);
    assert.equal(signals[0].ratio,seconds/200);
    assert.equal(signals[0].wave,false);
  }
});
test('seeking and playing the same part does not create false completion',async()=>{
  const sim=controller();await sim.flow.init();
  const clock=simulate(sim,track(8),{kind:'list'});
  clock.tick(100);clock.seek(0);clock.tick(95);clock.seek(195);clock.tick(5);
  const [v]=await clock.finish();
  assert.equal(v.heard,200);
  assert.equal(v.ratio,105/200);
  assert.equal(v.returns,1);
  assert.equal(v.kind,'listen');
});
test('analyser disconnects on pause and never records private playback',async()=>{
  const sim=controller();await sim.flow.init();
  let connected=0;
  sim.globals.window.AudioFX={src:{connect(){connected++},disconnect(){connected--}},ctx:{
    sampleRate:48000,createAnalyser(){return {frequencyBinCount:2048,getFloatFrequencyData(v){v.fill(-42)}}}
  }};
  const song={...track(9),_flow:{source:'wave'}};
  const clock=simulate(sim,song,{kind:'wave'});
  clock.tick(3);assert.equal(connected,1);
  sim.player.audio.dispatchEvent(new Event('pause'));assert.equal(connected,0);
  sim.player.source=null;
  await sim.flow.change({private:true});
  clock.tick(190);
  assert.equal(connected,0);
  await clock.finish();
  assert.equal(sim.events.filter(v=>['section','signal'].includes(v.op)).length,0);
});
test('an edited queue cannot be rewritten by late background expansion',async()=>{
  const sim=controller();const {flow,player,run}=sim;
  await flow.init();await flow.warm();
  const src=flow.buildSource({});const queue=await src.fetchMore();await src.extra;
  Object.assign(player,{queue:queue.slice(),source:src,current:queue[0],playing:true,index:0});
  player.audio.readyState=4;
  src.edited=true;
  await run(2100);
  await run(180);
  assert.deepEqual(player.queue,queue);
});
test('normal playback collects three short spectra, without duplicate parts or leaked analyser nodes',async()=>{
  const sim=controller();await sim.flow.init();
  let active=0,reads=0;
  sim.globals.window.AudioFX={src:{connect(){active++},disconnect(){active--}},ctx:{
    sampleRate:48000,createAnalyser(){return {frequencyBinCount:2048,getFloatFrequencyData(v){
      reads++;v.fill(-Infinity);v[14]=-38;v[54]=-23;v[212]=-43;
    }}}
  }};
  const clock=simulate(sim,{...track(9),_flow:{source:'wave'}},{kind:'wave'});
  clock.tick(194,.25);
  clock.seek(0);clock.tick(9,.25);
  const completed=await clock.finish();
  assert.equal(completed.length,1);assert.equal(completed[0].kind,'full');
  const sections=sim.events.filter(v=>v.op==='section').map(v=>v.data);
  assert.deepEqual(sections.map(v=>v.part),[0,1,2]);
  assert.equal(active,0);assert.equal(reads,48);
  for(const s of sections){
    assert.equal(s.id,'9');assert.equal(s.frames.length,16);
    for(const frame of s.frames){
      assert.equal(frame.length,17);
      assert(frame.every(n=>Number.isFinite(n)&&n>=0&&n<=32));
      assert(Math.abs(frame.slice(0,4).reduce((a,b)=>a+b)-1)<.001);
    }
  }
});
test('only consecutive skips from the flow build up a recovery streak',async()=>{
  const sim=controller();await sim.flow.init();
  for(let i=1;i<=5;i++){
    const clock=simulate(sim,{...track(10+i),_flow:{source:'wave'}},{kind:'wave'});
    clock.tick(4);await clock.finish();
    assert.equal(sim.flow.state.streak,i);
  }
  const clock=simulate(sim,{...track(32),_flow:{source:'wave'}},{kind:'wave'});
  clock.tick(183);await clock.finish();
  assert.equal(sim.flow.state.streak,0);
  const manual=simulate(sim,track(27),{kind:'search'});
  manual.tick(4);await manual.finish();
  assert.equal(sim.flow.state.streak,0);
});

const settled=()=>new Promise(r=>setImmediate(r));
function collectionSim(n,index=new Map()){
  const sim=controller(),{app,globals,events,calls}=sim;
  app.likes.track=new Set(Array.from({length:n},(_,i)=>String(i+1)));
  const normal=globals.window.__TAURI__.core.invoke;
  globals.window.__TAURI__.core.invoke=async(method,q)=>{
    if(q.op==='collection'){
      events.push(q);
      for(const id of index.keys())if(!q.data.ids.includes(id))index.delete(id);
      return {soundIds:['12','32'],rows:Array.from(index.values())};
    }
    if(q.op==='collection_add'){
      events.push(q);
      for(const row of q.data)index.set(row.id,row);
      return true;
    }
    return normal(method,q);
  };
  const lookup=globals.window.zvuk.call;
  globals.window.zvuk.call=async(method,ids,...args)=>{
    if(method==='getTracks'){
      calls.push([method,ids]);
      return ids.map(i=>({...track(i),release:{id:String(1000+Number(i))}}));
    }
    return lookup(method,ids,...args);
  };
  return {...sim,index};
}
test('favourites are indexed progressively in bounded batches, resume by ID and never download audio',async()=>{
  const {flow,index,app,events,calls,run,timers}=collectionSim(577);
  await flow.init();await flow.warm();await settled();
  assert.equal(index.size,70);
  assert.equal(flow.state.coverage.total,577);
  assert.equal(flow.state.coverage.sounds,2);
  assert.equal(index.get('1').album,'1001');
  await run(7600);
  assert.equal(index.size,150);
  const completed=new Set(index.keys());
  const second=collectionSim(577,index);
  await second.flow.init();await second.flow.warm();await settled();
  await second.run(7600);
  assert.ok(second.calls[1][1].every(k=>!completed.has(k)));
  assert.equal(second.calls[1][1].length,80);
  while(index.size<577)await second.run(11000);
  assert.equal(second.flow.state.coverage.scanned,577);
  assert.ok(![...second.timers.values()].some(t=>t.delay===11000));
  assert.ok([...calls,...second.calls].every(([method,ids])=>method==='getTracks'&&ids.length<=100));
  assert.ok(![...events,...second.events].some(e=>e.op==='audio'));
  const disguised={...track('10000'),title:'Title 440 (Remastered)',artists:track(440).artists};
  await second.flow.preview([disguised]);
  const row=second.events.filter(e=>e.op==='rank').at(-1).data.rows[0];
  assert.equal(row.known,true);assert.ok(row.affinity>0);
  app.likes.track=new Set(['2','12']);
  await flow.warm();await settled();
  assert.equal(flow.state.coverage.total,2);
  assert.equal(flow.state.coverage.sounds,1);
  assert.ok(![...timers.values()].some(t=>t.delay===11000));
});
test('in-flight collection writes stop on profile change, private mode or replaced collection',async()=>{
  for(const scope of ['profile','privacy','collection']){
    const {flow,app,index,globals,run}=collectionSim(200);
    await flow.init();await flow.warm();await settled();
    const before=index.size;
    let done;
    globals.window.zvuk.call=(_,ids)=>new Promise(resolve=>{done=()=>resolve(ids.map(track))});
    const pending=run(7600);
    if(scope==='profile'){app.profile.id='24';await flow.init()}
    if(scope==='privacy')await flow.change({private:true});
    if(scope==='collection')app.likes.track=new Set(['1']);
    done();await pending;
    assert.equal(index.size,before,scope);
  }
});
test('collection work yields to low battery, eco mode and slow playback',async()=>{
  const {flow,app,globals,player,index,run,calls}=collectionSim(300);
  const b=new EventTarget();
  Object.assign(b,{charging:false,level:.25});
  globals.navigator.getBattery=async()=>b;
  await flow.init();await flow.warm();await settled();
  assert.equal(calls.length,0);
  app.settings.performanceMode='eco';b.charging=true;b.dispatchEvent(new Event('chargingchange'));
  await flow.warm();assert.equal(calls.length,0);
  app.settings.performanceMode='normal';await flow.warm();await settled();
  assert.equal(index.size,70);
  player.playing=true;player.audio.readyState=2;
  await run(7600);assert.equal(index.size,70);
  player.audio.readyState=4;
  await run(15000);assert.equal(index.size,150);
});
test('shadow, cue, artist and feature attribution belong to the played decision only',async()=>{
  const sim=controller();await sim.flow.init();
  const song={...track(1),_flow:{source:'radio',cue:'period',shadow:{batch:4},learn:[1,2],known:false}};
  const clock=simulate(sim,song,{kind:'wave'});
  clock.tick(8);clock.seek(55);clock.tick(16);
  song._flow={source:'wave',shadow:{batch:6},learn:[3,4],cue:'arc'};
  const [v]=await clock.finish();
  assert.equal(v.liked,true);assert.equal(v.jumped,true);
  assert.equal(v.origin,'radio');assert.equal(v.shadow.batch,4);assert.deepEqual(v.learn,[1,2]);assert.equal(v.cue,'period');
  for(const manual of ['planned','chosen','other-session']){
    const s=controller();await s.flow.init();
    if(manual==='planned')s.player._flowPlanned=song;
    if(manual==='chosen')s.flow.picked(song,false);
    if(manual==='other-session')song._flow.session='another-account';
    const c=simulate(s,song,{kind:'wave'});c.tick(2);c.seek(115);c.tick(1);
    const [row]=await c.finish();
    assert.equal(row.wave,false);assert.equal(row.jumped,false);
    assert.ok(!row.learn&&!row.shadow&&!row.cue);
  }
});
test('a quick return to the previous song is an explicit choice',async()=>{
  const sim=controller();await sim.flow.init();
  const a={...track(1),_flow:{source:'wave'}},b={...track(2),_flow:{source:'wave'}};
  const clock=simulate(sim,a,{kind:'wave'}),player=sim.player;
  const go=(index,song)=>{
    player.current=song;player.index=index;player.audio.currentTime=0;
    player.emit('track',song);player.audio.dispatchEvent(new Event('playing'));
  };
  clock.tick(20);go(1,b);clock.tick(2);go(0,a);clock.tick(12);
  const final=(await clock.finish()).at(-1);
  assert.equal(final.comeback,true);assert.equal(final.wave,false);assert.equal(final.selected,true);
});


test('fresh and previously unheard tracks below the queue can be analysed within four jobs',async()=>{
  const {flow,player,run,events}=controller();await flow.init();await flow.warm();
  const src=flow.buildSource({});
  const songs=await src.fetchMore();await src.extra;
  src.bank=[{...track(8001),release:{date:new Date().toISOString()},_flow:{source:'related',route:'artist'}}];
  Object.assign(player,{source:src,queue:songs,index:0,current:songs[0],playing:true});
  Object.assign(player.audio,{currentTime:7,duration:200,readyState:4,buffered:{length:0}});
  player.audio.dispatchEvent(new Event('playing'));
  await run(5200);for(let i=0;i<3;i++)await run(3200);
  const hits=events.filter(q=>q.op==='audio').map(q=>q.data.id);
  assert.equal(hits.length,4);assert.ok(hits.includes('8001'));
});
test('refill prepares catalogue metadata once and uses the latest full queue offset',async()=>{
  const {flow,player,events,globals,run}=controller();
  await flow.init();await flow.warm();
  const src=flow.buildSource({});
  const queue=Array.from({length:240},(_,i)=>({...track(i+2),_flow:{source:'wave'}}));
  Object.assign(player,{source:src,queue,index:236,current:queue[236],playing:true});
  Object.assign(player.audio,{currentTime:7,duration:200,readyState:4,buffered:{length:0}});
  let batches=0;
  globals.window.zvuk.call=async(method,size)=>{
    if(method==='personalWave'&&size===24)batches++;
    return Array.from({length:25},(_,i)=>track(i+300));
  };
  player.audio.dispatchEvent(new Event('playing'));await run(10500);
  assert.equal(batches,1);
  assert.ok(!events.some(e=>e.op==='audio'||e.op==='rank'));
  player.index=237;player.current=queue[237];
  await src.fetchMore();
  assert.equal(batches,1);
  const data=events.filter(e=>e.op==='rank').at(-1).data;
  assert.equal(data.offset,240);assert.equal(data.recent.length,200);
  assert.equal(data.filtered,false);
});
test('adjacent artists are selected outside known favourites and catalogue growth is limited to two reads',async()=>{
  const {flow,player,events,globals,run}=controller();
  await flow.init();await flow.warm();await flow.change({mode:'discover'});
  const src=flow.buildSource({},track(1)),song={...track(32),_flow:{source:'wave'}};
  Object.assign(player,{source:src,queue:[song],index:0,current:song,playing:true});
  Object.assign(player.audio,{currentTime:7,duration:200,readyState:4,buffered:{length:0}});
  const reads=[];
  globals.window.zvuk.call=async(method,seed)=>{
    reads.push([method,seed]);
    if(method==='getArtist')return {popularTracks:[],relatedArtists:[{id:'1'},{id:'98'}]};
    return [track(99)];
  };
  player.audio.dispatchEvent(new Event('playing'));
  await run(2100);await settled();
  assert.deepEqual(reads,[['getArtist','1'],['getArtistTracks','98']]);
  assert.equal(src.bank[0]._flow.route,'artist');assert.equal(src.bank[0]._flow.source,'related');
  assert.equal(events.find(e=>e.op==='candidates').data[0].id,'99');
});


test('Zvuk preserves original filters and editions in service order with zero Nova jobs or feedback',async()=>{
  const sim=controller(),{flow,app,events,calls,globals,player}=sim;
  app.settings.flowProvider='zvuk';
  await flow.init();await flow.warm();events.length=0;
  const opts={genres:['rock'],energy:0,fun:0,popularity:0,instrumental:true};
  const source=flow.buildSource(opts,track(8));
  globals.window.zvuk.call=async(...args)=>{
    calls.push(args);
    return [{...track(1),_flow:{shadow:{batch:4}}},track(6),track(1),{...track(1),id:'21'}];
  };
  const songs=await source.fetchMore();
  assert.equal(source.provider,'zvuk');assert.equal(source.params.provider,'zvuk');
  assert.deepEqual(calls,[['personalWave',10,opts]]);
  assert.deepEqual(Array.from(songs,t=>t.id),['1','6','21']);
  assert.ok(songs.every(t=>!t._flow));
  app.settings.flowProvider='nova'; // user opens the other tab without starting it
  const clock=simulate(sim,songs[0],source);
  clock.tick(22);flow.actionById('1','like');flow.playlist(['1']);flow.skip();
  await new Promise(r=>setImmediate(r));
  assert.equal(flow.state.streak,0);assert.equal(events.length,0);
  assert.equal(calls.length,1);assert.equal(player.source,source);
  await flow.change({mode:'discover'});
  await flow.change({private:true});
  assert.equal(player.current,songs[0]);assert.equal(source.bank,undefined);
  assert.ok(events.every(e=>e.op==='config'));
  await source.fetchMore();
  assert.deepEqual(calls[1],['personalWave',10,opts]);
});
test('Nova starts with clean options, ignores Zvuk filters and keeps learning across tab changes',async()=>{
  const sim=controller(),{flow,app,calls,events,player}=sim;
  app.settings.flowProvider='nova';await flow.init();
  const src=flow.buildSource({language:'foreign',popularity:0});
  assert.equal(src.provider,'nova');
  const songs=await src.fetchMore();
  assert.equal(Object.keys(src.params.opts).length,0);
  assert.ok(events.find(e=>e.op==='rank'&&!e.data.filtered));
  const clock=simulate(sim,songs[0],src);
  app.settings.flowProvider='zvuk';
  const n=calls.length;
  await flow.filtersChanged({language:'russian'});
  assert.equal(calls.length,n);assert.equal(Object.keys(src.params.opts).length,0);
  clock.tick(10);flow.skip();
  await new Promise(r=>setImmediate(r));
  assert.ok(events.some(e=>e.op==='signal'&&e.data.wave));
  assert.equal(player.source,src);
  const restored=flow.buildSource({},null,src.params.provider);
  assert.equal(restored.provider,'nova');
});
test('Zvuk filter revisions protect manual entries, late refills and account changes',async()=>{
  const {flow,app,player,globals}=controller();
  app.settings.flowProvider='zvuk';await flow.init();
  const src=flow.buildSource({language:'foreign'});
  let release;
  globals.window.zvuk.call=async(method,count,opts)=>{
    assert.equal(method,'personalWave');
    if(opts.language)return new Promise(r=>{release=r});
    return [track(5),track(7),track(10),track(14),track(9)];
  };
  player._waitingSource=true;
  const starting=src.fetchMore();
  await flow.filtersChanged({popularity:0});release([track(99)]);
  const songs=await starting;
  assert.equal(songs[0].id,'5');
  player._waitingSource=false;
  const manual=track(10);
  Object.assign(player,{source:src,index:0,current:songs[0],queue:[songs[0],track(111),manual,track(15)]});
  player._planned.add(manual);
  const pending=flow.filtersChanged({language:'russian'});
  await flow.filtersChanged({genres:['rock']});release([track(90)]);await pending;
  assert.deepEqual(player.queue.map(t=>t.id),['5','7','10','14','9']);
  assert.equal(player.queue[2],manual);
  const another=flow.filtersChanged({language:'foreign'});
  app.profile.id='100';
  release([track(97)]);await another;
  assert.equal(player.queue[1].id,'7');
});
test('similar action explicitly selects Nova while retaining the current Zvuk queue until start',async()=>{
  const {flow,app,player,globals}=controller();
  app.settings.flowProvider='zvuk';await flow.init();
  const src=player.source=flow.buildSource({genres:['jazz']});
  let chosen=null;
  globals.window.FlowUI={selectProvider:p=>{chosen=p;app.settings.flowProvider=p}};
  player.startEndless=next=>{
    assert.equal(chosen,'nova');assert.equal(player.source,src);
    assert.equal(next.provider,'nova');assert.equal(next.anchor.id,'16');player.source=next;
  };
  await flow.startSimilar(track(16));
  assert.equal(player.source.provider,'nova');
});
test('provider replacement in the actual player keeps queued picks and drops obsolete refills',async()=>{
  const data=fs.readFileSync(require.resolve('../src/renderer/player.js'),'utf8');
  const globals={window:{},document:{getElementById:()=>new EventTarget()},EventTarget,CustomEvent,console};
  vm.runInNewContext(data,globals);
  const player=globals.window.Player;
  player._load=i=>{player.index=i};
  const manual=track(88);
  player.queue=[track(1),track(2),manual];player.index=0;
  player._planned.add(manual);
  player.source={kind:'wave',provider:'nova'};
  let release;
  const src={kind:'wave',provider:'zvuk',revision:0,fetchMore:()=>new Promise(r=>{release=r})};
  await player.startEndless(src,[track(3),track(88),track(4)]);
  assert.deepEqual(Array.from(player.queue,t=>t.id),['3','88','4']);assert.equal(player.queue[1],manual);
  const old=player._ensureBuffer();src.revision++;release([track(99)]);await old;
  assert.equal(player.queue.length,3);
});

test('a replaced Nova start cannot rank a late batch after the user starts Zvuk',async()=>{
  const {flow,app,player,globals,events}=controller();
  app.settings.flowProvider='nova';app.settings.performanceMode='eco';
  await flow.init();
  let resolve;
  globals.window.zvuk.call=async(method,count)=>{
    assert.equal(method,'personalWave');
    return count===24?new Promise(r=>{resolve=r}):[track(41)];
  };
  Object.assign(player,{_sourceSeq:1,_waitingSource:true});
  const old=flow.buildSource().fetchMore();
  await new Promise(r=>setImmediate(r));
  app.settings.flowProvider='zvuk';player._sourceSeq++;
  const src=flow.buildSource();
  const native=await src.fetchMore();
  resolve(list);
  assert.equal((await old).length,0);
  assert.equal(native[0].id,'41');
  assert.ok(!events.some(r=>r.op==='rank'));
  assert.equal(flow.state.starting,null);
});

test('a stale Nova feedback menu cannot change the active Zvuk session or undo a different choice',async()=>{
  const {flow,player,events}=controller();
  await flow.init();
  player.source=flow.buildSource({},null,'zvuk');
  const unrelated={id:'8',kind:'block',target:'k:previous'};
  flow.state.choices=[unrelated];
  events.length=0;
  await assert.rejects(flow.feedback(track(17),'block'),/Nova/);
  assert.deepEqual(events,[]);
  assert.deepEqual(flow.state.choices,[unrelated]);
});
test('undo points only to the hidden track in the returned choices',async()=>{
  const {flow,globals}=controller();
  await flow.init();
  const previous={id:'8',kind:'block',target:'k:previous'};
  const item={id:'17',kind:'block',target:'k:current'};
  globals.window.__TAURI__.core.invoke=async()=>({choices:[previous,item]});
  assert.equal((await flow.feedback(track(17),'block')).target,item.target);
  assert.equal(await flow.feedback(track(31),'block'),false);
});
