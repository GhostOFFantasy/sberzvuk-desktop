// Сверка отсчётов, которые автоматическая привязка отправляет в Rust.
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const assert=require('node:assert/strict');
const source=fs.readFileSync(path.join(__dirname,'../src/renderer/local-clips.js'),'utf8');
const rate=24000;
async function trial(duration,stereo,weak=false,silent=false,cancel=false) {
  const size=rate*duration,left=new Float32Array(size),right=stereo?new Float32Array(size):null;
  // Нерегулярные атаки, переполнение PCM16 и граничные значения округления.
  for(let i=0;i<size;i++){
    left[i]=Math.sin(i*.0121)*(i%23001<6000?1.9:.1);
    if(right)right[i]=silent?-left[i]:Math.cos(i*.003)*(i%731<250?1.45:.045);
  }
  const channels=right?[left,right]:[left],saved=left.slice();
  const mixed=right?Float32Array.from(left,(v,i)=>(v+right[i])/2):saved;
  const calls=[],seen=[],progress=[];
  let active=true;
  const window={zvuk:{sync:{async local(id,data){
     assert.equal(id,'track');
     assert.ok(data.length===2*rate||data.length===4*rate);
     calls.push(data);
     if(cancel)active=false;
     return {cands:[{pos:0,rate:1,score:.97}]};
  }}}};
  class OfflineAudioContext {
    constructor(c,n,sr){assert.deepEqual([c,n,sr],[1,1,rate])}
    async decodeAudioData(){
      return {duration,numberOfChannels:channels.length,getChannelData:i=>channels[i]};
    }
  }
  const ClipSync={reliableShort:s=>!weak,resolve(shots){seen.push(...shots);return shots.length?{offset:1}:null}};
  vm.runInNewContext(source,{window,OfflineAudioContext,ClipSync},{filename:'local-clips.js'});
  const entry={file:{size:1024,arrayBuffer:async()=>new ArrayBuffer(4)},cands:[{dur:duration}]};
  const task=window.LocalClips.analyse('track',entry,()=>active,(i,m)=>progress.push([i,m]));
  if(silent||cancel){
    await assert.rejects(task,cancel?/cancel/:/совпадения/);
    assert.equal(calls.length,cancel?1:0);
  }else{
    const out=await task;
    const fractions=duration>=50?[.14,.86,.34,.66,.5,.04,.96]:[.18,.82,.5];
    assert.equal(out.attempts,fractions.length*(weak?2:1));
    assert.equal(progress.length,fractions.length);
    assert.ok(seen.length>=2);
    // Независимое воспроизведение прежнего алгоритма с полным сведением каналов.
    let j=0;
    for(const f of fractions)for(const seconds of (weak?[2,4]:[2])){
      const radius=seconds===2?Math.min(4,duration*.04):Math.min(5,duration*.06);
      const n=seconds*rate;
      const lo=Math.max(0,Math.round((duration*f-seconds/2-radius)*rate));
      const hi=Math.min(mixed.length-n,Math.round((duration*f-seconds/2+radius)*rate));
      let best=-1,value=0;
      for(let i=lo;i<=hi;i+=rate/4){
        let rise=0,total=0,prev=0;
        for(let a=i;a<i+n;a+=960){
          let power=0;
          for(let k=a;k<Math.min(i+n,a+960);k+=12)power+=mixed[k]*mixed[k];
          const energy=Math.sqrt(power);
          if(a>i)rise+=Math.max(0,energy-prev);
          prev=energy;total+=energy;
        }
        const score=(rise+.02*total)/Math.sqrt(.1+total);
        if(total>.01&&score>value){best=i;value=score}
      }
      assert.ok(best>=0);
      const data=calls[j++];assert.equal(data.length,n);
      for(let k=0;k<n;k++){
        const expected=Math.max(-32768,Math.min(32767,Math.round(mixed[best+k]*32768)));
        if(data[k]!==expected)assert.fail('Отсчёт '+k+' в окне '+j);
      }
    }
  }
  assert.deepEqual(left,saved);
  console.log('OK',duration,channels.length,weak,silent,cancel,calls.length);
}
(async()=>{
  await trial(20,false);await trial(20,true,true);await trial(65,true,true);
  await trial(20,true,false,true);await trial(20,true,false,false,true);
})().catch(err=>{console.error(err);process.exitCode=1});
