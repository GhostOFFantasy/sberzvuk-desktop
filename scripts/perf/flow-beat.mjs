// Изолированный WebView2. Известные времена PCM и фактические фронты
// на выходе AudioFX. Звук в окно приглушён, системная громкость не меняется.
// node scripts/perf/flow-beat.mjs <exe> [--parts] [--check]
import {withResonance} from './window.mjs';
import {setTimeout as wait} from 'node:timers/promises';
import assert from 'node:assert/strict';
const parts=process.argv.includes('--parts');
const check=process.argv.includes('--check');
function setup(parts,fx){
  const rate=48000,marks=[];
  for(let i=0,t=.194;i<23;i++){
    marks.push(t);
    t+=i<8?.5:i<16?.395:.566;
  }
  const N=Math.ceil((marks.at(-1)+.26)*rate),data=new DataView(new ArrayBuffer(44+N*2));
  const tag=(i,s)=>[...s].forEach((v,j)=>data.setUint8(i+j,v.charCodeAt(0)));
  tag(0,'RIFF');data.setUint32(4,data.byteLength-8,true);tag(8,'WAVEfmt ');
  data.setUint32(16,16,true);data.setUint16(20,1,true);data.setUint16(22,1,true);
  data.setUint32(24,rate,true);data.setUint32(28,rate*2,true);data.setUint16(32,2,true);
  data.setUint16(34,16,true);tag(36,'data');data.setUint32(40,N*2,true);
  for(let i=0;i<marks.length;i++){
    const start=Math.round(marks[i]*rate);
    for(let n=0;n<rate*.20;n++){
      const s=n/rate,f=i%2?184:82;
      const x=.74*Math.sin(6.283185*(f*s+1.4*(1-Math.exp(-65*s))))*Math.exp(-31*s)+.18*Math.sin(6.283185*2350*s)*Math.exp(-204*s);
      data.setInt16(44+2*(start+n),Math.round(32000*x),true);
    }
  }
  const url=URL.createObjectURL(new Blob([data.buffer],{type:'audio/wav'}));
  const old=zvuk.call;
  zvuk.call=(op,...args)=>op==='getStream'?Promise.resolve({url,quality:'high'}):old(op,...args);
  localStorage.setItem('nova.res.settings',JSON.stringify({part:parts?-1:-2,level:1,quality:2}));
  FX.probe={marks,arrivals:[],samples:[],triggers:[],draw:[],guide:[]};
  Player.playList([{...FX.tracks[0],id:710223,duration:N/rate,title:'Три темпа'}]);
  if(fx){
    AudioFX.eq.enabled=true;
    AudioFX.eq.compressor=true;
    AudioFX.eq.enhancers.boost=8;
    AudioFX.apply();
  }
  App.navigate('resonance');
}
function sample(){
  const p=FX.probe,ctx=AudioFX.ctx,detector=AudioFX.analyser;
  const buf=new Float32Array(detector.fftSize);
  p.hz=ctx.sampleRate;p.base=ctx.baseLatency;p.latency=ctx.outputLatency;
  const snap=()=>Views._pulse.metrics();
  let active=false,passed=-1,done=0;
  function track(stamp){
    const g=snap();
    if(g.mode==='result')return;
    if(g.mode==='play')p.draw.push([stamp,g.visual,performance.now()]);
    requestAnimationFrame(track);
  }
  requestAnimationFrame(track);
  const rec=setInterval(()=>{
    const g=snap(),t=performance.now();
    if(g.mode==='result'||g.mode==='menu'){clearInterval(rec);return}
    if(g.mode!=='play')return;
    const c=ctx.currentTime,ts=ctx.getOutputTimestamp();
    if(p.samples.length===0||p.samples.at(-1)[1]!==c){
      p.samples.push([t,c,ts.contextTime,ts.performanceTime,Player.audio.currentTime,g.now,g.delay]);
      detector.getFloatTimeDomainData(buf);
      let j=0;
      while(j<buf.length&&Math.abs(buf[j])<.075)j++;
      if(j===buf.length)active=false;
      else if(!active&&j>0&&c-passed>.20){
        active=true;passed=c;
        const graph=c+(j-buf.length)/ctx.sampleRate;
        // Эти часы не используют ни разметку, ни позицию игрового транспорта.
        const arrival=ts.performanceTime+(graph-ts.contextTime)*1000;
        p.arrivals.push({graph,arrival,t,media:Player.audio.currentTime});
      }
    }
    const a=p.arrivals[done];
    if(!a||a.arrival>t)return;
    const lane=g.next?.lane;
    p.triggers.push({index:done,t,now:g.now,note:g.next?.t,lane});
    if(lane!=null){
      const code=['KeyD','KeyF','KeyJ','KeyK'][lane];
      for(const type of ['keydown','keyup'])window.dispatchEvent(new KeyboardEvent(type,{code,bubbles:true}));
    }
    done++;
  },3);
}
await withResonance(process.argv[2],async({evaluate:e})=>{
  const m='Views._pulse?.metrics?.()';
  async function until(expr,ms=20000){
    const end=Date.now()+ms;
    while(!await e('!!('+expr+')')){
      if(Date.now()>end)throw Error('Таймаут '+expr+' '+JSON.stringify(await e('['+m+',document.querySelector(".rs-message")?.textContent]')));
      await wait(76);
    }
  }
  await e('('+setup.toString()+')('+parts+','+process.argv.includes('--effects')+')');
  await until(m+'?.mode==="menu"&&Player.audio.readyState>1');
  await wait(650);
  await e('document.querySelector(".rs-app [data-do=full]").click()');
  await until(m+'?.mode==="count"',55000);
  await e('('+sample.toString()+')()');
  await until(m+'?.mode==="result"');
  const g=await e(m),p=await e('FX.probe');
  const rows=p.arrivals.map(({arrival,graph,t,media},i)=>{
    const mark=p.marks[i],g=p.triggers[i];
    const d=p.draw.reduce((a,b)=>Math.abs(a[0]-arrival)<Math.abs(b[0]-arrival)?a:b);
    const ms=x=>Math.round(x*1e4)/10;
    return {i,graph:ms(graph-mark),raw:ms(media-mark),out:Math.round(arrival-t),
      frame:ms(d[1]-mark)+Math.round(arrival-d[0]),input:g?ms(g.now-mark)-Math.round(g.t-arrival):null,
      note:g?.note!=null?ms(g.note-mark):null};
  });
  const stat=k=>{
    const v=rows.map(o=>o[k]).filter(Number.isFinite).sort((a,b)=>a-b);
    const abs=v.map(Math.abs).sort((a,b)=>a-b);
    return {median:v[v.length>>1],p95:abs[Math.ceil(abs.length*.95)-1],max:abs.at(-1)};
  };
  const report={device:g.device,hz:p.hz,base:p.base,output:p.latency,delay:g.delay,expected:p.marks.length,attacks:p.arrivals.length,notes:g.count,counts:g.counts,input:stat('input'),frame:stat('frame'),note:stat('note'),raw:stat('raw')};
  console.log('SYNC',JSON.stringify(report));
  console.log('SAMPLES',JSON.stringify(rows));
  if(process.argv.includes('--detail'))console.log('TIMING',JSON.stringify(p.samples.slice(0,20)));
  if(check){
    assert.equal(p.arrivals.length,p.marks.length);
    assert.equal(g.count,p.marks.length);
    assert(report.note.p95<14);
    assert(report.frame.p95<38);
    assert(report.input.p95<35);
    assert.equal(g.counts[3],0);
  }
});
