// Используем тот же источник и тот же порядок, что у экрана «Любимые треки».
// В списке одновременно монтируется одна страница, поиск работает по всей коллекции.
const normal=s=>String(s||'').toLocaleLowerCase('ru').replaceAll('ё','е').trim();
const artists=t=>t.artists?.map(a=>a.title).filter(Boolean).join(', ')||'Без исполнителя';
const length=t=>Math.floor(t/60)+':'+String(Math.floor(t%60)).padStart(2,'0');
const collator=new Intl.Collator('ru',{numeric:true,sensitivity:'base'});
const pageSize=48;
async function fetchTracks(){
  const ordered=await App.likedTracks().catch(()=>null);
  if(ordered?.length)return ordered;
  const ids=await App.readCollection('getLikedTrackIds');
  if(!ids?.length)return [];
  const found=await window.api('getTracks',ids);
  const items=window.Originals?.recover(ids,found)??found;
  const map=new Map(items.map(t=>[String(t.id),t]));
  return ids.map(id=>map.get(String(id))).filter(Boolean);
}
export function favorites({set,content,choose,prefs}){
  set('favorites',`<section class="rs-library">
    <div class="rs-libhead"><div><small>ВЫБОР КОМПОЗИЦИИ</small><h2>Любимые треки</h2></div>
    <button data-do="menu">Назад</button></div>
    <div class="rs-find">
      <input type="search" aria-label="Найти трек" placeholder="Трек, исполнитель или альбом" maxlength="160" autocomplete="off">
      <select aria-label="Сортировка"><option value="recent">Сначала новые</option><option value="old">Сначала старые</option><option value="name">По названию</option><option value="artist">По исполнителю</option><option value="duration">По длительности</option></select>
      <button data-random disabled>Случайный</button>
    </div>
    <div class="rs-libstatus" role="status">Загружаем коллекцию…</div>
    <div class="rs-list" role="list" aria-label="Любимые треки"></div>
    <footer><span>Выбери трек для настройки или нажми ▶, чтобы начать игру</span>
      <button data-prev aria-label="Назад по списку">‹</button><b></b><button data-next aria-label="Дальше по списку">›</button></footer>
    </section>`);
  const root=content.querySelector('.rs-library'),$=s=>root.querySelector(s);
  const input=$('input'),sort=$('select'),list=$('.rs-list'),status=$('.rs-libstatus'),random=$('[data-random]');
  let rows=[],filtered=[],tracks=[],page=prefs.page||0;
  input.value=prefs.query||'';sort.value=prefs.order||'recent';
  input.focus({preventScroll:true});
  $('footer').hidden=true;
  const node=(name,cls,value)=>{
    const el=document.createElement(name);el.className=cls;
    if(value!=null)el.textContent=value;return el;
  };
  function render(){
    const frag=document.createDocumentFragment(),n=filtered.length;
    const pages=Math.max(1,Math.ceil(n/pageSize));
    page=prefs.page=Math.max(0,Math.min(pages-1,page));
    const offset=page*pageSize,count=Math.min(n,offset+pageSize);
    random.disabled=!n;
    status.textContent=n?(input.value?'Найдено '+n+' из '+rows.length:'В коллекции · '+n):rows.length?'Ничего не найдено. Измени запрос.':'Пока пусто. Добавь трек в любимые в плеере.';
    for(let i=offset;i<count;i++){
      const {t,who}=filtered[i];
      const id=t.id,wrap=node('div','rs-choice');
      wrap.setAttribute('role','listitem');
      const current=String(id)===String(window.Player.current?.id);
      if(current)wrap.dataset.selected='true';
      const pick=node('button','rs-pick');pick.dataset.pick=i;
      const cover=node('span','rs-pickart','♫'),url=window.cover?.(t,100);
      if(url){
        const img=new Image();img.loading='lazy';img.decoding='async';img.alt='';
        img.onerror=()=>img.remove();img.src=url;cover.append(img);
      }
      const text=node('span','rs-names'),title=node('b','',t.title);
      text.append(title,node('span','',who));
      pick.title=t.title+' · '+who;
      pick.append(cover,text,node('span','rs-length',t.duration?length(t.duration):'—'));
      const play=node('button','rs-begin','▶');play.dataset.start=i;
      play.title='Сыграть «'+t.title+'»';play.setAttribute('aria-label',play.title);
      wrap.append(pick,play);frag.append(wrap);
    }
    list.replaceChildren(frag);list.scrollTop=0;
    $('footer').hidden=!n;
    $('footer b').textContent=(page+1)+' / '+pages;
    $('[data-prev]').disabled=page===0;$('[data-next]').disabled=page+1>=pages;
  }
  function filter(reset=true){
    if(reset)page=0;
    prefs.order=sort.value;prefs.query=input.value;
    const words=normal(input.value).split(/\s+/).filter(Boolean);
    filtered=rows.filter(r=>words.every(w=>r.search.includes(w)));
    if(sort.value==='old')filtered.reverse();
    else if(sort.value==='duration')filtered.sort((a,b)=>a.t.duration-b.t.duration);
    else if(sort.value==='name')filtered.sort((a,b)=>collator.compare(a.t.title,b.t.title));
    else if(sort.value==='artist')filtered.sort((a,b)=>collator.compare(a.who,b.who));
    tracks=filtered.map(r=>r.t);
    render();
  }
  let loaded=false;
  input.oninput=()=>{if(loaded)filter()};
  sort.onchange=()=>{if(loaded)filter()};
  root.onclick=e=>{
    const button=e.target.closest('button');
    if(!button||button.disabled)return;
    const {pick,start,prev,next,random}=button.dataset;
    if(prev!=null||next!=null){page+=prev!=null?-1:1;render();list.querySelector('button')?.focus();return}
    if(random!=null&&tracks.length)return choose(tracks,Math.floor(Math.random()*tracks.length),false);
    if(pick!=null||start!=null)choose(tracks,Number(start??pick),start!=null);
  };
  root.onkeydown=e=>{
    e.stopPropagation();
    if(e.key==='Enter'&&e.target===input&&tracks.length){e.preventDefault();choose(tracks,0,false)}
    if(e.key!=='ArrowDown'&&e.key!=='ArrowUp'||e.target===sort)return;
    const buttons=[...list.querySelectorAll('.rs-pick')];
    if(!buttons.length)return;
    e.preventDefault();
    let i=buttons.indexOf(e.target)+(e.key==='ArrowDown'?1:-1);
    if(i<0){input.focus();return}
    if(i===buttons.length&&page*pageSize+i<tracks.length){page++;render();list.querySelector('button')?.focus();return}
    buttons[Math.min(i,buttons.length-1)].focus();
  };
  fetchTracks().then(songs=>{
    if(!root.isConnected)return;
    rows=songs.filter(t=>t?.id!=null).map(t=>{
      const who=artists(t);
      return {t,who,search:normal([t.title,who,t.release?.title].join(' '))};
    });
    loaded=true;filter(false);
  }).catch(()=>{
    if(!root.isConnected)return;
    status.textContent='Не удалось загрузить любимые треки. ';
    const again=node('button','','Повторить');again.dataset.do='favorites';status.append(again);
  });
}
