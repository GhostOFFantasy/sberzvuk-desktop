// Через реальную цепочку WebView2, декодер, HTDemucs и Worker. Эталон
// создаётся до запуска анализа и не поступает в состав разметки.
import {withPlayer} from './window.mjs';
import {arrangement,measures,begin} from './score.mjs';
import {setTimeout as wait} from 'node:timers/promises';
import {strict as assert} from 'node:assert';
const j=JSON.stringify;
const tracks=process.env.NOVA_MUSIC?.split(',')||['groove','intro','swing','3beat','fast','air','fracture','sparse'];
async function run(neural){
  const {analyzeCurrent}=await import('./resonance/analysis.js');
  const {compose}=await import('./resonance/music.js');
  const start=performance.now(),signal=new AbortController().signal;
  const got=await analyzeCurrent(FX.round,signal,()=>{},neural);
  const map=compose(got.data,1);
  const elapsed=performance.now()-start;
  const cached=await analyzeCurrent(FX.round,signal,()=>{},neural);
  const same=JSON.stringify(map.notes)===JSON.stringify(compose(cached.data,1).notes);
  return {elapsed:Math.round(elapsed),notes:map.notes.map(n=>({t:n.t})),beats:map.beats,bpm:map.bpm,bar:map.bar,cache:cached.cached&&same,device:got.data.device};
}
await withPlayer(process.argv[2],async({evaluate:e})=>{
  const all=[];
  for(const [index,name] of tracks.entries()){
    const song=arrangement(name,0,44100);
    await e(`(()=>{const TAU=Math.PI*2,hz=n=>440*2**((n-69)/12);(${begin.toString()})((${arrangement.toString()})(${j(name)},0,44100),${80401+index})})()`);
    for(let i=0;i<60&&!await e('FX.round.audio.readyState>=1');i++)await wait(70);
    for(const neural of [false,true]){
      const x=await e('('+run.toString()+')('+neural+')');
      const stat={name,mode:neural?'ensemble':'mix',bpm:x.bpm,bar:x.bar,...measures(song,x),ms:x.elapsed,device:x.device};
      all.push(stat);
      console.log('SONG',j(stat));
      assert(x.cache);
    }
  }
  if(process.argv.includes('--check')){
    for(const mode of ['mix','ensemble']){
      const s=all.filter(x=>x.mode===mode),sum=k=>s.reduce((p,n)=>p+n[k],0);
      assert(sum('ok')/sum('n')>.955);
      assert(sum('primary')/sum('total')>.85);
      assert.equal(sum('ghost'),0);
    }
  }
});
