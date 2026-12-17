// Ключевые планы. Угол, дистанция, высота камеры, высота цели, угол обзора, проезд, наклон.
const lenses=[
  [-.33,2.95,1.08,.753,35,.49,0],    // полный рост
  [.52,1.09,1.39,1.206,36,-.31,.026],// портрет
  [-.63,1.84,.77,.953,38,.68,-.037],
  [.76,2.18,1.39,.936,38,-.88,.038],
  [.17,3.54,.48,.718,32,-.51,0],
  [-.08,1.56,1.02,1.076,38,.44,-.016],
  [1.32,2.35,.8,.803,40,-.73,.039],
  [2.41,1.83,1.06,.921,38,.58,-.028],
  [-1,3.83,2.01,.724,34,1.04,-.015],
  [.19,1.54,.63,.857,39,.63,.029],
  [-.28,1.27,1.56,1.221,36,.53,-.043],
  [.49,1.71,.42,.49,38,-.49,.018],
  [.47,3.11,1.8,.753,36,-1.23,.019],
  [-.14,2.47,.94,.852,35,.65,0]
];
const {sin,cos,PI}=Math;
const mod=(a,n)=>a-Math.floor(a/n)*n;
const sat=x=>Math.min(1,Math.max(0,x));
const ease=t=>{t=sat(t);return t*t*(3-2*t)};
const mix=(a,b,k)=>a+(b-a)*k;
function vocal(m,t,shot,portion,cinema,dense,rise){
  const b=m.b,bar=Math.floor(b/4),part=Math.floor(b/8);
  const cut=cinema&&m.kind==='chorus';
  const split=cut&&mod(part,3)!==2;
  const local=mod(b,split?4:8),u=local/(split?4:8);
  const number=split?bar:part*2;
  const accent=mod(b,4);
  const style=m.feel?.variant||0;
  let id;
  if(m.kind==='instrumental')id=[0,3,6,13,4,8,2,12][mod(number+style,8)];
  else if(m.kind==='chorus')id=[4,5,0,2,13,6,0,3][mod(number+style,8)];
  else id=[0,1,13,3,10,5,8,2][mod(number+style,8)];
  if(b<0)id=0;
  const active=cinema?1:0;
  let [angle,r,y,cy,fov,travel,bank]=lenses[id];
  const wide=rise*(cinema?.32:.13);
  const drift=ease(u)*.86+.14*u-.5;
  angle+=travel*drift;
  const attack=.37*(dense&&!cinema?.26:1);
  // Приближение с мягким перелётом, уход камеры в сторону следующей склейки.
  const slam=attack*(.5+.5*m.energy)*ease(accent/.32)*Math.exp(-accent*1.74)*2.12;
  const pan=split&&mod(number,3)===1?ease((u-.865)/.135)*attack:0;
  const hand=sin(t*3.48)+.39*sin(t*8.46+.47)+.14*sin(t*13.7);
  const focus=sat((2.72-r)*.89);
  angle+=.31*pan+hand*.012*attack;
  r*=1+.14*drift-.074*slam+wide;
  fov=2*Math.atan(Math.tan(fov*PI/360)/(1+wide))*180/PI;
  fov-=3.9*slam;
  y+=.146*drift+.012*hand*attack;
  cy+=(m.hip[1]+.06)*focus*.64+.011*sin(2*t);
  const [x0,y0,z0,cy0,,dx,fov0]=shot;
  const dir=Math.atan2(x0+dx,z0),diff=angle-dir;
  const game=dir+diff*active;
  const radius=mix(Math.hypot(x0+dx,z0),r,active);
  const aim=mix(cy0,cy,active);
  return {x:sin(game)*radius,z:cos(game)*radius,y:mix(y0,y,active),cy:aim,
    portion:cinema?.5:portion,fov:mix(fov0,fov,active),roll:active*(bank+.006*hand+.038*pan),
    follow:cinema?.44+.49*focus:.45,smear:active*(.87*pan+.21*slam),
    focus:Math.hypot(radius,aim-mix(y0,y,active)),zoom:slam*active,shot:id};
}

import {ease as curve,span,names} from './phrases.js';
import {stride} from './blocking.js';
// Подход и остановка оператора. В момент встречи объектив заранее у руки.
// Общие крайние точки сохраняют направление взгляда на стыках фраз.
function guided(m,t,cinema,dense){
  const {p,cue:{id,enter,leave,side,take}}=m.phrase;
  const g=(a,b,c,d)=>span(p,a,b,c,d);
  const close=(a,b,c,d)=>stride((p-a)/(b-a))*stride((d-p)/(d-c));
  const main=mix(enter,leave,curve(p/8));
  let angle=main,r=2.84,y=.965,cy=.815,fov=34;
  let track=0,eye=0,follow=.38,focusPull=0,hold=0;
  const set=(w,a,d,h,target,deg)=>{
    angle=mix(angle,a,w);r=mix(r,d,w);y=mix(y,h,w);
    cy=mix(cy,target,w);fov=mix(fov,deg,w);
  };
  if(take){
    const approach=close(0,1.96,6.03,8),lift=g(.03,1.98,5.93,7.99);
    set(approach,.039,1.057,1.359,1.295,51);
    eye=.91*lift;follow+=.61*lift;
    focusPull=.174*g(.68,1.48,1.71,2.22)+.121*g(5.71,6.17,6.48,7.37);
    hold=g(1.7,2.26,5.83,6.41);
  }else if(id==='bow'){
    // В начале наклона видна линия ног. После выпрямления оператор
    // переносит внимание на ладонь, затем отступает до первого шага.
    const sideOn=close(.08,2.63,2.71,4.67),frame=close(1.71,4.39,5.12,7.93);
    const arch=g(2.07,4.16,5.16,7.54);
    set(sideOn,-.309,2.735,1.016,.751,35.5);
    set(frame,mix(.289,-.341,sideOn),1.726,.833,.792,31.3);
    track=.94*arch;follow+=.51*arch;hold=arch;
    focusPull=.092*g(2.82,3.6,4.14,5.17);
  }else if(id==='shoulder'||id==='back'){
    const portrait=id==='shoulder';
    const wide=close(0,3.8,5.03,8),arrive=g(1.14,3.93,5.16,7.65);
    set(wide,portrait?.34:.32,portrait?2.16:1.895,
      portrait?1.119:.852,portrait?1.038:.824,34);
    track=arrive*(portrait?.28:.89);
    eye=portrait?.51*wide:0;
    follow+=arrive*.53;
    hold=arrive;
    focusPull=.084*g(2.42,3.14,3.27,4.14);
  }else if(id==='chair'){
    const down=g(.19,2.97,5.89,7.99),front=g(1.86,3.81,4.61,6.99),hand=g(4.49,5.72,5.9,7.47);
    set(down,.472,2.55,.71,.698,34);
    set(front,.094,2.39,.553,.643,32);
    set(hand,.328,2.34,.71,.737,33.5);
    track=hand*.19;follow+=front*.26;
    focusPull=hand*.18;
  }else if(id==='low'){
    const down=close(.23,3.35,4.27,7.91);
    set(down,side*.256,2.677,.586,.711,36);
    track=down*.3;follow+=down*.4;
  }else if(id==='wave'){
    // Держим обувь и плечи в кадре до остановки на авансцене.
    const walk=close(.08,3.54,4.52,7.99);
    set(walk,.26*side,3.669,.714,.785,35.6);
    follow+=.22*walk;
  }else if(id==='look'||id==='trace'){
    const portrait=id==='look',near=close(0,3.64,5.15,8);
    set(near,portrait?-.153:.234*side,portrait?1.84:2,portrait?1.312:1.173,portrait?1.228:1.092,portrait?34:35);
    eye=near*(portrait?.91:.54);follow+=.54*near;
    focusPull=portrait?g(1.7,2.82,3.34,4.68)*.193:0;
  }else{
    const near=close(.02,3.54,5.48,7.99);
    set(near,side*.19,2.17,.73,.886,36);
    track=.39*near;
    angle+=.128*near*(2*curve(p/8)-1);
    cy+=.169*near*sin((p-4)*.79);follow+=.39*near;
  }
  if(!cinema){
    const meet=take?g(0,1.83,6.21,8):0;
    const amp=mix(.56-.24*Number(dense||0),1,meet);
    angle*=.86;r=mix(3.21,r,amp);cy=mix(.813,cy,amp);y=mix(.99,y,amp);
    fov=mix(36,fov,amp)+meet*13;follow*=mix(.63,1,meet);track*=amp;eye*=amp;
  }
  const drift=1-.86*hold;
  angle+=.009*sin(t*.71)*drift;
  return {x:sin(angle)*r,z:cos(angle)*r,y:y+.006*sin(.95*t)*drift,cy,
    portion:cinema?.5:.18,fov,roll:.005*sin(.56*t)*drift,
    follow,focus:Math.hypot(r,cy-y)-focusPull,smear:0,zoom:0,
    shot:20+names.indexOf(id),track,eye,focusPull,hold};
}

// Перехват без смены камеры. Пока Sugar держит рукоятку, положение
// зависит только от кисти. На выходе к оператору сходятся и скорости.
export function transfer(operator,path,marks,cinema,aspect){
  const {own,dip,style,p}=path;
  const {eye,hip,lens}=marks;
  const f={...operator};
  const aim=mix(.018,.073,dip)*style;
  const fill=cinema?1:.86;
  const u=dip*fill;
  const target={
    x:lens.x,y:lens.y,z:lens.z,
    cx:mix(eye.x,hip.x,u)+aim*.28,cy:mix(eye.y+.038,hip.y-.033,u),
    cz:mix(eye.z,hip.z+.061,u),
    roll:style*(.081*sin(1.9*p-3.1)+.077*dip),
    fov:Math.min(83,(cinema?63:75)+6*dip+Math.max(0,1.37-aspect)*13)
  };
  for(const key in target)f[key]=mix(f[key],target[key],own);
  const distance=Math.hypot(f.x-f.cx,f.y-f.cy,f.z-f.cz);
  f.focus=mix(f.focus,Math.max(.16,distance-.083),own);
  return f;
}
export function lens(m,t,shot,portion,cinema,dense,passion,rise,force){
  if(!passion||!m.phrase||force)return vocal(m,t,shot,portion,cinema,dense,rise);
  const target=guided(m,t,cinema,dense);
  if(passion>=1)return target;
  const from=vocal(m,t,shot,portion,cinema,dense,rise);
  const start=Math.atan2(from.x,from.z),diff=Math.atan2(target.x,target.z)-start;
  const angle=start+Math.atan2(sin(diff),cos(diff))*passion;
  const distance=mix(Math.hypot(from.x,from.z),Math.hypot(target.x,target.z),passion);
  for(const key of ['cy','y','portion','fov','roll','follow','focus','smear','zoom','eye','track','hold','focusPull'])
    target[key]=mix(from[key]||0,target[key],passion);
  target.x=sin(angle)*distance;target.z=cos(angle)*distance;
  return target;
}

// Затухание в секундах. Свободный участок оставляет небольшие
// движения модели внутри плана, без синхронного подрагивания объектива.
export function operator(){
  let last,prior,pace,step;
  return (time,goal,reset)=>{
    let dt=time-last;last=time;
    if(reset||!(dt>=0&&dt<.2)||!prior){prior={...goal};pace=step=dt=0}
    const x=prior.x,z=prior.z;
    for(const key of ['x','y','z','cx','cy','cz','fov','roll','focus','portion']){
      const aim=key==='cx'||key==='cy'||key==='cz';
      const range=aim?.009:0;
      const d=goal[key]-prior[key];
      const tau=aim?.107:key==='focus'?.12:.062;
      prior[key]+=Math.sign(d)*Math.max(0,Math.abs(d)-range)*(1-Math.exp(-dt/tau));
    }
    // Шаги зависят от реально пройденного пути. При остановке остаётся
    // перенос веса и лёгкое дыхание. Пауза не сдвигает фазу.
    const ds=Math.hypot(prior.x-x,prior.z-z);
    if(dt>0){
      const speed=ds/dt;
      pace+=(sat(speed/1.26)-pace)*(1-Math.exp(-dt/(speed>.25?.093:.183)));
      step+=PI*ds/(.386+.257*pace);
    }
    const sway=.022*sin(step)*pace,heel=.016*pace*sin(2*step-.57);
    return {...prior,x:prior.x+sway,y:prior.y+heel,
      cx:prior.cx+.39*sway+.003*sin(time*1.71),
      cy:prior.cy+.42*heel+.0031*cos(time*1.34),
      roll:prior.roll+.013*pace*sin(step-.52)};
  };
}
