// Плеер в WebView может выдавать одну позицию два-три кадра подряд.
// Фаза движется по высокоточному времени кадра. Звуковая позиция управляет
// только плавной коррекцией. Резкий переход разрешён при перемотке или потере данных.
export class MusicClock {
  reset(){
    this.anchor=undefined;
    this.lastChange=this.lastMedia=undefined;
    this.locked=false;
  }
  constructor(){this.reset()}
  sample(frame,observed,media,latency,rate=1,stalled=false){
    const target=media+((frame-observed)*.001-latency)*rate;
    const dt=(frame-this.anchor)*.001;
    const predicted=this.phase+dt*rate;
    const err=target-predicted;
    if(this.lastMedia!==media){this.lastChange=observed;this.lastMedia=media}
    const stop=stalled||observed-this.lastChange>85;
    if(!this.locked||dt<0||dt>.25||Math.abs(err)>.105){
      this.phase=target;this.bias=0;
    }else if(!stop){
      this.bias+=(err-this.bias)*Math.min(1,dt*12);
      this.phase=predicted+Math.min(dt*.066,Math.max(-dt*.066,this.bias*dt*4.5));
    }
    this.locked=!stop;
    this.rate=rate;
    this.anchor=frame;
    return this.phase;
  }
  at(ms,raw){
    if(!this.locked||this.anchor==null||Math.abs(ms-this.anchor)>100)return raw;
    return this.phase+(ms-this.anchor)*.001*this.rate;
  }
}

// Во время загрузки модели или смены устройства WebView2 может временно
// сообщать другую глубину звукового буфера. Измеряем и во время отсчёта.
// Один выброс не двигает дорожку. Стабильный сдвиг на старте исправляется сразу.
export class OutputLag {
  reset(value,ms){
    this.history=[value];this.sampled=ms;this.value=value;
    return value;
  }
  sample(ms,read,warmup){
    const elapsed=ms-this.sampled;
    if(elapsed<(warmup?28:70))return this.value;
    this.sampled=ms;
    const value=read();
    if(!(value>=0&&value<=.5))return this.value;
    this.history.push(value);
    if(this.history.length>5)this.history.shift();
    const sorted=this.history.slice().sort((a,b)=>a-b);
    const target=sorted[sorted.length>>1];
    const delta=target-this.value;
    const step=Math.min(elapsed,115)*(Math.abs(delta)>.02?.00009:.000015);
    this.value+=warmup?delta:Math.max(-step,Math.min(step,delta));
    return this.value;
  }
}

// В WebView2 измерено 6 мс предварительной буферизации на каждую активную
// ступень DynamicsCompressor. getOutputTimestamp отражает только устройство.
// Обходим отключённые узлы той же маской маршрута, что и в AudioFX.apply.
export function effectDelay(fx){
  const route=fx?.ready?fx._audioRoute|0:0;
  return ((route&1)+((route>>1)&1))*.006;
}
export function tapEstimate(points){
  const median=v=>{v.sort((a,b)=>a-b);return (v[v.length>>1]+v[(v.length-1)>>1])*.5};
  const taps=Array.from(points).filter(Number.isFinite);
  if(taps.length<5)return null;
  const mid=median(taps),spread=median(taps.map(x=>Math.abs(x-mid)));
  const clean=taps.filter(x=>Math.abs(x-mid)<=Math.max(31,spread*2.7));
  if(spread>42||clean.length<Math.max(5,Math.ceil(taps.length*.65)))return null;
  return Math.max(-250,Math.min(350,Math.round(median(clean))));
}

