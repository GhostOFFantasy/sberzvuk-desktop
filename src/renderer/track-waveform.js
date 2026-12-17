'use strict';
// Огибающая текущего издания. На диске остаются только 1024 значения и
// непрозрачный ключ, без музыкальных файлов, имён, URL и сведений профиля.
window.TrackWaveform = (() => {
  const BINS = 1024, MAX = 64 * 1024 * 1024;
  const memory = new Map();
  // Быстрый повторный вход в тот же поток не требует нового чтения IndexedDB.
  // После смены источника слабая ссылка не удерживает ни запись, ни URL.
  const ready = new WeakMap();
  let db, active, timer, serial = 0;
  const check = signal => signal.throwIfAborted();

  function open() {
    if (!db) db = new Promise((resolve,reject) => {
      const req = indexedDB.open('nova-amplitude-v1',1);
      req.onupgradeneeded = () => req.result.createObjectStore('shapes').createIndex('at','at');
      req.onerror = req.onblocked = () => reject(Error('Нет кэша'));
      req.onsuccess = () => {
        const handle = req.result;
        handle.onversionchange = () => { handle.close(); db=null; };
        resolve(handle);
      };
    }).catch(error=>{db=null;throw error;});
    return db;
  }
  async function cached(key) {
    if (memory.has(key)) return memory.get(key);
    const handle = await open();
    return new Promise((resolve,reject) => {
      const req = handle.transaction('shapes').objectStore('shapes').get(key);
      req.onsuccess = () => {
        const hit = req.result;
        if (hit?.bins instanceof Uint8Array && hit.bins.length===BINS &&
            Date.now()-hit.at < 14*86400000) resolve(hit.bins);
        else resolve(null);
      };
      req.onerror = () => reject(req.error);
    });
  }
  async function persist(key,bins) {
    const handle = await open();
    const store = handle.transaction('shapes','readwrite').objectStore('shapes');
    store.put({bins,at:Date.now()},key);
    const count = store.count();
    count.onsuccess = () => {
      let remove = count.result-192;
      if (remove<=0) return;
      const cursor = store.index('at').openCursor();
      cursor.onsuccess = () => {
        if (!cursor.result || remove--<=0) return;
        cursor.result.delete();
        cursor.result.continue();
      };
    };
  }
  async function fingerprint(t,s) {
    const version = [Player.store?.owner,t.id,t.release?.id,t.duration,s.original,s.syncKey,s.quality,s.preview];
    const raw = new TextEncoder().encode(JSON.stringify(version));
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256',raw));
    return Array.from(hash,b=>b.toString(16).padStart(2,'0')).join('');
  }

  async function sourceBytes(url,signal,onProgress=null,onHead=null) {
    const limit=onProgress?192*1024*1024:MAX;
    const blob = url.startsWith('blob:');
    if (!blob && !/^https?:\/\/zgs\.localhost\/s\/\d+$/.test(url)) throw Error('Нет локального источника');
    if (!onProgress && !blob && (navigator.connection?.saveData || !navigator.onLine || document.body.classList.contains('perf-eco')))
      throw Error('Экономия трафика');
    const parts=[];
    let size=0,total=0;
    for (;;) {
      check(signal);
      // Лимиты соответствуют media.rs. Не конкурируем с подгрузкой песни на старте.
      const chunk = size===0 ? 393216 : size<1048576 ? 1048576 : 2097152;
      const end = Math.min(limit,size+chunk)-1;
      const response=await fetch(url,{
        headers:blob?{}:{Range:'bytes='+size+'-'+end}, priority:'low',
        signal:AbortSignal.any([signal,AbortSignal.timeout(15000)])
      });
      const range=response.headers.get('Content-Range')?.match(/^bytes (\d+)-(\d+)\/(\d+)$/i);
      if (range) total=Number(range[3]);
      if (!response.ok || (size && response.status!==206) || (range && Number(range[1])!==size) ||
          total>limit || Number(response.headers.get('Content-Length'))>limit-size) {
        void response.body?.cancel().catch(()=>{});
        throw Error('Недоступная запись');
      }
      const part=await response.arrayBuffer();
      if (!part.byteLength || size+part.byteLength>limit) throw Error('Недопустимый размер');
      if(!size&&total>part.byteLength)onHead?.(part,total);
      parts.push(part);
      size+=part.byteLength;
      if(onProgress)onProgress(total?size/total:response.status===200?1:.1);
      if (response.status===200 || (total ? size>=total : part.byteLength<chunk)) break;
      if (size>=limit || parts.length>112) throw Error('Неполная запись');
    }
    check(signal);
    return parts.length===1 ? parts[0] : new Blob(parts).arrayBuffer();
  }

  // Учитываем оба канала раздельно, чтобы противофазный сигнал не стал тишиной.
  async function envelope(audio,signal) {
    const left=audio.getChannelData(0), right=audio.numberOfChannels>1 ? audio.getChannelData(1) : left;
    const values=new Float32Array(BINS);
    let largest=0, start=performance.now();
    for (let bin=0;bin<BINS;bin++) {
      const from=Math.floor(bin*left.length/BINS), to=Math.floor((bin+1)*left.length/BINS);
      let energy=0,peak=0;
      for(let j=from;j<to;j++){
        const a=left[j], b=right[j];
        energy+=a*a+b*b;
        peak=Math.max(peak,Math.abs(a),Math.abs(b));
      }
      const level=.76*Math.sqrt(energy/Math.max(1,2*(to-from)))+.24*peak;
      values[bin]=level;
      largest=Math.max(largest,level);
      if (bin%16===15 && performance.now()-start>3) {
        await new Promise(resolve=>setTimeout(resolve,0));
        check(signal);
        start=performance.now();
      }
    }
    check(signal);
    return Uint8Array.from(values,v=>largest ? Math.round(255*Math.pow(v/largest,.78)) : 0);
  }

  async function build(job) {
    const {track,stream,controller:{signal}}=job;
    const key=await fingerprint(track,stream);
    check(signal);
    let bins=await cached(key).catch(()=>null);
    check(signal);
    if (!bins) {
      const duration=Player.audio.duration || track.duration;
      if (!Number.isFinite(duration) || duration<=0 || duration>900) throw Error('Длинная запись');
      const bytes=await sourceBytes(stream.url,signal);
      check(signal);
      const audio=await new OfflineAudioContext(1,1,8000).decodeAudioData(bytes);
      check(signal);
      if (!audio.length || Math.abs(audio.duration-duration)>Math.max(1,duration*.015)) throw Error('Неполная запись');
      bins=await envelope(audio,signal);
      check(signal);
      void persist(key,bins).catch(()=>{});
    }
    memory.set(key,bins);
    if (memory.size>48) memory.delete(memory.keys().next().value);
    return bins;
  }
  function stop(){
    clearTimeout(timer);
    active?.controller.abort();
    active=null;
  }
  function request(refresh) {
    const stream=Player.stream, track=Player.current;
    if (!stream?.url || !track) {stop();return null;}
    if (active?.stream===stream && active.track===track) return active;
    stop();
    const saved=ready.get(stream);
    if (saved?.track===track) return active=saved;
    const job=active={stream,track,id:++serial,controller:new AbortController(),status:'loading'};
    timer=setTimeout(async()=>{
      if(active!==job)return;
      try{
        job.bins=await build(job);
        job.status='ready';
        if(active===job)ready.set(stream,job);
      }catch{job.status='unavailable';}
      if(active===job && stream===Player.stream && track===Player.current)refresh();
    },stream.url.startsWith('blob:')?40:850);
    return job;
  }
  return {request,stop,sourceBytes,fingerprint};
})();
