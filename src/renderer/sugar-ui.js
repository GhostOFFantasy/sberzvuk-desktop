// Слои света повторяют прорези оригинального знака. Единственная анимация
// реакции живёт поверх клика, длинные списки используют одну маску из кэша.
window.SugarUI = (() => {
  const selector='[data-act="like"][data-type="track"],[data-act="like-current"],.ns-studio [data-key="like"]';
  const base='assets/sugar/Sugar-', head=document.querySelector('.brand .nova-mark');
  const box=document.createElement('span');
  box.className='sg-face'; box.setAttribute('aria-hidden','true');
  head.replaceWith(box);
  const light=`<svg viewBox="0 0 256 256" aria-hidden="true"><g transform="rotate(-4 128 128)">
    <path class="sg-eye" d="M46 106 L55 116 53 106 Q54 103 58 105 L66 113 C87 110 107 123 108 146 Q108 150 104 150 L92 150 88 144 68 141 66 146 55 142 54 133 Q40 126 41 111 Q42 106 46 109Z"/>
    <g transform="translate(256 0) scale(-1 1)"><path class="sg-eye" d="M46 106 L55 116 53 106 Q54 103 58 105 L66 113 C87 110 107 123 108 146 Q108 150 104 150 L92 150 88 144 68 141 66 146 55 142 54 133 Q40 126 41 111 Q42 106 46 109Z"/></g>
    <path class="sg-grin" d="M47 154 77 163 81 173 98 175 103 182 Q128 184 153 182 L158 175 175 173 179 163 209 154 207 166 193 174 187 187 174 190 170 198 157 201 154 195 140 196 137 204 119 204 116 196 102 195 99 201 86 198 82 190 69 187 63 174 49 166Z"/>
    <path class="sg-glint" d="M207 54Q210 85 233 88Q210 91 207 123Q204 91 181 88Q204 85 207 54Z"/>
  </g></svg>`;
  box.innerHTML=light; box.prepend(head);
  let current, click=null;
  function apply(style) {
    const mono=style==='mono';
    if(mono===current)return;
    const init=current===undefined; current=mono;
    document.body.classList.toggle('sg-mono',mono);
    document.querySelector('link[rel=icon]').href=base+(mono?'Stamp':'Micro')+'.svg';
    head.src=base+(mono?'Stamp':'Compact')+'.svg';
    if (!init || mono) window.zvuk.player.appIcon(mono);
    if(!init) greet();
  }
  const motion=()=>!Custom.s.reduceMotion&&!matchMedia('(prefers-reduced-motion: reduce)').matches;
  function greet() {
    if(!motion())return;
    box.classList.remove('lit'); void box.offsetWidth; box.classList.add('lit');
  }
  box.addEventListener('pointerenter',greet);
  box.addEventListener('animationend',e=>{if(e.target===box)box.classList.remove('lit')});
  document.addEventListener('click',e=>{
    click=e.target.closest(selector);
    if(click)setTimeout(()=>{click=null},0);
    if(!document.body.classList.contains('design-sugar')||!motion())return;
    if(e.target.closest('[data-view="liked"]'))greet();
  },true);
  function react(id,yes) {
    if(!document.body.classList.contains('design-sugar'))return false;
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
  return {apply,react};
})();
