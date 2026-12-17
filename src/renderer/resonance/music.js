// Музыкальный анализ. Моно 16 кГц, шаг 8 мс. Чистые функции для Worker и контрольных записей.
import {attackReader} from './onsets.js';
import {articulate,planMelody} from './phrasing.js';
const DT=.008, clamp=(x,a,b)=>Math.max(a,Math.min(x,b));
function quant(a,q=.5) {
  if(!a.length)return 0;
  const b=Array.from(a).sort((a,b)=>a-b);
  return b[Math.floor((b.length-1)*q)];
}
function nearest(list,t) {
  let lo=0, hi=list.length;
  while(lo<hi){const m=(lo+hi)>>1;if(list[m]<t)lo=m+1;else hi=m}
  return !lo?0:lo===list.length||t-list[lo-1]<list[lo]-t?lo-1:lo;
}
// FFT с таблицами вращений, четыре независимых огибающих атаки.
// Сравниваем со спектром предыдущего окна с допуском на вибрато.
function extract(signal, report, role=-1) {
  const size = 1024;
  const hop = 128;
  const bins = size / 2;
  const rev = new Uint16Array(size);
  for (let i = 1, j = 0; i < size; i++) {
    let bit = size >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    rev[i] = j;
  }
  const cos = new Float32Array(bins);
  const sin = new Float32Array(bins);
  const window = new Float32Array(size);
  for (let i = 0; i < bins; i++) { cos[i] = Math.cos(-2 * Math.PI * i / size); sin[i] = Math.sin(-2 * Math.PI * i / size); }
  for (let i = 0; i < size; i++) window[i] = .5 - .5 * Math.cos(2 * Math.PI * i / (size - 1));
  // Первые миллисекунды записи тоже должны получить полный контекст.
  const count = Math.ceil(signal.length / hop)+8;
  const matrix = Array.from({length: 4}, () => new Float32Array(count));
  const rms = new Float32Array(count), pitch = rms.slice(), clarity = rms.slice();
  const env = new Float32Array(bins);
  let prev = new Float32Array(bins), cur = prev.slice();
  const back=Array.from({length:4},()=>new Float32Array(bins));
  const novel=rms.slice(),bass=rms.slice(),treble=rms.slice();
  let peak = .001;
  for(let i=0; i<signal.length; i++) peak=Math.max(peak,Math.abs(signal[i]));
  const gain = 1/peak;
  const real = new Float32Array(size);
  const imag = new Float32Array(size);
  for (let frame = 0; frame < count; frame++) {
    const at = (frame-8) * hop;
    imag.fill(0);
    if(at<0||at+size>signal.length)real.fill(0);
    for(let i=Math.max(0,-at),end=Math.min(size,signal.length-at);i<end;i++)real[i]=signal[at+i]*window[i]*gain;
    for (let i = 0; i < size; i++) {
      const j = rev[i];
      if (j <= i) continue;
      let t = real[i]; real[i] = real[j]; real[j] = t;
      t = imag[i]; imag[i] = imag[j]; imag[j] = t;
    }
    for (let length = 2; length <= size; length <<= 1) {
      const half = length >> 1;
      const step = size / length;
      for (let i = 0; i < size; i += length) {
        for (let j = 0; j < half; j++) {
          const k = j * step;
          const a = i + j;
          const b = a + half;
          const tr = real[b] * cos[k] - imag[b] * sin[k];
          const ti = real[b] * sin[k] + imag[b] * cos[k];
          real[b] = real[a] - tr; imag[b] = imag[a] - ti;
          real[a] += tr; imag[a] += ti;
        }
      }
    }

    if(!(frame%1500))report(.05+.44*frame/count);
    let total=0,lead=0,bin=0,harmonics=0,added=0,bottom=0,top=0;
    // Новая энергия за 32 мс. Спектральный шум у затухающей ноты
    // может быть велик относительно своей полосы, но почти неслышим в миксе.
    const past=back[frame&3];
    for(let k=2;k<bins-1;k++){
      const m=Math.sqrt(real[k]**2+imag[k]**2);
      cur[k]=m; total+=m*m;
      if(k<11)bottom+=m*m;
      if(k>100)top+=m*m;
      const fresh=m-Math.max(past[k],.84*past[k-1],.84*past[k+1]);
      if(fresh>0)added+=fresh*fresh;
      const floor=.022+env[k]*.19;
      env[k]+=(m-env[k])*(m>env[k]?.13:.018);
      const old=Math.max(prev[k],.84*prev[k-1],.84*prev[k+1]);
      if(m>old)matrix[k<10?0:k<35?1:k<155?2:3][frame]+=Math.log1p((m-old)/(floor+old));
    }
    for(let k=role===1?2:6;k<=(role===1?18:76);k++){
      if(cur[k]<cur[k-1]||cur[k]<cur[k+1])continue;
      let h=cur[k],v=h;
      for(let j=2;j<=4;j++){
        const a=k*j;
        v+=Math.min(h,Math.max(cur[a-1],cur[a],cur[a+1]))*.65/j;
      }
      if(v>lead){lead=v;bin=k;harmonics=h}
    }
    if(bin>0){
      const frac=.5*(cur[bin-1]-cur[bin+1])/(cur[bin-1]+cur[bin+1]-2*cur[bin]||1);
      pitch[frame]=69+12*Math.log2((bin+frac)*15.625/440);
      clarity[frame]=harmonics/Math.sqrt(total+.0001);
    }
    rms[frame]=Math.sqrt(total)/444;
    novel[frame]=Math.sqrt(added)/444;
    bass[frame]=Math.sqrt(bottom)/444;treble[frame]=Math.sqrt(top)/444;
    past.set(cur);
    const tmp=prev;prev=cur;cur=tmp;
  }
  return {matrix,rms,pitch,clarity,count,peak,novel,bass,treble};
}

function transients({matrix,rms,pitch,clarity,count,novel,bass,treble},signal){
  const read=attackReader(signal);
  const level=quant(rms,.82)||1, floor=Math.max(.00028,level*.012);
  const score=new Float32Array(count), bands=[];
  for(const band of matrix){
    const norm=quant(band,.96)||1;
    const out=score.slice();out.fill(0);bands.push(out);
    // Порог конкретной полосы скользит вместе с динамикой сведения.
    let sum=0;
    for(let i=-22;i<count;i++){
      if(i+22<count)sum+=band[i+22];
      if(i>=23)sum-=band[i-23];
      if(i<1||i>=count-1)continue;
      const scale=norm*.32+sum/45;
      out[i]=Math.max(0,((band[i-1]+band[i+1])*.22+.56*band[i]-sum/45*.82)/scale);
      score[i]+=out[i]*(bands.length===4?.72:1);
    }
  }
  const ceiling=quant(score,.952)||1;
  const events=[];
  for(let i=2;i<count-4;i++){
    const x=score[i];
    if(x<ceiling*.23||x<score[i-1]||x<=score[i+1]||Math.max(rms[i],rms[i+2])<floor)continue;
    let base=0;for(let j=i-10;j<=i+10;j++)base+=score[j]||0;
    if(x<base/21*1.38)continue;
    const d=.5*(score[i-1]-score[i+1])/(score[i-1]+score[i+1]-2*x||1);
    // Окно центрировано, положительная разность спектров предшествует пику энергии.
    const {t,edge}=read((i-1.85+d)*DT);
    const loud=Math.max(rms[i+1],rms[i+2],rms[i+3],rms[i+4]);
    const fresh=Math.max(novel[i+1],novel[i+2],novel[i+3],novel[i+4]);
    const prom=fresh/(loud+floor*.2);
    if(edge<.225&&prom<.48&&Math.max(clarity[i+1],clarity[i+2],clarity[i+3])<.255)continue;
    // Вибрато и затухающая струна дают много локальных максимумов в почти
    // пустых полосах. Нужен новый тембр или измеримый рост энергии.
    if(prom<.12&&edge<.46||prom<.215&&edge<.24||prom<.035&&edge<.7)continue;
    const lowRise=Math.max(0,Math.max(bass[i+2],bass[i+3],bass[i+4])-bass[i-1]);
    const tick=Math.max(0,Math.max(treble[i+1],treble[i+2],treble[i+3])-treble[i-2]);
    const pulse=(lowRise+.82*fresh+.61*tick)/level;
    const kick=clamp((lowRise-.58*tick)/(fresh+.002),0,1);
    const snap=clamp((tick-.28*lowRise)/level,0,1.9);
    const rise=Math.max(rms[i+1],rms[i+2],rms[i+3])/(rms[i-2]+.00001);
    if(rms[i+4]<rms[i]*.34&&rms[i+1]<rms[i-1])continue;
    if(rms[i+5]<floor&&rms[i-2]>rms[i+2])continue;
    const contrast=clamp(Math.max(prom*1.72,edge*1.12),.29,1);
    const power=clamp(x/ceiling,0,3.8)*clamp(Math.sqrt(loud/level)*1.4,.28,1.3)*contrast;
    if(power<.68&&rise<1.14&&Math.max(bands[2][i],bands[3][i])<.64)continue;
    const prev=events.at(-1);
    if(prev&&t-prev.t<.066){if(prev.power>=power)continue;events.pop()}
    let low=bands[0][i], mid=bands[1][i], bright=bands[2][i], high=bands[3][i];
    const tone=quant(pitch.subarray(i+2,i+9));
    let end=i+2, loss=0, stable=0;
    while(end<count&&end<i+548){
      if(Math.abs(pitch[end]-tone)>1.05||clarity[end]<.235||rms[end]<floor)loss++;
      else {loss=0;stable++}
      if(loss>=5)break;
      end++;
    }
    // Хай-хэт поверх старой ноты не начинает новое удержание.
    const sustained=tone&&Math.abs(tone-pitch[i-2])<.84&&clarity[i-2]>.23&&rise<1.38;
    const hold=!sustained&&stable>.72*(end-i)&&stable>=32?Math.max(0,(end-loss-4)*DT-t):0;
    let kind=low>Math.max(mid*.78,bright*.68,high*.8)?0:high>Math.max(bright*1.14,mid*1.4)?3:mid>bright*.97?1:2;
    if(hold>.3&&kind!==0)kind=1;
    events.push({t,power,tone,hold,kind,edge,pulse,kick,snap,low:low/(.1+x),air:high/(.1+x)});
  }
  return {events,level};
}

function locate(e,beats){
  const ix=nearest(beats,e.t),delta=e.t-beats[ix];
  const step=(delta<0?beats[ix]-beats[ix-1]:beats[ix+1]-beats[ix])||beats[ix+1]-beats[ix]||beats[ix]-beats[ix-1];
  e.pos=ix+delta/step;e.ix=ix;e.step=step;e.grid=Math.abs(delta/step);
}

// Темпограмма с окном 9 секунд. Ищем непрерывный путь по гипотезам периода,
// затем отдельно оптимизируем позиции долей. Паузы влияют на сетку, но не порождают нот.
function meter(events,duration) {
  const N=Math.ceil(duration/DT), signal=new Float32Array(N), backbeat=new Float32Array(N);
  for(const a of events){
    const c=Math.round(a.t/DT);
    const impact=clamp(Math.sqrt(a.pulse??1),.29,1.6);
    const w=Math.min(3.2,a.power)**.78*(1+.58*a.low)*(.41+.59*impact);
    for(let j=-4;j<=4;j++)if(c+j>=0&&c+j<N){
      const shape=Math.exp(-j*j/5);
      signal[c+j]+=w*shape;
      backbeat[c+j]+=Math.sqrt(w)*(a.snap||0)*shape;
    }
  }
  const stride=250, paths=[], lo=34,hi=130, K=hi+1;
  let costs=new Float64Array(K);
  for(let c=0;c<N;c+=stride){
    const begin=Math.max(0,c-560),end=Math.min(N,c+560), corr=new Float32Array(K*4+2);
    let norm=.01,bright=.36;
    for(let i=begin;i<end;i++){norm+=signal[i]**2;bright+=backbeat[i]**2}
    for(let lag=lo>>1;lag<=hi*4;lag++){
      let total=0;
      for(let i=begin+lag;i<end;i++)total+=signal[i]*signal[i-lag];
      corr[lag]=total/norm;
    }
    const next=new Float64Array(K),via=new Uint8Array(K);
    for(let p=lo;p<=hi;p++){
      let best=-Infinity;
      for(let q=lo;q<=hi;q++){
        const val=costs[q]-Math.min(.42,Math.abs(p-q)*.034);
        if(val>best){best=val;via[p]=q}
      }
      // Пульс на 2 и 4 долях отличает синкопу от ровной цепочки
      // триолей. Для медленных записей оставляем действительный темп.
      const prior=.91+.09*Math.exp(-((p-62)**2)/670);
      const half=corr[Math.round(p/2)],double=corr[2*p];
      // Высокий темп рядом с границей кадра. На четвёртой доле
      // ошибка округления периода уже может достигать двух кадров.
      const fourth=Math.max(corr[4*p],.98*corr[4*p-1],.98*corr[4*p+1],.94*corr[4*p-2],.94*corr[4*p+2]);
      const binary=Math.min(double,fourth);
      // Сопоставляем малый барабан и хлопки между собой. Сильные
      // синкопы бочки на трёх восьмых могут иначе подменять пульс.
      let repeat=0;
      if(bright>.44)for(let i=begin+2*p;i<end;i++)repeat+=backbeat[i]*backbeat[i-2*p];
      const support=repeat/bright*Math.min(1,bright*48/norm);
      next[p]=best+prior*(corr[p]+.61*double+.29*corr[3*p]+.35*fourth+.27*binary+.18*half+.32*support-.23*Math.max(0,half-.23)*(p>76?1:0));
    }
    costs=next;paths.push(via);
  }
  let p=lo;
  for(let j=lo+1;j<=hi;j++)if(costs[j]>costs[p])p=j;
  const periods=[];
  for(let i=paths.length-1;i>=0;i--){periods[i]=p;p=paths[i][p]}
  const from=new Int32Array(N), values=new Float64Array(N);
  let stop=0;
  for(let i=0;i<N;i++){
    const step=periods[Math.min(periods.length-1,Math.round(i/stride))];
    let best=0,via=-1;
    for(let j=Math.max(0,i-Math.round(1.38*step));j<=i-Math.round(.70*step);j++){
      const v=values[j]-33*((i-j)/step-1)**2;
      if(v>best){best=v;via=j}
    }
    values[i]=best+signal[i]+.024;
    from[i]=via;
    if(values[i]>values[stop])stop=i;
  }
  const beats=[];
  for(let i=stop;i>=0;i=from[i])beats.push(i*DT);
  beats.reverse();
  if(beats.length<2)beats.push(beats[0]+.5);
  const weight=new Float32Array(beats.length);
  for(const e of events){
    locate(e,beats);
    if(e.grid<.145)weight[e.ix]+=Math.min(3,e.power)*(1+.97*e.low+2.85*(e.kick||0)**2)*clamp(Math.sqrt(e.pulse??1),.47,1.7);
  }
  const total=weight.reduce((a,b)=>a+b,0)||1;
  let strength=0,offset=0,bar=4;
  for(const n of [4,3])for(let o=0;o<n;o++){
    let sum=0;
    for(let b=o;b<beats.length;b+=n)sum+=weight[b];
    const val=sum*n/total-(n===3?.115:0);
    if(val>strength){strength=val;offset=o;bar=n}
  }
  return {beats,bar,offset,bpm:beats.length>6?Math.round(240/quant(beats.slice(4).map((b,i)=>b-beats[i]))):Math.round(60/(DT*quant(periods)))};
}

// Ищем родственные двухтактовые фразы по рисунку ударов и регистру.
// Сохраняем исходную атаку звука даже при совпадении с предыдущим припевом.
function phrases(events,grid,raw,level,duration) {
  const {beats,bar,offset}=grid, length=bar*2, chunks=[];
  const from=offset>0?offset-length:0;
  for(let b=from;b<beats.length;b+=length){
    const start=beats[b]||0,end=beats[b+length]||duration;
    const wave=raw.rms.subarray(start/DT+4,end/DT+4);
    let volume=0;for(let i=0;i<wave.length;i++)volume+=wave[i];
    chunks.push({start,end,volume:clamp(volume/Math.max(1,wave.length)/level,0,1.35),b,
      profile:new Float32Array(length*4*4),samples:[],ref:-1});
  }
  for(const e of events){
    const k=clamp(Math.floor((e.pos-from+.1)/length),0,chunks.length-1);
    const group=chunks[k];e.section=k;
    e.slot=clamp(Math.round((e.pos-group.b)*4),0,length*4-1);
    group.profile[e.slot*4+e.kind]+=Math.sqrt(e.power);
    group.samples.push(e);
  }
  const levels=chunks.map(c=>c.volume);
  const top=quant(levels,.75),bottom=quant(levels,.23);
  for(let i=0;i<chunks.length;i++){
    const c=chunks[i],prev=chunks[i-1];
    let best=.74;
    const a=c.profile;
    c.norm=Math.sqrt(a.reduce((s,x)=>s+x*x,0))||1;
    if(c.samples.length>=4)for(let j=0;j<i;j++){
      const d=chunks[j];let dot=0;
      for(let k=0;k<a.length;k++)dot+=a[k]*d.profile[k];
      const sim=dot/(c.norm*d.norm);
      if(sim>best){best=sim;c.ref=d.ref<0?j:d.ref;chunks[c.ref].repeat=true}
    }
    c.role=c.volume<.14||c.samples.length<2?'break':i===0?'intro':i===chunks.length-1?'outro':
      c.volume-prev.volume>.19?'drop':c.volume>=top?'peak':c.volume<=bottom?'soft':
      (chunks[i+1]?.volume-c.volume)>.12?'build':'verse';
  }
  return chunks.map(c=>({start:c.start,end:c.end,level:c.volume,ref:c.ref,role:c.repeat&&c.volume>=top?'peak':c.role}));
}

// Интенсивность выступления в звуковом времени, 50 отсчётов в секунду.
// Огибающая уровня, частота реальных атак и быстрый фронт. Не зависит от
// сложности, системной громкости или скорости отрисовки дорожки.
function dynamics(raw,events,duration){
  const hz=50,n=Math.ceil(duration*hz),out=new Uint8Array(n);
  const {rms}=raw,top=Math.max(.0005,quant(rms,.94));
  let fast=0,slow=0,drive=0,at=0;
  for(let i=0;i<n;i++){
    const t=i/hz;
    const j=Math.round(t/DT)+4;
    const level=clamp(Math.max(rms[j-1]||0,rms[j]||0,rms[j+1]||0)/top,0,1.3);
    fast+=((level**.74)-fast)*(level>fast?.37:.081);
    slow+=(fast-slow)*(fast>slow?.061:.043);
    drive*=.966;
    while(at<events.length&&events[at].t<=t){
      const e=events[at++];
      drive+=Math.min(.46,.13*e.power)*clamp(e.pulse??1,.21,1);
    }
    const a=clamp(.48*fast+.33*slow+.24*Math.min(1,drive),0,1);
    out[i]=Math.round(255*a*Math.min(1,fast*4.8));
  }
  return out;
}

export function analyze(signal,report=()=>{}){
  if(signal.length<16000)throw Error('Слишком короткая запись');
  const duration=signal.length/16000;
  const raw=extract(signal,report);report(.51);
  const {events,level}=transients(raw,signal);
  if(events.length<3)throw Error('Слишком мало отчётливых звуков. Попробуй другую запись.');
  report(.70);
  const grid=meter(events,duration);
  report(.88);
  const sections=phrases(events,grid,raw,level,duration);
  // Огибающие сцены по тем же частотным полосам, что у нот. По 50 значений в секунду.
  const light=new Uint8Array(Math.ceil(duration*50)*4);
  raw.matrix.forEach((v,b)=>{
    const max=quant(v,.97)||1;
    let follow=0;
    for(let i=0;i<light.length/4;i++){
      const j=Math.round(i*2.5)+2;
      const peak=Math.max(v[j]||0,v[j+1]||0,v[j+2]||0);
      follow=Math.max(follow*.83,Math.min(1,peak/max));
      light[i*4+b]=Math.round(255*follow);
    }
  });
  return {...grid,events,sections,duration,light,energy:dynamics(raw,events,duration)};
}


export const difficulties=[
  {name:'Легко',lanes:4,gap:.314,threshold:.64,cap:2.05},
  {name:'Норма',lanes:4,gap:.192,threshold:.46,cap:3.40},
  {name:'Сложно',lanes:4,gap:.129,threshold:.31,cap:5.25},
  {name:'Эксперт',lanes:5,gap:.093,threshold:.20,cap:7.25}
];

// Выбор комбинаций с максимальной суммарной музыкальной значимостью
// при ограничении интервала. Сильная атака может вытеснить более ранний шум.
function select(candidates,gap) {
  const sums=new Float64Array(candidates.length+1),prev=new Int32Array(candidates.length);
  for(let i=0,left=0;i<candidates.length;i++){
    const a=candidates[i];
    while(left<i&&candidates[left].t<=a.t-gap)left++;
    prev[i]=left;
    sums[i+1]=Math.max(sums[i],sums[left]+a.value**1.55);
  }
  const picked=[];
  for(let i=candidates.length;i>0;){
    if(sums[i]===sums[i-1]){i--;continue}
    picked.push(candidates[i-1]);i=prev[i-1];
  }
  return picked.reverse();
}
export function compose(data,level=1,part=-1){
  const cfg=difficulties[level],{lanes,gap}=cfg;
  const {beats,bar,offset,sections,duration,bpm,light}=data;
  const events=part>=0&&data.parts?data.parts[part]:data.events;
  const centre=quant(events.filter(e=>e.tone>0).map(e=>e.tone))||60;
  const centres=data.parts?.map(list=>quant(list.filter(e=>e.tone>0).map(e=>e.tone))||centre);
  const groups=sections.map(()=>[]);
  for(const a of events){
    if(a.t<0||a.t>duration-.085)continue;
    const g=groups[a.section];g.push(a);
  }
  let candidates=[];
  for(let ix=0;ix<groups.length;ix++){
    const group=groups[ix],part=sections[ix];
    const ref=quant(group.map(a=>a.power),.78)||1;
    const accents=[];
    const dynamicFloor=Math.min(1.05,quant(group.map(a=>a.power),.92)*.26);
    for(const a of group){
      const on=a.grid<.105,half=a.grid>.41,quarter=Math.abs(a.grid-.25)<.08;
      const percussion=a.role===0&&a.audible>1||a.role==null&&a.power>1.3&&a.pulse>1.23;
      const focus=percussion?.34:0;
      const weight=on?1.18:half?[.55,1,.97,1][level]:quarter?[.30,.64,.99,1][level]:[.25,.57,.79,.92][level];
      const strength=clamp(a.power/Math.max(.49,ref),.05,2);
      const down=on&&((a.ix-offset)%bar===0);
      // Не терять слышимую синкопу из-за более тихой ноты на сетке.
      const value=Math.max(weight,percussion&&level>0?.94:0)*(strength*.74+Math.min(1.75,a.power)*.23)+focus+
        (down?.29:on?.12:0)+(a.hold>.32?.29:0)+(a.kind===0?.105:0);
      if(value>cfg.threshold&&a.power>.105&&(a.power>=dynamicFloor||a.power>=.57&&on))accents.push({...a,value,down});
    }
    candidates.push(...accents);
  }
  candidates.sort((a,b)=>a.t-b.t);
  // Сначала разрешаем конфликты. Иначе несколько партий одного удара
  // расходуют лимит фразы и оставляют пустоты в её второй половине.
  const spaced=select(candidates,gap),notes=[];
  const selected=sections.map(()=>[]);
  for(const a of spaced)selected[a.section].push(a);
  const picked=[];
  for(let ix=0;ix<sections.length;ix++){
    const section=sections[ix],accents=selected[ix];
    const max=Math.max(1,Math.ceil((section.end-section.start)*cfg.cap));
    if(accents.length>max){
      const ordered=accents.map((a,i)=>{
        const room=Math.min(a.t-(accents[i-1]?.t??-1),(accents[i+1]?.t??Infinity)-a.t);
        return {a,rank:a.value+Math.min(.23,room*.42)};
      }).sort((a,b)=>b.rank-a.rank);
      for(let j=0;j<max;j++)picked.push(ordered[j].a);
    }else picked.push(...accents);
  }
  picked.sort((a,b)=>a.t-b.t);
  const melody=data.parts?planMelody(picked,lanes,level):new Map();
  const motifs=sections.map(()=>new Map()), recent=new Array(lanes).fill(-10);
  let prev=null, lastChord=-10,run=0;
  // Нагрузка затухает в музыкальном времени. В плотной фразе работаем обеими
  // руками, но при выборе нового регистра сохраняем характер исходного звука.
  const effort=new Float32Array(lanes);
  let effortTime=0;
  const saturate=k=>Math.min(1.25,effort[k]*.29);
  for(let i=0;i<picked.length;i++){
    const a=picked[i],ns=picked[i+1], part=sections[a.section];
    const decay=Math.exp(-(a.t-effortTime)/6);
    for(let k=0;k<lanes;k++)effort[k]*=decay;
    effortTime=a.t;
    const sig=(a.role??0)*256+a.slot*4+a.kind;
    const remembered=motifs[part.ref]?.get(sig);
    const tonal=a.role!==0&&(a.hold>.24||a.kind===1&&a.tone>0);
    const middle=centres?.[a.role]??centre;
    const ideal=tonal?clamp(Math.round((a.tone-middle)/4+(lanes-1)*.5),0,lanes-1):
      a.kind===0?0:a.kind===3?lanes-1:lanes-2;
    let lane=0,best=Infinity;
    for(let k=0;k<lanes;k++){
      const delta=a.t-recent[k],jump=prev?Math.abs(prev.lane-k):0;
      const direction=prev&&tonal&&prev.tonal&&prev.role===a.role?Math.sign(a.tone-prev.tone):0;
      let cost=Math.abs(k-ideal)*.66+(k===remembered?-3.2:0)+saturate(k);
      if(melody.get(a)===k)cost-=4.2;
      const hand=k<lanes/2;
      if(prev&&hand===(prev.lane<lanes/2)&&a.t-prev.t<.265)cost+=.43;
      if(prev&&k===prev.lane&&a.t-prev.t<1.1)cost+=run>=3?9:run>=2?1.26:.29;
      // При совпадении акцентов ведущую долю оставляем в прежнем регистре.
      if(a.down&&k===ideal)cost-=.38;
      if(delta>3.5&&i>lanes&&effort[k]<.85)cost-=.54;
      if(delta<[.35,.265,.206,.158][level])cost+=12;
      if(data.parts&&prev&&tonal&&prev.tonal&&a.role===prev.role&&a.t-prev.t<.93){
        // Сохраняем направление мелодии и повтор одной ноты в том же регистре.
        if(Math.abs(a.tone-prev.tone)<.8&&run<2&&k===prev.lane)cost-=1.03;
        else if(direction&&Math.sign(k-prev.lane)!==direction)cost+=.82;
      }
      if(prev&&a.t-prev.t<.33){
        if(!jump)cost+=.88;
        if(jump===lanes-1)cost+=.36;
        if(direction&&Math.sign(k-prev.lane)!==direction)cost+=.88;
      }
      if(delta<1.6)cost+=(1.6-delta)*.24;
      if(cost<best){best=cost;lane=k}
    }
    motifs[a.section].set(sig,lane);
    const nextGap=(ns?.t??duration)-a.t;
    let sustain=Math.min(a.hold,duration-a.t-.09,level<2?nextGap-.1:a.role===3?6:2.8);
    if(sustain<.31)sustain=0;
    const note={t:a.t,lane,role:a.role,hold:sustain,strength:Math.min(1,a.value*.61),accent:a.down,section:a.section};
    if(sustain&&a.contour)note.contour=a.contour;
    run=prev&&prev.lane===lane&&a.t-prev.t<1.1?run+1:1;
    notes.push(note);recent[lane]=a.t;prev={...a,lane,tonal};
    effort[lane]+=1+sustain*.65;
    if(level>1&&(!data.parts||a.pair!=null||a.harmony)&&!sustain&&a.t-lastChord>(level===2?1.25:.72)&&a.value>1.31&&
      (a.down||a.harmony&&a.grid<.092||a.low>.17&&a.air>.12)&&nextGap>.15){
      let k=-1,min=Infinity;
      for(let j=0;j<lanes;j++){
        if(a.t-recent[j]<=.27||Math.abs(j-lane)<2||(lane<lanes/2)===(j<lanes/2))continue;
        const cost=effort[j]+.3*Math.abs(j-(lanes-1-lane))+(a.harmony&&Math.sign(j-lane)!==Math.sign(a.harmony-a.tone)?2:0);
        if(cost<min){k=j;min=cost}
      }
      if(k>=0){
        note.chord=true;notes.push({...note,lane:k,role:a.pair??a.role});recent[k]=a.t;lastChord=a.t;effort[k]++;
      }
    }
  }
  // Нельзя потребовать повторного нажатия занятой клавиши или трёх пальцев одновременно.
  const next=Array(lanes).fill(duration);
  for(let i=notes.length-1;i>=0;i--){
    const n=notes[i];
    n.hold=Math.min(n.hold,next[n.lane]-n.t-.125);
    if(n.hold>0)for(let j=i+1;j<notes.length&&notes[j].t<n.t+n.hold+.06;j++){
      if(notes[j].hold>=.31||notes[j].chord){n.hold=notes[j].t-n.t-.105;break}
    }
    if(n.hold<.31)n.hold=0;
    next[n.lane]=n.t;
  }
  return {notes,level,lanes,beats,bar,offset,sections,duration,bpm,light,energy:data.energy,part,parts:data.parts,events:data.events};
}

// Индексы соответствуют каналам HTDemucs 6s. Общая сетка определяет
// фразы и важность акцентов. Сами времена берём из исходных атак.
export const instruments=['Ударные','Бас','Остальные','Вокал','Гитара','Фортепиано'];
function legato(raw,events){
  // Смена устойчивой высоты без удара (вокал или связная басовая линия).
  // Требуем устойчивых участков с обеих сторон, чтобы не размечать вибрато.
  const {pitch,clarity,count}=raw;
  const times=events.map(e=>e.t);
  for(let i=14;i<count-18;i+=2){
    if(clarity[i+6]<.34||clarity[i-8]<.29||!pitch[i+7])continue;
    const tone=pitch[i+7],prev=pitch[i-7],diff=Math.abs(tone-prev);
    if(diff<1.6||diff>11.8)continue;
    let a=0,b=0;
    for(let j=2;j<=13;j++){
      if(Math.abs(pitch[i-j]-prev)<.68&&clarity[i-j]>.26)a++;
      if(Math.abs(pitch[i+j]-tone)<.68&&clarity[i+j]>.26)b++;
    }
    if(a<10||b<10)continue;
    const t=(i-4)*DT;
    if(times.length&&Math.abs(times[nearest(times,t)]-t)<.107)continue;
    let end=i+13;
    while(end<count-1&&end<i+400&&Math.abs(pitch[end]-tone)<1.02&&clarity[end]>.22)end++;
    events.push({t,tone,hold:(end-i)*DT,power:.83,kind:1,low:0,air:0});
    i+=14;
  }
  events.sort((a,b)=>a.t-b.t);
}
// Основной тон на атаке часто тише обертонов. Для голоса, баса и гитары
// уточняем высоту по первому минимуму нормированной разности (YIN).
// Считаем только для кандидатов, после согласных и начального щелчка.
function fundamental(signal,t,bass){
  const at=Math.round((t+.018)*16000);
  const low=bass?17:5,high=bass?130:58,window=bass?172:122;
  if(at+(window+high+1)*4>=signal.length)return 0;
  const x=new Float32Array(window+high+1),values=new Float32Array(high+1);
  for(let i=0;i<x.length;i++){
    const j=at+4*i;
    x[i]=signal[j]+signal[j+1]+signal[j+2]+signal[j+3];
  }
  let sum=1e-10;
  for(let lag=1;lag<=high;lag++){
    let diff=0;
    for(let i=0;i<window;i++)diff+=(x[i]-x[i+lag])**2;
    sum+=diff;
    values[lag]=diff*lag/sum;
    const k=lag-1;
    if(k<low||values[k]>.18||values[k]>=values[k-1]||values[k]>values[lag])continue;
    const shift=.5*(values[k-1]-values[lag])/(values[k-1]+values[lag]-2*values[k]||1);
    return 69+12*Math.log2(4000/(k+shift)/440);
  }
  return 0;
}
function detectPart(signal,role,mix,report){
  const raw=extract(signal,report,role),{rms,peak}=raw;
  const events=articulate(signal,transients(raw,signal).events,raw,role);
  if(role===1||role===4)legato(raw,events);
  const floor=Math.max(.00038,mix.peak*.0021,peak*.003);
  const accepted=[];
  for(const e of events){
    const j=Math.round(e.t/DT)+4;
    let energy=0,all=0;
    for(let i=Math.max(0,j);i<Math.min(j+10,rms.length);i++){
      energy+=rms[i]**2;all+=mix.rms[i]**2;
    }
    const vol=peak*Math.sqrt(energy/10);
    const share=vol/(.0001+mix.peak*Math.sqrt(all/10));
    // Не усиливать шум разделения, когда инструмента в записи нет.
    if(vol<floor||share<[.058,.083,.12,.112,.14,.18][role])continue;
    const prominent=clamp(Math.sqrt(share)*1.5,.36,1.27);
    e.power*=prominent;
    // Значимость инструмента зависит от его слышимости в исходной записи.
    if(e.pulse!=null)e.pulse=clamp(e.pulse,.025,3.1)*clamp(share*1.5,.18,1.1);
    if(e.power<.29||e.power<.56&&share<.23)continue;
    if(role===1||role===4){
      const f0=fundamental(signal,e.t,role===1);
      if(f0)e.tone=f0;

    }
    if(role===3&&share<.20&&e.power<.91&&!e.hold&&!(e.confidence>.53))continue;
    e.role=role;
    if(role===0)e.hold=0;
    else if(e.tone>0)e.kind=1;
    if(role===1)e.low=Math.max(.32,e.low);
    if(role===3||role===4)e.low*=.17;
    const prev=accepted.at(-1);
    if(prev&&prev.hold>0)prev.hold=Math.max(0,Math.min(prev.hold,e.t-prev.t-.036));
    accepted.push(e);
  }
  // Случайные остатки чужой партии не должны заполнять инструментальные паузы.
  if(role===3||role===5)return accepted.filter((e,i)=>
    e.hold>.33||e.confidence>.55||e.power>1.3||e.t-accepted[i-1]?.t<.62||accepted[i+1]?.t-e.t<.62);
  return accepted;
}

function nearestSection(sections,t){
  let l=0,r=sections.length;
  while(l<r){const i=(l+r)>>1;if(sections[i].end<=t)l=i+1;else r=i}
  return l;
}

export function analyzeParts(channels,report=()=>{},original=null){
  if(channels.length!==6||channels[0].length<16000)throw Error('Слишком короткая запись');
  const source=original?.length===channels[0].length;
  const signal=source?original:new Float32Array(channels[0].length);
  if(!source)for(const c of channels)for(let i=0;i<c.length;i++)signal[i]+=c[i];
  const duration=signal.length/16000;
  const mix=extract(signal,p=>report(.18*p));
  const audible=transients(mix,signal);
  const reference=audible.events,positions=reference.map(e=>e.t);
  const parts=channels.map((c,r)=>{
    report(.10+r*.13);
    return detectPart(c,r,mix,p=>report(.10+r*.13+.13*p));
  });
  const all=parts.flat().sort((a,b)=>a.t-b.t);
  if(all.length<3)throw Error('Слишком мало отчётливых звуков. Попробуй другую запись.');
  report(.89);
  // Оцениваем пульс по записи, которая действительно играет. Несколько
  // стемов одного акцента не должны перевешивать другой удар. Уточняем
  // близкие атаки по миксу, сохраняя сдвиг баса и живую фразировку вокала.
  const anchors=reference.map(e=>({...e}));
  for(const e of all){
    const ix=nearest(positions,e.t),hit=reference[ix];
    const dt=hit?Math.abs(hit.t-e.t):Infinity;
    if(dt<.041){
      const f=anchors[ix];
      if(e.role===0&&e.power>.76&&dt<.027){
        f.power*=1.24;f.low=Math.max(f.low,e.low);
      }
      if(dt<(e.role===0?.025:e.role===3?.013:.017)&&hit.edge>.48&&hit.power>.52){
        const d=e.t-hit.t;
        e.t=hit.t;
        if(e.hold)e.hold=Math.max(0,e.hold+d);
      }
      e.audible=clamp(.65*hit.power+.22*hit.pulse,.22,1.7);
    }else if(e.role===0&&e.power>1.3&&e.edge>.59||!reference.length){
      anchors.push({...e,power:e.power*.59});
    }
  }
  all.sort((a,b)=>a.t-b.t);
  const grid=meter(anchors,duration);
  for(const e of all)locate(e,grid.beats);
  const sections=phrases(all,grid,mix,quant(mix.rms,.82)||1,duration);
  const groups=sections.map(()=>[]);
  for(const e of all)groups[e.section].push(e);
  const events=[];
  let lead=-1;
  for(let j=0;j<groups.length;j++){
    // На два такта выбираем ведущую партию и поддерживаем её ритм-секцией.
    // Бонус предыдущей партии и повторов сглаживает смену инструментов.
    const group=groups[j],section=sections[j];
    const salience=parts.map((_,role)=>{
      const notes=group.filter(e=>e.role===role);
      let energy=0;
      for(const e of notes)energy+=Math.min(2.4,e.power)+(e.hold>.28?.82:0);
      return energy/Math.sqrt(4+notes.length)*[.58,.81,.76,1.21,1.08,1.04][role]*
        (lead===role?1.19:1)*(sections[section.ref]?.lead===role?1.21:1);
    });
    section.lead=lead=salience.indexOf(Math.max(...salience));
    for(let i=0;i<group.length;){
      const first=group[i],bundle=[];
      do{
        const e=group[i++];
        const audible=e.audible??(e.role===3&&e.confidence>.54?.84:.40);
        const drum=e.role===0&&audible>.72;
        const factor=(e.role===lead?1.12:drum?(e.grid<.11?1.21:1.04):e.role===1?.74:.55)*(.48+.52*audible);
        bundle.push({...e,power:e.power*factor});
      }while(i<group.length&&group[i].t-first.t<.049);
      bundle.sort((a,b)=>b.power-a.power);
      // У совпавших барабана и мелодии оставляем отдельную партию
      // неизменной, в ансамбле берём момент отчётливого удара.
      const [a,b]=bundle;
      const drum=bundle.find(e=>e.role===0&&e.audible>1&&e.power>a.power*.29);
      if(drum&&drum!==a&&Math.abs(drum.t-a.t)<.036){
        if(a.hold)a.hold=Math.max(0,a.hold+a.t-drum.t);
        a.t=drum.t;
        locate(a,grid.beats);
      }
      if(a.audible==null&&!a.confidence&&a.power<.64&&!a.hold)continue;
      if(b&&b.power>.64&&b.power>a.power*.36&&Math.abs(b.t-a.t)<.032){
        a.pair=b.role;a.power+=.32*b.power;
      }
      if(a.power>.36)events.push(a);
    }
  }
  // Модель иногда теряет отдельный отчётливый удар, например в начале
  // блока. Только ансамбль может восстановить его из исходного микса.
  const byTime=events.map(e=>e.t);
  for(const hit of reference){
    if(hit.power<.93||hit.edge<.53||hit.pulse<.12||Math.abs(byTime[nearest(byTime,hit.t)]-hit.t)<.075)continue;
    locate(hit,grid.beats);
    const section=clamp(nearestSection(sections,hit.t),0,sections.length-1);
    const slot=Math.max(0,Math.round((hit.pos-nearest(grid.beats,sections[section].start))*4));
    events.push({...hit,section,slot,power:hit.power*1.12,role:hit.kind===0||hit.kind===3?0:2,hold:0});
  }
  events.sort((a,b)=>a.t-b.t);
  report(.96);
  // Освещение следует за настоящими партиями даже при игре соло.
  const light=new Uint8Array(Math.ceil(duration*50)*4);
  for(let k=0;k<4;k++){
    const band=[1,3,0,2][k],env=[];
    for(let i=0;i<light.length/4;i++){
      let total=0;
      for(let j=i*320;j<Math.min(i*320+320,signal.length);j+=4)
        total+=channels[band][j]**2+(k===3?channels[4][j]**2+channels[5][j]**2:0);
      env.push(Math.sqrt(total/80));
    }
    const scale=Math.max(quant(env,.95),mix.peak*.035,.001);
    let z=0;
    for(let i=0;i<env.length;i++){
      z=Math.max(z*.84,Math.min(1,env[i]/scale));
      light[i*4+k]=Math.round(255*z);
    }
  }
  return {...grid,events,parts,sections,duration,light,energy:dynamics(mix,reference,duration)};
}
