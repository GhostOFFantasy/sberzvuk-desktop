'use strict';
// Exercise the real queue controller with deterministic time and no network.
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const code = fs.readFileSync(require.resolve('../src/renderer/player.js'), 'utf8');
const song = id => ({ id: String(id), title: 'Track '+id, duration: 180 });
const wave = (fetchMore, provider = 'zvuk') => ({ kind: 'wave', provider, fetchMore, revision: 0 });
const ids = player => Array.from(player.queue, t => +t.id);
const tick = () => new Promise(resolve => setImmediate(resolve));

function setup() {
  let now = 0, serial = 0;
  const timers = new Map(), streams = [];
  const audio = Object.assign(new EventTarget(), {
    src:'test', paused:false, ended:false, currentTime:42, duration:180, readyState:4,
    dataset:{trackId:'1'}, buffered:{length:0},
    async play() { this.paused = this.ended = false; },
    pause() { this.paused = true; },
    removeAttribute(key) { this[key] = ''; },
    load() { this.currentTime = 0; this.ended = false; this.readyState = 0; },
  });
  const window = new EventTarget();
  window.zvuk = { player:{state() {}}, settings:{set() {}} };
  vm.runInNewContext(code, {
    EventTarget, Event, CustomEvent, window, navigator:{onLine:true}, Date:{now:()=>now},
    document:{getElementById:()=>audio, body:{classList:{toggle(){}}}},
    toast(){}, artistsText:()=>'', cover:()=>'', console:{warn(){}}, shuffleArr:items=>items.reverse(),
    api:async (op,id,quality)=>{ streams.push({op,id,quality}); return {url:'test/'+id,quality}; },
    setTimeout(fn,delay) { timers.set(++serial,{fn,at:now+delay}); return serial; },
    clearTimeout(id) { timers.delete(id); },
  });
  const p = window.Player;
  Object.assign(p,{index:0, queue:[song(1)], source:wave(async()=>[]), _wantPlay:true});
  async function advance(ms) {
    now += ms;
    for (const [id,t] of [...timers]) if (t.at<=now) { timers.delete(id); t.fn(); }
    await tick();
  }
  return {p,audio,advance,streams,timers};
}

test('switching from radio applies shuffle to the entire new list, not the outgoing queue',()=>{
  const {p}=setup();
  const modes=[];
  p.on('modes',()=>modes.push([p.shuffle,p.source.kind]));
  p.playList([1,2,3,4].map(song),1,{kind:'list'},true);
  assert.deepEqual(ids(p),[2,4,3,1]);
  assert.deepEqual(modes,[[true,'list']]);
  assert.equal(p.index,0);
  p.toggleShuffle();
  assert.deepEqual(ids(p),[1,2,3,4]);
  assert.equal(p.index,1);
});

test('explicit Listen starts in order after radio even with shuffle saved',()=>{
  const {p}=setup();
  p.shuffle=true;
  p.playList([3,5,4].map(song),0,{kind:'list'},false);
  assert.equal(p.shuffle,false);
  assert.deepEqual(ids(p),[3,5,4]);
  p.playList([song(7)],0,wave(async()=>[]),true);
  assert.equal(p.shuffle,false);
});

test('pause during Next at the end of a delayed wave preserves the newly fetched queue without playing',async()=>{
  const {p,audio,streams}=setup();
  const response=Promise.withResolvers();
  p.source.fetchMore=()=>response.promise;
  const pending=p.next();
  p.pause();
  response.resolve([song(2),song(3)]);
  await pending;
  assert.deepEqual(ids(p),[1,2,3]);
  assert.equal(p.index,0);
  assert.equal(audio.paused,true);
  assert.equal(streams.length,0);
  await p.next();
  assert.equal(p.current.id,'2');
  assert.equal(audio.paused,false);
});

test('retry delays cover duplicates and errors, reset on progress, and allow explicit Next',async()=>{
  const {p,advance}=setup();
  let calls=0;
  p.source.fetchMore=async()=>{
    calls++;
    if (calls===1) return [song(1)];
    if (calls===2) throw Error('temporary outage');
    return [song(2),song(3),song(4),song(5)];
  };
  await p._ensureBuffer();
  for(let i=0;i<30;i++) {p._time();await advance(60);}
  assert.equal(calls,1);
  await advance(200);
  await p._ensureBuffer();
  assert.equal(calls,2);
  assert.equal(p._refillRetry.delay,4000);
  await advance(3500);
  await p._ensureBuffer();
  assert.equal(calls,2);
  await p.next();
  assert.equal(calls,3);
  assert.equal(p.current.id,'2');
  assert.equal(p._refillRetry,null);
});

test('filter changes and new sources do not inherit an exhausted batch delay',async()=>{
  const {p}=setup();
  let calls=0;
  p.source.fetchMore=async()=>{calls++;return []};
  await p._ensureBuffer();
  p.source.revision++;
  await p._ensureBuffer();
  assert.equal(calls,2);
  await p.startEndless(wave(p.source.fetchMore,'nova'),[song(2)]);
  await tick();
  assert.equal(calls,3);
  assert.equal(p._refillRetry.delay,2000);
});

test('exhausted recommendations back off to 30 seconds, then reset after recovery',async()=>{
  const {p,advance}=setup();
  let calls=0;
  p.source.fetchMore=async()=>{calls++;return [song(1)]};
  for (const delay of [2000,4000,8000,16000,30000,30000]){
    const before=calls;
    await p._ensureBuffer();
    assert.equal(p._refillRetry.delay,delay);
    await advance(delay-1);
    await p._ensureBuffer();
    assert.equal(calls,before+1);
    await advance(1);
  }
  p.source.fetchMore=async()=>[song(2)];
  await p._ensureBuffer();
  assert.deepEqual(ids(p),[1,2]);
  assert.equal(p._refillRetry,null);
});

test('pausing then resuming does not revive a stale manual Next',async()=>{
  const {p,audio}=setup();
  const response=Promise.withResolvers();
  p.source.fetchMore=()=>response.promise;
  const pending=p.next();
  p.pause();
  p.play();
  response.resolve([song(2),song(3)]);
  await pending;
  assert.equal(p.current.id,'1');
  assert.equal(audio.paused,false);
  assert.deepEqual(ids(p),[1,2,3]);
});

test('the last track can recover without timeupdate, and pause cancels a scheduled advance',async()=>{
  for (const cancel of [false,true]) {
    const {p,audio,advance}=setup();
    audio.ended=audio.paused=true;
    let attempts=0;
    p.source.fetchMore=async()=>++attempts===1?[]:[song(2),song(3),song(4),song(5)];
    p._ended();
    await tick();
    if(cancel)p.pause();
    await advance(2000);
    assert.equal(attempts,cancel?1:2);
    assert.equal(p.index,cancel?0:1);
    assert.equal(audio.paused,cancel);
  }
});

test('only an unsuccessful pending switch resumes the finished track’s previous queue',async()=>{
  for (const result of ['empty','error','success','pause','repeat']) {
    const {p,audio}=setup();
    p.source={kind:'list'};
    p.queue.push(song(2));
    if(result==='repeat')p.repeat='one';
    const response=Promise.withResolvers();
    const pending=p.startEndless(wave(()=>response.promise));
    let ends=0;
    p.on('ended',()=>ends++);
    audio.ended=audio.paused=true;
    p._ended();
    assert.equal(p.index,0);
    if(result==='pause')p.pause();
    if(result==='error')response.reject(Error('offline'));
    else response.resolve(result==='success'?[song(3),song(4),song(5),song(6)]:[]);
    await pending;await tick();
    assert.equal(ends,1);
    assert.equal(p.current.id,({empty:'2',error:'2',success:'3',pause:'1',repeat:'1'})[result]);
    assert.equal(audio.paused,result==='pause');
  }
});

test('undo restores the manual flags of recommendations and intentional duplicates',async()=>{
  const {p}=setup();
  p.queue.push(song(2),song(3),song(4));
  p.playNext(song(2));
  p.moveUpcoming(3,1);
  assert.ok(p.isPlanned(p.queue[1]));
  p.undoQueue();
  assert.ok(!p.isPlanned(p.queue[3]));
  p.moveUpcoming(1,3);
  p.undoQueue();
  assert.ok(p.isPlanned(p.queue[1]));
  assert.ok(!p.isPlanned(p.queue[2]));
  await p.startEndless(wave(async()=>[],'nova'),[song(7),song(8),song(9),song(10)]);
  assert.deepEqual(ids(p),[7,2,8,9,10]);
});

test('append follows manual picks, Play Next goes first, finite lists keep normal order',()=>{
  const {p}=setup();
  p.queue.push(song(2),song(3));
  p.playNext(song(4));
  p.addToQueue(song(5));
  p.addToQueue([song(6),song(7)]);
  p.playNext(song(8));
  assert.deepEqual(ids(p),[1,8,4,5,6,7,2,3]);
  p.undoQueue();
  assert.deepEqual(ids(p),[1,4,5,6,7,2,3]);
  p.source={kind:'list'};
  p.addToQueue(song(9));
  assert.deepEqual(ids(p),[1,4,5,6,7,2,3,9]);
});

test('quality changes preserve time, pause and listening session, explicit replay starts a new one',async()=>{
  for(const paused of [true,false]){
    const {p,audio,streams}=setup();
    if(paused)p.pause();
    p.source={kind:'list'};
    let starts=0;
    p.on('track',()=>starts++);
    p.setQuality('high');
    await tick();
    audio.dispatchEvent(new Event('loadedmetadata'));
    p.setQuality('high');
    await tick();
    assert.equal(audio.paused,paused);
    assert.equal(audio.currentTime,42);
    assert.equal(streams.length,1);
    assert.equal(starts,0);
    p.playAt(0);
    await tick();
    assert.equal(starts,1);
  }
});

test('one queue notification per selection, including restore and radio',async()=>{
  const {p}=setup();
  let events=0;
  p.on('queue',()=>events++);
  p.playList([song(1),song(2)]);
  p.cue([song(3),song(4)]);
  await p.startEndless(wave(async()=>[]),[5,6,7,8].map(song));
  assert.equal(events,3);
});

test('partial queues keep the requested song and ignore invalid commands',()=>{
  const {p}=setup();
  p.playList([null,song(2),song(3),song(4)],2,null,true);
  assert.equal(p.current.id,'3');
  p.playAt(.5);
  assert.equal(p.current.id,'3');
  p.cue([song(2),null,song(4),song(3)],2,-4,null,null,[3]);
  assert.equal(p.current.id,'4');
  assert.equal(p._startAt,0);
  assert.ok(p.isPlanned(p.queue[2]));
  p.playNext(song(6));
  const selected=p.current;
  p.addToQueue([]);
  p.playNext([null]);
  p.cue([]);
  assert.equal(p.current,selected);
  assert.ok(p.undoQueue());
  assert.deepEqual(ids(p),[2,4,3]);
  p.playList([song(8),song(9)],-1);
  assert.equal(p.current.id,'8');
  p.cue([song(7)],NaN);
  assert.equal(p.current.id,'7');
});

test('large manual batches can be inserted, shuffled, restored and undone',()=>{
  const {p}=setup();
  const batch=Array.from({length:140000},(_,i)=>({id:i+10}));
  p.playList([song(1),song(2)],0,{kind:'list'},true);
  p.addToQueue(batch);
  assert.equal(p.queue.length,140002);
  assert.equal(p.queue.at(-1).id,140009);
  assert.ok(p.undoQueue());
  p.playNext(batch);
  p.toggleShuffle();
  assert.equal(p.current.id,'1');
  assert.equal(p.queue.length,140002);
  assert.equal(p.queue[1].id,10);
  assert.equal(p.queue.at(-2).id,140009);
  assert.equal(p.queue.at(-1).id,'2');
});

test('pause during URL lookup updates controls even when audio is already paused',async()=>{
  const {p,audio}=setup();
  const states=[];
  p.on('state',()=>states.push(p.canPause));
  p.playList([song(3)]);
  assert.equal(p.canPause,true);
  assert.equal(audio.paused,true);
  p.pause();
  assert.equal(states.at(-1),false);
  await tick();
  assert.equal(p.canPause,false);
  assert.equal(audio.paused,true);
});

test('rapid skips leave a single scheduled prefetch, disconnect cancels it',async()=>{
  const {p,timers}=setup();
  p.playList([song(1),song(2)]);
  for(let i=0;i<100;i++)await p.next();
  assert.equal(timers.size,1);
  await p.disconnect(false);
  assert.equal(timers.size,0);
});

test('seeded queue edits preserve track identity, order snapshots and undo',()=>{
  const {p}=setup();
  let seed=59481;
  const next=n=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)%n);
  p.playList([1,1,1,2,3,4].map(song));
  for(let i=0;i<5000;i++){
    const current=p.current, n=p.queue.length;
    const before=Array.from(p.queue);
    switch(next(9)){
      case 0:p.playNext(song(next(8)));break;
      case 1:p.addToQueue(song(next(8)));break;
      case 2:p.removeAt(next(n));break;
      case 3:p.moveUpcoming(next(n),next(n));break;
      case 4:p.toggleShuffle();break;
      case 5:p.clearUpcoming();break;
      case 6:p.playAt(next(n));continue;
      case 7:p.addToQueue([song(1),song(1)]);break;
      case 8:p.playNext(song(7));assert.ok(p.undoQueue());assert.deepEqual(Array.from(p.queue),before);break;
    }
    assert.equal(p.current,current);
    const entries=new Set(p.queue);
    assert.equal(entries.size,p.queue.length);
    if(p.original)assert.deepEqual(new Set(p.original),entries);
  }
});
