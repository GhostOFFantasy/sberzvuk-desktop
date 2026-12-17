import {dress} from './dress.js';
import {T,V,texture,pi,sin,cos,sat} from './atelier.js';
import {glove,suitVolumes} from './gloves.js';
import {seatY,ankleY,heelDrop} from './phrases.js';
import {fabric,fitMotion} from './fabric.js';
import {tailRig} from './tail.js';
import {suspension} from './inertia.js';
import {GLTFLoader} from '../vendor/addons/loaders/GLTFLoader.js';

// Sugar Fortnite — photon (that one larry). Происхождение и изменения в sugar-credit.txt.
const Q=()=>new T.Quaternion(),tau=pi*2;
const rot=(x,y,z)=>Q().setFromEuler(new T.Euler(x,y,z,'YXZ'));
const smooth=v=>{v=sat(v);return v*v*(3-2*v)};
const bell=(v,c,w)=>smooth(1-Math.abs(v-c)/w);
const position=n=>V().setFromMatrixPosition(n.matrixWorld);
const world=n=>Q().setFromRotationMatrix(n.matrixWorld);
function orient(b,q){
  b.quaternion.copy(world(b.parent)).invert().multiply(q);
  b.updateMatrix();b.matrixWorld.multiplyMatrices(b.parent.matrixWorld,b.matrix);
}
// Аналитическая обратная кинематика. Сохраняем ориентацию локальных осей из файла.
function chain(root,joint,end){
  const a=position(joint).sub(position(root)),b=position(end).sub(position(joint));
  const l=a.length(),r=b.length(),base=world(root),second=world(joint),last=world(end);
  a.normalize();b.normalize();
  return (target,pole,endRotation,contact)=>{
    const o=position(root),d=target.clone().sub(o),dist=Math.min(l+r-.0001,Math.max(.035,d.length()));
    d.normalize();pole.addScaledVector(d,-d.dot(pole)).normalize();
    const projection=(l*l+dist*dist-r*r)/(2*dist),lift=Math.sqrt(Math.max(0,l*l-projection*projection));
    const upper=pole.multiplyScalar(lift).addScaledVector(d,projection);
    const lower=d.multiplyScalar(dist).sub(upper);
    orient(root,Q().setFromUnitVectors(a,upper.normalize()).multiply(base));
    const forearm=Q().setFromUnitVectors(b,lower.normalize());
    orient(joint,forearm.clone().multiply(second));
    if(end.name.includes('Hand_'))endRotation=forearm.multiply(last).multiply(endRotation);
    if(contact){
      // Локальная ось Y направлена по пальцам. Ограничиваем сгиб запястья.
      const axis=V(0,1,0).applyQuaternion(endRotation);
      const delta=Q().setFromUnitVectors(axis,contact.along);
      const strength=Math.min(1,1.36/Math.max(.001,delta.angleTo(Q())));
      endRotation.premultiply(Q().slerp(delta,contact.weight*strength));
    }
    orient(end,endRotation||last);
  };
}
// Гарнитура движется вместе с маской. Координаты в исходных осях Head.
// Дужка охватывает висок под конфетами. Капсюль смещён от центра улыбки.
function headset(studio,head){
  const m=studio.build(head),ink=0x171323,copper=0xeb9d60,rose=0xff5569;
  m.obj.name='NovaHeadset';
  m.curve(ink,[[.104,.087,.07],[.13,.061,.05],[.144,.042,.009],
    [.134,.023,-.026],[.107,.018,-.064],[.063,.01,-.109],[.038,.009,-.122]],
    [.0039,.004,.0026,.0023,.0027],.52,undefined,8,26);
  m.orb(ink,[.141,.044,.008],[.011,.023,.02],null,.33);
  m.drum(copper,[.152,.044,.008],[.014,.003,.014],[0,0,pi/2],.75);
  m.drum(ink,[.154,.044,.008],[.011,.003,.011],[0,0,pi/2],.42);
  m.orb(rose,[.156,.044,.008],[.0019,.0044,.0044],null,1.3);
  m.rod(copper,[.046,.009,-.119],[.036,.009,-.123],.0045,.77);
  m.orb(0x201c2b,[.031,.009,-.125],[.0128,.0095,.0095],[0,-.32,0],.17);
  m.end();
}
function lamp(scene,x,y,z,color,intensity){
  const light=new T.DirectionalLight(color,intensity);light.position.set(x,y,z);scene.add(light);return light;
}
function attach(actor,model,studio,feline,formal){
  const bones={},rest=new Map(),jewels=[],surface=[];
  const voice={value:0},blink={value:0};
  const strain={value:new T.Vector2()};
  const soft={value:Array.from({length:4},()=>V())};
  const anchors={hip:V(),shoulder:V(),eye:V(),hand:V(),tail:V(),lens:V()};
  const tissue=soft.value.map((_,i)=>[0,1,2].map(axis=>
    suspension((i<2?3.65:4.42)+.18*axis,i<2?.79:.84,[.009,.012,.008][axis])));
  const sway=suspension(2.94,.72,.11),coatLift=suspension(3.62,.68,.094);
  const bauble=suspension(4.65,.42,.072);
  model.traverse(n=>{
    if(n.isBone){
      const name=n.name.replace(/_\d+$/,'').replace(/^bip_/,'');
      bones[name]=n;rest.set(n,n.quaternion.clone());
      if(name.startsWith('HeadCandy'))jewels.push(n);
    }
    if(!n.isMesh)return;
    n.frustumCulled=false;
    const mat=n.material;
    if(!feline||mat.name!=='Sugar_Body_Glow_PBR'){mat.metalness=.56;mat.roughness=.84}
    mat.emissiveIntensity=.34;
    if(mat.name.includes('Head')){
      // Локальная деформация геометрии маски до применения костей, без подмены текстуры.
      mat.onBeforeCompile=shader=>{
        shader.uniforms.sing=voice;shader.uniforms.blink=blink;
        shader.vertexShader='uniform float sing,blink;\n'+shader.vertexShader.replace('#include <begin_vertex>',`
          #include <begin_vertex>
          float front=smoothstep(.018,.057,position.z);
          float smile=position.y-1.317-.021*pow(abs(position.x)/.08,2.);
          float mouth=front*(1.-smoothstep(.012,.034,abs(smile)))*(1.-smoothstep(.05,.08,abs(position.x)));
          transformed.y+=mouth*(smile-.007)*.64*sing;
          float eye=position.y-1.366;
          transformed.y-=eye*(1.-smoothstep(.015,.033,abs(eye)))*front*blink*.72;
        `);
      };
    }
    if(!formal&&!feline&&mat.name==='Sugar_Tail'){
      mat.onBeforeCompile=shader=>garment.shader(shader,true);
    }
    if(!formal&&mat.name==='Sugar_Body_Glow_PBR'){
      mat.customProgramCacheKey=()=>feline?'sugar-feline':'sugar-classic';
      // Сатин основной Sugar из версии 15 с ровной передней панелью.
      if(!feline){
        mat.normalScale.multiplyScalar(.38);
        mat.metalness=.31;mat.roughness=.91;
      }
      // Отдельная карта переплетения с фильтрацией при взгляде вдоль поверхности.
      if(mat.normalMap)mat.normalMap.anisotropy=4;
      // Отдельные веса в исходных координатах костюма. Шейдер применяет
      // смещение до привязки к скелету. Хвост и голова имеют свои материалы.
      mat.onBeforeCompile=shader=>{
        if(feline)fabric(shader,studio.tones);
        else garment.shader(shader);
        fitMotion(shader,soft,strain);
      };
    }
    surface.push(mat);
  });
  const B=k=>bones[k],adjust=(k,x,y,z)=>{const n=B(k);n.quaternion.copy(rest.get(n)).multiply(rot(x,y,z))};
  actor.add(model);actor.updateMatrixWorld(true);
  const pelvis=B('Pelvis'),origin=pelvis.position.clone();
  headset(studio,B('Head'));
  const garment=!feline&&!formal?dress(model,bones):null;
  actor.userData.releaseDress=()=>garment?.dispose();
  const legs=[],arms=[],feet=[],digits=[],bases=new Map();
  // У костей Sugar разные локальные оси. Поворот таза, груди и головы
  // задаём относительно исходной позы в единой системе координат.
  const spine=['Spine_0','Spine_1','Neck','Head','Collar_L','Collar_R'];
  for(const id of spine)bases.set(id,world(B(id)));
  function pose(id,angles){orient(B(id),rot(...angles).multiply(bases.get(id)))}
  const start=actor.position.clone();
  const tail=tailRig(bones,orient),translation={start,offset:V()};
  const upper=B('Spine_1');
  const invBase=pelvis.matrixWorld.clone().invert(),invTop=upper.matrixWorld.clone().invert();
  function onSuit(x,y,z){
    const p=V(x,y,z).add(start);
    const top=p.clone().applyMatrix4(invTop).applyMatrix4(upper.matrixWorld);
    return p.applyMatrix4(invBase).applyMatrix4(pelvis.matrixWorld).lerp(top,smooth((y-.89)/.188));
  }
  const response=soft.value.map(()=>V());
  const vertical=V(0,1,0),heading=Q(),unturn=Q(),pivot=V(),travel=V();
  const settleWrist=[0,1,2].map(()=>suspension(6.7,.88,.036));
  function trace(s,wrist,pole){
    if(!s.touch)return;
    // Ключи в исходной позе Sugar. Скользим от ключицы по груди, талии, внешней
    // части бедра. Пальцы отстают от запястья при выходе из движения.
    const u=Math.min(1,s.trace),v=Math.max(0,s.trace-1),curve=sin(pi*u);
    const x=.117+.086*u+.018*curve-.048*v+.018*sin(pi*v);
    const y=1.157-.277*u-.04*v;
    const z=.141-.165*u+.063*curve-.135*v;
    const goal=onSuit(x,y,z);
    if(s.turn){
      // При развороте ладонь огибает бедро с внешней стороны.
      const hip=position(B('Hip_L')),knee=position(B('Knee_L'));
      goal.lerp(hip.lerp(knee,.138).add(V(.126,.033,-.074)),s.turn*(.45+.53*(s.bow||0)));
    }
    if(s.thigh){
      const hip=position(B('Hip_L')),knee=position(B('Knee_L'));
      goal.lerp(hip.lerp(knee,.48).add(V(.096,.072,.037)),s.thigh);
    }
    goal.addScaledVector(response[1],.75*(1-u)).addScaledVector(response[3],.8*u);
    // Переход из поднятой руки к бедру ведём сбоку, иначе локоть
    // меняет сторону при прохождении запястья около плечевого сустава.
    const arc=4*s.touch*(1-s.touch)*smooth((wrist.y-goal.y+.12)/.51);
    wrist.lerp(goal,s.touch);
    wrist.x+=.138*arc;wrist.z+=.123*arc;
    pole.lerp(V(1.14,-.44+.61*u,-.59-.77*v),s.touch);
    pole.z-=.48*arc;
    const along=V(-.87+.7*u+.24*curve-.31*v,-.56-.57*u,.05-.16*u+.15*v).normalize();
    along.applyQuaternion(rot(...s.chest).slerp(rot(...s.base),u));
    if(s.thigh){
      const dir=position(B('Knee_L')).sub(position(B('Hip_L'))).normalize();
      along.lerp(dir,s.thigh).normalize();
    }
    if(s.turn)along.lerp(V(-.2,-.92,.17),s.turn*.82).normalize();
    if(s.stroke){
      // Заводим кисть от бокового шва. Угол и длина движения
      // ограничены реальным вылетом руки от плеча.
      const k=s.stroke*s.sensual;
      const anchor=position(B('Hip_L'));
      const sweep=smooth((s.phrase.p-3.13)/1.98);
      const hand=anchor.add(V(.112-.022*s.stroke+.012*sweep,
        .048+.053*s.bow-.07*sweep,-.046-.038*s.bow-.012*sin(pi*sweep)));
      wrist.lerp(hand,k);
      pole.lerp(V(.99,.31,-.27),k);
      along.lerp(V(-.52,-.41-.33*sweep,-.74+.087*sweep).normalize(),k).normalize();
    }
    return {along,weight:s.touch};
  }
  for(const side of ['R','L']){
    const n=k=>B(k+'_'+side);
    legs.push(chain(n('Hip'),n('Knee'),n('Foot')));
    arms.push(chain(n('UpperArm'),n('LowerArm'),n('Hand')));
    feet.push(world(n('Foot')));digits.push(world(n('Toe')));
  }
  const shade=texture(128,128,ctx=>{
    const g=ctx.createRadialGradient(64,64,0,64,64,64);
    g.addColorStop(0,'#040214ef');g.addColorStop(1,'#04021400');
    ctx.fillStyle=g;ctx.fillRect(0,0,128,128);
  });
  const shadows=[0,1,2].map((_,i)=>{
    const mesh=new T.Mesh(new T.PlaneGeometry(i?.177:1.31,i?.356:.56),new T.MeshBasicMaterial({map:shade,transparent:true,opacity:i?.93:.66,depthWrite:false}));
    mesh.rotation.x=-pi/2;actor.add(mesh);return mesh;
  });
  const toes=['R','L'].map(side=>B('Foot_'+side).position.length()+B('Knee_'+side).position.length());
  const gloves=['R','L'].map(side=>glove(bones,side));
  // При перекате плюсна остаётся над полом. Обе задачи для таза и
  // лодыжки пользуются одной и той же высотой опоры.
  function supportHeight(f){
    const pitch=f.tilt,tip=pitch-(f.toe||0);
    if(formal){
      // В исходном GLB опора на каблук и носок ботинка. Положение
      // голеностопа и шарнира пальцев отличается от модели без обуви.
      const heel=.11618*cos(pitch)-.020*sin(pitch);
      const sole=.11548*cos(pitch)+.100*sin(pitch);
      const front=.07451*cos(pitch)+.05792*sin(pitch)+.041*cos(tip)+.060*sin(tip);
      return Math.max(.11618+f.lift,heel,sole,front);
    }
    const ball=.104*sin(pitch)+.043*(cos(pitch)-1);
    const toe=ball+.054*sin(tip)+.018*(cos(tip)-1);
    return ankleY+Math.max(f.lift,ball,toe,-.033*sin(pitch));
  }
  function settle(foot,leg){
    const side=leg?'L':'R',hip=position(B('Hip_'+side)).sub(start);
    const dx=hip.x-foot.x,dz=hip.z-foot.z;
    const height=Math.sqrt(Math.max(.085,(toes[leg]-.003)**2-dx*dx-dz*dz));
    return hip.y-height-supportHeight(foot);
  }
  function sync(bone){
    bone.updateMatrix();bone.matrixWorld.multiplyMatrices(bone.parent.matrixWorld,bone.matrix);
  }
  // Эллипсоиды следуют за костями и оставляют свободное место для перчатки.
  function deflect(p,center,rx,ry,rz){
    const d=p.clone().sub(center);
    const dist=Math.hypot(d.x/rx,d.y/ry,d.z/rz);
    if(dist<1&&dist>1e-5)p.addScaledVector(d,1/dist-1);
  }
  function rightHand(t,s,body,top,seat,volumes){
    const target=V(...s.right).applyAxisAngle(V(0,1,0),s.chest[1]*.83).add(body);
    const pole=V(-.88,-.54,-.54);
    const palm=rot(.02,.13*s.swing,-.08);
    const along=V(-.28,-.92,.1);
    const {support,reach,brush,lift,open}=s.gesture;
    if(lift){
      pole.lerp(V(-1,-.38,-.47),lift);
      // По широкой дуге кисть проходит горизонталь без смены оси.
      along.set(-sin(2.94*lift+.23),-cos(2.94*lift+.23),.21+.18*lift);
    }
    if(open){
      along.lerp(V(-.7,.18,.76),open);
      pole.lerp(V(-.61,-1,-.21),open);
    }
    if(brush){
      const chest=onSuit(-.106+.038*brush,1.112,.149);
      target.lerp(chest,brush);
      const arc=4*brush*(1-brush);
      target.z+=.076*arc;target.x-=.03*arc;
      pole.lerp(V(-.81,-.98,-.25),brush);
      along.lerp(V(.89,.38,-.12),brush);
    }
    if(support){
      const thigh=position(B('Hip_R')),dir=position(B('Knee_R')).sub(thigh);
      const outward=V(-.64,.35,.77);
      outward.addScaledVector(dir,-outward.dot(dir)/dir.lengthSq()).normalize();
      thigh.addScaledVector(dir,reach).addScaledVector(outward,.112-.033*reach*reach);
      target.lerp(thigh,support);
      pole.lerp(V(-1,.11,-.48),support);
      along.lerp(dir.normalize().addScaledVector(outward,.025),support);
    }
    deflect(target,position(B('Head')),.179,.146,.15);
    deflect(target,top,.145,.147,.13);
    deflect(target,onSuit(0,.962,0),.146,.146,.109);
    deflect(target,seat,.191,.162,.148);
    const hip=position(B('Hip_R')),knee=position(B('Knee_R'));
    deflect(target,hip.lerp(knee,.48),.092,.106,.091);
    deflect(target,knee,.082,.084,.085);
    // Вверх кисть ведём через боковую дугу, избегая разворота предплечья.
    target.x-=.056*4*lift*(1-lift)+.035*4*support*(1-support);
    gloves[0](t,s,arms[0],target,pole,palm,{along:along.normalize(),weight:.38+.57*Math.max(support,brush,open,lift)},volumes);
  }
  return function move(t,beat,s,reset=false,reduced=false){
    actor.rotation.y=0;actor.position.copy(start);
    const passion=s.sensual||0,chair=s.stool||0;
    const phase=beat*pi*.5,{down,drive,curve,hip,reach,swing}=s;
    pelvis.position.copy(origin).add(V(...hip));
    if(!formal)pelvis.position.y-=heelDrop;
    pelvis.quaternion.copy(rot(...s.base)).multiply(rest.get(pelvis));
    // Движение таза ограничиваем длиной обеих ног. У опорной пятки нет
    // вертикального смещения даже при широком шаге и высоком плече таза.
    actor.updateMatrixWorld(true);
    // Для наклона на прямых ногах решаем высоту по обеим лодыжкам.
    // Малая коррекция крена компенсирует разницу длин при переносе веса.
    const extend=s.extend||0;
    if(extend>0){
      const difference=settle(s.foot[1],1)-settle(s.foot[0],0);
      const bank=Math.max(-.115,Math.min(.115,-difference/.1536));
      pelvis.quaternion.premultiply(rot(0,0,bank*extend));
      sync(pelvis);sync(B('Hip_R'));sync(B('Hip_L'));
    }
    const limit=Math.max(settle(s.foot[0],0),settle(s.foot[1],1));
    const drop=Math.max(0,limit)+Math.min(0,limit)*extend+.0011*extend;
    if(drop!==0){
      pelvis.position.y-=drop;sync(pelvis);
      sync(B('Hip_R'));sync(B('Hip_L'));
    }
    pose('Spine_0',s.waist);pose('Spine_1',s.chest);
    const gaze=[...s.gaze];gaze[1]+=.52*s.focus;
    const neck=s.chest.map((v,i)=>v*.51+gaze[i]*.49);
    pose('Neck',neck);pose('Head',gaze);
    pose('Collar_L',[s.chest[0],s.chest[1]-.095*reach,s.chest[2]+.315*reach+s.shrug]);
    const raise=s.gesture.lift;
    pose('Collar_R',[s.chest[0],s.chest[1]+.079*raise,s.chest[2]-.324*raise+s.shrug]);
    sync(B('UpperArm_L'));sync(B('UpperArm_R'));
    const body=position(B('Collar_L')).lerp(position(B('Collar_R')),.5);
    const top=onSuit(0,1.09,.025),seat=onSuit(0,.79,-.025);
    // Считаем ускорение в пространстве сцены, включая реальное перемещение
    // между метками и вращение вокруг опорной ноги. Скелет пока в локальной позе.
    const path=s.path,spin=s.spin>0&&s.spin<1?s.spinAngle:0;
    heading.setFromAxisAngle(vertical,spin+(path?.yaw||0));
    unturn.copy(heading).invert();
    pivot.set(s.foot[0].x,0,s.foot[0].z);
    travel.copy(pivot).sub(pivot.applyAxisAngle(vertical,spin));
    if(path){travel.x+=path.x;travel.z+=path.z}
    const restart=reset||reduced;
    if(!formal)for(let i=0;i<4;i++){
      const sign=i%2?1:-1,front=i<2;
      const anchor=front?onSuit(.055*sign,1.097,.097):onSuit(.088*sign,.797,-.091);
      anchor.sub(start).applyQuaternion(heading).add(travel);
      const [x,y,z]=tissue[i];
      const motion=response[i].set(x(t,anchor.x,restart),y(t,anchor.y,restart),z(t,anchor.z,restart));
      motion.applyQuaternion(unturn).multiplyScalar((.54+.46*passion)*(1-(front?.15:.85)*chair));
      const basis=rot(...(front?s.chest:s.base));
      const local=soft.value[i].copy(motion).applyQuaternion(basis.clone().invert());
      local.z+=local.y*(front?-.19:.26);
      local.clampLength(0,front?.012:.011);
    }
    const drag=sway(t,seat.x+.14*sin(spin),restart);
    const jewel=bauble(t,body.y+.13*gaze[2],restart);
    for(let i=0;i<2;i++){
      const side=2*i-1,f=s.foot[i];
      const foot=rot(f.tilt,f.yaw,0).multiply(feet[i]);
      legs[i](V(f.x,supportHeight(f),f.z).add(start),V(.15*side+f.yaw*.53+.11*curve+(f.knee||0),0,1),foot);
      orient(B(i?'Toe_L':'Toe_R'),rot(f.tilt-(f.toe||0),f.yaw,0).multiply(digits[i]));
      if(!formal){
        const key=i?'L':'R',knee=position(B('Knee_'+key));
        const thigh=knee.clone().sub(position(B('Hip_'+key))).normalize();
        const shin=position(B('Foot_'+key)).sub(knee).normalize();
        const angle=Math.max(0,1-thigh.dot(shin));
        strain.value.setComponent(i,smooth(Math.sqrt(.65*angle))*(1-.46*sat(f.lift/.085)));
      }
      const offset=formal?.043:.056;
      shadows[i+1].position.set(f.x+offset*sin(f.yaw),.003,f.z+offset*cos(f.yaw));
      shadows[i+1].rotation.order='YXZ';shadows[i+1].rotation.y=f.yaw;
      shadows[i+1].material.opacity=.89*Math.exp(-12*f.lift);
    }
    shadows[0].position.set(hip[0],.002,hip[2]);
    const volumes=suitVolumes(bones,onSuit);
    rightHand(t,s,body,top,seat,volumes);
    const wrist=V(...s.hand);
    wrist.applyAxisAngle(V(0,1,0),s.chest[1]*.64);
    wrist.add(body);wrist.y+=s.shrug*.071;
    const palm=rot(-.12+.18*sin(phase*2-.37),s.twist,.16*curve+.069*swing);
    const pole=V(.87,-.76+.52*reach,-.85);
    let contact=trace(s,wrist,pole);
    if(s.support){
      const support=s.support;
      wrist.lerp(V(.266,seatY+.044,-.234).add(start),support);
      pole.lerp(V(.88,.09,-.76),support);
      contact={weight:support,along:V(.44,-.21,.86).normalize()};
    }
    for(let i=0;i<3;i++){
      const delta=settleWrist[i](t,wrist.getComponent(i)-body.getComponent(i),restart);
      wrist.setComponent(i,wrist.getComponent(i)+.69*delta*(1-.76*s.touch)*(1-(s.support||0)));
    }
    deflect(wrist,top,.16,.153,.129);
    deflect(wrist,onSuit(0,.97,0),.136,.129,.114);
    deflect(wrist,seat,.201,.166,.158);
    deflect(wrist,position(B('Head')),.187,.153,.155);
    if(passion){
      for(const side of ['L','R']){
        const hip=position(B('Hip_'+side)),knee=position(B('Knee_'+side));
        deflect(wrist,hip.lerp(knee,.43),.094,.092,.105);
        deflect(wrist,knee,.081,.082,.084);
      }
      if(s.chair&&wrist.z<start.z-.117)wrist.y=Math.max(wrist.y,seatY*s.chair+.039);
    }
    if(path?.up){
      const {up,dip,style,p}=path;
      const shoulder=position(B('UpperArm_L'));
      const toGrip=V(-.012+.085*dip*style+.019*sin(1.59*p),.064-.255*dip,.416-.056*dip);
      // Локоть остаётся немного согнутым. Ладонь выходит сбоку маски.
      wrist.lerp(shoulder.add(toGrip),up);
      wrist.x+=.115*4*up*(1-up);
      pole.lerp(V(.54,-.91,-.22),up);
      const along=V(-.51,.76-.31*dip,.46).normalize();
      if(contact){
        contact.along.lerp(along,up).normalize();
        contact.weight+=(1-contact.weight)*up;
      }else contact={weight:up,along};
    }
    gloves[1](t,s,arms[1],wrist,pole,palm,contact,volumes);
    if(formal){
      // Обе фалды следуют за шагом и разворотом, с задержкой к нижнему краю.
      const flutter=coatLift(t,seat.y,restart);
      for(const side of ['L','R'])for(let i=0;i<4;i++){
        adjust('Drape_'+i+'_'+side,.124*sin(phase*2-i*.48)*drive+.069*s.pivot+.93*flutter,
          .077*swing+drag,(side==='R'?-1:1)*(.058+.05*curve));
      }
    }
    for(let i=0;i<jewels.length;i++){
      const n=jewels[i];n.quaternion.copy(rest.get(n)).multiply(rot(.096*down+1.92*jewel,.047*sin(t*3+i),.105*sin(phase*2+i)*drive+.44*drag));
    }
    // Поворот относительно опорной пятки.
    actor.rotation.y=spin;
    if(spin){
      pivot.set(s.foot[0].x,0,s.foot[0].z);
      actor.position.add(pivot).sub(pivot.applyQuaternion(actor.quaternion));
    }
    translation.offset.copy(actor.position);
    if(path){translation.offset.x+=path.x;translation.offset.z+=path.z}
    tail(t,phase,s,actor.rotation.y+(path?.yaw||0),translation,reset,reduced);
    anchors.hip.copy(position(pelvis)).sub(start);
    anchors.shoulder.copy(body).sub(start);
    anchors.eye.copy(position(B('Head'))).sub(start);
    anchors.hand.copy(position(B('Hand_L'))).sub(start);
    anchors.tail.copy(position(B('Tail_3'))).sub(start);
    if(path){
      // Центр объектива над короткой рукояткой. Единая система координат
      // для скелета, света и камеры во время поворота и передачи.
      anchors.lens.copy(anchors.hand).add(V(-.074-.036*path.dip,.173,.046-.081*path.dip));
      actor.rotation.y+=path.yaw;
      actor.position.x+=path.x;actor.position.z+=path.z;
      const delta=actor.position.clone().sub(start);
      for(const point of Object.values(anchors))point.applyQuaternion(actor.quaternion).add(delta);
    }
    garment?.frame(t,s,reset,reduced);
    voice.value=s.mouth;
    const eyes=(t+1000)%7.91;
    blink.value=Math.max(bell(eyes,2.17,.112),bell(eyes,5.76,.097),bell(eyes,6.14,.076)*.69);
    for(const m of surface)m.emissiveIntensity=m.name.includes('Head')?.53+.69*s.mouth+.24*(s.beckon||0):formal?.17+.19*down:.104+.12*down;
    return anchors;
  };
}
export function singer(studio,scene){
  const center=V(0,0,1.45);
  let root=new T.Group();
  root.position.copy(center);
  scene.add(new T.HemisphereLight(0xffebfa,0x8376ca,1.31));
  const key=lamp(scene,-1.4,1.24,2.6,0xffe6d3,2.28);
  const left=lamp(scene,-2.47,1.82,-1.96,0x6bbaff,3.24),right=lamp(scene,2.3,1.16,-.86,0xff60af,2.61);
  const fill=lamp(scene,0,2,4,0xffeee6,1.36);
  const rim=lamp(scene,0,2,-3,0xffbcdb,1.12);
  const pearl=new T.Color(0xffe6d3),amber=new T.Color(0xffa973);
  // В сцене только одна исполнительница. Второй GLB загружается по запросу.
  const variants=new Map(),loader=new GLTFLoader();
  let current=null,closed=false,passion=0,revision=0,restart=false;
  function release(obj){
    obj.userData.releaseDress?.();
    const disposed=new Set();
    function free(resource){
      if(!resource||resource===studio.material||disposed.has(resource))return;
      disposed.add(resource);
      if(resource.isTexture)resource.source.data?.close?.();
      resource.dispose();
    }
    obj.removeFromParent();
    obj.traverse(n=>{
      if(!n.isMesh)return;
      free(n.skeleton);free(n.geometry);
      for(const m of Array.isArray(n.material)?n.material:[n.material]){
        for(const value of Object.values(m))if(value?.isTexture)free(value);
        free(m);
      }
    });
  }
  function load(feline){
    if(variants.has(feline))return variants.get(feline);
    const url=feline?new URL('./sugar.glb',import.meta.url).href:new URL('./sugar-classic.glb',import.meta.url).href;
    const pending=loader.loadAsync(url).then(({scene:model})=>{
      if(closed){release(model);return null}
      const actor=new T.Group();
      actor.position.copy(center);
      actor.name=feline?'SugarFeline':'SugarClassic';
      try{
        // Высота опоры зависит от костюма, а не от режима выступления.
        let formal=false;
        model.traverse(n=>{if(n.isMesh&&n.material.name.includes('Tuxedo'))formal=true});
        return {actor,feline,formal,move:attach(actor,model,studio,feline,formal)};
      }catch(error){
        if(!model.parent)release(model);
        release(actor);
        throw error;
      }
    }).catch(error=>{
      variants.delete(feline);
      if(!closed)console.warn('Не удалось загрузить Sugar',error);
      return null;
    });
    variants.set(feline,pending);
    return pending;
  }
  function mount(entry){
    root.removeFromParent();
    current=entry;root=entry.actor;
    scene.add(root);
    restart=true;passion=0;
  }
  const ready=load(false).then(entry=>{
    if(!closed&&!current&&entry)mount(entry);
  });
  async function select(feline){
    const id=++revision;
    if(closed)return false;
    if(current?.feline===feline)return true;
    const entry=await load(feline);
    if(closed||revision!==id||!entry)return false;
    if(entry!==current)mount(entry);
    return true;
  }
  return {get root(){return root},center,ready,select,get loaded(){return !!current},
    get barefoot(){return current?.formal===false},
    get feline(){return current?.feline===true},light(camera,heat){
    const dir=camera.position.clone().sub(root.position);dir.y=0;dir.normalize();
    fill.position.set(dir.x*3,1.8,dir.z*3);fill.intensity=1.03+.48*heat-.23*passion;
    key.color.copy(pearl).lerp(amber,.61*passion);
    key.intensity=2.28-.37*passion;
    left.color.copy(studio.tones.left.value);right.color.copy(studio.tones.right.value);
    rim.position.set(-dir.x*2.7,1.91,-dir.z*2.7);rim.color.copy(studio.tones.left.value);rim.intensity=1.38+heat+1.52*passion;rim.color.lerp(amber,.84*passion);
  },move(t,beat,pose,reset,reduced){
    passion=pose.sensual||0;
    const fresh=reset||restart;restart=false;
    return current?.move(t,beat,pose,fresh,reduced);
  },dispose(){
    closed=true;revision++;root.removeFromParent();
    for(const pending of variants.values())pending.then(entry=>{if(entry)release(entry.actor)});
    variants.clear();current=null;
  }};

}

