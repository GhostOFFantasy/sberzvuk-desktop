// node scripts/test-plastika.mjs [карта Резонанса в JSON]
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {T,V} from '../src/renderer/resonance/atelier.js';
import {conductor} from '../src/renderer/resonance/director.js';
import {choreography} from '../src/renderer/resonance/choreography.js';
import {perform} from '../src/renderer/resonance/performance.js';
import {names} from '../src/renderer/resonance/phrases.js';

function score(bpm){
  const sec=b=>60*b/bpm,beats=Array.from({length:145},(_,i)=>sec(i));
  const parts=[[],[],[],[]],duration=sec(144);
  const sections=Array.from({length:18},(_,i)=>{
    const vocal=i%5!==4;
    if(vocal)parts[3].push({t:sec(8*i+.12),hold:sec(6)});
    return {start:sec(i*8),end:sec(i*8+8),role:vocal?i%3?'peak':'verse':'break',lead:vocal?3:1,level:.58};
  });
  return {beats,bpm,bar:4,offset:0,parts,notes:[],events:[],duration,sections};
}
const scenes=new Set();
function check(m,hz,aspect,cinema){
  const camera=new T.PerspectiveCamera(39,aspect,.044,80);
  let pose,grip;
  const takes=new Set();let held=0,turned=false,near=false;
  // Тест режиссуры без GPU. Контакты костей проверяются отдельно в WebView.
  const artist={center:V(),move(t,b,s){
    pose=s;
    const axis=V(0,1,0),path=s.path;
    const hip=V(...s.hip);hip.y+=.865;
    if(path)hip.applyAxisAngle(axis,path.yaw).add(V(path.x,0,path.z));
    const shoulder=hip.clone().add(V(0,.274,.022)),eye=hip.clone().add(V(0,.46,.015));
    const lens=grip=shoulder.clone().add(V(.055,.242-.25*(path?.dip||0),.46));
    return {hip,shoulder,eye,lens,tail:hip.clone().add(V(-.25,.04,-.2)),hand:shoulder,drape:hip};
  }};
  const direct=conductor(artist,camera);
  const opt={boost:0,quality:3,reduced:false,cinema,passion:1};
  const env=[.56,.71,.32,0];let prev=null,max=0,stool=0,spin=0,fix=0;
  let j=-1,previousFoot;
  for(let i=0;i<Math.floor(m.duration*hz);i++){
    const t=i/hz;
    while(j+1<m.beats.length&&m.beats[j+1]<=t)j++;
    const beat=j<0?(t-m.beats[0])*m.bpm/60:j+(t-m.beats[j])/((m.beats[j+1]??m.beats[j]+60/m.bpm)-m.beats[j]);
    const state=direct(t,m,beat,env,opt);
    scenes.add(state.number);
    if(pose.path){
      const path=pose.path;
      if(path.own===1){
        held++;
        assert(camera.position.distanceTo(grip)<1e-6,'Срыв камеры с руки');
        takes.add(pose.phrase.cue.start);
        if(path.dip>.5)near=true;
      }
      if(Math.abs(path.yaw)>2.1)turned=true;
      assert(camera.position.z>0,'Облёт за спиной');
    }
    assert([camera.fov,...camera.position,...camera.quaternion,...pose.hip,...pose.gaze,
      ...pose.hand,...pose.right,...Object.values(pose.gesture)].every(Number.isFinite));
    const {p,cue}=pose.phrase;
    if(cue.id==='bow'&&p>=3.5&&p<=5){
      assert(pose.extend>.999&&pose.bow>.998,'Ранняя потеря опоры в наклоне');
      assert(pose.foot.every(f=>f.lift<1e-8)&&pose.foot[1].x-pose.foot[0].x>.5);
      assert(pose.base[0]>1.39&&pose.hip[1]>-.09,'Таз уходит в присед');
      assert(pose.gesture.support>.95&&pose.stroke>.45,'Потерян контакт рук');
    }
    assert.equal(state.lensFX.smear,0);
    if(!cinema)assert(state.lensFX.portion<.24);
    if(pose.stool>.9999){
      stool++;assert(pose.chair>.999);
      assert(Math.abs(pose.hip[1]+.341)<.0008);
    }
    assert(pose.foot.some(f=>f.lift<1e-8));
    // Скольжение опоры проверяем на полу сцены, включая поворот корпуса.
    const path=pose.path;
    const contacts=pose.foot.map(f=>{
      const a=path?.yaw||0,c=Math.cos(a),s=Math.sin(a);
      return {x:c*f.x+s*f.z+(path?.x||0),z:c*f.z-s*f.x+(path?.z||0),lift:f.lift};
    });
    contacts.forEach((f,k)=>{
      const old=previousFoot?.[k];
      if(old&&old.lift<1e-7&&f.lift<1e-7)assert(Math.hypot(f.x-old.x,f.z-old.z)<.0003);
    });
    previousFoot=contacts;
    if(prev){
      const angle=prev.angleTo(camera.quaternion)*180/Math.PI;
      max=Math.max(max,angle);spin+=angle;
      if(Math.abs(t-21.35)<.5/hz)fix=angle;
      assert(angle<260/hz,'Скачок камеры '+angle+' на '+t);
    }
    prev=camera.quaternion.clone();
  }
  const starts=Array.from(takes);
  for(let i=1;i<starts.length;i++)assert(starts[i]-starts[i-1]>=48);
  if(!process.argv[2]&&m.bpm===96){
    assert(held>hz&&near&&turned,'Нет разворота или смены ракурса в руке');
  }
  const time=.2;
  direct(time,m,.32,env,opt);
  const seek=camera.position.clone(),q=camera.quaternion.clone();
  direct(time,m,.32,env,opt);
  assert(camera.position.distanceTo(seek)<1e-6&&q.angleTo(camera.quaternion)<1e-6);
  direct(0,m,0,env,{...opt,reduced:true});
  assert(!pose.path);
  direct(0,m,0,env,{...opt,passion:0});
  assert.equal(pose.sensual,0);assert(!pose.path);
  return [m.bpm,hz,aspect.toFixed(2),cinema?'концерт':'игра',max.toFixed(3),fix.toFixed(3),stool];
}
if(process.argv[2]){
 const m=JSON.parse(readFileSync(process.argv[2],'utf8'));
 for(const hz of [30,60,120])for(const cinema of [true,false])console.log(check(m,hz,1.6,cinema).join(' '));
}else{
 for(const [bpm,hz,a] of [[72,30,16/9],[96,60,1.6],[137,120,21/9],[176,60,16/9]]){
   for(const cinema of [true,false])console.log(check(score(bpm),hz,a,cinema).join(' '));
 }
 const menu=choreography(null);
 for(let b=0;b<128;b+=.125){
   const s=menu.sample(b/1.7,b,[0,0,0,0]);perform(s,1);scenes.add(s.phrase.cue.id);
 }
 assert.deepEqual([...scenes].sort(),names.slice().sort());
}
console.log('Постановки',...scenes);
