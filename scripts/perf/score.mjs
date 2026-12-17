// Независимая от игрового анализатора партитура. Все времена даются в секундах
// записи, до передискретизации и разделения. Ни клик, ни MIDI в анализ не идут.
const TAU=Math.PI*2;
const hz=midi=>440*2**((midi-69)/12);
export function arrangement(name='groove',variant=0,rate=16000,repeats=1){
  const marks=[],beats=[],primary=[],breaks=[];
  let seed=((variant+71)*748319)|0;
  const noise=()=>{seed=(Math.imul(seed,1664525)+1013904223)|0;return seed/2147483648};
  const add=(role,t,kind,amp,len=.23,pitch=43,strong=false)=>{
    t=Math.round(t*rate)/rate;
    marks.push({role,t,kind,amp,len,pitch});
    if(strong)primary.push(t);
  };
  const bpm=({groove:116,swing:93,brush:80,fast:178,fracture:95,air:64,keys:105,house:128,
    '3beat':137,release:101,free:85,intro:120,sparse:74,shuffle:152,offbeat:114,accelerate:80})[name]||120;
  const nb=({groove:32,swing:24,brush:24,fast:48,fracture:48,air:22,keys:30,house:32,
    '3beat':36,release:24,free:20,intro:32,sparse:22,shuffle:40,offbeat:32,accelerate:48})[name]||32;
  let t=(name==='intro'?.022:.357)+variant*.01207;
  for(let i=0;i<nb*repeats;i++){
    const step=i%nb,k=i%8,m=i%4;
    let tempo=name==='fracture'?(step<16?95:step<32?156:109):name==='accelerate'?76+step*1.95:bpm;
    tempo+=variant?((variant*13)%21-7):0;
    const free=name==='free',loose=['swing','brush','3beat'].includes(name);
    const dt=(60/tempo)*(free?1+.17*Math.sin(i*1.73):loose?1+noise()*.036:1);
    const lead=[60,64,67,65,57,62,69,67,60,64,67,65,57,62,64,62][i%16]+(variant%4);
    const base=([36,33,38,31][(i>>2)%4])+variant%5;
    beats.push(t);
    const gap=['fracture','intro','groove','air'].includes(name)&&step>=12&&step<16;
    if(gap){
      if(step===12)breaks.push([t+.24,0]);
      t+=dt;
      if(step===15)breaks.at(-1)[1]=t-.05;
      continue;
    }
    const p=loose?noise()*.012:0;
    const b=t+p,tail=dt*(.45+.12*noise());
    if(free||name==='keys'){
      add(5,b,'keys',.32,dt*1.37,lead,true);
      if(!m)add(5,b+.009,'keys',.14,dt*2,base+12);
      if(k===2||k===5)add(5,b+dt*.54,'keys',.16,dt*.63,lead+3);
    }else if(name==='air'||name==='release'){
      if(m===0)add(2,b,'pad',.07,dt*4,base+19);
      add(3,b,'voice',name==='air'?.255:.39,dt*(name==='release'?.68:.92),lead,true);
      if(k===6)add(4,b+dt*.61,'guitar',.11,.34,lead+7);
    }else if(name==='sparse'){
      if(k!==2&&k!==6)add(1,b,'sub',.34,dt*.92,base,true);
      if(k===2||k===6)add(4,b,'guitar',.30,dt*.9,lead,true);
      if(i%3===0)add(5,b+dt*.62,'keys',.092,tail,lead+12);
    }else if(name==='intro'&&step<8){
      add(5,b,'keys',.033+.006*step,dt*1.18,lead,true);
    }else{
      const swing=['swing','shuffle','brush'].includes(name);
      const off=dt*(swing?.655+.017*noise():.5);
      const vel=name==='brush'?.4:name==='house'?1.25:1;
      const back=name==='3beat'?i%3!==0:i%2;
      if(name==='offbeat'&&m===2){
        add(0,b+dt*.25,'kick',.62,.28,43,true);
      }else if(name==='fast'&&m===2){
        add(0,b+.5*dt,'kick',.52,.17,43,true);
      }else{
        add(0,b,back&&name!=='house'?'snare':'kick',vel*(back?.43:.57),.22,43,true);
      }
      if(name==='house'&&back)add(0,b+.007,'snare',.36,.26);
      add(0,b+off,'hat',name==='house'?.21:.092,.094);
      if(!loose&&name!=='fast'&&name!=='intro'){
        add(0,b+.25*dt,'hat',.044,.045);add(0,b+.75*dt,'hat',.044,.05);
      }
      if(k===7&&name!=='fast')add(0,b+(swing?.33:.5)*dt,'snare',.27,.15);
      if(k===5||k===3&&name==='groove')add(0,b+off,'kick',.385,.24);
      if(k%2===0&&name!=='offbeat'&&name!=='fast')add(1,b+.008,'sub',.32,dt*.83,base);
      if(k%2||name==='fast')add(1,b+off+.018,'sub',.21,tail,base+5);
      if(!m)add(2,b,'pad',.113,dt*3.96,lead-5);
      if(['groove','brush','swing','shuffle','offbeat'].includes(name)){
        if(k!==6)add(4,b+off-.008,'guitar',.135,dt*.71,lead+5);
        if(k!==3&&k!==7)add(3,b+(.024*noise())+(k===1?.26*dt:0),'voice',.24,dt*.90,lead);
      }else if(!m||m===2)add(5,b+.01,'keys',.148,dt*1.35,lead);
    }
    t+=dt;
  }
  const channels=Array.from({length:6},()=>new Float32Array(Math.ceil((t+.79)*rate)));
  marks.sort((a,b)=>a.t-b.t);
  for(const {role,t,kind,amp,len,pitch} of marks){
    const c=channels[role],from=Math.round(t*rate),end=Math.min(c.length-from,Math.floor(len*rate));
    let prev=0,last=0;
    const f=hz(pitch);
    for(let i=0;i<end;i++){
      const s=i/rate,n=noise(),z=TAU*f*s;
      const a=s/len;
      let y;
      switch(kind){
        case 'kick':y=(Math.sin(TAU*(50*s+1.87*(1-Math.exp(-77*s))))+.2*n*Math.exp(-460*s))*Math.exp(-19*s);break;
        case 'snare':y=((n-prev*.34)*.78+.71*Math.sin(1201*s)*Math.exp(-20*s))*Math.exp(-21*s);break;
        case 'hat':y=(n-prev)*Math.exp(-44*s);break;
        case 'sub':y=(Math.sin(z)+.22*Math.sin(2*z)+.045*Math.sin(3*z))*Math.min(1,s/.007)*Math.exp(-2.2*a);break;
        case 'keys':y=(Math.sin(z)+.54*Math.sin(z*2.002)+.25*Math.sin(z*4.011)+.041*n*Math.exp(-43*s))*Math.min(1,s/.0028)*Math.exp(-4.2*a);break;
        case 'guitar':y=(Math.sin(z)+.42*Math.sin(z*2)+.3*Math.sin(z*3)+.3*Math.sin(z*5)+n*.16*Math.exp(-56*s))*Math.min(1,s/.0031)*Math.exp(-3.3*a);break;
        case 'voice':{
          const q=z+.21*Math.sin(s*TAU*(5.6+variant*.05));
          y=(Math.sin(q)+.55*Math.sin(2*q)+.25*Math.sin(4*q)+.053*n*Math.exp(-27*s))*Math.min(1,s/.043)*(1-.18*Math.cos(13.4*s))*(1-a**6);break;
        }
        default:y=(Math.sin(z)+Math.sin(z*1.5)*.49+Math.sin(z*2.003)*.44)*Math.sin(Math.PI*a);break;
      }
      prev=n;
      c[from+i]+=amp*y*Math.min(1,(end-i)/rate*170);
    }
  }
  const mix=new Float32Array(channels[0].length);
  for(const c of channels)for(let i=0;i<mix.length;i++){
    const v=c[i];
    mix[i]+=v;
    if(i>rate*.143&&variant!==0)mix[i]+=c[i-Math.ceil(rate*.143)]*.12;
  }
  for(let i=0;i<mix.length;i++){
    const bed=name==='intro'?.00042:.0019;
    mix[i]=Math.tanh(mix[i]*(1+.18*variant)+bed*noise())*.89;
  }
  return {name,rate,marks,beats,primary,channels,mix,breaks,duration:mix.length/rate};
}
export function measures(song,map,role=-1){
  const unique=[...new Set(map.notes.map(n=>n.t))];
  const targets=song.marks.filter(m=>role<0||m.role===role).map(m=>m.t);
  const errors=unique.map(t=>t-targets.reduce((p,n)=>Math.abs(n-t)<Math.abs(p-t)?n:p,-Infinity));
  const abs=errors.map(t=>Math.abs(t)*1e3).sort((a,b)=>a-b);
  const q=(v,f)=>v[Math.ceil(f*v.length)-1]??null;
  const close=(x,v,s)=>x.filter(t=>v.some(a=>Math.abs(t-a)<=s)).length;
  return {n:unique.length,p50:q(abs,.50),p95:q(abs,.95),bias:q([...errors].sort((a,b)=>a-b),.5)*1e3,
    ok:abs.filter(x=>x<=35).length,tight:abs.filter(x=>x<=15).length,
    primary:close(song.primary,unique,.035),total:song.primary.length,
    grid:close(song.beats,map.beats,.042),beats:song.beats.length,
    ghost:unique.filter(t=>song.breaks.some(([a,b])=>t>a&&t<b)).length};
}
export const catalogue=['groove','swing','house','brush','keys','fast','air','fracture','intro','sparse','3beat','shuffle','release','free','offbeat','accelerate'];

// Запускается в тестовом WebView2, без внешнего источника звука.
export function begin(song,id){
  const {rate,mix}=song;
  const bytes=new ArrayBuffer(44+mix.length*4),v=new DataView(bytes);
  const title=(i,x)=>[...x].forEach((a,b)=>v.setUint8(i+b,a.charCodeAt(0)));
  title(0,'RIFF');v.setUint32(4,bytes.byteLength-8,true);title(8,'WAVEfmt ');
  v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,2,true);
  v.setUint32(24,rate,true);v.setUint32(28,rate*4,true);v.setUint16(32,4,true);
  v.setUint16(34,16,true);title(36,'data');v.setUint32(40,mix.length*4,true);
  for(let i=0;i<mix.length;i++){
    const amp=mix[i]*30400;
    v.setInt16(44+4*i,Math.round(amp),true);
    v.setInt16(46+4*i,Math.round(.89*amp),true);
  }
  if(FX.srcURL)URL.revokeObjectURL(FX.srcURL);
  const url=FX.srcURL=URL.createObjectURL(new Blob([bytes],{type:'audio/wav'}));
  const audio=new Audio();audio.preload='metadata';audio.dataset.trackId=String(id);audio.src=url;
  FX.round={current:{id,title:song.name,duration:song.duration},audio,stream:{url,quality:'high'}};
}
