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
  const player={source:null,current:null,queue:[],index:-1,audio:new EventTarget(),on(){},_planned:new WeakSet()};
  const app={profile:{id:'17'},settings:{},likes:{track:new Set(['1']),artist:new Set()}};
  const globals={
    FlowCore,performance,App:app,Player:player,crypto:{randomUUID:()=>String(++tick)},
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
  return {flow,app,player,calls,events,globals,run};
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
