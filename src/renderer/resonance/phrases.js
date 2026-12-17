import {stepFoot,playToLens,ease,span} from './blocking.js';

// Время фразы в танцевальных долях. Привязка к песне производится один раз.
// Метки поз используются и скелетом, и режиссурой. После перемотки выбор тот же.
const cap=x=>Math.max(0,Math.min(1,x));
export {ease,span};
const mix=(a,b,t)=>a+(b-a)*t;
const {sin,cos,PI}=Math;
// Высота оси лодыжки и понижение опор после снятия каблуков, в метрах.
export const ankleY=.061,heelDrop=.116-ankleY,seatY=.421-heelDrop;
export const names=['trace','shoulder','eight','low','wave','back','look','chair','bow'];
export function arrange(score,plan,tape,rate){
  const count=score?Math.max(score.beats?.length||0,(score.duration||0)*(score.bpm||104)/60)*4*rate/(score.bar||4):128;
  const list=[];
  const add=(start,end,id)=>{
    const cue=tape[Math.floor(start/8)%tape.length];
    list.push({start,end,id,side:cue?.variant%2===0?-1:1,group:cue?.group||0});
  };
  // Садимся в инструментальном ответе. Конец вокальной строки оставляем
  // под подход к скамье. Редкий повтор только в новой музыкальной секции.
  const breaks=[];
  for(const s of plan){
    const t=Math.round(s.beat/4)*4;
    if(s.kind==='instrumental'&&t>=20&&t+13.5<=count&&t-(breaks.at(-1)??-120)>=80)breaks.push(t);
  }
  if(!breaks.length&&count>30){
    const quiet=plan.filter(p=>p.beat>=19&&p.beat<count-14).sort((a,b)=>a.energy-b.energy)[0];
    breaks.push(quiet?Math.round(quiet.beat/4)*4:Math.max(16,Math.floor(count*.45/4)*4));
  }
  const options={verse:['trace','wave','look','shoulder'],build:['shoulder','look','wave'],
    chorus:['eight','low','back','look'],instrumental:['back','low','bow','eight'],outro:['wave','look','trace']};
  const menu=['trace','shoulder','eight','wave','low','look','back','bow'];
  function fill(start,stop){
    let pos=start;
    while(pos<stop-.001){
      const size=stop-pos<13?stop-pos:8;
      const section=plan.findLast(s=>s.beat<=pos+size*.5);
      const bag=options[section?.kind]||options.verse;
      const cue=tape[Math.floor(pos/8)%tape.length];
      let pick=(cue.variant+list.length+cue.group)%bag.length;
      for(let j=0;j<bag.length-1&&list.slice(-2).some(a=>a.id===bag[pick]);j++)pick=(pick+1)%bag.length;
      let id=!score?menu[list.length%menu.length]:bag[pick];
      if(score&&list.length<3&&section?.kind!=='instrumental'){
        if(!list.length)id=section?.energy>.74?'look':'trace';
        else if(list.length===1&&section?.kind!=='chorus')id='shoulder';
        else if(list.length===2&&section?.kind==='chorus')id='low';
      }
      add(pos,pos+size,id);pos+=size;
    }
  }
  let pos=0;
  for(const b of breaks){
    fill(pos,b-6);add(b-6,b+5.5,'chair');add(b+5.5,b+13.5,'bow');pos=b+13.5;
  }
  fill(pos,Math.max(pos+8,Math.ceil(count/8)*8+8));
  // В длинной песне первый контакт оставляем для ответа вокальной строке.
  // В коротком отрывке может быть только одна подходящая фраза.
  const entrance=count>=76?12:0;
  let lastTake=-68,serial=0;
  for(let i=0;i<list.length;i++){
    const c=list[i],prev=list[i-1];
    c.seconds=(c.end-c.start)*60*(score?.bar||4)/(4*rate*(score?.bpm||104));
    // Передачу планируем на всю фразу. Не запускаем перед концом записи.
    const room=c.end-c.start>=7.95&&c.start>=entrance&&c.end<=count+.01;
    const free=['trace','look','wave'].includes(c.id);
    const gap=c.start-lastTake;
    if(score&&room&&gap>=48&&(free||(gap>=68&&c.id==='eight'))){
      c.take=++serial;
      c.depth=(serial%3===2?.76:1)*Math.min(1,c.seconds/4.42);
      lastTake=c.start;
    }
    // Оператор остаётся перед сценой, поворот выполняет сама Sugar.
    c.enter=prev?.leave??.105;
    c.leave=c.id==='chair'?.16:.148*c.side;
  }
  if(!score)list.at(-1).leave=list[0].enter;
  return b=>{
    const v=!score?b-Math.floor(b/list.at(-1).end)*list.at(-1).end:b;
    let lo=0,hi=list.length;
    while(lo+1<hi){const j=(lo+hi)>>1;if(list[j].start<=v)lo=j;else hi=j}
    const c=list[lo];
    return {cue:c,p:8*cap((v-c.start)/(c.end-c.start))};
  };
}

// Хореография для взрослой сценической фигуры Sugar. Положительные X и Z
// направлены влево от исполнительницы и в зал. Опора шага — пятка в метрах.
function walk(f,side,p,x,z,yaw,first,last,duration,height){
  const i=ease((p-first)/duration),o=ease((last-p)/duration);
  const w=i*o;
  f.x=mix(side*.091,x,w);f.z=mix(side*.017,z,w);f.yaw=mix(.09*side,yaw,w);
  const air=sin(PI*w)**2;
  f.lift=air*height;f.tilt=air*(.19-.24*w);f.toe=air*.14;
}
export function solo(s,weight,source){
  if(!weight||!s.phrase)return;
  const {p,cue}=s.phrase,{id,side,group}=cue;
  const g=(a,b,c,d)=>span(p,a,b,c,d),go=(a,b)=>ease((p-a)/(b-a));
  const open=g(0,2.1,5.9,8), shape=g(.38,2.9,4.96,7.88);
  const resting=g(.08,1.42,6.26,7.95);
  const theta=s.b*PI/4, swing=sin(theta-.41), breath=s.b*PI/2;
  const music=.8+.24*s.energy;
  const firm=id==='chair',bend=id==='bow',rear=bend||id==='back'||id==='shoulder';
  const face=id==='look',low=id==='low',eight=id==='eight';
  const wave=id==='wave',tracing=id==='trace';
  const seat=firm?g(1.38,3.04,5.57,7.01):0;
  const spread=firm?g(3,4.38,5.34,6.42):0;
  const tilt=firm?g(1.03,1.94,2.14,3.14)+g(4.92,5.77,6.14,7.07):0;
  const lead=rear?g(.08,1.75,5.89,7.97):0;
  const fall=bend?g(1.18,3.37,4.97,7.19):low?g(.95,3.52,4.53,7.32):0;
  const turn=rear?g(.38,2.56,5.31,7.68):0;
  const roll=go(2.24,5.6)*PI*2;
  const swish=sin(roll)*shape;
  // Короткий парный акцент после вытяжения. Грудь и кисть запаздывают.
  const lengthen=bend?g(1.87,2.98,5.12,6.17):0;
  const pulse=PI*2*(p-3.32);
  const shake=g(2.94,3.61,4.81,5.42)*music;
  const shimmy=sin(pulse-.17)*shake;
  const eightPhase=2*PI*go(.14,7.76);
  const settle=g(3.21,4.08,4.41,5.78);
  const lean=face?g(1.13,3.81,5.09,7.36):0;
  const curve=wave?sin(PI*2*go(.72,6.83))*resting:0;
  const w=weight;
  const feet=[{},{}];
  for(let i=0;i<2;i++){
    const sign=i?1:-1,f=feet[i],a=sign===side;
    let width=.142,z=sign*.017,angle=.09,step=.059;
    if(firm){width=.165;z=.178+sign*.035;angle=.18}
    else if(bend){width=.268;z=-.009;angle=.19}
    else if(low){width=a?.214:.358;z=a?.091:-.068;angle=.39}
    else if(face){width=.119;z=a?.242:.086;angle=.11}
    else if(rear){width=a?.19:.132;z=a?-.106:.071;angle=.29}
    else if(eight){width=.197;angle=.18}
    else if(a){width=.104;z=.117;angle=.14}
    else step=0;
    walk(f,sign,p,sign*width,z,sign*angle,a?.04:.93,a?8:7.13,.84,step);
    if(s.path?.runway||s.path?.take){
      width=.069;z=(sign===s.path.lead?.082:-.082);angle=.079;
    }
    if(s.path)stepFoot(f,s.path,sign,sign*width,z,sign*angle);
    f.knee=sign*(.095+seat*(-.23+.76*spread)+(low?.22:.077)*fall);
    if(s.path)f.knee=mix(f.knee,-sign*.133,s.path.walk);
    for(const k of ['x','z','yaw','lift','tilt','toe','knee'])s.foot[i][k]=mix(s.foot[i][k]||0,f[k],w);
  }
  // Никаких сумм быстрых синусоид. Внутри остановки остаются только
  // дыхание, инерция и небольшая часть исходного захвата.
  const quiet=Math.max(seat,fall,.86*settle);
  const sway=(.038*swing+.13*source[0]+.012*source[5])*(1-quiet);
  let x=sway,y=-.057+.008*sin(theta+.2),z=.014+.01*cos(theta);
  let pitch=.06,yaw=.135*swing,bank=.092*cos(theta),line=-.07,bust=-.108*swing;
  let head=.08*swing,hx=-.048,trace=0,touch=0;
  let hand=[.244,-.323,.145],arm=0;
  if(tracing||wave){
    const drop=go(1.13,5.16),lift=go(5.58,7.92);
    touch=g(0,1.47,6.11,8);trace=drop*1.17*(1-lift);
    x+=side*.069*shape;y-=.051*shape;
    pitch+=.17*shape+.25*curve;bank+=.144*side*shape;
    yaw+=side*.314*open;bust-=side*.22*open;
    line-=.15*open;head+=.41*side*g(.87,2.74,4.61,6.83);
    hx+=.21*g(4.01,5.67,6.03,7.88);
  }else if(eight){
    x+=.101*sin(eightPhase)*music;z+=.057*sin(eightPhase*2);
    y-=.061*sin(eightPhase)**2;
    yaw+=.37*sin(eightPhase*2);bank+=.246*sin(eightPhase);
    bust-=.21*sin(eightPhase);line-=.087*shape;
    touch=resting;trace=1.07+.19*sin(eightPhase);
  }else if(bend){
    touch=g(.36,1.93,6.1,7.84);
    trace=.83+.79*go(1.7,3.86)-.77*go(5.18,7.46);
    // Сначала разворот и перенос веса, затем наклон от бедра с раскрытой грудью.
    // Высоту таза в остановке задаёт длина обеих ног в sugar.js.
    x=mix(x,.037*side,turn)+.034*sin(roll)*shape;
    x=mix(x,.015*swish+.021*shimmy,lengthen);
    y=mix(y,-.045,turn);z=mix(z,-.067-.071*fall,turn);
    z+=.009*shake*cos(pulse-.53);
    pitch+=.19*turn+1.255*fall;
    bank=mix(bank,.059*turn+.084*swish,turn)*(1-.9*lengthen);
    yaw=mix(yaw,.186*turn,turn)*(1-lengthen)+.079*shimmy;
    line+=1.352*g(1.4,3.59,5.02,7.11)-.061*turn;
    bust+=.56*lead-.45*fall-.051*swish;
    head+=1.38*lead-.9*fall;hx+=.194*turn+.667*fall;
  }else if(rear){
    touch=g(.25,1.87,6.37,7.91);trace=.81+.91*go(1.51,4.1)-.79*go(5.93,7.7);
    x+=.066*side*turn+.069*swish;
    y-=.017*turn+.023*(1-cos(roll))*shape;
    z-=.072*turn+.018*(1-cos(roll))*shape;
    pitch+=.231*turn;bank+=.112*turn+.166*swish;
    yaw+=.29*turn+.154*swish;
    line-=.213*turn;
    bust+=.56*lead-.13*swish;
    head+=1.36*lead;hx+=.084*turn;
    if(id==='back'){
      const slow=2*PI*go(.45,7.47);
      x+=.042*sin(2*slow);yaw+=.112*sin(slow);
      line+=.27*shape;y-=.023*shape;
      x+=.023*shimmy;yaw+=.056*shimmy;
    }
  }else if(low){
    // Боковой выпад с одной длинной линией ноги и медленным выходом.
    x+=side*.195*fall;y-=.143*fall;z-=.073*fall;
    pitch+=.31*fall;yaw+=side*.32*open;bank+=side*.19*fall;
    line+=.31*fall;bust+=side*.41*fall;head-=side*.24*open;
    touch=resting;trace=.72+.32*fall;
  }else if(firm){
    x+=side*.053*g(.2,1.31,1.52,2.97)+.045*go(5.05,5.92)*(1-go(6,7.8));
    y=mix(y,-.341,seat);z=mix(z,-.209,seat)+.06*tilt;
    pitch=mix(pitch,.076,seat)+.19*tilt;bank*=1-seat;yaw*=1-seat;
    line+=.43*tilt-.255*spread;bust-=.27*seat;
    bust+=.19*spread*sin(p*1.52-.47);bank+=.073*spread;
    head+=.34*tilt;hx+=.21*spread;
    arm=g(1.77,2.83,5.47,6.45);
    hand=[.273,-.287,-.165];
  }else if(face){
    z+=.213*lean;x+=side*.042*lean;y-=.067*lean;
    line+=.277*lean;bust+=.25*side*open;head-=.16*side*lean;
    hx+=.113*lean;arm=g(1.55,3.16,4.24,6.88);
    hand=[.126,.039+.042*lean,.453];
  }
  const ripple=(delay)=>wave?sin(PI*2*go(.07+delay,5.02+delay))*resting:0;
  // В паузе не повторяем ритм ударных. За пределами фиксированной
  // позы возвращаем рисунок захвата и характер выбранного треком стиля.
  const space=resting*(1-quiet);
  if(group===0){
    line+=.117*sin(theta-.68)*space;
    bust+=.117*cos(theta-.27)*space;
  }else if(group===1){
    const hit=sin(PI*s.b)**2*s.feel.punch;
    bank+=.052*hit*space;head+=.083*side*hit*space;
  }else{
    yaw+=.117*cos(theta-.37)*space;
    x+=.023*sin(theta-.74)*space;
  }
  const residual=.144*(1-quiet)*(.84+.16*group);
  const blend=(key,to,keep=residual)=>{
    for(let i=0;i<3;i++)s[key][i]=mix(s[key][i],mix(to[i],s[key][i],keep),w);
  };
  const accent=music*(.014+.014*s.feel.funk)*sin(breath-.24)*(1-quiet);
  // В паузе между проходками опорная нога почти вытянута. Возвращаем
  // исходную глубину только к самой позе, включая посадку на скамью.
  const stand=s.path||firm?1-g(.25,1.81,6.17,7.77):0;
  y=mix(y,-.02+.003*sin(theta),stand);
  blend('hip',[x,y-.044*ripple(1.93)*(1-stand),z+.066*ripple(1.76)],residual*.34*(1-stand));
  blend('base',[pitch+.24*ripple(1.43),yaw,bank+accent]);
  blend('waist',[.48*pitch+.52*line+.29*ripple(1.04)+(bend?.082*fall:0),yaw*.52+bust*.48,bank*.52+.045*curve]);
  blend('chest',[line+.28*ripple(.54)+.014*s.breath,bust+.052*curve,-.067*cos(theta-.68)+.17*side*fall+accent]);
  blend('gaze',[hx+.21*ripple(0),head+.067*cos(theta-.97),-.084*sin(theta-.31)-.097*side*shape]);
  blend('hand',hand.map((val,i)=>mix([.233,-.317,.123][i],val,arm)),.11*(1-arm));
  s.touch=w*cap(touch);s.trace=trace;s.rear=w*turn;
  s.shrug=mix(s.shrug,.032*cos(theta-.77)+accent,w);
  s.swing=mix(s.swing,.34*swing,w);s.call*=1-w;
  s.reach=mix(s.reach,face?arm:0,w);s.twist*=1-.88*w;
  s.curl=mix(s.curl,.29-.136*arm,w);
  s.spinAngle=Math.atan2(sin(s.spinAngle),cos(s.spinAngle))*(1-w);
  s.pivot*=1-w;s.spin*=1-w;
  s.stool=w*seat;s.chair=w*(firm?span(p,0,1.31,6.81,8):0);
  s.support=w*(firm?arm:0);s.spread=w*spread;
  s.thigh=w*(low?fall:0);s.turn=w*lead;
  s.holdShape=w*Math.max(.68*settle,quiet);
  s.bow=w*(bend?fall:0);
  s.extend=w*lengthen;
  s.stroke=bend?g(1.81,3.56,4.08,6.17):id==='back'?.74*g(1.29,3.23,4.42,6.94):0;
  s.beckon=w*lean;
  s.sensual=w;
  if(s.path)playToLens(s,s.path);
}

