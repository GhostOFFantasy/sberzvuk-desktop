// В хранилище только признаки и музыкальная сетка, без аудио или ссылок.
import {separate} from './demix.js';
let dbp;
export const chartKey=neural=>neural?'r9n.':'r6.';
function connect(){
  return dbp||=new Promise((resolve,reject)=>{
    const r=indexedDB.open('nova.resonance',1);
    r.onupgradeneeded=()=>r.result.createObjectStore('songs');
    r.onerror=()=>reject(r.error);r.onsuccess=()=>resolve(r.result);
  });
}
async function cache(id,result){
  const db=await connect();
  const tx=db.transaction('songs',result?'readwrite':'readonly'),store=tx.objectStore('songs');
  if(!result)return new Promise((ok,fail)=>{
    const req=store.get(id);req.onsuccess=()=>ok(req.result);req.onerror=()=>fail(req.error);
  });
  const req=store.getAllKeys();
  req.onsuccess=()=>{
    if(req.result.length>=36&&!req.result.includes(id)){
      const stale=req.result.find(k=>!String(k).startsWith(chartKey(true))&&!String(k).startsWith(chartKey(false)));
      store.delete(stale??req.result[0]);
    }
    store.put(result,id);
  };
  return new Promise((ok,fail)=>{tx.oncomplete=ok;tx.onabort=fail});
}
function run(buf,signal,show,channels){
  return new Promise((resolve,reject)=>{
    signal.throwIfAborted();
    const w=new Worker(new URL('./worker.js',import.meta.url),{type:'module'});
    function done(value,err){
      w.terminate();signal.removeEventListener('abort',cancel);
      if(err)reject(err);else resolve(value);
    }
    function cancel(){done(null,signal.reason)}
    signal.addEventListener('abort',cancel,{once:true});
    w.onerror=e=>done(null,Error(e.message||'Ошибка запуска анализатора'));
    w.onmessage=({data:{result,error,p}})=>{
      if(result||error)return done(result,error&&Error(error));
      if(channels)return show(.83+p*.17,p<.88?'Ищем атаки и мелодии в партиях':'Собираем фразы');
      show(.39+p*.61,p<.5?'Ищем атаки и высоту звука':p<.7?'Выделяем удержания':p<.88?'Следим за сменой темпа':'Сравниваем фразы');
    };
    const left=buf.getChannelData(0),right=buf.numberOfChannels>1?buf.getChannelData(1):null;
    const buffers=[left.buffer];
    if(right)buffers.push(right.buffer);
    if(channels)for(const c of channels)buffers.push(c.buffer);
    try{w.postMessage({left,right,rate:buf.sampleRate,channels},buffers)}
    catch(e){done(null,e)}
  });
}
export async function analyzeCurrent(player,signal,show,neural=true){
  const {current:t,stream:s,audio}=player;
  if(!t||!s?.url||audio.dataset.trackId!==String(t.id))throw Error('Дождись загрузки трека');
  if(audio.duration>900)throw Error('Выбери запись не длиннее 15 минут');
  const id=chartKey(neural)+await TrackWaveform.fingerprint(t,s);
  const old=await cache(id).catch(()=>null);
  signal.throwIfAborted();
  const matches=d=>!Number.isFinite(audio.duration)||Math.abs(audio.duration-d)<.35;
  if(old&&matches(old.duration))return {data:old,id,cached:true};
  const source=await TrackWaveform.sourceBytes(s.url,signal,p=>show(p*(neural?.12:.32),'Читаем трек'));
  signal.throwIfAborted();
  show(neural?.13:.34,'Декодируем звук');
  const buf=await new OfflineAudioContext(2,1,neural?44100:16000).decodeAudioData(source);
  signal.throwIfAborted();
  if(!matches(buf.duration)||buf.duration>900)throw Error('Проверь длительность и доступность записи');
  const parts=neural?await separate(buf,signal,show):null;
  const data=await run(buf,signal,show,parts?.channels);
  if(parts)data.device=parts.device;
  signal.throwIfAborted();
  void cache(id,data).catch(()=>{});
  return {data,id,cached:false};
}

// Общая с игрой сетка вокала доступна без повторного разделения записи.
export async function remembered(player,signal){
 const {current:t,stream:s,audio}=player;
 const key=chartKey(true)+await TrackWaveform.fingerprint(t,s);
 const data=await cache(key).catch(()=>null);
 signal.throwIfAborted();
 return data&&(!Number.isFinite(audio.duration)||Math.abs(data.duration-audio.duration)<.35)?data:null;
}
