'use strict';
// Общая настройка Windows. Не зависит от аккаунта Звука и не уходит на сервер.
window.AppIcons = (() => {
  const names = {auto:'По теме',nova:'Nova',agata:'Агата',glass:'Стекло',miku:'Мику',
                 stage:'Сцена',pulse:'Пульс',chalk:'Светлая',ink:'Тёмная',custom:'Своя'};
  const prefix='data:image/png;base64,';
  const empty='brand.png';
  let design, mode='auto', custom='', current=empty, saved='', ready, busy=false, notice='', problem=false, isolated=false;
  const resolve = key => key==='auto' ? ({liquid:'glass',miku:'miku',agata:'agata'}[design]||'nova') : key;
  const src = key => {
    const id=resolve(key);
    return id==='nova' ? empty : id==='custom' ? custom : 'assets/icons/'+id+'.svg';
  };
  const emit = () => window.dispatchEvent(new Event('nova:icon'));
  const api = options => window.zvuk.appIcon(options);
  const mark = () => {
    for(const node of document.querySelectorAll('.brand .nova-mark,.ns-person img,.help-intro>img'))node.src=current;
    const fav=document.querySelector('link[rel="icon"]');
    if(fav)fav.href=current;
  };

  async function raster(url) {
    const img=new Image();
    img.src=url;
    try{await img.decode()} catch {throw Error('Файл не читается. Выберите другой PNG или ICO.')}
    const w=img.naturalWidth,h=img.naturalHeight;
    if(!w||!h||w>4096||h>4096)throw Error('Максимальный размер — 4096 × 4096 пикселей.');
    const canvas=document.createElement('canvas');
    canvas.width=canvas.height=256;
    const ctx=canvas.getContext('2d',{willReadFrequently:true});
    ctx.imageSmoothingQuality='high';
    const scale=256/Math.max(w,h);
    ctx.drawImage(img,(256-w*scale)/2,(256-h*scale)/2,w*scale,h*scale);
    if(!ctx.getImageData(0,0,256,256).data.some((v,i)=>i%4===3 && v>0))throw Error('Иконка полностью прозрачная.');
    return canvas.toDataURL();
  }

  async function uploaded(file){
    if(file.size>5*1024*1024)throw Error('Выберите PNG или ICO до 5 МБ.');
    const view=new DataView(await file.slice(0,32).arrayBuffer());
    const png=view.byteLength>=24 && view.getUint32(0)===0x89504e47 && view.getUint32(4)===0x0d0a1a0a;
    const ico=view.byteLength>=22 && view.getUint32(0)===0x00000100 && view.getUint16(4,true)>0;
    if(!png&&!ico)throw Error('Поддерживаются только файлы PNG и ICO.');
    if(png && Math.max(view.getUint32(16),view.getUint32(20))>4096)throw Error('Максимальный размер — 4096 × 4096 пикселей.');
    const url=URL.createObjectURL(file.slice(0,file.size,png?'image/png':'image/x-icon'));
    try{return await raster(url)} finally{URL.revokeObjectURL(url)}
  }

  function resultText(report,refresh){
    if(report.isolated)return 'В тестовом режиме меняется только иконка окна.';
    if(report.failed||!report.shell)return 'Иконка окна изменена. Не все значки Windows удалось обновить.';
    if(report.cached)return 'Иконка сохранена.';
    if(report.pinned)return 'Иконка для панели задач и ярлыков сохранена.';
    if(report.found)return 'Иконка окна и ярлыки Nova обновлены.';
    return refresh?'Ярлыки этой копии Nova не найдены.':'Иконка окна изменена. Ярлыки этой копии Nova не найдены.';
  }

  // Сериализуем запись в Windows. Если стиль изменился в процессе, применим последний.
  let pending;
  async function apply(key,{file,refresh=false,silent=false}={}){
    if(busy){pending=[key,{file,refresh,silent}];return}
    busy=true;
    problem=false;
    notice=silent?'':'Обновляем значок…';
    emit();
    try{
      const url=file?await uploaded(file):src(key);
      if(!url)throw Error('Сначала выберите PNG или ICO.');
      const png=key==='custom'?url:await raster(url);
      const report=await api({mode:key,png:png.slice(prefix.length),refresh});
      if(!report)throw Error('Нет ответа от Windows.');
      if(key==='custom')custom=png;
      current=url;
      mode=key;
      saved=url;
      isolated=!!report.isolated;
      mark();
      problem=!!report.failed||!report.shell;
      notice=(!silent||problem)?resultText(report,refresh):'';
    }catch(error){
      problem=true;
      notice=error?.message||String(error);
    }finally{
      busy=false;
      emit();
      if(pending){
        const args=pending;
        pending=null;
        if(args[0]!=='auto'||!args[1].silent||mode==='auto')await apply(...args);
      }else if(!problem&&mode==='auto'&&src(mode)!==saved)await apply(mode,{silent:true});
    }
  }

  async function start(){
    try{
      const state=await api({})||{};
      isolated=!!state.isolated;
      if(state.custom)custom=prefix+state.custom;
      if(state.mode==='custom'&&!custom)throw Error('Своя иконка недоступна. Загрузите файл заново.');
      mode=Object.hasOwn(names,state.mode)?state.mode:'auto';
      current=src(mode);
      mark();
      await apply(mode,{silent:true});
    }catch(error){
      problem=true;
      notice=error?.message||String(error);
    }finally{emit()}
  }
  function theme(value){
    if(window.ZG_MOBILE || !window.zvuk?.appIcon || value===design)return;
    design=value;
    if(!ready)ready=start();
    else if(mode==='auto'&&src(mode)!==saved&&!busy)apply(mode,{silent:true});
    emit();
  }
  function html(){
    const choices=Object.entries(names).map(([id,label])=>
      `<button type="button" class="ai-choice" data-icon-id="${id}" aria-pressed="false">
        <span class="ai-art"><img alt="" draggable="false" ${id==='custom'?'hidden':'src="'+src(id)+'"'}>
        ${id==='custom'?'<span class="ai-add">'+icon('plus')+'</span>':''}
        ${id==='auto'?'<span class="ai-auto">'+icon('sparkle')+'</span>':''}
        <span class="ai-check">${icon('check')}</span></span><span>${label}</span>
      </button>`).join('');
    return `<div class="ai-box" data-field="appIcon">
      <div class="ai-top">
        <div class="ai-copy"><b></b><small>В окне, на панели задач и на ярлыках Windows</small></div>
        <div class="ai-demo" aria-hidden="true">
          <span class="ai-start"></span><span class="ai-search">${icon('search')}</span>
          <span class="ai-folder"></span><span class="ai-pin"><img src="brand.png" alt=""></span><span class="ai-photos"></span>
        </div>
      </div>
      <div class="ai-grid" role="group" aria-label="Иконка приложения">${choices}</div>
      <div class="ai-bottom"><input hidden type="file" accept=".png,.ico,image/png,image/x-icon,image/vnd.microsoft.icon" aria-label="Загрузить иконку">
        <button type="button" class="ai-pick">${icon('image')}<span>Загрузить свою</span></button>
        <small>PNG или ICO до 5 МБ</small>
        <button type="button" class="ai-sync">${icon('refresh')}Обновить ярлыки</button>
      </div>
      <div class="ai-status" role="status" aria-live="polite"></div>
      <div class="ai-help" hidden>Если на панели задач остался старый значок, открепите Nova и закрепите заново из меню «Пуск».</div>
    </div>`;
  }

  function mount(root,signal){
    const box=root.querySelector('.ai-box');
    if(!box)return;
    const one=s=>box.querySelector(s);
    const buttons=[...box.querySelectorAll('.ai-choice')];
    const input=one('input');
    const on=(el,event,handler)=>el.addEventListener(event,handler,{signal});
    const pick=()=>{input.value='';input.click()};
    let hovering='', hint=false;
    function preview(key=mode){
      if(key==='custom'&&!custom)key=mode;
      const label=key==='auto'?'По теме · '+names[resolve(key)]:names[key];
      one('.ai-copy b').textContent=(key===mode?'':'Пример · ')+label;
      one('.ai-pin img').src=key===mode?current:src(key);
    }
    function render(){
      for(const b of buttons){
        const id=b.dataset.iconId;
        b.setAttribute('aria-pressed',String(id===mode));
        const img=b.querySelector('img');
        const url=src(id);
        if(url&&img.getAttribute('src')!==url)img.src=url;
        img.hidden=!url;
        if(id==='custom')b.querySelector('.ai-add').hidden=!!custom;
      }
      one('.ai-pick span:last-child').textContent=custom?'Заменить свою':'Загрузить свою';
      one('.ai-pick').title='Квадратная иконка от 256 × 256 пикселей выглядит чётче всего';
      one('.ai-sync').hidden=isolated;
      one('.ai-sync').disabled=busy;
      one('.ai-copy small').textContent=isolated?'Иконка этой тестовой копии':'В окне, на панели задач и на ярлыках Windows';
      one('.ai-status').textContent=notice;
      one('.ai-status').classList.toggle('ai-error',problem);
      one('.ai-help').hidden=!hint||busy||isolated;
      box.setAttribute('aria-busy',String(busy));
      preview(hovering||mode);
      const mark=root.querySelector('.ns-person img');
      if(mark)mark.src=current;
    }
    for(const b of buttons){
      const id=b.dataset.iconId;
      on(b,'pointerenter',()=>{hovering=id;preview(id)});
      on(b,'pointerleave',()=>{hovering='';preview()});
      on(b,'focus',()=>preview(id));
      on(b,'blur',()=>preview());
      on(b,'click',async()=>{
        hint=false;
        if(id==='custom'&&!custom)return pick();
        await ready;
        if(id!==mode||busy||problem)apply(id);
        else render();
      });
    }
    on(input,'change',async()=>{
      const file=input.files[0];
      if(!file)return;
      hint=false;
      await ready;
      apply('custom',{file});
    });
    on(one('.ai-pick'),'click',pick);
    on(one('.ai-sync'),'click',async()=>{await ready;hint=true;apply(mode,{refresh:true})});
    on(window,'nova:icon',render);
    render();
  }

  return {theme,html,mount,get current(){return current}};
})();
