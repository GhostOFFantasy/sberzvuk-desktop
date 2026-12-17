// Стерео с противофазой нельзя усреднять вслепую. Проверяем каждый блок
// и плавно переводим веса к одному каналу только при заметном взаимном
// вычитании. Канал со сменой полярности не создаёт скачка на стыке.
export function downmix(left,right,rate=16000,length=left.length){
  if(right){
    const step=Math.round(rate*.18);
    let mix=.5;
    for(let i=0;i<left.length;i+=step){
      const end=Math.min(i+step,left.length);
      let sum=0,diff=0;
      for(let j=i;j<end;j+=5){
        sum+=Math.abs(left[j]+right[j]);diff+=Math.abs(left[j]-right[j]);
      }
      const target=diff>0?.5*Math.min(1,Math.max(0,(sum/diff-.12)*3)):.5;
      if(!i)mix=target;
      const count=Math.max(1,Math.min(end-i,Math.round(rate*.015)));
      const d=(target-mix)/count;
      for(let j=i;j<end;j++){
        if(j-i<count)mix+=d;
        left[j]+=mix*(right[j]-left[j]);
      }
      mix=target;
    }
  }
  if(rate===16000)return left;
  // Симметричное окно перед понижением частоты, интерполяция без
  // округления периода. Масштаб времени совпадает с выходом HTDemucs.
  const result=new Float32Array(length),step=rate/16000;
  for(let i=0;i<length;i++){
    const p=i*step,j=Math.floor(p),d=p-j;
    const a=left[j-2]||0,b=left[j-1]||0,c=left[j]||0,
      e=left[j+1]||0,f=left[j+2]||0,g=left[j+3]||0;
    result[i]=((a+4*b+6*c+4*e+f)*(1-d)+(b+4*c+6*e+4*f+g)*d)/16;
  }
  return result;
}
