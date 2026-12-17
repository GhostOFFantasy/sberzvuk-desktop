// Сопоставление спектрального пика с началом звука. Короткие окна нужны
// для щелчка и согласной, длинные — для низких частот и мягкой атаки.
// Буферы принадлежат одному вызову анализа и переиспользуются между пиками.
export function attackReader(x){
  const n=104;
  const full=new Float64Array(n+1),top=full.slice(),mid=full.slice();
  return function read(at){
    const from=Math.round(at*16000)-16*60;
    let a=0,b=0,c=0;
    for(let i=0;i<n;i++){
      const end=from+(i+1)*16;
      for(let j=Math.max(0,end-16);j<end&&j<x.length;j++){
        const s=x[j];
        a+=s*s;
        b+=(s-(j?x[j-1]:0))**2;
        c+=(s-(j>4?x[j-5]:0))**2;
      }
      full[i+1]=a;top[i+1]=b;mid[i+1]=c;
    }
    let time=at,best=0,rise=0,edge=0;
    for(let k=0;k<3;k++){
      const v=k===0?full:k===1?mid:top;
      const len=k?6:11;
      const noise=(v[n]-v[0])/n*.045+1e-10+full[n]/n*[0,.001,.00018][k];
      // Сила фронта относительно предыдущих 30 мс и тела этой же ноты.
      for(let j=25;j<=85;j++){
        const before=(v[j]-v[j-len])/len;
        const after=(v[j+len]-v[j])/len;
        if(after<=before)continue;
        const ratio=(after-before)/(after+before+noise);
        const quiet=(v[j]-v[j-24])/24;
        const sustained=(v[j+16]-v[j])/16;
        const gain=(sustained-quiet)/(sustained+quiet+noise);
        const score=Math.sqrt((after-before)/noise)*ratio*(.64+.36*gain)/
          (1+((j-60)/23)**2);
        if(score>best){
          best=score;time=(from+j*16)/16000;
          rise=ratio;
        }
        edge=Math.max(edge,Math.min(ratio,gain)*Math.min(1,after/(4*noise)));
      }
    }
    // Не подтягивать плотный микс к случайной полуволне. На мягкой атаке
    // допускаем более раннее начало, если его подтверждает рост энергии.
    if(rise<.51||best<1.17)time=at;
    return {t:Math.max(0,time),edge};
  };
}
