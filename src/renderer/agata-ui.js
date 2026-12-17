// Слои света повторяют прорези оригинального знака. Единственная анимация
// реакции живёт поверх клика, длинные списки используют одну маску из кэша.
window.AgataUI = (() => {
  const selector='[data-act="like"][data-type="track"],[data-act="like-current"],.ns-studio [data-key="like"]';
  const base='assets/agata065/Agata-', head=document.querySelector('.brand .nova-mark');
  const box=document.createElement('span');
  box.className='sg-face'; box.setAttribute('aria-hidden','true');
  head.replaceWith(box);
  const light=`<svg viewBox="0 0 256 256" aria-hidden="true"><path class="sg-eye" d="M48 109C61 143 96 119 117 163C94 144 62 166 48 109Z"/><path class="sg-eye" d="M208 109C195 143 160 119 139 163C162 144 194 166 208 109Z"/><path class="sg-line" fill="none" stroke="currentColor" stroke-width="6" stroke-linecap="round" d="M34 115C44 69 84 47 128 111C172 47 212 69 222 115"/><path class="sg-glint" d="M215 16Q217 43 235 44Q217 46 215 72Q213 46 194 44Q213 43 215 16Z"/></svg>`;
  box.innerHTML=light; box.prepend(head);
  let current,finish,click=null;
  const golden=()=>document.body.classList.contains('design-agata');
  const media=matchMedia('(prefers-reduced-motion: reduce)');
  const motion=()=>!Custom.s.reduceMotion&&!document.hidden&&!media.matches&&!document.body.matches('.perf-eco,.win-hidden');
  const flash=(target,frames,options)=>{
    if(target&&golden()&&motion())target.animate(frames,{duration:380,easing:'cubic-bezier(.2,.72,.24,1)',...options});
  };
  function apply(style) {
    const mono=style==='mono';
    const key=Number(mono)+'/'+Number(golden());
    if(finish!==key){
      if(finish!==undefined)window.dispatchEvent(new Event('nova:finish'));
      finish=key;
    }
    if(mono===current)return;
    const init=current===undefined; current=mono;
    document.body.classList.toggle('sg-mono',mono);
    document.querySelector('link[rel=icon]').href=base+(mono?'Stamp':'Micro')+'.svg';
    head.src=base+(mono?'Stamp':'Compact')+'.svg';
    if (!init || mono) window.zvuk.player.appIcon(mono);
    if(!init) greet();
  }
  function greet() {
    if(!motion())return;
    box.classList.remove('lit'); void box.offsetWidth; box.classList.add('lit');
  }
  box.addEventListener('pointerenter',greet);
  box.addEventListener('animationend',e=>{if(e.target===box)box.classList.remove('lit')});
  document.addEventListener('click',e=>{
    click=e.target.closest(selector);
    if(click)setTimeout(()=>{click=null},0);
    if(!document.body.classList.contains('design-agata')||!motion())return;
    const nav=e.target.closest('.nav-item[data-view]');
    if(nav){
      const start=document.querySelector('#sidebar .nav-item.active');
      const d=start?start.getBoundingClientRect().top-nav.getBoundingClientRect().top:0;
      if(d&&Math.abs(d)<innerHeight){
        const beam=document.createElement('span');
        beam.className='ag-signal';beam.setAttribute('aria-hidden','true');
        const r=nav.getBoundingClientRect();beam.style.cssText='left:'+r.left+'px;top:'+(r.top+r.height/2-9)+'px';
        document.body.append(beam);
        const flight=beam.animate([{transform:'translateY('+d+'px)',opacity:0},{opacity:1,offset:.36},{transform:'translateY(0)',opacity:0}],{duration:380,easing:'cubic-bezier(.24,.62,.22,1)'});
        flight.oncancel=flight.onfinish=()=>beam.remove();
      }
      flash(nav.querySelector('.i'),[{transform:'scale(1)'},{transform:'scale(.86)'},{transform:'scale(1.09)'},{transform:'none'}]);
      if(nav.matches('[data-view="liked"]'))greet();
    }
    const tap=e.target.closest('#plPlay,#npPlay,.ns-transport [data-key=toggle],#plQueueBtn,#plLyricsBtn,#plEqBtn');
    if(tap)flash(tap.querySelector('.i'),[{transform:'scale(.72)',opacity:.43},{transform:'scale(1.11)',opacity:1},{transform:'none'}],{duration:310});
  },true);
  function react(id,yes) {
    if(!document.body.classList.contains('design-agata'))return false;
    if(!motion())return true;
    const target=[click,document.activeElement?.closest(selector),document.querySelector('dialog[open] [data-key="like"]'),
      document.querySelector('#npLike'),document.querySelector('#plLike')].find(el=>
        el?.isConnected && !el.closest('[inert],.hidden') && String(el.dataset.id||Player.current?.id)===String(id)
          && el.checkVisibility({opacityProperty:true,visibilityProperty:true}));
    if(!target){greet();return true}
    const r=target.getBoundingClientRect();
    const host=target.closest('dialog[open]')||document.body;
    const fx=document.createElement('span');
    fx.className='sg-reaction '+(yes?'joy':'rain');
    fx.style.left=(r.x+r.width*.5)+'px'; fx.style.top=(r.y+r.height*.5)+'px';
    fx.setAttribute('aria-hidden','true');
    fx.innerHTML=`<b><img src="${head.getAttribute('src')}" alt="">${light}<i></i></b><em></em><em></em><em></em>`;
    host.append(fx);
    setTimeout(()=>fx.remove(),1150);
    return true;
  }
  // Только событие смены записи. Без опроса плеера или отдельных циклов отрисовки.
  let previous=null;
  window.addEventListener('DOMContentLoaded',()=>{
    window.Player?.events?.addEventListener('track',()=>{
      const song=window.Player.current?.id;
      if(!song||song===previous)return;
      previous=song;
      if(!golden()||!motion())return;
      flash(document.querySelector('#player .pl-cover, #player .player-cover, #player .p-cover'),[{opacity:.56,transform:'scale(.93)'},{opacity:1,transform:'none'}],{duration:540});
      flash(box.querySelector('svg'),[{opacity:0},{opacity:.96,offset:.34},{opacity:0}],{duration:740});
    });
  },{once:true});
  return {apply,react};
})();
