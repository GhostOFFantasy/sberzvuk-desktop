import {lower} from './session.js';

// Отдельная подсказка нот. Щелчки планируются по звуковым часам заранее,
// иначе на устройстве с большим выходным буфером они фальшиво опаздывают.
export function guide(){
  const nodes=new Set();
  let active=null,cursor=0;
  function clear(){
    for(const n of nodes){try{n.stop()}catch{}}
    nodes.clear();active=null;
  }
  function schedule(session,now,delay,rate){
    const fx=window.AudioFX,ctx=fx?.ctx;
    if(ctx?.state!=='running'||!fx.vol)return;
    const audioNow=now+delay*rate;
    const notes=session.notes;
    if(active!==session){clear();active=session;cursor=lower(notes,audioNow-.016)}
    while(cursor<notes.length&&notes[cursor].t<audioNow+.134*rate){
      const a=notes[cursor++];
      if(a.t<audioNow-.023||a.t===notes[cursor-2]?.t)continue;
      const at=ctx.currentTime+Math.max(0,(a.t-audioNow)/rate);
      const n=ctx.createOscillator(),gain=ctx.createGain();
      n.type='sine';n.frequency.setValueAtTime(a.hold?1390:a.accent?1150:950,at);
      n.frequency.exponentialRampToValueAtTime(640,at+.034);
      gain.gain.setValueAtTime(.0001,at);gain.gain.linearRampToValueAtTime(a.accent?.105:.084,at+.002);
      gain.gain.exponentialRampToValueAtTime(.0001,at+.05);
      n.connect(gain);gain.connect(fx.vol);nodes.add(n);
      n.onended=()=>{nodes.delete(n);n.disconnect();gain.disconnect()};
      n.start(at);n.stop(at+.055);
    }
  }
  return {schedule,clear};
}
