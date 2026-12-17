// 44,1 кГц → 16 кГц. Блоки перекрываются на 1,95 секунды.
// Переход с нулевой производной по краям, суммарный вес везде равен единице.
const N=343980,S=124800,step=N*3/4,hop=S*3/4,fade=S-hop;
export async function separate(buf,signal,show){
  const count=Math.ceil(Math.max(0,buf.length-N)/step)+1;
  const length=Math.round(buf.length*160/441);
  const channels=Array.from({length:6},()=>new Float32Array(length));
  const blend=Float32Array.from({length:fade},(_,i)=>.5-.5*Math.cos(Math.PI*i/fade));
  const pcm=new Float32Array(N*2+1),bytes=new Uint8Array(pcm.buffer);
  let device='';
  for(let block=0;block<count;block++){
    signal.throwIfAborted();
    show(.16+.665*block/count,(device?'Разделяем партии · '+device:'Загружаем HTDemucs')+' · '+(block+1)+' / '+count);
    const start=block*step,end=Math.min(start+N,buf.length);
    pcm.fill(0);bytes[0]=+(block===count-1);
    for(let i=0;i<2;i++){
      pcm.set(buf.getChannelData(Math.min(i,buf.numberOfChannels-1)).subarray(start,end),1+i*N);
    }
    let raw;
    try{raw=await window.__TAURI__.core.invoke('resonance_demix',bytes)}
    catch(e){console.warn('HTDemucs',e);throw Error('Разделение недоступно. Повтори попытку или выбери «Быстро» в списке партий.')}
    signal.throwIfAborted();
    if(raw.byteLength!==(1+S*6)*4)throw Error('Неполный ответ модели. Выбери «Быстро».');
    device=new Uint8Array(raw,0,1)[0]?'GPU':'CPU';
    const out=new Float32Array(raw,4);
    const offset=block*hop,size=Math.min(length-offset,S);
    for(let c=0;c<6;c++){
      const target=channels[c],src=out.subarray(c*S,c*S+size);
      const n=block?Math.min(size,fade):0;
      for(let j=0;j<n;j++)target[offset+j]+=(src[j]-target[offset+j])*blend[j];
      target.set(src.subarray(n),offset+n);
    }
  }
  return {channels,device};
}
