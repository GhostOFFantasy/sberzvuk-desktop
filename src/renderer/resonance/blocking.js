// Разметка дуэта в координатах сцены, метры и радианы.
// Для перемотки все опоры восстанавливаются по музыкальной позиции.
const {sin,cos,PI}=Math;
const cap=x=>Math.max(0,Math.min(1,x));
const mix=(a,b,t)=>a+(b-a)*t;
export function ease(x){x=cap(x);return x*x*x*(10+x*(6*x-15))}
export function span(p,a,b,c,d){return ease((p-a)/(b-a))*ease((d-p)/(d-c))}

// Постепенный разгон, затем проход с ровной скоростью и торможение.
export function stride(x,edge=.25){
  x=cap(x);
  if(x>.5)return 1-stride(1-x,edge);
  const a=x/edge;
  return (x<edge?x*a*a*(1-a*.5):x-edge*.5)/(1-edge);
}
export function blocking({p,cue},weight){
  const {id,side,take}=cue;
  if(id==='chair')return;
  const g=(a,b,c,d)=>span(p,a,b,c,d);
  const turn=id==='bow'||id==='back'||id==='shoulder';
  const low=id==='low';
  const runway=id==='wave'&&!take;
  const quick=cap((4.92-(cue.seconds||5))/1.62);
  const angle=turn?(id==='bow'?-2.76:id==='back'?-2.39:-1.71):take?-.085:side*(low?-.19:runway?.058:.15);
  const dz=(take?.69:turn?.32:low?.26:runway?.896:id==='look'?.56:.49)*(1-.18*quick);
  const dx=take?-.059:turn?.082:side*(runway?.041:.083);
  const count=turn?(id==='shoulder'?4:5):low?2:runway?4:3;
  const period=(id==='bow'?2.78:turn?3.12:take?2.36:runway?3.36:2.68)+quick*(turn?.09:.24);
  const back=p>4;
  const duration=period+(back?(turn?.07:runway?.13:.24):0);
  const phase=cap(((back?8-p:p)-.042)/duration)*count;
  const progress=stride(phase/count,Math.min(.38,1/count));
  const first=turn?-1:side;
  const lead=count%2?first:-first;
  const settle=turn?1.87:low?1.31:runway?1.49:.89;
  const walk=span(phase,0,.64,count-settle,count);
  const arms=span(phase,0,.87,Math.max(.69,count-2.81),count-.1);
  // Сдвиг во времени компенсирует инерцию корпуса, одинаков при разных FPS.
  const cadence=count*8/(duration*(cue.seconds||5));
  const beat=PI*(phase+(back?-1:1)*Math.min(.245,.081*cadence));
  const sway=-first*sin(beat),swing=first*cos(beat-.15*(back?-1:1));
  const up=take?g(.46,1.79,6.17,7.56):0;
  const own=take?g(1.37,2.24,5.84,6.68):0;
  // В быстром темпе ограничиваем размах наклона, оставляем паузу внизу.
  const dip=take?stride((p-2.45)/1.67,.31)*stride((6.01-p)/1.56,.31)*cue.depth:0;
  const style=take%2===0?-1:1;
  return {weight,phase,count,first,lead,dx,dz,angle,progress,walk,arms,sway,swing,runway,back,
    x:dx*progress*weight,z:dz*progress*weight,yaw:angle*progress*weight,
    p,turn,side,take,style,up:up*weight,own:own*weight,dip};
}

// Пятка опорной ноги остаётся на месте в мире при повороте таза.
// На отходе шаг короче по высоте. Носок первым принимает вес.
export function stepFoot(f,path,sign,x,z,yaw){
  const {phase,count,first,dx,dz,angle,progress}=path;
  const start=first===sign?0:1;
  const step=Math.floor((phase-start)/2)*2+start;
  const a=cap((step-1)/(count-1)),b=cap((step+1)/(count-1));
  const t=cap(phase-step),u=stride(t,path.back?.4:.365),air=sin(PI*t)**2;
  const sole=k=>{
    const v=angle*(k-progress),w=-angle*progress;
    const pass=k>0&&k<1;
    // Промежуточный след лежит под корпусом. Стойка для позы раскрывается
    // лишь на двух последних шагах. В повороте оставляем место для носков.
    const lane=path.turn?.103:path.back?.051:path.runway?.028:.036;
    const sx=pass?sign*lane:mix(sign*.091,x,k),sz=pass?0:mix(sign*.017,z,k);
    return [cos(v)*sx+sin(v)*sz+(k-progress)*(cos(w)*dx+sin(w)*dz),
            cos(v)*sz-sin(v)*sx+(k-progress)*(cos(w)*dz-sin(w)*dx),
            (pass?sign*(path.turn?.14:.039):mix(.09*sign,yaw,k))+v];
  };
  const old=sole(a),next=sole(b);
  f.x=mix(old[0],next[0],u)+sign*air*(path.turn?.007:.027);f.z=mix(old[1],next[1],u);f.yaw=mix(old[2],next[2],u);
  const travel=Math.hypot(next[0]-old[0],next[1]-old[1]);
  f.lift=air*(.021+.019*cap(travel/.58))*(path.back?.82:1);
  f.tilt=air*(path.back?.204-.235*t:.245-.347*t);
  f.toe=air*(path.back?.079:.116)*(1-t);
}
export function playToLens(s,path){
  const {p,weight,take,turn,up,dip,style}=path;
  const {sway,swing,walk,back}=path;
  const w=walk*weight;
  const strength=turn?.58:back?.84:1;
  const torso=weight*span(path.phase,0,.68,Math.max(.69,path.count-(turn?2.77:1.55)),path.count);
  const roll=strength*sway;
  const yaw=strength*swing;
  // Бедро опорной ноги поднимается. Плечи идут навстречу тазу,
  // голова остаётся спокойнее. Сгибание колена задаёт опора стопы.
  const steer=(a,x,y,z,k=w)=>{
    a[0]=mix(a[0],x,k);a[1]=mix(a[1],y,k);a[2]=mix(a[2],z,k);
  };
  steer(s.hip,.052*roll,-.021+.012*sway*sway,back?-.008:.009);
  steer(s.base,.037,.164*yaw,.127*roll,torso);
  steer(s.waist,.004,.046*yaw,.024*roll,torso);
  steer(s.chest,-.043,-.119*yaw,-.084*roll,torso);
  steer(s.gaze,-.032,-.041*yaw,-.036*roll,torso*(turn?.36:.84));
  steer(s.hand,.213+.016*roll,-.423+.021*yaw*yaw,.041+.139*yaw,path.arms*weight*(1-up));
  s.touch*=1-path.arms*weight;
  if(take){
    s.hip[1]=mix(s.hip[1],-.022-.027*dip,up*(1-w));
    s.hip[0]*=1-.56*up*(1-w);
  }
  if(turn){
    // Глаза начинают поворот раньше плеч, затем догоняют объектив.
    const glance=span(p,.65,2.63,5.38,7.62)*weight;
    s.gaze[1]=mix(s.gaze[1],1.45-.95*s.bow,glance*.74);
    s.chest[1]+=.135*glance;
    return;
  }
  if(!take)return;
  const attention=span(p,.03,1.38,6.52,7.99)*weight;
  s.touch*=1-up;
  s.shrug+=.07*up;
  s.curl=mix(s.curl,1.28,span(p,1.45,2.15,5.89,6.58)*weight);
  s.reach=mix(s.reach,.29,up);
  s.gaze[0]=mix(s.gaze[0],-.095+.39*dip,attention);
  s.gaze[1]=mix(s.gaze[1],.209+.147*style*dip,attention);
  s.gaze[2]=mix(s.gaze[2],-.139*style*cos((p-2.27)*1.21),attention);
  s.chest[0]=mix(s.chest[0],-.042+.106*dip,up);
  s.chest[1]=mix(s.chest[1],-.114*style-.117*dip,up);
  s.chest[2]*=1-.55*up;
  s.hip[2]*=1-.71*up;
  s.hip[0]+=style*.056*dip*weight;
  s.base[1]+=.29*style*dip*weight;
}
