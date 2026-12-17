// E2-Create Motion Bank, CC BY 4.0. Источники и изменения в motion-credit.txt.
import {bank} from './bank.js';
const clamp=x=>Math.max(0,Math.min(1,x)),mod=(x,n)=>x-n*Math.floor(x/n);
const mix=(x,y,k)=>x+(y-x)*k;
const smooth=x=>{x=clamp(x);return x*x*x*(x*(6*x-15)+10)};
const {PI,sin,cos,abs}=Math;
const N=25;
const memory=new Map();
function decoded(id){
  if(!memory.has(id)){
    const chars=atob(bank[id][4]),a=new Int16Array(chars.length/2);
    for(let i=0;i<a.length;i++)a[i]=chars.charCodeAt(2*i)|(chars.charCodeAt(2*i+1)<<8);
    memory.set(id,a);
  }
  return memory.get(id);
}
function values(id,b,out){
  const a=decoded(id),x=(b+1)*12,i=Math.floor(x),u=x-i;
  for(let j=0;j<N;j++){
    const p=i*N+j,v=a[p-N],w=a[p],y=a[p+N],z=a[p+N*2];
    out[j]=.0001*(w+.5*u*(y-v+u*(2*v-5*w+4*y-z+u*(3*(w-y)+z-v))));
  }
}
// Стоимость склейки на границе фраз с учётом направления и скорости движения.
const joints=[0,1,2,4,5,6,7,8,10,13,14,15,16,17,18,19,20,22,23];
function gap(a,b){
  let cost=0;
  for(const j of joints){
    const l=108*N+j,r=12*N+j;
    const weight=j<3||j>18?2.75:j>=13?1.26:.58;
    cost+=weight*(abs(a[l]-b[r])+.77*abs(a[l]-a[l-N]-b[r+N]+b[r]));
  }
  return cost*.000041;
}
function features(score,start,end,section){
  const env=score?.light,accents=new Float32Array(16);
  let bass=0,kick=0,voice=0,total=0,snap=0,prior=0;
  if(env){
    const a=Math.max(0,Math.floor(start*50)),stop=Math.min(Math.ceil(end*50),env.length/4);
    for(let f=a;f<stop;f++){
      const i=f*4,v=env[i+2]/255,hit=Math.max(0,v-prior);
      bass+=env[i]/255;kick+=v;voice+=env[i+1]/255;total++;
      snap+=hit;prior=v;
      const j=Math.floor(16*(f-a)/(stop-a));
      accents[j]=Math.max(accents[j],hit+.41*v);
    }
  }
  const n=total||1;
  let attacks=0,sync=0;
  for(const e of score?.events||[]){
    if(e.t>=end)break;
    if(e.t<start)continue;
    attacks++;
    if(Math.abs(e.pos-Math.round(e.pos))>.19)sync++;
  }
  const energy=section?.energy??.54;
  const pulse=clamp(snap*8/n+.5*kick/n+.18*sync/Math.max(1,attacks));
  const strength=clamp(.65*energy+.26*pulse+.075*attacks/8);
  const funk=clamp(.71*pulse+.21*energy+(section?.kind==='chorus'?.24:0));
  const heels=clamp(.81*bass/n+.27*voice/n+.14-.24*pulse);
  const flow=clamp(.86-.65*pulse-.35*bass/n+(section?.lead===4?.25:0));
  return {strength,weights:[flow,funk,heels],accents};
}

export function production(score,plan,rate){
  const beats=score?.beats||[],per=60/(score?.bpm||102),bar=score?.bar||4,offset=score?.offset||0;
  function sec(b){
    const x=b*bar/(4*rate)+offset,i=Math.floor(x);
    if(i<0)return (beats[0]||0)+x*per;
    if(i>=beats.length-1)return beats.length?beats.at(-1)+(x-beats.length+1)*per:x*per;
    return mix(beats[i],beats[i+1],x-i);
  }
  const len=score?Math.max(4,Math.ceil(Math.max(beats.length,(score.duration||0)/per)*4*rate/bar/8)+3):24;
  const tape=[],recent=[],motif=new Map();
  const seed=Math.floor((score?.bpm||104)*123+(score?.duration||1)*37+beats.length*3);
  let si=0,prev;
  for(let k=0;k<len;k++){
    const b=k*8;
    while(si+1<plan.length&&plan[si+1].beat<=b+1)si++;
    const section=plan[si];
    const {strength,weights,accents}=features(score,sec(b),sec(b+8),section);
    if(!score){weights.fill(.24);weights[[2,0,1,2][k%4]]=1}
    const ref=score?.sections?.[si]?.ref;
    const reprise=section?.kind==='chorus'&&ref>=0?motif.get(ref):undefined;
    let id=0,best=Infinity;
    for(let j=0;j<bank.length;j++){
      const [,frame,group,level]=bank[j];
      let cost=(prev?gap(decoded(prev.id),decoded(j)):0)+.64*abs(strength-level)-1.44*weights[group];
      cost+=.23*sin(seed+frame*1.314+k*17.53);
      if(prev?.group===group)cost-=.114;
      if(recent.includes(j))cost+=1.38;
      if(reprise===j&&j!==prev?.id)cost-=1.85;
      if(cost<best){best=cost;id=j}
    }
    const group=bank[id][2];
    if(section?.kind==='chorus'&&!motif.has(si))motif.set(si,id);
    recent.push(id);if(recent.length>10)recent.shift();
    const [flow,funk,heels]=weights;
    const variant=mod(seed+id*3+k*7,6);
    tape.push(prev={id,group,strength,accents,variant,
      flow:clamp(.68*flow+(group===0?.34:0)),funk:clamp(.71*funk+(group===1?.36:0)),heels:clamp(.64*heels+(group===2?.41:0))});
  }
  const at=k=>tape[mod(k,tape.length)];
  // Позиции опор рассчитываются по моменту приземления и неизменны до подъёма стопы.
  function landing(when,mark){
    const k=Math.floor(when/8),c=at(k),dir=mod(when/2,2)?1:-1;
    const i=mod(when/2,4),foot=dir===1?22:19;
    const knee=decoded(c.id)[(12+mod(when,8)*12)*N+foot]*.0001;
    const stride=[-.68,.83,.69,-.79][mod(i+c.variant,4)];
    const x=mark[0]*(.89+.22*c.funk-.28*c.heels)+stride*(2+3.1*c.heels)+knee*19;
    return [dir*Math.max(1.7,Math.min(22,dir*x)),mark[1]+stride*(1+4*c.flow),mark[2]*.94+6*stride,mark[3]*(.81+.41*c.funk)];
  }
  const data=new Float32Array(N),last=new Float32Array(N);
  function stage(s){
    const b=s.b,k=Math.floor((b+.71)/8),p=b-k*8,c=at(k),old=at(k-1);
    const f=smooth((p+.71)/1.42);
    values(c.id,p,data);
    if(f<1){
      values(old.id,p+8,last);
      for(let j=0;j<N;j++)data[j]=mix(last[j],data[j],f);
    }
    const funk=mix(old.funk,c.funk,f),heels=mix(old.heels,c.heels,f),flow=mix(old.flow,c.flow,f);
    const current=at(Math.floor(b/8)),q=mod(b,8);
    const peak=current.accents[Math.min(15,Math.floor(q*2))];
    const punch=peak*sin(q*PI*2)**2;
    const w=1-s.pivot,feel=w*(.5+.19*s.instrumental+.09*flow);
    const a=data,phase=b*PI*.5;
    s.hip[0]+=feel*(.53*a[0]-.12*s.hip[0]);
    s.hip[1]+=feel*(.45*a[1]+.016)-w*(.016*funk*punch);
    s.hip[2]+=feel*.36*a[2];
    for(let j=0;j<3;j++){
      s.base[j]=mix(s.base[j],a[3+j],feel*.71);
      s.chest[j]=mix(s.chest[j],a[6+j],feel*.77);
      s.gaze[j]=mix(s.gaze[j],a[9+j],feel*.59);
      s.waist[j]=mix(s.waist[j],.46*a[3+j]+.54*a[6+j],feel*.82);
    }
    s.waist[2]+=feel*a[12]*.38;
    // Jazz Funk — встречное плечо, акцент головой, резкая фиксация на синкопе.
    s.chest[1]+=w*funk*(.12*sin(phase*2)+.087*punch);
    s.gaze[2]-=w*(.09*funk*punch+.055*heels*cos(phase));
    s.shrug+=w*funk*(.12*punch+.058*sin(phase*2));
    s.base[2]+=w*heels*.108*cos(phase-.24);
    s.base[1]-=w*heels*.115*sin(phase-.6);
    const gesture=feel*(.62+.23*flow+.13*s.instrumental);
    s.hand[0]=mix(s.hand[0],Math.max(.115,a[13]+.055),gesture);
    s.hand[1]=mix(s.hand[1],a[14]+.03,gesture);
    s.hand[2]=mix(s.hand[2],Math.max(.084,a[15]),gesture);
    s.free=[Math.min(-.153,a[16]),a[17],Math.max(.11,a[18])];
    s.reach=mix(s.reach,clamp((s.hand[1]+.075)*2.6),gesture);
    for(let i=0;i<2;i++){
      const foot=s.foot[i],h=19+i*3;
      foot.knee=w*a[h]*2.33;
      const air=clamp(foot.lift/.045);
      foot.lift+=air*w*.24*Math.max(-.032,a[h+1]);
      foot.tilt+=air*w*(a[h+2]*1.17+.083*heels);
      foot.toe=air*w*(.11+.17*heels);
    }
    s.feel={flow,funk,heels,punch,variant:current.variant,id:current.id,group:current.group};
    return s;
  }
  return {tape,landing,stage};
}

