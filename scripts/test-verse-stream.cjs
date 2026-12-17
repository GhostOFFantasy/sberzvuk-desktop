'use strict';
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const assert=require('node:assert/strict');
const test=require('node:test');
const read=f=>fs.readFileSync(path.join(__dirname,'../src/renderer',f),'utf8');
const wait=()=>new Promise(r=>setImmediate(r));
async function until(fn){
  for(let i=0;i<1000;i++){if(fn())return;await wait()}
  throw Error('timeout');
}
// Run the actual stream manager and worker with an in-memory timing database.
// No WebView, credentials or copyrighted recordings are required.
function setup(refine=false){
  let pause,opens=0,steps=0,decoded=0;
  const records=new Map(),workers=[],commands=[];
  function asyncValue(result){
    const req={result};setImmediate(()=>req.onsuccess?.());return req;
  }
  const store={
    get:key=>asyncValue(records.get(key)),count:()=>asyncValue(records.size),
    put:(record,k)=>records.set(k,structuredClone(record))
  };
  const indexedDB={open:()=>asyncValue({transaction:()=>({objectStore:()=>store})})};
  const globals={setTimeout:f=>setImmediate(f),AbortController,TextEncoder,console,crypto:require('node:crypto').webcrypto};
  class Worker{
    constructor(){
      workers.push(this);opens++;
      this.scope=vm.createContext({...globals,postMessage:data=>setImmediate(()=>{if(!this.closed)this.onmessage({data})})});
      this.scope.self=this.scope;
      for(const f of ['verse-core.js','verse-align.js','verse-worker.js'])vm.runInContext(read(f).replace(/^import .*$/gm,''),this.scope);
    }
    postMessage(data){
      if(data.base)this.resume=data.resume?.through;
      setImmediate(()=>{if(!this.closed)this.scope.onmessage({data})});
    }
    terminate(){this.closed=true}
  }
  const Player={current:null,stream:null,audio:{duration:63,currentTime:1,dataset:{}}};
  const App={settings:{lyrics:{mode:'auto'}},route:{view:'home'}};
  const browser=vm.createContext({...globals,Player,App,Worker,indexedDB,
    matchMedia:()=>({matches:false}),navigator:{},fetch:async()=>({text:async()=>'<blank> 0'}),
    document:{body:{matches:()=>false},querySelector:()=>null,querySelectorAll:()=>[]},
    TrackWaveform:{
      fingerprint:async t=>String(t.id),
      sourceBytes:async url=>{assert.equal(url,'compact');return 63}
    },
    api:async(method,id,q)=>{assert.equal(q,'mid');return {quality:q,url:'compact'}},
    OfflineAudioContext:class{
      async decodeAudioData(duration){
        decoded++;
        return {duration,length:44100*duration,numberOfChannels:1,getChannelData:()=>new Float32Array(44100*duration)};
      }
    },
    __TAURI__:{core:{invoke:async(cmd,params)=>{
      if(cmd==='verse_model')return refine;
      if(cmd==='verse_analyze')return new Float32Array(49).fill(-11).buffer;
      assert.equal(cmd,'resonance_demix');
      commands.push(params[1]);steps++;
      if(steps===(refine?13:4))await new Promise(r=>{pause=r});
      if(params[1]===1)return new Float32Array(1+2*124800).fill(.25).buffer;
      return new Float32Array(188800).fill(.25).buffer;
    }}}
  });
  browser.window=browser;
  for(const name of ['verse-core.js','verse.js'])vm.runInContext(read(name),browser);
  const verse=browser.Verse;
  const play=id=>{
    verse.stop('track');
    Player.current={id,duration:63};Player.stream={url:'original'+id,quality:'flac'};
    Player.audio.dataset.trackId=String(id);
    const lines=Array.from({length:15},(_,i)=>({t:i*4,text:'Дальняя дорога домой'}));
    App.lyrics={trackId:id,data:{synced:true,lines},calls:0};
    const current=App.lyrics;verse.begin(current,()=>current.calls++);return current;
  };
  return {play,App,Player,verse,records,workers,commands,get steps(){return steps},get opens(){return opens},
    get decoded(){return decoded},get paused(){return !!pause},release(){pause()}};
}
test('skip completes in background, never repaints the new song, repeat is instant',async()=>{
  const s=setup();
  const first=s.play(1);await until(()=>s.paused);
  assert.ok(first.calls>0);
  const n=first.calls;
  s.verse.stop('track');
  s.Player.current={id:2};s.App.lyrics={trackId:2};
  s.release();
  await until(()=>[...s.records.values()].some(v=>v.data.through===0));
  assert.equal(first.calls,n);assert.equal(s.App.lyrics.data,undefined);assert.equal(s.verse.status,'');
  assert.ok(!JSON.stringify([...s.records]).includes('дорога'));
  s.play(1);await until(()=>s.verse.status.includes('кэша'));
  assert.equal(s.opens,1);assert.equal(s.decoded,1);
  assert.ok(s.commands.every(x=>x===2));s.verse.stop();
});
test('resume reuses numeric checkpoints after cancellation, including the first stanzas',async()=>{
  const s=setup();
  const song=s.play(1);await until(()=>s.paused&&[...s.records.values()][0]?.data.through===30);
  const saved=song.data.lines[1].words[1].t;
  s.verse.stop();s.release();
  const again=s.play(1);
  await until(()=>s.verse.status.includes('Найдены'));
  assert.equal(s.workers[1].resume,30);
  assert.equal(again.data.lines[1].words[1].t,saved);
  assert.ok(s.steps<4+7);assert.equal(s.Player.stream.quality,'flac');
  assert.ok(s.workers.every(w=>w.closed));s.verse.stop();
});
test('returning during background work reattaches to the same worker',async()=>{
  const s=setup();
  s.play(1);await until(()=>s.paused);
  s.verse.stop('track');const current=s.play(1);
  await until(()=>s.verse.status.includes('Продолжаем'));
  s.release();await until(()=>s.verse.status.includes('Найдены'));
  assert.ok(current.calls>1);assert.equal(s.opens,1);s.verse.stop();
});
test('full quick result survives a partial refinement and resumes without a second quick pass',async()=>{
  const s=setup(true);
  const initial=s.play(1);await until(()=>s.paused);
  const saved=[...s.records.values()][0].data;
  assert.ok(saved.polish);assert.equal(saved.through,20);
  assert.equal(saved.lines.filter(Boolean).length,15);
  assert.equal(initial.data.lines.filter(l=>l.kind==='voice').length,15);
  const cut=s.commands.length;
  s.verse.stop();s.release();
  const again=s.play(1);
  await until(()=>again.calls>0);
  assert.equal(again.data.lines.filter(l=>l.kind==='voice').length,15);
  await until(()=>s.verse.status.includes('Найдены'));
  assert.ok(s.commands.slice(cut).every(x=>x===1));
  assert.equal(s.workers[1].resume,20);
  await until(()=>[...s.records.values()][0].data.polish===false);
  s.verse.stop();
});

