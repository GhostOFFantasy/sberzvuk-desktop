import {analyze,analyzeParts} from './music.js';
import {downmix} from './mixdown.js';

self.onmessage=({data:{left,right,rate,channels}})=>{
  try{
    const report=p=>postMessage({p});
    const mix=left?downmix(left,right,rate,channels?.[0].length):null;
    const result=channels?analyzeParts(channels,report,mix):analyze(mix,report);
    postMessage({result},[result.light.buffer,result.energy.buffer]);
  }catch(e){postMessage({error:e.message})}
};
