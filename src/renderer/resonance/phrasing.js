import {singing} from './singing.js';
// Для партий с мелодией отдельно оцениваем звуковысотный контур.
// Так аппликатура повторяет движение руки и не меняет регистр из-за
// оставшегося педального звука или гласной с сильным вторым обертоном.
const median=v=>v.sort((a,b)=>a-b)[v.length>>1]||0;
const clamp=(x,a,b)=>Math.max(a,Math.min(x,b));
const clock=16000;
const hamm=Float32Array.from({length:1536},(_,i)=>.5-.5*Math.cos(Math.PI*2*i/1535));
const coef=Float64Array.from({length:111},(_,n)=>2*Math.cos(Math.PI*2*440*2**((n-69)/12)/clock));

// Сравниваем амплитуду клавиш до и после удара. Уменьшаем вклад
// гармоник одной струны при поиске второго голоса аккорда.
function keyboard(signal,e){
  const pos=Math.round(e.t*clock);
  const a=new Float32Array(hamm.length),b=a.slice();
  for(let i=0;i<a.length;i++){
    a[i]=(signal[pos+i-1510]||0)*hamm[i];
    b[i]=(signal[pos+i-70]||0)*hamm[i];
  }
  const novelty=new Float32Array(112);
  for(let n=28;n<=106;n++){
    let p=0,q=0,r=0,s=0;
    const c=coef[n];
    for(let i=0;i<a.length;i++){
      const u=a[i]+p*c-q,v=b[i]+r*c-s;
      q=p;p=u;s=r;r=v;
    }
    const before=Math.sqrt(p*p+q*q-c*p*q),after=Math.sqrt(r*r+s*s-c*r*s);
    novelty[n]=Math.max(0,after-.92*before);
  }
  let first=0,alt=0;
  const score=new Float32Array(110);
  for(let k=29;k<=97;k++){
    const v=novelty[k];if(!v||v<novelty[k-1]||v<novelty[k+1])continue;
    const harmonic=(oct)=>Math.min(v,novelty[k+oct]||0);
    score[k]=v+.48*harmonic(12)+.36*harmonic(19)+.2*harmonic(24);
    if(score[k]>score[first])first=k;
  }
  if(!first)return;
  for(let k=31;k<=95;k++){
    const diff=Math.abs(k-first);
    if(diff<4||[12,19,24,28,31,36].includes(diff))continue;
    if(score[k]>score[alt])alt=k;
  }
  e.tone=first;
  if(alt&&score[alt]>score[first]*.54&&e.power>1.24)e.harmony=alt;
  // Атака клавиши уже уточнена по волне. Сдвиг на целый кадр её опережал.
  if(e.hold&&e.harmony)e.hold=0;
}

export function articulate(signal,events,raw,role){
  if(role===3)return singing(signal,events);
  if(role===5)for(const e of events)keyboard(signal,e);
  return events;
}

// Планируем аппликатуру фразы целиком. Стоимость перехода учитывает
// следующий интервал, чтобы восходящая линия не застревала у края поля.
export function planMelody(notes,lanes,level){
  const result=new Map();
  for(let begin=0;begin<notes.length;){
    const role=notes[begin].role;
    if(![1,3,4,5].includes(role)||!notes[begin].tone){begin++;continue}
    let end=begin+1;
    while(end<notes.length&&notes[end].role===role&&notes[end].tone&&notes[end].t-notes[end-1].t<1.18)end++;
    if(end-begin<2){begin=end;continue}
    const path=[],minGap=[.35,.265,.206,.158][level];
    let costs=new Float32Array(lanes);
    for(let i=begin;i<end;i++){
      const a=notes[i],prev=notes[i-1];
      const tones=notes.slice(Math.max(begin,i-5),Math.min(end,i+6)).map(n=>n.tone);
      const target=clamp((lanes-1)*.5+(a.tone-median(tones))/(role===5?5:3),0,lanes-1);
      const parents=new Uint8Array(lanes),next=new Float32Array(lanes);
      path.push(parents);
      for(let k=0;k<lanes;k++){
        let best=Infinity;
        for(let l=0;l<lanes;l++){
          let cost=costs[l]+Math.abs(target-k)*.49;
          if(i>begin){
            const step=k-l,diff=a.tone-prev.tone,dt=a.t-prev.t;
            const jump=Math.abs(step);
            if(!step&&dt<minGap)cost+=25;
            if(Math.abs(diff)<.76)cost+=jump*.95;
            else{
              if(Math.sign(diff)!==Math.sign(step))cost+=!step?1.54:2.52;
              cost+=Math.abs(jump-clamp(Math.abs(diff)/4,1,lanes-1))*.39;
            }
            if(dt<.22&&jump===lanes-1)cost+=.93;
          }
          if(cost<best){best=cost;parents[k]=l}
        }
        next[k]=best;
      }
      costs=next;
    }
    let lane=costs.indexOf(Math.min(...costs));
    for(let i=end-1;i>=begin;i--){result.set(notes[i],lane);lane=path[i-begin][lane]}
    begin=end;
  }
  return result;
}


