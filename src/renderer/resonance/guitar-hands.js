import {T,V,sat} from './atelier.js';
import {fretX,stringY,height} from './electric.js';
export const Q=()=>new T.Quaternion(),pos=n=>V().setFromMatrixPosition(n.matrixWorld);
const rot=n=>Q().setFromRotationMatrix(n.matrixWorld);
export const angles=(x=0,y=0,z=0)=>Q().setFromEuler(new T.Euler(x,y,z,'YXZ'));
export function orient(b,goal){
  b.quaternion.copy(rot(b.parent)).invert().multiply(goal);
  b.updateMatrix();
  b.matrixWorld.multiplyMatrices(b.parent.matrixWorld,b.matrix);
}

// Две кости постоянной длины. Направление сгиба локтя проецируется
// на плоскость, перпендикулярную линии плечо — запястье.
export function solveLimb(root,joint,end){
  const u=pos(joint).sub(pos(root)),v=pos(end).sub(pos(joint));
  const l=u.length(),r=v.length(),a=rot(root),b=rot(joint),c=rot(end);
  u.normalize();v.normalize();
  return (goal,pole,rotation=c)=>{
    const dir=goal.clone().sub(pos(root)),distance=dir.length();
    const d=Math.min(l+r-.0002,Math.max(Math.abs(l-r)+.0001,distance));
    dir.normalize();pole.addScaledVector(dir,-pole.dot(dir)).normalize();
    const x=(d*d+l*l-r*r)/(2*d),y=Math.sqrt(Math.max(0,l*l-x*x));
    const first=pole.multiplyScalar(y).addScaledVector(dir,x);
    const second=dir.multiplyScalar(d).sub(first);
    orient(root,Q().setFromUnitVectors(u,first.normalize()).multiply(a));
    orient(joint,Q().setFromUnitVectors(v,second.normalize()).multiply(b));
    orient(end,rotation);end.updateWorldMatrix(false,true);
    return Math.max(0,distance-d);
  };
}
function basis(y,z){
  const x=y.clone().cross(z).normalize();
  return Q().setFromRotationMatrix(new T.Matrix4().makeBasis(x,y.normalize(),x.clone().cross(y)));
}
const fingers=['Index','Middle','Ring','Pinky','Thumb'];
function buildHand(bones,side){
  const get=name=>bones[name+'_'+side],hand=get('Hand'),inverse=rot(hand).invert();
  const shoulder=get('UpperArm'),elbow=get('LowerArm');
  const arm=solveLimb(shoulder,elbow,hand);
  const reach=pos(shoulder).distanceTo(pos(elbow))+pos(elbow).distanceTo(pos(hand))-.001;
  // Если запястье у предела вылета, разворачиваем ладонь вокруг точки
  // контакта с инструментом. Радиусы руки и кисти остаются неизменными.
  function gripAt(contact,wrist,pole,rotation){
    const toward=contact.clone().sub(pos(shoulder)),d=toward.length();
    const axis=wrist.clone().sub(contact),h=axis.length();
    toward.normalize();axis.normalize();
    const dot=axis.dot(toward),limit=(reach*reach-d*d-h*h)/(2*d*h);
    if(limit<dot+.07){
      const blend=sat((dot-limit+.07)/.14);
      const c=Math.max(-.9999,dot-.07*blend*blend-Math.max(0,dot-limit-.07));
      const goal=axis.clone().addScaledVector(toward,-dot).normalize();
      goal.multiplyScalar(Math.sqrt(Math.max(0,1-c*c))).addScaledVector(toward,c);
      const q=Q().setFromUnitVectors(axis,goal);
      wrist.copy(contact).addScaledVector(goal,h);
      rotation.premultiply(q);
    }
    return arm(wrist,pole,rotation);
  }
  const links=fingers.map(name=>[0,1,2].map(j=>{
    const bone=get(name+'_'+j);
    const axis=j===2?pos(bone).sub(pos(get(name+'_1'))):pos(get(name+'_'+(j+1))).sub(pos(bone));
    return {bone,axis:axis.normalize().applyQuaternion(inverse),base:inverse.clone().multiply(rot(bone))};
  }));
  function finger(index,j,d){
    const {bone,axis,base}=links[index][j];
    const handQ=rot(hand);
    const aim=Q().setFromUnitVectors(axis.clone().applyQuaternion(handQ),d.normalize());
    orient(bone,aim.multiply(handQ).multiply(base));
  }
  // Расстояние от кончика пальца до струны задаётся явно. Основание
  // остаётся на ладони, через оставшиеся фаланги строится плавный изгиб.
  function press(index,goal,curve){
    for(let i=0;i<3;i++){
      const delta=goal.clone().sub(pos(links[index][i].bone));
      if(i<2)delta.addScaledVector(curve,i===0?.046:.022);
      finger(index,i,delta);
    }
  }
  return {arm,hand,gripAt,finger,press};
}

export function guitarHands(bones){
  const L=buildHand(bones,'L'),R=buildHand(bones,'R');
  return (instrument,m,t,heat,fit)=>{
    const spin=instrument.quaternion,center=instrument.position;
    const axis=(x,y,z)=>V(x,y,z).applyQuaternion(spin);
    const point=(x,y,z)=>axis(x,y,z).add(center);
    if(fit){
      for(const [hand,s] of [[L,1],[R,-1]]){
        const lift=fit.lift,ang=piHalf(lift),level=fit.portrait&&s>0?.56:lift;
        const goal=V(s*(.226+.201*Math.sin(ang)),1.16-.323*Math.cos(ang),.115+.043*level);
        const dir=V(s*.24,-Math.cos(ang),.24+.32*level);
        hand.arm(goal,V(s,-.8,-.81),basis(dir,V(s,0,.2)));
        for(let i=0;i<5;i++)for(let j=0;j<3;j++)
          hand.finger(i,j,dir.clone().add(V((i-1.6)*s*.08,0,i===4?.31:.078*j)));
      }
      return {miss:0};
    }
    const slide=sat(m.shift/6);
    const fret=m.fret-.18+.061*m.hold*Math.sin(t*31);
    const fingerIndex=m.finger??0;
    const x=fretX(fret),y=stringY(m.string,x);
    const palm=x-.022+.0153*fingerIndex;
    const left=point(palm,-.087-.004*slide,.008+slide*.009);
    const grip=spin.clone().multiply(basis(V(.052,.62,.784),V(-1,.03,.046)));
    let miss=L.gripAt(point(x,y,height),left,axis(.52,-1,-.38),grip);
    const push=axis(0,.27,1);
    for(let i=0;i<4;i++){
      const weight=sat(1-Math.abs(i-fingerIndex));
      const up=.013+.003*Math.abs(i-fingerIndex)-.010*weight;
      const touch=palm+.022-.0153*i;
      L.press(i,point(touch,(.005-.004*i)*(1-weight)+y*weight,height+up+.012*slide),push);
    }
    L.press(4,point(palm+.029,.013,.004),axis(.3,0,-1));
    const shake=m.hold*.0042*Math.sin(t*34);
    const pickX=-.025+.016*Math.sin(.82*t)+.011*m.tilt;
    const pickY=stringY(m.string,pickX)+m.sweep+shake;
    const pick=point(pickX,pickY,height+.002+.010*Math.min(1,Math.abs(m.sweep)*16));
    const wrist=point(pickX-.086+.007*m.tilt,pickY+.073,.093+.006*Math.abs(m.tilt));
    const bend=basis(V(.70,-.654,-.25-.10*heat),V(-.62,-.69,.06));
    miss=Math.max(miss,R.gripAt(pick,wrist,axis(-1,-.48,.21),spin.clone().multiply(bend)));
    R.press(0,pick.clone().add(axis(-.006,.010,.011)),axis(.50,-.45,.56));
    R.press(4,pick.clone().add(axis(-.011,.016,.018)),axis(.47,.67,.22));
    for(let i=1;i<4;i++){
      const a=i/4;
      R.finger(i,0,axis(.54-.23*a,-.88,-.14));
      R.finger(i,1,axis(.04-.30*a,-.28,-.85));
      R.finger(i,2,axis(-.26,.41,-.35));
    }
    return {miss,pick,left:point(x,y,height),right:pos(R.hand),wrist:pos(L.hand)};
  };
}
const piHalf=x=>Math.PI*.87*x;
