// Партитура Агаты. Время в секундах записи, без таймеров или накопления
// фазы. После перемотки сразу получается та же поза, что и при первом проходе.
import {lower} from './session.js';
const clamp=(v,l=0,h=1)=>Math.max(l,Math.min(h,v));
const ease=t=>{t=clamp(t);return t*t*(3-2*t)};
const mix=(a,b,t)=>a+(b-a)*t;
const nearest=(list,t)=>{
  const j=lower(list,t);
  return !j?list[0]:j>=list.length||t-list[j-1].t<list[j].t-t?list[j-1]:list[j];
};
export function intensity(map,t){
  if(!map)return .17;
  if(t<0||t>=map.duration)return 0;
  const x=t*50,i=Math.floor(x);
  if(map.energy)return mix(map.energy[i]||0,map.energy[i+1]||0,x-i)/255;
  const a=map.light,j=i*4;
  return a?((a[j]||0)+(a[j+1]||0)+(a[j+2]||0)+(a[j+3]||0))/1020:0;
}
function fingering(tone,prev,role){
  // Шесть струн E2–E4. Для мелодии сохраняем высоту в удобной октаве,
  // переход ограничиваем соседней позицией, когда это позволяет строй.
  const pitches=[40,45,50,55,59,64];
  if(!Number.isFinite(tone)||tone<30||role===0)return {fret:prev?.fret||6,string:role===0?1:2};
  let midi=Math.round(tone);
  while(midi<45)midi+=12;
  while(midi>82)midi-=12;
  let cost=Infinity,pick;
  for(let i=0;i<6;i++){
    const fret=midi-pitches[i];
    if(fret<2||fret>19)continue;
    const c=Math.abs(fret-(prev?.fret||8))*.57+Math.abs(fret-8)*.21+Math.abs(i-(prev?.string??2))*.52;
    if(c<cost){cost=c;pick={fret,string:i}}
  }
  return pick||{fret:5,string:2};
}
export function arrangeGuitar(map){
  if(!map)return [];
  const notes=map.notes||[],events=map.events||[],guitar=map.parts?.[4]||[];
  const attacks=[];
  // В партии гитары добавляем её тихие переборы. Опорные удары совпадают
  // с игрой, в аккорде один проход медиатора через несколько струн.
  for(const n of notes){
    if(n.t===attacks.at(-1)?.t)continue;
    const hit=nearest(events,n.t),g=nearest(guitar,n.t);
    const pitched=g&&Math.abs(g.t-n.t)<.047?g:
      hit&&Math.abs(hit.t-n.t)<.054?hit:null;
    attacks.push({t:n.t,tone:pitched?.tone,role:pitched?.role??n.role,hold:n.hold||0,
      strength:clamp(.24+.54*(n.strength??.6)+.15*(+!!n.accent)+.12*(+!!n.chord)),accent:n.accent,main:true});
  }
  for(const e of guitar.length>=4?guitar:events){
    if(e.power<.82||Math.abs((nearest(notes,e.t)?.t??-10)-e.t)<.111)continue;
    if(e.role!==4&&e.power<1.38)continue;
    attacks.push({t:e.t,tone:e.tone,role:e.role,hold:e.hold||0,strength:clamp(e.power*.26,.26,.88)});
  }
  attacks.sort((a,b)=>a.t-b.t);
  const out=[];
  for(const a of attacks){
    const p=out.at(-1);
    if(p&&a.t-p.t<.085&&!a.main)continue;
    const hand=fingering(a.tone,p,a.role);
    a.fret=hand.fret;a.string=hand.string;
    a.finger=a.role===0?(p?.finger??0):a.fret>12?2:a.fret%3;
    a.dir=p&&a.t-p.t<.47?-p.dir:1;
    a.drive=intensity(map,a.t+.056);
    a.amp=(.021+.058*a.drive)*(.48+.59*a.strength);
    a.width=clamp(.116-.057*a.drive,.052,.11);
    out.push(a);
  }
  return out;
}
// Удар — переход через струну в момент атаки, с подготовкой и последующим
// движением кисти. Затухающую ноту оставляем под пальцами.
export function stroke(track,t){
  let i=lower(track,t);
  if(track[i]?.t===t)i++;
  const a=track[i-1],b=track[i];
  const before=b?b.t-t:99,after=a?t-a.t:99;
  const distance=before+after;
  const u=b?ease(1-before/Math.min(.19,distance*.68)):0;
  const from=a??b,to=b??a;
  const fret=mix(from?.fret??7,to?.fret??7,u);
  const string=mix(from?.string??2,to?.string??2,u);
  const touch=before<after?b:a;
  const dt=touch?t-touch.t:10;
  let sweep=0,tilt=0;
  if(a&&b&&distance<.47){
    const p=after/distance;
    // Интерполяция с нулевой скоростью на развороте. На быстрой
    // дроби амплитуда ограничена временем на движение.
    const amp=mix(a.amp,b.amp,ease(p));
    const s=Math.sin(Math.PI*p);
    sweep=-a.dir*amp*Math.min(1,distance/.17)*s;
    tilt=a.dir*Math.cos(Math.PI*p);
  }else if(touch){
    const w=dt<0?touch.width*1.16:touch.width;
    const z=dt/w;
    sweep=-touch.dir*touch.amp*Math.sin(clamp(z,-1,1)*1.57)*ease((.235-Math.abs(dt))/.135);
    tilt=touch.dir*Math.exp(-z*z*1.5);
  }
  const impact=a?a.strength*Math.exp(-after*15):0;
  // Корпус реагирует с конечной скоростью, без скачка в кадре удара.
  let recoil=0;
  for(let j=i-1;j>=0;j--){
    const elapsed=t-track[j].t;
    if(elapsed>.53)break;
    recoil+=track[j].strength*Math.exp(-elapsed*12)*ease(elapsed/.067);
  }
  const finger=mix(from?.finger??0,to?.finger??0,u);
  const ring=a?Math.exp(-after*8.6)*a.drive:0;
  const hold=a&&a.hold>0?ease(after/.11)*ease(Math.min(a.hold-after,before)/.09):0;
  const shift=Math.abs((to?.fret??7)-(from?.fret??7))*4*u*(1-u);
  return {fret,string,sweep,tilt,impact,ring,hold,shift,finger,recoil,ordinal:i,
    active:!!touch&&Math.abs(dt)<.22,accent:!!a?.accent,age:after};
}
