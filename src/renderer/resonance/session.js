// Время здесь всегда в секундах записи. Рендер не участвует в выборе ноты.
export const WINDOWS=[.055,.115,.185];
export const GRACE=.024;
export const keys=['KeyD','KeyF','KeyJ','KeyK','KeyL'];
export const grades=['Идеально','Отлично','В такт','Мимо'];
export function lower(a,t){
  let l=0,r=a.length;
  while(l<r){const m=(l+r)>>1;if(a[m].t<t)l=m+1;else r=m}
  return l;
}
export class Session{
  constructor(map,from=0,to=map.duration){
    this.map=map;this.from=from;this.to=to;
    this.notes=map.notes.filter(n=>n.t>=from&&n.t<to-.07).map(n=>({...n,hold:Math.min(n.hold,to-n.t-.025),state:0}));
    this.combo=0;this.max=0;this.points=0;this.cursor=0;this.power=0;this.boost=-1;
    this.holds=Array(map.lanes).fill(null);this.pressed=Array(map.lanes).fill(false);
    this.counts=[0,0,0,0];this.offsets=[];this.releases=0;this.broken=0;this.completed=0;
    this.last=null;this.fx=[];this.regrab=-1;
  }
  get multi(){return Math.min(4,1+Math.floor(this.combo/10))}
  get accuracy(){
    const [a,b,c,d]=this.counts;
    return (a+.78*b+.44*c+.45*this.completed)/Math.max(1,a+b+c+d+.45*(this.broken+this.completed));
  }
  effect(k,t,g,tip){
    // Время оценки учитывает калибровку. Вспышка начинается при получении ввода.
    this.last={k,t,g,tip,shownAt:performance.now()};
    if(g<3)this.fx.push(this.last);
    if(this.fx.length>32)this.fx.shift();
  }
  miss(n,t){
    this.combo=0;this.counts[3]++;n.state=3;this.effect(n.lane,t,3);
  }
  hit(k,t){
    if(this.pressed[k])return false;
    this.pressed[k]=true;
    if(this.holds[k])return true;
    let win=null,delta=WINDOWS[2]+1e-6;
    for(let i=lower(this.notes,t-WINDOWS[2]-1e-6);i<this.notes.length&&this.notes[i].t<=t+WINDOWS[2]+1e-6;i++){
      const n=this.notes[i],d=Math.abs(n.t-t);
      if(!n.state&&n.lane===k&&d<delta){delta=d;win=n}
    }
    if(!win){
      if(t>=this.notes[0]?.t-WINDOWS[2]&&this.cursor<this.notes.length){
        this.combo=0;this.counts[3]++;
        const ix=lower(this.notes,t);
        let early=false;
        for(let i=ix;i<this.notes.length&&this.notes[i].t<t+.37;i++)
          if(!this.notes[i].state&&this.notes[i].lane===k){early=true;break}
        this.effect(k,t,3,early?'Рано':'Лишняя');
      }
      return false;
    }
    const g=delta<=WINDOWS[0]+1e-6?0:delta<=WINDOWS[1]+1e-6?1:2;
    this.offsets.push(Math.round((t-win.t)*1000));
    this.counts[g]++;this.combo++;this.max=Math.max(this.max,this.combo);
    this.points+=[100,78,44][g]*this.multi*(this.boost>t?2:1);
    if(this.boost<=t)this.power=Math.min(1,this.power+[.044,.032,.019][g]);
    win.state=win.hold?1:2;
    if(win.hold)this.holds[k]=win;
    this.effect(k,t,g,g===0?'':t<win.t?'Рано':'Поздно');
    this.last.ms=Math.round((t-win.t)*1000);
    return true;
  }
  release(k,t,auto=false){
    if(!auto)this.pressed[k]=false;
    const h=this.holds[k];if(!h)return;
    const delta=t-h.t-h.hold;
    this.holds[k]=null;h.state=2;
    if(delta<-.145){
      this.combo=0;this.broken++;this.effect(k,t,3,'Рано отпустил');
    }else{
      const lift=!auto&&Math.abs(delta)<=.085;
      this.completed++;if(lift)this.releases++;
      this.points+=(Math.round(45*h.hold)+(lift?45:0))*this.multi*(this.boost>t?2:1);
      if(lift)this.effect(k,t,0,'Отпускание');
    }
  }
  boostNow(t){
    if(this.power<1||this.boost>t)return;
    this.boost=t+8;this.power=0;
  }
  suspend(t){
    this.pressed.fill(false);
    this.regrab=t+.26;
  }
  advance(t,finish=false){
    while(this.cursor<this.notes.length){
      const n=this.notes[this.cursor];
      if(!n.state&&!finish&&n.t+WINDOWS[2]+GRACE>=t)break;
      if(!n.state)this.miss(n,t);
      this.cursor++;
    }
    this.holds.forEach((h,k)=>{
      if(!h)return;
      if(!this.pressed[k]&&t>this.regrab&&h.t+h.hold>t+.1)this.release(k,t);
      else if(finish||t>=h.t+h.hold+.09)this.release(k,t,true);
    });
  }
  summary(){
    const median=this.offsets.slice().sort((a,b)=>a-b)[Math.floor(this.offsets.length/2)]||0;
    const early=this.offsets.filter(n=>n<-12).length,late=this.offsets.filter(n=>n>12).length;
    return {median,early,late,rank:this.accuracy>=.97?'S':this.accuracy>=.9?'A':this.accuracy>=.78?'B':this.accuracy>=.6?'C':'D'};
  }
}
