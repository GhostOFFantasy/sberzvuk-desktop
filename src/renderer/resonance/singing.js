import {timbre} from './timbre.js';
import {weights} from './voice-model.js';
const [w1,b1,w2,b2,w3,b3]=weights.map(a=>new Float32Array(a));
function layer(x,off,width,w,b,dest){
  for(let i=0,j=0;i<b.length;i++){
    let sum=b[i];
    for(let k=off;k<off+width;k++)sum+=x[k]*w[j++];
    dest[i]=Math.tanh(sum);
  }
}
export function predict(frame){
  const {length,features,stride}=frame;
  const x=new Float32Array(b1.length),h=new Float32Array(b2.length);
  const out=new Float32Array(length);
  for(let i=0;i<length;i++){
    if(frame.level[i]<frame.ref-6&&!(frame.quality[i+5]>.5))continue;
    layer(features,i*stride,stride,w1,b1,x);
    layer(x,0,x.length,w2,b2,h);
    let v=b3[0];
    for(let j=0;j<h.length;j++)v+=h[j]*w3[j];
    out[i]=1/(1+Math.exp(-v));
  }
  return out;
}
export function peaks(frame){
  const probs=predict(frame),p=probs.slice(),out=[];
  for(let i=2;i<p.length-2;i++)p[i]=(probs[i-2]+2*probs[i-1]+3*probs[i]+2*probs[i+1]+probs[i+2])/9;
  for(let i=2;i<p.length-3;i++){
    if(p[i]<.12)continue;
    let best=true;
    for(let j=i-11;j<=i+11;j++)if(p[j]>p[i]||p[j]===p[i]&&j<i){best=false;break}
    if(best)out.push({i,t:i*.008,confidence:p[i]});
  }
  return out;
}


// Прогноз границы не равен нажатию. В связном распеве разрешаем
// тихую ступень, в тянущейся гласной требуем более уверенную границу.
const median=a=>a.sort((a,b)=>a-b)[a.length>>1]||0;
export function singing(signal,attacks){
  const f=timbre(signal),{tone,level,length,quality,ref}=f;
  const p=peaks(f),notes=[];
  function region(a,b){
    const pitches=[];let max=-30,stability=0;
    for(let i=Math.max(a,0);i<Math.min(length,b);i++){
      max=Math.max(max,level[i]);stability+=quality[i];
      if(quality[i]>.62)pitches.push(tone[i]);
    }
    return {max,tone:median(pitches),stability:stability/(b-a)};
  }
  let a=0;
  for(let j=0;j<p.length;j++){
    const {i,t,confidence:c}=p[j],before=region(i-15,i-3),after=region(i+2,i+13);
    const dt=t-(notes.at(-1)?.t??-1);
    if(after.max<ref-4.75||dt<.094)continue;
    const inRun=dt<.39&&p[j+1]?.t-t<.39;
    const step=Math.abs((after.tone-before.tone+126)%12-6);
    const onset=before.stability<.32&&after.stability>.5;
    const valley=after.max-Math.min(...level.subarray(Math.max(0,i-3),i+3));
    const changed=before.tone&&after.tone&&step>.93;
    const needed=inRun&&(valley>.43||changed||onset)?.195:inRun?.265:changed||onset?.29:.405;
    if(c<needed||after.stability<.13&&c<.54)continue;
    while(a<attacks.length&&attacks[a].t<t-.056)a++;
    const real=attacks[a+1]&&Math.abs(attacks[a+1].t-t)<Math.abs(attacks[a].t-t)?attacks[a+1]:attacks[a];
    // Не смещать связные и тихие переходы к чужому сильному удару.
    const onsetTime=real&&Math.abs(real.t-t)<(inRun?.032:.055)&&real.power>.69&&(valley>.25||onset||real.power>1.11)?t*.23+real.t*.77:t;
    const power=.66+c*.85+Math.max(-.2,(after.max-ref)*.11)+(changed?.095:0);
    notes.push({t:onsetTime,kind:1,low:0,air:0,power,tone:after.tone,confidence:c,hold:0});
  }
  // Шёпот и речитатив без устойчивой основной частоты.
  let b=0;
  const spoken=[];
  for(const hit of attacks){
    while(b<notes.length&&notes[b].t<hit.t-.115)b++;
    if(notes[b]?.t<hit.t+.115||hit.power<1.06)continue;
    const i=Math.round(hit.t/.008);
    if(region(i-9,i+18).stability<.26&&region(i,i+11).max>ref-3.2)
      spoken.push({...hit,hold:0,tone:0,confidence:0});
  }
  notes.push(...spoken);
  notes.sort((a,b)=>a.t-b.t);
  for(let j=0;j<notes.length;j++){
    const n=notes[j];if(!n.confidence)continue;
    const i=Math.round(n.t/.008);
    const end=Math.min(length,i+752,Math.round((notes[j+1]?.t??Infinity)/.008)-1);
    let last=i,voiced=0;
    for(let k=i;k<end;k++){
      if(quality[k]>.56&&level[k]>ref-5){last=k;voiced++}
      if(k-last>12)break;
    }
    if(last-i<36||voiced<.54*(last-i))continue;
    n.hold=(last-i)*.008;
    // Высота на удержании в четвертях полутона, шаг 32 мс.
    const contour=[];
    for(let k=i;k<last;k+=4){
      const v=tone[k]&&n.tone?(tone[k]-n.tone+126)%12-6:0;
      contour.push(Math.max(-12,Math.min(12,Math.round(4*v))));
    }
    n.contour=contour;
  }
  return notes;
}


