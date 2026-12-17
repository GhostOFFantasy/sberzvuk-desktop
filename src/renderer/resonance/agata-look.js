// Общий выбор персонажа в оформлении, «Резонансе» и иллюстрациях итогов.
export const looks=['Янтарь','Лёд','Ирис','Коралл'];
export const colors=[[1,.45,.125],[.12,.78,1],[.66,.35,1],[1,.135,.21]];
const key='nova.agata065.light';
export function chosen(){
  try{
    const v=JSON.parse(localStorage.getItem(key));
    if(Number.isInteger(v?.index)&&colors[v.index])return {index:v.index,glow:v.glow!==false};
  }catch{}
  return {index:0,glow:true};
}
export function choose(index,glow){
  if(!Number.isInteger(index)||!colors[index])return;
  const detail={index,glow:!!glow};
  try{localStorage.setItem(key,JSON.stringify(detail))}catch{}
  globalThis.dispatchEvent(new CustomEvent('agata-light',{detail}));
}
