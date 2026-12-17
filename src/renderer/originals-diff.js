'use strict';
// Zvuk is A, comparison recording is B. All timestamps in the result refer to A.
// First lock on to the common rhythm, then align actual waveform transients. An
// edited word should be surrounded by the same recording on both sides.
function compareEdits(a,b,debug=false){
  const sr=12000,hop=240, step=120;
  const fail=reason=>({ok:false,reason,events:[]});
  if(!a?.length||!b?.length||Math.min(a.length,b.length)<sr*12 ||
    Math.abs(a.length-b.length)>sr*9)return fail('length');
  const quant=(x,f)=>x.slice().sort((a,b)=>a-b)[Math.floor((x.length-1)*f)]||0;
  function onset(x){
    const y=[];
    let prev=0;
    for(let i=step;i+step<x.length;i+=step){
      let sum=0;
      for(let j=i;j<i+step;j++)sum+=(x[j]-x[j-2])**2;
      const v=Math.log(sum+.00001);
      y.push(Math.max(-4,Math.min(4,v-prev)));prev=v;
    }
    return y;
  }
  function corr(x,y,i,end,d,stride){
    let xx=0,yy=0,xy=0;
    for(;i<end;i+=stride){
      const u=x[i],v=y[i+d];
      xx+=u*u;yy+=v*v;xy+=u*v;
    }
    return xy/Math.sqrt(xx*yy+1e-18);
  }
  const u=onset(a),v=onset(b),len=Math.min(u.length,v.length);
  const reach=Math.min(800,Math.floor(len*.24));
  let best=0,coarse=0;
  const peaks=[];
  for(let d=-reach;d<=reach;d++){
    const c=corr(u,v,reach,len-reach,d,1);
    if(c>.16)peaks.push([c,d*step]);
    if(c>best){best=c;coarse=d*step;}
  }
  if(best<.19)return fail('alignment');
  // Pre-emphasis reduces the contribution of the bass, which often remains when a word is cut.
  function mid(x){
    const y=new Float32Array(x.length);
    for(let i=4;i<x.length;i++)y[i]=(x[i]-x[i-4])+.6*(x[i]-x[i-1]);
    return y;
  }
  const x=mid(a),y=mid(b);
  // A repeated beat can outrank the correct lag by a bar. Check several onset peaks
  // against the waveform at widely separated points, including half-bin offsets.
  let highest=0;
  const tried=[];
  for(const [,candidate] of peaks.sort((a,b)=>b[0]-a[0])){
    if(tried.some(t=>Math.abs(t-candidate)<2*step))continue;
    tried.push(candidate);
    let quality=0;
    for(let n=1;n<7;n++){
      const i=Math.floor((reach+(len-2*reach-24)*n/7)*step);
      let c=0;
      for(let j=candidate-126;j<=candidate+126;j++)c=Math.max(c,corr(x,y,i,i+2400,j,7));
      quality+=c;
    }
    if(quality>highest){highest=quality;coarse=candidate;}
    if(quality>4.65||tried.length>=7)break;
  }
  const start=Math.max(0,-coarse)+step*2,end=Math.min(x.length,y.length-coarse)-step*2;
  const stride=Math.max(sr*2,Math.floor((end-start)/80));
  const anchors=[];
  for(let i=start;i+sr/3<=end;i+=stride){
    let peak=.48,lag;
    for(let j=coarse-156;j<=coarse+156;j++){
      const c=corr(x,y,i,i+3600,j,5);
      if(c>peak){peak=c;lag=j;}
    }
    if(lag!==undefined)anchors.push(lag);
  }
  const d=quant(anchors,.5);
  if(anchors.length<3 || anchors.filter(z=>Math.abs(z-d)<=1).length<Math.max(3,Math.floor((end-start)/stride*.68)))return fail('unstable');
  // Interpolate fractional delays due to encoder padding at different sample rates.
  let l=0,m=0,h=0;
  for(let i=start;i<end;i+=9){l+=x[i]*y[i+d-1];m+=x[i]*y[i+d];h+=x[i]*y[i+d+1];}
  const frac=Math.max(-.5,Math.min(.5,.5*(l-h)/(l-2*m+h||1)));

  // Magnitudes are insensitive to the phase shifts and spatial effects which make two
  // similar masters look different sample by sample. 256-sample Hann windows at 12 kHz.
  const width=256,half=width/2;
  const win=new Float32Array(width),rev=new Uint16Array(width),cs=new Float32Array(width),sn=new Float32Array(width);
  const re=new Float32Array(width),im=new Float32Array(width);
  const weights=new Float32Array(half);
  for(let i=0;i<width;i++){
    const angle=Math.PI*2*i/width;
    win[i]=.5-.5*Math.cos(angle);cs[i]=Math.cos(angle);sn[i]=Math.sin(angle);
    rev[i]=(rev[i>>1]>>1)|((i&1)<<7);
    if(i<half)weights[i]=Math.min(i,40)**1.35;
  }
  function spectrum(input,pos,out){
    im.fill(0);
    for(let i=0;i<width;i++)re[rev[i]]=input[pos+i]*win[i];
    for(let gap=1;gap<width;gap*=2){
      const step=half/gap;
      for(let base=0;base<width;base+=2*gap)for(let k=base,p=0;k<base+gap;k++,p+=step){
        const j=k+gap,rr=re[j]*cs[p]-im[j]*sn[p],ii=im[j]*cs[p]+re[j]*sn[p];
        re[j]=re[k]-rr;im[j]=im[k]-ii;re[k]+=rr;im[k]+=ii;
      }
    }
    for(let k=3;k<115;k++)out[k]=Math.sqrt(re[k]*re[k]+im[k]*im[k]);
  }
  const left=new Float32Array(half),right=new Float32Array(half);
  function magnitudes(i){
    spectrum(a,i-8,left);spectrum(b,i+d-8,right);
    let xx=0,yy=0,xy=0;
    for(let k=3;k<115;k++){
      const p=left[k],q=right[k],w=weights[k];
      xx+=w*p*p;yy+=w*q*q;xy+=w*p*q;
    }
    return {xx,yy,xy,c:xy/Math.sqrt(xx*yy+1e-18)};
  }
  const frames=[],gains=[],levels=[];
  for(let i=start;i+hop<=end;i+=hop){
    const {xx,yy,xy,c}=magnitudes(i);
    const ratio=Math.sqrt(xx/(yy+1e-10));
    if(c>.88&&yy>.0005)gains.push(ratio);
    frames.push({xx,yy,xy,c});levels.push(yy);
  }
  const gain=quant(gains,.5),level=quant(levels,.65);
  if(!gain||level<.0005||gains.length<frames.length*.58)return fail('different');
  const diff=[],atten=[],active=[];
  for(const z of frames){
    const aa=z.xx/(gain*gain),bb=z.yy,ab=z.xy/gain;
    // Energy not shared by the two masters. A quiet intro or codec noise should not dominate it.
    diff.push(Math.sqrt(Math.max(0,aa+bb-2*ab)/(Math.max(aa,bb)+.035*level)));
    atten.push(10*Math.log10((bb+.00001*level)/(aa+.00001*level)));
    active.push(bb/level);
  }
  const baseline=quant(diff,.5),upper=quant(diff,.8);
  if(baseline>.40||upper>.56)return fail('different');
  const threshold=Math.max(.275,Math.min(.60,Math.max(.50,baseline*4),Math.max(baseline*2.55,upper*1.85)));
  // On low-bitrate masters the global residual may be high. Require independent
  // evidence of attenuation AND spectral change to recover a softer syllable.
  const gate=i=>atten[i]>2.5 && frames[i].c<.90 ? threshold*.84 : threshold;
  const hits=[];
  for(let i=1;i<diff.length-1;i++){
    if(active[i]>.012 && diff[i]>gate(i) && Math.max(diff[i-1],diff[i+1])>threshold*.78)hits.push(i);
  }
  if(hits.length>diff.length*.45)return fail('different');
  const events=[],detail=[];
  for(let k=0;k<hits.length;){
    const s=hits[k++];
    while(k<hits.length&&hits[k]-hits[k-1]<=7)k++;
    const e=hits[k-1]+1;
    const block=diff.slice(s,e),drop=atten.slice(s,e);
    const strength=quant(block,.65),loss=quant(drop,.65);
    const coverage=block.filter((n,j)=>n>gate(s+j)).length;
    const before=diff.slice(Math.max(0,s-40),s-1),after=diff.slice(e+1,e+40);
    const surrounded=before.length>=6&&after.length>=6&&Math.max(quant(before,.5),quant(after,.5))<threshold*.8;
    const corrMid=quant(frames.slice(s,e).map(z=>z.c),.5);
    const secs=i=>Math.round((start+i*hop)/12)/1000;
    if(debug&&e-s>=4)detail.push([secs(s),e-s,+strength.toFixed(2),+loss.toFixed(2),coverage,surrounded,+corrMid.toFixed(2)]);
    const localDrop=loss>4 && strength>.72 && before.length>=6&&after.length>=6&&Math.max(quant(before,.5),quant(after,.5))<.53;
    if((!surrounded&&!localDrop)||e-s>750||coverage<5||coverage<(e-s)*.48||strength<Math.max(.22,threshold*(loss>3 && corrMid<.90 ? 1 : 1.16)))continue;
    const muted=loss>14 && quant(drop,.4)>8;
    // A gain boost or limiter applied to the same waveform is not a removed word.
    if(!muted && (coverage<7||strength<.38||corrMid>.97))continue;
    const probable=muted || (loss>1.35 && quant(drop,.55)>.55 && strength>.4 && coverage>=7);
    if(!probable && (strength<.465||corrMid>.945 || coverage<9))continue;
    events.push({start:secs(s),end:secs(e),kind:muted?'mute':probable?'drop':'change'});
  }
  return {ok:true,shift:(d+frac)/sr,events,...(debug?{detail,baseline,upper,threshold,best,gain}:{})};
}
if(typeof module!=='undefined')module.exports=compareEdits;
else self.onmessage=e=>{
  const [a,b,preview]=e.data;
  const result=compareEdits(a,b);
  if(preview&&result.events.length)self.postMessage({...result,a,b},[a.buffer,b.buffer]);
  else self.postMessage(result);
};
