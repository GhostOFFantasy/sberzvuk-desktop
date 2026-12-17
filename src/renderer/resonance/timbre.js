// Голос. Шаг 8 мс. Локальная высота, периодичность и изменение тембра
// сравниваются по обе стороны предполагаемой границы, на трёх масштабах.
const clip=(v,m=1)=>Math.max(-m,Math.min(m,v));
export function timbre(signal){
  const length=Math.floor(signal.length/128);
  const level=new Float32Array(length),air=level.slice(),tone=level.slice(),quality=level.slice(),body=level.slice(),edge=level.slice();
  const s=new Float32Array(signal.length>>2);
  for(let i=0;i<s.length;i++){
    const j=i*4;s[i]=(signal[j]+signal[j+1]+signal[j+2]+signal[j+3])*.25;
  }
  const diff=new Float32Array(64);
  let peak=1e-4;
  for(let i=0;i<length;i++){
    let e=0,a=0,b=0,c=0;
    for(let j=Math.max(16,128*i-96);j<128*i+96;j++){
      const x=signal[j];e+=x*x;a+=(x-signal[j-1])**2;b+=(x-signal[j-5])**2;c+=(x-signal[j-14])**2;
    }
    level[i]=Math.sqrt(e/192);peak=Math.max(peak,level[i]);
    air[i]=Math.log(.000001+Math.sqrt(a/192));
    body[i]=Math.log(.000001+Math.sqrt(b/192));
    edge[i]=Math.log(.000001+Math.sqrt(c/192));
    if(e<1e-6||i<3||i>=length-3)continue;
    const start=i*32-70;
    let sum=1e-10,best=1;
    for(let lag=1;lag<64;lag++){
      let d=0;
      for(let j=start;j<start+96;j++)d+=(s[j]-s[j+lag])**2;
      sum+=d;diff[lag]=lag*d/sum;
      const k=lag-1;
      if(k<4||diff[k]>.43||diff[k]>=diff[k-1]||diff[k]>diff[lag])continue;
      if(diff[k]<best){
        const delta=.5*(diff[k-1]-diff[lag])/(diff[k-1]+diff[lag]-2*diff[k]||1);
        tone[i]=69+12*Math.log2(4000/(k+delta)/440);best=diff[k];
        if(best<.23)break;
      }
    }
    quality[i]=1-best;
  }
  const ref=Math.log(peak);
  for(let i=0;i<length;i++){
    if(level[i]<peak*.002)tone[i]=quality[i]=0;
    level[i]=Math.log(.000001+level[i]);
  }
  const stride=11*6+3*9;
  const features=new Float32Array(length*stride);
  function side(start,len){
    let x=0,y=0,vol=0,voiced=0,central=0,hi=-30;
    for(let n=start;n<start+len;n++){
      const j=Math.max(0,Math.min(length-1,n)),a=tone[j]*Math.PI/6;
      x+=Math.cos(a)*quality[j];y+=Math.sin(a)*quality[j];
      vol+=level[j];voiced+=quality[j];central+=air[j]-level[j];hi=Math.max(hi,level[j]);
    }
    return {pitch:Math.atan2(y,x)*6/Math.PI,stable:Math.hypot(x,y)/len,vol:vol/len,voiced:voiced/len,central:central/len,hi};
  }
  let head=0;
  for(let i=0;i<length;i++){
    const mid=side(i+4,10);
    for(const d of [-21,-14,-9,-6,-3,0,3,6,9,14,21]){
      const k=Math.max(0,Math.min(length-1,i+d)),l=level[k];
      features[head++]=clip((l-ref+2.2)/3);
      features[head++]=clip((air[k]-l+1.85)*.67);
      features[head++]=clip(body[k]-l+.45);
      features[head++]=clip(edge[k]-l);
      features[head++]=quality[k];
      features[head++]=quality[k]*clip(((tone[k]-mid.pitch+126)%12-6)/2.2);
    }
    for(const length of [5,11,21]){
      const a=side(i-length-1,length),b=side(i+2,length);
      features[head++]=a.stable;features[head++]=b.stable;
      features[head++]=a.voiced;features[head++]=b.voiced;
      features[head++]=clip((b.vol-a.vol)*.65);
      features[head++]=clip((b.central-a.central)*.8);
      features[head++]=clip(a.hi-level[i]);features[head++]=clip(b.hi-level[i]);
      features[head++]=clip(Math.abs((b.pitch-a.pitch+18)%12-6)*.58)*a.stable*b.stable;
    }
  }
  return {features,stride,tone,quality,level,ref,length};
}

