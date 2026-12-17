'use strict';
// On-demand comparison. No microphone or audio capture, no uploads, no stored audio fragments.
(() => {
  const rate=12000, hop=240, limit=1024*1024;
  function signature(left,right=left){
    const levels=[[],[],[]];
    let last=0,low=0;
    for(let offset=0;offset+hop<=left.length;offset+=hop){
      let bass=0,mid=0,treble=0;
      for(let j=offset;j<offset+hop;j++){
        const x=(left[j]+right[j])*.5;
        low+=.11*(x-low);
        bass+=low*low;
        mid+=(x-low)**2;
        treble+=(x-last)**2;
        last=x;
      }
      levels[0].push(Math.max(-60,10*Math.log10(bass/hop+1e-9)));
      levels[1].push(Math.max(-60,10*Math.log10(mid/hop+1e-9)));
      levels[2].push(Math.max(-60,10*Math.log10(treble/hop+1e-9)));
    }
    // Different masters may have almost identical overall loudness. Compare changes within each band.
    return levels.map(b=>b.map((v,i)=>v-b[Math.max(0,i-3)]));
  }
  function correlation(a,b,d,start,end){
    let xy=0,xx=0,yy=0;
    for(let i=start;i<end;i++){
      const x=a[i],y=b[i+d];
      xy+=x*y;xx+=x*x;yy+=y*y;
    }
    return xx<end-start||yy<end-start ? 0:xy/Math.sqrt(xx*yy);
  }
  function compare(a,b){
    const n=Math.min(a[0].length,b[0].length,1550);
    if(n<650)return null;
    const reach=Math.min(200,Math.floor(n*.2)),center=Math.floor(n/2);
    const scores=[];
    let peak;
    for(let d=-reach;d<=reach;d++){
      let first=0,last=0;
      for(let j=0;j<a.length;j++){
        first+=correlation(a[j],b[j],d,reach,center-16)/a.length;
        last+=correlation(a[j],b[j],d,center+16,n-reach)/a.length;
      }
      const score=(first+last)/2;
      scores.push({d,score});
      if(!peak||score>peak.score)peak={d,score,first,last};
    }
    const second=Math.max(...scores.filter(x=>Math.abs(x.d-peak.d)>6).map(x=>x.score));
    return {...peak,matched:peak.first>.68 && peak.last>.68 && peak.score>.75 && peak.score-second>.075,
      shiftMs:peak.d*20};
  }
  // A large ID3v2 tag can fill the whole comparison window without a single MP3 frame.
  // The tag length uses four 7-bit fields and excludes both the header and optional footer.
  function audioStart(bytes){
    const b=new Uint8Array(bytes);
    if(b.length<10||b[0]!==73||b[1]!==68||b[2]!==51||b[3]<2||b[3]>4)return 0;
    let size=0;
    for(let i=6;i<10;i++){
      if(b[i]&128)return 0;
      size=size*128+b[i];
    }
    return size<=32*1024*1024?size+10+(b[3]===4&&(b[5]&16)?10:0):0;
  }
  async function fragment(url,signal,compact=false){
    if(!url?.startsWith('http://zgs.localhost/s/')&&!url?.startsWith('blob:'))throw Error('Нет аудио');
    const pieces=[];
    let cursor=0,received=0;
    async function decode(){
      const ctx=new OfflineAudioContext(1,1,rate);
      const data=await ctx.decodeAudioData(await new Blob(pieces).arrayBuffer());
      signal.throwIfAborted();
      return data;
    }
    const fingerprint=data=>signature(data.getChannelData(0),data.getChannelData(data.numberOfChannels>1?1:0));
    while(received<limit&&pieces.length<3){
      signal.throwIfAborted();
      const slice=AbortSignal.any([signal,AbortSignal.timeout(8500)]);
      const r=await fetch(url,{signal:slice,headers:{Range:'bytes='+cursor+'-'+(cursor+limit-received-1)}});
      if(!r.ok||+r.headers.get('Content-Length')>limit-received)throw Error('Фрагмент недоступен');
      const bytes=await r.arrayBuffer();
      if(!bytes.byteLength||received+bytes.byteLength>limit)break;
      received+=bytes.byteLength;
      if(cursor===0&&r.status===206){
        const skip=audioStart(bytes);
        if(skip>=bytes.byteLength){cursor=skip;continue;}
      }
      pieces.push(bytes);cursor+=bytes.byteLength;
      if(r.status!==206||url.startsWith('blob:'))break;
      if(compact && pieces.length===1 && received<limit){
        // 384 KiB is usually about 24 s at 128 kbps. Longer headers sometimes need the second range.
        try{
          const data=await decode();
          if(data.duration>=20)return fingerprint(data);
        }catch{signal.throwIfAborted();}
      }
    }
    signal.throwIfAborted();
    return fingerprint(await decode());
  }
  async function reference(t,signal){
    for(const [q,refresh] of [['mid',false],['high',false],['mid',true]]){
      signal.throwIfAborted();
      try{
        if(refresh){await new Promise(resolve=>setTimeout(resolve,650));signal.throwIfAborted();}
        const s=await api('getStream',t.id,q,refresh);
        if(!s?.preview)return await fragment(s.url,signal,q==='mid');
      }catch{signal.throwIfAborted();}
    }
    throw Error('Запись Звука недоступна');
  }
  async function check(sample,r,signal){
    for(const f of r.files.slice(0,2)){
      signal.throwIfAborted();
      try{
        const s=await api('originalAudio',f.url);
        const result=compare(sample,await fragment(s.url,signal));
        if(result)return {...result,provider:f.name};
      }catch{signal.throwIfAborted();}
    }
    throw Error('Не удалось сравнить фрагменты');
  }
  globalThis.OriginalProbe={signature,compare,reference,check,audioStart};
})();
