// Точное решение уравнения затухающей пружины с постоянным ускорением
// опоры между соседними замерами. Время берём с музыкального транспорта.
export function suspension(hz,damping,limit){
  const w=2*Math.PI*hz,loss=w*damping,k=w*Math.sqrt(1-damping*damping);
  let stamp,anchor,speed=0,offset=0,velocity=0,tracking=false;
  return function step(t,next,reset=false){
    const dt=t-stamp;
    if(reset||!(dt>=0&&dt<.14)){
      speed=velocity=offset=0;
      tracking=false;
    }else if(dt===0)return limit*Math.tanh(offset/limit);
    else{
      const v=(next-anchor)/dt;
      // Первый интервал после перехода задаёт скорость, без ложного толчка.
      const acceleration=tracking?Math.max(-46,Math.min(46,(speed-v)/dt)):0;
      const equilibrium=acceleration/(w*w);
      const decay=Math.exp(-loss*dt),c=decay*Math.cos(k*dt),s=decay*Math.sin(k*dt)/k;
      const d=offset-equilibrium;
      offset=equilibrium+c*d+s*(velocity+loss*d);
      velocity=c*velocity-s*(loss*velocity+w*w*d);
      tracking=true;speed=v;
    }
    stamp=t;anchor=next;
    // Ограничиваем отдачу плавно, без смены направления на границе.
    return limit*Math.tanh(offset/limit);
  };
}

// Критическое затухание с сохранением скорости на стыках. Сначала
// корректируем большие суставы, затем решаем контакты стоп, обеих ладоней.
export function posture(){
  const rules=[['hip',.042],['base',.046],['waist',.054],['chest',.057],['gaze',.049],['hand',.041],['right',.058]];
  const position=new Float64Array(rules.length*3),speed=new Float64Array(rules.length*3);
  let stamp;
  return (pose,t,reset)=>{
    const dt=t-stamp;stamp=t;
    const init=reset||!(dt>=0&&dt<.16);
    let at=0;
    for(const [key,tau] of rules){
      const target=pose[key],rate=1/tau,decay=Math.exp(-rate*(dt||0));
      for(let j=0;j<3;j++,at++){
        const goal=target[j];
        if(init||!pose.sensual){position[at]=goal;speed[at]=0;continue}
        const d=position[at]-goal,change=speed[at]+rate*d;
        position[at]=goal+(d+change*dt)*decay;
        speed[at]=(speed[at]-rate*dt*change)*decay;
        const contact=key==='hip'?pose.stool:0;
        target[j]+=(position[at]-goal)*pose.sensual*(1-contact);
      }
    }
  };
}
