import {T,V,sat} from './atelier.js';

const mix=(a,b,t)=>a+(b-a)*t;
const {sin,cos}=Math;
const names=['Index','Middle','Ring','Pinky','Thumb'];
const fan=[-.134,-.036,.052,.164];
const lengths=[.019,.02,.02,.017,.021];

// В исходном GLB пальцы уже согнуты. Задаём итоговый угол каждого сустава,
// сохраняя исходный разворот фаланги вокруг продольной оси.
export function glove(bones,side){
  const left=side==='L',sign=left?1:-1;
  const fingers=names.map(name=>[0,1,2].map(j=>{
    const bone=bones[name+'_'+j+'_'+side];
    const angles=new T.Euler().setFromQuaternion(bone.quaternion,'YXZ');
    return {bone,angles,rest:angles.clone()};
  }));
  function pose(chain,j,x,z,twist=0){
    const {bone,rest,angles}=chain[j];
    angles.set(x,rest.y+twist*sign,z*sign);
    bone.quaternion.setFromEuler(angles);
  }
  function shape(s){
    const a=s.gesture;
    const touch=left?Math.max(s.touch||0,s.support||0):Math.max(a.support,a.brush);
    const open=left?Math.max(s.reach*(1-(s.path?.up||0)),s.beckon||0):Math.max(a.lift,a.open);
    const curl=left?s.curl:a.curl;
    const grip=left?sat((curl-.55)/.73)*(s.path?.up||0):0;
    const walk=s.path?.arms||0,lead=s.path?.swing||0;
    const beat=s.b*Math.PI*.5+sign*.74;
    const ready=mix(sat(curl),.36+.056*sign*lead,walk*(1-grip));
    const loosen=(1-.92*touch)*(1-.77*open);
    for(let i=0;i<4;i++){
      const chain=fingers[i],offset=beat-.26*i;
      // При раскрытии ведёт указательный, при захвате первыми замыкаются
      // безымянный и мизинец. На ткани пальцы вытягиваются вдоль ладони.
      const close=sat(grip+(.21*i-.3)*grip*(1-grip));
      const relax=loosen*sat(ready+.039*i+.043*sin(offset)+.018*cos(.53*offset));
      const knuckle=mix(.073+.032*i+.54*relax,.85+.058*i,close);
      const middle=mix(.105+.035*i+.916*relax+.029*loosen*sin(offset-.34),1.27+.041*i,close);
      const distal=mix(.067+.51*middle+.018*loosen*sin(offset-.61),.761,close);
      const spread=fan[i]*(.63+.62*open-.23*touch-.45*relax)*(1-.83*close);
      pose(chain,0,spread,knuckle);
      pose(chain,1,chain[1].rest.x,middle);
      pose(chain,2,chain[2].rest.x,distal);
    }
    const thumb=fingers[4],fold=sat(ready*.54+.51*grip-.17*touch);
    const base=thumb[0].rest;
    pose(thumb,0,base.x+.163*fold-.089*open,sign*base.z+.26*fold,.23*grip);
    pose(thumb,1,.028+.19*fold,.29+.39*fold);
    pose(thumb,2,-.031,.076+.41*fold);
  }
  // Расстояние до бедра измеряем в его локальном направлении от таза
  // к колену. Оболочка сужается вдоль ноги и поворачивается вместе с ней.
  const point=V(),d=V(),push=V(),sum=V(),anchor=V(),axis=V();
  function clearance(volumes){
    sum.set(0,0,0);
    let total=0;
    for(let i=0;i<5;i++){
      const chain=fingers[i];
      for(const {bone} of chain){
        bone.updateMatrix();
        bone.matrixWorld.multiplyMatrices(bone.parent.matrixWorld,bone.matrix);
      }
      for(let j=0;j<3;j++){
        point.set(0,j===2?lengths[i]:0,0).applyMatrix4(chain[j].bone.matrixWorld);
        push.set(0,0,0);
        let depth=0;
        for(const v of volumes){
          d.subVectors(point,v.origin);
          const t=v.line?sat(d.dot(v.line)*v.inv):0;
          if(v.line)d.addScaledVector(v.line,-t);
          // Большой палец лежит ниже ребра ладони. Оставляем ему запас
          // по толщине перчатки и ходу мягкой ткани.
          const radius=v.radius-t*t*v.taper+(i===4?.021:j===0?.016:.009);
          const r=d.lengthSq();
          if(r>=radius*radius)continue;
          const len=Math.sqrt(r);
          if(radius-len>depth){
            depth=radius-len;
            push.copy(d).multiplyScalar(depth/Math.max(.009,len));
          }
        }
        total+=depth*depth;
        sum.addScaledVector(push,depth*depth);
      }
    }
    return sum.multiplyScalar(1/(total+.000015)).clampLength(0,.049);
  }
  // Поправка общей позы кисти сохраняет длины пальцев и костей руки.
  const filtered=V(),previous=V(),rotation=new T.Quaternion(),desired=new T.Quaternion();
  const hand=bones['Hand_'+side],parent=new T.Quaternion();
  let stamp;
  function orient(){
    parent.setFromRotationMatrix(hand.parent.matrixWorld);
    hand.quaternion.copy(parent.invert()).multiply(rotation);
    hand.updateMatrix();
    hand.matrixWorld.multiplyMatrices(hand.parent.matrixWorld,hand.matrix);
  }
  return (time,s,solve,target,pole,palm,contact,volumes)=>{
    shape(s);
    const weight=left?1-(s.path?.up||0):1;
    const dt=time-stamp;stamp=time;
    const reset=!s.path||!(dt>=0&&dt<.14);
    // Вращение в системе корпуса гасит рывок при выпрямлении локтя.
    // Держатель камеры остаётся привязан к ключам передачи.
    if(reset)filtered.copy(target);
    else filtered.lerp(target,1-Math.exp(-dt/.041));
    target.lerp(filtered,weight);
    solve(target,axis.copy(pole),palm,contact);
    desired.setFromRotationMatrix(hand.matrixWorld);
    if(reset)rotation.copy(desired);
    else if(dt>0){
      const blend=1-Math.exp(-dt/.068);
      rotation.slerp(desired,Math.min(blend,7.8*dt/Math.max(.001,rotation.angleTo(desired))));
    }
    orient();
    if(volumes&&weight>.001)for(let i=0;i<3;i++){
      const delta=clearance(volumes);
      if(delta.lengthSq()<1e-8)break;
      anchor.setFromMatrixPosition(hand.matrixWorld).addScaledVector(delta,weight*.87);
      solve(anchor,axis.copy(pole),palm,contact);
      orient();
    }
    // На шве двух оболочек нормаль может резко смениться. Ограничиваем
    // скорость дополнительного смещения в метрах за секунду, не за кадр.
    anchor.setFromMatrixPosition(hand.matrixWorld);
    if(!reset&&weight>.001){
      const step=anchor.distanceTo(previous);
      const maximum=dt*1.55;
      if(step>maximum+1e-6){
        anchor.lerp(previous,(1-maximum/step)*weight);
        solve(anchor,axis.copy(pole),palm,contact);
        orient();
      }
    }
    previous.setFromMatrixPosition(hand.matrixWorld);
  };
}

export function suitVolumes(bones,onSuit){
  const volumes=['R','L'].map(side=>{
    const origin=V().setFromMatrixPosition(bones['Hip_'+side].matrixWorld);
    const line=V().setFromMatrixPosition(bones['Knee_'+side].matrixWorld).sub(origin);
    return {origin,line,inv:1/line.lengthSq(),radius:.096,taper:.039};
  });
  for(const sign of [-1,1]){
    volumes.push({origin:onSuit(.067*sign,.809,-.038),radius:.102,taper:0});
    volumes.push({origin:onSuit(.05*sign,1.095,.035),radius:.082,taper:0});
  }
  volumes.push({origin:onSuit(0,.957,-.007),radius:.107,taper:0});
  return volumes;
}
