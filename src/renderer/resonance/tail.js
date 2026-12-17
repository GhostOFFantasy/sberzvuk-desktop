import {T,V,sat,sin,cos} from './atelier.js';
import {seatY} from './phrases.js';

// Угол касательной вдоль хвоста. Основание держит форму у поясницы,
// середина свободно провисает, последние два звена заворачиваются вверх.
const relaxed=[.09,-.39,-.71,-.28,.44,1.08];
const seated=[.19,.06,-.12,.24,.89,1.46];
const sweep=[.04,.47,.86,1.13,1.32,1.57];
const limit=[.42,.78,.8,.86,.92,.89];
const axis=V(0,1,0);
const quat=()=>new T.Quaternion();

function constrain(dir,from,angle){
  const dot=dir.dot(from);
  if(dot>=cos(angle))return;
  dir.addScaledVector(from,-dot);
  if(dir.lengthSq()<1e-10)dir.copy(from);
  else dir.setLength(sin(angle)).addScaledVector(from,cos(angle));
}

export function tailRig(bones,orient){
  const links=relaxed.map((_,i)=>{
    const bone=bones['Tail_'+i],next=bones['Tail_'+(i+1)];
    const rest=quat().setFromRotationMatrix(bone.matrixWorld);
    return {bone,rest,axis:axis.clone().applyQuaternion(rest),
      length:next?next.position.length():.049,
      omega:[34,23,17,13.8,11.4,9.7][i],damping:.935-.038*i,
      current:V(),velocity:V(),last:V(),target:V()};
  });
  const point=V(),d=V(),prev=V(),end=V(),diff=V(),front=V(),back=V();
  const turn=quat(),inv=quat(),frame=quat(),dq=quat(),goal=quat();
  const delta=V(),anchor=V(),force=V(),target=V(),speed=V();
  const thighs=['R','L'].map(side=>({hip:bones['Hip_'+side],knee:bones['Knee_'+side],
    start:V(),along:V()}));
  let stamp;
  // Координаты костей до разворота персонажа. Пружины считаются в осях сцены,
  // так что при смене направления кончик сохраняет прежнюю траекторию.
  return (t,phase,s,yaw,translation,reset,reduced)=>{
    const dt=t-stamp;
    const init=reset||reduced||!(dt>=0&&dt<=.19);
    const steps=init?0:Math.ceil(dt*360-1e-8),h=steps?dt/steps:0;
    const chair=s.chair||0,side=Math.max(s.turn||0,chair);
    const walk=s.path?.walk||0;
    const tilt=s.base[0],az=s.base[1],bow=s.bow||0;
    const pulse=reduced?0:sat(.36+.52*s.drive+.16*walk);
    turn.setFromAxisAngle(axis,yaw);inv.copy(turn).invert();
    point.setFromMatrixPosition(links[0].bone.matrixWorld);
    front.copy(point).sub(translation.start).applyQuaternion(turn).add(translation.offset);
    if(init)speed.setScalar(0);
    else if(steps){
      delta.subVectors(front,anchor).multiplyScalar(1/dt).clampLength(0,1.5);
      speed.lerp(delta,1-Math.exp(-dt*12));
    }
    anchor.copy(front);
    for(const leg of thighs){
      leg.start.setFromMatrixPosition(leg.hip.matrixWorld);
      leg.along.setFromMatrixPosition(leg.knee.matrixWorld).sub(leg.start);
    }
    // Короткое первое звено выходит из костюма вдоль оси крепления.
    back.subVectors(point,front.setFromMatrixPosition(bones.Pelvis.matrixWorld)).normalize();
    prev.copy(back);
    frame.identity();
    for(let i=0;i<links.length;i++){
      const link=links[i],{bone,omega,damping,current,velocity,last,length}=link;
      const u=i/5,travel=phase-.54*i;
      const sway=pulse*(.54*sin(travel)+.25*sin(1.33*t-.34*i));
      const a=az*(1-.59*u)+side*sweep[i]+(.08+u)*sway*(1-.6*side)
        +(.17+.16*walk)*sin(2*phase-.42*i)*pulse*u;
      // Взмах легче на подъёме доли. На затухании распускается только завиток.
      const curl=.44*sin(.74*phase-.42*i+.8)+.22*sin(1.43*t-1.6*u);
      const elevation=relaxed[i]+chair*(seated[i]-relaxed[i])
        +tilt*(1-u)**3*.82+.28*bow*sin(Math.PI*u)
        +pulse*((.16+.19*u)*sin(travel+.56)+u*u*curl)*(1-.62*chair);
      const aim=link.target.set(-sin(a)*cos(elevation),sin(elevation),-cos(a)*cos(elevation))
        .applyQuaternion(turn).addScaledVector(speed,-.32*u).normalize();
      if(init){
        current.copy(aim);velocity.setScalar(0);
      }else{
        // Интерполяция цели на подшагах исключает привязку пружины к частоте экрана.
        for(let j=1;j<=steps;j++){
          target.lerpVectors(last,aim,j/steps);
          force.subVectors(target,current).multiplyScalar(omega*omega)
            .addScaledVector(velocity,-2*damping*omega);
          velocity.addScaledVector(force,h);
          current.addScaledVector(velocity,h);
        }
      }
      last.copy(aim);
      d.copy(current).applyQuaternion(inv);
      if(d.lengthSq()<1e-8)d.copy(prev);
      d.normalize();
      // Не даём инерции увести дугу вперёд сквозь ноги на быстром развороте.
      constrain(d,prev,limit[i]);
      end.copy(point).addScaledVector(d,length);
      // Контакт всего звена с бедром. Ищем ближайшие точки двух
      // отрезков, включая промежуток между шарнирами при повороте.
      for(const leg of thighs){
        diff.subVectors(point,leg.start);
        const b=d.dot(leg.along),c=leg.along.lengthSq();
        const q=diff.dot(leg.along),r=diff.dot(d);
        let m=Math.min(length,Math.max(0,(b*q-r*c)/Math.max(1e-7,c-b*b)));
        let f=sat((q+b*m)/c);
        m=Math.min(length,Math.max(0,b*f-r));
        f=sat((q+b*m)/c);
        diff.addScaledVector(d,m).addScaledVector(leg.along,-f);
        const radius=.124-.048*f;
        if(diff.lengthSq()<radius*radius){
          const push=Math.min(.036,radius-diff.length());
          end.addScaledVector(diff.normalize(),push*Math.min(1.7,length/Math.max(.015,m)));
        }
      }
      end.y=Math.max(end.y,.042+chair*seatY);
      d.subVectors(end,point).normalize();
      constrain(d,prev,limit[i]);
      point.addScaledVector(d,length);
      // Параллельный перенос поперечного сечения без скручивания полос.
      front.copy(link.axis).applyQuaternion(frame);
      frame.premultiply(dq.setFromUnitVectors(front,d));
      orient(bone,goal.multiplyQuaternions(frame,link.rest));
      prev.copy(d);
    }
    stamp=t;
  };
}
