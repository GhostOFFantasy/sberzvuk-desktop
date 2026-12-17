// В каталоге — моно f32 16 кГц и JSON-массивы [начало, конец, высота].
// Исходные аудиофайлы не поставляются с приложением.
import fs from 'node:fs';
import {join} from 'node:path';
import {timbre} from '../src/renderer/resonance/timbre.js';
const dir=process.argv[2];
for(const file of fs.readdirSync(dir).filter(f=>f.endsWith('.json')).sort()){
  const bytes=fs.readFileSync(join(dir,file.replace('.json','.pcm')));
  const x=new Float32Array(bytes.buffer,bytes.byteOffset,bytes.length/4);
  const id=file.split('_')[0];
  const rates=['f1','m5','f3','m9','m7'].includes(id)?[100]:[100,114,87,133];
  for(const rate of rates){
    const pcm=rate===100?x:Float32Array.from({length:Math.floor(x.length*100/rate)},(_,i)=>{
      const k=i*rate/100,j=Math.floor(k);
      return ((1-(k-j))*x[j]+(k-j)*(x[j+1]||0))+.085*(x[j-601]||0);
    });
    const {features}=timbre(pcm);
    fs.writeFileSync(join(dir,file.replace('.json',rate===100?'.feat':'.'+rate+'.feat')),features);
  }
}

