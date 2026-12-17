import {span,ease} from './blocking.js';
const {sin,cos,PI}=Math;
const mix=(a,b,t)=>a+(b-a)*t;

// Правая рука свободна. Плечо опережает локоть, кисть заканчивает жест.
// Смещения в метрах от линии ключиц, контакты решаются после сглаживания.
export function gestures(s){
  const beat=s.b*PI/4,weight=s.sensual||0,lead=s.mic;
  const right=[-.282-.058*sin(beat-.4),-.267+.072*cos(beat),.194+.047*sin(beat)];
  const toward=(x,y,z,u)=>{
    right[0]=mix(right[0],x,u);right[1]=mix(right[1],y,u);right[2]=mix(right[2],z,u);
  };
  if(s.free)toward(...s.free,.57*s.instrumental*(1-s.pivot));
  const offer=(.5-.5*cos(beat-.24))**2*(1-s.pivot)*
    (s.kind==='chorus'?.83:s.kind==='instrumental'?.69:.52);
  const vocal=lead*(.56+.42*cos(beat-.39))*(1-s.pivot);
  toward(-.168,-.08,.199,vocal);
  toward(-.456,-.033+.127*sin(.5*beat),.238,offer);
  toward(-.39,.077,.3,s.call);
  const a=s.gesture={brush:vocal*.74*(1-offer),open:Math.max(offer,s.call),lift:0,support:0,reach:.26,curl:.34+.116*sin(beat-.65)};
  s.right=right;
  if(!weight||!s.phrase)return;
  const {p,cue:{id,take,side}}=s.phrase;
  const g=(i,j,k,l)=>span(p,i,j,k,l);
  const arc=g(.03,2.38,5.51,7.99);
  const sweep=ease((p-1)/5.7);
  const pulse=sin(beat-.28);
  const delay=sin(beat-.91);
  let x=-.239-.022*delay,y=-.342+.018*pulse,z=.104+.028*delay;
  let brush=0,open=0,lift=0,support=0,reach=.38;
  if(take){
    // Пока левая рука держит объектив, правая проходит от ключицы вниз.
    const slide=g(2.42,4.14,4.67,6.37);
    brush=g(.28,2.03,2.46,4.19)+.59*g(4.88,5.9,6.23,7.97);
    x+=.047*arc;y+=.152*arc-.082*slide;z+=.037*arc;
    support=.87*slide;reach=.19;
  }else if(id==='bow'||id==='low'){
    support=g(.32,2.13,5.87,7.86);
    reach=.16+(id==='bow'?.54:.31)*g(1.48,3.98,4.94,7.13);
  }else if(id==='chair'){
    support=g(.1,2.61,5.18,7.72);
    reach=.18+.49*g(2.18,3.93,4.31,6.33);
    brush=.86*g(4.65,5.98,6.22,7.92);
  }else if(id==='wave'||id==='shoulder'){
    lift=id==='wave'?g(.34,3.42,4.62,7.56):g(.45,3.23,4.42,7.58);
    lift*=1-.56*(s.path?.arms||0);
    x-=(id==='wave'?.29:.163)*sin(PI*lift);
    x+=lift*(id==='wave'?.149:.022);
    y+=lift*(id==='wave'?.719:.539);
    z+=lift*(id==='wave'?.063:-.178);
    z+=.137*sin(PI*lift);
  }else if(id==='back'||id==='eight'){
    support=g(.08,1.76,5.87,7.97);
    reach=.22+.17*sin(PI*sweep)**2;
    x-=.117*arc;
  }else{
    open=g(.07,2.47,3.06,5.54);
    x-=.213*open;y+=open*(.353+.044*side);z+=.142*open;
    brush=g(3.21,5.11,5.82,7.96);
  }
  toward(x,y,z,weight);
  a.brush=mix(a.brush,brush,weight);a.open=mix(a.open,open,weight);
  a.lift=lift*weight;a.support=support*weight;a.reach=reach;
  a.curl=mix(a.curl,.292+.057*delay-.102*open+.076*lift,weight);
  if(s.path?.walk){
    const {arms,sway,swing,turn,back}=s.path;
    const w=weight*arms,arm=swing*(turn?.53:back?.82:1);
    toward(-.213+.016*sway,-.423+.021*arm*arm,.041-.139*arm,w);
    a.brush*=1-w;a.open*=1-w;a.support*=1-w;
  }
}
