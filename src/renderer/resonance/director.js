import {sin,cos,pi,sat} from './atelier.js';
import {lower} from './session.js';
import {blocking} from './blocking.js';
import {lens,operator,transfer} from './camera.js';
import {posture} from './inertia.js';
import {heelDrop} from './phrases.js';
import {gestures} from './gestures.js';
import {perform} from './performance.js';
import {choreography} from './choreography.js';
// Координаты относительно сцены, точка в кадре и размах проезда.
// Близкие планы всегда смещены вбок, в центре остаётся поле нот.
const shots=[
  [-1.03,1.1,3.43,.759,.238,.84,37],
  [-.45,1.2,1.43,1.19,.206,.34,36],
  [.36,1.51,1.43,1.23,.777,.31,36],
  [.87,1.12,2.45,.919,.231,.84,38],
  [-.53,.6,2.08,.946,.744,.64,41],
  [-.98,1.48,2.37,.923,.768,.85,39],
  [.95,1.36,2.26,.96,.242,.7,40],
  [1.05,1.52,1.79,1.05,.758,.55,41],
  [-.99,1.63,1.71,1.12,.23,.59,43],
  [3.54,2.12,5.44,.78,.762,2.57,40],
  [-2.71,.93,4.58,.72,.232,1.8,40],
  [0,4.52,9.77,-.34,.29,4.86,39],
  [-.81,1.92,1.63,1.092,.776,.48,42],
  [.39,1.36,1.29,1.214,.218,.29,41],
  [.68,1.11,2.27,1.01,.751,.88,39],
  [-1.52,1.9,-2.41,1.02,.232,1.24,47],
  [-1.54,1.64,1.89,.964,.227,.61,40],
  [.1,.73,3.71,.59,.73,1.21,41],
  [1.25,1.61,2.29,1.019,.727,.46,43],
  [.39,1.13,2.17,.89,.739,.29,38]
];
const easeLook=t=>sat(t*1.9)*sat(t*1.9)*(3-2*sat(t*1.9));
const roleShot=[[8,7,16],[6,5,18],[9,3,10],[1,2,14],[3,4,13],[12,5,18]];
function plan(map,parts){
  if(!map)return [];
  const list=[],sections=map.sections;
  let prev=-1,turn=0;
  for(let i=0;i<sections.length;i++){
    const a=sections[i],next=sections[i+1],size=a.end-a.start;
    const dense=lower(map.notes,a.end)-lower(map.notes,a.start)>4.25*size;
    const lead=a.lead??[3,4,0,1][i%4];
    const motion=parts[i],peak=motion.kind==='chorus'||motion.kind==='instrumental'&&a.role==='drop';
    const build=!!next&&(parts[i+1].kind==='chorus'||next.role==='drop')&&!peak;
    const punch=peak&&(!i||!list[i-1].peak);
    let shot=roleShot[lead][(i+turn)%3];
    if(!i)shot=0;
    else if(motion.spin)shot=[17,0,3,5][i%4];
    else if(motion.kind==='instrumental')shot=[6,0,17,16,4,3][(i+turn)%6];
    else if(motion.kind==='chorus')shot=[14,3,17,5,0][(i+turn)%5];
    else if(punch||i===sections.length-1)shot=[9,10,0,17][turn%4];
    else if(i%6===5&&!dense)shot=15;
    else if(i%4===2&&map.part>=0)shot=roleShot[map.part][turn%3];
    if(shot===prev)shot=motion.spin||peak?(prev===17?0:17):roleShot[lead][(i+1+turn)%3];
    if(i&&a.start-list[turn].start<(dense?4.2:2.45)&&!punch&&!motion.spin)shot=prev;
    if(shot!==prev)turn=i;
    list.push({shot,start:a.start,end:a.end,peak,build,dense,punch,lead,turn});
    prev=shot;
  }
  for(const a of list)list[a.turn].stop=a.end;
  return list;
}
export function conductor(artist,camera){
  let current,list=[],view=-1,aspect=0,dance=choreography(null);
  const follow=operator(),smoothBody=posture();
  let active=false,previousFeline,previousCinema,previousTime=-10,previousDense=0;
  return function play(t,score,beat,env,{boost,quality,reduced,force,passion=0,cinema=false}){
    const menu=!score,secs=score?.sections;
    const jump=previousFeline!==artist.feline||current!==score||cinema!==previousCinema||t<previousTime||t-previousTime>.19;
    const dt=t-previousTime;previousTime=t;previousCinema=cinema;
    previousFeline=artist.feline;
    if(reduced||artist.feline===false)passion=0;
    if(current!==score){current=score;dance=choreography(score);list=plan(score,dance.plan)}
    let index=0;
    while(index+1<list.length&&list[index+1].start<=t)index++;
    const section=list[index],take=list[section?.turn],peak=!!section?.peak;
    const rise=section?.build?sat(1-(section.end-t)/2.37):0;
    const flash=section?.punch?Math.exp(-Math.max(0,t-section.start)*2.9):0;
    const power=menu?.51:sat(.15+(secs[index]?.level||0)*.52+env[2]*.21+.13*boost+(peak?.16:0));
    const bar=score?.bar||4;
    const pulse=(beat-(score?.offset||0))*4/bar;
    const motion=dance.sample(t,pulse,env,boost);
    const directed=passion>0&&!menu&&!reduced&&force==null;
    if(directed&&motion.phrase)motion.path=blocking(motion.phrase,passion);
    if(!reduced)perform(motion,passion);
    else motion.sensual=motion.touch=motion.rear=0;
    gestures(motion);
    smoothBody(motion,t,jump||reduced);
    const id=force??(menu?19:reduced?0:section?.shot??0);
    let [x,y,z,cy,portion,travel,fov]=shots[id];
    const a=camera.aspect;
    const phase=menu?sin(t*.45):sat((t-(take?.start||0))/Math.max(3,take?.stop-take?.start||4))*2-1;
    const move=reduced?0:(section?.dense?.43:1);
    const dx=travel*(.47*phase+.078*sin(t*1.2))*move;
    const focus=take?easeLook(t-take.start)*easeLook(take.stop-t):1;
    const density=section?.dense&&!cinema?1:0;
    previousDense=jump?density:previousDense+(density-previousDense)*(1-Math.exp(-dt*3));
    const lensState=lens(motion,t,[x,y,z,cy,portion,dx,fov],portion,cinema,previousDense,passion,rise,force!=null);
    if(!menu&&!reduced){
      ({x,y,z,cy,portion,fov}=lensState);
    }else{
      x+=dx;
      if(menu&&motion.rear){
        const r=motion.rear,d=Math.hypot(x,z),theta=Math.atan2(x,z)*(1-r)+2.36*r;
        x=d*sin(theta);z=d*cos(theta);
      }
    }
    // Сохраняем запас над головой и под пальцами в общих планах.
    if(artist.barefoot){
      y-=heelDrop*.62;
      cy-=heelDrop*.64;
    }
    const extra=a<1.49?Math.min(1.44,1.49/a):1;
    const hands=directed&&motion.path?.take?passion*motion.path.progress:0;
    const widen=1+(extra-1)*(1-hands);
    x*=widen;z*=widen;
    if(hands&&extra>1)fov+=11*hands*(extra-1);
    motion.focus=(z>0?Math.atan2(x,z)*focus:0)*(1-passion)+passion*(motion.beckon||0)*Math.atan2(x,z);
    const marks=artist.move(t,motion.b,motion,jump,reduced);
    const origin=artist.center;
    const framing=sat((2.9-Math.hypot(x,z))*.78);
    const goal={x,y:y+.019*sin(.94*t)*move*(1-passion),z,
      cx:motion.hip[0]*(cinema?lensState.follow:framing*.42),cy:cy+.022*motion.reach*framing,cz:0,
      fov,roll:lensState.roll,focus:lensState.focus,portion};
    if(directed&&marks){
      const hip=lensState.track,eye=lensState.eye;
      const centre=marks.hip.x*hip+marks.eye.x*eye+marks.shoulder.x*(1-hip-eye);
      goal.cx+=(centre*lensState.follow-goal.cx)*passion;
      goal.cy+=(marks.hip.y-.078+.061*motion.bow-goal.cy)*hip+(marks.eye.y-.043-goal.cy)*eye;
      goal.cz=marks.hip.z*hip+marks.eye.z*eye+.3*marks.shoulder.z*(1-hip-eye)*passion;
      // Оператор ловит движение перчатки и заканчивает перевод на фигуре.
      // Во время самой позы рука больше не тянет за собой весь кадр.
      const gesture=motion.path?.turn
        ? .26*motion.touch*4*hip*(1-hip)
        : .21*motion.touch*(1-(motion.holdShape||0));
      goal.cx+=(marks.hand.x-goal.cx)*gesture;
      goal.cy+=(marks.hand.y-goal.cy)*gesture;
      goal.x+=goal.cx*.21;
      goal.z+=goal.cz*.14;
      goal.focus=Math.hypot(goal.x-goal.cx,goal.y-goal.cy,goal.z-goal.cz)-lensState.focusPull;
      const glove=Math.hypot(goal.x-marks.hand.x,goal.y-marks.hand.y,goal.z-marks.hand.z);
      goal.focus+=gesture*(glove-goal.focus);
    }
    let frame=directed?follow(t,goal,jump||!active):goal;
    if(motion.path?.own&&marks?.lens)frame=transfer(frame,motion.path,marks,cinema,a);
    active=directed;
    camera.position.set(origin.x+frame.x,origin.y+frame.y,origin.z+frame.z);
    camera.lookAt(origin.x+frame.cx,origin.y+frame.cy,origin.z+frame.cz);
    if(!menu&&!reduced)camera.rotateZ(frame.roll);
    lensState.focus=frame.focus;
    lensState.fov=frame.fov;
    const key=frame.portion;portion=key;fov=frame.fov;
    if(!camera.view?.enabled||key!==view||aspect!==a||Math.abs(camera.fov-fov)>.002){
      view=key;aspect=a;camera.fov=fov;
      camera.setViewOffset(a,1,(.5-portion)*a,0,a,1);
    }
    const lensFX=menu||reduced?null:lensState;
    return {lensFX,number:motion.phrase?.cue.id,chair:motion.chair||0,passion,hold:motion.holdShape||0,clip:motion.feel?.id,style:motion.feel?.group,id,power,flash,rise,peak,kind:motion.kind,routine:motion.routine,dense:section?.dense||false,solo:section?.lead===5?2:0,lead:section?.lead};
  };
}

