'use strict';
// A full comparison is explicit. Never use a preview or a replacement as the Zvuk reference.
window.OriginalAudit=(()=>{
  const rate=12000, maxBytes=48*1024*1024;
  async function decode(url,seconds,signal){
    if(!url?.startsWith('http://zgs.localhost/s/'))throw Error('Нет потока');
    if(!(seconds>=12 && seconds<=900))
      throw Error('Нужны полные записи от 12 секунд до 15 минут');
    const parts=[];
    for(let start=0,attempt=0;start<maxBytes;){
      signal.throwIfAborted();
      const chunk=Math.min(maxBytes-start,start===0?393216:start<1048576?1048576:2097152);
      const res=await fetch(url,{headers:{Range:'bytes='+start+'-'+(start+chunk-1)},
        signal:AbortSignal.any([signal,AbortSignal.timeout(11500)])});
      if(start>0 && [502,503,504].includes(res.status) && attempt++===0){
        await new Promise(resolve=>setTimeout(resolve,850));continue;
      }
      attempt=0;
      if(!res.ok || (start && res.status!==206) || +res.headers.get('Content-Length')>maxBytes-start)
        throw Error('Фрагмент недоступен');
      const buf=await res.arrayBuffer();
      if(!buf.byteLength || start+buf.byteLength>maxBytes)throw Error('Размер файла превышен');
      parts.push(buf);start+=buf.byteLength;
      if(res.status!==206 || buf.byteLength<chunk)break;
      if(start===maxBytes)throw Error('Запись больше 48 МБ');
    }
    signal.throwIfAborted();
    const ctx=new OfflineAudioContext(1,1,rate);
    const audio=await ctx.decodeAudioData(await new Blob(parts).arrayBuffer());
    if(Math.abs(audio.duration-seconds)>Math.max(3,seconds*.02))throw Error('Не удалось получить полную запись');
    signal.throwIfAborted();
    const l=audio.getChannelData(0),r=audio.numberOfChannels>1?audio.getChannelData(1):l;
    const out=new Float32Array(l.length);
    for(let i=0;i<out.length;i++)out[i]=(l[i]+r[i])*.5;
    return out;
  }
  async function read(t,r,signal){
    const files=r?(r.files||[]).slice().sort((a,b)=>Number(b.url===r.url)-Number(a.url===r.url)):['high','mid','high','mid'];
    let message='';
    for(const [i,f] of files.entries()){
      signal.throwIfAborted();
      try{
        if(!r && i>0){
          await new Promise(resolve=>setTimeout(resolve,400*i*i));
          signal.throwIfAborted();
        }
        const s=r?await api('originalAudio',f.url):await api('getStream',t.id,f,i>0);
        if(!s?.url||s.preview)continue;
        return {samples:await decode(s.url,r?.duration||t.duration,signal),provider:r?f.name:'zvuk'};
      }catch(err){
        signal.throwIfAborted();
        if(err?.message?.startsWith('Нужны полные')||err?.message?.startsWith('Запись больше'))message=err.message;
      }
    }
    throw Error(message||(r?'Недоступна полная версия из каталога':'Звук не отдал полную запись'));
  }
  async function inspect(t,r,signal,progress,preview=false){
    signal=AbortSignal.any([signal,AbortSignal.timeout(120000)]);
    progress('Загружаем запись Звука…');
    const a=await read(t,null,signal);
    progress('Загружаем версию из каталога…');
    const b=await read(t,r,signal);
    signal.throwIfAborted();
    progress('Совмещаем записи и ищем отличия…');
    const worker=new Worker('originals-diff.js');
    try{
      const data=await new Promise((resolve,reject)=>{
        signal.addEventListener('abort',()=>reject(signal.reason),{once:true});
        worker.onerror=()=>reject(Error('Не удалось сравнить дорожки'));
        worker.onmessage=e=>resolve(e.data);
        worker.postMessage([a.samples,b.samples,preview],[a.samples.buffer,b.samples.buffer]);
      });
      return {...data,provider:b.provider};
    }finally{worker.terminate();}
  }
  return {read,inspect};
})();
