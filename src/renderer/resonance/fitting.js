import {looks,chosen} from './agata-look.js';

export function wardrobe(host,scene,done){
 const el=document.createElement('section');
 el.className='ns-wardrobe';
 el.setAttribute('aria-label','Просмотр образа Агаты');
 const {index,glow}=chosen();
 el.innerHTML=`<small>АГАТА · ПРОСМОТР</small><h2>${looks[index]}</h2>
  <p>${glow?"Линии светятся в цвет глаз":"Свечение линий выключено"}</p>
  <div class="ns-try"><button data-pose="step">Шаг</button><button data-pose="turn">Поворот</button><button data-pose="arms">Руки вверх</button></div>
  <button data-customize>Изменить в настройках ↗</button>
  <button data-ready>Готово　✓</button>`;
 function close(customize=false){
   if(!el.isConnected)return;
   scene.fit(null);el.remove();host.classList.remove('ns-fitting');done(customize);
 }
 host.classList.add('ns-fitting');host.append(el);scene.fit('idle');
 el.onclick=e=>{
   const b=e.target.closest('button');if(!b)return;
   if(b.hasAttribute('data-ready'))return close();
   if(b.hasAttribute('data-customize'))return close(true);
   if(b.dataset.pose)scene.fit(b.dataset.pose);
 };
 el.querySelector('[data-pose]').focus({preventScroll:true});
 return close;
}
