import {T,V,sat,sin,cos,pi} from './atelier.js';
import {performer} from './agata-body.js';
import {chosen,colors} from './agata-look.js';
import {electric} from './electric.js';
import {angles,pos,orient,solveLimb,guitarHands} from './guitar-hands.js';

const ease=v=>{v=sat(v);return v*v*(3-2*v)};
const still={impact:0,sweep:0,tilt:0,ring:0,shift:0,hold:0,fret:7,string:2,ordinal:0};
function strap(root){
  const n=32,G=new T.BufferGeometry(),verts=new Float32Array((n+1)*6);
  const a=new T.BufferAttribute(verts,3).setUsage(T.DynamicDrawUsage);
  const ix=[],uv=[];
  for(let i=0;i<=n;i++){
    const j=i*2;
    if(i>0)ix.push(j-2,j-1,j,j,j-1,j+1);
    uv.push(0,i/n,1,i/n);
  }
  G.setIndex(ix);G.setAttribute('position',a);G.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  const mat=new T.ShaderMaterial({side:T.DoubleSide,
    vertexShader:`varying vec2 v;void main(){v=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:`varying vec2 v;void main(){
      float f=abs(v.x-.5);
      float rim=smoothstep(.415,.452,f)*(1.-smoothstep(.475,.499,f));
      float stitch=smoothstep(.37,.4,f)*(1.-smoothstep(.4,.42,f))*step(.34,fract(v.y*78.));
      vec3 base=vec3(.014,.019,.026)+vec3(.019)*(.5+.5*cos(v.x*66.))*(1.-smoothstep(.15,.55,fwidth(v.x)));
      gl_FragColor=vec4(base+vec3(.46,.29,.12)*(.7*rim+stitch),1.);
      #include <colorspace_fragment>
    }`});
  const cloth=new T.Mesh(G,mat);cloth.frustumCulled=false;root.add(cloth);
  const curve=new T.CatmullRomCurve3(Array.from({length:8},()=>V()));
  const p=V(),x=V(),u=V();
  return {dispose(){G.dispose();mat.dispose();cloth.removeFromParent()},draw(body,torso,fit){
    cloth.visible=!fit;if(fit)return;
    const points=curve.points;
    points[0].set(.158,.116,.017).applyQuaternion(body.quaternion).add(body.position);
    points[7].set(-.193,.035,.01).applyQuaternion(body.quaternion).add(body.position);
    const sights=[[.121,.064,.148],[.100,.138,.074],[.097,.161,-.011],[.076,.125,-.109],
      [-.054,-.032,-.131],[-.206,-.103,-.042]];
    for(let i=0;i<6;i++)points[i+1].set(...sights[i]).applyMatrix4(torso.matrixWorld);
    for(let i=0;i<=n;i++){
      const d=i/n;
      curve.getPoint(d,p);
      curve.getTangent(d,u);
      x.set(1,-ease((d-.4)*2)*.73,-.12).normalize();
      x.addScaledVector(u,-u.dot(x)).normalize().multiplyScalar(.0165);
      a.setXYZ(2*i,p.x-x.x,p.y-x.y,p.z-x.z);
      a.setXYZ(2*i+1,p.x+x.x,p.y+x.y,p.z+x.z);
    }
    a.needsUpdate=true;
  }};
}
function pickModel(root){
  const g=new T.ConeGeometry(.011,.026,3,1),m=new T.MeshBasicMaterial({color:0xe6be83});
  const pick=new T.Mesh(g,m);root.add(pick);
  return {draw(position,rotation){
    pick.visible=!!position;if(!position)return;
    pick.position.copy(position).add(V(-.006,.010,.009).applyQuaternion(rotation));
    pick.quaternion.copy(rotation).multiply(angles(.67,0,-2.62));
    pick.scale.z=.16;
  },dispose(){g.dispose();m.dispose();pick.removeFromParent()}};
}

// Туловище и гитара в координатах площадки. Обе кисти каждый кадр решаются
// от того же положения инструмента, что и камера. Ремень идёт через плечо.
export function bindPlayer(root,model,body){
  const bones={};model.traverse(b=>{if(b.isBone)bones[b.name]=b});
  root.updateMatrixWorld(true);
  const hands=guitarHands(bones);
  const legs=['R','L'].map(side=>solveLimb(...['Hip','Knee','Foot'].map(n=>bones[n+'_'+side])));
  const pelvis=bones.Pelvis,origin=pelvis.position.clone(),chest=bones.Spine_1;
  return function pose(t,b,s,fit){
    root.rotation.y=0;root.updateMatrixWorld(true);
    const heat=fit?0:(s.bodyPower??s.power),m=fit?still:s.motion;
    const sway=sin(b*pi*.5-.4),bodyBeat=.5+.5*cos(b*2*pi-.62);
    const accent=m.recoil??0,rock=heat*(.23+.77*heat);
    const breath=sin(t*2.41),swing=sin(b*pi*.25-.19);
    const step=fit?.19*fit.step:0;
    const hip=[.026*sway*(.37+heat)-step*.21,-.022-.016*heat-.033*rock*bodyBeat-.009*accent+.003*breath-.09*step,.018*step-.004];
    const bend=.046+.145*rock+.021*breath+.053*heat*bodyBeat;
    const turn=.082*swing+.046*heat*sin(b*pi*.5+.7);
    const roll=.035*sway*(1+heat)-.033*accent;
    const base=angles(.01+.027*heat,-.062+.069*swing,-.029*sway);
    const torso=[bend,turn,roll];
    pelvis.position.copy(origin).add(V(...hip));pelvis.quaternion.copy(base);
    root.updateMatrixWorld(true);
    orient(bones.Spine_0,angles(bend*.5,turn*.45,roll*.66));
    orient(chest,angles(...torso));
    for(const side of ['L','R'])orient(bones['Collar_'+side],angles(bend*.91,turn,roll+.051*accent*(side==='L'?1:-1)));
    const glance=fit?0:ease(sin(b*pi/8+.51)*.93+.37)+.33*sat(m.shift/6);
    const drive=Math.min(1,heat*1.1);
    const gaze=[.025+.32*glance+.19*drive*bodyBeat+.045*accent+.028*breath,
      .34*glance-.105+.094*sin(t*.71)-.062*rock,.052*sin(b*pi*.5-.4)-.035*accent];
    orient(bones.Neck,angles(.5*gaze[0],.52*gaze[1],.54*gaze[2]));
    orient(bones.Head,angles(...gaze));
    model.updateWorldMatrix(true,true);
    for(let i=0;i<2;i++){
      const side=i?1:-1;
      const x=side*(fit?.102:.156),z=(fit?-.028:i?-.056:.060)+(i?0:step);
      const lift=fit&&!i?.061*fit.step:0;
      const tap=!i&&!fit?.013*rock*(1-bodyBeat):0;
      legs[i](V(x,.15285+lift+tap,z),V(.42*side,.02,1),angles(tap*6.8,side*.18,.012*side));
    }
    body.visible=!fit;
    const neck=.288+.053*swing+.032*accent+.131*rock+.024*sin(t*2.31);
    const y=.947+hip[1]+.014*rock*sway+.011*accent;
    body.position.set(-.062+hip[0]+.018*turn,y,.162+.071*bend);
    body.rotation.set(-.108+.028*breath,.078+turn*.65,neck,'YXZ');
    const marks=hands(body,m,t,heat,fit);
    const head=pos(bones.Head),eye=V(0,.084,.085).applyMatrix4(bones.Head.matrixWorld);
    const shoulder=pos(chest);
    return {bones,head,eye,shoulder,hip,gaze,chest:torso,marks,neck};
  };
}

export function guitarist(studio,scene){
  const root=new T.Group();root.name='Агата · Гитара';root.visible=false;scene.add(root);
  const fretboard=electric(studio,root),strapMesh=strap(root),pick=pickModel(root);
  const body=fretboard.root;
  const life=new AbortController(),color=V(),base=V(),low=V(),high=V();
  let active,pose,previous=-1,glow=true;
  const updateStyle=({index,glow:enabled})=>{
    glow=enabled;
    base.fromArray(colors[index]||colors[0]);
    low.fromArray([[.15,.50,.84],[.16,.29,.69],[.22,.47,.86],[.70,.22,.46]][index]||[.14,.42,.8]);
    high.fromArray([[1,.11,.027],[.48,.93,1],[1,.24,.47],[1,.63,.17]][index]||[1,.11,.027]);
  };
  updateStyle(chosen());
  globalThis.addEventListener('agata-light',e=>updateStyle(e.detail),{signal:life.signal});
  const ready=performer(life.signal,studio).then(asset=>{
    if(life.signal.aborted){asset.release();return}
    active=asset;root.add(asset.root);pose=bindPlayer(root,asset.root,body);
  }).catch(e=>{if(!life.signal.aborted)console.warn('Модель Агаты',e)});
  function play(t,b,s,fit=null){
    if(!pose)return null;
    root.visible=true;
    const reduced=!!s.reduced,m=s.motion;
    const repeat=t<previous||t-previous>.22;previous=t;
    const heat=fit?0:s.power;
    const state=pose(t,b,s,fit);
    const {marks,hip,gaze,chest}=state;
    strapMesh.draw(body,state.bones.Spine_1,fit);
    pick.draw(marks.pick,body.quaternion);
    if(fit||s.menu||reduced)color.copy(base);
    else color.copy(low).lerp(base,ease(heat/.53)).lerp(high,ease((heat-.51)/.41));
    if(!glow)color.copy(base);
    fretboard.update(t,m,heat,color);
    if(fit)root.rotation.y=fit.turn;
    active.frame(t,{hip,chest,gaze,down:fit?0:m.impact,mouth:0,stageColor:color,heat},repeat,reduced);
    active.light(heat);
    const point=(x,y,z)=>V(x,y,z).applyQuaternion(body.quaternion).add(body.position);
    return {eye:state.eye,neck:point(.33,0,.048),pick:marks.pick||body.position,
      bridge:point(-.094,0,.048),fret:marks.left||body.position,tip:point(.61,0,.021),
      center:body.position,miss:marks.miss,light:color,angle:state.neck};
  }
  function dispose(){
    life.abort();root.removeFromParent();active?.release();active=null;pose=null;
    pick.dispose();strapMesh.dispose();fretboard.dispose();root.clear();
  }
  return {root,play,ready,dispose,get loaded(){return !!pose}};
}
