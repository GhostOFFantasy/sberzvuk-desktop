// Все кривые воспроизводимы по времени записи, в том числе после паузы и перемотки.
// 8 отсчётов на два такта. Координаты запястья относительно груди в сантиметрах.
// Последние два канала задают разворот ладони и то, насколько собраны пальцы.
import {production} from './routine.js';
const marks={
  side:[23,-37,6,-.15,.28], waist:[20,-25,8,.41,.2], hip:[19,-32,8,.22,.21],
  fall:[32,-34,8,-.05,.29], skirt:[23,-36,16,.08,.12], lapel:[12,-10,16,-.73,.38],
  heart:[1,-7,17,-.56,.14], collar:[10,1,15,-.42,.16], shoulder:[24,0,10,.19,.24],
  cheek:[20,12,12,.08,.15], ear:[20,17,2,.21,.18], nape:[20,15,-5,.48,.19],
  crown:[13,31,-2,.15,.27], reach:[26,37,3,-.52,.12], air:[34,32,12,-.12,.22],
  fist:[30,31,6,.18,.94], high:[48,20,6,-.37,.12], across:[-6,-6,23,.42,.21],
  call:[9,7,34,-.86,.24], beckon:[12,-3,32,-1.04,.76], kiss:[8,5,22,-.69,.25],
  open:[52,5,11,-.65,.14], wide:[53,-3,3,-.04,.09], low:[43,-20,15,.04,.21],
  sweep:[38,-13,29,-.52,.09], turn:[36,5,22,-1.12,.16], point:[27,15,31,-.64,.69],
  curl:[29,2,14,.82,.8], arc:[39,24,-3,.11,.1], ribbon:[22,-11,24,.76,.31]
};
// Порядок опор: правая на первой доле, левая на третьей, затем ещё одна пара.
// Поперечный шаг, шаг в глубину, разворот носка, высота подъёма.
const steps={
  idle:[[-11,-12,-8,1],[13,2,13,1],[-12,-5,-10,1],[11,-4,9,1]],
  line:[[-17,-8,-16,4],[8,5,8,5],[-9,-10,-7,3],[17,-3,17,4]],
  cat:[[-6,3,-8,5],[11,-13,12,4],[-16,-12,-20,4],[4,6,5,6]],
  cross:[[-17,-7,-20,6],[1,7,4,7],[-6,-16,-7,5],[19,0,14,5]],
  travel:[[-22,-8,-17,7],[3,3,11,8],[-3,1,-8,8],[21,-9,18,7]],
  strut:[[-6,8,-8,6],[17,-9,23,9],[-17,-8,-19,7],[8,6,12,6]],
  tap:[[-16,-6,-19,8],[16,-7,18,8],[-11,9,-4,13],[11,-10,9,8]],
  close:[[-9,-4,-9,3],[12,-11,9,4],[-14,-10,-17,4],[7,4,8,5]]
};
// Независимые кривые для корпуса, плеч, взгляда и руки. Повтор припева сохраняет
// опорный мотив. Жесты и окончание исполняются в другом варианте.
const dances={
  listen:['idle','hip waist lapel cheek shoulder low fall side',.61,.53,.52,-.19],
  tease:['line','waist collar kiss call beckon turn sweep hip',.88,.67,.71,-.12],
  hush:['close','hip waist lapel heart collar lapel skirt side',.67,.42,.35,.08],
  verse:['cat','waist lapel shoulder ear nape shoulder fall skirt',1,.65,.76,-.09],
  hold:['line','hip side sweep turn call kiss collar waist',.94,.72,.73,.12],
  line:['cross','side waist shoulder cheek kiss call low fall',1.04,.71,.88,-.08],
  build:['line','hip lapel heart across sweep open high reach',.97,1,.82,0],
  chorus:['travel','reach fist high open heart turn point air',1.12,1.23,.85,.04],
  answer:['strut','reach air open turn across heart sweep high',1.1,1.18,.92,-.04],
  solo:['tap','high reach crown nape waist skirt low sweep',1.24,1.03,1.24,-.18],
  roll:['cross','ear nape shoulder hip waist sweep wide arc',1.29,.84,1.26,.19],
  floor:['travel','open curl wide side across point air high',1.06,1.26,1.08,.06],
  end:['close','turn sweep heart lapel waist hip skirt side',.56,.48,.5,.03]
};
for(const [id,a] of Object.entries(dances)){
  const [feet,hand,hips,drive,wave,bias]=a;
  dances[id]={id,feet:steps[feet],hand:hand.split(' ').map(k=>marks[k]),hips,drive,wave,bias};
}
const pi=Math.PI,tau=pi*2,{cos,sin}=Math;
const sat=x=>Math.min(1,Math.max(0,x));
const mix=(a,b,f)=>a+f*(b-a);
const ease=x=>{x=sat(x);return x*x*(3-2*x)};
const pulse=(x,y,w)=>ease(1-Math.abs(x-y)/w);
const mod=(x,p)=>x-p*Math.floor(x/p);
function spline(keys,b,j){
  const i=Math.floor(b),t=b-i;
  const a=keys[(i-1)&7][j],v=keys[i&7][j],w=keys[(i+1)&7][j],d=keys[(i+2)&7][j];
  return v+t*.5*(w-a+t*(2*a-5*v+4*w-d+t*(3*(v-w)+d-a)));
}
function find(items,b,key){
  let l=0,r=items.length;
  while(l<r){const j=(l+r)>>1;if(items[j][key]<=b)l=j+1;else r=j}
  return l-1;
}
function motionBeat(map,t){
  const a=map.beats;
  if(!a?.length)return t*(map.bpm||120)/60;
  let l=0,r=a.length;
  while(l<r){const m=(l+r)>>1;if(a[m]<=t)l=m+1;else r=m}
  const i=Math.max(0,l-1);
  return i+(t-a[i])/((a[i+1]??(a[i]+60/(map.bpm||120)))-a[i]);
}
// Короткие паузы между слогами объединяем в жест, сохраняя отдельные движения маски.
function vocalLines(notes){
  const lines=[];
  for(const n of notes||[]){
    const end=n.t+Math.max(.135,n.hold||0),prev=lines.at(-1);
    if(prev&&n.t-prev.end<.67)prev.end=Math.max(end,prev.end);
    else lines.push({start:n.t,end});
  }
  return lines;
}
function singing(lines,notes,t,level){
  if(!notes)return {mic:.74+.20*level,mouth:level,long:0};
  const j=find(lines,t,'start'),i=find(notes,t,'t');
  const prev=lines[j],next=lines[j+1],n=notes[i];
  const release=prev?ease((prev.end+.61-t)/.55):0;
  const approach=next?ease((t-next.start+.56)/.52):0;
  const length=n?.hold||0,age=n?t-n.t:10;
  const articulation=Math.max(Math.exp(-age*13),Math.exp((t-(notes[i+1]?.t??Infinity))*20));
  const long=length>.5?ease(age/.43)*ease((length-age)/.28):0;
  const mic=Math.max(release,approach);
  return {mic,long,mouth:sat(.69*level+.31*articulation+.09*long)*mic};
}
function phrases(map,rate){
  if(!map)return [];
  const sections=map.sections||[],lead=map.parts?.[3],bar=map.bar||4;
  const known=!!lead,offset=map.offset||0,arr=[];
  let verse=0,solo=0,chorus=0,previous='',cursor=0;
  const lmap=map.light||[];
  // Ритм-секция часто повторяется и в куплетах. Для повтора припева дополнительно
  // проверяем рисунок атак самой вокальной партии и контраст с остальным треком.
  const levels=sections.filter(s=>s.end-s.start>1.25&&s.level>.13).map(s=>s.level).sort((x,y)=>x-y);
  const high=levels[Math.floor(levels.length*.91)]||.68;
  const threshold=.862*high;
  const patterns=[];
  function resembles(a,b){
    if(!b||Math.min(a.length,b.length)<3)return false;
    let i=0,j=0,paired=0;
    while(i<a.length&&j<b.length){
      const d=a[i]-b[j];
      if(Math.abs(d)<.037){paired++;i++;j++}
      else if(d<0)i++;else j++;
    }
    return paired/Math.max(a.length,b.length)>.63;
  }
  for(let i=0;i<sections.length;i++){
    const s=sections[i],duration=s.end-s.start;
    let loud=0,voice=0,density=0,voiced=0,count=0;
    const pattern=patterns[i]=[];
    for(let j=Math.max(0,Math.floor(s.start*50));j<s.end*50&&j*4+3<lmap.length;j+=3){
      loud+=lmap[j*4+2]+lmap[j*4];voice+=lmap[j*4+1];count++;
    }
    while(cursor<lead?.length&&lead[cursor].t+(lead[cursor].hold||.15)<s.start)cursor++;
    for(let j=cursor;j<lead?.length&&lead[j].t<s.end;j++){
      const n=lead[j];
      if(n.t>=s.start)pattern.push((n.t-s.start)/Math.max(.01,duration));
      voiced+=Math.max(0,Math.min(n.t+Math.max(.2,n.hold||0),s.end)-Math.max(n.t,s.start));density++;
    }
    const hasVoice=known?(voiced>.16*duration||density>=3||voice>count*58&&density>0):
      s.role!=='break'&&s.role!=='intro';
    const loudness=s.level??.5;
    const reprise=s.ref>=0&&arr[s.ref]?.kind==='chorus'&&resembles(pattern,patterns[s.ref]);
    const intense=(s.role==='peak'&&loudness>=threshold*(previous==='chorus'?.87:1))||
      (s.role==='drop'&&loudness>=threshold*.91)||
      (reprise&&loudness>=threshold*.86&&s.role!=='build');
    let kind,id;
    if(s.role==='outro'&&duration>1.5&&!intense){
      kind='outro';id='end';
    }else if(!hasVoice){
      kind='instrumental';id=loudness<.21?'hush':['solo','roll','floor'][solo++%3];
    }else if(intense){
      kind='chorus';id=chorus++%2?'answer':'chorus';
    }else if(s.role==='build'||(s.role==='soft'&&sections[i+1]?.role==='peak'&&duration>2.5)){
      kind='build';id='build';
    }else{
      kind='verse';id=loudness<.3?'hush':['verse','hold','line'][verse++%3];
    }
    const beat=(motionBeat(map,s.start)-offset)*4/bar*rate;
    const endBeat=(motionBeat(map,s.end)-offset)*4/bar*rate;
    const spinBeat=Math.ceil((beat-.00001)/4)*4;
    const spin=kind==='instrumental'&&id!=='hush'&&duration>2.8&&i>0&&endBeat-spinBeat>2.7&&
      (previous!=='instrumental'||solo%3===1);
    const groove=known&&count?loud/(count*510):loudness;
    arr.push({beat,start:s.start,end:s.end,kind,dance:dances[id],spin,spinBeat,hasVoice,
      energy:sat(.13+.47*loudness+.45*groove),lead:s.lead});
    previous=kind;
  }
  return arr;
}
const menuPlan=['listen','tease','verse','hold'].map(id=>({dance:dances[id],energy:.48,kind:'menu'}));
const idle={dance:dances.listen,kind:'menu',energy:.46};
import {arrange} from './phrases.js';
export function choreography(map){
  // Для быстрого трека крупные движения идут в половинном темпе. На долях
  // остаются мелкие акценты плеч и света.
  const tempo=(map?.bpm||102)*4/(map?.bar||4);
  const rate=tempo>155?.5:tempo<66?2:1;
  const plan=phrases(map,rate),notes=map?.parts?.[3],lines=vocalLines(notes);
  const menu=!map,show=production(map,plan,rate);
  const phrase=arrange(map,plan,show.tape,rate);
  function at(b){
    return menu?menuPlan[Math.floor(b/8)&3]:plan[Math.max(0,find(plan,b,'beat'))]||idle;
  }
  function landing(when){
    const a=at(when);
    return show.landing(when,a.dance.feet[(when/2)&3]);
  }
  // На земле ступня фиксирована в координатах сцены. Высота шага равна нулю
  // и имеет нулевую производную при смене опорной ноги.
  function step(b,side){
    const prev=Math.floor((b-side*2)/4)*4+side*2,next=prev+4;
    const left=landing(prev),right=landing(next);
    const f=sat((b-next+1.32)/1.32),l=ease(f),lift=sin(pi*f)**2;
    return {x:.01*mix(left[0],right[0],l),z:.01*mix(left[1],right[1],l),
      yaw:.0174533*mix(left[2],right[2],l),lift:lift*right[3]*.01,tilt:lift*(.28-.25*l)};
  }
  function sample(t,beat,env,boost=0){
    const b=beat*rate;
    const prev=at(b-1.0),next=at(b+1.0);
    const boundary=menu?Math.floor((b+1)/8)*8:next.beat;
    const f=prev===next?0:ease((b-boundary+1)*.5);
    const p=prev.dance,n=next.dance,scene=at(b);
    const phase=b*pi*.5,accent=cos(beat*tau-.46),breath=sin(t*2.47);
    const hips=mix(p.hips,n.hips,f),wave=mix(p.wave,n.wave,f);
    const energy=mix(prev.energy,next.energy,f),drive=mix(p.drive,n.drive,f)*(.64+.43*energy+.1*boost);
    const bias=mix(p.bias,n.bias,f);
    const instrumental=mix(+(prev.kind==='instrumental'),+(next.kind==='instrumental'),f);
    const expression=mix(+(p.id==='verse'||p.id==='line'||p.id==='tease'||p.id==='roll'),
      +(n.id==='verse'||n.id==='line'||n.id==='tease'||n.id==='roll'),f);
    const groove=mod(b,8);
    const dip=expression*pulse(groove,4.45,1.29);
    const extension=expression*pulse(groove,5.33,1.18);
    const release=expression*pulse(groove,6.23,1.05);
    const vocals=menu?{mic:.36+.31*sin(b*pi*.25-.42),mouth:.08,long:0}:singing(lines,notes,t,env[1]);
    const beatAccent=(.5+.5*accent)**2;
    const down=drive*(.77*beatAccent+.23*(env[2]||0));
    const swing=sin(phase+1.17),sway=sin(phase-.28);
    const roll=cos(phase+.25),arching=sin(phase*1.5-.78);
    const stepBeat=b-scene.spinBeat;
    const spin=scene.spin?ease((stepBeat-.18)/2.31):0;
    const pivot=sin(spin*pi)**2;
    const foot=[step(b,0),step(b,1)];
    // С 0 до 2.68 доли правая стопа опирается на сцену. Вращение и возвращение
    // свободной ноги заканчиваем до переноса веса на левую, независимо от BPM.
    const prepare=scene.spin?ease(stepBeat/.84)*ease((2.63-stepBeat)/.74):0;
    if(prepare>0){
      const [support,free]=foot;
      free.x=mix(free.x,support.x+.148,prepare);free.z=mix(free.z,support.z-.094,prepare);
      free.lift=mix(free.lift,.084+.126*pivot,prepare);free.tilt=mix(free.tilt,.38,prepare);
    }
    const left=foot[1],right=foot[0];
    const load=mix(.5+.44*cos(phase+.87),.08,prepare);
    const center=mix(right.x,left.x,load),advance=mix(right.z,left.z,load);
    const slide=(1-prepare)*hips*(.026*sin(phase+.28)+.022*sin(2*phase-.43)+.021*extension);
    const curve=wave*(.58*sin(phase-.5)+.42*sin(phase*2+.66));
    const depth=advance+.043+(1-prepare)*(hips*.052*curve+.012*arching-.038*dip+.044*extension);
    const action=[0,1,2,3,4].map(j=>mix(spline(p.hand,b,j),spline(n.hand,b,j),f));
    const hand=action.slice(0,3).map((x,i)=>mix(x*.01,[.228,.083,.164][i],pivot));
    const reach=sat((hand[1]+.075)*2.6);
    const audience=mix(p.id==='answer'||p.id==='floor'?1:0,n.id==='answer'||n.id==='floor'?1:0,f);
    const call=audience*pulse(mod(b,8),3.23,1.36)*(1-.94*vocals.mic);
    const driveDown=.014+.048*down+.026*wave*(.5+.5*arching)+.013*hips*(1-roll)+.082*dip;
    // Таз ведёт восьмёрку, затем смещаются грудная клетка и плечи, голова завершает волну.
    return show.stage({b,phrase:phrase(b),kind:scene.kind,routine:scene.dance.id,foot,spin,pivot,call,
      ...vocals,energy,down,reach,hand,instrumental,twist:action[3],curl:action[4],
      hip:[center+slide,-driveDown+.01*vocals.long,depth],
      base:[.034+.175*curve+.057*down+.11*dip-.137*extension,bias+.31*hips*sway+.126*arching,.215*hips*swing+.079*sin(phase*2)],
      waist:[.096*wave*sin(phase-.31)-.073*arching+.052*down+.15*dip-.13*extension,
        bias+.16*hips*sin(phase-.92),.208*hips*swing-.071*arching],
      chest:[-.05-.15*wave*sin(phase-.62)+.065*down-.071*vocals.long+.022*breath+.202*dip-.18*extension,
        bias-.223*hips*sway+.081*sin(phase*2-.42)+.121*reach,
        .103*hips*swing+.047*arching+.065*reach-.057*release],
      shrug:.109*sin(phase*2-.36)*wave+.066*down+.022*cos(beat*tau),
      gaze:[.021+.076*down-.061*wave*sin(phase-1.6)-.14*vocals.long+.121*extension-.195*release,
        bias*.42-.18*hips*sin(phase-.66)+.151*sin(t*1.06)+.11*sin(phase*.5),
        -.167*sin(phase+.42)*hips+.065*wave*arching-.115*release],
      swing,curve,wave,breath,drive,bias,
      spinAngle:spin*tau});
  }
  return {plan,sample,tape:show.tape};
}

