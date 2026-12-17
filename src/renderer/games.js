// Никаких запросов к GitHub до явной установки. Каталог работает без сети.
window.GamesHub = (() => {
  const call = (name,args={}) => window.__TAURI__.core.invoke('games_'+name,args);
  const bytes = n => (n/1048576).toFixed(1).replace('.',',')+' МБ';
  let ready=false,busy='',lastError='',list=[],refresh=0;
  async function load(check=true){
    const id=++refresh;
    const packs=await call('config',{check});
    if(id===refresh){
      list=packs;
      ready=!!packs.find(p=>p.id==='resonance')?.installed;
    }
    return packs;
  }
  const msg=e=>e?.message||String(e);
  const init=()=>load(false).catch(()=>{});
  window.addEventListener('DOMContentLoaded',init,{once:true});
  async function show(view){
    view.innerHTML=`<section class="library-games"><h1>Игры</h1>
      <p>Установите «Резонанс», чтобы играть под любимую музыку. Удаление игры не затронет треки и плейлисты.</p>
      <div id="gameStatus" role="status">Проверяем установку…</div><div id="gamesList"></div></section>`;
    const target=view.querySelector('#gamesList'),status=view.querySelector('#gameStatus');
    let removing='';
    const render=()=>{
      if(!target.isConnected)return;
      status.textContent=lastError;
      target.innerHTML=list.map(g=>`<article class="pack-${g.id}">
        <div class="pack-art" aria-hidden="true"><img src="assets/agata065/Agata-Compact.svg" alt=""></div>
        <div class="pack-copy"><small>Ритм-игра · ${g.installed?'Установлено':g.exists?'Нужно обновить':bytes(g.size)}</small>
        <h2>${esc(g.title)}</h2><p>${esc(g.description)}</p></div>
        <div class="pack-tools" data-pack="${g.id}">
        ${busy===g.id?'<span role="status">Установка…</span>':removing===g.id?
          `<span>Удалить ${bytes(g.size)}?</span><button class="btn" data-cancel>Отмена</button><button class="btn primary" data-yes>Удалить</button>`:
          `<button class="btn primary" ${busy?'disabled':''} ${g.installed?'data-game-play':'data-game-install'}="${g.id}">${g.installed?icon('play')+'Играть':g.local?'Установить из ZIP':g.exists?'Обновить':'Скачать'}</button>
          ${g.exists?`<button class="btn" data-game-remove="${g.id}" ${busy?'disabled':''}>Удалить</button>`:''}`}
        </div></article>`).join('');
    };
    target.onclick=async event=>{
      const b=event.target.closest('button');
      if(!b||busy)return;
      const id=b.closest('[data-pack]').dataset.pack;
      const d=b.dataset;
      lastError='';
      if(d.gamePlay)return App.navigate('resonance');
      if(d.gameRemove||'cancel' in d){
        removing=d.gameRemove||'';render();
        target.querySelector(removing?'[data-cancel]':`[data-game-remove="${id}"]`)?.focus();return;
      }
      const remove='yes' in d;
      removing='';busy=id;render();
      try{
        await call(remove?'remove':'download',{id});
        await load();
        if(id==='resonance'&&remove)indexedDB.deleteDatabase('nova.resonance');
      }catch(e){lastError=msg(e)}
      finally{
        busy='';
        if(target.isConnected){
          render();
          target.querySelector(`[data-pack="${id}"] button`)?.focus({preventScroll:true});
        }else if(document.querySelector('#gamesList'))show(document.querySelector('#view'));
      }
    };
    try{await load();render()}catch(e){status.textContent=msg(e)}
  }
  async function play(view){
    let link;
    try{
      const pack=(await load()).find(p=>p.id==='resonance');
      if(!view.isConnected)return;
      if(!pack?.installed)return App.navigate('games',{}, {replace:true});
      link=document.createElement('link');
      link.rel='stylesheet';
      link.href='resonance/style.css';
      const style=new Promise((ok,fail)=>{link.onload=ok;link.onerror=()=>fail(new Error('Ошибка загрузки оформления игры'))});
      document.head.append(link);
      const [game]=await Promise.all([import('./resonance/main.js'),style]);
      if(!view.isConnected)return link.remove();
      const handle=game.mount();
      if(!view.isConnected){handle.destroy();link.remove();return}
      Views._pulse={...handle,destroy(){try{handle.destroy()}finally{link.remove()}}};
    }catch(error){
      link?.remove();
      lastError='Не удалось запустить игру. '+msg(error);
      if(view.isConnected)await show(view);
    }
  }
  return {show,play,get ready(){return ready}};
})();
