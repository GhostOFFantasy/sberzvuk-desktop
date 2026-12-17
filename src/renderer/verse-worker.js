'use strict';
import './verse-core.js';
import './verse-align.js';
let pending;
function native(cmd,buffer){
  return new Promise((resolve,reject)=>{
    pending={resolve,reject};
    postMessage({cmd,buffer},[buffer]);
  });
}
const pause=ms=>new Promise(r=>setTimeout(r,ms));
let receive,rest;
async function analyze({left,right,base,model,tokens,duration,detailed,resume,prefix}){
  // Keep the 44.1 kHz source on the worker. An optional first range can
  // start both models while the remainder of an MP3 is still downloading.
  const length=Math.round(duration*16000);
  const voice=new Float32Array(length),drums=new Float32Array(length);
  const rows=[],table=tokens?VerseAlign.vocab(tokens):null;
  let from=resume?.through||0,pass=resume?.polish?resume:null;
  let isolated=true,next=0,fast=false;
  async function complete(){
    if(!prefix)return;
    const tail=rest||await new Promise(ok=>{receive=ok});
    left=tail.left;right=tail.right;rest=receive=null;prefix=false;
  }
  async function alignChunk(end,final){
    if(!model)return;
    const start=Math.max(0,next-16000);
    const stop=Math.min(end,next+320000);
    const until=Math.min(end,stop+16000);
    const score=async(speed,last)=>{
      const size=Math.ceil((until-start)/speed);
      const pcm=new Float32Array(Math.max(8000,size)+1);
      if(speed===1)pcm.set(voice.subarray(start,until),1);
      else for(let j=0;j<size;j++){
        const f=start+j*speed,k=Math.floor(f);
        pcm[1+j]=voice[k]+((voice[k+1]||0)-voice[k])*(f-k);
      }
      new Uint8Array(pcm.buffer)[0]=+last;
      const scores=new Float32Array(await native('verse_analyze',pcm.buffer));
      if(!scores.length||scores.length%49)throw Error('Размер CTC');
      const batch=[];
      VerseAlign.frames(batch,scores,0,(next-start)/(16000*speed),(stop-start)/(16000*speed),table);
      for(const row of batch)row.t=row.t*speed+start/16000;
      return batch;
    };
    try{
      const last=final&&stop===end;
      let batch=await score(1,last&&!detailed);
      const strength=rows=>rows.reduce((s,r)=>s+Math.max(0,r.pieces[0].prob-.33),0);
      // A second pass on stretched vowels uses the same original time axis.
      // Avoid doubling the work on normal speech, silence and short tails.
      const weak=strength(batch)<(stop-next)/16000*(detailed?.78:.19);
      if(weak&&stop-next>64000&&(!last||detailed)&&batch.length>18){
        const fast=await score(1.17,last).catch(()=>[]);
        if(strength(fast)>strength(batch)+.8)batch=fast;
      }
      rows.push(...batch);
    }catch{model=false;rows.length=0;postMessage({modelFailed:true})}
    next=stop;
  }
  // A checkpoint never includes audio, logits or lyrics. Keep a window of
  // context on both sides of the splice for the cross-line fit.
  function fit(through,final){
    const limit=final?base.lines?.length:base.lines.findIndex(l=>l.t>=through);
    const lines=limit<0||final?base.lines:base.lines.slice(0,limit);
    const env=VerseAlign.energy(voice.subarray(0,Math.round(through*16000)));
    let out=VerseAlign.align(final?base:{synced:true,lines},env,rows,isolated,through);
    if(!final&&out)out.lines.pop();
    if(fast&&base.synced&&out)for(const [i,l] of out.lines.entries()){
      // A late burst of sound alone cannot justify moving the opening tag.
      if(l?.kind==='voice'&&l.t-lines[i].t>.7)out.lines[i]=null;
    }
    if(from&&base.synced){
      out??={plain:false,lines:[]};
      for(let k=0;k<lines.length&&lines[k].t<from-6;k++)out.lines[k]=resume.lines[k]||null;
    }
    if(!out)return null;
    if(pass&&!final){
      const keep=out.lines.length;
      out.lines=pass.lines.map((l,i)=>i<keep?out.lines[i]||l:l);
      out.pulses=pass.pulses;
    }
    if(base.synced)out.lines.length=base.lines.length;
    return out;
  }
  async function separate(rapid){
    const n=rapid?520380:343980,N=rapid?188800:124800;
    const step=rapid?441000:n*.75,hop=rapid?160000:N*.75,overlap=N-hop;
    const blend=Float32Array.from({length:overlap},(_,i)=>.5-.5*Math.cos(Math.PI*i/overlap));
    const count=Math.ceil(Math.max(0,length-N)/hop)+1;
    const first=Math.max(0,Math.floor((from-8)*16000/hop));
    next=first*hop;
    fast=rapid;
    for(let i=first;i<count;i++){
      const start=i*step,at=i*hop,size=Math.min(length-at,N);
      const final=i===count-1;
      if(prefix&&(final||start+n>left.length))await complete();
      const pcm=new Float32Array(2*n+1);
      new Uint8Array(pcm.buffer).set([+final,rapid?2:1]);
      pcm.set(left.subarray(start,start+n),1);
      pcm.set((right||left).subarray(start,start+n),1+n);
      let result;
      try{result=await native('resonance_demix',pcm.buffer)}
      catch(e){
        if(rapid&&i===first)return false;
        if(!model||i!==first)throw e;
        await complete();
        isolated=false;
        for(let k=0;k<length;k++){
          const j=Math.min(left.length-1,Math.floor(k*441/160));
          voice[k]=(left[j]+(right||left)[j])*.5;
        }
        break;
      }
      const stems=new Float32Array(result,rapid?0:4);
      if(stems.length!==(rapid?N:2*N))throw Error('Неполная партия');
      for(let k=0;k<size;k++){
        const a=i!==first&&k<overlap?blend[k]:1;
        voice[at+k]+=(stems[(rapid?0:N)+k]-voice[at+k])*a;
        const beat=rapid?left[Math.min(left.length-1,start+Math.floor(k*441/160))]-stems[k]:stems[k];
        drums[at+k]+=(beat-drums[at+k])*a;
      }
      const ready=final?length:at+hop;
      // Use 20 second CTC windows. Publish only phrases that have a successor.
      if(model&&ready-next>=(rapid?320000:336000))await alignChunk(ready,final);
      const through=(model?next:ready)/16000;
      if(!final&&base.synced&&through>from&&through>=(previous+9)){
        const partial=fit(through,false);
        if(partial&&partial.lines.some(Boolean)){
          postMessage({partial,through,model,fast,polish:!!pass});previous=through;
        }
      }
      postMessage({progress:Math.round(95*(i+1)/count),fast});
      if(!final&&!rapid)await pause(75);
    }
    return true;
  }
  let previous=from;
  if(pass||!await separate(true))await separate(false);
  await complete();
  while(model&&next<length)await alignChunk(length,true);
  function finish(){
    const result=fit(duration,true);
    if(result){
      const hits=[],pulse=VerseAlign.energy(drums);
      let mean=.001;
      for(let i=1;i<pulse.length-1;i++){
        const v=pulse[i];mean=mean*.92+v*.08;
        if(v>Math.max(.003,mean*1.52)&&v>pulse[i-1]&&v>=pulse[i+1]&&i-(hits.at(-1)??-20)>10)hits.push(i);
      }
      result.pulses=(resume?.pulses||[]).filter(t=>t<from-6).concat(hits.map(i=>i/50).filter(t=>t>=from-6));
    }
    return result;
  }
  let result=finish();
  // Cache a complete first pass before optional, slower separation. For a
  // densely mixed song, weak matches can otherwise miss the end of a chorus.
  if(fast&&model&&base.synced){
    const missing=base.lines.filter(l=>l.text&&!l.words).length;
    const matched=result?.lines.filter(l=>l?.kind==='ctc').length||0;
    if(!result||matched<missing*(detailed?.86:.40)){
      if(result){
        pass=result;
        postMessage({coverage:result,model});
      }
      from=previous=next=0;
      rows.length=0;voice.fill(0);drums.fill(0);
      await separate(false);
      while(model&&next<length)await alignChunk(length,true);
      result=finish()||pass;
    }
  }
  postMessage({done:true,result,model,fast});
}
self.onmessage=({data})=>{
  if(data.tail){if(receive)receive(data);else rest=data;return}
  if(pending){
    const p=pending;pending=null;
    if(data.error)p.reject(Error(data.error));else p.resolve(data.buffer);
  }else analyze(data).catch(e=>postMessage({error:e.message}));
};
