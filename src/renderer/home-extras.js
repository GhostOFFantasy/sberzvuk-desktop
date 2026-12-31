'use strict';
// A track can be near both ends. Keep common picks in the centre, without duplicating
// the endpoints or transferring the flow controller's playback/feedback metadata.
const HomeExtras = (() => {
  const id=t=>String(t?.id??'');
  function bridge(a,b,left,right) {
    if(!id(a)||!id(b)||id(a)===id(b))return [];
    const clean=list=>HomeMixes.unique(list||[],[id(a),id(b)]);
    const x=clean(left),y=clean(right),ids=new Set(y.map(id));
    const middle=x.filter(t=>ids.has(id(t))).sort((p,q)=>
      x.indexOf(p)+y.findIndex(t=>id(t)===id(p))-x.indexOf(q)-y.findIndex(t=>id(t)===id(q))).slice(0,2);
    const used=new Set(middle.map(id));
    // Take one from each side per round so identical neighbourhoods don't starve the finish.
    const start=[],end=[];
    for(let i=0;i<Math.max(x.length,y.length);i++){
      for(const [list,track] of [[start,x[i]],[end,y[i]]]){
        if(track&&list.length<4&&!used.has(id(track))){used.add(id(track));list.push(track)}
      }
    }
    const via=[...start,...middle,...end.reverse()];
    return via.length?[a,...via,b]:[];
  }
  const screens={
    route:['Музыкальный маршрут','От одной песни к другой','shuffle'],
    radar:['Радар новинок','Свежие релизы любимых артистов','sparkle'],
    past:['Машина времени','По месяцам и забытые любимые','clock'],
    sessions:['Сессии','Очередь и позиция в треке','queue']
  };
  const tracks=t=>t.title+' · '+artistsText(t.artists||[]);
  const stamp=d=>new Date(d).toLocaleDateString('ru-RU',{day:'numeric',month:'short',year:'numeric'});
  const numeric=x=>/^\d{1,24}$/.test(x);
  const validSession=s=>Array.isArray(s?.ids)&&s.ids.length<=100&&s.ids.every(k=>typeof k==='string'&&numeric(k))&&
    Number.isInteger(s.index)&&!!s.ids[s.index]&&Number.isFinite(s.at)&&Number.isFinite(s.pos)&&s.pos>=0&&typeof s.name==='string';
  function create({dialog,one,open,result,gather,history,alive,owner,persistent,signal}){
    const sessionKey='zg.sessions.v1.'+owner;
    let snapshots=[];
    const current=()=>alive()&&dialog.open;
    const menu=()=>{
      open('Подборки','sparkle',`<div class="hx-menu">${Object.entries(screens).map(([k,[title,detail,ic]])=>
        `<button data-extra="${k}">${icon(ic)}<span class="hh-lines"><b>${title}</b><small>${detail}</small></span>${icon('chevronRight')}</button>`).join('')}</div>`,'extras');
    };
    function screen(key,html){
      const [title,,ic]=screens[key];
      open(title,ic,html,key);
      const opts=one('.hh-options');
      one('.hh-dialog header>.i')?.remove();
      one('.hh-dialog header').insertAdjacentHTML('afterbegin',`<button data-extra="menu" aria-label="Назад к подборкам">${icon('chevronLeft')}</button>`);
      dialog.scrollTop=0;
      // A stale request cannot update a new dialog, even if the same tab reopens.
      return ()=>current()&&opts.isConnected;
    }
    function route(){
      const pool=gather(),pair=pool.slice(0,2);
      const valid=screen('route',`<div class="hh-duo">${['Начало','Финал'].map((title,i)=>
        `<label>${title}<input type="search" data-find="${i}" placeholder="Найти трек" autocomplete="off">
          <select data-end="${i}" aria-label="${title} маршрута"></select></label>`).join('')}</div>
        <button data-go class="hx-go">${icon('shuffle')}Построить маршрут</button>`);
      const go=one('[data-go]');
      let generation=0;
      const update=()=>{
        generation++;
        go.disabled=!pair[0]||!pair[1]||id(pair[0])===id(pair[1]);
        result([],go.disabled?'Выберите две разные песни':'Подберём похожие треки по пути от первой песни к последней.');
      };
      for(const i of [0,1]){
        const select=one('[data-end="'+i+'"]'),input=one('[data-find="'+i+'"]');
        let timer,seq=0;
        function fill(list,empty){
          const selected=list.find(t=>id(t)===id(pair[i]))||list[0];
          select.replaceChildren(...list.map(t=>new Option(tracks(t),id(t),false,t===selected)));
          if(!list.length)select.add(new Option(empty||'Нет совпадений',''));
          select.onchange=()=>{pair[i]=list[select.selectedIndex];select.title=select.selectedOptions[0]?.text||'';update()};
          select.onchange();
        }
        fill(pool,'Введите запрос');
        input.oninput=()=>{
          clearTimeout(timer);
          const query=input.value.trim(),n=++seq;
          if(!query)return fill(pool);
          const local=pool.filter(t=>tracks(t).toLowerCase().includes(query.toLowerCase()));
          fill(local,'Поиск…');
          timer=setTimeout(async()=>{
            if(!valid()||seq!==n)return;
            try{
              const response=await api('search',query,12);
              if(valid()&&seq===n)fill(HomeMixes.unique([...local,...(response?.tracks||[])]));
            }catch{if(valid()&&seq===n&&!local.length)fill([],'Нет связи')}
          },350);
        };
      }
      go.onclick=async()=>{
        const [a,b]=pair,n=++generation;
        const ok=()=>valid()&&generation===n;
        go.disabled=true;
        result([],'Ищем переходы…');
        try{
          const sets=await Promise.all([a,b].map(t=>api('getRelatedTracks',id(t),36).then(list=>list||[])));
          if(!ok())return;
          const pool=HomeMixes.unique(sets.flat(),[id(a),id(b)]);
          let sides=sets,usedNova=false;
          if(pool.length&&MyFlow.available&&!MyFlow.private){
            // The same anchor ranker used by Nova can use cached acoustic features.
            // No audio is fetched and preview scores are never logged as real plays.
            const ranked=await Promise.all([a,b].map((t,i)=>MyFlow.preview(
              HomeMixes.unique([...sets[i],...sets[1-i]],[id(a),id(b)]),t,'same').catch(()=>[])));
            if(!ok())return;
            const lookup=new Map(pool.map(t=>[id(t),t]));
            if(ranked.every(rows=>rows.length>=3)){
              sides=ranked.map(rows=>rows.map(t=>lookup.get(id(t))).filter(Boolean));
              usedNova=true;
            }
          }
          const list=bridge(a,b,...sides);
          result(list,list.length?(usedNova?'По сходству треков и рекомендациям Nova':'По рекомендациям Звука'):'Для этих песен переходов пока нет. Попробуйте другую пару.');
        }catch{if(ok())result([],'Не удалось получить похожие треки. Попробуйте ещё раз.')}
        finally{if(ok())go.disabled=false}
      };
    }

    async function radar(){
      const valid=screen('radar','<div class="hx-inline"><span role="status"></span><button data-radar-more>Ещё артисты</button></div>');
      const more=one('[data-radar-more]'),status=one('.hx-inline span'),area=one('.hh-result');
      const ids=[...App.likes.artist],releases=new Map();
      let count=0,errors=0;
      if(!ids.length){more.hidden=true;return result([],'Добавьте любимых исполнителей, чтобы следить за их релизами.')}
      async function load(){
        more.disabled=true;
        const limit=Math.min(count+6,ids.length);
        status.textContent='Проверяем релизы…';
        while(valid()&&count<limit){
          const batch=ids.slice(count,Math.min(count+2,limit));
          const results=await Promise.allSettled(batch.map(k=>api('getArtist',k)));
          if(!valid())return;
          count+=batch.length;
          for(const data of results){
            const a=data.value;
            if(!a){errors++;continue}
            for(const r of a.releases||[]){
              const when=Date.parse(r.date);
              if(id(r)&&r.title&&when<=Date.now()&&when>=Date.now()-90*86400000)
                releases.set(id(r),{r,artist:a.title,when});
            }
          }
        }
        if(!valid())return;
        more.hidden=count>=ids.length;
        more.disabled=false;
        status.textContent=`90 дней · Артисты ${count} из ${ids.length}${errors?' · Без ответа '+errors:''}`;
        const items=[...releases.values()].sort((a,b)=>b.when-a.when);
        if(!items.length)return result([],errors===count?'Нет связи с каталогом. Попробуйте позже.':'У проверенных артистов пока нет свежих релизов.');
        area.innerHTML=`<div class="hh-results hx-list">${items.map(({r,artist,when})=>
          `<button data-act="nav" data-view="release" data-id="${esc(id(r))}">
          <span class="hh-lines"><b>${esc(r.title)}</b><small>${esc(artistsText(r.artists||[])||artist||'')}</small></span>
          <time>${esc(stamp(when))}</time>${icon('chevronRight')}</button>`).join('')}</div>`;
      }
      more.onclick=load;await load();
    }
    function past(){
      const valid=screen('past',`<div class="hx-inline">
        <select data-month aria-label="Выберите месяц или забытые любимые"></select>
        <button data-older>Ещё из истории</button></div><small class="hx-hint" role="status"></small>`);
      const select=one('[data-month]'),more=one('[data-older]'),note=one('.hx-hint');
      const months=new Map(),recent=new Set();
      let offset=0,gen=0;
      const include=(track,value)=>{
        if(!id(track)||!track.title||!value)return;
        const d=new Date(value);
        if(!Number.isFinite(+d)||+d>Date.now())return;
        if(+d>=Date.now()-30*86400000)recent.add(id(track));
        const start=+new Date(d.getFullYear(),d.getMonth());
        if(!months.has(start))months.set(start,new Map());
        months.get(start).set(id(track),track);
      };
      for(const event of window.Recap?.current?.stats?.events||[])include(event.track,event.playedMs);
      for(const track of history())include(track,track.playedAt);
      async function display(){
        const n=++gen,month=months.get(+select.value);
        if(month)return result([...month.values()].slice(0,100),'Из доступной истории · До 100 разных треков');
        const ids=HomeMixes.order([...App.likes.track].filter(k=>!recent.has(String(k))),String(new Date().getDate())).slice(0,32);
        if(!ids.length)return result([],'В любимых нет других треков.');
        if(!months.size)return result([],'Здесь появятся подборки, когда будет доступна история с датами.');
        result([],'Сверяем с историей…');
        try{
          const list=await api('getTracks',ids);
          if(valid()&&gen===n)result(HomeMixes.unique(list||[]),'Любимые, которых нет в загруженной истории за последние 30 дней');
        }catch{if(valid()&&gen===n)result([],'Не удалось загрузить любимые треки.')}
      }
      function options(){
        const selected=select.value;
        const entries=[...months.keys()].sort((a,b)=>b-a).map(k=>
          new Option(new Date(k).toLocaleDateString('ru-RU',{year:'numeric',month:'long'}),String(k)));
        select.replaceChildren(...entries,new Option('Забытые любимые','likes'));
        if(selected)select.value=selected;
        display();
      }
      select.onchange=display;
      more.onclick=async()=>{
        more.disabled=true;note.textContent='Загружаем историю…';
        try{
          const r=await api('listeningHistory',100,offset);
          if(!valid())return;
          const list=Array.isArray(r)?r:r?.items;
          if(!Array.isArray(list))throw Error();
          const count=Number(r.rawCount)||list.length;
          for(const track of list)include(track,track.playedAt);
          offset+=count;
          more.hidden=Array.isArray(r)||count<100||offset>=3000;
          note.textContent=more.hidden?'Показаны доступные месяцы':'Загружено записей из истории · '+offset;
          options();
        }catch{if(valid())note.textContent='История недоступна. Можно повторить запрос.'}
        finally{more.disabled=false}
      };
      options();
      if(history().length>=100)offset=100;
      else if(!history().length)more.click();
      else more.hidden=true;
    }

    function sessions(){
      const valid=screen('sessions','<div class="hx-inline"><span>До 5 сессий · До 100 треков в каждой</span><button data-save>Сохранить очередь</button></div>');
      const save=one('[data-save]');
      if(MyFlow.private){save.hidden=true;return result([],'В приватном режиме сессии недоступны.')}
      if(persistent){
        try{
          const saved=JSON.parse(localStorage.getItem(sessionKey));
          snapshots=Array.isArray(saved)?saved.filter(validSession).slice(0,5):[];

        }catch{}
      }
      const store=next=>{
        if(!valid()||MyFlow.private)return;
        try{
          if(persistent)localStorage.setItem(sessionKey,JSON.stringify(next));
          snapshots=next;render();
        }catch{toast('Не удалось сохранить сессию',{error:true})}
      };
      const render=()=>{
        save.disabled=!numeric(id(Player.current))||snapshots.length>=5;
        one('.hx-inline span').textContent=snapshots.length===5?'Сохранено 5 из 5 · Удалите одну сессию для новой':'До 5 сессий · До 100 треков в каждой';
        if(!snapshots.length)return result([],Player.current?'Сохраните очередь, чтобы продолжить с этого момента.':'Включите песню, чтобы сохранить очередь и позицию.');
        one('.hh-result').innerHTML=`<div class="hh-results hx-list">${snapshots.map((s,i)=>
          `<div><button data-resume="${i}">${icon('play')}<span class="hh-lines"><b>${esc(s.name)}</b>
          <small>${stamp(s.at)} · ${fmtTime(s.pos)} · ${tracksWord(s.ids.length)}</small></span></button>
          <button data-forget="${i}" aria-label="Удалить сессию" title="Удалить сессию">${icon('close')}</button></div>`).join('')}</div>`;
      };
      save.onclick=()=>{
        if(!Player.current||snapshots.length>=5||!numeric(id(Player.current)))return;
        const begin=Math.max(0,Math.min(Player.index-10,Player.queue.length-100));
        const ids=Player.queue.slice(begin,begin+100).map(id);
        const index=Player.index-begin;
        if(!ids.every(numeric)||ids[index]!==id(Player.current))return toast('В очереди есть треки вне каталога');
        store([{ids,index,at:Date.now(),pos:Math.max(0,Math.floor(Player._position()||0)),name:tracks(Player.current)},...snapshots]);
      };
      one('.hh-result').onclick=async e=>{
        const b=e.target.closest('button');
        if(!b||MyFlow.private||!valid())return;
        const d=b.dataset;
        if(d.forget!=null)return store(snapshots.filter((_,i)=>i!==+d.forget));
        if(d.resume==null)return;
        const s=snapshots[+d.resume],seq=Player._sourceSeq;
        if(!s)return;
        b.disabled=true;
        try{
          const fetched=await api('getTracks',[...new Set(s.ids)]);
          if(!valid()||!b.isConnected||MyFlow.private||seq!==Player._sourceSeq)return;
          const byId=new Map(fetched.filter(Boolean).map(t=>[id(t),t]));
          const list=s.ids.map(k=>byId.get(k));
          if(!list[s.index])return toast('Сохранённая песня больше недоступна');
          const start=list.slice(0,s.index).filter(Boolean).length;
          dialog.close();
          Player.cue(list.filter(Boolean),start,s.pos,{kind:'list',title:'Сессия · '+s.name},null,[],true);
        }catch{if(valid())toast('Не удалось восстановить очередь',{error:true})}
        finally{b.disabled=false}
      };
      render();
    }

    const actions={menu,route,radar,past,sessions};
    dialog.addEventListener('click',e=>{
      const key=e.target.closest('[data-extra]')?.dataset.extra;
      if(key&&Object.hasOwn(actions,key))actions[key]();
    },{signal});
    return menu;
  }
  return {bridge,create,validSession};
})();
if(typeof module!=='undefined')module.exports=HomeExtras;
