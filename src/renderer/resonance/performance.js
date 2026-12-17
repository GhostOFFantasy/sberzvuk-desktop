import {takes} from './capture.js';
import {solo} from './phrases.js';

const mod=(v,n)=>v-n*Math.floor(v/n);
const ease=v=>v<=0?0:v>=1?1:v*v*(3-2*v);

const mix=(x,y,k)=>x+(y-x)*k;
const {sin,cos,PI}=Math;
const channels=14;
// Мягкие и быстрые акценты чередуются независимо от порядка куплетов.
const order=[6,0,3,8,1,7,4,2,10,9,5,11];
function read(index,beat,out){
  const data=takes[order[mod(index,order.length)]];
  const f=(beat+1)*16,i=Math.floor(f),p=i*channels,u=f-i;
  for(let j=0;j<channels;j++){
    const k=p+j,a=data[k-channels],b=data[k],c=data[k+channels],d=data[k+channels*2];
    out[j]=.0001*(b+.5*u*(c-a+u*(2*a-5*b+4*c-d+u*(3*(b-c)+d-a))));
  }
}
// Оба дубля проигрываются синхронно на стыке, без замедления опорного шага.
function capture(beat){
  const index=Math.floor((beat+.75)/8),local=beat-index*8;
  const a=new Float32Array(channels);
  read(index,local,a);
  if(local<.75){
    const b=new Float32Array(channels);
    read(index-1,local+8,b);
    const u=ease((local+.75)/1.5);
    for(let j=0;j<channels;j++)a[j]=mix(b[j],a[j],u);
  }
  return a;
}

export function perform(s,amount){
  const b=s.b,phase=b*PI/2;
  const take=capture(b), support=1-s.pivot;
  
  const {flow,funk,heels}=s.feel;
  const feel=(.28+.21*heels)*support;

  // Вокал удерживает стабильное плечо у микрофона. Стопы берём из
  // постановки для сцены, перенос веса и встречное движение плеч из C3D.
  s.hip[0]+=feel*(take[0]*.62-s.hip[0]*.19);
  s.hip[1]+=feel*take[1]*.76;
  s.hip[2]+=feel*take[2]*.59;
  for(let j=0;j<3;j++){
    s.base[j]+=feel*(take[3+j]*1.06-.36*s.base[j]);
    s.waist[j]+=feel*(.46*take[3+j]+.5*take[6+j]-.41*s.waist[j]);
    s.chest[j]+=feel*(take[6+j]-.42*s.chest[j]);
    s.gaze[j]+=feel*(.59*take[9+j]-.28*s.gaze[j]);
  }
  s.waist[2]+=feel*take[13]*.44;
  s.shrug+=feel*3.25*take[12];
  s.swing+=feel*take[5]*1.46;
  // При вокале свободная рука сопровождает фразу. В паузе расправляются плечи.
  const span=support*(1-.63*s.mic);
  s.hand[0]+=.046*flow*span*(.5+.5*cos(phase-.71));
  s.hand[1]+=.051*funk*span*sin(phase*2-.45)+.03*s.long;
  s.gaze[0]-=.032*s.long; s.gaze[1]+=.108*flow*sin(.5*phase)*support;
  s.sensual=s.touch=s.rear=0;
  if(amount)solo(s,amount,take);
}
